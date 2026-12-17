//! OS 세션 종료(로그아웃·시스템 종료)를 종료 표지 `session_end`로 적는다(UI 개편 F1-M2, 결정 DC-F1.3, 앱 설계 구현 중 변경 140).
//!
//! 세션 종료는 비정상이 아니다(다음 실행 B6 없음). 표지는 처음 쓴 것이 남으므로(`CrashFinisher`) 여기서 `session_end`를
//! 쓴 뒤 이어지는 `RunEvent::Exit`의 `clean`은 덮지 않는다.
//! - Windows: `WM_ENDSESSION`(wParam TRUE). tao는 이 메시지를 받으면 숨은 스레드 창에서 `std::process::exit(0)`까지 가고,
//!   같은 메시지가 어느 최상위 창에 먼저 닿을지 정해져 있지 않다. 그래서 창 프로시저보다 먼저 도는 스레드 훅
//!   (`WH_CALLWNDPROC`, 이벤트 루프 스레드 한정)에서 적는다.
//! - macOS: `NSWorkspaceWillPowerOffNotification`(로그아웃·시스템 종료·재시동 요청).
//! - unix(Linux·macOS): SIGTERM·SIGHUP. 표지를 쓴 뒤 정상 종료 길(`app.exit(0)`)로 간다.

use chzzk_shell::crash::CrashFinisher;
use tauri::{AppHandle, Runtime};

/// 이 OS의 세션 종료 처리기를 건다. setup(이벤트 루프 스레드)에서 한 번 부른다.
pub fn install<R: Runtime>(app: &AppHandle<R>, finisher: CrashFinisher) {
    #[cfg(unix)]
    {
        let app = app.clone();
        spawn_signal_watch(&crate::tokio_handle(), finisher.clone(), move || {
            app.exit(0)
        });
    }
    #[cfg(not(unix))]
    let _ = app;
    #[cfg(windows)]
    win::install(finisher.clone());
    #[cfg(target_os = "macos")]
    mac::install(finisher);
    #[cfg(not(target_os = "macos"))]
    drop(finisher);
}

/// SIGTERM·SIGHUP 중 처음 온 것에 표지 `session_end`를 쓰고 `then`(앱은 `app.exit(0)`)을 부른다. 처리기 등록은 이
/// 함수 안에서 끝난다(돌아온 뒤 온 신호는 놓치지 않는다). 등록에 실패한 신호는 기본 동작(즉시 종료 → 다음 실행
/// `unknown`) 그대로다.
#[cfg(unix)]
pub fn spawn_signal_watch(
    rt: &tokio::runtime::Handle,
    finisher: CrashFinisher,
    then: impl FnOnce() + Send + 'static,
) {
    use chzzk_shell::crash::ExitPath;
    use std::task::Poll;
    use tokio::signal::unix::{Signal, SignalKind, signal};

    let _enter = rt.enter();
    let register = |kind: SignalKind, name: &'static str| -> Option<Signal> {
        signal(kind)
            .inspect_err(
                |e| tracing::warn!(signal = name, error = %e, "종료 신호 처리기를 걸지 못함"),
            )
            .ok()
    };
    let mut term = register(SignalKind::terminate(), "SIGTERM");
    let mut hup = register(SignalKind::hangup(), "SIGHUP");
    if term.is_none() && hup.is_none() {
        return;
    }
    rt.spawn(async move {
        // 둘 중 먼저 온 신호(매크로 없이: tokio `macros` 기능을 켜지 않는다)
        let name = std::future::poll_fn(|cx| {
            for (s, name) in [(&mut term, "SIGTERM"), (&mut hup, "SIGHUP")] {
                if let Some(s) = s
                    && s.poll_recv(cx).is_ready()
                {
                    return Poll::Ready(name);
                }
            }
            Poll::Pending
        })
        .await;
        tracing::info!(signal = name, "세션 종료 신호로 종료");
        finisher.finish(ExitPath::UnixSignal);
        then();
    });
}

/// `WM_ENDSESSION`(0x0016) 값. 손으로 적고 Windows 시험이 `windows` 크레이트 상수와 대조한다.
pub const WM_ENDSESSION: u32 = 0x0016;

