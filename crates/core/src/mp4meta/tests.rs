//! `mp4meta` 단위 테스트. 합성 fixture(`testdata/vod/pd_*.mp4`, `testdata/synthetic/thumb.*`)와 손으로 만든 상자만 쓴다.
//! 상자 검사는 통합 테스트와 같은 검사기(`tests/support/mp4.rs`)를 쓴다.

use std::collections::BTreeMap;
use std::io::{Cursor, Read, Seek, SeekFrom, Write};

use super::*;
use crate::download::defrag::SliceSrc;

#[path = "../../tests/support/mp4.rs"]
#[allow(dead_code)]
pub(crate) mod mp4;

const PD: &[u8] = include_bytes!("../../../../testdata/vod/pd_faststart.mp4");
const PD_UDTA: &[u8] = include_bytes!("../../../../testdata/vod/pd_udta.mp4");
const PD_CO64: &[u8] = include_bytes!("../../../../testdata/vod/pd_co64.mp4");
const JPG: &[u8] = include_bytes!("../../../../testdata/synthetic/thumb.jpg");
const PNG: &[u8] = include_bytes!("../../../../testdata/synthetic/thumb.png");
const WEBP: &[u8] = include_bytes!("../../../../testdata/synthetic/thumb.webp");

/// ffmpeg(`-c copy -fflags +bitexact -f mp4 -metadata title=T artist=A date=2026-01-02 comment=https://x`)가 만든
/// 표지 없는 `udta`. 우리 배치가 참조 구현과 바이트까지 같은지 본다(core.md 80).
const FFMPEG_UDTA: &str = "000000b275647461000000aa6d657461000000000000002168646c7200000000000000006d6469726170706c0000000000000000000000007d696c737400000019a96e616d000000116461746100000001000000005400000019a9415254000000116461746100000001000000004100000022a96461790000001a646174610000000100000000323032362d30312d303200000021a9636d740000001964617461000000010000000068747470733a2f2f78";

fn unhex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

fn tags() -> Tags {
    Tags {
        name: Some("T".into()),
        artist: Some("A".into()),
        day: Some("2026-01-02".into()),
        comment: Some("https://x".into()),
    }
}

fn cover() -> Cover {
    Cover::sniff(JPG.to_vec()).unwrap()
}

/// 표지 `Debug`는 형식과 크기만 보인다(이미지 바이트는 찍지 않는다).
#[test]
fn cover_debug_shows_kind_and_size_only() {
    let c = Cover::sniff(vec![0xff, 0xd8, 0xff, 0x00, 0x01]).unwrap();
    assert_eq!(format!("{c:?}"), "Cover { kind: Jpeg, bytes: 5 }");
}

fn udta() -> Vec<u8> {
    build_udta(&tags(), Some(&cover())).unwrap()
}

// ---------------------------------------------------------------------------------------------
// build_udta

#[test]
fn udta_matches_ffmpeg_reference_bytes() {
    assert_eq!(build_udta(&tags(), None).unwrap(), unhex(FFMPEG_UDTA));
}

#[test]
fn udta_has_five_atoms_in_fixed_order() {
    let u = udta();
    let ilst = mp4::find_path(&u_in_moov(&u), &["moov", "udta", "meta", "ilst"])
        .unwrap()
        .to_vec();
    let items = mp4::ilst_items(&ilst).unwrap();
    let kinds: Vec<&str> = items.iter().map(|(k, _, _)| k.as_str()).collect();
    assert_eq!(kinds, ["©nam", "©ART", "©day", "©cmt", "covr"]);
    assert_eq!(items[0].1, 1);
    assert_eq!(items[0].2, b"T");
    assert_eq!(items[4].1, 13, "JPEG는 type 13");
    assert_eq!(items[4].2, JPG);
    // `©`는 UTF-8 두 바이트가 아니라 latin1 한 바이트(0xA9)다
    assert!(u.windows(4).any(|w| w == b"\xa9nam"));
    assert!(!u.windows(2).any(|w| w == "©".as_bytes()));
}

/// `udta`를 `moov` 하나에 감싸 검사기가 경로로 찾게 한다.
fn u_in_moov(udta: &[u8]) -> Vec<u8> {
    let mut v = Vec::new();
    v.extend_from_slice(&u32::try_from(8 + udta.len()).unwrap().to_be_bytes());
    v.extend_from_slice(b"moov");
    v.extend_from_slice(udta);
    v
}

#[test]
fn udta_png_cover_is_type_14() {
    let c = Cover::sniff(PNG.to_vec()).unwrap();
    let u = u_in_moov(&build_udta(&tags(), Some(&c)).unwrap());
    let items =
        mp4::ilst_items(mp4::find_path(&u, &["moov", "udta", "meta", "ilst"]).unwrap()).unwrap();
    let covr = items.iter().find(|(k, _, _)| k == "covr").unwrap();
    assert_eq!(covr.1, 14);
    assert_eq!(covr.2, PNG);
}

#[test]
fn udta_skips_empty_and_blank_values() {
    let t = Tags {
        name: Some("  제목  ".into()),
        artist: Some("   ".into()),
        day: None,
        comment: Some(String::new()),
    };
    let u = u_in_moov(&build_udta(&t, None).unwrap());
    let items =
        mp4::ilst_items(mp4::find_path(&u, &["moov", "udta", "meta", "ilst"]).unwrap()).unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].0, "©nam");
    assert_eq!(items[0].2, "제목".as_bytes(), "앞뒤 공백은 지운다");
}

#[test]
fn udta_none_when_everything_is_empty() {
    assert_eq!(build_udta(&Tags::default(), None), None);
    let blank = Tags {
        name: Some(" ".into()),
        ..Tags::default()
    };
    assert_eq!(build_udta(&blank, None), None);
    // 표지만 있어도 태그는 쓴다
    assert!(build_udta(&Tags::default(), Some(&cover())).is_some());
}

#[test]
fn atom_text_is_cut_at_1kib_on_a_char_boundary() {
    // "가"는 3바이트라 1024바이트 안에 341자(1023바이트)가 들어간다
    let t = Tags {
        name: Some("가".repeat(500)),
        ..Tags::default()
    };
    let u = u_in_moov(&build_udta(&t, None).unwrap());
    let items =
        mp4::ilst_items(mp4::find_path(&u, &["moov", "udta", "meta", "ilst"]).unwrap()).unwrap();
    assert_eq!(items[0].2.len(), 1023);
    assert!(std::str::from_utf8(&items[0].2).is_ok());
    // 정확히 1024바이트면 그대로다
    let exact = Tags {
        name: Some("a".repeat(1024)),
        ..Tags::default()
    };
    let u = u_in_moov(&build_udta(&exact, None).unwrap());
    let items =
        mp4::ilst_items(mp4::find_path(&u, &["moov", "udta", "meta", "ilst"]).unwrap()).unwrap();
    assert_eq!(items[0].2.len(), 1024);
}

// ---------------------------------------------------------------------------------------------
// TagInput -> Tags

fn input(kind: ContentKind, f: impl FnOnce(&mut ContentMeta)) -> TagInput {
    let mut meta = ContentMeta {
        kind,
        title: " 제목 ".into(),
        channel_name: "채널".into(),
        channel_id: None,
        live_open_date: None,
        publish_date: None,
        adult: false,
        duration_secs: None,
    };
    f(&mut meta);
    TagInput {
        meta,
        content: ContentRef::Video { video_no: 9000002 },
        range: None,
        thumbnail_url: None,
    }
}

#[test]
fn tags_day_prefers_live_open_date_then_publish_date() {
    let t = input(ContentKind::Video, |m| {
        m.live_open_date = Some("2026-01-02 12:00:00".into());
        m.publish_date = Some("2026-02-03 00:00:00".into());
    })
    .tags();
    assert_eq!(t.day.as_deref(), Some("2026-01-02"));
    let t = input(ContentKind::Video, |m| {
        m.publish_date = Some("2026-02-03 00:00:00".into());
    })
    .tags();
    assert_eq!(t.day.as_deref(), Some("2026-02-03"));
    // 잘못된 날짜는 건너뛰고 다음 것을 본다(파일 이름의 날짜 규칙과 같다)
    let t = input(ContentKind::Video, |m| {
        m.live_open_date = Some("2026-13-40 00:00:00".into());
        m.publish_date = Some("2026-02-03".into());
    })
    .tags();
    assert_eq!(t.day.as_deref(), Some("2026-02-03"));
    let t = input(ContentKind::Video, |m| {
        m.live_open_date = Some("가짜".into());
    })
    .tags();
    assert_eq!(t.day, None);
}

