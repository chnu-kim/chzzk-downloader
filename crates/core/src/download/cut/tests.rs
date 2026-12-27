//! 자르기 계획의 단위 시험. 샘플 단위 대조는 엔진 코드를 쓰지 않는 `tests/support/mp4.rs`가 한다.

use super::*;
use crate::mp4meta::tests::mp4;

const V0: &[u8] = include_bytes!("../../../../../testdata/vod/pd_range.mp4");
const V1: &[u8] = include_bytes!("../../../../../testdata/vod/pd_range_v1.mp4");

fn range(start_ms: u64, end_ms: Option<u64>) -> TimeRange {
    TimeRange { start_ms, end_ms }
}

/// 파일 앞의 `ftyp`·`moov`로 계획을 만든다.
fn plan_of(file: &[u8], r: TimeRange) -> Result<Cut, CutError> {
    let ftyp = be32(file) as usize;
    let moov_end = ftyp + be32(&file[ftyp..]) as usize;
    plan(
        file[..moov_end].to_vec(),
        0..ftyp,
        ftyp + 8..moov_end,
        file.len() as u64,
        r,
    )
}

fn cut_bytes(file: &[u8], r: TimeRange) -> Vec<u8> {
    let c = plan_of(file, r).unwrap();
    let mut out = c.head.clone();
    out.extend_from_slice(&file[c.data.start as usize..c.data.end as usize]);
    assert_eq!(out.len() as u64, c.total_len());
    out
}

/// 여러 구간의 샘플 바이트·시각표가 원본과 같다(stco·co64, ctts v0·v1, stsz·stz2, 늦게 시작하는 소리).
#[test]
fn cuts_match_source_samples() {
    for src in [V0, V1] {
        for (s, e, origin) in [
            (0, Some(12_000), 0.0),
            (0, Some(1_000), 0.0),
            (0, Some(1), 0.0),
            (1_999, Some(2_001), 0.0),
            (2_000, Some(4_000), 2.0),
            (3_456, Some(7_890), 2.0),
            (5_000, Some(5_001), 4.0),
            (10_100, Some(11_950), 10.0),
            (11_900, Some(99_000), 10.0),
            (6_000, None, 6.0),
            (0, None, 0.0),
        ] {
            let out = cut_bytes(src, range(s, e));
            let end = e.map_or(f64::INFINITY, |e| e as f64 / 1000.0);
            let got = mp4::assert_cut(src, &out, s as f64 / 1000.0, end);
            assert!((got - origin).abs() < 0.0015, "{s}~{e:?}: 0초가 {got}");
        }
    }
}

/// 중간 구간은 원본 데이터의 일부만 옮긴다.
#[test]
fn takes_only_needed_bytes() {
    let c = plan_of(V0, range(4_000, Some(6_000))).unwrap();
    let all = plan_of(V0, range(0, None)).unwrap();
    let (part, full) = (c.data.end - c.data.start, all.data.end - all.data.start);
    assert!(part * 4 < full, "{part} / {full}");
}

/// 영상 밖 구간은 `OutOfBounds`다.
#[test]
fn outside_video_is_out_of_bounds() {
    for r in [
        range(12_000, None),
        range(20_000, Some(30_000)),
        range(5_000, Some(5_000)),
    ] {
        assert!(matches!(plan_of(V0, r), Err(CutError::OutOfBounds(_))));
    }
}

/// `kind` 상자(파일 앞에서 `nth`번째)의 종류 자리.
fn find_box(file: &[u8], kind: &[u8; 4], nth: usize) -> usize {
    (0..file.len() - 4)
        .filter(|&i| &file[i..i + 4] == kind)
        .nth(nth)
        .unwrap()
}

fn edited(at: usize, bytes: &[u8]) -> Vec<u8> {
    let mut v = V0.to_vec();
    v[at..at + bytes.len()].copy_from_slice(bytes);
    v
}

fn assert_source_error(file: &[u8], want: &str) {
    match plan_of(file, range(0, None)) {
        Err(CutError::Source(d)) => assert!(d.contains(want), "{d} (원한 것 {want})"),
        o => panic!("{want}: {o:?}"),
    }
}

