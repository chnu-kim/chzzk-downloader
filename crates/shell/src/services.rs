//! 앱 경로와 설정 서비스(docs/design/app.md §3 "쿠키 토글은 클라이언트 교체", §7.2).
//!
//! - **`AppPaths`**: Tauri가 준 폴더로 만든다. 기본 저장 폴더는 `비디오/<이름>` → `다운로드/<이름>` →
//!   `홈/<이름>` → `{data}/downloads` 순서다(§16, platform §16.1). Tauri에 의존하지 않도록 OS 폴더는 인자로 받는다.
//! - **`SettingsService`**: `SettingsStore`(settings.json)·`CredentialStore`(credentials.json)·코어 클라이언트를
//!   한곳에서 관리한다. 코어 `Chzzk`는 만들 때 쿠키를 굳히므로, 쿠키 사용 여부·쿠키 값이 바뀌면 **새 클라이언트를
//!   먼저 만들고 → 저장하고 → 바꿔 끼운다**. 만들기에 실패하면(헤더로 보낼 수 없는 쿠키) 아무것도 저장하지 않고,
//!   저장에 실패하면 바꿔 끼우지 않는다. 실행 중인 작업은 시작할 때 받은 `Arc`를 끝까지 쓴다.
//!   쿠키에 닿는 변경은 `ops` 잠금 하나로 줄 세워 파일과 클라이언트가 어긋나지 않게 한다.
//! - **첫 실행 가져오기**: `settings.json`이 없던 첫 실행에만 옛(Go) 설정 폴더를 찾아 **적용하지 않고**
//!   후보로 둔다(D3). `settings.json`은 처음 연 자리에서 바로 만든다(`guide` 첫 값).
//! - 쿠키 값은 `SettingsDto`·오류 메시지·로그 어디에도 넣지 않는다(`tests/secrets.rs`).

use std::collections::VecDeque;
use std::fmt;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError, RwLock};
use std::time::Duration;

use chzzk_core::download::MAX_CONCURRENCY;
use chzzk_core::mpd::AUDIO_QUALITY_ID;
use chzzk_core::naming::{DEFAULT_TEMPLATE, parse_template};
use chzzk_core::settings::{
    MINUTES_PER_DAY, SETTINGS_FILE, local_minute_of_day, normalize_rate_limit,
};
use chzzk_core::{
    Chzzk, ClientConfig, ContentRef, CredentialStore, Guide, NaverCookies, RateWindow, Resolved,
    SettingsStore, TextScale, Theme, UserSettings, parse_content_url, url::public_page_url,
};

use crate::auth::SESSION_FILE;
use crate::backend::Backend;
use crate::data_dir;
use crate::dto::{
    EnqueueRequest, FileNameTemplatePreview, GuideAnswer, JobDto, LegacyCandidate, LegacyImportDto,
    Nullable, RateWindowDto, RateWindowPatch, ResolvedDto, SettingsDto, SettingsPatch,
};
use crate::error::AppError;
use crate::jobs::{ContentFacts, JOBS_FILE};
use crate::manager::{ClientFn, DownloadManager, JobDefaults, MAX_PARALLEL, MIN_PARALLEL};
use crate::naming_preview::{self, error_message};
use crate::ownership::OwnershipGate;
use crate::volume;

/// 기본 저장 폴더 이름(비디오·다운로드 폴더 아래). 서비스 상표도 한글도 넣지 않는다(제품명 변경).
pub const DEFAULT_FOLDER_NAME: &str = "VOD Clip Downloader";

/// 제품명 변경 전의 기본 저장 폴더 이름. 고른 상위 폴더에 이미 있으면 계속 쓴다.
pub const LEGACY_FOLDER_NAME: &str = "치지직";

/// 예전 설정 가져오기 알림에 아직 답하지 않았다는 표식(설정 폴더의 빈 파일, UI 개편 DC-71 71.1).
/// 첫 실행에 후보를 찾으면 만들고, [나중에](`answer_legacy`)·[가져오기](`import_legacy(None)`)가 지운다.
/// 있는 동안은 첫 실행이 아니어도 다시 후보를 찾는다(답하지 않고 앱을 끝냈다 다시 열면 같은 알림이 다시 보인다)
pub const LEGACY_PENDING_FILE: &str = "legacy-pending";

/// 앱의 진행률 콜백 간격(§3).
pub const PROGRESS_INTERVAL: Duration = Duration::from_millis(250);

/// 프런트가 보내는 현지 오프셋(분, 현지 − UTC)의 절댓값 상한. 실제 시간대는 UTC−12~UTC+14라 ±14시간 밖은
/// 잘못된 값으로 거부한다(f7 DC-F7.10, app.md 구현 중 변경 147).
pub const MAX_LOCAL_OFFSET_MINUTES: i32 = 14 * 60;

/// 시간대별 속도 제한의 경계 통과를 셸이 다시 보는 주기(DC-F7.3 "경계 뒤 2초 안 반영"). 앱 셸이 이 주기로
/// `SettingsService::apply_rate_limits`를 부른다.
pub const RATE_WINDOW_TICK: Duration = Duration::from_secs(1);

/// 앱 폴더.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AppPaths {
    /// 설정(`settings.json`·`credentials.json`)
    pub config: PathBuf,
    /// 데이터(`jobs.json`)
    pub data: PathBuf,
    /// 로그
    pub log: PathBuf,
    /// 다시 받을 수 있는 것(채널 목록·썸네일). 앱만 쓰는 폴더라 통째로 지워도 된다
    pub cache: PathBuf,
    /// 설정에 폴더가 없을 때 쓰는 저장 폴더
    pub default_download: PathBuf,
}

impl AppPaths {
    /// `video`·`downloads`·`home`은 OS 비디오·다운로드·홈 폴더(Tauri `video_dir()`·`download_dir()`·`home_dir()`,
    /// 없으면 `None`). 캐시는 `with_cache`로 정하지 않으면 데이터 폴더 아래다.
    pub fn new(
        config: PathBuf,
        data: PathBuf,
        log: PathBuf,
        video: Option<PathBuf>,
        downloads: Option<PathBuf>,
        home: Option<PathBuf>,
    ) -> Self {
        let default_download = default_download_folder(
            video.as_deref(),
            downloads.as_deref(),
            home.as_deref(),
            &data,
        );
        AppPaths {
            config,
            cache: data.join("cache"),
            data,
            log,
            default_download,
        }
    }

    /// 캐시 폴더를 정한다(앱은 OS의 캐시 폴더 아래 앱 전용 폴더).
    pub fn with_cache(mut self, cache: PathBuf) -> Self {
        self.cache = cache;
        self
    }
}

