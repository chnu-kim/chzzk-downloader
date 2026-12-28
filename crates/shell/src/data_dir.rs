//! 앱 폴더 위치 결정과 옛 폴더(identifier 이름)에서의 이전. Tauri에 의존하지 않는다.
//!
//! 앱 identifier는 그대로 두고 Windows의 폴더 이름만 바꾼다. GUI는 창을 만들기 전에, CLI는 잠금을 쥐기 전에 같은
//! [`resolve`]를 부른다. 지키는 것은 하나다: **완료 표식을 쓰기 전에는 옛 원본이 유일한 진실이고, 쓴 뒤에는 새
//! 폴더가 유일한 진실이다.** 어디서 죽어도 다음 실행이 같은 규칙으로 이어 간다.
//!
//! - 새 버전끼리는 새 data 폴더의 [`MIGRATE_LOCK_FILE`]로, 옛 버전과는 옛 폴더의 `cli.lock` → `app.lock`으로 줄을 선다.
//!   옛 폴더가 있으면 옛 잠금을 쥔 뒤에만 옮길 것이 있는지 판단하고, 옛 파일은 옛 잠금을 쥔 동안에만 지운다.
//! - 표식([`MARKER_FILE`])은 상태가 둘이다. `copying`은 복사 중(새 폴더의 파일은 찌꺼기), `done`은 확정이다. 파일별
//!   sha256을 함께 적어, 찌꺼기와 사용자가 쓰던 파일을 가르고 이전 뒤 남은 옛 파일을 알아본다.
//!   표식의 내용이 깨졌으면 옛 원본과 비교해 정하고, 표식을 읽지 못하면(잠김·접근 거부) 아무것도 쓰거나 지우지 않는다.
//! - 옛 data의 하위 폴더(`downloads` 등)는 옮기지도 지우지도 않는다.
//!
//! 로그가 아직 없을 때 돌므로 결과를 [`Report`]로 돌려준다. 보고에는 파일 내용·해시·경로를 담지 않는다.

use std::fmt;
use std::fs::{File, OpenOptions, TryLockError};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use chzzk_core::credentials::CREDENTIALS_FILE;
use chzzk_core::fsutil::atomic_write;
use chzzk_core::settings::{LEGACY_BACKUP_FILE, SETTINGS_FILE};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::auth::SESSION_FILE;
use crate::crash::{CRASH_RECORD_FILE, EXIT_MARKER_FILE, PANIC_NOTE_FILE};
use crate::jobs::JOBS_FILE;
use crate::library::LIBRARY_FILE;
use crate::services::LEGACY_PENDING_FILE;
use crate::thumbs::KEPT_DIR;

/// 새 폴더 이름. NSIS 기본 설치 폴더와도 같은 이름이라, Local에서는 아래 하위 폴더 셋만 앱의 것이다.
pub const FOLDER_NAME: &str = "VOD Clip Downloader";
/// 새 data 폴더의 이전 표식 파일
pub const MARKER_FILE: &str = "data-dir.json";
/// 새 버전끼리 이전을 줄 세우는 잠금 파일(새 data 폴더)
pub const MIGRATE_LOCK_FILE: &str = "migrate.lock";

/// 옛 폴더의 잠금 파일. 앱의 `CLI_LOCK_FILE`·`INSTANCE_LOCK_FILE`과 같은 이름이고 쥐는 순서도 이 순서다.
const OLD_LOCK_FILES: [&str; 2] = ["cli.lock", "app.lock"];
/// WebView2가 localData 아래에 만드는 폴더
const WEBVIEW_DIR: &str = "EBWebView";
/// 앱이 캐시 폴더 아래에 쓰는 폴더(채널 목록·썸네일). 옛 배치는 캐시 폴더가 옛 Local 폴더라 이전할 때 이것만 지운다
pub const CACHE_SUBDIR: &str = "channels";
const MARKER_VERSION: u32 = 1;
/// 다른 새 버전의 이전을 기다리는 상한
const LOCK_WAIT: Duration = Duration::from_secs(10);
const LOCK_POLL: Duration = Duration::from_millis(50);
/// 표식을 읽지 못할 때 다시 읽어 보는 시간. 보통은 짧게, 이전을 정하는 자리(`migrate.lock`을 쥔 뒤)에서는 길게 본다.
const MARKER_WAIT_SHORT: Duration = Duration::from_millis(100);
const MARKER_WAIT: Duration = Duration::from_secs(3);
/// 앱 것이 아닌 파일은 이보다 크면 옮기지 않고 옛 폴더에 둔다(통째로 메모리에 읽으므로)
const UNKNOWN_FILE_MAX: u64 = 32 * 1024 * 1024;

/// 사용자 상태 파일. 앞의 둘은 로그인 비밀이라 옛 폴더에서 먼저 지운다.
const ESSENTIAL_FILES: [&str; 5] = [
    SESSION_FILE,
    CREDENTIALS_FILE,
    SETTINGS_FILE,
    JOBS_FILE,
    LIBRARY_FILE,
];
/// 앱이 data 루트에 만드는 나머지 파일(원자적 쓰기의 임시 파일을 알아보는 데 쓴다)
const OTHER_APP_FILES: [&str; 7] = [
    LEGACY_BACKUP_FILE,
    LEGACY_PENDING_FILE,
    EXIT_MARKER_FILE,
    PANIC_NOTE_FILE,
    CRASH_RECORD_FILE,
    ".window-state.json",
    MARKER_FILE,
];

/// 앱이 쓰는 폴더 한 벌. 이전은 `config == data`를 전제로 data 폴더만 옮긴다.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Layout {
    pub config: PathBuf,
    pub data: PathBuf,
    /// WebView 데이터 폴더의 부모
    pub local_data: PathBuf,
    pub cache: PathBuf,
    pub log: PathBuf,
}

