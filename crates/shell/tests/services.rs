//! 설정 서비스(app.md §3 쿠키 토글, §7.2, §15-9): 경로 폴백, 패치, 클라이언트 교체, 첫 실행 가져오기 후보,
//! 동시 작업 수 반영, 작업 추가 뒤 마지막 화질 저장, 처음 안내의 첫 값.

mod common;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use chzzk_core::settings::MIN_RATE_LIMIT_BPS;
use chzzk_core::{ClientConfig, ContentRef, PlaybackKind, TextScale, Theme};
use chzzk_shell::dto::{
    GuideAnswer, GuideState, Nullable, RateWindowDto, RateWindowPatch, SettingsPatch,
};
use chzzk_shell::services::{
    AppPaths, DEFAULT_FOLDER_NAME, LEGACY_FOLDER_NAME, SettingsService, default_download_folder,
    enqueue,
};
use chzzk_shell::{ErrorCode, ErrorPayload, OwnershipGate};
use common::fake::Script;
use common::harness::{Harness, live_request, request, settle, until};
use tempfile::TempDir;
use tokio::sync::Notify;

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

fn open(root: &Path) -> SettingsService {
    SettingsService::open(&paths(root), ClientConfig::default(), None).unwrap()
}

fn open_with_legacy(root: &Path, legacy: &Path) -> SettingsService {
    SettingsService::open(&paths(root), ClientConfig::default(), Some(legacy)).unwrap()
}

fn has_cookies(s: &SettingsService) -> bool {
    s.client().config().cookies.is_some()
}

fn patch() -> SettingsPatch {
    SettingsPatch::default()
}

// ---------------------------------------------------------------------------
// 경로
// ---------------------------------------------------------------------------

#[test]
fn default_folder_fallbacks() {
    let t = TempDir::new().unwrap();
    let video = t.path().join("Movies");
    let down = t.path().join("Downloads");
    let data = t.path().join("data");
    std::fs::create_dir_all(&video).unwrap();
    std::fs::create_dir_all(&down).unwrap();
    let missing = t.path().join("없음");

    let home = t.path().join("home");
    std::fs::create_dir_all(&home).unwrap();

    type Case<'a> = (
        Option<&'a Path>,
        Option<&'a Path>,
        Option<&'a Path>,
        PathBuf,
    );
    let cases: Vec<Case> = vec![
        (
            Some(&video),
            Some(&down),
            Some(&home),
            video.join(DEFAULT_FOLDER_NAME),
        ),
        (
            None,
            Some(&down),
            Some(&home),
            down.join(DEFAULT_FOLDER_NAME),
        ),
        (
            Some(&missing),
            Some(&down),
            None,
            down.join(DEFAULT_FOLDER_NAME),
        ),
        (
            Some(Path::new("Movies")),
            Some(&down),
            None,
            down.join(DEFAULT_FOLDER_NAME),
        ),
        // 비디오·다운로드 폴더가 없으면 홈/<기본 폴더 이름>(platform §16.1, X8)
        (None, None, Some(&home), home.join(DEFAULT_FOLDER_NAME)),
        (
            Some(&missing),
            Some(&missing),
            Some(&home),
            home.join(DEFAULT_FOLDER_NAME),
        ),
        // 없거나 쓸 수 없는 홈은 건너뛴다. 홈도 없을 때만 옛 `{data}/downloads`
        (Some(&missing), None, Some(&missing), data.join("downloads")),
        (Some(&missing), None, None, data.join("downloads")),
        (None, None, None, data.join("downloads")),
    ];
    for (i, (v, d, h, want)) in cases.into_iter().enumerate() {
        assert_eq!(default_download_folder(v, d, h, &data), want, "행 {i}");
    }

    let p = AppPaths::new(
        t.path().join("c"),
        data.clone(),
        t.path().join("l"),
        Some(video.clone()),
        None,
        None,
    );
    assert_eq!(p.default_download, video.join(DEFAULT_FOLDER_NAME));
}

/// 새 기본 폴더 이름에는 상표 단어도 한글도 없다(제품명 변경, 사용자 결정).
#[test]
fn default_folder_name_is_plain_ascii() {
    assert_eq!(DEFAULT_FOLDER_NAME, "VOD Clip Downloader");
    assert!(DEFAULT_FOLDER_NAME.is_ascii());
}

/// 옛 기본 폴더(`치지직`)가 고른 상위 폴더에 이미 있으면 그대로 쓴다: 설정에 저장되지 않는 값이라
/// 이름만 바꾸면 기존 사용자의 새 다운로드가 다른 폴더로 갈라진다.
#[test]
fn default_folder_keeps_existing_legacy_folder() {
    let t = TempDir::new().unwrap();
    let data = t.path().join("data");
    let video = t.path().join("Videos");
    let down = t.path().join("Downloads");
    std::fs::create_dir_all(&video).unwrap();
    std::fs::create_dir_all(down.join(LEGACY_FOLDER_NAME)).unwrap();
    std::fs::create_dir_all(&data).unwrap();

    // 고른 상위(비디오)에 옛 폴더가 없으면 다운로드에 있어도 새 이름이다(옛 규칙도 비디오를 골랐다)
    assert_eq!(
        default_download_folder(Some(&video), Some(&down), None, &data),
        video.join(DEFAULT_FOLDER_NAME)
    );
    // 고른 상위(다운로드)에 옛 폴더가 있으면 그것을 쓴다
    assert_eq!(
        default_download_folder(None, Some(&down), None, &data),
        down.join(LEGACY_FOLDER_NAME)
    );
    // 옛 이름이 폴더가 아니라 파일이면 쓰지 않는다
    let other = t.path().join("Other");
    std::fs::create_dir_all(&other).unwrap();
    std::fs::write(other.join(LEGACY_FOLDER_NAME), b"x").unwrap();
    assert_eq!(
        default_download_folder(None, Some(&other), None, &data),
        other.join(DEFAULT_FOLDER_NAME)
    );
}

/// UTF-8이 아닌 OS 폴더는 고르지 않는다(작업 목록에 저장할 수 없다).
#[cfg(unix)]
#[test]
fn default_folder_skips_non_utf8() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    let t = TempDir::new().unwrap();
    let bad = t.path().join(OsStr::from_bytes(b"vid\xff"));
    if std::fs::create_dir_all(&bad).is_err() {
        return; // UTF-8 이름만 받는 파일 시스템(APFS 등)
    }
    let down = t.path().join("Downloads");
    std::fs::create_dir_all(&down).unwrap();
    assert_eq!(
        default_download_folder(Some(&bad), Some(&down), None, t.path()),
        down.join(DEFAULT_FOLDER_NAME)
    );
}

// ---------------------------------------------------------------------------
// 패치
// ---------------------------------------------------------------------------

#[test]
fn defaults_and_patch_rules() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let d = svc.get();
    assert_eq!(d.download_folder, None);
    assert_eq!(
        d.effective_download_folder,
        t.path().join("data").join("downloads").to_string_lossy()
    );
    assert!(!d.use_naver_cookies && !d.naver_cookies_saved);
    assert_eq!((d.segment_concurrency, d.max_parallel_downloads), (4, 2));
    assert!(!d.auto_resume_interrupted);

    let folder = t.path().join("영상");
    let d = svc
        .update(SettingsPatch {
            download_folder: Nullable::Set(format!("  {}  ", folder.display())),
            segment_concurrency: Some(0),
            max_parallel_downloads: Some(9),
            auto_resume_interrupted: Some(true),
            ..patch()
        })
        .unwrap();
    assert_eq!(
        d.download_folder.as_deref(),
        Some(&*folder.to_string_lossy())
    );
    assert_eq!(d.effective_download_folder, folder.to_string_lossy());
    assert_eq!(d.segment_concurrency, 1);
    assert_eq!(d.max_parallel_downloads, 3);
    assert!(d.auto_resume_interrupted);
    assert_eq!(svc.job_defaults().download_folder, folder);

    let d = svc
        .update(SettingsPatch {
            segment_concurrency: Some(200),
            max_parallel_downloads: Some(0),
            ..patch()
        })
        .unwrap();
    assert_eq!((d.segment_concurrency, d.max_parallel_downloads), (8, 1));
    assert_eq!(svc.job_defaults().segment_concurrency, 8);

    // 키 없음은 그대로, `null`은 기본 폴더로
    assert_eq!(
        svc.update(patch()).unwrap().download_folder.as_deref(),
        Some(&*folder.to_string_lossy())
    );
    let d = svc
        .update(SettingsPatch {
            download_folder: Nullable::Clear,
            ..patch()
        })
        .unwrap();
    assert_eq!(d.download_folder, None);

    for bad in [
        "",
        "   ",
        "relative/dir",
        "/tmp/videos/../videos",
        "/tmp/videos/./x",
        "/tmp/videos/..",
    ] {
        let e = svc
            .update(SettingsPatch {
                download_folder: Nullable::Set(bad.into()),
                max_parallel_downloads: Some(3),
                ..patch()
            })
            .unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidInput, "{bad:?}");
    }
    assert_eq!(
        svc.get().max_parallel_downloads,
        1,
        "거부된 패치는 아무것도 바꾸지 않는다"
    );

    // 다시 열어도 남는다
    drop(svc);
    let d = open(t.path()).get();
    assert_eq!((d.segment_concurrency, d.max_parallel_downloads), (8, 1));
    assert!(d.auto_resume_interrupted);
}

