//! VOD 클립 다운로더 Tauri 셸(docs/design/app.md §11, §15-11). 로직은 `chzzk_shell`에 두고 여기는 배선만 한다:
//! 플러그인, setup(경로·로그·상태), command, 창 닫기·앱 종료 처리, 완료 알림, 첫 프레임(`show`), macOS 메뉴(`menu`),
//! Dock·작업 표시줄 진행과 잠자기 방지(`status`), Windows WebView2 보강(`webview_win`).

pub mod after_action;
pub mod app_dirs;
pub mod auth_io;
pub mod cli;
mod cli_copy;
pub mod commands;
pub mod deep_link;
mod drag_out;
#[cfg(feature = "e2e")]
pub mod e2e;
#[cfg(windows)]
mod file_frame;
mod logging;
pub mod menu;
mod notify_copy;
mod open_file;
pub mod session_end;
pub mod show;
pub mod sink;
pub mod smoke;
pub mod status;
pub mod thumb_protocol;
pub mod trash;
pub mod update_io;
pub mod watch_protocol;
pub mod webview_win;
pub mod window_fit;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use chzzk_shell::auth::{AuthPhase, HttpWorkerApi, SystemClock};
use chzzk_shell::auth::{Trigger, forward_status, run_driver};
use chzzk_shell::crash::{CrashRun, CrashStore, ExitPath};
use chzzk_shell::crash_send::{CrashSender, ReportEnv};
use chzzk_shell::data_dir::Layout;
use chzzk_shell::dto::{AuthStatusDto, UpdateCheckDto, UpdateInfoDto};

use chzzk_shell::app::LIBRARY_EXIT_TIMEOUT;
use chzzk_shell::dto::CloseRequestedPayload;
use chzzk_shell::dto::WindowFocusPayload;
use chzzk_shell::services::AppPaths;
use chzzk_shell::{AUTH_CLIENT_FAILED, App, AppAuth, AppError, AuthSetup, ErrorCode, WorkerBase};
use tauri::ipc::Invoke;
use tauri::{AppHandle, Emitter, Manager, RunEvent, Runtime, WindowEvent};

use crate::show::{ShowGate, apply_theme, spawn_deadline};
use crate::sink::{Notifier, spawn_notifier};
use crate::smoke::{SMOKE_TIMEOUT, SmokeConfig, SmokeState, spawn_watchdog};
use crate::status::{BoxedGuard, StatusState, spawn_status};

/// 앱 command 이름(AppManifest·capabilities와 같은 목록).
pub const COMMANDS: &[&str] = include!("command_names.rs");

/// 프런트가 D1을 띄우라는 이벤트 이름(§4).
pub const CLOSE_REQUESTED: &str = "close-requested";

/// 로그인 상태가 바뀔 때마다(처음 상태 포함) 프런트로 가는 이벤트 이름(AuthStatusDto 전체, worker.md 구현 중 변경 54).
pub const AUTH_CHANGED: &str = "auth-changed";

/// 자동 확인이 새 버전을 찾았을 때 프런트로 가는 이벤트 이름(`UpdateInfoDto`, worker.md 구현 중 변경 69)
pub const UPDATE_AVAILABLE: &str = "update-available";

/// 설치 중 진행 이벤트 이름(`UpdateProgressEvent`)
pub const UPDATE_PROGRESS: &str = "update-progress";

/// 재시작 뒤 자동 이어받기 시도가 끝났을 때 프런트로 가는 이벤트 이름(본문 없음, UI 개편 DC-33 ⑥). 프런트는 `AppInfo.autoResumeSettling`이
/// 참이면 이 이벤트를 받을 때까지 B1 배너를 그리지 않는다. 시도 중이 아닐 때 상태가 바뀔 때마다 보내도 된다(멱등)
pub const AUTO_RESUME_SETTLED: &str = "auto-resume-settled";

/// 묶음 창이 닫혔을 때 창에 포커스가 있어 앱 안에서 알릴 완료(`CompletionBatchDto`, UI 개편 DC-63 ①: 갈래 판정 주체는 셸 하나)
pub const COMPLETION_BATCH: &str = "completion-batch";

/// main 창이 포커스를 얻거나 잃을 때마다 프런트로 가는 이벤트 이름(`WindowFocusPayload`, system/platform.md 비활성 창)
pub const WINDOW_FOCUS: &str = "window-focus";

/// 받은 기록이 바뀔 때마다 프런트로 가는 이벤트 이름(본문 없음, channel-library.md §5.6). 프런트는 목록을 다시 부른다
pub const LIBRARY_CHANGED: &str = "library-changed";

/// 받은 기록이 바뀔 때마다 main 창에 [`LIBRARY_CHANGED`]를 보내게 한다(통합 시험이 mock 런타임에서 부르려고 공개한다).
pub fn watch_library<R: Runtime>(app: &AppHandle<R>, state: &App) {
    let Some(library) = state.manager.library() else {
        return;
    };
    let app = app.clone();
    library.set_observer(Arc::new(move || {
        if let Err(e) = app.emit_to("main", LIBRARY_CHANGED, ()) {
            tracing::warn!(error = %e, "library-changed를 보내지 못함");
        }
    }));
}

/// `quit` 진행 중. 이때 온 창 닫기·앱 종료 요청은 D1 없이 조용히 막는다(`quit`이 저장을 마치고 직접 끝낸다).
#[derive(Debug, Default)]
pub struct Quitting(pub AtomicBool);

/// 이 GUI 실행의 크래시 보고 송신기(f2 DC-F2.6). `app.lock`을 쥐고 크래시 감지를 시작한 실행만 `manage`한다(명령줄은 없다).
#[derive(Debug)]
pub struct CrashReports(pub Arc<CrashSender<HttpWorkerApi, SystemClock>>);

/// 보낼 크래시 보고가 있으면 한 건 보낸다(세션이 선 뒤·`resolve_crash_report` 뒤). 송신기·앱 상태가 없으면 아무것도 하지 않는다.
/// 자동 동의 유효값은 여기서 미리 읽지 않는다: 송신기가 고를 때·보내기 직전에 설정에서 읽는다(끔 뒤 낡은 값으로 보내지
/// 않게, F2-M3 리뷰 D2).
pub fn spawn_crash_flush<R: Runtime>(h: &AppHandle<R>) {
    let Some(c) = h.try_state::<CrashReports>() else {
        return;
    };
    let sender = c.0.clone();
    let h = h.clone();
    tauri::async_runtime::spawn(async move {
        if let Some(app) = h.try_state::<App>() {
            sender.flush(&app.settings).await;
        }
    });
}

/// `AppInfo.crashNotice`(f1 [사양 보충 S-1]): 이 OS의 B6 켬 표지가 켜져 있고(DC-F1.3) 기록이 있을 때만.
/// 표지가 꺼진 OS는 B6만이 아니라 흔적 줄·보고 크래시 줄도 없고 송신도 없다(실기 전 판정은 로그아웃을 크래시로 셀 수
/// 있다, 구현 중 변경 170·171). 표지는 송신기가 만들 때 받는다([`manage_crash_reports`])
pub fn crash_notice<R: Runtime>(h: &AppHandle<R>) -> Option<chzzk_shell::dto::CrashNoticeDto> {
    h.try_state::<CrashReports>()?.0.notice()
}

/// 크래시 보고 송신기를 만든다. 종료 중 표시는 `Quitting`(quit·업데이트 설치 대기)이고, 끝 표지가 쓰인 뒤에도 보내지 않는다
fn manage_crash_reports<R: Runtime>(app: &tauri::App<R>, version: &str) {
    let (Some(run), Some(state)) = (app.try_state::<CrashRun>(), app.try_state::<App>()) else {
        return;
    };
    let h = app.handle().clone();
    let sender = CrashSender::new(
        CrashStore::new(&state.paths.data),
        ReportEnv::current(version),
        state.auth.clone(),
        run.finisher(),
        Box::new(move || {
            h.try_state::<Quitting>()
                .is_some_and(|q| q.0.load(Ordering::SeqCst))
        }),
        chzzk_shell::crash::crash_notice_enabled(std::env::consts::OS),
    );
    app.manage(CrashReports(Arc::new(sender)));
}

/// 창 닫기·앱 종료(code 없음) 요청을 어떻게 할지.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CloseDecision {
    /// 그대로 닫는다.
    Allow,
    /// 막기만 한다. `quit`이 받는 중인 작업을 멈추고 저장하는 중이다(최대 3초 뒤 `quit`이 `exit(0)`).
    PreventSilently,
    /// 막고 D1을 띄운다. 받는 중이 있으면 보통 D1 하나, 받는 중 0 + 예약만 있으면 D1 예약 판(f7 DC-F7.8)이다.
    Ask {
        /// 받는 중인 작업 수
        running: u32,
        /// 아직 시각이 오지 않은 예약 수
        scheduled: u32,
    },
}

