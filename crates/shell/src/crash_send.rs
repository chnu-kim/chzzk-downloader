//! 크래시 보고 송신(UI 개편 f2, 결정 DC-F2.3·F2.5·F2.6·F2.7·F2.11·F2.12·F2.14, 앱 설계 구현 중 변경 148).
//!
//! - 입력은 f1 크래시 기록(`crash::CrashRecord`) 하나다. 태스크 패닉·JS 오류는 기록이 없으므로 보낼 것도 없다(DC-F2.11).
//! - 본문은 [`report_body`] 한 곳이 만든다. 미리 보기([`CrashSender::preview`])와 보내는 바이트가 같다(DC-F2.12).
//!   허용 목록 필드만: 형식 판·앱 버전·OS 종류·OS 판(앞쪽 숫자·점만)·arch·크래시 종류·패닉 위치(작업 공간 밖이면 `external`).
//!   payload·로그·경로·클라이언트 시각·실행 ID·세션은 없다(DC-F2.3·F2.8).
//! - 보내는 때는 GUI 실행의 세션이 선 뒤 셸이다. 패닉 훅·시작 실패·종료 중에는 보내지 않고(DC-F2.6·F2.14), 명령줄은
//!   이 모듈을 쓰지 않는다. 훅 모듈(`crash.rs`)은 네트워크 타입을 모른다.
//! - 자동 동의 보고만 다음 실행에서 다시 보낸다: 실행마다 한 번, 실패가 [`AUTO_MAX_FAILURES`]번 쌓이면 대기열에서 빠진다.
//!   건별 동의(D10 "이번 건", 확인란 해제)는 그 실행 안에서만 한 번 보내고, 실패하면 다시 보내지 않는다(DC-F2.7).
//!   철회(설정 스위치 끔)는 즉시 대기열을 0으로 만든다.
//! - 이 OS의 B6 켬 표지(`crash::crash_notice_enabled`, DC-F1.3)가 꺼져 있으면 안내(`notice`)·미리 보기·송신이 모두 없다.
//!   실기 전 판정은 로그아웃을 크래시로 셀 수 있고, 화면에서 볼 자리(흔적 줄·그 아래 미리 보기, M-4) 없이 기록이
//!   앱 밖으로 나가지 않게 한다(앱 설계 구현 중 변경 404).

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::Serialize;

use crate::auth::{AuthService, Clock, CrashSendOutcome, WorkerApi};
use crate::crash::{
    CrashExit, CrashFinisher, CrashRecord, CrashStore, EXTERNAL_LOCATION, SendState,
};
use crate::dto::{CrashNoticeDto, CrashReportDecision, CrashReportResolved};
use crate::error::AppError;
use crate::services::SettingsService;
use crate::system_info;

/// 보고 형식 판(Worker `CRASH_FORMATS`가 아는 판).
pub const REPORT_FORMAT: u32 = 1;

/// 자동 동의 보고의 실패 상한: 실패가 이만큼 쌓이면 대기열에서 빠진다(보고당 3회, DC-F2.6).
pub const AUTO_MAX_FAILURES: u32 = 3;

/// OS 판·arch를 모를 때의 값.
pub const UNKNOWN: &str = "unknown";

/// 위치 문자열 길이 상한(Worker `LOCATION_MAX`와 같다).
const LOCATION_MAX: usize = 200;

/// 본문에 싣는 실행 환경(앱 버전·OS·arch). 앱 셸은 [`ReportEnv::current`]로 만든다.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ReportEnv {
    /// 앱 패키지 버전(SemVer)
    pub app_version: String,
    /// `std::env::consts::OS` 값
    pub os: String,
    /// `system_info::os_version()` 값(정제 전 모양 그대로 받아 [`os_version_digits`]로 거른다)
    pub os_version: Option<String>,
    /// `std::env::consts::ARCH` 값
    pub arch: String,
}

