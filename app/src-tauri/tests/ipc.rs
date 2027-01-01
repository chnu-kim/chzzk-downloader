//! IPC 테스트(app.md §13 `app/src-tauri`, §15-11): mock 런타임에 실제 command 처리기·capabilities
//! (`generate_context!(test = true)`)를 붙여, command 인자의 camelCase, `AppError` 직렬화, 허가 목록,
//! 진행 이벤트 Channel·완료 알림 큐, 창 닫기·앱 종료 가드(mock 이벤트 루프)를 본다.

use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chzzk_app_lib::auth_io::{AuthIo, AuthIoState};
use chzzk_app_lib::commands::{ClipboardPolicy, begin_quit};
use chzzk_app_lib::deep_link::{OPEN_CHANNEL, PendingChannel, SCHEME};
use chzzk_app_lib::menu::{MENU_ABOUT, MENU_SETTINGS, on_menu_item};
use chzzk_app_lib::show::{ShowGate, show_main};
use chzzk_app_lib::sink::{
    ChannelSink, Notice, Notifier, clear_completed_notifications, on_notification_action,
};
use chzzk_app_lib::status::{BoxedGuard, KEEP_AWAKE, StatusState, tick_once};
use chzzk_app_lib::watch_protocol::{app_origin, serve, watch_base_for};
use chzzk_app_lib::{
    AUTH_CHANGED, COMMANDS, FocusOutcome, Quitting, UPDATE_AVAILABLE, WINDOW_FOCUS,
    auto_update_check, focus_main, guard_close, handler, on_run_event, on_window_focus,
    request_quit, spawn_auth_tasks,
};
use chzzk_shell::auth::{SessionStore, StoredSession};
use chzzk_shell::power::NoopGuard;
use chzzk_shell::services::AppPaths;
use chzzk_shell::{App, AppError, AuthSetup, EventSink, WorkerBase};
use serde_json::{Value, json};
use tauri::ipc::{CallbackFn, Channel, InvokeBody};
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder};
use tauri::webview::{InvokeRequest, WebviewWindow, WebviewWindowBuilder};
use tauri::{AppHandle, Listener, Manager};
use tempfile::TempDir;
use tokio::sync::mpsc::UnboundedReceiver;
use wiremock::matchers::{any, method, path};
use wiremock::{Mock, MockServer, Request, Respond, ResponseTemplate};

/// 브라우저·클립보드 호출을 적어 두는 `AuthIo`
#[derive(Default)]
struct RecordingIo {
    opened: Mutex<Vec<String>>,
    copied: Mutex<Vec<String>>,
}

impl AuthIo for RecordingIo {
    fn open_url(&self, u: &str) -> bool {
        self.opened.lock().unwrap().push(u.into());
        true
    }
    fn copy_text(&self, t: &str) -> bool {
        self.copied.lock().unwrap().push(t.into());
        true
    }
}

struct Fixture {
    app: tauri::App<MockRuntime>,
    main: WebviewWindow<MockRuntime>,
    notify_rx: UnboundedReceiver<Notice>,
    dir: TempDir,
    io: Arc<RecordingIo>,
}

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

fn fixture() -> Fixture {
    let dir = TempDir::new().unwrap();
    let state = App::open(paths(dir.path()), None, chzzk_app_lib::tokio_handle()).unwrap();
    fixture_with(dir, state)
}

/// 실제 처리기·capabilities를 붙인 mock 앱(창 없음). clipboard-manager 플러그인은 `clipboard_link`를 실제로
/// 부르는 테스트만 등록한다(AppKit 대지를 여는 범위를 줄인다).
fn mock_app(
    state: App,
    clipboard: bool,
    updater: bool,
) -> (
    tauri::App<MockRuntime>,
    UnboundedReceiver<Notice>,
    Arc<RecordingIo>,
) {
    let (notifier, notify_rx) = Notifier::new();
    let io = Arc::new(RecordingIo::default());
    let mut builder = mock_builder();
    if clipboard {
        builder = builder.plugin(tauri_plugin_clipboard_manager::init());
    }
    // updater 플러그인(과 등록 표식)은 실제 확인을 하는 테스트만 등록한다
    if updater {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .manage(chzzk_app_lib::update_io::UpdaterPlugin);
    }
    let app = builder
        .manage(state)
        .manage(Quitting::default())
        .manage(ShowGate::default())
        .manage(PendingChannel::default())
        .manage(StatusState::new(BoxedGuard::new(NoopGuard)))
        .manage(notifier)
        .manage(AuthIoState(io.clone()))
        .invoke_handler(handler())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    (app, notify_rx, io)
}

fn fixture_with(dir: TempDir, state: App) -> Fixture {
    fixture_full(dir, state, false)
}

fn fixture_full(dir: TempDir, state: App, clipboard: bool) -> Fixture {
    fixture_all(dir, state, clipboard, false)
}

/// updater 플러그인을 등록한 mock 앱
fn fixture_updater(dir: TempDir, state: App) -> Fixture {
    fixture_all(dir, state, false, true)
}

fn fixture_all(dir: TempDir, state: App, clipboard: bool, updater: bool) -> Fixture {
    let (app, notify_rx, io) = mock_app(state, clipboard, updater);
    // 설정(`tauri.conf.json`)대로 숨겨 시작한다
    let main = WebviewWindowBuilder::new(&app, "main", Default::default())
        .visible(false)
        .build()
        .unwrap();
    Fixture {
        app,
        main,
        notify_rx,
        dir,
        io,
    }
}

fn invoke(w: &WebviewWindow<MockRuntime>, cmd: &str, body: Value) -> Result<Value, Value> {
    get_ipc_response(
        w,
        InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: if cfg!(windows) {
                "http://tauri.localhost"
            } else {
                "tauri://localhost"
            }
            .parse()
            .unwrap(),
            body: InvokeBody::Json(body),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        },
    )
    .map(|b| b.deserialize::<Value>().unwrap())
}

#[test]
fn capabilities_allow_exactly_the_app_commands() {
    let cap: Value = serde_json::from_str(
        &std::fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities/default.json"),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(cap["windows"], json!(["main"]));
    let mut got: Vec<String> = cap["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_string())
        .collect();
    let mut want: Vec<String> = std::iter::once("core:default".to_string())
        .chain(
            COMMANDS
                .iter()
                .map(|c| format!("allow-{}", c.replace('_', "-"))),
        )
        .collect();
    got.sort();
    want.sort();
    // 플러그인 권한(dialog:·opener:·notification:·clipboard-manager:)은 JS에 주지 않는다.
    assert_eq!(got, want);
}

#[test]
fn commands_answer_with_camel_case_json() {
    let f = fixture();
    let info = invoke(&f.main, "app_info", json!({})).unwrap();
    assert_eq!(info["coreVersion"], json!(chzzk_core::VERSION));
    // crashReport = 이 OS의 B6 켬 표지(app.md 구현 중 변경 654)
    assert_eq!(
        info["features"],
        json!({
            "auth": false,
            "crashReport": chzzk_shell::crash::crash_notice_enabled(std::env::consts::OS),
        })
    );
    assert!(
        info["defaultDownloadFolder"]
            .as_str()
            .unwrap()
            .ends_with("downloads")
    );

    let s = invoke(
        &f.main,
        "update_settings",
        json!({ "patch": { "maxParallelDownloads": 1, "autoResumeInterrupted": true } }),
    )
    .unwrap();
    assert_eq!(s["maxParallelDownloads"], json!(1));
    assert_eq!(s["autoResumeInterrupted"], json!(true));
    assert_eq!(
        invoke(&f.main, "get_settings", json!({})).unwrap()["maxParallelDownloads"],
        json!(1)
    );

    // 파일 이름 규칙(docs/design/features/filename-template.md): 미리보기는 데이터로 답하고, 설정에 저장된다
    let p = invoke(
        &f.main,
        "preview_file_name_template",
        json!({ "template": "{date}_{title}" }),
    )
    .unwrap();
    assert_eq!(p["status"], json!("ok"));
    assert_eq!(p["names"][0]["kind"], json!("video"));
    assert_eq!(p["names"][0]["name"], json!("261018_저녁 방송.mp4"));
    let p = invoke(
        &f.main,
        "preview_file_name_template",
        json!({ "template": "{foo}" }),
    )
    .unwrap();
    assert_eq!(
        p,
        json!({ "status": "invalid", "error": { "kind": "unknownToken", "token": "foo" } })
    );
    assert_eq!(
        invoke(&f.main, "get_settings", json!({})).unwrap()["fileNameTemplate"],
        Value::Null
    );
    let s = invoke(
        &f.main,
        "update_settings",
        json!({ "patch": { "fileNameTemplate": "{date}_{title}" } }),
    )
    .unwrap();
    assert_eq!(s["fileNameTemplate"], json!("{date}_{title}"));
    let s = invoke(
        &f.main,
        "update_settings",
        json!({ "patch": { "fileNameTemplate": null } }),
    )
    .unwrap();
    assert_eq!(s["fileNameTemplate"], Value::Null);

    let c = invoke(
        &f.main,
        "check_output",
        json!({
            "folder": null,
            "fileName": "이름",
            "content": { "kind": "video", "videoNo": 1 },
            "qualityId": "720p",
            "expectedKind": "liveRewindHls",
        }),
    )
    .unwrap();
    assert_eq!(c["fileName"], json!("이름"));
    assert_eq!(c["exists"], json!(false));
    assert_eq!(c["duplicateJobId"], Value::Null);

    assert_eq!(invoke(&f.main, "list_jobs", json!({})).unwrap(), json!([]));
    assert_eq!(
        invoke(&f.main, "auth_status", json!({})).unwrap()["state"],
        json!("disabled")
    );
    invoke(&f.main, "clear_finished", json!({})).unwrap();
}

#[test]
fn errors_are_app_error_json() {
    let f = fixture();
    let e = invoke(
        &f.main,
        "resolve",
        json!({ "url": "https://example.com/x" }),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("invalidUrl"));
    assert!(e["resumable"].is_boolean());
    assert!(e["message"].is_string());

    let e = invoke(
        &f.main,
        "set_naver_cookies",
        json!({ "nidAut": "  ", "nidSes": "x" }),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));

    let e = invoke(&f.main, "pause_job", json!({ "id": 99 })).unwrap_err();
    assert_eq!(e["code"], json!("jobNotFound"));
    assert_eq!(e["stage"], Value::Null);
    let e = invoke(&f.main, "stop_job", json!({ "id": 99 })).unwrap_err();
    assert_eq!(e["code"], json!("jobNotFound"));

    let e = invoke(
        &f.main,
        "update_settings",
        json!({ "patch": { "downloadFolder": "상대/경로" } }),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));
}

#[test]
fn other_windows_are_denied() {
    let f = fixture();
    let other = WebviewWindowBuilder::new(&f.app, "other", Default::default())
        .build()
        .unwrap();
    // capabilities는 main 창에만 있다. 같은 command도 다른 창에서는 거부된다(ACL이 실제로 걸려 있다).
    let e = invoke(&other, "app_info", json!({})).unwrap_err();
    assert!(e.as_str().is_some_and(|s| s.contains("not allowed")), "{e}");
    assert!(invoke(&f.main, "app_info", json!({})).is_ok());
}

fn client_config(server: &MockServer) -> chzzk_core::ClientConfig {
    let base = url::Url::parse(&server.uri()).unwrap();
    chzzk_core::ClientConfig {
        endpoints: chzzk_core::Endpoints {
            chzzk_api: base.clone(),
            vodplay_api: base,
        },
        progress_interval: Duration::ZERO,
        // 연결 실패를 30분 기다리지 않는다(기본 인내가 테스트를 멈추게 한다)
        retry: chzzk_core::RetryPolicy {
            patience: Duration::ZERO,
            patience_cap: Duration::ZERO,
            ..chzzk_core::RetryPolicy::default()
        },
        ..chzzk_core::ClientConfig::default()
    }
}

/// 영상 정보 요청에 오래 답하지 않는 서버: 작업이 `running`에 머문다.
fn hanging_server() -> MockServer {
    tauri::async_runtime::block_on(async {
        let s = MockServer::start().await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(200).set_delay(Duration::from_secs(60)))
            .mount(&s)
            .await;
        s
    })
}

const VOD_NO: u64 = 9000002;
const VOD_VIDEO_ID: &str = "000000000000000000000000000000000B02";
const QUALITY: &str = "PD_720P_TEST";
const MEDIA_PATH: &str = "/m1/pd/a.mp4";

/// Range를 지원하는 작은 progressive 미디어.
struct RangeBody(Vec<u8>);

impl Respond for RangeBody {
    fn respond(&self, req: &Request) -> ResponseTemplate {
        let len = self.0.len();
        let range = req
            .headers
            .get("range")
            .and_then(|v| v.to_str().ok())
            .and_then(|r| r.strip_prefix("bytes="))
            .and_then(|r| r.split_once('-'));
        let Some((a, b)) = range else {
            return ResponseTemplate::new(200).set_body_bytes(self.0.clone());
        };
        // `bytes=N-`은 끝까지, `bytes=a-b`(미리보기 조각)는 닫힌 구간이다
        let start: usize = a.parse().unwrap_or(0);
        let end: usize = b.parse().map_or(len - 1, |e: usize| e.min(len - 1));
        ResponseTemplate::new(206)
            .insert_header("content-range", format!("bytes {start}-{end}/{len}"))
            .set_body_bytes(self.0[start..=end].to_vec())
    }
}

/// 영상 정보 → MPD → 미디어를 끝까지 주는 서버(코어 fixture `testdata/vod/video_info.json`).
fn vod_server() -> MockServer {
    vod_server_with(None)
}

/// `vod_server`인데 미디어 응답이 오래 걸린다: 정보 조회는 바로 되고(본인 영상 검사의 다시 resolve) 작업은 받는 중에 머문다.
fn slow_media_vod_server() -> MockServer {
    vod_server_with(Some(Duration::from_secs(60)))
}

fn vod_server_with(media_delay: Option<Duration>) -> MockServer {
    let info = std::fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../testdata/vod/video_info.json"),
    )
    .unwrap();
    tauri::async_runtime::block_on(async {
        let s = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path(format!("/service/v2/videos/{VOD_NO}")))
            .respond_with(ResponseTemplate::new(200).set_body_raw(info, "application/json"))
            .mount(&s)
            .await;
        let mpd = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" xmlns:nvod="urn:naver:vod:2020">
  <Period>
    <AdaptationSet mimeType="video/mp4">
      <Representation id="{QUALITY}" bandwidth="1000" width="1280" height="720">
        <nvod:Label kind="resolution">720</nvod:Label>
        <BaseURL>{}{MEDIA_PATH}?_lsu_sa_=sig</BaseURL>
      </Representation>
    </AdaptationSet>
  </Period>
</MPD>"#,
            s.uri()
        );
        Mock::given(method("GET"))
            .and(path(format!(
                "/neonplayer/vodplay/v2/playback/{VOD_VIDEO_ID}"
            )))
            .respond_with(ResponseTemplate::new(200).set_body_raw(mpd, "application/dash+xml"))
            .mount(&s)
            .await;
        let media = match media_delay {
            None => Mock::given(method("GET"))
                .and(path(MEDIA_PATH))
                .respond_with(RangeBody((0..50_000u32).map(|i| i as u8).collect())),
            Some(d) => Mock::given(method("GET"))
                .and(path(MEDIA_PATH))
                .respond_with(ResponseTemplate::new(200).set_delay(d)),
        };
        media.mount(&s).await;
        s
    })
}

fn fixture_on(server: &MockServer) -> Fixture {
    let dir = TempDir::new().unwrap();
    let state = App::open_with(
        paths(dir.path()),
        client_config(server),
        None,
        chzzk_app_lib::tokio_handle(),
    )
    .unwrap();
    fixture_with(dir, state)
}

fn enqueue_body(no: u64, quality: &str, folder: Option<&Path>) -> Value {
    json!({ "req": {
        "url": format!("https://chzzk.naver.com/video/{no}"),
        "content": { "kind": "video", "videoNo": no },
        "title": "제목",
        "channelName": "채널",
        "channelId": null,
        "qualityId": quality,
        "qualityLabel": "720p",
        "expectedKind": "progressive",
        "folder": folder.map(|f| f.to_string_lossy().into_owned()),
        "fileName": "제목",
        "onExisting": "overwrite",
        "restart": false,
    } })
}

/// `running`에 머무는 작업 하나를 넣는다.
fn start_hanging_job(f: &Fixture) -> Value {
    let job = invoke(&f.main, "enqueue", enqueue_body(1, "720p", None)).unwrap();
    assert_eq!(job["status"], json!("running"));
    job
}

/// `slow_media_vod_server`의 영상을 넣어 `running`에 머무는 작업 하나를 만든다(로그인한 채널이 영상의 채널과 같아야 한다).
fn start_slow_vod_job(f: &Fixture) -> Value {
    let job = invoke(&f.main, "enqueue", enqueue_body(VOD_NO, QUALITY, None)).unwrap();
    assert_eq!(job["status"], json!("running"));
    job
}

fn stop_all(h: &AppHandle<MockRuntime>) {
    tauri::async_runtime::block_on(h.state::<App>().manager.quit(Duration::from_secs(3)));
}

/// close-requested payload를 모은다.
fn close_requests(h: &AppHandle<MockRuntime>) -> Arc<Mutex<Vec<Value>>> {
    let got = Arc::new(Mutex::new(Vec::new()));
    let seen = got.clone();
    h.listen_any(chzzk_app_lib::CLOSE_REQUESTED, move |e| {
        seen.lock()
            .unwrap()
            .push(serde_json::from_str(e.payload()).unwrap());
    });
    got
}

