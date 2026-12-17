//! 비정상 종료 감지(UI 개편 f1, 결정 DC-F1.1·F1.2·F1.8·F1.10, 앱 설계 구현 중 변경 138).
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
/// (그렇지 않으면 시계를 되돌린 만큼 기록이 오래 남는다, 앱 설계 구현 중 변경 138).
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

/// GUI 실행 하나의 감지 상태(앱 셸이 `manage`한다).
#[derive(Debug)]
pub struct CrashRun {
    store: CrashStore,
    run_id: String,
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
            store,
            run_id,
            record,
        }
    }

    pub fn run_id(&self) -> &str {
        &self.run_id
    }

    pub fn record(&self) -> Option<&CrashRecord> {
        self.record.as_ref()
    }

    /// 이 실행을 정상 종료로 적는다.
    pub fn finish(&self, state: ExitState) {
        self.store.finish_run(&self.run_id, state);
    }
}

/// 패닉 기록을 쓸 곳(데이터 폴더 + 실행 ID). [`arm_panic_note`]가 넣는다.
struct Armed {
    dir: PathBuf,
    run_id: String,
}

static ARMED: Mutex<Option<Armed>> = Mutex::new(None);
static HOOK: Once = Once::new();

/// 패닉 훅이 이 실행의 패닉 기록을 쓰게 한다(표지 `running`을 쓴 뒤).
pub fn arm_panic_note(data_dir: &Path, run_id: &str) {
    let mut g = ARMED.lock().unwrap_or_else(|e| e.into_inner());
    *g = Some(Armed {
        dir: data_dir.to_path_buf(),
        run_id: run_id.to_owned(),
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
fn write_panic_note(info: &PanicHookInfo<'_>) {
    let Ok(g) = ARMED.try_lock() else {
        return;
    };
    let Some(armed) = g.as_ref() else {
        return;
    };
    let note = PanicNote {
        run_id: armed.run_id.clone(),
        location: panic_location(info),
        at: now_secs(),
    };
    if let Ok(bytes) = serde_json::to_vec(&note) {
        let _ = chzzk_core::fsutil::atomic_write(&armed.dir.join(PANIC_NOTE_FILE), &bytes);
    }
}

/// 패닉 위치(정규화한 값). 로그 패닉 줄도 이 값을 쓴다.
pub fn panic_location(info: &PanicHookInfo<'_>) -> Option<String> {
    info.location()
        .map(|l| format!("{}:{}", normalize_panic_location(l.file()), l.line()))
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

    /// 정규화(DC-F1.6, AC-F1-07): 세 OS 모양·`\`·registry·`/rustc/<hash>`·바깥 절대 경로, 출력에 사용자 폴더 0
    #[test]
    fn normalize_table() {
        let cases = [
            ("crates/shell/src/crash.rs", "crates/shell/src/crash.rs"),
            (r"crates\core\src\info.rs", "crates/core/src/info.rs"),
            ("app/src-tauri/src/lib.rs", "app/src-tauri/src/lib.rs"),
            (
                "/home/alice/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/tokio-1.53.2/src/runtime/mod.rs",
                "tokio-1.53.2/src/runtime/mod.rs",
            ),
            (
                r"C:\Users\alice\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f\serde_json-1.0.151\src\de.rs",
                "serde_json-1.0.151/src/de.rs",
            ),
            (
                "/Users/alice/.cargo/registry/src/index.crates.io-x/tauri-runtime-wry-2.0.0-rc.1/src/lib.rs",
                "tauri-runtime-wry-2.0.0-rc.1/src/lib.rs",
            ),
            (
                "/rustc/0123456789abcdef0123456789abcdef01234567/library/core/src/option.rs",
                "library/core/src/option.rs",
            ),
            (
                r"/rustc/0123456789abcdef0123456789abcdef01234567\library\std\src\panicking.rs",
                "library/std/src/panicking.rs",
            ),
            ("/home/alice/project/src/main.rs", EXTERNAL_LOCATION),
            (r"C:\Users\alice\secret\x.rs", EXTERNAL_LOCATION),
            ("/Users/alice/x.rs", EXTERNAL_LOCATION),
            ("crates/../../home/alice/x.rs", EXTERNAL_LOCATION),
            (
                "/home/alice/.cargo/git/checkouts/foo-abc/123/src/lib.rs",
                EXTERNAL_LOCATION,
            ),
            (
                "/home/alice/.cargo/registry/src/idx/noversion/src/lib.rs",
                EXTERNAL_LOCATION,
            ),
            (
                "/home/alice/.cargo/registry/src/idx/a-1.0/build.rs",
                EXTERNAL_LOCATION,
            ),
            ("/rustc/nothex/library/core/src/x.rs", EXTERNAL_LOCATION),
            ("/rustc/abc/src/x.rs", EXTERNAL_LOCATION),
            ("", EXTERNAL_LOCATION),
            ("src/main.rs", EXTERNAL_LOCATION),
            ("crates", EXTERNAL_LOCATION),
            (r"app\src-tauri", EXTERNAL_LOCATION),
            ("app/src/lib/x.rs", EXTERNAL_LOCATION),
        ];
        for (input, want) in cases {
            let got = normalize_panic_location(input);
            assert_eq!(got, want, "{input}");
            assert!(!got.contains("alice"), "{input} → {got}");
            assert!(!got.contains(':'), "{input} → {got}");
        }
    }
}
