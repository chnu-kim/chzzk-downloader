//! 받은 기록(`library.json`, channel-library.md §5.1): 작업 목록을 비우거나 오래된 완료가 밀려나도 남는다.

mod common;

use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use chzzk_core::fsutil::atomic_write;
use chzzk_core::{
    ContentRef, DownloadOutcome, Error, LiveEnd, LiveEndReason, LiveProgress, Phase, PlaybackKind,
};
use chzzk_shell::dto::{self, EnqueueRequest, JobStatus, LiveEndDto};
use chzzk_shell::jobs::now_secs;
use chzzk_shell::jobs::{ContentFacts, JobStore};
use chzzk_shell::library::{Health, LIBRARY_VERSION, Library, LibraryRecord, Origin};
use chzzk_shell::manager::{ClientFn, FINISHED_KEEP_SECS, MAX_FINISHED};
use chzzk_shell::{DownloadManager, ErrorCode, ManagerConfig};
use common::fake::{FakeBackend, Script, progress};
use common::harness::{Harness, live_request, manager, request, settle, unsavable, until};

fn records(m: &DownloadManager<FakeBackend>) -> Vec<Arc<LibraryRecord>> {
    m.library().unwrap().records()
}

/// 영상 번호 `no`를 파일 이름 `name`으로 받는 요청.
fn video(no: u64, name: &str) -> EnqueueRequest {
    EnqueueRequest {
        url: format!("https://chzzk.naver.com/video/{no}"),
        content: ContentRef::Video { video_no: no },
        ..request(name)
    }
}

async fn complete(h: &Harness, req: EnqueueRequest) -> chzzk_shell::JobId {
    let id = h.mgr.enqueue(req, &h.defaults()).unwrap().id;
    until("완료", || h.status(id) == JobStatus::Completed).await;
    id
}

fn library_json(h: &Harness) -> serde_json::Value {
    h.mgr.flush();
    serde_json::from_slice(&std::fs::read(h.dir.path().join("data/library.json")).unwrap()).unwrap()
}

/// 완료가 `MAX_FINISHED`를 넘어 목록에서 밀려나고, 목록을 비우고, 앱을 다시 켜도 기록은 모두 남는다.
#[tokio::test(start_paused = true)]
async fn records_outlive_the_job_list() {
    let h = Harness::new(3);
    let n = MAX_FINISHED + 1;
    for i in 0..n {
        h.mgr
            .enqueue(video(i as u64, &format!("v{i}")), &h.defaults())
            .unwrap();
    }
    until("모두 완료", || records(&h.mgr).len() == n).await;
    assert_eq!(
        h.mgr.list().len(),
        MAX_FINISHED,
        "목록에서는 하나가 밀려났다"
    );
    h.mgr.clear_finished();
    assert!(h.mgr.list().is_empty());

    let again = h.reopen(3);
    let mut ids: Vec<u64> = records(&again).iter().map(|r| r.id).collect();
    ids.dedup();
    assert_eq!(ids.len(), n);
}

/// 끝난 지 하루가 지난 완료는 다운로드 목록에서만 빠진다. 파일과 받은 기록은 남고, 끝나지 않은 작업은 그대로다.
#[tokio::test(start_paused = true)]
async fn finished_jobs_leave_the_list_after_a_day() {
    let h = Harness::new(1);
    let done = complete(&h, video(1, "done")).await;
    let failing = h.output("failed");
    h.fake
        .script_for(&failing, Script::new().ends(Err(Error::RefreshExhausted)));
    let failed = h.mgr.enqueue(video(2, "failed"), &h.defaults()).unwrap().id;
    until("실패", || h.status(failed) == JobStatus::Failed).await;
    let at = h.job(done).finished_at.unwrap();

    h.mgr.tick_schedules_at(at + FINISHED_KEEP_SECS - 1);
    assert_eq!(h.mgr.list().len(), 2, "하루가 되기 전에는 남는다");
    h.mgr.tick_schedules_at(at + FINISHED_KEEP_SECS);
    let ids: Vec<_> = h.mgr.list().iter().map(|j| j.id).collect();
    assert_eq!(ids, [failed], "실패한 작업은 남는다");
    assert_eq!(records(&h.mgr).len(), 1, "받은 기록은 남는다");
    // 시계가 뒤로 가도 지우지 않는다
    let kept = complete(&h, video(3, "kept")).await;
    h.mgr
        .tick_schedules_at(now_secs().saturating_sub(FINISHED_KEEP_SECS * 2));
    assert_eq!(h.status(kept), JobStatus::Completed);
}