/// 모르는 구조와 안 맞는 표는 까닭을 적어 거부한다.
#[test]
fn rejects_unknown_structures() {
    let b = |k: &[u8; 4], nth| find_box(V0, k, nth);
    let cases: Vec<(Vec<u8>, &str)> = vec![
        // moov의 udta 자리를 다른 상자로 바꾼다
        (edited(b(b"udta", 0), b"mvex"), "조각"),
        (edited(b(b"udta", 0), b"pssh"), "암호화"),
        (edited(b(b"avc1", 1), b"encv"), "암호화"),
        (edited(b(b"sbgp", 0), b"saiz"), "암호화"),
        // hdlr 종류: 영상 둘, 자막 트랙, 영상 없음
        (edited(b(b"soun", 0), b"vide"), "여럿"),
        (edited(b(b"soun", 0), b"text"), "아닌 트랙"),
        (edited(b(b"url ", 0) + 4, &[0, 0, 0, 0]), "다른 파일"),
        // timescale 0
        (edited(b(b"mvhd", 0) + 16, &[0; 4]), "timescale"),
        (edited(b(b"mdhd", 0) + 16, &[0; 4]), "timescale"),
        // 편집 목록: 속도 2배, 빈 편집만
        (edited(b(b"elst", 0) + 20, &[0, 2, 0, 0]), "속도"),
        (edited(b(b"elst", 0) + 16, &[0xff; 4]), "편집 목록"),
        // 개수가 본문보다 많다
        (edited(b(b"stts", 0) + 8, &[0xff; 4]), "stts"),
        (edited(b(b"ctts", 0) + 8, &[0xff; 4]), "ctts"),
        (edited(b(b"stsz", 0) + 12, &[0, 0xff, 0, 0]), "크기 표"),
        (edited(b(b"stsz", 0) + 12, &[0xff; 4]), "너무 많다"),
        (edited(b(b"stco", 0) + 8, &[0xff; 4]), "stco"),
        // 합이 안 맞는다
        (edited(b(b"stts", 0) + 12, &[0, 0, 0, 1]), "stts"),
        (edited(b(b"stsz", 0) + 12, &[0, 0, 0, 119]), "맞지 않는다"),
        (edited(b(b"stsc", 0) + 12, &[0, 0, 0, 2]), "stsc"),
        (edited(b(b"stsc", 0) + 16, &[0; 4]), "stsc"),
        (edited(b(b"stsc", 0) + 20, &[0, 0, 0, 9]), "stsc"),
        (edited(b(b"stss", 0) + 12, &[0xff; 4]), "stss"),
        // 위치가 파일 밖, 색인 안
        (edited(b(b"stco", 0) + 12, &[0x7f; 4]), "파일 밖"),
        (edited(b(b"stco", 0) + 12, &[0; 4]), "파일 밖"),
        // 표가 없거나 둘이다
        (edited(b(b"stco", 0), b"xxxx"), "chunk 위치"),
        (edited(b(b"stsz", 0), b"xxxx"), "크기 표"),
        (edited(b(b"stsd", 0) + 8, &[0; 4]), "stsd"),
    ];
    for (file, want) in &cases {
        assert_source_error(file, want);
    }
    // 영상 트랙이 없다: 소리만 남긴다
    let only_audio = edited(b(b"trak", 0), b"free");
    assert_source_error(&only_audio, "영상 트랙");
}

/// 첫 샘플 앞에 키프레임이 없으면 첫 키프레임에서 시작하고, 하나도 없으면 거부한다.
#[test]
fn missing_keyframes() {
    let at = find_box(V0, b"stss", 0);
    // 항목 수 0
    assert_source_error(&edited(at + 8, &[0; 4]), "키프레임");
}

/// 색인의 어느 바이트가 깨져도 패닉하지 않는다. 받아들였으면 범위가 파일 안이다.
#[test]
fn corrupt_index_never_panics() {
    for src in [V0, V1] {
        let ftyp = be32(src) as usize;
        let moov_end = ftyp + be32(&src[ftyp..]) as usize;
        for at in ftyp + 8..moov_end {
            for v in [0x00, 0x7f, 0xff] {
                let mut f = src.to_vec();
                f[at] = v;
                if let Ok(c) = plan_of(&f, range(3_000, Some(5_000))) {
                    assert!(c.data.start >= moov_end as u64 && c.data.end <= f.len() as u64);
                }
            }
        }
        // 잘린 색인(상자 경계에서 잘리면 남은 것만으로 말이 될 수 있어 결과는 보지 않는다)
        for cut in (ftyp + 8..moov_end).step_by(7) {
            let r = plan(
                src[..cut].to_vec(),
                0..ftyp,
                ftyp + 8..cut,
                src.len() as u64,
                range(0, None),
            );
            if let Ok(c) = r {
                assert!(c.data.end <= src.len() as u64);
            }
        }
    }
}

/// 4비트·8비트 `stz2`도 읽는다.
#[test]
fn compact_sizes() {
    let c = |bits: u8, n: u32, data: &[u8]| {
        let mut b = vec![0, 0, 0, 0, 0, 0, 0, bits];
        b.extend_from_slice(&n.to_be_bytes());
        b.extend_from_slice(data);
        b
    };
    let read = |body: &[u8]| {
        let list = [Child {
            kind: *b"stz2",
            full: body,
            body,
        }];
        parse_sizes(&list).map(|(s, n)| (0..n).map(|i| s.get(i)).collect::<Vec<_>>())
    };
    assert_eq!(read(&c(4, 3, &[0x12, 0x30])).unwrap(), [1, 2, 3]);
    assert_eq!(read(&c(8, 2, &[7, 9])).unwrap(), [7, 9]);
    assert_eq!(read(&c(16, 1, &[1, 2])).unwrap(), [258]);
    assert!(read(&c(4, 3, &[0x12])).is_err());
    assert!(read(&c(5, 1, &[0; 9])).is_err());
}

/// 데이터가 4 GiB를 넘으면 `mdat` 크기와 위치가 64비트다.
#[test]
fn large_output_uses_64_bit_positions() {
    // 소리 첫 chunk를 5 GiB 뒤로 옮긴다(표만 보므로 데이터는 필요 없다)
    let mut f = V1.to_vec();
    let at = find_box(&f, b"co64", 1) + 12;
    f[at..at + 8].copy_from_slice(&(5u64 << 30).to_be_bytes());
    let ftyp = be32(&f) as usize;
    let moov_end = ftyp + be32(&f[ftyp..]) as usize;
    let c = plan(
        f[..moov_end].to_vec(),
        0..ftyp,
        ftyp + 8..moov_end,
        6 << 30,
        range(0, None),
    )
    .unwrap();
    let n = c.head.len();
    assert_eq!(&c.head[n - 16..n - 8], b"\0\0\0\x01mdat");
    assert_eq!(be64(&c.head[n - 8..]), c.data.end - c.data.start + 16);
    let tracks = mp4::read_tracks(&c.head);
    let base = n as u64;
    assert_eq!(tracks[0].samples[0].off, base);
    assert_eq!(tracks[1].samples[0].off, (5u64 << 30) - c.data.start + base);
    assert!(c.head.windows(4).any(|w| w == b"co64"));
}
