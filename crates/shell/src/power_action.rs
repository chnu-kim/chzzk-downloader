//! 모두 받은 뒤 절전·끄기를 OS에 요청한다(UI 개편 기능 F6, 결정 DC-F6.8~F6.11).
//!
//! OS 전원 심볼은 `power*` 파일에만 둔다(`release-hygiene` 소스 훑기 DX15). 정책:
//!
//! - **다른 앱을 강제로 닫지 않는다**(DC-F6.8). Windows 끄기 플래그는 `EWX_POWEROFF` 한 비트뿐이고, 그 밖의 비트는
//!   넣지 않는다(DX14가 강제 계열 이름을 소스 어디에도 못 쓰게 막는다).
//! - Windows는 호출 직전에 종료 권한(`SE_SHUTDOWN_NAME`)을 켜고 호출 뒤 다시 끈다. 관리자 승격은 하지 않는다(DC-F6.9).
//! - Linux는 logind D-Bus `PowerOff(false)`·`Suspend(false)`를 부른다. 하위 프로세스는 띄우지 않는다. 고를 수 있는지는
//!   컨트롤을 켤 때(`capabilities`)와 실행 직전 두 번 `Can*`로 묻는다(DC-F6.11).
//! - macOS는 실측 전이라 둘 다 고를 수 없다(DC-F6.10).
//! - 격리 실행(스모크·E2E)은 `NoopAction`이다(DC-F6.9). 명령줄 모드에는 넣지 않는다(DC-F6.12).
//!
//! 카운트다운·발동 판정·종료 처리 순서는 이 모듈 밖(F6-M2·M3)이다. 이 모듈은 "할 수 있나"와 "요청하기"만 한다.

/// 끝난 뒤 동작 중 OS에 요청하는 두 가지.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PowerOp {
    /// 절전(잠자기).
    Sleep,
    /// 끄기.
    ShutDown,
}

/// 고를 수 없는 이유(화면의 이유 한 줄 C-f6-6을 고르는 근거. 문구는 F6-M4).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnavailableReason {
    /// 이 OS에서 아직 실측으로 확인하지 않았다(macOS, DC-F6.10).
    NotVerified,
    /// OS가 이 사용자에게 허락하지 않는다(logind `no`·`challenge`).
    NotPermitted,
    /// 이 환경에서 쓸 수 없다(logind `na`, 버스·login1 없음, 모르는 답, 지원하지 않는 OS).
    NotSupported,
}

/// 한 동작을 고를 수 있는지.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Availability {
    Available,
    Unavailable(UnavailableReason),
}

impl Availability {
    pub fn is_available(self) -> bool {
        matches!(self, Availability::Available)
    }
}

/// 두 동작의 상태. 컨트롤을 켤 때 한 번 읽는다.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PowerCapabilities {
    pub sleep: Availability,
    pub shut_down: Availability,
}

impl PowerCapabilities {
    pub const ALL_AVAILABLE: PowerCapabilities = PowerCapabilities {
        sleep: Availability::Available,
        shut_down: Availability::Available,
    };

    pub fn of(&self, op: PowerOp) -> Availability {
        match op {
            PowerOp::Sleep => self.sleep,
            PowerOp::ShutDown => self.shut_down,
        }
    }
}

/// 요청이 실패한 이유. 사용자 안내(C-f6-13)는 원문을 보이지 않으므로 `Failed`의 글은 로그용이다.
/// `Failed`에는 호출 이름과 오류 이름·코드만 담는다: OS·버스 오류 설명 원문(logind 막기 오류의 사용자 이름·PID 등)은 버린다
/// (`windows_impl::win_failure`, `logind::bus_failure`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PowerActionError {
    /// 실행 직전에 다시 물었더니 고를 수 없게 됐다(또는 처음부터 고를 수 없다).
    Unavailable(UnavailableReason),
    /// 다른 프로그램의 막기(logind `inhibitor-blocked`)로 지금은 할 수 없다.
    Blocked,
    /// OS 호출이 실패했다. 글은 호출 이름과 오류 이름·코드뿐이다.
    Failed(String),
}

impl std::fmt::Display for PowerActionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PowerActionError::Unavailable(r) => write!(f, "고를 수 없음({r:?})"),
            PowerActionError::Blocked => f.write_str("다른 프로그램이 막고 있음"),
            PowerActionError::Failed(e) => write!(f, "요청 실패: {e}"),
        }
    }
}

impl std::error::Error for PowerActionError {}

/// 절전·끄기를 묻고 요청하는 쪽. 테스트는 가짜로 순서·실패 분기를 본다.
pub trait PowerAction: Send + Sync {
    /// 두 동작을 지금 고를 수 있는지.
    fn capabilities(&self) -> PowerCapabilities;
    /// 절전을 요청한다. Windows는 깨어난 뒤에야 돌아올 수 있다.
    fn sleep(&self) -> Result<(), PowerActionError>;
    /// 끄기를 요청한다. 성공해도 OS가 실제로 끄는 것은 나중이다(요청은 비동기).
    fn shut_down(&self) -> Result<(), PowerActionError>;

