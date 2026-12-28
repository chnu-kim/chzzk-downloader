//! MP4 상위 상자 검사. 실서버 스모크(`tests/live.rs`)와 `examples/dl.rs`가 `#[path]`로 함께 쓴다.
//!
//! 받은 파일(또는 받다 멈춘 `.part`)이 상자 단위로 올바르게 이어지는지만 본다. 디코드는 하지 않는다.

/// 상자 목록과 마지막 상자가 잘렸는지.
#[derive(Debug)]
pub struct BoxWalk {
    /// 상위 상자 (종류, 크기)
    pub boxes: Vec<(String, u64)>,
    /// 마지막 상자가 파일 끝을 넘는다(받다 멈춘 파일)
    pub truncated: bool,
}

impl BoxWalk {
    /// 상자 종류만.
    pub fn types(&self) -> Vec<&str> {
        self.boxes.iter().map(|(t, _)| t.as_str()).collect()
    }
}

/// 상위 상자를 처음부터 끝까지 따라간다.
///
/// - 크기 1은 64비트 largesize, 0은 "파일 끝까지"다.
/// - 종류는 출력 가능한 ASCII 4글자여야 한다.
/// - 마지막 상자가 파일 끝을 넘으면 `truncated`이고, 그 앞은 모두 정확히 맞아야 한다.
pub fn walk_boxes(b: &[u8]) -> Result<BoxWalk, String> {
    let mut boxes = Vec::new();
    let mut off: u64 = 0;
    let len = b.len() as u64;
    while off < len {
        let rest = &b[off as usize..];
        if rest.len() < 8 {
            return Ok(BoxWalk {
                boxes,
                truncated: true,
            });
        }
        let size32 = u32::from_be_bytes(rest[..4].try_into().unwrap()) as u64;
        let ty = &rest[4..8];
        if !ty.iter().all(|c| c.is_ascii_graphic() || *c == b' ') {
            return Err(format!("offset {off}: 상자 종류가 ASCII가 아님 {ty:02x?}"));
        }
        let ty = String::from_utf8_lossy(ty).into_owned();
        let (size, header) = match size32 {
            0 => (len - off, 8),
            1 => {
                if rest.len() < 16 {
                    boxes.push((ty, 0));
                    return Ok(BoxWalk {
                        boxes,
                        truncated: true,
                    });
                }
                (u64::from_be_bytes(rest[8..16].try_into().unwrap()), 16)
            }
            n => (n, 8),
        };
        if size < header {
            return Err(format!("offset {off}: {ty} 크기 {size}가 헤더보다 작음"));
        }
        boxes.push((ty, size));
        // largesize가 u64 끝 가까이면 덧셈이 넘친다. 넘치면 파일 끝을 넘는 것과 같다.
        if off.checked_add(size).is_none_or(|end| end > len) {
            return Ok(BoxWalk {
                boxes,
                truncated: true,
            });
        }
        off += size;
    }
    Ok(BoxWalk {
        boxes,
        truncated: false,
    })
}

/// 조각난 mp4를 init(`ftyp`+`moov`)과 조각(`moof`+`mdat`)으로 나눈다. 끝의 `mfra` 등은 버린다.
#[allow(dead_code)]
pub fn split_fragments(b: &[u8]) -> (Vec<u8>, Vec<Vec<u8>>) {
    let w = walk_boxes(b).unwrap();
    let mut off = 0usize;
    let mut init = Vec::new();
    let mut segs: Vec<Vec<u8>> = Vec::new();
    for (ty, size) in &w.boxes {
        let bx = &b[off..off + *size as usize];
        match ty.as_str() {
            "ftyp" | "moov" => init.extend_from_slice(bx),
            "moof" => segs.push(bx.to_vec()),
            "mdat" => segs.last_mut().unwrap().extend_from_slice(bx),
            _ => {}
        }
        off += *size as usize;
    }
    (init, segs)
}