/// 기본 저장 폴더: `video/<이름>` → `downloads/<이름>` → `home/<이름>` → `{data}/downloads`.
///
/// `<이름>`은 `DEFAULT_FOLDER_NAME`이다. 다만 고른 상위 폴더에 옛 `LEGACY_FOLDER_NAME` 폴더가 이미 있으면 그것을
/// 쓴다. 이 값은 설정에 저장되지 않고 매번 계산하므로, 이름만 바꾸면 기존 사용자의 새 다운로드가 다른 폴더로 갈라진다.
///
/// 마지막 `{data}/downloads`는 홈 폴더조차 없을 때만 닿는 자리다(실제로는 거의 닿지 않는다). 사용자가 자기 파일을
/// 찾을 수 없는 앱 데이터 폴더 안이라 홈을 앞에 둔다(platform §16.1, X8).
///
/// OS 폴더는 절대 경로이고, UTF-8이며, 실제로 있는 폴더일 때만 쓴다. UTF-8이 아닌 폴더는 작업 목록에 저장할
/// 수 없어 매니저가 거부하므로(구현 중 변경 33) 처음부터 고르지 않는다. 기본 이름의 폴더는 첫 다운로드 때 코어가 만든다.
pub fn default_download_folder(
    video: Option<&Path>,
    downloads: Option<&Path>,
    home: Option<&Path>,
    data: &Path,
) -> PathBuf {
    [video, downloads, home]
        .into_iter()
        .flatten()
        .find(|d| d.is_absolute() && d.to_str().is_some() && d.is_dir())
        .map(|d| {
            let legacy = d.join(LEGACY_FOLDER_NAME);
            if legacy.is_dir() {
                legacy
            } else {
                d.join(DEFAULT_FOLDER_NAME)
            }
        })
        .unwrap_or_else(|| data.join("downloads"))
}

/// 첫 실행에 찾은 옛 설정 폴더.
#[derive(Clone, Debug)]
struct Candidate {
    dir: PathBuf,
    /// 쿠키 두 필드는 `legacy_candidate()`가 지금 저장 상태와 맞춰 다시 계산한다(가져오기와 같은 조건)
    dto: LegacyCandidate,
    cookies: Option<NaverCookies>,
    /// 옛 설정의 "성인 컨텐츠"(= 옛 쿠키 사용 여부)
    old_use_cookies: bool,
}

/// 설정·자격증명·코어 클라이언트.
pub struct SettingsService {
    store: SettingsStore,
    creds: CredentialStore,
    /// 쿠키를 뺀 클라이언트 설정. 클라이언트를 새로 만들 때 쿠키만 바꿔 쓴다.
    base: ClientConfig,
    client: Arc<RwLock<Arc<Chzzk>>>,
    default_download: PathBuf,
    legacy: Mutex<Option<Candidate>>,
    /// 답하지 않음 표식 파일 경로(`LEGACY_PENDING_FILE`)
    legacy_marker: PathBuf,
    /// 쿠키에 닿는 변경(사용 여부·저장·삭제·가져오기)을 줄 세운다
    ops: Mutex<()>,
    /// 프런트가 마지막으로 보낸 현지 오프셋(분). 아직 못 받았으면 `None`이고 시간대는 꺼짐 취급이다(DC-F7.10)
    local_offset: Mutex<Option<i32>>,
    /// 이번 실행에 정한 `guide` 첫 값. 저장하지 못했으면 다음 저장 때 함께 적는다([`fill_guide`])
    first_guide: Guide,
    /// 최근 카드 조회에서 알게 된 정보(앞이 오래된 것). `enqueue`가 작업에 적는다
    facts: Mutex<VecDeque<(ContentRef, ContentFacts)>>,
    /// 컨텐츠 조회 결과를 엿보는 곳(`set_resolve_observer`)
    observer: OnceLock<ResolveObserver>,
}

/// 조회 결과를 엿보는 함수. 썸네일이 그림 주소를 따로 묻지 않고 이것으로 안다(app.md 구현 중 변경 983).
pub type ResolveObserver = Arc<dyn Fn(&Resolved) + Send + Sync>;

/// `SettingsService::facts`가 기억하는 조회 수.
const RECENT_FACTS: usize = 32;

impl fmt::Debug for SettingsService {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SettingsService")
            .field("config_dir", &self.store.dir())
            .field("default_download", &self.default_download)
            .finish_non_exhaustive()
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// 안내 값이 없는 설정에 첫 값을 넣는다. 최근 영상과 마지막 주소도 이때 비운다: 보이는 화면과 지울 길이 없어졌다.
fn fill_guide(s: &mut UserSettings, first: Guide) {
    if s.guide.is_none() {
        s.guide = Some(first);
        s.recent_vods.clear();
        s.last_url = None;
    }
}

/// 앞 실행이 남긴 파일이 있는가. 설정 서비스를 가장 먼저 열므로 이번 실행이 만든 것은 아직 없다.
fn used_before(paths: &AppPaths) -> bool {
    [paths.config.join(SESSION_FILE), paths.data.join(JOBS_FILE)]
        .iter()
        .any(|p| p.try_exists().unwrap_or(false))
        || data_dir::moved_from_old(&paths.data)
}

impl SettingsService {
    /// 설정 폴더를 열고 클라이언트를 만든다.
    ///
    /// - `base`: 쿠키를 뺀 클라이언트 설정(앱은 `ClientConfig { progress_interval: PROGRESS_INTERVAL, .. }`,
    ///   테스트는 mock 서버 주소). `base.cookies`는 무시한다.
    /// - `legacy_dir`: 첫 실행 가져오기 후보를 찾을 폴더(앱은 `current_exe()`의 부모).
    /// - `credentials.json`이 깨졌거나 저장된 쿠키를 헤더로 보낼 수 없으면 쿠키 없이 시작한다(로그만).
    /// - 매니저는 이것을 연 뒤에 연다(동시 작업 수·자동 이어받기를 여기서 읽는다).
    pub fn open(
        paths: &AppPaths,
        base: ClientConfig,
        legacy_dir: Option<&Path>,
    ) -> Result<Self, AppError> {
        // 읽을 수 없으면 있는 것으로 본다(첫 실행이 아닐 수 있는데 옛 쿠키를 묻지 않게).
        let existed = paths
            .config
            .join(SETTINGS_FILE)
            .try_exists()
            .unwrap_or(true);
        let store = SettingsStore::open(paths.config.clone())?;
        // 처음 설치·업데이트를 가르는 것은 지금뿐이라 바로 저장한다
        let first_guide = if !existed {
            // 설정을 한 번도 바꾸지 않았으면 앞 버전을 썼어도 파일이 없다. 이 뒤에 여는 것들이 만드는 파일로 가른다
            if used_before(paths) {
                Guide::Updated
            } else {
                Guide::Installed
            }
        } else if store.path().try_exists().unwrap_or(true) {
            Guide::Updated
        } else {
            // 깨져서 옆으로 옮겼다
            Guide::Done
        };
        if store.get().guide.is_none()
            && let Err(e) = store.update(|s| fill_guide(s, first_guide))
        {
            tracing::warn!(error = %e, "처음 안내 상태를 저장하지 못함");
        }
        // 0.25.0은 위의 사람을 '처음 설치'로 적었다. 옮겨 온 파일이 있으면 앞 버전을 쓴 것이 확실하다
        if store.get().guide == Some(Guide::Installed)
            && data_dir::moved_from_old(&paths.data)
            && let Err(e) = store.update(|s| s.guide = Some(Guide::Updated))
        {
            tracing::warn!(error = %e, "처음 안내 상태를 바로잡지 못함");
        }
        let creds = CredentialStore::new(paths.config.clone());
        let base = ClientConfig {
            cookies: None,
            ..base
        };
        let settings = store.get();
        let cookies = if settings.use_naver_cookies {
            load_cookies(&creds)
        } else {
            None
        };
        let client = build_or_without_cookies(&base, cookies)?;

        // 첫 실행, 또는 앞 실행에서 보인 알림에 아직 답하지 않았을 때(표식 파일)만 후보를 찾는다(DC-71 71.1).
        // 표식을 읽을 수 없으면 없는 것으로 본다(답한 뒤 다시 묻지 않는 쪽).
        let pending_marker = paths.config.join(LEGACY_PENDING_FILE);
        let pending = pending_marker.try_exists().unwrap_or(false);
        let candidate = if (!existed || pending) && settings.imported_from.is_none() {
            legacy_dir.and_then(find_candidate)
        } else {
            None
        };
        if candidate.is_some() {
            // 답할 때까지 다시 묻도록 표식을 둔다
            if !pending && let Err(e) = std::fs::write(&pending_marker, b"") {
                tracing::warn!(error = %e, "예전 설정 알림 표식을 만들지 못함");
            }
        } else if pending {
            // 후보가 사라졌거나(옛 폴더를 지움) 이미 가져왔다: 표식만 남지 않게 지운다
            remove_marker(&pending_marker);
        }

        Ok(SettingsService {
            store,
            creds,
            base,
            client: Arc::new(RwLock::new(Arc::new(client))),
            default_download: paths.default_download.clone(),
            legacy: Mutex::new(candidate),
            legacy_marker: pending_marker,
            ops: Mutex::new(()),
            local_offset: Mutex::new(None),
            first_guide,
            facts: Mutex::new(VecDeque::new()),
            observer: OnceLock::new(),
        })
    }