    /// `op`를 요청한다.
    fn request(&self, op: PowerOp) -> Result<(), PowerActionError> {
        match op {
            PowerOp::Sleep => self.sleep(),
            PowerOp::ShutDown => self.shut_down(),
        }
    }
}

/// 아무것도 하지 않는 동작(격리 실행·테스트: 사용자의 컴퓨터를 재우거나 끄지 않는다). 둘 다 고를 수 있다고 답한다.
#[derive(Debug, Default, Clone, Copy)]
pub struct NoopAction;

impl PowerAction for NoopAction {
    fn capabilities(&self) -> PowerCapabilities {
        PowerCapabilities::ALL_AVAILABLE
    }

    fn sleep(&self) -> Result<(), PowerActionError> {
        Ok(())
    }

    fn shut_down(&self) -> Result<(), PowerActionError> {
        Ok(())
    }
}

/// 이 OS에서 고를 수 없는 동작(macOS 실측 전, 지원하지 않는 OS). 요청하면 늘 같은 이유로 거절한다.
#[derive(Debug, Clone, Copy)]
pub struct UnavailableAction(pub UnavailableReason);

impl PowerAction for UnavailableAction {
    fn capabilities(&self) -> PowerCapabilities {
        PowerCapabilities {
            sleep: Availability::Unavailable(self.0),
            shut_down: Availability::Unavailable(self.0),
        }
    }

    fn sleep(&self) -> Result<(), PowerActionError> {
        Err(PowerActionError::Unavailable(self.0))
    }

    fn shut_down(&self) -> Result<(), PowerActionError> {
        Err(PowerActionError::Unavailable(self.0))
    }
}

/// 어떤 구현을 쓸지(OS 호출 없이 시험하려고 고르기와 만들기를 나눈다).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PowerActionKind {
    Noop,
    Windows,
    Logind,
    Unavailable(UnavailableReason),
}

/// 격리 여부와 OS로 구현을 고른다. 격리 실행은 OS와 상관없이 `Noop`이다.
pub fn select_kind(isolated: bool, os: &str) -> PowerActionKind {
    if isolated {
        return PowerActionKind::Noop;
    }
    match os {
        "windows" => PowerActionKind::Windows,
        "linux" => PowerActionKind::Logind,
        "macos" => PowerActionKind::Unavailable(UnavailableReason::NotVerified),
        _ => PowerActionKind::Unavailable(UnavailableReason::NotSupported),
    }
}

/// 이 실행의 동작을 만든다. `isolated`는 스모크·E2E 실행이다(잠자기 방지 `NoopGuard`와 같은 분기).
pub fn system_power_action(isolated: bool) -> Box<dyn PowerAction> {
    match select_kind(isolated, std::env::consts::OS) {
        PowerActionKind::Noop => Box::new(NoopAction),
        #[cfg(windows)]
        PowerActionKind::Windows => {
            Box::new(windows_impl::WindowsAction(windows_impl::SystemWinApi))
        }
        #[cfg(target_os = "linux")]
        PowerActionKind::Logind => Box::new(logind::LogindAction(logind::SystemBus)),
        PowerActionKind::Unavailable(r) => Box::new(UnavailableAction(r)),
        // 이 OS에서 만들 수 없는 구현(고르기는 OS 이름을 따르므로 닿지 않는다)
        _ => Box::new(UnavailableAction(UnavailableReason::NotSupported)),
    }
}

// ---- Windows ----

/// Windows 호출 순서·플래그(실제 API는 seam 뒤). 순서 시험을 모든 OS에서 돌리려고 `test`에서도 컴파일한다.
#[cfg(any(windows, test))]
mod windows_impl {
    use super::{Availability, PowerAction, PowerActionError, PowerCapabilities};

    /// 로그용 실패 글: API 이름과 오류 코드만 남긴다. 시스템 메시지 원문은 버린다(`PowerActionError` 약속).
    pub(crate) fn win_failure(api: &str, code: i32) -> String {
        format!("{api}: 코드 {:#010x}", code as u32)
    }

    /// `ExitWindowsEx` 플래그: `EWX_POWEROFF`(0x8) 한 비트. 강제 계열 비트는 넣지 않는다(DC-F6.8).
    pub(crate) const SHUTDOWN_FLAGS: u32 = 0x0000_0008;
    /// 계획된 종료 사유: `SHTDN_REASON_MAJOR_OTHER | SHTDN_REASON_MINOR_OTHER | SHTDN_REASON_FLAG_PLANNED`.
    pub(crate) const SHUTDOWN_REASON: u32 = 0x8000_0000;