/// 닫기 판단. main 창이 이미 없으면 D1을 띄울 곳이 없으므로 막지 않는다
/// (막으면 창 없는 프로세스만 남는다. 남은 `running`은 다음 실행의 reconcile이 `interrupted`로 바꾸고, 예약은 그대로 남는다).
/// 받는 중 0 ∧ 아직 시각 안 온 예약 0이면 묻지 않는다(DC-69 69.2·T69.3, 개정 10: Z1). 예약만 있으면 D1 예약 판으로 묻는다(DC-F7.8).
pub fn close_decision(
    quitting: bool,
    running: usize,
    scheduled: usize,
    has_main: bool,
) -> CloseDecision {
    if quitting {
        CloseDecision::PreventSilently
    } else if (running == 0 && scheduled == 0) || !has_main {
        CloseDecision::Allow
    } else {
        CloseDecision::Ask {
            running: u32::try_from(running).unwrap_or(u32::MAX),
            scheduled: u32::try_from(scheduled).unwrap_or(u32::MAX),
        }
    }
}

/// macOS 앱 메뉴의 종료 항목 id(구현 중 변경 52).
pub const QUIT_MENU_ID: &str = "quit";

/// 메뉴·Cmd+Q의 종료 요청. `guard_close`를 거쳐 막히지 않으면 `app.exit(0)`(`RunEvent::Exit`가 flush한다).
/// 막혔으면(D1을 띄웠거나 `quit` 중) `false`.
///
/// Tauri 기본 macOS 메뉴의 Quit(=Cmd+Q)은 muda가 `NSApp terminate:`로 보내고, tao 0.37은
/// `applicationShouldTerminate:`를 두지 않아 `ExitRequested` 없이 `applicationWillTerminate:` → `LoopDestroyed`
/// → `RunEvent::Exit`로 곧장 끝난다(실측: 받는 중 메뉴 Quit에 D1 없이 종료, 작업은 `running`으로 남음). 그래서
/// 기본 메뉴 대신 같은 모양의 메뉴에 보통 항목으로 Quit을 두고 여기로 보낸다.
pub fn request_quit<R: Runtime>(app: &AppHandle<R>) -> bool {
    if guard_close(app) {
        return false;
    }
    app.exit(0);
    true
}

/// window-state가 저장·복원할 것: 위치·크기·최대화. 보임·전체 화면·꾸밈은 뺀다. 보임을 빼야 숨겨 시작한 창을 플러그인이
/// 먼저 꺼내지 않고(첫 프레임은 `show`가 정한다), 전체 화면을 복원하지 않아 방송 중 실수로 화면이 노출되지 않는다
/// (platform §2.3).
#[cfg(any(target_os = "macos", windows, target_os = "linux"))]
pub fn window_state_flags() -> tauri_plugin_window_state::StateFlags {
    use tauri_plugin_window_state::StateFlags;
    StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED
}

/// 셸이 코어 태스크를 띄울 tokio 런타임 핸들. Tauri가 만든 런타임을 그대로 쓴다.
pub fn tokio_handle() -> tokio::runtime::Handle {
    tauri::async_runtime::handle().inner().clone()
}

/// 모든 앱 command. `run`과 테스트(mock 런타임)가 같이 쓴다. 처리기로 보내기 전에 AuthGate(셸 `App::gate_command`)를
/// 거친다: 인자 역직렬화 전이라 어떤 인자로 불러도 로그인 전이면 `notLoggedIn`이다(구현 중 변경 55).
pub fn handler<R: Runtime>() -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    let inner: Box<dyn Fn(Invoke<R>) -> bool + Send + Sync + 'static> =
        Box::new(tauri::generate_handler![
            commands::app_info,
            commands::get_settings,
            commands::update_settings,
            commands::set_naver_cookies,
            commands::clear_naver_cookies,
            commands::import_legacy,
            commands::answer_legacy,
            commands::pick_folder,
            commands::preview_file_name_template,
            commands::resolve,
            commands::check_output,
            commands::enqueue,
            commands::list_jobs,
            commands::subscribe_jobs,
            commands::pause_job,
            commands::stop_job,
            commands::resume_job,
            commands::start_scheduled_now,
            commands::remove_job,
            commands::clear_finished,
            commands::open_output,
            commands::reveal_output,
            commands::open_existing_output,
            commands::quit,
            commands::auth_status,
            commands::clipboard_link,
            commands::open_app_folder,
            commands::frontend_ready,
            commands::open_web_page,
            commands::auth_login,
            commands::auth_reopen,
            commands::auth_copy_login_url,
            commands::auth_cancel,
            commands::auth_retry,
            commands::auth_logout,
            commands::update_check,
            commands::update_available,
            commands::update_install,
            commands::editors_list,
            commands::editors_invite,
            commands::editors_invite_cancel,
            commands::editors_remove,
            commands::delegations_leave,
            commands::ownership_recheck,
            commands::check_chat_output,
            commands::fetch_chat,
            commands::pause_chat,
            commands::watch_open,
            commands::watch_close,
            commands::open_content_page,
            commands::list_channels,
            commands::take_open_channel,
            commands::list_channel_videos,
            commands::list_channel_clips,
            commands::channel_live_status,
            commands::list_library,
            commands::remove_library_record,
            commands::trash_library_files,
            commands::check_library_files,
            commands::relink_library_file,
            commands::scan_library_folder,
            commands::drag_library_file,
            commands::drag_output,
            commands::open_library_file,
            commands::reveal_library_file,
            commands::link_channel_library,
            commands::set_local_offset,
            commands::resolve_crash_report,
            commands::acknowledge_crash,
            commands::crash_report_preview,
            commands::after_action_state,
            commands::set_after_action,
            commands::extend_countdown,
            commands::cancel_countdown,
            commands::countdown_visible,
        ]);
    move |invoke: Invoke<R>| {
        let verdict = {
            let cmd = invoke.message.command();
            match invoke.message.webview_ref().try_state::<App>() {
                Some(app) => app.gate_command(cmd),
                None => chzzk_shell::gate::gate_without_app(cmd),
            }
        };
        if let Err(e) = verdict {
            tracing::debug!(
                command = invoke.message.command(),
                "로그인 전 command를 거부함"
            );
            invoke.resolver.reject(e);
            return true;
        }
        inner(invoke)
    }
}

/// 시간대별 속도 제한(f7 DC-F7.3): `RATE_WINDOW_TICK`마다 지금 현지 시각으로 합계 상한을 다시 맞춘다.
/// 경계를 지나면 다음 틱(1초 안)에 받는 중인 작업에도 반영된다. 오프셋을 아직 못 받았으면 저장값 그대로다.
/// 같은 1초 틱이 새 버전을 다시 확인할 차례도 보고, 예약 판정도 한다(f7 DC-F7.1·F7.7: 시각이 온 예약을 풀고, 유예를 넘긴 예약은 일시정지)
pub fn spawn_rate_window<R: Runtime>(handle: AppHandle<R>) {
    tauri::async_runtime::spawn(async move {
        let mut iv = tokio::time::interval(chzzk_shell::services::RATE_WINDOW_TICK);
        iv.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            iv.tick().await;
            if let Some(app) = handle.try_state::<App>() {
                app.apply_rate_limits();
                app.tick_schedules();
                if app.take_update_recheck() {
                    let h = handle.clone();
                    tauri::async_runtime::spawn(async move {
                        auto_update_check(h).await;
                    });
                }
            }
        }
    });
}

/// 로그인 상태 전달(프런트 `auth-changed`·자동 이어받기)과 타이머(시작 갱신·재확인·절전 복귀)를 띄운다(구현 중 변경 56)
pub fn spawn_auth_tasks<R: Runtime>(handle: AppHandle<R>, auth: Arc<AppAuth>) {
    let h = handle.clone();
    tauri::async_runtime::spawn(forward_status(auth.subscribe(), move |st| {
        // 세션 확인이 처음 성공한 직후 한 번만 업데이트를 확인한다(D8). 상태 전달 뒤에 띄운다
        let mut delegated = false;
        let mut settled = false;
        let auto = h.try_state::<App>().is_some_and(|app| {
            app.on_auth_status(&st);
            delegated = app.take_delegated_resume(&st);
            settled = !app.auto_resume_settling();
            app.take_auto_update_check(&st)
        });
        if delegated {
            // 맡은 채널 작업은 컨텐츠를 다시 판정한 뒤에만 줄 세운다(네트워크라 상태 전달을 막지 않게 띄운다)
            let h2 = h.clone();
            let list = st.delegated_channels.clone();
            tauri::async_runtime::spawn(async move {
                if let Some(app) = h2.try_state::<App>() {
                    app.resume_delegated_interrupted(&list).await;
                    if !app.auto_resume_settling() {
                        emit_auto_resume_settled(&h2);
                    }
                }
            });
        } else if settled {
            emit_auto_resume_settled(&h);
        }
        if let Err(e) = h.emit_to("main", AUTH_CHANGED, AuthStatusDto::from_status(&st)) {
            tracing::warn!(error = %e, "auth-changed를 보내지 못함");
        }
        // 세션이 서면 대기 중인 크래시 보고를 보낸다(f2 DC-F2.6. 송신기가 실행마다 한 번·세션 없음이면 보류를 지킨다)
        if st.phase == AuthPhase::SignedIn {
            spawn_crash_flush(&h);
        }
        // 로그인 화면은 D9를 그리지 않고 D9 command는 gate에 막힌다: 끝난 뒤 동작을 바로 닫는다(F6-M3 리뷰 D1)
        if st.phase != AuthPhase::SignedIn {
            after_action::on_signed_out(&h);
        }
        if auto {
            let h2 = h.clone();
            tauri::async_runtime::spawn(async move {
                auto_update_check(h2).await;
            });
        }
    }));
    tauri::async_runtime::spawn(run_driver(auth));
}