impl ReportEnv {
    /// 이 프로세스의 환경.
    pub fn current(app_version: &str) -> Self {
        ReportEnv {
            app_version: app_version.to_owned(),
            os: std::env::consts::OS.to_owned(),
            os_version: system_info::os_version(),
            arch: std::env::consts::ARCH.to_owned(),
        }
    }
}

/// 보내는 본문. 필드 순서가 곧 바이트 순서다(Worker `CRASH_BODY_KEYS`와 같은 키 집합).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Body<'a> {
    format: u32,
    app_version: &'a str,
    os: &'static str,
    os_version: String,
    arch: String,
    kind: &'static str,
    location: Option<String>,
}

/// 크래시 기록 → 보낼 본문(JSON 한 줄). 보낼 수 없는 환경(Worker가 모르는 OS, SemVer가 아닌 앱 버전)이면 `None`.
pub fn report_body(rec: &CrashRecord, env: &ReportEnv) -> Option<String> {
    let os = report_os(&env.os)?;
    if !is_semver(&env.app_version) {
        return None;
    }
    let (kind, location) = match &rec.exit {
        CrashExit::Panic { location, .. } => ("panic", location.as_deref()),
        CrashExit::Unknown { .. } => ("unknown", None),
    };
    let body = Body {
        format: REPORT_FORMAT,
        app_version: &env.app_version,
        os,
        os_version: os_version_digits(env.os_version.as_deref()),
        arch: report_arch(&env.arch),
        kind,
        location: location.map(send_location),
    };
    serde_json::to_string(&body).ok()
}

/// Worker가 받는 OS 이름(`windows`·`macos`·`linux`). 그 밖은 보내지 않는다.
pub fn report_os(os: &str) -> Option<&'static str> {
    match os {
        "windows" => Some("windows"),
        "macos" => Some("macos"),
        "linux" => Some("linux"),
        _ => None,
    }
}

/// OS 판: 앞쪽의 숫자·점만(숫자 마디 최대 4개, 마디당 9자리). 앞이 숫자가 아니거나 비면 [`UNKNOWN`]
/// (Linux의 `ubuntu 22.04`처럼 배포판 이름이 앞에 오는 값도 `unknown`이다: 이름은 싣지 않는다).
pub fn os_version_digits(v: Option<&str>) -> String {
    let lead: String = v
        .unwrap_or("")
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    let parts: Vec<&str> = lead
        .split('.')
        .take_while(|p| !p.is_empty() && p.len() <= 9)
        .take(4)
        .collect();
    if parts.is_empty() {
        UNKNOWN.to_owned()
    } else {
        parts.join(".")
    }
}

/// arch: 소문자·숫자·`_` 1~16자만 그대로, 아니면 [`UNKNOWN`].
fn report_arch(a: &str) -> String {
    let ok = !a.is_empty()
        && a.len() <= 16
        && a.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
    if ok { a.to_owned() } else { UNKNOWN.to_owned() }
}

/// 패닉 위치(f1 정규화 값 `<경로>:<줄>`)를 작업 공간 접두사로 다시 거른다(DC-F2.3): `crates/…/x.rs:줄`·
/// `app/src-tauri/…/x.rs:줄`만 그대로, 그 밖(registry·표준 라이브러리·`external`·모양이 다른 값)은 `external`.
pub fn send_location(loc: &str) -> String {
    if is_workspace_location(loc) {
        loc.to_owned()
    } else {
        EXTERNAL_LOCATION.to_owned()
    }
}

