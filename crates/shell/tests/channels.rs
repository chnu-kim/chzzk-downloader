//! 채널 목록·방송 상태·썸네일과 `App` 배선(channel-library.md §5.4·§5.5·§9.1, app.md 구현 중 변경 983).
//! 네트워크는 wiremock뿐이고 채널·영상 값은 모두 합성이다.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chzzk_core::{ClientConfig, ContentRef, Endpoints, PlaybackKind, RetryPolicy, Secret};
use chzzk_shell::auth::{
    AuthPhase, AuthStatus, DelegatedChannel, SessionStore, StoredSession, WorkerBase,
};
use chzzk_shell::dto::{EnqueueRequest, JobEvent, JobStatus, OnExisting};
use chzzk_shell::library::{LIBRARY_VERSION, LibraryRecord, LiveInfo, Origin};
use chzzk_shell::services::AppPaths;
use chzzk_shell::watch::ReqCtx;
use chzzk_shell::{App, AuthSetup, ErrorCode};
use http::{Request, Response};
use tempfile::TempDir;
use time::OffsetDateTime;
use url::Url;
use wiremock::matchers::{path, path_regex, query_param, query_param_is_missing};
use wiremock::{Mock, MockServer, ResponseTemplate};

/// 로그인한 채널(생방송 fixture의 채널)
const OWN: &str = "000000000000000000000000000000e5";
/// 맡은 채널: 영상 fixture와 클립 fixture의 채널
const VIDEOS: &str = "000000000000000000000000000000b2";
const CLIPS: &str = "000000000000000000000000000000c3";
const OTHER: &str = "000000000000000000000000000000a1";
const LIVE_ID: u64 = 9000003;

fn fixture(rel: &str) -> Vec<u8> {
    let p = format!("{}/../../{rel}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read(&p).unwrap_or_else(|e| panic!("{p}: {e}"))
}

/// fixture의 그림·미디어 서버를 mock으로 바꾼 JSON 응답.
fn json(rel: &str, base: &str) -> ResponseTemplate {
    let mut s = String::from_utf8(fixture(rel)).unwrap();
    for host in [
        "video-phinf.pstatic.net",
        "img.example.invalid",
        "hls.example.invalid",
    ] {
        s = s.replace(&format!("https://{host}"), base);
    }
    ResponseTemplate::new(200).set_body_raw(s, "application/json")
}

fn jpg() -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_bytes(fixture("testdata/synthetic/thumb.jpg"))
}

async fn mount(server: &MockServer, at: impl wiremock::Match + 'static, r: ResponseTemplate) {
    Mock::given(at).respond_with(r).mount(server).await;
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
    .with_cache(root.join("cache"))
}

struct Env {
    dir: TempDir,
    api: MockServer,
    worker: MockServer,
}

impl Env {
    async fn new() -> Self {
        Env {
            dir: TempDir::new().unwrap(),
            api: MockServer::start().await,
            worker: MockServer::start().await,
        }
    }

    fn root(&self) -> &Path {
        self.dir.path()
    }

    fn save_session(&self, is_admin: bool) {
        let verified = OffsetDateTime::now_utc() - time::Duration::hours(1);
        std::fs::create_dir_all(self.root().join("config")).unwrap();
        let base = WorkerBase::parse(&self.worker.uri()).unwrap();
        SessionStore::new(self.root().join("config"), &base)
            .save(&StoredSession {
                channel_id: OWN.into(),
                channel_name: "내채널".into(),
                is_admin,
                access_token: Secret::new(format!("cda_{}", "A".repeat(43))),
                access_expires_at: verified + time::Duration::hours(24),
                refresh_token: Secret::new(format!("cdr_{}", "B".repeat(43))),
                refresh_expires_at: verified + time::Duration::days(30),
                verified_at: verified,
                delegated_channels: [VIDEOS, CLIPS]
                    .map(|id| DelegatedChannel {
                        channel_id: id.into(),
                        channel_name: "맡은채널".into(),
                    })
                    .into(),
            })
            .unwrap();
    }

    /// 쿠키를 켠 앱. 이 시험의 어떤 요청에도 쿠키가 없어야 한다(`assert_no_cookie`).
    fn open(&self) -> App {
        self.open_at(&self.api.uri())
    }

    /// 치지직 주소가 `api`인 앱.
    fn open_at(&self, api: &str) -> App {
        let base = Url::parse(api).unwrap();
        let app = App::open_with_auth(
            paths(self.root()),
            ClientConfig {
                endpoints: Endpoints {
                    chzzk_api: base.clone(),
                    vodplay_api: base,
                },
                retry: RetryPolicy {
                    max_attempts: 1,
                    patience: Duration::ZERO,
                    ..RetryPolicy::default()
                },
                live_poll_interval: Duration::from_millis(1),
                live_idle_check: Duration::from_millis(60),
                image_timeout: Duration::from_secs(5),
                allow_loopback_http_images: true,
                ..ClientConfig::default()
            },
            None,
            tokio::runtime::Handle::current(),
            AuthSetup::Enabled {
                base: WorkerBase::parse(&self.worker.uri()).unwrap(),
                app_version: "0.1.0".into(),
            },
        )
        .unwrap();
        app.settings
            .set_naver_cookies("AUTSECRET", "SESSECRET")
            .unwrap();
        app
    }

    async fn signed_in() -> (Self, App) {
        let e = Self::new().await;
        e.save_session(false);
        let app = e.open();
        (e, app)
    }

    async fn mount_videos(&self) {
        for i in 0..2 {
            Mock::given(path(format!("/service/v1/channels/{VIDEOS}/videos")))
                .and(query_param("page", i.to_string()))
                .respond_with(json(
                    &format!("testdata/channel/videos_page{i}.json"),
                    &self.api.uri(),
                ))
                .mount(&self.api)
                .await;
        }
    }

    async fn mount_clips(&self) {
        Mock::given(path(format!("/service/v1/channels/{CLIPS}/clips")))
            .and(query_param_is_missing("clipUID"))
            .respond_with(json("testdata/channel/clips_page0.json", &self.api.uri()))
            .mount(&self.api)
            .await;
        Mock::given(path(format!("/service/v1/channels/{CLIPS}/clips")))
            .and(query_param("clipUID", "ListClip02"))
            .respond_with(json("testdata/channel/clips_page1.json", &self.api.uri()))
            .mount(&self.api)
            .await;
    }

    async fn hits(&self, p: &str) -> usize {
        let all = self.api.received_requests().await.unwrap();
        all.iter().filter(|r| r.url.path() == p).count()
    }

    /// 목록·상태·그림 요청에는 쿠키가 없다.
    async fn assert_no_cookie(&self) {
        for r in self.api.received_requests().await.unwrap() {
            let p = r.url.path();
            if p.contains("/channels/") || p.ends_with(".jpg") {
                assert!(!r.headers.contains_key("cookie"), "{p}");
            }
        }
    }

    /// 저장을 마친 그림 수. 쓰는 도중의 임시 파일(`.img.XXXXXX.tmp`)은 세지 않는다
    fn kept(&self) -> usize {
        std::fs::read_dir(self.root().join("data/thumbs")).map_or(0, |d| {
            d.flatten()
                .filter(|e| e.path().extension().is_some_and(|x| x == "img"))
                .count()
        })
    }
}

/// 주소로 그림 한 장을 읽는다(웹뷰 `<img>`처럼 `Origin` 없이).
async fn get(app: &App, address: &str) -> Response<Vec<u8>> {
    let req = Request::get(address).body(Vec::new()).unwrap();
    let ctx = ReqCtx {
        webview_label: "main",
    };
    app.thumbs.handle(&req, ctx).await
}

