//! 모두 받은 뒤 동작(아무것도 안 함·절전·끄기)의 앱 배선(UI 개편 기능 F6-M3, 결정 DC-F6.6·F6.7·F6.15·F1.13·F2.14).
//!
//! 셸의 순수 상태 기계(`chzzk_shell::after_action`)를 1초 틱으로 돌리고, 돌려받은 사건대로 창을 앞으로 가져오고
//! (복원·표시·항상 위·주의 요청), 창이 비활성이면 OS 알림(C-f6-12, f4 스위치 밖)을 바로 내고, 30초가 차면 종료 처리
//! 순서([`chzzk_shell::after_action::run_execution`])를 실제 상태로 밟는다. 화면(D9·Select)은 F6-M4다: 프런트는
//! 이벤트 [`AFTER_ACTION`]으로 상태를 받고 command 다섯(`after_action_state`·`set_after_action`·`extend_countdown`·
//! `cancel_countdown`·`countdown_visible`)으로 알린다. 선택은 저장하지 않는다(DC-F6.3).
//!
//! 창·알림·종료는 [`AfterActionHost`] 뒤에 둔다(mock 런타임 시험이 호출을 적는다). 종료 처리 걸음에는 보내기(f2)도
//! 창 닫기 확인(D1)도 없다.

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use chzzk_shell::App;
use chzzk_shell::after_action::{
    AfterActionEvent, AfterActionMachine, ClockRead, ExecSteps, JobView, run_execution,
};
use chzzk_shell::crash::{CrashRun, ExitPath};
use chzzk_shell::dto::{AfterActionDto, CountdownClosedDto, PowerOpDto};
use chzzk_shell::notify::{NotifyPrefs, after_done_title, switch_of};
use chzzk_shell::power_action::{PowerAction, PowerCapabilities, PowerOp};

use tauri::{AppHandle, Emitter, Manager, Runtime, UserAttentionType};
use tauri_plugin_notification::NotificationExt;

use crate::logging::LogGuard;
use crate::sink::should_notify;
use crate::status::{StatusState, emit_keep_awake};

/// main 창에 가는 상태 이벤트(`AfterActionDto`).
pub const AFTER_ACTION: &str = "after-action";

/// 틱 간격(셈은 단조 시계 경과로 하므로 틱은 화면 갱신과 판정 빈도다).
pub const AFTER_ACTION_TICK: Duration = Duration::from_secs(1);

/// 창·OS 알림·앱 종료. 앱은 [`TauriHost`], 시험은 기록하는 가짜를 쓴다.
pub trait AfterActionHost: Send + Sync {
    /// 발동: main 창을 복원·표시하고 항상 위에 두고 주의를 요청한다(DC-F6.6).
    fn bring_forward(&self);
    /// 카운트다운이 끝났다(닫힘·실행·실패): 항상 위를 푼다.
    fn release_on_top(&self);
    /// (main 창이 있는가, 포커스). 포커스를 묻지 못하면 `None`.
    fn window_focus(&self) -> (bool, Option<bool>);
    /// OS 알림(제목만).
    fn notify(&self, title: &'static str);
    /// 앱을 끝낸다(`exit(0)`, 끄기 요청 성공 뒤).
    fn exit(&self);
}

/// 실제 창·알림 플러그인·`AppHandle::exit`.
pub struct TauriHost<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> AfterActionHost for TauriHost<R> {
    fn bring_forward(&self) {
        let Some(w) = self.0.get_webview_window("main") else {
            return;
        };
        let _ = w.unminimize();
        let _ = w.show();
        if let Err(e) = w.set_always_on_top(true) {
            tracing::debug!(error = %e, "항상 위 실패");
        }
        // 완료 알림(D38)과 같은 종류. 포커스는 빼앗지 않는다(다른 앱에서 치던 글이 대화상자로 가지 않게)
        if let Err(e) = w.request_user_attention(Some(UserAttentionType::Informational)) {
            tracing::debug!(error = %e, "주의 요청 실패");
        }
    }

