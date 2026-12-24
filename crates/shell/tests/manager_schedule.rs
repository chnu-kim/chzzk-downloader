//! 예약 받기(UI 개편 기능 F7-M2, f7 DC-F7.1·F7.4·F7.5·F7.6·F7.7·F7.13·F7.14): `scheduled_at`, `pump`의 예약 거르기,
//! 1초 틱 판정(벽시계 주입 `tick_schedules_at`), 유예(`SCHEDULE_GRACE_MS`), 재시작, [지금 받기], 시작 때 판정.

mod common;

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use chzzk_core::{ContentKind, ContentMeta, ContentRef, Resolved, Source};
use chzzk_shell::after_action::{JobView, should_fire};
use chzzk_shell::consts::SCHEDULE_GRACE_MS;
use chzzk_shell::dto::{EnqueueRequest, JobDto, JobStatus};
use chzzk_shell::jobs::now_secs;
use chzzk_shell::manager::StartCheck;
use chzzk_shell::{AppError, ErrorCode};
use common::fake::Script;
use common::harness::{Harness, request, settle, until};
use tokio::sync::Notify;

const MIN: u64 = 60;

fn scheduled(name: &str, at: u64) -> EnqueueRequest {
    EnqueueRequest {
        scheduled_at: Some(at),
        ..request(name)
    }
}

fn enqueue_at(h: &Harness, name: &str, at: u64) -> JobDto {
    h.mgr
        .enqueue(scheduled(name, at), &h.defaults())
        .unwrap_or_else(|e| panic!("{name}: {e:?}"))
}

/// 부른 횟수를 세는 시작 판정. `reject`면 그 오류로 거부한다.
fn counting_check(n: &Arc<AtomicUsize>, reject: Option<AppError>) -> StartCheck {
    let n = n.clone();
    Arc::new(move |_content| {
        n.fetch_add(1, Ordering::SeqCst);
        let r = reject.clone();
        Box::pin(async move { r.map_or(Ok(None), Err) })
    })
}

fn views(list: &[JobDto]) -> Vec<JobView> {
    list.iter().map(JobView::from).collect()
}

/// AC-F7-01 앞쪽: 예약 전 시작 0, 도달한 틱에 예약을 지우고(그 틱에 `jobs.json`에 씀) 슬롯이 있으면 시작.
#[tokio::test(start_paused = true)]
async fn waits_until_the_time_then_starts() {
    let h = Harness::new(1);
    let at = now_secs() + 3 * 3600;
    let j = enqueue_at(&h, "s", at);
    assert_eq!(j.status, JobStatus::Queued);
    assert_eq!(j.scheduled_at, Some(at));
    settle().await;
    assert!(h.fake.download_calls().is_empty(), "예약 전에 시작했다");
    // 저장: 예약 시각이 jobs.json에 남는다
    assert_eq!(
        h.jobs_json()["jobs"][0]["scheduledAt"],
        serde_json::json!(at)
    );

    assert!(h.mgr.tick_schedules_at(at - 1).is_empty());
    settle().await;
    assert_eq!(h.status(j.id), JobStatus::Queued);
    assert_eq!(h.job(j.id).scheduled_at, Some(at));
    assert!(h.fake.download_calls().is_empty());

    assert_eq!(h.mgr.tick_schedules_at(at), vec![j.id]);
    until("시작", || h.fake.download_calls().len() == 1).await;
    assert_eq!(h.job(j.id).scheduled_at, None);
    let json = h.jobs_json();
    assert!(
        json["jobs"][0].get("scheduledAt").is_none(),
        "풀린 예약이 jobs.json에 남았다: {json}"
    );
    // 다음 틱은 아무것도 하지 않는다(이미 풀림)
    assert!(h.mgr.tick_schedules_at(at + 1).is_empty());
}

