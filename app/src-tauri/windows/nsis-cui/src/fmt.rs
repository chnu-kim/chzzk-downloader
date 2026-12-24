//! 크기 표기와 진행 비중 계산. 앱 `formatFileSize`·`formatProgressSize`(app/src/lib/format/bytes.ts)와 같은 결과를 낸다
//! (골든 design/format/*.json을 테스트가 읽는다).

const LABELS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
const MAX_UNIT: usize = 4;
/// 정수부 상한(DC-68 (2)): 표시 값이 이것 이상이면 다음 단위로 올린다(마지막 단위 TB는 그대로).
const INT_LIMIT: u128 = 1000;

fn pow(base: u128, k: usize) -> u128 {
    base.pow(k as u32)
}

fn unit_of(v: u128, base: u128) -> usize {
    let mut k = 0;
    while k < MAX_UNIT && v >= pow(base, k + 1) {
        k += 1;
    }
    k
}

/// 단위 k(≥ 1)에서 소수 d자리까지 정수로 든 표시 값(`12.34` → 1234). 셸 `crate::format::scaled`의 거울:
/// 1000 진법은 반올림, 1024 진법(Windows)은 탐색기식 두 단계 자르기 `floor(floor(v / base^(k−1)) × 10^d / base)`
/// (DC-68 (3), ADR-0006 개정 2026-12-19)
fn scaled(v: u128, k: usize, d: u32, base: u128) -> u128 {
    let ten = 10u128.pow(d);
    if base == 1024 {
        v / pow(base, k - 1) * ten / base
    } else {
        let den = pow(base, k);
        (2 * v * ten + den) / (2 * den)
    }
}

/// 단위 k에서 표시 값의 정수부(소수 1자리로 잰다). k = 0은 바이트 그대로.
fn int_part(v: u128, k: usize, base: u128) -> u128 {
    if k == 0 {
        v
    } else {
        scaled(v, k, 1, base) / 10
    }
}

fn with_decimals(r: u128, d: u32) -> String {
    if d == 0 {
        return r.to_string();
    }
    let unit = 10u128.pow(d);
    format!("{}.{:0width$}", r / unit, r % unit, width = d as usize)
}

/// 유효숫자 3자리(48.6MB, 120GB, 999B). 표시 정수부가 1000 이상이면 다음 단위로 올린다
/// (999.5KB → 1.00MB, 1024 진법 1000~1023 → `0.xx`, DC-68 (2))
pub fn file_size(bytes: u64, base: u32) -> String {
    let v = bytes as u128;
    let base = base as u128;
    let mut k = unit_of(v, base);
    loop {
        if k == 0 {
            if v < INT_LIMIT {
                return format!("{v}B");
            }
            k = 1;
            continue;
        }
        // 소수 2자리(10 미만) → 1자리(100 미만) → 0자리 순으로 3자리에 맞는 첫 표기를 고른다
        let mut text = None;
        for d in [2u32, 1, 0] {
            let r = scaled(v, k, d, base);
            if r < 1000 {
                text = Some(with_decimals(r, d));
                break;
            }
            if d == 0 && (r < INT_LIMIT || k == MAX_UNIT) {
                text = Some(with_decimals(r, 0));
            }
        }
        match text {
            Some(t) => return format!("{t}{}", LABELS[k]),
            None => k += 1,
        }
    }
}

/// 소수 1자리 고정 표기의 단위 번호: 표시 정수부가 1000 이상이면 올린다.
fn fixed_unit(v: u128, base: u128) -> usize {
    let mut k = unit_of(v, base);
    while k < MAX_UNIT && int_part(v, k, base) >= INT_LIMIT {
        k += 1;
    }
    k
}

/// 소수 자릿수: 단위를 정한 값의 정수부가 0이면 2자리(1024 진법에서 올라간 `0.xx`), 아니면 1자리(DC-68 (2)).
fn fixed_decimals(basis: u128, k: usize, base: u128) -> u32 {
    if k > 0 && int_part(basis, k, base) == 0 {
        2
    } else {
        1
    }
}

fn fixed_text(v: u128, k: usize, d: u32, base: u128) -> String {
    if k == 0 {
        return format!("{v}B");
    }
    format!("{}{}", with_decimals(scaled(v, k, d, base), d), LABELS[k])
}

/// 받은 양 / 전체: 같은 단위, 소수 1자리(0.8MB / 1.6MB). 단위를 정한 값의 정수부가 0이면 둘 다 2자리
pub fn progress_size(received: u64, total: Option<u64>, base: u32) -> (String, Option<String>) {
    let r = received as u128;
    let base = base as u128;
    let t = total.map(|t| t as u128);
    let basis = match t {
        Some(t) if t > r => t,
        _ => r,
    };
    let k = fixed_unit(basis, base);
    let d = fixed_decimals(basis, k, base);
    (
        fixed_text(r, k, d, base),
        t.map(|t| fixed_text(t, k, d, base)),
    )
}

