//! 일반 mp4(PD)의 구간 자르기 계획(channel-library.md §8.1, core.md 구현 중 변경 91). 입출력이 없는 순수 계산이다.
//!
//! 앞쪽 색인(`moov`)의 샘플 표를 읽어 요청 구간에 필요한 샘플을 고르고, 그 샘플을 담은 원본의 이어진 바이트
//! `[start, end)` 하나와, 그 앞에 붙일 새 머리(`ftyp` + 새 `moov` + `mdat` 헤더)를 만든다. 다시 인코딩하지 않는다.
//!
//! 규칙:
//! - **시작**은 요청 시각 이전의 가장 가까운 영상 키프레임으로 당긴다. 그 키프레임이 보이는 시각이 결과의 0초다.
//! - **끝**은 요청 시각이다. 그 시각에 보이거나 들리는 샘플까지 담고, 보이는 길이는 편집 목록이 요청 시각에서 끊는다.
//!   원본보다 뒤면 원본 끝까지다(빠른 다시보기의 `select_range`와 같다).
//! - 소리는 0초에 걸친 샘플부터 담고 앞부분은 편집 목록(`media_time`)이 넘긴다. 늦게 시작하면 빈 편집으로 미룬다.
//! - 시각은 원본 편집 목록을 반영한 표시 시각이다(원본 플레이어의 0초 = 원본 표시 시각 0).
//!
//! 표는 통째로 펴지 않고 원본 바이트에서 하나씩 읽는다. 고른 샘플만 새 표에 쌓으므로 메모리는 원본 색인과 새 색인
//! 크기에 비례한다. 개수는 모두 본문 길이나 상한(`MAX_SAMPLES`)과 대조한 뒤에 쓴다.
//!
//! 모르는 구조는 고치려 하지 않고 거부한다(`CutError::Source`): 조각 mp4(`mvex`), 암호화, 영상이 하나가 아니거나 소리가
//! 둘 이상, 그 밖의 트랙, 다른 파일을 가리키는 `dref`, 항목이 여럿인 편집 목록, 서로 안 맞는 표, 파일 밖 위치.

use std::ops::Range;

use super::defrag::{
    Child, Fail, InitTrack, NON_SYNC, Tables, Timing, bad, be32, be64, children, find, need,
    parse_trak, put_box, timescale_of, write_moov,
};
use crate::model::TimeRange;

/// 트랙 하나의 샘플 수 상한. 색인 크기 상한 안에서는 나올 수 없는 수이고, 고정 크기 표가 거짓 개수로 오래 돌지 않게 막는다.
const MAX_SAMPLES: u32 = 1 << 26;
const NS: i128 = 1_000_000_000;
/// 장면을 고르는 자리(길이의 몇 분의 1). 방송은 대기 화면으로 시작하는 일이 많아 맨 앞을 피한다 **[잠정]**
const STILL_AT: u64 = 10;
/// 장면 하나의 바이트 상한. 1080p60 키프레임은 1 MB 안팎이다
const MAX_STILL: u32 = 32 << 20;

/// 자르지 못한 까닭.
#[derive(Debug)]
pub(crate) enum CutError {
    /// 자를 수 없는 파일 구조
    Source(String),
    /// 구간이 영상 밖이다
    OutOfBounds(String),
}

impl From<Fail> for CutError {
    fn from(f: Fail) -> Self {
        CutError::Source(match f {
            Fail::Bad(s) => s,
            Fail::Io(e) => e.to_string(),
        })
    }
}

/// 자르기 계획.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Cut {
    /// 결과 파일의 앞부분(`ftyp` + 새 `moov` + `mdat` 헤더)
    pub(crate) head: Vec<u8>,
    /// 원본에서 그대로 옮길 바이트 범위
    pub(crate) data: Range<u64>,
}

impl Cut {
    /// 결과 파일의 크기.
    pub(super) fn total_len(&self) -> u64 {
        self.head.len() as u64 + (self.data.end - self.data.start)
    }
}

