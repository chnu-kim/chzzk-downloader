//! 빠른 다시보기 HLS(fMP4) 다운로드(설계 §5.4).
//!
//! 1. master GET → `parse_master` → `track_id == quality_id` variant(없으면 `height` 폴백).
//! 2. media GET → `parse_media` → 지문(세그먼트 수, EXTINF crc32, init 길이). init GET.
//!    - 새로 시작: `.part`에 init을 쓰고 checkpoint(`next_index = 0`).
//!    - 재개: sidecar 지문과 비교해 다르면 `SourceChanged`.
//! 3. `stream::iter(next_index..n).map(fetch).buffered(c)`(구간이면 `next_index..last_excl`). `buffered`가 순서를 지키므로
//!    writer는 단일 루프다.
//! 4. 세그먼트마다 2xx, `Content-Length` 일치, 첫 상자(`styp`/`moof`/`sidx`, init은 `ftyp`)를 검사한다.
//!    CDN의 HTML 오류 페이지를 이어 붙이지 않기 위해서다. 통과하면 쓰고 `next_index += 1`.
//!    `committed_len`은 항상 세그먼트 경계다.
//! 5. 403: stream을 drop(진행 중 fetch 취소) → `Reresolving` → 1~2단계 재실행(지문 검증) →
//!    `next_index`부터 계속. 재조회 직후 같은 세그먼트가 또 403이면 `AuthRequired`.

use std::time::{Duration, Instant};

use ::url::Url;
use bytes::Bytes;
use futures_util::StreamExt;
use futures_util::stream;
use tokio::time::Instant as TokioInstant;

use super::part::{HlsRange, HlsState, PartFile, SIDECAR_VERSION_RANGE, Sidecar};
use super::retry::{Failure, Patience, RetryPolicy, classify_failure, is_connection_failure};
use super::{DownloadOutcome, Job, MAX_CONCURRENCY, Throttles, finish};
use crate::client::{Chzzk, MAX_API_BODY, read_capped_throttled};
use crate::error::{Error, Unsupported};
use crate::hls::{self, MediaPlaylist, Variant};
use crate::model::{PlaybackKind, Quality, Source};

/// 세그먼트 수 기준 checkpoint 주기.
const CHECKPOINT_SEGMENTS: u32 = 32;
/// 시간 기준 checkpoint 주기.
const CHECKPOINT_EVERY: Duration = Duration::from_secs(5);

/// 응답 본문의 종류. 검사 방법이 다르다.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Body {
    /// master·media playlist(크기 상한만)
    Playlist,
    /// fMP4 init(`ftyp`)
    Init,
    /// fMP4 세그먼트(`styp`/`moof`/`sidx`)
    Segment,
}

/// 세그먼트 본문 상한. 실물 세그먼트는 2초 분량으로 1080p도 수 MB다.
const MAX_SEGMENT_BODY: usize = 256 * 1024 * 1024;
/// init 본문 상한. 실물 init은 1 KB 남짓이다.
const MAX_INIT_BODY: usize = 16 * 1024 * 1024;

impl Body {
    /// 본문 크기 상한.
    fn limit(self) -> usize {
        match self {
            Body::Playlist => MAX_API_BODY,
            Body::Init => MAX_INIT_BODY,
            Body::Segment => MAX_SEGMENT_BODY,
        }
    }

    /// 오류의 `Parse.what`.
    fn what(self) -> &'static str {
        match self {
            Body::Playlist => "playlist",
            Body::Init => "init segment",
            Body::Segment => "segment",
        }
    }
}

/// 받은 playlist와 init.
struct Loaded {
    playlist: MediaPlaylist,
    init: Bytes,
    /// `hls::durations_crc`
    crc: u32,
}

impl Loaded {
    fn segment_count(&self) -> u32 {
        self.playlist.segments.len() as u32
    }

