//! 작업 목록 저장(`{app_data_dir}/jobs.json`, docs/design/app.md §7.1).
//!
//! - 쓰기는 `fsutil::atomic_write`이고 **상태가 바뀔 때만** 쓴다(진행률 틱마다 쓰지 않는다). 쓰는 쪽은 매니저 하나다.
//! - 깨진 파일(JSON 오류, 최상위가 object가 아님, 모르는 형식 버전)은 `jobs.json.bad-{unix_ts}`로 옮기고 빈 목록으로 시작한다.
//!   권한 같은 읽기 오류는 옮기지 않고 `Io`다(옮길 이유가 없는 파일을 빈 목록으로 덮어쓰지 않으려고).
//! - `DownloadRequest`·`DuplicatePolicy`·`NonZeroU8`는 serde 타입이 아니라 `JobRecord`가 같은 내용을 미러로 들고
//!   `to_request()`로 요청을 만든다. **이어받기 동일성 키**(`content`, `qualityId`, `expectedKind`, `recordingId`, `output`)는
//!   `.part`가 생긴 뒤 바꾸지 않는다.

use std::ffi::OsString;
use std::num::NonZeroU8;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use chzzk_core::download::part::{PartOwner, Sidecar, part_path, sidecar_path};
use chzzk_core::download::{MAX_CONCURRENCY, accepts_range};
use chzzk_core::fsutil::{atomic_write, map_io_error, rename_with_retry};
use chzzk_core::mpd::AUDIO_QUALITY_ID;
use chzzk_core::url::public_page_url;
use chzzk_core::{ContentRef, DownloadRequest, Error, PlaybackKind, Resolved, Source, TimeRange};
use serde::{Deserialize, Serialize};

use crate::chat::{ChatPhase, ChatState};
use crate::dto::{
    ContentKindDto, JobDto, JobId, JobStatus, LiveEndDto, OnExisting, ProgressDto, TimeRangeDto,
};
use crate::error::AppError;

/// 작업 목록 파일 이름.
pub const JOBS_FILE: &str = "jobs.json";

/// 저장된 파일 경로를 읽는다. 명령줄의 `--out D:/영상`이 남긴 `/`를 이 OS의 구분자로 바꾼다(`native_separators`).
pub(crate) fn native_path<'de, D: serde::Deserializer<'de>>(d: D) -> Result<PathBuf, D::Error> {
    PathBuf::deserialize(d).map(chzzk_core::fsutil::native_separators)
}

/// 작업 목록 형식 버전.
pub const JOBS_VERSION: u32 = 1;

/// 카드를 띄운 조회에서 알게 된 컨텐츠 정보. 웹뷰가 보내지 않고 셸이 조회 결과에서 직접 옮긴다.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ContentFacts {
    /// 생방송만: 카드에 보인 방송의 번호. 줄에서 기다린 녹화가 다른 방송을 녹화하지 않게 한다(app.md 구현 중 변경 981)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub live_id: Option<u64>,
    /// 방송 시작 시각(받은 문자열 그대로)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub live_open_date: Option<String>,
    /// 영상이 올라온 시각(받은 문자열 그대로)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publish_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_secs: Option<f64>,
}

