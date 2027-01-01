//! 받은 기록의 파일(channel-library.md §5.6): 확인, 옮긴 파일 다시 잇기, 폴더에서 예전 파일 찾기.
//!
//! 멈춘 드라이브·빠진 드라이브는 가짜 드라이브(`drive`)로 흉내 낸다. 상한은 짧게 줄여 실제로 기다리지 않는다.

mod common;

use std::collections::{HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime};

use chzzk_core::{ContentRef, DownloadOutcome, PlaybackKind, ReadTags, TimeRange};
use chzzk_shell::app::Reveal;
use chzzk_shell::chat::ChatPhase;
use chzzk_shell::dto::OnExisting;
use chzzk_shell::dto::{EnqueueRequest, JobEvent, JobStatus, LibraryFileState, RelinkResultDto};
use chzzk_shell::dto::{ScanResultDto, TimeRangeDto, TrashFailure};
use chzzk_shell::library::{LIBRARY_VERSION, LibraryRecord, LiveInfo, Origin};
use chzzk_shell::library_files::{
    Disk, Entries, FileProbe, FileStat, LibraryFiles, Limits, MAX_FILE_CHECKS,
};
use chzzk_shell::{ErrorCode, JobId};
use common::fake::{ChatScript, FakeBackend, Script};
use common::harness::{Harness, manager, request, unsavable, until};
use tempfile::TempDir;

const CHANNEL: &str = "000000000000000000000000000000e5";
/// 멈추지 않는 시험의 상한. 느린 러너에서도 넘지 않는다
const LONG: Duration = Duration::from_secs(20);
/// 멈춘 드라이브 시험의 상한
const SHORT: Duration = Duration::from_millis(80);

const LIMITS: Limits = Limits {
    path: LONG,
    folder: LONG,
    folder_files: 2_000,
    scan: LONG,
    scan_files: 5_000,
    scan_depth: 4,
};

// ----- mp4 -----

fn bx(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut v = (body.len() as u32 + 8).to_be_bytes().to_vec();
    v.extend_from_slice(kind);
    v.extend_from_slice(body);
    v
}

/// 우리 앱이 쓰는 모양의 태그를 가진 작은 mp4. `pad`로 크기를 바꾼다.
fn mp4(tags: &[(&[u8; 4], &str)], pad: usize) -> Vec<u8> {
    let mut mvhd = vec![0u8; 100];
    mvhd[12..16].copy_from_slice(&1000u32.to_be_bytes());
    mvhd[16..20].copy_from_slice(&90_000u32.to_be_bytes());
    let items: Vec<u8> = tags
        .iter()
        .flat_map(|(k, v)| {
            let data = [&[0, 0, 0, 1, 0, 0, 0, 0], v.as_bytes()].concat();
            bx(k, &bx(b"data", &data))
        })
        .collect();
    let meta = [vec![0u8; 4], bx(b"ilst", &items)].concat();
    let udta = bx(b"udta", &bx(b"meta", &meta));
    let moov = bx(b"moov", &[bx(b"mvhd", &mvhd), udta].concat());
    [bx(b"ftyp", b"isom0000"), bx(b"free", &vec![0; pad]), moov].concat()
}

const CMT: &[u8; 4] = b"\xa9cmt";
const NAM: &[u8; 4] = b"\xa9nam";

fn video_url(no: u64) -> String {
    format!("https://chzzk.naver.com/video/{no}")
}

/// 영상 `no`를 제목 `title`로 받은 파일.
fn video(no: u64, title: &str, pad: usize) -> Vec<u8> {
    let tags: [(&[u8; 4], &str); 4] = [
        (NAM, title),
        (b"\xa9ART", "채널"),
        (b"\xa9day", "2026-01-02"),
        (CMT, &video_url(no)),
    ];
    mp4(&tags, pad)
}

fn live(pad: usize) -> Vec<u8> {
    let url = format!("https://chzzk.naver.com/live/{CHANNEL}");
    mp4(&[(NAM, "방송"), (CMT, &url)], pad)
}

fn put(path: &Path, body: &[u8]) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, body).unwrap();
}

// ----- 가짜 드라이브 -----

/// 이 OS의 외장 드라이브 모양 경로.
fn drive(name: char) -> PathBuf {
    if cfg!(windows) {
        format!("{name}:\\").into()
    } else if cfg!(target_os = "macos") {
        format!("/Volumes/{name}").into()
    } else {
        format!("/mnt/{name}").into()
    }
}

/// 실제 디스크에 가짜 드라이브를 얹는다. 꽂은 드라이브는 임시 폴더로 이어지고, 꽂지 않은 것은 없다고 답한다.
#[derive(Default)]
struct Probe {
    plugged: Mutex<HashMap<PathBuf, PathBuf>>,
    denied: Mutex<HashSet<PathBuf>>,
    /// 이 경로를 보는 순간 드라이브를 뺀다
    unplug_on: Mutex<Option<PathBuf>>,
    /// 이 아래의 경로는 놓아 줄 때까지 돌아오지 않는다
    stuck: Mutex<HashSet<PathBuf>>,
    released: Condvar,
    calls: AtomicUsize,
    waiting: AtomicUsize,
    /// 파일 하나의 태그를 읽는 데 걸리는 시간
    slow_tags: Mutex<Duration>,
}

impl Probe {
    fn real(&self, path: &Path) -> io::Result<PathBuf> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        let mut stuck = self.stuck.lock().unwrap();
        if stuck.iter().any(|s| path.starts_with(s)) {
            self.waiting.fetch_add(1, Ordering::SeqCst);
            while stuck.iter().any(|s| path.starts_with(s)) {
                stuck = self.released.wait(stuck).unwrap();
            }
            self.waiting.fetch_sub(1, Ordering::SeqCst);
        }
        drop(stuck);
        if self.denied.lock().unwrap().contains(path) {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        if self.unplug_on.lock().unwrap().as_deref() == Some(path) {
            self.plugged.lock().unwrap().clear();
        }
        for name in ['P', 'Q'] {
            if let Ok(rest) = path.strip_prefix(drive(name)) {
                let plugged = self.plugged.lock().unwrap();
                let dir = plugged.get(&drive(name)).ok_or(io::ErrorKind::NotFound)?;
                return Ok(match rest.as_os_str().is_empty() {
                    true => dir.clone(),
                    false => dir.join(rest),
                });
            }
        }
        Ok(path.to_path_buf())
    }

    fn release(&self) {
        self.stuck.lock().unwrap().clear();
        self.released.notify_all();
    }

    fn stick(&self, path: impl Into<PathBuf>) {
        self.stuck.lock().unwrap().insert(path.into());
    }

    fn waiting(&self) -> usize {
        self.waiting.load(Ordering::SeqCst)
    }
}

struct SharedProbe(Arc<Probe>);

impl FileProbe for SharedProbe {
    fn stat(&self, path: &Path) -> io::Result<FileStat> {
        Disk.stat(&self.0.real(path)?)
    }
    fn read_tags(&self, path: &Path) -> io::Result<Option<ReadTags>> {
        std::thread::sleep(*self.0.slow_tags.lock().unwrap());
        Disk.read_tags(&self.0.real(path)?)
    }
    fn read_dir(&self, path: &Path) -> io::Result<Entries> {
        let base = path.to_path_buf();
        Ok(Box::new(Disk.read_dir(&self.0.real(path)?)?.map(
            move |e| {
                let mut e = e?;
                e.path = base.join(e.path.file_name().unwrap());
                Ok(e)
            },
        )))
    }
}

// ----- 도구 -----

struct Lab {
    files: LibraryFiles<FakeBackend>,
    probe: Arc<Probe>,
    h: Harness,
}

impl Drop for Lab {
    fn drop(&mut self) {
        // 시험이 실패해도 멈춰 둔 스레드를 놓아 준다
        self.probe.release();
    }
}

impl Lab {
    fn new(limits: Limits) -> Self {
        Self::over(Harness::new(1), limits)
    }

    /// `records`가 든 받은 기록으로 연다. 번호는 1부터 차례다.
    fn with(limits: Limits, records: impl IntoIterator<Item = LibraryRecord>) -> Self {
        let mut h = Harness::new(1);
        let records: Vec<_> = (1..)
            .zip(records)
            .map(|(id, r)| LibraryRecord { id, ..r })
            .collect();
        let body = serde_json::json!({ "v": LIBRARY_VERSION, "records": records });
        std::fs::write(h.dir.path().join("data/library.json"), body.to_string()).unwrap();
        h.mgr = h.reopen(1);
        h.mgr.subscribe(h.rec.sink());
        Self::over(h, limits)
    }

    fn over(h: Harness, limits: Limits) -> Self {
        let probe = Arc::new(Probe::default());
        let files = LibraryFiles::new(
            h.mgr.clone(),
            Arc::new(SharedProbe(Arc::clone(&probe))),
            limits,
        );
        Lab { files, probe, h }
    }

    /// `broken`인 동안 받은 기록을 저장하지 못한다. 작업 목록은 저장한다.
    fn unsavable(broken: &Arc<AtomicBool>) -> Self {
        let mut h = Harness::new(1);
        let data = h.dir.path().join("data");
        h.mgr = manager(&data, &h.fake, unsavable(&data, broken));
        Self::over(h, LIMITS)
    }

    /// 지금 디스크에 있는 것만으로 다시 연다(앱이 꺼졌다). 기록의 자리와 작업의 자리를 준다.
    fn after_crash(&self) -> (Vec<PathBuf>, Vec<PathBuf>) {
        let after = TempDir::new().unwrap();
        std::fs::create_dir_all(after.path().join("data")).unwrap();
        for f in ["data/jobs.json", "data/library.json"] {
            if self.h.dir.path().join(f).exists() {
                std::fs::copy(self.h.dir.path().join(f), after.path().join(f)).unwrap();
            }
        }
        let again = common::harness::open_with(after.path(), &self.h.fake, 1, false);
        let records = again.library().unwrap().records();
        (
            records.iter().map(|r| r.output.clone()).collect(),
            again.list().iter().map(|j| (&j.output).into()).collect(),
        )
    }

    fn dir(&self) -> PathBuf {
        self.h.dir.path().join("files")
    }

    fn plug(&self, name: char) -> PathBuf {
        let real = self.h.dir.path().join(format!("drive-{name}"));
        std::fs::create_dir_all(&real).unwrap();
        let mut plugged = self.probe.plugged.lock().unwrap();
        plugged.insert(drive(name), real.clone());
        real
    }

    fn records(&self) -> Vec<Arc<LibraryRecord>> {
        self.h.mgr.library().unwrap().records()
    }

    fn state(&self, id: u64) -> LibraryFileState {
        self.files.check(&[id]).unwrap()[0].state
    }

    fn scan(&self, dir: &Path) -> ScanResultDto {
        let ticket = self.files.begin_scan().unwrap();
        self.files.scan(&ticket, dir).unwrap()
    }

    fn library_json(&self) -> String {
        self.h.mgr.library().unwrap().flush();
        std::fs::read_to_string(self.h.dir.path().join("data/library.json")).unwrap()
    }