/// Worker `LOCATION` 정규식과 같은 모양인지: `(crates|app/src-tauri)(/<마디>){1,12}.rs:<1~7자리, 0으로 시작 안 함>`,
/// 마디는 영숫자·`_`·`-`로 시작하고 영숫자·`_`·`.`·`-` 64자 이하. 전체 200자 이하.
fn is_workspace_location(loc: &str) -> bool {
    if loc.len() > LOCATION_MAX {
        return false;
    }
    let Some((path, line)) = loc.rsplit_once(':') else {
        return false;
    };
    let line_ok = (1..=7).contains(&line.len())
        && line.bytes().all(|b| b.is_ascii_digit())
        && !line.starts_with('0');
    let Some(file) = path.strip_suffix(".rs") else {
        return false;
    };
    let rest = if let Some(r) = file.strip_prefix("crates/") {
        r
    } else if let Some(r) = file.strip_prefix("app/src-tauri/") {
        r
    } else {
        return false;
    };
    // 마지막 마디는 `.rs`를 뗀 이름이라 원래 마디 길이(+3)로 잰다
    let segs: Vec<&str> = rest.split('/').collect();
    let n = segs.len();
    let seg_ok = |s: &str, extra: usize| {
        let b = s.as_bytes();
        !b.is_empty()
            && b.len() + extra <= 64
            && (b[0].is_ascii_alphanumeric() || matches!(b[0], b'_' | b'-'))
            && b.iter()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'.' | b'-'))
    };
    line_ok
        && (1..=12).contains(&n)
        && segs
            .iter()
            .enumerate()
            .all(|(i, s)| seg_ok(s, if i + 1 == n { 3 } else { 0 }))
}

/// Worker `APP_VERSION` 모양(`X.Y.Z` + 선택 `-pre`, 각 수 6자리 이하, 앞자리 0 없음)인지.
fn is_semver(v: &str) -> bool {
    let (core, pre) = match v.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (v, None),
    };
    let nums: Vec<&str> = core.split('.').collect();
    let num_ok = |s: &&str| {
        (1..=6).contains(&s.len())
            && s.bytes().all(|b| b.is_ascii_digit())
            && (s.len() == 1 || !s.starts_with('0'))
    };
    let pre_ok = pre.is_none_or(|p| {
        let ids: Vec<&str> = p.split('.').collect();
        ids.len() <= 4
            && ids.iter().all(|i| {
                (1..=20).contains(&i.len())
                    && i.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            })
    });
    nums.len() == 3 && nums.iter().all(num_ok) && pre_ok
}

/// 자동 규칙의 대기열에 있는가: 자동 동의가 유효하고, 건별·철회로 뺀 보고가 아니고, 미정이거나 실패가 상한 아래.
pub fn auto_queued(rec: &CrashRecord, auto_effective: bool) -> bool {
    auto_effective
        && !rec.no_auto
        && match rec.send {
            SendState::Pending => true,
            SendState::Failed(n) => n < AUTO_MAX_FAILURES,
            SendState::Sent | SendState::Declined => false,
        }
}

/// 이 실행의 송신 상태(메모리). 잠금은 판정·기록 쓰기에만 잡고 네트워크 구간에는 잡지 않는다
/// (끔이 보내는 중인 송신을 기다리지 않고 즉시 돌아오게, F2-M3 리뷰 D1).
#[derive(Debug, Default)]
struct RunQueue {
    /// 건별 동의 보고가 이 실행 안에서 보낼 차례를 기다린다
    once: bool,
    /// 이 실행에서 자동 규칙으로 이미 한 번 보냈다(성공·실패 무관, 재시도는 다음 실행)
    auto_tried: bool,
    /// 한 건을 보내는 중(잠금 밖). 그동안 온 `flush`는 `again`만 세우고 돌아간다(같은 보고를 두 번 보내지 않게)
    in_flight: bool,
    /// 보내는 중에 `flush`가 또 불렸다: 끝난 뒤 한 번 더 판정한다(세션이 막 선 신호를 잃지 않게)
    again: bool,
    /// 끔(철회) 횟수. 고른 뒤 보내기 직전까지 바뀌면 보내지 않는다
    revoked: u64,
}

/// 보내려고 고른 한 건(잠금 밖으로 가지고 나간다).
struct Claim {
    run_id: String,
    send: SendState,
    once: bool,
    body: String,
    revoked: u64,
}

/// 보내는 중 표시를 푸는 손잡이. 송신 future가 중간에 버려져도(런타임 종료) 표시가 남지 않게 한다.
struct InFlight<'a> {
    run: &'a Mutex<RunQueue>,
    armed: bool,
}

impl Drop for InFlight<'_> {
    fn drop(&mut self) {
        if self.armed {
            lock(self.run).in_flight = false;
        }
    }
}

