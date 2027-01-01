//! 다운로드 작업 관리자(docs/design/app.md §6).
//!
//! - **큐**: `enqueue`는 `queued`로 넣고 `pump()`한다. `pump()`는 스케줄러가 켜져 있고 `running + pausing`이
//!   동시 작업 수(설정 `max_parallel_downloads`, 1~3)보다 적은 동안 가장 먼저 줄 선 `queued`를 시작한다.
//!   `pausing`도 센다. 태스크가 아직 연결과 `.part` 잠금을 쥐고 있기 때문이다.
//!   **생방송 녹화는 따로 센다**(`MAX_LIVE`개까지 별도 lane): 몇 시간씩 도는 녹화가 VOD·클립 슬롯을 막지 않게 하고,
//!   VOD가 슬롯을 다 써도 방송이 시작될 때 바로 녹화가 시작되게 한다.
//!   '다 마치면' 전원 동작을 실행하는 동안(`hold_for_power`의 표지)에는 `pump`·`chat_pump`가 아무것도 시작하지 않는다.
//! - **이벤트 순서**: 상태를 바꾸고 저장할 목록을 넘기고 이벤트를 보내는 일을 모두 상태 잠금 안에서 한다. 그래서
//!   `Added` → `Status(running)` → `Progress`… → `Status(끝)` 순서가 실제 전이 순서와 같고, `subscribe`의
//!   스냅샷과 그 뒤 이벤트 사이에 빠지거나 겹치는 것이 없다. 잠금 순서는 상태 → sink 하나뿐이다.
//! - **저장**: `jobs.json`은 상태가 바뀔 때만 쓴다(진행률 틱마다 쓰지 않는다). 잠금 안에서는 목록을 복사해
//!   쓰기 스레드(`writer`)에 넘기기만 하고, 직렬화·`fsync`와 Windows rename 재시도(최대 약 3초 sleep)는 잠금
//!   밖에서 한다. 디스크가 느려도 진행률 콜백과 command가 상태 잠금에서 기다리지 않는다. 쓰기 스레드는 가장
//!   최근 목록만 쓴다. 쓰기 실패는 로그만 남기고 작업을 멈추지 않는다(메모리 상태가 기준이고, 다음 전이 때
//!   다시 쓴다). `quit`은 마지막에 `flush`해 종료 전에 디스크에 닿게 한다.
//! - **중복 방지**: 같은 최종 경로의 활성 작업(`queued·running·pausing·paused·interrupted`)이나 지우는 중인
//!   작업이 있으면 `duplicateOutput`. 경로 비교는 Windows·macOS에서 대소문자를 무시한다(NTFS·APFS 기본이 그렇다).
//!   두 작업이 같은 파일을 마무리(rename)하는 경합을 여기서 막는다. `enqueue`와 `resume`이 모두 검사한다.
//! - **멈춤**: `pause`·`remove`·`quit`은 `stop`을 먼저 적고 토큰을 취소한다. 코어는 셋 다 `Error::Cancelled`로
//!   끝나므로 `stop`으로 구분한다: `Pause` → `paused`, `Quit` → `interrupted`(다음 시작 때 이어받을 대상),
//!   `Remove` → 지운다. 이유 없이 `Cancelled`가 오면 `failed{internal}`이다.
//!   **생방송의 "중지"는 취소가 아니다**(`stop_job`, `StopReason::Finish`): 코어의 `live_stop`을 취소해 받은 만큼
//!   최종 파일로 마무리하고 `completed`가 된다(아무것도 받지 못했으면 `failed{nothingRecorded}`). `pause`는 생방송을
//!   거부하고(`invalidInput`, `.part`를 남기는 일시정지는 이어 붙일 수 없어 없다), `quit`은 생방송을 마무리한다.
//! - **`remove`의 순서**: 태스크의 `JoinHandle`을 꺼내 **잠금을 놓은 뒤** 기다리고, 그다음 `discard_partial`을
//!   부른다. 끝나는 태스크가 같은 잠금을 잡으므로 잡은 채 기다리면 교착이고, 먼저 지우면 `.part` 잠금 때문에
//!   `FileLocked`다(코어가 취소 뒤 체크포인트를 쓰는 중일 수도 있다).

use std::collections::{BTreeMap, HashMap};
use std::future::Future;
use std::num::NonZeroU64;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};

use chzzk_core::chat::{
    ChatOutcome, ChatProgress, ChatRequest, SubtitleFormat, chat_partial_bytes,
    discard_chat_partial,
};
use chzzk_core::mpd::AUDIO_QUALITY_ID;
use chzzk_core::naming::{MediaExt, output_path_ext};
use chzzk_core::{
    CancellationToken, ContentRef, Discarded, DownloadOutcome, DownloadRequest, Error, Phase,
    PlaybackKind, Progress, RateKnob, Resolved, Throttle, Throttles, TimeRange, discard_partial,
};
use std::time::Duration;
use tokio::runtime::Handle;
use tokio::task::JoinHandle;

use crate::after_action::JobView;
use crate::backend::Backend;
use crate::chat::{
    ChatOutputCheck, ChatPhase, ChatQueue, ChatRun, ChatState, ChatStop, percent_of,
};
use crate::dto::{
    ContentKindDto, EnqueueRequest, JobDto, JobEvent, JobId, JobStatus, LiveEndDto, OnExisting,
    OutputCheck, ProgressDto, TimeRangeDto,
};
use crate::error::{AppError, Stage};
use crate::events::EventSink;
use crate::jobs::{
    ContentFacts, JOBS_VERSION, JobRecord, JobStore, JobsFile, ScheduleVerdict, now_secs,
    reconcile_at, schedule_verdict,
};
use crate::library::{Library, LibraryRecord};
use crate::output::{OutputQuery, check_output};
use crate::volume;
use crate::writer::{Flusher, Writer};

/// 작업 시작 시점의 코어 클라이언트를 준다(쿠키 토글 때 셸이 클라이언트를 바꾼다).
pub type ClientFn<B> = Arc<dyn Fn() -> Arc<B> + Send + Sync>;

/// 예약 작업이 시작할 때 다시 하는 판정(f7 DC-F7.14: 시작 때 `OwnershipGate::admit`을 다시 탄다). 앱이 `set_start_check`로
/// 넣는다. 거부(세션 만료·남의 영상 등)면 그 오류로 일반 실패 행이 된다. 판정이 채널을 얻으려 컨텐츠를 방금 `resolve`했으면
/// 그 결과를 `Some`으로 돌려주고, 같은 태스크가 메모리로 받기(`Backend::download_resolved`)에 넘겨 다시 조회하지 않는다
/// (시작 때 resolve 1회, f7 AC-F7-16·app.md 구현 중 변경 192). 캐시 적중이면 `None`이고 받기의 `resolve`가 그 1회다.
/// 서명 주소·세션은 디스크·`jobs.json`에 저장하지 않는다
pub type StartCheck = Arc<
    dyn Fn(ContentRef) -> Pin<Box<dyn Future<Output = Result<Option<Resolved>, AppError>> + Send>>
        + Send
        + Sync,
>;

/// 작업에서 그림을 남길 때([`DownloadManager::set_job_hook`]).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum JobMoment {
    /// 녹화가 첫 조각을 받았다. 방송 번호를 모르는 옛 작업은 알리지 않는다
    RecordingStarted { channel_id: String, live_id: u64 },
    /// 영상·클립을 다 받았다(받은 기록에 이미 적혔다)
    Completed(ContentRef),
}

/// `JobMoment`를 받는 함수. 받기 태스크에서 부르므로 **기다리지 않고** 할 일을 띄우기만 해야 한다.
pub type JobHook = Arc<dyn Fn(JobMoment) + Send + Sync>;

/// 작업의 그림 주소를 주는 함수. 상태 잠금 안에서 부르므로 매니저를 다시 부르거나 오래 걸리면
/// 안 된다.
pub type JobThumb = Arc<dyn Fn(&JobDto) -> Option<String> + Send + Sync>;

/// 벽시계(unix 초). 창 닫기 확인의 예약 수가 읽는다. 시험이 `set_clock`으로 바꿔 끼워 시각을 읽는 순간을 잡는다.
pub type Clock = Arc<dyn Fn() -> u64 + Send + Sync>;

/// 창 닫기 확인(D1)에 쓰는 두 수. 한 잠금 안에서 함께 센 값이다([`DownloadManager::close_counts`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CloseCounts {
    /// 받는 중(`running`·`pausing`)인 작업 수
    pub running: usize,
    /// 아직 시각이 오지 않은 예약 수
    pub scheduled: usize,
}

/// 완료·건너뜀을 남기는 개수. 넘으면 오래된 것부터 지운다.
pub const MAX_FINISHED: usize = 100;

pub use crate::consts::FINISHED_KEEP_SECS;

/// 동시에 녹화할 수 있는 생방송 수(VOD 슬롯과 별개 lane).
pub const MAX_LIVE: usize = 3;

/// 마친 녹화의 길이를 읽는 제한 시간. 종료가 기다리는 [`QUIT_TIMEOUT`]보다 넉넉히 짧아야 한다.
const LENGTH_TIMEOUT: Duration = Duration::from_secs(1);

/// 동시 작업 수 범위(코어 `settings::MAX_PARALLEL_DOWNLOADS`와 같다).
pub const MIN_PARALLEL: u8 = 1;
pub const MAX_PARALLEL: u8 = chzzk_core::settings::MAX_PARALLEL_DOWNLOADS;

/// 매니저를 만드는 값.
pub struct ManagerConfig<B> {
    pub client: ClientFn<B>,
    pub store: JobStore,
    /// 받은 기록. 완료한 작업을 여기에도 적는다(목록에서 지워도 남는다). `None`이면 적지 않는다
    pub library: Option<Library>,
    /// 작업 태스크를 띄울 런타임. 앱은 `tauri::async_runtime::handle().inner().clone()`
    pub runtime: Handle,
    /// 설정 `max_parallel_downloads`. 1~3으로 자른다
    pub max_parallel: u8,
    /// 설정 `auto_resume_interrupted`. 켜져 있으면 열자마자 `interrupted`를 모두 다시 줄 세운다
    pub auto_resume: bool,
    /// 설정 `total_rate_limit`(바이트/초, `None` = 끔). 생방송이 아닌 모든 작업의 합계 상한(rate-limit.md)
    pub total_rate_limit: Option<u64>,
    /// 설정 `job_rate_limit`(바이트/초, `None` = 끔). 생방송이 아닌 작업마다의 상한
    pub job_rate_limit: Option<u64>,
}

/// 앱 종료(`quit`) 때 멈추기를 기다리는 시간.
pub const QUIT_TIMEOUT: Duration = Duration::from_secs(3);

/// 태스크가 멈춘 이유. 코어는 일시정지·제거·종료 모두 `Error::Cancelled`로 끝나므로 이것으로 구분한다.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum StopReason {
    Pause,
    Remove,
    Quit,
    /// 생방송 중지: 취소가 아니라 받은 만큼 마무리한다
    Finish,
}

/// `enqueue` 때 설정에서 오는 값.
#[derive(Clone, Debug)]
pub struct JobDefaults {
    /// 요청에 폴더가 없을 때 쓰는 폴더(설정 폴더, 없으면 기본 폴더)
    pub download_folder: PathBuf,
    /// 설정 `segment_concurrency`. 이 작업에 고정된다
    pub segment_concurrency: u8,
    /// 설정 `chat_subtitle`. 채팅을 함께 받는 작업에 고정된다(chat.md §4.1)
    pub chat_subtitle: SubtitleFormat,
    /// 설정 `embed_metadata`. 이 작업에 고정된다(받는 도중 설정을 바꿔도 이어받기 때 같은 값을 쓴다, mp4-metadata.md §9.2)
    pub embed_metadata: bool,
}

/// 세대와 그 태스크 핸들(`quit`이 기한을 넘긴 채팅 실행에 돌려준다).
type RunHandle = (u64, JoinHandle<()>);

/// 태스크의 끝.
enum End {
    Done(DownloadOutcome),
    Cancelled,
    Error(Error),
    /// 셸 쪽 실패(태스크 패닉 등)
    Failed(AppError),
}

struct Job {
    rec: JobRecord,
    cancel: Option<CancellationToken>,
    /// 생방송만: 취소하면 코어가 받은 만큼 마무리한다(`DownloadRequest::live_stop`)
    live_stop: Option<CancellationToken>,
    handle: Option<JoinHandle<()>>,
    last_progress: Option<ProgressDto>,
    stop: Option<StopReason>,
    /// `remove`가 진행 중이다. 다른 동작은 이 작업을 없는 것으로 본다(중복 검사에는 남는다)
    removing: bool,
    /// 줄 선 순서(FIFO). `queued`가 될 때마다 새로 받는다
    queue_seq: u64,
    /// 태스크 세대. `start`마다 새로 받고 태스크가 `finish`·진행률에 들고 온다. 자기 세대가 아닌 태스크의 보고는 버린다
    run: u64,
    /// 이 기록이 `jobs.json`에 저장된 것을 확인했는가. 파일에서 읽은 기록은 `true`, 새로 추가한 생방송 녹화는 `false`이고
    /// 첫 시작이 저장을 확인한다(주인 기록 없이 녹화를 남기지 않는다, core.md 61)
    saved: bool,
    /// `quit` 기한 안에 멈추지 않아 태스크가 아직 도는 세대(worker.md 구현 중 변경 76·80). 그 태스크가 `finish`할 때까지
    /// 슬롯(`max_running`)과 출력 경로를 차지하고 같은 작업을 새로 시작하지 않는다(옛 태스크가 아직 `.part`를 쓴다)
    detached: Option<u64>,
    /// 이 작업의 채팅 태스크(`ChatRun`)가 살아 있다. `start_chat_task`가 켜고 `finish_chat`이 `ChatRun`을 꺼낼 때 끈다.
    /// 종료 기한을 넘긴 실행은 `paused`·`interrupted`로 보여도 아직 채팅 파일을 쓰므로, 출력 예약·정리 보호는 표시 단계가
    /// 아니라 이것을 본다(Codex PR #141 3차 ①)
    chat_alive: bool,
    /// 예약이 풀려 줄 선 작업(틱·[지금 받기]): 다음 시작 때 `StartCheck`를 먼저 부른다(f7 DC-F7.14). 시작하면 끈다.
    /// 저장하지 않는다(재시작 뒤 풀리는 예약은 그 틱이 다시 켠다)
    admit_on_start: bool,
    /// 이번 실행이 생방송의 첫 조각을 받았다(`recording_started_at`을 한 번만 적는다)
    live_started: bool,
    /// 앱을 열 때 reconcile이 유예 안(`Release`)으로 본 예약(F7-M2 리뷰 D3, DC-F7.7 "처음 관찰 때"). reconcile은 명령줄이
    /// 남의 예약을 시작하지 않게 그 자리에서 풀지 않으므로(app.md 190 ②), 첫 틱이 그때의 시각으로 다시 판정하면 열 때
    /// 유예 안이던 예약이 틱까지의 몇 초 사이에 놓친 예약이 될 수 있다. 이 표시가 있으면 첫 틱은 시각과 상관없이 푼다.
    /// 저장하지 않는다(다음 실행은 다시 연 순간으로 판정한다)
    released_at_open: bool,
}

impl Job {
    fn new(rec: JobRecord, queue_seq: u64) -> Self {
        Job {
            rec,
            cancel: None,
            live_stop: None,
            handle: None,
            last_progress: None,
            stop: None,
            removing: false,
            queue_seq,
            run: 0,
            saved: true,
            detached: None,
            chat_alive: false,
            admit_on_start: false,
            live_started: false,
            released_at_open: false,
        }
    }

    fn dto(&self) -> JobDto {
        self.rec.to_dto(self.last_progress.clone())
    }

    /// 지금 경로를 쓰거나(활성·quit 기한을 넘긴 옛 태스크·완료 뒤 채팅 대기·받는 중) 곧 `.part`를 지운다(지우는 중).
    /// `failed`를 지우는 동안 새 작업이 같은 경로를 가져가면 그 작업의 `.part`를 지우게 된다.
    fn uses_output(&self) -> bool {
        self.removing
            || self.rec.status.is_active()
            || self.detached.is_some()
            || self.collects_chat()
    }

    /// 영상은 완료됐고 채팅이 줄에 있거나 받는 중이다. 그동안 같은 출력에 다른 영상이 들어오면 바뀐 영상 옆에
    /// 원래 영상의 채팅·자막이 놓이므로 출력을 예약한다(Codex PR #141 ①, app.md 85). 완료가 아닌 작업의 대기 채팅은
    /// 영상 상태가 예약을 정한다. 멈춘·실패한 채팅은 예약하지 않는다(다른 영상이면 코어가 sidecar를 보고 처음부터 받는다).
    /// 단 채팅 태스크가 아직 살아 있으면(종료 기한을 넘겨 멈춘 것으로 보이는 실행) 끝날 때까지 예약한다(3차 ①).
    fn collects_chat(&self) -> bool {
        self.chat_alive
            || self.rec.status == JobStatus::Completed
                && self
                    .rec
                    .chat
                    .as_ref()
                    .is_some_and(|c| matches!(c.phase, ChatPhase::Waiting | ChatPhase::Running))
    }

    /// 끝났지만(failed·skipped) 이 작업의 녹화 `.part`가 남은 생방송. 다시 받을 수 없으니 경로를 내주지 않는다(core.md 61).
    fn keeps_recording(&self) -> bool {
        self.is_live()
            && matches!(self.rec.status, JobStatus::Failed | JobStatus::Skipped)
            && self.rec.partial_bytes.is_some()
    }

    /// 같은 경로 충돌 검사에서 이 작업이 최종 경로를 차지하는가: `uses_output`이거나 `keeps_recording`.
    fn holds_output(&self) -> bool {
        self.uses_output() || self.keeps_recording()
    }

    /// "완료 지우기"·오래된 기록 정리가 레코드만 지워도 되는가. `completed`와 `.part`가 없는 `skipped`.
    /// 받는 동안 같은 이름의 파일이 생겨 건너뛴 작업은 받은 `.part`가 남아 있어("덮어쓰고 받기"로 쓸 수
    /// 있다) 레코드만 지우면 파일이 버려진 채 남으므로 정리하지 않는다(`remove`로 지운다).
    /// 채팅이 돌고 있거나(대기·받는 중) 받다 만 채팅 파일이 남은 완료 작업도 같은 이유로 정리하지 않는다(chat.md §4.3).
    fn clearable(&self) -> bool {
        match self.rec.status {
            JobStatus::Completed => {
                !self.chat_alive && !self.rec.chat.as_ref().is_some_and(ChatState::holds_files)
            }
            JobStatus::Skipped => self.rec.partial_bytes.is_none(),
            _ => false,
        }
    }

