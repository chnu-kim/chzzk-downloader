//! 색 토큰(「무색」 sys 값)과 시스템 설정 읽기: 테마·고대비·애니메이션·빌드

use crate::nsis::wide;
use windows_sys::Win32::Graphics::Gdi::GetSysColor;
use windows_sys::Win32::Graphics::Gdi::{
    COLOR_BTNFACE, COLOR_BTNTEXT, COLOR_GRAYTEXT, COLOR_HIGHLIGHT, COLOR_HIGHLIGHTTEXT,
    COLOR_WINDOW, COLOR_WINDOWTEXT,
};
use windows_sys::Win32::System::Registry::{
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ, RegGetValueW,
};
use windows_sys::Win32::UI::Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    SPI_GETCLIENTAREAANIMATION, SPI_GETHIGHCONTRAST, SPI_GETKEYBOARDCUES, SystemParametersInfoW,
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mode {
    Light,
    Dark,
    Contrast,
}

/// 0xRRGGBB
pub type Rgb = u32;

#[derive(Clone, Copy, Debug)]
pub struct Palette {
    pub mode: Mode,
    pub bg: Rgb,
    pub surface: Rgb,
    pub surface2: Rgb,
    pub pressed: Rgb,
    pub separator: Rgb,
    pub fg: Rgb,
    pub muted: Rgb,
    pub disabled: Rgb,
    pub border: Rgb,
    pub accent: Rgb,
    pub accent_hover: Rgb,
    pub accent_pressed: Rgb,
    /// 켜진 확인란 채움의 hover·눌림. 단추(accent_hover·accent_pressed)와 따로 둔다: 다크에서 단추처럼 어두워지면
    /// 상자 면 대비가 3:1 아래로 떨어진다(결정 27, WCAG 1.4.11. v1-52438309 리뷰 #1368D6/#2B2B2B = 2.68:1)
    pub check_hover: Rgb,
    pub check_pressed: Rgb,
    pub on_accent: Rgb,
    pub sec_hover: Rgb,
    pub danger_hover: Rgb,
    pub danger_ink: Rgb,
    pub danger_soft: Rgb,
    pub warn_ink: Rgb,
    pub warn_soft: Rgb,
    pub focus: Rgb,
    pub track: Rgb,
    /// 진행 막대 트랙 선(1px). WinUI ProgressBar 트랙 ControlStrongStrokeColorDefault(라이트 #72000000, 다크 #8BFFFFFF) 계열. 라이트는 트랙 면(#E8E8E8) 위에서도 3:1이 되게 #808080(확인란 끔 테두리와 같은 값)
    /// 을 쓴다. 다크는 다크 상자 면에 얹은 값. 면·창 바탕·트랙 면 대비 3:1 이상이라 0%에서도 막대 길이가 보인다(v10 리뷰 progress/bar/track-contrast)
    pub track_line: Rgb,
    pub sw_off_hover: Rgb,
    pub knob: Rgb,
}

pub const LIGHT: Palette = Palette {
    mode: Mode::Light,
    bg: 0xF3F3F3,
    surface: 0xFFFFFF,
    surface2: 0xE8E8E8,
    pressed: 0xDBDBDB,
    separator: 0xE6E6E6,
    fg: 0x1B1B1B,
    muted: 0x5D5D5D,
    disabled: 0x9E9E9E,
    border: 0x808080,
    accent: 0x0067DF,
    accent_hover: 0x005ED2,
    accent_pressed: 0x0056C5,
    check_hover: 0x005ED2,
    check_pressed: 0x0056C5,
    on_accent: 0xFFFFFF,
    sec_hover: 0xF4F4F4,
    danger_hover: 0xFFF3F2,
    danger_ink: 0xBE2323,
    danger_soft: 0xFFE7E4,
    warn_ink: 0x945500,
    warn_soft: 0xFFF0D4,
    focus: 0x085DC7,
    track: 0xE8E8E8,
    track_line: 0x808080,
    sw_off_hover: 0x6E6E6E,
    knob: 0xFFFFFF,
};