    /// 파일까지 생기는 받기 하나.
    async fn download(&self, req: EnqueueRequest, body: &[u8]) -> JobId {
        let out = self.h.output(&req.file_name);
        self.h.fake.script_for(
            &out,
            Script::new()
                .write(&out, body)
                .ends(Ok(DownloadOutcome::Completed {
                    path: out.clone(),
                    bytes: body.len() as u64,
                    resumed_from: 0,
                    live: None,
                })),
        );
        std::fs::create_dir_all(self.h.downloads()).unwrap();
        let id = self.h.mgr.enqueue(req, &self.h.defaults()).unwrap().id;
        until("완료", || self.h.status(id) == JobStatus::Completed).await;
        id
    }
}

/// 영상 `no`를 `output`에 받은 기록.
fn record(no: u64, output: impl Into<PathBuf>, bytes: usize) -> LibraryRecord {
    LibraryRecord {
        id: 0,
        job_id: 1000 + no,
        content: ContentRef::Video { video_no: no },
        channel_id: Some("ch".into()),
        channel_name: "채널".into(),
        title: "제목".into(),
        playback_kind: PlaybackKind::Progressive,
        broadcast_at: None,
        published_at: None,
        duration_secs: Some(90.0),
        quality_label: "720p".into(),
        audio_only: false,
        range: None,
        output: output.into(),
        bytes: Some(bytes as u64),
        finished_at: 100 + no,
        origin: Origin::Downloaded,
        live: None,
        replaced: false,
        linked_video: None,
        range_unknown: false,
        earlier: Vec::new(),
    }
}

fn recording(output: impl Into<PathBuf>, bytes: usize) -> LibraryRecord {
    LibraryRecord {
        content: ContentRef::Live {
            channel_id: CHANNEL.into(),
        },
        playback_kind: PlaybackKind::Live,
        origin: Origin::Recorded,
        ..record(0, output, bytes)
    }
}

fn range(start: u64, end: Option<u64>) -> Option<TimeRange> {
    Some(TimeRange {
        start_ms: start * 1000,
        end_ms: end.map(|e| e * 1000),
    })
}

fn linked(others: u32) -> RelinkResultDto {
    RelinkResultDto::Linked { others }
}

fn found(linked: u32, already: u32, no_address: u32) -> ScanResultDto {
    ScanResultDto {
        linked,
        already,
        no_address,
        truncated: false,
    }
}

// ----- 확인 -----

#[tokio::test(start_paused = true)]
async fn check_tells_present_missing_and_different() {
    use LibraryFileState::*;
    let t = TempDir::new().unwrap();
    let at = |n: &str| t.path().join(format!("{n}.mp4"));
    let body = video(1, "제목", 10);
    let other = video(2, "제목", 500);
    let no_address = mp4(&[(NAM, "제목")], 700);
    let len = body.len();
    let rows: Vec<(LibraryRecord, Option<&[u8]>, LibraryFileState)> = vec![
        (record(1, at("있음"), len), Some(&body), Present),
        (record(1, at("없음"), len), None, Missing),
        (record(1, at("크기만 다름"), len + 1), Some(&body), Present),
        (
            record(1, at("주소만 다름"), other.len()),
            Some(&other),
            Present,
        ),
        (record(1, at("둘 다 다름"), len), Some(&other), Different),
        (record(1, at("주소 없음"), len), Some(&no_address), Present),
        (record(1, at("mp4가 아님"), len), Some(b"x"), Present),
        (
            LibraryRecord {
                bytes: None,
                ..record(1, at("크기 모름"), len)
            },
            Some(&other),
            Present,
        ),
        (
            LibraryRecord {
                replaced: true,
                ..record(1, at("바뀐 것을 앎"), len)
            },
            Some(&body),
            Different,
        ),
        (record(1, at("폴더"), len), None, Missing),
        (record(1, at("막힘"), len), Some(&body), Unknown),
        (record(1, drive('P').join("a.mp4"), len), None, DriveMissing),
    ];
    std::fs::create_dir(at("폴더")).unwrap();
    for (r, body, _) in &rows {
        if let Some(b) = body {
            put(&r.output, b);
        }
    }
    let lab = Lab::with(LIMITS, rows.iter().map(|r| r.0.clone()));
    lab.probe.denied.lock().unwrap().insert(at("막힘"));
    let ids: Vec<u64> = (1..=rows.len() as u64).collect();
    let before = lab.library_json();
    let got = lab.files.check(&ids).unwrap();
    for ((r, _, want), got) in rows.iter().zip(&got) {
        let name = r.output.file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(got.state, *want, "{name}");
    }
    assert_eq!(lab.library_json(), before, "확인은 기록을 고치지 않는다");
}

#[tokio::test(start_paused = true)]
async fn check_answers_in_order_and_has_a_limit() {
    let lab = Lab::with(LIMITS, [record(1, "없는 폴더/a.mp4", 1)]);
    let got = lab.files.check(&[9, 1, 9]).unwrap();
    assert_eq!(got.iter().map(|f| f.id).collect::<Vec<_>>(), [9, 1, 9]);
    assert_eq!(got[0].state, LibraryFileState::Unknown);
    assert_eq!(got[1].state, LibraryFileState::Missing);
    assert!(lab.files.check(&vec![1; MAX_FILE_CHECKS]).is_ok());
    let e = lab.files.check(&vec![1; MAX_FILE_CHECKS + 1]).unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
}

/// 틀림없이 그 기록의 파일일 때만 휴지통으로 보낸다. 하나가 안 돼도 나머지는 하고, 채팅 기록이 있을 때만 채팅 파일도 보낸다.
#[tokio::test(start_paused = true)]
async fn only_a_file_that_is_surely_there_goes_to_the_trash() {
    use TrashFailure::*;
    let t = TempDir::new().unwrap();
    let at = |n: &str| t.path().join(format!("{n}.mp4"));
    let body = video(1, "제목", 10);
    let other = video(2, "제목", 500);
    let len = body.len();
    let names = [
        "있음",
        "없음",
        "다른 영상",
        "막힘",
        "자막만",
        "휴지통 없음",
        "있음",
    ];
    for n in names {
        match n {
            "없음" => {}
            "다른 영상" => put(&at(n), &other),
            _ => put(&at(n), &body),
        }
    }
    for n in ["있음.ass", "있음.srt", "있음.chat.jsonl", "자막만.srt"] {
        put(&t.path().join(n), b"x");
    }
    let lab = Lab::with(LIMITS, names.map(|n| record(1, at(n), len)));
    lab.probe.denied.lock().unwrap().insert(at("막힘"));
    let sent = Mutex::new(Vec::new());
    let send = |p: &Path| {
        let name = p.file_name().unwrap().to_string_lossy().into_owned();
        if name.starts_with("휴지통 없음") {
            return Err(NoTrash);
        }
        sent.lock().unwrap().push(name);
        std::fs::remove_file(p).map_err(|_| Failed)
    };
    let ids: Vec<u64> = (1..=8).collect();
    let got = lab.files.trash(&ids, &send).unwrap();
    assert_eq!(
        got.iter().map(|d| (d.id, d.failure)).collect::<Vec<_>>(),
        [
            (1, None),
            (2, Some(Missing)),
            (3, Some(Missing)),
            (4, Some(Failed)),
            (5, None),
            (6, Some(NoTrash)),
            (7, None),
            (8, Some(Missing)),
        ]
    );
    let mut sent = sent.into_inner().unwrap();
    assert_eq!(sent.remove(0), "있음.mp4");
    sent.sort();
    assert_eq!(
        sent,
        ["있음.ass", "있음.chat.jsonl", "있음.srt", "자막만.mp4"]
    );
    for n in ["다른 영상.mp4", "막힘.mp4", "자막만.srt", "휴지통 없음.mp4"] {
        assert!(t.path().join(n).is_file(), "{n}");
    }
}

/// 같은 자리에 다시 받는 중이면 휴지통으로 보내지 않는다.
#[tokio::test(start_paused = true)]
async fn a_file_being_written_does_not_go_to_the_trash() {
    let lab = Lab::new(LIMITS);
    lab.download(request("a"), &video(1, "제목", 0)).await;
    let (id, out) = (lab.records()[0].id, lab.h.output("a"));
    let hold = Script::new().bytes(1, None).until_cancelled();
    lab.h
        .fake
        .script_for(&out, hold.fails(chzzk_core::Error::Cancelled));
    let mut req = request("a");
    req.on_existing = OnExisting::Overwrite;
    let job = lab.h.mgr.enqueue(req, &lab.h.defaults()).unwrap().id;
    until("받는 중", || lab.h.status(job) == JobStatus::Running).await;
    let never = |_: &Path| panic!("보내면 안 된다");
    let got = lab.files.trash(&[id], &never).unwrap();
    assert_eq!(got[0].failure, Some(TrashFailure::Busy));
    assert!(out.is_file());
}

/// 드라이브를 빼면 파일이 없는 것이 아니고, 꽂으면 돌아온다.
#[tokio::test(start_paused = true)]
async fn unplugged_drive_is_not_a_missing_file() {
    let body = video(1, "제목", 0);
    let path = drive('P').join("영상").join("a.mp4");
    let lab = Lab::with(LIMITS, [record(1, &path, body.len())]);
    assert_eq!(lab.state(1), LibraryFileState::DriveMissing);
    let real = lab.plug('P');
    put(&real.join("다른 파일"), b"x");
    assert_eq!(lab.state(1), LibraryFileState::Missing);
    put(&real.join("영상").join("a.mp4"), &body);
    assert_eq!(lab.state(1), LibraryFileState::Present);
}

/// 드라이브를 본 뒤 파일을 보기 전에 뺀 경우도 파일이 없는 것이 아니다.
#[tokio::test(start_paused = true)]
async fn a_drive_unplugged_during_the_check_is_not_a_missing_file() {
    let path = drive('P').join("a.mp4");
    let lab = Lab::with(LIMITS, [record(1, &path, 1)]);
    put(&lab.plug('P').join("b.mp4"), b"x");
    assert_eq!(lab.state(1), LibraryFileState::Missing);
    *lab.probe.unplug_on.lock().unwrap() = Some(path);
    assert_eq!(lab.state(1), LibraryFileState::DriveMissing);
}

/// 드라이브가 있는지조차 볼 수 없으면(권한) 파일이 없다고도 드라이브가 빠졌다고도 하지 않는다.
#[tokio::test(start_paused = true)]
async fn an_unreadable_drive_is_unknown() {
    let body = video(1, "제목", 0);
    let lab = Lab::with(LIMITS, [record(1, drive('P').join("a.mp4"), body.len())]);
    put(&lab.plug('P').join("a.mp4"), &body);
    lab.probe.denied.lock().unwrap().insert(drive('P'));
    assert_eq!(lab.state(1), LibraryFileState::Unknown);
    lab.probe.denied.lock().unwrap().clear();
    assert_eq!(lab.state(1), LibraryFileState::Present);
}

/// Linux는 드라이브를 빼도 마운트 폴더가 빈 채 남을 수 있다.
#[cfg(target_os = "linux")]
#[tokio::test(start_paused = true)]
async fn an_empty_mount_folder_is_an_unplugged_drive() {
    let lab = Lab::with(LIMITS, [record(1, drive('P').join("a.mp4"), 1)]);
    lab.plug('P');
    assert_eq!(lab.state(1), LibraryFileState::DriveMissing);
}

