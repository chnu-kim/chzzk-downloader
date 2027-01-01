//! 모두 받은 뒤 동작(아무것도 안 함·절전·끄기)의 발동 판정과 카운트다운 상태 기계(UI 개편 기능 F6-M2,
//! 결정 DC-F6.2·F6.3·F6.5·F6.6·F6.14·F6.15).
//!
//! 이 모듈은 순수하다: 시계를 읽지 않고, OS를 부르지 않고, 저장하지 않는다(DC-F6.3: 선택은 이 실행에만).
//! 앱 셸이 1초 틱마다 작업 목록과 시계 읽기를 넘기고(`observe` 다음 `tick` 순서: 같은 틱에 남은 일이 다시 생기면
//! 실행보다 자동 중지가 먼저다), 돌려받은 [`AfterActionEvent`]대로 창을 띄우고
//! 대화상자 D9를 열고 `PowerAction`을 부른다(그 배선은 F6-M3·M4).
//!
//! - **발동 판정**([`should_fire`]): 남은 일 = queued(예약 포함) + running(연결 대기·생방송 녹화 포함) + pausing +
//!   영상이 끝난 뒤 기다리거나 받는 중인 채팅. 선택이 켜진 동안 남은 일이 1 이상 → 0이 되는 가장자리에서,
//!   빠진 작업이 모두 끝 상태(completed·skipped·failed, 채팅은 completed·conflict·failed)로 빠졌을 때만 발동한다.
//!   일시정지·종료(interrupted)·지우기(목록에서 사라짐)·예약 놓침(paused)으로 하나라도 빠지면 발동하지 않는다.
//! - **카운트다운**: 발동 → 준비(D9 열기 요청, 셈 없음) → 프런트가 "D9가 실제로 보임"을 알리면 셈 시작.
//!   보이는 동안의 단조 시계 경과만 더한다(다른 모달 뒤 대기열에 있는 동안은 세지 않는다, DC-73).
//!   누적 [`SHUTDOWN_COUNTDOWN_SECS`]초에 실행. [연장]은 누적을 0으로 되돌린다(횟수 무제한).
//! - **잠에서 깸**(DC-F6.14): 셈 중 틱마다 벽시계와 단조 시계의 경과를 함께 보고, 벽시계 경과 또는 두 경과의
//!   차가 [`WAKE_JUMP_THRESHOLD_SECS`]초를 넘으면 닫고 선택을 "아무것도 안 함"으로 되돌린다. 단조 시계가 잠든
//!   시간을 세는지는 OS·버전마다 다를 수 있어(Rust `Instant`가 보장하지 않는다) 두 값을 함께 본다.
//!   [연장]도 기준점을 옮기기 전에 깸을 본다.
//! - **선택 되돌림**(DC-F6.3): 실행(성공·실패)·[취소]·Esc·잠에서 깸 뒤 "아무것도 안 함". [연장]·자동 중지
//!   (남은 일이 다시 생김) 뒤에는 유지.

use std::collections::BTreeMap;
use std::time::{Duration, Instant, SystemTime};

use crate::chat::ChatPhase;
pub use crate::consts::{SHUTDOWN_COUNTDOWN_SECS, WAKE_JUMP_THRESHOLD_SECS};
use crate::dto::{JobDto, JobId, JobStatus};
use crate::power_action::{PowerCapabilities, PowerOp, UnavailableReason};

/// 목록 머리 선택(C-f6-1). 기본은 아무것도 안 함이다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum AfterAction {
    #[default]
    Nothing,
    Sleep,
    ShutDown,
}

impl AfterAction {
    /// OS에 요청할 동작. 아무것도 안 함이면 없음.
    pub fn op(self) -> Option<PowerOp> {
        match self {
            AfterAction::Nothing => None,
            AfterAction::Sleep => Some(PowerOp::Sleep),
            AfterAction::ShutDown => Some(PowerOp::ShutDown),
        }
    }
}