    /// sidecar 지문과 같은가. 다르면 그 내용을 돌려준다.
    ///
    /// 세그먼트 수·EXTINF crc·init 길이를 본다. `media_sequence`는 기록만 하고 비교하지 않는다
    /// (세그먼트는 playlist 안 위치로 고른다).
    fn mismatch(&self, st: &HlsState) -> Option<String> {
        let mut diff = Vec::new();
        if st.segment_count != self.segment_count() {
            diff.push(format!(
                "세그먼트 수 {} → {}",
                st.segment_count,
                self.segment_count()
            ));
        }
        if st.durations_crc != self.crc {
            diff.push("세그먼트 길이 목록이 다릅니다".to_string());
        }
        if st.init_len as usize != self.init.len() {
            diff.push(format!("init 크기 {} → {}", st.init_len, self.init.len()));
        }
        (!diff.is_empty()).then(|| diff.join(", "))
    }

    /// 새 `.part`의 HLS 상태. 구간이면 `next_index`는 구간의 첫 조각이다.
    fn state(&self, range: Option<HlsRange>) -> HlsState {
        HlsState {
            next_index: range.map_or(0, |r| r.first),
            segment_count: self.segment_count(),
            durations_crc: self.crc,
            init_len: self.init.len() as u32,
            media_sequence: self.playlist.media_sequence,
            range,
        }
    }
}

