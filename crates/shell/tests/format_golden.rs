//! `chzzk_shell::format`을 `design/format/*.json` 골든으로 검사한다.
//! TS(`app/src/lib/format/format.test.ts`)가 같은 파일을 읽는다. 기대값은 손으로 계산해 JSON에 있고
//! 두 구현이 독립적으로 맞춘다. 알 수 없는 `fn`은 panic이다(JSON에 케이스만 늘고 함수가 빠지는 일을 막는다).

use std::fs;
use std::path::PathBuf;

use chzzk_shell::format::*;
use serde_json::{Value, json};

fn golden_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../design/format")
}

fn base(v: &Value) -> SizeBase {
    SizeBase::from_number(v.as_u64().expect("진법은 숫자")).expect("진법은 1000 또는 1024")
}

fn wall(v: &Value) -> Wall {
    let n = |k: &str| v[k].as_i64().unwrap_or_else(|| panic!("Wall.{k}"));
    Wall {
        y: n("y"),
        mo: n("mo"),
        d: n("d"),
        h: n("h"),
        mi: n("mi"),
    }
}

fn wall_json(w: Wall) -> Value {
    json!({"y": w.y, "mo": w.mo, "d": w.d, "h": w.h, "mi": w.mi})
}

fn u(v: &Value) -> u64 {
    v.as_u64()
        .unwrap_or_else(|| panic!("음이 아닌 정수여야 한다: {v}"))
}

fn secs(v: &Value) -> Option<u64> {
    if v.is_null() { None } else { Some(u(v)) }
}

fn s(x: String) -> Value {
    Value::String(x)
}

/// 함수 이름 → 호출. 알 수 없으면 panic.
fn call(name: &str, a: &[Value]) -> Value {
    match name {
        "formatFileSize" => s(format_file_size(u(&a[0]), base(&a[1]))),
        "formatProgressSize" => {
            let (r, t) = format_progress_size(
                u(&a[0]),
                if a[1].is_null() { None } else { Some(u(&a[1])) },
                base(&a[2]),
            );
            json!({"received": r, "total": t})
        }
        "formatEstimate" => s(format_estimate(u(&a[0]), base(&a[1]))),
        "formatSpeed" => s(format_speed(u(&a[0]), base(&a[1]))),
        "formatPercent" => s(format_percent(
            u(&a[0]),
            u(&a[1]),
            a[2].as_bool().expect("complete"),
        )),
        "formatRemaining" => s(format_remaining(secs(&a[0]))),
        "formatElapsed" => s(format_elapsed(u(&a[0]))),
        "formatDaysAgo" => s(format_days_ago(u(&a[0]))),
        "formatSpan" => s(format_span(u(&a[0]))),
        "formatClock" => s(format_clock(u(&a[0]))),
        "formatMmss" => s(format_mmss(u(&a[0]))),
        "formatCount" => s(format_count(u(&a[0]))),
        "formatDate" => s(format_date(wall(&a[0]))),
        "formatDateTime" => s(format_date_time(wall(&a[0]))),
        "formatWhen" => s(format_when(wall(&a[0]), wall(&a[1]))),
        "formatAgo" => s(format_ago(
            a[0].as_i64().expect("unix"),
            a[1].as_i64().expect("now"),
        )),
        "parseClock" => match a[0].as_str().and_then(parse_clock) {
            Some(ms) => json!(ms),
            None => Value::Null,
        },
        "parseKstWall" => match a[0].as_str().and_then(parse_kst_wall) {
            Some(w) => wall_json(w),
            None => Value::Null,
        },
        "wallOf" => wall_json(wall_of(
            a[0].as_i64().expect("unix"),
            a[1].as_i64().expect("offset"),
        )),
        "formatSpokenPercent" => s(format_spoken_percent(u(&a[0]))),
        "formatSpokenSize" => s(format_spoken_size(u(&a[0]), base(&a[1]))),
        "formatSpokenSpeed" => s(format_spoken_speed(u(&a[0]), base(&a[1]))),
        "formatSpokenRemaining" => s(format_spoken_remaining(secs(&a[0]))),
        other => panic!("골든에 있는데 Rust 거울이 없는 함수: {other}"),
    }
}

fn run_cases(file: &str, name: &str, cases: &Value, count: &mut usize) {
    for c in cases
        .as_array()
        .unwrap_or_else(|| panic!("{file}: cases 배열"))
    {
        let args = c["args"]
            .as_array()
            .unwrap_or_else(|| panic!("{file}: args 배열"));
        let got = call(name, args);
        assert_eq!(
            got, c["out"],
            "{file} {name}: {} args={:?}",
            c["name"], args
        );
        *count += 1;
    }
}

