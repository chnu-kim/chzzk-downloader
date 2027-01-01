//! PD mp4를 Range 조각으로 차례로 받는다(설계 §5.3, core.md 구현 중 변경 95).
//!
//! 미디어 서버는 요청 하나가 앞부분(실측 약 15 MiB)을 지나면 속도를 크게 낮춘다. 그래서 `ClientConfig.media_piece`만큼씩
//! 끊어 한 번에 하나씩 요청한다(동시 요청은 늘리지 않는다).
//!
//! 응답 분기:
//! - `206`: `Content-Range: bytes {start}-*/{total}`. `start != offset`이거나 total이 sidecar와 다르면
//!   `SourceChanged`.
//! - `200`, `offset == 0`: 서버가 Range를 무시했다. 본문이 파일 전체라 이 요청 하나로 끝낸다. total = `Content-Length`(없으면 모름).
//! - `200`, `offset > 0`: 서버가 Range를 무시했다. truncate(0) 후 처음부터(`resumed_from = 0`).
//! - `416`: `offset == total`이면 이미 다 받았다. 아니면 `SourceChanged`.
//! - `403`: 서명 만료. 재조회 후 같은 `quality_id`의 새 주소로 같은 offset부터.
//!   재조회 직후 같은 요청이 다시 403이면 `AuthRequired`.
//! - 그 밖: `retry::classify_failure`.
//!
//! 스트림이 끝났는데 받은 길이가 total보다 짧으면 재시도로 보고 Range로 이어 받는다.

use std::time::{Duration, Instant};

use tokio::time::Instant as TokioInstant;

use ::url::Url;
use reqwest::StatusCode;
use reqwest::header::{CONTENT_RANGE, RANGE};

use super::part::{PartFile, ProgressiveState, Sidecar};
use super::retry::{Failure, Patience, classify_failure};
use super::{DownloadOutcome, Job, finish};
use crate::error::Error;
use crate::model::{PdRep, PlaybackKind, Source};
use crate::mpd::{AUDIO_QUALITY_ID, select_pd};

/// 바이트 기준 checkpoint 주기.
const CHECKPOINT_BYTES: u64 = 64 << 20;
/// 시간 기준 checkpoint 주기.
const CHECKPOINT_EVERY: Duration = Duration::from_secs(5);

/// progressive 다운로드를 끝까지 한다.
pub(crate) async fn run(
    job: &mut Job<'_>,
    reps: Vec<PdRep>,
    part: &mut Option<PartFile>,
) -> Result<DownloadOutcome, Error> {
    let mut resumed_from = part.as_ref().map_or(0, PartFile::written);
    // 오디오는 마무리가 받은 파일 뒤에 `moov`를 붙여 `.part`가 `total_len`보다 길어진다(audio-only.md A7). 마무리 직전에
    // 죽었거나 `finalize`가 `TargetExists`로 끝나 그 상태가 남았다면 요청하지 않는다: 그대로 `Range: bytes={written}-`를
    // 보내면 서버가 416을 주고 `total != offset`이라 이미 다 받은 작업이 `SourceChanged`로 실패한다. 마무리의 변환은
    // 멱등이라(`AlreadyFlat`, 도중에 끊겼으면 `resume`이 꼬리를 자르고 다시 바꾼다) 바로 `finish`로 가면 된다.
    // 비디오 PD에는 열지 않는다(`written > total`이 생길 경로가 없고, 지금의 416 확인 동작을 바꾸지 않는다).
    if job.req.quality_id == AUDIO_QUALITY_ID
        && let Some(p) = part.as_ref()
        && let Some(total) = p.staged().progressive.and_then(|s| s.total_len)
        && p.written() >= total
    {
        return finish(job, part, resumed_from).await;
    }
    let mut conn = Conn::new(select_pd(&reps, &job.req.quality_id)?.url.clone());
    loop {
        let before = part.as_ref().map_or(0, PartFile::written);
        let started = TokioInstant::now();
        let f = match attempt(job, &mut conn, part, &mut resumed_from).await {
            Ok(Step::Done) => break,
            Ok(Step::More) => {
                conn.piece_done();
                continue;
            }
            Err(f) => f,
        };
        let progressed = part.as_ref().map_or(0, PartFile::written) > before;
        conn.recover(job, f, progressed, started).await?;
    }
    finish(job, part, resumed_from).await
}