/// AC-F7-01 뒤쪽: 도달했지만 슬롯이 없으면 등록 때 줄 순서대로 기다리고, 그대로 20분 뒤 재시작하면 `interrupted`(paused 아님).
#[tokio::test(start_paused = true)]
async fn released_without_a_slot_waits_in_queue_order_and_restart_interrupts() {
    let h = Harness::new(1);
    let gate = Arc::new(Notify::new());
    h.fake.script_for(
        h.output("a"),
        Script::new().bytes(1, None).hold(gate.clone()),
    );
    let a = h.enqueue("a");
    until("a 시작", || h.status(a.id) == JobStatus::Running).await;
    let at = now_secs() + MIN;
    // 예약 s를 먼저, 보통 b를 나중에 줄 세운다
    let s = enqueue_at(&h, "s", at);
    let b = h.enqueue("b");
    assert_eq!(h.mgr.tick_schedules_at(at), vec![s.id]);
    settle().await;
    assert_eq!(h.status(s.id), JobStatus::Queued);
    assert_eq!(h.job(s.id).scheduled_at, None);
    // 20분 동안 슬롯이 없다: 틱은 더 바꾸지 않는다(유예는 예약이 풀리기 전에만 본다)
    assert!(h.mgr.tick_schedules_at(at + 20 * MIN).is_empty());
    assert_eq!(h.status(s.id), JobStatus::Queued);

    // 재시작: 예약이 풀린 queued는 보통 대기와 같이 interrupted
    let m2 = h.reopen(1);
    let st = |id| m2.list().into_iter().find(|j| j.id == id).unwrap();
    assert_eq!(st(s.id).status, JobStatus::Interrupted);
    assert_eq!(st(s.id).scheduled_at, None);
    m2.flush();
    drop(m2);

    // (같은 매니저에서) 슬롯이 나면 등록 순서대로 s가 b보다 먼저 시작한다(queue_seq 그대로)
    gate.notify_one();
    until("a 완료", || h.status(a.id) == JobStatus::Completed).await;
    until("s 시작", || h.fake.download_calls().len() >= 2).await;
    assert_eq!(h.fake.download_calls()[1], h.output("s"));
    let _ = b;
}

/// AC-F7-02: 13분 늦게 처음 관찰 → 시작(그 틱에 예약을 지움), 16분 → `paused` + 예약 유지. 유예 경계(15분)는 시작이다.
#[tokio::test(start_paused = true)]
async fn grace_decides_between_start_and_paused() {
    assert_eq!(SCHEDULE_GRACE_MS, 15 * 60 * 1000);
    let h = Harness::new(3);
    let at = now_secs() + MIN;
    let s13 = enqueue_at(&h, "s13", at);
    assert_eq!(h.mgr.tick_schedules_at(at + 13 * MIN), vec![s13.id]);
    until("13분 시작", || h.fake.download_calls().len() == 1).await;
    assert_eq!(h.job(s13.id).scheduled_at, None);

    let at2 = now_secs() + 2 * MIN;
    let s16 = enqueue_at(&h, "s16", at2);
    let s15 = enqueue_at(&h, "s15", at2 + MIN);
    // 같은 틱: s16은 16분 늦음, s15는 정확히 15분 늦음
    let released = h.mgr.tick_schedules_at(at2 + 16 * MIN);
    assert_eq!(released, vec![s15.id]);
    settle().await;
    let j = h.job(s16.id);
    assert_eq!(j.status, JobStatus::Paused);
    assert_eq!(j.scheduled_at, Some(at2), "놓친 예약은 예약 시각을 남긴다");
    assert_eq!(j.stopped_at, Some(at2 + 16 * MIN));
    until("15분 시작", || h.fake.download_calls().len() == 2).await;
    assert!(!h.fake.download_calls().contains(&h.output("s16")));
    // 놓친 예약은 다음 틱에도 그대로다(paused는 틱 대상이 아니다)
    assert!(h.mgr.tick_schedules_at(at2 + 60 * MIN).is_empty());
    assert_eq!(h.job(s16.id).status, JobStatus::Paused);
    let json = h.jobs_json();
    let rec = json["jobs"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == serde_json::json!(s16.id.0))
        .unwrap()
        .clone();
    assert_eq!(rec["status"], serde_json::json!("paused"));
    assert_eq!(rec["scheduledAt"], serde_json::json!(at2));
}