impl ContentFacts {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

impl From<&Resolved> for ContentFacts {
    fn from(r: &Resolved) -> Self {
        ContentFacts {
            live_id: match r.source {
                Source::Live { live_id, .. } => Some(live_id),
                Source::Progressive { .. } | Source::LiveRewindHls { .. } => None,
            },
            live_open_date: r.meta.live_open_date.clone(),
            publish_date: r.meta.publish_date.clone(),
            duration_secs: r.meta.duration_secs,
        }
    }
}

/// 작업 하나의 영속 레코드.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobRecord {
    pub id: JobId,
    /// 공개 페이지 주소
    pub url: String,
    pub content: ContentRef,
    pub title: String,
    pub channel_name: String,
    /// 컨텐츠 채널 ID(A5: 이어받기 소유 판정). 로그인을 쓰는 빌드는 셸이 검증한 값, 쓰지 않는 빌드는 요청 값이다
    #[serde(default)]
    pub channel_id: Option<String>,
    pub kind: ContentKindDto,
    pub quality_id: String,
    pub quality_label: String,
    pub expected_kind: PlaybackKind,
    /// 구간 받기의 요청 구간(사용자 입력 원값, 끝 없음은 `None`). 이어받기 동일성 키다(`.part`가 생긴 뒤 바꾸지 않는다).
    /// 옛 레코드에는 없다(전체 받기). 재개 요청은 이 값을 그대로 코어에 넘긴다
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub range: Option<TimeRange>,
    /// 생방송 녹화 작업의 고유값(core.md 61). `enqueue`가 생방송에만 만든다. v0.7.0 레코드에는 없다(`None`)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recording_id: Option<String>,
    /// 추가할 때 이미 알던 컨텐츠 정보(카드를 띄운 조회 결과). 옛 레코드에는 없다(모두 `None`)
    #[serde(default, skip_serializing_if = "ContentFacts::is_empty")]
    pub facts: ContentFacts,
    /// 생방송 녹화만: 첫 영상 조각을 받은 시각(unix 초). 받은 기록에 옮긴다. 끊긴 녹화를 다음 실행이 마무리해도 그대로다
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recording_started_at: Option<u64>,
    /// 최종 경로. 추가할 때 계산해 둔다(설정 폴더가 바뀌어도 같은 `.part`를 찾게)
    #[serde(deserialize_with = "native_path")]
    pub output: PathBuf,
    pub on_existing: OnExisting,
    /// 추가 당시의 `segment_concurrency`. 설정을 바꿔도 이 작업에는 적용하지 않는다
    pub concurrency: u8,
    /// 추가 당시의 `embed_metadata`(`concurrency`와 같은 규칙, 받은 mp4에 제목·표지를 넣을지). 옛 레코드에는 없다(켜짐,
    /// 설정 기본값과 같다)
    #[serde(default = "default_true")]
    pub embed_metadata: bool,
    pub status: JobStatus,
    /// unix 초
    pub created_at: u64,
    #[serde(default)]
    pub finished_at: Option<u64>,
    /// paused·interrupted·failed로 바뀐 시각(unix 초). 그 밖 상태는 `None`, 옛 레코드에는 없다.
    /// `finished_at`은 완료·건너뜀 전용(정렬에 쓰인다)이라 재사용하지 않는다
    #[serde(default)]
    pub stopped_at: Option<u64>,
    #[serde(default)]
    pub final_bytes: Option<u64>,
    /// 끝난 생방송 녹화의 이유와 놓친 조각 수(core.md 65). `Completed`일 때만 있다. 옛 레코드에는 없다(`None`).
    /// 모르는 값(뒤 버전이 더한 이유)은 버리고 `None`으로 읽는다: jobs.json 전체를 못 읽게 되면 안 된다
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "lenient_live_end"
    )]
    pub live_end: Option<LiveEndDto>,
    #[serde(default)]
    pub last_error: Option<AppError>,
    /// 채팅 함께 받기의 하위 상태(chat.md §4.1). 채팅을 고르지 않았거나 옛 레코드면 `None`. 생방송·클립은 늘 `None`.
    /// 모르는 모양(뒤 버전이 더한 단계)은 버리고 `None`으로 읽는다: jobs.json 전체를 못 읽게 되면 안 된다
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "lenient_chat"
    )]
    pub chat: Option<ChatState>,
    /// 다음 시작 때 `download()` 전에 `discard_partial(output)`한다("처음부터"). 시작하기 전에 앱이 꺼져도
    /// 남아 있어야 옛 `.part`를 이어받지 않는다. 지운 뒤 false로 저장한다.
    #[serde(default)]
    pub discard_on_start: bool,
    /// 완료 뒤 같은 출력을 다른 컨텐츠가 받아 완료해 영상 파일이 그 컨텐츠로 바뀌었다(Codex PR #141 2차 ①, app.md 85-14).
    /// 그 파일 옆에 이 기록의 채팅·자막을 놓지 않는다(채팅만 받기 거부, 자동·종료 취소 되살리기 건너뜀). 대체한 기록이
    /// 정리돼도 남아야 하므로 저장한다. 이 기록이 다시 받아 완료하면 지운다. 옛 레코드에는 없다(`false`)
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub output_replaced: bool,
    /// 예약 받기의 시작 시각(UTC unix 초, f7 DC-F7.1·F7.5). `queued` + `Some`이면 아직 시각이 오지 않았거나 다음 틱이 판정할
    /// 예약이고, `paused` + `Some`이면 놓친 예약이다("예약 시각 지남", DC-F7.7). 유예 안에서 풀리는 틱·[지금 받기]·다시 줄
    /// 세우기·사용자 일시정지가 `None`으로 지운다. 옛 레코드·예약 없는 작업에는 없다(`JOBS_VERSION` 그대로)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scheduled_at: Option<u64>,
    /// 멈춘 뒤 실제 `.part`·sidecar로 확인한 바이트. 저장하지 않고 시작 때 reconcile이 다시 채운다
    #[serde(skip)]
    pub partial_bytes: Option<u64>,
    /// 그 `.part`가 채울 전체 크기(sidecar로 아는 만큼, `partial_total_bytes`). 재시작 뒤 진행률이 없는 멈춘 행의 막대가 쓴다
    /// (UI 개편 M8b, DC-55 (2)). 저장하지 않고 `partial_bytes`와 함께 다시 채운다
    #[serde(skip)]
    pub partial_total_bytes: Option<u64>,
    /// completed인데 파일이 없다. 저장하지 않고 reconcile이 채운다
    #[serde(skip)]
    pub missing: bool,
}