    /// Windows API seam. 실제 구현은 `SystemWinApi`, 시험은 호출을 기록하는 가짜.
    pub(crate) trait WinApi: Send + Sync {
        /// 이 프로세스 토큰의 종료 권한을 켜거나 끈다.
        fn set_shutdown_privilege(&self, enabled: bool) -> Result<(), String>;
        fn exit_windows(&self, flags: u32, reason: u32) -> Result<(), String>;
        /// `SetSuspendState(FALSE, FALSE, FALSE)`: 최대 절전 아님·강제 아님·깨우기 이벤트 유지.
        fn set_suspend_state(&self) -> Result<(), String>;
    }

    pub(crate) struct WindowsAction<A>(pub(crate) A);

    impl<A: WinApi> WindowsAction<A> {
        /// 권한을 켜고 `f`를 부른 뒤 결과와 상관없이 권한을 끈다. 켜지 못하면 부르지 않는다.
        fn with_privilege(
            &self,
            f: impl FnOnce(&A) -> Result<(), String>,
        ) -> Result<(), PowerActionError> {
            self.0
                .set_shutdown_privilege(true)
                .map_err(PowerActionError::Failed)?;
            let result = f(&self.0).map_err(PowerActionError::Failed);
            if let Err(e) = self.0.set_shutdown_privilege(false) {
                tracing::warn!(error = %e, "종료 권한을 다시 끄지 못했다");
            }
            result
        }
    }

    impl<A: WinApi> PowerAction for WindowsAction<A> {
        fn capabilities(&self) -> PowerCapabilities {
            PowerCapabilities {
                sleep: Availability::Available,
                shut_down: Availability::Available,
            }
        }

        fn sleep(&self) -> Result<(), PowerActionError> {
            self.with_privilege(|api| api.set_suspend_state())
        }

        fn shut_down(&self) -> Result<(), PowerActionError> {
            self.with_privilege(|api| api.exit_windows(SHUTDOWN_FLAGS, SHUTDOWN_REASON))
        }
    }

    /// 실제 Windows API.
    #[cfg(windows)]
    pub(crate) struct SystemWinApi;

    #[cfg(windows)]
    impl WinApi for SystemWinApi {
        fn set_shutdown_privilege(&self, enabled: bool) -> Result<(), String> {
            use windows::Win32::Foundation::{
                CloseHandle, ERROR_NOT_ALL_ASSIGNED, GetLastError, HANDLE, LUID,
            };
            use windows::Win32::Security::{
                AdjustTokenPrivileges, LUID_AND_ATTRIBUTES, LookupPrivilegeValueW,
                SE_PRIVILEGE_ENABLED, SE_SHUTDOWN_NAME, TOKEN_ADJUST_PRIVILEGES, TOKEN_PRIVILEGES,
                TOKEN_PRIVILEGES_ATTRIBUTES, TOKEN_QUERY,
            };
            use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

            // SAFETY: 이 프로세스의 의사 핸들로 토큰을 열고, 지역 구조체만 넘기며, 연 토큰은 아래에서 닫는다.
            unsafe {
                let mut token = HANDLE::default();
                OpenProcessToken(
                    GetCurrentProcess(),
                    TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY,
                    &mut token,
                )
                .map_err(|e| win_failure("OpenProcessToken", e.code().0))?;
                let result = (|| {
                    let mut luid = LUID::default();
                    LookupPrivilegeValueW(None, SE_SHUTDOWN_NAME, &mut luid)
                        .map_err(|e| win_failure("LookupPrivilegeValueW", e.code().0))?;
                    let state = TOKEN_PRIVILEGES {
                        PrivilegeCount: 1,
                        Privileges: [LUID_AND_ATTRIBUTES {
                            Luid: luid,
                            Attributes: if enabled {
                                SE_PRIVILEGE_ENABLED
                            } else {
                                TOKEN_PRIVILEGES_ATTRIBUTES(0)
                            },
                        }],
                    };
                    AdjustTokenPrivileges(token, false, Some(&state), 0, None, None)
                        .map_err(|e| win_failure("AdjustTokenPrivileges", e.code().0))?;
                    // 성공을 돌려줘도 권한이 토큰에 없으면 이 값으로 알린다
                    if GetLastError() == ERROR_NOT_ALL_ASSIGNED {
                        return Err("AdjustTokenPrivileges: 권한이 토큰에 없음".to_string());
                    }
                    Ok(())
                })();
                let _ = CloseHandle(token);
                result
            }
        }

        fn exit_windows(&self, flags: u32, reason: u32) -> Result<(), String> {
            use windows::Win32::System::Shutdown::{
                EXIT_WINDOWS_FLAGS, ExitWindowsEx, SHUTDOWN_REASON,
            };
            // SAFETY: 값 인자만 넘긴다. 요청은 비동기이고 이 프로세스에도 종료 질의 메시지가 온다.
            unsafe { ExitWindowsEx(EXIT_WINDOWS_FLAGS(flags), SHUTDOWN_REASON(reason)) }
                .map_err(|e| win_failure("ExitWindowsEx", e.code().0))
        }

