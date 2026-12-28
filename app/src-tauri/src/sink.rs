//! `ChannelSink`: 매니저 이벤트를 웹뷰 Channel로 보내는 sink(§6.1), 그리고 완료·실패 알림.
//!
//! 매니저는 상태 잠금을 쥔 채 sink를 부른다. 창 API(`is_focused`·`request_user_attention`)와 OS 알림은
//! 메인 스레드를 오가므로 여기서 부르면, 메인 스레드에서 같은 잠금을 기다리는 창 닫기 처리(`running_count`)와
//! 교착할 수 있다. 그래서 sink는 알릴 일을 큐에 넣기만 하고, 알림은 별도 태스크(`spawn_notifier`)가 한다.
//!
//! 알림 종류별 스위치(f4 DC-F4.1·F4.2·F4.9): 묶음을 다 모은 뒤 그 시점 설정으로 꺼진 종류를 빼고, 나가는 알림이
//! 한 건도 없으면 주의 요청도 하지 않는다. 종류 판정은 셸 `notify::NOTIFY_TITLE_SWITCHES` 표 하나를 따른다.

use chzzk_core::PlaybackKind;
use chzzk_shell::ErrorCode;
use chzzk_shell::EventSink;
use chzzk_shell::consts::NOTIFY_BATCH_MS;
use chzzk_shell::dto::{CompletionBatchDto, JobEvent, JobStatus};
use chzzk_shell::notify::{
    NOTIFY_COMPLETED_TITLE, NOTIFY_FAILED_TITLE, NOTIFY_LIVE_COMPLETED_TITLE,
    NOTIFY_LIVE_FAILED_TITLE, NOTIFY_LIVE_STALLED_TITLE, NOTIFY_STALLED_TITLE, NotifyPrefs,
    clean_display_text, escape_linux_markup, many_body, notify_title_text, switch_of,
};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, Runtime, UserAttentionType};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

/// 알릴 일 하나(작업 제목). `Live*`는 생방송 녹화(`PlaybackKind::Live`) 작업이다(앱 화면의 '녹화' 갈래, #342).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Notice {
    Completed(String),
    Failed(String),
    /// 연결 대기가 상한(30분)을 넘겨 네트워크 오류로 멈춘 작업. 인내를 다 써야만 네트워크 실패가 `failed`가 되므로
    /// `failed` + `ErrorCode::Network`가 곧 "상한 초과"다. 일반 실패 묶음과 따로 한 건이다.
    Stalled(String),
    LiveCompleted(String),
    LiveFailed(String),
    LiveStalled(String),
}

/// 알릴 일의 종류(묶음 기준)
#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Completed,
    Failed,
    Stalled,
}

impl Notice {
    /// 종류, 녹화인가, 영상 제목
    fn parts(&self) -> (Kind, bool, &str) {
        match self {
            Notice::Completed(t) => (Kind::Completed, false, t),
            Notice::Failed(t) => (Kind::Failed, false, t),
            Notice::Stalled(t) => (Kind::Stalled, false, t),
            Notice::LiveCompleted(t) => (Kind::Completed, true, t),
            Notice::LiveFailed(t) => (Kind::Failed, true, t),
            Notice::LiveStalled(t) => (Kind::Stalled, true, t),
        }
    }
}

/// 종류별 알림 제목(다운로드 제목, 녹화 제목). 묶음의 모든 항목이 녹화일 때만 녹화 제목이고, 녹화와 VOD가 한 묶음에
/// 섞이면 다운로드 제목이다(#342: 한 제목에 두 행위를 넣지 않고 지금의 제목을 쓴다).
const KIND_TITLES: [(Kind, &str, &str); 3] = [
    (
        Kind::Completed,
        NOTIFY_COMPLETED_TITLE,
        NOTIFY_LIVE_COMPLETED_TITLE,
    ),
    (Kind::Failed, NOTIFY_FAILED_TITLE, NOTIFY_LIVE_FAILED_TITLE),
    (
        Kind::Stalled,
        NOTIFY_STALLED_TITLE,
        NOTIFY_LIVE_STALLED_TITLE,
    ),
];