/// 멈춘 드라이브는 '모름'이고 다른 드라이브의 답을 막지 않는다.
#[tokio::test(start_paused = true)]
async fn a_stuck_drive_does_not_block_another() {
    let body = video(1, "제목", 0);
    let lab = Lab::with(
        Limits {
            path: Duration::from_millis(400),
            ..LIMITS
        },
        [
            record(1, drive('P').join("a.mp4"), body.len()),
            record(2, drive('Q').join("a.mp4"), body.len()),
            record(3, drive('P').join("b.mp4"), body.len()),
        ],
    );
    put(&lab.plug('Q').join("a.mp4"), &body);
    lab.probe.stick(drive('P'));
    let start = Instant::now();
    let got = lab.files.check(&[1, 2, 3]).unwrap();
    assert!(start.elapsed() < LONG);
    let states: Vec<_> = got.iter().map(|f| f.state).collect();
    use LibraryFileState::*;
    assert_eq!(states, [Unknown, Present, Unknown]);
}

/// 멈춘 드라이브를 되풀이해 확인해도 스레드가 쌓이지 않고 곧바로 '모름'이다. 돌아오면 다시 확인한다.
#[tokio::test(start_paused = true)]
async fn a_stuck_drive_does_not_pile_up_threads() {
    let body = video(1, "제목", 0);
    let limits = Limits {
        path: SHORT,
        folder: SHORT,
        ..LIMITS
    };
    let lab = Lab::with(limits, [record(1, drive('P').join("a.mp4"), body.len())]);
    put(&lab.plug('P').join("a.mp4"), &body);
    lab.probe.stick(drive('P'));
    assert_eq!(lab.state(1), LibraryFileState::Unknown);
    let calls = lab.probe.calls.load(Ordering::SeqCst);
    for _ in 0..5 {
        assert_eq!(lab.state(1), LibraryFileState::Unknown);
    }
    // 열기·폴더 보기도 단정하지 않고 OS에 넘긴다
    let path = drive('P').join("a.mp4");
    assert_eq!(lab.files.open_target(1).unwrap(), path);
    assert_eq!(lab.files.reveal_target(1).unwrap(), Reveal::Item(path));
    assert_eq!(lab.files.begin_relink(1).unwrap(), None);
    assert_eq!(lab.probe.calls.load(Ordering::SeqCst), calls);
    assert_eq!(lab.probe.waiting(), 1);
    lab.probe.release();
    until("드라이브가 돌아옴", || {
        lab.state(1) == LibraryFileState::Present
    })
    .await;
}

/// 외장 드라이브의 맨 위 폴더를 고른 찾기가 멈춰도 내장 디스크의 파일은 확인한다.
#[tokio::test(start_paused = true)]
async fn a_stuck_drive_root_does_not_block_the_internal_disk() {
    let t = TempDir::new().unwrap();
    let body = video(1, "제목", 0);
    let here = t.path().join("a.mp4");
    put(&here, &body);
    let lab = Lab::with(
        Limits {
            path: Duration::from_millis(400),
            scan: SHORT,
            ..LIMITS
        },
        [
            record(1, &here, body.len()),
            record(2, drive('P').join("b.mp4"), 1),
        ],
    );
    lab.plug('P');
    lab.probe.stick(drive('P'));
    let got = lab.scan(&drive('P'));
    assert_eq!((got.linked, got.truncated), (0, true));
    assert_eq!(lab.probe.waiting(), 1);
    assert_eq!(lab.state(1), LibraryFileState::Present);
    assert_eq!(lab.state(2), LibraryFileState::Unknown);
}

/// 다운로드 목록의 '파일 없음'은 확실할 때만 바뀐다. 드라이브를 뺀 것으로는 바뀌지 않는다.
#[tokio::test(start_paused = true)]
async fn check_updates_job_missing_only_when_sure() {
    let lab = Lab::new(LIMITS);
    let body = video(1, "제목", 0);
    let job = lab.download(request("a"), &body).await;
    let id = lab.records()[0].id;
    let out = lab.h.output("a");
    let missing = || lab.h.job(job).missing;
    assert_eq!(lab.state(id), LibraryFileState::Present);
    std::fs::remove_file(&out).unwrap();
    assert_eq!(lab.state(id), LibraryFileState::Missing);
    assert!(missing());
    // 다른 영상이 들어와도, 막혀도 그대로다
    put(&out, &video(2, "제목", 300));
    assert_eq!(lab.state(id), LibraryFileState::Different);
    assert!(missing());
    lab.probe.denied.lock().unwrap().insert(out.clone());
    assert_eq!(lab.state(id), LibraryFileState::Unknown);
    assert!(missing());
    lab.probe.denied.lock().unwrap().clear();
    put(&out, &body);
    assert_eq!(lab.state(id), LibraryFileState::Present);
    assert!(!missing());
}

/// 앱을 열 때는 파일을 보지 않고, 연 뒤에 본다. 멈춘 드라이브가 있어도 연다.
#[tokio::test(start_paused = true)]
async fn completed_jobs_are_checked_after_opening() {
    let lab = Lab::new(LIMITS);
    let body = video(1, "제목", 0);
    let gone = lab.download(request("a"), &body).await;
    let here = lab.download(request("b"), &body).await;
    std::fs::remove_file(lab.h.output("a")).unwrap();
    let mgr = lab.h.reopen(1);
    let missing = |id| mgr.list().iter().find(|j| j.id == id).unwrap().missing;
    assert!(!missing(gone));
    let probe = Arc::new(Probe::default());
    let limits = Limits {
        path: SHORT,
        ..LIMITS
    };
    let files = LibraryFiles::new(mgr.clone(), Arc::new(SharedProbe(probe.clone())), limits);
    probe.stick(lab.h.dir.path());
    files.check_completed_jobs();
    assert!(!missing(gone), "모르면 적지 않는다");
    probe.release();
    until("확인", || {
        files.check_completed_jobs();
        missing(gone)
    })
    .await;
    assert!(!missing(here));
}

/// 파일 확인이 보내는 갱신은 상태가 바뀐 것이 아니다: 완료 알림을 만드는 출구는 이것을 가른다.
#[tokio::test(start_paused = true)]
async fn file_checks_are_refreshes_not_transitions() {
    #[derive(Clone, Default)]
    struct Split(Arc<Mutex<(usize, usize)>>);
    impl chzzk_shell::EventSink for Split {
        fn send(&self, _: JobEvent) -> bool {
            self.0.lock().unwrap().0 += 1;
            true
        }
        fn refresh(&self, _: JobEvent) -> bool {
            self.0.lock().unwrap().1 += 1;
            true
        }
    }
    let lab = Lab::new(LIMITS);
    lab.download(request("a"), &video(1, "제목", 0)).await;
    let sink = Split::default();
    lab.h.mgr.subscribe(Box::new(sink.clone()));
    std::fs::remove_file(lab.h.output("a")).unwrap();
    lab.files.check_completed_jobs();
    assert_eq!(*sink.0.lock().unwrap(), (0, 1));
    let moved = lab.dir().join("a.mp4");
    put(&moved, &video(1, "제목", 0));
    let id = lab.records()[0].id;
    assert_eq!(lab.files.relink(id, &moved).unwrap(), linked(0));
    assert_eq!(*sink.0.lock().unwrap(), (0, 2));
}

// ----- 열기 -----

#[tokio::test(start_paused = true)]
async fn open_and_reveal_judge_like_the_download_list() {
    let t = TempDir::new().unwrap();
    let (a, exe) = (t.path().join("a.mp4"), t.path().join("a.exe"));
    let lab = Lab::with(LIMITS, [record(1, &a, 1), record(2, &exe, 1)]);
    put(&a, b"x");
    put(&exe, b"x");
    assert_eq!(lab.files.open_target(1).unwrap(), a);
    assert_eq!(lab.files.reveal_target(1).unwrap(), Reveal::Item(a.clone()));
    for id in [2, 9] {
        let e = lab.files.open_target(id).unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidInput, "{id}");
    }
    std::fs::remove_file(&a).unwrap();
    let e = lab.files.open_target(1).unwrap_err();
    assert_eq!(e.code, ErrorCode::FileMissing);
    let folder = Reveal::Folder(t.path().to_path_buf());
    assert_eq!(lab.files.reveal_target(1).unwrap(), folder);
    t.close().unwrap();
    let e = lab.files.reveal_target(1).unwrap_err();
    assert_eq!(e.code, ErrorCode::FileMissing);
}

/// 다른 영상으로 바뀐 파일은 '다른 파일'로 보이므로 열지도 보여 주지도 않는다. 제때 확인하지 못하면 OS에 맡긴다.
#[tokio::test(start_paused = true)]
async fn open_and_reveal_refuse_another_video() {
    let t = TempDir::new().unwrap();
    let at = |n: &str| t.path().join(n);
    let mut limits = LIMITS;
    limits.path = SHORT;
    let lab = Lab::with(
        limits,
        [
            record(1, at("바뀜.mp4"), 1),
            LibraryRecord {
                replaced: true,
                ..record(2, at("덮임.mp4"), 1)
            },
            record(3, at("커짐.mp4"), 1),
        ],
    );
    put(&at("바뀜.mp4"), &video(9, "제목", 0));
    put(&at("덮임.mp4"), &video(9, "제목", 0));
    put(&at("커짐.mp4"), &video(3, "제목", 0));
    for id in [1, 2] {
        assert_eq!(lab.state(id), LibraryFileState::Different);
        let e = lab.files.open_target(id).unwrap_err();
        assert_eq!(e.code, ErrorCode::FileMissing, "{id}");
        let e = lab.files.reveal_target(id).unwrap_err();
        assert_eq!(e.code, ErrorCode::FileMissing, "{id}");
    }
    assert_eq!(lab.files.open_target(3).unwrap(), at("커짐.mp4"));
    lab.probe.stick(at("바뀜.mp4"));
    assert_eq!(lab.files.open_target(1).unwrap(), at("바뀜.mp4"));
}

/// 같은 영상의 다른 구간으로 바뀐 파일도 다른 파일이다. 읽을 수 없거나 모르는 것은 다르다고 하지 않는다.
#[tokio::test(start_paused = true)]
async fn open_and_check_refuse_another_part_of_the_same_video() {
    use LibraryFileState::{Different, Present};
    let t = TempDir::new().unwrap();
    let cut = "제목 (0.00.05~0.01.05)";
    let other = "제목 (0.00.06~0.01.05)";
    let part = |r: LibraryRecord| LibraryRecord {
        range: range(5, Some(65)),
        ..r
    };
    let unknown = |r: LibraryRecord| LibraryRecord {
        range_unknown: true,
        ..r
    };
    let same = |r: LibraryRecord| r;
    type Row<'a> = (
        &'a dyn Fn(LibraryRecord) -> LibraryRecord,
        &'a str,
        LibraryFileState,
    );
    let rows: [Row; 7] = [
        (&part, cut, Present),
        (&part, other, Different),
        (&part, "제목", Different),
        (&part, "제목 (0.99.00~)", Present),
        (&same, "제목", Present),
        (&same, cut, Different),
        (&unknown, cut, Present),
    ];
    let at = |i: usize| t.path().join(format!("{i}.mp4"));
    let records = rows
        .iter()
        .enumerate()
        .map(|(i, r)| r.0(record(1, at(i), 1)));
    let lab = Lab::with(LIMITS, records);
    for (i, (_, title, want)) in rows.iter().enumerate() {
        put(&at(i), &video(1, title, 0));
        let id = i as u64 + 1;
        assert_eq!(lab.state(id), *want, "{i}");
        let opened = lab.files.open_target(id).map_err(|e| e.code);
        match want {
            Different => assert_eq!(opened, Err(ErrorCode::FileMissing), "{i}"),
            _ => assert_eq!(opened, Ok(at(i)), "{i}"),
        }
    }
}