#[test]
fn every_command_is_wired() {
    // command_names.rs(AppManifest·capabilities)와 `generate_handler!` 목록이 같은지: 모든 이름을 main 창에서
    // 불러, ACL 거부(`not allowed`)도 처리기 없음(`Command … not found`)도 아니어야 한다. 인자 누락 오류는 괜찮다.
    let dir = TempDir::new().unwrap();
    let state = App::open(paths(dir.path()), None, chzzk_app_lib::tokio_handle()).unwrap();
    let f = fixture_full(dir, state, true);
    // `quit`이 `app.exit`(mock에서 패닉)를 부르지 않게 종료 중으로 둔다(두 번째 `quit`은 아무것도 안 한다).
    f.app.state::<Quitting>().0.store(true, Ordering::SeqCst);
    for name in COMMANDS {
        // 고르는 창을 여는 셋은 잘못된 인자로 역직렬화에서 멈춘다(실제 창이 뜨면 시험이 멈춘다).
        let body = match *name {
            "pick_folder" => json!({ "initial": 1 }),
            "relink_library_file" | "scan_library_folder" => json!({ "id": 1, "title": 1 }),
            _ => json!({}),
        };
        if let Err(e) = invoke(&f.main, name, body) {
            let text = e.to_string();
            assert!(!text.contains("not allowed"), "{name}: {text}");
            assert!(
                !text.contains(&format!("Command {name} not found")),
                "{name}: {text}"
            );
        }
    }
}

#[test]
fn pick_folder_keeps_its_js_argument_contract() {
    // F5-M0(DC-F5.6): 창 주입(`Window`)을 더해도 JS 인자 계약(`initial?`)과 ACL이 그대로인지만 본다. 실제 창을
    // 열지 않으려고 잘못된 `initial`만 보낸다. webview에서 온 호출의 `Window` 추출은 늘 성공하므로 이 시험은 부모
    // 창이 붙는지를 증명하지 않는다: 그것은 `commands::tests`의 소스 가드와 OwnerBlock 시험, 실기 VM-4·R-4가 본다.
    let f = fixture();
    for bad in [json!({ "initial": 1 }), json!({ "initial": ["/x"] })] {
        let e = invoke(&f.main, "pick_folder", bad).unwrap_err().to_string();
        assert!(!e.contains("not allowed"), "{e}");
        assert!(!e.contains("window"), "{e}");
        assert!(e.contains("initial"), "{e}");
    }
    // F5-M1(DC-F5.6·AC-F5-10): 선택 인자 `title` 하나만 늘었다. 잘못된 값은 창을 열기 전 역직렬화에서 거부되고
    // 오류가 그 인자 이름을 말한다(셸 상태 주입이 늘어도 ACL·처리기는 그대로).
    for bad in [
        json!({ "initial": null, "title": 1 }),
        json!({ "initial": "/x", "title": ["제목"] }),
        json!({ "title": { "t": "x" } }),
    ] {
        let e = invoke(&f.main, "pick_folder", bad).unwrap_err().to_string();
        assert!(!e.contains("not allowed"), "{e}");
        assert!(!e.contains("not found"), "{e}");
        assert!(!e.contains("state"), "{e}");
        assert!(e.contains("title"), "{e}");
    }
}

#[test]
fn library_commands_keep_their_js_argument_contract() {
    // 받은 기록 command 아홉의 인자 이름과 답의 모양. 고르는 창 둘은 잘못된 `title`만 보낸다.
    let f = fixture();
    assert_eq!(
        invoke(&f.main, "list_library", json!({})).unwrap(),
        json!([])
    );
    for stage in ["hold", "undo", "commit"] {
        assert_eq!(
            invoke(
                &f.main,
                "remove_library_record",
                json!({ "id": 9, "stage": stage })
            )
            .unwrap(),
            Value::Null
        );
    }
    let e = invoke(
        &f.main,
        "remove_library_record",
        json!({ "id": 9, "stage": "drop" }),
    )
    .unwrap_err()
    .to_string();
    assert!(e.contains("stage"), "{e}");
    assert_eq!(
        invoke(&f.main, "trash_library_files", json!({ "ids": [9] })).unwrap(),
        json!([{ "id": 9, "failure": "missing" }])
    );
    assert_eq!(
        invoke(&f.main, "check_library_files", json!({ "ids": [] })).unwrap(),
        json!([])
    );
    for name in ["open_library_file", "reveal_library_file"] {
        let e = invoke(&f.main, name, json!({ "id": 9 })).unwrap_err();
        assert_eq!(e["code"], json!("invalidInput"), "{name}");
    }
    for name in ["relink_library_file", "scan_library_folder"] {
        let e = invoke(&f.main, name, json!({ "id": 9, "title": 1 }))
            .unwrap_err()
            .to_string();
        assert!(!e.contains("not allowed"), "{name}: {e}");
        assert!(e.contains("title"), "{name}: {e}");
    }
    // 로그인을 쓰지 않는 빌드는 볼 채널이 없다(채널 목록 command와 같다)
    let e = invoke(
        &f.main,
        "link_channel_library",
        json!({ "channelId": "0".repeat(32) }),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("notLoggedIn"));
}

#[test]
fn open_app_folder_takes_camel_case_kind() {
    // 실제 폴더 창을 열지 않으려고 거부되는 값만 보낸다. 받는 값(`config`·`logs`·`downloads`)과 경로는
    // 셸 `App::folder_target` 테스트(crates/shell/tests/app.rs)가 본다.
    let f = fixture();
    for bad in [
        json!({}),
        json!({ "kind": "Config" }),
        json!({ "kind": "settings" }),
    ] {
        let e = invoke(&f.main, "open_app_folder", bad)
            .unwrap_err()
            .to_string();
        assert!(e.contains("kind"), "{e}");
    }
}

#[test]
fn main_window_may_listen_for_close_requested() {
    // D1은 프런트의 `listen("close-requested")`에 기댄다. capabilities의 `core:default`가 실제 ACL에서
    // `plugin:event|listen`을 허락하는지 본다(막히면 D1이 영영 뜨지 않는다).
    let f = fixture();
    invoke(
        &f.main,
        "plugin:event|listen",
        json!({ "event": "close-requested", "target": { "kind": "Any" }, "handler": 1 }),
    )
    .unwrap();
}

#[test]
fn subscribe_jobs_takes_an_on_event_channel() {
    let f = fixture();
    assert_eq!(
        invoke(
            &f.main,
            "subscribe_jobs",
            json!({ "onEvent": "__CHANNEL__:1" })
        )
        .unwrap(),
        json!([])
    );
    // 프런트는 `{ onEvent }`로 보낸다. 다른 이름은 받지 않는다.
    assert!(
        invoke(
            &f.main,
            "subscribe_jobs",
            json!({ "on_event": "__CHANNEL__:1" })
        )
        .is_err()
    );
}

#[test]
fn channel_sink_delivers_job_events_and_queues_completion_notice() {
    let server = vod_server();
    let mut f = fixture_on(&server);
    let events = Arc::new(Mutex::new(Vec::<Value>::new()));
    let sink_events = events.clone();
    let channel = Channel::new(move |body| {
        sink_events
            .lock()
            .unwrap()
            .push(body.deserialize::<Value>().unwrap());
        Ok(())
    });
    let notifier = f.app.state::<Notifier>().inner().clone();
    let state = f.app.state::<App>();
    assert_eq!(
        state
            .manager
            .subscribe(Box::new(ChannelSink::new(channel, notifier))),
        vec![]
    );
    let folder = f.dir.path().join("out");
    std::fs::create_dir_all(&folder).unwrap();
    let job = invoke(
        &f.main,
        "enqueue",
        enqueue_body(VOD_NO, QUALITY, Some(&folder)),
    )
    .unwrap();

    let deadline = Instant::now() + Duration::from_secs(20);
    let completed =
        |e: &Value| e["type"] == json!("status") && e["job"]["status"] == json!("completed");
    while !events.lock().unwrap().iter().any(completed) {
        assert!(
            Instant::now() < deadline,
            "완료되지 않음: {:?}",
            events.lock().unwrap()
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    let got = events.lock().unwrap().clone();
    assert_eq!(got[0]["type"], json!("added"));
    assert_eq!(got[0]["job"]["id"], job["id"]);
    assert!(
        got.iter()
            .any(|e| e["type"] == json!("status") && e["job"]["status"] == json!("running")),
        "{got:?}"
    );
    assert!(
        got.iter()
            .all(|e| e["type"] != json!("status") || e["job"]["id"] == job["id"])
    );
    // 완료 제목이 알림 큐에 들어간다(OS 알림은 spawn_notifier 태스크가 띄운다). 완료 하나에 한 번.
    assert_eq!(
        f.notify_rx.try_recv().ok(),
        Some(Notice::Completed("제목".into()))
    );
    assert!(f.notify_rx.try_recv().is_err());
}

/// 받은 기록이 바뀌면 main 창이 알고, 끝난 작업의 파일을 확인한 것은 완료 알림이 되지 않는다.
#[test]
fn library_changes_reach_the_page_and_file_checks_do_not_notify() {
    let server = vod_server();
    let mut f = fixture_on(&server);
    let events = Arc::new(Mutex::new(Vec::<Value>::new()));
    let sink_events = events.clone();
    let channel = Channel::new(move |body| {
        sink_events
            .lock()
            .unwrap()
            .push(body.deserialize::<Value>().unwrap());
        Ok(())
    });
    let changed = Arc::new(AtomicUsize::new(0));
    let seen = changed.clone();
    f.main.listen(chzzk_app_lib::LIBRARY_CHANGED, move |_| {
        seen.fetch_add(1, Ordering::SeqCst);
    });
    let notifier = f.app.state::<Notifier>().inner().clone();
    let state = f.app.state::<App>();
    chzzk_app_lib::watch_library(f.app.handle(), &state);
    state
        .manager
        .subscribe(Box::new(ChannelSink::new(channel, notifier)));
    let folder = f.dir.path().join("out");
    std::fs::create_dir_all(&folder).unwrap();
    invoke(
        &f.main,
        "enqueue",
        enqueue_body(VOD_NO, QUALITY, Some(&folder)),
    )
    .unwrap();
    let wait = |what: &str, done: &dyn Fn() -> bool| {
        let deadline = Instant::now() + Duration::from_secs(20);
        while !done() {
            assert!(Instant::now() < deadline, "{what}");
            std::thread::sleep(Duration::from_millis(20));
        }
    };
    wait("완료 알림", &|| changed.load(Ordering::SeqCst) == 1);
    let list = invoke(&f.main, "list_library", json!({})).unwrap();
    let id = list[0]["id"].clone();
    assert!(f.notify_rx.blocking_recv().is_some());

    let check = |want: &str| {
        let got = invoke(&f.main, "check_library_files", json!({ "ids": [id] })).unwrap();
        assert_eq!(got, json!([{ "id": id, "state": want }]));
    };
    check("present");
    events.lock().unwrap().clear();
    std::fs::remove_file(list[0]["output"].as_str().unwrap()).unwrap();
    check("missing");
    let got = events.lock().unwrap().clone();
    assert_eq!(got.len(), 1, "{got:?}");
    assert_eq!(got[0]["job"]["missing"], json!(true));
    assert!(f.notify_rx.try_recv().is_err(), "파일 확인은 완료가 아니다");
    assert_eq!(changed.load(Ordering::SeqCst), 1);

    invoke(
        &f.main,
        "remove_library_record",
        json!({ "id": id, "stage": "hold" }),
    )
    .unwrap();
    wait("지움", &|| changed.load(Ordering::SeqCst) == 2);
    assert_eq!(
        invoke(&f.main, "list_library", json!({})).unwrap(),
        json!([])
    );
}

#[test]
fn channel_sink_reports_a_closed_channel() {
    // 웹뷰가 사라져 Channel 전송이 실패하면 `false`(매니저가 구독자를 지운다).
    let (notifier, _rx) = Notifier::new();
    let sink = ChannelSink::new(
        Channel::new(|_| Err(tauri::Error::WindowNotFound)),
        notifier,
    );
    assert!(!sink.send(chzzk_shell::dto::JobEvent::Removed {
        id: chzzk_shell::JobId(1)
    }));
}

#[test]
fn close_is_not_guarded_without_running_jobs() {
    let f = fixture();
    let h = f.app.handle();
    let asked = close_requests(h);
    assert!(!guard_close(h));
    assert!(asked.lock().unwrap().is_empty());
}

/// 예약만 남은 채 닫기(f7 DC-F7.8, AC-F7-14): 받는 중 0 + 아직 시각 안 온 예약 1 → 막고 D1 예약 판(`running` 0·`scheduled` 1).
/// 예약을 [지금 받기]로 풀어 받는 중이 되면 보통 D1(수 둘 다 실린다). 놓친 예약만 남으면(paused) 묻지 않는다.
#[test]
fn close_is_guarded_while_a_schedule_waits() {
    let f = fixture();
    let h = f.app.handle();
    let asked = close_requests(h);
    let mut body = enqueue_body(1, "720p", None);
    body["req"]["scheduledAt"] = json!(chzzk_shell::jobs::now_secs() + 3 * 3600);
    let job = invoke(&f.main, "enqueue", body).unwrap();
    assert_eq!(job["status"], json!("queued"));
    assert!(guard_close(h));
    assert_eq!(
        *asked.lock().unwrap(),
        vec![json!({ "running": 0, "scheduled": 1 })]
    );
    // 예약을 지우면(일시정지 = 예약 지움, 놓친 예약과 같은 paused) 받는 중도 예약도 없어 묻지 않는다
    invoke(&f.main, "pause_job", json!({ "id": job["id"] })).unwrap();
    assert!(!guard_close(h));
    assert_eq!(asked.lock().unwrap().len(), 1);
}

#[test]
fn close_is_guarded_while_a_job_runs() {
    let server = hanging_server();
    let f = fixture_on(&server);
    start_hanging_job(&f);
    let h = f.app.handle();
    let asked = close_requests(h);
    assert!(guard_close(h));
    assert_eq!(
        *asked.lock().unwrap(),
        vec![json!({ "running": 1, "scheduled": 0 })]
    );
    stop_all(h);
}

#[test]
fn quit_menu_is_guarded_while_a_job_runs() {
    // macOS 메뉴·Cmd+Q의 종료는 `request_quit`으로 온다(구현 중 변경 52). 받는 중이면 D1을 띄우고 끝내지 않는다.
    // (끝내는 쪽 `app.exit`은 mock 런타임이 패닉하므로 막히는 가지만 본다. 작업이 없으면 `close_decision`이
    // `Allow`인 것은 lib.rs 단위 테스트가 본다.)
    let server = hanging_server();
    let f = fixture_on(&server);
    start_hanging_job(&f);
    let h = f.app.handle();
    let asked = close_requests(h);
    assert!(!request_quit(h));
    assert_eq!(
        *asked.lock().unwrap(),
        vec![json!({ "running": 1, "scheduled": 0 })]
    );
    // 종료 중에도 끝내지 않는다(D1 없이 조용히).
    h.state::<Quitting>().0.store(true, Ordering::SeqCst);
    assert!(!request_quit(h));
    assert_eq!(asked.lock().unwrap().len(), 1);
    stop_all(h);
}

#[test]
fn quit_runs_once_and_blocks_close_silently_meanwhile() {
    let server = hanging_server();
    let f = fixture_on(&server);
    let job = start_hanging_job(&f);
    let h = f.app.handle();
    let asked = close_requests(h);
    // 첫 `quit`이 3초 대기 중이라고 둔다.
    h.state::<Quitting>().0.store(true, Ordering::SeqCst);
    // 두 번째 `quit`은 아무것도 하지 않는다(작업을 `interrupted`로 앞질러 저장하지 않는다).
    let again =
        tauri::async_runtime::block_on(begin_quit(&h.state::<App>(), &h.state::<Quitting>()));
    assert!(!again);
    let list = invoke(&f.main, "list_jobs", json!({})).unwrap();
    assert_eq!(list[0]["id"], job["id"]);
    assert_eq!(list[0]["status"], json!("running"));
    // IPC `quit`도 같다(`app.exit`을 부르면 mock 런타임이 패닉한다).
    assert_eq!(invoke(&f.main, "quit", json!({})).unwrap(), Value::Null);
    // 종료 중의 창 닫기·Cmd+Q는 D1 없이 막는다(`quit`이 저장을 마치고 직접 끝낸다).
    assert!(guard_close(h));
    assert!(asked.lock().unwrap().is_empty());
    stop_all(h);
}

/// mock 이벤트 루프(`App::run_return`)를 돌리고 `drive`를 다른 스레드에서 실행한다. 루프가 끝나면 `drive`의 결과.
/// `drive`는 루프가 받은 `ExitRequested { code: None }` 수를 본다(mock은 막지 않은 닫기 바로 뒤에 보낸다).
/// main 창은 루프가 설정(`tauri.conf.json`)대로 만든다. 루프가 30초 안에 끝나지 않으면(닫기·종료가 잘못 막힘)
/// 프로세스를 끝낸다.
///
/// 한 번에 하나만 돈다: Tauri가 macOS 개발 빌드의 `Ready`에서 Dock 아이콘을 AppKit으로 그리는데, 루프 두 개가
/// 테스트 스레드에서 동시에 그리면 AppKit이 죽는다(SIGTRAP, 실측).
fn run_loop<T: Send + 'static>(
    state: App,
    drive: impl FnOnce(AppHandle<MockRuntime>, WebviewWindow<MockRuntime>, Arc<AtomicUsize>) -> T
    + Send
    + 'static,
) -> T {
    static ONE_LOOP: Mutex<()> = Mutex::new(());
    let _one = ONE_LOOP.lock().unwrap_or_else(|e| e.into_inner());
    let (app, _rx, _io) = mock_app(state, false, false);
    let h = app.handle().clone();
    let exits = Arc::new(AtomicUsize::new(0));
    let seen_exits = exits.clone();
    let done = Arc::new(AtomicBool::new(false));
    let watch = done.clone();
    std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(30);
        while Instant::now() < deadline {
            if watch.load(Ordering::SeqCst) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        eprintln!("mock 이벤트 루프가 끝나지 않음: 창 닫기·앱 종료가 막혀 있다");
        std::process::exit(2);
    });
    let driver = std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(5);
        let main = loop {
            if let Some(w) = h.get_webview_window("main") {
                break w;
            }
            assert!(Instant::now() < deadline, "main 창이 생기지 않음");
            std::thread::sleep(Duration::from_millis(10));
        };
        drive(h, main, exits)
    });
    app.run_return(move |h, e| {
        if matches!(e, tauri::RunEvent::ExitRequested { code: None, .. }) {
            seen_exits.fetch_add(1, Ordering::SeqCst);
        }
        on_run_event(h, e)
    });
    done.store(true, Ordering::SeqCst);
    driver.join().unwrap()
}

