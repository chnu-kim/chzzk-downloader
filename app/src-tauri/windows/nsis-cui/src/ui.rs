//! 설치기 화면: 주 창을 덮는 면 창(CuiSurface) 하나가 모든 상태를 그린다.
//!
//! - 면(상자·알림·패널·구분선·아이콘)은 면 창이 한 번에 그린다(더블 버퍼). 자식 컨트롤은 면 창의 자식이라
//!   형제끼리 겹치지 않고(결정 2의 그리기 순서 위험이 없다), 자기 자리의 면을 먼저 칠한 뒤 자기를 그린다.
//! - 글자는 SS_OWNERDRAW STATIC(화면 읽기가 글자를 읽는다), 단추·확인란는 진짜 BUTTON + NM_CUSTOMDRAW,
//!   진행 막대는 진짜 msctls_progress32를 subclass해 칠한다(UIA RangeValue 유지).
//! - 고대비면 단추·확인란·막대를 표준 그리기(CDRF_DODEFAULT)로 둔다.

use crate::fmt;
use crate::gfx::{self, Canvas};
use crate::nsis::wide;
use crate::progress;
use crate::sys::{self, AppState};
use crate::theme::{self, Mode, Palette, Rgb};
use core::ffi::c_void;
use core::ptr::{null, null_mut};
use std::cell::UnsafeCell;
use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::time::Instant;
use windows_sys::Win32::Foundation::*;
use windows_sys::Win32::Graphics::Dwm::{DwmFlush, DwmSetWindowAttribute};
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::SystemServices::{SS_NOPREFIX, SS_OWNERDRAW};
use windows_sys::Win32::System::Threading::GetCurrentThreadId;
use windows_sys::Win32::System::Variant::{VARIANT, VT_I4};
use windows_sys::Win32::UI::Accessibility::*;
use windows_sys::Win32::UI::Controls::*;
use windows_sys::Win32::UI::HiDpi::{AdjustWindowRectExForDpi, GetDpiForWindow};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::Shell::{
    DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass, TBPF_ERROR, TBPF_INDETERMINATE,
    TBPF_NOPROGRESS, TBPF_NORMAL, TBPFLAG,
};
use windows_sys::Win32::UI::WindowsAndMessaging::*;
use windows_sys::core::GUID;

// ---------------------------------------------------------------- 상수

pub const W: f32 = 520.0;
pub const H: f32 = 356.0;
pub const PW: f32 = 400.0;
pub const PH: f32 = 72.0;
const FY: f32 = 308.0;
/// 제거 확인 + 앱 실행 중: 알림이 두 줄(설치 쪽과 같은 구조, 결정 12)이라 상자 아래와 단추 줄 사이를 지키려고 창을
/// 이만큼 늘린다. 데이터 지우기 켬(도움말 두 줄)에서 상자 끝 316 → 단추 줄 348(32 DIP), 끔은 300 → 348
const UN_RUNNING_GROW: f32 = 40.0;
const CT: f32 = 80.0;
/// 단추 줄 상태 글(버전 줄)이 단추 왼쪽 남은 폭에 들어가지 않을 때 단추 줄 위에 따로 한 줄을 두려고 창을 늘리는 높이.
/// 상태 글(16)은 단추 줄 위 24~8 DIP에 놓여 위 내용(원래 단추 줄 자리보다 8 DIP 위에서 끝남)과 12 DIP 이상, 단추와 8 DIP 떨어진다
const FOOTER_WRAP_GROW: f32 = 28.0;
/// 앱 아이콘 판은 그림 칸 안쪽 64/1024에서 시작한다(icons/icon-source.svg). 판 왼쪽 끝을 상자 왼쪽 끝(20)에
/// 맞추려고 아이콘 칸을 그만큼 왼쪽으로 옮긴다(r2: 판 x=26·상자 x=23으로 3px 어긋남)
const ICON_INSET: f32 = 64.0 / 1024.0;
const ID_BASE: u16 = 0x7100;
const WM_APP_SYNC: u32 = WM_APP + 0x31;
const WM_APP_PROGRESS: u32 = WM_APP + 0x32;
const WM_APP_REVEAL: u32 = WM_APP + 0x33;
const WM_APP_REPAINT: u32 = WM_APP + 0x34;
const WM_APP_HIDE_NSIS: u32 = WM_APP + 0x35;
/// rebuild 뒤 빌림 없이 그리기를 켜고 한 번에 그린다(결정 16)
const WM_APP_REBUILT: u32 = WM_APP + 0x36;
/// 진행 막대가 Ui를 빌리지 못해 미룬 그리기를 빌림이 풀린 뒤 다시 부탁한다(progress_proc, 결정 16·29)
const WM_APP_PROG_REPAINT: u32 = WM_APP + 0x37;
/// NSIS 표준 단추 붙잡기(nsis_btn_guard)의 SetWindowSubclass id
const SUBCLASS_NSIS_BTN: usize = 0xC5;
/// hide_nsis가 한 번 불린 뒤(면 창이 화면을 맡은 뒤)에만 표준 단추를 붙잡는다.
/// Ui 빌림(with)과 무관하게 읽으려고 따로 둔다(빌린 동안 NSIS가 단추를 보여도 막는다)
static NSIS_GUARD: AtomicBool = AtomicBool::new(false);
static REPAINT_PENDING: AtomicBool = AtomicBool::new(false);

/// Ui를 빌린 동안 그리기 요청이 오면(동기 그리기) 빌림이 풀린 뒤 다시 그린다
fn defer_repaint() {
    if !REPAINT_PENDING.swap(true, Ordering::SeqCst) {
        let s = SURFACE.load(Ordering::SeqCst) as HWND;
        if !s.is_null() {
            unsafe { PostMessageW(s, WM_APP_REPAINT, 0, 0) };
        }
    }
}
const TIMER_ANIM: usize = 0xC01;
const TIMER_RECHECK: usize = 0xC02;
const TIMER_COPIED: usize = 0xC03;
/// 첫 화면·제거 확인의 앱 실행 재검사 주기(ms, 결정 12·31)
const RECHECK_MS: u32 = 2000;

