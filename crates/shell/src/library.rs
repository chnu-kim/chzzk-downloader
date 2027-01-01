//! 받은 기록(`{app_data_dir}/library.json`, docs/design/features/channel-library.md §5.1).
//!
//! - **파일 하나에 기록 하나**다. 작업 목록(`jobs.json`)은 지금 할 일과 최근 끝난 일이라 사용자가 비우고 오래된 것부터
//!   사라지지만(`MAX_FINISHED`), 이 기록은 사용자가 지울 때만 없어진다. 개수 상한은 없다.
//! - **쓰는 때**: 매니저가 작업을 `Completed`로 바꾼 직후(`add`). 화면 구독(`EventSink`)과 상관없다.
//! - **쓰기 순서**: `jobs.json`은 이 파일의 밀린 쓰기가 끝난 뒤에 쓴다(`DownloadManager::open_at`). 그래서 목록에서 빠진
//!   완료 작업은 언제 앱이 꺼져도 이 파일에 이미 있고, 목록에만 있는 완료 작업은 다음 시작의 `fill`이 옮긴다.
//!   이 파일을 쓰지 못했으면 빠진 완료 작업을 `jobs.json`의 `unrecorded`에 남겨 역시 다음 시작의 `fill`이 옮긴다.
//! - **같은 파일을 다시 받으면**: 같은 영상·같은 구간이면 새 기록이 옛 기록을 대신한다. 다른 영상이 덮어썼으면 옛 기록은
//!   `replaced`로 남긴다(그 경로의 파일은 이제 다른 영상이다. `JobRecord::output_replaced`와 같은 규칙).
//! - **깨진 파일**: 원본을 `library.json.bad-{unix_ts}`로 남기고 읽을 수 있는 기록만 이어 쓴다. 뒤 버전이 만든 파일은
//!   고치지 않는다(메모리에서만 쓴다, [`Health::ReadOnly`]).
//! - **읽지 못한 파일**([`Health::Unreadable`]): 고치지 않고, 목록을 부를 때와 쓰기를 기다릴 때 다시 연다. 다시 열리면 그
//!   사이의 완료를 합친다.
//! - **지울 것으로 표시**(`hold`): 메모리에만 있다. 되돌리거나(`undo`), `App`이 확정한다(`commit`, 늦어도 앱을 끌 때).
//! - **무엇이 남았는지는 이 파일 하나가 정한다.** 지운 기록은 [`Removed`]로 남겨, `jobs.json`에 그 완료가 남아 있어도
//!   `fill`이 되살리지 않는다. 지우기는 이 파일의 쓰기 한 번으로 확정된다.
//! - **지우기와 다시 잇기**(`edit`)는 한 번에 하나씩, 저장된 뒤에만 메모리에 적용한다. 그 사이의 완료는 메모리에만 적고
//!   결과가 나온 뒤에 쓴다: 확정되지 않은 변경이 다른 저장에 섞이지 않는다.
//! - **알림**: 기록이 바뀌면 관찰자를 잠금 밖에서 부른다([`Library::set_observer`]).

use std::collections::{HashMap, HashSet};
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};

use chzzk_core::fsutil::{atomic_write, map_io_error, rename_with_retry};
use chzzk_core::mpd::AUDIO_QUALITY_ID;
use chzzk_core::{ContentRef, Error, PlaybackKind, TimeRange};
use serde::{Deserialize, Serialize};

use crate::dto::{JobStatus, LiveEndDto};
use crate::error::AppError;
use crate::jobs::{JobRecord, WriteFn, unique_sibling};
use crate::manager::output_key;
use crate::writer::Writer;

/// 받은 기록 파일 이름.
pub const LIBRARY_FILE: &str = "library.json";

/// 받은 기록 형식 버전. 옛 앱이 읽어 다시 쓰면 잃는 값을 더할 때 올린다(옛 앱은 뒤 버전 파일을 고치지 않는다).
/// 2: `Origin::Linked`, `linkedVideo`, `rangeUnknown`. 1은 그대로 읽고 다음에 쓸 때 2가 된다.
pub const LIBRARY_VERSION: u32 = 2;

/// 파일이 어떻게 생겼는가.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    /// 올라온 영상·클립을 받았다
    Downloaded,
    /// 생방송을 녹화했다
    Recorded,
    /// 폴더에서 찾았다. 만든 작업을 모른다(`job_id`가 0)
    Linked,
}

/// 녹화에만 있는 정보. 옛 녹화는 모르는 값이 `None`이다.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LiveInfo {
    /// 방송 번호
    pub live_id: Option<u64>,
    /// 첫 영상 조각을 받은 시각(unix 초)
    pub started_at: Option<u64>,
    /// 끝난 이유와 놓친 조각 수
    #[serde(deserialize_with = "crate::jobs::lenient_live_end")]
    pub end: Option<LiveEndDto>,
}

/// 받은 파일 하나의 기록. `Debug`는 제목·채널·경로를 찍지 않는다.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryRecord {
    pub id: u64,
    /// 이 파일을 만든 작업의 번호. `finished_at`과 함께 같은 완료를 두 번 적지 않는 열쇠다. 폴더에서 찾은 기록은 0
    pub job_id: u64,
    pub content: ContentRef,
    #[serde(default)]
    pub channel_id: Option<String>,
    pub channel_name: String,
    pub title: String,
    pub playback_kind: PlaybackKind,
    /// 방송 시작 시각(받은 문자열 그대로)
    #[serde(default)]
    pub broadcast_at: Option<String>,
    /// 영상이 올라온 시각(받은 문자열 그대로)
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub duration_secs: Option<f64>,
    pub quality_label: String,
    /// 소리만 받았다
    #[serde(default)]
    pub audio_only: bool,
    /// 없으면 전체
    #[serde(default)]
    pub range: Option<TimeRange>,
    #[serde(deserialize_with = "crate::jobs::native_path")]
    pub output: PathBuf,
    #[serde(default)]
    pub bytes: Option<u64>,
    /// unix 초
    pub finished_at: u64,
    pub origin: Origin,
    #[serde(default)]
    pub live: Option<LiveInfo>,
    /// 그 경로의 파일이 다른 영상으로 바뀌었다
    #[serde(default)]
    pub replaced: bool,
    /// 같은 방송으로 이은 영상 번호
    #[serde(default)]
    pub linked_video: Option<u64>,
    /// 일부인지 전체인지, 일부면 어디인지 모른다
    #[serde(default)]
    pub range_unknown: bool,
    /// 다시 잇기 전의 자리들. 그 자리에 남은 더 이른 완료 작업도 이 기록이 대신한다([`LibraryRecord::was_at`])
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub earlier: Vec<PathBuf>,
}

impl fmt::Debug for LibraryRecord {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("LibraryRecord")
            .field("id", &self.id)
            .field("job_id", &self.job_id)
            .field("origin", &self.origin)
            .field("finished_at", &self.finished_at)
            .field("replaced", &self.replaced)
            .finish_non_exhaustive()
    }
}