/// 글자 크기·모양: 저장하고 DTO에 싣고 다시 열어도 남는다. 키 없음은 그대로, 거부된 패치는 바꾸지 않는다.
#[test]
fn appearance_patch_persists_and_reaches_dto() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let d = svc.get();
    assert_eq!((d.text_scale, d.theme), (TextScale::Default, Theme::System));
    assert_eq!(svc.appearance(), (TextScale::Default, Theme::System));

    let d = svc
        .update(SettingsPatch {
            text_scale: Some(TextScale::XLarge),
            ..patch()
        })
        .unwrap();
    assert_eq!((d.text_scale, d.theme), (TextScale::XLarge, Theme::System));

    // theme만 바꿔도 글자 크기는 그대로(OS와 무관하게 저장한다)
    let d = svc
        .update(SettingsPatch {
            theme: Some(Theme::Dark),
            ..patch()
        })
        .unwrap();
    assert_eq!((d.text_scale, d.theme), (TextScale::XLarge, Theme::Dark));
    assert_eq!(svc.appearance(), (TextScale::XLarge, Theme::Dark));

    // 키 없는 패치는 바꾸지 않는다
    let d = svc.update(patch()).unwrap();
    assert_eq!((d.text_scale, d.theme), (TextScale::XLarge, Theme::Dark));

    // 다른 항목이 거부되면 같은 패치의 글자 크기도 적용되지 않는다
    let e = svc
        .update(SettingsPatch {
            text_scale: Some(TextScale::Large),
            download_folder: Nullable::Set("relative".into()),
            ..patch()
        })
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
    assert_eq!(svc.get().text_scale, TextScale::XLarge);

    // 다시 열어도 남는다
    drop(svc);
    let d = open(t.path()).get();
    assert_eq!((d.text_scale, d.theme), (TextScale::XLarge, Theme::Dark));
}

#[test]
fn appearance_patch_json_from_frontend() {
    let p: SettingsPatch =
        serde_json::from_str(r#"{"textScale":"x-large","theme":"light"}"#).unwrap();
    assert_eq!(p.text_scale, Some(TextScale::XLarge));
    assert_eq!(p.theme, Some(Theme::Light));
    let p: SettingsPatch = serde_json::from_str(r#"{"textScale":"large"}"#).unwrap();
    assert_eq!((p.text_scale, p.theme), (Some(TextScale::Large), None));
}

#[test]
fn patch_json_from_frontend() {
    let p: SettingsPatch =
        serde_json::from_str(r#"{"downloadFolder":null,"maxParallelDownloads":3}"#).unwrap();
    assert_eq!(p.download_folder, Nullable::Clear);
    assert_eq!(p.max_parallel_downloads, Some(3));
    let p: SettingsPatch = serde_json::from_str("{}").unwrap();
    assert_eq!(p, SettingsPatch::default());
}

// ---------------------------------------------------------------------------
// 쿠키와 클라이언트 교체
// ---------------------------------------------------------------------------

#[test]
fn cookie_toggle_swaps_client() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let first = svc.client();
    assert!(!has_cookies(&svc));

    // 저장된 값 없이 켤 수 없다
    let e = svc
        .update(SettingsPatch {
            use_naver_cookies: Some(true),
            ..patch()
        })
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
    assert!(!svc.get().use_naver_cookies);

    // 빈 값은 거부
    for (a, s) in [("", "x"), ("x", "  "), (" ", " ")] {
        assert_eq!(
            svc.set_naver_cookies(a, s).unwrap_err().code,
            ErrorCode::InvalidInput
        );
    }
    assert!(!svc.get().naver_cookies_saved);

    // 처음 저장하면 사용도 켜지고 새 클라이언트. 이미 받은 클라이언트(실행 중 작업)는 그대로
    let d = svc.set_naver_cookies(" aut ", " ses ").unwrap();
    assert!(d.naver_cookies_saved && d.use_naver_cookies);
    let on = svc.client();
    assert!(!Arc::ptr_eq(&first, &on));
    let c = on.config().cookies.as_ref().unwrap();
    assert_eq!(
        (c.nid_aut.expose().as_str(), c.nid_ses.expose().as_str()),
        ("aut", "ses")
    );
    assert!(first.config().cookies.is_none());

    // 끈 뒤 다시 켜면 새 클라이언트
    let d = svc
        .update(SettingsPatch {
            use_naver_cookies: Some(false),
            ..patch()
        })
        .unwrap();
    assert!(!d.use_naver_cookies);
    assert!(!has_cookies(&svc));
    let d = svc
        .update(SettingsPatch {
            use_naver_cookies: Some(true),
            ..patch()
        })
        .unwrap();
    assert!(d.use_naver_cookies);
    let on = svc.client();
    assert!(on.config().cookies.is_some());

    // 같은 값으로 다시 켜면 바꾸지 않는다
    svc.update(SettingsPatch {
        use_naver_cookies: Some(true),
        ..patch()
    })
    .unwrap();
    assert!(Arc::ptr_eq(&on, &svc.client()));

    // 켜진 채 새 쿠키를 저장하면 바로 바꾼다
    svc.set_naver_cookies("aut2", "ses2").unwrap();
    let c = svc.client().config().cookies.clone().unwrap();
    assert_eq!(c.nid_aut.expose(), "aut2");

    // client_fn은 부르는 시점의 클라이언트를 준다
    let f = svc.client_fn();
    let before = f();
    svc.update(SettingsPatch {
        use_naver_cookies: Some(false),
        ..patch()
    })
    .unwrap();
    assert!(before.config().cookies.is_some());
    assert!(f().config().cookies.is_none());

    // 다시 열면 설정대로 만든다
    svc.update(SettingsPatch {
        use_naver_cookies: Some(true),
        ..patch()
    })
    .unwrap();
    drop(svc);
    let svc = open(t.path());
    assert!(has_cookies(&svc));

    // 지우면 사용도 꺼지고 쿠키 없는 클라이언트
    let d = svc.clear_naver_cookies().unwrap();
    assert!(!d.use_naver_cookies && !d.naver_cookies_saved);
    assert!(!has_cookies(&svc));
    assert!(!t.path().join("config/credentials.json").exists());
}

/// 저장된 값이 없던 상태에서 처음 저장하면 사용도 켜고, 설정 파일에도 남는다(app.md 구현 중 변경 130).
#[test]
fn first_cookie_save_turns_on_use() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let d = svc.set_naver_cookies(" aut ", " ses ").unwrap();
    assert!(d.naver_cookies_saved && d.use_naver_cookies);
    assert!(has_cookies(&svc));
    let c = svc.client().config().cookies.clone().unwrap();
    assert_eq!(
        (c.nid_aut.expose().as_str(), c.nid_ses.expose().as_str()),
        ("aut", "ses")
    );
    drop(svc);
    let svc = open(t.path());
    assert!(has_cookies(&svc), "켜짐이 설정 파일에 저장돼야 한다");
}

/// 일부러 끈 사용자는 다시 저장해도 켜지 않는다.
#[test]
fn resave_keeps_user_off() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    svc.set_naver_cookies("aut", "ses").unwrap();
    svc.update(SettingsPatch {
        use_naver_cookies: Some(false),
        ..patch()
    })
    .unwrap();
    let d = svc.set_naver_cookies("a2", "s2").unwrap();
    assert!(!d.use_naver_cookies && d.naver_cookies_saved);
    assert!(!has_cookies(&svc));
}

/// 값을 지운 뒤 저장하면 다시 "처음 저장"이다.
#[test]
fn save_after_clear_is_first_again() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    svc.set_naver_cookies("aut", "ses").unwrap();
    svc.clear_naver_cookies().unwrap();
    let d = svc.set_naver_cookies("aut", "ses").unwrap();
    assert!(d.use_naver_cookies && d.naver_cookies_saved);
    assert!(has_cookies(&svc));
}

/// 깨진 credentials.json은 저장된 값이 없는 것으로 본다.
#[test]
fn corrupt_credentials_count_as_first_save() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    std::fs::create_dir_all(t.path().join("config")).unwrap();
    std::fs::write(t.path().join("config/credentials.json"), b"{not json").unwrap();
    let d = svc.set_naver_cookies("aut", "ses").unwrap();
    assert!(d.use_naver_cookies && d.naver_cookies_saved);
    assert!(has_cookies(&svc));
}

/// 처음 저장인데 설정 저장이 실패하면 쿠키는 저장된 채 꺼져 있고, 설정 오류를 올려 B2 배너가 알리게 한다.
#[test]
fn first_save_settings_failure_keeps_saved_off() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let settings = t.path().join("config/settings.json");
    let _ = std::fs::remove_file(&settings);
    std::fs::create_dir_all(settings.join("x")).unwrap();

    let e = svc.set_naver_cookies("a", "b").unwrap_err();
    assert_eq!(e.code, ErrorCode::Settings);
    let d = svc.get();
    assert!(d.naver_cookies_saved && !d.use_naver_cookies);
    assert!(!has_cookies(&svc));
    assert!(t.path().join("config/credentials.json").exists());
}

// ---------------------------------------------------------------------------
// 설정 파일 쓰기 실패 = `settings` 코드(UI 개편 DC-87 87-1, app.md 구현 중 변경 202)
// ---------------------------------------------------------------------------

fn settings_path_of(e: &chzzk_shell::AppError) -> Option<String> {
    match &e.payload {
        Some(ErrorPayload::Path { path }) => Some(path.clone()),
        _ => None,
    }
}

/// T87.1: 설정 파일 자리에 같은 이름의 폴더가 있어 쓰지 못하면 `update_settings`는 `settings` 코드이고 경로는 설정 파일이다.
/// 메모리 값도 그대로다(다음 읽기가 저장된 값을 돌려준다).
#[test]
fn settings_write_failure_is_settings_code_with_file_path() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let settings = t.path().join("config").join("settings.json");
    let _ = std::fs::remove_file(&settings);
    std::fs::create_dir_all(settings.join("x")).unwrap();

    let e = svc
        .update(SettingsPatch {
            keep_awake: Some(false),
            ..patch()
        })
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::Settings);
    assert_eq!(
        settings_path_of(&e).as_deref(),
        Some(&*settings.to_string_lossy())
    );
    // 기본값(켜짐) 그대로다
    assert!(svc.get().keep_awake);
}