/// 옛 배치와 새 배치.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Candidates {
    pub old: Layout,
    pub new: Layout,
}

/// Windows의 두 배치. `roaming`은 `%APPDATA%`, `local`은 `%LOCALAPPDATA%`다.
pub fn windows_candidates(roaming: &Path, local: &Path, identifier: &str) -> Candidates {
    let old_data = roaming.join(identifier);
    let old_local = local.join(identifier);
    let new_data = roaming.join(FOLDER_NAME);
    let new_local = local.join(FOLDER_NAME);
    Candidates {
        old: Layout {
            config: old_data.clone(),
            data: old_data,
            cache: old_local.clone(),
            log: old_local.join("logs"),
            local_data: old_local,
        },
        new: Layout {
            config: new_data.clone(),
            data: new_data,
            local_data: new_local.join("User Data"),
            cache: new_local.join("cache"),
            log: new_local.join("logs"),
        },
    }
}

/// 이번 실행이 쓸 배치.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Chosen {
    New,
    /// 옛 배치. 부른 쪽은 옛 `app.lock`을 쥐기 전에 옛 폴더에 쓰지 않고, 쥔 직후 [`migration_completed`]를 다시 본다.
    Old,
}

/// 그렇게 정한 이유.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reason {
    /// 옛 데이터가 없는 새 사용자
    Fresh,
    /// 이미 이전을 마쳤다
    AlreadyDone,
    /// 이번에 이전했다
    Migrated,
    /// 표식은 없거나 깨졌지만 새 폴더에 쓰던 데이터가 있어 덮지 않았다
    ExistingNewData,
    /// 옛 폴더와 새 폴더가 같은 곳이다(이름이 같거나 링크)
    SameFolder,
    /// 옛 버전이 실행 중이다
    OldInUse,
    /// 옛 폴더를 읽거나 잠글 수 없다
    OldUnreadable,
    /// 새 폴더를 만들거나 잠글 수 없다
    NewUnavailable,
    /// 복사·대조·표식 쓰기가 실패했다
    CopyFailed,
    /// 다른 새 버전을 기다리다 상한을 넘겼다
    WaitTimedOut,
    /// 표식이 있지만 읽지 못했다(잠김·접근 거부). 확정하지도 옮기지도 않았다
    MarkerUnreadable,
    /// 옮기지 않는 실행이다([`resolve_without_migration`])
    MigrationDisabled,
}

/// 로그에 남길 결과. 파일 이름·경로·내용은 담지 않는다.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Report {
    pub reason: Reason,
    /// 새 폴더로 옮긴 파일 수
    pub copied: usize,
    /// 옛 data에서 지운 파일 수
    pub removed: usize,
    /// 옛 data에 남긴 항목 수(모르는 것·바뀐 것·지우지 못한 것, 하위 폴더 포함)
    pub left: usize,
    /// 옛 폴더에 로그인 비밀 파일이 남았다
    pub secrets_left: bool,
    /// 새 로그 폴더로 옮긴 로그 수
    pub logs_moved: usize,
    /// 정리를 다음 실행으로 미뤘다(옛 버전·다른 새 버전이 쓰는 중이거나 지우기 실패. 실패한 복사의 사본을 못 지운 것 포함)
    pub cleanup_deferred: bool,
    /// 실패한 단계와 오류 종류
    pub error: Option<(&'static str, ErrorKind)>,
}

impl Report {
    fn new() -> Self {
        Report {
            reason: Reason::Fresh,
            copied: 0,
            removed: 0,
            left: 0,
            secrets_left: false,
            logs_moved: 0,
            cleanup_deferred: false,
            error: None,
        }
    }

    fn fail(&mut self, op: &'static str, e: &io::Error) {
        self.error.get_or_insert((op, e.kind()));
    }
}

impl fmt::Display for Report {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "reason={:?} copied={} removed={} left={} secrets_left={} logs_moved={} cleanup_deferred={}",
            self.reason,
            self.copied,
            self.removed,
            self.left,
            self.secrets_left,
            self.logs_moved,
            self.cleanup_deferred
        )?;
        match self.error {
            Some((op, kind)) => write!(f, " error={op}:{kind:?}"),
            None => Ok(()),
        }
    }
}

/// [`resolve`]의 결과.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Resolution {
    pub layout: Layout,
    pub chosen: Chosen,
    pub report: Report,
}

/// 쓸 배치를 정하고, 필요하면 옛 데이터를 옮긴다. 쥔 잠금은 모두 놓고 돌아온다.
///
/// 실패해도 패닉하지 않고 옛 배치를 돌려준다. 완료 표식이 읽히면 늘 [`Chosen::New`]다.
pub fn resolve(candidates: &Candidates) -> Resolution {
    resolve_using(candidates, LOCK_WAIT, &mut |_| Ok(()))
}

/// 옮기지도 지우지도 않고 쓸 배치만 고른다(개발 빌드). 이전이 끝난 PC면 새 배치, 아니면 옛 배치다.
pub fn resolve_without_migration(candidates: &Candidates) -> Resolution {
    let mut report = Report::new();
    let (chosen, layout) = if migration_completed(&candidates.new.data) {
        report.reason = Reason::AlreadyDone;
        (Chosen::New, &candidates.new)
    } else {
        report.reason = Reason::MigrationDisabled;
        (Chosen::Old, &candidates.old)
    };
    Resolution {
        layout: layout.clone(),
        chosen,
        report,
    }
}

/// 새 data 폴더가 확정됐는가. [`Chosen::Old`]로 정한 프로세스가 옛 `app.lock`을 쥔 직후 다시 본다.
///
/// 참이면 옛 폴더에 아무것도 쓰지 말고 잠금을 놓은 뒤, GUI는 자신을 다시 실행하고 CLI는 [`resolve`]를 다시 부른다.
pub fn migration_completed(new_data: &Path) -> bool {
    matches!(read_marker(new_data), Marker::Done(_))
}