    /// 지금 설정(코어 값).
    pub fn settings(&self) -> UserSettings {
        let mut s = self.store.get();
        fill_guide(&mut s, self.first_guide);
        s
    }

    /// 설정을 고쳐 저장한다. 이 서비스가 설정을 쓰는 길은 모두 이것이다.
    fn save(&self, f: impl FnOnce(&mut UserSettings)) -> Result<UserSettings, chzzk_core::Error> {
        self.store.update(|s| {
            fill_guide(s, self.first_guide);
            f(s);
        })
    }

    /// `get_settings`.
    pub fn get(&self) -> SettingsDto {
        self.dto(&self.settings())
    }

    /// 크래시 보고 자동 보내기가 유효한가(f2 DC-F2.5: 켜짐 + 지금 고지 판 이상). `AppInfo`·송신 모듈이 읽는다.
    pub fn crash_report_auto(&self) -> bool {
        self.settings().crash_report_auto_effective()
    }

    /// 크래시 보고 자동 보내기를 켜거나 끈다. 켜면 동의한 고지 판(`CRASH_CONSENT_REV`)을 함께 적고, 끄면 판은 그대로
    /// 둔다(다시 켜려면 어차피 동의를 거친다). 이 두 키를 쓰는 길은 이것 하나다(일반 설정 패치에 없다, DC-F2.5 개정 3).
    pub fn set_crash_report_auto(&self, on: bool) -> Result<(), AppError> {
        let _ops = lock(&self.ops);
        self.save(|s| {
            s.crash_report_auto = on;
            if on {
                s.crash_report_consent_rev = chzzk_core::CRASH_CONSENT_REV;
            }
        })?;
        Ok(())
    }

    /// 지금 클라이언트. 작업은 시작할 때 한 번 받아 끝까지 쓴다.
    pub fn client(&self) -> Arc<Chzzk> {
        Arc::clone(&self.client.read().unwrap_or_else(PoisonError::into_inner))
    }

    /// 매니저에 넘길 클라이언트 함수. 부를 때마다 그 시점의 클라이언트를 준다.
    pub fn client_fn(&self) -> ClientFn<Chzzk> {
        let c = Arc::clone(&self.client);
        Arc::new(move || Arc::clone(&c.read().unwrap_or_else(PoisonError::into_inner)))
    }

    /// 기본 저장 폴더(설정과 무관한 OS 기본값).
    pub fn default_download_folder(&self) -> &Path {
        &self.default_download
    }

    /// 실제로 쓰는 저장 폴더: 설정 폴더, 없으면 기본 폴더.
    pub fn effective_download_folder(&self) -> PathBuf {
        effective_folder(&self.settings(), &self.default_download)
    }

    /// 폴더 선택 창의 시작 폴더(f5 DC-F5.5). `initial`이 없거나 비면 `None`(지금처럼 OS가 정한다: 옛 설정 가져오기
    /// 창이 그렇게 부른다). 전체 경로의 있는 폴더면 그대로, 아니면(지운 폴더·파일·상대 경로) 기본 저장 폴더이고
    /// 그것도 없는 폴더면 `None`이다(창 라이브러리가 잘못된 경로를 조용히 무시하므로 여기서 거른다).
    pub fn folder_dialog_start(&self, initial: Option<&str>) -> Option<PathBuf> {
        let dir = Path::new(initial.map(str::trim).filter(|d| !d.is_empty())?);
        if dir.is_absolute() && dir.is_dir() {
            return Some(dir.to_path_buf());
        }
        let fallback = self.effective_download_folder();
        fallback.is_dir().then_some(fallback)
    }

    /// 작업을 추가할 때 설정에서 오는 값.
    pub fn job_defaults(&self) -> JobDefaults {
        let s = self.settings();
        JobDefaults {
            download_folder: effective_folder(&s, &self.default_download),
            segment_concurrency: s.segment_concurrency,
            chat_subtitle: s.chat_subtitle,
            embed_metadata: s.embed_metadata,
        }
    }

    /// 첫 실행에 찾은 옛 설정(적용 전). 가져오기를 적용하면 사라진다.
    pub fn legacy_candidate(&self) -> Option<LegacyCandidate> {
        let guard = lock(&self.legacy);
        let c = guard.as_ref()?;
        let mut dto = c.dto.clone();
        // `import_legacy`가 실제로 옛 쿠키를 가져올 때만 쿠키 항목을 보인다: 이미 저장된 쿠키가 있거나
        // 헤더로 쓸 수 없는 값이면 건너뛴다(그때 지금 쿠키·사용 여부가 그대로다)
        let imports = c.cookies.as_ref().is_some_and(|k| {
            !matches!(self.creds.load(), Ok(Some(_)))
                && matches!(self.try_build(Some(k.clone())), Ok(Ok(_)))
        });
        dto.has_cookies = imports;
        dto.cookies_off = imports && !c.old_use_cookies;
        Some(dto)
    }

