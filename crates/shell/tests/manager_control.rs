//! 매니저 제어(app.md §6.1·§6.3, §15-8): pause/resume/remove/quit/restart, `partial_bytes`, 자동 이어받기.

mod common;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use chzzk_core::download::part::{Sidecar, part_path, sidecar_path};
use chzzk_core::fsutil::atomic_write;
use chzzk_core::{ContentRef, DownloadOutcome, DuplicatePolicy, Error, PlaybackKind};
use chzzk_shell::dto::JobStatus;
use chzzk_shell::manager::QUIT_TIMEOUT;
use chzzk_shell::{ErrorCode, ErrorPayload, JobId};
use common::fake::Script;
use common::harness::{Harness, open_with, request, settle, until};
use tokio::sync::Notify;

/// 코어가 체크포인트에 쓰는 것처럼 `.part`(길이 `len`)와 같은 작업의 sidecar(`committed`)를 만든다.
fn checkpoint(output: &Path, len: usize, committed: u64) {
    std::fs::create_dir_all(output.parent().unwrap()).unwrap();
    std::fs::write(part_path(output), vec![1u8; len]).unwrap();
    let mut sc = Sidecar::new(
        ContentRef::Video { video_no: 1 },
        "720p",
        PlaybackKind::LiveRewindHls,
    );
    sc.committed_len = committed;
    atomic_write(&sidecar_path(output), &serde_json::to_vec(&sc).unwrap()).unwrap();
}

fn has_partial(output: &Path) -> bool {
    part_path(output).exists() || sidecar_path(output).exists()
}

#[tokio::test(start_paused = true)]
async fn pause_running_then_resume() {
    let h = Harness::new(2);
    let out = h.output("a");
    // 취소되면 체크포인트를 쓰고 Cancelled로 끝난다(코어 모양)
    h.fake.script_for(
        &out,
        Script::new()
            .bytes(100, Some(1000))
            .until_cancelled()
            .linger(Duration::from_millis(20))
            .fails(Error::Cancelled),
    );
    let id = h.enqueue("a").id;
    until("진행", || h.job(id).progress.is_some()).await;
    checkpoint(&out, 150, 128);

    h.mgr.pause(id).unwrap();
    assert_eq!(h.status(id), JobStatus::Pausing);
    assert_eq!(h.mgr.running_count(), 1, "멈추는 중도 슬롯을 차지한다");
    until("paused", || h.status(id) == JobStatus::Paused).await;
    let j = h.job(id);
    assert_eq!(j.partial_bytes, Some(128), "sidecar committed_len");
    assert_eq!(j.progress.unwrap().bytes, 100, "마지막 진행률을 남긴다");
    assert_eq!(j.error, None);
    assert_eq!(h.jobs_json()["jobs"][0]["status"], "paused");
    // 두 번 눌러도 그대로
    h.mgr.pause(id).unwrap();

    // 이어받기: 같은 요청으로 다시 download
    h.fake
        .script_for(&out, Script::new().bytes(1000, Some(1000)));
    h.mgr.resume(id, false).unwrap();
    until("완료", || h.status(id) == JobStatus::Completed).await;
    assert_eq!(
        h.rec.trace(id),
        [
            "added:queued",
            "status:running",
            "progress",
            "status:pausing",
            "status:paused",
            "status:queued",
            "status:running",
            "progress",
            "status:completed"
        ]
    );
    assert!(
        part_path(&out).exists(),
        "이어받기는 .part를 지우지 않는다(가짜는 지우지 않음)"
    );
    let reqs = h.fake.download_requests();
    assert_eq!(reqs.len(), 2);
    assert_eq!(reqs[1].output, out);
}

#[tokio::test(start_paused = true)]
async fn pause_queued_goes_straight_to_paused() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    h.enqueue("a");
    let b = h.enqueue("b").id;
    h.mgr.pause(b).unwrap();
    settle().await;
    assert_eq!(h.status(b), JobStatus::Paused);
    assert!(!h.fake.download_calls().contains(&h.output("b")));
}

/// `stop` 없이 `Cancelled`가 오면 `failed{internal}`. `Cancelled` 코드는 프런트로 가지 않는다.
#[tokio::test(start_paused = true)]
async fn unexpected_cancel_is_internal_failure() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("a"), Script::new().fails(Error::Cancelled));
    let id = h.enqueue("a").id;
    until("끝", || h.status(id) == JobStatus::Failed).await;
    assert_eq!(h.job(id).error.unwrap().code, ErrorCode::Internal);
}

/// 일시정지 중에 진짜 오류로 끝나면 오류가 이긴다.
#[tokio::test(start_paused = true)]
async fn error_during_pausing_is_failed() {
    let h = Harness::new(1);
    h.fake.script_for(
        h.output("a"),
        Script::new()
            .bytes(1, None)
            .until_cancelled()
            .fails(Error::DiskFull {
                path: h.output("a"),
            }),
    );
    let id = h.enqueue("a").id;
    until("진행", || h.job(id).progress.is_some()).await;
    h.mgr.pause(id).unwrap();
    until("끝", || h.status(id) == JobStatus::Failed).await;
    let e = h.job(id).error.unwrap();
    assert_eq!(e.code, ErrorCode::DiskFull);
    assert!(matches!(e.payload, Some(ErrorPayload::Path { .. })));
}

/// resolve 실패도 `.part`를 남기므로(코어 구현 중 변경 35) `partial_bytes`가 실제 파일로 채워진다.
#[tokio::test(start_paused = true)]
async fn failed_job_reports_real_partial() {
    let h = Harness::new(1);
    let out = h.output("a");
    checkpoint(&out, 4096, 4000);
    h.fake.script_for(
        &out,
        Script::new().fails(Error::AuthRequired { status: 403 }),
    );
    let id = h.enqueue("a").id;
    until("끝", || h.status(id) == JobStatus::Failed).await;
    let j = h.job(id);
    assert_eq!(j.partial_bytes, Some(4000));
    assert!(
        !j.error.unwrap().resumable,
        "resumable과 .part 유무는 다르다"
    );
}