/// 구간으로 받은 일반 영상은 구간과 함께 적힌다. 같은 영상의 전체와 다른 기록이다.
#[tokio::test(start_paused = true)]
async fn uploaded_video_range_is_recorded() {
    let h = Harness::new(1);
    let pd = |name: &str| EnqueueRequest {
        expected_kind: PlaybackKind::Progressive,
        ..video(1, name)
    };
    complete(&h, pd("whole")).await;
    let mut req = pd("cut");
    req.range = Some(dto::TimeRangeDto {
        start_ms: 5_000,
        end_ms: Some(9_000),
    });
    complete(&h, req).await;
    let mut ranges: Vec<_> = records(&h.mgr).iter().map(|r| r.range).collect();
    ranges.sort_by_key(|r| r.is_some());
    assert_eq!(
        ranges,
        [
            None,
            Some(chzzk_core::TimeRange {
                start_ms: 5_000,
                end_ms: Some(9_000)
            })
        ]
    );
}

/// 화면이 구독하지 않아도(새로 고침 사이) 적는다.
#[tokio::test(start_paused = true)]
async fn records_do_not_depend_on_the_subscriber() {
    let h = Harness::new(1);
    *h.rec.alive.lock().unwrap() = false;
    complete(&h, video(1, "a")).await;
    assert_eq!(records(&h.mgr).len(), 1);
}

/// 받지 못한 것은 적지 않는다: 실패, 이미 파일이 있어 건너뜀.
#[tokio::test(start_paused = true)]
async fn only_completed_jobs_are_recorded() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("f"), Script::new().fails(Error::NoQualities));
    h.fake.script_for(
        h.output("s"),
        Script::new().ends(Ok(DownloadOutcome::Skipped {
            path: h.output("s"),
        })),
    );
    let f = h.enqueue("f").id;
    let s = h.enqueue("s").id;
    until("끝", || {
        h.status(f) == JobStatus::Failed && h.status(s) == JobStatus::Skipped
    })
    .await;
    assert!(records(&h.mgr).is_empty());
}

/// 이 기능이 없던 버전의 완료 기록을 첫 실행이 옮긴다. 여러 번 켜도 늘지 않는다.
#[tokio::test(start_paused = true)]
async fn missing_records_are_filled_from_jobs_once() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    complete(&h, video(2, "b")).await;
    h.mgr.flush();
    std::fs::remove_file(h.dir.path().join("data/library.json")).unwrap();

    let first = h.reopen(1);
    let filled = records(&first);
    assert_eq!(filled.len(), 2);
    assert_eq!(filled[0].title, "제목 a");
    first.flush();
    drop(first);
    assert_eq!(records(&h.reopen(1)), filled);
}

/// 쓰기를 막아 두는 문(열렸는가, 알림).
type Gate = Arc<(Mutex<bool>, Condvar)>;

/// 떨어지면 문을 연다. 시험이 도중에 실패해도 쓰기 스레드를 기다리는 매니저의 drop이 멈추지 않는다.
/// 매니저보다 나중에 선언해 먼저 떨어지게 한다.
struct OpenOnDrop(Gate);

impl Drop for OpenOnDrop {
    fn drop(&mut self) {
        *self.0.0.lock().unwrap() = true;
        self.0.1.notify_all();
    }
}

/// 완료를 목록에서 뺀 `jobs.json`은 받은 기록이 디스크에 닿은 뒤에만 쓴다: 그 사이 꺼져도 한쪽에는 남는다.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn job_list_waits_for_the_library_write() {
    let dir = tempfile::tempdir().unwrap();
    let data = dir.path().join("data");
    let gate = Gate::default();
    let reached = Arc::new(AtomicBool::new(false));
    let library = {
        let (gate, reached) = (Arc::clone(&gate), Arc::clone(&reached));
        Library::open_with_write(
            &data,
            Arc::new(move |p, b| {
                reached.store(true, Ordering::SeqCst);
                let (open, cv) = &*gate;
                drop(cv.wait_while(open.lock().unwrap(), |o| !*o).unwrap());
                atomic_write(p, b)
            }),
        )
    };
    let fake = FakeBackend::new();
    let client: ClientFn<FakeBackend> = Arc::new(move || Arc::clone(&fake));
    let mgr = DownloadManager::open(ManagerConfig {
        client,
        store: JobStore::new(&data),
        library: Some(library),
        runtime: tokio::runtime::Handle::current(),
        max_parallel: 1,
        auto_resume: false,
        total_rate_limit: None,
        job_rate_limit: None,
    })
    .unwrap();
    let release = OpenOnDrop(Arc::clone(&gate));
    let defaults = chzzk_shell::JobDefaults {
        download_folder: dir.path().join("downloads"),
        segment_concurrency: 4,
        chat_subtitle: chzzk_core::chat::SubtitleFormat::Ass,
        embed_metadata: true,
    };
    let id = mgr.enqueue(video(1, "a"), &defaults).unwrap().id;
    until("완료", || {
        mgr.list()
            .iter()
            .any(|j| j.id == id && j.status == JobStatus::Completed)
    })
    .await;
    mgr.clear_finished();
    until("받은 기록을 쓰는 중", || {
        reached.load(Ordering::SeqCst)
    })
    .await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    let jobs = || std::fs::read_to_string(data.join("jobs.json")).unwrap_or_default();
    let before = jobs();
    // 아직 쓰지 못한 기록이 있는 동안 완료한 작업이 빠진 목록이 나가면 안 된다. 첫 목록(작업 추가 전)은 다음 번호가 1이다
    let v: serde_json::Value = serde_json::from_str(&before).unwrap_or_default();
    assert!(
        v["nextId"].as_u64().unwrap_or(1) == 1 || !v["jobs"].as_array().unwrap().is_empty(),
        "{before}"
    );

    drop(release);
    let m = mgr.clone();
    tokio::task::spawn_blocking(move || m.flush())
        .await
        .unwrap();
    let v: serde_json::Value = serde_json::from_str(&jobs()).unwrap();
    assert_eq!(v["jobs"].as_array().unwrap().len(), 0);
    assert_eq!(Library::open(&data).records().len(), 1);
}