fn default_true() -> bool {
    true
}

/// `liveEnd`를 읽되 모르는 모양이면 `None`으로 둔다(앱을 옛 버전으로 되돌렸을 때 jobs.json을 지키려고).
pub(crate) fn lenient_live_end<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<LiveEndDto>, D::Error> {
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.and_then(|v| serde_json::from_value(v).ok()))
}

/// `chat`을 읽되 모르는 모양이면 `None`으로 둔다(`lenient_live_end`와 같은 이유).
fn lenient_chat<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<ChatState>, D::Error> {
    let v = Option::<serde_json::Value>::deserialize(d)?;
    Ok(v.and_then(|v| serde_json::from_value(v).ok()))
}

impl JobRecord {
    /// 받은 부분과 그 총량을 `.part`·sidecar에서 다시 읽는다(`partial_bytes`·`partial_total_bytes`)
    pub fn refresh_partial(&mut self) {
        self.partial_bytes = partial_bytes(self);
        self.partial_total_bytes = self.partial_bytes.and_then(|_| partial_total_bytes(self));
    }

    /// `refresh_partial`과 같되 오래 기다리지 않는다: 디스크가 제때 답하지 않으면 알던 값을 그대로 둔다.
    /// 작업 목록의 잠금을 쥔 채 부를 때 쓴다
    pub(crate) fn refresh_partial_soon(&mut self) {
        let mut r = self.clone();
        let read = crate::probe::ask(&self.output, move || {
            r.refresh_partial();
            (r.partial_bytes, r.partial_total_bytes)
        });
        if let Some((bytes, total)) = read {
            self.partial_bytes = bytes;
            self.partial_total_bytes = total;
        }
    }

    /// 받은 부분이 없다고 둔다(받기 시작·처음부터·완료)
    pub fn clear_partial(&mut self) {
        self.partial_bytes = None;
        self.partial_total_bytes = None;
    }

    /// 코어 다운로드 요청.
    pub fn to_request(&self) -> DownloadRequest {
        DownloadRequest {
            live_id: self.facts.live_id,
            embed_metadata: self.embed_metadata,
            content: self.content.clone(),
            quality_id: self.quality_id.clone(),
            expected_kind: self.expected_kind,
            output: self.output.clone(),
            on_existing: self.on_existing.into(),
            concurrency: concurrency(self.concurrency),
            live_stop: None,
            recording_id: self.recording_id.clone(),
            range: self.range,
            // 속도 제한은 런타임 값이다. 매니저가 시작할 때 붙인다(jobs.json에는 쓰지 않는다).
            throttle: Default::default(),
        }
    }