/// 처음부터: `download()` 전에 `.part`를 지우고, 지운 뒤 `discardOnStart`를 내린다.
#[tokio::test(start_paused = true)]
async fn restart_discards_before_download() {
    let h = Harness::new(1);
    let out = h.output("a");
    checkpoint(&out, 10, 10);
    let gate = Arc::new(Notify::new());
    h.fake.script_for(&out, Script::new().hold(gate.clone()));
    let mut r = request("a");
    r.restart = true;
    let id = h.mgr.enqueue(r, &h.defaults()).unwrap().id;
    until("시작", || h.fake.active() == 1).await;
    assert!(!has_partial(&out), "download 전에 지웠다");
    assert_eq!(h.jobs_json()["jobs"][0]["discardOnStart"], false);
    gate.notify_one();
    until("완료", || h.status(id) == JobStatus::Completed).await;
}

/// 처음부터로 줄 선 작업이 시작 전에 앱이 꺼져도 "처음부터"를 잊지 않는다.
#[tokio::test(start_paused = true)]
async fn restart_flag_survives_restart_of_app() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    h.enqueue("a");
    let mut r = request("b");
    r.restart = true;
    let b = h.mgr.enqueue(r, &h.defaults()).unwrap().id;
    assert_eq!(h.jobs_json()["jobs"][1]["discardOnStart"], true);

    let out = h.output("b");
    checkpoint(&out, 10, 10);
    let m2 = h.reopen(1);
    m2.resume(b, false).unwrap();
    until("b 끝", || {
        m2.list()
            .iter()
            .any(|j| j.id == b && j.status == JobStatus::Completed)
    })
    .await;
    assert!(!has_partial(&out));
}

#[tokio::test(start_paused = true)]
async fn resume_with_restart_discards() {
    let h = Harness::new(1);
    let out = h.output("a");
    h.fake.script_for(
        &out,
        Script::new().fails(Error::Network(
            reqwest::Client::builder()
                .user_agent("\n")
                .build()
                .unwrap_err(),
        )),
    );
    let id = h.enqueue("a").id;
    until("실패", || h.status(id) == JobStatus::Failed).await;
    checkpoint(&out, 10, 10);
    assert_eq!(
        h.job(id).partial_bytes,
        None,
        "실패 시점에는 .part가 없었다"
    );
    h.mgr.resume(id, true).unwrap();
    until("완료", || h.status(id) == JobStatus::Completed).await;
    assert!(!has_partial(&out));
    assert_eq!(h.job(id).error, None);
}

/// 건너뛴 작업을 이어받으면 `overwrite`로 다시 받는다.
#[tokio::test(start_paused = true)]
async fn resume_skipped_overwrites() {
    let h = Harness::new(1);
    let out = h.output("a");
    let mut r = request("a");
    r.on_existing = chzzk_shell::dto::OnExisting::Skip;
    h.fake.script_for(
        &out,
        Script::new().ends(Ok(DownloadOutcome::Skipped { path: out.clone() })),
    );
    let id = h.mgr.enqueue(r, &h.defaults()).unwrap().id;
    until("건너뜀", || h.status(id) == JobStatus::Skipped).await;
    h.mgr.resume(id, false).unwrap();
    until("완료", || h.status(id) == JobStatus::Completed).await;
    let reqs = h.fake.download_requests();
    assert_eq!(reqs[0].on_existing, DuplicatePolicy::Skip);
    assert_eq!(reqs[1].on_existing, DuplicatePolicy::Overwrite);
    assert_eq!(h.jobs_json()["jobs"][0]["onExisting"], "overwrite");
}

/// 끝난 작업의 경로를 새 작업이 가져간 뒤 옛 작업을 다시 시작하면 `duplicateOutput`.
#[tokio::test(start_paused = true)]
async fn resume_checks_duplicate_output() {
    let h = Harness::new(1);
    h.fake.script_for(
        h.output("a"),
        Script::new().fails(Error::AuthRequired { status: 401 }),
    );
    let old = h.enqueue("a").id;
    until("실패", || h.status(old) == JobStatus::Failed).await;
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    let new = h.enqueue("a").id;
    let e = h.mgr.resume(old, false).unwrap_err();
    assert_eq!(
        e.payload,
        Some(ErrorPayload::DuplicateOutput { job_id: new })
    );
    assert_eq!(h.status(old), JobStatus::Failed);
}

#[tokio::test(start_paused = true)]
async fn resume_edge_states() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("r"), Script::new().wait_cancel());
    let done = h.enqueue("d").id;
    until("완료", || h.status(done) == JobStatus::Completed).await;
    let run = h.enqueue("r").id;
    let q = h.enqueue("q").id;
    settle().await;
    assert_eq!(
        h.mgr.resume(done, false).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    h.mgr.resume(run, true).unwrap();
    h.mgr.resume(q, false).unwrap();
    assert_eq!(h.status(run), JobStatus::Running);
    assert_eq!(h.status(q), JobStatus::Queued);
    let missing = JobId(999);
    for e in [
        h.mgr.resume(missing, false).unwrap_err(),
        h.mgr.pause(missing).unwrap_err(),
        h.mgr.remove(missing).await.unwrap_err(),
    ] {
        assert_eq!(e.code, ErrorCode::JobNotFound);
    }
}