/// 파일 하나에 기록 하나: 같은 영상을 같은 이름으로 다시 받으면 새 기록이 대신하고, 다른 이름이면 둘 다 남는다.
#[tokio::test(start_paused = true)]
async fn redownload_replaces_the_record_of_that_file() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    let second = complete(&h, video(1, "a")).await;
    let r = records(&h.mgr);
    assert_eq!(r.len(), 1);
    assert_eq!(r[0].job_id, second.0);
    complete(&h, video(1, "a (2)")).await;
    assert_eq!(records(&h.mgr).len(), 2);
    // 목록에 남은 첫 완료가 다음 시작에 되살아나지 않는다
    assert_eq!(records(&h.reopen(1)).len(), 2);
}

/// 다른 영상이 덮어쓴 파일의 옛 기록은 남되, 파일이 바뀐 것을 안다.
#[tokio::test(start_paused = true)]
async fn overwritten_file_keeps_the_old_record_as_replaced() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    complete(&h, video(2, "a")).await;
    let flags = |m: &DownloadManager<FakeBackend>| -> Vec<bool> {
        records(m).iter().map(|r| r.replaced).collect()
    };
    assert_eq!(flags(&h.mgr), [true, false]);
    h.mgr.flush();
    std::fs::remove_file(h.dir.path().join("data/library.json")).unwrap();
    assert_eq!(flags(&h.reopen(1)), [true, false], "목록에서 옮겨도 같다");
}

fn live_progress(bytes: u64) -> chzzk_core::Progress {
    let mut p = progress(Phase::Downloading, bytes, None);
    p.live = Some(LiveProgress {
        recorded_secs: 2.0,
        gaps: 0,
    });
    p
}

/// 녹화 기록에는 어느 방송인지, 언제부터 녹화했는지, 왜 끝났는지가 함께 남는다.
#[tokio::test(start_paused = true)]
async fn recording_keeps_broadcast_start_and_end() {
    let h = Harness::new(1);
    let out = h.output("l");
    h.fake.script_for(
        &out,
        Script::new()
            .progress(live_progress(10))
            .progress(live_progress(20))
            .ends(Ok(DownloadOutcome::Completed {
                path: out.clone(),
                bytes: 20,
                resumed_from: 0,
                live: Some(LiveEnd {
                    reason: LiveEndReason::Ended,
                    gaps: Some(3),
                }),
            })),
    );
    let facts = ContentFacts {
        live_id: Some(7),
        live_open_date: Some("2026-01-02 12:00:00".into()),
        ..ContentFacts::default()
    };
    let id = h
        .mgr
        .enqueue_with(live_request("l"), &h.defaults(), facts)
        .unwrap()
        .id;
    until("완료", || h.status(id) == JobStatus::Completed).await;
    let r = &records(&h.mgr)[0];
    assert_eq!(r.origin, Origin::Recorded);
    assert_eq!(r.playback_kind, PlaybackKind::Live);
    assert_eq!(r.broadcast_at.as_deref(), Some("2026-01-02 12:00:00"));
    assert_eq!(r.bytes, Some(20));
    let live = r.live.unwrap();
    assert_eq!(live.live_id, Some(7));
    assert!(live.started_at.is_some_and(|t| t > 0 && t <= r.finished_at));
    assert_eq!(
        live.end,
        Some(LiveEndDto {
            reason: dto::LiveEndReason::Ended,
            gaps: Some(3)
        })
    );
}

