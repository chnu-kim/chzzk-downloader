//! 모두 받은 뒤 동작의 발동 판정·카운트다운 상태 기계(UI 개편 기능 F6-M2).
//! 받아들임 기준 AC-F6-03(발동 표 전 행)·04(틱 반복에 발동 1회, 상태 기계 몫)·05(상태 전이·재시작 뒤 기본값·설정 키 0)·
//! 06(가짜 시계)·07(잠에서 깸)·08(카운트다운 중 enqueue, 셸 몫).

use std::time::{Duration, Instant, SystemTime};

use chzzk_core::ClientConfig;
use chzzk_shell::JobId;
use chzzk_shell::after_action::{
    AfterAction, AfterActionEvent, AfterActionMachine, ClockRead, CloseReason, CountdownView,
    JobView, SHUTDOWN_COUNTDOWN_SECS, SetChoiceError, WAKE_JUMP_THRESHOLD_SECS, should_fire,
    woke_up,
};
use chzzk_shell::chat::ChatPhase;
use chzzk_shell::dto::JobStatus;
use chzzk_shell::power_action::{Availability, PowerCapabilities, PowerOp, UnavailableReason};
use chzzk_shell::services::{AppPaths, SettingsService};
use tempfile::TempDir;

use JobStatus::*;

fn job(id: u64, status: JobStatus) -> JobView {
    JobView {
        id: JobId(id),
        status,
        chat: None,
    }
}

fn chat_job(id: u64, status: JobStatus, chat: ChatPhase) -> JobView {
    JobView {
        id: JobId(id),
        status,
        chat: Some(chat),
    }
}

// ---------------------------------------------------------------------------
// 가짜 시계
// ---------------------------------------------------------------------------

/// 벽시계와 단조 시계를 따로 움직이는 가짜 시계.
struct FakeClock {
    base_wall: SystemTime,
    base_mono: Instant,
    wall: Duration,
    mono: Duration,
}

impl FakeClock {
    fn new() -> Self {
        FakeClock {
            base_wall: SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000),
            base_mono: Instant::now(),
            wall: Duration::ZERO,
            mono: Duration::ZERO,
        }
    }
    fn read(&self) -> ClockRead {
        ClockRead {
            wall: self.base_wall + self.wall,
            mono: self.base_mono + self.mono,
        }
    }
    /// 두 시계를 함께 `ms`만큼
    fn advance_ms(&mut self, ms: u64) -> ClockRead {
        self.wall += Duration::from_millis(ms);
        self.mono += Duration::from_millis(ms);
        self.read()
    }
    fn advance(&mut self, secs: u64) -> ClockRead {
        self.advance_ms(secs * 1000)
    }
}

const ALL: PowerCapabilities = PowerCapabilities::ALL_AVAILABLE;

/// 선택을 켜고 작업 하나가 돌다가 끝나 발동한 기계.
fn fired(op: AfterAction) -> AfterActionMachine {
    let mut m = AfterActionMachine::new();
    m.set_choice(op, ALL, &[]).unwrap();
    assert_eq!(m.observe(&[job(1, Running)]), None);
    let ev = m.observe(&[job(1, Completed)]);
    assert_eq!(ev, Some(AfterActionEvent::Prepare(op.op().unwrap())));
    m
}

/// 발동하고 D9가 보여 셈을 시작한 기계.
fn counting(op: AfterAction, clock: &FakeClock) -> AfterActionMachine {
    let mut m = fired(op);
    assert_eq!(m.set_visible(true, clock.read()), None);
    m
}

/// 1초 틱을 `n`번. 나온 사건을 모은다.
fn tick_secs(m: &mut AfterActionMachine, clock: &mut FakeClock, n: u64) -> Vec<AfterActionEvent> {
    (0..n).filter_map(|_| m.tick(clock.advance(1))).collect()
}

// ---------------------------------------------------------------------------
// AC-F6-03 발동 표(DC-F6.2·F6.15·F7.13)
// ---------------------------------------------------------------------------

#[test]
fn remaining_definition_table() {
    // (상태, 채팅, 남은 일인가)
    let rows: &[(JobStatus, Option<ChatPhase>, bool)] = &[
        (Queued, None, true),
        (Running, None, true), // 연결 대기·생방송 녹화도 running이다
        (Pausing, None, true),
        (Paused, None, false),
        (Interrupted, None, false),
        (Completed, None, false),
        (Skipped, None, false),
        (Failed, None, false),
        (Completed, Some(ChatPhase::Waiting), true), // 영상 뒤 기다리는 채팅
        (Completed, Some(ChatPhase::Running), true), // 받는 중 채팅
        (Completed, Some(ChatPhase::Paused), false),
        (Completed, Some(ChatPhase::Interrupted), false),
        (Completed, Some(ChatPhase::Completed), false),
        (Completed, Some(ChatPhase::Conflict), false),
        (Completed, Some(ChatPhase::Failed), false),
        (Paused, Some(ChatPhase::Waiting), false), // 영상이 멈췄으면 영상 상태가 정한다
        (Failed, Some(ChatPhase::Waiting), false),
        (Running, Some(ChatPhase::Waiting), true),
    ];
    for &(status, chat, want) in rows {
        let v = JobView {
            id: JobId(1),
            status,
            chat,
        };
        assert_eq!(v.is_remaining(), want, "{status:?} {chat:?}");
    }
}