/// 판정에 필요한 작업 한 줄의 모양. `JobDto`에서 만들거나 테스트가 직접 만든다.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JobView {
    pub id: JobId,
    pub status: JobStatus,
    /// 채팅 함께 받기의 단계(채팅을 고르지 않은 작업은 없음)
    pub chat: Option<ChatPhase>,
}

impl From<&JobDto> for JobView {
    fn from(j: &JobDto) -> Self {
        JobView {
            id: j.id,
            status: j.status,
            chat: j.chat.as_ref().map(|c| c.phase),
        }
    }
}

impl JobView {
    /// 남은 일인가(DC-F6.2). 생방송 녹화는 running이라 여기 든다. 채팅은 영상이 끝난 뒤 기다리거나 받는 중일
    /// 때만 남은 일이다(영상이 끝나지 않은 작업은 영상 상태가 정한다, `manager` `collects_chat`과 같은 선).
    pub fn is_remaining(&self) -> bool {
        match self.status {
            JobStatus::Queued | JobStatus::Running | JobStatus::Pausing => true,
            JobStatus::Completed => {
                matches!(self.chat, Some(ChatPhase::Waiting | ChatPhase::Running))
            }
            JobStatus::Paused | JobStatus::Interrupted | JobStatus::Skipped | JobStatus::Failed => {
                false
            }
        }
    }

    /// 남은 일에서 빠졌을 때 끝 상태로 빠졌는가. 실패·건너뜀은 채팅과 무관하게 끝이다(건너뛴 영상은 기다리던
    /// 채팅을 떼고, 실패한 영상의 기다리는 채팅은 돌지 않는다). 완료는 채팅이 없거나 채팅도 끝났을 때만 끝이다
    /// (채팅 일시정지·종료는 사용자 동작).
    fn ended_terminally(&self) -> bool {
        match self.status {
            JobStatus::Skipped | JobStatus::Failed => true,
            JobStatus::Completed => matches!(
                self.chat,
                None | Some(ChatPhase::Completed | ChatPhase::Conflict | ChatPhase::Failed)
            ),
            _ => false,
        }
    }
}

/// 발동 판정(셸 순수 함수, DC-F6.2). `before`는 직전 틱의 목록, `after`는 지금 목록이다.
///
/// 앞에 남은 일이 하나 이상 있었고 지금 0이며, 앞의 남은 일이 모두 끝 상태로 빠졌을 때만 참이다.
/// 선택이 켜져 있는지는 부르는 쪽이 본다.
///
/// 앞 목록에 없던 작업은 앞의 남은 일로 친다: 작업은 등록(`enqueue`) 때만 목록에 생기고 늘 queued로 들어오므로,
/// 등록과 끝남이 1초 틱 사이에 모두 지나간 작업이다(Codex 리뷰 medium 4, app.md 구현 중 변경 951).
pub fn should_fire(before: &[JobView], after: &[JobView]) -> bool {
    if after.iter().any(JobView::is_remaining) {
        return false;
    }
    let now: BTreeMap<JobId, &JobView> = after.iter().map(|j| (j.id, j)).collect();
    let mut left = 0usize;
    for j in before.iter().filter(|j| j.is_remaining()) {
        left += 1;
        // 목록에서 사라졌다 = 지우기(사용자 동작)
        match now.get(&j.id) {
            Some(n) if n.ended_terminally() => {}
            _ => return false,
        }
    }
    let seen: std::collections::BTreeSet<JobId> = before.iter().map(|j| j.id).collect();
    for n in after.iter().filter(|n| !seen.contains(&n.id)) {
        left += 1;
        // 틱 사이에 등록되어 일시정지·종료로 빠졌다(사용자 동작)
        if !n.ended_terminally() {
            return false;
        }
    }
    left > 0
}

/// 틱 하나의 시계 읽기. 벽시계(`SystemTime`)와 단조 시계(`Instant`)를 같은 순간에 읽는다.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ClockRead {
    pub wall: SystemTime,
    pub mono: Instant,
}

impl ClockRead {
    /// 지금 시계(앱 셸이 쓴다. 테스트는 가짜 값을 만든다).
    pub fn now() -> Self {
        ClockRead {
            wall: SystemTime::now(),
            mono: Instant::now(),
        }
    }
}

