//! 썸네일 받기·캐시와 앱 전용 주소 `thumb:`(docs/design/features/channel-library.md §5.5, app.md 구현 중 변경 983).
//!
//! - 화면은 **셸이 목록에서 본 그림만** 가리킬 수 있다. 주소는 영상 번호·클립 ID·방송 번호·채널 ID뿐이고(`/v/…`·`/c/…`·`/l/…`·`/p/…`),
//!   원본 주소는 화면으로 나가지 않으며 화면이 원본 주소를 줄 길도 없다.
//! - 받는 규칙(허용한 서버의 `https`, 크기 상한, 쿠키 없음, 이동 거르기)은 코어 `Chzzk::fetch_thumbnail`이 지킨다.
//! - 두 곳에 둔다. **캐시**는 다시 받을 수 있는 그림이고 상한을 넘으면 오래 안 본 것부터 지운다. **남기는 그림**
//!   (`{app_data_dir}/thumbs`)은 받은 기록과 녹화의 그림이라 캐시를 비워도 남고 기록을 지울 때 함께 지운다.
//! - 채널 사진은 목록에 주소가 없어 처음 보일 때 채널 정보를 한 번 묻는다. 캐시에만 두고 하루 지나면 다시 받는다(`photo`).
//! - 치지직의 그림을 남기지 못한 기록(명령줄로 받은 클립 등)은 그 파일의 장면을 보인다(`/f/…`, `frame`). 치지직에 묻지 않는다.
//! - 파일 이름은 해시라 주소의 글자가 경로에 들어가지 않는다.
//! - 어떤 실패도 받기·녹화에 영향을 주지 않는다(로그만 남긴다).

use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use chzzk_core::channel::{MAX_THUMBNAIL_BYTES, normalize_channel_id};
use chzzk_core::fsutil::atomic_write;
use chzzk_core::http::redact_url;
use chzzk_core::{Chzzk, ContentRef, LiveNow, Resolved, Thumbnail};
use http::header::{ACCESS_CONTROL_ALLOW_ORIGIN, ORIGIN};
use http::{Method, Request, Response};
use sha2::{Digest, Sha256};
use tokio::runtime::Handle;
use tokio::sync::Semaphore;
use url::Url;

use crate::dto::{JobDto, JobStatus};
use crate::library::{Library, LibraryRecord};
use crate::manager::{ClientFn, output_key};
use crate::ownership::OwnershipGate;
use crate::watch::ReqCtx;

/// 남기는 그림의 폴더 이름(데이터 폴더 아래). Windows 데이터 폴더 이전(`data_dir.rs`)과 제거기(`installer.nsi`)도 이 이름을 안다.
pub const KEPT_DIR: &str = "thumbs";
/// 캐시 상한(바이트) **[잠정]**. 원본이 0.1~0.3 MB라 천 장쯤이다. 넘으면 80%까지 줄인다.
pub const CACHE_CAP: u64 = 200 * 1024 * 1024;
/// 한꺼번에 받는 그림 수 **[잠정]**
const MAX_FETCHES: usize = 6;
/// 하고 있는 방송의 그림은 이보다 오래되면 다시 받는다 **[잠정]**
const LIVE_TTL: Duration = Duration::from_secs(60);
/// 채널 사진은 이보다 오래되면 다시 묻는다. 사진 서버가 주는 `max-age`와 같다(하루)
const PHOTO_TTL: Duration = Duration::from_secs(24 * 60 * 60);
/// 채널 사진을 받지 못했으면 이만큼 쉬고 다시 묻는다 **[잠정]**
const PHOTO_RETRY: Duration = Duration::from_secs(10 * 60);
/// 본 시각을 고쳐 쓰는 간격(볼 때마다 쓰지 않는다)
const TOUCH_EVERY: Duration = Duration::from_secs(60 * 60);
/// 녹화를 시작할 때 그림을 받아 보는 때. 방송을 막 켰으면 그림이 아직 없을 수 있다 **[잠정]**
const LIVE_SAVE_DELAYS: [Duration; 4] = [
    Duration::ZERO,
    Duration::from_secs(20),
    Duration::from_secs(60),
    Duration::from_secs(180),
];
/// 파일에서 장면 그림을 만드는 수와 기다리는 시간 **[잠정]**. 멈춘 드라이브의 호출은 돌아오지 않을 수 있다: 자리를 쥔 채
/// 남아 그런 호출이 쌓이지 않는다
const MAX_FRAMES: usize = 2;
const FRAME_TIMEOUT: Duration = Duration::from_secs(15);
/// 장면을 얻지 못하면 잠깐 뒤 한 번 더 해 본다 **[잠정]**. OS는 다른 파일이 오래 걸리는 동안 멀쩡한 파일도 실패할 수 있다
const FRAME_AGAIN: Duration = Duration::from_secs(1);
/// 그래도 얻지 못한 파일은 이만큼 쉬고 다시 본다 **[잠정]**
const FRAME_RETRY: Duration = Duration::from_secs(10 * 60);
/// 장면을 만들 자리를 기다리는 시간
const FRAME_QUEUE_TIMEOUT: Duration = Duration::from_secs(60);
const MAIN_LABEL: &str = "main";

