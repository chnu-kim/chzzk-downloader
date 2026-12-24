//! 크래시 보고 송신(UI 개편 f2 F2-M3, DC-F2.5·F2.6·F2.7·F2.11·F2.12·F2.14) 셸 단위 표.
//!
//! 가짜 `WorkerApi`(`common::auth::FakeWorkerApi`)로 Worker 호출을 센다. "다음 실행"은 같은 데이터 폴더에 새 송신기를
//! 만들어 흉내 낸다(실행 안 메모리 대기열은 새로 시작하고 기록 파일·설정 파일은 이어진다).

mod common;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use chzzk_core::{CRASH_CONSENT_REV, ClientConfig};
use chzzk_shell::auth::*;
use chzzk_shell::crash::{
    CRASH_RECORD_FILE, CrashExit, CrashRecord, CrashRun, CrashStore, ExitPath, PANIC_NOTE_FILE,
    PanicNote, SendState,
};
use chzzk_shell::crash_send::{AUTO_MAX_FAILURES, CrashSender, ReportEnv};
use chzzk_shell::dto::{CrashReportDecision, CrashReportResolved};
use chzzk_shell::error::ErrorCode;
use chzzk_shell::services::{AppPaths, SettingsService};
use common::auth::*;
use time::Duration;
use tokio::sync::Notify;

type Svc = AuthService<FakeWorkerApi, FakeClock>;
type Sender = CrashSender<FakeWorkerApi, FakeClock>;

const T: u64 = 1_900_000_000;

fn env() -> ReportEnv {
    ReportEnv {
        app_version: "0.3.0".into(),
        os: "linux".into(),
        os_version: Some("6.8.0".into()),
        arch: "x86_64".into(),
    }
}

fn record(send: SendState) -> CrashRecord {
    CrashRecord {
        exit: CrashExit::Panic {
            panicked_at: T,
            location: Some("crates/shell/src/app.rs:42".into()),
        },
        run_id: "aa".repeat(16),
        acknowledged: false,
        send,
        no_auto: false,
    }
}

/// 한 사용자의 폴더(세션·설정·데이터)와 가짜 Worker. 실행마다 [`Env::run`]으로 송신기를 만든다.
struct Env {
    _session: tempfile::TempDir,
    root: tempfile::TempDir,
    api: FakeWorkerApi,
    clock: FakeClock,
    svc: Arc<Svc>,
    settings: SettingsService,
}

impl Env {
    /// 세션이 선(온라인 SignedIn) 상태
    async fn signed_in() -> Self {
        let e = Self::build(true);
        e.api
            .push_refresh(Reply::Now(Ok(bundle(2, t0() + Duration::hours(1)))));
        e.svc.startup().await;
        assert!(e.svc.is_signed_in());
        e
    }

    /// 세션 파일 없음(로그인 전)
    fn signed_out() -> Self {
        Self::build(false)
    }

    fn build(with_session: bool) -> Self {
        let session = tempfile::tempdir().unwrap();
        if with_session {
            store(session.path())
                .save(&stored(1, t0(), t0() + Duration::days(30)))
                .unwrap();
        }
        let api = FakeWorkerApi::default();
        let clock = FakeClock::at(t0() + Duration::hours(1));
        let grants = FakeGrantSource::default();
        let svc = Arc::new(service(session.path(), &api, &clock, &grants));
        let root = tempfile::tempdir().unwrap();
        let settings = open_settings(root.path());
        Env {
            _session: session,
            root,
            api,
            clock,
            svc,
            settings,
        }
    }

    fn data(&self) -> std::path::PathBuf {
        self.root.path().join("data")
    }

    fn store(&self) -> CrashStore {
        CrashStore::new(&self.data())
    }

    fn seed(&self, r: &CrashRecord) {
        std::fs::create_dir_all(self.data()).unwrap();
        std::fs::write(
            self.data().join(CRASH_RECORD_FILE),
            serde_json::to_vec(r).unwrap(),
        )
        .unwrap();
    }

    fn rec(&self) -> CrashRecord {
        self.store().record().expect("기록")
    }

    /// 이 실행의 송신기(끝 표지 손잡이는 따로 연 실행의 것, 종료 중 표시는 `closing`). B6 켬 표지가 켜진 OS를 흉내 낸다
    fn run(&self) -> Run {
        self.run_with(true, true)
    }

    /// `verified` = 이 OS의 B6 켬 표지, `worker` = Worker 있는 빌드(아니면 송신기의 로그인 서비스가 없다)
    fn run_with(&self, verified: bool, worker: bool) -> Run {
        let marker_dir = tempfile::tempdir().unwrap();
        let crash = CrashRun::begin(marker_dir.path(), T);
        let closing = Arc::new(AtomicBool::new(false));
        let c = closing.clone();
        let sender = CrashSender::new(
            self.store(),
            env(),
            worker.then(|| self.svc.clone()),
            crash.finisher(),
            Box::new(move || c.load(Ordering::SeqCst)),
            verified,
        );
        Run {
            _marker_dir: marker_dir,
            crash,
            closing,
            sender,
        }
    }