#[test]
fn closing_the_main_window_exits_without_running_jobs() {
    let dir = TempDir::new().unwrap();
    let state = App::open(paths(dir.path()), None, chzzk_app_lib::tokio_handle()).unwrap();
    let exits = run_loop(state, |_, main, exits| {
        main.close().unwrap();
        exits
    });
    assert_eq!(exits.load(Ordering::SeqCst), 1);
}

#[test]
fn closing_the_main_window_is_blocked_while_downloading() {
    let server = hanging_server();
    let dir = TempDir::new().unwrap();
    let state = App::open_with(
        paths(dir.path()),
        client_config(&server),
        None,
        chzzk_app_lib::tokio_handle(),
    )
    .unwrap();
    let (exits_while_running, asked) = run_loop(state, |h, main, exits| {
        let req = serde_json::from_value(enqueue_body(1, "720p", None)["req"].clone()).unwrap();
        let job = chzzk_app_lib::tokio_handle()
            .block_on(h.state::<App>().enqueue(req))
            .unwrap();
        assert_eq!(job.status, chzzk_shell::dto::JobStatus::Running);
        let asked = close_requests(&h);
        main.close().unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        while asked.lock().unwrap().is_empty() {
            assert!(Instant::now() < deadline, "close-requested가 오지 않음");
            std::thread::sleep(Duration::from_millis(10));
        }
        // 닫기를 막았으면 mock은 창을 지우지 않고 종료 요청도 보내지 않는다.
        let exits_while_running = exits.load(Ordering::SeqCst);
        if exits_while_running != 0 {
            // mock이 창을 이미 지워 루프를 끝낼 방법이 없다: 이유를 남기고 바로 끝낸다.
            eprintln!("받는 중인데 main 창 닫기를 막지 않았다");
            std::process::exit(1);
        }
        let asked = asked.lock().unwrap().clone();
        // 작업을 멈추면 닫힌다. mock 런타임은 `Destroyed` 창 이벤트를 보내지 않아 Tauri 쪽 창 목록에 main이
        // 남으므로, "창이 없어진 뒤의 종료 요청은 막지 않는다"(`close_decision`의 `has_main`)는 여기서 재현하지
        // 못하고 lib.rs 단위 테스트가 본다.
        stop_all(&h);
        main.destroy().unwrap();
        (exits_while_running, asked)
    });
    assert_eq!(
        exits_while_running, 0,
        "받는 중인데 main 창 닫기를 막지 않았다"
    );
    assert_eq!(asked, vec![json!({ "running": 1, "scheduled": 0 })]);
}

#[test]
fn channel_sink_queues_failure_notice() {
    // 영상 정보가 404면 작업이 실패한다. 실패도 알림 큐에 한 번 들어간다(47, §16 알림을 실패로 넓힘).
    let server = tauri::async_runtime::block_on(async {
        let s = MockServer::start().await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(404))
            .mount(&s)
            .await;
        s
    });
    let mut f = fixture_on(&server);
    let notifier = f.app.state::<Notifier>().inner().clone();
    let failed = Arc::new(AtomicBool::new(false));
    let seen = failed.clone();
    let channel = Channel::new(move |body| {
        let e = body.deserialize::<Value>().unwrap();
        if e["type"] == json!("status") && e["job"]["status"] == json!("failed") {
            seen.store(true, Ordering::SeqCst);
        }
        Ok(())
    });
    f.app
        .state::<App>()
        .manager
        .subscribe(Box::new(ChannelSink::new(channel, notifier)));
    invoke(&f.main, "enqueue", enqueue_body(VOD_NO, QUALITY, None)).unwrap();
    let deadline = Instant::now() + Duration::from_secs(20);
    while !failed.load(Ordering::SeqCst) {
        assert!(Instant::now() < deadline, "실패하지 않음");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(
        f.notify_rx.try_recv().ok(),
        Some(Notice::Failed("제목".into()))
    );
    assert!(f.notify_rx.try_recv().is_err());
}

#[test]
fn second_instance_does_not_reveal_the_window_of_a_failed_startup() {
    // 시작에 실패하면 상태를 manage하지 않고 main 창을 숨긴다(38(바)). 두 번째 실행이 그 빈 창을 꺼내면 안 된다.
    let app = mock_builder()
        .invoke_handler(handler())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    assert!(!focus_main(app.handle()));
    // 상태가 있으면 꺼낸다.
    let f = fixture();
    assert!(focus_main(f.app.handle()));
}

/// 완료 OS 알림 지우기(UI 개편 DC-63 ⑤, 개정 16): main 창이 포커스를 얻으면 알림 플러그인의 지우기를 부른다.
/// 플러그인이 없는 앱(시험 앱)에서는 아무것도 하지 않는다. 실제로 닫히는 것은 Linux·BSD뿐이다(플러그인 사실, platform.md §9.1).
/// 알림을 누르면(Linux의 `default` 동작) main 창을 앞으로 가져온다.
#[test]
fn focus_clears_completed_notifications_and_a_click_brings_the_window_forward() {
    let f = fixture();
    assert!(
        !clear_completed_notifications(f.app.handle()),
        "플러그인 없음"
    );
    assert!(on_notification_action(f.app.handle()));

    let dir = TempDir::new().unwrap();
    let state = App::open(paths(dir.path()), None, chzzk_app_lib::tokio_handle()).unwrap();
    let app = mock_builder()
        .plugin(tauri_plugin_notification::init())
        .manage(state)
        .invoke_handler(handler())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    assert!(clear_completed_notifications(app.handle()));
    // 얻음은 지우기를 띄우고(로그인이 없어 틱은 없음), 잃음·다른 창은 지우지 않는다(F4-M2 리뷰 D1)
    assert_eq!(
        on_window_focus(app.handle(), "main", true),
        FocusOutcome {
            cleared: true,
            ticked: false
        }
    );
    assert_eq!(
        on_window_focus(app.handle(), "main", false),
        FocusOutcome::default()
    );
    assert_eq!(
        on_window_focus(app.handle(), "other", true),
        FocusOutcome::default()
    );
    // 플러그인이 없는 앱은 지우기를 띄우지 않는다
    assert!(!on_window_focus(f.app.handle(), "main", true).cleared);
}

// ---------------------------------------------------------------------------
// 로그인(Phase 3b A2): AuthGate·auth command·auth-changed
// ---------------------------------------------------------------------------

/// 로그인한 채널: 영상 fixture(`testdata/vod`)의 채널과 같다(본인 영상 검사를 통과한다)
const CH: &str = "000000000000000000000000000000b2";

/// Worker 서버. `start`가 있으면 `/auth/start`가 그 상태로 답한다(201이면 로그인 시작 본문, 그 밖에는 HTML 오류).
fn worker_server(start: Option<u16>) -> MockServer {
    tauri::async_runtime::block_on(async {
        let s = MockServer::start().await;
        if let Some(status) = start {
            let resp = if status == 201 {
                ResponseTemplate::new(201).set_body_raw(start_body(&s.uri()), "application/json")
            } else {
                ResponseTemplate::new(status).set_body_raw("<html>", "text/html")
            };
            Mock::given(method("POST"))
                .and(path("/auth/start"))
                .respond_with(resp)
                .mount(&s)
                .await;
        }
        s
    })
}

fn start_body(origin: &str) -> String {
    json!({
        "loginUrl": format!("{origin}/auth/login/{}", "H".repeat(22)),
        "expiresAt": "2030-01-01T00:10:00.000Z",
    })
    .to_string()
}

fn fixture_auth(worker: &MockServer) -> Fixture {
    let dir = TempDir::new().unwrap();
    let state = App::open_with_auth(
        paths(dir.path()),
        chzzk_core::ClientConfig::default(),
        None,
        chzzk_app_lib::tokio_handle(),
        AuthSetup::Enabled {
            base: WorkerBase::parse(&worker.uri()).unwrap(),
            app_version: "0.1.0".into(),
        },
    )
    .unwrap();
    fixture_with(dir, state)
}

fn save_session(dir: &Path, worker: &MockServer) {
    save_session_at(dir, worker, time::Duration::hours(1));
}

/// `verified_ago` 전에 확인한 세션을 저장한다(access는 확인 24시간 뒤, refresh는 30일 뒤까지)
fn save_session_at(dir: &Path, worker: &MockServer, verified_ago: time::Duration) {
    let verified = time::OffsetDateTime::now_utc() - verified_ago;
    std::fs::create_dir_all(dir.join("config")).unwrap();
    SessionStore::new(
        dir.join("config"),
        &WorkerBase::parse(&worker.uri()).unwrap(),
    )
    .save(&StoredSession {
        channel_id: CH.into(),
        channel_name: "채널".into(),
        is_admin: false,
        access_token: chzzk_core::Secret::new(format!("cda_{}", "A".repeat(43))),
        access_expires_at: verified + time::Duration::hours(24),
        refresh_token: chzzk_core::Secret::new(format!("cdr_{}", "B".repeat(43))),
        refresh_expires_at: verified + time::Duration::days(30),
        verified_at: verified,
        delegated_channels: vec![],
    })
    .unwrap();
}

/// `/auth/refresh`가 Worker 형식 JSON 오류로 답하는 서버(재시도 묶음을 타지 않는 즉시 판정, 구현 중 변경 53 (가))
fn refresh_server(status: u16, code: &str) -> MockServer {
    tauri::async_runtime::block_on(async {
        let s = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/auth/refresh"))
            .respond_with(
                ResponseTemplate::new(status)
                    .set_body_raw(json!({ "code": code }).to_string(), "application/json"),
            )
            .mount(&s)
            .await;
        s
    })
}

fn refresh_count(s: &MockServer) -> usize {
    tauri::async_runtime::block_on(s.received_requests())
        .unwrap_or_default()
        .iter()
        .filter(|r| r.url.path() == "/auth/refresh")
        .count()
}

fn open_auth_app(dir: &Path, worker: &MockServer) -> App {
    App::open_with_auth(
        paths(dir),
        chzzk_core::ClientConfig::default(),
        None,
        chzzk_app_lib::tokio_handle(),
        AuthSetup::Enabled {
            base: WorkerBase::parse(&worker.uri()).unwrap(),
            app_version: "0.1.0".into(),
        },
    )
    .unwrap()
}

fn wait_until(what: &str, secs: u64, pred: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(secs);
    while !pred() {
        assert!(Instant::now() < deadline, "{what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn disabled_json() -> Value {
    json!({"state":"disabled","channelId":null,"channelName":null,"reason":null,
           "pending":null,"offline":null,"verifiedAt":null,"canReconnect":false,"isAdmin":false,
           "delegatedChannels":[],"delegationsCheckedAt":null})
}

#[test]
fn open_commands_are_known_commands() {
    for c in chzzk_shell::gate::OPEN_COMMANDS {
        assert!(COMMANDS.contains(c), "{c}");
    }
}

/// 예약 받기(f7 DC-F7.1·F7.4·F7.5·F7.14, AC-F7-04·05·16): enqueue의 `scheduledAt`이 작업 DTO에 실리고 시각 전에는 시작하지
/// 않는다. [지금 받기](`start_scheduled_now`)는 예약을 지우고 곧바로 시작한다. 예약 없는 작업·늦게 온 두 번째 호출은 아무것도
/// 하지 않고, 없는 작업은 jobNotFound다. 로그인 gate 뒤라 로그아웃 상태에서는 notLoggedIn이다(위 gate 수 41)
#[test]
fn start_scheduled_now_starts_a_scheduled_job() {
    let f = fixture();
    let far = chzzk_shell::jobs::now_secs() + 3 * 3600;
    let mut body = enqueue_body(1, "720p", None);
    body["req"]["scheduledAt"] = json!(far);
    let job = invoke(&f.main, "enqueue", body).unwrap();
    assert_eq!(job["status"], json!("queued"));
    assert_eq!(job["scheduledAt"], json!(far));
    let id = job["id"].clone();
    // 예약 없는 enqueue는 scheduledAt이 null이고 바로 시작한다(다른 영상)
    let mut body2 = enqueue_body(2, "720p", None);
    body2["req"]["fileName"] = json!("제목 2");
    let plain = invoke(&f.main, "enqueue", body2).unwrap();
    assert_eq!(plain["scheduledAt"], Value::Null);
    assert_eq!(plain["status"], json!("running"));
    // 예약 없는 작업에는 아무것도 하지 않는다
    invoke(&f.main, "start_scheduled_now", json!({ "id": plain["id"] })).unwrap();
    assert_eq!(
        invoke(&f.main, "start_scheduled_now", json!({ "id": id })).unwrap(),
        Value::Null
    );
    let list = invoke(&f.main, "list_jobs", json!({})).unwrap();
    let row = list
        .as_array()
        .unwrap()
        .iter()
        .find(|j| j["id"] == id)
        .unwrap()
        .clone();
    assert_eq!(row["status"], json!("running"));
    assert_eq!(row["scheduledAt"], Value::Null);
    // 두 번째 호출(늦게 그려진 단추)은 아무것도 하지 않는다
    invoke(&f.main, "start_scheduled_now", json!({ "id": id })).unwrap();
    let e = invoke(&f.main, "start_scheduled_now", json!({ "id": 999 })).unwrap_err();
    assert_eq!(e["code"], json!("jobNotFound"));
    stop_all(f.app.handle());
}

/// 현지 오프셋(f7 DC-F7.10·F7.14, AC-F7-16): 로그인 전에도 부르고(허용 목록), 정수 분만 받으며, 범위 밖은 invalidInput이다.
#[test]
fn set_local_offset_is_open_and_checks_its_argument() {
    let worker = worker_server(None);
    let f = fixture_auth(&worker);
    assert_eq!(
        invoke(&f.main, "set_local_offset", json!({ "minutes": 540 })).unwrap(),
        Value::Null
    );
    invoke(&f.main, "set_local_offset", json!({ "minutes": -300 })).unwrap();
    let e = invoke(&f.main, "set_local_offset", json!({ "minutes": 2000 })).unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));
    for bad in [
        json!({}),
        json!({ "minutes": "540" }),
        json!({ "minutes": 1.5 }),
    ] {
        let e = invoke(&f.main, "set_local_offset", bad)
            .unwrap_err()
            .to_string();
        assert!(!e.contains("not allowed"), "{e}");
        assert!(e.contains("minutes"), "{e}");
    }
}

#[test]
fn gated_commands_reject_before_sign_in() {
    let worker = worker_server(None);
    let f = fixture_auth(&worker);
    let want = serde_json::to_value(AppError::not_logged_in()).unwrap();
    let mut n = 0;
    for name in COMMANDS {
        if chzzk_shell::gate::is_open(name) {
            continue;
        }
        n += 1;
        // 인자가 없어도(역직렬화 전) 같은 거부여야 한다
        let e = invoke(&f.main, name, json!({})).unwrap_err();
        assert_eq!(e, want, "{name}");
    }
    assert_eq!(n, 61); // 웹에서 연 채널·초대 취소(ADR-1001)·파일 끌어내기 둘 · 받은 기록 아홉(channel-library.md CL-5, 휴지통으로 보내기 포함) · 채팅 command 셋(④-4)·파일 이름 규칙 미리보기·미리보기 셋(PV-3)·크래시 보고 결정·보낼 내용 미리 보기(f2)·B6 확인(f1)·끝난 뒤 동작 다섯(f6, 작업 command와 같은 gate)·예약 [지금 받기](f7 DC-F7.14)·예전 설정 [나중에]·같은 이름 파일 열기(UI 개편 M18)·채널 목록 넷(CL-2)도 허용 목록 밖이다
}

/// 앱 상태가 없을 때(시작 실패, worker.md 구현 중 변경 55): 허용 목록 밖은 처리기 전에 notLoggedIn(fail closed)
#[test]
fn gate_without_app_state_fails_closed() {
    let (notifier, _rx) = Notifier::new();
    let app = mock_builder()
        .manage(Quitting::default())
        .manage(notifier)
        .manage(AuthIoState(Arc::new(RecordingIo::default())))
        .invoke_handler(handler())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let main = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let want = serde_json::to_value(AppError::not_logged_in()).unwrap();
    let mut n = 0;
    for name in COMMANDS {
        if chzzk_shell::gate::is_open(name) {
            continue;
        }
        n += 1;
        assert_eq!(invoke(&main, name, json!({})).unwrap_err(), want, "{name}");
    }
    assert_eq!(n, 61); // 웹에서 연 채널·초대 취소(ADR-1001)·파일 끌어내기 둘 · 받은 기록 아홉(channel-library.md CL-5, 휴지통으로 보내기 포함) · 채팅 command 셋(④-4)·파일 이름 규칙 미리보기·미리보기 셋(PV-3)·크래시 보고 결정·보낼 내용 미리 보기(f2)·B6 확인(f1)·끝난 뒤 동작 다섯(f6, 작업 command와 같은 gate)·예약 [지금 받기](f7 DC-F7.14)·예전 설정 [나중에]·같은 이름 파일 열기(UI 개편 M18)·채널 목록 넷(CL-2)도 허용 목록 밖이다
    // 허용 목록은 게이트를 지나 처리기로 간다(상태가 없어 처리기 쪽 오류일 수는 있어도 notLoggedIn은 아니다)
    for name in ["app_info", "auth_status", "list_jobs"] {
        if let Err(e) = invoke(&main, name, json!({})) {
            assert_ne!(e, want, "{name}");
        }
    }
}

