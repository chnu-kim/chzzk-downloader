//! 앱 상태 묶음(app.md §4 `App`, §15-11): 설정 → 매니저 순서로 열기, 앱 정보, `check_output`의 폴더 기본값,
//! 파일 열기·폴더 열기 대상.

mod common;

use std::path::Path;
use std::time::Duration;

use chzzk_core::{
    ClientConfig, ContentRef, Endpoints, PlaybackKind, RetryPolicy, TextScale, Theme,
};
use chzzk_shell::app::Reveal;
use chzzk_shell::dto::{
    AppFolder, JobStatus, LibraryFileState, LibraryOriginDto, LibraryRemoveStage, Nullable,
    SettingsPatch,
};
use chzzk_shell::dto::{HelpId, WebPage};
use chzzk_shell::services::AppPaths;
use chzzk_shell::{App, AuthSetup, ErrorCode, ErrorPayload, JobId, WorkerBase};
use common::harness::request;
use tempfile::TempDir;
use url::Url;
use wiremock::MockServer;

fn paths(root: &Path) -> AppPaths {
    AppPaths::new(
        root.join("config"),
        root.join("data"),
        root.join("log"),
        None,
        None,
        None,
    )
}

/// 아무 응답도 등록하지 않은 mock 서버(모든 요청이 404)에 붙인 클라이언트. 작업은 곧 실패한다.
fn config(server: &MockServer) -> ClientConfig {
    let base = Url::parse(&server.uri()).unwrap();
    ClientConfig {
        endpoints: Endpoints {
            chzzk_api: base.clone(),
            vodplay_api: base,
        },
        retry: RetryPolicy {
            max_attempts: 1,
            base: Duration::from_millis(1),
            cap: Duration::from_millis(1),
            // 테스트는 연결 대기(인내)를 기다리지 않는다.
            patience: Duration::ZERO,
            patience_cap: Duration::ZERO,
        },
        ..ClientConfig::default()
    }
}

fn open(root: &Path, server: &MockServer) -> App {
    App::open_with(
        paths(root),
        config(server),
        None,
        tokio::runtime::Handle::current(),
    )
    .unwrap()
}

async fn wait_status(app: &App, id: JobId, want: JobStatus) {
    for _ in 0..500 {
        if app
            .manager
            .list()
            .iter()
            .any(|j| j.id == id && j.status == want)
        {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("{id:?}가 {want:?}가 되지 않음: {:?}", app.manager.list());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn info_reports_paths_and_phase2_features() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let app = open(t.path(), &server);
    let info = app.info("1.2.3");
    assert_eq!(info.version, "1.2.3");
    assert_eq!(info.core_version, chzzk_core::VERSION);
    assert!(!info.features.auth);
    // 자동 보내기는 이 OS의 B6 켬 표지를 따른다(목록이 비면 거짓인 것은 crash.rs 단위 시험, app.md 구현 중 변경 654)
    assert_eq!(
        info.features.crash_report,
        chzzk_shell::crash::crash_notice_enabled(std::env::consts::OS)
    );
    assert_eq!(Path::new(&info.config_dir), t.path().join("config"));
    assert_eq!(Path::new(&info.data_dir), t.path().join("data"));
    assert_eq!(Path::new(&info.log_dir), t.path().join("log"));
    assert_eq!(
        Path::new(&info.default_download_folder),
        t.path().join("data/downloads")
    );
    assert_eq!(info.legacy_candidate, None);
}

/// `app_info`는 로그인 전에도 OS와 저장된 글자 크기·모양을 싣는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn info_carries_platform_and_appearance() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let app = open(t.path(), &server);
    let info = app.info("1.0.0");
    assert_eq!(info.platform, chzzk_core::Platform::current().into());
    assert_eq!(info.text_scale, TextScale::Default);
    assert_eq!(info.theme, Theme::System);

    app.update_settings(SettingsPatch {
        text_scale: Some(TextScale::XLarge),
        theme: Some(Theme::Dark),
        ..SettingsPatch::default()
    })
    .unwrap();
    let info = app.info("1.0.0");
    assert_eq!(
        (info.text_scale, info.theme),
        (TextScale::XLarge, Theme::Dark)
    );
    drop(app);

    // 다시 열어도 로그인 전 화면이 쓸 값이 남아 있다
    let info = open(t.path(), &server).info("1.0.0");
    assert_eq!(
        (info.text_scale, info.theme),
        (TextScale::XLarge, Theme::Dark)
    );
}

/// 진단 정보 필드(DC-F3.5): OS 버전·CPU 구조는 셸이 채우고, 웹뷰 버전은 앱 셸이 한 번 넣은 값(정제)을 싣는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn info_carries_os_arch_and_injected_webview_version() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let app = open(t.path(), &server);
    let info = app.info("1.0.0");
    assert_eq!(info.arch, std::env::consts::ARCH);
    assert_eq!(info.os_version, chzzk_shell::system_info::os_version());
    assert!(info.os_version.is_some(), "세 OS 모두 OS 버전을 얻는다");
    // 넣기 전에는 모른다
    assert_eq!(info.webview_version, None);

    // 정제를 거쳐 들어가고, 두 번째부터는 무시한다
    app.set_webview_version(Some(" 131.0.2903.70 웹뷰\n"));
    app.set_webview_version(Some("999"));
    assert_eq!(
        app.info("1.0.0").webview_version.as_deref(),
        Some("131.0.2903.70")
    );

    // 얻지 못한 값(None)·정제 뒤 빈 값은 None
    let t2 = TempDir::new().unwrap();
    let other = open(t2.path(), &server);
    other.set_webview_version(Some("웹뷰"));
    assert_eq!(other.info("1.0.0").webview_version, None);
    let long = "7".repeat(80);
    let t3 = TempDir::new().unwrap();
    let third = open(t3.path(), &server);
    third.set_webview_version(Some(&long));
    assert_eq!(third.info("1.0.0").webview_version.unwrap().len(), 64);
}