// ----- 다시 잇기 -----

/// 옮긴 파일을 이으면 자리와 크기만 바뀐다. 이 파일을 만든 완료 작업도 함께 옮긴다.
#[tokio::test(start_paused = true)]
async fn relink_moves_the_record_and_its_job() {
    let lab = Lab::new(LIMITS);
    let job = lab.download(request("a"), &video(1, "제목", 0)).await;
    let before = lab.records()[0].clone();
    let moved = lab.dir().join("새 이름.mp4");
    let body = video(1, "제목", 77);
    put(&moved, &body);
    std::fs::remove_file(lab.h.output("a")).unwrap();
    assert_eq!(lab.state(before.id), LibraryFileState::Missing);
    assert_eq!(lab.files.relink(before.id, &moved).unwrap(), linked(0));
    let after = lab.records()[0].clone();
    assert_eq!(
        *after,
        LibraryRecord {
            output: moved.clone(),
            bytes: Some(body.len() as u64),
            earlier: vec![before.output.clone()],
            ..LibraryRecord::clone(&before)
        }
    );
    let j = lab.h.job(job);
    assert_eq!(j.output, moved.to_string_lossy());
    assert!(!j.missing);
    assert_eq!(lab.state(after.id), LibraryFileState::Present);
    // 다시 켜도 기록 하나, 새 자리 그대로다
    let again = lab.h.reopen(1);
    let records = again.library().unwrap().records();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0], after);
}

/// 받은 기록만 저장되고 꺼졌다. 작업의 자리는 옛것이지만 기록이 둘로 늘지 않는다.
#[tokio::test(start_paused = true)]
async fn relink_survives_a_crash_before_jobs_json() {
    let lab = Lab::new(LIMITS);
    lab.download(request("a"), &video(1, "제목", 0)).await;
    lab.h.mgr.flush();
    let jobs = lab.h.dir.path().join("data/jobs.json");
    let old = std::fs::read(&jobs).unwrap();
    let moved = lab.dir().join("b.mp4");
    put(&moved, &video(1, "제목", 0));
    let id = lab.records()[0].id;
    assert_eq!(lab.files.relink(id, &moved).unwrap(), linked(0));
    lab.h.mgr.flush();
    lab.h.mgr.library().unwrap().flush();
    std::fs::write(&jobs, old).unwrap();
    let again = common::harness::open_with(lab.h.dir.path(), &lab.h.fake, 1, false);
    let records = again.library().unwrap().records();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].output, moved);
    assert_eq!(again.list()[0].output, moved.to_string_lossy());
}

/// 같은 파일을 만든 완료가 둘이면 기록은 늦은 것 하나다. 둘 다 기록의 새 자리를 따르고 기록이 늘지 않는다.
#[tokio::test(start_paused = true)]
async fn older_completions_follow_the_record_after_a_crash() {
    let lab = Lab::new(LIMITS);
    lab.download(request("a"), &video(1, "제목", 0)).await;
    lab.download(request("a"), &video(1, "제목", 0)).await;
    lab.h.mgr.flush();
    let jobs = lab.h.dir.path().join("data/jobs.json");
    let old = std::fs::read(&jobs).unwrap();
    let moved = lab.dir().join("b.mp4");
    put(&moved, &video(1, "제목", 0));
    let id = lab.records()[0].id;
    assert_eq!(lab.files.relink(id, &moved).unwrap(), linked(0));
    lab.h.mgr.flush();
    std::fs::write(&jobs, old).unwrap();
    let again = common::harness::open_with(lab.h.dir.path(), &lab.h.fake, 1, false);
    assert_eq!(again.library().unwrap().records().len(), 1);
    let list = again.list();
    assert_eq!(list.len(), 2);
    assert!(list.iter().all(|j| Path::new(&j.output) == moved));
}

/// 받은 기록을 저장하지 못하면 잇지 않은 것이다: 오류를 돌려주고 기록도 작업도 그대로다. 작업만 새 자리로 저장되면 다음
/// 시작이 옛 기록에 맞춰 되돌린다. 저장할 수 있게 되면 이어진다.
#[tokio::test(start_paused = true)]
async fn a_relink_that_cannot_be_saved_is_an_error() {
    let broken = Arc::new(AtomicBool::new(false));
    let lab = Lab::unsavable(&broken);
    let job = lab.download(request("a"), &video(1, "제목", 0)).await;
    lab.h.mgr.flush();
    std::fs::remove_file(lab.h.output("a")).unwrap();
    let moved = lab.dir().join("b.mp4");
    put(&moved, &video(1, "제목", 0));
    put(&lab.dir().join("c.mp4"), &video(2, "제목", 0));
    let before = lab.records();
    broken.store(true, Ordering::SeqCst);
    let e = lab.files.relink(before[0].id, &moved).unwrap_err();
    assert_eq!(e.code, ErrorCode::DiskFull);
    let ticket = lab.files.begin_scan().unwrap();
    let e = lab.files.scan(&ticket, &lab.dir()).unwrap_err();
    assert_eq!(e.code, ErrorCode::DiskFull);
    drop(ticket);
    assert_eq!(lab.records(), before);
    assert_eq!(lab.h.job(job).output, lab.h.output("a").to_string_lossy());
    lab.h.mgr.flush();
    assert_eq!(
        lab.after_crash(),
        (vec![lab.h.output("a")], vec![lab.h.output("a")])
    );

    broken.store(false, Ordering::SeqCst);
    assert_eq!(lab.files.relink(before[0].id, &moved).unwrap(), linked(0));
    lab.h.mgr.flush();
    assert_eq!(lab.after_crash(), (vec![moved.clone()], vec![moved]));
}

/// 기록을 저장하지 못하는 동안 같은 파일을 두 번 받고 목록을 비웠다. 다시 이은 뒤 작업 목록을 새로 저장하기 전에 꺼져도
/// 옛 자리의 기록이 생기지 않는다.
#[tokio::test(start_paused = true)]
async fn unsaved_completions_do_not_return_to_the_old_path() {
    let broken = Arc::new(AtomicBool::new(true));
    let lab = Lab::unsavable(&broken);
    for _ in 0..2 {
        lab.download(request("a"), &video(1, "제목", 0)).await;
    }
    lab.h.mgr.clear_finished();
    lab.h.mgr.flush();
    assert_eq!(lab.after_crash().0, [lab.h.output("a")]);
    broken.store(false, Ordering::SeqCst);
    let moved = lab.dir().join("b.mp4");
    put(&moved, &video(1, "제목", 0));
    let id = lab.records()[0].id;
    assert_eq!(lab.files.relink(id, &moved).unwrap(), linked(0));
    lab.h.mgr.library().unwrap().flush();
    assert_eq!(lab.after_crash(), (vec![moved], vec![]));
}

/// 같은 파일을 만든 더 이른 완료에 받다 만 채팅이 있으면 그 작업은 옛 자리에 남는다. 그래도 그 자리의 기록이 새로 생기지
/// 않는다. 두 번 옮겨도 같다.
#[tokio::test(start_paused = true)]
async fn an_older_completion_left_behind_does_not_become_a_record() {
    let lab = Lab::new(LIMITS);
    let out = lab.h.output("a");
    let part = ChatScript::new().part(3).wait_cancel();
    lab.h.fake.chat_for(out.clone(), part);
    let mut req = request("a");
    req.save_chat = true;
    let first = lab.download(req, &video(1, "제목", 0)).await;
    let phase = || lab.h.job(first).chat.map(|c| c.phase);
    until("채팅 받는 중", || phase() == Some(ChatPhase::Running)).await;
    lab.h.mgr.pause_chat(first).unwrap();
    until("채팅 멈춤", || phase() == Some(ChatPhase::Paused)).await;
    lab.download(request("a"), &video(1, "제목", 0)).await;
    let id = lab.records()[0].id;
    assert_eq!(lab.records().len(), 1);
    for name in ["b.mp4", "c.mp4"] {
        let moved = lab.dir().join(name);
        put(&moved, &video(1, "제목", 0));
        assert_eq!(lab.files.relink(id, &moved).unwrap(), linked(0));
        lab.h.mgr.flush();
        let want = (vec![moved.clone()], vec![out.clone(), moved]);
        assert_eq!(lab.after_crash(), want);
    }
}

/// 받다 만 채팅 때문에 완료 작업이 옛 자리에 남은 기록을, 옮긴 자리에 같은 영상을 다시 받아 새 기록이 대신했다. 옛 자리의
/// 완료가 다시 켤 때 기록이 되지 않는다.
#[tokio::test(start_paused = true)]
async fn a_new_download_over_a_moved_file_keeps_its_earlier_places() {
    let lab = Lab::new(LIMITS);
    let out = lab.h.output("a");
    let part = ChatScript::new().part(3).wait_cancel();
    lab.h.fake.chat_for(out.clone(), part);
    let mut req = request("a");
    req.save_chat = true;
    let first = lab.download(req, &video(1, "제목", 0)).await;
    let phase = || lab.h.job(first).chat.map(|c| c.phase);
    until("채팅 받는 중", || phase() == Some(ChatPhase::Running)).await;
    lab.h.mgr.pause_chat(first).unwrap();
    until("채팅 멈춤", || phase() == Some(ChatPhase::Paused)).await;
    let moved = lab.h.output("b");
    put(&moved, &video(1, "제목", 0));
    let id = lab.records()[0].id;
    assert_eq!(lab.files.relink(id, &moved).unwrap(), linked(0));
    lab.download(request("b"), &video(1, "제목", 0)).await;
    assert_eq!(lab.records().len(), 1);
    assert_ne!(lab.records()[0].id, id);
    lab.h.mgr.flush();
    assert_eq!(lab.after_crash(), (vec![moved.clone()], vec![out, moved]));
}

/// 폴더 찾기가 기록을 이은 뒤 완료 작업을 옮기기 전에 사용자가 다른 파일을 직접 골랐다. 완료 작업도 직접 고른 것을 가리킨다.
#[tokio::test(start_paused = true)]
async fn a_job_follows_the_file_picked_last() {
    let lab = Lab::new(LIMITS);
    let job = lab.download(request("a"), &video(1, "제목", 0)).await;
    std::fs::remove_file(lab.h.output("a")).unwrap();
    let id = lab.records()[0].id;
    let found = lab.dir().join("찾은 곳/a.mp4");
    let picked = lab.dir().join("고른 곳/c.mp4");
    put(&found, &video(1, "제목", 0));
    put(&picked, &video(1, "제목", 0));
    // 기록이 저장된 뒤, 작업을 옮기기 전에 불린다
    let once = AtomicBool::new(false);
    let (files, to) = (lab.files.clone(), picked.clone());
    lab.h.mgr.library().unwrap().set_observer(Arc::new(move || {
        if !once.swap(true, Ordering::SeqCst) {
            assert_eq!(files.relink(id, &to).unwrap(), linked(0));
        }
    }));
    lab.scan(found.parent().unwrap());
    assert_eq!(lab.records()[0].output, picked);
    assert_eq!(lab.h.job(job).output, picked.to_string_lossy());
}