impl LibraryRecord {
    /// 완료한 작업의 기록. 완료가 아니면 `None`. `id`는 넣을 때 정한다.
    fn from_job(j: &JobRecord) -> Option<Self> {
        if j.status != JobStatus::Completed {
            return None;
        }
        let live = matches!(j.content, ContentRef::Live { .. });
        Some(LibraryRecord {
            id: 0,
            job_id: j.id.0,
            content: j.content.clone(),
            channel_id: j.channel_id.clone(),
            channel_name: j.channel_name.clone(),
            title: j.title.clone(),
            playback_kind: j.expected_kind,
            broadcast_at: j.facts.live_open_date.clone(),
            published_at: j.facts.publish_date.clone(),
            duration_secs: j.facts.duration_secs,
            quality_label: j.quality_label.clone(),
            audio_only: j.quality_id == AUDIO_QUALITY_ID,
            range: j.range,
            output: j.output.clone(),
            bytes: j.final_bytes,
            finished_at: j.finished_at.unwrap_or(j.created_at),
            origin: if live {
                Origin::Recorded
            } else {
                Origin::Downloaded
            },
            live: live.then_some(LiveInfo {
                live_id: j.facts.live_id,
                started_at: j.recording_started_at,
                end: j.live_end,
            }),
            replaced: j.output_replaced,
            linked_video: None,
            range_unknown: false,
            earlier: Vec::new(),
        })
    }

    /// 같은 것을 받은 파일인가: 같은 영상·같은 구간. 녹화는 번호가 채널뿐이라 늘 서로 다른 것으로 본다.
    /// 구간을 모르면 같다고 하지 않는다
    pub fn same_content(&self, content: &ContentRef, range: Option<TimeRange>) -> bool {
        !matches!(self.content, ContentRef::Live { .. })
            && !self.range_unknown
            && self.content == *content
            && self.range == range
    }

    /// 다시 잇기 전에 `output`에 있었고, `finished_at`에 끝난 완료가 이 기록보다 늦지 않은가. 내용이 같으면(`same_content`)
    /// 이 기록이 이미 대신한 완료다. 늦은 완료는 그 자리에 새로 받은 다른 파일이다
    pub(crate) fn was_at(&self, output: &Path, finished_at: u64) -> bool {
        let key = output_key(output);
        finished_at <= self.finished_at && self.earlier.iter().any(|p| output_key(p) == key)
    }
}

impl LibraryRecord {
    /// 폴더에서 찾은 이 기록이 `new`와 같은 것을 가리키는가. 찾은 기록의 구간은 이름에서 읽어 초까지만 맞고, 모를 수도 있다
    fn found_as(&self, new: &LibraryRecord) -> bool {
        let secs =
            |r: Option<TimeRange>| r.map(|r| (r.start_ms / 1000, r.end_ms.map(|e| e / 1000)));
        self.origin == Origin::Linked
            && !matches!(self.content, ContentRef::Live { .. })
            && self.content == new.content
            && (self.range_unknown || secs(self.range) == secs(new.range))
    }
}

type Records = Vec<Arc<LibraryRecord>>;

/// 지운 기록이 맡고 있던 완료들. 작업 목록에 남은 그 완료가 다음 시작에 기록으로 돌아오지 않게 한다. 그런 완료가 작업 목록에서
/// 모두 빠지면 다음 시작이 버린다(`fill`).
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Removed {
    job_id: u64,
    finished_at: u64,
    content: ContentRef,
    #[serde(default)]
    range: Option<TimeRange>,
    /// 기록이 있던 자리 모두. 번호로만 가리는 기록(녹화, 구간을 모르는 것)은 비었다
    #[serde(default)]
    places: Vec<PathBuf>,
}

impl Removed {
    fn of(r: &LibraryRecord) -> Self {
        let by_place = r.same_content(&r.content, r.range);
        let places = std::iter::once(&r.output).chain(&r.earlier);
        Removed {
            job_id: r.job_id,
            finished_at: r.finished_at,
            content: r.content.clone(),
            range: r.range,
            places: places.filter(|_| by_place).cloned().collect(),
        }
    }

    /// 지운 기록의 완료이거나, 같은 자리에 같은 것을 받은 더 이른 완료인가. 지운 뒤 다시 받은 것은 새 기록이다
    fn covers(&self, new: &LibraryRecord) -> bool {
        let at = (new.finished_at, new.job_id);
        let mine = (self.finished_at, self.job_id);
        let key = output_key(&new.output);
        at == mine
            || (at < mine
                && new.same_content(&self.content, self.range)
                && self.places.iter().any(|p| output_key(p) == key))
    }
}

/// 쓰기 스레드에 넘기는 값. 기록은 `Arc`라 많아도 목록을 뜨는 값이 싸고, 바이트로 만드는 일은 그 스레드가 한다
struct Snapshot {
    next_id: u64,
    records: Records,
    removed: Vec<Removed>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileOut<'a> {
    v: u32,
    next_id: u64,
    records: Vec<&'a LibraryRecord>,
    #[serde(skip_serializing_if = "<[_]>::is_empty")]
    removed: &'a [Removed],
}

/// 받은 기록 파일의 상태.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Health {
    Ok,
    /// 읽었지만 고치지 않는다: 뒤 버전 파일이거나, 일부가 깨졌는데 원본을 따로 남기지 못했다
    ReadOnly,
    /// 파일이 있는데 읽지 못했다. 지금 기록은 전부가 아니다
    Unreadable,
}

#[derive(Clone)]
struct State {
    next_id: u64,
    records: Records,
    removed: Vec<Removed>,
    health: Health,
    /// 지울 것으로 표시한 기록
    held: HashSet<u64>,
    /// [`Library::edit`]이 저장을 기다린다. 그동안 다른 변경은 쓰지 않고 `dirty`로 남긴다
    editing: bool,
    dirty: bool,
}

/// 파일 읽기. 시험이 바꾼다.
pub type ReadFn = Arc<dyn Fn(&Path) -> std::io::Result<Vec<u8>> + Send + Sync>;

/// 기록이 바뀔 때 부르는 것. 잠금 밖에서 부르므로 `Library`를 다시 불러도 된다.
pub type ChangedFn = Arc<dyn Fn() + Send + Sync>;

struct Inner {
    path: PathBuf,
    read: ReadFn,
    state: Mutex<State>,
    /// [`Health::Ok`]일 때만 쓴다
    writer: Writer<Snapshot>,
    /// [`Library::reopen`]은 한 번에 하나만 한다
    reopening: Mutex<()>,
    /// [`Library::edit`]은 한 번에 하나만 하고, 쓰기를 기다리는 쪽은 그것이 끝난 뒤에 기다린다. 디스크를 기다리는 동안
    /// 쥐므로 `state`나 매니저의 잠금 안에서 잡지 않는다
    edits: Mutex<()>,
    observer: OnceLock<ChangedFn>,
}

