//! 녹화 작업은 카드에 보인 방송의 번호를 들고 있다(app.md 구현 중 변경 973): 줄에서 기다리는 사이 새 방송이 켜져도
//! 그 방송을 옛 제목으로 녹화하지 않는다. 번호를 견주는 것은 코어다(`chzzk-core` `tests/recording.rs`).

mod common;

use chzzk_core::{ClientConfig, Endpoints};
use chzzk_shell::dto::JobStatus;
use chzzk_shell::manager::MAX_LIVE;
use chzzk_shell::ownership::OwnershipGate;
use chzzk_shell::services::{AppPaths, SettingsService, enqueue};
use common::fake::Script;
use common::harness::{Harness, live_request, until};
use url::Url;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

/// `testdata/live/live_detail.json`의 방송 번호.
const LIVE_ID: u64 = 9_000_003;

async fn live_server() -> MockServer {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let body = std::fs::read(root.join("testdata/live/live_detail.json")).unwrap();
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path(
            "/service/v3/channels/000000000000000000000000000000e5/live-detail",
        ))
        .respond_with(ResponseTemplate::new(200).set_body_raw(body, "application/json"))
        .mount(&server)
        .await;
    server
}

#[tokio::test]
async fn waiting_recording_keeps_the_broadcast_of_its_card() {
    let server = live_server().await;
    let h = Harness::new(1);
    let base = Url::parse(&server.uri()).unwrap();
    let svc = SettingsService::open(
        &AppPaths::new(
            h.dir.path().join("config"),
            h.dir.path().join("data"),
            h.dir.path().join("log"),
            None,
            None,
            None,
        ),
        ClientConfig {
            endpoints: Endpoints {
                chzzk_api: base.clone(),
                vodplay_api: base,
            },
            ..ClientConfig::default()
        },
        None,
    )
    .unwrap();
    let gate = OwnershipGate::disabled();

    // 자리를 다 채운다. 조회 없이 추가한 작업에는 방송 번호가 없다
    let busy: Vec<_> = (0..MAX_LIVE)
        .map(|i| {
            let name = format!("l{i}");
            h.fake
                .script_for(h.output(&name), Script::new().until_stopped());
            h.enqueue_live(&name).id
        })
        .collect();
    until("자리가 찼다", || h.fake.active() == MAX_LIVE).await;

    let req = live_request("기다림");
    svc.resolve(&req.url, &gate).await.unwrap();
    let id = enqueue(&svc, &gate, &h.mgr, req).await.unwrap().id;
    assert_eq!(h.status(id), JobStatus::Queued);
    let saved = h.jobs_json();
    let job = saved["jobs"]
        .as_array()
        .unwrap()
        .iter()
        .find(|j| j["id"] == id.0)
        .unwrap();
    assert_eq!(job["facts"]["liveId"], LIVE_ID, "앱을 껐다 켜도 남는다");

    h.mgr.stop_job(busy[0]).unwrap();
    until("차례가 왔다", || h.status(id) == JobStatus::Completed).await;
    let reqs = h.fake.download_requests();
    assert_eq!(reqs[0].live_id, None);
    assert_eq!(reqs.last().unwrap().live_id, Some(LIVE_ID));
}
