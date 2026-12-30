//! 일반 영상(PD mp4)의 구간 다운로드 통합 테스트(core.md 구현 중 변경 91). 네트워크는 wiremock뿐이다.
//!
//! 결과는 `support/mp4.rs`의 `assert_cut`이 원본 샘플 표와 바이트·시각으로 대조한다(엔진 코드를 쓰지 않는다).

mod common;
#[allow(dead_code)]
#[path = "support/mp4.rs"]
mod mp4;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use chzzk_core::download::part::{HlsState, PartFile, ProgressiveState, Sidecar};
use chzzk_core::{
    CancellationToken, Chzzk, ClientConfig, ContentRef, DownloadOutcome, DownloadRequest,
    DuplicatePolicy, Error, NaverCookies, PlaybackKind, TimeRange, Unsupported,
};
use common::{Events, VOD_NO, VOD_VIDEO_ID, config, fixture, part_files, pd_mpd};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, Request, Respond, ResponseTemplate};

const QUALITY: &str = "PD_720P_TEST";
const OLD: &str = "/m1/pd/a.mp4";
const NEW: &str = "/m2/pd/a.mp4";

fn source() -> Vec<u8> {
    fixture("testdata/vod/pd_range.mp4")
}

fn content() -> ContentRef {
    ContentRef::Video { video_no: VOD_NO }
}

fn tr(start_ms: u64, end_ms: u64) -> TimeRange {
    TimeRange {
        start_ms,
        end_ms: Some(end_ms),
    }
}

fn request(out: &Path, range: TimeRange) -> DownloadRequest {
    DownloadRequest {
        live_id: None,
        embed_metadata: false,
        throttle: Default::default(),
        content: content(),
        quality_id: QUALITY.into(),
        expected_kind: PlaybackKind::Progressive,
        output: out.to_path_buf(),
        on_existing: DuplicatePolicy::Overwrite,
        concurrency: chzzk_core::download::DEFAULT_CONCURRENCY,
        live_stop: None,
        recording_id: None,
        range: Some(range),
    }
}

/// `bytes=a-b` 요청에 닫힌 범위의 206을 준다. `script(요청 차례, a, b)`가 있으면 그 응답이 먼저다.
struct Media<F> {
    body: Vec<u8>,
    n: AtomicUsize,
    script: F,
}

fn asked(req: &Request) -> (usize, usize) {
    let v = req.headers.get("range").expect("Range").to_str().unwrap();
    let (a, b) = v.strip_prefix("bytes=").unwrap().split_once('-').unwrap();
    (a.parse().unwrap(), b.parse().unwrap())
}

/// `[from, from+data)`를 담은 206. 전체 크기는 `total`로 적는다.
fn partial(data: &[u8], from: usize, total: usize) -> ResponseTemplate {
    let last = from + data.len().max(1) - 1;
    ResponseTemplate::new(206)
        .insert_header("content-range", format!("bytes {from}-{last}/{total}"))
        .set_body_bytes(data.to_vec())
}

impl<F> Respond for Media<F>
where
    F: Fn(usize, usize, usize) -> Option<ResponseTemplate> + Send + Sync,
{
    fn respond(&self, req: &Request) -> ResponseTemplate {
        let (a, b) = asked(req);
        let n = self.n.fetch_add(1, Ordering::SeqCst);
        if let Some(r) = (self.script)(n, a, b) {
            return r;
        }
        let len = self.body.len();
        if a >= len {
            return ResponseTemplate::new(416)
                .insert_header("content-range", format!("bytes */{len}"));
        }
        partial(&self.body[a..len.min(b + 1)], a, len)
    }
}

async fn mount_media<F>(server: &MockServer, at: &str, body: Vec<u8>, script: F)
where
    F: Fn(usize, usize, usize) -> Option<ResponseTemplate> + Send + Sync + 'static,
{
    Mock::given(method("GET"))
        .and(path(at))
        .respond_with(Media {
            body,
            n: AtomicUsize::new(0),
            script,
        })
        .mount(server)
        .await;
}