/// 자동 이어받기 시도가 끝났음을 main 창에 알린다(DC-33 ⑥). 줄 세운 작업의 상태 이벤트는 이미 Channel로 갔다
fn emit_auto_resume_settled<R: Runtime>(h: &AppHandle<R>) {
    if let Err(e) = h.emit_to("main", AUTO_RESUME_SETTLED, ()) {
        tracing::warn!(error = %e, "auto-resume-settled를 보내지 못함");
    }
}

/// 세션 확인 성공 직후 한 번(D8), 그 뒤로 켜 둔 동안 하루에 한 번: 찾으면 캐시하고 `update-available`을 main 창에 보낸다. 찾았으면 그 정보.
/// 실패는 셸이 로그만 남기고 한 시간 뒤 다시 확인한다
pub async fn auto_update_check<R: Runtime>(h: AppHandle<R>) -> Option<UpdateInfoDto> {
    let app = h.try_state::<App>()?;
    match app
        .update_check(&update_io::PluginUpdateSource::new(h.clone()))
        .await
    {
        UpdateCheckDto::Available { info } => {
            if let Err(e) = h.emit_to("main", UPDATE_AVAILABLE, info.clone()) {
                tracing::warn!(error = %e, "update-available를 보내지 못함");
            }
            Some(info)
        }
        _ => None,
    }
}

/// 두 번째 실행: 기존 main 창을 앞으로 가져온다. 시작에 실패해 상태가 없으면(38(바)) 숨겨 둔 창을 꺼내지 않는다.
/// 그 창은 command마다 "state not managed"라 빈 화면이고, 시작 실패 안내 창이 이미 떠 있다. 창을 꺼냈으면 `true`.
pub fn focus_main<R: Runtime>(app: &AppHandle<R>) -> bool {
    if app.try_state::<App>().is_none() {
        return false;
    }
    let Some(w) = app.get_webview_window("main") else {
        return false;
    };
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_focus();
    true
}

/// 닫기·종료를 막아야 하면 `true`. D1이 필요하면 main 창을 앞으로 가져와 `close-requested`를 보낸다.
///
/// 상태가 아직 없으면(setup 실패) 막지 않는다.
pub fn guard_close<R: Runtime>(app: &AppHandle<R>) -> bool {
    let quitting = app
        .try_state::<Quitting>()
        .is_some_and(|q| q.0.load(Ordering::SeqCst));
    let (running, scheduled) = if quitting {
        (0, 0)
    } else {
        // 두 수는 한 잠금으로 함께 센다(따로 세면 사이에 시작한 예약을 놓쳐 (0, 0)으로 닫는다, F7-M4 리뷰 N1)
        app.try_state::<App>().map_or((0, 0), |s| {
            let c = s.manager.close_counts();
            (c.running, c.scheduled)
        })
    };
    let has_main = app.get_webview_window("main").is_some();
    match close_decision(quitting, running, scheduled, has_main) {
        CloseDecision::Allow => false,
        CloseDecision::PreventSilently => true,
        CloseDecision::Ask { running, scheduled } => {
            focus_main(app);
            if let Err(e) = app.emit_to(
                "main",
                CLOSE_REQUESTED,
                CloseRequestedPayload { running, scheduled },
            ) {
                tracing::warn!(error = %e, "close-requested를 보내지 못함");
            }
            true
        }
    }
}

/// `App::run`의 이벤트 처리: main 창 닫기와 앱 종료(code 없음)를 `guard_close`로 거르고, 끝날 때 `jobs.json`을 flush한다.
///
/// 창 닫기를 `Builder::on_window_event`가 아니라 여기(`RunEvent::WindowEvent`)서 막는다. wry는 둘 다 같은
/// `CloseRequested` 신호를 보고 막을 수 있고, mock 런타임은 이쪽만 부르므로 IPC 테스트가 실제 처리를 돌릴 수 있다.
pub fn on_run_event<R: Runtime>(app: &AppHandle<R>, e: RunEvent) {
    match e {
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::CloseRequested { api, .. },
            ..
        } => {
            if label == "main" && guard_close(app) {
                api.prevent_close();
            }
        }
        // 창 포커스: 오프라인이면 바로 다시 연결해 본다(worker.md §11.3, 갱신 간격 규칙은 AuthService)
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Focused(focused),
            ..
        } => {
            on_window_focus(app, &label, focused);
        }
        // 최소화와 되돌리기는 크기 변경으로 온다(Windows): 최소화된 동안 WebView2 메모리를 줄인다
        #[cfg(windows)]
        RunEvent::WindowEvent {
            label,
            event: WindowEvent::Resized(_),
            ..
        } if label == "main" => {
            if let Some(w) = app.get_webview_window("main") {
                webview_win::follow_minimized(&w);
            }
        }
        // macOS Cmd+Q·Dock 종료는 창 닫기 없이 여기로 온다(code None). `quit`의 `app.exit(0)`은 Some(0).
        RunEvent::ExitRequested {
            code: None, api, ..
        } => {
            if guard_close(app) {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => {
            // 지울 것으로 표시한 받은 기록을 지우고, 쓰기 스레드에 밀린 jobs.json을 디스크에 닿게 한다(완료 직후 창을 닫은
            // 경우 등).
            if let Some(state) = app.try_state::<App>() {
                state.settle_library(LIBRARY_EXIT_TIMEOUT);
                state.manager.flush();
            }
            // 잠자기 방지를 명시적으로 놓는다(프로세스가 끝나도 OS가 놓지만 사유 표시를 남기지 않는다)
            if let Some(status) = app.try_state::<StatusState>() {
                status.shutdown();
            }
            // 정상 종료 표지(DC-F1.3). 마지막에 쓴다: 그 앞의 정리 중 패닉은 비정상으로 남는다. 세션 종료가 먼저
            // `session_end`를 썼으면 덮지 않는다(처음 쓴 표지가 남는다)
            if let Some(run) = app.try_state::<CrashRun>() {
                run.finish(ExitPath::AppExit);
            }
            tracing::info!("앱 종료");
        }
        _ => {}
    }
}

/// main 창의 포커스 변화를 프런트로 알린다(얻음·잃음 모두). macOS 비활성 창 표시가 쓴다.
pub fn emit_window_focus<R: Runtime>(app: &AppHandle<R>, focused: bool) {
    if let Err(e) = app.emit_to("main", WINDOW_FOCUS, WindowFocusPayload { focused }) {
        tracing::warn!("window-focus 이벤트를 보내지 못했습니다: {e}");
    }
}

/// main 창 포커스 처리가 한 일. 시험이 두 갈래를 따로 본다(F4-M2 리뷰 D1: 지우기를 빼도 녹색이던 시험).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct FocusOutcome {
    /// 완료 OS 알림 지우기를 띄웠다(알림 플러그인이 있을 때만)
    pub cleared: bool,
    /// 로그인 재확인 틱을 띄웠다
    pub ticked: bool,
}

/// main 창이 포커스를 얻으면 보낸 완료 OS 알림을 지우고(UI 개편 DC-63 ⑤) 로그인 재확인 틱(`Trigger::Focus`)을 띄운다(worker.md §11.3, 구현 중 변경 56 (다)).
/// 틱은 로그인을 쓰지 않는 빌드·상태 없음에서 띄우지 않는다. 다른 창·포커스 잃음은 둘 다 하지 않는다.
/// `RunEvent::WindowEvent`는 `#[non_exhaustive]`라 테스트가 만들 수 없어 처리를 함수로 뺐다(구현 중 변경 65).
pub fn on_window_focus<R: Runtime>(app: &AppHandle<R>, label: &str, focused: bool) -> FocusOutcome {
    if label != "main" {
        return FocusOutcome::default();
    }
    emit_window_focus(app, focused);
    if !focused {
        return FocusOutcome::default();
    }
    // 앱이 보낸 완료 OS 알림을 알림 센터에서 지운다(UI 개편 DC-63 ⑤, 실제로 닫히는 것은 Linux·BSD뿐)
    let cleared = crate::sink::clear_completed_notifications(app);
    let Some(auth) = app.try_state::<App>().and_then(|s| s.auth.clone()) else {
        return FocusOutcome {
            cleared,
            ticked: false,
        };
    };
    tauri::async_runtime::spawn(async move {
        auth.tick(Trigger::Focus).await;
    });
    FocusOutcome {
        cleared,
        ticked: true,
    }
}

/// 시작 실패 창의 제목.
pub const STARTUP_FAILED_TITLE: &str = "VOD 클립 다운로더를 시작하지 못했어요";

/// 시작 실패의 종류(구현 중 변경 64). 안내 문구가 다르다.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartupFailure {
    /// 작업 목록·설정 파일(디스크·폴더 권한)
    Storage,
    /// 빌드에 넣은 로그인 서버 설정(다시 설치)
    AuthConfig,
}