async fn until(what: &str, mut f: impl FnMut() -> bool) {
    for _ in 0..500 {
        if f() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("{what}");
}

fn signed_out() -> AuthStatus {
    AuthStatus {
        phase: AuthPhase::SignedOut,
        reason: None,
        channel_id: None,
        channel_name: None,
        is_admin: false,
        pending: None,
        offline: None,
        verified_at: None,
        has_session: false,
        delegated_channels: vec![],
        delegations_verified: false,
        delegations_checked_at: None,
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn lists_my_channel_first_then_delegated() {
    let (_e, app) = Env::signed_in().await;
    let got = app.list_channels().unwrap();
    let ids: Vec<_> = got.iter().map(|c| (c.channel_id.as_str(), c.own)).collect();
    assert_eq!(ids, [(OWN, true), (VIDEOS, false), (CLIPS, false)]);
    assert_eq!(got[0].channel_name, "내채널");

    let e = Env::new().await;
    assert_eq!(
        e.open().list_channels().unwrap_err().code,
        ErrorCode::NotLoggedIn
    );
}

/// 맡지 않은 채널은 요청 없이 거부한다. 관리자도 목록은 열지 않는다(§1.2).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn other_channels_are_refused_without_a_request() {
    for admin in [false, true] {
        let e = Env::new().await;
        e.save_session(admin);
        let app = e.open();
        for (id, code) in [
            (OTHER, ErrorCode::NotOwnContent),
            ("../../x", ErrorCode::InvalidInput),
            ("", ErrorCode::InvalidInput),
        ] {
            assert_eq!(app.channels.videos(id).await.unwrap_err().code, code);
            assert_eq!(app.channels.clips(id, None).await.unwrap_err().code, code);
            assert_eq!(app.channels.live_status(id).await.unwrap_err().code, code);
        }
        assert!(e.api.received_requests().await.unwrap().is_empty());
    }
    // 로그인 전, 그리고 로그인을 쓰지 않는 빌드
    let e = Env::new().await;
    assert_eq!(
        e.open().channels.videos(OWN).await.unwrap_err().code,
        ErrorCode::NotLoggedIn
    );
}

/// 받는 사이 로그아웃하면 받은 목록을 주지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn signing_out_meanwhile_discards_the_response() {
    let (e, app) = Env::signed_in().await;
    mount(
        &e.api,
        path(format!("/service/v1/channels/{VIDEOS}/videos")),
        json("testdata/channel/videos_empty.json", "").set_delay(Duration::from_millis(400)),
    )
    .await;
    let channels = app.channels.clone();
    let late = tokio::spawn(async move { channels.videos(VIDEOS).await });
    tokio::time::sleep(Duration::from_millis(100)).await;
    app.auth_logout().await.unwrap();
    assert_eq!(
        late.await.unwrap().unwrap_err().code,
        ErrorCode::NotLoggedIn
    );
    assert!(!e.root().join("cache/lists").exists(), "저장하지도 않는다");
}

/// 마지막 목록을 저장하고, 못 불러오면 그것을 언제 것인지·왜인지와 함께 준다. 앱을 다시 켜도 같다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn last_list_survives_offline_and_restart() {
    let (e, app) = Env::signed_in().await;
    // 저장한 것이 없으면 오류 그대로다
    assert!(app.channels.videos(VIDEOS).await.is_err());
    e.mount_videos().await;
    e.mount_clips().await;
    let fresh = app.channels.videos(&VIDEOS.to_uppercase()).await.unwrap();
    assert_eq!(fresh.channel_id, VIDEOS, "어느 채널의 응답인지 알 수 있다");
    let nos: Vec<u64> = fresh.videos.iter().map(|v| v.video_no).collect();
    assert_eq!(nos, [9000103, 9000102, 9000101]);
    assert!(fresh.error.is_none() && !fresh.truncated && fresh.fetched_at > 0);
    // 화면에는 앱 전용 주소만 간다
    let shown = serde_json::to_string(&fresh).unwrap();
    assert!(!shown.contains(&e.api.uri()) && !shown.contains("pstatic"));
    let thumb = fresh.videos[0].thumbnail.clone().unwrap();
    assert!(
        thumb.starts_with("thumb://localhost/v/9000103?v="),
        "{thumb}"
    );
    assert_eq!(fresh.videos[1].thumbnail, None);

    let page = app.channels.clips(CLIPS, None).await.unwrap();
    assert_eq!(page.next_cursor.as_deref(), Some("ListClip02"));
    let more = app
        .channels
        .clips(CLIPS, page.next_cursor.as_deref())
        .await
        .unwrap();
    assert_eq!((more.clips.len(), more.next_cursor), (1, None));
    assert!(!more.truncated);

    e.api.reset().await;
    mount(
        &e.api,
        path_regex("/service/.*"),
        ResponseTemplate::new(503),
    )
    .await;
    for app in [app, e.open()] {
        let saved = app.channels.videos(VIDEOS).await.unwrap();
        assert_eq!(saved.videos, fresh.videos);
        assert_eq!(saved.fetched_at, fresh.fetched_at);
        assert_eq!(saved.error.unwrap().code, ErrorCode::Http);
        let clips = app.channels.clips(CLIPS, None).await.unwrap();
        assert_eq!(clips.clips.len(), 3, "내려가며 본 것까지");
        assert!(clips.error.is_some() && clips.next_cursor.is_none());
        // 다른 채널의 저장 목록으로 새지 않는다
        assert!(app.channels.videos(OWN).await.is_err());
        // 다음 쪽은 저장한 것으로 대신하지 않는다
        assert!(app.channels.clips(CLIPS, Some("ListClip02")).await.is_err());
        // 방송 상태는 옛 것을 주지 않는다
        assert!(app.channels.live_status(OWN).await.is_err());
    }
    // 깨진 파일은 없는 것으로 본다
    let file = e.root().join(format!("cache/lists/{VIDEOS}.videos.json"));
    std::fs::write(file, b"{").unwrap();
    assert!(e.open().channels.videos(VIDEOS).await.is_err());
    e.assert_no_cookie().await;
}

/// 요청이 너무 많다는 답(429)을 받으면 한동안 어느 목록도 묻지 않고, 저장해 둔 목록을 그 오류와 함께 준다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn too_many_requests_stops_asking_for_a_while() {
    let (e, app) = Env::signed_in().await;
    e.mount_videos().await;
    let fresh = app.channels.videos(VIDEOS).await.unwrap();
    e.api.reset().await;
    mount(
        &e.api,
        path_regex("/service/.*"),
        ResponseTemplate::new(429),
    )
    .await;
    for _ in 0..3 {
        let saved = app.channels.videos(VIDEOS).await.unwrap();
        assert_eq!(saved.videos, fresh.videos);
        assert_eq!(saved.error.unwrap().code, ErrorCode::Http);
    }
    assert!(app.channels.clips(CLIPS, None).await.is_err());
    assert!(app.channels.live_status(OWN).await.is_err());
    assert_eq!(e.api.received_requests().await.unwrap().len(), 1);
}

/// 우리가 준 적 없는 커서는 부르지 않는다. 첫 쪽을 다시 부르거나 로그아웃하면 앞서 준 커서도 잊는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn unknown_clip_cursors_are_refused() {
    let (e, app) = Env::signed_in().await;
    e.mount_clips().await;
    let bad = async |c: &str| {
        let r = app.channels.clips(CLIPS, Some(c)).await;
        assert_eq!(r.unwrap_err().code, ErrorCode::InvalidInput, "{c}");
    };
    bad("ListClip02").await;
    app.channels.clips(CLIPS, None).await.unwrap();
    bad("Other").await;
    // 같은 쪽을 다시 불러도 된다(재시도)
    for _ in 0..2 {
        assert!(app.channels.clips(CLIPS, Some("ListClip02")).await.is_ok());
    }
    app.on_auth_status(&signed_out());
    bad("ListClip02").await;
}

/// 되풀이되는 커서에서 멈추고 끊겼다고 알린다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn repeated_clip_cursor_stops() {
    let (e, app) = Env::signed_in().await;
    mount(
        &e.api,
        path(format!("/service/v1/channels/{CLIPS}/clips")),
        json("testdata/channel/clips_page0.json", &e.api.uri()),
    )
    .await;
    let first = app.channels.clips(CLIPS, None).await.unwrap();
    let second = app
        .channels
        .clips(CLIPS, first.next_cursor.as_deref())
        .await
        .unwrap();
    assert_eq!((second.next_cursor, second.truncated), (None, true));
}