/// 대화상자를 닫는 이유(C-f6-15 낭독 자리를 고르는 근거. 문구는 F6-M4).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloseReason {
    /// [취소]·Enter·Esc. 선택은 아무것도 안 함으로.
    Cancelled,
    /// 남은 일이 다시 생겼다(새 받기·예약 시작·재시도). 선택 유지.
    AutoStopped,
    /// 잠에서 깼다(벽시계 점프). 선택은 아무것도 안 함으로.
    WokeUp,
}

/// 상태 기계가 앱 셸에 시키는 일.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AfterActionEvent {
    /// 발동: 창 복원·표시·주의 요청·항상 위, 창 비활성이면 OS 알림, D9 열기 요청(F6-M3·M4)
    Prepare(PowerOp),
    /// 누적 30초: 종료 처리를 하고 `PowerAction`을 부른 뒤 [`AfterActionMachine::execution_done`]을 부른다(F6-M3)
    Execute(PowerOp),
    /// D9를 닫는다(실행 0)
    Closed(CloseReason),
    /// 실행이 실패했다: 앱 유지, 실패 안내(C-f6-13)
    ExecutionFailed(PowerOp),
}

/// 선택을 바꿀 수 없는 이유.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SetChoiceError {
    /// 이 OS·환경에서 고를 수 없는 항목이다(Select의 `<option disabled>`를 건너온 요청)
    Unavailable(UnavailableReason),
    /// 카운트다운이 진행 중이다(D9가 모달이라 정상 경로로는 오지 않는다)
    Busy,
}

/// 카운트다운 단계.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    /// 발동 대기
    Idle,
    /// 발동했고 D9가 아직 보이지 않는다(열리는 중이거나 다른 모달 뒤 대기열). 세지 않는다
    Pending(PowerOp),
    /// 셈. `elapsed`는 보인 누적 시간, `last`는 마지막으로 센(또는 보임이 바뀐) 틱의 시계 읽기
    Counting {
        op: PowerOp,
        elapsed: Duration,
        visible: bool,
        last: ClockRead,
    },
    /// 실행을 요청했고 결과를 기다린다
    Executing(PowerOp),
}

/// 화면(F6-M4)과 시험이 읽는 지금 상태.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CountdownView {
    Idle,
    /// D9를 열어 달라고 했고 아직 보이지 않는다
    Pending(PowerOp),
    /// 셈 중. 남은 초는 올림(30 → … → 1)
    Counting {
        op: PowerOp,
        remaining_secs: u64,
        visible: bool,
    },
    Executing(PowerOp),
}

/// 끝난 뒤 동작의 상태 기계. 앱 재시작마다 새로 만든다(저장 안 함, DC-F6.3).
#[derive(Debug)]
pub struct AfterActionMachine {
    choice: AfterAction,
    phase: Phase,
    /// 직전 틱의 작업 목록(가장자리 판정용)
    prev: Vec<JobView>,
    /// 프런트가 마지막으로 알린 D9 보임(대기열 맨 앞이고 모달이 D9 하나). 발동(준비)할 때 거짓으로 되돌린다
    front_visible: bool,
    /// 떠 있는 네이티브 모달 창 수(폴더 고르기 창 등). 하나라도 있으면 앱 창 입력이 막혀 [켜 두기]를 누를 수 없으므로
    /// D9가 보여도 가려진 것으로 센다(Codex 리뷰 high 1, app.md 구현 중 변경 951)
    native_modals: u32,
    /// 기준점(`prev`)을 바꾸거나 지움을 알 때마다 오르는 세대. 틱·선택은 목록을 이 잠금 밖에서 읽으므로, 읽기 전에 받은
    /// 세대가 그사이 바뀌었으면 그 읽기는 낡아 기준점을 덮지 않는다(Codex 증분 리뷰 high 2, app.md 구현 중 변경 953)
    generation: u64,
    /// 직전 관찰 뒤 남은 일이던 작업을 사용자가 지웠다. 두 목록 어디에도 없는 작업(틱 사이에 등록되어 지워짐)의
    /// 지우기를 혼합 틱 규칙대로 셈한다(Codex 증분 리뷰 medium 5, 953)
    removed_unseen: bool,
}