/// 파일 없는 완료(UI 개편 DC-55 (4)): "처음부터"만 다시 줄 세운다. 파일이 있으면·처음부터가 아니면 그대로 `invalidInput`.
#[tokio::test(start_paused = true)]
async fn restart_completed_only_when_file_missing() {
    let h = Harness::new(1);
    let done = h.enqueue("d").id;
    until("완료", || h.status(done) == JobStatus::Completed).await;
    let out = h.output("d");
    // 파일이 있으면 처음부터도 거부한다
    std::fs::create_dir_all(out.parent().unwrap()).unwrap();
    std::fs::write(&out, b"x").unwrap();
    assert_eq!(h.mgr.requeue_content(done, true).unwrap(), None);
    assert_eq!(
        h.mgr.resume(done, true).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    // 파일이 없어도 처음부터가 아니면 거부한다
    std::fs::remove_file(&out).unwrap();
    h.mgr.set_missing(done, true);
    assert_eq!(h.mgr.requeue_content(done, false).unwrap(), None);
    assert_eq!(
        h.mgr.resume(done, false).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    // 파일이 없고 처음부터: 다시 줄 서서 받는다. 줄 선 작업은 파일 없음 표시를 들고 다니지 않는다
    assert!(h.mgr.requeue_content(done, true).unwrap().is_some());
    h.mgr.resume(done, true).unwrap();
    assert!(!h.job(done).missing);
    until("다시 완료", || h.status(done) == JobStatus::Completed).await;
    assert_eq!(h.fake.download_requests().len(), 2);
}

/// `set_missing`(DC-55 (4)): 완료 작업만, 값이 바뀔 때만 작업 이벤트 1회. 저장하지 않는다.
#[tokio::test(start_paused = true)]
async fn set_missing_emits_once_per_change() {
    let h = Harness::new(1);
    let done = h.enqueue("d").id;
    until("완료", || h.status(done) == JobStatus::Completed).await;
    let before = h.rec.trace(done).len();
    h.mgr.set_missing(done, true);
    h.mgr.set_missing(done, true);
    assert!(h.job(done).missing);
    assert_eq!(h.rec.trace(done).len(), before + 1, "바뀔 때만 한 번");
    h.mgr.set_missing(done, false);
    assert!(!h.job(done).missing);
    assert_eq!(h.rec.trace(done).len(), before + 2);
    h.mgr.set_missing(done, true);
    h.mgr.flush();
    assert!(
        !h.jobs_json().to_string().contains("missing"),
        "missing은 jobs.json에 쓰지 않는다"
    );
    // 완료가 아니면 아무것도 하지 않는다
    h.fake
        .script_for(h.output("r"), Script::new().wait_cancel());
    let run = h.enqueue("r").id;
    settle().await;
    let n = h.rec.trace(run).len();
    h.mgr.set_missing(run, true);
    assert!(!h.job(run).missing);
    assert_eq!(h.rec.trace(run).len(), n);
    // 없는 작업도 조용히 넘어간다
    h.mgr.set_missing(JobId(999), true);
}

/// 다시 시작한 작업은 줄 맨 뒤에 선다(FIFO는 id가 아니라 줄 선 순서).
#[tokio::test(start_paused = true)]
async fn resumed_job_goes_to_back_of_queue() {
    let h = Harness::new(1);
    let gate = Arc::new(Notify::new());
    h.fake
        .script_for(h.output("x"), Script::new().hold(gate.clone()));
    h.enqueue("x");
    let a = h.enqueue("a").id;
    let b = h.enqueue("b").id;
    h.mgr.pause(a).unwrap();
    h.mgr.resume(a, false).unwrap();
    gate.notify_one();
    until("모두 완료", || {
        [a, b].iter().all(|&i| h.status(i) == JobStatus::Completed)
    })
    .await;
    assert_eq!(
        h.fake.download_calls(),
        [h.output("x"), h.output("b"), h.output("a")]
    );
}

/// 받는 중인 작업을 지우면: 취소 → 태스크 종료 대기 → `.part` 삭제 → `Removed`.
/// 가짜는 취소 뒤 잠시 머물다 `.part`를 쓴다(코어의 체크포인트). 기다리지 않고 지웠다면 `.part`가 남는다.
#[tokio::test(start_paused = true)]
async fn remove_running_waits_then_discards() {
    let h = Harness::new(1);
    let out = h.output("a");
    std::fs::create_dir_all(h.downloads()).unwrap();
    h.fake.script_for(
        &out,
        Script::new()
            .bytes(5, None)
            .until_cancelled()
            .linger(Duration::from_millis(50))
            .write(part_path(&out), b"late checkpoint".to_vec())
            .write(sidecar_path(&out), b"{}".to_vec())
            .fails(Error::Cancelled),
    );
    let id = h.enqueue("a").id;
    let b = h.enqueue("b").id;
    until("진행", || h.job(id).progress.is_some()).await;
    h.mgr.remove(id).await.unwrap();
    assert_eq!(h.fake.active(), 0, "태스크가 끝난 뒤에 돌아온다");
    assert!(!has_partial(&out), "태스크가 쓴 체크포인트까지 지웠다");
    assert!(h.mgr.list().iter().all(|j| j.id != id));
    assert_eq!(
        h.rec.trace(id),
        [
            "added:queued",
            "status:running",
            "progress",
            "status:pausing",
            "removed"
        ]
    );
    until("다음 작업 완료", || {
        h.status(b) == JobStatus::Completed
    })
    .await;
    assert!(
        h.jobs_json()["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .all(|j| j["id"] != id.0)
    );
}

/// 지우는 중에 다시 누른 취소·일시정지·이어받기는 조용히 넘긴다(`jobNotFound` 토스트를 띄우지 않는다).
#[tokio::test(start_paused = true)]
async fn controls_during_remove_are_no_ops() {
    let h = Harness::new(1);
    h.fake.script_for(
        h.output("a"),
        Script::new()
            .until_cancelled()
            .linger(Duration::from_millis(50))
            .fails(Error::Cancelled),
    );
    let id = h.enqueue("a").id;
    settle().await;
    let mgr = h.mgr.clone();
    let first = tokio::spawn(async move { mgr.remove(id).await });
    until("지우는 중", || h.status(id) == JobStatus::Pausing).await;
    h.mgr.remove(id).await.unwrap();
    h.mgr.pause(id).unwrap();
    h.mgr.resume(id, false).unwrap();
    first.await.unwrap().unwrap();
    assert!(h.mgr.list().is_empty());
    assert_eq!(
        h.rec.trace(id).iter().filter(|t| *t == "removed").count(),
        1
    );
}

#[tokio::test(start_paused = true)]
async fn remove_stopped_discards_partial() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("run"), Script::new().wait_cancel());
    h.enqueue("run");
    // queued(다시 줄 선 작업은 .part가 있을 수 있다), paused, failed, interrupted
    let names = ["q", "p", "f"];
    let ids: Vec<_> = names.iter().map(|n| h.enqueue(n).id).collect();
    h.mgr.pause(ids[1]).unwrap();
    for n in names {
        checkpoint(&h.output(n), 10, 10);
    }
    for (n, id) in names.iter().zip(&ids) {
        h.mgr.remove(*id).await.unwrap();
        assert!(!has_partial(&h.output(n)), "{n}");
        assert_eq!(h.rec.trace(*id).last().unwrap(), "removed");
    }
    settle().await;
    assert_eq!(
        h.fake.download_calls(),
        [h.output("run")],
        "지운 대기 작업은 시작하지 않는다"
    );
}

#[tokio::test(start_paused = true)]
async fn remove_interrupted_after_reopen() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    let id = h.enqueue("a").id;
    settle().await;
    checkpoint(&h.output("a"), 10, 10);
    let m2 = h.reopen(1);
    assert_eq!(m2.list()[0].status, JobStatus::Interrupted);
    assert_eq!(m2.list()[0].partial_bytes, Some(10));
    m2.remove(id).await.unwrap();
    assert!(m2.list().is_empty());
    assert!(!has_partial(&h.output("a")));
}