/// T87.2: 새 seam(`AppError::settings_write`)에 쓰기 실패 넷을 넣으면 모두 `settings`·설정 파일 경로이고,
/// 그 밖의 코어 오류(직렬화 = 이미 `settings`, 연결 오류)는 원래 코드·경로 그대로다.
#[test]
fn settings_write_seam_maps_storage_errors_only() {
    let file = Path::new("/설정/settings.json");
    let other = PathBuf::from("/설정/.tmp");
    let writes = [
        chzzk_core::Error::DiskFull {
            path: other.clone(),
        },
        chzzk_core::Error::FileTooLarge {
            path: other.clone(),
        },
        chzzk_core::Error::FileLocked {
            path: other.clone(),
        },
        chzzk_core::Error::Io {
            op: "write",
            path: other.clone(),
            source: std::io::Error::other("합성"),
        },
    ];
    for w in &writes {
        let e = chzzk_shell::AppError::settings_write(w, file);
        assert_eq!(e.code, ErrorCode::Settings, "{w:?}");
        assert_eq!(
            settings_path_of(&e).as_deref(),
            Some(&*file.to_string_lossy())
        );
    }
    let ser = chzzk_core::Error::Settings("직렬화".into());
    let e = chzzk_shell::AppError::settings_write(&ser, file);
    assert_eq!(e.code, ErrorCode::Settings);
    assert_eq!(settings_path_of(&e), None);
    let partial = chzzk_core::Error::PartialRecording { path: other };
    let e = chzzk_shell::AppError::settings_write(&partial, file);
    assert_eq!(e.code, ErrorCode::PartialRecording);
}

/// T87.3: 입력 검증 실패(상대 경로 저장 폴더)는 `invalidInput` 그대로다.
#[test]
fn relative_download_folder_stays_invalid_input() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let e = svc
        .update(SettingsPatch {
            download_folder: Nullable::Set("상대/폴더".into()),
            ..patch()
        })
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
}

/// 처음 안내의 답은 받기만 하고 되돌리지 않는다.
#[test]
fn guide_patch_is_one_way() {
    let t = TempDir::new().unwrap();
    let s = SettingsService::open(&paths(t.path()), ClientConfig::default(), None).unwrap();
    let dto = s
        .update(SettingsPatch {
            guide: Some(GuideAnswer::Done),
            guide_tip_seen: Some(true),
            ..Default::default()
        })
        .unwrap();
    assert_eq!((dto.guide, dto.guide_tip_seen), (GuideState::Done, true));
    let e = s
        .update(SettingsPatch {
            guide_tip_seen: Some(false),
            ..Default::default()
        })
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
}

fn write_settings(root: &Path, json: &str) {
    std::fs::create_dir_all(root.join("config")).unwrap();
    std::fs::write(root.join("config/settings.json"), json).unwrap();
}

fn saved_settings(root: &Path) -> serde_json::Value {
    serde_json::from_slice(&std::fs::read(root.join("config/settings.json")).unwrap()).unwrap()
}

/// 파일에 본 영상이 남아 있지 않다.
fn assert_no_recent(root: &Path) {
    let v = saved_settings(root);
    assert_eq!(
        (&v["recentVods"], &v["lastUrl"]),
        (&serde_json::json!([]), &serde_json::Value::Null)
    );
}

/// 처음 설치: 설정 파일이 없던 실행. 바로 저장하므로 답하지 않고 다시 열어도 '업데이트'로 바뀌지 않는다.
/// 예전 설정 후보가 있어도 같고, 후보 알림도 그대로 다시 보인다.
#[test]
fn guide_starts_as_installed_without_settings_file() {
    for with_legacy in [false, true] {
        let t = TempDir::new().unwrap();
        let old = with_legacy.then(|| legacy_dir(&t));
        let open = || {
            SettingsService::open(&paths(t.path()), ClientConfig::default(), old.as_deref())
                .unwrap()
        };
        for run in 0..2 {
            let svc = open();
            let d = svc.get();
            assert_eq!((d.guide, d.guide_tip_seen), (GuideState::Installed, false));
            assert_eq!(saved_settings(t.path())["guide"], "installed", "{run}");
            assert_eq!(svc.legacy_candidate().is_some(), with_legacy, "{run}");
        }
    }
}

/// 업데이트: 안내 값이 없는 설정 파일. 최근 영상과 마지막 주소만 비우고 나머지는 그대로다.
#[test]
fn guide_starts_as_updated_for_existing_settings() {
    let t = TempDir::new().unwrap();
    write_settings(
        t.path(),
        r#"{"schemaVersion":2,"segmentConcurrency":7,"lastQualityLabel":"720p","lastUrl":"https://chzzk.naver.com/video/1","recentVods":[{"url":"https://chzzk.naver.com/video/1","title":"합성 영상"}]}"#,
    );
    for _ in 0..2 {
        let svc = open(t.path());
        let d = svc.get();
        assert_eq!((d.guide, d.guide_tip_seen), (GuideState::Updated, false));
        assert_eq!(d.segment_concurrency, 7);
        assert_eq!(d.last_quality_label.as_deref(), Some("720p"));
        assert_no_recent(t.path());
        assert_eq!(saved_settings(t.path())["guide"], "updated");
    }
}

/// 설정을 한 번도 바꾸지 않고 앞 버전을 쓴 사람: 설정 파일은 없지만 로그인이나 작업 기록, 옮겨 온 표식이 있다.
#[test]
fn guide_starts_as_updated_when_used_before_without_settings() {
    let moved =
        r#"{"version":1,"state":"done","files":[{"name":"jobs.json","len":2,"sha256":"00"}]}"#;
    let fresh = r#"{"version":1,"state":"done","files":[]}"#;
    for (file, body, want) in [
        ("config/session.json", "{}", GuideState::Updated),
        ("data/jobs.json", "[]", GuideState::Updated),
        ("data/data-dir.json", moved, GuideState::Updated),
        ("data/data-dir.json", fresh, GuideState::Installed),
    ] {
        let t = TempDir::new().unwrap();
        let p = t.path().join(file);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, body).unwrap();
        assert_eq!(open(t.path()).get().guide, want, "{file} {body}");
    }
}

/// 0.25.0이 '처음 설치'로 잘못 적은 값은 옮겨 온 표식이 있을 때 한 번 바로잡고, 알린 뒤에는 되돌아가지 않는다.
#[test]
fn guide_repairs_installed_once_then_keeps_notice() {
    let t = TempDir::new().unwrap();
    write_settings(t.path(), r#"{"schemaVersion":2,"guide":"installed"}"#);
    assert_eq!(open(t.path()).get().guide, GuideState::Installed);
    std::fs::create_dir_all(t.path().join("data")).unwrap();
    std::fs::write(
        t.path().join("data/data-dir.json"),
        r#"{"version":1,"state":"done","files":[{"name":"jobs.json","len":2,"sha256":"00"}]}"#,
    )
    .unwrap();
    let noticed = || SettingsPatch {
        guide: Some(GuideAnswer::Noticed),
        ..patch()
    };
    let svc = open(t.path());
    assert_eq!(svc.get().guide, GuideState::Updated);
    assert_eq!(svc.update(noticed()).unwrap().guide, GuideState::Noticed);
    drop(svc);
    let svc = open(t.path());
    assert_eq!(svc.get().guide, GuideState::Noticed);
    svc.update(SettingsPatch {
        guide: Some(GuideAnswer::Done),
        ..patch()
    })
    .unwrap();
    // 답한 뒤에는 되돌리지 않는다
    assert_eq!(svc.update(noticed()).unwrap().guide, GuideState::Done);
}

/// 답과 말풍선은 따로 저장되고, 다시 열어도 남는다.
#[test]
fn guide_answers_survive_reopen() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let d = svc
        .update(SettingsPatch {
            guide: Some(GuideAnswer::Done),
            ..patch()
        })
        .unwrap();
    assert_eq!((d.guide, d.guide_tip_seen), (GuideState::Done, false));
    drop(svc);
    let svc = open(t.path());
    assert_eq!(svc.get().guide, GuideState::Done);
    svc.update(SettingsPatch {
        guide_tip_seen: Some(true),
        ..patch()
    })
    .unwrap();
    drop(svc);
    let d = open(t.path()).get();
    assert_eq!((d.guide, d.guide_tip_seen), (GuideState::Done, true));
}

/// 깨진 설정 파일은 옆으로 옮기고 새로 시작하지만 안내는 띄우지 않는다. 모르는 값도 답한 것으로 읽는다.
#[test]
fn guide_is_done_for_broken_or_unknown() {
    let t = TempDir::new().unwrap();
    write_settings(t.path(), "{broken");
    for _ in 0..2 {
        assert_eq!(open(t.path()).get().guide, GuideState::Done);
        assert_eq!(saved_settings(t.path())["guide"], "done");
    }

    let t = TempDir::new().unwrap();
    write_settings(
        t.path(),
        r#"{"schemaVersion":2,"guide":"later","segmentConcurrency":7}"#,
    );
    let d = open(t.path()).get();
    assert_eq!((d.guide, d.segment_concurrency), (GuideState::Done, 7));
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
}

/// 첫 값을 저장하지 못해도 앱은 열리고 이번 실행에는 그 값이 보인다. 뒤에 저장할 수 있게 되면 함께 적는다.
#[test]
fn guide_first_value_survives_write_failure() {
    let t = TempDir::new().unwrap();
    // 설정 폴더가 놓일 곳을 막는다. 설정 파일이 없는 것이므로 처음 설치다. Unix에서 폴더 자리에 파일을 두면
    // '없음'이 아니라 읽기 오류라 쓰기 권한을 뺀다
    let blocked = t.path().join("blocked");
    #[cfg(unix)]
    {
        std::fs::create_dir(&blocked).unwrap();
        set_mode(&blocked, 0o555);
    }
    #[cfg(not(unix))]
    std::fs::write(&blocked, b"x").unwrap();
    let svc = open(&blocked);
    assert_eq!(svc.get().guide, GuideState::Installed);
    let e = svc.record_enqueued("720p").unwrap_err();
    assert!(!e.message.is_empty());
    assert_eq!(svc.get().guide, GuideState::Installed);

    #[cfg(unix)]
    set_mode(&blocked, 0o755);
    #[cfg(not(unix))]
    std::fs::remove_file(&blocked).unwrap();
    svc.record_enqueued("720p").unwrap();
    let v = saved_settings(&blocked);
    assert_eq!(
        (&v["guide"], &v["lastQualityLabel"]),
        (&"installed".into(), &"720p".into())
    );
}