/// 그림이 무엇의 것인가.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum ThumbKey {
    Video(u64),
    Clip(String),
    /// 방송 번호
    Live(u64),
    /// 채널 프로필 사진(소문자 채널 ID)
    Channel(String),
    /// 받은 기록의 번호. 치지직의 그림이 없을 때 그 파일에서 만든 장면이다
    File(u64),
}

impl ThumbKey {
    /// 영상·클립의 열쇠. 생방송은 `ContentRef`에 방송 번호가 없어 `None`이다.
    pub fn of(content: &ContentRef) -> Option<Self> {
        match content {
            ContentRef::Video { video_no } => Some(ThumbKey::Video(*video_no)),
            ContentRef::Clip { clip_id } => Some(ThumbKey::Clip(clip_id.clone())),
            ContentRef::Live { .. } => None,
        }
    }

    /// 작업의 열쇠. 녹화는 방송 번호로 찾는다.
    pub fn of_job(content: &ContentRef, live_id: Option<u64>) -> Option<Self> {
        match content {
            ContentRef::Live { .. } => live_id.map(ThumbKey::Live),
            _ => Self::of(content),
        }
    }

    /// 받은 기록의 열쇠. 방송 번호를 모르는 옛 녹화는 `None`이다.
    pub fn of_record(r: &LibraryRecord) -> Option<Self> {
        Self::of_job(&r.content, r.live.and_then(|l| l.live_id))
    }

    /// 주소의 경로.
    fn path(&self) -> String {
        match self {
            ThumbKey::Video(no) => format!("/v/{no}"),
            ThumbKey::Clip(id) => format!("/c/{id}"),
            ThumbKey::Live(id) => format!("/l/{id}"),
            ThumbKey::Channel(id) => format!("/p/{id}"),
            ThumbKey::File(id) => format!("/f/{id}"),
        }
    }

    /// `path`의 반대. 정확히 그 모양만 읽는다.
    fn parse(path: &str) -> Option<Self> {
        let number = |s: &str| s.parse::<u64>().ok();
        let (kind, id) = path.strip_prefix('/')?.split_once('/')?;
        let key = match kind {
            "v" => ThumbKey::Video(number(id)?),
            "l" => ThumbKey::Live(number(id)?),
            "f" => ThumbKey::File(number(id)?),
            "p" => ThumbKey::Channel(normalize_channel_id(id)?),
            "c" if !id.is_empty()
                && id.len() <= 128
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') =>
            {
                ThumbKey::Clip(id.to_string())
            }
            _ => return None,
        };
        // `+1`·`01`이나 대문자 채널 ID처럼 다르게 쓴 같은 것을 받지 않는다
        (key.path() == path).then_some(key)
    }
}