/// 끊긴 녹화를 다음 실행이 받은 만큼 마무리해도(조각을 새로 받지 않는다) 처음 녹화를 시작한 시각이 남는다.
#[tokio::test(start_paused = true)]
async fn finalized_recording_keeps_its_first_start() {
    let h = Harness::new(1);
    let out = h.output("l");
    h.fake.script_for(
        &out,
        Script::new()
            .live_part(16, 64)
            .progress(live_progress(80))
            .fails(Error::NoQualities),
    );
    let id = h.enqueue_live("l").id;
    until("실패", || h.status(id) == JobStatus::Failed).await;
    let started = h.jobs_json()["jobs"][0]["recordingStartedAt"].clone();
    assert!(started.is_u64(), "{started}");
    h.mgr.resume(id, false).unwrap();
    until("마무리", || h.status(id) == JobStatus::Completed).await;
    let live = records(&h.mgr)[0].live.unwrap();
    assert_eq!(live.started_at, started.as_u64());
}

fn write(dir: &Path, body: &str) {
    std::fs::write(dir.join("library.json"), body).unwrap();
}

fn backups(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap())
        .filter(|e| {
            e.file_name()
                .to_string_lossy()
                .starts_with("library.json.bad-")
        })
        .map(|e| std::fs::read_to_string(e.path()).unwrap())
        .collect()
}

/// 깨진 파일은 옆으로 옮기고 목록에서 다시 채운다. 받기는 막히지 않는다.
#[tokio::test(start_paused = true)]
async fn broken_file_is_kept_aside_and_refilled() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    h.mgr.flush();
    let data = h.dir.path().join("data");
    for body in ["{\"v\":1,\"rec", "[]", ""] {
        write(&data, body);
        assert_eq!(records(&h.reopen(1)).len(), 1, "{body:?}");
        assert!(backups(&data).contains(&body.to_string()), "{body:?}");
    }
}

/// 기록 하나를 읽지 못하면 그것만 빼고 원본을 남긴다. 모르는 필드는 무시한다.
#[tokio::test(start_paused = true)]
async fn one_unreadable_record_does_not_lose_the_others() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    complete(&h, video(2, "b")).await;
    let mut v = library_json(&h);
    v["records"][0]["뒤에 생긴 값"] = 1.into();
    v["records"][1]["origin"] = "모르는 종류".into();
    let body = v.to_string();
    let other = tempfile::tempdir().unwrap();
    write(other.path(), &body);
    let l = Library::open(other.path());
    let titles: Vec<_> = l.records().iter().map(|r| r.title.clone()).collect();
    assert_eq!(titles, ["제목 a"]);
    assert_eq!(backups(other.path()), [body]);
}

/// 뒤 버전이 만든 파일은 읽기만 한다(옛 앱으로 되돌렸을 때 새 값을 지우지 않는다).
#[tokio::test(start_paused = true)]
async fn newer_file_is_never_rewritten() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    let mut v = library_json(&h);
    v["v"] = 3.into();
    let body = v.to_string();
    let data = h.dir.path().join("data");
    write(&data, &body);
    let m = h.reopen(1);
    assert_eq!(records(&m).len(), 1);
    let id = m.enqueue(video(2, "b"), &h.defaults()).unwrap().id;
    until("완료", || {
        m.list()
            .iter()
            .any(|j| j.id == id && j.status == JobStatus::Completed)
    })
    .await;
    settle().await;
    m.flush();
    assert_eq!(records(&m).len(), 2, "이번 실행에서는 보인다");
    assert_eq!(
        std::fs::read_to_string(data.join("library.json")).unwrap(),
        body
    );
    assert!(backups(&data).is_empty());
}

/// 앞 형식(1)은 그대로 읽어 이어 쓰고, 다음에 저장할 때 지금 형식이 된다.
#[tokio::test(start_paused = true)]
async fn v1_opens_and_is_rewritten_as_v2() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    let before = records(&h.mgr);
    let mut v = library_json(&h);
    assert_eq!(v["v"], 2);
    v["v"] = 1.into();
    let r = v["records"][0].as_object_mut().unwrap();
    assert!(r.remove("linkedVideo").is_some() && r.remove("rangeUnknown").is_some());
    let data = h.dir.path().join("data");
    write(&data, &v.to_string());

    let l = Library::open(&data);
    assert_eq!(l.health(), Health::Ok);
    assert_eq!(l.records(), before);
    l.hold(before[0].id).unwrap();
    drop(l);

    let m = h.reopen(1);
    let id = m.enqueue(video(2, "b"), &h.defaults()).unwrap().id;
    until("완료", || {
        m.list()
            .iter()
            .any(|j| j.id == id && j.status == JobStatus::Completed)
    })
    .await;
    m.flush();
    let v: serde_json::Value =
        serde_json::from_slice(&std::fs::read(data.join("library.json")).unwrap()).unwrap();
    assert_eq!(v["v"], LIBRARY_VERSION);
    assert_eq!(v["records"].as_array().unwrap().len(), 2);
    assert!(backups(&data).is_empty());
}