/// 요청 하나가 끝난 뒤 할 일.
pub(super) enum Step {
    /// 끝까지 받았다
    Done,
    /// 다음 조각을 요청한다
    More,
}

/// 마지막 checkpoint 뒤로 지난 시간과 바이트. 조각을 넘어 이어서 센다(조각마다 새로 세면 짧은 조각에서는 checkpoint가
/// 한 번도 오지 않는다).
pub(super) struct Pace {
    last: Instant,
    since: u64,
}

/// 미디어 주소와 재시도 장부. 전체 받기와 구간 받기(`progressive_range`)가 함께 쓴다.
pub(super) struct Conn {
    pub(super) url: Url,
    /// 진전 없이 연달아 실패한 요청 수
    attempts: u32,
    /// 재조회한 뒤 아직 2xx를 받지 못했는가. 요청하는 쪽이 정상 상태 코드를 보면 내린다
    pub(super) just_refreshed: bool,
    /// 빠른 재시도를 다 쓴 연결 계열 실패의 인내 장부(core.md 구현 중 변경 56)
    patience: Patience,
    pub(super) pace: Pace,
}

impl Conn {
    pub(super) fn new(url: Url) -> Self {
        Conn {
            url,
            attempts: 0,
            just_refreshed: false,
            patience: Patience::default(),
            pace: Pace {
                last: Instant::now(),
                since: 0,
            },
        }
    }

    /// 조각 하나를 끝까지 받았다: 빠른 재시도와 인내 시계를 처음부터 센다.
    pub(super) fn piece_done(&mut self) {
        self.attempts = 0;
        self.patience.reset();
    }

    /// 요청 하나의 실패를 처리한다. `Ok`면 다시 요청하고, `Err`면 끝낸다. `progressed`는 그 요청이 바이트를 받았는가다.
    pub(super) async fn recover(
        &mut self,
        job: &mut Job<'_>,
        f: Failure,
        progressed: bool,
        started: TokioInstant,
    ) -> Result<(), Error> {
        let e = match f {
            Failure::Fatal(e) => return Err(e),
            Failure::Expired => {
                if self.just_refreshed {
                    return Err(Error::AuthRequired { status: 403 });
                }
                let r = job.reresolve().await?;
                let Source::Progressive { reps } = r.source else {
                    return Err(Error::PlaybackChanged {
                        was: PlaybackKind::Progressive,
                        now: PlaybackKind::LiveRewindHls,
                    });
                };
                self.url = select_pd(&reps, &job.req.quality_id)?.url.clone();
                self.just_refreshed = true;
                self.attempts = 0;
                self.patience.reset();
                return Ok(());
            }
            Failure::Retry(e) => e,
        };
        if progressed {
            // 진전이 있었다: 빠른 재시도와 인내 시계를 모두 처음부터 센다.
            self.piece_done();
        }
        self.attempts += 1;
        let policy = job.chzzk.config().retry;
        if policy.allows_retry(self.attempts) {
            tracing::debug!(attempts = self.attempts, error = %e, "재시도");
            job.sleep(policy.delay(self.attempts - 1)).await
        } else {
            // 빠른 재시도를 다 썼다. 연결 계열만 인내 모드로 기다리고, 그 밖(5xx·429·Parse)은 여기서 끝낸다.
            job.wait_for_network(&mut self.patience, e, started.elapsed())
                .await?;
            // 오래 끊겼다 돌아왔으면 새 주소도 만료됐을 수 있다. 그 403은 인증 문제로 보지 않고 한 번 더 조회한다
            self.just_refreshed = false;
            Ok(())
        }
    }
}