pub const DARK: Palette = Palette {
    mode: Mode::Dark,
    bg: 0x1F1F1F,
    surface: 0x2B2B2B,
    surface2: 0x3A3A3A,
    pressed: 0x484848,
    separator: 0x404040,
    fg: 0xE8E8E8,
    muted: 0xA4A4A4,
    disabled: 0x6F6F6F,
    border: 0x868686,
    accent: 0x1E72E4,
    accent_hover: 0x1368D6,
    accent_pressed: 0x085DC7,
    // 다크는 밝은 쪽으로: hover = 휴지에 흰색 15%, 눌림 = 8%(휴지에 가깝게). 흰 체크 대비 3:1 이상 유지
    check_hover: 0x4087E8,
    check_pressed: 0x307DE6,
    on_accent: 0xFFFFFF,
    sec_hover: 0x333333,
    danger_hover: 0x3E2A28,
    danger_ink: 0xFA8880,
    danger_soft: 0x502824,
    warn_ink: 0xE8AA4E,
    warn_soft: 0x433215,
    focus: 0x70ADFB,
    track: 0x1F1F1F,
    track_line: 0x9F9F9F,
    sw_off_hover: 0x959595,
    knob: 0xFFFFFF,
};

/// COLORREF(0x00BBGGRR) → 0xRRGGBB
pub fn from_colorref(c: u32) -> Rgb {
    ((c & 0xFF) << 16) | (c & 0xFF00) | ((c >> 16) & 0xFF)
}

pub fn to_colorref(c: Rgb) -> u32 {
    from_colorref(c)
}

fn sys(i: i32) -> Rgb {
    from_colorref(unsafe { GetSysColor(i as _) })
}

/// 고대비: 사용자가 고른 시스템 색만 쓴다
pub fn contrast() -> Palette {
    let win = sys(COLOR_WINDOW);
    let text = sys(COLOR_WINDOWTEXT);
    let gray = sys(COLOR_GRAYTEXT);
    let hl = sys(COLOR_HIGHLIGHT);
    let hlt = sys(COLOR_HIGHLIGHTTEXT);
    let _bf = sys(COLOR_BTNFACE);
    let _bt = sys(COLOR_BTNTEXT);
    Palette {
        mode: Mode::Contrast,
        bg: win,
        surface: win,
        surface2: win,
        pressed: win,
        separator: text,
        fg: text,
        muted: text,
        disabled: gray,
        border: text,
        accent: hl,
        accent_hover: hl,
        accent_pressed: hl,
        check_hover: hl,
        check_pressed: hl,
        // 강조 면(COLOR_HIGHLIGHT) 위 글자는 짝인 COLOR_HIGHLIGHTTEXT(사용자 지정 테마에서도 대비가 짝으로 보장된다)
        on_accent: hlt,
        sec_hover: win,
        danger_hover: win,
        danger_ink: text,
        danger_soft: win,
        warn_ink: text,
        warn_soft: win,
        focus: text,
        track: win,
        track_line: text,
        sw_off_hover: text,
        knob: win,
    }
}

pub fn high_contrast() -> bool {
    unsafe {
        let mut hc: HIGHCONTRASTW = core::mem::zeroed();
        hc.cbSize = core::mem::size_of::<HIGHCONTRASTW>() as u32;
        SystemParametersInfoW(
            SPI_GETHIGHCONTRAST,
            hc.cbSize,
            &mut hc as *mut _ as *mut _,
            0,
        ) != 0
            && (hc.dwFlags & HCF_HIGHCONTRASTON) != 0
    }
}

pub fn reg_dword(
    root: windows_sys::Win32::System::Registry::HKEY,
    key: &str,
    value: &str,
) -> Option<u32> {
    let k = wide(key);
    let v = wide(value);
    let mut data: u32 = 0;
    let mut size: u32 = 4;
    let r = unsafe {
        RegGetValueW(
            root,
            k.as_ptr(),
            v.as_ptr(),
            RRF_RT_REG_DWORD,
            core::ptr::null_mut(),
            &mut data as *mut _ as *mut _,
            &mut size,
        )
    };
    if r == 0 { Some(data) } else { None }
}

pub fn reg_string(
    root: windows_sys::Win32::System::Registry::HKEY,
    key: &str,
    value: &str,
) -> Option<String> {
    let k = wide(key);
    let v = wide(value);
    let mut buf = vec![0u16; 512];
    let mut size: u32 = (buf.len() * 2) as u32;
    let r = unsafe {
        RegGetValueW(
            root,
            k.as_ptr(),
            v.as_ptr(),
            RRF_RT_REG_SZ,
            core::ptr::null_mut(),
            buf.as_mut_ptr() as *mut _,
            &mut size,
        )
    };
    if r != 0 {
        return None;
    }
    let n = buf.iter().position(|&c| c == 0).unwrap_or(0);
    Some(String::from_utf16_lossy(&buf[..n]))
}