/// 개수(4바이트) 뒤에 `stride`바이트 항목이 이어지는 표의 항목들. 개수가 본문보다 크면 거부한다.
fn entries<'a>(c: Child<'a>, stride: usize) -> Result<&'a [u8], Fail> {
    let kind = c.kind.escape_ascii();
    let n = c
        .body
        .get(4..8)
        .map(be32)
        .ok_or_else(|| bad(format!("{kind}가 짧다")))?;
    (n as usize)
        .checked_mul(stride)
        .and_then(|len| c.body[8..].get(..len))
        .ok_or_else(|| bad(format!("{kind} 항목 수가 본문보다 많다")))
}

/// 샘플 크기 표.
enum Sizes<'a> {
    Fixed(u32),
    /// `stsz` 표
    Wide(&'a [u8]),
    /// `stz2` 표와 항목 비트 수(4·8·16)
    Compact(&'a [u8], u8),
}

impl Sizes<'_> {
    fn get(&self, i: u32) -> u32 {
        let i = i as usize;
        match self {
            Sizes::Fixed(s) => *s,
            Sizes::Wide(b) => be32(&b[i * 4..]),
            Sizes::Compact(b, 16) => u32::from(u16::from_be_bytes([b[i * 2], b[i * 2 + 1]])),
            Sizes::Compact(b, 8) => u32::from(b[i]),
            Sizes::Compact(b, _) if i.is_multiple_of(2) => u32::from(b[i / 2] >> 4),
            Sizes::Compact(b, _) => u32::from(b[i / 2] & 0xf),
        }
    }
}

fn parse_sizes<'a>(stbl: &[Child<'a>]) -> Result<(Sizes<'a>, u32), Fail> {
    let short = || bad("샘플 크기 표가 본문보다 많다");
    let c = match (find(stbl, b"stsz"), find(stbl, b"stz2")) {
        (Some(c), None) | (None, Some(c)) => c,
        _ => return Err(bad("샘플 크기 표가 하나가 아니다")),
    };
    let field = c.body.get(4..8).map(be32).ok_or_else(short)?;
    let n = c.body.get(8..12).map(be32).ok_or_else(short)?;
    let rest = &c.body[12..];
    if n > MAX_SAMPLES {
        return Err(bad("샘플이 너무 많다"));
    }
    let count = n as usize;
    let (sizes, len) = if &c.kind == b"stsz" {
        match field {
            0 => (Sizes::Wide(rest), count * 4),
            s => (Sizes::Fixed(s), 0),
        }
    } else {
        match field & 0xff {
            bits @ (4 | 8 | 16) => (
                Sizes::Compact(rest, bits as u8),
                (count * bits as usize).div_ceil(8),
            ),
            _ => return Err(bad("stz2 항목 크기를 모른다")),
        }
    };
    if rest.len() < len {
        return Err(short());
    }
    Ok((sizes, n))
}

/// 원본 트랙 하나. 표는 색인 바이트를 가리킨다.
struct Track<'a> {
    it: InitTrack,
    movie_ts: u32,
    stts: &'a [u8],
    ctts: Option<&'a [u8]>,
    stsc: &'a [u8],
    stss: Option<&'a [u8]>,
    sizes: Sizes<'a>,
    count: u32,
    chunks: &'a [u8],
    /// `co64`(8바이트)인가
    wide: bool,
    /// 빈 편집의 길이(movie timescale)
    delay: u64,
    /// 첫 표시 위치(트랙 timescale)
    media_time: i64,
    /// 표시 길이(movie timescale). 0이면 끝까지다
    seg: u64,
}

/// 원본 샘플 하나.
struct Sample {
    index: u32,
    chunk: u32,
    off: u64,
    size: u32,
    dur: u32,
    cts: i64,
    sync: bool,
    sdi: u32,
    /// 표시 시각(ns)
    pres: i128,
    /// 표시가 끝나는 시각(ns)
    pres_end: i128,
}