/// 완료 항목은 레코드만 지우고 파일은 둔다. `clear_finished`도 같다.
#[tokio::test(start_paused = true)]
async fn remove_and_clear_finished_keep_files() {
    let h = Harness::new(2);
    std::fs::create_dir_all(h.downloads()).unwrap();
    let a = h.enqueue("a").id;
    let b = h.enqueue("b").id;
    h.fake
        .script_for(h.output("c"), Script::new().wait_cancel());
    let c = h.enqueue("c").id;
    until("완료", || {
        [a, b].iter().all(|&i| h.status(i) == JobStatus::Completed)
    })
    .await;
    std::fs::write(h.output("a"), b"done").unwrap();
    h.mgr.remove(a).await.unwrap();
    assert!(h.output("a").exists());
    h.mgr.clear_finished();
    let left: Vec<_> = h.mgr.list().iter().map(|j| j.id).collect();
    assert_eq!(left, [c]);
    assert_eq!(h.rec.trace(b).last().unwrap(), "removed");
}

/// `.part`를 지우지 못하면 오류를 돌려주고 레코드를 멈춘 상태로 남긴다. 다시 지우면 된다.
#[tokio::test(start_paused = true)]
async fn remove_reports_locked_partial_and_keeps_record() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("p"), Script::new().wait_cancel());
    let id = h.enqueue("p").id;
    settle().await;
    h.mgr.pause(id).unwrap();
    until("paused", || h.status(id) == JobStatus::Paused).await;
    checkpoint(&h.output("p"), 10, 10);

    let locker = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(part_path(&h.output("p")))
        .unwrap();
    locker.lock().unwrap();
    let e = h.mgr.remove(id).await.unwrap_err();
    assert_eq!(e.code, ErrorCode::FileLocked);
    let j = h.job(id);
    assert_eq!(j.status, JobStatus::Paused);
    assert_eq!(j.partial_bytes, Some(10));
    // 다시 시작할 수도 있다(지우는 중 표시가 풀렸다)
    drop(locker);
    h.mgr.remove(id).await.unwrap();
    assert!(!has_partial(&h.output("p")));
}

/// 실패한 작업의 경로를 새 작업이 가져갔으면, 옛 작업을 지워도 새 작업의 `.part`·sidecar는 남는다.
#[tokio::test(start_paused = true)]
async fn remove_failed_keeps_partial_of_new_owner() {
    let h = Harness::new(1);
    h.fake.script_for(
        h.output("a"),
        Script::new().fails(Error::AuthRequired { status: 401 }),
    );
    let old = h.enqueue("a").id;
    until("실패", || h.status(old) == JobStatus::Failed).await;
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    let new = h.enqueue("a").id;
    settle().await;
    checkpoint(&h.output("a"), 10, 10);
    h.mgr.pause(new).unwrap();
    until("새 작업 멈춤", || h.status(new) == JobStatus::Paused).await;
    assert_eq!(h.job(new).partial_bytes, Some(10));

    h.mgr.remove(old).await.unwrap();
    assert_eq!(h.rec.trace(old).last().unwrap(), "removed");
    assert!(part_path(&h.output("a")).exists());
    assert!(sidecar_path(&h.output("a")).exists());
    assert_eq!(h.job(new).partial_bytes, Some(10));
    let ids: Vec<_> = h.mgr.list().iter().map(|j| j.id).collect();
    assert_eq!(ids, [new]);
}

/// 종료 대기 중에 온 `remove`는 아무것도 하지 않는다(`quit`이 태스크 핸들을 가져가 기다릴 수 없다).
/// 작업은 `quit`대로 `interrupted`가 되고 `.part`는 남는다.
#[tokio::test(start_paused = true)]
async fn remove_during_quit_is_ignored() {
    let h = Harness::new(1);
    h.fake.script_for(
        h.output("a"),
        Script::new()
            .until_cancelled()
            .linger(Duration::from_secs(1))
            .fails(Error::Cancelled),
    );
    let id = h.enqueue("a").id;
    settle().await;
    checkpoint(&h.output("a"), 10, 10);
    let m = h.mgr.clone();
    let quit = tokio::spawn(async move { m.quit(QUIT_TIMEOUT).await });
    settle().await;
    assert_eq!(h.status(id), JobStatus::Pausing);

    h.mgr.remove(id).await.unwrap();
    quit.await.unwrap();
    let j = h.job(id);
    assert_eq!(j.status, JobStatus::Interrupted);
    assert_eq!(j.error, None);
    assert_eq!(j.partial_bytes, Some(10));
    assert!(has_partial(&h.output("a")));
    assert!(!h.rec.trace(id).contains(&"removed".to_owned()));
}