impl Default for AfterActionMachine {
    fn default() -> Self {
        Self::new()
    }
}

fn limit() -> Duration {
    Duration::from_secs(SHUTDOWN_COUNTDOWN_SECS)
}

/// 두 시각 사이 벽시계 경과(ms, 거꾸로 가면 음수)
fn wall_delta_ms(from: SystemTime, to: SystemTime) -> i128 {
    match to.duration_since(from) {
        Ok(d) => d.as_millis() as i128,
        Err(e) => -(e.duration().as_millis() as i128),
    }
}

/// 잠에서 깼다고 볼 만큼 시계가 뛰었는가(DC-F6.14).
pub fn woke_up(last: ClockRead, now: ClockRead) -> bool {
    let threshold = (WAKE_JUMP_THRESHOLD_SECS as i128) * 1000;
    let wall = wall_delta_ms(last.wall, now.wall);
    let mono = now.mono.saturating_duration_since(last.mono).as_millis() as i128;
    wall > threshold || (wall - mono).abs() > threshold
}

impl AfterActionMachine {
    pub fn new() -> Self {
        AfterActionMachine {
            choice: AfterAction::Nothing,
            phase: Phase::Idle,
            prev: Vec::new(),
            front_visible: false,
            native_modals: 0,
            generation: 0,
            removed_unseen: false,
        }
    }

    /// 지금 세대. 잠금 밖에서 작업 목록을 읽기 **전에** 받아 [`Self::observe_at`]에 넘긴다.
    pub fn generation(&self) -> u64 {
        self.generation
    }

    pub fn choice(&self) -> AfterAction {
        self.choice
    }

    /// 지금 카운트다운 상태.
    pub fn view(&self) -> CountdownView {
        match self.phase {
            Phase::Idle => CountdownView::Idle,
            Phase::Pending(op) => CountdownView::Pending(op),
            Phase::Counting {
                op,
                elapsed,
                visible,
                ..
            } => {
                let left = limit().saturating_sub(elapsed);
                CountdownView::Counting {
                    op,
                    remaining_secs: left.as_millis().div_ceil(1000) as u64,
                    visible,
                }
            }
            Phase::Executing(op) => CountdownView::Executing(op),
        }
    }

    /// 목록 머리 Select의 값 바꾸기(DC-F6.1). 고를 수 없는 항목과 카운트다운 중의 변경은 거부한다.
    ///
    /// `current`는 바꾸는 순간의 작업 목록이다. 아무것도 안 함에서 켜면 이것을 가장자리의 기준점으로 삼아,
    /// 켜기 전에 이미 0이 된 가장자리(직전 틱과 켠 순간 사이에 끝난 작업)로는 발동하지 않는다("빈 대기열에서
    /// 선택을 켬 → 0"). 켠 순간 남은 일이 있으면 그 뒤의 끝남은 발동한다.
    pub fn set_choice(
        &mut self,
        choice: AfterAction,
        caps: PowerCapabilities,
        current: &[JobView],
    ) -> Result<(), SetChoiceError> {
        if self.phase != Phase::Idle {
            return Err(SetChoiceError::Busy);
        }
        if let Some(op) = choice.op()
            && let crate::power_action::Availability::Unavailable(r) = caps.of(op)
        {
            return Err(SetChoiceError::Unavailable(r));
        }
        if self.choice == AfterAction::Nothing && choice != AfterAction::Nothing {
            self.prev = current.to_vec();
            self.generation += 1;
        }
        self.choice = choice;
        Ok(())
    }

