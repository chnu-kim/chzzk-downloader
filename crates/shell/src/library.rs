//! 받은 기록(`{app_data_dir}/library.json`, docs/design/features/channel-library.md §5.1).
//!
//! - **파일 하나에 기록 하나**다. 작업 목록(`jobs.json`)은 지금 할 일과 최근 끝난 일이라 사용자가 비우고 오래된 것부터
//!   사라지지만(`MAX_FINISHED`), 이 기록은 사용자가 지울 때만 없어진다. 개수 상한은 없다.
//! - **쓰는 때**: 매니저가 작업을 `Completed`로 바꾼 직후(`add`). 화면 구독(`EventSink`)과 상관없다.
//! - **쓰기 순서**: `jobs.json`은 이 파일의 밀린 쓰기가 끝난 뒤에 쓴다(`DownloadManager::open_at`). 그래서 목록에서 빠진
//!   완료 작업은 언제 앱이 꺼져도 이 파일에 이미 있고, 목록에만 있는 완료 작업은 다음 시작의 `fill`이 옮긴다.
//! - **같은 파일을 다시 받으면**: 같은 영상·같은 구간이면 새 기록이 옛 기록을 대신한다. 다른 영상이 덮어썼으면 옛 기록은
//!   `replaced`로 남긴다(그 경로의 파일은 이제 다른 영상이다. `JobRecord::output_replaced`와 같은 규칙).
//! - **깨진 파일**: 원본을 `library.json.bad-{unix_ts}`로 남기고 읽을 수 있는 기록만 이어 쓴다. 읽지 못한 파일·뒤 버전이
//!   만든 파일은 고치지 않는다(메모리에서만 쓴다).

use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use chzzk_core::fsutil::{atomic_write, map_io_error, rename_with_retry};
use chzzk_core::mpd::AUDIO_QUALITY_ID;
use chzzk_core::{ContentRef, Error, PlaybackKind, TimeRange};
use serde::{Deserialize, Serialize};

use crate::dto::{JobStatus, LiveEndDto};
use crate::jobs::{JobRecord, WriteFn, unique_sibling};
use crate::manager::output_key;
use crate::writer::Writer;

/// 받은 기록 파일 이름.
pub const LIBRARY_FILE: &str = "library.json";

/// 받은 기록 형식 버전. 옛 앱이 읽어 다시 쓰면 잃는 값을 더할 때 올린다(옛 앱은 뒤 버전 파일을 고치지 않는다).
pub const LIBRARY_VERSION: u32 = 1;

/// 파일이 어떻게 생겼는가.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    /// 올라온 영상·클립을 받았다
    Downloaded,
    /// 생방송을 녹화했다
    Recorded,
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
    /// 이 파일을 만든 작업의 번호. `finished_at`과 함께 같은 완료를 두 번 적지 않는 열쇠다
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
        })
    }

    /// 같은 것을 받은 파일인가: 같은 영상·같은 구간. 녹화는 번호가 채널뿐이라 늘 서로 다른 것으로 본다
    pub fn same_content(&self, content: &ContentRef, range: Option<TimeRange>) -> bool {
        !matches!(self.content, ContentRef::Live { .. })
            && self.content == *content
            && self.range == range
    }
}

type Records = Vec<Arc<LibraryRecord>>;

/// 쓰기 스레드에 넘기는 값. 기록은 `Arc`라 많아도 목록을 뜨는 값이 싸고, 바이트로 만드는 일은 그 스레드가 한다
struct Snapshot {
    next_id: u64,
    records: Records,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileOut<'a> {
    v: u32,
    next_id: u64,
    records: Vec<&'a LibraryRecord>,
}

struct State {
    next_id: u64,
    records: Records,
}

struct Inner {
    state: Mutex<State>,
    /// 읽지 못한 파일이나 뒤 버전 파일이면 `None`(고치지 않는다)
    writer: Option<Writer<Snapshot>>,
}

/// 받은 기록 보관함. 복제하면 같은 것을 가리킨다.
#[derive(Clone)]
pub struct Library {
    inner: Arc<Inner>,
}

impl fmt::Debug for Library {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Library")
            .field("records", &self.lock().records.len())
            .field("writable", &self.inner.writer.is_some())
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
        let path = data_dir.join(LIBRARY_FILE);
        let Loaded { records, writable } = load(&path);
        let next_id = records.iter().map(|r| r.id).max().unwrap_or(0) + 1;
        let writer = writable.then(|| {
            Writer::spawn("library-writer", "받은 기록", move |s: Snapshot| {
                write_file(&path, &s, &write)
            })
        });
        Library {
            inner: Arc::new(Inner {
                state: Mutex::new(State { next_id, records }),
                writer,
            }),
        }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.inner
            .state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// 지금 기록 전부(적은 순서).
    pub fn records(&self) -> Vec<Arc<LibraryRecord>> {
        self.lock().records.clone()
    }

    /// 완료한 작업 하나를 적는다. 매니저가 상태 잠금 안에서 부르므로 파일 쓰기를 기다리지 않는다.
    pub fn add(&self, job: &JobRecord) {
        self.fill([job]);
    }