async fn mount_mpd(server: &MockServer, media: &str, times: Option<u64>) {
    let url = format!("{}{media}?_lsu_sa_=sig", server.uri());
    let mut m = Mock::given(method("GET"))
        .and(path(format!(
            "/neonplayer/vodplay/v2/playback/{VOD_VIDEO_ID}"
        )))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_raw(pd_mpd(QUALITY, 720, &url), "application/dash+xml"),
        );
    if let Some(n) = times {
        m = m.up_to_n_times(n);
    }
    m.mount(server).await;
}

async fn mount_info(server: &MockServer) {
    Mock::given(method("GET"))
        .and(path(format!("/service/v2/videos/{VOD_NO}")))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_raw(fixture("testdata/vod/video_info.json"), "application/json"),
        )
        .mount(server)
        .await;
}

/// info + MPD + 각본 있는 미디어 서버.
async fn serve<F>(body: Vec<u8>, script: F) -> MockServer
where
    F: Fn(usize, usize, usize) -> Option<ResponseTemplate> + Send + Sync + 'static,
{
    let server = MockServer::start().await;
    mount_info(&server).await;
    mount_mpd(&server, OLD, None).await;
    mount_media(&server, OLD, body, script).await;
    server
}

/// 받은 미디어 요청의 범위들.
async fn media_ranges(server: &MockServer) -> Vec<(usize, usize)> {
    let all = server.received_requests().await.unwrap();
    all.iter()
        .filter(|r| r.url.path().ends_with(".mp4"))
        .map(asked)
        .collect()
}

async fn run(
    cfg: ClientConfig,
    req: DownloadRequest,
    ev: &Events,
) -> Result<DownloadOutcome, Error> {
    let cb = ev.callback();
    Chzzk::new(cfg)
        .unwrap()
        .download(req, CancellationToken::new(), &cb)
        .await
}

async fn get(server: &MockServer, out: &Path, range: TimeRange) -> Result<DownloadOutcome, Error> {
    run(config(server), request(out, range), &Events::default()).await
}

fn out_path(dir: &tempfile::TempDir) -> PathBuf {
    dir.path().join("[261004] 채널 - 제목.mp4")
}

fn has_partial(out: &Path) -> bool {
    let (p, s) = part_files(out);
    assert_eq!(p.exists(), s.exists(), ".part와 sidecar는 함께 있거나 없다");
    p.exists()
}

fn sidecar(out: &Path) -> serde_json::Value {
    serde_json::from_slice(&std::fs::read(part_files(out).1).unwrap()).unwrap()
}

/// 끊지 않고 받은 결과.
async fn whole(range: TimeRange) -> Vec<u8> {
    let server = serve(source(), |_, _, _| None).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    get(&server, &out, range).await.unwrap();
    std::fs::read(&out).unwrap()
}

/// 데이터 요청에 `keep`바이트만 주고 그 뒤로는 500을 줘 `.part`를 남긴다.
async fn leave_partial(out: &Path, range: TimeRange, keep: usize) {
    let src = source();
    let body = src.clone();
    let server = serve(src, move |n, a, _| match n {
        0 => None,
        1 => Some(partial(&body[a..a + keep], a, body.len())),
        _ => Some(ResponseTemplate::new(500)),
    })
    .await;
    let e = get(&server, out, range).await.unwrap_err();
    assert!(e.is_resumable(), "{e:?}");
    assert!(has_partial(out));
}