fn lock(m: &Mutex<RunQueue>) -> MutexGuard<'_, RunQueue> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// 종료가 시작됐는지 알려 주는 함수(앱 셸의 종료 중 표시). 이 값이 참이거나 끝 표지가 쓰였으면 보내지 않는다.
pub type ClosingFn = Box<dyn Fn() -> bool + Send + Sync>;

/// GUI 실행 하나의 크래시 보고 송신기.
pub struct CrashSender<A: WorkerApi, C: Clock> {
    store: CrashStore,
    env: ReportEnv,
    /// 로그인 서비스(Worker 없는 빌드는 `None`: 보내지 않는다, DC-F2.9)
    auth: Option<Arc<AuthService<A, C>>>,
    finisher: CrashFinisher,
    closing: ClosingFn,
    /// 이 OS의 B6 켬 표지(DC-F1.3). 거짓이면 안내·미리 보기·송신이 없다(구현 중 변경 404)
    verified: bool,
    run: Mutex<RunQueue>,
}

impl<A: WorkerApi, C: Clock> std::fmt::Debug for CrashSender<A, C> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CrashSender")
            .field("auth", &self.auth.is_some())
            .field("verified", &self.verified)
            .finish_non_exhaustive()
    }
}

impl<A: WorkerApi, C: Clock> CrashSender<A, C> {
    /// `store`는 이 실행의 데이터 폴더, `finisher`는 이 실행의 끝 표지 손잡이(쓰였으면 종료 중으로 본다),
    /// `verified`는 이 OS의 B6 켬 표지(`crash::crash_notice_enabled`, 시험은 켠 OS를 흉내 낸다).
    pub fn new(
        store: CrashStore,
        env: ReportEnv,
        auth: Option<Arc<AuthService<A, C>>>,
        finisher: CrashFinisher,
        closing: ClosingFn,
        verified: bool,
    ) -> Self {
        CrashSender {
            store,
            env,
            auth,
            finisher,
            closing,
            verified,
            run: Mutex::new(RunQueue::default()),
        }
    }

    /// 안내·미리 보기·송신이 볼 기록. 켬 표지가 꺼진 OS는 없다(구현 중 변경 404)
    fn record(&self) -> Option<CrashRecord> {
        if !self.verified {
            return None;
        }
        self.store.record()
    }

    /// 지금 기록을 보낸다면 보낼 본문(D10 펼침·정보 절 자동 판 미리 보기, DC-F2.12). 기록이 없으면 `None`.
    pub fn preview(&self) -> Option<String> {
        self.record().and_then(|r| report_body(&r, &self.env))
    }

    /// 지금 기록을 프런트 모양으로(`AppInfo.crashNotice`, f1 [사양 보충 S-1]). 기록이 없거나 켬 표지가 꺼진 OS면 `None`.
    /// 파일에서 읽으므로 확인·송신 상태가 바뀐 뒤의 값이다.
    pub fn notice(&self) -> Option<CrashNoticeDto> {
        self.record()
            .map(|r| CrashNoticeDto::from_record(&r, self.auto_eligible(&r)))
    }

    /// 자동 보내기가 켜져 있다면 이 기록을 자동 규칙으로 보내는가(설정은 보지 않는다, B6 본문 갈래, 구현 중 변경 404).
    /// [`claim`](Self::claim)이 자동 건을 고르는 조건에서 설정·이 실행의 시도 여부만 뺀 것이다
    fn auto_eligible(&self, rec: &CrashRecord) -> bool {
        self.auth.is_some() && auto_queued(rec, true) && report_body(rec, &self.env).is_some()
    }

    /// B6 [×]: 기록의 확인 표시를 참으로 쓴다(DC-F1.5, AF-04). 기록이 없거나 이미 확인했으면 아무것도 하지 않는다.
    /// 송신 결과 쓰기와 같은 대기열 잠금 안에서 읽고 써 송신 상태를 덮지 않는다. 쓰기에 실패하면 오류
    /// (프런트는 이번 실행 동안만 숨긴다, [사양 보충 S-2])
    pub fn acknowledge(&self) -> Result<(), AppError> {
        let _q = lock(&self.run);
        if let Some(mut rec) = self.store.record().filter(|r| !r.acknowledged) {
            rec.acknowledged = true;
            self.store.save_record(&rec)?;
        }
        Ok(())
    }