/// 늦게 온 앞 응답은 자기 채널을 밝히고, 같은 채널의 새 목록을 덮어쓰지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn late_responses_do_not_replace_newer_lists() {
    let (e, app) = Env::signed_in().await;
    let calls = Arc::new(AtomicUsize::new(0));
    let (n, base) = (calls.clone(), e.api.uri());
    Mock::given(path(format!("/service/v1/channels/{CLIPS}/clips")))
        .respond_with(move |_: &wiremock::Request| {
            if n.fetch_add(1, Ordering::SeqCst) == 0 {
                json("testdata/channel/clips_page0.json", &base)
                    .set_delay(Duration::from_millis(600))
            } else {
                json("testdata/channel/clips_page1.json", &base)
            }
        })
        .mount(&e.api)
        .await;
    e.mount_videos().await;
    let channels = app.channels.clone();
    let late = tokio::spawn(async move { channels.clips(CLIPS, None).await });
    until("앞 요청", || calls.load(Ordering::SeqCst) == 1).await;
    // 그 사이 다른 채널로 바꿨다가 돌아와 새로 불렀다
    assert_eq!(
        app.channels.videos(VIDEOS).await.unwrap().channel_id,
        VIDEOS
    );
    let newer = app.channels.clips(CLIPS, None).await.unwrap();
    assert_eq!(newer.clips.len(), 1);
    let late = late.await.unwrap().unwrap();
    assert_eq!(late.channel_id, CLIPS);
    assert_eq!((late.next_cursor, late.truncated), (None, true));

    e.api.reset().await;
    let saved = app.channels.clips(CLIPS, None).await.unwrap();
    assert_eq!(saved.clips, newer.clips, "저장된 것은 새 목록이다");
}

/// 그림은 목록에서 본 것만 준다. 한 번 받으면 다시 받지 않고, 캐시를 비우면 다시 받는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn thumbnails_are_served_from_the_cache() {
    const IMG: &str = "/fake/v9000103.jpg";
    let (e, app) = Env::signed_in().await;
    e.mount_videos().await;
    mount(&e.api, path(IMG), jpg()).await;
    // 목록을 보기 전에는 없는 주소다
    assert_eq!(get(&app, "thumb://localhost/v/9000103").await.status(), 404);
    let list = app.channels.videos(VIDEOS).await.unwrap();
    let address = list.videos[0].thumbnail.clone().unwrap();
    for _ in 0..3 {
        let r = get(&app, &address).await;
        assert_eq!(r.status(), 200);
        assert_eq!(r.headers()["content-type"], "image/jpeg");
        assert_eq!(r.headers()["x-content-type-options"], "nosniff");
        assert_eq!(*r.body(), fixture("testdata/synthetic/thumb.jpg"));
    }
    assert_eq!(e.hits(IMG).await, 1);
    app.thumbs.clear_cache().await;
    assert_eq!(get(&app, &address).await.status(), 200);
    assert_eq!(e.hits(IMG).await, 2);

    // 서버에 없는 그림, 경로 조작
    let gone = list.videos[2].thumbnail.clone().unwrap();
    assert_eq!(get(&app, &gone).await.status(), 404);
    for bad in ["/v/../../data/session.json", "/c/%2e%2e%2fx", "/v/", "/"] {
        let r = get(&app, &format!("thumb://localhost{bad}")).await;
        assert_eq!(r.status(), 404, "{bad}");
    }
    // 다른 창·다른 출처·다른 메서드
    let send = async |label: &str, method: &str, origin: Option<&str>| {
        let mut b = Request::builder().method(method).uri(&address);
        if let Some(o) = origin {
            b = b.header("origin", o);
        }
        let ctx = ReqCtx {
            webview_label: label,
        };
        let r = app.thumbs.handle(&b.body(Vec::new()).unwrap(), ctx).await;
        r.status().as_u16()
    };
    assert_eq!(send("main", "GET", Some("tauri://localhost")).await, 200);
    assert_eq!(send("main", "GET", Some("https://evil.invalid")).await, 403);
    assert_eq!(send("other", "GET", None).await, 403);
    assert_eq!(send("main", "POST", None).await, 405);
    e.assert_no_cookie().await;

    app.auth_logout().await.unwrap();
    assert_eq!(get(&app, &address).await.status(), 403);
}

/// 채널 사진: 목록에 준 채널만, 캐시가 하루 안 됐으면 묻지 않고, 지나면 다시 묻는다. 못 받으면 있던 것, 내렸으면 없음.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn channel_photos_refresh_once_a_day() {
    const IMG: &str = "/fake/profile.png";
    let info = format!("/service/v1/channels/{VIDEOS}");
    let (e, app) = Env::signed_in().await;
    // 목록에 주기 전에는 없는 주소다
    let bare = format!("thumb://localhost/p/{VIDEOS}");
    assert_eq!(get(&app, &bare).await.status(), 404);
    let list = app.list_channels().unwrap();
    let address = list[1].photo.clone().unwrap();
    assert!(address.starts_with(&bare), "{address}");
    let other = "thumb://localhost/p/000000000000000000000000000000e5";
    assert_eq!(get(&app, other).await.status(), 404);

    let shown = |body: &str| json(&format!("testdata/channel/{body}"), &e.api.uri());
    mount(&e.api, path(IMG), jpg()).await;
    let ok = Mock::given(path(info.clone()))
        .respond_with(shown("info.json"))
        .mount_as_scoped(&e.api)
        .await;
    // 위 막대·메뉴·홈이 한꺼번에 불러도 한 번만 받는다
    let (a, b) = tokio::join!(get(&app, &address), get(&app, &address));
    assert_eq!((a.status().as_u16(), b.status().as_u16()), (200, 200));
    assert_eq!((e.hits(&info).await, e.hits(IMG).await), (1, 1));

    // 다시 켜도 캐시를 쓴다. 하루가 지나면 다시 묻는다
    drop(app);
    let age = |secs: u64| {
        for f in std::fs::read_dir(e.root().join("cache/thumbs")).unwrap() {
            std::fs::File::options()
                .write(true)
                .open(f.unwrap().path())
                .unwrap()
                .set_modified(std::time::SystemTime::now() - Duration::from_secs(secs))
                .unwrap();
        }
    };
    let app = e.open();
    app.list_channels().unwrap();
    age(23 * 3600);
    assert_eq!(get(&app, &address).await.status(), 200);
    assert_eq!(e.hits(&info).await, 1);
    age(25 * 3600);
    assert_eq!(get(&app, &address).await.status(), 200);
    assert_eq!((e.hits(&info).await, e.hits(IMG).await), (2, 2));
    drop(ok);

    // 서버가 실패하면 예전 사진을 주고 곧바로 다시 묻지 않는다
    let down = Mock::given(path(info.clone()))
        .respond_with(ResponseTemplate::new(503))
        .mount_as_scoped(&e.api)
        .await;
    age(25 * 3600);
    for _ in 0..2 {
        assert_eq!(get(&app, &address).await.status(), 200);
    }
    drop(down);

    // 사진을 내렸으면 예전 사진을 보이지 않는다
    let app = e.open();
    app.list_channels().unwrap();
    let gone = Mock::given(path(info.clone()))
        .respond_with(shown("info_no_image.json"))
        .expect(1)
        .mount_as_scoped(&e.api)
        .await;
    for _ in 0..2 {
        assert_eq!(get(&app, &address).await.status(), 404);
    }
    drop(gone);
    for r in e.api.received_requests().await.unwrap() {
        assert!(!r.headers.contains_key("cookie"), "{}", r.url.path());
    }
    app.auth_logout().await.unwrap();
    assert_eq!(get(&app, &address).await.status(), 403);
}