    /// 틱마다 지금 작업 목록을 넘긴다. 발동하면 `Prepare`, 카운트다운 중 남은 일이 다시 생기면 `Closed(AutoStopped)`.
    pub fn observe(&mut self, jobs: &[JobView]) -> Option<AfterActionEvent> {
        // 지운 남은 일이 있으면 혼합 틱('하나는 완료, 하나는 지움')이라 발동하지 않는다
        // 표지는 다음 관찰 한 번만 막는다: 발동할 때가 아니어도 내려야 나중의 끝남을 막지 않는다
        let removed = std::mem::take(&mut self.removed_unseen);
        let fired = should_fire(&self.prev, jobs) && !removed;
        let remaining = jobs.iter().any(JobView::is_remaining);
        self.prev = jobs.to_vec();
        self.generation += 1;
        match self.phase {
            Phase::Idle => {
                let op = self.choice.op()?;
                fired.then(|| {
                    self.phase = Phase::Pending(op);
                    // 새 D9는 프런트가 보임을 다시 알릴 때부터 센다
                    self.front_visible = false;
                    AfterActionEvent::Prepare(op)
                })
            }
            Phase::Pending(_) | Phase::Counting { .. } if remaining => {
                // 저절로 멈춤: 실행 0, 선택 유지 → 다음 가장자리에서 다시 발동(DC-F6.15)
                self.phase = Phase::Idle;
                Some(AfterActionEvent::Closed(CloseReason::AutoStopped))
            }
            _ => None,
        }
    }

    /// [`Self::observe`]와 같되, `generation`(목록을 읽기 전에 받은 세대)이 지금과 다르면 그 목록은 그사이 바뀐
    /// 기준점보다 낡았으므로 버리고 `None`(다음 틱이 다시 본다, Codex 증분 리뷰 high 2).
    pub fn observe_at(&mut self, generation: u64, jobs: &[JobView]) -> Option<AfterActionEvent> {
        if generation != self.generation {
            return None;
        }
        self.observe(jobs)
    }

    /// 사용자가 작업을 지우기 **직전**의 모습을 알린다. 남은 일이던 작업이면 다음 관찰은 발동하지 않는다(혼합 틱).
    /// 세대도 올려, 지우기 전에 읽은 목록(지운 작업을 아직 모름)으로 하는 관찰이 이 표지를 지우지 못하게 한다.
    pub fn note_removed(&mut self, job: &JobView) {
        if job.is_remaining() {
            self.removed_unseen = true;
            self.generation += 1;
        }
    }

    /// 프런트가 D9가 실제로 보이는지(대기열 맨 앞이고 모달이 D9 하나) 알린다. 처음 보이면 셈을 시작하고,
    /// 가려지면 멈춘다. 보인 누적 시간만 센다(DC-F6.6, DC-73). 네이티브 모달이 떠 있는 동안은 보여도 가려진 것으로 본다.
    pub fn set_visible(&mut self, visible: bool, now: ClockRead) -> Option<AfterActionEvent> {
        self.front_visible = visible;
        self.apply_visible(now)
    }

    /// 네이티브 모달 창(폴더 고르기 등)이 열렸다(`open`)·닫혔다. 열린 동안은 앱 창 입력이 막히므로 셈을 멈추고,
    /// 준비 중이면 셈을 시작하지 않는다. 겹쳐 열린 창은 모두 닫혀야 풀린다(Codex 리뷰 high 1).
    pub fn set_native_modal(&mut self, open: bool, now: ClockRead) -> Option<AfterActionEvent> {
        self.native_modals = if open {
            self.native_modals.saturating_add(1)
        } else {
            self.native_modals.saturating_sub(1)
        };
        self.apply_visible(now)
    }

    /// 실제 보임(프런트 보임이고 네이티브 모달 0)을 셈 상태에 반영한다.
    fn apply_visible(&mut self, now: ClockRead) -> Option<AfterActionEvent> {
        let visible = self.front_visible && self.native_modals == 0;
        match self.phase {
            Phase::Pending(op) if visible => {
                self.phase = Phase::Counting {
                    op,
                    elapsed: Duration::ZERO,
                    visible: true,
                    last: now,
                };
                None
            }
            Phase::Counting { visible: was, .. } if was == visible => None,
            Phase::Counting { .. } => {
                // 바뀌는 순간까지 센 다음 보임 여부를 바꾼다
                let ev = self.tick(now);
                if let Phase::Counting {
                    visible: v, last, ..
                } = &mut self.phase
                {
                    *v = visible;
                    *last = now;
                }
                ev
            }
            _ => None,
        }
    }

