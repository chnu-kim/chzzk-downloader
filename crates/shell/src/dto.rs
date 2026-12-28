//! 프런트로 가는 타입(docs/design/app.md §5). 모두 `ts-rs`로 `app/src/lib/bindings`에 TS 정의를 만든다.
//!
//! - 키는 camelCase. tag 붙은 enum은 `rename_all_fields`도 붙인다(core.md 구현 중 변경 7의 함정).
//! - 숫자만 보낸다. 문자열 포맷("약 5.1 GB")은 프런트(`format/*`)가 한다.
//! - 서명 URL·쿠키 값은 어떤 DTO에도 없다.
//! - 코어 타입(`ContentRef`·`PlaybackKind`·`Phase`)은 코어 직렬화를 그대로 쓰고, ts-rs를 코어에 넣지 않으려고
//!   같은 serde 속성을 가진 셸 미러(`*Ts`)를 `#[ts(as = "...")]`로 붙인다. 미러는 TS 모양을 적는 데만 쓰며,
//!   미러마다 `_` arm 없는 `From<코어>`가 있어 코어에 변형이 늘면 셸 컴파일이 깨진다. `tests/dto_json.rs`는
//!   이 변환을 거쳐 코어 직렬화와 미러 직렬화가 같은지 검사한다.
//! - 코어 구조체를 옮기는 `From`(`Progress`·`ContentMeta`·`Quality`)은 `..` 없이 구조 분해한다. 코어에 필드가
//!   늘면 컴파일이 깨져, 그 필드를 경계 너머로 보낼지 정하게 한다.

use chzzk_core::{
    ContentKind, ContentMeta, ContentRef, DuplicatePolicy, Guide, LegacyImport, Phase, Platform,
    PlaybackKind, Progress, Quality, RecentKind, RecentVod, Resolved, TextScale, Theme, TimeRange,
    naming::{FileNameTemplate, default_filename, render_filename, suggested_stem},
};
use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

use crate::auth::{
    AuthPhase, AuthReason, AuthStatus, DelegatedChannel, EditorStatus, InviteResponse, MeResponse,
};
use crate::chat::{ChatStateDto, SubtitleFormatTs};
use crate::error::AppError;
use crate::library::{LibraryRecord, LiveInfo, Origin};
use crate::library_files::drive_of;
use chzzk_core::chat::SubtitleFormat;

// ---------------------------------------------------------------------------
// 코어 타입의 TS 모양
// ---------------------------------------------------------------------------

/// 작업 id. `jobs.json`의 `nextId`로 단조 증가한다. JSON·TS에서는 숫자다(2^53 미만 전제).
/// serde newtype이라 JSON에서는 감싸지 않은 숫자다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
pub struct JobId(pub u64);

/// `chzzk_core::PlaybackKind`의 TS 모양.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "PlaybackKind")]
pub enum PlaybackKindTs {
    Progressive,
    LiveRewindHls,
    /// 진행 중인 생방송
    Live,
}

/// `chzzk_core::ContentRef`의 TS 모양.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(rename = "ContentRef")]
pub enum ContentRefTs {
    Video { video_no: u64 },
    Clip { clip_id: String },
    Live { channel_id: String },
}

/// `chzzk_core::Phase`의 TS 모양.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "Phase")]
pub enum PhaseTs {
    Resolving,
    Downloading,
    Reresolving,
    Finalizing,
    /// 연결이 끊겨 기다리는 중(phase이지 작업 상태가 아니다, platform §15.2)
    WaitingNetwork,
}

impl From<PlaybackKind> for PlaybackKindTs {
    /// 빠짐없는 match. 코어에 방식이 늘면 여기서 컴파일이 깨진다.
    fn from(k: PlaybackKind) -> Self {
        match k {
            PlaybackKind::Progressive => PlaybackKindTs::Progressive,
            PlaybackKind::LiveRewindHls => PlaybackKindTs::LiveRewindHls,
            PlaybackKind::Live => PlaybackKindTs::Live,
        }
    }
}

impl From<&ContentRef> for ContentRefTs {
    /// 빠짐없는 match. 코어에 컨텐츠 종류가 늘면 여기서 컴파일이 깨진다.
    fn from(c: &ContentRef) -> Self {
        match c {
            ContentRef::Video { video_no } => ContentRefTs::Video {
                video_no: *video_no,
            },
            ContentRef::Clip { clip_id } => ContentRefTs::Clip {
                clip_id: clip_id.clone(),
            },
            ContentRef::Live { channel_id } => ContentRefTs::Live {
                channel_id: channel_id.clone(),
            },
        }
    }
}

/// `chzzk_core::TextScale`의 TS 모양(값 = `data-text-scale`, `default`는 속성 없음).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "kebab-case")]
#[ts(rename = "TextScale")]
pub enum TextScaleTs {
    Default,
    Large,
    XLarge,
}

impl From<TextScale> for TextScaleTs {
    /// 빠짐없는 match. 코어에 단계가 늘면 여기서 컴파일이 깨진다.
    fn from(t: TextScale) -> Self {
        match t {
            TextScale::Default => TextScaleTs::Default,
            TextScale::Large => TextScaleTs::Large,
            TextScale::XLarge => TextScaleTs::XLarge,
        }
    }
}

/// `chzzk_core::Theme`의 TS 모양.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "Theme")]
pub enum ThemeTs {
    System,
    Light,
    Dark,
}

impl From<Theme> for ThemeTs {
    /// 빠짐없는 match.
    fn from(t: Theme) -> Self {
        match t {
            Theme::System => ThemeTs::System,
            Theme::Light => ThemeTs::Light,
            Theme::Dark => ThemeTs::Dark,
        }
    }
}

/// `chzzk_core::RecentKind`의 TS 모양(프런트 배지 `vod`·`rewind`·`clip`과 같은 이름).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "RecentKind")]
pub enum RecentKindTs {
    Vod,
    Rewind,
    Clip,
}

impl From<RecentKind> for RecentKindTs {
    /// 빠짐없는 match.
    fn from(k: RecentKind) -> Self {
        match k {
            RecentKind::Vod => RecentKindTs::Vod,
            RecentKind::Rewind => RecentKindTs::Rewind,
            RecentKind::Clip => RecentKindTs::Clip,
        }
    }
}

/// 앱이 도는 OS(system/platform.md §20). 프런트는 `navigator`를 읽지 않고 이 값으로 분기한다(design-lint DX5).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(rename = "Os")]
pub enum OsDto {
    Macos,
    Windows,
    Linux,
}

impl From<Platform> for OsDto {
    fn from(p: Platform) -> Self {
        match p {
            Platform::MacOs => OsDto::Macos,
            Platform::Windows => OsDto::Windows,
            Platform::Linux => OsDto::Linux,
        }
    }
}

/// 미리보기 재생 방식(preview.md §5.4). mp4는 `<video>`가 바로, hls는 hls.js가 읽는다(PV-5·PV-6).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum WatchKindDto {
    Mp4,
    Hls,
}

/// `watch_open` 결과. 서명 주소는 없다: 불투명 세션 ID와 `watch:` 주소뿐이다(preview.md §3).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WatchOpenDto {
    /// 128비트 난수의 hex 32자. 주소를 만드는 열쇠라 로그에는 앞 4자만 남긴다
    pub id: String,
    pub kind: WatchKindDto,
    /// `<video>`가 읽을 scheme 주소
    pub src: String,
}

/// `open_web_page`가 여는 Worker 페이지(로그인 서버 주소 아래 고정 경로, system/patterns.md §13·§14.4).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum WebPage {
    /// `/privacy` 개인정보 처리방침
    Privacy,
    /// `/licenses` 오픈소스 라이선스
    Licenses,
    /// `/help` 도움말(macOS 도움말 메뉴, platform §7.1)
    Help,
}

/// 도움말 주제 id(`help/ids.json`의 `ids`, D51 "앵커 id는 추가만"). Worker `/help`가 주제마다 `h2 id`로 달아
/// `open_web_page(help, anchor)`가 `/help#<id>`로 연다(오류 L2 링크, app.md 구현 중 변경 84).
/// 닫힌 집합이라 모르는 id는 역직렬화에서 거부된다. `ids.json`과 같은지는 `tests/dto_json.rs`가 본다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum HelpId {
    Cookie,
    DiskFull,
    InstallMac,
    InstallWindows,
    LoginBrowser,
    Report,
    WindowsOldApp,
    Editors,
    LoginDenied,
    Cli,
    /// 키보드 단축키 절(DC-08 ②). 앱이 링크하지 않아도 `ids.json`과 같은 닫힌 집합이다
    Shortcuts,
    /// 웹 구성요소(엔진) 오래됨(UI 개편 DC-66 ①): 엔진 경고 배너의 도움말 링크
    Engine,
    /// 암호화(보호된) VOD(설계 §11 지원 안 함): `encrypted` 오류의 도움말 링크(#344)
    Encrypted,
    /// 맡은 채널의 생방송(L-D1): `notOwnContent` + 맡은 채널 생방송 갈래의 도움말 링크(#344)
    DelegatedLive,
}

impl HelpId {
    /// 모든 주제(`ids.json` 대조용)
    pub const ALL: [HelpId; 14] = [
        HelpId::Cookie,
        HelpId::DiskFull,
        HelpId::InstallMac,
        HelpId::InstallWindows,
        HelpId::LoginBrowser,
        HelpId::Report,
        HelpId::WindowsOldApp,
        HelpId::Editors,
        HelpId::LoginDenied,
        HelpId::Cli,
        HelpId::Shortcuts,
        HelpId::Engine,
        HelpId::Encrypted,
        HelpId::DelegatedLive,
    ];