/// T87.4: `useNaverCookies: true`가 자격 증명을 읽다 실패하면 그 코드 그대로다(설정 파일 경로로 바꿔 감싸지 않는다).
/// 깨진 형식 = 자격 증명 쪽 `settings`(경로 없음), 자격 증명 자리가 폴더 = `io`(자격 증명 경로).
#[test]
fn credential_read_failure_keeps_its_code() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let creds = t.path().join("config").join("credentials.json");
    let settings = t.path().join("config").join("settings.json");
    std::fs::create_dir_all(t.path().join("config")).unwrap();
    std::fs::write(&creds, b"{not json").unwrap();
    let on = || SettingsPatch {
        use_naver_cookies: Some(true),
        ..patch()
    };
    let e = svc.update(on()).unwrap_err();
    assert_eq!(e.code, ErrorCode::Settings);
    assert_ne!(
        settings_path_of(&e).as_deref(),
        Some(&*settings.to_string_lossy())
    );

    std::fs::remove_file(&creds).unwrap();
    std::fs::create_dir_all(creds.join("x")).unwrap();
    let e = svc.update(on()).unwrap_err();
    assert_ne!(e.code, ErrorCode::Settings);
    assert_ne!(
        settings_path_of(&e).as_deref(),
        Some(&*settings.to_string_lossy())
    );
}

/// 헤더로 보낼 수 없는 쿠키는 저장하지 않고, 오류에 값을 넣지 않는다.
#[test]
fn invalid_cookie_is_not_saved() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    svc.set_naver_cookies("good", "good").unwrap();
    svc.update(SettingsPatch {
        use_naver_cookies: Some(true),
        ..patch()
    })
    .unwrap();
    let before = svc.client();
    let e = svc.set_naver_cookies("NIDSECRET\nx", "ses").unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
    assert!(!serde_json::to_string(&e).unwrap().contains("NIDSECRET"));
    assert!(!format!("{e:?}").contains("NIDSECRET"));
    assert!(Arc::ptr_eq(&before, &svc.client()));
    let saved = std::fs::read_to_string(t.path().join("config/credentials.json")).unwrap();
    assert!(saved.contains("good") && !saved.contains("NIDSECRET"));
}

/// 깨진 credentials.json이어도 시작은 된다(쿠키 없이).
#[test]
fn corrupt_credentials_start_without_cookies() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    svc.set_naver_cookies("a", "b").unwrap();
    svc.update(SettingsPatch {
        use_naver_cookies: Some(true),
        ..patch()
    })
    .unwrap();
    drop(svc);
    std::fs::write(t.path().join("config/credentials.json"), b"{not json").unwrap();
    let svc = open(t.path());
    assert!(!has_cookies(&svc));
    let d = svc.get();
    assert!(!d.naver_cookies_saved);
    // 쿠키를 보내지 않으므로 켜짐으로 보이지 않는다(S2 "저장된 값이 없으면 켤 수 없다")
    assert!(!d.use_naver_cookies);
    // 다시 저장하고 켜면 조용히 무시되지 않고 쿠키를 보낸다
    assert!(
        svc.update(SettingsPatch {
            use_naver_cookies: Some(true),
            ..patch()
        })
        .is_err()
    );
    svc.set_naver_cookies("c", "d").unwrap();
    let d = svc
        .update(SettingsPatch {
            use_naver_cookies: Some(true),
            ..patch()
        })
        .unwrap();
    assert!(d.use_naver_cookies && d.naver_cookies_saved && has_cookies(&svc));
}

// ---------------------------------------------------------------------------
// 첫 실행 가져오기
// ---------------------------------------------------------------------------

/// 옛(Go) 실행 폴더: settings.json + dependent/cookie.json.
fn legacy_dir(t: &TempDir) -> PathBuf {
    let dir = t.path().join("old");
    std::fs::create_dir_all(dir.join("dependent")).unwrap();
    std::fs::create_dir_all(dir.join("downloads")).unwrap();
    std::fs::write(
        dir.join("settings.json"),
        r#"{"downloadFolder":"downloads","isAdultContent":true,"lastQualityName":"1080p",
            "lastVodURL":"https://chzzk.naver.com/video/2",
            "recentVods":[{"url":"https://chzzk.naver.com/video/2","title":"옛 영상 2"},
                          {"url":"https://chzzk.naver.com/video/3","title":"옛 영상 3"}]}"#,
    )
    .unwrap();
    std::fs::write(
        dir.join("dependent/cookie.json"),
        r#"{"NID_AUT":"oldaut","NID_SES":"oldses"}"#,
    )
    .unwrap();
    dir
}

#[test]
fn legacy_candidate_is_offered_once() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    let svc = open_with_legacy(t.path(), &old);
    let c = svc.legacy_candidate().expect("첫 실행 후보");
    assert_eq!(c.dir, old.to_string_lossy());
    assert!(c.has_cookies);
    assert!(!c.cookies_off);
    // 적용하지 않았다
    let d = svc.get();
    assert!(!d.naver_cookies_saved && d.imported_from.is_none());
    assert!(!has_cookies(&svc));
    // 같은 실행 안에서는 계속 보인다(웹뷰 새로고침)
    assert!(svc.legacy_candidate().is_some());
    drop(svc);

    // 답하지 않고 끝냈다 다시 열면 같은 후보가 다시 보인다(UI 개편 DC-71 71.1, T71.3: 첫 실행 한 번 → 답할 때까지)
    let svc = open_with_legacy(t.path(), &old);
    assert!(
        svc.legacy_candidate().is_some(),
        "답 없이 다시 열면 후보 다시"
    );
    // [나중에]: 이번 실행에서 사라지고 다음 실행에도 없다
    svc.answer_legacy();
    assert!(svc.legacy_candidate().is_none());
    drop(svc);
    let svc = open_with_legacy(t.path(), &old);
    assert!(svc.legacy_candidate().is_none(), "[나중에] 뒤 다음 실행 0");
    assert_eq!(
        svc.import_legacy(None).unwrap(),
        None,
        "후보가 없으면 null은 아무것도 안 한다"
    );
}

#[test]
fn legacy_import_from_candidate_answers_for_next_run() {
    // [가져오기](후보 폴더) 뒤에는 다음 실행에 묻지 않는다(T71.3)
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    let svc = open_with_legacy(t.path(), &old);
    assert!(svc.legacy_candidate().is_some());
    svc.import_legacy(None).unwrap().expect("적용 결과");
    assert!(svc.legacy_candidate().is_none());
    drop(svc);
    assert!(
        open_with_legacy(t.path(), &old)
            .legacy_candidate()
            .is_none()
    );
}

#[test]
fn no_candidate_without_legacy_files_or_after_first_run() {
    let t = TempDir::new().unwrap();
    let empty = t.path().join("empty");
    std::fs::create_dir_all(&empty).unwrap();
    assert!(
        open_with_legacy(t.path(), &empty)
            .legacy_candidate()
            .is_none()
    );

    // 이미 설정 파일이 있으면 첫 실행이 아니다
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    open(t.path()).update(patch()).unwrap();
    assert!(
        open_with_legacy(t.path(), &old)
            .legacy_candidate()
            .is_none()
    );

    // 옛 설정이 깨졌으면 후보 없이 시작한다
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    std::fs::write(old.join("settings.json"), b"{broken").unwrap();
    assert!(
        open_with_legacy(t.path(), &old)
            .legacy_candidate()
            .is_none()
    );
}

#[test]
fn applying_candidate_merges_and_swaps_client() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    let svc = open_with_legacy(t.path(), &old);
    // 사용자가 먼저 바꾼 새 설정
    svc.update(SettingsPatch {
        max_parallel_downloads: Some(3),
        ..patch()
    })
    .unwrap();
    svc.record_enqueued("720p").unwrap();

    let r = svc.import_legacy(None).unwrap().expect("적용 결과");
    assert!(r.has_cookies);
    assert!(r.warnings.iter().any(|w| w.contains("평문 쿠키")));

    let d = svc.get();
    assert_eq!(d.max_parallel_downloads, 3, "새 설정은 그대로");
    assert_eq!(
        d.download_folder.as_deref(),
        Some(&*old.join("downloads").to_string_lossy())
    );
    assert_eq!(d.last_quality_label.as_deref(), Some("1080p"));
    assert_no_recent(t.path());
    assert_eq!(d.imported_from.as_deref(), Some(&*old.to_string_lossy()));
    assert!(d.use_naver_cookies && d.naver_cookies_saved);
    let c = svc.client().config().cookies.clone().unwrap();
    assert_eq!(c.nid_aut.expose(), "oldaut");
    assert!(svc.legacy_candidate().is_none());
}

