// `invoke`를 부르는 유일한 파일(app.md §4). 인자 이름은 Tauri v2 기본대로 camelCase다.
// 모든 함수는 실패하면 `AppError`를 던진다: ACL 거부처럼 문자열로 오는 것과 `cancelled`는 `internal`로 바꾼다
// (`toAppError`). 그래서 호출하는 쪽은 `catch (e)`의 `e`를 `AppError`로 다룬다.
import { Channel, invoke, type InvokeArgs } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AfterActionChoice,
  AfterActionDto,
  AppFolder,
  AppInfo,
  ChannelClipsDto,
  ChannelLiveStatusDto,
  ChannelVideosDto,
  CloseRequestedPayload,
  CompletionBatchDto,
  EditorsDto,
  EngineProbe,
  HelpId,
  KeepAwakePayload,
  AuthStatusDto,
  ChatOutputCheck,
  ContentRef,
  CrashReportDecision,
  CrashReportResolved,
  EnqueueRequest,
  FileNameTemplatePreview,
  InviteDto,
  JobDto,
  JobEvent,
  JobId,
  LegacyImportDto,
  LibraryFileDto,
  LibraryRecordDto,
  LibraryRemoveStage,
  LibraryTrashDto,
  MyChannelDto,
  OnExisting,
  OutputCheck,
  PlaybackKind,
  RelinkResultDto,
  ResolvedDto,
  ScanResultDto,
  SettingsDto,
  SettingsPatch,
  SubtitleFormat,
  TimeRangeDto,
  UpdateCheckDto,
  UpdateInfoDto,
  UpdateInstallDto,
  UpdateProgressEvent,
  WatchOpenDto,
  WebPage,
  WindowFocusPayload,
} from './bindings';
import { toAppError } from './copy/errors';

export { isAppError, toAppError } from './copy/errors';

async function call<T>(cmd: string, args?: InvokeArgs): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw toAppError(e);
  }
}

export interface CheckOutputArgs {
  folder: string | null;
  fileName: string;
  content: ContentRef;
  qualityId: string;
  expectedKind: PlaybackKind;
  /** 구간 받기(빠른 다시보기만). 있으면 셸이 이름 끝에 구간 접미사를 붙여 돌려준다 */
  range?: TimeRangeDto | null;
  /** 영상 길이(초, `meta.durationSecs`). 셸이 구간 접미사 끝 숫자를 카드 구간 줄 끝과 같게 내린다(UI 개편 DC-42) */
  durationSecs?: number | null;
  /** 채팅도 함께 받으면 같은 이름의 채팅 파일도 충돌·번호 이름 판정에 넣는다(chat.md §4.4) */
  saveChat?: boolean;
  /** 채팅 자막 형식. 없으면 지금 설정 `chatSubtitle` */
  chatSubtitle?: SubtitleFormat;
}

export const appInfo = () => call<AppInfo>('app_info');
export const getSettings = () => call<SettingsDto>('get_settings');
export const updateSettings = (patch: SettingsPatch) => call<SettingsDto>('update_settings', { patch });
/** 현지 시간대 오프셋(분, 현지 − UTC). 시간대별 속도 제한 판정용(f7 DC-F7.10), 로그인 없이 부른다 */
export const setLocalOffset = (minutes: number) => call<null>('set_local_offset', { minutes });
/** D10 크래시 보고 동의 결과·설정 스위치 끔(f2 DC-F2.5). 자동 보내기 설정 두 키는 이 command로만 바뀐다 */
export const resolveCrashReport = (decision: CrashReportDecision) =>
  call<CrashReportResolved>('resolve_crash_report', { decision });
/** B6 [×](f1 DC-F1.5): 크래시 기록의 확인 표시를 쓴다. 재시작해도 B6가 다시 보이지 않는다 */
export const acknowledgeCrash = () => call<null>('acknowledge_crash');