#[test]
fn fire_table() {
    struct Row {
        name: &'static str,
        before: Vec<JobView>,
        after: Vec<JobView>,
        fire: bool,
    }
    let rows = vec![
        Row {
            name: "마지막 작업 completed",
            before: vec![job(1, Running)],
            after: vec![job(1, Completed)],
            fire: true,
        },
        Row {
            name: "마지막 작업 skipped",
            before: vec![job(1, Running)],
            after: vec![job(1, Skipped)],
            fire: true,
        },
        Row {
            name: "실패만 남아도 발동",
            before: vec![job(1, Running), job(2, Failed)],
            after: vec![job(1, Failed), job(2, Failed)],
            fire: true,
        },
        Row {
            name: "failed만(마지막이 실패로 끝남)",
            before: vec![job(1, Running)],
            after: vec![job(1, Failed)],
            fire: true,
        },
        Row {
            name: "사용자 일시정지로 0",
            before: vec![job(1, Pausing)],
            after: vec![job(1, Paused)],
            fire: false,
        },
        Row {
            name: "취소·지우기로 0(목록에서 사라짐)",
            before: vec![job(1, Running)],
            after: vec![],
            fire: false,
        },
        Row {
            name: "예약 놓침 → paused로 0",
            before: vec![job(1, Queued)],
            after: vec![job(1, Paused)],
            fire: false,
        },
        Row {
            name: "앱 종료로 interrupted",
            before: vec![job(1, Running)],
            after: vec![job(1, Interrupted)],
            fire: false,
        },
        Row {
            name: "혼합 틱: 하나는 완료, 하나는 사용자 일시정지",
            before: vec![job(1, Running), job(2, Running)],
            after: vec![job(1, Completed), job(2, Paused)],
            fire: false,
        },
        Row {
            name: "혼합 틱: 하나는 완료, 하나는 지움",
            before: vec![job(1, Running), job(2, Queued)],
            after: vec![job(1, Completed)],
            fire: false,
        },
        Row {
            name: "빈 대기열(가장자리 없음)",
            before: vec![],
            after: vec![],
            fire: false,
        },
        Row {
            name: "끝난 작업만 있는 목록(가장자리 없음)",
            before: vec![job(1, Completed), job(2, Paused)],
            after: vec![job(1, Completed), job(2, Paused)],
            fire: false,
        },
        Row {
            name: "생방송 녹화만 남음(running)",
            before: vec![job(1, Running), job(2, Running)],
            after: vec![job(1, Completed), job(2, Running)],
            fire: false,
        },
        Row {
            name: "생방송 completed(방송 종료·[녹화 마치기] 뒤 마무리 완료)",
            before: vec![job(1, Running)],
            after: vec![job(1, Completed)],
            fire: true,
        },
        Row {
            name: "채팅만 남음(영상 완료 뒤 받는 중)",
            before: vec![job(1, Running)],
            after: vec![chat_job(1, Completed, ChatPhase::Running)],
            fire: false,
        },
        Row {
            name: "채팅이 끝남",
            before: vec![chat_job(1, Completed, ChatPhase::Running)],
            after: vec![chat_job(1, Completed, ChatPhase::Completed)],
            fire: true,
        },
        Row {
            name: "채팅이 이름 충돌로 끝남",
            before: vec![chat_job(1, Completed, ChatPhase::Running)],
            after: vec![chat_job(1, Completed, ChatPhase::Conflict)],
            fire: true,
        },
        Row {
            name: "채팅 실패",
            before: vec![chat_job(1, Completed, ChatPhase::Running)],
            after: vec![chat_job(1, Completed, ChatPhase::Failed)],
            fire: true,
        },
        Row {
            name: "채팅 일시정지(사용자)",
            before: vec![chat_job(1, Completed, ChatPhase::Running)],
            after: vec![chat_job(1, Completed, ChatPhase::Paused)],
            fire: false,
        },
        Row {
            name: "예약만 남음(queued)",
            before: vec![job(1, Running), job(2, Queued)],
            after: vec![job(1, Completed), job(2, Queued)],
            fire: false,
        },
        Row {
            name: "paused만 남은 목록에서 마지막 running 완료",
            before: vec![job(1, Running), job(2, Paused)],
            after: vec![job(1, Completed), job(2, Paused)],
            fire: true,
        },
        // Codex 리뷰 medium 4: 등록과 끝남이 1초 틱 사이에 모두 지나가 앞 틱에 없던 작업. 등록은 늘 queued로 들어오므로
        // 앞 틱의 남은 일로 친다
        Row {
            name: "틱 사이에 등록되어 완료된 새 작업",
            before: vec![],
            after: vec![job(1, Completed)],
            fire: true,
        },
        Row {
            name: "틱 사이에 등록되어 실패한 새 작업(끝난 작업 옆)",
            before: vec![job(1, Completed)],
            after: vec![job(1, Completed), job(2, Failed)],
            fire: true,
        },
        Row {
            name: "틱 사이에 등록되어 일시정지된 새 작업",
            before: vec![],
            after: vec![job(1, Paused)],
            fire: false,
        },
        Row {
            name: "틱 사이에 등록되어 완료된 새 작업 + 사용자 일시정지",
            before: vec![job(1, Running)],
            after: vec![job(1, Paused), job(2, Completed)],
            fire: false,
        },
    ];
    for r in &rows {
        assert_eq!(should_fire(&r.before, &r.after), r.fire, "{}", r.name);
    }
}

#[test]
fn choice_nothing_never_fires() {
    let mut m = AfterActionMachine::new();
    assert_eq!(m.choice(), AfterAction::Nothing);
    m.observe(&[job(1, Running)]);
    assert_eq!(m.observe(&[job(1, Completed)]), None);
    assert_eq!(m.view(), CountdownView::Idle);
}

#[test]
fn turning_on_with_empty_queue_does_not_fire() {
    let mut m = AfterActionMachine::new();
    m.observe(&[job(1, Completed)]);
    m.set_choice(AfterAction::ShutDown, ALL, &[job(1, Completed)])
        .unwrap();
    for _ in 0..5 {
        assert_eq!(m.observe(&[job(1, Completed)]), None);
    }
    assert_eq!(m.view(), CountdownView::Idle);
}

