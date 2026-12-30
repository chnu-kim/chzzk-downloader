//! 채널 목록·방송 상태·썸네일 요청의 네트워크 규칙(channel-library.md §5.4·§5.5, core.md 구현 중 변경 90).
//! 해석과 모으기 규칙은 `src/channel.rs`의 단위 테스트가 본다.

mod common;

use chzzk_core::channel::MAX_THUMBNAIL_BYTES;
use chzzk_core::{Chzzk, ClientConfig, Error, NaverCookies};
use common::{config, fixture};
use url::Url;
use wiremock::matchers::{method, path, query_param, query_param_is_missing};
use wiremock::{Mock, MockServer, Request, ResponseTemplate};

const B2: &str = "000000000000000000000000000000b2";
const C3: &str = "000000000000000000000000000000c3";
const E5: &str = "000000000000000000000000000000e5";

/// 쿠키를 켠 설정이다. 그래도 붙지 않아야 한다.
fn client(server: &MockServer) -> Chzzk {
    Chzzk::new(ClientConfig {
        cookies: Some(NaverCookies::new("AUTSECRET", "SESSECRET")),
        cookies_on_media: true,
        allow_loopback_http_images: true,
        ..config(server)
    })
    .unwrap()
}

fn json(rel: &str) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_raw(fixture(rel), "application/json")
}

async fn requests(server: &MockServer) -> Vec<Request> {
    let all = server.received_requests().await.unwrap();
    for r in &all {
        assert!(
            !r.headers.contains_key("cookie"),
            "쿠키가 붙었다: {}",
            r.url
        );
    }
    all
}

#[tokio::test]
async fn videos_follow_every_page_without_cookies() {
    let server = MockServer::start().await;
    for i in 0..2 {
        Mock::given(method("GET"))
            .and(path(format!("/service/v1/channels/{B2}/videos")))
            .and(query_param("page", i.to_string()))
            .and(query_param("size", "50"))
            .and(query_param("sortType", "LATEST"))
            .respond_with(json(&format!("testdata/channel/videos_page{i}.json")))
            .expect(1)
            .mount(&server)
            .await;
    }
    // 대문자로 준 채널 ID도 소문자로 부른다
    let got = client(&server)
        .list_channel_videos(&B2.to_uppercase())
        .await
        .unwrap();
    let nos: Vec<u64> = got.videos.iter().map(|v| v.video_no).collect();
    assert_eq!(nos, [9000103, 9000102, 9000101]);
    assert!(!got.truncated);
    requests(&server).await;
}

/// 뒤 쪽이 실패하면 앞 쪽만으로 성공하지 않는다. 모양이 아닌 채널 ID는 요청하지 않는다.
#[tokio::test]
async fn a_failed_page_fails_the_list() {
    let server = MockServer::start().await;
    Mock::given(query_param("page", "0"))
        .respond_with(json("testdata/channel/videos_page0.json"))
        .mount(&server)
        .await;
    Mock::given(query_param("page", "1"))
        .respond_with(ResponseTemplate::new(503))
        .mount(&server)
        .await;
    let c = client(&server);
    assert!(matches!(
        c.list_channel_videos(B2).await,
        Err(Error::HttpStatus { status: 503, .. })
    ));
    let before = requests(&server).await.len();
    for bad in ["", "../videos", "b2"] {
        assert!(c.list_channel_videos(bad).await.is_err());
        assert!(c.list_channel_clips(bad, None).await.is_err());
        assert!(c.channel_live_status(bad).await.is_err());
    }
    assert_eq!(requests(&server).await.len(), before);
}

#[tokio::test]
async fn clips_follow_the_cursor() {
    let server = MockServer::start().await;
    let at = || path(format!("/service/v1/channels/{C3}/clips"));
    Mock::given(at())
        .and(query_param_is_missing("clipUID"))
        .respond_with(json("testdata/channel/clips_page0.json"))
        .mount(&server)
        .await;
    Mock::given(at())
        .and(query_param("clipUID", "ListClip02"))
        .respond_with(json("testdata/channel/clips_page1.json"))
        .mount(&server)
        .await;
    let c = client(&server);
    let first = c.list_channel_clips(C3, None).await.unwrap();
    assert_eq!(first.clips.len(), 2);
    let second = c
        .list_channel_clips(C3, first.next.as_deref())
        .await
        .unwrap();
    assert_eq!(second.clips[0].clip_id, "ListClip01");
    assert_eq!(second.next, None);
    requests(&server).await;
}