/// 편집 목록 → (빈 편집 길이, media_time, 표시 길이).
fn parse_edits(trak: &[u8]) -> Result<(u64, i64, u64), Fail> {
    let cs = children(trak)?;
    let Some(edts) = find(&cs, b"edts") else {
        return Ok((0, 0, 0));
    };
    let cs = children(edts.body)?;
    let Some(elst) = find(&cs, b"elst") else {
        return Ok((0, 0, 0));
    };
    let v1 = elst.body.first() == Some(&1);
    let stride = if v1 { 20 } else { 12 };
    let mut list = Vec::new();
    for e in entries(elst, stride)?.chunks_exact(stride).take(3) {
        let (dur, media, rate) = if v1 {
            (be64(e), be64(&e[8..]) as i64, be32(&e[16..]))
        } else {
            (
                u64::from(be32(e)),
                i64::from(be32(&e[4..]) as i32),
                be32(&e[8..]),
            )
        };
        if rate != 0x1_0000 {
            return Err(bad("편집 목록의 속도가 1이 아니다"));
        }
        list.push((dur, media));
    }
    match list[..] {
        [] => Ok((0, 0, 0)),
        [(seg, media)] if media >= 0 => Ok((0, media, seg)),
        [(delay, -1), (seg, media)] if media >= 0 => Ok((delay, media, seg)),
        _ => Err(bad("편집 목록의 모양을 모른다")),
    }
}

/// (개수, 값) 표의 개수 합이 `count`와 같은지 본다.
fn check_runs(kind: &str, runs: &[u8], count: u32) -> Result<(), Fail> {
    let sum: u64 = runs
        .as_chunks::<8>()
        .0
        .iter()
        .map(|e| u64::from(be32(e)))
        .sum();
    if sum == u64::from(count) {
        Ok(())
    } else {
        Err(bad(format!("{kind} 샘플 수가 맞지 않는다")))
    }
}

