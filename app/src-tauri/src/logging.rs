//! 로그(§7.3): `{app_log_dir}`에 하루 단위 파일 7개, 개발 빌드는 stdout에도.
//! 기본 필터 `info,chzzk_shell=debug,chzzk_core=debug`, `RUST_LOG`로 덮어쓴다. 패닉도 로그에 남긴다(위치는 정규화한 값,
//! payload는 `&'static str`일 때만, DC-F1.6). 패닉 기록 훅(`chzzk_shell::crash`)은 이 초기화와 무관하게 `run`이 먼저 건다.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use tracing_appender::non_blocking::{NonBlocking, WorkerGuard};
use tracing_appender::rolling::{Builder, RollingFileAppender, Rotation};
use tracing_subscriber::fmt::MakeWriter;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::{EnvFilter, fmt};

/// 기본 필터.
pub const DEFAULT_FILTER: &str = "info,chzzk_shell=debug,chzzk_core=debug,chzzk_app_lib=debug";

/// 보관하는 로그 파일 수.
pub const MAX_LOG_FILES: usize = 7;

/// 바꿔 끼울 수 있는 파일 쓰기 손잡이. 파일 층이 줄마다 지금 손잡이를 복제해 쓴다([`LogGuard::flush`]가 바꾼다).
#[derive(Clone)]
struct SwapWriter(Arc<RwLock<NonBlocking>>);

impl<'a> MakeWriter<'a> for SwapWriter {
    type Writer = NonBlocking;

    fn make_writer(&'a self) -> Self::Writer {
        self.0.read().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

/// 로그 파일 쓰기 스레드의 guard. 앱이 살아 있는 동안 들고 있어야 밀린 로그가 버려지지 않는다.
pub struct LogGuard {
    guard: Mutex<Option<WorkerGuard>>,
    writer: SwapWriter,
    dir: PathBuf,
}

impl LogGuard {
    /// 밀린 로그를 파일에 쓰고 쓰기 스레드를 닫는다(`WorkerGuard`는 drop할 때만 flush한다). 뒤 로그는 버려진다.
    /// 소멸자가 돌지 않는 종료(Windows 업데이트 설치의 `std::process::exit(0)`) 직전에 부른다(worker.md 구현 중 변경 81).
    pub fn close(&self) {
        let g = self.guard.lock().unwrap_or_else(|e| e.into_inner()).take();
        drop(g);
    }

    /// 밀린 로그를 파일에 쓰고 **계속 쓴다**: 새 쓰기 스레드로 바꿔 끼운 뒤 옛 guard를 놓는다(놓을 때 옛 스레드가 밀린
    /// 줄을 다 쓰고 끝난다). f6 끄기 요청 직전에 부른다: 요청이 실패하면 앱이 계속 돌므로 로그를 닫지 않는다(DC-F6.7).
    /// 새 파일을 열지 못하면 [`LogGuard::close`]와 같다(밀린 줄은 쓰고 뒤 로그는 버려진다). 이미 닫혔으면 아무것도 하지 않는다.
    pub fn flush(&self) {
        let mut slot = self.guard.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_none() {
            return;
        }
        let old = match appender(&self.dir) {
            Ok(a) => {
                let (w, g) = tracing_appender::non_blocking(a);
                *self.writer.0.write().unwrap_or_else(|e| e.into_inner()) = w;
                slot.replace(g)
            }
            Err(_) => slot.take(),
        };
        drop(slot);
        drop(old);
    }
}

/// 로그 파일 appender(하루 단위, 7개).
fn appender(dir: &Path) -> Result<RollingFileAppender, String> {
    Builder::new()
        .rotation(Rotation::DAILY)
        .filename_prefix("chzzk-downloader")
        .filename_suffix("log")
        .max_log_files(MAX_LOG_FILES)
        .build(dir)
        .map_err(|e| e.to_string())
}

/// 전역 subscriber를 건다. 파일을 열지 못하면 stdout만(개발 빌드) 쓰고 `None`이다.
pub fn init(dir: &Path) -> Option<LogGuard> {
    init_with(dir, cfg!(debug_assertions))
}

/// `init`에서 stdout 로그를 고른다. 명령줄 모드는 stdout이 결과(경로 한 줄)의 채널이라 개발 빌드에서도 파일에만 쓴다.
pub fn init_with(dir: &Path, stdout: bool) -> Option<LogGuard> {
    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(DEFAULT_FILTER));
    // 폴더가 없으면 appender가 오래된 파일 정리 중 오류를 찍는다.
    let file = std::fs::create_dir_all(dir)
        .map_err(|e| e.to_string())
        .and_then(|()| appender(dir));
    let (file_layer, guard) = match file {
        Ok(appender) => {
            let (w, guard) = tracing_appender::non_blocking(appender);
            let writer = SwapWriter(Arc::new(RwLock::new(w)));
            (
                Some(fmt::layer().with_ansi(false).with_writer(writer.clone())),
                Some(LogGuard {
                    guard: Mutex::new(Some(guard)),
                    writer,
                    dir: dir.to_path_buf(),
                }),
            )
        }
        Err(e) => {
            eprintln!("로그 파일을 열지 못함({}): {e}", dir.display());
            (None, None)
        }
    };
    let stdout_layer = stdout.then(fmt::layer);
    if tracing_subscriber::registry()
        .with(filter)
        .with(file_layer)
        .with(stdout_layer)
        .try_init()
        .is_err()
    {
        return guard;
    }

    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log_panic(info);
        prev(info);
    }));
    guard
}