/// `open_web_page`가 열 주소: 로그인 서버가 없으면 `invalidInput`, 있으면 출처 아래 고정 경로.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn web_page_url_needs_a_worker_base() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let off = open(t.path(), &server);
    for page in [WebPage::Privacy, WebPage::Licenses, WebPage::Changes] {
        assert_eq!(
            off.web_page_url(page, None).unwrap_err().code,
            ErrorCode::InvalidInput
        );
    }

    let t2 = TempDir::new().unwrap();
    let base = WorkerBase::parse("https://worker.example.invalid").unwrap();
    let on = App::open_with_auth(
        paths(t2.path()),
        config(&server),
        None,
        tokio::runtime::Handle::current(),
        AuthSetup::Enabled {
            base,
            app_version: "0.1.0".into(),
        },
    )
    .unwrap();
    assert_eq!(
        on.web_page_url(WebPage::Privacy, None).unwrap(),
        "https://worker.example.invalid/privacy"
    );
    assert_eq!(
        on.web_page_url(WebPage::Licenses, None).unwrap(),
        "https://worker.example.invalid/licenses"
    );
    assert_eq!(
        on.web_page_url(WebPage::Changes, None).unwrap(),
        "https://worker.example.invalid/docs/changes"
    );
    // 도움말은 앵커 없이 `/help`, 앵커가 있으면 그 주제의 제목(`h2 id`)으로 간다(오류 L2 링크, app.md 구현 중 변경 84)
    assert_eq!(
        on.web_page_url(WebPage::Help, None).unwrap(),
        "https://worker.example.invalid/help"
    );
    assert_eq!(
        on.web_page_url(WebPage::Help, Some(HelpId::Editors))
            .unwrap(),
        "https://worker.example.invalid/help#editors"
    );
    assert_eq!(
        on.web_page_url(WebPage::Help, Some(HelpId::DiskFull))
            .unwrap(),
        "https://worker.example.invalid/help#disk-full"
    );
    // 앵커는 도움말에만 붙는다. 다른 페이지에 붙이면 거부한다
    for page in [WebPage::Privacy, WebPage::Licenses, WebPage::Changes] {
        assert_eq!(
            on.web_page_url(page, Some(HelpId::Editors))
                .unwrap_err()
                .code,
            ErrorCode::InvalidInput
        );
    }
    // 로그인 서버가 없는 빌드는 앵커가 있어도 열 곳이 없다
    assert_eq!(
        off.web_page_url(WebPage::Help, Some(HelpId::Editors))
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn manager_opens_with_saved_parallel_setting() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    {
        let app = open(t.path(), &server);
        let dto = app
            .update_settings(SettingsPatch {
                max_parallel_downloads: Some(9),
                ..SettingsPatch::default()
            })
            .unwrap();
        assert_eq!(dto.max_parallel_downloads, 3);
    }
    let app = open(t.path(), &server);
    assert_eq!(app.settings.get().max_parallel_downloads, 3);
}