    fn closing(&self) -> bool {
        self.finisher.finished().is_some() || (self.closing)()
    }

    /// 보낼 것이 있으면 한 건 보낸다(세션이 선 뒤·결정 직후 앱 셸이 부른다). 자동 동의 유효값은 고를 때와 보내기 직전에
    /// `settings`에서 다시 읽는다(부르는 쪽이 미리 읽은 값은 끔 뒤에 낡는다, F2-M3 리뷰 D2). 보내려 했으면 그 결과,
    /// 보낼 것이 없거나 종료 중이거나 다른 `flush`가 보내는 중이면 `None`.
    ///
    /// 대기열 잠금은 고르기·결과 쓰기에만 잡는다. 네트워크(세션 갱신·송신)는 잠금 밖이라 끔(`resolve`)이 기다리지 않고,
    /// 그 사이 끔이 오면 보내기 직전 확인에서 멈춘다(F2-M3 리뷰 D1).
    pub async fn flush(&self, settings: &SettingsService) -> Option<CrashSendOutcome> {
        let mut last = None;
        loop {
            let claim = {
                let mut q = lock(&self.run);
                if q.in_flight {
                    q.again = true;
                    return last;
                }
                q.again = false;
                let Some(claim) = self.claim(&mut q, settings) else {
                    return last;
                };
                q.in_flight = true;
                claim
            };
            let mut guard = InFlight {
                run: &self.run,
                armed: true,
            };
            let out = match self.auth.as_ref() {
                // 세션 확인(갱신)을 기다리는 사이 종료·끔이 왔을 수 있다: 보내기 직전에 한 번 더 본다
                Some(auth) => {
                    auth.send_crash_report_if(&claim.body, || self.still_wanted(&claim, settings))
                        .await
                }
                None => CrashSendOutcome::NoSession,
            };
            let again = {
                let mut q = lock(&self.run);
                self.settle(&mut q, &claim, out);
                q.in_flight = false;
                guard.armed = false;
                std::mem::take(&mut q.again)
            };
            last = Some(out);
            if !again {
                return last;
            }
        }
    }

    /// 지금 보낼 한 건을 고른다(잠금 안). 건별 동의는 고르는 순간 대기에서 뺀다(세션 없음이면 [`settle`](Self::settle)이
    /// 되돌린다)
    fn claim(&self, q: &mut RunQueue, settings: &SettingsService) -> Option<Claim> {
        if self.closing() {
            return None;
        }
        self.auth.as_ref()?;
        let rec = self.record()?;
        let once = q.once && rec.no_auto && rec.send == SendState::Pending;
        let auto = !once && !q.auto_tried && auto_queued(&rec, settings.crash_report_auto());
        if !once && !auto {
            return None;
        }
        let Some(body) = report_body(&rec, &self.env) else {
            tracing::warn!(os = %self.env.os, "크래시 보고를 만들 수 없는 환경이라 보내지 않음");
            return None;
        };
        if once {
            q.once = false;
        }
        Some(Claim {
            run_id: rec.run_id,
            send: rec.send,
            once,
            body,
            revoked: q.revoked,
        })
    }

    /// 보내기 직전 확인: 종료 중이 아니고, 고른 뒤 끔이 없었고, 자동 건이면 자동 동의가 아직 유효하다
    fn still_wanted(&self, claim: &Claim, settings: &SettingsService) -> bool {
        !self.closing()
            && lock(&self.run).revoked == claim.revoked
            && (claim.once || settings.crash_report_auto())
    }