/// 조각 요청 한 번.
async fn attempt(
    job: &mut Job<'_>,
    conn: &mut Conn,
    part: &mut Option<PartFile>,
    resumed_from: &mut u64,
) -> Result<Step, Failure> {
    let offset = part.as_ref().map_or(0, PartFile::written);
    let piece_end = offset.saturating_add(job.chzzk.config().media_piece.get());
    let rb = job
        .chzzk
        .media_get(&conn.url)
        .header(RANGE, format!("bytes={offset}-{}", piece_end - 1));
    let resp = match job.cancellable(rb.send()).await.map_err(Failure::Fatal)? {
        Ok(r) => r,
        Err(e) => return Err(classify_failure(None, Some(e))),
    };
    let status = resp.status();
    let known_total = part
        .as_ref()
        .and_then(|p| p.staged().progressive)
        .and_then(|s| s.total_len);
    // `until`: 이 응답을 다 받았을 때 `.part`의 크기
    let (total, until) = match status {
        StatusCode::PARTIAL_CONTENT => {
            let (start, total) = content_range(&resp).ok_or_else(|| {
                source_changed("206 응답에 Content-Range가 없거나 형식이 다릅니다".into())
            })?;
            if start != offset {
                return Err(source_changed(format!(
                    "요청 위치 {offset}, 응답 위치 {start}"
                )));
            }
            if let (Some(a), Some(b)) = (known_total, total)
                && a != b
            {
                return Err(source_changed(format!("전체 크기 {a} → {b}")));
            }
            let until = content_range_end(&resp)
                .filter(|end| *end > offset)
                .ok_or_else(|| source_changed("206 응답의 끝 위치가 잘못됐습니다".into()))?;
            let total = total.or(known_total);
            (total, Some(total.map_or(until, |t| until.min(t))))
        }
        StatusCode::OK => {
            let total = resp.content_length();
            if offset > 0 {
                tracing::info!(offset, "서버가 Range를 무시했다. 처음부터 받는다");
                *resumed_from = 0;
                job.report.p.resumed_from = 0;
                if let Some(p) = part.as_mut() {
                    p.restart(|s| s.progressive = Some(ProgressiveState { total_len: total }))
                        .await
                        .map_err(Failure::Fatal)?;
                }
            }
            (total, total)
        }
        StatusCode::RANGE_NOT_SATISFIABLE => {
            let total = content_range(&resp).and_then(|(_, t)| t).or(known_total);
            if offset > 0 && total == Some(offset) && known_total.is_none_or(|k| k == offset) {
                conn.just_refreshed = false;
                return Ok(Step::Done);
            }
            return Err(source_changed(format!(
                "416: 받은 크기 {offset}, 전체 {total:?}"
            )));
        }
        s if s.is_success() => {
            return Err(Failure::Fatal(Error::Parse {
                what: "media",
                detail: format!("예상하지 못한 상태 코드 {s}"),
            }));
        }
        s => return Err(classify_failure(Some(s.as_u16()), None)),
    };
    conn.just_refreshed = false;

    // 상태 코드를 확인한 뒤에만 `.part`를 만든다.
    let p = match part {
        Some(p) => {
            if total.is_some() && known_total.is_none() {
                p.stage(|s| s.progressive = Some(ProgressiveState { total_len: total }));
            }
            p
        }
        None => {
            let mut sc = Sidecar::new(
                job.req.content.clone(),
                job.req.quality_id.clone(),
                PlaybackKind::Progressive,
            );
            sc.progressive = Some(ProgressiveState { total_len: total });
            part.insert(PartFile::create(&job.req.output, sc).map_err(Failure::Fatal)?)
        }
    };
    job.report.update(|r| {
        r.bytes = p.written();
        r.total_bytes = total;
    });

    pull(job, resp, p, until, &mut conn.pace).await?;
    let done = status == StatusCode::OK
        || match total {
            Some(t) => p.written() >= t,
            // 전체 크기를 모르면 조각이 요청보다 짧게 온 것이 파일의 끝이다
            None => p.written() < piece_end,
        };
    Ok(if done { Step::Done } else { Step::More })
}