/// HLS 다운로드를 끝까지 한다.
pub(crate) async fn run(
    job: &mut Job<'_>,
    master_url: Url,
    tracks: Vec<Quality>,
    part: &mut Option<PartFile>,
) -> Result<DownloadOutcome, Error> {
    let mut resumed_from = part.as_ref().map_or(0, PartFile::written);
    let mut loaded = acquire(job, Some((master_url, tracks))).await?;
    let concurrency = usize::from(job.req.concurrency.get().min(MAX_CONCURRENCY));

    let n = loaded.segment_count();
    // 재개면 지문과 구간을 확인하고, 아니면 구간을 고른 뒤 `.part`를 만들어 init을 쓴다.
    let p = match part {
        Some(p) => {
            let st = p.staged().hls.ok_or_else(|| Error::SourceChanged {
                detail: "sidecar에 HLS 상태가 없습니다".into(),
            })?;
            if let Some(d) = loaded.mismatch(&st) {
                return Err(Error::SourceChanged { detail: d });
            }
            // 방어 검사: `owned_by`가 이미 구간이 다른 `.part`를 걸렀다
            if st.range.map(|r| r.time_range()) != job.req.range {
                return Err(Error::SourceChanged {
                    detail: "sidecar의 구간이 요청과 다릅니다".into(),
                });
            }
            if let Some(r) = st.range
                && !(r.first < r.last_excl && r.last_excl <= n)
            {
                return Err(Error::SourceChanged {
                    detail: format!(
                        "sidecar의 구간 {}..{}이 전체 {n}과 맞지 않습니다",
                        r.first, r.last_excl
                    ),
                });
            }
            p
        }
        None => {
            // `.part`를 만들기 전에 구간을 고른다. 잘못된 구간이면 `.part`가 생기지 않는다.
            let range = match job.req.range {
                Some(r) => {
                    let sp = hls::select_range(&loaded.playlist, r)?;
                    Some(HlsRange {
                        first: sp.first,
                        last_excl: sp.last_excl,
                        start_ms: r.start_ms,
                        end_ms: r.end_ms,
                    })
                }
                None => None,
            };
            let mut sc = Sidecar::new(
                job.req.content.clone(),
                job.req.quality_id.clone(),
                PlaybackKind::LiveRewindHls,
            );
            sc.hls = Some(loaded.state(range));
            if range.is_some() {
                sc.v = SIDECAR_VERSION_RANGE;
            }
            part.insert(PartFile::create(&job.req.output, sc)?)
        }
    };
    // 받을 조각 범위. 재조회 뒤에도 바뀌지 않는다(지문이 같으면 같은 위치다).
    let (first, last_excl) = p
        .staged()
        .hls
        .and_then(|h| h.range)
        .map_or((0, n), |r| (r.first, r.last_excl));
    // committed_len > 0이면 init은 이미 쓰였다(init 쓰기와 첫 checkpoint가 함께 일어난다).
    if p.written() == 0 {
        resumed_from = 0;
        p.write(&loaded.init)?;
        p.checkpoint(|s| {
            if let Some(h) = s.hls.as_mut() {
                h.next_index = first;
            }
        })
        .await?;
    }

    let durations: Vec<u32> = loaded
        .playlist
        .segments
        .iter()
        .map(|s| s.duration_ms)
        .collect();
    let total_ms: u64 = durations[first as usize..last_excl as usize]
        .iter()
        .map(|&d| u64::from(d))
        .sum();
    let mut next = p.staged().hls.map_or(first, |h| h.next_index);
    if next < first || next > last_excl {
        return Err(Error::SourceChanged {
            detail: format!("sidecar의 다음 세그먼트 {next}가 범위 {first}..{last_excl} 밖입니다"),
        });
    }
    let mut done_ms: u64 = durations[first as usize..next as usize]
        .iter()
        .map(|&d| u64::from(d))
        .sum();
    // `k`는 playlist 안 절대 index. 진행률은 구간 기준이다.
    let report = |job: &mut Job<'_>, bytes: u64, k: u32, done_ms: u64| {
        job.report.update(|r| {
            r.bytes = bytes;
            r.segments = Some((k - first, last_excl - first));
            r.media_secs = Some((done_ms as f64 / 1000.0, total_ms as f64 / 1000.0));
            r.total_bytes_estimate =
                (done_ms > 0).then_some((bytes as f64 * total_ms as f64 / done_ms as f64) as u64);
        });
    };
    report(job, p.written(), next, done_ms);

    let policy = job.chzzk.config().retry;
    let chzzk = job.chzzk;
    let mut last_cp = Instant::now();
    let mut since_cp = 0u32;
    // 재조회한 뒤 아직 받지 못한 세그먼트 index. 그 세그먼트가 또 403이면 인증 문제다.
    let mut refreshed_at: Option<u32> = None;
    // 속도 제한(rate-limit.md §3.4). 세그먼트 본문 읽기에서만 치른다.
    let throttle: &Throttles = &job.req.throttle;
    // 빠른 재시도(`fetch`)를 다 쓴 연결 계열 실패의 인내 장부(core.md 구현 중 변경 56)
    let mut patience = Patience::default();
    // 마지막 진전(또는 스트림 시작) 이후 시각. 실패한 시도가 예산에서 차지하는 시간을 잰다.
    let mut since_progress = TokioInstant::now();
    'refresh: loop {
        let uris: Vec<Url> = loaded.playlist.segments[next as usize..last_excl as usize]
            .iter()
            .map(|s| s.uri.clone())
            .collect();
        // `buffered`는 완료 순서와 무관하게 입력 순서대로 내놓는다. 그래서 첫 `Err`는 늘 `next`의 것이다.
        let mut segs = stream::iter(uris)
            .map(|u| async move { fetch(chzzk, policy, &u, Body::Segment, Some(throttle)).await })
            .buffered(concurrency);
        while let Some(r) = job.cancellable(segs.next()).await? {
            let bytes = match r {
                Ok(b) => b,
                Err(Failure::Expired) => {
                    // 진행 중인 fetch를 모두 취소한다.
                    drop(segs);
                    if refreshed_at == Some(next) {
                        return Err(Error::AuthRequired { status: 403 });
                    }
                    let fresh = acquire(job, None).await?;
                    let st = p.staged().hls.unwrap_or_default();
                    if let Some(d) = fresh.mismatch(&st) {
                        // CDN이 잠깐 다른 playlist를 줬을 수 있다. 받은 바이트는 sidecar 지문과
                        // 맞으므로 남기고, 다음 실행이 지문을 다시 검사한다(설계 §8.2).
                        job.keep_partial = true;
                        return Err(Error::SourceChanged { detail: d });
                    }
                    loaded = fresh;
                    refreshed_at = Some(next);
                    continue 'refresh;
                }
                Err(Failure::Retry(e)) if is_connection_failure(&e) => {
                    // 스트림을 버리고(진행 중 fetch 취소) 기다린 뒤 `next`부터 다시 시작한다.
                    drop(segs);
                    job.wait_for_network(&mut patience, e, since_progress.elapsed())
                        .await?;
                    since_progress = TokioInstant::now();
                    // 기다리는 사이 새 주소도 만료됐을 수 있다(progressive의 `recover`와 같다)
                    refreshed_at = None;
                    continue 'refresh;
                }
                Err(Failure::Retry(e) | Failure::Fatal(e)) => return Err(e),
            };
            // 진전: 인내 시계를 처음부터 센다.
            patience.reset();
            since_progress = TokioInstant::now();
            job.resume_downloading();
            p.write(&bytes)?;
            done_ms += u64::from(durations[next as usize]);
            next += 1;
            refreshed_at = None;
            p.stage(|s| {
                if let Some(h) = s.hls.as_mut() {
                    h.next_index = next;
                }
            });
            since_cp += 1;
            report(job, p.written(), next, done_ms);
            if since_cp >= CHECKPOINT_SEGMENTS || last_cp.elapsed() >= CHECKPOINT_EVERY {
                p.checkpoint(|_| {}).await?;
                since_cp = 0;
                last_cp = Instant::now();
            }
        }
        break;
    }
    if let Err(e) = ensure_complete(next, last_excl) {
        job.keep_partial = true; // 받은 조각은 맞다. 지우지 않는다
        return Err(e);
    }
    finish(job, part, resumed_from).await
}