/// 저장된 속도 상한이 앱을 다시 열 때 매니저까지 닿는다(`App::open_with_auth`의 `ManagerConfig` 연결).
/// 이 연결이 끊기면 재시작 뒤 상한이 조용히 꺼진다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn manager_opens_with_saved_rate_limits() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    std::fs::create_dir_all(t.path().join("config")).unwrap();
    std::fs::write(
        t.path().join("config").join("settings.json"),
        r#"{"totalRateLimit":5000000,"jobRateLimit":2000000}"#,
    )
    .unwrap();
    let app = open(t.path(), &server);
    assert_eq!(
        app.settings.get().total_rate_limit,
        Some(5_000_000),
        "설정 파일을 읽었다"
    );
    assert_eq!(
        app.manager.rate_limits(),
        (Some(5_000_000), Some(2_000_000)),
        "매니저가 저장된 상한으로 열렸다"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn check_output_defaults_to_settings_folder() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let app = open(t.path(), &server);
    let custom = t.path().join("custom");
    app.update_settings(SettingsPatch {
        download_folder: Nullable::Set(custom.to_string_lossy().into_owned()),
        ..SettingsPatch::default()
    })
    .unwrap();
    let c = app
        .check_output(
            None,
            "이름",
            &ContentRef::Video { video_no: 1 },
            "720p",
            PlaybackKind::LiveRewindHls,
            None,
            None,
            Default::default(),
        )
        .unwrap();
    assert_eq!(Path::new(&c.path), custom.join("이름.mp4"));
    // 폴더를 넘기면 그 폴더다.
    let other = t.path().join("other");
    let c = app
        .check_output(
            Some(other.to_str().unwrap()),
            "이름",
            &ContentRef::Video { video_no: 1 },
            "720p",
            PlaybackKind::LiveRewindHls,
            None,
            None,
            Default::default(),
        )
        .unwrap();
    assert_eq!(Path::new(&c.path), other.join("이름.mp4"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn existing_output_target_opens_only_checked_existing_files() {
    // 같은 이름 충돌 알림의 [파일 열기](UI 개편 DC-70 70.1): check_output이 "있다"고 돌려준 경로만 연다
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let app = open(t.path(), &server);
    let dir = t.path().join("out");
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("이름.mp4");
    let check = |app: &chzzk_shell::App| {
        app.check_output(
            Some(dir.to_str().unwrap()),
            "이름",
            &ContentRef::Video { video_no: 1 },
            "720p",
            PlaybackKind::LiveRewindHls,
            None,
            None,
            Default::default(),
        )
        .unwrap()
    };
    // 아직 없는 파일: 확인했어도 "있다"가 아니므로 열 수 없다
    let c = check(&app);
    assert!(!c.exists);
    assert_eq!(
        app.existing_output_target(&c.path).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    // 파일이 생긴 뒤 다시 확인하면 그 경로만 열 수 있다
    std::fs::write(&file, b"x").unwrap();
    let c = check(&app);
    assert!(c.exists);
    assert_eq!(app.existing_output_target(&c.path).unwrap(), file);
    // 확인하지 않은 다른 경로는 거부
    let other = dir.join("다른.mp4");
    std::fs::write(&other, b"x").unwrap();
    assert_eq!(
        app.existing_output_target(&other.to_string_lossy())
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
    // 확인한 뒤 사라졌으면 fileMissing
    std::fs::remove_file(&file).unwrap();
    assert_eq!(
        app.existing_output_target(&c.path).unwrap_err().code,
        ErrorCode::FileMissing
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn open_and_reveal_targets() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let app = open(t.path(), &server);
    let folder = t.path().join("out");
    let mut req = request("영상");
    req.folder = Some(folder.to_string_lossy().into_owned());
    let job = app.enqueue(req).await.unwrap();
    wait_status(&app, job.id, JobStatus::Failed).await;

    let file = folder.join("영상.mp4");
    // 파일도 폴더도 없다(코어가 만든 빈 폴더를 지운다).
    if folder.exists() {
        std::fs::remove_dir_all(&folder).unwrap();
    }
    let e = app.open_target(job.id).unwrap_err();
    assert_eq!(e.code, ErrorCode::FileMissing);
    let e = app.reveal_target(job.id).unwrap_err();
    assert_eq!(e.code, ErrorCode::FileMissing);
    assert_eq!(
        e.payload,
        Some(ErrorPayload::Path {
            path: folder.to_string_lossy().into_owned()
        })
    );

    // 폴더만 있다: 폴더를 연다.
    std::fs::create_dir_all(&folder).unwrap();
    assert!(app.open_target(job.id).is_err());
    assert_eq!(
        app.reveal_target(job.id).unwrap(),
        Reveal::Folder(folder.clone())
    );

    // 파일이 있다.
    std::fs::write(&file, b"x").unwrap();
    assert_eq!(app.open_target(job.id).unwrap(), file);
    assert_eq!(app.reveal_target(job.id).unwrap(), Reveal::Item(file));

    let e = app.open_target(JobId(999)).unwrap_err();
    assert_eq!(e.code, ErrorCode::JobNotFound);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn folder_targets_follow_paths_and_settings() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let app = open(t.path(), &server);
    assert_eq!(
        app.folder_target(AppFolder::Config).unwrap(),
        t.path().join("config")
    );
    // 로그 폴더가 아직 없어도 만들고 연다.
    let log = app.folder_target(AppFolder::Logs).unwrap();
    assert_eq!(log, t.path().join("log"));
    assert!(log.is_dir());
    // 저장 폴더: 설정이 없으면 기본 폴더({data}/downloads), 아직 없으면 만든다.
    let def = app.folder_target(AppFolder::Downloads).unwrap();
    assert_eq!(def, t.path().join("data").join("downloads"));
    assert!(def.is_dir());
    // 설정 폴더를 바꾸면 그 폴더.
    let mine = t.path().join("내 영상");
    app.update_settings(SettingsPatch {
        download_folder: Nullable::Set(mine.to_string_lossy().into_owned()),
        ..SettingsPatch::default()
    })
    .unwrap();
    assert_eq!(app.folder_target(AppFolder::Downloads).unwrap(), mine);
    assert!(mine.is_dir());
    // 만들 수 없으면(같은 이름의 파일) io 오류와 경로.
    let blocked = t.path().join("막힘");
    std::fs::write(&blocked, b"x").unwrap();
    app.update_settings(SettingsPatch {
        download_folder: Nullable::Set(blocked.to_string_lossy().into_owned()),
        ..SettingsPatch::default()
    })
    .unwrap();
    let e = app.folder_target(AppFolder::Downloads).unwrap_err();
    assert_eq!(e.code, ErrorCode::Io);
    assert_eq!(
        e.payload,
        Some(ErrorPayload::Path {
            path: blocked.to_string_lossy().into_owned()
        })
    );
}

/// 볼륨 기준 이름 규칙(core.md 57): FAT·exFAT·원격 볼륨은 어느 host에서든 Windows 규칙의 이름을 낸다.
/// 유닉스 파일 시스템은 host 규칙 그대로다. 순수 함수라 한 host에서 세 OS를 본다.
#[test]
fn volume_platform_picks_windows_names_on_fat() {
    use chzzk_core::Platform;
    use chzzk_core::naming::output_path;
    use chzzk_shell::volume::{VolumeFs, naming_platform};

    let folder = Path::new("/vol/VOD Clip Downloader");
    let name = "[261004] 채널 - 질문: 뭐? 1.mp4";
    let windows = output_path(folder, name, Platform::Windows);
    for host in [Platform::MacOs, Platform::Linux, Platform::Windows] {
        for fs in [
            VolumeFs::Fat,
            VolumeFs::ExFat,
            VolumeFs::Smb,
            VolumeFs::Unknown,
        ] {
            let p = naming_platform(host, fs);
            assert_eq!(p, Platform::Windows, "{host:?} {fs:?}");
            assert_eq!(output_path(folder, name, p), windows);
        }
    }
    // 유닉스 파일 시스템은 host 규칙이다(Windows host는 늘 Windows).
    assert_eq!(
        naming_platform(Platform::MacOs, VolumeFs::Unix),
        Platform::MacOs
    );
    assert_eq!(
        naming_platform(Platform::Linux, VolumeFs::Unix),
        Platform::Linux
    );
    assert_eq!(
        naming_platform(Platform::Windows, VolumeFs::Unix),
        Platform::Windows
    );
    // Windows 규칙은 `:`·`?`를 바꾸지만 macOS 규칙은 `:`만 바꾼다: 같은 이름이 달라야 의미가 있다.
    assert_ne!(
        output_path(folder, name, Platform::Windows),
        output_path(folder, name, Platform::Linux)
    );
}

/// UI 개편 DC-55 (1) `changeFolder` 판정: 저장 위치를 바꾼 뒤 실패 작업을 다시 시도해도 출력 경로는 추가할 때의 폴더다.
/// 그래서 작업 행(place `job`)의 오류 동작에는 [저장 폴더 변경…]을 잇지 않고 뺀다(`errors.ts` diskFull).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn retry_keeps_output_after_folder_change() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let app = open(t.path(), &server);
    let job = app.enqueue(request("영상")).await.unwrap();
    wait_status(&app, job.id, JobStatus::Failed).await;
    let (before, _) = app.manager.output_of(job.id).unwrap();
    let other = t.path().join("새 폴더");
    app.update_settings(SettingsPatch {
        download_folder: Nullable::Set(other.to_string_lossy().into_owned()),
        ..SettingsPatch::default()
    })
    .unwrap();
    app.resume_job(job.id, false).await.unwrap();
    let (after, _) = app.manager.output_of(job.id).unwrap();
    assert_eq!(after, before);
    assert!(!after.starts_with(&other));
}

/// 완료 기록 하나를 jobs.json에 써 두고 앱을 연다(파일 없음 표시는 저장하지 않으므로 reconcile이 계산한다)
fn open_with_completed(root: &Path, server: &MockServer, output: &Path) -> App {
    use chzzk_shell::dto::{ContentKindDto, OnExisting};
    use chzzk_shell::jobs::{JOBS_FILE, JOBS_VERSION, JobRecord, JobStore, JobsFile};
    let rec = JobRecord {
        facts: Default::default(),
        recording_started_at: None,
        scheduled_at: None,
        embed_metadata: true,
        id: JobId(1),
        url: "https://chzzk.naver.com/video/1".into(),
        content: ContentRef::Video { video_no: 1 },
        title: "완료".into(),
        channel_name: "c".into(),
        channel_id: None,
        kind: ContentKindDto::Video,
        quality_id: "720p".into(),
        quality_label: "720p".into(),
        expected_kind: PlaybackKind::LiveRewindHls,
        recording_id: None,
        output: output.to_path_buf(),
        on_existing: OnExisting::Overwrite,
        concurrency: 4,
        status: JobStatus::Completed,
        created_at: 1,
        finished_at: Some(2),
        stopped_at: None,
        range: None,
        final_bytes: Some(1),
        last_error: None,
        discard_on_start: false,
        output_replaced: false,
        partial_bytes: None,
        partial_total_bytes: None,
        missing: false,
        live_end: None,
        chat: None,
    };
    let data = root.join("data");
    std::fs::create_dir_all(&data).unwrap();
    let file = JobsFile {
        v: JOBS_VERSION,
        next_id: 2,
        jobs: vec![rec],
        ..JobsFile::default()
    };
    std::fs::write(data.join(JOBS_FILE), JobStore::encode(&file).unwrap()).unwrap();
    open(root, server)
}

/// 지운 기록은 다시 켜도 되살아나지 않는다: 그 파일을 만든 완료 작업도 목록에서 빠진다. 파일은 그대로다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn removed_library_record_does_not_come_back() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let file = t.path().join("완료.mp4");
    std::fs::write(&file, b"x").unwrap();
    let app = open_with_completed(t.path(), &server, &file);
    let records = |a: &App| a.manager.library().unwrap().records();
    let id = records(&app)[0].id;
    app.remove_library_record(id + 1).await.unwrap();
    assert_eq!(records(&app).len(), 1, "없는 번호는 무시한다");
    app.remove_library_record(id).await.unwrap();
    assert!(records(&app).is_empty());
    assert!(app.manager.list().is_empty());
    app.manager.flush();
    drop(app);
    let app = open(t.path(), &server);
    assert!(records(&app).is_empty());
    assert!(file.is_file());
}

/// 휴지통으로 보낸 것의 기록만 지운다. 저장하지 못하면 기록이 남는다: 파일은 이미 갔으니 오류로 만들지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn only_trashed_files_are_forgotten() {
    use chzzk_shell::dto::{LibraryTrashDto, TrashFailure};
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let file = t.path().join("완료.mp4");
    std::fs::write(&file, b"x").unwrap();
    let app = open_with_completed(t.path(), &server, &file);
    app.manager.flush();
    let id = app.list_library().unwrap()[0].id;
    let done = |failure| [LibraryTrashDto { id, failure }];
    app.forget_trashed(&done(Some(TrashFailure::NoTrash))).await;
    assert_eq!(app.list_library().unwrap().len(), 1);

    // 같은 이름의 폴더가 있으면 그 파일을 쓰지 못한다
    let path = t.path().join("data").join("library.json");
    std::fs::remove_file(&path).unwrap();
    std::fs::create_dir_all(path.join("x")).unwrap();
    app.forget_trashed(&done(None)).await;
    assert_eq!(app.list_library().unwrap().len(), 1);
    std::fs::remove_dir(path.join("x")).unwrap();
    std::fs::remove_dir(&path).unwrap();
    app.forget_trashed(&done(None)).await;
    assert!(app.list_library().unwrap().is_empty());
    assert!(app.manager.list().is_empty());
}

/// 받은 기록을 저장하지 못하면 지우지 않는다: 오류를 돌려주고 기록이 다시 보이며, 다시 켜도 그대로다. 저장할 수 있게 되면
/// 지워진다. 작업 목록만 저장하지 못했으면 지운 것이고, 옛 작업 목록으로 다시 켜도 되살아나지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_record_is_removed_when_the_library_is_saved() {
    use chzzk_shell::dto::LibraryRemoveStage::{Commit, Hold};
    for blocked in ["jobs.json", "library.json"] {
        let t = TempDir::new().unwrap();
        let server = MockServer::start().await;
        let file = t.path().join("완료.mp4");
        std::fs::write(&file, b"x").unwrap();
        let app = open_with_completed(t.path(), &server, &file);
        app.manager.flush();
        let path = t.path().join("data").join(blocked);
        let before = std::fs::read(&path).unwrap();
        let id = app.list_library().unwrap()[0].id;
        // 같은 이름의 폴더가 있으면 그 파일을 쓰지 못한다
        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir_all(path.join("x")).unwrap();
        app.library_remove(id, Hold).await.unwrap();
        assert!(app.list_library().unwrap().is_empty());
        let removed = app.library_remove(id, Commit).await.is_ok();
        assert_eq!(removed, blocked == "jobs.json");
        let left = usize::from(!removed);
        assert_eq!(app.list_library().unwrap().len(), left, "{blocked}");
        app.manager.flush();
        drop(app);

        std::fs::remove_dir(path.join("x")).unwrap();
        std::fs::remove_dir(&path).unwrap();
        std::fs::write(&path, before).unwrap();
        let app = open(t.path(), &server);
        assert_eq!(app.list_library().unwrap().len(), left, "{blocked}");
        app.remove_library_record(id).await.unwrap();
        drop(app);
        let app = open(t.path(), &server);
        assert!(app.list_library().unwrap().is_empty(), "{blocked}");
        assert!(file.is_file());
    }
}

/// 기록만 지운다: 받다 만 채팅이 있는 완료 작업과 그 채팅 파일은 남아 이어받을 수 있다. 그 작업이 남아 있어도 지운 기록은
/// 다음 시작에 되살아나지 않는다. 옮긴 파일의 기록이어도(그 작업은 옛 자리에 남는다) 같다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn removing_a_record_keeps_an_unfinished_chat() {
    use chzzk_shell::chat::{ChatPhase, ChatState};
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let out = t.path().join("a.mp4");
    let app = open_with_completed(t.path(), &server, &out);
    app.wait_opening_check();
    app.manager.flush();
    drop(app);
    let data = t.path().join("data");
    std::fs::remove_file(data.join("library.json")).unwrap();
    let path = data.join("jobs.json");
    let mut file: chzzk_shell::jobs::JobsFile =
        serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    let mut later = file.jobs[0].clone();
    (later.id, later.finished_at) = (JobId(2), Some(3));
    file.jobs[0].chat = Some(ChatState {
        phase: ChatPhase::Paused,
        ..ChatState::waiting(chzzk_core::chat::SubtitleFormat::Ass, later.on_existing)
    });
    file.jobs.push(later);
    std::fs::write(&path, serde_json::to_vec(&file).unwrap()).unwrap();
    let part = t.path().join("a.chat.jsonl.part");
    std::fs::write(&part, b"x").unwrap();

    let app = open(t.path(), &server);
    let moved = t.path().join("b.mp4");
    std::fs::write(&moved, b"x").unwrap();
    let id = app.list_library().unwrap()[0].id;
    app.files.relink(id, &moved).unwrap();
    let outputs: Vec<_> = app.manager.list().into_iter().map(|j| j.output).collect();
    assert_eq!(
        outputs,
        [&out, &moved].map(|p| p.to_string_lossy().into_owned())
    );
    app.remove_library_record(id).await.unwrap();
    // 두 번 다시 켜도 같다: 지운 표시는 그 작업이 목록에 있는 동안 남는다
    let mut app = Some(app);
    for _ in 0..3 {
        let app = app.take().unwrap_or_else(|| open(t.path(), &server));
        assert!(app.list_library().unwrap().is_empty());
        let jobs = app.manager.list();
        assert_eq!(jobs.len(), 1);
        assert_eq!(jobs[0].output, out.to_string_lossy());
        let chat = jobs[0].chat.as_ref().unwrap();
        assert_eq!(
            (chat.phase, chat.partial_bytes),
            (ChatPhase::Paused, Some(1))
        );
        assert!(part.is_file());
        app.manager.flush();
    }
}

/// 받은 기록을 저장하지 못하는 동안 목록에서 뺀 완료는 `jobs.json`에 따로 남는다. 그 기록을 지운 뒤 작업 목록을 새로 저장하지
/// 못하고 꺼져도 기록이 되살아나지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_removed_record_does_not_return_from_unrecorded() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let data = t.path().join("data");
    let (jobs, library) = (data.join("jobs.json"), data.join("library.json"));
    // 같은 이름의 폴더가 있으면 그 파일을 쓰지 못한다
    std::fs::create_dir_all(library.join("x")).unwrap();
    let app = open_with_completed(t.path(), &server, &t.path().join("완료.mp4"));
    app.wait_opening_check();
    drop(app);
    std::fs::remove_dir_all(&library).unwrap();
    let mut file: chzzk_shell::jobs::JobsFile =
        serde_json::from_slice(&std::fs::read(&jobs).unwrap()).unwrap();
    file.unrecorded = std::mem::take(&mut file.jobs);
    let stale = serde_json::to_vec(&file).unwrap();
    std::fs::write(&jobs, &stale).unwrap();

    let app = open(t.path(), &server);
    let id = app.list_library().unwrap()[0].id;
    app.remove_library_record(id).await.unwrap();
    app.manager.flush();
    drop(app);
    std::fs::write(&jobs, &stale).unwrap();
    let app = open(t.path(), &server);
    assert!(app.list_library().unwrap().is_empty());
}