    /// `answer_legacy`: 예전 설정 가져오기 알림의 [나중에]. 이번 실행의 후보를 지우고 표식을 지워 다음 실행에도 묻지 않는다(DC-71 71.1).
    pub fn answer_legacy(&self) {
        let _ops = lock(&self.ops);
        *lock(&self.legacy) = None;
        remove_marker(&self.legacy_marker);
    }

    /// `update_settings`. 없는 키는 그대로 둔다.
    ///
    /// - `downloadFolder`: `null`은 기본 폴더로, 문자열은 앞뒤 공백을 지운 절대 경로여야 한다(아니면 `invalidInput`).
    /// - `useNaverCookies: true`는 저장된 쿠키가 있어야 한다(아니면 `invalidInput`). 바뀌면 클라이언트를 바꾼다.
    /// - `segmentConcurrency`는 1~8, `maxParallelDownloads`는 1~3으로 자른다.
    /// - `fileNameTemplate`: `null`은 기본 규칙으로, 문자열은 `parse_template`으로 다시 읽어 실패하면 `invalidInput`
    ///   (저장된 값은 그대로)이고, 기본 템플릿 문자열과 같으면 `None`으로 저장한다.
    ///
    /// 동시 작업 수를 매니저에 반영하려면 `update_and_apply`를 쓴다.
    pub fn update(&self, patch: SettingsPatch) -> Result<SettingsDto, AppError> {
        let ops = lock(&self.ops);
        self.update_locked(&ops, patch)
    }

    /// `ops` 잠금을 쥔 채 부른다.
    fn update_locked(
        &self,
        _ops: &MutexGuard<'_, ()>,
        patch: SettingsPatch,
    ) -> Result<SettingsDto, AppError> {
        if patch.guide_tip_seen == Some(false) {
            return Err(AppError::invalid_input("안내를 다시 켤 수 없습니다"));
        }
        let folder = match patch.download_folder {
            Nullable::Keep => None,
            Nullable::Clear => Some(None),
            Nullable::Set(s) => Some(Some(absolute_dir(&s, "저장 폴더")?)),
        };
        // 템플릿은 저장 전에 한 번 더 읽는다(화면이 먼저 막으므로 가드다). 기본 템플릿 문자열은 `None`으로 저장한다.
        let template = match patch.file_name_template {
            Nullable::Keep => None,
            Nullable::Clear => Some(None),
            Nullable::Set(s) => Some(normalize_template(&s)?),
        };
        let last_ask = match patch.last_ask_folder {
            Nullable::Keep => None,
            Nullable::Clear => Some(None),
            Nullable::Set(s) => Some(Some(absolute_dir(&s, "고른 폴더")?)),
        };
        let current = self.settings();
        let window = match &patch.rate_window {
            None => None,
            Some(p) => Some(patched_window(&current.rate_window, p)?),
        };
        let before = effective_folder(&current, &self.default_download);
        // 실제로 쿠키를 보내는지와 비교한다. 설정은 켜짐인데 저장 쿠키를 못 읽어 쿠키 없이 시작했으면
        // `true` 패치가 쿠키를 다시 읽어 바꿔 끼운다(조용한 무시가 되지 않게).
        let sending = current.use_naver_cookies && self.sending_cookies();
        let new_client = match patch.use_naver_cookies {
            Some(on) if on != sending => {
                let cookies = if on {
                    match self.creds.load()? {
                        Some(c) => Some(c),
                        None => {
                            return Err(AppError::invalid_input(
                                "저장된 네이버 로그인 정보가 없어 켤 수 없습니다",
                            ));
                        }
                    }
                } else {
                    None
                };
                Some(self.build(cookies)?)
            }
            _ => None,
        };
        // 설정 파일 쓰기 실패는 `settings` 코드로 올린다(DC-87 87-1). 감싸는 범위는 이 `save` 하나뿐이다:
        // 위의 입력 검증(invalidInput)·자격 증명 읽기(`creds.load`) 실패는 그 코드 그대로 간다
        let s = self
            .save(|s| {
                if let Some(f) = folder {
                    s.download_folder = f;
                }
                if let Some(on) = patch.use_naver_cookies {
                    s.use_naver_cookies = on;
                }
                if let Some(n) = patch.segment_concurrency {
                    s.segment_concurrency = n.clamp(1, MAX_CONCURRENCY);
                }
                if let Some(n) = patch.max_parallel_downloads {
                    s.max_parallel_downloads = n.clamp(MIN_PARALLEL, MAX_PARALLEL);
                }
                if let Some(on) = patch.auto_resume_interrupted {
                    s.auto_resume_interrupted = on;
                }
                match patch.guide {
                    Some(GuideAnswer::Done) => s.guide = Some(Guide::Done),
                    Some(GuideAnswer::Noticed) if s.guide == Some(Guide::Updated) => {
                        s.guide = Some(Guide::Noticed);
                    }
                    Some(GuideAnswer::Noticed) | None => {}
                }
                if patch.guide_tip_seen == Some(true) {
                    s.guide_tip_seen = true;
                }
                if let Some(t) = patch.text_scale {
                    s.text_scale = t;
                }
                if let Some(t) = patch.theme {
                    s.theme = t;
                }
                if let Some(on) = patch.keep_awake {
                    s.keep_awake = on;
                }
                if let Some(on) = patch.embed_metadata {
                    s.embed_metadata = on;
                }
                if let Some(on) = patch.save_chat {
                    s.save_chat = on;
                }
                if let Some(f) = patch.chat_subtitle {
                    s.chat_subtitle = f;
                }
                if let Some(t) = template {
                    s.file_name_template = t;
                }
                apply_rate_limit(&mut s.total_rate_limit, &patch.total_rate_limit);
                apply_rate_limit(&mut s.job_rate_limit, &patch.job_rate_limit);
                if let Some(w) = window {
                    s.rate_window = w;
                }
                if let Some(on) = patch.notify_completed {
                    s.notify_completed = on;
                }
                if let Some(on) = patch.notify_problems {
                    s.notify_problems = on;
                }
                if let Some(on) = patch.ask_download_folder {
                    s.ask_download_folder = on;
                }
                // 기본 저장 폴더가 실제로 바뀌면 묻기 창 마지막 폴더를 비운다(DC-F5.5). 같은 패치가 마지막 폴더를
                // 함께 주면 그 값이 이긴다(화면이 방금 고른 값).
                if effective_folder(s, &self.default_download) != before {
                    s.last_ask_folder = None;
                }
                if let Some(f) = last_ask {
                    s.last_ask_folder = f;
                }
            })
            .map_err(|e| AppError::settings_write(&e, &self.store.path()))?;
        if let Some(c) = new_client {
            self.swap(c);
        }
        Ok(self.dto(&s))
    }