#[test]
fn tags_day_by_kind() {
    // 클립은 날짜가 없다
    let t = input(ContentKind::Clip, |m| {
        m.live_open_date = Some("2026-01-02 12:00:00".into());
        m.publish_date = Some("2026-01-02".into());
    })
    .tags();
    assert_eq!(t.day, None);
    // 생방송은 live_open_date만 쓴다
    let t = input(ContentKind::Live, |m| {
        m.live_open_date = Some("2026-01-02 12:00:00".into());
        m.publish_date = Some("2026-05-05".into());
    })
    .tags();
    assert_eq!(t.day.as_deref(), Some("2026-01-02"));
    let t = input(ContentKind::Live, |m| {
        m.publish_date = Some("2026-05-05".into())
    })
    .tags();
    assert_eq!(t.day, None);
}

#[test]
fn tags_name_gets_range_suffix_and_comment_is_the_public_page() {
    let mut i = input(ContentKind::Video, |_| {});
    i.range = Some(TimeRange {
        start_ms: 600_000,
        end_ms: Some(1_200_000),
    });
    let t = i.tags();
    assert_eq!(t.name.as_deref(), Some("제목 (0.10.00~0.20.00)"));
    assert_eq!(t.artist.as_deref(), Some("채널"));
    assert_eq!(
        t.comment.as_deref(),
        Some("https://chzzk.naver.com/video/9000002")
    );
    // 긴 제목은 제목 쪽을 줄여 접미사를 남긴다
    let mut i = input(ContentKind::Video, |m| m.title = "a".repeat(2000));
    i.range = Some(TimeRange {
        start_ms: 0,
        end_ms: None,
    });
    let name = i.tags().name.unwrap();
    assert!(
        name.len() <= MAX_ATOM_BYTES && name.ends_with(" (0.00.00~)"),
        "{name}"
    );
}

#[test]
fn tags_blank_title_and_channel_are_omitted() {
    let t = input(ContentKind::Video, |m| {
        m.title = "  ".into();
        m.channel_name = String::new();
    })
    .tags();
    assert_eq!(t.name, None);
    assert_eq!(t.artist, None);
    // 원본 주소는 늘 있다
    assert!(t.comment.is_some());
}

#[test]
fn tag_input_debug_hides_the_thumbnail_query() {
    let mut i = input(ContentKind::Video, |_| {});
    i.thumbnail_url = Some(
        "https://img.example.invalid/t.jpg?hdnts=SECRET"
            .parse()
            .unwrap(),
    );
    let s = format!("{i:?}");
    assert!(
        !s.contains("SECRET") && s.contains("https://img.example.invalid/t.jpg"),
        "{s}"
    );
    // 서명이 든 쿼리는 어떤 태그에도 들어가지 않는다
    let t = i.tags();
    for v in [t.name, t.artist, t.day, t.comment].into_iter().flatten() {
        assert!(!v.contains("SECRET"), "{v}");
    }
}

// ---------------------------------------------------------------------------------------------
// Cover::sniff

#[test]
fn cover_sniff_by_magic_only() {
    assert_eq!(Cover::sniff(JPG.to_vec()).unwrap().kind, CoverKind::Jpeg);
    assert_eq!(Cover::sniff(PNG.to_vec()).unwrap().kind, CoverKind::Png);
    assert_eq!(Cover::sniff(WEBP.to_vec()), None, "WebP는 받지 않는다");
    assert_eq!(Cover::sniff(Vec::new()), None);
    assert_eq!(Cover::sniff(b"GIF89a....".to_vec()), None);
    // PNG 머리가 중간에서 잘려도 거부
    assert_eq!(Cover::sniff(PNG[..7].to_vec()), None);
    let mut big = vec![0xff, 0xd8, 0xff];
    big.resize(MAX_COVER_BYTES, 0);
    assert!(Cover::sniff(big.clone()).is_some(), "정확히 2 MiB는 받는다");
    big.push(0);
    assert_eq!(Cover::sniff(big), None, "2 MiB + 1바이트는 버린다");
}

// ---------------------------------------------------------------------------------------------
// plan_rewrite·write_rewrite: 정상

/// 바이트 위에서 계획하고 메모리에 다시 쓴다. `None`은 이미 같은 태그다.
fn rewrite(b: &[u8], udta: &[u8]) -> Result<Option<Vec<u8>>, Fail> {
    match plan_rewrite(&mut SliceSrc(b), udta)? {
        Plan::AlreadyTagged => Ok(None),
        Plan::Rewrite(p) => {
            let mut out = Vec::new();
            write_rewrite(&mut Cursor::new(b), &p, &mut out).unwrap();
            assert_eq!(out.len() as u64, p.out_len());
            Ok(Some(out))
        }
    }
}

fn tagged() -> Vec<u8> {
    rewrite(PD, &udta()).unwrap().unwrap()
}

fn types(b: &[u8]) -> Vec<String> {
    mp4::top_boxes(b).into_iter().map(|(k, _)| k).collect()
}

/// 최상위 상자의 시작 위치(헤더 포함).
fn top_off(b: &[u8], kind: &str) -> usize {
    let (_, r) = mp4::top_boxes(b)
        .into_iter()
        .find(|(k, _)| k == kind)
        .unwrap();
    let hdr = if u32::from_be_bytes(b[r.start - 8..r.start - 4].try_into().unwrap()) == 1 {
        16
    } else {
        8
    };
    r.start - hdr
}

/// 다시 쓴 파일의 모든 청크 위치가 원본에서 같은 바이트를 가리키는지 본다(`n`바이트씩).
fn assert_chunks_follow(orig: &[u8], out: &[u8], n: usize) {
    let old = mp4::chunk_offsets(mp4::find_path(orig, &["moov"]).unwrap()).unwrap();
    let new = mp4::chunk_offsets(mp4::find_path(out, &["moov"]).unwrap()).unwrap();
    assert_eq!(old.len(), new.len());
    assert!(!old.is_empty());
    for (o, w) in old.iter().zip(&new) {
        let (o, w) = (*o as usize, *w as usize);
        assert_eq!(orig[o..o + n], out[w..w + n], "청크 {o} → {w}");
    }
}

/// `moov` 본문의 자식 중 `udta`·`trak`이 아닌 것의 바이트(`trak`은 청크 위치가 바뀐다).
fn moov_children_without(moov_body: &[u8], skip: &[&str]) -> Vec<Vec<u8>> {
    mp4::child_boxes(moov_body)
        .unwrap()
        .into_iter()
        .filter(|(k, _)| !skip.contains(&k.as_str()))
        .map(|(_, r)| moov_body[r].to_vec())
        .collect()
}

#[test]
fn rewrite_keeps_faststart_and_moves_chunk_offsets() {
    assert_eq!(types(PD), ["ftyp", "moov", "free", "mdat"]);
    let out = tagged();
    // moov는 앞에 남고(faststart) 들어가지 않는 free(8)는 뺀다
    assert_eq!(types(&out), ["ftyp", "moov", "mdat"]);
    assert_eq!(mp4::top_moov_count(&out), 1);
    assert_eq!(out[..top_off(PD, "moov")], PD[..top_off(PD, "moov")]);
    assert_eq!(mp4::mdat_payloads(&out), mp4::mdat_payloads(PD));
    // 뒤 바이트가 움직인 만큼 청크 위치가 움직였고, 같은 바이트를 가리킨다
    let delta = out.len() as i64 - PD.len() as i64;
    assert!(delta > 0);
    assert_eq!(
        top_off(&out, "mdat") as i64 - top_off(PD, "mdat") as i64,
        delta
    );
    let old = mp4::chunk_offsets(mp4::find_path(PD, &["moov"]).unwrap()).unwrap();
    let new = mp4::chunk_offsets(mp4::find_path(&out, &["moov"]).unwrap()).unwrap();
    assert_eq!(new[0] as i64 - old[0] as i64, delta);
    assert_chunks_follow(PD, &out, 64);
    // trak·udta 밖의 자식은 바이트까지 같다
    let old_moov = mp4::find_path(PD, &["moov"]).unwrap();
    let new_moov = mp4::find_path(&out, &["moov"]).unwrap();
    assert_eq!(
        moov_children_without(old_moov, &["udta", "trak"]),
        moov_children_without(new_moov, &["udta", "trak"])
    );
    let ilst = mp4::find_path(&out, &["moov", "udta", "meta", "ilst"]).unwrap();
    assert_eq!(mp4::ilst_items(ilst).unwrap().len(), 5);
}

#[test]
fn rewrite_moves_co64_offsets_and_keeps_co64() {
    let out = rewrite(PD_CO64, &udta()).unwrap().unwrap();
    assert_chunks_follow(PD_CO64, &out, 64);
    let stbl = mp4::find_path(&out, &["moov", "trak", "mdia", "minf", "stbl"]).unwrap();
    let kinds: Vec<String> = mp4::child_boxes(stbl)
        .unwrap()
        .into_iter()
        .map(|(k, _)| k)
        .collect();
    assert!(kinds.contains(&"co64".to_string()), "{kinds:?}");
    assert!(!kinds.contains(&"stco".to_string()), "{kinds:?}");
}