/// OS로 내보낼 알림 한 건(제목, 본문).
pub type Toast = (&'static str, String);

/// 한 묶음 창에 모인 알릴 일을 알림으로 만든다. 완료·실패·멈춤은 따로 묶어 각각 한 건이다(섞이면 이 순서로 최대
/// 세 건). 제목은 묶음이 모두 녹화면 녹화 제목, 아니면 다운로드 제목이다(`KIND_TITLES`). 본문은 영상 제목뿐이고, 둘 이상이면 "{첫 제목} 외 {n}개"다(D38). 한 건 본문은 정리만 하고 자르지 않는다
/// (OS가 뒤쪽을 자른다, UI 개편 DC-63 ⑥). 묶음은 개수 조각이 OS 절단에 잘리지 않게 첫 제목만 `NOTIFY_TITLE_MAX_GRAPHEMES`로 자른다.
/// `prefs`가 끈 종류(제목이 따르는 스위치, 셸 표)는 내지 않고 "외 n개"에도 세지 않는다(DC-F4.9). 표에 없는 제목은 내지 않는다.
pub fn plan(notices: &[Notice], prefs: NotifyPrefs) -> Vec<Toast> {
    let mut out = Vec::new();
    for (kind, download_title, live_title) in KIND_TITLES {
        let items: Vec<(bool, &str)> = notices
            .iter()
            .map(Notice::parts)
            .filter(|(k, _, _)| *k == kind)
            .map(|(_, live, text)| (live, text))
            .collect();
        let title = if !items.is_empty() && items.iter().all(|(live, _)| *live) {
            live_title
        } else {
            download_title
        };
        if !switch_of(title).is_some_and(|s| prefs.allows(s)) {
            continue;
        }
        let t: Vec<&str> = items.iter().map(|(_, text)| *text).collect();
        match t.as_slice() {
            [] => {}
            [one] => out.push((title, clean_display_text(one).trim().to_string())),
            [first, ..] => out.push((title, many_body(&notify_title_text(first), t.len() - 1))),
        }
    }
    out
}

/// 본문을 플랫폼 알림 서버에 넘길 형태로. Linux는 본문을 마크업으로 읽을 수 있어 `<>&`를 이스케이프한다.
fn platform_body(body: String) -> String {
    if cfg!(target_os = "linux") {
        escape_linux_markup(&body)
    } else {
        body
    }
}

/// 첫 알릴 일을 기다린 뒤 `window` 동안 더 모은다. 출구가 닫혔고 모인 게 없으면 None.
pub async fn collect_batch(
    rx: &mut UnboundedReceiver<Notice>,
    window: Duration,
) -> Option<Vec<Notice>> {
    let mut batch = vec![rx.recv().await?];
    let deadline = tokio::time::Instant::now() + window;
    while let Ok(Some(n)) = tokio::time::timeout_at(deadline, rx.recv()).await {
        batch.push(n);
    }
    Some(batch)
}

/// 묶음 하나를 다 모은 뒤 그 시점 스위치 값을 읽는다(DC-F4.9: 모으는 중에 바뀐 설정도 이 묶음에 적용, 재시작 없음).
pub async fn next_batch(
    rx: &mut UnboundedReceiver<Notice>,
    window: Duration,
    prefs: impl Fn() -> NotifyPrefs,
) -> Option<(Vec<Notice>, NotifyPrefs)> {
    let batch = collect_batch(rx, window).await?;
    Some((batch, prefs()))
}

/// 묶음 하나로 할 일: 주의 요청(작업 표시줄·Dock)을 할지, OS 알림 목록, 앱 안에서 알릴 완료(포커스가 있을 때).
#[derive(Debug, PartialEq, Eq)]
pub struct Dispatch {
    pub attention: bool,
    pub toasts: Vec<Toast>,
    /// 창에 포커스가 있어 앱 안(토스트 또는 홈의 라이브 영역 한 줄)으로 알릴 완료. 완료가 없으면 `None`
    pub in_app: Option<CompletionBatchDto>,
}

/// 묶음 하나의 판정(UI 개편 DC-63 ①: 갈래 판정은 묶음 창이 닫히는 순간 한 번, 셸 한 주체).
/// 창 조건(`should_notify`)이 참(포커스 없음)이면 켠 종류의 OS 알림을 내며 나가는 알림이 한 건 이상일 때만 주의 요청을
/// 묶음당 1회 한다(DC-F4.2). 거짓이고 main 창이 있으면(포커스 있음) 완료만 앱 안 갈래로 넘긴다(스위치와 무관, DC-F4.3).
/// 그래서 같은 완료가 두 갈래에 나오지 않고, 갈래 0은 (포커스 없음 ∧ '완료' 끔)일 때와 창이 없을 때뿐이다.
/// 실패·멈춤은 포커스가 있으면 목록의 오류 줄로 충분하다.
pub fn dispatch(
    batch: &[Notice],
    prefs: NotifyPrefs,
    has_main: bool,
    focused: Option<bool>,
) -> Dispatch {
    if !should_notify(has_main, focused) {
        let done: Vec<&str> = batch
            .iter()
            .filter_map(|n| match n {
                Notice::Completed(t) | Notice::LiveCompleted(t) => Some(t.as_str()),
                _ => None,
            })
            .collect();
        let in_app = match (has_main, done.first()) {
            (true, Some(first)) => Some(CompletionBatchDto {
                count: done.len() as u32,
                title: clean_display_text(first).trim().to_string(),
            }),
            _ => None,
        };
        return Dispatch {
            attention: false,
            toasts: Vec::new(),
            in_app,
        };
    }
    let toasts = plan(batch, prefs);
    Dispatch {
        attention: !toasts.is_empty(),
        toasts,
        in_app: None,
    }
}

/// 지금 설정의 알림 스위치. 셸 상태가 아직 없으면(시작 중) 기본값(둘 다 켬)이다.
fn current_prefs<R: Runtime>(app: &AppHandle<R>) -> NotifyPrefs {
    app.try_state::<chzzk_shell::App>()
        .map(|s| NotifyPrefs::of(&s.settings.settings()))
        .unwrap_or(NotifyPrefs::ALL_ON)
}

/// 알림 큐의 입구. 구독이 바뀌어도(웹뷰 새로고침) 같은 큐를 쓴다.
#[derive(Clone, Debug)]
pub struct Notifier(UnboundedSender<Notice>);

impl Notifier {
    /// 큐와 그 출구. 출구는 `spawn_notifier`에 넘긴다(테스트는 직접 읽는다).
    pub fn new() -> (Notifier, UnboundedReceiver<Notice>) {
        let (tx, rx) = unbounded_channel();
        (Notifier(tx), rx)
    }

    fn push(&self, n: Notice) {
        // 출구가 없으면(앱 종료 중) 버린다.
        let _ = self.0.send(n);
    }
}

/// 상태가 완료·실패로 바뀐 `Status` 이벤트면 알릴 일. 건너뜀·완료 항목 정리·`Added`(복원된 항목)는 알리지 않는다.
/// 매니저는 전이할 때만 `EventSink::send`로 `Status`를 보내므로 같은 작업을 두 번 알리지 않는다. 생방송(`PlaybackKind::Live`)은 녹화 갈래다.
pub fn notice_of(e: &JobEvent) -> Option<Notice> {
    let JobEvent::Status { job } = e else {
        return None;
    };
    let live = job.playback_kind == PlaybackKind::Live;
    let title = job.title.clone();
    match job.status {
        JobStatus::Completed if live => Some(Notice::LiveCompleted(title)),
        JobStatus::Completed => Some(Notice::Completed(title)),
        JobStatus::Failed => {
            // 네트워크 오류로 실패 = 연결 대기 상한을 넘겨 멈춘 것(오류 원문·경로는 알림에 넣지 않는다)
            let stalled = job
                .error
                .as_ref()
                .is_some_and(|e| e.code == ErrorCode::Network);
            Some(match (stalled, live) {
                (true, true) => Notice::LiveStalled(title),
                (true, false) => Notice::Stalled(title),
                (false, true) => Notice::LiveFailed(title),
                (false, false) => Notice::Failed(title),
            })
        }
        _ => None,
    }
}

/// 웹뷰 Channel sink.
pub struct ChannelSink {
    channel: Channel<JobEvent>,
    notifier: Notifier,
}

impl ChannelSink {
    pub fn new(channel: Channel<JobEvent>, notifier: Notifier) -> Self {
        ChannelSink { channel, notifier }
    }
}

impl EventSink for ChannelSink {
    fn send(&self, e: JobEvent) -> bool {
        if let Some(n) = notice_of(&e) {
            self.notifier.push(n);
        }
        self.refresh(e)
    }

    /// 상태가 그대로인 갱신은 알리지 않는다: 이미 끝난 작업의 파일을 확인한 것이 완료 알림이 되면 안 된다.
    fn refresh(&self, e: JobEvent) -> bool {
        self.channel.send(e).is_ok()
    }
}

/// 알릴 일 하나를 OS로 내보낼까. main 창이 있고 포커스가 없을 때만이다(포커스가 있으면 완료는 프런트 토스트,
/// 실패는 목록의 오류 줄로 충분하다). 포커스를 묻지 못하면(`None`) 포커스가 없는 것으로 본다.
/// 내보낼 때는 주의 요청(작업 표시줄·Dock)과 OS 알림을 함께 한다.
pub fn should_notify(has_main: bool, focused: Option<bool>) -> bool {
    has_main && !focused.unwrap_or(false)
}

/// 알림 태스크. 묶음마다 `dispatch`대로 작업 표시줄·Dock 주의 요청과 OS 알림을 띄운다.
pub fn spawn_notifier<R: Runtime>(app: AppHandle<R>, mut rx: UnboundedReceiver<Notice>) {
    tauri::async_runtime::spawn(async move {
        while let Some((batch, prefs)) =
            next_batch(&mut rx, Duration::from_millis(NOTIFY_BATCH_MS), || {
                current_prefs(&app)
            })
            .await
        {
            let w = app.get_webview_window("main");
            let focused = w.as_ref().and_then(|w| w.is_focused().ok());
            let d = dispatch(&batch, prefs, w.is_some(), focused);
            let Some(w) = w else { continue };
            if let Some(c) = &d.in_app
                && let Err(e) = w.emit(crate::COMPLETION_BATCH, c)
            {
                tracing::warn!(error = %e, "completion-batch를 보내지 못함");
            }
            if d.attention
                && let Err(e) = w.request_user_attention(Some(UserAttentionType::Informational))
            {
                tracing::debug!(error = %e, "주의 요청 실패");
            }
            for spec in toast_specs(d.toasts) {
                show_toast(&app, spec);
            }
        }
    });
}

/// 플러그인 builder에 넘길 OS 알림 한 건: 제목, 플랫폼 형태 본문, 식별자(완료만 `COMPLETED_NOTIFICATION_ID`).
/// builder의 값은 밖에서 읽을 수 없어, 식별자 배선을 이 순수 단계에서 시험한다(F4-M2 리뷰 D1).
#[derive(Debug, PartialEq, Eq)]
pub struct ToastSpec {
    pub title: &'static str,
    pub body: String,
    pub id: Option<i32>,
}

/// 묶음 판정의 알림 목록을 builder에 넘길 형태로 바꾼다.
pub fn toast_specs(toasts: Vec<Toast>) -> Vec<ToastSpec> {
    toasts
        .into_iter()
        .map(|(title, body)| ToastSpec {
            title,
            body: platform_body(body),
            id: notification_id(title),
        })
        .collect()
}

/// OS 알림 한 건을 띄운다. 식별자가 있으면 builder에 그대로 붙인다(없으면 플러그인 기본값 = 무작위).
fn show_toast<R: Runtime>(app: &AppHandle<R>, spec: ToastSpec) {
    let mut n = app
        .notification()
        .builder()
        .title(spec.title)
        .body(spec.body);
    if let Some(id) = spec.id {
        n = n.id(id);
    }
    if let Err(e) = n.show() {
        tracing::warn!(error = %e, "알림을 띄우지 못함");
    }
}

/// 완료 OS 알림의 식별자. 창이 포커스를 얻으면 이 식별자의 알림만 알림 센터에서 지운다(UI 개편 DC-63 ⑤, 개정 16).
/// 실패·멈춤 알림은 지우지 않으므로 식별자를 주지 않는다(플러그인 기본값 = 무작위).
pub const COMPLETED_NOTIFICATION_ID: i32 = 1;

/// 제목(종류)으로 정한 OS 알림 식별자. 완료(다운로드·녹화)만 `COMPLETED_NOTIFICATION_ID`다.
pub fn notification_id(title: &str) -> Option<i32> {
    (title == NOTIFY_COMPLETED_TITLE || title == NOTIFY_LIVE_COMPLETED_TITLE)
        .then_some(COMPLETED_NOTIFICATION_ID)
}

/// 이 앱이 띄운 알림을 플러그인이 기억하게 한다(Linux·BSD만, 개정 16). `tauri-plugin-notification` 2.8.1은 동작 리스너가
/// 있을 때 띄운 알림만 추적하고(desktop.rs `show`의 `report` → `track`), `remove_active`는 추적한 알림만 닫는다.
/// 그래서 첫 알림 전에 리스너 하나를 둔다. 리스너가 있으면 플러그인이 알림에 `default` 동작을 붙여, 알림을 누르는 것이
/// 이 리스너로 온다. 그때 main 창을 앞으로 가져온다(platform.md §9.2 "클릭하면 앱 창이 앞으로 온다"를 지킨다).
/// macOS·Windows는 리스너가 있으면 알림마다 기다리는 스레드를 두는 다른 경로로 띄우고 지우기는 여전히 빈 함수라
/// 얻는 것이 없어 두지 않는다.
#[cfg(all(unix, not(target_os = "macos")))]
pub fn track_shown_notifications<R: Runtime>(app: &AppHandle<R>) {
    let handle = app.clone();
    if let Err(e) = app.notification().on_action(move |_| {
        on_notification_action(&handle);
    }) {
        tracing::debug!(error = %e, "알림 동작 리스너를 두지 못함");
    }
}

/// 알림을 눌렀을 때(Linux·BSD의 `default` 동작): main 창을 앞으로 가져온다. 가져왔으면 `true`.
pub fn on_notification_action<R: Runtime>(app: &AppHandle<R>) -> bool {
    crate::focus_main(app)
}

/// main 창이 포커스를 얻었을 때: 앱이 보낸 완료 OS 알림을 알림 센터에서 지운다(UI 개편 DC-63 ⑤).
/// 실제로 닫히는 것은 Linux·BSD뿐이다(macOS·Windows는 플러그인이 빈 함수, platform.md §9.1).
/// 알림 플러그인이 없으면(시험 앱) 아무것도 하지 않고 `false`, 지우기를 띄웠으면 `true`.
/// Linux·BSD의 지우기는 알림마다 D-Bus `CloseNotification`을 막는 방식으로 부르고, 플러그인이 `Notify`를 보내는 동안
/// 쥐는 추적 잠금을 기다린다. 이 함수는 포커스 처리(Linux는 GTK 주 스레드)에서 불리므로, 알림 데몬이 느려도 창이 멈추지
/// 않게 지우기는 블로킹 풀에서 한다(F4-M2 리뷰 D2).
pub fn clear_completed_notifications<R: Runtime>(app: &AppHandle<R>) -> bool {
    if app
        .try_state::<tauri_plugin_notification::Notification<R>>()
        .is_none()
    {
        return false;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(n) = handle.try_state::<tauri_plugin_notification::Notification<R>>() else {
            return;
        };
        if let Err(e) = n.remove_active(vec![COMPLETED_NOTIFICATION_ID]) {
            tracing::debug!(error = %e, "완료 알림을 지우지 못함");
        }
    });
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use chzzk_shell::JobId;
    use chzzk_shell::dto::{ContentKindDto, JobDto};

    fn job(status: JobStatus) -> JobDto {
        JobDto {
            content: chzzk_core::ContentRef::Video { video_no: 1 },
            live_id: None,
            thumb: None,
            broadcast_at: None,
            recording_started_at: None,
            scheduled_at: None,
            id: JobId(1),
            url: "https://chzzk.naver.com/video/1".into(),
            title: "제목".into(),
            channel_name: "채널".into(),
            channel_id: None,
            kind: ContentKindDto::Video,
            playback_kind: PlaybackKind::Progressive,
            quality_label: "720p".into(),
            audio_only: false,
            output: "/v/제목.mp4".into(),
            status,
            progress: None,
            error: None,
            partial_bytes: None,
            partial_total_bytes: None,
            final_bytes: None,
            missing: false,
            created_at: 0,
            finished_at: None,
            stopped_at: None,
            range: None,
            live_end: None,
            chat: None,
        }
    }

    fn failed_with(code: ErrorCode) -> JobDto {
        let mut j = job(JobStatus::Failed);
        j.error = Some(chzzk_shell::AppError {
            code,
            ..chzzk_shell::AppError::internal("오류")
        });
        j
    }

    // 인내를 다 써야만 네트워크 실패가 failed가 된다: failed + Network = 연결 대기 상한 초과(멈춤)
    #[test]
    fn network_failure_is_stalled_other_failures_stay_failed() {
        let st = |j| JobEvent::Status { job: j };
        assert_eq!(
            notice_of(&st(failed_with(ErrorCode::Network))),
            Some(Notice::Stalled("제목".into()))
        );
        for code in [ErrorCode::Internal, ErrorCode::DiskFull, ErrorCode::Parse] {
            assert_eq!(
                notice_of(&st(failed_with(code))),
                Some(Notice::Failed("제목".into())),
                "{code:?}"
            );
        }
        // 오류 정보가 없는 failed도 일반 실패
        assert_eq!(
            notice_of(&st(job(JobStatus::Failed))),
            Some(Notice::Failed("제목".into()))
        );
        // 복원된 항목(Added)은 멈춤이어도 알리지 않는다
        assert_eq!(
            notice_of(&JobEvent::Added {
                job: failed_with(ErrorCode::Network)
            }),
            None
        );
    }

    #[test]
    fn stalled_is_its_own_notice_with_its_own_title() {
        assert_eq!(
            plan_on(&[Notice::Stalled("제목".into())]),
            vec![("다운로드가 멈췄어요", "제목".to_string())]
        );
        assert_eq!(
            plan_on(&[Notice::Stalled("가".into()), Notice::Stalled("나".into())]),
            vec![("다운로드가 멈췄어요", "가 외 1개".to_string())]
        );
        // 완료·실패·멈춤이 섞이면 이 순서로 따로 한 건씩
        assert_eq!(
            plan_on(&[
                Notice::Stalled("멈1".into()),
                Notice::Failed("실1".into()),
                Notice::Completed("완1".into()),
            ]),
            vec![
                ("다운로드를 마쳤어요", "완1".to_string()),
                ("다운로드를 마치지 못했어요", "실1".to_string()),
                ("다운로드가 멈췄어요", "멈1".to_string()),
            ]
        );
    }

    #[test]
    fn only_completed_and_failed_status_notify() {
        let st = |s| JobEvent::Status { job: job(s) };
        assert_eq!(
            notice_of(&st(JobStatus::Completed)),
            Some(Notice::Completed("제목".into()))
        );
        assert_eq!(
            notice_of(&st(JobStatus::Failed)),
            Some(Notice::Failed("제목".into()))
        );
        for s in [
            JobStatus::Skipped,
            JobStatus::Running,
            JobStatus::Queued,
            JobStatus::Pausing,
            JobStatus::Paused,
            JobStatus::Interrupted,
        ] {
            assert_eq!(notice_of(&st(s)), None, "{s:?}");
        }
        // 추가(복원된 완료·실패 항목 포함)·정리는 알리지 않는다.
        for s in [JobStatus::Completed, JobStatus::Failed] {
            assert_eq!(notice_of(&JobEvent::Added { job: job(s) }), None);
        }
        assert_eq!(notice_of(&JobEvent::Removed { id: JobId(1) }), None);
    }

    // #342: 생방송 녹화는 녹화 제목 셋을 쓴다. 녹화와 VOD가 한 묶음에 섞이면 지금의 다운로드 제목이다
    #[test]
    fn live_recording_uses_recording_titles() {
        let st = |j| JobEvent::Status { job: j };
        let live = |mut j: JobDto| {
            j.playback_kind = PlaybackKind::Live;
            j
        };
        assert_eq!(
            notice_of(&st(live(job(JobStatus::Completed)))),
            Some(Notice::LiveCompleted("제목".into()))
        );
        assert_eq!(
            notice_of(&st(live(job(JobStatus::Failed)))),
            Some(Notice::LiveFailed("제목".into()))
        );
        assert_eq!(
            notice_of(&st(live(failed_with(ErrorCode::Network)))),
            Some(Notice::LiveStalled("제목".into()))
        );
        assert_eq!(
            notice_of(&JobEvent::Added {
                job: live(job(JobStatus::Completed))
            }),
            None
        );
        let rec = |t: &str| Notice::LiveCompleted(t.into());
        let rec_fail = |t: &str| Notice::LiveFailed(t.into());
        let rec_stall = |t: &str| Notice::LiveStalled(t.into());
        // 녹화만: 녹화 제목(한 건·묶음)
        assert_eq!(
            plan_on(&[rec("녹1"), rec_fail("녹2"), rec_stall("녹3")]),
            vec![
                ("녹화를 마쳤어요", "녹1".to_string()),
                ("녹화를 마치지 못했어요", "녹2".to_string()),
                ("녹화가 멈췄어요", "녹3".to_string()),
            ]
        );
        assert_eq!(
            plan_on(&[rec("가"), rec("나")]),
            vec![("녹화를 마쳤어요", "가 외 1개".to_string())]
        );
        // 같은 종류에 녹화와 VOD가 섞이면 다운로드 제목, 종류마다 따로 판정한다
        assert_eq!(
            plan_on(&[rec("녹1"), done("완1"), rec_fail("녹2")]),
            vec![
                ("다운로드를 마쳤어요", "녹1 외 1개".to_string()),
                ("녹화를 마치지 못했어요", "녹2".to_string()),
            ]
        );
        assert_eq!(
            plan_on(&[stall("멈1"), rec_stall("녹1")]),
            vec![("다운로드가 멈췄어요", "멈1 외 1개".to_string())]
        );
        // 스위치: 녹화 완료는 '완료', 녹화 실패·멈춤은 '문제'를 따른다
        assert_eq!(
            plan(&[rec("녹1"), rec_fail("녹2")], prefs(false, true)),
            vec![("녹화를 마치지 못했어요", "녹2".to_string())]
        );
        assert_eq!(
            plan(&[rec("녹1"), rec_stall("녹2")], prefs(true, false)),
            vec![("녹화를 마쳤어요", "녹1".to_string())]
        );
        // 포커스가 있으면 녹화 완료도 앱 안 갈래로 센다
        assert_eq!(
            dispatch(
                &[rec("녹1"), done("완1")],
                NotifyPrefs::ALL_ON,
                true,
                Some(true)
            )
            .in_app,
            Some(CompletionBatchDto {
                count: 2,
                title: "녹1".into()
            })
        );
        // 녹화 완료 알림도 포커스를 얻으면 지우는 완료 식별자를 쓴다
        assert_eq!(
            notification_id(NOTIFY_LIVE_COMPLETED_TITLE),
            Some(COMPLETED_NOTIFICATION_ID)
        );
        assert_eq!(notification_id(NOTIFY_LIVE_FAILED_TITLE), None);
        assert_eq!(notification_id(NOTIFY_LIVE_STALLED_TITLE), None);
    }

    fn done(t: &str) -> Notice {
        Notice::Completed(t.into())
    }
    fn fail(t: &str) -> Notice {
        Notice::Failed(t.into())
    }
    fn stall(t: &str) -> Notice {
        Notice::Stalled(t.into())
    }
    /// 두 스위치 모두 켬(기본)으로 `plan`
    fn plan_on(n: &[Notice]) -> Vec<Toast> {
        plan(n, NotifyPrefs::ALL_ON)
    }
    fn prefs(completed: bool, problems: bool) -> NotifyPrefs {
        NotifyPrefs {
            completed,
            problems,
        }
    }

    #[test]
    fn single_notice_uses_split_title_and_plain_body() {
        assert_eq!(
            plan_on(&[done("제목")]),
            vec![("다운로드를 마쳤어요", "제목".to_string())]
        );
        assert_eq!(
            plan_on(&[fail("제목")]),
            vec![("다운로드를 마치지 못했어요", "제목".to_string())]
        );
        assert!(plan_on(&[]).is_empty());
    }

    #[test]
    fn same_kind_batches_into_first_plus_count() {
        assert_eq!(
            plan_on(&[done("가"), done("나"), done("다")]),
            vec![("다운로드를 마쳤어요", "가 외 2개".to_string())]
        );
    }

    #[test]
    fn mixed_batch_makes_two_notices() {
        assert_eq!(
            plan_on(&[
                fail("실1"),
                done("완1"),
                done("완2"),
                fail("실2"),
                fail("실3")
            ]),
            vec![
                ("다운로드를 마쳤어요", "완1 외 1개".to_string()),
                ("다운로드를 마치지 못했어요", "실1 외 2개".to_string()),
            ]
        );
    }

    // UI 개편 DC-63 ⑥ T63.7: 한 건 본문은 정리만(앱이 자르지 않음, OS가 자른다), 묶음은 첫 제목만 잘라 개수 조각을 끝에 남긴다
    #[test]
    fn single_body_is_cleaned_not_clipped_batch_clips_first_title_only() {
        let long = format!("\u{202E}{}", "제".repeat(80));
        for (title, body) in plan_on(&[done(&long), fail(&long)]) {
            assert!(!title.contains("치지직"), "{title}");
            assert!(!body.contains('\u{202E}'), "{body}");
            assert_eq!(chzzk_shell::notify::grapheme_count(&body), 80, "{body}");
            assert!(!body.contains('…'), "{body}");
            assert!(!body.contains('\'') && !body.contains('‘'), "{body}");
        }
        // 묶음 셋: 80자소 첫 제목은 40자소로 잘리고 끝 조각은 개수 자리다
        let batch = [done(&long), done("둘"), done("셋")];
        let [(_, body)] = plan_on(&batch).try_into().unwrap();
        assert!(body.ends_with(" 외 2개"), "{body}");
        let first = body.trim_end_matches(" 외 2개");
        assert_eq!(chzzk_shell::notify::grapheme_count(first), 40, "{first}");
        assert!(first.ends_with('…'), "{first}");
    }

    // UI 개편 DC-63 ① T63.6: 묶음 하나에 갈래 ≤ 1(포커스 × '완료' 스위치 4조합). 포커스 있음 → 앱 안 하나(스위치 무관),
    // 포커스 없음 → OS 알림(켬) 또는 0(끔). 같은 완료가 두 갈래에 나오지 않는다
    #[test]
    fn one_branch_per_batch() {
        let batch = [done("가"), fail("나"), done("다")];
        for completed in [true, false] {
            let p = prefs(completed, true);
            let focused = dispatch(&batch, p, true, Some(true));
            assert!(focused.toasts.is_empty() && !focused.attention);
            assert_eq!(
                focused.in_app,
                Some(CompletionBatchDto {
                    count: 2,
                    title: "가".into()
                })
            );
            let away = dispatch(&batch, p, true, Some(false));
            assert_eq!(away.in_app, None);
            let os_done = away
                .toasts
                .iter()
                .filter(|(t, _)| *t == NOTIFY_COMPLETED_TITLE)
                .count();
            assert_eq!(os_done, usize::from(completed), "완료 켬={completed}");
        }
        // 완료가 없는 묶음은 포커스가 있어도 앱 안 갈래가 없다(실패는 목록의 오류 줄)
        assert_eq!(
            dispatch(&[fail("나")], NotifyPrefs::ALL_ON, true, Some(true)).in_app,
            None
        );
        // 창이 없으면 어떤 갈래도 없다
        let none = dispatch(&batch, NotifyPrefs::ALL_ON, false, None);
        assert!(none.in_app.is_none() && none.toasts.is_empty());
    }

    // UI 개편 DC-63 ①④ T63.1·T63.2·T63.4: 묶음 창 안 완료 셋은 묶음 하나(앱 안 갈래 하나, 개수 3)이고, 포커스는 창이
    // 닫힐 때 한 번만 읽는다(창 안에서 포커스가 바뀌어도 갈래는 하나). 창이 닫힌 뒤의 넷째는 새 묶음이다.
    // 포커스 없이 끝난 묶음은 OS 알림이고, 뒤에 포커스를 얻어도 앱 안 갈래가 다시 생기지 않는다(③: dispatch는 묶음당 한 번).
    #[tokio::test]
    async fn batch_window_reads_focus_once() {
        use std::sync::{Arc, Mutex};
        let (n, mut rx) = Notifier::new();
        n.push(done("가"));
        n.push(done("나"));
        n.push(done("다"));
        let (batch, p) = next_batch(&mut rx, Duration::from_millis(30), || NotifyPrefs::ALL_ON)
            .await
            .unwrap();
        assert_eq!(batch.len(), 3);
        // 포커스 시계: 창 안에서 잃었다 얻은 것과 무관하게 창 끝 값 하나로 판정한다
        let reads = Arc::new(Mutex::new(0usize));
        let focus_at_end = |v: bool| {
            *reads.lock().unwrap() += 1;
            Some(v)
        };
        for end in [true, false] {
            let d = dispatch(&batch, p, true, focus_at_end(end));
            let branches = usize::from(d.in_app.is_some()) + usize::from(!d.toasts.is_empty());
            assert_eq!(branches, 1, "창 끝 포커스={end}");
            if end {
                assert_eq!(
                    d.in_app,
                    Some(CompletionBatchDto {
                        count: 3,
                        title: "가".into()
                    })
                );
            }
        }
        assert_eq!(*reads.lock().unwrap(), 2);
        // 창이 닫힌 뒤의 완료는 새 묶음(앱 안 토스트 1 더)
        n.push(done("라"));
        let (b2, _) = next_batch(&mut rx, Duration::from_millis(30), || NotifyPrefs::ALL_ON)
            .await
            .unwrap();
        assert_eq!(b2, vec![done("라")]);
        // '완료' 끔 + 포커스 없음만 갈래 0
        let off = dispatch(&batch, prefs(false, true), true, Some(false));
        assert!(off.in_app.is_none() && off.toasts.is_empty() && !off.attention);
    }

    #[test]
    fn platform_body_escapes_only_on_linux() {
        let b = platform_body("<b>&".into());
        if cfg!(target_os = "linux") {
            assert_eq!(b, "&lt;b&gt;&amp;");
        } else {
            assert_eq!(b, "<b>&");
        }
    }

    #[tokio::test]
    async fn collect_batch_gathers_within_window() {
        let (n, mut rx) = Notifier::new();
        n.push(done("가"));
        n.push(fail("나"));
        let b = collect_batch(&mut rx, Duration::from_millis(30))
            .await
            .unwrap();
        assert_eq!(b, vec![done("가"), fail("나")]);
        drop(n);
        assert_eq!(
            collect_batch(&mut rx, Duration::from_millis(30)).await,
            None
        );
    }

    #[test]
    fn notify_only_without_focus() {
        // 포커스가 있으면 알리지 않는다(토스트·오류 줄로 충분하다).
        assert!(!should_notify(true, Some(true)));
        // 포커스가 없거나 묻지 못하면 주의 요청과 OS 알림.
        assert!(should_notify(true, Some(false)));
        assert!(should_notify(true, None));
        // main 창이 없으면(닫는 중) 알리지 않는다.
        assert!(!should_notify(false, None));
        assert!(!should_notify(false, Some(false)));
    }

    #[tokio::test]
    async fn notifier_queues_notices() {
        let (n, mut rx) = Notifier::new();
        n.push(Notice::Completed("가".into()));
        n.push(Notice::Failed("나".into()));
        assert_eq!(rx.recv().await, Some(Notice::Completed("가".into())));
        assert_eq!(rx.recv().await, Some(Notice::Failed("나".into())));
        drop(rx);
        // 출구가 사라져도 패닉하지 않는다.
        n.push(Notice::Completed("다".into()));
    }

    // AC-F4-02: plan() 4조합(둘 켬·완료 끔·문제 끔·둘 끔) × 완료·실패·멈춤이 섞인 묶음
    #[test]
    fn plan_drops_switched_off_kinds() {
        let batch = [
            done("완1"),
            fail("실1"),
            stall("멈1"),
            done("완2"),
            fail("실2"),
        ];
        let c = ("다운로드를 마쳤어요", "완1 외 1개".to_string());
        let f = ("다운로드를 마치지 못했어요", "실1 외 1개".to_string());
        let st = ("다운로드가 멈췄어요", "멈1".to_string());
        assert_eq!(
            plan(&batch, prefs(true, true)),
            vec![c.clone(), f.clone(), st.clone()]
        );
        assert_eq!(plan(&batch, prefs(false, true)), vec![f, st]);
        assert_eq!(plan(&batch, prefs(true, false)), vec![c]);
        assert!(plan(&batch, prefs(false, false)).is_empty());
    }

    // AC-F4-02(DC-F4.2): 주의 요청은 나가는 알림이 0건이면 0회, 1건 이상이면 묶음당 1회
    #[test]
    fn attention_only_when_something_goes_out() {
        let only_done = [done("가"), done("나")];
        // 완료만 모였는데 완료 끔 → 알림 0·주의 요청 0
        let d = dispatch(&only_done, prefs(false, true), true, Some(false));
        assert_eq!(
            d,
            Dispatch {
                attention: false,
                toasts: vec![],
                in_app: None,
            }
        );
        // 둘 다 끔 → 어떤 묶음도 0·0
        let mixed = [done("가"), fail("나"), stall("다")];
        let d = dispatch(&mixed, prefs(false, false), true, None);
        assert!(!d.attention && d.toasts.is_empty());
        // 완료 끔 + 실패 1건 → 알림 1·주의 요청 1(AC-F4-12의 단위 쪽)
        let d = dispatch(
            &[done("가"), fail("나")],
            prefs(false, true),
            true,
            Some(false),
        );
        assert!(d.attention);
        assert_eq!(
            d.toasts,
            vec![("다운로드를 마치지 못했어요", "나".to_string())]
        );
        // 여러 건이 나가도 주의 요청은 묶음당 한 번(bool)이다
        let d = dispatch(&mixed, NotifyPrefs::ALL_ON, true, Some(false));
        assert!(d.attention);
        assert_eq!(d.toasts.len(), 3);
        // 창 조건이 거짓이면(포커스 있음·창 없음) 스위치와 상관없이 0·0
        for (has_main, focused) in [(true, Some(true)), (false, None)] {
            let d = dispatch(&mixed, NotifyPrefs::ALL_ON, has_main, focused);
            assert!(!d.attention && d.toasts.is_empty());
            // 포커스가 있으면 완료는 앱 안 갈래 하나(DC-63)
            assert_eq!(d.in_app.is_some(), has_main);
        }
    }

    // AC-F4-03(DC-F4.9): 묶음을 모으는 중에 설정이 바뀌면 내보낼 때의 값을 쓴다. 완료 3 + 실패 2·"문제" 끔 →
    // 완료 알림 1건 "외 2개"·실패 알림 0(꺼진 종류는 "외 n개"에 세지 않는다)
    #[tokio::test]
    async fn prefs_are_read_after_the_batch_closes() {
        use std::sync::{Arc, Mutex};
        let current = Arc::new(Mutex::new(NotifyPrefs::ALL_ON));
        let reads = Arc::new(Mutex::new(0usize));
        let (n, mut rx) = Notifier::new();
        n.push(done("완1"));
        let (cur, rd) = (Arc::clone(&current), Arc::clone(&reads));
        let task = tokio::spawn(async move {
            next_batch(&mut rx, Duration::from_millis(200), move || {
                *rd.lock().unwrap() += 1;
                *cur.lock().unwrap()
            })
            .await
        });
        // 태스크가 첫 알릴 일을 받고 창 안에서 기다리게 한 뒤(현재 스레드 런타임) 설정을 바꾼다
        tokio::task::yield_now().await;
        assert_eq!(
            *reads.lock().unwrap(),
            0,
            "창이 닫히기 전에 설정을 읽지 않는다"
        );
        *current.lock().unwrap() = prefs(true, false);
        n.push(fail("실1"));
        n.push(done("완2"));
        n.push(fail("실2"));
        n.push(done("완3"));
        let (batch, p) = task.await.unwrap().unwrap();
        assert_eq!(*reads.lock().unwrap(), 1, "묶음마다 한 번 읽는다");
        assert_eq!(p, prefs(true, false));
        assert_eq!(batch.len(), 5);
        let d = dispatch(&batch, p, true, Some(false));
        assert_eq!(
            d.toasts,
            vec![("다운로드를 마쳤어요", "완1 외 2개".to_string())]
        );
        assert!(d.attention);
        // 다음 묶음은 다시 그 시점 값(재시작 없이)
        *current.lock().unwrap() = NotifyPrefs::ALL_ON;
        let mut rx2 = {
            let (n2, rx2) = Notifier::new();
            n2.push(fail("실3"));
            rx2
        };
        let (b2, p2) = next_batch(&mut rx2, Duration::from_millis(10), || {
            *current.lock().unwrap()
        })
        .await
        .unwrap();
        assert_eq!(
            plan(&b2, p2),
            vec![("다운로드를 마치지 못했어요", "실3".to_string())]
        );
    }

    // 완료 OS 알림만 지울 식별자를 갖는다(UI 개편 DC-63 ⑤, 개정 16): 포커스를 얻으면 이 식별자만 지우므로 실패·멈춤 알림은 남는다
    #[test]
    fn only_completed_toasts_carry_the_clearable_id() {
        assert_eq!(
            notification_id(NOTIFY_COMPLETED_TITLE),
            Some(COMPLETED_NOTIFICATION_ID)
        );
        assert_eq!(notification_id(NOTIFY_FAILED_TITLE), None);
        assert_eq!(notification_id(NOTIFY_STALLED_TITLE), None);
        let batch = [
            Notice::Completed("가".into()),
            Notice::Failed("나".into()),
            Notice::Stalled("다".into()),
        ];
        let ids: Vec<Option<i32>> = plan(&batch, NotifyPrefs::ALL_ON)
            .iter()
            .map(|(t, _)| notification_id(t))
            .collect();
        assert_eq!(ids, vec![Some(COMPLETED_NOTIFICATION_ID), None, None]);
        // builder에 넘기는 단계도 같은 식별자를 싣는다(F4-M2 리뷰 D1)
        let specs = toast_specs(plan(&batch, NotifyPrefs::ALL_ON));
        let ids: Vec<Option<i32>> = specs.iter().map(|s| s.id).collect();
        assert_eq!(ids, vec![Some(COMPLETED_NOTIFICATION_ID), None, None]);
        assert_eq!(specs[0].title, NOTIFY_COMPLETED_TITLE);
        assert_eq!(specs[0].body, platform_body("가".into()));
    }

    /// 함수 본문(시그니처 줄부터 첫 `\n}\n`까지)
    fn fn_body<'a>(src: &'a str, sig: &str) -> &'a str {
        let start = src.find(sig).unwrap_or_else(|| panic!("{sig} 없음"));
        let body = &src[start..];
        &body[..body.find("\n}\n").unwrap()]
    }

    /// 식별자·지우기 배선(F4-M2 리뷰 D1·D2): 플러그인 builder와 D-Bus 호출은 시험 앱에서 관찰할 수 없어 글자로 지킨다.
    /// 알림 태스크는 `toast_specs`의 식별자를 builder에 붙여야 하고(빠지면 완료 알림이 무작위 식별자라 지워지지 않는다),
    /// 지우기는 포커스 처리 스레드가 아니라 블로킹 풀에서 해야 한다.
    #[test]
    fn toast_id_and_clear_are_wired() {
        // 이 파일의 원문에서 시험 모듈 앞까지만 본다(아래 글자 자체가 걸리지 않게)
        let src = include_str!("sink.rs");
        let src = &src[..src.find("\n#[cfg(test)]\nmod tests").unwrap()];
        let notifier = fn_body(src, "\npub fn spawn_notifier<R: Runtime>(");
        assert_eq!(
            notifier
                .matches(
                    "for spec in toast_specs(d.toasts) {\n                show_toast(&app, spec);"
                )
                .count(),
            1,
            "알림 태스크가 toast_specs → show_toast로 띄우지 않는다"
        );
        assert!(
            !notifier.contains(".builder()"),
            "builder는 show_toast 한 곳"
        );
        let show = fn_body(src, "\nfn show_toast<R: Runtime>(");
        let id = show
            .find("if let Some(id) = spec.id {\n        n = n.id(id);\n    }")
            .expect("식별자를 builder에 붙이지 않는다");
        assert!(id < show.find("n.show()").unwrap(), "띄우기 전에 붙인다");
        let clear = fn_body(src, "\npub fn clear_completed_notifications<R: Runtime>(");
        let spawn = clear
            .find("tauri::async_runtime::spawn_blocking(move ||")
            .expect("지우기를 블로킹 풀로 넘기지 않는다");
        let remove = clear
            .find("remove_active(vec![COMPLETED_NOTIFICATION_ID])")
            .unwrap();
        assert!(spawn < remove, "지우기는 블로킹 풀 안에서");
        assert_eq!(clear.matches("remove_active(").count(), 1);
    }
}