    fn crash_calls(&self) -> usize {
        self.api.crash_bodies().len()
    }

    fn refresh_calls(&self) -> usize {
        self.api
            .calls()
            .iter()
            .filter(|c| matches!(c, Call::Refresh { .. }))
            .count()
    }

    /// 다음 세션 확인이 갱신을 하게 시계를 access 만료 뒤로 보내고, 갱신 응답을 `gate`가 풀릴 때까지 잡아 둔다
    fn hold_next_refresh(&self) -> Arc<Notify> {
        self.clock.advance(Duration::hours(30));
        let gate = Arc::new(Notify::new());
        self.api
            .push_refresh(Reply::Hold(gate.clone(), Ok(bundle(3, self.clock.now()))));
        gate
    }

    /// 가짜 Worker가 `n`번째 호출(`pred`)을 받을 때까지 기다린다(같은 태스크에서 `join!`으로 돈다)
    async fn wait_calls(&self, pred: impl Fn(&Call) -> bool, n: usize) {
        while self.api.calls().iter().filter(|c| pred(c)).count() < n {
            tokio::task::yield_now().await;
        }
    }

    fn auto(&self) -> bool {
        self.settings.crash_report_auto()
    }

    fn saved_rev(&self) -> u32 {
        self.settings.settings().crash_report_consent_rev
    }
}

struct Run {
    _marker_dir: tempfile::TempDir,
    crash: CrashRun,
    closing: Arc<AtomicBool>,
    sender: Sender,
}

fn open_settings(root: &std::path::Path) -> SettingsService {
    let paths = AppPaths::new(
        root.join("config"),
        root.join("data"),
        root.join("log"),
        None,
        None,
        None,
    );
    SettingsService::open(&paths, ClientConfig::default(), None).unwrap()
}

const fn once(send: bool, auto_future: bool) -> CrashReportDecision {
    CrashReportDecision::Once { send, auto_future }
}

async fn resolve(e: &Env, r: &Run, d: CrashReportDecision) -> CrashReportResolved {
    r.sender.resolve(&e.settings, d).await.unwrap()
}

/// 이번 건 [보내기](확인란 해제): 미정 → 보냄, 설정 그대로, 보낸 본문 == 미리 보기(AC-F2-10 1행, AC-F2-14)
#[tokio::test(start_paused = true)]
async fn once_send_success() {
    let e = Env::signed_in().await;
    e.seed(&record(SendState::Pending));
    let r = e.run();
    let preview = r.sender.preview().expect("미리 보기");
    let out = resolve(&e, &r, once(true, false)).await;
    assert!(!out.crash_report_auto);
    e.api.push_crash(Reply::Now(Ok(())));
    assert_eq!(
        r.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::Sent)
    );
    assert_eq!(e.api.crash_bodies(), [preview]);
    assert_eq!(e.rec().send, SendState::Sent);
    assert!(!e.auto());
    assert_eq!(e.saved_rev(), 0);
    // 다시 불러도 더 보내지 않는다
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 1);
}

/// 이번 건 [보내기] 실패: 실패 1회로 대기열에서 빠지고 같은 실행·다음 실행(자동을 켜도) 다시 보내지 않는다
/// (AC-F2-10 1행 실패, AC-F2-11 "건별 실패 → 재시작 뒤 대기 0")
#[tokio::test(start_paused = true)]
async fn once_send_failure_is_dropped() {
    let e = Env::signed_in().await;
    e.seed(&record(SendState::Pending));
    let r = e.run();
    resolve(&e, &r, once(true, false)).await;
    e.api.push_crash(Reply::Now(Err(worker(500, "internal"))));
    assert_eq!(
        r.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::Failed)
    );
    let rec = e.rec();
    assert_eq!(rec.send, SendState::Failed(1));
    assert!(rec.no_auto);
    assert_eq!(r.sender.flush(&e.settings).await, None);
    // 다음 실행: 자동 동의를 해도 건별 실패 보고는 다시 보내지 않는다
    let r2 = e.run();
    resolve(&e, &r2, CrashReportDecision::Auto { send: true }).await;
    assert!(e.auto());
    assert_eq!(r2.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 1);
    // 이미 고른 기록은 다시 묻지 않는다
    let err = r2
        .sender
        .resolve(&e.settings, once(true, false))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidInput);
}