/// 색인과 필요한 데이터만 받고, 샘플이 원본과 같고, 진행률의 전체 크기가 결과 크기다. 쿠키는 보내지 않는다.
#[tokio::test]
async fn downloads_only_the_range() {
    let src = source();
    let server = serve(src.clone(), |_, _, _| None).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    let ev = Events::default();
    let cfg = ClientConfig {
        cookies: Some(NaverCookies::new("a", "b")),
        ..config(&server)
    };
    let r = run(cfg, request(&out, tr(3_456, 7_890)), &ev)
        .await
        .unwrap();
    let got = std::fs::read(&out).unwrap();
    assert_eq!(
        r,
        DownloadOutcome::Completed {
            path: out.clone(),
            bytes: got.len() as u64,
            resumed_from: 0,
            live: None,
        }
    );
    mp4::assert_cut(&src, &got, 3.456, 7.89);
    assert!(!has_partial(&out));

    let ranges = media_ranges(&server).await;
    assert_eq!(ranges.len(), 2, "{ranges:?}");
    assert_eq!(ranges[0], (0, (1 << 20) - 1));
    let (a, b) = ranges[1];
    assert!(a > 0 && b < src.len() - 1, "가운데만 요청한다: {a}-{b}");
    for r in server.received_requests().await.unwrap() {
        if r.url.path() == OLD {
            assert!(r.headers.get("cookie").is_none());
        }
    }
    let last = ev.last();
    assert_eq!(last.total_bytes, Some(got.len() as u64));
    assert_eq!(last.bytes, got.len() as u64);
}

/// 메타데이터를 넣어도 샘플은 그대로이고 제목 뒤에 구간이 붙는다.
#[tokio::test]
async fn metadata_is_added_to_the_cut_file() {
    let src = source();
    let server = serve(src.clone(), |_, _, _| None).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    let mut req = request(&out, tr(4_000, 8_000));
    req.embed_metadata = true;
    run(config(&server), req, &Events::default()).await.unwrap();
    let got = std::fs::read(&out).unwrap();
    mp4::assert_cut(&src, &got, 4.0, 8.0);
    let items =
        mp4::ilst_items(mp4::find_path(&got, &["moov", "udta", "meta", "ilst"]).unwrap()).unwrap();
    assert!(items.len() > 2, "{}", items.len());
    assert!(!has_partial(&out));
}

/// 색인이 첫 요청보다 길고 본문이 짧게 끊겨도 받은 곳부터 이어 읽는다.
#[tokio::test]
async fn long_index_is_read_in_pieces() {
    let src = with_free(&source(), 1_500_000);
    let body = src.clone();
    let server = serve(src.clone(), move |n, a, _| {
        // 두 번째 색인 요청은 1000바이트만 준다
        (n == 1).then(|| partial(&body[a..a + 1000], a, body.len()))
    })
    .await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    get(&server, &out, tr(2_000, 5_000)).await.unwrap();
    mp4::assert_cut(&src, &std::fs::read(&out).unwrap(), 2.0, 5.0);
    let r = media_ranges(&server).await;
    // 처음 1 MiB → free 뒤 상자 헤더까지(1000바이트만 옴) → 나머지 → moov 전체 → 데이터
    assert_eq!(r.len(), 5, "{r:?}");
    assert_eq!(r[1].0, 1 << 20);
    assert_eq!(r[2].0, (1 << 20) + 1000);
}

/// `ftyp`와 `moov` 사이에 빈 상자를 넣고 `stco`를 그만큼 민다.
fn with_free(src: &[u8], n: usize) -> Vec<u8> {
    let ftyp = u32::from_be_bytes(src[..4].try_into().unwrap()) as usize;
    let mut tail = src[ftyp..].to_vec();
    let at: Vec<usize> = (0..tail.len() - 4)
        .filter(|&i| &tail[i..i + 4] == b"stco")
        .take(2)
        .collect();
    for i in at {
        let u = |b: &[u8]| u32::from_be_bytes(b.try_into().unwrap());
        for k in 0..u(&tail[i + 8..i + 12]) as usize {
            let p = i + 12 + k * 4;
            let v = u(&tail[p..p + 4]) + n as u32;
            tail[p..p + 4].copy_from_slice(&v.to_be_bytes());
        }
    }
    let mut free = vec![0u8; n];
    free[..4].copy_from_slice(&(n as u32).to_be_bytes());
    free[4..8].copy_from_slice(b"free");
    [&src[..ftyp], &free, &tail].concat()
}