    /// 1초 틱의 시계 읽기. 셈 중이면 잠에서 깸을 보고, 보이는 동안의 단조 경과를 더해 30초면 `Execute`.
    pub fn tick(&mut self, now: ClockRead) -> Option<AfterActionEvent> {
        let Phase::Counting {
            op,
            elapsed,
            visible,
            last,
        } = self.phase
        else {
            return None;
        };
        if woke_up(last, now) {
            self.phase = Phase::Idle;
            self.choice = AfterAction::Nothing;
            return Some(AfterActionEvent::Closed(CloseReason::WokeUp));
        }
        let elapsed = if visible {
            elapsed + now.mono.saturating_duration_since(last.mono)
        } else {
            elapsed
        };
        if elapsed >= limit() {
            self.phase = Phase::Executing(op);
            return Some(AfterActionEvent::Execute(op));
        }
        self.phase = Phase::Counting {
            op,
            elapsed,
            visible,
            last: now,
        };
        None
    }

    /// [연장]: 남은 시간을 30초로 되돌린다(셈 중에만, 횟수 무제한). 셈 중이 아니면 아무것도 하지 않는다.
    ///
    /// 기준점을 덮어쓰기 전에 잠에서 깸을 먼저 본다(DC-F6.14): 깬 뒤 첫 틱보다 [연장]이 먼저 와도
    /// 닫히고(`Closed(WokeUp)`) 선택은 아무것도 안 함으로 돌아간다. 누적이 30초에 닿았어도 실행하지 않고
    /// 되돌린다(사용자가 [연장]을 눌렀다).
    pub fn extend(&mut self, now: ClockRead) -> Option<AfterActionEvent> {
        let Phase::Counting { last, .. } = self.phase else {
            return None;
        };
        if woke_up(last, now) {
            self.phase = Phase::Idle;
            self.choice = AfterAction::Nothing;
            return Some(AfterActionEvent::Closed(CloseReason::WokeUp));
        }
        if let Phase::Counting { elapsed, last, .. } = &mut self.phase {
            *elapsed = Duration::ZERO;
            *last = now;
        }
        None
    }

    /// [취소]·Enter·Esc: 닫고 선택을 아무것도 안 함으로(실행 0). 준비·셈 중에만.
    pub fn cancel(&mut self) -> Option<AfterActionEvent> {
        match self.phase {
            Phase::Pending(_) | Phase::Counting { .. } => {
                self.phase = Phase::Idle;
                self.choice = AfterAction::Nothing;
                Some(AfterActionEvent::Closed(CloseReason::Cancelled))
            }
            _ => None,
        }
    }

    /// 로그인이 풀렸다(로그아웃·세션 만료). 로그인 화면은 D9를 그리지 못하고 D9 command는 gate에 막히므로, 준비·셈
    /// 중이면 [취소]와 같이 닫고(실행 0), 대기 중이어도 선택을 아무것도 안 함으로 되돌려 로그인 화면 뒤에서 발동하지
    /// 않게 한다(F6-M3 리뷰 D1). 이미 실행 중이면 멈출 수 없다(아무것도 하지 않는다).
    pub fn signed_out(&mut self) -> Option<AfterActionEvent> {
        match self.phase {
            Phase::Pending(_) | Phase::Counting { .. } => self.cancel(),
            Phase::Idle => {
                self.choice = AfterAction::Nothing;
                None
            }
            Phase::Executing(_) => None,
        }
    }