/// 이번 건 [보내기](확인란 체크): 자동 켬 + 판 기록, 이 건 송신, 실패하면 다음 실행에 다시(AC-F2-10 2행)
#[tokio::test(start_paused = true)]
async fn once_send_with_auto_future() {
    let e = Env::signed_in().await;
    e.seed(&record(SendState::Pending));
    let r = e.run();
    let out = resolve(&e, &r, once(true, true)).await;
    assert!(out.crash_report_auto);
    assert!(e.auto());
    assert_eq!(e.saved_rev(), CRASH_CONSENT_REV);
    assert!(!e.rec().no_auto);
    e.api.push_crash(Reply::Now(Err(transport())));
    assert_eq!(
        r.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::Failed)
    );
    assert_eq!(e.rec().send, SendState::Failed(1));
    // 같은 실행에서는 다시 보내지 않는다(재시도는 다음 실행)
    assert_eq!(r.sender.flush(&e.settings).await, None);
    let r2 = e.run();
    e.api.push_crash(Reply::Now(Ok(())));
    assert_eq!(
        r2.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::Sent)
    );
    assert_eq!(e.rec().send, SendState::Sent);
    assert_eq!(e.crash_calls(), 2);
}

/// 이번 건 [보내지 않기](Enter)·Esc(같은 입력): 미정 → 안 보냄, 설정 그대로, 송신 0(AC-F2-10 3·4행, M-2)
#[tokio::test(start_paused = true)]
async fn once_decline_and_escape() {
    // 확인란 값과 무관하다(내리지 않은 확인란은 보낼 때만 본다)
    for auto_future in [false, true] {
        let e = Env::signed_in().await;
        e.seed(&record(SendState::Pending));
        let r = e.run();
        let out = resolve(&e, &r, once(false, auto_future)).await;
        assert!(!out.crash_report_auto);
        assert_eq!(e.rec().send, SendState::Declined);
        assert!(!e.auto());
        assert_eq!(e.saved_rev(), 0);
        assert_eq!(r.sender.flush(&e.settings).await, None);
        // 다음 실행에 자동을 켜도 안 보냄은 그대로
        let r2 = e.run();
        resolve(&e, &r2, CrashReportDecision::Auto { send: true }).await;
        assert_eq!(r2.sender.flush(&e.settings).await, None);
        assert_eq!(e.crash_calls(), 0);
    }
}

/// 자동 보내기 판 [보내기]: 켬 + 판 기록, 미정 기록은 자동 규칙으로 보냄 / [보내지 않기]·Esc: 꺼진 채(AC-F2-10 5·6행)
#[tokio::test(start_paused = true)]
async fn auto_dialog_send_and_decline() {
    let e = Env::signed_in().await;
    e.seed(&record(SendState::Pending));
    let r = e.run();
    let out = resolve(&e, &r, CrashReportDecision::Auto { send: false }).await;
    assert!(!out.crash_report_auto);
    assert!(!e.auto());
    assert_eq!(e.saved_rev(), 0);
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.rec().send, SendState::Pending);
    let out = resolve(&e, &r, CrashReportDecision::Auto { send: true }).await;
    assert!(out.crash_report_auto);
    assert_eq!(e.saved_rev(), CRASH_CONSENT_REV);
    e.api.push_crash(Reply::Now(Ok(())));
    assert_eq!(
        r.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::Sent)
    );
    assert_eq!(e.rec().send, SendState::Sent);
    // 기록이 없어도 자동 판은 동작한다(스위치는 기록과 무관)
    let e = Env::signed_in().await;
    let r = e.run();
    assert!(
        resolve(&e, &r, CrashReportDecision::Auto { send: true })
            .await
            .crash_report_auto
    );
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 0);
}

/// 스위치 끔: 설정 꺼짐(대화상자 없음), 대기열 0 — 실패 재시도 대기는 다시 켜도 보내지 않고 미정은 B6가 다시 묻는다
/// (AC-F2-10 7행, AC-F2-11 "끔 → 대기열 0")
#[tokio::test(start_paused = true)]
async fn off_empties_queue() {
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    e.seed(&record(SendState::Failed(1)));
    let r = e.run();
    let out = resolve(&e, &r, CrashReportDecision::Off).await;
    assert!(!out.crash_report_auto);
    assert!(!e.auto());
    assert_eq!(
        e.saved_rev(),
        CRASH_CONSENT_REV,
        "끄기는 판을 지우지 않는다"
    );
    assert!(e.rec().no_auto);
    assert_eq!(r.sender.flush(&e.settings).await, None);
    resolve(&e, &r, CrashReportDecision::Auto { send: true }).await;
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 0);
    // 미정 기록: 끄면 자동 대기에서 빠지고(호출 0) 이번 건으로 다시 물을 수 있다
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    e.seed(&record(SendState::Pending));
    let r = e.run();
    resolve(&e, &r, CrashReportDecision::Off).await;
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.rec().send, SendState::Pending);
    assert!(!e.rec().no_auto);
    resolve(&e, &r, once(false, false)).await;
    assert_eq!(e.rec().send, SendState::Declined);
    assert_eq!(e.crash_calls(), 0);
}

