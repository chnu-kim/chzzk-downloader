//! 비정상 종료 감지(UI 개편 f1, 결정 DC-F1.1·F1.2·F1.8·F1.10, 앱 설계 구현 중 변경 704).
//!
//! 데이터 폴더의 파일 셋(모두 `fsutil::atomic_write`):
//! - 종료 표지 [`EXIT_MARKER_FILE`]: 상태(`running`·`clean`·`session_end`) + 실행 ID. `running`은 `app.lock`을 쥔 뒤에 쓴다.
//! - 패닉 기록 [`PANIC_NOTE_FILE`]: 실행 ID + 정규화한 패닉 위치 + 시각. 패닉 훅 안에서 한 번 시도하고 실패는 무시한다.
//! - 크래시 기록 [`CRASH_RECORD_FILE`]: 하나(가장 최근). 다음 실행 시작 때 표지·패닉 기록으로 만든다.
//!
//! 패닉 payload·로그·덤프는 어느 파일에도 넣지 않는다(DC-F1.6). 위치는 [`normalize_panic_location`]을 거친 값만.

use std::panic::PanicHookInfo;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, Once};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::jobs::now_secs;

/// 종료 표지 파일 이름.
pub const EXIT_MARKER_FILE: &str = "exit_marker.json";
/// 패닉 기록 파일 이름.
pub const PANIC_NOTE_FILE: &str = "panic_note.json";
/// 크래시 기록 파일 이름.
pub const CRASH_RECORD_FILE: &str = "crash_record.json";
/// 크래시 기록 보관 기간(초): 크래시 시각 + 7일이 지나면 다음 시작 때 지운다(DC-F1.8).
pub const RECORD_TTL_SECS: u64 = 7 * 24 * 60 * 60;
/// 작업 공간·registry·표준 라이브러리 밖의 패닉 위치(DC-F1.6).
pub const EXTERNAL_LOCATION: &str = "external";

/// 종료 표지의 상태.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExitState {
    /// 실행 중(정상 종료 기록 없이 끝나면 다음 실행이 비정상으로 본다)
    Running,
    /// 앱이 의도한 종료
    Clean,
    /// OS 세션 종료(로그아웃·시스템 종료, F1-M2)
    SessionEnd,
}

/// 종료 표지.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExitMarker {
    pub state: ExitState,
    pub run_id: String,
}

/// 패닉 기록(패닉 훅이 쓴다).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PanicNote {
    pub run_id: String,
    /// 정규화한 위치(`external` 포함). 위치를 모르면 없음
    pub location: Option<String>,
    /// 패닉 시각(unix 초)
    pub at: u64,
}

/// 크래시 종류. 필드 이름은 `kind`가 아니다(DC-F1.6, C-f1-9). `unknown`의 시각은 다음 실행이 감지한 시각이라
/// 필드 이름부터 다르다([사양 보충 S-12]).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "exit",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum CrashExit {
    /// 패닉 훅이 돈 경우(abort 전략·이중 패닉 포함)
    Panic {
        panicked_at: u64,
        location: Option<String>,
    },
    /// 표지가 `running`인데 같은 실행의 패닉 기록이 없다(abort·네이티브 크래시·강제 종료·전원 끊김)
    Unknown { detected_at: u64 },
}

/// f2 송신 상태(DC-F1.11). 자유 문자열 없음.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SendState {
    /// 미정
    Pending,
    /// 보냄
    Sent,
    /// 안 보냄
    Declined,
    /// 실패 n회
    Failed(u32),
}

/// 크래시 기록(하나).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrashRecord {
    #[serde(flatten)]
    pub exit: CrashExit,
    /// 비정상으로 끝난 실행의 ID(f2 보고 id)
    pub run_id: String,
    /// 사용자가 [×]로 확인했는지(DC-F1.5)
    pub acknowledged: bool,
    pub send: SendState,
    /// 자동 송신 대기열 밖(f2 DC-F2.7): 건별 동의로 이 실행에서만 보내기로 한 보고, 또는 철회로 자동 재시도에서 뺀 보고.
    /// 참일 때만 파일에 싣는다(없으면 거짓, 앱 설계 구현 중 변경 148)
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub no_auto: bool,
}

impl CrashRecord {
    /// 보관 기간을 재는 시각: 패닉 시각 또는 감지 시각.
    pub fn at(&self) -> u64 {
        match self.exit {
            CrashExit::Panic { panicked_at, .. } => panicked_at,
            CrashExit::Unknown { detected_at } => detected_at,
        }
    }
}

/// 기록이 보관 기간을 넘었는지. 미래 시각(시계가 뒤로 간 경우)도 같은 폭으로 잰다: 7일보다 더 미래면 지운다
/// (그렇지 않으면 시계를 되돌린 만큼 기록이 오래 남는다, 앱 설계 구현 중 변경 704).
pub fn record_expired(at: u64, now: u64) -> bool {
    at.abs_diff(now) > RECORD_TTL_SECS
}

/// 새 실행 ID: 16바이트 난수 hex(32자). 난수원을 못 쓰면 시각·pid로 만든다(시작을 막지 않는다).
pub fn new_run_id() -> String {
    let mut b = [0u8; 16];
    if getrandom::fill(&mut b).is_err() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        b[..12].copy_from_slice(&nanos.to_le_bytes()[..12]);
        b[12..].copy_from_slice(&std::process::id().to_le_bytes());
    }
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// 데이터 폴더의 세 파일.
#[derive(Clone, Debug)]
pub struct CrashStore {
    dir: PathBuf,
}