        fn set_suspend_state(&self) -> Result<(), String> {
            use windows::Win32::System::Power::SetSuspendState;
            // SAFETY: 값 인자만 넘긴다. 깨어난 뒤에 돌아온다.
            if unsafe { SetSuspendState(false, false, false) } {
                Ok(())
            } else {
                let code = std::io::Error::last_os_error().raw_os_error().unwrap_or(0);
                Err(win_failure("SetSuspendState", code))
            }
        }
    }

    #[cfg(all(test, windows))]
    mod constants {
        // 손으로 적은 값이 windows 크레이트의 상수와 같다
        #[test]
        fn flags_and_reason_match_the_windows_crate() {
            use windows::Win32::System::Shutdown::{
                EWX_POWEROFF, SHTDN_REASON_FLAG_PLANNED, SHTDN_REASON_MAJOR_OTHER,
                SHTDN_REASON_MINOR_OTHER,
            };
            assert_eq!(super::SHUTDOWN_FLAGS, EWX_POWEROFF.0);
            assert_eq!(
                super::SHUTDOWN_REASON,
                SHTDN_REASON_MAJOR_OTHER.0
                    | SHTDN_REASON_MINOR_OTHER.0
                    | SHTDN_REASON_FLAG_PLANNED.0
            );
        }
    }
}

// ---- Linux(logind) ----

/// logind 판정·순서(버스는 seam 뒤). 판정 시험을 모든 OS에서 돌리려고 `test`에서도 컴파일한다.
#[cfg(any(target_os = "linux", test))]
mod logind {
    use super::{
        Availability, PowerAction, PowerActionError, PowerCapabilities, UnavailableReason,
    };