/// 그림을 남겨 두었는지는 열 때 한 번 읽어 둔다: 작업 목록을 만들 때 디스크를 보지 않는다(작업 상태 잠금 안이다).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn job_thumbnails_do_not_touch_the_disk() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let kept = keep_thumbnail(t.path());
    let file = t.path().join("완료.mp4");
    std::fs::write(&file, b"x").unwrap();
    let app = open_with_completed(t.path(), &server, &file);
    app.wait_opening_check();
    std::fs::remove_dir_all(kept).unwrap();
    assert_eq!(
        app.manager.list()[0].thumb.as_deref(),
        Some("thumb://localhost/v/1")
    );
}

/// 받은 기록 command의 앱 몸통: 목록 모양, 없는 번호, 파일 확인 상한, 열 대상.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn library_commands_read_the_record() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let file = t.path().join("완료.mp4");
    std::fs::write(&file, b"x").unwrap();
    let app = open_with_completed(t.path(), &server, &file);
    let list = app.list_library().unwrap();
    assert_eq!(list.len(), 1);
    let r = &list[0];
    assert_eq!(r.job_id, Some(1));
    assert_eq!(r.origin, LibraryOriginDto::Downloaded);
    assert_eq!(r.output, file.to_string_lossy());
    let id = r.id;

    assert_eq!(r.thumb, None);
    assert_eq!(r.drive.is_some(), cfg!(windows));

    let files = app.files.check(&[id]).unwrap();
    assert_eq!(files[0].id, id);
    assert_eq!(files[0].state, LibraryFileState::Present);
    let gone = app.files.check(&[id + 1]).unwrap();
    assert_eq!(gone[0].state, LibraryFileState::Unknown, "없는 번호");
    assert!(app.files.check(&vec![id; 200]).is_ok());
    assert_eq!(
        app.files.check(&vec![id; 201]).unwrap_err().code,
        ErrorCode::InvalidInput
    );

    assert_eq!(app.files.open_target(id).unwrap(), file);
    assert_eq!(
        app.files.reveal_target(id).unwrap(),
        Reveal::Item(file.clone())
    );
    assert_eq!(
        app.files.open_target(id + 1).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    assert_eq!(
        app.files.reveal_target(id + 1).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    std::fs::remove_file(&file).unwrap();
    assert_eq!(
        app.files.open_target(id).unwrap_err().code,
        ErrorCode::FileMissing
    );
    assert_eq!(
        app.files.reveal_target(id).unwrap(),
        Reveal::Folder(t.path().to_path_buf())
    );

    // 지우기는 commit에서만 디스크에 닿는다. hold는 목록에서 빼고 undo는 되돌린다
    for (stage, shown) in [(LibraryRemoveStage::Hold, 0), (LibraryRemoveStage::Undo, 1)] {
        app.library_remove(id, stage).await.unwrap();
        app.library_remove(id + 1, stage).await.unwrap();
        assert_eq!(app.list_library().unwrap().len(), shown);
        assert_eq!(app.manager.library().unwrap().records().len(), 1);
        assert_eq!(app.manager.list().len(), 1);
    }
    app.library_remove(id, LibraryRemoveStage::Commit)
        .await
        .unwrap();
    assert!(app.list_library().unwrap().is_empty());
    assert!(app.manager.list().is_empty());
    app.library_remove(id, LibraryRemoveStage::Commit)
        .await
        .unwrap();
}

/// UI 개편 DC-55 (4) · T55.3: [열기]가 파일 없음이면 그 행을 곧바로 "완료 · 파일 없음"(missing true + 작업 이벤트 1회),
/// [폴더에서 보기]가 폴더를 열면(Reveal::Folder) 같고, 파일을 되돌리면 Reveal::Item → false. 저장하지 않고 재시작 뒤 reconcile이 계산한다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn open_reveal_mark_missing_and_reconcile_round_trip() {
    use common::harness::Recorder;
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let folder = t.path().join("out");
    std::fs::create_dir_all(&folder).unwrap();
    let file = folder.join("완료.mp4");
    std::fs::write(&file, b"x").unwrap();
    let id = JobId(1);
    let missing = |app: &App| {
        app.manager
            .list()
            .iter()
            .find(|j| j.id == id)
            .unwrap()
            .missing
    };
    {
        let app = open_with_completed(t.path(), &server, &file);
        // 연 뒤의 파일 확인이 아래에서 지웠다 되돌리는 사이에 끼면 늦게 온 결과가 덮는다
        app.wait_opening_check();
        assert!(!missing(&app));
        let rec = Recorder::new();
        app.manager.subscribe(rec.sink());
        let events = || rec.trace(id).len();

        // 파일을 옮겼다: [열기]가 fileMissing이고 행이 곧바로 파일 없음(이벤트 1회)
        std::fs::remove_file(&file).unwrap();
        assert_eq!(
            app.open_target(id).unwrap_err().code,
            ErrorCode::FileMissing
        );
        assert!(missing(&app));
        assert_eq!(events(), 1);
        // 다시 눌러도 이벤트는 더 없다
        assert!(app.open_target(id).is_err());
        assert_eq!(events(), 1);
        // 폴더만 있다: Reveal::Folder도 missing true(이미 true라 이벤트 없음)
        assert_eq!(
            app.reveal_target(id).unwrap(),
            Reveal::Folder(folder.clone())
        );
        assert!(missing(&app));
        assert_eq!(events(), 1);
        // 파일을 되돌렸다: Reveal::Item → false(이벤트 1회)
        std::fs::write(&file, b"x").unwrap();
        assert_eq!(app.reveal_target(id).unwrap(), Reveal::Item(file.clone()));
        assert!(!missing(&app));
        assert_eq!(events(), 2);
        // 폴더까지 없다: Reveal도 fileMissing이고 missing true(행에 [처음부터 다시 받기] 길이 남는다, 화면 시험 몫)
        std::fs::remove_dir_all(&folder).unwrap();
        assert_eq!(
            app.reveal_target(id).unwrap_err().code,
            ErrorCode::FileMissing
        );
        assert!(missing(&app));
        assert_eq!(events(), 3);
        app.manager.flush();
        let saved = std::fs::read_to_string(t.path().join("data").join("jobs.json")).unwrap();
        assert!(!saved.contains("missing"), "missing은 저장하지 않는다");
    }
    // 재시작: 연 뒤의 확인이 파일이 없으면 true, 되돌리면 false로 적는다
    {
        let app = open(t.path(), &server);
        app.wait_opening_check();
        assert!(missing(&app));
    }
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(&file, b"x").unwrap();
    let app = open(t.path(), &server);
    app.wait_opening_check();
    assert!(!missing(&app));
}