/// 낭독용 단위 풀이(content §7): "48.6MB" → "48.6메가바이트"
pub fn spoken_size(s: &str) -> String {
    const SPOKEN: [(&str, &str); 5] = [
        ("TB", "테라바이트"),
        ("GB", "기가바이트"),
        ("MB", "메가바이트"),
        ("KB", "킬로바이트"),
        ("B", "바이트"),
    ];
    for (u, w) in SPOKEN {
        if let Some(n) = s.strip_suffix(u) {
            return format!("{n}{w}");
        }
    }
    s.to_string()
}

/// 거치는 단계만 비중을 합해 0~100으로 정규화한 구간. 반환: 단계 id → (시작, 끝)
pub fn normalize(stages: &[(&str, f64)]) -> Vec<(String, f64, f64)> {
    let sum: f64 = stages.iter().map(|s| s.1.max(0.0)).sum();
    let mut out = Vec::new();
    let mut acc = 0.0;
    for (id, w) in stages {
        let w = if sum > 0.0 {
            w.max(0.0) / sum * 100.0
        } else {
            0.0
        };
        out.push((id.to_string(), acc, acc + w));
        acc += w;
    }
    out
}

/// 진행 값(0~100) → 보이는 퍼센트: 내림, 끝나기 전에는 99를 넘지 않는다
pub fn shown_percent(v: f64, complete: bool) -> u32 {
    if complete {
        return 100;
    }
    (v.max(0.0).floor() as u32).min(99)
}

/// 보고 글의 경로에서 사용자 폴더를 %USERPROFILE%로 바꾼다
pub fn mask_profile(text: &str, profile: &str) -> String {
    if profile.len() < 3 {
        return text.to_string();
    }
    let lower = text.to_lowercase();
    let pl = profile.to_lowercase();
    let mut out = String::new();
    let mut i = 0;
    while let Some(pos) = lower[i..].find(&pl) {
        out.push_str(&text[i..i + pos]);
        out.push_str("%USERPROFILE%");
        i += pos + pl.len();
    }
    out.push_str(&text[i..]);
    out
}

/// 가운데 줄임: 폭에 맞지 않으면 가운데를 "…"로 바꾼다. 끝(마지막 폴더 이름)을 앞보다 두 배 남긴다.
/// DT_PATH_ELLIPSIS는 마지막 \ 뒤를 줄이지 않아 긴 폴더 이름의 끝 글자가 칸 밖에서 잘렸다(r2 light-12)
pub fn middle_ellipsis(text: &str, width: i32, measure: &mut dyn FnMut(&str) -> i32) -> String {
    if measure(text) <= width {
        return text.to_string();
    }
    let cs: Vec<char> = text.chars().collect();
    let n = cs.len();
    for keep in (1..n).rev() {
        let head = keep / 3;
        let tail = keep - head;
        let cand: String = cs[..head]
            .iter()
            .chain(core::iter::once(&'…'))
            .chain(cs[n - tail..].iter())
            .collect();
        if measure(&cand) <= width {
            return cand;
        }
    }
    "…".to_string()
}

/// 한국어 줄바꿈: 공백에서만 끊는다(CSS keep-all). measure는 글자 폭(px)
pub fn wrap_keep_all(text: &str, width: i32, measure: &mut dyn FnMut(&str) -> i32) -> Vec<String> {
    let mut lines = Vec::new();
    for para in text.split('\n') {
        let words: Vec<&str> = para.split(' ').collect();
        let mut cur = String::new();
        for w in words {
            let cand = if cur.is_empty() {
                w.to_string()
            } else {
                format!("{cur} {w}")
            };
            if cur.is_empty() || measure(&cand) <= width {
                cur = cand;
            } else {
                lines.push(core::mem::take(&mut cur));
                cur = w.to_string();
            }
        }
        lines.push(cur);
    }
    lines
}

/// 문자열 치환 {key}
pub fn fill(template: &str, pairs: &[(&str, &str)]) -> String {
    let mut s = template.to_string();
    for (k, v) in pairs {
        s = s.replace(&format!("{{{k}}}"), v);
    }
    s
}

