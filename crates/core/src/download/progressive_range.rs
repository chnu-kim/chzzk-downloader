//! 일반 영상(PD mp4)의 구간만 받는다(channel-library.md §8.1, core.md 구현 중 변경 91).
//!
//! 1. **색인**: 파일 앞부분을 Range로 읽어 `moov`를 찾고 끝까지 받는다(메모리, 상한 `MAX_INDEX`).
//! 2. **계획**: `cut::plan`이 옮길 원본 범위 `[S, E)`와 새 머리를 정한다.
//! 3. **데이터**: `.part`에 새 머리를 먼저 쓰고 `bytes=S-(E-1)`을 조각(`ClientConfig.media_piece`)으로 차례로 이어 쓴다.
//!    다 받으면 그대로 일반 mp4라 마무리에 변환이 없고, 메타데이터는 전체 받기와 같은 길(`tag_pd_part`)을 탄다.
//!
//! 이어받기는 색인을 다시 받아 원본 지문(크기·색인 길이·crc32)을 견준다. 다르면 `SourceChanged`다. 원본은 같은데 자르는
//! 계산이 달라졌으면(앱 판올림) 처음부터 다시 쓴다. 이미 다 받은 `.part`는 요청 없이 마무리한다.
//!
//! 응답 분기는 전체 받기(`progressive`)와 같되 200은 다르다. 서버가 Range를 무시한 것이라 원하는 위치를 받을 수 없다.
//! 색인 요청의 200은 `Unsupported(RangeSource)`이고, 데이터 요청의 200은 재시도한 뒤 `.part`를 남긴 채 끝난다(앞서
//! 206을 준 서버라 일시적일 수 있다). 본문은 읽지 않는다.

use std::ops::Range;

use reqwest::StatusCode;
use reqwest::header::RANGE;
use tokio::time::Instant as TokioInstant;

use super::cut::{self, Cut, CutError};
use super::defrag::{be32, be64};
use super::part::{PartFile, PdRange, ProgressiveState, SIDECAR_VERSION_RANGE, Sidecar};
use super::progressive::{Conn, Step, content_range, content_range_end, pull, source_changed};
use super::retry::{Failure, classify_failure};
use super::{DownloadOutcome, Job, finish};
use crate::error::{Error, Unsupported};
use crate::model::{PdRep, PlaybackKind, TimeRange};
use crate::mpd::select_pd;

/// 첫 요청의 크기. 짧은 영상은 색인이 여기에 다 들어온다.
const FIRST_READ: u64 = 1 << 20;
/// 파일 앞에서 `moov` 끝까지의 상한. 실측에서 50 MiB를 넘는 색인이 있어 두 배 넘게 잡는다. 최고 메모리는 core.md 91에 적었다.
const MAX_INDEX: u64 = 128 << 20;

fn unsupported(detail: impl Into<String>) -> Error {
    Error::Unsupported(Unsupported::RangeSource(detail.into()))
}