/// 로그 패닉 줄. payload는 소스에 박힌 `&'static str`일 때만 싣는다(형식 문자열로 만든 payload에는 경로·토큰 같은
/// 실행 값이 섞일 수 있다, DC-F1.6). 위치는 정규화한 값(사용자 폴더가 없다).
fn log_panic(info: &std::panic::PanicHookInfo<'_>) {
    let location = chzzk_shell::crash::panic_location(info);
    match chzzk_shell::crash::static_panic_message(info) {
        Some(payload) => tracing::error!(location = ?location, payload, "패닉"),
        None => tracing::error!(location = ?location, "패닉"),
    }
}

#[cfg(test)]
mod tests {
    //! 자식 프로세스 시험(UI 개편 f1, AC-F1-06·08 로그 몫): 이 시험 바이너리를 `child` 하나만으로 다시 띄워 실제
    //! 앱 순서(패닉 기록 훅 → 로그 초기화 → 시작 판정)로 패닉을 일으킨다.
    use std::path::Path;
    use std::process::{Command, Output};

    use chzzk_shell::crash::{CrashExit, CrashRun, CrashStore, PANIC_NOTE_FILE};

    const SCENARIO: &str = "CHZZK_LOGGING_CRASH_CHILD";
    const DIR: &str = "CHZZK_LOGGING_CRASH_DIR";
    /// 합성 비밀(쿠키·토큰·경로 모양). 형식 문자열 payload에만 넣는다.
    const SECRET: &str =
        "LEAK_SENTINEL_log cookie=sentinel-cookie token=sentinel-token /home/sentinel-user/x";
    const STATIC_PAYLOAD: &str = "정적 패닉 메시지";
    const ALIVE: &str = "LOGGING_CHILD_ALIVE";