/// 최상위 상자가 일반 mp4 모양인지 본다: `moof` 없음, 끝은 `moov` 하나, `mdat` 있음.
#[allow(dead_code)]
pub fn assert_flat_mp4(b: &[u8]) {
    let w = walk_boxes(b).unwrap();
    assert!(!w.truncated);
    let types = w.types();
    assert!(!types.contains(&"moof"), "{types:?}");
    assert_eq!(types.last(), Some(&"moov"), "{types:?}");
    assert_eq!(
        types.iter().filter(|t| **t == "moov").count(),
        1,
        "{types:?}"
    );
    assert!(types.contains(&"mdat"), "{types:?}");
    assert_eq!(types[0], "ftyp");
}

/// 최상위 `mdat`의 본문(헤더 제외)을 순서대로 모은다.
#[allow(dead_code)]
pub fn mdat_payloads(b: &[u8]) -> Vec<Vec<u8>> {
    let w = walk_boxes(b).unwrap();
    let mut off = 0usize;
    let mut out = Vec::new();
    for (ty, size) in &w.boxes {
        let size = *size as usize;
        if ty == "mdat" {
            let header = if u32::from_be_bytes(b[off..off + 4].try_into().unwrap()) == 1 {
                16
            } else {
                8
            };
            out.push(b[off + header..off + size].to_vec());
        }
        off += size;
    }
    out
}

// ---- 자식 상자와 메타데이터(`ilst`) 검사(mp4 메타데이터, mp4-metadata.md §13.2) ----

/// 상자 종류 4바이트를 latin1로 읽는다. 메타데이터 원자의 `©`(0xA9)가 `'©'`로 나온다.
#[allow(dead_code)]
fn kind_latin1(b: &[u8]) -> String {
    b.iter().map(|&c| char::from(c)).collect()
}

/// `body`를 상자 목록으로 나눈다: (종류, 본문 범위). 크기 1(largesize)을 따라가고, 크기가 맞지 않으면 `Err`다.
/// 종류는 latin1이라 `walk_boxes`처럼 ASCII만 받지 않는다.
#[allow(dead_code)]
pub fn child_boxes(body: &[u8]) -> Result<Vec<(String, std::ops::Range<usize>)>, String> {
    let mut out = Vec::new();
    let mut i = 0usize;
    while i < body.len() {
        let rest = &body[i..];
        if rest.len() < 8 {
            return Err(format!("{i}: 자식 상자 헤더가 잘렸다"));
        }
        let size32 = u32::from_be_bytes(rest[..4].try_into().unwrap()) as usize;
        let kind = kind_latin1(&rest[4..8]);
        let (size, hdr) = match size32 {
            0 => (rest.len(), 8),
            1 => {
                if rest.len() < 16 {
                    return Err(format!("{i}: largesize 헤더가 잘렸다"));
                }
                (
                    usize::try_from(u64::from_be_bytes(rest[8..16].try_into().unwrap()))
                        .map_err(|_| "largesize가 너무 크다".to_string())?,
                    16,
                )
            }
            n => (n, 8),
        };
        if size < hdr || size > rest.len() {
            return Err(format!("{i}: {kind} 크기 {size}가 맞지 않다"));
        }
        out.push((kind, i + hdr..i + size));
        i += size;
    }
    Ok(out)
}

/// 최상위 상자의 (종류, 파일 안 본문 범위). `walk_boxes`와 같은 규칙이다.
#[allow(dead_code)]
pub fn top_boxes(b: &[u8]) -> Vec<(String, std::ops::Range<usize>)> {
    let w = walk_boxes(b).unwrap();
    let mut off = 0usize;
    let mut out = Vec::new();
    for (ty, size) in &w.boxes {
        let size = *size as usize;
        let header = if u32::from_be_bytes(b[off..off + 4].try_into().unwrap()) == 1 {
            16
        } else {
            8
        };
        out.push((ty.clone(), off + header..off + size));
        off += size;
    }
    out
}

/// 상자 경로(`["moov", "udta", "meta", "ilst"]`)를 따라 마지막 상자의 본문을 돌려준다. 같은 종류가 여럿이면 첫 것이다.
/// 첫 이름은 최상위 상자이고(여럿이면 **마지막** `moov`처럼 쓰려면 `last_top`을 쓴다), `meta`는 full box라 본문 앞
/// 4바이트(version·flags)를 건너뛴다.
#[allow(dead_code)]
pub fn find_path<'a>(b: &'a [u8], path: &[&str]) -> Option<&'a [u8]> {
    let (first, rest) = path.split_first()?;
    let (_, r) = top_boxes(b).into_iter().find(|(k, _)| k == first)?;
    descend(&b[r], rest, first == &"meta")
}