    /// 결과를 기록한다(잠금 안). 세션 없음(멈춤 포함)은 대기열을 그대로 둔다
    fn settle(&self, q: &mut RunQueue, claim: &Claim, out: CrashSendOutcome) {
        let revoked = q.revoked != claim.revoked;
        let next = match out {
            CrashSendOutcome::NoSession => {
                if claim.once && !revoked {
                    q.once = true;
                }
                return;
            }
            CrashSendOutcome::Sent => SendState::Sent,
            CrashSendOutcome::Failed if claim.once => SendState::Failed(1),
            CrashSendOutcome::Failed => match claim.send {
                SendState::Failed(n) => SendState::Failed(n.saturating_add(1)),
                _ => SendState::Failed(1),
            },
        };
        if !claim.once {
            q.auto_tried = true;
        }
        if let Some(mut r) = self.store.record().filter(|r| r.run_id == claim.run_id) {
            r.send = next;
            // 보내는 중에 끈 자동 보고가 실패했으면 끔이 한 것처럼 대기열에서 뺀다(다시 켜도 보내지 않는다)
            if revoked && !claim.once && matches!(next, SendState::Failed(_)) {
                r.no_auto = true;
            }
            self.save(&r);
        }
    }

    fn save(&self, r: &CrashRecord) {
        if let Err(e) = self.store.save_record(r) {
            tracing::warn!(error = %e, "크래시 기록의 송신 상태를 쓰지 못함");
        }
    }

