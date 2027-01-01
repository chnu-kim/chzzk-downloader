//! Tauri command(docs/design/app.md §4). 인자를 풀어 `chzzk_shell`을 부르는 얇은 층이다.
//!
//! 모두 `async`다. 동기 command는 메인 스레드에서 돌아 설정 저장(`fsync`) 같은 I/O가 창을 멈추게 한다.
//! 창·플러그인이 필요한 것(폴더 선택, 파일 열기, 클립보드, 종료)만 여기서 Tauri API를 부른다.
//! `AppHandle`을 받는 command는 테스트의 mock 런타임에서도 등록되도록 `R: Runtime`으로 둔다.

use std::path::PathBuf;
use std::sync::atomic::Ordering;

use chzzk_core::chat::SubtitleFormat;
use chzzk_core::{ContentRef, PlaybackKind};
use chzzk_shell::after_action::{ClockRead, SetChoiceError};
use chzzk_shell::app::{ChatCheck, Reveal, chzzk_link, content_page_url};
use chzzk_shell::chat::ChatOutputCheck;
use chzzk_shell::dto::{
    AfterActionChoice, AfterActionDto, AppFolder, AppInfo, AuthStatusDto, ChannelClipsDto,
    ChannelLiveStatusDto, ChannelVideosDto, CrashReportDecision, CrashReportResolved, EditorsDto,
    EngineProbe, EnqueueRequest, FileNameTemplatePreview, HelpId, InviteDto, JobDto, JobEvent,
    LegacyImportDto, LibraryFileDto, LibraryRecordDto, LibraryRemoveStage, LibraryTrashDto,
    MyChannelDto, OnExisting, OutputCheck, RelinkResultDto, ResolvedDto, ScanResultDto,
    SettingsDto, SettingsPatch, TimeRangeDto, UpdateCheckDto, UpdateInfoDto, UpdateInstallDto,
    WatchOpenDto, WebPage,
};
use chzzk_shell::manager::QUIT_TIMEOUT;
use chzzk_shell::{App, AppError, JobId};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State, Window};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::Quitting;
use crate::after_action::{AfterActionState, handle_event, job_views};
use crate::auth_io::AuthIoState;
use crate::drag_out::DragPicture;
use crate::show::{ShowGate, apply_theme, elapsed_ms, show_main};
use crate::sink::{ChannelSink, Notifier};
use crate::smoke::{EXIT_MARKER, SmokeState, write_marker};
use crate::status::{StatusState, emit_keep_awake};
use crate::update_io::{AppInstallHost, PluginUpdateSource};

type Res<T> = Result<T, AppError>;

fn internal(what: &str, e: impl std::fmt::Display) -> AppError {
    AppError::internal(format!("{what}: {e}"))
}

#[tauri::command]
pub async fn app_info<R: Runtime>(app: AppHandle<R>, state: State<'_, App>) -> Res<AppInfo> {
    let mut info = state.info(&app.package_info().version.to_string());
    info.crash_notice = crate::crash_notice(&app);
    Ok(info)
}

#[tauri::command]
pub async fn get_settings(state: State<'_, App>) -> Res<SettingsDto> {
    Ok(state.settings.get())
}

#[tauri::command]
pub async fn update_settings<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, App>,
    patch: SettingsPatch,
) -> Res<SettingsDto> {
    let theme_changed = patch.theme.is_some();
    let dto = state.update_settings(patch)?;
    if theme_changed {
        apply_theme(&app);
    }
    Ok(dto)
}

/// D10 크래시 보고 동의 결과·설정 스위치 끔(f2 DC-F2.4·F2.5). 설정 두 키와 기록의 송신 상태를 바꾸고, 보내기는 뒤에서
/// 띄운다(command가 네트워크를 기다리지 않는다). 크래시 감지를 하지 않는 실행이면 invalidInput
#[tauri::command]
pub async fn resolve_crash_report<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, App>,
    decision: CrashReportDecision,
) -> Res<CrashReportResolved> {
    let sender = app
        .try_state::<crate::CrashReports>()
        .map(|c| c.0.clone())
        .ok_or_else(|| AppError::invalid_input("크래시 보고를 다루지 않는 실행입니다"))?;
    let r = sender.resolve(&state.settings, decision).await?;
    crate::spawn_crash_flush(&app);
    Ok(r)
}

/// B6 [×](f1 DC-F1.5, AF-04): 크래시 기록의 확인 표시를 쓴다. 크래시 감지를 하지 않는 실행이면 invalidInput,
/// 쓰기에 실패하면 그 오류(프런트는 이번 실행 동안만 숨긴다, [사양 보충 S-2])
#[tauri::command]
pub async fn acknowledge_crash<R: Runtime>(app: AppHandle<R>) -> Res<()> {
    let sender = app
        .try_state::<crate::CrashReports>()
        .map(|c| c.0.clone())
        .ok_or_else(|| AppError::invalid_input("크래시 기록을 다루지 않는 실행입니다"))?;
    sender.acknowledge()
}

/// D10 '보낼 내용' 펼침·설정 › 정보 자동 판 미리 보기(f2 DC-F2.12, M-4): 지금 기록을 보낸다면 보낼 본문(JSON 한 줄,
/// 보내는 바이트와 같다). 크래시 감지를 하지 않는 실행·기록 없음·켬 표지가 꺼진 OS·보낼 수 없는 환경이면 null(펼침을 그리지 않는다).
/// 읽기만 하고 로그인 gate 뒤다(D10·스위치는 로그인한 화면에만 있다)
#[tauri::command]
pub async fn crash_report_preview<R: Runtime>(app: AppHandle<R>) -> Res<Option<String>> {
    Ok(app
        .try_state::<crate::CrashReports>()
        .and_then(|c| c.0.preview()))
}

/// 프런트의 현지 오프셋(분, 현지 − UTC). 시간대별 속도 제한 판정에 쓴다(f7 DC-F7.10). 로그인 없이 부른다(`OPEN_COMMANDS`)
#[tauri::command]
pub async fn set_local_offset(state: State<'_, App>, minutes: i32) -> Res<()> {
    state.set_local_offset(minutes)
}

#[tauri::command]
pub async fn set_naver_cookies(
    state: State<'_, App>,
    nid_aut: String,
    nid_ses: String,
) -> Res<SettingsDto> {
    state.settings.set_naver_cookies(&nid_aut, &nid_ses)
}

