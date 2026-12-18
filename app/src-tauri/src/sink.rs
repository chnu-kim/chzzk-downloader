//! `ChannelSink`: 매니저 이벤트를 웹뷰 Channel로 보내는 sink(§6.1), 그리고 완료·실패 알림.
//!
//! 매니저는 상태 잠금을 쥔 채 sink를 부른다. 창 API(`is_focused`·`request_user_attention`)와 OS 알림은
//! 메인 스레드를 오가므로 여기서 부르면, 메인 스레드에서 같은 잠금을 기다리는 창 닫기 처리(`running_count`)와
//! 교착할 수 있다. 그래서 sink는 알릴 일을 큐에 넣기만 하고, 알림은 별도 태스크(`spawn_notifier`)가 한다.
//!
//! 알림 종류별 스위치(f4 DC-F4.1·F4.2·F4.9): 묶음을 다 모은 뒤 그 시점 설정으로 꺼진 종류를 빼고, 나가는 알림이
//! 한 건도 없으면 주의 요청도 하지 않는다. 종류 판정은 셸 `notify::NOTIFY_TITLE_SWITCHES` 표 하나를 따른다.

use chzzk_shell::ErrorCode;
use chzzk_shell::EventSink;
use chzzk_shell::consts::NOTIFY_BATCH_MS;
use chzzk_shell::dto::{JobEvent, JobStatus};
use chzzk_shell::notify::{
    NOTIFY_COMPLETED_TITLE, NOTIFY_FAILED_TITLE, NOTIFY_STALLED_TITLE, NotifyPrefs,
    escape_linux_markup, many_body, notify_title_text, switch_of,
};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, UserAttentionType};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

/// 알릴 일 하나(작업 제목).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Notice {
    Completed(String),
    Failed(String),
    /// 연결 대기가 상한(30분)을 넘겨 네트워크 오류로 멈춘 작업. 인내를 다 써야만 네트워크 실패가 `failed`가 되므로
    /// `failed` + `ErrorCode::Network`가 곧 "상한 초과"다. 일반 실패 묶음과 따로 한 건이다.
    Stalled(String),
}

/// 알릴 일의 종류(묶음 기준)
#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Completed,
    Failed,
    Stalled,
}

impl Notice {
    /// 종류와 영상 제목
    fn parts(&self) -> (Kind, &str) {
        match self {
            Notice::Completed(t) => (Kind::Completed, t),
            Notice::Failed(t) => (Kind::Failed, t),
            Notice::Stalled(t) => (Kind::Stalled, t),
        }
    }
}

/// OS로 내보낼 알림 한 건(제목, 본문).
pub type Toast = (&'static str, String);

/// 한 묶음 창에 모인 알릴 일을 알림으로 만든다. 완료·실패·멈춤은 따로 묶어 각각 한 건이다(섞이면 이 순서로 최대
/// 세 건). 본문은 정리·절단한 영상 제목뿐이고, 둘 이상이면 "{첫 제목} 외 {n}개"다(D38).
/// `prefs`가 끈 종류(제목이 따르는 스위치, 셸 표)는 내지 않고 "외 n개"에도 세지 않는다(DC-F4.9). 표에 없는 제목은 내지 않는다.
pub fn plan(notices: &[Notice], prefs: NotifyPrefs) -> Vec<Toast> {
    let mut out = Vec::new();
    for (kind, title) in [
        (Kind::Completed, NOTIFY_COMPLETED_TITLE),
        (Kind::Failed, NOTIFY_FAILED_TITLE),
        (Kind::Stalled, NOTIFY_STALLED_TITLE),
    ] {
        if !switch_of(title).is_some_and(|s| prefs.allows(s)) {
            continue;
        }
        let t: Vec<String> = notices
            .iter()
            .map(Notice::parts)
            .filter(|(k, _)| *k == kind)
            .map(|(_, text)| notify_title_text(text))
            .collect();
        match t.as_slice() {
            [] => {}
            [one] => out.push((title, one.clone())),
            [first, ..] => out.push((title, many_body(first, t.len() - 1))),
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

/// 묶음 하나로 할 일: 주의 요청(작업 표시줄·Dock)을 할지와 OS 알림 목록.
#[derive(Debug, PartialEq, Eq)]
pub struct Dispatch {
    pub attention: bool,
    pub toasts: Vec<Toast>,
}

/// 묶음 하나의 판정. 창 조건(`should_notify`)이 거짓이면 아무것도 하지 않고, 참이면 켠 종류의 알림을 내며
/// 나가는 알림이 한 건 이상일 때만 주의 요청을 묶음당 1회 한다(DC-F4.2).
pub fn dispatch(
    batch: &[Notice],
    prefs: NotifyPrefs,
    has_main: bool,
    focused: Option<bool>,
) -> Dispatch {
    if !should_notify(has_main, focused) {
        return Dispatch {
            attention: false,
            toasts: Vec::new(),
        };
    }
    let toasts = plan(batch, prefs);
    Dispatch {
        attention: !toasts.is_empty(),
        toasts,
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
/// 매니저는 전이할 때만 `Status`를 보내므로 같은 작업을 두 번 알리지 않는다.
pub fn notice_of(e: &JobEvent) -> Option<Notice> {
    match e {
        JobEvent::Status { job } if job.status == JobStatus::Completed => {
            Some(Notice::Completed(job.title.clone()))
        }
        JobEvent::Status { job } if job.status == JobStatus::Failed => {
            // 네트워크 오류로 실패 = 연결 대기 상한을 넘겨 멈춘 것(오류 원문·경로는 알림에 넣지 않는다)
            if job
                .error
                .as_ref()
                .is_some_and(|e| e.code == ErrorCode::Network)
            {
                Some(Notice::Stalled(job.title.clone()))
            } else {
                Some(Notice::Failed(job.title.clone()))
            }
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
            if d.attention
                && let Err(e) = w.request_user_attention(Some(UserAttentionType::Informational))
            {
                tracing::debug!(error = %e, "주의 요청 실패");
            }
            for (title, body) in d.toasts {
                if let Err(e) = app
                    .notification()
                    .builder()
                    .title(title)
                    .body(platform_body(body))
                    .show()
                {
                    tracing::warn!(error = %e, "알림을 띄우지 못함");
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use chzzk_core::PlaybackKind;
    use chzzk_shell::JobId;
    use chzzk_shell::dto::{ContentKindDto, JobDto};

    fn job(status: JobStatus) -> JobDto {
        JobDto {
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
            vec![("받기가 멈췄어요", "제목".to_string())]
        );
        assert_eq!(
            plan_on(&[Notice::Stalled("가".into()), Notice::Stalled("나".into())]),
            vec![("받기가 멈췄어요", "가 외 1개".to_string())]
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
                ("받기가 멈췄어요", "멈1".to_string()),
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

    #[test]
    fn body_is_cleaned_clipped_and_has_no_app_name() {
        let long = format!("\u{202E}{}", "제".repeat(80));
        for (title, body) in plan_on(&[done(&long), fail(&long)]) {
            assert!(!title.contains("치지직"), "{title}");
            assert!(!body.contains('\u{202E}'), "{body}");
            assert!(chzzk_shell::notify::grapheme_count(&body) <= 40, "{body}");
            assert!(body.ends_with('…'), "{body}");
            assert!(!body.contains('\'') && !body.contains('‘'), "{body}");
        }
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
        let st = ("받기가 멈췄어요", "멈1".to_string());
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
                toasts: vec![]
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
}
