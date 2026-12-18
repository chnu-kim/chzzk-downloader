//! 모두 받은 뒤 동작의 종료 처리 순서(UI 개편 기능 F6-M3, DC-F6.7·F1.13·F2.14·F6.15).
//! 받아들임 기준 AC-F6-09 셸 몫: 가짜 `PowerAction`과 가짜 걸음으로 호출 순서(flush → 가드 해제 → 로그 → 표지 → 요청),
//! 실패 분기(표지 되돌림·앱 유지), 보내기·D1 걸음 없음.

use std::sync::Mutex;

use chzzk_shell::JobId;
use chzzk_shell::after_action::{
    AfterAction, AfterActionEvent, AfterActionMachine, ClockRead, ExecSteps, JobView, run_execution,
};
use chzzk_shell::dto::JobStatus;
use chzzk_shell::power_action::{
    PowerAction, PowerActionError, PowerCapabilities, PowerOp, UnavailableReason,
};

/// 걸음과 OS 요청을 한 줄에 적는 기록
#[derive(Default)]
struct Log(Mutex<Vec<&'static str>>);

impl Log {
    fn push(&self, s: &'static str) {
        self.0.lock().unwrap().push(s);
    }
    fn take(&self) -> Vec<&'static str> {
        std::mem::take(&mut self.0.lock().unwrap())
    }
}

struct FakeSteps<'a> {
    log: &'a Log,
    keep_awake: Mutex<bool>,
}

impl<'a> FakeSteps<'a> {
    fn new(log: &'a Log, keep_awake: bool) -> Self {
        FakeSteps {
            log,
            keep_awake: Mutex::new(keep_awake),
        }
    }
}

impl ExecSteps for FakeSteps<'_> {
    fn flush_jobs(&self) {
        self.log.push("flush_jobs");
    }
    fn keep_awake_active(&self) -> bool {
        *self.keep_awake.lock().unwrap()
    }
    fn release_keep_awake(&self) {
        *self.keep_awake.lock().unwrap() = false;
        self.log.push("release_keep_awake");
    }
    fn flush_log(&self) {
        self.log.push("flush_log");
    }
    fn mark_clean(&self) {
        self.log.push("mark_clean");
    }
    fn unmark(&self) {
        self.log.push("unmark");
    }
    fn exit(&self) {
        self.log.push("exit");
    }
}

/// 요청을 같은 기록에 적고 정해 둔 결과를 내는 가짜 전원
struct FakePower<'a> {
    log: &'a Log,
    result: Result<(), PowerActionError>,
}

impl PowerAction for FakePower<'_> {
    fn capabilities(&self) -> PowerCapabilities {
        PowerCapabilities::ALL_AVAILABLE
    }
    fn sleep(&self) -> Result<(), PowerActionError> {
        self.log.push("request_sleep");
        self.result.clone()
    }
    fn shut_down(&self) -> Result<(), PowerActionError> {
        self.log.push("request_shut_down");
        self.result.clone()
    }
}

#[test]
fn shut_down_order_then_exit() {
    let log = Log::default();
    let steps = FakeSteps::new(&log, true);
    let power = FakePower {
        log: &log,
        result: Ok(()),
    };
    assert!(run_execution(PowerOp::ShutDown, &power, &steps).is_ok());
    assert_eq!(
        log.take(),
        [
            "flush_jobs",
            "release_keep_awake",
            "flush_log",
            "mark_clean",
            "request_shut_down",
            "exit"
        ]
    );
}

#[test]
fn shut_down_failure_unmarks_and_keeps_the_app() {
    let failures = [
        PowerActionError::Failed("요청: 코드 0x00000005".into()),
        PowerActionError::Blocked,
        PowerActionError::Unavailable(UnavailableReason::NotPermitted),
    ];
    for err in failures {
        let log = Log::default();
        let steps = FakeSteps::new(&log, false);
        let power = FakePower {
            log: &log,
            result: Err(err.clone()),
        };
        assert_eq!(run_execution(PowerOp::ShutDown, &power, &steps), Err(err));
        // 끄기 걸음은 같고, 요청 뒤 exit 대신 표지를 되돌린다(앱 유지)
        assert_eq!(
            log.take(),
            [
                "flush_jobs",
                "release_keep_awake",
                "flush_log",
                "mark_clean",
                "request_shut_down",
                "unmark"
            ]
        );
    }
}