#[test]
fn turning_on_while_running_fires_on_completion() {
    let mut m = AfterActionMachine::new();
    m.observe(&[job(1, Running)]);
    // 켠 순간 작업이 아직 돈다 → 그 뒤의 끝남은 "켜진 동안"의 가장자리
    m.set_choice(AfterAction::Sleep, ALL, &[job(1, Running)])
        .unwrap();
    assert_eq!(
        m.observe(&[job(1, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::Sleep))
    );
}

#[test]
fn turning_on_after_unobserved_completion_does_not_fire() {
    // 리뷰 결함 1: 틱 k에 돌던 작업이 틱 사이에 끝났고(화면에는 남은 일 0), 그다음 사용자가 켰다.
    // 가장자리는 선택이 꺼져 있을 때 생겼으므로 "빈 대기열에서 선택을 켬 → 0"
    let mut m = AfterActionMachine::new();
    assert_eq!(m.observe(&[job(1, Running)]), None);
    m.set_choice(AfterAction::ShutDown, ALL, &[job(1, Completed)])
        .unwrap();
    for _ in 0..5 {
        assert_eq!(m.observe(&[job(1, Completed)]), None);
    }
    assert_eq!(m.view(), CountdownView::Idle);
    assert_eq!(m.choice(), AfterAction::ShutDown, "선택은 유지");
    // 다음 가장자리에서는 발동한다
    assert_eq!(m.observe(&[job(1, Completed), job(2, Running)]), None);
    assert_eq!(
        m.observe(&[job(1, Completed), job(2, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::ShutDown))
    );
}

#[test]
fn switching_between_on_choices_keeps_edge() {
    // 절전 → 끄기처럼 켜진 채 바꾸면 선택은 내내 켜져 있었다: 틱 사이의 끝남도 발동
    let mut m = AfterActionMachine::new();
    m.set_choice(AfterAction::Sleep, ALL, &[]).unwrap();
    assert_eq!(m.observe(&[job(1, Running)]), None);
    m.set_choice(AfterAction::ShutDown, ALL, &[job(1, Completed)])
        .unwrap();
    assert_eq!(
        m.observe(&[job(1, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::ShutDown))
    );
}

#[test]
fn turning_off_and_on_again_rebases() {
    // 끄고 다시 켜면 다시 켠 순간이 기준점이다
    let mut m = AfterActionMachine::new();
    m.set_choice(AfterAction::Sleep, ALL, &[]).unwrap();
    assert_eq!(m.observe(&[job(1, Running)]), None);
    m.set_choice(AfterAction::Nothing, ALL, &[job(1, Running)])
        .unwrap();
    m.set_choice(AfterAction::Sleep, ALL, &[job(1, Completed)])
        .unwrap();
    assert_eq!(m.observe(&[job(1, Completed)]), None);
}

// ---------------------------------------------------------------------------
// AC-F6-04 틱 반복에 발동 1회
// ---------------------------------------------------------------------------

#[test]
fn repeated_ticks_fire_once() {
    let mut m = AfterActionMachine::new();
    m.set_choice(AfterAction::ShutDown, ALL, &[]).unwrap();
    let mut prepares = 0;
    let lists: Vec<Vec<JobView>> = std::iter::repeat_n(vec![job(1, Running)], 3)
        .chain(std::iter::repeat_n(vec![job(1, Completed)], 60))
        .collect();
    for l in &lists {
        if let Some(AfterActionEvent::Prepare(_)) = m.observe(l) {
            prepares += 1;
        }
    }
    assert_eq!(prepares, 1);
    // 취소 뒤에도 같은 목록이 계속 와도 다시 발동하지 않는다
    m.cancel();
    m.set_choice(AfterAction::ShutDown, ALL, &[job(1, Completed)])
        .unwrap();
    for _ in 0..10 {
        assert_eq!(m.observe(&[job(1, Completed)]), None);
    }
}

// ---------------------------------------------------------------------------
// AC-F6-05 상태 전이 4경로·재시작 뒤 기본값·설정 키 0(DC-F6.3)
// ---------------------------------------------------------------------------

#[test]
fn execute_resets_choice_both_outcomes() {
    for ok in [true, false] {
        let mut c = FakeClock::new();
        let mut m = counting(AfterAction::ShutDown, &c);
        let evs = tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS);
        assert_eq!(evs, vec![AfterActionEvent::Execute(PowerOp::ShutDown)]);
        assert_eq!(m.view(), CountdownView::Executing(PowerOp::ShutDown));
        let done = m.execution_done(ok);
        if ok {
            assert_eq!(done, None);
        } else {
            assert_eq!(
                done,
                Some(AfterActionEvent::ExecutionFailed(PowerOp::ShutDown))
            );
        }
        assert_eq!(m.choice(), AfterAction::Nothing, "ok={ok}");
        assert_eq!(m.view(), CountdownView::Idle);
    }
}

#[test]
fn cancel_resets_choice_and_runs_nothing() {
    // [취소]·Enter·Esc는 같은 command(`cancel`)다. 준비 중(아직 안 보임)·셈 중 모두
    let c = FakeClock::new();
    for visible in [false, true] {
        let mut m = if visible {
            counting(AfterAction::Sleep, &c)
        } else {
            fired(AfterAction::Sleep)
        };
        assert_eq!(
            m.cancel(),
            Some(AfterActionEvent::Closed(CloseReason::Cancelled))
        );
        assert_eq!(m.choice(), AfterAction::Nothing);
        assert_eq!(m.view(), CountdownView::Idle);
        let mut c2 = FakeClock::new();
        assert!(tick_secs(&mut m, &mut c2, 60).is_empty(), "취소 뒤 실행 0");
    }
}

/// 로그인이 풀리면(F6-M3 리뷰 D1): 준비·셈 중은 [취소]처럼 닫고, 대기 중이어도 선택을 되돌려 로그인 화면 뒤에서
/// 발동·실행하지 않는다. 실행 중이면 손대지 않는다
#[test]
fn signed_out_closes_and_disarms() {
    let c = FakeClock::new();
    for visible in [false, true] {
        let mut m = if visible {
            counting(AfterAction::ShutDown, &c)
        } else {
            fired(AfterAction::ShutDown)
        };
        assert_eq!(
            m.signed_out(),
            Some(AfterActionEvent::Closed(CloseReason::Cancelled))
        );
        assert_eq!(m.choice(), AfterAction::Nothing);
        assert_eq!(m.view(), CountdownView::Idle);
        let mut c2 = FakeClock::new();
        assert!(tick_secs(&mut m, &mut c2, 60).is_empty(), "닫힌 뒤 실행 0");
    }
    // 대기 중(발동 전): 사건 없이 선택만 되돌린다 → 그 뒤 끝남으로 발동하지 않는다
    let mut m = AfterActionMachine::new();
    m.set_choice(AfterAction::Sleep, ALL, &[job(1, Running)])
        .unwrap();
    assert_eq!(m.signed_out(), None);
    assert_eq!(m.choice(), AfterAction::Nothing);
    assert_eq!(m.observe(&[job(1, Completed)]), None);
    // 실행 중: 그대로(결과는 execution_done이 받는다)
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS);
    assert_eq!(m.signed_out(), None);
    assert_eq!(m.view(), CountdownView::Executing(PowerOp::ShutDown));
}

#[test]
fn extend_keeps_choice() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    tick_secs(&mut m, &mut c, 10);
    assert_eq!(m.extend(c.read()), None);
    assert_eq!(m.choice(), AfterAction::ShutDown);
    assert_eq!(
        m.view(),
        CountdownView::Counting {
            op: PowerOp::ShutDown,
            remaining_secs: SHUTDOWN_COUNTDOWN_SECS,
            visible: true
        }
    );
}