impl CrashStore {
    pub fn new(data_dir: &Path) -> Self {
        CrashStore {
            dir: data_dir.to_path_buf(),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// 파일을 읽는다. 없거나 깨졌거나 읽지 못하면 `None`(손상 = 기록 없음, DC-F1.2).
    fn read<T: DeserializeOwned>(&self, name: &str) -> Option<T> {
        let bytes = std::fs::read(self.dir.join(name)).ok()?;
        serde_json::from_slice(&bytes).ok()
    }

    fn write<T: Serialize>(&self, name: &str, v: &T) -> Result<(), chzzk_core::Error> {
        let bytes = serde_json::to_vec(v).map_err(|e| chzzk_core::Error::Io {
            op: "serialize",
            path: self.dir.join(name),
            source: std::io::Error::other(e),
        })?;
        chzzk_core::fsutil::atomic_write(&self.dir.join(name), &bytes)
    }

    fn remove(&self, name: &str) {
        if let Err(e) = std::fs::remove_file(self.dir.join(name))
            && e.kind() != std::io::ErrorKind::NotFound
        {
            tracing::warn!(file = name, error = %e, "크래시 감지 파일을 지우지 못함");
        }
    }

    pub fn marker(&self) -> Option<ExitMarker> {
        self.read(EXIT_MARKER_FILE)
    }

    pub fn panic_note(&self) -> Option<PanicNote> {
        self.read(PANIC_NOTE_FILE)
    }

    /// 지금 크래시 기록(보관 기간은 보지 않는다. 시작 판정 [`begin_run`](Self::begin_run)이 지운다).
    pub fn record(&self) -> Option<CrashRecord> {
        self.read(CRASH_RECORD_FILE)
    }

    /// 크래시 기록을 덮어쓴다(송신 상태·확인 표시를 바꿀 때, 같은 크레이트의 송신 모듈만).
    pub(crate) fn save_record(&self, rec: &CrashRecord) -> Result<(), chzzk_core::Error> {
        self.write(CRASH_RECORD_FILE, rec)
    }

    /// 시작 판정. `app.lock`을 쥔 뒤에만 부른다(DC-F1.2).
    ///
    /// 1. 직전 표지가 `running`이면 크래시 기록을 새로 쓴다(같은 실행 ID의 패닉 기록이 있으면 `panic`, 없으면
    ///    `unknown`, 확인 아니오·송신 미정). 기록은 늘 하나다(덮어쓴다).
    /// 2. 패닉 기록은 판정에 썼든 아니든 지운다.
    /// 3. 보관 기간이 지난 기록을 지운다(송신 상태도 같은 파일이라 함께 없어진다).
    /// 4. 이 실행의 표지 `running`을 쓴다.
    ///
    /// 돌려주는 값은 판정 뒤의 크래시 기록이다.
    pub fn begin_run(&self, run_id: &str, now: u64) -> Option<CrashRecord> {
        if let Some(ExitMarker {
            state: ExitState::Running,
            run_id: prev,
        }) = self.marker()
        {
            let exit = match self.panic_note().filter(|n| n.run_id == prev) {
                Some(n) => CrashExit::Panic {
                    panicked_at: n.at,
                    location: n.location,
                },
                None => CrashExit::Unknown { detected_at: now },
            };
            let rec = CrashRecord {
                exit,
                run_id: prev,
                acknowledged: false,
                send: SendState::Pending,
                no_auto: false,
            };
            if let Err(e) = self.write(CRASH_RECORD_FILE, &rec) {
                tracing::warn!(error = %e, "크래시 기록을 쓰지 못함");
            }
        }
        self.remove(PANIC_NOTE_FILE);
        let record = match self.record() {
            Some(r) if record_expired(r.at(), now) => {
                self.remove(CRASH_RECORD_FILE);
                None
            }
            r => r,
        };
        let marker = ExitMarker {
            state: ExitState::Running,
            run_id: run_id.to_owned(),
        };
        if let Err(e) = self.write(EXIT_MARKER_FILE, &marker) {
            tracing::warn!(error = %e, "종료 표지를 쓰지 못함");
        }
        record
    }

    /// 이 실행의 끝 표지를 쓴다(`clean`·`session_end`). 살아남은 태스크의 패닉 기록은 정상 종료에서 지운다(DC-F1.2).
    pub fn finish_run(&self, run_id: &str, state: ExitState) {
        let marker = ExitMarker {
            state,
            run_id: run_id.to_owned(),
        };
        if let Err(e) = self.write(EXIT_MARKER_FILE, &marker) {
            tracing::warn!(error = %e, "종료 표지를 쓰지 못함");
        }
        self.remove(PANIC_NOTE_FILE);
    }
}

/// 앱이 의도한 종료 경로(F1 (2) 종료 경로 표, DC-F1.3). 경로마다 쓰는 표지가 정해져 있다.
/// 패닉·abort·강제 종료는 경로가 아니다: 표지가 `running`으로 남아 다음 실행이 `panic`·`unknown`으로 판정한다.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExitPath {
    /// `RunEvent::Exit`를 거치는 종료(창 닫기·`quit`·Cmd+Q·시작 실패 `exit(1)`·명령줄 사용 중 `exit(0)`)
    AppExit,
    /// 업데이트 설치 exit(Windows는 `RunEvent::Exit`를 건너뛰고 플러그인 `on_before_exit`에서 끝난다)
    UpdateInstall,
    /// f6 끄기(끄기 요청 **전**에 쓴다. Windows는 뒤이은 `WM_ENDSESSION`이 `session_end`로 덮을 수 있다)
    PowerOff,
    /// Windows `WM_ENDSESSION`(wParam TRUE)
    WindowsEndSession,
    /// macOS 종료 알림(`NSWorkspaceWillPowerOffNotification`: 로그아웃·시스템 종료·재시동)
    MacPowerOff,
    /// unix GUI SIGTERM·SIGHUP(표지를 쓴 뒤 정상 종료 길 `app.exit`로 간다)
    UnixSignal,
}

impl ExitPath {
    /// 이 경로가 쓰는 표지.
    pub fn state(self) -> ExitState {
        match self {
            ExitPath::AppExit | ExitPath::UpdateInstall | ExitPath::PowerOff => ExitState::Clean,
            ExitPath::WindowsEndSession | ExitPath::MacPowerOff | ExitPath::UnixSignal => {
                ExitState::SessionEnd
            }
        }
    }
}

/// 실기("로그아웃·시스템 종료 → 다음 실행 B6 없음")를 통과한 OS(`std::env::consts::OS` 값). 통과한 OS만 B6을 켠다
/// (DC-F1.3). 실기 전이라 비어 있다: Windows는 `[VM-1]`, macOS·Linux는 `[R-3]`을 통과하면 이 목록에 더한다.
pub const CRASH_NOTICE_VERIFIED_OS: &[&str] = &[];

/// 이 OS에서 B6(다음 실행 안내)을 켤지. 끈 OS에서도 감지·기록은 그대로 한다(실기 때 기록 파일로 판정을 본다).
pub fn crash_notice_enabled(os: &str) -> bool {
    CRASH_NOTICE_VERIFIED_OS.contains(&os)
}

/// 이 실행의 끝 표지를 쓰는 손잡이. 여러 종료 경로(앱 종료·업데이트·OS 세션 종료)가 나눠 쥐고, **처음 쓴 표지가
/// 남는다**: 세션 종료 신호를 받아 `session_end`를 쓴 뒤 정상 종료 길(`RunEvent::Exit`)이 `clean`으로 덮지 않는다.
#[derive(Clone, Debug)]
pub struct CrashFinisher(std::sync::Arc<FinishInner>);

#[derive(Debug)]
struct FinishInner {
    store: CrashStore,
    run_id: String,
    /// 표지를 쓴 경로(처음 한 번). 실패한 업데이트 설치만 [`CrashFinisher::rearm_after_failed_install`]로 푼다
    done: Mutex<Option<ExitPath>>,
}

impl CrashFinisher {
    fn new(store: CrashStore, run_id: String) -> Self {
        CrashFinisher(std::sync::Arc::new(FinishInner {
            store,
            run_id,
            done: Mutex::new(None),
        }))
    }