#[test]
fn import_from_picked_folder() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    let svc = open(t.path());
    assert_eq!(
        svc.import_legacy(Some("relative")).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    assert_eq!(
        svc.import_legacy(Some("  ")).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    let empty = t.path().join("empty");
    std::fs::create_dir_all(&empty).unwrap();
    assert_eq!(
        svc.import_legacy(Some(&*empty.to_string_lossy())).unwrap(),
        None
    );
    svc.import_legacy(Some(&*old.to_string_lossy()))
        .unwrap()
        .expect("적용 결과");
    assert_no_recent(t.path());
}

/// 옛 "성인 컨텐츠"가 꺼져 있으면 후보가 쿠키 꺼짐 표시를 달고, 쿠키가 없으면 달지 않는다.
#[test]
fn legacy_candidate_marks_cookies_off() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    let raw = std::fs::read_to_string(old.join("settings.json")).unwrap();
    std::fs::write(
        old.join("settings.json"),
        raw.replace(r#""isAdultContent":true"#, r#""isAdultContent":false"#),
    )
    .unwrap();
    let svc = open_with_legacy(t.path(), &old);
    let c = svc.legacy_candidate().unwrap();
    assert!(c.has_cookies && c.cookies_off);
    drop(svc);

    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    let raw = std::fs::read_to_string(old.join("settings.json")).unwrap();
    std::fs::write(
        old.join("settings.json"),
        raw.replace(r#""isAdultContent":true"#, r#""isAdultContent":false"#),
    )
    .unwrap();
    std::fs::remove_file(old.join("dependent/cookie.json")).unwrap();
    let svc = open_with_legacy(t.path(), &old);
    let c = svc.legacy_candidate().unwrap();
    assert!(!c.has_cookies && !c.cookies_off);
}

/// 이미 저장된 쿠키가 있으면 가져오기가 옛 쿠키를 건너뛰므로 후보도 쿠키 항목·꺼짐 안내를 달지 않는다.
#[test]
fn legacy_candidate_without_import_has_no_cookie_flags() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    let raw = std::fs::read_to_string(old.join("settings.json")).unwrap();
    std::fs::write(
        old.join("settings.json"),
        raw.replace(r#""isAdultContent":true"#, r#""isAdultContent":false"#),
    )
    .unwrap();
    let svc = open_with_legacy(t.path(), &old);
    let c = svc.legacy_candidate().unwrap();
    assert!(c.has_cookies && c.cookies_off);
    // 후보를 찾은 뒤 쿠키가 저장되면(설정 파일만 지워져 후보가 다시 뜬 경우 등) 가져오기는 옛 쿠키를 건너뛴다
    svc.set_naver_cookies("a", "b").unwrap();
    let c = svc.legacy_candidate().unwrap();
    assert!(!c.has_cookies && !c.cookies_off);
}

/// 가져오기 매핑 고정: 옛 성인 꺼짐 + 쿠키 있음이면 저장됨·꺼짐으로 들어온다.
#[test]
fn import_adult_off_keeps_cookies_off() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    let raw = std::fs::read_to_string(old.join("settings.json")).unwrap();
    std::fs::write(
        old.join("settings.json"),
        raw.replace(r#""isAdultContent":true"#, r#""isAdultContent":false"#),
    )
    .unwrap();
    let svc = open(t.path());
    let r = svc
        .import_legacy(Some(&*old.to_string_lossy()))
        .unwrap()
        .unwrap();
    let d = svc.get();
    assert!(r.has_cookies && d.naver_cookies_saved && !d.use_naver_cookies);
}

/// 이미 저장한 쿠키·사용 여부는 옛 cookie.json이 덮지 않는다(가져오기는 병합).
#[test]
fn import_keeps_saved_cookies() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    // 옛 설정은 성인 컨텐츠 꺼짐
    let raw = std::fs::read_to_string(old.join("settings.json")).unwrap();
    std::fs::write(
        old.join("settings.json"),
        raw.replace(r#""isAdultContent":true"#, r#""isAdultContent":false"#),
    )
    .unwrap();
    let svc = open(t.path());
    svc.set_naver_cookies("newaut", "newses").unwrap();
    svc.update(SettingsPatch {
        use_naver_cookies: Some(true),
        ..patch()
    })
    .unwrap();

    let r = svc
        .import_legacy(Some(&*old.to_string_lossy()))
        .unwrap()
        .unwrap();
    assert!(!r.has_cookies);
    assert!(r.warnings.iter().any(|w| w.contains("이미 저장된")));
    let d = svc.get();
    assert!(d.use_naver_cookies && d.naver_cookies_saved);
    assert_eq!(
        d.last_quality_label.as_deref(),
        Some("1080p"),
        "다른 항목은 가져온다"
    );
    let c = svc.client().config().cookies.clone().unwrap();
    assert_eq!(c.nid_aut.expose(), "newaut");
    let saved = std::fs::read_to_string(t.path().join("config/credentials.json")).unwrap();
    assert!(saved.contains("newaut") && !saved.contains("oldaut"));
}

/// 설정 저장이 실패한 가져오기는 옛 쿠키를 남기지 않는다.
#[test]
fn failed_import_rolls_back_cookies() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    let svc = open(t.path());
    // settings.json 자리에 폴더를 둬 설정 저장을 실패시킨다
    let settings = t.path().join("config/settings.json");
    let _ = std::fs::remove_file(&settings);
    std::fs::create_dir_all(settings.join("x")).unwrap();

    // 설정 파일 쓰기 실패는 update_settings와 같은 `settings` 코드 + 설정 파일 경로다(DC-87 87-3, M19b 리뷰 D2)
    let e = svc
        .import_legacy(Some(&*old.to_string_lossy()))
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::Settings);
    let file = t.path().join("config").join("settings.json");
    assert_eq!(
        settings_path_of(&e).as_deref(),
        Some(&*file.to_string_lossy())
    );
    assert!(!t.path().join("config/credentials.json").exists());
    assert!(!has_cookies(&svc));
    assert!(!svc.get().naver_cookies_saved);
}

/// 옛 settings.json 형식 오류는 `settings` 코드여도 경로가 없다: 설정 파일 쓰기 실패(경로 = 새 설정 파일)와 화면이 가른다
/// (홈 알림 B2는 쓰기 실패만, M19b 리뷰 D2).
#[test]
fn broken_legacy_settings_is_not_a_settings_write_failure() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    std::fs::write(old.join("settings.json"), b"{not json").unwrap();
    let svc = open(t.path());
    let e = svc
        .import_legacy(Some(&*old.to_string_lossy()))
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::Settings);
    assert_eq!(settings_path_of(&e), None);
}

// ---------------------------------------------------------------------------
// 매니저와 함께
// ---------------------------------------------------------------------------

/// 동시 작업 수 변경은 설정 파일만이 아니라 도는 매니저에 반영된다.
#[tokio::test(start_paused = true)]
async fn parallel_setting_reaches_manager() {
    let h = Harness::new(1);
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let gates: Vec<Arc<Notify>> = (0..2).map(|_| Arc::new(Notify::new())).collect();
    for (n, g) in ["a", "b"].iter().zip(&gates) {
        h.fake
            .script_for(h.output(n), Script::new().hold(g.clone()));
    }
    h.enqueue("a");
    h.enqueue("b");
    settle().await;
    assert_eq!(h.fake.active(), 1);

    let d = svc
        .update_and_apply(
            SettingsPatch {
                max_parallel_downloads: Some(2),
                ..patch()
            },
            &h.mgr,
        )
        .unwrap();
    assert_eq!(d.max_parallel_downloads, 2);
    until("둘째 작업 시작", || h.fake.active() == 2).await;
    for g in &gates {
        g.notify_one();
    }
}

/// 속도 상한 패치(rate-limit.md §5.2): 키 없음 = 그대로, `null` = 끔, 0 = 끔, 최소보다 작은 값 = 최소.
/// 저장하고 DTO에 싣고 다시 열어도 남는다. 거부된 패치는 아무것도 바꾸지 않는다.
#[test]
fn rate_limit_patch_rules_persist_and_reach_dto() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let d = svc.get();
    assert_eq!((d.total_rate_limit, d.job_rate_limit), (None, None));

    let d = svc
        .update(SettingsPatch {
            total_rate_limit: Nullable::Set(5_000_000),
            job_rate_limit: Nullable::Set(2_000_000),
            ..patch()
        })
        .unwrap();
    assert_eq!(
        (d.total_rate_limit, d.job_rate_limit),
        (Some(5_000_000), Some(2_000_000))
    );
    // 키 없음은 그대로
    let d = svc.update(patch()).unwrap();
    assert_eq!(
        (d.total_rate_limit, d.job_rate_limit),
        (Some(5_000_000), Some(2_000_000))
    );
    // 최소보다 작은 값은 최소로 올린다. 하나만 바뀐다.
    let d = svc
        .update(SettingsPatch {
            job_rate_limit: Nullable::Set(1),
            ..patch()
        })
        .unwrap();
    assert_eq!(
        (d.total_rate_limit, d.job_rate_limit),
        (Some(5_000_000), Some(MIN_RATE_LIMIT_BPS))
    );
    // 다시 열어도 남는다
    drop(svc);
    let svc = open(t.path());
    let d = svc.get();
    assert_eq!(
        (d.total_rate_limit, d.job_rate_limit),
        (Some(5_000_000), Some(MIN_RATE_LIMIT_BPS))
    );
    // `null`과 0은 끔
    let d = svc
        .update(SettingsPatch {
            total_rate_limit: Nullable::Clear,
            job_rate_limit: Nullable::Set(0),
            ..patch()
        })
        .unwrap();
    assert_eq!((d.total_rate_limit, d.job_rate_limit), (None, None));
    // 거부된 패치(잘못된 폴더)는 속도 상한도 바꾸지 않는다.
    svc.update(SettingsPatch {
        total_rate_limit: Nullable::Set(3_000_000),
        ..patch()
    })
    .unwrap();
    let e = svc
        .update(SettingsPatch {
            download_folder: Nullable::Set("relative".into()),
            total_rate_limit: Nullable::Clear,
            ..patch()
        })
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
    assert_eq!(svc.get().total_rate_limit, Some(3_000_000));
}