/// 기록의 파일을 새 자리로([`Library::apply`]).
#[derive(Clone)]
pub(crate) struct Relink {
    pub id: u64,
    pub output: PathBuf,
    pub bytes: u64,
    /// 앱이 찾아 잇는 것이면 파일을 볼 때의 자리와 `replaced`. 그 사이 바뀌었으면 잇지 않는다. 사용자가 고른 것은 `None`
    pub seen: Option<(PathBuf, bool)>,
}

/// [`Library::apply`]이 실제로 한 일.
#[derive(Default)]
pub(crate) struct Applied {
    /// 이은 기록의 번호
    pub relinked: Vec<u64>,
    /// 새로 더한 수
    pub added: u32,
}

/// 받은 기록 보관함. 복제하면 같은 것을 가리킨다.
#[derive(Clone)]
pub struct Library {
    inner: Arc<Inner>,
}

impl fmt::Debug for Library {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let st = self.lock();
        f.debug_struct("Library")
            .field("records", &st.records.len())
            .field("health", &st.health)
            .finish()
    }
}

impl Library {
    /// `{data_dir}/library.json`을 연다. 어떤 파일이어도 실패하지 않는다(받기를 막지 않는다).
    pub fn open(data_dir: &Path) -> Self {
        Self::open_with_write(data_dir, Arc::new(atomic_write))
    }

    /// `open`과 같고 마지막 파일 쓰기를 `write`로 바꾼다. 테스트용.
    #[doc(hidden)]
    pub fn open_with_write(data_dir: &Path, write: WriteFn) -> Self {
        Self::open_with_io(data_dir, Arc::new(|p| std::fs::read(p)), write)
    }

    /// `open`과 같고 파일 읽기와 쓰기를 바꾼다. 테스트용.
    #[doc(hidden)]
    pub fn open_with_io(data_dir: &Path, read: ReadFn, write: WriteFn) -> Self {
        let path = data_dir.join(LIBRARY_FILE);
        let Loaded {
            next_id,
            records,
            removed,
            health,
        } = load(&path, &read);
        let writer = {
            let path = path.clone();
            Writer::spawn("library-writer", "받은 기록", move |s: Snapshot| {
                write_file(&path, &s, &write)
            })
        };
        Library {
            inner: Arc::new(Inner {
                path,
                read,
                state: Mutex::new(State {
                    next_id,
                    records,
                    removed,
                    health,
                    held: HashSet::new(),
                    editing: false,
                    dirty: false,
                }),
                writer,
                reopening: Mutex::new(()),
                edits: Mutex::new(()),
                observer: OnceLock::new(),
            }),
        }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.inner
            .state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// 기록이 바뀔 때 부를 것을 정한다. 한 번만 정할 수 있다.
    pub fn set_observer(&self, f: ChangedFn) {
        let _ = self.inner.observer.set(f);
    }

    /// 관찰자를 부른다. 이 모듈이나 매니저의 잠금을 쥔 채 부르지 않는다.
    pub(crate) fn notify(&self) {
        if let Some(f) = self.inner.observer.get() {
            f();
        }
    }

    pub fn health(&self) -> Health {
        self.lock().health
    }

    /// 기록을 고칠 수 없으면 `settings` 오류. 저장되지 않을 일을 된 것처럼 보이지 않으려고 먼저 본다.
    pub fn require_writable(&self) -> Result<(), AppError> {
        match self.health() {
            Health::Ok => Ok(()),
            Health::ReadOnly => Err(AppError::library_unavailable(
                "받은 기록 파일을 고칠 수 없습니다",
            )),
            Health::Unreadable => Err(unreadable()),
        }
    }

    /// 지금 기록 전부(적은 순서). 지울 것으로 표시한 것도 든다.
    pub fn records(&self) -> Vec<Arc<LibraryRecord>> {
        self.lock().records.clone()
    }

    /// 사용자에게 보이는 기록: 지울 것으로 표시한 것을 뺀다.
    pub fn visible(&self) -> Vec<Arc<LibraryRecord>> {
        let st = self.lock();
        st.records
            .iter()
            .filter(|r| !st.held.contains(&r.id))
            .cloned()
            .collect()
    }

    /// 번호로 찾은 보이는 기록.
    pub fn get(&self, id: u64) -> Option<Arc<LibraryRecord>> {
        let st = self.lock();
        let found = st.records.iter().find(|r| r.id == id)?;
        (!st.held.contains(&id)).then(|| found.clone())
    }

    /// 그 완료가 만든 보이는 기록. 메모리만 본다.
    pub fn of_completion(&self, job_id: u64, finished_at: u64) -> Option<Arc<LibraryRecord>> {
        let st = self.lock();
        st.records
            .iter()
            .find(|r| r.job_id == job_id && r.finished_at == finished_at)
            .filter(|r| !st.held.contains(&r.id))
            .cloned()
    }

    /// 보이는 기록. 파일을 읽지 못했으면 다시 열어 보고, 그래도 안 되면 `settings` 오류다. 막는 호출이다.
    pub fn list(&self) -> Result<Vec<Arc<LibraryRecord>>, AppError> {
        self.reopen();
        match self.health() {
            Health::Unreadable => Err(unreadable()),
            Health::Ok | Health::ReadOnly => Ok(self.visible()),
        }
    }

    /// 읽지 못한 파일을 다시 연다. 열리면 그동안 메모리에만 적은 완료를 합쳐 저장한다. 읽지 못한 상태가 아니면 아무것도
    /// 하지 않는다. 막는 호출이다.
    fn reopen(&self) {
        if self.health() != Health::Unreadable {
            return;
        }
        // 함께 열면 늦은 쪽이, 먼저 연 쪽이 새로 저장한 파일을 깨진 파일로 알고 옆으로 치울 수 있다
        let _one = self
            .inner
            .reopening
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if self.health() != Health::Unreadable {
            return;
        }
        let Loaded {
            next_id,
            records,
            removed,
            health,
        } = load(&self.inner.path, &self.inner.read);
        if health == Health::Unreadable {
            return;
        }
        {
            let mut st = self.lock();
            let pending = std::mem::replace(&mut st.records, records);
            st.removed = removed;
            st.next_id = next_id;
            st.health = health;
            tracing::info!(
                pending = pending.len(),
                "읽지 못했던 받은 기록을 다시 열었다"
            );
            let mut changed = false;
            for r in pending {
                changed |= st.insert(LibraryRecord::clone(&r));
            }
            if changed {
                self.submit(&mut st);
            }
        }
        self.notify();
    }

    /// 완료한 작업 하나를 적고, 바뀌었으면 `true`다. 매니저가 상태 잠금 안에서 부르므로 파일 쓰기를 기다리지 않고 관찰자도
    /// 부르지 않는다: 잠금을 놓은 뒤 부르는 쪽이 `notify`한다.
    #[must_use]
    pub(crate) fn add(&self, job: &JobRecord) -> bool {
        let Some(new) = LibraryRecord::from_job(job) else {
            return false;
        };
        let mut st = self.lock();
        let changed = st.record(new);
        if changed {
            self.submit(&mut st);
        }
        changed
    }

    /// 앱을 열 때 `jobs.json`에 든 완료를 모두 받아, 기록이 없는 것을 적는다(판올림 전의 완료 기록 포함). 완료가 아닌 것과
    /// 이미 적은 완료, 지운 기록의 완료는 건너뛴다. 남은 완료가 없는 [`Removed`]는 버린다.
    pub fn fill<'a>(&self, jobs: impl IntoIterator<Item = &'a JobRecord>) {
        let mut all: Vec<LibraryRecord> = jobs
            .into_iter()
            .filter_map(LibraryRecord::from_job)
            .collect();
        all.sort_by_key(|r| (r.finished_at, r.job_id));
        let mut changed = false;
        {
            let mut st = self.lock();
            let before = st.removed.len();
            st.removed.retain(|g| all.iter().any(|r| g.covers(r)));
            let dropped = st.removed.len() < before;
            for r in all {
                changed |= st.insert(r);
            }
            if changed || dropped {
                self.submit(&mut st);
            }
        }
        if changed {
            self.notify();
        }
    }