/** D10 '보낼 내용' 펼침·설정 자동 판 미리 보기(f2 DC-F2.12): 보낼 본문(JSON 한 줄, 보내는 바이트와 같음). 기록이 없으면 null */
export const crashReportPreview = () => call<string | null>('crash_report_preview');
/** 모두 받은 뒤 동작 상태(f6 F6-M3, [사양 보충 S-6]). 선택은 저장하지 않는다(DC-F6.3) */
export const afterActionState = () => call<AfterActionDto>('after_action_state');
/** 목록 머리 Select 값 바꾸기. 고를 수 없는 항목·카운트다운 중이면 invalidInput */
export const setAfterAction = (choice: AfterActionChoice) => call<AfterActionDto>('set_after_action', { choice });
/** D9 [연장](역할 이름): 남은 시간을 처음으로 */
export const extendCountdown = () => call<null>('extend_countdown');
/** D9 [취소](역할 이름)·Enter·Esc: 닫고 선택을 아무것도 안 함으로 */
export const cancelCountdown = () => call<null>('cancel_countdown');
/** D9가 실제로 보이는지(대기열 맨 앞, aria-modal이 D9 하나). 보인 누적 시간만 센다(DC-F6.6·DC-73) */
export const countdownVisible = (visible: boolean) => call<null>('countdown_visible', { visible });
export const setNaverCookies = (nidAut: string, nidSes: string) =>
  call<SettingsDto>('set_naver_cookies', { nidAut, nidSes });
export const clearNaverCookies = () => call<SettingsDto>('clear_naver_cookies');
export const importLegacy = (dir: string | null) => call<LegacyImportDto | null>('import_legacy', { dir });
/** 예전 설정 가져오기 알림의 [나중에](UI 개편 DC-71): 이번 실행·다음 실행 모두 다시 묻지 않는다 */
export const answerLegacy = () => call<null>('answer_legacy');
/**
 * 폴더 선택 창. `initial`이 있는 폴더가 아니면 셸이 기본 저장 폴더로 연다. `title`은 창 제목(묻기 창만 넘긴다, f5
 * DC-F5.6)이고 넘기지 않으면 인자에 싣지 않는다(설정·옛 설정 창은 지금과 같다)
 */
export const pickFolder = (initial?: string, title?: string) =>
  call<string | null>('pick_folder', title === undefined ? { initial: initial ?? null } : { initial: initial ?? null, title });
/** 파일 이름 규칙 입력의 검증과 예시 이름(영상·클립·생방송). 읽을 수 없으면 오류가 아니라 `invalid` 데이터다 */
export const previewFileNameTemplate = (template: string) =>
  call<FileNameTemplatePreview>('preview_file_name_template', { template });
export const resolve = (url: string) => call<ResolvedDto>('resolve', { url });
export const checkOutput = (a: CheckOutputArgs) => call<OutputCheck>('check_output', { ...a });
export const enqueue = (req: EnqueueRequest) => call<JobDto>('enqueue', { req });
export const listJobs = () => call<JobDto[]>('list_jobs');
export const subscribeJobs = (onEvent: Channel<JobEvent>) => call<JobDto[]>('subscribe_jobs', { onEvent });
export const pauseJob = (id: JobId) => call<void>('pause_job', { id });
/** 생방송 녹화를 멈추고 받은 만큼 마무리한다(취소가 아니다) */
export const stopJob = (id: JobId) => call<void>('stop_job', { id });
export const resumeJob = (id: JobId, restart = false) => call<void>('resume_job', { id, restart });
/** 예약 행 [지금 받기](f7 DC-F7.4): 예약을 지우고 곧바로 줄에서 시작한다. 예약이 없으면 아무것도 하지 않는다 */
export const startScheduledNow = (id: JobId) => call<void>('start_scheduled_now', { id });
export const removeJob = (id: JobId) => call<void>('remove_job', { id });
/** 완료 작업의 채팅 파일 이름 충돌(자막 → 기록). 비면 충돌 없음 */
export const checkChatOutput = (id: JobId, subtitle: SubtitleFormat) =>
  call<ChatOutputCheck>('check_chat_output', { id, subtitle });
/** 완료 작업의 채팅을 받거나 이어받는다. `onExisting`은 늘 명시한다(덮어쓰기는 D7 동의 뒤에만) */
export const fetchChat = (id: JobId, restart: boolean, onExisting: OnExisting) =>
  call<void>('fetch_chat', { id, restart, onExisting });