/// 지울 것으로 표시하고 앱을 끄면 다시 켰을 때 없다. 표시를 풀면 남는다. 그 파일을 만든 작업도 같다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn held_records_are_removed_when_the_app_exits() {
    let server = MockServer::start().await;
    for undo in [false, true] {
        let t = TempDir::new().unwrap();
        let file = t.path().join("완료.mp4");
        std::fs::write(&file, b"x").unwrap();
        let app = open_with_completed(t.path(), &server, &file);
        let id = app.list_library().unwrap()[0].id;
        app.library_remove(id, LibraryRemoveStage::Hold)
            .await
            .unwrap();
        if undo {
            app.library_remove(id, LibraryRemoveStage::Undo)
                .await
                .unwrap();
        }
        app.settle_library(std::time::Duration::from_secs(20));
        app.manager.flush();
        // 다시 연다. 앞 앱의 남은 쓰기는 없다
        let again = open(t.path(), &server);
        assert_eq!(again.list_library().unwrap().len(), usize::from(undo));
        assert_eq!(again.manager.list().len(), usize::from(undo));
        assert!(file.is_file());
    }
}

/// 지운 기록의 파일은 폴더에서 다시 찾으면 더해진다. 폴더에서 찾은 기록은 작업이 없어 지운 뒤 되살아나지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_removed_record_comes_back_only_by_scanning_again() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let folder = t.path().join("영상");
    std::fs::create_dir(&folder).unwrap();
    std::fs::write(folder.join("a.mp4"), tagged_mp4()).unwrap();
    let app = open(t.path(), &server);
    let scan = || {
        let ticket = app.files.begin_scan().unwrap();
        app.files.scan(&ticket, &folder).unwrap().linked
    };
    for _ in 0..2 {
        assert_eq!(scan(), 1);
        assert_eq!(scan(), 0);
        let id = app.list_library().unwrap()[0].id;
        for stage in [LibraryRemoveStage::Hold, LibraryRemoveStage::Commit] {
            app.library_remove(id, stage).await.unwrap();
        }
        assert!(app.list_library().unwrap().is_empty());
        assert!(folder.join("a.mp4").is_file());
    }
    app.manager.library().unwrap().flush();
    let again = open(t.path(), &server);
    assert!(again.list_library().unwrap().is_empty());
}

