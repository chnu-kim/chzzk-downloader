//! '다 마치면' 실행 중 표지(issue #348, app.md 구현 중 변경 967): 실행 직전 재확인과 표지 세우기를 매니저 잠금 하나로
//! 묶고(`hold_for_power`), 표지가 선 동안 등록·재개·[지금 받기]·예약 풀림·채팅은 `queued`(채팅은 대기)로 보류되며,
//! 표지를 놓으면(앱이 남음) 시작하고 `keep`(끄기 성공)이면 시작하지 않는다.

mod common;

use std::sync::Arc;
use std::time::Duration;

use chzzk_core::chat::SubtitleFormat;
use chzzk_shell::after_action::{
    AfterAction, AfterActionEvent, AfterActionMachine, ClockRead, JobView,
};
use chzzk_shell::chat::ChatPhase;
use chzzk_shell::dto::{EnqueueRequest, JobDto, JobStatus, OnExisting};
use chzzk_shell::jobs::now_secs;
use chzzk_shell::power_action::{PowerCapabilities, PowerOp};
use common::fake::{ChatScript, Script};
use common::harness::{Harness, request, settle, until};
use tokio::sync::Notify;

fn views(list: &[JobDto]) -> Vec<JobView> {
    list.iter().map(JobView::from).collect()
}

/// 선택을 켜고 남은 일 하나가 끝나 발동한 뒤 30초를 다 세어 `Execute`까지 간 상태 기계.
fn machine_at_execute(h: &Harness, id: chzzk_shell::JobId) -> AfterActionMachine {
    let mut m = AfterActionMachine::new();
    let queued = JobView {
        id,
        status: JobStatus::Queued,
        chat: None,
    };
    m.set_choice(
        AfterAction::Sleep,
        PowerCapabilities::ALL_AVAILABLE,
        &[queued],
    )
    .unwrap();
    assert_eq!(
        m.observe(&views(&h.mgr.list())),
        Some(AfterActionEvent::Prepare(PowerOp::Sleep))
    );
    let t0 = ClockRead::now();
    assert_eq!(m.set_visible(true, t0), None);
    // 1초 틱으로 30초(한 번에 넘기면 잠에서 깸으로 본다)
    let at = |s: u64| ClockRead {
        wall: t0.wall + Duration::from_secs(s),
        mono: t0.mono + Duration::from_secs(s),
    };
    for s in 1..30 {
        assert_eq!(m.tick(at(s)), None);
    }
    assert_eq!(
        m.tick(at(30)),
        Some(AfterActionEvent::Execute(PowerOp::Sleep))
    );
    m
}

/// 재확인(표지 세우기) **뒤에** 등록이 끼는 순서: 재확인은 통과하고, 등록된 작업은 OS 요청까지 시작하지 않으며
/// (받는 중에 절전이 나가지 않는다), 앱이 남아 표지를 놓으면 그때 시작한다.
#[tokio::test(start_paused = true)]
async fn enqueue_after_recheck_waits_until_hold_released() {
    let h = Harness::new(1);
    let a = h.enqueue("a");
    until("a 완료", || h.status(a.id) == JobStatus::Completed).await;
    let mut m = machine_at_execute(&h, a.id);

    // 앱 execute와 같은 순서: 매니저 잠금 안에서 재확인 + 표지, 그 목록으로 상태 기계 재확인
    let (list, hold) = h.mgr.hold_for_power();
    let hold = hold.expect("남은 일이 없으면 표지를 세운다");
    assert!(h.mgr.power_held());
    assert_eq!(m.confirm_execute(&views(&list)), None, "그대로 실행");

    // 재확인 뒤 OS 요청 전에 등록이 끼었다
    let b = h.enqueue("b");
    assert_eq!(b.status, JobStatus::Queued);
    settle().await;
    assert_eq!(h.status(b.id), JobStatus::Queued, "표지 중에 시작했다");
    assert_eq!(h.fake.download_calls(), vec![h.output("a")]);

    // 절전에서 깨어 앱이 남는다: 표지를 놓으면 보류한 작업을 시작한다
    drop(hold);
    assert!(!h.mgr.power_held());
    until("b 완료", || h.status(b.id) == JobStatus::Completed).await;
    assert_eq!(h.fake.download_calls(), vec![h.output("a"), h.output("b")]);
    assert_eq!(m.execution_done(true), None);
}