/// 앱 테마: OS의 앱 모드(AppsUseLightTheme)를 따른다
pub fn apps_dark() -> bool {
    reg_dword(
        HKEY_CURRENT_USER,
        "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
        "AppsUseLightTheme",
    ) == Some(0)
}

pub fn current() -> Palette {
    if high_contrast() {
        contrast()
    } else if apps_dark() {
        DARK
    } else {
        LIGHT
    }
}

/// 시스템 설정 "항상 포커스 표시"(키보드 탐색 표시, SPI_GETKEYBOARDCUES). 켜져 있으면 포커스 링을 늘 그린다(spec §9.2)
pub fn keyboard_cues() -> bool {
    let mut on: i32 = 0;
    unsafe {
        if SystemParametersInfoW(SPI_GETKEYBOARDCUES, 0, &mut on as *mut _ as *mut _, 0) == 0 {
            return false;
        }
    }
    on != 0
}

pub fn animations_on() -> bool {
    let mut on: i32 = 1;
    unsafe {
        if SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            &mut on as *mut _ as *mut _,
            0,
        ) == 0
        {
            return true;
        }
    }
    on != 0
}

/// Windows 빌드 번호(CurrentBuildNumber), 모르면 0
pub fn build() -> u32 {
    reg_string(
        HKEY_LOCAL_MACHINE,
        "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion",
        "CurrentBuildNumber",
    )
    .and_then(|s| s.parse().ok())
    .unwrap_or(0)
}

pub fn ubr() -> u32 {
    reg_dword(
        HKEY_LOCAL_MACHINE,
        "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion",
        "UBR",
    )
    .unwrap_or(0)
}

/// 화면·보고 글에 쓰는 Windows 빌드 글자 `빌드.UBR`(copy.md cuiDetailBuild·cuiReportWindows의 {build})
pub fn build_text() -> String {
    build_label(build(), ubr())
}

/// 빌드·UBR을 글자로(UBR을 모르면 0). 자세히 패널과 문제 보고 글이 같은 값을 쓰게 한 곳에서 만든다
pub fn build_label(build: u32, ubr: u32) -> String {
    format!("{build}.{ubr}")
}

/// 텍스트 크기(접근성 설정, 100~225)
pub fn text_scale() -> u32 {
    reg_dword(
        HKEY_CURRENT_USER,
        "Software\\Microsoft\\Accessibility",
        "TextScaleFactor",
    )
    .unwrap_or(100)
    .clamp(100, 225)
}

/// 두 색 사이(t 0~1)
pub fn mix(a: Rgb, b: Rgb, t: f32) -> Rgb {
    let t = t.clamp(0.0, 1.0);
    let ch = |s: u32| {
        let x = ((a >> s) & 0xFF) as f32;
        let y = ((b >> s) & 0xFF) as f32;
        ((x + (y - x) * t).round() as u32) << s
    };
    ch(16) | ch(8) | ch(0)
}