/// 시작: 저장 판 < 판 상수 → 자동 꺼짐 취급(호출 0), 미정 기록은 이번 건으로 다시 물을 수 있다(AC-F2-10 8행)
#[tokio::test(start_paused = true)]
async fn stale_consent_rev_is_off() {
    let e = Env::signed_in().await;
    let config = e.root.path().join("config");
    std::fs::create_dir_all(&config).unwrap();
    std::fs::write(
        config.join("settings.json"),
        format!(
            r#"{{"schemaVersion":2,"crashReportAuto":true,"crashReportConsentRev":{}}}"#,
            CRASH_CONSENT_REV - 1
        ),
    )
    .unwrap();
    let settings = open_settings(e.root.path());
    assert!(settings.settings().crash_report_auto);
    assert!(!settings.crash_report_auto());
    e.seed(&record(SendState::Pending));
    let r = e.run();
    assert_eq!(r.sender.flush(&settings).await, None);
    assert_eq!(e.crash_calls(), 0);
    // B6가 다시 묻는 조건: 미정이고 건별로 고르지 않음
    let rec = e.rec();
    assert_eq!(rec.send, SendState::Pending);
    assert!(!rec.no_auto);
    // 다시 동의하면 지금 판이 적힌다
    r.sender
        .resolve(&settings, CrashReportDecision::Auto { send: true })
        .await
        .unwrap();
    assert!(settings.crash_report_auto());
    assert_eq!(
        settings.settings().crash_report_consent_rev,
        CRASH_CONSENT_REV
    );
}

/// 꺼짐 → 호출 0, 세션 없음 → 호출 0(대기 유지), 자동 3회 실패 → 대기열에서 빠짐(AC-F2-11)
#[tokio::test(start_paused = true)]
async fn auto_retry_limits() {
    // 꺼짐
    let e = Env::signed_in().await;
    e.seed(&record(SendState::Pending));
    let r = e.run();
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 0);

    // 세션 없음: 보내지 않고 미정 그대로, 같은 실행에서 세션이 서면 그때 보낼 수 있다
    let e = Env::signed_out();
    e.settings.set_crash_report_auto(true).unwrap();
    e.seed(&record(SendState::Pending));
    let r = e.run();
    assert_eq!(
        r.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::NoSession)
    );
    assert_eq!(e.crash_calls(), 0);
    assert_eq!(e.rec().send, SendState::Pending);
    // 건별 동의도 세션이 없으면 보내지 않는다
    let e = Env::signed_out();
    e.seed(&record(SendState::Pending));
    let r = e.run();
    resolve(&e, &r, once(true, false)).await;
    assert_eq!(
        r.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::NoSession)
    );
    assert_eq!(e.crash_calls(), 0);

    // 자동 3회 실패(실행마다 1회) → 빠짐
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    e.seed(&record(SendState::Pending));
    for n in 1..=AUTO_MAX_FAILURES {
        let r = e.run();
        e.api
            .push_crash(Reply::Now(Err(worker(429, "rate_limited"))));
        assert_eq!(
            r.sender.flush(&e.settings).await,
            Some(CrashSendOutcome::Failed)
        );
        assert_eq!(e.rec().send, SendState::Failed(n));
        assert_eq!(r.sender.flush(&e.settings).await, None, "실행마다 한 번");
    }
    let r = e.run();
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), AUTO_MAX_FAILURES as usize);
}

/// 종료 신호(앱 종료 중 표시·끝 표지) → 호출 0·대기열 유지(AC-F2-12, DC-F2.14)
#[tokio::test(start_paused = true)]
async fn closing_sends_nothing() {
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    e.seed(&record(SendState::Pending));
    // 종료 중 표시(quit·업데이트 설치 대기)
    let r = e.run();
    r.closing.store(true, Ordering::SeqCst);
    assert_eq!(r.sender.flush(&e.settings).await, None);
    // 끝 표지(창 닫기·업데이트 exit·f6 끄기·세션 종료)
    let r = e.run();
    for path in [
        ExitPath::AppExit,
        ExitPath::UpdateInstall,
        ExitPath::PowerOff,
    ] {
        let r = e.run();
        assert!(r.crash.finish(path));
        assert_eq!(r.sender.flush(&e.settings).await, None, "{path:?}");
    }
    assert!(r.crash.finish(ExitPath::WindowsEndSession));
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 0);
    assert_eq!(e.rec().send, SendState::Pending, "대기열 유지");
    // 다음 실행이 보낸다
    let r = e.run();
    e.api.push_crash(Reply::Now(Ok(())));
    assert_eq!(
        r.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::Sent)
    );
}

fn is_refresh(c: &Call) -> bool {
    matches!(c, Call::Refresh { .. })
}