/// 허용하지 않은 서버의 그림은 주소를 만들지 않는다(저장해 둔 목록을 고쳐도 같다).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn foreign_image_hosts_get_no_address() {
    let (e, app) = Env::signed_in().await;
    // 그림 서버를 바꾸지 않아 `img.example.invalid`다
    mount(
        &e.api,
        path(format!("/service/v3/channels/{OWN}/live-detail")),
        json(
            "testdata/live/live_detail.json",
            "https://img.example.invalid",
        ),
    )
    .await;
    let live = app.channels.live_status(OWN).await.unwrap().live.unwrap();
    assert_eq!((live.live_id, live.thumbnail), (LIVE_ID, None));

    e.mount_videos().await;
    app.channels.videos(VIDEOS).await.unwrap();
    let file = e.root().join(format!("cache/lists/{VIDEOS}.videos.json"));
    let edited = std::fs::read_to_string(&file)
        .unwrap()
        .replace(&e.api.uri(), "https://evil.invalid");
    std::fs::write(&file, edited).unwrap();
    e.api.reset().await;
    let saved = app.channels.videos(VIDEOS).await.unwrap();
    assert!(saved.videos.iter().all(|v| v.thumbnail.is_none()));
}

fn enqueue_body(content: ContentRef, kind: PlaybackKind, quality: &str) -> EnqueueRequest {
    EnqueueRequest {
        scheduled_at: None,
        url: chzzk_core::url::public_page_url(&content),
        content,
        title: "제목".into(),
        channel_name: "채널".into(),
        channel_id: None,
        quality_id: quality.into(),
        quality_label: quality.into(),
        expected_kind: kind,
        folder: None,
        file_name: "받은 파일".into(),
        on_existing: OnExisting::Overwrite,
        restart: false,
        content_date: None,
        range: None,
        save_chat: false,
        live_id: None,
    }
}

/// 화질 하나짜리 일반 영상과 그 그림을 넣는다.
async fn mount_vod(e: &Env, no: u64) {
    let base = e.api.uri();
    mount(
        &e.api,
        path(format!("/service/v2/videos/{no}")),
        json("testdata/vod/video_info.json", &base),
    )
    .await;
    let mpd = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" xmlns:nvod="urn:naver:vod:2020"><Period>
<AdaptationSet mimeType="video/mp4"><Representation id="PD_720P_TEST" bandwidth="1000" width="1280" height="720">
<nvod:Label kind="resolution">720</nvod:Label><BaseURL>{base}/m1/pd/a.mp4</BaseURL></Representation></AdaptationSet>
</Period></MPD>"#
    );
    mount(
        &e.api,
        path_regex("^/neonplayer/.*"),
        ResponseTemplate::new(200).set_body_raw(mpd, "application/dash+xml"),
    )
    .await;
    mount(
        &e.api,
        path("/m1/pd/a.mp4"),
        ResponseTemplate::new(200).set_body_bytes(vec![1u8; 5000]),
    )
    .await;
    mount(&e.api, path_regex(r"\.(jpg|png)$"), jpg()).await;
}

/// 받은 영상의 그림은 목록을 보지 않고 받아도 남고, 캐시를 비우고 인터넷이 없어도 보이며, 기록을 지우면 사라진다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn downloaded_videos_keep_their_thumbnail() {
    const NO: u64 = 9000002;
    let (e, app) = Env::signed_in().await;
    mount_vod(&e, NO).await;

    let video = ContentRef::Video { video_no: NO };
    app.enqueue(enqueue_body(
        video,
        PlaybackKind::Progressive,
        "PD_720P_TEST",
    ))
    .await
    .unwrap();
    until("받은 영상의 그림이 남는다", || e.kept() == 1).await;
    assert_eq!(app.manager.list()[0].status, JobStatus::Completed);

    app.thumbs.clear_cache().await;
    e.api.reset().await;
    let address = format!("thumb://localhost/v/{NO}");
    assert_eq!(get(&app, &address).await.status(), 200);

    let id = app.manager.library().unwrap().records()[0].id;
    app.remove_library_record(id).await.unwrap();
    assert_eq!(e.kept(), 0);
    assert_eq!(get(&app, &address).await.status(), 404);
}

/// 치지직의 그림을 남기지 못한 기록은 그 파일의 장면을 보인다. 치지직에 묻지 않고, 한 번 만들어 두고, 기록과 함께 지운다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_record_without_a_picture_shows_a_frame_of_its_file() {
    let e = Env::new().await;
    e.save_session(false);
    let dir = e.root().join("영상");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("a.mp4"), b"x").unwrap();
    let record = |id: u64, extra: serde_json::Value| {
        let mut r = serde_json::json!({
            "id": id, "jobId": 0, "content": { "kind": "clip", "clipId": format!("ClipTest0{id}") },
            "channelId": null, "channelName": "채널", "title": "제목", "playbackKind": "progressive",
            "qualityLabel": "720p", "audioOnly": false, "bytes": 1, "finishedAt": id, "origin": "downloaded",
            // 명령줄의 `--out D:/영상`이 남긴 모양
            "output": format!("{}/a.mp4", dir.to_str().unwrap().replace('\\', "/")),
        });
        for (k, v) in extra.as_object().unwrap() {
            r[k] = v.clone();
        }
        r
    };
    let data = e.root().join("data");
    std::fs::create_dir_all(&data).unwrap();
    let file = serde_json::json!({ "v": 2, "nextId": 4, "records": [
        record(1, serde_json::json!({})),
        record(2, serde_json::json!({ "replaced": true })),
        record(3, serde_json::json!({ "audioOnly": true })),
    ]});
    std::fs::write(data.join("library.json"), file.to_string()).unwrap();

    let app = e.open();
    let thumbs = |app: &App| -> Vec<Option<String>> {
        let list = app.list_library().unwrap();
        list.into_iter().rev().map(|r| r.thumb).collect()
    };
    // 장면을 만들 수 없는 OS
    assert_eq!(thumbs(&app), [None, None, None]);
    assert_eq!(get(&app, "thumb://localhost/f/1").await.status(), 404);

    let asked = Arc::new(Mutex::new(Vec::new()));
    app.thumbs.set_frame({
        let asked = Arc::clone(&asked);
        Arc::new(move |p| {
            asked.lock().unwrap().push(p.to_path_buf());
            p.is_file().then(|| fixture("testdata/synthetic/thumb.jpg"))
        })
    });
    let list = thumbs(&app);
    let address = list[0].clone().unwrap();
    assert!(address.starts_with("thumb://localhost/f/1?v="), "{address}");
    assert_eq!(list[1..], [None, None]);
    for _ in 0..2 {
        assert_eq!(get(&app, &address).await.status(), 200);
    }
    // 셸 함수가 받는 모양으로 바꿔 넘긴다
    let want = match cfg!(windows) {
        true => dir.join("a.mp4").into_os_string(),
        false => format!("{}/a.mp4", dir.to_str().unwrap()).into(),
    };
    let asked = asked.lock().unwrap().clone();
    assert_eq!(
        asked.iter().map(|p| p.as_os_str()).collect::<Vec<_>>(),
        [&want]
    );
    assert_eq!(get(&app, "thumb://localhost/f/2").await.status(), 404);
    assert_eq!(get(&app, "thumb://localhost/f/9").await.status(), 404);
    assert!(e.api.received_requests().await.unwrap().is_empty());

    assert_eq!(e.kept(), 1);
    app.remove_library_record(1).await.unwrap();
    assert_eq!(e.kept(), 0);
}

