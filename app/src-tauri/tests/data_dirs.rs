//! 앱 폴더 배선(app.md 구현 중 변경 973): GUI(Tauri `app.path()`)와 CLI가 같은 폴더를 얻는다. 다르면 CLI가 다른
//! `session.json`·`jobs.json`을 보게 되므로 이 시험이 명령줄 모드의 기둥 하나다(cli-mode.md §7.4).
//!
//! 이전하는 함수에는 늘 임시 폴더를 준다. `os_bases()`를 넘기면 이 PC의 실제 사용자 데이터를 건드린다(release면 옮긴다).

use std::path::{Path, PathBuf};

use chzzk_app_lib::app_dirs::{
    BUILD_IDENTIFIER, Bases, app_paths, candidates, default_layout, isolated_layout, os_bases,
    prepare_gui, settle,
};
use chzzk_app_lib::cli::{
    self, CliLockState, GuiLock, IDENTIFIER, acquire_cli_locks, acquire_gui_lock, cli_paths,
};
use chzzk_app_lib::smoke::SmokeConfig;
use chzzk_app_lib::{InstanceLockState, acquire_instance_lock};
use chzzk_shell::data_dir::{Candidates, Chosen, Layout, migration_completed, resolve};
use chzzk_shell::services::AppPaths;
use tauri::test::{MockRuntime, mock_builder};
use tauri::{App, Context, Manager};

fn context() -> Context<MockRuntime> {
    tauri::generate_context!(test = true)
}

fn layout_of(app: &App<MockRuntime>) -> Layout {
    let p = app.path();
    Layout {
        config: p.app_config_dir().unwrap(),
        data: p.app_data_dir().unwrap(),
        // Windows에서 Tauri가 WebView 데이터 폴더로 주는 값이다(`manager/webview.rs`)
        local_data: p.app_local_data_dir().unwrap(),
        cache: p.app_cache_dir().unwrap(),
        log: p.app_log_dir().unwrap(),
    }
}

/// `setup`과 WebView가 보는 그대로: Tauri가 풀어 준 폴더 다섯과 앱 경로
fn tauri_view(ctx: Context<MockRuntime>) -> (Layout, AppPaths) {
    let app = mock_builder().build(ctx).unwrap();
    let p = app.path();
    let layout = layout_of(&app);
    let paths = AppPaths::new(
        layout.config.clone(),
        layout.data.clone(),
        layout.log.clone(),
        p.video_dir().ok(),
        p.download_dir().ok(),
        p.home_dir().ok(),
    )
    .with_cache(layout.cache.join("channels"));
    (layout, paths)
}

fn bases(root: &Path) -> Bases {
    Bases {
        roaming: root.join("Roaming"),
        local: root.join("Local"),
        migrate: true,
    }
}

fn temp_candidates(root: &Path) -> Candidates {
    candidates(IDENTIFIER, Some(bases(root))).unwrap()
}

/// 옛 버전이 쓰던 폴더: 목록·세션과 WebView 폴더
fn seed_old(c: &Candidates) {
    std::fs::create_dir_all(&c.old.data).unwrap();
    std::fs::write(c.old.data.join("jobs.json"), b"{\"old\":1}").unwrap();
    std::fs::write(c.old.data.join("session.json"), b"{}").unwrap();
    std::fs::create_dir_all(c.old.local_data.join("EBWebView")).unwrap();
}

/// 기본 배치가 Tauri 기본 경로와 같다(macOS·Linux의 실제 경로이자 시험용 빌드의 경로, 3 OS)
#[test]
fn default_layout_equals_tauri_defaults() {
    let (layout, paths) = tauri_view(context());
    let mine = default_layout(BUILD_IDENTIFIER).expect("홈 폴더가 있는 환경");
    assert_eq!(mine, layout);
    assert_eq!(app_paths(&mine), paths);
}