/// 프런트가 보내는 JSON: 키 없음·`null`·숫자를 구분한다.
#[test]
fn rate_limit_patch_json_from_frontend() {
    let p: SettingsPatch = serde_json::from_str(r#"{"jobRateLimit":null}"#).unwrap();
    assert_eq!(
        (p.total_rate_limit, p.job_rate_limit),
        (Nullable::Keep, Nullable::Clear)
    );
    let p: SettingsPatch =
        serde_json::from_str(r#"{"totalRateLimit":5000000,"jobRateLimit":2000000}"#).unwrap();
    assert_eq!(
        (p.total_rate_limit, p.job_rate_limit),
        (Nullable::Set(5_000_000), Nullable::Set(2_000_000))
    );
}

/// 속도 상한 변경은 설정 파일만이 아니라 도는 매니저에 반영된다.
#[tokio::test(start_paused = true)]
async fn rate_limit_setting_reaches_manager() {
    let h = Harness::new(1);
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let d = svc
        .update_and_apply(
            SettingsPatch {
                total_rate_limit: Nullable::Set(5_000_000),
                job_rate_limit: Nullable::Set(2_000_000),
                ..patch()
            },
            &h.mgr,
        )
        .unwrap();
    assert_eq!(
        (d.total_rate_limit, d.job_rate_limit),
        (Some(5_000_000), Some(2_000_000))
    );
    assert_eq!(h.mgr.rate_limits(), (Some(5_000_000), Some(2_000_000)));
    // 최소 아래·null도 매니저에 저장된 값 그대로 반영된다.
    svc.update_and_apply(
        SettingsPatch {
            total_rate_limit: Nullable::Set(10),
            job_rate_limit: Nullable::Clear,
            ..patch()
        },
        &h.mgr,
    )
    .unwrap();
    assert_eq!(h.mgr.rate_limits(), (Some(1_000_000), None));
    // 키 없는 패치는 매니저 값을 바꾸지 않는다.
    svc.update_and_apply(patch(), &h.mgr).unwrap();
    assert_eq!(h.mgr.rate_limits(), (Some(1_000_000), None));
}

/// 작업 추가: 설정 폴더·연결 수를 쓰고, 마지막 화질만 저장한다.
#[tokio::test(start_paused = true)]
async fn enqueue_uses_settings_and_records_quality() {
    let h = Harness::new(1);
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let folder = t.path().join("내 영상");
    svc.update(SettingsPatch {
        download_folder: Nullable::Set(folder.to_string_lossy().into_owned()),
        segment_concurrency: Some(6),
        ..patch()
    })
    .unwrap();

    let mut req = request("a");
    req.quality_label = "1080p".into();
    let job = enqueue(&svc, &OwnershipGate::disabled(), &h.mgr, req.clone())
        .await
        .unwrap();
    assert_eq!(job.output, folder.join("a.mp4").to_string_lossy());
    until("완료", || h.fake.download_requests().len() == 1).await;
    assert_eq!(h.fake.download_requests()[0].concurrency.get(), 6);

    let d = svc.get();
    assert_eq!(d.last_quality_label.as_deref(), Some("1080p"));
    assert_no_recent(t.path());

    // 실패한 추가는 마지막 화질을 바꾸지 않는다
    let e = enqueue(&svc, &OwnershipGate::disabled(), &h.mgr, {
        let mut r = request("b");
        r.folder = Some("relative".into());
        r.url = "https://chzzk.naver.com/video/999".into();
        r.quality_label = "480p".into();
        r
    })
    .await
    .unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
    assert_eq!(svc.get().last_quality_label.as_deref(), Some("1080p"));
}

/// 어떤 종류를 추가해도 최근 영상은 남기지 않는다. 생방송 녹화는 마지막 화질도 바꾸지 않는다.
#[tokio::test(start_paused = true)]
async fn enqueue_does_not_record_recent() {
    let h = Harness::new(2);
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let gate = OwnershipGate::disabled();
    let cases = [
        (
            "https://chzzk.naver.com/video/11",
            ContentRef::Video { video_no: 11 },
            PlaybackKind::Progressive,
            "1080p",
        ),
        (
            "https://chzzk.naver.com/video/12",
            ContentRef::Video { video_no: 12 },
            PlaybackKind::LiveRewindHls,
            "720p",
        ),
        (
            "https://chzzk.naver.com/clips/abcDEF123",
            ContentRef::Clip {
                clip_id: "abcDEF123".into(),
            },
            PlaybackKind::Progressive,
            "480p",
        ),
    ];
    for (i, (url, content, playback, label)) in cases.into_iter().enumerate() {
        let mut r = request(&format!("r{i}"));
        r.url = url.into();
        r.content = content;
        r.expected_kind = playback;
        r.quality_label = label.into();
        r.content_date = Some("2026-03-04 05:06:07".into());
        enqueue(&svc, &gate, &h.mgr, r).await.unwrap();
        assert_eq!(svc.get().last_quality_label.as_deref(), Some(label));
        assert_no_recent(t.path());
    }
    let mut live = live_request("l");
    live.quality_label = "144p".into();
    enqueue(&svc, &gate, &h.mgr, live).await.unwrap();
    assert_eq!(svc.get().last_quality_label.as_deref(), Some("480p"));
    assert_no_recent(t.path());
}

/// 채팅 설정 두 키(core.md 67-1): 패치로 바뀌고 저장되며, 받기 기본값(`job_defaults`)에 자막 형식이 들어간다.
#[test]
fn chat_settings_patch_round_trips() {
    use chzzk_core::chat::SubtitleFormat;
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let d = svc.get();
    assert!(!d.save_chat);
    assert_eq!(d.chat_subtitle, SubtitleFormat::Ass);

    let d = svc
        .update(SettingsPatch {
            save_chat: Some(true),
            chat_subtitle: Some(SubtitleFormat::Srt),
            ..patch()
        })
        .unwrap();
    assert!(d.save_chat);
    assert_eq!(d.chat_subtitle, SubtitleFormat::Srt);
    assert_eq!(svc.job_defaults().chat_subtitle, SubtitleFormat::Srt);

    // 키 없음은 그대로, 다시 열어도 남는다
    let d = svc.update(patch()).unwrap();
    assert!(d.save_chat);
    let d = open(t.path()).get();
    assert!(d.save_chat);
    assert_eq!(d.chat_subtitle, SubtitleFormat::Srt);
}

/// 파일 이름 규칙(core.md 78, app.md 95): 패치로 바뀌고 저장된다. 기본 템플릿 문자열·`null`은 `None`,
/// 읽을 수 없는 값은 `invalidInput`이고 저장된 값은 그대로다.
#[test]
fn file_name_template_patch_round_trips() {
    use chzzk_core::naming::DEFAULT_TEMPLATE;
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    assert_eq!(svc.get().file_name_template, None);

    let set = |tpl: &str| SettingsPatch {
        file_name_template: Nullable::Set(tpl.to_string()),
        ..patch()
    };
    let d = svc.update(set("{date}_{channel}_{title}")).unwrap();
    assert_eq!(
        d.file_name_template.as_deref(),
        Some("{date}_{channel}_{title}")
    );

    // 키 없음은 그대로, 다시 열어도 남는다
    let d = svc.update(patch()).unwrap();
    assert_eq!(
        d.file_name_template.as_deref(),
        Some("{date}_{channel}_{title}")
    );
    assert_eq!(
        open(t.path()).get().file_name_template.as_deref(),
        Some("{date}_{channel}_{title}")
    );

    // 읽을 수 없는 값은 거부하고 저장된 값을 건드리지 않는다
    for bad in [
        "{title",
        "{foo}",
        "{title}{title}",
        "{date}/{title}",
        "{date}",
        "",
        &format!("{{title}}{}", "a".repeat(100)),
    ] {
        let e = svc.update(set(bad)).unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidInput, "{bad:?}");
        assert_eq!(
            svc.get().file_name_template.as_deref(),
            Some("{date}_{channel}_{title}"),
            "{bad:?}"
        );
    }

    // 기본 템플릿 문자열은 `None`으로 저장한다(앞뒤 공백은 무시)
    for same in [DEFAULT_TEMPLATE, "  {prefix} {channel} - {title} "] {
        svc.update(set("{title}")).unwrap();
        let d = svc.update(set(same)).unwrap();
        assert_eq!(d.file_name_template, None, "{same:?}");
    }

    // null은 기본으로
    svc.update(set("{title}")).unwrap();
    let d = svc
        .update(SettingsPatch {
            file_name_template: Nullable::Clear,
            ..patch()
        })
        .unwrap();
    assert_eq!(d.file_name_template, None);
    assert_eq!(open(t.path()).get().file_name_template, None);

    // 다른 키를 패치해도 템플릿은 그대로다
    svc.update(set("{title}")).unwrap();
    let d = svc
        .update(SettingsPatch {
            save_chat: Some(true),
            ..patch()
        })
        .unwrap();
    assert_eq!(d.file_name_template.as_deref(), Some("{title}"));
}

/// 미리보기 command는 저장된 설정과 무관하게 입력 문자열만 본다.
#[test]
fn file_name_template_preview_ignores_stored_value() {
    use chzzk_shell::dto::FileNameTemplatePreview;
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    svc.update(SettingsPatch {
        file_name_template: Nullable::Set("{no}".into()),
        ..SettingsPatch::default()
    })
    .unwrap_err(); // `{title}`이 없어 거부된다
    let p = svc.preview_file_name_template("{title}");
    assert!(matches!(p, FileNameTemplatePreview::Ok { .. }), "{p:?}");
    assert_eq!(svc.get().file_name_template, None);
}

// ---------------------------------------------------------------------------
// 받을 때마다 저장 위치 묻기(f5, DC-F5.5·F5.7)
// ---------------------------------------------------------------------------

fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// 두 키: 기본 꺼짐·없음, 패치로 켜고 마지막 폴더를 적고(`null`은 비움), 다시 열어도 남는다. 상대 경로는 거부한다.
#[test]
fn ask_folder_settings_default_off_and_patch() {
    let t = TempDir::new().unwrap();
    let picked = t.path().join("picked");
    let svc = open(t.path());
    let d = svc.get();
    assert!(!d.ask_download_folder);
    assert_eq!(d.last_ask_folder, None);

    let on = svc
        .update(SettingsPatch {
            ask_download_folder: Some(true),
            last_ask_folder: Nullable::Set(s(&picked)),
            ..patch()
        })
        .unwrap();
    assert!(on.ask_download_folder);
    assert_eq!(on.last_ask_folder.as_deref(), Some(&*s(&picked)));
    assert_eq!(
        svc.update(SettingsPatch {
            last_ask_folder: Nullable::Set("relative".into()),
            ..patch()
        })
        .unwrap_err()
        .code,
        ErrorCode::InvalidInput
    );
    // 다른 키 패치는 그대로 둔다
    let other = svc
        .update(SettingsPatch {
            keep_awake: Some(false),
            ..patch()
        })
        .unwrap();
    assert!(other.ask_download_folder);
    assert_eq!(other.last_ask_folder.as_deref(), Some(&*s(&picked)));
    drop(svc);

    let svc = open(t.path());
    assert!(svc.get().ask_download_folder);
    assert_eq!(svc.get().last_ask_folder.as_deref(), Some(&*s(&picked)));
    let cleared = svc
        .update(SettingsPatch {
            ask_download_folder: Some(false),
            last_ask_folder: Nullable::Clear,
            ..patch()
        })
        .unwrap();
    assert!(!cleared.ask_download_folder);
    assert_eq!(cleared.last_ask_folder, None);

    let p: SettingsPatch = serde_json::from_value(
        serde_json::json!({"askDownloadFolder": true, "lastAskFolder": null}),
    )
    .unwrap();
    assert_eq!(p.ask_download_folder, Some(true));
    assert_eq!(p.last_ask_folder, Nullable::Clear);
    let json = serde_json::to_value(svc.get()).unwrap();
    assert_eq!(json["askDownloadFolder"], serde_json::json!(false));
    assert_eq!(json["lastAskFolder"], serde_json::Value::Null);
}

/// 기본 저장 폴더가 바뀌는 세 경로(설정의 폴더 바꾸기·카드 [변경…]은 같은 패치, 기본으로 되돌리기, 옛 설정 가져오기)는
/// 마지막 폴더를 비운다. 같은 폴더를 다시 주거나 다른 키만 바꾸면 남긴다(DC-F5.5, AC-F5-07).
#[test]
fn default_folder_change_clears_last_ask_folder() {
    let t = TempDir::new().unwrap();
    let picked = s(&t.path().join("picked"));
    let a = s(&t.path().join("a"));
    let b = s(&t.path().join("b"));
    let svc = open(t.path());
    let remember = || {
        svc.update(SettingsPatch {
            last_ask_folder: Nullable::Set(picked.clone()),
            ..patch()
        })
        .unwrap()
    };

    // 기본 폴더(없음) → a: 비움
    remember();
    let d = svc
        .update(SettingsPatch {
            download_folder: Nullable::Set(a.clone()),
            ..patch()
        })
        .unwrap();
    assert_eq!(d.last_ask_folder, None);

    // a → a(같은 폴더): 남김
    remember();
    let d = svc
        .update(SettingsPatch {
            download_folder: Nullable::Set(a.clone()),
            ..patch()
        })
        .unwrap();
    assert_eq!(d.last_ask_folder.as_deref(), Some(&*picked));

    // a → b: 비움
    let d = svc
        .update(SettingsPatch {
            download_folder: Nullable::Set(b.clone()),
            ..patch()
        })
        .unwrap();
    assert_eq!(d.last_ask_folder, None);

    // b → 기본으로 되돌리기(null): 비움
    remember();
    let d = svc
        .update(SettingsPatch {
            download_folder: Nullable::Clear,
            ..patch()
        })
        .unwrap();
    assert_eq!(d.last_ask_folder, None);

    // 기본 → 기본(null 다시): 남김
    remember();
    let d = svc
        .update(SettingsPatch {
            download_folder: Nullable::Clear,
            ..patch()
        })
        .unwrap();
    assert_eq!(d.last_ask_folder.as_deref(), Some(&*picked));

    // 기본 폴더 경로를 문자 그대로 고르면 실제 폴더는 같다: 남김
    let default = s(svc.default_download_folder());
    let d = svc
        .update(SettingsPatch {
            download_folder: Nullable::Set(default),
            ..patch()
        })
        .unwrap();
    assert_eq!(d.last_ask_folder.as_deref(), Some(&*picked));

    // 같은 패치에서 폴더를 바꾸며 마지막 폴더를 주면 준 값이 남는다
    let d = svc
        .update(SettingsPatch {
            download_folder: Nullable::Set(a.clone()),
            last_ask_folder: Nullable::Set(b.clone()),
            ..patch()
        })
        .unwrap();
    assert_eq!(d.last_ask_folder.as_deref(), Some(&*b));

    // 옛 설정 가져오기가 저장 폴더를 바꾸면 비운다
    remember();
    let old = legacy_dir(&t);
    svc.import_legacy(Some(&*s(&old))).unwrap().unwrap();
    let d = svc.get();
    assert_eq!(
        d.download_folder.as_deref(),
        Some(&*s(&old.join("downloads")))
    );
    assert_eq!(d.last_ask_folder, None);
}

/// 옛 설정에 저장 폴더가 없으면 기본 저장 폴더가 그대로라 마지막 폴더를 남긴다.
#[test]
fn legacy_import_without_folder_keeps_last_ask_folder() {
    let t = TempDir::new().unwrap();
    let old = legacy_dir(&t);
    std::fs::write(old.join("settings.json"), r#"{"lastQualityName":"1080p"}"#).unwrap();
    let picked = s(&t.path().join("picked"));
    let svc = open(t.path());
    svc.update(SettingsPatch {
        last_ask_folder: Nullable::Set(picked.clone()),
        ..patch()
    })
    .unwrap();
    svc.import_legacy(Some(&*s(&old))).unwrap().unwrap();
    assert_eq!(svc.get().last_ask_folder.as_deref(), Some(&*picked));
}

/// 폴더 창 시작 폴더(DC-F5.5, AC-F5-07): 있는 폴더는 그대로, 지운 폴더·파일·상대 경로는 기본 저장 폴더,
/// 기본 저장 폴더도 없으면 `None`. `initial`이 없거나 비면 `None`(옛 설정 가져오기 창은 지금과 같다).
#[test]
fn folder_dialog_start_falls_back_to_default_folder() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let here = t.path().join("here");
    std::fs::create_dir_all(&here).unwrap();
    let gone = t.path().join("gone");
    std::fs::create_dir_all(&gone).unwrap();
    std::fs::remove_dir(&gone).unwrap();
    let file = t.path().join("file.txt");
    std::fs::write(&file, b"x").unwrap();

    assert_eq!(svc.folder_dialog_start(None), None);
    assert_eq!(svc.folder_dialog_start(Some("  ")), None);
    assert_eq!(svc.folder_dialog_start(Some(&s(&here))), Some(here.clone()));
    assert_eq!(
        svc.folder_dialog_start(Some(&format!(" {} ", s(&here)))),
        Some(here.clone()),
        "앞뒤 공백은 지운다"
    );

    // 기본 저장 폴더가 아직 없으면 대체도 없다
    let default = svc.default_download_folder().to_path_buf();
    assert!(!default.exists());
    assert_eq!(svc.folder_dialog_start(Some(&s(&gone))), None);

    std::fs::create_dir_all(&default).unwrap();
    for bad in [s(&gone), s(&file), "relative".to_string()] {
        assert_eq!(
            svc.folder_dialog_start(Some(&bad)),
            Some(default.clone()),
            "{bad}"
        );
    }

    // 사용자가 고른 저장 폴더가 있으면 그것이 대체다
    svc.update(SettingsPatch {
        download_folder: Nullable::Set(s(&here)),
        ..patch()
    })
    .unwrap();
    assert_eq!(svc.folder_dialog_start(Some(&s(&gone))), Some(here));
}

/// 명령줄은 묻지 않는다(DC-F5.4, AC-F5-05 rust 몫): `--folder`·기본 폴더만 쓰고 묻기 키·창 시작 폴더를 읽지 않는다.
#[test]
fn cli_never_reads_ask_folder_keys() {
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/src/cli");
    let mut seen = 0;
    for e in std::fs::read_dir(dir).unwrap() {
        let p = e.unwrap().path();
        if p.extension().is_none_or(|x| x != "rs") {
            continue;
        }
        seen += 1;
        let src = std::fs::read_to_string(&p).unwrap();
        for needle in [
            "ask_download_folder",
            "last_ask_folder",
            "askDownloadFolder",
            "lastAskFolder",
            "folder_dialog_start",
        ] {
            assert!(!src.contains(needle), "{}: {needle}", p.display());
        }
    }
    assert!(seen > 0, "cli 소스를 찾지 못했다");
}

// ---------------------------------------------------------------------------
// 시간대별 속도 제한(f7 DC-F7.2·F7.3·F7.10)
// ---------------------------------------------------------------------------

const MB: u64 = 1_000_000;
/// 합성 시각 2026-03-08T00:00:00Z(unix 초). 이날 07:00Z에 북미 동부가 서머타임(−300 → −240)으로 바뀐다
const DAY0: i64 = 1_772_928_000;

fn at(h: i64, m: i64, s: i64) -> i64 {
    DAY0 + h * 3600 + m * 60 + s
}

fn window_patch(
    enabled: Option<bool>,
    start: Option<u16>,
    end: Option<u16>,
    total: Nullable<u64>,
) -> SettingsPatch {
    SettingsPatch {
        rate_window: Some(RateWindowPatch {
            enabled,
            start,
            end,
            total_rate_limit: total,
        }),
        ..patch()
    }
}

/// 23:00~06:00(자정 넘김) 2MB/s, 저장값 8MB/s, 작업마다 1MB/s.
fn night_window(
    svc: &SettingsService,
    mgr: &chzzk_shell::DownloadManager<common::fake::FakeBackend>,
) {
    svc.update_and_apply_at(
        SettingsPatch {
            total_rate_limit: Nullable::Set(8 * MB),
            job_rate_limit: Nullable::Set(MB),
            rate_window: Some(RateWindowPatch {
                enabled: Some(true),
                start: Some(23 * 60),
                end: Some(6 * 60),
                total_rate_limit: Nullable::Set(2 * MB),
            }),
            ..patch()
        },
        mgr,
        at(0, 0, 0),
    )
    .unwrap();
}

/// AC-F7-06(셸 몫): 키 없음 → 꺼짐·기본 08:00~20:00, 칸마다 패치, 시간대 값도 normalize 하한, 끄기는 값을 남긴다,
/// 시작·끝 변경으로 start == end가 되는 패치는 거부되고 저장값은 그대로, 0~1439 밖도 거부.
#[test]
fn rate_window_patch_rules() {
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    let d = svc.get();
    assert_eq!(
        d.rate_window,
        RateWindowDto {
            enabled: false,
            start: 480,
            end: 1200,
            total_rate_limit: None
        }
    );
    let d = svc
        .update(window_patch(
            Some(true),
            Some(1380),
            Some(360),
            Nullable::Set(10),
        ))
        .unwrap();
    assert_eq!(
        d.rate_window,
        RateWindowDto {
            enabled: true,
            start: 1380,
            end: 360,
            total_rate_limit: Some(MIN_RATE_LIMIT_BPS)
        }
    );
    // 끄기는 값을 지우지 않는다
    let d = svc
        .update(window_patch(Some(false), None, None, Nullable::Keep))
        .unwrap();
    assert_eq!(
        (
            d.rate_window.enabled,
            d.rate_window.start,
            d.rate_window.end
        ),
        (false, 1380, 360)
    );
    assert_eq!(d.rate_window.total_rate_limit, Some(MIN_RATE_LIMIT_BPS));
    // 시작만 바꿔 끝과 같아지는 패치·끝만 바꿔 시작과 같아지는 패치·둘을 같게 주는 패치
    for p in [
        window_patch(None, Some(360), None, Nullable::Keep),
        window_patch(None, None, Some(1380), Nullable::Keep),
        window_patch(Some(true), Some(60), Some(60), Nullable::Set(3 * MB)),
        window_patch(None, Some(1440), None, Nullable::Keep),
        window_patch(None, None, Some(u16::MAX), Nullable::Keep),
    ] {
        let e = svc.update(p.clone()).unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidInput, "{p:?}");
    }
    let d = svc.get();
    assert_eq!(
        d.rate_window,
        RateWindowDto {
            enabled: false,
            start: 1380,
            end: 360,
            total_rate_limit: Some(MIN_RATE_LIMIT_BPS)
        },
        "거부된 패치는 아무 칸도 바꾸지 않는다"
    );
    // 시작·끝을 함께 바꾸면 한쪽만 볼 때 같아지는 값도 된다(결과만 본다), null은 시간대 값 끔
    let d = svc
        .update(window_patch(None, Some(360), Some(1380), Nullable::Clear))
        .unwrap();
    assert_eq!(
        (
            d.rate_window.start,
            d.rate_window.end,
            d.rate_window.total_rate_limit
        ),
        (360, 1380, None)
    );
    // 파일에 남는다
    let again = open(t.path());
    assert_eq!(again.get().rate_window, d.rate_window);
}