/// 장면을 뽑지 못하는 파일은 잠깐 뒤 한 번만 더 읽고 쉰다. 없던 파일은 돌아오면 다시 본다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_file_without_a_frame_is_read_twice_then_left() {
    let e = Env::new().await;
    e.save_session(false);
    let data = e.root().join("data");
    std::fs::create_dir_all(&data).unwrap();
    let output = e.root().join("a.mp4");
    let record = serde_json::json!({
        "id": 1, "jobId": 0, "content": { "kind": "clip", "clipId": "ClipTest01" }, "channelId": null,
        "channelName": "채널", "title": "제목", "playbackKind": "progressive", "qualityLabel": "720p",
        "audioOnly": false, "bytes": 1, "finishedAt": 1, "origin": "downloaded", "output": output,
    });
    let file = serde_json::json!({ "v": 2, "nextId": 2, "records": [record] });
    std::fs::write(data.join("library.json"), file.to_string()).unwrap();
    let app = e.open();
    let asked = Arc::new(Mutex::new(0));
    app.thumbs.set_frame({
        let asked = Arc::clone(&asked);
        Arc::new(move |_| {
            *asked.lock().unwrap() += 1;
            None
        })
    });
    for (there, want) in [(false, 1), (false, 2), (true, 4), (true, 4)] {
        if there {
            std::fs::write(&output, b"x").unwrap();
        }
        assert_eq!(get(&app, "thumb://localhost/f/1").await.status(), 404);
        assert_eq!(*asked.lock().unwrap(), want);
    }
}

/// OS가 한 번 실패한 파일도 같은 요청 안에서 장면이 나온다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_frame_that_fails_once_is_made_again() {
    let e = Env::new().await;
    e.save_session(false);
    let data = e.root().join("data");
    std::fs::create_dir_all(&data).unwrap();
    let output = e.root().join("a.mp4");
    std::fs::write(&output, b"x").unwrap();
    let record = serde_json::json!({
        "id": 1, "jobId": 0, "content": { "kind": "clip", "clipId": "ClipTest01" }, "channelId": null,
        "channelName": "채널", "title": "제목", "playbackKind": "progressive", "qualityLabel": "720p",
        "audioOnly": false, "bytes": 1, "finishedAt": 1, "origin": "downloaded", "output": output,
    });
    let file = serde_json::json!({ "v": 2, "nextId": 2, "records": [record] });
    std::fs::write(data.join("library.json"), file.to_string()).unwrap();
    let app = e.open();
    let asked = Arc::new(Mutex::new(0));
    app.thumbs.set_frame({
        let asked = Arc::clone(&asked);
        Arc::new(move |_| {
            let mut n = asked.lock().unwrap();
            *n += 1;
            (*n > 1).then(|| fixture("testdata/synthetic/thumb.jpg"))
        })
    });
    assert_eq!(get(&app, "thumb://localhost/f/1").await.status(), 200);
    assert_eq!(*asked.lock().unwrap(), 2);
    assert_eq!(e.kept(), 1);
}

/// 치지직의 그림이 없는 작업은 다 받은 뒤 내 파일과 같은 장면을 보인다. 받기 전과 장면을 만들 수 없는 OS에서는 없다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_finished_job_without_a_picture_shows_a_frame() {
    const NO: u64 = 9000002;
    let (e, app) = Env::signed_in().await;
    mount_vod(&e, NO).await;
    let video = ContentRef::Video { video_no: NO };
    app.resolve(&chzzk_core::url::public_page_url(&video))
        .await
        .unwrap();
    app.enqueue(enqueue_body(
        video,
        PlaybackKind::Progressive,
        "PD_720P_TEST",
    ))
    .await
    .unwrap();
    until("받은 영상의 그림이 남는다", || e.kept() == 1).await;
    app.manager.flush();
    drop(app);
    // 그림을 남기지 못한 것과 같은 상태
    std::fs::remove_dir_all(e.root().join("data/thumbs")).unwrap();

    let app = e.open();
    assert_eq!(app.manager.list()[0].thumb, None);
    app.thumbs
        .set_frame(Arc::new(|_| Some(fixture("testdata/synthetic/thumb.jpg"))));
    let job = app.manager.list().remove(0);
    let shown = job.thumb.clone().expect("파일의 장면");
    assert_eq!(app.list_library().unwrap()[0].thumb.as_ref(), Some(&shown));
    assert_eq!(get(&app, &shown).await.status(), 200);
    let waiting = chzzk_shell::dto::JobDto {
        status: chzzk_shell::dto::JobStatus::Queued,
        ..job
    };
    assert_eq!(app.thumbs.of_job(&waiting), None);
}

/// 조회 결과와 작업에 그림 주소가 실린다: 추가할 때도, 다 받은 뒤에도, 앱을 다시 켜 남긴 그림만 있을 때도.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn lookups_and_jobs_carry_their_picture() {
    const NO: u64 = 9000002;
    let (e, app) = Env::signed_in().await;
    mount_vod(&e, NO).await;
    let video = ContentRef::Video { video_no: NO };
    let seen = app
        .resolve(&chzzk_core::url::public_page_url(&video))
        .await
        .unwrap()
        .thumb
        .expect("조회 결과의 그림");
    let kept = format!("thumb://localhost/v/{NO}");
    assert!(seen.starts_with(&format!("{kept}?v=")), "{seen}");
    let job = app
        .enqueue(enqueue_body(
            video,
            PlaybackKind::Progressive,
            "PD_720P_TEST",
        ))
        .await
        .unwrap();
    assert_eq!(job.thumb.as_ref(), Some(&seen));
    until("받은 영상의 그림이 남는다", || e.kept() == 1).await;
    assert_eq!(app.manager.list()[0].thumb.as_ref(), Some(&seen));

    app.manager.flush();
    drop(app);
    let app = e.open();
    assert_eq!(app.manager.list()[0].thumb.as_ref(), Some(&kept));
}

/// 방송을 본 적 없이 주소로 녹화해도 그림을 남긴 때 작업에 알린다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_recording_gets_its_picture_when_it_is_saved() {
    let (e, app) = Env::signed_in().await;
    mount_live(&e, jpg()).await;
    let live = ContentRef::Live {
        channel_id: OWN.into(),
    };
    let seen = Arc::new(Mutex::new(Vec::new()));
    app.manager.subscribe({
        let seen = Arc::clone(&seen);
        Box::new(move |ev: JobEvent| {
            if let JobEvent::Status { job } = ev {
                seen.lock().unwrap().push((job.status, job.thumb));
            }
            true
        })
    });
    let view = app
        .resolve(&chzzk_core::url::public_page_url(&live))
        .await
        .unwrap();
    assert_eq!(view.thumb, None);
    let id = app
        .enqueue(enqueue_body(live, PlaybackKind::Live, "144p"))
        .await
        .unwrap()
        .id;
    let want = (
        JobStatus::Running,
        Some(format!("thumb://localhost/l/{LIVE_ID}")),
    );
    until("녹화 중에 그림을 알린다", || {
        seen.lock().unwrap().contains(&want)
    })
    .await;
    app.manager.stop_job(id).unwrap();
    until("녹화 완료", || {
        app.manager.list()[0].status == JobStatus::Completed
    })
    .await;
}

async fn mount_live(e: &Env, image: ResponseTemplate) {
    const DIR: &str = "/live/kr/streamkey0";
    let base = e.api.uri();
    mount(
        &e.api,
        path(format!("/service/v3/channels/{OWN}/live-detail")),
        json("testdata/live/live_detail.json", &base),
    )
    .await;
    let text = |s: &str| ResponseTemplate::new(200).set_body_string(s);
    mount(
        &e.api,
        path(format!("{DIR}/hls_playlist.m3u8")),
        text("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=256x144\n144p/chunklist.m3u8\n"),
    )
    .await;
    mount(
        &e.api,
        path(format!("{DIR}/144p/chunklist.m3u8")),
        text("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:2.000,\nseg0.m4v\n"),
    )
    .await;
    let boxed = |name: &[u8; 4]| {
        let mut v = vec![0, 0, 0, 16];
        v.extend_from_slice(name);
        v.extend_from_slice(b"fakefake");
        ResponseTemplate::new(200).set_body_bytes(v)
    };
    mount(&e.api, path(format!("{DIR}/144p/init.mp4")), boxed(b"ftyp")).await;
    mount(&e.api, path(format!("{DIR}/144p/seg0.m4v")), boxed(b"styp")).await;
    mount(&e.api, path("/live/480.jpg"), image).await;
}