/** 받는 중·대기 중인 채팅을 멈춘다 */
export const pauseChat = (id: JobId) => call<void>('pause_chat', { id });
export const clearFinished = () => call<void>('clear_finished');
export const openOutput = (id: JobId) => call<void>('open_output', { id });
/** 같은 이름 충돌 알림의 [열기](UI 개편 DC-70 70.1): `checkOutput`이 "있다"고 돌려준 기존 파일 경로만 셸이 연다 */
export const openExistingOutput = (path: string) => call<void>('open_existing_output', { path });
export const revealOutput = (id: JobId) => call<void>('reveal_output', { id });
export const quit = () => call<void>('quit');
export const authStatus = () => call<AuthStatusDto>('auth_status');
/** 로그인 시작: 확인 페이지를 브라우저로 열고 루프백 수신기로 결과를 받는다(worker.md §11.4). 상태는 auth-changed로도 온다 */
export const authLogin = () => call<AuthStatusDto>('auth_login');
/** 같은 로그인 주소를 브라우저로 다시 연다. 대기 중이 아니면 false */
export const authReopen = () => call<boolean>('auth_reopen');
/** 로그인 주소를 클립보드에 쓴다(Rust). 대기 중이 아니면 false */
export const authCopyLoginUrl = () => call<boolean>('auth_copy_login_url');
export const authCancel = () => call<AuthStatusDto>('auth_cancel');
/** [다시 연결]: 지금 서버로 다시 확인한다 */
export const authRetry = () => call<AuthStatusDto>('auth_retry');
/** 로그아웃. 받던 다운로드는 계속된다 */
export const authLogout = () => call<AuthStatusDto>('auth_logout');
/**
 * 클립보드에 치지직 VOD·클립 주소가 있으면 그 주소 하나, 없으면 `null`(app.md 구현 중 변경 37).
 * 클립보드의 다른 글은 Rust 밖으로 나오지 않는다.
 */
export const clipboardLink = () => call<string | null>('clipboard_link');
/** 설정·로그·저장 폴더를 파일 탐색기로 연다(S2). 저장 폴더가 아직 없으면 Rust가 만든다. */
export const openAppFolder = (kind: AppFolder) => call<void>('open_app_folder', { kind });
/** 첫 화면을 그렸다는 신호(`ready.ts`가 한 번만 부른다). 보통 실행은 아무 일도 없고 `--smoke`면 앱이 끝난다 */
export const frontendReady = (probe: EngineProbe) => call<void>('frontend_ready', { probe });
/**
 * 로그인 서버(Worker)의 고정 페이지를 기본 브라우저로 연다(로그인 전에도 부를 수 있다, gate 허용 목록).
 * `anchor`는 도움말 주제(`/help#<id>`, 오류 L2 링크). 도움말이 아닌 페이지에 붙이면 셸이 `invalidInput`으로 거부한다
 */
export const openWebPage = (page: WebPage, anchor?: HelpId) =>
  call<void>('open_web_page', anchor === undefined ? { page } : { page, anchor });

/** Rust가 창 닫기·앱 종료를 막았다는 이벤트 이름(§4). 받는 중인 작업 수·아직 시각 안 온 예약 수와 함께 온다(D1, f7 DC-F7.8) */
export const CLOSE_REQUESTED = 'close-requested';

/** `close-requested`를 듣는다. 돌려준 함수로 그만 듣는다. 예약 수가 없는 옛 payload는 0으로 읽는다 */
export const onCloseRequested = (cb: (running: number, scheduled: number) => void): Promise<UnlistenFn> =>
  listen<CloseRequestedPayload>(CLOSE_REQUESTED, (e) => cb(e.payload.running, e.payload.scheduled ?? 0));

/** 로그인 상태가 바뀔 때마다 오는 이벤트(처음 상태 포함). 먼저 듣고 그다음 authStatus()를 부른다(사이에 온 변화를 놓치지 않게) */
export const AUTH_CHANGED = 'auth-changed';
export const onAuthChanged = (cb: (s: AuthStatusDto) => void): Promise<UnlistenFn> =>
  listen<AuthStatusDto>(AUTH_CHANGED, (e) => cb(e.payload));

/** 업데이트 확인(설정 > 정보 [업데이트 확인], worker.md §11.6). 네트워크를 쓴다 */
export const updateCheck = () => call<UpdateCheckDto>('update_check');
/** 자동 확인이 찾아 둔 업데이트(네트워크 없음). `update-available`을 들은 뒤에 부른다 */
export const updateAvailable = () => call<UpdateInfoDto | null>('update_available');
/** 업데이트 설치. 받는 중 작업이 있으면 `needsConfirm`이 오고, 확인한 뒤 `confirmPause=true`로 다시 부른다 */
export const updateInstall = (confirmPause: boolean) => call<UpdateInstallDto>('update_install', { confirmPause });

/** 편집자 목록·맡은 채널(설정 › 계정 그룹이 열릴 때, 간격 없는 서버 확인) */
/** 웹 화면의 [VOD 클립 다운로더로 열기]가 넘긴 채널(본문 없는 알림). 받으면 `takeOpenChannel`로 가져간다 */
export const OPEN_CHANNEL = 'open-channel';
export const onOpenChannel = (cb: () => void): Promise<UnlistenFn> => listen(OPEN_CHANNEL, () => cb());
export const takeOpenChannel = () => call<string | null>('take_open_channel');