#[test]
fn golden_files_match() {
    let mut files: Vec<_> = fs::read_dir(golden_dir())
        .expect("design/format")
        .map(|e| e.expect("항목").path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .collect();
    files.sort();
    assert!(files.len() >= 16, "골든 파일이 줄었다: {}", files.len());

    let mut count = 0;
    for path in &files {
        let file = path
            .file_name()
            .expect("이름")
            .to_string_lossy()
            .into_owned();
        let v: Value =
            serde_json::from_str(&fs::read_to_string(path).expect("읽기")).expect("JSON");
        if let Some(fns) = v.get("fns") {
            for (name, cases) in fns.as_object().expect("fns 객체") {
                run_cases(&file, name, cases, &mut count);
            }
        } else {
            let name = v["fn"]
                .as_str()
                .unwrap_or_else(|| panic!("{file}: fn 없음"));
            let cases = &v["cases"];
            assert!(
                cases.as_array().is_some_and(|c| c.len() >= 8),
                "{file}: 케이스 8개 이상"
            );
            run_cases(&file, name, cases, &mut count);
        }
    }
    assert!(count >= 150, "검사한 케이스가 적다: {count}");
}

#[test]
fn os_base_and_constants() {
    use chzzk_shell::dto::OsDto;
    assert_eq!(size_base_of(OsDto::Windows), SizeBase::Binary);
    assert_eq!(size_base_of(OsDto::Macos), SizeBase::Decimal);
    assert_eq!(size_base_of(OsDto::Linux), SizeBase::Decimal);
    assert_eq!(UNIT_GAP, "");
    // DC-68 (3): Windows는 탐색기식 두 단계 자르기(ADR-0006 개정 2026-12-19)
    assert_eq!(WINDOWS_ROUNDING, Rounding::TwoStepFloor);
}

/// 결정적 의사 난수(xorshift64*). 성질 시험의 값을 실행마다 같게 한다
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
}

/// 성질 시험 값: 0~2⁴⁴ 무작위 + 경계(단위 1000·1023·1024배 ±1, 두 자르기 모형이 갈리는 값). 합쳐 1만 개 이상
fn property_values() -> Vec<u64> {
    let mut v = Vec::new();
    for k in 0..=4u32 {
        for base in [1000u64, 1024] {
            let p = base.pow(k);
            for m in [1u64, 999, 1000, 1010, 1023, 1024] {
                let x = m * p;
                v.extend([x.saturating_sub(1), x, x + 1]);
            }
        }
    }
    // 정확한 몫 내림과 두 단계 자르기가 갈리는 값(E3 디스크 할당 크기 꼴): 한 단위 아래 몫은 같고 나머지만 다르다
    v.extend([2_652_142_305, 2_652_143_616, 1_048_064, 1_073_741_823]);
    let mut r = Rng(0x9E37_79B9_7F4A_7C15);
    while v.len() < 10_000 {
        v.push(r.next() % (1u64 << 44));
    }
    v
}

/// R68-2(정수부 ≤ 999, TB 제외)·R68-6(단위 글자 B·KB·MB·GB·TB, 공백 0)·R68-7(구분자 0)
fn assert_shape(s: &str, ctx: &str) {
    assert!(
        !s.contains(' ') && !s.contains(','),
        "{ctx}: 공백·구분자 '{s}'"
    );
    let unit_at = s
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or_else(|| panic!("{ctx}: 단위 없음 '{s}'"));
    let (num, unit) = s.split_at(unit_at);
    let unit = unit.trim_end_matches("/s");
    assert!(
        ["B", "KB", "MB", "GB", "TB"].contains(&unit),
        "{ctx}: 단위 '{s}'"
    );
    let int = num.split('.').next().unwrap_or("");
    assert!(
        !int.is_empty() && int.chars().all(|c| c.is_ascii_digit()),
        "{ctx}: 숫자 '{s}'"
    );
    if unit != "TB" {
        assert!(int.len() <= 3, "{ctx}: 정수부 네 자리 '{s}'");
    }
}

#[test]
fn property_integer_part_unit_and_no_separator() {
    let vals = property_values();
    assert!(vals.len() >= 10_000);
    for base in [SizeBase::Decimal, SizeBase::Binary] {
        for &x in &vals {
            let ctx = format!("{x} {base:?}");
            assert_shape(&format_file_size(x, base), &ctx);
            assert_shape(&format_speed(x, base), &ctx);
            assert_shape(format_estimate(x, base).trim_start_matches("약 "), &ctx);
            let (r, t) = format_progress_size(x / 2, Some(x), base);
            assert_shape(&r, &ctx);
            assert_shape(&t.expect("전체"), &ctx);
            // 낭독도 같은 숫자 규칙(단위만 한글)
            let sp = format_spoken_size(x, base);
            let int: String = sp.chars().take_while(|c| c.is_ascii_digit()).collect();
            assert!(
                sp.contains("테라") || int.len() <= 3,
                "{ctx}: 낭독 정수부 '{sp}'"
            );
        }
    }
}