/// 종료: 받는 중 → `interrupted`, 사용자가 멈춘 것 → `paused`, 대기 중은 그대로(다음 시작 때 reconcile).
/// 새 작업은 시작하지 않는다.
#[tokio::test(start_paused = true)]
async fn quit_stops_running_jobs() {
    let h = Harness::new(2);
    for n in ["a", "b"] {
        h.fake.script_for(
            h.output(n),
            Script::new()
                .bytes(1, None)
                .until_cancelled()
                .linger(Duration::from_millis(100))
                .fails(Error::Cancelled),
        );
    }
    let a = h.enqueue("a").id;
    let b = h.enqueue("b").id;
    let q = h.enqueue("q").id;
    until("둘 진행", || {
        [a, b].iter().all(|&i| h.job(i).progress.is_some())
    })
    .await;
    h.mgr.pause(b).unwrap();
    let t0 = tokio::time::Instant::now();
    h.mgr.quit(QUIT_TIMEOUT).await;
    assert!(t0.elapsed() < QUIT_TIMEOUT, "다 멈추면 바로 돌아온다");
    assert_eq!(h.status(a), JobStatus::Interrupted);
    assert_eq!(h.status(b), JobStatus::Paused);
    assert_eq!(h.status(q), JobStatus::Queued);
    settle().await;
    assert_eq!(
        h.status(q),
        JobStatus::Queued,
        "종료 뒤에는 시작하지 않는다"
    );
    assert_eq!(h.fake.active(), 0);
    let v = h.jobs_json();
    let st: Vec<_> = v["jobs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|j| j["status"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(st, ["interrupted", "paused", "queued"]);
    assert_eq!(
        h.rec.trace(a)[3..],
        [
            "status:pausing".to_string(),
            "status:interrupted".to_string()
        ]
    );
}

/// 시간 안에 멈추지 않는 작업이 있어도 `timeout` 뒤에 돌아오고 `interrupted`로 저장한다.
#[tokio::test(start_paused = true)]
async fn quit_gives_up_after_timeout() {
    let h = Harness::new(2);
    h.fake.script_for(
        h.output("slow"),
        Script::new()
            .until_cancelled()
            .linger(Duration::from_secs(60))
            .fails(Error::Cancelled),
    );
    h.fake
        .script_for(h.output("fast"), Script::new().wait_cancel());
    let slow = h.enqueue("slow").id;
    let fast = h.enqueue("fast").id;
    settle().await;
    let t0 = tokio::time::Instant::now();
    h.mgr.quit(QUIT_TIMEOUT).await;
    let took = t0.elapsed();
    assert!(
        took >= QUIT_TIMEOUT && took < QUIT_TIMEOUT + Duration::from_millis(100),
        "{took:?}"
    );
    assert_eq!(h.status(slow), JobStatus::Interrupted);
    assert_eq!(h.status(fast), JobStatus::Interrupted);
    assert_eq!(h.jobs_json()["jobs"][0]["status"], "interrupted");
}

/// 자동 이어받기 설정: 켜져 있으면 열자마자 `interrupted`를 줄 세운다(사용자가 멈춘 `paused`는 아니다).
#[tokio::test(start_paused = true)]
async fn auto_resume_on_open() {
    let h = Harness::new(3);
    for n in ["a", "b"] {
        h.fake.script_for(h.output(n), Script::new().wait_cancel());
    }
    let a = h.enqueue("a").id;
    let b = h.enqueue("b").id;
    let q = {
        h.fake
            .script_for(h.output("c"), Script::new().wait_cancel());
        h.enqueue("c").id
    };
    settle().await;
    h.mgr.pause(b).unwrap();
    until("b 멈춤", || h.status(b) == JobStatus::Paused).await;
    h.mgr.set_max_parallel(1);
    h.mgr.quit(QUIT_TIMEOUT).await; // a, c → interrupted

    // 꺼져 있으면 그대로
    let off = h.reopen(1);
    assert_eq!(off.running_count(), 0);

    let calls = h.fake.download_calls().len();
    for n in ["a", "c"] {
        h.fake.script_for(h.output(n), Script::new().wait_cancel());
    }
    let on = open_with(h.dir.path(), &h.fake, 1, true);
    settle().await;
    let st: Vec<_> = on.list().iter().map(|j| (j.id, j.status)).collect();
    assert_eq!(
        st,
        [
            (a, JobStatus::Running),
            (b, JobStatus::Paused),
            (q, JobStatus::Queued)
        ]
    );
    assert_eq!(h.fake.download_calls().len(), calls + 1);
}

#[tokio::test(start_paused = true)]
async fn resume_interrupted_counts() {
    let h = Harness::new(1);
    for n in ["a", "b"] {
        h.fake.script_for(h.output(n), Script::new().wait_cancel());
        h.enqueue(n);
    }
    settle().await;
    let m2 = h.reopen(1);
    assert_eq!(m2.resume_interrupted(), 2);
    assert_eq!(m2.resume_interrupted(), 0);
    assert_eq!(m2.running_count(), 1);
}

#[tokio::test(start_paused = true)]
async fn output_of_returns_path_and_status() {
    let h = Harness::new(1);
    let id = h.enqueue("a").id;
    until("완료", || h.status(id) == JobStatus::Completed).await;
    let (p, st) = h.mgr.output_of(id).unwrap();
    assert_eq!(p, h.output("a"));
    assert_eq!(st, JobStatus::Completed);
    assert_eq!(
        h.mgr.output_of(JobId(42)).unwrap_err().code,
        ErrorCode::JobNotFound
    );
}

/// 받는 동안 같은 이름의 파일이 생겨 코어가 `.part`를 남기고 건너뛰면(`Skip`의 덮어쓰지 않는 마무리)
/// `partial_bytes`를 보여 주고, "완료 지우기"는 남기며, `remove`는 `.part`까지 지우고, "덮어쓰고 받기"는
/// `overwrite`로 다시 받는다.
#[tokio::test(start_paused = true)]
async fn skipped_with_partial_is_kept_and_removable() {
    let h = Harness::new(1);
    let out = h.output("a");
    let mut r = request("a");
    r.on_existing = chzzk_shell::dto::OnExisting::Skip;
    // 코어가 마무리 직전에 남긴 `.part`(끝까지 받은 상태)
    checkpoint(&out, 7, 7);
    h.fake.script_for(
        &out,
        Script::new().ends(Ok(DownloadOutcome::Skipped { path: out.clone() })),
    );
    let id = h.mgr.enqueue(r, &h.defaults()).unwrap().id;
    until("건너뜀", || h.status(id) == JobStatus::Skipped).await;
    assert_eq!(h.job(id).partial_bytes, Some(7));

    // 재시작해도 그대로 보인다(reconcile).
    let again = h.reopen(1);
    let j = again.list().into_iter().find(|j| j.id == id).unwrap();
    assert_eq!(j.partial_bytes, Some(7));
    drop(again);

    // "완료 지우기"는 받은 `.part`가 남은 건너뜀을 지우지 않는다.
    h.mgr.clear_finished();
    assert_eq!(h.status(id), JobStatus::Skipped);
    assert!(has_partial(&out));

    // 목록에서 지우면 `.part`도 지운다.
    h.mgr.remove(id).await.unwrap();
    assert!(h.mgr.list().is_empty());
    assert!(!has_partial(&out));
}

/// `.part` 없이 건너뛴 작업은 지금처럼 레코드만 지우고, "완료 지우기"로도 지워진다.
#[tokio::test(start_paused = true)]
async fn skipped_without_partial_clears() {
    let h = Harness::new(1);
    let out = h.output("a");
    std::fs::create_dir_all(out.parent().unwrap()).unwrap();
    std::fs::write(&out, b"theirs").unwrap();
    let mut r = request("a");
    r.on_existing = chzzk_shell::dto::OnExisting::Skip;
    h.fake.script_for(
        &out,
        Script::new().ends(Ok(DownloadOutcome::Skipped { path: out.clone() })),
    );
    let id = h.mgr.enqueue(r, &h.defaults()).unwrap().id;
    until("건너뜀", || h.status(id) == JobStatus::Skipped).await;
    assert_eq!(h.job(id).partial_bytes, None);
    h.mgr.clear_finished();
    assert!(h.mgr.list().is_empty());
    assert_eq!(std::fs::read(&out).unwrap(), b"theirs");
}

/// 업데이트 설치가 quit 뒤에 실패하면(A4, D7) quit이 멈춘 작업만 되살리고 스케줄러를 켠다.
/// 사용자가 멈춘 작업은 그대로다.
#[tokio::test(start_paused = true)]
async fn cancel_quit_requeues_jobs_stopped_by_quit() {
    let h = Harness::new(2);
    for n in ["a", "b"] {
        h.fake.script_for(
            h.output(n),
            Script::new()
                .bytes(1, None)
                .until_cancelled()
                .linger(Duration::from_millis(100))
                .fails(Error::Cancelled),
        );
    }
    let a = h.enqueue("a").id;
    let b = h.enqueue("b").id;
    until("둘 진행", || {
        [a, b].iter().all(|&i| h.job(i).progress.is_some())
    })
    .await;
    h.mgr.pause(b).unwrap();
    h.mgr.quit(QUIT_TIMEOUT).await;
    assert_eq!(h.status(a), JobStatus::Interrupted);
    assert_eq!(h.status(b), JobStatus::Paused);

    // 되살린 a의 다음 대본과, 스케줄러가 켜졌는지 보려는 새 작업
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    h.fake
        .script_for(h.output("n"), Script::new().wait_cancel());
    let calls = h.fake.download_calls().len();
    assert_eq!(h.mgr.cancel_quit(), 1);
    settle().await;
    assert_eq!(h.status(a), JobStatus::Running);
    assert_eq!(h.status(b), JobStatus::Paused, "사용자가 멈춘 것은 그대로");
    assert_eq!(h.fake.download_calls().len(), calls + 1);
    let n = h.enqueue("n").id;
    settle().await;
    assert_eq!(h.status(n), JobStatus::Running, "스케줄러가 다시 켜졌다");
    assert_eq!(h.mgr.cancel_quit(), 0, "두 번째는 되살릴 것이 없다");
}

/// quit 기한 안에 멈추지 않은 작업은 태스크가 아직 돌므로 `cancel_quit`이 되살리지 않는다(옛 태스크와 겹치지 않게).
#[tokio::test(start_paused = true)]
async fn cancel_quit_skips_jobs_that_did_not_stop_in_time() {
    let h = Harness::new(1);
    h.fake.script_for(
        h.output("a"),
        Script::new()
            .bytes(1, None)
            .until_cancelled()
            .linger(QUIT_TIMEOUT * 3)
            .fails(Error::Cancelled),
    );
    let a = h.enqueue("a").id;
    until("진행", || h.job(a).progress.is_some()).await;
    h.mgr.quit(QUIT_TIMEOUT).await;
    assert_eq!(h.status(a), JobStatus::Interrupted);
    assert_eq!(h.fake.active(), 1, "옛 태스크가 아직 돈다");
    let calls = h.fake.download_calls().len();
    assert_eq!(h.mgr.cancel_quit(), 0);
    settle().await;
    assert_eq!(h.status(a), JobStatus::Interrupted);
    assert_eq!(
        h.fake.download_calls().len(),
        calls,
        "새 태스크를 띄우지 않는다"
    );
}

/// quit 기한을 넘긴 옛 태스크가 아직 도는 동안 [모두 이어받기]로 다시 줄 세우면(설치 실패 뒤 앱이 계속 산다) 옛 태스크가
/// 끝난 뒤에야 새로 시작하고, 옛 태스크의 끝이 새 태스크의 취소 토큰·상태를 덮지 않으며, 그동안 `max_running`을 지킨다(80).
#[tokio::test(start_paused = true)]
async fn late_task_blocks_restart_until_it_ends() {
    let h = Harness::new(1);
    h.fake.script_for(
        h.output("a"),
        Script::new()
            .bytes(1, None)
            .until_cancelled()
            .linger(QUIT_TIMEOUT * 3)
            .fails(Error::Cancelled),
    );
    let a = h.enqueue("a").id;
    until("진행", || h.job(a).progress.is_some()).await;
    h.mgr.quit(QUIT_TIMEOUT).await;
    assert_eq!(h.status(a), JobStatus::Interrupted);
    assert_eq!(h.mgr.cancel_quit(), 0);

    // 새로 시작할 때의 대본: 둘 다 취소될 때까지 받는다
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    h.fake
        .script_for(h.output("n"), Script::new().wait_cancel());
    let calls = h.fake.download_calls().len();
    assert_eq!(h.mgr.resume_interrupted(), 1);
    let n = h.enqueue("n").id;
    settle().await;
    assert_eq!(
        h.status(a),
        JobStatus::Queued,
        "옛 태스크가 도는 동안은 시작하지 않는다"
    );
    assert_eq!(
        h.status(n),
        JobStatus::Queued,
        "옛 태스크가 슬롯을 차지한다"
    );
    assert_eq!(h.fake.download_calls().len(), calls);
    assert_eq!(h.fake.active(), 1);

    // 옛 태스크가 끝난다 → a가 한 번만 새로 시작하고, 옛 끝이 a를 interrupted로 되돌리지 않는다
    tokio::time::sleep(QUIT_TIMEOUT * 3).await;
    settle().await;
    assert_eq!(h.status(a), JobStatus::Running);
    assert_eq!(h.status(n), JobStatus::Queued, "max_running 1");
    assert_eq!(h.fake.download_calls().len(), calls + 1);
    assert_eq!(
        h.fake.max_active(),
        1,
        "옛 태스크와 새 태스크가 겹치지 않는다"
    );

    // 새 태스크의 취소 토큰이 살아 있다: 일시정지가 실제로 멈춘다
    h.mgr.pause(a).unwrap();
    until("a 멈춤", || h.status(a) == JobStatus::Paused).await;
    until("n 시작", || h.status(n) == JobStatus::Running).await;
    assert_eq!(h.fake.max_active(), 1);
}

/// quit 기한을 넘긴 옛 태스크가 도는 작업을 지우면 그 태스크의 끝을 기다린 뒤 `.part`를 지운다(80).
#[tokio::test(start_paused = true)]
async fn remove_late_task_waits_for_it() {
    let h = Harness::new(1);
    let out = h.output("a");
    h.fake.script_for(
        &out,
        Script::new()
            .bytes(1, None)
            .until_cancelled()
            .linger(QUIT_TIMEOUT * 3)
            .write(part_path(&out), b"late checkpoint".to_vec())
            .fails(Error::Cancelled),
    );
    let a = h.enqueue("a").id;
    until("진행", || h.job(a).progress.is_some()).await;
    h.mgr.quit(QUIT_TIMEOUT).await;
    h.mgr.cancel_quit();
    assert_eq!(h.fake.active(), 1);
    h.mgr.remove(a).await.unwrap();
    assert_eq!(h.fake.active(), 0, "옛 태스크가 끝난 뒤에 지웠다");
    assert!(
        !has_partial(&out),
        "옛 태스크가 마지막에 쓴 .part까지 지웠다"
    );
    assert!(h.mgr.list().iter().all(|j| j.id != a));
}

/// 재시작 전부터 `interrupted`였던 작업은 `cancel_quit`이 건드리지 않는다.
#[tokio::test(start_paused = true)]
async fn cancel_quit_ignores_older_interrupted_jobs() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("c"), Script::new().wait_cancel());
    let c = h.enqueue("c").id;
    settle().await;
    // 재시작: 받던 c가 reconcile로 interrupted가 된다(자동 이어받기 꺼짐)
    let m2 = h.reopen(1);
    assert_eq!(
        m2.list().iter().find(|j| j.id == c).unwrap().status,
        JobStatus::Interrupted
    );
    m2.quit(QUIT_TIMEOUT).await;
    assert_eq!(m2.cancel_quit(), 0);
    assert_eq!(
        m2.list().iter().find(|j| j.id == c).unwrap().status,
        JobStatus::Interrupted
    );
}