    /// 경로의 표지를 쓴다. 이미 다른 경로가 썼으면 아무것도 하지 않고 `false`.
    pub fn finish(&self, path: ExitPath) -> bool {
        let mut done = self.0.done.lock().unwrap_or_else(|e| e.into_inner());
        if done.is_some() {
            return false;
        }
        let state = path.state();
        self.0.store.finish_run(&self.0.run_id, state);
        *done = Some(path);
        tracing::info!(path = ?path, state = ?state, "종료 표지");
        true
    }

    /// 업데이트 설치가 끝내지 못했을 때(Windows 플러그인이 `on_before_exit` 뒤 설치기를 띄우지 못해 `Err`로 돌아옴) 이
    /// 실행의 표지를 `running`으로 되돌리고 잠금을 푼다. 그러지 않으면 계속 도는 이 실행의 크래시를 다음 실행이 보지
    /// 못한다. 표지를 쓴 경로가 [`ExitPath::UpdateInstall`]일 때만 하고(세션 종료 등은 그대로) 되돌렸으면 `true`.
    pub fn rearm_after_failed_install(&self) -> bool {
        self.rearm_after_failed(ExitPath::UpdateInstall)
    }

    /// f6 끄기 요청이 실패했을 때(DC-F6.7 "실패면 표지 지우고 앱 유지") 표지를 `running`으로 되돌린다. 표지를 쓴 경로가
    /// [`ExitPath::PowerOff`]일 때만 하고(그 사이 세션 종료가 먼저 썼으면 그대로) 되돌렸으면 `true`.
    pub fn rearm_after_failed_power_off(&self) -> bool {
        self.rearm_after_failed(ExitPath::PowerOff)
    }

    fn rearm_after_failed(&self, path: ExitPath) -> bool {
        let mut done = self.0.done.lock().unwrap_or_else(|e| e.into_inner());
        if *done != Some(path) {
            return false;
        }
        let marker = ExitMarker {
            state: ExitState::Running,
            run_id: self.0.run_id.clone(),
        };
        if let Err(e) = self.0.store.write(EXIT_MARKER_FILE, &marker) {
            tracing::warn!(error = %e, "종료 표지를 쓰지 못함");
        }
        *done = None;
        tracing::info!(path = ?path, "종료가 이뤄지지 않음: 종료 표지를 실행 중으로 되돌림");
        true
    }

    /// 이미 쓴 표지(없으면 아직 실행 중).
    pub fn finished(&self) -> Option<ExitState> {
        self.0
            .done
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .map(ExitPath::state)
    }
}

/// GUI 실행 하나의 감지 상태(앱 셸이 `manage`한다).
#[derive(Debug)]
pub struct CrashRun {
    finisher: CrashFinisher,
    /// 시작 판정 뒤의 기록(B6·정보 절은 F1-M4가 쓴다)
    record: Option<CrashRecord>,
}

impl CrashRun {
    /// 시작 판정을 하고 패닉 훅이 이 실행의 패닉 기록을 쓰게 한다. `app.lock`을 쥔 뒤에만 부른다.
    pub fn begin(data_dir: &Path, now: u64) -> Self {
        let store = CrashStore::new(data_dir);
        let run_id = new_run_id();
        let record = store.begin_run(&run_id, now);
        arm_panic_note(data_dir, &run_id);
        if let Some(r) = &record {
            let exit = match r.exit {
                CrashExit::Panic { .. } => "panic",
                CrashExit::Unknown { .. } => "unknown",
            };
            tracing::info!(exit, acknowledged = r.acknowledged, "크래시 기록 있음");
        }
        CrashRun {
            finisher: CrashFinisher::new(store, run_id),
            record,
        }
    }

    pub fn run_id(&self) -> &str {
        &self.finisher.0.run_id
    }

    pub fn record(&self) -> Option<&CrashRecord> {
        self.record.as_ref()
    }

    /// B6 후보가 될 기록: 기록이 있고 이 OS가 B6 켬일 때만(DC-F1.3, F1 (1) 후보 조건 3). 확인 표시·로그인 화면·순위는
    /// 화면 쪽(F1-M4) 조건이다.
    pub fn notice_record(&self) -> Option<&CrashRecord> {
        self.record_for_os(std::env::consts::OS)
    }