/// `stsd`의 항목이 암호화되지 않았고 `dref`가 이 파일 안을 가리키는지 본다. 돌려주는 값은 항목 수다.
fn check_entries(trak: &[u8], stbl: &[Child<'_>]) -> Result<u32, Fail> {
    let stsd = need(stbl, b"stsd", "stbl")?.body;
    let n = stsd.get(4..8).map(be32).ok_or_else(|| bad("stsd가 짧다"))?;
    let list = children(&stsd[8..])?;
    if n == 0 || list.len() != n as usize {
        return Err(bad("stsd 항목 수가 맞지 않는다"));
    }
    for e in &list {
        if matches!(&e.kind, b"encv" | b"enca") || e.body.windows(4).any(|w| w == b"sinf") {
            return Err(bad("암호화된 영상이다"));
        }
    }
    if [b"senc", b"saiz", b"saio"]
        .iter()
        .any(|k| find(stbl, k).is_some())
    {
        return Err(bad("암호화된 영상이다"));
    }
    let tc = children(trak)?;
    let mdia = children(need(&tc, b"mdia", "trak")?.body)?;
    let minf = children(need(&mdia, b"minf", "mdia")?.body)?;
    let dinf = children(need(&minf, b"dinf", "minf")?.body)?;
    let dref = need(&dinf, b"dref", "dinf")?.body;
    let refs = children(dref.get(8..).ok_or_else(|| bad("dref가 짧다"))?)?;
    // flags의 1은 데이터가 이 파일 안에 있다는 뜻이다
    if refs.is_empty()
        || refs
            .iter()
            .any(|r| r.body.get(3).is_none_or(|f| f & 1 == 0))
    {
        return Err(bad("데이터가 다른 파일에 있다"));
    }
    Ok(n)
}

fn parse_track(trak: &[u8], movie_ts: u32) -> Result<Track<'_>, Fail> {
    let (it, stbl) = parse_trak(trak)?;
    let descriptions = check_entries(trak, &stbl)?;
    let (delay, media_time, seg) = parse_edits(trak)?;
    let (sizes, count) = parse_sizes(&stbl)?;
    let stts = entries(need(&stbl, b"stts", "stbl")?, 8)?;
    check_runs("stts", stts, count)?;
    let ctts = find(&stbl, b"ctts").map(|c| entries(c, 8)).transpose()?;
    if let Some(c) = ctts {
        check_runs("ctts", c, count)?;
    }
    let stss = find(&stbl, b"stss").map(|c| entries(c, 4)).transpose()?;
    if let Some(s) = stss {
        let mut prev = 0;
        for n in s.as_chunks::<4>().0.iter().map(|e| be32(e)) {
            if n <= prev || n > count {
                return Err(bad("stss 순서나 범위가 맞지 않는다"));
            }
            prev = n;
        }
    }
    let (chunks, wide) = match (find(&stbl, b"stco"), find(&stbl, b"co64")) {
        (Some(c), None) => (entries(c, 4)?, false),
        (None, Some(c)) => (entries(c, 8)?, true),
        _ => return Err(bad("chunk 위치 표가 하나가 아니다")),
    };
    let chunk_count = (chunks.len() / if wide { 8 } else { 4 }) as u32;
    let stsc = entries(need(&stbl, b"stsc", "stbl")?, 12)?;
    let mut total = 0u64;
    let mut it2 = stsc.as_chunks::<12>().0.iter().peekable();
    let mut expect_first = true;
    while let Some(e) = it2.next() {
        let (first, per, sdi) = (be32(e), be32(&e[4..]), be32(&e[8..]));
        let next = it2
            .peek()
            .map_or(chunk_count.saturating_add(1), |n| be32(*n));
        if (expect_first && first != 1)
            || first >= next
            || next > chunk_count.saturating_add(1)
            || per == 0
            || sdi == 0
            || sdi > descriptions
        {
            return Err(bad("stsc가 맞지 않는다"));
        }
        expect_first = false;
        total = total.saturating_add(u64::from(next - first) * u64::from(per));
    }
    if total != u64::from(count) {
        return Err(bad("stsc 샘플 수가 맞지 않는다"));
    }
    Ok(Track {
        it,
        movie_ts,
        stts,
        ctts,
        stsc,
        stss,
        sizes,
        count,
        chunks,
        wide,
        delay,
        media_time,
        seg,
    })
}

/// (개수, 값) 표를 샘플마다 하나씩 읽는다. 개수 합은 `check_runs`가 이미 확인했다.
struct Runs<'a> {
    list: std::slice::Iter<'a, [u8; 8]>,
    left: u32,
    value: u32,
}

impl<'a> Runs<'a> {
    fn new(b: &'a [u8]) -> Self {
        Runs {
            list: b.as_chunks::<8>().0.iter(),
            left: 0,
            value: 0,
        }
    }

    fn next(&mut self) -> u32 {
        while self.left == 0 {
            let Some(e) = self.list.next() else {
                return self.value;
            };
            (self.left, self.value) = (be32(e), be32(&e[4..]));
        }
        self.left -= 1;
        self.value
    }
}

