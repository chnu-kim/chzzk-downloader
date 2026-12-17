//! 종료 경로 표 중 업데이트 설치 행(UI 개편 F1-M2, AC-F1-03): mock 런타임에서 플러그인 `on_before_exit`가 부르는 실제
//! 훅(`update_io::before_exit`)과 설치 실패 처리(`AppInstallHost::resume_after_failed_install`)가 표지를 어떻게 쓰는지 본다.
//! 다른 행: `RunEvent::Exit`는 smoke gate, Windows `WM_ENDSESSION`·macOS 종료 알림은 `session_end` 단위 시험,
//! unix 신호는 `crash_signal.rs`.

use chzzk_app_lib::update_io::{AppInstallHost, before_exit};
use chzzk_shell::crash::{CrashRun, CrashStore, ExitPath, ExitState};
use chzzk_shell::update::InstallHost;
use tauri::Manager;
use tauri::test::{MockRuntime, mock_builder, mock_context, noop_assets};

const T0: u64 = 1_900_000_000;

fn app_with_run(dir: &std::path::Path) -> tauri::App<MockRuntime> {
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    app.manage(CrashRun::begin(dir, T0));
    app
}

/// 설치기를 띄우기 직전 훅은 `clean`을 쓴다(다음 실행 기록 없음). 설치기를 띄우지 못해 앱이 계속 돌면(F1-M2 리뷰 D1)
/// 설치 실패 처리가 `running`으로 되돌려 이후 크래시를 다음 실행이 보고, 뒤이은 정상 종료는 다시 `clean`을 쓴다
#[test]
fn update_install_writes_clean_and_failure_rearms() {
    let t = tempfile::tempdir().unwrap();
    let app = app_with_run(t.path());
    let h = app.handle().clone();
    let store = CrashStore::new(t.path());

    before_exit(&h);
    assert_eq!(store.marker().unwrap().state, ExitState::Clean);
    // 여기서 프로세스가 끝났다면: 다음 실행 기록 없음(사본 폴더에서 본다)
    let copy = tempfile::tempdir().unwrap();
    for f in std::fs::read_dir(t.path()).unwrap() {
        let f = f.unwrap();
        std::fs::copy(f.path(), copy.path().join(f.file_name())).unwrap();
    }
    assert_eq!(CrashStore::new(copy.path()).begin_run("next", T0 + 1), None);

    AppInstallHost(h.clone()).resume_after_failed_install();
    assert_eq!(store.marker().unwrap().state, ExitState::Running);
    let run = h.state::<CrashRun>();
    assert_eq!(run.finisher().finished(), None);
    assert!(run.finish(ExitPath::AppExit));
    assert_eq!(store.marker().unwrap().state, ExitState::Clean);
}

/// 표지를 쓰기 전의 설치 실패, 다른 경로(세션 종료)가 쓴 표지는 설치 실패 처리가 건드리지 않는다
#[test]
fn failed_install_keeps_other_markers() {
    let t = tempfile::tempdir().unwrap();
    let app = app_with_run(t.path());
    let h = app.handle().clone();
    let store = CrashStore::new(t.path());

    AppInstallHost(h.clone()).resume_after_failed_install();
    assert_eq!(store.marker().unwrap().state, ExitState::Running);
    assert!(h.state::<CrashRun>().finish(ExitPath::WindowsEndSession));
    AppInstallHost(h.clone()).resume_after_failed_install();
    assert_eq!(store.marker().unwrap().state, ExitState::SessionEnd);
}