fn is_crash(c: &Call) -> bool {
    matches!(c, Call::CrashReport { .. })
}

/// 넉넉한 상한(멈춘 시계는 할 일이 없으면 앞으로 뛴다): 잠금을 기다리며 멈추면 이 시간이 지나 실패한다
const PROMPT: std::time::Duration = std::time::Duration::from_secs(1);

/// 세션 확인(갱신)을 기다리는 사이 종료가 시작되면 보내기 직전 확인에서 멈춘다: 호출 0·대기열 유지(AC-F2-12·DC-F2.14,
/// F2-M3 리뷰 D5. 첫머리 확인만 있으면 이 순서에서 보낸다)
#[tokio::test(start_paused = true)]
async fn closing_during_session_check_sends_nothing() {
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    e.seed(&record(SendState::Pending));
    let r = e.run();
    let gate = e.hold_next_refresh();
    e.api.push_crash(Reply::Now(Ok(())));
    let before = e.refresh_calls();
    let (out, ()) = tokio::join!(r.sender.flush(&e.settings), async {
        e.wait_calls(is_refresh, before + 1).await;
        r.closing.store(true, Ordering::SeqCst);
        gate.notify_one();
    });
    assert_eq!(out, Some(CrashSendOutcome::NoSession));
    assert_eq!(e.crash_calls(), 0);
    assert_eq!(e.rec().send, SendState::Pending, "대기열 유지");
    // 다음 실행이 보낸다
    let r = e.run();
    assert_eq!(
        r.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::Sent)
    );
}

/// 스위치 끔은 보내는 중인 송신(세션 갱신)을 기다리지 않고 곧바로 돌아오고, 그 송신은 보내기 직전 확인에서 멈춘다
/// (features §F2 (1) "즉시", F2-M3 리뷰 D1·D2). 자동 건·건별 건 모두
#[tokio::test(start_paused = true)]
async fn off_is_immediate_while_sending() {
    // 자동 건
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    e.seed(&record(SendState::Pending));
    let r = e.run();
    let gate = e.hold_next_refresh();
    e.api.push_crash(Reply::Now(Ok(())));
    let before = e.refresh_calls();
    let (out, resolved) = tokio::join!(r.sender.flush(&e.settings), async {
        e.wait_calls(is_refresh, before + 1).await;
        let res = tokio::time::timeout(
            PROMPT,
            r.sender.resolve(&e.settings, CrashReportDecision::Off),
        )
        .await;
        gate.notify_one();
        res
    });
    let resolved = resolved.expect("끔이 송신을 기다렸다").unwrap();
    assert!(!resolved.crash_report_auto);
    assert_eq!(out, Some(CrashSendOutcome::NoSession));
    assert_eq!(e.crash_calls(), 0, "끈 뒤에 보냈다");
    assert_eq!(e.rec().send, SendState::Pending);
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 0);

    // 건별 건: 끄면 이 실행의 대기가 사라진다(다시 부르지 않는다)
    let e = Env::signed_in().await;
    e.seed(&record(SendState::Pending));
    let r = e.run();
    resolve(&e, &r, once(true, false)).await;
    let gate = e.hold_next_refresh();
    e.api.push_crash(Reply::Now(Ok(())));
    let before = e.refresh_calls();
    let (out, resolved) = tokio::join!(r.sender.flush(&e.settings), async {
        e.wait_calls(is_refresh, before + 1).await;
        let res = tokio::time::timeout(
            PROMPT,
            r.sender.resolve(&e.settings, CrashReportDecision::Off),
        )
        .await;
        gate.notify_one();
        res
    });
    resolved.expect("끔이 송신을 기다렸다").unwrap();
    assert_eq!(out, Some(CrashSendOutcome::NoSession));
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 0);
}

/// 이미 나간 자동 송신이 끈 뒤에 실패하면 끔이 한 것처럼 대기열에서 빠진다(다시 켜도 보내지 않는다)
#[tokio::test(start_paused = true)]
async fn off_during_request_drops_failed_report() {
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    e.seed(&record(SendState::Pending));
    let r = e.run();
    let gate = Arc::new(Notify::new());
    e.api
        .push_crash(Reply::Hold(gate.clone(), Err(transport())));
    let (out, resolved) = tokio::join!(r.sender.flush(&e.settings), async {
        e.wait_calls(is_crash, 1).await;
        let res = tokio::time::timeout(
            PROMPT,
            r.sender.resolve(&e.settings, CrashReportDecision::Off),
        )
        .await;
        gate.notify_one();
        res
    });
    resolved.expect("끔이 송신을 기다렸다").unwrap();
    assert_eq!(out, Some(CrashSendOutcome::Failed));
    let rec = e.rec();
    assert_eq!(rec.send, SendState::Failed(1));
    assert!(rec.no_auto);
    let r2 = e.run();
    resolve(&e, &r2, CrashReportDecision::Auto { send: true }).await;
    assert_eq!(r2.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 1);
}

