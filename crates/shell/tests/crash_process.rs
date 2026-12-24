//! 비정상 종료 감지의 자식 프로세스 시험(UI 개편 f1, AC-F1-01·06·08 셸 몫). 이 시험 바이너리를 `child` 시험 하나만으로
//! 다시 띄워 실제로 패닉·이중 패닉·abort·정상 종료를 일으키고, 부모가 다음 실행의 시작 판정을 본다.

use std::path::Path;
use std::process::{Command, Output};
use std::sync::atomic::{AtomicUsize, Ordering};

use chzzk_shell::crash::{
    CRASH_RECORD_FILE, CrashExit, CrashRun, CrashStore, EXIT_MARKER_FILE, ExitPath,
    PANIC_NOTE_FILE, arm_panic_note, install_panic_hook,
};

/// 자식 시나리오(환경 변수). 없으면 `child`는 아무것도 하지 않고 통과한다.
const SCENARIO: &str = "CHZZK_CRASH_CHILD";
const DIR: &str = "CHZZK_CRASH_DIR";
/// 합성 비밀(쿠키·토큰·경로 모양). 패닉 payload에만 넣는다.
const SECRET: &str =
    "LEAK_SENTINEL_crash cookie=sentinel-cookie token=sentinel-token /home/sentinel-user/x";
const ALIVE: &str = "CRASH_CHILD_ALIVE";

fn spawn(scenario: &str, dir: &Path) -> Output {
    Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "child", "--nocapture", "--test-threads=1"])
        .env(SCENARIO, scenario)
        .env(DIR, dir)
        .env("RUST_BACKTRACE", "0")
        .output()
        .unwrap()
}

/// 다음 실행의 시작 판정.
fn next_run(dir: &Path) -> Option<CrashExit> {
    CrashStore::new(dir)
        .begin_run("next", chzzk_shell::jobs::now_secs())
        .map(|r| r.exit)
}

fn text(o: &Output) -> String {
    format!(
        "{}{}",
        String::from_utf8_lossy(&o.stdout),
        String::from_utf8_lossy(&o.stderr)
    )
}

/// 판정 표(AC-F1-01): `panic!` → panic, 이중 패닉 → panic, `process::abort()` → unknown, 정상 종료 → 없음
#[test]
fn child_exit_table() {
    for (scenario, want) in [
        ("panic", Some("panic")),
        ("double", Some("panic")),
        ("abort", Some("unknown")),
        ("clean", None),
    ] {
        let t = tempfile::tempdir().unwrap();
        let o = spawn(scenario, t.path());
        assert_eq!(
            o.status.success(),
            scenario == "clean",
            "{scenario}: {}",
            text(&o)
        );
        let got = next_run(t.path()).map(|e| match e {
            CrashExit::Panic { location, .. } => {
                // 위치는 이 시험 파일(작업 공간 상대). 이중 패닉은 Linux·macOS에서 런타임 panic_in_cleanup
                // (library/core/src/panicking.rs)이 훅을 한 번 더 부르지만 앞 기록을 덮지 않는다(crash::write_panic_note)
                assert_eq!(
                    location.as_deref().map(|l| l.split(':').next().unwrap()),
                    Some("crates/shell/tests/crash_process.rs"),
                    "{scenario}"
                );
                "panic"
            }
            CrashExit::Unknown { .. } => "unknown",
        });
        assert_eq!(got, want, "{scenario}: {}", text(&o));
    }
}

/// 합성 비밀을 패닉 payload에 넣어도 패닉 기록·크래시 기록에 0회(AC-F1-08 셸 몫. 로그는 앱 `logging` 시험)
#[test]
fn payload_never_reaches_files() {
    let t = tempfile::tempdir().unwrap();
    let o = spawn("panic", t.path());
    assert!(!o.status.success());
    // 기본 훅이 stderr에 payload를 찍는다: 자식이 정말 그 payload로 패닉했다는 대조
    assert!(text(&o).contains("LEAK_SENTINEL_crash"), "{}", text(&o));
    let note = std::fs::read_to_string(t.path().join(PANIC_NOTE_FILE)).unwrap();
    assert!(!note.contains("sentinel"), "{note}");
    assert!(next_run(t.path()).is_some());
    for name in [CRASH_RECORD_FILE, EXIT_MARKER_FILE] {
        let s = std::fs::read_to_string(t.path().join(name)).unwrap();
        assert!(!s.contains("sentinel"), "{name}: {s}");
    }
}

/// 훅 안 쓰기 실패 주입(쓸 수 없는 폴더) → abort 아님, 이전 훅 정확히 1회(AC-F1-06 셸 몫)
#[test]
fn hook_write_failure_is_ignored() {
    let t = tempfile::tempdir().unwrap();
    let o = spawn("hookfail", t.path());
    assert!(o.status.success(), "{}", text(&o));
    assert!(text(&o).contains(ALIVE), "{}", text(&o));
}

static PREV_CALLS: AtomicUsize = AtomicUsize::new(0);

/// 자식 진입점. `SCENARIO`가 없으면(보통 시험 실행) 바로 통과한다.
#[test]
fn child() {
    let Ok(scenario) = std::env::var(SCENARIO) else {
        return;
    };
    let dir = std::path::PathBuf::from(std::env::var_os(DIR).unwrap());
    if scenario == "hookfail" {
        // 이전 훅 = 호출 수를 세는 훅
        std::panic::set_hook(Box::new(|_| {
            PREV_CALLS.fetch_add(1, Ordering::SeqCst);
        }));
        install_panic_hook();
        // 부모가 파일이라 폴더를 만들 수 없다: 훅 안 쓰기가 실패한다
        let blocker = dir.join("blocker");
        std::fs::write(&blocker, b"x").unwrap();
        arm_panic_note(&blocker.join("data"), "id");
        let r = std::panic::catch_unwind(|| panic!("주입"));
        assert!(r.is_err());
        assert_eq!(PREV_CALLS.load(Ordering::SeqCst), 1);
        assert!(!blocker.join("data").exists());
        println!("{ALIVE}");
        return;
    }
    install_panic_hook();
    let run = CrashRun::begin(&dir, chzzk_shell::jobs::now_secs());
    match scenario.as_str() {
        "panic" => panic!("{SECRET}"),
        "double" => {
            struct PanicOnDrop;
            impl Drop for PanicOnDrop {
                fn drop(&mut self) {
                    panic!("둘째 패닉");
                }
            }
            let _d = PanicOnDrop;
            panic!("첫째 패닉");
        }
        "abort" => std::process::abort(),
        "clean" => {
            run.finish(ExitPath::AppExit);
        }
        other => unreachable!("{other}"),
    }
}