/// 받기 루프가 끝났는데 범위 끝에 닿지 않았으면 `SourceChanged`. 덜 받은 파일을 마무리(변환)하지 않는다.
/// 지금 루프 구조로는 닿을 수 없는 방어 검사다(URI 목록을 모두 소비해야 끝난다).
fn ensure_complete(next: u32, last_excl: u32) -> Result<(), Error> {
    if next == last_excl {
        return Ok(());
    }
    Err(Error::SourceChanged {
        detail: format!("조각 {next}에서 멈췄습니다(끝 {last_excl})"),
    })
}

/// playlist와 init을 받는다. `src`가 없으면 먼저 재조회한다.
///
/// 403이면 재조회해서 다시 받는다. 재조회 직후에 또 403이면 `AuthRequired`.
/// 재조회 결과가 DASH(`inKey`)로 바뀌었으면 `Job::reresolve`가 `PlaybackChanged`를 낸다.
async fn acquire(job: &mut Job<'_>, mut src: Option<(Url, Vec<Quality>)>) -> Result<Loaded, Error> {
    let mut just_refreshed = false;
    let mut patience = Patience::default();
    loop {
        let (master_url, tracks) = match src.take() {
            Some(x) => x,
            None => {
                let r = job.reresolve().await?;
                just_refreshed = true;
                let now = r.kind();
                match r.source {
                    Source::LiveRewindHls { master_url, tracks } => (master_url, tracks),
                    Source::Progressive { .. } | Source::Live { .. } => {
                        return Err(Error::PlaybackChanged {
                            was: PlaybackKind::LiveRewindHls,
                            now,
                        });
                    }
                }
            }
        };
        let started = TokioInstant::now();
        match load(job, &master_url, &tracks).await {
            Ok(l) => {
                job.resume_downloading();
                return Ok(l);
            }
            // playlist·init 연결 실패도 같은 인내: 같은 주소로 다시 받는다.
            Err(Failure::Retry(e)) if is_connection_failure(&e) => {
                job.wait_for_network(&mut patience, e, started.elapsed())
                    .await?;
                just_refreshed = false;
                src = Some((master_url, tracks));
            }
            Err(Failure::Expired) if just_refreshed => {
                return Err(Error::AuthRequired { status: 403 });
            }
            Err(Failure::Expired) => {}
            Err(Failure::Retry(e) | Failure::Fatal(e)) => return Err(e),
        }
    }
}