/// 영상 주소 태그만 있는 가장 작은 mp4.
fn tagged_mp4() -> Vec<u8> {
    let bx = |kind: &[u8; 4], body: &[u8]| {
        [&(body.len() as u32 + 8).to_be_bytes()[..], kind, body].concat()
    };
    let data = [
        &[0, 0, 0, 1, 0, 0, 0, 0],
        &b"https://chzzk.naver.com/video/1"[..],
    ]
    .concat();
    let ilst = bx(b"ilst", &bx(b"\xa9cmt", &bx(b"data", &data)));
    let meta = bx(b"meta", &[&[0; 4], &ilst[..]].concat());
    let moov = bx(b"moov", &bx(b"udta", &meta));
    [bx(b"ftyp", b"isom0000"), moov].concat()
}

/// 영상 1의 그림을 남겨 둔 것처럼 만들고 그 폴더를 준다. 이름은 경로의 해시다.
fn keep_thumbnail(root: &Path) -> std::path::PathBuf {
    let kept = root.join("data").join(chzzk_shell::thumbs::KEPT_DIR);
    std::fs::create_dir_all(&kept).unwrap();
    let name: String =
        sha2::Digest::finalize(<sha2::Sha256 as sha2::Digest>::new_with_prefix("/v/1"))
            .iter()
            .take(16)
            .map(|b| format!("{b:02x}"))
            .collect();
    std::fs::write(kept.join(format!("{name}.img")), b"x").unwrap();
    kept
}