/// 끊긴 뒤 이어받은 파일이 끊지 않은 파일과 바이트가 같다. 데이터는 받은 곳부터만 요청한다.
#[tokio::test]
async fn resume_is_byte_identical() {
    let want = whole(tr(3_000, 9_000)).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    leave_partial(&out, tr(3_000, 9_000), 700).await;
    let sc = sidecar(&out);
    assert_eq!(sc["v"], 2);
    assert_eq!(sc["progressive"]["totalLen"], want.len());
    let st = &sc["pdRange"];
    assert_eq!(
        (&st["startMs"], &st["endMs"]),
        (&3_000.into(), &9_000.into())
    );
    assert_eq!(st["srcLen"], source().len());
    let committed = sc["committedLen"].as_u64().unwrap();
    assert_eq!(committed, st["headLen"].as_u64().unwrap() + 700);

    let server = serve(source(), |_, _, _| None).await;
    let ev = Events::default();
    let r = run(config(&server), request(&out, tr(3_000, 9_000)), &ev)
        .await
        .unwrap();
    assert!(
        matches!(r, DownloadOutcome::Completed { resumed_from, .. } if resumed_from == committed)
    );
    assert_eq!(std::fs::read(&out).unwrap(), want);
    let data = media_ranges(&server).await[1];
    assert_eq!(data.0 as u64, st["dataStart"].as_u64().unwrap() + 700);
    assert_eq!(data.1 as u64, st["dataEnd"].as_u64().unwrap() - 1);
}

/// 다 받고 마무리 앞에서 멈춘 `.part`는 미디어를 요청하지 않고 마무리한다.
#[tokio::test]
async fn completed_part_finishes_without_requests() {
    let want = whole(tr(3_000, 9_000)).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    // Skip인데 받는 사이 최종 파일이 생기면 다 받은 `.part`가 남는다
    let server = MockServer::start().await;
    mount_info(&server).await;
    mount_mpd(&server, OLD, None).await;
    let target = out.clone();
    mount_media(&server, OLD, source(), move |n, _, _| {
        if n == 1 {
            std::fs::write(&target, b"other").unwrap();
        }
        None
    })
    .await;
    let mut req = request(&out, tr(3_000, 9_000));
    req.on_existing = DuplicatePolicy::Skip;
    let r = run(config(&server), req, &Events::default()).await.unwrap();
    assert!(matches!(r, DownloadOutcome::Skipped { .. }), "{r:?}");
    assert!(has_partial(&out));

    let server = serve(source(), |_, _, _| None).await;
    get(&server, &out, tr(3_000, 9_000)).await.unwrap();
    assert_eq!(std::fs::read(&out).unwrap(), want);
    assert!(media_ranges(&server).await.is_empty());
    assert!(!has_partial(&out));
}

/// 원본 색인이 바뀌었으면(크기는 같다) 섞지 않고 `SourceChanged`로 끝낸다.
#[tokio::test]
async fn changed_index_is_source_changed() {
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    leave_partial(&out, tr(3_000, 9_000), 700).await;
    let mut other = source();
    let at = other.windows(4).position(|w| w == b"mvhd").unwrap() + 8;
    other[at] ^= 1; // 만든 시각
    let server = serve(other, |_, _, _| None).await;
    let e = get(&server, &out, tr(3_000, 9_000)).await.unwrap_err();
    assert!(matches!(e, Error::SourceChanged { .. }), "{e:?}");
    assert!(!has_partial(&out));
    assert!(!out.exists());
    assert_eq!(media_ranges(&server).await.len(), 1);
}