/// CLI가 아는 identifier가 이 빌드의 Tauri 설정(덮어쓰기 포함)과 같다
#[test]
fn build_identifier_equals_the_context_identifier() {
    assert_eq!(context().config().identifier, BUILD_IDENTIFIER);
}

/// 새 사용자·이전한 사용자: GUI가 정한 경로와 CLI가 정한 경로가 같고 새 배치다
#[test]
fn gui_and_cli_agree_on_the_new_layout() {
    for old_user in [false, true] {
        let t = tempfile::tempdir().unwrap();
        let c = temp_candidates(t.path());
        if old_user {
            seed_old(&c);
        }
        let mut ctx = context();
        ctx.config_mut().identifier = IDENTIFIER.into();
        let s = prepare_gui(ctx.config_mut(), None, Some(bases(t.path()))).unwrap();
        assert_eq!(s.resolution.chosen, Chosen::New, "{}", s.resolution.report);
        assert!(s.lock.is_none() && !s.superseded());
        let (layout, gui) = tauri_view(ctx);
        assert_eq!(layout, c.new);

        let (cli, settled) = cli_paths(IDENTIFIER, Some(bases(t.path()))).unwrap();
        assert_eq!(cli, gui);
        assert!(settled.unwrap().lock.is_none());
        assert_eq!(gui.data.join("jobs.json").is_file(), old_user);
        assert!(!c.old.data.exists() && !c.old.local_data.exists());
        // 화면에 보이는 경로(시작 실패 창의 로그 폴더, 설정의 정보)는 이 값이다
        assert!(
            gui.log.ends_with("VOD Clip Downloader/logs"),
            "{:?}",
            gui.log
        );
    }
}

/// CLI가 먼저 이전해도 GUI가 같은 폴더를 얻는다
#[test]
fn cli_first_then_gui() {
    let t = tempfile::tempdir().unwrap();
    seed_old(&temp_candidates(t.path()));
    let (cli, _) = cli_paths(IDENTIFIER, Some(bases(t.path()))).unwrap();
    assert!(cli.data.join("jobs.json").is_file());
    let mut ctx = context();
    ctx.config_mut().identifier = IDENTIFIER.into();
    prepare_gui(ctx.config_mut(), None, Some(bases(t.path()))).unwrap();
    assert_eq!(tauri_view(ctx).1, cli);
}

/// 옛 버전이 실행 중이면 GUI·CLI 모두 옛 배치 전체를 쓰고, 기존 잠금 흐름(다른 GUI·코드 5)으로 간다
#[test]
fn both_stay_on_the_old_layout_while_the_old_app_runs() {
    let t = tempfile::tempdir().unwrap();
    let c = temp_candidates(t.path());
    seed_old(&c);
    let InstanceLockState::Acquired(_old_app) = acquire_instance_lock(&c.old.data) else {
        panic!();
    };
    let mut ctx = context();
    ctx.config_mut().identifier = IDENTIFIER.into();
    let s = prepare_gui(ctx.config_mut(), None, Some(bases(t.path()))).unwrap();
    assert_eq!(s.resolution.chosen, Chosen::Old);
    assert!(matches!(s.lock, Some(GuiLock::OtherGui)), "{:?}", s.lock);
    let (layout, gui) = tauri_view(ctx);
    assert_eq!(layout, c.old);
    let (cli, settled) = cli_paths(IDENTIFIER, Some(bases(t.path()))).unwrap();
    assert_eq!(cli, gui);
    assert!(matches!(settled.unwrap().lock, Some(CliLockState::Busy)));
    assert!(c.old.data.join("jobs.json").is_file());
    assert!(!migration_completed(&c.new.data));
}

