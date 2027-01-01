//! 받은 기록의 파일: 지금 있는가, 옮긴 파일 다시 잇기, 폴더에서 예전 파일 찾기(channel-library.md §5.6).
//!
//! - **멈춘 드라이브가 앱을 멈추지 않는다.** 파일을 만지는 일은 모두 제한 시간이 있는 별도 스레드에서 한다([`lanes`]).
//!   제때 답이 없으면 '모름'이고, 있다고도 없다고도 말하지 않는다.
//! - **확인은 기록을 고치지 않는다.** `library.json`이 바뀌는 때는 사용자가 파일이나 폴더를 고른 때뿐이다.
//! - 경로·제목·채널·영상 번호를 로그에 남기지 않는다.
//!
//! 여기의 함수는 모두 막는 호출이다. 앱은 런타임 밖의 스레드에서 부른다.

mod drive;
mod lanes;
mod probe;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::time::{Duration, Instant};

use chzzk_core::chat::SubtitleFormat;
use chzzk_core::chat::collect::RECORD_EXT;
use chzzk_core::fsutil::map_io_error;
use chzzk_core::naming::{
    RangeTail, is_audio_output, range_suffix, sibling_path, split_range_suffix,
};
use chzzk_core::{ContentRef, Platform, PlaybackKind, ReadTags, TimeRange};
use icu_normalizer::ComposingNormalizerBorrowed;

use drive::drive_of_dir;
pub use drive::{Drive, drive_of};
pub use probe::{Disk, Entries, Entry, EntryKind, FileProbe, FileStat};

use crate::app::Reveal;
use crate::backend::Backend;
use crate::dto::{
    LibraryFileDto, LibraryFileState, LibraryTrashDto, RelinkResultDto, ScanResultDto, TrashFailure,
};
use crate::error::AppError;
use crate::jobs::now_secs;
use crate::library::{Library, LibraryRecord, Origin, Relink};
use crate::manager::{DownloadManager, output_key};
use lanes::{Lanes, Run};
use probe::{absent, device_gone};

/// 한 번에 확인하는 기록 수.
pub const MAX_FILE_CHECKS: usize = 200;

/// 파일 일의 상한. 시험은 짧게 줄인다.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// 경로 하나
    pub path: Duration,
    /// 고른 파일 읽기, 같은 폴더에서 함께 찾기(각각)
    pub folder: Duration,
    pub folder_files: usize,
    /// 폴더에서 찾기
    pub scan: Duration,
    pub scan_files: usize,
    /// 고른 폴더가 첫 층이다
    pub scan_depth: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Limits {
            path: Duration::from_secs(2),
            folder: Duration::from_secs(10),
            folder_files: 2_000,
            scan: Duration::from_secs(60),
            scan_files: 5_000,
            scan_depth: 4,
        }
    }
}

struct Inner<B: Backend> {
    manager: DownloadManager<B>,
    probe: Arc<dyn FileProbe>,
    limits: Limits,
    lanes: Lanes,
    scanning: Arc<AtomicBool>,
}

/// 받은 기록의 파일 일. 복제하면 같은 것을 가리킨다.
pub struct LibraryFiles<B: Backend> {
    inner: Arc<Inner<B>>,
}

impl<B: Backend> Clone for LibraryFiles<B> {
    fn clone(&self) -> Self {
        LibraryFiles {
            inner: Arc::clone(&self.inner),
        }
    }
}

impl<B: Backend> std::fmt::Debug for LibraryFiles<B> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LibraryFiles")
            .field("limits", &self.inner.limits)
            .finish_non_exhaustive()
    }
}

/// 폴더 찾기 하나의 차례. 놓으면 다음 찾기를 할 수 있다.
#[derive(Debug)]
pub struct ScanTicket(Arc<AtomicBool>);

impl Drop for ScanTicket {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// 확인할 파일 하나.
#[derive(Clone)]
struct Target {
    path: PathBuf,
    /// 없거나 크기를 모르는 기록이면 있는지만 본다
    record: Option<Arc<LibraryRecord>>,
}

impl Target {
    fn of(r: &Arc<LibraryRecord>) -> Self {
        Target {
            path: r.output.clone(),
            record: Some(Arc::clone(r)),
        }
    }
}

/// 다시 이을 후보로 본 파일.
struct Seen {
    path: PathBuf,
    name: String,
    len: u64,
    tags: Option<ReadTags>,
}

/// 폴더 찾기의 스레드가 보내는 것.
enum Found {
    /// 고른 폴더를 읽지 못했다
    Unreadable(std::io::Error),
    /// 이미 기록에 있는 파일
    Already,
    NoAddress,
    File(Box<FoundFile>),
    /// 상한에 걸려 다 보지 못했다
    Truncated,
}

struct FoundFile {
    path: PathBuf,
    stat: FileStat,
    content: ContentRef,
    tags: ReadTags,
    range: Option<TimeRange>,
    range_unknown: bool,
}

/// 드라이브 열쇠. 드라이브로 가릴 수 없는 경로는 모두 하나로 묶는다.
fn lane_key(path: &Path) -> String {
    key_of(drive_of(path, Platform::current()))
}

/// 폴더의 드라이브 열쇠. 같은 드라이브의 파일과 같은 열쇠다.
fn dir_lane_key(dir: &Path) -> String {
    key_of(drive_of_dir(dir, Platform::current()))
}

fn key_of(drive: Option<Drive>) -> String {
    drive.map(|d| output_key(&d.root)).unwrap_or_default()
}

/// 여럿을 찾는 일이 상한에 닿은 뒤 스레드가 보던 파일을 마치기를 기다리는 시간. 멈추지 않은 드라이브를 멈춘 것으로 표시하면
/// 바로 이어지는 확인이 모두 '모름'이 된다.
fn grace(limits: Limits, limit: Duration) -> Duration {
    limits.path.min(limit)
}

/// 다운로드·녹화 파일의 확장자인가. 다른 것은 열지도 잇지도 않는다.
fn is_media(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("mp4") || e.eq_ignore_ascii_case("m4a"))
}