#[tauri::command]
pub async fn clear_naver_cookies(state: State<'_, App>) -> Res<SettingsDto> {
    state.settings.clear_naver_cookies()
}

#[tauri::command]
pub async fn import_legacy(
    state: State<'_, App>,
    dir: Option<String>,
) -> Res<Option<LegacyImportDto>> {
    state.settings.import_legacy(dir.as_deref())
}

/// 예전 설정 가져오기 알림의 [나중에](UI 개편 DC-71): 이번 실행에서 지우고 다음 실행에도 묻지 않는다.
#[tauri::command]
pub async fn answer_legacy(state: State<'_, App>) -> Res<()> {
    state.settings.answer_legacy();
    Ok(())
}

/// 폴더 선택 창. JS에 dialog 권한을 주지 않으려고 Rust에서 연다(§11).
///
/// 시작 폴더는 `initial`이 있는 폴더면 그것, 아니면 기본 저장 폴더다(`SettingsService::folder_dialog_start`, DC-F5.5).
/// `title`은 창 제목(묻기 창만 넘긴다, 문구 원천은 JS copy deck, DC-F5.6). 비면 OS 기본 제목이다.
///
/// 부른 창을 부모로 둔다(app.md 구현 중 변경 701·702, DC-F5.6): Windows는 창이 떠 있는 동안 앱 창 입력을 막고,
/// macOS는 그 창에 붙은 시트로 연다. 부모 핸들을 얻지 못하면 플러그인이 부모 없이 연다. Linux(rfd gtk3 백엔드)는
/// 부모를 쓰지 않으므로 창이 떠 있는 동안 앱 창을 꺼 두었다가(`set_enabled(false)`, gtk `set_sensitive`) 되돌린다.
#[tauri::command]
pub async fn pick_folder<R: Runtime>(
    app: AppHandle<R>,
    window: Window<R>,
    initial: Option<String>,
    title: Option<String>,
) -> Res<Option<String>> {
    let title = title.filter(|t| !t.trim().is_empty());
    let picked = tauri::async_runtime::spawn_blocking(move || {
        // 시작 폴더 확인(`is_dir`)은 끊긴 네트워크 드라이브에서 오래 막힐 수 있어 async 런타임 밖에서 한다.
        let start = app
            .state::<App>()
            .settings
            .folder_dialog_start(initial.as_deref());
        // 창이 떠 있는 동안 '다 마치면' 카운트다운을 멈춘다([켜 두기]를 누를 수 없다, Codex 리뷰 high 1). 앱 창을 끄기
        // 전에 쥐어 창을 다시 켠 뒤에 놓는다(지역 변수는 거꾸로 놓인다, Codex 증분 리뷰 medium 3, 954)
        let _modal = crate::after_action::NativeModalGuard::new(app.clone());
        let _blocked = OwnerBlock::new(&window, DISABLE_OWNER_WHILE_OPEN);
        let mut d = app.dialog().file().set_parent(&window);
        if let Some(dir) = start {
            d = d.set_directory(dir);
        }
        if let Some(t) = title {
            d = d.set_title(t);
        }
        d.blocking_pick_folder()
    })
    .await
    .map_err(|e| internal("폴더 선택 창", e))?;
    let Some(fp) = picked else {
        return Ok(None);
    };
    let path = fp.into_path().map_err(|e| internal("폴더 경로", e))?;
    match path.to_str() {
        Some(s) => Ok(Some(s.to_string())),
        None => Err(AppError::invalid_input(format!(
            "폴더 경로에 쓸 수 없는 글자가 있습니다: {}",
            path.to_string_lossy()
        ))),
    }
}

/// 폴더 창이 떠 있는 동안 부른 창을 끌지. Windows·macOS는 `set_parent`가 막으므로 끄지 않는다. 그 밖(Linux 등)은
/// tauri-plugin-dialog 기본 기능의 rfd gtk3 백엔드가 부모 핸들을 쓰지 않아 직접 끈다(app.md 구현 중 변경 702).
const DISABLE_OWNER_WHILE_OPEN: bool = cfg!(not(any(windows, target_os = "macos")));

/// 폴더 창의 부모가 될 창. 시험에서 가짜로 바꾸려고 둔다.
trait DialogOwner {
    /// 지금 켜져 있는지. 알 수 없으면 `None`(끄지 않는다: 되돌릴 근거가 없다).
    fn enabled(&self) -> Option<bool>;
    fn set_enabled(&self, enabled: bool);
}

impl<R: Runtime> DialogOwner for Window<R> {
    fn enabled(&self) -> Option<bool> {
        self.is_enabled().ok()
    }

    fn set_enabled(&self, enabled: bool) {
        if let Err(e) = Window::set_enabled(self, enabled) {
            tracing::warn!(enabled, error = %e, "폴더 창 부모 켜기·끄기 실패");
        }
    }
}

/// 살아 있는 동안 창을 꺼 두고, 사라질 때(창이 닫히거나 패닉) 켠다. 이미 꺼져 있던 창은 건드리지 않는다.
struct OwnerBlock<'a, O: DialogOwner> {
    owner: &'a O,
    restore: bool,
}

impl<'a, O: DialogOwner> OwnerBlock<'a, O> {
    fn new(owner: &'a O, disable: bool) -> Self {
        let restore = disable && owner.enabled() == Some(true);
        if restore {
            owner.set_enabled(false);
        }
        Self { owner, restore }
    }
}

impl<O: DialogOwner> Drop for OwnerBlock<'_, O> {
    fn drop(&mut self) {
        if self.restore {
            self.owner.set_enabled(true);
        }
    }
}

/// 설정 화면의 파일 이름 규칙 입력 검증과 예시 이름(docs/design/features/filename-template.md T7). 읽을 수 없는
/// 템플릿은 오류가 아니라 `invalid` 데이터로 돌려준다.
#[tauri::command]
pub async fn preview_file_name_template(
    state: State<'_, App>,
    template: String,
) -> Res<FileNameTemplatePreview> {
    Ok(state.preview_file_name_template(&template))
}

#[tauri::command]
pub async fn resolve(state: State<'_, App>, url: String) -> Res<ResolvedDto> {
    state.resolve(&url).await
}