/// 이름에 유니코드로 적을 수 없는 글자가 든 파일은 `library.json`에 적지 못한다. 하나라도 들면 그 뒤로 아무 기록도 저장되지
/// 않으므로 폴더에서 찾을 때 건너뛰고, 직접 고르면 바로 오류다.
#[cfg(any(windows, target_os = "linux"))]
#[tokio::test(start_paused = true)]
async fn names_that_cannot_be_saved_are_left_out() {
    #[cfg(windows)]
    let bad = {
        use std::os::windows::ffi::OsStringExt;
        std::ffi::OsString::from_wide(&[0xd800, 0x2e, 0x6d, 0x70, 0x34])
    };
    #[cfg(target_os = "linux")]
    let bad = {
        use std::os::unix::ffi::OsStringExt;
        std::ffi::OsString::from_vec(b"\xff.mp4".to_vec())
    };
    let lab = Lab::new(LIMITS);
    lab.download(request("a"), &video(1, "제목", 0)).await;
    let t = TempDir::new().unwrap();
    put(&t.path().join(&bad), &video(2, "제목", 0));
    put(&t.path().join("b.mp4"), &video(3, "제목", 0));
    let id = lab.records()[0].id;
    let e = lab.files.relink(id, &t.path().join(&bad)).unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
    assert_eq!(lab.scan(t.path()).linked, 1);
    assert_eq!(lab.records().len(), 2);
    let json = lab.library_json();
    assert!(json.contains("b.mp4"), "저장됐다");
}

/// 같은 폴더의 다른 파일을 찾는 사이 사용자가 그 기록의 파일을 직접 골랐다. 직접 고른 것이 남는다.
#[tokio::test(start_paused = true)]
async fn finding_others_keeps_what_the_user_picked_meanwhile() {
    let t = TempDir::new().unwrap();
    let old = |n: &str| t.path().join("옛").join(n);
    let found = |n: &str| t.path().join("찾은 곳").join(n);
    let picked = t.path().join("고른 곳").join("둘.mp4");
    let body = video(2, "제목", 0);
    let lab = Lab::with(
        LIMITS,
        [
            record(1, old("하나.mp4"), 1),
            record(2, old("둘.mp4"), body.len()),
        ],
    );
    put(&found("하나.mp4"), &video(1, "제목", 0));
    put(&found("둘.mp4"), &body);
    put(&picked, &body);
    lab.probe.stick(found("둘.mp4"));
    std::thread::scope(|s| {
        let first = s.spawn(|| lab.files.relink(1, &found("하나.mp4")));
        while lab.probe.waiting() == 0 {
            std::thread::yield_now();
        }
        assert_eq!(lab.files.relink(2, &picked).unwrap(), linked(0));
        lab.probe.release();
        assert_eq!(first.join().unwrap().unwrap(), linked(0));
    });
    assert_eq!(lab.records()[1].output, picked);
}

#[tokio::test(start_paused = true)]
async fn relink_refuses_other_videos_and_taken_files() {
    let t = TempDir::new().unwrap();
    let at = |n: &str| t.path().join(n);
    let audio = LibraryRecord {
        audio_only: true,
        ..record(1, at("없음.m4a"), 1)
    };
    let cut = LibraryRecord {
        range: range(5, Some(65)),
        ..record(1, at("없음2.mp4"), 1)
    };
    let named = LibraryRecord {
        title: "제목 (0.00.05~0.01.05)".into(),
        ..record(1, at("없음3.mp4"), 1)
    };
    let lab = Lab::with(
        LIMITS,
        [
            record(1, at("없음1.mp4"), 1), // 1
            audio,                         // 2
            cut,                           // 3
            recording(at("없음4.mp4"), 1), // 4
            record(8, at("주인.mp4"), 1),  // 5
            named,                         // 6
        ],
    );
    let live_other = mp4(
        &[(
            CMT,
            "https://chzzk.naver.com/live/000000000000000000000000000000a1",
        )],
        0,
    );
    let files: [(&str, Vec<u8>); 10] = [
        ("전체.mp4", video(1, "제목", 0)),
        ("구간.mp4", video(1, "제목 (0.00.05~0.01.05)", 0)),
        ("다른 구간.mp4", video(1, "제목 (0.00.06~0.01.05)", 0)),
        ("못 읽는 구간.mp4", video(1, "제목 (0.99.00~)", 0)),
        ("다른 영상.mp4", video(2, "제목", 0)),
        ("소리.m4a", video(1, "제목", 0)),
        ("주소 없음.mp4", mp4(&[(NAM, "제목 (0.00.06~)")], 0)),
        ("방송.mp4", live(0)),
        ("다른 방송.mp4", live_other),
        ("주인.mp4", video(1, "제목", 0)),
    ];
    for (name, body) in &files {
        put(&at(name), body);
    }
    let taken = RelinkResultDto::Taken;
    let other = RelinkResultDto::OtherVideo;
    for (id, name, want) in [
        (1, "주인.mp4", taken),
        (1, "다른 영상.mp4", other),
        (1, "소리.m4a", other),
        (1, "구간.mp4", other),
        (1, "방송.mp4", other),
        (2, "전체.mp4", other),
        (3, "전체.mp4", other),
        (3, "다른 구간.mp4", other),
        (4, "다른 방송.mp4", other),
        (4, "전체.mp4", other),
        // 모르는 것은 사용자를 믿는다
        (3, "못 읽는 구간.mp4", linked(0)),
        (3, "구간.mp4", linked(0)),
        (3, "주소 없음.mp4", linked(0)),
        (2, "소리.m4a", linked(0)),
        (4, "방송.mp4", linked(0)),
        (1, "전체.mp4", linked(0)),
        // 전체를 받은 영상의 제목이 원래 그런 꼬리로 끝난다
        (6, "구간.mp4", linked(0)),
    ] {
        assert_eq!(
            lab.files.relink(id, &at(name)).unwrap(),
            want,
            "{id} {name}"
        );
    }
}

/// 이미 가리키던 파일을 다시 고른 경우.
#[tokio::test(start_paused = true)]
async fn relink_to_its_own_path() {
    let t = TempDir::new().unwrap();
    let at = |n: &str| t.path().join(format!("{n}.mp4"));
    let replaced = |no, name| LibraryRecord {
        replaced: true,
        ..record(no, at(name), 1)
    };
    let lab = Lab::with(
        LIMITS,
        [
            record(1, at("a"), 1),
            replaced(2, "b"),
            replaced(3, "c"),
            replaced(4, "d"),
            record(5, at("d"), 1),
            record(6, at("짝"), 1),
        ],
    );
    let body = video(1, "제목", 40);
    put(&at("a"), &body);
    put(&at("b"), &video(2, "제목", 0));
    put(&at("c"), &mp4(&[(NAM, "제목")], 0));
    put(&at("d"), &video(4, "제목", 0));
    put(&t.path().join("x/짝.mp4"), &video(6, "제목", 0));

    assert_eq!(lab.files.relink(1, &at("a")).unwrap(), linked(0));
    assert_eq!(lab.records()[0].bytes, Some(body.len() as u64));
    assert_eq!(lab.files.relink(2, &at("b")).unwrap(), linked(0));
    assert!(!lab.records()[1].replaced, "원래 영상이 돌아와 있다");
    let other = RelinkResultDto::OtherVideo;
    assert_eq!(lab.files.relink(3, &at("c")).unwrap(), other);
    assert!(lab.records()[2].replaced, "덮인 것을 아는데 주소가 없다");
    // 자기 자리이지만 지금 주인은 다른 기록이다
    assert_eq!(
        lab.files.relink(4, &at("d")).unwrap(),
        RelinkResultDto::Taken
    );
}

#[tokio::test(start_paused = true)]
async fn relink_rejects_what_is_not_a_file() {
    let t = TempDir::new().unwrap();
    let lab = Lab::with(LIMITS, [record(1, t.path().join("a.mp4"), 1)]);
    let dir = t.path().join("폴더.mp4");
    std::fs::create_dir(&dir).unwrap();
    put(&t.path().join("a.txt"), b"x");
    let code = |id, name: &str| {
        let path = t.path().join(name);
        lab.files.relink(id, &path).unwrap_err().code
    };
    assert_eq!(code(1, "폴더.mp4"), ErrorCode::FileMissing);
    assert_eq!(code(1, "없음.mp4"), ErrorCode::FileMissing);
    assert_eq!(code(1, "a.txt"), ErrorCode::InvalidInput);
    assert_eq!(code(9, "a.mp4"), ErrorCode::InvalidInput);
    let e = lab.files.begin_relink(9).unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
    // 고르는 창은 기록의 폴더에서 연다
    let start = lab.files.begin_relink(1).unwrap();
    assert_eq!(start.as_deref(), Some(t.path()));
    // 지울 것으로 표시한 기록은 없는 번호다
    lab.h.mgr.library().unwrap().hold(1).unwrap();
    assert_eq!(code(1, "a.mp4"), ErrorCode::InvalidInput);
}

/// 있는 파일인데 열 수 없으면 없는 파일이라고 하지 않고, 기록은 그대로다.
#[tokio::test(start_paused = true)]
async fn relink_tells_an_unreadable_file_from_a_missing_one() {
    let t = TempDir::new().unwrap();
    let lab = Lab::with(LIMITS, [record(1, t.path().join("옛.mp4"), 1)]);
    let picked = t.path().join("a.mp4");
    put(&picked, &video(1, "제목", 0));
    lab.probe.denied.lock().unwrap().insert(picked.clone());
    let e = lab.files.relink(1, &picked).unwrap_err();
    assert_eq!(e.code, ErrorCode::Io);
    assert_eq!(lab.records()[0].output, t.path().join("옛.mp4"));
}

/// 고른 파일을 읽는 사이 그 기록을 지웠다(아직 되돌릴 수 있다). 지운 기록을 잇지 않고, 되돌리면 전 그대로다.
#[tokio::test(start_paused = true)]
async fn relink_does_not_revive_a_record_removed_meanwhile() {
    let t = TempDir::new().unwrap();
    let lab = Lab::with(LIMITS, [record(1, t.path().join("옛.mp4"), 1)]);
    let picked = t.path().join("a.mp4");
    put(&picked, &video(1, "제목", 0));
    lab.probe.stick(&picked);
    let e = std::thread::scope(|s| {
        let relink = s.spawn(|| lab.files.relink(1, &picked));
        while lab.probe.waiting() == 0 {
            std::thread::yield_now();
        }
        lab.h.mgr.library().unwrap().hold(1).unwrap();
        lab.probe.release();
        relink.join().unwrap().unwrap_err()
    });
    assert_eq!(e.code, ErrorCode::InvalidInput);
    lab.h.mgr.library().unwrap().undo(1);
    assert_eq!(lab.records()[0].output, t.path().join("옛.mp4"));
}