/// `find_path`인데 첫 이름의 **마지막** 최상위 상자에서 시작한다(끝에 붙은 새 `moov`).
#[allow(dead_code)]
pub fn find_path_last<'a>(b: &'a [u8], path: &[&str]) -> Option<&'a [u8]> {
    let (first, rest) = path.split_first()?;
    let (_, r) = top_boxes(b).into_iter().rfind(|(k, _)| k == first)?;
    descend(&b[r], rest, false)
}

#[allow(dead_code)]
fn descend<'a>(body: &'a [u8], path: &[&str], is_meta: bool) -> Option<&'a [u8]> {
    let body = if is_meta { body.get(4..)? } else { body };
    let Some((next, rest)) = path.split_first() else {
        return Some(body);
    };
    let (_, r) = child_boxes(body)
        .ok()?
        .into_iter()
        .find(|(k, _)| k == next)?;
    descend(&body[r], rest, next == &"meta")
}

/// `ilst` 본문의 원자 목록: (원자 종류, `data` type, `data` 본문). locale은 0이어야 하고 아니면 `Err`다.
#[allow(dead_code)]
pub fn ilst_items(ilst: &[u8]) -> Result<Vec<(String, u32, Vec<u8>)>, String> {
    let mut out = Vec::new();
    for (kind, r) in child_boxes(ilst)? {
        let atom = &ilst[r];
        let data_boxes = child_boxes(atom)?;
        if data_boxes.len() != 1 || data_boxes[0].0 != "data" {
            return Err(format!("{kind}: data 상자가 하나가 아니다"));
        }
        let d = &atom[data_boxes[0].1.clone()];
        if d.len() < 8 {
            return Err(format!("{kind}: data 본문이 짧다"));
        }
        let ty = u32::from_be_bytes(d[..4].try_into().unwrap());
        let locale = u32::from_be_bytes(d[4..8].try_into().unwrap());
        if locale != 0 {
            return Err(format!("{kind}: locale {locale}"));
        }
        out.push((kind, ty, d[8..].to_vec()));
    }
    Ok(out)
}

/// 일반 mp4의 모든 샘플 바이트를 파일에 놓인 차례로 잇는다. 상자를 어떻게 묶었는지와 무관하다.
#[allow(dead_code)]
pub fn sample_bytes(b: &[u8]) -> Vec<u8> {
    let mut at: Vec<(usize, usize)> = read_tracks(b)
        .iter()
        .flat_map(|t| t.samples.iter().map(|s| (s.off as usize, s.size as usize)))
        .collect();
    at.sort_unstable();
    at.into_iter()
        .flat_map(|(o, n)| b[o..o + n].to_vec())
        .collect()
}

/// 최상위 `moov`의 수.
#[allow(dead_code)]
pub fn top_moov_count(b: &[u8]) -> usize {
    top_boxes(b).iter().filter(|(k, _)| k == "moov").count()
}

/// `moov` 본문 안 모든 `trak`의 청크 위치(`stco`/`co64` 항목, 파일 안 절대 위치)를 trak 순서대로 모은다.
#[allow(dead_code)]
pub fn chunk_offsets(moov_body: &[u8]) -> Result<Vec<u64>, String> {
    let mut out = Vec::new();
    for (kind, r) in child_boxes(moov_body)? {
        if kind != "trak" {
            continue;
        }
        let stbl =
            descend(&moov_body[r], &["mdia", "minf", "stbl"], false).ok_or("trak에 stbl이 없다")?;
        for (k, t) in child_boxes(stbl)? {
            let w = match k.as_str() {
                "stco" => 4,
                "co64" => 8,
                _ => continue,
            };
            let b = &stbl[t];
            let n = u32::from_be_bytes(b[4..8].try_into().unwrap()) as usize;
            if b.len() != 8 + n * w {
                return Err(format!("{k} 길이가 맞지 않다"));
            }
            for e in b[8..].chunks_exact(w) {
                out.push(if w == 4 {
                    u64::from(u32::from_be_bytes(e.try_into().unwrap()))
                } else {
                    u64::from_be_bytes(e.try_into().unwrap())
                });
            }
        }
    }
    Ok(out)
}