/// AC-F7-02 "reconcile 같은 판정": 재시작 때 13분 지난 예약은 첫 틱에 시작, 16분 지난 예약은 열 때 바로 paused + 유지,
/// 아직 시각 전인 예약은 queued + 예약 그대로(DC-F7.6).
#[tokio::test(start_paused = true)]
async fn restart_applies_the_same_judgement() {
    let h = Harness::new(3);
    let now = now_secs();
    let future = enqueue_at(&h, "future", now + 2 * 3600);
    let late13 = enqueue_at(&h, "late13", now - 13 * MIN);
    let late16 = enqueue_at(&h, "late16", now - 16 * MIN);
    settle().await;
    assert!(h.fake.download_calls().is_empty());

    let m2 = h.reopen(3);
    let get = |id| m2.list().into_iter().find(|j| j.id == id).unwrap();
    assert_eq!(get(future.id).status, JobStatus::Queued);
    assert_eq!(get(future.id).scheduled_at, Some(now + 2 * 3600));
    // 유예 안은 열 때 건드리지 않고 첫 틱이 푼다(틱이 없는 명령줄이 시작하지 않게)
    assert_eq!(get(late13.id).status, JobStatus::Queued);
    assert_eq!(get(late13.id).scheduled_at, Some(now - 13 * MIN));
    assert_eq!(get(late16.id).status, JobStatus::Paused);
    assert_eq!(get(late16.id).scheduled_at, Some(now - 16 * MIN));

    let released = m2.tick_schedules_at(now + 30);
    assert_eq!(released, vec![late13.id]);
    until("13분 늦은 예약 시작", || {
        h.fake.download_calls().len() == 1
    })
    .await;
    assert_eq!(h.fake.download_calls()[0], h.output("late13"));
    assert_eq!(get(future.id).status, JobStatus::Queued);
    m2.flush();
}

/// F7-M2 리뷰 D3(DC-F7.7 "처음 관찰 때"): 열 때 유예 경계 안(늦음 = 정확히 15분)이던 예약은 첫 틱이 그 뒤 시각에
/// 와도(늦음 > 15분) 놓친 예약이 아니라 시작한다. 열 때 이미 유예를 넘은 예약은 열 때 paused, 열 때 시각 전이던 예약은
/// 첫 틱의 시각으로 판정한다(표시가 없다).
#[tokio::test(start_paused = true)]
async fn restart_keeps_the_first_observation_at_the_grace_edge() {
    let h = Harness::new(3);
    let base = now_secs();
    let grace = SCHEDULE_GRACE_MS / 1000;
    let edge = enqueue_at(&h, "edge", base + 3600);
    let over = enqueue_at(&h, "over", base + 3600 - 1);
    let later = enqueue_at(&h, "later", base + 3600 + grace + 1);
    settle().await;
    assert!(h.fake.download_calls().is_empty());

    // 연 순간: edge는 늦음 = 유예(Release), over는 유예 + 1초(Missed), later는 시각 전(Wait)
    let opened = base + 3600 + grace;
    let m2 = h.reopen_at(3, opened);
    let get = |id| m2.list().into_iter().find(|j| j.id == id).unwrap();
    assert_eq!(get(edge.id).status, JobStatus::Queued);
    assert_eq!(get(over.id).status, JobStatus::Paused);
    assert_eq!(get(later.id).status, JobStatus::Queued);

    // 첫 틱이 1초 늦게 와도(edge 늦음 = 유예 + 1초) 열 때 관찰대로 푼다. later는 그 틱의 시각으로 판정(늦음 0 → 시작)
    let released = m2.tick_schedules_at(opened + 1);
    assert_eq!(released, vec![edge.id, later.id]);
    assert_eq!(get(edge.id).scheduled_at, None);
    until("edge·later 시작", || h.fake.download_calls().len() == 2).await;
    assert_eq!(get(over.id).status, JobStatus::Paused);
    m2.flush();
}

/// 열 때 시각 전이던 예약은 표시가 없어, 첫 틱이 유예를 넘긴 뒤에 오면 그 시각대로 놓친 예약이다(표시가 판정을 넓히지 않는다).
#[tokio::test(start_paused = true)]
async fn restart_wait_then_late_first_tick_is_missed() {
    let h = Harness::new(1);
    let base = now_secs();
    let at = base + 3600;
    let s = enqueue_at(&h, "s", at);
    let m2 = h.reopen_at(1, at - 1);
    let grace = SCHEDULE_GRACE_MS / 1000;
    assert!(m2.tick_schedules_at(at + grace + 1).is_empty());
    let j = m2.list().into_iter().find(|j| j.id == s.id).unwrap();
    assert_eq!(j.status, JobStatus::Paused);
    assert_eq!(j.scheduled_at, Some(at));
    settle().await;
    assert!(h.fake.download_calls().is_empty());
    m2.flush();
}