    /// 이 작업이 `.part`의 주인인지 가리는 열쇠.
    pub fn owner(&self) -> PartOwner<'_> {
        PartOwner {
            content: &self.content,
            quality_id: &self.quality_id,
            kind: self.expected_kind,
            recording_id: self.recording_id.as_deref(),
            range: self.range,
        }
    }

    /// 프런트로 보낼 모양.
    pub fn to_dto(&self, progress: Option<ProgressDto>) -> JobDto {
        JobDto {
            id: self.id,
            url: self.url.clone(),
            title: self.title.clone(),
            channel_name: self.channel_name.clone(),
            channel_id: self.channel_id.clone(),
            kind: self.kind,
            playback_kind: self.expected_kind,
            quality_label: self.quality_label.clone(),
            audio_only: self.quality_id == AUDIO_QUALITY_ID,
            output: self.output.to_string_lossy().into_owned(),
            status: self.status,
            progress,
            error: self.last_error.clone(),
            partial_bytes: self.partial_bytes,
            partial_total_bytes: self.partial_bytes.and(self.partial_total_bytes),
            final_bytes: self.final_bytes,
            missing: self.missing,
            created_at: self.created_at,
            finished_at: self.finished_at,
            stopped_at: self.stopped_at,
            range: self.range.map(TimeRangeDto::from),
            live_end: self.live_end,
            chat: self.chat.as_ref().map(ChatState::to_dto),
            scheduled_at: self.scheduled_at,
            content: self.content.clone(),
            live_id: self.facts.live_id,
            thumb: None,
            broadcast_at: self.facts.live_open_date.clone(),
            recording_started_at: self.recording_started_at,
        }
    }

    /// 상태를 바꾸고 `stopped_at`을 맞춘다: paused·interrupted·failed로 바꾸면 `now`, queued·running·completed·
    /// skipped로 바꾸면 `None`. pausing은 멈추는 중이라 건드리지 않는다.
    pub fn set_status(&mut self, status: JobStatus, now: u64) {
        self.status = status;
        match status {
            JobStatus::Paused | JobStatus::Interrupted | JobStatus::Failed => {
                self.stopped_at = Some(now);
            }
            JobStatus::Queued | JobStatus::Running | JobStatus::Completed | JobStatus::Skipped => {
                self.stopped_at = None
            }
            JobStatus::Pausing => {}
        }
    }
}

/// 1~`MAX_CONCURRENCY`로 자른다(손으로 고친 파일의 0도 받는다).
pub fn concurrency(n: u8) -> NonZeroU8 {
    NonZeroU8::new(n.clamp(1, MAX_CONCURRENCY)).unwrap_or(NonZeroU8::MIN)
}

/// `jobs.json` 전체.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobsFile {
    /// 형식 버전(`JOBS_VERSION`)
    pub v: u32,
    /// 다음에 줄 id. 지운 작업의 id를 다시 쓰지 않는다
    pub next_id: u64,
    pub jobs: Vec<JobRecord>,
    /// 목록에서는 빠졌지만 받은 기록(`library.json`)에 저장하지 못한 완료 작업. 화면에는 보이지 않고, 다음 시작의
    /// `Library::fill`이 기록으로 옮긴다. 보통은 비었다
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unrecorded: Vec<JobRecord>,
}

impl Default for JobsFile {
    fn default() -> Self {
        JobsFile {
            v: JOBS_VERSION,
            next_id: 1,
            jobs: Vec::new(),
            unrecorded: Vec::new(),
        }
    }
}

impl JobsFile {
    /// 새 id를 준다(단조 증가).
    pub fn alloc_id(&mut self) -> JobId {
        let id = JobId(self.next_id);
        self.next_id += 1;
        id
    }

    /// `next_id`가 저장된 어떤 id보다 크게 맞춘다(손으로 고친 파일 대비).
    fn repair_next_id(&mut self) {
        let max = self.jobs.iter().map(|j| j.id.0).max().unwrap_or(0);
        self.next_id = self.next_id.max(max + 1).max(1);
    }

    /// 0.24.0까지는 붙여 넣은 주소를 그대로 저장해 쿼리에 인증 값이 섞였을 수 있다. 공개 페이지 주소로 바꾼다.
    fn clean_urls(&mut self) {
        for j in self.jobs.iter_mut().chain(&mut self.unrecorded) {
            j.url = public_page_url(&j.content);
        }
    }
}

/// 읽은 결과.
#[derive(Debug)]
pub struct Loaded {
    pub file: JobsFile,
    /// 깨진 파일을 옮긴 경로
    pub backup: Option<PathBuf>,
}

/// 파일 쓰기 함수(테스트가 느린·막힌 디스크를 흉내 내려고 바꾼다).
pub type WriteFn = Arc<dyn Fn(&Path, &[u8]) -> Result<(), Error> + Send + Sync>;