#[test]
fn auto_stop_keeps_choice_and_refires_on_next_edge() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::Sleep, &c);
    tick_secs(&mut m, &mut c, 5);
    // 카운트다운 중 새 받기(AC-F6-08)
    assert_eq!(
        m.observe(&[job(1, Completed), job(2, Queued)]),
        Some(AfterActionEvent::Closed(CloseReason::AutoStopped))
    );
    assert_eq!(m.choice(), AfterAction::Sleep);
    assert_eq!(m.view(), CountdownView::Idle);
    assert!(tick_secs(&mut m, &mut c, 60).is_empty(), "닫힌 뒤 실행 0");
    // 새 작업이 끝나면 다시 발동한다
    m.observe(&[job(1, Completed), job(2, Running)]);
    assert_eq!(
        m.observe(&[job(1, Completed), job(2, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::Sleep))
    );
}

#[test]
fn auto_stop_while_pending_too() {
    // D9가 아직 보이기 전(다른 모달 뒤)에 재시도로 남은 일이 생겨도 닫힌다
    let mut m = fired(AfterAction::ShutDown);
    assert_eq!(
        m.observe(&[job(1, Queued)]),
        Some(AfterActionEvent::Closed(CloseReason::AutoStopped))
    );
    assert_eq!(m.choice(), AfterAction::ShutDown);
}

#[test]
fn new_machine_is_default_nothing() {
    // 앱 재시작 = 새 기계: 저장하지 않으므로 늘 아무것도 안 함
    let mut m = AfterActionMachine::new();
    m.set_choice(AfterAction::ShutDown, ALL, &[]).unwrap();
    drop(m);
    let m = AfterActionMachine::default();
    assert_eq!(m.choice(), AfterAction::Nothing);
    assert_eq!(m.view(), CountdownView::Idle);
}

#[test]
fn settings_snapshot_has_no_after_action_key() {
    let t = TempDir::new().unwrap();
    let paths = AppPaths::new(
        t.path().join("config"),
        t.path().join("data"),
        t.path().join("log"),
        None,
        None,
        None,
    );
    let svc = SettingsService::open(&paths, ClientConfig::default(), None).unwrap();
    let json = serde_json::to_value(svc.get()).unwrap();
    let keys: std::collections::BTreeSet<&str> = json
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    // 키 집합 전체를 고정한다(리뷰 결함 3): 이름과 무관하게 새 키가 생기면 실패한다.
    // 다른 기능이 설정 키를 더하면 여기에 더하되, 끝난 뒤 동작(선택·카운트다운) 키가 아닌지 확인한다(DC-F6.3).
    let want: std::collections::BTreeSet<&str> = [
        "downloadFolder",
        "effectiveDownloadFolder",
        "useNaverCookies",
        "naverCookiesSaved",
        "lastQualityLabel",
        // 처음 안내(카드에 답했는가·닉네임 말풍선을 봤는가)
        "guide",
        "guideTipSeen",
        "segmentConcurrency",
        "maxParallelDownloads",
        "autoResumeInterrupted",
        "importedFrom",
        "textScale",
        "theme",
        "keepAwake",
        "embedMetadata",
        "saveChat",
        "chatSubtitle",
        "fileNameTemplate",
        "totalRateLimit",
        "jobRateLimit",
        "notifyCompleted",
        "notifyProblems",
        "askDownloadFolder",
        "lastAskFolder",
        "rateWindow",
    ]
    .into_iter()
    .collect();
    assert_eq!(
        keys, want,
        "설정 스냅샷 키가 바뀌었다(끝난 뒤 동작 키 0, DC-F6.3)"
    );
}

// ---------------------------------------------------------------------------
// AC-F6-01·02(셸 몫) 고를 수 없는 항목·카운트다운 중 변경
// ---------------------------------------------------------------------------

#[test]
fn set_choice_rejects_unavailable_and_busy() {
    let mac = PowerCapabilities {
        sleep: Availability::Unavailable(UnavailableReason::NotVerified),
        shut_down: Availability::Unavailable(UnavailableReason::NotVerified),
    };
    let mut m = AfterActionMachine::new();
    assert_eq!(
        m.set_choice(AfterAction::Sleep, mac, &[]),
        Err(SetChoiceError::Unavailable(UnavailableReason::NotVerified))
    );
    assert_eq!(
        m.set_choice(AfterAction::ShutDown, mac, &[]),
        Err(SetChoiceError::Unavailable(UnavailableReason::NotVerified))
    );
    assert_eq!(m.set_choice(AfterAction::Nothing, mac, &[]), Ok(()));
    assert_eq!(m.choice(), AfterAction::Nothing);

    let mut m = fired(AfterAction::ShutDown);
    assert_eq!(
        m.set_choice(AfterAction::Nothing, ALL, &[]),
        Err(SetChoiceError::Busy)
    );
    assert_eq!(m.choice(), AfterAction::ShutDown);
}

// ---------------------------------------------------------------------------
// AC-F6-06 가짜 시계(DC-F6.5·F6.6)
// ---------------------------------------------------------------------------