/// master → variant → media playlist → init.
async fn load(job: &Job<'_>, master_url: &Url, tracks: &[Quality]) -> Result<Loaded, Failure> {
    let policy = job.chzzk.config().retry;
    let master = fetch_cancellable(job, policy, master_url, Body::Playlist).await?;
    let master = utf8(&master, "master playlist")?;
    let variants = hls::parse_master(master, master_url).map_err(Failure::Fatal)?;
    let variant = pick_variant(&variants, &job.req.quality_id, tracks).map_err(Failure::Fatal)?;
    let media = fetch_cancellable(job, policy, &variant.uri, Body::Playlist).await?;
    let media = utf8(&media, "media playlist")?;
    let playlist = hls::parse_media(media, &variant.uri).map_err(Failure::Fatal)?;
    let init_url = playlist
        .init
        .clone()
        .ok_or(Failure::Fatal(Error::Unsupported(Unsupported::MissingMap)))?;
    let init = fetch_cancellable(job, policy, &init_url, Body::Init).await?;
    let crc = hls::durations_crc(&playlist);
    Ok(Loaded {
        playlist,
        init,
        crc,
    })
}

pub(super) fn utf8<'a>(b: &'a [u8], what: &'static str) -> Result<&'a str, Failure> {
    std::str::from_utf8(b).map_err(|e| {
        Failure::Fatal(Error::Parse {
            what,
            detail: e.to_string(),
        })
    })
}

/// `track_id == quality_id`인 variant. 없으면 `tracks`에서 그 화질의 높이를 찾아 `height`로 고른다
/// (설계 §4.1). 그래도 없으면 `QualityNotFound`.
pub fn pick_variant<'a>(
    variants: &'a [Variant],
    quality_id: &str,
    tracks: &[Quality],
) -> Result<&'a Variant, Error> {
    if let Some(v) = variants.iter().find(|v| v.track_id == quality_id) {
        return Ok(v);
    }
    let height = tracks
        .iter()
        .find(|t| t.id == quality_id)
        .and_then(|t| t.height);
    if let Some(h) = height
        && let Some(v) = variants.iter().find(|v| v.height == Some(h))
    {
        return Ok(v);
    }
    Err(Error::QualityNotFound {
        requested: quality_id.to_string(),
        available: tracks.iter().map(|t| t.id.clone()).collect(),
    })
}

/// 취소할 수 있는 `fetch`.
pub(super) async fn fetch_cancellable(
    job: &Job<'_>,
    policy: RetryPolicy,
    url: &Url,
    body: Body,
) -> Result<Bytes, Failure> {
    job.cancellable(fetch(job.chzzk, policy, url, body, None))
        .await
        .map_err(Failure::Fatal)?
}

/// 재시도를 포함한 GET. `Expired`와 `Fatal`, 재시도를 다 쓴 `Retry`를 돌려준다.
pub(super) async fn fetch(
    chzzk: &Chzzk,
    policy: RetryPolicy,
    url: &Url,
    body: Body,
    throttle: Option<&Throttles>,
) -> Result<Bytes, Failure> {
    let mut attempts = 0u32;
    loop {
        match fetch_once(chzzk, url, body, throttle).await {
            Ok(b) => return Ok(b),
            Err(Failure::Retry(e)) => {
                attempts += 1;
                if !policy.allows_retry(attempts) {
                    return Err(Failure::Retry(e));
                }
                tracing::debug!(attempts, error = %e, "세그먼트 재시도");
                tokio::time::sleep(policy.delay(attempts - 1)).await;
            }
            Err(f) => return Err(f),
        }
    }
}