/// 구간 다운로드를 끝까지 한다.
pub(crate) async fn run(
    job: &mut Job<'_>,
    reps: Vec<PdRep>,
    range: TimeRange,
    part: &mut Option<PartFile>,
) -> Result<DownloadOutcome, Error> {
    let mut resumed_from = part.as_ref().map_or(0, PartFile::written);
    // 다 받고 마무리 앞이나 도중에 끝났다. `total_len`은 결과 파일의 크기라 요청 없이 마무리한다
    if let Some(p) = part.as_ref()
        && p.written() > 0
        && p.staged().progressive.and_then(|s| s.total_len) == Some(p.written())
    {
        return finish(job, part, resumed_from).await;
    }
    let mut conn = Conn::new(select_pd(&reps, &job.req.quality_id)?.url.clone());
    let (cut, state) = make_plan(job, &mut conn, range, part.is_some()).await?;
    let total = cut.total_len();
    if let Some(p) = part.as_mut() {
        let old = p.staged().pd_range;
        if old.is_some_and(|o| !o.same_source(&state)) {
            return Err(Error::SourceChanged {
                detail: "원본 색인이 받다 만 파일과 다릅니다".into(),
            });
        }
        if old != Some(state) || p.written() < state.head_len {
            tracing::info!("자르는 계획이 달라졌거나 머리를 다 쓰지 못해 처음부터 받는다");
            resumed_from = 0;
            job.report.p.resumed_from = 0;
            p.restart(|s| {
                s.pd_range = Some(state);
                s.progressive = Some(ProgressiveState {
                    total_len: Some(total),
                });
            })
            .await?;
            p.write(&cut.head)?;
        }
    }
    let mut pending = Some(cut.head);
    loop {
        let before = part.as_ref().map_or(0, PartFile::written);
        let started = TokioInstant::now();
        let f = match attempt(job, &mut conn, part, &state, total, &mut pending).await {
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

/// 색인을 받아 계획과 지문을 만든다.
async fn make_plan(
    job: &mut Job<'_>,
    conn: &mut Conn,
    range: TimeRange,
    resuming: bool,
) -> Result<(Cut, PdRange), Error> {
    let index = read_index(job, conn, resuming).await?;
    let (index_len, src_len) = (index.buf.len() as u64, index.src_len);
    let index_crc = crc32fast::hash(&index.buf);
    // 샘플 수백만 개를 훑으므로 blocking 스레드에서 한다
    let cut = tokio::task::spawn_blocking(move || {
        cut::plan(index.buf, index.ftyp, index.moov, index.src_len, range)
    })
    .await
    .map_err(|e| unsupported(format!("색인 계산 실패: {e}")))?
    .map_err(|e| match e {
        CutError::Source(d) => unsupported(d),
        CutError::OutOfBounds(detail) => Error::RangeOutOfBounds { detail },
    })?;
    let state = PdRange {
        start_ms: range.start_ms,
        end_ms: range.end_ms,
        src_len,
        index_len,
        index_crc,
        data_start: cut.data.start,
        data_end: cut.data.end,
        head_len: cut.head.len() as u64,
        head_crc: crc32fast::hash(&cut.head),
    };
    tracing::info!(
        index = index_len,
        head = state.head_len,
        data = state.data_end - state.data_start,
        source = src_len,
        "일반 영상 구간 계획"
    );
    Ok((cut, state))
}

/// 받은 색인.
#[derive(Debug)]
struct Index {
    /// 파일 앞에서 `moov` 끝까지
    buf: Vec<u8>,
    /// `ftyp` 상자 전체
    ftyp: Range<usize>,
    /// `moov` 본문
    moov: Range<usize>,
    src_len: u64,
}

/// 앞부분에서 `moov`를 찾은 결과.
#[derive(Debug, PartialEq, Eq)]
enum Located {
    /// 앞에서 이만큼은 있어야 한다
    Need(u64),
    /// 다 있다: `ftyp` 상자 전체와 `moov` 본문(끝이 색인의 끝이다)
    Found {
        ftyp: Range<usize>,
        moov: Range<usize>,
    },
}

/// 지금까지 받은 앞부분 `buf`에서 `moov`를 찾는다.
fn locate(buf: &[u8], src_len: u64) -> Result<Located, Error> {
    let need = |n: u64| {
        if n > src_len {
            Err(unsupported("색인이 파일보다 길다"))
        } else if n > MAX_INDEX {
            Err(unsupported("색인이 너무 크다"))
        } else {
            Ok(Located::Need(n))
        }
    };
    let mut pos = 0u64;
    let mut ftyp: Option<Range<usize>> = None;
    loop {
        let rest = buf.get(pos as usize..).unwrap_or(&[]);
        if rest.len() < 8 {
            return need(pos + 8);
        }
        let kind: [u8; 4] = [rest[4], rest[5], rest[6], rest[7]];
        match &kind {
            b"ftyp" | b"moov" | b"free" | b"skip" | b"wide" | b"uuid" => {}
            b"mdat" => return Err(unsupported("색인이 파일 앞에 없다")),
            _ => return Err(unsupported("앞부분에 모르는 상자가 있다")),
        }
        if ftyp.is_none() && &kind != b"ftyp" {
            return Err(unsupported("mp4가 아니다"));
        }
        let (hdr, size) = match be32(rest) {
            1 if rest.len() < 16 => return need(pos + 16),
            1 => (16, be64(&rest[8..])),
            n => (8, u64::from(n)),
        };
        if size < hdr {
            return Err(unsupported("상자 크기가 잘못됐다"));
        }
        let end = pos.saturating_add(size);
        if end > buf.len() as u64 {
            // 상한과 파일 크기를 여기서 본다. 그래서 아래의 `usize` 변환은 `buf` 안이다. 건너뛰는 상자면 다음 상자의
            // 헤더까지 한 번에 받는다
            return need(if &kind == b"moov" {
                end
            } else {
                end.saturating_add(16)
            });
        }
        match (&kind, &ftyp) {
            (b"ftyp", None) => ftyp = Some(pos as usize..end as usize),
            (b"moov", Some(f)) => {
                return Ok(Located::Found {
                    ftyp: f.clone(),
                    moov: (pos + hdr) as usize..end as usize,
                });
            }
            _ => {}
        }
        pos = end;
    }
}

/// 색인을 끝까지 받는다. 서버가 말한 크기로 미리 할당하지 않고 받은 만큼만 늘린다.
async fn read_index(job: &mut Job<'_>, conn: &mut Conn, resuming: bool) -> Result<Index, Error> {
    let mut buf = Vec::new();
    let mut src_len: Option<u64> = None;
    loop {
        let want = match src_len {
            None => FIRST_READ,
            Some(len) => match locate(&buf, len)? {
                Located::Need(n) => n,
                Located::Found { ftyp, moov } => {
                    buf.truncate(moov.end);
                    return Ok(Index {
                        buf,
                        ftyp,
                        moov,
                        src_len: len,
                    });
                }
            },
        };
        let before = buf.len();
        let want = want.min(before as u64 + job.chzzk.config().media_piece.get());
        let started = TokioInstant::now();
        if let Err(f) = index_attempt(job, conn, &mut buf, &mut src_len, want).await {
            // 이어받는 중이면 색인을 못 읽었다고 받은 바이트가 틀린 것은 아니다
            job.keep_partial |= resuming && matches!(&f, Failure::Fatal(Error::Unsupported(_)));
            conn.recover(job, f, buf.len() > before, started).await?;
        } else {
            conn.piece_done();
        }
    }
}

/// `buf` 뒤를 `want`까지 받는 요청 한 번. 파일이 `want`보다 짧으면 파일 끝까지다.
async fn index_attempt(
    job: &mut Job<'_>,
    conn: &mut Conn,
    buf: &mut Vec<u8>,
    src_len: &mut Option<u64>,
    want: u64,
) -> Result<(), Failure> {
    let offset = buf.len() as u64;
    let mut resp = request(job, conn, offset, want).await?;
    match resp.status() {
        StatusCode::PARTIAL_CONTENT => {}
        StatusCode::OK => {
            return Err(Failure::Fatal(unsupported("서버가 Range를 무시한다")));
        }
        StatusCode::RANGE_NOT_SATISFIABLE => {
            return Err(source_changed(format!("416: 색인 위치 {offset}")));
        }
        s => return Err(unexpected(s)),
    }
    let total = check_range(&resp, offset, *src_len)?
        .or(*src_len)
        .ok_or_else(|| Failure::Fatal(unsupported("서버가 전체 크기를 알려 주지 않는다")))?;
    *src_len = Some(total);
    conn.just_refreshed = false;
    let want = want.min(total);
    while (buf.len() as u64) < want {
        let chunk = match job
            .cancellable(resp.chunk())
            .await
            .map_err(Failure::Fatal)?
        {
            Ok(Some(c)) => c,
            Ok(None) => return Err(short_body(want, buf.len() as u64)),
            Err(e) => return Err(classify_failure(None, Some(e))),
        };
        job.resume_downloading();
        let room = (want - buf.len() as u64).min(chunk.len() as u64) as usize;
        buf.extend_from_slice(&chunk[..room]);
        job.cancellable(job.req.throttle.consume(chunk.len() as u64))
            .await
            .map_err(Failure::Fatal)?;
    }
    Ok(())
}

/// 데이터 조각 요청 한 번. `head`는 `.part`를 만들 때 한 번 쓴다.
async fn attempt(
    job: &mut Job<'_>,
    conn: &mut Conn,
    part: &mut Option<PartFile>,
    state: &PdRange,
    total: u64,
    head: &mut Option<Vec<u8>>,
) -> Result<Step, Failure> {
    let done = part
        .as_ref()
        .map_or(0, |p| p.written().saturating_sub(state.head_len));
    let offset = state.data_start + done;
    if offset >= state.data_end {
        return Ok(Step::Done);
    }
    let piece_end = offset
        .saturating_add(job.chzzk.config().media_piece.get())
        .min(state.data_end);
    let resp = request(job, conn, offset, piece_end).await?;
    match resp.status() {
        StatusCode::PARTIAL_CONTENT => {}
        StatusCode::OK => {
            return Err(Failure::Retry(Error::Parse {
                what: "media",
                detail: "서버가 Range를 무시했습니다".into(),
            }));
        }
        StatusCode::RANGE_NOT_SATISFIABLE => {
            return Err(source_changed(format!("416: 요청 위치 {offset}")));
        }
        s => return Err(unexpected(s)),
    }
    check_range(&resp, offset, Some(state.src_len))?;
    let end = content_range_end(&resp)
        .filter(|end| *end > offset)
        .ok_or_else(|| source_changed("206 응답의 끝 위치가 잘못됐습니다".into()))?;
    conn.just_refreshed = false;
    // 상태 코드와 위치를 확인한 뒤에만 `.part`를 만든다
    let p = match part {
        Some(p) => p,
        None => {
            let mut sc = Sidecar::new(
                job.req.content.clone(),
                job.req.quality_id.clone(),
                PlaybackKind::Progressive,
            );
            sc.v = SIDECAR_VERSION_RANGE;
            sc.progressive = Some(ProgressiveState {
                total_len: Some(total),
            });
            sc.pd_range = Some(*state);
            let p = part.insert(PartFile::create(&job.req.output, sc).map_err(Failure::Fatal)?);
            p.write(&head.take().unwrap_or_default())
                .map_err(Failure::Fatal)?;
            p
        }
    };
    job.report.update(|r| {
        r.bytes = p.written();
        r.total_bytes = Some(total);
    });
    // 요청보다 많이 보내면 `pull`이 길이 불일치로 끝낸다
    let until = state.head_len + (end.min(state.data_end) - state.data_start);
    pull(job, resp, p, Some(until), &mut conn.pace).await?;
    Ok(if p.written() >= total {
        Step::Done
    } else {
        Step::More
    })
}

/// `[from, to)`를 요청한다. 쿠키는 싣지 않는다(`media_get`).
async fn request(
    job: &mut Job<'_>,
    conn: &Conn,
    from: u64,
    to: u64,
) -> Result<reqwest::Response, Failure> {
    let rb = job
        .chzzk
        .media_get(&conn.url)
        .header(RANGE, format!("bytes={from}-{}", to - 1));
    match job.cancellable(rb.send()).await.map_err(Failure::Fatal)? {
        Ok(r) => Ok(r),
        Err(e) => Err(classify_failure(None, Some(e))),
    }
}

/// 206의 시작 위치와 원본 크기를 확인한다. 돌려주는 값은 응답이 말한 원본 크기다.
fn check_range(
    resp: &reqwest::Response,
    offset: u64,
    known: Option<u64>,
) -> Result<Option<u64>, Failure> {
    let (start, total) = content_range(resp).ok_or_else(|| {
        source_changed("206 응답에 Content-Range가 없거나 형식이 다릅니다".into())
    })?;
    if start != offset {
        return Err(source_changed(format!(
            "요청 위치 {offset}, 응답 위치 {start}"
        )));
    }
    if let (Some(a), Some(b)) = (known, total)
        && a != b
    {
        return Err(source_changed(format!("원본 크기 {a} → {b}")));
    }
    Ok(total)
}

fn unexpected(s: StatusCode) -> Failure {
    if s.is_success() {
        Failure::Fatal(Error::Parse {
            what: "media",
            detail: format!("예상하지 못한 상태 코드 {s}"),
        })
    } else {
        classify_failure(Some(s.as_u16()), None)
    }
}

/// 응답이 일찍 끝났다: 받은 곳부터 다시 요청한다.
fn short_body(want: u64, got: u64) -> Failure {
    Failure::Retry(Error::Parse {
        what: "media",
        detail: format!("색인 본문이 일찍 끝났습니다: {want}바이트 중 {got}바이트"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bx(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut v = (body.len() as u32 + 8).to_be_bytes().to_vec();
        v.extend_from_slice(kind);
        v.extend_from_slice(body);
        v
    }

    fn rejected(buf: &[u8], src_len: u64) -> bool {
        matches!(
            locate(buf, src_len),
            Err(Error::Unsupported(Unsupported::RangeSource(_)))
        )
    }

    /// 앞부분이 모자라면 더 달라고 하고, 상자를 건너 `moov`를 찾는다.
    #[test]
    fn locate_finds_moov_after_free() {
        let f = bx(b"ftyp", b"isom");
        let all = [f.clone(), bx(b"free", &[0; 5]), bx(b"moov", b"abc")].concat();
        let len = all.len() as u64 + 100;
        assert_eq!(locate(&[], len).unwrap(), Located::Need(8));
        assert_eq!(locate(&all[..9], len).unwrap(), Located::Need(28));
        assert_eq!(locate(&all[..12], len).unwrap(), Located::Need(20));
        assert_eq!(locate(&all[..24], len).unwrap(), Located::Need(41));
        assert_eq!(locate(&all[..33], len).unwrap(), Located::Need(36));
        assert_eq!(locate(&all[..25], len).unwrap(), Located::Need(33));
        assert_eq!(
            locate(&all, len).unwrap(),
            Located::Found {
                ftyp: 0..12,
                moov: 33..36
            }
        );
    }

    /// 색인이 파일의 끝이어도 되고, 본문이 빈 상자(크기 8)는 건너뛴다.
    #[test]
    fn locate_accepts_edges() {
        let all = [bx(b"ftyp", b"isom"), bx(b"free", b""), bx(b"moov", b"abc")].concat();
        let len = all.len() as u64;
        assert_eq!(locate(&all[..28], len).unwrap(), Located::Need(len));
        assert!(rejected(&all[..28], len - 1));
        assert_eq!(
            locate(&all, len).unwrap(),
            Located::Found {
                ftyp: 0..12,
                moov: 28..31
            }
        );
    }

    /// 64비트 크기 상자도 읽는다.
    #[test]
    fn locate_reads_large_size() {
        let mut v = bx(b"ftyp", b"isom");
        v.extend_from_slice(&[0, 0, 0, 1]);
        v.extend_from_slice(b"moov");
        assert_eq!(locate(&v, 1000).unwrap(), Located::Need(28));
        v.extend_from_slice(&18u64.to_be_bytes());
        assert_eq!(locate(&v, 1000).unwrap(), Located::Need(30));
        v.extend_from_slice(b"ab");
        assert_eq!(
            locate(&v, 1000).unwrap(),
            Located::Found {
                ftyp: 0..12,
                moov: 28..30
            }
        );
    }

    /// 모르는 배치와 거짓 크기는 받기 전에 거부한다.
    #[test]
    fn locate_rejects_unknown_layouts() {
        let f = bx(b"ftyp", b"isom");
        let with = |b: Vec<u8>| [f.clone(), b].concat();
        let huge = |n: u32| [&f[..], &n.to_be_bytes(), b"moov"].concat();
        // 색인이 뒤에 있다. 까닭을 모르는 상자와 가려 적는다
        let e = locate(&with(bx(b"mdat", b"x")), 1000).unwrap_err();
        assert!(format!("{e:?}").contains("색인이 파일 앞에 없다"), "{e:?}");
        assert!(rejected(&with(bx(b"moof", b"x")), 1000));
        assert!(rejected(&bx(b"moov", b"x"), 1000));
        assert!(rejected(b"<html><body>", 1000));
        // 크기가 거짓이다: 파일보다 크다, 상한을 넘는다, 헤더보다 작다(끝까지인 0도)
        assert!(rejected(&huge(5000), 1000));
        assert!(rejected(&huge(MAX_INDEX as u32), u64::MAX));
        assert!(rejected(&huge(7), 1000));
        assert!(rejected(&huge(0), 1000));
        let mut big = [&f[..], &[0, 0, 0, 1], b"free"].concat();
        big.extend_from_slice(&u64::MAX.to_be_bytes());
        assert!(rejected(&big, u64::MAX));
        // 상한과 같으면 받는다
        let edge = MAX_INDEX as u32 - 12;
        assert_eq!(
            locate(&huge(edge), u64::MAX).unwrap(),
            Located::Need(MAX_INDEX)
        );
    }
}