fn require_media(path: &Path) -> Result<(), AppError> {
    if is_media(path) {
        Ok(())
    } else {
        Err(AppError::invalid_input("mp4·m4a 파일이 아닙니다"))
    }
}

/// 파일 이름을 견줄 글. 같은 글자를 다르게 적은 이름(macOS의 풀어 쓴 한글)을 같게 본다.
fn name_key(path: &Path) -> Option<String> {
    let name = path.file_name()?.to_str()?;
    let name = ComposingNormalizerBorrowed::new_nfc().normalize(name);
    Some(if cfg!(any(windows, target_os = "macos")) {
        name.to_lowercase()
    } else {
        name.into_owned()
    })
}

/// 파일 이름에서 읽은 구간 `read`가 기록의 구간과 같은가. 이름에는 초까지만 있고 끝은 영상 길이에서 잘려 있을 수 있다.
fn same_range(r: &LibraryRecord, read: TimeRange) -> bool {
    let read = range_suffix(&read, None);
    r.range.is_some_and(|range| {
        [r.duration_secs, None]
            .into_iter()
            .any(|d| range_suffix(&range, d) == read)
    })
}

/// 파일이 이 기록의 것이 **분명히 아닌가**. 모르는 것은 아니라고 하지 않는다.
fn conflicts(r: &LibraryRecord, path: &Path, tags: Option<&ReadTags>) -> bool {
    r.audio_only != is_audio_output(path) || tags.is_some_and(|t| tags_conflict(r, t))
}

/// 태그가 다른 영상이나 같은 영상의 다른 구간을 가리키는가.
fn tags_conflict(r: &LibraryRecord, tags: &ReadTags) -> bool {
    let Some(source) = &tags.source else {
        return false;
    };
    if *source != r.content {
        return true;
    }
    let (Some(title), ContentRef::Video { .. }, false) = (&tags.title, source, r.range_unknown)
    else {
        return false;
    };
    match split_range_suffix(title).1 {
        RangeTail::Unreadable => false,
        RangeTail::Absent => r.range.is_some(),
        // 전체를 받은 영상의 제목이 원래 그런 꼬리로 끝날 수도 있다
        RangeTail::Range(read) => {
            !same_range(r, read) && !(r.range.is_none() && title == r.title.trim())
        }
    }
}

/// 찾은 파일의 구간과, 구간을 모르는가. 파일 안 제목을 먼저 보고 없으면 파일 이름을 본다.
fn range_of(content: &ContentRef, title: Option<&str>, stem: &str) -> (Option<TimeRange>, bool) {
    if !matches!(content, ContentRef::Video { .. }) {
        return (None, false);
    }
    let tails = [title, Some(stem)].map(|s| s.map(|s| split_range_suffix(s).1));
    for tail in tails.into_iter().flatten() {
        match tail {
            RangeTail::Range(r) => return (Some(r), false),
            RangeTail::Unreadable => return (None, true),
            RangeTail::Absent => {}
        }
    }
    // 파일 안 제목이 없으면 일부인지 전체인지 알 길이 없다
    (None, title.is_none())
}