fn hex(s: &str, bytes: usize) -> String {
    Sha256::digest(s.as_bytes())
        .iter()
        .take(bytes)
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// 그림 파일 하나를 읽는다. 상한을 넘거나 그림이 아니면 없는 것으로 본다. 두 번째 값은 마지막으로 쓴 때부터 지난 시간이다.
fn read_image(path: &Path) -> Option<(Thumbnail, Duration)> {
    let m = std::fs::symlink_metadata(path).ok()?;
    if !m.is_file() || m.len() > MAX_THUMBNAIL_BYTES as u64 {
        return None;
    }
    let t = Thumbnail::sniff(std::fs::read(path).ok()?)?;
    let age = m
        .modified()
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .unwrap_or_default();
    Some((t, age))
}

/// 남긴 그림의 파일 이름.
fn kept_name(key: &ThumbKey) -> String {
    format!("{}.img", hex(&key.path(), 16))
}

/// 폴더에 든 이름들. 폴더가 없으면 비었다.
fn file_names(dir: &Path) -> HashSet<OsString> {
    std::fs::read_dir(dir)
        .map(|rd| rd.flatten().map(|e| e.file_name()).collect())
        .unwrap_or_default()
}

/// 지금 남겨 둔 그림들. 기록이 많아도 폴더를 한 번만 읽는다.
pub struct SavedThumbs {
    base: String,
    frames: bool,
    names: HashSet<OsString>,
}

impl SavedThumbs {
    /// 이 그림을 남겨 두었으면 화면에 줄 주소.
    pub fn address(&self, key: &ThumbKey) -> Option<String> {
        self.names
            .contains(&OsString::from(kept_name(key)))
            .then(|| format!("{}{}", self.base, key.path()))
    }

    /// 받은 기록에 보일 그림의 주소: 남겨 둔 것, 없으면 그 파일의 장면(만들 수 있는 OS에서만). 장면이 있는지는 아직 모른다:
    /// 없으면 `404`이고 화면은 아이콘을 보인다. 표시는 파일이 바뀌면 화면이 다시 읽게 한다.
    pub fn of_record(&self, r: &LibraryRecord) -> Option<String> {
        if let Some(a) = ThumbKey::of_record(r).and_then(|k| self.address(&k)) {
            return Some(a);
        }
        self.frames.then(|| frame_address(&self.base, r))?
    }
}

/// 받은 기록의 장면 주소. 장면이 있을 수 없는 기록이면 `None`이다.
fn frame_address(base: &str, r: &LibraryRecord) -> Option<String> {
    if r.replaced || r.audio_only {
        return None;
    }
    let mark = hex(&format!("{}|{:?}", output_key(&r.output), r.bytes), 4);
    Some(format!("{base}{}?v={mark}", ThumbKey::File(r.id).path()))
}

fn write_image(path: &Path, data: &[u8]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    atomic_write(path, data).map_err(|e| e.to_string())
}

/// 캐시 폴더의 파일(경로·크기·마지막으로 본 때).
fn cache_files(dir: &Path) -> Vec<(PathBuf, u64, SystemTime)> {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    rd.flatten()
        .filter_map(|e| {
            let m = std::fs::symlink_metadata(e.path()).ok()?;
            m.is_file().then(|| {
                let at = m.modified().unwrap_or(SystemTime::UNIX_EPOCH);
                (e.path(), m.len(), at)
            })
        })
        .collect()
}

/// 다시 받을 수 있는 그림의 폴더. 부르는 쪽이 블로킹 스레드에서 부른다.
struct Cache {
    dir: PathBuf,
    cap: u64,
    /// 지금 크기. 처음 쓸 때 폴더를 한 번 센다
    bytes: Mutex<Option<u64>>,
}

impl Cache {
    fn path(&self, url: &Url) -> PathBuf {
        self.dir.join(format!("{}.img", hex(url.as_str(), 16)))
    }

    fn read(&self, url: &Url, touch: bool) -> Option<(Thumbnail, Duration)> {
        let path = self.path(url);
        let got = read_image(&path)?;
        if touch && got.1 > TOUCH_EVERY {
            // 오래 안 본 것부터 지우므로 본 때를 적는다(실패해도 순서만 어긋난다)
            let _ = std::fs::File::options()
                .write(true)
                .open(&path)
                .and_then(|f| f.set_modified(SystemTime::now()));
        }
        Some(got)
    }

    fn write(&self, url: &Url, data: &[u8]) {
        let mut total = self.bytes.lock().unwrap_or_else(PoisonError::into_inner);
        let before = total.unwrap_or_else(|| cache_files(&self.dir).iter().map(|f| f.1).sum());
        if let Err(e) = write_image(&self.path(url), data) {
            tracing::warn!(error = %e, "썸네일 캐시를 쓰지 못했다");
            return;
        }
        // 같은 그림을 덮어쓰면 두 번 세지만, 줄일 때 폴더를 다시 세므로 어긋남이 쌓이지 않는다
        let now = before + data.len() as u64;
        *total = Some(if now > self.cap { self.trim() } else { now });
    }

    /// 오래 안 본 것부터 상한의 80%까지 지우고 남은 크기를 돌려준다.
    fn trim(&self) -> u64 {
        let mut files = cache_files(&self.dir);
        files.sort_by_key(|f| f.2);
        let mut total: u64 = files.iter().map(|f| f.1).sum();
        for (path, len, _) in files {
            if total <= self.cap / 10 * 8 {
                break;
            }
            if std::fs::remove_file(&path).is_ok() {
                total -= len;
            }
        }
        total
    }

    fn clear(&self) {
        let mut total = self.bytes.lock().unwrap_or_else(PoisonError::into_inner);
        for (path, ..) in cache_files(&self.dir) {
            let _ = std::fs::remove_file(path);
        }
        *total = None;
    }
}

#[derive(Clone)]
struct Endpoints {
    base: String,
    app_origin: String,
}

/// 채널 사진 하나를 다시 물을 수 있는 때. 잠근 채로 받아 같은 사진을 두 번 받지 않는다.
type PhotoTurn = Arc<tokio::sync::Mutex<Option<Instant>>>;

/// 방송 그림을 남긴 뒤 부르는 것. 방송 번호를 준다.
pub type LiveSavedFn = Box<dyn Fn(u64) + Send + Sync>;

/// 영상 파일의 장면 하나(JPEG·PNG). 막는 호출이고 멈춘 드라이브에서는 돌아오지 않을 수 있다.
pub type FrameFn = Arc<dyn Fn(&Path) -> Option<Vec<u8>> + Send + Sync>;

struct Inner {
    client: ClientFn<Chzzk>,
    gate: Arc<OwnershipGate>,
    library: Option<Library>,
    runtime: Handle,
    kept: PathBuf,
    cache: Cache,
    /// 셸이 목록·조회에서 본 그림 주소(쿼리가 서명일 수 있어 로그에 찍지 않는다)
    known: Mutex<HashMap<ThumbKey, Url>>,
    /// 사진을 보일 수 있는 채널(소문자 채널 ID). 셸이 채널 목록에 준 것만이다
    photos: Mutex<HashMap<String, PhotoTurn>>,
    /// 남겨 둔 그림의 파일 이름. 열 때 폴더를 한 번 읽고 그 뒤로 남기거나 지운 것을 따라 적는다: 작업을 화면에 줄 때는 작업
    /// 상태 잠금 안이라 디스크를 보지 않는다
    kept_seen: Mutex<HashSet<OsString>>,
    /// 방송 그림을 남긴 뒤 부를 것(방송 번호)
    live_saved: OnceLock<LiveSavedFn>,
    /// 이 OS가 파일의 장면을 만들 수 있으면 있다
    frame: OnceLock<FrameFn>,
    frames: Arc<Semaphore>,
    /// 장면을 얻지 못한 파일과 다시 볼 때. 화면에 들어올 때마다 큰 파일을 다시 읽지 않는다
    no_frame: Mutex<HashMap<PathBuf, Instant>>,
    fetches: Semaphore,
    endpoints: Mutex<Endpoints>,
}

/// 썸네일 서비스. 복제하면 같은 것을 가리킨다.
#[derive(Clone)]
pub struct ThumbService {
    inner: Arc<Inner>,
}

impl fmt::Debug for ThumbService {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ThumbService")
            .field("known", &self.known().len())
            .finish_non_exhaustive()
    }
}