/// 응답 본문을 `.part`에 쓴다. `until`은 이 응답을 다 받았을 때 `.part`의 크기다.
pub(super) async fn pull(
    job: &mut Job<'_>,
    mut resp: reqwest::Response,
    p: &mut PartFile,
    until: Option<u64>,
    pace: &mut Pace,
) -> Result<(), Failure> {
    loop {
        let chunk = match job
            .cancellable(resp.chunk())
            .await
            .map_err(Failure::Fatal)?
        {
            Ok(Some(c)) => c,
            Ok(None) => break,
            Err(e) => return Err(classify_failure(None, Some(e))),
        };
        p.write(&chunk).map_err(Failure::Fatal)?;
        pace.since += chunk.len() as u64;
        let written = p.written();
        if let Some(t) = until
            && written > t
        {
            return Err(Failure::Fatal(Error::LengthMismatch {
                expected: t,
                actual: written,
            }));
        }
        // 바이트가 들어오기 시작하면 연결 대기가 끝난 것이다.
        job.resume_downloading();
        job.report.update(|r| r.bytes = written);
        if pace.since >= CHECKPOINT_BYTES || pace.last.elapsed() >= CHECKPOINT_EVERY {
            p.checkpoint(|_| {}).await.map_err(Failure::Fatal)?;
            pace.since = 0;
            pace.last = Instant::now();
        }
        // 속도 제한(rate-limit.md §3.4): 받은 뒤에 치르고 다음 `chunk()`를 늦춘다. 취소는 대기를 곧바로 끊는다.
        job.cancellable(job.req.throttle.consume(chunk.len() as u64))
            .await
            .map_err(Failure::Fatal)?;
    }
    let written = p.written();
    match until {
        // 조기 EOF: 재시도해서 Range로 이어 받는다. 쓴 바이트는 모두 Content-Range로 위치를 확인한
        // 것이라 틀린 바이트가 아니다. 그래서 재시도를 다 써도 `.part`를 지우는 `LengthMismatch`가
        // 아니라 이어받을 수 있는 `Parse`로 끝낸다(구현 중 변경 36). 초과 수신만 `LengthMismatch`다.
        Some(t) if written < t => Err(Failure::Retry(Error::Parse {
            what: "media",
            detail: format!("본문이 일찍 끝났습니다: {t}바이트 중 {written}바이트"),
        })),
        _ => Ok(()),
    }
}

pub(super) fn source_changed(detail: String) -> Failure {
    Failure::Fatal(Error::SourceChanged { detail })
}

/// `Content-Range: bytes {start}-{end}/{total}` 또는 `bytes */{total}`를 읽는다.
/// 돌려주는 값은 `(start, total)`이다. `*/total`이면 start는 0, total이 `*`이면 `None`.
pub(super) fn content_range(resp: &reqwest::Response) -> Option<(u64, Option<u64>)> {
    let v = resp.headers().get(CONTENT_RANGE)?.to_str().ok()?;
    parse_content_range(v)
}

/// `Content-Range: bytes {start}-{end}/…`의 끝 다음 위치(`end + 1`).
pub(super) fn content_range_end(resp: &reqwest::Response) -> Option<u64> {
    parse_content_range_end(resp.headers().get(CONTENT_RANGE)?.to_str().ok()?)
}

fn parse_content_range_end(v: &str) -> Option<u64> {
    let (range, _) = v.trim().strip_prefix("bytes")?.trim().split_once('/')?;
    range
        .split_once('-')?
        .1
        .trim()
        .parse::<u64>()
        .ok()?
        .checked_add(1)
}

fn parse_content_range(v: &str) -> Option<(u64, Option<u64>)> {
    let rest = v.trim().strip_prefix("bytes")?.trim_start();
    let (range, total) = rest.split_once('/')?;
    let total = match total.trim() {
        "*" => None,
        t => Some(t.parse().ok()?),
    };
    let start = match range.trim() {
        "*" => 0,
        r => r.split_once('-')?.0.trim().parse().ok()?,
    };
    Some((start, total))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn content_range_forms() {
        assert_eq!(
            parse_content_range("bytes 500-999/1000"),
            Some((500, Some(1000)))
        );
        assert_eq!(parse_content_range("bytes 0-9/*"), Some((0, None)));
        assert_eq!(parse_content_range("bytes */1000"), Some((0, Some(1000))));
        assert_eq!(parse_content_range("bytes x-9/10"), None);
        assert_eq!(parse_content_range("items 0-9/10"), None);
        assert_eq!(parse_content_range("bytes 0-9"), None);
    }
}