fn stem(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

impl FoundFile {
    fn new(path: PathBuf, stat: FileStat, content: ContentRef, tags: ReadTags) -> Self {
        let (range, range_unknown) = range_of(&content, tags.title.as_deref(), &stem(&path));
        FoundFile {
            path,
            stat,
            content,
            tags,
            range,
            range_unknown,
        }
    }

    /// 기록 `r`이 가리키던 것과 같은가(파일의 크기·이름은 보지 않는다). 녹화는 어느 방송인지 가릴 수 없어 늘 아니다.
    fn is_of(&self, r: &LibraryRecord) -> bool {
        !matches!(self.content, ContentRef::Live { .. })
            && r.content == self.content
            && r.audio_only == is_audio_output(&self.path)
            && r.range_unknown == self.range_unknown
            && match self.range {
                Some(read) => same_range(r, read),
                None => r.range.is_none(),
            }
    }

    fn into_record(self, now: u64) -> LibraryRecord {
        let live = matches!(self.content, ContentRef::Live { .. });
        let whole = self.range.is_none() && !self.range_unknown;
        let named = self.tags.title.unwrap_or_else(|| stem(&self.path));
        let title = match self.content {
            ContentRef::Video { .. } => split_range_suffix(&named).0.trim_end().to_string(),
            _ => named,
        };
        LibraryRecord {
            id: 0,
            job_id: 0,
            channel_id: match &self.content {
                ContentRef::Live { channel_id } => Some(channel_id.clone()),
                _ => None,
            },
            content: self.content,
            channel_name: self.tags.channel_name.unwrap_or_default(),
            title,
            playback_kind: if live {
                PlaybackKind::Live
            } else {
                PlaybackKind::Progressive
            },
            broadcast_at: self.tags.day,
            published_at: None,
            duration_secs: self.tags.duration_secs.filter(|_| whole),
            quality_label: String::new(),
            audio_only: is_audio_output(&self.path),
            range: self.range,
            output: self.path,
            bytes: Some(self.stat.len),
            finished_at: self.stat.modified.map_or(now, |t| t.min(now)),
            origin: Origin::Linked,
            live: None,
            replaced: false,
            linked_video: None,
            earlier: Vec::new(),
            range_unknown: self.range_unknown,
        }
    }
}

/// 드라이브 뿌리가 연결되어 있는가.
enum Root {
    Here,
    Gone,
    Unknown,
}

fn root_state(probe: &dyn FileProbe, drive: Option<&Drive>) -> Root {
    let Some(d) = drive else {
        return Root::Here;
    };
    match probe.stat(&d.root) {
        Ok(_) => Root::Here,
        Err(e) if absent(&e) || device_gone(&e) => Root::Gone,
        Err(_) => Root::Unknown,
    }
}

/// 파일이 없다는 답을 받은 뒤의 판정. 확인하는 사이 드라이브를 뺐거나, 빈 마운트 폴더만 남은 것이면 파일이 없는 것이 아니다.
fn missing_or_unplugged(probe: &dyn FileProbe, drive: Option<&Drive>) -> LibraryFileState {
    match root_state(probe, drive) {
        Root::Gone => LibraryFileState::DriveMissing,
        Root::Unknown => LibraryFileState::Unknown,
        Root::Here => {
            let empty_mount = drive.is_some_and(|d| {
                d.mount_dir
                    && probe
                        .read_dir(&d.root)
                        .is_ok_and(|mut it| it.next().is_none())
            });
            if empty_mount {
                LibraryFileState::DriveMissing
            } else {
                LibraryFileState::Missing
            }
        }
    }
}

fn file_state(probe: &dyn FileProbe, drive: Option<&Drive>, t: &Target) -> LibraryFileState {
    let stat = match probe.stat(&t.path) {
        Ok(s) if s.is_file => s,
        Ok(_) => return missing_or_unplugged(probe, drive),
        Err(e) if absent(&e) || device_gone(&e) => return missing_or_unplugged(probe, drive),
        Err(_) => return LibraryFileState::Unknown,
    };
    // 크기까지 같으면 태그를 읽지 않는다. 한 번에 200개까지 묻는데 태그는 파일마다 열어 끝쪽까지 짚어야 하고, 다르게 자른
    // 파일이 바이트까지 같은 크기일 일은 거의 없다(channel-library.md §5.6: 크기와 주소가 모두 다를 때만 다른 파일)
    let Some(record) = t
        .record
        .as_ref()
        .filter(|r| r.bytes.is_some_and(|bytes| bytes != stat.len))
    else {
        return LibraryFileState::Present;
    };
    match probe.read_tags(&t.path) {
        Ok(Some(tags)) if tags_conflict(record, &tags) => LibraryFileState::Different,
        Ok(_) => LibraryFileState::Present,
        // 태그를 읽을 수 없는 파일은 다른 영상이라고 할 근거가 없다
        Err(e) if e.kind() == std::io::ErrorKind::InvalidData => LibraryFileState::Present,
        Err(_) => LibraryFileState::Unknown,
    }
}

impl<B: Backend> LibraryFiles<B> {
    pub fn new(manager: DownloadManager<B>, probe: Arc<dyn FileProbe>, limits: Limits) -> Self {
        LibraryFiles {
            inner: Arc::new(Inner {
                manager,
                probe,
                limits,
                lanes: Lanes::default(),
                scanning: Arc::default(),
            }),
        }
    }

    fn library(&self) -> Result<&Library, AppError> {
        self.inner
            .manager
            .library()
            .ok_or_else(|| AppError::internal("받은 기록 없이 열었습니다"))
    }

    /// 번호로 찾은 받은 기록. 없거나 지울 것으로 표시했으면 `invalidInput`이다.
    fn record(&self, id: u64) -> Result<Arc<LibraryRecord>, AppError> {
        self.library()?
            .get(id)
            .ok_or_else(|| AppError::invalid_input("없는 기록입니다"))
    }

    // ----- 확인 -----

    /// `check_library_files`: 받은 차례대로 답한다. 없는 번호는 '모름'이다. 확실히 있거나 없는 것만 다운로드 목록에도 적는다.
    pub fn check(&self, ids: &[u64]) -> Result<Vec<LibraryFileDto>, AppError> {
        if ids.len() > MAX_FILE_CHECKS {
            return Err(AppError::invalid_input(format!(
                "파일은 한 번에 {MAX_FILE_CHECKS}개까지 확인합니다"
            )));
        }
        let library = self.library()?;
        let found: HashMap<u64, Arc<LibraryRecord>> = library
            .visible()
            .into_iter()
            .filter(|r| ids.contains(&r.id))
            .map(|r| (r.id, r))
            .collect();
        let records: Vec<Arc<LibraryRecord>> = found.values().cloned().collect();
        let states: HashMap<u64, LibraryFileState> = records
            .iter()
            .map(|r| r.id)
            .zip(self.states(&records))
            .collect();
        Ok(ids
            .iter()
            .map(|&id| LibraryFileDto {
                id,
                state: states
                    .get(&id)
                    .copied()
                    .unwrap_or(LibraryFileState::Unknown),
            })
            .collect())
    }

    /// 앱을 연 뒤 완료 작업의 파일이 있는지 확인해 다운로드 목록에 적는다(전에는 열 때 확인했다).
    pub fn check_completed_jobs(&self) {
        let targets: Vec<Target> = self
            .inner
            .manager
            .completed_outputs()
            .into_iter()
            .map(|path| Target { path, record: None })
            .collect();
        self.observe(&targets);
    }

    fn states(&self, records: &[Arc<LibraryRecord>]) -> Vec<LibraryFileState> {
        // 다른 영상으로 바뀐 것을 이미 아는 기록은 파일을 보지 않는다
        let targets: Vec<Target> = records
            .iter()
            .filter(|r| !r.replaced)
            .map(Target::of)
            .collect();
        let mut seen = self.observe(&targets).into_iter();
        records
            .iter()
            .map(|r| match r.replaced {
                true => LibraryFileState::Different,
                false => seen.next().unwrap_or(LibraryFileState::Unknown),
            })
            .collect()
    }

    /// 파일들을 확인하고 확실한 것을 다운로드 목록에 적는다.
    fn observe(&self, targets: &[Target]) -> Vec<LibraryFileState> {
        let states = self.look(targets);
        let sure: HashMap<String, bool> = targets
            .iter()
            .zip(&states)
            .filter_map(|(t, s)| match s {
                LibraryFileState::Present => Some((output_key(&t.path), false)),
                LibraryFileState::Missing => Some((output_key(&t.path), true)),
                LibraryFileState::DriveMissing
                | LibraryFileState::Different
                | LibraryFileState::Unknown => None,
            })
            .collect();
        self.inner.manager.note_files(&sure);
        states
    }

    /// 드라이브마다 스레드 하나로 확인한다. 경로 하나가 제한 시간을 넘으면 그 드라이브의 나머지는 '모름'이다.
    fn look(&self, targets: &[Target]) -> Vec<LibraryFileState> {
        struct Group {
            run: Arc<Run>,
            deadline: Instant,
        }
        /// 드라이브 하나의 진행: 파일 하나의 답, 뿌리 확인이 끝남, 모두 끝남
        enum Step {
            State(usize, LibraryFileState),
            Root,
            Done,
        }

        let mut states = vec![LibraryFileState::Unknown; targets.len()];
        let mut drives: HashMap<String, Vec<(usize, Target)>> = HashMap::new();
        for (i, t) in targets.iter().enumerate() {
            let items = drives.entry(lane_key(&t.path)).or_default();
            items.push((i, t.clone()));
        }
        let limit = self.inner.limits.path;
        let (tx, rx) = channel::<(String, Step)>();
        let mut active: HashMap<String, Group> = HashMap::new();
        for (key, items) in drives {
            let drive = drive_of(&items[0].1.path, Platform::current());
            let probe = Arc::clone(&self.inner.probe);
            let (tx, lane) = (tx.clone(), key.clone());
            let run = self.inner.lanes.start(&key, move |run| {
                let send = |s| tx.send((lane.clone(), s)).is_ok();
                let root = root_state(&*probe, drive.as_ref());
                send(Step::Root);
                for (i, t) in items {
                    if run.abandoned() {
                        return;
                    }
                    let state = match root {
                        Root::Here => file_state(&*probe, drive.as_ref(), &t),
                        Root::Gone => LibraryFileState::DriveMissing,
                        Root::Unknown => LibraryFileState::Unknown,
                    };
                    if !send(Step::State(i, state)) {
                        return;
                    }
                }
                send(Step::Done);
            });
            if let Some(run) = run {
                let deadline = Instant::now() + limit;
                active.insert(key, Group { run, deadline });
            }
        }
        while let Some(next) = active.values().map(|g| g.deadline).min() {
            match rx.recv_timeout(next.saturating_duration_since(Instant::now())) {
                Ok((key, step)) => {
                    // 제한 시간을 넘겨 버린 드라이브의 늦은 답은 받지 않는다
                    let Some(g) = active.get_mut(&key) else {
                        continue;
                    };
                    g.deadline = Instant::now() + limit;
                    match step {
                        Step::State(i, s) => states[i] = s,
                        Step::Root => {}
                        Step::Done => {
                            active.remove(&key);
                        }
                    }
                }
                Err(RecvTimeoutError::Timeout) => {
                    let now = Instant::now();
                    active.retain(|_, g| {
                        let alive = g.deadline > now;
                        if !alive {
                            g.run.abandon();
                        }
                        alive
                    });
                }
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        states
    }

    // ----- 열기 -----

    /// `open_library_file`이 열 파일. 없으면 `fileMissing`이다. 제때 확인하지 못하면 없다고 하지 않고 OS에 넘긴다.
    pub fn open_target(&self, id: u64) -> Result<PathBuf, AppError> {
        match self.reveal_target(id)? {
            Reveal::Item(path) => Ok(path),
            Reveal::Folder(_) => Err(AppError::file_missing(&self.record(id)?.output)),
        }
    }

    /// `reveal_library_file`: 파일이 있으면 파일을, 없으면 폴더를 보여 준다. 폴더도 없으면 `fileMissing`(폴더 경로).
    /// 확인(`file_state`)과 같은 판정이라 다른 영상이나 다른 구간으로 바뀐 파일도 `fileMissing`이다.
    pub fn reveal_target(&self, id: u64) -> Result<Reveal, AppError> {
        let rec = self.record(id)?;
        let path = rec.output.clone();
        require_media(&path)?;
        if rec.replaced {
            return Err(AppError::file_missing(&path));
        }
        let (probe, target) = (Arc::clone(&self.inner.probe), Target::of(&rec));
        let seen = self
            .inner
            .lanes
            .one(&lane_key(&path), self.inner.limits.path, move || {
                let state = file_state(&*probe, None, &target);
                let dir = target.path.parent().filter(|dir| {
                    state == LibraryFileState::Missing && probe.stat(dir).is_ok_and(|s| s.is_dir)
                });
                (state, dir.map(Path::to_path_buf))
            });
        use LibraryFileState::{Different, DriveMissing, Missing, Present, Unknown};
        match seen {
            None | Some((Present | Unknown, _)) => Ok(Reveal::Item(path)),
            Some((Different, _)) => Err(AppError::file_missing(&path)),
            Some((Missing | DriveMissing, Some(dir))) => Ok(Reveal::Folder(dir)),
            Some((Missing | DriveMissing, None)) => {
                Err(AppError::file_missing(path.parent().unwrap_or(&path)))
            }
        }
    }

    // ----- 휴지통 -----

    /// 기록들의 파일을 `send`로 하나씩 휴지통에 보낸다. 하나가 안 돼도 나머지는 한다. 기록은 여기서 지우지 않는다.
    /// 기록의 파일이 틀림없이 그 자리에 있을 때만 보낸다: 그새 다른 영상이 놓였거나 확인하지 못했으면 두고 까닭을 준다.
    pub fn trash(
        &self,
        ids: &[u64],
        send: &dyn Fn(&Path) -> Result<(), TrashFailure>,
    ) -> Result<Vec<LibraryTrashDto>, AppError> {
        self.library()?.require_writable()?;
        // 같은 파일을 가리키는 기록을 함께 골랐을 수 있다
        let mut sent = HashSet::new();
        Ok(ids
            .iter()
            .map(|&id| LibraryTrashDto {
                id,
                failure: self.trash_one(id, send, &mut sent).err(),
            })
            .collect())
    }

    fn trash_one(
        &self,
        id: u64,
        send: &dyn Fn(&Path) -> Result<(), TrashFailure>,
        sent: &mut HashSet<String>,
    ) -> Result<(), TrashFailure> {
        let rec = self.record(id).map_err(|_| TrashFailure::Missing)?;
        let path = rec.output.clone();
        require_media(&path).map_err(|_| TrashFailure::Failed)?;
        if sent.contains(&output_key(&path)) {
            return Ok(());
        }
        match self.states(std::slice::from_ref(&rec))[0] {
            LibraryFileState::Present => {}
            LibraryFileState::Unknown => return Err(TrashFailure::Failed),
            _ => return Err(TrashFailure::Missing),
        }
        if self.inner.manager.writes_to(&path) {
            return Err(TrashFailure::Busy);
        }
        send(&path)?;
        sent.insert(output_key(&path));
        // 채팅 기록이 있을 때만 자막도 이 앱이 만든 것으로 본다: 사용자가 만든 자막일 수 있다
        let chat = [SubtitleFormat::Ass, SubtitleFormat::Srt]
            .iter()
            .flat_map(|s| crate::output::chat_paths(&path, *s));
        let chat: HashSet<PathBuf> = chat.filter(|p| p.is_file()).collect();
        if chat.contains(&sibling_path(&path, RECORD_EXT)) {
            // 영상은 이미 갔다. 남은 것은 로그로만 알린다
            let left = chat.iter().filter(|p| send(p).is_err()).count();
            if left > 0 {
                tracing::warn!(left, "채팅 파일을 휴지통으로 보내지 못했다");
            }
        }
        Ok(())
    }

    // ----- 다시 잇기 -----

    /// 파일 고르는 창을 띄우기 전에 부른다. 기록을 고칠 수 없으면 `settings`, 없는 번호면 `invalidInput`이다.
    /// 창이 처음 보일 폴더를 준다(기록의 폴더, 없거나 제때 답이 없으면 `None`).
    pub fn begin_relink(&self, id: u64) -> Result<Option<PathBuf>, AppError> {
        self.library()?.require_writable()?;
        let rec = self.record(id)?;
        Ok(rec.output.parent().and_then(|dir| self.reachable(dir)))
    }

    /// 지금 열 수 있는 폴더면 그대로 준다. 제때 답이 없으면 `None`이다.
    pub fn reachable(&self, dir: &Path) -> Option<PathBuf> {
        let (probe, target) = (Arc::clone(&self.inner.probe), dir.to_path_buf());
        self.inner
            .lanes
            .one(&dir_lane_key(dir), self.inner.limits.path, move || {
                probe
                    .stat(&target)
                    .is_ok_and(|s| s.is_dir)
                    .then_some(target)
            })
            .flatten()
    }

    /// 사용자가 고른 파일을 기록에 잇고, 같은 폴더에서 다른 없는 기록도 찾아 잇는다.
    pub fn relink(&self, id: u64, picked: &Path) -> Result<RelinkResultDto, AppError> {
        let library = self.library()?;
        library.require_writable()?;
        let rec = self.record(id)?;
        require_media(picked)?;
        if picked.to_str().is_none() {
            return Err(AppError::invalid_input(
                "기록에 적을 수 없는 파일 이름입니다",
            ));
        }
        let (len, tags) = self.read_picked(picked)?;

        let key = output_key(picked);
        let own_path = output_key(&rec.output) == key;
        let taken = library
            .records()
            .iter()
            .any(|r| r.id != id && !r.replaced && output_key(&r.output) == key);
        if taken {
            return Ok(RelinkResultDto::Taken);
        }
        let has_address = tags.as_ref().is_some_and(|t| t.source.is_some());
        if conflicts(&rec, picked, tags.as_ref()) || (own_path && rec.replaced && !has_address) {
            return Ok(RelinkResultDto::OtherVideo);
        }
        // 고르는 사이 앱이 찾아 이었어도 사용자가 고른 것이 이긴다
        let moves = [(rec.clone(), picked.to_path_buf(), len)];
        if self.apply(&moves, Vec::new(), true)?.0.is_empty() {
            // 파일을 읽는 사이 기록이 지워졌거나 다른 기록이 그 파일을 가졌다
            return match library.get(id) {
                Some(_) => Ok(RelinkResultDto::Taken),
                None => Err(AppError::invalid_input("없는 기록입니다")),
            };
        }
        if own_path && !rec.replaced {
            return Ok(RelinkResultDto::Linked { others: 0 });
        }
        let others = picked.parent().map_or(0, |dir| self.link_siblings(dir));
        tracing::info!(others, "옮긴 파일을 기록에 다시 이었다");
        Ok(RelinkResultDto::Linked { others })
    }

    /// 고른 파일의 크기와 태그. 태그를 읽지 못하면 없는 것으로 본다.
    fn read_picked(&self, picked: &Path) -> Result<(u64, Option<ReadTags>), AppError> {
        let (probe, target) = (Arc::clone(&self.inner.probe), picked.to_path_buf());
        let limit = self.inner.limits.folder;
        let seen = self.inner.lanes.one(&lane_key(picked), limit, move || {
            let stat = probe.stat(&target)?;
            let tags = match stat.is_file {
                true => probe.read_tags(&target).ok().flatten(),
                false => None,
            };
            Ok((stat, tags))
        });
        match seen.unwrap_or_else(|| Err(std::io::ErrorKind::TimedOut.into())) {
            Ok((stat, tags)) if stat.is_file => Ok((stat.len, tags)),
            Ok(_) => Err(AppError::file_missing(picked)),
            Err(e) if absent(&e) => Err(AppError::file_missing(picked)),
            Err(e) => Err(map_io_error("read", picked, e).into()),
        }
    }

    /// 기록들의 파일을 새 자리로 바꾸고 그 완료 작업도 옮긴다. 이은 기록의 번호와 더한 수를 준다.
    ///
    /// 받은 기록이 저장된 뒤에 작업 목록을 바꾼다. 저장하지 못하면 둘 다 그대로이고 오류다. 그 사이 꺼지면 작업의 자리만
    /// 옛것이고, 다음 시작이 기록의 자리로 맞춘다(`DownloadManager::open_at`).
    /// `picked`면 사용자가 고른 것이라 그 사이 앱이 이은 자리를 바꾼다.
    fn apply(
        &self,
        moves: &[(Arc<LibraryRecord>, PathBuf, u64)],
        new: Vec<LibraryRecord>,
        picked: bool,
    ) -> Result<(Vec<u64>, u32), AppError> {
        let library = self.library()?;
        let relinks: Vec<Relink> = moves
            .iter()
            .map(|(r, output, bytes)| Relink {
                id: r.id,
                output: output.clone(),
                bytes: *bytes,
                seen: (!picked).then(|| (r.output.clone(), r.replaced)),
            })
            .collect();
        let done = library.apply(&relinks, new)?;
        if !done.relinked.is_empty() {
            self.inner.manager.follow_relinked(&done.relinked);
        }
        Ok((done.relinked, done.added))
    }

    /// `dir` 한 층에서 지금 없는 기록의 파일을 찾아 잇고 그 수를 준다. 하나로 정해지지 않으면 잇지 않는다.
    fn link_siblings(&self, dir: &Path) -> u32 {
        let Some(library) = self.inner.manager.library() else {
            return 0;
        };
        let records: Vec<Arc<LibraryRecord>> = library
            .visible()
            .into_iter()
            .filter(|r| !r.replaced)
            .collect();
        let owned: HashSet<String> = library
            .records()
            .iter()
            .filter(|r| !r.replaced)
            .map(|r| output_key(&r.output))
            .collect();
        let names: HashSet<String> = records.iter().filter_map(|r| name_key(&r.output)).collect();
        let sizes: HashSet<u64> = records.iter().filter_map(|r| r.bytes).collect();
        let (probe, target) = (Arc::clone(&self.inner.probe), dir.to_path_buf());
        let limits = self.inner.limits;
        let max = limits.folder_files;
        let deadline = Instant::now() + limits.folder;
        let seen = self.inner.lanes.many(
            &dir_lane_key(dir),
            limits.folder + grace(limits, limits.folder),
            move |run, tx: &Sender<Seen>| {
                let stop = || run.abandoned() || Instant::now() >= deadline;
                let Ok(entries) = probe.read_dir(&target) else {
                    return;
                };
                let media = entries
                    .take_while(|_| !stop())
                    .flatten()
                    .filter(|e| e.kind == EntryKind::File && is_media(&e.path));
                for e in media.take(max) {
                    if stop() {
                        return;
                    }
                    let Some(name) = name_key(&e.path) else {
                        continue;
                    };
                    if owned.contains(&output_key(&e.path)) {
                        continue;
                    }
                    let Some(stat) = probe.stat(&e.path).ok().filter(|s| s.is_file) else {
                        continue;
                    };
                    if !names.contains(&name) && !sizes.contains(&stat.len) {
                        continue;
                    }
                    let seen = Seen {
                        name,
                        len: stat.len,
                        tags: probe.read_tags(&e.path).ok().flatten(),
                        path: e.path,
                    };
                    if tx.send(seen).is_err() {
                        return;
                    }
                }
            },
        );
        let Some((files, _)) = seen else {
            return 0;
        };
        let pairs: Vec<(usize, &Seen)> = records
            .iter()
            .enumerate()
            .flat_map(|(i, r)| files.iter().map(move |f| (i, r, f)))
            .filter(|(_, r, f)| is_moved(r, f))
            .map(|(i, _, f)| (i, f))
            .collect();
        // 짝이 있는 기록만 지금 없는지 본다
        let mut wanted: Vec<usize> = pairs.iter().map(|(i, _)| *i).collect();
        wanted.dedup();
        let candidates: Vec<Arc<LibraryRecord>> =
            wanted.iter().map(|&i| Arc::clone(&records[i])).collect();
        let missing: HashSet<usize> = wanted
            .into_iter()
            .zip(self.states(&candidates))
            .filter(|(_, s)| *s == LibraryFileState::Missing)
            .map(|(i, _)| i)
            .collect();
        let pairs: Vec<(usize, &Seen)> = pairs
            .into_iter()
            .filter(|(i, _)| missing.contains(i))
            .collect();
        let moves: Vec<_> = pairs
            .iter()
            .filter(|(i, f)| {
                let same = |(j, g): &&(usize, &Seen)| j == i || g.path == f.path;
                pairs.iter().filter(same).count() == 1
            })
            .map(|(i, f)| (Arc::clone(&records[*i]), f.path.clone(), f.len))
            .collect();
        if moves.is_empty() {
            return 0;
        }
        match self.apply(&moves, Vec::new(), false) {
            Ok((relinked, _)) => relinked.len() as u32,
            Err(e) => {
                tracing::warn!(code = ?e.code, "함께 옮긴 파일을 기록에 저장하지 못했다");
                0
            }
        }
    }

    // ----- 폴더에서 찾기 -----

    /// 폴더 고르는 창을 띄우기 전에 부른다. 기록을 고칠 수 없으면 `settings`, 이미 찾는 중이면 `invalidInput`이다.
    pub fn begin_scan(&self) -> Result<ScanTicket, AppError> {
        self.library()?.require_writable()?;
        if self.inner.scanning.swap(true, Ordering::SeqCst) {
            return Err(AppError::invalid_input("이미 폴더에서 찾는 중입니다"));
        }
        Ok(ScanTicket(Arc::clone(&self.inner.scanning)))
    }

    /// 고른 폴더에서 예전에 받은 파일을 찾아 기록에 잇거나 더한다. 시간을 넘기면 그때까지 찾은 것을 저장한다.
    pub fn scan(&self, _ticket: &ScanTicket, dir: &Path) -> Result<ScanResultDto, AppError> {
        let library = self.library()?;
        library.require_writable()?;
        let owned: HashSet<String> = library
            .records()
            .iter()
            .filter(|r| !r.replaced)
            .map(|r| output_key(&r.output))
            .collect();
        let limits = self.inner.limits;
        let (probe, target) = (Arc::clone(&self.inner.probe), dir.to_path_buf());
        let deadline = Instant::now() + limits.scan;
        let wait = limits.scan + grace(limits, limits.scan);
        let found = self
            .inner
            .lanes
            .many(&dir_lane_key(dir), wait, move |run, tx| {
                walk(&*probe, target, &owned, limits, deadline, run, tx);
            });
        let Some((found, finished)) = found else {
            let e = std::io::ErrorKind::TimedOut.into();
            return Err(map_io_error("read", dir, e).into());
        };
        let mut out = ScanResultDto {
            linked: 0,
            already: 0,
            no_address: 0,
            truncated: !finished,
        };
        let mut files = Vec::new();
        for f in found {
            match f {
                Found::Unreadable(e) if absent(&e) => return Err(AppError::file_missing(dir)),
                Found::Unreadable(e) => return Err(map_io_error("read", dir, e).into()),
                Found::Already => out.already += 1,
                Found::NoAddress => out.no_address += 1,
                Found::File(f) => files.push(*f),
                Found::Truncated => out.truncated = true,
            }
        }
        let (moves, new) = self.place(library, files, finished);
        let (relinked, added) = self.apply(&moves, new, false)?;
        out.linked = relinked.len() as u32 + added;
        tracing::info!(
            linked = out.linked,
            already = out.already,
            no_address = out.no_address,
            truncated = out.truncated,
            "폴더에서 예전 파일을 찾았다"
        );
        Ok(out)
    }

    /// 찾은 파일을 기존 기록에 이을 것과 새로 더할 것으로 나눈다.
    ///
    /// 찾다가 드라이브가 멈췄으면(`finished`가 거짓) 그 드라이브에 있던 기록의 파일이 옮겨진 것인지 볼 수 없다. 그런 기록과
    /// 맞는 파일은 더하지 않는다: 다음에 찾을 때 이을 수 있고, 지금 더하면 한 파일을 가리키던 기록이 둘이 된다.
    #[allow(clippy::type_complexity)] // 이을 것(기록·새 자리·크기)과 새 기록의 짝이다
    fn place(
        &self,
        library: &Library,
        files: Vec<FoundFile>,
        finished: bool,
    ) -> (Vec<(Arc<LibraryRecord>, PathBuf, u64)>, Vec<LibraryRecord>) {
        /// 크기나 이름이 맞는 정도. 둘 다 맞는 것을 먼저 잇는다
        fn score(r: &LibraryRecord, f: &FoundFile) -> usize {
            let size = r.bytes == Some(f.stat.len);
            let name = name_key(&r.output).is_some_and(|n| Some(n) == name_key(&f.path));
            usize::from(size) + usize::from(name)
        }

        let records = library.visible();
        let mut pairs: Vec<(usize, usize, usize)> = Vec::new();
        for (fi, f) in files.iter().enumerate() {
            let key = output_key(&f.path);
            for (ri, r) in records.iter().enumerate().filter(|(_, r)| f.is_of(r)) {
                // 다른 영상이 덮었던 자리에 원래 파일이 돌아와 있으면 그 기록이 먼저다
                let back = r.replaced && output_key(&r.output) == key;
                match score(r, f) {
                    _ if back => pairs.push((3, ri, fi)),
                    0 => {}
                    _ if r.replaced => {}
                    n => pairs.push((n, ri, fi)),
                }
            }
        }
        let mut wanted: Vec<usize> = pairs
            .iter()
            .filter(|(n, ..)| *n < 3)
            .map(|(_, ri, _)| *ri)
            .collect();
        wanted.sort_unstable();
        wanted.dedup();
        let candidates: Vec<Arc<LibraryRecord>> =
            wanted.iter().map(|&i| Arc::clone(&records[i])).collect();
        let states: HashMap<usize, LibraryFileState> =
            wanted.into_iter().zip(self.states(&candidates)).collect();
        let unsure: HashSet<usize> = pairs
            .iter()
            .filter(|(_, ri, _)| !finished && states.get(ri) == Some(&LibraryFileState::Unknown))
            .map(|(.., fi)| *fi)
            .collect();
        // 잘 맞는 것, 최근 기록부터
        pairs.sort_by_key(|&(n, ri, fi)| std::cmp::Reverse((n, ri, std::cmp::Reverse(fi))));
        let (mut by_record, mut by_file) = (HashSet::new(), HashMap::new());
        for (n, ri, fi) in pairs {
            if (n == 3 || states.get(&ri) == Some(&LibraryFileState::Missing))
                && !by_file.contains_key(&fi)
                && by_record.insert(ri)
            {
                by_file.insert(fi, ri);
            }
        }
        let now = now_secs();
        let (mut moves, mut new) = (Vec::new(), Vec::new());
        for (fi, f) in files.into_iter().enumerate() {
            match by_file.get(&fi) {
                Some(&ri) => moves.push((Arc::clone(&records[ri]), f.path, f.stat.len)),
                None if unsure.contains(&fi) => {}
                None => new.push(f.into_record(now)),
            }
        }
        (moves, new)
    }
}

/// 같은 폴더의 파일이 기록 `r`이 옮겨진 것인가: 이름과 (크기 또는 주소), 또는 주소와 크기.
fn is_moved(r: &LibraryRecord, f: &Seen) -> bool {
    if conflicts(r, &f.path, f.tags.as_ref()) {
        return false;
    }
    let size = r.bytes == Some(f.len);
    let address = f.tags.as_ref().is_some_and(|t| t.source.is_some());
    // 녹화의 주소는 채널뿐이라 같은 이름의 다른 방송일 수 있다. 크기까지 같아야 한다
    let address = address && (size || !matches!(r.content, ContentRef::Live { .. }));
    let name = name_key(&r.output).is_some_and(|n| n == f.name);
    (name && (size || address)) || (address && size)
}

/// 폴더를 얕은 곳부터 훑어 `tx`로 보낸다.
fn walk(
    probe: &dyn FileProbe,
    root: PathBuf,
    owned: &HashSet<String>,
    limits: Limits,
    deadline: Instant,
    run: &Run,
    tx: &Sender<Found>,
) {
    let mut level = vec![root];
    let mut files = 0;
    for depth in 1..=limits.scan_depth {
        let mut next = Vec::new();
        for dir in level {
            let entries = match probe.read_dir(&dir) {
                Ok(it) => it,
                Err(e) if depth == 1 => {
                    let _ = tx.send(Found::Unreadable(e));
                    return;
                }
                Err(_) => continue,
            };
            for entry in entries {
                if run.abandoned() {
                    return;
                }
                if Instant::now() >= deadline {
                    let _ = tx.send(Found::Truncated);
                    return;
                }
                let Ok(entry) = entry else {
                    continue;
                };
                match entry.kind {
                    EntryKind::Dir => next.push(entry.path),
                    EntryKind::File if is_media(&entry.path) => {
                        if files == limits.scan_files {
                            let _ = tx.send(Found::Truncated);
                            return;
                        }
                        files += 1;
                        if let Some(f) = look_into(probe, entry.path, owned)
                            && tx.send(f).is_err()
                        {
                            return;
                        }
                    }
                    EntryKind::File | EntryKind::Skip => {}
                }
            }
        }
        level = next;
    }
    if !level.is_empty() {
        let _ = tx.send(Found::Truncated);
    }
}

/// 파일 하나. 읽지 못한 것과 기록에 적을 수 없는 이름(유니코드가 아님)은 `None`이다(세지 않는다).
fn look_into(probe: &dyn FileProbe, path: PathBuf, owned: &HashSet<String>) -> Option<Found> {
    path.to_str()?;
    if owned.contains(&output_key(&path)) {
        return Some(Found::Already);
    }
    let stat = probe.stat(&path).ok().filter(|s| s.is_file)?;
    let mut tags = probe.read_tags(&path).ok()?.unwrap_or_default();
    Some(match tags.source.take() {
        Some(content) => Found::File(Box::new(FoundFile::new(path, stat, content, tags))),
        None => Found::NoAddress,
    })
}