/// 파일이 있는데 읽지 못했으면 빈 목록이라고 하지 않는다. 다시 부르면 다시 열고, 그 사이 완료한 것도 합친다.
#[tokio::test(start_paused = true)]
async fn unreadable_file_is_opened_again() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    complete(&h, video(2, "b")).await;
    let first = library_json(&h);
    let data = h.dir.path().join("data");
    let blocked = Arc::new(AtomicBool::new(true));
    let library = {
        let blocked = Arc::clone(&blocked);
        Library::open_with_io(
            &data,
            Arc::new(move |p| match blocked.load(Ordering::SeqCst) {
                true => Err(std::io::ErrorKind::PermissionDenied.into()),
                false => std::fs::read(p),
            }),
            Arc::new(atomic_write),
        )
    };
    let settings = |e: chzzk_shell::AppError| assert_eq!(e.code, ErrorCode::Settings);
    settings(library.list().unwrap_err());
    settings(library.hold(1).unwrap_err());
    settings(library.require_writable().unwrap_err());

    let fake = FakeBackend::new();
    let mgr = DownloadManager::open(ManagerConfig {
        client: Arc::new(move || Arc::clone(&fake)),
        store: JobStore::new(&data),
        library: Some(library.clone()),
        runtime: tokio::runtime::Handle::current(),
        max_parallel: 1,
        auto_resume: false,
        total_rate_limit: None,
        job_rate_limit: None,
    })
    .unwrap();
    let id = mgr.enqueue(video(3, "c"), &h.defaults()).unwrap().id;
    until("완료", || {
        mgr.list()
            .iter()
            .any(|j| j.id == id && j.status == JobStatus::Completed)
    })
    .await;
    mgr.flush();
    settings(library.list().unwrap_err());
    let on_disk = std::fs::read(data.join("library.json")).unwrap();
    let on_disk: serde_json::Value = serde_json::from_slice(&on_disk).unwrap();
    assert_eq!(on_disk, first, "읽지 못한 파일은 고치지 않는다");

    let told = Arc::new(AtomicUsize::new(0));
    library.set_observer({
        let told = Arc::clone(&told);
        Arc::new(move || {
            told.fetch_add(1, Ordering::SeqCst);
        })
    });
    blocked.store(false, Ordering::SeqCst);
    let titles: Vec<_> = library
        .list()
        .unwrap()
        .iter()
        .map(|r| (r.id, r.title.clone()))
        .collect();
    let want = [(1, "제목 a"), (2, "제목 b"), (3, "제목 c")];
    assert_eq!(titles, want.map(|(id, t)| (id, t.to_string())));
    assert_eq!(told.load(Ordering::SeqCst), 1);
    library.flush();
    assert_eq!(Library::open(&data).records().len(), 3);
}

/// 완료가 목록에서 빠지기 전에 읽지 못했던 기록 파일을 다시 연다: 어디에도 없는 완료가 생기지 않는다.
#[tokio::test(start_paused = true)]
async fn waiting_for_writes_opens_an_unreadable_file_again() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    h.mgr.flush();
    let data = h.dir.path().join("data");
    let blocked = Arc::new(AtomicBool::new(true));
    let library = {
        let blocked = Arc::clone(&blocked);
        Library::open_with_io(
            &data,
            Arc::new(move |p| match blocked.load(Ordering::SeqCst) {
                true => Err(std::io::ErrorKind::PermissionDenied.into()),
                false => std::fs::read(p),
            }),
            Arc::new(atomic_write),
        )
    };
    assert_eq!(library.health(), Health::Unreadable);
    library.flush();
    assert_eq!(library.health(), Health::Unreadable);
    blocked.store(false, Ordering::SeqCst);
    library.flush();
    assert_eq!(library.health(), Health::Ok);
    assert_eq!(library.records().len(), 1);
}

/// 지울 것으로 표시하면 목록에서만 빠진다. 디스크는 그대로이고, 바뀐 때만 알린다.
#[tokio::test(start_paused = true)]
async fn hold_and_undo_change_only_the_list() {
    let h = Harness::new(1);
    let library = h.mgr.library().unwrap().clone();
    let told = Arc::new(AtomicUsize::new(0));
    library.set_observer({
        let (told, library) = (Arc::clone(&told), library.clone());
        Arc::new(move || {
            // 잠금 밖에서 부르므로 다시 불러도 된다
            let _ = library.visible();
            told.fetch_add(1, Ordering::SeqCst);
        })
    });
    let told = || told.load(Ordering::SeqCst);
    complete(&h, video(1, "a")).await;
    until("완료를 알림", || told() == 1).await;
    let before = library_json(&h);
    let id = library.visible()[0].id;
    library.hold(id).unwrap();
    library.hold(id).unwrap();
    library.hold(id + 1).unwrap();
    assert_eq!(told(), 2);
    assert!(library.visible().is_empty() && library.list().unwrap().is_empty());
    assert_eq!(library.get(id), None);
    assert_eq!(library.records().len(), 1);
    assert_eq!(library_json(&h), before);
    library.undo(id);
    library.undo(id);
    assert_eq!(told(), 3);
    assert_eq!(library.visible().len(), 1);
}