#[test]
fn thirty_second_boundary() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    assert_eq!(
        tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS - 1),
        vec![]
    );
    assert_eq!(
        m.view(),
        CountdownView::Counting {
            op: PowerOp::ShutDown,
            remaining_secs: 1,
            visible: true
        }
    );
    // 29.999초에는 아직
    assert_eq!(m.tick(c.advance_ms(999)), None);
    assert_eq!(
        m.tick(c.advance_ms(1)),
        Some(AfterActionEvent::Execute(PowerOp::ShutDown))
    );
    // 실행 요청은 한 번뿐
    assert!(tick_secs(&mut m, &mut c, 10).is_empty());
}

#[test]
fn remaining_secs_counts_down_by_ceiling() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::Sleep, &c);
    let mut seen = vec![];
    for _ in 0..SHUTDOWN_COUNTDOWN_SECS - 1 {
        m.tick(c.advance(1));
        if let CountdownView::Counting { remaining_secs, .. } = m.view() {
            seen.push(remaining_secs);
        }
    }
    let want: Vec<u64> = (1..SHUTDOWN_COUNTDOWN_SECS).rev().collect();
    assert_eq!(seen, want);
}

#[test]
fn extend_eleven_times() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    for _ in 0..11 {
        assert!(tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS - 1).is_empty());
        assert_eq!(m.extend(c.read()), None);
        assert_eq!(
            m.view(),
            CountdownView::Counting {
                op: PowerOp::ShutDown,
                remaining_secs: SHUTDOWN_COUNTDOWN_SECS,
                visible: true
            }
        );
    }
    assert_eq!(m.choice(), AfterAction::ShutDown);
    // 마지막 연장 뒤 다시 30초가 차야 실행
    assert!(tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS - 1).is_empty());
    assert_eq!(
        m.tick(c.advance(1)),
        Some(AfterActionEvent::Execute(PowerOp::ShutDown))
    );
}

#[test]
fn extend_outside_counting_is_noop() {
    let c = FakeClock::new();
    let mut m = AfterActionMachine::new();
    assert_eq!(m.extend(c.read()), None);
    let mut m = fired(AfterAction::Sleep);
    assert_eq!(m.extend(c.read()), None, "보이기 전에는 [연장]이 없다");
    assert_eq!(m.view(), CountdownView::Pending(PowerOp::Sleep));
}

#[test]
fn extend_after_wake_closes_before_first_tick() {
    // 리뷰 결함 2: 깬 뒤 1초 틱보다 [연장]이 먼저 와도 깸으로 닫힌다(DC-F6.14)
    for wall_only in [true, false] {
        let mut c = FakeClock::new();
        let mut m = counting(AfterAction::ShutDown, &c);
        tick_secs(&mut m, &mut c, 5);
        if wall_only {
            c.wall += Duration::from_secs(3600);
        } else {
            c.advance(3600);
        }
        assert_eq!(
            m.extend(c.advance(1)),
            Some(AfterActionEvent::Closed(CloseReason::WokeUp))
        );
        assert_eq!(m.choice(), AfterAction::Nothing);
        assert_eq!(m.view(), CountdownView::Idle);
        assert!(tick_secs(&mut m, &mut c, 60).is_empty(), "실행 0");
    }
}

#[test]
fn extend_past_limit_before_tick_extends_not_executes() {
    // 틱이 30초째를 처리하기 전에 [연장]이 오면 되돌린다(실행 0)
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::Sleep, &c);
    assert!(tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS - 1).is_empty());
    assert_eq!(m.extend(c.advance(1)), None);
    assert_eq!(
        m.view(),
        CountdownView::Counting {
            op: PowerOp::Sleep,
            remaining_secs: SHUTDOWN_COUNTDOWN_SECS,
            visible: true
        }
    );
}

#[test]
fn never_visible_never_executes() {
    // 프런트가 열림을 확인하지 않으면(또는 다른 모달 뒤 대기열에 계속 있으면) 실행 0
    let mut c = FakeClock::new();
    let mut m = fired(AfterAction::ShutDown);
    assert!(tick_secs(&mut m, &mut c, 600).is_empty());
    assert_eq!(m.view(), CountdownView::Pending(PowerOp::ShutDown));
    // 보이지 않음 보고도 셈을 시작하지 않는다
    assert_eq!(m.set_visible(false, c.read()), None);
    assert!(tick_secs(&mut m, &mut c, 60).is_empty());
}

#[test]
fn counts_only_visible_time() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    assert!(tick_secs(&mut m, &mut c, 10).is_empty());
    // 다른 모달이 앞에 와 가려진다(대기열)
    c.advance_ms(400);
    assert_eq!(m.set_visible(false, c.read()), None);
    assert!(
        tick_secs(&mut m, &mut c, 120).is_empty(),
        "가려진 동안 실행 0"
    );
    assert_eq!(
        m.view(),
        CountdownView::Counting {
            op: PowerOp::ShutDown,
            remaining_secs: 20, // 10.4초 셈 → 19.6초 남음 → 올림 20
            visible: false
        }
    );
    // 다시 보이면 이어서 센다: 남은 19.6초
    c.advance_ms(300);
    assert_eq!(m.set_visible(true, c.read()), None);
    assert!(tick_secs(&mut m, &mut c, 19).is_empty());
    assert_eq!(
        m.tick(c.advance_ms(600)),
        Some(AfterActionEvent::Execute(PowerOp::ShutDown))
    );
}

#[test]
fn repeated_visibility_reports_are_idempotent() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::Sleep, &c);
    for _ in 0..5 {
        c.advance_ms(200);
        assert_eq!(m.set_visible(true, c.read()), None);
    }
    // 같은 값 보고는 셈 기준점을 바꾸지 않는다: 1초 지남
    assert!(tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS - 2).is_empty());
    assert_eq!(
        m.tick(c.advance(1)),
        Some(AfterActionEvent::Execute(PowerOp::Sleep))
    );
}

// ---------------------------------------------------------------------------
// AC-F6-07 잠에서 깸(DC-F6.14)
// ---------------------------------------------------------------------------

#[test]
fn wall_jump_with_one_mono_second_cancels() {
    // 단조 시계가 잠든 시간을 세지 않는 OS(Linux·macOS): 벽시계만 뛴다
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::Sleep, &c);
    tick_secs(&mut m, &mut c, 3);
    c.wall += Duration::from_secs(3600);
    let now = c.advance(1);
    assert_eq!(
        m.tick(now),
        Some(AfterActionEvent::Closed(CloseReason::WokeUp))
    );
    assert_eq!(m.choice(), AfterAction::Nothing);
    assert_eq!(m.view(), CountdownView::Idle);
    assert!(tick_secs(&mut m, &mut c, 60).is_empty(), "실행 0");
}