/// 고른 파일을 읽는 사이 새로 받은 영상이 그 자리에 저장됐다. 한 파일을 두 기록이 갖지 않는다.
#[tokio::test(start_paused = true)]
async fn relink_does_not_share_a_file_saved_meanwhile() {
    let lab = Lab::new(LIMITS);
    lab.download(request("a"), &video(1, "제목", 0)).await;
    std::fs::remove_file(lab.h.output("a")).unwrap();
    let id = lab.records()[0].id;
    let picked = lab.h.output("b");
    put(&picked, &video(1, "제목", 5));
    lab.probe.stick(&picked);
    let (files, path) = (lab.files.clone(), picked.clone());
    let relink = std::thread::spawn(move || files.relink(id, &path));
    while lab.probe.waiting() == 0 {
        std::thread::yield_now();
    }
    let mut req = request("b");
    req.on_existing = OnExisting::Overwrite;
    lab.download(req, &video(1, "제목", 9)).await;
    lab.probe.release();
    assert_eq!(relink.join().unwrap().unwrap(), RelinkResultDto::Taken);
    let owners = lab.records().iter().filter(|r| r.output == picked).count();
    assert_eq!(owners, 1);
}

/// 받다 만 채팅은 작업의 파일 자리 옆에 있다. 작업까지 옮기면 이어받을 채팅을 잃으므로 기록만 옮긴다.
#[tokio::test(start_paused = true)]
async fn relink_leaves_a_job_whose_chat_is_unfinished() {
    let lab = Lab::new(LIMITS);
    let out = lab.h.output("a");
    lab.h
        .fake
        .chat_for(out.clone(), ChatScript::new().part(3).wait_cancel());
    let mut req = request("a");
    req.save_chat = true;
    let job = lab.download(req, &video(1, "제목", 0)).await;
    let phase = || lab.h.job(job).chat.map(|c| c.phase);
    let moved = lab.dir().join("b.mp4");
    put(&moved, &video(1, "제목", 5));
    let id = lab.records()[0].id;
    until("채팅 받는 중", || phase() == Some(ChatPhase::Running)).await;
    for paused in [false, true] {
        if paused {
            lab.h.mgr.pause_chat(job).unwrap();
            until("채팅 멈춤", || phase() == Some(ChatPhase::Paused)).await;
        }
        assert_eq!(lab.files.relink(id, &moved).unwrap(), linked(0));
        assert_eq!(lab.records()[0].output, moved);
        assert_eq!(lab.h.job(job).output, out.to_string_lossy(), "{paused}");
    }
}

// ----- 함께 찾기 -----

/// 하나를 이으면 같은 폴더로 함께 옮긴 다른 파일도 잇는다. 하나로 정해지지 않는 것은 그대로 둔다.
#[tokio::test(start_paused = true)]
async fn relink_finds_the_others_in_the_same_folder() {
    let t = TempDir::new().unwrap();
    let old = |n: &str| t.path().join("옛").join(n);
    let new = |n: &str| t.path().join("새").join(n);
    let len = |b: &[u8]| b.len();
    let by_size = mp4(&[(NAM, "제목")], 111);
    let by_address = video(3, "제목", 222);
    let renamed = video(4, "제목", 333);
    let twice = video(7, "제목", 444);
    let on_drive = video(9, "제목", 555);
    let nfd = video(10, "제목", 666);
    let broadcast = live(777);
    let present = video(12, "제목", 888);
    let rows = [
        record(1, old("고른 것.mp4"), 1),                              // 1
        record(2, old("이름과 크기.mp4"), len(&by_size)),              // 2 잇는다
        record(3, old("이름과 주소.mp4"), 5),                          // 3 잇는다
        record(4, old("바뀐 이름.mp4"), len(&renamed)),                // 4 잇는다(주소와 크기)
        record(5, old("이름만.mp4"), 5),                               // 5 주소도 크기도 모름
        record(6, old("주소가 다름.mp4"), len(&video(60, "제목", 6))), // 6
        record(7, old("둘 중 하나.mp4"), len(&twice)),                 // 7 파일 둘에 맞음
        record(9, drive('P').join("뺀 드라이브.mp4"), len(&on_drive)), // 8
        record(10, old("\u{ac00}.mp4"), len(&nfd)),                    // 9 잇는다(풀어 쓴 이름)
        recording(old("방송.mp4"), 5),                                 // 10 이름과 채널만 같음
        recording(old("방송2.mp4"), len(&broadcast)),                  // 11 잇는다
        record(12, t.path().join("있음.mp4"), len(&present)),          // 12 옮기지 않았다
    ];
    for (name, body) in [
        ("고른 것.mp4", &video(1, "제목", 0)),
        ("이름과 크기.mp4", &by_size),
        ("이름과 주소.mp4", &by_address),
        ("다른 이름.mp4", &renamed),
        ("이름만.mp4", &mp4(&[(NAM, "제목")], 99)),
        ("주소가 다름.mp4", &video(60, "제목", 6)),
        ("둘 중 하나.mp4", &twice),
        ("둘 중 하나 (2).mp4", &twice),
        ("뺀 드라이브.mp4", &on_drive),
        ("\u{1100}\u{1161}.mp4", &nfd),
        ("방송.mp4", &live(1)),
        ("방송2.mp4", &broadcast),
        ("있음.mp4", &present),
    ] {
        put(&new(name), body);
    }
    put(&new("아래/이름과 크기.mp4"), &by_size);
    put(&t.path().join("있음.mp4"), &present);
    let lab = Lab::with(LIMITS, rows);
    assert_eq!(lab.files.relink(1, &new("고른 것.mp4")).unwrap(), linked(5));
    let moved: Vec<u64> = lab
        .records()
        .iter()
        .filter(|r| r.output.starts_with(t.path().join("새")))
        .map(|r| r.id)
        .collect();
    assert_eq!(moved, [1, 2, 3, 4, 9, 11]);
    assert_eq!(lab.records()[3].output, new("다른 이름.mp4"));
    assert_eq!(lab.records()[2].bytes, Some(by_address.len() as u64));
}

/// 함께 이은 기록의 완료 작업도 옮기고, 화면에는 한 번씩만 알린다.
#[tokio::test(start_paused = true)]
async fn others_move_their_jobs_too() {
    let lab = Lab::new(LIMITS);
    let (one, two) = (video(1, "제목", 0), video(1, "제목", 9));
    lab.download(request("a"), &one).await;
    let second = lab.download(request("b"), &two).await;
    std::fs::create_dir_all(lab.dir()).unwrap();
    for n in ["a", "b"] {
        std::fs::rename(lab.h.output(n), lab.dir().join(format!("{n}.mp4"))).unwrap();
    }
    let id = lab.records()[0].id;
    let picked = lab.dir().join("a.mp4");
    assert_eq!(lab.files.relink(id, &picked).unwrap(), linked(1));
    let j = lab.h.job(second);
    assert_eq!(j.output, lab.dir().join("b.mp4").to_string_lossy());
    assert!(!j.missing);
    let v = lab.h.jobs_json();
    assert_eq!(
        v["jobs"][1]["output"],
        lab.dir().join("b.mp4").to_str().unwrap()
    );
}

#[tokio::test(start_paused = true)]
async fn finding_others_stops_at_its_file_limit() {
    let t = TempDir::new().unwrap();
    let old = |i: u64| t.path().join(format!("옛/{i}.mp4"));
    let new = |i: u64| t.path().join(format!("새/{i}.mp4"));
    let lab = Lab::with(
        Limits {
            folder_files: 3,
            ..LIMITS
        },
        (1..=6).map(|i| record(i, old(i), 1)),
    );
    for i in 1..=6 {
        put(&new(i), &video(i, "제목", 0));
    }
    let RelinkResultDto::Linked { others } = lab.files.relink(1, &new(1)).unwrap() else {
        panic!("이어야 한다");
    };
    // 고른 파일도 셋 안에 들 수 있다
    assert!((2..=3).contains(&others), "{others}");
}

/// 느린 폴더에서 상한이 지나도 그때까지 찾은 것은 잇는다.
#[tokio::test(start_paused = true)]
async fn finding_others_keeps_what_it_found_in_time() {
    let old = |i: u64| drive('P').join(format!("옛/{i}.mp4"));
    let lab = Lab::with(
        Limits {
            folder: Duration::from_millis(600),
            ..LIMITS
        },
        (1..=40).map(|i| record(i, old(i), 1)),
    );
    let real = lab.plug('P');
    for i in 1..=40 {
        put(&real.join(format!("새/{i}.mp4")), &video(i, "제목", 0));
    }
    *lab.probe.slow_tags.lock().unwrap() = Duration::from_millis(40);
    let picked = drive('P').join("새/1.mp4");
    let RelinkResultDto::Linked { others } = lab.files.relink(1, &picked).unwrap() else {
        panic!("이어야 한다");
    };
    assert!((1..39).contains(&others), "{others}");
}

/// 이은 뒤 같은 폴더가 멈춰도 상한 안에 돌아온다.
#[tokio::test(start_paused = true)]
async fn finding_others_gives_up_on_a_stuck_folder() {
    let t = TempDir::new().unwrap();
    let lab = Lab::with(
        Limits {
            folder: Duration::from_millis(400),
            ..LIMITS
        },
        [
            record(1, t.path().join("a.mp4"), 1),
            record(2, t.path().join("b.mp4"), 1),
        ],
    );
    let real = lab.plug('P');
    put(&real.join("a.mp4"), &video(1, "제목", 0));
    put(&real.join("b.mp4"), &video(2, "제목", 0));
    lab.probe.stick(drive('P').join("b.mp4"));
    let picked = drive('P').join("a.mp4");
    let start = Instant::now();
    assert_eq!(lab.files.relink(1, &picked).unwrap(), linked(0));
    assert!(start.elapsed() < LONG);
    assert_eq!(lab.records()[0].output, picked);
}

/// 고른 파일은 이었는데 그 폴더의 목록을 볼 수 없거나 옆 파일 하나를 열 수 없다. 볼 수 있는 것까지만 잇고 실패로 끝내지 않는다.
#[tokio::test(start_paused = true)]
async fn finding_others_skips_what_it_cannot_read() {
    let t = TempDir::new().unwrap();
    let old = |n: &str| t.path().join("옛").join(n);
    let new = |n: &str| t.path().join("새").join(n);
    for n in 1..=3 {
        put(&new(&format!("{n}.mp4")), &video(n, "제목", 0));
    }
    let lab = Lab::with(
        LIMITS,
        (1..=3).map(|n| record(n, old(&format!("{n}.mp4")), 1)),
    );
    {
        let mut denied = lab.probe.denied.lock().unwrap();
        denied.insert(t.path().join("새"));
        denied.insert(new("2.mp4"));
    }
    assert_eq!(lab.files.relink(1, &new("1.mp4")).unwrap(), linked(0));
    assert_eq!(lab.records()[0].output, new("1.mp4"));

    // 폴더는 보이고 파일 하나만 막혔다
    lab.probe
        .denied
        .lock()
        .unwrap()
        .remove(&t.path().join("새"));
    let again = LibraryRecord::clone(&lab.records()[1]);
    assert_eq!(lab.files.relink(3, &new("3.mp4")).unwrap(), linked(0));
    assert_eq!(*lab.records()[1], again, "열지 못한 파일은 잇지 않는다");
}

