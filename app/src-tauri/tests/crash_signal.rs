//! 세션 종료 신호의 자식 프로세스 시험(UI 개편 F1-M2, AC-F1-02): unix GUI가 SIGTERM·SIGHUP을 받으면 표지 `session_end`를
//! 쓰고 정상 종료 길로 가서 다음 실행에 안내가 없고, SIGKILL로 죽으면 안내가 있다(`unknown`).
//!
//! 이 시험 바이너리를 `child` 시험 하나만으로 다시 띄운다. 자식은 실제 앱과 같은 `session_end::spawn_signal_watch`를 건다.
//! `kill`을 띄우는 fork가 잠금 파일을 함께 쥐는 문제(`cli_signal.rs` 머리말)를 피하려고 따로 둔 파일이다.
#![cfg(unix)]

use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;

use chzzk_app_lib::session_end::spawn_signal_watch;
use chzzk_shell::crash::{CrashExit, CrashRun, CrashStore, ExitState};

const SCENARIO: &str = "CHZZK_SIGNAL_CHILD";
const DIR: &str = "CHZZK_SIGNAL_DIR";
const READY: &str = "SIGNAL_CHILD_READY";

/// 자식을 띄워 처리기가 걸린 뒤 신호를 보내고, 끝난 상태·남은 표지·다음 실행 판정을 돌려준다.
fn run_child(
    sig: &str,
    dir: &Path,
) -> (
    std::process::ExitStatus,
    Option<ExitState>,
    Option<CrashExit>,
) {
    let mut child = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "child", "--nocapture", "--test-threads=1"])
        .env(SCENARIO, "wait")
        .env(DIR, dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let mut out = BufReader::new(child.stdout.take().unwrap());
    let mut line = String::new();
    loop {
        line.clear();
        let n = out.read_line(&mut line).unwrap();
        assert!(n > 0, "{sig}: 자식이 준비 전에 끝남");
        if line.contains(READY) {
            break;
        }
    }
    let ok = Command::new("kill")
        .args([&format!("-{sig}"), &child.id().to_string()])
        .status()
        .unwrap()
        .success();
    assert!(ok, "kill -{sig}");
    let status = child.wait().unwrap();
    let store = CrashStore::new(dir);
    let marker = store.marker().map(|m| m.state);
    let next = store
        .begin_run("next", chzzk_shell::jobs::now_secs())
        .map(|r| r.exit);
    (status, marker, next)
}

/// AC-F1-02: `kill -TERM`·`kill -HUP` → 안내 없음(표지 session_end, 정상 종료 코드), `kill -KILL` → 안내 있음(unknown)
#[test]
fn signals_table() {
    for sig in ["TERM", "HUP"] {
        let t = tempfile::tempdir().unwrap();
        let (status, marker, next) = run_child(sig, t.path());
        assert!(status.success(), "{sig}: {status:?}");
        assert_eq!(marker, Some(ExitState::SessionEnd), "{sig}");
        assert_eq!(next, None, "{sig}");
    }
    let t = tempfile::tempdir().unwrap();
    let (status, marker, next) = run_child("KILL", t.path());
    assert!(!status.success(), "{status:?}");
    assert_eq!(marker, Some(ExitState::Running));
    assert!(matches!(next, Some(CrashExit::Unknown { .. })), "{next:?}");
}

/// 자식 진입점. `SCENARIO`가 없으면(보통 시험 실행) 바로 통과한다.
#[test]
fn child() {
    if std::env::var(SCENARIO).is_err() {
        return;
    }
    let dir = std::path::PathBuf::from(std::env::var_os(DIR).unwrap());
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()
        .unwrap();
    let run = CrashRun::begin(&dir, chzzk_shell::jobs::now_secs());
    // 앱은 `app.exit(0)`(정상 종료 길). 자식은 같은 자리에서 프로세스를 정상 코드로 끝낸다
    spawn_signal_watch(rt.handle(), run.finisher(), || std::process::exit(0));
    println!("{READY}");
    // 신호를 기다린다(오지 않으면 실패 코드)
    std::thread::sleep(Duration::from_secs(60));
    std::process::exit(3);
}