    /// logind 메서드 쌍.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub(crate) enum Verb {
        PowerOff,
        Suspend,
    }

    impl Verb {
        pub(crate) fn can_method(self) -> &'static str {
            match self {
                Verb::PowerOff => "CanPowerOff",
                Verb::Suspend => "CanSuspend",
            }
        }

        pub(crate) fn method(self) -> &'static str {
            match self {
                Verb::PowerOff => "PowerOff",
                Verb::Suspend => "Suspend",
            }
        }
    }

    /// logind 버스 seam. 실제는 `SystemBus`, 시험은 답을 정해 둔 가짜.
    pub(crate) trait LoginBus: Send + Sync {
        /// `Can*`의 답(`yes`·`no`·`challenge`·`na`·`inhibitor-blocked`).
        fn can(&self, verb: Verb) -> Result<String, String>;
        /// `PowerOff(false)`·`Suspend(false)`(interactive = false).
        fn call(&self, verb: Verb) -> Result<(), String>;
    }

    /// 고를 수 없는 답의 이유. `yes`·`inhibitor-blocked`는 없음(고를 수 있다).
    fn reason(answer: &str) -> Option<UnavailableReason> {
        match answer {
            "yes" | "inhibitor-blocked" => None,
            "no" | "challenge" => Some(UnavailableReason::NotPermitted),
            // na, 모르는 답
            _ => Some(UnavailableReason::NotSupported),
        }
    }

    /// `Can*` 답 → 고를 수 있는지. `inhibitor-blocked`는 켜 두고 실행 때 실패로 알린다(DC-F6.11). 버스 오류는 쓸 수 없음.
    pub(crate) fn availability(answer: &Result<String, String>) -> Availability {
        match answer {
            Ok(a) => reason(a).map_or(Availability::Available, Availability::Unavailable),
            Err(_) => Availability::Unavailable(UnavailableReason::NotSupported),
        }
    }

    /// 로그용 실패 글: 호출 이름과 D-Bus 오류 이름만 남긴다. 오류 설명 원문은 버린다: logind의 막기 오류
    /// (`BlockedByInhibitorLock`)는 막은 프로그램·PID·사용자 이름·사유를 설명에 싣는다(`PowerActionError` 약속).
    /// 이름도 D-Bus 오류 이름에 쓸 수 있는 글자(영숫자·`.`·`_`, 255자 이하)가 아니면 버린다.
    pub(crate) fn bus_failure(context: &str, error_name: Option<&str>) -> String {
        match error_name {
            Some(n)
                if !n.is_empty()
                    && n.len() <= 255
                    && n.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_') =>
            {
                format!("{context}: {n}")
            }
            Some(_) => format!("{context}: 알 수 없는 오류 이름"),
            None => format!("{context}: 버스 오류"),
        }
    }

    pub(crate) struct LogindAction<B>(pub(crate) B);

    impl<B: LoginBus> LogindAction<B> {
        /// 실행 직전에 다시 묻고(`yes`일 때만) 부른다. 버스 오류는 실패로 한 번 돌려준다(다시 시도하지 않는다).
        fn run(&self, verb: Verb) -> Result<(), PowerActionError> {
            match self.0.can(verb) {
                Err(e) => Err(PowerActionError::Failed(e)),
                Ok(a) if a == "yes" => self.0.call(verb).map_err(PowerActionError::Failed),
                Ok(a) if a == "inhibitor-blocked" => Err(PowerActionError::Blocked),
                Ok(a) => Err(PowerActionError::Unavailable(
                    reason(&a).unwrap_or(UnavailableReason::NotSupported),
                )),
            }
        }
    }

    impl<B: LoginBus> PowerAction for LogindAction<B> {
        fn capabilities(&self) -> PowerCapabilities {
            PowerCapabilities {
                sleep: availability(&self.0.can(Verb::Suspend)),
                shut_down: availability(&self.0.can(Verb::PowerOff)),
            }
        }

        fn sleep(&self) -> Result<(), PowerActionError> {
            self.run(Verb::Suspend)
        }

        fn shut_down(&self) -> Result<(), PowerActionError> {
            self.run(Verb::PowerOff)
        }
    }

    /// 실제 시스템 버스. 부를 때마다 연결한다(드물게 부르므로 연결을 쥐고 있지 않는다).
    #[cfg(target_os = "linux")]
    pub(crate) struct SystemBus;

    #[cfg(target_os = "linux")]
    impl SystemBus {
        fn proxy<'a>(
            conn: &zbus::blocking::Connection,
        ) -> Result<zbus::blocking::Proxy<'a>, String> {
            zbus::blocking::Proxy::new(
                conn,
                "org.freedesktop.login1",
                "/org/freedesktop/login1",
                "org.freedesktop.login1.Manager",
            )
            .map_err(|e| bus_failure("login1 proxy", error_name(&e).as_deref()))
        }
    }

    /// zbus 오류의 D-Bus 오류 이름(답으로 온 오류만). 설명 원문은 꺼내지 않는다.
    #[cfg(target_os = "linux")]
    pub(crate) fn error_name(e: &zbus::Error) -> Option<String> {
        use zbus::DBusError as _;
        match e {
            zbus::Error::MethodError(name, _, _) => Some(name.as_str().to_owned()),
            zbus::Error::FDO(fdo) => Some(fdo.name().as_str().to_owned()),
            _ => None,
        }
    }

    #[cfg(target_os = "linux")]
    impl LoginBus for SystemBus {
        fn can(&self, verb: Verb) -> Result<String, String> {
            let conn = zbus::blocking::Connection::system()
                .map_err(|e| bus_failure("system bus", error_name(&e).as_deref()))?;
            Self::proxy(&conn)?
                .call::<_, _, String>(verb.can_method(), &())
                .map_err(|e| bus_failure(verb.can_method(), error_name(&e).as_deref()))
        }

        fn call(&self, verb: Verb) -> Result<(), String> {
            let conn = zbus::blocking::Connection::system()
                .map_err(|e| bus_failure("system bus", error_name(&e).as_deref()))?;
            Self::proxy(&conn)?
                .call::<_, _, ()>(verb.method(), &(false,))
                .map_err(|e| bus_failure(verb.method(), error_name(&e).as_deref()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::logind::{self, LoginBus, LogindAction, Verb};
    use super::windows_impl::{SHUTDOWN_FLAGS, SHUTDOWN_REASON, WinApi, WindowsAction};
    use super::*;
    use std::sync::Mutex;

    // ---- 고르기·Noop·고를 수 없음 ----

    #[test]
    fn isolated_runs_always_get_noop() {
        for os in ["windows", "linux", "macos", "freebsd"] {
            assert_eq!(select_kind(true, os), PowerActionKind::Noop, "{os}");
        }
    }

    #[test]
    fn kind_per_os() {
        assert_eq!(select_kind(false, "windows"), PowerActionKind::Windows);
        assert_eq!(select_kind(false, "linux"), PowerActionKind::Logind);
        assert_eq!(
            select_kind(false, "macos"),
            PowerActionKind::Unavailable(UnavailableReason::NotVerified)
        );
        assert_eq!(
            select_kind(false, "freebsd"),
            PowerActionKind::Unavailable(UnavailableReason::NotSupported)
        );
    }

    #[test]
    fn isolated_system_action_is_noop() {
        // 격리 실행이므로 실제로 재우거나 끄지 않는다(Noop이 아니면 이 시험이 컴퓨터를 재운다)
        let a = system_power_action(true);
        assert_eq!(a.capabilities(), PowerCapabilities::ALL_AVAILABLE);
        assert_eq!(a.request(PowerOp::Sleep), Ok(()));
        assert_eq!(a.request(PowerOp::ShutDown), Ok(()));
    }

    #[test]
    fn macos_cannot_choose_either() {
        // macOS 실측 전: 둘 다 고를 수 없고, 요청해도 거절(DC-F6.10)
        let a = UnavailableAction(UnavailableReason::NotVerified);
        let caps = a.capabilities();
        for op in [PowerOp::Sleep, PowerOp::ShutDown] {
            assert_eq!(
                caps.of(op),
                Availability::Unavailable(UnavailableReason::NotVerified)
            );
            assert!(!caps.of(op).is_available());
            assert_eq!(
                a.request(op),
                Err(PowerActionError::Unavailable(
                    UnavailableReason::NotVerified
                ))
            );
        }
    }

    // ---- Windows: 권한 쌍·플래그 ----

    #[derive(Default)]
    struct FakeWin {
        calls: Mutex<Vec<String>>,
        privilege_fails: bool,
        call_fails: bool,
    }

    impl FakeWin {
        fn calls(&self) -> Vec<String> {
            self.calls.lock().unwrap().clone()
        }
    }

    impl WinApi for FakeWin {
        fn set_shutdown_privilege(&self, enabled: bool) -> Result<(), String> {
            self.calls
                .lock()
                .unwrap()
                .push(format!("privilege:{enabled}"));
            if enabled && self.privilege_fails {
                Err("권한 없음".into())
            } else {
                Ok(())
            }
        }

        fn exit_windows(&self, flags: u32, reason: u32) -> Result<(), String> {
            self.calls
                .lock()
                .unwrap()
                .push(format!("exit:{flags:#x}:{reason:#x}"));
            if self.call_fails {
                Err("거부".into())
            } else {
                Ok(())
            }
        }

        fn set_suspend_state(&self) -> Result<(), String> {
            self.calls.lock().unwrap().push("suspend".into());
            if self.call_fails {
                Err("거부".into())
            } else {
                Ok(())
            }
        }
    }

    #[test]
    fn windows_capabilities_are_both_available() {
        let a = WindowsAction(FakeWin::default());
        assert_eq!(a.capabilities(), PowerCapabilities::ALL_AVAILABLE);
    }

    #[test]
    fn windows_shut_down_wraps_call_in_privilege_pair() {
        let a = WindowsAction(FakeWin::default());
        assert_eq!(a.shut_down(), Ok(()));
        assert_eq!(
            a.0.calls(),
            ["privilege:true", "exit:0x8:0x80000000", "privilege:false"]
        );
    }

    #[test]
    fn windows_sleep_wraps_call_in_privilege_pair() {
        let a = WindowsAction(FakeWin::default());
        assert_eq!(a.sleep(), Ok(()));
        assert_eq!(
            a.0.calls(),
            ["privilege:true", "suspend", "privilege:false"]
        );
    }

    #[test]
    fn windows_call_failure_still_turns_privilege_off() {
        let a = WindowsAction(FakeWin {
            call_fails: true,
            ..Default::default()
        });
        assert!(matches!(a.shut_down(), Err(PowerActionError::Failed(_))));
        assert!(matches!(a.sleep(), Err(PowerActionError::Failed(_))));
        let calls = a.0.calls();
        assert_eq!(calls.iter().filter(|c| *c == "privilege:true").count(), 2);
        assert_eq!(calls.iter().filter(|c| *c == "privilege:false").count(), 2);
        assert_eq!(calls.last().map(String::as_str), Some("privilege:false"));
    }

    #[test]
    fn windows_privilege_failure_skips_the_call() {
        let a = WindowsAction(FakeWin {
            privilege_fails: true,
            ..Default::default()
        });
        assert!(matches!(a.shut_down(), Err(PowerActionError::Failed(_))));
        assert!(matches!(a.sleep(), Err(PowerActionError::Failed(_))));
        // 켜기만 시도했고, 끄기·절전 호출은 없다
        assert_eq!(a.0.calls(), ["privilege:true", "privilege:true"]);
    }

    #[test]
    fn shutdown_flags_have_only_the_poweroff_bit() {
        // DC-F6.8: POWEROFF(0x8) 외 비트 0. 실제로 넘긴 값도 확인한다
        const POWEROFF: u32 = 0x8;
        assert_eq!(SHUTDOWN_FLAGS, POWEROFF);
        assert_eq!(SHUTDOWN_FLAGS & !POWEROFF, 0);
        let a = WindowsAction(FakeWin::default());
        a.shut_down().unwrap();
        let exit: Vec<String> =
            a.0.calls()
                .into_iter()
                .filter(|c| c.starts_with("exit:"))
                .collect();
        assert_eq!(exit, [format!("exit:{POWEROFF:#x}:{SHUTDOWN_REASON:#x}")]);
        // 계획된 사유 비트가 있다
        assert_ne!(SHUTDOWN_REASON & 0x8000_0000, 0);
    }

    // ---- Linux: Can* 다섯 값 표 ----

    struct FakeBus {
        power_off: Result<String, String>,
        suspend: Result<String, String>,
        call_fails: bool,
        calls: Mutex<Vec<String>>,
    }

    impl FakeBus {
        fn both(answer: Result<&str, &str>) -> Self {
            let a = answer.map(str::to_string).map_err(str::to_string);
            FakeBus {
                power_off: a.clone(),
                suspend: a,
                call_fails: false,
                calls: Mutex::new(Vec::new()),
            }
        }

        fn calls(&self) -> Vec<String> {
            self.calls.lock().unwrap().clone()
        }
    }

    impl LoginBus for FakeBus {
        fn can(&self, verb: Verb) -> Result<String, String> {
            self.calls.lock().unwrap().push(verb.can_method().into());
            match verb {
                Verb::PowerOff => self.power_off.clone(),
                Verb::Suspend => self.suspend.clone(),
            }
        }

        fn call(&self, verb: Verb) -> Result<(), String> {
            self.calls.lock().unwrap().push(verb.method().into());
            if self.call_fails {
                Err("거부".into())
            } else {
                Ok(())
            }
        }
    }

    #[test]
    fn logind_can_answers_table() {
        use Availability::*;
        use UnavailableReason::*;
        // (Can* 답, 켤 때 상태, 실행 결과, 실제로 불렀나)
        type Row = (
            Result<&'static str, &'static str>,
            Availability,
            Result<(), PowerActionError>,
            bool,
        );
        let table: [Row; 7] = [
            (Ok("yes"), Available, Ok(()), true),
            (
                Ok("inhibitor-blocked"),
                Available,
                Err(PowerActionError::Blocked),
                false,
            ),
            (
                Ok("challenge"),
                Unavailable(NotPermitted),
                Err(PowerActionError::Unavailable(NotPermitted)),
                false,
            ),
            (
                Ok("no"),
                Unavailable(NotPermitted),
                Err(PowerActionError::Unavailable(NotPermitted)),
                false,
            ),
            (
                Ok("na"),
                Unavailable(NotSupported),
                Err(PowerActionError::Unavailable(NotSupported)),
                false,
            ),
            // 모르는 답·버스 오류
            (
                Ok("maybe"),
                Unavailable(NotSupported),
                Err(PowerActionError::Unavailable(NotSupported)),
                false,
            ),
            (
                Err("버스 없음"),
                Unavailable(NotSupported),
                Err(PowerActionError::Failed("버스 없음".into())),
                false,
            ),
        ];
        for (answer, avail, run, called) in table {
            let a = LogindAction(FakeBus::both(answer));
            assert_eq!(
                a.capabilities(),
                PowerCapabilities {
                    sleep: avail,
                    shut_down: avail
                },
                "{answer:?}"
            );
            assert_eq!(a.shut_down(), run, "{answer:?} 끄기");
            assert_eq!(a.sleep(), run, "{answer:?} 절전");
            let calls = a.0.calls();
            // 켤 때 한 번 + 실행 직전 한 번 = 동작마다 Can* 두 번
            assert_eq!(
                calls.iter().filter(|c| *c == "CanPowerOff").count(),
                2,
                "{answer:?}"
            );
            assert_eq!(
                calls.iter().filter(|c| *c == "CanSuspend").count(),
                2,
                "{answer:?}"
            );
            let invoked = calls.iter().any(|c| c == "PowerOff" || c == "Suspend");
            assert_eq!(invoked, called, "{answer:?}");
        }
    }

    #[test]
    fn logind_checks_each_verb_separately() {
        let a = LogindAction(FakeBus {
            power_off: Ok("yes".into()),
            suspend: Ok("na".into()),
            call_fails: false,
            calls: Mutex::new(Vec::new()),
        });
        let caps = a.capabilities();
        assert_eq!(caps.shut_down, Availability::Available);
        assert_eq!(
            caps.sleep,
            Availability::Unavailable(UnavailableReason::NotSupported)
        );
        assert_eq!(a.shut_down(), Ok(()));
        assert_eq!(a.0.calls().last().map(String::as_str), Some("PowerOff"));
    }

    #[test]
    fn logind_call_error_fails_once_without_retry() {
        let mut bus = FakeBus::both(Ok("yes"));
        bus.call_fails = true;
        let a = LogindAction(bus);
        assert!(matches!(a.shut_down(), Err(PowerActionError::Failed(_))));
        assert_eq!(a.0.calls(), ["CanPowerOff", "PowerOff"]);
    }

    #[test]
    fn logind_rechecks_right_before_running() {
        // 켤 때는 yes였는데 실행 직전에 no로 바뀌면 부르지 않는다
        struct Flip(Mutex<u32>, Mutex<Vec<String>>);
        impl LoginBus for Flip {
            fn can(&self, _: Verb) -> Result<String, String> {
                let mut n = self.0.lock().unwrap();
                *n += 1;
                Ok(if *n == 1 { "yes" } else { "no" }.into())
            }
            fn call(&self, verb: Verb) -> Result<(), String> {
                self.1.lock().unwrap().push(verb.method().into());
                Ok(())
            }
        }
        let a = LogindAction(Flip(Mutex::new(0), Mutex::new(Vec::new())));
        assert!(
            logind::availability(&a.0.can(Verb::PowerOff)).is_available(),
            "켤 때는 고를 수 있다"
        );
        assert_eq!(
            a.shut_down(),
            Err(PowerActionError::Unavailable(
                UnavailableReason::NotPermitted
            ))
        );
        assert!(a.0.1.lock().unwrap().is_empty());
    }

    // ---- 실패 글에 오류 설명 원문을 싣지 않는다(F6-M1 리뷰 D1) ----

    /// logind 막기 오류 설명과 같은 모양(막은 프로그램·PID·사용자 이름·사유). 값은 지어낸 것이다.
    const INHIBITED_DETAIL: &str = "Operation inhibited by \"someapp\" (PID 4242 \"someapp\", user someuser), reason is \"busy\".";

    #[test]
    fn bus_failure_keeps_only_the_error_name() {
        assert_eq!(
            logind::bus_failure(
                "PowerOff",
                Some("org.freedesktop.login1.BlockedByInhibitorLock")
            ),
            "PowerOff: org.freedesktop.login1.BlockedByInhibitorLock"
        );
        assert_eq!(
            logind::bus_failure("system bus", None),
            "system bus: 버스 오류"
        );
        // 이름 자리에 설명 같은 글이 와도 싣지 않는다
        let s = logind::bus_failure("PowerOff", Some(INHIBITED_DETAIL));
        assert_eq!(s, "PowerOff: 알 수 없는 오류 이름");
        assert!(!s.contains("someuser") && !s.contains("4242"));
        assert_eq!(
            logind::bus_failure("PowerOff", Some("")),
            "PowerOff: 알 수 없는 오류 이름"
        );
        assert_eq!(
            logind::bus_failure("PowerOff", Some(&"a".repeat(256))),
            "PowerOff: 알 수 없는 오류 이름"
        );
    }

    #[test]
    fn win_failure_is_api_name_and_code_only() {
        assert_eq!(
            super::windows_impl::win_failure("ExitWindowsEx", 0x8007_0005_u32 as i32),
            "ExitWindowsEx: 코드 0x80070005"
        );
        assert_eq!(
            super::windows_impl::win_failure("SetSuspendState", 5),
            "SetSuspendState: 코드 0x00000005"
        );
    }

    /// 실제 windows 오류의 시스템 메시지 원문이 실패 글에 없다.
    #[cfg(windows)]
    #[test]
    fn win_failure_drops_the_system_message() {
        let e = windows::core::Error::from_hresult(windows::core::HRESULT(0x8007_0005_u32 as i32));
        let s = super::windows_impl::win_failure("ExitWindowsEx", e.code().0);
        assert!(!e.message().is_empty());
        assert!(!s.contains(e.message().as_str()), "{s}");
        assert_eq!(s, "ExitWindowsEx: 코드 0x80070005");
    }

    /// 실제 zbus 오류에서 이름만 꺼내고 설명(사용자 이름)은 버린다.
    #[cfg(target_os = "linux")]
    #[test]
    fn zbus_error_keeps_only_the_name() {
        let e = zbus::Error::FDO(Box::new(zbus::fdo::Error::AccessDenied(
            INHIBITED_DETAIL.into(),
        )));
        let s = logind::bus_failure("PowerOff", logind::error_name(&e).as_deref());
        assert_eq!(s, "PowerOff: org.freedesktop.DBus.Error.AccessDenied");
        assert!(!s.contains("someuser"));
        let e = zbus::Error::Failure(INHIBITED_DETAIL.into());
        assert_eq!(logind::error_name(&e), None);
    }

    // ---- 명령줄 모드에는 넣지 않는다(DC-F6.12) ----

    #[test]
    fn cli_does_not_take_a_power_action() {
        for (name, src) in [
            ("cli/mod.rs", include_str!("cli/mod.rs")),
            ("cli/args.rs", include_str!("cli/args.rs")),
            ("cli/copy.rs", include_str!("cli/copy.rs")),
            ("cli/download.rs", include_str!("cli/download.rs")),
            ("cli/login.rs", include_str!("cli/login.rs")),
            ("cli/progress.rs", include_str!("cli/progress.rs")),
        ] {
            assert!(!src.contains("PowerAction"), "{name}");
            assert!(!src.contains("power_action"), "{name}");
        }
    }
}