/// 옛 폴더에서 옮겨 온 파일이 있는가: 폴더 이름을 바꾸기 전 버전부터 쓰던 사람이다.
pub fn moved_from_old(new_data: &Path) -> bool {
    matches!(read_marker(new_data), Marker::Done(files) if !files.is_empty())
}

/// 시험이 끼어드는 자리. 오류를 돌려주면 그 단계의 실패, 패닉하면 그 자리에서 죽은 것과 같다.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Step {
    OldLocked,
    CopyingMarked,
    BeforeCopy(String),
    Copied(String),
    BeforeDone,
    Done,
    BeforeRemove(String),
    BeforeLocal,
    LocksReleased,
}

type Hook<'a> = &'a mut dyn FnMut(Step) -> io::Result<()>;

fn resolve_using(c: &Candidates, wait: Duration, hook: Hook<'_>) -> Resolution {
    let mut report = Report::new();
    let chosen = decide(c, wait, &mut report, hook);
    Resolution {
        layout: match chosen {
            Chosen::New => c.new.clone(),
            Chosen::Old => c.old.clone(),
        },
        chosen,
        report,
    }
}

fn decide(c: &Candidates, wait: Duration, r: &mut Report, hook: Hook<'_>) -> Chosen {
    let (old, new) = (&c.old.data, &c.new.data);
    if old == new {
        r.reason = Reason::SameFolder;
        return Chosen::New;
    }
    // 확정된 뒤의 보통 실행: 기다리지 않는다. 정리는 줄이 비어 있을 때만 한다.
    if let Marker::Done(files) = read_marker(new) {
        r.reason = Reason::AlreadyDone;
        match FileLock::try_acquire(&new.join(MIGRATE_LOCK_FILE)) {
            Ok(Some(_guard)) => clean_old(c, &files, None, r, hook),
            _ => r.cleanup_deferred = true,
        }
        return Chosen::New;
    }
    if let Err(e) = std::fs::create_dir_all(new) {
        return keep_old(r, Reason::NewUnavailable, "create_new", &e);
    }
    let deadline = Instant::now() + wait;
    let _guard = loop {
        match FileLock::try_acquire(&new.join(MIGRATE_LOCK_FILE)) {
            Ok(Some(g)) => break g,
            Ok(None) => {}
            Err(e) => return keep_old(r, Reason::NewUnavailable, "migrate_lock", &e),
        }
        // 이전은 끝났고 정리만 하는 중이면 더 기다리지 않는다.
        if matches!(read_marker(new), Marker::Done(_)) {
            r.reason = Reason::AlreadyDone;
            r.cleanup_deferred = true;
            return Chosen::New;
        }
        if Instant::now() >= deadline {
            r.reason = Reason::WaitTimedOut;
            return Chosen::Old;
        }
        std::thread::sleep(LOCK_POLL);
    };
    if same_place(old, new) {
        r.reason = Reason::SameFolder;
        return Chosen::New;
    }
    // 표식을 읽지 못하면 복사 중이었는지 확정이었는지 모른다. 이번 실행에서는 쓰지도 지우지도 않고 고르기만 한다.
    let mut unreadable = false;
    let mut broken = false;
    let pending = match read_marker_within(new, wait.min(MARKER_WAIT)) {
        Marker::Done(files) => {
            r.reason = Reason::AlreadyDone;
            clean_old(c, &files, None, r, hook);
            return Chosen::New;
        }
        Marker::Copying(files) => files,
        Marker::Absent => Vec::new(),
        // 깨졌다. 복사 중이었을 수도 있으므로 아래에서 옛 원본과 비교해 정한다.
        Marker::Broken => {
            broken = true;
            Vec::new()
        }
        Marker::Unreadable(e) => {
            r.fail("read_marker", &e);
            unreadable = true;
            Vec::new()
        }
    };

    // 새 WebView 폴더를 쓸 수 없으면 창이 열리지 않는다. 확정하기 전에 본다(깨진 표식은 이미 확정이었을 수 있어 뺀다).
    if !unreadable
        && !broken
        && let Err(e) = ensure_writable(&c.new.local_data)
    {
        return keep_old(r, Reason::NewUnavailable, "new_local", &e);
    }

    // 확실히 없을 때만 새 사용자다. 접근 거부·끊긴 리디렉션 같은 오류로 표식을 남기면 다시는 옮기지 못한다.
    match std::fs::symlink_metadata(old) {
        Err(e) if e.kind() == ErrorKind::NotFound => {
            if unreadable {
                r.reason = Reason::MarkerUnreadable;
                return Chosen::New;
            }
            if broken && ESSENTIAL_FILES.iter().any(|n| exists(&new.join(n))) {
                adopt_new(c, None, r, hook);
                return Chosen::New;
            }
            return finish_fresh(c, &pending, None, r, hook);
        }
        Err(e) => return keep_old(r, Reason::OldUnreadable, "stat_old", &e),
        Ok(_) => {}
    }
    let locks = match OldLocks::try_acquire(old) {
        Ok(Some(l)) => l,
        Ok(None) => {
            r.reason = Reason::OldInUse;
            return Chosen::Old;
        }
        Err(e) => return keep_old(r, Reason::OldUnreadable, "old_lock", &e),
    };
    if let Err(e) = hook(Step::OldLocked) {
        return keep_old(r, Reason::OldUnreadable, "old_lock", &e);
    }
    let mut items = match scan_old(old) {
        Ok(i) => i,
        Err(e) => return keep_old(r, Reason::OldUnreadable, "read_old", &e),
    };
    // 옛것도 우리가 복사한 것도 아닌 사용자 파일이 새 폴더에 있으면 표식을 잃은 것이다. 덮지 않는다.
    let foreign = match has_foreign_data(new, &items, &pending) {
        Ok(f) => f,
        Err(e) => return keep_old(r, Reason::CopyFailed, "read_new", &e),
    };
    if unreadable {
        r.reason = Reason::MarkerUnreadable;
        r.cleanup_deferred = true;
        // 새 폴더를 지금 쓰는 실행이 있으면 확정된 것이다. 옛 폴더로 갈라지지 않는다.
        return if foreign || items.is_empty() || in_use(new) {
            Chosen::New
        } else {
            Chosen::Old
        };
    }
    if foreign {
        adopt_new(c, Some(locks), r, hook);
        return Chosen::New;
    }
    keep_users_files(new, &mut items, &pending);
    if items.is_empty() {
        return finish_fresh(c, &pending, Some(locks), r, hook);
    }
    let mut placed = Vec::new();
    match copy_all(new, &items, &pending, &mut placed, hook) {
        Ok(files) => {
            r.reason = Reason::Migrated;
            r.copied = files.len();
            let _ = hook(Step::Done);
            clean_old(c, &files, Some(locks), r, hook);
            Chosen::New
        }
        Err((op, e)) => {
            // 이번 실행은 옛 폴더만 쓴다. 거기서 로그아웃해도 남을 로그인 비밀의 사본을 두고 가지 않는다.
            // `copying` 표식은 남긴다: 다음 실행이 그대로 이어 간다.
            if !discard_copies(new, &items, &pending, &placed) {
                r.cleanup_deferred = true;
            }
            keep_old(r, Reason::CopyFailed, op, &e)
        }
    }
}

