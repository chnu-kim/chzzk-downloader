//! 진행 막대 보간과 불확정 단계(결정 29·30). GUI에서 떼어 낸 순수 상태라 시간을 초(f64)로 받아 시험한다.
//!
//! 규칙(결정 30, Win32 Progress Bars "must not advance if no progress"·"Don't back up"·"Don't let … go to 100 percent"):
//! - 보이는 값 ≤ 실제 값: 보간은 이전 보이는 값에서 실제 값까지만 간다(앞질러 가지 않는다).
//! - 실제 값이 멈추면 막대도 멈춘다: 새 실제 값이 없으면 목표에 닿은 뒤 그대로다(시간으로 밀어 올리지 않는다).
//! - 뒤로 가지 않는다: 실제 값이 줄면 무시한다.
//! - 끝나기 전 100 금지: 끝(`complete`) 전에는 목표가 99.9를 넘지 않고, 퍼센트는 99에서 멈춘다.
//! - 99 정체 없음: 마지막 구간은 진짜 단계(`finish`)라 99는 그 단계의 끝에서만 보인다(설치기 Plan이 정한다).

/// 보간 시간(M5, 250ms)
pub const INTERP_SECS: f64 = 0.25;

/// 불확정 막대 한 바퀴(초). Fluent ProgressBar 불확정 움직임과 비슷한 2초
pub const SWEEP_SECS: f64 = 2.0;

/// 끝을 모르는 단계(결정 29). 진행 값을 줄 수 없는 바깥 프로그램 실행만 넣는다:
/// WebView2 설치(부트스트래퍼)와 옛 MSI 지우기(msiexec /x /passive를 ExecWait로 기다린다)
pub fn indeterminate(stage: &str) -> bool {
    matches!(stage, "wv2-install" | "msi")
}

/// 단계 구간(plan: 정규화한 id → (시작, 끝))과 단계 안 비율로 실제 값(0~100)을 낸다.
/// 계획에 없는 단계면 `prev`를 그대로 돌려준다(값을 지어내지 않는다)
pub fn actual(
    plan: &[(String, f64, f64)],
    stage: &str,
    frac: f64,
    complete: bool,
    prev: f64,
) -> f64 {
    if complete {
        return 100.0;
    }
    match plan.iter().find(|p| p.0 == stage) {
        Some((_, a, b)) => (a + (b - a) * frac.clamp(0.0, 1.0)).min(99.9),
        None => prev.min(99.9),
    }
}

#[derive(Clone, Debug, Default)]
pub struct Interp {
    /// 받은 가장 큰 실제 값(= 보간 목표)
    pub target: f64,
    /// 지금 보이는 값
    pub shown: f64,
    from: f64,
    t0: Option<f64>,
    complete: bool,
}

impl Interp {
    /// 실제 값을 알린다. `anim`이 꺼져 있으면 바로 그 값으로 간다
    pub fn set_actual(&mut self, actual: f64, complete: bool, now: f64, anim: bool) {
        let actual = if complete { 100.0 } else { actual.min(99.9) };
        self.complete = complete;
        if actual > self.target {
            self.from = self.shown;
            self.target = actual;
            if anim {
                self.t0 = Some(now);
            } else {
                self.t0 = None;
                self.shown = actual;
            }
        }
    }

    /// 지금 보이는 값에 막대를 세운다(복사 단계 [취소] 뒤 '취소하는 중'). 진행 중인 보간을 멈추고 목표를
    /// 보이는 값으로 내려, 이후 `set_actual`을 부르지 않는 한 막대와 퍼센트가 더 오르지 않는다.
    /// 보이는 값은 줄지 않는다(뒤로 가지 않음, 결정 30)
    pub fn freeze(&mut self) {
        self.t0 = None;
        self.from = self.shown;
        self.target = self.shown;
    }
    /// 시간을 나아가게 한다. 보간 중이면 true(타이머를 더 돌린다)
    pub fn step(&mut self, now: f64) -> bool {
        let Some(t0) = self.t0 else {
            return false;
        };
        let t = ((now - t0) / INTERP_SECS).clamp(0.0, 1.0);
        let v = self.from + (self.target - self.from) * t;
        // 시계가 뒤로 가도 보이는 값은 줄지 않는다
        self.shown = v.max(self.shown).min(self.target);
        if t >= 1.0 {
            self.t0 = None;
            self.shown = self.target;
            false
        } else {
            true
        }
    }