/// AC-F7-05: [지금 받기] = 1 command로 예약을 지우고(`queued` 유지) 곧바로 `pump`. 예약 없는 작업·다른 상태는 그대로.
#[tokio::test(start_paused = true)]
async fn start_now_clears_the_schedule_and_starts() {
    let h = Harness::new(1);
    let at = now_secs() + 5 * 3600;
    let s = enqueue_at(&h, "s", at);
    settle().await;
    assert!(h.fake.download_calls().is_empty());
    h.mgr.start_scheduled_now(s.id).unwrap();
    until("즉시 시작", || h.fake.download_calls().len() == 1).await;
    assert_eq!(h.job(s.id).scheduled_at, None);
    let trace = h.rec.trace(s.id);
    assert_eq!(
        &trace[..3],
        ["added:queued", "status:queued", "status:running"],
        "{trace:?}"
    );
    // 다시 불러도(늦게 그려진 단추) 아무것도 하지 않는다
    h.mgr.start_scheduled_now(s.id).unwrap();
    assert_eq!(
        h.mgr
            .start_scheduled_now(chzzk_shell::JobId(999))
            .unwrap_err()
            .code,
        ErrorCode::JobNotFound
    );
}

/// [지금 받기]도 슬롯이 없으면 등록 순서로 기다린다(줄을 새치기하지 않는다, `queued` 유지).
#[tokio::test(start_paused = true)]
async fn start_now_without_a_slot_stays_queued() {
    let h = Harness::new(1);
    let gate = Arc::new(Notify::new());
    h.fake.script_for(
        h.output("a"),
        Script::new().bytes(1, None).hold(gate.clone()),
    );
    let a = h.enqueue("a");
    until("a 시작", || h.status(a.id) == JobStatus::Running).await;
    let s = enqueue_at(&h, "s", now_secs() + 3600);
    h.mgr.start_scheduled_now(s.id).unwrap();
    settle().await;
    assert_eq!(h.status(s.id), JobStatus::Queued);
    assert_eq!(h.job(s.id).scheduled_at, None);
    gate.notify_one();
    until("s 시작", || h.fake.download_calls().len() == 2).await;
}

/// 놓친 예약의 [이어받기]는 예약을 지우고 받는다(DC-F7.7). 사용자가 일시정지한 예약은 예약을 지운다(놓친 예약과 구별, app.md 190 ③).
#[tokio::test(start_paused = true)]
async fn resume_and_pause_clear_the_schedule() {
    let h = Harness::new(2);
    let at = now_secs() + MIN;
    let missed = enqueue_at(&h, "missed", at);
    h.mgr.tick_schedules_at(at + 20 * MIN);
    assert_eq!(h.status(missed.id), JobStatus::Paused);
    h.mgr.resume(missed.id, false).unwrap();
    until("이어받기 시작", || h.fake.download_calls().len() == 1).await;
    assert_eq!(h.job(missed.id).scheduled_at, None);

    let s = enqueue_at(&h, "s", now_secs() + 3600);
    h.mgr.pause(s.id).unwrap();
    let j = h.job(s.id);
    assert_eq!(j.status, JobStatus::Paused);
    assert_eq!(j.scheduled_at, None);
}

/// f6 판정 표(DC-F6.2·F7.13): 예약만 남음 → 발동 0, 예약 놓침 → paused로 0 → 발동 0. 실제 매니저 틱의 앞뒤 목록으로 본다.
#[tokio::test(start_paused = true)]
async fn after_action_ignores_scheduled_and_missed() {
    let h = Harness::new(1);
    let at = now_secs() + MIN;
    enqueue_at(&h, "s", at);
    let before = h.mgr.list();
    assert!(h.mgr.tick_schedules_at(at - 1).is_empty());
    let waiting = h.mgr.list();
    assert!(
        !should_fire(&views(&before), &views(&waiting)),
        "예약만 남음"
    );
    assert!(views(&waiting).iter().any(JobView::is_remaining));
    h.mgr.tick_schedules_at(at + 16 * MIN);
    let after = h.mgr.list();
    assert_eq!(after[0].status, JobStatus::Paused);
    assert!(
        !should_fire(&views(&waiting), &views(&after)),
        "예약 놓침 → paused"
    );
}