/// `App::open_with_auth` 오류의 종류: 셸이 내보낸 로그인 클라이언트 오류만 AuthConfig다.
/// 분기 키는 `AUTH_CLIENT_FAILED` 문구 그대로다(셸에서 바꾸면 여기도 본다). 원래 오류(종류)는 셸이 이미 로그에
/// 남겼고, 호출한 쪽이 코드·문구를 다시 남긴다.
pub fn open_failure_kind(e: &AppError) -> StartupFailure {
    if e.code == ErrorCode::Internal && e.message == AUTH_CLIENT_FAILED {
        StartupFailure::AuthConfig
    } else {
        StartupFailure::Storage
    }
}

/// 시작 실패 창의 본문(§15-17, 구현 중 변경 38(바), content §15.4). 무엇을 하면 되는지(해요체)와 로그 폴더만 적는다.
/// 합니다체 원문 오류는 화면에 두지 않는다. 이 창은 접을 수 없는 OS 대화상자라 "자세히"를 둘 수 없으므로,
/// 원문은 `startup_failed`가 로그에 남기고(호출부 `tracing::error!`) 창에는 로그 폴더로 안내한다.
pub fn startup_failure_message(log_dir: &Path, _e: &AppError, kind: StartupFailure) -> String {
    let lead = match kind {
        StartupFailure::Storage => {
            "작업 목록이나 설정 파일을 열지 못했어요. 디스크 공간과 폴더 권한을 확인한 뒤 다시 실행해 주세요."
        }
        StartupFailure::AuthConfig => {
            "로그인 서버 설정을 읽지 못했어요. 설치 파일이 손상됐을 수 있어요. 앱을 다운로드한 페이지에서 다시 다운로드해 설치해 주세요."
        }
    };
    format!("{lead}\n\n로그 폴더: {}", log_dir.display())
}

/// 앱 상태를 열지 못했을 때: main 창을 숨기고 오류 창을 띄운 뒤, 닫으면 `exit(1)`.
///
/// 릴리스 Windows 빌드는 콘솔이 없어 패닉(`expect`)이면 아무것도 보이지 않는다. 상태가 없으므로 command는
/// "state not managed" 오류를 돌려주고(패닉하지 않는다), 닫기 가드는 상태가 없으면 막지 않는다.
fn startup_failed<R: Runtime>(
    app: &AppHandle<R>,
    log_dir: &Path,
    e: &AppError,
    kind: StartupFailure,
) {
    use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    let handle = app.clone();
    app.dialog()
        .message(startup_failure_message(log_dir, e, kind))
        .title(STARTUP_FAILED_TITLE)
        .kind(MessageDialogKind::Error)
        .show(move |_| handle.exit(1));
}

/// 명령줄이 받는 중이라 GUI를 열 수 없을 때: main 창을 숨기고 안내 창을 띄운 뒤, 닫으면 `exit(0)`.
/// 시작 실패 안내(`startup_failed`)와 같은 대화상자지만 실패가 아니라서 제목은 앱 이름(`app.title`)이다. 조용히 끝나면 "아이콘을 눌렀는데 아무것도 안 뜬다"가 된다.
fn cli_busy_notice<R: Runtime>(app: &AppHandle<R>) {
    use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    let handle = app.clone();
    app.dialog()
        .message(chzzk_shell::cli::copy::BUSY)
        .title(chzzk_shell::cli::copy::APP_TITLE)
        .kind(MessageDialogKind::Info)
        .show(move |_| handle.exit(0));
}

/// 데이터 폴더의 잠금 파일 이름.
pub const INSTANCE_LOCK_FILE: &str = "app.lock";

/// 비정상 종료 감지를 시작한다(시작 판정 + 표지 `running` + 패닉 기록 대상). `app.lock`을 쥔 실행만 한다: 다른
/// 실행이 쥐고 있거나 잠금을 쓸 수 없으면 표지를 건드리지 않는다(DC-F1.2, AC-F1-04).
pub fn begin_crash_run(lock: &cli::GuiLock, data_dir: &Path, now: u64) -> Option<CrashRun> {
    match lock {
        cli::GuiLock::Acquired(_) => Some(CrashRun::begin(data_dir, now)),
        cli::GuiLock::CliBusy | cli::GuiLock::OtherGui | cli::GuiLock::Unavailable(_) => None,
    }
}

/// 프로세스가 끝날 때까지 쥐는 데이터 폴더 잠금(`manage`해 둔다. 프로세스가 끝나면 OS가 푼다).
#[derive(Debug)]
pub struct InstanceLock(#[allow(dead_code)] std::fs::File);

/// 데이터 폴더 잠금 결과.
#[derive(Debug)]
pub enum InstanceLockState {
    /// 이 프로세스가 쥐었다.
    Acquired(InstanceLock),
    /// 다른 프로세스가 쥐고 있다(그 프로세스가 같은 `jobs.json`·설정을 쓰는 중).
    HeldElsewhere,
    /// 잠금 파일을 열거나 잠그지 못했다(잠금 없이 계속한다. 폴더 문제는 `App::open`이 알린다).
    Unavailable(std::io::Error),
}

/// `<data>/app.lock`을 배타 잠근다(코어 `.part`와 같은 `File::try_lock`, 구현 중 변경 51(다)).
///
/// single-instance 플러그인은 macOS에서 거의 동시에 뜬 두 실행을 둘 다 첫 실행으로 보낼 수 있다(소켓 확인과
/// 생성 사이 경합). 그러면 두 매니저가 같은 `jobs.json`을 번갈아 덮어써 한쪽 작업이 사라진다. 이 잠금이
/// 매니저를 열기 전의 마지막 관문이다.
pub fn acquire_instance_lock(data_dir: &Path) -> InstanceLockState {
    use std::fs::{File, OpenOptions, TryLockError};
    let open = || -> std::io::Result<File> {
        std::fs::create_dir_all(data_dir)?;
        OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(data_dir.join(INSTANCE_LOCK_FILE))
    };
    let f = match open() {
        Ok(f) => f,
        Err(e) => return InstanceLockState::Unavailable(e),
    };
    match f.try_lock() {
        Ok(()) => InstanceLockState::Acquired(InstanceLock(f)),
        Err(TryLockError::WouldBlock) => InstanceLockState::HeldElsewhere,
        Err(TryLockError::Error(e)) => InstanceLockState::Unavailable(e),
    }
}

/// 격리 실행의 폴더 배치·클라이언트·Worker 설정(E2E 빌드에서 환경 변수가 있을 때, `e2e.rs`). 보통 빌드는 늘 `None`이고
/// 이 함수 말고는 E2E 코드가 없다(`release-hygiene`가 릴리스 바이너리로 확인한다).
pub(crate) type Override = Option<(Layout, chzzk_core::ClientConfig, Option<WorkerBase>)>;

#[cfg(feature = "e2e")]
pub(crate) fn e2e_override() -> Result<Override, String> {
    Ok(e2e::E2eConfig::from_env()?.map(|c| (c.layout(), c.client(), c.worker_base.clone())))
}

#[cfg(not(feature = "e2e"))]
pub(crate) fn e2e_override() -> Result<Override, String> {
    Ok(None)
}

/// 격리 실행의 로그인 주소 열기·복사(`e2e.rs`): 브라우저를 띄우지 않는다. 보통 빌드는 늘 `None`
#[cfg(feature = "e2e")]
pub(crate) fn isolated_auth_io() -> Option<Arc<dyn auth_io::AuthIo>> {
    Some(Arc::new(e2e::E2eAuthIo::default()))
}

#[cfg(not(feature = "e2e"))]
pub(crate) fn isolated_auth_io() -> Option<Arc<dyn auth_io::AuthIo>> {
    None
}

/// 빌드에 넣은 Worker 출처(build.rs가 검사한 값). 없으면 None
pub fn build_worker_base() -> Option<&'static str> {
    Some(env!("CHZZK_WORKER_BASE_BUILD")).filter(|s| !s.is_empty())
}

/// auth 설정 고르기(D5). `e2e`: E2E가 켜졌으면 Some(그 Worker 주소 또는 None). 빌드 주소는 E2E에서 쓰지 않는다
pub fn auth_setup(
    e2e: Option<Option<WorkerBase>>,
    build: Option<&str>,
    app_version: &str,
) -> Result<AuthSetup, String> {
    let base = match e2e {
        Some(w) => w,
        None => match build {
            Some(v) => Some(
                WorkerBase::parse(v)
                    .map_err(|e| format!("빌드에 넣은 Worker 주소가 올바르지 않다({e})"))?,
            ),
            None => None,
        },
    };
    Ok(match base {
        Some(base) => AuthSetup::Enabled {
            base,
            app_version: app_version.to_string(),
        },
        None => AuthSetup::Disabled,
    })
}