fn keep_old(r: &mut Report, reason: Reason, op: &'static str, e: &io::Error) -> Chosen {
    r.reason = reason;
    r.fail(op, e);
    Chosen::Old
}

/// 옮길 것이 없다: 중단된 이전의 사본을 치우고 표식을 쓴다. 원본이 그 사이 지워졌으면(제거기의 데이터 지우기) 사본의
/// 로그인이 되살아나면 안 된다. 치우지 못하면 확정하지 않는다.
fn finish_fresh(
    c: &Candidates,
    pending: &[Entry],
    locks: Option<OldLocks>,
    r: &mut Report,
    hook: Hook<'_>,
) -> Chosen {
    remove_app_temps(&c.new.data);
    if !discard_copies(&c.new.data, &[], pending, &[]) {
        r.cleanup_deferred = true;
        return keep_old(
            r,
            Reason::CopyFailed,
            "remove_stale",
            &ErrorKind::PermissionDenied.into(),
        );
    }
    if let Err(e) = write_marker(&c.new.data, State::Done, &[]) {
        return keep_old(r, Reason::NewUnavailable, "marker", &e);
    }
    r.reason = Reason::Fresh;
    clean_old(c, &[], locks, r, hook);
    Chosen::New
}

/// 새 폴더에 있던 데이터를 그대로 확정한다. 표식을 못 써도 새 폴더를 쓴다(다음 실행이 같은 판단을 한다).
fn adopt_new(c: &Candidates, locks: Option<OldLocks>, r: &mut Report, hook: Hook<'_>) {
    r.reason = Reason::ExistingNewData;
    match write_marker(&c.new.data, State::Done, &[]) {
        Ok(()) => clean_old(c, &[], locks, r, hook),
        Err(e) => {
            r.fail("marker", &e);
            r.cleanup_deferred = true;
        }
    }
}