    /// 앵커 글자(= serde 값). 주소의 `#` 뒤에 그대로 붙는다
    pub fn as_str(self) -> &'static str {
        match self {
            HelpId::Cookie => "cookie",
            HelpId::DiskFull => "disk-full",
            HelpId::InstallMac => "install-mac",
            HelpId::InstallWindows => "install-windows",
            HelpId::LoginBrowser => "login-browser",
            HelpId::Report => "report",
            HelpId::WindowsOldApp => "windows-old-app",
            HelpId::Editors => "editors",
            HelpId::LoginDenied => "login-denied",
            HelpId::Cli => "cli",
            HelpId::Shortcuts => "shortcuts",
            HelpId::Engine => "engine",
            HelpId::Encrypted => "encrypted",
            HelpId::DelegatedLive => "delegated-live",
        }
    }
}

impl From<Phase> for PhaseTs {
    /// 빠짐없는 match. 코어에 단계가 늘면 여기서 컴파일이 깨진다.
    fn from(p: Phase) -> Self {
        match p {
            Phase::Resolving => PhaseTs::Resolving,
            Phase::Downloading => PhaseTs::Downloading,
            Phase::Reresolving => PhaseTs::Reresolving,
            Phase::WaitingNetwork => PhaseTs::WaitingNetwork,
            Phase::Finalizing => PhaseTs::Finalizing,
        }
    }
}

/// 컨텐츠 종류. 코어 `ContentKind`는 `"Video"`로 직렬화되므로 §5대로 `"video"`가 되게 셸이 옮긴다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "ContentKind")]
pub enum ContentKindDto {
    Video,
    Clip,
    Live,
}

impl From<ContentKind> for ContentKindDto {
    fn from(k: ContentKind) -> Self {
        match k {
            ContentKind::Video => ContentKindDto::Video,
            ContentKind::Clip => ContentKindDto::Clip,
            ContentKind::Live => ContentKindDto::Live,
        }
    }
}

// ---------------------------------------------------------------------------
// 앱 정보·설정
// ---------------------------------------------------------------------------

/// `app_info` 결과.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub core_version: String,
    pub config_dir: String,
    pub data_dir: String,
    pub log_dir: String,
    pub default_download_folder: String,
    pub features: Features,
    /// 앱이 도는 OS(Windows 고정 데이터·단축키 표기·[Finder에서 보기] 분기)
    pub platform: OsDto,
    /// OS 버전(진단 정보, DC-F3.5). Windows `10.0.26100`·macOS `15.1.0`·Linux `ubuntu 22.04` 꼴,
    /// ASCII 인쇄 문자·64자. 얻지 못하면 null
    pub os_version: Option<String>,
    /// CPU 구조(`std::env::consts::ARCH`, 같은 정제)
    pub arch: String,
    /// 웹뷰 엔진 버전(Tauri `webview_version()`, 시작 때 한 번 넣는다, 같은 정제). 얻지 못하면 null
    pub webview_version: Option<String>,
    /// 저장된 글자 크기. `get_settings`는 로그인 뒤에만 부를 수 있어 로그인 화면도 따르도록 여기에도 싣는다
    #[ts(as = "TextScaleTs")]
    pub text_scale: TextScale,
    /// 저장된 모양(위와 같은 이유)
    #[ts(as = "ThemeTs")]
    pub theme: Theme,
    /// 첫 실행에 옛 설정을 찾았을 때 한 번(D3)
    pub legacy_candidate: Option<LegacyCandidate>,
    /// 크래시 보고 자동 보내기 유효 여부(f2 DC-F2.5: 켜짐 + 지금 고지 판에 동의). 설정 스위치는 이 값을 읽고
    /// `resolve_crash_report`로만 바꾼다(두 설정 키는 `SettingsDto`·`SettingsPatch`에 없다)
    pub crash_report_auto: bool,
    /// 남아 있는 크래시 기록(f1 [사양 보충 S-1], 7일·확인과 무관). B6 배너·설정 › 정보 흔적 줄·보고 크래시 줄이 읽는다.
    /// 이 OS의 B6 켬 표지가 꺼져 있으면(실기 전, DC-F1.3) 기록이 있어도 null이다(앱 설계 구현 중 변경 170·171)
    pub crash_notice: Option<CrashNoticeDto>,
    /// 재시작 뒤 자동 이어받기 시도가 아직 끝나지 않았다(UI 개편 DC-33 ⑥). 참이면 프런트는 `auto-resume-settled` 이벤트를
    /// 받을 때까지 B1 배너를 그리지 않는다(`App::auto_resume_settling`)
    pub auto_resume_settling: bool,
}

/// 크래시 기록 중 프런트에 싣는 것(f1 [사양 보충 S-1]): 종류·시각·정규화 위치·확인·송신 상태. 경로·payload·실행 ID 없음.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CrashNoticeDto {
    /// 종류·시각·위치(셸 기록 `crash_record.json`과 같은 필드 이름, C-f1-9)
    pub crash: CrashExitDto,
    /// 사용자가 B6 [×]로 확인했다(DC-F1.5). 참이면 B6는 다시 보이지 않고 흔적 줄은 남는다
    pub acknowledged: bool,
    pub send: CrashSendDto,
    /// 자동 보내기가 켜져 있으면 이 기록을 자동 규칙으로 보낸다(또는 다음 실행에 다시 보낸다): 건별 선택·철회로 빠지지 않았고,
    /// 미정이거나 실패가 상한 아래이며, 이 빌드·OS가 보낼 수 있다(Worker 있음, 보고를 만들 수 있는 OS).
    /// 자동 보내기 설정 자체는 보지 않는다(`AppInfo.crashReportAuto`와 함께 B6 본문 갈래를 고른다, 앱 설계 구현 중 변경 171)
    pub auto_eligible: bool,
}

/// 크래시 종류와 시각(unix 초). 필드 이름은 `kind`가 아니다(DC-F1.6, C-f1-9).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "exit",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum CrashExitDto {
    Panic {
        panicked_at: u64,
        location: Option<String>,
    },
    Unknown {
        detected_at: u64,
    },
}

/// f2 송신 상태(DC-F1.11). 실패 횟수는 화면이 쓰지 않아 싣지 않는다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum CrashSendDto {
    Pending,
    Sent,
    Declined,
    Failed,
}

impl CrashNoticeDto {
    /// 기록을 프런트 모양으로. `auto_eligible`은 송신기가 정한다([`CrashNoticeDto::auto_eligible`])
    pub fn from_record(r: &crate::crash::CrashRecord, auto_eligible: bool) -> Self {
        use crate::crash::{CrashExit, SendState};
        let crash = match &r.exit {
            CrashExit::Panic {
                panicked_at,
                location,
            } => CrashExitDto::Panic {
                panicked_at: *panicked_at,
                location: location.clone(),
            },
            CrashExit::Unknown { detected_at } => CrashExitDto::Unknown {
                detected_at: *detected_at,
            },
        };
        let send = match r.send {
            SendState::Pending => CrashSendDto::Pending,
            SendState::Sent => CrashSendDto::Sent,
            SendState::Declined => CrashSendDto::Declined,
            SendState::Failed(_) => CrashSendDto::Failed,
        };
        CrashNoticeDto {
            crash,
            acknowledged: r.acknowledged,
            send,
            auto_eligible,
        }
    }
}

/// `resolve_crash_report` 입력(f2 D10 결과·설정 스위치 끔, DC-F2.4·F2.5, [사양 보충 S-5b]).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CrashReportDecision {
    /// D10 "이번 건" 판(B6에서 연 것). `send`가 거짓이면 [보내지 않기]·Esc(안 보냄). `auto_future`는
    /// "앞으로 자동으로 보내기" 확인란(보낼 때만 본다)
    Once { send: bool, auto_future: bool },
    /// D10 "자동 보내기" 판(설정 스위치를 켜서 연 것). [보내기]면 자동 동의, 아니면 변화 없음
    Auto { send: bool },
    /// 설정 스위치 끔(철회, 대화상자 없음)
    Off,
}

/// `resolve_crash_report` 결과.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CrashReportResolved {
    /// 처리 뒤 자동 보내기 유효 여부(`AppInfo.crashReportAuto`와 같은 값)
    pub crash_report_auto: bool,
}

/// 기능 플래그. 프런트는 이 값으로만 분기한다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Features {
    /// 로그인(Worker 주소가 있는 빌드). 릴리스는 늘 true(build.rs가 주소 없이는 막는다)
    pub auth: bool,
    /// 크래시 보고 송신(자동 보내기 스위치·보낼 내용 펼침). 이 OS의 B6 켬 표지(`crash::crash_notice_enabled`)와 같은 값이다.
    /// 꺼진 OS에서는 스위치를 켜도 보내지 않으므로 그리지 않는다(app.md 구현 중 변경 654)
    pub crash_report: bool,
}

/// 첫 실행에 찾은 옛 설정 폴더(적용 전).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LegacyCandidate {
    pub dir: String,
    pub recent_count: u32,
    pub has_cookies: bool,
    /// 옛 쿠키가 있지만 옛 설정의 '성인 컨텐츠'가 꺼져 있어 가져오면 사용이 꺼진 채 들어온다.
    /// 매핑은 core.md 결정 그대로이고 안내용 읽기 전용 표시다(app.md 구현 중 변경 130).
    pub cookies_off: bool,
}

/// `import_legacy` 적용 결과. 쿠키 값은 없다.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LegacyImportDto {
    pub recent_count: u32,
    pub has_cookies: bool,
    pub warnings: Vec<String>,
}

impl From<&LegacyImport> for LegacyImportDto {
    fn from(l: &LegacyImport) -> Self {
        LegacyImportDto {
            // 최근 영상은 옮기지 않는다
            recent_count: 0,
            has_cookies: l.cookies.is_some(),
            warnings: l.warnings.clone(),
        }
    }
}

