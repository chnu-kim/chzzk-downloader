//! 사용자 설정(`{config_dir}/settings.json`, 설계 §3.5·§7).
//!
//! - 키는 camelCase, 모든 필드에 기본값이 있다. 배열 `null`은 빈 목록으로 읽는다(Go가 쓴 파일 호환).
//! - 쓰기 소유자는 `SettingsStore` 하나다. 잠금 → 수정 → `atomic_write` 순서라 동시 갱신이 섞이지 않는다.
//! - 깨진 파일은 `settings.json.bad-{unix_ts}`로 옮기고 기본값으로 계속한다(Go의 "깨지면 이후 저장 불가" 제거).
//! - `schemaVersion`이 없는 파일은 옛(Go) 형식이다. 첫 `update`가 덮어쓰기 전에 원본을
//!   `settings.json.v1`로 복사해 둔다(원본 보존, `import_legacy`가 그것을 읽는다).

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Deserializer, Serialize};

use crate::chat::SubtitleFormat;
use crate::download::DEFAULT_CONCURRENCY;
use crate::error::Error;
use crate::fsutil::{atomic_write, map_io_error, rename_with_retry};

/// 설정 파일 이름.
pub const SETTINGS_FILE: &str = "settings.json";

/// 옛(Go) 형식 원본을 덮어쓰기 전에 복사해 두는 이름.
pub const LEGACY_BACKUP_FILE: &str = "settings.json.v1";

/// 현재 설정 형식 버전. Go 시절 형식을 1로 본다.
pub const SCHEMA_VERSION: u32 = 2;

/// 최근 VOD 목록 길이 상한.
pub const MAX_RECENT_VODS: usize = 5;

/// 동시에 받는 작업 수 기본값.
pub const DEFAULT_PARALLEL_DOWNLOADS: u8 = 2;

/// 동시에 받는 작업 수 상한. 더 큰 숫자는 이 값으로 읽는다.
pub const MAX_PARALLEL_DOWNLOADS: u8 = 3;

/// 속도 제한의 최소값(바이트/초, 1MB/s). 전체 합계·작업마다 두 상한에 같이 쓴다(rate-limit.md §4, R6).
/// 서명 만료 재조회 예산과 읽기 idle timeout에서 계산한 하한 1.0MB/s를 넘는 가장 작은 둥근 값이다.
/// 설정을 읽을 때·저장할 때 이보다 작은 값은 이 값으로 올린다. 바꿀 때는 이 상수 하나만 고친다.
pub const MIN_RATE_LIMIT_BPS: u64 = 1_000_000;

/// 채팅 자막 기본 형식. **[잠정] U2 결정 대기**: 사용자가 실측(M-④-8·9) 뒤 정한다(decisions.md U2). 그때까지는
/// 설계 와이어프레임(chat.md §5.4)이 고른 값인 영상 플레이어용 `.ass`를 쓴다. 바꿀 때는 이 상수 하나만 고친다.
pub const DEFAULT_CHAT_SUBTITLE: SubtitleFormat = SubtitleFormat::Ass;

/// 최근 VOD 제목 길이 상한(문자 수). 넘으면 47자 + `...`.
const RECENT_TITLE_MAX_CHARS: usize = 50;
const RECENT_TITLE_KEEP_CHARS: usize = 47;

/// 사용자 설정.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UserSettings {
    /// 형식 버전(`SCHEMA_VERSION`)
    pub schema_version: u32,
    /// `None`이면 셸이 준 기본 다운로드 폴더. 빈 문자열은 `None`으로 읽는다.
    #[serde(deserialize_with = "empty_path_as_none")]
    pub download_folder: Option<PathBuf>,
    /// 네이버 쿠키를 보낼지. 쿠키 전송의 유일한 스위치(spec §9.1-11)
    pub use_naver_cookies: bool,
    /// 마지막으로 고른 화질 라벨(`"720p"`). 소스 종류가 달라도 같은 문자열이다.
    #[serde(deserialize_with = "empty_str_as_none")]
    pub last_quality_label: Option<String>,
    /// 마지막으로 연 주소
    #[serde(deserialize_with = "empty_str_as_none")]
    pub last_url: Option<String>,
    /// 최근 VOD(최대 5개, 최신이 앞)
    #[serde(deserialize_with = "null_as_default")]
    pub recent_vods: Vec<RecentVod>,
    /// HLS 동시 요청 수. 1~255가 아닌 값(0, 음수, 범위 밖, 숫자 아님)은 기본값(4)으로 읽는다.
    #[serde(deserialize_with = "concurrency_or_default")]
    pub segment_concurrency: u8,
    /// 동시에 받는 작업 수(1~3, 기본 2). 앱 셸의 작업 큐가 쓴다. 3보다 큰 정수는 3으로,
    /// 1 미만·숫자 아님은 기본값으로 읽는다.
    #[serde(deserialize_with = "parallel_or_default")]
    pub max_parallel_downloads: u8,
    /// 앱을 다시 열 때 멈춘(`interrupted`) 작업을 자동으로 이어받는다(기본 꺼짐).
    pub auto_resume_interrupted: bool,
    /// 옛 버전 설정을 가져온 폴더. 있으면 다시 묻지 않는다.
    pub imported_from: Option<PathBuf>,
    /// 앱 안 글자 크기(디자인 시스템 D28, `data-text-scale`). 모르는 값은 기본으로 읽는다.
    #[serde(deserialize_with = "lenient_or_default")]
    pub text_scale: TextScale,
    /// 모양(디자인 시스템 D7, `data-theme`). 설정 화면은 Linux에서만 보이고 다른 OS에서는 쓰지 않는다.
    #[serde(deserialize_with = "lenient_or_default")]
    pub theme: Theme,
    /// 받는 동안 컴퓨터가 잠들지 않게 한다(system/platform.md §10, 기본 켜짐). 없는 키·모르는 값은 켜짐으로 읽는다.
    #[serde(deserialize_with = "bool_or_true")]
    pub keep_awake: bool,
    /// 받은 mp4에 제목·채널·날짜·원본 주소와 표지를 넣는다(mp4-metadata.md §9, 기본 켜짐). 없는 키·모르는 값은 켜짐으로 읽는다.
    /// 작업을 추가할 때 값이 그 작업에 고정된다(셸 `JobDefaults`·`JobRecord`).
    #[serde(deserialize_with = "bool_or_true")]
    pub embed_metadata: bool,
    /// 영상과 함께 채팅도 받기(chat.md §4.4, 기본 꺼짐. 카드에서 마지막으로 고른 값). 불리언이 아닌 값은 꺼짐으로 읽는다.
    #[serde(deserialize_with = "lenient_or_default")]
    pub save_chat: bool,
    /// 채팅 자막 형식(기본 `DEFAULT_CHAT_SUBTITLE`, [잠정] U2 결정 대기). 없는 키·모르는 값은 기본값으로 읽는다.
    #[serde(deserialize_with = "subtitle_or_default")]
    pub chat_subtitle: SubtitleFormat,
    /// 파일 이름 템플릿(`naming::parse_template`이 읽는 문자열). `None`이면 기본 이름 규칙(`default_filename`)이다.
    /// 없는 키·문자열이 아닌 값·읽을 수 없는 템플릿(손으로 고친 값, 되돌린 옛 앱이 모르는 토큰)은 `None`으로 읽는다.
    #[serde(deserialize_with = "template_or_none")]
    pub file_name_template: Option<String>,
    /// 전체 합계 속도 상한(바이트/초, rate-limit.md). `None` = 끔(기본). 읽을 때 `MIN_RATE_LIMIT_BPS`보다 작은 양의
    /// 정수는 그 값으로 올리고, 0·음수·소수·숫자 아님은 끔으로 읽는다. 생방송 녹화는 합계에 세지 않는다.
    #[serde(deserialize_with = "rate_limit_or_off")]
    pub total_rate_limit: Option<u64>,
    /// 작업마다 속도 상한(바이트/초). 규칙은 `total_rate_limit`과 같다. 모든 작업이 같은 값을 쓴다(R4).
    #[serde(deserialize_with = "rate_limit_or_off")]
    pub job_rate_limit: Option<u64>,
    /// 완료 OS 알림(앱이 앞에 없을 때, 기본 켜짐, 기능 f4 DC-F4.1). 없는 키·모르는 값은 켜짐으로 읽는다.
    /// 셸 알림 태스크가 묶음을 다 모은 뒤 그 시점 값을 읽는다(DC-F4.9).
    #[serde(deserialize_with = "bool_or_true")]
    pub notify_completed: bool,
    /// 문제 OS 알림(실패 + 받기 멈춤, 기본 켜짐, DC-F4.1). 규칙은 `notify_completed`와 같다.
    #[serde(deserialize_with = "bool_or_true")]
    pub notify_problems: bool,
    /// 받을 때마다 저장 폴더 묻기(기능 f5 DC-F5.7, 기본 꺼짐). 불리언이 아닌 값은 꺼짐으로 읽는다.
    #[serde(deserialize_with = "lenient_or_default")]
    pub ask_download_folder: bool,
    /// 묻기 창에서 마지막으로 고른 폴더(DC-F5.5 시작 폴더 (나)). 기본 저장 폴더가 바뀌면 셸이 비운다.
    /// 문자열이 아닌 값·빈 문자열은 `None`으로 읽는다(있는 폴더인지는 창을 열 때 셸이 본다).
    #[serde(deserialize_with = "lenient_path")]
    pub last_ask_folder: Option<PathBuf>,
    /// 시간대별 속도 제한(기능 f7 DC-F7.2). 키 없음·객체가 아닌 값은 꺼짐(기본값)으로 읽는다.
    #[serde(deserialize_with = "rate_window_or_default")]
    pub rate_window: RateWindow,
    /// 크래시 보고 자동 보내기 동의(기능 f2 DC-F2.5, 기본 꺼짐). 불리언이 아닌 값은 꺼짐으로 읽는다. 셸 DTO(`SettingsDto`·
    /// `SettingsPatch`)에 싣지 않고 셸 `resolve_crash_report`로만 쓴다. 유효 여부는 [`UserSettings::crash_report_auto_effective`]
    #[serde(deserialize_with = "lenient_or_default")]
    pub crash_report_auto: bool,
    /// 자동 보내기에 동의한 고지 판(기본 0). 0 이상의 정수가 아닌 값은 0으로 읽는다. [`CRASH_CONSENT_REV`]보다 작으면
    /// 자동 꺼짐 취급이다
    #[serde(deserialize_with = "lenient_or_default")]
    pub crash_report_consent_rev: u32,
    /// 처음 안내 카드의 상태. 키가 없으면 `None`이고 셸이 설정을 열 때 첫 값을 정한다. 모르는 값은 `Done`으로 읽는다
    /// (안내를 다시 띄우지 않는 쪽).
    #[serde(deserialize_with = "guide_or_done")]
    pub guide: Option<Guide>,
    /// 본인 메뉴를 짚는 말풍선을 봤는가(기본 거짓). 불리언이 아닌 값은 거짓으로 읽는다.
    #[serde(deserialize_with = "lenient_or_default")]
    pub guide_tip_seen: bool,
}