/// 앱 상태(설정·매니저)를 열어 `manage`한다. 로그는 그 전에 시작한다.
fn setup<R: Runtime>(
    app: &tauri::App<R>,
    smoke: Option<SmokeConfig>,
    e2e: Override,
    mut dirs: Option<app_dirs::Settled<cli::GuiLock>>,
) -> Result<(), Box<dyn std::error::Error>> {
    let p = app.path();
    // 스모크는 임시 폴더만 쓴다(사용자 데이터·로그를 건드리지 않는다). 감시자는 로그보다 먼저 건다.
    if let Some(cfg) = &smoke {
        let (state, rx) = SmokeState::new(cfg.clone());
        spawn_watchdog(
            rx,
            cfg.out.clone(),
            app.package_info().version.to_string(),
            SMOKE_TIMEOUT,
        );
        app.manage(state);
    }
    let log_dir = match (&e2e, &smoke) {
        (Some((layout, _, _)), _) => layout.log.clone(),
        (None, Some(cfg)) => cfg.layout().log,
        (None, None) => p.app_log_dir()?,
    };
    if let Some(guard) = logging::init(&log_dir) {
        app.manage(guard);
    }
    // 스모크는 실제 `run()`을 지나므로 패닉 기록 훅이 걸렸는지 여기서 본다(빠지면 기동 실패 → smoke-bin 실패).
    // 정상 종료 표지(`clean`)는 smoke.mjs가 임시 데이터 폴더에서 본다.
    if smoke.is_some() && !chzzk_shell::crash::panic_hook_installed() {
        tracing::error!("smoke: 패닉 기록 훅이 걸리지 않음");
        return Err("패닉 기록 훅이 걸리지 않았습니다".into());
    }
    let (paths, client, e2e_worker) = match (e2e, &smoke) {
        (Some((layout, client, worker)), _) => (
            app_dirs::isolated_paths(&layout),
            Some(client),
            Some(worker),
        ),
        (None, Some(cfg)) => (app_dirs::isolated_paths(&cfg.layout()), None, None),
        (None, None) => (
            AppPaths::new(
                p.app_config_dir()?,
                p.app_data_dir()?,
                log_dir,
                p.video_dir().ok(),
                p.download_dir().ok(),
                p.home_dir().ok(),
            )
            .with_cache(app_dirs::cache_dir(&p.app_cache_dir()?)),
            None,
            None,
        ),
    };
    // 격리 실행이면 로그인 주소를 브라우저로 열지 않는다(A5)
    let isolated = e2e_worker.is_some();
    tracing::info!(
        version = %app.package_info().version,
        config = %paths.config.display(),
        data = %paths.data.display(),
        log = %paths.log.display(),
        default_download = %paths.default_download.display(),
        "앱 시작"
    );
    if let Some(d) = &dirs {
        d.log();
    }
    // 스모크·E2E는 실행 파일 옆 옛 설정을 찾지 않는다(설치 폴더 내용과 무관하게 같은 결과를 내도록).
    let legacy_dir: Option<PathBuf> = if smoke.is_some() || client.is_some() {
        None
    } else {
        std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().map(PathBuf::from))
    };
    // 옛 배치면 `run`이 창을 만들기 전에 옛 잠금을 이미 쥐었다. 그때 다른 실행이 쥐고 있었으면 그 사이 끝났을 수 있어
    // 한 번 더 시도한다. 그 실행이 이전까지 끝냈으면 창이 이미 옛 폴더로 열렸으므로 앱을 다시 실행한다.
    let gui_lock = match dirs.as_mut().and_then(|d| d.lock.take()) {
        Some(l @ (cli::GuiLock::Acquired(_) | cli::GuiLock::Unavailable(_))) => l,
        Some(cli::GuiLock::CliBusy | cli::GuiLock::OtherGui) | None => {
            cli::acquire_gui_lock(&paths.data)
        }
    };
    if dirs.as_ref().is_some_and(|d| d.superseded()) {
        tracing::warn!("다른 실행이 앱 폴더 이전을 끝내 다시 실행함");
        drop(gui_lock);
        if let Some(g) = app.try_state::<logging::LogGuard>() {
            g.close();
        }
        app.handle().restart();
    }
    // 비정상 종료 감지(DC-F1.2): 표지는 `app.lock`을 쥔 뒤에만 쓴다. 스모크·E2E는 데이터 폴더가 임시 폴더다
    if let Some(run) = begin_crash_run(&gui_lock, &paths.data, chzzk_shell::jobs::now_secs()) {
        // OS 세션 종료(WM_ENDSESSION·macOS 종료 알림·SIGTERM·SIGHUP) → `session_end`(DC-F1.3, F1-M2)
        session_end::install(app.handle(), run.finisher());
        app.manage(run);
    }
    match gui_lock {
        cli::GuiLock::Acquired(lock) => {
            app.manage(lock);
        }
        cli::GuiLock::CliBusy => {
            // 명령줄이 받는 중이면(`cli.lock`이 잠겨 있다) 안내를 보이고 끝낸다(cli-mode.md §6.2 O1 (a)).
            tracing::warn!("명령줄이 데이터 폴더를 쓰는 중이라 이 실행을 끝냄");
            cli_busy_notice(app.handle());
            return Ok(());
        }
        cli::GuiLock::OtherGui => {
            // 같은 순간에 뜬 다른 GUI 실행이 이미 상태를 열었다: 창을 보이지 않고 조용히 끝낸다
            tracing::warn!("다른 실행이 데이터 폴더를 쓰는 중이라 이 실행을 끝냄");
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.hide();
            }
            app.handle().exit(0);
            return Ok(());
        }
        cli::GuiLock::Unavailable(e) => {
            tracing::warn!(error = %e, "데이터 폴더 잠금을 쥐지 못해 잠금 없이 계속함");
        }
    }
    let log_dir = paths.log.clone();
    // 로그인 설정(D5): E2E가 켜졌으면 E2E Worker 주소만, 아니면 빌드 주소(스모크는 빌드 주소를 따른다)
    let version = app.package_info().version.to_string();
    let auth = match auth_setup(e2e_worker, build_worker_base(), &version) {
        Ok(a) => a,
        Err(m) => {
            let e = AppError::internal(m);
            tracing::error!(error = %e.message, "로그인 설정이 올바르지 않음");
            startup_failed(app.handle(), &log_dir, &e, StartupFailure::AuthConfig);
            return Ok(());
        }
    };
    tracing::info!(
        auth = matches!(auth, AuthSetup::Enabled { .. }),
        "로그인 설정"
    );
    let client = client.unwrap_or_else(|| chzzk_core::ClientConfig {
        progress_interval: chzzk_shell::services::PROGRESS_INTERVAL,
        ..chzzk_core::ClientConfig::default()
    });
    let opened = App::open_with_auth(paths, client, legacy_dir.as_deref(), tokio_handle(), auth);
    let state = match opened {
        Ok(s) => s,
        Err(e) => {
            tracing::error!(code = ?e.code, error = %e.message, "앱 상태를 열지 못함");
            startup_failed(app.handle(), &log_dir, &e, open_failure_kind(&e));
            return Ok(());
        }
    };
    let auth_arc = state.auth.clone();
    // 미리보기 주소 base·앱 출처(ACAO)는 OS·dev 여부로 정한다(PV1·PV11)
    watch_protocol::configure(&state, app.config().build.dev_url.as_ref());
    thumb_protocol::configure(&state, app.config().build.dev_url.as_ref());
    // 진단 정보의 웹뷰 버전(DC-F3.5): 시작 때 한 번 묻는다. 못 얻으면 None(보고에는 unknown)
    state.set_webview_version(tauri::webview_version().ok().as_deref());
    watch_library(app.handle(), &state);
    app.manage(state);
    // 크래시 보고 송신기(f2). 세션이 선 뒤 auth 상태 전달이 보내기를 띄운다
    manage_crash_reports(app, &version);
    let io = if isolated { isolated_auth_io() } else { None }
        .unwrap_or_else(|| Arc::new(auth_io::PluginAuthIo(app.handle().clone())));
    app.manage(auth_io::AuthIoState(io));
    if let Some(auth) = auth_arc {
        spawn_auth_tasks(app.handle().clone(), auth);
    }
    app.manage(Quitting::default());
    if !isolated && smoke.is_none() {
        deep_link::listen(app.handle());
    }
    let (notifier, rx) = Notifier::new();
    app.manage(notifier);
    // Linux·BSD: 첫 알림 전에 동작 리스너를 둬 띄운 알림이 추적되게 한다(포커스를 얻으면 완료 알림을 지우려고, 개정 16)
    #[cfg(all(unix, not(target_os = "macos")))]
    crate::sink::track_shown_notifications(app.handle());
    spawn_notifier(app.handle().clone(), rx);
    // 첫 프레임: 보이기 전에 배경을 테마에 맞추고, 프런트 신호가 늦어도 창이 뜨게 안전장치를 건다(platform §2.2)
    // 창이 작업 영역 밖으로 나가지 않게(되살린 크기·위치 포함) 보이기 전에 맞춘다(구현 중 변경 311)
    window_fit::fit_main(app.handle());
    apply_theme(app.handle());
    spawn_deadline(app.handle().clone());
    // Dock·작업 표시줄 진행과 잠자기 방지(1Hz). 격리 실행(스모크·E2E)은 실제 전원 가드를 쓰지 않는다
    let guard = if isolated || smoke.is_some() {
        BoxedGuard::new(chzzk_shell::power::NoopGuard)
    } else {
        BoxedGuard::new(chzzk_shell::power::SystemGuard::spawn())
    };
    app.manage(StatusState::new(guard));
    spawn_status(app.handle().clone());
    // 모두 받은 뒤 동작(f6, 1Hz). 격리 실행은 OS를 부르지 않는 Noop이다(DC-F6.9). 선택은 저장하지 않는다(DC-F6.3)
    let power: Arc<dyn chzzk_shell::power_action::PowerAction> = Arc::from(
        chzzk_shell::power_action::system_power_action(isolated || smoke.is_some()),
    );
    app.manage(after_action::AfterActionState::new(
        power,
        Arc::new(after_action::TauriHost(app.handle().clone())),
    ));
    after_action::spawn_after_action(app.handle().clone());
    // 시간대별 속도 제한: 경계를 지나면 합계 상한을 다시 맞춘다(f7 DC-F7.3 "2초 안")
    spawn_rate_window(app.handle().clone());
    // Windows 릴리스: WebView2 브라우저 단축키·자동완성을 끈다(debug는 건너뛴다)
    #[cfg(windows)]
    if let Some(w) = app.get_webview_window("main") {
        webview_win::harden(&w);
    }
    Ok(())
}