// ---- 표식 ----

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum State {
    Copying,
    Done,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Entry {
    name: String,
    len: u64,
    sha256: String,
}

#[derive(Serialize, Deserialize)]
struct MarkerFile {
    version: u32,
    state: State,
    #[serde(default)]
    files: Vec<Entry>,
}

enum Marker {
    Absent,
    /// 읽었지만 내용이 깨졌다
    Broken,
    /// 있지만 읽지 못했다(잠김·접근 거부 등). 상태를 모른다
    Unreadable(io::Error),
    Copying(Vec<Entry>),
    Done(Vec<Entry>),
}

fn read_marker(new: &Path) -> Marker {
    read_marker_within(new, MARKER_WAIT_SHORT)
}

/// 다른 프로세스가 표식을 바꾸는 순간이나 백신이 잡은 순간의 일시 오류는 `wait`까지 다시 읽는다.
fn read_marker_within(new: &Path, wait: Duration) -> Marker {
    let path = new.join(MARKER_FILE);
    let deadline = Instant::now() + wait;
    loop {
        match std::fs::read(&path) {
            Ok(b) => {
                return match serde_json::from_slice::<MarkerFile>(&b) {
                    Ok(m) if m.state == State::Done => Marker::Done(m.files),
                    Ok(m) => Marker::Copying(m.files),
                    Err(_) => Marker::Broken,
                };
            }
            Err(e) if e.kind() == ErrorKind::NotFound => return Marker::Absent,
            Err(e) if Instant::now() >= deadline => return Marker::Unreadable(e),
            Err(_) => std::thread::sleep(Duration::from_millis(20)),
        }
    }
}

fn write_marker(new: &Path, state: State, files: &[Entry]) -> io::Result<()> {
    let bytes = serde_json::to_vec(&MarkerFile {
        version: MARKER_VERSION,
        state,
        files: files.to_vec(),
    })?;
    atomic_write(&new.join(MARKER_FILE), &bytes).map_err(core_io)
}

fn core_io(e: chzzk_core::Error) -> io::Error {
    match e {
        chzzk_core::Error::Io { source, .. } => source,
        chzzk_core::Error::DiskFull { .. } => ErrorKind::StorageFull.into(),
        chzzk_core::Error::FileTooLarge { .. } => ErrorKind::FileTooLarge.into(),
        chzzk_core::Error::FileLocked { .. } => ErrorKind::ResourceBusy.into(),
        _ => ErrorKind::Other.into(),
    }
}

// ---- 잠금 ----

/// 배타 파일 잠금. 놓을 때 명시적으로 푼다(Windows는 핸들을 닫는 것만으로는 늦게 풀릴 수 있다).
struct FileLock(File);

impl FileLock {
    /// 다른 프로세스가 쥐고 있으면 `None`. 폴더는 만들지 않는다.
    fn try_acquire(path: &Path) -> io::Result<Option<FileLock>> {
        let f = OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(path)?;
        match f.try_lock() {
            Ok(()) => Ok(Some(FileLock(f))),
            Err(TryLockError::WouldBlock) => Ok(None),
            Err(TryLockError::Error(e)) => Err(e),
        }
    }
}

impl Drop for FileLock {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

/// 옛 폴더의 잠금 둘. 필드 순서대로 놓이므로 `app.lock`을 먼저 놓는다(앱의 `CliLocks`와 같은 순서).
struct OldLocks {
    _app: FileLock,
    _cli: FileLock,
}

impl OldLocks {
    fn try_acquire(old: &Path) -> io::Result<Option<OldLocks>> {
        let [cli, app] = OLD_LOCK_FILES;
        let Some(cli) = FileLock::try_acquire(&old.join(cli))? else {
            return Ok(None);
        };
        let Some(app) = FileLock::try_acquire(&old.join(app))? else {
            return Ok(None);
        };
        Ok(Some(OldLocks {
            _app: app,
            _cli: cli,
        }))
    }
}

// ---- 복사 ----

struct Item {
    entry: Entry,
    bytes: Vec<u8>,
}

/// 옛 data 루트에서 옮길 파일을 읽는다. 옛 잠금을 쥔 채 부른다.
fn scan_old(old: &Path) -> io::Result<Vec<Item>> {
    let mut items = Vec::new();
    for e in std::fs::read_dir(old)? {
        let e = e?;
        // 이름이 UTF-8이 아니면 앱이 만든 파일이 아니다. 그대로 둔다.
        let Ok(name) = e.file_name().into_string() else {
            continue;
        };
        if is_reserved(&name) || is_app_temp(&name) {
            continue;
        }
        let meta = std::fs::symlink_metadata(e.path())?;
        let essential = is_one_of(&name, &ESSENTIAL_FILES);
        if !is_plain_file(&meta) {
            if essential {
                // 링크로 바꿔 둔 설정 등을 빼고 옮기면 사용자 데이터가 사라져 보인다. 옛 폴더를 계속 쓴다.
                return Err(ErrorKind::Unsupported.into());
            }
            continue;
        }
        if meta.len() > UNKNOWN_FILE_MAX && !essential && !is_one_of(&name, &OTHER_APP_FILES) {
            continue;
        }
        let bytes = std::fs::read(e.path())?;
        items.push(Item {
            entry: entry_of(name, &bytes),
            bytes,
        });
    }
    items.sort_by(|a, b| a.entry.name.cmp(&b.entry.name));
    Ok(items)
}

/// 새 폴더에 옛것과도, 중단된 이전이 복사해 둔 것과도 다른 사용자 상태 파일이 있는가.
fn has_foreign_data(new: &Path, items: &[Item], pending: &[Entry]) -> io::Result<bool> {
    for name in ESSENTIAL_FILES {
        let bytes = match std::fs::read(new.join(name)) {
            Ok(b) => b,
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        };
        let found = entry_of(name.to_owned(), &bytes);
        if !items
            .iter()
            .map(|i| &i.entry)
            .chain(pending)
            .any(|e| same_entry(e, &found))
        {
            return Ok(true);
        }
    }
    Ok(false)
}

/// 새 폴더에 같은 이름으로 이미 있는 사용자 파일(앱 것도, 중단된 이전의 사본도 아닌 것)은 덮지 않는다. 옮길 목록에서
/// 빼서 옛 폴더의 것은 그 자리에 남긴다.
fn keep_users_files(new: &Path, items: &mut Vec<Item>, pending: &[Entry]) {
    items.retain(|i| {
        let name = &i.entry.name;
        let to = new.join(name);
        is_one_of(name, &ESSENTIAL_FILES)
            || (is_one_of(name, &OTHER_APP_FILES) && !is_one_of(name, &[LEGACY_BACKUP_FILE]))
            || !exists(&to)
            || pending
                .iter()
                .any(|p| p.name.eq_ignore_ascii_case(name) && file_matches(&to, p))
    });
}

/// 폴더를 만들고 파일을 쓸 수 있는지 본다.
fn ensure_writable(dir: &Path) -> io::Result<()> {
    std::fs::create_dir_all(dir)?;
    // 이미 있는 파일은 건드리지 않는다(`create_new`는 있으면 실패한다). 다른 이름으로 다시 해 보고, 써 보지 못했으면 실패다
    for n in 0..8 {
        let probe = dir.join(format!(".write-test-{}-{n}", std::process::id()));
        let mut f = match File::create_new(&probe) {
            Ok(f) => f,
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        };
        let wrote = io::Write::write_all(&mut f, b"x");
        drop(f);
        return wrote.and(std::fs::remove_file(&probe));
    }
    Err(ErrorKind::AlreadyExists.into())
}

/// 이 data 폴더를 지금 쓰는 앱이나 명령줄이 있는가. 잠금 파일을 새로 만들지 않는다.
fn in_use(data: &Path) -> bool {
    OLD_LOCK_FILES.iter().any(|n| {
        let p = data.join(n);
        exists(&p) && !matches!(FileLock::try_acquire(&p), Ok(Some(_)))
    })
}

/// 모두 복사하고 완료 표식까지 쓴다. `pending`은 중단된 이전이 복사하려던 목록이고, `placed`에는 새 폴더에 놓은 파일
/// 이름을 남긴다(실패하면 [`discard_copies`]가 지운다).
fn copy_all(
    new: &Path,
    items: &[Item],
    pending: &[Entry],
    placed: &mut Vec<String>,
    hook: Hook<'_>,
) -> Result<Vec<Entry>, (&'static str, io::Error)> {
    let files: Vec<Entry> = items.iter().map(|i| i.entry.clone()).collect();
    remove_app_temps(new);
    // 앞선 이전이 실제로 복사해 둔 것만 추린다. 새 목록과 함께 적어 두어야 다시 중단돼도 찌꺼기로 알아본다.
    let mut noted = files.clone();
    for p in pending {
        if noted.contains(p) || !file_matches(&new.join(&p.name), p) {
            continue;
        }
        if items.iter().any(|i| i.entry.name == p.name) {
            noted.push(p.clone());
        } else {
            // 그 사이 옛 폴더에서 없어진 파일(로그아웃 등)을 되살리지 않는다.
            std::fs::remove_file(new.join(&p.name)).map_err(|e| ("remove_stale", e))?;
        }
    }
    write_marker(new, State::Copying, &noted).map_err(|e| ("marker", e))?;
    hook(Step::CopyingMarked).map_err(|e| ("marker", e))?;
    for i in items {
        let to = new.join(&i.entry.name);
        hook(Step::BeforeCopy(i.entry.name.clone())).map_err(|e| ("copy", e))?;
        // 임시 이름에 쓰기 → sync → rename. 표식은 모든 대조 뒤에 쓰므로 rename 뒤에 다시 읽어 대조해도 된다.
        atomic_write(&to, &i.bytes).map_err(|e| ("copy", core_io(e)))?;
        placed.push(i.entry.name.clone());
        let back = std::fs::read(&to).map_err(|e| ("verify", e))?;
        if back != i.bytes {
            return Err(("verify", ErrorKind::InvalidData.into()));
        }
        hook(Step::Copied(i.entry.name.clone())).map_err(|e| ("copy", e))?;
    }
    hook(Step::BeforeDone).map_err(|e| ("marker", e))?;
    write_marker(new, State::Done, &files).map_err(|e| ("marker", e))?;
    Ok(files)
}

/// 실패한 이전이 새 폴더에 둔 사본을 지운다(로그인 비밀 먼저). 이번에 놓은 파일과, 앞서 중단된 이전이 놓은 그대로인
/// 파일만이다. 원본은 모두 옛 폴더에 있다. 하나라도 남거나, 읽지 못해 사본인지 알 수 없으면 거짓.
fn discard_copies(new: &Path, items: &[Item], pending: &[Entry], placed: &[String]) -> bool {
    let mut ok = true;
    let mut names: Vec<&str> = Vec::new();
    for e in items.iter().map(|i| &i.entry).chain(pending) {
        if placed.contains(&e.name) {
            names.push(&e.name);
            continue;
        }
        match read_matches(&new.join(&e.name), e) {
            Ok(true) => names.push(&e.name),
            Ok(false) => {}
            Err(_) => ok = false,
        }
    }
    names.sort_by_key(|n| (essential_rank(n), *n));
    names.dedup();
    for n in names {
        ok &= std::fs::remove_file(new.join(n)).is_ok();
    }
    ok
}

// ---- 정리 ----

/// 확정 뒤 옛 폴더를 정리한다. 옛 data 폴더가 있으면 옛 잠금을 쥔 동안에만 지우고, 실패는 다음 실행에 맡긴다.
fn clean_old(
    c: &Candidates,
    files: &[Entry],
    locks: Option<OldLocks>,
    r: &mut Report,
    hook: Hook<'_>,
) {
    let (old, new) = (&c.old.data, &c.new.data);
    let data_exists = match std::fs::symlink_metadata(old) {
        Ok(_) => true,
        Err(e) if e.kind() == ErrorKind::NotFound => false,
        Err(e) => {
            r.fail("clean_old", &e);
            r.cleanup_deferred = true;
            return;
        }
    };
    if data_exists && same_place(old, new) {
        return;
    }
    let mut held = locks;
    if data_exists {
        if held.is_none() {
            // 지울 것이 없는데 시작할 때마다 옛 잠금을 건드리지 않는다.
            if removable(old, new, files).is_empty()
                && !has_only_locks(old)
                && !has_old_local(c)
                && !exists(&old.join(KEPT_DIR))
            {
                count_left(old, r);
                return;
            }
            held = match OldLocks::try_acquire(old) {
                Ok(Some(l)) => Some(l),
                Ok(None) => {
                    r.cleanup_deferred = true;
                    return;
                }
                Err(e) => {
                    r.fail("old_lock", &e);
                    r.cleanup_deferred = true;
                    return;
                }
            };
        }
        for name in removable(old, new, files) {
            match hook(Step::BeforeRemove(name.clone()))
                .and_then(|()| std::fs::remove_file(old.join(&name)))
            {
                Ok(()) => r.removed += 1,
                Err(e) => {
                    r.fail("remove_old", &e);
                    r.cleanup_deferred = true;
                }
            }
        }
    }
    move_kept_thumbs(old, new, r);
    let _ = hook(Step::BeforeLocal);
    clean_local(c, r);
    // 쥔 채로는 잠금 파일이 지워지지 않아 폴더가 남을 수 있다. 놓은 뒤, 잠금 파일만 남았을 때만 지운다.
    drop(held);
    let _ = hook(Step::LocksReleased);
    if data_exists {
        if has_only_locks(old) {
            for n in OLD_LOCK_FILES {
                let _ = std::fs::remove_file(old.join(n));
            }
            remove_empty_dir(old);
        }
        count_left(old, r);
    }
}

/// 옛 data에서 지워도 되는 파일: 옮긴 내용 그대로이거나, 지금 새 폴더의 것과 같거나, 앱의 쓰다 만 임시 파일.
/// 새 폴더의 파일은 이전 뒤 바뀌므로(토큰 갱신) 표식의 해시로도 본다. 이때 새 폴더에 그 이름의 일반 파일이 없으면 옛것이 마지막
/// 사본이라 남긴다. 로그인 비밀은 새 폴더에서 로그아웃해 없는 것일 수 있어 그래도 지운다. 로그인 비밀이 앞에 온다.
fn removable(old: &Path, new: &Path, files: &[Entry]) -> Vec<String> {
    let Ok(dir) = std::fs::read_dir(old) else {
        return Vec::new();
    };
    let mut names: Vec<String> = dir
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let meta = std::fs::symlink_metadata(e.path()).ok()?;
            if is_reserved(&name) || !is_plain_file(&meta) {
                return None;
            }
            let ok = is_app_temp(&name)
                || (is_one_of(&name, &[SESSION_FILE, CREDENTIALS_FILE])
                    || std::fs::symlink_metadata(new.join(&name)).is_ok_and(|m| is_plain_file(&m)))
                    && files
                        .iter()
                        .any(|f| f.name == name && file_matches(&e.path(), f))
                || same_file_content(&e.path(), &new.join(&name));
            ok.then_some(name)
        })
        .collect();
    names.sort_by_key(|n| (essential_rank(n), n.clone()));
    names
}