/// `jobs.json` 저장소.
#[derive(Clone)]
pub struct JobStore {
    path: PathBuf,
    write: Option<WriteFn>,
}

impl std::fmt::Debug for JobStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("JobStore")
            .field("path", &self.path)
            .field("custom_write", &self.write.is_some())
            .finish()
    }
}

impl JobStore {
    /// `{data_dir}/jobs.json`.
    pub fn new(data_dir: impl Into<PathBuf>) -> Self {
        JobStore {
            path: data_dir.into().join(JOBS_FILE),
            write: None,
        }
    }

    /// 마지막 파일 쓰기(`atomic_write`)를 `write`로 바꾼다. 폴더 만들기는 그대로 한다. 테스트용.
    #[doc(hidden)]
    pub fn with_write_fn(mut self, write: WriteFn) -> Self {
        self.write = Some(write);
        self
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// 읽는다. 없으면 빈 목록, 깨졌으면 `.bad-{ts}`로 옮기고 빈 목록.
    pub fn load(&self) -> Result<Loaded, Error> {
        let bytes = match std::fs::read(&self.path) {
            Ok(b) => b,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Ok(Loaded {
                    file: JobsFile::default(),
                    backup: None,
                });
            }
            Err(e) => return Err(map_io_error("read", &self.path, e)),
        };
        match parse(&bytes) {
            Ok(mut file) => {
                file.repair_next_id();
                file.clean_urls();
                Ok(Loaded { file, backup: None })
            }
            Err(reason) => {
                let bad = unique_sibling(&self.path, ".bad-");
                rename_with_retry(&self.path, &bad)?;
                tracing::warn!(%reason, backup = %bad.display(), "깨진 작업 목록을 옮기고 빈 목록으로 시작");
                Ok(Loaded {
                    file: JobsFile::default(),
                    backup: Some(bad),
                })
            }
        }
    }

    /// 원자적으로 쓴다. 폴더가 없으면 만든다.
    pub fn save(&self, file: &JobsFile) -> Result<(), Error> {
        self.write_bytes(&Self::encode(file)?)
    }

    /// 저장할 바이트.
    pub fn encode(file: &JobsFile) -> Result<Vec<u8>, Error> {
        serde_json::to_vec_pretty(file)
            .map_err(|e| Error::Settings(format!("작업 목록 직렬화 실패: {e}")))
    }

    /// `encode`한 바이트를 원자적으로 쓴다. 폴더가 없으면 만든다.
    fn write_bytes(&self, bytes: &[u8]) -> Result<(), Error> {
        if let Some(dir) = self.path.parent().filter(|d| !d.as_os_str().is_empty()) {
            std::fs::create_dir_all(dir).map_err(|e| map_io_error("create dir", dir, e))?;
        }
        match &self.write {
            Some(w) => w(&self.path, bytes),
            None => atomic_write(&self.path, bytes),
        }
    }
}

/// 최상위 object이고 형식 버전이 맞을 때만 읽는다.
fn parse(bytes: &[u8]) -> Result<JobsFile, String> {
    let v: serde_json::Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if !v.is_object() {
        return Err("최상위가 object가 아닙니다".into());
    }
    let file: JobsFile = serde_json::from_value(v).map_err(|e| e.to_string())?;
    if file.v != JOBS_VERSION {
        return Err(format!("모르는 형식 버전 {}", file.v));
    }
    Ok(file)
}