    /// 완료 작업 중 기록이 없는 것을 적는다(앱을 열 때 `jobs.json`에서, 판올림 전의 완료 기록 포함). 완료가 아닌 것과
    /// 이미 적은 완료는 건너뛴다.
    pub fn fill<'a>(&self, jobs: impl IntoIterator<Item = &'a JobRecord>) {
        let mut new: Vec<LibraryRecord> = jobs
            .into_iter()
            .filter_map(LibraryRecord::from_job)
            .collect();
        new.sort_by_key(|r| (r.finished_at, r.job_id));
        let mut st = self.lock();
        let mut changed = false;
        for r in new {
            changed |= st.insert(r);
        }
        if changed {
            self.submit(&st);
        }
    }

    /// 기록을 지운다(파일은 그대로 둔다). 이어진 완료 작업이 목록에 남아 있으면 다음 시작의 `fill`이 되살리므로
    /// `App::remove_library_record`로 부른다.
    pub(crate) fn remove(&self, id: u64) {
        let mut st = self.lock();
        let before = st.records.len();
        st.records.retain(|r| r.id != id);
        if st.records.len() != before {
            self.submit(&st);
        }
    }

    /// 지금까지 바뀐 기록의 쓰기 시도가 끝날 때까지 막는다(실패해도 돌아온다).
    pub fn flush(&self) {
        if let Some(w) = &self.inner.writer {
            w.flusher().flush();
        }
    }

    fn submit(&self, st: &State) {
        if let Some(w) = &self.inner.writer {
            w.submit(Snapshot {
                next_id: st.next_id,
                records: st.records.clone(),
            });
        }
    }
}

impl State {
    /// 새로 적었으면 `true`.
    fn insert(&mut self, mut new: LibraryRecord) -> bool {
        if self
            .records
            .iter()
            .any(|r| r.job_id == new.job_id && r.finished_at == new.finished_at)
        {
            return false;
        }
        let key = output_key(&new.output);
        let same_file = |r: &LibraryRecord| output_key(&r.output) == key;
        // 같은 파일의 더 늦은 기록이 이미 있다(목록에 남은 옛 완료를 옮길 때)
        if let Some(later) = self
            .records
            .iter()
            .rev()
            .find(|r| r.finished_at > new.finished_at && same_file(r))
        {
            if later.same_content(&new.content, new.range) {
                return false;
            }
            new.replaced = true;
        } else {
            self.records
                .retain(|r| !(r.same_content(&new.content, new.range) && same_file(r)));
            for r in &mut self.records {
                if !r.replaced && same_file(r) {
                    Arc::make_mut(r).replaced = true;
                }
            }
        }
        new.id = self.next_id;
        self.next_id += 1;
        self.records.push(Arc::new(new));
        true
    }
}

fn write_file(path: &Path, s: &Snapshot, write: &WriteFn) -> Result<(), Error> {
    let file = FileOut {
        v: LIBRARY_VERSION,
        next_id: s.next_id,
        records: s.records.iter().map(Arc::as_ref).collect(),
    };
    let bytes = serde_json::to_vec_pretty(&file)
        .map_err(|e| Error::Settings(format!("받은 기록 직렬화 실패: {e}")))?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| map_io_error("create dir", dir, e))?;
    }
    write(path, &bytes)
}

struct Loaded {
    records: Records,
    writable: bool,
}

fn load(path: &Path) -> Loaded {
    let empty = |writable| Loaded {
        records: Vec::new(),
        writable,
    };
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return empty(true),
        Err(e) => {
            tracing::warn!(error = %e, "받은 기록을 읽지 못해 이번에는 고치지 않는다");
            return empty(false);
        }
    };
    let parsed = serde_json::from_slice::<serde_json::Value>(&bytes)
        .ok()
        .and_then(|v| {
            let version = v.get("v")?.as_u64()?;
            let records = v.get("records")?.as_array()?.clone();
            Some((version, records))
        });
    let Some((version, raw)) = parsed else {
        let bad = unique_sibling(path, ".bad-");
        let moved = rename_with_retry(path, &bad);
        tracing::warn!(
            moved = moved.is_ok(),
            "깨진 받은 기록을 옮기고 새로 시작한다"
        );
        return empty(moved.is_ok());
    };
    let total = raw.len();
    let records: Records = raw
        .into_iter()
        .filter_map(|r| serde_json::from_value(r).ok().map(Arc::new))
        .collect();
    let lost = total - records.len();
    let writable = if version != u64::from(LIBRARY_VERSION) {
        tracing::warn!(version, "다른 버전의 받은 기록이라 고치지 않는다");
        false
    } else if lost > 0 {
        // 읽지 못한 기록만 버리되 원본을 남긴다. 남기지 못하면 덮어쓰지 않는다
        let kept = std::fs::copy(path, unique_sibling(path, ".bad-")).is_ok();
        tracing::warn!(lost, kept, "읽지 못한 받은 기록이 있어 원본을 따로 남긴다");
        kept
    } else {
        true
    };
    Loaded { records, writable }
}