/// 손으로 고친 파일의 시작 == 끝(F7-M1 리뷰 D2): 읽을 때 시각을 기본값으로 되돌리고 끄므로 DTO 계약
/// "같을 수 없다"를 지키고, 시각을 건드리지 않는 패치(켜기·값 바꾸기)도 거부되지 않는다.
#[test]
fn rate_window_equal_bounds_in_file_do_not_block_patches() {
    let t = TempDir::new().unwrap();
    let dir = t.path().join("config");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("settings.json"),
        br#"{"rateWindow":{"enabled":true,"start":600,"end":600,"totalRateLimit":2000000}}"#,
    )
    .unwrap();
    let svc = open(t.path());
    let w = svc.get().rate_window;
    assert_ne!(w.start, w.end);
    assert_eq!(
        w,
        RateWindowDto {
            enabled: false,
            start: 480,
            end: 1200,
            total_rate_limit: Some(2 * MB)
        }
    );
    let d = svc
        .update(window_patch(Some(true), None, None, Nullable::Clear))
        .unwrap();
    assert_eq!(
        d.rate_window,
        RateWindowDto {
            enabled: true,
            start: 480,
            end: 1200,
            total_rate_limit: None
        }
    );
}

/// 프런트가 보내는 JSON: 칸마다 선택, `totalRateLimit`은 키 없음·`null`·숫자를 구분한다.
#[test]
fn rate_window_patch_json_from_frontend() {
    let p: SettingsPatch = serde_json::from_str(r#"{"rateWindow":{"enabled":true}}"#).unwrap();
    assert_eq!(
        p.rate_window,
        Some(RateWindowPatch {
            enabled: Some(true),
            ..Default::default()
        })
    );
    let p: SettingsPatch =
        serde_json::from_str(r#"{"rateWindow":{"start":60,"totalRateLimit":null}}"#).unwrap();
    assert_eq!(
        p.rate_window,
        Some(RateWindowPatch {
            start: Some(60),
            total_rate_limit: Nullable::Clear,
            ..Default::default()
        })
    );
    let p: SettingsPatch = serde_json::from_str(r#"{}"#).unwrap();
    assert_eq!(p.rate_window, None);
}

/// AC-F7-07: 경계 전후 knob(시작 포함·끝 제외), 작업마다 상한은 그대로, 저장 직후 effective.
#[tokio::test(start_paused = true)]
async fn rate_window_knob_follows_local_time() {
    let h = Harness::new(1);
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    night_window(&svc, &h.mgr);
    // 오프셋을 아직 못 받았으면 꺼짐 취급(저장값)
    assert_eq!(h.mgr.rate_limits(), (Some(8 * MB), Some(MB)));
    assert_eq!(svc.apply_rate_limits_at(&h.mgr, at(15, 0, 0)), Some(8 * MB));
    // 서울(+540): 현지 23:00 = 14:00Z, 06:00 = 21:00Z
    svc.set_local_offset_at(540, &h.mgr, at(13, 59, 59))
        .unwrap();
    assert_eq!(h.mgr.rate_limits(), (Some(8 * MB), Some(MB)));
    for (now, want) in [
        (at(13, 59, 59), 8 * MB),
        (at(14, 0, 0), 2 * MB),
        (at(20, 59, 59), 2 * MB),
        (at(21, 0, 0), 8 * MB),
    ] {
        assert_eq!(svc.apply_rate_limits_at(&h.mgr, now), Some(want), "{now}");
        assert_eq!(h.mgr.rate_limits(), (Some(want), Some(MB)), "{now}");
    }
    // 저장 직후 effective: 시간대 안에서 저장값을 바꿔도 knob은 시간대 값, 시간대를 끄면 바로 저장값
    let d = svc
        .update_and_apply_at(
            SettingsPatch {
                total_rate_limit: Nullable::Set(9 * MB),
                ..patch()
            },
            &h.mgr,
            at(15, 0, 0),
        )
        .unwrap();
    assert_eq!(d.total_rate_limit, Some(9 * MB), "DTO는 저장값");
    assert_eq!(h.mgr.rate_limits(), (Some(2 * MB), Some(MB)));
    svc.update_and_apply_at(
        window_patch(Some(false), None, None, Nullable::Keep),
        &h.mgr,
        at(15, 0, 0),
    )
    .unwrap();
    assert_eq!(h.mgr.rate_limits(), (Some(9 * MB), Some(MB)));
    // 시간대 값 끔(null) + 안 → 합계 상한 없음
    svc.update_and_apply_at(
        window_patch(Some(true), None, None, Nullable::Clear),
        &h.mgr,
        at(15, 0, 0),
    )
    .unwrap();
    assert_eq!(h.mgr.rate_limits(), (None, Some(MB)));
}

/// AC-F7-08(셸 몫): 같은 UTC 시각에 오프셋마다 판정, 범위 밖 오프셋은 거부되고 앞 값이 남는다, 서머타임 전환일 1행.
#[tokio::test(start_paused = true)]
async fn rate_window_offsets_table() {
    let h = Harness::new(1);
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    // 02:00~03:00 1MB/s, 저장값 끔
    svc.update_and_apply_at(
        window_patch(Some(true), Some(120), Some(180), Nullable::Set(MB)),
        &h.mgr,
        DAY0,
    )
    .unwrap();
    let now = at(6, 30, 0);
    for (offset, want) in [
        (0, None),        // 06:30
        (540, None),      // 15:30
        (-300, None),     // 01:30
        (-240, Some(MB)), // 02:30
        (-270, Some(MB)), // 02:00(시작 포함)
        (-330, None),     // 01:00
        (-210, None),     // 03:00(끝 제외)
    ] {
        svc.set_local_offset_at(offset, &h.mgr, now).unwrap();
        assert_eq!(h.mgr.rate_limits().0, want, "{offset}");
    }
    for bad in [841, -841, i32::MAX, i32::MIN] {
        let e = svc.set_local_offset_at(bad, &h.mgr, now).unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidInput, "{bad}");
    }
    assert_eq!(
        svc.apply_rate_limits_at(&h.mgr, now),
        None,
        "앞 값(-210)이 남는다"
    );
    svc.set_local_offset_at(840, &h.mgr, now).unwrap();
    svc.set_local_offset_at(-840, &h.mgr, now).unwrap();
    // 서머타임 전환일(북미 동부, 07:00Z에 −300 → −240): 03:00~06:00 창
    svc.update_and_apply_at(
        window_patch(None, Some(180), Some(360), Nullable::Keep),
        &h.mgr,
        DAY0,
    )
    .unwrap();
    svc.set_local_offset_at(-300, &h.mgr, at(6, 59, 59))
        .unwrap();
    assert_eq!(h.mgr.rate_limits().0, None, "현지 01:59");
    // 프런트가 바뀐 오프셋을 보낸다(visibilitychange·60초 주기)
    svc.set_local_offset_at(-240, &h.mgr, at(7, 0, 0)).unwrap();
    assert_eq!(h.mgr.rate_limits().0, Some(MB), "현지 03:00");
}

/// AC-F7-07: 시간대 적용 중에도 생방송에는 `Throttles`가 붙지 않고, 다른 작업은 시간대 값의 공유 bucket을 쓴다.
#[tokio::test(start_paused = true)]
async fn rate_window_never_throttles_live() {
    let h = Harness::new(2);
    let t = TempDir::new().unwrap();
    let svc = open(t.path());
    night_window(&svc, &h.mgr);
    svc.set_local_offset_at(540, &h.mgr, at(15, 0, 0)).unwrap();
    assert_eq!(h.mgr.rate_limits(), (Some(2 * MB), Some(MB)));
    h.enqueue("v");
    h.enqueue_live("l");
    until("두 요청", || h.fake.download_requests().len() == 2).await;
    let reqs = h.fake.download_requests();
    let v = reqs.iter().find(|r| r.output == h.output("v")).unwrap();
    let l = reqs.iter().find(|r| r.output != h.output("v")).unwrap();
    assert!(l.throttle.is_unlimited(), "생방송은 제한하지 않는다");
    assert_eq!(
        v.throttle.shared.as_ref().unwrap().rate(),
        std::num::NonZeroU64::new(2 * MB)
    );
    // 경계를 지나면 받는 중인 작업의 공유 bucket도 바뀐다
    svc.apply_rate_limits_at(&h.mgr, at(21, 0, 0));
    assert_eq!(
        v.throttle.shared.as_ref().unwrap().rate(),
        std::num::NonZeroU64::new(8 * MB)
    );
    assert!(l.throttle.is_unlimited());
}