    fn spawn(scenario: &str, dir: &Path) -> Output {
        Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "logging::tests::child",
                "--nocapture",
                "--test-threads=1",
            ])
            .env(SCENARIO, scenario)
            .env(DIR, dir)
            .env("RUST_BACKTRACE", "0")
            .env_remove("RUST_LOG")
            .output()
            .unwrap()
    }

    fn out(o: &Output) -> (String, String) {
        (
            String::from_utf8_lossy(&o.stdout).into_owned(),
            String::from_utf8_lossy(&o.stderr).into_owned(),
        )
    }

    fn next_run(data: &Path) -> Option<CrashExit> {
        CrashStore::new(data)
            .begin_run("next", chzzk_shell::jobs::now_secs())
            .map(|r| r.exit)
    }

    fn logs(dir: &Path) -> String {
        std::fs::read_dir(dir)
            .unwrap()
            .map(|e| std::fs::read_to_string(e.unwrap().path()).unwrap())
            .collect()
    }

    /// 합성 비밀을 형식 문자열 payload에 넣은 패닉 → 로그·패닉 기록·크래시 기록에 0회. `&'static str` payload는
    /// 로그에 남는다(대조)(AC-F1-08)
    #[test]
    fn panic_payload_stays_out_of_logs_and_records() {
        let t = tempfile::tempdir().unwrap();
        let o = spawn("secret", t.path());
        let (stdout, stderr) = out(&o);
        assert!(o.status.success(), "{stdout}{stderr}");
        assert!(stdout.contains(ALIVE), "{stdout}{stderr}");
        // 기본 훅(stderr)은 payload를 찍는다: 자식이 정말 그 payload로 패닉했다는 대조
        assert!(stderr.contains("LEAK_SENTINEL_log"), "{stderr}");
        let log = logs(&t.path().join("log"));
        assert!(log.contains("패닉"), "{log}");
        assert!(log.contains(STATIC_PAYLOAD), "{log}");
        assert!(log.contains("app/src-tauri/src/logging.rs"), "{log}");
        assert!(!log.contains("sentinel"), "{log}");
        assert!(!stdout.contains("sentinel"), "{stdout}");
        let data = t.path().join("data");
        let note = std::fs::read_to_string(data.join(PANIC_NOTE_FILE)).unwrap();
        assert!(!note.contains("sentinel"), "{note}");
    }

    /// 로그 폴더 쓰기 불가 환경에서 패닉 → 기록 있음·stderr 있음(AC-F1-06)
    #[test]
    fn panic_is_recorded_when_the_log_folder_is_unwritable() {
        let t = tempfile::tempdir().unwrap();
        let o = spawn("nolog", t.path());
        let (stdout, stderr) = out(&o);
        assert!(!o.status.success(), "{stdout}{stderr}");
        assert!(stderr.contains("로그 파일을 열지 못함"), "{stderr}");
        assert!(stderr.contains("panicked"), "{stderr}");
        assert!(
            matches!(
                next_run(&t.path().join("data")),
                Some(CrashExit::Panic { .. })
            ),
            "{stdout}{stderr}"
        );
    }

    /// 로그 초기화(`try_init`)가 실패해도 패닉 기록 훅은 걸려 있다(DC-F1.10)
    #[test]
    fn panic_is_recorded_when_log_init_fails() {
        let t = tempfile::tempdir().unwrap();
        let o = spawn("tryinit", t.path());
        let (stdout, stderr) = out(&o);
        assert!(!o.status.success(), "{stdout}{stderr}");
        assert!(stderr.contains("panicked"), "{stderr}");
        assert!(
            matches!(
                next_run(&t.path().join("data")),
                Some(CrashExit::Panic { .. })
            ),
            "{stdout}{stderr}"
        );
    }

    /// `flush`는 밀린 줄을 파일에 쓰고 뒤 로그도 계속 쓴다(f6 끄기 요청 직전, DC-F6.7). `close` 뒤 `flush`는 아무것도 안 한다
    #[test]
    fn flush_writes_pending_lines_and_keeps_logging() {
        let t = tempfile::tempdir().unwrap();
        let o = spawn("flush", t.path());
        let (stdout, stderr) = out(&o);
        assert!(o.status.success(), "{stdout}{stderr}");
        assert!(stdout.contains(ALIVE), "{stdout}{stderr}");
    }

    /// 자식 진입점. `SCENARIO`가 없으면(보통 시험 실행) 바로 통과한다.
    #[test]
    fn child() {
        use tracing_subscriber::util::SubscriberInitExt;
        let Ok(scenario) = std::env::var(SCENARIO) else {
            return;
        };
        let dir = std::path::PathBuf::from(std::env::var_os(DIR).unwrap());
        let data = dir.join("data");
        // 데이터 폴더는 잠금(app.lock)이 만든다
        std::fs::create_dir_all(&data).unwrap();
        // 앱 순서: 패닉 기록 훅(run) → 로그 초기화(setup) → 시작 판정(잠금 뒤)
        chzzk_shell::crash::install_panic_hook();
        match scenario.as_str() {
            "secret" => {
                let guard = super::init(&dir.join("log")).expect("로그 파일");
                let _run = CrashRun::begin(&data, chzzk_shell::jobs::now_secs());
                assert!(std::panic::catch_unwind(|| panic!("{SECRET}")).is_err());
                let note = std::fs::read_to_string(data.join(PANIC_NOTE_FILE)).unwrap();
                assert!(!note.is_empty());
                assert!(std::panic::catch_unwind(|| panic!("정적 패닉 메시지")).is_err());
                guard.close();
                println!("{ALIVE}");
            }
            "flush" => {
                let log_dir = dir.join("log");
                let guard = super::init(&log_dir).expect("로그 파일");
                tracing::info!("flush-before-line");
                guard.flush();
                // guard를 놓지 않았는데 이미 파일에 있다
                assert!(logs(&log_dir).contains("flush-before-line"));
                tracing::info!("flush-after-line");
                guard.flush();
                assert!(
                    logs(&log_dir).contains("flush-after-line"),
                    "flush 뒤에도 쓴다"
                );
                guard.close();
                tracing::info!("after-close-line");
                guard.flush();
                assert!(!logs(&log_dir).contains("after-close-line"));
                println!("{ALIVE}");
            }
            "nolog" => {
                let blocker = dir.join("blocker");
                std::fs::write(&blocker, b"x").unwrap();
                assert!(super::init(&blocker.join("log")).is_none());
                let _run = CrashRun::begin(&data, chzzk_shell::jobs::now_secs());
                panic!("로그 없이 패닉");
            }
            "tryinit" => {
                // 전역 subscriber가 이미 있다: init의 try_init이 실패해 로그 훅을 걸지 않는다
                tracing_subscriber::registry().try_init().unwrap();
                let _ = super::init(&dir.join("log"));
                let _run = CrashRun::begin(&data, chzzk_shell::jobs::now_secs());
                panic!("로그 초기화 실패 뒤 패닉");
            }
            other => unreachable!("{other}"),
        }
    }
}