/// `saveChat`·`chatSubtitle`은 없어도 된다(채팅 없이 판정, chat.md §4.4). `durationSecs`(영상 길이)는 구간 접미사 끝 숫자에만 쓴다(UI 개편 DC-42)
#[tauri::command]
#[allow(clippy::too_many_arguments)] // command 인자는 IPC 키 그대로 펼친다
pub async fn check_output(
    state: State<'_, App>,
    folder: Option<String>,
    file_name: String,
    content: ContentRef,
    quality_id: String,
    expected_kind: PlaybackKind,
    range: Option<TimeRangeDto>,
    duration_secs: Option<f64>,
    save_chat: Option<bool>,
    chat_subtitle: Option<SubtitleFormat>,
) -> Res<OutputCheck> {
    state.check_output(
        folder.as_deref(),
        &file_name,
        &content,
        &quality_id,
        expected_kind,
        range,
        duration_secs,
        ChatCheck {
            save_chat: save_chat.unwrap_or(false),
            subtitle: chat_subtitle,
        },
    )
}

#[tauri::command]
pub async fn enqueue(state: State<'_, App>, req: EnqueueRequest) -> Res<JobDto> {
    state.enqueue(req).await
}

#[tauri::command]
pub async fn list_jobs(state: State<'_, App>) -> Res<Vec<JobDto>> {
    Ok(state.manager.list())
}

/// 구독자를 이 Channel로 바꾸고 스냅샷을 돌려준다(앱 시작·웹뷰 새로고침).
#[tauri::command]
pub async fn subscribe_jobs(
    state: State<'_, App>,
    notifier: State<'_, Notifier>,
    on_event: Channel<JobEvent>,
) -> Res<Vec<JobDto>> {
    Ok(state.manager.subscribe(Box::new(ChannelSink::new(
        on_event,
        notifier.inner().clone(),
    ))))
}

#[tauri::command]
pub async fn pause_job(state: State<'_, App>, id: JobId) -> Res<()> {
    state.manager.pause(id)
}

/// 생방송 녹화를 멈추고 받은 만큼 마무리한다(취소가 아니다).
#[tauri::command]
pub async fn stop_job(state: State<'_, App>, id: JobId) -> Res<()> {
    state.manager.stop_job(id)
}

#[tauri::command]
pub async fn resume_job(state: State<'_, App>, id: JobId, restart: bool) -> Res<()> {
    state.resume_job(id, restart).await
}

/// 예약 행 [지금 받기](f7 DC-F7.4): 예약을 지우고 곧바로 줄에서 시작한다.
#[tauri::command]
pub async fn start_scheduled_now(state: State<'_, App>, id: JobId) -> Res<()> {
    state.start_scheduled_now(id)
}

/// 완료 작업의 채팅 파일 이름 충돌(자막 → 기록, chat.md §4.4).
#[tauri::command]
pub async fn check_chat_output(
    state: State<'_, App>,
    id: JobId,
    subtitle: SubtitleFormat,
) -> Res<ChatOutputCheck> {
    state.manager.check_chat_output(id, subtitle)
}

/// 완료 작업의 채팅을 받거나 이어받는다(소유 판정은 `resume_job`과 같은 길, chat.md §4.5).
#[tauri::command]
pub async fn fetch_chat(
    state: State<'_, App>,
    id: JobId,
    restart: bool,
    on_existing: OnExisting,
) -> Res<()> {
    state.fetch_chat(id, restart, on_existing).await
}

/// 받는 중·대기 중인 채팅을 멈춘다.
#[tauri::command]
pub async fn pause_chat(state: State<'_, App>, id: JobId) -> Res<()> {
    state.manager.pause_chat(id)
}

#[tauri::command]
pub async fn remove_job<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, App>,
    id: JobId,
) -> Res<()> {
    // 지우기 전에 알린다: 지운 뒤에 알리면 그 사이 틱이 지운 목록으로 발동할 수 있다(Codex 증분 리뷰 medium 5, 953)
    crate::after_action::note_removing(&app, id);
    state.manager.remove(id).await
}

#[tauri::command]
pub async fn clear_finished(state: State<'_, App>) -> Res<()> {
    state.manager.clear_finished();
    Ok(())
}

#[tauri::command]
pub async fn open_output(state: State<'_, App>, id: JobId) -> Res<()> {
    let path = state.open_target(id)?;
    open_file(path).await
}

/// 완료한 작업들의 파일을 창 밖으로 끌어 놓는다(Windows). 놓거나 그만두면 끝난다. 하나라도 없으면 끌지 않고 그 파일을 알린다
#[tauri::command]
pub async fn drag_output<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, App>,
    ids: Vec<JobId>,
    picture: Option<DragPicture>,
) -> Res<()> {
    let paths = ids
        .into_iter()
        .map(|id| state.open_target(id))
        .collect::<Res<_>>()?;
    crate::drag_out::start(app, paths, picture).await
}

/// 같은 이름 충돌 알림의 [파일 열기](UI 개편 DC-70 70.1): `check_output`이 "있다"고 돌려준 기존 파일만 연다.
#[tauri::command]
pub async fn open_existing_output(state: State<'_, App>, path: String) -> Res<()> {
    let p = state.existing_output_target(&path)?;
    open_file(p).await
}

/// 셸이 여는 동안 비동기 스레드를 막지 않는다
async fn open_file(path: PathBuf) -> Res<()> {
    tauri::async_runtime::spawn_blocking(move || crate::open_file::open(&path))
        .await
        .map_err(|e| internal("파일 열기", e))?
        .map_err(|e| internal("파일 열기", e))
}

#[tauri::command]
pub async fn reveal_output<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, App>,
    id: JobId,
) -> Res<()> {
    open_reveal(&app, state.reveal_target(id)?)
}

fn open_reveal<R: Runtime>(app: &AppHandle<R>, target: Reveal) -> Res<()> {
    let r = match target {
        Reveal::Item(p) => app.opener().reveal_item_in_dir(p),
        Reveal::Folder(p) => app.opener().open_path(p.to_string_lossy(), None::<&str>),
    };
    r.map_err(|e| internal("폴더 열기", e))
}

/// 종료 준비: 받는 중인 작업을 멈춰(최대 3초) 저장한다. 이 호출이 종료를 맡았으면 `true`.
///
/// 한 번만 돈다. 두 번째 호출(D1 `[닫기]` 두 번 누르기 등)이 첫 호출의 대기 중에 다시 돌면, 이미 멈추는 중인
/// 작업(사용자 일시정지로 `pausing`인 것 포함)을 곧바로 `interrupted`로 저장하고 먼저 끝내 버린다.
pub async fn begin_quit(state: &App, quitting: &Quitting) -> bool {
    if quitting.0.swap(true, Ordering::SeqCst) {
        return false;
    }
    state.manager.quit(QUIT_TIMEOUT).await;
    true
}