/// 세션이 정말 끝나는 메시지인지: `WM_ENDSESSION`이고 wParam이 TRUE(0이면 종료가 취소된 것).
pub fn is_session_end_message(msg: u32, wparam: usize) -> bool {
    msg == WM_ENDSESSION && wparam != 0
}

#[cfg(windows)]
mod win {
    use std::sync::Mutex;

    use chzzk_shell::crash::{CrashFinisher, ExitPath};
    use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::WindowsAndMessaging::{
        CWPSTRUCT, CallNextHookEx, HC_ACTION, SetWindowsHookExW, WH_CALLWNDPROC,
    };

    /// 훅이 적을 손잡이(마지막으로 건 것). 훅은 이벤트 루프 스레드에서만 돈다
    static FINISHER: Mutex<Option<CrashFinisher>> = Mutex::new(None);

    /// 이 스레드의 창 프로시저보다 먼저 도는 훅을 건다(프로세스가 끝날 때까지 풀지 않는다).
    pub(super) fn install(finisher: CrashFinisher) -> bool {
        *FINISHER.lock().unwrap_or_else(|e| e.into_inner()) = Some(finisher);
        // SAFETY: 스레드 한정 훅(모듈 핸들 없음, 이 스레드 ID). 훅 프로시저는 아래 `hook`이다
        match unsafe { SetWindowsHookExW(WH_CALLWNDPROC, Some(hook), None, GetCurrentThreadId()) } {
            Ok(_) => true,
            Err(e) => {
                tracing::warn!(code = e.code().0, "WM_ENDSESSION 훅을 걸지 못함");
                false
            }
        }
    }