/// 앱 context. E2E 빌드에서 E2E가 켜졌으면(Windows) msedgedriver의 WebView2 인자를 창 설정에 합친다(`e2e::webview2_args`).
fn context() -> tauri::Context<tauri::Wry> {
    #[allow(unused_mut)]
    let mut ctx = tauri::generate_context!();
    #[cfg(all(feature = "e2e", windows))]
    if matches!(e2e::E2eConfig::from_env(), Ok(Some(_))) {
        let env = std::env::var(e2e::WEBVIEW2_ARGS_ENV).ok();
        if let Some(args) = e2e::webview2_args(env.as_deref()) {
            for w in ctx.config_mut().app.windows.iter_mut() {
                w.additional_browser_args = Some(args.clone());
            }
        }
    }
    ctx
}

/// 격리 실행에서 Tauri에 넣을 배치. 둘 다 켜졌으면 `setup`과 같이 E2E가 먼저다. Windows만이다: macOS·Linux의 WebView
/// 데이터 위치는 그대로 둔다.
fn isolated_run_layout(e2e: &Override, smoke: Option<&SmokeConfig>) -> Option<Layout> {
    match e2e {
        Some((layout, _, _)) => Some(layout.clone()),
        None => smoke.map(SmokeConfig::layout),
    }
    .filter(|_| cfg!(windows))
}

pub fn run() {
    // 첫 줄: 프로세스 시작 시각(`t_show_ms`·`t_ready_ms`의 기준)
    show::mark_start();
    // 패닉 기록 훅: 로그 초기화(`try_init`) 결과와 무관하게 먼저 건다(DC-F1.10). 기록 대상은 setup이 잠금 뒤에 넣는다
    chzzk_shell::crash::install_panic_hook();
    let smoke = SmokeConfig::from_env();
    // 반쯤 켜진 E2E는 창을 만들기 전에 멈춘다(WebView가 사용자 폴더를 열지 않게)
    let e2e = e2e_override().unwrap_or_else(|m| panic!("Tauri 앱 만들기 실패: {m}"));
    // 격리 실행(스모크·E2E)은 single-instance를 쓰지 않는다
    let isolated = smoke.is_some() || e2e.is_some();
    // 앱 폴더: 플러그인·WebView가 `setup`보다 먼저 쓰므로 build 전에 정한다. 격리 실행은 이전하지 않는다
    let mut context = context();
    let dirs = if isolated {
        let layout = isolated_run_layout(&e2e, smoke.as_ref());
        app_dirs::prepare_gui(context.config_mut(), layout.as_ref(), None)
    } else {
        app_dirs::prepare_gui(context.config_mut(), None, app_dirs::os_bases())
    };
    let builder = tauri::Builder::default();

    // single-instance는 반드시 첫 플러그인이어야 한다. 두 번째 실행은 기존 창에 포커스만 준다.
    // `--smoke`는 쓰지 않는다: 이미 떠 있는 앱에 포커스만 주고 끝나면 스모크가 아무것도 증명하지 못한다.
    #[cfg(any(target_os = "macos", windows, target_os = "linux"))]
    // 그 실행이 앱 여는 주소를 들고 왔으면 플러그인이 콜백보다 먼저 deep-link로 넘긴다(deep_link.rs).
    let builder = if !isolated {
        builder
            .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
                focus_main(app);
            }))
            .plugin(tauri_plugin_deep_link::init())
    } else {
        builder
    };

    // macOS: 기본 메뉴의 Quit은 `terminate:`라 닫기 가드를 지나치지 않는다(구현 중 변경 52). 같은 메뉴에 보통
    // 항목으로 두고 `request_quit`으로 보낸다. Dock의 "종료"·AppleScript `quit`은 여전히 `terminate:`다.
    // 메뉴는 한국어 표(`menu::MENU`)로 만들고 설정·정보·도움말은 `menu::on_menu_item`이 처리한다.
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(menu::build_menu)
        .on_menu_event(|app, e| menu::on_menu_item(app, &e.id().0));

    // updater: 공개 키는 tauri.conf.json `plugins.updater.pubkey`(= release/updater.pub, pubkey gate). 엔드포인트·헤더는
    // 확인할 때마다 런타임에 넣는다(update_io.rs). JS 권한 없음(capabilities에 없음, docs/design/cicd.md G6).
    // `UpdaterPlugin` 표식이 있어야 확인한다(플러그인 상태가 없을 때 `updater_builder()`는 패닉한다).
    #[cfg(any(target_os = "macos", windows, target_os = "linux"))]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update_io::UpdaterPlugin);

    // 창 위치·크기·최대화 복원. 격리 실행(스모크·E2E)은 사용자의 실제 창 상태 파일을 덮지 않게 등록하지 않는다.
    // Rust 전용이라 capabilities에 `window-state:` 권한을 주지 않는다(JS가 저장·복원을 부를 수 없다).
    #[cfg(any(target_os = "macos", windows, target_os = "linux"))]
    let builder = if !isolated {
        builder.plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(window_state_flags())
                .build(),
        )
    } else {
        builder
    };

    // 받기 전 미리보기 `<video>`가 읽는 사용자 정의 주소(preview.md PV2). 상태가 없으면 503(fail closed)
    let app = thumb_protocol::register(watch_protocol::register(builder))
        .manage(ShowGate::default())
        .manage(deep_link::PendingChannel::default())
        // 아래 플러그인은 Rust에서만 부른다. capabilities에 플러그인 권한을 주지 않는다.
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(move |app| setup(app, smoke, e2e, dirs))
        .invoke_handler(handler())
        .build(context)
        .expect("Tauri 앱 만들기 실패");

    app.run(on_run_event);
}

#[cfg(test)]
mod tests {
    use super::{
        CloseDecision, INSTANCE_LOCK_FILE, InstanceLockState, StartupFailure,
        acquire_instance_lock, auth_setup, close_decision, open_failure_kind,
        startup_failure_message, window_state_flags,
    };
    use chzzk_shell::{AppError, AuthSetup, WorkerBase};
    use std::path::Path;

    fn base(s: &str) -> WorkerBase {
        WorkerBase::parse(s).unwrap()
    }

    /// 명령줄 송신 0(f2 AC-F2-12): 앱 명령줄 진입점은 크래시 보고 송신기를 만들거나 부르지 않는다(GUI setup만 만든다)
    #[test]
    fn cli_entry_never_sends_crash_reports() {
        let src = include_str!("cli.rs");
        for word in [
            "CrashReports",
            "spawn_crash_flush",
            "crash_send",
            "CrashSender",
        ] {
            assert!(!src.contains(word), "cli.rs에 {word}");
        }
    }

    /// `run`이 실제로 넣는 배치: Windows만 격리하고 다른 OS는 Tauri 기본 WebView 위치를 둔다
    #[test]
    fn isolated_layout_is_applied_on_windows_only() {
        let smoke = crate::SmokeConfig::new(None, Some("d".into()), Path::new("t"), 1);
        let l = super::isolated_run_layout(&None, Some(&smoke));
        assert_eq!(l, cfg!(windows).then(|| smoke.layout()));
        assert_eq!(super::isolated_run_layout(&None, None), None);
    }

    #[test]
    fn auth_setup_table() {
        let v = "0.1.0";
        assert!(matches!(auth_setup(None, None, v), Ok(AuthSetup::Disabled)));
        match auth_setup(None, Some("https://w.example.invalid"), v) {
            Ok(AuthSetup::Enabled { base, app_version }) => {
                assert_eq!(base.origin(), "https://w.example.invalid");
                assert_eq!(app_version, v);
            }
            other => panic!("{other:?}"),
        }
        let e = auth_setup(None, Some("nope"), v).unwrap_err();
        assert!(!e.contains("nope"), "{e}");
        // E2E는 빌드 주소를 쓰지 않는다
        assert!(matches!(
            auth_setup(Some(None), Some("https://w.example.invalid"), v),
            Ok(AuthSetup::Disabled)
        ));
        match auth_setup(Some(Some(base("http://127.0.0.1:9"))), None, v) {
            Ok(AuthSetup::Enabled { base, .. }) => assert_eq!(base.origin(), "http://127.0.0.1:9"),
            other => panic!("{other:?}"),
        }
    }