/// 남겨 둔 그림이 있는 기록만 그림 주소를 준다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn library_list_carries_the_saved_thumbnail() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let app = open_with_completed(t.path(), &server, &t.path().join("완료.mp4"));
    assert_eq!(app.list_library().unwrap()[0].thumb, None);
    keep_thumbnail(t.path());
    assert_eq!(
        app.list_library().unwrap()[0].thumb.as_deref(),
        Some("thumb://localhost/v/1")
    );
}

/// 기록 파일을 고칠 수 없으면 지우기·잇기·찾기를 거부하고 작업 목록도 건드리지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn read_only_library_refuses_every_change() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    let file = t.path().join("완료.mp4");
    std::fs::write(&file, b"x").unwrap();
    let data = t.path().join("data");
    std::fs::create_dir_all(&data).unwrap();
    std::fs::write(data.join("library.json"), r#"{"v":3,"records":[]}"#).unwrap();
    let app = open_with_completed(t.path(), &server, &file);
    let id = app.list_library().unwrap()[0].id;
    for stage in [LibraryRemoveStage::Hold, LibraryRemoveStage::Commit] {
        let e = app.library_remove(id, stage).await.unwrap_err();
        assert_eq!(e.code, ErrorCode::Settings, "{stage:?}");
    }
    let settings = |e: chzzk_shell::AppError| assert_eq!(e.code, ErrorCode::Settings);
    settings(app.files.begin_relink(id).unwrap_err());
    settings(app.files.relink(id, &file).unwrap_err());
    settings(app.files.begin_scan().unwrap_err());
    assert_eq!(app.list_library().unwrap().len(), 1);
    assert_eq!(app.manager.list().len(), 1);
}