/// 녹화를 시작하면 방송 그림을 데이터 폴더에 남긴다. 방송이 끝나 그림이 사라져도 녹화 기록의 그림이 보인다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn recording_keeps_the_broadcast_image() {
    let (e, app) = Env::signed_in().await;
    mount_live(&e, jpg()).await;
    let live = ContentRef::Live {
        channel_id: OWN.into(),
    };
    app.resolve(&chzzk_core::url::public_page_url(&live))
        .await
        .unwrap();
    let id = app
        .enqueue(enqueue_body(live, PlaybackKind::Live, "144p"))
        .await
        .unwrap()
        .id;
    until("방송 그림이 남는다", || e.kept() == 1).await;
    assert_eq!(app.manager.list()[0].status, JobStatus::Running);
    app.manager.stop_job(id).unwrap();
    until("녹화 완료", || {
        app.manager.list()[0].status == JobStatus::Completed
    })
    .await;
    app.thumbs.clear_cache().await;
    e.assert_no_cookie_on_images().await;
    e.api.reset().await;
    let address = format!("thumb://localhost/l/{LIVE_ID}");
    assert_eq!(get(&app, &address).await.status(), 200);
    let rec = app.manager.library().unwrap().records()[0].id;
    app.remove_library_record(rec).await.unwrap();
    assert_eq!(e.kept(), 0);
}

impl Env {
    /// 녹화 자체의 조회에는 켠 쿠키가 붙으므로(양성 대조) 그림 요청만 본다.
    async fn assert_no_cookie_on_images(&self) {
        let all = self.api.received_requests().await.unwrap();
        assert!(all.iter().any(|r| r.headers.contains_key("cookie")));
        let images: Vec<_> = all
            .iter()
            .filter(|r| r.url.path().ends_with(".jpg"))
            .collect();
        assert!(!images.is_empty());
        assert!(images.iter().all(|r| !r.headers.contains_key("cookie")));
    }
}

/// 그림을 못 받거나 서버가 답하지 않아도 녹화는 그대로 끝난다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_stuck_image_does_not_delay_the_recording() {
    for image in [
        ResponseTemplate::new(500),
        jpg().set_delay(Duration::from_secs(60)),
    ] {
        let (e, app) = Env::signed_in().await;
        mount_live(&e, image).await;
        let live = ContentRef::Live {
            channel_id: OWN.into(),
        };
        app.resolve(&chzzk_core::url::public_page_url(&live))
            .await
            .unwrap();
        let id = app
            .enqueue(enqueue_body(live, PlaybackKind::Live, "144p"))
            .await
            .unwrap()
            .id;
        // 그림을 청했다 = 첫 조각을 받았다
        for _ in 0..500 {
            if e.hits("/live/480.jpg").await > 0 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        app.manager.stop_job(id).unwrap();
        until("녹화 완료", || {
            app.manager.list()[0].status == JobStatus::Completed
        })
        .await;
        assert_eq!(e.kept(), 0);
    }
}

/// 막 켠 방송은 그림이 아직 없을 수 있어 몇 번 더 받아 본다. 다른 방송으로 바뀌었으면 그만둔다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn broadcast_image_is_retried_for_the_same_broadcast_only() {
    const DELAYS: [Duration; 3] = [Duration::from_millis(1); 3];
    const DETAIL: &str = "/service/v3/channels/000000000000000000000000000000e5/live-detail";
    let (e, app) = Env::signed_in().await;
    let base = e.api.uri();
    mount(
        &e.api,
        path(DETAIL),
        json("testdata/live/live_detail.json", &base),
    )
    .await;
    let calls = Arc::new(AtomicUsize::new(0));
    let n = calls.clone();
    Mock::given(path("/live/480.jpg"))
        .respond_with(move |_: &wiremock::Request| {
            if n.fetch_add(1, Ordering::SeqCst) < 2 {
                ResponseTemplate::new(404)
            } else {
                jpg()
            }
        })
        .mount(&e.api)
        .await;
    // 다른 방송 번호: 상태만 한 번 묻고 그만둔다
    app.thumbs.keep_live_with(OWN.into(), 1, &DELAYS);
    for _ in 0..300 {
        if e.hits(DETAIL).await == 1 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!((e.hits(DETAIL).await, calls.load(Ordering::SeqCst)), (1, 0));

    app.thumbs.keep_live_with(OWN.into(), LIVE_ID, &DELAYS);
    until("세 번째에 받는다", || e.kept() == 1).await;
    assert_eq!(calls.load(Ordering::SeqCst), 3);
}

/// 데이터 폴더의 파일 이름에 영상 번호가 그대로 들어가지 않는다(경로는 해시뿐이다).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn cache_file_names_are_hashes() {
    let (e, app) = Env::signed_in().await;
    e.mount_videos().await;
    mount(&e.api, path_regex(r"\.jpg$"), jpg()).await;
    let list = app.channels.videos(VIDEOS).await.unwrap();
    get(&app, list.videos[0].thumbnail.as_deref().unwrap()).await;
    let names: Vec<PathBuf> = std::fs::read_dir(e.root().join("cache/thumbs"))
        .unwrap()
        .map(|f| f.unwrap().path())
        .collect();
    assert_eq!(names.len(), 1);
    let stem = names[0].file_stem().unwrap().to_str().unwrap();
    assert!(stem.len() == 32 && stem.bytes().all(|b| b.is_ascii_hexdigit()));
}

// ---------------------------------------------------------------------------
// 번호가 바뀐 영상과 녹화 잇기(app.md 구현 중 변경 987)
// ---------------------------------------------------------------------------

/// 이을 방송이 시작한 때. 영상은 3시간 뒤에 올라왔다
const START: &str = "2026-01-02 12:00:00";
const POSTED: &str = "2026-01-02 15:00:00";
/// 받았지만 지금 목록에 없는 번호
const OLD_NO: u64 = 9000099;
const NEW_NO: u64 = 9000101;