/// 디스크 일을 블로킹 스레드에서 한다. 스레드가 죽으면 `None`.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    tokio::task::spawn_blocking(f).await.ok()
}

impl ThumbService {
    /// `cache_dir`은 캐시 폴더(비워도 된다), `data_dir`은 데이터 폴더다. 폴더는 처음 쓸 때 만든다. 남긴 그림의 폴더를 한 번
    /// 읽는 막는 호출이다.
    pub fn new(
        client: ClientFn<Chzzk>,
        gate: Arc<OwnershipGate>,
        library: Option<Library>,
        runtime: Handle,
        data_dir: &Path,
        cache_dir: PathBuf,
        cache_cap: u64,
    ) -> Self {
        let kept = data_dir.join(KEPT_DIR);
        ThumbService {
            inner: Arc::new(Inner {
                client,
                gate,
                library,
                runtime,
                kept_seen: Mutex::new(file_names(&kept)),
                kept,
                cache: Cache {
                    dir: cache_dir,
                    cap: cache_cap,
                    bytes: Mutex::new(None),
                },
                known: Mutex::new(HashMap::new()),
                photos: Mutex::new(HashMap::new()),
                live_saved: OnceLock::new(),
                frame: OnceLock::new(),
                frames: Arc::new(Semaphore::new(MAX_FRAMES)),
                no_frame: Mutex::default(),
                fetches: Semaphore::new(MAX_FETCHES),
                endpoints: Mutex::new(Endpoints {
                    base: "thumb://localhost".into(),
                    app_origin: "tauri://localhost".into(),
                }),
            }),
        }
    }

    /// 주소의 base(`thumb://localhost`·`http://thumb.localhost`)와 앱 출처를 정한다.
    pub fn set_endpoints(&self, base: &str, app_origin: &str) {
        *self
            .inner
            .endpoints
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = Endpoints {
            base: base.trim_end_matches('/').to_string(),
            app_origin: app_origin.to_string(),
        };
    }