    /// 생방송 작업인가(별도 lane, 중지는 마무리).
    fn is_live(&self) -> bool {
        matches!(self.rec.content, ContentRef::Live { .. })
    }

    /// 다시 줄 세울 수 있는가. paused·failed·interrupted·skipped는 늘, 완료는 "처음부터"이고 최종 파일이 없을 때만이다
    /// (파일 없음 행의 [처음부터 다시 받기], UI 개편 DC-55 (4)). 생방송 완료는 지난 방송을 다시 받을 수 없어 뺀다.
    fn requeueable(&self, restart: bool) -> bool {
        match self.rec.status {
            JobStatus::Paused | JobStatus::Failed | JobStatus::Interrupted | JobStatus::Skipped => {
                true
            }
            JobStatus::Completed => {
                // 디스크가 답하지 않으면 파일이 없다고 하지 않는다
                restart && !self.is_live() && crate::probe::is_file(&self.rec.output) == Some(false)
            }
            JobStatus::Queued | JobStatus::Running | JobStatus::Pausing => false,
        }
    }

    /// 멈춤 요청을 보낸다. 생방송은 마무리(`live_stop`), 나머지는 취소.
    fn signal_stop(&self) {
        let token = if self.is_live() {
            self.live_stop.as_ref()
        } else {
            self.cancel.as_ref()
        };
        if let Some(t) = token {
            t.cancel();
        }
    }

    fn busy(&self) -> bool {
        matches!(self.rec.status, JobStatus::Running | JobStatus::Pausing)
    }

    /// 시각 `now`에 아직 시각이 오지 않은 예약인가(`scheduled_count_at`·`close_counts`가 함께 쓰는 규칙)
    fn waits_schedule(&self, now: u64) -> bool {
        !self.removing
            && self.rec.status == JobStatus::Queued
            && self.rec.scheduled_at.is_some_and(|at| at > now)
    }

    /// 슬롯을 차지하는가: 받는 중이거나, quit 기한을 넘긴 옛 태스크가 아직 돈다
    fn occupies_slot(&self) -> bool {
        self.busy() || self.detached.is_some()
    }
}

struct State {
    jobs: BTreeMap<JobId, Job>,
    next_id: u64,
    next_seq: u64,
    sink: Option<Box<dyn EventSink>>,
    /// 화면에 주는 작업마다 그림 주소를 채운다(앱이 한 번 넣는다)
    thumb: Option<JobThumb>,
    max_running: usize,
    scheduler_enabled: bool,
    /// 마지막 `quit`이 멈춘(그때 `running`이던) 작업. `cancel_quit`이 이것만 되살린다(A4, D7)
    quit_stopped: Vec<JobId>,
    /// 채팅 수집 줄(한 번에 하나, chat.md §4.2)
    chat: ChatQueue,
    /// 마지막 `quit`이 멈춘 채팅 작업. `cancel_quit`이 되살린다
    quit_stopped_chat: Option<JobId>,
    /// '다 마치면' 전원 동작(끄기·절전)을 실행하는 중이다([`DownloadManager::hold_for_power`]). 켜진 동안 `pump`·
    /// `chat_pump`는 아무것도 시작하지 않는다: 등록·재개·[지금 받기]·예약 풀림은 받아 두되 `queued`(채팅은 대기)로
    /// 두고, 표지를 놓을 때 시작한다(issue #348, app.md 구현 중 변경 967)
    power_hold: bool,
}

impl State {
    fn emit(&mut self, e: JobEvent) {
        let e = self.with_thumb(e);
        self.deliver(|s| s.send(e));
    }

    /// 상태가 바뀌지 않은 레코드 갱신([`EventSink::refresh`]).
    fn emit_refresh(&mut self, e: JobEvent) {
        let e = self.with_thumb(e);
        self.deliver(|s| s.refresh(e));
    }

    /// 화면에 줄 작업. 그림 주소는 작업에 저장하지 않고 줄 때마다 채운다.
    fn shown(&self, mut job: JobDto) -> JobDto {
        job.thumb = self.thumb.as_ref().and_then(|f| f(&job));
        job
    }

    fn with_thumb(&self, e: JobEvent) -> JobEvent {
        match e {
            JobEvent::Added { job } => JobEvent::Added {
                job: self.shown(job),
            },
            JobEvent::Status { job } => JobEvent::Status {
                job: self.shown(job),
            },
            e @ (JobEvent::Progress { .. } | JobEvent::Removed { .. } | JobEvent::Chat { .. }) => e,
        }
    }

    fn deliver(&mut self, send: impl FnOnce(&dyn EventSink) -> bool) {
        if let Some(s) = &self.sink
            && !send(&**s)
        {
            tracing::debug!("이벤트 구독자가 사라져 비운다");
            self.sink = None;
        }
    }

    fn file(&self) -> JobsFile {
        JobsFile {
            v: JOBS_VERSION,
            next_id: self.next_id,
            jobs: self.jobs.values().map(|j| j.rec.clone()).collect(),
            // 저장할 때 쓰기 스레드가 채운다
            unrecorded: Vec::new(),
        }
    }

    fn seq(&mut self) -> u64 {
        self.next_seq += 1;
        self.next_seq
    }

    fn snapshot(&self) -> Vec<JobDto> {
        self.jobs.values().map(|j| self.shown(j.dto())).collect()
    }

    /// 사용자에게 보이는 작업(지우는 중이 아닌 것).
    fn visible(&mut self, id: JobId) -> Result<&mut Job, AppError> {
        self.jobs
            .get_mut(&id)
            .filter(|j| !j.removing)
            .ok_or_else(|| AppError::job_not_found(id))
    }

    /// 제어 동작의 대상. 없으면 `jobNotFound`, 지우는 중이면 `None`(두 번 누른 "취소" 등은 조용히 넘긴다).
    fn target(&mut self, id: JobId) -> Result<Option<&mut Job>, AppError> {
        match self.jobs.get_mut(&id) {
            None => Err(AppError::job_not_found(id)),
            Some(j) if j.removing => Ok(None),
            Some(j) => Ok(Some(j)),
        }
    }

    /// `output`과 같은 파일을 쓰는 활성 작업(`except` 제외).
    fn active_with_output(&self, output: &Path, except: Option<JobId>) -> Option<JobId> {
        let key = output_key(output);
        self.jobs
            .values()
            .find(|j| {
                Some(j.rec.id) != except && j.holds_output() && output_key(&j.rec.output) == key
            })
            .map(|j| j.rec.id)
    }

    /// 작업 `id`의 끊긴 채팅을 되살리면 안 되는가: 같은 출력을 다른 작업이 쓰고 있다(그 사이 다른 영상이 들어왔다).
    /// 영상의 `blocks_requeue`처럼 이번에는 건너뛰고 `interrupted`로 둔다(Codex PR #141 ①, app.md 85-13).
    /// 출력이 다른 컨텐츠로 대체된 기록(`output_replaced`)도 같다(Codex PR #141 2차 ①).
    fn chat_output_taken(&self, id: JobId) -> bool {
        self.jobs.get(&id).is_some_and(|j| {
            j.rec.output_replaced || self.active_with_output(&j.rec.output, Some(id)).is_some()
        })
    }

    /// 같은 출력의 다른 기록(`except` 제외, 지우는 중 제외)이 받다 만 채팅 파일을 쥐고 있는가(`ChatState::holds_files`).
    /// 같은 영상이면 채팅 `.part`·sidecar 하나를 함께 가리키므로(멈춘 채팅은 출력을 예약하지 않는다) 지우지 않는다
    /// (Codex PR #141 ③).
    fn chat_part_shared(&self, output: &Path, except: JobId) -> bool {
        let key = output_key(output);
        self.jobs.values().any(|j| {
            j.rec.id != except
                && !j.removing
                && output_key(&j.rec.output) == key
                && j.rec.chat.as_ref().is_some_and(ChatState::holds_files)
        })
    }

    /// 작업 `id`를 다시 줄 세울 때 같은 경로를 막는 다른 작업. `active_with_output`과 같고, 멈춰 있으면서 같은 녹화
    /// `.part`의 주인인 기록(`keeps_recording`이고 `PartOwner`가 같다)은 막지 않는다. v0.7.0은 실패한 작업의 경로를
    /// 새 작업에 내줬고 옛 기록·sidecar는 모두 `recordingId`가 없어(None = None) 한 녹화를 여럿이 함께 가리킬 수 있다.
    /// 그중 하나로 이어받으면 그 녹화를 저장한다(Codex PR #113 ④). 새 녹화(`enqueue`)와 `remove`는 이 예외를 쓰지 않는다.
    fn blocks_requeue(&self, id: JobId) -> Option<JobId> {
        let me = &self.jobs.get(&id)?.rec;
        let key = output_key(&me.output);
        self.jobs
            .values()
            .find(|j| {
                j.rec.id != id
                    && j.holds_output()
                    && output_key(&j.rec.output) == key
                    && !(!j.uses_output() && j.keeps_recording() && same_owner(&j.rec, me))
            })
            .map(|j| j.rec.id)
    }
}

/// 녹화 작업 `rec`가 끝났다. 같은 녹화 `.part`를 함께 가리키던 멈춘 옛 기록(v0.7.0, `blocks_requeue`의 예외)의 받은 부분을
/// 다시 센다. `rec`가 그 녹화를 저장했으면 `.part`가 없어져 `None`이 된다(남겨 두면 화면이 [이어받기]를 앞세우고, 누르면
/// 지금 방송을 옛 이름으로 새로 녹화한다).
///
/// 저장했으면 그 옛 기록의 덮어쓰기(`overwrite`)를 건너뛰기(`skip`)로 내린다. 받은 부분이 없어진 옛 기록을 다시 시도하면
/// 지금 방송을 같은 출력에 새로 녹화하는데, 덮어쓰기면 방금 저장한 녹화를 덮어쓴다(Codex PR #113 확인). 건너뛰기면 코어가
/// 녹화를 시작하지 않고 `skipped`로 끝나고, 덮어쓰려면 사용자가 [덮어쓰고 받기]를 따로 누른다(`requeue`).
///
/// 대상은 받은 부분 표시(`keeps_recording`)와 관계없이 같은 출력·같은 주인인 끝난(failed·skipped) 생방송 기록 모두다.
/// 앞서 받은 부분이 내려간 기록도 덮어쓰기가 남아 있으면 다시 시도로 저장된 녹화를 덮어쓴다(Codex PR #113 2회차 ④).
fn refresh_siblings(st: &mut State, rec: &JobRecord) {
    let key = output_key(&rec.output);
    let saved = rec.status == JobStatus::Completed;
    let mut changed = Vec::new();
    for j in st.jobs.values_mut() {
        if j.rec.id == rec.id
            || j.uses_output()
            || !j.is_live()
            || !matches!(j.rec.status, JobStatus::Failed | JobStatus::Skipped)
            || output_key(&j.rec.output) != key
            || !same_owner(&j.rec, rec)
        {
            continue;
        }
        let before = j.rec.partial_bytes;
        j.rec.refresh_partial_soon();
        let now = j.rec.partial_bytes;
        let mut touched = now != before;
        if saved && now.is_none() && j.rec.on_existing == OnExisting::Overwrite {
            j.rec.on_existing = OnExisting::Skip;
            touched = true;
        }
        if touched {
            changed.push(j.dto());
        }
    }
    for job in changed {
        st.emit(JobEvent::Status { job });
    }
}

/// 두 기록이 같은 `.part`의 주인인가(`PartOwner`의 다섯 값이 같다).
fn same_owner(a: &JobRecord, b: &JobRecord) -> bool {
    let (x, y) = (a.owner(), b.owner());
    x.content == y.content
        && x.quality_id == y.quality_id
        && x.kind == y.kind
        && x.recording_id == y.recording_id
        && x.range == y.range
}

/// 같은 파일인지 비교할 열쇠.
///
/// - 경로 구성 요소로 다시 조립해 겹친 구분자·끝 구분자를 없앤다. Windows는 `/`와 `\`가 하나가 된다
///   (옛 Go 설정의 `D:/Videos`와 폴더 선택기의 `D:\Videos`가 같은 파일을 가리킨다).
/// - `.`·`..`는 여기서 풀지 않는다. 열쇠에 들어오는 경로는 모두 `resolve_folder`를 지난 폴더로 만들어지고
///   (`check_output`·`enqueue`, `resume`은 그렇게 저장된 `rec.output`), 거기서 `.`·`..` 구성 요소를 거부한다
///   (`check_folder_segments`). `..`를 글자로 풀면 심볼릭 링크를 지날 때 틀린 열쇠가 된다.
///   심볼릭 링크 별칭(macOS `/tmp` 대 `/private/tmp` 등)은 같은 파일로 보지 않는다.
/// - Windows·macOS 기본 파일 시스템은 대소문자를 구분하지 않으므로 소문자로 비교한다.
///   (macOS의 유니코드 정규화 차이는 보지 않는다. 이름은 모두 같은 코드 경로로 만들어진다.)
pub fn output_key(p: &Path) -> String {
    let normalized: PathBuf = p.components().collect();
    let s = normalized.to_string_lossy();
    if cfg!(any(windows, target_os = "macos")) {
        s.to_lowercase()
    } else {
        s.into_owned()
    }
}

/// 목록에서 빠졌지만 받은 기록에 저장된 것을 아직 확인하지 못한 완료 작업. 상태 잠금을 쥔 채 잠가도 된다(반대는 안 된다).
#[derive(Clone, Default)]
struct Unrecorded(Arc<Mutex<Vec<JobRecord>>>);

impl Unrecorded {
    fn lock(&self) -> MutexGuard<'_, Vec<JobRecord>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// 받은 기록이 디스크에 닿기를 기다린다. 닿지 못했으면 남은 완료를 `file`에 함께 적는다.
    fn settle(&self, library: &Library, file: &mut JobsFile) {
        let waiting = self.lock().clone();
        match library.flush_checked() {
            Ok(()) => self
                .lock()
                .retain(|j| !waiting.iter().any(|w| same_completion(w, j))),
            Err(_) => file.unrecorded = self.lock().clone(),
        }
    }
}

/// 마무리할 생방송 조각이 있는가. 디스크가 제때 답하지 않으면 없는 것으로 본다(사용자가 이어받을 수 있다).
fn live_media_ready_soon(rec: &JobRecord) -> bool {
    let r = rec.clone();
    crate::probe::ask(&rec.output, move || crate::jobs::live_media_ready(&r)).unwrap_or(false)
}

/// 완료 작업의 파일 자리를 바꾼다. 받다 만 채팅이 있으면 그 자리가 `output`에서 나오므로 그대로 두고 `false`다.
fn move_record(rec: &mut JobRecord, to: &Path) -> bool {
    let chat_pending = rec.chat.as_ref().is_some_and(|c| {
        c.partial_bytes.is_some() || matches!(c.phase, ChatPhase::Waiting | ChatPhase::Running)
    });
    if rec.status != JobStatus::Completed || chat_pending {
        return false;
    }
    rec.output = to.to_path_buf();
    rec.missing = false;
    rec.output_replaced = false;
    true
}

/// 완료 작업의 자리를 그 기록의 자리로 맞추고 바뀐 작업을 준다. 기록이 디스크에 닿은 뒤에만 작업을 옮기므로 둘이 다르면 기록이
/// 새것이다. `relinked`는 방금 이은 기록이고, 앱을 열 때는(`None`) 자리가 다른 것 모두다(기록만 저장되고 꺼졌다).
/// 채팅 때문에 옛 자리에 남는 작업은 `Library::fill`이 건너뛴다.
fn follow_records(
    jobs: &mut BTreeMap<JobId, Job>,
    records: &[Arc<LibraryRecord>],
    relinked: Option<&[u64]>,
) -> Vec<JobDto> {
    let mut moved = Vec::new();
    for j in jobs.values_mut().filter(|j| !j.removing && !j.chat_alive) {
        if let Some(r) = record_of(&j.rec, records)
            && !r.replaced
            && relinked.map_or(r.output != j.rec.output, |ids| ids.contains(&r.id))
            && move_record(&mut j.rec, &r.output)
        {
            moved.push(j.dto());
        }
    }
    moved
}

/// 이 완료의 기록: 이 완료가 만든 것, 없으면 같은 파일을 다시 받아 이 완료를 대신한 것.
fn record_of<'a>(
    j: &JobRecord,
    records: &'a [Arc<LibraryRecord>],
) -> Option<&'a Arc<LibraryRecord>> {
    if j.status != JobStatus::Completed {
        return None;
    }
    let finished_at = j.finished_at.unwrap_or(j.created_at);
    let key = output_key(&j.output);
    records
        .iter()
        .find(|r| r.job_id == j.id.0 && r.finished_at == finished_at)
        .or_else(|| {
            records.iter().rev().find(|r| {
                r.same_content(&j.content, j.range)
                    && (output_key(&r.output) == key || r.was_at(&j.output, finished_at))
            })
        })
}

fn same_completion(a: &JobRecord, b: &JobRecord) -> bool {
    a.id == b.id && a.finished_at == b.finished_at
}

struct Inner<B> {
    client: ClientFn<B>,
    runtime: Handle,
    state: Mutex<State>,
    writer: Writer<JobsFile>,
    library: Option<Library>,
    unrecorded: Unrecorded,
    /// 속도 상한 값(rate-limit.md §3.3). 꺼져 있어도 늘 작업에 붙여, 받는 중에 켜도 다음 조각부터 걸린다.
    total_knob: RateKnob,
    job_knob: RateKnob,
    /// 전체 합계 bucket. 매니저가 사는 동안 하나이고 모든 (생방송이 아닌) 작업이 복제해서 쓴다.
    shared: Throttle,
    /// 예약 작업 시작 때의 판정(앱이 한 번 넣는다). 없으면 판정 없이 시작한다(로그인을 쓰지 않는 빌드·시험)
    start_check: OnceLock<StartCheck>,
    /// 벽시계(시험만 넣는다). 없으면 `now_secs`
    clock: OnceLock<Clock>,
    job_hook: OnceLock<JobHook>,
}

/// 설정의 바이트/초 값을 코어 knob 값으로. 0은 끔이다.
fn rate_value(bps: Option<u64>) -> Option<NonZeroU64> {
    bps.and_then(NonZeroU64::new)
}

