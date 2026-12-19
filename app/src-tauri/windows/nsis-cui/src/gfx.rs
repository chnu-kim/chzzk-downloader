//! GDI+ 안티앨리어싱 도형(면·테두리·확인란·선 아이콘)과 GDI 글자

use crate::theme::Rgb;
use core::ptr::{null, null_mut};
use std::sync::Once;
use windows_sys::Win32::Foundation::RECT;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::Graphics::GdiPlus::*;

static START: Once = Once::new();

pub fn startup() {
    START.call_once(|| unsafe {
        let mut token: usize = 0;
        let input = GdiplusStartupInput {
            GdiplusVersion: 1,
            DebugEventCallback: 0,
            SuppressBackgroundThread: 0,
            SuppressExternalCodecs: 0,
        };
        GdiplusStartup(&mut token, &input, null_mut());
    });
}

fn argb(c: Rgb, a: u8) -> u32 {
    ((a as u32) << 24) | (c & 0xFFFFFF)
}

pub struct Canvas {
    g: *mut GpGraphics,
}

impl Canvas {
    pub fn new(hdc: HDC) -> Self {
        startup();
        let mut g = null_mut();
        unsafe {
            GdipCreateFromHDC(hdc, &mut g);
            if !g.is_null() {
                GdipSetSmoothingMode(g, SmoothingModeAntiAlias);
                GdipSetPixelOffsetMode(g, PixelOffsetModeHalf);
            }
        }
        Self { g }
    }

    fn round_path(x: f32, y: f32, w: f32, h: f32, r: f32) -> *mut GpPath {
        let mut p = null_mut();
        unsafe {
            GdipCreatePath(FillModeAlternate, &mut p);
            let r = r.min(w / 2.0).min(h / 2.0).max(0.0);
            if r <= 0.01 {
                GdipAddPathRectangle(p, x, y, w, h);
            } else {
                let d = r * 2.0;
                GdipAddPathArc(p, x, y, d, d, 180.0, 90.0);
                GdipAddPathArc(p, x + w - d, y, d, d, 270.0, 90.0);
                GdipAddPathArc(p, x + w - d, y + h - d, d, d, 0.0, 90.0);
                GdipAddPathArc(p, x, y + h - d, d, d, 90.0, 90.0);
                GdipClosePathFigure(p);
            }
        }
        p
    }

    // 그리기 원시 연산은 GDI+ 인자(위치·크기·반경·색 등)를 그대로 받는다
    #[allow(clippy::too_many_arguments)]
    pub fn fill_round(&self, x: f32, y: f32, w: f32, h: f32, r: f32, c: Rgb, a: u8) {
        if self.g.is_null() || w <= 0.0 || h <= 0.0 {
            return;
        }
        unsafe {
            let p = Self::round_path(x, y, w, h, r);
            let mut b = null_mut();
            GdipCreateSolidFill(argb(c, a), &mut b);
            GdipFillPath(self.g, b as *mut GpBrush, p);
            GdipDeleteBrush(b as *mut GpBrush);
            GdipDeletePath(p);
        }
    }

    /// 테두리(선 폭 lw, 사각형 안쪽에 그림)
    // 그리기 원시 연산은 GDI+ 인자(위치·크기·반경·색 등)를 그대로 받는다
    #[allow(clippy::too_many_arguments)]
    pub fn stroke_round(&self, x: f32, y: f32, w: f32, h: f32, r: f32, lw: f32, c: Rgb) {
        if self.g.is_null() || w <= 0.0 || h <= 0.0 {
            return;
        }
        unsafe {
            let half = lw / 2.0;
            let p = Self::round_path(x + half, y + half, w - lw, h - lw, (r - half).max(0.0));
            let mut pen = null_mut();
            GdipCreatePen1(argb(c, 255), lw, UnitPixel, &mut pen);
            GdipDrawPath(self.g, pen, p);
            GdipDeletePen(pen);
            GdipDeletePath(p);
        }
    }