impl Track<'_> {
    /// 트랙 시각(편집 목록 반영 전)의 표시 시각(ns).
    fn pres_ns(&self, t: i128) -> i128 {
        let (mts, ts) = (i128::from(self.movie_ts), i128::from(self.it.timescale));
        let num = i128::from(self.delay) * ts + (t - i128::from(self.media_time)) * mts;
        (num * NS).div_euclid(mts * ts)
    }

    /// 편집 목록이 이 트랙을 끝내는 시각(ns).
    fn edit_end(&self) -> i128 {
        if self.seg == 0 {
            return i128::MAX;
        }
        (i128::from(self.delay) + i128::from(self.seg)) * NS / i128::from(self.movie_ts)
    }

    fn chunk_off(&self, i: u32) -> u64 {
        let i = i as usize;
        if self.wide {
            be64(&self.chunks[i * 8..])
        } else {
            u64::from(be32(&self.chunks[i * 4..]))
        }
    }

    /// 모든 샘플을 앞에서부터 본다.
    fn walk(&self, mut f: impl FnMut(&Sample) -> Result<(), Fail>) -> Result<(), Fail> {
        let mut stts = Runs::new(self.stts);
        let mut ctts = self.ctts.map(Runs::new);
        let mut stss = self
            .stss
            .map(|s| s.as_chunks::<4>().0.iter().map(|e| be32(e)).peekable());
        let mut stsc = self.stsc.as_chunks::<12>().0.iter().peekable();
        let (mut per, mut sdi) = (0, 0);
        let (mut index, mut chunk, mut dts) = (0u32, 0u32, 0u64);
        while index < self.count {
            if let Some(e) = stsc.next_if(|e| be32(*e) == chunk + 1) {
                (per, sdi) = (be32(&e[4..]), be32(&e[8..]));
            }
            let mut off = self.chunk_off(chunk);
            for _ in 0..per {
                let dur = stts.next();
                // version 0도 부호 있는 값으로 읽는다. 음수를 version 0에 적는 도구가 있고, 2^31을 넘는 양수는 쓰이지 않는다
                let cts = ctts.as_mut().map_or(0, |c| i64::from(c.next() as i32));
                let size = self.sizes.get(index);
                let sync = stss
                    .as_mut()
                    .is_none_or(|s| s.next_if_eq(&(index + 1)).is_some());
                let pts = i128::from(dts) + i128::from(cts);
                f(&Sample {
                    index,
                    chunk,
                    off,
                    size,
                    dur,
                    cts,
                    sync,
                    sdi,
                    pres: self.pres_ns(pts),
                    pres_end: self.pres_ns(pts + i128::from(dur)),
                })?;
                off = off
                    .checked_add(u64::from(size))
                    .ok_or_else(|| bad("샘플 위치가 넘친다"))?;
                dts += u64::from(dur);
                index += 1;
            }
            chunk += 1;
        }
        Ok(())
    }
}

/// 고른 샘플 `[first, last]`로 새 표를 만든다. 위치는 아직 원본 기준이다. 바이트 범위(`span`)를 넓힌다.
fn build_tables(
    t: &Track<'_>,
    first: u32,
    last: u32,
    file: &Range<u64>,
    span: &mut Range<u64>,
) -> Result<Tables, Fail> {
    let mut tab = Tables::default();
    // 만드는 중인 chunk: (원본 chunk, 위치, 샘플 수, 설명 번호)
    let mut open: Option<(u32, u64, u32, u32)> = None;
    t.walk(|s| {
        if s.index < first || s.index > last {
            return Ok(());
        }
        let end = s
            .off
            .checked_add(u64::from(s.size))
            .filter(|e| s.off >= file.start && *e <= file.end)
            .ok_or_else(|| bad("샘플 위치가 파일 밖이다"))?;
        span.start = span.start.min(s.off);
        span.end = span.end.max(end);
        tab.push_sample(s.dur, s.size, if s.sync { 0 } else { NON_SYNC }, s.cts)?;
        match &mut open {
            Some((c, _, n, _)) if *c == s.chunk => *n += 1,
            _ => {
                if let Some((_, off, n, sdi)) = open.replace((s.chunk, s.off, 1, s.sdi)) {
                    tab.push_chunk(off, n, sdi);
                }
            }
        }
        Ok(())
    })?;
    if let Some((_, off, n, sdi)) = open {
        tab.push_chunk(off, n, sdi);
    }
    Ok(tab)
}

/// 반올림해 `ns`를 `ts` 틱으로 바꾼다(`ns >= 0`).
fn ticks(ns: i128, ts: u32) -> u64 {
    let v = (ns.max(0) * i128::from(ts) + NS / 2) / NS;
    u64::try_from(v).unwrap_or(u64::MAX)
}