    fn release_on_top(&self) {
        if let Some(w) = self.0.get_webview_window("main") {
            let _ = w.set_always_on_top(false);
        }
    }

    fn window_focus(&self) -> (bool, Option<bool>) {
        let w = self.0.get_webview_window("main");
        let focused = w.as_ref().and_then(|w| w.is_focused().ok());
        (w.is_some(), focused)
    }

    fn notify(&self, title: &'static str) {
        if let Err(e) = self.0.notification().builder().title(title).show() {
            tracing::warn!(error = %e, "알림을 띄우지 못함");
        }
    }

    fn exit(&self) {
        self.0.exit(0);
    }
}

/// 관리 상태(앱 재시작마다 새로 만든다: 선택은 아무것도 안 함, DC-F6.3). 복제는 같은 상태를 가리킨다.
#[derive(Clone)]
pub struct AfterActionState {
    machine: Arc<Mutex<AfterActionMachine>>,
    power: Arc<dyn PowerAction>,
    host: Arc<dyn AfterActionHost>,
    /// 마지막으로 읽은 `capabilities()`(처음 읽기 전에는 없음)
    caps: Arc<Mutex<Option<PowerCapabilities>>>,
    /// 상태 이벤트 직렬화: 스냅샷을 이 잠금 안에서 만들고 보낸다. 틱·command가 다른 스레드에서 보내도 보낸 순서가
    /// 상태 기계가 바뀐 순서와 같다(낡은 준비·셈 상태가 닫힘 뒤에 오지 않는다, F6-M3 리뷰 D3)
    emit: Arc<Mutex<()>>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl AfterActionState {
    pub fn new(power: Arc<dyn PowerAction>, host: Arc<dyn AfterActionHost>) -> Self {
        AfterActionState {
            machine: Arc::new(Mutex::new(AfterActionMachine::new())),
            power,
            host,
            caps: Arc::new(Mutex::new(None)),
            emit: Arc::new(Mutex::new(())),
        }
    }

    /// 고를 수 있는지(처음 한 번 OS에 묻고 기억한다). Linux는 D-Bus를 부르므로 command는 블로킹 스레드에서 부른다.
    pub fn caps(&self) -> PowerCapabilities {
        if let Some(c) = *lock(&self.caps) {
            return c;
        }
        self.refresh_caps()
    }

    /// OS에 다시 묻는다(선택을 켤 때, DC-F6.11 "켤 때 확인").
    pub fn refresh_caps(&self) -> PowerCapabilities {
        let c = self.power.capabilities();
        *lock(&self.caps) = Some(c);
        c
    }

    /// 지금 상태(사건 없음).
    pub fn snapshot(&self) -> AfterActionDto {
        let caps = lock(&self.caps).unwrap_or(PowerCapabilities::ALL_AVAILABLE);
        AfterActionDto::of(&lock(&self.machine), caps)
    }

    /// 지금 상태를 main 창에 보내고 돌려준다. `mark`는 이 이벤트 한 번에만 싣는 값(닫힘·실패)을 적는다. 스냅샷은
    /// 보내기 잠금 안에서 만든다: 보낸 순서 = 상태가 바뀐 순서(F6-M3 리뷰 D3).
    pub fn publish<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        mark: impl FnOnce(&mut AfterActionDto),
    ) -> AfterActionDto {
        let _g = lock(&self.emit);
        let mut dto = self.snapshot();
        mark(&mut dto);
        if let Err(e) = app.emit_to("main", AFTER_ACTION, dto) {
            tracing::warn!(error = %e, "after-action을 보내지 못함");
        }
        dto
    }