/// 소유 채널 ID를 바꿔 작업을 추가한다(A5).
fn enqueue_in(h: &Harness, name: &str, channel: Option<&str>) -> JobId {
    let mut req = request(name);
    req.channel_id = channel.map(str::to_string);
    h.mgr.enqueue(req, &h.defaults()).unwrap().id
}

/// `resume_checked`는 다시 줄 세울 때만 check(작업 컨텐츠)를 부르고, 거부하면 상태와 `.part`를 그대로 둔다.
/// 허용하며 채널 ID를 주면 기록의 채널 ID를 그 값으로 고친다(A5 리뷰).
#[tokio::test(start_paused = true)]
async fn resume_checked_runs_check_only_when_requeuing() {
    let h = Harness::new(1);
    let out = h.output("a");
    h.fake.script_for(
        &out,
        Script::new()
            .bytes(100, Some(1000))
            .until_cancelled()
            .linger(Duration::from_millis(20))
            .fails(Error::Cancelled),
    );
    let a = enqueue_in(&h, "a", Some("ch"));
    let content = request("a").content;
    until("진행", || h.job(a).progress.is_some()).await;
    checkpoint(&out, 150, 128);
    h.mgr.pause(a).unwrap();
    until("paused", || h.status(a) == JobStatus::Paused).await;
    assert_eq!(
        h.mgr.requeue_content(a, false).unwrap(),
        Some(content.clone())
    );

    let seen = std::sync::Mutex::new(Vec::new());
    let e = h
        .mgr
        .resume_checked(a, false, |c| {
            seen.lock().unwrap().push(c.clone());
            Err(chzzk_shell::AppError::not_own_content())
        })
        .unwrap_err();
    assert_eq!(e.code, ErrorCode::NotOwnContent);
    assert_eq!(*seen.lock().unwrap(), vec![content.clone()]);
    assert_eq!(h.status(a), JobStatus::Paused);
    assert_eq!(h.job(a).channel_id.as_deref(), Some("ch"));
    assert!(has_partial(&out), ".part는 그대로");

    h.mgr
        .resume_checked(a, false, |_| Ok(Some(Some("verified".into()))))
        .unwrap();
    assert_ne!(h.status(a), JobStatus::Paused);
    assert_eq!(h.job(a).channel_id.as_deref(), Some("verified"));
    assert_eq!(h.mgr.requeue_content(a, false).unwrap(), None);

    // queued·running 작업에는 check를 부르지 않는다
    let calls = std::sync::atomic::AtomicUsize::new(0);
    h.mgr
        .resume_checked(a, false, |_| {
            calls.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Err(chzzk_shell::AppError::not_own_content())
        })
        .unwrap();
    assert_eq!(calls.load(std::sync::atomic::Ordering::SeqCst), 0);
    assert_eq!(
        h.mgr.requeue_content(JobId(999), false).unwrap_err().code,
        ErrorCode::JobNotFound
    );
}