fn count_u32(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// `UserSettings` 미러. 쿠키 값은 없다(`naverCookiesSaved`만).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SettingsDto {
    pub download_folder: Option<String>,
    /// `download_folder`가 없으면 기본 폴더
    pub effective_download_folder: String,
    pub use_naver_cookies: bool,
    pub naver_cookies_saved: bool,
    pub last_quality_label: Option<String>,
    pub last_url: Option<String>,
    pub recent_vods: Vec<RecentVodDto>,
    pub segment_concurrency: u8,
    /// 동시 다운로드 수(1~3, 기본 2). §16
    pub max_parallel_downloads: u8,
    /// 재시작 후 멈춘 작업을 자동으로 이어받는다(기본 꺼짐). §16
    pub auto_resume_interrupted: bool,
    pub imported_from: Option<String>,
    /// 앱 안 글자 크기(기본 `default`)
    #[ts(as = "TextScaleTs")]
    pub text_scale: TextScale,
    /// 모양(기본 `system`). Linux에서만 설정 화면에 보인다
    #[ts(as = "ThemeTs")]
    pub theme: Theme,
    /// 받는 동안 잠들지 않게 한다(기본 켜짐, platform §10)
    pub keep_awake: bool,
    /// 받은 mp4에 제목·채널·날짜·원본 주소와 표지를 넣는다(기본 켜짐, mp4-metadata.md §9). 작업을 추가할 때 값이 고정된다
    pub embed_metadata: bool,
    /// 영상과 함께 채팅도 받기(기본 꺼짐, 마지막 선택, chat.md §4.4)
    pub save_chat: bool,
    /// 채팅 자막 형식(기본 [잠정] U2 결정 대기 `ass`)
    #[ts(as = "SubtitleFormatTs")]
    pub chat_subtitle: SubtitleFormat,
    /// 파일 이름 규칙(템플릿). `null`이면 기본 규칙이다(입력칸에는 `DEFAULT_TEMPLATE`을 보인다)
    pub file_name_template: Option<String>,
    /// 전체 합계 받기 속도 상한(바이트/초). `null` = 제한 없음(기본). 생방송 녹화는 제외(rate-limit.md)
    pub total_rate_limit: Option<u64>,
    /// 작업마다 받기 속도 상한(바이트/초). `null` = 제한 없음(기본)
    pub job_rate_limit: Option<u64>,
    /// 완료 OS 알림(앱이 앞에 없을 때, 기본 켜짐, f4 DC-F4.1)
    pub notify_completed: bool,
    /// 문제 OS 알림(실패 + 받기 멈춤, 기본 켜짐, f4 DC-F4.1)
    pub notify_problems: bool,
    /// 받을 때마다 저장 폴더 묻기(기본 꺼짐, f5 DC-F5.7)
    pub ask_download_folder: bool,
    /// 묻기 창에서 마지막으로 고른 폴더(f5 DC-F5.5 시작 폴더 (나)). 기본 저장 폴더가 바뀌면 `null`이 된다.
    /// 진단 본문에는 싣지 않는다(DC-F5.9)
    pub last_ask_folder: Option<String>,
    /// 시간대별 속도 제한(f7 DC-F7.2). 끈 상태에서도 값이 남는다
    pub rate_window: RateWindowDto,
    /// 처음 안내 카드를 어느 말로 띄울지(`done` = 띄우지 않는다)
    pub guide: GuideState,
    /// 닉네임 말풍선을 이미 봤다
    pub guide_tip_seen: bool,
}

/// 처음 안내 카드의 상태.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum GuideState {
    /// 처음 설치했다
    Installed,
    /// 이 안내가 없던 버전에서 올라왔다
    Updated,
    /// 답했다. 다시 띄우지 않는다
    Done,
}

impl From<Guide> for GuideState {
    fn from(g: Guide) -> Self {
        match g {
            Guide::Installed => GuideState::Installed,
            Guide::Updated => GuideState::Updated,
            Guide::Done => GuideState::Done,
        }
    }
}

/// `SettingsPatch.guide`가 받는 값. 답한 것을 되돌리는 값은 없다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum GuideAnswer {
    Done,
}

/// 시간대별 속도 제한(코어 `RateWindow` 미러, f7 DC-F7.2·F7.3). 시각은 자정부터 분(현지 시각)이고 `[start, end)`,
/// `start > end`는 자정을 넘는 구간이다. 진단 본문에는 `enabled`·`totalRateLimit`만 싣는다(DC-F7.14)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RateWindowDto {
    pub enabled: bool,
    /// 시작(자정부터 분, 포함, 0~1439)
    pub start: u16,
    /// 끝(자정부터 분, 제외, 0~1439). `start`와 같을 수 없다
    pub end: u16,
    /// 시간대 안 전체 합계 상한(바이트/초). `null` = 제한 없음
    pub total_rate_limit: Option<u64>,
}

impl From<&chzzk_core::RateWindow> for RateWindowDto {
    fn from(w: &chzzk_core::RateWindow) -> Self {
        RateWindowDto {
            enabled: w.enabled,
            start: w.start,
            end: w.end,
            total_rate_limit: w.total_rate_limit,
        }
    }
}

/// `SettingsPatch.rateWindow`. 없는 키는 바꾸지 않는다. 시각이 0~1439 밖이거나 바꾼 뒤 시작과 끝이 같으면
/// `invalidInput`이다(화면은 상대 값과 같은 선택지를 막는다, DC-F7.2)
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RateWindowPatch {
    #[serde(default)]
    #[ts(optional)]
    pub enabled: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub start: Option<u16>,
    #[serde(default)]
    #[ts(optional)]
    pub end: Option<u16>,
    /// 키 없음 = 그대로, `null` = 제한 없음, 수 = 그 값(`total_rate_limit`과 같은 규칙)
    #[serde(default)]
    #[ts(as = "Option<Option<u64>>", optional)]
    pub total_rate_limit: Nullable<u64>,
}

/// 최근 VOD 한 항목.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RecentVodDto {
    pub url: String,
    pub title: String,
    /// 종류(옛 항목은 없다)
    #[ts(as = "Option<RecentKindTs>")]
    pub kind: Option<RecentKind>,
    /// 방송·공개 날짜(API 문자열 그대로, 프런트 format이 읽는다). 옛 항목은 없다
    pub date: Option<String>,
}

impl From<&RecentVod> for RecentVodDto {
    fn from(r: &RecentVod) -> Self {
        RecentVodDto {
            url: r.url.clone(),
            title: r.title.clone(),
            kind: r.kind,
            date: r.date.clone(),
        }
    }
}

/// `update_settings` 인자. 없는 키는 바꾸지 않는다.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    /// 키 없음 = 그대로, `null` = 기본 폴더로, 문자열 = 그 폴더로
    #[serde(default)]
    #[ts(as = "Option<Option<String>>", optional)]
    pub download_folder: Nullable<String>,
    #[serde(default)]
    #[ts(optional)]
    pub use_naver_cookies: Option<bool>,
    /// 1~8로 자른다
    #[serde(default)]
    #[ts(optional)]
    pub segment_concurrency: Option<u8>,
    /// 1~3으로 자른다
    #[serde(default)]
    #[ts(optional)]
    pub max_parallel_downloads: Option<u8>,
    #[serde(default)]
    #[ts(optional)]
    pub auto_resume_interrupted: Option<bool>,
    #[serde(default)]
    #[ts(as = "Option<TextScaleTs>", optional)]
    pub text_scale: Option<TextScale>,
    /// 다른 OS에서도 받아 저장한다(화면이 Linux에서만 보낸다)
    #[serde(default)]
    #[ts(as = "Option<ThemeTs>", optional)]
    pub theme: Option<Theme>,
    #[serde(default)]
    #[ts(optional)]
    pub keep_awake: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub embed_metadata: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub save_chat: Option<bool>,
    #[serde(default)]
    #[ts(as = "Option<SubtitleFormatTs>", optional)]
    pub chat_subtitle: Option<SubtitleFormat>,
    /// 키 없음 = 그대로, `null` = 기본 규칙으로, 문자열 = 그 템플릿으로(읽을 수 없으면 `invalidInput`,
    /// 기본 템플릿 문자열과 같으면 `null`로 저장한다)
    #[serde(default)]
    #[ts(as = "Option<Option<String>>", optional)]
    pub file_name_template: Nullable<String>,
    /// 키 없음 = 그대로, `null` = 제한 없음, 수 = 그 값(바이트/초). 0은 끔, 최소(`MIN_RATE_LIMIT_BPS`)보다 작은 값은 최소로 올린다
    #[serde(default)]
    #[ts(as = "Option<Option<u64>>", optional)]
    pub total_rate_limit: Nullable<u64>,
    /// 작업마다 상한. 규칙은 `total_rate_limit`과 같다
    #[serde(default)]
    #[ts(as = "Option<Option<u64>>", optional)]
    pub job_rate_limit: Nullable<u64>,
    /// 완료 OS 알림 켜고 끄기(DC-F4.1). 다음 묶음부터 적용된다(DC-F4.9)
    #[serde(default)]
    #[ts(optional)]
    pub notify_completed: Option<bool>,
    /// 문제(실패 + 받기 멈춤) OS 알림 켜고 끄기(DC-F4.1)
    #[serde(default)]
    #[ts(optional)]
    pub notify_problems: Option<bool>,
    /// 받을 때마다 저장 폴더 묻기 켜고 끄기(DC-F5.7)
    #[serde(default)]
    #[ts(optional)]
    pub ask_download_folder: Option<bool>,
    /// 키 없음 = 그대로, `null` = 비움, 문자열 = 묻기 창에서 고른 폴더(전체 경로, DC-F5.5)
    #[serde(default)]
    #[ts(as = "Option<Option<String>>", optional)]
    pub last_ask_folder: Nullable<String>,
    /// 시간대별 속도 제한 칸들(DC-F7.2). 저장 직후 합계 상한은 지금 현지 시각의 effective 값이다(DC-F7.3)
    #[serde(default)]
    #[ts(optional)]
    pub rate_window: Option<RateWindowPatch>,
    /// 최근 영상에서 이 주소의 항목을 지운다(홈 최근 목록의 [지우기], app.md 구현 중 변경 963). 없는 주소는 무동작
    #[serde(default)]
    #[ts(optional)]
    pub remove_recent: Option<String>,
    /// 처음 안내 카드에 답했다
    #[serde(default)]
    #[ts(optional)]
    pub guide: Option<GuideAnswer>,
    /// 닉네임 말풍선을 봤다. `false`는 `invalidInput`이다
    #[serde(default)]
    #[ts(type = "true", optional)]
    pub guide_tip_seen: Option<bool>,
}