#[test]
fn both_clocks_jump_cancels() {
    // 단조 시계가 잠든 시간을 세는 OS(Windows): 두 시계가 함께 뛰어도 벽시계 경과가 문턱을 넘는다
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    assert_eq!(
        m.tick(c.advance(WAKE_JUMP_THRESHOLD_SECS + 1)),
        Some(AfterActionEvent::Closed(CloseReason::WokeUp))
    );
    assert_eq!(m.choice(), AfterAction::Nothing);
}

#[test]
fn wake_threshold_boundary() {
    let c = FakeClock::new();
    let last = c.read();
    let at = |wall_ms: i64, mono_ms: u64| ClockRead {
        wall: if wall_ms >= 0 {
            last.wall + Duration::from_millis(wall_ms as u64)
        } else {
            last.wall - Duration::from_millis((-wall_ms) as u64)
        },
        mono: last.mono + Duration::from_millis(mono_ms),
    };
    let t = (WAKE_JUMP_THRESHOLD_SECS * 1000) as i64;
    assert!(!woke_up(last, at(1000, 1000)), "정상 틱");
    assert!(!woke_up(last, at(t, t as u64)), "문턱과 같으면 아직");
    assert!(woke_up(last, at(t + 1, t as u64 + 1)), "문턱 넘음");
    assert!(woke_up(last, at(t + 1000, 1000)), "벽시계만 뜀");
    assert!(
        woke_up(last, at(-t - 1000, 1000)),
        "벽시계가 거꾸로 크게 감"
    );
    assert!(!woke_up(last, at(-500, 1000)), "작은 시계 보정은 깸이 아님");
}

#[test]
fn wake_while_hidden_also_cancels() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    m.set_visible(false, c.advance(2));
    c.wall += Duration::from_secs(7200);
    assert_eq!(
        m.tick(c.advance(1)),
        Some(AfterActionEvent::Closed(CloseReason::WokeUp))
    );
    assert_eq!(m.choice(), AfterAction::Nothing);
}

// ---------------------------------------------------------------------------
// AC-F6-08 카운트다운 중 enqueue(셸 몫)
// ---------------------------------------------------------------------------

#[test]
fn enqueue_during_countdown_closes_without_execute() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    let mut events = tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS - 1);
    events.extend(m.observe(&[job(1, Completed), job(7, Queued)]));
    events.extend(tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS * 2));
    assert_eq!(
        events,
        vec![AfterActionEvent::Closed(CloseReason::AutoStopped)]
    );
    assert_eq!(m.choice(), AfterAction::ShutDown, "선택 유지");
}

#[test]
fn job_view_from_dto_reads_status_and_chat() {
    use chzzk_core::PlaybackKind;
    use chzzk_shell::chat::{ChatStateDto, SubtitleFormatTs};
    use chzzk_shell::dto::{ContentKindDto, JobDto, OnExisting};
    let mut dto = JobDto {
        content: chzzk_core::ContentRef::Video { video_no: 123 },
        live_id: None,
        thumb: None,
        broadcast_at: None,
        recording_started_at: None,
        scheduled_at: None,
        id: JobId(41),
        url: "https://chzzk.naver.com/video/123".into(),
        title: "제목".into(),
        channel_name: "채널".into(),
        channel_id: None,
        kind: ContentKindDto::Video,
        playback_kind: PlaybackKind::Progressive,
        quality_label: "720p".into(),
        audio_only: false,
        output: "/v/a.mp4".into(),
        status: Completed,
        progress: None,
        error: None,
        partial_bytes: None,
        partial_total_bytes: None,
        final_bytes: None,
        missing: false,
        created_at: 1_759_650_000,
        finished_at: None,
        stopped_at: None,
        range: None,
        live_end: None,
        chat: None,
    };
    assert_eq!(JobView::from(&dto), job(41, Completed));
    dto.chat = Some(ChatStateDto {
        phase: ChatPhase::Running,
        subtitle: SubtitleFormatTs::Ass,
        on_existing: OnExisting::Skip,
        messages: 0,
        percent: None,
        error: None,
        subtitle_failed: false,
        partial_bytes: None,
    });
    let v = JobView::from(&dto);
    assert_eq!(v, chat_job(41, Completed, ChatPhase::Running));
    assert!(v.is_remaining());
}

// ---------------------------------------------------------------------------
// Codex 리뷰 high 1·2: 네이티브 모달(폴더 고르기 창)이 떠 있는 동안 셈 멈춤, 실행 직전 남은 일 재확인
// ---------------------------------------------------------------------------

#[test]
fn native_modal_pauses_counting() {
    // D9가 보이는 채 셈하던 중 폴더 고르기 창이 떠 앱 창 입력이 막힌다: 창이 떠 있는 동안 실행 0, 닫히면 이어서 센다
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    assert!(tick_secs(&mut m, &mut c, 10).is_empty());
    assert_eq!(m.set_native_modal(true, c.read()), None);
    assert!(
        tick_secs(&mut m, &mut c, 120).is_empty(),
        "폴더 창이 떠 있는 동안 실행 0"
    );
    assert_eq!(
        m.view(),
        CountdownView::Counting {
            op: PowerOp::ShutDown,
            remaining_secs: 20,
            visible: false
        }
    );
    // 프런트가 보임을 다시 알려도(같은 값) 네이티브 창이 떠 있으면 세지 않는다
    assert_eq!(m.set_visible(true, c.read()), None);
    assert!(tick_secs(&mut m, &mut c, 60).is_empty());
    assert_eq!(m.set_native_modal(false, c.read()), None);
    assert!(tick_secs(&mut m, &mut c, 19).is_empty());
    assert_eq!(
        m.tick(c.advance(1)),
        Some(AfterActionEvent::Execute(PowerOp::ShutDown))
    );
}