/// '다 마치면' 전원 동작 실행 중 표지([`DownloadManager::hold_for_power`]). 떨어뜨리면 표지를 놓고 보류한 작업을
/// 시작한다(요청 실패·절전에서 깨어 앱이 남을 때). 끄기 요청이 성공해 앱이 끝나는 길은 [`PowerHold::keep`]으로 놓지 않는다.
#[must_use = "떨어뜨리는 순간 표지를 놓는다"]
pub struct PowerHold<B: Backend> {
    mgr: Option<DownloadManager<B>>,
}

impl<B: Backend> PowerHold<B> {
    /// 표지를 놓지 않고 끝낸다(앱이 곧 끝난다. 보류한 작업은 `queued`로 저장되어 다음 실행의 reconcile이 다룬다).
    pub fn keep(mut self) {
        self.mgr = None;
    }
}

impl<B: Backend> Drop for PowerHold<B> {
    fn drop(&mut self) {
        if let Some(m) = self.mgr.take() {
            m.release_power_hold();
        }
    }
}

impl<B: Backend> std::fmt::Debug for PowerHold<B> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PowerHold")
            .field("held", &self.mgr.is_some())
            .finish()
    }
}

/// 다운로드 작업 관리자. 복제하면 같은 매니저를 가리킨다.
pub struct DownloadManager<B: Backend> {
    inner: Arc<Inner<B>>,
}

impl<B: Backend> Clone for DownloadManager<B> {
    fn clone(&self) -> Self {
        DownloadManager {
            inner: Arc::clone(&self.inner),
        }
    }
}

fn clamp_parallel(n: u8) -> usize {
    usize::from(n.clamp(MIN_PARALLEL, MAX_PARALLEL))
}

impl<B: Backend> DownloadManager<B> {
    /// `jobs.json`을 읽고 reconcile한 뒤 저장한다. 작업은 시작하지 않는다(`interrupted`로 복원).
    pub fn open(cfg: ManagerConfig<B>) -> Result<Self, AppError> {
        Self::open_at(cfg, now_secs())
    }

    /// [`open`]을 시각 `now`(unix 초)로 한다(시험이 연 순간의 벽시계를 주입한다). reconcile과 "열 때 유예 안" 표시가 같은
    /// 시각을 쓴다.
    pub fn open_at(cfg: ManagerConfig<B>, now: u64) -> Result<Self, AppError> {
        let mut file = cfg.store.load().map_err(AppError::from)?.file;
        reconcile_at(&mut file, now);
        let mut st = State {
            jobs: BTreeMap::new(),
            next_id: file.next_id,
            next_seq: 0,
            sink: None,
            thumb: None,
            max_running: clamp_parallel(cfg.max_parallel),
            scheduler_enabled: true,
            quit_stopped: Vec::new(),
            chat: ChatQueue::default(),
            quit_stopped_chat: None,
            power_hold: false,
        };
        for rec in file.jobs {
            let seq = st.seq();
            // reconcile 뒤에도 `queued` + 예약인 작업은 시각 전(Wait)이거나 유예 안(Release)이다(넘은 것은 paused)
            let released_at_open = rec.status == JobStatus::Queued
                && rec
                    .scheduled_at
                    .is_some_and(|at| schedule_verdict(at, now) == ScheduleVerdict::Release);
            let mut job = Job::new(rec, seq);
            job.released_at_open = released_at_open;
            st.jobs.insert(job.rec.id, job);
        }
        // 자동 이어받기로 새 완료가 생겨 오래된 완료를 밀어내기 전에 옮긴다
        if let Some(l) = &cfg.library {
            follow_records(&mut st.jobs, &l.records(), None);
            l.fill(
                file.unrecorded
                    .iter()
                    .chain(st.jobs.values().map(|j| &j.rec)),
            );
        }
        let unrecorded = Unrecorded(Arc::new(Mutex::new(file.unrecorded)));
        let writer = {
            let (store, library) = (cfg.store, cfg.library.clone());
            let unrecorded = unrecorded.clone();
            Writer::spawn("jobs-writer", "작업 목록", move |mut file: JobsFile| {
                // 받은 기록이 먼저 디스크에 닿는다: 목록에서 뺀 완료가 어디에도 없는 순간을 만들지 않는다
                if let Some(l) = &library {
                    unrecorded.settle(l, &mut file);
                }
                store.save(&file)
            })
        };
        let total_knob = RateKnob::new(rate_value(cfg.total_rate_limit));
        let inner = Arc::new(Inner {
            client: cfg.client,
            runtime: cfg.runtime,
            state: Mutex::new(st),
            writer,
            library: cfg.library,
            unrecorded,
            shared: Throttle::new(total_knob.clone()),
            total_knob,
            job_knob: RateKnob::new(rate_value(cfg.job_rate_limit)),
            start_check: OnceLock::new(),
            clock: OnceLock::new(),
            job_hook: OnceLock::new(),
        });
        let mgr = DownloadManager { inner };
        {
            let st = mgr.inner.lock();
            mgr.inner.save(&st);
        }
        if cfg.auto_resume {
            let n = mgr.resume_interrupted();
            tracing::info!(count = n, "멈춘 작업을 자동으로 이어받는다");
        }
        Ok(mgr)
    }

    /// 지금까지 바뀐 상태의 `jobs.json` 쓰기 시도가 끝날 때까지 막는다(실패해도 돌아온다).
    /// async 문맥에서는 워커를 막지 않도록 `spawn_blocking`으로 부른다. `quit`은 스스로 부른다.
    pub fn flush(&self) {
        self.inner.writer.flusher().flush();
    }

    /// 받은 기록(없이 연 매니저는 `None`).
    pub fn library(&self) -> Option<&Library> {
        self.inner.library.as_ref()
    }

    /// 받은 기록 `r`과 같은 파일을 만든 완료 작업.
    pub(crate) fn completed_of(&self, r: &LibraryRecord) -> Vec<JobId> {
        let st = self.inner.lock();
        let records = self.library().map(Library::records).unwrap_or_default();
        st.jobs
            .values()
            .filter(|j| record_of(&j.rec, &records).is_some_and(|o| o.id == r.id))
            .map(|j| j.rec.id)
            .collect()
    }

    /// 받은 기록을 지운 완료 작업들을 목록에서 뺀다. 채팅을 받고 있거나 받다 만 작업은 남긴다: 이어받을 파일이 있다
    /// (`clear_finished`와 같은 판정). 디스크의 파일은 아무것도 건드리지 않는다.
    pub(crate) fn drop_completed(&self, ids: &[JobId]) {
        self.drop_records(|j| j.rec.status == JobStatus::Completed && ids.contains(&j.rec.id));
    }

    /// 지금 목록(재동기화용 스냅샷, id 순).
    pub fn list(&self) -> Vec<JobDto> {
        self.inner.lock().snapshot()
    }

    /// 구독자를 바꾸고 스냅샷을 돌려준다. 스냅샷 뒤의 변화는 모두 새 sink로 간다.
    pub fn subscribe(&self, sink: Box<dyn EventSink>) -> Vec<JobDto> {
        let mut st = self.inner.lock();
        st.sink = Some(sink);
        st.snapshot()
    }

    /// 동시 작업 수를 바꾼다(1~3으로 자른다). 늘리면 바로 대기 작업을 시작하고, 줄여도 도는 작업은 멈추지 않는다.
    pub fn set_max_parallel(&self, n: u8) {
        let mut st = self.inner.lock();
        st.max_running = clamp_parallel(n);
        self.inner.pump(&mut st);
    }

    /// 속도 상한을 바꾼다(바이트/초, `None`·0 = 끔). 받는 중인 작업에도 곧바로 적용된다(다음 본문 조각부터,
    /// 기다리던 조각도 다시 계산한다). knob은 원자값이라 상태 잠금을 잡지 않는다. 최소값 규칙은 설정 쪽이 지킨다.
    pub fn set_rate_limits(&self, total: Option<u64>, job: Option<u64>) {
        self.inner.total_knob.set(rate_value(total));
        self.inner.job_knob.set(rate_value(job));
    }

    /// 지금 속도 상한 `(전체 합계, 작업마다)`(바이트/초, `None` = 끔).
    pub fn rate_limits(&self) -> (Option<u64>, Option<u64>) {
        (
            self.inner.total_knob.get().map(NonZeroU64::get),
            self.inner.job_knob.get().map(NonZeroU64::get),
        )
    }

    /// 예약 작업 시작 때의 판정을 넣는다(앱이 `App::open`에서 한 번). 두 번째부터는 무시한다.
    pub fn set_start_check(&self, check: StartCheck) {
        if self.inner.start_check.set(check).is_err() {
            tracing::warn!("예약 시작 판정을 이미 넣었다");
        }
    }

    /// 녹화 시작·받기 완료를 받을 함수를 넣는다(앱이 `App::open`에서 한 번). 상태 잠금 밖에서 부른다.
    pub fn set_job_hook(&self, hook: JobHook) {
        if self.inner.job_hook.set(hook).is_err() {
            tracing::warn!("작업 알림 함수를 이미 넣었다");
        }
    }

    /// 작업의 그림 주소를 주는 함수를 넣는다(앱이 `App::open`에서 한 번).
    pub fn set_job_thumb(&self, thumb: JobThumb) {
        self.inner.lock().thumb = Some(thumb);
    }

    /// 녹화한 방송의 그림을 남긴 뒤 부를 함수: 그 방송의 작업을 화면에 다시 보낸다. 매니저를 붙잡지 않는다(그림 서비스가
    /// 쥐고 있어도 앱이 닫힌다).
    pub(crate) fn live_thumb_saved(&self) -> impl Fn(u64) + Send + Sync + use<B> {
        let inner = Arc::downgrade(&self.inner);
        move |live_id| {
            let Some(inner) = inner.upgrade() else {
                return;
            };
            let mut st = inner.lock();
            let jobs: Vec<JobDto> = st
                .jobs
                .values()
                .filter(|j| !j.removing && j.is_live() && j.rec.facts.live_id == Some(live_id))
                .map(Job::dto)
                .collect();
            for job in jobs {
                st.emit_refresh(JobEvent::Status { job });
            }
        }
    }

    /// 벽시계를 바꿔 끼운다(시험용, 한 번). 지금은 창 닫기 확인의 예약 수(`scheduled_count`·`close_counts`)만 읽는다.
    pub fn set_clock(&self, clock: Clock) {
        if self.inner.clock.set(clock).is_err() {
            tracing::warn!("벽시계를 이미 넣었다");
        }
    }

    fn now(&self) -> u64 {
        self.inner.clock.get().map_or_else(now_secs, |c| c())
    }

    /// 예약 판정과 오래된 완료 정리([`FINISHED_KEEP_SECS`])를 하는 틱(f7 DC-F7.1·F7.7, 벽시계 1초). 앱 셸이 `RATE_WINDOW_TICK`마다 부른다.
    pub fn tick_schedules(&self) -> Vec<JobId> {
        self.tick_schedules_at(now_secs())
    }

    /// [`tick_schedules`]를 시각 `now`(unix 초)로 한다(시험이 벽시계를 주입한다).
    ///
    /// `queued` + `scheduled_at`인 작업을 [`schedule_verdict`]로 가른다: 시각 전이면 그대로, 유예 안이면 예약을 지우고
    /// 보통 대기로(그 틱에 `jobs.json`에 쓴다, 줄 순서 `queue_seq`는 등록 때 그대로라 슬롯이 없으면 그 순서로 기다린다),
    /// 유예를 넘으면 `paused` + 예약 유지("예약 시각 지남"). 풀린 작업 id를 돌려준다(같은 틱 여럿 = 낭독 한 번, DC-F7.12).
    /// 종료 중(`quit` 뒤)에는 아무것도 하지 않는다.
    pub fn tick_schedules_at(&self, now: u64) -> Vec<JobId> {
        let mut st = self.inner.lock();
        if !st.scheduler_enabled {
            return Vec::new();
        }
        self.inner.drop_aged(&mut st, now);
        let mut released = Vec::new();
        let mut changed = Vec::new();
        for job in st.jobs.values_mut() {
            if job.removing || job.rec.status != JobStatus::Queued {
                continue;
            }
            let Some(at) = job.rec.scheduled_at else {
                continue;
            };
            // 열 때 유예 안이던 예약은 그 관찰대로 푼다(DC-F7.7 "처음 관찰 때", 리뷰 D3). 표시는 첫 판정에서 지운다
            let verdict = if std::mem::take(&mut job.released_at_open) {
                ScheduleVerdict::Release
            } else {
                schedule_verdict(at, now)
            };
            match verdict {
                ScheduleVerdict::Wait => continue,
                ScheduleVerdict::Release => {
                    job.rec.scheduled_at = None;
                    job.admit_on_start = true;
                    released.push(job.rec.id);
                }
                ScheduleVerdict::Missed => {
                    job.rec.set_status(JobStatus::Paused, now);
                    job.rec.refresh_partial_soon();
                }
            }
            changed.push(job.dto());
        }
        if changed.is_empty() {
            return released;
        }
        self.inner.save(&st);
        for dto in changed {
            st.emit(JobEvent::Status { job: dto });
        }
        self.inner.pump(&mut st);
        released
    }

    /// 예약 행 [지금 받기](f7 DC-F7.4): `queued` + 예약이면 예약을 지우고(`queued` 유지) 곧바로 `pump`한다. 시작 때 판정은
    /// 예약이 풀릴 때와 같다(DC-F7.14). 예약이 없거나 다른 상태(이미 풀림·놓쳐서 paused 등)면 아무것도 하지 않는다
    /// (늦게 그려진 단추). 없는 작업은 `jobNotFound`.
    pub fn start_scheduled_now(&self, id: JobId) -> Result<(), AppError> {
        let mut st = self.inner.lock();
        let Some(job) = st.target(id)? else {
            return Ok(());
        };
        if job.rec.status != JobStatus::Queued || job.rec.scheduled_at.is_none() {
            return Ok(());
        }
        job.rec.scheduled_at = None;
        job.admit_on_start = true;
        let dto = job.dto();
        self.inner.save(&st);
        st.emit(JobEvent::Status { job: dto });
        self.inner.pump(&mut st);
        Ok(())
    }

    /// 받는 중(`running`·`pausing`)인 작업 수. 창 닫기 확인(D1)에 쓴다.
    pub fn running_count(&self) -> usize {
        self.inner.lock().jobs.values().filter(|j| j.busy()).count()
    }

    /// 아직 시각이 오지 않은 예약 수(`queued` + `scheduled_at > now`, f7 DC-F7.8). 창 닫기 확인의 예약 판에 쓴다.
    pub fn scheduled_count(&self) -> usize {
        self.scheduled_count_at(self.now())
    }

    /// 창 닫기 확인(D1)의 받는 중 수와 예약 수를 **한 잠금 안에서** 함께 센다(F7-M4 리뷰 N1). `running_count`와
    /// `scheduled_count`를 따로 부르면 두 잠금 사이에 예약이 시작될 때 어느 쪽에도 잡히지 않아 (0, 0)이 되고, 받는 중인
    /// 작업이 있는데 묻지 않고 창을 닫는다. 벽시계는 잠금 전에 읽는다(그 사이 시각이 지난 예약은 예약으로 세어 묻는 쪽이다).
    pub fn close_counts(&self) -> CloseCounts {
        let now = self.now();
        let st = self.inner.lock();
        CloseCounts {
            running: st.jobs.values().filter(|j| j.busy()).count(),
            scheduled: st.jobs.values().filter(|j| j.waits_schedule(now)).count(),
        }
    }

    /// '다 마치면' 실행 직전 재확인과 실행 중 표지 세우기를 **한 잠금 안에서** 한다(issue #348, app.md 구현 중 변경 967).
    ///
    /// 지금 목록을 돌려주고, 그 목록에 남은 일([`JobView::is_remaining`])이 없으면 표지를 세워 [`PowerHold`]도 준다.
    /// 표지가 선 동안은 새 작업 등록·[지금 받기]·예약 풀림·재개가 와도 `queued`(채팅은 대기)로 남고 시작하지 않는다:
    /// 재확인 뒤 OS 요청까지 사이에 받기가 시작되어 받는 중에 끄기·절전이 나가지 않게 한다. 남은 일이 있으면 표지를
    /// 세우지 않는다(부르는 쪽이 자동 중지로 닫는다). [`PowerHold`]를 떨어뜨리면 표지를 놓고 보류한 작업을 시작한다.
    pub fn hold_for_power(&self) -> (Vec<JobDto>, Option<PowerHold<B>>) {
        let mut st = self.inner.lock();
        let jobs = st.snapshot();
        if jobs.iter().map(JobView::from).any(|j| j.is_remaining()) {
            return (jobs, None);
        }
        st.power_hold = true;
        tracing::info!("전원 동작 실행 중: 새 작업 시작을 보류한다");
        let hold = PowerHold {
            mgr: Some(self.clone()),
        };
        (jobs, Some(hold))
    }

    /// 전원 동작 실행 중 표지가 서 있는가(시험·진단).
    pub fn power_held(&self) -> bool {
        self.inner.lock().power_hold
    }

    /// 표지를 놓고 보류한 작업·채팅을 시작한다([`PowerHold`]가 떨어질 때).
    fn release_power_hold(&self) {
        let mut st = self.inner.lock();
        if !std::mem::replace(&mut st.power_hold, false) {
            return;
        }
        tracing::info!("앱이 남아 전원 동작 보류를 풀고 기다리던 작업을 시작한다");
        self.inner.pump(&mut st);
        self.inner.chat_pump(&mut st);
    }

    /// [`scheduled_count`]를 시각 `now`(unix 초)로 센다(시험이 벽시계를 주입한다). 지우는 중인 작업·놓친 예약(`paused`)·
    /// 시각이 지나 다음 틱을 기다리는 예약은 세지 않는다(닫아도 다음 실행의 reconcile이 같은 판정을 한다, DC-F7.6).
    pub fn scheduled_count_at(&self, now: u64) -> usize {
        self.inner
            .lock()
            .jobs
            .values()
            .filter(|j| j.waits_schedule(now))
            .count()
    }

    /// 작업을 추가한다(§6.2). 최종 경로를 계산해 저장하고, 같은 경로의 활성 작업이 있으면 `duplicateOutput`.
    ///
    /// 소유 검사(`OwnershipGate`)와 설정의 최근 VOD·마지막 화질 갱신은 부르는 쪽(command)이 한다.
    pub fn enqueue(&self, req: EnqueueRequest, defaults: &JobDefaults) -> Result<JobDto, AppError> {
        self.enqueue_with(req, defaults, ContentFacts::default())
    }