/// 키 없음·`null`·값을 구분하는 패치 필드. `#[serde(default)]`와 함께 써야 키 없음이 `Keep`이 된다.
///
/// `Option<Option<T>>`는 serde가 `null`을 바깥 `None`으로 읽어 "키 없음"과 구분하지 못하고,
/// `deserialize_with`는 ts-rs가 읽지 못해 경고를 내므로 전용 타입을 둔다.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum Nullable<T> {
    /// 키 없음: 바꾸지 않는다
    #[default]
    Keep,
    /// `null`: 기본값으로 되돌린다
    Clear,
    Set(T),
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Nullable<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(match Option::<T>::deserialize(d)? {
            None => Nullable::Clear,
            Some(v) => Nullable::Set(v),
        })
    }
}

// ---------------------------------------------------------------------------
// resolve
// ---------------------------------------------------------------------------

/// `resolve` 결과. 서명 URL은 없다. `Debug`는 그림 주소를 찍지 않는다.
#[derive(Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedDto {
    /// 정규화된 입력 주소
    pub url: String,
    #[ts(as = "ContentRefTs")]
    pub content: ContentRef,
    pub meta: ContentMetaDto,
    #[ts(as = "PlaybackKindTs")]
    pub playback_kind: PlaybackKind,
    /// 원래 순서
    pub qualities: Vec<QualityDto>,
    /// `Resolved::default_quality(last_quality_label)`
    pub default_quality_index: u32,
    /// 파일 이름 규칙(기본은 `default_filename`)으로 만든 이름에서 `.mp4`를 뗀 것
    pub suggested_file_name: String,
    pub ownership: Ownership,
    /// `<img>`가 읽을 앱 전용 주소. 그림이 없으면 `null`
    pub thumb: Option<String>,
}

impl std::fmt::Debug for ResolvedDto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ResolvedDto")
            .field("url", &self.url)
            .field("content", &self.content)
            .field("meta", &self.meta)
            .field("playback_kind", &self.playback_kind)
            .field("qualities", &self.qualities)
            .field("default_quality_index", &self.default_quality_index)
            .field("suggested_file_name", &self.suggested_file_name)
            .field("ownership", &self.ownership)
            .finish_non_exhaustive()
    }
}

impl ResolvedDto {
    /// `Resolved`를 옮긴다. 화질의 서명 URL은 버린다.
    ///
    /// `template`이 없으면 기본 규칙(`default_filename`)을 그대로 쓴다.
    pub fn new(
        url: String,
        r: &Resolved,
        last_quality_label: Option<&str>,
        platform: Platform,
        template: Option<&FileNameTemplate>,
        ownership: Ownership,
    ) -> Self {
        let name = match template {
            Some(t) => render_filename(t, &r.meta, &r.content, platform),
            None => default_filename(&r.meta, platform),
        };
        // 코어가 `suggested_stem` → `output_path` 왕복을 거친 이름을 주므로, 받을 때 이름이 달라지지 않는다
        let suggested_file_name = suggested_stem(&name).to_string();
        ResolvedDto {
            url,
            content: r.content.clone(),
            meta: ContentMetaDto::from(&r.meta),
            playback_kind: r.kind(),
            qualities: r.qualities().into_iter().map(QualityDto::from).collect(),
            default_quality_index: count_u32(r.default_quality(last_quality_label)),
            suggested_file_name,
            ownership,
            thumb: None,
        }
    }
}

/// `preview_file_name_template` 결과. 읽을 수 없는 템플릿은 오류가 아니라 데이터다(입력 중 상태).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum FileNameTemplatePreview {
    /// 영상·클립·생방송 예시 이름(`.mp4` 포함, 저장 폴더 볼륨의 규칙)
    Ok {
        names: Vec<PreviewName>,
    },
    Invalid {
        error: TemplateErrorDto,
    },
}

/// 예시 이름 하나.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PreviewName {
    pub kind: ContentKindDto,
    pub name: String,
}

/// 템플릿을 거부한 이유(코어 `TemplateError`의 TS 모양). 문구는 화면 copy deck이 정한다.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TemplateErrorDto {
    pub kind: TemplateErrorKind,
    /// `unknownToken`·`duplicateToken`일 때 그 토큰 이름
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub token: Option<String>,
    /// `tooLong`일 때 길이 상한(바이트, 코어 `MAX_TEMPLATE_BYTES`). 화면 문구가 이 값을 쓴다
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub max: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum TemplateErrorKind {
    UnbalancedBrace,
    UnknownToken,
    DuplicateToken,
    PathSeparator,
    MissingTitle,
    TooLong,
}

/// `ContentMeta` 미러.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ContentMetaDto {
    pub kind: ContentKindDto,
    pub title: String,
    pub channel_name: String,
    pub channel_id: Option<String>,
    /// `"YYYY-MM-DD HH:MM:SS"`(KST)
    pub live_open_date: Option<String>,
    pub publish_date: Option<String>,
    pub adult: bool,
    pub duration_secs: Option<f64>,
}

impl From<&ContentMeta> for ContentMetaDto {
    fn from(m: &ContentMeta) -> Self {
        // `..` 없이 분해한다. 코어에 필드가 늘면 여기서 컴파일이 깨진다.
        let ContentMeta {
            kind,
            title,
            channel_name,
            channel_id,
            live_open_date,
            publish_date,
            adult,
            duration_secs,
        } = m;
        ContentMetaDto {
            kind: (*kind).into(),
            title: title.clone(),
            channel_name: channel_name.clone(),
            channel_id: channel_id.clone(),
            live_open_date: live_open_date.clone(),
            publish_date: publish_date.clone(),
            adult: *adult,
            duration_secs: *duration_secs,
        }
    }
}

/// `Quality` 미러.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct QualityDto {
    /// 선택 키(정확 일치)
    pub id: String,
    /// 표시·"마지막 화질" 기억용
    pub label: String,
    pub resolution: Option<u32>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub bandwidth: Option<u64>,
    pub frame_rate: Option<String>,
    /// 영상 없이 오디오 트랙만 받는 선택지("오디오만", 일반 VOD에 서버 오디오 트랙이 있을 때만, audio-only.md)
    pub audio_only: bool,
}

impl From<&Quality> for QualityDto {
    fn from(q: &Quality) -> Self {
        // `..` 없이 분해한다. 코어에 필드가 늘면 여기서 컴파일이 깨진다.
        let Quality {
            id,
            label,
            resolution,
            width,
            height,
            bandwidth,
            frame_rate,
            audio_only,
        } = q;
        QualityDto {
            id: id.clone(),
            label: label.clone(),
            resolution: *resolution,
            width: *width,
            height: *height,
            bandwidth: *bandwidth,
            frame_rate: frame_rate.clone(),
            audio_only: *audio_only,
        }
    }
}

/// 본인 영상 판정. 로그인을 쓰지 않는 빌드와 로그인 전은 `unchecked`.
/// `adminOverride`는 관리자가 남의 영상이나 채널을 모르는 영상을 불러온 것이다(받을 수 있다, worker.md 구현 중 변경 102).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Ownership {
    Unchecked,
    Own,
    /// 맡은 채널의 영상·클립(받을 수 있다). 생방송은 이 값이 되지 않는다
    Delegated,
    NotOwn,
    Unknown,
    AdminOverride,
}

// ---------------------------------------------------------------------------
// 출력 경로·작업 추가
// ---------------------------------------------------------------------------

/// `check_output` 결과(§6.4).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OutputCheck {
    /// sanitize + 200바이트 절단 후(확장자 제외)
    pub file_name: String,
    /// 최종 경로
    pub path: String,
    /// 저장될 이름이 입력과 달라진 원인(정리·절단·구간 접미사, 순서 고정). 비면 입력 그대로다(UI 개편 DC-41).
    /// 붙여 넣은 확장자를 뗀 것(`a.mp4` → `a`)은 원인이 아니다(저장되는 이름이 입력과 같다)
    pub name_changes: Vec<NameChange>,
    /// 완성 파일이 있다
    pub exists: bool,
    /// `exists`이거나 조건이 다른 `.part`(받다 만 녹화 포함, `partial.same_job = false`)가 있을 때 비어 있는 이름("이름 (2)")
    pub free_file_name: Option<String>,
    /// `.part`가 있다
    pub partial: Option<PartialInfo>,
    /// 같은 경로의 활성 작업
    pub duplicate_job_id: Option<JobId>,
    /// 실제로 덮어쓸 파일 이름 전부(채팅을 함께 받으면 자막 → 기록 → 영상 순, chat.md §4.4). 비면 겹치는 파일이 없다
    pub conflict_names: Vec<String>,
}

/// `check_output`이 이름을 바꾼 원인 하나(DC-41-2). 카드는 정리·절단만 이유 문장으로 보이고 구간 접미사는 보이지 않는다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum NameChange {
    /// 쓸 수 없는 글자를 바꾸거나 앞뒤 공백·끝 점을 지웠다(`sanitize_filename`)
    Cleaned,
    /// 200바이트 상한으로 뒷부분을 잘랐다
    Truncated,
    /// 구간 받기 접미사를 붙였다
    Range,
}

/// 받다 만 `.part` 정보.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PartialInfo {
    /// sidecar `committed_len`(없거나 깨졌으면 `.part` 길이)
    pub bytes: u64,
    /// 같은 컨텐츠·화질·방식의 `.part`다. 다시 받을 수 없는 생방송 녹화(`recording`)는 늘 false다
    pub same_job: bool,
    /// 다시 받을 수 없는 생방송 녹화의 `.part`다(sidecar `kind = live`). 새 요청은 이 녹화의 주인일 수 없어 `same_job`은 늘 false다.
    /// 카드는 이 이름을 쓰지 않고 `free_file_name`(번호 이름)으로 받는다(core.md 61)
    pub recording: bool,
}