/// 시작 때 한 번 저장된 목록을 실제 파일과 맞춘다(§7.1 reconcile 표).
///
/// | 저장된 상태 | 파일 | 결과 |
/// |---|---|---|
/// | `running`·`pausing`·`queued` | - | `interrupted`(자동 재개는 매니저가 설정을 보고 따로 한다), `stopped_at`이 없으면 지금 |
/// | `paused`·`interrupted`·`failed`·`skipped` | `.part`·sidecar가 있고 같은 작업 | `partial_bytes = committed_len` |
/// | 〃 | `.part`가 있고 sidecar를 읽지 못함(없음·깨짐이 아닌 오류) | `partial_bytes = .part 길이`(모른다, `partial_bytes`) |
/// | 〃 | 그 밖 | `partial_bytes = None` |
/// | `completed` | 보지 않음 | `missing = false`. 멈춘 드라이브가 앱을 뜨지 못하게 하지 않도록 연 뒤에 확인한다(`library_files`) |
///
/// 목록에 없는 고아 `.part`는 찾지 않는다.
///
/// 예약(`queued` + `scheduled_at`, f7 DC-F7.6)은 위 1행보다 먼저 [`schedule_verdict`]로 가른다.
///
/// | 예약 | 결과 |
/// |---|---|
/// | 시각 전(`Wait`) | `queued` + `scheduled_at` 그대로 |
/// | 지났고 유예 안(`Release`) | `queued` + `scheduled_at` 그대로. 매니저가 열 때 같은 시각으로 표시해 두고 첫 1초 틱이 그 관찰대로 풀어 시작한다(그 틱에 지움, app.md 191 ①) |
/// | 유예를 넘음(`Missed`) | `paused` + `scheduled_at` 유지("예약 시각 지남") |
///
/// 유예 안의 예약을 여기서 풀지 않는 것은 틱이 없는 명령줄(CLI)이 같은 `jobs.json`을 열어 남의 예약을 시작하지 않게 하려는 것이다
/// (app.md 구현 중 변경 190 ②).
pub fn reconcile(file: &mut JobsFile) {
    reconcile_at(file, now_secs());
}

/// [`reconcile`]을 시각 `now`(unix 초)로 한다(시험이 시각을 주입한다).
pub fn reconcile_at(file: &mut JobsFile, now: u64) {
    for j in &mut file.jobs {
        if j.status == JobStatus::Queued
            && let Some(at) = j.scheduled_at
        {
            if schedule_verdict(at, now) == ScheduleVerdict::Missed {
                j.set_status(JobStatus::Paused, now);
            }
        } else if j.status != JobStatus::Queued {
            // 예약이 붙은 채 남을 수 있는 것은 queued(예약 대기)와 paused(놓친 예약)뿐이다(손으로 고친 파일 대비)
            if j.status != JobStatus::Paused {
                j.scheduled_at = None;
            }
        }
        if matches!(
            j.status,
            JobStatus::Running | JobStatus::Pausing | JobStatus::Queued
        ) && j.scheduled_at.is_none()
        {
            j.status = JobStatus::Interrupted;
            // 이미 있으면(일시정지 중 앱이 꺼진 pausing 등) 처음 멈춘 시각을 지킨다
            j.stopped_at.get_or_insert(now);
        }
        j.clear_partial();
        j.missing = false;
        match j.status {
            JobStatus::Paused | JobStatus::Interrupted | JobStatus::Failed | JobStatus::Skipped => {
                j.refresh_partial();
            }
            _ => {}
        }
        reconcile_chat(j);
    }
}

/// 예약 시각에 대한 지금 판정(f7 DC-F7.1·F7.7). 실행 중 틱과 시작 때 reconcile이 같은 함수를 쓴다.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScheduleVerdict {
    /// 아직 시각 전: 시작하지 않는다
    Wait,
    /// 시각이 지났고 늦음이 `SCHEDULE_GRACE_MS` 안: 예약을 지우고 보통 대기로(슬롯이 있으면 곧 시작)
    Release,
    /// 늦음이 유예를 넘음: 시작하지 않고 `paused` + 예약 시각 유지
    Missed,
}

/// `scheduled_at`(unix 초)을 시각 `now`에 판정한다. 늦음이 유예와 같으면 아직 유예 안이다.
pub fn schedule_verdict(scheduled_at: u64, now: u64) -> ScheduleVerdict {
    if now < scheduled_at {
        return ScheduleVerdict::Wait;
    }
    let late_ms = (now - scheduled_at).saturating_mul(1000);
    if late_ms <= crate::consts::SCHEDULE_GRACE_MS {
        ScheduleVerdict::Release
    } else {
        ScheduleVerdict::Missed
    }
}