    /// `update`한 뒤 동시 작업 수를 매니저에 반영한다(늘리면 바로 대기 작업이 시작된다).
    ///
    /// 저장과 반영을 `ops` 잠금 하나 안에서 해, 동시에 온 패치가 저장 순서와 다른 순서로 매니저에
    /// 반영되지 않게 한다(매니저 값 = 마지막으로 저장된 값의 지금 시각 effective, f7 DC-F7.3).
    ///
    /// 합계 상한은 저장값이 아니라 지금 현지 시각의 effective 값이다(시간대 안이면 시간대 값, DC-F7.3).
    pub fn update_and_apply<B: Backend>(
        &self,
        patch: SettingsPatch,
        manager: &DownloadManager<B>,
    ) -> Result<SettingsDto, AppError> {
        self.update_and_apply_at(patch, manager, unix_now())
    }

    /// `update_and_apply`를 시각 `now_secs`(unix 초)로 한다(시험이 시각을 주입한다).
    pub fn update_and_apply_at<B: Backend>(
        &self,
        patch: SettingsPatch,
        manager: &DownloadManager<B>,
        now_secs: i64,
    ) -> Result<SettingsDto, AppError> {
        let ops = lock(&self.ops);
        let dto = self.update_locked(&ops, patch)?;
        manager.set_max_parallel(dto.max_parallel_downloads);
        let total = self.effective_total_at(&self.settings(), now_secs);
        manager.set_rate_limits(total, dto.job_rate_limit);
        Ok(dto)
    }

    /// 프런트가 보낸 현지 오프셋(분, 현지 − UTC)을 받아 두고 합계 상한을 다시 맞춘다(`set_local_offset`, DC-F7.10).
    /// 절댓값이 `MAX_LOCAL_OFFSET_MINUTES`를 넘으면 `invalidInput`이고 받아 둔 값은 그대로다.
    pub fn set_local_offset_at<B: Backend>(
        &self,
        minutes: i32,
        manager: &DownloadManager<B>,
        now_secs: i64,
    ) -> Result<(), AppError> {
        if minutes.unsigned_abs() > MAX_LOCAL_OFFSET_MINUTES.unsigned_abs() {
            return Err(AppError::invalid_input(
                "현지 시간대 오프셋이 범위 밖입니다",
            ));
        }
        let _ops = lock(&self.ops);
        *lock(&self.local_offset) = Some(minutes);
        self.apply_locked(manager, now_secs);
        Ok(())
    }

    /// 지금 현지 시각으로 매니저 속도 상한을 다시 맞춘다(시간대 경계 통과, `RATE_WINDOW_TICK`마다). 맞춘 합계 상한을 돌려준다.
    pub fn apply_rate_limits<B: Backend>(&self, manager: &DownloadManager<B>) -> Option<u64> {
        self.apply_rate_limits_at(manager, unix_now())
    }

    /// `apply_rate_limits`를 시각 `now_secs`(unix 초)로 한다.
    pub fn apply_rate_limits_at<B: Backend>(
        &self,
        manager: &DownloadManager<B>,
        now_secs: i64,
    ) -> Option<u64> {
        let _ops = lock(&self.ops);
        self.apply_locked(manager, now_secs)
    }

    /// `ops` 잠금을 쥔 채 부른다: 패치 저장과 경계 반영이 엇갈려 옛 값을 다시 넣지 않게 한다.
    fn apply_locked<B: Backend>(&self, manager: &DownloadManager<B>, now_secs: i64) -> Option<u64> {
        let s = self.settings();
        let total = self.effective_total_at(&s, now_secs);
        manager.set_rate_limits(total, s.job_rate_limit);
        total
    }

    /// 시각 `now_secs`의 합계 상한(DC-F7.3): 시간대가 켜져 있고 현지 시각이 그 안이면 시간대 값, 아니면 저장값.
    /// 현지 오프셋을 아직 못 받았으면 시간대 꺼짐 취급이다(DC-F7.10).
    pub fn effective_total_at(&self, s: &UserSettings, now_secs: i64) -> Option<u64> {
        let minute = (*lock(&self.local_offset)).map(|o| local_minute_of_day(now_secs, o));
        s.rate_window.effective_total(s.total_rate_limit, minute)
    }

    /// `set_naver_cookies`. 앞뒤 공백을 지우고 둘 다 있어야 한다. 저장된 쿠키가 없던 상태(깨진 파일 포함)에서
    /// 처음 저장하면 사용도 켠다(app.md 구현 중 변경 130, 34의 부분 개정). 이미 저장된 값이 있으면
    /// 사용 여부는 바꾸지 않으며, 켜져 있으면 새 쿠키로 클라이언트를 바꾼다. 처음 저장인데 설정 저장이
    /// 실패하면 쿠키는 저장된 채 꺼져 있고 설정 오류(`settings`)를 올린다.
    pub fn set_naver_cookies(&self, nid_aut: &str, nid_ses: &str) -> Result<SettingsDto, AppError> {
        let (aut, ses) = (nid_aut.trim(), nid_ses.trim());
        if aut.is_empty() || ses.is_empty() {
            return Err(AppError::invalid_input(
                "NID_AUT와 NID_SES를 모두 입력해 주세요",
            ));
        }
        let cookies = NaverCookies::new(aut, ses);
        let _ops = lock(&self.ops);
        // 저장하기 전에 헤더로 보낼 수 있는지 본다. 값은 메시지에 넣지 않는다.
        let with_cookies = match self.try_build(Some(cookies.clone()))? {
            Ok(c) => c,
            Err(()) => {
                return Err(AppError::invalid_input(
                    "쿠키 값에 쓸 수 없는 문자가 있습니다. 다시 복사해 주세요",
                ));
            }
        };
        // 저장하기 전에 읽는다: 저장 뒤에는 늘 "있음"이다
        let first = !matches!(self.creds.load(), Ok(Some(_)));
        self.creds.save(&cookies)?;
        let mut s = self.settings();
        if first && !s.use_naver_cookies {
            match self.save(|s| s.use_naver_cookies = true) {
                Ok(updated) => s = updated,
                Err(e) => {
                    // 쿠키는 저장된 채 꺼져 있다. 설정 오류로 올려 B2 배너가 [다시 시도]로 알리게 한다
                    // (프런트가 이 코드면 입력칸을 비우고 설정을 다시 읽는다)
                    tracing::warn!(error = %e, "처음 저장한 쿠키의 사용을 켜지 못함");
                    return Err(chzzk_core::Error::Settings(
                        "네이버 로그인 정보의 사용을 켜지 못했습니다".to_string(),
                    )
                    .into());
                }
            }
        }
        if s.use_naver_cookies {
            self.swap(with_cookies);
        }
        Ok(self.dto(&s))
    }

    /// `clear_naver_cookies`. 쿠키 파일을 지우고 사용을 끈 뒤 쿠키 없는 클라이언트로 바꾼다.
    pub fn clear_naver_cookies(&self) -> Result<SettingsDto, AppError> {
        let _ops = lock(&self.ops);
        let plain = self.build(None)?;
        self.creds.clear()?;
        // 쿠키 파일이 사라졌으므로 설정 저장이 실패해도 쿠키 없는 클라이언트가 맞다.
        self.swap(plain);
        let s = self.save(|s| s.use_naver_cookies = false)?;
        Ok(self.dto(&s))
    }