/// 로그에 찍혀도 무엇을 받았는지 드러나지 않는다.
#[tokio::test(start_paused = true)]
async fn debug_hides_title_and_path() {
    let h = Harness::new(1);
    complete(&h, video(1, "비밀")).await;
    let s = format!("{:?} {:?}", records(&h.mgr), h.mgr.library());
    assert!(
        !s.contains("비밀") && !s.contains("채널") && !s.contains("downloads"),
        "{s}"
    );
}

// ----- 저장하지 못한 기록 -----

/// 받은 기록을 저장하지 못하는 동안 완료한 작업이 목록에서 빠져도(지우기·비우기·밀려남·처음부터 다시 받기) 다음
/// 실행이 그 기록을 되살린다. 목록에는 돌아오지 않고, 저장한 뒤에는 작업 파일에 남지 않는다.
#[tokio::test(start_paused = true)]
async fn a_completion_leaves_the_job_file_only_after_its_record_is_saved() {
    for way in ["remove", "clear", "prune", "restart", "unreadable"] {
        let h = Harness::new(3);
        let data = h.dir.path().join("data");
        let broken = Arc::new(AtomicBool::new(true));
        let library = if way == "unreadable" {
            write(&data, "{\"v\":2,\"records\":[]}");
            let broken = Arc::clone(&broken);
            Library::open_with_io(
                &data,
                Arc::new(move |p| match broken.load(Ordering::SeqCst) {
                    true => Err(std::io::ErrorKind::PermissionDenied.into()),
                    false => std::fs::read(p),
                }),
                Arc::new(atomic_write),
            )
        } else {
            unsavable(&data, &broken)
        };
        let mgr = manager(&data, &h.fake, library);
        let n = if way == "prune" { MAX_FINISHED + 1 } else { 1 };
        for i in 0..n {
            mgr.enqueue(video(i as u64, &format!("v{i}")), &h.defaults())
                .unwrap();
        }
        until("모두 완료", || records(&mgr).len() == n).await;
        let first = mgr.list()[0].id;
        match way {
            "remove" => mgr.remove(first).await.unwrap(),
            "restart" => {
                h.fake
                    .script_for(h.output("v0"), Script::new().wait_cancel());
                mgr.resume(first, true).unwrap();
            }
            "prune" => {}
            _ => mgr.clear_finished(),
        }
        mgr.flush();
        let listed = mgr.list().len();
        // 꺼지기 직전의 디스크로 다시 연다
        let after = tempfile::tempdir().unwrap();
        for f in ["jobs.json", "library.json"] {
            if data.join(f).exists() {
                std::fs::copy(data.join(f), after.path().join(f)).unwrap();
            }
        }
        // 여전히 저장하지 못해도 잃지 않는다
        let still = Arc::new(AtomicBool::new(true));
        let again = manager(after.path(), &h.fake, unsavable(after.path(), &still));
        again.clear_finished();
        again.flush();
        drop(again);
        let again = manager(after.path(), &h.fake, Library::open(after.path()));
        assert_eq!(records(&again).len(), n, "{way}");
        assert!(again.list().len() <= listed, "{way}: 뺀 작업이 돌아왔다");
        again.flush();
        drop(again);
        assert_eq!(Library::open(after.path()).records().len(), n, "{way}");
        let jobs = std::fs::read_to_string(after.path().join("jobs.json")).unwrap();
        let jobs: serde_json::Value = serde_json::from_str(&jobs).unwrap();
        assert_eq!(jobs.get("unrecorded"), None, "{way}");
    }
}

/// 받은 기록을 한 번 저장하지 못했으면 다음에 작업 목록을 저장할 때 다시 쓴다. 새 완료를 기다리지 않는다.
#[tokio::test(start_paused = true)]
async fn a_failed_record_save_is_tried_again() {
    let h = Harness::new(1);
    let data = h.dir.path().join("data");
    let broken = Arc::new(AtomicBool::new(true));
    let mgr = manager(&data, &h.fake, unsavable(&data, &broken));
    mgr.enqueue(video(1, "a"), &h.defaults()).unwrap();
    until("완료", || records(&mgr).len() == 1).await;
    mgr.flush();
    assert!(Library::open(&data).records().is_empty());
    broken.store(false, Ordering::SeqCst);
    mgr.clear_finished();
    mgr.flush();
    assert_eq!(Library::open(&data).records().len(), 1);
}