/// 채팅 하위 상태의 reconcile(chat.md §4.2 "앱을 다시 열 때").
///
/// | 저장된 채팅 | 영상 | 결과 |
/// |---|---|---|
/// | `running` | - | `interrupted` |
/// | `waiting` | 완료 | `interrupted`(채팅 차례를 기다리다 꺼짐) |
/// | `waiting` | 완료가 아님 | 그대로(영상을 이어받아 완료하면 줄 선다) |
/// | 그 밖 | - | 그대로 |
///
/// 받다 만 채팅 바이트(`partial_bytes`)는 늘 실제 파일로 다시 센다(`chat_partial_bytes`). 영상이 아닌 기록의 채팅은 버린다.
fn reconcile_chat(j: &mut JobRecord) {
    let ContentRef::Video { video_no } = j.content else {
        j.chat = None;
        return;
    };
    let completed = j.status == JobStatus::Completed;
    let Some(c) = j.chat.as_mut() else {
        return;
    };
    match c.phase {
        ChatPhase::Running => c.phase = ChatPhase::Interrupted,
        ChatPhase::Waiting if completed => c.phase = ChatPhase::Interrupted,
        _ => {}
    }
    c.partial_bytes = match c.phase {
        ChatPhase::Completed => None,
        _ => chzzk_core::chat::chat_partial_bytes(&j.output, video_no),
    };
}

/// 이 작업이 이어받을 수 있는 `.part`의 바이트(sidecar `committed_len`).
///
/// `.part`와 sidecar가 모두 있고 sidecar가 같은 작업(컨텐츠·화질·방식)이며 `.part`가 `committed_len`보다 짧지 않을 때만 `Some`이다.
/// `discard_on_start`(처음부터)가 켜져 있으면 늘 `None`이다.
/// sidecar가 없거나 깨졌거나 다른 작업이면 코어가 재개 때 새로 시작하므로 `None`이다.
/// (`check_output`은 이와 달리 sidecar가 없으면 `.part` 길이를 보여 준다. 섞지 않는다.)
/// 생방송은 마무리할 영상 조각이 있을 때만(`has_live_media`) `Some`이다. init만 든 녹화는 코어가 다음 실행에서 init을
/// 버리고 새로 녹화하므로 받은 것이 없다(core.md 61 M3). 그래서 경로 잡기(`keeps_recording`)·화면의 받은 부분 안내·
/// 자동 이어받기가 모두 이 한 규칙을 따른다.
/// sidecar는 잠그지 않고 읽기만 한다(`atomic_write`로 쓰이므로 반쯤 쓴 파일은 없다).
/// sidecar를 **읽지 못하면**(없음·깨짐이 아닌 읽기 오류: Windows 공유 위반·권한 거부 등) 받은 부분이 없는 것이 아니라
/// 모르는 것이라 `.part` 길이를 준다(Codex PR #113 2회차 ④). 그래야 실패한 녹화가 경로를 계속 잡고(`keeps_recording`),
/// 같은 녹화의 다른 옛 기록이 받은 부분을 잃은 것처럼 보여 형제 갱신(`refresh_siblings`)에서 빠지지 않는다. 코어도 그
/// sidecar를 읽지 못하면 아무것도 지우지 않고 오류다(`read_sidecar`의 세 상태).
pub fn partial_bytes(j: &JobRecord) -> Option<u64> {
    // "처음부터"로 표시된 작업은 다음 시작 때 `.part`를 지우므로 이어받을 것이 없다.
    if j.discard_on_start {
        return None;
    }
    let part_len = std::fs::metadata(part_path(&j.output))
        .ok()
        .filter(|m| m.is_file())?
        .len();
    let sc = match read_sidecar_checked(&j.output) {
        Ok(sc) => sc?,
        Err(e) => {
            tracing::warn!(error = %e, job = j.id.0, "sidecar를 읽지 못해 받은 부분이 있는 것으로 둔다");
            return Some(part_len);
        }
    };
    let live_without_media = sc.kind == PlaybackKind::Live && !sc.has_live_media();
    // `committed_len`보다 짧은 `.part`는 이 sidecar의 파일이 아니다(코어 `resume`이 둘 다 지우고 새로 시작한다, `Sidecar::describes`)
    (sc.owned_by(&j.owner()) && !live_without_media && sc.describes(part_len))
        .then_some(sc.committed_len)
}