/// 보내는 중에 또 불린 flush는 같은 보고를 겹쳐 보내지 않고, 끝난 뒤 한 번 더 판정한다
#[tokio::test(start_paused = true)]
async fn overlapping_flush_sends_once() {
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    e.seed(&record(SendState::Pending));
    let r = e.run();
    let gate = e.hold_next_refresh();
    e.api.push_crash(Reply::Now(Ok(())));
    e.api.push_crash(Reply::Now(Ok(())));
    let before = e.refresh_calls();
    let (a, b) = tokio::join!(r.sender.flush(&e.settings), async {
        e.wait_calls(is_refresh, before + 1).await;
        let b = r.sender.flush(&e.settings).await;
        gate.notify_one();
        b
    });
    assert_eq!(a, Some(CrashSendOutcome::Sent));
    assert_eq!(b, None);
    assert_eq!(e.crash_calls(), 1);
    assert_eq!(e.rec().send, SendState::Sent);
}

/// 보내는 중에 겹친 flush는 끝난 뒤 다시 판정하고(세션이 없으면 그대로 멈춤), 세션 없음으로 끝난 건별 송신은 대기를 지킨다
#[tokio::test(start_paused = true)]
async fn overlapping_flush_keeps_once_on_no_session() {
    let e = Env::signed_in().await;
    e.seed(&record(SendState::Pending));
    let r = e.run();
    resolve(&e, &r, once(true, false)).await;
    // 첫 갱신은 세션을 잃게(401) 잡아 두고, 그 사이 또 불린 flush가 끝난 뒤 다시 판정하게 한다
    e.clock.advance(Duration::hours(30));
    let gate = Arc::new(Notify::new());
    e.api
        .push_refresh(Reply::Hold(gate.clone(), Err(worker(401, "invalid_token"))));
    let before = e.refresh_calls();
    let (a, b) = tokio::join!(r.sender.flush(&e.settings), async {
        e.wait_calls(is_refresh, before + 1).await;
        let b = r.sender.flush(&e.settings).await;
        gate.notify_one();
        b
    });
    assert_eq!(b, None);
    assert_eq!(a, Some(CrashSendOutcome::NoSession));
    assert_eq!(e.crash_calls(), 0);
    // 이번 건 대기는 그대로라 세션이 다시 서면 보낼 수 있다
    assert_eq!(e.rec().send, SendState::Pending);
    assert!(e.rec().no_auto);
    assert_eq!(
        e.refresh_calls(),
        before + 1,
        "다시 판정해도 세션이 없으면 갱신을 더 내지 않는다"
    );
}

/// 태스크 패닉(앱은 정상 종료) → 기록 없음·대기열 0, f1 기록(비정상 종료) → 1건(AC-F2-13, DC-F2.11)
#[tokio::test(start_paused = true)]
async fn only_f1_records_are_sent() {
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    std::fs::create_dir_all(e.data()).unwrap();
    // 실행 1: 태스크가 패닉했지만(패닉 기록) 앱은 정상 종료
    let run1 = CrashRun::begin(&e.data(), T);
    let note = PanicNote {
        run_id: run1.run_id().to_owned(),
        location: Some("crates/shell/src/manager.rs:1".into()),
        at: T,
    };
    std::fs::write(
        e.data().join(PANIC_NOTE_FILE),
        serde_json::to_vec(&note).unwrap(),
    )
    .unwrap();
    run1.finish(ExitPath::AppExit);
    // 실행 2: 기록 없음 → 보낼 것 없음
    let run2 = CrashRun::begin(&e.data(), T + 10);
    assert!(run2.record().is_none());
    let r = e.run();
    assert_eq!(r.sender.preview(), None);
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 0);
    // 실행 2가 표지 없이 끝남(비정상) → 실행 3에 f1 기록 → 1건
    let run3 = CrashRun::begin(&e.data(), T + 20);
    assert!(run3.record().is_some());
    let r = e.run();
    e.api.push_crash(Reply::Now(Ok(())));
    assert_eq!(
        r.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::Sent)
    );
    assert_eq!(e.crash_calls(), 1);
    let body: serde_json::Value = serde_json::from_str(&e.api.crash_bodies()[0]).unwrap();
    assert_eq!(body["kind"], serde_json::json!("unknown"));
    assert_eq!(body["location"], serde_json::Value::Null);
}