    fn record_for_os(&self, os: &str) -> Option<&CrashRecord> {
        self.record.as_ref().filter(|_| crash_notice_enabled(os))
    }

    /// 다른 종료 경로(신호·OS 메시지 처리기)에 넘길 손잡이.
    pub fn finisher(&self) -> CrashFinisher {
        self.finisher.clone()
    }

    /// 이 실행을 끝 표지로 적는다(처음 한 번만, [`CrashFinisher::finish`]).
    pub fn finish(&self, path: ExitPath) -> bool {
        self.finisher.finish(path)
    }

    /// 실패한 업데이트 설치의 표지를 되돌린다([`CrashFinisher::rearm_after_failed_install`]).
    pub fn rearm_after_failed_install(&self) -> bool {
        self.finisher.rearm_after_failed_install()
    }

    /// 실패한 f6 끄기 요청의 표지를 되돌린다([`CrashFinisher::rearm_after_failed_power_off`]).
    pub fn rearm_after_failed_power_off(&self) -> bool {
        self.finisher.rearm_after_failed_power_off()
    }
}

/// 패닉 기록을 쓸 곳(데이터 폴더 + 실행 ID). [`arm_panic_note`]가 넣는다.
struct Armed {
    dir: PathBuf,
    run_id: String,
    /// 이 실행에서 패닉 기록을 이미 썼는지([`write_panic_note`]의 런타임 후속 패닉 규칙)
    noted: bool,
}

static ARMED: Mutex<Option<Armed>> = Mutex::new(None);
static HOOK: Once = Once::new();

/// 패닉 훅이 이 실행의 패닉 기록을 쓰게 한다(표지 `running`을 쓴 뒤).
pub fn arm_panic_note(data_dir: &Path, run_id: &str) {
    let mut g = ARMED.lock().unwrap_or_else(|e| e.into_inner());
    *g = Some(Armed {
        dir: data_dir.to_path_buf(),
        run_id: run_id.to_owned(),
        noted: false,
    });
}

/// 패닉 기록 훅을 건다(프로세스에 한 번, 두 번째부터는 아무것도 하지 않는다). 로그 초기화(`try_init`) 결과와
/// 무관하게 GUI 실행 시작 때 건다(DC-F1.10). 훅은 패닉 기록을 한 번 시도하고(실패 무시, abort 아님) 이전 훅을
/// 정확히 한 번 부른다.
pub fn install_panic_hook() {
    HOOK.call_once(|| {
        let prev = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            write_panic_note(info);
            prev(info);
        }));
    });
}

/// 이 프로세스에 패닉 기록 훅이 걸렸는지. 스모크가 실제 `run()` 경로에서 훅이 걸린 것을 확인한다.
pub fn panic_hook_installed() -> bool {
    HOOK.is_completed()
}

/// 훅 안: 패닉 기록 한 번 시도. 잠금을 기다리지 않고(같은 스레드가 쥐고 있을 수 있다) 모든 실패를 무시한다.
///
/// 이미 이 실행의 기록을 썼으면 표준 라이브러리 위치(`library/…`)의 패닉으로 덮지 않는다. 그런 패닉은 앞 패닉의
/// 후속이다: 풀기 중 소멸자가 다시 패닉하면 unwind 대상(Linux·macOS)에서는 런타임이
/// `core::panicking::panic_in_cleanup`("panic in a destructor during cleanup", 위치
/// `library/core/src/panicking.rs`)으로 한 번 더 훅을 부르고 abort한다(Windows MSVC는 그 훅 없이 바로 끝난다).
/// 덮으면 기록이 원인(사용자 코드) 대신 런타임 내부를 가리킨다. `unwrap`·색인 같은 표준 라이브러리 패닉은
/// `#[track_caller]`라 위치가 호출한 코드여서 이 규칙에 걸리지 않는다
fn write_panic_note(info: &PanicHookInfo<'_>) {
    let Ok(mut g) = ARMED.try_lock() else {
        return;
    };
    let Some(armed) = g.as_mut() else {
        return;
    };
    let location = panic_location(info);
    if armed.noted
        && location
            .as_deref()
            .is_some_and(|l| l.starts_with("library/"))
    {
        return;
    }
    let note = PanicNote {
        run_id: armed.run_id.clone(),
        location,
        at: now_secs(),
    };
    if let Ok(bytes) = serde_json::to_vec(&note)
        && chzzk_core::fsutil::atomic_write(&armed.dir.join(PANIC_NOTE_FILE), &bytes).is_ok()
    {
        armed.noted = true;
    }
}

/// 패닉 위치(정규화한 값). 로그 패닉 줄도 이 값을 쓴다.
pub fn panic_location(info: &PanicHookInfo<'_>) -> Option<String> {
    info.location()
        .map(|l| format_panic_location(l.file(), l.line()))
}

/// 기록·로그에 싣는 위치 값 `<정규화 경로>:<줄>`. 프런트 보고(`report.ts` `CRASH_LOCATION_RE`)가 이 꼴만 받는다:
/// 바꾸면 공유 벡터 `crates/shell/testdata/crash-report-vectors.json`도 고친다(UI 개편 F1-M3 리뷰 D1).
pub fn format_panic_location(file: &str, line: u32) -> String {
    format!("{}:{}", normalize_panic_location(file), line)
}

/// 로그에 실어도 되는 payload: `&'static str`일 때만(소스에 박힌 글자라 실행 값이 섞이지 않는다, DC-F1.6).
pub fn static_panic_message<'a>(info: &'a PanicHookInfo<'_>) -> Option<&'a str> {
    info.payload().downcast_ref::<&'static str>().copied()
}