/// AC-F7-16 셸 몫(DC-F7.14): 예약이 풀려 시작할 때만 시작 판정을 한 번 다시 하고 그 뒤 받기(코어 `download`, 안에서 resolve
/// 한 번)를 한 번 부른다. 예약 없이 줄 선 작업은 enqueue 때 판정을 마쳐 다시 하지 않는다.
#[tokio::test(start_paused = true)]
async fn scheduled_start_rechecks_once() {
    let h = Harness::new(3);
    let n = Arc::new(AtomicUsize::new(0));
    h.mgr.set_start_check(counting_check(&n, None));
    let plain = h.enqueue("plain");
    until("보통 시작", || h.fake.download_calls().len() == 1).await;
    assert_eq!(n.load(Ordering::SeqCst), 0);

    let at = now_secs() + MIN;
    enqueue_at(&h, "s", at);
    h.mgr.tick_schedules_at(at);
    until("예약 시작", || h.fake.download_calls().len() == 2).await;
    assert_eq!(n.load(Ordering::SeqCst), 1);

    let now_job = enqueue_at(&h, "now", at + 3600);
    h.mgr.start_scheduled_now(now_job.id).unwrap();
    until("지금 받기 시작", || {
        h.fake.download_calls().len() == 3
    })
    .await;
    assert_eq!(n.load(Ordering::SeqCst), 2);
    settle().await;
    let _ = plain;
}

/// 판정이 방금 조회한 결과(`Resolved`)를 돌려주는 시작 판정.
fn prefetching_check(n: &Arc<AtomicUsize>) -> StartCheck {
    let n = n.clone();
    Arc::new(move |content: ContentRef| {
        n.fetch_add(1, Ordering::SeqCst);
        Box::pin(async move {
            Ok(Some(Resolved {
                thumbnail_url: None,
                content,
                meta: ContentMeta {
                    kind: ContentKind::Video,
                    title: "t".into(),
                    channel_name: "c".into(),
                    channel_id: Some("ch".into()),
                    live_open_date: None,
                    publish_date: None,
                    adult: false,
                    duration_secs: None,
                },
                source: Source::Progressive { reps: vec![] },
            }))
        })
    })
}

/// AC-F7-16 셸 몫(개정 18, app.md 구현 중 변경 192): 시작 판정이 조회한 결과를 돌려주면 같은 태스크가 그 결과를
/// `download_resolved`로 받기에 넘긴다(받기가 다시 조회하지 않는다). 판정이 결과를 주지 않으면(캐시 적중) 보통 `download`.
/// 결과는 `jobs.json`에 들어가지 않는다.
#[tokio::test(start_paused = true)]
async fn start_check_result_is_handed_to_the_download() {
    let h = Harness::new(2);
    let n = Arc::new(AtomicUsize::new(0));
    h.mgr.set_start_check(prefetching_check(&n));
    let at = now_secs() + MIN;
    enqueue_at(&h, "s", at);
    h.mgr.tick_schedules_at(at);
    until("예약 시작", || h.fake.download_calls().len() == 1).await;
    assert_eq!(n.load(Ordering::SeqCst), 1);
    assert_eq!(
        h.fake.prefetched_downloads(),
        vec![(h.output("s"), ContentRef::Video { video_no: 1 })]
    );
    // 예약 없이 줄 선 작업은 판정도 넘김도 없다
    h.enqueue("plain");
    until("보통 시작", || h.fake.download_calls().len() == 2).await;
    assert_eq!(h.fake.prefetched_downloads().len(), 1);
    assert_eq!(h.fake.resolve_count(), 0, "셸이 따로 조회했다");
    settle().await;

    // 캐시 적중(판정이 결과를 주지 않음): 보통 받기
    let h = Harness::new(1);
    h.mgr.set_start_check(counting_check(&n, None));
    let at = now_secs() + MIN;
    enqueue_at(&h, "hit", at);
    h.mgr.tick_schedules_at(at);
    until("예약 시작", || h.fake.download_calls().len() == 1).await;
    assert!(h.fake.prefetched_downloads().is_empty());
    settle().await;
}

