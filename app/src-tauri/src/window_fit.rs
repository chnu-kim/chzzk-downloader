//! 첫 창이 그 모니터의 작업 영역(작업 표시줄·Dock·메뉴 막대를 뺀 자리) 밖으로 나가지 않게 한다
//! (app.md 구현 중 변경 311, platform §2.1 크기 행).
//!
//! `tauri.conf.json`의 기본 크기 960×700(논리 px)은 배율 150%·화면 1280×800에서 물리 1440×1050이라 화면을 넘쳤다
//! (Win10 실기: 창 0,0 1306×826, 아래 [받기] 줄이 작업 표시줄에 가림). window-state가 되살린 크기·위치도 그 뒤
//! 배율이나 해상도가 바뀌었으면 같은 일이 생긴다. 그래서 setup에서(설정 창이 만들어지고 window-state가 되살린 뒤,
//! 보이기 전) 바깥 상자(제목 표시줄·테두리 포함)를 작업 영역 안으로 줄이고 옮긴다. 근거: Microsoft Learn
//! "Positioning Objects on Multiple Display Monitors"(창을 모니터의 작업 영역 안에 두고, 저장된 위치를 되살릴 때
//! 그 자리가 지금 화면 밖이면 옮긴다)·`SetWindowPlacement`가 작업 영역 좌표를 쓰는 관행.
//!
//! 계산은 물리 px 순수 함수 `fit_to_work_area`이고, 창 API는 `fit_main`만 부른다. 이미 들어가 있으면 아무것도
//! 바꾸지 않는다(macOS·Linux의 보통 화면에서는 손대지 않는다).

use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime};

/// 물리 px 사각형(왼쪽 위 + 크기)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

/// 맞춘 결과: 바깥 상자 왼쪽 위(물리)와 안쪽(내용) 크기(물리)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fit {
    pub x: i32,
    pub y: i32,
    pub inner_w: u32,
    pub inner_h: u32,
}

/// 지금 창 모양(물리 px). `frame_*`는 바깥 − 안쪽(제목 표시줄·테두리)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Current {
    pub outer_x: i32,
    pub outer_y: i32,
    pub inner_w: u32,
    pub inner_h: u32,
    pub frame_w: u32,
    pub frame_h: u32,
}

/// 한 축 맞추기. `start_when_over`면 들어가지 않을 때 시작 쪽(위)에 붙이고, 아니면 가운데 둔다.
fn axis(
    work_start: i64,
    work_len: i64,
    pos: i64,
    inner: i64,
    frame: i64,
    min: i64,
    start_when_over: bool,
) -> (i64, i64) {
    // 내용 크기: 작업 영역에 들어가는 만큼으로 줄이되 최소 크기 밑으로는 줄이지 않는다(넓히지는 않는다)
    let size = inner.min((work_len - frame).max(min));
    let outer = size + frame;
    let pos = if outer <= work_len {
        pos.clamp(work_start, work_start + work_len - outer)
    } else if start_when_over {
        work_start
    } else {
        work_start + (work_len - outer) / 2
    };
    (pos, size)
}

/// 작업 영역 `work`에 창을 맞춘다. 바꿀 것이 없으면 `None`.
///
/// - 크기: 바깥 상자가 작업 영역에 들어가게 안쪽 크기를 줄인다. 최소 크기(`min_inner`, 물리)보다 작업 영역이
///   작으면 최소 크기를 지킨다(창이 작업 영역보다 크게 남는다).
/// - 위치: 들어가면 작업 영역 안으로 옮긴다(이미 안이면 그대로). 들어가지 않으면 가로는 가운데, 세로는 위끝에
///   붙인다: 제목 표시줄이 화면 위로 나가면 창을 끌어 옮길 수 없다.
pub fn fit_to_work_area(work: Rect, cur: Current, min_inner: (u32, u32)) -> Option<Fit> {
    if work.w == 0 || work.h == 0 {
        return None;
    }
    let (x, w) = axis(
        i64::from(work.x),
        i64::from(work.w),
        i64::from(cur.outer_x),
        i64::from(cur.inner_w),
        i64::from(cur.frame_w),
        i64::from(min_inner.0),
        false,
    );
    let (y, h) = axis(
        i64::from(work.y),
        i64::from(work.h),
        i64::from(cur.outer_y),
        i64::from(cur.inner_h),
        i64::from(cur.frame_h),
        i64::from(min_inner.1),
        true,
    );
    let fit = Fit {
        x: i32::try_from(x).ok()?,
        y: i32::try_from(y).ok()?,
        inner_w: u32::try_from(w).ok()?,
        inner_h: u32::try_from(h).ok()?,
    };
    let unchanged = fit.x == cur.outer_x
        && fit.y == cur.outer_y
        && fit.inner_w == cur.inner_w
        && fit.inner_h == cur.inner_h;
    (!unchanged).then_some(fit)
}