/// 구간 받기의 시각 구간(ms, 반열린 `[start, end)`). 사용자가 넣은 값 그대로다.
/// `endMs = null`은 영상 길이를 모를 때의 "끝까지"이고 셸·코어에서도 `None`으로 둔다(센티널 값 없음).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TimeRangeDto {
    pub start_ms: u64,
    #[serde(default)]
    pub end_ms: Option<u64>,
}

impl From<TimeRange> for TimeRangeDto {
    fn from(r: TimeRange) -> Self {
        let TimeRange { start_ms, end_ms } = r;
        Self { start_ms, end_ms }
    }
}

impl From<TimeRangeDto> for TimeRange {
    fn from(r: TimeRangeDto) -> Self {
        let TimeRangeDto { start_ms, end_ms } = r;
        Self { start_ms, end_ms }
    }
}

/// 생방송 녹화가 끝난 이유(코어 `LiveEndReason`, core.md 65·app.md 82).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum LiveEndReason {
    Ended,
    Stopped,
    Restarted,
    Other,
}

/// 끝난 생방송 녹화의 이유와 놓친 세그먼트 수(`gaps`는 모르면 null).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LiveEndDto {
    pub reason: LiveEndReason,
    pub gaps: Option<u32>,
}

impl From<chzzk_core::LiveEnd> for LiveEndDto {
    fn from(e: chzzk_core::LiveEnd) -> Self {
        // `..` 없이 분해한다. 코어에 필드나 이유가 늘면 여기서 컴파일이 깨진다.
        let chzzk_core::LiveEnd { reason, gaps } = e;
        let reason = match reason {
            chzzk_core::LiveEndReason::Ended => LiveEndReason::Ended,
            chzzk_core::LiveEndReason::Stopped => LiveEndReason::Stopped,
            chzzk_core::LiveEndReason::Restarted => LiveEndReason::Restarted,
            chzzk_core::LiveEndReason::Other => LiveEndReason::Other,
        };
        Self { reason, gaps }
    }
}

/// `enqueue` 인자.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct EnqueueRequest {
    pub url: String,
    #[ts(as = "ContentRefTs")]
    pub content: ContentRef,
    pub title: String,
    pub channel_name: String,
    /// 웹뷰가 아는 컨텐츠 채널 ID. 로그인을 쓰는 빌드에서 셸은 이 값을 믿지 않고 검증한 값으로 덮어쓴다(worker.md 구현 중 변경 82)
    pub channel_id: Option<String>,
    pub quality_id: String,
    pub quality_label: String,
    #[ts(as = "PlaybackKindTs")]
    pub expected_kind: PlaybackKind,
    pub folder: Option<String>,
    pub file_name: String,
    /// UI는 `overwrite`만 보낸다
    pub on_existing: OnExisting,
    /// true면 첫 시작 전에 `discard_partial(output)`
    pub restart: bool,
    /// 방송·공개 날짜(`meta.liveOpenDate ?? meta.publishDate`). 최근 영상 둘째 줄에만 쓴다. 없어도 된다
    #[serde(default)]
    #[ts(optional)]
    pub content_date: Option<String>,
    /// 구간 받기(빠른 다시보기만). 없으면 전체. 셸은 시작 < 끝과 방식만 검사한다(길이는 모른다, range.md §4.1)
    #[serde(default)]
    #[ts(optional = nullable)]
    pub range: Option<TimeRangeDto>,
    /// 영상이 끝난 뒤 채팅도 받는다(chat.md §4.4). 영상(Video) 전체 받기에만 쓸 수 있고, 클립·생방송·구간이면 `invalidInput`.
    /// 자막 형식은 받기 시점의 설정 `chatSubtitle`이고 `onExisting`은 영상과 채팅에 함께 적용한다
    #[serde(default)]
    #[ts(as = "Option<bool>", optional)]
    pub save_chat: bool,
    /// 예약 받기(f7 DC-F7.1·F7.14): 이 시각(UTC unix 초)이 될 때까지 시작하지 않는다. 없으면 바로 줄 선다.
    /// 시각이 지나 있으면 다음 1초 틱이 유예 판정(DC-F7.7)으로 가른다
    #[serde(default)]
    #[ts(optional = nullable)]
    pub scheduled_at: Option<u64>,
}

/// 완성 파일이 이미 있을 때.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum OnExisting {
    Overwrite,
    Skip,
}

impl From<OnExisting> for DuplicatePolicy {
    fn from(o: OnExisting) -> Self {
        match o {
            OnExisting::Overwrite => DuplicatePolicy::Overwrite,
            OnExisting::Skip => DuplicatePolicy::Skip,
        }
    }
}

// ---------------------------------------------------------------------------
// 작업·진행률·이벤트
// ---------------------------------------------------------------------------

/// 작업 상태(§6.3).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum JobStatus {
    Queued,
    Running,
    Pausing,
    Paused,
    Interrupted,
    Completed,
    Skipped,
    Failed,
}

impl JobStatus {
    /// 같은 경로 중복 검사에 들어가는 상태(queued·running·pausing·paused·interrupted).
    pub fn is_active(self) -> bool {
        matches!(
            self,
            JobStatus::Queued
                | JobStatus::Running
                | JobStatus::Pausing
                | JobStatus::Paused
                | JobStatus::Interrupted
        )
    }
}

/// 작업 하나.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct JobDto {
    pub id: JobId,
    pub url: String,
    pub title: String,
    pub channel_name: String,
    /// 작업의 컨텐츠 채널 ID(없으면 null). 로그인을 쓰는 빌드는 셸이 검증한 값, 쓰지 않는 빌드는 요청 값이다. 막힌 작업 안내에 쓴다
    pub channel_id: Option<String>,
    pub kind: ContentKindDto,
    #[ts(as = "PlaybackKindTs")]
    pub playback_kind: PlaybackKind,
    pub quality_label: String,
    /// 오디오만 받는 작업(화질 키가 `audio`). 저장하지 않고 `qualityId`로 계산한다(audio-only.md A10)
    pub audio_only: bool,
    pub output: String,
    pub status: JobStatus,
    /// 마지막 진행률(running·pausing·paused에서 표시)
    pub progress: Option<ProgressDto>,
    /// failed
    pub error: Option<AppError>,
    /// 작업이 멈춘 뒤 `.part`를 실제로 확인한 값(sidecar `committed_len`)
    pub partial_bytes: Option<u64>,
    /// `partialBytes`가 있을 때 그 `.part`가 채울 전체 크기(sidecar로 아는 만큼, 빠른 다시보기는 조각 수 비율 추정).
    /// 모르면 null. 재시작 뒤 진행률이 없는 멈춘 행의 막대·퍼센트가 쓴다(UI 개편 M8b, DC-55 (2))
    pub partial_total_bytes: Option<u64>,
    /// completed
    pub final_bytes: Option<u64>,
    /// completed인데 파일이 없다(reconcile)
    pub missing: bool,
    /// unix 초
    pub created_at: u64,
    pub finished_at: Option<u64>,
    /// paused·interrupted·failed로 바뀐 시각(unix 초). 그 밖 상태와 옛 레코드는 null.
    /// "멈춘 지 30일" 판단에 쓴다(`finishedAt`은 완료·건너뜀 전용이라 따로 둔다)
    pub stopped_at: Option<u64>,
    /// 구간 받기 작업의 요청 구간(사용자 입력 원값). 전체 받기는 null
    pub range: Option<TimeRangeDto>,
    /// 끝난 생방송 녹화의 이유와 놓친 조각 수(completed 생방송만, 옛 기록·VOD는 null)
    pub live_end: Option<LiveEndDto>,
    /// 채팅 함께 받기의 하위 상태(chat.md §4.1). 채팅을 고르지 않은 작업·생방송·클립은 null
    pub chat: Option<ChatStateDto>,
    /// 예약 받기의 시작 시각(UTC unix 초, f7 DC-F7.5). `queued`면 예약 대기, `paused`면 놓친 예약("예약 시각 지남").
    /// 예약이 없으면 null. 표시만 현지 시각으로 바꾼다(D49)
    pub scheduled_at: Option<u64>,
    /// 카드와 작업을 잇는 열쇠. `url` 글자를 견주지 않는다
    #[ts(as = "ContentRefTs")]
    pub content: ContentRef,
    /// 녹화한 방송의 번호. 모르거나 녹화가 아니면 null
    pub live_id: Option<u64>,
    /// `<img>`가 읽을 앱 전용 주소. 그림이 없으면 null
    pub thumb: Option<String>,
    /// 방송 시작 시각(치지직이 준 문자열 그대로, KST). 모르면 null
    pub broadcast_at: Option<String>,
    /// 녹화의 첫 조각을 받은 시각(unix 초). 녹화가 아니거나 아직이면 null
    pub recording_started_at: Option<u64>,
}

/// 웹뷰 엔진 기능 검사(platform §5, `frontend_ready`의 인자). 하나라도 false면 프런트가 경고 배너를 띄운다.
/// 키 이름은 CSS 기능 이름을 따른다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct EngineProbe {
    pub color_mix: bool,
    pub has: bool,
    pub oklch: bool,
    pub container_query: bool,
    pub inert: bool,
}

impl EngineProbe {
    /// 다섯 기능이 모두 있다
    pub fn all_ok(&self) -> bool {
        let EngineProbe {
            color_mix,
            has,
            oklch,
            container_query,
            inert,
        } = *self;
        color_mix && has && oklch && container_query && inert
    }
}

/// 코어 `Progress`를 평평하게 편 것(튜플은 JSON 배열이 되므로).
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProgressDto {
    #[ts(as = "PhaseTs")]
    pub phase: Phase,
    pub bytes: u64,
    pub total_bytes: Option<u64>,
    pub total_bytes_estimate: Option<u64>,
    pub segments_done: Option<u32>,
    pub segments_total: Option<u32>,
    pub media_secs_done: Option<f64>,
    pub media_secs_total: Option<f64>,
    pub speed_bps: Option<u64>,
    pub eta_secs: Option<u64>,
    pub resumed_from: u64,
    pub refreshes: u32,
    /// 생방송 녹화만: 지금까지 녹화한 길이(초)
    pub live_recorded_secs: Option<f64>,
    /// 생방송 녹화만: 놓친 세그먼트 수
    pub live_gaps: Option<u32>,
}