/// D1에서 `[닫기]`: 받는 중인 작업을 멈춰 저장한 뒤 종료한다. 이미 종료 중이면 아무것도 하지 않는다.
#[tauri::command]
pub async fn quit<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, App>,
    quitting: State<'_, Quitting>,
) -> Res<()> {
    // `Quitting`이 서 있는 동안 창 닫기·앱 종료 요청은 D1 없이 막힌다(`guard_close`).
    if begin_quit(&state, &quitting).await {
        app.exit(0);
    }
    Ok(())
}

/// 설정 화면의 "설정 폴더 열기 / 로그 폴더 열기"와 저장 폴더 "폴더 열기"(S2). JS에 opener 권한이 없어 Rust가 연다.
#[tauri::command]
pub async fn open_app_folder<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, App>,
    kind: AppFolder,
) -> Res<()> {
    let dir = state.folder_target(kind)?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| internal("폴더 열기", e))
}

/// 로그인 서버의 고정 페이지(개인정보 처리방침·라이선스·도움말)를 기본 브라우저로 연다. 로그인 전에도 부를 수 있다(gate 허용 목록).
/// `anchor`는 도움말 주제(오류 L2 링크, `/help#<id>`). 닫힌 집합 밖은 역직렬화에서, 도움말 밖의 앵커는 `invalidInput`으로 거부한다
#[tauri::command]
pub async fn open_web_page(
    state: State<'_, App>,
    io: State<'_, AuthIoState>,
    page: WebPage,
    anchor: Option<HelpId>,
) -> Res<()> {
    let url = state.web_page_url(page, anchor)?;
    if io.0.open_url(&url) {
        Ok(())
    } else {
        Err(AppError::internal("브라우저를 열지 못했습니다"))
    }
}

/// 받기 전 미리보기를 연다(preview.md §5.2). 게이트·total 탐색은 셸이 하고, `src`는 `watch:` 주소다(서명 주소는 Rust 밖으로 나가지 않는다)
#[tauri::command]
pub async fn watch_open(
    state: State<'_, App>,
    url: String,
    content: ContentRef,
) -> Res<WatchOpenDto> {
    state.watch.open(&url, &content).await
}

/// 미리보기 세션을 닫는다. 없거나 다른 ID여도 `Ok`(멱등)다
#[tauri::command]
pub async fn watch_close(state: State<'_, App>, id: String) -> Res<()> {
    state.watch.close(&id);
    Ok(())
}

/// [치지직에서 보기]: 카드의 `ContentRef`에서 만든 정식 주소를 기본 브라우저로 연다(PV19). 웹뷰가 준 URL 문자열은 열지 않는다
#[tauri::command]
pub async fn open_content_page(io: State<'_, AuthIoState>, content: ContentRef) -> Res<()> {
    let url = content_page_url(&content)?;
    if io.0.open_url(&url) {
        Ok(())
    } else {
        Err(AppError::internal("브라우저를 열지 못했습니다"))
    }
}

/// 목록을 볼 수 있는 채널(본인, 맡은 채널. channel-library.md §5.8)
#[tauri::command]
pub async fn list_channels(state: State<'_, App>) -> Res<Vec<MyChannelDto>> {
    state.list_channels()
}

/// 웹 화면의 [VOD 클립 다운로더로 열기]가 넘긴 채널을 한 번 가져간다(deep_link.rs). 없으면 `None`
#[tauri::command]
pub fn take_open_channel(pending: State<'_, crate::deep_link::PendingChannel>) -> Option<String> {
    pending.take()
}

/// 채널의 영상 전부. 본인도 맡은 채널도 아니면 셸이 거부한다. 못 불러오면 저장해 둔 목록에 `error`를 붙여 준다
#[tauri::command]
pub async fn list_channel_videos(
    state: State<'_, App>,
    channel_id: String,
) -> Res<ChannelVideosDto> {
    state.channels.videos(&channel_id).await
}

/// 채널의 클립 한 쪽. `cursor`는 앞 응답의 `nextCursor`이고 첫 쪽은 `null`이다
#[tauri::command]
pub async fn list_channel_clips(
    state: State<'_, App>,
    channel_id: String,
    cursor: Option<String>,
) -> Res<ChannelClipsDto> {
    state.channels.clips(&channel_id, cursor.as_deref()).await
}

/// 채널이 지금 방송 중인지
#[tauri::command]
pub async fn channel_live_status(
    state: State<'_, App>,
    channel_id: String,
) -> Res<ChannelLiveStatusDto> {
    state.channels.live_status(&channel_id).await
}

/// 받은 기록의 고르는 창이 처음 보일 저장 폴더. 열 수 없거나 제때 답이 없으면 OS가 정한다
fn save_folder(s: &App) -> Option<std::path::PathBuf> {
    s.files
        .reachable(&s.settings.job_defaults().download_folder)
}

/// 막는 셸 일을 런타임 밖에서 한다. 파일을 만지는 일은 셸이 제한 시간을 지키므로 스레드가 돌아오지 않는 일은 없다.
async fn off_runtime<R: Runtime, T: Send + 'static>(
    app: AppHandle<R>,
    work: impl FnOnce(&AppHandle<R>, &App) -> Res<T> + Send + 'static,
) -> Res<T> {
    tauri::async_runtime::spawn_blocking(move || work(&app, &app.state::<App>()))
        .await
        .map_err(|e| internal("받은 기록 작업", e))?
}

/// 받은 기록 전부, 최근 것부터(channel-library.md §5.1)
#[tauri::command]
pub async fn list_library<R: Runtime>(app: AppHandle<R>) -> Res<Vec<LibraryRecordDto>> {
    off_runtime(app, |_, s| s.list_library()).await
}

/// 받은 기록 지우기의 한 단계. 파일은 지우지 않고, 없는 번호도 성공이다
#[tauri::command]
pub async fn remove_library_record(
    state: State<'_, App>,
    id: u64,
    stage: LibraryRemoveStage,
) -> Res<()> {
    state.library_remove(id, stage).await
}