    /// 지울 것으로 표시한다. 목록에서만 빠지고 디스크는 그대로다. 없는 번호면 아무것도 하지 않는다.
    pub fn hold(&self, id: u64) -> Result<(), AppError> {
        self.require_writable()?;
        let changed = {
            let mut st = self.lock();
            // 저장을 기다리는 다시 잇기는 표시한 기록을 잇지 않는다. 이미 넘긴 저장을 바로잡게 한다
            st.dirty |= st.editing;
            st.records.iter().any(|r| r.id == id) && st.held.insert(id)
        };
        if changed {
            self.notify();
        }
        Ok(())
    }

    /// 표시를 푼다.
    pub fn undo(&self, id: u64) {
        let changed = {
            let mut st = self.lock();
            // 저장을 기다리는 다시 잇기의 사본에는 이 기록이 빠져 있을 수 있다
            st.dirty |= st.editing;
            st.held.remove(&id)
        };
        if changed {
            self.notify();
        }
    }

    /// 지울 것으로 표시한 기록의 번호.
    pub(crate) fn held(&self) -> Vec<u64> {
        self.lock().held.iter().copied().collect()
    }

    /// 기록을 지운다(파일은 그대로 둔다). 저장하지 못하면 지우지 않고 오류를 돌려준다([`Library::edit`]). 막는 호출이다.
    /// 이 기록의 완료가 작업 목록에 남아 있어도 되살아나지 않는다([`Removed`]).
    pub(crate) fn remove(&self, ids: &[u64]) -> Result<(), AppError> {
        self.edit(|st| {
            let (gone, kept): (Records, Records) =
                st.records.drain(..).partition(|r| ids.contains(&r.id));
            st.records = kept;
            st.removed.extend(gone.iter().map(|r| Removed::of(r)));
            st.held.retain(|id| !ids.contains(id));
            (!gone.is_empty()).then_some(())
        })?;
        Ok(())
    }

    /// 기록의 파일 자리를 바꾸고 폴더에서 찾은 기록을 더한다. 저장과 알림은 모두 합쳐 한 번이다. 저장하지 못하면 모두 그대로이고
    /// 오류다([`Library::edit`]). 막는 호출이다.
    ///
    /// 파일을 보고 온 사이 기록이 바뀌었을 수 있어 잠금 안에서 다시 본다: 지웠거나 지울 것으로 표시한 기록은 잇지 않고,
    /// 다른 기록이 이미 가진 경로는 잇지도 더하지도 않는다. 앱이 찾아 잇는 것(`Relink::seen`)은 그 사이 자리가 바뀐 기록도
    /// 그대로 둔다.
    pub(crate) fn apply(
        &self,
        relinks: &[Relink],
        new: Vec<LibraryRecord>,
    ) -> Result<Applied, AppError> {
        let done = self.edit(|st| {
            let mut done = Applied::default();
            let mut owners = Owners::of(&st.records);
            for l in relinks {
                if st.relink(l, &mut owners) {
                    done.relinked.push(l.id);
                }
            }
            for r in &new {
                done.added += u32::from(st.insert_linked(r.clone(), &mut owners));
            }
            (!done.relinked.is_empty() || done.added > 0).then_some(done)
        })?;
        Ok(done.unwrap_or_default())
    }

    /// 기록마다 `f`를 부르고 준 것으로 바꾼다. 바뀐 것이 있으면 한 번만 저장하고 알린다. 바뀐 수를 준다.
    pub(crate) fn revise(&self, f: impl Fn(&LibraryRecord) -> Option<LibraryRecord>) -> u32 {
        let mut changed = 0;
        {
            let mut st = self.lock();
            if st.health != Health::Ok {
                return 0;
            }
            for r in &mut st.records {
                if let Some(new) = f(r) {
                    *r = Arc::new(new);
                    changed += 1;
                }
            }
            if changed > 0 {
                self.submit(&mut st);
            }
        }
        if changed > 0 {
            self.notify();
        }
        changed
    }

    /// 지금까지 바뀐 기록의 쓰기 시도가 끝날 때까지 막는다(실패해도 돌아온다). 읽지 못한 파일이면 먼저 다시 열어 본다:
    /// 메모리에만 있는 완료가 작업 목록에서 먼저 빠지지 않게.
    pub fn flush(&self) {
        let _ = self.flush_checked();
    }

    /// `flush`처럼 기다리고, 지금 기록이 모두 디스크에 있는지 돌려준다. 앞선 저장이 실패했으면 다시 쓴다.
    /// 고치지 않는 파일(`Health::Ok`가 아님)이면 메모리에만 있는 것이라 늘 오류다.
    pub fn flush_checked(&self) -> Result<(), AppError> {
        self.reopen();
        let _one = self.edits();
        self.require_writable()?;
        {
            let mut st = self.lock();
            if self.inner.writer.failed() {
                self.submit(&mut st);
            }
        }
        self.inner.writer.flusher().flush_checked()
    }

    /// 지금 기록을 쓰기 스레드에 넘긴다. `edit`이 저장을 기다리는 동안에는 미뤄 두고, 끝나면 `edit`이 넘긴다.
    fn submit(&self, st: &mut State) {
        if st.editing {
            st.dirty = true;
        } else {
            self.write(st);
        }
    }

    fn write(&self, st: &State) {
        if st.health == Health::Ok {
            self.inner.writer.submit(Snapshot {
                next_id: st.next_id,
                records: st.records.clone(),
                removed: st.removed.clone(),
            });
        }
    }