/// `resume_checked`의 반환: `None`은 기록을 건드리지 않고, `Some(None)`은 채널 모름으로 고쳐 쓴다(Codex 리뷰)
#[tokio::test(start_paused = true)]
async fn resume_checked_none_keeps_channel_and_some_none_clears_it() {
    let h = Harness::new(1);
    let out = h.output("a");
    h.fake.script_for(
        &out,
        Script::new()
            .bytes(100, Some(1000))
            .until_cancelled()
            .linger(Duration::from_millis(20))
            .fails(Error::Cancelled),
    );
    let a = enqueue_in(&h, "a", Some("ch"));
    until("진행", || h.job(a).progress.is_some()).await;
    h.mgr.pause(a).unwrap();
    until("paused", || h.status(a) == JobStatus::Paused).await;
    h.mgr.resume_checked(a, false, |_| Ok(None)).unwrap();
    assert_eq!(h.job(a).channel_id.as_deref(), Some("ch"));

    h.fake.script_for(
        &out,
        Script::new()
            .bytes(100, Some(1000))
            .until_cancelled()
            .linger(Duration::from_millis(20))
            .fails(Error::Cancelled),
    );
    until("진행2", || h.job(a).progress.is_some()).await;
    h.mgr.pause(a).unwrap();
    until("paused2", || h.status(a) == JobStatus::Paused).await;
    h.mgr.resume_checked(a, false, |_| Ok(Some(None))).unwrap();
    assert_eq!(h.job(a).channel_id, None);
}