    /// `resolve_crash_report`(D10 결과·스위치 끔). 설정 두 키와 기록의 송신 상태만 바꾸고, 보내기는 호출한 쪽이
    /// 뒤이어 [`flush`](Self::flush)로 한다(command가 네트워크를 기다리지 않게). 대기열 잠금을 네트워크 동안 쥐는 곳이
    /// 없으므로 보내는 중이어도 곧바로 돌아온다.
    pub async fn resolve(
        &self,
        settings: &SettingsService,
        decision: CrashReportDecision,
    ) -> Result<CrashReportResolved, AppError> {
        let mut q = lock(&self.run);
        match decision {
            CrashReportDecision::Once { send, auto_future } => {
                // B6가 묻는 기록: 미정이고 건별로 이미 고르지 않은 것
                let mut rec = self
                    .store
                    .record()
                    .filter(|r| r.send == SendState::Pending && !r.no_auto)
                    .ok_or_else(|| AppError::invalid_input("보낼지 정할 크래시 기록이 없습니다"))?;
                if !send {
                    rec.send = SendState::Declined;
                    self.store.save_record(&rec)?;
                } else if auto_future {
                    // 이 건은 자동 규칙으로 보낸다(실패하면 다음 실행에서 다시)
                    settings.set_crash_report_auto(true)?;
                } else {
                    rec.no_auto = true;
                    self.store.save_record(&rec)?;
                    q.once = true;
                }
            }
            CrashReportDecision::Auto { send } => {
                if send {
                    settings.set_crash_report_auto(true)?;
                }
            }
            CrashReportDecision::Off => {
                settings.set_crash_report_auto(false)?;
                q.once = false;
                q.revoked = q.revoked.wrapping_add(1);
                // 자동 재시도를 기다리던 실패 보고는 대기열에서 뺀다(다시 켜도 보내지 않는다). 미정은 미정으로 남아
                // B6가 다시 묻는다
                if let Some(mut rec) = self
                    .store
                    .record()
                    .filter(|r| matches!(r.send, SendState::Failed(_)) && !r.no_auto)
                {
                    rec.no_auto = true;
                    self.store.save_record(&rec)?;
                }
            }
        }
        Ok(CrashReportResolved {
            crash_report_auto: settings.crash_report_auto(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env() -> ReportEnv {
        ReportEnv {
            app_version: "0.3.0".into(),
            os: "windows".into(),
            os_version: Some("10.0.26100".into()),
            arch: "x86_64".into(),
        }
    }

    fn panic_rec(location: Option<&str>) -> CrashRecord {
        CrashRecord {
            exit: CrashExit::Panic {
                panicked_at: 1_900_000_000,
                location: location.map(str::to_owned),
            },
            run_id: "ab".repeat(16),
            acknowledged: false,
            send: SendState::Pending,
            no_auto: false,
        }
    }

    /// 본문 모양 고정: 키 순서·값, 시각·실행 ID·확인 여부는 없다(DC-F2.3·F2.8)
    #[test]
    fn body_shape_is_fixed() {
        let b = report_body(&panic_rec(Some("crates/shell/src/app.rs:12")), &env()).unwrap();
        assert_eq!(
            b,
            r#"{"format":1,"appVersion":"0.3.0","os":"windows","osVersion":"10.0.26100","arch":"x86_64","kind":"panic","location":"crates/shell/src/app.rs:12"}"#
        );
        let u = CrashRecord {
            exit: CrashExit::Unknown {
                detected_at: 1_900_000_000,
            },
            ..panic_rec(None)
        };
        let b = report_body(&u, &env()).unwrap();
        assert_eq!(
            b,
            r#"{"format":1,"appVersion":"0.3.0","os":"windows","osVersion":"10.0.26100","arch":"x86_64","kind":"unknown","location":null}"#
        );
        for banned in [
            "1900000000",
            "0123456789abcdef",
            "acknowledged",
            "runId",
            "send",
        ] {
            assert!(!b.contains(banned), "{banned}");
        }
        // 키 집합 = Worker CRASH_BODY_KEYS
        let v: serde_json::Value = serde_json::from_str(&b).unwrap();
        let keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
        let mut want = vec![
            "format",
            "appVersion",
            "os",
            "osVersion",
            "arch",
            "kind",
            "location",
        ];
        let mut got = keys.clone();
        got.sort_unstable();
        want.sort_unstable();
        assert_eq!(got, want);
    }

    /// 셸 직렬화(AC-F2-09): Windows `\` 위치 → `crates/…`, registry·표준 라이브러리 → `external`, OS 판 글자 섞임 →
    /// 숫자·점만 또는 unknown, 어느 칸에도 LEAK_SENTINEL이 실리지 않는다
    #[test]
    fn serialization_filters_values() {
        let sentinel = "LEAK_SENTINEL";
        // f1 정규화 → f2 재필터(정규화 함수와 이어서)
        let cases = [
            (r"crates\shell\src\app.rs", 7, "crates/shell/src/app.rs:7"),
            (r"app\src-tauri\src\lib.rs", 9, "app/src-tauri/src/lib.rs:9"),
            (
                "/home/u/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/tokio-1.40.0/src/runtime/mod.rs",
                3,
                "external",
            ),
            (
                "/rustc/0123456789abcdef0123456789abcdef01234567/library/core/src/option.rs",
                5,
                "external",
            ),
            (
                r"C:\Users\LEAK_SENTINEL\project\crates\shell\src\a.rs",
                1,
                "external",
            ),
        ];
        for (file, line, want) in cases {
            let loc = crate::crash::format_panic_location(file, line);
            let b = report_body(&panic_rec(Some(&loc)), &env()).unwrap();
            let v: serde_json::Value = serde_json::from_str(&b).unwrap();
            assert_eq!(v["location"], serde_json::json!(want), "{file}");
            assert!(!b.contains(sentinel), "{b}");
            assert!(!b.contains('\\'), "{b}");
        }
        // 모양이 다른 위치 값(손으로 고친 기록)도 external
        for bad in [
            "crates/../x.rs:1",
            "crates/x.rs:0",
            "crates/x.rs",
            "crates/.hidden/x.rs:1",
            "crates/x.txt:1",
            "src/main.rs:1",
            "external",
            "LEAK_SENTINEL",
            "crates/LEAK SENTINEL/x.rs:1",
        ] {
            assert_eq!(send_location(bad), EXTERNAL_LOCATION, "{bad}");
        }
        assert_eq!(
            send_location("crates/a/b.rs:1234567"),
            "crates/a/b.rs:1234567"
        );
        assert_eq!(send_location("crates/a/b.rs:12345678"), EXTERNAL_LOCATION);
        // OS 판
        for (raw, want) in [
            (Some("10.0.26100"), "10.0.26100"),
            (Some("15.1.0"), "15.1.0"),
            (Some("10.0.26100.1.2"), "10.0.26100.1"),
            (Some("14.2 (Build 23C64)"), "14.2"),
            (Some("22.04 LEAK_SENTINEL"), "22.04"),
            (Some("ubuntu 22.04"), "unknown"),
            (Some("LEAK_SENTINEL"), "unknown"),
            (Some(".5"), "unknown"),
            (Some("1234567890.1"), "unknown"),
            (Some(""), "unknown"),
            (None, "unknown"),
        ] {
            assert_eq!(os_version_digits(raw), want, "{raw:?}");
        }
        // arch·OS·앱 버전
        let e = ReportEnv {
            arch: "LEAK_SENTINEL".into(),
            os_version: Some("LEAK_SENTINEL 1".into()),
            ..env()
        };
        let b = report_body(&panic_rec(None), &e).unwrap();
        assert!(!b.contains(sentinel), "{b}");
        assert!(b.contains(r#""arch":"unknown""#), "{b}");
        for os in ["freebsd", "ios", ""] {
            let e = ReportEnv {
                os: os.into(),
                ..env()
            };
            assert!(report_body(&panic_rec(None), &e).is_none(), "{os}");
        }
        for ok in ["0.3.0", "1.20.300", "1.0.0-rc.1", "0.0.0-a-b.c.d.e"] {
            assert!(is_semver(ok), "{ok}");
        }
        for bad in [
            "0.3",
            "01.0.0",
            "1.0.0+build",
            "1.0.0-",
            "v1.0.0",
            "1.0.0-a.b.c.d.e",
            "LEAK_SENTINEL",
        ] {
            assert!(!is_semver(bad), "{bad}");
        }
    }

    /// 자동 대기열 판정 표
    #[test]
    fn auto_queue_table() {
        let with = |send, no_auto| CrashRecord {
            send,
            no_auto,
            ..panic_rec(None)
        };
        let table = [
            (SendState::Pending, false, true, true),
            (SendState::Pending, false, false, false),
            (SendState::Pending, true, true, false),
            (SendState::Failed(1), false, true, true),
            (SendState::Failed(2), false, true, true),
            (SendState::Failed(3), false, true, false),
            (SendState::Failed(1), true, true, false),
            (SendState::Sent, false, true, false),
            (SendState::Declined, false, true, false),
        ];
        for (send, no_auto, auto, want) in table {
            assert_eq!(
                auto_queued(&with(send, no_auto), auto),
                want,
                "{send:?} {no_auto} {auto}"
            );
        }
    }

    /// 훅 모듈은 네트워크를 모른다(AC-F2-12 정적 검사): `crash.rs`에 `WorkerApi`·reqwest·이 모듈 참조가 없다
    #[test]
    fn hook_module_has_no_network_imports() {
        let src = include_str!("crash.rs");
        for word in [
            "WorkerApi",
            "reqwest",
            "crash_send",
            "AuthService",
            "HttpWorkerApi",
        ] {
            assert!(!src.contains(word), "crash.rs에 {word}");
        }
    }

    /// 명령줄 송신 0(AC-F2-12, DC-F2.6·F2.14): 셸 명령줄 모듈은 송신 모듈·Worker 크래시 호출을 쓰지 않는다
    #[test]
    fn cli_modules_never_send() {
        for (name, src) in [
            ("cli/mod.rs", include_str!("cli/mod.rs")),
            ("cli/args.rs", include_str!("cli/args.rs")),
            ("cli/download.rs", include_str!("cli/download.rs")),
            ("cli/login.rs", include_str!("cli/login.rs")),
            ("cli/progress.rs", include_str!("cli/progress.rs")),
            ("cli/copy.rs", include_str!("cli/copy.rs")),
        ] {
            for word in [
                "crash_send",
                "CrashSender",
                "crash_report",
                "send_crash_report",
            ] {
                assert!(!src.contains(word), "{name}에 {word}");
            }
        }
    }
}