/// 앱 셸이 1초마다 부르는 틱 command와 `set_local_offset`(f7 DC-F7.3·F7.10)이 설정·매니저에 닿는다: 현지 오프셋을
/// 받기 전에는 시간대가 꺼진 취급이라 저장값, 받은 뒤에는 시간대 값이 매니저 합계 상한이 된다. 범위 밖 오프셋은
/// `invalidInput`. 예약 틱은 풀 것이 없으면 빈 목록, 없는 작업의 [지금 받기]는 `jobNotFound`다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn tick_commands_reach_settings_and_manager() {
    let t = TempDir::new().unwrap();
    let server = MockServer::start().await;
    std::fs::create_dir_all(t.path().join("config")).unwrap();
    // 하루 거의 전부(0:00~23:59)를 덮는 시간대: 끝 1분만 밖이다
    std::fs::write(
        t.path().join("config").join("settings.json"),
        r#"{"totalRateLimit":5000000,"rateWindow":{"enabled":true,"start":0,"end":1439,"totalRateLimit":2000000}}"#,
    )
    .unwrap();
    let app = open(t.path(), &server);
    assert_eq!(
        app.apply_rate_limits(),
        Some(5_000_000),
        "오프셋 전: 저장값"
    );
    assert_eq!(app.manager.rate_limits().0, Some(5_000_000));

    // 지금 UTC 분이 시간대 밖(23:59)에 걸리지 않을 오프셋을 고른다
    let utc_minute = (chzzk_shell::jobs::now_secs() / 60) % 1440;
    let offset = if utc_minute >= 1430 { 60 } else { 0 };
    app.set_local_offset(offset).unwrap();
    assert_eq!(app.manager.rate_limits().0, Some(2_000_000), "시간대 안");
    assert_eq!(app.apply_rate_limits(), Some(2_000_000));

    assert_eq!(
        app.set_local_offset(15 * 60).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    assert_eq!(
        app.apply_rate_limits(),
        Some(2_000_000),
        "받아 둔 값 그대로"
    );

    assert!(app.tick_schedules().is_empty());
    assert_eq!(
        app.start_scheduled_now(JobId(999)).unwrap_err().code,
        ErrorCode::JobNotFound
    );
}

/// [치지직에서 보기]는 영상과 클립의 공개 주소만 연다. 웹뷰가 보낸 클립 번호로 다른 주소를 만들 수 없다.
#[test]
fn content_pages_are_public_addresses_only() {
    use chzzk_shell::app::content_page_url;
    let clip = |id: &str| ContentRef::Clip { clip_id: id.into() };
    let video = ContentRef::Video { video_no: 9000001 };
    assert_eq!(
        content_page_url(&video).unwrap(),
        "https://chzzk.naver.com/video/9000001"
    );
    assert_eq!(
        content_page_url(&clip("Ab_c-9")).unwrap(),
        "https://chzzk.naver.com/clips/Ab_c-9"
    );
    let live = ContentRef::Live {
        channel_id: "000000000000000000000000000000e5".into(),
    };
    for bad in [
        live,
        clip("../video/1"),
        clip("a?next=//example.invalid"),
        clip("a#b"),
        clip(""),
    ] {
        let e = content_page_url(&bad).unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidInput, "{bad:?}");
    }
}