    fn edits(&self) -> MutexGuard<'_, ()> {
        self.inner
            .edits
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// `change`를 사본에 해 보고, 바뀐 것이 있으면(`Some`) 저장한 뒤 지금 기록에 다시 한다. 저장하지 못하면 지금 기록은 바뀌지
    /// 않고 오류다. 되돌릴 것이 없으므로 그 사이의 완료와 엇갈리지 않는다. 저장까지 기다리는 막는 호출이다.
    ///
    /// `change`는 두 번 불린다. 그 사이 기록이 바뀌었을 수 있어 돌려주는 값은 두 번째 것이다.
    fn edit<T>(&self, change: impl Fn(&mut State) -> Option<T>) -> Result<Option<T>, AppError> {
        let done = {
            let _one = self.edits();
            self.require_writable()?;
            {
                let mut st = self.lock();
                let mut draft = st.clone();
                if change(&mut draft).is_none() {
                    return Ok(None);
                }
                self.write(&draft);
                st.editing = true;
                st.dirty = false;
            }
            // 다른 쓰기는 미뤄져 있어 이 답은 위에서 넘긴 것의 답이다
            let saved = self.inner.writer.flusher().flush_checked();
            let mut st = self.lock();
            st.editing = false;
            let done = saved.map(|()| change(&mut st));
            // 저장하지 못했으면 앞서 밀려난 쓰기가 있을 수 있어 지금 기록을 다시 넘긴다
            if st.dirty || done.is_err() {
                self.write(&st);
            }
            done?
        };
        self.notify();
        Ok(done)
    }
}

fn unreadable() -> AppError {
    AppError::library_unavailable("받은 기록 파일을 읽지 못했습니다")
}

fn next_id(records: &Records) -> u64 {
    records.iter().map(|r| r.id).max().unwrap_or(0) + 1
}

impl State {
    fn has(&self, new: &LibraryRecord) -> bool {
        self.records
            .iter()
            .any(|r| r.job_id == new.job_id && r.finished_at == new.finished_at)
    }

    /// 방금 끝난 완료를 적는다. PC 시계가 뒤로 갔을 수 있어 시각을 견주지 않는다: 늘 그 파일의 새 주인이다.
    fn record(&mut self, new: LibraryRecord) -> bool {
        if self.has(&new) {
            return false;
        }
        self.take_over(new);
        true
    }

    /// 목록에 남아 있던 완료를 적는다. 새로 적었으면 `true`.
    fn insert(&mut self, mut new: LibraryRecord) -> bool {
        if self.has(&new) {
            return false;
        }
        if self.removed.iter().any(|g| g.covers(&new)) {
            return false;
        }
        // 이 완료를 대신한 기록이 다른 자리로 이어졌다
        if self.records.iter().any(|r| {
            r.same_content(&new.content, new.range) && r.was_at(&new.output, new.finished_at)
        }) {
            return false;
        }
        let key = output_key(&new.output);
        let same_file = |r: &LibraryRecord| output_key(&r.output) == key;
        // 같은 파일의 더 늦은 기록이 이미 있다
        let mut later = self
            .records
            .iter()
            .filter(|r| r.finished_at > new.finished_at && same_file(r))
            .peekable();
        if later.peek().is_none() {
            drop(later);
            self.take_over(new);
            return true;
        }
        if later.any(|r| r.same_content(&new.content, new.range)) {
            return false;
        }
        new.replaced = true;
        self.push(new);
        true
    }

    /// 그 파일의 주인으로 적는다. 같은 영상의 앞선 기록은 이것이 대신하고, 다른 영상의 기록은 '바뀐 파일'이 된다.
    fn take_over(&mut self, mut new: LibraryRecord) {
        let key = output_key(&new.output);
        let same_file = |r: &LibraryRecord| output_key(&r.output) == key;
        // 대신한 기록이 맡던 옛 자리의 완료도 새 기록이 맡는다
        let mut earlier = Vec::new();
        let mut removed = Vec::new();
        self.records.retain(|r| {
            let over =
                same_file(r) && (r.same_content(&new.content, new.range) || r.found_as(&new));
            if over {
                earlier.extend_from_slice(&r.earlier);
                // 시계가 뒤로 갔다: 다음 시작에 그 완료가 더 늦은 것으로 보여 이 기록을 밀어내지 않게 한다
                if r.finished_at >= new.finished_at {
                    removed.push(Removed::of(r));
                }
            }
            !over
        });
        self.removed.append(&mut removed);
        new.earlier = distinct(earlier, &new.output);
        for r in &mut self.records {
            if !r.replaced && same_file(r) {
                Arc::make_mut(r).replaced = true;
            }
        }
        self.push(new);
    }

    fn push(&mut self, mut new: LibraryRecord) {
        new.id = self.next_id;
        self.next_id += 1;
        self.records.push(Arc::new(new));
    }

    /// 폴더에서 찾은 기록을 더한다. `job_id`가 모두 0이라 `insert`의 첫 검사를 타지 않고, 같은 경로만 막는다.
    fn insert_linked(&mut self, new: LibraryRecord, owners: &mut Owners) -> bool {
        debug_assert_eq!((new.origin, new.job_id), (Origin::Linked, 0));
        let key = output_key(&new.output);
        if owners.others(&key, None) {
            return false;
        }
        owners.0.entry(key).or_default().push(self.next_id);
        self.push(new);
        true
    }

    /// 이었으면 `true`.
    fn relink(&mut self, l: &Relink, owners: &mut Owners) -> bool {
        let key = output_key(&l.output);
        if self.held.contains(&l.id) || owners.others(&key, Some(l.id)) {
            return false;
        }
        let Some(r) = self.records.iter_mut().find(|r| r.id == l.id) else {
            return false;
        };
        if let Some((output, replaced)) = &l.seen
            && (r.output != *output || r.replaced != *replaced)
        {
            return false;
        }
        let r = Arc::make_mut(r);
        let old = std::mem::replace(&mut r.output, l.output.clone());
        if let Some(ids) = owners.0.get_mut(&output_key(&old)) {
            ids.retain(|id| *id != l.id);
        }
        owners.0.entry(key).or_default().push(l.id);
        r.earlier.push(old);
        r.earlier = distinct(std::mem::take(&mut r.earlier), &r.output);
        r.bytes = Some(l.bytes);
        r.replaced = false;
        true
    }
}

/// 파일마다 주인인 기록의 번호. 다른 영상으로 바뀐 기록은 그 파일의 주인이 아니다. 여럿을 잇거나 더할 때 한 번만 만든다:
/// 파일마다 모든 기록의 경로를 견주면 상한만큼 찾았을 때 수십 초가 걸린다.
struct Owners(HashMap<String, Vec<u64>>);

impl Owners {
    fn of(records: &Records) -> Self {
        let mut all: HashMap<String, Vec<u64>> = HashMap::new();
        for r in records.iter().filter(|r| !r.replaced) {
            all.entry(output_key(&r.output)).or_default().push(r.id);
        }
        Self(all)
    }

    /// `except` 말고 이 파일을 가진 기록이 있는가.
    fn others(&self, key: &str, except: Option<u64>) -> bool {
        self.0
            .get(key)
            .is_some_and(|ids| ids.iter().any(|id| Some(*id) != except))
    }
}