impl From<&Progress> for ProgressDto {
    fn from(p: &Progress) -> Self {
        // `..` 없이 분해한다. 코어에 필드가 늘면 여기서 컴파일이 깨진다.
        let Progress {
            phase,
            bytes,
            total_bytes,
            total_bytes_estimate,
            segments,
            media_secs,
            speed_bps,
            eta_secs,
            resumed_from,
            refreshes,
            live,
        } = p;
        ProgressDto {
            phase: *phase,
            bytes: *bytes,
            total_bytes: *total_bytes,
            total_bytes_estimate: *total_bytes_estimate,
            segments_done: segments.map(|s| s.0),
            segments_total: segments.map(|s| s.1),
            media_secs_done: media_secs.map(|m| m.0),
            media_secs_total: media_secs.map(|m| m.1),
            speed_bps: *speed_bps,
            eta_secs: *eta_secs,
            resumed_from: *resumed_from,
            refreshes: *refreshes,
            live_recorded_secs: live.map(|l| l.recorded_secs),
            live_gaps: live.map(|l| l.gaps),
        }
    }
}

/// `subscribe_jobs` Channel로 가는 이벤트. 모두 작업 id를 품는다.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum JobEvent {
    Added {
        job: JobDto,
    },
    /// 상태가 바뀔 때 전체 레코드
    Status {
        job: JobDto,
    },
    Progress {
        id: JobId,
        progress: ProgressDto,
    },
    Removed {
        id: JobId,
    },
    /// 채팅 하위 상태만 바뀌었다(chat.md §4.2). 영상 상태·진행률은 그대로다
    Chat {
        id: JobId,
        chat: ChatStateDto,
    },
}

// ---------------------------------------------------------------------------
// 창 이벤트(emit)
// ---------------------------------------------------------------------------

/// `open_app_folder`가 여는 폴더(S2 저장·정보 섹션). 프런트에 opener 권한이 없어 Rust가 연다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum AppFolder {
    /// 설정 폴더(`settings.json`·`credentials.json`)
    Config,
    /// 로그 폴더
    Logs,
    /// 지금 저장 폴더(설정 폴더, 없으면 기본 폴더)
    Downloads,
}

/// `close-requested` 이벤트(§4). Rust가 창 닫기·앱 종료를 막았을 때 받는 중인 작업 수와 함께 보낸다(D1).
/// 받는 중이 0이고 아직 시각 안 온 예약만 있으면 `running` 0 + `scheduled` ≥ 1(D1 예약 판, f7 DC-F7.8).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CloseRequestedPayload {
    pub running: u32,
    /// 아직 시각이 오지 않은 예약 수(받는 중이 있으면 프런트는 보통 D1 하나만 띄운다)
    pub scheduled: u32,
}

/// `window-focus` 이벤트: main 창이 포커스를 얻거나 잃을 때(system/platform.md §3 비활성 창, foundations §10).
/// 프런트는 macOS에서만 `html[data-window-active]`에 옮긴다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct WindowFocusPayload {
    pub focused: bool,
}

/// `completion-batch` 이벤트(UI 개편 DC-63 ①): 묶음 창(`NOTIFY_BATCH_MS`)이 닫힐 때 창에 포커스가 있었으면 그 묶음의 완료를
/// 앱 안에서 한 번 알린다(홈이 아니면 토스트 하나, 홈이면 라이브 영역 한 줄). 갈래 판정은 셸 한 곳이고 프런트는 화면만 고른다.
/// `title`은 첫 완료의 정리한 제목(자르지 않음, 토스트가 자소 상한으로 자른다)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct CompletionBatchDto {
    pub count: u32,
    pub title: String,
}

/// `keep-awake` 이벤트: 잠자기 방지를 **실제로 얻었을 때만** `active: true`(platform §10).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct KeepAwakePayload {
    pub active: bool,
}

// ---------------------------------------------------------------------------
// 모두 받은 뒤 동작(UI 개편 f6, F6-M3 배선: command·이벤트 `after-action`, 저장하지 않음 DC-F6.3)
// ---------------------------------------------------------------------------

/// 목록 머리 Select 값(C-f6-1).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum AfterActionChoice {
    Nothing,
    Sleep,
    ShutDown,
}

impl From<crate::after_action::AfterAction> for AfterActionChoice {
    fn from(a: crate::after_action::AfterAction) -> Self {
        use crate::after_action::AfterAction as A;
        match a {
            A::Nothing => AfterActionChoice::Nothing,
            A::Sleep => AfterActionChoice::Sleep,
            A::ShutDown => AfterActionChoice::ShutDown,
        }
    }
}

impl From<AfterActionChoice> for crate::after_action::AfterAction {
    fn from(c: AfterActionChoice) -> Self {
        use crate::after_action::AfterAction as A;
        match c {
            AfterActionChoice::Nothing => A::Nothing,
            AfterActionChoice::Sleep => A::Sleep,
            AfterActionChoice::ShutDown => A::ShutDown,
        }
    }
}

/// OS에 요청하는 동작(절전·끄기).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum PowerOpDto {
    Sleep,
    ShutDown,
}

impl From<crate::power_action::PowerOp> for PowerOpDto {
    fn from(op: crate::power_action::PowerOp) -> Self {
        match op {
            crate::power_action::PowerOp::Sleep => PowerOpDto::Sleep,
            crate::power_action::PowerOp::ShutDown => PowerOpDto::ShutDown,
        }
    }
}

/// 한 동작을 고를 수 있는지(못 하면 이유 갈래, 이유 한 줄 C-f6-6을 고르는 근거).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum PowerAvailabilityDto {
    Available,
    /// 실측 전(macOS)
    NotVerified,
    /// OS가 이 사용자에게 허락하지 않음
    NotPermitted,
    /// 이 환경에서 쓸 수 없음
    NotSupported,
}

impl From<crate::power_action::Availability> for PowerAvailabilityDto {
    fn from(a: crate::power_action::Availability) -> Self {
        use crate::power_action::{Availability, UnavailableReason as R};
        match a {
            Availability::Available => PowerAvailabilityDto::Available,
            Availability::Unavailable(R::NotVerified) => PowerAvailabilityDto::NotVerified,
            Availability::Unavailable(R::NotPermitted) => PowerAvailabilityDto::NotPermitted,
            Availability::Unavailable(R::NotSupported) => PowerAvailabilityDto::NotSupported,
        }
    }
}

/// 카운트다운 단계. `pending`은 D9를 열어 달라는 요청이다(아직 보이지 않아 세지 않음).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "phase",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CountdownDto {
    Idle,
    Pending {
        op: PowerOpDto,
    },
    Counting {
        op: PowerOpDto,
        /// 남은 초(올림, 30 → 1)
        remaining_secs: u64,
        /// 프런트가 마지막으로 알린 보임
        visible: bool,
    },
    Executing {
        op: PowerOpDto,
    },
}

impl From<crate::after_action::CountdownView> for CountdownDto {
    fn from(v: crate::after_action::CountdownView) -> Self {
        use crate::after_action::CountdownView as V;
        match v {
            V::Idle => CountdownDto::Idle,
            V::Pending(op) => CountdownDto::Pending { op: op.into() },
            V::Counting {
                op,
                remaining_secs,
                visible,
            } => CountdownDto::Counting {
                op: op.into(),
                remaining_secs,
                visible,
            },
            V::Executing(op) => CountdownDto::Executing { op: op.into() },
        }
    }
}

/// D9가 실행 없이 닫힌 이유(낭독 C-f6-15 자리를 고르는 근거).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum CountdownClosedDto {
    /// [취소]·Enter·Esc
    Cancelled,
    /// 남은 일이 다시 생김(선택 유지)
    AutoStopped,
    /// 잠에서 깸
    WokeUp,
}

impl From<crate::after_action::CloseReason> for CountdownClosedDto {
    fn from(r: crate::after_action::CloseReason) -> Self {
        use crate::after_action::CloseReason as C;
        match r {
            C::Cancelled => CountdownClosedDto::Cancelled,
            C::AutoStopped => CountdownClosedDto::AutoStopped,
            C::WokeUp => CountdownClosedDto::WokeUp,
        }
    }
}

/// `after_action_state`·`set_after_action`의 답과 이벤트 `after-action`의 값. `closed`·`failed`는 그 일을 알리는
/// 이벤트 한 번에만 실린다(상태 읽기에는 없음).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AfterActionDto {
    pub choice: AfterActionChoice,
    pub sleep: PowerAvailabilityDto,
    pub shut_down: PowerAvailabilityDto,
    pub countdown: CountdownDto,
    pub closed: Option<CountdownClosedDto>,
    /// 실행이 실패했다(앱 유지, 실패 안내 C-f6-13)
    pub failed: Option<PowerOpDto>,
}

impl AfterActionDto {
    pub fn of(
        m: &crate::after_action::AfterActionMachine,
        caps: crate::power_action::PowerCapabilities,
    ) -> Self {
        AfterActionDto {
            choice: m.choice().into(),
            sleep: caps.sleep.into(),
            shut_down: caps.shut_down.into(),
            countdown: m.view().into(),
            closed: None,
            failed: None,
        }
    }
}

// ---------------------------------------------------------------------------
// 인증(worker.md §11.4, 구현 중 변경 54)
// ---------------------------------------------------------------------------