/// 목록의 영상 하나: 번호, 올라온 때(글이나 밀리초), 길이(초).
type Listed = (u64, &'static str, u32);

fn old_video(id: u64) -> LibraryRecord {
    LibraryRecord {
        id,
        job_id: id,
        content: ContentRef::Video { video_no: OLD_NO },
        channel_id: Some(VIDEOS.into()),
        channel_name: "가상채널".into(),
        title: "가상 영상".into(),
        playback_kind: PlaybackKind::LiveRewindHls,
        broadcast_at: Some(START.into()),
        published_at: Some("2026-01-02 14:00:00".into()),
        duration_secs: Some(3600.0),
        quality_label: "720p".into(),
        audio_only: false,
        range: None,
        output: format!("{id}.mp4").into(),
        bytes: Some(1),
        finished_at: id,
        origin: Origin::Downloaded,
        live: None,
        replaced: false,
        linked_video: None,
        range_unknown: false,
        earlier: Vec::new(),
    }
}

fn recording(id: u64) -> LibraryRecord {
    LibraryRecord {
        content: ContentRef::Live {
            channel_id: VIDEOS.into(),
        },
        playback_kind: PlaybackKind::Live,
        published_at: None,
        // 앞부분만 녹화했다. 길이는 견주지 않는다
        duration_secs: Some(10.0),
        origin: Origin::Recorded,
        live: Some(LiveInfo::default()),
        ..old_video(id)
    }
}

/// 받은 기록과 채널의 목록을 넣고 목록까지 받은 앱.
struct Linking {
    e: Env,
    app: App,
}

impl Linking {
    async fn new(records: &[LibraryRecord], list: &[Listed]) -> Self {
        let e = Env::new().await;
        e.save_session(false);
        let file = serde_json::json!({"v": LIBRARY_VERSION, "nextId": 100, "records": records});
        std::fs::create_dir_all(e.root().join("data")).unwrap();
        std::fs::write(
            e.root().join("data/library.json"),
            serde_json::to_vec(&file).unwrap(),
        )
        .unwrap();
        let app = e.open();
        let l = Linking { e, app };
        l.list(list).await;
        l
    }

    /// 채널의 목록을 이것으로 바꾸고 받는다. 앞서 넣은 응답은 모두 지운다
    async fn list(&self, list: &[Listed]) {
        let mut page: serde_json::Value =
            serde_json::from_slice(&fixture("testdata/channel/videos_page0.json")).unwrap();
        let one = page["content"]["data"][0].clone();
        let data: Vec<_> = list
            .iter()
            .map(|(no, posted, secs)| {
                let mut v = one.clone();
                v["videoNo"] = (*no).into();
                v["publishDate"] = (*posted).into();
                v["publishDateAt"] = posted.parse::<u64>().ok().into();
                v["duration"] = (*secs).into();
                v
            })
            .collect();
        page["content"]["totalCount"] = data.len().into();
        page["content"]["totalPages"] = 1.into();
        page["content"]["data"] = data.into();
        self.e.api.reset().await;
        mount(
            &self.e.api,
            path(format!("/service/v1/channels/{VIDEOS}/videos")),
            ResponseTemplate::new(200).set_body_json(page),
        )
        .await;
        let got = self.app.channels.videos(VIDEOS).await.unwrap();
        assert!(got.error.is_none() && !got.truncated);
        assert_eq!(got.videos.len(), list.len());
    }

    /// 영상 정보: 이 때 시작한 방송. 재생 정보가 없고 성인 영상이다(권한이 없어도 정보는 온다).
    async fn started(&self, no: u64, at: &str) {
        let mut v: serde_json::Value =
            serde_json::from_slice(&fixture("testdata/hls/video_info.json")).unwrap();
        let c = &mut v["content"];
        c["videoNo"] = no.into();
        c["adult"] = true.into();
        c["liveRewindPlaybackJson"] = serde_json::Value::Null;
        c["liveOpenDate"] = at.into();
        let at = path(format!("/service/v2/videos/{no}"));
        mount(&self.e.api, at, ResponseTemplate::new(200).set_body_json(v)).await;
    }

    async fn link(&self) -> u32 {
        self.app.link_channel_library(VIDEOS).await.unwrap()
    }

    /// 기록마다 이은 영상.
    fn linked(&self) -> Vec<Option<u64>> {
        let all = self.app.manager.library().unwrap().records();
        all.iter().map(|r| r.linked_video).collect()
    }

    /// 물어본 영상 번호(차례대로).
    async fn asked(&self) -> Vec<u64> {
        let all = self.e.api.received_requests().await.unwrap();
        all.iter()
            .filter_map(|r| r.url.path().strip_prefix("/service/v2/videos/"))
            .map(|no| no.parse().unwrap())
            .collect()
    }
}

/// 번호가 바뀐 영상과 한 방송의 녹화 둘이 모두 같은 영상에 이어지고, 앱을 다시 켜도 남는다. 재생 정보를 볼 수 없는 성인
/// 영상이어도 된다. 영상이 사라져도 풀지 않으며, 이은 것은 다시 묻지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn links_renumbered_video_and_recordings() {
    let l = Linking::new(
        &[old_video(1), recording(2), recording(3)],
        &[
            (NEW_NO, POSTED, 3500),
            (9000102, "2026-01-09 15:00:00", 3600),
        ],
    )
    .await;
    l.started(NEW_NO, START).await;
    assert_eq!(l.link().await, 3);
    assert_eq!(l.linked(), [Some(NEW_NO); 3]);
    assert_eq!(l.asked().await, [NEW_NO], "기간 밖의 영상은 묻지 않는다");

    // 목록 요청에는 쿠키가 없고, 이 조회에는 설정대로 붙는다
    l.e.assert_no_cookie().await;
    let all = l.e.api.received_requests().await.unwrap();
    let meta = all.iter().find(|r| r.url.path().contains("/v2/videos/"));
    assert!(meta.unwrap().headers.contains_key("cookie"));

    l.list(&[]).await;
    assert_eq!(l.link().await, 0);
    assert_eq!(l.linked(), [Some(NEW_NO); 3]);
    assert!(l.asked().await.is_empty());
    let Linking { e, app } = l;
    app.manager.flush();
    drop(app);
    let app = e.open();
    let kept = app.manager.library().unwrap().records();
    assert!(kept.iter().all(|r| r.linked_video == Some(NEW_NO)));
}

/// 확실하지 않으면 잇지 않는다: 시작이 1분 다름, 같은 시작이 둘, 길이가 많이 다름(받은 영상만), 견줄 값이 없음.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn links_only_when_certain() {
    // 1분 다르다
    let one = [(NEW_NO, POSTED, 3600)];
    let l = Linking::new(&[old_video(1), recording(2)], &one).await;
    l.started(NEW_NO, "2026-01-02 12:01:00").await;
    assert_eq!((l.link().await, l.linked()), (0, vec![None, None]));

    // 시작이 같은 영상이 둘이다
    let two = [(NEW_NO, POSTED, 3600), (9000102, POSTED, 3600)];
    let l = Linking::new(&[old_video(1), recording(2)], &two).await;
    l.started(NEW_NO, START).await;
    l.started(9000102, START).await;
    assert_eq!((l.link().await, l.linked()), (0, vec![None, None]));

    // 길이는 5%(180초)까지만 봐준다. 녹화는 일부일 수 있어 보지 않는다
    for (secs, want) in [(3780, Some(NEW_NO)), (3781, None)] {
        let l = Linking::new(&[old_video(1), recording(2)], &[(NEW_NO, POSTED, secs)]).await;
        l.started(NEW_NO, START).await;
        l.link().await;
        assert_eq!(l.linked(), [want, Some(NEW_NO)], "{secs}");
    }

    // 견줄 값이 없거나 남의 채널 것이거나 이미 목록에 있는 기록은 묻지도 않는다
    let r = [
        LibraryRecord {
            broadcast_at: Some("2026-01-02".into()),
            ..old_video(1)
        },
        LibraryRecord {
            broadcast_at: Some("2026-01-02".into()),
            ..recording(2)
        },
        LibraryRecord {
            published_at: None,
            ..old_video(3)
        },
        LibraryRecord {
            duration_secs: None,
            ..old_video(4)
        },
        LibraryRecord {
            channel_id: Some(CLIPS.into()),
            ..old_video(5)
        },
        LibraryRecord {
            channel_id: None,
            ..old_video(6)
        },
        LibraryRecord {
            content: ContentRef::Video { video_no: NEW_NO },
            ..old_video(7)
        },
    ];
    let l = Linking::new(&r, &one).await;
    l.started(NEW_NO, START).await;
    assert_eq!((l.link().await, l.linked()), (0, vec![None; 7]));
    assert!(l.asked().await.is_empty());
}

/// 이미 이은 기록은 시작이 같은 다른 영상이 생겨도 묻지도 바꾸지도 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn linked_records_are_left_alone() {
    let before = |r: LibraryRecord| LibraryRecord {
        linked_video: Some(9000102),
        ..r
    };
    let l = Linking::new(
        &[before(old_video(1)), before(recording(2))],
        &[(NEW_NO, POSTED, 3600)],
    )
    .await;
    l.started(NEW_NO, START).await;
    assert_eq!((l.link().await, l.linked()), (0, vec![Some(9000102); 2]));
    assert!(l.asked().await.is_empty());
}

/// 후보를 다 알기 전에는 잇지 않는다. 한 번에 20개까지 묻고, 아는 것은 다시 묻지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn links_after_every_candidate_is_known() {
    let list: Vec<Listed> = (0..21).map(|i| (NEW_NO + i, POSTED, 3600)).collect();
    let l = Linking::new(&[old_video(1)], &list).await;
    for (no, ..) in &list {
        let at = if *no == NEW_NO { START } else { POSTED };
        l.started(*no, at).await;
    }
    assert_eq!((l.link().await, l.linked()), (0, vec![None]));
    assert_eq!(l.asked().await.len(), 20);
    assert_eq!((l.link().await, l.linked()), (1, vec![Some(NEW_NO)]));
    assert_eq!(l.asked().await.len(), 21);
}