#[test]
fn open_commands_work_while_signed_out() {
    let worker = worker_server(None);
    let f = fixture_auth(&worker);
    assert_eq!(
        invoke(&f.main, "app_info", json!({})).unwrap()["features"]["auth"],
        json!(true)
    );
    assert_eq!(
        invoke(&f.main, "auth_status", json!({})).unwrap(),
        json!({"state":"signedOut","channelId":null,"channelName":null,"reason":null,
               "pending":null,"offline":null,"verifiedAt":null,"canReconnect":false,"isAdmin":false,
           "delegatedChannels":[],"delegationsCheckedAt":null})
    );
    assert_eq!(invoke(&f.main, "list_jobs", json!({})).unwrap(), json!([]));
    invoke(&f.main, "frontend_ready", probe(true)).unwrap();
}

#[test]
fn signed_in_session_opens_the_gate() {
    let worker = worker_server(None);
    let dir = TempDir::new().unwrap();
    save_session(dir.path(), &worker);
    let state = App::open_with_auth(
        paths(dir.path()),
        chzzk_core::ClientConfig::default(),
        None,
        chzzk_app_lib::tokio_handle(),
        AuthSetup::Enabled {
            base: WorkerBase::parse(&worker.uri()).unwrap(),
            app_version: "0.1.0".into(),
        },
    )
    .unwrap();
    let f = fixture_with(dir, state);
    invoke(&f.main, "get_settings", json!({})).unwrap();
    assert_eq!(
        invoke(&f.main, "auth_status", json!({})).unwrap()["state"],
        json!("signedIn")
    );
}

#[test]
fn disabled_build_reports_disabled() {
    let f = fixture();
    assert_eq!(
        invoke(&f.main, "auth_status", json!({})).unwrap(),
        disabled_json()
    );
    assert_eq!(
        invoke(&f.main, "app_info", json!({})).unwrap()["features"]["auth"],
        json!(false)
    );
    assert_eq!(
        invoke(&f.main, "auth_reopen", json!({})).unwrap(),
        json!(false)
    );
    assert_eq!(
        invoke(&f.main, "auth_login", json!({})).unwrap()["state"],
        json!("disabled")
    );
    assert!(f.io.opened.lock().unwrap().is_empty());
}

#[test]
fn auth_login_opens_the_login_url_through_auth_io() {
    let worker2 = worker_server(Some(201));
    let f = fixture_auth(&worker2);
    let url = format!("{}/auth/login/{}", worker2.uri(), "H".repeat(22));
    let st = invoke(&f.main, "auth_login", json!({})).unwrap();
    assert_eq!(st["state"], json!("pending"));
    assert!(st["pending"].get("userCode").is_none());
    assert!(st["pending"]["expiresAt"].is_number());
    assert_eq!(*f.io.opened.lock().unwrap(), vec![url.clone()]);
    assert_eq!(
        invoke(&f.main, "auth_copy_login_url", json!({})).unwrap(),
        json!(true)
    );
    assert_eq!(*f.io.copied.lock().unwrap(), vec![url]);
    assert_eq!(
        invoke(&f.main, "auth_cancel", json!({})).unwrap()["state"],
        json!("signedOut")
    );
}

#[test]
fn auth_changed_is_emitted_to_the_main_window() {
    let worker = worker_server(Some(503));
    let f = fixture_auth(&worker);
    // main 창을 겨눈 이벤트만 받는 수신기와, 다른 창의 수신기(emit_to("main")이면 아무것도 받지 않는다)
    let got: Arc<Mutex<Vec<Value>>> = Arc::default();
    let seen = got.clone();
    f.main.listen(AUTH_CHANGED, move |e| {
        seen.lock()
            .unwrap()
            .push(serde_json::from_str(e.payload()).unwrap());
    });
    let other = WebviewWindowBuilder::new(&f.app, "other", Default::default())
        .build()
        .unwrap();
    let leaked = Arc::new(AtomicUsize::new(0));
    let l = leaked.clone();
    other.listen(AUTH_CHANGED, move |_| {
        l.fetch_add(1, Ordering::SeqCst);
    });
    let auth = f.app.state::<App>().auth.clone().unwrap();
    spawn_auth_tasks(f.app.handle().clone(), auth);
    let wait = |pred: &dyn Fn(&[Value]) -> bool| {
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            if pred(&got.lock().unwrap()) {
                return;
            }
            assert!(
                Instant::now() < deadline,
                "auth-changed가 오지 않음: {:?}",
                got.lock().unwrap()
            );
            std::thread::sleep(Duration::from_millis(20));
        }
    };
    // 처음 상태가 먼저 간다(구현 중 변경 54 (가) "시작 때 한 번")
    wait(&|g| !g.is_empty());
    assert_eq!(got.lock().unwrap()[0]["state"], json!("signedOut"));
    let st = invoke(&f.main, "auth_login", json!({})).unwrap();
    assert_eq!(st["state"], json!("error"));
    assert_eq!(st["reason"], json!("network"));
    wait(&|g| g.iter().any(|p| p["state"] == json!("error")));
    assert_eq!(
        leaked.load(Ordering::SeqCst),
        0,
        "다른 창에는 보내지 않는다"
    );
}

/// main 창 포커스 → `tick(Focus)` → refresh(구현 중 변경 56 (다), 65). 갱신 예정이 지난 세션이어야 나간다.
#[test]
fn focus_on_the_main_window_ticks_auth() {
    let worker = refresh_server(401, "session_revoked");
    let dir = TempDir::new().unwrap();
    save_session_at(dir.path(), &worker, time::Duration::hours(25));
    let state = open_auth_app(dir.path(), &worker);
    let f = fixture_with(dir, state);
    // spawn_auth_tasks를 부르지 않는다(시작 refresh가 먼저 시도 시각을 채우지 않게)
    assert!(!on_window_focus(f.app.handle(), "main", false).ticked);
    assert!(!on_window_focus(f.app.handle(), "other", true).ticked);
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(refresh_count(&worker), 0);

    assert!(on_window_focus(f.app.handle(), "main", true).ticked);
    wait_until("포커스 refresh", 5, || refresh_count(&worker) == 1);
    wait_until("expired", 5, || {
        invoke(&f.main, "auth_status", json!({})).unwrap()["state"] == json!("expired")
    });
    assert_eq!(
        invoke(&f.main, "auth_status", json!({})).unwrap()["reason"],
        json!("revoked")
    );
    let want = serde_json::to_value(AppError::not_logged_in()).unwrap();
    assert_eq!(
        invoke(&f.main, "get_settings", json!({})).unwrap_err(),
        want
    );
}

/// main 창의 포커스 변화는 얻음·잃음 모두 `window-focus`로 main 창에만 간다(macOS 비활성 창 표시).
#[test]
fn window_focus_event_is_sent_to_main_for_both_states() {
    let f = fixture();
    let got: Arc<Mutex<Vec<Value>>> = Arc::default();
    let seen = got.clone();
    f.main.listen(WINDOW_FOCUS, move |e| {
        seen.lock()
            .unwrap()
            .push(serde_json::from_str(e.payload()).unwrap());
    });
    let other = WebviewWindowBuilder::new(&f.app, "other", Default::default())
        .build()
        .unwrap();
    let leaked = Arc::new(AtomicUsize::new(0));
    let l = leaked.clone();
    other.listen(WINDOW_FOCUS, move |_| {
        l.fetch_add(1, Ordering::SeqCst);
    });

    // 로그인을 쓰지 않는 빌드라 틱은 없고(false), 이벤트만 간다
    assert!(!on_window_focus(f.app.handle(), "main", true).ticked);
    assert!(!on_window_focus(f.app.handle(), "main", false).ticked);
    // main이 아닌 창의 포커스는 보내지 않는다
    assert!(!on_window_focus(f.app.handle(), "other", true).ticked);
    assert!(!on_window_focus(f.app.handle(), "other", false).ticked);

    wait_until("window-focus 두 번", 2, || got.lock().unwrap().len() == 2);
    assert_eq!(
        *got.lock().unwrap(),
        vec![json!({"focused": true}), json!({"focused": false})]
    );
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(
        got.lock().unwrap().len(),
        2,
        "다른 창의 포커스는 보내지 않는다"
    );
    assert_eq!(
        leaked.load(Ordering::SeqCst),
        0,
        "다른 창에는 보내지 않는다"
    );
}

/// 포커스를 잃어도 이벤트는 가지만 로그인 재확인 틱은 얻을 때만 뜬다.
#[test]
fn window_focus_loss_emits_without_ticking_auth() {
    let worker = refresh_server(401, "session_revoked");
    let dir = TempDir::new().unwrap();
    save_session_at(dir.path(), &worker, time::Duration::hours(25));
    let state = open_auth_app(dir.path(), &worker);
    let f = fixture_with(dir, state);
    let got: Arc<Mutex<Vec<Value>>> = Arc::default();
    let seen = got.clone();
    f.main.listen(WINDOW_FOCUS, move |e| {
        seen.lock()
            .unwrap()
            .push(serde_json::from_str(e.payload()).unwrap());
    });
    assert!(!on_window_focus(f.app.handle(), "main", false).ticked);
    wait_until("window-focus", 2, || got.lock().unwrap().len() == 1);
    assert_eq!(got.lock().unwrap()[0], json!({"focused": false}));
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(refresh_count(&worker), 0);
}

/// 로그인 화면의 개인정보 처리방침 링크: 로그인 전에도 열리고, 주소는 Worker 출처 아래 고정 경로다.
#[test]
fn open_web_page_opens_fixed_worker_pages_while_signed_out() {
    let worker = worker_server(None);
    let f = fixture_auth(&worker);
    assert_eq!(
        invoke(&f.main, "auth_status", json!({})).unwrap()["state"],
        json!("signedOut")
    );
    invoke(&f.main, "open_web_page", json!({"page": "privacy"})).unwrap();
    invoke(&f.main, "open_web_page", json!({"page": "licenses"})).unwrap();
    let base = worker.uri();
    assert_eq!(
        *f.io.opened.lock().unwrap(),
        vec![format!("{base}/privacy"), format!("{base}/licenses")]
    );
    // 모르는 페이지는 거부하고 아무것도 열지 않는다
    assert!(invoke(&f.main, "open_web_page", json!({"page": "terms"})).is_err());
    assert_eq!(f.io.opened.lock().unwrap().len(), 2);
}

/// 오류 L2 도움말 링크: 앵커는 도움말에만, 닫힌 집합(`help/ids.json`) 안에서만 붙는다(app.md 구현 중 변경 84).
#[test]
fn open_web_page_help_anchor_opens_topic_and_rejects_others() {
    let worker = worker_server(None);
    let f = fixture_auth(&worker);
    invoke(
        &f.main,
        "open_web_page",
        json!({"page": "help", "anchor": "editors"}),
    )
    .unwrap();
    invoke(&f.main, "open_web_page", json!({"page": "help"})).unwrap();
    let base = worker.uri();
    assert_eq!(
        *f.io.opened.lock().unwrap(),
        vec![format!("{base}/help#editors"), format!("{base}/help")]
    );
    // 도움말이 아닌 페이지의 앵커는 invalidInput, 모르는 주제는 거부. 둘 다 아무것도 열지 않는다
    let e = invoke(
        &f.main,
        "open_web_page",
        json!({"page": "privacy", "anchor": "editors"}),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));
    for bad in ["terms", "Editors", "editors#x", "../privacy"] {
        assert!(
            invoke(
                &f.main,
                "open_web_page",
                json!({"page": "help", "anchor": bad})
            )
            .is_err(),
            "{bad}"
        );
    }
    assert_eq!(f.io.opened.lock().unwrap().len(), 2);
}

/// 로그인 서버가 없는 빌드는 열 곳이 없어 `invalidInput`이고 브라우저를 열지 않는다.
#[test]
fn open_web_page_without_worker_is_invalid_input() {
    let f = fixture();
    let e = invoke(&f.main, "open_web_page", json!({"page": "privacy"})).unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));
    assert!(f.io.opened.lock().unwrap().is_empty());
}

#[test]
fn focus_does_not_refresh_a_fresh_session_or_a_disabled_build() {
    let worker = refresh_server(401, "session_revoked");
    let dir = TempDir::new().unwrap();
    save_session(dir.path(), &worker);
    let state = open_auth_app(dir.path(), &worker);
    let f = fixture_with(dir, state);
    // 틱은 띄우지만 갱신 예정 전이라 refresh는 나가지 않는다
    assert!(on_window_focus(f.app.handle(), "main", true).ticked);
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(refresh_count(&worker), 0);
    assert_eq!(
        invoke(&f.main, "auth_status", json!({})).unwrap()["state"],
        json!("signedIn")
    );

    // 로그인을 쓰지 않는 빌드는 틱을 띄우지 않는다
    let off = fixture();
    assert!(!on_window_focus(off.app.handle(), "main", true).ticked);
}

/// `spawn_auth_tasks`의 시작 refresh → `auth-changed`(낙관 signedIn 뒤 expired/revoked).
#[test]
fn spawn_auth_tasks_refreshes_a_saved_session_at_startup() {
    let worker = refresh_server(401, "session_revoked");
    let dir = TempDir::new().unwrap();
    save_session_at(dir.path(), &worker, time::Duration::hours(25));
    let state = open_auth_app(dir.path(), &worker);
    let f = fixture_with(dir, state);
    let got: Arc<Mutex<Vec<Value>>> = Arc::default();
    let seen = got.clone();
    f.main.listen(AUTH_CHANGED, move |e| {
        seen.lock()
            .unwrap()
            .push(serde_json::from_str(e.payload()).unwrap());
    });
    let auth = f.app.state::<App>().auth.clone().unwrap();
    spawn_auth_tasks(f.app.handle().clone(), auth);
    // 첫 값의 순서(낙관 signedIn이 먼저인지)는 단언하지 않는다: 시작 refresh와 전달 태스크가 경쟁한다
    wait_until("시작 refresh -> expired", 5, || {
        got.lock()
            .unwrap()
            .iter()
            .any(|p| p["state"] == json!("expired") && p["reason"] == json!("revoked"))
    });
    assert_eq!(refresh_count(&worker), 1);
    let p = f
        .dir
        .path()
        .join("config")
        .join(chzzk_shell::auth::SESSION_FILE);
    assert!(!p.exists() || std::fs::metadata(&p).unwrap().len() == 0);
}

// ---------------------------------------------------------------------------
// 업데이트(Phase 3b A4): update_* command·자동 확인
// ---------------------------------------------------------------------------

/// `GET /update/…`에 답하는 Worker. 200이면 매니페스트(플랫폼 키는 이 빌드의 `target()`)를 주고, `download_origin`이
/// 없으면 자기 주소를 다운로드 출처로 쓴다. 401은 Worker 형식 JSON 오류다.
fn update_server(status: u16, download_origin: Option<&str>) -> MockServer {
    update_server_for(
        status,
        download_origin,
        "releases",
        &tauri_plugin_updater::target().unwrap(),
    )
}

/// `dir` = 산출물 폴더(맥 줄은 `releases-mac`), `platform` = 매니페스트에 하나 있는 플랫폼 키
fn update_server_for(
    status: u16,
    download_origin: Option<&str>,
    dir: &str,
    platform: &str,
) -> MockServer {
    tauri::async_runtime::block_on(async {
        let s = MockServer::start().await;
        let origin = download_origin.map_or_else(|| s.uri(), str::to_string);
        let resp = match status {
            200 => {
                let body = json!({
                    "version": "99.0.0",
                    "notes": "n",
                    "pub_date": "2030-01-01T00:00:00Z",
                    "platforms": { platform: {
                        "url": format!("{origin}/{dir}/99.0.0/app.bin"),
                        "signature": "c2ln",
                    } },
                });
                ResponseTemplate::new(200).set_body_raw(body.to_string(), "application/json")
            }
            401 => ResponseTemplate::new(401).set_body_raw(
                json!({ "code": "invalid_token" }).to_string(),
                "application/json",
            ),
            other => ResponseTemplate::new(other),
        };
        Mock::given(method("GET"))
            .and(wiremock::matchers::path_regex("^/update/"))
            .respond_with(resp)
            .mount(&s)
            .await;
        s
    })
}

fn update_requests(s: &MockServer) -> Vec<Request> {
    tauri::async_runtime::block_on(s.received_requests())
        .unwrap_or_default()
        .into_iter()
        .filter(|r| r.url.path().starts_with("/update/"))
        .collect()
}

/// 갓 확인한 세션으로 로그인한 상태의 updater 앱
fn update_fixture(worker: &MockServer) -> Fixture {
    let dir = TempDir::new().unwrap();
    save_session_at(dir.path(), worker, time::Duration::ZERO);
    let state = open_auth_app(dir.path(), worker);
    fixture_updater(dir, state)
}

#[test]
fn update_check_reports_available_with_bearer() {
    let worker = update_server(200, None);
    let f = update_fixture(&worker);
    let r = invoke(&f.main, "update_check", json!({})).unwrap();
    assert_eq!(r["result"], json!("available"));
    assert_eq!(r["info"]["version"], json!("99.0.0"));
    assert_eq!(r["info"]["notes"], json!("n"));
    let reqs = update_requests(&worker);
    assert_eq!(reqs.len(), 1);
    assert_eq!(
        reqs[0]
            .headers
            .get("authorization")
            .unwrap()
            .to_str()
            .unwrap(),
        format!("Bearer cda_{}", "A".repeat(43))
    );
    assert_eq!(refresh_count(&worker), 0);
    assert_eq!(
        invoke(&f.main, "update_available", json!({})).unwrap(),
        r["info"]
    );
}

/// 플러그인이 쿼리의 `{{target}}`을 실제로 채우는가(worker.md 구현 중 변경 138). 받는 폴더가 맥 줄이어도 출처가 같으면 받는다
#[test]
fn update_check_sends_the_os_and_accepts_the_mac_folder() {
    let target = tauri_plugin_updater::target().unwrap();
    let worker = update_server_for(200, None, "releases-mac", &target);
    let f = update_fixture(&worker);
    let r = invoke(&f.main, "update_check", json!({})).unwrap();
    assert_eq!(r["result"], json!("available"));
    let os = match std::env::consts::OS {
        "macos" => "darwin",
        other => other,
    };
    let reqs = update_requests(&worker);
    assert_eq!(reqs.len(), 1);
    assert_eq!(reqs[0].url.query(), Some(format!("os={os}").as_str()));
    assert!(!reqs[0].url.path().contains(['{', '%']));
}