/// 시작 판정이 거부하면(세션 만료 등) 받기를 부르지 않고 일반 실패 행이다(DC-F7.14).
#[tokio::test(start_paused = true)]
async fn rejected_start_check_fails_the_job() {
    let h = Harness::new(1);
    let n = Arc::new(AtomicUsize::new(0));
    h.mgr
        .set_start_check(counting_check(&n, Some(AppError::not_logged_in())));
    let at = now_secs() + MIN;
    let s = enqueue_at(&h, "s", at);
    h.mgr.tick_schedules_at(at);
    until("실패", || h.status(s.id) == JobStatus::Failed).await;
    assert_eq!(n.load(Ordering::SeqCst), 1);
    assert!(h.fake.download_calls().is_empty());
    assert_eq!(
        h.job(s.id).error.as_ref().unwrap().code,
        ErrorCode::NotLoggedIn
    );
    assert_eq!(h.job(s.id).scheduled_at, None);
}

/// 종료 중(`quit` 뒤)에는 틱이 아무것도 하지 않는다(풀린 예약이 시작되지 않게).
#[tokio::test(start_paused = true)]
async fn tick_does_nothing_while_quitting() {
    let h = Harness::new(1);
    let at = now_secs() + MIN;
    let s = enqueue_at(&h, "s", at);
    h.mgr.quit(std::time::Duration::from_secs(1)).await;
    assert!(h.mgr.tick_schedules_at(at + 20 * MIN).is_empty());
    assert_eq!(h.status(s.id), JobStatus::Queued);
    assert_eq!(h.job(s.id).scheduled_at, Some(at));
}

/// 창 닫기 확인의 예약 판(f7 DC-F7.8, AC-F7-14 셸 몫): 아직 시각이 오지 않은 `queued` 예약만 센다. 시각이 지나 다음 틱을 기다리는
/// 예약·풀린 예약(보통 대기)·놓친 예약(`paused`)·받는 중·지우는 중은 세지 않는다. 받는 중 수(`running_count`)와 따로 센다.
#[tokio::test(start_paused = true)]
async fn scheduled_count_counts_only_future_schedules() {
    let h = Harness::new(1);
    let gate = Arc::new(Notify::new());
    h.fake.script_for(
        h.output("a"),
        Script::new().bytes(1, None).hold(gate.clone()),
    );
    let now = now_secs();
    assert_eq!(h.mgr.scheduled_count_at(now), 0, "빈 목록");
    let a = h.enqueue("a");
    until("a 시작", || h.status(a.id) == JobStatus::Running).await;
    assert_eq!(h.mgr.scheduled_count_at(now), 0, "받는 중은 예약이 아니다");
    let s1 = enqueue_at(&h, "s1", now + 3 * 3600);
    let s2 = enqueue_at(&h, "s2", now + MIN);
    let missed = enqueue_at(&h, "missed", now + 2 * MIN);
    let _plain = h.enqueue("b");
    assert_eq!(h.mgr.scheduled_count_at(now), 3);
    assert_eq!(h.mgr.running_count(), 1, "예약은 받는 중 수에 들지 않는다");
    // 시각이 지난 예약(다음 틱 전)은 세지 않는다
    assert_eq!(h.mgr.scheduled_count_at(now + MIN), 2);
    // 풀린 예약(슬롯이 없어 보통 대기)은 세지 않는다
    assert_eq!(h.mgr.tick_schedules_at(now + MIN), vec![s2.id]);
    assert_eq!(h.status(s2.id), JobStatus::Queued);
    assert_eq!(h.mgr.scheduled_count_at(now), 2);
    // 놓친 예약(paused)은 세지 않는다
    h.mgr
        .tick_schedules_at(now + 2 * MIN + SCHEDULE_GRACE_MS / 1000 + 1);
    assert_eq!(h.status(missed.id), JobStatus::Paused);
    assert_eq!(h.mgr.scheduled_count_at(now), 1);
    // [지금 받기]로 예약을 지우면 0
    h.mgr.start_scheduled_now(s1.id).unwrap();
    assert_eq!(h.mgr.scheduled_count_at(now), 0);
    // 벽시계 판(`scheduled_count`)도 같은 규칙: 먼 예약 하나
    let _s3 = enqueue_at(&h, "s3", now_secs() + 3600);
    assert_eq!(h.mgr.scheduled_count(), 1);
    gate.notify_one();
}