/// cubic-bezier(.2,0,0,1)
pub fn ease(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    let (x1, y1, x2, y2) = (0.2f32, 0.0f32, 0.0f32, 1.0f32);
    let bx =
        |s: f32| 3.0 * (1.0 - s) * (1.0 - s) * s * x1 + 3.0 * (1.0 - s) * s * s * x2 + s * s * s;
    let by =
        |s: f32| 3.0 * (1.0 - s) * (1.0 - s) * s * y1 + 3.0 * (1.0 - s) * s * s * y2 + s * s * s;
    let (mut lo, mut hi) = (0.0f32, 1.0f32);
    for _ in 0..24 {
        let mid = (lo + hi) / 2.0;
        if bx(mid) < t { lo = mid } else { hi = mid }
    }
    by((lo + hi) / 2.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 자세히 패널과 문제 보고 글의 Windows 빌드는 같은 `빌드.UBR` 글자다(copy.md cuiDetailBuild)
    #[test]
    fn build_label_has_ubr() {
        assert_eq!(build_label(26300, 10251), "26300.10251");
        assert_eq!(build_label(19045, 0), "19045.0");
    }

    fn near(a: Rgb, b: Rgb) {
        for sh in [16, 8, 0] {
            let d = ((a >> sh) & 0xFF) as i32 - ((b >> sh) & 0xFF) as i32;
            assert!(d.abs() <= 1, "{a:06X} {b:06X}");
        }
    }

    /// WCAG 2.2 상대 휘도 대비
    fn contrast(a: Rgb, b: Rgb) -> f64 {
        let lum = |c: Rgb| {
            let ch = |s: u32| {
                let v = ((c >> s) & 0xFF) as f64 / 255.0;
                if v <= 0.04045 {
                    v / 12.92
                } else {
                    ((v + 0.055) / 1.055).powf(2.4)
                }
            };
            0.2126 * ch(16) + 0.7152 * ch(8) + 0.0722 * ch(0)
        };
        let (x, y) = (lum(a), lum(b));
        (x.max(y) + 0.05) / (x.min(y) + 0.05)
    }

    #[test]
    fn track_line_contrast() {
        // 진행 막대 트랙 선은 상자 면·창 바탕(passive 창은 바탕 위) 대비 3:1 이상(WCAG 1.4.11, WinUI ProgressBar 트랙)
        for p in [LIGHT, DARK] {
            for bg in [p.surface, p.bg, p.track] {
                let c = contrast(p.track_line, bg);
                assert!(c >= 3.0, "{:06X} / {bg:06X} = {c:.2}", p.track_line);
            }
        }
    }

    #[test]
    fn checked_fill_contrast_all_states() {
        // 결정 27: 켜진 확인란 채움은 휴지·hover·눌림 모두 상자 면·창 바탕 대비 3:1 이상, 흰 체크도 채움 대비 3:1 이상
        for p in [LIGHT, DARK] {
            for fill in [p.accent, p.check_hover, p.check_pressed] {
                for bg in [p.surface, p.bg] {
                    let c = contrast(fill, bg);
                    assert!(c >= 3.0, "{fill:06X} / {bg:06X} = {c:.2}");
                }
                let k = contrast(fill, p.knob);
                assert!(k >= 3.0, "체크 {:06X} / {fill:06X} = {k:.2}", p.knob);
            }
            // 끈 상자 테두리와 그 hover도 3:1 이상
            for b in [p.border, p.sw_off_hover] {
                assert!(contrast(b, p.surface) >= 3.0, "{b:06X}");
            }
        }
        // 다크는 상호작용 때 밝은 쪽으로 간다(어두워지면 면과 가까워진다)
        assert!(contrast(DARK.check_hover, DARK.surface) > contrast(DARK.accent, DARK.surface));
        assert!(contrast(DARK.check_pressed, DARK.surface) > contrast(DARK.accent, DARK.surface));
    }

    #[test]
    fn primary_label_contrast_all_states() {
        // 주 단추 글자(흰색)는 휴지·hover·눌림 모두 4.5:1 이상(WCAG 1.4.3)
        for p in [LIGHT, DARK] {
            for fill in [p.accent, p.accent_hover, p.accent_pressed] {
                let c = contrast(p.on_accent, fill);
                assert!(c >= 4.5, "{fill:06X} = {c:.2}");
            }
        }
    }

    #[test]
    fn hover_is_midpoint() {
        // 설치기 단추 hover = 휴지와 눌림의 채널 평균(spec §4.2). 확인란 채움은 checked_fill_contrast_all_states
        near(
            mix(LIGHT.accent, LIGHT.accent_pressed, 0.5),
            LIGHT.accent_hover,
        );
        near(
            mix(DARK.accent, DARK.accent_pressed, 0.5),
            DARK.accent_hover,
        );
        near(mix(LIGHT.border, 0x5D5D5D, 0.5), LIGHT.sw_off_hover);
        assert_eq!(mix(0xFFFFFF, 0xE8E8E8, 0.5), LIGHT.sec_hover);
    }

    #[test]
    fn ease_ends() {
        assert!(ease(0.0) < 0.01);
        assert!(ease(1.0) > 0.99);
        assert!(ease(0.5) > 0.5);
    }

    #[test]
    fn colorref_roundtrip() {
        assert_eq!(to_colorref(0x0067DF), 0x00DF6700);
        assert_eq!(from_colorref(0x00DF6700), 0x0067DF);
    }
}