/// 읽지 못하던 깨진 파일을 두 곳에서 함께 다시 연다. 먼저 연 쪽이 저장한 새 파일을 나중 쪽이 깨진 파일로 알고 치우지 않는다.
#[test]
fn a_broken_file_is_moved_aside_once() {
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), "{\"v\":2,\"rec");
    let reads = Arc::new(AtomicUsize::new(0));
    let library = {
        let reads = Arc::clone(&reads);
        Library::open_with_io(
            dir.path(),
            Arc::new(move |p| {
                let n = reads.fetch_add(1, Ordering::SeqCst);
                if n == 0 {
                    return Err(std::io::ErrorKind::PermissionDenied.into());
                }
                let body = std::fs::read(p);
                // 첫 다시 열기는 다른 쪽도 읽을 때까지, 둘째는 첫째가 새 파일을 저장할 때까지 기다려 준다
                for _ in 0..200 {
                    let on_disk = std::fs::read_to_string(p).unwrap_or_default();
                    let go = match n {
                        1 => reads.load(Ordering::SeqCst) > 2,
                        _ => on_disk.contains("제목"),
                    };
                    if go {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(2));
                }
                body
            }),
            Arc::new(atomic_write),
        )
    };
    let job: chzzk_shell::jobs::JobsFile = serde_json::from_str(JOBS_0_24_0).unwrap();
    library.fill(&job.jobs);
    assert_eq!(library.health(), Health::Unreadable);
    std::thread::scope(|s| {
        for _ in 0..2 {
            s.spawn(|| {
                library.flush();
                library.list().unwrap()
            });
        }
    });
    library.flush();
    assert_eq!(backups(dir.path()).len(), 1);
    drop(library);
    assert_eq!(Library::open(dir.path()).records().len(), 2);
}

/// 0.24.0이 저장하는 모양의 작업 목록: 덮어쓰인 완료, 완료, 채팅까지 받은 완료, 멈춘 작업. 그 버전에는 받은 기록이 없었다.
const JOBS_0_24_0: &str = r#"{
  "v": 1,
  "nextId": 9,
  "jobs": [
    {"id": 2, "url": "https://chzzk.naver.com/video/11", "content": {"kind": "video", "videoNo": 11},
     "title": "제목 하나", "channelName": "채널", "channelId": null, "kind": "video", "qualityId": "720p",
     "qualityLabel": "720p", "expectedKind": "progressive", "output": "one.mp4", "onExisting": "skip",
     "concurrency": 4, "embedMetadata": true, "status": "completed", "createdAt": 10, "finishedAt": 20,
     "stoppedAt": null, "finalBytes": 5, "lastError": null, "discardOnStart": false, "outputReplaced": true},
    {"id": 3, "url": "https://chzzk.naver.com/video/12", "content": {"kind": "video", "videoNo": 12},
     "title": "제목 둘", "channelName": "채널", "channelId": "ch", "kind": "video", "qualityId": "1080p",
     "qualityLabel": "1080p60", "expectedKind": "liveRewindHls", "range": {"startMs": 1000, "endMs": 9000},
     "output": "one.mp4", "onExisting": "overwrite", "concurrency": 4, "embedMetadata": false,
     "status": "completed", "createdAt": 21, "finishedAt": 30, "stoppedAt": null, "finalBytes": 7,
     "lastError": null, "discardOnStart": false},
    {"id": 7, "url": "https://chzzk.naver.com/video/13", "content": {"kind": "video", "videoNo": 13},
     "title": "제목 셋", "channelName": "채널", "channelId": "ch", "kind": "video", "qualityId": "720p",
     "qualityLabel": "720p", "expectedKind": "progressive", "output": "three.mp4", "onExisting": "skip",
     "concurrency": 2, "embedMetadata": true, "status": "paused", "createdAt": 40, "finishedAt": null,
     "stoppedAt": 41, "finalBytes": null, "lastError": null, "discardOnStart": false}
  ]
}"#;