/// 창 닫기 확인의 두 수는 한 잠금 안에서 함께 센다(F7-M4 리뷰 N1). 벽시계를 읽는 순간(받는 중 수를 센 뒤, 예약 수를 세기
/// 전)에 예약이 [지금 받기]로 시작하게 끼워, 따로 세면 (0, 0)이 나와 받는 중인 작업이 있는데 묻지 않고 닫는 경쟁을 결정적으로
/// 재현한다. 함께 세면 시작한 작업이 받는 중 1로 잡힌다.
#[tokio::test(start_paused = true)]
async fn close_counts_are_read_under_one_lock() {
    let h = Harness::new(1);
    let gate = Arc::new(Notify::new());
    h.fake.script(Script::new().hold(gate.clone()));
    let now = now_secs();
    let s = enqueue_at(&h, "s", now + 3 * 3600);
    // 첫 호출 때 한 번만 예약을 시작시킨다(매니저 복제는 꺼내 쓰고 버려 순환 참조를 남기지 않는다)
    let slot = Arc::new(std::sync::Mutex::new(Some(h.mgr.clone())));
    let hook = slot.clone();
    h.mgr.set_clock(Arc::new(move || {
        if let Some(m) = hook.lock().unwrap().take() {
            m.start_scheduled_now(s.id).unwrap();
        }
        now
    }));
    let c = h.mgr.close_counts();
    assert!(slot.lock().unwrap().is_none(), "벽시계를 읽지 않았다");
    assert_eq!(
        (c.running, c.scheduled),
        (1, 0),
        "예약이 시작된 작업을 어느 쪽으로도 세지 않았다"
    );
    gate.notify_one();
}

/// Codex 리뷰 medium 7: 생방송은 예약할 수 없다. 화면은 생방송 카드에서 예약을 숨기지만 어긋난 요청을 조용히 받지 않는다
/// (같은 함수의 채팅·오디오 가드와 같은 방어선). 거부하면 목록·`jobs.json`에 남지 않는다.
#[tokio::test(start_paused = true)]
async fn live_with_schedule_is_rejected() {
    let h = Harness::new(1);
    let req = EnqueueRequest {
        scheduled_at: Some(now_secs() + 3600),
        ..common::harness::live_request("l")
    };
    let e = h.mgr.enqueue(req, &h.defaults()).unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidInput);
    assert!(h.mgr.list().is_empty());
    settle().await;
    assert!(h.fake.download_calls().is_empty());
    // 예약 없는 생방송은 그대로 받는다
    let ok = h
        .mgr
        .enqueue(common::harness::live_request("l"), &h.defaults())
        .unwrap();
    assert_eq!(ok.scheduled_at, None);
}

/// 시작 판정·벽시계는 한 번만 넣는다(`App::open`이 한 번): 두 번째로 넣은 것은 무시되어 예약 시작은 첫 판정이 하고
/// 예약 수는 첫 벽시계로 센다.
#[tokio::test(start_paused = true)]
async fn second_start_check_and_clock_are_ignored() {
    let h = Harness::new(1);
    let first = Arc::new(AtomicUsize::new(0));
    let second = Arc::new(AtomicUsize::new(0));
    h.mgr.set_start_check(counting_check(&first, None));
    h.mgr.set_start_check(counting_check(
        &second,
        Some(AppError::invalid_input("쓰이면 안 된다")),
    ));
    let at = now_secs() + MIN;
    enqueue_at(&h, "s", at);
    // 첫 벽시계: 예약 시각 전 → 1, 두 번째(예약 시각 뒤 → 0)는 무시
    h.mgr.set_clock(Arc::new(move || at - 1));
    h.mgr.set_clock(Arc::new(move || at + 1));
    assert_eq!(h.mgr.scheduled_count(), 1);

    h.mgr.tick_schedules_at(at);
    until("예약 시작", || h.fake.download_calls().len() == 1).await;
    assert_eq!(first.load(Ordering::SeqCst), 1);
    assert_eq!(second.load(Ordering::SeqCst), 0);
}