#[test]
fn native_modal_holds_pending_until_closed() {
    // 폴더 창이 떠 있는 동안 발동했다: 프런트가 D9를 보임으로 알려도 창이 닫힐 때까지 셈을 시작하지 않는다
    let mut c = FakeClock::new();
    let mut m = AfterActionMachine::new();
    m.set_choice(AfterAction::ShutDown, ALL, &[]).unwrap();
    m.observe(&[job(1, Running)]);
    assert_eq!(m.set_native_modal(true, c.read()), None);
    assert_eq!(
        m.observe(&[job(1, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::ShutDown))
    );
    assert_eq!(m.set_visible(true, c.read()), None);
    assert!(tick_secs(&mut m, &mut c, 120).is_empty());
    assert_eq!(m.view(), CountdownView::Pending(PowerOp::ShutDown));
    // 창 둘이 겹쳐 열렸다 하나만 닫혀도 멈춘 채
    assert_eq!(m.set_native_modal(true, c.read()), None);
    assert_eq!(m.set_native_modal(false, c.read()), None);
    assert!(tick_secs(&mut m, &mut c, 60).is_empty());
    assert_eq!(m.view(), CountdownView::Pending(PowerOp::ShutDown));
    assert_eq!(m.set_native_modal(false, c.read()), None);
    assert!(tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS - 1).is_empty());
    assert_eq!(
        m.tick(c.advance(1)),
        Some(AfterActionEvent::Execute(PowerOp::ShutDown))
    );
}

#[test]
fn remaining_work_right_before_execute_aborts() {
    // 마지막 틱이 목록을 읽은 뒤 실행 전에 새 작업이 등록됐다: 실행하지 않고 자동 중지(선택 유지), 다음 가장자리에 다시 발동
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::ShutDown, &c);
    let evs = tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS);
    assert_eq!(evs, vec![AfterActionEvent::Execute(PowerOp::ShutDown)]);
    let now = [job(1, Completed), job(7, Queued)];
    assert_eq!(
        m.confirm_execute(&now),
        Some(AfterActionEvent::Closed(CloseReason::AutoStopped))
    );
    assert_eq!(m.view(), CountdownView::Idle);
    assert_eq!(m.choice(), AfterAction::ShutDown, "선택 유지");
    assert_eq!(
        m.execution_done(true),
        None,
        "실행하지 않았으니 결과도 없다"
    );
    assert_eq!(m.choice(), AfterAction::ShutDown);
    assert_eq!(
        m.observe(&[job(1, Completed), job(7, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::ShutDown))
    );
}

#[test]
fn nothing_remaining_right_before_execute_proceeds() {
    let mut c = FakeClock::new();
    let mut m = counting(AfterAction::Sleep, &c);
    tick_secs(&mut m, &mut c, SHUTDOWN_COUNTDOWN_SECS);
    assert_eq!(
        m.confirm_execute(&[job(1, Completed), job(2, Paused)]),
        None
    );
    assert_eq!(m.view(), CountdownView::Executing(PowerOp::Sleep));
    // 실행 중이 아니면 아무것도 하지 않는다
    let mut idle = AfterActionMachine::new();
    assert_eq!(idle.confirm_execute(&[job(1, Running)]), None);
}