    /// 상태 기계를 잠그고 다룬다(command·시험).
    pub fn with_machine<T>(&self, f: impl FnOnce(&mut AfterActionMachine) -> T) -> T {
        f(&mut lock(&self.machine))
    }
}

/// 매니저의 지금 목록을 판정 입력으로. 셸 상태가 없으면 없음.
pub fn job_views<R: Runtime>(app: &AppHandle<R>) -> Option<Vec<JobView>> {
    let shell = app.try_state::<App>()?;
    Some(shell.manager.list().iter().map(JobView::from).collect())
}

/// 창이 비활성일 때 낼 카운트다운 경고 제목(C-f6-12). 창 조건은 완료 알림과 같고(`should_notify`), 스위치는 표가
/// 정한다: 두 경고는 스위치 밖이라 알림 종류를 모두 꺼도 나간다(DC-F4.7·F6.15).
pub fn warning_title(
    op: PowerOp,
    has_main: bool,
    focused: Option<bool>,
    prefs: NotifyPrefs,
) -> Option<&'static str> {
    let title = after_done_title(op);
    (should_notify(has_main, focused) && switch_of(title).is_some_and(|s| prefs.allows(s)))
        .then_some(title)
}

fn current_prefs<R: Runtime>(app: &AppHandle<R>) -> NotifyPrefs {
    app.try_state::<App>()
        .map(|s| NotifyPrefs::of(&s.settings.settings()))
        .unwrap_or(NotifyPrefs::ALL_ON)
}

/// 사건 하나를 처리한다(창·알림·이벤트·실행). 실행은 블로킹 스레드에서 돈다(Windows 절전은 깨어난 뒤에야 돌아온다).
pub fn handle_event<R: Runtime>(app: &AppHandle<R>, st: &AfterActionState, ev: AfterActionEvent) {
    let mut closed = None;
    let mut failed = None;
    match ev {
        AfterActionEvent::Prepare(op) => {
            // '비활성'은 발동 순간의 창 상태다: 복원·표시가 창을 활성화할 수 있으므로 앞으로 가져오기 전에 읽는다
            // (F6-M3 리뷰 D2)
            let (has_main, focused) = st.host.window_focus();
            st.host.bring_forward();
            // 묶음 대기 없이 바로(DC-F6.6)
            if let Some(t) = warning_title(op, has_main, focused, current_prefs(app)) {
                st.host.notify(t);
            }
            tracing::info!(op = ?op, "끝난 뒤 동작 발동: 카운트다운 준비");
        }
        AfterActionEvent::Closed(r) => {
            st.host.release_on_top();
            closed = Some(CountdownClosedDto::from(r));
            tracing::info!(reason = ?r, "카운트다운 닫힘(실행 없음)");
        }
        AfterActionEvent::Execute(op) => {
            let h = app.clone();
            let st2 = st.clone();
            tauri::async_runtime::spawn_blocking(move || execute(&h, &st2, op));
        }
        AfterActionEvent::ExecutionFailed(op) => {
            st.host.release_on_top();
            failed = Some(PowerOpDto::from(op));
        }
    }
    st.publish(app, |d| {
        d.closed = closed;
        d.failed = failed;
    });
}

/// 로그인이 풀렸다(로그아웃·세션 만료: 로그인 상태 전달과 틱이 부른다). 로그인 화면은 D9를 그리지 않고 D9 command는
/// gate에 막히므로 셈을 닫고 선택을 되돌린다(F6-M3 리뷰 D1, app.md 구현 중 변경 189). 처리한 사건.
pub fn on_signed_out<R: Runtime>(app: &AppHandle<R>) -> Option<AfterActionEvent> {
    let st = app.try_state::<AfterActionState>()?.inner().clone();
    let ev = st.with_machine(|m| m.signed_out())?;
    tracing::info!("로그인이 풀려 끝난 뒤 동작을 닫음");
    handle_event(app, &st, ev);
    Some(ev)
}