export const editorsList = () => call<EditorsDto>('editors_list');
/** 편집자 초대 주소 만들기 */
/** 거둔 초대가 있었으면 true. false면 그 사이 누가 수락했거나 기간이 지났다 */
export const editorsInviteCancel = () => call<boolean>('editors_invite_cancel');
export const editorsInvite = () => call<InviteDto>('editors_invite');
/** 편집자 빼기(편집자의 로그인 채널 ID) */
export const editorsRemove = (channelId: string) => call<void>('editors_remove', { channelId });
/** 편집자 그만두기(주인의 판정용 채널 ID) */
export const delegationsLeave = (channelId: string) => call<void>('delegations_leave', { channelId });
/** 막힌 카드의 [다시 불러오기]: 간격 없는 서버 확인 뒤 같은 주소를 다시 resolve */
export const ownershipRecheck = (url: string) => call<ResolvedDto>('ownership_recheck', { url });

/** 받기 전 미리보기를 연다(`src`는 Rust가 만든 `watch:` 주소, 서명 주소는 오지 않는다). 화면은 PV-4 */
export const watchOpen = (url: string, content: ContentRef) => call<WatchOpenDto>('watch_open', { url, content });
/** 미리보기를 닫는다(없거나 다른 ID여도 성공) */
export const watchClose = (id: string) => call<void>('watch_close', { id });
/** 목록을 볼 수 있는 채널. 본인이 앞, 맡은 채널이 뒤다(channel-library.md §5.8) */
export const listChannels = () => call<MyChannelDto[]>('list_channels');
/** 채널의 영상 전부. `error`가 있으면 못 불러와 저장해 둔 목록(`fetchedAt`에 받은 것)을 준 것이다. 채널을 바꾼 뒤 늦게 온 응답은 `channelId`로 버린다 */
export const listChannelVideos = (channelId: string) => call<ChannelVideosDto>('list_channel_videos', { channelId });
/** 채널의 클립 한 쪽. 다음 쪽은 앞 응답의 `nextCursor`로 부른다(첫 쪽은 `null`) */
export const listChannelClips = (channelId: string, cursor: string | null) =>
  call<ChannelClipsDto>('list_channel_clips', { channelId, cursor });
export const channelLiveStatus = (channelId: string) => call<ChannelLiveStatusDto>('channel_live_status', { channelId });
/** 받은 기록 전부, 최근 것부터. 지우기로 표시한 기록(`hold`)은 빠진다 */
export const listLibrary = () => call<LibraryRecordDto[]>('list_library');
/** 받은 기록 지우기(파일은 둔다). `hold`로 목록에서 빼고, `undo`로 되돌리거나 `commit`으로 지운다. 없는 번호도 성공이다 */
export const removeLibraryRecord = (id: number, stage: LibraryRemoveStage) => call<void>('remove_library_record', { id, stage });
/** 받은 파일을 휴지통으로 보내고 기록도 지운다. `failure`가 있는 것은 파일도 기록도 그대로다 */
export const trashLibraryFiles = (ids: number[]) => call<LibraryTrashDto[]>('trash_library_files', { ids });
/** 받은 파일이 지금 있는지. 한 번에 200개까지다 */
export const checkLibraryFiles = (ids: number[]) => call<LibraryFileDto[]>('check_library_files', { ids });
/** 파일을 골라 기록에 다시 잇는다. `title`은 고르는 창의 제목이고, 고르기를 취소하면 `null`이다 */
export const relinkLibraryFile = (id: number, title: string) => call<RelinkResultDto | null>('relink_library_file', { id, title });
/** 폴더를 골라 예전에 받은 파일을 찾는다. `title`은 고르는 창의 제목이고, 고르기를 취소하면 `null`이다 */
export const scanLibraryFolder = (title: string) => call<ScanResultDto | null>('scan_library_folder', { title });
/** 파일을 창 밖으로 끌어 놓는다(Windows). 놓거나 그만두면 끝난다 */
export const dragOutput = (ids: readonly JobId[], picture: DragPicture | null) => call<void>('drag_output', { ids, picture });
export const dragLibraryFile = (ids: readonly number[], picture: DragPicture | null) => call<void>('drag_library_file', { ids, picture });
/** 커서를 따라다닐 그림. `rgba`는 base64다 */
export interface DragPicture {
  width: number;
  height: number;
  rgba: string;
}
export const openLibraryFile = (id: number) => call<void>('open_library_file', { id });
/** 탐색기에서 보인다. 파일이 없으면 폴더를 연다 */
export const revealLibraryFile = (id: number) => call<void>('reveal_library_file', { id });
/** 번호가 바뀐 영상과 녹화를 그 채널의 영상에 잇는다. 새로 이은 수를 준다 */
export const linkChannelLibrary = (channelId: string) => call<number>('link_channel_library', { channelId });
/** 받은 기록이 바뀌었다(본문 없음). 받으면 `listLibrary`를 다시 부른다 */
export const LIBRARY_CHANGED = 'library-changed';
export const onLibraryChanged = (cb: () => void): Promise<UnlistenFn> => listen(LIBRARY_CHANGED, () => cb());