/// 미리 보기 문자열 == 가짜 Worker가 받은 본문(바이트 그대로), 키 목록 == Worker 스키마(AC-F2-14 rust 몫)
#[tokio::test(start_paused = true)]
async fn preview_equals_sent_body() {
    let e = Env::signed_in().await;
    e.settings.set_crash_report_auto(true).unwrap();
    for exit in [
        CrashExit::Panic {
            panicked_at: T,
            location: Some(r"crates/core/src/hls.rs:77".into()),
        },
        CrashExit::Panic {
            panicked_at: T,
            location: Some("tokio-1.40.0/src/runtime/mod.rs:3".into()),
        },
        CrashExit::Unknown { detected_at: T },
    ] {
        e.seed(&CrashRecord {
            exit,
            ..record(SendState::Pending)
        });
        let r = e.run();
        let preview = r.sender.preview().unwrap();
        e.api.push_crash(Reply::Now(Ok(())));
        r.sender.flush(&e.settings).await;
        assert_eq!(e.api.crash_bodies().last(), Some(&preview));
        let v: serde_json::Value = serde_json::from_str(&preview).unwrap();
        let keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
        let mut sorted = keys.clone();
        sorted.sort_unstable();
        assert_eq!(
            sorted,
            [
                "appVersion",
                "arch",
                "format",
                "kind",
                "location",
                "os",
                "osVersion"
            ]
        );
    }
    // 보낸 access는 세션의 것
    let calls = e.api.calls();
    assert!(
        calls
            .iter()
            .any(|c| matches!(c, Call::CrashReport { access, .. } if access.starts_with("cda_")))
    );
}