/// 0.24.0의 작업 목록을 그대로 읽는다: 작업은 그대로이고 완료한 것은 받은 기록이 된다. 첫 실행에 받은 기록을 저장하지
/// 못하고 목록을 비워도 다음 실행에 남는다.
#[tokio::test(start_paused = true)]
async fn the_job_list_of_0_24_0_opens_as_it_is() {
    let dir = tempfile::tempdir().unwrap();
    let jobs = dir.path().join("jobs.json");
    std::fs::write(&jobs, JOBS_0_24_0).unwrap();
    let fake = FakeBackend::new();
    let mgr = manager(dir.path(), &fake, Library::open(dir.path()));
    let ids: Vec<_> = mgr.list().iter().map(|j| (j.id.0, j.status)).collect();
    use JobStatus::{Completed, Paused};
    assert_eq!(ids, [(2, Completed), (3, Completed), (7, Paused)]);
    let r = records(&mgr);
    let kept: Vec<_> = r.iter().map(|r| (r.title.as_str(), r.replaced)).collect();
    assert_eq!(kept, [("제목 하나", true), ("제목 둘", false)]);
    assert_eq!(
        (r[1].job_id, r[1].finished_at, r[1].bytes),
        (3, 30, Some(7))
    );
    mgr.flush();
    let mut saved: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&jobs).unwrap()).unwrap();
    let before: serde_json::Value = serde_json::from_str(JOBS_0_24_0).unwrap();
    assert_eq!(saved, before, "다시 저장해도 같은 값이다");
    assert_eq!(saved["jobs"].as_array_mut().unwrap().len(), 3);
    drop(mgr);

    std::fs::remove_file(dir.path().join("library.json")).unwrap();
    let broken = Arc::new(AtomicBool::new(true));
    let mgr = manager(dir.path(), &fake, unsavable(dir.path(), &broken));
    mgr.clear_finished();
    mgr.flush();
    drop(mgr);
    let mgr = manager(dir.path(), &fake, Library::open(dir.path()));
    assert_eq!(records(&mgr).len(), 2);
    assert_eq!(mgr.list().len(), 1);
}

/// 0.24.0은 붙여 넣은 주소를 그대로 저장했다. 읽을 때 공개 페이지 주소로 바꿔 화면에도 다시 저장한 파일에도 남기지 않는다.
#[tokio::test(start_paused = true)]
async fn addresses_saved_by_0_24_0_lose_their_query() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("jobs.json");
    let mut jobs: serde_json::Value = serde_json::from_str(JOBS_0_24_0).unwrap();
    for j in jobs["jobs"].as_array_mut().unwrap() {
        let url = j["url"].as_str().unwrap();
        j["url"] = format!("{url}?hdnts=SYNTHETIC-SECRET").into();
    }
    jobs["unrecorded"] = vec![jobs["jobs"][1].clone()].into();
    std::fs::write(&path, jobs.to_string()).unwrap();
    // 받은 기록을 저장하지 못해 unrecorded도 다시 적는 경우다
    let broken = Arc::new(AtomicBool::new(true));
    let mgr = manager(
        dir.path(),
        &FakeBackend::new(),
        unsavable(dir.path(), &broken),
    );
    let urls: Vec<_> = mgr.list().into_iter().map(|j| j.url).collect();
    let page = |no| format!("https://chzzk.naver.com/video/{no}");
    assert_eq!(urls, [11, 12, 13].map(page));
    mgr.flush();
    let saved = std::fs::read_to_string(&path).unwrap();
    assert!(saved.contains("unrecorded") && !saved.contains("SYNTHETIC"));
}

/// 지우라는 신호보다 먼저 다 받았으면 파일이 남으므로 받은 기록에도 남는다.
#[tokio::test(start_paused = true)]
async fn removal_that_loses_to_completion_is_recorded() {
    let h = Harness::new(1);
    std::fs::create_dir_all(h.downloads()).unwrap();
    let out = h.output("a");
    h.fake.script_for(
        &out,
        Script::new()
            .until_cancelled()
            .write(&out, b"done".to_vec()),
    );
    let id = h.mgr.enqueue(video(1, "a"), &h.defaults()).unwrap().id;
    settle().await;
    h.mgr.remove(id).await.unwrap();
    assert!(h.mgr.list().is_empty());
    assert!(out.is_file());
    let kept = records(&h.mgr);
    assert_eq!(kept.len(), 1);
    assert_eq!(kept[0].output, out);
}

/// 지운 기록의 번호는 앱을 다시 켜도 다시 쓰지 않는다: 번호로 남긴 그림이 다른 영상에 붙는다.
#[tokio::test(start_paused = true)]
async fn record_numbers_are_not_reused_after_restart() {
    let h = Harness::new(1);
    complete(&h, video(1, "a")).await;
    let id = records(&h.mgr)[0].id;
    h.mgr.clear_finished();
    let mut file = library_json(&h);
    file["records"] = serde_json::json!([]);
    std::fs::write(h.dir.path().join("data/library.json"), file.to_string()).unwrap();
    let again = h.reopen(1);
    again.enqueue(video(2, "b"), &h.defaults()).unwrap();
    until("기록", || !records(&again).is_empty()).await;
    assert!(records(&again)[0].id > id);
}