/// 고른 트랙 하나.
struct Picked {
    first: u32,
    last: u32,
    /// 첫 샘플의 표시 시각과 ctts
    first_pres: i128,
    first_cts: i64,
    /// 고른 샘플이 끝나는 가장 늦은 표시 시각
    end: i128,
}

/// 영상 샘플을 고른다: 시작 이전의 가장 가까운 키프레임부터 `limit`보다 먼저 보이는 마지막 샘플까지.
fn pick_video(t: &Track<'_>, start: i128, limit: i128) -> Result<Picked, CutError> {
    let mut key: Option<(u32, i128, i64)> = None;
    let mut last = 0;
    let mut end = i128::MIN;
    t.walk(|s| {
        end = end.max(s.pres_end);
        if s.sync && (key.is_none() || s.pres <= start) {
            key = Some((s.index, s.pres, s.cts));
        }
        if s.pres < limit {
            last = s.index;
        }
        Ok(())
    })?;
    let (first, first_pres, first_cts) =
        key.ok_or_else(|| CutError::Source("키프레임이 없다".into()))?;
    let end = end.min(t.edit_end());
    if start >= end || first_pres >= limit || first > last {
        return Err(CutError::OutOfBounds(
            "구간이 영상 길이를 벗어났습니다".into(),
        ));
    }
    let mut shown = i128::MIN;
    t.walk(|s| {
        if (first..=last).contains(&s.index) {
            shown = shown.max(s.pres_end);
        }
        Ok(())
    })?;
    Ok(Picked {
        first,
        last,
        first_pres,
        first_cts,
        end: shown,
    })
}

/// 소리 샘플을 고른다: `origin`에 걸친 샘플부터 `limit`보다 먼저 들리는 마지막 샘플까지. 없으면 `None`.
fn pick_audio(t: &Track<'_>, origin: i128, limit: i128) -> Result<Option<Picked>, Fail> {
    let limit = limit.min(t.edit_end());
    let mut p: Option<Picked> = None;
    t.walk(|s| {
        if s.pres_end <= origin || s.pres >= limit {
            return Ok(());
        }
        let p = p.get_or_insert(Picked {
            first: s.index,
            last: s.index,
            first_pres: s.pres,
            first_cts: s.cts,
            end: s.pres_end,
        });
        p.last = s.index;
        p.end = p.end.max(s.pres_end);
        Ok(())
    })?;
    Ok(p)
}