/// `auth_status` 결과이자 `auth-changed` 이벤트 본문. 시각은 모두 유닉스 초(`JobDto.createdAt`과 같다).
/// 비밀(토큰·loginSecret·grant·로그인 주소)은 없다.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatusDto {
    pub state: AuthState,
    pub channel_id: Option<String>,
    pub channel_name: Option<String>,
    pub reason: Option<AuthReasonDto>,
    pub pending: Option<PendingDto>,
    pub offline: Option<OfflineDto>,
    pub verified_at: Option<i64>,
    /// 저장 세션이 있어 [다시 연결]로 확인할 수 있다(A4, worker.md 구현 중 변경 66 (바)를 닫는다)
    pub can_reconnect: bool,
    /// 관리자(채널과 상관없이 받는다, worker.md 구현 중 변경 102). 안내·막힌 작업 표시용이고 판정은 셸이 한다
    pub is_admin: bool,
    /// 맡은 채널(표시용: 설정 행·빈 상태·notOwn 제목 분기). 판정은 셸이 한다
    pub delegated_channels: Vec<ChannelRefDto>,
    /// 맡은 채널을 마지막으로 서버에서 확인한 시각(묶음 verified_at과 마지막 /api/me 중 늦은 것)
    pub delegations_checked_at: Option<i64>,
}

/// 맡은 채널(표시용)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChannelRefDto {
    pub channel_id: String,
    pub channel_name: String,
}

impl From<&DelegatedChannel> for ChannelRefDto {
    fn from(d: &DelegatedChannel) -> Self {
        ChannelRefDto {
            channel_id: d.channel_id.clone(),
            channel_name: d.channel_name.clone(),
        }
    }
}

/// `list_channels`: 목록을 볼 수 있는 채널 하나
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct MyChannelDto {
    pub channel_id: String,
    pub channel_name: String,
    /// 로그인한 채널이면 참, 맡은 채널이면 거짓
    pub own: bool,
}

/// 채널 영상 목록의 항목 하나. `Debug`는 제목을 찍지 않는다.
#[derive(Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChannelVideoDto {
    pub video_no: u64,
    pub title: String,
    /// 방송에서 온 영상이면 참, 올린 영상이면 거짓
    pub replay: bool,
    /// 게시 시각(unix ms)
    pub published_ms: Option<u64>,
    /// 게시 시각, 치지직이 준 문자열 그대로
    pub publish_date: Option<String>,
    pub duration_secs: Option<f64>,
    pub adult: bool,
    /// `<img>`가 읽을 앱 전용 주소. 그림이 없으면 `null`
    pub thumbnail: Option<String>,
}

impl std::fmt::Debug for ChannelVideoDto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ChannelVideoDto")
            .field("video_no", &self.video_no)
            .field("published_ms", &self.published_ms)
            .field("thumbnail", &self.thumbnail)
            .finish_non_exhaustive()
    }
}

/// `list_channel_videos` 결과. 게시일 내림차순이다.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChannelVideosDto {
    /// 어느 채널의 응답인가(채널을 바꾼 뒤 늦게 온 것을 버리는 데 쓴다)
    pub channel_id: String,
    pub videos: Vec<ChannelVideoDto>,
    /// 끝까지 받지 못했다. 개수를 채널 전체로 보이면 안 된다
    pub truncated: bool,
    /// 이 목록을 치지직에서 받은 시각(unix 초)
    pub fetched_at: u64,
    /// 있으면 새로 불러오지 못해 저장해 둔 목록을 준 것이다
    pub error: Option<AppError>,
}

/// 채널 클립 목록의 항목 하나. `Debug`는 제목을 찍지 않는다.
#[derive(Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChannelClipDto {
    pub clip_id: String,
    pub title: String,
    /// 만든 시각, 치지직이 준 문자열 그대로
    pub created_date: Option<String>,
    pub duration_secs: Option<f64>,
    pub adult: bool,
    /// `<img>`가 읽을 앱 전용 주소. 그림이 없으면 `null`
    pub thumbnail: Option<String>,
}

impl std::fmt::Debug for ChannelClipDto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ChannelClipDto")
            .field("clip_id", &self.clip_id)
            .field("created_date", &self.created_date)
            .field("thumbnail", &self.thumbnail)
            .finish_non_exhaustive()
    }
}

/// `list_channel_clips` 결과 한 쪽.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChannelClipsDto {
    pub channel_id: String,
    pub clips: Vec<ChannelClipDto>,
    /// 다음 쪽을 부를 때 넘길 값. 없으면 더 없다
    pub next_cursor: Option<String>,
    /// 더 있을 수 있지만 부를 수 없다(되풀이되는 응답·상한·읽지 못한 항목·저장해 둔 목록의 끝)
    pub truncated: bool,
    pub fetched_at: u64,
    /// 있으면 새로 불러오지 못해 저장해 둔 목록을 준 것이다
    pub error: Option<AppError>,
}

/// 지금 하는 방송. `Debug`는 제목을 찍지 않는다.
#[derive(Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChannelLiveDto {
    /// 방송 번호
    pub live_id: u64,
    pub title: String,
    /// 방송 시작 시각, 치지직이 준 문자열 그대로
    pub open_date: Option<String>,
    pub adult: bool,
    /// `<img>`가 읽을 앱 전용 주소
    pub thumbnail: Option<String>,
}

impl std::fmt::Debug for ChannelLiveDto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ChannelLiveDto")
            .field("live_id", &self.live_id)
            .field("open_date", &self.open_date)
            .field("thumbnail", &self.thumbnail)
            .finish_non_exhaustive()
    }
}

/// `channel_live_status` 결과.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ChannelLiveStatusDto {
    pub channel_id: String,
    /// 방송 중이 아니면 `null`
    pub live: Option<ChannelLiveDto>,
}

// ---------------------------------------------------------------------------
// 받은 기록(channel-library.md §5)
// ---------------------------------------------------------------------------

/// 받은 기록이 어떻게 생겼는가.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum LibraryOriginDto {
    /// 올라온 영상·클립을 다운로드했다
    Downloaded,
    /// 생방송을 녹화했다
    Recorded,
    /// 폴더에서 찾았다
    Linked,
}

impl From<Origin> for LibraryOriginDto {
    /// 빠짐없는 match. 기록에 갈래가 늘면 여기서 컴파일이 깨진다.
    fn from(o: Origin) -> Self {
        match o {
            Origin::Downloaded => LibraryOriginDto::Downloaded,
            Origin::Recorded => LibraryOriginDto::Recorded,
            Origin::Linked => LibraryOriginDto::Linked,
        }
    }
}

/// 녹화한 기록에만 있는 정보.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LibraryLiveDto {
    /// 방송 번호
    pub live_id: Option<u64>,
    /// 첫 영상 조각을 받은 시각(unix 초)
    pub started_at: Option<u64>,
    pub end: Option<LiveEndDto>,
}

impl From<LiveInfo> for LibraryLiveDto {
    fn from(l: LiveInfo) -> Self {
        let LiveInfo {
            live_id,
            started_at,
            end,
        } = l;
        LibraryLiveDto {
            live_id,
            started_at,
            end,
        }
    }
}

/// `list_library`의 항목: 받은 파일 하나의 기록. `Debug`는 제목·채널·경로를 찍지 않는다.
#[derive(Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LibraryRecordDto {
    pub id: u64,
    /// 이 기록을 만든 작업. 폴더에서 찾은 기록은 null
    pub job_id: Option<u64>,
    #[ts(as = "ContentRefTs")]
    pub content: ContentRef,
    pub channel_id: Option<String>,
    pub channel_name: String,
    pub title: String,
    pub origin: LibraryOriginDto,
    #[ts(as = "PlaybackKindTs")]
    pub playback_kind: PlaybackKind,
    /// `linked`는 화질을 모른다(빈 글)
    pub quality_label: String,
    pub audio_only: bool,
    /// 없으면 전체
    pub range: Option<TimeRangeDto>,
    /// 일부인데 시각을 모른다
    pub range_unknown: bool,
    pub output: String,
    /// Windows는 `D:`나 `\\서버\공유`, 그 밖은 외장 볼륨 이름. 내장이면 null
    pub drive: Option<String>,
    pub bytes: Option<u64>,
    /// unix 초
    pub finished_at: u64,
    /// 방송 시작 시각(받은 문자열 그대로)
    pub broadcast_at: Option<String>,
    /// 영상이 올라온 시각(받은 문자열 그대로)
    pub published_at: Option<String>,
    pub duration_secs: Option<f64>,
    pub live: Option<LibraryLiveDto>,
    /// 그 경로의 파일이 다른 영상으로 바뀌었다
    pub replaced: bool,
    /// 저장해 둔 그림의 앱 전용 주소
    pub thumb: Option<String>,
    /// 같은 방송으로 이은 영상 번호
    pub linked_video: Option<u64>,
}

impl std::fmt::Debug for LibraryRecordDto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LibraryRecordDto")
            .field("id", &self.id)
            .field("origin", &self.origin)
            .field("finished_at", &self.finished_at)
            .finish_non_exhaustive()
    }
}

impl From<&LibraryRecord> for LibraryRecordDto {
    /// `thumb`는 기록에 없는 값이라 비워 둔다(`App::list_library`가 채운다).
    fn from(r: &LibraryRecord) -> Self {
        // `..` 없이 분해한다. 기록에 필드가 늘면 여기서 컴파일이 깨진다.
        let LibraryRecord {
            id,
            job_id,
            content,
            channel_id,
            channel_name,
            title,
            playback_kind,
            broadcast_at,
            published_at,
            duration_secs,
            quality_label,
            audio_only,
            range,
            output,
            bytes,
            finished_at,
            origin,
            live,
            replaced,
            linked_video,
            range_unknown,
        } = r;
        LibraryRecordDto {
            id: *id,
            job_id: (*job_id != 0).then_some(*job_id),
            content: content.clone(),
            channel_id: channel_id.clone(),
            channel_name: channel_name.clone(),
            title: title.clone(),
            origin: (*origin).into(),
            playback_kind: *playback_kind,
            quality_label: quality_label.clone(),
            audio_only: *audio_only,
            range: range.map(TimeRangeDto::from),
            range_unknown: *range_unknown,
            output: output.to_string_lossy().into_owned(),
            drive: drive_of(output, Platform::current()).map(|d| d.label),
            bytes: *bytes,
            finished_at: *finished_at,
            broadcast_at: broadcast_at.clone(),
            published_at: published_at.clone(),
            duration_secs: *duration_secs,
            live: live.map(LibraryLiveDto::from),
            replaced: *replaced,
            thumb: None,
            linked_video: *linked_video,
        }
    }
}