// ---- 구간을 자른 mp4 검사(CL-3b). 엔진 코드(`download::cut`)를 쓰지 않는 독립 해석기다 ----

/// 샘플 하나(파일 안 절대 위치, 트랙 timescale 시각).
#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Sample {
    pub off: u64,
    pub size: u32,
    pub dts: u64,
    pub dur: u32,
    pub cts: i64,
    pub sync: bool,
    pub sdi: u32,
}

/// 샘플 표를 편 트랙.
#[allow(dead_code)]
#[derive(Debug)]
pub struct Track {
    pub handler: String,
    pub timescale: u32,
    pub movie_timescale: u32,
    pub mdhd_duration: u64,
    pub tkhd_duration: u64,
    /// `elst` (길이, media_time)
    pub edits: Vec<(u64, i64)>,
    pub samples: Vec<Sample>,
}

#[allow(dead_code)]
impl Track {
    /// 샘플이 화면·소리로 나오는 시각(초). 편집 목록을 따른다.
    pub fn pres(&self, i: usize) -> f64 {
        let (delay, media) = match self.edits.as_slice() {
            [] => (0, 0),
            [(_, m)] => (0, *m),
            [(d, -1), (_, m)] => (*d, *m),
            e => panic!("모르는 편집 목록 {e:?}"),
        };
        let s = &self.samples[i];
        delay as f64 / f64::from(self.movie_timescale)
            + (s.dts as f64 + s.cts as f64 - media as f64) / f64::from(self.timescale)
    }

    /// 샘플이 끝나는 표시 시각(초).
    pub fn pres_end(&self, i: usize) -> f64 {
        self.pres(i) + f64::from(self.samples[i].dur) / f64::from(self.timescale)
    }

    /// 편집 목록이 끝나는 시각(초).
    pub fn edit_end(&self) -> f64 {
        self.edits.iter().map(|e| e.0 as f64).sum::<f64>() / f64::from(self.movie_timescale)
    }
}