/// 색인으로 자르기 계획을 만든다.
///
/// `index`는 파일 앞부분 전체(`moov` 상자의 끝까지)이고 `ftyp`·`moov`는 그 안의 상자 범위, `moov_hdr`는 `moov` 헤더 길이다.
/// 원본 표를 다 읽으면 새 색인을 만들기 전에 `index`를 놓아 최고 메모리를 줄인다.
pub(super) fn plan(
    index: Vec<u8>,
    ftyp: Range<usize>,
    moov_body: Range<usize>,
    src_len: u64,
    range: TimeRange,
) -> Result<Cut, CutError> {
    let file = index.len() as u64..src_len;
    let start = i128::from(range.start_ms) * 1_000_000;
    let limit = range
        .end_ms
        .map_or(i128::MAX, |e| i128::from(e) * 1_000_000);
    if start >= limit {
        return Err(CutError::OutOfBounds(
            "시작이 끝보다 늦거나 같습니다".into(),
        ));
    }
    let body = &index[moov_body];
    let cs = children(body)?;
    if find(&cs, b"mvex").is_some() {
        return Err(CutError::Source("조각 mp4다".into()));
    }
    if find(&cs, b"pssh").is_some() {
        return Err(CutError::Source("암호화된 영상이다".into()));
    }
    let mvhd = need(&cs, b"mvhd", "moov")?;
    let movie_ts = timescale_of(mvhd.body)?;
    if movie_ts == 0 {
        return Err(CutError::Source("mvhd timescale이 0이다".into()));
    }
    let (mut video, mut audio) = (None, None);
    for trak in cs.iter().filter(|c| &c.kind == b"trak") {
        let t = parse_track(trak.body, movie_ts)?;
        // hdlr 상자: 헤더 8 + version·flags 4 + pre_defined 4 뒤가 종류다
        let slot = match t.it.hdlr.get(16..20) {
            Some(b"vide") => &mut video,
            Some(b"soun") => &mut audio,
            _ => return Err(CutError::Source("영상·소리가 아닌 트랙이 있다".into())),
        };
        if slot.replace(t).is_some() {
            return Err(CutError::Source("같은 종류의 트랙이 여럿이다".into()));
        }
    }
    let video = video.ok_or_else(|| CutError::Source("영상 트랙이 없다".into()))?;
    let vp = pick_video(&video, start, limit)?;
    // 결과의 0초. 원본이 0초 앞을 숨기면(편집 목록) 결과도 숨긴다
    let origin = vp.first_pres.max(0);
    let ap = match &audio {
        Some(a) => pick_audio(a, origin, limit)?,
        None => None,
    };

    let mut span = Range {
        start: u64::MAX,
        end: 0,
    };
    let mut out: Vec<(InitTrack, Tables, Timing)> = Vec::new();
    let mut movie_dur = 0u64;
    for (t, p) in [(Some(video), Some(vp)), (audio, ap)] {
        let (Some(t), Some(p)) = (t, p) else { continue };
        let tab = build_tables(&t, p.first, p.last, &file, &mut span)?;
        let shift = (-tab.min_cts).max(0);
        let shown_from = p.first_pres.max(origin);
        let shown_to = p.end.min(limit).min(t.edit_end());
        let skip = ticks(origin - p.first_pres, t.it.timescale);
        let media_time = u64::try_from(p.first_cts + shift)
            .ok()
            .and_then(|m| m.checked_add(skip))
            .ok_or_else(|| CutError::Source("시작 위치를 정할 수 없다".into()))?;
        let tm = Timing {
            delay: ticks(shown_from - origin, movie_ts),
            seg: ticks(shown_to - shown_from, movie_ts).max(1),
            media_time,
            shift,
        };
        movie_dur = movie_dur.max(tm.delay.saturating_add(tm.seg));
        out.push((t.it, tab, tm));
    }
    if span.start >= span.end {
        return Err(CutError::Source("고른 구간에 데이터가 없다".into()));
    }
    let mvhd = mvhd.full.to_vec();
    let ftyp = index[ftyp].to_vec();
    drop(cs);
    drop(index);
    assemble(ftyp, &mvhd, movie_dur, out, span)
}

/// 새 머리를 쓴다. `out`의 chunk 위치는 원본 기준이고, 결과에서는 `span`이 `mdat` 본문으로 이어진다.
fn assemble(
    ftyp: Vec<u8>,
    mvhd: &[u8],
    movie_dur: u64,
    mut out: Vec<(InitTrack, Tables, Timing)>,
    span: Range<u64>,
) -> Result<Cut, CutError> {
    let data_len = span.end - span.start;
    let mdat_hdr: u64 = if data_len + 8 > u64::from(u32::MAX) {
        16
    } else {
        8
    };
    // 새 색인의 길이가 위치 값의 폭(stco·co64)에 달려 있어, 길이가 그대로일 때까지 다시 쓴다(많아야 세 번)
    let mut base = span.start;
    let mut moov_len = 0u64;
    let moov = loop {
        let head_len = ftyp.len() as u64 + moov_len + mdat_hdr;
        for (_, t, _) in &mut out {
            for c in &mut t.chunks {
                *c = *c - base + head_len;
            }
        }
        base = head_len;
        let list: Vec<_> = out.iter().map(|(i, t, tm)| (i, t, *tm)).collect();
        let moov = write_moov(mvhd, movie_dur, &list, None)?;
        if moov.len() as u64 == moov_len {
            break moov;
        }
        moov_len = moov.len() as u64;
    };
    let mut head = ftyp;
    head.extend_from_slice(&moov);
    drop(moov);
    if mdat_hdr == 16 {
        head.extend_from_slice(&1u32.to_be_bytes());
        head.extend_from_slice(b"mdat");
        head.extend_from_slice(&(data_len + 16).to_be_bytes());
    } else {
        put_box(&mut head, b"mdat", |_| Ok(()))?;
        let at = head.len() - 8;
        head[at..at + 4].copy_from_slice(&((data_len + 8) as u32).to_be_bytes());
    }
    Ok(Cut { head, data: span })
}