/// 처음 안내 카드의 상태.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Guide {
    /// 새로 설치했고 아직 답하지 않았다
    Installed,
    /// 안내가 없던 버전에서 올라왔고 아직 답하지 않았다
    Updated,
    /// 답했거나 띄우지 않는다
    Done,
}

/// 크래시 보고 동의 고지 판(기능 f2 DC-F2.5). 보내는 항목·목적·보유 기간이 바뀌면 올린다: 저장된 판이 이보다 작으면
/// 자동 보내기는 꺼짐 취급이고 다시 동의를 받아야 한다.
pub const CRASH_CONSENT_REV: u32 = 1;

impl UserSettings {
    /// 크래시 보고 자동 보내기가 유효한가: 켜져 있고 동의한 판이 지금 판 이상(DC-F2.5).
    pub fn crash_report_auto_effective(&self) -> bool {
        self.crash_report_auto && self.crash_report_consent_rev >= CRASH_CONSENT_REV
    }
}

/// 하루의 분 수(시간대 시작·끝 값의 범위는 `0..MINUTES_PER_DAY`).
pub const MINUTES_PER_DAY: u16 = 1440;

/// 시간대 시작 기본값(자정부터 분, 08:00). 끝 기본값과 함께 직접 선례(qBittorrent 일정 기본 08:00~20:00)를 따른다
/// (app.md 구현 중 변경 147). 끈 상태에서도 값은 남는다(DC-F7.2).
pub const DEFAULT_RATE_WINDOW_START: u16 = 8 * 60;

/// 시간대 끝 기본값(자정부터 분, 20:00, 끝은 포함하지 않는다).
pub const DEFAULT_RATE_WINDOW_END: u16 = 20 * 60;

/// 시간대별 속도 제한(f7 DC-F7.2·F7.3): 하루 시간대 하나 `[start, end)`(자정을 넘을 수 있다, 요일 없음) 안에서는
/// 전체 합계 상한을 `total_rate_limit`으로 바꾼다. 작업마다 상한은 그대로다. 끄기(`enabled = false`)는 값을 지우지 않는다.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RateWindow {
    /// 켜짐 여부(기본 꺼짐). 불리언이 아닌 값은 꺼짐으로 읽는다.
    #[serde(deserialize_with = "lenient_or_default")]
    pub enabled: bool,
    /// 시작(자정부터 분, 포함). `0..1440` 밖·정수가 아닌 값은 기본값으로 읽는다.
    #[serde(deserialize_with = "window_start_or_default")]
    pub start: u16,
    /// 끝(자정부터 분, 제외). 규칙은 `start`와 같다. `start > end`는 자정을 넘는 구간이다.
    #[serde(deserialize_with = "window_end_or_default")]
    pub end: u16,
    /// 시간대 안 전체 합계 상한(바이트/초, `None` = 끔). 규칙은 `total_rate_limit`과 같다(`normalize_rate_limit`).
    #[serde(deserialize_with = "rate_limit_or_off")]
    pub total_rate_limit: Option<u64>,
}

impl Default for RateWindow {
    fn default() -> Self {
        RateWindow {
            enabled: false,
            start: DEFAULT_RATE_WINDOW_START,
            end: DEFAULT_RATE_WINDOW_END,
            total_rate_limit: None,
        }
    }
}

impl RateWindow {
    /// 매니저 합계 knob에 넣을 값(DC-F7.3): 켜져 있고 현지 시각(자정부터 분)이 시간대 안이면 시간대 값,
    /// 아니면 저장값 `saved`. 현지 시각을 모르면(`None`, 프런트가 오프셋을 아직 안 보냄) 꺼짐 취급이다(DC-F7.10).
    pub fn effective_total(&self, saved: Option<u64>, local_minute: Option<u16>) -> Option<u64> {
        match local_minute {
            Some(m) if self.enabled && in_window(self.start, self.end, m) => self.total_rate_limit,
            _ => saved,
        }
    }
}

/// 현지 시각 `minute`(자정부터 분)이 시간대 `[start, end)` 안인가(DC-F7.2). 시작 포함·끝 제외이고
/// `start > end`면 자정을 넘는 구간이다. `start == end`는 화면·패치가 만들지 못하고 읽기도 기본값으로 되돌리므로
/// 나올 수 없지만, 들어오면 빈 구간으로 본다(늘 밖 = 저장값, 저절로 제한이 걸리지 않는 쪽).
pub fn in_window(start: u16, end: u16, minute: u16) -> bool {
    if start <= end {
        start <= minute && minute < end
    } else {
        minute >= start || minute < end
    }
}

/// UTC 초와 현지 오프셋(분, 현지 − UTC: 서울 +540, 뉴욕 표준시 −300)으로 현지 시각(자정부터 분)을 낸다(DC-F7.10).
pub fn local_minute_of_day(utc_secs: i64, offset_minutes: i32) -> u16 {
    let m = utc_secs.div_euclid(60) + i64::from(offset_minutes);
    // rem_euclid 결과는 0..1440이라 u16에 들어간다
    m.rem_euclid(i64::from(MINUTES_PER_DAY)) as u16
}

/// 앱 안 글자 크기(×1 / ×1.3 / ×2.0, system/foundations.md §3.2). 직렬화 값은 `data-text-scale` 값과 같다
/// (`default`는 속성 없음).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TextScale {
    #[default]
    Default,
    Large,
    XLarge,
}