/// 받은 부분(`partial_bytes`)이 있을 때 그 `.part`가 채울 전체 크기(UI 개편 M8b, DC-55 (2)). 재시작 뒤에는 진행률이 없어
/// 멈춘 행이 이 값으로 받은 만큼 막대를 남긴다.
/// - progressive: sidecar의 `progressive.totalLen`(서버가 길이를 주지 않았으면 모름).
/// - 빠른 다시보기(HLS): 받은 바이트를 받은 조각 수 비율로 늘린 추정(코어 `total_bytes_estimate`가 길이 비율로 하는 것과 같은
///   방식이다. sidecar에는 조각 길이가 없어 조각 수를 쓴다). 받은 조각이 없으면 모름.
/// - 생방송·받은 부분 없음·sidecar를 읽지 못함: 모름(`None`)
pub fn partial_total_bytes(j: &JobRecord) -> Option<u64> {
    let committed = partial_bytes(j)?;
    let sc = read_sidecar_checked(&j.output).ok()??;
    match sc.kind {
        PlaybackKind::Progressive => sc.progressive.and_then(|p| p.total_len),
        PlaybackKind::LiveRewindHls => {
            let h = sc.hls?;
            let (first, last) = h
                .range
                .map_or((0, h.segment_count), |r| (r.first, r.last_excl));
            let done = h.next_index.checked_sub(first)?;
            let total = last.checked_sub(first)?;
            if done == 0 || total == 0 || done > total {
                return None;
            }
            let est = u128::from(committed) * u128::from(total) / u128::from(done);
            u64::try_from(est).ok()
        }
        PlaybackKind::Live => None,
    }
}

/// 생방송 작업의 `.part`에 마무리할 영상 조각이 있는가(이 작업의 sidecar, init만이 아님). 자동 이어받기가 쓴다(core.md 61 M3).
pub fn live_media_ready(j: &JobRecord) -> bool {
    partial_bytes(j).is_some() && read_sidecar(&j.output).is_some_and(|s| s.has_live_media())
}

/// 새 생방송 녹화 작업의 고유값: 16바이트 난수 hex(32자).
pub fn new_recording_id() -> String {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).expect("OS 난수원을 쓸 수 없다");
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// `{output}.part.json`을 읽는다. 없거나 깨졌거나 읽지 못하면 `None`(안내용. 받은 부분 판단은 `partial_bytes`).
pub fn read_sidecar(output: &Path) -> Option<Sidecar> {
    read_sidecar_checked(output).ok().flatten()
}

/// `{output}.part.json`을 읽는다. 없거나 깨졌으면 `Ok(None)`, 그 밖의 읽기 실패는 `Err`(주인을 확인하지 못했다).
fn read_sidecar_checked(output: &Path) -> std::io::Result<Option<Sidecar>> {
    match std::fs::read(sidecar_path(output)) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).ok()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

/// 지금 unix 초.
pub fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// `{path}{sep}{ts}`, 이미 있으면 `-1`, `-2` …
pub(crate) fn unique_sibling(path: &Path, sep: &str) -> PathBuf {
    let ts = now_secs();
    let mut p = with_suffix(path, &format!("{sep}{ts}"));
    let mut n = 1;
    while p.exists() {
        p = with_suffix(path, &format!("{sep}{ts}-{n}"));
        n += 1;
    }
    p
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut s: OsString = path.as_os_str().to_owned();
    s.push(suffix);
    PathBuf::from(s)
}

/// `enqueue`의 구간 재검증. 구간을 받을 수 있는 요청인지는 코어와 같은 규칙(`accepts_range`)이다. 셸은 영상 길이를 모르므로(`EnqueueRequest`에 길이가 없다) 길이 없이 할 수 있는 것만 본다.
/// 시작이 길이를 넘는지·끝을 자를지는 코어 `select_range`(`rangeOutOfBounds`)가 맡는다.
///
/// 값은 바꾸지 않는다(끝 없음 `None`·초 미만 그대로): 정규화 자리는 이 한 번의 형 변환뿐이다.
pub fn validated_range(
    content: &ContentRef,
    quality_id: &str,
    kind: PlaybackKind,
    range: Option<TimeRangeDto>,
) -> Result<Option<TimeRange>, AppError> {
    let Some(r) = range else {
        return Ok(None);
    };
    if !accepts_range(content, quality_id, kind) {
        return Err(AppError::invalid_input(
            "구간은 빠른 다시보기와 일반 영상에서만 받을 수 있습니다",
        ));
    }
    if r.end_ms.is_some_and(|end| r.start_ms >= end) {
        return Err(AppError::invalid_input(
            "구간의 시작이 끝보다 앞이어야 합니다",
        ));
    }
    Ok(Some(r.into()))
}