/// GET 한 번과 본문 검사.
async fn fetch_once(
    chzzk: &Chzzk,
    url: &Url,
    body: Body,
    throttle: Option<&Throttles>,
) -> Result<Bytes, Failure> {
    let resp = match chzzk.media_get(url).send().await {
        Ok(r) => r,
        Err(e) => return Err(classify_failure(None, Some(e))),
    };
    let status = resp.status();
    if !status.is_success() {
        return Err(classify_failure(Some(status.as_u16()), None));
    }
    let expected = resp.content_length();
    let bytes = read_body(resp, body.limit(), throttle).await?;
    check_length(expected, &bytes, body)?;
    check_box(&bytes, body)?;
    Ok(bytes)
}

/// 본문을 `max`바이트까지 읽는다. 네트워크 오류는 재시도하고, 상한 초과는 `Parse`(`.part`는 남는다)다.
///
/// `read_timeout`은 idle만 끊으므로, 길이 없이 계속 흘러오는 응답(잘못 연결된 라이브 등)은 이
/// 상한이 막는다. 동시 요청 수만큼 본문을 메모리에 들고 있으므로 상한이 곧 메모리 상한이다.
async fn read_body(
    resp: reqwest::Response,
    max: usize,
    throttle: Option<&Throttles>,
) -> Result<Bytes, Failure> {
    read_capped_throttled(resp, max, throttle)
        .await
        .map_err(|e| match e {
            Error::Network(_) => Failure::Retry(e),
            e => Failure::Fatal(e),
        })
}

/// `Content-Length`와 받은 본문 길이가 같은지 검사한다. 다르면 재시도할 `Parse`.
///
/// 본문은 검사를 통과해야 `.part`에 쓰므로 틀린 바이트가 남지 않는다. 재시도를 다 써도 앞서 받은
/// 세그먼트를 지우지 않도록 `.part`를 지우는 `LengthMismatch`가 아니라 `Parse`로 낸다(구현 중 변경 36).
fn check_length(expected: Option<u64>, b: &[u8], body: Body) -> Result<(), Failure> {
    match expected {
        Some(n) if n != b.len() as u64 => Err(Failure::Retry(Error::Parse {
            what: body.what(),
            detail: format!("Content-Length {n}, 받은 본문 {}바이트", b.len()),
        })),
        _ => Ok(()),
    }
}