#[tokio::test(start_paused = true)]
async fn resume_interrupted_where_filters_by_channel() {
    let h = Harness::new(1);
    for (n, ch) in [("a", Some("a1")), ("b", Some("c3")), ("c", None)] {
        h.fake.script_for(h.output(n), Script::new().wait_cancel());
        enqueue_in(&h, n, ch);
    }
    settle().await;
    let m2 = h.reopen(1);
    assert_eq!(m2.resume_interrupted_where(|_, c| c == Some("a1")), 1);
    let left: Vec<_> = m2
        .list()
        .into_iter()
        .filter(|j| j.status == JobStatus::Interrupted)
        .map(|j| j.channel_id)
        .collect();
    assert_eq!(left, vec![Some("c3".to_string()), None]);
}

/// 필터는 컨텐츠도 본다(맡은 채널은 생방송을 뺀다, L-D1)
#[tokio::test(start_paused = true)]
async fn resume_interrupted_where_sees_content() {
    let h = Harness::new(1);
    for (n, ch) in [("a", Some("a1")), ("b", Some("a1"))] {
        h.fake.script_for(h.output(n), Script::new().wait_cancel());
        enqueue_in(&h, n, ch);
    }
    settle().await;
    let m2 = h.reopen(1);
    // 모두 같은 종류의 컨텐츠라 Video만 통과시키면 모두, Clip만 통과시키면 하나도 줄 세우지 않는다
    assert_eq!(
        m2.resume_interrupted_where(|c, _| matches!(c, chzzk_core::ContentRef::Clip { .. })),
        0
    );
    assert!(m2.list().iter().all(|j| j.status == JobStatus::Interrupted));
    assert_eq!(
        m2.resume_interrupted_where(|c, _| matches!(c, chzzk_core::ContentRef::Video { .. })),
        2
    );
}

/// 맡은 채널 자동 이어받기 전용 `resume_interrupted_checked`(app.md 구현 중 변경 87): `interrupted`만 줄 세우고, 사용자가
/// 이어받은 뒤 일시정지한 작업(`paused`)·대기 중인 작업은 건너뛴다(`false`). 판정 거부는 그 오류이고 상태는 그대로다.
#[tokio::test(start_paused = true)]
async fn resume_interrupted_checked_only_requeues_interrupted() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    let a = h.enqueue("a").id;
    until("받는 중", || h.status(a) == JobStatus::Running).await;
    h.mgr.quit(QUIT_TIMEOUT).await;
    assert_eq!(h.status(a), JobStatus::Interrupted);
    h.mgr.flush();

    let m = open_with(h.dir.path(), &h.fake, 1, false);
    let status = || m.list()[0].status;
    let err = m
        .resume_interrupted_checked(a, |_| Err(chzzk_shell::AppError::ownership_unknown()))
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::OwnershipUnknown);
    assert_eq!(status(), JobStatus::Interrupted);
    // 사용자가 이어받고 일시정지했다
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    m.resume(a, false).unwrap();
    m.pause(a).unwrap();
    until("일시정지", || status() == JobStatus::Paused).await;
    assert!(!m.resume_interrupted_checked(a, |_| Ok(None)).unwrap());
    settle().await;
    assert_eq!(status(), JobStatus::Paused);
}

#[tokio::test(start_paused = true)]
async fn resume_interrupted_checked_requeues_interrupted() {
    let h = Harness::new(1);
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    let a = h.enqueue("a").id;
    until("받는 중", || h.status(a) == JobStatus::Running).await;
    h.mgr.quit(QUIT_TIMEOUT).await;
    h.mgr.flush();
    let m = open_with(h.dir.path(), &h.fake, 1, false);
    h.fake
        .script_for(h.output("a"), Script::new().wait_cancel());
    assert!(m.resume_interrupted_checked(a, |_| Ok(None)).unwrap());
    assert_ne!(m.list()[0].status, JobStatus::Interrupted);
    // 이미 줄에 있다: 건너뛴다
    assert!(!m.resume_interrupted_checked(a, |_| Ok(None)).unwrap());
}
