// 웹 E2E의 가짜 Rust 백엔드(docs/design/cicd.md §6 "웹 E2E"). `@tauri-apps/api/mocks`의 `mockIPC`로 모든 command를
// 받고, `subscribe_jobs` Channel에는 실제 IPC와 같은 `{index, message}` 모양으로 이벤트를 보낸다.
//
// 시간에 기대지 않는다: 작업은 enqueue되면 `queued`로 들어가고, 그 뒤 진행·완료·실패는 테스트가 `window.__e2e`로
// 하나씩 일으킨다. 앱이 부른 command는 `calls`에 순서대로 남아 테스트가 인자까지 본다.
//
// 이 파일은 Playwright가 `vite build`로 IIFE 하나로 묶어 `page.addInitScript`로 앱보다 먼저 싣는다(e2e/global-setup.ts).
// 앱은 실제 프로덕션 dist(`vite preview`)이고, 두 모듈은 `window.__TAURI_INTERNALS__`에서 만난다.
import { emit } from '@tauri-apps/api/event';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import type {
  AfterActionChoice,
  AfterActionDto,
  CountdownClosedDto,
  PowerAvailabilityDto,
  PowerOpDto,
  AppError,
  AppInfo,
  AuthStatusDto,
  ChannelClipsDto,
  ChannelLiveStatusDto,
  ChannelRefDto,
  ChannelVideosDto,
  ChatOutputCheck,
  ChatStateDto,
  ContentRef,
  CrashReportDecision,
  EditorsDto,
  EnqueueRequest,
  ErrorCode,
  FileNameTemplatePreview,
  JobDto,
  JobEvent,
  LegacyImportDto,
  LibraryFileDto,
  LibraryFileState,
  LibraryRecordDto,
  LibraryRemoveStage,
  LibraryTrashDto,
  TrashFailure,
  LiveEndDto,
  MyChannelDto,
  OnExisting,
  Os,
  OutputCheck,
  ProgressDto,
  RelinkResultDto,
  ResolvedDto,
  ScanResultDto,
  SettingsDto,
  SettingsPatch,
  TimeRangeDto,
  UpdateCheckDto,
  UpdateInfoDto,
} from '../../src/lib/bindings';
import templateGolden from '../../../design/naming/template.json';
import { NOTIFY_BATCH_MS } from '../../src/lib/timing';
import { cleanDisplayText } from '../../src/lib/format/display';

/** 기본 파일 이름 규칙(코어 `naming::DEFAULT_TEMPLATE`) */
const DEFAULT_TEMPLATE = '{prefix} {channel} - {title}';

type TemplatePreviewRow = { template: string; linux?: { kind: string; name: string }[]; error?: Record<string, unknown> };
type TemplateMeta = { kind: string; title: string; channelName: string; liveOpenDate?: string | null; publishDate?: string | null };
type TemplateCase = { template: string; sample?: string; platform?: string; out?: string };

/**
 * 셸 `preview_file_name_template` 흉내. 템플릿 엔진을 다시 구현하지 않고 골든(design/naming/template.json)의
 * `preview` 표를 읽는다(Rust 코어·셸 테스트가 같은 표를 읽어 맞춘다). **표에 없는 입력은 실패한다**: 모르는 규칙에
 * 기본 결과를 돌려주면 E2E가 잘못된 값으로 오류 흐름을 시험해도 조용히 통과한다. 필요한 입력은 골든에 더한다.
 */
export function previewTemplate(template: string): FileNameTemplatePreview {
  const rows = templateGolden.preview as TemplatePreviewRow[];
  const row = rows.find((r) => r.template === template);
  if (!row) throw new Error(`가짜 백엔드 골든(design/naming/template.json preview)에 없는 규칙: ${JSON.stringify(template)}`);
  if (row.error) return { status: 'invalid', error: row.error } as FileNameTemplatePreview;
  return { status: 'ok', names: row.linux } as FileNameTemplatePreview;
}

/**
 * 셸이 불러온 영상에 규칙을 적용해 만드는 제안 이름(`.mp4` 뺌). 골든 `cases`(Rust 코어가 같은 표를 검사한다) 중
 * 규칙과 영상 메타(종류·제목·채널·시작일·게시일)가 모두 같은 linux 행을 찾는다. 없으면 실패한다(다른 영상의 이름을
 * 대신 돌려주지 않는다).
 */