    // 거의 동시에 뜬 두 실행이 둘 다 single-instance를 지나도 매니저는 하나만 연다(구현 중 변경 51(다)).
    #[test]
    fn instance_lock_admits_one_holder_and_frees_on_drop() {
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path().join("data");
        let first = match acquire_instance_lock(&data) {
            InstanceLockState::Acquired(l) => l,
            other => panic!("첫 잠금 실패: {other:?}"),
        };
        assert!(data.join(INSTANCE_LOCK_FILE).is_file());
        assert!(matches!(
            acquire_instance_lock(&data),
            InstanceLockState::HeldElsewhere
        ));
        drop(first);
        assert!(matches!(
            acquire_instance_lock(&data),
            InstanceLockState::Acquired(_)
        ));
    }

    /// 잠금 실패 경로(다른 GUI·명령줄이 쥠, 잠금 불가)에서 종료 표지 바이트 불변, 쥐면 `running`(AC-F1-04)
    #[test]
    fn crash_marker_is_written_only_under_the_app_lock() {
        use chzzk_shell::crash::{CrashStore, EXIT_MARKER_FILE, ExitState};
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        let marker = data.join(EXIT_MARKER_FILE);
        let before = br#"{"state":"running","runId":"other"}"#;
        std::fs::write(&marker, before).unwrap();
        let held = match acquire_instance_lock(&data) {
            InstanceLockState::Acquired(l) => l,
            other => panic!("잠금 실패: {other:?}"),
        };
        let lock = crate::cli::acquire_gui_lock(&data);
        assert!(matches!(lock, crate::cli::GuiLock::OtherGui), "{lock:?}");
        assert!(super::begin_crash_run(&lock, &data, 1_900_000_000).is_none());
        let unavailable = crate::cli::GuiLock::Unavailable(std::io::Error::other("x"));
        assert!(super::begin_crash_run(&unavailable, &data, 1_900_000_000).is_none());
        assert!(
            super::begin_crash_run(&crate::cli::GuiLock::CliBusy, &data, 1_900_000_000).is_none()
        );
        assert_eq!(std::fs::read(&marker).unwrap(), before);
        drop(held);
        let lock = crate::cli::acquire_gui_lock(&data);
        let run = super::begin_crash_run(&lock, &data, 1_900_000_000).expect("쥐면 판정한다");
        // 앞 실행(other)이 running으로 남았으니 unknown 기록이 생긴다
        assert_eq!(run.record().map(|r| r.run_id.as_str()), Some("other"));
        let m = CrashStore::new(&data).marker().unwrap();
        assert_eq!(
            (m.state, m.run_id.as_str()),
            (ExitState::Running, run.run_id())
        );
        run.finish(chzzk_shell::crash::ExitPath::AppExit);
        assert_eq!(
            CrashStore::new(&data).marker().unwrap().state,
            ExitState::Clean
        );
    }

    #[test]
    fn startup_failure_message_names_log_folder_and_hides_raw_error() {
        let e = AppError::internal("jobs.json을 읽지 못함: 권한 없음");
        let m = startup_failure_message(Path::new("/logs/app"), &e, StartupFailure::Storage);
        assert!(
            m.starts_with("작업 목록이나 설정 파일을 열지 못했어요."),
            "{m}"
        );
        assert!(m.contains("로그 폴더: /logs/app"), "{m}");
        assert!(m.ends_with("로그 폴더: /logs/app"), "{m}");
        // 합니다체 원문은 화면에 두지 않는다(로그에만)
        assert!(!m.contains("오류:") && !m.contains("jobs.json"), "{m}");
    }

    #[test]
    fn auth_startup_failure_message_points_to_reinstall() {
        let e = AppError::internal("빌드에 넣은 Worker 주소가 올바르지 않다(예시)");
        let m = startup_failure_message(Path::new("/logs/app"), &e, StartupFailure::AuthConfig);
        assert!(m.starts_with("로그인 서버 설정을 읽지 못했어요."), "{m}");
        assert!(m.contains("다시 다운로드해 설치"), "{m}");
        assert!(!m.contains("디스크"), "{m}");
        assert!(m.contains("로그 폴더: /logs/app"), "{m}");
        assert!(!m.contains("Worker 주소"), "{m}");
    }

    #[test]
    fn open_failure_kind_table() {
        assert_eq!(
            open_failure_kind(&AppError::internal(chzzk_shell::AUTH_CLIENT_FAILED)),
            StartupFailure::AuthConfig
        );
        assert_eq!(
            open_failure_kind(&AppError::internal("jobs.json을 읽지 못함")),
            StartupFailure::Storage
        );
        // 코드가 다르면 같은 문구여도 Storage
        assert_eq!(
            open_failure_kind(&AppError::invalid_input(chzzk_shell::AUTH_CLIENT_FAILED)),
            StartupFailure::Storage
        );
    }

    // 위치·크기·최대화만 저장한다. 보임·전체 화면·꾸밈은 빼야 숨겨 시작이 지켜지고 전체 화면이 복원되지 않는다
    #[test]
    fn window_state_saves_position_size_and_maximized_only() {
        use tauri_plugin_window_state::StateFlags;
        let f = window_state_flags();
        assert!(f.contains(StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED));
        for off in [
            StateFlags::VISIBLE,
            StateFlags::FULLSCREEN,
            StateFlags::DECORATIONS,
        ] {
            assert!(!f.intersects(off), "{off:?}");
        }
    }

    // 격리 실행(스모크·E2E)에는 등록하지 않는다: 소스에서 isolated 분기 안에 있는지 글자로 확인한다
    #[test]
    fn window_state_plugin_is_skipped_for_isolated_runs() {
        let src = include_str!("lib.rs");
        let at = src.find("tauri_plugin_window_state::Builder").unwrap();
        let before = &src[..at];
        let guard = before.rfind("if !isolated").unwrap();
        // 등록 바로 앞 분기가 isolated 검사다(그 사이에 다른 블록이 끼지 않는다)
        assert!(at - guard < 200, "{}", at - guard);
    }

    // 시간대별 속도 제한(f7 DC-F7.3): 경계 반영 틱은 setup이 늘 띄운다. 셸 시험은 apply_rate_limits_at을
    // 직접 부르므로 이 배선 한 줄이 빠져도 잡히지 않는다: setup 본문에 조건 없이 있는지 글자로 확인한다
    #[test]
    fn setup_spawns_rate_window_tick() {
        let src = include_str!("lib.rs");
        let start = src.find("\nfn setup<R: Runtime>(").unwrap();
        let body = &src[start..];
        let body = &body[..body.find("\n}\n").unwrap()];
        let line = "\n    spawn_rate_window(app.handle().clone());\n";
        assert_eq!(
            body.matches(line).count(),
            1,
            "setup이 경계 틱을 띄우지 않는다"
        );
    }

    // 예약 판정(f7 DC-F7.1·F7.7): 셸 시험은 tick_schedules_at을 직접 부르므로, setup이 띄우는 1초 틱이 예약 판정을
    // 부르는지 글자로 확인한다(빠지면 예약이 영영 시작하지 않는데 다른 시험은 녹색이다)
    #[test]
    fn rate_window_tick_also_ticks_schedules() {
        let body = fn_body(
            include_str!("lib.rs"),
            "pub fn spawn_rate_window<R: Runtime>(",
        );
        let tick = body.find("iv.tick().await;").unwrap();
        let call = body
            .find("app.tick_schedules();")
            .expect("예약 판정 호출 없음");
        assert!(call > tick, "틱 안에서 불러야 한다");
        assert_eq!(body.matches("app.tick_schedules();").count(), 1);
    }

    /// 알림 추적 순서(개정 16, F4-M2 리뷰 D1): 플러그인은 동작 리스너가 있을 때 띄운 알림만 추적하므로, Linux·BSD의
    /// 리스너 등록은 알림 태스크보다 먼저여야 한다. 빠지거나 뒤로 가면 포커스 때 완료 알림이 지워지지 않는데 시험 앱에서는
    /// 관찰할 수 없어 글자로 지킨다.
    #[test]
    fn notification_tracking_comes_before_the_notifier() {
        let setup = fn_body(include_str!("lib.rs"), "\nfn setup<R: Runtime>(");
        let line = "\n    #[cfg(all(unix, not(target_os = \"macos\")))]\n    crate::sink::track_shown_notifications(app.handle());\n";
        assert_eq!(setup.matches(line).count(), 1, "리스너 등록이 없다");
        let track = setup.find(line).unwrap();
        let spawn = setup
            .find("\n    spawn_notifier(app.handle().clone(), rx);\n")
            .expect("알림 태스크 없음");
        assert!(track < spawn, "리스너는 알림 태스크보다 먼저");
    }