/// 모양(system/foundations.md §10). `system`은 OS를 따른다.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

/// 최근 영상의 종류(배지와 같은 세 갈래, system/patterns.md §14.1 둘째 줄).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RecentKind {
    /// 일반 VOD
    Vod,
    /// 빠른 다시보기
    Rewind,
    /// 클립
    Clip,
}

impl Default for UserSettings {
    fn default() -> Self {
        UserSettings {
            schema_version: SCHEMA_VERSION,
            download_folder: None,
            use_naver_cookies: false,
            last_quality_label: None,
            last_url: None,
            recent_vods: Vec::new(),
            segment_concurrency: DEFAULT_CONCURRENCY.get(),
            max_parallel_downloads: DEFAULT_PARALLEL_DOWNLOADS,
            auto_resume_interrupted: false,
            imported_from: None,
            text_scale: TextScale::Default,
            theme: Theme::System,
            keep_awake: true,
            embed_metadata: true,
            save_chat: false,
            chat_subtitle: DEFAULT_CHAT_SUBTITLE,
            file_name_template: None,
            total_rate_limit: None,
            job_rate_limit: None,
            notify_completed: true,
            notify_problems: true,
            ask_download_folder: false,
            last_ask_folder: None,
            rate_window: RateWindow::default(),
            crash_report_auto: false,
            crash_report_consent_rev: 0,
            guide: None,
            guide_tip_seen: false,
        }
    }
}

/// 최근 VOD 한 항목.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RecentVod {
    pub url: String,
    pub title: String,
    /// 종류. 옛 항목(이 필드 전)·옛 Go 설정에는 없다. 모르는 값은 `None`으로 읽는다.
    #[serde(
        deserialize_with = "lenient_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub kind: Option<RecentKind>,
    /// 방송·공개 날짜(치지직 API가 준 문자열 그대로). 없거나 비면 `None`.
    #[serde(
        deserialize_with = "empty_str_as_none",
        skip_serializing_if = "Option::is_none"
    )]
    pub date: Option<String>,
}

/// 어떤 JSON 값이든 받고, `T`로 읽지 못하면 기본값(손으로 고친 값 하나로 파일 전체가 깨지지 않게).
fn lenient_or_default<'de, D, T>(d: D) -> Result<T, D::Error>
where
    D: Deserializer<'de>,
    T: serde::de::DeserializeOwned + Default,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default())
}

/// 안내 상태를 읽되 모르는 값은 `Done`, `null`은 `None`.
fn guide_or_done<'de, D>(d: D) -> Result<Option<Guide>, D::Error>
where
    D: Deserializer<'de>,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.map(|v| serde_json::from_value(v).unwrap_or(Guide::Done)))
}

/// 자막 형식을 읽되 모르는 값·`null`은 `DEFAULT_CHAT_SUBTITLE`(코어 `SubtitleFormat::default()`는 `None`이라 쓰지 않는다).
fn subtitle_or_default<'de, D>(d: D) -> Result<SubtitleFormat, D::Error>
where
    D: Deserializer<'de>,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or(DEFAULT_CHAT_SUBTITLE))
}

/// 파일 이름 템플릿을 읽되 `null`·문자열이 아닌 값·파싱에 실패하는 문자열은 `None`(기본 이름).
fn template_or_none<'de, D>(d: D) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(match v {
        Some(serde_json::Value::String(s)) if crate::naming::parse_template(&s).is_ok() => Some(s),
        _ => None,
    })
}

/// 불리언이 아닌 값(null·문자열·숫자)은 켜짐(`true`)으로 읽는다. 손으로 고친 값 하나로 파일 전체가 깨지지 않게 한다.
fn bool_or_true<'de, D>(d: D) -> Result<bool, D::Error>
where
    D: Deserializer<'de>,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.as_ref()
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(true))
}

/// 어떤 JSON 값이든 받고, `T`로 읽지 못하면 `None`.
fn lenient_option<'de, D, T>(d: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: serde::de::DeserializeOwned,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.and_then(|v| serde_json::from_value(v).ok()))
}

/// `null`이면 기본값.
pub(crate) fn null_as_default<'de, D, T>(d: D) -> Result<T, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de> + Default,
{
    Ok(Option::<T>::deserialize(d)?.unwrap_or_default())
}

/// `null`이나 빈(공백뿐인) 문자열이면 `None`.
pub(crate) fn empty_str_as_none<'de, D>(d: D) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    Ok(Option::<String>::deserialize(d)?.filter(|s| !s.trim().is_empty()))
}

/// 어떤 JSON 값이든 받고, 비지 않은 문자열만 경로로 읽는다(그 밖은 `None`).
fn lenient_path<'de, D>(d: D) -> Result<Option<PathBuf>, D::Error>
where
    D: Deserializer<'de>,
{
    let v: Option<String> = lenient_option(d)?;
    Ok(v.filter(|s| !s.trim().is_empty()).map(PathBuf::from))
}

fn empty_path_as_none<'de, D>(d: D) -> Result<Option<PathBuf>, D::Error>
where
    D: Deserializer<'de>,
{
    Ok(empty_str_as_none(d)?.map(PathBuf::from))
}

/// 손으로 고친 값 하나 때문에 파일 전체가 깨진 것으로 처리되지 않도록, 어떤 JSON 값이든 받는다.
fn concurrency_or_default<'de, D>(d: D) -> Result<u8, D::Error>
where
    D: Deserializer<'de>,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.as_ref()
        .and_then(serde_json::Value::as_u64)
        .and_then(|n| u8::try_from(n).ok())
        .filter(|&n| n > 0)
        .unwrap_or(DEFAULT_CONCURRENCY.get()))
}

/// 동시 작업 수. 정수 1 이상은 1~3으로 자르고, 그 밖의 값(0, 음수, 소수, 문자열)은 기본값(2)으로 읽는다.
/// 손으로 고친 값 하나 때문에 파일 전체가 깨진 것으로 처리되지 않게 어떤 JSON 값이든 받는다.
fn parallel_or_default<'de, D>(d: D) -> Result<u8, D::Error>
where
    D: Deserializer<'de>,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.as_ref()
        .and_then(serde_json::Value::as_u64)
        .filter(|&n| n > 0)
        .map(|n| n.min(u64::from(MAX_PARALLEL_DOWNLOADS)) as u8)
        .unwrap_or(DEFAULT_PARALLEL_DOWNLOADS))
}

/// 속도 상한 값을 정리한다. 0은 끔(`None`), 최소(`MIN_RATE_LIMIT_BPS`)보다 작은 양의 값은 최소로 올린다.
/// 설정을 읽을 때와 패치를 저장할 때 같은 규칙을 쓴다.
pub fn normalize_rate_limit(bps: u64) -> Option<u64> {
    (bps > 0).then(|| bps.max(MIN_RATE_LIMIT_BPS))
}

/// 속도 상한. 양의 정수는 `normalize_rate_limit`으로, 그 밖의 값(없음·`null`·0·음수·소수·문자열·불리언)은 끔으로 읽는다.
/// 손으로 고친 값 하나 때문에 파일 전체가 깨진 것으로 처리되지 않게 어떤 JSON 값이든 받는다.
fn rate_limit_or_off<'de, D>(d: D) -> Result<Option<u64>, D::Error>
where
    D: Deserializer<'de>,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.as_ref()
        .and_then(serde_json::Value::as_u64)
        .and_then(normalize_rate_limit))
}

/// 시간대 객체: JSON 객체만 받는다(배열은 serde가 필드 순서로 읽어 버리므로 미리 거른다). 그 밖은 기본값.
/// 칸마다 읽은 뒤 시작과 끝이 같으면(손으로 고친 파일) 시각을 둘 다 기본값으로 되돌리고 끈다: 그대로 두면 DTO 계약
/// "같을 수 없다"가 깨지고 시각을 건드리지 않는 패치(끄기·값 바꾸기)까지 `patched_window`가 거부한다. 끄는 것은
/// 빈 구간(늘 밖)이던 값이 기본 시간대로 바뀌며 저절로 제한이 걸리지 않게 하려는 것이다(시간대 값은 남긴다).
fn rate_window_or_default<'de, D>(d: D) -> Result<RateWindow, D::Error>
where
    D: Deserializer<'de>,
{
    let v = Option::<serde_json::Value>::deserialize(d)?;
    let mut w: RateWindow = v
        .filter(serde_json::Value::is_object)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    if w.start == w.end {
        w.start = DEFAULT_RATE_WINDOW_START;
        w.end = DEFAULT_RATE_WINDOW_END;
        w.enabled = false;
    }
    Ok(w)
}