/// D9 command가 gate를 지나는가(= 로그인. 오프라인 유예 포함, 로그인을 쓰지 않는 빌드는 늘 참). 셸 상태가 없으면 거짓.
fn d9_reachable<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<App>()
        .is_some_and(|a| a.gate_command("countdown_visible").is_ok())
}

/// 실행(누적 30초): 항상 위를 풀고 종료 처리 순서를 밟은 뒤 결과를 상태 기계에 넘긴다. 실패면 실패 안내 사건을
/// 처리한다(앱 유지). 끄기 성공이면 `exit`가 이미 불렸다.
///
/// 밟기 직전 매니저 목록을 다시 읽어 남은 일이 생겼으면 실행하지 않고 자동 중지로 닫는다: `Execute`를 낸 틱의
/// 목록과 이 블로킹 스레드 사이에 `enqueue`가 끼었을 수 있다(Codex 리뷰 high 2, app.md 구현 중 변경 951).
///
/// 재확인은 매니저 잠금 안에서 '실행 중' 표지를 함께 세운다(`hold_for_power`): 그 뒤 OS 요청까지 들어온 등록·재개·
/// 예약 풀림은 `queued`로 보류되어 받기가 시작되지 않는다. 앱이 남으면(요청 실패·절전에서 깸) 표지를 놓아 보류한 작업을
/// 시작하고, 끄기 요청이 성공하면 놓지 않는다(issue #348, app.md 구현 중 변경 967).
pub fn execute<R: Runtime>(app: &AppHandle<R>, st: &AfterActionState, op: PowerOp) {
    let (jobs, hold) = match app.try_state::<App>() {
        Some(shell) => {
            let (list, hold) = shell.manager.hold_for_power();
            (list.iter().map(JobView::from).collect::<Vec<_>>(), hold)
        }
        None => (Vec::new(), None),
    };
    if let Some(ev) = st.with_machine(|m| m.confirm_execute(&jobs)) {
        drop(hold);
        tracing::info!(op = ?op, "실행 직전 남은 일이 생겨 끝난 뒤 동작을 멈춤");
        handle_event(app, st, ev);
        return;
    }
    st.host.release_on_top();
    tracing::info!(op = ?op, "끝난 뒤 동작 실행");
    let steps = AppSteps {
        app,
        host: st.host.as_ref(),
    };
    let r = run_execution(op, st.power.as_ref(), &steps);
    if let Err(e) = &r {
        // 글은 호출 이름과 오류 코드뿐이다(`PowerActionError` 약속)
        tracing::warn!(op = ?op, error = %e, "끝난 뒤 동작 실패: 앱 유지");
    }
    match hold {
        // 끄기 요청이 받아들여져 앱이 끝난다: 보류한 작업을 시작하지 않는다(queued로 저장되어 다음 실행이 다룬다)
        Some(h) if op == PowerOp::ShutDown && r.is_ok() => h.keep(),
        // 요청 실패·절전에서 깸: 앱이 남으니 표지를 놓고 보류한 작업을 시작한다
        h => drop(h),
    }
    match st.with_machine(|m| m.execution_done(r.is_ok())) {
        Some(ev) => handle_event(app, st, ev),
        None => {
            st.publish(app, |_| {});
        }
    }
}

/// 종료 처리 걸음의 실제 구현(DC-F6.7). 보내기·D1이 없다.
struct AppSteps<'a, R: Runtime> {
    app: &'a AppHandle<R>,
    host: &'a dyn AfterActionHost,
}