/// 겹치는 자리와 지금 자리를 뺀 옛 자리들.
fn distinct(mut earlier: Vec<PathBuf>, now: &Path) -> Vec<PathBuf> {
    let mut seen = HashSet::from([output_key(now)]);
    earlier.retain(|p| seen.insert(output_key(p)));
    earlier
}

fn write_file(path: &Path, s: &Snapshot, write: &WriteFn) -> Result<(), Error> {
    let file = FileOut {
        v: LIBRARY_VERSION,
        next_id: s.next_id,
        records: s.records.iter().map(Arc::as_ref).collect(),
        removed: &s.removed,
    };
    let bytes = serde_json::to_vec_pretty(&file)
        .map_err(|e| Error::Settings(format!("받은 기록 직렬화 실패: {e}")))?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| map_io_error("create dir", dir, e))?;
    }
    write(path, &bytes)
}

struct Loaded {
    /// 다음 기록의 번호. 지운 기록의 번호를 다시 쓰면 그 번호로 남은 그림이 다른 영상에 붙는다
    next_id: u64,
    records: Records,
    removed: Vec<Removed>,
    health: Health,
}

fn load(path: &Path, read: &ReadFn) -> Loaded {
    let empty = |health| Loaded {
        next_id: 1,
        records: Vec::new(),
        removed: Vec::new(),
        health,
    };
    let bytes = match read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return empty(Health::Ok),
        Err(e) => {
            tracing::warn!(error = %e, "받은 기록을 읽지 못해 이번에는 고치지 않는다");
            return empty(Health::Unreadable);
        }
    };
    let parsed = serde_json::from_slice::<serde_json::Value>(&bytes)
        .ok()
        .and_then(|v| {
            let version = v.get("v")?.as_u64()?;
            let records = v.get("records")?.as_array()?.clone();
            let removed = v.get("removed").and_then(|r| r.as_array()).cloned();
            let next = v.get("nextId").and_then(|n| n.as_u64()).unwrap_or(0);
            Some((version, records, removed.unwrap_or_default(), next))
        });
    let Some((version, raw, removed, saved_next)) = parsed else {
        let bad = unique_sibling(path, ".bad-");
        let moved = rename_with_retry(path, &bad);
        tracing::warn!(
            moved = moved.is_ok(),
            "깨진 받은 기록을 옮기고 새로 시작한다"
        );
        return empty(if moved.is_ok() {
            Health::Ok
        } else {
            Health::Unreadable
        });
    };
    let total = raw.len();
    let records: Records = raw
        .into_iter()
        .filter_map(|r| serde_json::from_value(r).ok().map(Arc::new))
        .collect();
    let lost = total - records.len();
    let health = if version > u64::from(LIBRARY_VERSION) {
        tracing::warn!(version, "뒤 버전의 받은 기록이라 고치지 않는다");
        Health::ReadOnly
    } else if lost > 0 {
        // 읽지 못한 기록만 버리되 원본을 남긴다. 남기지 못하면 덮어쓰지 않는다
        let kept = std::fs::copy(path, unique_sibling(path, ".bad-")).is_ok();
        tracing::warn!(lost, kept, "읽지 못한 받은 기록이 있어 원본을 따로 남긴다");
        if kept { Health::Ok } else { Health::ReadOnly }
    } else {
        Health::Ok
    };
    Loaded {
        next_id: next_id(&records).max(saved_next),
        records,
        removed: removed
            .into_iter()
            .filter_map(|r| serde_json::from_value(r).ok())
            .collect(),
        health,
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{Receiver, Sender, channel};

    use super::*;

    fn found(output: &str) -> LibraryRecord {
        LibraryRecord {
            id: 0,
            job_id: 0,
            content: ContentRef::Video { video_no: 1 },
            channel_id: None,
            channel_name: String::new(),
            title: String::new(),
            playback_kind: PlaybackKind::Progressive,
            broadcast_at: None,
            published_at: None,
            duration_secs: None,
            quality_label: String::new(),
            audio_only: false,
            range: None,
            output: output.into(),
            bytes: Some(1),
            finished_at: 1,
            origin: Origin::Linked,
            live: None,
            replaced: false,
            linked_video: None,
            range_unknown: false,
            earlier: Vec::new(),
        }
    }

    /// 파일을 보고 온 사이 기록이 바뀐 경우: 잠금 안에서 다시 보고 지운 것·남의 자리는 건드리지 않는다.
    #[test]
    fn apply_judges_again_under_the_lock() {
        let dir = tempfile::tempdir().unwrap();
        let l = Library::open(dir.path());
        let done = l
            .apply(&[], vec![found("a"), found("b"), found("a"), found("c")])
            .unwrap();
        assert_eq!(done.added, 3, "같은 자리는 한 번");
        l.hold(3).unwrap();
        let to = |id, output: &str| Relink {
            id,
            output: output.into(),
            bytes: 2,
            seen: None,
        };
        let done = l
            .apply(
                &[to(1, "b"), to(3, "x"), to(9, "y"), to(2, "z")],
                vec![found("z"), found("a")],
            )
            .unwrap();
        assert_eq!((done.relinked, done.added), (vec![2], 0));
        let outputs: Vec<_> = l.records().iter().map(|r| r.output.clone()).collect();
        assert_eq!(outputs, ["a", "z", "c"].map(PathBuf::from));
        assert_eq!(l.records()[1].bytes, Some(2));

        let auto = |output: &str, seen: (&str, bool)| Relink {
            seen: Some((seen.0.into(), seen.1)),
            ..to(2, output)
        };
        for stale in [auto("n", ("b", false)), auto("n", ("z", true))] {
            assert!(l.apply(&[stale], vec![]).unwrap().relinked.is_empty());
        }
        assert_eq!(l.records()[1].output, PathBuf::from("z"));
        let done = l.apply(&[auto("n", ("z", false))], vec![]).unwrap();
        assert_eq!(done.relinked, [2]);
    }

    /// 저장이 실패하는 동안 `during`을 하고 `act`의 결과를 준다. 저장은 `during`이 끝난 뒤에 실패한다.
    fn fail_while<T: Send>(
        l: &Library,
        gate: &Gate,
        act: impl FnOnce() -> T + Send,
        during: impl FnOnce(),
    ) -> T {
        save_while(l, gate, false, act, during)
    }

    /// `fail_while`과 같고 저장의 결과를 `ok`로 정한다.
    fn save_while<T: Send>(
        l: &Library,
        gate: &Gate,
        ok: bool,
        act: impl FnOnce() -> T + Send,
        during: impl FnOnce(),
    ) -> T {
        gate.failing.store(true, Ordering::SeqCst);
        std::thread::scope(|s| {
            let t = s.spawn(act);
            gate.started.lock().unwrap().recv().unwrap();
            during();
            gate.failing_done.lock().unwrap().send(ok).unwrap();
            let out = t.join().unwrap();
            l.flush();
            out
        })
    }

    struct Gate {
        failing: AtomicBool,
        started: Mutex<Receiver<()>>,
        failing_done: Mutex<Sender<bool>>,
    }

    /// 쓰기 하나를 붙잡아 두고 그 결과를 정하는 받은 기록.
    fn gated(dir: &Path) -> (Library, Arc<Gate>) {
        let ((tx, started), (failing_done, go)) = (channel(), channel());
        let gate = Arc::new(Gate {
            failing: AtomicBool::new(false),
            started: Mutex::new(started),
            failing_done: Mutex::new(failing_done),
        });
        let (g, io) = (Arc::clone(&gate), Mutex::new((tx, go)));
        let l = Library::open_with_write(
            dir,
            Arc::new(move |p, b| {
                if !g.failing.swap(false, Ordering::SeqCst) {
                    return atomic_write(p, b);
                }
                let io = io.lock().unwrap();
                io.0.send(()).unwrap();
                if io.1.recv().unwrap() {
                    return atomic_write(p, b);
                }
                Err(Error::DiskFull { path: p.into() })
            }),
        );
        (l, gate)
    }

    /// 영상 `no`를 `output`에 받은 완료.
    fn done(l: &Library, job_id: u64, no: u64, output: &str) {
        let r = LibraryRecord {
            job_id,
            content: ContentRef::Video { video_no: no },
            finished_at: 10 + job_id,
            origin: Origin::Downloaded,
            ..found(output)
        };
        let mut st = l.lock();
        assert!(st.insert(r));
        l.submit(&mut st);
    }

    fn shape(l: &Library) -> Vec<(u64, String, bool)> {
        l.records()
            .iter()
            .map(|r| {
                (
                    r.job_id,
                    r.output.to_string_lossy().into_owned(),
                    r.replaced,
                )
            })
            .collect()
    }

    /// 지우기를 저장하지 못하는 사이 같은 자리에 새로 받았다. 같은 영상이면 새 기록만, 다른 영상이면 옛 기록이 바뀐
    /// 파일로 남는다.
    #[test]
    fn failed_remove_gives_way_to_a_new_download() {
        let a = || "a".to_string();
        for (no, want) in [
            (1, vec![(2, a(), false)]),
            (9, vec![(1, a(), true), (2, a(), false)]),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let (l, gate) = gated(dir.path());
            done(&l, 1, 1, "a");
            l.flush();
            fail_while(&l, &gate, || l.remove(&[1]), || done(&l, 2, no, "a")).unwrap_err();
            assert_eq!(shape(&l), want);
            assert_eq!(shape(&Library::open(dir.path())), want);
        }
    }

    /// 저장되지 않은 지우기는 다른 완료의 저장에 섞이지 않는다: 언제 꺼져도 디스크에는 오류를 돌려준 기록이 남아 있다.
    #[test]
    fn an_unsaved_removal_never_reaches_the_disk() {
        let dir = tempfile::tempdir().unwrap();
        let (l, gate) = gated(dir.path());
        done(&l, 1, 1, "a");
        l.flush();
        gate.failing.store(true, Ordering::SeqCst);
        std::thread::scope(|s| {
            let t = s.spawn(|| l.remove(&[1]));
            gate.started.lock().unwrap().recv().unwrap();
            done(&l, 2, 2, "b");
            // 지우는 쪽이 실패를 처리하기 전에 다음 쓰기가 끝나는 순서를 만든다
            let st = l.lock();
            gate.failing_done.lock().unwrap().send(false).unwrap();
            for _ in 0..30 {
                std::thread::sleep(std::time::Duration::from_millis(10));
                let on_disk = Library::open(dir.path());
                assert_eq!(on_disk.records()[0].job_id, 1);
            }
            drop(st);
            t.join().unwrap().unwrap_err();
        });
        l.flush();
        let want = [(1, "a".to_string(), false), (2, "b".to_string(), false)];
        assert_eq!(shape(&l), want);
        assert_eq!(shape(&Library::open(dir.path())), want);
    }

    /// 잇기를 저장하지 못했으면 잇지 않은 것이다. 그 사이 옛 자리에 새로 받은 것과, 사용자가 지우거나 다시 옮긴 것은 지킨다.
    #[test]
    fn failed_relink_keeps_what_changed_meanwhile() {
        let to = |output: &str| Relink {
            id: 1,
            output: output.into(),
            bytes: 2,
            seen: None,
        };
        type Case = (fn(&Library), &'static [(u64, &'static str, bool)]);
        let cases: [Case; 5] = [
            (|_| {}, &[(1, "a", false)]),
            (|l| done(l, 2, 1, "a"), &[(2, "a", false)]),
            (|l| done(l, 2, 9, "a"), &[(1, "a", true), (2, "a", false)]),
            (
                |l| {
                    l.lock().records.retain(|r| r.id != 1);
                },
                &[],
            ),
            (
                |l| {
                    let c = Relink {
                        id: 1,
                        output: "c".into(),
                        bytes: 3,
                        seen: None,
                    };
                    {
                        let mut st = l.lock();
                        let mut owners = Owners::of(&st.records);
                        assert!(st.relink(&c, &mut owners));
                    }
                },
                &[(1, "c", false)],
            ),
        ];
        for (during, want) in cases {
            let dir = tempfile::tempdir().unwrap();
            let (l, gate) = gated(dir.path());
            done(&l, 1, 1, "a");
            l.flush();
            let act = || l.apply(&[to("b")], vec![found("n")]);
            assert!(fail_while(&l, &gate, act, || during(&l)).is_err());
            let want: Vec<_> = want.iter().map(|w| (w.0, w.1.to_string(), w.2)).collect();
            assert_eq!(shape(&l), want);
            assert_eq!(shape(&Library::open(dir.path())), want);
        }
    }

    /// 저장을 기다리는 사이 기록이 바뀌었으면 저장된 뒤 지금 기록에 맞춰 다시 판단하고, 디스크도 그것을 따른다.
    #[test]
    fn a_saved_change_is_judged_against_what_changed_meanwhile() {
        let relink = |l: &Library| {
            let to = Relink {
                id: 1,
                output: "b".into(),
                bytes: 2,
                seen: None,
            };
            l.apply(&[to], vec![]).unwrap().relinked.len()
        };
        let remove = |l: &Library| {
            l.remove(&[1]).unwrap();
            0
        };
        type Act = dyn Fn(&Library) -> usize + Sync;
        type Shape = &'static [(u64, &'static str, bool)];
        type Case<'a> = (&'a Act, fn(&Library), usize, Shape);
        let cases: [Case; 5] = [
            (&relink, |_| {}, 1, &[(1, "b", false)]),
            // 그 자리에 새로 받았다
            (
                &relink,
                |l| done(l, 2, 9, "b"),
                0,
                &[(1, "a", false), (2, "b", false)],
            ),
            (&relink, |l| l.hold(1).unwrap(), 0, &[(1, "a", false)]),
            (&remove, |l| done(l, 2, 9, "c"), 0, &[(2, "c", false)]),
            // 지우는 사이 같은 자리에 다시 받은 것은 새 기록이다
            (&remove, |l| done(l, 2, 1, "a"), 0, &[(2, "a", false)]),
        ];
        for (act, during, relinked, want) in cases {
            let dir = tempfile::tempdir().unwrap();
            let (l, gate) = gated(dir.path());
            done(&l, 1, 1, "a");
            l.flush();
            let got = save_while(&l, &gate, true, || act(&l), || during(&l));
            assert_eq!(got, relinked);
            let want: Vec<_> = want.iter().map(|w| (w.0, w.1.to_string(), w.2)).collect();
            assert_eq!(shape(&l), want);
            assert_eq!(shape(&Library::open(dir.path())), want);
        }
    }

    /// 지운 기록의 완료와 같은 자리의 더 이른 완료는 다시 켜도 돌아오지 않는다. 그 뒤 새로 받은 것은 기록이 되고, 작업 목록에
    /// 그런 완료가 없으면 표시도 버린다.
    #[test]
    fn removed_records_leave_a_mark_while_their_completions_remain() {
        let dir = tempfile::tempdir().unwrap();
        let l = Library::open(dir.path());
        done(&l, 5, 1, "a");
        l.remove(&[1]).unwrap();
        let l = Library::open(dir.path());
        assert_eq!(l.lock().removed.len(), 1);
        let at = |job_id, no, output: &str| LibraryRecord {
            job_id,
            content: ContentRef::Video { video_no: no },
            finished_at: 10 + job_id,
            ..found(output)
        };
        for back in [at(5, 1, "a"), at(4, 1, "a")] {
            assert!(!l.lock().insert(back));
        }
        for new in [at(4, 2, "a"), at(3, 1, "b"), at(6, 1, "a")] {
            assert!(l.lock().insert(new));
        }
        l.fill([]);
        l.flush();
        assert!(Library::open(dir.path()).lock().removed.is_empty());
        let json = std::fs::read_to_string(dir.path().join(LIBRARY_FILE)).unwrap();
        assert!(!json.contains("removed"));
    }

    /// 옮긴 기록은 옛 자리에 남은 더 이른 완료만 대신한다. 그 뒤 옛 자리에 새로 받은 것은 새 기록이다.
    #[test]
    fn earlier_places_cover_only_older_completions() {
        let dir = tempfile::tempdir().unwrap();
        let l = Library::open(dir.path());
        done(&l, 5, 1, "a");
        for output in ["b", "a", "b", "c"] {
            let relink = Relink {
                id: 1,
                output: output.into(),
                bytes: 1,
                seen: None,
            };
            assert_eq!(l.apply(&[relink], vec![]).unwrap().relinked, [1]);
        }
        assert_eq!(l.records()[0].earlier, ["a", "b"].map(PathBuf::from));
        let older = |no| LibraryRecord {
            job_id: 4,
            content: ContentRef::Video { video_no: no },
            finished_at: 14,
            ..found("a")
        };
        assert!(!l.lock().insert(older(1)));
        assert!(l.lock().insert(older(2)), "다른 영상");
        done(&l, 6, 1, "b");
        assert_eq!(l.records().len(), 3);
    }

    fn at(job_id: u64, no: u64, output: &str, finished_at: u64) -> LibraryRecord {
        LibraryRecord {
            job_id,
            content: ContentRef::Video { video_no: no },
            finished_at,
            origin: Origin::Downloaded,
            ..found(output)
        }
    }

    /// PC 시계가 뒤로 가도 방금 끝난 완료는 그 파일의 기록이 되고, 목록에 남은 옛 완료가 다시 켤 때 밀어내지 않는다.
    #[test]
    fn a_fresh_completion_is_recorded_when_the_clock_went_back() {
        for (removed, moved, no) in [
            (false, false, 1),
            (true, false, 1),
            (false, true, 1),
            (false, false, 2),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let l = Library::open(dir.path());
            let (old, new) = (at(1, 1, "a", 10_000), at(2, no, "a", 5_000));
            assert!(l.lock().record(old.clone()));
            if removed {
                l.remove(&[1]).unwrap();
            }
            if moved {
                let to = Relink {
                    id: 1,
                    output: "b".into(),
                    bytes: 1,
                    seen: None,
                };
                l.apply(&[to], vec![]).unwrap();
            }
            {
                let mut st = l.lock();
                assert!(st.record(new.clone()));
                l.submit(&mut st);
            }
            l.flush();
            let l = Library::open(dir.path());
            for r in [new, old] {
                l.lock().insert(r);
            }
            let own: Vec<u64> = l
                .records()
                .iter()
                .filter(|r| !r.replaced && r.output == Path::new("a"))
                .map(|r| r.job_id)
                .collect();
            assert_eq!(own, [2], "{removed} {moved} {no}");
            assert_eq!(l.records().len(), if moved || no == 2 { 2 } else { 1 });
        }
    }

    /// 같은 파일을 세 번 받은 뒤 다시 켜도, 이미 대신한 완료가 '바뀐 파일'로 더 생기지 않는다.
    #[test]
    fn a_superseded_completion_does_not_come_back_behind_another_video() {
        let dir = tempfile::tempdir().unwrap();
        let l = Library::open(dir.path());
        let jobs = [at(1, 1, "a", 10), at(2, 1, "a", 20), at(3, 2, "a", 30)];
        for r in &jobs {
            assert!(l.lock().record(r.clone()));
        }
        let before = shape(&l);
        for r in jobs {
            assert!(!l.lock().insert(r));
        }
        assert_eq!(shape(&l), before);
    }

    /// 다시 잇기를 저장하는 사이 지우기 표시를 풀면, 메모리와 디스크가 같은 자리를 가리킨다.
    #[test]
    fn undoing_a_removal_while_relinking_is_saved() {
        let dir = tempfile::tempdir().unwrap();
        let (l, gate) = gated(dir.path());
        done(&l, 1, 1, "a");
        done(&l, 2, 2, "b");
        l.flush();
        l.hold(2).unwrap();
        let to = |id, output: &str| Relink {
            id,
            output: output.into(),
            bytes: 1,
            seen: None,
        };
        let relink = || {
            l.apply(&[to(1, "x"), to(2, "y")], vec![]).unwrap();
        };
        save_while(&l, &gate, true, relink, || l.undo(2));
        l.flush();
        assert_eq!(shape(&Library::open(dir.path())), shape(&l));
    }

    /// 한 번에 찾는 상한만큼 더해도 기록 수의 제곱으로 느려지지 않는다.
    #[test]
    fn linking_many_files_stays_fast() {
        let dir = tempfile::tempdir().unwrap();
        let l = Library::open(dir.path());
        let new = (0..5_000).map(|i| found(&format!("D:/Videos/{i}.mp4")));
        let t = std::time::Instant::now();
        assert_eq!(l.apply(&[], new.collect()).unwrap().added, 5_000);
        assert!(t.elapsed().as_secs() < 5, "{:?}", t.elapsed());
    }
}