/// 시간대 시작·끝 한 칸: `0..1440`의 정수만 받고 그 밖의 값은 `fallback`.
fn window_minute(v: Option<serde_json::Value>, fallback: u16) -> u16 {
    v.as_ref()
        .and_then(serde_json::Value::as_u64)
        .and_then(|n| u16::try_from(n).ok())
        .filter(|&n| n < MINUTES_PER_DAY)
        .unwrap_or(fallback)
}

fn window_start_or_default<'de, D>(d: D) -> Result<u16, D::Error>
where
    D: Deserializer<'de>,
{
    Ok(window_minute(
        Option::<serde_json::Value>::deserialize(d)?,
        DEFAULT_RATE_WINDOW_START,
    ))
}

fn window_end_or_default<'de, D>(d: D) -> Result<u16, D::Error>
where
    D: Deserializer<'de>,
{
    Ok(window_minute(
        Option::<serde_json::Value>::deserialize(d)?,
        DEFAULT_RATE_WINDOW_END,
    ))
}

/// 최근 VOD에 넣는다. 같은 URL은 지우고 맨 앞에 넣은 뒤 5개로 자른다. `last_url`도 바꾼다.
///
/// 제목이 50자(char)를 넘으면 47자 + `...`(spec §7.2, 바이트로 잘라 한글이 깨지던 버그 수정).
pub fn add_recent_vod(s: &mut UserSettings, url: &str, title: &str) {
    add_recent_vod_with(s, url, title, None, None);
}

/// `add_recent_vod`에 종류·날짜를 함께 적는다(최근 영상 둘째 줄 "{kind} · {date}").
pub fn add_recent_vod_with(
    s: &mut UserSettings,
    url: &str,
    title: &str,
    kind: Option<RecentKind>,
    date: Option<&str>,
) {
    let title = if title.chars().count() > RECENT_TITLE_MAX_CHARS {
        let mut t: String = title.chars().take(RECENT_TITLE_KEEP_CHARS).collect();
        t.push_str("...");
        t
    } else {
        title.to_string()
    };
    s.recent_vods.retain(|v| v.url != url);
    s.recent_vods.insert(
        0,
        RecentVod {
            url: url.to_string(),
            title,
            kind,
            date: date
                .map(str::trim)
                .filter(|d| !d.is_empty())
                .map(str::to_string),
        },
    );
    s.recent_vods.truncate(MAX_RECENT_VODS);
    s.last_url = Some(url.to_string());
}

/// 설정 저장소. 앱에 하나만 두고 모든 읽기·쓰기를 이것으로 한다.
#[derive(Debug)]
pub struct SettingsStore {
    dir: PathBuf,
    current: Mutex<State>,
}

#[derive(Debug)]
struct State {
    settings: UserSettings,
    /// 디스크의 `settings.json`이 아직 옛(Go) 형식이다. 첫 쓰기 전에 `.v1`로 복사한다.
    legacy_on_disk: bool,
}