    unsafe extern "system" fn hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 && lparam.0 != 0 {
            // SAFETY: WH_CALLWNDPROC의 HC_ACTION이면 lParam은 CWPSTRUCT를 가리킨다
            let cwp = unsafe { &*(lparam.0 as *const CWPSTRUCT) };
            if super::is_session_end_message(cwp.message, cwp.wParam.0)
                && let Ok(g) = FINISHER.try_lock()
                && let Some(f) = g.as_ref()
            {
                f.finish(ExitPath::WindowsEndSession);
            }
        }
        // SAFETY: 받은 인자를 그대로 다음 훅에 넘긴다
        unsafe { CallNextHookEx(None, code, wparam, lparam) }
    }

    #[cfg(test)]
    mod tests {
        use chzzk_shell::crash::{CrashRun, CrashStore, ExitPath, ExitState};
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, HWND_MESSAGE, SendMessageW, WINDOW_EX_STYLE,
            WINDOW_STYLE, WM_ENDSESSION,
        };
        use windows::core::w;

        #[test]
        fn constant_matches_windows_crate() {
            assert_eq!(super::super::WM_ENDSESSION, WM_ENDSESSION);
        }

        /// 실제 훅: 이 스레드의 창에 보낸 `WM_ENDSESSION` → 취소(0)는 그대로, TRUE면 `session_end`, 뒤이은 `clean`은 덮지 않음.
        /// tao 창 프로시저보다 앞선다는 순서는 훅 종류(`WH_CALLWNDPROC`)의 정의로 보장되고 이 시험은 보지 않는다
        #[test]
        fn hook_writes_session_end_on_wm_endsession() {
            let t = tempfile::tempdir().unwrap();
            let run = CrashRun::begin(t.path(), 1_900_000_000);
            assert!(super::install(run.finisher()));
            // SAFETY: 메시지 전용 STATIC 창(시스템 클래스), 이 시험 스레드가 만들고 부순다
            let hwnd = unsafe {
                CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    w!("STATIC"),
                    None,
                    WINDOW_STYLE(0),
                    0,
                    0,
                    0,
                    0,
                    Some(HWND_MESSAGE),
                    None,
                    None,
                    None,
                )
            }
            .unwrap();
            let store = CrashStore::new(t.path());
            unsafe { SendMessageW(hwnd, WM_ENDSESSION, Some(WPARAM(0)), Some(LPARAM(0))) };
            assert_eq!(
                store.marker().unwrap().state,
                ExitState::Running,
                "취소된 종료"
            );
            unsafe { SendMessageW(hwnd, WM_ENDSESSION, Some(WPARAM(1)), Some(LPARAM(0))) };
            assert_eq!(store.marker().unwrap().state, ExitState::SessionEnd);
            assert!(!run.finish(ExitPath::AppExit));
            assert_eq!(store.marker().unwrap().state, ExitState::SessionEnd);
            assert_eq!(store.begin_run("next", 1_900_000_001), None);
            unsafe { DestroyWindow(hwnd) }.unwrap();
        }
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ptr::NonNull;

    use block2::RcBlock;
    use chzzk_shell::crash::{CrashFinisher, ExitPath};
    use objc2_app_kit::{NSWorkspace, NSWorkspaceWillPowerOffNotification};
    use objc2_foundation::NSNotification;

    /// 공유 작업 공간 알림 센터에 관찰자를 건다(프로세스가 끝날 때까지 풀지 않는다). 큐 없음 = 알림을 보낸 스레드(메인)에서 바로 돈다.
    pub(super) fn install(finisher: CrashFinisher) {
        let block = RcBlock::new(move |_n: NonNull<NSNotification>| {
            tracing::info!("macOS 종료 알림");
            finisher.finish(ExitPath::MacPowerOff);
        });
        let center = NSWorkspace::sharedWorkspace().notificationCenter();
        // SAFETY: 알림 이름은 AppKit 상수, 대상 객체·큐 없음. 블록은 Send인 손잡이만 쥔다
        let token = unsafe {
            center.addObserverForName_object_queue_usingBlock(
                Some(NSWorkspaceWillPowerOffNotification),
                None,
                None,
                &block,
            )
        };
        // 관찰을 풀지 않는다(토큰을 놓으면 관찰자가 남은 채 토큰만 해제된다. 프로세스 수명 동안 유지)
        std::mem::forget(token);
    }

    #[cfg(test)]
    mod tests {
        use chzzk_shell::crash::{CrashRun, CrashStore, ExitPath, ExitState};
        use objc2_app_kit::{NSWorkspace, NSWorkspaceWillPowerOffNotification};

        /// 종료 경로 표의 macOS 알림 행(AC-F1-03, F1-M2 리뷰 D2): 실제 관찰자를 건 뒤 작업 공간 알림 센터에 같은 이름의
        /// 알림을 보내면 `session_end`, 뒤이은 `clean`은 덮지 않는다. 알림은 이 프로세스 안에서만 전달된다
        #[test]
        fn power_off_notification_writes_session_end() {
            let t = tempfile::tempdir().unwrap();
            let run = CrashRun::begin(t.path(), 1_900_000_000);
            let store = CrashStore::new(t.path());
            super::install(run.finisher());
            assert_eq!(store.marker().unwrap().state, ExitState::Running);
            let center = NSWorkspace::sharedWorkspace().notificationCenter();
            // SAFETY: AppKit 알림 이름, 대상 객체 없음(관찰자도 대상 객체 없이 걸었다)
            unsafe {
                center.postNotificationName_object(NSWorkspaceWillPowerOffNotification, None)
            };
            assert_eq!(store.marker().unwrap().state, ExitState::SessionEnd);
            assert!(!run.finish(ExitPath::AppExit));
            assert_eq!(store.marker().unwrap().state, ExitState::SessionEnd);
            assert_eq!(store.begin_run("next", 1_900_000_001), None);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_end_message_needs_true_wparam() {
        assert!(is_session_end_message(WM_ENDSESSION, 1));
        assert!(is_session_end_message(WM_ENDSESSION, usize::MAX));
        assert!(!is_session_end_message(WM_ENDSESSION, 0), "취소된 종료");
        assert!(
            !is_session_end_message(0x0011, 1),
            "WM_QUERYENDSESSION은 아직 끝이 아님"
        );
        assert!(!is_session_end_message(0x0010, 1), "WM_CLOSE");
    }
}