#[tokio::test]
async fn live_status_without_cookies() {
    let server = MockServer::start().await;
    Mock::given(path(format!("/service/v3/channels/{E5}/live-detail")))
        .respond_with(json("testdata/live/live_detail_adult_blocked.json"))
        .mount(&server)
        .await;
    let live = client(&server).channel_live_status(E5).await.unwrap();
    assert_eq!(live.unwrap().live_id, 9000003);
    requests(&server).await;
}

/// 채널 사진의 주소를 읽는다. 사진이 없는 채널은 `None`이고, 채널 ID는 소문자로 부른다.
#[tokio::test]
async fn channel_image_without_cookies() {
    let server = MockServer::start().await;
    for (id, body) in [(B2, "info.json"), (C3, "info_unknown.json")] {
        Mock::given(method("GET"))
            .and(path(format!("/service/v1/channels/{id}")))
            .respond_with(json(&format!("testdata/channel/{body}")))
            .expect(1)
            .mount(&server)
            .await;
    }
    let c = client(&server);
    let u = c.channel_image(&B2.to_uppercase()).await.unwrap().unwrap();
    assert!(u.path().ends_with("/profile.png"), "{u}");
    assert_eq!(c.channel_image(C3).await.unwrap(), None);
    assert!(c.channel_image("b2").await.is_err());
    requests(&server).await;
}

/// 썸네일: 허용하지 않은 서버는 요청하지 않고, 이동도 요청 전에 거르며, 큰 응답·그림이 아닌 응답은 버린다. 쿠키는 없다.
#[tokio::test]
async fn thumbnail_rules() {
    let server = MockServer::start().await;
    let port = server.address().port();
    let body = |b: Vec<u8>| ResponseTemplate::new(200).set_body_bytes(b);
    let jpg = fixture("testdata/synthetic/thumb.jpg");
    let mut big = jpg.clone();
    big.resize(MAX_THUMBNAIL_BYTES + 1, 0);
    let to = |host: &str| {
        ResponseTemplate::new(302)
            .insert_header("location", format!("http://{host}:{port}/moved.jpg"))
    };
    for (p, r) in [
        ("/ok.jpg", body(jpg.clone())),
        ("/ok.png", body(fixture("testdata/synthetic/thumb.png"))),
        ("/x.webp", body(fixture("testdata/synthetic/thumb.webp"))),
        ("/big.jpg", body(big)),
        ("/gone.jpg", ResponseTemplate::new(404)),
        ("/in.jpg", to("127.0.0.1")),
        ("/out.jpg", to("localhost")),
        ("/moved.jpg", body(jpg.clone())),
    ] {
        Mock::given(path(p)).respond_with(r).mount(&server).await;
    }
    let c = client(&server);
    let get = |p: &str| {
        let u = Url::parse(&format!("{}{p}", server.uri())).unwrap();
        let c = c.clone();
        async move { c.fetch_thumbnail(&u).await }
    };
    let t = get("/ok.jpg").await.unwrap();
    assert_eq!((t.mime, &t.data), ("image/jpeg", &jpg));
    assert_eq!(get("/ok.png").await.unwrap().mime, "image/png");
    assert!(matches!(get("/x.webp").await, Err(Error::Parse { .. })));
    assert!(matches!(get("/big.jpg").await, Err(Error::Parse { .. })));
    assert!(matches!(
        get("/gone.jpg").await,
        Err(Error::HttpStatus { status: 404, .. })
    ));
    let moved = async || {
        requests(&server)
            .await
            .iter()
            .filter(|r| r.url.path() == "/moved.jpg")
            .count()
    };
    assert!(get("/out.jpg").await.is_err());
    assert_eq!(moved().await, 0, "허용 밖 서버로 요청이 나갔다");
    assert_eq!(
        get("/in.jpg").await.unwrap().data,
        jpg,
        "허용한 이동은 따라간다"
    );
    assert_eq!(moved().await, 1);

    let n = requests(&server).await.len();
    for bad in [
        format!("http://localhost:{port}/ok.jpg"),
        "https://img.example.invalid/ok.jpg".to_string(),
    ] {
        let e = c
            .fetch_thumbnail(&Url::parse(&bad).unwrap())
            .await
            .unwrap_err();
        assert!(!e.to_string().contains("ok.jpg"), "{e}");
    }
    assert_eq!(requests(&server).await.len(), n);
}