    /// `import_legacy`. `dir`이 `None`이면 첫 실행 후보 폴더(없으면 `Ok(None)`).
    ///
    /// 옛 값이 있는 항목(폴더·마지막 화질)만 덮는다. 마지막 주소와 최근 VOD는 옮기지 않는다. 동시 작업 수 같은 새
    /// 설정은 그대로 둔다. 옛 쿠키는 **저장된 쿠키가 없을 때만** 저장하고
    /// 그때만 옛 "성인 컨텐츠" 값으로 사용 여부를 정한다(이미 있으면 지금 쿠키·사용 여부를 지키고 경고).
    /// 헤더로 보낼 수 없는 옛 쿠키는 건너뛰고 경고를 남긴다. 설정 저장이 실패하면 방금 저장한 옛 쿠키를 지운다.
    pub fn import_legacy(&self, dir: Option<&str>) -> Result<Option<LegacyImportDto>, AppError> {
        let _ops = lock(&self.ops);
        let from_candidate = dir.is_none();
        let dir = match dir {
            Some(d) => absolute_dir(d, "가져올 폴더")?,
            None => match lock(&self.legacy).as_ref() {
                Some(c) => c.dir.clone(),
                None => return Ok(None),
            },
        };
        // 알림의 [가져오기](후보 폴더)는 결과와 상관없이 답이다: 찾지 못했어도 다음 실행에 다시 묻지 않는다(DC-71 71.1)
        let answered = || {
            if from_candidate {
                *lock(&self.legacy) = None;
                remove_marker(&self.legacy_marker);
            }
        };
        let Some(li) = chzzk_core::import_legacy(&dir)? else {
            answered();
            return Ok(None);
        };
        let mut warnings = li.warnings.clone();
        let cookies = match li.cookies {
            // 깨진 credentials.json은 쓸 수 없으므로 없는 것으로 본다.
            Some(_) if matches!(self.creds.load(), Ok(Some(_))) => {
                warnings.push(
                    "이미 저장된 네이버 로그인 정보가 있어 옛 쿠키는 가져오지 않았습니다"
                        .to_string(),
                );
                None
            }
            Some(c) => match self.try_build(Some(c.clone()))? {
                Ok(_) => Some(c),
                Err(()) => {
                    warnings.push("옛 쿠키 값에 쓸 수 없는 문자가 있어 건너뛰었습니다".to_string());
                    None
                }
            },
            None => None,
        };
        if let Some(c) = &cookies {
            self.creds.save(c)?;
        }
        let old = &li.settings;
        let has_cookies = cookies.is_some();
        let saved = self.save(|s| {
            if old.download_folder.is_some() {
                // 기본 저장 폴더가 바뀌면 묻기 창 마지막 폴더를 비운다(DC-F5.5)
                let before = effective_folder(s, &self.default_download);
                s.download_folder.clone_from(&old.download_folder);
                if effective_folder(s, &self.default_download) != before {
                    s.last_ask_folder = None;
                }
            }
            if has_cookies {
                s.use_naver_cookies = old.use_naver_cookies;
            }
            if old.last_quality_label.is_some() {
                s.last_quality_label.clone_from(&old.last_quality_label);
            }
            s.imported_from.clone_from(&old.imported_from);
        });
        let s = match saved {
            Ok(s) => s,
            Err(e) => {
                // 가져오기가 실패했으므로 방금 저장한 옛 쿠키를 되돌린다(전에는 저장된 쿠키가 없었다).
                if has_cookies && let Err(ce) = self.creds.clear() {
                    tracing::warn!(error = %ce, "가져오기 실패 뒤 옛 쿠키를 지우지 못함");
                }
                // 설정 파일 쓰기 실패는 update_settings와 같이 `settings` 코드 + 설정 파일 경로다(DC-87 87-1·87-3: 홈 알림의 B2).
                // 옛 settings.json 형식 오류(코어 `legacy.rs` `parse_legacy`)는 이 위에서 경로 없는 `settings`로 이미 끝났다
                return Err(AppError::settings_write(&e, &self.store.path()));
            }
        };
        let saved = if s.use_naver_cookies {
            load_cookies(&self.creds)
        } else {
            None
        };
        self.swap(build_or_without_cookies(&self.base, saved)?);
        *lock(&self.legacy) = None;
        remove_marker(&self.legacy_marker);
        answered();
        Ok(Some(LegacyImportDto {
            has_cookies,
            warnings,
        }))
    }

    /// 작업을 추가한 뒤 마지막 화질을 저장한다(§6.2 6단계).
    pub fn record_enqueued(&self, quality_label: &str) -> Result<(), AppError> {
        self.save(|s| s.last_quality_label = Some(quality_label.to_string()))?;
        Ok(())
    }

    /// 저장된 글자 크기·모양(`app_info`가 로그인 전에도 싣는다)
    pub fn appearance(&self) -> (TextScale, Theme) {
        let s = self.settings();
        (s.text_scale, s.theme)
    }

    /// `resolve`: 주소를 풀고 지금 클라이언트로 조회한다. 서명 URL은 DTO에 없다.
    pub async fn resolve(&self, url: &str, gate: &OwnershipGate) -> Result<ResolvedDto, AppError> {
        self.resolve_checked(url, gate, || async {}).await
    }

    /// `resolve` + 판정 직전 확인. 판정이 확인 대상(`needs_recheck`)이면 `recheck`를 기다린 뒤 다시 판정한다
    pub async fn resolve_checked<R, RFut>(
        &self,
        url: &str,
        gate: &OwnershipGate,
        recheck: R,
    ) -> Result<ResolvedDto, AppError>
    where
        R: FnOnce() -> RFut,
        RFut: Future<Output = ()>,
    {
        let url = url.trim();
        let content = parse_content_url(url)?;
        let client = self.client();
        let r = client.resolve(&content).await?;
        self.remember_facts(&r);
        self.observe(&r);
        let settings = self.settings();
        let last = settings.last_quality_label;
        // 저장할 때 검증하므로 읽지 못하면(손으로 고친 값) 기본 규칙이다.
        let template = settings
            .file_name_template
            .as_deref()
            .and_then(|t| parse_template(t).ok());
        let mut own = gate.on_resolved(&r.content, &r.meta);
        if gate.needs_recheck(own, &r.content) {
            recheck().await;
            // 확인이 명시적 거부(not_allowed·session_revoked)로 끝났으면 판정할 주체가 없다:
            // `unchecked` 카드(받기 가능으로 보인다) 대신 admit_checked와 같은 notLoggedIn
            if !gate.has_signer() {
                return Err(AppError::not_logged_in());
            }
            own = gate.on_resolved(&r.content, &r.meta);
        }
        Ok(ResolvedDto::new(
            public_page_url(&content),
            &r,
            last.as_deref(),
            // 이름 규칙은 저장 폴더가 놓인 볼륨 기준이다(FAT·exFAT·NTFS·원격은 Windows 규칙, core.md 57).
            volume::platform_for_dir(&self.effective_download_folder()),
            template.as_ref(),
            own,
        ))
    }