#[test]
fn rewrite_replaces_an_existing_udta() {
    let before = mp4::find_path(PD_UDTA, &["moov", "udta", "meta", "ilst"]).unwrap();
    assert_eq!(mp4::ilst_items(before).unwrap()[0].0, "©too");
    let out = rewrite(PD_UDTA, &udta()).unwrap().unwrap();
    let new = mp4::find_path(&out, &["moov"]).unwrap();
    let udtas = mp4::child_boxes(new)
        .unwrap()
        .into_iter()
        .filter(|(k, _)| k == "udta")
        .count();
    assert_eq!(udtas, 1, "옛 udta는 빼고 새 것 하나만 둔다");
    let ilst = mp4::find_path(&out, &["moov", "udta", "meta", "ilst"]).unwrap();
    let kinds: Vec<String> = mp4::ilst_items(ilst)
        .unwrap()
        .into_iter()
        .map(|i| i.0)
        .collect();
    assert!(!kinds.contains(&"©too".to_string()), "{kinds:?}");
    assert_chunks_follow(PD_UDTA, &out, 64);
}

#[test]
fn rewrite_is_idempotent() {
    let once = tagged();
    assert!(rewrite(&once, &udta()).unwrap().is_none(), "이미 같은 태그");
    // 다른 태그로 다시 쓰면 다시 쓰고 여전히 올바르다
    let other = build_udta(
        &Tags {
            name: Some("다른 제목".into()),
            ..Tags::default()
        },
        None,
    )
    .unwrap();
    let twice = rewrite(&once, &other).unwrap().unwrap();
    assert_eq!(mp4::top_moov_count(&twice), 1);
    let ilst = mp4::find_path(&twice, &["moov", "udta", "meta", "ilst"]).unwrap();
    assert_eq!(mp4::ilst_items(ilst).unwrap().len(), 1);
    assert_chunks_follow(PD, &twice, 64);
}

/// `moov` 자식 순서가 `[free, mvhd, …]`여도 다시 쓰기는 순서를 그대로 두고 태그를 넣는다(Codex 리뷰 high 2: 옛 끝에
/// 붙이기의 복구는 첫 자식 `mvhd`만 알아봤다. 다시 쓰기에는 복구 판정이 없다).
#[test]
fn rewrite_accepts_a_moov_whose_first_child_is_not_mvhd() {
    let old = mp4::find_path(PD, &["moov"]).unwrap();
    let mut body = put(b"free", &[0; 4]);
    body.extend_from_slice(old);
    let (b, _) = pd_with_moov_body(&body);
    let out = rewrite(&b, &udta()).unwrap().unwrap();
    let kids: Vec<String> = mp4::child_boxes(mp4::find_path(&out, &["moov"]).unwrap())
        .unwrap()
        .into_iter()
        .map(|(k, _)| k)
        .collect();
    assert_eq!(kids, ["free", "mvhd", "trak", "udta"]);
    assert_chunks_follow(&b, &out, 64);
}

// ---------------------------------------------------------------------------------------------
// 옛 moov 뒤 free 흡수

/// `PD`의 `moov` 뒤 `free`를 본문 `n`바이트짜리로 바꾼 파일. `stco`는 새 `mdat` 위치를 가리키게 고친다.
fn pd_with_free(n: usize) -> Vec<u8> {
    let moov_end = mp4::top_boxes(PD)[1].1.end;
    let free_end = mp4::top_boxes(PD)[2].1.end;
    let mut b = PD[..moov_end].to_vec();
    b.extend(put(b"free", &vec![0; n]));
    b.extend_from_slice(&PD[free_end..]);
    // stco 항목 하나를 늘어난 만큼 옮긴다(fixture는 trak 하나·청크 하나)
    let grow = (n + 8 - (free_end - moov_end)) as u32;
    let old = mp4::chunk_offsets(mp4::find_path(PD, &["moov"]).unwrap()).unwrap()[0] as u32;
    let at = b[..moov_end].windows(4).position(|w| w == b"stco").unwrap() + 12;
    b[at..at + 4].copy_from_slice(&(old + grow).to_be_bytes());
    assert_chunks_follow(PD, &b, 64);
    b
}

/// 새 `moov`가 옛 `moov` + 뒤 `free`에 들어가고 8바이트 이상 남으면 `free`를 줄여 채운다. 뒤 바이트·청크 위치가 그대로다.
#[test]
fn rewrite_absorbs_the_following_free() {
    let b = pd_with_free(4096);
    let out = rewrite(&b, &build_udta(&tags(), None).unwrap())
        .unwrap()
        .unwrap();
    assert_eq!(out.len(), b.len());
    assert_eq!(types(&out), ["ftyp", "moov", "free", "mdat"]);
    assert_eq!(top_off(&out, "mdat"), top_off(&b, "mdat"));
    assert_eq!(
        mp4::chunk_offsets(mp4::find_path(&out, &["moov"]).unwrap()).unwrap(),
        mp4::chunk_offsets(mp4::find_path(&b, &["moov"]).unwrap()).unwrap()
    );
    assert_eq!(out[top_off(&out, "mdat")..], b[top_off(&b, "mdat")..]);
}

/// 꼭 맞으면 `free` 없이 붙는다. 1~7바이트가 남으면 `free`를 만들 수 없어 빼고 뒤를 당긴다(`delta` < 0).
#[test]
fn rewrite_exact_fit_and_small_gap() {
    let u = build_udta(&tags(), None).unwrap();
    let growth = u.len(); // PD에는 udta가 없다
    // 꼭 맞음: free 전체(헤더 포함) = 늘어난 만큼
    let b = pd_with_free(growth - 8);
    let out = rewrite(&b, &u).unwrap().unwrap();
    assert_eq!(types(&out), ["ftyp", "moov", "mdat"]);
    assert_eq!(out.len(), b.len());
    assert_eq!(top_off(&out, "mdat"), top_off(&b, "mdat"));
    // 4바이트 남음: free를 빼고 4바이트 당긴다
    let b = pd_with_free(growth - 8 + 4);
    let out = rewrite(&b, &u).unwrap().unwrap();
    assert_eq!(types(&out), ["ftyp", "moov", "mdat"]);
    assert_eq!(out.len() + 4, b.len());
    assert_eq!(top_off(&out, "mdat") + 4, top_off(&b, "mdat"));
    assert_chunks_follow(&b, &out, 64);
}

// ---------------------------------------------------------------------------------------------
// 손으로 만든 moov

fn stco(v: &[u32]) -> Vec<u8> {
    let mut b = vec![0u8; 4];
    b.extend_from_slice(&(v.len() as u32).to_be_bytes());
    for x in v {
        b.extend_from_slice(&x.to_be_bytes());
    }
    put(b"stco", &b)
}

fn co64(v: &[u64]) -> Vec<u8> {
    let mut b = vec![0u8; 4];
    b.extend_from_slice(&(v.len() as u32).to_be_bytes());
    for x in v {
        b.extend_from_slice(&x.to_be_bytes());
    }
    put(b"co64", &b)
}

/// `moov{ mvhd, trak{ mdia{ minf{ stbl{ tables } } } }… }`. trak마다 `stbl` 자식 바이트를 받는다.
fn synth_moov(traks: &[Vec<u8>]) -> Vec<u8> {
    let mut body = put(b"mvhd", &[0; 100]);
    for t in traks {
        body.extend(put(b"trak", &put(b"mdia", &put(b"minf", &put(b"stbl", t)))));
    }
    put(b"moov", &body)
}

fn ftyp() -> Vec<u8> {
    put(b"ftyp", b"isom\0\0\x02\0isom")
}

/// `[ftyp, moov(stbl), mdat(32)]`. `mdat` 본문 위치를 돌려준다.
fn faststart(stbl: impl Fn(u64) -> Vec<Vec<u8>>) -> Vec<u8> {
    // moov 크기는 항목 값과 무관하니 0으로 한 번 재고 다시 만든다
    let probe = synth_moov(&stbl(0));
    let body_at = (ftyp().len() + probe.len() + 8) as u64;
    let mut b = ftyp();
    b.extend(synth_moov(&stbl(body_at)));
    b.extend(put(b"mdat", &(0u8..32).collect::<Vec<_>>()));
    b
}

/// trak 둘(`stco` 하나·`co64` 하나), 청크 여러 개.
#[test]
fn rewrite_moves_every_track_and_chunk() {
    let b = faststart(|at| vec![stco(&[at as u32, at as u32 + 8]), co64(&[at + 16, at + 24])]);
    let out = rewrite(&b, &udta()).unwrap().unwrap();
    assert_chunks_follow(&b, &out, 8);
}