#[test]
fn sleep_flushes_then_requests_and_stays() {
    // 잠자기 방지가 이미 놓였으면: flush → 요청. 로그·표지·exit 없음(앱 계속)
    let log = Log::default();
    let steps = FakeSteps::new(&log, false);
    let power = FakePower {
        log: &log,
        result: Ok(()),
    };
    assert!(run_execution(PowerOp::Sleep, &power, &steps).is_ok());
    assert_eq!(log.take(), ["flush_jobs", "request_sleep"]);

    // 남아 있으면 요청 전에 놓는다(DC-F6.15 절전 전 가드 해제 단언)
    let steps = FakeSteps::new(&log, true);
    assert!(run_execution(PowerOp::Sleep, &power, &steps).is_ok());
    assert_eq!(
        log.take(),
        ["flush_jobs", "release_keep_awake", "request_sleep"]
    );
    assert!(!steps.keep_awake_active());

    // 실패해도 표지를 건드리지 않고 앱 유지
    let power = FakePower {
        log: &log,
        result: Err(PowerActionError::Blocked),
    };
    let steps = FakeSteps::new(&log, false);
    assert_eq!(
        run_execution(PowerOp::Sleep, &power, &steps),
        Err(PowerActionError::Blocked)
    );
    assert_eq!(log.take(), ["flush_jobs", "request_sleep"]);
}

/// 상태 기계와 이어서: 실행 결과에 따라 선택이 아무것도 안 함으로 돌아가고, 실패면 실패 안내 사건 하나(DC-F6.3)
#[test]
fn execution_result_feeds_the_machine() {
    let t0 = ClockRead::now();
    for (ok, want) in [
        (true, None),
        (
            false,
            Some(AfterActionEvent::ExecutionFailed(PowerOp::ShutDown)),
        ),
    ] {
        let mut m = AfterActionMachine::new();
        let running = [JobView {
            id: JobId(1),
            status: JobStatus::Running,
            chat: None,
        }];
        let done = [JobView {
            id: JobId(1),
            status: JobStatus::Completed,
            chat: None,
        }];
        m.set_choice(
            AfterAction::ShutDown,
            PowerCapabilities::ALL_AVAILABLE,
            &running,
        )
        .unwrap();
        assert_eq!(
            m.observe(&done),
            Some(AfterActionEvent::Prepare(PowerOp::ShutDown))
        );
        m.set_visible(true, t0);
        let mut now = t0;
        let mut ev = None;
        for _ in 0..30 {
            now = ClockRead {
                wall: now.wall + std::time::Duration::from_secs(1),
                mono: now.mono + std::time::Duration::from_secs(1),
            };
            ev = m.tick(now);
        }
        assert_eq!(ev, Some(AfterActionEvent::Execute(PowerOp::ShutDown)));

        let log = Log::default();
        let steps = FakeSteps::new(&log, false);
        let power = FakePower {
            log: &log,
            result: if ok {
                Ok(())
            } else {
                Err(PowerActionError::Blocked)
            },
        };
        let r = run_execution(PowerOp::ShutDown, &power, &steps);
        assert_eq!(m.execution_done(r.is_ok()), want);
        assert_eq!(m.choice(), AfterAction::Nothing);
    }
}

/// 종료 처리 걸음에 보내기·D1이 없다(DC-F2.14·F6.7): 걸음 trait과 실행 함수 본문에 송신·창 닫기 확인 낱말이 없다
#[test]
fn execution_has_no_send_or_close_guard_step() {
    let src = include_str!("../src/after_action.rs");
    let start = src.find("pub trait ExecSteps").unwrap();
    let body = &src[start..];
    for needle in [
        "send",
        "flush_reports",
        "crash_send",
        "CrashReports",
        "http",
        "guard_close",
        "close_requested",
        "CLOSE_REQUESTED",
    ] {
        assert!(!body.contains(needle), "종료 처리에 {needle}");
    }
}