/// 지우는 순서. 로그인 비밀(과 그 임시 파일)이 앞이다.
fn essential_rank(name: &str) -> usize {
    ESSENTIAL_FILES
        .iter()
        .position(|e| name == *e || is_temp_of(name, e))
        .unwrap_or(ESSENTIAL_FILES.len())
}

/// 받은 기록·녹화의 그림을 새 폴더로 옮긴다. 옛 배치를 쓰며 이 기능이 있는 버전을 켠 적이 있을 때만 있다. 새 폴더에 같은
/// 이름이 있으면 같은 그림이므로 그대로 둔다. 방송 그림은 다시 받을 수 없어 하위 폴더 중 이것만 옮긴다.
fn move_kept_thumbs(old: &Path, new: &Path, r: &mut Report) {
    let (from, to) = (old.join(KEPT_DIR), new.join(KEPT_DIR));
    if !std::fs::symlink_metadata(&from).is_ok_and(|m| m.is_dir() && !is_reparse(&m)) {
        return;
    }
    let done = (|| {
        std::fs::create_dir_all(&to)?;
        for e in std::fs::read_dir(&from)? {
            let e = e?;
            if !is_plain_file(&std::fs::symlink_metadata(e.path())?) {
                continue;
            }
            let dest = to.join(e.file_name());
            if exists(&dest) {
                std::fs::remove_file(e.path())?;
            } else {
                std::fs::rename(e.path(), dest)?;
            }
        }
        Ok(())
    })();
    if let Err(e) = done {
        r.fail("move_thumbs", &e);
        r.cleanup_deferred = true;
    }
    remove_empty_dir(&from);
}