/// 경과 시간(초) → "40초"·"1분"·"1분 10초". 진행 화면 경과 줄의 {elapsed}(결정 29, 움직임 끔)
pub fn elapsed(secs: u64) -> String {
    let (m, s) = (secs / 60, secs % 60);
    match (m, s) {
        (0, s) => format!("{s}초"),
        (m, 0) => format!("{m}분"),
        (m, s) => format!("{m}분 {s}초"),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn middle_ellipsis_fits_and_keeps_tail() {
        // 글자 하나 = 1px로 잰다
        let mut m = |t: &str| t.chars().count() as i32;
        assert_eq!(super::middle_ellipsis("C:\\a\\b", 20, &mut m), "C:\\a\\b");
        let long = "설치 폴더: C:\\Users\\someone\\AppData\\Local\\very-long-folder-name-10";
        let out = super::middle_ellipsis(long, 30, &mut m);
        assert!(out.chars().count() <= 30, "{out}");
        assert!(out.contains('…'));
        assert!(out.ends_with("name-10"), "{out}");
        assert!(out.starts_with("설치 폴더"), "{out}");
    }

    use super::*;

    fn golden(name: &str) -> String {
        let p = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../design/format/");
        std::fs::read_to_string(format!("{p}{name}")).expect("골든 파일")
    }

    /// 골든 한 줄: {"name": …, "args": [..], "out": ..}
    fn cases(src: &str) -> Vec<(Vec<String>, String)> {
        let mut v = Vec::new();
        for line in src.lines() {
            let line = line.trim();
            let Some(a) = line.find("\"args\": [") else {
                continue;
            };
            let rest = &line[a + 9..];
            let end = rest.find(']').unwrap();
            let args = rest[..end]
                .split(',')
                .map(|s| s.trim().to_string())
                .collect();
            let o = rest.find("\"out\": ").unwrap();
            let out = rest[o + 7..]
                .trim_end_matches(',')
                .trim_end_matches('}')
                .trim()
                .to_string();
            v.push((args, out));
        }
        v
    }

    #[test]
    fn file_size_golden() {
        let src = golden("file-size.json");
        let cs = cases(&src);
        assert!(cs.len() >= 10);
        for (args, out) in cs {
            let n: f64 = args[0].parse().unwrap();
            let base: u32 = args[1].parse().unwrap();
            let bytes = if n.is_finite() && n > 0.0 {
                n.floor() as u64
            } else {
                0
            };
            assert_eq!(format!("\"{}\"", file_size(bytes, base)), out, "{args:?}");
        }
    }

    #[test]
    fn progress_size_golden() {
        let src = golden("progress-size.json");
        let cs = cases(&src);
        assert!(cs.len() >= 5);
        for (args, out) in cs {
            let r: u64 = args[0].parse::<f64>().unwrap() as u64;
            let t: Option<u64> = if args[1] == "null" {
                None
            } else {
                Some(args[1].parse::<f64>().unwrap() as u64)
            };
            let base: u32 = args[2].parse().unwrap();
            let (a, b) = progress_size(r, t, base);
            let want_r = out
                .split("\"received\": \"")
                .nth(1)
                .unwrap()
                .split('"')
                .next()
                .unwrap()
                .to_string();
            assert_eq!(a, want_r, "{args:?}");
            match b {
                Some(b) => assert!(
                    out.contains(&format!("\"total\": \"{b}\"")),
                    "{args:?} {out}"
                ),
                None => assert!(out.contains("\"total\": null"), "{args:?}"),
            }
        }
    }

    #[test]
    fn installer_examples() {
        // 두 단계 자르기: floor(50_960_000 / 1024) = 49_765KiB → 49_765 × 10 / 1024 = 485.98 → 48.5(반올림이던 때는 48.6)
        assert_eq!(file_size(50_960_000, 1024), "48.5MB");
        assert_eq!(file_size(128_849_018_880, 1024), "120GB");
        assert_eq!(spoken_size("1.6MB"), "1.6메가바이트");
    }

    #[test]
    fn normalize_skips_and_sums() {
        let n = normalize(&[("copy", 40.0), ("shortcut", 3.0), ("finish", 5.0)]);
        assert_eq!(n.len(), 3);
        assert!((n[2].2 - 100.0).abs() < 1e-9);
        assert!((n[0].2 - 40.0 / 48.0 * 100.0).abs() < 1e-9);
        assert_eq!(shown_percent(99.9, false), 99);
        assert_eq!(shown_percent(100.0, false), 99);
        assert_eq!(shown_percent(100.0, true), 100);
        assert_eq!(shown_percent(58.7, false), 58);
    }

    #[test]
    fn wrap_keeps_words() {
        let mut m = |s: &str| s.chars().count() as i32 * 10;
        let l = wrap_keep_all("가나 다라마 바사", 50, &mut m);
        assert_eq!(l, vec!["가나", "다라마", "바사"]);
        let l = wrap_keep_all("가나 다\n라", 100, &mut m);
        assert_eq!(l, vec!["가나 다", "라"]);
    }

    #[test]
    fn mask_user_profile() {
        assert_eq!(
            mask_profile("C:\\Users\\Kim\\AppData\\x", "C:\\Users\\kim"),
            "%USERPROFILE%\\AppData\\x"
        );
    }

    #[test]
    fn fill_template() {
        assert_eq!(
            fill("버전 {version}", &[("version", "0.16.1")]),
            "버전 0.16.1"
        );
    }

    #[test]
    fn elapsed_text() {
        assert_eq!(elapsed(10), "10초");
        assert_eq!(elapsed(50), "50초");
        assert_eq!(elapsed(60), "1분");
        assert_eq!(elapsed(70), "1분 10초");
        assert_eq!(elapsed(750), "12분 30초");
    }
}