    /// `enqueue`와 같고, 카드를 띄운 조회에서 알게 된 정보(`facts`)를 작업에 적는다. 생방송이면 그 방송만 녹화한다.
    pub fn enqueue_with(
        &self,
        req: EnqueueRequest,
        defaults: &JobDefaults,
        facts: ContentFacts,
    ) -> Result<JobDto, AppError> {
        let range = crate::jobs::validated_range(
            &req.content,
            &req.quality_id,
            req.expected_kind,
            req.range,
        )?;
        // 채팅은 영상(VOD 번호) 전체 받기에만 붙는다. 카드가 클립·생방송·구간에서 행을 숨기므로 정상 경로에서는
        // 오지 않고, 숨김이 깨졌을 때 조용히 무시하지 않으려는 가드다(chat.md §4.4)
        if req.save_chat && (!matches!(req.content, ContentRef::Video { .. }) || range.is_some()) {
            return Err(AppError::invalid_input(
                "채팅은 영상 전체를 받을 때만 함께 받을 수 있습니다",
            ));
        }
        // 오디오만 받기는 일반 VOD(progressive)만 된다. 화면은 일반 VOD 카드에서만 이 행을 보이므로 정상 경로에서는 오지
        // 않고, 어긋난 요청을 조용히 받지 않으려는 방어선이다(코어 `AudioOutputMismatch`보다 앞, audio-only.md A9).
        // 구간은 위 `validated_range`가 이미 거부한다(오디오만 받기에는 구간이 없다). 채팅은 자막 이름이 `x.m4a.ass`가 되므로 막는다
        if req.quality_id == AUDIO_QUALITY_ID
            && (req.save_chat
                || req.expected_kind != PlaybackKind::Progressive
                || !matches!(req.content, ContentRef::Video { .. }))
        {
            return Err(AppError::invalid_input(
                "오디오만 받기는 채팅을 함께 받을 수 없고 일반 영상에서만 쓸 수 있습니다",
            ));
        }
        // 예약은 VOD·클립만 된다(f7). 화면은 생방송 카드에서 예약을 숨기므로 정상 경로에서는 오지 않고, 어긋난 요청이
        // `jobs.json`에 화면이 다루지 않는 상태로 남지 않게 하는 방어선이다(Codex 리뷰 medium 7, app.md 구현 중 변경 951)
        if req.scheduled_at.is_some() && matches!(req.content, ContentRef::Live { .. }) {
            return Err(AppError::invalid_input("생방송은 예약할 수 없습니다"));
        }
        let folder = resolve_folder(req.folder.as_deref(), &defaults.download_folder)?;
        // 이름은 `check_output`이 접미사까지 붙여 돌려준 최종 이름이다. 여기서는 다시 붙이지 않는다(range.md §4.2).
        // 확장자는 화질 키로 정한다(`check_output`과 같은 규칙, 웹뷰가 따로 보낸 플래그는 없다)
        let output = output_path_ext(
            &folder,
            &req.file_name,
            MediaExt::for_quality(&req.quality_id),
            volume::platform_for_dir(&folder),
        );

        let mut st = self.inner.lock();
        if let Some(other) = st.active_with_output(&output, None) {
            return Err(AppError::duplicate_output(other));
        }
        let id = JobId(st.next_id);
        st.next_id += 1;
        let kind = match &req.content {
            ContentRef::Video { .. } => ContentKindDto::Video,
            ContentRef::Clip { .. } => ContentKindDto::Clip,
            ContentRef::Live { .. } => ContentKindDto::Live,
        };
        let rec = JobRecord {
            id,
            url: req.url,
            content: req.content,
            title: req.title,
            channel_name: req.channel_name,
            channel_id: req.channel_id,
            kind,
            quality_id: req.quality_id,
            quality_label: req.quality_label,
            expected_kind: req.expected_kind,
            range,
            recording_id: matches!(kind, ContentKindDto::Live).then(crate::jobs::new_recording_id),
            facts,
            recording_started_at: None,
            output,
            on_existing: req.on_existing,
            concurrency: crate::jobs::concurrency(defaults.segment_concurrency).get(),
            embed_metadata: defaults.embed_metadata,
            status: JobStatus::Queued,
            created_at: now_secs(),
            finished_at: None,
            stopped_at: None,
            final_bytes: None,
            live_end: None,
            last_error: None,
            // 영상 "처음부터"는 채팅에도 이어진다. 받다 만 채팅 파일을 다른 기록이 함께 쥐었거나 지우지 못하면
            // 시작 때 남아 있으므로, 이 표시가 없으면 새 받기가 옛 커서를 이어받는다(app.md 구현 중 변경 86-3)
            chat: req.save_chat.then(|| ChatState {
                restart: req.restart,
                ..ChatState::waiting(defaults.chat_subtitle, req.on_existing)
            }),
            discard_on_start: req.restart,
            output_replaced: false,
            // 예약(f7 DC-F7.1): 시각이 될 때까지 `pump`가 시작하지 않고 1초 틱이 푼다
            scheduled_at: req.scheduled_at,
            partial_bytes: None,
            partial_total_bytes: None,
            missing: false,
        };
        let seq = st.seq();
        let mut job = Job::new(rec, seq);
        // 새 녹화는 주인 기록(`recordingId`)이 저장된 뒤에만 시작한다(`run_download`). VOD는 다시 받을 수 있어 기다리지 않는다
        job.saved = !job.is_live();
        let dto = job.dto();
        st.jobs.insert(id, job);
        self.inner.save(&st);
        st.emit(JobEvent::Added { job: dto });
        self.inner.pump(&mut st);
        Ok(st.shown(st.jobs[&id].dto()))
    }

    /// 최종 경로와 충돌을 미리 본다(§6.4). 폴더 규칙은 `enqueue`와 같다.
    /// 구간(`range`)이 있으면 이름 끝에 접미사를 붙이고 `.part`의 구간도 비교한다(range.md §4.2).
    #[allow(clippy::too_many_arguments)] // command 인자를 그대로 펼쳐 받는다(`commands::check_output`)
    pub fn check_output(
        &self,
        folder: Option<&str>,
        default_folder: &Path,
        file_name: &str,
        content: &ContentRef,
        quality_id: &str,
        kind: PlaybackKind,
        range: Option<TimeRangeDto>,
        duration_secs: Option<f64>,
        chat: Option<SubtitleFormat>,
    ) -> Result<OutputCheck, AppError> {
        let folder = resolve_folder(folder, default_folder)?;
        // `enqueue`가 거부할 구간에는 이름·충돌 판정도 내지 않는다(같은 규칙 한 곳)
        let validated = crate::jobs::validated_range(content, quality_id, kind, range)?;
        // 파일 시스템을 보는 동안 잠금을 쥐지 않도록 활성 경로를 먼저 떠 둔다.
        let active: Vec<(String, JobId)> = {
            let st = self.inner.lock();
            st.jobs
                .values()
                // 끝난 녹화는 중복으로 보이지 않는다. 카드가 `partial.recording`을 보고 번호 이름으로 피한다(core.md 61)
                .filter(|j| j.uses_output())
                .map(|j| (output_key(&j.rec.output), j.rec.id))
                .collect()
        };
        let find = |p: &Path| {
            let k = output_key(p);
            active.iter().find(|(a, _)| *a == k).map(|(_, id)| *id)
        };
        Ok(check_output(
            &OutputQuery {
                folder: &folder,
                file_name,
                content,
                quality_id,
                kind,
                platform: volume::platform_for_dir(&folder),
                range: validated,
                duration_secs,
                chat,
            },
            &find,
        ))
    }

    /// 이 자리에 받고 있거나 받을 작업이 있는가
    pub fn writes_to(&self, output: &Path) -> bool {
        let key = output_key(output);
        let st = self.inner.lock();
        st.jobs
            .values()
            .any(|j| j.uses_output() && output_key(&j.rec.output) == key)
    }

    /// 일시정지. `running` → `pausing` → (태스크가 끝나면) `paused`, `queued` → `paused`. `.part`는 남는다.
    /// 이미 멈춘 작업에는 아무것도 하지 않는다.
    /// 생방송은 일시정지가 없다(이어 붙일 수 없다): 상태와 무관하게 `invalidInput`(마무리는 `stop_job`).
    pub fn pause(&self, id: JobId) -> Result<(), AppError> {
        let mut st = self.inner.lock();
        let Some(job) = st.target(id)? else {
            return Ok(());
        };
        if job.is_live() {
            return Err(AppError::invalid_input(
                "생방송 녹화는 일시정지할 수 없습니다",
            ));
        }
        match job.rec.status {
            JobStatus::Running => {
                job.stop = Some(StopReason::Pause);
                job.rec.status = JobStatus::Pausing;
                job.signal_stop();
            }
            JobStatus::Queued => {
                job.rec.set_status(JobStatus::Paused, now_secs());
                // 사용자가 멈춘 예약은 놓친 예약("예약 시각 지남" = paused + 예약 시각)과 구별되게 예약을 지운다(app.md 190 ③)
                job.rec.scheduled_at = None;
                job.admit_on_start = false;
                job.rec.refresh_partial_soon();
            }
            _ => return Ok(()),
        }
        let dto = job.dto();
        self.inner.save(&st);
        st.emit(JobEvent::Status { job: dto });
        Ok(())
    }

    /// 생방송 녹화를 멈추고 받은 만큼 최종 파일로 마무리한다. `running` → `pausing` → `completed`.
    /// 줄 서 있던(`queued`) 작업은 받은 것이 없어 마칠 것이 없으므로 아무것도 하지 않는다(생방송은 `paused`가 되지 않는다).
    /// 이미 멈추는 중이거나 끝난 작업에도 아무것도 하지 않는다.
    /// 생방송이 아닌 작업은 `invalidInput`(그쪽은 `pause`·`remove`다).
    pub fn stop_job(&self, id: JobId) -> Result<(), AppError> {
        let mut st = self.inner.lock();
        let Some(job) = st.target(id)? else {
            return Ok(());
        };
        if !job.is_live() {
            return Err(AppError::invalid_input(
                "생방송 녹화가 아닌 작업은 중지할 수 없습니다",
            ));
        }
        match job.rec.status {
            JobStatus::Running => {
                job.stop = Some(StopReason::Finish);
                job.rec.status = JobStatus::Pausing;
                job.signal_stop();
            }
            _ => return Ok(()),
        }
        let dto = job.dto();
        self.inner.save(&st);
        st.emit(JobEvent::Status { job: dto });
        Ok(())
    }

    /// 다시 줄 세운다. `paused`·`failed`·`interrupted`·`skipped` → `queued`.
    ///
    /// - `restart`면 시작 직후 `download()` 전에 `.part`를 지운다(`discard_on_start`).
    /// - `skipped`는 `on_existing = overwrite`로 바꾼다("덮어쓰고 받기").
    /// - 같은 최종 경로의 다른 활성 작업이 있으면 `duplicateOutput`(끝난 작업의 경로는 새 작업이 가져갈 수 있다).
    /// - `queued`·`running`·`pausing`에는 아무것도 하지 않는다. `completed`는 `invalidInput`이고, 최종 파일이 없는 완료만
    ///   `restart`로 처음부터 다시 줄 세운다(UI 개편 DC-55 (4), 생방송 제외).
    pub fn resume(&self, id: JobId, restart: bool) -> Result<(), AppError> {
        self.resume_checked(id, restart, |_| Ok(None))
    }

    /// 다시 줄 세울 상태(paused·failed·interrupted·skipped)인 작업의 컨텐츠. 없으면 `jobNotFound`, 지우는 중이거나
    /// 다른 상태면 `None`. `resume_job`이 잠금 밖에서 본인 영상 판정(네트워크)을 하기 위해 먼저 본다(A5 리뷰).
    pub fn requeue_content(
        &self,
        id: JobId,
        restart: bool,
    ) -> Result<Option<ContentRef>, AppError> {
        let mut st = self.inner.lock();
        Ok(st
            .target(id)?
            .and_then(|j| j.requeueable(restart).then(|| j.rec.content.clone())))
    }

    /// `resume`과 같고, 다시 줄 세울 상태(paused·failed·interrupted·skipped)일 때만 잠금 안에서 `check`(작업의
    /// 컨텐츠)를 부른다. 거부하면 상태와 `.part`는 그대로다. 허용하며 `Some(채널)`을 주면 기록의 `channel_id`를 그 값(`Some(None)`은 채널 모름)으로
    /// 고쳐 쓴다(검증한 채널, A5 리뷰). queued·running 등은 `check`를 부르지 않는다.
    pub fn resume_checked(
        &self,
        id: JobId,
        restart: bool,
        check: impl FnOnce(&ContentRef) -> Result<Option<Option<String>>, AppError>,
    ) -> Result<(), AppError> {
        let mut st = self.inner.lock();
        self.resume_checked_in(&mut st, id, restart, check)
    }

    /// 자동 이어받기 전용 `resume_checked`(맡은 채널, app.md 구현 중 변경 87). 호출자가 잠금 밖에서 소유를 확인하는 동안
    /// 사용자가 그 작업을 이어받고 일시정지했을 수 있다. 한 잠금 안에서 작업이 **아직 자동 이어받기 후보**(`interrupted`,
    /// 지우는 중 아님, 마무리할 조각이 있는 생방송, 같은 출력의 활성 작업 없음)인지 다시 보고, 그럴 때만 `check` 뒤 줄 세운다.
    /// 줄 세웠으면 `true`, 후보가 아니어서 건너뛰었으면 `false`(오류가 아니다). `check`가 거부하면 그 오류다.
    pub fn resume_interrupted_checked(
        &self,
        id: JobId,
        check: impl FnOnce(&ContentRef) -> Result<Option<Option<String>>, AppError>,
    ) -> Result<bool, AppError> {
        let mut st = self.inner.lock();
        let still = st.jobs.get(&id).is_some_and(Self::auto_resume_video);
        if !still || st.blocks_requeue(id).is_some() {
            return Ok(false);
        }
        self.resume_checked_in(&mut st, id, false, check)?;
        Ok(true)
    }

    fn resume_checked_in(
        &self,
        st: &mut State,
        id: JobId,
        restart: bool,
        check: impl FnOnce(&ContentRef) -> Result<Option<Option<String>>, AppError>,
    ) -> Result<(), AppError> {
        let Some(job) = st.target(id)? else {
            return Ok(());
        };
        let verified = match job.rec.status {
            _ if job.requeueable(restart) => {
                // 받다 만 녹화(영상 조각이 있는 이 작업의 `.part`)는 다시 받을 수 없다: "처음부터"로 확인 없이 지우지 않는다.
                // 화면은 이 버튼을 보이지 않는다(D8). 화면 밖 호출·늦게 그려진 버튼을 여기서 막는다(core.md 61)
                if restart && job.is_live() && job.rec.partial_bytes.is_some() {
                    return Err(AppError::invalid_input(
                        "받다 만 녹화는 처음부터 다시 받을 수 없습니다",
                    ));
                }
                check(&job.rec.content)?
            }
            JobStatus::Queued | JobStatus::Running | JobStatus::Pausing => return Ok(()),
            // 완료(파일이 있거나 "처음부터"가 아님, 생방송). 다른 상태는 위 갈래가 받는다
            _ => {
                return Err(AppError::invalid_input(
                    "완료된 작업은 다시 받을 수 없습니다",
                ));
            }
        };
        if let Some(other) = st.blocks_requeue(id) {
            return Err(AppError::duplicate_output(other));
        }
        let seq = st.seq();
        let job = st.visible(id)?;
        // `Some(x)`면 검증한 채널로 고쳐 쓴다(채널을 모르는 컨텐츠는 `Some(None)`: 기록도 None). `None`이면 건드리지 않는다
        if let Some(ch) = verified {
            job.rec.channel_id = ch;
        }
        self.inner.requeue(job, seq, restart);
        let dto = job.dto();
        self.inner.save(st);
        st.emit(JobEvent::Status { job: dto });
        self.inner.pump(st);
        Ok(())
    }

    /// 판정으로 알게 된 작업의 실제 채널 ID를 기록한다(상태·`.part`는 그대로). 거부된 이어받기 뒤 기록이 틀렸으면
    /// 고쳐 써서 화면이 막힌 작업(`otherChannel`)으로 보이고 B1이 세지 않게 한다(A5 리뷰). 컨텐츠가 다르면 하지 않는다.
    pub fn note_channel(&self, id: JobId, content: &ContentRef, channel: String) {
        let mut st = self.inner.lock();
        let Ok(Some(job)) = st.target(id) else {
            return;
        };
        if job.rec.content != *content || job.rec.channel_id.as_deref() == Some(channel.as_str()) {
            return;
        }
        job.rec.channel_id = Some(channel);
        let dto = job.dto();
        self.inner.save(&st);
        st.emit(JobEvent::Status { job: dto });
    }

    /// 채팅만 받을 수 있는 작업의 컨텐츠(chat.md §4.5-1): 완료된 영상(Video) 전체 받기. 지우는 중이면 `None`.
    /// 그 밖(완료가 아님·클립·생방송·구간)은 `invalidInput`. `fetch_chat`이 잠금 밖에서 소유 판정을 하기 위해 먼저 본다.
    pub fn chat_content(&self, id: JobId) -> Result<Option<ContentRef>, AppError> {
        let mut st = self.inner.lock();
        let Some(job) = st.target(id)? else {
            return Ok(None);
        };
        chat_target(&job.rec)?;
        Ok(Some(job.rec.content.clone()))
    }

    /// 완료 작업의 채팅을 받거나 이어받는다(`fetch_chat`, chat.md §4.5-2). `check`(작업의 컨텐츠)는 잠금 안에서 부르고,
    /// 거부하면 상태·`.part`는 그대로다. `Some(채널)`이면 기록의 `channel_id`를 그 값으로 고쳐 쓴다(`resume_checked`와 같다).
    ///
    /// - 완료가 아니거나 영상(Video) 전체 받기가 아니거나 영상 파일이 없으면 `invalidInput`.
    /// - 채팅이 이미 대기·받는 중이면 아무것도 하지 않는다(멱등).
    /// - `restart`는 받다 만 채팅 `.part`를 버린다는 뜻일 뿐 덮어쓰기 동의가 아니다. 최종 파일 처리는 `on_existing`만 정한다.
    /// - 자막 형식: 받다 만 채팅을 이어받으면(`restart` 아님, `.part` 있음) 처음 고른 형식, 그 밖(처음 받기·다시 받기·처음부터)은
    ///   지금 설정 `setting`이다(형식을 바꾸려면 "채팅 다시 받기", chat.md §1.2).
    pub fn start_chat(
        &self,
        id: JobId,
        restart: bool,
        on_existing: OnExisting,
        setting: SubtitleFormat,
        check: impl FnOnce(&ContentRef) -> Result<Option<Option<String>>, AppError>,
    ) -> Result<(), AppError> {
        let mut st = self.inner.lock();
        self.start_chat_in(&mut st, id, restart, on_existing, setting, check)
    }