/// 받은 기록들의 파일을 휴지통으로 보내고 기록도 지운다. 파일마다 결과를 준다: 보내지 못한 것은 파일도 기록도 그대로다
#[tauri::command]
pub async fn trash_library_files<R: Runtime>(
    app: AppHandle<R>,
    ids: Vec<u64>,
) -> Res<Vec<LibraryTrashDto>> {
    // 멈춘 드라이브에서는 돌아오지 않을 수 있어 런타임의 스레드를 쓰지 않는다
    let (tx, rx) = tokio::sync::oneshot::channel();
    let h = app.clone();
    std::thread::Builder::new()
        .name("library-trash".into())
        .spawn(move || {
            let _ = tx.send(h.state::<App>().files.trash(&ids, &crate::trash::send));
        })
        .map_err(|e| internal("휴지통", e))?;
    let done = rx.await.map_err(|e| internal("휴지통", e))??;
    app.state::<App>().forget_trashed(&done).await;
    Ok(done)
}

/// 받은 파일이 지금 있는지(한 번에 200개까지)
#[tauri::command]
pub async fn check_library_files<R: Runtime>(
    app: AppHandle<R>,
    ids: Vec<u64>,
) -> Res<Vec<LibraryFileDto>> {
    off_runtime(app, move |_, s| s.files.check(&ids)).await
}

/// 옮긴 파일을 기록에 다시 잇는다. 고르기를 취소하면 `null`이다. `title`은 창 제목이다
#[tauri::command]
pub async fn relink_library_file<R: Runtime>(
    app: AppHandle<R>,
    window: Window<R>,
    id: u64,
    title: String,
) -> Res<Option<RelinkResultDto>> {
    off_runtime(app, move |app, s| {
        // 고칠 수 없는 기록이면 창을 띄우지 않는다
        let start = s.files.begin_relink(id)?.or_else(|| save_folder(s));
        let picked = {
            // 순서는 `pick_folder`와 같다
            let _modal = crate::after_action::NativeModalGuard::new(app.clone());
            let _blocked = OwnerBlock::new(&window, DISABLE_OWNER_WHILE_OPEN);
            let mut d = app
                .dialog()
                .file()
                .set_parent(&window)
                .set_title(title)
                .add_filter("MP4, M4A", &["mp4", "m4a"]);
            if let Some(dir) = start {
                d = d.set_directory(dir);
            }
            d.blocking_pick_file()
        };
        let Some(picked) = picked else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| internal("파일 경로", e))?;
        let linked = s.files.relink(id, &path)?;
        tauri::async_runtime::block_on(s.thumbs.on_record_relinked(id));
        Ok(Some(linked))
    })
    .await
}

/// 폴더에서 예전에 받은 파일을 찾는다. 고르기를 취소하면 `null`이다. `title`은 창 제목이다
#[tauri::command]
pub async fn scan_library_folder<R: Runtime>(
    app: AppHandle<R>,
    window: Window<R>,
    title: String,
) -> Res<Option<ScanResultDto>> {
    off_runtime(app, move |app, s| {
        // 고칠 수 없는 기록이거나 이미 찾는 중이면 창을 띄우지 않는다
        let ticket = s.files.begin_scan()?;
        let start = save_folder(s);
        let picked = {
            // 순서는 `pick_folder`와 같다
            let _modal = crate::after_action::NativeModalGuard::new(app.clone());
            let _blocked = OwnerBlock::new(&window, DISABLE_OWNER_WHILE_OPEN);
            let mut d = app.dialog().file().set_parent(&window).set_title(title);
            if let Some(dir) = start {
                d = d.set_directory(dir);
            }
            d.blocking_pick_folder()
        };
        let Some(picked) = picked else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| internal("폴더 경로", e))?;
        s.files.scan(&ticket, &path).map(Some)
    })
    .await
}

/// 받은 기록의 파일을 연다. 경로는 기록에 있는 것만 쓴다
#[tauri::command]
pub async fn open_library_file<R: Runtime>(app: AppHandle<R>, id: u64) -> Res<()> {
    show_library_file(
        app,
        move |s| s.files.open_target(id),
        |_, path| crate::open_file::open(&path).map_err(|e| internal("파일 열기", e)),
    )
    .await
}

/// 받은 기록들의 파일을 창 밖으로 끌어 놓는다(Windows). 하나라도 없으면 끌지 않고 그 파일을 알린다
#[tauri::command]
pub async fn drag_library_file<R: Runtime>(
    app: AppHandle<R>,
    ids: Vec<u64>,
    picture: Option<DragPicture>,
) -> Res<()> {
    let paths = off_runtime(app.clone(), move |_, s| {
        ids.into_iter().map(|id| s.files.open_target(id)).collect()
    })
    .await?;
    crate::drag_out::start(app, paths, picture).await
}

/// 받은 기록의 파일을 탐색기에서 보인다. 파일이 없으면 폴더를 연다
#[tauri::command]
pub async fn reveal_library_file<R: Runtime>(app: AppHandle<R>, id: u64) -> Res<()> {
    show_library_file(app, move |s| s.files.reveal_target(id), open_reveal).await
}

/// 무엇을 열지 정하고 OS에 넘긴다. 멈춘 드라이브의 파일을 받은 OS 호출은 돌아오지 않을 수 있어, 그 호출만은 런타임의 스레드를
/// 쓰지 않는다.
async fn show_library_file<R: Runtime, T: Send + 'static>(
    app: AppHandle<R>,
    target: impl FnOnce(&App) -> Res<T> + Send + 'static,
    show: impl FnOnce(&AppHandle<R>, T) -> Res<()> + Send + 'static,
) -> Res<()> {
    let target = off_runtime(app.clone(), move |_, s| target(s)).await?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .name("library-open".into())
        .spawn(move || {
            let _ = tx.send(show(&app, target));
        })
        .map_err(|e| internal("파일 열기", e))?;
    rx.await.map_err(|e| internal("파일 열기", e))?
}

/// 번호가 바뀐 영상과 녹화를 이 채널의 영상에 잇는다. 새로 이은 수를 준다
#[tauri::command]
pub async fn link_channel_library(state: State<'_, App>, channel_id: String) -> Res<u32> {
    state.link_channel_library(&channel_id).await
}

#[tauri::command]
pub async fn auth_status(state: State<'_, App>) -> Res<AuthStatusDto> {
    Ok(state.auth_status())
}