/// 재검사 주기. 시험 빌드만 `/CUISIM=recheck:<ms>`로 늘린다(installer-ui.nsh가 CUI_TEST일 때만 `sim.recheck`를 Set,
/// 릴리스 설치 파일에는 이 값이 없어 늘 2초). 누르는 순간 재기(결정 31)를 타이머와 경합 없이 밟게 하려는 것이라
/// 2초보다 짧게는 줄이지 않고, 10분을 넘기지 않는다(v12 리뷰 verification/decision-31/press-recheck)
fn recheck_interval(sim: Option<&str>) -> u32 {
    sim.and_then(|v| v.trim().parse::<u32>().ok())
        .filter(|&ms| ms > RECHECK_MS)
        .map_or(RECHECK_MS, |ms| ms.min(600_000))
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Install,
    Uninstall,
    Passive,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct R {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}
const fn r(x: f32, y: f32, w: f32, h: f32) -> R {
    R { x, y, w, h }
}
impl R {
    fn inflate(&self, d: f32) -> R {
        R {
            x: self.x - d,
            y: self.y - d,
            w: self.w + 2.0 * d,
            h: self.h + 2.0 * d,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Font {
    Name,
    Q15,
    Body,
    Bold,
    Small,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tc {
    Fg,
    Muted,
    Disabled,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Style {
    Primary,
    Outline,
    Danger,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum NKind {
    Danger,
    Warning,
    Info,
    Done,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum FaceKind {
    Box,
    Notice(NKind),
    Panel,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Ic {
    App,
    Notice(NKind),
}

#[derive(Clone, Debug, PartialEq)]
pub enum K {
    Text {
        font: Font,
        color: Tc,
        right: bool,
        path: bool,
        wrap: bool,
        lh: f32,
        bold_first: bool,
    },
    Button {
        style: Style,
        blocked: bool,
    },
    Expander {
        open: bool,
    },
    Check {
        on: bool,
        blocked: bool,
        sw: R,
        help: Option<String>,
    },
    Progress,
    Face(FaceKind),
    Sep,
    Icon(Ic),
}

#[derive(Clone, Debug)]
pub struct El {
    pub key: String,
    pub kind: K,
    pub r: R,
    pub text: String,
    pub name: Option<String>,
    pub desc: Option<String>,
    pub live: u8,
    pub tab: bool,
}

impl El {
    fn is_child(&self) -> bool {
        matches!(
            self.kind,
            K::Text { .. } | K::Button { .. } | K::Expander { .. } | K::Check { .. } | K::Progress
        )
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Screen {
    None,
    First,
    Progress,
    Done,
    LaunchFailed,
    Failed,
    Declined,
    UnConfirm,
    UnDone,
}

struct Ctl {
    key: String,
    hwnd: HWND,
    id: u16,
    class: &'static str,
    hot: bool,
    // 면색 보간(M4)
    face_from: Rgb,
    face_to: Rgb,
    face_t0: Option<Instant>,
    // 확인란 체크 진행(M3): 0=끔 1=켬
    knob_from: f32,
    knob_to: f32,
    knob_t0: Option<Instant>,
    // 꺾쇠(M6)
    chev_from: f32,
    chev_to: f32,
    chev_t0: Option<Instant>,
}

struct Fonts {
    name: HFONT,
    q15: HFONT,
    body: HFONT,
    bold: HFONT,
    small: HFONT,
}

impl Fonts {
    fn get(&self, f: Font) -> HFONT {
        match f {
            Font::Name => self.name,
            Font::Q15 => self.q15,
            Font::Body => self.body,
            Font::Bold => self.bold,
            Font::Small => self.small,
        }
    }
    fn free(&self) {
        unsafe {
            for f in [self.name, self.q15, self.body, self.bold, self.small] {
                if !f.is_null() {
                    DeleteObject(f);
                }
            }
        }
    }
}

#[derive(Default)]
struct Prog {
    plan: Vec<(String, f64, f64)>,
    stage: String,
    status: String,
    /// 보간(결정 30, progress.rs). 시간은 EPOCH부터 잰 초
    interp: progress::Interp,
    cancel: bool,
    /// 복사 단계에서 [취소]를 눌러 되돌리기를 기다리는 중(상태 줄 `cuiStepCancelling`)
    cancelling: bool,
    /// 끝을 모르는 단계(결정 29)가 시작한 때. 불확정 막대 위치와 경과 줄이 이것으로 잰다
    ind_since: Option<Instant>,
    last_pct: u32,
    announced: u32,
    /// 경과 줄에 마지막으로 쓴 값(움직임 켬: 분, 움직임 끔: 10초 단위 초)
    ind_shown: u64,
}

/// 보간 시계의 기준점
static EPOCH: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
fn now_s() -> f64 {
    EPOCH.get_or_init(Instant::now).elapsed().as_secs_f64()
}

/// 진행 공유 상태(설치 스레드 → GUI 스레드)
#[derive(Default)]
pub struct Shared {
    pub plan: Vec<(String, f64)>,
    pub stage: String,
    pub frac: f64,
    pub done_bytes: u64,
    pub total_bytes: Option<u64>,
    pub complete: bool,
    pub cancel: bool,
    /// 이 단계의 [취소]를 더 받지 않는다(복사 단계의 되돌림 끝 지점, `cui::CancelPoint`). 단계가 바뀌면 비운다
    pub cancel_closed: bool,
    pub dirty: bool,
}

pub static SHARED: Mutex<Shared> = Mutex::new(Shared {
    plan: Vec::new(),
    stage: String::new(),
    frac: 0.0,
    done_bytes: 0,
    total_bytes: None,
    complete: false,
    cancel: false,
    cancel_closed: false,
    dirty: false,
});

pub static SURFACE: AtomicIsize = AtomicIsize::new(0);
pub static MAIN: AtomicIsize = AtomicIsize::new(0);
static PASS: AtomicBool = AtomicBool::new(false);
/// 창 제목(널 끝 UTF-16). NSIS가 페이지를 바꿀 때 제목에 부제(한국어 언어 파일은 공백)를 붙여 다시 쓰므로
/// 주 창 WM_SETTEXT에서 이 값으로 바꿔 쓴다(r2 실측: 제거 확인 화면 제목 끝에 공백이 붙었다)
static CAPTION: Mutex<Vec<u16>> = Mutex::new(Vec::new());
static KB: AtomicBool = AtomicBool::new(false);
/// 시스템 "항상 포커스 표시"(SPI_GETKEYBOARDCUES). 켜져 있으면 입력 방식과 상관없이 링을 그린다(spec §9.2)
static CUES: AtomicBool = AtomicBool::new(false);
static HOOK: AtomicIsize = AtomicIsize::new(0);
static GUI_THREAD: AtomicU32 = AtomicU32::new(0);

pub struct Ui {
    pub kind: Kind,
    pub main: HWND,
    pub surface: HWND,
    pub s: HashMap<String, String>,
    pub v: HashMap<String, String>,
    pal: Palette,
    dpi: u32,
    anim: bool,
    win11: bool,
    fonts: Fonts,
    pub screen: Screen,
    els: Vec<El>,
    ctls: Vec<Ctl>,
    ids: HashMap<String, u16>,
    next_id: u16,
    // 첫 화면
    pub instdir: String,
    pub free: Option<u64>,
    pub writable: bool,
    pub app: AppState,
    pub shortcut: bool,
    pub launch: bool,
    pub data: bool,
    pub details: bool,
    copied: bool,
    pub action: String,
    prog: Prog,
    fade_t0: Option<Instant>,
    revealed: bool,
    icons: HashMap<i32, HICON>,
    focus_key: Option<String>,
    shown_notice: Option<String>,
    notice_t0: Option<Instant>,
    notice_from: f32,
    notice_to: f32,
    /// M2 상자 이동(spec M2, 결정 16): 움직이는 요소의 옛 y(DIP). 비어 있지 않으면 `tween_t0`부터 200ms 동안
    /// 옛 y에서 새 y(`tween_final`)로 옮긴다
    tween_t0: Option<Instant>,
    tween_from: HashMap<String, f32>,
    /// 이동이 끝났을 때의 배치(rebuild 결과)
    tween_final: Vec<El>,
    /// 사라지는 알림(옛 배치의 notice.*). 이동하는 동안 면·아이콘·글을 α 1 → 0으로 그린다
    tween_out: Vec<El>,
    /// 이동하는 동안 미룬 알림 낭독(notice.text). 이동이 끝나고 글 컨트롤이 다시 보이면 보낸다
    announce_after: std::cell::Cell<bool>,
    /// 화면에 들어설 때 보낼 알림 낭독(`entry_announce`). `show`가 정하고 WM_APP_SYNC가 첫 포커스를 둔 뒤 보낸다
    entry_pending: Option<&'static str>,
    taskbar: *mut c_void,
    acc: *mut c_void,
    placed: bool,
    /// 텍스트 크기(접근성 TextScaleFactor)를 배치 전체에 곱하는 값. 작업 영역에 들어가는 만큼만(1.0 이상)
    tscale: f32,
    /// 창을 아래로 늘린 높이(DIP). 한 번 늘리면 다음 화면에서도 그대로 둔다(화면이 바뀔 때 창이 줄었다 늘었다 하지 않게)
    grow: f32,
    /// 마지막으로 조립한 화면의 단추 줄 상태 글이 단추 줄 위 따로 된 줄로 내려갔는지(`footer_status_rect`).
    /// rebuild가 창 높이를 정할 때 쓴다
    ftr_wrap: std::cell::Cell<bool>,
    /// 잘린 경로 줄의 툴팁 창(처음 필요할 때 만든다)과 지금 단 도구 id
    tip: HWND,
    tip_ids: Vec<usize>,
}

struct Cell(UnsafeCell<Option<Ui>>, AtomicBool);
unsafe impl Sync for Cell {}
static UI: Cell = Cell(UnsafeCell::new(None), AtomicBool::new(false));
/// Ui가 빌려져 있어 다시 넣은 클릭 수(연속). 상한을 넘으면 버린다(모달 루프 안에서 헛돌지 않게)
static CLICK_REQUEUE: AtomicU32 = AtomicU32::new(0);
const CLICK_REQUEUE_MAX: u32 = 200;
/// 진행 막대가 Ui를 빌리지 못해 미룬 그리기 수(연속). 상한을 넘으면 더 부탁하지 않는다(모달 루프 안에서 헛돌지 않게)
static PROG_REQUEUE: AtomicU32 = AtomicU32::new(0);

/// GUI 스레드에서만, 다시 들어오지 않을 때만 Ui를 빌린다
pub fn with<T>(f: impl FnOnce(&mut Ui) -> T) -> Option<T> {
    if unsafe { GetCurrentThreadId() } != GUI_THREAD.load(Ordering::SeqCst) {
        return None;
    }
    if UI.1.swap(true, Ordering::SeqCst) {
        return None;
    }
    // 패닉으로 풀려도 빌림 표시를 되돌린다
    struct Release;
    impl Drop for Release {
        fn drop(&mut self) {
            UI.1.store(false, Ordering::SeqCst);
        }
    }
    let _release = Release;
    unsafe { (*UI.0.get()).as_mut().map(f) }
}

fn sc(dpi: u32) -> f32 {
    dpi.max(96) as f32 / 96.0
}
fn px(v: f32, s: f32) -> i32 {
    (v * s).round() as i32
}
fn prect(r: &R, s: f32) -> RECT {
    RECT {
        left: px(r.x, s),
        top: px(r.y, s),
        right: px(r.x + r.w, s),
        bottom: px(r.y + r.h, s),
    }
}

fn lo(v: usize) -> u16 {
    (v & 0xFFFF) as u16
}
fn hi(v: usize) -> u16 {
    ((v >> 16) & 0xFFFF) as u16
}

/// 시험 때만: CUI_LOG 환경 변수가 있으면 한 줄 남긴다
/// dbg 기록의 시각(플러그인을 처음 부른 뒤 ms)
pub fn log_ms() -> u128 {
    EPOCH.get_or_init(Instant::now).elapsed().as_millis()
}

pub fn dbg(msg: &str) {
    if let Ok(path) = std::env::var("CUI_LOG") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
        {
            let _ = writeln!(f, "{msg}");
        }
    }
}

// ---------------------------------------------------------------- 만들기

/// 주 창에 면 창을 붙이고 창 틀을 정한다
pub fn init(main: HWND, kind: Kind, strings: HashMap<String, String>) -> Result<(), String> {
    dbg(&format!("init {kind:?} strings={}", strings.len()));
    unsafe {
        GUI_THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
        // 시험 때만: CUI_LOG 환경 변수가 있으면 패닉을 그 파일에 남긴다(릴리스 동작에는 영향 없음)
        if let Ok(path) = std::env::var("CUI_LOG") {
            std::panic::set_hook(Box::new(move |info| {
                use std::io::Write;
                if let Ok(mut f) = std::fs::OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(&path)
                {
                    let _ = writeln!(f, "{info}");
                }
            }));
        }
        CoInitializeEx(null(), COINIT_APARTMENTTHREADED as u32);
        gfx::startup();
        let icc = INITCOMMONCONTROLSEX {
            dwSize: core::mem::size_of::<INITCOMMONCONTROLSEX>() as u32,
            // ICC_TAB_CLASSES: 잘린 경로의 툴팁(tooltips_class32)
            dwICC: ICC_PROGRESS_CLASS | ICC_STANDARD_CLASSES | ICC_TAB_CLASSES,
        };
        InitCommonControlsEx(&icc);
        let hinst = module();
        let cls = wide("CuiSurface");
        let wc = WNDCLASSEXW {
            cbSize: core::mem::size_of::<WNDCLASSEXW>() as u32,
            style: 0,
            lpfnWndProc: Some(surface_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinst,
            hIcon: null_mut(),
            hCursor: LoadCursorW(null_mut(), IDC_ARROW),
            hbrBackground: null_mut(),
            lpszMenuName: null(),
            lpszClassName: cls.as_ptr(),
            hIconSm: null_mut(),
        };
        RegisterClassExW(&wc);
        let surface = CreateWindowExW(
            WS_EX_CONTROLPARENT | WS_EX_NOPARENTNOTIFY,
            cls.as_ptr(),
            null(),
            WS_CHILD | WS_VISIBLE | WS_CLIPCHILDREN,
            0,
            0,
            10,
            10,
            main,
            null_mut(),
            hinst,
            null(),
        );
        if surface.is_null() {
            return Err(format!("surface {}", GetLastError()));
        }
        SURFACE.store(surface as isize, Ordering::SeqCst);
        MAIN.store(main as isize, Ordering::SeqCst);
        let win11 = theme::build() >= 22000;
        let face_text = if gfx::has_face("Segoe UI Variable Text") {
            "Segoe UI Variable Text"
        } else {
            "Segoe UI"
        };
        let _ = face_text;
        let mut ui = Ui {
            kind,
            main,
            surface,
            s: strings,
            v: HashMap::new(),
            pal: theme::current(),
            dpi: GetDpiForWindow(main).max(96),
            anim: theme::animations_on(),
            win11,
            fonts: Fonts {
                name: null_mut(),
                q15: null_mut(),
                body: null_mut(),
                bold: null_mut(),
                small: null_mut(),
            },
            screen: Screen::None,
            els: Vec::new(),
            ctls: Vec::new(),
            ids: HashMap::new(),
            next_id: ID_BASE,
            instdir: String::new(),
            free: None,
            writable: true,
            app: AppState::None,
            shortcut: true,
            launch: true,
            data: false,
            details: false,
            copied: false,
            action: String::new(),
            prog: Prog::default(),
            fade_t0: None,
            revealed: kind == Kind::Passive,
            icons: HashMap::new(),
            focus_key: None,
            shown_notice: None,
            notice_t0: None,
            notice_from: 0.0,
            notice_to: 0.0,
            tween_t0: None,
            tween_from: HashMap::new(),
            tween_final: Vec::new(),
            tween_out: Vec::new(),
            announce_after: std::cell::Cell::new(false),
            entry_pending: None,
            taskbar: null_mut(),
            acc: null_mut(),
            placed: false,
            tscale: 1.0,
            grow: 0.0,
            ftr_wrap: std::cell::Cell::new(false),
            tip: null_mut(),
            tip_ids: Vec::new(),
        };
        // 포커스 링의 처음 상태(결정 15·D36: 키보드로 왔을 때만): 시스템 "항상 포커스 표시"가 켜져 있으면 늘 그리고,
        // 아니면 이 창에서 키 입력(msg_hook)이 처음 들어올 때까지 그리지 않는다. 창을 만들 때의 WM_QUERYUISTATE는
        // 이 창이 아니라 PC의 마지막 입력(다른 창에서 친 키)을 반영해, 마우스로 연 창에도 링이 그려졌다(v1-52438309 리뷰)
        CUES.store(theme::keyboard_cues(), Ordering::SeqCst);
        KB.store(false, Ordering::SeqCst);
        ui.tscale = ui.calc_tscale();
        ui.make_fonts();
        // 창 틀
        // 최대화·크기 조절은 끈다(고정 크기 창). 최소화는 남긴다: 오래 걸리는 진행(WebView2 설치는 최대 30분)을
        // 치워 두고 다른 일을 할 수 있게(Win32 Dialog Boxes "Modeless progress dialogs: Have a Minimize button",
        // v13 리뷰 progress/window/minimize). 업데이트 창(passive)은 시스템 메뉴가 없어 캡션 단추를 두지 않는다(결정 8)
        let mut style = GetWindowLongW(main, GWL_STYLE) as u32;
        style &= !(WS_MAXIMIZEBOX | WS_THICKFRAME);
        if kind == Kind::Passive {
            style &= !WS_MINIMIZEBOX;
        } else {
            style |= WS_MINIMIZEBOX;
        }
        let mut ex = GetWindowLongW(main, GWL_EXSTYLE) as u32;
        if kind == Kind::Passive {
            style &= !WS_SYSMENU;
            ex |= WS_EX_NOACTIVATE | WS_EX_APPWINDOW;
        } else {
            ex |= WS_EX_LAYERED;
        }
        SetWindowLongW(main, GWL_STYLE, style as i32);
        SetWindowLongW(main, GWL_EXSTYLE, ex as i32);
        if kind != Kind::Passive {
            SetLayeredWindowAttributes(main, 0, 0, LWA_ALPHA);
        }
        // 대화상자 자동 배율과 겹치지 않게(Windows 10 1803+)
        set_dialog_dpi_behavior(main);
        SetWindowSubclass(main, Some(main_proc), 1, 0);
        let hook = SetWindowsHookExW(
            WH_GETMESSAGE,
            Some(msg_hook),
            null_mut(),
            GetCurrentThreadId(),
        );
        HOOK.store(hook as isize, Ordering::SeqCst);
        ui.apply_dwm();
        ui.taskbar = make_taskbar();
        ui.acc = make_acc();
        *UI.0.get() = Some(ui);
        with(|ui| ui.fit_window(true));
    }
    Ok(())
}

fn module() -> HINSTANCE {
    unsafe {
        let mut h: HMODULE = null_mut();
        windows_sys::Win32::System::LibraryLoader::GetModuleHandleExW(
            windows_sys::Win32::System::LibraryLoader::GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS
                | windows_sys::Win32::System::LibraryLoader::GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
            module as *const u16,
            &mut h,
        );
        if h.is_null() {
            GetModuleHandleW(null())
        } else {
            h
        }
    }
}

pub fn this_module() -> HMODULE {
    module()
}

fn set_dialog_dpi_behavior(h: HWND) {
    unsafe {
        let u = wide("user32.dll");
        let m = GetModuleHandleW(u.as_ptr());
        if m.is_null() {
            return;
        }
        let f = windows_sys::Win32::System::LibraryLoader::GetProcAddress(
            m,
            c"SetDialogDpiChangeBehavior".as_ptr() as *const u8,
        );
        if let Some(f) = f {
            let f: unsafe extern "system" fn(HWND, u32, u32) -> i32 = core::mem::transmute(f);
            f(h, 1, 1);
        }
    }
}

// 공개 Windows 인터페이스 ID(SDK 헤더 값). windows-sys는 인터페이스 IID를 싣지 않는다
const IID_ITASKBARLIST3: GUID = GUID::from_u128(0xea1afb91_9e28_4b86_90e9_9e9f8a5eefaf);
const IID_IACCPROPSERVICES: GUID = GUID::from_u128(0x6e26e776_04f0_495d_80e4_3330352e3169);

unsafe fn vfn<F: Copy>(obj: *mut c_void, idx: usize) -> F {
    unsafe {
        let vt = *(obj as *const *const *const c_void);
        let f = *vt.add(idx);
        core::mem::transmute_copy::<*const c_void, F>(&f)
    }
}

fn make_taskbar() -> *mut c_void {
    unsafe {
        let mut p: *mut c_void = null_mut();
        let clsid = windows_sys::Win32::UI::Shell::TaskbarList;
        if CoCreateInstance(
            &clsid,
            null_mut(),
            CLSCTX_INPROC_SERVER,
            &IID_ITASKBARLIST3,
            &mut p,
        ) != 0
            || p.is_null()
        {
            return null_mut();
        }
        let init: unsafe extern "system" fn(*mut c_void) -> i32 = vfn(p, 3);
        if init(p) != 0 {
            return null_mut();
        }
        p
    }
}

fn make_acc() -> *mut c_void {
    unsafe {
        let mut p: *mut c_void = null_mut();
        if CoCreateInstance(
            &CLSID_AccPropServices,
            null_mut(),
            CLSCTX_INPROC_SERVER,
            &IID_IACCPROPSERVICES,
            &mut p,
        ) != 0
        {
            return null_mut();
        }
        p
    }
}

impl Ui {
    fn str(&self, k: &str) -> String {
        self.s.get(k).cloned().unwrap_or_else(|| k.to_string())
    }
    fn val(&self, k: &str) -> String {
        self.v.get(k).cloned().unwrap_or_default()
    }
    fn recheck_ms(&self) -> u32 {
        recheck_interval(self.v.get("sim.recheck").map(String::as_str))
    }
    fn s_(&self) -> f32 {
        sc(self.dpi) * self.tscale
    }

    /// 텍스트 크기(100~225%)를 글자와 배치에 함께 곱한다(spec §12.3: 글자가 커져도 잘리지 않게 칸도 같이).
    /// 창이 작업 영역을 넘으면 넘지 않는 만큼까지만 곱한다(1.0 아래로는 내리지 않는다, app.md 구현 중 변경 136 (가))
    fn calc_tscale(&self) -> f32 {
        let t = theme::text_scale() as f32 / 100.0;
        if t <= 1.0 {
            return 1.0;
        }
        unsafe {
            let mon = if self.placed {
                MonitorFromWindow(self.main, MONITOR_DEFAULTTONEAREST)
            } else {
                let mut pt = POINT { x: 0, y: 0 };
                GetCursorPos(&mut pt);
                MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST)
            };
            let mut mi: MONITORINFO = core::mem::zeroed();
            mi.cbSize = core::mem::size_of::<MONITORINFO>() as u32;
            GetMonitorInfoW(mon, &mut mi);
            let wa = mi.rcWork;
            let mut fr = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            let style = GetWindowLongW(self.main, GWL_STYLE) as u32;
            let ex = GetWindowLongW(self.main, GWL_EXSTYLE) as u32;
            AdjustWindowRectExForDpi(&mut fr, style, 0, ex, self.dpi);
            let s0 = sc(self.dpi);
            // 설치·제거 창(큰 쪽)을 기준으로 정해 passive 실패로 창이 커져도 배율이 바뀌지 않게 한다
            let fit_h =
                ((wa.bottom - wa.top) - (fr.bottom - fr.top)) as f32 / ((H + self.grow) * s0);
            let fit_w = ((wa.right - wa.left) - (fr.right - fr.left)) as f32 / (W * s0);
            t.min(fit_h).min(fit_w).max(1.0)
        }
    }
    fn hc(&self) -> bool {
        self.pal.mode == Mode::Contrast
    }

    fn make_fonts(&mut self) {
        self.fonts.free();
        // 텍스트 크기는 s_()에 들어 있다(배치와 함께 곱한다)
        let s = self.s_();
        let (text, small) = if gfx::has_face("Segoe UI Variable Text") {
            ("Segoe UI Variable Text", "Segoe UI Variable Small")
        } else {
            ("Segoe UI", "Segoe UI")
        };
        let f = |face: &str, size: f32, w: i32| {
            let px = (size * s).round() as i32;
            let face = if face != "Segoe UI" && !gfx::hangul_ok(face, px) {
                "Segoe UI"
            } else {
                face
            };
            gfx::make_font(face, px, w)
        };
        self.fonts = Fonts {
            name: f(text, 17.0, 600),
            q15: f(text, 15.0, 600),
            body: f(text, 13.0, 400),
            bold: f(text, 13.0, 600),
            small: f(small, 12.0, 400),
        };
    }

    fn apply_dwm(&self) {
        unsafe {
            let build = theme::build();
            let hc = self.hc();
            if !hc && build >= 19041 {
                let dark: i32 = (self.pal.mode == Mode::Dark) as i32;
                DwmSetWindowAttribute(self.main, 20, &dark as *const _ as *const c_void, 4);
            }
            if !hc && build >= 22000 {
                let cap = theme::to_colorref(self.pal.bg);
                // 캡션 글자색은 OS 기본(DWMWA_COLOR_DEFAULT)에 둔다: 고정색을 주면 비활성 창에서도 제목이 진하게 남아
                // 흐려진 [×]만 비활성처럼 보였다(r2: 결과 화면 [×]가 흐림 = 실제로는 비활성 창). 라이트·다크 글자는 OS가 고른다
                let txt: u32 = 0xFFFFFFFF;
                DwmSetWindowAttribute(self.main, 35, &cap as *const _ as *const c_void, 4);
                DwmSetWindowAttribute(self.main, 36, &txt as *const _ as *const c_void, 4);
            } else if build >= 22000 {
                // 고대비: 기본 캡션으로 되돌린다(DWMWA_COLOR_DEFAULT)
                let def: u32 = 0xFFFFFFFF;
                DwmSetWindowAttribute(self.main, 35, &def as *const _ as *const c_void, 4);
                DwmSetWindowAttribute(self.main, 36, &def as *const _ as *const c_void, 4);
                let dark: i32 = 0;
                DwmSetWindowAttribute(self.main, 20, &dark as *const _ as *const c_void, 4);
            }
        }
    }

    fn client(&self) -> (f32, f32) {
        if self.kind == Kind::Passive && self.screen != Screen::Failed {
            (PW, PH)
        } else {
            (W, H + self.grow)
        }
    }

    /// 창 크기(클라이언트 DIP → 바깥 px), 처음이면 커서 모니터 작업 영역 가운데
    fn fit_window(&mut self, center: bool) {
        unsafe {
            let s = self.s_();
            let (cw, ch) = self.client();
            let mut rc = RECT {
                left: 0,
                top: 0,
                right: px(cw, s),
                bottom: px(ch, s),
            };
            let style = GetWindowLongW(self.main, GWL_STYLE) as u32;
            let ex = GetWindowLongW(self.main, GWL_EXSTYLE) as u32;
            AdjustWindowRectExForDpi(&mut rc, style, 0, ex, self.dpi);
            let (ow, oh) = (rc.right - rc.left, rc.bottom - rc.top);
            if center || !self.placed {
                let mut pt = POINT { x: 0, y: 0 };
                GetCursorPos(&mut pt);
                let mon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
                let mut mi: MONITORINFO = core::mem::zeroed();
                mi.cbSize = core::mem::size_of::<MONITORINFO>() as u32;
                GetMonitorInfoW(mon, &mut mi);
                let wa = mi.rcWork;
                let x = wa.left + ((wa.right - wa.left) - ow) / 2;
                let y = (wa.top + ((wa.bottom - wa.top) - oh) / 2).max(wa.top);
                SetWindowPos(
                    self.main,
                    null_mut(),
                    x,
                    y,
                    ow,
                    oh,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
                self.placed = true;
            } else {
                // 자리는 그대로 두되 늘어난 창(제거 확인 + 앱 실행 중 등)이 작업 영역 아래로 넘치면 위로 올린다
                let mut wr = gfx::null_rect();
                GetWindowRect(self.main, &mut wr);
                let mon = MonitorFromWindow(self.main, MONITOR_DEFAULTTONEAREST);
                let mut mi: MONITORINFO = core::mem::zeroed();
                mi.cbSize = core::mem::size_of::<MONITORINFO>() as u32;
                GetMonitorInfoW(mon, &mut mi);
                let wa = mi.rcWork;
                let y = wr.top.min(wa.bottom - oh).max(wa.top);
                SetWindowPos(
                    self.main,
                    null_mut(),
                    wr.left,
                    y,
                    ow,
                    oh,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
            let mut cr = gfx::null_rect();
            GetClientRect(self.main, &mut cr);
            SetWindowPos(
                self.surface,
                HWND_TOP,
                0,
                0,
                cr.right,
                cr.bottom,
                SWP_NOACTIVATE,
            );
        }
    }

    /// NSIS 컨트롤(머리·표준 단추·안쪽 대화상자)을 숨긴다. 면 창만 보인다.
    /// 표준 단추(1 다음·2 취소·3 뒤로)는 NSIS가 페이지·섹션 단계에서 다시 ShowWindow하므로
    /// (Win10 실기 '마무리하는 중'에 [< 뒤로]가 드러남) 숨긴 채로 붙잡아 둔다(`nsis_btn_guard`)
    fn hide_nsis(&self) {
        NSIS_GUARD.store(true, Ordering::SeqCst);
        unsafe {
            for id in [1, 2, 3] {
                let b = GetDlgItem(self.main, id);
                if !b.is_null() {
                    // 같은 proc·id로 다시 부르면 덮어쓸 뿐이라 여러 번 불러도 된다
                    SetWindowSubclass(b, Some(nsis_btn_guard), SUBCLASS_NSIS_BTN, 0);
                }
            }
            let mut c = GetWindow(self.main, GW_CHILD);
            while !c.is_null() {
                if c != self.surface {
                    ShowWindow(c, SW_HIDE);
                }
                c = GetWindow(c, GW_HWNDNEXT);
            }
            SetWindowPos(
                self.surface,
                HWND_TOP,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
    }

    // ------------------------------------------------------------ 화면 조립

    fn measure(&self, font: Font, s: &str) -> f32 {
        unsafe {
            let dc = GetDC(self.surface);
            let w = gfx::text_width(dc, self.fonts.get(font), s);
            ReleaseDC(self.surface, dc);
            w as f32 / self.s_()
        }
    }

    fn btn_w(&self, label: &str) -> f32 {
        (self.measure(Font::Body, label).ceil() + 24.0).max(64.0)
    }

    fn text(&self, key: &str, rr: R, text: &str, font: Font, color: Tc) -> El {
        let lh = rr.h;
        El {
            key: key.into(),
            kind: K::Text {
                font,
                color,
                right: false,
                path: false,
                wrap: false,
                lh,
                bold_first: false,
            },
            r: rr,
            text: text.into(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        }
    }

    fn header(&self, out: &mut Vec<El>) {
        let name = self.val("product");
        if self.kind == Kind::Passive && self.screen == Screen::Progress {
            out.push(El {
                key: "p.icon".into(),
                kind: K::Icon(Ic::App),
                r: r(20.0, 20.0, 32.0, 32.0),
                text: String::new(),
                name: None,
                desc: None,
                live: 0,
                tab: false,
            });
            return;
        }
        out.push(El {
            key: "hdr.icon".into(),
            kind: K::Icon(Ic::App),
            r: r(20.0 - ICON_INSET * 48.0, 20.0, 48.0, 48.0),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        out.push(self.text(
            "hdr.name",
            r(84.0, 24.0, 416.0, 22.0),
            &name,
            Font::Name,
            Tc::Fg,
        ));
        let ver = fmt::fill(
            &self.str("cuiVersion"),
            &[("version", &self.val("version"))],
        );
        out.push(self.text(
            "hdr.ver",
            r(84.0, 48.0, 416.0, 16.0),
            &ver,
            Font::Small,
            Tc::Muted,
        ));
    }

    /// 알림 한 장. lines[0]이 제목이면 bold. 돌려주는 값은 높이
    // 그리기 원시 연산은 GDI+ 인자(위치·크기·반경·색 등)를 그대로 받는다
    #[allow(clippy::too_many_arguments)]
    fn notice(
        &self,
        out: &mut Vec<El>,
        key: &str,
        kind: NKind,
        lines: &[String],
        titled: bool,
        y: f32,
        live: u8,
    ) -> f32 {
        let s = self.s_();
        // 고대비도 선 아이콘을 창 글자 색으로 그린다(경고·오류·정보를 모양으로 가른다, Win10 실기 #23). 글자 자리는 라이트·다크와 같다
        let (tx, tw) = (60.0, 428.0);
        let width_px = (tw * s) as i32;
        let mut all: Vec<String> = Vec::new();
        let mut first_bold = false;
        for (i, l) in lines.iter().enumerate() {
            let font = if titled && i == 0 {
                Font::Bold
            } else {
                Font::Body
            };
            let fh = self.fonts.get(font);
            let dc = unsafe { GetDC(self.surface) };
            let mut m = |t: &str| gfx::text_width(dc, fh, t);
            let wrapped = fmt::wrap_keep_all(l, width_px, &mut m);
            unsafe { ReleaseDC(self.surface, dc) };
            if titled && i == 0 {
                first_bold = true;
            }
            all.extend(wrapped);
        }
        let h = 16.0 + 20.0 * all.len() as f32;
        out.push(El {
            key: format!("{key}.face"),
            kind: K::Face(FaceKind::Notice(kind)),
            r: r(20.0, y, 480.0, h),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        out.push(El {
            key: format!("{key}.icon"),
            kind: K::Icon(Ic::Notice(kind)),
            r: r(32.0, y + 8.0, 20.0, 20.0),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        out.push(El {
            key: format!("{key}.text"),
            kind: K::Text {
                font: Font::Body,
                color: Tc::Fg,
                right: false,
                path: false,
                wrap: false,
                lh: 20.0,
                bold_first: first_bold,
            },
            r: r(tx, y + 8.0, tw, 20.0 * all.len() as f32),
            text: all.join("\n"),
            // 접근성 이름은 원문 줄(배율·글자 크기에 따라 문장 중간에서 끊기지 않게). 줄바꿈은 그리기에만 쓴다
            name: Some(lines.join("\n")),
            desc: None,
            live,
            tab: false,
        });
        h
    }

    // 그리기 원시 연산은 GDI+ 인자(위치·크기·반경·색 등)를 그대로 받는다
    #[allow(clippy::too_many_arguments)]
    fn button(
        &self,
        key: &str,
        label: &str,
        style: Style,
        blocked: bool,
        x: f32,
        y: f32,
        w: f32,
    ) -> El {
        El {
            key: key.into(),
            kind: K::Button { style, blocked },
            r: r(x, y, w, 28.0),
            text: label.into(),
            name: None,
            desc: None,
            live: 0,
            tab: true,
        }
    }

    /// 단추 줄: 왼쪽 무리(x 20부터), 오른쪽 무리(오른쪽 끝 500에서 왼쪽으로), 상태 글
    fn footer(
        &self,
        out: &mut Vec<El>,
        left: &[(&str, String, Style, bool)],
        right: &[(&str, String, Style, bool)],
        status: Option<String>,
    ) {
        let mut x = 20.0;
        for (k, l, st, b) in left {
            let w = if *k == "ftr.copy" {
                self.btn_w(&self.str("action.copyReport"))
                    .max(self.btn_w(&self.str("action.copied")))
            } else {
                self.btn_w(l)
            };
            out.push(self.button(k, l, *st, *b, x, FY + self.grow, w));
            x += w + 8.0;
        }
        let ws: Vec<f32> = right.iter().map(|(_, l, _, _)| self.btn_w(l)).collect();
        let total: f32 = ws.iter().sum::<f32>() + 8.0 * (ws.len().saturating_sub(1)) as f32;
        let mut rx = 500.0 - total;
        let first_x = rx;
        let mut btns = Vec::new();
        for (i, (k, l, st, b)) in right.iter().enumerate() {
            btns.push(self.button(k, l, *st, *b, rx, FY + self.grow, ws[i]));
            rx += ws[i] + 8.0;
        }
        if let Some(st) = status {
            // 줄임표로 자르지 않는다: 버전 줄('설치된 버전 {old} · 새 버전 {new}', 결정 7)은 잘리면 고를 근거가 사라진다.
            // 넓은 단추(예: [앱을 닫고 낮은 버전으로 설치])에 밀려 들어가지 않으면 단추 줄 위 따로 된 줄로 내린다
            // (v10 리뷰 first/downgrade-running/footer-version). 창은 rebuild가 FOOTER_WRAP_GROW만큼 늘린다
            let tw = self.measure(Font::Body, &st).ceil();
            let (rc, wrap) = footer_status_rect(tw, first_x, self.grow);
            if wrap {
                self.ftr_wrap.set(true);
            }
            dbg(&format!(
                "ftr status tw={tw:.1} w={:.1} wrap={}",
                rc.w, wrap as u8
            ));
            out.push(self.text("ftr.status", rc, &st, Font::Body, Tc::Muted));
        }
        out.extend(btns);
    }

    fn need(&self) -> u64 {
        self.val("need").parse().unwrap_or(0)
    }

    fn fixed(&self) -> bool {
        self.val("mode") != "first"
    }

    /// passive 창의 상태 줄이 앱의 `update.installing`("설치하고 다시 시작하는 중", 결정 8)을 쓸 수 있는지.
    /// 업데이트(설치된 버전 < 이 버전)이고 /R(끝나면 앱을 다시 연다, installer.nsi `.onInstSuccess`)일 때만 참이다.
    /// `/P`만 준 처음 설치·같은 버전·/R 없는 업데이트는 설치 창과 같은 단계 문구(`stage_status`)를 쓴다(spec 250행:
    /// /P = passive, /UPDATE가 있으면 업데이트 모드. v6 리뷰 passive/first-install/caption-status-title)
    fn passive_update_line(&self) -> bool {
        self.kind == Kind::Passive && self.val("mode") == "update" && self.val("restart") == "1"
    }

    fn exes(&self) -> Vec<String> {
        self.val("exes")
            .split('|')
            .filter(|e| !e.is_empty())
            .map(|e| format!("{}\\{}", self.instdir.trim_end_matches('\\'), e))
            .collect()
    }

    pub fn recheck(&mut self) -> bool {
        let free = sys::free_space(&self.instdir);
        let free = match self.v.get("sim.free") {
            Some(f) if !f.is_empty() => f.parse().ok(),
            _ => free,
        };
        let writable = if self.v.get("sim.nowrite").is_some_and(|v| v == "1") {
            false
        } else {
            sys::can_write(&self.instdir)
        };
        let app = sys::app_state(&self.exes());
        let changed = free.map(|f| f >= self.need()) != self.free.map(|f| f >= self.need())
            || free.map(|f| fmt::file_size(f, 1024)) != self.free.map(|f| fmt::file_size(f, 1024))
            || writable != self.writable
            || (app != AppState::None) != (self.app != AppState::None);
        self.free = free;
        self.writable = writable;
        self.app = app;
        changed
    }

    fn no_space(&self) -> bool {
        self.free.is_some_and(|f| f < self.need())
    }

    /// 첫 화면(01~10)
    fn build_first(&self, out: &mut Vec<El>) {
        let mode = self.val("mode");
        let running = self.app != AppState::None;
        let msi = self.val("msi") == "1";
        let fixed = self.fixed();
        let (notice, nkind, nlines): (&str, NKind, Vec<String>) = if self.no_space() {
            (
                "nospace",
                NKind::Danger,
                // 업데이트 화면의 주 단추는 [업데이트]라 '다시 설치'가 아니라 '업데이트'를 시킨다(v7 리뷰 first/update-nospace)
                vec![self.str(if mode == "update" {
                    "cuiNoticeNoSpaceUpdate"
                } else if fixed {
                    "cuiNoticeNoSpaceFixed"
                } else {
                    "cuiNoticeNoSpace"
                })],
            )
        } else if !self.writable {
            // 다시 설치·업데이트는 폴더를 바꿀 수 없어(fixed, [변경…] 없음) '다른 폴더를 골라'가 거짓이다
            (
                "nowrite",
                NKind::Danger,
                vec![self.str(if fixed {
                    "cuiNoticeNoWriteFixed"
                } else {
                    "cuiNoticeNoWrite"
                })],
            )
        } else if mode == "downgrade" && running {
            (
                "downrun",
                NKind::Warning,
                vec![
                    self.str("cuiNoticeDowngrade"),
                    self.str("cuiNoticePauseLine"),
                ],
            )
        } else if mode == "downgrade" {
            ("down", NKind::Warning, vec![self.str("cuiNoticeDowngrade")])
        } else if running {
            (
                "running",
                NKind::Warning,
                // 두 줄: "앱이 열려 있어요." + 닫으면 받는 중인 영상·녹화가 어떻게 되는지(낮은 버전 + 실행 중과 같은 둘째 줄)
                vec![self.str("cuiNoticeRunning"), self.str("cuiNoticePauseLine")],
            )
        } else if msi {
            ("msi", NKind::Info, vec![self.str("cuiNoticeMsi")])
        } else {
            ("", NKind::Info, vec![])
        };
        let mut y = CT;
        if !notice.is_empty() {
            let live = if nkind == NKind::Danger { 2 } else { 1 };
            let h = self.notice(out, "notice", nkind, &nlines, false, y, live);
            y += h + 8.0;
        }
        let blocked = self.no_space() || !self.writable;
        // 설정 상자
        let bx = 20.0;
        out.push(El {
            key: "box".into(),
            kind: K::Face(FaceKind::Box),
            r: r(bx, y, 480.0, 146.0),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        let inner_y = y + 1.0;
        let inner_x = bx + 1.0;
        let is_default = self.instdir.eq_ignore_ascii_case(&self.val("defdir"));
        // 왼쪽 글(라벨·경로·공간)은 오른쪽 단추·'여기에 설치' 글의 왼쪽 끝에서 8 DIP 앞까지만 쓴다. 라벨을 고정 폭
        // 300으로 두었을 때 [기본 위치로] 위쪽 테두리와 겹쳐, 다시 그릴 때 라벨이 단추 모서리를 덮어 칠했다
        // (결정 2 겹침 금지, v6 리뷰 first/folder-changed/box.folder.default)
        let text_x = inner_x + 16.0;
        let right_edge = inner_x + 478.0 - 13.0;
        let right_left = if fixed {
            right_edge
                - self
                    .measure(Font::Small, &self.str("cuiInstalledHere"))
                    .ceil()
        } else {
            let cw = self.btn_w(&self.str("folder.change"));
            let dw = if is_default {
                0.0
            } else {
                self.btn_w(&self.str("cuiDefaultFolder")) + 8.0
            };
            right_edge - cw - dw
        };
        let (label_w, path_w) = folder_text_w(fixed || is_default, text_x, right_left);
        out.push(self.text(
            "box.folder.label",
            r(text_x, inner_y + 9.0, label_w, 16.0),
            &self.str("cuiFolderLabel"),
            Font::Body,
            Tc::Fg,
        ));
        let mut path = self.text(
            "box.folder.path",
            r(inner_x + 16.0, inner_y + 29.0, path_w, 16.0),
            &self.instdir,
            Font::Small,
            Tc::Muted,
        );
        if let K::Text { path: p, .. } = &mut path.kind {
            *p = true;
        }
        out.push(path);
        let need = fmt::file_size(self.need(), 1024);
        let free = self
            .free
            .map(|f| fmt::file_size(f, 1024))
            .unwrap_or_else(|| "-".into());
        let space = fmt::fill(
            &self.str("cuiSpaceLine"),
            &[("need", &need), ("free", &free)],
        );
        out.push(self.text(
            "box.folder.space",
            r(inner_x + 16.0, inner_y + 47.0, path_w, 16.0),
            &space,
            Font::Small,
            Tc::Muted,
        ));
        let mut btns_box = Vec::new();
        if fixed {
            let l = self.str("cuiInstalledHere");
            let w = self.measure(Font::Small, &l).ceil();
            let mut t = self.text(
                "box.folder.fixed",
                r(right_edge - w, inner_y + 28.0, w, 16.0),
                &l,
                Font::Small,
                Tc::Muted,
            );
            if let K::Text { right, .. } = &mut t.kind {
                *right = true;
            }
            out.push(t);
        } else {
            let cl = self.str("folder.change");
            let cw = self.btn_w(&cl);
            let cx = right_edge - cw;
            if !is_default {
                let dl = self.str("cuiDefaultFolder");
                let dw = self.btn_w(&dl);
                btns_box.push(self.button(
                    "box.folder.default",
                    &dl,
                    Style::Outline,
                    false,
                    cx - 8.0 - dw,
                    inner_y + 22.0,
                    dw,
                ));
            }
            let mut b = self.button(
                "box.folder.change",
                &cl,
                Style::Outline,
                false,
                cx,
                inner_y + 22.0,
                cw,
            );
            b.name = Some(self.str("cuiChangeName"));
            b.desc = Some(format!("{} {}", self.instdir, space));
            btns_box.push(b);
        }
        out.extend(btns_box);
        out.push(El {
            key: "box.sep1".into(),
            kind: K::Sep,
            r: r(inner_x, inner_y + 71.0, 478.0, 1.0),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        let noshortcut = self.val("noshortcut") == "1";
        out.push(El {
            key: "box.shortcut".into(),
            kind: K::Check {
                on: self.shortcut && !noshortcut,
                blocked: noshortcut,
                sw: r(inner_x + 16.0, inner_y + 80.0, 20.0, 20.0),
                help: None,
            },
            r: r(inner_x, inner_y + 72.0, 478.0, 36.0),
            text: self.str("cuiShortcutSwitch"),
            name: None,
            desc: None,
            live: 0,
            tab: true,
        });
        out.push(El {
            key: "box.sep2".into(),
            kind: K::Sep,
            r: r(inner_x, inner_y + 108.0, 478.0, 1.0),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        out.push(El {
            key: "box.launch".into(),
            kind: K::Check {
                on: self.launch,
                blocked: false,
                sw: r(inner_x + 16.0, inner_y + 117.0, 20.0, 20.0),
                help: None,
            },
            r: r(inner_x, inner_y + 109.0, 478.0, 36.0),
            text: self.str("cuiLaunchSwitch"),
            name: None,
            desc: None,
            live: 0,
            tab: true,
        });
        // 단추 줄
        let old = self.val("old");
        let ver = self.val("version");
        let status = match mode.as_str() {
            "reinstall" => Some(fmt::fill(
                &self.str("cuiInstalledVersion"),
                &[("old", &old)],
            )),
            "update" => Some(fmt::fill(
                &self.str("cuiUpdateVersions"),
                &[("old", &old), ("version", &ver)],
            )),
            // 낮은 버전도 두 버전을 한 줄에(결정 7): 머리의 버전과 눈으로 짝짓지 않고 [그대로 두기]와
            // [낮은 버전으로 설치] 사이를 고르게 한다(v8 리뷰 first/downgrade/footer-version). 다만 '새 버전'은
            // 업데이트에서만 참이라 이 설치 파일을 '설치 파일'로 부른다(v13 리뷰 first/downgrade/footer-version/new-label)
            "downgrade" => Some(fmt::fill(
                &self.str("cuiDowngradeVersions"),
                &[("old", &old), ("version", &ver)],
            )),
            _ => None,
        };
        let block_reason = if blocked {
            nlines.first().cloned()
        } else {
            None
        };
        let mut right: Vec<(&str, String, Style, bool)> = Vec::new();
        if mode == "downgrade" {
            let l = self.str(if running {
                "cuiCloseDowngrade"
            } else {
                "cuiDowngrade"
            });
            right.push(("ftr.secondary", l, Style::Outline, blocked));
            right.push(("ftr.primary", self.str("cuiKeep"), Style::Primary, false));
        } else {
            let key = match (mode.as_str(), running) {
                ("reinstall", false) => "cuiReinstall",
                ("reinstall", true) => "cuiCloseReinstall",
                ("update", false) => "cuiUpdate",
                ("update", true) => "cuiCloseUpdate",
                (_, true) => "cuiCloseInstall",
                _ => "cuiInstall",
            };
            right.push(("ftr.primary", self.str(key), Style::Primary, blocked));
            if blocked && fixed {
                // 폴더를 바꿀 수 없는 화면(다시 설치·업데이트)이 막히면 이 화면에서 할 수 있는 일이 없다. 캡션 ×·Esc를 찾게 두지 않고
                // 막힌 주 단추 옆에 [닫기]를 둔다(v7 리뷰 first/reinstall-nowrite/footer). 2초 재검사로 풀리면 rebuild가 없앤다.
                // 닫기는 맨 오른쪽(decisions 39)
                right.push(("ftr.close", self.str("common.close"), Style::Outline, false));
            }
        }
        let start = out.len();
        self.footer(out, &[], &right, status);
        if let Some(reason) = block_reason {
            for e in out[start..].iter_mut() {
                if matches!(e.kind, K::Button { blocked: true, .. }) {
                    e.desc = Some(reason.clone());
                }
            }
        }
    }

    /// 퍼센트 칸(결정 9·28). 끝을 모르는 단계에서는 만들지 않는다(Win32 Progress Bars: 불확정 막대와 퍼센트를 함께 쓰지 않는다)
    fn pct_el(&self, key: &str, rc: R) -> Option<El> {
        if self.prog_indeterminate() {
            return None;
        }
        let pct = format!("{}%", self.prog.interp.percent());
        let mut p = self.text(key, rc, &pct, Font::Body, Tc::Fg);
        if let K::Text { right, .. } = &mut p.kind {
            *right = true;
        }
        Some(p)
    }

    fn prog_indeterminate(&self) -> bool {
        progress::indeterminate(&self.prog.stage)
    }

    // 상태 글은 막대 위, 설치 폴더 줄은 아래(결정 33, Win32 Progress Bars "Position the label above the progress bar",
    // details는 막대 아래). 퍼센트 칸은 막대 오른쪽에 막대와 같은 가운데 높이
    fn build_progress(&self, out: &mut Vec<El>) {
        if self.kind == Kind::Passive {
            let status = if self.passive_update_line() {
                self.str("update.installing")
            } else {
                self.prog.status.clone()
            };
            out.push(self.text(
                "p.status",
                r(64.0, 21.0, 316.0, 16.0),
                &status,
                Font::Body,
                Tc::Fg,
            ));
            let mut bar = El {
                key: "p.bar".into(),
                kind: K::Progress,
                r: r(64.0, 45.0, 268.0, 6.0),
                text: String::new(),
                name: Some(self.str("cuiProgressNameInstall")),
                desc: None,
                live: 0,
                tab: false,
            };
            if self.hc() {
                bar.r = r(64.0, 44.0, 268.0, 8.0);
            }
            out.push(bar);
            out.extend(self.pct_el("p.pct", r(340.0, 40.0, 40.0, 16.0)));
            return;
        }
        out.push(El {
            key: "prog".into(),
            kind: K::Face(FaceKind::Box),
            r: r(20.0, CT, 480.0, 94.0),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        let name = if self.kind == Kind::Uninstall {
            "cuiProgressNameUninstall"
        } else {
            "cuiProgressNameInstall"
        };
        let mut st = self.text(
            "prog.status",
            r(38.0, 98.0, 446.0, 16.0),
            &self.prog.status,
            Font::Body,
            Tc::Fg,
        );
        st.live = 1;
        out.push(st);
        let mut bar = El {
            key: "prog.bar".into(),
            kind: K::Progress,
            r: r(38.0, 122.0, 398.0, 6.0),
            text: String::new(),
            name: Some(self.str(name)),
            desc: None,
            live: 0,
            tab: false,
        };
        if self.hc() {
            bar.r = r(38.0, 121.0, 398.0, 8.0);
        }
        out.push(bar);
        out.extend(self.pct_el("prog.pct", r(444.0, 117.0, 40.0, 16.0)));
        let detail = fmt::fill(&self.str("cuiProgressFolder"), &[("path", &self.instdir)]);
        let mut d = self.text(
            "prog.detail",
            r(38.0, 142.0, 446.0, 16.0),
            &detail,
            Font::Small,
            Tc::Muted,
        );
        if let K::Text { path, .. } = &mut d.kind {
            *path = true;
        }
        out.push(d);
        if self.prog.cancel {
            // 되돌릴 수 없는 단계는 [중지](Win32 Progress Bars: Cancel/Stop, 결정 35)
            let label = if self.prog.stage == "wv2-install" {
                self.str("cuiStop")
            } else {
                self.str("cuiCancel")
            };
            self.footer(
                out,
                &[],
                &[("ftr.cancel", label, Style::Outline, false)],
                None,
            );
        }
    }

    fn build_done(&self, out: &mut Vec<El>) {
        let un = self.kind == Kind::Uninstall;
        let title = if un {
            self.str("cuiUnDone")
        } else if self.val("mode") == "update" {
            self.str("cuiDoneUpdate")
        } else {
            self.str("cuiDoneInstall")
        };
        let body = match self.screen {
            Screen::LaunchFailed => self.str("cuiLaunchFailed"),
            Screen::UnDone => self.str(if self.data {
                "cuiUnDoneData"
            } else {
                "cuiUnDoneKept"
            }),
            _ => self.str(if self.val("desktop") == "1" {
                "cuiDoneWhereBoth"
            } else {
                "cuiDoneWhereStart"
            }),
        };
        self.notice(out, "notice", NKind::Done, &[title, body], true, CT, 1);
        match self.screen {
            // 실행 단추가 왼쪽, 닫기가 맨 오른쪽(decisions 39). 기본 단추(채움·Enter·첫 포커스)는 [앱 열기] 그대로
            Screen::Done => self.footer(
                out,
                &[],
                &[
                    ("ftr.primary", self.str("cuiOpenApp"), Style::Primary, false),
                    (
                        "ftr.secondary",
                        self.str("common.close"),
                        Style::Outline,
                        false,
                    ),
                ],
                None,
            ),
            _ => self.footer(
                out,
                &[],
                &[(
                    "ftr.primary",
                    self.str("common.close"),
                    Style::Primary,
                    false,
                )],
                None,
            ),
        }
    }

    fn build_declined(&self, out: &mut Vec<El>) {
        self.notice(
            out,
            "notice",
            NKind::Info,
            &[self.str("cuiNotInstalled"), self.str("cuiMsiDeclinedBody")],
            true,
            CT,
            1,
        );
        self.footer(
            out,
            &[],
            &[
                (
                    "ftr.secondary",
                    self.str("action.retry"),
                    Style::Outline,
                    false,
                ),
                (
                    "ftr.primary",
                    self.str("common.close"),
                    Style::Primary,
                    false,
                ),
            ],
            None,
        );
    }

    pub fn failure(&self) -> Failure {
        failure_for(&FailInput {
            code: self.val("err"),
            kind: self.kind,
            fixed: self.fixed(),
            // passive 창도 mode로 고른다(/P만 준 처음 설치·같은 버전은 업데이트가 아니다)
            update: self.val("mode") == "update",
            rollback: self.val("rb"),
            win11: self.win11,
            wv2_done: self.val("wv2") == "1",
            restart: self.val("restart") == "1",
        })
    }

    fn build_failed(&self, out: &mut Vec<El>) {
        let f = self.failure();
        let mut lines = vec![self.str(f.title), self.str(f.cause)];
        // 할 일 줄이 없는 원인(msi-declined)은 빈 줄을 두지 않는다
        if !f.todo.is_empty() {
            lines.push(self.str(f.todo));
        }
        if self.val("launchfail") == "1" {
            // 실패 화면의 [앱 열기]가 앱을 열지 못했다(installer-ui.nsh CUI.ResultLeave): 조용히 닫지 않고
            // 지금 상태 줄 자리에 사실과 할 일을 보인다(완료 화면의 launchfail과 같은 문장)
            lines.push(self.str("cuiLaunchFailed"));
        } else if let Some(st) = f.state {
            lines.push(self.str(st));
        }
        if f.stopped {
            // 사용자가 멈춘 결과: 옛 MSI 제거 거절(`build_declined`)과 같은 회색 Info 알림. 보고할 문제가 아니라
            // [자세히]·[문제 보고용 정보 복사]를 두지 않는다
            self.notice(out, "fail", NKind::Info, &lines, true, CT, 1);
            let desc = passive_fail_desc(self.kind, &lines);
            self.footer(
                out,
                &[],
                &[
                    (
                        "ftr.secondary",
                        self.str("action.retry"),
                        Style::Outline,
                        false,
                    ),
                    (
                        "ftr.primary",
                        self.str("common.close"),
                        Style::Primary,
                        false,
                    ),
                ],
                None,
            );
            describe_focus(out, self.initial_focus(), desc);
            return;
        }
        let h = self.notice(out, "fail", NKind::Danger, &lines, true, CT, 2);
        let desc = passive_fail_desc(self.kind, &lines);
        let y = CT + h + 8.0;
        let dl = self.str("common.details");
        let dw = (6.0 + 16.0 + 4.0 + self.measure(Font::Body, &dl).ceil() + 6.0).max(24.0);
        out.push(El {
            key: "fail.details".into(),
            kind: K::Expander { open: self.details },
            r: r(20.0, y, dw, 24.0),
            text: dl,
            name: None,
            desc: None,
            live: 0,
            tab: true,
        });
        if self.details {
            out.push(El {
                key: "fail.panel".into(),
                kind: K::Face(FaceKind::Panel),
                r: r(20.0, y + 28.0, 480.0, 48.0),
                text: String::new(),
                name: None,
                desc: None,
                live: 0,
                tab: false,
            });
            let stage = self.stage_name();
            let l1 = fmt::fill(
                &self.str("cuiDetailCode"),
                &[("code", &f.code), ("stage", &stage)],
            );
            let l2 = fmt::fill(
                &self.str("cuiDetailBuild"),
                &[
                    ("version", &self.val("version")),
                    ("build", &theme::build_text()),
                ],
            );
            let mut t = self.text(
                "fail.panel.text",
                r(32.0, y + 36.0, 456.0, 32.0),
                &format!("{l1}\n{l2}"),
                Font::Small,
                Tc::Fg,
            );
            if let K::Text { lh, .. } = &mut t.kind {
                *lh = 16.0;
            }
            t.live = 1;
            out.push(t);
        }
        let copy_label = if self.copied {
            self.str("action.copied")
        } else {
            self.str("action.copyReport")
        };
        let mut right = Vec::new();
        match f.buttons {
            Buttons::Close | Buttons::CloseRetry => right.push((
                "ftr.primary",
                self.str("common.close"),
                Style::Primary,
                false,
            )),
            // 실행 단추([다시 시도]·[앱 열기])가 왼쪽, 안전한 [닫기]가 맨 오른쪽(decisions 39, Windows apps Dialogs
            // "The 'do it' action button(s) should appear as the leftmost buttons", 옛 MSI 거절·제거 확인·낮은 버전과 같은 순서).
            // 기본 단추(채움·Enter·첫 포커스)는 원인별 단추 표(결정 3) 그대로 실행 단추
            Buttons::Retry => {
                right.push((
                    "ftr.primary",
                    self.str("action.retry"),
                    Style::Primary,
                    false,
                ));
                right.push((
                    "ftr.secondary",
                    self.str("common.close"),
                    Style::Outline,
                    false,
                ));
            }
            Buttons::Open => {
                right.push(("ftr.primary", self.str("cuiOpenApp"), Style::Primary, false));
                right.push((
                    "ftr.secondary",
                    self.str("common.close"),
                    Style::Outline,
                    false,
                ));
            }
        }
        self.footer(
            out,
            &[("ftr.copy", copy_label, Style::Outline, false)],
            &right,
            None,
        );
        describe_focus(out, self.initial_focus(), desc);
    }

    fn stage_name(&self) -> String {
        let id = self.val("stage");
        let key = match id.as_str() {
            "close-app" => "cuiStageNameCloseApp",
            "msi" => "cuiStageNameMsi",
            "wv2-get" => "cuiStageNameWv2Get",
            "wv2-install" => "cuiStageNameWv2Install",
            "copy" => "cuiStageNameCopy",
            "shortcut" => "cuiStageNameShortcut",
            "un-files" | "un-shortcut" => "cuiStageNameUnFiles",
            "un-data" => "cuiStageNameUnData",
            _ => "cuiStageNameFinish",
        };
        self.str(key)
    }

    fn build_unconfirm(&self, out: &mut Vec<El>) {
        out.push(self.text(
            "un.q",
            r(20.0, CT, 480.0, 20.0),
            &self.str("cuiUnQuestion"),
            Font::Q15,
            Tc::Fg,
        ));
        // 앱 실행 중(결정 12·31을 제거에도): 설치 쪽과 같은 구조로 질문 아래 경고 두 줄("앱이 열려 있어요." + 닫으면
        // 어떻게 되는지) + 위험 단추 이름에 '앱을 닫고'. 두 줄이라 창을 UN_RUNNING_GROW만큼 늘린다(rebuild)
        let running = self.app != AppState::None;
        let mut by = 112.0;
        if running {
            let h = self.notice(
                out,
                "notice",
                NKind::Warning,
                // 데이터 지우기를 켜면 다운로드 목록(jobs.json)도 지워져 '일시정지'(다음에 이어받는 상태)로 남지 않는다
                &[
                    self.str("cuiNoticeRunning"),
                    self.str(if self.data {
                        "cuiUnPauseLineData"
                    } else {
                        "cuiNoticePauseLine"
                    }),
                ],
                false,
                CT + 28.0,
                1,
            );
            by = CT + 28.0 + h + 8.0;
        }
        let bx = 20.0;
        // 데이터 행 높이는 도움말 줄 수에 맞춘다(한 줄이면 아래가 비었다, r2 light-22): 라벨 y+8 · 도움말 y+28 · 아래 7
        let (help, help_lines) = self.data_help();
        let row_h = 35.0 + 16.0 * help_lines as f32;
        out.push(El {
            key: "box".into(),
            kind: K::Face(FaceKind::Box),
            r: r(bx, by, 480.0, 77.0 + row_h),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        let (inner_x, inner_y) = (bx + 1.0, by + 1.0);
        let right_edge = inner_x + 478.0 - 13.0;
        let removes = self.str(if self.data {
            "cuiUnRemovesValueData"
        } else {
            "cuiUnRemovesValue"
        });
        let keeps = self.str(if self.data {
            "cuiUnKeepsValueData"
        } else {
            "cuiUnKeepsValue"
        });
        out.push(self.text(
            "box.removes.label",
            r(inner_x + 16.0, inner_y + 11.0, 120.0, 16.0),
            &self.str("cuiUnRemoves"),
            Font::Body,
            Tc::Fg,
        ));
        let mut v = self.text(
            "box.removes.value",
            r(
                inner_x + 140.0,
                inner_y + 11.0,
                right_edge - inner_x - 140.0,
                16.0,
            ),
            &removes,
            Font::Body,
            Tc::Muted,
        );
        if let K::Text { right, .. } = &mut v.kind {
            *right = true;
        }
        out.push(v);
        out.push(El {
            key: "box.sep1".into(),
            kind: K::Sep,
            r: r(inner_x, inner_y + 37.0, 478.0, 1.0),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        out.push(self.text(
            "box.keeps.label",
            r(inner_x + 16.0, inner_y + 48.0, 120.0, 16.0),
            &self.str("cuiUnKeeps"),
            Font::Body,
            Tc::Fg,
        ));
        let mut v = self.text(
            "box.keeps.value",
            r(
                inner_x + 140.0,
                inner_y + 48.0,
                right_edge - inner_x - 140.0,
                16.0,
            ),
            &keeps,
            Font::Body,
            Tc::Muted,
        );
        if let K::Text { right, .. } = &mut v.kind {
            *right = true;
        }
        out.push(v);
        out.push(El {
            key: "box.sep2".into(),
            kind: K::Sep,
            r: r(inner_x, inner_y + 74.0, 478.0, 1.0),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        });
        out.push(El {
            key: "box.data".into(),
            kind: K::Check {
                on: self.data,
                blocked: false,
                sw: r(inner_x + 16.0, inner_y + 81.0, 20.0, 20.0),
                help: Some(help.clone()),
            },
            r: r(inner_x, inner_y + 75.0, 478.0, row_h),
            text: self.str("cuiUnDataSwitch"),
            name: None,
            desc: Some(help.replace('\n', " ")),
            live: 0,
            tab: true,
        });
        if self.hc() {
            // 고대비 확인란(custom_draw_hc_check)은 도움말을 그리지 않는다: 라벨 열(48, 라이트·다크와 같음) 아래에 따로 쓴다
            out.push(El {
                key: "box.data.help".into(),
                kind: K::Text {
                    font: Font::Small,
                    color: Tc::Muted,
                    right: false,
                    path: false,
                    wrap: true,
                    lh: 16.0,
                    bold_first: false,
                },
                r: r(
                    inner_x + 48.0,
                    inner_y + 103.0,
                    380.0,
                    16.0 * help_lines as f32,
                ),
                text: help,
                name: None,
                desc: None,
                live: 0,
                tab: false,
            });
        }
        let danger = self.str(match (self.data, running) {
            (true, true) => "cuiCloseUnRemoveData",
            (true, false) => "cuiUnRemoveData",
            (false, true) => "cuiCloseUnRemove",
            (false, false) => "cuiUnRemove",
        });
        self.footer(
            out,
            &[("ftr.danger", danger, Style::Danger, false)],
            &[("ftr.primary", self.str("cuiKeep"), Style::Primary, false)],
            None,
        );
    }

    /// 데이터 지우기 도움말과 줄 수(폭 380, 작은 글꼴). 켜면 붙는 "되돌릴 수 없어요."는 한 덩어리로 둔다:
    /// 앞 줄 끝에 다 들어가지 않으면 통째로 다음 줄로(150%에서 "되돌릴 / 수 없어요."로 갈렸다, r2 dark-23)
    fn data_help(&self) -> (String, usize) {
        let base = self.str("cuiUnDataHelp");
        let width = (380.0 * self.s_()) as i32;
        let fh = self.fonts.small;
        let dc = unsafe { GetDC(self.surface) };
        let mut m = |t: &str| gfx::text_width(dc, fh, t);
        let mut help = base.clone();
        if self.data {
            let on = self.str("cuiUnDataHelpOn");
            let lines = fmt::wrap_keep_all(&base, width, &mut m);
            let last = lines.last().cloned().unwrap_or_default();
            if m(&format!("{last}{on}")) <= width {
                help.push_str(&on);
            } else {
                help.push('\n');
                help.push_str(on.trim_start());
            }
        }
        let n = fmt::wrap_keep_all(&help, width, &mut m).len().max(1);
        unsafe { ReleaseDC(self.surface, dc) };
        (help, n)
    }

    fn build(&self) -> Vec<El> {
        let mut out = Vec::new();
        self.header(&mut out);
        match self.screen {
            Screen::None => {}
            Screen::First => self.build_first(&mut out),
            Screen::Progress => self.build_progress(&mut out),
            Screen::Done | Screen::LaunchFailed | Screen::UnDone => self.build_done(&mut out),
            Screen::Failed => self.build_failed(&mut out),
            Screen::Declined => self.build_declined(&mut out),
            Screen::UnConfirm => self.build_unconfirm(&mut out),
        }
        out
    }

    // ------------------------------------------------------------ 자식 컨트롤 맞추기

    fn id_for(&mut self, key: &str) -> u16 {
        if let Some(&i) = self.ids.get(key) {
            return i;
        }
        let i = self.next_id;
        self.next_id += 1;
        self.ids.insert(key.to_string(), i);
        i
    }

    fn child_rect(&self, e: &El) -> RECT {
        let s = self.s_();
        let rr = match e.kind {
            // 단추 자식 창은 면보다 4 DIP 크다(포커스 링 자리, focus_ring). 고대비도 c2feb93a부터 면을 직접 그리고(e.r 기준)
            // 바깥 실선 링을 그리므로 같은 여백을 둔다(v8 리뷰 hc/focus/dotted-1px)
            K::Button { .. } | K::Expander { .. } => e.r.inflate(4.0),
            // 고대비는 표준 확인란이 그린다: 상자를 행 왼쪽 16(sw.x)에 두고, 오른쪽 1px을 비워
            // 카드 테두리·구분선을 덮지 않는다(r1 실측: 상자가 카드 가장자리에 붙고 카드 아래 테두리가 가려졌다)
            // 높이는 상자 줄(sw 위 4 ~ 아래 2)만: 아래 도움말 글(데이터 지우기)을 덮지 않는다
            K::Check { sw, .. } if self.hc() => {
                let top = (sw.y - 4.0).max(e.r.y + 1.0);
                let bottom = (sw.y + sw.h + 2.0).min(e.r.y + e.r.h - 1.0);
                r(sw.x - 2.0, top, e.r.x + e.r.w - sw.x + 1.0, bottom - top)
            }
            _ => e.r,
        };
        prect(&rr, s)
    }

    /// 화면을 다시 조립하고 자식 컨트롤을 키로 맞춘다(같은 키는 HWND를 다시 쓴다: 포커스 유지)
    pub fn rebuild(&mut self) {
        // M2 이동 중에 다시 조립하면(Space·테마·배율 등) 이동을 끝낸 자리에서 시작한다
        self.end_tween();
        // 제거 확인 + 앱 실행 중이면 창을 늘린다(한 번 늘리면 그대로). 아직 보이기 전이면 가운데에 다시 놓는다
        let base = if self.screen == Screen::UnConfirm && self.app != AppState::None {
            UN_RUNNING_GROW
        } else {
            0.0
        };
        // 단추 줄 상태 글이 단추 왼쪽에 들어가지 않으면(footer_status_rect) 따로 된 줄만큼 더 늘린다. 미리 한 번 조립해 본다
        self.ftr_wrap.set(false);
        let _ = self.build();
        let need = base
            + if self.ftr_wrap.get() {
                FOOTER_WRAP_GROW
            } else {
                0.0
            };
        if need > self.grow {
            self.grow = need;
            // 텍스트 크기 배율(tscale)은 창 높이(H + grow)가 작업 영역에 들어가는 만큼만이므로 늘린 높이로 다시 잰다.
            // 다시 재지 않으면 텍스트 225%에서 제거 확인 + 앱 실행 중 창이 화면 아래로 넘쳐 단추 줄이 잘렸다
            // (v8 리뷰 수정 중 v11-d19c672f light-22-un-confirm-running@150, WCAG 1.4.4·1.4.10)
            let ts = self.calc_tscale();
            if (ts - self.tscale).abs() > 0.001 {
                self.tscale = ts;
                self.make_fonts();
                for (_, h) in self.icons.drain() {
                    unsafe { DestroyIcon(h) };
                }
            }
            if self.placed {
                self.fit_window(!self.revealed);
            }
        }
        let els = self.build();
        unsafe {
            // NSIS는 마지막 페이지에서 [취소](IDCANCEL)를 끈다. 꺼진 IDCANCEL이 있으면 IsDialogMessage가 Esc를
            // 보내지 않아 결과 화면에서 Esc가 먹지 않았다. 숨긴 채로 켜 두면 Esc가 WM_COMMAND 2 → on_escape로 온다
            EnableWindow(GetDlgItem(self.main, 2), 1);
            SendMessageW(self.surface, WM_SETREDRAW, 0, 0);
        }
        // 지울 것
        let keep: Vec<String> = els
            .iter()
            .filter(|e| e.is_child())
            .map(|e| e.key.clone())
            .collect();
        let mut i = 0;
        while i < self.ctls.len() {
            let want = els.iter().find(|e| e.key == self.ctls[i].key);
            let class_ok = want.is_some_and(|e| class_of(&e.kind) == self.ctls[i].class);
            if !keep.contains(&self.ctls[i].key) || !class_ok {
                let c = self.ctls.remove(i);
                unsafe { DestroyWindow(c.hwnd) };
            } else {
                i += 1;
            }
        }
        let mut prev: HWND = HWND_TOP;
        let font = self.fonts.body;
        for e in els.iter().filter(|e| e.is_child()) {
            let rc = self.child_rect(e);
            let id = self.id_for(&e.key);
            let existing = self.ctls.iter().position(|c| c.key == e.key);
            let hwnd = match existing {
                Some(inner_x) => {
                    let h = self.ctls[inner_x].hwnd;
                    unsafe {
                        let cur = get_text(h);
                        if cur != e.text {
                            let w = wide(&e.text);
                            SetWindowTextW(h, w.as_ptr());
                        }
                        SetWindowPos(
                            h,
                            prev,
                            rc.left,
                            rc.top,
                            rc.right - rc.left,
                            rc.bottom - rc.top,
                            SWP_NOACTIVATE,
                        );
                    }
                    h
                }
                None => {
                    let h = self.create_child(e, id, &rc);
                    unsafe {
                        SetWindowPos(
                            h,
                            prev,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                        );
                    }
                    self.ctls.push(Ctl {
                        key: e.key.clone(),
                        hwnd: h,
                        id,
                        class: class_of(&e.kind),
                        hot: false,
                        face_from: 0,
                        face_to: 0,
                        face_t0: None,
                        knob_from: if matches!(e.kind, K::Check { on: true, .. }) {
                            1.0
                        } else {
                            0.0
                        },
                        knob_to: if matches!(e.kind, K::Check { on: true, .. }) {
                            1.0
                        } else {
                            0.0
                        },
                        knob_t0: None,
                        chev_from: if matches!(e.kind, K::Expander { open: true }) {
                            1.0
                        } else {
                            0.0
                        },
                        chev_to: if matches!(e.kind, K::Expander { open: true }) {
                            1.0
                        } else {
                            0.0
                        },
                        chev_t0: None,
                    });
                    h
                }
            };
            unsafe {
                SendMessageW(hwnd, WM_SETFONT, font as usize, 0);
                // 탭 정지
                let mut st = GetWindowLongW(hwnd, GWL_STYLE) as u32;
                if e.tab {
                    st |= WS_TABSTOP
                } else {
                    st &= !WS_TABSTOP
                }
                SetWindowLongW(hwnd, GWL_STYLE, st as i32);
                if let K::Check { on, .. } = e.kind {
                    SendMessageW(hwnd, BM_SETCHECK, if on { 1 } else { 0 }, 0);
                }
            }
            self.annotate(hwnd, e);
            prev = hwnd;
        }
        // 애니메이션 목표(확인란·꺾쇠)
        let now = Instant::now();
        let anim = self.anim;
        for e in &els {
            if let Some(c) = self.ctls.iter_mut().find(|c| c.key == e.key) {
                match e.kind {
                    K::Check { on, .. } => {
                        let to = if on { 1.0 } else { 0.0 };
                        if (c.knob_to - to).abs() > 0.01 {
                            c.knob_from = c.knob_to;
                            c.knob_to = to;
                            c.knob_t0 = if anim { Some(now) } else { None };
                            if !anim {
                                c.knob_from = to;
                            }
                        }
                    }
                    K::Expander { open } => {
                        let to = if open { 1.0 } else { 0.0 };
                        if (c.chev_to - to).abs() > 0.01 {
                            c.chev_from = c.chev_to;
                            c.chev_to = to;
                            c.chev_t0 = if anim { Some(now) } else { None };
                            if !anim {
                                c.chev_from = to;
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        self.els = els;
        self.update_path_tips();
        // 새로 만든 표준 단추도 지금 입력 방식의 포커스 표시를 따르게(결정 15, 고대비 표준 그리기)
        sync_uistate();
        unsafe {
            // 결정 16: 그리기를 켠 채 메시지 큐에 맡기면 바탕 지우기와 자식 그리기가 여러 화면 갱신에 나뉘어,
            // 알림이 생길 때 반쯤 그린 프레임(행이 빈 상자·겹친 행)이 보였다(fc16 고속 복사). 여기서 바로 그리면
            // Ui를 빌린 채라 사용자 그리기가 기본 모양으로 떨어진다. 그래서 그리기를 끈 채(옛 화면이 그대로 남는다)
            // 빌림이 풀린 뒤 WM_APP_REBUILT에서 켜고 한 번에 동기로 그린다
            PostMessageW(self.surface, WM_APP_REBUILT, 0, 0);
        }
        self.kick_timer();
    }

    fn create_child(&self, e: &El, id: u16, rc: &RECT) -> HWND {
        let (cls, style): (&str, u32) = match e.kind {
            K::Text { .. } => ("STATIC", SS_OWNERDRAW | SS_NOPREFIX),
            K::Button { .. } | K::Expander { .. } => ("BUTTON", BS_PUSHBUTTON as u32),
            K::Check { .. } => ("BUTTON", BS_CHECKBOX as u32),
            // 끝을 모르는 단계는 움직임 설정과 상관없이 마키 막대로 만든다(UIA가 값 없는 막대로 본다, 결정 29).
            // 마키 움직임(PBM_SETMARQUEE)은 켜지 않는다: 막대는 progress_proc가 늘 직접 그린다
            K::Progress if self.prog_indeterminate() => {
                ("msctls_progress32", 0x01 /* PBS_SMOOTH */ | PBS_MARQUEE)
            }
            K::Progress => ("msctls_progress32", 0x01 /* PBS_SMOOTH */),
            _ => ("STATIC", 0),
        };
        let wc = wide(cls);
        let wt = wide(&e.text);
        let h = unsafe {
            CreateWindowExW(
                0,
                wc.as_ptr(),
                wt.as_ptr(),
                WS_CHILD | WS_VISIBLE | style,
                rc.left,
                rc.top,
                rc.right - rc.left,
                rc.bottom - rc.top,
                self.surface,
                id as usize as HMENU,
                module(),
                null(),
            )
        };
        unsafe {
            match e.kind {
                K::Button { .. } | K::Expander { .. } | K::Check { .. } => {
                    SetWindowSubclass(h, Some(button_proc), 2, 0);
                }
                K::Progress => {
                    SendMessageW(h, PBM_SETRANGE32, 0, 100);
                    SetWindowSubclass(h, Some(progress_proc), 3, 0);
                    // 끝을 모르는 단계에는 값을 넣지 않는다(움직임 끔도 같다. 넣으면 화면에 없는 퍼센트를 화면 읽기가
                    // 읽는다, v16 리뷰 progress/msi+wv2-install/anim-off-uia-value)
                    if !self.prog_indeterminate() {
                        let pos = self.prog.interp.percent();
                        SendMessageW(h, PBM_SETPOS, pos as usize, 0);
                    }
                }
                _ => {}
            }
        }
        h
    }

    /// 화면 읽기 이름·설명·LiveSetting(Dynamic Annotation)
    fn annotate(&self, h: HWND, e: &El) {
        if self.acc.is_null() {
            return;
        }
        unsafe {
            // IAccPropServices::SetHwndPropStr(6+1=7), SetHwndProp(6)
            let set_str: unsafe extern "system" fn(
                *mut c_void,
                HWND,
                u32,
                u32,
                GUID,
                *const u16,
            ) -> i32 = vfn(self.acc, 7);
            let set_prop: unsafe extern "system" fn(
                *mut c_void,
                HWND,
                u32,
                u32,
                GUID,
                VARIANT,
            ) -> i32 = vfn(self.acc, 6);
            let objid_client = OBJID_CLIENT as u32;
            if let Some(n) = &e.name {
                let w = wide(n);
                set_str(
                    self.acc,
                    h,
                    objid_client,
                    CHILDID_SELF,
                    PROPID_ACC_NAME,
                    w.as_ptr(),
                );
            }
            if let Some(d) = &e.desc {
                let w = wide(d);
                set_str(
                    self.acc,
                    h,
                    objid_client,
                    CHILDID_SELF,
                    PROPID_ACC_DESCRIPTION,
                    w.as_ptr(),
                );
                // UIA FullDescription(aria-describedby가 옮겨지는 속성): Narrator는 MSAA 설명이 아니라 이것을 포커스 낭독에 붙인다
                set_str(
                    self.acc,
                    h,
                    objid_client,
                    CHILDID_SELF,
                    FullDescription_Property_GUID,
                    w.as_ptr(),
                );
            } else {
                // 같은 키의 단추(ftr.primary 등)를 화면마다 다시 쓰므로 앞 화면에서 실은 설명을 지운다
                // IAccPropServices::ClearHwndProps(6+3=9)
                let clear: unsafe extern "system" fn(
                    *mut c_void,
                    HWND,
                    u32,
                    u32,
                    *const GUID,
                    i32,
                ) -> i32 = vfn(self.acc, 9);
                let props = [PROPID_ACC_DESCRIPTION, FullDescription_Property_GUID];
                clear(
                    self.acc,
                    h,
                    objid_client,
                    CHILDID_SELF,
                    props.as_ptr(),
                    props.len() as i32,
                );
            }
            // 글자는 owner-draw STATIC이라 MSAA 역할이 그래픽(40)으로 나온다 → 정적 글자(41, WCAG 4.1.2)
            if matches!(e.kind, K::Text { .. }) {
                let mut v: VARIANT = core::mem::zeroed();
                v.Anonymous.Anonymous.vt = VT_I4;
                v.Anonymous.Anonymous.Anonymous.lVal = ROLE_SYSTEM_STATICTEXT as i32;
                set_prop(self.acc, h, objid_client, CHILDID_SELF, PROPID_ACC_ROLE, v);
            }
            self.apply_state(h, e);
            if e.live > 0 {
                let mut v: VARIANT = core::mem::zeroed();
                v.Anonymous.Anonymous.vt = VT_I4;
                // LiveSetting: Polite 1, Assertive 2
                v.Anonymous.Anonymous.Anonymous.lVal = e.live as i32;
                set_prop(
                    self.acc,
                    h,
                    objid_client,
                    CHILDID_SELF,
                    LiveSetting_Property_GUID,
                    v,
                );
            }
        }
    }

    /// 덮어쓸 접근성 상태. 없으면 컨트롤 기본 상태를 쓴다
    /// - [자세히]: 펼침/접힘(spec §10, APG Disclosure)
    /// - 막힌 단추·확인란: 사용할 수 없음(포커스는 받는다, APG aria-disabled. WCAG 4.1.2 상태)
    /// - Enter가 누르는 주 단추(ftr.primary): 기본 단추(DM_SETDEFID를 쓰지 않으므로 직접 싣는다)
    ///
    /// Dynamic Annotation의 상태는 기본 상태를 통째로 덮으므로 포커스 가능·포커스도 함께 넣고,
    /// 포커스가 바뀔 때 다시 쓴다(button_proc)
    fn acc_state(&self, h: HWND, e: &El) -> Option<i32> {
        // STATE_SYSTEM_UNAVAILABLE 0x1 · FOCUSED 0x4 · CHECKED 0x10 · DEFAULT 0x100 · EXPANDED 0x200
        // · COLLAPSED 0x400 · FOCUSABLE 0x100000
        let mut st: i32 = match e.kind {
            K::Expander { open } => {
                if open {
                    0x200
                } else {
                    0x400
                }
            }
            K::Button { blocked: true, .. } => 0x1,
            K::Check {
                blocked: true, on, ..
            } => 0x1 | if on { 0x10 } else { 0 },
            K::Button { .. } if e.key == "ftr.primary" => 0x100,
            _ => return None,
        };
        st |= 0x0010_0000;
        if unsafe { GetFocus() } == h {
            st |= 0x4;
        }
        Some(st)
    }

    /// acc_state를 싣거나(있으면) 지운다(앞 화면에서 실은 상태가 남지 않게)
    fn apply_state(&self, h: HWND, e: &El) {
        if self.acc.is_null() {
            return;
        }
        let Some(st) = self.acc_state(h, e) else {
            unsafe {
                // IAccPropServices::ClearHwndProps(6+3=9)
                let clear: unsafe extern "system" fn(
                    *mut c_void,
                    HWND,
                    u32,
                    u32,
                    *const GUID,
                    i32,
                ) -> i32 = vfn(self.acc, 9);
                let props = [PROPID_ACC_STATE];
                clear(
                    self.acc,
                    h,
                    OBJID_CLIENT as u32,
                    CHILDID_SELF,
                    props.as_ptr(),
                    1,
                );
            }
            return;
        };
        unsafe {
            let set_prop: unsafe extern "system" fn(
                *mut c_void,
                HWND,
                u32,
                u32,
                GUID,
                VARIANT,
            ) -> i32 = vfn(self.acc, 6);
            let mut v: VARIANT = core::mem::zeroed();
            v.Anonymous.Anonymous.vt = VT_I4;
            v.Anonymous.Anonymous.Anonymous.lVal = st;
            set_prop(
                self.acc,
                h,
                OBJID_CLIENT as u32,
                CHILDID_SELF,
                PROPID_ACC_STATE,
                v,
            );
            NotifyWinEvent(
                EVENT_OBJECT_STATECHANGE,
                h,
                OBJID_CLIENT,
                CHILDID_SELF as i32,
            );
        }
    }

    fn announce_key(&self, key: &str) {
        // M2 이동 중에는 알림 글 컨트롤을 숨기고 면에 그린다: 숨긴 컨트롤은 낭독되지 않을 수 있어 이동이 끝나고 보낸다
        if key == "notice.text" && self.tween_t0.is_some() {
            self.announce_after.set(true);
            return;
        }
        if let Some(c) = self.ctls.iter().find(|c| c.key == key) {
            unsafe {
                NotifyWinEvent(
                    EVENT_OBJECT_LIVEREGIONCHANGED,
                    c.hwnd,
                    OBJID_CLIENT,
                    CHILDID_SELF as i32,
                )
            };
        }
    }

    /// 가운데를 줄여 그린 경로 줄(설치 폴더 행·진행 화면 '설치 폴더:' 줄)에 줄이지 않은 전체 경로 툴팁을 단다.
    /// 실제로 줄었을 때만 단다(Fluent Tooltip "For a truncated label … provide the untruncated label in the tooltip",
    /// v13 리뷰 first/folder/path-truncated-no-full-text). 경로 STATIC은 SS_NOTIFY가 없어 마우스가 면 창으로 가므로
    /// 도구는 면 창의 그 사각형에 건다(TTF_SUBCLASS). 접근성 이름·설명은 건드리지 않는다(전체 경로는 이미 설명에 있다)
    fn update_path_tips(&mut self) {
        unsafe {
            if !self.tip.is_null() {
                for id in self.tip_ids.drain(..) {
                    let mut ti = TTTOOLINFOW {
                        cbSize: core::mem::size_of::<TTTOOLINFOW>() as u32,
                        hwnd: self.surface,
                        uId: id,
                        ..Default::default()
                    };
                    SendMessageW(self.tip, TTM_DELTOOLW, 0, &mut ti as *mut _ as isize);
                }
            }
            let dc = GetDC(self.surface);
            let mut add: Vec<(usize, RECT, String)> = Vec::new();
            for e in &self.els {
                let K::Text {
                    path: true, font, ..
                } = e.kind
                else {
                    continue;
                };
                let Some(c) = self.ctls.iter().find(|c| c.key == e.key) else {
                    continue;
                };
                let (x, y, w, h) = self.child_origin(c.hwnd);
                let f = self.fonts.get(font);
                if e.text.split('\n').any(|l| gfx::text_width(dc, f, l) > w) {
                    let rc = RECT {
                        left: x,
                        top: y,
                        right: x + w,
                        bottom: y + h,
                    };
                    add.push((c.id as usize, rc, e.text.clone()));
                }
            }
            ReleaseDC(self.surface, dc);
            if add.is_empty() {
                return;
            }
            if self.tip.is_null() {
                self.tip = CreateWindowExW(
                    WS_EX_TOPMOST,
                    TOOLTIPS_CLASSW,
                    null(),
                    WS_POPUP | TTS_NOPREFIX | TTS_ALWAYSTIP,
                    CW_USEDEFAULT,
                    CW_USEDEFAULT,
                    CW_USEDEFAULT,
                    CW_USEDEFAULT,
                    self.surface,
                    null_mut(),
                    module(),
                    null(),
                );
                if self.tip.is_null() {
                    return;
                }
                // 포인터가 머무는 동안 닫히지 않게 자동 닫힘을 최대(32767ms)로 둔다(WCAG 2.2 1.4.13 '지속',
                // v14 리뷰 first/folder/path-tooltip/keyboard-persistent). 기본은 약 5초 뒤 저절로 닫혔다.
                // 포인터가 떠나거나 Esc면 표준 툴팁이 닫는다(1.4.13 '닫을 수 있음'). UIA 이름·설명은 바꾸지 않는다
                SendMessageW(self.tip, TTM_SETDELAYTIME, TTDT_AUTOPOP as usize, 32767);
            }
            for (id, rc, text) in add {
                let mut wt = wide(&text);
                let mut ti = TTTOOLINFOW {
                    cbSize: core::mem::size_of::<TTTOOLINFOW>() as u32,
                    uFlags: TTF_SUBCLASS,
                    hwnd: self.surface,
                    uId: id,
                    rect: rc,
                    lpszText: wt.as_mut_ptr(),
                    ..Default::default()
                };
                // TTM_ADDTOOLW는 글을 복사한다
                if SendMessageW(self.tip, TTM_ADDTOOLW, 0, &mut ti as *mut _ as isize) != 0 {
                    self.tip_ids.push(id);
                }
            }
        }
    }

    fn hwnd_of(&self, key: &str) -> Option<HWND> {
        self.ctls.iter().find(|c| c.key == key).map(|c| c.hwnd)
    }

    fn el_of(&self, h: HWND) -> Option<(usize, &El)> {
        let key = &self.ctls.iter().find(|c| c.hwnd == h)?.key;
        self.els.iter().enumerate().find(|(_, e)| &e.key == key)
    }

    pub fn focus(&mut self, key: &str) {
        self.focus_key = Some(key.to_string());
        if let Some(h) = self.hwnd_of(key) {
            self.set_focus(h);
            unsafe { SendMessageW(self.main, DM_SETDEFID, 0, 0) };
        }
    }

    /// Ui를 빌린 채 SetFocus를 부르면 동기로 오는 WM_SETFOCUS/WM_KILLFOCUS 처리의 `with`가 None이라
    /// 덮어쓴 접근성 상태(STATE_SYSTEM_FOCUSED)가 갱신되지 않는다. 옮긴 뒤 잃은 쪽·얻은 쪽을 여기서 다시 싣는다
    pub fn set_focus(&self, h: HWND) {
        let old = unsafe { GetFocus() };
        unsafe { SetFocus(h) };
        for t in focus_refresh_targets(old, h).into_iter().flatten() {
            if let Some((_, e)) = self.el_of(t) {
                self.apply_state(t, e);
            }
        }
    }

    fn initial_focus(&self) -> Option<&'static str> {
        match self.screen {
            Screen::First => {
                let blocked = self.no_space() || !self.writable;
                if self.val("mode") == "downgrade" {
                    Some("ftr.primary")
                } else if blocked && !self.fixed() {
                    Some("box.folder.change")
                } else {
                    Some("ftr.primary")
                }
            }
            Screen::Progress => {
                if self.prog.cancel {
                    Some("ftr.cancel")
                } else if self.kind == Kind::Passive {
                    // 업데이트 창은 포커스를 빼앗지 않는다(결정 8)
                    None
                } else {
                    // 누를 단추가 없으면 이름(cuiProgressName*)과 값(RangeValue)이 있는 진행 막대에 둔다. 예전에는 이름 없는
                    // 면 창(CuiSurface)에 두어 화면 읽기가 이름 없는 창을 읽을 수 있었다(WCAG 4.1.2, v8 리뷰
                    // progress/no-cancel/focus-target). 막대는 Tab 순서에 들지 않고(tab: false) 키 입력을 쓰지 않는다
                    Some("prog.bar")
                }
            }
            Screen::UnConfirm
            | Screen::Done
            | Screen::LaunchFailed
            | Screen::Failed
            | Screen::Declined
            | Screen::UnDone => Some("ftr.primary"),
            Screen::None => None,
        }
    }

    // ------------------------------------------------------------ 그리기

    fn face_color(&self, k: FaceKind) -> Rgb {
        let p = &self.pal;
        match k {
            FaceKind::Box => p.surface,
            FaceKind::Panel => p.surface2,
            FaceKind::Notice(NKind::Danger) => p.danger_soft,
            FaceKind::Notice(NKind::Warning) => p.warn_soft,
            FaceKind::Notice(_) => p.surface2,
        }
    }

    fn app_icon(&mut self, size: i32) -> HICON {
        if let Some(&h) = self.icons.get(&size) {
            return h;
        }
        // 설치 파일(또는 제거기) 자신의 아이콘 자원(NSIS 103)에서 크기에 맞는 층을 고른다
        let path = self.val("icon");
        let h = unsafe {
            if path.is_empty() {
                LoadImageW(
                    GetModuleHandleW(null()),
                    103usize as *const u16,
                    IMAGE_ICON,
                    size,
                    size,
                    0,
                ) as HICON
            } else {
                let w = wide(&path);
                LoadImageW(
                    null_mut(),
                    w.as_ptr(),
                    IMAGE_ICON,
                    size,
                    size,
                    LR_LOADFROMFILE,
                ) as HICON
            }
        };
        self.icons.insert(size, h);
        h
    }

    /// 면(배경·상자·알림·구분선·아이콘)을 (ox, oy)를 원점으로 그린다
    fn paint_scene(&mut self, hdc: HDC, ox: i32, oy: i32, w: i32, h: i32) {
        let s = self.s_();
        let p = self.pal;
        gfx::solid(
            hdc,
            &RECT {
                left: 0,
                top: 0,
                right: w,
                bottom: h,
            },
            p.bg,
        );
        let hc = self.hc();
        let lw = (s.round()).max(1.0);
        let els = self.els.clone();
        let cv = Canvas::new(hdc);
        let off = |rr: &R| -> (f32, f32, f32, f32) {
            let rc = prect(rr, s);
            (
                (rc.left - ox) as f32,
                (rc.top - oy) as f32,
                (rc.right - rc.left) as f32,
                (rc.bottom - rc.top) as f32,
            )
        };
        let notice_alpha = self.notice_alpha();
        for e in &els {
            match e.kind {
                K::Face(k) => {
                    let (x, y, fw, fh) = off(&e.r);
                    let rad = match k {
                        FaceKind::Box => 10.0,
                        _ => 6.0,
                    } * s;
                    let rad = rad.round();
                    if hc {
                        cv.fill_round(x, y, fw, fh, 0.0, p.surface, 255);
                        let bw = if matches!(k, FaceKind::Notice(_)) {
                            2.0 * lw
                        } else {
                            lw
                        };
                        cv.stroke_round(x, y, fw, fh, 0.0, bw, p.fg);
                    } else {
                        let mut col = self.face_color(k);
                        if matches!(k, FaceKind::Notice(_)) && e.key == "notice.face" {
                            col = theme::mix(p.bg, col, notice_alpha);
                        }
                        cv.fill_round(x, y, fw, fh, rad, col, 255);
                        if k == FaceKind::Box {
                            cv.stroke_round(x, y, fw, fh, rad, 1.0, p.separator);
                        }
                    }
                }
                // M2 이동 중의 알림 글: 글 컨트롤을 숨기고 면에 상자보다 먼저 그린다(상자가 알림 위로 지나갈 때
                // 상자가 위에 오게. 자식 창이면 늘 상자 위에 그려졌다)
                K::Text { .. } if self.tween_t0.is_some() && e.key.starts_with("notice.") => {
                    let rc = prect(&e.r, s);
                    let col = self.notice_text_color(e);
                    self.paint_text(hdc, e, rc.left - ox, rc.top - oy, rc.right - rc.left, col);
                }
                K::Sep => {
                    let rc = prect(&e.r, s);
                    let line = RECT {
                        left: rc.left - ox,
                        top: rc.top - oy,
                        right: rc.right - ox,
                        bottom: rc.top - oy + 1,
                    };
                    gfx::solid(hdc, &line, p.separator);
                }
                K::Icon(Ic::App) => {
                    let size = px(e.r.w, s);
                    let icon = self.app_icon(size);
                    let rc = prect(&e.r, s);
                    if !icon.is_null() {
                        unsafe {
                            DrawIconEx(
                                hdc,
                                rc.left - ox,
                                rc.top - oy,
                                icon,
                                size,
                                size,
                                0,
                                null_mut(),
                                DI_NORMAL,
                            )
                        };
                    }
                }
                K::Icon(Ic::Notice(nk)) => {
                    let (x, y, fw, _) = off(&e.r);
                    let (ops, col) = match nk {
                        NKind::Danger => (gfx::ICON_X, p.danger_ink),
                        NKind::Warning => (gfx::ICON_WARN, p.warn_ink),
                        NKind::Info => (gfx::ICON_INFO, p.muted),
                        NKind::Done => (gfx::ICON_CHECK, p.muted),
                    };
                    // 고대비: 시스템 창 글자 색 하나(색이 아니라 모양으로 가른다, 대비 테마 지침의 시스템 색)
                    let col = if hc {
                        p.fg
                    } else if e.key == "notice.icon" {
                        theme::mix(self.face_bg_for_notice(nk), col, notice_alpha)
                    } else {
                        col
                    };
                    cv.icon(ops, x, y, fw, 1.5 * s, col, 0.0);
                }
                _ => {}
            }
        }
    }

    fn face_bg_for_notice(&self, nk: NKind) -> Rgb {
        self.face_color(FaceKind::Notice(nk))
    }

    fn notice_alpha(&self) -> f32 {
        match self.notice_t0 {
            Some(t0) => {
                let t = (t0.elapsed().as_secs_f32() / 0.2).min(1.0);
                self.notice_from + (self.notice_to - self.notice_from) * theme::ease(t)
            }
            None => 1.0,
        }
    }

    /// 자식 사각형(면 창 좌표, px)에 그 자리의 면을 칠한 메모리 DC를 만든다
    fn with_backbuffer(
        &mut self,
        hdc: HDC,
        w: i32,
        h: i32,
        ox: i32,
        oy: i32,
        draw: impl FnOnce(&mut Self, HDC),
    ) {
        unsafe {
            let mdc = CreateCompatibleDC(hdc);
            let bmp = CreateCompatibleBitmap(hdc, w.max(1), h.max(1));
            let old = SelectObject(mdc, bmp);
            self.paint_scene(mdc, ox, oy, w, h);
            draw(self, mdc);
            BitBlt(hdc, 0, 0, w, h, mdc, 0, 0, SRCCOPY);
            SelectObject(mdc, old);
            DeleteObject(bmp);
            DeleteDC(mdc);
        }
    }

    fn child_origin(&self, h: HWND) -> (i32, i32, i32, i32) {
        unsafe {
            let mut rc = gfx::null_rect();
            GetWindowRect(h, &mut rc);
            let mut pt = POINT {
                x: rc.left,
                y: rc.top,
            };
            ScreenToClient(self.surface, &mut pt);
            (pt.x, pt.y, rc.right - rc.left, rc.bottom - rc.top)
        }
    }

    fn text_color(&self, c: Tc) -> Rgb {
        match c {
            Tc::Fg => self.pal.fg,
            Tc::Muted => self.pal.muted,
            Tc::Disabled => self.pal.disabled,
        }
    }

    fn draw_static(&mut self, dis: &DRAWITEMSTRUCT) {
        let Some((_, e)) = self.el_of(dis.hwndItem) else {
            return;
        };
        let e = e.clone();
        let (ox, oy, w, h) = self.child_origin(dis.hwndItem);
        let col = if e.key.starts_with("notice.") {
            self.notice_text_color(&e)
        } else if let K::Text { color, .. } = e.kind {
            self.text_color(color)
        } else {
            return;
        };
        self.with_backbuffer(dis.hDC, w, h, ox, oy, |ui, dc| {
            ui.paint_text(dc, &e, 0, 0, w, col);
        });
    }

    /// 알림 글 색: M2 동안 알림 면(바탕 ↔ 알림 색)과 같은 α로 글자도 나타나고 사라진다(spec M2 '알림 α 0 → 1').
    /// 예전에는 면만 옅어지고 글자는 첫 프레임부터 진했다(v6 리뷰). 고대비는 면을 보간하지 않으므로 글도 그대로
    fn notice_text_color(&self, e: &El) -> Rgb {
        let K::Text { color, .. } = e.kind else {
            return self.pal.fg;
        };
        let col = self.text_color(color);
        if self.hc() || self.notice_t0.is_none() {
            return col;
        }
        let a = self.notice_alpha();
        let nk = self
            .els
            .iter()
            .find(|f| f.key == "notice.face")
            .and_then(|f| match f.kind {
                K::Face(FaceKind::Notice(nk)) => Some(nk),
                _ => None,
            })
            .unwrap_or(NKind::Info);
        let face = theme::mix(self.pal.bg, self.face_color(FaceKind::Notice(nk)), a);
        theme::mix(face, col, a)
    }

    /// 글 요소를 (x, y)에서 폭 w(px)로 그린다(글 컨트롤의 그리기와 M2 이동 중 면에 그리는 알림 글이 함께 쓴다)
    fn paint_text(&self, dc: HDC, e: &El, x: i32, y: i32, w: i32, col: Rgb) {
        let K::Text {
            font,
            right,
            path,
            wrap,
            lh,
            bold_first,
            ..
        } = e.kind
        else {
            return;
        };
        let s = self.s_();
        let lhp = lh * s;
        let lines: Vec<String> = if wrap {
            let f = self.fonts.get(font);
            let mut m = |t: &str| gfx::text_width(dc, f, t);
            fmt::wrap_keep_all(&e.text, w, &mut m)
        } else {
            e.text.split('\n').map(|x| x.to_string()).collect()
        };
        for (i, l) in lines.iter().enumerate() {
            let f = if bold_first && i == 0 {
                Font::Bold
            } else {
                font
            };
            let fh = self.fonts.get(f);
            let th = gfx::font_height(dc, fh) as f32;
            let top = y + (i as f32 * lhp + (lhp - th) / 2.0).round() as i32;
            let rc = RECT {
                left: x,
                top,
                right: x + w,
                bottom: top + th.ceil() as i32 + 2,
            };
            let mut flags = DT_LEFT;
            if right {
                flags = DT_RIGHT;
            }
            if path {
                // 경로: 가운데를 줄여 칸 안에 다 들어가게(끝 글자가 칸 밖에서 잘리지 않게)
                let mut m = |t: &str| gfx::text_width(dc, fh, t);
                let fit = fmt::middle_ellipsis(l, w, &mut m);
                gfx::draw_line(dc, fh, &fit, &rc, col, flags);
                continue;
            }
            flags |= DT_END_ELLIPSIS;
            gfx::draw_line(dc, fh, l, &rc, col, flags);
        }
    }

    fn face_anim(&mut self, h: HWND, target: Rgb) -> Rgb {
        let anim = self.anim;
        let Some(c) = self.ctls.iter_mut().find(|c| c.hwnd == h) else {
            return target;
        };
        if c.face_t0.is_none() && c.face_to == 0 && c.face_from == 0 {
            c.face_from = target;
            c.face_to = target;
            return target;
        }
        let now = Instant::now();
        let cur = match c.face_t0 {
            Some(t0) => {
                let t = (now.duration_since(t0).as_secs_f32() / 0.1).min(1.0);
                theme::mix(c.face_from, c.face_to, t)
            }
            None => c.face_to,
        };
        if target != c.face_to {
            c.face_from = cur;
            c.face_to = target;
            c.face_t0 = if anim { Some(now) } else { None };
            if !anim {
                return target;
            }
            return cur;
        }
        if let Some(t0) = c.face_t0
            && now.duration_since(t0).as_secs_f32() >= 0.1
        {
            c.face_t0 = None;
            return c.face_to;
        }
        cur
    }

    fn anim_pos(from: f32, to: f32, t0: Option<Instant>, dur: f32) -> f32 {
        match t0 {
            Some(t0) => {
                let t = (t0.elapsed().as_secs_f32() / dur).min(1.0);
                from + (to - from) * theme::ease(t)
            }
            None => to,
        }
    }

    fn focus_visible(&self, h: HWND) -> bool {
        unsafe { GetFocus() == h && (KB.load(Ordering::SeqCst) || CUES.load(Ordering::SeqCst)) }
    }

    /// 고대비 custom draw. 보통 단추·확인란은 표준 그리기(CDRF_DODEFAULT)지만 둘은 직접 그린다(시스템 색만):
    /// - 막힌 주 단추: 플러그인 안의 막힘이라(포커스·Tab 유지, spec §10) 표준 그리기로는 활성 단추와 같아 보였다.
    ///   COLOR_GRAYTEXT 글자·테두리(spec §13 "비활성만 COLOR_GRAYTEXT")
    /// - [자세히]: 표준 단추에는 꺾쇠가 없어 펼침/접힘을 볼 수 없었다. 꺾쇠를 COLOR_BTNTEXT로 그린다
    fn custom_draw_hc(&mut self, cd: &NMCUSTOMDRAW) -> isize {
        let h = cd.hdr.hwndFrom;
        let Some((_, e)) = self.el_of(h) else {
            return CDRF_DODEFAULT as isize;
        };
        let e = e.clone();
        if let K::Check {
            on,
            blocked,
            sw,
            help,
        } = e.kind.clone()
        {
            return self.custom_draw_hc_check(cd, &e, on, blocked, &sw, help.is_some());
        }
        // accent: Enter가 누르는 주 단추(Style::Primary, 막히지 않음). 표준 그리기는 DM_SETDEFID·BS_DEFPUSHBUTTON을 쓰지
        // 않아 주 단추를 보조·위험 단추와 같은 1px 테두리로 그렸다(v6 리뷰 hc/footer/primary-button). WinUI 고대비
        // AccentButton 리소스대로 쉼 = Highlight 면 + HighlightText 글자, 가리킴·눌림 = 뒤집은 색(HighlightText 면 +
        // Highlight 글자·테두리)으로 그린다
        let (blocked, expander, accent) = match e.kind {
            K::Button { blocked: true, .. } => (true, false, false),
            K::Button {
                style: Style::Primary,
                blocked: false,
            } => (false, false, true),
            K::Expander { .. } => (false, true, false),
            // 보조·위험 단추도 직접 그린다. 표준 푸시 단추는 기본 단추 테두리 자리를 비우느라 1px 안쪽(26px)에 그려
            // 직접 그린 주 단추(28px)와 같은 줄에서 위아래 끝이 1px씩 어긋났다(v7 리뷰 hc/footer/secondary-button)
            K::Button { .. } => (false, false, false),
            _ => return CDRF_DODEFAULT as isize,
        };
        let (ox, oy, w, hgt) = self.child_origin(h);
        let s = self.s_();
        let rc = prect(&e.r, s);
        let (fx, fy, fw, fh) = (
            (rc.left - ox) as f32,
            (rc.top - oy) as f32,
            (rc.right - rc.left) as f32,
            (rc.bottom - rc.top) as f32,
        );
        let sys = |i: u32| theme::from_colorref(unsafe { GetSysColor(i as _) });
        let hot = self
            .ctls
            .iter()
            .find(|c| c.hwnd == h)
            .is_some_and(|c| c.hot);
        let pressed = (cd.uItemState & CDIS_SELECTED) != 0
            || unsafe { (SendMessageW(h, BM_GETSTATE, 0, 0) as u32 & BST_PUSHED) != 0 };
        let (face, ink, edge) = if accent {
            let hl = sys(COLOR_HIGHLIGHT as u32);
            let hlt = sys(COLOR_HIGHLIGHTTEXT as u32);
            if hot || pressed {
                (hlt, hl, hl)
            } else {
                (hl, hlt, hl)
            }
        } else if blocked {
            let g = sys(COLOR_GRAYTEXT as u32);
            (sys(COLOR_BTNFACE as u32), g, g)
        } else {
            // WinUI 고대비 Button 리소스: 쉼 = ButtonFace 면 + ButtonText 글자·테두리, 가리킴 = Highlight 면 +
            // HighlightText 글자, 눌림 = HighlightText 면 + Highlight 글자·테두리(결정 15·34 가리킴 상태)
            let hl = sys(COLOR_HIGHLIGHT as u32);
            let hlt = sys(COLOR_HIGHLIGHTTEXT as u32);
            if pressed {
                (hlt, hl, hl)
            } else if hot {
                (hl, hlt, hl)
            } else {
                let t = sys(COLOR_BTNTEXT as u32);
                (sys(COLOR_BTNFACE as u32), t, t)
            }
        };
        let lw = s.round().max(1.0);
        let focus = self.focus_visible(h);
        let ring = self.pal.focus;
        let font = self.fonts.body;
        let label = get_text(h);
        let chev = self
            .ctls
            .iter()
            .find(|c| c.hwnd == h)
            .map(|c| Self::anim_pos(c.chev_from, c.chev_to, c.chev_t0, 0.1))
            .unwrap_or(0.0);
        self.with_backbuffer(cd.hdc, w, hgt, ox, oy, |_, dc| {
            let cv = Canvas::new(dc);
            cv.fill_round(fx, fy, fw, fh, 0.0, face, 255);
            // 반 픽셀 보정은 stroke_round가 한다(호출부에서 또 더하면 1px 선이 두 픽셀로 흐려진다)
            cv.stroke_round(fx, fy, fw, fh, 0.0, lw, edge);
            if expander {
                let isz = 16.0 * s;
                cv.icon(
                    gfx::ICON_CHEVRON,
                    fx + 6.0 * s,
                    fy + (fh - isz) / 2.0,
                    isz,
                    1.5 * s,
                    ink,
                    90.0 * chev,
                );
            }
            drop(cv);
            let trc = RECT {
                left: if expander {
                    (fx + 26.0 * s) as i32
                } else {
                    fx as i32
                },
                top: fy as i32,
                right: (fx + fw) as i32,
                bottom: (fy + fh) as i32,
            };
            let flags = if expander {
                DT_LEFT | DT_VCENTER
            } else {
                DT_CENTER | DT_VCENTER
            };
            gfx::draw_line(dc, font, &label, &trc, ink, flags);
            if focus {
                // 고대비도 라이트·다크와 같은 바깥 실선 링(굵기 ceil(2×배율), 간격 focus_ring)을 시스템 글자 색
                // (COLOR_WINDOWTEXT, 바탕 COLOR_WINDOW와 짝으로 대비가 보장된다)으로 그린다. 예전 DrawFocusRect는 1px 점선이라
                // 결정 27 목표(2px, WCAG 2.4.13)에 못 미쳤고 면을 직접 칠하므로 2.4.13 예외에도 들지 않는다(v8 리뷰 hc/focus/dotted-1px)
                let (g, rw) = focus_ring(s);
                let cv = Canvas::new(dc);
                cv.stroke_round(
                    fx - g - rw,
                    fy - g - rw,
                    fw + 2.0 * (g + rw),
                    fh + 2.0 * (g + rw),
                    0.0,
                    rw,
                    ring,
                );
            }
        });
        CDRF_SKIPDEFAULT as isize
    }

    /// 고대비 확인란: 상자는 표준 그리기(DrawFrameControl DFCS_BUTTONCHECK, 시스템 색)를 그대로 쓰고 배치만 라이트·다크와
    /// 같게 한다(상자 = sw 가운데, 라벨 = 행 왼쪽 48). 표준 BS_CHECKBOX 그리기는 글리프와 글자 사이가 약 3px라
    /// "☐바탕 화면…"처럼 붙어 보였다(win10 #22, v4 리뷰). 컨트롤·이름·Space 토글은 그대로 진짜 BS_CHECKBOX다
    fn custom_draw_hc_check(
        &mut self,
        cd: &NMCUSTOMDRAW,
        e: &El,
        on: bool,
        blocked: bool,
        sw: &R,
        help: bool,
    ) -> isize {
        let h = cd.hdr.hwndFrom;
        let (ox, oy, w, hgt) = self.child_origin(h);
        let s = self.s_();
        let loc = |rr: &R| {
            let rc = prect(rr, s);
            RECT {
                left: rc.left - ox,
                top: rc.top - oy,
                right: rc.right - ox,
                bottom: rc.bottom - oy,
            }
        };
        let swr = loc(sw);
        // 표준 확인란 글리프 13 DIP(Win32 기본 크기)를 상자 칸(20) 가운데에
        let g = (13.0 * s).round() as i32;
        let (cx, cy) = ((swr.left + swr.right) / 2, (swr.top + swr.bottom) / 2);
        let mut gr = RECT {
            left: cx - g / 2,
            top: cy - g / 2,
            right: cx - g / 2 + g,
            bottom: cy - g / 2 + g,
        };
        let lab = loc(&R {
            x: e.r.x + 48.0,
            y: e.r.y + if help { 8.0 } else { 10.0 },
            w: 414.0,
            h: 16.0,
        });
        let hot = self
            .ctls
            .iter()
            .find(|c| c.hwnd == h)
            .is_some_and(|c| c.hot);
        let pressed = (cd.uItemState & CDIS_SELECTED) != 0
            || unsafe { (SendMessageW(h, BM_GETSTATE, 0, 0) as u32 & BST_PUSHED) != 0 };
        let focus = self.focus_visible(h);
        let ring = self.pal.focus;
        let face = self.pal.surface;
        let ink = if blocked {
            theme::from_colorref(unsafe { GetSysColor(COLOR_GRAYTEXT as _) })
        } else {
            self.pal.fg
        };
        let font = self.fonts.body;
        let label = get_text(h);
        self.with_backbuffer(cd.hdc, w, hgt, ox, oy, |_, dc| {
            let cv = Canvas::new(dc);
            cv.fill_round(0.0, 0.0, w as f32, hgt as f32, 0.0, face, 255);
            drop(cv);
            let mut st = DFCS_BUTTONCHECK;
            if on {
                st |= DFCS_CHECKED;
            }
            if blocked {
                st |= DFCS_INACTIVE;
            } else if pressed {
                st |= DFCS_PUSHED;
            } else if hot {
                st |= DFCS_HOT;
            }
            unsafe { DrawFrameControl(dc, &mut gr, DFC_BUTTON, st) };
            if !blocked && (hot || pressed) {
                // 고전 그리기의 DFCS_HOT은 꺼진 상자에서 눈에 띄게 바뀌지 않는다(v7 리뷰 hover/checkbox/unchecked).
                // WinUI 고대비 CheckBox PointerOver처럼 상자 테두리를 Highlight 색으로 둘러 가리킴을 보인다(결정 15·34)
                let lw = s.round().max(1.0);
                let hl = theme::from_colorref(unsafe { GetSysColor(COLOR_HIGHLIGHT as _) });
                let cv = Canvas::new(dc);
                cv.stroke_round(
                    gr.left as f32 - lw,
                    gr.top as f32 - lw,
                    (gr.right - gr.left) as f32 + 2.0 * lw,
                    (gr.bottom - gr.top) as f32 + 2.0 * lw,
                    0.0,
                    lw,
                    hl,
                );
            }
            gfx::draw_line(dc, font, &label, &lab, ink, DT_LEFT | DT_VCENTER);
            if focus {
                // 라이트·다크(9508af5d)와 같은 규칙: 상자 칸과 라벨을 함께 감싸는 바깥 실선 링, 색은 시스템 글자 색(v8 리뷰
                // hc/29-focus-ring/secondary-button-and-checkbox)
                let tw = gfx::text_width(dc, font, &label) as f32;
                let (g, rw) = focus_ring(s);
                // 고대비 확인란 자식 창은 상자 칸(sw) 둘레 여백이 2~4 DIP뿐이라 표준 글리프(13 DIP, gr) 둘레에 링을 그린다:
                // 링 바깥(간격 + 굵기 = 4 DIP 이하)이 sw보다 0.5 DIP만 나가 자식 창 안에 들어간다
                let (bx, by) = (gr.left as f32, gr.top as f32);
                let bh = (gr.bottom - gr.top) as f32;
                // 글자 끝과 링 사이 4 DIP 이상(라이트·다크와 같은 check_ring_pad, v10 리뷰 first/checkbox/focus-ring-gap)
                let right = (lab.left as f32 + tw + check_ring_pad(s, g) + rw).min(w as f32 - 1.0);
                let cv = Canvas::new(dc);
                cv.stroke_round(
                    bx - g - rw,
                    by - g - rw,
                    right - (bx - g - rw),
                    bh + 2.0 * (g + rw),
                    0.0,
                    rw,
                    ring,
                );
            }
        });
        CDRF_SKIPDEFAULT as isize
    }

    /// NM_CUSTOMDRAW(단추·확인란·펼침)
    fn custom_draw(&mut self, cd: &NMCUSTOMDRAW) -> isize {
        if cd.dwDrawStage != CDDS_PREPAINT {
            return CDRF_DODEFAULT as isize;
        }
        if self.hc() {
            return self.custom_draw_hc(cd);
        }
        let h = cd.hdr.hwndFrom;
        let Some((_, e)) = self.el_of(h) else {
            return CDRF_DODEFAULT as isize;
        };
        let e = e.clone();
        let (ox, oy, w, hgt) = self.child_origin(h);
        let s = self.s_();
        let hot = self
            .ctls
            .iter()
            .find(|c| c.hwnd == h)
            .is_some_and(|c| c.hot);
        let pressed = (cd.uItemState & CDIS_SELECTED) != 0
            || unsafe { (SendMessageW(h, BM_GETSTATE, 0, 0) as u32 & BST_PUSHED) != 0 };
        let focus = self.focus_visible(h);
        let p = self.pal;
        let face_rect = |rr: &R| -> (f32, f32, f32, f32) {
            let rc = prect(rr, s);
            (
                (rc.left - ox) as f32,
                (rc.top - oy) as f32,
                (rc.right - rc.left) as f32,
                (rc.bottom - rc.top) as f32,
            )
        };
        match e.kind.clone() {
            K::Button { style, blocked } => {
                let (fx, fy, fw, fh) = face_rect(&e.r);
                let (rest, hov, prs, txt, border) = if blocked {
                    (
                        p.surface2,
                        p.surface2,
                        p.surface2,
                        p.disabled,
                        Some(p.disabled),
                    )
                } else {
                    match style {
                        Style::Primary => (
                            p.accent,
                            p.accent_hover,
                            p.accent_pressed,
                            p.on_accent,
                            None,
                        ),
                        Style::Outline => {
                            (p.surface, p.sec_hover, p.surface2, p.fg, Some(p.border))
                        }
                        Style::Danger => (
                            p.surface,
                            p.danger_hover,
                            p.danger_soft,
                            p.danger_ink,
                            Some(p.border),
                        ),
                    }
                };
                let target = if pressed && !blocked {
                    prs
                } else if hot && !blocked {
                    hov
                } else {
                    rest
                };
                let col = self.face_anim(h, target);
                let rad = (6.0 * s).round();
                let mw = (1.0f32).max(s.round());
                let label = get_text(h);
                let font = self.fonts.body;
                self.with_backbuffer(cd.hdc, w, hgt, ox, oy, |_, dc| {
                    let cv = Canvas::new(dc);
                    cv.fill_round(fx, fy, fw, fh, rad, col, 255);
                    if let Some(b) = border {
                        cv.stroke_round(
                            fx,
                            fy,
                            fw,
                            fh,
                            rad,
                            if blocked { 1.0 } else { mw.min(1.0) },
                            b,
                        );
                    }
                    if focus {
                        let (g, rw) = focus_ring(s);
                        cv.stroke_round(
                            fx - g - rw,
                            fy - g - rw,
                            fw + 2.0 * (g + rw),
                            fh + 2.0 * (g + rw),
                            rad + 3.0 * s,
                            rw,
                            p.focus,
                        );
                    }
                    drop(cv);
                    let rc = RECT {
                        left: fx as i32,
                        top: fy as i32,
                        right: (fx + fw) as i32,
                        bottom: (fy + fh) as i32,
                    };
                    gfx::draw_line(dc, font, &label, &rc, txt, DT_CENTER | DT_VCENTER);
                });
            }
            K::Expander { .. } => {
                let (fx, fy, fw, fh) = face_rect(&e.r);
                let target = if pressed {
                    p.pressed
                } else if hot {
                    p.surface2
                } else {
                    p.bg
                };
                let col = self.face_anim(h, target);
                let rad = (6.0 * s).round();
                let chev = self
                    .ctls
                    .iter()
                    .find(|c| c.hwnd == h)
                    .map(|c| Self::anim_pos(c.chev_from, c.chev_to, c.chev_t0, 0.1))
                    .unwrap_or(0.0);
                let font = self.fonts.body;
                let label = get_text(h);
                self.with_backbuffer(cd.hdc, w, hgt, ox, oy, |_, dc| {
                    let cv = Canvas::new(dc);
                    if col != p.bg {
                        cv.fill_round(fx, fy, fw, fh, rad, col, 255);
                    }
                    if focus {
                        let (g, rw) = focus_ring(s);
                        cv.stroke_round(
                            fx - g - rw,
                            fy - g - rw,
                            fw + 2.0 * (g + rw),
                            fh + 2.0 * (g + rw),
                            rad + 3.0 * s,
                            rw,
                            p.focus,
                        );
                    }
                    let isz = 16.0 * s;
                    cv.icon(
                        gfx::ICON_CHEVRON,
                        fx + 6.0 * s,
                        fy + (fh - isz) / 2.0,
                        isz,
                        1.5 * s,
                        p.fg,
                        90.0 * chev,
                    );
                    drop(cv);
                    let rc = RECT {
                        left: (fx + 26.0 * s) as i32,
                        top: fy as i32,
                        right: (fx + fw) as i32,
                        bottom: (fy + fh) as i32,
                    };
                    gfx::draw_line(dc, font, &label, &rc, p.fg, DT_LEFT | DT_VCENTER);
                });
            }
            K::Check {
                on,
                blocked,
                sw,
                help,
            } => {
                let (sx, sy, swd, shd) = face_rect(&sw);
                let kpos = self
                    .ctls
                    .iter()
                    .find(|c| c.hwnd == h)
                    .map(|c| Self::anim_pos(c.knob_from, c.knob_to, c.knob_t0, 0.1))
                    .unwrap_or(if on { 1.0 } else { 0.0 });
                let on_vis = kpos >= 0.5;
                let target = if blocked {
                    p.surface2
                } else if on_vis {
                    if pressed {
                        p.check_pressed
                    } else if hot {
                        p.check_hover
                    } else {
                        p.accent
                    }
                } else if hot || pressed {
                    p.sw_off_hover
                } else {
                    p.border
                };
                // 끔 → 켬은 면색 보간 하나로(테두리색 → accent). 체크 표시는 켬 쪽 절반에서 나타난다
                let col = self.face_anim(h, target);
                let font = self.fonts.body;
                let small = self.fonts.small;
                let label = get_text(h);
                let lab_r = R {
                    x: e.r.x + 48.0,
                    y: e.r.y + if help.is_some() { 8.0 } else { 10.0 },
                    w: 414.0,
                    h: 16.0,
                };
                let (lx, ly, lw_, lh_) = face_rect(&lab_r);
                let knob_col = if blocked { p.disabled } else { p.knob };
                self.with_backbuffer(cd.hdc, w, hgt, ox, oy, |_, dc| {
                    // 라벨 폭(포커스 링이 라벨까지 감싼다). GDI+ 캔버스를 만들기 전에 GDI로 잰다
                    let tw = (gfx::text_width(dc, font, &label) as f32).min(lw_);
                    let cv = Canvas::new(dc);
                    // 확인란(결정 23): 정사각 반경 4. 켬 = 면색 채움 + 흰 체크, 끔 = 면 + 1px 테두리
                    let rad = 4.0 * s;
                    if on_vis || blocked {
                        cv.fill_round(sx, sy, swd, shd, rad, col, 255);
                    } else {
                        cv.fill_round(sx, sy, swd, shd, rad, p.surface, 255);
                        // 반 픽셀 보정은 stroke_round가 한다(단추 테두리와 같은 경로). 여기서 또 더하면 1px 선(100·125%)이
                        // 정수 경계에 걸려 두 픽셀로 흐려졌다(v4 리뷰: 라이트 #BFBFBF 2열 1.8:1, 결정 27 3:1 미달)
                        let lw = s.max(1.0).round();
                        cv.stroke_round(sx, sy, swd, shd, rad, lw, col);
                    }
                    if on_vis {
                        let a = ((kpos - 0.5) * 2.0).clamp(0.0, 1.0);
                        let ck = if a >= 1.0 {
                            knob_col
                        } else {
                            theme::mix(col, knob_col, a)
                        };
                        cv.icon(
                            gfx::ICON_TICK,
                            sx + 2.0 * s,
                            sy + 2.0 * s,
                            swd - 4.0 * s,
                            1.75 * s,
                            ck,
                            0.0,
                        );
                    }
                    if focus {
                        // 포커스 링은 상자와 라벨을 함께 감싼다(WinUI CheckBox 포커스 표시는 컨트롤 전체, 결정 27의 누름
                        // 영역이 행이다. 예전에는 상자 20만 감싸 켜진 상자와 같은 파랑이라 잘 갈리지 않았다, v6 리뷰)
                        let (g, rw) = focus_ring(s);
                        // 오른쪽은 GDI 글자 폭이 마지막 글자 획의 넘침을 다 담지 않아 링이 '기' 끝 획에 닿아 보였다(v10 리뷰
                        // first/checkbox/focus-ring-gap). 글자 끝과 링 안쪽 사이를 4 DIP 이상 둔다
                        let pad = check_ring_pad(s, g);
                        let right = (lx + tw + pad + rw).min(w as f32 - 1.0);
                        cv.stroke_round(
                            sx - g - rw,
                            sy - g - rw,
                            right - (sx - g - rw),
                            shd + 2.0 * (g + rw),
                            rad + g + rw,
                            rw,
                            p.focus,
                        );
                    }
                    drop(cv);
                    let rc = RECT {
                        left: lx as i32,
                        top: ly as i32 - 2,
                        right: (lx + lw_) as i32,
                        bottom: (ly + lh_) as i32 + 2,
                    };
                    gfx::draw_line(
                        dc,
                        font,
                        &label,
                        &rc,
                        if blocked { p.disabled } else { p.fg },
                        DT_LEFT | DT_VCENTER,
                    );
                    if let Some(hp) = &help {
                        let hr = R {
                            x: e.r.x + 48.0,
                            y: e.r.y + 28.0,
                            // 사양 box.data.help 폭 380: "되돌릴 수 없어요."가 한 줄로 내려간다
                            w: 380.0,
                            h: 32.0,
                        };
                        let (hx, hy, hw, _) = face_rect(&hr);
                        let mut m = |t: &str| gfx::text_width(dc, small, t);
                        let lines = fmt::wrap_keep_all(hp, hw as i32, &mut m);
                        let th = gfx::font_height(dc, small) as f32;
                        let lhp = 16.0 * s;
                        for (i, l) in lines.iter().enumerate() {
                            let top = (hy + i as f32 * lhp + (lhp - th) / 2.0).round() as i32;
                            let rc = RECT {
                                left: hx as i32,
                                top,
                                right: (hx + hw) as i32,
                                bottom: top + th.ceil() as i32 + 2,
                            };
                            gfx::draw_line(dc, small, l, &rc, p.muted, DT_LEFT);
                        }
                    }
                });
            }
            _ => return CDRF_DODEFAULT as isize,
        }
        CDRF_SKIPDEFAULT as isize
    }

    fn paint_progress(&mut self, h: HWND) {
        unsafe {
            let mut ps: PAINTSTRUCT = core::mem::zeroed();
            let hdc = BeginPaint(h, &mut ps);
            self.paint_progress_dc(h, hdc);
            EndPaint(h, &ps);
        }
    }

    /// 막대를 hdc에 그린다(WM_PAINT와 WM_PRINTCLIENT가 함께 쓴다)
    fn paint_progress_dc(&mut self, h: HWND, hdc: HDC) {
        let (ox, oy, w, hh) = self.child_origin(h);
        let v = self.prog.interp.shown.clamp(0.0, 100.0) as f32;
        // 끝을 모르는 단계 + 움직임 켬: 채움 대신 왼쪽에서 오른쪽으로 지나가는 조각(결정 29).
        // 움직임 끔이면 채움 없는 정지 막대(트랙과 트랙 선만)이고 경과 줄이 대신한다. 앞 단계 값으로 채우면
        // 같은 끝을 모르는 단계가 앞 단계에 따라 빈 막대·약 10% 막대로 달라 보였다(v16 리뷰
        // progress/wv2-install/anim-off/stale-fill·progress/msi-stage/anim-off-empty-bar)
        let still = !self.anim && self.prog_indeterminate();
        let sweep = match self.prog.ind_since {
            Some(t0) if self.anim && self.prog_indeterminate() => Some(t0.elapsed().as_secs_f64()),
            _ => None,
        };
        let p = self.pal;
        let hc = self.hc();
        let shown_pct = self.prog.interp.percent();
        let s = self.s_();
        // 트랙(--track)은 상자(--surface) 위를 전제로 한 색이라 다크 창 바탕(--bg) 위에서는 바탕과 같다.
        // passive 창은 막대가 바탕 위에 놓이므로 그때만 --surface로 칠한다(채움 대비 3.1, 라이트는 그대로)
        let track = if self.kind == Kind::Passive && p.mode == Mode::Dark {
            p.surface
        } else {
            p.track
        };
        self.with_backbuffer(hdc, w, hh, ox, oy, |_, dc| {
            let cv = Canvas::new(dc);
            let (fw, fh) = (w as f32, hh as f32);
            if hc {
                // 고대비: 표준 막대처럼 각진 1px 테두리(창 글자 색) 안에 강조 색 조각
                cv.fill_round(0.0, 0.0, fw, fh, 0.0, p.border, 255);
                cv.fill_round(1.0, 1.0, fw - 2.0, fh - 2.0, 0.0, p.track, 255);
                if let Some((l, r)) = sweep.and_then(|el| progress::sweep(el, (fw - 2.0) as f64)) {
                    cv.fill_round(
                        1.0 + l as f32,
                        1.0,
                        (r - l) as f32,
                        fh - 2.0,
                        0.0,
                        p.accent,
                        255,
                    );
                } else if sweep.is_none() && !still && shown_pct >= 1 {
                    // 결정 막대: 채움 폭 = 퍼센트 칸과 같은 보간 값(표준 그리기는 PBM_SETPOS를 천천히 따라가
                    // passive 창에서 글자 83%·채움 6%로 어긋났다, v3-6a393bb0 hc-27)
                    let fill = (fw - 2.0) * v / 100.0;
                    if fill > 0.0 {
                        cv.fill_round(1.0, 1.0, fill, fh - 2.0, 0.0, p.accent, 255);
                    }
                }
                return;
            }
            cv.fill_round(0.0, 0.0, fw, fh, fh / 2.0, track, 255);
            // 트랙 면(--track)은 상자 면 대비 1.2:1 안팎이라 0%·낮은 값에서 막대 길이가 보이지 않았다. WinUI ProgressBar처럼
            // 가운데에 진한 1px 트랙 선(면 대비 3:1 이상)을 긋고 채움·조각은 그 위에 막대 두께로 얹는다(굵기로 갈린다,
            // v10 리뷰 progress/bar/track-contrast)
            let lw = s.max(1.0).round();
            cv.fill_round(
                0.0,
                ((fh - lw) / 2.0).round(),
                fw,
                lw,
                0.0,
                p.track_line,
                255,
            );
            if let Some(el) = sweep {
                if let Some((l, r)) = progress::sweep(el, fw as f64) {
                    let seg = ((r - l) as f32).max(fh);
                    let x = (l as f32).min(fw - seg).max(0.0);
                    cv.fill_round(x, 0.0, seg, fh, fh / 2.0, p.accent, 255);
                }
                return;
            }
            // 퍼센트 칸이 0%인 동안은 채움을 그리지 않는다(최소 폭 점이 0%와 어긋났다, r2 light-11)
            let fill = fw * v / 100.0;
            if fill > 0.0 && shown_pct >= 1 && !still {
                cv.fill_round(0.0, 0.0, fill.max(fh), fh, fh / 2.0, p.accent, 255);
            }
        });
    }

    // ------------------------------------------------------------ 동작

    pub fn show(&mut self, screen: Screen) {
        self.screen = screen;
        let caption = match (self.kind, self.val("mode").as_str()) {
            (Kind::Uninstall, _) => "cuiCaptionUninstall",
            // passive 창도 설치 창과 같이 mode로 고른다(/P만 준 처음 설치는 '설치')
            (_, "update") => "cuiCaptionUpdate",
            _ => "cuiCaptionInstall",
        };
        let cap = fmt::fill(&self.str(caption), &[("product", &self.val("product"))]);
        let w = wide(&cap);
        *CAPTION.lock().unwrap() = w.clone();
        unsafe {
            SetWindowTextW(self.main, w.as_ptr());
        }
        if screen == Screen::First {
            if self.instdir.is_empty() {
                self.instdir = self.val("instdir");
            }
            self.recheck();
            self.shown_notice = Some(self.notice_id());
            unsafe { SetTimer(self.surface, TIMER_RECHECK, self.recheck_ms(), None) };
        } else if screen == Screen::UnConfirm {
            if self.instdir.is_empty() {
                self.instdir = self.val("instdir");
            }
            self.app = sys::app_state(&self.exes());
            self.shown_notice = Some(self.notice_id());
            unsafe { SetTimer(self.surface, TIMER_RECHECK, self.recheck_ms(), None) };
        } else {
            unsafe { KillTimer(self.surface, TIMER_RECHECK) };
        }
        if self.kind == Kind::Passive && screen == Screen::Failed {
            self.passive_fail();
        }
        self.set_close_enabled(!(screen == Screen::Progress && !self.prog.cancel));
        self.rebuild();
        self.hide_nsis();
        match screen {
            Screen::Failed => self.taskbar_state(TBPF_ERROR),
            Screen::Done | Screen::UnDone | Screen::LaunchFailed | Screen::Declined => {
                self.taskbar_state(TBPF_NOPROGRESS)
            }
            _ => {}
        }
        // 화면 알림 낭독은 여기서 보내지 않고 WM_APP_SYNC가 첫 포커스를 둔 뒤 보낸다(`entry_announce` 주석).
        // 낭독은 LiveRegion 알림 하나로 한다. EVENT_SYSTEM_ALERT는 소리를 내는지 실측(R16)하지 못해
        // 결정 32('소리를 내면 쓰지 않는다')의 안전한 쪽으로 부르지 않는다. 실측해 소리가 없으면 다시 검토한다
        let has_notice = self.shown_notice.as_deref().is_some_and(|n| !n.is_empty());
        self.entry_pending = entry_announce(screen, has_notice);
        unsafe { PostMessageW(self.surface, WM_APP_SYNC, 0, 0) };
        if !self.revealed {
            unsafe { PostMessageW(self.surface, WM_APP_REVEAL, 0, 0) };
        }
    }

    fn notice_id(&self) -> String {
        let mut v = Vec::new();
        if self.screen == Screen::UnConfirm {
            self.build_unconfirm(&mut v);
        } else {
            self.build_first(&mut v);
        }
        v.iter()
            .find(|e| e.key == "notice.text")
            .map(|e| e.text.clone())
            .unwrap_or_default()
    }

    fn set_close_enabled(&self, on: bool) {
        unsafe {
            let m = GetSystemMenu(self.main, 0);
            if !m.is_null() {
                EnableMenuItem(
                    m,
                    SC_CLOSE,
                    MF_BYCOMMAND | if on { MF_ENABLED } else { MF_GRAYED },
                );
            }
            // 캡션 [×]는 비클라이언트 영역을 다시 그려야 바뀐 상태로 보인다(r2: 결과 화면에서 흐린 채 남음)
            RedrawWindow(self.main, null(), null_mut(), RDW_FRAME | RDW_INVALIDATE);
        }
    }

    fn passive_fail(&mut self) {
        unsafe {
            let mut style = GetWindowLongW(self.main, GWL_STYLE) as u32;
            style |= WS_SYSMENU;
            let mut ex = GetWindowLongW(self.main, GWL_EXSTYLE) as u32;
            ex &= !WS_EX_NOACTIVATE;
            SetWindowLongW(self.main, GWL_STYLE, style as i32);
            SetWindowLongW(self.main, GWL_EXSTYLE, ex as i32);
            // 시스템 메뉴를 되살리면 캡션 아이콘도 보여야 한다(passive 창은 아이콘 없이 시작했다)
            let sm = windows_sys::Win32::UI::HiDpi::GetSystemMetricsForDpi(SM_CXSMICON, self.dpi);
            let big = windows_sys::Win32::UI::HiDpi::GetSystemMetricsForDpi(SM_CXICON, self.dpi);
            let hs = self.app_icon(sm);
            let hb = self.app_icon(big);
            SendMessageW(self.main, WM_SETICON, ICON_SMALL as usize, hs as isize);
            SendMessageW(self.main, WM_SETICON, ICON_BIG as usize, hb as isize);
            self.fit_window(true);
            let fi = FLASHWINFO {
                cbSize: core::mem::size_of::<FLASHWINFO>() as u32,
                hwnd: self.main,
                dwFlags: FLASHW_TRAY | FLASHW_TIMERNOFG,
                uCount: 0,
                dwTimeout: 0,
            };
            FlashWindowEx(&fi);
        }
    }

    fn taskbar_state(&self, st: TBPFLAG) {
        if self.taskbar.is_null() {
            return;
        }
        unsafe {
            let f: unsafe extern "system" fn(*mut c_void, HWND, TBPFLAG) -> i32 =
                vfn(self.taskbar, 10);
            f(self.taskbar, self.main, st);
        }
    }

    fn taskbar_value(&self, v: u64) {
        if self.taskbar.is_null() {
            return;
        }
        unsafe {
            let f: unsafe extern "system" fn(*mut c_void, HWND, u64, u64) -> i32 =
                vfn(self.taskbar, 9);
            f(self.taskbar, self.main, v, 100);
        }
    }

    /// 진입: 단추 누름(Space·Enter·마우스)
    fn on_click(&mut self, id: u16) {
        let Some(c) = self.ctls.iter().find(|c| c.id == id) else {
            return;
        };
        let key = c.key.clone();
        let el = self.els.iter().find(|e| e.key == key).cloned();
        if let Some(El {
            kind: K::Button { blocked: true, .. },
            ..
        }) = el
        {
            // 막힌 까닭(첫 화면 알림)을 다시 알린다. 상태는 acc_state가 '사용할 수 없음'으로 싣는다
            if self.screen == Screen::First {
                self.announce_key("notice.text");
            }
            return;
        }
        match key.as_str() {
            "box.folder.change" => self.pick(),
            "box.folder.default" => {
                self.instdir = self.val("defdir");
                self.after_folder();
            }
            "box.shortcut" => {
                if self.val("noshortcut") != "1" {
                    self.shortcut = !self.shortcut;
                    self.rebuild();
                }
            }
            "box.launch" => {
                self.launch = !self.launch;
                self.rebuild();
            }
            "box.data" => {
                self.data = !self.data;
                self.rebuild();
            }
            "fail.details" => {
                self.details = !self.details;
                self.rebuild();
                if self.details {
                    self.announce_key("fail.panel.text");
                }
            }
            "ftr.copy" => {
                let report = self.report();
                if sys::copy_text(self.main, &report) {
                    self.copied = true;
                    self.rebuild();
                    self.announce_key("ftr.copy");
                    unsafe { SetTimer(self.surface, TIMER_COPIED, 2000, None) };
                }
            }
            "ftr.cancel" => request_cancel(),
            "ftr.primary" | "ftr.secondary" | "ftr.danger" => self.act(&key),
            // 막힌 첫 화면의 [닫기]: Esc와 같다
            "ftr.close" => self.leave("cancel"),
            _ => {}
        }
    }

    fn act(&mut self, key: &str) {
        let action = match (self.screen, key) {
            (Screen::First, "ftr.primary") if self.val("mode") == "downgrade" => "cancel",
            (Screen::First, _) => {
                // 누르는 순간 앱 실행 여부를 다시 잰다. 화면 단추 이름과 다르면 진행하지 않는다
                let was = self.app != AppState::None;
                self.app = sys::app_state(&self.exes());
                let now = self.app != AppState::None;
                dbg(&format!("act first was={was} now={now}"));
                if now && !was {
                    let before = self.shown_notice.clone().unwrap_or_default();
                    let old = self.els.clone();
                    self.rebuild();
                    let n = self.notice_id();
                    self.start_notice_motion(&old, &before, &n);
                    self.shown_notice = Some(n);
                    self.announce_key("notice.text");
                    return;
                }
                "install"
            }
            (Screen::UnConfirm, "ftr.danger") => {
                // 누르는 순간 앱 실행 여부를 다시 잰다(결정 31). 화면이 실행 중이 아니었는데 켜져 있으면 진행하지 않고 알린다
                let was = self.app != AppState::None;
                self.app = sys::app_state(&self.exes());
                dbg(&format!(
                    "act unconfirm was={was} now={}",
                    self.app != AppState::None
                ));
                if self.app != AppState::None && !was {
                    let before = self.shown_notice.clone().unwrap_or_default();
                    let old = self.els.clone();
                    self.rebuild();
                    let n = self.notice_id();
                    self.start_notice_motion(&old, &before, &n);
                    self.shown_notice = Some(n);
                    self.announce_key("notice.text");
                    return;
                }
                "uninstall"
            }
            (Screen::UnConfirm, _) => "cancel",
            (Screen::Done, "ftr.primary") => "launch",
            (Screen::Failed, "ftr.primary") => match self.failure().buttons {
                Buttons::Close | Buttons::CloseRetry => "close",
                Buttons::Retry => "retry",
                Buttons::Open => "launch",
            },
            (Screen::Failed, "ftr.secondary") if self.failure().buttons == Buttons::CloseRetry => {
                "retry"
            }
            (Screen::Declined, "ftr.secondary") => "retry",
            _ => "close",
        };
        self.leave(action);
    }

    /// NSIS의 페이지 leave로 넘긴다([다음] = IDOK)
    fn leave(&mut self, action: &str) {
        dbg(&format!("leave {action} t={}ms", log_ms()));
        self.action = action.to_string();
        unsafe { KillTimer(self.surface, TIMER_RECHECK) };
        let main = self.main;
        unsafe {
            PASS.store(true, Ordering::SeqCst);
            let next = GetDlgItem(main, 1);
            EnableWindow(next, 1);
            PostMessageW(main, WM_COMMAND, 1, next as isize);
        }
    }

    /// Enter(포커스가 단추가 아닐 때) = 화면의 기본 단추
    fn on_enter(&mut self) {
        let key = match self.screen {
            Screen::Progress => return,
            _ => "ftr.primary",
        };
        if let Some(c) = self.ctls.iter().find(|c| c.key == key) {
            let id = c.id;
            self.on_click(id);
        }
    }

    /// Esc·Alt+F4·캡션 닫기
    fn on_escape(&mut self) {
        match self.screen {
            Screen::First | Screen::UnConfirm => self.leave("cancel"),
            Screen::Progress => {
                if self.prog.cancel {
                    request_cancel();
                }
            }
            Screen::None => {}
            _ => self.leave("close"),
        }
    }

    fn pick(&mut self) {
        let title = self.str("cuiPickFolder");
        let start = std::env::var("USERPROFILE").unwrap_or_default();
        let main = self.main;
        // 폴더 창은 모달이라 그동안 메시지가 돈다. Ui를 빌린 채로 열지 않는다
        // 고른 폴더 뒤에 붙이는 이름은 제품명(한글)이 아니라 기본 설치 폴더 이름이다(installer.nsi INSTALLDIRNAME)
        let product = self.val("dirname");
        PENDING_PICK
            .lock()
            .unwrap()
            .replace((title, start, product, main as isize));
        unsafe { PostMessageW(self.surface, WM_APP + 0x40, 0, 0) };
    }

    fn after_folder(&mut self) {
        self.recheck();
        let old = self.els.clone();
        self.rebuild();
        let n = self.notice_id();
        if self.shown_notice.as_deref() != Some(n.as_str()) {
            let before = self.shown_notice.clone().unwrap_or_default();
            self.start_notice_motion(&old, &before, &n);
            self.shown_notice = Some(n);
            self.announce_key("notice.text");
        }
    }

    pub fn report(&self) -> String {
        let f = self.failure();
        // 보고 글의 글자는 모두 LangString이다(design-copy가 본다, v5 리뷰 failed/report/task-and-title)
        let task = self.str(match (self.kind, self.val("mode").as_str()) {
            (Kind::Uninstall, _) => "cuiReportTaskUninstall",
            (Kind::Passive, "update") => "cuiReportTaskPassive",
            (_, "update") => "cuiReportTaskUpdate",
            _ => "cuiReportTaskInstall",
        });
        let old = self.val("old");
        let old = if old.is_empty() {
            self.str("cuiReportNone")
        } else {
            old
        };
        let theme_name = self.str(match self.pal.mode {
            Mode::Dark => "cuiReportDark",
            _ => "cuiReportLight",
        });
        let hc = self.str(if self.hc() {
            "cuiReportOn"
        } else {
            "cuiReportOff"
        });
        let build = theme::build();
        let major = if build >= 22000 { 11 } else { 10 };
        let lines = [
            fmt::fill(
                &self.str("cuiReportTitle"),
                &[("product", &self.val("product"))],
            ),
            fmt::fill(&self.str("cuiReportTask"), &[("task", &task)]),
            // 자세히 패널의 두 줄과 같은 문장(cuiDetailCode·cuiDetailBuild)
            fmt::fill(
                &self.str("cuiDetailCode"),
                &[("code", &f.code), ("stage", &self.stage_name())],
            ),
            fmt::fill(
                &self.str("cuiReportFile"),
                &[("version", &self.val("version"))],
            ),
            fmt::fill(&self.str("cuiReportInstalled"), &[("old", &old)]),
            fmt::fill(
                &self.str("cuiReportWindows"),
                &[
                    ("major", &major.to_string()),
                    ("build", &theme::build_text()),
                    ("arch", sys::os_arch()),
                ],
            ),
            fmt::fill(
                &self.str("cuiReportEnv"),
                &[
                    ("scale", &(self.dpi * 100 / 96).to_string()),
                    ("theme", &theme_name),
                    ("hc", &hc),
                    ("text", &theme::text_scale().to_string()),
                ],
            ),
            fmt::fill(&self.str("cuiReportDetail"), &[("raw", &self.val("raw"))]),
        ];
        let profile = std::env::var("USERPROFILE").unwrap_or_default();
        fmt::mask_profile(&lines.join("\r\n"), &profile)
    }

    // ------------------------------------------------------------ 진행

    fn pull_progress(&mut self) {
        let (plan, stage, frac, done, total, complete, cancel, closed) = {
            let mut sh = SHARED.lock().unwrap();
            sh.dirty = false;
            (
                sh.plan.clone(),
                sh.stage.clone(),
                sh.frac,
                sh.done_bytes,
                sh.total_bytes,
                sh.complete,
                sh.cancel,
                sh.cancel_closed,
            )
        };
        let refs: Vec<(&str, f64)> = plan.iter().map(|(a, b)| (a.as_str(), *b)).collect();
        self.prog.plan = fmt::normalize(&refs);
        let mut need_rebuild = false;
        let mut announce_cancelling = false;
        // 단추를 살릴 단계(결정 35)는 `cancel_allowed` 한 곳이 정한다
        let msi_done = plan.iter().any(|(s, _)| s == "msi");
        let cancel_now = cancel_allowed(&stage, self.kind, msi_done, cancel, closed);
        let dropped = self.prog.cancel && !cancel_now;
        if cancel_now != self.prog.cancel {
            self.prog.cancel = cancel_now;
            self.set_close_enabled(cancel_now);
            need_rebuild = true;
        }
        let actual = progress::actual(
            &self.prog.plan,
            &stage,
            frac,
            complete,
            self.prog.interp.target,
        );
        if cancelling_copy(&stage, &self.prog.stage, self.kind, cancel, complete) {
            // '취소하는 중'에는 막대·퍼센트를 누른 자리에 세운다. 되돌림 끝 지점(cui::CancelPoint)이 남은 파일을 다 쓴
            // 뒤라 그동안 cui::Watch가 값을 계속 올리는데, 취소 요청과 반대 방향의 신호를 보이지 않는다(가짜 값 없이
            // 실제로 받은 마지막 값에 멈춤, 결정 29·30. v19 리뷰 progress/copy-cancel/bar-advances-while-cancelling)
            self.prog.interp.freeze();
        } else {
            self.prog
                .interp
                .set_actual(actual, complete, now_s(), self.anim);
        }
        if stage != self.prog.stage {
            self.prog.stage = stage.clone();
            self.prog.cancelling = false;
            self.prog.ind_since = progress::indeterminate(&stage).then(Instant::now);
            self.prog.ind_shown = 0;
            let status = self.stage_status(&stage, done, total);
            self.prog.status = status.clone();
            need_rebuild = true;
            self.set_status(&status, true);
        } else if cancel && stage == "copy" && self.kind != Kind::Passive {
            // 복사 단계의 [취소]는 지금 쓰는 파일이 끝나야 되돌리기로 넘어간다(NSIS File은 도중에 멈추지 않는다).
            // 그 몇 초 동안 단추만 사라진 채 '파일 복사 중'이 남지 않게 상태 줄을 바꾸고 한 번 알린다
            if !self.prog.cancelling {
                self.prog.cancelling = true;
                let status = self.str("cuiStepCancelling");
                self.prog.status = status.clone();
                // [취소]가 사라지는 같은 갱신에서 포커스가 진행 막대로 옮겨진다. 알림을 먼저 보내면 Narrator가 뒤이은
                // FocusChanged를 읽으며 알림을 버린다(N22 낭독 재측정 7회 중 1회만 들림, `entry_announce`와 같은 꼴).
                // 그래서 포커스를 옮긴 뒤에 알린다
                announce_cancelling = need_rebuild && self.screen == Screen::Progress;
                self.set_status(&status, !announce_cancelling);
            }
        } else {
            let status = self.stage_status(&stage, done, total);
            if status != self.prog.status {
                self.prog.status = status.clone();
                self.set_status(&status, false);
            }
        }
        if need_rebuild && self.screen == Screen::Progress {
            self.rebuild();
            if self.prog.cancel {
                self.focus("ftr.cancel");
            } else if dropped {
                // 포커스가 있던 [취소]가 사라졌다: 이름과 값이 있는 진행 막대로 옮긴다(initial_focus와 같은 자리)
                if let Some(k) = self.initial_focus() {
                    self.focus(k);
                }
            }
            if announce_cancelling {
                self.announce_key("prog.status");
            }
        }
        // 끝을 모르는 단계는 작업 표시줄도 값 없는 막대(가짜 값 금지)
        self.taskbar_state(if self.prog_indeterminate() {
            TBPF_INDETERMINATE
        } else {
            TBPF_NORMAL
        });
        self.kick_timer();
    }

    /// 끝을 모르는 단계의 경과 줄(10초 뒤부터). 움직임 켬은 분 단위(막대가 움직여 살아 있음을 보인다),
    /// 움직임 끔은 막대가 멈춰 있으니 10초마다 바뀌는 초 단위로 대신한다(결정 29). 10초 전이면 None
    fn elapsed_status(&self, min_key: &str, sec_key: &str) -> Option<String> {
        let v = self.prog.ind_shown;
        if v == 0 {
            return None;
        }
        Some(if self.anim {
            fmt::fill(&self.str(min_key), &[("min", &v.to_string())])
        } else {
            fmt::fill(&self.str(sec_key), &[("elapsed", &fmt::elapsed(v))])
        })
    }

    fn stage_status(&self, stage: &str, done: u64, total: Option<u64>) -> String {
        let key = match stage {
            "close-app" => "cuiStepCloseApp",
            "msi" => {
                // 끝을 모르는 단계(결정 29): WebView2 설치와 같은 경과 줄 규칙
                if let Some(t) =
                    self.elapsed_status("cuiStepRemoveOldElapsed", "cuiStepRemoveOldElapsedSec")
                {
                    return t;
                }
                "cuiStepRemoveOld"
            }
            "wv2-get" => {
                let (a, b) = fmt::progress_size(done, total, 1024);
                return fmt::fill(
                    &self.str("cuiStepWv2GetSize"),
                    &[("done", &a), ("total", &b.unwrap_or_else(|| "-".into()))],
                );
            }
            "wv2-install" => {
                if let Some(t) =
                    self.elapsed_status("cuiStepWv2InstallElapsed", "cuiStepWv2InstallElapsedSec")
                {
                    return t;
                }
                "cuiStepWv2Install"
            }
            "copy" => "cuiStepCopy",
            "shortcut" => "cuiStepShortcut",
            "un-files" => "cuiUnStepFiles",
            "un-shortcut" => "cuiUnStepShortcut",
            "un-data" => "cuiUnStepData",
            "close-app-un" => "cuiStepCloseApp",
            _ => "cuiStepFinish",
        };
        self.str(key)
    }

    /// 글자 컨트롤 하나의 글을 바꾼다. 그리기(draw_static)는 El 글을 쓰므로 둘 다 바꾼다
    fn set_text(&mut self, key: &str, text: &str) -> bool {
        if let Some(e) = self.els.iter_mut().find(|e| e.key == key) {
            e.text = text.to_string();
        }
        let Some(h) = self.hwnd_of(key) else {
            return false;
        };
        unsafe {
            let w = wide(text);
            SetWindowTextW(h, w.as_ptr());
            InvalidateRect(h, null(), 0);
        }
        true
    }

    fn set_status(&mut self, text: &str, announce: bool) {
        if self.kind == Kind::Passive {
            // passive 창은 포커스를 뺏지 않는 조용한 창이라 단계 글을 알리지 않는다(퍼센트 알림만, 결정 8)
            if !self.passive_update_line() {
                self.set_text("p.status", text);
            }
            return;
        }
        if self.set_text("prog.status", text) && announce {
            self.announce_key("prog.status");
        }
    }

    /// 첫 등장이 끝나면 WS_EX_LAYERED를 뗀다: 겹창이면 DWM이 캡션 단추(닫기)를 그리지 않는다
    fn end_layered(&self) {
        unsafe {
            let ex = GetWindowLongW(self.main, GWL_EXSTYLE) as u32;
            if ex & WS_EX_LAYERED != 0 {
                SetWindowLongW(self.main, GWL_EXSTYLE, (ex & !WS_EX_LAYERED) as i32);
                SetWindowPos(
                    self.main,
                    null_mut(),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
                RedrawWindow(
                    self.main,
                    null(),
                    null_mut(),
                    RDW_INVALIDATE | RDW_FRAME | RDW_ALLCHILDREN,
                );
            }
        }
    }

    fn kick_timer(&self) {
        unsafe { SetTimer(self.surface, TIMER_ANIM, 16, None) };
    }

    /// M2(spec M2, 결정 16): 첫 화면·제거 확인의 알림이 생기거나 사라질 때 200ms 동안 알림을 α 0 ↔ 1로 바꾸고
    /// 아래 요소(상자·단추·확인란·글)를 옛 자리에서 새 자리로 함께 옮긴다. rebuild 바로 뒤(그리기가 꺼진 동안)
    /// 부른다: 처음 모양(옛 자리 + α 0)을 여기서 맞춰 두면 WM_APP_REBUILT가 그 모양을 그린다(새 자리가 한 번
    /// 보였다가 되돌아가지 않게). 움직임 끔이면 아무것도 하지 않는다(새 배치가 바로 보인다)
    fn start_notice_motion(&mut self, old: &[El], before: &str, now_notice: &str) {
        if !self.anim || self.screen == Screen::None {
            return;
        }
        let final_els = self.els.clone();
        let mut from = HashMap::new();
        for e in final_els.iter().filter(|e| !e.key.starts_with("notice.")) {
            if let Some(o) = old.iter().find(|o| o.key == e.key)
                && (o.r.y - e.r.y).abs() > 0.25
            {
                from.insert(e.key.clone(), o.r.y);
            }
        }
        // 사라지는 알림은 옛 배치에서 가져와 α 1 → 0으로 그린다. 바뀐 알림(다른 글)은 새 알림이 α 0 → 1
        let out: Vec<El> = if now_notice.is_empty() && !before.is_empty() {
            old.iter()
                .filter(|o| o.key.starts_with("notice."))
                .cloned()
                .collect()
        } else {
            Vec::new()
        };
        let (a0, a1) = if out.is_empty() {
            (0.0, 1.0)
        } else {
            (1.0, 0.0)
        };
        self.notice_from = a0;
        self.notice_to = a1;
        let t0 = Instant::now();
        self.notice_t0 = Some(t0);
        if !from.is_empty() || !out.is_empty() {
            self.tween_from = from;
            self.tween_final = final_els;
            self.tween_out = out;
            self.tween_t0 = Some(t0);
            // 알림 글 컨트롤은 이동 동안 숨기고 면에 그린다(상자가 알림 위를 지나갈 때 상자가 위에 오게)
            if let Some(h) = self.hwnd_of("notice.text") {
                unsafe { ShowWindow(h, SW_HIDE) };
            }
            self.apply_tween(0.0);
        }
        self.kick_timer();
    }

    /// 이동 비율 `e`(곡선을 거친 0..1)의 배치를 `self.els`에 넣고 움직이는 자식 창을 한 번에 옮긴다
    fn apply_tween(&mut self, e: f32) {
        if self.tween_t0.is_none() {
            return;
        }
        let mut cur: Vec<El> = self.tween_out.clone();
        for el in &self.tween_final {
            let mut c = el.clone();
            if let Some(&fy) = self.tween_from.get(&el.key) {
                let dy = (fy - el.r.y) * (1.0 - e);
                c.r.y += dy;
                if let K::Check { sw, .. } = &mut c.kind {
                    sw.y += dy;
                }
            }
            cur.push(c);
        }
        self.els = cur;
        let moves: Vec<(HWND, RECT)> = self
            .ctls
            .iter()
            .filter(|c| self.tween_from.contains_key(&c.key))
            .filter_map(|c| {
                let el = self.els.iter().find(|x| x.key == c.key)?;
                Some((c.hwnd, self.child_rect(el)))
            })
            .collect();
        unsafe {
            let mut dwp = BeginDeferWindowPos(moves.len() as i32);
            for (h, rc) in &moves {
                if !dwp.is_null() {
                    dwp = DeferWindowPos(
                        dwp,
                        *h,
                        null_mut(),
                        rc.left,
                        rc.top,
                        rc.right - rc.left,
                        rc.bottom - rc.top,
                        SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOREDRAW,
                    );
                }
            }
            if !dwp.is_null() {
                EndDeferWindowPos(dwp);
            }
        }
    }

    /// M2 이동을 끝낸다: 새 배치를 그대로 두고 숨긴 알림 글을 다시 보이고, 미룬 낭독을 보낸다
    fn end_tween(&mut self) {
        if self.tween_t0.take().is_none() {
            return;
        }
        if !self.tween_final.is_empty() {
            self.apply_final_positions();
        }
        self.tween_from.clear();
        self.tween_out.clear();
        self.tween_final.clear();
        if let Some(h) = self.hwnd_of("notice.text") {
            unsafe { ShowWindow(h, SW_SHOWNA) };
        }
        if self.announce_after.replace(false) {
            self.announce_key("notice.text");
        }
    }

    fn apply_final_positions(&mut self) {
        self.els = core::mem::take(&mut self.tween_final);
        let moves: Vec<(HWND, RECT)> = self
            .ctls
            .iter()
            .filter(|c| self.tween_from.contains_key(&c.key))
            .filter_map(|c| {
                let el = self.els.iter().find(|x| x.key == c.key)?;
                Some((c.hwnd, self.child_rect(el)))
            })
            .collect();
        for (h, rc) in moves {
            unsafe {
                SetWindowPos(
                    h,
                    null_mut(),
                    rc.left,
                    rc.top,
                    rc.right - rc.left,
                    rc.bottom - rc.top,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOREDRAW,
                )
            };
        }
    }

    /// 16ms 틱: 보간·움직임. 할 일이 없으면 타이머를 끈다
    fn tick(&mut self) {
        let mut busy = false;
        let now = Instant::now();
        // M1 첫 등장
        if let Some(t0) = self.fade_t0 {
            let t = (now.duration_since(t0).as_secs_f32() / 0.2).min(1.0);
            let a = (theme::ease(t) * 255.0).round() as u8;
            unsafe { SetLayeredWindowAttributes(self.main, 0, a, LWA_ALPHA) };
            if t >= 1.0 {
                self.fade_t0 = None;
                self.end_layered();
            } else {
                busy = true;
            }
        }
        // M5 진행 막대
        if self.screen == Screen::Progress {
            if self.prog.interp.step(now_s()) {
                busy = true;
            }
            let pct = self.prog.interp.percent();
            let ind = self.prog_indeterminate();
            if let Some(h) = self.hwnd_of("prog.bar").or_else(|| self.hwnd_of("p.bar")) {
                unsafe {
                    // 끝을 모르는 단계는 움직임 설정과 상관없이 값 없는 마키 막대다(UIA). 같은 막대를 단계 사이에
                    // 다시 쓰므로(포커스가 막대에 있을 수 있어 다시 만들지 않는다) 마키 표시를 단계에 맞춘다
                    let st = GetWindowLongW(h, GWL_STYLE) as u32;
                    let want = if ind {
                        st | PBS_MARQUEE
                    } else {
                        st & !PBS_MARQUEE
                    };
                    if want != st {
                        SetWindowLongW(h, GWL_STYLE, want as i32);
                    }
                    // 값은 결정 단계에서 바뀔 때만 넣는다. 예전에는 움직임 끔이면 끝을 모르는 단계에도 틱마다 넣어
                    // 표준 막대 그리기(초록 채움·흰 트랙)가 다크 창에 번쩍였다(v16 리뷰 progress/msi+wv2-install/
                    // anim-off-native-paint, 결정 16·29)
                    if !ind && SendMessageW(h, PBM_GETPOS, 0, 0) as u32 != pct {
                        SendMessageW(h, PBM_SETPOS, pct as usize, 0);
                    }
                    InvalidateRect(h, null(), 0);
                }
            }
            // 끝을 모르는 단계에서는 퍼센트 칸이 없고 작업 표시줄도 값 없는 막대다(값을 쓰면 normal로 돌아간다)
            if !ind && pct != self.prog.last_pct {
                self.prog.last_pct = pct;
                let key = if self.kind == Kind::Passive {
                    "p.pct"
                } else {
                    "prog.pct"
                };
                self.set_text(key, &format!("{pct}%"));
                self.taskbar_value(pct as u64);
                // 낭독 이름은 늘 보이는 값과 같은 수를 한글 단위로 푼 문장이다(content §7, r2: 알림 뒤 이름이
                // 25%에 머물러 보이는 값과 달랐다). 알림(LiveRegionChanged)은 25·50·75%를 처음 넘을 때만
                let crossed = [25u32, 50, 75]
                    .into_iter()
                    .filter(|&m| pct >= m && self.prog.announced < m)
                    .max();
                if let Some(m) = crossed {
                    self.prog.announced = m;
                }
                // 무엇을 했는지를 동사로 말한다(앱 a11y.progress "{percent}퍼센트 받았어요."와 같은 꼴)
                let pkey = match (self.kind, self.val("mode").as_str()) {
                    (Kind::Uninstall, _) => "cuiA11yProgressUninstall",
                    (_, "update") => "cuiA11yProgressUpdate",
                    _ => "cuiA11yProgress",
                };
                let a = fmt::fill(&self.str(pkey), &[("percent", &pct.to_string())]);
                if let Some(h) = self.hwnd_of(key)
                    && !self.acc.is_null()
                {
                    unsafe {
                        let set_str: unsafe extern "system" fn(
                            *mut c_void,
                            HWND,
                            u32,
                            u32,
                            GUID,
                            *const u16,
                        ) -> i32 = vfn(self.acc, 7);
                        let w = wide(&a);
                        set_str(
                            self.acc,
                            h,
                            OBJID_CLIENT as u32,
                            CHILDID_SELF,
                            PROPID_ACC_NAME,
                            w.as_ptr(),
                        );
                        if crossed.is_some() {
                            let set_prop: unsafe extern "system" fn(
                                *mut c_void,
                                HWND,
                                u32,
                                u32,
                                GUID,
                                VARIANT,
                            )
                                -> i32 = vfn(self.acc, 6);
                            let mut v: VARIANT = core::mem::zeroed();
                            v.Anonymous.Anonymous.vt = VT_I4;
                            v.Anonymous.Anonymous.Anonymous.lVal = 1;
                            set_prop(
                                self.acc,
                                h,
                                OBJID_CLIENT as u32,
                                CHILDID_SELF,
                                LiveSetting_Property_GUID,
                                v,
                            );
                            NotifyWinEvent(
                                EVENT_OBJECT_LIVEREGIONCHANGED,
                                h,
                                OBJID_CLIENT,
                                CHILDID_SELF as i32,
                            );
                        }
                    }
                }
            }
            if let Some(t0) = self.prog.ind_since {
                let secs = now.duration_since(t0).as_secs();
                if secs >= 10 {
                    // 움직임 켬: 분(1부터), 움직임 끔: 10초 단위(10초마다 줄이 바뀐다, 결정 29)
                    let v = if self.anim {
                        secs / 60 + 1
                    } else {
                        secs / 10 * 10
                    };
                    if v != self.prog.ind_shown {
                        self.prog.ind_shown = v;
                        let stage = self.prog.stage.clone();
                        let st = self.stage_status(&stage, 0, None);
                        self.prog.status = st.clone();
                        self.set_status(&st, false);
                    }
                }
                busy = true;
            }
        }
        // M3·M4·M6
        let mut redraw = Vec::new();
        for c in &mut self.ctls {
            let mut active = false;
            if let Some(t0) = c.face_t0 {
                if now.duration_since(t0).as_secs_f32() < 0.12 {
                    active = true;
                } else {
                    c.face_t0 = None;
                    c.face_from = c.face_to;
                    active = true;
                }
            }
            if let Some(t0) = c.knob_t0 {
                if now.duration_since(t0).as_secs_f32() < 0.12 {
                    active = true;
                } else {
                    c.knob_t0 = None;
                    c.knob_from = c.knob_to;
                    active = true;
                }
            }
            if let Some(t0) = c.chev_t0 {
                if now.duration_since(t0).as_secs_f32() < 0.12 {
                    active = true;
                } else {
                    c.chev_t0 = None;
                    c.chev_from = c.chev_to;
                    active = true;
                }
            }
            if active {
                redraw.push(c.hwnd);
                busy = true;
            }
        }
        for h in redraw {
            unsafe { InvalidateRect(h, null(), 0) };
        }
        // M2 알림(α)과 상자 이동: 같은 200ms·같은 곡선
        if let Some(t0) = self.notice_t0.or(self.tween_t0) {
            let t = (now.duration_since(t0).as_secs_f32() / 0.2).min(1.0);
            if t >= 1.0 {
                self.notice_t0 = None;
                self.end_tween();
            } else {
                self.apply_tween(theme::ease(t));
            }
            // 면과 자식을 WS_EX_COMPOSITED로 한 번에 그린다(WM_APP_REBUILT). 여기서 동기로 그리면 Ui를 빌린 채라
            // 사용자 그리기가 기본 모양으로 떨어지므로 빌림이 풀린 뒤 그린다
            unsafe { PostMessageW(self.surface, WM_APP_REBUILT, 0, 0) };
            busy = true;
        }
        if !busy {
            unsafe { KillTimer(self.surface, TIMER_ANIM) };
        }
    }

    fn on_recheck(&mut self) {
        let changed = match self.screen {
            Screen::First => self.recheck(),
            Screen::UnConfirm => {
                let app = sys::app_state(&self.exes());
                let changed = (app != AppState::None) != (self.app != AppState::None);
                self.app = app;
                changed
            }
            _ => return,
        };
        // 시험 때만(CUI_LOG): 재검사 틱 시각. 하네스 결정 31 흐름이 이 틱 바로 뒤에 앱을 띄워
        // 다음 틱(2초 뒤) 전에 누르도록 맞춘다(v11 리뷰 decision-31-timer-race)
        dbg(&format!(
            "recheck t={} running={} changed={changed}",
            log_ms(),
            self.app != AppState::None
        ));
        if changed {
            let before = self.shown_notice.clone().unwrap_or_default();
            let old = self.els.clone();
            self.rebuild();
            let n = self.notice_id();
            if n != before {
                self.start_notice_motion(&old, &before, &n);
                self.shown_notice = Some(n);
                self.announce_key("notice.text");
            }
        }
    }

    fn on_settings(&mut self) {
        self.pal = theme::current();
        let anim = theme::animations_on();
        if anim != self.anim {
            // 경과 줄 단위(분 ↔ 10초)가 바뀐다: 다음 틱에 다시 쓴다
            self.prog.ind_shown = 0;
            self.kick_timer();
        }
        self.anim = anim;
        CUES.store(theme::keyboard_cues(), Ordering::SeqCst);
        sync_uistate();
        self.apply_dwm();
        // 텍스트 크기가 바뀌었으면 창 크기도 다시 맞춘다
        let ts = self.calc_tscale();
        let resized = (ts - self.tscale).abs() > 0.001;
        self.tscale = ts;
        self.make_fonts();
        if resized {
            for (_, h) in self.icons.drain() {
                unsafe { DestroyIcon(h) };
            }
            self.fit_window(false);
        }
        self.rebuild();
        unsafe {
            RedrawWindow(
                self.main,
                null(),
                null_mut(),
                RDW_INVALIDATE | RDW_FRAME | RDW_ALLCHILDREN,
            )
        };
    }

    fn on_dpi(&mut self, dpi: u32, suggested: &RECT) {
        self.dpi = dpi.max(96);
        self.tscale = self.calc_tscale();
        self.make_fonts();
        for (_, h) in self.icons.drain() {
            unsafe { DestroyIcon(h) };
        }
        unsafe {
            let s = self.s_();
            let (cw, ch) = self.client();
            let mut rc = RECT {
                left: 0,
                top: 0,
                right: px(cw, s),
                bottom: px(ch, s),
            };
            let style = GetWindowLongW(self.main, GWL_STYLE) as u32;
            let ex = GetWindowLongW(self.main, GWL_EXSTYLE) as u32;
            AdjustWindowRectExForDpi(&mut rc, style, 0, ex, self.dpi);
            SetWindowPos(
                self.main,
                null_mut(),
                suggested.left,
                suggested.top,
                rc.right - rc.left,
                rc.bottom - rc.top,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
            let mut cr = gfx::null_rect();
            GetClientRect(self.main, &mut cr);
            SetWindowPos(
                self.surface,
                HWND_TOP,
                0,
                0,
                cr.right,
                cr.bottom,
                SWP_NOACTIVATE,
            );
        }
        self.rebuild();
    }

    fn outer_size_for(&self, dpi: u32) -> SIZE {
        let s = sc(dpi) * self.tscale;
        let (cw, ch) = self.client();
        let mut rc = RECT {
            left: 0,
            top: 0,
            right: px(cw, s),
            bottom: px(ch, s),
        };
        unsafe {
            let style = GetWindowLongW(self.main, GWL_STYLE) as u32;
            let ex = GetWindowLongW(self.main, GWL_EXSTYLE) as u32;
            AdjustWindowRectExForDpi(&mut rc, style, 0, ex, dpi);
        }
        SIZE {
            cx: rc.right - rc.left,
            cy: rc.bottom - rc.top,
        }
    }

    pub fn close_fade(&mut self) {
        unsafe {
            KillTimer(self.surface, TIMER_ANIM);
            KillTimer(self.surface, TIMER_RECHECK);
            if self.kind != Kind::Passive {
                // 첫 등장 뒤 겹창을 뗐으므로 숨기기 전에 다시 붙인다
                let ex = GetWindowLongW(self.main, GWL_EXSTYLE) as u32;
                SetWindowLongW(self.main, GWL_EXSTYLE, (ex | WS_EX_LAYERED) as i32);
                SetLayeredWindowAttributes(self.main, 0, 0, LWA_ALPHA);
                DwmFlush();
            }
            self.taskbar_state(TBPF_NOPROGRESS);
        }
    }
}

fn class_of(k: &K) -> &'static str {
    match k {
        K::Text { .. } => "STATIC",
        K::Button { .. } | K::Expander { .. } => "BUTTON",
        K::Check { .. } => "CHECK",
        K::Progress => "PROGRESS",
        _ => "",
    }
}

fn get_text(h: HWND) -> String {
    unsafe {
        let n = GetWindowTextLengthW(h);
        let mut buf = vec![0u16; (n + 1) as usize];
        let got = GetWindowTextW(h, buf.as_mut_ptr(), n + 1);
        String::from_utf16_lossy(&buf[..got as usize])
    }
}

static PENDING_PICK: Mutex<Option<(String, String, String, isize)>> = Mutex::new(None);

// ---------------------------------------------------------------- 실패 표(spec §6)

/// 포커스 링 (간격, 굵기) 물리 픽셀. 굵기는 2 DIP 이상(결정 27 목표 AAA 2.4.13: ceil(2×배율)), 링 바깥 끝(간격 + 굵기)은
/// 단추 자식 창 여백 4 DIP(`child_rect` inflate) 안에 들어가야 잘리지 않는다. 예전 round(2s)·round(2s)는 125%(6 > 5px)·
/// 175%(8 > 7px)에서 바깥 1px이 잘려 링이 1.6·1.71 DIP로 보였다(v7 리뷰 focus/ring/width-at-125-175)
/// 확인란 포커스 링에서 라벨 글자 끝과 링 안쪽 사이 간격: 링 간격 g와 4 DIP 중 큰 쪽(GDI 글자 폭이 끝 획 넘침을 담지 않는다)
pub fn check_ring_pad(s: f32, g: f32) -> f32 {
    (4.0 * s).round().max(g)
}

pub fn focus_ring(s: f32) -> (f32, f32) {
    let rw = (2.0 * s).ceil();
    let g = ((4.0 * s).floor() - rw).max(1.0);
    (g, rw)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Buttons {
    Close,
    Retry,
    Open,
    /// 사용자가 멈춘 결과(실패 아님): [닫기]가 주 단추, [다시 시도]는 보조(옛 MSI 제거 거절 화면과 같은 배치)
    CloseRetry,
}

#[derive(Debug, PartialEq)]
pub struct Failure {
    pub code: String,
    pub title: &'static str,
    pub cause: &'static str,
    pub todo: &'static str,
    pub state: Option<&'static str>,
    pub buttons: Buttons,
    pub exit: i32,
    /// 사용자가 멈춘 결과(실패 아님). 회색 Info 알림·'…하지 않았어요' 제목, [자세히]·[문제 보고용 정보 복사] 없음.
    /// 옛 MSI 제거 거절(`build_declined`)과 같은 규칙이다(copy.md `cuiNotInstalled`: 사용자가 멈춘 결과에는 '못했어요'를 쓰지 않는다)
    pub stopped: bool,
    /// 이 창을 닫으면 지금 버전을 다시 연다(passive /R, installer-ui.nsh `CUI.ResultLeave`가 `cui::Get reopen`으로 읽는다).
    /// 원인과 상관없이 한 규칙이고, 화면의 지금 상태 줄(`cuiStateReopen`)이 미리 알린다(v7 리뷰 passive/failed/close-button)
    pub reopen: bool,
}

pub struct FailInput {
    pub code: String,
    pub kind: Kind,
    pub fixed: bool,
    pub update: bool,
    /// "none"(아무것도 바꾸기 전) | "ok"(되돌림 성공) | "partial"(되돌리지 못함)
    pub rollback: String,
    pub win11: bool,
    /// 이번 실행에서 WebView2를 설치했다(앱 파일을 쓰기 전에 실패해도 "아무것도 설치하지 않았어요"가 거짓이 된다)
    pub wv2_done: bool,
    /// /R(업데이트가 끝나면 앱을 다시 연다, 결정 21 계약)
    pub restart: bool,
}

/// [다시 시도]와 맞는 할 일 문장(모두 '다시 시도해 주세요'로 끝난다)
const RETRY_TODOS: [&str; 5] = [
    "cuiDoCloseApp",
    "cuiDoCloseOther",
    "cuiDoCheckInternet",
    "cuiDoMsiBusy",
    "cuiDoReport",
];

pub fn failure_for(i: &FailInput) -> Failure {
    let base = i.code.trim_end_matches("-partial").to_string();
    let partial = i.rollback == "partial" || i.code.ends_with("-partial");
    let code = if partial && !i.code.ends_with("-partial") && i.kind != Kind::Uninstall {
        format!("{base}-partial")
    } else {
        i.code.clone()
    };
    let title = match i.kind {
        Kind::Uninstall => "cuiUnFailed",
        _ if i.update => "cuiFailUpdate",
        _ => "cuiFailInstall",
    };
    let first = !i.fixed;
    // 앱 파일을 쓰기 전 상태: WebView2를 이번에 설치했으면 그것만 했다고 말한다
    let nothing = if i.wv2_done {
        "cuiStateWv2Only"
    } else {
        "cuiStateNothing"
    };
    // WebView2 설치가 끝나지 않은 채 멈춘 단계: WebView2 일부가 남았을 수 있어 앱만 말한다
    let wv2_state = if first {
        Some("cuiStateAppNothing")
    } else {
        Some("common.keepUsing")
    };
    // 되돌림 결과에 따른 "지금 상태"
    let kept = |nothing_first: bool| -> Option<&'static str> {
        if partial {
            None
        } else if first {
            Some(if nothing_first || i.rollback == "none" {
                nothing
            } else {
                "cuiStateRolledBack"
            })
        } else {
            Some("common.keepUsing")
        }
    };
    if i.kind == Kind::Uninstall {
        let (cause, todo, state) = match base.as_str() {
            "app-close-failed" => ("cuiCauseAppClose", "cuiDoCloseApp", Some("cuiStateAppKept")),
            "app-elevated" => (
                "cuiCauseAppElevated",
                "cuiDoCloseApp",
                Some("cuiStateAppKept"),
            ),
            "file-locked" => (
                "cuiCauseLocked",
                "cuiDoCloseOther",
                Some(if partial {
                    "cuiStatePartial"
                } else {
                    "cuiStateAppKept"
                }),
            ),
            _ => (
                "cuiCauseUnknown",
                "cuiDoReport",
                if partial {
                    Some("cuiStatePartial")
                } else {
                    None
                },
            ),
        };
        let exit = match base.as_str() {
            "app-elevated" => 5,
            "file-locked" => 32,
            _ => 1603,
        };
        return Failure {
            code: base,
            title,
            cause,
            todo,
            state,
            buttons: Buttons::Retry,
            exit,
            stopped: false,
            reopen: false,
        };
    }
    let passive = i.kind == Kind::Passive;
    // passive 창이라도 설치된 앱이 있을 때만 [앱 열기]를 줄 수 있고, 업데이트일 때만 '앱에서 다시 업데이트'가 참이다
    // (/P만 준 처음 설치는 설치 창과 같은 할 일·단추, spec 250행. v6 리뷰 passive/first-install/caption-status-title)
    let passive_app = passive && i.fixed;
    let passive_update = passive && i.update;
    let (cause, mut todo, mut state, mut buttons, exit) = match base.as_str() {
        "disk-full" => (
            "cuiCauseDiskFull",
            // 처음 설치도 [닫기]뿐이라 이 화면에서 폴더를 고를 수 없다(결정 3 '원인과 단추가 모순되지 않게').
            // 그래서 '다른 폴더를 골라' 대신 다시 설치하라는 문장을 쓴다(다시 열면 첫 화면에서 폴더를 고를 수 있다)
            // 업데이트 실패(설치 창)는 제목이 '업데이트하지 못했어요'라 '다시 업데이트'로 맞춘다(v7 리뷰 first/update-nospace)
            if passive_update {
                "cuiDoDiskFullPassive"
            } else if i.update {
                "cuiDoDiskFullUpdate"
            } else {
                "cuiDoDiskFullFixed"
            },
            kept(false),
            if passive_app {
                Buttons::Open
            } else {
                Buttons::Close
            },
            112,
        ),
        "no-write-permission" => (
            "cuiCauseNoWrite",
            // disk-full과 같은 까닭: [닫기]뿐이라 이 화면에서 폴더를 고를 수 없다(결정 3). 다시 설치하면서 고르라고 쓴다.
            // 폴더가 고정된 다시 설치·업데이트는 첫 화면 알림(cuiNoticeNoWriteFixed '폴더 권한을 확인해 주세요.')과 같은
            // 할 일을 준다(v13 리뷰 first+failed/nowrite-fixed/todo-mismatch: 첫 화면은 권한 확인, 실패는 보고였다)
            // 동사는 disk-full처럼 제목·단추와 맞춘다([닫기]뿐이라 '다시 시도'라고 쓰지 않는다)
            if first {
                "cuiDoNoWriteReinstall"
            } else if passive_update {
                "cuiDoNoWritePassive"
            } else if i.update {
                "cuiDoNoWriteUpdate"
            } else {
                "cuiDoNoWriteFixed"
            },
            kept(false),
            if passive_app {
                Buttons::Open
            } else {
                Buttons::Close
            },
            5,
        ),
        // 원인(다른 프로그램이 앱 파일을 씀)을 알므로 제거와 같은 할 일을 준다(r2: 설치만 '잠시 뒤'였다)
        "file-locked" => (
            "cuiCauseLocked",
            "cuiDoCloseOther",
            kept(false),
            Buttons::Retry,
            32,
        ),
        "app-close-failed" => (
            "cuiCauseAppClose",
            "cuiDoCloseApp",
            kept(true),
            Buttons::Retry,
            1603,
        ),
        "app-elevated" => (
            "cuiCauseAppElevated",
            "cuiDoCloseApp",
            kept(true),
            Buttons::Retry,
            5,
        ),
        "webview2-download-failed" => (
            "cuiCauseWv2Get",
            "cuiDoCheckInternet",
            // 앱 파일을 쓰기 전 단계: 처음 설치는 '아직 아무것도', 다시 설치·업데이트는 '지금 버전은 계속'
            kept(true),
            Buttons::Retry,
            1603,
        ),
        "webview2-untrusted" => (
            "cuiCauseWv2Untrusted",
            "cuiDoCheckInternet",
            // 앱 파일을 쓰기 전 단계: 처음 설치는 '아직 아무것도', 다시 설치·업데이트는 '지금 버전은 계속'
            kept(true),
            Buttons::Retry,
            1603,
        ),
        "webview2-install-failed" => (
            "cuiCauseWv2Install",
            "cuiDoReport",
            // 부트스트래퍼가 실패해도 WebView2 일부가 남았을 수 있다: 처음 설치는 '앱은 아직', 다시 설치·업데이트는 '지금 버전은 계속'
            wv2_state,
            Buttons::Retry,
            1603,
        ),
        // [중지](결정 35): 사용자가 멈췄다. 종료 코드는 MSI의 '사용자가 취소함'과 같은 1602. 실패가 아니라 사용자가
        // 멈춘 결과라 옛 MSI 제거 거절과 같은 중립 화면이다(아래 `stopped`). 할 일 대신 왜 WebView2가 있어야 하는지
        // 사실만 말한다(installer.nsi: WebView2 단계가 끝나야 앱 파일 쓰기로 넘어간다)
        "webview2-install-stopped" => (
            "cuiCauseWv2Stopped",
            if i.update || passive {
                "cuiWv2StoppedBodyUpdate"
            } else {
                "cuiWv2StoppedBody"
            },
            wv2_state,
            Buttons::CloseRetry,
            1602,
        ),
        // 시간 상한(30분, installer.nsi): 부트스트래퍼는 도는 동안 런타임을 내려받는다
        "webview2-install-timeout" => (
            "cuiCauseWv2Timeout",
            "cuiDoCheckInternet",
            wv2_state,
            Buttons::Retry,
            1603,
        ),
        "msi-uninstall-failed" => (
            "cuiCauseMsi",
            if i.win11 {
                "cuiDoMsiWin11"
            } else {
                "cuiDoMsiWin10"
            },
            Some(nothing),
            Buttons::Close,
            1603,
        ),
        "msi-busy" => (
            "cuiCauseMsiBusy",
            "cuiDoMsiBusy",
            Some(nothing),
            Buttons::Retry,
            1618,
        ),
        // 옛 MSI 제거를 사용자가 멈췄다(msiexec 1602: UAC 거절이나 진행 창의 [취소]). 설치 창은 따로 그린
        // `build_declined`(제목 + 본문 한 줄)를 쓰고, 업데이트 창(passive)은 실패 창 틀이 필요해 이 줄로 같은 글을 그린다.
        // 할 일 줄은 없다(빈 키, build_failed가 거른다). 대체 경로 CUI.PlainFailure msi-declined와 같은 표
        "msi-declined" => ("cuiMsiDeclinedBody", "", None, Buttons::CloseRetry, 1602),
        _ => (
            "cuiCauseUnknown",
            "cuiDoReport",
            if i.rollback == "ok" {
                kept(false)
            } else {
                None
            },
            Buttons::Retry,
            1603,
        ),
    };
    if passive_app && matches!(base.as_str(), "app-close-failed" | "app-elevated") {
        state = Some("common.keepUsing");
    }
    if partial {
        // 되돌리기가 다 되지 않았다(sys::restore "partial"). 그 사실도 참인 지금 상태다(결정 3, v13 리뷰
        // failed/partial-gui/state-line-missing: 설치 창만 아무 말 없이 [닫기]를 줬다). 다시 설치·업데이트는 옛 파일
        // 일부를 되돌리지 못해 지금 버전이 열리지 않을 수 있고, 처음 설치는 이번에 쓴 파일 일부가 남았다
        state = Some(if first {
            "cuiStatePartialFirst"
        } else {
            "cuiStatePartialFixed"
        });
        if passive {
            // 업데이트 창이 일부만 바꾼 채 멈추면 앱이 온전하지 않을 수 있어 [앱 열기] 대신 [다시 시도]를 준다.
            // 할 일 문장은 단추와 같은 행동(다시 시도)을 시켜야 한다(결정 3. 예전 '설치 파일을 받아 다시 설치'는 단추와 어긋났다)
            buttons = Buttons::Retry;
            if !RETRY_TODOS.contains(&todo) {
                todo = "cuiDoReport";
            }
        }
    }
    let stopped = matches!(base.as_str(), "webview2-install-stopped" | "msi-declined");
    // 업데이트 창(passive /R)은 업데이트 때문에 닫았던 지금 버전을 창을 닫을 때 다시 연다. 원인마다 다르게 하지 않고
    // (예전에는 공간·권한만 [앱 열기]를 따로 두고 [닫기]는 닫기만 했다) 지금 상태 줄로 미리 알린다.
    // 일부만 바뀌었거나(온전하지 않을 수 있음) 앱을 닫지 못한 경우(아직 열려 있음)는 열지 않는다
    let reopen = passive_app
        && i.restart
        && !partial
        && !stopped
        && !matches!(base.as_str(), "app-close-failed" | "app-elevated");
    if reopen {
        state = Some("cuiStateReopen");
        if buttons == Buttons::Open {
            // [닫기]가 앱을 다시 여니 [앱 열기]는 같은 일을 하는 두 번째 단추다
            buttons = Buttons::Close;
        }
    }
    Failure {
        code,
        title: match (stopped, title) {
            (true, "cuiFailUpdate") => "cuiNotUpdated",
            (true, _) => "cuiNotInstalled",
            (false, t) => t,
        },
        cause,
        todo,
        state,
        buttons,
        exit,
        stopped,
        reopen,
    }
}

// ---------------------------------------------------------------- 창 프로시저

unsafe extern "system" fn surface_proc(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    unsafe {
        match msg {
            WM_ERASEBKGND => return 1,
            WM_PAINT => {
                let mut ps: PAINTSTRUCT = core::mem::zeroed();
                let hdc = BeginPaint(h, &mut ps);
                let mut cr = gfx::null_rect();
                GetClientRect(h, &mut cr);
                let done = with(|ui| {
                    ui.with_backbuffer(hdc, cr.right, cr.bottom, 0, 0, |_, _| {});
                });
                if done.is_none() {
                    gfx::solid(hdc, &cr, theme::LIGHT.bg);
                    defer_repaint();
                }
                EndPaint(h, &ps);
                return 0;
            }
            WM_DRAWITEM => {
                let dis = &*(lp as *const DRAWITEMSTRUCT);
                if with(|ui| ui.draw_static(dis)).is_some() {
                    return 1;
                }
                defer_repaint();
            }
            WM_NOTIFY => {
                let hdr = &*(lp as *const NMHDR);
                if hdr.code == NM_CUSTOMDRAW {
                    let cd = &*(lp as *const NMCUSTOMDRAW);
                    if let Some(r) = with(|ui| ui.custom_draw(cd)) {
                        return r;
                    }
                    defer_repaint();
                }
            }
            WM_COMMAND => {
                let id = lo(wp);
                let code = hi(wp) as u32;
                if code == BN_CLICKED && id >= ID_BASE {
                    dbg(&format!("click id={id} t={}ms", log_ms()));
                    if with(|ui| ui.on_click(id)).is_some() {
                        CLICK_REQUEUE.store(0, Ordering::SeqCst);
                    } else if UI.1.load(Ordering::SeqCst)
                        && CLICK_REQUEUE.fetch_add(1, Ordering::SeqCst) < CLICK_REQUEUE_MAX
                    {
                        // Ui가 빌려진 동안(다른 처리기 안에서 메시지가 펌프됨) 온 클릭을 버리지 않고 큐 뒤로 다시 넣는다.
                        // 누른 [제거]·[설치]가 말없이 사라지면 안 된다(v4 리뷰 un-confirm/remove). 횟수 상한은 모달 루프 안 헛돎 방지
                        dbg(&format!("click id={id} requeue(ui busy)"));
                        PostMessageW(h, WM_COMMAND, wp, lp);
                    } else {
                        dbg(&format!("click id={id} dropped"));
                        CLICK_REQUEUE.store(0, Ordering::SeqCst);
                    }
                    return 0;
                }
            }
            WM_CTLCOLORSTATIC | WM_CTLCOLORBTN => {
                // 고대비 표준 그리기용 바탕·글자색
                let hdc = wp as HDC;
                let pal = with(|ui| ui.pal).unwrap_or(theme::LIGHT);
                SetTextColor(hdc, theme::to_colorref(pal.fg));
                SetBkColor(hdc, theme::to_colorref(pal.surface));
                return GetSysColorBrush(COLOR_WINDOW) as isize;
            }
            WM_TIMER => {
                match wp {
                    TIMER_ANIM => {
                        with(|ui| ui.tick());
                    }
                    TIMER_RECHECK => {
                        with(|ui| ui.on_recheck());
                    }
                    TIMER_COPIED => {
                        KillTimer(h, TIMER_COPIED);
                        with(|ui| {
                            ui.copied = false;
                            ui.rebuild();
                        });
                    }
                    _ => {}
                }
                return 0;
            }
            WM_APP_HIDE_NSIS => {
                with(|ui| ui.hide_nsis());
                return 0;
            }
            WM_APP_SYNC => {
                with(|ui| {
                    ui.hide_nsis();
                    // NSIS가 페이지를 바꾸며 시스템 메뉴의 닫기를 다시 정할 수 있어 화면이 뜬 뒤 한 번 더 맞춘다
                    ui.set_close_enabled(!(ui.screen == Screen::Progress && !ui.prog.cancel));
                    if let Some(k) = ui.initial_focus() {
                        ui.focus(k);
                    } else {
                        ui.set_focus(ui.surface);
                    }
                    // 화면 알림은 NSIS가 안쪽 페이지를 보였다 숨기고(EVENT_OBJECT_SHOW/HIDE) 첫 포커스가 옮겨진
                    // (EVENT_OBJECT_FOCUS) 다음에 보낸다(`entry_announce`). M2 이동 중이면 announce_key가 이동 끝으로 미룬다
                    if let Some(k) = ui.entry_pending.take() {
                        ui.announce_key(k);
                    }
                });
                return 0;
            }
            WM_APP_REBUILT => {
                // 그리는 동안만 WS_EX_COMPOSITED(면과 자식을 한 뒤 버퍼에 그려 한 번에 옮긴다): 동기로 그려도
                // 화면 합성이 그리는 도중을 집어 옛 행과 새 행이 섞인 프레임이 보였다(fc16 dump3 f02000)
                let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
                SetWindowLongW(h, GWL_EXSTYLE, (ex | WS_EX_COMPOSITED) as i32);
                SendMessageW(h, WM_SETREDRAW, 1, 0);
                RedrawWindow(
                    h,
                    null(),
                    null_mut(),
                    RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_FRAME | RDW_UPDATENOW,
                );
                SetWindowLongW(h, GWL_EXSTYLE, ex as i32);
                return 0;
            }
            WM_APP_REVEAL => {
                // M1: 투명한 채로 모두 그린 뒤(빌림 없이 동기 그리기) 페이드. rebuild가 끈 그리기를 먼저 켠다
                SendMessageW(h, WM_SETREDRAW, 1, 0);
                let main = with(|ui| if ui.revealed { None } else { Some(ui.main) }).flatten();
                if let Some(main) = main {
                    RedrawWindow(
                        main,
                        null(),
                        null_mut(),
                        RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN | RDW_FRAME,
                    );
                    DwmFlush();
                    with(|ui| {
                        ui.revealed = true;
                        if ui.anim {
                            ui.fade_t0 = Some(Instant::now());
                            ui.kick_timer();
                        } else {
                            ui.end_layered();
                        }
                    });
                }
                return 0;
            }
            WM_APP_REPAINT => {
                REPAINT_PENDING.store(false, Ordering::SeqCst);
                RedrawWindow(h, null(), null_mut(), RDW_INVALIDATE | RDW_ALLCHILDREN);
                return 0;
            }
            WM_APP_PROGRESS => {
                with(|ui| ui.pull_progress());
                return 0;
            }
            m if m == WM_APP + 0x40 => {
                let pending = PENDING_PICK.lock().unwrap().take();
                if let Some((title, start, product, main)) = pending
                    && let Some(dir) = sys::pick_folder(main as HWND, &title, &start)
                {
                    let last = dir
                        .trim_end_matches('\\')
                        .rsplit('\\')
                        .next()
                        .unwrap_or("")
                        .to_string();
                    let full = if last.eq_ignore_ascii_case(&product) {
                        dir.trim_end_matches('\\').to_string()
                    } else {
                        format!("{}\\{}", dir.trim_end_matches('\\'), product)
                    };
                    with(|ui| {
                        ui.instdir = full;
                        ui.after_folder();
                    });
                }
                return 0;
            }
            _ => {}
        }
        DefWindowProcW(h, msg, wp, lp)
    }
}

unsafe extern "system" fn button_proc(
    h: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _id: usize,
    _ref: usize,
) -> LRESULT {
    unsafe {
        match msg {
            WM_MOUSEMOVE => {
                let changed = with(|ui| {
                    let c = ui.ctls.iter_mut().find(|c| c.hwnd == h)?;
                    if !c.hot {
                        c.hot = true;
                        Some(())
                    } else {
                        None
                    }
                })
                .flatten()
                .is_some();
                if changed {
                    let mut track = TRACKMOUSEEVENT {
                        cbSize: core::mem::size_of::<TRACKMOUSEEVENT>() as u32,
                        dwFlags: TME_LEAVE,
                        hwndTrack: h,
                        dwHoverTime: 0,
                    };
                    TrackMouseEvent(&mut track);
                    InvalidateRect(h, null(), 0);
                    with(|ui| ui.kick_timer());
                }
            }
            WM_MOUSELEAVE => {
                with(|ui| {
                    if let Some(c) = ui.ctls.iter_mut().find(|c| c.hwnd == h) {
                        c.hot = false;
                    }
                    ui.kick_timer();
                });
                InvalidateRect(h, null(), 0);
            }
            WM_SETFOCUS | WM_KILLFOCUS => {
                InvalidateRect(h, null(), 0);
                let r = DefSubclassProc(h, msg, wp, lp);
                // 덮어쓴 접근성 상태([자세히]·막힌 단추·주 단추)에 포커스 여부를 다시 넣는다
                with(|ui| {
                    if let Some((_, e)) = ui.el_of(h) {
                        let e = e.clone();
                        ui.apply_state(h, &e);
                    }
                });
                return r;
            }
            WM_ERASEBKGND => return 1,
            _ => {}
        }
        DefSubclassProc(h, msg, wp, lp)
    }
}

unsafe extern "system" fn progress_proc(
    h: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _id: usize,
    _ref: usize,
) -> LRESULT {
    unsafe {
        // 막대는 늘 직접 그린다. 고대비는 시스템 색(창 글자 테두리·창 바탕 트랙·강조 채움)으로 그린다.
        // 표준 그리기는 마키를 이 PC에서 그리지 않았고(progress-r2b), 결정 막대는 PBM_SETPOS를 천천히 따라가
        // 퍼센트 칸과 어긋났다(v3-6a393bb0 hc-27: 글자 83%·채움 6%)
        // 어느 길로도 표준 그리기로 넘기지 않는다. 예전에는 Ui를 빌린 채(틱 안의 PBM_SETPOS 등) 들어온 WM_PAINT를
        // DefSubclassProc로 넘겨, 움직임 끔에서 표준 막대(초록 채움·흰 트랙)가 다음 갱신까지 남았다(v16 리뷰
        // progress/indeterminate-anim-off/native-paint-leak, 결정 16·29)
        match msg {
            WM_PAINT => {
                if with(|ui| ui.paint_progress(h)).is_some() {
                    PROG_REQUEUE.store(0, Ordering::SeqCst);
                } else {
                    // 빌린 채: 영역만 비우고(앞서 직접 그린 픽셀이 남는다) 빌림이 풀린 뒤 다시 그린다
                    let mut ps: PAINTSTRUCT = core::mem::zeroed();
                    BeginPaint(h, &mut ps);
                    EndPaint(h, &ps);
                    if PROG_REQUEUE.fetch_add(1, Ordering::SeqCst) < CLICK_REQUEUE_MAX {
                        PostMessageW(h, WM_APP_PROG_REPAINT, 0, 0);
                    }
                }
                return 0;
            }
            WM_APP_PROG_REPAINT => {
                InvalidateRect(h, null(), 0);
                return 0;
            }
            // WM_PRINT(DefWindowProc)도 이리 온다. 빌린 채면 아무것도 그리지 않는다
            WM_PRINTCLIENT => {
                let _ = with(|ui| ui.paint_progress_dc(h, wp as HDC));
                return 0;
            }
            WM_ERASEBKGND => return 1,
            // 표준 막대의 자체 타이머(채움 전환·마키·반짝임)는 표준 그리기를 부른다. 막대 움직임은 면 창 틱이 맡으므로
            // 타이머를 끄고 삼킨다(이 막대에 우리가 거는 타이머는 없다)
            WM_TIMER => {
                KillTimer(h, wp);
                return 0;
            }
            PBM_SETPOS | PBM_DELTAPOS | PBM_STEPIT | PBM_SETSTATE | PBM_SETMARQUEE => {
                // 값·상태는 표준 막대에 맡기되(UIA가 읽는다) 그림은 늘 다시 직접 그린다
                let r = DefSubclassProc(h, msg, wp, lp);
                InvalidateRect(h, null(), 0);
                return r;
            }
            _ => {}
        }
        DefSubclassProc(h, msg, wp, lp)
    }
}

/// NSIS 표준 단추(1·2·3)가 다시 보이지 않게 한다. NSIS가 ShowWindow·SetWindowPos로 보이게 하려 하면
/// 보이기 표시(SWP_SHOWWINDOW)를 지운다. 그래도 보이게 되면(WM_SHOWWINDOW TRUE) 면 창에 숨기기를 다시 부탁한다.
/// 면 창이 없는 대체 경로에서는 걸리지 않는다(hide_nsis에서만 건다)
unsafe extern "system" fn nsis_btn_guard(
    h: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _id: usize,
    _ref: usize,
) -> LRESULT {
    unsafe {
        if NSIS_GUARD.load(Ordering::SeqCst) {
            match msg {
                WM_WINDOWPOSCHANGING if lp != 0 => {
                    let wpos = &mut *(lp as *mut WINDOWPOS);
                    wpos.flags &= !SWP_SHOWWINDOW;
                }
                WM_SHOWWINDOW if wp != 0 => {
                    let s = SURFACE.load(Ordering::SeqCst) as HWND;
                    if !s.is_null() {
                        PostMessageW(s, WM_APP_HIDE_NSIS, 0, 0);
                    }
                }
                _ => {}
            }
        }
        if msg == WM_NCDESTROY {
            RemoveWindowSubclass(h, Some(nsis_btn_guard), SUBCLASS_NSIS_BTN);
        }
        DefSubclassProc(h, msg, wp, lp)
    }
}

unsafe extern "system" fn main_proc(
    h: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _id: usize,
    _ref: usize,
) -> LRESULT {
    unsafe {
        if msg == WM_SETTEXT && lp != 0 {
            let cap = CAPTION.lock().unwrap().clone();
            if cap.len() > 1 {
                let p = lp as *const u16;
                let mut n = 0;
                while *p.add(n) != 0 {
                    n += 1;
                }
                if std::slice::from_raw_parts(p, n) != &cap[..cap.len() - 1] {
                    return DefSubclassProc(h, msg, wp, cap.as_ptr() as LPARAM);
                }
            }
        }
        let active = with(|ui| ui.screen != Screen::None).unwrap_or(false);
        match msg {
            WM_COMMAND if active => {
                let id = lo(wp);
                if PASS.load(Ordering::SeqCst) && id == 1 {
                    PASS.store(false, Ordering::SeqCst);
                    return DefSubclassProc(h, msg, wp, lp);
                }
                if id >= ID_BASE {
                    // Enter로 포커스된 단추를 누른 경우(IsDialogMessage는 주 창으로 보낸다)
                    with(|ui| ui.on_click(id));
                    return 0;
                }
                if id == 1 && hi(wp) == 0 {
                    with(|ui| ui.on_enter());
                    return 0;
                }
                if id == 2 {
                    with(|ui| ui.on_escape());
                    return 0;
                }
            }
            WM_SYSCOMMAND if active && (wp & 0xFFF0) == SC_CLOSE as usize => {
                with(|ui| ui.on_escape());
                return 0;
            }
            WM_CLOSE if active => {
                with(|ui| ui.on_escape());
                return 0;
            }
            WM_SETTINGCHANGE | WM_SYSCOLORCHANGE | WM_THEMECHANGED => {
                let r = DefSubclassProc(h, msg, wp, lp);
                with(|ui| ui.on_settings());
                return r;
            }
            WM_DPICHANGED => {
                let rc = &*(lp as *const RECT);
                with(|ui| ui.on_dpi(lo(wp) as u32, rc));
                return 0;
            }
            WM_GETDPISCALEDSIZE => {
                if let Some(sz) = with(|ui| ui.outer_size_for(wp as u32)) {
                    *(lp as *mut SIZE) = sz;
                    return 1;
                }
            }
            WM_WINDOWPOSCHANGING => {
                let passive = with(|ui| ui.kind == Kind::Passive && ui.screen != Screen::Failed)
                    .unwrap_or(false);
                if passive {
                    let wpos = &mut *(lp as *mut WINDOWPOS);
                    wpos.flags |= SWP_NOACTIVATE;
                }
            }
            WM_MOUSEACTIVATE => {
                let passive = with(|ui| ui.kind == Kind::Passive && ui.screen != Screen::Failed)
                    .unwrap_or(false);
                if passive {
                    return MA_NOACTIVATE as isize;
                }
            }
            _ => {}
        }
        DefSubclassProc(h, msg, wp, lp)
    }
}

/// 표준 그리기 단추(고대비의 CDRF_DODEFAULT)는 시스템이 창의 UI 상태(UISF_HIDEFOCUS)를 보고 점선 포커스 사각형을
/// 그린다. 직접 그리는 컨트롤의 기준(KB·CUES, 결정 15·D36: 키보드로 왔을 때만)과 같게 주 창 나무의 UI 상태를 맞춘다.
/// 맞추지 않으면 키 입력 없이도 고대비 [설치] 등에 점선이 그려졌다(v5-ce15869f hc-01)
fn sync_uistate() {
    let main = MAIN.load(Ordering::SeqCst) as HWND;
    if main.is_null() {
        return;
    }
    let show = KB.load(Ordering::SeqCst) || CUES.load(Ordering::SeqCst);
    let action = if show { UIS_CLEAR } else { UIS_SET };
    // WM_UPDATEUISTATE는 받은 창과 그 모든 자식에 상태를 적용한다(주 창은 최상위라 WM_CHANGEUISTATE와 같다)
    unsafe {
        SendMessageW(
            main,
            WM_UPDATEUISTATE,
            (action | (UISF_HIDEFOCUS << 16)) as usize,
            0,
        )
    };
}

/// 입력 방식 기억: 키보드면 포커스 링, 마우스를 누르면 숨긴다(spec §9.2)
unsafe extern "system" fn msg_hook(code: i32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    unsafe {
        if code >= 0 && wp == PM_REMOVE as usize {
            let m = &*(lp as *const MSG);
            let before = KB.load(Ordering::SeqCst);
            match m.message {
                WM_KEYDOWN | WM_SYSKEYDOWN => {
                    let vk = m.wParam as u16;
                    if matches!(
                        vk,
                        VK_TAB
                            | VK_LEFT
                            | VK_RIGHT
                            | VK_UP
                            | VK_DOWN
                            | VK_SPACE
                            | VK_RETURN
                            | VK_MENU
                    ) {
                        KB.store(true, Ordering::SeqCst);
                    }
                }
                WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN => {
                    KB.store(false, Ordering::SeqCst)
                }
                _ => {}
            }
            if before != KB.load(Ordering::SeqCst) {
                sync_uistate();
                let f = GetFocus();
                if !f.is_null() {
                    InvalidateRect(f, null(), 0);
                }
            }
        }
        CallNextHookEx(HOOK.load(Ordering::SeqCst) as HHOOK, code, wp, lp)
    }
}

/// 설치 스레드 → GUI 스레드: 진행을 다시 읽게 한다
pub fn post_progress() {
    let s = SURFACE.load(Ordering::SeqCst) as HWND;
    if !s.is_null() {
        unsafe { PostMessageW(s, WM_APP_PROGRESS, 0, 0) };
    }
}

pub fn unhook() {
    let hk = HOOK.swap(0, Ordering::SeqCst);
    if hk != 0 {
        unsafe { UnhookWindowsHookEx(hk as HHOOK) };
    }
}

/// 단추 줄 상태 글 자리와 따로 된 줄로 내렸는지. 오른쪽 단추 무리 왼쪽 끝 `first_x`에서 12 DIP 앞까지(x 20부터)에
/// 글 폭 `tw`가 들어가면 단추 줄에, 아니면 단추 줄 위 따로 된 줄에 상자 폭(480) 그대로 둔다(줄임표로 자르지 않는다)
fn footer_status_rect(tw: f32, first_x: f32, grow: f32) -> (R, bool) {
    let w = first_x - 12.0 - 20.0;
    if tw <= w + 0.01 {
        (r(20.0, FY + grow + 6.0, w, 16.0), false)
    } else {
        (
            r(20.0, FY + grow - FOOTER_WRAP_GROW + 4.0, 480.0, 16.0),
            true,
        )
    }
}

/// 설치 폴더 행 왼쪽 글의 폭(라벨, 경로·공간). 오른쪽 요소(단추·'여기에 설치' 글)의 왼쪽 끝 `right_left`에서
/// 8 DIP 앞까지만 쓴다. 라벨은 300, 경로·공간은 단추가 하나뿐이거나 없으면 360, 둘이면 270이 상한이다
fn folder_text_w(one_or_none: bool, text_x: f32, right_left: f32) -> (f32, f32) {
    let left_w = (right_left - 8.0 - text_x).max(0.0);
    (
        left_w.min(300.0),
        left_w.min(if one_or_none { 360.0 } else { 270.0 }),
    )
}

/// 화면에 들어설 때 낭독할 알림 글 컨트롤(LiveRegion). 없으면 None
///
/// 보내는 때: `show`에서 바로 보내지 않고 WM_APP_SYNC가 첫 포커스를 둔 뒤 보낸다. `show`는 NSIS 페이지
/// 만들기 콜백 안에서 불려, 바로 보내면 그 뒤에 NSIS가 안쪽 페이지 대화상자를 보였다 숨기고(SHOW/HIDE) 첫 포커스가
/// [다시 시도] 등으로 옮겨져(FOCUS) 알림보다 늦은 이벤트가 2ms 안에 잇따랐다. Narrator는 거의 같은 때 온
/// FocusChanged와 LiveRegionChanged 중 뒤의 것이 앞의 낭독을 시작도 하기 전에 끊을 수 있다(Microsoft UIA 블로그
/// "Can your desktop app leverage the new UIA Notification event…": "depending on the order that say a
/// FocusChanged event and a LiveRegionChanged event arrived at Narrator, one announcement might be interrupted by
/// the other announcement before the first announcement had even started"). 실측: 실패 알림이 6회 중 3회만 읽혔고
/// (Narrator 실측 N5), passive 실패는 읽히지 않았다(N7). 같은 실측에서 포커스 이동 뒤에 보낸 진행 상태
/// ('파일 복사 중')는 매번 읽혔다. WinEvent 기록으로 본 순서: 고치기 전 LIVEREGION → SHOW/HIDE → FOCUS,
/// 고친 뒤 SHOW/HIDE → FOCUS → LIVEREGION
///
/// 알림은 Win32 LiveRegion 방식(LiveSetting 주석 + EVENT_OBJECT_LIVEREGIONCHANGED, Microsoft "How to have important
/// changes in your Win32 UI announced by Narrator")을 그대로 쓴다. 소리는 내지 않는다(결정 32)
pub(crate) fn entry_announce(screen: Screen, has_notice: bool) -> Option<&'static str> {
    match screen {
        Screen::Failed => Some("fail.text"),
        Screen::Done | Screen::UnDone | Screen::LaunchFailed | Screen::Declined => {
            Some("notice.text")
        }
        Screen::First | Screen::UnConfirm if has_notice => Some("notice.text"),
        _ => None,
    }
}

/// passive 실패 화면에서 첫 포커스 단추의 설명(accDescription)으로 실을 글: 보이는 실패 알림 글 그대로(새 문구 없음)
///
/// passive 창은 결정 8대로 포커스를 뺏지 않아 실패 순간 뒤에 있다. 사용자가 Win+숫자로 옮겨 오면 Narrator는 창 이름과
/// 포커스된 단추만 읽고, 앱이 그 뒤에 보낸 LiveRegion·FOCUS 이벤트는 0.7~4초 어느 때 보내도 읽지 않았다(실측 N17,
/// Win11 VM). 그래서 Narrator가 확실히 읽는 포커스 낭독에 알림을 싣는다(WAI-ARIA APG의 aria-describedby와 같은 꼴:
/// 대화상자의 첫 포커스 요소가 설명으로 본문을 가리킨다). 일반 창은 LiveRegion 알림이 읽히므로(N14·N15) 겹쳐 두 번
/// 읽히지 않게 passive에만 둔다
pub(crate) fn passive_fail_desc(kind: Kind, lines: &[String]) -> Option<String> {
    (kind == Kind::Passive && !lines.is_empty()).then(|| lines.join("\n"))
}

/// 진행 화면의 [취소]·[중지]를 살릴 단계인가(결정 35). 받기(wv2-get)는 되돌릴 수 있어 [취소], WebView2 설치는 부분
/// 결과가 남을 수 있어 [중지]. 파일 복사(copy)는 Win10 VM 실측(copy에서 shortcut까지 중앙값 약 1.6초, p90 4.6~5.6초,
/// 최대 6~8.8초, app.md 구현 중 변경 140 (사))이 Win32 Progress Bars의 '몇 초 넘게 걸리면 멈출 단추를 둔다'에 들어
/// [취소]를 둔다. 복사는 옛 파일을 비켜 두고 쓰므로(`sys::replace`) 처음 설치·다시 설치·업데이트 모두 `cui::Restore`가
/// 원래대로 돌린다(그래서 [중지]가 아니다). 되돌림 끝 지점(`cui::CancelPoint`)을 지나면 `closed`라 더 받지 않는다.
/// 업데이트 창(passive)은 단추가 없다(결정 8).
/// 옛 MSI 이전(진행 계획에 `msi` 단계가 있음, `msi_done`)은 복사 앞의 msi 단계가 옛 앱을 이미 지웠다. `cui::Restore`는
/// 우리가 쓴 파일만 되돌리므로 거기서 멈추면 옛 앱도 새 앱도 없이 남는다(되돌릴 수 없는 부분 결과). 그래서 그 복사
/// 단계에는 [취소]를 두지 않는다(v18 리뷰 progress/copy-cancel/wix-not-reversible: 결정 35 '부분 결과가 남는 지점
/// 이후', Win32 Progress Bars 'Cancel은 이전 상태로 돌아갈 때만'). [중지]로 바꾸지 않는 까닭: 복사는 몇 초이고,
/// 멈춰서 남는 것은 앱이 없는 상태뿐이라 사용자에게 쓸모 있는 부분 결과가 없다
pub(crate) fn cancel_allowed(
    stage: &str,
    kind: Kind,
    msi_done: bool,
    pressed: bool,
    closed: bool,
) -> bool {
    if pressed || closed {
        return false;
    }
    match stage {
        "wv2-get" => true,
        "wv2-install" => kind != Kind::Passive,
        "copy" => kind != Kind::Passive && !msi_done,
        _ => false,
    }
}

/// 복사 단계에서 [취소]를 받아 되돌리기를 기다리는 중인가(설치 창만, 같은 단계가 이어질 때). 이때 진행 막대는
/// 누른 자리에 선다(`Interp::freeze`). 단계가 바뀌었거나 끝났으면 아니다
pub(crate) fn cancelling_copy(
    stage: &str,
    prev_stage: &str,
    kind: Kind,
    pressed: bool,
    complete: bool,
) -> bool {
    pressed && !complete && kind != Kind::Passive && stage == "copy" && prev_stage == "copy"
}

/// [취소]·[중지]를 받는다. 되돌림 끝 지점을 지났으면(`cancel_closed`) 받지 않는다. 설치 스레드의 `cui::CancelPoint`와
/// 같은 잠금 안에서 보므로, 엇갈려도 '취소를 받았는데 설치가 끝남'이 생기지 않는다
pub(crate) fn request_cancel() {
    let mut sh = SHARED.lock().unwrap();
    if sh.cancel_closed {
        return;
    }
    sh.cancel = true;
    sys::CANCEL.store(true, Ordering::SeqCst);
    drop(sh);
    post_progress();
}

/// 설치 스레드: 되돌림 끝 지점. 그 전에 [취소]를 받았으면 true(되돌린다), 아니면 이 단계의 [취소]를 닫는다
pub(crate) fn cancel_point() -> bool {
    let mut sh = SHARED.lock().unwrap();
    if sh.cancel {
        return true;
    }
    sh.cancel_closed = true;
    sh.dirty = true;
    drop(sh);
    post_progress();
    false
}

/// 첫 포커스 요소(`initial_focus`)에 설명을 싣는다. 설명이 없거나 요소가 없으면 그대로 둔다
fn describe_focus(out: &mut [El], focus: Option<&str>, desc: Option<String>) {
    let (Some(k), Some(d)) = (focus, desc) else {
        return;
    };
    if let Some(e) = out.iter_mut().find(|e| e.key == k) {
        e.desc = Some(d);
    }
}

/// 포커스를 옮긴 뒤 접근성 상태를 다시 실을 창: 잃은 쪽과 얻은 쪽(빈 핸들·같은 창은 한 번)
fn focus_refresh_targets(old: HWND, new: HWND) -> [Option<HWND>; 2] {
    let some = |h: HWND| (!h.is_null()).then_some(h);
    if old == new {
        [some(new), None]
    } else {
        [some(old), some(new)]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 포커스 이동 뒤 다시 실을 창: 잃은 쪽·얻은 쪽 둘, 빈 핸들은 빼고 같은 창은 한 번
    #[test]
    fn focus_refresh_targets_old_and_new() {
        let a = 0x10 as HWND;
        let b = 0x20 as HWND;
        assert_eq!(focus_refresh_targets(a, b), [Some(a), Some(b)]);
        assert_eq!(focus_refresh_targets(null_mut(), b), [None, Some(b)]);
        assert_eq!(focus_refresh_targets(a, a), [Some(a), None]);
        assert_eq!(focus_refresh_targets(null_mut(), null_mut()), [None, None]);
    }

    /// 재검사 주기: 값이 없거나 틀리면 2초, 시험 값은 늘리기만 하고 10분에서 멈춘다(결정 31 시험 훅)
    #[test]
    fn recheck_interval_only_lengthens() {
        assert_eq!(recheck_interval(None), 2000);
        assert_eq!(recheck_interval(Some("")), 2000);
        assert_eq!(recheck_interval(Some("abc")), 2000);
        assert_eq!(recheck_interval(Some("500")), 2000);
        assert_eq!(recheck_interval(Some("2000")), 2000);
        assert_eq!(recheck_interval(Some("20000")), 20000);
        assert_eq!(recheck_interval(Some(" 30000 ")), 30000);
        assert_eq!(recheck_interval(Some("9999999")), 600_000);
    }

    /// passive 실패만 첫 포커스 단추 설명에 실패 알림 글(보이는 줄 그대로)을 싣는다(N17). 일반 창·제거는 싣지 않는다
    #[test]
    fn passive_fail_desc_only_passive() {
        let lines = vec!["제목".to_string(), "원인".to_string(), "할 일".to_string()];
        assert_eq!(
            passive_fail_desc(Kind::Passive, &lines).as_deref(),
            Some("제목\n원인\n할 일")
        );
        assert_eq!(passive_fail_desc(Kind::Install, &lines), None);
        assert_eq!(passive_fail_desc(Kind::Uninstall, &lines), None);
        assert_eq!(passive_fail_desc(Kind::Passive, &[]), None);
    }

    /// 설명은 첫 포커스 요소에만 붙고, 포커스가 없거나 설명이 없으면 아무것도 바꾸지 않는다
    #[test]
    fn describe_focus_targets_only_focus() {
        let el = |k: &str| El {
            key: k.into(),
            kind: K::Face(FaceKind::Box),
            r: r(0.0, 0.0, 1.0, 1.0),
            text: String::new(),
            name: None,
            desc: None,
            live: 0,
            tab: false,
        };
        let mut v = vec![el("ftr.copy"), el("ftr.primary")];
        describe_focus(&mut v, Some("ftr.primary"), Some("알림".into()));
        assert_eq!(v[0].desc, None);
        assert_eq!(v[1].desc.as_deref(), Some("알림"));
        let mut w = vec![el("ftr.primary")];
        describe_focus(&mut w, None, Some("알림".into()));
        describe_focus(&mut w, Some("ftr.primary"), None);
        assert_eq!(w[0].desc, None);
    }

    /// 화면에 들어설 때 낭독할 알림(N5·N7): 실패는 실패 본문(상태 줄 포함), 결과 화면은 알림 글, 첫 화면·제거
    /// 확인은 알림이 있을 때만, 진행 화면은 들어설 때 읽지 않는다(상태 줄이 단계마다 따로 알린다)
    #[test]
    fn entry_announce_by_screen() {
        for has in [false, true] {
            assert_eq!(entry_announce(Screen::Failed, has), Some("fail.text"));
            for s in [
                Screen::Done,
                Screen::UnDone,
                Screen::LaunchFailed,
                Screen::Declined,
            ] {
                assert_eq!(entry_announce(s, has), Some("notice.text"), "{s:?}");
            }
            assert_eq!(entry_announce(Screen::Progress, has), None);
            assert_eq!(entry_announce(Screen::None, has), None);
        }
        for s in [Screen::First, Screen::UnConfirm] {
            assert_eq!(entry_announce(s, false), None, "{s:?}");
            assert_eq!(entry_announce(s, true), Some("notice.text"), "{s:?}");
        }
    }

    /// 단추 줄 상태 글(결정 7 버전 줄)은 줄임표로 잘리지 않는다: 단추 왼쪽에 들어가면 단추 줄에, 아니면 단추 줄 위
    /// 따로 된 줄(상자 폭 480)에 놓이고, 그 줄은 단추와 겹치지 않으며 늘린 높이 안(원래 단추 줄 자리 아래)에 있다
    /// (v10 리뷰 first/downgrade-running/footer-version: [앱을 닫고 낮은 버전으로 설치]에 밀려 '새 버전…'으로 잘렸다)
    #[test]
    fn footer_status_never_clipped() {
        for base in [0.0f32, UN_RUNNING_GROW] {
            for first_x in [150.0f32, 220.0, 300.0, 380.0] {
                for tw in [80.0f32, 150.0, 220.0, 260.0, 330.0, 420.0] {
                    let avail = first_x - 32.0;
                    let (rc, wrap) = footer_status_rect(tw, first_x, base);
                    if tw <= avail {
                        assert!(!wrap && rc.w >= tw && rc.x + rc.w <= first_x - 12.0 + 0.01);
                        continue;
                    }
                    assert!(wrap, "tw={tw} first_x={first_x}");
                    // rebuild는 따로 된 줄이면 FOOTER_WRAP_GROW만큼 더 늘린다
                    let grow = base + FOOTER_WRAP_GROW;
                    let (rc, wrap) = footer_status_rect(tw, first_x, grow);
                    assert!(wrap && rc.w >= tw.min(480.0));
                    // 단추(y FY+grow, 높이 28)와 8 DIP 이상 떨어지고, 원래 단추 줄 자리(FY+base) 아래에 있다
                    assert!(rc.y + rc.h + 8.0 <= FY + grow + 0.01);
                    assert!(rc.y >= FY + base);
                }
            }
        }
    }

    /// 설치 폴더 행: 라벨·경로·공간 STATIC이 [기본 위치로]·[변경…] 사각형과 겹치지 않는다(결정 2). 겹치면 다시
    /// 그릴 때 STATIC이 단추 테두리를 덮어 칠한다(v6 리뷰, 라벨 고정 폭 300이 [기본 위치로] 위쪽 선을 지웠다)
    #[test]
    fn folder_row_texts_do_not_overlap_buttons() {
        let inner_x = 21.0;
        let text_x = inner_x + 16.0;
        let right_edge = inner_x + 478.0 - 13.0;
        // 단추 폭: 글자 폭 + 24(최소 64). 글꼴·배율·텍스트 크기에 따라 넓어지는 범위를 넓게 훑는다
        for cw in [64.0f32, 72.0, 90.0, 120.0] {
            for dw in [None, Some(64.0f32), Some(86.0), Some(110.0), Some(150.0)] {
                let right_left = right_edge - cw - dw.map_or(0.0, |d| d + 8.0);
                let (lw, pw) = folder_text_w(dw.is_none(), text_x, right_left);
                // 단추 줄(y 22~54)과 라벨(y 9~25)·경로(29~45)·공간(47~63)은 모두 세로로 겹치므로 가로만 본다
                assert!(
                    text_x + lw <= right_left - 8.0 + 0.01,
                    "label cw={cw} dw={dw:?}"
                );
                assert!(
                    text_x + pw <= right_left - 8.0 + 0.01,
                    "path cw={cw} dw={dw:?}"
                );
                assert!(lw <= 300.0 && pw <= 360.0);
            }
        }
        // 기본 폭에서 예전 값보다 넓어지지 않는다(경로 270·360, 라벨 300)
        let (lw, pw) = folder_text_w(true, text_x, right_edge - 64.0);
        assert_eq!((lw, pw), (300.0, 360.0));
    }

    #[test]
    fn partial_rollback_has_true_state_line() {
        // 설치 창도 되돌리기가 다 되지 않았음을 지금 상태 줄로 알린다(passive만 단추로 알리던 비대칭)
        for code in ["disk-full", "no-write-permission", "file-locked", "unknown"] {
            let f = fi(code, Kind::Install, true, "partial");
            assert_eq!(f.state, Some("cuiStatePartialFixed"), "{code}");
            assert!(!f.reopen, "{code}");
            let f = fi(code, Kind::Install, false, "partial");
            assert_eq!(f.state, Some("cuiStatePartialFirst"), "{code}");
        }
    }

    #[test]
    fn no_write_fixed_todo_matches_first_screen_notice() {
        // 폴더 고정 실패의 할 일 = 첫 화면 알림의 할 일(폴더 권한 확인)
        // fi는 fixed = update라 업데이트 쪽이다
        let f = fi("no-write-permission", Kind::Install, true, "none");
        assert_eq!(f.todo, "cuiDoNoWriteUpdate");
        assert_eq!(f.buttons, Buttons::Close);
        let f = failure_for(&FailInput {
            code: "no-write-permission".into(),
            kind: Kind::Install,
            fixed: true,
            update: false,
            rollback: "none".into(),
            win11: true,
            wv2_done: false,
            restart: false,
        });
        assert_eq!(f.todo, "cuiDoNoWriteFixed");
        assert_eq!(f.buttons, Buttons::Close);
        let f = fi("no-write-permission", Kind::Passive, true, "none");
        assert_eq!(f.todo, "cuiDoNoWritePassive");
    }

    /// 옛 MSI 이전(WixMode)이면 첫 화면 바탕 화면 확인란은 공용 바탕 화면(perMachine MSI가 만든 곳)의 바로 가기도
    /// '지금 있음'으로 본다(결정 25, 실물 MSI 이전 검증 MSI-1). 확인 뒤 셸 컨텍스트는 사용자로 되돌린다.
    #[test]
    fn wix_migration_sees_common_desktop_shortcut() {
        let nsh =
            std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../installer-ui.nsh"))
                .expect("installer-ui.nsh");
        let start = nsh
            .find("; 바탕 화면 바로 가기(결정 25)")
            .expect("결정 25 블록");
        let end = start + nsh[start..].find("StrCpy $CUI_ScInit").expect("ScInit");
        let block = &nsh[start..end];
        let wix = block.find("${If} $WixMode = 1").expect("WixMode 갈래");
        let all = block[wix..]
            .find("SetShellVarContext all")
            .expect("공용 컨텍스트")
            + wix;
        let check = block[all..]
            .find("${FileExists} \"$DESKTOP\\${PRODUCTNAME}.lnk\"")
            .expect("공용 바탕 화면 확인")
            + all;
        let back = block[check..]
            .find("SetShellVarContext current")
            .expect("사용자 컨텍스트로 되돌림");
        assert!(back > 0);
        // 지운 바로 가기를 되살리지 않음: 확인란을 켜는 곳은 파일이 있을 때뿐
        assert_eq!(block.matches("StrCpy $CUI_Shortcut 1").count(), 2);
    }

    /// 대체 경로 제거 확인도 결정 5를 따른다(v20 리뷰 plain/30-un-plain-confirm/default-destructive): 지우는 것·남는 것
    /// 두 행, 안전한 [그대로 두기](IDCANCEL)가 기본 단추·첫 포커스, 확인란이 위험 단추 이름을 이 표(build_unconfirm)와
    /// 같은 키로 바꾼다. 떠날 때 기본 단추를 IDOK로 되돌린다.
    #[test]
    fn plain_uninstall_confirm_defaults_to_keep() {
        let nsh =
            std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../installer-ui.nsh"))
                .expect("installer-ui.nsh");
        let start = nsh
            .find("Function un.CUI.Confirm\n")
            .expect("un.CUI.Confirm");
        let end = start + nsh[start..].find("${Else}").expect("대체 경로 갈래 끝");
        let plain = &nsh[start..end];
        for key in [
            "$(cuiUnRemoves)",
            "$(cuiUnRemovesValue)",
            "$(cuiUnKeeps)",
            "$(cuiUnKeepsValue)",
            "$(cuiUnDataSwitch)",
            "$(cuiUnDataHelp)",
            "STR:$(cuiUnRemove)",
            "STR:$(cuiKeep)",
            "${NSD_OnClick} $CUI_Removed un.CUI.PlainOnData",
        ] {
            assert!(plain.contains(key), "대체 경로 제거 확인에 {key} 없음");
        }
        let keep = plain.find("GetDlgItem $2 $HWNDPARENT 2").expect("IDCANCEL");
        let def = plain
            .find("SendMessage $HWNDPARENT ${DM_SETDEFID} 2 0")
            .expect("기본 단추 = IDCANCEL");
        let focus = plain
            .find("SendMessage $HWNDPARENT ${WM_NEXTDLGCTL} $2 1")
            .expect("첫 포커스 = IDCANCEL");
        assert!(keep < def && def < focus);
        let s = nsh
            .find("Function un.CUI.PlainOnData")
            .expect("un.CUI.PlainOnData");
        let toggle = &nsh[s..s + nsh[s..].find("FunctionEnd").expect("끝")];
        for key in [
            "STR:$(cuiUnRemoveData)",
            "STR:$(cuiUnRemove)",
            "$(cuiUnRemovesValueData)",
            "$(cuiUnKeepsValueData)",
            "$(cuiUnDataHelp)$(cuiUnDataHelpOn)",
        ] {
            assert!(toggle.contains(key), "확인란 토글에 {key} 없음");
        }
        let s = nsh
            .find("Function un.CUI.ConfirmLeave")
            .expect("ConfirmLeave");
        let leave = &nsh[s..s + nsh[s..].find("FunctionEnd").expect("끝")];
        assert!(leave.contains("SendMessage $HWNDPARENT ${DM_SETDEFID} 1 0"));
        // 위험 단추 폭(v21 리뷰 *-label-clipped): 글꼴을 바꾼 뒤 긴 이름으로 재어 넓히고, 떠날 때 표준 자리로 되돌린다
        let font = plain.find("Call un.CUI.PlainFont").expect("PlainFont");
        let fit = plain
            .find("Call un.CUI.PlainFitOk")
            .expect("PlainFitOk 호출");
        assert!(font < fit, "글꼴을 바꾼 뒤에 재야 한다");
        let s = nsh
            .find("Function un.CUI.PlainFitOk")
            .expect("un.CUI.PlainFitOk");
        let fitf = &nsh[s..s + nsh[s..].find("FunctionEnd").expect("끝")];
        for key in [
            "\"$(cuiUnRemoveData)\"",
            "user32::DrawTextW",
            "user32::SetWindowPos",
            "StrCpy $CUI_POkW $4",
        ] {
            assert!(fitf.contains(key), "PlainFitOk에 {key} 없음");
        }
        assert!(leave.contains("i $CUI_POkX, i $CUI_POkY, i $CUI_POkW, i $CUI_POkH"));
    }

    /// 대체 경로 결과 페이지의 하나 남은 [닫기](IDOK)는 숨긴 [취소] 자리(오른쪽 끝)로 간다
    /// (v21 리뷰 plain/30-plain-failed/close-not-right-aligned)
    #[test]
    fn plain_result_close_takes_cancel_slot() {
        let nsh =
            std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../installer-ui.nsh"))
                .expect("installer-ui.nsh");
        let s = nsh
            .find("Function ${un}CUI.PlainPage\n")
            .expect("CUI.PlainPage");
        let page = &nsh[s..s + nsh[s..].find("FunctionEnd").expect("끝")];
        let cancel = page
            .find("GetDlgItem $0 $HWNDPARENT 2\n    ShowWindow $0 ${SW_HIDE}")
            .expect("IDCANCEL 숨김");
        let rect = page[cancel..]
            .find("user32::GetWindowRect(p r0")
            .expect("IDCANCEL 자리 읽기")
            + cancel;
        let ok = page[rect..]
            .find("GetDlgItem $0 $HWNDPARENT 1")
            .expect("IDOK")
            + rect;
        let mv = page[ok..]
            .find("user32::SetWindowPos(p r0")
            .expect("IDOK 옮기기")
            + ok;
        let focus = page.find("${WM_NEXTDLGCTL} $5 1").expect("포커스");
        assert!(cancel < rect && rect < ok && ok < mv && mv < focus);
    }

    /// 대체 경로(플러그인을 못 쓸 때) installer-ui.nsh의 실패 표(CUI.PlainFailure·un.CUI.PlainFailure·CUI.PlainExit)가
    /// 이 표(failure_for)와 같은 원인·기본 단추·종료 코드를 고르는지(v14 리뷰 plain/failed/cause-state-actions: 한쪽만 고치지 않는다)
    #[test]
    fn plain_script_failure_table_matches() {
        let nsh =
            std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../installer-ui.nsh"))
                .expect("installer-ui.nsh");
        let func = |name: &str| -> String {
            let start = nsh
                .find(&format!("Function {name}\n"))
                .unwrap_or_else(|| panic!("{name} 없음"));
            let end = nsh[start..].find("FunctionEnd").unwrap() + start;
            nsh[start..end].to_string()
        };
        // 그 코드 갈래의 본문: 표시 줄부터 다음 코드 갈래(`$0 == "`) 앞까지
        let branch = |body: &str, code: &str| -> String {
            let m = format!("$0 == \"{code}\"");
            let a = body.find(&m).unwrap_or_else(|| panic!("{code} 갈래 없음")) + m.len();
            let b = body[a..]
                .find("$0 == \"")
                .map(|i| i + a)
                .unwrap_or(body.len());
            body[a..b].to_string()
        };
        let install = func("CUI.PlainFailure");
        for code in [
            "disk-full",
            "no-write-permission",
            "file-locked",
            "app-close-failed",
            "app-elevated",
            "webview2-download-failed",
            "webview2-untrusted",
            "webview2-install-failed",
            "webview2-install-timeout",
            "msi-uninstall-failed",
            "msi-busy",
        ] {
            let f = fi(code, Kind::Install, false, "none");
            let b = branch(&install, code);
            assert!(
                b.contains(&format!("StrCpy $CUI_PCause \"$({})\"", f.cause)),
                "{code}: 원인 {}",
                f.cause
            );
            assert_eq!(
                b.contains("StrCpy $CUI_PBtn \"close\""),
                f.buttons == Buttons::Close,
                "{code}: 단추 {:?}",
                f.buttons
            );
        }
        let un = func("un.CUI.PlainFailure");
        for code in ["app-close-failed", "app-elevated", "file-locked"] {
            let f = fi(code, Kind::Uninstall, true, "none");
            assert!(
                branch(&un, code).contains(&format!("StrCpy $CUI_PCause \"$({})\"", f.cause)),
                "제거 {code}"
            );
        }
        // 종료 코드: 대체 경로 CUI.PlainExit(${un} 자리는 매크로라 이름에 그대로 남는다)
        let exit = func("${un}CUI.PlainExit");
        assert!(exit.contains("StrCpy $CUI_Exit 1603"));
        for code in [
            "disk-full",
            "no-write-permission",
            "file-locked",
            "app-elevated",
            "msi-busy",
        ] {
            let f = fi(code, Kind::Install, false, "none");
            assert!(
                branch(&exit, code).contains(&format!("StrCpy $CUI_Exit {}", f.exit)),
                "{code}: 종료 코드 {}",
                f.exit
            );
        }
        let f = fi("webview2-install-stopped", Kind::Install, false, "none");
        assert_eq!(f.exit, 1602);
        assert!(exit.contains("$0 == \"webview2-install-stopped\""));
    }

    /// 설치 스크립트 두 파일(템플릿 installer.nsi·installer-ui.nsh)
    fn scripts() -> (String, String) {
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
        let nsi = std::fs::read_to_string(format!("{dir}/installer.nsi")).expect("installer.nsi");
        let nsh =
            std::fs::read_to_string(format!("{dir}/installer-ui.nsh")).expect("installer-ui.nsh");
        (nsi, nsh)
    }

    /// `Function <name>`부터 그 FunctionEnd까지
    fn nsis_fn<'a>(src: &'a str, name: &str) -> &'a str {
        let start = src
            .find(&format!("Function {name}\n"))
            .or_else(|| src.find(&format!("Function {name}\r\n")))
            .unwrap_or_else(|| panic!("Function {name} 없음"));
        let end = start + src[start..].find("FunctionEnd").expect("FunctionEnd");
        &src[start..end]
    }

    /// passive(/P) 제거 실패도 조용한 제거(/S)처럼 종료 코드를 낸다(0으로 끝나던 회귀)
    #[test]
    fn passive_uninstall_failure_sets_exit_code() {
        let (_, nsh) = scripts();
        let body = nsis_fn(&nsh, "un.onUninstSuccess");
        assert!(body.contains("$CUI_Err != \"\""));
        assert!(body.contains("${If} ${Silent}"));
        assert!(body.contains("${OrIf} $PassiveMode = 1"));
        assert!(body.contains("Call un.CUI.SilentFail"));
        assert!(!body.contains("${AndIf} ${Silent}"));
    }

    /// 제거기는 교체 사본(.cui-old)을 와일드카드가 아니라 설치가 비켜 두는 파일 이름 그대로 지운다.
    /// 이름 목록은 설치 Section의 CUI_REPLACE 대상과 같다
    #[test]
    fn uninstall_deletes_exact_cui_old_names() {
        let (nsi, _) = scripts();
        assert!(!nsi.contains("\\*.cui-old"));
        let replaced: Vec<&str> = nsi
            .lines()
            .filter_map(|l| l.trim().strip_prefix("!insertmacro CUI_REPLACE "))
            .map(|t| t.trim().trim_matches('"'))
            .collect();
        assert_eq!(
            replaced,
            [
                "$INSTDIR\\${MAINBINARYNAME}.exe",
                "$INSTDIR\\\\{{this.[1]}}",
                "$INSTDIR\\\\{{this}}",
                "$INSTDIR\\uninstall.exe",
            ]
        );
        for t in replaced {
            let del = format!("Delete \"{t}.cui-old\"");
            assert!(nsi.contains(&del), "{del} 없음");
        }
    }

    /// 데이터 지우기: Roaming 폴더(새 이름·옛 이름)는 앱이 쓰는 이름만 지운다. 받은 영상(downloads)과 모르는 파일이
    /// 남아 있을 수 있어 폴더째 지우지 않는다. 폴더째 지우는 것은 앱만 쓰는 Local의 하위 폴더뿐이다
    #[test]
    fn uninstall_never_deletes_roaming_folders_whole() {
        let (nsi, _) = scripts();
        let args = |mac: &str| -> Vec<String> {
            nsi.lines()
                .filter_map(|l| l.trim().strip_prefix(&format!("!insertmacro {mac} ")))
                .map(|t| t.trim().trim_matches('"').to_string())
                .collect()
        };
        assert_eq!(
            args("CUI_DEL_ROAMING"),
            ["$APPDATA\\${DATADIRNAME}", "$APPDATA\\${BUNDLEID}"]
        );
        assert_eq!(
            args("CUI_DEL_TREE"),
            [
                "$LOCALAPPDATA\\${DATADIRNAME}\\User Data",
                "$LOCALAPPDATA\\${DATADIRNAME}\\logs",
                "$LOCALAPPDATA\\${DATADIRNAME}\\cache",
                "$LOCALAPPDATA\\${BUNDLEID}\\EBWebView",
                "$LOCALAPPDATA\\${BUNDLEID}\\logs",
                "$LOCALAPPDATA\\${BUNDLEID}\\channels",
            ]
        );
        // 썸네일 폴더도 앱이 만든 그림(.img)만 지우고, 폴더는 비었을 때만 지운다
        assert!(nsi.contains("!insertmacro CUI_DEL_DATA \"${dir}\\thumbs\" \"*.img\""));
        assert!(nsi.contains("  RMDir \"${dir}\\thumbs\""));
        // 비슷한 이름의 사용자 백업(jobs.json.backup.zip)까지 지우는 넓은 와일드카드를 쓰지 않는다
        assert!(!nsi.contains("${name}.*"));
        for l in nsi.lines().map(|l| l.trim().to_ascii_lowercase()) {
            assert!(!(l.starts_with("rmdir /r") && l.contains("appdata")), "{l}");
        }
        for d in ["$APPDATA", "$LOCALAPPDATA"] {
            assert!(nsi.contains(&format!("RMDir \"{d}\\${{BUNDLEID}}\"")));
        }
    }

    /// 대체 경로 기록 한 줄을 쓰지 못하면(FileWriteUTF16LE 오류) 기록을 bad로 두고, 파일 교체는 방금 비켜 둔
    /// 옛 파일을 제자리로 돌린 뒤 실패로 간다. 원인은 잠긴 파일이 아니라 임시 폴더 쓰기라 disk-full·unknown으로 가른다(#318).
    /// 기록은 Rename 뒤에 쓴다(순서 유지)
    #[test]
    fn plain_journal_write_failure_restores_and_fails() {
        let (_, nsh) = scripts();
        let start = nsh.find("!macro CUI_PJNL").expect("CUI_PJNL");
        let mac = &nsh[start..start + nsh[start..].find("!macroend").unwrap()];
        let w = mac.find("FileWriteUTF16LE").expect("쓰기");
        let clear = mac[..w].rfind("ClearErrors").expect("쓰기 전 ClearErrors");
        assert!(
            mac[clear..w].lines().count() <= 3,
            "ClearErrors가 쓰기 바로 앞이 아니다"
        );
        let after = &mac[w..];
        let err = after.find("${If} ${Errors}").expect("쓰기 오류 확인");
        assert!(after[err..].contains("StrCpy $CUI_PJnl \"bad\""));
        let body = nsis_fn(&nsh, "CUI.PlainReplace");
        let rename = body
            .find("Rename \"$R9\" \"$R9.cui-old\"")
            .expect("비켜 두기");
        let jnl = body.find("!insertmacro CUI_PJNL \"1\"").expect("기록");
        assert!(rename < jnl, "기록은 Rename 뒤");
        let bad = body[jnl..].find("$CUI_PJnl == \"bad\"").expect("bad 확인") + jnl;
        let back = body[bad..]
            .find("Rename \"$R9.cui-old\" \"$R9\"")
            .expect("제자리로")
            + bad;
        let end = body[back..].find("Pop $R8").expect("원인 가르기 끝") + back;
        let cause = &body[back..end];
        assert!(!cause.contains("file-locked"), "잠긴 파일로 말하지 않는다");
        assert!(cause.contains("${If} ${Errors}\n            StrCpy $R9 \"$R9.cui-old\""));
        let same = cause.find("${If} $R7 == $R8").expect("같은 드라이브 확인");
        let full = cause.find("CUI_FAIL \"disk-full\"").expect("disk-full");
        assert!(same < full);
        assert!(cause.contains("CUI_FAIL \"unknown\" \"journal $R9\""));
    }

    /// WebView2 부트스트래퍼는 공용 $TEMP가 아니라 이 설치기의 $PLUGINSDIR에 둔다
    #[test]
    fn webview2_bootstrapper_in_pluginsdir() {
        let (nsi, _) = scripts();
        assert!(!nsi.contains("$TEMP\\MicrosoftEdgeWebview2Setup.exe"));
        let n = nsi
            .matches("StrCpy $6 \"$PLUGINSDIR\\MicrosoftEdgeWebview2Setup.exe\"")
            .count();
        assert_eq!(n, 2);
        for (i, _) in nsi.match_indices("StrCpy $6 \"$PLUGINSDIR\\") {
            let before = nsi[..i].trim_end();
            assert!(
                before.ends_with("InitPluginsDir"),
                "InitPluginsDir 뒤가 아니다"
            );
        }
    }

    /// 템플릿 installer.nsi와 installer-ui.nsh의 판(CUI_TEMPLATE_REV)이 같고, 템플릿 Section이 대체 경로
    /// 되돌리기 함수를 부르는지(v15 리뷰 plain/silent-failed/rollback: 예전 생성물 installer.nsi로 만든 시험 설치 파일이
    /// CUI.PlainRestore를 부르지 않아 쓴 파일이 남았다). 되돌리기는 지우기·제자리로를 다시 해 본다(CUI_UNDEL과 같은 25번)
    #[test]
    fn plain_rollback_template_contract() {
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
        let nsi = std::fs::read_to_string(format!("{dir}/installer.nsi")).expect("installer.nsi");
        let nsh =
            std::fs::read_to_string(format!("{dir}/installer-ui.nsh")).expect("installer-ui.nsh");
        let rev = nsi
            .lines()
            .find_map(|l| l.strip_prefix("!define CUI_TEMPLATE_REV "))
            .expect("템플릿 판 없음")
            .trim();
        assert!(
            nsh.contains(&format!("!if \"${{CUI_TEMPLATE_REV}}\" != \"{rev}\"")),
            "installer-ui.nsh가 템플릿 판 {rev}을 요구하지 않는다"
        );
        // 판 정의는 installer-ui.nsh를 include하기 전이어야 한다
        let def = nsi.find("!define CUI_TEMPLATE_REV").unwrap();
        let inc = nsi.find("{{installer_hooks}}").unwrap();
        assert!(def < inc);
        for call in [
            "Call CUI.PlainPrepareDir",
            "Call CUI.PlainRestore",
            "Call CUI.PlainCommit",
        ] {
            assert!(nsi.contains(call), "템플릿 Section에 {call} 없음");
        }
        // 템플릿이 부르는 함수가 installer-ui.nsh에 정의돼 있는지(부르지 않는 함수는 makensis가 경고만 하고 지운다)
        for f in [
            "Function CUI.PlainPrepareDir",
            "Function CUI.PlainRestore",
            "Function CUI.PlainCommit",
        ] {
            assert!(nsh.contains(f), "installer-ui.nsh에 {f} 없음");
        }
        let start = nsh.find("Function CUI.PlainWalk").unwrap();
        let walk = &nsh[start..start + nsh[start..].find("FunctionEnd").unwrap()];
        assert!(walk.contains("Sleep 200") && walk.contains("$R5 >= 25"));
        assert!(walk.contains("Rename \"$R8.cui-old\" \"$R8\""));
        // 한 줄도 읽지 못하면 되돌렸다고 하지 않는다
        assert!(walk.contains("$R4 = 0"));
    }

    fn fi(code: &str, kind: Kind, fixed: bool, rb: &str) -> Failure {
        failure_for(&FailInput {
            code: code.into(),
            kind,
            fixed,
            update: fixed,
            rollback: rb.into(),
            win11: true,
            wv2_done: false,
            restart: false,
        })
    }

    #[test]
    fn useless_retry_causes_have_close() {
        assert_eq!(
            fi("disk-full", Kind::Install, false, "ok").buttons,
            Buttons::Close
        );
        assert_eq!(
            fi("no-write-permission", Kind::Install, false, "none").buttons,
            Buttons::Close
        );
        assert_eq!(
            fi("msi-uninstall-failed", Kind::Install, false, "none").buttons,
            Buttons::Close
        );
        assert_eq!(
            fi("file-locked", Kind::Install, false, "ok").buttons,
            Buttons::Retry
        );
    }

    /// [닫기]뿐인 실패 화면의 할 일은 이 화면에서 할 수 없는 '폴더 고르기'를 시키지 않는다(결정 3)
    #[test]
    fn close_only_disk_full_todo_needs_no_folder_button() {
        for fixed in [false, true] {
            let f = fi("disk-full", Kind::Install, fixed, "ok");
            assert_eq!(f.buttons, Buttons::Close);
            // fi는 fixed를 업데이트로 둔다: 업데이트 실패의 할 일은 제목('업데이트하지 못했어요')과 같은 동사
            assert_eq!(
                f.todo,
                if fixed {
                    "cuiDoDiskFullUpdate"
                } else {
                    "cuiDoDiskFullFixed"
                }
            );
        }
        // 다시 설치(폴더 고정, 업데이트 아님)는 '다시 설치'
        let f = failure_for(&FailInput {
            code: "disk-full".into(),
            kind: Kind::Install,
            fixed: true,
            update: false,
            rollback: "ok".into(),
            win11: true,
            wv2_done: false,
            restart: false,
        });
        assert_eq!(f.todo, "cuiDoDiskFullFixed");
    }

    /// 처음 설치의 쓰기 권한 실패도 [닫기]뿐이다: 할 일은 '다른 폴더를 골라 주세요'(이 화면에서 못 함)가 아니라
    /// 다시 설치하면서 고르라는 문장이어야 한다(결정 3, v3-6a393bb0 리뷰). 이 화면의 할 일에 폴더 고르기 문장은 없다
    #[test]
    fn close_only_no_write_todo_needs_no_folder_button() {
        let f = fi("no-write-permission", Kind::Install, false, "ok");
        assert_eq!(f.buttons, Buttons::Close);
        assert_eq!(f.todo, "cuiDoNoWriteReinstall");
        for code in ["disk-full", "no-write-permission"] {
            for fixed in [false, true] {
                let f = fi(code, Kind::Install, fixed, "ok");
                if f.buttons == Buttons::Close {
                    assert_ne!(f.todo, "cuiDoNoWrite", "{code} fixed={fixed}");
                    assert_ne!(f.todo, "cuiDoDiskFull", "{code} fixed={fixed}");
                }
            }
        }
    }

    #[test]
    fn state_line_only_when_true() {
        assert_eq!(
            fi("file-locked", Kind::Install, false, "ok").state,
            Some("cuiStateRolledBack")
        );
        assert_eq!(
            fi("file-locked", Kind::Install, true, "ok").state,
            Some("common.keepUsing")
        );
        // 되돌리기가 다 되지 않으면 '지웠어요'가 거짓이라 쓰지 않고, 남은 사실을 말한다
        let p = fi("file-locked", Kind::Install, false, "partial");
        assert_eq!(p.state, Some("cuiStatePartialFirst"));
        assert_eq!(p.code, "file-locked-partial");
        assert_eq!(
            fi("disk-full", Kind::Install, false, "none").state,
            Some("cuiStateNothing")
        );
    }

    #[test]
    fn passive_table() {
        let f = fi("disk-full", Kind::Passive, true, "none");
        assert_eq!(f.buttons, Buttons::Open);
        assert_eq!(f.todo, "cuiDoDiskFullPassive");
        assert_eq!(f.title, "cuiFailUpdate");
        let f = fi("app-close-failed", Kind::Passive, true, "none");
        assert_eq!(f.buttons, Buttons::Retry);
        assert_eq!(f.state, Some("common.keepUsing"));
        // 일부만 바뀐 업데이트: 단추는 [다시 시도], 할 일 문장도 다시 시도(결정 3)
        let f = fi("unknown", Kind::Passive, true, "partial");
        assert_eq!(f.todo, "cuiDoReport");
        assert_eq!(f.buttons, Buttons::Retry);
        assert_eq!(f.state, Some("cuiStatePartialFixed"));
        let f = fi("file-locked", Kind::Passive, true, "partial");
        assert_eq!(f.todo, "cuiDoCloseOther");
        let f = fi("disk-full", Kind::Passive, true, "partial");
        assert_eq!(f.buttons, Buttons::Retry);
        assert_eq!(f.todo, "cuiDoReport");
    }

    /// `/P`만 준 처음 설치(spec 250행): 설치된 앱이 없으니 업데이트 제목·[앱 열기]·'앱에서 다시 업데이트'를 쓰지 않는다
    #[test]
    fn passive_first_install_is_not_update() {
        let pf = |code: &str| {
            failure_for(&FailInput {
                code: code.into(),
                kind: Kind::Passive,
                fixed: false,
                update: false,
                rollback: "ok".into(),
                win11: true,
                wv2_done: false,
                restart: false,
            })
        };
        for code in ["disk-full", "no-write-permission", "file-locked", "unknown"] {
            let f = pf(code);
            assert_eq!(f.title, "cuiFailInstall", "{code}");
            assert_ne!(f.buttons, Buttons::Open, "{code}");
            assert_ne!(f.todo, "cuiDoDiskFullPassive", "{code}");
        }
        assert_eq!(pf("disk-full").todo, "cuiDoDiskFullFixed");
        assert_eq!(pf("no-write-permission").todo, "cuiDoNoWriteReinstall");
        // 업데이트 passive는 그대로 [앱 열기]·'앱에서 다시 업데이트'
        let f = fi("disk-full", Kind::Passive, true, "none");
        assert_eq!(f.title, "cuiFailUpdate");
        assert_eq!(f.buttons, Buttons::Open);
        assert_eq!(f.todo, "cuiDoDiskFullPassive");
    }

    /// 포커스 링 굵기 ≥ ceil(2×배율)이고 간격 + 굵기가 단추 여백 4 DIP 안(잘리지 않음)
    #[test]
    fn focus_ring_fits_margin() {
        for s in [1.0f32, 1.25, 1.5, 1.75, 2.0, 2.25, 2.5, 3.0] {
            let (g, rw) = focus_ring(s);
            assert!(rw >= (2.0 * s).ceil(), "{s}");
            assert!(g >= 1.0, "{s}");
            assert!(g + rw <= (4.0 * s).floor(), "{s}: {g}+{rw}");
        }
    }

    /// 업데이트 창(passive /R) 실패의 [닫기]는 원인과 상관없이 같은 규칙: 지금 버전을 다시 열고, 지금 상태 줄이 미리 알린다.
    /// [앱 열기]를 따로 두지 않는다. /R이 없으면 [닫기]는 닫기만 한다(v7 리뷰 passive/failed/close-button)
    #[test]
    fn passive_close_reopen_is_one_rule() {
        let pu = |code: &str, restart: bool, rb: &str| {
            failure_for(&FailInput {
                code: code.into(),
                kind: Kind::Passive,
                fixed: true,
                update: true,
                rollback: rb.into(),
                win11: true,
                wv2_done: false,
                restart,
            })
        };
        for code in ["disk-full", "no-write-permission", "file-locked", "unknown"] {
            let f = pu(code, true, "ok");
            assert!(f.reopen, "{code}");
            assert_eq!(f.state, Some("cuiStateReopen"), "{code}");
            assert_ne!(f.buttons, Buttons::Open, "{code}");
            // /R 없음: 다시 열지 않고 지금 상태 줄도 그런 말을 하지 않는다
            let n = pu(code, false, "ok");
            assert!(!n.reopen, "{code}");
            assert_ne!(n.state, Some("cuiStateReopen"), "{code}");
        }
        // 공간·권한은 /R이 없을 때만 [앱 열기]
        assert_eq!(pu("disk-full", false, "ok").buttons, Buttons::Open);
        // 일부만 바뀜(온전하지 않을 수 있음)·앱을 닫지 못함(아직 열려 있음)은 다시 열지 않는다
        assert!(!pu("file-locked", true, "partial").reopen);
        assert!(!pu("app-close-failed", true, "ok").reopen);
        assert!(!pu("app-elevated", true, "ok").reopen);
        // 처음 설치 passive는 열 앱이 없다
        let first = failure_for(&FailInput {
            code: "file-locked".into(),
            kind: Kind::Passive,
            fixed: false,
            update: false,
            rollback: "ok".into(),
            win11: true,
            wv2_done: false,
            restart: true,
        });
        assert!(!first.reopen);
    }

    #[test]
    fn retry_button_has_retry_todo() {
        // [다시 시도]가 주 단추면 할 일 문장도 다시 시도를 시킨다(결정 3: 원인과 단추가 모순되지 않게)
        let codes = [
            "disk-full",
            "no-write-permission",
            "file-locked",
            "app-close-failed",
            "app-elevated",
            "webview2-download-failed",
            "webview2-untrusted",
            "webview2-install-failed",
            "webview2-install-stopped",
            "webview2-install-timeout",
            "msi-uninstall-failed",
            "msi-busy",
            "unknown",
        ];
        for kind in [Kind::Install, Kind::Passive] {
            for fixed in [false, true] {
                for rb in ["none", "ok", "partial"] {
                    for c in codes {
                        let f = fi(c, kind, fixed, rb);
                        if f.buttons == Buttons::Retry {
                            assert!(RETRY_TODOS.contains(&f.todo), "{c} {rb} {}", f.todo);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn webview2_state_follows_mode() {
        // WebView2 단계는 앱 파일을 쓰기 전: 다시 설치·업데이트면 지금 버전이 그대로다
        for c in ["webview2-download-failed", "webview2-untrusted"] {
            assert_eq!(
                fi(c, Kind::Install, false, "none").state,
                Some("cuiStateNothing")
            );
            assert_eq!(
                fi(c, Kind::Install, true, "none").state,
                Some("common.keepUsing")
            );
        }
        // 부트스트래퍼가 돌다 멈췄으면 WebView2 일부가 남았을 수 있어 '아무것도'라고 하지 않는다
        for c in [
            "webview2-install-failed",
            "webview2-install-stopped",
            "webview2-install-timeout",
        ] {
            assert_eq!(
                fi(c, Kind::Install, false, "none").state,
                Some("cuiStateAppNothing")
            );
            assert_eq!(
                fi(c, Kind::Install, true, "none").state,
                Some("common.keepUsing")
            );
        }
    }

    #[test]
    fn msi_declined_is_user_stop_in_every_window() {
        // 옛 MSI 제거 거절(1602)은 실패가 아니다(결정 3, app.md 구현 중 변경 140 (바): /P에서 msi-uninstall-failed·1603이었다).
        // 업데이트 창도 설치 창 거절 화면(build_declined)과 같은 글·단추·종료 코드
        for kind in [Kind::Install, Kind::Passive] {
            let f = fi("msi-declined", kind, false, "none");
            assert!(f.stopped, "{kind:?}");
            assert_eq!(f.title, "cuiNotInstalled");
            assert_eq!(f.cause, "cuiMsiDeclinedBody");
            assert_eq!(f.todo, "");
            assert_eq!(f.state, None);
            assert_eq!(f.buttons, Buttons::CloseRetry);
            assert_eq!(f.exit, 1602);
            assert!(!f.reopen);
        }
        assert_eq!(
            fi("msi-uninstall-failed", Kind::Passive, false, "none").exit,
            1603
        );
    }

    #[test]
    fn copy_stage_cancel_rule() {
        // 결정 35: 복사는 되돌릴 수 있어 [취소](설치 창), 업데이트 창은 단추 없음(결정 8). 누른 뒤·되돌림 끝 지점
        // 뒤에는 단추를 치운다. 다른 단계는 예전 규칙 그대로
        assert!(cancel_allowed("copy", Kind::Install, false, false, false));
        assert!(!cancel_allowed("copy", Kind::Passive, false, false, false));
        assert!(!cancel_allowed("copy", Kind::Install, false, true, false));
        assert!(!cancel_allowed("copy", Kind::Install, false, false, true));
        // 옛 MSI 이전: msi 단계가 옛 앱을 이미 지웠으니 복사 단계에 [취소]가 없다(되돌릴 수 없음, v18 리뷰)
        assert!(!cancel_allowed("copy", Kind::Install, true, false, false));
        assert!(!cancel_allowed("copy", Kind::Passive, true, false, false));
        // WebView2 단계는 msi 단계보다 앞이라 이전 여부와 상관없다
        assert!(cancel_allowed(
            "wv2-get",
            Kind::Passive,
            false,
            false,
            false
        ));
        assert!(cancel_allowed("wv2-get", Kind::Install, true, false, false));
        assert!(cancel_allowed(
            "wv2-install",
            Kind::Install,
            false,
            false,
            false
        ));
        assert!(cancel_allowed(
            "wv2-install",
            Kind::Install,
            true,
            false,
            false
        ));
        assert!(!cancel_allowed(
            "wv2-install",
            Kind::Passive,
            false,
            false,
            false
        ));
        for s in [
            "close-app",
            "msi",
            "shortcut",
            "finish",
            "un-files",
            "un-data",
            "",
        ] {
            assert!(
                !cancel_allowed(s, Kind::Install, false, false, false),
                "{s}"
            );
        }
    }

    #[test]
    fn bar_freezes_while_cancelling_copy() {
        // 복사 단계 [취소] 뒤 '취소하는 중'에는 막대를 세운다(v19 리뷰 progress/copy-cancel/bar-advances-while-cancelling)
        assert!(cancelling_copy("copy", "copy", Kind::Install, true, false));
        // 누르지 않았으면, 끝났으면, 업데이트 창이면, 단계가 바뀌었으면 평소대로 실제 값을 따른다
        assert!(!cancelling_copy(
            "copy",
            "copy",
            Kind::Install,
            false,
            false
        ));
        assert!(!cancelling_copy("copy", "copy", Kind::Install, true, true));
        assert!(!cancelling_copy("copy", "copy", Kind::Passive, true, false));
        assert!(!cancelling_copy(
            "copy",
            "wv2-get",
            Kind::Install,
            true,
            false
        ));
        assert!(!cancelling_copy(
            "wv2-get",
            "wv2-get",
            Kind::Install,
            true,
            false
        ));
    }

    #[test]
    fn cancel_point_closes_or_takes_cancel() {
        // 같은 잠금 안의 판정: 지점 전에 누르면 되돌리고, 지점 뒤에 누른 것은 받지 않는다
        let reset = || {
            let mut sh = SHARED.lock().unwrap();
            sh.cancel = false;
            sh.cancel_closed = false;
        };
        reset();
        assert!(!cancel_point());
        request_cancel();
        assert!(!SHARED.lock().unwrap().cancel, "지점 뒤의 [취소]를 받았다");
        reset();
        request_cancel();
        assert!(cancel_point());
        reset();
        sys::CANCEL.store(false, Ordering::SeqCst);
    }

    #[test]
    fn copy_cancel_returns_to_previous_state() {
        // v18 리뷰: 복사 단계 [취소]는 이전 상태로 돌아갈 때만 둔다. 옛 MSI 이전(WixMode)은 되돌림 끝 지점을 부르지
        // 않고(단추도 없다, cancel_allowed의 msi_done), 취소 결과는 이번 실행이 닫은 앱을 다시 연다
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
        let nsi = std::fs::read_to_string(format!("{dir}/installer.nsi")).expect("installer.nsi");
        let nsh =
            std::fs::read_to_string(format!("{dir}/installer-ui.nsh")).expect("installer-ui.nsh");
        let cp = nsi.find("cui::CancelPoint").unwrap();
        let cond = &nsi[nsi[..cp].rfind("${If} $CUI_Err == \"\"").unwrap()..cp];
        assert!(cond.contains("${AndIf} $WixMode <> 1"), "{cond}");
        assert!(cond.contains("${AndIf} $PassiveMode <> 1"), "{cond}");
        // 진행 계획의 msi 단계 = WixMode(플러그인이 이것으로 msi_done을 안다)
        assert!(nsh.contains("${If} $WixMode = 1\n      StrCpy $1 \"$1msi:10|\""));
        // 앱 닫기 단계가 닫았을 때만 표시하고, 취소 결과가 그 표시로 다시 연다
        let close = &nsh[nsh.find("Function ${un}CUI.CloseApp").unwrap()..];
        let close = &close[..close.find("FunctionEnd").unwrap()];
        let ok = close.find("${ElseIf} $0 != \"ok\"").unwrap();
        assert!(close[ok..].contains("StrCpy $CUI_AppClosed 1"));
        let res = &nsh[nsh.find("Function CUI.Result").unwrap()..];
        let cancel = &res[res.find("${If} $CUI_Err == \"cancel\"").unwrap()..];
        let cancel = &cancel[..cancel.find("Call CUI.Quit").unwrap()];
        assert!(cancel.contains("StrCpy $CUI_Exit 1602"));
        assert!(cancel.contains("${If} $CUI_AppClosed = 1"));
        assert!(cancel.contains("Call CUI.Reopen"));
    }

    #[test]
    fn passive_msi_migration_uses_section_stage() {
        // /P 옛 MSI 이전은 템플릿 PageLeaveReinstall(창 숨김·인자 없는 msiexec·예/아니요 창)이 아니라 Section의 msi 단계
        // ('/passive /norestart', 1602 = msi-declined)로 간다(app.md 구현 중 변경 140 (바), MSI-4)
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
        let nsi = std::fs::read_to_string(format!("{dir}/installer.nsi")).expect("installer.nsi");
        let nsh =
            std::fs::read_to_string(format!("{dir}/installer-ui.nsh")).expect("installer-ui.nsh");
        let leave = &nsi[nsi.find("Function PageLeaveReinstall").unwrap()..];
        let leave = &leave[..leave.find("FunctionEnd").unwrap()];
        let wix = leave.find("${If} $WixMode = 1").unwrap();
        assert!(
            leave[wix..]
                .trim_start_matches("${If} $WixMode = 1")
                .trim_start()
                .starts_with("Goto reinst_done")
        );
        assert!(!leave.contains("CUI_FAIL \"msi-uninstall-failed\""));
        let st = nsi.find("!insertmacro CUI_STAGE msi").unwrap();
        let cond = &nsi[nsi[..st].rfind("${If} $CUI_Err == \"\"").unwrap()..st];
        assert!(cond.contains("$WixMode = 1") && !cond.contains("PassiveMode"));
        let body = &nsi[st..st + nsi[st..].find("; (installer-ui.nsh) 진행 시작 때").unwrap()];
        assert!(body.contains("'$R1 /passive /norestart'"));
        assert!(body.contains("StrCpy $CUI_Err \"msi-declined\""));
        assert!(body.contains("$0 <> 3010"));
        // 진행 계획에도 passive의 msi 단계가 있다
        let lines: Vec<&str> = nsh.lines().collect();
        let i = lines
            .iter()
            .position(|l| l.contains("StrCpy $1 \"$1msi:10|\""))
            .unwrap();
        assert!(
            lines[i - 1].contains("${If} $WixMode = 1"),
            "{}",
            lines[i - 1]
        );
        // 복사 단계의 되돌림 끝 지점은 되돌리기 앞, Commit 앞
        let cp = nsi.find("cui::CancelPoint").unwrap();
        assert!(cp < nsi.find("cui::Restore").unwrap());
        assert!(cp < nsi.find("cui::Commit").unwrap());
    }

    #[test]
    fn webview2_stop_is_user_cancel_with_retry() {
        // [중지](결정 35): 사용자가 멈춘 결과라 옛 MSI 제거 거절과 같은 중립 화면이다. 제목은 '…하지 않았어요',
        // [닫기]가 주 단추·[다시 시도]가 보조, 할 일은 '잠시 뒤'가 아니다. 종료 코드는 사용자 취소 1602.
        // 시간 상한은 일반 실패 1603
        let f = fi("webview2-install-stopped", Kind::Install, false, "none");
        assert!(f.stopped);
        assert_eq!(f.title, "cuiNotInstalled");
        assert_eq!(f.buttons, Buttons::CloseRetry);
        assert_eq!(f.cause, "cuiCauseWv2Stopped");
        assert_eq!(f.todo, "cuiWv2StoppedBody");
        assert_eq!(f.exit, 1602);
        let f = fi("webview2-install-stopped", Kind::Install, true, "none");
        assert_eq!(f.title, "cuiNotUpdated");
        assert_eq!(f.todo, "cuiWv2StoppedBodyUpdate");
        for c in [
            "webview2-install-failed",
            "webview2-install-timeout",
            "unknown",
        ] {
            assert!(!fi(c, Kind::Install, false, "none").stopped, "{c}");
        }
        let f = fi("webview2-install-timeout", Kind::Install, false, "none");
        assert_eq!(f.cause, "cuiCauseWv2Timeout");
        assert_eq!(f.todo, "cuiDoCheckInternet");
        assert_eq!(f.exit, 1603);
    }

    #[test]
    fn nothing_state_is_true_after_webview2_install() {
        // WebView2를 이번에 설치한 뒤 앱 파일을 쓰기 전에 실패하면 '아무것도 설치하지 않았어요'는 거짓이다
        let with = |code: &str, wv2_done: bool| {
            failure_for(&FailInput {
                code: code.into(),
                kind: Kind::Install,
                fixed: false,
                update: false,
                rollback: "none".into(),
                win11: true,
                wv2_done,
                restart: false,
            })
            .state
        };
        for c in [
            "msi-uninstall-failed",
            "msi-busy",
            "app-close-failed",
            "unknown",
        ] {
            assert_ne!(with(c, true), Some("cuiStateNothing"), "{c}");
        }
        assert_eq!(with("msi-busy", true), Some("cuiStateWv2Only"));
        assert_eq!(with("msi-busy", false), Some("cuiStateNothing"));
    }

    #[test]
    fn exit_codes() {
        assert_eq!(fi("disk-full", Kind::Install, false, "ok").exit, 112);
        assert_eq!(
            fi("no-write-permission", Kind::Install, false, "ok").exit,
            5
        );
        assert_eq!(fi("file-locked", Kind::Install, false, "ok").exit, 32);
        // 같은 원인은 설치·제거가 같은 할 일
        assert_eq!(
            fi("file-locked", Kind::Install, false, "ok").todo,
            fi("file-locked", Kind::Uninstall, true, "none").todo
        );
        assert_eq!(fi("msi-busy", Kind::Install, false, "none").exit, 1618);
        assert_eq!(fi("unknown", Kind::Install, false, "ok").exit, 1603);
    }

    #[test]
    fn uninstall_table() {
        let f = fi("file-locked", Kind::Uninstall, true, "partial");
        assert_eq!(f.state, Some("cuiStatePartial"));
        assert_eq!(f.todo, "cuiDoCloseOther");
        assert_eq!(f.title, "cuiUnFailed");
    }
}