/// 장면 하나(첫 영상 트랙의 키프레임 하나)만 담는 계획. 소리와 다른 트랙은 보지 않는다.
///
/// `ftyp`은 상자 전체, `moov`는 본문이다. `moov`가 파일 어디에 있어도 된다. 장면은 길이의 `1/STILL_AT` 지점 이전의 가장
/// 가까운 키프레임이다.
pub(crate) fn plan_still(ftyp: Vec<u8>, moov: &[u8], src_len: u64) -> Result<Cut, CutError> {
    let cs = children(moov)?;
    if find(&cs, b"mvex").is_some() {
        return Err(CutError::Source("조각 mp4다".into()));
    }
    let mvhd = need(&cs, b"mvhd", "moov")?;
    let movie_ts = timescale_of(mvhd.body)?;
    if movie_ts == 0 {
        return Err(CutError::Source("mvhd timescale이 0이다".into()));
    }
    let mut video = None;
    for trak in cs.iter().filter(|c| &c.kind == b"trak") {
        // hdlr 상자: 헤더 8 + version·flags 4 + pre_defined 4 뒤가 종류다
        if parse_trak(trak.body)?.0.hdlr.get(16..20) == Some(b"vide") {
            video = Some(parse_track(trak.body, movie_ts)?);
            break;
        }
    }
    let t = video.ok_or_else(|| CutError::Source("영상 트랙이 없다".into()))?;
    let total: u64 = t
        .stts
        .as_chunks::<8>()
        .0
        .iter()
        .map(|e| u64::from(be32(e)).saturating_mul(u64::from(be32(&e[4..]))))
        .fold(0, u64::saturating_add);
    let (mut dts, mut key) = (0u64, None);
    t.walk(|s| {
        if s.sync && s.size > 0 && (key.is_none() || dts <= total / STILL_AT) {
            key = Some((s.index, s.size, s.cts));
        }
        dts = dts.saturating_add(u64::from(s.dur));
        Ok(())
    })?;
    let (index, size, cts) = key.ok_or_else(|| CutError::Source("키프레임이 없다".into()))?;
    if size > MAX_STILL {
        return Err(CutError::Source("키프레임이 너무 크다".into()));
    }
    let mut span = Range {
        start: u64::MAX,
        end: 0,
    };
    let tab = build_tables(&t, index, index, &(0..src_len), &mut span)?;
    let shift = (-tab.min_cts).max(0);
    let media_time = u64::try_from(cts + shift)
        .map_err(|_| CutError::Source("시작 위치를 정할 수 없다".into()))?;
    // 한 장면의 길이는 보는 쪽에 뜻이 없다. 0이 아니기만 하면 된다
    let tm = Timing {
        delay: 0,
        seg: (tab.dts.saturating_mul(u64::from(movie_ts)) / u64::from(t.it.timescale.max(1)))
            .max(1),
        media_time,
        shift,
    };
    let seg = tm.seg;
    assemble(ftyp, mvhd.full, seg, vec![(t.it, tab, tm)], span)
}

#[cfg(test)]
#[path = "cut/tests.rs"]
mod tests;