/// 원본은 같은데 새 머리의 지문이 다르거나 머리를 다 쓰기 전에 죽었으면 처음부터 받는다. 받은 것이 없으면 전체 크기가
/// 0으로 적혀 있어도 다 받은 것으로 보지 않는다.
#[tokio::test]
async fn stale_head_restarts() {
    let want = whole(tr(3_000, 9_000)).await;
    for case in ["crc", "short", "empty"] {
        let dir = tempfile::tempdir().unwrap();
        let out = out_path(&dir);
        leave_partial(&out, tr(3_000, 9_000), 700).await;
        let mut sc = sidecar(&out);
        match case {
            "crc" => sc["pdRange"]["headCrc"] = 1.into(),
            "empty" => {
                sc["committedLen"] = 0.into();
                sc["progressive"]["totalLen"] = 0.into();
            }
            _ => sc["committedLen"] = 0.into(),
        }
        std::fs::write(part_files(&out).1, sc.to_string()).unwrap();
        let server = serve(source(), |_, _, _| None).await;
        let r = get(&server, &out, tr(3_000, 9_000)).await.unwrap();
        assert!(
            matches!(
                r,
                DownloadOutcome::Completed {
                    resumed_from: 0,
                    ..
                }
            ),
            "{case}: {r:?}"
        );
        assert_eq!(std::fs::read(&out).unwrap(), want, "{case}");
    }
}

/// 머리만 쓰고 끊긴 `.part`도 이어받는다. 처음부터 다시 쓰지 않는다.
#[tokio::test]
async fn a_part_with_only_the_head_is_resumed() {
    let want = whole(tr(3_000, 9_000)).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    leave_partial(&out, tr(3_000, 9_000), 0).await;
    let head = sidecar(&out)["pdRange"]["headLen"].as_u64().unwrap();
    assert_eq!(sidecar(&out)["committedLen"], head);
    let server = serve(source(), |_, _, _| None).await;
    let r = get(&server, &out, tr(3_000, 9_000)).await.unwrap();
    assert!(
        matches!(r, DownloadOutcome::Completed { resumed_from, .. } if resumed_from == head),
        "{r:?}"
    );
    assert_eq!(std::fs::read(&out).unwrap(), want);
}

/// 조금씩이라도 받고 있으면 재시도 횟수(5)를 넘겨 끊겨도 계속 이어받는다(색인·데이터 요청 모두).
#[tokio::test]
async fn progress_resets_the_retry_count() {
    let want = whole(tr(3_000, 9_000)).await;
    for data in [false, true] {
        let body = source();
        let server = serve(source(), move |n, a, _| {
            let cut = if data { 1..9 } else { 0..8 };
            cut.contains(&n)
                .then(|| partial(&body[a..a + 100], a, body.len()))
        })
        .await;
        let dir = tempfile::tempdir().unwrap();
        let out = out_path(&dir);
        get(&server, &out, tr(3_000, 9_000)).await.unwrap();
        assert_eq!(std::fs::read(&out).unwrap(), want, "{data}");
        assert_eq!(media_ranges(&server).await.len(), 10, "{data}");
    }
}

/// 색인을 한 바이트도 못 받으면 정해진 횟수만 다시 묻고 끝낸다.
#[tokio::test]
async fn index_errors_give_up() {
    let server = serve(source(), |_, _, _| Some(ResponseTemplate::new(500))).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    let r = tokio::time::timeout(LIMIT, get(&server, &out, tr(3_000, 9_000)));
    let e = r.await.expect("끝나지 않는다").unwrap_err();
    assert!(matches!(e, Error::HttpStatus { status: 500, .. }), "{e:?}");
    assert!(media_ranges(&server).await.len() <= 6);
}

/// 끝나지 않는지 볼 때 기다리는 시간.
const LIMIT: std::time::Duration = std::time::Duration::from_secs(20);

/// 끊기지 않은 받기는 재시도 대기 없이 끝난다.
#[tokio::test]
async fn a_clean_download_never_waits_to_retry() {
    let server = serve(source(), |_, _, _| None).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    let mut cfg = config(&server);
    cfg.retry.base = LIMIT * 100;
    cfg.retry.cap = LIMIT * 100;
    let ev = Events::default();
    let r = tokio::time::timeout(LIMIT, run(cfg, request(&out, tr(3_000, 9_000)), &ev));
    r.await.expect("재시도를 기다린다").unwrap();
}