export function suggestedNameFor(template: string, meta: TemplateMeta): string {
  const samples = templateGolden.samples as Record<string, { meta: TemplateMeta }>;
  const hit = (templateGolden.cases as TemplateCase[]).find((c) => {
    if (c.platform !== 'linux' || c.out === undefined || c.sample === undefined || c.template !== template) return false;
    const m = samples[c.sample].meta;
    return m.kind === meta.kind && m.title === meta.title && m.channelName === meta.channelName && (m.liveOpenDate ?? null) === (meta.liveOpenDate ?? null) && (m.publishDate ?? null) === (meta.publishDate ?? null);
  });
  if (!hit) throw new Error(`가짜 백엔드 골든(design/naming/template.json cases)에 없는 규칙·영상: ${JSON.stringify(template)} ${meta.title}`);
  return hit.out!.replace(/\.mp4$/, '');
}
/** 셸 `naming::range_suffix(r, duration_secs)` 흉내(UI 개편 DC-42): 이름 끝 = min(끝, 내림 길이) 초 내림, 그 값 ≤ 시작이면 끝 그대로, 길이 없으면 끝 */
function rangeSuffix(r: TimeRangeDto, durationSecs: number | null | undefined): string {
  const dots = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 3600)}.${String(Math.floor(s / 60) % 60).padStart(2, '0')}.${String(s % 60).padStart(2, '0')}`;
  };
  let end = r.endMs;
  if (end != null && durationSecs != null && Number.isFinite(durationSecs) && durationSecs > 0) {
    const shown = Math.floor(Math.min(end, Math.floor(durationSecs) * 1000) / 1000) * 1000;
    if (shown > r.startMs) end = shown;
  }
  return ` (${dots(r.startMs)}~${end == null ? '' : dots(end)})`;
}

/** 셸 `MediaExt::for_quality` 흉내: 화질 키가 `audio`면 `.m4a`, 그 밖은 `.mp4` */
const extFor = (qualityId: string): string => (qualityId === 'audio' ? '.m4a' : '.mp4');

/** 로그인 없이 부를 수 있는 command(crates/shell/src/gate.rs OPEN_COMMANDS와 같다, src/lib/gate-sync.test.ts) */
export const OPEN_COMMANDS = [
  'app_info',
  'auth_cancel',
  'auth_copy_login_url',
  'auth_login',
  'auth_logout',
  'auth_reopen',
  'auth_retry',
  'auth_status',
  'frontend_ready',
  'list_jobs',
  'open_web_page',
  'quit',
  'set_local_offset',
  'subscribe_jobs',
];

export const AUTH_DISABLED: AuthStatusDto = {
  state: 'disabled',
  channelId: null,
  channelName: null,
  reason: null,
  pending: null,
  offline: null,
  verifiedAt: null,
  canReconnect: false,
  isAdmin: false,
  delegatedChannels: [],
  delegationsCheckedAt: null,
};

export type UpdateScenario = {
  /** update_available가 돌려줄 캐시(자동 확인 결과) */
  available?: UpdateInfoDto | null;
  /** update_check 결과(없으면 upToDate) */
  check?: UpdateCheckDto;
  /** confirmPause 없이 install을 부르면 needsConfirm으로 답할 받는 중 작업 수(0이면 바로 설치) */
  running?: number;
  /** 설치 결과(없으면 restarting). restarting이면 진행 이벤트 started(100)→chunk(50)→chunk(100)→downloaded→installing을 먼저 보낸다 */
  install?: 'restarting' | 'failed' | 'untrusted';
};

export type ResolveAnswer = ResolvedDto | { error: AppError };
/** 채널 하나의 목록 command 답 */
export type ChannelScenario = { videos?: Partial<ChannelVideosDto>; clips?: Partial<ChannelClipsDto>[]; live?: ChannelLiveStatusDto['live'] };

export type Scenario = {
  /** resolve가 돌려줄 결과(주소 → DTO 또는 오류). 없는 주소는 invalidUrl. 배열이면 부를 때마다 다음 것이고 마지막은 되풀이한다 */
  resolve?: Record<string, ResolveAnswer | ResolveAnswer[]>;
  /** 이 주소들의 resolve는 releaseHold 전까지 답하지 않는다("불러오는 중" 화면을 붙잡아 두는 용도) */
  resolveHold?: string[];
  /** 시작할 때 이미 있는 작업(스냅샷) */
  jobs?: JobDto[];
  settings?: Partial<SettingsDto>;
  /** 로그인 상태(없으면 disabled). disabled·signedIn이 아니면 허용 목록 밖 command는 notLoggedIn */
  auth?: AuthStatusDto;
  /**
   * 저장 세션이 있는 시나리오(held). 로그인 취소가 돌아갈 상태(오프라인 `signedIn`이나 유예 만료 `expired`)다.
   * 없으면 저장 세션이 없는 것으로 보고 취소는 `signedOut`이다(셸 `cancel_login`)
   */
  authHeld?: AuthStatusDto;
  /** auth_status 응답을 이만큼(ms) 늦춘다. 'never'면 끝내 답하지 않는다(UI 개편 DC-23 23-2 범위 줄, T23.3). 없으면 바로 */
  authStatusDelay?: number | 'never';
  /** auth_reopen이 열지 못한다(false). 기본은 대기 중이면 true(브라우저 다시 열기 실패 알림 확인용) */
  authOpenFails?: boolean;
  /** 업데이트(update_* command). 없으면 새 버전 없음 */
  update?: UpdateScenario;
  /** 웹 화면의 [VOD 클립 다운로더로 열기]가 넘긴 채널. 한 번 가져가면 비운다 */
  openChannel?: string | null;
  /** editors_list 결과. 없으면 편집자 없음·맡은 채널은 auth.delegatedChannels(since 없음)·한도 10/20 */
  editors?: EditorsDto;
  /** 채널 목록(`list_channels`)이 `setChannelsError(null)`까지 늘 이 오류다: 앱이 켜지면서 두 번 읽는다 */
  channelsError?: AppError;
  /** 다음 한 번의 호출을 이 오류로 실패시킨다(command 이름 → 오류). editors_*·delegations_leave·ownership_recheck, 채널 목록, 받은 기록 */
  fail?: Partial<
    Record<
      | 'list_channel_videos'
      | 'list_channel_clips'
      | 'channel_live_status'
      | 'list_library'
      | 'remove_library_record'
      | 'trash_library_files'
      | 'check_library_files'
      | 'relink_library_file'
      | 'scan_library_folder'
      | 'open_library_file'
      | 'reveal_library_file'
      | 'link_channel_library'
      | 'editors_list'
      | 'editors_invite'
      | 'editors_invite_cancel'
      | 'editors_remove'
      | 'delegations_leave'
      | 'ownership_recheck',
      AppError
    >
  >;
  /**
   * watch_open(받기 전 미리보기, preview.md PV-3) 결과. ok(기본)는 존재하지 않는 `watch:` 주소를 돌려주고,
   * denied는 notOwnContent, error는 network로 실패한다. 게이트·total 탐색은 흉내 내지 않는다. 생방송·url≠content는 invalidInput
   */
  watch?: 'ok' | 'denied' | 'error';
  /** watch_open이 돌려줄 src 덮어쓰기(PV-4, HLS는 PV-6: playlist 주소를 `page.route`로 받을 수 있게 http 주소를 준다). 기본 `watch:` 주소는 브라우저가 못 읽어 console.error가 남으므로, 재생기를 펼친 모습을 보는 장면은 data: 주소를 준다 */
  watchSrc?: string;
  /**
   * 채널마다 목록 command가 돌려줄 값(키는 소문자 채널 ID, channel-library.md §5.4). 없으면 빈 목록·방송 중 아님.
   * 오프라인은 `error`를 채운 목록으로, 저장한 것도 없는 실패는 `fail`로 흉내 낸다. `clips`는 쪽 배열이고 뒤 쪽의 커서는 `p1`·`p2`…다
   */
  channels?: Record<string, ChannelScenario>;
  /** 채널 ID → 프로필 사진 주소. 없으면 사진 없음(셸은 없는 사진에도 404인 주소를 주지만, 브라우저가 못 읽는 주소라 null로 흉내 낸다) */
  photos?: Record<string, string>;
  /** 이 채널들의 목록·방송 상태는 releaseHold(채널 ID) 전까지 답하지 않는다(채널을 바꾼 뒤 늦게 온 응답). 한 번 풀면 그 뒤로는 바로 답한다 */
  channelHold?: string[];
  /** 받은 기록. 셸처럼 `jobs`의 완료 작업은 기록이 없으면(`jobId`로 견준다) 여기에 채운다 */
  library?: LibraryRecordDto[];
  /** 기록 번호 → 파일 상태. 없으면 덮인 기록은 different, 작업의 `files`가 없어진 기록은 missing, 나머지는 present */
  libraryFiles?: Record<number, LibraryFileState>;
  /** 기록 번호 → 휴지통으로 보내지 못하는 까닭. 없으면 보낸다 */
  trash?: Record<number, TrashFailure>;
  /** relink_library_file 결과. 없으면 `null`(고르기 취소). `linked`면 그 기록과 앞에서부터 `others`개의 missing 기록이 present가 된다 */
  relink?: RelinkResultDto | null;
  /** scan_library_folder 결과. 없으면 `null`(고르기 취소). `records`는 찾아서 목록에 더할 기록(답에는 싣지 않는다) */
  scan?: (ScanResultDto & { records?: LibraryRecordDto[] }) | null;
  /** 처음 안내 카드의 상태(설정 `guide`). 없으면 `done`: 카드가 다른 화면을 덮지 않는다 */
  guide?: SettingsDto['guide'];
  /** 닉네임 말풍선을 봤는가(설정 `guideTipSeen`). 없으면 `true` */
  guideTipSeen?: boolean;
  /** link_channel_library가 이을 짝(키는 소문자 채널 ID). 이미 이은 기록은 건너뛴다 */
  link?: Record<string, { recordId: number; videoNo: number }[]>;
  /** app_info의 OS(Windows 고정 데이터·단축키 표기·[Finder에서 보기] 분기). 없으면 linux */
  platform?: Os;
  /** app_info의 나머지 필드 덮어쓰기(D3 이전 설정 찾음 `legacyCandidate` 등). `platform`·`textScale`·`theme`은 위 필드와 설정이 이긴다 */
  info?: Partial<AppInfo>;
  /** 완료 묶음 창(ms). 없으면 셸과 같은 `NOTIFY_BATCH_MS`. 묶음과 무관한 시험이 3초를 기다리지 않게 줄인다 */
  notifyBatchMs?: number;
  /**
   * check_output 결과 덮어쓰기(파일 이름 → 바꿀 필드). 같은 이름 파일(`exists`+`freeFileName`)·받다 만 파일(`partial`)
   * 카드 안내와 D7 덮어쓰기를 그린다. 없는 이름은 충돌 없음이다. 열쇠가 `{폴더}/{이름}`이면 그 폴더의 검사에만 쓴다(f5)
   */
  outputs?: Record<string, Partial<OutputCheck>>;
  /** check_output이 주는 저장 드라이브의 남은 공간. 없으면 모른다(null) */
  freeBytes?: number;
  /** pick_folder(폴더 선택 창)가 돌려줄 값. 없으면 `null`(창 취소). 시험 중에는 `setPickFolder`로 바꾼다(f5) */
  pickFolder?: string | null;
  /** pick_folder가 돌아오지 않는다(폴더 창이 열린 채인 모습, f5 묻는 중 [받기] 바쁨 장면) */
  pickFolderPending?: boolean;
  /** check_output을 이 오류로 늘 실패시킨다(열쇠 `{폴더}/{이름}`, f5 묻기 폴더 재검사 실패 장면) */
  outputErrors?: Record<string, AppError>;
  /**
   * 설정에서 고른 폴더(import_legacy dir ≠ null)로 가져올 때의 결과. 없으면 "찾지 못함"(null). 셸처럼 성공하면 후보·답 표식을 지운다
   * (services.rs import_legacy 끝, M18 리뷰 D4)
   */
  legacyImport?: LegacyImportDto;
  /**
   * 작업 id → 최종 파일 상태(open_output·reveal_output 흉내, UI 개편 DC-55 (4)). 없는 id는 파일이 있다.
   * gone = 파일만 없음(폴더는 있다), folderGone = 폴더까지 없음. 시험 중에는 `setFile`로 바꾼다
   */
  files?: Record<number, FileState>;
  /** frontend_ready 때 보낼 `keep-awake` 값(셸이 잠자기 방지를 실제로 얻었는가, DC-58). 없으면 보내지 않는다 */
  keepAwake?: boolean;
  /** clipboard_link(창 포커스 때 클립보드의 치지직 주소)가 돌려줄 값. 없으면 `null`(제안 없음). 시험 중에는 `setClipboardLink`로 바꾼다(DC-31) */
  clipboardLink?: string | null;
  /**
   * 모두 받은 뒤 동작(f6, F6-M4): 처음 선택·고를 수 있는지·실행 결과. 없으면 아무것도 안 하기·둘 다 고를 수 있음·실행 성공.
   * 셸의 셈 흉내는 `countdown_visible` 보고로 보인 누적 시간만 센다(가짜 시계 `page.clock`과 함께 쓴다)
   */
  afterAction?: {
    choice?: AfterActionChoice;
    sleep?: PowerAvailabilityDto;
    shutDown?: PowerAvailabilityDto;
    fail?: boolean;
    /** 1초 틱을 멈춘다(남은 초가 줄지 않는다): 촬영·하네스 장면이 점검 도중 실행돼 닫히지 않게 */
    freeze?: boolean;
    /** 앞선 실행이 실패한 채 연다(첫 `after_action_state` 답 한 번에만 실린다): 실패 안내(C-f6-13) 배치를 장면·촬영으로 보려고 */
    failed?: PowerOpDto;
  };
};

/** 완료 작업의 최종 파일 상태(가짜 백엔드 흉내) */
export type FileState = 'present' | 'gone' | 'folderGone';

export type Call = { cmd: string; args: unknown };

export interface E2EController {
  calls: Call[];
  /** command 처리기가 auth-changed로 낸 상태(state)의 차례 */
  authEvents: string[];
  /** 앱이 구독했는가(스냅샷을 보냈는가) */
  subscribed(): boolean;
  /** 생방송 녹화 진행: 작업을 running으로 바꾸고 녹화한 길이(초)·놓친 조각을 보낸다(전체 길이를 모른다) */
  liveProgress(id: number, bytes: number, recordedSecs: number, gaps?: number): void;
  /** 작업을 running으로 바꾸고 진행률을 보낸다. `phase`를 `waitingNetwork`로 주면 연결 대기(속도·남은 시간 없음)다 */
  progress(id: number, bytes: number, totalBytes: number, phase?: ProgressDto['phase'], rate?: Pick<ProgressDto, 'speedBps' | 'etaSecs'>): void;
  /** 작업을 완료로 바꾼다. 생방송은 끝난 이유·놓친 조각(`liveEnd`)을 줄 수 있다(없으면 null) */
  complete(id: number, finalBytes: number, liveEnd?: LiveEndDto | null): void;
  /** `partialTotalBytes`는 셸이 `.part`·sidecar로 아는 총량(M8b, 모르면 null) */
  fail(id: number, error: AppError, partialBytes?: number | null, partialTotalBytes?: number | null): void;
  /** Rust가 보내는 앱 이벤트(close-requested 등) */
  emit(event: string, payload: unknown): Promise<void>;
  job(id: number): JobDto | undefined;
  /** 그 주소의 다음 resolve 결과를 바꾼다(배열이면 처음 것부터) */
  setResolve(url: string, r: ResolveAnswer | ResolveAnswer[]): void;
  /**
   * resolveHold로 붙잡아 둔 그 주소의 resolve에 지금 답한다(resolve 표대로. 없으면 invalidUrl). 채널 ID를 주면 channelHold로
   * 붙잡아 둔 그 채널의 응답을 모두 놓는다
   */
  releaseHold(urlOrChannelId: string): void;
  /** 채널의 답에서 준 칸만 바꾼다(scenario.channels와 같은 모양) */
  setChannel(id: string, over: Partial<ChannelScenario>): void;
  /** 받은 기록을 통째로 바꾸고 `library-changed`를 보낸다 */
  setLibrary(records: LibraryRecordDto[]): Promise<void>;
  /** 준 기록의 파일 상태를 바꾸고 `library-changed`를 보낸다(scenario.libraryFiles와 같은 모양) */
  setLibraryFiles(states: Record<number, LibraryFileState>): Promise<void>;
  /** 로그인 상태를 바꾸고 auth-changed를 보낸다 */
  setAuth(s: AuthStatusDto): Promise<void>;
  /**
   * 브라우저 쪽 취소(Worker 결과 페이지의 [취소], 셸 `Final::Cancelled`)를 흉내 낸다. 끝 상태는 앱 [취소](auth_cancel)와 같다:
   * 저장 세션(authHeld)이 있으면 그것, 없으면 signedOut(UI 개편 DC-84 ⑨). '로그인을 취소했어요'(cancelled)로 끝나지 않는다
   */
  browserCancel(): Promise<void>;
  /** 맡은 채널을 바꾸고 auth-changed를 보낸다(셸의 /api/me 성공을 흉내) */
  setDelegated(channels: ChannelRefDto[]): Promise<void>;
  /** 다음 한 번의 그 command를 실패시킨다 */
  failNext(cmd: string, error: AppError): void;
  /** 채널 목록의 오류를 바꾼다(null이면 읽힌다) */
  setChannelsError(error: AppError | null): void;
  /** 가짜 WorkerApi가 받은 크래시 보고 본문들(보낸 순서, AC-F2-14: 미리 보기 글 == 받은 본문) */
  crashSent(): string[];
  /** main 창 포커스를 바꾼다(Rust `window-focus` 이벤트 흉내, `WindowFocusPayload`) */
  windowFocus(focused: boolean): Promise<void>;
  /** 완료 묶음 창이 아직 열려 있는가. 닫힐 때의 포커스로 갈래가 정해진다 */
  batchOpen(): boolean;
  /** 그 파일 이름의 다음 check_output 결과를 바꾼다(scenario.outputs와 같은 모양) */
  setOutput(fileName: string, over: Partial<OutputCheck>): void;
  /** 다음 pick_folder 결과를 바꾼다(`null` = 창 취소, scenario.pickFolder와 같은 모양) */
  setPickFolder(path: string | null): void;
  /** 다음 clipboard_link 결과를 바꾼다(scenario.clipboardLink와 같은 모양) */
  setClipboardLink(link: string | null): void;
  /** 다음 update_check 결과를 바꾼다(scenario.update.check와 같은 모양, 결과 넷을 한 화면에서 차례로 볼 때) */
  setUpdateCheck(check: UpdateCheckDto): void;
  /** 셸 흉내(UI 개편 DC-33 ⑥): 재시작 뒤 자동 이어받기 시도가 끝났다(`auto-resume-settled`). 뒤의 app_info는 settling=false */
  settleAutoResume(): Promise<void>;
  /** 작업의 최종 파일 상태를 바꾼다(scenario.files와 같은 모양) */
  setFile(id: number, state: FileState): void;
  /**
   * 셸 흉내(f7 DC-F7.1·F7.7): 1초 틱이 예약 시각에 닿은 작업들을 한 틱에 푼다. `queued` + 예약인 작업의 예약을 지운다(queued 유지).
   * 가짜는 시각을 판정하지 않으므로 테스트가 고른다. 셸처럼 폴더를 묻지 않는다(DC-F7.13)
   */
  releaseSchedules(ids: number[]): void;
  /**
   * 셸 흉내(`guard_close`·`close_decision`, f7 DC-F7.8): main 창 ✕. 받는 중(running·pausing) 수와 아직 시각 안 온 예약(queued +
   * `scheduledAt` > 지금) 수를 세어 둘 다 0이면 막지 않고(`false`, 이벤트 없음), 아니면 `close-requested`를 보내고 `true`
   */
  requestClose(): Promise<boolean>;
  /**
   * 셸 흉내(f6 DC-F6.2·F6.6): 남은 일이 끝 상태로 0이 된 가장자리. 선택이 켜져 있으면 D9 열기 요청(`pending`)을 보내고,
   * 창이 비활성이면 경고 OS 알림(C-f6-12, 알림 스위치와 무관)을 하나 적는다. 발동했으면 true
   */
  fireAfterAction(): boolean;
  /** 실행 요청(셈이 30초를 채움)을 받은 동작들(차례대로) */
  afterActionExecuted(): string[];
  /** 경고 OS 알림 흉내(제목 상수 이름, 차례대로) */
  afterActionNotified(): string[];
}

declare global {
  interface Window {
    __e2e: E2EController;
    __E2E_SCENARIO__?: Scenario;
  }
}

/** 받기로 막 생긴 채팅 상태(셸 `ChatState::waiting`) */
const waitingChat = (subtitle: SettingsDto['chatSubtitle'], onExisting: OnExisting): ChatStateDto => ({
  phase: 'waiting',
  subtitle,
  onExisting,
  messages: 0,
  percent: null,
  error: null,
  subtitleFailed: false,
  partialBytes: null,
});

const err = (code: ErrorCode, over: Partial<AppError> = {}): AppError => ({
  code,
  message: code,
  stage: null,
  resumable: false,
  payload: null,
  ...over,
});

export const INFO: AppInfo = {
  version: '0.0.0-e2e',
  coreVersion: '0.0.0-e2e',
  configDir: '/e2e/config',
  dataDir: '/e2e/data',
  logDir: '/e2e/logs',
  defaultDownloadFolder: '/e2e/videos',
  // crashReport: 크래시 UI 장면·시험이 계속 찍히게 켠 OS를 흉내 낸다. 끈 OS는 `info.features.crashReport: false`(app.md 구현 중 변경 654)
  features: { auth: false, crashReport: true },
  legacyCandidate: null,
  platform: 'linux',
  osVersion: 'ubuntu 22.04',
  arch: 'x86_64',
  webviewVersion: '2.44.0',
  textScale: 'default',
  theme: 'system',
  crashReportAuto: false,
  crashNotice: null,
  autoResumeSettling: false,
};

export const SETTINGS: SettingsDto = {
  downloadFolder: null,
  effectiveDownloadFolder: '/e2e/videos',
  useNaverCookies: false,
  naverCookiesSaved: false,
  lastQualityLabel: null,
  segmentConcurrency: 4,
  maxParallelDownloads: 2,
  autoResumeInterrupted: false,
  importedFrom: null,
  textScale: 'default',
  theme: 'system',
  keepAwake: true,
  embedMetadata: true,
  saveChat: false,
  chatSubtitle: 'ass',
  fileNameTemplate: null,
  totalRateLimit: null,
  jobRateLimit: null,
  notifyCompleted: true,
  notifyProblems: true,
  askDownloadFolder: false,
  lastAskFolder: null,
  rateWindow: { enabled: false, start: 480, end: 1200, totalRateLimit: null },
  guide: 'done',
  guideTipSeen: true,
};

// 코어 Progress와 같은 모양: progressive는 바이트 총량, 빠른 다시보기(HLS)는 조각·미디어 초로 진행을 센다(app jobs.ts progressFraction)
function progressDto(job: JobDto, bytes: number, totalBytes: number, phase: ProgressDto['phase'] = 'downloading'): ProgressDto {
  const hls = job.playbackKind === 'liveRewindHls';
  const frac = totalBytes > 0 ? bytes / totalBytes : 0;
  return {
    phase,
    bytes,
    totalBytes: hls ? null : totalBytes,
    totalBytesEstimate: hls ? totalBytes : null,
    segmentsDone: hls ? Math.round(500 * frac) : null,
    segmentsTotal: hls ? 500 : null,
    mediaSecsDone: hls ? Math.round(1000 * frac) : null,
    mediaSecsTotal: hls ? 1000 : null,
    speedBps: 1_000_000,
    etaSecs: 10,
    resumedFrom: 0,
    refreshes: 0,
    liveRecordedSecs: null,
    liveGaps: null,
  };
}

export function install(scenario: Scenario = {}): E2EController {
  mockWindows('main');
  const calls: Call[] = [];
  /** 주소 → 남은 답. 맨 앞이 다음에 줄 답이고 마지막 하나는 남는다 */
  const resolveQueue = new Map<string, ResolveAnswer[]>();
  /** 주소 → 가장 최근에 준 답(아직 안 불렀으면 첫 답). 셸이 최근 조회로 판정하는 것을 흉내 낸다 */
  const resolveTable: Record<string, ResolveAnswer> = {};
  const setResolve = (url: string, r: ResolveAnswer | ResolveAnswer[]) => {
    const all = Array.isArray(r) ? [...r] : [r];
    if (all.length === 0) throw new Error(`resolve 답이 비었다: ${url}`);
    resolveQueue.set(url, all);
    resolveTable[url] = all[0];
  };
  for (const [url, r] of Object.entries(scenario.resolve ?? {})) setResolve(url, r);
  const channels: Record<string, ChannelScenario> = { ...scenario.channels };
  const outputs: NonNullable<Scenario['outputs']> = { ...scenario.outputs };
  /** 그 컨텐츠를 푼 resolve 결과(오류 항목은 컨텐츠가 없어 건너뛴다) */
  const resolvedByContent = (c: ContentRef): ResolvedDto | undefined =>
    Object.values(resolveTable).find(
      (r): r is ResolvedDto =>
        !('error' in r) &&
        (r.content.kind === 'video' && c.kind === 'video'
          ? r.content.videoNo === c.videoNo
          : r.content.kind === 'live' && c.kind === 'live'
            ? r.content.channelId === c.channelId
            : r.content.kind === 'clip' && c.kind === 'clip' && r.content.clipId === c.clipId),
    );
  // 셸처럼 저장한 설정은 새로고침 뒤에도 남는다(f5 AC-F5-12 마지막 폴더 유지): 패치가 한 번이라도 저장되면 이 탭의
  // sessionStorage에 두고 다시 읽는다. 저장 전(시나리오 그대로)에는 시나리오 값이다. 시험마다 새 브라우저 문맥이라 섞이지 않는다
  const SAVED_SETTINGS = '__e2e.settings';
  const savedSettings = (() => {
    try {
      const raw = sessionStorage.getItem(SAVED_SETTINGS);
      return raw ? (JSON.parse(raw) as SettingsDto) : null;
    } catch {
      return null;
    }
  })();
  let settings: SettingsDto = savedSettings ?? {
    ...SETTINGS,
    guide: scenario.guide ?? SETTINGS.guide,
    guideTipSeen: scenario.guideTipSeen ?? SETTINGS.guideTipSeen,
    ...scenario.settings,
  };
  // 크래시 보고 자동 보내기 유효값(f2 DC-F2.5). 설정 패치가 아니라 resolve_crash_report로만 바뀐다
  let crashReportAuto = scenario.info?.crashReportAuto ?? INFO.crashReportAuto;
  // 크래시 기록(f1 S-1)은 `scenario.info.crashNotice`로 넣는다. 셸은 [×] 확인을 파일에 쓰므로 새로고침 뒤에도 남는다:
  // 가짜 백엔드는 새로고침마다 시나리오로 다시 시작해 확인 표시만 sessionStorage에 남긴다(AC-F1-12)
  const crashAckKey = 'e2e.crashAcknowledged';
  let crashNotice = scenario.info?.crashNotice ?? null;
  if (crashNotice && sessionStorage.getItem(crashAckKey) === '1') crashNotice = { ...crashNotice, acknowledged: true };
  /**
   * 셸 흉내(crash_send.rs `report_body`): 기록 → 보낼 본문(JSON 한 줄, 필드 순서 = 바이트 순서). OS 판은 앞쪽 숫자·점만(아니면
   * unknown), 위치는 작업 공간 경로만 그대로(아니면 external). 기록이 없으면 null
   */
  const crashBody = (): string | null => {
    if (!crashNotice) return null;
    const i = { ...INFO, ...scenario.info };
    const lead = /^[0-9.]*/.exec(i.osVersion ?? '')?.[0] ?? '';
    const parts: string[] = [];
    for (const p of lead.split('.')) {
      if (p === '' || p.length > 9 || parts.length === 4) break;
      parts.push(p);
    }
    const c = crashNotice.crash;
    const loc = c.exit === 'panic' ? c.location : null;
    return JSON.stringify({
      format: 1,
      appVersion: i.version,
      os: scenario.platform ?? i.platform,
      osVersion: parts.length ? parts.join('.') : 'unknown',
      arch: i.arch ?? 'unknown',
      kind: c.exit,
      location: loc === null ? null : /^(crates|app\/src-tauri)\/.+\.rs:[1-9][0-9]{0,6}$/.test(loc) ? loc : 'external',
    });
  };
  /** 가짜 WorkerApi가 받은 본문(crashSent) */
  const crashSent: string[] = [];
  // 예전 설정 후보(DC-71): 셸은 답(가져오기·나중에)을 표식 파일로 남겨 다음 실행에 다시 묻지 않는다. 가짜 백엔드는 답만
  // sessionStorage에 남긴다(새로고침 = 다시 실행). 답하지 않고 새로고침하면 같은 후보가 다시 온다
  const legacyAnswerKey = 'e2e.legacyAnswered';
  let legacyCandidate = sessionStorage.getItem(legacyAnswerKey) === '1' ? null : (scenario.info?.legacyCandidate ?? null);
  const answerLegacy = () => {
    legacyCandidate = null;
    sessionStorage.setItem(legacyAnswerKey, '1');
  };
  // check_output이 "있다"고 돌려준 경로(셸 App::checked_existing 흉내, DC-70 70.1): open_existing_output은 이것만 연다
  const checkedExisting = new Set<string>();
  let picked: string | null = scenario.pickFolder ?? null;
  let clip: string | null = scenario.clipboardLink ?? null;
  // 셸의 missing은 메모리에 있어 웹뷰 새로고침(셸은 그대로)에도 남는다(DC-55 (4), T55.6): 파일 없음으로 본 작업 번호를 sessionStorage에 둔다
  const MISSING_IDS = '__e2e.missing';
  const savedMissing: number[] = (() => {
    try {
      return JSON.parse(sessionStorage.getItem(MISSING_IDS) ?? '[]') as number[];
    } catch {
      return [];
    }
  })();
  const jobs = new Map<number, JobDto>(
    (scenario.jobs ?? []).map((j) => [j.id, j.status === 'completed' && savedMissing.includes(j.id) ? { ...j, missing: true } : j]),
  );
  let nextId = Math.max(0, ...jobs.keys()) + 1;
  // 가짜 시계: 작업 생성·완료 시각은 실제 시각이 아니라 고정 값이다(화면의 "완료 · … · 시각"이 실행마다 같게)
  let clock = 1_767_322_800; // 2026-01-02 12:00:00 KST
  let auth: AuthStatusDto = scenario.auth ?? AUTH_DISABLED;
  let channel: { id: number } | null = null;
  let index = 0;
  /** 다음 한 번씩만 실패시킬 command(failNext·scenario.fail) */
  const failures: Record<string, AppError | undefined> = { ...scenario.fail };
  let channelsError = scenario.channelsError ?? null;
  const takeFail = (cmd: string) => {
    const e = failures[cmd];
    if (!e) return;
    delete failures[cmd];
    throw e;
  };
  /** 목록을 볼 수 있는 채널인지 보고 소문자 ID를 돌려준다(셸 `ChannelService` 흉내, 관리자도 예외가 없다) */
  const myChannel = (id: string): string => {
    const want = id.toLowerCase();
    if (auth.channelId == null) throw err('notLoggedIn');
    if (![auth.channelId, ...auth.delegatedChannels.map((d) => d.channelId)].some((c) => c.toLowerCase() === want)) throw err('notOwnContent');
    return want;
  };
  /** editors_list가 돌려주는 가변 상태(편집자 빼기·그만두기가 바꾼다). 처음 부를 때 만든다 */
  let editorsState: EditorsDto | null = scenario.editors ? structuredClone(scenario.editors) : null;
  const editorsNow = (): EditorsDto =>
    (editorsState ??= {
      editors: [],
      delegatedChannels: auth.delegatedChannels.map((d) => ({ ...d, since: null })),
      pendingInviteUntil: null,
      editorsMax: 10,
      delegationsMax: 20,
    });

  const send = (message: JobEvent) => {
    if (!channel) return;
    (window as unknown as { __TAURI_INTERNALS__: { runCallback: (id: number, d: unknown) => void } }).__TAURI_INTERNALS__.runCallback(
      channel.id,
      { index: index++, message },
    );
  };
  // 셸 흉내(sink.rs, UI 개편 DC-63 ①): 완료를 묶음 창(NOTIFY_BATCH_MS)에 모았다가 창이 닫힐 때 포커스를 한 번 보고
  // 포커스가 있으면 `completion-batch`(앱 안 갈래)를 보낸다. 포커스가 없으면 OS 알림 갈래라 앱에는 아무것도 오지 않는다
  let focused = true;
  let batch: { count: number; title: string } | null = null;
  const noteCompleted = (j: JobDto) => {
    if (batch) {
      batch.count += 1;
      return;
    }
    batch = { count: 1, title: cleanDisplayText(j.title) };
    setTimeout(() => {
      const b = batch;
      batch = null;
      if (b && focused) void emit('completion-batch', b);
    }, scenario.notifyBatchMs ?? NOTIFY_BATCH_MS);
  };
  const put = (j: JobDto, type: 'added' | 'status' = 'status') => {
    const before = jobs.get(j.id)?.status;
    jobs.set(j.id, j);
    send({ type, job: j });
    if (j.status === 'completed' && before !== undefined && before !== 'completed') {
      noteCompleted(j);
      const made = recordOf(j);
      // 셸 흉내: 같은 영상을 같은 파일로 다시 받으면 새 기록이 옛 기록을 대신한다
      const same = (r: LibraryRecordDto) => r.output === made.output && r.origin !== 'recorded' && JSON.stringify([r.content, r.range]) === JSON.stringify([made.content, made.range]);
      records = [...records.filter((r) => !same(r)), made];
      void libraryChanged();
    }
  };
  /** 채팅 하위 상태만 바꾸고 `chat` 이벤트를 보낸다(셸 `JobEvent::Chat`) */
  const setChat = (j: JobDto, chat: ChatStateDto) => {
    jobs.set(j.id, { ...j, chat });
    send({ type: 'chat', id: j.id, chat });
  };
  const files: Record<number, FileState> = { ...scenario.files };
  const fileOf = (id: number): FileState => files[id] ?? 'present';
  const storeMissing = (id: number, missing: boolean) => {
    try {
      const now = new Set(JSON.parse(sessionStorage.getItem(MISSING_IDS) ?? '[]') as number[]);
      if (missing) now.add(id);
      else now.delete(id);
      sessionStorage.setItem(MISSING_IDS, JSON.stringify([...now]));
    } catch {
      // 저장소를 못 쓰는 문맥은 새로고침 유지만 없다
    }
  };
  const forgetMissing = (id: number) => storeMissing(id, false);
  /** 셸 `DownloadManager::set_missing` 흉내: 완료 작업만, 값이 바뀔 때만 status 이벤트 한 번 */
  const markMissing = (id: number, missing: boolean) => {
    const j = must(id);
    if (j.status !== 'completed' || j.missing === missing) return;
    put({ ...j, missing });
    storeMissing(id, missing);
  };
  // ── 받은 기록(channel-library.md §5). 셸은 새로고침에도 켜져 있으므로 바뀐 기록과 지울 표시를 sessionStorage에 둔다 ──
  const SAVED_LIBRARY = '__e2e.library';
  const savedLibrary = (() => {
    try {
      return JSON.parse(sessionStorage.getItem(SAVED_LIBRARY) ?? 'null') as { records: LibraryRecordDto[]; hidden: number[] } | null;
    } catch {
      return null;
    }
  })();
  let records: LibraryRecordDto[] = structuredClone(savedLibrary?.records ?? scenario.library ?? []);
  const hidden = new Set<number>(savedLibrary?.hidden);
  const libraryFiles: Record<number, LibraryFileState> = { ...scenario.libraryFiles };
  /** 셸 `LibraryRecord::from_job` 흉내 */
  const recordOf = (j: JobDto): LibraryRecordDto => ({
    id: Math.max(0, ...records.map((r) => r.id)) + 1,
    jobId: j.id,
    content: j.content,
    channelId: j.channelId,
    channelName: j.channelName,
    title: j.title,
    origin: j.kind === 'live' ? 'recorded' : 'downloaded',
    playbackKind: j.playbackKind,
    qualityLabel: j.qualityLabel,
    audioOnly: j.audioOnly,
    range: j.range,
    rangeUnknown: false,
    output: j.output,
    drive: null,
    bytes: j.finalBytes,
    finishedAt: j.finishedAt ?? j.createdAt,
    broadcastAt: j.broadcastAt,
    publishedAt: null,
    durationSecs: null,
    live: j.kind === 'live' ? { liveId: j.liveId, startedAt: j.recordingStartedAt, end: j.liveEnd } : null,
    replaced: false,
    thumb: j.thumb,
    linkedVideo: null,
  });
  if (!savedLibrary) {
    for (const j of jobs.values()) {
      if (j.status === 'completed' && !records.some((r) => r.jobId === j.id)) records.push(recordOf(j));
    }
  }
  const libraryChanged = () => {
    try {
      sessionStorage.setItem(SAVED_LIBRARY, JSON.stringify({ records, hidden: [...hidden] }));
    } catch {
      // 저장소를 못 쓰는 문맥은 새로고침 유지만 없다
    }
    return emit('library-changed');
  };
  const recordAt = (id: number): LibraryRecordDto => {
    const r = records.find((x) => x.id === id);
    if (!r) throw err('invalidInput');
    return r;
  };
  const libraryState = (id: number): LibraryFileState => {
    const r = records.find((x) => x.id === id);
    if (!r) return 'unknown';
    if (libraryFiles[id]) return libraryFiles[id];
    if (r.replaced) return 'different';
    return r.jobId != null && fileOf(r.jobId) !== 'present' ? 'missing' : 'present';
  };

  /** channelHold로 붙잡은 채널의 답은 releaseHold까지 미룬다 */
  const channelHold = new Set((scenario.channelHold ?? []).map((id) => id.toLowerCase()));
  const heldChannels = new Map<string, (() => void)[]>();
  const forChannel = <T>(id: unknown, cmd: string, answer: (channelId: string) => T): T | Promise<T> => {
    const channelId = myChannel(id as string);
    const go = () => {
      takeFail(cmd);
      return answer(channelId);
    };
    if (!channelHold.has(channelId)) return go();
    return new Promise<void>((r) => heldChannels.set(channelId, [...(heldChannels.get(channelId) ?? []), r])).then(go);
  };

  const must = (id: number): JobDto => {
    const j = jobs.get(id);
    if (!j) throw err('jobNotFound');
    return j;
  };

  const authEvents: string[] = [];
  const setAuth = (s: AuthStatusDto) => {
    auth = s;
    authEvents.push(s.state);
    void emit('auth-changed', s);
    return s;
  };

  /** 붙잡아 둔 resolve의 마저 답하기(releaseHold가 부른다) */
  const held = new Map<string, (() => void)[]>();
  const resolveUrl = (a: Record<string, unknown>): unknown => {
    const url = a.url as string;
    if (scenario.resolveHold?.includes(url)) {
      return new Promise((res, rej) => {
        const go = () => {
          try {
            res(answerResolve(url));
          } catch (e) {
            rej(e);
          }
        };
        held.set(url, [...(held.get(url) ?? []), go]);
      });
    }
    return answerResolve(url);
  };
  const answerResolve = (url: string) => {
    const queue = resolveQueue.get(url);
    if (!queue) throw err('invalidUrl');
    const r = queue.length > 1 ? queue.shift()! : queue[0];
    resolveTable[url] = r;
    if ('error' in r) throw r.error;
    // 파일 이름 규칙이 있으면 카드의 제안 이름은 그 규칙을 불러온 영상의 메타에 적용한 이름이다(셸 `ResolvedDto::new` 흉내)
    if (settings.fileNameTemplate) return { ...r, suggestedFileName: suggestedNameFor(settings.fileNameTemplate, r.meta) };
    return r;
  };

  // 모두 받은 뒤 동작(f6): 셸 흉내(crates/shell/src/after_action.rs의 최소 모양). 선택은 저장하지 않는다(DC-F6.3).
  // 셈은 프런트가 보고한 보인 시간만 더한다(DC-73): 보임 보고가 틀리면 실행이 일찍 나가거나 나가지 않는다(T73.6이 이것을 잰다)
  const afterCfg = scenario.afterAction ?? {};
  let afterChoice: AfterActionChoice = afterCfg.choice ?? 'nothing';
  type Cd = { phase: 'idle' } | { phase: 'pending' | 'counting' | 'executing'; op: PowerOpDto; acc: number; since: number | null };
  let cd: Cd = { phase: 'idle' };
  const afterExecuted: string[] = [];
  const afterNotified: string[] = [];
  let startFailed: PowerOpDto | null = afterCfg.failed ?? null;
  const COUNTDOWN_MS = 30_000;
  const countedMs = (c: Extract<Cd, { acc: number }>) => c.acc + (c.since != null ? Date.now() - c.since : 0);
  const afterState = (closed: CountdownClosedDto | null = null, failed: PowerOpDto | null = null): AfterActionDto => ({
    choice: afterChoice,
    sleep: afterCfg.sleep ?? 'available',
    shutDown: afterCfg.shutDown ?? 'available',
    countdown:
      cd.phase === 'idle'
        ? { phase: 'idle' }
        : cd.phase === 'counting'
          ? { phase: 'counting', op: cd.op, remainingSecs: Math.max(1, Math.ceil((COUNTDOWN_MS - countedMs(cd)) / 1000)), visible: cd.since != null }
          : { phase: cd.phase, op: cd.op },
    closed,
    failed,
  });
  const afterEmit = (closed: CountdownClosedDto | null = null, failed: PowerOpDto | null = null) => void emit('after-action', afterState(closed, failed));
  // 1초 틱(셸 spawn_after_action 흉내): 셈 중이면 남은 초를 보내고 30초가 차면 실행한다
  setInterval(() => {
    if (cd.phase !== 'counting' || afterCfg.freeze) return;
    if (countedMs(cd) >= COUNTDOWN_MS) {
      const op = cd.op;
      afterExecuted.push(op);
      cd = { phase: 'idle' };
      afterChoice = 'nothing';
      afterEmit(null, afterCfg.fail ? op : null);
      return;
    }
    afterEmit();
  }, 1000);

  const handlers: Record<string, (a: Record<string, unknown>) => unknown> = {
    after_action_state: () => {
      const s = afterState(null, startFailed);
      startFailed = null;
      return s;
    },
    set_after_action: (a) => {
      const choice = a.choice as AfterActionChoice;
      // 셸처럼 고를 수 없는 항목·카운트다운 중 변경은 거부한다
      if (cd.phase !== 'idle') throw err('invalidInput');
      if (choice !== 'nothing' && afterState()[choice] !== 'available') throw err('invalidInput');
      afterChoice = choice;
      const s = afterState();
      void emit('after-action', s);
      return s;
    },
    extend_countdown: () => {
      if (cd.phase === 'counting') {
        cd = { ...cd, acc: 0, since: cd.since != null ? Date.now() : null };
        afterEmit();
      }
      return null;
    },
    cancel_countdown: () => {
      if (cd.phase === 'pending' || cd.phase === 'counting') {
        cd = { phase: 'idle' };
        afterChoice = 'nothing';
        afterEmit('cancelled');
      }
      return null;
    },
    countdown_visible: (a) => {
      const v = a.visible === true;
      if (cd.phase === 'pending' && v) cd = { phase: 'counting', op: cd.op, acc: 0, since: Date.now() };
      else if (cd.phase === 'counting') {
        if (v && cd.since == null) cd = { ...cd, since: Date.now() };
        else if (!v && cd.since != null) cd = { ...cd, acc: countedMs(cd), since: null };
      }
      afterEmit();
      return null;
    },
    app_info: (): AppInfo => ({
      ...INFO,
      ...scenario.info,
      features: { auth: auth.state !== 'disabled', crashReport: scenario.info?.features?.crashReport ?? INFO.features.crashReport },
      platform: scenario.platform ?? INFO.platform,
      textScale: settings.textScale,
      theme: settings.theme,
      crashReportAuto,
      crashNotice,
      legacyCandidate,
    }),
    // 셸 흉내(CrashSender::acknowledge): 기록이 있으면 확인 표시를 쓰고, 기록이 없으면 아무것도 안 쓰고 지나간다(송신기가 있는 실행.
    // 실제 셸은 송신기가 없는 실행이면 invalidInput이지만 그 실행은 crashNotice가 늘 null이라 B6가 부르지 않는다)
    acknowledge_crash: () => {
      if (crashNotice) {
        crashNotice = { ...crashNotice, acknowledged: true };
        sessionStorage.setItem(crashAckKey, '1');
      }
      return null;
    },
    // 셸 흉내(App::web_page_url): 앵커는 도움말에만 붙는다. 다른 페이지에 붙이면 invalidInput
    open_web_page: (a) => {
      takeFail('open_web_page');
      if (a.anchor != null && a.page !== 'help') throw err('invalidInput');
      return null;
    },
    // 셸 흉내(preview.md §5.2·PV19): 주소는 존재하지 않는 경로다. 생방송 페이지는 열지 않는다(invalidInput)
    watch_open: (a) => {
      // 셸 open 1·3단계 흉내: 생방송과 url≠content는 invalidInput(url이 resolve 표에 있을 때만 대조한다)
      if ((a.content as ContentRef).kind === 'live') throw err('invalidInput');
      const known = resolveTable[a.url as string];
      if (known && resolvedByContent(a.content as ContentRef) !== known) throw err('invalidInput');
      const mode = scenario.watch ?? 'ok';
      if (mode === 'denied') throw err('notOwnContent');
      if (mode === 'error') throw err('network');
      const id = 'a'.repeat(32);
      // 실제 src base는 OS별이다(Windows는 http://watch.localhost)
      const base = scenario.platform === 'windows' ? 'http://watch.localhost' : 'watch://localhost';
      // 빠른 다시보기(HLS)는 kind hls와 playlist 주소를 준다(셸 PV-5 흉내, 재생 방식은 resolve 표의 playbackKind)
      if (known?.playbackKind === 'liveRewindHls') {
        return { id, kind: 'hls', src: scenario.watchSrc ?? `${base}/${id}/pl.m3u8` };
      }
      return { id, kind: 'mp4', src: scenario.watchSrc ?? `${base}/${id}/v` };
    },
    watch_close: () => null,
    // 셸 흉내(channel-library.md §5.8): 본인이 앞, 맡은 채널이 뒤. 그 밖의 채널은 notOwnContent
    list_channels: (): MyChannelDto[] => {
      if (channelsError) throw channelsError;
      if (auth.channelId == null) return [];
      return [{ channelId: auth.channelId, channelName: auth.channelName ?? '', own: true, photo: scenario.photos?.[auth.channelId] ?? null }, ...auth.delegatedChannels.map((d) => ({ ...d, own: false, photo: scenario.photos?.[d.channelId] ?? null }))];
    },
    list_channel_videos: (a) =>
      forChannel(
        a.channelId,
        'list_channel_videos',
        (channelId): ChannelVideosDto => ({ videos: [], truncated: false, fetchedAt: clock, error: null, ...channels[channelId]?.videos, channelId }),
      ),
    list_channel_clips: (a) =>
      forChannel(a.channelId, 'list_channel_clips', (channelId): ChannelClipsDto => {
        const pages = channels[channelId]?.clips ?? [{}];
        const at = a.cursor == null ? 0 : pages.findIndex((_, i) => i > 0 && `p${i}` === a.cursor);
        if (at < 0) throw err('invalidInput');
        const nextCursor = at + 1 < pages.length ? `p${at + 1}` : null;
        return { clips: [], nextCursor, truncated: false, fetchedAt: clock, error: null, ...pages[at], channelId };
      }),
    channel_live_status: (a) =>
      forChannel(a.channelId, 'channel_live_status', (channelId): ChannelLiveStatusDto => ({ channelId, live: channels[channelId]?.live ?? null })),
    list_library: (): LibraryRecordDto[] => {
      takeFail('list_library');
      return records.filter((r) => !hidden.has(r.id)).sort((a, b) => b.finishedAt - a.finishedAt || b.id - a.id);
    },
    remove_library_record: async (a) => {
      takeFail('remove_library_record');
      const id = a.id as number;
      const stage = a.stage as LibraryRemoveStage;
      const r = records.find((x) => x.id === id);
      if (!r) return null;
      if (stage === 'hold') hidden.add(id);
      else hidden.delete(id);
      if (stage === 'commit') {
        records = records.filter((x) => x !== r);
        // 셸 흉내: 이 파일을 만든 완료 작업도 목록에서 뺀다. 채팅을 받고 있거나 받다 만 작업은 남긴다
        const job = r.jobId != null ? jobs.get(r.jobId) : undefined;
        const chat = job?.chat;
        const holdsChat = !!chat && (chat.phase === 'waiting' || chat.phase === 'running' || chat.partialBytes !== null);
        if (r.jobId != null && job?.status === 'completed' && !holdsChat) {
          jobs.delete(r.jobId);
          send({ type: 'removed', id: r.jobId });
        }
      }
      await libraryChanged();
      return null;
    },
    trash_library_files: async (a): Promise<LibraryTrashDto[]> => {
      takeFail('trash_library_files');
      const done = (a.ids as number[]).map((id) => ({
        id,
        failure: scenario.trash?.[id] ?? (libraryState(id) === 'present' ? null : ('missing' as const)),
      }));
      const gone = new Set(done.filter((d) => d.failure === null).map((d) => d.id));
      for (const r of records) {
        if (!gone.has(r.id) || r.jobId == null || jobs.get(r.jobId)?.status !== 'completed') continue;
        jobs.delete(r.jobId);
        send({ type: 'removed', id: r.jobId });
      }
      records = records.filter((r) => !gone.has(r.id));
      await libraryChanged();
      return done;
    },
    check_library_files: (a): LibraryFileDto[] => {
      takeFail('check_library_files');
      const want = a.ids as number[];
      if (want.length > 200) throw err('invalidInput');
      return want.map((id) => {
        const state = libraryState(id);
        // 셸 흉내: 확실한 답만 작업에 적는다(드라이브가 없거나 모르면 그대로)
        const jobId = records.find((r) => r.id === id)?.jobId;
        if (jobId != null && jobs.has(jobId) && (state === 'present' || state === 'missing')) markMissing(jobId, state === 'missing');
        return { id, state };
      });
    },
    relink_library_file: async (a): Promise<RelinkResultDto | null> => {
      takeFail('relink_library_file');
      const r = recordAt(a.id as number);
      const result = scenario.relink ?? null;
      if (result?.kind !== 'linked') return result;
      const others = records.filter((x) => x !== r && libraryState(x.id) === 'missing').slice(0, result.others);
      r.replaced = false;
      for (const x of [r, ...others]) {
        libraryFiles[x.id] = 'present';
        if (x.jobId != null && jobs.has(x.jobId)) markMissing(x.jobId, false);
      }
      await libraryChanged();
      return result;
    },
    scan_library_folder: async (): Promise<ScanResultDto | null> => {
      takeFail('scan_library_folder');
      if (!scenario.scan) return null;
      const { records: found = [], ...result } = scenario.scan;
      records.push(...structuredClone(found.filter((f) => !records.some((r) => r.id === f.id))));
      if (result.linked > 0) await libraryChanged();
      return result;
    },
    // 셸 흉내: 다른 파일로 바뀌었거나 제때 확인하지 못했으면 그대로 연다
    drag_output: () => null,
    drag_library_file: (a) => {
      for (const id of a.ids as number[]) {
        const r = recordAt(id);
        if (['missing', 'driveMissing'].includes(libraryState(r.id))) throw err('fileMissing', { payload: { type: 'path', path: r.output } });
      }
      return null;
    },
    open_library_file: (a) => {
      takeFail('open_library_file');
      const r = recordAt(a.id as number);
      if (['missing', 'driveMissing'].includes(libraryState(r.id))) throw err('fileMissing', { payload: { type: 'path', path: r.output } });
      return null;
    },
    reveal_library_file: (a) => {
      takeFail('reveal_library_file');
      const r = recordAt(a.id as number);
      const folderGone = libraryState(r.id) === 'driveMissing' || (r.jobId != null && fileOf(r.jobId) === 'folderGone');
      if (folderGone) throw err('fileMissing', { payload: { type: 'path', path: r.output.slice(0, r.output.lastIndexOf('/')) } });
      return null;
    },
    link_channel_library: async (a): Promise<number> => {
      const channelId = myChannel(a.channelId as string);
      takeFail('link_channel_library');
      let n = 0;
      for (const { recordId, videoNo } of scenario.link?.[channelId] ?? []) {
        const r = records.find((x) => x.id === recordId);
        if (!r || r.linkedVideo != null) continue;
        r.linkedVideo = videoNo;
        n += 1;
      }
      if (n > 0) await libraryChanged();
      return n;
    },
    open_content_page: (a) => {
      if ((a.content as ContentRef).kind === 'live') throw err('invalidInput');
      return null;
    },
    get_settings: () => settings,
    update_settings: (a) => {
      // 설정 저장 실패 장면(UI 개편 M19a T76.6): failNext('update_settings', …)로 한 번 실패시킨다
      takeFail('update_settings');
      // 앱이 보낸 인자(calls에 기록됨)를 고치지 않도록 복사한다
      const patch = { ...(a.patch as SettingsPatch) };
      // 셸 흉내: 읽을 수 없는 규칙은 invalidInput, 기본 규칙 문자열은 null(기본)로 저장한다
      if (typeof patch.fileNameTemplate === 'string') {
        if (patch.fileNameTemplate.trim() === DEFAULT_TEMPLATE) patch.fileNameTemplate = null;
        else if (previewTemplate(patch.fileNameTemplate).status === 'invalid') throw err('invalidInput');
      }
      // 셸 흉내: 시간대는 칸마다 합치고, 0~1439 밖이거나 시작과 끝이 같아지면 invalidInput(f7 DC-F7.2)
      if (patch.rateWindow) {
        const w = { ...settings.rateWindow, ...patch.rateWindow };
        if (w.start >= 1440 || w.end >= 1440 || w.start === w.end) throw err('invalidInput');
        patch.rateWindow = w;
      }
      const before = settings.effectiveDownloadFolder;
      settings = { ...settings, ...patch } as SettingsDto;
      if ('downloadFolder' in (a.patch as SettingsPatch)) {
        settings.effectiveDownloadFolder = settings.downloadFolder ?? INFO.defaultDownloadFolder;
        // 셸과 같게: 기본 저장 폴더가 실제로 바뀌면 묻기 창 마지막 폴더를 비운다. 같은 패치가 준 값은 남는다(DC-F5.5)
        if (settings.effectiveDownloadFolder !== before && !('lastAskFolder' in patch)) settings.lastAskFolder = null;
      }
      try {
        sessionStorage.setItem(SAVED_SETTINGS, JSON.stringify(settings));
      } catch {
        // 저장소를 못 쓰는 문맥(갤러리 등)은 새로고침 유지만 없다
      }
      return settings;
    },
    // 셸과 같게: 저장된 값이 없던 상태의 처음 저장만 사용도 켠다(app.md 구현 중 변경 130)
    // failNext('set_naver_cookies', settings 코드)는 셸처럼 쿠키는 저장하고 처음 저장의 자동 켜기만 못 쓴 채 실패한다(UI 개편 DC-87 87-3).
    // 다른 코드(io 등)는 자격 증명 파일을 못 쓴 것이라 아무것도 저장하지 않고 실패한다(87-4)
    set_naver_cookies: () => {
      const f = failures.set_naver_cookies;
      if (f?.code === 'settings') {
        delete failures.set_naver_cookies;
        settings = { ...settings, naverCookiesSaved: true };
        throw f;
      }
      takeFail('set_naver_cookies');
      return (settings = { ...settings, naverCookiesSaved: true, useNaverCookies: settings.naverCookiesSaved ? settings.useNaverCookies : true });
    },
    clear_naver_cookies: () => (settings = { ...settings, naverCookiesSaved: false, useNaverCookies: false }),
    // 셸 흉내: 후보 폴더(dir = null)로 가져오면 결과와 상관없이 답이다(DC-71 71.1). 가짜 백엔드는 늘 "찾지 못함"
    // 고른 폴더는 성공했을 때만 후보·표식을 지운다(`scenario.legacyImport`)
    import_legacy: (a) => {
      if (a.dir == null) {
        answerLegacy();
        return null;
      }
      if (!scenario.legacyImport) return null;
      answerLegacy();
      return scenario.legacyImport;
    },
    answer_legacy: () => {
      answerLegacy();
      return null;
    },
    // 셸 흉내: 현지 오프셋(분)은 ±14시간 안만 받는다(f7 DC-F7.10). 값은 calls에 남는다
    set_local_offset: (a) => {
      if (Math.abs(a.minutes as number) > 840) throw err('invalidInput');
      return null;
    },
    // 셸 흉내(CrashSender::resolve): 자동 판 [보내기]·이번 건 확인란 체크는 켬, 끔은 끔. 이번 건은 기록의 송신 상태도 셸처럼 바꾼다:
    // [보내지 않기]·Esc → 안 보냄, [보내기](확인란 해제) → 자동 대기열 밖(noAuto)으로 이 실행에서 보냄(가짜는 곧바로 보냄),
    // [보내기](확인란 체크) → 자동 규칙으로 보낼 미정 기록. 새로고침하면 시나리오 값으로 돌아간다(가짜 백엔드 규칙)
    resolve_crash_report: (a) => {
      takeFail('resolve_crash_report');
      const d = a.decision as CrashReportDecision;
      if (d.kind === 'off') crashReportAuto = false;
      else if (d.kind === 'auto' ? d.send : d.send && d.autoFuture) crashReportAuto = true;
      if (d.kind === 'once' && crashNotice) {
        crashNotice = !d.send
          ? { ...crashNotice, send: 'declined', autoEligible: false }
          : d.autoFuture
            ? { ...crashNotice, send: 'pending', autoEligible: true }
            : { ...crashNotice, send: 'sent', autoEligible: false };
      }
      // 보낸 것(이번 건 확인란 해제의 즉시 송신, 자동 켬의 자동 송신)은 가짜 WorkerApi가 받은 본문으로 남긴다(셸 flush 흉내)
      if (crashNotice && ((d.kind === 'once' && d.send) || (d.kind === 'auto' && d.send))) {
        const b = crashBody();
        if (b) crashSent.push(b);
      }
      return { crashReportAuto };
    },
    // 셸 흉내(CrashSender::preview): 지금 기록을 보낸다면 보낼 본문. 송신 상태와 무관(보낸 기록도 같은 본문), 기록이 없으면 null
    crash_report_preview: () => crashBody(),
    pick_folder: () => (scenario.pickFolderPending ? new Promise<never>(() => {}) : picked),
    preview_file_name_template: (a) => previewTemplate(a.template as string),
    auth_status: () => {
      const d = scenario.authStatusDelay;
      if (d === 'never') return new Promise<never>(() => {});
      return d == null ? auth : new Promise((r) => setTimeout(() => r(auth), d));
    },
    auth_login: () =>
      auth.state === 'disabled' || auth.state === 'signedIn' || auth.state === 'pending'
        ? auth
        : setAuth({ ...AUTH_DISABLED, state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }),
    auth_reopen: () => auth.state === 'pending' && !scenario.authOpenFails,
    auth_copy_login_url: () => auth.state === 'pending',
    auth_cancel: () => (auth.state === 'pending' ? setAuth(scenario.authHeld ?? { ...AUTH_DISABLED, state: 'signedOut' }) : auth),
    // 실물(AuthService::retry)처럼: 저장 세션이 없거나 온라인 signedIn이면 네트워크 없이 지금 상태, 그 밖에는 Checking을 먼저
    // 내고(signedIn·pending은 그대로) 최종 상태를 내며 돌려준다. 최종 상태는 지금 상태다(같은 상태면 [다시 연결]이
    // 아무것도 못 바꾼 것). 다른 결과는 테스트가 setAuth로 정한다
    auth_retry: () => {
      const held = scenario.authHeld != null || auth.state === 'signedIn' || (auth.state === 'expired' && auth.reason === 'graceExpired');
      if (!held || (auth.state === 'signedIn' && !auth.offline)) return auth;
      const last = auth;
      if (last.state !== 'signedIn' && last.state !== 'pending') setAuth({ ...last, state: 'checking', reason: null });
      return setAuth(last);
    },
    auth_logout: () => (auth.state === 'disabled' ? auth : setAuth({ ...AUTH_DISABLED, state: 'signedOut' })),
    update_available: () => scenario.update?.available ?? null,
    update_check: () => scenario.update?.check ?? { result: 'upToDate' },
    update_install: async (a) => {
      const u = scenario.update ?? {};
      if ((u.running ?? 0) > 0 && !a.confirmPause) return { result: 'needsConfirm', running: u.running };
      const r = u.install ?? 'restarting';
      if (r !== 'restarting') return { result: r };
      for (const e of [
        { type: 'started', total: 100 },
        { type: 'chunk', received: 50, total: 100 },
        { type: 'chunk', received: 100, total: 100 },
        { type: 'downloaded' },
        { type: 'installing' },
      ]) {
        await emit('update-progress', e);
      }
      return { result: 'restarting' };
    },
    clipboard_link: () => clip,
    open_app_folder: () => null,
    frontend_ready: () => null,
    // 셸 흉내(UI 개편 DC-55 (4), App::open_target·reveal_target): 본 결과를 완료 작업의 `missing`에 적고 바뀔 때만 status 1회
    open_output: (a) => {
      const id = a.id as number;
      const state = fileOf(id);
      markMissing(id, state !== 'present');
      if (state !== 'present') throw err('fileMissing', { payload: { type: 'path', path: must(id).output } });
      return null;
    },
    open_existing_output: (a) => {
      if (!checkedExisting.has(a.path as string)) throw err('invalidInput');
      return null;
    },
    reveal_output: (a) => {
      takeFail('reveal_output');
      const id = a.id as number;
      const state = fileOf(id);
      markMissing(id, state !== 'present');
      if (state === 'folderGone') {
        const out = must(id).output;
        throw err('fileMissing', { payload: { type: 'path', path: out.slice(0, out.lastIndexOf('/')) } });
      }
      return null;
    },
    quit: () => null,
    resolve: (a) => resolveUrl(a),
    take_open_channel: () => {
      const id = scenario.openChannel ?? null;
      scenario.openChannel = null;
      return id;
    },
    // 편집자 위임(①-4 command, ①-5 화면): 셸 command 이름·모양만 흉내 낸다
    editors_list: (): EditorsDto => {
      takeFail('editors_list');
      return editorsNow();
    },
    // 가짜 주소(.invalid)
    editors_invite: () => {
      takeFail('editors_invite');
      const expiresAt = clock + 7 * 86400;
      editorsNow().pendingInviteUntil = expiresAt;
      return { url: `https://worker.example.invalid/invite/cdi_${'A'.repeat(43)}`, expiresAt };
    },
    editors_invite_cancel: () => {
      takeFail('editors_invite_cancel');
      const e = editorsNow();
      const had = e.pendingInviteUntil != null;
      e.pendingInviteUntil = null;
      return had;
    },
    editors_remove: (a) => {
      takeFail('editors_remove');
      const e = editorsNow();
      e.editors = e.editors.filter((x) => x.channelId.toLowerCase() !== String(a.channelId).toLowerCase());
      return null;
    },
    delegations_leave: (a) => {
      takeFail('delegations_leave');
      const id = String(a.channelId).toLowerCase();
      const e = editorsNow();
      e.delegatedChannels = e.delegatedChannels.filter((x) => x.channelId.toLowerCase() !== id);
      setAuth({ ...auth, delegatedChannels: auth.delegatedChannels.filter((x) => x.channelId.toLowerCase() !== id) });
      return null;
    },
    // 셸은 서버에 맡은 채널을 다시 묻고(확인 시각이 갱신된다) 같은 주소를 다시 불러온다
    ownership_recheck: (a) => {
      takeFail('ownership_recheck');
      setAuth({ ...auth, delegationsCheckedAt: clock });
      return resolveUrl(a);
    },
    check_output: (a): OutputCheck => {
      const folder = (a.folder as string | null) ?? settings.effectiveDownloadFolder;
      const fileName = a.fileName as string;
      // 셸 흉내(range.md §4.2·DC-41-2): 쓸 수 없는 글자(Windows 금지 글자)·앞뒤 공백을 고치면 정리, 확장자까지 200바이트를 넘으면
      // 뒤를 잘라 절단, 구간이 있으면 이름 끝에 ` (H.MM.SS~H.MM.SS)`를 붙여 구간이 원인 집합에 든다(번호 이름은 흉내 내지 않는다)
      const range = a.range as TimeRangeDto | null | undefined;
      const ext0 = extFor(a.qualityId as string);
      const cleanedName = fileName.trim().replace(/[\\/:*?"<>|]/g, '_');
      const suffix = range ? rangeSuffix(range, a.durationSecs as number | null | undefined) : '';
      const enc = new TextEncoder();
      let head = cleanedName;
      while (enc.encode(head + suffix + ext0).length > 200) head = Array.from(head).slice(0, -1).join('');
      const nameChanges: OutputCheck['nameChanges'] = [];
      if (cleanedName !== fileName) nameChanges.push('cleaned');
      if (head !== cleanedName) nameChanges.push('truncated');
      if (range) nameChanges.push('range');
      const finalName = head + suffix;
      const ext = extFor(a.qualityId as string);
      const path = `${folder}/${finalName}${ext}`;
      const dup = [...jobs.values()].find((j) => j.output === path && ['queued', 'running', 'pausing', 'paused'].includes(j.status));
      // 폴더를 붙인 열쇠(`{폴더}/{이름}`)가 있으면 그 폴더에서만 그 결과다(f5 묻기 폴더의 재검사), 없으면 이름 열쇠
      const failed = scenario.outputErrors?.[`${folder}/${fileName}`];
      if (failed) throw failed;
      const over = outputs[`${folder}/${fileName}`] ?? outputs[fileName];
      const r: OutputCheck = {
        fileName: finalName,
        path,
        nameChanges,
        exists: false,
        freeFileName: null,
        partial: null,
        duplicateJobId: dup?.id ?? null,
        conflictNames: [],
        freeBytes: scenario.freeBytes ?? null,
        ...over,
      };
      // 셸 흉내(chat.md §4.4): 시나리오가 이름을 주지 않았으면 같은 이름의 영상 하나가 겹친다(채팅 파일은 흉내 내지 않는다)
      if (r.exists && over?.conflictNames === undefined) r.conflictNames = [`${finalName}${ext}`];
      if (r.exists) checkedExisting.add(r.path);
      return r;
    },
    // 셸 흉내(chat.md §4.5): 채팅 파일 충돌은 흉내 내지 않는다(늘 없음). 완료가 아니면 invalidInput
    check_chat_output: (a): ChatOutputCheck => {
      const j = must(a.id as number);
      if (j.status !== 'completed' || j.kind !== 'video') throw err('invalidInput');
      return { conflictNames: [] };
    },
    // 셸 흉내: 완료된 영상의 채팅을 줄 세운다(waiting). 실제 수집은 흉내 내지 않는다
    fetch_chat: (a) => {
      const j = must(a.id as number);
      if (j.status !== 'completed' || j.kind !== 'video' || j.range) throw err('invalidInput');
      if (j.chat?.phase === 'waiting' || j.chat?.phase === 'running') return null;
      setChat(j, waitingChat(settings.chatSubtitle, a.onExisting as OnExisting));
      return null;
    },
    pause_chat: (a) => {
      const j = must(a.id as number);
      if (!j.chat) throw err('invalidInput');
      if (j.chat.phase === 'waiting' || j.chat.phase === 'running') setChat(j, { ...j.chat, phase: 'paused' });
      return null;
    },
    enqueue: (a): JobDto => {
      const req = a.req as EnqueueRequest;
      // 셸 흉내(A5): 로그인한 채널이 있으면 resolve 결과로 판정하고, 웹뷰가 보낸 channelId 대신 검증한 채널을 기록한다
      let channelId = req.channelId;
      const known = resolvedByContent(req.content);
      if (auth.state === 'signedIn' && auth.channelId) {
        // 진짜 셸처럼 주소가 아니라 컨텐츠로 판정한다(캐시 미스면 다시 resolve). 표에 그 컨텐츠가 없으면 resolve와 같이
        // 실패시켜 판정을 건너뛰지 않는다
        if (!known) throw err('invalidUrl');
        if (known.ownership === 'notOwn') throw err('notOwnContent');
        if (known.ownership === 'unknown') throw err('ownershipUnknown');
        channelId = known.meta.channelId;
      }
      // 셸은 조회에서 방송 번호를 안다. 조회 DTO에는 없으므로 그 채널의 방송 상태에서 가져온다
      const liveId = req.content.kind === 'live' ? (channels[req.content.channelId.toLowerCase()]?.live?.liveId ?? null) : null;
      if (liveId !== null && req.liveId != null && req.liveId !== liveId) throw err('notLive');
      const job: JobDto = {
        id: nextId++,
        url: req.url,
        title: req.title,
        channelName: req.channelName,
        channelId,
        kind: req.content.kind,
        playbackKind: req.expectedKind,
        qualityLabel: req.qualityLabel,
        // 셸 흉내: 오디오만 작업은 화질 키(`audio`)로 정하고 저장하지 않는다
        audioOnly: req.qualityId === 'audio',
        output: `${req.folder ?? settings.effectiveDownloadFolder}/${req.fileName}${extFor(req.qualityId)}`,
        status: 'queued',
        progress: null,
        error: null,
        partialBytes: null,
        partialTotalBytes: null,
        finalBytes: null,
        missing: false,
        createdAt: clock++,
        finishedAt: null,
        stoppedAt: null,
        range: req.range ?? null,
        liveEnd: null,
        // 셸 흉내: 채팅을 고르면 영상이 끝나기를 기다린다(클립·생방송·구간은 셸이 invalidInput으로 거부한다)
        chat: req.saveChat ? waitingChat(settings.chatSubtitle, req.onExisting) : null,
        // 셸 흉내(f7 DC-F7.1·F7.5): 예약 시각을 그대로 싣는다. 가짜는 작업을 저절로 돌리지 않으므로 시각 판정(1초 틱)도 흉내 내지 않는다
        scheduledAt: req.scheduledAt ?? null,
        content: req.content,
        liveId: liveId ?? (req.content.kind === 'live' ? (req.liveId ?? null) : null),
        thumb: known?.thumb ?? null,
        broadcastAt: known?.meta.liveOpenDate ?? null,
        recordingStartedAt: null,
      };
      if (req.saveChat && (req.content.kind !== 'video' || req.range)) throw err('invalidInput');
      // 셸 흉내(audio-only.md A9): 오디오는 채팅·클립·생방송·빠른 다시보기와 함께 쓰지 못한다
      if (req.qualityId === 'audio' && (req.saveChat || req.content.kind !== 'video' || req.expectedKind !== 'progressive')) {
        throw err('invalidInput');
      }
      put(job, 'added');
      return job;
    },
    list_jobs: () => [...jobs.values()],
    subscribe_jobs: (a) => {
      channel = a.onEvent as { id: number };
      index = 0;
      // 셸 흉내: 보호를 실제로 얻었으면 지금 값을 보낸다(셸은 frontend_ready 뒤 한 번 보낸다, commands.rs ④). 가짜는 듣기 등록이
      // 끝난 뒤가 확실한 구독 다음 차례에 보낸다(App이 power.start를 jobs.start보다 먼저 부른다)
      if (scenario.keepAwake != null) setTimeout(() => void emit('keep-awake', { active: scenario.keepAwake }), 0);
      return [...jobs.values()];
    },
    // 셸 흉내: 생방송 녹화를 멈추고 받은 만큼 마무리한다(running → pausing → completed). 생방송이 아니면 invalidInput
    stop_job: (a) => {
      const j = must(a.id as number);
      if (j.playbackKind !== 'live') throw err('invalidInput');
      // 셸 흉내: 줄 서 있는 생방송은 받은 것이 없어 마칠 것이 없다(상태 그대로)
      if (j.status === 'queued') return null;
      put({ ...j, status: 'pausing' });
      put({
        ...j,
        status: 'completed',
        progress: null,
        finalBytes: j.progress?.bytes ?? 0,
        finishedAt: clock++,
        // 진짜 셸: 코어가 `stopped`와 구멍 수를 준다
        liveEnd: { reason: 'stopped', gaps: j.progress?.liveGaps ?? 0 },
      });
      return null;
    },
    pause_job: (a) => {
      const j = must(a.id as number);
      // 셸 흉내: 생방송은 일시정지가 없다(상태와 무관하게 invalidInput, 마무리는 stop_job)
      if (j.playbackKind === 'live') throw err('invalidInput');
      // 실제 매니저는 pausing을 거쳐 paused가 된다(코어가 `.part`를 정리할 때까지)
      put({ ...j, status: 'pausing' });
      // 셸 흉내(f7, app.md 190 ③): 사용자가 멈춘 예약은 예약을 지운다(놓친 예약과 구별)
      // 셸 흉내(M8b): 멈춘 뒤 `.part`·sidecar로 받은 양과 총량을 다시 읽는다
      put({ ...j, status: 'paused', scheduledAt: null, partialBytes: j.progress?.bytes ?? 0, partialTotalBytes: j.progress?.totalBytes ?? null });
      return null;
    },
    // 셸 흉내(f7 DC-F7.4): 예약 행 [지금 받기]. queued + 예약이면 예약을 지운다(queued 유지, 진짜 셸은 곧바로 pump).
    // 예약이 없거나 다른 상태면 아무것도 하지 않는다
    start_scheduled_now: (a) => {
      const j = must(a.id as number);
      if (j.status === 'queued' && j.scheduledAt != null) put({ ...j, scheduledAt: null });
      return null;
    },
    resume_job: (a) => {
      const j = must(a.id as number);
      // 셸 흉내(A5): 다시 줄 세울 상태에서는 작업의 영상을 다시 판정한다. 가짜는 기록 채널로 흉내 낸다:
      // 다른 채널이면 거부하고, 채널이 없는 옛 작업은 셸이 본인 영상으로 판정한 것으로 본다
      if (auth.state === 'signedIn' && auth.channelId && !auth.isAdmin && ['paused', 'failed', 'interrupted', 'skipped'].includes(j.status)) {
        // 맡은 채널의 영상·클립은 통과한다(생방송은 v1에서 맡은 채널로 받지 않는다)
        const delegated = j.kind !== 'live' && auth.delegatedChannels.some((d) => d.channelId.toLowerCase() === j.channelId?.toLowerCase());
        if (j.channelId != null && !delegated && j.channelId.toLowerCase() !== auth.channelId.toLowerCase()) throw err('notOwnContent');
      }
      // 셸 흉내(core.md 61): 받다 만 녹화는 "처음부터"로 지우지 않는다
      const requeueable = ['paused', 'failed', 'interrupted', 'skipped'].includes(j.status);
      if (a.restart && requeueable && j.playbackKind === 'live' && (j.partialBytes ?? 0) > 0) throw err('invalidInput');
      // 셸 흉내(DC-55 (4)): 완료는 파일이 없고 "처음부터"일 때만 다시 줄 선다(생방송 제외). 그 밖 완료는 invalidInput
      if (j.status === 'completed' && !(a.restart && j.playbackKind !== 'live' && fileOf(j.id) !== 'present')) throw err('invalidInput');
      // 셸 흉내(f7 DC-F7.7): 놓친 예약의 [이어받기]는 예약을 지우고 받는다
      forgetMissing(j.id);
      put({ ...j, status: 'queued', error: null, missing: false, scheduledAt: null, partialBytes: a.restart ? null : j.partialBytes, partialTotalBytes: a.restart ? null : j.partialTotalBytes });
      return null;
    },
    remove_job: (a) => {
      must(a.id as number);
      jobs.delete(a.id as number);
      send({ type: 'removed', id: a.id as number });
      return null;
    },
    clear_finished: () => {
      for (const j of [...jobs.values()]) {
        if (j.status === 'completed' || (j.status === 'skipped' && j.partialBytes == null)) {
          jobs.delete(j.id);
          send({ type: 'removed', id: j.id });
        }
      }
      return null;
    },
  };

  mockIPC(
    (cmd, payload) => {
      const args = (payload ?? {}) as Record<string, unknown>;
      // Channel 객체는 그대로 기록하면 순환할 수 있어 id만 남긴다
      calls.push({ cmd, args: cmd === 'subscribe_jobs' ? { onEvent: (args.onEvent as { id: number }).id } : JSON.parse(JSON.stringify(args)) });
      if (auth.state !== 'disabled' && auth.state !== 'signedIn' && !OPEN_COMMANDS.includes(cmd)) throw err('notLoggedIn');
      const h = handlers[cmd];
      if (!h) throw err('internal', { message: `e2e mock: 모르는 command ${cmd}` });
      return h(args);
    },
    { shouldMockEvents: true },
  );

  // 카운트다운 중 남은 일이 다시 생기면(새 받기) 저절로 멈춘다: 닫힘·실행 0·선택 유지(DC-F6.15, AC-F6-08)
  const enqueueRaw = handlers.enqueue;
  handlers.enqueue = (a) => {
    const r = enqueueRaw(a);
    if (cd.phase === 'pending' || cd.phase === 'counting') {
      cd = { phase: 'idle' };
      afterEmit('autoStopped');
    }
    return r;
  };

  const ctl: E2EController = {
    calls,
    authEvents,
    subscribed: () => channel !== null,
    progress(id, bytes, totalBytes, phase = 'downloading', rate) {
      const j = must(id);
      const p = { ...progressDto(j, bytes, totalBytes, phase), ...rate };
      if (j.status !== 'running') put({ ...j, status: 'running', progress: p });
      else jobs.set(id, { ...j, progress: p });
      send({ type: 'progress', id, progress: p });
    },
    liveProgress(id, bytes, recordedSecs, gaps = 0) {
      const j = must(id);
      const p: ProgressDto = {
        phase: 'downloading',
        bytes,
        totalBytes: null,
        totalBytesEstimate: null,
        segmentsDone: null,
        segmentsTotal: null,
        mediaSecsDone: null,
        mediaSecsTotal: null,
        speedBps: 1_000_000,
        etaSecs: null,
        resumedFrom: 0,
        refreshes: 0,
        liveRecordedSecs: recordedSecs,
        liveGaps: gaps,
      };
      // 셸 흉내: 첫 조각을 받은 시각은 한 번만 적는다
      if (j.status !== 'running') put({ ...j, status: 'running', progress: p, recordingStartedAt: j.recordingStartedAt ?? clock });
      else jobs.set(id, { ...j, progress: p });
      send({ type: 'progress', id, progress: p });
    },
    complete(id, finalBytes, liveEnd = null) {
      put({ ...must(id), status: 'completed', progress: null, finalBytes, finishedAt: clock++, liveEnd });
    },
    fail(id, error, partialBytes = null, partialTotalBytes = null) {
      put({ ...must(id), status: 'failed', progress: null, error, partialBytes, partialTotalBytes: partialBytes == null ? null : partialTotalBytes, finishedAt: clock++ });
    },
    emit: (event, payload) => emit(event, payload),
    job: (id) => jobs.get(id),
    setResolve,
    releaseHold(key) {
      const channelId = key.toLowerCase();
      channelHold.delete(channelId);
      const list = [...(held.get(key) ?? []), ...(heldChannels.get(channelId) ?? [])];
      held.delete(key);
      heldChannels.delete(channelId);
      for (const go of list) go();
    },
    setChannel(id, over) {
      const channelId = id.toLowerCase();
      channels[channelId] = { ...channels[channelId], ...over };
    },
    setLibrary(next) {
      records = structuredClone(next);
      hidden.clear();
      return libraryChanged();
    },
    setLibraryFiles(next) {
      Object.assign(libraryFiles, next);
      return libraryChanged();
    },
    setAuth(s) {
      auth = s;
      return emit('auth-changed', s);
    },
    async browserCancel() {
      if (auth.state === 'pending') await setAuth(scenario.authHeld ?? { ...AUTH_DISABLED, state: 'signedOut' });
    },
    setDelegated(channels) {
      auth = { ...auth, delegatedChannels: channels, delegationsCheckedAt: clock };
      const e = editorsNow();
      e.delegatedChannels = channels.map((c) => e.delegatedChannels.find((d) => d.channelId === c.channelId) ?? { ...c, since: null });
      return emit('auth-changed', auth);
    },
    setChannelsError(error) {
      channelsError = error;
    },
    failNext(cmd, error) {
      failures[cmd] = error;
    },
    crashSent: () => [...crashSent],
    batchOpen: () => batch !== null,
    windowFocus: (f) => {
      focused = f;
      return emit('window-focus', { focused: f });
    },
    setOutput(fileName, over) {
      outputs[fileName] = over;
    },
    setPickFolder(path) {
      picked = path;
    },
    setClipboardLink(link) {
      clip = link;
    },
    setUpdateCheck(check) {
      scenario.update = { ...scenario.update, check };
    },
    settleAutoResume() {
      scenario.info = { ...scenario.info, autoResumeSettling: false };
      return emit('auto-resume-settled', null);
    },
    setFile(id, state) {
      files[id] = state;
    },
    async requestClose() {
      const now = Math.floor(Date.now() / 1000);
      const all = [...jobs.values()];
      const running = all.filter((j) => j.status === 'running' || j.status === 'pausing').length;
      const scheduled = all.filter((j) => j.status === 'queued' && j.scheduledAt != null && j.scheduledAt > now).length;
      if (running === 0 && scheduled === 0) return false;
      await emit('close-requested', { running, scheduled });
      return true;
    },
    fireAfterAction() {
      if (afterChoice === 'nothing' || cd.phase !== 'idle') return false;
      cd = { phase: 'pending', op: afterChoice, acc: 0, since: null };
      if (!focused) afterNotified.push(afterChoice === 'sleep' ? 'NOTIFY_AFTER_DONE_SLEEP_TITLE' : 'NOTIFY_AFTER_DONE_SHUTDOWN_TITLE');
      afterEmit();
      return true;
    },
    afterActionExecuted: () => [...afterExecuted],
    afterActionNotified: () => [...afterNotified],
    releaseSchedules(ids) {
      for (const id of ids) {
        const j = jobs.get(id);
        if (j && j.status === 'queued' && j.scheduledAt != null) put({ ...j, scheduledAt: null });
      }
    },
  };
  window.__e2e = ctl;
  return ctl;
}