    /// 자동 이어받기 전용 `start_chat`(맡은 채널, app.md 구현 중 변경 87). 호출자는 후보 목록의 의도(`restart`·`on_existing`,
    /// `interrupted_chats_where`)를 찍어 두고 잠금 밖에서 소유를 확인한다. 그 사이 사용자가 채팅을 이어받고 일시정지했거나
    /// 의도를 바꿨을 수 있으므로, 한 잠금 안에서 채팅이 **아직 같은 의도의 `interrupted` 후보**인지(`auto_resume_chats`와 같은
    /// 거르기, 같은 출력을 다른 작업이 쓰지 않음) 다시 보고, 그럴 때만 `check` 뒤 줄 세운다. 줄 세웠으면 `true`, 건너뛰었으면
    /// `false`(오류가 아니다). 찍어 둔 `restart`로 그 사이 모은 채팅을 자르지 않는다.
    pub fn start_interrupted_chat(
        &self,
        id: JobId,
        restart: bool,
        on_existing: OnExisting,
        setting: SubtitleFormat,
        check: impl FnOnce(&ContentRef) -> Result<Option<Option<String>>, AppError>,
    ) -> Result<bool, AppError> {
        let mut st = self.inner.lock();
        let still = st
            .jobs
            .get(&id)
            .and_then(Self::auto_resume_chat)
            .is_some_and(|intent| intent == (on_existing, restart));
        if !still || st.chat_output_taken(id) {
            return Ok(false);
        }
        self.start_chat_in(&mut st, id, restart, on_existing, setting, check)?;
        Ok(true)
    }

    fn start_chat_in(
        &self,
        st: &mut State,
        id: JobId,
        restart: bool,
        on_existing: OnExisting,
        setting: SubtitleFormat,
        check: impl FnOnce(&ContentRef) -> Result<Option<Option<String>>, AppError>,
    ) -> Result<(), AppError> {
        let Some(job) = st.target(id)? else {
            return Ok(());
        };
        let video_no = chat_target(&job.rec)?;
        if crate::probe::is_file(&job.rec.output) != Some(true) {
            return Err(AppError::invalid_input(
                "영상 파일이 없어 채팅을 받을 수 없습니다",
            ));
        }
        // 같은 출력을 다른 작업이 쓰고 있다(영상을 받는 중·채팅 대기·받는 중). 이 채팅이 그 파일 옆에 놓이면 짝이 어긋난다
        let output = job.rec.output.clone();
        if let Some(other) = st.active_with_output(&output, Some(id)) {
            return Err(AppError::duplicate_output(other));
        }
        let Some(job) = st.target(id)? else {
            return Ok(());
        };
        let verified = check(&job.rec.content)?;
        if let Some(ch) = verified {
            job.rec.channel_id = ch;
        }
        let prev = job.rec.chat.take();
        if let Some(c) = prev
            .as_ref()
            .filter(|c| matches!(c.phase, ChatPhase::Waiting | ChatPhase::Running))
        {
            job.rec.chat = Some(c.clone());
            return Ok(());
        }
        let partial = chat_partial_bytes(&job.rec.output, video_no);
        let resume = !restart && partial.is_some();
        let next = match prev {
            Some(c) if resume => ChatState {
                phase: ChatPhase::Waiting,
                on_existing,
                error: None,
                partial_bytes: partial,
                ..c
            },
            prev => ChatState {
                restart,
                // 지금 남은 파일은 시작 때 코어가 비운다. 그때까지는 받은 부분이 있는 것으로 둔다(정리에서 빠진다)
                partial_bytes: partial,
                duration_ms: prev.and_then(|c| c.duration_ms),
                ..ChatState::waiting(setting, on_existing)
            },
        };
        let chat = next.to_dto();
        job.rec.chat = Some(next);
        st.chat.push(id);
        self.inner.save(st);
        st.emit(JobEvent::Chat { id, chat });
        self.inner.chat_pump(st);
        Ok(())
    }

    /// 채팅을 멈춘다(`pause_chat`). 받는 중이면 태스크를 멈춰 `paused`(`.part`·sidecar는 남는다), 대기 중이면 줄에서 빼
    /// `paused`. 그 밖의 상태에는 아무것도 하지 않는다. 채팅이 없는 작업은 `invalidInput`.
    pub fn pause_chat(&self, id: JobId) -> Result<(), AppError> {
        let mut st = self.inner.lock();
        let running = st.chat.running_id() == Some(id);
        let Some(job) = st.target(id)? else {
            return Ok(());
        };
        let output = job.rec.output.clone();
        let video_no = video_no_of(&job.rec.content);
        let Some(c) = job.rec.chat.as_mut() else {
            return Err(AppError::invalid_input("채팅을 받는 작업이 아닙니다"));
        };
        match c.phase {
            ChatPhase::Running if running => {
                if let Some(r) = st.chat.running_mut() {
                    r.stop = Some(ChatStop::Pause);
                    r.cancel.cancel();
                }
            }
            ChatPhase::Waiting => {
                c.phase = ChatPhase::Paused;
                c.partial_bytes = video_no.and_then(|no| chat_partial_bytes(&output, no));
                let chat = c.to_dto();
                st.chat.remove(id);
                // 멈춘 옛 실행이 아직 돌면(재개 의도만 있었다) 그 끝도 일시정지로 둔다
                if let Some(r) = st.chat.running_mut().filter(|r| r.id == id) {
                    r.stop = Some(ChatStop::Pause);
                }
                self.inner.save(&st);
                st.emit(JobEvent::Chat { id, chat });
            }
            _ => {}
        }
        Ok(())
    }