/// 로그인 시작(worker.md §11.4): 확인 페이지를 브라우저로 열고 폴링한다. 결과는 auth-changed로도 온다
#[tauri::command]
pub async fn auth_login(state: State<'_, App>, io: State<'_, AuthIoState>) -> Res<AuthStatusDto> {
    let io = io.0.clone();
    Ok(state.auth_login(move |u| io.open_url(u)).await)
}

#[tauri::command]
pub async fn auth_reopen(state: State<'_, App>, io: State<'_, AuthIoState>) -> Res<bool> {
    Ok(state.auth_reopen(|u| io.0.open_url(u)))
}

#[tauri::command]
pub async fn auth_copy_login_url(state: State<'_, App>, io: State<'_, AuthIoState>) -> Res<bool> {
    Ok(state.auth_copy_login_url(|t| io.0.copy_text(t)))
}

#[tauri::command]
pub async fn auth_cancel(state: State<'_, App>) -> Res<AuthStatusDto> {
    Ok(state.auth_cancel())
}

/// [다시 연결]
#[tauri::command]
pub async fn auth_retry(state: State<'_, App>) -> Res<AuthStatusDto> {
    Ok(state.auth_retry().await)
}

/// 로그아웃. 받던 다운로드는 계속된다
#[tauri::command]
pub async fn auth_logout(state: State<'_, App>) -> Res<AuthStatusDto> {
    state.auth_logout().await
}

/// 클립보드 제안을 해도 되는지 묻는 쪽. 보통 실행은 OS의 실제 질의(`system_suggest_allowed`)이고, 테스트는 관리 상태로
/// 바꿔 끼운다(macOS 15.4+의 개발 기기는 기본 정책이 "묻기"라 실제 질의로는 읽기 테스트가 서지 않는다).
#[derive(Clone, Copy)]
pub struct ClipboardPolicy(pub fn() -> bool);

/// 클립보드에 치지직 주소가 있으면 그 주소만 돌려준다(§16 클립보드 감지, 창 포커스 때 프런트가 부른다).
/// 클립보드의 다른 글은 웹뷰로 보내지 않는다. 글이 없거나 읽지 못하면 `null`이다.
///
/// macOS 15.4+는 앱이 클립보드를 읽을 때마다 붙여넣기 허용 알림을 띄울 수 있다. 사용자가 "항상 허용"으로 두지 않았으면
/// (D56) 읽지 않고 `null`을 돌려준다. 질의는 15.4 미만에서 `respondsToSelector:`로 가드한다(셸 `pasteboard`).
#[tauri::command]
pub async fn clipboard_link<R: Runtime>(app: AppHandle<R>) -> Res<Option<String>> {
    let allowed = app
        .try_state::<ClipboardPolicy>()
        .map_or_else(chzzk_shell::pasteboard::system_suggest_allowed, |p| (p.0)());
    if !allowed {
        return Ok(None);
    }
    Ok(app
        .clipboard()
        .read_text()
        .ok()
        .and_then(|t| chzzk_link(&t)))
}

/// 프런트가 처음 그려진 뒤 부른다(`app/src/lib/ready.ts`). 인자는 프런트가 잰 엔진 기능 프로브다.
///
/// 순서: ① main 창을 보인다(`App` 상태가 있을 때만, 한 번) ② 프로브가 모자라면 로그 ③ `--smoke`면 마커를 쓰고 앱을
/// 끝낸다(docs/design/cicd.md §6: dist가 실리고 CSP를 지나 IPC가 닿았다는 증거) ④ `keep-awake` 현재 값을 한 번 보낸다
/// (웹뷰가 새로 뜬 경우에도 표시가 맞게).
#[tauri::command]
pub async fn frontend_ready<R: Runtime>(app: AppHandle<R>, probe: EngineProbe) -> Res<()> {
    show_main(&app);
    if !probe.all_ok() {
        tracing::warn!(?probe, "웹뷰 엔진 기능이 모자람");
    }
    if let Some(smoke) = app.try_state::<SmokeState>()
        && smoke.fire()
    {
        // 창이 보인 시각과 이 신호의 시각(프로세스 시작부터 ms). 마커에는 출력만 하고 판정하지 않는다(관찰)
        let t_ready = elapsed_ms();
        let t_show = app.try_state::<ShowGate>().and_then(|g| g.t_show_ms());
        let version = app.package_info().version.to_string();
        let auth = app.try_state::<App>().is_some_and(|s| s.auth_enabled());
        match write_marker(
            smoke.config.out.as_deref(),
            &version,
            true,
            auth,
            Some(&probe),
            t_show,
            Some(t_ready),
        ) {
            Ok(()) => {
                tracing::info!(%version, ?t_show, t_ready, "smoke: frontend_ready");
                app.exit(0);
            }
            Err(e) => {
                tracing::error!(error = %e, "smoke: 마커를 쓰지 못함");
                app.exit(EXIT_MARKER);
            }
        }
    }
    if let Some(status) = app.try_state::<StatusState>() {
        emit_keep_awake(&app, status.keep_awake_active());
    }
    Ok(())
}

/// 업데이트 확인(설정 > 정보 [업데이트 확인], worker.md §11.6). 로그인 뒤에만(게이트)
#[tauri::command]
pub async fn update_check<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, App>,
) -> Res<UpdateCheckDto> {
    Ok(state.update_check(&PluginUpdateSource::new(app)).await)
}

/// 자동 확인이 찾아 둔 업데이트(네트워크 없음). 프런트는 `update-available`을 들은 뒤 부른다
#[tauri::command]
pub async fn update_available(state: State<'_, App>) -> Res<Option<UpdateInfoDto>> {
    Ok(state.update_available())
}

/// 업데이트 설치. 받는 중 작업이 있으면 `confirmPause=true`로 다시 불러야 한다(D1식 확인)
#[tauri::command]
pub async fn update_install<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, App>,
    confirm_pause: bool,
) -> Res<UpdateInstallDto> {
    let host = AppInstallHost(app.clone());
    Ok(state
        .update_install(&PluginUpdateSource::new(app), &host, confirm_pause)
        .await)
}

/// 편집자 목록·맡은 채널(설정 › 계정 그룹이 열릴 때, 간격 없는 `/api/me`)
#[tauri::command]
pub async fn editors_list(state: State<'_, App>) -> Res<EditorsDto> {
    state.editors_list().await
}