/// 기록 파일 모양: 대기열 밖 표시는 참일 때만 싣고, 없는 파일(F1-M1 모양)은 거짓으로 읽는다
#[test]
fn no_auto_field_shape() {
    let plain = serde_json::to_string(&record(SendState::Pending)).unwrap();
    assert!(!plain.contains("noAuto"), "{plain}");
    let back: CrashRecord = serde_json::from_str(&plain).unwrap();
    assert!(!back.no_auto);
    let marked = CrashRecord {
        no_auto: true,
        ..record(SendState::Failed(1))
    };
    let text = serde_json::to_string(&marked).unwrap();
    assert!(
        text.ends_with(r#""send":{"failed":1},"noAuto":true}"#),
        "{text}"
    );
    assert_eq!(serde_json::from_str::<CrashRecord>(&text).unwrap(), marked);
}

/// B6·흔적 줄이 읽는 모양(f1 [사양 보충 S-1]): 종류·시각·위치·확인·송신 상태만, 경로·실행 ID·대기열 표시 없음.
/// 확인·송신 상태가 바뀐 뒤 다시 읽으면 바뀐 값이다(파일에서 읽는다)
#[tokio::test(start_paused = true)]
async fn notice_shape_follows_record() {
    let e = Env::signed_out();
    let r = e.run();
    assert_eq!(r.sender.notice(), None, "기록 없음 → 안내 없음");
    e.seed(&record(SendState::Pending));
    let v = serde_json::to_value(r.sender.notice().unwrap()).unwrap();
    assert_eq!(
        v,
        serde_json::json!({
            "crash": { "exit": "panic", "panickedAt": T, "location": "crates/shell/src/app.rs:42" },
            "acknowledged": false,
            "send": "pending",
            "autoEligible": true,
        })
    );
    e.seed(&CrashRecord {
        exit: CrashExit::Unknown { detected_at: T },
        no_auto: true,
        ..record(SendState::Failed(2))
    });
    let v = serde_json::to_value(r.sender.notice().unwrap()).unwrap();
    assert_eq!(
        v,
        serde_json::json!({
            "crash": { "exit": "unknown", "detectedAt": T },
            "acknowledged": false,
            "send": "failed",
            "autoEligible": false,
        })
    );
    for (s, want) in [(SendState::Sent, "sent"), (SendState::Declined, "declined")] {
        e.seed(&record(s));
        assert_eq!(
            serde_json::to_value(r.sender.notice().unwrap()).unwrap()["send"],
            want
        );
    }
}

/// B6 [×](DC-F1.5, AF-04): 확인 표시만 참이 되고 송신 상태·대기열 표시는 그대로, 다음 실행도 확인된 채다.
/// 기록이 없으면 아무것도 쓰지 않는다. 쓰기 실패 뒤 이번 실행만 숨기는 것([사양 보충 S-2])은 프런트 시험이 본다
#[tokio::test(start_paused = true)]
async fn acknowledge_keeps_send_state() {
    let e = Env::signed_out();
    let r = e.run();
    r.sender.acknowledge().unwrap();
    assert!(e.store().record().is_none(), "기록 없음 → 파일 없음");
    let before = CrashRecord {
        no_auto: true,
        ..record(SendState::Failed(1))
    };
    e.seed(&before);
    r.sender.acknowledge().unwrap();
    assert_eq!(
        e.rec(),
        CrashRecord {
            acknowledged: true,
            ..before.clone()
        }
    );
    // 다음 실행(같은 데이터 폴더, 새 송신기)
    let next = e.run();
    assert!(next.sender.notice().unwrap().acknowledged);
    // 두 번 눌러도 같다
    next.sender.acknowledge().unwrap();
    assert!(e.rec().acknowledged);
}

/// B6 본문 갈래의 재료(리뷰 D1, 구현 중 변경 171): 자동 보내기가 켜져 있다면 이 기록을 자동 규칙으로 보내는가.
/// 건별 선택(`no_auto`)·실패 상한·보냄·안 보냄·Worker 없는 빌드는 거짓이다. 설정 자체는 보지 않는다(켜고 끄는 것은 프런트가 함께 본다)
#[tokio::test(start_paused = true)]
async fn notice_auto_eligible_table() {
    let e = Env::signed_out();
    let r = e.run();
    let eligible = |rec: CrashRecord| {
        e.seed(&rec);
        r.sender.notice().unwrap().auto_eligible
    };
    let no_auto = |s| CrashRecord {
        no_auto: true,
        ..record(s)
    };
    let table = [
        (record(SendState::Pending), true),
        (record(SendState::Failed(1)), true),
        (record(SendState::Failed(AUTO_MAX_FAILURES - 1)), true),
        (record(SendState::Failed(AUTO_MAX_FAILURES)), false),
        (record(SendState::Sent), false),
        (record(SendState::Declined), false),
        (no_auto(SendState::Pending), false),
        (no_auto(SendState::Failed(1)), false),
    ];
    for (rec, want) in table {
        assert_eq!(eligible(rec.clone()), want, "{rec:?}");
    }
    assert!(!e.auto(), "설정과 무관");
    // Worker 없는 빌드는 보내지 않는다
    e.seed(&record(SendState::Pending));
    assert!(
        !e.run_with(true, false)
            .sender
            .notice()
            .unwrap()
            .auto_eligible
    );
}

/// 켬 표지가 꺼진 OS(리뷰 D2, 구현 중 변경 171): 자동 보내기가 켜져 있고 세션이 서 있어도 기록을 보내지 않고
/// 안내·미리 보기도 없다(볼 자리 없이 앱 밖으로 나가지 않는다). 같은 폴더를 표지가 켜진 실행이 열면 그때 보낸다
#[tokio::test(start_paused = true)]
async fn unverified_os_shows_and_sends_nothing() {
    let e = Env::signed_in().await;
    e.seed(&record(SendState::Pending));
    let r = e.run_with(false, true);
    assert!(
        resolve(&e, &r, CrashReportDecision::Auto { send: true })
            .await
            .crash_report_auto
    );
    assert_eq!(r.sender.notice(), None);
    assert_eq!(r.sender.preview(), None);
    assert_eq!(r.sender.flush(&e.settings).await, None);
    assert_eq!(e.crash_calls(), 0);
    assert_eq!(e.rec().send, SendState::Pending, "기록은 그대로");
    // 대조군: 표지가 켜진 실행
    let v = e.run();
    let preview = v.sender.preview().expect("미리 보기");
    e.api.push_crash(Reply::Now(Ok(())));
    assert_eq!(
        v.sender.flush(&e.settings).await,
        Some(CrashSendOutcome::Sent)
    );
    assert_eq!(e.api.crash_bodies(), [preview]);
}

/// 이 프로세스의 환경(`ReportEnv::current`): 앱 버전은 받은 값, OS·아키텍처는 빌드 대상 이름, OS 버전은 정보 절과 같은
/// 값이다. 이 OS가 Worker가 아는 OS면 그 환경으로 본문을 만들 수 있다
#[test]
fn report_env_current_is_this_process() {
    let env = ReportEnv::current("1.2.3");
    assert_eq!(env.app_version, "1.2.3");
    assert_eq!(env.os, std::env::consts::OS);
    assert_eq!(env.arch, std::env::consts::ARCH);
    assert_eq!(env.os_version, chzzk_shell::system_info::os_version());
    if chzzk_shell::crash_send::report_os(&env.os).is_some() {
        assert!(chzzk_shell::crash_send::report_body(&record(SendState::Pending), &env).is_some());
    }
}

/// 송신기의 `Debug`는 로그인 서비스 유무와 켬 표지만 보인다(기록·세션 값을 싣지 않는다)
#[tokio::test(start_paused = true)]
async fn sender_debug_shows_only_flags() {
    let e = Env::signed_out();
    e.seed(&record(SendState::Pending));
    assert_eq!(
        format!("{:?}", e.run_with(true, false).sender),
        "CrashSender { auth: false, verified: true, .. }"
    );
    let text = format!("{:?}", e.run_with(false, true).sender);
    assert_eq!(text, "CrashSender { auth: true, verified: false, .. }");
    assert!(!text.contains("aaaa"), "실행 ID가 섞였다");
}