/// `moov`가 끝에 있는 파일(`[ftyp, mdat, moov]`): 옛 `moov` 앞을 가리키는 위치는 그대로다.
#[test]
fn rewrite_keeps_offsets_before_the_moov() {
    let mdat = put(b"mdat", &(0u8..32).collect::<Vec<_>>());
    let at = (ftyp().len() + 8) as u32;
    let mut b = ftyp();
    b.extend_from_slice(&mdat);
    b.extend(synth_moov(&[stco(&[at, at + 16])]));
    let out = rewrite(&b, &udta()).unwrap().unwrap();
    assert_eq!(types(&out), ["ftyp", "mdat", "moov"]);
    assert_chunks_follow(&b, &out, 16);
    assert_eq!(
        mp4::chunk_offsets(mp4::find_path(&out, &["moov"]).unwrap()).unwrap(),
        [u64::from(at), u64::from(at) + 16]
    );
}

/// 옮긴 `stco` 값이 32비트를 넘으면 `co64`로 올리지 않고 거부한다(태그 없이 원본, core.md 83). 같은 값의 `co64`는 된다.
#[test]
fn stco_overflow_is_rejected_but_co64_is_fine() {
    let near = u32::MAX - 3;
    let mut b = ftyp();
    b.extend(synth_moov(&[stco(&[near])]));
    b.extend(put(b"mdat", &[0; 8]));
    let e = rewrite(&b, &udta()).unwrap_err();
    assert!(format!("{e:?}").contains("4 GiB"), "{e:?}");
    let mut b = ftyp();
    b.extend(synth_moov(&[co64(&[u64::from(near)])]));
    b.extend(put(b"mdat", &[0; 8]));
    let out = rewrite(&b, &udta()).unwrap().unwrap();
    let new = mp4::chunk_offsets(mp4::find_path(&out, &["moov"]).unwrap()).unwrap();
    assert_eq!(new[0], u64::from(near) + (out.len() - b.len()) as u64);
}

#[test]
fn malformed_chunk_tables_are_rejected() {
    let moov_at = ftyp().len() as u32;
    for (name, traks) in [
        ("(stco/co64)가 없다", vec![put(b"stsz", &[0; 12])]),
        ("둘 이상", vec![[stco(&[0]), co64(&[0])].concat()]),
        ("옛 moov 안", vec![stco(&[moov_at + 8])]),
        ("짧다", vec![put(b"stco", &[0; 7])]),
        ("항목 수", {
            let mut t = stco(&[0]);
            t[12..16].copy_from_slice(&5u32.to_be_bytes());
            vec![t]
        }),
    ] {
        let mut b = ftyp();
        b.extend(synth_moov(&traks));
        b.extend(put(b"mdat", &[0; 8]));
        let e = bad_detail(rewrite(&b, &udta()));
        assert!(e.contains(name), "{name}: {e}");
    }
    // 청크가 없는 표(항목 0개)는 잘못된 것이 아니다
    let b = faststart(|at| vec![stco(&[]), stco(&[at as u32])]);
    let out = rewrite(&b, &udta()).unwrap().unwrap();
    assert_chunks_follow(&b, &out, 32);
}

/// 거부한 까닭.
fn bad_detail<T>(r: Result<T, Fail>) -> String {
    match r {
        Err(Fail::Bad(s)) => s,
        Err(Fail::Io(e)) => panic!("입출력 오류다: {e}"),
        Ok(_) => panic!("거부해야 한다"),
    }
}

/// 없는 것과 둘인 것을 가려 적는다.
#[test]
fn missing_and_duplicate_boxes_have_their_own_reason() {
    let one = (*b"mdia", 0..4);
    assert_eq!(
        only_child(std::slice::from_ref(&one), b"mdia").unwrap(),
        0..4
    );
    assert!(bad_detail(only_child(&[], b"mdia")).contains("없다"));
    assert!(bad_detail(only_child(&[one.clone(), one], b"mdia")).contains("둘 이상"));
    assert_eq!(bad_detail(rewrite(&ftyp(), &udta())), "moov가 없다");
    assert_eq!(bad_detail(read(&ftyp())), "moov가 없다");
}

// ---------------------------------------------------------------------------------------------
// 거부

fn rejected(b: &[u8]) {
    let r = rewrite(b, &udta());
    assert!(r.is_err(), "{:?}", r.map(|o| o.map(|v| v.len())));
}

fn put(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    bx(kind, body)
}

#[test]
fn rewrite_rejects_unknown_structures() {
    // moov가 없다
    rejected(&PD[..mp4::top_boxes(PD)[1].1.start - 8]);
    // moov가 둘
    let mut two = PD.to_vec();
    let moov = PD[mp4::top_boxes(PD)[1].1.start - 8..mp4::top_boxes(PD)[1].1.end].to_vec();
    two.extend_from_slice(&moov);
    rejected(&two);
    // 크기 0(파일 끝까지)인 끝 상자
    let mut zero = PD.to_vec();
    zero.extend_from_slice(&0u32.to_be_bytes());
    zero.extend_from_slice(b"mdat");
    zero.extend_from_slice(&[1, 2, 3]);
    rejected(&zero);
    // 상자가 파일 끝을 넘는다(잘린 파일)
    rejected(&PD[..PD.len() - 5]);
    // 가짜 바이트
    rejected(b"not an mp4 at all, just text.");
    rejected(b"");
    // mvex가 있는 조각 구조
    let mvhd = mp4::child_boxes(mp4::find_path(PD, &["moov"]).unwrap()).unwrap()[0].clone();
    let old_body = mp4::find_path(PD, &["moov"]).unwrap();
    let mut body = old_body[mvhd.1.start - 8..mvhd.1.end].to_vec();
    body.extend(put(b"mvex", &put(b"trex", &[0; 24])));
    let mut frag = PD[..mp4::top_boxes(PD)[0].1.end].to_vec();
    frag.extend(put(b"moov", &body));
    rejected(&frag);
}

/// `PD`의 `moov` 본문만 `body`로 바꾼 파일과, 그 `moov`의 종류 4바이트 자리. 청크 위치는 늘어난 만큼 옮긴다.
fn pd_with_moov_body(body: &[u8]) -> (Vec<u8>, usize) {
    let moov = mp4::top_boxes(PD)[1].1.clone();
    let mut b = PD[..moov.start - 8].to_vec();
    b.extend(put(b"moov", body));
    let grow = (body.len() - moov.len()) as u32;
    b.extend_from_slice(&PD[moov.end..]);
    if let Some(at) = b[moov.start..moov.start + body.len()]
        .windows(4)
        .position(|w| w == b"stco")
    {
        let at = moov.start + at + 12;
        let v = u32::from_be_bytes(b[at..at + 4].try_into().unwrap());
        b[at..at + 4].copy_from_slice(&(v + grow).to_be_bytes());
    }
    (b, moov.start - 4)
}

/// 크기 0인 자식이 있으면 뒤에 붙인 `udta`가 그 자식 안으로 먹혀 태그가 보이지 않는다. 계획 단계에서 거부한다.
#[test]
fn rewrite_rejects_a_moov_with_a_zero_sized_child() {
    let mut body = mp4::find_path(PD, &["moov"]).unwrap().to_vec();
    body.extend_from_slice(&0u32.to_be_bytes());
    body.extend_from_slice(b"skip");
    body.extend_from_slice(&[1, 2, 3]);
    let (b, _) = pd_with_moov_body(&body);
    rejected(&b);
}

/// 새 `moov`가 `MAX_META_BOX`를 넘으면 태그를 쓰지 않는다(mp4-metadata.md §6.2).
#[test]
fn rewrite_does_not_write_a_moov_over_the_size_limit() {
    let huge = vec![0u8; MAX_META_BOX as usize];
    assert!(rewrite(PD, &huge).is_err());
    // 헤더까지 더해 상한과 같으면 쓴다
    let edge = MAX_META_BOX as usize - 8;
    assert_eq!(
        new_moov(&[], &huge[..edge]).unwrap().len() as u64,
        MAX_META_BOX
    );
    assert!(new_moov(&[], &huge[..edge + 1]).is_err());
}

// ---------------------------------------------------------------------------------------------
// rewrite_to: 임시 파일