/// 편집자 초대 주소 만들기
#[tauri::command]
pub async fn editors_invite(state: State<'_, App>) -> Res<InviteDto> {
    state.editors_invite().await
}

/// 보낸 초대 취소
#[tauri::command]
pub async fn editors_invite_cancel(state: State<'_, App>) -> Res<bool> {
    state.editors_invite_cancel().await
}

/// 편집자 빼기(편집자의 로그인 채널 ID)
#[tauri::command]
pub async fn editors_remove(state: State<'_, App>, channel_id: String) -> Res<()> {
    state.editors_remove(&channel_id).await
}

/// 편집자 그만두기(주인의 판정용 채널 ID)
#[tauri::command]
pub async fn delegations_leave(state: State<'_, App>, channel_id: String) -> Res<()> {
    state.delegations_leave(&channel_id).await
}

/// 막힌 카드의 [다시 불러오기]: 간격 없는 `/api/me` 뒤 같은 주소를 다시 resolve
#[tauri::command]
pub async fn ownership_recheck(state: State<'_, App>, url: String) -> Res<ResolvedDto> {
    state.ownership_recheck(&url).await
}

// ---------------------------------------------------------------------------
// 모두 받은 뒤 동작(UI 개편 f6, F6-M3 배선, [사양 보충 S-6]). 모두 로그인 gate 뒤다(허용 목록 밖)
// ---------------------------------------------------------------------------

/// 지금 상태(선택·카운트다운·고를 수 있는지). 처음 부를 때 OS에 고를 수 있는지 묻는다(Linux D-Bus, 블로킹 스레드).
#[tauri::command]
pub async fn after_action_state(st: State<'_, AfterActionState>) -> Res<AfterActionDto> {
    let st = st.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        st.caps();
        st.snapshot()
    })
    .await
    .map_err(|e| internal("끝난 뒤 동작 상태", e))
}

/// 목록 머리 Select의 값 바꾸기(DC-F6.1). 켤 때 OS에 다시 묻고(DC-F6.11) 고를 수 없는 항목·카운트다운 중이면 거부한다.
/// 바꾼 상태를 돌려주고 이벤트로도 보낸다.
#[tauri::command]
pub async fn set_after_action<R: Runtime>(
    app: AppHandle<R>,
    st: State<'_, AfterActionState>,
    choice: AfterActionChoice,
) -> Res<AfterActionDto> {
    let st = st.inner().clone();
    let st2 = st.clone();
    let caps = tauri::async_runtime::spawn_blocking(move || match choice {
        AfterActionChoice::Nothing => st2.caps(),
        _ => st2.refresh_caps(),
    })
    .await
    .map_err(|e| internal("끝난 뒤 동작 확인", e))?;
    // 기준점은 세대를 받은 뒤 읽은 목록으로 둔다. 그사이 틱이 기준점을 바꿨으면 그 목록은 낡아 다시 읽는다(틱이 1초마다라
    // 몇 번 안에 끝난다, Codex 증분 리뷰 high 2, app.md 구현 중 변경 953)
    let mut tries = 0;
    let set = loop {
        let generation = st.with_machine(|m| m.generation());
        let jobs = job_views(&app).unwrap_or_default();
        tries += 1;
        let r = st.with_machine(|m| {
            (m.generation() == generation || tries >= 5)
                .then(|| m.set_choice(choice.into(), caps, &jobs))
        });
        if let Some(r) = r {
            break r;
        }
    };
    set.map_err(|e| match e {
        SetChoiceError::Unavailable(_) => AppError::invalid_input("이 항목은 고를 수 없음"),
        SetChoiceError::Busy => AppError::invalid_input("카운트다운 중"),
    })?;
    Ok(st.publish(&app, |_| {}))
}

/// D9 [연장](역할 이름, DC-F6.5): 남은 시간을 30초로. 셈 중이 아니면 아무것도 하지 않는다.
#[tauri::command]
pub async fn extend_countdown<R: Runtime>(
    app: AppHandle<R>,
    st: State<'_, AfterActionState>,
) -> Res<()> {
    let st = st.inner().clone();
    match st.with_machine(|m| m.extend(ClockRead::now())) {
        Some(ev) => handle_event(&app, &st, ev),
        None => {
            st.publish(&app, |_| {});
        }
    }
    Ok(())
}

/// D9 [취소]·Enter·Esc(DC-F6.3·F6.13): 닫고 선택을 아무것도 안 함으로.
#[tauri::command]
pub async fn cancel_countdown<R: Runtime>(
    app: AppHandle<R>,
    st: State<'_, AfterActionState>,
) -> Res<()> {
    let st = st.inner().clone();
    if let Some(ev) = st.with_machine(|m| m.cancel()) {
        handle_event(&app, &st, ev);
    }
    Ok(())
}