    fn endpoints(&self) -> Endpoints {
        self.inner
            .endpoints
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    fn known(&self) -> MutexGuard<'_, HashMap<ThumbKey, Url>> {
        self.inner
            .known
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// 목록에서 본 그림을 적고 화면에 줄 주소를 돌려준다. 그림이 없거나 허용하지 않은 서버면 `None`이다.
    /// 주소 끝의 `?v=`는 그림이 바뀌면 화면이 다시 읽게 하는 표시이고 처리기는 보지 않는다.
    pub fn learn(&self, key: ThumbKey, url: Option<&Url>) -> Option<String> {
        let url = url.filter(|u| (self.inner.client)().thumbnail_allowed(u));
        let Some(url) = url else {
            self.known().remove(&key);
            return None;
        };
        let address = self.versioned(&key, url);
        self.known().insert(key, url.clone());
        Some(address)
    }

    fn versioned(&self, key: &ThumbKey, url: &Url) -> String {
        let base = self.endpoints().base;
        format!("{base}{}?v={}", key.path(), hex(url.as_str(), 4))
    }

    /// 지금 보일 수 있는 그림의 주소: 목록·조회에서 보았거나 남겨 둔 것. 매니저의 잠금 안에서 부르므로 메모리만 본다.
    pub fn address(&self, key: &ThumbKey) -> Option<String> {
        let url = self.known().get(key).cloned();
        match url {
            Some(url) => Some(self.versioned(key, &url)),
            None => {
                let kept = self.kept_seen().contains(&OsString::from(kept_name(key)));
                kept.then(|| format!("{}{}", self.endpoints().base, key.path()))
            }
        }
    }

    /// 작업에 보일 그림의 주소. 다 받은 작업에 치지직의 그림이 없으면 내 파일처럼 그 파일의 장면이다. `address`처럼 메모리만 본다.
    pub fn of_job(&self, job: &JobDto) -> Option<String> {
        if let Some(a) = ThumbKey::of_job(&job.content, job.live_id).and_then(|k| self.address(&k))
        {
            return Some(a);
        }
        if job.status != JobStatus::Completed || self.inner.frame.get().is_none() {
            return None;
        }
        let finished_at = job.finished_at.unwrap_or(job.created_at);
        let r = (self.inner.library.as_ref()?).of_completion(job.id.0, finished_at)?;
        frame_address(&self.endpoints().base, &r)
    }

    /// 방송 그림을 남긴 뒤 부를 것을 정한다. 한 번만 정할 수 있다.
    pub fn set_live_saved(&self, f: LiveSavedFn) {
        let _ = self.inner.live_saved.set(f);
    }

    /// 파일의 장면을 만드는 법을 정한다. 정하지 않으면 그림이 없는 기록은 아이콘이다. 한 번만 정할 수 있다.
    pub fn set_frame(&self, f: FrameFn) {
        let _ = self.inner.frame.set(f);
    }

    /// 받은 기록 `id`의 파일에서 장면을 만들어 남긴다. 기록이 가리키는 파일만 본다.
    async fn frame(&self, id: u64) -> Option<Thumbnail> {
        let key = ThumbKey::File(id);
        let record = self.inner.library.as_ref()?.get(id)?;
        if record.replaced {
            return None;
        }
        let kept = self.kept_path(&key);
        if let Some((t, _)) = blocking(move || read_image(&kept)).await? {
            return Some(t);
        }
        let make = self.inner.frame.get()?.clone();
        let output = record.output.clone();
        if self
            .no_frame()
            .get(&output)
            .is_some_and(|at| Instant::now() < *at)
        {
            return None;
        }
        let mut made = self.make_frame(&make, &output).await?;
        if made.is_none() {
            // 없는 파일은 나중에 돌아올 수 있다
            let there = output.clone();
            if blocking(move || there.is_file()).await != Some(true) {
                return None;
            }
            tokio::time::sleep(FRAME_AGAIN).await;
            made = self.make_frame(&make, &output).await?;
        }
        let Some(t) = made else {
            self.no_frame().insert(output, Instant::now() + FRAME_RETRY);
            return None;
        };
        self.no_frame().remove(&output);
        self.store_kept(&key, t.data.clone()).await;
        // 만드는 사이 기록을 지웠으면 되돌린다
        if self
            .inner
            .library
            .as_ref()
            .is_some_and(|l| !l.records().iter().any(|r| r.id == id))
        {
            self.drop_kept(&key).await;
        }
        Some(t)
    }

    /// 장면을 한 번 만들어 본다. 바깥의 `None`은 시간 안에 끝나지 않은 것이다: 드라이브가 늦게 깨어난 것일 수 있어 얻지 못한
    /// 파일로 적지 않는다.
    async fn make_frame(&self, make: &FrameFn, output: &Path) -> Option<Option<Thumbnail>> {
        let (make, output) = (make.clone(), output.to_path_buf());
        let permits = self.inner.frames.clone();
        // 앞선 장면을 기다린 시간은 이 파일의 제한 시간에 넣지 않는다. 드라이브가 멈춰 자리가 안 나면 그만둔다
        let permit = tokio::time::timeout(FRAME_QUEUE_TIMEOUT, permits.acquire_owned())
            .await
            .ok()?
            .ok()?;
        let made = tokio::time::timeout(FRAME_TIMEOUT, async move {
            let (tx, rx) = tokio::sync::oneshot::channel();
            std::thread::Builder::new()
                .name("library-frame".into())
                .spawn(move || {
                    let _permit = permit;
                    let _ = tx.send(make(&output));
                })
                .ok()?;
            rx.await.ok()?
        });
        Some(made.await.ok()?.and_then(Thumbnail::sniff))
    }

    fn no_frame(&self) -> MutexGuard<'_, HashMap<PathBuf, Instant>> {
        self.inner
            .no_frame
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    fn kept_seen(&self) -> MutexGuard<'_, HashSet<OsString>> {
        self.inner
            .kept_seen
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// 받기 전 조회에서 본 그림을 적는다. 조회 응답에 그림이 없으면 목록에서 본 것을 그대로 둔다.
    pub fn learn_resolved(&self, r: &Resolved) {
        if let (Some(key), Some(url)) = (ThumbKey::of(&r.content), &r.thumbnail_url) {
            self.learn(key, Some(url));
        }
    }

    /// `learn`과 같고, 방송 그림은 계속 바뀌므로 표시에 조회한 시각을 쓴다.
    pub fn learn_live(&self, live: &LiveNow, now: u64) -> Option<String> {
        let key = ThumbKey::Live(live.live_id);
        let path = key.path();
        self.learn(key, live.image_url.as_ref())?;
        Some(format!("{}{path}?v={now}", self.endpoints().base))
    }

    fn photos(&self) -> MutexGuard<'_, HashMap<String, PhotoTurn>> {
        self.inner
            .photos
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// 채널 목록에 줄 사진의 주소. 사진이 있는지는 아직 모른다: 없거나 못 받으면 `404`이고 화면은 글자를 보인다.
    /// 표시가 날마다 바뀌어, 목록을 다시 읽은 화면이 새 사진을 부른다.
    pub fn learn_channel(&self, channel_id: &str, now: u64) -> Option<String> {
        let id = normalize_channel_id(channel_id)?;
        self.photos().entry(id.clone()).or_default();
        let path = ThumbKey::Channel(id).path();
        let day = now / PHOTO_TTL.as_secs();
        Some(format!("{}{path}?v={day}", self.endpoints().base))
    }

    /// 채널 사진: 하루가 안 된 캐시 → 채널 정보를 묻고 새로 받기 → 못 받으면 오래된 캐시.
    async fn photo(&self, id: &str) -> Option<Thumbnail> {
        let turn = self.photos().get(id).cloned()?;
        let mut retry_at = turn.lock().await;
        // 원본 주소는 물어봐야 알므로 캐시 파일은 채널 ID로 찾는다. 다시 켠 뒤와 오프라인에서도 바로 보인다
        let key = ThumbKey::Channel(id.to_string());
        let slot = Url::parse(&format!("thumb://localhost{}", key.path())).ok()?;
        let cached = self.cached(&slot, false).await;
        if let Some((t, age)) = &cached
            && *age < PHOTO_TTL
        {
            return Some(t.clone());
        }
        let old = cached.map(|(t, _)| t);
        if retry_at.is_some_and(|at| Instant::now() < at) {
            return old;
        }
        let _permit = self.inner.fetches.acquire().await.ok()?;
        let client = (self.inner.client)();
        let got = match client.channel_image(id).await {
            Ok(Some(url)) => client.fetch_thumbnail(&url).await,
            Ok(None) => {
                // 사진을 내렸다. 예전 사진을 계속 보이지 않는다
                *retry_at = Some(Instant::now() + PHOTO_TTL);
                let path = self.inner.cache.path(&slot);
                blocking(move || {
                    let _ = std::fs::remove_file(path);
                })
                .await;
                return None;
            }
            Err(e) => Err(e),
        };
        match got {
            Ok(t) => {
                *retry_at = None;
                let (i, data) = (self.inner.clone(), t.data.clone());
                blocking(move || i.cache.write(&slot, &data)).await;
                Some(t)
            }
            Err(e) => {
                tracing::warn!(error = %e, "채널 사진을 받지 못했다");
                *retry_at = Some(Instant::now() + PHOTO_RETRY);
                old
            }
        }
    }

    /// 로그아웃·세션 만료: 본 그림 주소를 잊는다(디스크의 그림은 공개된 것이라 둔다).
    pub fn forget(&self) {
        self.known().clear();
        self.photos().clear();
    }

    /// 캐시를 비운다. 받은 기록과 녹화의 그림은 남는다.
    pub async fn clear_cache(&self) {
        let i = self.inner.clone();
        blocking(move || i.cache.clear()).await;
    }

    fn kept_path(&self, key: &ThumbKey) -> PathBuf {
        self.inner.kept.join(kept_name(key))
    }

    /// 지금 남겨 둔 그림들(목록에서 본 그림 주소가 없어도 보일 수 있는 것). 막는 호출이다.
    pub fn saved(&self) -> SavedThumbs {
        SavedThumbs {
            base: self.endpoints().base,
            frames: self.inner.frame.get().is_some(),
            names: file_names(&self.inner.kept),
        }
    }

    /// 받은 기록에 이 그림의 영상이 있는가.
    fn recorded(&self, key: &ThumbKey) -> bool {
        self.inner.library.as_ref().is_some_and(|l| {
            l.records()
                .iter()
                .any(|r| ThumbKey::of_record(r).as_ref() == Some(key))
        })
    }

    /// 그림 하나: 캐시 → 남긴 그림 → 새로 받기. 하고 있는 방송은 오래된 캐시를 다시 받고, 못 받으면 있는 것을 준다.
    async fn image(&self, key: &ThumbKey) -> Option<Thumbnail> {
        if let ThumbKey::Channel(id) = key {
            return self.photo(id).await;
        }
        if let ThumbKey::File(id) = key {
            return self.frame(*id).await;
        }
        let url = self.known().get(key).cloned();
        let live = matches!(key, ThumbKey::Live(_));
        let kept = self.kept_path(key);
        let read_kept = move || read_image(&kept).map(|(t, _)| t);
        let Some(url) = url else {
            return blocking(read_kept).await?;
        };
        let cached = self.cached(&url, !live).await;
        if let Some((t, age)) = &cached
            && (!live || *age < LIVE_TTL)
        {
            return Some(t.clone());
        }
        if !live && let Some(t) = blocking(read_kept.clone()).await? {
            return Some(t);
        }
        match self.fetch(&url, live).await {
            Some(t) => {
                // 이 기능이 생기기 전에 받은 영상도 그림이 남게 한다
                if !live && self.recorded(key) {
                    self.store_kept(key, t.data.clone()).await;
                }
                Some(t)
            }
            None => match cached {
                Some((t, _)) => Some(t),
                None => blocking(read_kept).await?,
            },
        }
    }

    async fn cached(&self, url: &Url, touch: bool) -> Option<(Thumbnail, Duration)> {
        let (i, url) = (self.inner.clone(), url.clone());
        blocking(move || i.cache.read(&url, touch)).await?
    }

    /// 새로 받아 캐시에 쓴다. 기다리는 사이 다른 요청이 받아 두었으면 그것을 쓴다.
    async fn fetch(&self, url: &Url, live: bool) -> Option<Thumbnail> {
        let _permit = self.inner.fetches.acquire().await.ok()?;
        if let Some((t, age)) = self.cached(url, false).await
            && (!live || age < LIVE_TTL)
        {
            return Some(t);
        }
        let client = (self.inner.client)();
        match client.fetch_thumbnail(url).await {
            Ok(t) => {
                let (i, url, data) = (self.inner.clone(), url.clone(), t.data.clone());
                blocking(move || i.cache.write(&url, &data)).await;
                Some(t)
            }
            Err(e) => {
                tracing::warn!(url = %redact_url(url), error = %e, "썸네일을 받지 못했다");
                None
            }
        }
    }

    async fn store_kept(&self, key: &ThumbKey, data: Vec<u8>) {
        let path = self.kept_path(key);
        match blocking(move || write_image(&path, &data)).await {
            Some(Ok(())) => {
                self.kept_seen().insert(kept_name(key).into());
            }
            Some(Err(e)) => {
                tracing::warn!(error = %e, "받은 영상의 썸네일을 저장하지 못했다");
            }
            None => {}
        }
    }

    async fn has_kept(&self, key: &ThumbKey) -> bool {
        let path = self.kept_path(key);
        blocking(move || path.is_file()).await.unwrap_or(false)
    }

    /// 받기를 마친 영상·클립의 그림을 남긴다. 곧바로 돌아오고 뒤에서 한다.
    pub fn keep_completed(&self, content: ContentRef) {
        let me = self.clone();
        self.inner.runtime.spawn(async move {
            let Some(key) = ThumbKey::of(&content) else {
                return;
            };
            if me.has_kept(&key).await {
                return;
            }
            // 앱이 목록이나 조회에서 이미 본 주소만 쓴다. 이것 때문에 치지직에 한 번 더 묻지 않는다: 모르면(다시 켠 뒤
            // 판정 조회 없이 이어받은 작업, 조회 응답에 그림이 없는 클립) 목록에서 그림을 보일 때 남긴다(`image`)
            let url = me.known().get(&key).cloned();
            let Some(url) = url else {
                return;
            };
            let image = match me.cached(&url, false).await {
                Some((t, _)) => Some(t),
                None => me.fetch(&url, false).await,
            };
            if let Some(t) = image {
                me.store_kept(&key, t.data).await;
                // 받는 사이 사용자가 기록을 지웠으면 되돌린다
                if !me.recorded(&key) {
                    me.drop_kept(&key).await;
                }
            }
        });
    }

    /// 녹화를 시작한 방송의 그림을 남긴다(방송이 끝나면 치지직에서 사라진다). 곧바로 돌아오고 뒤에서 하므로 녹화를
    /// 늦추지 않는다. 방송이 끝났거나 다른 방송으로 바뀌었으면 그만둔다.
    pub fn keep_live(&self, channel_id: String, live_id: u64) {
        self.keep_live_with(channel_id, live_id, &LIVE_SAVE_DELAYS);
    }

    /// `keep_live`와 같고 받아 보는 때를 고른다. 시험용.
    #[doc(hidden)]
    pub fn keep_live_with(&self, channel_id: String, live_id: u64, delays: &'static [Duration]) {
        let me = self.clone();
        self.inner.runtime.spawn(async move {
            let key = ThumbKey::Live(live_id);
            if me.has_kept(&key).await {
                return;
            }
            for delay in delays {
                tokio::time::sleep(*delay).await;
                let client = (me.inner.client)();
                let live = match client.channel_live_status(&channel_id).await {
                    Ok(Some(l)) if l.live_id == live_id => l,
                    Ok(_) => return,
                    Err(e) => {
                        tracing::warn!(error = %e, "녹화 중인 방송의 상태를 읽지 못했다");
                        continue;
                    }
                };
                let Some(url) = live.image_url else {
                    continue;
                };
                match client.fetch_thumbnail(&url).await {
                    Ok(t) => {
                        me.store_kept(&key, t.data).await;
                        if let Some(f) = me.inner.live_saved.get() {
                            f(live_id);
                        }
                        return;
                    }
                    Err(e) => {
                        tracing::warn!(url = %redact_url(&url), error = %e, "방송 그림을 받지 못했다");
                    }
                }
            }
        });
    }

    /// 기록에 다른 자리의 파일을 이었다. 앞선 파일에서 만든 장면을 버린다.
    pub async fn on_record_relinked(&self, id: u64) {
        self.drop_kept(&ThumbKey::File(id)).await;
    }

    /// 기록을 지웠다. 같은 영상의 다른 기록이 없으면 남긴 그림도 지운다.
    pub async fn on_record_removed(&self, r: &LibraryRecord) {
        self.drop_kept(&ThumbKey::File(r.id)).await;
        if let Some(key) = ThumbKey::of_record(r)
            && !self.recorded(&key)
        {
            self.drop_kept(&key).await;
        }
    }

    async fn drop_kept(&self, key: &ThumbKey) {
        let path = self.kept_path(key);
        blocking(move || {
            let _ = std::fs::remove_file(path);
        })
        .await;
        self.kept_seen().remove(&OsString::from(kept_name(key)));
    }

    /// `thumb:` 요청 한 건. 주 창의 GET만, 로그인했을 때만 받는다. `<img>` 요청에는 `Origin`이 없고, 있으면 앱의 것이어야 한다.
    /// 앱이 `Origin`을 달고 부르면(끌기 그림에 옮겨 그릴 때) 읽도록 허락한다.
    pub async fn handle(&self, req: &Request<Vec<u8>>, ctx: ReqCtx<'_>) -> Response<Vec<u8>> {
        if req.method() != Method::GET {
            return reply(405, None);
        }
        let foreign = req
            .headers()
            .get(ORIGIN)
            .is_some_and(|o| o.as_bytes() != self.endpoints().app_origin.as_bytes());
        let signed_out = self.inner.gate.is_enabled() && !self.inner.gate.has_signer();
        if ctx.webview_label != MAIN_LABEL || foreign || signed_out {
            return reply(403, None);
        }
        let Some(key) = ThumbKey::parse(req.uri().path()) else {
            return reply(404, None);
        };
        match self.image(&key).await {
            Some(t) => {
                let mut res = reply(200, Some(t));
                // 위에서 앱의 출처임을 확인했다
                if let Some(o) = req.headers().get(ORIGIN) {
                    res.headers_mut()
                        .insert(ACCESS_CONTROL_ALLOW_ORIGIN, o.clone());
                }
                res
            }
            None => reply(404, None),
        }
    }
}

fn reply(status: u16, image: Option<Thumbnail>) -> Response<Vec<u8>> {
    let mut b = Response::builder()
        .status(status)
        .header("cache-control", "no-store")
        .header("x-content-type-options", "nosniff");
    let mut body = Vec::new();
    if let Some(t) = image {
        b = b.header("content-type", t.mime);
        body = t.data;
    }
    b.body(body).expect("상수 머리글")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_paths_round_trip_and_reject_the_rest() {
        for key in [
            ThumbKey::Video(9000101),
            ThumbKey::Clip("Ab_-9".into()),
            ThumbKey::Live(0),
            ThumbKey::File(7),
            ThumbKey::Channel("000000000000000000000000000000b2".into()),
        ] {
            assert_eq!(ThumbKey::parse(&key.path()), Some(key));
        }
        let long = format!("/c/{}", "a".repeat(129));
        for bad in [
            "",
            "/",
            "/v",
            "/v/",
            "/v/01",
            "/v/+1",
            "/v/-1",
            "/v/1/",
            "/v/1/2",
            "/v/99999999999999999999",
            "/x/1",
            "//v/1",
            "/c/",
            "/c/..",
            "/c/../v/1",
            "/c/a%2Fb",
            "/c/a.b",
            "/c/한글",
            "/p/",
            "/p/b2",
            "/p/000000000000000000000000000000B2",
            long.as_str(),
        ] {
            assert_eq!(ThumbKey::parse(bad), None, "{bad}");
        }
    }

    fn img(n: usize) -> Vec<u8> {
        let mut b = vec![0xff, 0xd8, 0xff];
        b.resize(n, 0);
        b
    }

    #[test]
    fn cache_is_trimmed_oldest_first_and_cleared() {
        let dir = tempfile::tempdir().unwrap();
        let c = Cache {
            dir: dir.path().join("t"),
            cap: 1000,
            bytes: Mutex::new(None),
        };
        let u = |i: u64| Url::parse(&format!("https://video-phinf.pstatic.net/{i}.jpg")).unwrap();
        for i in 0..5 {
            c.write(&u(i), &img(200));
            // 낮은 번호일수록 오래된 것으로 만든다
            let at = SystemTime::now() - Duration::from_secs(10_000 - i * 1000);
            std::fs::File::options()
                .write(true)
                .open(c.path(&u(i)))
                .unwrap()
                .set_modified(at)
                .unwrap();
        }
        // 0번을 방금 보았다
        assert!(c.read(&u(0), true).is_some());
        c.write(&u(5), &img(200));
        let left: Vec<u64> = (0..6).filter(|i| c.read(&u(*i), false).is_some()).collect();
        assert_eq!(left, [0, 3, 4, 5], "1200 → 800, 오래 안 본 1·2가 빠진다");
        assert_eq!(*c.bytes.lock().unwrap(), Some(800));

        // 다시 열어도 있던 크기를 센다
        let c = Cache {
            dir: c.dir,
            cap: 1000,
            bytes: Mutex::new(None),
        };
        c.write(&u(6), &img(100));
        assert_eq!(*c.bytes.lock().unwrap(), Some(900));
        c.clear();
        assert!(cache_files(&c.dir).is_empty());
    }

    #[test]
    fn broken_files_are_not_images() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.img");
        std::fs::write(&p, b"<html>").unwrap();
        assert!(read_image(&p).is_none());
        std::fs::write(&p, img(MAX_THUMBNAIL_BYTES + 1)).unwrap();
        assert!(read_image(&p).is_none());
        assert!(read_image(dir.path()).is_none());
    }
}