/// `n`바이트까지 쓰고 그다음은 디스크 부족으로 실패하는 임시 파일(부분 기록).
struct FullDisk {
    f: std::fs::File,
    left: usize,
}
impl Write for FullDisk {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        if self.left == 0 {
            return Err(std::io::ErrorKind::StorageFull.into());
        }
        let n = b.len().min(self.left);
        self.left -= n;
        self.f.write(&b[..n])
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
impl SyncWrite for FullDisk {
    fn sync(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[test]
fn rewrite_to_writes_the_same_bytes_and_replaces_a_leftover() {
    let dir = tempfile::tempdir().unwrap();
    let tmp = dir.path().join("a.mp4.part.tmp");
    std::fs::write(&tmp, vec![7u8; PD.len() * 3]).unwrap();
    let mut src = Cursor::new(PD.to_vec());
    let r = rewrite_to(&mut src, PD.len() as u64, &udta(), &tmp, |t| {
        std::fs::File::create(t)
    })
    .unwrap();
    let want = tagged();
    assert_eq!(
        r,
        Retagged::Written {
            len: want.len() as u64
        }
    );
    assert_eq!(std::fs::read(&tmp).unwrap(), want);
    assert_eq!(src.into_inner(), PD, "원본은 읽기만 한다");
}

/// 쓰다가 디스크가 차면(일부만 기록) 임시 파일을 지우고 `DiskFull`이다. 원본은 그대로다.
#[test]
fn rewrite_to_disk_full_removes_the_partial_temp() {
    for left in [0, 1, 37, PD.len()] {
        let dir = tempfile::tempdir().unwrap();
        let tmp = dir.path().join("a.mp4.part.tmp");
        let mut src = Cursor::new(PD.to_vec());
        let r = rewrite_to(&mut src, PD.len() as u64, &udta(), &tmp, |t| {
            Ok(FullDisk {
                f: std::fs::File::create(t)?,
                left,
            })
        });
        assert!(matches!(r, Err(Error::DiskFull { .. })), "{left}: {r:?}");
        assert!(!tmp.exists(), "{left}: 임시 파일이 남았다");
        assert_eq!(src.into_inner(), PD);
    }
}

/// 구조를 모르면 임시 파일을 열지도 않는다.
#[test]
fn rewrite_to_unknown_structure_opens_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let tmp = dir.path().join("a.mp4.part.tmp");
    let body = b"not an mp4".to_vec();
    let r = rewrite_to(
        &mut Cursor::new(body.clone()),
        body.len() as u64,
        &udta(),
        &tmp,
        |t| -> std::io::Result<std::fs::File> { panic!("열면 안 된다: {}", t.display()) },
    );
    assert!(matches!(r, Err(Error::Parse { .. })), "{r:?}");
}

// ---------------------------------------------------------------------------------------------
// 큰 파일(co64·largesize)

/// 쓴 구간만 들고 길이는 `len`으로 보이는 희소 파일(읽기 전용). 실제 디스크에 큰 파일을 만들지 않는다
/// (Windows NTFS `set_len`은 희소 파일을 보장하지 않는다). 다시 쓰기는 계획만 본다(뒤는 바이트 그대로 옮기기다).
struct SparseFile {
    len: u64,
    pos: u64,
    bytes: BTreeMap<u64, u8>,
}

impl SparseFile {
    fn new(head: &[u8], len: u64) -> Self {
        let mut s = SparseFile {
            len,
            pos: 0,
            bytes: BTreeMap::new(),
        };
        s.put(0, head);
        s
    }
    fn put(&mut self, off: u64, b: &[u8]) {
        for (i, v) in b.iter().enumerate() {
            self.bytes.insert(off + i as u64, *v);
        }
    }
}

impl Read for SparseFile {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let n = buf
            .len()
            .min(usize::try_from(self.len.saturating_sub(self.pos)).unwrap_or(usize::MAX));
        for (i, slot) in buf[..n].iter_mut().enumerate() {
            *slot = self.bytes.get(&(self.pos + i as u64)).copied().unwrap_or(0);
        }
        self.pos += n as u64;
        Ok(n)
    }
}
impl Seek for SparseFile {
    fn seek(&mut self, p: SeekFrom) -> std::io::Result<u64> {
        self.pos = match p {
            SeekFrom::Start(o) => o,
            SeekFrom::End(d) => self.len.checked_add_signed(d).unwrap(),
            SeekFrom::Current(d) => self.pos.checked_add_signed(d).unwrap(),
        };
        Ok(self.pos)
    }
}

fn plan_sparse(f: &mut SparseFile, udta: &[u8]) -> Result<Plan, Fail> {
    let len = f.len;
    plan_rewrite(&mut FileSrc { f, len }, udta)
}

/// `[ftyp, moov(co64 값이 4 GiB 넘음), free, mdat(largesize, 4 GiB 넘음)]`인 5 GiB 파일. `co64` 값이 늘어난 만큼
/// 옮겨지고, `free` 뒤(largesize `mdat` 머리부터)는 바이트 그대로 옮긴다.
#[test]
fn big_file_with_co64_and_largesize_mdat() {
    const TOTAL: u64 = 5 << 30;
    const CHUNK_OFFSET: u64 = (4 << 30) + 123;
    let ftyp = ftyp();
    let moov = synth_moov(&[co64(&[CHUNK_OFFSET])]);
    let free = put(b"free", &[]);
    let head_len = (ftyp.len() + moov.len() + free.len()) as u64;
    let mdat_size = TOTAL - head_len;
    let mut mdat_hdr = 1u32.to_be_bytes().to_vec();
    mdat_hdr.extend_from_slice(b"mdat");
    mdat_hdr.extend_from_slice(&mdat_size.to_be_bytes());
    let head = [ftyp.clone(), moov.clone(), free, mdat_hdr].concat();
    let mut f = SparseFile::new(&head, TOTAL);

    let Plan::Rewrite(p) = plan_sparse(&mut f, &udta()).unwrap() else {
        panic!("다시 써야 한다");
    };
    assert_eq!(p.before, ftyp.len() as u64);
    assert_eq!(
        p.after, head_len,
        "free(8)를 빼고 largesize mdat 머리부터 옮긴다"
    );
    assert_eq!(p.src_len, TOTAL);
    let delta = p.out_len() as i64 - TOTAL as i64;
    assert_eq!(delta, (p.moov.len() - moov.len() - 8) as i64);
    let new = mp4::chunk_offsets(&p.moov[8..]).unwrap();
    assert_eq!(new, [CHUNK_OFFSET + delta as u64]);
    // 새 moov = 옛 자식(co64 값만 옮김) + 새 udta
    let shifted = synth_moov(&[co64(&[CHUNK_OFFSET + delta as u64])]);
    assert_eq!(p.moov, put(b"moov", &[&shifted[8..], &udta()[..]].concat()));
}

#[test]
fn huge_moov_is_rejected_before_reading_its_body() {
    // 65 MiB라고 적힌 moov(본문은 읽지도 않는다)
    const LEN: u64 = 70 << 20;
    let ftyp = ftyp();
    let mut moov_hdr = u32::try_from(65u64 << 20).unwrap().to_be_bytes().to_vec();
    moov_hdr.extend_from_slice(b"moov");
    let mut f = SparseFile::new(&[ftyp.clone(), moov_hdr].concat(), LEN);
    // 나머지는 free 하나로 채워 상자가 파일 끝에 딱 맞게 한다
    let used = ftyp.len() as u64 + (65 << 20);
    let mut free = u32::try_from(LEN - used).unwrap().to_be_bytes().to_vec();
    free.extend_from_slice(b"free");
    f.put(used, &free);
    let e = plan_sparse(&mut f, &udta()).unwrap_err();
    assert!(format!("{e:?}").contains("너무 크다"), "{e:?}");
}

/// 옛 `moov` 본문은 `MAX_META_BOX`와 같은 길이까지 받는다. 본문 대부분이 옛 `udta`면 새 `moov`는 작아서 뒤의 크기 검사에
/// 걸리지 않으므로, 이 경계는 `plan_rewrite`의 첫 검사만 정한다.
#[test]
fn old_moov_body_of_exactly_the_limit_is_rewritten() {
    let plan = |body_len: u64| {
        let ftyp = ftyp();
        let kept = synth_moov(&[stco(&[0])])[8..].to_vec();
        let end = ftyp.len() as u64 + 8 + body_len;
        let mut head = ftyp;
        head.extend_from_slice(&u32::try_from(body_len + 8).unwrap().to_be_bytes());
        head.extend_from_slice(b"moov");
        head.extend_from_slice(&kept);
        let old_udta = body_len - kept.len() as u64;
        head.extend_from_slice(&u32::try_from(old_udta).unwrap().to_be_bytes());
        head.extend_from_slice(b"udta");
        let mut f = SparseFile::new(&head, end + 8);
        f.put(end, &put(b"mdat", &[]));
        (plan_sparse(&mut f, &udta()), kept, end)
    };
    let (p, kept, end) = plan(MAX_META_BOX);
    let Plan::Rewrite(p) = p.unwrap() else {
        panic!("다시 써야 한다");
    };
    // 줄어든 자리는 free로 채워 뒤가 움직이지 않는다
    assert_eq!((p.after, p.out_len()), (end, end + 8));
    let new = put(b"moov", &[kept, udta()].concat());
    assert!(p.moov.starts_with(&new), "옛 자식과 새 udta만 남는다");
    assert_eq!(&p.moov[new.len() + 4..new.len() + 8], b"free");

    assert!(bad_detail(plan(MAX_META_BOX + 1).0).contains("너무 크다"));
}

/// `moov` 뒤 `free`가 `MAX_META_BOX`를 넘으면 흡수하지 않는다: 새 `moov`가 `free` 크기만큼 메모리를 쓰지 않고, 뒤를
/// `delta`만큼 옮긴다(Codex medium). 흡수하면 `moov`가 1 GiB가 된다.
#[test]
fn huge_free_after_moov_is_not_absorbed() {
    const TOTAL: u64 = 1 << 30;
    const CHUNK_OFFSET: u32 = 200;
    let ftyp = ftyp();
    let moov = synth_moov(&[stco(&[CHUNK_OFFSET])]);
    let head_len = (ftyp.len() + moov.len()) as u64;
    let free_len = TOTAL - head_len - 8;
    let mut free_hdr = u32::try_from(free_len).unwrap().to_be_bytes().to_vec();
    free_hdr.extend_from_slice(b"free");
    let mut mdat = 8u32.to_be_bytes().to_vec();
    mdat.extend_from_slice(b"mdat");
    let mut f = SparseFile::new(&[ftyp.clone(), moov.clone(), free_hdr].concat(), TOTAL);
    f.put(TOTAL - 8, &mdat);

    let Plan::Rewrite(p) = plan_sparse(&mut f, &udta()).unwrap() else {
        panic!("다시 써야 한다");
    };
    assert!(
        p.moov.len() < 1 << 20,
        "free를 메모리에 만들면 안 된다: {}",
        p.moov.len()
    );
    assert_eq!(p.after, head_len, "free는 흡수하지 않고 뒤로 옮긴다");
    let delta = p.moov.len() as i64 - moov.len() as i64;
    assert_eq!(p.out_len() as i64 - TOTAL as i64, delta);
    assert_eq!(
        mp4::chunk_offsets(&p.moov[8..]).unwrap(),
        [(i64::from(CHUNK_OFFSET) + delta) as u64]
    );
}

/// `MAX_META_BOX`와 같은 `free`까지는 흡수한다: 뒤 바이트와 청크 위치가 그대로다.
#[test]
fn free_of_exactly_the_limit_is_absorbed() {
    let mut head = [ftyp(), synth_moov(&[stco(&[200])])].concat();
    let end = head.len() as u64 + MAX_META_BOX;
    head.extend_from_slice(&(MAX_META_BOX as u32).to_be_bytes());
    head.extend_from_slice(b"free");
    let mut f = SparseFile::new(&head, end + 8);
    f.put(end, &put(b"mdat", &[]));
    let Plan::Rewrite(p) = plan_sparse(&mut f, &udta()).unwrap() else {
        panic!("다시 써야 한다");
    };
    assert_eq!((p.after, p.out_len()), (end, end + 8));
}

/// 읽다가 파일이 끝나면 파일이 이상한 것이고, 그 밖의 입출력 오류는 그대로 알린다.
#[test]
fn short_files_and_io_errors_are_told_apart() {
    use std::io::ErrorKind::{InvalidData, PermissionDenied, UnexpectedEof};
    assert!(matches!(
        fail_error(Fail::Io(UnexpectedEof.into())),
        Error::Parse { .. }
    ));
    assert!(matches!(
        fail_error(Fail::Io(PermissionDenied.into())),
        Error::Io { op: "read", .. }
    ));
    let f = tempfile::NamedTempFile::new().unwrap();
    let kind = |read| read_file::<()>(f.path(), read).unwrap_err().kind();
    assert_eq!(kind(|_| Err(Fail::Io(UnexpectedEof.into()))), InvalidData);
    assert_eq!(
        kind(|_| Err(Fail::Io(PermissionDenied.into()))),
        PermissionDenied
    );
}

/// 제목 태그 끝 = 파일 이름 끝 = 카드 구간 줄 끝(UI 개편 DC-42, 공유 벡터). 길이는 `meta.duration_secs`에서 온다
#[test]
fn tags_name_range_end_matches_shared_vectors() {
    let v: serde_json::Value =
        serde_json::from_str(include_str!("../../testdata/range-name-end-vectors.json")).unwrap();
    let rows = v["rows"].as_array().unwrap();
    assert!(rows.len() >= 6);
    for row in rows {
        let d = row["durationSecs"].as_f64();
        let mut i = input(ContentKind::Video, |m| m.duration_secs = d);
        i.range = Some(TimeRange {
            start_ms: row["startMs"].as_u64().unwrap(),
            end_ms: row["endMs"].as_u64(),
        });
        let want = format!("제목{}", row["suffix"].as_str().unwrap());
        assert_eq!(i.tags().name.as_deref(), Some(want.as_str()), "{row}");
        // 요청 범위는 그대로다(A21)
        assert_eq!(i.range.unwrap().end_ms, row["endMs"].as_u64());
    }
}

// ---------------------------------------------------------------------------------------------
// read_tags

/// 정해 둔 조각만 들고 나머지는 0으로 보이는 원본. 몇 번, 몇 바이트를 읽었는지 센다.
struct Holes {
    len: u64,
    parts: Vec<(u64, Vec<u8>)>,
    reads: usize,
    bytes: u64,
}

impl Holes {
    fn new(len: u64, parts: Vec<(u64, Vec<u8>)>) -> Self {
        Holes {
            len,
            parts,
            reads: 0,
            bytes: 0,
        }
    }
}

impl Source for Holes {
    fn len(&self) -> u64 {
        self.len
    }
    fn read_at(&mut self, off: u64, buf: &mut [u8]) -> std::io::Result<()> {
        let end = off + buf.len() as u64;
        if end > self.len {
            return Err(std::io::ErrorKind::UnexpectedEof.into());
        }
        self.reads += 1;
        self.bytes += buf.len() as u64;
        buf.fill(0);
        for (at, b) in &self.parts {
            let (from, to) = (off.max(*at), end.min(at + b.len() as u64));
            if from < to {
                buf[(from - off) as usize..(to - off) as usize]
                    .copy_from_slice(&b[(from - at) as usize..(to - at) as usize]);
            }
        }
        Ok(())
    }
}

/// 크기 칸만 큰 상자의 머리(largesize).
fn big_head(kind: &[u8; 4], size: u64) -> Vec<u8> {
    let mut v = 1u32.to_be_bytes().to_vec();
    v.extend_from_slice(kind);
    v.extend_from_slice(&size.to_be_bytes());
    v
}

fn mvhd_secs(secs: u32) -> Vec<u8> {
    let mut b = vec![0u8; 100];
    b[12..16].copy_from_slice(&1000u32.to_be_bytes());
    b[16..20].copy_from_slice(&(secs * 1000).to_be_bytes());
    put(b"mvhd", &b)
}

fn read(b: &[u8]) -> Result<Option<ReadTags>, Fail> {
    read_tags_in(&mut SliceSrc(b))
}

/// 우리가 넣은 태그를 종류마다 그대로 읽는다. 클립에는 날짜가 없다. 실제 파일(다시 쓴 PD)에서도 같다.
#[test]
fn read_tags_round_trips_every_kind() {
    let live_id = "000000000000000000000000000000e5";
    for (kind, content) in [
        (ContentKind::Video, ContentRef::Video { video_no: 9000002 }),
        (
            ContentKind::Clip,
            ContentRef::Clip {
                clip_id: "Ab_c-9".into(),
            },
        ),
        (
            ContentKind::Live,
            ContentRef::Live {
                channel_id: live_id.into(),
            },
        ),
    ] {
        let mut i = input(kind, |m| {
            m.live_open_date = Some("2026-01-02 12:00:00".into());
            m.duration_secs = Some(90.0);
        });
        i.content = content.clone();
        if kind == ContentKind::Video {
            i.range = Some(TimeRange {
                start_ms: 5_000,
                end_ms: Some(65_000),
            });
        }
        let udta = build_udta(&i.tags(), Some(&cover())).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("a.mp4");
        rewrite_to(&mut Cursor::new(PD), PD.len() as u64, &udta, &out, |p| {
            std::fs::File::create(p)
        })
        .unwrap();
        let t = read_tags(&out).unwrap().unwrap();
        assert_eq!(t.source, Some(content));
        let title = if kind == ContentKind::Video {
            "제목 (0.00.05~0.01.05)"
        } else {
            "제목"
        };
        assert_eq!(t.title.as_deref(), Some(title));
        assert_eq!(t.channel_name.as_deref(), Some("채널"));
        let day = (kind != ContentKind::Clip).then_some("2026-01-02");
        assert_eq!(t.day.as_deref(), day);
        assert!(t.duration_secs.unwrap() > 0.0);
        let shown = format!("{t:?}");
        assert!(
            !shown.contains("제목") && !shown.contains("채널"),
            "{shown}"
        );
    }
}

/// 치지직이 아닌 주소는 주소가 없는 것이다. 나머지 태그는 읽는다.
#[test]
fn read_tags_ignores_other_addresses() {
    let moov = put(b"moov", &[mvhd_secs(3), udta()].concat());
    let t = read(&moov).unwrap().unwrap();
    assert_eq!(t.source, None);
    assert_eq!(t.title.as_deref(), Some("T"));
    assert_eq!(t.duration_secs, Some(3.0));
}

/// 큰 `mdat`과 상한(64 MiB)을 넘는 `moov`가 있어도 머리만 읽고 지나간다.
#[test]
fn read_tags_skips_a_huge_mdat_and_a_moov_over_64mib() {
    let (mvhd, udta, ftyp) = (mvhd_secs(7), udta(), ftyp());
    let trak = 100u64 << 20;
    let mdat = 5u64 << 30;
    let moov_len = 8 + mvhd.len() as u64 + trak + udta.len() as u64;
    let mut moov_head = (moov_len as u32).to_be_bytes().to_vec();
    moov_head.extend_from_slice(b"moov");
    moov_head.extend_from_slice(&mvhd);
    moov_head.extend_from_slice(&(trak as u32).to_be_bytes());
    moov_head.extend_from_slice(b"trak");
    let mdat_at = ftyp.len() as u64;
    let moov_at = mdat_at + mdat;
    let udta_at = moov_at + moov_len - udta.len() as u64;
    let mut src = Holes::new(
        moov_at + moov_len,
        vec![
            (0, ftyp),
            (mdat_at, big_head(b"mdat", mdat)),
            (moov_at, moov_head),
            (udta_at, udta),
        ],
    );
    let t = read_tags_in(&mut src).unwrap().unwrap();
    assert_eq!(t.title.as_deref(), Some("T"));
    assert_eq!(t.duration_secs, Some(7.0));
    assert!(src.bytes < 1 << 20, "{}", src.bytes);
}

/// 다시보기·녹화 파일은 조각마다 상자가 남고 `moov`가 끝에 있다. 상자가 수만 개여도 하나씩 걷지 않는다.
#[test]
fn read_tags_finds_the_moov_behind_many_boxes() {
    let moov = put(b"moov", &[mvhd_secs(9), udta()].concat());
    let one = [put(b"free", &[0u8; 16]), put(b"mdat", &[1u8; 24])].concat();
    let mut b = ftyp();
    for _ in 0..20_000 {
        b.extend_from_slice(&one);
    }
    let at = b.len() as u64;
    b.extend_from_slice(&moov);
    let mut src = Holes::new(b.len() as u64, vec![(0, b.clone())]);
    let t = read_tags_in(&mut src).unwrap().unwrap();
    assert_eq!(t.duration_secs, Some(9.0));
    assert!(src.reads < 200, "{}", src.reads);
    // 끝에 다른 상자가 더 붙었으면 끝까지 걸어서 찾는다
    b.extend_from_slice(&put(b"free", &[0u8; 4]));
    let mut src = Holes::new(b.len() as u64, vec![(0, b)]);
    assert_eq!(read_tags_in(&mut src).unwrap(), Some(t));
    assert!(at > 0);
}

/// 깨진 상자에서 패닉하지 않고 오류를 준다.
#[test]
fn read_tags_rejects_broken_boxes() {
    let good = [ftyp(), put(b"moov", &[mvhd_secs(3), udta()].concat())].concat();
    assert!(read(&good).unwrap().is_some());
    // 잘린 파일: 어디서 잘려도 오류다
    for n in 0..good.len() {
        assert!(read(&good[..n]).is_err(), "{n}");
    }
    let at = ftyp().len();
    // 크기 0, 헤더보다 작은 크기, 파일보다 큰 크기
    for size in [0u32, 4, 7, u32::MAX] {
        let mut b = good.clone();
        b[at..at + 4].copy_from_slice(&size.to_be_bytes());
        assert!(read(&b).is_err(), "{size}");
        // 부모보다 큰 자식
        let mut b = good.clone();
        b[at + 8..at + 12].copy_from_slice(&size.to_be_bytes());
        assert!(read(&b).is_err(), "자식 {size}");
    }
    // udta 안의 크기를 한 바이트씩 망가뜨려도 패닉하지 않는다
    for i in at..good.len().min(at + 400) {
        let mut b = good.clone();
        b[i] ^= 0xff;
        let _ = read(&b);
    }
    // mp4가 아닌 파일·빈 파일
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("a.mp4");
    for body in [&b""[..], b"hello, this is not an mp4 at all"] {
        std::fs::write(&p, body).unwrap();
        assert_eq!(
            super::read_tags(&p).unwrap_err().kind(),
            std::io::ErrorKind::InvalidData
        );
    }
}

/// 제목 칸의 `data`가 머리보다 짧으면 깨진 파일이다: 빈 제목으로 읽어 다른 영상으로 넘기지 않는다.
#[test]
fn read_tags_rejects_a_short_data_atom() {
    let name = put(b"\xa9nam", &put(b"data", &[0, 0, 0, 1]));
    let mut meta = vec![0u8; 4];
    meta.extend_from_slice(&put(b"ilst", &name));
    let moov = [mvhd_secs(3), put(b"udta", &put(b"meta", &meta))].concat();
    assert!(matches!(read(&put(b"moov", &moov)), Err(Fail::Bad(_))));
}

/// 태그를 넣지 않은 파일은 `None`이다(정보 넣기를 끈 파일).
#[test]
fn read_tags_none_without_udta() {
    assert_eq!(read(PD).unwrap(), None);
    let moov = put(b"moov", &mvhd_secs(3));
    assert_eq!(read(&moov).unwrap(), None);
}

/// 길이는 태그가 없는 파일에서도 읽는다: 정보 넣기를 끈 녹화가 그렇다. `udta`가 이상해도 상관없다.
#[test]
fn read_duration_does_not_need_tags() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.mp4");
    let duration = |b: &[u8]| {
        std::fs::write(&path, b).unwrap();
        read_duration(&path)
    };
    let flat = include_bytes!("../../../../testdata/hls/full2_flat.mp4");
    let secs = duration(flat).unwrap().unwrap();
    assert!((secs - 0.166).abs() < 1e-9, "{secs}");
    let odd = [mvhd_secs(3), put(b"udta", &vec![0u8; (4 << 20) + 1])].concat();
    assert_eq!(duration(&put(b"moov", &odd)).unwrap(), Some(3.0));
    assert_eq!(duration(&put(b"moov", &mvhd_secs(0))).unwrap(), None);
    // 길이 상자가 맨 앞이 아니어도, 아예 없어도 된다
    let late = [put(b"free", &[0u8; 8]), mvhd_secs(4)].concat();
    assert_eq!(duration(&put(b"moov", &late)).unwrap(), Some(4.0));
    let none = put(b"free", &[0u8; 8]);
    assert_eq!(duration(&put(b"moov", &none)).unwrap(), None);
    assert_eq!(duration(&put(b"moov", &[])).unwrap(), None);
    for broken in [&b"not an mp4 file at all"[..], &[]] {
        let e = duration(broken).unwrap_err();
        assert_eq!(e.kind(), std::io::ErrorKind::InvalidData);
    }
    std::fs::remove_file(&path).unwrap();
    let e = read_duration(&path).unwrap_err();
    assert_eq!(e.kind(), std::io::ErrorKind::NotFound);
}