/// 프런트가 D9가 실제로 보이는지(대기열 맨 앞이고 `[aria-modal=true]`가 D9 하나) 알린다(DC-F6.6·DC-73). 보인 누적 시간만 센다.
#[tauri::command]
pub async fn countdown_visible<R: Runtime>(
    app: AppHandle<R>,
    st: State<'_, AfterActionState>,
    visible: bool,
) -> Res<()> {
    let st = st.inner().clone();
    match st.with_machine(|m| m.set_visible(visible, ClockRead::now())) {
        Some(ev) => handle_event(&app, &st, ev),
        None => {
            st.publish(&app, |_| {});
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::{Cell, RefCell};

    /// 켜기·끄기 호출을 적어 두는 가짜 부모 창
    struct FakeOwner {
        enabled: Option<bool>,
        calls: RefCell<Vec<bool>>,
        during: Cell<Option<bool>>,
    }

    impl FakeOwner {
        fn new(enabled: Option<bool>) -> Self {
            Self {
                enabled,
                calls: RefCell::new(Vec::new()),
                during: Cell::new(None),
            }
        }
    }

    impl DialogOwner for FakeOwner {
        fn enabled(&self) -> Option<bool> {
            self.enabled
        }

        fn set_enabled(&self, enabled: bool) {
            self.calls.borrow_mut().push(enabled);
        }
    }

    #[test]
    fn owner_block_disables_while_open_and_restores_after() {
        let o = FakeOwner::new(Some(true));
        {
            let _b = OwnerBlock::new(&o, true);
            o.during.set(o.calls.borrow().last().copied());
        }
        assert_eq!(
            o.during.get(),
            Some(false),
            "창이 떠 있는 동안 꺼져 있어야 한다"
        );
        assert_eq!(*o.calls.borrow(), [false, true]);
    }

    #[test]
    fn owner_block_restores_on_panic() {
        let o = FakeOwner::new(Some(true));
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _b = OwnerBlock::new(&o, true);
            panic!("폴더 창 실패");
        }));
        assert!(r.is_err());
        assert_eq!(*o.calls.borrow(), [false, true]);
    }

    #[test]
    fn owner_block_leaves_disabled_or_unknown_owner_and_off_switch_alone() {
        for (enabled, disable) in [(Some(false), true), (None, true), (Some(true), false)] {
            let o = FakeOwner::new(enabled);
            drop(OwnerBlock::new(&o, disable));
            assert!(o.calls.borrow().is_empty(), "{enabled:?} {disable}");
        }
    }

    #[test]
    fn owner_is_disabled_only_where_the_dialog_ignores_its_parent() {
        // rfd gtk3 백엔드는 부모 핸들을 쓰지 않는다(Windows·macOS는 set_parent가 막는다)
        assert_eq!(
            DISABLE_OWNER_WHILE_OPEN,
            !(cfg!(windows) || cfg!(target_os = "macos"))
        );
    }

    #[test]
    fn remove_job_tells_after_action_before_removing() {
        // 지우기 직전에 끝난 뒤 동작에 알린다: 틱 사이에 등록되어 지워진 작업은 두 목록 어디에도 없어 혼합 틱을
        // 놓친다(Codex 증분 리뷰 medium 5, app.md 구현 중 변경 953). 판정은 셸 시험이 보고, 여기는 부르는 순서만 지킨다
        let src = include_str!("commands.rs");
        let start = src.find("pub async fn remove_job<").expect("remove_job");
        let body = &src[start..];
        let body = &body[..body.find("\n}").expect("함수 끝")];
        let note = body
            .find("after_action::note_removing(&app, id)")
            .expect("지우기를 알리지 않는다");
        let remove = body.find("manager.remove(id)").expect("지우기");
        assert!(note < remove, "지우기 전에 알려야 한다");
    }

    #[test]
    fn pick_folder_parents_and_blocks_the_calling_window() {
        // 실제 폴더 창은 시험에서 열 수 없어(모달, 메인 스레드) 본문에 두 줄이 남아 있는지 소스로 지킨다.
        // 행동(앱 창이 막히는지)은 실기 점검 VM-4·R-4가 본다(app.md 구현 중 변경 702).
        let src = include_str!("commands.rs");
        let start = src.find("pub async fn pick_folder<").expect("pick_folder");
        let body = &src[start..];
        let body = &body[..body.find("\n}").expect("함수 끝")];
        assert!(body.contains("window: Window<R>,"), "{body}");
        assert!(
            body.contains("OwnerBlock::new(&window, DISABLE_OWNER_WHILE_OPEN)"),
            "{body}"
        );
        assert!(body.contains(".set_parent(&window)"), "{body}");
        // 시작 폴더는 셸의 확인을 거친 값만 넘긴다(DC-F5.5, AC-F5-07)
        assert!(
            body.contains("folder_dialog_start(initial.as_deref())"),
            "{body}"
        );
        // 시작 폴더 확인(`is_dir`)은 막는 호출이라 spawn_blocking 안에서 한다(F5-M1 리뷰 D1)
        let blocking = body.find("spawn_blocking(move ||").expect("spawn_blocking");
        let check = body.find("folder_dialog_start(").unwrap();
        assert!(
            blocking < check,
            "시작 폴더 확인은 spawn_blocking 안에서 해야 한다"
        );
        assert!(body.contains("d.set_directory(dir)"), "{body}");
        assert!(body.contains("d.set_title(t)"), "{body}");
        let block = body.find("OwnerBlock::new").unwrap();
        let open = body.find("blocking_pick_folder").unwrap();
        assert!(block < open, "창을 열기 전에 막아야 한다");
        // 창이 떠 있는 동안 '다 마치면' 카운트다운을 멈춘다(Codex 리뷰 high 1): 표지를 창보다 먼저, 같은 블로킹 범위에서 쥔다
        let modal = body
            .find("NativeModalGuard::new")
            .expect("폴더 창이 카운트다운을 멈추지 않는다");
        assert!(
            blocking < modal && modal < open,
            "창을 열기 전에 카운트다운을 멈춰야 한다"
        );
        // 표지를 창 끄기보다 먼저 쥔다: 지역 변수는 거꾸로 놓이므로 창을 다시 켠 뒤에 카운트다운이 다시 돈다. 반대면
        // 창을 끈 직후·다시 켜기 직전에 입력이 막힌 채 셈이 돈다(Codex 증분 리뷰 medium 3, app.md 구현 중 변경 954)
        assert!(
            modal < block,
            "NativeModalGuard를 OwnerBlock보다 먼저 만들어야 한다"
        );
    }

    /// 받은 기록의 고르는 창 둘도 `pick_folder`와 같은 순서다. 그 앞에 기록을 고칠 수 있는지 본다
    #[test]
    fn library_pickers_follow_pick_folder() {
        let src = include_str!("commands.rs");
        let body_of = |name: &str| {
            let start = src.find(&format!("async fn {name}<")).expect("command");
            let body = &src[start..];
            &body[..body.find("\n}").expect("함수 끝")]
        };
        assert!(body_of("off_runtime").contains("spawn_blocking(move ||"));
        for (name, first, open) in [
            (
                "relink_library_file",
                "begin_relink(id)?",
                "blocking_pick_file()",
            ),
            (
                "scan_library_folder",
                "begin_scan()?",
                "blocking_pick_folder()",
            ),
        ] {
            let body = body_of(name);
            assert!(body.contains("window: Window<R>,"), "{name}");
            let order = [
                "off_runtime(app, move |app, s|",
                first,
                "NativeModalGuard::new",
                "OwnerBlock::new(&window, DISABLE_OWNER_WHILE_OPEN)",
                ".set_parent(&window)",
                ".set_title(title)",
                "set_directory(dir)",
                open,
            ];
            let at = order.map(|s| body.find(s).unwrap_or_else(|| panic!("{name}: {s}")));
            assert!(at.is_sorted(), "{name}: {at:?}");
        }
    }
}