/// 남은 일이 있으면 표지를 세우지 않고 지금 목록을 돌려준다(상태 기계가 그 목록으로 자동 중지한다).
#[tokio::test(start_paused = true)]
async fn remaining_work_refuses_hold() {
    let h = Harness::new(1);
    let gate = Arc::new(Notify::new());
    h.fake.script_for(
        h.output("a"),
        Script::new().bytes(1, None).hold(gate.clone()),
    );
    let a = h.enqueue("a");
    until("a 받는 중", || h.status(a.id) == JobStatus::Running).await;

    let (list, hold) = h.mgr.hold_for_power();
    assert!(hold.is_none());
    assert!(!h.mgr.power_held());
    assert_eq!(views(&list).len(), 1);
    assert!(views(&list)[0].is_remaining());

    // 표지가 없으니 등록은 보통대로 줄 선다(슬롯이 비면 시작)
    let b = h.enqueue("b");
    gate.notify_one();
    until("b 완료", || h.status(b.id) == JobStatus::Completed).await;
}

/// 끄기 요청이 받아들여져 앱이 끝나는 길(`keep`): 표지를 놓지 않아 보류한 작업은 시작하지 않는다.
#[tokio::test(start_paused = true)]
async fn kept_hold_never_starts_held_work() {
    let h = Harness::new(1);
    let (_, hold) = h.mgr.hold_for_power();
    hold.expect("빈 목록이면 표지를 세운다").keep();
    assert!(h.mgr.power_held());
    let b = h.enqueue("b");
    settle().await;
    assert_eq!(h.status(b.id), JobStatus::Queued);
    assert!(h.fake.download_calls().is_empty());
}

/// 재개·[지금 받기]·예약 풀림도 표지 중에는 `queued`로 보류되고, 표지를 놓으면 줄 순서대로 시작한다.
#[tokio::test(start_paused = true)]
async fn resume_and_schedules_are_held_too() {
    let h = Harness::new(3);
    // 일시정지한 작업(남은 일 아님)
    h.fake
        .script_for(h.output("p"), Script::new().wait_cancel());
    let p = h.enqueue("p");
    until("p 받는 중", || h.status(p.id) == JobStatus::Running).await;
    h.mgr.pause(p.id).unwrap();
    until("p 일시정지", || h.status(p.id) == JobStatus::Paused).await;
    h.fake.script_for(h.output("p"), Script::new());

    let (_, hold) = h.mgr.hold_for_power();
    let hold = hold.expect("일시정지는 남은 일이 아니다");
    let calls = h.fake.download_calls().len();

    h.mgr.resume(p.id, false).unwrap();
    let at = now_secs() + 3600;
    let sched = |name: &str| EnqueueRequest {
        scheduled_at: Some(at),
        ..request(name)
    };
    let s1 = h.mgr.enqueue(sched("s1"), &h.defaults()).unwrap();
    let s2 = h.mgr.enqueue(sched("s2"), &h.defaults()).unwrap();
    h.mgr.start_scheduled_now(s1.id).unwrap();
    assert_eq!(h.mgr.tick_schedules_at(at), vec![s2.id]);
    settle().await;
    for id in [p.id, s1.id, s2.id] {
        assert_eq!(h.status(id), JobStatus::Queued, "{id:?}");
        assert_eq!(h.job(id).scheduled_at, None, "{id:?}");
    }
    assert_eq!(h.fake.download_calls().len(), calls, "표지 중에 시작했다");

    drop(hold);
    for id in [p.id, s1.id, s2.id] {
        until("완료", || h.status(id) == JobStatus::Completed).await;
    }
}

/// 채팅만 받기도 표지 중에는 대기로 남고, 표지를 놓으면 받는다.
#[tokio::test(start_paused = true)]
async fn chat_waits_while_held() {
    let h = Harness::new(1);
    let id = h.enqueue("a").id;
    until("완료", || h.status(id) == JobStatus::Completed).await;
    let video = h.output("a");
    std::fs::create_dir_all(video.parent().unwrap()).unwrap();
    std::fs::write(&video, b"mp4").unwrap();
    h.fake
        .chat_for(h.output("a"), ChatScript::new().progress(1_000, 5));

    let (_, hold) = h.mgr.hold_for_power();
    let hold = hold.expect("끝난 작업뿐이면 표지를 세운다");
    h.mgr
        .start_chat(id, false, OnExisting::Skip, SubtitleFormat::Ass, |_| {
            Ok(None)
        })
        .unwrap();
    settle().await;
    assert_eq!(h.job(id).chat.map(|c| c.phase), Some(ChatPhase::Waiting));
    assert!(h.fake.chat_requests().is_empty(), "표지 중에 채팅을 받았다");

    drop(hold);
    until("채팅 완료", || {
        h.job(id).chat.map(|c| c.phase) == Some(ChatPhase::Completed)
    })
    .await;
    assert_eq!(h.fake.chat_requests().len(), 1);
}