impl<R: Runtime> ExecSteps for AppSteps<'_, R> {
    fn flush_jobs(&self) {
        if let Some(s) = self.app.try_state::<App>() {
            s.manager.flush();
        }
    }

    fn keep_awake_active(&self) -> bool {
        self.app
            .try_state::<StatusState>()
            .is_some_and(|s| s.keep_awake_active())
    }

    fn release_keep_awake(&self) {
        if let Some(s) = self.app.try_state::<StatusState>() {
            let was = s.keep_awake_active();
            s.shutdown();
            if was {
                emit_keep_awake(self.app, false);
            }
        }
    }

    fn flush_log(&self) {
        if let Some(g) = self.app.try_state::<LogGuard>() {
            g.flush();
        }
    }

    fn mark_clean(&self) {
        if let Some(run) = self.app.try_state::<CrashRun>() {
            run.finish(ExitPath::PowerOff);
        }
    }

    fn unmark(&self) {
        if let Some(run) = self.app.try_state::<CrashRun>() {
            run.rearm_after_failed_power_off();
        }
    }

    fn exit(&self) {
        self.host.exit();
    }
}

/// 네이티브 모달 창(폴더 고르기)이 떠 있는 동안 쥐는 표지(Codex 리뷰 high 1, app.md 구현 중 변경 951). 창이 앱 창
/// 입력을 막는 동안 D9의 [켜 두기]를 누를 수 없으므로 셈을 멈추고, 떨어뜨리면 다시 센다. 상태가 없으면 아무것도 하지 않는다.
pub struct NativeModalGuard<R: Runtime> {
    app: AppHandle<R>,
    held: bool,
}

impl<R: Runtime> NativeModalGuard<R> {
    pub fn new(app: AppHandle<R>) -> Self {
        let held = native_modal(&app, true);
        NativeModalGuard { app, held }
    }
}

impl<R: Runtime> Drop for NativeModalGuard<R> {
    fn drop(&mut self) {
        if self.held {
            native_modal(&self.app, false);
        }
    }
}

/// 상태 기계에 네이티브 모달 열림·닫힘을 알리고 사건·상태를 보낸다. 상태가 없으면 거짓.
fn native_modal<R: Runtime>(app: &AppHandle<R>, open: bool) -> bool {
    let Some(st) = app.try_state::<AfterActionState>() else {
        return false;
    };
    let st = st.inner().clone();
    let (ev, busy) = st.with_machine(|m| {
        let ev = m.set_native_modal(open, ClockRead::now());
        let busy = !matches!(m.view(), chzzk_shell::after_action::CountdownView::Idle);
        (ev, busy)
    });
    match ev {
        Some(ev) => handle_event(app, &st, ev),
        None if busy => {
            st.publish(app, |_| {});
        }
        None => {}
    }
    true
}

/// 한 틱: 이 목록을 관찰하고(`observe`) 시계를 넘긴 뒤(`tick`) 사건을 처리한다. 같은 틱에 남은 일이 다시 생기면 실행보다
/// 자동 중지가 먼저다(F6-M2 구현 중 변경 187 ②). 카운트다운 중이면 남은 초가 바뀌므로 상태를 보낸다. 처리한 사건을 돌려준다.
pub fn tick_with<R: Runtime>(
    app: &AppHandle<R>,
    jobs: &[JobView],
    now: ClockRead,
) -> Vec<AfterActionEvent> {
    tick_at(app, None, jobs, now)
}

/// [`tick_with`]의 몸통. `generation`은 목록을 읽기 전에 받은 상태 기계 세대다: 그사이 선택·지우기가 기준점을 바꿨으면
/// 이 목록은 낡아 관찰하지 않는다(Codex 증분 리뷰 high 2, app.md 구현 중 변경 953). `None`이면 지금 세대(시험·직접 호출).
fn tick_at<R: Runtime>(
    app: &AppHandle<R>,
    generation: Option<u64>,
    jobs: &[JobView],
    now: ClockRead,
) -> Vec<AfterActionEvent> {
    let Some(st) = app.try_state::<AfterActionState>() else {
        return Vec::new();
    };
    let st = st.inner().clone();
    // 로그인 화면 뒤에서는 발동·셈을 하지 않는다(로그인 상태 전달을 놓쳐도 1초 안, F6-M3 리뷰 D1)
    if !d9_reachable(app) {
        return on_signed_out(app).into_iter().collect();
    }
    let (evs, busy) = st.with_machine(|m| {
        let generation = generation.unwrap_or_else(|| m.generation());
        let evs: Vec<AfterActionEvent> = [m.observe_at(generation, jobs), m.tick(now)]
            .into_iter()
            .flatten()
            .collect();
        let busy = !matches!(m.view(), chzzk_shell::after_action::CountdownView::Idle);
        (evs, busy)
    });
    for ev in &evs {
        handle_event(app, &st, *ev);
    }
    if evs.is_empty() && busy {
        st.publish(app, |_| {});
    }
    evs
}