/// 다른 프로그램이 넣은 긴 글은 4 KiB에서 자르고, 너무 큰 `udta`는 읽지 않는다. 모르는 길이는 없는 것이다.
#[test]
fn read_tags_caps_what_it_reads() {
    let text = |s: &str| {
        let item = atom(b"\xa9nam", TYPE_UTF8, s.as_bytes());
        let meta = [vec![0u8; 4], bx(b"ilst", &item)].concat();
        put(b"moov", &bx(b"udta", &bx(b"meta", &meta)))
    };
    let t = read(&text(&"가".repeat(3000))).unwrap().unwrap();
    assert_eq!(t.title.unwrap().len(), 4095);
    assert_eq!(t.duration_secs, None);
    let big = put(b"moov", &put(b"udta", &vec![0u8; (4 << 20) + 1]));
    assert!(read(&big).is_err());
    let mut v1 = vec![0u8; 112];
    v1[0] = 1;
    v1[20..24].copy_from_slice(&10u32.to_be_bytes());
    v1[24..32].copy_from_slice(&25u64.to_be_bytes());
    assert_eq!(mvhd_duration(&v1), Some(2.5));
    v1[24..32].fill(0xff);
    assert_eq!(mvhd_duration(&v1), None);
}

/// 읽기 결과의 `Debug`는 무엇이 있는지만 보인다.
#[test]
fn read_tags_debug_shows_presence_only() {
    let t = ReadTags {
        title: Some("비밀 제목".into()),
        duration_secs: Some(1.0),
        ..ReadTags::default()
    };
    assert_eq!(
        format!("{t:?}"),
        "ReadTags { source: false, title: true, day: false, channel_name: false, duration_secs: true }"
    );
}