/// 이 OS의 항목이 없는 매니페스트(맥이 뒤처진 동안 옛 맥 앱이 받는 응답): 수동 확인은 실패, 자동 확인은 알리지 않는다
#[test]
fn update_check_without_this_platform_is_failed_and_silent_when_automatic() {
    let worker = update_server_for(200, None, "releases", "other-platform");
    let f = update_fixture(&worker);
    assert_eq!(
        invoke(&f.main, "update_check", json!({})).unwrap(),
        json!({"result":"failed"})
    );
    let got: Arc<Mutex<Vec<String>>> = Arc::default();
    let seen = got.clone();
    f.main.listen(UPDATE_AVAILABLE, move |e| {
        seen.lock().unwrap().push(e.payload().to_string());
    });
    assert!(tauri::async_runtime::block_on(auto_update_check(f.app.handle().clone())).is_none());
    assert!(got.lock().unwrap().is_empty());
    assert_eq!(
        invoke(&f.main, "update_available", json!({})).unwrap(),
        Value::Null
    );
}

#[test]
fn update_check_204_is_up_to_date() {
    let worker = update_server(204, None);
    let f = update_fixture(&worker);
    assert_eq!(
        invoke(&f.main, "update_check", json!({})).unwrap(),
        json!({"result":"upToDate"})
    );
    assert_eq!(
        invoke(&f.main, "update_available", json!({})).unwrap(),
        Value::Null
    );
}

#[test]
fn update_check_401_is_failed_and_keeps_signed_in() {
    let worker = update_server(401, None);
    let f = update_fixture(&worker);
    assert_eq!(
        invoke(&f.main, "update_check", json!({})).unwrap(),
        json!({"result":"failed"})
    );
    // 셸 판정이 권위다: check 실패로 세션을 건드리지 않는다
    assert_eq!(
        invoke(&f.main, "auth_status", json!({})).unwrap()["state"],
        json!("signedIn")
    );
}

#[test]
fn update_check_rejects_a_foreign_download_origin() {
    let other = update_server(204, None);
    let worker = update_server(200, Some(&other.uri()));
    let f = update_fixture(&worker);
    assert_eq!(
        invoke(&f.main, "update_check", json!({})).unwrap(),
        json!({"result":"untrusted"})
    );
    assert!(update_requests(&other).is_empty());
    assert!(
        tauri::async_runtime::block_on(other.received_requests())
            .unwrap_or_default()
            .is_empty()
    );
    assert_eq!(
        invoke(&f.main, "update_available", json!({})).unwrap(),
        Value::Null
    );
}

#[test]
fn auto_update_check_emits_update_available() {
    let worker = update_server(200, None);
    let f = update_fixture(&worker);
    let got: Arc<Mutex<Vec<Value>>> = Arc::default();
    let seen = got.clone();
    f.main.listen(UPDATE_AVAILABLE, move |e| {
        seen.lock()
            .unwrap()
            .push(serde_json::from_str(e.payload()).unwrap());
    });
    let info = tauri::async_runtime::block_on(auto_update_check(f.app.handle().clone()));
    assert_eq!(info.unwrap().version, "99.0.0");
    wait_until("update-available", 10, || !got.lock().unwrap().is_empty());
    assert_eq!(got.lock().unwrap()[0]["version"], json!("99.0.0"));
}

#[test]
fn update_check_without_updater_plugin_is_failed() {
    let worker = update_server(200, None);
    let dir = TempDir::new().unwrap();
    save_session_at(dir.path(), &worker, time::Duration::ZERO);
    let state = open_auth_app(dir.path(), &worker);
    // updater 미등록(표식 없음): 패닉 없이 Failed, Worker에는 닿지 않는다
    let f = fixture_with(dir, state);
    assert_eq!(
        invoke(&f.main, "update_check", json!({})).unwrap(),
        json!({"result":"failed"})
    );
    assert!(update_requests(&worker).is_empty());
}

#[test]
fn update_install_asks_before_pausing() {
    let worker = update_server(200, None);
    let vod = slow_media_vod_server();
    let dir = TempDir::new().unwrap();
    save_session_at(dir.path(), &worker, time::Duration::ZERO);
    let state = App::open_with_auth(
        paths(dir.path()),
        client_config(&vod),
        None,
        chzzk_app_lib::tokio_handle(),
        AuthSetup::Enabled {
            base: WorkerBase::parse(&worker.uri()).unwrap(),
            app_version: "0.1.0".into(),
        },
    )
    .unwrap();
    let f = fixture_updater(dir, state);
    let job = start_slow_vod_job(&f);
    assert_eq!(
        invoke(&f.main, "update_install", json!({ "confirmPause": false })).unwrap(),
        json!({"result":"needsConfirm","running":1})
    );
    assert!(update_requests(&worker).is_empty());
    let jobs = invoke(&f.main, "list_jobs", json!({})).unwrap();
    assert_eq!(jobs[0]["id"], job["id"]);
    assert_eq!(jobs[0]["status"], json!("running"));
    stop_all(f.app.handle());
}

// ---------------------------------------------------------------------------
// (f) 셸 배선: 첫 프레임·메뉴·keep-awake·클립보드 제안
// ---------------------------------------------------------------------------

fn probe(ok: bool) -> Value {
    json!({ "probe": { "colorMix": ok, "has": ok, "oklch": ok, "containerQuery": ok, "inert": ok } })
}

/// 이벤트 페이로드를 모으는 main 창 수신자
fn collect(f: &Fixture, event: &str) -> Arc<Mutex<Vec<Value>>> {
    let got: Arc<Mutex<Vec<Value>>> = Arc::default();
    let seen = got.clone();
    f.main.listen(event, move |e| {
        seen.lock()
            .unwrap()
            .push(serde_json::from_str(e.payload()).unwrap());
    });
    got
}

/// 숨겨 시작한 창은 `frontend_ready`가 와야 보이고, 그 뒤 되풀이해도 한 번만 보인다.
/// (mock 런타임의 `is_visible`은 늘 true라 보임 여부는 `ShowGate`의 기록으로 본다.)
#[test]
fn frontend_ready_shows_the_hidden_window_once() {
    let f = fixture();
    let gate = f.app.state::<ShowGate>();
    assert!(!gate.is_shown());
    assert!(gate.t_show_ms().is_none());
    assert_eq!(
        invoke(&f.main, "frontend_ready", probe(true)).unwrap(),
        Value::Null
    );
    assert!(gate.is_shown());
    let t = gate.t_show_ms();
    assert!(t.is_some());
    // 두 번째 신호는 다시 보이지 않는다(첫 프레임은 한 번, 시각도 그대로)
    assert!(!show_main(f.app.handle()));
    invoke(&f.main, "frontend_ready", probe(true)).unwrap();
    assert_eq!(gate.t_show_ms(), t);
}

/// 프로브가 false여도 창은 보이고 앱은 막히지 않는다(경고 배너는 프런트 몫).
#[test]
fn frontend_ready_with_a_failed_probe_still_shows() {
    let f = fixture();
    invoke(&f.main, "frontend_ready", probe(false)).unwrap();
    assert!(f.app.state::<ShowGate>().is_shown());
}

/// 프로브 인자가 없으면 거부한다(마커·경고가 프로브에 기대므로 빠뜨릴 수 없다).
#[test]
fn frontend_ready_requires_the_probe_argument() {
    let f = fixture();
    assert!(invoke(&f.main, "frontend_ready", json!({})).is_err());
    assert!(!f.app.state::<ShowGate>().is_shown());
}

/// `App` 상태가 없으면(시작 실패) 숨긴 창을 꺼내지 않는다.
#[test]
fn show_main_does_nothing_without_app_state() {
    let app = mock_builder()
        .manage(ShowGate::default())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    WebviewWindowBuilder::new(&app, "main", Default::default())
        .visible(false)
        .build()
        .unwrap();
    assert!(!show_main(app.handle()));
    assert!(!app.state::<ShowGate>().is_shown());
    assert!(app.state::<ShowGate>().t_show_ms().is_none());
}

/// `frontend_ready` 직후 keep-awake 현재 값이 main 창에 한 번 간다(웹뷰가 새로 떠도 표시가 맞는다).
#[test]
fn frontend_ready_sends_the_current_keep_awake_value() {
    let f = fixture();
    let got = collect(&f, KEEP_AWAKE);
    invoke(&f.main, "frontend_ready", probe(true)).unwrap();
    wait_until("keep-awake", 2, || got.lock().unwrap().len() == 1);
    assert_eq!(got.lock().unwrap()[0], json!({ "active": false }));
}

/// 받는 중인 작업이 있으면 틱이 보호를 잡고 `active:true`를, 설정을 끄면 놓고 `false`를 보낸다.
#[test]
fn status_tick_holds_and_releases_keep_awake_with_the_setting() {
    let server = hanging_server();
    let f = fixture_on(&server);
    let got = collect(&f, KEEP_AWAKE);
    // 작업이 없으면 아무것도 보내지 않는다
    let step = tick_once(f.app.handle()).unwrap();
    assert_eq!(step.keep_awake, None);
    start_hanging_job(&f);
    let step = tick_once(f.app.handle()).unwrap();
    assert_eq!(step.keep_awake, Some(true));
    // 같은 상태를 되풀이해도 다시 보내지 않는다
    assert_eq!(tick_once(f.app.handle()).unwrap().keep_awake, None);
    invoke(
        &f.main,
        "update_settings",
        json!({ "patch": { "keepAwake": false } }),
    )
    .unwrap();
    assert_eq!(tick_once(f.app.handle()).unwrap().keep_awake, Some(false));
    wait_until("keep-awake 두 번", 2, || got.lock().unwrap().len() == 2);
    assert_eq!(
        *got.lock().unwrap(),
        vec![json!({ "active": true }), json!({ "active": false })]
    );
    stop_all(f.app.handle());
}

/// Dock 진행 표시: 받는 중이면 Normal로 바뀌고, 전부 끝나면 지운다(처음 틱은 늘 한 번 지움을 보낸다).
#[test]
fn status_tick_drives_the_dock_state() {
    use chzzk_shell::dock::DockStatus;
    let server = hanging_server();
    let f = fixture_on(&server);
    let first = tick_once(f.app.handle()).unwrap();
    assert_eq!(first.dock.map(|d| d.status), Some(DockStatus::None));
    assert_eq!(tick_once(f.app.handle()).unwrap().dock, None);
    start_hanging_job(&f);
    let step = tick_once(f.app.handle()).unwrap();
    assert_eq!(step.dock.map(|d| d.status), Some(DockStatus::Normal));
    stop_all(f.app.handle());
}

fn deny() -> bool {
    false
}

fn allow() -> bool {
    true
}

/// macOS에서 사용자가 "항상 허용"을 고르지 않았으면 클립보드를 읽지 않는다(D56): `null`.
#[test]
fn clipboard_link_does_not_read_when_the_policy_denies() {
    let dir = TempDir::new().unwrap();
    let state = App::open(paths(dir.path()), None, chzzk_app_lib::tokio_handle()).unwrap();
    let f = fixture_full(dir, state, true);
    f.app.manage(ClipboardPolicy(deny));
    assert_eq!(
        invoke(&f.main, "clipboard_link", json!({})).unwrap(),
        Value::Null
    );
}

/// 허용이면 읽는다(클립보드 내용과 무관하게 호출이 성공한다).
#[test]
fn clipboard_link_reads_when_the_policy_allows() {
    let dir = TempDir::new().unwrap();
    let state = App::open(paths(dir.path()), None, chzzk_app_lib::tokio_handle()).unwrap();
    let f = fixture_full(dir, state, true);
    f.app.manage(ClipboardPolicy(allow));
    assert!(invoke(&f.main, "clipboard_link", json!({})).is_ok());
}

/// 메뉴 "설정…"·"정보"는 main 창에 `null` 페이로드 이벤트를 보낸다.
#[test]
fn menu_settings_and_about_emit_to_main() {
    let f = fixture();
    let settings = collect(&f, MENU_SETTINGS);
    let about = collect(&f, MENU_ABOUT);
    on_menu_item(f.app.handle(), "settings");
    on_menu_item(f.app.handle(), "about");
    // 시스템 항목(모르는 id)은 아무것도 하지 않는다
    on_menu_item(f.app.handle(), "copy");
    wait_until("menu 이벤트", 2, || {
        settings.lock().unwrap().len() == 1 && about.lock().unwrap().len() == 1
    });
    assert_eq!(*settings.lock().unwrap(), vec![Value::Null]);
    assert_eq!(*about.lock().unwrap(), vec![Value::Null]);
}

/// 메뉴 "도움말"은 Worker `/help`를 기본 브라우저로 연다. Worker 주소가 없는 빌드면 열지 않는다.
#[test]
fn menu_help_opens_the_worker_help_page() {
    let worker = worker_server(None);
    let f = fixture_auth(&worker);
    on_menu_item(f.app.handle(), "help");
    let opened = f.io.opened.lock().unwrap().clone();
    assert_eq!(opened.len(), 1, "{opened:?}");
    assert!(opened[0].ends_with("/help"), "{}", opened[0]);

    let g = fixture();
    on_menu_item(g.app.handle(), "help");
    assert!(g.io.opened.lock().unwrap().is_empty());
}

// ---------------------------------------------------------------------------
// 받기 전 미리보기(preview.md PV-3): watch_* command·scheme 처리기 래퍼·열기 seam
// ---------------------------------------------------------------------------

const VOD_URL: &str = "https://chzzk.naver.com/video/9000002";

fn video_content() -> Value {
    json!({ "kind": "video", "videoNo": VOD_NO })
}

/// 미리보기 열기 본문
fn watch_open_body() -> Value {
    json!({ "url": VOD_URL, "content": video_content() })
}

/// `watch:` 주소로 가는 GET. `range`가 있으면 헤더를 붙인다
fn watch_get(src: &str, range: Option<&str>) -> tauri::http::Request<Vec<u8>> {
    let mut b = tauri::http::Request::builder().method("GET").uri(src);
    if let Some(r) = range {
        b = b.header("range", r);
    }
    b.body(Vec::new()).unwrap()
}

#[test]
fn watch_open_over_ipc_returns_src_without_secret() {
    let server = vod_server();
    let f = fixture_on(&server);
    chzzk_app_lib::watch_protocol::configure(&f.app.state::<App>(), None);
    let dto = invoke(&f.main, "watch_open", watch_open_body()).unwrap();
    assert_eq!(dto["kind"], json!("mp4"));
    let id = dto["id"].as_str().unwrap();
    assert_eq!(id.len(), 32);
    let src = dto["src"].as_str().unwrap();
    assert_eq!(src, format!("{}/{id}/v", watch_base_for(cfg!(windows))));
    // 응답 JSON 어디에도 서명 값·업스트림 주소가 없다
    let text = dto.to_string();
    for needle in ["_lsu_sa_", "sig", MEDIA_PATH, "127.0.0.1"] {
        assert!(!text.contains(needle), "{needle}: {text}");
    }

    // 같은 앱 상태로 scheme 요청을 받는다(래퍼 `serve`): 206 조각과 앱 출처 ACAO
    let origin = app_origin(tauri::is_dev(), None, cfg!(windows));
    let r = tauri::async_runtime::block_on(serve(
        f.app.handle(),
        "main",
        &watch_get(src, Some("bytes=10-19")),
    ));
    assert_eq!(r.status().as_u16(), 206);
    assert_eq!(
        r.headers().get("content-range").unwrap(),
        "bytes 10-19/50000"
    );
    assert_eq!(r.body(), &(10..=19).map(|i| i as u8).collect::<Vec<u8>>());
    assert_eq!(
        r.headers().get("access-control-allow-origin").unwrap(),
        origin.as_str()
    );
    // 응답 머리에도 서명·업스트림 주소가 없다
    let heads = format!("{:?}", r.headers());
    for needle in ["_lsu_sa_", "127.0.0.1", MEDIA_PATH] {
        assert!(!heads.contains(needle), "{needle}: {heads}");
    }

    // 닫으면 같은 주소는 404, 닫기는 멱등이다
    assert_eq!(
        invoke(&f.main, "watch_close", json!({ "id": id })).unwrap(),
        Value::Null
    );
    invoke(&f.main, "watch_close", json!({ "id": id })).unwrap();
    invoke(&f.main, "watch_close", json!({ "id": "없는 ID" })).unwrap();
    let r = tauri::async_runtime::block_on(serve(f.app.handle(), "main", &watch_get(src, None)));
    assert_eq!(r.status().as_u16(), 404);
}

#[test]
fn watch_open_rejects_mismatched_url_and_live() {
    let server = vod_server();
    let f = fixture_on(&server);
    let e = invoke(
        &f.main,
        "watch_open",
        json!({ "url": "https://chzzk.naver.com/video/1", "content": video_content() }),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));
    let live = json!({ "kind": "live", "channelId": CH });
    let e = invoke(
        &f.main,
        "watch_open",
        json!({ "url": format!("https://chzzk.naver.com/live/{CH}"), "content": live }),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));
}

#[test]
fn watch_protocol_without_app_state_503() {
    // 앱 상태(`App`)를 관리하지 않는 앱: 처리기 래퍼는 fail closed(503)이고 ACAO도 붙이지 않는다
    let app = mock_builder()
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let id = "a".repeat(32);
    let r = tauri::async_runtime::block_on(serve(
        app.handle(),
        "main",
        &watch_get(&format!("watch://localhost/{id}/v"), None),
    ));
    assert_eq!(r.status().as_u16(), 503);
    assert!(r.body().is_empty());
    assert!(r.headers().get("access-control-allow-origin").is_none());
}

#[test]
fn watch_protocol_denies_other_windows_with_state() {
    // 앱 상태가 있으면 결정은 셸 `handle`이 한다: main이 아닌 창은 403
    let f = fixture();
    let id = "a".repeat(32);
    let r = tauri::async_runtime::block_on(serve(
        f.app.handle(),
        "other",
        &watch_get(&format!("watch://localhost/{id}/v"), None),
    ));
    assert_eq!(r.status().as_u16(), 403);
}