    /// `preview_file_name_template`: 템플릿 검증과 예시 이름. 규칙 OS는 `resolve`와 같이 저장 폴더가 놓인 볼륨 기준이다.
    pub fn preview_file_name_template(&self, template: &str) -> FileNameTemplatePreview {
        naming_preview::preview_file_name_template(
            template,
            volume::platform_for_dir(&self.effective_download_folder()),
        )
    }

    /// 카드로 보인 조회 결과에서 작업에 적을 정보를 남긴다(최근 `RECENT_FACTS`개, 메모리만).
    fn remember_facts(&self, r: &Resolved) {
        let mut q = lock(&self.facts);
        q.retain(|(c, _)| *c != r.content);
        q.push_back((r.content.clone(), ContentFacts::from(r)));
        while q.len() > RECENT_FACTS {
            q.pop_front();
        }
    }

    /// 가장 최근 조회에서 알게 된 정보. 없으면 빈 값
    pub(crate) fn facts_of(&self, content: &ContentRef) -> ContentFacts {
        lock(&self.facts)
            .iter()
            .find(|(c, _)| c == content)
            .map(|(_, f)| f.clone())
            .unwrap_or_default()
    }

    /// 컨텐츠의 채널 ID를 다시 resolve해 얻는다(`OwnershipGate::admit`의 캐시 미스).
    pub async fn content_channel(&self, content: &ContentRef) -> Result<Option<String>, AppError> {
        let r = self.client().resolve(content).await?;
        self.observe(&r);
        Ok(r.meta.channel_id)
    }

    /// 조회 결과를 엿볼 곳을 한 번 정한다(`App::open`).
    pub fn set_resolve_observer(&self, f: ResolveObserver) {
        let _ = self.observer.set(f);
    }

    fn observe(&self, r: &Resolved) {
        if let Some(f) = self.observer.get() {
            f(r);
        }
    }

    fn dto(&self, s: &UserSettings) -> SettingsDto {
        SettingsDto {
            download_folder: s.download_folder.as_deref().map(path_string),
            effective_download_folder: path_string(&effective_folder(s, &self.default_download)),
            // 실제로 쿠키를 보낼 때만 켜짐이다(저장 쿠키를 못 읽어 쿠키 없이 시작했으면 꺼짐으로 보인다).
            use_naver_cookies: s.use_naver_cookies && self.sending_cookies(),
            naver_cookies_saved: matches!(self.creds.load(), Ok(Some(_))),
            last_quality_label: s.last_quality_label.clone(),
            segment_concurrency: s.segment_concurrency,
            max_parallel_downloads: s.max_parallel_downloads,
            auto_resume_interrupted: s.auto_resume_interrupted,
            imported_from: s.imported_from.as_deref().map(path_string),
            text_scale: s.text_scale,
            theme: s.theme,
            keep_awake: s.keep_awake,
            embed_metadata: s.embed_metadata,
            save_chat: s.save_chat,
            chat_subtitle: s.chat_subtitle,
            file_name_template: s.file_name_template.clone(),
            total_rate_limit: s.total_rate_limit,
            job_rate_limit: s.job_rate_limit,
            notify_completed: s.notify_completed,
            notify_problems: s.notify_problems,
            ask_download_folder: s.ask_download_folder,
            last_ask_folder: s.last_ask_folder.as_deref().map(path_string),
            rate_window: RateWindowDto::from(&s.rate_window),
            guide: s.guide.unwrap_or(self.first_guide).into(),
            guide_tip_seen: s.guide_tip_seen,
        }
    }

    fn build(&self, cookies: Option<NaverCookies>) -> Result<Chzzk, AppError> {
        Ok(Chzzk::new(ClientConfig {
            cookies,
            ..self.base.clone()
        })?)
    }

    /// 쿠키로 클라이언트를 만든다. 쿠키를 헤더로 보낼 수 없으면 `Ok(Err(()))`, 다른 실패(HTTP 클라이언트
    /// 초기화·엔드포인트)는 그대로 `Err`. 코어는 `Chzzk::new`에서 `Error::Settings`를 쿠키 헤더 검사에서만 낸다.
    fn try_build(&self, cookies: Option<NaverCookies>) -> Result<Result<Chzzk, ()>, AppError> {
        match Chzzk::new(ClientConfig {
            cookies,
            ..self.base.clone()
        }) {
            Ok(c) => Ok(Ok(c)),
            Err(chzzk_core::Error::Settings(_)) => Ok(Err(())),
            Err(e) => Err(e.into()),
        }
    }

    /// 지금 클라이언트가 쿠키를 보내는지.
    fn sending_cookies(&self) -> bool {
        self.client().config().cookies.is_some()
    }