impl SettingsStore {
    /// `{dir}/settings.json`을 읽는다.
    ///
    /// - 없으면 기본값(파일은 첫 `update` 때 만든다).
    /// - JSON이 깨졌거나 형식이 맞지 않으면 `settings.json.bad-{unix_ts}`로 옮기고 기본값.
    /// - 그 밖의 읽기 오류(권한 등)는 `Io`. 이때는 아무것도 옮기지 않는다.
    /// - 깨진 파일을 옮기지 못하면(재시도 뒤에도 잠김 등) `Err`다. 기본값으로 계속하면 첫 `update`가
    ///   백업 없이 덮어쓰기 때문이다.
    /// - `schemaVersion`이 없으면(옛 Go 형식) 읽을 수 있는 키만 읽고, 첫 `update` 직전에 원본을
    ///   `settings.json.v1`로 복사한다.
    pub fn open(dir: PathBuf) -> Result<Self, Error> {
        let path = dir.join(SETTINGS_FILE);
        let (settings, legacy_on_disk) = match std::fs::read(&path) {
            Ok(bytes) => match parse_with_version(&bytes) {
                Ok(v) => v,
                Err(e) => {
                    let bad = backup_corrupt(&path)?;
                    tracing::warn!(error = %e, backup = %bad.display(), "깨진 설정 파일을 옮기고 기본값으로 시작");
                    (UserSettings::default(), false)
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (UserSettings::default(), false),
            Err(e) => return Err(map_io_error("read", &path, e)),
        };
        Ok(SettingsStore {
            dir,
            current: Mutex::new(State {
                settings,
                legacy_on_disk,
            }),
        })
    }

    /// 설정 폴더.
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// 설정 파일 경로.
    pub fn path(&self) -> PathBuf {
        self.dir.join(SETTINGS_FILE)
    }

    /// 현재 설정(복사본).
    pub fn get(&self) -> UserSettings {
        self.lock().settings.clone()
    }

    /// 잠금을 쥔 채 `f`로 고치고 파일에 원자적으로 쓴다. 쓰기에 실패하면 메모리 값도 바뀌지 않는다.
    pub fn update<F: FnOnce(&mut UserSettings)>(&self, f: F) -> Result<UserSettings, Error> {
        let mut guard = self.lock();
        let mut next = guard.settings.clone();
        f(&mut next);
        next.schema_version = SCHEMA_VERSION;
        std::fs::create_dir_all(&self.dir).map_err(|e| map_io_error("create dir", &self.dir, e))?;
        let bytes = serde_json::to_vec_pretty(&next)
            .map_err(|e| Error::Settings(format!("설정 직렬화 실패: {e}")))?;
        if guard.legacy_on_disk {
            preserve_legacy(&self.dir)?;
            guard.legacy_on_disk = false;
        }
        atomic_write(&self.path(), &bytes)?;
        guard.settings = next.clone();
        Ok(next)
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        // 다른 스레드가 `f` 안에서 패닉해도 값은 쓰기 전 상태 그대로다.
        self.current.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// 설정 JSON을 읽는다. 모르는 키는 무시한다.
///
/// 최상위가 object가 아니면(serde는 배열도 struct로 읽는다) 깨진 파일로 본다.
pub(crate) fn parse(bytes: &[u8]) -> Result<UserSettings, Error> {
    parse_object(bytes).map_err(|e| Error::Settings(format!("settings.json: {e}")))
}

/// 설정을 읽고, `schemaVersion` 키가 없는(옛 형식) 파일인지도 돌려준다.
fn parse_with_version(bytes: &[u8]) -> Result<(UserSettings, bool), Error> {
    let s = parse(bytes)?;
    let v: serde_json::Value = serde_json::from_slice(bytes)
        .map_err(|e| Error::Settings(format!("settings.json: {e}")))?;
    Ok((s, v.get("schemaVersion").is_none()))
}

/// 옛 형식 `settings.json`을 `settings.json.v1`로 복사한다.
///
/// `.v1`이 이미 있으면 덮어쓰지 않는다(`import_legacy`가 읽는 처음 원본). 내용이 다르면(옛 앱을 다시
/// 써서 옛 형식 파일이 또 생긴 경우) `settings.json.v1-{unix_ts}`(겹치면 `-1`, `-2` …)로 따로 남긴다.
fn preserve_legacy(dir: &Path) -> Result<(), Error> {
    let src = dir.join(SETTINGS_FILE);
    let bytes = match std::fs::read(&src) {
        Ok(b) => b,
        // 그사이 누가 지웠으면 보존할 것이 없다.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(map_io_error("read", &src, e)),
    };
    let first = dir.join(LEGACY_BACKUP_FILE);
    let dst = match std::fs::read(&first) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => first,
        Ok(old) if old == bytes => return Ok(()),
        Ok(_) => unique_sibling(&first, "-"),
        Err(e) => return Err(map_io_error("read", &first, e)),
    };
    atomic_write(&dst, &bytes)
}

/// `{path}{sep}{unix_ts}`, 이미 있으면 `-1`, `-2` …를 붙인 없는 경로.
fn unique_sibling(path: &Path, sep: &str) -> PathBuf {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut p = with_suffix(path, &format!("{sep}{ts}"));
    let mut n = 1;
    while p.exists() {
        p = with_suffix(path, &format!("{sep}{ts}-{n}"));
        n += 1;
    }
    p
}

/// 최상위가 JSON object일 때만 `T`로 읽는다.
pub(crate) fn parse_object<T: serde::de::DeserializeOwned>(
    bytes: &[u8],
) -> Result<T, serde_json::Error> {
    use serde::de::Error as _;
    let v: serde_json::Value = serde_json::from_slice(bytes)?;
    if !v.is_object() {
        return Err(serde_json::Error::custom("최상위가 object가 아닙니다"));
    }
    serde_json::from_value(v)
}

/// 깨진 설정 파일을 `{이름}.bad-{unix_ts}`(겹치면 `-1`, `-2` …)로 옮긴다.
///
/// Windows 일시 잠금은 `rename_with_retry`로 재시도한다.
fn backup_corrupt(path: &Path) -> Result<PathBuf, Error> {
    let bad = unique_sibling(path, ".bad-");
    rename_with_retry(path, &bad)?;
    Ok(bad)
}

/// 경로 뒤에 접미사를 붙인다. UTF-8이 아닌 경로도 바이트 그대로 둔다(`display()`는 손실이 있다).
fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut s: OsString = path.as_os_str().to_owned();
    s.push(suffix);
    PathBuf::from(s)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(dir: &Path) -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        v.sort();
        v
    }

    /// 원본이 없으면 보존할 것이 없어 성공이고, 읽을 수 없으면 오류다.
    #[test]
    fn preserve_legacy_source_missing_or_unreadable() {
        let dir = tempfile::tempdir().unwrap();
        preserve_legacy(dir.path()).unwrap();
        assert!(names(dir.path()).is_empty());
        std::fs::create_dir(dir.path().join(SETTINGS_FILE)).unwrap();
        assert!(matches!(
            preserve_legacy(dir.path()),
            Err(Error::Io { op: "read", .. })
        ));
        assert_eq!(names(dir.path()), [SETTINGS_FILE]);
    }

    /// `.v1`이 없으면 만들고, 같으면 그대로 두고, 다르면 따로 남긴다. `.v1`을 읽을 수 없으면 오류다.
    #[test]
    fn preserve_legacy_backup_rules() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join(SETTINGS_FILE);
        let v1 = dir.path().join(LEGACY_BACKUP_FILE);
        std::fs::write(&src, b"one").unwrap();
        preserve_legacy(dir.path()).unwrap();
        assert_eq!(std::fs::read(&v1).unwrap(), b"one");
        assert_eq!(names(dir.path()).len(), 2);

        // 같은 내용이면 새 파일을 만들지 않는다.
        preserve_legacy(dir.path()).unwrap();
        assert_eq!(names(dir.path()).len(), 2);

        // 다른 내용이면 원본 `.v1`은 두고 `.v1-{ts}`로 남긴다.
        std::fs::write(&src, b"two").unwrap();
        preserve_legacy(dir.path()).unwrap();
        assert_eq!(std::fs::read(&v1).unwrap(), b"one");
        let extra: Vec<String> = names(dir.path())
            .into_iter()
            .filter(|n| n.starts_with("settings.json.v1-"))
            .collect();
        assert_eq!(extra.len(), 1, "{extra:?}");
        assert_eq!(std::fs::read(dir.path().join(&extra[0])).unwrap(), b"two");

        // `.v1`을 읽을 수 없으면(디렉터리) 덮어쓰지 않고 읽기 오류다.
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(SETTINGS_FILE), b"x").unwrap();
        std::fs::create_dir(dir.path().join(LEGACY_BACKUP_FILE)).unwrap();
        assert!(matches!(
            preserve_legacy(dir.path()),
            Err(Error::Io { op: "read", .. })
        ));
    }

    /// 같은 초에 이미 있는 이름은 `-1`, `-2` …로 피한다.
    #[test]
    fn unique_sibling_skips_taken_names() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().join("f");
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        // 시계가 넘어가도 겹치도록 앞뒤 몇 초를 미리 채운다.
        for ts in now - 2..now + 5 {
            std::fs::write(with_suffix(&base, &format!("-{ts}")), b"").unwrap();
            std::fs::write(with_suffix(&base, &format!("-{ts}-1")), b"").unwrap();
        }
        let p = unique_sibling(&base, "-");
        assert!(!p.exists());
        assert!(p.to_string_lossy().ends_with("-2"), "{}", p.display());
    }

    #[test]
    fn defaults() {
        let s = UserSettings::default();
        assert_eq!(s.schema_version, 2);
        assert_eq!(s.segment_concurrency, 4);
        assert_eq!(s.max_parallel_downloads, 2);
        assert!(!s.auto_resume_interrupted);
        assert_eq!(parse(b"{}").unwrap(), s);
    }

    #[test]
    fn camel_case_keys_round_trip() {
        let mut s = UserSettings {
            download_folder: Some("/tmp/x".into()),
            use_naver_cookies: true,
            last_quality_label: Some("720p".into()),
            segment_concurrency: 6,
            max_parallel_downloads: 3,
            auto_resume_interrupted: true,
            ..Default::default()
        };
        add_recent_vod(&mut s, "https://chzzk.naver.com/video/1", "제목");
        let v: serde_json::Value = serde_json::to_value(&s).unwrap();
        for k in [
            "schemaVersion",
            "downloadFolder",
            "useNaverCookies",
            "lastQualityLabel",
            "lastUrl",
            "recentVods",
            "segmentConcurrency",
            "maxParallelDownloads",
            "autoResumeInterrupted",
            "importedFrom",
        ] {
            assert!(v.get(k).is_some(), "{k}");
        }
        assert_eq!(parse(&serde_json::to_vec(&s).unwrap()).unwrap(), s);
    }

    #[test]
    fn empty_and_zero_values() {
        let s = parse(
            br#"{"downloadFolder":"","lastQualityLabel":" ","lastUrl":null,
                 "recentVods":null,"segmentConcurrency":0}"#,
        )
        .unwrap();
        assert_eq!(s.download_folder, None);
        assert_eq!(s.last_quality_label, None);
        assert_eq!(s.last_url, None);
        assert!(s.recent_vods.is_empty());
        assert_eq!(s.segment_concurrency, 4);
    }

    /// 범위 밖·음수·숫자 아닌 동시 요청 수는 그 필드만 기본값이 되고 나머지는 남는다.
    #[test]
    fn out_of_range_concurrency_keeps_rest() {
        for raw in ["300", "-1", "1.5", "\"8\"", "256"] {
            let s = parse(
                format!(r#"{{"downloadFolder":"/x","segmentConcurrency":{raw}}}"#).as_bytes(),
            )
            .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
            assert_eq!(s.segment_concurrency, 4, "{raw}");
        }
        assert_eq!(
            parse(br#"{"segmentConcurrency":255}"#)
                .unwrap()
                .segment_concurrency,
            255
        );
    }

    /// 동시 작업 수: 정수는 1~3으로 자르고, 그 밖은 그 필드만 기본값(2)이다. 나머지 키는 남는다.
    #[test]
    fn parallel_downloads_is_clamped_or_default() {
        for (raw, want) in [
            ("1", 1),
            ("2", 2),
            ("3", 3),
            ("4", 3),
            ("300", 3),
            ("0", 2),
            ("-1", 2),
            ("1.5", 2),
            ("\"3\"", 2),
            ("null", 2),
        ] {
            let s = parse(
                format!(r#"{{"downloadFolder":"/x","maxParallelDownloads":{raw}}}"#).as_bytes(),
            )
            .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.max_parallel_downloads, want, "{raw}");
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
        }
        assert!(
            parse(br#"{"autoResumeInterrupted":true}"#)
                .unwrap()
                .auto_resume_interrupted
        );
    }

    /// 속도 상한 두 키(rate-limit.md §5.1): 없는 키는 끔(옛 설정 파일이 그대로 읽힌다), 양의 정수는 최소로 올려서 읽고,
    /// 0·음수·소수·문자열·불리언은 끔이다. 나머지 키는 남는다.
    #[test]
    fn rate_limit_keys_default_off_and_lenient() {
        let d = UserSettings::default();
        assert_eq!((d.total_rate_limit, d.job_rate_limit), (None, None));
        assert_eq!(MIN_RATE_LIMIT_BPS, 1_000_000);
        for (raw, want) in [
            ("", None),
            (r#","totalRateLimit":null"#, None),
            (r#","totalRateLimit":0"#, None),
            (r#","totalRateLimit":-5"#, None),
            (r#","totalRateLimit":1.5"#, None),
            (r#","totalRateLimit":5e6"#, None),
            (r#","totalRateLimit":"5000000""#, None),
            (r#","totalRateLimit":true"#, None),
            (r#","totalRateLimit":1"#, Some(MIN_RATE_LIMIT_BPS)),
            (r#","totalRateLimit":999999"#, Some(MIN_RATE_LIMIT_BPS)),
            (r#","totalRateLimit":1000000"#, Some(1_000_000)),
            (r#","totalRateLimit":1048576"#, Some(1_048_576)),
            (r#","totalRateLimit":5000000"#, Some(5_000_000)),
            (r#","totalRateLimit":18446744073709551615"#, Some(u64::MAX)),
        ] {
            let s = parse(format!(r#"{{"downloadFolder":"/x"{raw}}}"#).as_bytes())
                .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.total_rate_limit, want, "{raw}");
            assert_eq!(s.job_rate_limit, None, "{raw}: 다른 키는 그대로 끔");
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
            // 작업마다 키도 같은 규칙이다.
            let j = raw.replace("totalRateLimit", "jobRateLimit");
            let s = parse(format!(r#"{{"downloadFolder":"/x"{j}}}"#).as_bytes()).unwrap();
            assert_eq!(s.job_rate_limit, want, "{j}");
            assert_eq!(s.total_rate_limit, None, "{j}");
        }
        // 저장했다 다시 읽어도 같다.
        let on = UserSettings {
            total_rate_limit: Some(5_000_000),
            job_rate_limit: Some(2_000_000),
            ..Default::default()
        };
        assert_eq!(parse(&serde_json::to_vec(&on).unwrap()).unwrap(), on);
        // 옛 설정 파일(키 없음)은 그대로 읽힌다.
        let old = parse(br#"{"schemaVersion":2,"keepAwake":false}"#).unwrap();
        assert_eq!((old.total_rate_limit, old.job_rate_limit), (None, None));
        assert!(!old.keep_awake);
    }

    #[test]
    fn normalize_rate_limit_rules() {
        assert_eq!(normalize_rate_limit(0), None);
        assert_eq!(normalize_rate_limit(1), Some(MIN_RATE_LIMIT_BPS));
        assert_eq!(
            normalize_rate_limit(MIN_RATE_LIMIT_BPS),
            Some(MIN_RATE_LIMIT_BPS)
        );
        assert_eq!(normalize_rate_limit(7_000_000), Some(7_000_000));
    }

    /// 잠자기 방지: 없는 키·모르는 값은 켜짐, `false`만 꺼짐. 나머지 키는 남는다.
    #[test]
    fn keep_awake_defaults_to_true() {
        assert!(UserSettings::default().keep_awake);
        for (raw, want) in [
            ("", true),
            (r#","keepAwake":true"#, true),
            (r#","keepAwake":false"#, false),
            (r#","keepAwake":null"#, true),
            (r#","keepAwake":"no""#, true),
            (r#","keepAwake":0"#, true),
        ] {
            let s = parse(format!(r#"{{"downloadFolder":"/x"{raw}}}"#).as_bytes())
                .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.keep_awake, want, "{raw}");
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
        }
        let off = UserSettings {
            keep_awake: false,
            ..Default::default()
        };
        assert_eq!(parse(&serde_json::to_vec(&off).unwrap()).unwrap(), off);
    }

    /// mp4 메타데이터 넣기: `keep_awake`와 같은 규칙이다(없는 키·모르는 값은 켜짐, `false`만 꺼짐). 나머지 키는 남는다.
    #[test]
    fn embed_metadata_defaults_to_true() {
        assert!(UserSettings::default().embed_metadata);
        for (raw, want) in [
            ("", true),
            (r#","embedMetadata":true"#, true),
            (r#","embedMetadata":false"#, false),
            (r#","embedMetadata":null"#, true),
            (r#","embedMetadata":"no""#, true),
            (r#","embedMetadata":0"#, true),
        ] {
            let s = parse(format!(r#"{{"downloadFolder":"/x"{raw}}}"#).as_bytes())
                .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.embed_metadata, want, "{raw}");
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
        }
        let off = UserSettings {
            embed_metadata: false,
            ..Default::default()
        };
        assert_eq!(parse(&serde_json::to_vec(&off).unwrap()).unwrap(), off);
        // 옛 설정 파일(이 키가 없다)을 읽어도 켜짐이다
        assert!(
            parse(&serde_json::to_vec(&serde_json::json!({"keepAwake": false})).unwrap())
                .unwrap()
                .embed_metadata
        );
    }

    /// 알림 두 키(f4, DC-F4.1·AC-F4-01): 없는 키·null·문자열·숫자는 켜짐, `false`만 꺼짐, 왕복. 나머지 키는 남는다.
    #[test]
    fn notify_keys_default_to_true() {
        let d = UserSettings::default();
        assert!(d.notify_completed && d.notify_problems);
        for key in ["notifyCompleted", "notifyProblems"] {
            for (raw, want) in [
                (String::new(), true),
                (format!(r#","{key}":true"#), true),
                (format!(r#","{key}":false"#), false),
                (format!(r#","{key}":null"#), true),
                (format!(r#","{key}":"off""#), true),
                (format!(r#","{key}":0"#), true),
            ] {
                let s = parse(format!(r#"{{"downloadFolder":"/x"{raw}}}"#).as_bytes())
                    .unwrap_or_else(|e| panic!("{raw}: {e}"));
                let got = if key == "notifyCompleted" {
                    s.notify_completed
                } else {
                    s.notify_problems
                };
                assert_eq!(got, want, "{raw}");
                assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
            }
        }
        // 둘이 서로를 건드리지 않는다
        let s = parse(br#"{"notifyCompleted":false}"#).unwrap();
        assert!(!s.notify_completed && s.notify_problems);
        // 왕복(하나씩·둘 다 끔)
        for (c, p) in [(false, true), (true, false), (false, false)] {
            let v = UserSettings {
                notify_completed: c,
                notify_problems: p,
                ..Default::default()
            };
            let json = serde_json::to_value(&v).unwrap();
            assert_eq!(json["notifyCompleted"], serde_json::json!(c));
            assert_eq!(json["notifyProblems"], serde_json::json!(p));
            assert_eq!(parse(&serde_json::to_vec(&v).unwrap()).unwrap(), v);
        }
        // 형식 버전은 그대로다(DC-F4.9)
        assert_eq!(d.schema_version, SCHEMA_VERSION);
    }

    /// 저장 위치 묻기 두 키(f5, DC-F5.5·F5.7·AC-F5-06): 키 없음 → 꺼짐·마지막 폴더 없음, 잘못된 값은 무시(파일은
    /// 깨지지 않고 다른 키는 남는다), 왕복, 형식 버전 그대로.
    #[test]
    fn ask_folder_keys_default_and_lenient() {
        let d = UserSettings::default();
        assert!(!d.ask_download_folder);
        assert_eq!(d.last_ask_folder, None);
        for (raw, want) in [
            ("", false),
            (r#","askDownloadFolder":true"#, true),
            (r#","askDownloadFolder":false"#, false),
            (r#","askDownloadFolder":null"#, false),
            (r#","askDownloadFolder":"on""#, false),
            (r#","askDownloadFolder":1"#, false),
            (r#","askDownloadFolder":{}"#, false),
        ] {
            let s = parse(format!(r#"{{"downloadFolder":"/x"{raw}}}"#).as_bytes())
                .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.ask_download_folder, want, "{raw}");
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
        }
        for (raw, want) in [
            ("", None),
            (r#","lastAskFolder":"/v/picked""#, Some("/v/picked")),
            (r#","lastAskFolder":null"#, None),
            (r#","lastAskFolder":"""#, None),
            (r#","lastAskFolder":"   ""#, None),
            (r#","lastAskFolder":3"#, None),
            (r#","lastAskFolder":["/v"]"#, None),
            (r#","lastAskFolder":{"p":"/v"}"#, None),
        ] {
            let s = parse(format!(r#"{{"downloadFolder":"/x"{raw}}}"#).as_bytes())
                .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.last_ask_folder.as_deref(), want.map(Path::new), "{raw}");
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
        }
        // 왕복
        let v = UserSettings {
            ask_download_folder: true,
            last_ask_folder: Some(PathBuf::from("/v/picked")),
            ..Default::default()
        };
        let json = serde_json::to_value(&v).unwrap();
        assert_eq!(json["askDownloadFolder"], serde_json::json!(true));
        assert_eq!(json["lastAskFolder"], serde_json::json!("/v/picked"));
        assert_eq!(parse(&serde_json::to_vec(&v).unwrap()).unwrap(), v);
        assert_eq!(d.schema_version, SCHEMA_VERSION);
    }

    /// 시간대별 속도 제한(f7 DC-F7.2, AC-F7-06): 키 없음 → 꺼짐(기본 08:00~20:00, 시간대 값 끔), 잘못된 값은 칸마다
    /// 기본값(파일은 깨지지 않고 다른 키는 남는다), 시간대 값도 `normalize_rate_limit` 하한, 왕복, 형식 버전 그대로.
    #[test]
    fn rate_window_key_default_and_lenient() {
        let d = UserSettings::default();
        assert_eq!(
            d.rate_window,
            RateWindow {
                enabled: false,
                start: 480,
                end: 1200,
                total_rate_limit: None
            }
        );
        // 키 없음·객체가 아닌 값 → 기본값
        for raw in [
            "",
            r#","rateWindow":null"#,
            r#","rateWindow":true"#,
            r#","rateWindow":"22:00""#,
            r#","rateWindow":[1,2]"#,
            r#","rateWindow":{}"#,
        ] {
            let s = parse(format!(r#"{{"downloadFolder":"/x"{raw}}}"#).as_bytes())
                .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.rate_window, RateWindow::default(), "{raw}");
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
        }
        // 칸마다 너그럽게: 다른 칸은 남는다
        for (raw, want) in [
            (
                r#"{"enabled":true,"start":1320,"end":360,"totalRateLimit":2000000}"#,
                (true, 1320, 360, Some(2_000_000)),
            ),
            (
                r#"{"enabled":"yes","start":1320,"end":360}"#,
                (false, 1320, 360, None),
            ),
            (
                r#"{"enabled":true,"start":1440,"end":-1}"#,
                (true, 480, 1200, None),
            ),
            (
                r#"{"enabled":true,"start":"60","end":1.5}"#,
                (true, 480, 1200, None),
            ),
            (
                r#"{"enabled":true,"start":0,"end":1439,"totalRateLimit":1}"#,
                (true, 0, 1439, Some(MIN_RATE_LIMIT_BPS)),
            ),
            (
                r#"{"enabled":true,"totalRateLimit":0}"#,
                (true, 480, 1200, None),
            ),
            (
                r#"{"enabled":true,"totalRateLimit":"5000000"}"#,
                (true, 480, 1200, None),
            ),
            (
                r#"{"enabled":false,"start":60,"end":120,"totalRateLimit":3000000}"#,
                (false, 60, 120, Some(3_000_000)),
            ),
            // 시작 == 끝(손으로 고친 파일): 시각은 기본값, 끈다(시간대 값은 남는다). 칸 하나가 기본값으로
            // 읽혀 상대와 같아진 경우도 같다
            (
                r#"{"enabled":true,"start":600,"end":600,"totalRateLimit":2000000}"#,
                (false, 480, 1200, Some(2_000_000)),
            ),
            (
                r#"{"enabled":true,"start":"x","end":480}"#,
                (false, 480, 1200, None),
            ),
        ] {
            let s = parse(format!(r#"{{"downloadFolder":"/x","rateWindow":{raw}}}"#).as_bytes())
                .unwrap_or_else(|e| panic!("{raw}: {e}"));
            let w = &s.rate_window;
            assert_eq!(
                (w.enabled, w.start, w.end, w.total_rate_limit),
                want,
                "{raw}"
            );
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
        }
        // 왕복(끈 상태도 값이 남는다)
        let v = UserSettings {
            rate_window: RateWindow {
                enabled: false,
                start: 1380,
                end: 420,
                total_rate_limit: Some(4_000_000),
            },
            ..Default::default()
        };
        let json = serde_json::to_value(&v).unwrap();
        assert_eq!(
            json["rateWindow"],
            serde_json::json!({"enabled": false, "start": 1380, "end": 420, "totalRateLimit": 4000000})
        );
        assert_eq!(parse(&serde_json::to_vec(&v).unwrap()).unwrap(), v);
        assert_eq!(d.schema_version, SCHEMA_VERSION);
    }

    /// `in_window` 표(AC-F7-06): 시작 포함·끝 제외·자정 넘김, 같은 값은 빈 구간.
    #[test]
    fn in_window_table() {
        for (start, end, minute, want) in [
            // 같은 날 구간 08:00~20:00
            (480, 1200, 479, false),
            (480, 1200, 480, true),
            (480, 1200, 1199, true),
            (480, 1200, 1200, false),
            (480, 1200, 0, false),
            // 자정 넘김 23:00~06:00
            (1380, 360, 1379, false),
            (1380, 360, 1380, true),
            (1380, 360, 1439, true),
            (1380, 360, 0, true),
            (1380, 360, 359, true),
            (1380, 360, 360, false),
            (1380, 360, 720, false),
            // 자정에 시작·자정에 끝남
            (0, 360, 0, true),
            (0, 360, 360, false),
            (1320, 0, 1439, true),
            (1320, 0, 0, false),
            // 같은 값: 빈 구간
            (600, 600, 600, false),
            (600, 600, 599, false),
        ] {
            assert_eq!(
                in_window(start, end, minute),
                want,
                "[{start}, {end}) ∋ {minute}"
            );
        }
    }

    /// 합계 knob 값(DC-F7.3·F7.10): 꺼짐 → 저장값, 켬 + 안 → 시간대 값(끔이면 끔), 켬 + 밖 → 저장값, 현지 시각 모름 → 저장값.
    #[test]
    fn rate_window_effective_total() {
        let on = RateWindow {
            enabled: true,
            start: 1380,
            end: 360,
            total_rate_limit: Some(2_000_000),
        };
        let off = RateWindow {
            enabled: false,
            ..on.clone()
        };
        let saved = Some(8_000_000);
        assert_eq!(on.effective_total(saved, Some(0)), Some(2_000_000));
        assert_eq!(on.effective_total(saved, Some(720)), saved);
        assert_eq!(on.effective_total(saved, None), saved);
        assert_eq!(off.effective_total(saved, Some(0)), saved);
        assert_eq!(on.effective_total(None, Some(0)), Some(2_000_000));
        let unlimited_inside = RateWindow {
            total_rate_limit: None,
            ..on
        };
        assert_eq!(unlimited_inside.effective_total(saved, Some(0)), None);
    }

    /// 현지 시각(AC-F7-08): 같은 UTC 초에 오프셋 +540·−300·−240이 내는 분, 날짜 경계·음수 초.
    #[test]
    fn local_minute_of_day_offsets() {
        // 2026-03-08T06:30:00Z(합성 시각)
        let t = 1_772_951_400;
        assert_eq!(t % 86_400, 6 * 3600 + 30 * 60);
        assert_eq!(local_minute_of_day(t, 0), 390);
        assert_eq!(local_minute_of_day(t, 540), 930);
        assert_eq!(local_minute_of_day(t, -300), 90);
        assert_eq!(local_minute_of_day(t, -240), 150);
        // 전날로 넘어감
        assert_eq!(local_minute_of_day(t, -420), 1410);
        assert_eq!(local_minute_of_day(0, -1), 1439);
        assert_eq!(local_minute_of_day(-60, 0), 1439);
        assert_eq!(local_minute_of_day(59, 0), 0);
    }

    /// 채팅 두 키(chat.md §4.4): 없는 키·모르는 값은 기본값(채팅 꺼짐, 자막은 [잠정] U2 결정 대기 `.ass`). 나머지 키는 남는다.
    #[test]
    fn chat_keys_default_and_lenient() {
        use crate::chat::SubtitleFormat;
        let d = UserSettings::default();
        assert!(!d.save_chat);
        assert_eq!(d.chat_subtitle, SubtitleFormat::Ass);
        assert_eq!(DEFAULT_CHAT_SUBTITLE, SubtitleFormat::Ass);
        for (raw, save, sub) in [
            ("", false, SubtitleFormat::Ass),
            (
                r#","saveChat":true,"chatSubtitle":"srt""#,
                true,
                SubtitleFormat::Srt,
            ),
            (
                r#","saveChat":false,"chatSubtitle":"none""#,
                false,
                SubtitleFormat::None,
            ),
            (
                r#","saveChat":"yes","chatSubtitle":"vtt""#,
                false,
                SubtitleFormat::Ass,
            ),
            (
                r#","saveChat":null,"chatSubtitle":null"#,
                false,
                SubtitleFormat::Ass,
            ),
            (r#","chatSubtitle":3"#, false, SubtitleFormat::Ass),
        ] {
            let s = parse(format!(r#"{{"downloadFolder":"/x"{raw}}}"#).as_bytes())
                .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.save_chat, save, "{raw}");
            assert_eq!(s.chat_subtitle, sub, "{raw}");
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
        }
        let v = UserSettings {
            save_chat: true,
            chat_subtitle: SubtitleFormat::None,
            ..Default::default()
        };
        let bytes = serde_json::to_vec(&v).unwrap();
        let text = String::from_utf8(bytes.clone()).unwrap();
        assert!(text.contains(r#""saveChat":true"#), "{text}");
        assert!(text.contains(r#""chatSubtitle":"none""#), "{text}");
        assert_eq!(parse(&bytes).unwrap(), v);
    }

    /// 파일명 템플릿(core.md 78): 없는 키·`null`·문자열이 아닌 값·읽을 수 없는 템플릿은 `None`(기본 이름).
    /// 나머지 키는 남고, 올바른 템플릿은 그대로 왕복한다.
    #[test]
    fn file_name_template_lenient() {
        assert_eq!(UserSettings::default().file_name_template, None);
        for (raw, want) in [
            ("", None),
            (r#","fileNameTemplate":null"#, None),
            (r#","fileNameTemplate":3"#, None),
            (r#","fileNameTemplate":["{title}"]"#, None),
            (r#","fileNameTemplate":"""#, None),
            (r#","fileNameTemplate":"{foo}""#, None),
            (r#","fileNameTemplate":"{title""#, None),
            (r#","fileNameTemplate":"{date}/{title}""#, None),
            (
                r#","fileNameTemplate":"{date}_{title}""#,
                Some("{date}_{title}"),
            ),
        ] {
            let s = parse(format!(r#"{{"downloadFolder":"/x"{raw}}}"#).as_bytes())
                .unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert_eq!(s.file_name_template.as_deref(), want, "{raw}");
            assert_eq!(s.download_folder.as_deref(), Some(Path::new("/x")), "{raw}");
        }
        let v = UserSettings {
            file_name_template: Some("{date}_{title}".into()),
            ..Default::default()
        };
        let bytes = serde_json::to_vec(&v).unwrap();
        let text = String::from_utf8(bytes.clone()).unwrap();
        assert!(
            text.contains(r#""fileNameTemplate":"{date}_{title}""#),
            "{text}"
        );
        assert_eq!(parse(&bytes).unwrap(), v);
    }

    /// 접미사는 바이트 그대로 붙는다(UTF-8이 아닌 폴더 이름).
    #[cfg(unix)]
    #[test]
    fn with_suffix_keeps_non_utf8() {
        use std::ffi::OsStr;
        use std::os::unix::ffi::OsStrExt;
        let p = Path::new(OsStr::from_bytes(b"/tmp/\xff/settings.json"));
        let got = with_suffix(p, ".bad-1");
        assert_eq!(got.as_os_str().as_bytes(), b"/tmp/\xff/settings.json.bad-1");
    }

    #[test]
    fn wrong_type_is_error() {
        assert!(matches!(parse(b"[]"), Err(Error::Settings(_))));
        assert!(matches!(
            parse(br#"{"useNaverCookies":"yes"}"#),
            Err(Error::Settings(_))
        ));
    }

    /// 크래시 보고 동의 키(f2 DC-F2.5, AC-F2-15): 옛 파일 → 꺼짐·판 0, 손으로 고친 값은 너그럽게, 판 비교로 유효 여부
    #[test]
    fn guide_keys_default_and_lenient() {
        let read = |json: &str| {
            let s = parse(json.as_bytes()).unwrap();
            (s.guide, s.guide_tip_seen, s.segment_concurrency)
        };
        assert_eq!(read(r#"{"segmentConcurrency":6}"#), (None, false, 6));
        assert_eq!(read(r#"{"guide":null}"#).0, None);
        for (text, want) in [
            ("\"installed\"", Guide::Installed),
            ("\"updated\"", Guide::Updated),
            ("\"done\"", Guide::Done),
            ("\"later\"", Guide::Done),
            ("7", Guide::Done),
            ("{}", Guide::Done),
        ] {
            // 모르는 값 하나가 다른 설정을 밀어내지 않는다
            let json = format!(r#"{{"guide":{text},"guideTipSeen":"x","segmentConcurrency":6}}"#);
            assert_eq!(read(&json), (Some(want), false, 6), "{text}");
        }
        let s = UserSettings {
            guide: Some(Guide::Updated),
            guide_tip_seen: true,
            ..UserSettings::default()
        };
        let v = serde_json::to_value(&s).unwrap();
        assert_eq!(
            (&v["guide"], &v["guideTipSeen"]),
            (&"updated".into(), &true.into())
        );
        assert_eq!(parse(&serde_json::to_vec(&s).unwrap()).unwrap(), s);
    }

    #[test]
    fn crash_report_consent_keys() {
        // 옛 settings.json(두 키 없음)·Go 형식
        for old in [
            &b"{}"[..],
            br#"{"schemaVersion":2,"useNaverCookies":false}"#,
            br#"{"downloadFolder":""}"#,
        ] {
            let s = parse(old).unwrap();
            assert!(!s.crash_report_auto);
            assert_eq!(s.crash_report_consent_rev, 0);
            assert!(!s.crash_report_auto_effective());
        }
        // 손으로 고친 값: 불리언·정수가 아니면 기본값(파일 전체를 버리지 않는다)
        let s = parse(br#"{"crashReportAuto":"yes","crashReportConsentRev":-1}"#).unwrap();
        assert!(!s.crash_report_auto);
        assert_eq!(s.crash_report_consent_rev, 0);
        // 판 비교: 지금 판 이상만 유효, 더 낮은 판은 자동 꺼짐 취급
        let on = |rev: u32| UserSettings {
            crash_report_auto: true,
            crash_report_consent_rev: rev,
            ..UserSettings::default()
        };
        assert!(on(CRASH_CONSENT_REV).crash_report_auto_effective());
        assert!(on(CRASH_CONSENT_REV + 1).crash_report_auto_effective());
        assert!(!on(CRASH_CONSENT_REV - 1).crash_report_auto_effective());
        let off = UserSettings {
            crash_report_consent_rev: CRASH_CONSENT_REV,
            ..UserSettings::default()
        };
        assert!(!off.crash_report_auto_effective());
        // 키 이름과 왕복, 형식 버전은 그대로
        let v = serde_json::to_value(on(CRASH_CONSENT_REV)).unwrap();
        assert_eq!(v["crashReportAuto"], serde_json::json!(true));
        assert_eq!(
            v["crashReportConsentRev"],
            serde_json::json!(CRASH_CONSENT_REV)
        );
        assert_eq!(v["schemaVersion"], serde_json::json!(SCHEMA_VERSION));
        assert_eq!(SCHEMA_VERSION, 2);
        assert_eq!(
            parse(&serde_json::to_vec(&v).unwrap()).unwrap(),
            on(CRASH_CONSENT_REV)
        );
    }
}