    /// 완료 작업의 채팅 파일 이름 충돌(`check_chat_output`, chat.md §4.4): 이미 있는 자막(형식이 `none`이 아니면) → 기록 이름.
    /// 채팅만 받을 때는 번호 붙이기를 고를 수 없으므로(짝이 맞지 않는다) 이름만 알려 준다.
    pub fn check_chat_output(
        &self,
        id: JobId,
        subtitle: SubtitleFormat,
    ) -> Result<ChatOutputCheck, AppError> {
        let output = {
            let mut st = self.inner.lock();
            let job = st.visible(id)?;
            chat_target(&job.rec)?;
            job.rec.output.clone()
        };
        let conflict_names = crate::output::chat_paths(&output, subtitle)
            .into_iter()
            .filter(|p| p.exists())
            .filter_map(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .collect();
        Ok(ChatOutputCheck { conflict_names })
    }

    /// 채팅 태스크가 돌고 있는가(잠자기 방지 집계용, chat.md §4.2. 창 닫기 확인에는 세지 않는다).
    pub fn chat_running(&self) -> bool {
        self.inner.lock().chat.running_id().is_some()
    }

    /// `interrupted`를 모두 다시 줄 세운다(id 순). 같은 경로의 활성 작업이 있으면 그 작업은 건너뛴다.
    /// 영상이 완료된 작업의 `interrupted` 채팅도 채팅 줄에 세운다(chat.md §4.2).
    /// 재시작 후 자동 이어받기(설정)에 쓴다. 줄 세운 수를 돌려준다.
    pub fn resume_interrupted(&self) -> usize {
        self.resume_interrupted_where(|_, _| true)
    }

    /// 자동 이어받기 후보(`resume_interrupted_where`와 같은 거르기)를 줄 세우지 않고 돌려준다. 호출자가 작업마다
    /// 컨텐츠를 다시 판정한 뒤 `resume_job` 경로로 줄 세운다(맡은 채널, app.md 구현 중 변경 79 (아))
    pub fn interrupted_where(
        &self,
        keep: impl Fn(&ContentRef, Option<&str>) -> bool,
    ) -> Vec<JobId> {
        let st = self.inner.lock();
        Self::auto_resume_ids(&st, keep)
    }

    fn auto_resume_ids(st: &State, keep: impl Fn(&ContentRef, Option<&str>) -> bool) -> Vec<JobId> {
        st.jobs
            .values()
            .filter(|j| {
                Self::auto_resume_video(j) && keep(&j.rec.content, j.rec.channel_id.as_deref())
            })
            .map(|j| j.rec.id)
            .collect()
    }

    /// 영상 자동 이어받기 후보인가(`keep` 거르기 전). 후보를 고를 때와 줄 세우기 직전(`resume_interrupted_checked`)이 같이 쓴다
    fn auto_resume_video(j: &Job) -> bool {
        !j.removing
            && j.rec.status == JobStatus::Interrupted
            // `.part`가 없는 생방송은 자동으로 다시 시작하지 않는다: 지금 방송 중인 다른 방송을 옛 제목·시각의
            // 파일로 녹화하게 된다. 받은 영상 조각이 있으면 그것을 마무리하는 것이라 줄 세운다.
            // init만 든 `.part`는 코어가 지우고 지금 방송을 새로 녹화하므로(download/mod.rs) 줄 세우지 않는다(core.md 61 M3)
            && (!j.is_live() || live_media_ready_soon(&j.rec))
    }

    /// 자동 이어받기 채팅 후보(`resume_interrupted_where`의 채팅 거르기)를 줄 세우지 않고 돌려준다. 값은 (작업, 그 채팅의
    /// 덮어쓰기 선택, "처음부터" 의도)다. 호출자가 작업마다 컨텐츠를 다시 판정한 뒤 `fetch_chat` 경로로 받는다
    /// (맡은 채널, app.md 구현 중 변경 86-4)
    pub fn interrupted_chats_where(
        &self,
        keep: impl Fn(&ContentRef, Option<&str>) -> bool,
    ) -> Vec<(JobId, OnExisting, bool)> {
        let st = self.inner.lock();
        Self::auto_resume_chats(&st, keep)
    }

    fn auto_resume_chats(
        st: &State,
        keep: impl Fn(&ContentRef, Option<&str>) -> bool,
    ) -> Vec<(JobId, OnExisting, bool)> {
        st.jobs
            .values()
            .filter(|j| keep(&j.rec.content, j.rec.channel_id.as_deref()))
            .filter_map(|j| {
                let (on_existing, restart) = Self::auto_resume_chat(j)?;
                Some((j.rec.id, on_existing, restart))
            })
            .collect()
    }

    /// 채팅 자동 이어받기 후보면 그 의도(덮어쓰기 선택, "처음부터")(`keep` 거르기 전). 후보를 고를 때와 줄 세우기 직전
    /// (`start_interrupted_chat`)이 같이 쓴다
    fn auto_resume_chat(j: &Job) -> Option<(OnExisting, bool)> {
        let c = j.rec.chat.as_ref()?;
        (!j.removing
            && j.rec.status == JobStatus::Completed
            // 완료된 영상 파일이 지워졌으면 `start_chat`처럼 받지 않는다(빈 폴더에 채팅만 놓지 않는다,
            // Codex PR #141 3차 ③). `interrupted`로 남아 파일이 돌아오면 다음 이어받기가 줄 세운다
            && c.phase == ChatPhase::Interrupted
            && crate::probe::is_file(&j.rec.output) == Some(true))
        .then_some((c.on_existing, c.restart))
    }

    /// `resume_interrupted`와 같고, 작업의 컨텐츠와 소유 채널 ID가 `keep`을 통과한 것만 줄 세운다
    /// (A5, 맡은 채널은 생방송을 뺀다 L-D1).
    pub fn resume_interrupted_where(
        &self,
        keep: impl Fn(&ContentRef, Option<&str>) -> bool,
    ) -> usize {
        let mut st = self.inner.lock();
        let ids = Self::auto_resume_ids(&st, &keep);
        let mut n = 0;
        for id in ids {
            if st.blocks_requeue(id).is_some() {
                continue;
            }
            let seq = st.seq();
            let Some(job) = st.jobs.get_mut(&id) else {
                continue;
            };
            self.inner.requeue(job, seq, false);
            let dto = job.dto();
            st.emit(JobEvent::Status { job: dto });
            n += 1;
        }
        // 채팅: 영상이 완료된 작업의 `interrupted` 채팅을 같은 거르기로 줄 세운다(chat.md §4.2)
        let chats: Vec<JobId> = Self::auto_resume_chats(&st, &keep)
            .into_iter()
            .map(|(id, _, _)| id)
            .collect();
        for id in chats {
            if st.chat_output_taken(id) {
                continue;
            }
            let Some(c) = st.jobs.get_mut(&id).and_then(|j| j.rec.chat.as_mut()) else {
                continue;
            };
            c.phase = ChatPhase::Waiting;
            let chat = c.to_dto();
            st.chat.push(id);
            st.emit(JobEvent::Chat { id, chat });
            n += 1;
        }
        if n > 0 {
            self.inner.save(&st);
            self.inner.pump(&mut st);
            self.inner.chat_pump(&mut st);
        }
        n
    }

    /// 업데이트 설치가 `quit` 뒤에 실패했을 때(A4, D7): quit이 시간 안에 멈춘 작업(`quit_stopped` 중 지금 `interrupted`이고
    /// 지우는 중이 아닌 것)을 다시 줄 세우고 스케줄러를 켠다. 사용자가 일시정지한 작업(`paused`)은 그대로다.
    /// 줄 세운 수를 돌려준다. `quit`이 끝나기 전에는 부르지 않는다.
    pub fn cancel_quit(&self) -> usize {
        let mut st = self.inner.lock();
        st.scheduler_enabled = true;
        let ids = std::mem::take(&mut st.quit_stopped);
        let mut n = 0;
        for id in ids {
            let Some(job) = st.jobs.get(&id) else {
                continue;
            };
            if job.removing || job.rec.status != JobStatus::Interrupted {
                continue;
            }
            if st.blocks_requeue(id).is_some() {
                continue;
            }
            let seq = st.seq();
            let Some(job) = st.jobs.get_mut(&id) else {
                continue;
            };
            self.inner.requeue(job, seq, false);
            let dto = job.dto();
            st.emit(JobEvent::Status { job: dto });
            n += 1;
        }
        // quit이 멈춘 채팅도 되살린다(멈춘 뒤 끝났으면 `interrupted`다)
        if let Some(cid) = st.quit_stopped_chat.take()
            && !st.chat_output_taken(cid)
            && let Some(job) = st.jobs.get_mut(&cid).filter(|j| !j.removing)
            && let Some(c) = job.rec.chat.as_mut()
            && c.phase == ChatPhase::Interrupted
        {
            c.phase = ChatPhase::Waiting;
            let chat = c.to_dto();
            st.chat.push(cid);
            st.emit(JobEvent::Chat { id: cid, chat });
            n += 1;
        }
        if n > 0 {
            self.inner.save(&st);
        }
        self.inner.pump(&mut st);
        self.inner.chat_pump(&mut st);
        n
    }

    /// 목록에서 지운다(UX의 "취소"도 이것이다).
    ///
    /// - `completed`·`skipped`: 레코드만 지운다(파일은 둔다). 단 받는 동안 같은 이름의 파일이 생겨 건너뛴
    ///   `skipped`(받은 `.part`가 남음, `partial_bytes`가 있음)는 `failed`처럼 `.part`도 지운다.
    /// - `running`·`pausing`: 취소 → 태스크 종료 대기(잠금 밖) → `discard_partial` → 지운다.
    ///   종료 중(`quit` 뒤)에는 아무것도 하지 않는다(`quit`이 핸들을 가져가 기다릴 수 없고, 곧 `interrupted`로 저장된다).
    /// - `queued`·`paused`·`interrupted`·`failed`: `discard_partial` → 지운다(다시 줄 선 작업도 `.part`가 있을 수 있다).
    ///   quit 기한을 넘긴 옛 태스크가 아직 돌면(`detached`) 받는 중처럼 그 끝을 기다린 뒤 지운다.
    ///   단 `failed`의 경로를 다른 활성 작업이 가져갔으면 `.part`는 그 작업의 것이므로 레코드만 지운다.
    /// - `.part`의 sidecar가 이 작업의 것이 아니면(`Discarded::NotOwned`) 지우지 않고 레코드만 지운다(core.md 61).
    ///
    /// `.part`를 지우지 못하면(다른 프로그램이 잠금 등) 오류를 돌려주고 레코드를 멈춘 상태로 남긴다.
    pub async fn remove(&self, id: JobId) -> Result<(), AppError> {
        let (handle, chat_handle, output, rec) = {
            let mut st = self.inner.lock();
            let quitting = !st.scheduler_enabled;
            let chat_running = st.chat.running_id() == Some(id);
            let Some(job) = st.target(id)? else {
                // 이미 지우는 중이다
                return Ok(());
            };
            let output = job.rec.output.clone();
            // `.part`의 주인을 가릴 열쇠. 잠금 밖에서 지울 때 쓴다
            let rec = job.rec.clone();
            let records_only = match job.rec.status {
                // 채팅이 돌고 있거나 받다 만 채팅 파일이 있으면 그것을 멈추고 지운 뒤 레코드를 지운다(D2 변형, chat.md §4.3).
                // 영상과 완성된 채팅 파일은 어느 쪽이든 그대로다
                JobStatus::Completed => {
                    !chat_running
                        && !job
                            .rec
                            .chat
                            .as_ref()
                            .is_some_and(|c| c.partial_bytes.is_some())
                }
                // 건너뛴 작업은 받다 남긴 `.part`가 있을 때만 지운다(받는 동안 같은 이름의 파일이 생긴 경우)
                JobStatus::Skipped if job.rec.partial_bytes.is_none() => true,
                // 경로를 다른 활성 작업이 가져갔다. `.part`는 그 작업의 것이다
                JobStatus::Failed | JobStatus::Skipped => {
                    st.active_with_output(&output, Some(id)).is_some()
                }
                // 종료 중: `quit`이 이미 태스크를 멈추고 핸들을 가져갔다. 기다릴 수 없으니 `.part`를 건드리지 않고
                // `quit`이 `interrupted`로 저장하게 둔다(앱이 곧 꺼진다).
                JobStatus::Running | JobStatus::Pausing if quitting => return Ok(()),
                _ => false,
            };
            if records_only {
                st.chat.remove(id);
                self.inner.drop_job(&mut st, id);
                self.inner.save(&st);
                st.emit(JobEvent::Removed { id });
                return Ok(());
            }
            let job = st.visible(id)?;
            job.removing = true;
            // quit 기한을 넘긴 옛 태스크(`detached`)도 아직 `.part`를 쓰므로 받는 중처럼 끝을 기다린다(80)
            let handle = if job.busy() || job.detached.is_some() {
                job.stop = Some(StopReason::Remove);
                job.rec.status = JobStatus::Pausing;
                if let Some(c) = &job.cancel {
                    c.cancel();
                }
                let handle = job.handle.take();
                let dto = job.dto();
                self.inner.save(&st);
                st.emit(JobEvent::Status { job: dto });
                handle
            } else {
                if job.rec.status == JobStatus::Queued {
                    // 지우는 동안 pump가 시작하지 않게(이벤트는 보내지 않는다. 곧 Removed다)
                    job.rec.set_status(JobStatus::Paused, now_secs());
                }
                None
            };
            // 채팅: 줄에서 빼고, 돌고 있으면 멈춘 뒤(잠금 밖에서 기다린다) 받다 만 채팅 파일을 지운다
            st.chat.remove(id);
            let chat_handle = match st.chat.running_mut() {
                Some(r) if r.id == id => {
                    r.stop = Some(ChatStop::Remove);
                    r.cancel.cancel();
                    r.handle.take()
                }
                _ => None,
            };
            (handle, chat_handle, output, rec)
        };
        if let Some(h) = handle {
            // 바깥 태스크는 패닉을 안쪽에서 받으므로 여기서 JoinError가 나는 것은 런타임 종료뿐이다.
            let _ = h.await;
        }
        if let Some(h) = chat_handle {
            let _ = h.await;
        }
        // 같은 받다 만 채팅 파일을 다른 기록도 쥐고 있으면 채팅 파일은 남긴다(그 기록의 것이기도 하다)
        let chat_shared = self.inner.lock().chat_part_shared(&output, id);
        // 완료된 영상에는 `.part`가 없다(남은 것은 채팅뿐이다)
        let discarded = if rec.status == JobStatus::Completed {
            Ok(Discarded::Removed)
        } else {
            discard_partial(&output, &rec.owner())
        }
        .and_then(|d| match (&rec.content, &rec.chat) {
            (ContentRef::Video { video_no }, Some(_)) if !chat_shared => {
                discard_chat_partial(&output, *video_no).map(|_| d)
            }
            _ => Ok(d),
        });

        let mut st = self.inner.lock();
        match discarded {
            Ok(d) => {
                if d == Discarded::NotOwned {
                    tracing::info!(job = id.0, "다른 작업의 .part라 레코드만 지웠다");
                }
                st.chat.remove(id);
                if self.inner.drop_job(&mut st, id) {
                    self.inner.save(&st);
                    st.emit(JobEvent::Removed { id });
                }
                self.inner.pump(&mut st);
                self.inner.chat_pump(&mut st);
                Ok(())
            }
            Err(e) => {
                tracing::warn!(error = %e, job = id.0, "지우려던 작업의 .part를 지우지 못했다");
                if let Some(job) = st.jobs.get_mut(&id) {
                    job.removing = false;
                    job.stop = None;
                    if job.busy() {
                        // 태스크 종료를 기다리지 못한 경우(런타임 종료). 멈춘 것으로 둔다
                        job.rec.set_status(JobStatus::Paused, now_secs());
                    }
                    job.rec.refresh_partial_soon();
                    // 멈춘 채팅은 일시정지로 남기고 받은 부분을 다시 센다(지우기를 다시 누를 수 있다)
                    let video_no = video_no_of(&job.rec.content);
                    // 대기 중이던 채팅도 위에서 줄에서 뺐으니 일시정지로 둔다(대기로 남으면 영영 돌지 않는다, Codex PR #141 2차 ④)
                    if let (Some(c), Some(no)) = (&mut job.rec.chat, video_no) {
                        if matches!(c.phase, ChatPhase::Running | ChatPhase::Waiting) {
                            c.phase = ChatPhase::Paused;
                        }
                        c.partial_bytes = chat_partial_bytes(&job.rec.output, no);
                    }
                    let dto = job.dto();
                    self.inner.save(&st);
                    st.emit(JobEvent::Status { job: dto });
                }
                Err(AppError::from(&e))
            }
        }
    }

    /// `completed`·`skipped`를 모두 지운다(파일은 둔다). 받은 `.part`가 남은 `skipped`는 남긴다(`Job::clearable`).
    pub fn clear_finished(&self) {
        self.drop_records(|_| true);
    }

    /// 레코드만 지워도 되는 작업(`Job::clearable`) 중 `pick`이 고른 것을 목록에서 뺀다.
    fn drop_records(&self, pick: impl Fn(&Job) -> bool) {
        let mut st = self.inner.lock();
        let ids: Vec<JobId> = st
            .jobs
            .values()
            .filter(|j| j.clearable() && pick(j))
            .map(|j| j.rec.id)
            .collect();
        if ids.is_empty() {
            return;
        }
        for id in ids {
            self.inner.drop_job(&mut st, id);
            st.emit(JobEvent::Removed { id });
        }
        self.inner.save(&st);
    }

    /// 작업의 최종 경로와 상태(`open_output`·`reveal_output`용).
    pub fn output_of(&self, id: JobId) -> Result<(PathBuf, JobStatus), AppError> {
        let mut st = self.inner.lock();
        let j = st.visible(id)?;
        Ok((j.rec.output.clone(), j.rec.status))
    }

    /// 완료 작업의 최종 파일이 있는지 [열기]·[폴더에서 보기]가 본 결과를 적는다(UI 개편 DC-55 (4)). 값이 바뀔 때만 작업 이벤트를
    /// 한 번 보낸다(같은 결과를 되풀이해 눌러도 이벤트 0). 완료가 아니거나 지우는 중이면 아무것도 하지 않는다.
    /// `missing`은 저장하지 않는다(`serde(skip)`): 재시작 뒤에는 연 다음의 파일 확인(`library_files`)이 다시 적는다.
    pub fn set_missing(&self, id: JobId, missing: bool) {
        let mut st = self.inner.lock();
        let Ok(job) = st.visible(id) else {
            return;
        };
        if job.rec.status != JobStatus::Completed || job.rec.missing == missing {
            return;
        }
        job.rec.missing = missing;
        let dto = job.dto();
        st.emit_refresh(JobEvent::Status { job: dto });
    }

    /// 완료 작업의 최종 파일 자리(지우는 중인 것 제외). 시작 뒤의 파일 확인이 쓴다.
    pub(crate) fn completed_outputs(&self) -> Vec<PathBuf> {
        self.inner
            .lock()
            .jobs
            .values()
            .filter(|j| !j.removing && j.rec.status == JobStatus::Completed)
            .map(|j| j.rec.output.clone())
            .collect()
    }

    /// 파일을 확인한 결과를 그 자리의 완료 작업에 적는다. 열쇠는 [`output_key`], 값은 파일이 없는가다. 확인하는 사이 자리가
    /// 바뀐 작업은 열쇠가 맞지 않아 그대로다.
    pub(crate) fn note_files(&self, missing: &HashMap<String, bool>) {
        if missing.is_empty() {
            return;
        }
        let ids: Vec<(JobId, bool)> = {
            let st = self.inner.lock();
            st.jobs
                .values()
                .filter(|j| j.rec.status == JobStatus::Completed)
                .filter_map(|j| Some((j.rec.id, *missing.get(&output_key(&j.rec.output))?)))
                .collect()
        };
        for (id, missing) in ids {
            self.set_missing(id, missing);
        }
    }

    /// 다시 이은 받은 기록 `ids`의 완료 작업을 그 기록의 **지금** 자리로 옮겨 적는다(파일은 건드리지 않는다). 부르는 쪽이 이은
    /// 자리를 받지 않는다: 그 사이 사용자가 다른 파일을 골랐으면 그것이 새것이고, 누가 늦게 불러도 결과가 같다.
    pub(crate) fn follow_relinked(&self, ids: &[u64]) {
        let Some(library) = self.library() else {
            return;
        };
        let mut st = self.inner.lock();
        let moved = follow_records(&mut st.jobs, &library.records(), Some(ids));
        if moved.is_empty() {
            return;
        }
        self.inner.save(&st);
        for job in moved {
            st.emit_refresh(JobEvent::Status { job });
        }
    }

    /// 앱 종료 준비. 새 작업을 시작하지 않고, 받는 중인 작업을 모두 멈춰 최대 `timeout`까지 기다린다.
    ///
    /// 멈춘 작업은 `interrupted`로 저장한다(사용자가 일시정지한 `pausing`은 `paused`). 시간 안에 끝나지 않은
    /// 작업도 `interrupted`로 저장한다. 코어의 크래시 불변식(`committed_len`) 덕분에 다음 시작 때 이어받을 수 있다.
    /// 대기 중(`queued`)인 작업은 그대로 저장되고 다음 시작 때 reconcile이 `interrupted`로 바꾼다.
    /// 프로세스 종료(`app.exit`)는 부르는 쪽이 한다.
    pub async fn quit(&self, timeout: Duration) {
        // 채팅 핸들은 따로 둔다(세대와 함께). 기한 안에 끝나지 않으면 `ChatRun`에 돌려준다
        let (mut handles, mut chat_handle): (Vec<(JobId, JoinHandle<()>)>, Option<RunHandle>) = {
            let mut st = self.inner.lock();
            st.scheduler_enabled = false;
            // 되살린 뒤 다시 quit해도 옛 id가 남지 않게 비우고 이번에 멈추는 작업으로 채운다
            st.quit_stopped.clear();
            let mut stopped = Vec::new();
            let mut handles = Vec::new();
            let mut changed = Vec::new();
            for job in st.jobs.values_mut() {
                if job.rec.status == JobStatus::Running {
                    stopped.push(job.rec.id);
                    // 생방송은 취소가 아니라 마무리한다(받은 만큼이 바로 재생 가능한 파일이 된다)
                    job.stop = Some(if job.is_live() {
                        StopReason::Finish
                    } else {
                        StopReason::Quit
                    });
                    job.rec.status = JobStatus::Pausing;
                    job.signal_stop();
                    changed.push(job.dto());
                }
                if job.busy()
                    && let Some(h) = job.handle.take()
                {
                    handles.push((job.rec.id, h));
                }
            }
            st.quit_stopped = stopped;
            // 채팅: 멈춰 `interrupted`로 남긴다(커서부터 이어받으므로 잃는 것이 없다, chat.md §4.2). 같은 기한 안에서 기다린다
            // 사용자가 먼저 멈춘(일시정지·지우기) 실행은 그 이유를 지킨다(종료가 덮어쓰면 `interrupted`로 자동 재개된다,
            // Codex PR #141 2차 ②). 남은 재개 의도도 버린다(이번 종료가 다시 멈춘다)
            st.quit_stopped_chat = None;
            let mut chat_handle = None;
            if let Some(r) = st.chat.running_mut() {
                r.requeue = false;
                let user_stop = r.stop.is_some_and(|s| s != ChatStop::Quit);
                if !user_stop {
                    r.stop = Some(ChatStop::Quit);
                }
                r.cancel.cancel();
                let id = r.id;
                chat_handle = r.handle.take().map(|h| (r.run, h));
                if !user_stop {
                    st.quit_stopped_chat = Some(id);
                }
            }
            if !changed.is_empty() {
                self.inner.save(&st);
            }
            for dto in changed {
                st.emit(JobEvent::Status { job: dto });
            }
            (handles, chat_handle)
        };
        let all = async {
            for (_, h) in handles.iter_mut() {
                let _ = h.await;
            }
            if let Some((_, h)) = chat_handle.as_mut() {
                let _ = h.await;
            }
        };
        if tokio::time::timeout(timeout, all).await.is_err() {
            tracing::warn!("종료 대기 시간 안에 멈추지 않은 작업이 있다");
        }
        {
            let mut st = self.inner.lock();
            let mut late = Vec::new();
            let mut late_ids = Vec::new();
            for job in st.jobs.values_mut() {
                if job.busy() && !job.removing {
                    job.rec.set_status(JobStatus::Interrupted, now_secs());
                    job.rec.refresh_partial_soon();
                    // 태스크가 아직 돈다: 그 `finish`가 올 때까지 슬롯·경로를 차지하고 새로 시작하지 않는다(80).
                    // 핸들을 돌려줘 `remove`가 옛 태스크의 끝을 기다린 뒤 `.part`를 지우게 한다
                    job.detached = Some(job.run);
                    let id = job.rec.id;
                    if let Some(i) = handles
                        .iter()
                        .position(|(h_id, h)| *h_id == id && !h.is_finished())
                    {
                        job.handle = Some(handles.swap_remove(i).1);
                    }
                    late.push(job.dto());
                    late_ids.push(job.rec.id);
                }
            }
            // 기한 안에 끝나지 않은 채팅의 핸들을 그 실행에 돌려준다. `cancel_quit` 뒤 `remove`가 옛 실행의 끝을 기다린 뒤
            // 받다 만 파일을 지운다(버리면 잠긴 `.part`를 바로 지우려다 `FileLocked`다, Codex PR #141 3차 ②)
            if let Some((run, h)) = chat_handle.take().filter(|(_, h)| !h.is_finished())
                && let Some(r) = st.chat.running_mut().filter(|r| r.run == run)
            {
                r.handle = Some(h);
            }
            // 기한 안에 끝나지 않은 채팅도 `interrupted`로 저장한다(태스크의 끝은 같은 세대라 나중에 와도 `interrupted`다)
            // 사용자가 멈춘 실행은 `paused`다(끝이 와도 같다). 재개 의도만 있던 `waiting`도 다시 멈춘 것이라 같이 본다
            if let Some((cid, stop)) = st.chat.running_mut().map(|r| (r.id, r.stop))
                && let Some(c) = st.jobs.get_mut(&cid).and_then(|j| j.rec.chat.as_mut())
                && matches!(c.phase, ChatPhase::Running | ChatPhase::Waiting)
            {
                c.phase = match stop {
                    Some(ChatStop::Pause | ChatStop::Remove) => ChatPhase::Paused,
                    _ => ChatPhase::Interrupted,
                };
                let chat = c.to_dto();
                st.emit(JobEvent::Chat { id: cid, chat });
            }
            // 시간 안에 멈추지 않은 작업은 태스크가 아직 돈다. `cancel_quit`이 되살리면 옛 태스크와 겹치므로
            // 되살릴 목록에서 뺀다(사용자가 B1 [모두 이어받기]로 다시 줄 세운다. 옛 태스크가 끝난 뒤에 시작한다, 76·80)
            st.quit_stopped.retain(|id| !late_ids.contains(id));
            self.inner.save(&st);
            for dto in late {
                st.emit(JobEvent::Status { job: dto });
            }
        }
        // 프로세스가 끝나기 전에 마지막 목록이 디스크에 닿게 한다.
        let flusher = self.inner.writer.flusher();
        if tokio::task::spawn_blocking(move || flusher.flush())
            .await
            .is_err()
        {
            tracing::warn!("작업 목록 저장을 기다리지 못했다");
        }
    }
}

/// 채팅만 받을 수 있는 작업인가: 완료된 영상(Video) 전체 받기. 그 영상 번호.
fn chat_target(rec: &JobRecord) -> Result<u64, AppError> {
    if rec.status != JobStatus::Completed {
        return Err(AppError::invalid_input(
            "완료된 작업에서만 채팅을 받을 수 있습니다",
        ));
    }
    // 그 파일은 이제 다른 영상이다. 옆에 이 영상의 채팅·자막을 놓으면 짝이 어긋난다(Codex PR #141 2차 ①)
    if rec.output_replaced {
        return Err(AppError::invalid_input(
            "영상 파일이 다른 영상으로 바뀌어 채팅을 받을 수 없습니다",
        ));
    }
    // 오디오 작업은 출력이 `x.m4a`라 옆 파일이 `x.m4a.ass`가 된다(`sibling_path`는 `.mp4`만 뗀다). 채팅을 받지 못하게
    // 한 enqueue 가드(audio-only.md A9)를 완료 뒤 채팅만 받기 경로에서도 지킨다
    if rec.quality_id == AUDIO_QUALITY_ID {
        return Err(AppError::invalid_input(
            "오디오만 받기는 채팅을 함께 받을 수 없고 일반 영상에서만 쓸 수 있습니다",
        ));
    }
    match (&rec.content, rec.range) {
        (ContentRef::Video { video_no }, None) => Ok(*video_no),
        _ => Err(AppError::invalid_input(
            "채팅은 영상 전체를 받은 작업에서만 받을 수 있습니다",
        )),
    }
}

/// 영상(Video)이면 그 번호.
fn video_no_of(c: &ContentRef) -> Option<u64> {
    match c {
        ContentRef::Video { video_no } => Some(*video_no),
        _ => None,
    }
}

/// 요청 폴더(공백뿐이면 무시) → 기본 폴더. 절대 경로가 아니거나, UTF-8이 아니거나, `.`·`..` 구성 요소가 있으면
/// `invalidInput`. 기본 폴더(설정 폴더)도 같이 검사한다(옛 설정이나 손으로 고친 `settings.json`).
///
/// UTF-8 검사는 기본 폴더 때문이다(요청 폴더는 이미 `&str`). Linux의 XDG 동영상 폴더처럼 OS가 준 경로는 아무
/// 바이트나 담을 수 있는데, serde는 `PathBuf`를 UTF-8로만 쓰므로 그런 작업 하나가 `jobs.json` 저장 전체를 막는다.
fn resolve_folder(folder: Option<&str>, default: &Path) -> Result<PathBuf, AppError> {
    let folder = match folder.map(str::trim) {
        Some(f) if !f.is_empty() => PathBuf::from(f),
        _ => default.to_path_buf(),
    };
    if folder.to_str().is_none() {
        return Err(AppError::invalid_input(format!(
            "저장 폴더 경로에 쓸 수 없는 글자가 있습니다: {}",
            folder.display()
        )));
    }
    if !folder.is_absolute() {
        return Err(AppError::invalid_input(format!(
            "저장 폴더가 절대 경로가 아닙니다: {}",
            folder.display()
        )));
    }
    if let Some(f) = folder.to_str() {
        check_folder_segments(f, "저장 폴더")?;
    }
    Ok(folder)
}

/// 폴더 경로에 `.`·`..` 구성 요소가 있으면 `invalidInput`.
///
/// 같은 파일을 다른 글자로 가리키는 길을 막아 중복 경로 검사(`output_key`)를 지키려는 것이다.
/// `/tmp/videos/../videos`는 `/tmp/videos`와 같은 파일인데 열쇠는 다르다. `..`를 글자로 풀지 않고 거부하는
/// 것은 심볼릭 링크를 지나면 글자로 푼 결과가 실제 위치와 다르기 때문이다. `Path::components()`는 중간의
/// `.`를 말없이 버리므로 원래 글자를 구분자로 나눠 본다(Windows는 `/`와 `\` 둘 다).
pub fn check_folder_segments(folder: &str, what: &str) -> Result<(), AppError> {
    let is_sep = |c: char| c == '/' || (cfg!(windows) && c == '\\');
    if folder.split(is_sep).any(|seg| seg == "." || seg == "..") {
        return Err(AppError::invalid_input(format!(
            "{what}에 `.`이나 `..`를 쓸 수 없습니다. 폴더를 다시 골라 주세요: {folder}"
        )));
    }
    Ok(())
}

impl<B: Backend> Inner<B> {
    /// 멈춘 작업을 다시 줄 세운다.
    fn requeue(&self, job: &mut Job, seq: u64, restart: bool) {
        job.admit_on_start = false;
        self.keep_unrecorded(&job.rec);
        let r = &mut job.rec;
        if r.status == JobStatus::Skipped {
            r.on_existing = OnExisting::Overwrite;
        }
        if restart {
            r.discard_on_start = true;
            r.clear_partial();
            job.last_progress = None;
            // 처음부터: 받다 만 채팅도 버린다(시작 때 `run_download`가 지운다). 완성된 채팅 파일은 건드리지 않는다(§4.3)
            if let Some(c) = &mut r.chat {
                // 지우지 못해도 다음 채팅은 처음부터 받는다(`restart`)
                *c = ChatState {
                    restart: true,
                    ..ChatState::waiting(c.subtitle, c.on_existing)
                };
            }
        }
        // 녹화는 이어받지 않는다: 다음 실행은 받은 만큼 마무리하거나 처음부터 새로 녹화한다. 앞선 실행의 진행률이 남으면 화면이
        // 마무리를 '녹화 중'으로, 시작 시각이 남으면 새 녹화를 마무리로 읽는다(생방송 탭, app.md 992)
        if matches!(r.content, ContentRef::Live { .. }) {
            job.last_progress = None;
            if r.partial_bytes.is_none() {
                r.recording_started_at = None;
            }
        }
        r.set_status(JobStatus::Queued, 0);
        // 놓친 예약의 [이어받기]는 예약을 지우고 받는다(f7 DC-F7.7). 다시 줄 세운 작업은 판정을 마쳤다(`resume_job`의 admit)
        r.scheduled_at = None;
        r.last_error = None;
        r.finished_at = None;
        // 파일 없는 완료를 처음부터 다시 받는다(DC-55 (4)): 다시 줄 선 작업은 파일 없음 표시를 들고 다니지 않는다
        r.missing = false;
        job.stop = None;
        job.queue_seq = seq;
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        // 잠금 안에서 패닉해도 상태는 한 전이 단위로만 바뀐다. 계속 쓴다.
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// 목록을 쓰기 스레드에 넘긴다(잠금 안에서 불러 제출 순서 = 전이 순서). 막지 않는다.
    fn save(&self, st: &State) {
        self.writer.submit(st.file());
    }

    /// 작업을 목록에서 뺀다. 있었으면 `true`.
    fn drop_job(&self, st: &mut State, id: JobId) -> bool {
        let Some(job) = st.jobs.remove(&id) else {
            return false;
        };
        self.keep_unrecorded(&job.rec);
        true
    }

    /// 완료가 작업 목록에서 사라지기 직전에 부른다. 받은 기록에 저장된 것을 확인할 때까지 따로 둔다.
    fn keep_unrecorded(&self, rec: &JobRecord) {
        if rec.status == JobStatus::Completed && self.library.is_some() {
            self.unrecorded.lock().push(rec.clone());
        }
    }

    /// 슬롯이 있는 동안 가장 먼저 줄 선 `queued`를 시작한다.
    fn pump(self: &Arc<Self>, st: &mut State) {
        while st.scheduler_enabled && !st.power_hold {
            let busy = |live: bool| {
                st.jobs
                    .values()
                    .filter(|j| j.occupies_slot() && j.is_live() == live)
                    .count()
            };
            // lane마다 자리가 있는지 본다(생방송 lane은 `MAX_LIVE`, 나머지는 설정의 동시 작업 수)
            let (vod_free, live_free) = (busy(false) < st.max_running, busy(true) < MAX_LIVE);
            let next = st
                .jobs
                .values()
                .filter(|j| {
                    j.rec.status == JobStatus::Queued
                        // 예약 시각이 오지 않은 작업은 시작하지 않는다(f7 DC-F7.1, 1초 틱이 풀어 준다)
                        && j.rec.scheduled_at.is_none()
                        && j.detached.is_none()
                        && if j.is_live() { live_free } else { vod_free }
                })
                .min_by_key(|j| j.queue_seq)
                .map(|j| j.rec.id);
            let Some(id) = next else { break };
            self.start(st, id);
        }
    }

    /// `queued` → `running`, 태스크를 띄운다. 잠금을 쥔 채 부르므로 태스크의 첫 이벤트는 `Status(running)` 뒤다.
    fn start(self: &Arc<Self>, st: &mut State, id: JobId) {
        let client = (self.client)();
        let run = st.seq();
        // 영상 "처음부터"도 다른 기록과 함께 쥔 받다 만 채팅 파일은 지우지 않는다(`remove`와 같다)
        let chat_shared = st
            .jobs
            .get(&id)
            .is_some_and(|j| st.chat_part_shared(&j.rec.output, id));
        let Some(job) = st.jobs.get_mut(&id) else {
            return;
        };
        if job.detached.is_some() {
            // 옛 태스크가 아직 돈다(pump가 거르지만 한 번 더 지킨다)
            return;
        }
        job.run = run;
        let r = &mut job.rec;
        r.set_status(JobStatus::Running, 0);
        r.last_error = None;
        r.finished_at = None;
        r.final_bytes = None;
        r.live_end = None; // 다시 줄 선 작업이 옛 끝 정보를 들고 다니지 않게(방어, 완료 작업은 resume이 거부한다)
        r.clear_partial();
        r.missing = false;
        job.stop = None;
        job.live_started = false;
        let cancel = CancellationToken::new();
        job.cancel = Some(cancel.clone());
        job.live_stop = job.is_live().then(CancellationToken::new);
        let mut req = job.rec.to_request();
        req.live_stop = job.live_stop.clone();
        if !job.is_live() {
            // 속도 제한(rate-limit.md R3): 생방송 녹화는 느리면 놓친 조각이 생기므로 붙이지 않는다(엔진도 무시한다).
            // 작업 bucket은 실행마다 새로 만든다. 일시정지 뒤 이어받기는 빚 없이 시작한다.
            req.throttle = Throttles {
                job: Some(Throttle::new(self.job_knob.clone())),
                shared: Some(self.shared.clone()),
            };
        }
        let discard = job.rec.discard_on_start;
        let chat_video = match (&job.rec.content, &job.rec.chat) {
            (ContentRef::Video { video_no }, Some(_)) if discard && !chat_shared => Some(*video_no),
            _ => None,
        };
        // 아직 저장을 확인하지 못한 새 녹화: 태스크가 쓰기 스레드를 기다린다(상태 잠금 밖)
        let confirm = (!job.saved).then(|| self.writer.flusher());
        // 예약이 풀려 시작하는 작업: 시작 때 판정을 다시 한다(f7 DC-F7.14)
        let admit = std::mem::take(&mut job.admit_on_start)
            .then(|| self.start_check.get().cloned())
            .flatten();

        let me = Arc::clone(self);
        let runtime = self.runtime.clone();
        let handle = self.runtime.spawn(async move {
            // 다운로드는 안쪽 태스크로 돌려 패닉해도 `finish`가 불리게 한다.
            let work = runtime.spawn(run_download(
                Arc::clone(&me),
                id,
                run,
                req,
                Before {
                    discard,
                    confirm,
                    chat_video,
                    admit,
                },
                cancel,
                client,
            ));
            let end = match work.await {
                Ok(end) => end,
                Err(e) => End::Failed(AppError::internal(format!(
                    "작업 태스크가 비정상 종료했습니다: {e}"
                ))),
            };
            me.finish(id, run, end);
        });
        job.handle = Some(handle);
        let dto = job.dto();
        self.save(st);
        st.emit(JobEvent::Status { job: dto });
    }

    /// 새 녹화의 주인 기록이 저장된 것을 확인했다. 다음 시작은 기다리지 않는다.
    fn confirm_saved(&self, id: JobId, run: u64) {
        let mut st = self.lock();
        if let Some(j) = st.jobs.get_mut(&id)
            && j.run == run
        {
            j.saved = true;
        }
    }

    /// `restart`로 지운 뒤 표시를 내린다.
    fn discarded(&self, id: JobId, run: u64) {
        let mut st = self.lock();
        if let Some(j) = st.jobs.get_mut(&id)
            && j.run == run
        {
            j.rec.discard_on_start = false;
            self.save(&st);
        }
    }

    /// 마친 녹화의 길이. `finish`가 받은 기록에 옮긴다.
    fn note_recorded_length(&self, id: JobId, run: u64, secs: f64) {
        let mut st = self.lock();
        if let Some(j) = st.jobs.get_mut(&id)
            && j.run == run
        {
            j.rec.facts.duration_secs = Some(secs);
        }
    }

    fn on_progress(&self, id: JobId, run: u64, p: &Progress) {
        let dto = ProgressDto::from(p);
        let mut st = self.lock();
        let Some(j) = st.jobs.get_mut(&id) else {
            return;
        };
        if !j.busy() || j.run != run {
            return;
        }
        j.last_progress = Some(dto.clone());
        // 이번 실행이 첫 조각을 받았다. 끊긴 녹화를 마무리하는 실행은 `live`가 없어 앞선 시작 시각을 지킨다
        let started = p.live.is_some() && !std::mem::replace(&mut j.live_started, true);
        let mut moment = None;
        let mut shown = None;
        if started {
            j.rec.recording_started_at = Some(now_secs());
            if let (ContentRef::Live { channel_id }, Some(live_id)) =
                (&j.rec.content, j.rec.facts.live_id)
            {
                moment = Some(JobMoment::RecordingStarted {
                    channel_id: channel_id.clone(),
                    live_id,
                });
            }
            shown = Some(j.dto());
            self.save(&st);
        }
        // 진행률만으로는 화면이 녹화를 시작한 시각을 모른다
        if let Some(job) = shown {
            st.emit_refresh(JobEvent::Status { job });
        }
        st.emit(JobEvent::Progress { id, progress: dto });
        drop(st);
        self.notify(moment);
    }

    fn notify(&self, moment: Option<JobMoment>) {
        if let (Some(m), Some(hook)) = (moment, self.job_hook.get()) {
            hook(m);
        }
    }

    /// 태스크가 끝났다. 상태를 정하고 저장·알린 뒤 다음 작업을 시작한다.
    ///
    /// `run`이 지금 세대가 아니면 옛 태스크다: 레코드·취소 토큰·핸들은 새 세대의 것이므로 건드리지 않는다.
    /// quit 기한을 넘긴 세대(`detached`)가 끝나면 슬롯·경로를 풀고, 그동안 사용자가 다시 줄 세웠거나(`queued`)
    /// 멈췄으면(`paused`) 그 상태를 그대로 둔다(80).
    fn finish(self: &Arc<Self>, id: JobId, run: u64, end: End) {
        let mut completed = None;
        let mut recorded = false;
        // 받은 부분은 잠금 밖에서 읽는다: 저장 드라이브가 끊겨 실패했으면 이 읽기가 수십 초 걸린다
        let left = if matches!(end, End::Done(DownloadOutcome::Completed { .. })) {
            (None, None)
        } else {
            let rec = self.lock().jobs.get(&id).map(|j| j.rec.clone());
            rec.map_or((None, None), |mut r| {
                r.refresh_partial();
                (r.partial_bytes, r.partial_total_bytes)
            })
        };
        let mut st = self.lock();
        if let Some(job) = st.jobs.get_mut(&id) {
            if job.run != run {
                tracing::debug!(job = id.0, "옛 세대 태스크의 끝은 버린다");
                self.pump(&mut st);
                return;
            }
            let was_detached = job.detached.take().is_some();
            job.cancel = None;
            job.live_stop = None;
            job.handle = None;
            if was_detached && !job.removing && job.rec.status != JobStatus::Interrupted {
                // quit 뒤 다시 줄 세웠거나 멈춘 작업: 옛 태스크가 끝났으니 슬롯만 푼다
                self.pump(&mut st);
                return;
            }
            let stop = job.stop.take();
            if job.removing {
                // 지우라는 신호보다 먼저 다 받았다. 파일이 남으므로 받은 기록에는 적는다(안 적으면 어디에도 안 보인다)
                let mut kept = false;
                let mut moment = None;
                if let End::Done(DownloadOutcome::Completed { bytes, live, .. }) = end {
                    let now = now_secs();
                    let mut r = job.rec.clone();
                    r.set_status(JobStatus::Completed, now);
                    r.output_replaced = false;
                    r.final_bytes = Some(bytes);
                    r.live_end = live.map(LiveEndDto::from);
                    r.finished_at = Some(now);
                    r.clear_partial();
                    kept = self.library.as_ref().is_some_and(|l| l.add(&r));
                    moment = (!job.is_live()).then(|| JobMoment::Completed(r.content.clone()));
                }
                // `remove`가 이어서 `.part`를 지우고 레코드를 없앤다. 그때까지 중복 검사에는 남도록 멈춘 상태로 둔다.
                job.rec.set_status(JobStatus::Paused, now_secs());
                self.pump(&mut st);
                drop(st);
                if kept && let Some(l) = &self.library {
                    l.notify();
                }
                self.notify(moment);
                return;
            }
            let r = &mut job.rec;
            let now = now_secs();
            let mut queue_chat = false;
            // 완료하면 이 기록이 출력의 주인이다. 같은 출력의 다른 컨텐츠 완료 기록은 파일을 잃었다(Codex PR #141 2차 ①).
            // 정체성은 컨텐츠와 구간이다: 같은 영상의 구간 받기가 전체 영상을 덮어도 파일을 잃었다(3차 ⑤)
            let mut replaced: Option<(String, ContentRef, Option<TimeRange>)> = None;
            match end {
                End::Done(DownloadOutcome::Completed { bytes, live, .. }) => {
                    r.set_status(JobStatus::Completed, now);
                    r.output_replaced = false;
                    replaced = Some((output_key(&r.output), r.content.clone(), r.range));
                    r.final_bytes = Some(bytes);
                    r.live_end = live.map(LiveEndDto::from);
                    r.finished_at = Some(now_secs());
                    r.clear_partial();
                    job.last_progress = None;
                    // 영상이 끝났다: 기다리던 채팅을 줄 세운다(U1, chat.md §4.2). 생방송·클립은 `chat`이 늘 없다
                    queue_chat = r
                        .chat
                        .as_ref()
                        .is_some_and(|c| c.phase == ChatPhase::Waiting);
                }
                End::Done(DownloadOutcome::Skipped { .. }) => {
                    r.set_status(JobStatus::Skipped, now);
                    r.finished_at = Some(now_secs());
                    // 건너뛴 영상(받은 것 없음)에는 채팅을 붙이지 않는다. [⋯] › "채팅 받기"로 받을 수 있다(§4.3)
                    if r.chat
                        .as_ref()
                        .is_some_and(|c| c.phase == ChatPhase::Waiting)
                    {
                        r.chat = None;
                    }
                    // 받는 동안 같은 이름의 파일이 생겼으면 코어가 `.part`를 남긴다("덮어쓰고 받기"로 이어받는다).
                    r.partial_bytes = left.0;
                    r.partial_total_bytes = left.1;
                    job.last_progress = None;
                }
                End::Cancelled => match stop {
                    Some(StopReason::Pause | StopReason::Finish) => {
                        // 생방송 `Paused`는 만들지 않는다. `Finish`는 코어에서 `Done`·`NothingRecorded`로 끝나 여기 오지 않는다(방어)
                        let live = matches!(r.content, ContentRef::Live { .. });
                        r.set_status(
                            if live {
                                JobStatus::Interrupted
                            } else {
                                JobStatus::Paused
                            },
                            now,
                        );
                        r.partial_bytes = left.0;
                        r.partial_total_bytes = left.1;
                    }
                    Some(StopReason::Quit) => {
                        r.set_status(JobStatus::Interrupted, now);
                        r.partial_bytes = left.0;
                        r.partial_total_bytes = left.1;
                    }
                    Some(StopReason::Remove) | None => {
                        r.set_status(JobStatus::Failed, now);
                        r.last_error = Some(AppError::internal("멈춘 이유 없이 취소되었습니다"));
                        r.partial_bytes = left.0;
                        r.partial_total_bytes = left.1;
                    }
                },
                End::Error(e) => {
                    let stage = stage_of(job.last_progress.as_ref());
                    r.set_status(JobStatus::Failed, now);
                    r.last_error = Some(AppError::from(&e).at(stage));
                    r.partial_bytes = left.0;
                    r.partial_total_bytes = left.1;
                }
                End::Failed(e) => {
                    r.set_status(JobStatus::Failed, now);
                    r.last_error = Some(e);
                    r.partial_bytes = left.0;
                    r.partial_total_bytes = left.1;
                }
            }
            let dto = job.dto();
            // 정리(`prune_finished`)보다 먼저 적는다. 완료가 아니면 아무것도 하지 않는다
            recorded = self.library.as_ref().is_some_and(|l| l.add(&job.rec));
            if job.rec.status == JobStatus::Completed && !job.is_live() {
                completed = Some(JobMoment::Completed(job.rec.content.clone()));
            }
            let live = job.is_live().then(|| job.rec.clone());
            if let Some((key, content, range)) = replaced {
                for j in st.jobs.values_mut() {
                    if j.rec.id != id
                        && j.rec.status == JobStatus::Completed
                        && (j.rec.content != content || j.rec.range != range)
                        && output_key(&j.rec.output) == key
                    {
                        j.rec.output_replaced = true;
                    }
                }
            }
            // Status를 먼저 보낸다. 방금 끝난 작업이 정리 대상이면 Removed가 뒤에 와야 프런트에 유령이 남지 않는다.
            st.emit(JobEvent::Status { job: dto });
            if let Some(rec) = live {
                refresh_siblings(&mut st, &rec);
            }
            if queue_chat {
                st.chat.push(id);
            }
            self.prune_finished(&mut st);
            self.save(&st);
        }
        self.pump(&mut st);
        self.chat_pump(&mut st);
        drop(st);
        if recorded && let Some(l) = &self.library {
            l.notify();
        }
        self.notify(completed);
    }

    /// 채팅 줄에서 다음 차례를 시작한다(한 번에 하나, chat.md §4.2). 종료 중에는 시작하지 않는다.
    /// 차례가 왔는데 더는 대기가 아닌 작업(지워짐·지우는 중·영상이 완료가 아님·멈춤)은 건너뛴다.
    fn chat_pump(self: &Arc<Self>, st: &mut State) {
        while st.scheduler_enabled && !st.power_hold {
            let Some(id) = st.chat.take_next() else { break };
            let ready = st.jobs.get(&id).is_some_and(|j| {
                !j.removing
                    && !j.rec.output_replaced
                    && j.rec.status == JobStatus::Completed
                    && j.rec
                        .chat
                        .as_ref()
                        .is_some_and(|c| c.phase == ChatPhase::Waiting)
            });
            if !ready {
                continue;
            }
            // 기다리는 동안 영상 파일이 지워졌으면 받지 않는다(`start_chat`·자동 이어받기와 같은 판정, 빈 자리에
            // 채팅만 놓지 않는다). `interrupted`로 두어 파일이 돌아오면 다음 이어받기·[⋯]가 받는다(app.md 구현 중 변경 86-5)
            if crate::probe::is_file(&st.jobs[&id].rec.output) != Some(true) {
                self.chat_video_gone(st, id);
                continue;
            }
            self.start_chat_task(st, id);
        }
    }

    /// 차례가 온 대기 채팅의 영상 파일이 없다: `interrupted`로 두고 알린다.
    fn chat_video_gone(&self, st: &mut State, id: JobId) {
        let Some(job) = st.jobs.get_mut(&id) else {
            return;
        };
        let output = job.rec.output.clone();
        let video_no = video_no_of(&job.rec.content);
        let Some(c) = job.rec.chat.as_mut() else {
            return;
        };
        tracing::info!(job = id.0, "영상 파일이 없어 기다리던 채팅을 받지 않는다");
        c.phase = ChatPhase::Interrupted;
        c.partial_bytes = video_no.and_then(|no| chat_partial_bytes(&output, no));
        let chat = c.to_dto();
        self.save(st);
        st.emit(JobEvent::Chat { id, chat });
    }

    /// 채팅 `waiting` → `running`, 태스크를 띄운다. 잠금을 쥔 채 부르므로 태스크의 첫 보고는 `Chat(running)` 뒤다.
    fn start_chat_task(self: &Arc<Self>, st: &mut State, id: JobId) {
        let client = (self.client)();
        let run = st.seq();
        let Some(job) = st.jobs.get_mut(&id) else {
            return;
        };
        let Some(video_no) = video_no_of(&job.rec.content) else {
            return;
        };
        let content = job.rec.content.clone();
        let output = job.rec.output.clone();
        let Some(c) = job.rec.chat.as_mut() else {
            return;
        };
        c.phase = ChatPhase::Running;
        c.error = None;
        c.subtitle_failed = false;
        let req = ChatRequest {
            video_no,
            output,
            subtitle: c.subtitle,
            duration_ms: c.duration_ms,
            restart: c.restart,
            on_existing: c.on_existing.into(),
        };
        let chat = c.to_dto();
        let cancel = CancellationToken::new();
        let me = Arc::clone(self);
        let runtime = self.runtime.clone();
        let task_cancel = cancel.clone();
        let handle = self.runtime.spawn(async move {
            // 수집은 안쪽 태스크로 돌려 패닉해도 `finish_chat`이 불리게 한다.
            let work = runtime.spawn(run_chat(
                Arc::clone(&me),
                id,
                run,
                content,
                req,
                task_cancel,
                client,
            ));
            let end = match work.await {
                Ok(r) => r.map_err(ChatEnd::Core),
                Err(e) => Err(ChatEnd::Shell(AppError::internal(format!(
                    "채팅 태스크가 비정상 종료했습니다: {e}"
                )))),
            };
            me.finish_chat(id, run, end);
        });
        job.chat_alive = true;
        st.chat.set_running(ChatRun {
            id,
            run,
            cancel,
            handle: Some(handle),
            stop: None,
            requeue: false,
        });
        self.save(st);
        st.emit(JobEvent::Chat { id, chat });
    }

    /// 처음 알아낸 영상 길이를 채팅 상태에 적는다(다음 이어받기는 다시 묻지 않는다). 저장은 다음 전이 때 한다.
    fn note_chat_duration(&self, id: JobId, run: u64, duration_ms: u64) {
        let mut st = self.lock();
        if st.chat.running_id() != Some(id) || !st.chat.running_mut().is_some_and(|r| r.run == run)
        {
            return;
        }
        if let Some(c) = st.jobs.get_mut(&id).and_then(|j| j.rec.chat.as_mut()) {
            c.duration_ms = Some(duration_ms);
        }
    }

    /// 채팅 진행. 퍼센트는 뒤로 가지 않고(P-4), 퍼센트·메시지 수가 바뀔 때만 알린다. `jobs.json`은 "처음부터"를 내릴 때만 쓴다.
    fn on_chat_progress(&self, id: JobId, run: u64, p: ChatProgress) {
        let mut st = self.lock();
        if !st
            .chat
            .running_mut()
            .is_some_and(|r| r.id == id && r.run == run)
        {
            return;
        }
        // 코어는 `.part`를 열고(`restart`면 비우고) 난 뒤에 첫 진행을 낸다(core.md 66.10·67.4). 그 전의 실패
        // (`FileLocked`·취소·폴더 만들기)에는 "처음부터"가 남아 다음 시작도 처음부터다(Codex PR #141 ②)
        if let Some(c) = st
            .jobs
            .get_mut(&id)
            .and_then(|j| j.rec.chat.as_mut())
            .filter(|c| c.restart)
        {
            c.restart = false;
            self.save(&st);
        }
        let Some(c) = st.jobs.get_mut(&id).and_then(|j| j.rec.chat.as_mut()) else {
            return;
        };
        if c.phase != ChatPhase::Running {
            return;
        }
        let percent = match (c.percent, percent_of(p.cursor_ms, p.duration_ms)) {
            (Some(a), Some(b)) => Some(a.max(b)),
            (a, b) => b.or(a),
        };
        if percent == c.percent && p.messages == c.messages {
            return;
        }
        c.percent = percent;
        c.messages = p.messages;
        let chat = c.to_dto();
        st.emit(JobEvent::Chat { id, chat });
    }

    /// 채팅 태스크가 끝났다. 하위 상태를 정하고 저장·알린 뒤 다음 채팅을 시작한다. 영상 상태는 건드리지 않는다
    /// (채팅이 실패해도 영상은 완료다).
    fn finish_chat(self: &Arc<Self>, id: JobId, run: u64, end: Result<ChatOutcome, ChatEnd>) {
        let mut st = self.lock();
        let Some(r) = st.chat.finish(id, run) else {
            tracing::debug!(job = id.0, "옛 세대 채팅 태스크의 끝은 버린다");
            self.chat_pump(&mut st);
            return;
        };
        let Some(job) = st.jobs.get_mut(&id) else {
            self.chat_pump(&mut st);
            return;
        };
        job.chat_alive = false;
        if job.removing {
            // `remove`가 이어서 채팅 파일을 지우고 레코드를 없앤다
            self.chat_pump(&mut st);
            return;
        }
        let output = job.rec.output.clone();
        let video_no = video_no_of(&job.rec.content);
        let Some(c) = job.rec.chat.as_mut() else {
            self.chat_pump(&mut st);
            return;
        };
        let partial = || video_no.and_then(|no| chat_partial_bytes(&output, no));
        let mut requeue = false;
        match end {
            Ok(ChatOutcome::Completed {
                messages,
                subtitle_failed,
                ..
            }) => {
                tracing::info!(job = id.0, messages, subtitle_failed, "채팅을 받았다");
                c.phase = ChatPhase::Completed;
                // 코어가 끝까지 갔으면 `.part`를 열었다(진행을 흉내 내지 않는 Backend도 같게)
                c.restart = false;
                c.messages = messages;
                c.percent = None;
                c.error = None;
                c.subtitle_failed = subtitle_failed;
                c.partial_bytes = None;
            }
            Ok(ChatOutcome::TargetExists { .. }) => {
                tracing::info!(
                    job = id.0,
                    "받는 동안 같은 이름의 채팅 파일이 생겨 덮어쓰지 않았다"
                );
                c.phase = ChatPhase::Conflict;
                c.restart = false;
                c.partial_bytes = partial();
            }
            Err(ChatEnd::Core(chzzk_core::Error::Cancelled)) => {
                c.phase = match r.stop {
                    // 종료로 멈췄지만 그 사이 재개를 요청받았다(`cancel_quit` 등): 이제 새 실행을 줄 세운다.
                    // 그 뒤 일시정지로 이유가 바뀌었어도 다시 받기를 눌렀으면 같다(지우기는 의도를 지운다, Codex PR #141 3차 ④)
                    Some(ChatStop::Pause | ChatStop::Quit) if r.requeue => {
                        requeue = true;
                        ChatPhase::Waiting
                    }
                    Some(ChatStop::Pause | ChatStop::Remove) => ChatPhase::Paused,
                    Some(ChatStop::Quit) => ChatPhase::Interrupted,
                    None => {
                        c.error = Some(AppError::internal("멈춘 이유 없이 취소되었습니다"));
                        ChatPhase::Failed
                    }
                };
                c.partial_bytes = partial();
            }
            Err(ChatEnd::Core(e)) => {
                // 오류 문구에는 닉네임·본문이 없다(코어 오류는 종류·경로·상태만 담는다)
                tracing::warn!(job = id.0, kind = ?e.kind(), "채팅을 받지 못했다");
                c.phase = ChatPhase::Failed;
                c.error = Some(AppError::from(&e));
                c.partial_bytes = partial();
            }
            Err(ChatEnd::Shell(e)) => {
                c.phase = ChatPhase::Failed;
                c.error = Some(e);
                c.partial_bytes = partial();
            }
        }
        let chat = c.to_dto();
        if requeue {
            st.chat.push(id);
        }
        self.save(&st);
        st.emit(JobEvent::Chat { id, chat });
        self.chat_pump(&mut st);
    }

    /// 끝난 지 [`FINISHED_KEEP_SECS`]가 지난 완료·건너뜀을 목록에서 뺀다. 끝난 시각을 모르면 그대로 둔다.
    fn drop_aged(&self, st: &mut State, now: u64) {
        let aged: Vec<JobId> = st
            .jobs
            .values()
            .filter(|j| {
                !j.removing
                    && j.clearable()
                    && j.rec
                        .finished_at
                        .is_some_and(|at| now.saturating_sub(at) >= FINISHED_KEEP_SECS)
            })
            .map(|j| j.rec.id)
            .collect();
        if aged.is_empty() {
            return;
        }
        for id in aged {
            self.drop_job(st, id);
            st.emit(JobEvent::Removed { id });
        }
        self.save(st);
    }

    /// 완료·건너뜀이 `MAX_FINISHED`를 넘으면 오래된 것부터 지운다.
    fn prune_finished(&self, st: &mut State) {
        let mut finished: Vec<(u64, JobId)> = st
            .jobs
            .values()
            .filter(|j| j.clearable())
            .map(|j| (j.rec.finished_at.unwrap_or(0), j.rec.id))
            .collect();
        if finished.len() <= MAX_FINISHED {
            return;
        }
        finished.sort_unstable();
        let extra = finished.len() - MAX_FINISHED;
        for (_, id) in finished.into_iter().take(extra) {
            self.drop_job(st, id);
            st.emit(JobEvent::Removed { id });
        }
    }
}

/// 채팅 태스크의 실패.
enum ChatEnd {
    Core(Error),
    /// 셸 쪽 실패(태스크 패닉)
    Shell(AppError),
}

/// 채팅 태스크 본체. 영상 길이를 아직 모르면 한 번 알아낸다(퍼센트·자막 꼬리 컷, 실패하면 길이 없이 받는다).
async fn run_chat<B: Backend>(
    inner: Arc<Inner<B>>,
    id: JobId,
    run: u64,
    content: ContentRef,
    mut req: ChatRequest,
    cancel: CancellationToken,
    client: Arc<B>,
) -> Result<ChatOutcome, Error> {
    if req.duration_ms.is_none() {
        let looked = tokio::select! {
            biased;
            _ = cancel.cancelled() => return Err(Error::Cancelled),
            r = client.resolve(&content) => r,
        };
        match looked {
            Ok(r) => {
                req.duration_ms = r
                    .meta
                    .duration_secs
                    .filter(|s| s.is_finite() && *s > 0.0)
                    .map(|s| (s * 1000.0) as u64);
                if let Some(ms) = req.duration_ms {
                    inner.note_chat_duration(id, run, ms);
                }
            }
            Err(e) => {
                tracing::info!(job = id.0, kind = ?e.kind(), "영상 길이를 몰라 메시지 수만 보인다")
            }
        }
    }
    if cancel.is_cancelled() {
        return Err(Error::Cancelled);
    }
    let cb = Arc::clone(&inner);
    let on_progress = move |p: ChatProgress| cb.on_chat_progress(id, run, p);
    client.collect_chat(req, cancel, &on_progress).await
}

/// 실패한 단계. 마지막 진행률이 없거나 (재)조회 중이었으면 `resolve`, 받는 중·마무리 중이었으면 `download`.
fn stage_of(last: Option<&ProgressDto>) -> Stage {
    match last.map(|p| p.phase) {
        None | Some(Phase::Resolving) | Some(Phase::Reresolving) => Stage::Resolve,
        // 연결 대기는 받는 중(또는 작업 안 재조회) 도중의 인내라 download 단계로 센다(core.md 56).
        Some(Phase::Downloading) | Some(Phase::WaitingNetwork) | Some(Phase::Finalizing) => {
            Stage::Download
        }
    }
}

/// 마친 녹화 파일의 길이(초). 생방송은 조회로 길이를 알 수 없어 만든 파일에서 읽는다. 읽지 못하면 `None`이고 녹화는
/// 그대로 완료다.
///
/// 멈춘 드라이브에서 돌아오지 않는 읽기가 런타임의 스레드를 차지하지 않게 따로 띄운다.
async fn recorded_length(path: PathBuf) -> Option<f64> {
    let (tx, read) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .name("recorded-length".into())
        .spawn(move || {
            let _ = tx.send(chzzk_core::read_duration(&path));
        })
        .map_err(|e| tracing::warn!(error = %e, "녹화한 파일의 길이를 읽을 스레드를 띄우지 못했다"))
        .ok()?;
    match tokio::time::timeout(LENGTH_TIMEOUT, read).await {
        Ok(Ok(Ok(secs))) => secs,
        Ok(Ok(Err(e))) => {
            tracing::warn!(kind = ?e.kind(), "녹화한 파일의 길이를 읽지 못했다");
            None
        }
        Ok(Err(_)) | Err(_) => {
            tracing::warn!("녹화한 파일의 길이를 제한 시간 안에 읽지 못했다");
            None
        }
    }
}

/// 코어를 부르기 전에 할 일.
struct Before {
    /// "처음부터": `.part`를 지운다
    discard: bool,
    /// 새 녹화: 주인 기록의 저장을 확인한다
    confirm: Option<Flusher<JobsFile>>,
    /// "처음부터"인 채팅 작업의 영상 번호: 받다 만 채팅 파일도 지운다
    chat_video: Option<u64>,
    /// 예약이 풀려 시작하는 작업: 받기 전에 다시 하는 판정(f7 DC-F7.14)
    admit: Option<StartCheck>,
}

/// 작업 태스크 본체.
async fn run_download<B: Backend>(
    inner: Arc<Inner<B>>,
    id: JobId,
    run: u64,
    req: DownloadRequest,
    Before {
        discard,
        confirm,
        chat_video,
        admit,
    }: Before,
    cancel: CancellationToken,
    client: Arc<B>,
) -> End {
    // 시작 판정이 방금 조회한 결과: 이 태스크 안 메모리로만 받기에 넘긴다(app.md 구현 중 변경 192)
    let mut prefetched = None;
    if let Some(check) = admit {
        // 판정은 `.part`를 건드리기 전에 한다: 거부된 시작이 받은 부분을 지우지 않게(일반 실패 행, DC-F7.14)
        let verdict = tokio::select! {
            biased;
            _ = cancel.cancelled() => return End::Cancelled,
            v = check(req.content.clone()) => v,
        };
        match verdict {
            Ok(r) => prefetched = r,
            Err(e) => return End::Failed(e),
        }
    }
    if let Some(flusher) = confirm {
        // 주인 기록이 디스크에 닿기 전에 녹화하면, 저장이 실패한 채 앱이 꺼졌을 때 남의 것도 내 것도 아닌 `.part`가
        // 남는다(저장·삭제 모두 막힌다). 저장을 확인한 뒤에만 녹화를 시작한다(Codex PR #113 ③)
        let wait = tokio::task::spawn_blocking(move || flusher.flush_checked());
        let saved = tokio::select! {
            biased;
            _ = cancel.cancelled() => return End::Cancelled,
            r = wait => r,
        };
        match saved {
            Ok(Ok(())) => inner.confirm_saved(id, run),
            Ok(Err(e)) => return End::Failed(e),
            Err(e) => {
                return End::Failed(AppError::internal(format!(
                    "작업 목록 저장을 확인하지 못했습니다: {e}"
                )));
            }
        }
    }
    if discard {
        if cancel.is_cancelled() {
            return End::Cancelled;
        }
        if let Err(e) = discard_partial(&req.output, &req.owner()) {
            return End::Error(e);
        }
        // 채팅 파일을 지우지 못해도 영상은 받는다(채팅은 처음부터 받을 때 코어가 `.part`를 다시 비운다)
        if let Some(no) = chat_video
            && let Err(e) = discard_chat_partial(&req.output, no)
        {
            tracing::warn!(error = %e, job = id.0, "받다 만 채팅 파일을 지우지 못했다");
        }
        inner.discarded(id, run);
    }
    let live = matches!(req.content, ContentRef::Live { .. });
    let cb = Arc::clone(&inner);
    let on_progress = move |p: Progress| cb.on_progress(id, run, &p);
    let outcome = match prefetched {
        Some(resolved) => {
            client
                .download_resolved(req, resolved, cancel, &on_progress)
                .await
        }
        None => client.download(req, cancel, &on_progress).await,
    };
    if live
        && let Ok(DownloadOutcome::Completed { path, .. }) = &outcome
        && let Some(secs) = recorded_length(path.clone()).await
    {
        inner.note_recorded_length(id, run, secs);
    }
    match outcome {
        Ok(o) => End::Done(o),
        Err(Error::Cancelled) => End::Cancelled,
        Err(e) => End::Error(e),
    }
}