/// 옛 배치로 정한 뒤 옛 잠금을 쥐기까지 사이에 다른 프로세스가 이전을 끝냈다: 옛 폴더로 계속하지 않는다
fn old_decision_is_rechecked_after_locking<L>(lock: impl Fn(&Path) -> L) {
    let t = tempfile::tempdir().unwrap();
    let c = temp_candidates(t.path());
    seed_old(&c);
    let InstanceLockState::Acquired(old_app) = acquire_instance_lock(&c.old.data) else {
        panic!();
    };
    let mut old_app = Some(old_app);
    let mut asked: Vec<PathBuf> = Vec::new();
    let s = settle(&c, true, |data| {
        asked.push(data.to_path_buf());
        // 옛 앱이 끝나고 다른 새 버전이 이전을 마친 틈
        drop(old_app.take());
        for _ in 0..100 {
            if resolve(&c).chosen == Chosen::New {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(migration_completed(&c.new.data));
        lock(data)
    });
    assert_eq!(asked, std::slice::from_ref(&c.old.data));
    assert_eq!(s.resolution.chosen, Chosen::New);
    assert_eq!(s.resolution.layout, c.new);
    assert!(s.lock.is_none() && !s.superseded());
    assert!(c.new.data.join("jobs.json").is_file());
    assert!(!c.old.data.join("jobs.json").exists());
}

#[test]
fn gui_rechecks_the_marker_after_the_old_lock() {
    old_decision_is_rechecked_after_locking(acquire_gui_lock);
}

#[test]
fn cli_rechecks_the_marker_after_the_old_locks() {
    old_decision_is_rechecked_after_locking(acquire_cli_locks);
}

/// 창을 만드는 동안 이전이 끝난 경우를 `setup`이 알아본다(다시 실행의 조건)
#[test]
fn superseded_reports_a_later_migration() {
    let t = tempfile::tempdir().unwrap();
    let c = temp_candidates(t.path());
    seed_old(&c);
    let cli::CliLockState::Acquired(old_app) = acquire_cli_locks(&c.old.data) else {
        panic!();
    };
    let s = settle(&c, true, acquire_gui_lock);
    assert!(matches!(s.lock, Some(GuiLock::CliBusy)));
    assert!(!s.superseded());
    drop(old_app);
    for _ in 0..100 {
        if resolve(&c).chosen == Chosen::New {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    assert!(s.superseded());
}

/// 개발 빌드는 설치된 앱의 데이터를 옮기지 않는다: 이전 전이면 옛 배치, 이전된 PC면 새 배치를 GUI·CLI가 같이 쓴다
#[test]
fn debug_builds_never_migrate() {
    if let Some(b) = os_bases() {
        assert_eq!(b.migrate, !cfg!(debug_assertions));
    }
    let t = tempfile::tempdir().unwrap();
    let c = temp_candidates(t.path());
    seed_old(&c);
    let dev = || {
        Some(Bases {
            migrate: false,
            ..bases(t.path())
        })
    };
    for want in [Chosen::Old, Chosen::New] {
        let layout = if want == Chosen::Old {
            &c.old
        } else {
            // 설치된 새 버전이 이전을 마쳤고, 옛 버전이 옛 파일을 다시 만들었다
            assert_eq!(resolve(&c).chosen, Chosen::New);
            seed_old(&c);
            &c.new
        };
        let mut ctx = context();
        ctx.config_mut().identifier = IDENTIFIER.into();
        let s = prepare_gui(ctx.config_mut(), None, dev()).unwrap();
        assert_eq!(s.resolution.chosen, want);
        drop(s);
        let (seen, gui) = tauri_view(ctx);
        assert_eq!(&seen, layout);
        let (cli, _) = cli_paths(IDENTIFIER, dev()).unwrap();
        assert_eq!(cli, gui);
        assert!(c.old.data.join("session.json").is_file());
        assert!(c.old.local_data.join("EBWebView").is_dir());
        assert_eq!(c.new.data.exists(), want == Chosen::New);
    }
}

/// identifier가 다른 시험용 빌드: 덮어쓰기도 이전도 없이 Tauri 기본 경로다(GUI·CLI 같음)
#[test]
fn other_identifier_uses_the_tauri_defaults_and_touches_nothing() {
    let test_id = "io.example.invalid.test";
    let t = tempfile::tempdir().unwrap();
    seed_old(&temp_candidates(t.path()));
    let mut ctx = context();
    ctx.config_mut().identifier = test_id.into();
    assert!(prepare_gui(ctx.config_mut(), None, Some(bases(t.path()))).is_none());
    assert!(ctx.config().app.app_directories_override.is_none());
    let (layout, gui) = tauri_view(ctx);
    assert!(layout.data.ends_with(test_id) && layout.local_data.ends_with(test_id));
    let (cli, settled) = cli_paths(test_id, Some(bases(t.path()))).unwrap();
    assert_eq!(cli, gui);
    assert!(settled.is_none());
    let c = temp_candidates(t.path());
    assert!(c.old.data.join("jobs.json").is_file() && !c.new.data.exists());
}

/// Windows에서만 새 배치가 있고, 그 옛 배치가 지금까지 쓰던 Tauri 기본 경로다(경로 계산만 한다)
#[test]
fn only_windows_has_a_new_layout_and_its_old_one_is_the_tauri_default() {
    let c = candidates(IDENTIFIER, os_bases());
    assert_eq!(c.is_some(), cfg!(windows));
    if let Some(c) = c {
        assert_eq!(c.old, default_layout(IDENTIFIER).unwrap());
    }
}

/// 격리 배치를 넣으면 WebView 폴더를 포함한 다섯 폴더가 모두 임시 폴더 아래이고, 이전하지 않는다
fn assert_isolated(root: &Path, layout: &Layout) {
    let user = tempfile::tempdir().unwrap();
    seed_old(&temp_candidates(user.path()));
    let mut ctx = context();
    ctx.config_mut().identifier = IDENTIFIER.into();
    assert!(prepare_gui(ctx.config_mut(), Some(layout), Some(bases(user.path()))).is_none());
    let app = mock_builder().build(ctx).unwrap();
    // Tauri는 창을 만들 때 WebView 데이터 폴더를 만든다: 실제로 임시 폴더에 생기는지 본다(macOS는 이 폴더를 쓰지 않는다)
    tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    assert_eq!(layout.local_data.is_dir(), !cfg!(target_os = "macos"));
    let seen = layout_of(&app);
    assert_eq!(&seen, layout);
    for d in [
        &seen.config,
        &seen.data,
        &seen.local_data,
        &seen.cache,
        &seen.log,
    ] {
        assert!(d.starts_with(root), "{d:?}");
    }
    let c = temp_candidates(user.path());
    assert!(c.old.data.join("session.json").is_file() && !c.new.data.exists());
}

#[test]
fn smoke_is_isolated_including_the_webview() {
    let t = tempfile::tempdir().unwrap();
    let cfg = SmokeConfig::new(None, Some(t.path().into()), Path::new("unused"), 1);
    assert_isolated(t.path(), &cfg.layout());
}

/// 상대 경로 스모크 폴더도 실행 파일 폴더가 아니라 지금 폴더 기준이다(`setup`이 쓰는 값과 같다)
#[test]
fn relative_isolated_folder_resolves_against_the_current_dir() {
    let mut ctx = context();
    prepare_gui(
        ctx.config_mut(),
        Some(&isolated_layout(Path::new("iso"))),
        None,
    );
    let want = std::env::current_dir().unwrap().join("iso");
    assert_eq!(tauri_view(ctx).0, isolated_layout(&want));
}

#[cfg(feature = "e2e")]
#[test]
fn e2e_is_isolated_including_the_webview() {
    let t = tempfile::tempdir().unwrap();
    let cfg = chzzk_app_lib::e2e::E2eConfig::new(
        Some("http://127.0.0.1:1/".into()),
        Some(t.path().into()),
        None,
    )
    .unwrap()
    .unwrap();
    assert_isolated(t.path(), &cfg.layout());
}