/// 하나라도 묻지 못하면 이번에는 잇지 않고, 다음 부름이 못 물은 것만 다시 묻는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn links_after_a_failed_lookup_recovers() {
    let list = [(NEW_NO, POSTED, 3600), (9000102, POSTED, 3600)];
    let l = Linking::new(&[old_video(1)], &list).await;
    l.started(NEW_NO, START).await;
    assert_eq!((l.link().await, l.linked()), (0, vec![None]));
    l.started(9000102, POSTED).await;
    assert_eq!((l.link().await, l.linked()), (1, vec![Some(NEW_NO)]));
    assert_eq!(l.asked().await, [NEW_NO, 9000102, 9000102]);
}

/// 연결이 끊겼으면 남은 영상을 하나씩 묻지 않고 그친다. 다시 연결되면 잇는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn linking_stops_asking_when_offline() {
    let list = [(NEW_NO, POSTED, 3600), (9000102, POSTED, 3600)];
    let l = Linking::new(&[old_video(1)], &list).await;
    // 받자마자 끊는 서버
    let cut = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let at = format!("http://{}", cut.local_addr().unwrap());
    let asked = Arc::new(AtomicUsize::new(0));
    let count = Arc::clone(&asked);
    tokio::spawn(async move {
        while let Ok((s, _)) = cut.accept().await {
            count.fetch_add(1, Ordering::SeqCst);
            drop(s);
        }
    });
    let Linking { e, app } = l;
    drop(app);
    let app = e.open_at(&at);
    let l = Linking { e, app };
    assert_eq!((l.link().await, l.linked()), (0, vec![None]));
    assert_eq!(asked.load(Ordering::SeqCst), 1, "둘째 영상은 묻지 않는다");

    let Linking { e, app } = l;
    drop(app);
    let app = e.open();
    let l = Linking { e, app };
    l.started(NEW_NO, START).await;
    l.started(9000102, POSTED).await;
    assert_eq!((l.link().await, l.linked()), (1, vec![Some(NEW_NO)]));
}

/// 올라온 때는 글보다 밀리초 값이 먼저다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn links_by_the_posted_timestamp() {
    // 2026-01-02 15:00:00(한국 시간)
    let list = [(NEW_NO, "1767333600000", 3600)];
    let l = Linking::new(&[old_video(1)], &list).await;
    l.started(NEW_NO, START).await;
    assert_eq!((l.link().await, l.linked()), (1, vec![Some(NEW_NO)]));
}

/// 폴더에서 찾아 채널을 모르는 기록은 번호가 목록에 있으면 이 채널의 것이 된다. 묻지 않고, 센 수에도 넣지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn listed_records_get_their_channel() {
    let unknown = |id, video_no| LibraryRecord {
        content: ContentRef::Video { video_no },
        channel_id: None,
        origin: Origin::Linked,
        ..old_video(id)
    };
    let list = [(NEW_NO, POSTED, 3600)];
    let l = Linking::new(&[unknown(1, NEW_NO), unknown(2, OLD_NO)], &list).await;
    assert_eq!(l.link().await, 0);
    let channels: Vec<_> = l.app.manager.library().unwrap().records();
    assert_eq!(channels[0].channel_id.as_deref(), Some(VIDEOS));
    assert_eq!(channels[1].channel_id, None);
    assert!(l.asked().await.is_empty());
}

/// 볼 수 없는 채널은 거부하고, 끝까지 받은 목록이 없거나 고칠 수 없는 기록이면 묻지 않는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn linking_needs_permission_list_and_writable_records() {
    let l = Linking::new(&[old_video(1)], &[(NEW_NO, POSTED, 3600)]).await;
    l.started(NEW_NO, START).await;
    for (id, code) in [
        (OTHER, ErrorCode::NotOwnContent),
        ("../../x", ErrorCode::InvalidInput),
    ] {
        let e = l.app.link_channel_library(id).await.unwrap_err();
        assert_eq!(e.code, code);
    }
    assert_eq!(l.app.link_channel_library(OWN).await.unwrap(), 0);

    // 목록 파일이 끝까지 받은 것이 아니라고 하면
    let file = std::fs::read_dir(l.e.root().join("cache/lists"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let text = std::fs::read_to_string(&file).unwrap();
    let partial = text.replace(r#""truncated":false"#, r#""truncated":true"#);
    assert_ne!(partial, text);
    std::fs::write(&file, partial).unwrap();
    assert_eq!(l.link().await, 0);
    std::fs::write(&file, text).unwrap();
    l.app.auth_logout().await.unwrap();
    let e = l.app.link_channel_library(VIDEOS).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::NotLoggedIn);
    assert!(l.asked().await.is_empty());

    // 뒤 버전의 기록 파일은 고치지 않는다
    let l = Linking::new(&[], &[(NEW_NO, POSTED, 3600)]).await;
    l.started(NEW_NO, START).await;
    let Linking { e, app } = l;
    drop(app);
    let newer = serde_json::json!({
        "v": LIBRARY_VERSION + 1, "nextId": 2, "records": [recording(1)],
    });
    std::fs::write(e.root().join("data/library.json"), newer.to_string()).unwrap();
    let app = e.open();
    assert_eq!(app.manager.library().unwrap().records().len(), 1);
    assert_eq!(app.link_channel_library(VIDEOS).await.unwrap(), 0);
    let l = Linking { e, app };
    assert!(l.asked().await.is_empty());
}

/// 이 조회는 카드에서 본 정보를 밀어내지 않는다: 카드를 띄운 뒤 여럿을 물어도 추가한 작업에 그 정보가 적힌다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn linking_keeps_facts_of_the_card() {
    let list: Vec<Listed> = (0..40).map(|i| (NEW_NO + i, POSTED, 3600)).collect();
    let l = Linking::new(&[old_video(1)], &list).await;
    for (no, ..) in &list {
        l.started(*no, POSTED).await;
    }
    let card = ContentRef::Video { video_no: 9000001 };
    let mut info: serde_json::Value =
        serde_json::from_slice(&fixture("testdata/hls/video_info.json")).unwrap();
    info["content"]["channel"]["channelId"] = VIDEOS.into();
    mount(
        &l.e.api,
        path("/service/v2/videos/9000001"),
        ResponseTemplate::new(200).set_body_json(info),
    )
    .await;
    l.app
        .resolve(&chzzk_core::url::public_page_url(&card))
        .await
        .unwrap();
    l.link().await;
    l.link().await;
    assert_eq!(l.asked().await.len(), 41);
    let job = l
        .app
        .enqueue(enqueue_body(card, PlaybackKind::LiveRewindHls, "720p"))
        .await
        .unwrap();
    assert_eq!(job.broadcast_at.as_deref(), Some(START));
}

/// 기록에 다른 파일을 이으면 앞선 파일의 장면을 버리고 새 파일에서 다시 뽑는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn relinking_drops_the_old_frame() {
    let e = Env::new().await;
    e.save_session(false);
    let data = e.root().join("data");
    std::fs::create_dir_all(&data).unwrap();
    let record = serde_json::json!({
        "id": 1, "jobId": 0, "content": { "kind": "clip", "clipId": "ClipTest01" }, "channelId": null,
        "channelName": "채널", "title": "제목", "playbackKind": "progressive", "qualityLabel": "720p",
        "audioOnly": false, "bytes": 1, "finishedAt": 1, "origin": "downloaded", "output": e.root().join("a.mp4"),
    });
    let file = serde_json::json!({ "v": 2, "nextId": 2, "records": [record] });
    std::fs::write(data.join("library.json"), file.to_string()).unwrap();
    let app = e.open();
    let asked = Arc::new(Mutex::new(0u8));
    app.thumbs.set_frame({
        let asked = Arc::clone(&asked);
        Arc::new(move |_| {
            let mut n = asked.lock().unwrap();
            *n += 1;
            Some([b"\x89PNG\r\n\x1a\n".as_slice(), &[*n]].concat())
        })
    });
    for (relinked, want) in [(false, 1), (false, 1), (true, 2)] {
        if relinked {
            app.thumbs.on_record_relinked(1).await;
        }
        let res = get(&app, "thumb://localhost/f/1").await;
        assert_eq!(res.status(), 200);
        assert_eq!(res.body().last(), Some(&want));
    }
}