/** [치지직에서 보기]: Rust가 `content`에서 정식 주소를 만들어 기본 브라우저로 연다(웹뷰의 URL 문자열은 열지 않는다) */
export const openContentPage = (content: ContentRef) => call<void>('open_content_page', { content });

/** 자동 확인이 새 버전을 찾았다는 이벤트(UpdateInfoDto) */
/** main 창 포커스가 바뀔 때(비활성 창, platform.md §3) */
export const WINDOW_FOCUS = 'window-focus';
export const onWindowFocus = (cb: (focused: boolean) => void): Promise<UnlistenFn> =>
  listen<WindowFocusPayload>(WINDOW_FOCUS, (e) => cb(e.payload.focused));

/** macOS 메뉴 "설정…"(⌘,)·"VOD 클립 다운로더에 관하여"(platform.md §7). 페이로드는 없다 */
export const MENU_SETTINGS = 'menu-settings';
export const MENU_ABOUT = 'menu-about';
export const onMenuSettings = (cb: () => void): Promise<UnlistenFn> => listen(MENU_SETTINGS, () => cb());
export const onMenuAbout = (cb: () => void): Promise<UnlistenFn> => listen(MENU_ABOUT, () => cb());

/** 받는 동안 잠들지 않게 하는 보호를 실제로 얻었는지(platform.md §15). 바뀔 때와 `frontend_ready` 직후 한 번 온다 */
export const KEEP_AWAKE = 'keep-awake';
export const onKeepAwake = (cb: (active: boolean) => void): Promise<UnlistenFn> =>
  listen<KeepAwakePayload>(KEEP_AWAKE, (e) => cb(e.payload.active));

export const UPDATE_AVAILABLE = 'update-available';
export const onUpdateAvailable = (cb: (i: UpdateInfoDto) => void): Promise<UnlistenFn> =>
  listen<UpdateInfoDto>(UPDATE_AVAILABLE, (e) => cb(e.payload));
/** 설치 진행 이벤트 */
export const UPDATE_PROGRESS = 'update-progress';
export const onUpdateProgress = (cb: (e: UpdateProgressEvent) => void): Promise<UnlistenFn> =>
  listen<UpdateProgressEvent>(UPDATE_PROGRESS, (e) => cb(e.payload));

export { Channel };

/** 재시작 뒤 자동 이어받기 시도가 끝났다(본문 없음, UI 개편 DC-33 ⑥). `AppInfo.autoResumeSettling`이 참인 동안 B1을 그리지 않는다 */
export const AUTO_RESUME_SETTLED = 'auto-resume-settled';
export const onAutoResumeSettled = (cb: () => void): Promise<UnlistenFn> => listen(AUTO_RESUME_SETTLED, () => cb());
/** 묶음 창이 닫힐 때 창에 포커스가 있어 앱 안에서 알릴 완료(UI 개편 DC-63 ①, 갈래 판정은 셸) */
export const COMPLETION_BATCH = 'completion-batch';
export const onCompletionBatch = (cb: (b: CompletionBatchDto) => void): Promise<UnlistenFn> =>
  listen<CompletionBatchDto>(COMPLETION_BATCH, (e) => cb(e.payload));
/** 모두 받은 뒤 동작 상태가 바뀔 때(카운트다운 중에는 틱마다). `closed`·`failed`는 그 일을 알리는 이벤트에만 실린다(f6 F6-M3) */
export const AFTER_ACTION = 'after-action';
export const onAfterAction = (cb: (s: AfterActionDto) => void): Promise<UnlistenFn> =>
  listen<AfterActionDto>(AFTER_ACTION, (e) => cb(e.payload));