#[test]
fn watch_base_per_os() {
    assert_eq!(watch_base_for(false), "watch://localhost");
    assert_eq!(watch_base_for(true), "http://watch.localhost");
    // 등록 이름과 base가 같은 상수에서 나온다(갈라지면 src가 처리되지 않는 주소가 된다)
    let scheme = chzzk_app_lib::watch_protocol::WATCH_SCHEME;
    assert_eq!(watch_base_for(false), format!("{scheme}://localhost"));
    assert_eq!(watch_base_for(true), format!("http://{scheme}.localhost"));
    assert_eq!(
        chzzk_app_lib::watch_protocol::watch_base(),
        watch_base_for(cfg!(windows))
    );
}

#[test]
fn app_origin_table() {
    let dev: tauri::Url = "http://localhost:1420".parse().unwrap();
    let dev_path: tauri::Url = "http://localhost:1420/index.html?x=1#y".parse().unwrap();
    // dev 실행은 설정 devUrl의 출처다(경로·쿼리·fragment는 버린다)
    assert_eq!(app_origin(true, Some(&dev), false), "http://localhost:1420");
    assert_eq!(app_origin(true, Some(&dev), true), "http://localhost:1420");
    assert_eq!(
        app_origin(true, Some(&dev_path), false),
        "http://localhost:1420"
    );
    // 릴리스는 OS별 앱 출처
    assert_eq!(
        app_origin(false, Some(&dev), true),
        "http://tauri.localhost"
    );
    assert_eq!(app_origin(false, None, true), "http://tauri.localhost");
    assert_eq!(app_origin(false, Some(&dev), false), "tauri://localhost");
    assert_eq!(app_origin(false, None, false), "tauri://localhost");
    // dev인데 devUrl이 없으면 릴리스 값으로 떨어진다
    assert_eq!(app_origin(true, None, false), "tauri://localhost");
}

#[test]
fn watch_configure_sets_base_and_origin_from_dev_url() {
    // setup이 부르는 배선 함수: 열기 src의 base와 ACAO(앱 출처)가 그 값을 따른다
    let server = vod_server();
    let f = fixture_on(&server);
    let dev: tauri::Url = "http://localhost:1420".parse().unwrap();
    chzzk_app_lib::watch_protocol::configure(&f.app.state::<App>(), Some(&dev));
    let dto = invoke(&f.main, "watch_open", watch_open_body()).unwrap();
    let src = dto["src"].as_str().unwrap();
    assert!(src.starts_with(&chzzk_app_lib::watch_protocol::watch_base()));
    let r = tauri::async_runtime::block_on(serve(f.app.handle(), "main", &watch_get(src, None)));
    assert_eq!(r.status().as_u16(), 206);
    // 테스트 빌드는 dev(custom-protocol 기능 없음)라 devUrl의 출처다
    assert_eq!(
        r.headers().get("access-control-allow-origin").unwrap(),
        app_origin(tauri::is_dev(), Some(&dev), cfg!(windows)).as_str()
    );
}

/// 로그인한 채널의 세션과 영상 서버를 함께 쓰는 앱(`save_session`의 채널이 영상의 채널과 같다)
fn fixture_auth_on(vod: &MockServer, worker: &MockServer) -> Fixture {
    let dir = TempDir::new().unwrap();
    save_session(dir.path(), worker);
    let state = App::open_with_auth(
        paths(dir.path()),
        client_config(vod),
        None,
        chzzk_app_lib::tokio_handle(),
        AuthSetup::Enabled {
            base: WorkerBase::parse(&worker.uri()).unwrap(),
            app_version: "0.1.0".into(),
        },
    )
    .unwrap();
    fixture_with(dir, state)
}

#[test]
fn sign_out_drops_watch_session() {
    let vod = vod_server();
    let worker = worker_server(None);
    let f = fixture_auth_on(&vod, &worker);
    let auth = f.app.state::<App>().auth.clone().unwrap();
    spawn_auth_tasks(f.app.handle().clone(), auth);

    let dto = invoke(&f.main, "watch_open", watch_open_body()).unwrap();
    let src = dto["src"].as_str().unwrap().to_string();
    assert!(f.app.state::<App>().watch.has_session());
    let r = tauri::async_runtime::block_on(serve(f.app.handle(), "main", &watch_get(&src, None)));
    assert_eq!(r.status().as_u16(), 206);

    // 로그아웃: 상태 전달 태스크가 `on_auth_status`를 불러 세션을 버린다
    invoke(&f.main, "auth_logout", json!({})).unwrap();
    wait_until("로그아웃 -> 미리보기 세션 닫힘", 5, || {
        !f.app.state::<App>().watch.has_session()
    });
    // 로그아웃 뒤 같은 주소는 쓸 수 없다(로그인 아님 403 또는 세션 없음 404)
    let r = tauri::async_runtime::block_on(serve(f.app.handle(), "main", &watch_get(&src, None)));
    assert!(matches!(r.status().as_u16(), 403 | 404), "{}", r.status());
}

fn opened(f: &Fixture) -> Vec<String> {
    f.io.opened.lock().unwrap().clone()
}

#[test]
fn open_content_page_builds_from_content_ref() {
    let f = fixture();
    // 웹뷰가 같이 보낸 다른 문자열은 쓰지 않는다: 주소는 `ContentRef`에서 Rust가 만든다
    invoke(
        &f.main,
        "open_content_page",
        json!({ "content": { "kind": "video", "videoNo": 1234567 }, "url": "https://evil.example/x" }),
    )
    .unwrap();
    invoke(
        &f.main,
        "open_content_page",
        json!({ "content": { "kind": "clip", "clipId": "Ab_c-9" } }),
    )
    .unwrap();
    assert_eq!(
        opened(&f),
        vec![
            "https://chzzk.naver.com/video/1234567".to_string(),
            "https://chzzk.naver.com/clips/Ab_c-9".to_string(),
        ]
    );
}

#[test]
fn open_content_page_rejects_crafted_clip_id() {
    let f = fixture();
    for bad in ["../x", "a?b", "a#b", "", "a/b", "a b", "한글"] {
        let e = invoke(
            &f.main,
            "open_content_page",
            json!({ "content": { "kind": "clip", "clipId": bad } }),
        )
        .unwrap_err();
        assert_eq!(e["code"], json!("invalidInput"), "{bad:?}");
    }
    // 생방송은 미리보기 대상이 아니므로 페이지도 열지 않는다
    let e = invoke(
        &f.main,
        "open_content_page",
        json!({ "content": { "kind": "live", "channelId": CH } }),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));
    assert!(opened(&f).is_empty());
}

#[test]
fn open_content_page_reports_a_browser_that_would_not_open() {
    struct Refusing;
    impl AuthIo for Refusing {
        fn open_url(&self, _: &str) -> bool {
            false
        }
        fn copy_text(&self, _: &str) -> bool {
            false
        }
    }
    let dir = TempDir::new().unwrap();
    let state = App::open(paths(dir.path()), None, chzzk_app_lib::tokio_handle()).unwrap();
    let app = mock_builder()
        .manage(state)
        .manage(AuthIoState(Arc::new(Refusing)))
        .invoke_handler(handler())
        .build(tauri::generate_context!(test = true))
        .unwrap();
    let main = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let e = invoke(
        &main,
        "open_content_page",
        json!({ "content": { "kind": "video", "videoNo": 7 } }),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("internal"));
}

/// 크래시 보고 결정(f2 DC-F2.5, [사양 보충 S-5b]): 송신기가 없는 실행은 invalidInput, 있으면 자동 동의·끔이 `app_info`의
/// 유효값에 그대로 보인다. 일반 설정 패치로는 두 키를 바꿀 수 없다(`SettingsPatch`에 없는 키는 무시된다)
#[test]
fn resolve_crash_report_round_trip() {
    use chzzk_app_lib::CrashReports;
    use chzzk_shell::crash::{CrashRun, CrashStore};
    use chzzk_shell::crash_send::{CrashSender, ReportEnv};

    let f = fixture();
    let info =
        |f: &Fixture| invoke(&f.main, "app_info", json!({})).unwrap()["crashReportAuto"].clone();
    assert_eq!(info(&f), json!(false));
    let auto = json!({ "decision": { "kind": "auto", "send": true } });
    let e = invoke(&f.main, "resolve_crash_report", auto.clone()).unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));

    let data = f.dir.path().join("data");
    let run = CrashRun::begin(&data, 1_900_000_000);
    f.app.manage(CrashReports(Arc::new(CrashSender::new(
        CrashStore::new(&data),
        ReportEnv::current("0.3.0"),
        None,
        run.finisher(),
        Box::new(|| false),
        true,
    ))));
    // 자동 판 [보내지 않기] → 꺼진 채
    let r = invoke(
        &f.main,
        "resolve_crash_report",
        json!({ "decision": { "kind": "auto", "send": false } }),
    )
    .unwrap();
    assert_eq!(r, json!({ "crashReportAuto": false }));
    // 자동 판 [보내기] → 켬
    let r = invoke(&f.main, "resolve_crash_report", auto).unwrap();
    assert_eq!(r, json!({ "crashReportAuto": true }));
    assert_eq!(info(&f), json!(true));
    // 설정 패치로 끌 수 없다(키 없음)
    invoke(
        &f.main,
        "update_settings",
        json!({ "patch": { "crashReportAuto": false, "crashReportConsentRev": 0 } }),
    )
    .ok();
    assert_eq!(info(&f), json!(true));
    // 스위치 끔
    let r = invoke(
        &f.main,
        "resolve_crash_report",
        json!({ "decision": { "kind": "off" } }),
    )
    .unwrap();
    assert_eq!(r, json!({ "crashReportAuto": false }));
    assert_eq!(info(&f), json!(false));
    // 기록 없는 이번 건 → invalidInput, 모르는 모양 → 역직렬화 오류(decision)
    let e = invoke(
        &f.main,
        "resolve_crash_report",
        json!({ "decision": { "kind": "once", "send": true, "autoFuture": false } }),
    )
    .unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));
    for bad in [
        json!({}),
        json!({ "decision": { "kind": "maybe" } }),
        json!({ "decision": { "kind": "once" } }),
    ] {
        let e = invoke(&f.main, "resolve_crash_report", bad)
            .unwrap_err()
            .to_string();
        assert!(e.contains("decision"), "{e}");
    }
}

/// D10 '보낼 내용' 펼침·설정 자동 판 미리 보기(f2 DC-F2.12, AC-F2-14 [rust]): `crash_report_preview`는 셸 직렬화
/// `report_body`와 바이트가 같은 JSON 한 줄이다. 송신기가 없는 실행·켬 표지가 꺼진 송신기·기록 없음은 null이고, 허용 목록 밖이라
/// 로그인 전에는 notLoggedIn(`gated_commands_reject_before_sign_in`이 함께 본다)
#[test]
fn crash_report_preview_is_the_sent_body() {
    use chzzk_app_lib::CrashReports;
    use chzzk_shell::crash::{
        CRASH_RECORD_FILE, CrashExit, CrashRecord, CrashRun, CrashStore, SendState,
    };
    use chzzk_shell::crash_send::{CrashSender, ReportEnv, report_body};

    assert!(!chzzk_shell::gate::is_open("crash_report_preview"));
    let preview = |f: &Fixture| invoke(&f.main, "crash_report_preview", json!({})).unwrap();
    let f = fixture();
    assert_eq!(preview(&f), json!(null), "송신기 없음 → null");

    let data = f.dir.path().join("data");
    std::fs::create_dir_all(&data).unwrap();
    let marker = tempfile::tempdir().unwrap();
    let run = CrashRun::begin(marker.path(), 1_900_000_000);
    let env = ReportEnv {
        app_version: "0.3.0".into(),
        os: "windows".into(),
        os_version: Some("10.0.26100".into()),
        arch: "x86_64".into(),
    };
    let sender = |verified| {
        CrashReports(Arc::new(CrashSender::new(
            CrashStore::new(&data),
            env.clone(),
            None,
            run.finisher(),
            Box::new(|| false),
            verified,
        )))
    };
    f.app.manage(sender(true));
    assert_eq!(preview(&f), json!(null), "기록 없음 → null");

    let rec = CrashRecord {
        exit: CrashExit::Panic {
            panicked_at: 1_900_000_000,
            location: Some("crates/shell/src/app.rs:7".into()),
        },
        run_id: "ab".repeat(16),
        acknowledged: false,
        send: SendState::Pending,
        no_auto: false,
    };
    std::fs::write(
        data.join(CRASH_RECORD_FILE),
        serde_json::to_vec(&rec).unwrap(),
    )
    .unwrap();
    let want = report_body(&rec, &env).expect("보낼 본문");
    assert_eq!(preview(&f), json!(want));
    assert_eq!(
        want,
        r#"{"format":1,"appVersion":"0.3.0","os":"windows","osVersion":"10.0.26100","arch":"x86_64","kind":"panic","location":"crates/shell/src/app.rs:7"}"#
    );
    // 켬 표지가 꺼진 송신기(지금 세 OS)는 기록이 있어도 null
    let off = fixture();
    off.app.manage(sender(false));
    assert_eq!(preview(&off), json!(null), "표지 꺼짐 → null");
}

/// B6·흔적 줄의 기록(f1 [사양 보충 S-1])과 [×] 확인(`acknowledge_crash`, DC-F1.5): 송신기가 없는 실행은 안내 없음·invalidInput,
/// 있으면 켬 표지가 켜진 송신기만 기록을 싣고, [×]가 확인 표시를 써 다음 `app_info`와 파일에 남는다.
/// 지금 세 OS 모두 표지가 꺼져 있어(실기 전) 실제 앱이 만드는 송신기는 늘 null을 싣는다(구현 중 변경 170·171)
#[test]
fn crash_notice_and_acknowledge() {
    use chzzk_app_lib::CrashReports;
    use chzzk_shell::crash::{
        CRASH_RECORD_FILE, CrashExit, CrashRecord, CrashRun, CrashStore, SendState,
    };
    use chzzk_shell::crash_send::{CrashSender, ReportEnv};

    let notice =
        |f: &Fixture| invoke(&f.main, "app_info", json!({})).unwrap()["crashNotice"].clone();
    let f = fixture();
    assert_eq!(notice(&f), json!(null));
    let e = invoke(&f.main, "acknowledge_crash", json!({})).unwrap_err();
    assert_eq!(e["code"], json!("invalidInput"));

    let data = f.dir.path().join("data");
    std::fs::create_dir_all(&data).unwrap();
    let rec = CrashRecord {
        exit: CrashExit::Panic {
            panicked_at: 1_900_000_000,
            location: Some("crates/shell/src/app.rs:7".into()),
        },
        run_id: "cd".repeat(16),
        acknowledged: false,
        send: SendState::Pending,
        no_auto: false,
    };
    let marker = tempfile::tempdir().unwrap();
    let run = CrashRun::begin(marker.path(), 1_900_000_000);
    std::fs::write(
        data.join(CRASH_RECORD_FILE),
        serde_json::to_vec(&rec).unwrap(),
    )
    .unwrap();
    let sender = |verified| {
        CrashReports(Arc::new(CrashSender::new(
            CrashStore::new(&data),
            ReportEnv::current("0.3.0"),
            None,
            run.finisher(),
            Box::new(|| false),
            verified,
        )))
    };
    // 표지가 꺼진 송신기(지금 세 OS) → 기록이 있어도 없음
    let off = fixture();
    off.app.manage(sender(false));
    assert_eq!(notice(&off), json!(null), "표지 꺼짐 → 없음");

    f.app.manage(sender(true));
    assert_eq!(
        notice(&f),
        json!({
            "crash": { "exit": "panic", "panickedAt": 1_900_000_000u64, "location": "crates/shell/src/app.rs:7" },
            "acknowledged": false,
            "send": "pending",
            // Worker 없는 송신기라 자동 규칙으로도 보내지 않는다(B6 본문 (가))
            "autoEligible": false,
        })
    );
    // [×]
    assert_eq!(
        invoke(&f.main, "acknowledge_crash", json!({})).unwrap(),
        json!(null)
    );
    assert_eq!(
        notice(&f)["acknowledged"],
        json!(true),
        "확인 뒤 다시 읽으면 확인됨"
    );
    let saved = CrashStore::new(&data).record().unwrap();
    assert_eq!(
        saved,
        CrashRecord {
            acknowledged: true,
            ..rec
        }
    );
}

// ---------------------------------------------------------------------------
// 모두 받은 뒤 동작(UI 개편 F6-M3): AC-F6-04(1Hz 틱 발동 1회)·05(command·재시작 뒤 기본값·설정 키 0)·
// 06(열림 확인 없음·가려짐 → 실행 0)·09(종료 처리 순서·실패 분기·D1 0·네트워크 0)
// ---------------------------------------------------------------------------

mod after_action_ipc {
    use super::*;
    use chzzk_app_lib::after_action::{
        AFTER_ACTION, AfterActionHost, AfterActionState, NativeModalGuard, execute, tick_with,
    };
    use chzzk_shell::JobId;
    use chzzk_shell::after_action::{AfterAction, AfterActionEvent, ClockRead, JobView};
    use chzzk_shell::crash::{CrashRun, CrashStore, ExitState};
    use chzzk_shell::dto::JobStatus;
    use chzzk_shell::notify::{NOTIFY_AFTER_DONE_SHUTDOWN_TITLE, NOTIFY_AFTER_DONE_SLEEP_TITLE};
    use chzzk_shell::power_action::{
        NoopAction, PowerAction, PowerActionError, PowerCapabilities, PowerOp, UnavailableAction,
        UnavailableReason,
    };

    /// 창·알림·종료 호출을 적는 가짜(포커스는 정해 둔 값). `gains_focus`면 실제 OS처럼 `bring_forward` 뒤 포커스가
    /// 생긴다. `pause`가 있으면 `bring_forward` 안에서 들어왔다고 알리고 풀어 줄 때까지 멈춘다(이벤트 순서 시험)
    #[derive(Default)]
    struct Host {
        calls: Mutex<Vec<String>>,
        focused: Option<bool>,
        gains_focus: bool,
        brought: std::sync::atomic::AtomicBool,
        #[allow(clippy::type_complexity)]
        pause: Mutex<Option<(std::sync::mpsc::Sender<()>, std::sync::mpsc::Receiver<()>)>>,
    }