/// 패닉 위치 정규화(f1이 원천, DC-F1.6). `\` → `/` 뒤:
/// - 작업 공간 상대(`crates/…`·`app/src-tauri/…`)는 그대로
/// - registry(`…/registry/src/<색인>/<crate>-<ver>/src/…`)는 `<crate>-<ver>/src/…`
/// - `/rustc/<hash>/library/…`는 `library/…`
/// - 그 밖(절대 경로·`..`·git 의존 등)은 [`EXTERNAL_LOCATION`]
pub fn normalize_panic_location(file: &str) -> String {
    let p = file.replace('\\', "/");
    let clean = |s: &str| !s.is_empty() && !s.split('/').any(|seg| seg == ".." || seg.is_empty());
    if is_workspace_relative(&p) && clean(&p) {
        return p;
    }
    if let Some(i) = p.find("/registry/src/") {
        let rest = &p[i + "/registry/src/".len()..];
        if let Some((_index, tail)) = rest.split_once('/')
            && let Some((krate, after)) = tail.split_once('/')
            && is_crate_dir(krate)
            && after.starts_with("src/")
            && clean(after)
        {
            return format!("{krate}/{after}");
        }
        return EXTERNAL_LOCATION.to_owned();
    }
    if let Some(rest) = p.strip_prefix("/rustc/")
        && let Some((hash, tail)) = rest.split_once('/')
        && !hash.is_empty()
        && hash.bytes().all(|b| b.is_ascii_hexdigit())
        && tail.starts_with("library/")
        && clean(tail)
    {
        return tail.to_owned();
    }
    EXTERNAL_LOCATION.to_owned()
}

/// 작업 공간 상대 경로(`crates/<…>`·`app/src-tauri/<…>`)인지. 접두사를 경로 리터럴로 쓰지 않고 마디로 비교한다
/// (CI 영역 판정 `scope.test.mjs` (G)가 `.rs`의 경로 리터럴을 읽는 파일로 본다).
fn is_workspace_relative(p: &str) -> bool {
    let segs: Vec<&str> = p.split('/').collect();
    matches!(
        segs.as_slice(),
        ["crates", _, ..] | ["app", "src-tauri", _, ..]
    )
}