    fn swap(&self, c: Chzzk) {
        *self.client.write().unwrap_or_else(PoisonError::into_inner) = Arc::new(c);
    }
}

/// 작업 추가(§6.2): 주소·컨텐츠 일치 → 본인 영상 게이트(A5) → 매니저 → 설정의 마지막 화질·최근 VOD.
///
/// 설정 저장이 실패해도 작업은 이미 목록에 있으므로 로그만 남긴다.
pub async fn enqueue<B: Backend>(
    settings: &SettingsService,
    gate: &OwnershipGate,
    manager: &DownloadManager<B>,
    req: EnqueueRequest,
) -> Result<JobDto, AppError> {
    enqueue_checked(settings, gate, manager, req, || async {}).await
}

/// `enqueue` + 판정 직전 확인(`OwnershipGate::admit_checked`의 `recheck`)
pub async fn enqueue_checked<B: Backend, R, RFut>(
    settings: &SettingsService,
    gate: &OwnershipGate,
    manager: &DownloadManager<B>,
    mut req: EnqueueRequest,
    recheck: R,
) -> Result<JobDto, AppError>
where
    R: FnOnce() -> RFut,
    RFut: Future<Output = ()>,
{
    // 판정·다운로드는 content로, 목록의 주소는 url로 한다. 둘이 다른 영상이면 받지 않는다(네트워크 전, A5 리뷰)
    if !parse_content_url(&req.url).is_ok_and(|c| c == req.content) {
        return Err(AppError::invalid_input("요청 주소와 영상이 맞지 않습니다"));
    }
    // 붙여 넣은 주소의 쿼리에 인증 값이 섞였을 수 있다. 저장하고 보이는 것은 공개 페이지 주소다
    req.url = public_page_url(&req.content);
    // 웹뷰가 보낸 channel_id는 믿지 않는다: 검증한 컨텐츠 채널 ID로 덮어쓴다(82)
    let content = req.content.clone();
    // 게이트가 켜져 있으면 판정 결과로 늘 덮는다: 채널을 모르는 컨텐츠(관리자 허용)도 웹뷰 값을 버리고 None이 된다
    let owner = gate
        .admit_checked(&content, || settings.content_channel(&content), recheck)
        .await?;
    if gate.is_enabled() {
        req.channel_id = owner;
    }
    // 오디오만 받기는 마지막 화질로 기억하지 않는다: 기억하면 한 번 고른 뒤 모든 영상이 오디오로 시작한다(audio-only.md A8).
    // 생방송 녹화도 기억하지 않는다
    let keep = req.quality_id != AUDIO_QUALITY_ID
        && !matches!(content, ContentRef::Live { .. })
        && !req.quality_label.trim().is_empty();
    let label = keep.then(|| req.quality_label.clone());
    let mut facts = settings.facts_of(&content);
    if let (ContentRef::Live { .. }, Some(want)) = (&content, req.live_id) {
        // 화면에서 본 방송이 끝나고 다른 방송이 켜졌다
        if facts.live_id.is_some_and(|now| now != want) {
            return Err(AppError::from(chzzk_core::Error::NotLive));
        }
        facts.live_id = Some(want);
    }
    let job = manager.enqueue_with(req, &settings.job_defaults(), facts)?;
    if let Some(label) = label
        && let Err(e) = settings.record_enqueued(&label)
    {
        tracing::warn!(code = ?e.code, error = %e.message, "마지막 화질을 저장하지 못함");
    }
    Ok(job)
}

fn effective_folder(s: &UserSettings, default: &Path) -> PathBuf {
    s.download_folder
        .clone()
        .unwrap_or_else(|| default.to_path_buf())
}

/// 파일 이름 규칙 패치 값을 검증한다. 읽을 수 없으면 `invalidInput`이고, 기본 템플릿 문자열(앞뒤 공백 제외)은
/// `None`(기본 규칙)으로 바꾼다. 그래야 기본 규칙이 나중에 바뀔 때 고치지 않은 사용자도 함께 따라간다.
fn normalize_template(s: &str) -> Result<Option<String>, AppError> {
    parse_template(s).map_err(|e| AppError::invalid_input(error_message(&e)))?;
    Ok((s.trim() != DEFAULT_TEMPLATE).then(|| s.to_string()))
}

/// 속도 상한 패치 한 칸: 키 없음 = 그대로, `null` = 끔, 수 = `normalize_rate_limit`(0은 끔, 최소 미만은 최소).
/// 시간대 패치를 지금 값에 적용한 결과(DC-F7.2). 시각이 0~1439 밖이거나 결과의 시작과 끝이 같으면 `invalidInput`
/// (화면은 상대 값과 같은 선택지를 막으므로 가드다). 시간대 값은 `total_rate_limit`과 같은 규칙이다.
fn patched_window(current: &RateWindow, p: &RateWindowPatch) -> Result<RateWindow, AppError> {
    let mut w = current.clone();
    for (slot, v) in [(&mut w.start, p.start), (&mut w.end, p.end)] {
        if let Some(n) = v {
            if n >= MINUTES_PER_DAY {
                return Err(AppError::invalid_input("시간대 시각이 범위 밖입니다"));
            }
            *slot = n;
        }
    }
    if w.start == w.end {
        return Err(AppError::invalid_input(
            "시간대의 시작과 끝은 같을 수 없습니다",
        ));
    }
    if let Some(on) = p.enabled {
        w.enabled = on;
    }
    apply_rate_limit(&mut w.total_rate_limit, &p.total_rate_limit);
    Ok(w)
}

/// 지금 unix 초(시계가 1970년 앞이면 0).
fn unix_now() -> i64 {
    i64::try_from(crate::jobs::now_secs()).unwrap_or(i64::MAX)
}

fn apply_rate_limit(slot: &mut Option<u64>, patch: &Nullable<u64>) {
    match patch {
        Nullable::Keep => {}
        Nullable::Clear => *slot = None,
        Nullable::Set(n) => *slot = normalize_rate_limit(*n),
    }
}

fn path_string(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

/// 표식 파일을 지운다. 없으면 그대로, 지우지 못하면 로그만(다음 실행에 한 번 더 물을 뿐이다)
fn remove_marker(path: &Path) {
    match std::fs::remove_file(path) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => tracing::warn!(error = %e, "예전 설정 알림 표식을 지우지 못함"),
    }
}

/// 앞뒤 공백을 지운 절대 경로. 비었거나 상대 경로면 `invalidInput`.
fn absolute_dir(s: &str, what: &str) -> Result<PathBuf, AppError> {
    let t = s.trim();
    if t.is_empty() {
        return Err(AppError::invalid_input(format!("{what}가 비어 있습니다")));
    }
    let p = PathBuf::from(t);
    if !p.is_absolute() {
        return Err(AppError::invalid_input(format!(
            "{what}는 전체 경로여야 합니다: {t}"
        )));
    }
    crate::manager::check_folder_segments(t, what)?;
    Ok(p)
}

/// 저장된 쿠키. 파일이 깨졌으면 로그만 남기고 `None`.
fn load_cookies(creds: &CredentialStore) -> Option<NaverCookies> {
    match creds.load() {
        Ok(c) => c,
        Err(e) => {
            tracing::warn!(error = %e, "저장된 네이버 로그인 정보를 읽지 못해 쿠키 없이 시작");
            None
        }
    }
}

/// 쿠키로 클라이언트를 만들고, 쿠키 때문에 실패하면 쿠키 없이 만든다.
fn build_or_without_cookies(
    base: &ClientConfig,
    cookies: Option<NaverCookies>,
) -> Result<Chzzk, AppError> {
    let had = cookies.is_some();
    match Chzzk::new(ClientConfig {
        cookies,
        ..base.clone()
    }) {
        Ok(c) => Ok(c),
        Err(e) if had => {
            tracing::warn!(error = %e, "저장된 쿠키로 클라이언트를 만들지 못해 쿠키 없이 시작");
            Ok(Chzzk::new(base.clone())?)
        }
        Err(e) => Err(e.into()),
    }
}

/// 첫 실행 가져오기 후보. 옛 파일이 없거나 읽지 못하면 `None`(로그만).
fn find_candidate(dir: &Path) -> Option<Candidate> {
    match chzzk_core::import_legacy(dir) {
        Ok(Some(li)) => Some(Candidate {
            dir: dir.to_path_buf(),
            dto: LegacyCandidate {
                dir: path_string(dir),
                // 아래 두 값은 `legacy_candidate()`가 저장 상태에 맞춰 다시 정한다
                has_cookies: li.cookies.is_some(),
                cookies_off: li.cookies.is_some() && !li.settings.use_naver_cookies,
            },
            cookies: li.cookies.clone(),
            old_use_cookies: li.settings.use_naver_cookies,
        }),
        Ok(None) => None,
        Err(e) => {
            tracing::warn!(error = %e, dir = %dir.display(), "옛 설정을 읽지 못해 가져오기 후보를 건너뜀");
            None
        }
    }
}