/// 논리 최소 크기를 물리로(올림: 최소보다 작아지지 않게)
pub fn min_physical(min_logical: (f64, f64), scale: f64) -> (u32, u32) {
    (
        to_px((min_logical.0 * scale).ceil()),
        to_px((min_logical.1 * scale).ceil()),
    )
}

/// 물리 px 실수를 u32로(음수·NaN은 0, 넘치면 u32 최대)
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // 범위를 위에서 막는다
fn to_px(p: f64) -> u32 {
    if p.is_finite() && p > 0.0 {
        p.min(f64::from(u32::MAX)) as u32
    } else {
        0
    }
}

/// main 창을 그 모니터의 작업 영역에 맞춘다(보이기 전에 부른다). 최대화된 창, 모니터·크기를 모르는 경우
/// (Wayland 등)에는 아무것도 하지 않는다.
pub fn fit_main<R: Runtime>(app: &AppHandle<R>) {
    let Some(w) = app.get_webview_window("main") else {
        return;
    };
    if w.is_maximized().unwrap_or(true) || w.is_fullscreen().unwrap_or(true) {
        return;
    }
    let monitor = match w.current_monitor() {
        Ok(Some(m)) => m,
        _ => match w.primary_monitor() {
            Ok(Some(m)) => m,
            _ => return,
        },
    };
    let (Ok(pos), Ok(inner), Ok(outer)) = (w.outer_position(), w.inner_size(), w.outer_size())
    else {
        return;
    };
    let wa = monitor.work_area();
    // 작업 영역을 모르면(크기 0) 모니터 전체로 본다
    let work = if wa.size.width == 0 || wa.size.height == 0 {
        Rect {
            x: monitor.position().x,
            y: monitor.position().y,
            w: monitor.size().width,
            h: monitor.size().height,
        }
    } else {
        Rect {
            x: wa.position.x,
            y: wa.position.y,
            w: wa.size.width,
            h: wa.size.height,
        }
    };
    let min_logical = app
        .config()
        .app
        .windows
        .iter()
        .find(|c| c.label == "main")
        .map_or((0.0, 0.0), |c| {
            (c.min_width.unwrap_or(0.0), c.min_height.unwrap_or(0.0))
        });
    let cur = Current {
        outer_x: pos.x,
        outer_y: pos.y,
        inner_w: inner.width,
        inner_h: inner.height,
        frame_w: outer.width.saturating_sub(inner.width),
        frame_h: outer.height.saturating_sub(inner.height),
    };
    let Some(fit) = fit_to_work_area(work, cur, min_physical(min_logical, monitor.scale_factor()))
    else {
        return;
    };
    tracing::info!(
        ?work,
        ?cur,
        ?fit,
        scale = monitor.scale_factor(),
        "main 창을 작업 영역에 맞춤"
    );
    if (fit.inner_w, fit.inner_h) != (cur.inner_w, cur.inner_h)
        && let Err(e) = w.set_size(PhysicalSize::new(fit.inner_w, fit.inner_h))
    {
        tracing::warn!(error = %e, "창 크기를 맞추지 못함");
    }
    if (fit.x, fit.y) != (cur.outer_x, cur.outer_y)
        && let Err(e) = w.set_position(PhysicalPosition::new(fit.x, fit.y))
    {
        tracing::warn!(error = %e, "창 위치를 맞추지 못함");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 논리 크기·배율로 Windows 창 모양을 만든다(제목 표시줄 31 + 보이지 않는 테두리 좌우·아래 7, 논리)
    fn win(x: i32, y: i32, inner: (f64, f64), scale: f64) -> Current {
        let p = |v: f64| to_px((v * scale).round());
        Current {
            outer_x: x,
            outer_y: y,
            inner_w: p(inner.0),
            inner_h: p(inner.1),
            frame_w: p(14.0),
            frame_h: p(31.0 + 7.0),
        }
    }

    /// 화면 크기와 아래 작업 표시줄(논리 48)로 작업 영역
    fn work(w: u32, h: u32, scale: f64) -> Rect {
        let bar = to_px((48.0 * scale).round());
        Rect {
            x: 0,
            y: 0,
            w,
            h: h - bar,
        }
    }

    const MIN: (f64, f64) = (720.0, 520.0);

    fn outer_inside(f: Fit, cur: Current, r: Rect) -> bool {
        f.x >= r.x
            && f.y >= r.y
            && i64::from(f.x) + i64::from(f.inner_w + cur.frame_w)
                <= i64::from(r.x) + i64::from(r.w)
            && i64::from(f.y) + i64::from(f.inner_h + cur.frame_h)
                <= i64::from(r.y) + i64::from(r.h)
    }

    /// 배율·화면 표: 들어갈 수 있으면 바깥 상자가 작업 영역 안이고, 최소 크기를 지키며, 기본보다 크지 않다
    #[test]
    fn table_of_scales_and_screens() {
        // (화면 w, h, 배율, 들어가는가)
        let cases = [
            (1920, 1080, 1.0, true), // 기본 그대로(바뀔 것 없음)
            (1366, 768, 1.0, true),  // 높이만 줄어든다
            (1280, 800, 1.25, true), // 작업 영역 논리 1024×592
            (1920, 1080, 1.5, true), // 작업 영역 논리 1280×672: 높이만 줄어든다
            (2560, 1440, 2.0, true), // 작업 영역 논리 1280×672
            (1280, 800, 1.5, false), // 실기 A12: 논리 853×485 < 최소 높이 520
            (1024, 768, 1.5, false), // 논리 683×464: 두 축 다 최소보다 작다
        ];
        for (sw, sh, scale, fits) in cases {
            let r = work(sw, sh, scale);
            let cur = win(0, 0, (960.0, 700.0), scale);
            let min = min_physical(MIN, scale);
            let got = fit_to_work_area(r, cur, min);
            let f = got.unwrap_or(Fit {
                x: cur.outer_x,
                y: cur.outer_y,
                inner_w: cur.inner_w,
                inner_h: cur.inner_h,
            });
            let case = format!("{sw}x{sh}@{scale}");
            assert!(
                f.inner_w >= min.0 && f.inner_h >= min.1,
                "{case} 최소 {f:?}"
            );
            assert!(
                f.inner_w <= cur.inner_w && f.inner_h <= cur.inner_h,
                "{case} 넓힘 {f:?}"
            );
            assert!(f.y >= r.y, "{case} 제목 표시줄이 위로 나감 {f:?}");
            assert_eq!(outer_inside(f, cur, r), fits, "{case} {f:?}");
        }
    }

    #[test]
    fn already_inside_is_untouched() {
        let r = work(1920, 1080, 1.0);
        let cur = win(100, 50, (960.0, 700.0), 1.0);
        assert_eq!(fit_to_work_area(r, cur, min_physical(MIN, 1.0)), None);
    }

    /// 실기 A12: 1280×800 150%. 폭은 작업 영역에 맞추고, 높이는 최소(물리 780)를 지키며 위끝에 붙인다
    #[test]
    fn a12_1280x800_at_150_keeps_min_height_and_title_bar() {
        let r = work(1280, 800, 1.5);
        assert_eq!(r.h, 728);
        let cur = win(0, 0, (960.0, 700.0), 1.5);
        let f = fit_to_work_area(r, cur, min_physical(MIN, 1.5)).unwrap();
        assert_eq!(f.inner_h, 780);
        assert_eq!(f.y, 0);
        assert_eq!(f.inner_w + cur.frame_w, 1280);
        assert_eq!(f.x, 0);
    }

    /// 넓이가 최소보다 작은 작업 영역: 최소 폭을 지키고 가로 가운데(양쪽으로 같게 넘친다)
    #[test]
    fn narrower_than_min_is_centered_horizontally() {
        let r = Rect {
            x: 0,
            y: 0,
            w: 600,
            h: 1000,
        };
        let cur = Current {
            outer_x: 0,
            outer_y: 0,
            inner_w: 960,
            inner_h: 700,
            frame_w: 0,
            frame_h: 0,
        };
        let f = fit_to_work_area(r, cur, (720, 520)).unwrap();
        assert_eq!((f.x, f.inner_w), (-60, 720));
        assert_eq!((f.y, f.inner_h), (0, 700));
    }

    /// 되살린 위치가 작업 영역 밖(다른 모니터를 뺐거나 해상도가 줄었다): 크기는 두고 안으로 옮긴다
    #[test]
    fn restored_position_outside_is_moved_in() {
        let r = Rect {
            x: 0,
            y: 0,
            w: 1920,
            h: 1040,
        };
        let cur = win(1500, 900, (960.0, 700.0), 1.0);
        let f = fit_to_work_area(r, cur, min_physical(MIN, 1.0)).unwrap();
        assert_eq!((f.inner_w, f.inner_h), (cur.inner_w, cur.inner_h));
        assert_eq!(f.x, 1920 - 974);
        assert_eq!(f.y, 1040 - 738);
        // 왼쪽 위로 나간 경우
        let cur = win(-300, -200, (960.0, 700.0), 1.0);
        let f = fit_to_work_area(r, cur, min_physical(MIN, 1.0)).unwrap();
        assert_eq!((f.x, f.y), (0, 0));
    }

    /// 작업 영역이 0이 아닌 곳에서 시작하는 모니터(왼쪽 작업 표시줄, 보조 모니터 음수 좌표)
    #[test]
    fn offset_work_area() {
        let r = Rect {
            x: -1280,
            y: 40,
            w: 1280,
            h: 984,
        };
        let cur = win(-200, 0, (960.0, 700.0), 1.0);
        let f = fit_to_work_area(r, cur, min_physical(MIN, 1.0)).unwrap();
        assert_eq!((f.x, f.y), (-974, 40));
        assert_eq!((f.inner_w, f.inner_h), (cur.inner_w, cur.inner_h));
    }

    #[test]
    fn empty_work_area_does_nothing() {
        let cur = win(0, 0, (960.0, 700.0), 1.0);
        let r = Rect {
            x: 0,
            y: 0,
            w: 0,
            h: 0,
        };
        assert_eq!(fit_to_work_area(r, cur, (720, 520)), None);
    }

    #[test]
    fn min_physical_rounds_up() {
        assert_eq!(min_physical(MIN, 1.0), (720, 520));
        assert_eq!(min_physical(MIN, 1.5), (1080, 780));
        assert_eq!(min_physical(MIN, 1.25), (900, 650));
        assert_eq!(min_physical((720.0, 520.0), 1.75), (1260, 910));
        assert_eq!(min_physical((0.0, f64::NAN), 2.0), (0, 0));
    }

    /// setup이 보이기 전에 맞춘다(배경 칠하기·안전장치 앞)
    #[test]
    fn setup_fits_before_showing() {
        let src = include_str!("lib.rs");
        let fit = src.find("window_fit::fit_main(app.handle())").unwrap();
        let bg = src.find("apply_background(app.handle());").unwrap();
        assert!(fit < bg);
    }
}