/// `remove_library_record`의 단계.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum LibraryRemoveStage {
    /// 지울 것으로 표시한다. 목록에서만 빠진다
    Hold,
    /// 표시를 푼다
    Undo,
    /// 지운다(파일은 둔다)
    Commit,
}

/// `check_library_files`가 본 파일 하나.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFileDto {
    pub id: u64,
    pub state: LibraryFileState,
}

/// 받은 파일이 지금 어떤가.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum LibraryFileState {
    Present,
    /// 드라이브가 연결되어 있지 않다
    DriveMissing,
    Missing,
    /// 그 자리에 다른 파일이 있다
    Different,
    /// 제때 확인하지 못했다. 있다고도 없다고도 말하지 않는다
    Unknown,
}

/// `relink_library_file` 결과.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum RelinkResultDto {
    /// 이었다. `others`는 같은 폴더에서 함께 찾은 수
    Linked { others: u32 },
    /// 파일 안의 주소가 다른 영상이다
    OtherVideo,
    /// 이미 다른 기록의 파일이다
    Taken,
}

/// `scan_library_folder` 결과.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ScanResultDto {
    /// 기록에 더하거나 이은 수
    pub linked: u32,
    /// 이미 기록에 있던 수
    pub already: u32,
    /// 치지직 주소가 들어 있지 않은 수
    pub no_address: u32,
    /// 상한에 걸려 끝까지 보지 못했다
    pub truncated: bool,
}

/// 편집자 상태
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum EditorStatusDto {
    Active,
    Pending,
}

/// 편집자 한 명(설정 › 계정 그룹)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct EditorDto {
    pub channel_id: String,
    pub channel_name: String,
    pub since: i64,
    pub status: EditorStatusDto,
}

/// 맡은 채널과 맡은 시각(옛 Worker는 시각이 없다)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DelegatedChannelDto {
    pub channel_id: String,
    pub channel_name: String,
    pub since: Option<i64>,
}

/// `editors_list` 결과(설정 › 계정 그룹)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct EditorsDto {
    pub editors: Vec<EditorDto>,
    pub delegated_channels: Vec<DelegatedChannelDto>,
    pub pending_invite_until: Option<i64>,
    pub editors_max: u32,
    pub delegations_max: u32,
}

impl From<&MeResponse> for EditorsDto {
    fn from(m: &MeResponse) -> Self {
        EditorsDto {
            editors: m
                .editors
                .iter()
                .map(|e| EditorDto {
                    channel_id: e.channel_id.clone(),
                    channel_name: e.channel_name.clone(),
                    since: e.since.unix_timestamp(),
                    status: match e.status {
                        EditorStatus::Active => EditorStatusDto::Active,
                        EditorStatus::Pending => EditorStatusDto::Pending,
                    },
                })
                .collect(),
            delegated_channels: m
                .delegated
                .iter()
                .map(|d| DelegatedChannelDto {
                    channel_id: d.channel.channel_id.clone(),
                    channel_name: d.channel.channel_name.clone(),
                    since: d.since.map(|t| t.unix_timestamp()),
                })
                .collect(),
            pending_invite_until: m.pending_invite_until.map(|t| t.unix_timestamp()),
            editors_max: m.editors_max,
            delegations_max: m.delegations_max,
        }
    }
}

/// `editors_invite` 결과. 웹뷰가 주소를 보여 줘야 해서 직렬화는 그대로지만 `Debug`는 가린다
#[derive(Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct InviteDto {
    pub url: String,
    pub expires_at: i64,
}

impl std::fmt::Debug for InviteDto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("InviteDto")
            .field("url", &"***")
            .field("expires_at", &self.expires_at)
            .finish()
    }
}

impl From<&InviteResponse> for InviteDto {
    fn from(r: &InviteResponse) -> Self {
        InviteDto {
            url: r.invite_url.expose().to_string(),
            expires_at: r.expires_at.unix_timestamp(),
        }
    }
}

/// 로그인 대기(로컬 기한)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct PendingDto {
    pub expires_at: i64,
}

/// 오프라인 유예(SignedIn일 때만)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OfflineDto {
    pub since: i64,
    pub grace_until: i64,
}

impl AuthStatusDto {
    /// 로그인을 쓰지 않는 빌드(Worker 주소 없음).
    pub fn disabled() -> Self {
        AuthStatusDto {
            state: AuthState::Disabled,
            channel_id: None,
            channel_name: None,
            reason: None,
            pending: None,
            offline: None,
            verified_at: None,
            can_reconnect: false,
            is_admin: false,
            delegated_channels: vec![],
            delegations_checked_at: None,
        }
    }

    /// 셸 상태 → DTO. 구조 분해는 `..` 없이(필드가 늘면 컴파일이 깨져 경계 너머로 보낼지 정하게).
    pub fn from_status(s: &AuthStatus) -> Self {
        let AuthStatus {
            phase,
            reason,
            channel_id,
            channel_name,
            is_admin,
            pending,
            offline,
            verified_at,
            has_session,
            delegated_channels,
            // 서버 확인 여부는 셸 안의 자동 이어받기 판단용이라 웹뷰에 보내지 않는다
            delegations_verified: _,
            delegations_checked_at,
        } = s;
        AuthStatusDto {
            state: AuthState::from(*phase),
            channel_id: channel_id.clone(),
            channel_name: channel_name.clone(),
            reason: reason.map(AuthReasonDto::from),
            pending: pending.as_ref().map(|p| PendingDto {
                expires_at: p.expires_at.unix_timestamp(),
            }),
            offline: offline.as_ref().map(|o| OfflineDto {
                since: o.since.unix_timestamp(),
                grace_until: o.grace_until.unix_timestamp(),
            }),
            verified_at: verified_at.map(|t| t.unix_timestamp()),
            can_reconnect: *has_session,
            is_admin: *is_admin,
            delegated_channels: delegated_channels.iter().map(ChannelRefDto::from).collect(),
            delegations_checked_at: delegations_checked_at.map(|t| t.unix_timestamp()),
        }
    }
}

/// 로그인 상태. `Checking`은 A2에서 더했다(저장 세션을 서버로 확인하는 중).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum AuthState {
    Disabled,
    Checking,
    SignedOut,
    Pending,
    SignedIn,
    Denied,
    Expired,
    Cancelled,
    Error,
}

impl From<AuthPhase> for AuthState {
    fn from(p: AuthPhase) -> Self {
        match p {
            AuthPhase::Checking => AuthState::Checking,
            AuthPhase::SignedOut => AuthState::SignedOut,
            AuthPhase::Pending => AuthState::Pending,
            AuthPhase::SignedIn => AuthState::SignedIn,
            AuthPhase::Denied => AuthState::Denied,
            AuthPhase::Expired => AuthState::Expired,
            AuthPhase::Cancelled => AuthState::Cancelled,
            AuthPhase::Error => AuthState::Error,
        }
    }
}

/// 사유(worker.md §11.4의 10개 + 거부 이유 둘). TS 이름은 `AuthReason`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "AuthReason")]
pub enum AuthReasonDto {
    LoginTimeout,
    SessionExpired,
    Revoked,
    RemovedFromAllowlist,
    ReuseDetected,
    GraceExpired,
    Network,
    Server,
    LoginLost,
    Receiver,
    DailyLimit,
    Blocked,
}

impl From<AuthReason> for AuthReasonDto {
    fn from(r: AuthReason) -> Self {
        match r {
            AuthReason::LoginTimeout => AuthReasonDto::LoginTimeout,
            AuthReason::SessionExpired => AuthReasonDto::SessionExpired,
            AuthReason::Revoked => AuthReasonDto::Revoked,
            AuthReason::RemovedFromAllowlist => AuthReasonDto::RemovedFromAllowlist,
            AuthReason::ReuseDetected => AuthReasonDto::ReuseDetected,
            AuthReason::GraceExpired => AuthReasonDto::GraceExpired,
            AuthReason::Network => AuthReasonDto::Network,
            AuthReason::Server => AuthReasonDto::Server,
            AuthReason::LoginLost => AuthReasonDto::LoginLost,
            AuthReason::Receiver => AuthReasonDto::Receiver,
            AuthReason::DailyLimit => AuthReasonDto::DailyLimit,
            AuthReason::Blocked => AuthReasonDto::Blocked,
        }
    }
}

// ---------------------------------------------------------------------------
// 업데이트(worker.md §11.6, Phase 3b A4)
// ---------------------------------------------------------------------------

/// 업데이트 정보(`update-available` 본문, `update_check`·`update_available` 결과). 시각은 유닉스 초.
/// 다운로드 주소는 담지 않는다.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfoDto {
    pub version: String,
    pub current: String,
    pub notes: Option<String>,
    pub pub_date: Option<i64>,
}

/// `update_check` 결과. `offline`은 "세션 판정이 유효하지 않음(오프라인 유예·로그인 아님·refresh 실패)"이다.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "result",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum UpdateCheckDto {
    Available { info: UpdateInfoDto },
    UpToDate,
    Offline,
    Failed,
    Untrusted,
}

/// `update_install` 결과
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "result",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum UpdateInstallDto {
    /// 받는 중 작업이 있다. `confirmPause=true`로 다시 불러야 한다
    NeedsConfirm {
        running: u32,
    },
    UpToDate,
    Offline,
    Failed,
    Untrusted,
    /// 이미 설치 중이거나 종료 중이다
    Busy,
    /// 설치를 마쳤고 앱이 곧 다시 시작한다
    Restarting,
}

/// `update-progress` 이벤트 본문. `Chunk`는 누적 `received`이고 정수 퍼센트가 오를 때만 보낸다.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum UpdateProgressEvent {
    Started { total: Option<u64> },
    Chunk { received: u64, total: Option<u64> },
    Downloaded,
    Installing,
}