/// `<crate>-<ver>` 모양인지(이름은 영숫자·`_`·`-`, 버전은 숫자로 시작하고 영숫자·`.`·`-`·`+`).
fn is_crate_dir(s: &str) -> bool {
    let b = s.as_bytes();
    let Some(i) = (1..b.len()).find(|&i| b[i - 1] == b'-' && b[i].is_ascii_digit()) else {
        return false;
    };
    let (name, ver) = (&s[..i - 1], &s[i..]);
    !name.is_empty()
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
        && ver
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'+'))
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: u64 = 24 * 60 * 60;
    const T0: u64 = 1_900_000_000;

    #[test]
    fn panic_hook_installed_after_install() {
        install_panic_hook();
        assert!(panic_hook_installed());
        // 두 번째 호출은 아무것도 하지 않고 걸린 상태가 그대로다
        install_panic_hook();
        assert!(panic_hook_installed());
    }

    fn store() -> (tempfile::TempDir, CrashStore) {
        let t = tempfile::tempdir().unwrap();
        let s = CrashStore::new(t.path());
        (t, s)
    }

    fn put(s: &CrashStore, name: &str, text: &str) {
        std::fs::write(s.dir().join(name), text).unwrap();
    }

    fn running(s: &CrashStore, id: &str) {
        s.write(
            EXIT_MARKER_FILE,
            &ExitMarker {
                state: ExitState::Running,
                run_id: id.into(),
            },
        )
        .unwrap();
    }

    fn note(s: &CrashStore, id: &str, at: u64) {
        s.write(
            PANIC_NOTE_FILE,
            &PanicNote {
                run_id: id.into(),
                location: Some("crates/shell/src/a.rs:1".into()),
                at,
            },
        )
        .unwrap();
    }

    #[test]
    fn file_shapes_are_fixed() {
        let m = ExitMarker {
            state: ExitState::SessionEnd,
            run_id: "r".into(),
        };
        assert_eq!(
            serde_json::to_string(&m).unwrap(),
            r#"{"state":"session_end","runId":"r"}"#
        );
        let r = CrashRecord {
            exit: CrashExit::Unknown { detected_at: 5 },
            run_id: "r".into(),
            acknowledged: false,
            send: SendState::Failed(2),
            no_auto: false,
        };
        let text = serde_json::to_string(&r).unwrap();
        assert_eq!(
            text,
            r#"{"exit":"unknown","detectedAt":5,"runId":"r","acknowledged":false,"send":{"failed":2}}"#
        );
        assert_eq!(serde_json::from_str::<CrashRecord>(&text).unwrap(), r);
        let p = CrashRecord {
            exit: CrashExit::Panic {
                panicked_at: 7,
                location: None,
            },
            send: SendState::Pending,
            ..r
        };
        let text = serde_json::to_string(&p).unwrap();
        assert_eq!(
            text,
            r#"{"exit":"panic","panickedAt":7,"location":null,"runId":"r","acknowledged":false,"send":"pending"}"#
        );
        // 크래시 종류 필드 이름은 kind가 아니다(DC-F1.6)
        assert!(!text.contains("\"kind\""));
        assert_eq!(serde_json::from_str::<CrashRecord>(&text).unwrap(), p);
    }

    /// 시작 판정 표(F1 (1) 상태 전이): 표지·패닉 기록 → 기록
    #[test]
    fn begin_run_judgment_table() {
        // 표지 없음 → 기록 없음, 표지 running(새 ID)
        let (_t, s) = store();
        assert_eq!(s.begin_run("a", T0), None);
        assert_eq!(
            s.marker(),
            Some(ExitMarker {
                state: ExitState::Running,
                run_id: "a".into()
            })
        );
        // running + 같은 ID 패닉 기록 → panic
        note(&s, "a", T0 + 10);
        let r = s.begin_run("b", T0 + 20).unwrap();
        assert_eq!(
            r.exit,
            CrashExit::Panic {
                panicked_at: T0 + 10,
                location: Some("crates/shell/src/a.rs:1".into())
            }
        );
        assert_eq!(r.run_id, "a");
        assert!(!r.acknowledged);
        assert_eq!(r.send, SendState::Pending);
        assert_eq!(s.panic_note(), None, "판정 뒤 패닉 기록은 지운다");
        // running + 다른 ID 패닉 기록 → unknown(감지 시각)
        note(&s, "zzz", T0 + 25);
        let r = s.begin_run("c", T0 + 30).unwrap();
        assert_eq!(
            r.exit,
            CrashExit::Unknown {
                detected_at: T0 + 30
            }
        );
        assert_eq!(r.run_id, "b");
        // clean·session_end → 새 기록 없음(앞 기록은 보관 기간 안이라 남는다)
        for st in [ExitState::Clean, ExitState::SessionEnd] {
            let (_t, s) = store();
            s.finish_run("x", st);
            note(&s, "x", T0);
            assert_eq!(s.begin_run("y", T0 + 1), None, "{st:?}");
            assert_eq!(s.panic_note(), None);
        }
    }

    /// 손상 표지·손상 기록 → 안내 0(AC-F1-04)
    #[test]
    fn corrupt_files_mean_no_record() {
        for bad in [
            "",
            "{",
            "null",
            r#"{"state":"weird","runId":"a"}"#,
            "\u{0}\u{1}",
        ] {
            let (_t, s) = store();
            put(&s, EXIT_MARKER_FILE, bad);
            assert_eq!(s.begin_run("n", T0), None, "표지 {bad:?}");
            assert_eq!(s.marker().unwrap().state, ExitState::Running);
            let (_t, s) = store();
            put(&s, CRASH_RECORD_FILE, bad);
            assert_eq!(s.begin_run("n", T0), None, "기록 {bad:?}");
        }
        // running + 깨진 패닉 기록 → unknown(패닉 기록 없음과 같다)
        let (_t, s) = store();
        running(&s, "a");
        put(&s, PANIC_NOTE_FILE, "{");
        assert!(matches!(
            s.begin_run("b", T0).unwrap().exit,
            CrashExit::Unknown { .. }
        ));
    }

    /// 파일을 쓰지 못해도 시작·끝을 막지 않는다(감지는 버리고 앱은 뜬다, DC-F1.2): 기록 자리가 폴더라 기록을 못
    /// 쓰면 기록 없음으로 보고 표지는 그대로 쓰며, 데이터 폴더 자체가 파일이면 표지도 못 쓰지만 패닉하지 않는다.
    #[test]
    fn write_failures_do_not_block_start_or_finish() {
        let (_t, s) = store();
        running(&s, "a");
        std::fs::create_dir(s.dir().join(CRASH_RECORD_FILE)).unwrap();
        assert_eq!(s.begin_run("b", T0), None, "기록을 못 썼다");
        assert_eq!(s.marker().unwrap().run_id, "b", "표지는 새 실행");

        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("not-a-dir");
        std::fs::write(&file, b"").unwrap();
        let s = CrashStore::new(&file);
        assert_eq!(s.begin_run("c", T0), None);
        s.finish_run("c", ExitState::Clean);
        assert_eq!(s.marker(), None);
    }

    /// 표지 왕복: begin → finish(clean) → 다음 begin은 기록 없음(AC-F1-04)
    #[test]
    fn marker_round_trip() {
        let (_t, s) = store();
        s.begin_run("a", T0);
        s.finish_run("a", ExitState::Clean);
        assert_eq!(
            s.marker(),
            Some(ExitMarker {
                state: ExitState::Clean,
                run_id: "a".into()
            })
        );
        assert_eq!(s.begin_run("b", T0 + 1), None);
        // 살아남은 태스크의 패닉 기록은 정상 종료에서 지운다
        note(&s, "b", T0 + 2);
        s.finish_run("b", ExitState::Clean);
        assert_eq!(s.panic_note(), None);
        assert_eq!(s.begin_run("c", T0 + 3), None);
    }

    /// 가짜 시계: 6일 유지, 8일 삭제(송신 상태도 함께), 두 번 연속 비정상 → 기록 1개, 미래 시각(AC-F1-10)
    #[test]
    fn retention_with_fake_clock() {
        let (_t, s) = store();
        running(&s, "a");
        note(&s, "a", T0);
        assert!(s.begin_run("b", T0).is_some());
        // 사용자가 [×]로 확인하고 송신 상태가 바뀌어도 보관 기간은 같다
        let mut r = s.record().unwrap();
        r.acknowledged = true;
        r.send = SendState::Failed(1);
        s.write(CRASH_RECORD_FILE, &r).unwrap();
        s.finish_run("b", ExitState::Clean);
        assert_eq!(s.begin_run("c", T0 + 6 * DAY), Some(r));
        s.finish_run("c", ExitState::Clean);
        assert_eq!(s.begin_run("d", T0 + 8 * DAY), None);
        assert!(!s.dir().join(CRASH_RECORD_FILE).exists(), "송신 대기도 0");

        // 두 번 연속 비정상: 더 새 기록 하나, 확인 아니오로 돌아간다
        let (_t, s) = store();
        running(&s, "a");
        s.begin_run("b", T0);
        let mut r = s.record().unwrap();
        r.acknowledged = true;
        s.write(CRASH_RECORD_FILE, &r).unwrap();
        note(&s, "b", T0 + 5);
        let r = s.begin_run("c", T0 + 9).unwrap();
        assert_eq!(r.run_id, "b");
        assert!(!r.acknowledged);
        assert!(matches!(r.exit, CrashExit::Panic { .. }));
        let files: Vec<_> = std::fs::read_dir(s.dir())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|n| n.starts_with("crash_record"))
            .collect();
        assert_eq!(files, [CRASH_RECORD_FILE]);

        // 미래 시각: 7일 안이면 남고, 7일보다 더 미래면 지운다
        let (_t, s) = store();
        running(&s, "a");
        note(&s, "a", T0 + 3 * DAY);
        assert!(s.begin_run("b", T0).is_some());
        s.finish_run("b", ExitState::Clean);
        running(&s, "b");
        note(&s, "b", T0 + 8 * DAY);
        assert_eq!(s.begin_run("c", T0), None);
        assert!(!s.dir().join(CRASH_RECORD_FILE).exists());
    }

    /// 종료 경로 표(F1 (2), AC-F1-03): 경로마다 쓰는 표지와 다음 실행 판정. f6 끄기는 `{clean, session_end}` 둘 다 허용
    /// (Windows에서는 뒤이은 `WM_ENDSESSION`이 덮을 수 있다). 표지를 쓰지 않고 끝난 실행은 `unknown`
    #[test]
    fn exit_path_table() {
        use ExitPath::*;
        let table: [(ExitPath, &[ExitState]); 6] = [
            (AppExit, &[ExitState::Clean]),
            (UpdateInstall, &[ExitState::Clean]),
            (PowerOff, &[ExitState::Clean, ExitState::SessionEnd]),
            (WindowsEndSession, &[ExitState::SessionEnd]),
            (MacPowerOff, &[ExitState::SessionEnd]),
            (UnixSignal, &[ExitState::SessionEnd]),
        ];
        for (path, allowed) in table {
            assert!(allowed.contains(&path.state()), "{path:?}");
            let t = tempfile::tempdir().unwrap();
            let run = CrashRun::begin(t.path(), T0);
            assert!(run.finish(path), "{path:?}");
            let s = CrashStore::new(t.path());
            assert_eq!(s.marker().unwrap().state, path.state(), "{path:?}");
            assert_eq!(s.marker().unwrap().run_id, run.run_id(), "{path:?}");
            // 다음 실행 B6 없음
            assert_eq!(s.begin_run("next", T0 + 1), None, "{path:?}");
        }
        // 어느 경로도 표지를 쓰지 않음(강제 종료·abort) → unknown
        let t = tempfile::tempdir().unwrap();
        let _run = CrashRun::begin(t.path(), T0);
        assert!(matches!(
            CrashStore::new(t.path())
                .begin_run("next", T0 + 1)
                .unwrap()
                .exit,
            CrashExit::Unknown { .. }
        ));
    }

    /// 처음 쓴 표지가 남는다: 세션 종료 뒤 `RunEvent::Exit`의 `clean`이 덮지 않고, 손잡이를 나눠 쥐어도 같다
    #[test]
    fn first_finish_wins() {
        for (first, then) in [
            (ExitPath::UnixSignal, ExitPath::AppExit),
            (ExitPath::WindowsEndSession, ExitPath::AppExit),
            (ExitPath::MacPowerOff, ExitPath::AppExit),
            (ExitPath::PowerOff, ExitPath::WindowsEndSession),
            (ExitPath::UpdateInstall, ExitPath::AppExit),
        ] {
            let t = tempfile::tempdir().unwrap();
            let run = CrashRun::begin(t.path(), T0);
            let f = run.finisher();
            assert_eq!(f.finished(), None);
            assert!(f.finish(first));
            assert!(!run.finish(then), "{first:?} 뒤 {then:?}");
            assert_eq!(run.finisher().finished(), Some(first.state()));
            assert_eq!(
                CrashStore::new(t.path()).marker().unwrap().state,
                first.state()
            );
        }
    }

    /// 업데이트 설치가 끝내지 못하면(설치기 실행 실패) 표지를 `running`으로 되돌려 그 뒤 크래시를 다음 실행이 본다.
    /// 다른 경로가 쓴 표지는 되돌리지 않는다
    #[test]
    fn failed_install_rearms_marker() {
        let t = tempfile::tempdir().unwrap();
        let s = CrashStore::new(t.path());
        let run = CrashRun::begin(t.path(), T0);
        assert!(!run.rearm_after_failed_install(), "아직 표지 없음");
        assert!(run.finish(ExitPath::UpdateInstall));
        assert_eq!(s.marker().unwrap().state, ExitState::Clean);
        assert!(run.rearm_after_failed_install());
        assert_eq!(
            s.marker(),
            Some(ExitMarker {
                state: ExitState::Running,
                run_id: run.run_id().to_owned()
            })
        );
        assert_eq!(run.finisher().finished(), None);
        // 되돌린 뒤 강제 종료 → 다음 실행이 unknown으로 본다
        let (_t2, s2) = store();
        for f in std::fs::read_dir(t.path()).unwrap() {
            let f = f.unwrap();
            std::fs::copy(f.path(), s2.dir().join(f.file_name())).unwrap();
        }
        assert!(matches!(
            s2.begin_run("next", T0 + 1).unwrap().exit,
            CrashExit::Unknown { .. }
        ));
        // 되돌린 뒤의 정상 종료는 다시 쓴다
        assert!(run.finish(ExitPath::AppExit));
        assert_eq!(s.marker().unwrap().state, ExitState::Clean);
        assert!(!run.rearm_after_failed_install(), "AppExit는 되돌리지 않음");
        assert_eq!(s.marker().unwrap().state, ExitState::Clean);
        // 세션 종료 표지도 되돌리지 않는다
        let t = tempfile::tempdir().unwrap();
        let run = CrashRun::begin(t.path(), T0);
        assert!(run.finish(ExitPath::WindowsEndSession));
        assert!(!run.rearm_after_failed_install());
        assert_eq!(
            CrashStore::new(t.path()).marker().unwrap().state,
            ExitState::SessionEnd
        );
    }

    /// f6 끄기 요청이 실패하면 표지를 `running`으로 되돌린다(DC-F6.7, AC-F6-09 실패 분기). 업데이트 되돌리기와 경로를
    /// 섞지 않고, 끄기 표지 뒤 세션 종료가 먼저 썼으면(처음 쓴 것이 남음) 끄기 표지만 되돌린다
    #[test]
    fn failed_power_off_rearms_marker() {
        let t = tempfile::tempdir().unwrap();
        let s = CrashStore::new(t.path());
        let run = CrashRun::begin(t.path(), T0);
        assert!(!run.rearm_after_failed_power_off(), "아직 표지 없음");
        assert!(run.finish(ExitPath::PowerOff));
        assert_eq!(s.marker().unwrap().state, ExitState::Clean);
        assert!(!run.rearm_after_failed_install(), "업데이트 경로가 아님");
        assert_eq!(s.marker().unwrap().state, ExitState::Clean);
        assert!(run.rearm_after_failed_power_off());
        assert_eq!(s.marker().unwrap().state, ExitState::Running);
        assert_eq!(run.finisher().finished(), None);
        // 되돌린 뒤 다시 끄기를 시도할 수 있다
        assert!(run.finish(ExitPath::PowerOff));
        assert_eq!(s.marker().unwrap().state, ExitState::Clean);
        // 업데이트 표지는 끄기 되돌리기가 건드리지 않는다
        let t = tempfile::tempdir().unwrap();
        let run = CrashRun::begin(t.path(), T0);
        assert!(run.finish(ExitPath::UpdateInstall));
        assert!(!run.rearm_after_failed_power_off());
        assert_eq!(run.finisher().finished(), Some(ExitState::Clean));
    }

    /// OS별 B6 켬 표지(DC-F1.3): 실기 통과 전이라 세 OS 모두 끔. 끈 OS에서도 기록은 남고 B6 후보만 없다
    #[test]
    fn crash_notice_is_off_until_verified() {
        for os in ["windows", "macos", "linux", "freebsd", ""] {
            assert!(!crash_notice_enabled(os), "{os}");
        }
        let t = tempfile::tempdir().unwrap();
        let _ = CrashRun::begin(t.path(), T0);
        let run = CrashRun::begin(t.path(), T0 + 1);
        assert!(run.record().is_some(), "감지·기록은 그대로");
        assert!(run.notice_record().is_none());
        for os in ["windows", "macos", "linux"] {
            assert!(run.record_for_os(os).is_none(), "{os}");
        }
    }

    /// `Features.crashReport`(app.md 구현 중 변경 654)의 원천: 실기 통과 목록에 든 OS만 참, 목록이 비면 모든 OS가 거짓
    #[test]
    fn crash_notice_follows_verified_list_only() {
        for os in CRASH_NOTICE_VERIFIED_OS {
            assert!(crash_notice_enabled(os), "{os}");
        }
        for os in ["windows", "macos", "linux"] {
            assert_eq!(
                crash_notice_enabled(os),
                CRASH_NOTICE_VERIFIED_OS.contains(&os),
                "{os}"
            );
        }
    }

    #[test]
    fn expiry_boundary() {
        assert!(!record_expired(T0, T0 + RECORD_TTL_SECS));
        assert!(record_expired(T0, T0 + RECORD_TTL_SECS + 1));
        assert!(!record_expired(T0 + RECORD_TTL_SECS, T0));
        assert!(record_expired(T0 + RECORD_TTL_SECS + 1, T0));
    }

    #[test]
    fn run_ids_are_random_hex() {
        let a = new_run_id();
        assert_eq!(a.len(), 32);
        assert!(a.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_ne!(a, new_run_id());
    }

    /// 크래시 기록 ↔ 프런트 보고 공유 계약(UI 개편 F1-M3 리뷰 D1). `app/src/lib/report.test.ts`가 같은 파일을 읽어
    /// 이 출력이 보고의 위치 줄에 그대로 실리는지, 기록 JSON 모양이 보고 입력과 맞는지 본다.
    const CRASH_REPORT_VECTORS: &str = include_str!("../testdata/crash-report-vectors.json");

    fn vectors() -> serde_json::Value {
        serde_json::from_str(CRASH_REPORT_VECTORS).expect("crash-report-vectors.json")
    }

    /// 정규화(DC-F1.6, AC-F1-07): 세 OS 모양·`\`·registry·`/rustc/<hash>`·바깥 절대 경로, 출력에 사용자 폴더 0
    #[test]
    fn normalize_table() {
        let v = vectors();
        let cases = v["locations"].as_array().expect("locations");
        assert!(cases.len() >= 20, "벡터가 비었다");
        let mut external = 0;
        for c in cases {
            let file = c["file"].as_str().expect("file");
            let line = u32::try_from(c["line"].as_u64().expect("line")).expect("u32");
            let want = c["location"].as_str().expect("location");
            let got = format_panic_location(file, line);
            assert_eq!(got, want, "{file}");
            let (path, _) = got.rsplit_once(':').expect("줄 접미");
            assert_eq!(normalize_panic_location(file), path, "{file}");
            assert!(!got.contains("alice"), "{file} → {got}");
            assert_eq!(got.matches(':').count(), 1, "{file} → {got}");
            external += usize::from(path == EXTERNAL_LOCATION);
        }
        assert!(
            external > 0 && external < cases.len(),
            "external·정규화 값이 둘 다 있어야 한다"
        );
    }

    /// 기록 JSON 모양(`CrashExit` serde)이 보고 입력(`CrashReportInput`)과 같다: 벡터의 record가 그대로 왕복한다.
    #[test]
    fn exit_json_matches_report_input() {
        let v = vectors();
        let exits = v["exits"].as_array().expect("exits");
        let mut kinds = (0, 0);
        for e in exits {
            let rec = &e["record"];
            let exit: CrashExit = serde_json::from_value(rec.clone()).expect("record → CrashExit");
            assert_eq!(&serde_json::to_value(&exit).expect("CrashExit → json"), rec);
            match exit {
                CrashExit::Panic { .. } => kinds.0 += 1,
                CrashExit::Unknown { .. } => kinds.1 += 1,
            }
        }
        assert!(kinds.0 > 0 && kinds.1 > 0, "두 종류가 다 있어야 한다");
    }
}