/// 자식이 부모를 넘으면 파일 안이어도 거부한다. 부모의 끝과 같으면 받는다.
#[test]
fn a_box_must_end_inside_its_parent() {
    let mut b = vec![0u8; 40];
    b[8..12].copy_from_slice(&16u32.to_be_bytes());
    let end = |b: &[u8]| box_at(&mut SliceSrc(b), 8, 24).map(|f| f.end).ok();
    assert_eq!(end(&b), Some(24));
    b[11] = 17;
    assert_eq!(end(&b), None);
}

/// 파일 끝에서 찾을 때 `moov`의 머리가 1 MiB씩 읽는 경계에 걸쳐도 놓치지 않는다. 읽은 곳을 되풀이해 읽지 않는다.
#[test]
fn moov_head_across_a_tail_chunk_boundary_is_found() {
    for k in 0..=20u64 {
        let size = TAIL_CHUNK + k;
        let len = 5 * TAIL_CHUNK;
        let mut head = (size as u32).to_be_bytes().to_vec();
        head.extend_from_slice(b"moov");
        head.extend_from_slice(&mvhd_secs(1));
        let mut src = Holes::new(len, vec![(len - size, head)]);
        let f = moov_at_end(&mut src).unwrap().unwrap();
        assert_eq!((f.body, f.end), (len - size + 8, len), "{k}");
    }
    let mut none = Holes::new(5 * TAIL_CHUNK, Vec::new());
    assert!(moov_at_end(&mut none).unwrap().is_none());
    assert!(none.bytes < 6 * TAIL_CHUNK, "{}", none.bytes);
}