/// 색인 응답이 요청보다 길면 남는 바이트는 버리고, 요청한 자리부터 다시 묻는다.
#[tokio::test]
async fn extra_index_bytes_are_dropped() {
    let src = with_free(&source(), 1_500_000);
    let body = src.clone();
    let server = serve(src.clone(), move |n, _, b| {
        let junk = [&body[..=b], &[0xee; 5000]].concat();
        (n == 0).then(|| partial(&junk, 0, body.len()))
    })
    .await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    get(&server, &out, tr(2_000, 5_000)).await.unwrap();
    mp4::assert_cut(&src, &std::fs::read(&out).unwrap(), 2.0, 5.0);
    assert_eq!(media_ranges(&server).await[1].0, 1 << 20);
}

/// 이어받을 때 색인 위치가 원본에 없으면(416) 원본이 바뀐 것이다. 받다 만 파일을 남기지 않는다.
#[tokio::test]
async fn index_416_on_resume_drops_the_part() {
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    leave_partial(&out, tr(3_000, 9_000), 700).await;
    let server = serve(source(), |_, _, _| Some(ResponseTemplate::new(416))).await;
    let e = get(&server, &out, tr(3_000, 9_000)).await.unwrap_err();
    assert!(matches!(e, Error::SourceChanged { .. }), "{e:?}");
    assert!(!has_partial(&out));
}

/// 다른 구간이나 전체 받기의 `.part`에는 이어 쓰지 않고, 생방송 녹화는 건드리지 않는다.
#[tokio::test]
async fn never_mixes_with_other_jobs() {
    let want = whole(tr(3_000, 9_000)).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    // 다른 구간
    leave_partial(&out, tr(1_000, 9_000), 700).await;
    let server = serve(source(), |_, _, _| None).await;
    get(&server, &out, tr(3_000, 9_000)).await.unwrap();
    assert_eq!(std::fs::read(&out).unwrap(), want);
    // 전체 받기
    let mut sc = Sidecar::new(content(), QUALITY, PlaybackKind::Progressive);
    sc.progressive = Some(ProgressiveState {
        total_len: Some(source().len() as u64),
    });
    let mut p = PartFile::create(&out, sc).unwrap();
    p.write(&source()[..500]).unwrap();
    p.checkpoint(|_| {}).await.unwrap();
    drop(p);
    get(&server, &out, tr(3_000, 9_000)).await.unwrap();
    assert_eq!(std::fs::read(&out).unwrap(), want);
    // 생방송 녹화
    let live = ContentRef::Live {
        channel_id: "000000000000000000000000000000e5".into(),
    };
    let mut sc = Sidecar::new(live, "144p", PlaybackKind::Live);
    sc.hls = Some(HlsState {
        init_len: 4,
        ..HlsState::default()
    });
    let mut p = PartFile::create(&out, sc).unwrap();
    p.write(b"initMEDIA").unwrap();
    p.checkpoint(|_| {}).await.unwrap();
    drop(p);
    let e = get(&server, &out, tr(3_000, 9_000)).await.unwrap_err();
    assert!(matches!(e, Error::PartialRecording { .. }), "{e:?}");
    assert_eq!(std::fs::read(part_files(&out).0).unwrap(), b"initMEDIA");
}

/// 구간 `.part`에 전체 받기 요청이 오면 섞지 않고 처음부터 받는다.
#[tokio::test]
async fn full_download_does_not_reuse_a_range_part() {
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    leave_partial(&out, tr(3_000, 9_000), 700).await;
    let server = MockServer::start().await;
    mount_info(&server).await;
    mount_mpd(&server, OLD, None).await;
    Mock::given(method("GET"))
        .and(path(OLD))
        .respond_with(common::RangeBody(source()))
        .mount(&server)
        .await;
    let mut req = request(&out, tr(0, 1));
    req.range = None;
    run(config(&server), req, &Events::default()).await.unwrap();
    assert_eq!(std::fs::read(&out).unwrap(), source());
}