    /// 함수 본문(시그니처 줄부터 첫 `\n}\n`까지)
    fn fn_body<'a>(src: &'a str, sig: &str) -> &'a str {
        let start = src.find(sig).unwrap_or_else(|| panic!("{sig} 없음"));
        let body = &src[start..];
        &body[..body.find("\n}\n").unwrap()]
    }

    /// 크래시 보고 송신 배선(f2 DC-F2.6, F2-M3 리뷰 D4): 송신기는 setup이 만들고, 세션이 서면(상태 전달)·D10 결정 뒤
    /// (`resolve_crash_report`) 보내기를 띄운다. 어느 줄이 빠져도 송신이 한 번도 나가지 않는데 다른 테스트는 녹색이라
    /// 소스로 지킨다. 자동 동의 유효값은 띄우는 쪽에서 미리 읽지 않고 송신기에 설정을 넘긴다(리뷰 D2)
    #[test]
    fn crash_flush_is_wired() {
        let lib = include_str!("lib.rs");
        let setup = fn_body(lib, "\nfn setup<R: Runtime>(");
        assert_eq!(
            setup
                .matches("\n    manage_crash_reports(app, &version);\n")
                .count(),
            1,
            "setup이 송신기를 만들지 않는다"
        );
        let auth = fn_body(lib, "\npub fn spawn_auth_tasks<R: Runtime>(");
        assert_eq!(
            auth.matches(
                "\n        if st.phase == AuthPhase::SignedIn {\n            spawn_crash_flush(&h);\n        }\n"
            )
            .count(),
            1,
            "세션이 선 뒤 보내기를 띄우지 않는다"
        );
        // 로그인이 풀리면 끝난 뒤 동작을 닫는다(F6-M3 리뷰 D1): 틱의 뒷받침보다 먼저, 상태가 바뀌는 그 자리에서
        assert_eq!(
            auth.matches(
                "\n        if st.phase != AuthPhase::SignedIn {\n            after_action::on_signed_out(&h);\n        }\n"
            )
            .count(),
            1,
            "로그인이 풀려도 끝난 뒤 동작을 닫지 않는다"
        );
        let flush = fn_body(lib, "\npub fn spawn_crash_flush<R: Runtime>(");
        assert!(
            flush.contains("sender.flush(&app.settings).await;"),
            "송신기에 설정을 넘기지 않는다"
        );
        assert!(
            !flush.contains("crash_report_auto"),
            "자동 동의 유효값을 띄우기 전에 읽는다(끔 뒤 낡은 값)"
        );
        let cmds = include_str!("commands.rs");
        let resolve = fn_body(cmds, "\npub async fn resolve_crash_report<R: Runtime>(");
        let after = resolve
            .find("sender.resolve(&state.settings, decision).await?;")
            .expect("resolve 호출");
        assert!(
            resolve[after..].contains("\n    crate::spawn_crash_flush(&app);\n"),
            "D10 결정 뒤 보내기를 띄우지 않는다"
        );
    }

    #[test]
    fn close_decision_table() {
        let ask = |running, scheduled| CloseDecision::Ask { running, scheduled };
        // 받는 중인 작업도 아직 시각 안 온 예약도 없으면 그대로 닫는다(T69.3).
        assert_eq!(close_decision(false, 0, 0, true), CloseDecision::Allow);
        // 받는 중이면 D1.
        assert_eq!(close_decision(false, 2, 0, true), ask(2, 0));
        // 받는 중 0 + 예약 1 → D1 예약 판(f7 DC-F7.8, AC-F7-14).
        assert_eq!(close_decision(false, 0, 1, true), ask(0, 1));
        // 받는 중과 예약이 함께면 묻기는 하나(프런트가 보통 D1을 고른다), 두 수를 다 싣는다.
        assert_eq!(close_decision(false, 1, 3, true), ask(1, 3));
        // main 창이 이미 없으면 D1을 띄울 곳이 없다: 막지 않는다(창 없는 프로세스가 남지 않게). 예약만 있어도 같다.
        assert_eq!(close_decision(false, 1, 0, false), CloseDecision::Allow);
        assert_eq!(close_decision(false, 0, 2, false), CloseDecision::Allow);
        // quit 중에는 작업 수·예약·창과 무관하게 조용히 막는다(quit이 저장을 마치고 직접 끝낸다).
        assert_eq!(
            close_decision(true, 0, 0, true),
            CloseDecision::PreventSilently
        );
        assert_eq!(
            close_decision(true, 3, 1, false),
            CloseDecision::PreventSilently
        );
        assert_eq!(
            close_decision(true, 0, 1, true),
            CloseDecision::PreventSilently
        );
    }
}

/// Worker 주소 규칙 표(`build_rules.rs`는 build.rs와 이 테스트가 include!로 함께 쓴다)
#[cfg(test)]
mod build_rules_tests {
    include!("../build_rules.rs");

    const ACCEPTED_BOTH: [&str; 5] = [
        "https://worker.example.invalid",
        "https://a-b.c1.example.invalid:8443",
        "https://127.0.0.1:8787",
        "https://10.0.0.1",
        "https://x.1a",
    ];
    const ACCEPTED_DEBUG_ONLY: [&str; 4] = [
        "http://127.0.0.1:8787",
        "http://localhost:8787",
        "http://[::1]:8787",
        "http://localhost",
    ];

    fn rejected() -> Vec<&'static str> {
        vec![
            "https://x.example.invalid/",
            "https://x.example.invalid/api",
            "https://x.example.invalid?q",
            "https://x.example.invalid#f",
            "https://u@x.example.invalid",
            "https://X.example.invalid",
            "https://x.example.invalid:443",
            "https://x.example.invalid:0",
            "https://x.example.invalid:65536",
            "https://x.example.invalid:",
            "https://x.example.invalid:12a",
            "https://x.example.invalid:0443",
            "ftp://x.example.invalid",
            " https://x.example.invalid",
            "https://x.example.invalid ",
            "https://-x.example.invalid",
            "https://x..invalid",
            "https://",
            "https://[2001:db8::1]",
            "https://[::1",
            "https://ex\u{e4}mple.invalid",
            // 마지막 조각이 숫자면 URL이 IPv4로 읽는다: 정규형 점 넷 10진만(구현 중 변경 58 (나))
            "https://a.1",
            "https://127.1",
            "https://0x7f.0.0.1",
            "https://01.2.3.4",
            "https://127.0.0.01",
            "https://1.2.3.4.5",
            "https://256.0.0.1",
            "https://a.0x",
            "https://a.0x1f",
            "https://2130706433",
        ]
    }

    // build.rs만 쓰는 상수가 테스트 모듈에서 dead_code가 되지 않게 하고, env! 리터럴을 이 이름에 묶는다
    #[test]
    fn rustc_env_name_matches_env_macro() {
        assert_eq!(WORKER_BASE_RUSTC_ENV, "CHZZK_WORKER_BASE_BUILD");
        assert_eq!(WORKER_BASE_ENV, "CHZZK_WORKER_BASE");
        assert_eq!(LOOPBACK_HOSTS, ["localhost", "127.0.0.1", "[::1]"]);
    }

    #[test]
    fn release_requires_a_base() {
        for v in [None, Some("")] {
            let e = worker_base_rule("release", v).unwrap_err();
            assert!(e.contains("CHZZK_WORKER_BASE"), "{e}");
        }
    }

    #[test]
    fn debug_without_base_is_off() {
        for v in [None, Some("")] {
            assert_eq!(worker_base_rule("debug", v), Ok(WorkerBaseRule::Off));
        }
    }

    #[test]
    fn accepted_origins() {
        for v in ACCEPTED_BOTH {
            for p in ["release", "debug"] {
                assert_eq!(
                    worker_base_rule(p, Some(v)),
                    Ok(WorkerBaseRule::On(v.to_string())),
                    "{p} {v}"
                );
            }
        }
        for v in ACCEPTED_DEBUG_ONLY {
            assert_eq!(
                worker_base_rule("debug", Some(v)),
                Ok(WorkerBaseRule::On(v.to_string())),
                "debug {v}"
            );
            assert!(worker_base_rule("release", Some(v)).is_err(), "release {v}");
        }
    }

    #[test]
    fn rejected_origins() {
        for v in rejected() {
            for p in ["release", "debug"] {
                assert!(worker_base_rule(p, Some(v)).is_err(), "{p} {v:?}");
            }
        }
        for v in [
            "http://10.0.0.1",
            "http://example.invalid",
            "http://127.0.0.1:80",
        ] {
            assert!(worker_base_rule("debug", Some(v)).is_err(), "debug {v}");
        }
    }

    #[test]
    fn errors_never_echo_the_value() {
        let mut all = rejected();
        all.extend([
            "http://10.0.0.1",
            "http://example.invalid",
            "http://127.0.0.1:80",
        ]);
        for v in all {
            let e = worker_base_rule("debug", Some(v)).unwrap_err();
            for needle in ["example", "invalid", "10.0.0.1"] {
                assert!(!e.contains(needle), "{needle} in {e}");
            }
        }
    }

    #[test]
    fn accepted_values_are_worker_base_origins() {
        for v in ACCEPTED_BOTH.iter().chain(ACCEPTED_DEBUG_ONLY.iter()) {
            assert_eq!(
                chzzk_shell::WorkerBase::parse(v).unwrap().origin(),
                *v,
                "{v}"
            );
        }
    }
}