// ----- 폴더에서 찾기 -----

#[tokio::test(start_paused = true)]
async fn scan_adds_records_with_what_the_file_says() {
    let lab = Lab::new(LIMITS);
    let dir = lab.dir();
    let at = |n: &str| dir.join(n);
    let clip = "https://chzzk.naver.com/clips/Ab_c-9";
    let files: [(&str, Vec<u8>); 12] = [
        ("전체.mp4", video(1, "영상 제목", 0)),
        ("구간.mp4", video(2, "영상 제목 (0.00.05~0.01.05)", 0)),
        ("열린 구간.mp4", video(3, "영상 제목 (0.00.05~)", 0)),
        ("못 읽는 구간.mp4", video(4, "영상 제목 (0.99.05~)", 0)),
        ("제목 없음.mp4", mp4(&[(CMT, &video_url(5))], 0)),
        (
            "제목 없음 (0.00.07~0.00.09).mp4",
            mp4(&[(CMT, &video_url(6))], 0),
        ),
        ("소리.M4A", video(7, "영상 제목", 0)),
        (
            "클립.mp4",
            mp4(&[(NAM, "클립 (0.00.01~0.00.02)"), (CMT, clip)], 0),
        ),
        ("방송.mp4", live(0)),
        ("주소 없음.mp4", mp4(&[(NAM, "x")], 0)),
        (
            "다른 사이트.mp4",
            mp4(&[(CMT, "https://example.com/video/1")], 0),
        ),
        ("깨짐.mp4", b"x".to_vec()),
    ];
    for (name, body) in &files {
        put(&at(name), body);
    }
    put(&at("메모.txt"), b"x");
    put(&at("받는 중.mp4.part"), &video(1, "영상 제목", 0));
    let made = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    let future = SystemTime::now() + Duration::from_secs(86_400);
    for (name, t) in [("전체.mp4", made), ("구간.mp4", made), ("방송.mp4", future)] {
        let f = std::fs::File::options().write(true).open(at(name)).unwrap();
        f.set_modified(t).unwrap();
    }
    let changes = Arc::new(AtomicUsize::new(0));
    lab.h.mgr.library().unwrap().set_observer({
        let changes = Arc::clone(&changes);
        Arc::new(move || {
            changes.fetch_add(1, Ordering::SeqCst);
        })
    });
    assert_eq!(lab.scan(&dir), found(9, 0, 2));
    assert_eq!(changes.load(Ordering::SeqCst), 1, "알림은 한 번");

    let records = lab.records();
    let get = |name: &str| {
        let r = records.iter().find(|r| r.output == at(name));
        LibraryRecord::clone(r.unwrap_or_else(|| panic!("{name}")))
    };
    let whole = get("전체.mp4");
    assert_eq!(
        whole,
        LibraryRecord {
            id: whole.id,
            job_id: 0,
            content: ContentRef::Video { video_no: 1 },
            channel_id: None,
            channel_name: "채널".into(),
            title: "영상 제목".into(),
            playback_kind: PlaybackKind::Progressive,
            broadcast_at: Some("2026-01-02".into()),
            published_at: None,
            duration_secs: Some(90.0),
            quality_label: String::new(),
            audio_only: false,
            range: None,
            output: at("전체.mp4"),
            bytes: Some(files[0].1.len() as u64),
            finished_at: 1_700_000_000,
            origin: Origin::Linked,
            live: None,
            replaced: false,
            linked_video: None,
            range_unknown: false,
            earlier: Vec::new(),
        }
    );
    for (name, title, r, unknown) in [
        ("구간.mp4", "영상 제목", range(5, Some(65)), false),
        ("열린 구간.mp4", "영상 제목", range(5, None), false),
        ("못 읽는 구간.mp4", "영상 제목", None, true),
        ("제목 없음.mp4", "제목 없음", None, true),
        (
            "제목 없음 (0.00.07~0.00.09).mp4",
            "제목 없음",
            range(7, Some(9)),
            false,
        ),
    ] {
        let got = get(name);
        assert_eq!((got.title.as_str(), got.range), (title, r), "{name}");
        assert_eq!(got.range_unknown, unknown, "{name}");
        assert_eq!(got.duration_secs, None, "{name}: 전체의 길이가 아니다");
    }
    assert!(get("소리.M4A").audio_only);
    let clip = get("클립.mp4");
    assert_eq!(clip.title, "클립 (0.00.01~0.00.02)", "클립에는 구간이 없다");
    assert_eq!((clip.range, clip.range_unknown), (None, false));
    let broadcast = get("방송.mp4");
    assert_eq!(broadcast.playback_kind, PlaybackKind::Live);
    assert_eq!(broadcast.channel_id.as_deref(), Some(CHANNEL));
    let now = chzzk_shell::jobs::now_secs();
    assert!(broadcast.finished_at <= now, "미래면 지금");

    // 다시 찾아도 늘지 않고, 다시 켜도 그대로다
    assert_eq!(lab.scan(&dir), found(0, 9, 2));
    lab.h.mgr.library().unwrap().flush();
    let again = lab.h.reopen(1);
    assert_eq!(again.library().unwrap().records(), records);
}

/// 만든 때가 같은 두 파일도 기록 둘이다. 이미 있는 자리는 더하지 않는다.
#[tokio::test(start_paused = true)]
async fn scan_keeps_files_of_the_same_second() {
    let lab = Lab::new(LIMITS);
    let made = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    for n in ["a", "b"] {
        let path = lab.dir().join(format!("{n}.mp4"));
        put(&path, &video(1, "제목", 0));
        let f = std::fs::File::options().write(true).open(&path).unwrap();
        f.set_modified(made).unwrap();
    }
    assert_eq!(lab.scan(&lab.dir()), found(2, 0, 0));
    assert_eq!(lab.scan(&lab.dir()), found(0, 2, 0));
}

/// 폴더에서 찾은 기록은 작업 목록과 얽히지 않는다: 잇거나 지워도 다른 완료 작업은 그대로다.
#[tokio::test(start_paused = true)]
async fn linked_records_have_no_job() {
    let lab = Lab::new(LIMITS);
    let job = lab.download(request("a"), &video(1, "제목", 0)).await;
    put(&lab.dir().join("b.mp4"), &video(1, "제목", 0));
    assert_eq!(lab.scan(&lab.dir()), found(1, 0, 0));
    let moved = lab.dir().join("새/b.mp4");
    put(&moved, &video(1, "제목", 0));
    assert_eq!(lab.files.relink(2, &moved).unwrap(), linked(0));
    let out = lab.h.output("a");
    assert_eq!(lab.h.job(job).output, out.to_string_lossy());
}

/// 옮겨서 없는 기록은 새로 더하지 않고 잇는다. 같은 파일이라고 할 수 없으면 새로 더한다.
#[tokio::test(start_paused = true)]
async fn scan_links_missing_records_first() {
    let t = TempDir::new().unwrap();
    let old = |n: &str| t.path().join("옛").join(n);
    let new = |n: &str| t.path().join("새").join(n);
    let cut = |no, name: &str, r, bytes| LibraryRecord {
        range: r,
        ..record(no, old(name), bytes)
    };
    let title = "제목 (0.00.05~0.01.05)";
    let bodies = [
        ("이름.mp4", video(1, "제목", 11)),
        ("크기 새 이름.mp4", video(2, "제목", 22)),
        ("구간 새 이름.mp4", video(3, title, 33)),
        ("다른 화질.mp4", video(4, "제목", 44)),
        ("소리.m4a", video(5, "제목", 55)),
        ("다른 구간.mp4", video(6, title, 66)),
        ("드라이브.mp4", video(7, "제목", 77)),
        ("방송.mp4", live(88)),
        ("있음.mp4", video(9, "제목", 99)),
    ];
    for (name, body) in &bodies {
        put(&new(name), body);
    }
    let len = |i: usize| bodies[i].1.len();
    put(&old("있음.mp4"), &bodies[8].1);
    let ms = Some(TimeRange {
        start_ms: 5_400,
        end_ms: Some(65_900),
    });
    let rows = [
        record(1, old("이름.mp4"), 1),                      // 1 이름이 같다
        record(2, old("크기.mp4"), len(1)),                 // 2 크기가 같다
        cut(3, "구간.mp4", ms, len(2)),                     // 3 밀리초는 이름에 없다
        record(4, old("원래 화질.mp4"), 1),                 // 4 크기도 이름도 다르다
        record(5, old("소리.mp4"), len(4)),                 // 5 영상이다
        cut(6, "다른 구간.mp4", range(6, None), len(5)),    // 6
        record(7, drive('P').join("드라이브.mp4"), len(6)), // 7 드라이브를 뺐다
        recording(old("방송.mp4"), len(7)),                 // 8 방송은 가릴 수 없다
        record(9, old("있음.mp4"), len(8)),                 // 9 옮긴 것이 아니다
    ];
    let n = rows.len();
    let lab = Lab::with(LIMITS, rows);
    assert_eq!(lab.scan(&t.path().join("새")), found(9, 0, 0));
    let records = lab.records();
    let relinked: Vec<u64> = records[..n]
        .iter()
        .filter(|r| r.output.starts_with(t.path().join("새")))
        .map(|r| r.id)
        .collect();
    assert_eq!(relinked, [1, 2, 3]);
    assert_eq!(records.len(), n + 6);
    assert!(records[n..].iter().all(|r| r.origin == Origin::Linked));
    assert_eq!(records[2].range, ms, "기록의 구간은 그대로다");
}

/// 같은 영상의 없는 기록이 여럿이면 가장 잘 맞는 것 하나에만 잇는다.
#[tokio::test(start_paused = true)]
async fn scan_links_each_record_and_file_once() {
    let t = TempDir::new().unwrap();
    let body = video(1, "제목", 0);
    let old = |n: &str| t.path().join("옛").join(n);
    let lab = Lab::with(
        LIMITS,
        [
            record(1, old("b.mp4"), body.len()),
            record(1, old("a.mp4"), body.len()),
        ],
    );
    let new = |n: &str| t.path().join("새").join(n);
    put(&new("a.mp4"), &body);
    assert_eq!(lab.scan(&t.path().join("새")), found(1, 0, 0));
    assert_eq!(lab.records().len(), 2);
    assert_eq!(lab.records()[1].output, new("a.mp4"));
    // 남은 기록에는 다음 파일 하나만 잇고, 그다음 파일은 새로 더한다
    put(&new("x.mp4"), &body);
    put(&new("y.mp4"), &body);
    assert_eq!(lab.scan(&t.path().join("새")), found(2, 1, 0));
    assert_eq!(lab.records().len(), 3);
}