/// 서명 주소가 만료되면 다시 조회해 새 주소에서 이어 받는다(색인·데이터 요청 모두).
#[tokio::test]
async fn expired_url_is_reresolved() {
    let want = whole(tr(3_000, 9_000)).await;
    for fail_at in [0usize, 2] {
        let server = MockServer::start().await;
        mount_info(&server).await;
        mount_mpd(&server, OLD, Some(1)).await;
        mount_mpd(&server, NEW, None).await;
        let body = source();
        mount_media(&server, OLD, source(), move |n, a, _| match n {
            n if n >= fail_at => Some(ResponseTemplate::new(403)),
            1 => Some(partial(&body[a..a + 500], a, body.len())),
            _ => None,
        })
        .await;
        mount_media(&server, NEW, source(), |_, _, _| None).await;
        let dir = tempfile::tempdir().unwrap();
        let out = out_path(&dir);
        let ev = Events::default();
        run(config(&server), request(&out, tr(3_000, 9_000)), &ev)
            .await
            .unwrap();
        assert_eq!(std::fs::read(&out).unwrap(), want, "{fail_at}");
        assert_eq!(ev.last().refreshes, 1);
    }
}

/// 새 주소도 바로 403이면 로그인 문제로 끝낸다.
#[tokio::test]
async fn forbidden_after_refresh_is_auth() {
    let server = serve(source(), |_, _, _| Some(ResponseTemplate::new(403))).await;
    let dir = tempfile::tempdir().unwrap();
    let e = get(&server, &out_path(&dir), tr(0, 1_000)).await;
    assert!(
        matches!(e, Err(Error::AuthRequired { status: 403 })),
        "{e:?}"
    );
}

/// Range를 모르는 서버(200): 색인에서 바로 거부하고, 받다 만 파일이 있으면 남긴다.
#[tokio::test]
async fn server_ignoring_range_is_rejected() {
    let ok = || ResponseTemplate::new(200).set_body_bytes(source());
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    let server = serve(source(), move |_, _, _| Some(ok())).await;
    let e = get(&server, &out, tr(3_000, 9_000)).await.unwrap_err();
    assert!(
        matches!(&e, Error::Unsupported(Unsupported::RangeSource(_))),
        "{e:?}"
    );
    assert_eq!(media_ranges(&server).await.len(), 1);
    assert!(!has_partial(&out));

    leave_partial(&out, tr(3_000, 9_000), 700).await;
    get(&server, &out, tr(3_000, 9_000)).await.unwrap_err();
    assert!(has_partial(&out));

    // 색인은 206인데 데이터만 200: 재시도한 뒤 끝내고 받은 것은 남긴다
    let server = serve(source(), move |n, _, _| (n > 0).then(ok)).await;
    let e = get(&server, &out, tr(3_000, 9_000)).await.unwrap_err();
    assert!(matches!(e, Error::Parse { .. }), "{e:?}");
    assert!(has_partial(&out));
    let server = serve(source(), |_, _, _| None).await;
    get(&server, &out, tr(3_000, 9_000)).await.unwrap();
    assert_eq!(std::fs::read(&out).unwrap(), whole(tr(3_000, 9_000)).await);
}

/// 응답 위치·원본 크기가 다르거나 416이면 원본이 바뀐 것으로 본다. 요청보다 많이 오면 길이 불일치다.
#[tokio::test]
async fn inconsistent_responses_are_rejected() {
    let src = source();
    let len = src.len();
    for (name, changed) in [
        ("위치", true),
        ("크기", true),
        ("416", true),
        ("Content-Range 없음", true),
        ("초과", false),
    ] {
        let body = src.clone();
        let server = serve(src.clone(), move |n, a, _| {
            (n == 1).then(|| match name {
                "위치" => partial(&body[..10], a + 5, len),
                "크기" => partial(&body[..10], a, len + 1),
                "416" => ResponseTemplate::new(416),
                "초과" => partial(&vec![0; len], a, len),
                _ => ResponseTemplate::new(206).set_body_bytes(vec![0; 9]),
            })
        })
        .await;
        let dir = tempfile::tempdir().unwrap();
        let out = out_path(&dir);
        let e = get(&server, &out, tr(3_000, 9_000)).await.unwrap_err();
        if changed {
            assert!(matches!(e, Error::SourceChanged { .. }), "{name}: {e:?}");
        } else {
            assert!(matches!(e, Error::LengthMismatch { .. }), "{name}: {e:?}");
        }
        assert!(!has_partial(&out), "{name}");
    }
}