    pub fn fill_ellipse(&self, x: f32, y: f32, w: f32, h: f32, c: Rgb) {
        if self.g.is_null() {
            return;
        }
        unsafe {
            let mut b = null_mut();
            GdipCreateSolidFill(argb(c, 255), &mut b);
            GdipFillEllipse(self.g, b as *mut GpBrush, x, y, w, h);
            GdipDeleteBrush(b as *mut GpBrush);
        }
    }

    /// 24 단위 선 아이콘을 (ox, oy)에서 size 크기로 그린다. rot은 중심 기준 회전(도)
    // 그리기 원시 연산은 GDI+ 인자(위치·크기·반경·색 등)를 그대로 받는다
    #[allow(clippy::too_many_arguments)]
    pub fn icon(&self, ops: &[Op], ox: f32, oy: f32, size: f32, lw: f32, c: Rgb, rot: f32) {
        if self.g.is_null() {
            return;
        }
        let k = size / 24.0;
        let (cx, cy) = (12.0f32, 12.0f32);
        let (sn, cs) = (rot.to_radians().sin(), rot.to_radians().cos());
        let tf = |x: f32, y: f32| -> (f32, f32) {
            let (dx, dy) = (x - cx, y - cy);
            let (rx, ry) = (dx * cs - dy * sn + cx, dx * sn + dy * cs + cy);
            (ox + rx * k, oy + ry * k)
        };
        unsafe {
            let mut pen = null_mut();
            GdipCreatePen1(argb(c, 255), lw, UnitPixel, &mut pen);
            GdipSetPenStartCap(pen, LineCapRound);
            GdipSetPenEndCap(pen, LineCapRound);
            GdipSetPenLineJoin(pen, LineJoinRound);
            for op in ops {
                match *op {
                    Op::Circle(x, y, r) => {
                        let (px, py) = tf(x, y);
                        let rr = r * k;
                        GdipDrawEllipse(self.g, pen, px - rr, py - rr, rr * 2.0, rr * 2.0);
                    }
                    Op::Dot(x, y) => {
                        let (px, py) = tf(x, y);
                        self.fill_ellipse(px - lw / 2.0, py - lw / 2.0, lw, lw, c);
                    }
                    Op::Poly(pts) => {
                        let mut path = null_mut();
                        GdipCreatePath(FillModeAlternate, &mut path);
                        let v: Vec<PointF> = pts
                            .iter()
                            .map(|&(x, y)| {
                                let (px, py) = tf(x, y);
                                PointF { X: px, Y: py }
                            })
                            .collect();
                        GdipAddPathLine2(path, v.as_ptr(), v.len() as i32);
                        GdipDrawPath(self.g, pen, path);
                        GdipDeletePath(path);
                    }
                    Op::Triangle => {
                        // Lucide triangle-alert의 둥근 삼각형 근사
                        let mut path = null_mut();
                        GdipCreatePath(FillModeAlternate, &mut path);
                        let pt = |x: f32, y: f32| {
                            let (px, py) = tf(x, y);
                            (px, py)
                        };
                        let (a0, a1) = (pt(10.27, 4.0), pt(13.73, 4.0));
                        let top = pt(12.0, 2.0);
                        GdipAddPathBezier(
                            path,
                            a0.0,
                            a0.1,
                            top.0 - 0.6 * k,
                            top.1,
                            top.0 + 0.6 * k,
                            top.1,
                            a1.0,
                            a1.1,
                        );
                        let b0 = pt(21.73, 18.0);
                        GdipAddPathLine(path, a1.0, a1.1, b0.0, b0.1);
                        let (b1, bc) = (pt(20.0, 21.0), pt(22.9, 20.3));
                        GdipAddPathBezier(
                            path,
                            b0.0,
                            b0.1,
                            bc.0,
                            bc.1,
                            bc.0 - 0.6 * k,
                            b1.1,
                            b1.0,
                            b1.1,
                        );
                        let c0 = pt(4.0, 21.0);
                        GdipAddPathLine(path, b1.0, b1.1, c0.0, c0.1);
                        let (c1, cc) = (pt(2.27, 18.0), pt(1.1, 20.3));
                        GdipAddPathBezier(
                            path,
                            c0.0,
                            c0.1,
                            cc.0 + 0.6 * k,
                            c0.1,
                            cc.0,
                            cc.1,
                            c1.0,
                            c1.1,
                        );
                        GdipAddPathLine(path, c1.0, c1.1, a0.0, a0.1);
                        GdipClosePathFigure(path);
                        GdipDrawPath(self.g, pen, path);
                        GdipDeletePath(path);
                    }
                }
            }
            GdipDeletePen(pen);
        }
    }
}