/// 제목 같은 데이터에 든 `moov` 글자를 상자로 보지 않는다.
#[test]
fn moov_text_inside_tags_is_not_a_box() {
    let text = put(b"free", b"moov moov moov moov moov moov moov");
    let moov = put(b"moov", &[mvhd_secs(1), text].concat());
    let b = [ftyp(), moov].concat();
    let f = moov_at_end(&mut SliceSrc(&b)).unwrap().unwrap();
    assert_eq!(f.body, ftyp().len() as u64 + 8);
}

/// 길이 상자가 짧아도 길이 칸까지 있으면 읽고, 상자 밖은 읽지 않는다. 눈금이 0이면 길이를 모르는 것이다.
#[test]
fn a_short_mvhd_is_read_within_its_box() {
    let mut b = [0u8; 20];
    b[12..16].copy_from_slice(&1000u32.to_be_bytes());
    b[16..20].copy_from_slice(&2500u32.to_be_bytes());
    let moov = put(b"moov", &put(b"mvhd", &b));
    let secs = read_duration_in(&mut SliceSrc(&moov)).unwrap();
    assert_eq!(secs, Some(2.5));
    b[12..16].fill(0);
    assert_eq!(mvhd_duration(&b), None);
}

/// `udta`가 둘이면 첫 것을 읽는다. 상한과 같은 크기까지 읽는다.
#[test]
fn first_udta_wins_and_the_limit_is_inclusive() {
    let named = |s: &str| {
        let t = Tags {
            name: Some(s.into()),
            ..Tags::default()
        };
        build_udta(&t, None).unwrap()
    };
    let two = put(b"moov", &[named("앞"), named("뒤")].concat());
    let t = read(&two).unwrap().unwrap();
    assert_eq!(t.title.as_deref(), Some("앞"));
    let free = put(b"free", &vec![0u8; MAX_UDTA_BYTES as usize - 8]);
    let edge = put(b"moov", &put(b"udta", &free));
    assert_eq!(read(&edge).unwrap(), Some(ReadTags::default()));
}

// ---------------------------------------------------------------------------------------------
// 장면 하나

const PD_RANGE: &[u8] = include_bytes!("../../../../testdata/vod/pd_range.mp4");
const PD_RANGE_V1: &[u8] = include_bytes!("../../../../testdata/vod/pd_range_v1.mp4");

fn saved(b: &[u8]) -> (tempfile::TempDir, std::path::PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.mp4");
    std::fs::write(&path, b).unwrap();
    (dir, path)
}

/// `moov`를 `n`개의 빈 상자 뒤, 파일 끝으로 옮긴다. 데이터 위치가 그대로이게 `moov` 자리는 `free`로 남긴다.
fn scattered(src: &[u8], n: usize) -> Vec<u8> {
    let at = be32(src) as usize;
    let moov = src[at..at + be32(&src[at..]) as usize].to_vec();
    let mut b = src.to_vec();
    b[at + 4..at + 8].copy_from_slice(b"free");
    for _ in 0..n {
        b.extend_from_slice(b"\0\0\0\x0cfree\0\0\0\0");
    }
    b.extend_from_slice(&moov);
    b
}

/// 결과는 원본의 키프레임 하나를 그대로 담은 일반 mp4다. `moov`가 앞에 있든 수많은 상자 뒤에 있든 같다.
#[test]
fn still_holds_one_keyframe_of_the_source() {
    for src in [PD_RANGE, PD_RANGE_V1] {
        let tracks = mp4::read_tracks(src);
        let video = tracks.iter().find(|t| t.handler == "vide").unwrap();
        let mut all = Vec::new();
        for (n, far) in [(0, false), (200, true)] {
            let (_dir, path) = saved(&if far { scattered(src, n) } else { src.to_vec() });
            assert_eq!(is_scattered(&path).unwrap(), far);
            let out = still(&path).unwrap();
            let kinds: Vec<_> = mp4::top_boxes(&out).into_iter().map(|t| t.0).collect();
            assert_eq!(kinds, ["ftyp", "moov", "mdat"]);
            let got = mp4::read_tracks(&out);
            assert_eq!(got.len(), 1);
            assert_eq!((got[0].handler.as_str(), got[0].samples.len()), ("vide", 1));
            assert!(got[0].samples[0].sync);
            // 12초의 1/10(1.2초) 이전의 마지막 키프레임은 첫 장면이다
            let bytes = |b: &[u8], s: &mp4::Sample| b[s.off as usize..][..s.size as usize].to_vec();
            assert_eq!(
                bytes(&out, &got[0].samples[0]),
                bytes(src, &video.samples[0])
            );
            all.push(out);
        }
        assert_eq!(all[0], all[1]);
    }
}

/// 맨 앞이 아니라 1/10 지점 이전의 마지막 키프레임을 고른다.
#[test]
fn still_skips_the_opening() {
    let mut src = PD_RANGE.to_vec();
    let stss = src.windows(4).position(|w| w == b"stss").unwrap();
    // 둘째 키프레임을 두 번째 샘플로 당긴다: 종류 4 + version·flags 4 + 개수 4 + 첫 항목 4 뒤
    src[stss + 16..stss + 20].copy_from_slice(&2u32.to_be_bytes());
    let tracks = mp4::read_tracks(&src);
    let want = tracks.iter().find(|t| t.handler == "vide").unwrap().samples[1];
    let (_dir, path) = saved(&src);
    let out = still(&path).unwrap();
    let got = mp4::read_tracks(&out)[0].samples[0];
    assert_eq!(got.size, want.size);
    assert_eq!(
        out[got.off as usize..][..got.size as usize],
        src[want.off as usize..][..want.size as usize]
    );
}

/// 조각 구조, 소리만 있는 파일, 잘린 파일, mp4가 아닌 것에서는 장면을 만들지 않는다.
#[test]
fn still_rejects_what_it_cannot_read() {
    let audio = include_bytes!("../../../../testdata/vod/audio_cmaf_flat.m4a");
    let fragmented = include_bytes!("../../../../testdata/vod/audio_cmaf.m4a");
    for b in [
        audio.as_slice(),
        fragmented,
        &PD_RANGE[..200],
        b"<html>not a video</html>",
        b"",
    ] {
        let (_dir, path) = saved(b);
        let e = still(&path).unwrap_err();
        assert_eq!(e.kind(), io::ErrorKind::InvalidData, "{e}");
    }
}