/// 옛 Local: 로그를 옮기고 `EBWebView`를 지운다. `logs`는 비었을 때만 지운다(하위 폴더나 옮기지 못한 로그가 있으면 둔다).
fn clean_local(c: &Candidates, r: &mut Report) {
    let root = &c.old.local_data;
    if !exists(root) || same_place(root, &c.new.local_data) || same_place(&c.old.log, &c.new.log) {
        return;
    }
    let (moved, failed) = move_logs(&c.old.log, &c.new.log);
    r.logs_moved += moved;
    if let Some(e) = failed {
        r.fail("move_logs", &e);
        r.cleanup_deferred = true;
    }
    remove_empty_dir(&c.old.log);
    for dir in [WEBVIEW_DIR, CACHE_SUBDIR] {
        // `remove_dir_all`은 링크를 따라가지 않는다.
        match std::fs::remove_dir_all(root.join(dir)) {
            Ok(()) => {}
            Err(e) if e.kind() == ErrorKind::NotFound => {}
            Err(e) => {
                r.fail("remove_local", &e);
                r.cleanup_deferred = true;
            }
        }
    }
    remove_empty_dir(root);
}

/// 로그 파일을 옮기고 옮긴 수와 첫 실패를 돌려준다. 같은 이름이 이미 있으면 덮지 않고 이름을 바꿔 옮긴다.
fn move_logs(from: &Path, to: &Path) -> (usize, Option<io::Error>) {
    if !std::fs::symlink_metadata(from).is_ok_and(|m| m.is_dir() && !is_reparse(&m)) {
        return (0, None);
    }
    let (mut moved, mut failed) = (0, None);
    let dir = match std::fs::read_dir(from) {
        Ok(d) => d,
        Err(e) => return (0, Some(e)),
    };
    for e in dir {
        let r = e.and_then(|e| {
            if !is_plain_file(&std::fs::symlink_metadata(e.path())?) {
                return Ok(0);
            }
            std::fs::create_dir_all(to)?;
            std::fs::rename(e.path(), free_log_path(to, Path::new(&e.file_name()))?)?;
            Ok(1)
        });
        match r {
            Ok(n) => moved += n,
            Err(e) => {
                failed.get_or_insert(e);
            }
        }
    }
    (moved, failed)
}

/// `to`에서 비어 있는 이름. 겹치면 확장자 앞에 `.old`를 붙인다(로그의 보관 개수 정리가 앞뒤 이름으로 찾으므로 끝은 둔다).
fn free_log_path(to: &Path, name: &Path) -> io::Result<PathBuf> {
    let stem = name.file_stem().unwrap_or_default();
    (0..100)
        .map(|i| {
            if i == 0 {
                return to.join(name);
            }
            let mut n = stem.to_os_string();
            n.push(".old");
            if i > 1 {
                n.push(i.to_string());
            }
            if let Some(x) = name.extension() {
                n.push(".");
                n.push(x);
            }
            to.join(n)
        })
        .find(|p| !exists(p))
        .ok_or_else(|| ErrorKind::AlreadyExists.into())
}