impl Drop for Canvas {
    fn drop(&mut self) {
        if !self.g.is_null() {
            unsafe {
                GdipDeleteGraphics(self.g);
            }
        }
    }
}

#[derive(Clone, Copy)]
pub enum Op {
    Circle(f32, f32, f32),
    Dot(f32, f32),
    Poly(&'static [(f32, f32)]),
    Triangle,
}

pub const ICON_X: &[Op] = &[
    Op::Circle(12.0, 12.0, 10.0),
    Op::Poly(&[(15.0, 9.0), (9.0, 15.0)]),
    Op::Poly(&[(9.0, 9.0), (15.0, 15.0)]),
];
pub const ICON_WARN: &[Op] = &[
    Op::Triangle,
    Op::Poly(&[(12.0, 9.0), (12.0, 13.0)]),
    Op::Dot(12.0, 17.0),
];
pub const ICON_INFO: &[Op] = &[
    Op::Circle(12.0, 12.0, 10.0),
    Op::Poly(&[(12.0, 16.0), (12.0, 12.0)]),
    Op::Dot(12.0, 8.0),
];
pub const ICON_CHECK: &[Op] = &[
    Op::Circle(12.0, 12.0, 10.0),
    Op::Poly(&[(9.0, 12.0), (11.0, 14.0), (15.0, 10.0)]),
];
// 확인란 체크(원 없이, 16 상자 안 Fluent 체크 비율)
pub const ICON_TICK: &[Op] = &[Op::Poly(&[(5.0, 12.5), (10.0, 17.0), (19.0, 7.5)])];
pub const ICON_CHEVRON: &[Op] = &[Op::Poly(&[(9.0, 18.0), (15.0, 12.0), (9.0, 6.0)])];

pub fn solid(hdc: HDC, r: &RECT, c: Rgb) {
    unsafe {
        let b = CreateSolidBrush(crate::theme::to_colorref(c));
        FillRect(hdc, r, b);
        DeleteObject(b);
    }
}

/// 화면에 그릴 UTF-16. 가운뎃점 U+00B7은 라틴 글꼴의 x높이 가운데에 놓여 한글 사이에서는 아래로 처져
/// 마침표처럼 보였다(r2 light-22 "설정·다운로드"). 그릴 때만 한글 가운데 높이에 오는 U+22C5로 바꾼다.
/// 컨트롤 글자(화면 읽기가 읽는 값)는 원문 그대로다
pub fn shaped(s: &str) -> Vec<u16> {
    s.encode_utf16()
        .map(|c| if c == 0x00B7 { 0x22C5 } else { c })
        .collect()
}

pub fn text_width(hdc: HDC, font: HFONT, s: &str) -> i32 {
    let w: Vec<u16> = shaped(s);
    unsafe {
        let old = SelectObject(hdc, font);
        let mut sz = windows_sys::Win32::Foundation::SIZE { cx: 0, cy: 0 };
        GetTextExtentPoint32W(hdc, w.as_ptr(), w.len() as i32, &mut sz);
        SelectObject(hdc, old);
        sz.cx
    }
}

pub fn font_height(hdc: HDC, font: HFONT) -> i32 {
    unsafe {
        let old = SelectObject(hdc, font);
        let mut tm: TEXTMETRICW = core::mem::zeroed();
        GetTextMetricsW(hdc, &mut tm);
        SelectObject(hdc, old);
        tm.tmHeight
    }
}

/// 한 줄 글자. flags는 DT_* (DT_SINGLELINE은 늘 더함)
pub fn draw_line(hdc: HDC, font: HFONT, s: &str, r: &RECT, c: Rgb, flags: u32) {
    let mut w: Vec<u16> = shaped(s);
    let n = w.len() as i32;
    // DT_PATH_ELLIPSIS·DT_MODIFYSTRING 없이 쓰므로 여유 버퍼만 둔다
    w.extend_from_slice(&[0, 0, 0, 0, 0]);
    unsafe {
        let old = SelectObject(hdc, font);
        SetBkMode(hdc, TRANSPARENT as _);
        SetTextColor(hdc, crate::theme::to_colorref(c));
        let mut rr = *r;
        DrawTextW(
            hdc,
            w.as_mut_ptr(),
            n,
            &mut rr,
            flags | DT_SINGLELINE | DT_NOPREFIX,
        );
        SelectObject(hdc, old);
    }
}

pub fn make_font(face: &str, px: i32, weight: i32) -> HFONT {
    let mut lf: LOGFONTW = unsafe { core::mem::zeroed() };
    lf.lfHeight = -px.max(1);
    lf.lfWeight = weight;
    lf.lfCharSet = DEFAULT_CHARSET;
    lf.lfQuality = CLEARTYPE_NATURAL_QUALITY as u8;
    lf.lfOutPrecision = OUT_TT_PRECIS;
    for (i, u) in face.encode_utf16().take(31).enumerate() {
        lf.lfFaceName[i] = u;
    }
    unsafe { CreateFontIndirectW(&lf) }
}

unsafe extern "system" fn found(
    _lf: *const LOGFONTW,
    _tm: *const TEXTMETRICW,
    _t: u32,
    lp: isize,
) -> i32 {
    unsafe {
        *(lp as *mut bool) = true;
    }
    0
}

/// 이 크기에서 한글이 제 크기로 그려지는지. Segoe UI Variable의 글꼴 연결은 몇몇 크기(17·20·21px 등)에서
/// 한글을 작은 비트맵 글꼴(굴림)로 그린다(이 PC 실측: 같은 글이 16px보다 17px에서 더 좁다). 그 크기는 Segoe UI로 바꾼다
pub fn hangul_ok(face: &str, px: i32) -> bool {
    unsafe {
        let dc = CreateCompatibleDC(null_mut());
        let f = make_font(face, px, 400);
        let old = SelectObject(dc, f);
        let t: Vec<u16> = "가나다라".encode_utf16().collect();
        let mut sz: windows_sys::Win32::Foundation::SIZE = core::mem::zeroed();
        GetTextExtentPoint32W(dc, t.as_ptr(), t.len() as i32, &mut sz);
        SelectObject(dc, old);
        DeleteObject(f);
        DeleteDC(dc);
        // 맑은 고딕 한글 한 자는 약 1em: 네 자가 3.4em보다 좁으면 다른(비트맵) 글꼴이다
        sz.cx as f32 >= 3.4 * px as f32
    }
}

/// 글꼴 얼굴이 있는지(Windows 10에는 Segoe UI Variable이 없다)
pub fn has_face(face: &str) -> bool {
    unsafe {
        let dc = GetDC(null_mut());
        let mut lf: LOGFONTW = core::mem::zeroed();
        lf.lfCharSet = DEFAULT_CHARSET;
        for (i, u) in face.encode_utf16().take(31).enumerate() {
            lf.lfFaceName[i] = u;
        }
        let mut ok = false;
        EnumFontFamiliesExW(dc, &lf, Some(found), &mut ok as *mut bool as isize, 0);
        ReleaseDC(null_mut(), dc);
        ok
    }
}

pub fn null_rect() -> RECT {
    RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    }
}

pub const NO_POINTS: *const PointF = null();

#[cfg(test)]
mod hangul_tests {
    /// 진단용(이 PC 글꼴에 따라 다르다): 크기별 판정 출력
    #[test]
    #[ignore]
    fn print_hangul_ok() {
        for px in 12..=28 {
            println!(
                "{px}: text={} small={} segoe={}",
                super::hangul_ok("Segoe UI Variable Text", px),
                super::hangul_ok("Segoe UI Variable Small", px),
                super::hangul_ok("Segoe UI", px)
            );
        }
    }
}