/// 매니저 목록으로 한 틱.
pub fn tick_once<R: Runtime>(app: &AppHandle<R>) -> Vec<AfterActionEvent> {
    // 세대를 목록보다 먼저 읽는다: 읽은 뒤 기준점이 바뀌면 이 목록은 버려진다(953)
    let Some(generation) = app
        .try_state::<AfterActionState>()
        .map(|st| st.with_machine(|m| m.generation()))
    else {
        return Vec::new();
    };
    match job_views(app) {
        Some(jobs) => tick_at(app, Some(generation), &jobs, ClockRead::now()),
        None => Vec::new(),
    }
}

/// 사용자가 작업 하나를 지우기 직전에 부른다: 남은 일이던 작업이면 다음 틱은 발동하지 않는다(혼합 틱 '하나는 완료,
/// 하나는 지움'. 등록과 지우기가 틱 사이에 모두 지나가 두 목록 어디에도 없는 경우, Codex 증분 리뷰 medium 5, 953).
pub fn note_removing<R: Runtime>(app: &AppHandle<R>, id: chzzk_shell::JobId) {
    let Some(st) = app.try_state::<AfterActionState>() else {
        return;
    };
    let Some(view) = job_views(app).and_then(|v| v.into_iter().find(|j| j.id == id)) else {
        return;
    };
    st.with_machine(|m| m.note_removed(&view));
}

/// 1초마다 `tick_once`를 돌리는 태스크. `App`·[`AfterActionState`]가 관리된 뒤에 띄운다.
pub fn spawn_after_action<R: Runtime>(app: AppHandle<R>) {
    tauri::async_runtime::spawn(async move {
        let mut iv = tokio::time::interval(AFTER_ACTION_TICK);
        iv.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            iv.tick().await;
            tick_once(&app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 창 비활성 경고(C-f6-12): 포커스가 없거나 묻지 못하면 1, 포커스가 있거나 창이 없으면 0. 알림 종류를 모두 꺼도
    /// 나간다(DC-F4.7·F6.15, AC-F6-15 셸 몫)
    #[test]
    fn warning_goes_out_only_without_focus_and_ignores_switches() {
        let off = NotifyPrefs {
            completed: false,
            problems: false,
        };
        for prefs in [NotifyPrefs::ALL_ON, off] {
            for op in [PowerOp::Sleep, PowerOp::ShutDown] {
                let t = after_done_title(op);
                assert_eq!(warning_title(op, true, Some(false), prefs), Some(t));
                assert_eq!(warning_title(op, true, None, prefs), Some(t));
                assert_eq!(warning_title(op, true, Some(true), prefs), None);
                assert_eq!(warning_title(op, false, None, prefs), None);
            }
        }
    }

    /// 종료 처리 구현에 보내기·D1 길이 없다(DC-F2.14·F6.7): 이 파일에서 f2 송신·창 닫기 가드를 부르지 않는다
    #[test]
    fn exec_path_never_sends_or_guards_close() {
        let src = include_str!("after_action.rs");
        let body = &src[..src.find("#[cfg(test)]").unwrap()];
        for needle in [
            "spawn_crash_flush",
            "CrashReports",
            "crash_send",
            "guard_close",
            "CLOSE_REQUESTED",
            "request_quit",
        ] {
            assert!(!body.contains(needle), "{needle}");
        }
    }
}