    impl Host {
        fn calls(&self) -> Vec<String> {
            self.calls.lock().unwrap().clone()
        }
        fn count(&self, what: &str) -> usize {
            self.calls().iter().filter(|c| c.as_str() == what).count()
        }
    }

    impl AfterActionHost for Host {
        fn bring_forward(&self) {
            self.calls.lock().unwrap().push("bring_forward".into());
            self.brought
                .store(true, std::sync::atomic::Ordering::SeqCst);
            let pause = self.pause.lock().unwrap().take();
            if let Some((entered, release)) = pause {
                entered.send(()).unwrap();
                release.recv().unwrap();
            }
        }
        fn release_on_top(&self) {
            self.calls.lock().unwrap().push("release_on_top".into());
        }
        fn window_focus(&self) -> (bool, Option<bool>) {
            if self.gains_focus && self.brought.load(std::sync::atomic::Ordering::SeqCst) {
                return (true, Some(true));
            }
            (true, self.focused)
        }
        fn notify(&self, title: &'static str) {
            self.calls.lock().unwrap().push(format!("notify:{title}"));
        }
        fn exit(&self) {
            self.calls.lock().unwrap().push("exit".into());
        }
    }

    /// 요청 순간의 앱 상태를 함께 적는 가짜 전원
    struct Power {
        result: Result<(), PowerActionError>,
        data: std::path::PathBuf,
        seen: Mutex<Vec<String>>,
        status: Mutex<Option<AppHandle<MockRuntime>>>,
    }

    impl Power {
        fn record(&self, op: &str) -> Result<(), PowerActionError> {
            let marker = CrashStore::new(&self.data).marker().map(|m| m.state);
            let keep = self
                .status
                .lock()
                .unwrap()
                .as_ref()
                .map(|h| h.state::<StatusState>().keep_awake_active());
            self.seen
                .lock()
                .unwrap()
                .push(format!("{op} marker={marker:?} keep_awake={keep:?}"));
            self.result.clone()
        }
    }

    impl PowerAction for Power {
        fn capabilities(&self) -> PowerCapabilities {
            PowerCapabilities::ALL_AVAILABLE
        }
        fn sleep(&self) -> Result<(), PowerActionError> {
            self.record("sleep")
        }
        fn shut_down(&self) -> Result<(), PowerActionError> {
            self.record("shut_down")
        }
    }

    fn view(id: u64, status: JobStatus) -> JobView {
        JobView {
            id: JobId(id),
            status,
            chat: None,
        }
    }

    fn after(c: ClockRead, secs: u64) -> ClockRead {
        ClockRead {
            wall: c.wall + Duration::from_secs(secs),
            mono: c.mono + Duration::from_secs(secs),
        }
    }

    /// `after-action` 이벤트 값을 모은다
    fn events(h: &AppHandle<MockRuntime>) -> Arc<Mutex<Vec<Value>>> {
        let got = Arc::new(Mutex::new(Vec::new()));
        let seen = got.clone();
        h.listen_any(AFTER_ACTION, move |e| {
            seen.lock()
                .unwrap()
                .push(serde_json::from_str(e.payload()).unwrap());
        });
        got
    }

    fn manage(f: &Fixture, power: Arc<dyn PowerAction>, host: Arc<Host>) -> AfterActionState {
        let st = AfterActionState::new(power, host);
        assert!(f.app.manage(st.clone()));
        st
    }

    /// 선택을 켜고(받는 중 하나) 그 작업이 끝나는 틱까지 간다: `Prepare` 하나
    fn fire(f: &Fixture, st: &AfterActionState, choice: AfterAction, t0: ClockRead) {
        let running = [view(1, JobStatus::Running)];
        st.with_machine(|m| m.set_choice(choice, PowerCapabilities::ALL_AVAILABLE, &running))
            .unwrap();
        let h = f.app.handle();
        assert!(tick_with(h, &running, t0).is_empty());
        let evs = tick_with(h, &[view(1, JobStatus::Completed)], after(t0, 1));
        assert!(
            matches!(evs.as_slice(), [AfterActionEvent::Prepare(_)]),
            "{evs:?}"
        );
    }

    /// AC-F6-05: command 다섯이 camelCase로 답하고, 선택은 저장하지 않으며(새 상태 = 아무것도 안 함) 설정 키가 늘지 않는다.
    /// 고를 수 없는 항목은 invalidInput
    #[test]
    fn commands_answer_and_nothing_is_saved() {
        let f = fixture();
        let before = invoke(&f.main, "get_settings", json!({})).unwrap();
        let host = Arc::new(Host::default());
        manage(&f, Arc::new(NoopAction), host.clone());
        let got = events(f.app.handle());

        let s = invoke(&f.main, "after_action_state", json!({})).unwrap();
        assert_eq!(
            s,
            json!({"choice":"nothing","sleep":"available","shutDown":"available",
                   "countdown":{"phase":"idle"},"closed":null,"failed":null})
        );
        let s = invoke(&f.main, "set_after_action", json!({"choice":"shutDown"})).unwrap();
        assert_eq!(s["choice"], json!("shutDown"));
        assert_eq!(
            got.lock().unwrap().last().unwrap()["choice"],
            json!("shutDown")
        );
        let s = invoke(&f.main, "set_after_action", json!({"choice":"sleep"})).unwrap();
        assert_eq!(s["choice"], json!("sleep"));
        // 카운트다운이 없으면 연장·취소·보임은 아무것도 바꾸지 않는다
        for (cmd, body) in [
            ("extend_countdown", json!({})),
            ("cancel_countdown", json!({})),
            ("countdown_visible", json!({"visible": true})),
        ] {
            invoke(&f.main, cmd, body).unwrap();
        }
        let s = invoke(&f.main, "after_action_state", json!({})).unwrap();
        assert_eq!(s["choice"], json!("sleep"));
        assert_eq!(s["countdown"], json!({"phase":"idle"}));
        // 설정 스냅샷: 키 집합이 그대로(선택을 저장하지 않는다, DC-F6.3)
        let after_set = invoke(&f.main, "get_settings", json!({})).unwrap();
        let keys = |v: &Value| v.as_object().unwrap().keys().cloned().collect::<Vec<_>>();
        assert_eq!(keys(&before), keys(&after_set));
        assert_eq!(before, after_set);
        // 재시작 = 새 상태: 기본값
        let fresh = AfterActionState::new(Arc::new(NoopAction), host);
        assert_eq!(
            fresh.snapshot().choice,
            chzzk_shell::dto::AfterActionChoice::Nothing
        );

        // 고를 수 없는 OS(macOS 실측 전): 켜기 거부, 상태에 이유 갈래
        let f = fixture();
        manage(
            &f,
            Arc::new(UnavailableAction(UnavailableReason::NotVerified)),
            Arc::new(Host::default()),
        );
        let s = invoke(&f.main, "after_action_state", json!({})).unwrap();
        assert_eq!(s["sleep"], json!("notVerified"));
        assert_eq!(s["shutDown"], json!("notVerified"));
        for c in ["sleep", "shutDown"] {
            let e = invoke(&f.main, "set_after_action", json!({ "choice": c })).unwrap_err();
            assert_eq!(e["code"], json!("invalidInput"), "{c}");
        }
        let s = invoke(&f.main, "set_after_action", json!({"choice":"nothing"})).unwrap();
        assert_eq!(s["choice"], json!("nothing"));
    }

    /// AC-F6-04: 1Hz 틱을 계속 돌려도 발동(창 앞으로·OS 알림·준비)은 한 번이다. 창이 비활성이면 경고 OS 알림 1회
    /// (알림 종류를 모두 꺼도, DC-F4.7)
    #[test]
    fn one_hz_ticks_fire_once() {
        let f = fixture();
        invoke(
            &f.main,
            "update_settings",
            json!({"patch": {"notifyCompleted": false, "notifyProblems": false}}),
        )
        .unwrap();
        let host = Arc::new(Host {
            focused: Some(false),
            ..Host::default()
        });
        let st = manage(&f, Arc::new(NoopAction), host.clone());
        let got = events(f.app.handle());
        let t0 = ClockRead::now();
        fire(&f, &st, AfterAction::ShutDown, t0);
        let done = [view(1, JobStatus::Completed)];
        for k in 2..20 {
            let evs = tick_with(f.app.handle(), &done, after(t0, k));
            assert!(evs.is_empty(), "{k}: {evs:?}");
        }
        assert_eq!(host.count("bring_forward"), 1);
        assert_eq!(
            host.count(&format!("notify:{NOTIFY_AFTER_DONE_SHUTDOWN_TITLE}")),
            1
        );
        let pending = got
            .lock()
            .unwrap()
            .iter()
            .filter(|v| v["countdown"]["phase"] == json!("pending"))
            .count();
        assert!(pending >= 1);
        assert_eq!(
            st.snapshot().countdown,
            chzzk_shell::dto::CountdownDto::Pending {
                op: chzzk_shell::dto::PowerOpDto::ShutDown
            }
        );

        // 창에 포커스가 있으면 OS 알림 없음(앱 안 D9만)
        let f = fixture();
        let host = Arc::new(Host {
            focused: Some(true),
            ..Host::default()
        });
        let st = manage(&f, Arc::new(NoopAction), host.clone());
        fire(&f, &st, AfterAction::Sleep, ClockRead::now());
        assert_eq!(host.count("bring_forward"), 1);
        assert!(!host.calls().iter().any(|c| c.starts_with("notify:")));
        let _ = NOTIFY_AFTER_DONE_SLEEP_TITLE;
    }

    /// F6-M3 리뷰 D1: 로그인이 풀리면(로그인 화면은 D9를 그리지 않고 D9 command는 gate에 막힌다) 보이던 카운트다운을
    /// 닫고(cancelled·항상 위 풀기·선택 아무것도 안 함) 몇 분이 지나도 실행·exit 0. 대기 중 선택도 되돌려 로그인 화면
    /// 뒤에서 발동(창 앞으로)하지 않는다. 상태 전달이 부르는 `on_signed_out`도 같은 처리다
    #[test]
    fn signed_out_closes_countdown_and_never_executes() {
        let worker = worker_server(None);
        let f = fixture_auth(&worker);
        // gate가 실제로 막는다(로그인 화면에서는 [취소]·보임 보고를 보낼 수 없다)
        assert_eq!(
            invoke(&f.main, "cancel_countdown", json!({})).unwrap_err()["code"],
            json!("notLoggedIn")
        );
        let host = Arc::new(Host::default());
        let st = manage(&f, Arc::new(NoopAction), host.clone());
        let got = events(f.app.handle());
        let h = f.app.handle().clone();
        // 로그인 중에 발동해 D9가 보이며 세던 상태(로그인 화면에서는 만들 수 없으므로 기계를 직접 움직인다)
        let t0 = ClockRead::now();
        st.with_machine(|m| {
            m.set_choice(
                AfterAction::ShutDown,
                PowerCapabilities::ALL_AVAILABLE,
                &[view(1, JobStatus::Running)],
            )
            .unwrap();
            assert!(m.observe(&[view(1, JobStatus::Completed)]).is_some());
            assert_eq!(m.set_visible(true, t0), None);
        });
        let done = [view(1, JobStatus::Completed)];
        assert_eq!(
            tick_with(&h, &done, after(t0, 1)),
            [AfterActionEvent::Closed(
                chzzk_shell::after_action::CloseReason::Cancelled
            )]
        );
        for k in 2..=120 {
            assert!(tick_with(&h, &done, after(t0, k)).is_empty(), "{k}");
        }
        assert_eq!(host.count("exit"), 0);
        assert_eq!(host.count("release_on_top"), 1);
        assert_eq!(
            st.snapshot().choice,
            chzzk_shell::dto::AfterActionChoice::Nothing
        );
        assert_eq!(
            got.lock().unwrap().last().unwrap()["closed"],
            json!("cancelled")
        );

        // 대기 중(발동 전)에 로그인이 풀림: 끝나도 발동하지 않는다(창이 로그인 화면 위에 항상 위로 남지 않는다)
        st.with_machine(|m| {
            m.set_choice(
                AfterAction::Sleep,
                PowerCapabilities::ALL_AVAILABLE,
                &[view(2, JobStatus::Running)],
            )
        })
        .unwrap();
        let t1 = ClockRead::now();
        assert!(tick_with(&h, &[view(2, JobStatus::Running)], t1).is_empty());
        assert!(tick_with(&h, &[view(2, JobStatus::Completed)], after(t1, 1)).is_empty());
        assert_eq!(host.count("bring_forward"), 0);
        assert_eq!(
            st.snapshot().choice,
            chzzk_shell::dto::AfterActionChoice::Nothing
        );

        // 상태 전달 경로(로그인 gate가 없는 빌드에서도 부르면 닫는다)
        let f = fixture();
        let host = Arc::new(Host::default());
        let st = manage(&f, Arc::new(NoopAction), host.clone());
        fire(&f, &st, AfterAction::ShutDown, ClockRead::now());
        invoke(&f.main, "countdown_visible", json!({"visible": true})).unwrap();
        assert_eq!(
            chzzk_app_lib::after_action::on_signed_out(f.app.handle()),
            Some(AfterActionEvent::Closed(
                chzzk_shell::after_action::CloseReason::Cancelled
            ))
        );
        assert_eq!(host.count("release_on_top"), 1);
        assert_eq!(
            st.snapshot().countdown,
            chzzk_shell::dto::CountdownDto::Idle
        );
    }

    /// F6-M3 리뷰 D2: '창 비활성'은 발동 순간의 상태다. 창을 앞으로 가져오면 포커스가 생기는 OS여도(복원·표시가
    /// 활성화) 발동 전에 비활성이었으면 경고 OS 알림이 나간다
    #[test]
    fn warning_uses_focus_before_bringing_forward() {
        for op in [AfterAction::ShutDown, AfterAction::Sleep] {
            let f = fixture();
            let host = Arc::new(Host {
                focused: Some(false),
                gains_focus: true,
                ..Host::default()
            });
            let st = manage(&f, Arc::new(NoopAction), host.clone());
            fire(&f, &st, op, ClockRead::now());
            assert_eq!(host.count("bring_forward"), 1);
            let t = chzzk_shell::notify::after_done_title(op.op().unwrap());
            assert_eq!(host.count(&format!("notify:{t}")), 1, "{op:?}");
        }
    }

    /// F6-M3 리뷰 D3: 틱이 발동을 처리하는 동안(창을 앞으로 가져오는 중) [취소]가 먼저 닫힘을 보내도, 틱이 뒤늦게
    /// 낡은 '준비' 상태를 보내지 않는다(이벤트 순서 = 상태가 바뀐 순서)
    #[test]
    fn stale_state_never_follows_closed_event() {
        let f = fixture();
        let (entered_tx, entered_rx) = std::sync::mpsc::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel();
        let host = Arc::new(Host::default());
        *host.pause.lock().unwrap() = Some((entered_tx, release_rx));
        let st = manage(&f, Arc::new(NoopAction), host.clone());
        let got = events(f.app.handle());
        let running = [view(1, JobStatus::Running)];
        st.with_machine(|m| {
            m.set_choice(
                AfterAction::ShutDown,
                PowerCapabilities::ALL_AVAILABLE,
                &running,
            )
        })
        .unwrap();
        let h = f.app.handle().clone();
        let t0 = ClockRead::now();
        assert!(tick_with(&h, &running, t0).is_empty());
        let ticker = std::thread::spawn(move || {
            tick_with(&h, &[view(1, JobStatus::Completed)], after(t0, 1))
        });
        entered_rx
            .recv_timeout(Duration::from_secs(10))
            .expect("발동 처리 시작");
        invoke(&f.main, "cancel_countdown", json!({})).unwrap();
        release_tx.send(()).unwrap();
        let evs = ticker.join().unwrap();
        assert!(matches!(evs.as_slice(), [AfterActionEvent::Prepare(_)]));
        let got = got.lock().unwrap().clone();
        let closed_at = got
            .iter()
            .position(|v| v["closed"] == json!("cancelled"))
            .expect("닫힘 이벤트");
        for v in &got[closed_at..] {
            assert_eq!(v["countdown"], json!({"phase":"idle"}), "{got:?}");
        }
    }