/// Codex 증분 리뷰 high 2(app.md 구현 중 변경 953): 틱은 작업 목록을 상태 기계 잠금 밖에서 읽는다. 그 사이에 선택을
/// 켜며 기준점([끝난 작업])을 둔 뒤 늦게 도착한 앞선 읽기(빈 목록)가 기준점을 덮으면, 다음 틱이 이미 끝난 작업을
/// '틱 사이에 등록되어 끝난 작업'으로 세어 발동했다. 읽기 전에 받은 세대가 낡았으면 그 관찰은 버린다.
#[test]
fn stale_tick_snapshot_does_not_overwrite_newer_baseline() {
    let mut m = AfterActionMachine::new();
    // 틱: 세대를 받고 목록(빈 목록)을 읽었다. 아직 상태 기계에 넘기지 않았다
    let stale = m.generation();
    // 그사이 작업 1이 등록되어 끝났고, 사용자가 선택을 켰다(기준점 = 끝난 작업 1)
    m.set_choice(AfterAction::ShutDown, ALL, &[job(1, Completed)])
        .unwrap();
    // 늦게 도착한 앞선 읽기는 버린다
    assert_eq!(m.observe_at(stale, &[]), None);
    // 다음 틱은 작업 1을 새 작업으로 세지 않는다
    for _ in 0..3 {
        let g = m.generation();
        assert_eq!(m.observe_at(g, &[job(1, Completed)]), None);
    }
    assert_eq!(m.view(), CountdownView::Idle);
    // 낡지 않은 관찰은 그대로 발동한다
    let g = m.generation();
    assert_eq!(m.observe_at(g, &[job(1, Completed), job(2, Running)]), None);
    let g = m.generation();
    assert_eq!(
        m.observe_at(g, &[job(1, Completed), job(2, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::ShutDown))
    );
}

/// Codex 증분 리뷰 medium 5(app.md 구현 중 변경 953): 틱 사이에 작업 둘을 등록하고 하나는 지우고 하나는 끝나면, 두
/// 목록에는 지운 작업이 없어 '하나는 완료, 하나는 지움' 혼합 틱인데도 발동했다. 지울 때 알려 그 틱은 발동하지 않는다.
#[test]
fn removed_unseen_job_blocks_fire_like_mixed_tick() {
    let mut m = AfterActionMachine::new();
    m.set_choice(AfterAction::ShutDown, ALL, &[]).unwrap();
    assert_eq!(m.observe(&[]), None);
    // 틱 사이: 작업 1·2 등록, 1을 대기 중에 지움, 2는 끝남
    m.note_removed(&job(1, Queued));
    assert_eq!(m.observe(&[job(2, Completed)]), None);
    assert_eq!(m.view(), CountdownView::Idle);
    // 다음 가장자리에서는 다시 발동한다
    assert_eq!(m.observe(&[job(2, Completed), job(3, Running)]), None);
    assert_eq!(
        m.observe(&[job(2, Completed), job(3, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::ShutDown))
    );
}

/// 끝난 작업을 지우는 것은 사용자 동작이지만 남은 일을 지운 것이 아니라 발동을 막지 않는다(혼합 틱 표의 '앞에 끝난 작업').
#[test]
fn removing_finished_job_does_not_block_fire() {
    let mut m = AfterActionMachine::new();
    m.set_choice(AfterAction::Sleep, ALL, &[]).unwrap();
    assert_eq!(m.observe(&[job(1, Failed), job(2, Running)]), None);
    m.note_removed(&job(1, Failed));
    assert_eq!(
        m.observe(&[job(2, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::Sleep))
    );
}

// ---------------------------------------------------------------------------
// 이벤트 `after-action`·command 답의 JSON 모양(AfterActionDto, TS 미러 bindings/AfterActionDto.ts)
// ---------------------------------------------------------------------------

/// 상태 기계의 네 단계가 각각 TS 미러의 `phase` 갈래로 나가고, 선택·고를 수 있음이 그대로 실린다.
/// `closed`·`failed`는 상태 읽기(`of`)에 없다.
#[test]
fn after_action_dto_json_follows_each_phase() {
    use chzzk_shell::dto::AfterActionDto;
    use serde_json::json;

    let caps = PowerCapabilities {
        sleep: Availability::Available,
        shut_down: Availability::Unavailable(UnavailableReason::NotPermitted),
    };
    let dto = |m: &AfterActionMachine| serde_json::to_value(AfterActionDto::of(m, caps)).unwrap();

    let idle = AfterActionMachine::new();
    assert_eq!(
        dto(&idle),
        json!({
            "choice": "nothing",
            "sleep": "available",
            "shutDown": "notPermitted",
            "countdown": {"phase": "idle"},
            "closed": null,
            "failed": null,
        })
    );

    let mut clock = FakeClock::new();
    let pending = fired(AfterAction::Sleep);
    let v = dto(&pending);
    assert_eq!(v["choice"], "sleep");
    assert_eq!(v["countdown"], json!({"phase": "pending", "op": "sleep"}));

    let mut m = counting(AfterAction::ShutDown, &clock);
    assert_eq!(tick_secs(&mut m, &mut clock, 10), []);
    let v = dto(&m);
    assert_eq!(v["choice"], "shutDown");
    assert_eq!(
        v["countdown"],
        json!({"phase": "counting", "op": "shutDown", "remainingSecs": 20, "visible": true})
    );

    assert_eq!(
        tick_secs(&mut m, &mut clock, 20),
        [AfterActionEvent::Execute(PowerOp::ShutDown)]
    );
    assert_eq!(
        dto(&m)["countdown"],
        json!({"phase": "executing", "op": "shutDown"})
    );
}

/// 고를 수 없는 이유 갈래 셋과 닫힌 이유 셋, 실행 동작 둘이 TS 미러의 글자로 나간다(이유 한 줄·낭독 자리를 고르는 근거).
#[test]
fn after_action_dto_enums_map_every_variant() {
    use chzzk_shell::after_action::CloseReason as C;
    use chzzk_shell::dto::{
        AfterActionChoice, CountdownClosedDto, PowerAvailabilityDto, PowerOpDto,
    };

    for (r, want) in [
        (UnavailableReason::NotVerified, "notVerified"),
        (UnavailableReason::NotPermitted, "notPermitted"),
        (UnavailableReason::NotSupported, "notSupported"),
    ] {
        let d = PowerAvailabilityDto::from(Availability::Unavailable(r));
        assert_eq!(s(&d), want, "{r:?}");
    }
    assert_eq!(
        s(&PowerAvailabilityDto::from(Availability::Available)),
        "available"
    );
    for (r, want) in [
        (C::Cancelled, "cancelled"),
        (C::AutoStopped, "autoStopped"),
        (C::WokeUp, "wokeUp"),
    ] {
        assert_eq!(s(&CountdownClosedDto::from(r)), want, "{r:?}");
    }
    assert_eq!(s(&PowerOpDto::from(PowerOp::Sleep)), "sleep");
    assert_eq!(s(&PowerOpDto::from(PowerOp::ShutDown)), "shutDown");

    // 프런트가 보낸 선택(Deserialize) → 상태 기계 선택 → 다시 DTO: 세 값 모두 왕복한다
    for (a, want) in [
        (AfterAction::Nothing, "nothing"),
        (AfterAction::Sleep, "sleep"),
        (AfterAction::ShutDown, "shutDown"),
    ] {
        let c: AfterActionChoice = serde_json::from_value(serde_json::json!(want)).unwrap();
        assert_eq!(AfterAction::from(c), a);
        assert_eq!(AfterActionChoice::from(a), c);
        assert_eq!(s(&c), want);
    }
}

/// 값 하나의 JSON.
fn s<T: serde::Serialize>(v: &T) -> serde_json::Value {
    serde_json::to_value(v).unwrap()
}

/// 실행 실패 글(로그로만 나간다): 이유 갈래·막힘·실패 글이 구별된다.
#[test]
fn power_action_error_display_names_each_kind() {
    use chzzk_shell::power_action::PowerActionError;
    assert_eq!(
        PowerActionError::Unavailable(UnavailableReason::NotPermitted).to_string(),
        "고를 수 없음(NotPermitted)"
    );
    assert_eq!(
        PowerActionError::Blocked.to_string(),
        "다른 프로그램이 막고 있음"
    );
    assert_eq!(
        PowerActionError::Failed("OS 호출: 코드 0x00000005".into()).to_string(),
        "요청 실패: OS 호출: 코드 0x00000005"
    );
}

/// 대기 작업을 지워도 나머지가 나중에 끝나면 발동한다: 표지는 다음 관찰 한 번만 막는다.
#[test]
fn removal_blocks_only_the_next_observation() {
    let mut m = AfterActionMachine::new();
    m.set_choice(AfterAction::ShutDown, ALL, &[]).unwrap();
    assert_eq!(m.observe(&[job(1, Running), job(2, Queued)]), None);
    m.note_removed(&job(2, Queued));
    assert_eq!(m.observe(&[job(1, Running)]), None);
    assert_eq!(
        m.observe(&[job(1, Completed)]),
        Some(AfterActionEvent::Prepare(PowerOp::ShutDown))
    );
}