/// 일반 mp4(`mvex` 없는 `moov` 하나)의 트랙을 모두 편다.
#[allow(dead_code)]
pub fn read_tracks(file: &[u8]) -> Vec<Track> {
    let u32_at = |b: &[u8], i: usize| u32::from_be_bytes(b[i..i + 4].try_into().unwrap());
    let u64_at = |b: &[u8], i: usize| u64::from_be_bytes(b[i..i + 8].try_into().unwrap());
    let moov = find_path(file, &["moov"]).expect("moov");
    let kid = |b: &[u8], k: &str| -> Option<Vec<u8>> {
        child_boxes(b)
            .unwrap()
            .into_iter()
            .find(|(n, _)| n == k)
            .map(|(_, r)| b[r].to_vec())
    };
    let mvhd = kid(moov, "mvhd").unwrap();
    let movie_timescale = u32_at(&mvhd, if mvhd[0] == 1 { 20 } else { 12 });
    let mut out = Vec::new();
    for (k, r) in child_boxes(moov).unwrap() {
        if k != "trak" {
            continue;
        }
        let trak = &moov[r];
        let mdia = kid(trak, "mdia").unwrap();
        let mdhd = kid(&mdia, "mdhd").unwrap();
        let tkhd = kid(trak, "tkhd").unwrap();
        let (timescale, mdhd_duration) = if mdhd[0] == 1 {
            (u32_at(&mdhd, 20), u64_at(&mdhd, 24))
        } else {
            (u32_at(&mdhd, 12), u64::from(u32_at(&mdhd, 16)))
        };
        let tkhd_duration = if tkhd[0] == 1 {
            u64_at(&tkhd, 28)
        } else {
            u64::from(u32_at(&tkhd, 20))
        };
        let edits = kid(trak, "edts")
            .and_then(|e| kid(&e, "elst"))
            .map(|e| {
                (0..u32_at(&e, 4) as usize)
                    .map(|i| {
                        if e[0] == 1 {
                            let at = 8 + i * 20;
                            (u64_at(&e, at), u64_at(&e, at + 8) as i64)
                        } else {
                            let at = 8 + i * 12;
                            let media = u32_at(&e, at + 4) as i32;
                            (u64::from(u32_at(&e, at)), i64::from(media))
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();
        let stbl = kid(&kid(&mdia, "minf").unwrap(), "stbl").unwrap();
        let pairs = |k: &str| -> Option<Vec<u32>> {
            kid(&stbl, k).map(|b| {
                (0..u32_at(&b, 4) as usize)
                    .flat_map(|i| {
                        let (n, v) = (u32_at(&b, 8 + i * 8), u32_at(&b, 12 + i * 8));
                        std::iter::repeat_n(v, n as usize)
                    })
                    .collect()
            })
        };
        let sizes: Vec<u32> = if let Some(b) = kid(&stbl, "stsz") {
            let n = u32_at(&b, 8) as usize;
            match u32_at(&b, 4) {
                0 => (0..n).map(|i| u32_at(&b, 12 + i * 4)).collect(),
                s => vec![s; n],
            }
        } else {
            let b = kid(&stbl, "stz2").expect("stsz·stz2");
            assert_eq!(b[7], 16, "검사기는 16비트 stz2만 읽는다");
            b[12..]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|x| u32::from(u16::from_be_bytes([x[0], x[1]])))
                .collect()
        };
        let chunks: Vec<u64> = if let Some(b) = kid(&stbl, "co64") {
            b[8..]
                .as_chunks::<8>()
                .0
                .iter()
                .map(|x| u64_at(x, 0))
                .collect()
        } else {
            let b = kid(&stbl, "stco").expect("stco·co64");
            b[8..]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|x| u64::from(u32_at(x, 0)))
                .collect()
        };
        let stsc: Vec<(u32, u32, u32)> = kid(&stbl, "stsc").unwrap()[8..]
            .as_chunks::<12>()
            .0
            .iter()
            .map(|x| (u32_at(x, 0), u32_at(x, 4), u32_at(x, 8)))
            .collect();
        let durs = pairs("stts").unwrap();
        let cts = pairs("ctts");
        let sync: Option<Vec<u32>> = kid(&stbl, "stss").map(|b| {
            b[8..]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|x| u32_at(x, 0))
                .collect()
        });
        assert_eq!(durs.len(), sizes.len(), "stts 샘플 수");
        if let Some(c) = &cts {
            assert_eq!(c.len(), sizes.len(), "ctts 샘플 수");
        }
        let mut samples = Vec::new();
        let mut dts = 0u64;
        for (ci, base) in chunks.iter().enumerate() {
            let (_, per, sdi) = *stsc
                .iter()
                .rfind(|(f, _, _)| *f as usize <= ci + 1)
                .expect("stsc");
            let mut off = *base;
            for _ in 0..per {
                let i = samples.len();
                samples.push(Sample {
                    off,
                    size: sizes[i],
                    dts,
                    dur: durs[i],
                    cts: cts.as_ref().map_or(0, |c| i64::from(c[i] as i32)),
                    sync: sync.as_ref().is_none_or(|s| s.contains(&(i as u32 + 1))),
                    sdi,
                });
                off += u64::from(sizes[i]);
                dts += u64::from(durs[i]);
            }
        }
        assert_eq!(samples.len(), sizes.len(), "stsc 샘플 수");
        let hdlr = kid(&mdia, "hdlr").unwrap();
        out.push(Track {
            handler: kind_latin1(&hdlr[8..12]),
            timescale,
            movie_timescale,
            mdhd_duration,
            tkhd_duration,
            edits,
            samples,
        });
    }
    out
}

/// `out`이 `src`의 `[start, end)`초를 자른 것인지 원본 표와 대조한다. 돌려주는 값은 잘린 파일의 0초에 해당하는 원본 시각이다.
///
/// - 트랙마다 샘플은 원본의 이어진 한 토막이고, 바이트·길이·표시 차례·동기 여부·설명 번호가 같다.
/// - 원본 시각과 결과 시각의 차이는 모든 트랙에서 같다(1 movie 틱 안). 소리와 영상이 어긋나지 않는다.
/// - 보이는 길이는 요청한 끝을 넘지 않는다(끝까지면 `end`는 무한대).
/// - 영상은 `start` 이전의 가장 가까운 동기 샘플에서 시작한다. 구간에 드는 영상·소리 샘플이 빠지지 않는다.
#[allow(dead_code)]
pub fn assert_cut(src: &[u8], out: &[u8], start: f64, end: f64) -> f64 {
    let types: Vec<String> = top_boxes(out).into_iter().map(|(k, _)| k).collect();
    assert_eq!(types, ["ftyp", "moov", "mdat"]);
    let mdat = top_boxes(out).pop().unwrap().1;
    let (a, b) = (read_tracks(src), read_tracks(out));
    let bytes = |f: &[u8], s: &Sample| f[s.off as usize..][..s.size as usize].to_vec();
    let mut spans = Vec::new();
    for t in &b {
        let o = a
            .iter()
            .find(|x| x.handler == t.handler)
            .expect("원본에 있는 트랙");
        assert_eq!(o.timescale, t.timescale);
        let n = t.samples.len();
        assert!(n > 0);
        // 잡음 바이트라 첫 샘플이 같은 자리는 사실상 하나다
        let s = (0..=o.samples.len() - n)
            .find(|&s| {
                (0..n.min(4)).all(|i| bytes(src, &o.samples[s + i]) == bytes(out, &t.samples[i]))
            })
            .expect("원본의 이어진 토막");
        let shift = t.samples[0].cts - o.samples[s].cts;
        for (i, x) in t.samples.iter().enumerate() {
            let y = &o.samples[s + i];
            assert_eq!(bytes(src, y), bytes(out, x), "{} 샘플 {i}", t.handler);
            assert_eq!(
                (x.size, x.dur, x.sync, x.sdi, x.dts, x.cts - shift),
                (
                    y.size,
                    y.dur,
                    y.sync,
                    y.sdi,
                    y.dts - o.samples[s].dts,
                    y.cts
                ),
                "{} 샘플 {i}",
                t.handler
            );
            assert!(x.off as usize >= mdat.start && x.off as usize + x.size as usize <= mdat.end);
        }
        let last = t.samples.last().unwrap();
        assert_eq!(t.mdhd_duration, last.dts + u64::from(last.dur));
        assert_eq!(
            t.tkhd_duration,
            t.edits.iter().map(|e| e.0).sum::<u64>(),
            "표시 길이"
        );
        spans.push((o, t, s, n));
    }
    let tick = 1.01 / f64::from(b[0].movie_timescale);
    let video = spans.iter().find(|x| x.0.handler == "vide").expect("영상");
    let origin = video.0.pres(video.2) - video.1.pres(0);
    for (o, t, s, n) in &spans {
        for i in 0..*n {
            let d = o.pres(s + i) - t.pres(i) - origin;
            assert!(d.abs() <= tick, "{} 샘플 {i}: {d}초 어긋남", t.handler);
        }
    }
    let (o, t, s, _) = video;
    assert!(t.samples[0].sync, "동기 샘플에서 시작한다");
    let key = (0..o.samples.len())
        .rfind(|&i| o.samples[i].sync && o.pres(i) <= start + 1e-9)
        .unwrap_or(0);
    assert_eq!(*s, key, "start 이전의 가장 가까운 동기 샘플");
    for (o, _, s, n) in &spans {
        for i in 0..o.samples.len() {
            let wanted = if o.handler == "vide" {
                i >= key && o.pres(i) < end - 1e-9
            } else {
                o.pres_end(i) > origin.max(0.0) + 1e-6 && o.pres(i) < end - 1e-6
            };
            assert!(
                !wanted || (*s..s + n).contains(&i),
                "{} 원본 샘플 {i}이 빠졌다",
                o.handler
            );
        }
    }
    for (_, t, ..) in &spans {
        assert!(
            t.edit_end() <= end - origin + tick,
            "{}: 표시 끝이 요청한 끝보다 늦다",
            t.handler
        );
    }
    origin
}