    /// AC-F6-06: 프런트가 D9가 보인다고 알리기 전에는 몇 분이 지나도 실행 0. 보였다 가려지면(다른 모달 대기열) 실행 0.
    /// 보이는 동안 30초를 세면 실행 → 종료 처리 → exit 1회. [취소]는 선택을 아무것도 안 함으로(C-f6 Esc·Enter 같은 길)
    #[test]
    fn countdown_counts_only_visible_time_through_commands() {
        let f = fixture();
        let host = Arc::new(Host::default());
        let st = manage(&f, Arc::new(NoopAction), host.clone());
        let h = f.app.handle().clone();
        let done = [view(1, JobStatus::Completed)];
        fire(&f, &st, AfterAction::ShutDown, ClockRead::now());
        let t = ClockRead::now();
        for k in 1..=600 {
            assert!(tick_with(&h, &done, after(t, k)).is_empty(), "{k}");
        }
        // 보임: 29초까지 실행 0, 30초에 실행
        invoke(&f.main, "countdown_visible", json!({"visible": true})).unwrap();
        let t = ClockRead::now();
        for k in 1..30 {
            assert!(tick_with(&h, &done, after(t, k)).is_empty(), "{k}");
        }
        assert_eq!(
            tick_with(&h, &done, after(t, 30)),
            [AfterActionEvent::Execute(PowerOp::ShutDown)]
        );
        wait_until("끄기 뒤 exit", 5, || host.count("exit") == 1);
        wait_until("선택 되돌림", 5, || {
            st.snapshot().choice == chzzk_shell::dto::AfterActionChoice::Nothing
        });

        // 보였다 바로 가려짐(다른 모달 대기열): 이후 틱은 세지 않는다
        let f = fixture();
        let host = Arc::new(Host::default());
        let st = manage(&f, Arc::new(NoopAction), host.clone());
        let h = f.app.handle().clone();
        fire(&f, &st, AfterAction::ShutDown, ClockRead::now());
        invoke(&f.main, "countdown_visible", json!({"visible": true})).unwrap();
        invoke(&f.main, "countdown_visible", json!({"visible": false})).unwrap();
        let t = ClockRead::now();
        for k in 1..=100 {
            assert!(tick_with(&h, &done, after(t, k)).is_empty(), "{k}");
        }
        assert_eq!(host.count("exit"), 0);
        assert!(matches!(
            st.snapshot().countdown,
            chzzk_shell::dto::CountdownDto::Counting {
                visible: false,
                remaining_secs: 30,
                ..
            }
        ));

        // [취소]: 닫힘 이벤트(cancelled)·선택 아무것도 안 함·항상 위 풀기
        let f = fixture();
        let host = Arc::new(Host::default());
        let st = manage(&f, Arc::new(NoopAction), host.clone());
        let got = events(f.app.handle());
        fire(&f, &st, AfterAction::Sleep, ClockRead::now());
        invoke(&f.main, "countdown_visible", json!({"visible": true})).unwrap();
        invoke(&f.main, "cancel_countdown", json!({})).unwrap();
        let last = got.lock().unwrap().last().unwrap().clone();
        assert_eq!(last["closed"], json!("cancelled"));
        assert_eq!(last["choice"], json!("nothing"));
        assert_eq!(last["countdown"], json!({"phase":"idle"}));
        assert_eq!(host.count("release_on_top"), 1);
    }

    /// Codex 리뷰 high 1: 폴더 고르기 창(네이티브 모달)이 떠 있는 동안은 D9가 보여도 세지 않고, 창이 닫히면 이어서 센다
    #[test]
    fn native_modal_guard_pauses_countdown() {
        let f = fixture();
        let host = Arc::new(Host::default());
        let st = manage(&f, Arc::new(NoopAction), host.clone());
        let h = f.app.handle().clone();
        let done = [view(1, JobStatus::Completed)];
        fire(&f, &st, AfterAction::ShutDown, ClockRead::now());
        invoke(&f.main, "countdown_visible", json!({"visible": true})).unwrap();
        let guard = NativeModalGuard::new(h.clone());
        // 표지는 실제 시계로 알린다: 가짜 틱이 실제 시각보다 잠에서 깸 문턱(10초) 넘게 앞서면 놓을 때 깸으로 닫힌다.
        // 그래서 가려진 동안은 5초만 흘리고 셈이 늘지 않았는지(남은 30초) 본다. 긴 가림은 셸 시험이 본다
        let t = ClockRead::now();
        for k in 1..=5 {
            assert!(tick_with(&h, &done, after(t, k)).is_empty(), "{k}");
        }
        assert!(matches!(
            st.snapshot().countdown,
            chzzk_shell::dto::CountdownDto::Counting {
                visible: false,
                remaining_secs: 30,
                ..
            }
        ));
        drop(guard);
        assert!(matches!(
            st.snapshot().countdown,
            chzzk_shell::dto::CountdownDto::Counting { visible: true, .. }
        ));
        let t = ClockRead::now();
        for k in 1..30 {
            assert!(tick_with(&h, &done, after(t, k)).is_empty(), "{k}");
        }
        assert_eq!(
            tick_with(&h, &done, after(t, 30)),
            [AfterActionEvent::Execute(PowerOp::ShutDown)]
        );
        // 상태가 없는 앱에서도 패닉하지 않는다
        let bare = fixture();
        drop(NativeModalGuard::new(bare.app.handle().clone()));
    }

    /// Codex 리뷰 high 2: `Execute`를 낸 틱 뒤 실행 전에 작업이 등록됐다 → 전원 요청 0·exit 0, 자동 중지(선택 유지)
    #[test]
    fn execute_rechecks_jobs_and_stops_when_work_appeared() {
        let server = hanging_server();
        let f = fixture_on(&server);
        let h = f.app.handle().clone();
        let host = Arc::new(Host::default());
        let power = Arc::new(Power {
            result: Ok(()),
            data: f.dir.path().to_path_buf(),
            seen: Mutex::new(Vec::new()),
            status: Mutex::new(None),
        });
        let st = manage(&f, power.clone(), host.clone());
        let got = events(&h);
        fire(&f, &st, AfterAction::ShutDown, ClockRead::now());
        st.with_machine(|m| {
            let t = ClockRead::now();
            m.set_visible(true, t);
            for k in 1..30 {
                assert_eq!(m.tick(after(t, k)), None);
            }
            assert_eq!(
                m.tick(after(t, 30)),
                Some(AfterActionEvent::Execute(PowerOp::ShutDown))
            );
        });
        start_hanging_job(&f);
        execute(&h, &st, PowerOp::ShutDown);
        assert!(power.seen.lock().unwrap().is_empty(), "전원 요청 0");
        assert_eq!(host.count("exit"), 0);
        let last = got.lock().unwrap().last().unwrap().clone();
        assert_eq!(last["closed"], json!("autoStopped"));
        assert_eq!(last["choice"], json!("shutDown"));
        assert_eq!(last["countdown"], json!({"phase":"idle"}));
        stop_all(&h);
    }

    fn crash_fixture() -> (Fixture, std::path::PathBuf) {
        let f = fixture();
        let data = f.dir.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        assert!(
            f.app
                .manage(CrashRun::begin(&data, chzzk_shell::jobs::now_secs()))
        );
        (f, data)
    }

    /// 잠자기 방지를 실제로 쥔 상태로 만든다(받는 중 + 설정 켬)
    fn hold_keep_awake(h: &AppHandle<MockRuntime>) {
        let s = h.state::<StatusState>();
        s.step(&[fake_running_job()], false, true);
        assert!(s.keep_awake_active());
    }

    fn fake_running_job() -> chzzk_shell::dto::JobDto {
        chzzk_shell::dto::JobDto {
            content: chzzk_core::ContentRef::Video { video_no: 1 },
            live_id: None,
            thumb: None,
            broadcast_at: None,
            recording_started_at: None,
            scheduled_at: None,
            id: JobId(9),
            url: "https://chzzk.naver.com/video/1".into(),
            title: "제목".into(),
            channel_name: "채널".into(),
            channel_id: None,
            kind: chzzk_shell::dto::ContentKindDto::Video,
            playback_kind: chzzk_core::PlaybackKind::Progressive,
            quality_label: "720p".into(),
            audio_only: false,
            output: "/v/제목.mp4".into(),
            status: JobStatus::Running,
            progress: None,
            error: None,
            partial_bytes: None,
            partial_total_bytes: None,
            final_bytes: None,
            missing: false,
            created_at: 0,
            finished_at: None,
            stopped_at: None,
            range: None,
            live_end: None,
            chat: None,
        }
    }

    /// AC-F6-09: 끄기 실행은 요청 순간에 표지가 `clean`이고 잠자기 방지가 놓였으며, 성공이면 exit 1회. D1(close-requested)
    /// 0회, Worker 요청 0. 실패면 표지를 `running`으로 되돌리고 앱 유지(exit 0)·실패 이벤트·선택 아무것도 안 함
    #[test]
    fn shut_down_execution_order_failure_no_d1_no_network() {
        let worker = worker_server(None);
        for ok in [true, false] {
            let (f, data) = crash_fixture();
            let h = f.app.handle().clone();
            hold_keep_awake(&h);
            let host = Arc::new(Host::default());
            let power = Arc::new(Power {
                result: if ok {
                    Ok(())
                } else {
                    Err(PowerActionError::Failed("요청: 코드 0x00000005".into()))
                },
                data: data.clone(),
                seen: Mutex::new(Vec::new()),
                status: Mutex::new(Some(h.clone())),
            });
            let st = manage(&f, power.clone(), host.clone());
            let closes = close_requests(&h);
            let got = events(&h);
            let requests_before = tauri::async_runtime::block_on(worker.received_requests())
                .unwrap_or_default()
                .len();
            fire(&f, &st, AfterAction::ShutDown, ClockRead::now());
            st.with_machine(|m| {
                let t = ClockRead::now();
                m.set_visible(true, t);
                for k in 1..30 {
                    assert_eq!(m.tick(after(t, k)), None);
                }
                assert_eq!(
                    m.tick(after(t, 30)),
                    Some(AfterActionEvent::Execute(PowerOp::ShutDown))
                );
            });
            execute(&h, &st, PowerOp::ShutDown);

            assert_eq!(
                power.seen.lock().unwrap().as_slice(),
                ["shut_down marker=Some(Clean) keep_awake=Some(false)"]
            );
            let marker = CrashStore::new(&data).marker().unwrap().state;
            if ok {
                assert_eq!(marker, ExitState::Clean);
                assert_eq!(host.count("exit"), 1);
                assert_eq!(got.lock().unwrap().last().unwrap()["failed"], json!(null));
            } else {
                assert_eq!(marker, ExitState::Running, "실패면 표지를 되돌린다");
                assert_eq!(host.count("exit"), 0, "앱 유지");
                let last = got.lock().unwrap().last().unwrap().clone();
                assert_eq!(last["failed"], json!("shutDown"));
                assert_eq!(last["choice"], json!("nothing"));
            }
            assert_eq!(
                st.snapshot().choice,
                chzzk_shell::dto::AfterActionChoice::Nothing
            );
            assert!(closes.lock().unwrap().is_empty(), "D1 0회");
            let requests_after = tauri::async_runtime::block_on(worker.received_requests())
                .unwrap_or_default()
                .len();
            assert_eq!(requests_before, requests_after, "종료 경로 송신 0");
        }
    }

    /// 절전 실행: 표지를 쓰지 않고(앱 계속) exit 0, 요청 순간 잠자기 방지가 놓여 있다(DC-F6.15 가드 해제 단언)
    #[test]
    fn sleep_execution_keeps_the_app_and_releases_keep_awake() {
        let (f, data) = crash_fixture();
        let h = f.app.handle().clone();
        hold_keep_awake(&h);
        let host = Arc::new(Host::default());
        let power = Arc::new(Power {
            result: Ok(()),
            data: data.clone(),
            seen: Mutex::new(Vec::new()),
            status: Mutex::new(Some(h.clone())),
        });
        let st = manage(&f, power.clone(), host.clone());
        fire(&f, &st, AfterAction::Sleep, ClockRead::now());
        st.with_machine(|m| {
            let t = ClockRead::now();
            m.set_visible(true, t);
            // 틱은 1초씩(한 번에 30초를 넘기면 잠에서 깸으로 본다)
            for k in 1..30 {
                assert_eq!(m.tick(after(t, k)), None);
            }
            assert_eq!(
                m.tick(after(t, 30)),
                Some(AfterActionEvent::Execute(PowerOp::Sleep))
            );
        });
        execute(&h, &st, PowerOp::Sleep);
        assert_eq!(
            power.seen.lock().unwrap().as_slice(),
            ["sleep marker=Some(Running) keep_awake=Some(false)"]
        );
        assert_eq!(host.count("exit"), 0);
        assert_eq!(
            CrashStore::new(&data).marker().unwrap().state,
            ExitState::Running
        );
        assert_eq!(
            st.snapshot().choice,
            chzzk_shell::dto::AfterActionChoice::Nothing
        );
    }
}

/// 채널 목록 command 넷과 `thumb:` 주소의 배선(channel-library.md §5.4·§5.5·§5.8). 판정 자체는 셸 시험이 본다.
#[test]
fn channel_lists_and_thumbnails_over_ipc() {
    use chzzk_app_lib::thumb_protocol;
    let read = |rel: &str| {
        std::fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../../testdata/{rel}")),
        )
        .unwrap()
    };
    let (api, worker) = (
        tauri::async_runtime::block_on(MockServer::start()),
        worker_server(None),
    );
    tauri::async_runtime::block_on(async {
        let body = |s: String| ResponseTemplate::new(200).set_body_raw(s, "application/json");
        let videos = read("channel/videos_page0.json")
            .replace("https://video-phinf.pstatic.net", &api.uri());
        for (page, text) in [("0", videos), ("1", read("channel/videos_page1.json"))] {
            Mock::given(path(format!("/service/v1/channels/{CH}/videos")))
                .and(wiremock::matchers::query_param("page", page))
                .respond_with(body(text))
                .mount(&api)
                .await;
        }
        Mock::given(path(format!("/service/v1/channels/{CH}/clips")))
            .respond_with(body(read("channel/clips_empty.json")))
            .mount(&api)
            .await;
        Mock::given(path(format!("/service/v3/channels/{CH}/live-detail")))
            .respond_with(body(read("live/live_detail_closed.json")))
            .mount(&api)
            .await;
        Mock::given(wiremock::matchers::path_regex(r"\.jpg$"))
            .respond_with(
                ResponseTemplate::new(200).set_body_bytes(
                    std::fs::read(
                        Path::new(env!("CARGO_MANIFEST_DIR"))
                            .join("../../testdata/synthetic/thumb.jpg"),
                    )
                    .unwrap(),
                ),
            )
            .mount(&api)
            .await;
    });
    let dir = TempDir::new().unwrap();
    save_session(dir.path(), &worker);
    let state = App::open_with_auth(
        paths(dir.path()),
        chzzk_core::ClientConfig {
            allow_loopback_http_images: true,
            ..client_config(&api)
        },
        None,
        chzzk_app_lib::tokio_handle(),
        AuthSetup::Enabled {
            base: WorkerBase::parse(&worker.uri()).unwrap(),
            app_version: "0.1.0".into(),
        },
    )
    .unwrap();
    thumb_protocol::configure(&state, None);
    let f = fixture_with(dir, state);

    let mut mine = invoke(&f.main, "list_channels", json!({})).unwrap();
    let photo = mine[0]["photo"].take();
    assert_eq!(
        mine,
        json!([{ "channelId": CH, "channelName": "채널", "own": true, "photo": null }])
    );
    let base = thumb_protocol::thumb_base_for(cfg!(windows));
    let photo = photo.as_str().unwrap();
    assert!(photo.starts_with(&format!("{base}/p/{CH}?")), "{photo}");
    let id = json!({ "channelId": CH });
    let videos = invoke(&f.main, "list_channel_videos", id.clone()).unwrap();
    assert_eq!(videos["channelId"], json!(CH));
    assert_eq!(videos["error"], Value::Null);
    let clips = invoke(
        &f.main,
        "list_channel_clips",
        json!({ "channelId": CH, "cursor": null }),
    )
    .unwrap();
    assert_eq!(
        (&clips["clips"], &clips["nextCursor"]),
        (&json!([]), &Value::Null)
    );
    assert_eq!(
        invoke(&f.main, "channel_live_status", id).unwrap(),
        json!({ "channelId": CH, "live": null })
    );
    let other = "0".repeat(32);
    for name in [
        "list_channel_videos",
        "list_channel_clips",
        "channel_live_status",
        "link_channel_library",
    ] {
        let e = invoke(&f.main, name, json!({ "channelId": other })).unwrap_err();
        assert_eq!(e["code"], json!("notOwnContent"), "{name}");
    }

    let src = videos["videos"]
        .as_array()
        .unwrap()
        .iter()
        .find_map(|v| v["thumbnail"].as_str())
        .unwrap();
    assert!(src.starts_with(&format!("{base}/v/")), "{src}");
    let get = |label: &str| {
        tauri::async_runtime::block_on(thumb_protocol::serve(
            f.app.handle(),
            label,
            &watch_get(src, None),
        ))
    };
    let r = get("main");
    assert_eq!(r.status().as_u16(), 200);
    assert_eq!(r.headers()["content-type"], "image/jpeg");
    assert_eq!(get("other").status().as_u16(), 403);
}

/// 앱 상태가 없으면 503, 주소의 base는 OS별이고 CSP `img-src`가 둘 다 연다(출처 값은 `tauri-conf.test.ts`가 본다).
#[test]
fn thumb_protocol_without_app_state_503() {
    use chzzk_app_lib::thumb_protocol::{THUMB_SCHEME, register, serve, thumb_base_for};
    let app = register(mock_builder())
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    let src = format!("{}/v/1", thumb_base_for(cfg!(windows)));
    let r = tauri::async_runtime::block_on(serve(app.handle(), "main", &watch_get(&src, None)));
    assert_eq!(r.status().as_u16(), 503);
    assert_eq!(THUMB_SCHEME, "thumb");
    let conf: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let img = conf["app"]["security"]["csp"]["img-src"].as_str().unwrap();
    for part in ["thumb:", &thumb_base_for(true)] {
        assert!(img.split(' ').any(|p| p == part), "{part}: {img}");
    }
    assert_eq!(thumb_base_for(false), "thumb://localhost");
}

/// 웹 화면의 [VOD 클립 다운로더로 열기](ADR-1001): 받은 채널을 알리고, 프런트가 한 번 가져간다. 모르는 주소는 버린다
#[test]
fn open_channel_address_reaches_the_front_once() {
    let f = fixture();
    let heard = Arc::new(AtomicUsize::new(0));
    let n = heard.clone();
    f.main.listen(OPEN_CHANNEL, move |_| {
        n.fetch_add(1, Ordering::SeqCst);
    });
    let id = "0".repeat(30) + "b2";
    let url = |s: String| tauri::Url::parse(&s).unwrap();
    let app = f.app.handle();
    chzzk_app_lib::deep_link::open(app, &[url(format!("{SCHEME}://video/{id}"))]);
    assert_eq!(f.app.state::<PendingChannel>().take(), None);
    assert_eq!(heard.load(Ordering::SeqCst), 0);
    chzzk_app_lib::deep_link::open(app, &[url(format!("{SCHEME}://channel/{id}"))]);
    assert_eq!(heard.load(Ordering::SeqCst), 1);
    assert_eq!(
        f.app.state::<PendingChannel>().take().as_deref(),
        Some(&*id)
    );
    assert_eq!(f.app.state::<PendingChannel>().take(), None);
}