/// 다른 영상이 덮었던 자리에 원래 영상이 돌아와 있으면 그 기록을 되살린다. 덮은 채면 그 영상을 새로 더한다.
#[tokio::test(start_paused = true)]
async fn scan_reads_replaced_paths_again() {
    let t = TempDir::new().unwrap();
    let at = |n: &str| t.path().join(n);
    let replaced = |no, name| LibraryRecord {
        replaced: true,
        ..record(no, at(name), 1)
    };
    let lab = Lab::with(LIMITS, [replaced(1, "a.mp4"), replaced(2, "b.mp4")]);
    put(&at("a.mp4"), &video(1, "제목", 0));
    put(&at("b.mp4"), &video(3, "제목", 0));
    assert_eq!(lab.scan(t.path()), found(2, 0, 0));
    let records = lab.records();
    assert_eq!(records.len(), 3);
    assert_eq!(
        records.iter().map(|r| r.replaced).collect::<Vec<_>>(),
        [false, true, false]
    );
    assert_eq!(lab.scan(t.path()), found(0, 2, 0));
}

/// 지울 것으로 표시한 기록의 파일은 이미 있는 것이고, 되돌리면 그대로 돌아온다. 지운 뒤에는 다시 더해진다.
#[tokio::test(start_paused = true)]
async fn scan_counts_held_records_as_known() {
    let lab = Lab::new(LIMITS);
    put(&lab.dir().join("a.mp4"), &video(1, "제목", 0));
    assert_eq!(lab.scan(&lab.dir()), found(1, 0, 0));
    let library = lab.h.mgr.library().unwrap().clone();
    library.hold(1).unwrap();
    assert!(library.visible().is_empty());
    assert_eq!(lab.scan(&lab.dir()), found(0, 1, 0));
    library.undo(1);
    assert_eq!(library.visible().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn scan_stops_at_its_limits() {
    let lab = Lab::new(Limits {
        scan_files: 3,
        ..LIMITS
    });
    for i in 0..4 {
        put(&lab.dir().join(format!("{i}.mp4")), &video(i, "제목", 0));
    }
    let got = lab.scan(&lab.dir());
    assert_eq!((got.linked, got.truncated), (3, true));

    // 고른 폴더까지 네 층
    let lab = Lab::new(LIMITS);
    let mut dir = lab.dir();
    for depth in 1..=5 {
        put(&dir.join(format!("{depth}.mp4")), &video(depth, "제목", 0));
        dir = dir.join("아래");
    }
    let got = lab.scan(&lab.dir());
    assert_eq!((got.linked, got.truncated), (4, true));
}

/// 아래 폴더 하나를 열 수 없어도 나머지는 찾는다.
#[tokio::test(start_paused = true)]
async fn scan_skips_a_folder_it_cannot_open() {
    let lab = Lab::new(LIMITS);
    let dir = lab.dir();
    put(&dir.join("a.mp4"), &video(1, "제목", 0));
    put(&dir.join("막힘/b.mp4"), &video(2, "제목", 0));
    put(&dir.join("아래/c.mp4"), &video(3, "제목", 0));
    lab.probe.denied.lock().unwrap().insert(dir.join("막힘"));
    assert_eq!(lab.scan(&dir), found(2, 0, 0));
}

/// 숨김 폴더와 링크는 들어가지 않는다. 자기를 가리키는 링크에서도 끝난다.
#[tokio::test(start_paused = true)]
async fn scan_skips_hidden_folders_and_links() {
    let lab = Lab::new(LIMITS);
    let dir = lab.dir();
    put(&dir.join("a.mp4"), &video(1, "제목", 0));
    put(&dir.join(".숨김/b.mp4"), &video(2, "제목", 0));
    let outside = lab.h.dir.path().join("밖");
    put(&outside.join("c.mp4"), &video(3, "제목", 0));
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&dir, dir.join("고리")).unwrap();
        std::os::unix::fs::symlink(&outside, dir.join("밖")).unwrap();
        std::os::unix::fs::symlink(outside.join("c.mp4"), dir.join("c.mp4")).unwrap();
    }
    #[cfg(windows)]
    for (link, target) in [("고리", &dir), ("밖", &outside)] {
        // 정션은 권한 없이 만들 수 있다
        let made = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .args([&dir.join(link), target])
            .output()
            .unwrap();
        assert!(made.status.success());
    }
    assert_eq!(lab.scan(&dir), found(1, 0, 0));
}

/// 느리지만 멈추지 않은 드라이브에서 파일을 읽는 사이 상한이 지났다. 그래도 옮긴 파일은 있던 기록에 잇는다: 기록이 둘이 되지
/// 않는다.
#[tokio::test(start_paused = true)]
async fn scan_links_moved_files_even_when_time_runs_out() {
    let limits = Limits {
        scan: Duration::from_millis(600),
        ..LIMITS
    };
    let gone = |i: u64, body: &[u8]| record(i, drive('P').join(format!("옛/{i}.mp4")), body.len());
    let bodies: Vec<_> = (1..=40).map(|i| video(i, "제목", i as usize)).collect();
    let lab = Lab::with(limits, (1..).zip(&bodies).map(|(i, b)| gone(i, b)));
    let real = lab.plug('P');
    for (i, b) in (1..).zip(&bodies) {
        put(&real.join(format!("새/{i}.mp4")), b);
    }
    *lab.probe.slow_tags.lock().unwrap() = Duration::from_millis(40);
    let got = lab.scan(&drive('P').join("새"));
    assert!(got.truncated && got.linked > 0, "{got:?}");
    assert_eq!(lab.records().len(), bodies.len());
}

/// 찾다가 드라이브가 멈추면 그 드라이브의 기록에 있던 파일인지 알 수 없다. 그런 파일은 더하지 않고 다음 찾기에 맡긴다.
#[tokio::test(start_paused = true)]
async fn an_interrupted_scan_does_not_duplicate_records() {
    let body = video(1, "제목", 0);
    let lab = Lab::with(
        Limits {
            path: SHORT,
            scan: Duration::from_millis(600),
            ..LIMITS
        },
        [record(1, drive('P').join("옛/a.mp4"), body.len())],
    );
    let real = lab.plug('P');
    put(&real.join("a.mp4"), &body);
    put(&real.join("b.mp4"), &video(2, "제목", 0));
    put(&real.join("아래/c.mp4"), &video(3, "제목", 0));
    lab.probe.stick(drive('P').join("아래"));
    let got = lab.scan(&drive('P'));
    assert_eq!((got.linked, got.truncated), (1, true));
    let nos: Vec<_> = lab.records().iter().map(|r| r.content.clone()).collect();
    let no = |video_no| ContentRef::Video { video_no };
    assert_eq!(nos, [no(1), no(2)]);
    lab.probe.release();
    until("드라이브가 돌아옴", || {
        let ticket = lab.files.begin_scan().unwrap();
        lab.files
            .scan(&ticket, &drive('P'))
            .is_ok_and(|r| !r.truncated)
    })
    .await;
    let records = lab.records();
    assert_eq!(records.len(), 3);
    assert_eq!(records[0].output, drive('P').join("a.mp4"));
}

/// 멈춘 파일에서 상한이 지나면 그때까지 찾은 것을 저장하고, 드라이브가 돌아오면 다시 찾을 수 있다.
#[tokio::test(start_paused = true)]
async fn scan_saves_what_it_found_before_the_time_limit() {
    let lab = Lab::new(Limits {
        path: SHORT,
        scan: Duration::from_millis(600),
        ..LIMITS
    });
    let real = lab.plug('P');
    put(&real.join("a.mp4"), &video(1, "제목", 0));
    put(&real.join("아래/b.mp4"), &video(2, "제목", 0));
    lab.probe.stick(drive('P').join("아래"));
    let got = lab.scan(&drive('P'));
    assert_eq!((got.linked, got.truncated), (1, true));
    assert_eq!(lab.records().len(), 1);
    // 아직 멈춰 있으면 읽지 못했다는 오류이고, 차례는 돌려준다
    let ticket = lab.files.begin_scan().unwrap();
    let e = lab.files.scan(&ticket, &drive('P')).unwrap_err();
    assert_eq!(e.code, ErrorCode::Io);
    drop(ticket);
    lab.probe.release();
    until("드라이브가 돌아옴", || {
        let ticket = lab.files.begin_scan().unwrap();
        lab.files
            .scan(&ticket, &drive('P'))
            .is_ok_and(|r| !r.truncated)
    })
    .await;
    assert_eq!(lab.records().len(), 2);
}

#[tokio::test(start_paused = true)]
async fn scan_runs_one_at_a_time_and_reports_a_bad_folder() {
    let lab = Lab::new(LIMITS);
    let ticket = lab.files.begin_scan().unwrap();
    let e = lab.files.begin_scan().unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
    let e = lab.files.scan(&ticket, &lab.dir()).unwrap_err();
    assert_eq!(e.code, ErrorCode::FileMissing);
    drop(ticket);
    std::fs::create_dir_all(lab.dir()).unwrap();
    lab.probe.denied.lock().unwrap().insert(lab.dir());
    let ticket = lab.files.begin_scan().unwrap();
    let e = lab.files.scan(&ticket, &lab.dir()).unwrap_err();
    assert_eq!(e.code, ErrorCode::Io);
}

/// 폴더에서 찾은 파일을 같은 이름으로 다시 받으면 새 기록이 대신한다. 이름에서 읽은 구간은 초까지만 있다.
#[tokio::test(start_paused = true)]
async fn redownload_replaces_a_found_record() {
    let lab = Lab::new(LIMITS);
    std::fs::create_dir_all(lab.h.downloads()).unwrap();
    put(&lab.h.output("a"), &video(1, "제목 (0.00.05~0.01.05)", 0));
    assert_eq!(lab.scan(&lab.h.downloads()), found(1, 0, 0));
    let req = EnqueueRequest {
        range: Some(TimeRangeDto {
            start_ms: 5_400,
            end_ms: Some(65_900),
        }),
        expected_kind: PlaybackKind::Progressive,
        ..request("a")
    };
    lab.download(req, b"x").await;
    let records = lab.records();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].origin, Origin::Downloaded);
}

/// 화면은 녹화한 기록에서 어느 방송인지, 언제 시작했고 왜 끝났는지를 본다.
#[test]
fn recordings_carry_their_broadcast() {
    use chzzk_shell::dto::{LibraryLiveDto, LibraryOriginDto, LibraryRecordDto};
    let live = LiveInfo {
        live_id: Some(7),
        started_at: Some(1_767_322_800),
        end: None,
    };
    let r = LibraryRecord {
        live: Some(live),
        ..recording("a.mp4", 1)
    };
    let dto = LibraryRecordDto::from(&r);
    assert_eq!(dto.origin, LibraryOriginDto::Recorded);
    let want = LibraryLiveDto {
        live_id: Some(7),
        started_at: Some(1_767_322_800),
        end: None,
    };
    assert_eq!(dto.live, Some(want));
}

/// 로그에 찍혀도 무엇을 어디에 받았는지 드러나지 않는다.
#[tokio::test(start_paused = true)]
async fn debug_hides_title_and_path() {
    let lab = Lab::new(LIMITS);
    put(&lab.dir().join("비밀.mp4"), &video(1, "비밀", 0));
    lab.scan(&lab.dir());
    let r = lab.records()[0].clone();
    let dto = chzzk_shell::dto::LibraryRecordDto::from(&*r);
    let tags = Disk.read_tags(&r.output).unwrap();
    let s = format!("{r:?} {dto:?} {:?} {tags:?}", lab.files);
    let path = lab.dir().to_string_lossy().into_owned();
    assert!(!s.contains("비밀") && !s.contains(&path), "{s}");
}