    /// 실행 직전 재확인(Codex 리뷰 high 2): 마지막 틱이 목록을 읽은 뒤 실행 전에 새 작업이 등록됐을 수 있으므로,
    /// 앱 셸이 종료 처리를 밟기 직전 지금 목록을 넘긴다. 남은 일이 있으면 실행하지 않고 자동 중지
    /// (`Closed(AutoStopped)`, 선택 유지)로 돌아가고, 없거나 실행 중이 아니면 `None`(그대로 실행).
    pub fn confirm_execute(&mut self, jobs: &[JobView]) -> Option<AfterActionEvent> {
        if !matches!(self.phase, Phase::Executing(_)) || !jobs.iter().any(JobView::is_remaining) {
            return None;
        }
        self.prev = jobs.to_vec();
        self.generation += 1;
        self.phase = Phase::Idle;
        Some(AfterActionEvent::Closed(CloseReason::AutoStopped))
    }

    /// 실행 결과. 성공·실패 모두 선택은 아무것도 안 함으로 돌아가고, 실패면 `ExecutionFailed`(앱 유지·안내).
    pub fn execution_done(&mut self, ok: bool) -> Option<AfterActionEvent> {
        let Phase::Executing(op) = self.phase else {
            return None;
        };
        self.phase = Phase::Idle;
        self.choice = AfterAction::Nothing;
        (!ok).then_some(AfterActionEvent::ExecutionFailed(op))
    }
}

/// 실행(누적 30초) 때 앱 자신이 하는 정리 한 걸음씩(DC-F6.7, F6-M3). 앱 셸이 실제 상태로 구현하고 시험은 순서를 적는다.
///
/// 보내기(f2 크래시 보고 등 네트워크)는 걸음에 없다: 종료 경로 송신 0(DC-F2.14). 창 닫기 확인(D1)도 거치지 않는다.
pub trait ExecSteps {
    /// 작업 목록(`jobs.json`)을 디스크에 닿게 한다.
    fn flush_jobs(&self);
    /// 잠자기 방지를 지금 쥐고 있는가.
    fn keep_awake_active(&self) -> bool;
    /// 잠자기 방지를 놓는다.
    fn release_keep_awake(&self);
    /// 밀린 로그를 파일에 쓴다(뒤 로그도 계속 쓴다: 끄기가 실패하면 앱이 계속 돈다).
    fn flush_log(&self);
    /// f1 종료 표지 `clean`(경로 `PowerOff`)을 쓴다.
    fn mark_clean(&self);
    /// 끄기 요청이 실패했다: 표지를 실행 중으로 되돌린다.
    fn unmark(&self);
    /// 앱을 끝낸다(`exit(0)`).
    fn exit(&self);
}

/// 종료 처리 순서대로 실행한다(DC-F6.7·F1.13·F6.15).
///
/// - 끄기: 작업 flush → 잠자기 방지 해제 → 로그 flush → 표지 `clean` → OS 요청 → 성공이면 `exit` / 실패면 표지를
///   되돌리고 앱 유지(오류를 돌려준다, 부르는 쪽이 실패 안내 C-f6-13).
/// - 절전: 작업 flush → (잠자기 방지가 남아 있으면 놓음: 절전 전 가드 해제 단언) → OS 요청 → 앱 계속.
///
/// 결과는 [`AfterActionMachine::execution_done`]에 `is_ok()`로 넘긴다.
pub fn run_execution(
    op: PowerOp,
    power: &dyn crate::power_action::PowerAction,
    steps: &dyn ExecSteps,
) -> Result<(), crate::power_action::PowerActionError> {
    steps.flush_jobs();
    match op {
        PowerOp::ShutDown => {
            steps.release_keep_awake();
            steps.flush_log();
            steps.mark_clean();
            match power.request(op) {
                Ok(()) => {
                    steps.exit();
                    Ok(())
                }
                Err(e) => {
                    steps.unmark();
                    Err(e)
                }
            }
        }
        PowerOp::Sleep => {
            // 남은 일이 0이라 1Hz 상태 틱이 이미 놓았어야 한다(DC-F6.15 단언). 틱 순서에 따라 아직이면 여기서 놓는다
            if steps.keep_awake_active() {
                tracing::warn!("절전 직전 잠자기 방지가 남아 있어 놓음");
                steps.release_keep_awake();
            }
            power.request(op)
        }
    }
}