    /// 보이는 퍼센트(내림, 끝나고 보간도 끝난 뒤에만 100)
    pub fn percent(&self) -> u32 {
        crate::fmt::shown_percent(self.shown, self.complete && self.t0.is_none())
    }
}

/// 불확정 막대 조각의 [왼쪽, 오른쪽](막대 폭 w 기준, 막대 밖은 잘라 낸다). 조각 폭은 막대의 40%,
/// 왼쪽 밖에서 들어와 오른쪽 밖으로 나간다(한 바퀴 SWEEP_SECS). 보이는 부분이 없으면 None
pub fn sweep(elapsed: f64, w: f64) -> Option<(f64, f64)> {
    if w <= 0.0 {
        return None;
    }
    let seg = w * 0.4;
    let phase = (elapsed.max(0.0) / SWEEP_SECS).fract();
    let x = -seg + (w + seg) * phase;
    let (l, r) = (x.max(0.0), (x + seg).min(w));
    (r > l).then_some((l, r))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fmt::normalize;

    fn plan() -> Vec<(String, f64, f64)> {
        normalize(&[
            ("wv2-get", 10.0),
            ("wv2-install", 30.0),
            ("copy", 40.0),
            ("shortcut", 3.0),
            ("finish", 5.0),
        ])
    }

    /// 16ms 틱으로 `secs`초를 돌린다. 매 틱 불변식(보이는 값 ≤ 실제, 뒤로 안 감)을 본다
    fn run(i: &mut Interp, now: &mut f64, secs: f64, actual: f64) {
        let end = *now + secs;
        let mut last = i.shown;
        while *now < end {
            *now += 0.016;
            i.step(*now);
            assert!(
                i.shown <= actual + 1e-9,
                "보이는 값 {} > 실제 {}",
                i.shown,
                actual
            );
            assert!(i.shown >= last - 1e-9, "뒤로 감: {} → {}", last, i.shown);
            last = i.shown;
        }
    }

    #[test]
    fn stall_freezes_bar() {
        // 정체 구간 주입: 복사가 37%에서 30초 동안 멈춘다
        let p = plan();
        let (mut i, mut now) = (Interp::default(), 0.0);
        let a = actual(&p, "copy", 0.37, false, 0.0);
        i.set_actual(a, false, now, true);
        run(&mut i, &mut now, 1.0, a);
        let frozen = i.shown;
        assert!((frozen - a).abs() < 1e-9, "목표에 닿는다");
        // 30초 동안 새 값 없음 → 막대도, 퍼센트도 그대로
        let pct = i.percent();
        run(&mut i, &mut now, 30.0, a);
        assert_eq!(i.shown, frozen);
        assert_eq!(i.percent(), pct);
        // 같은 값이 다시 와도(파일 크기 그대로) 움직이지 않는다
        i.set_actual(a, false, now, true);
        run(&mut i, &mut now, 5.0, a);
        assert_eq!(i.shown, frozen);
    }

    #[test]
    fn freeze_stops_mid_interp() {
        // 보간 도중 취소: 그 자리에 서고, 시간이 흘러도 오르지 않는다(v19 리뷰 progress/copy-cancel/bar-advances-while-cancelling)
        let p = plan();
        let (mut i, mut now) = (Interp::default(), 0.0);
        let a = actual(&p, "copy", 0.6, false, 0.0);
        i.set_actual(a, false, now, true);
        run(&mut i, &mut now, 0.1, a);
        let at = i.shown;
        assert!(at < a, "보간 도중");
        i.freeze();
        let pct = i.percent();
        run(&mut i, &mut now, 5.0, at);
        assert_eq!(i.shown, at);
        assert_eq!(i.percent(), pct);
        assert_eq!(i.target, at);
    }
    #[test]
    fn never_backs_up() {
        let p = plan();
        let (mut i, mut now) = (Interp::default(), 0.0);
        let hi = actual(&p, "copy", 0.8, false, 0.0);
        i.set_actual(hi, false, now, true);
        run(&mut i, &mut now, 0.1, hi);
        let mid = i.shown;
        // 실제 값이 줄어든다(단계 되감김·파일 크기 일시 감소)
        let lo = actual(&p, "copy", 0.2, false, hi);
        i.set_actual(lo, false, now, true);
        assert_eq!(i.target, hi, "목표는 줄지 않는다");
        run(&mut i, &mut now, 1.0, hi);
        assert!(i.shown >= mid);
        // 계획에 없는 단계는 값을 바꾸지 않는다
        assert_eq!(actual(&p, "close-app", 0.5, false, hi), hi);
    }

    #[test]
    fn no_hundred_before_complete() {
        let p = plan();
        let (mut i, mut now) = (Interp::default(), 0.0);
        // 마지막 단계 끝까지 와도 끝 신호 전에는 99
        let a = actual(&p, "finish", 1.0, false, 0.0);
        assert!(a <= 99.9);
        i.set_actual(a, false, now, true);
        run(&mut i, &mut now, 1.0, a);
        assert_eq!(i.percent(), 99);
        // 끝 신호: 보간이 끝난 뒤에만 100
        i.set_actual(0.0, true, now, true);
        now += 0.016;
        i.step(now);
        assert!(i.percent() < 100, "보간 중에는 100이 아니다");
        run(&mut i, &mut now, 1.0, 100.0);
        assert_eq!(i.percent(), 100);
    }

    #[test]
    fn last_stretch_follows_real_stage() {
        // 99는 finish 단계의 끝에서만 보인다: shortcut이 끝난 자리는 아직 99 아래
        let p = plan();
        let after_shortcut = actual(&p, "shortcut", 1.0, false, 0.0);
        assert!(after_shortcut.floor() < 99.0, "{after_shortcut}");
        let finish_start = actual(&p, "finish", 0.0, false, 0.0);
        assert!((finish_start - after_shortcut).abs() < 1e-9);
    }

    #[test]
    fn no_anim_jumps_without_overshoot() {
        let p = plan();
        let (mut i, now) = (Interp::default(), 0.0);
        let a = actual(&p, "wv2-get", 0.5, false, 0.0);
        i.set_actual(a, false, now, false);
        assert_eq!(i.shown, a);
        assert!(!i.step(now + 1.0));
        assert_eq!(i.shown, a);
    }

    #[test]
    fn stalls_and_bursts_keep_invariants() {
        // 몰렸다 멈췄다 하는 실제 값(정체 여러 번) 전 구간에서 불변식
        let p = plan();
        let (mut i, mut now) = (Interp::default(), 0.0);
        let steps: &[(&str, f64, f64)] = &[
            ("wv2-get", 0.0, 0.5),
            ("wv2-get", 0.3, 3.0),
            ("wv2-get", 0.3, 4.0), // 정체
            ("wv2-get", 1.0, 0.05),
            ("wv2-install", 0.0, 20.0), // 끝을 모르는 단계: 시작 값에서 멈춤
            ("copy", 0.1, 0.02),
            ("copy", 0.9, 0.02),
            ("copy", 0.95, 10.0), // 정체
            ("shortcut", 0.0, 0.3),
            ("finish", 0.0, 2.0),
        ];
        let mut prev = 0.0;
        for (stage, frac, hold) in steps {
            let a = actual(&p, stage, *frac, false, prev).max(prev);
            i.set_actual(a, false, now, true);
            run(&mut i, &mut now, *hold, a);
            assert!(i.percent() <= 99);
            prev = a;
        }
    }

    #[test]
    fn indeterminate_stages() {
        assert!(indeterminate("wv2-install"));
        assert!(indeterminate("msi"));
        for s in ["wv2-get", "copy", "close-app", "finish", "un-files"] {
            assert!(!indeterminate(s), "{s}");
        }
    }

    #[test]
    fn sweep_moves_and_clips() {
        let w = 400.0;
        // 시작: 왼쪽 밖이라 보이지 않는다
        assert_eq!(sweep(0.0, w), None);
        let mut last = -1.0;
        for k in 1..20 {
            let (l, r) = sweep(k as f64 * SWEEP_SECS / 20.0, w).unwrap();
            assert!((0.0..=w).contains(&l) && (0.0..=w).contains(&r) && r > l);
            assert!(r - l <= w * 0.4 + 1e-9);
            assert!(r >= last, "오른쪽으로만 간다");
            last = r;
        }
        // 한 바퀴 뒤 다시 처음
        assert_eq!(sweep(SWEEP_SECS * 3.0, w), sweep(0.0, w));
        assert_eq!(sweep(1.0, 0.0), None);
    }
}