fn has_old_local(c: &Candidates) -> bool {
    exists(&c.old.local_data.join(WEBVIEW_DIR)) || exists(&c.old.log)
}

/// 비었거나 잠금 파일만 있는가.
fn has_only_locks(old: &Path) -> bool {
    std::fs::read_dir(old).is_ok_and(|mut d| {
        d.all(|e| {
            e.is_ok_and(|e| {
                e.file_name()
                    .to_str()
                    .is_some_and(|n| is_one_of(n, &OLD_LOCK_FILES))
            })
        })
    })
}

fn count_left(old: &Path, r: &mut Report) {
    let names = std::fs::read_dir(old)
        .map(|d| d.flatten().map(|e| e.file_name()).collect::<Vec<_>>())
        .unwrap_or_default();
    let left = |n: &std::ffi::OsString| n.to_str().is_none_or(|n| !is_one_of(n, &OLD_LOCK_FILES));
    r.left = names.iter().filter(|n| left(n)).count();
    r.secrets_left = names
        .iter()
        .filter_map(|n| n.to_str())
        .any(|n| is_one_of(n, &[SESSION_FILE, CREDENTIALS_FILE]));
}

/// 빈 폴더만 지운다. 폴더 자체가 링크면 링크를 지우게 되므로 두고 간다.
fn remove_empty_dir(dir: &Path) {
    if std::fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && !is_reparse(&m)) {
        let _ = std::fs::remove_dir(dir);
    }
}

/// 중단된 이전이 새 폴더에 남긴 임시 파일을 지운다. `migrate.lock`을 쥐고 확정 전일 때만 부른다.
fn remove_app_temps(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for e in entries.flatten() {
        if e.file_name().to_str().is_some_and(is_app_temp) {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

// ---- 파일 판정 ----

fn entry_of(name: String, bytes: &[u8]) -> Entry {
    Entry {
        name,
        len: bytes.len() as u64,
        sha256: Sha256::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect(),
    }
}

fn same_entry(a: &Entry, b: &Entry) -> bool {
    a.name.eq_ignore_ascii_case(&b.name) && a.len == b.len && a.sha256 == b.sha256
}

/// 보통 파일이고 내용이 `want`와 같은가. 크기가 다르면 읽지 않는다.
fn file_matches(path: &Path, want: &Entry) -> bool {
    read_matches(path, want).unwrap_or(false)
}

/// `file_matches`와 같되 읽지 못한 것을 다르다고 하지 않는다. 없으면 거짓이다.
fn read_matches(path: &Path, want: &Entry) -> io::Result<bool> {
    let read = || -> io::Result<bool> {
        let m = std::fs::symlink_metadata(path)?;
        if !is_plain_file(&m) || m.len() != want.len {
            return Ok(false);
        }
        Ok(entry_of(want.name.clone(), &std::fs::read(path)?) == *want)
    };
    match read() {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        r => r,
    }
}

fn same_file_content(a: &Path, b: &Path) -> bool {
    let len = |p: &Path| {
        std::fs::symlink_metadata(p)
            .ok()
            .filter(is_plain_file)
            .map(|m| m.len())
    };
    let Some(n) = len(a) else { return false };
    n <= UNKNOWN_FILE_MAX
        && len(b) == Some(n)
        && matches!((std::fs::read(a), std::fs::read(b)), (Ok(x), Ok(y)) if x == y)
}

/// 있는가(링크는 따라가지 않는다). 확인할 수 없으면 있는 것으로 본다.
fn exists(path: &Path) -> bool {
    !matches!(std::fs::symlink_metadata(path), Err(e) if e.kind() == ErrorKind::NotFound)
}

/// 두 경로가 실제로 같은 폴더인가. 링크로 이어져 있으면 정리가 유일한 사본을 지운다.
fn same_place(a: &Path, b: &Path) -> bool {
    a == b
        || matches!((std::fs::canonicalize(a), std::fs::canonicalize(b)), (Ok(x), Ok(y)) if x == y)
}

fn is_plain_file(m: &std::fs::Metadata) -> bool {
    m.is_file() && !is_reparse(m)
}

#[cfg(windows)]
fn is_reparse(m: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_reparse(m: &std::fs::Metadata) -> bool {
    m.file_type().is_symlink()
}

fn is_one_of(name: &str, list: &[&str]) -> bool {
    list.iter().any(|l| name.eq_ignore_ascii_case(l))
}

/// 옮기지 않는 이름: 옛 잠금과 이 모듈의 파일
fn is_reserved(name: &str) -> bool {
    is_one_of(name, &OLD_LOCK_FILES) || is_one_of(name, &[MARKER_FILE, MIGRATE_LOCK_FILE])
}

/// 앱 파일을 원자적으로 쓰다 만 임시 파일인가(코어 `atomic_write`의 `{이름}.XXXXXX.tmp`).
fn is_app_temp(name: &str) -> bool {
    ESSENTIAL_FILES
        .iter()
        .chain(&OTHER_APP_FILES)
        .any(|f| is_temp_of(name, f))
}

fn is_temp_of(name: &str, file: &str) -> bool {
    name.strip_prefix(file)
        .and_then(|r| r.strip_prefix('.'))
        .and_then(|r| r.strip_suffix(".tmp"))
        .is_some_and(|r| r.len() == 6 && r.bytes().all(|b| b.is_ascii_alphanumeric()))
}

#[cfg(test)]
mod tests;