/// 첫 상자의 종류를 검사한다. 다르면 재시도할 `Parse`.
fn check_box(b: &[u8], body: Body) -> Result<(), Failure> {
    let allowed: &[&[u8; 4]] = match body {
        Body::Playlist => return Ok(()),
        Body::Init => &[b"ftyp"],
        Body::Segment => &[b"styp", b"moof", b"sidx"],
    };
    let ok = b.len() >= 8 && allowed.iter().any(|t| &b[4..8] == *t);
    if ok {
        return Ok(());
    }
    Err(Failure::Retry(Error::Parse {
        what: body.what(),
        detail: "fMP4 상자로 시작하지 않습니다(오류 페이지일 수 있습니다)".into(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 세그먼트·init도 상한까지만 읽는다. 넘으면 재시도하지 않는 `Parse`(`.part`는 남는다).
    #[tokio::test]
    async fn media_body_capped() {
        use wiremock::matchers::method;
        use wiremock::{Mock, MockServer, ResponseTemplate};

        assert!(Body::Segment.limit() > Body::Init.limit());
        assert_eq!(Body::Playlist.limit(), MAX_API_BODY);
        // 상한 값 자체(곱셈 상수가 바뀌면 실물 세그먼트가 막히거나 상한이 사라진다)
        assert_eq!(MAX_API_BODY, 8 << 20);
        assert_eq!(Body::Init.limit(), 16 << 20);
        assert_eq!(Body::Segment.limit(), 256 << 20);
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(vec![b'x'; 100]))
            .mount(&server)
            .await;
        let http = reqwest::Client::new();
        let get = || http.get(server.uri()).send();
        assert_eq!(
            read_body(get().await.unwrap(), 100, None)
                .await
                .unwrap()
                .len(),
            100
        );
        match read_body(get().await.unwrap(), 99, None).await {
            Err(Failure::Fatal(e)) => {
                assert!(matches!(e, Error::Parse { .. }), "{e:?}");
                assert!(e.is_resumable());
            }
            r => panic!("{r:?}"),
        }
    }

    /// 길이 불일치는 재시도하고, 재시도를 다 써도 `.part`를 남기는 오류다.
    #[test]
    fn length_mismatch_is_resumable() {
        assert!(check_length(Some(3), b"abc", Body::Segment).is_ok());
        assert!(check_length(None, b"abc", Body::Segment).is_ok());
        for n in [2, 4] {
            match check_length(Some(n), b"abc", Body::Segment) {
                Err(Failure::Retry(e)) => {
                    assert!(e.is_resumable(), "{e:?}");
                    assert!(
                        matches!(
                            e,
                            Error::Parse {
                                what: "segment",
                                ..
                            }
                        ),
                        "{e:?}"
                    );
                }
                r => panic!("{r:?}"),
            }
        }
    }

    #[test]
    fn ensure_complete_table() {
        assert!(ensure_complete(5, 5).is_ok());
        assert!(ensure_complete(0, 0).is_ok());
        assert!(matches!(
            ensure_complete(4, 5),
            Err(Error::SourceChanged { .. })
        ));
    }

    #[test]
    fn box_check() {
        let seg = |t: &[u8; 4]| {
            let mut v = vec![0, 0, 0, 8];
            v.extend_from_slice(t);
            v
        };
        assert!(check_box(&seg(b"styp"), Body::Segment).is_ok());
        assert!(check_box(&seg(b"moof"), Body::Segment).is_ok());
        assert!(check_box(&seg(b"sidx"), Body::Segment).is_ok());
        assert!(check_box(&seg(b"ftyp"), Body::Init).is_ok());
        assert!(matches!(
            check_box(&seg(b"ftyp"), Body::Segment),
            Err(Failure::Retry(Error::Parse { .. }))
        ));
        assert!(check_box(b"<html><body>", Body::Segment).is_err());
        assert!(check_box(b"abc", Body::Init).is_err());
        assert!(check_box(b"", Body::Playlist).is_ok());
    }

    #[test]
    fn pick_variant_fallback() {
        let base = Url::parse("http://h/m/master.m3u8").unwrap();
        let variants = hls::parse_master(
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=256x144\n144p/a.m3u8\n\
             #EXT-X-STREAM-INF:BANDWIDTH=2,RESOLUTION=1280x720\n../other/b.m3u8\n",
            &base,
        )
        .unwrap();
        let q = |id: &str, h: u32| Quality {
            id: id.into(),
            label: format!("{h}p"),
            resolution: Some(h),
            width: None,
            height: Some(h),
            bandwidth: None,
            frame_rate: None,
            audio_only: false,
        };
        let tracks = [q("144p", 144), q("720p", 720)];
        assert_eq!(
            pick_variant(&variants, "144p", &tracks).unwrap().height,
            Some(144)
        );
        // track_id가 맞지 않으면(디렉토리 밖) height로 고른다.
        assert_eq!(
            pick_variant(&variants, "720p", &tracks).unwrap().height,
            Some(720)
        );
        assert!(matches!(
            pick_variant(&variants, "1080p", &tracks),
            Err(Error::QualityNotFound { .. })
        ));
    }
}