/// 자를 수 없는 파일은 색인만 보고 거부한다. 아무것도 만들지 않는다.
#[tokio::test]
async fn unsupported_files_are_rejected_before_writing() {
    let src = source();
    let ftyp = u32::from_be_bytes(src[..4].try_into().unwrap()) as usize;
    let moov = u32::from_be_bytes(src[ftyp..ftyp + 4].try_into().unwrap()) as usize;
    let moov_last = [&src[..ftyp], &src[ftyp + moov..], &src[ftyp..ftyp + moov]].concat();
    let cut_short = src[..ftyp + moov / 2].to_vec();
    let mut broken = src.clone();
    let at = broken.windows(4).position(|w| w == b"stsc").unwrap();
    broken[at + 12..at + 16].copy_from_slice(&[0xff; 4]);
    for (name, body) in [
        ("색인이 뒤", moov_last),
        ("색인이 잘림", cut_short),
        ("손상", broken),
        ("조각", fixture("testdata/vod/audio_cmaf.m4a")),
        ("mp4 아님", b"<html>not a video</html>".to_vec()),
    ] {
        let server = serve(body, |_, _, _| None).await;
        let dir = tempfile::tempdir().unwrap();
        let out = out_path(&dir);
        let e = get(&server, &out, tr(3_000, 9_000)).await.unwrap_err();
        assert!(
            matches!(&e, Error::Unsupported(Unsupported::RangeSource(_))),
            "{name}: {e:?}"
        );
        assert!(!has_partial(&out) && !out.exists(), "{name}");
        // 오류에 서명이 새지 않는다
        assert!(!format!("{e:?} {e}").contains("sig"), "{name}");
    }
}

/// 영상 밖 구간은 `RangeOutOfBounds`다.
#[tokio::test]
async fn out_of_bounds() {
    let server = serve(source(), |_, _, _| None).await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    let e = get(&server, &out, tr(60_000, 70_000)).await.unwrap_err();
    assert!(matches!(e, Error::RangeOutOfBounds { .. }), "{e:?}");
    assert!(!has_partial(&out));
}

/// 받는 도중 취소하면 받은 만큼 남고 이어받은 결과가 같다.
#[tokio::test]
async fn cancel_keeps_the_part() {
    let want = whole(tr(3_000, 9_000)).await;
    let src = source();
    let server = serve(src.clone(), move |n, a, _| {
        match n {
            0 => None,
            1 => Some(partial(&src[a..a + 900], a, src.len())),
            // 이어 받는 요청이 오래 걸린다
            _ => Some(partial(&[], a, src.len()).set_delay(std::time::Duration::from_secs(30))),
        }
    })
    .await;
    let dir = tempfile::tempdir().unwrap();
    let out = out_path(&dir);
    let cancel = CancellationToken::new();
    let c = cancel.clone();
    let on_progress = move |p: chzzk_core::Progress| {
        if p.bytes > 0 {
            c.cancel();
        }
    };
    let e = Chzzk::new(config(&server))
        .unwrap()
        .download(request(&out, tr(3_000, 9_000)), cancel, &on_progress)
        .await
        .unwrap_err();
    assert!(matches!(e, Error::Cancelled), "{e:?}");
    assert!(has_partial(&out));
    let server = serve(source(), |_, _, _| None).await;
    get(&server, &out, tr(3_000, 9_000)).await.unwrap();
    assert_eq!(std::fs::read(&out).unwrap(), want);
}
