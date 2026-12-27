// 오류 문구와 복구 동작(docs/design/system/content.md §9 틀·§15.2 코드별 L0 표). `errorCopy`가 표를 조합한다.
// L0 = 제목(사건 한 문장) + 본문(할 일 한 가지, 알면 이유를 앞에) + 버튼(≤3). L1 = '자세히' 안에만 가는 `detail`.
// 코어·셸 원문(`e.message`)과 `apiMessage`는 제목·본문에 넣지 않는다(DC8): `detail`로만 간다.
import type { AppError, ErrorCode, ErrorPayload, HelpId, Os } from '../bindings';
import { revealLabel } from '../platform';
import { t, type CopyKey } from './ko';

/** 오류 문구 옆에 놓는 동작. 버튼 하나가 하나다. */
export type ActionId =
  | 'retry' // resolve를 다시 부른다(R) / `.part`가 없는 작업을 다시 시작한다(D, resume_job)
  | 'resume' // `.part`가 있는 작업을 이어서 다운로드한다(D, resume_job)
  | 'finishRecording' // 녹화한 부분이 남은 생방송을 녹화한 만큼 마무리한다(D, resume_job, UI 개편 DC-26 ④). 행에서는 [녹화 마치기]
  | 'restartFresh' // resume_job(id, true)
  | 'close' // 카드·오류를 닫는다(R)
  | 'remove' // 목록에서 지운다(D)
  | 'openCookieSettings' // 설정 계정 절의 네이버 로그인 정보 펼침 행을 펼쳐 연다(UI 개편 DC-74)
  | 'reenterCookies' // 같은 곳, 문구만 다르다
  | 'enableCookies' // 같은 펼침 행을 펼치고 사용 스위치에 포커스한다(저장됨·꺼짐)
  | 'reresolve' // 그 작업의 주소를 입력줄에 넣고 다시 불러온다(D)
  | 'recordAgain' // 그 작업의 주소를 다시 불러와 카드의 [녹화하기]로 새 녹화를 시작한다(D, 생방송)
  | 'recheck' // 맡은 채널을 로그인 서버에 묻고 같은 주소를 다시 불러온다(R, ownership_recheck)
  | 'copyReport'
  | 'openFolder'
  | 'openConfigFolder'
  | 'showInList'
  | 'changeFolder' // 저장 폴더를 바꾼다(설정의 저장 위치, 폴더 고르기 창)
  | 'login'; // 치지직 로그인을 시작한다

export type ErrorPlace =
  | 'resolve' // R: 불러오기 InlineAlert
  | 'job' // D: 목록 항목
  | 'cookie' // 설정의 쿠키 입력(인라인)
  | 'other'; // T: 토스트·배너(제목만 혼자 읽힌다)

/** 연결 진단(g-outage §5.5): 내 쪽 / 치지직 쪽 / 모름 */
export type ErrorDiagnosis = 'local' | 'service' | 'unknown';

export interface ErrorContext {
  place: ErrorPlace;
  /** D: 작업의 `partialBytes`. 있으면 "이어받기", 없으면 "다시 시도" */
  partialBytes?: number | null;
  /** 지금 네이버 로그인 정보를 쓰고 있는가(설정 `useNaverCookies && naverCookiesSaved`) */
  cookiesEnabled?: boolean;
  /** 네이버 로그인 정보가 저장돼 있는가(설정 `naverCookiesSaved`). `cookiesEnabled`가 거짓이고 이것이 참이면 "켜면 받을 수 있어요" 갈래 */
  naverCookiesSaved?: boolean;
  /**
   * 실패했을 때 네이버 로그인 정보를 보냈는가. 없으면 `cookiesEnabled`를 그대로 쓴다. 꺼진 채 실패한 뒤 사용자가
   * 켜고 돌아와도 "만료됐어요"로 바뀌지 않게, 갈래는 실패한 그때의 상태로 정한다(app.md 구현 중 변경 130)
   */
  cookiesAtFailure?: boolean;
  /** `network`·`http`의 진단. 없으면 `unknown` */
  diagnosis?: ErrorDiagnosis;
  /** (Phase 3) 영상의 채널 이름과 로그인한 채널 이름 */
  channelName?: string;
  myChannel?: string;
  /** (①-5) 맡은 채널 수. 1 이상이면 notOwnContent 제목이 "내 채널이나 맡은 채널…" */
  delegatedCount?: number;
  /** (①-5) 맡은 채널의 생방송(v1은 녹화하지 않는다, L-D1). notOwnContent를 생방송 갈래로 */
  delegatedLive?: boolean;
  /**
   * D: 받다 만 녹화(생방송 + 영상 조각, 셸의 `partialBytes`)가 남은 항목. 코어는 어떤 오류로 끝나도 녹화를 지우지
   * 않으므로(core.md 61) 오류 코드와 관계없이 본문 끝에 받은 부분 문장을 붙인다
   */
  keptRecording?: boolean;
  /** 설정 › 쿠키 사용 스위치를 켤 때 난 오류. `io`는 자격 증명 파일 **읽기** 실패다(#341) */
  cookieSwitch?: boolean;
  /** 예전 설정 가져오기에서 난 오류. 경로 없는 `settings`는 옛 settings.json 형식 오류다(코어 `parse_legacy`, #341) */
  legacyImport?: boolean;
}

export interface ErrorCopy {
  /** 무슨 일인지 한 문장. 마침표 없음, 토스트에 혼자 나가도 읽힌다 */
  title: string;
  /** 할 일 한 가지(이유가 앞). 없으면 빈 문자열 */
  body: string;
  /** 본문 아래 "라벨: 값" 행(`notOwnContent`의 두 채널). 없으면 빈 배열 */
  rows: string[];
  /** L1 "자세히" 안에만 보이는 줄(오류 코드·경로·서버/코어 원문), 줄바꿈으로 잇는다. 없으면 `null` */
  detail: string | null;
  /** L0 버튼, 최대 3 */
  actions: ActionId[];
  /** L2 도움말 주제(`help/ids.json`). 있으면 동작 줄과 분리된 줄에 "도움말 보기: {주제}" 링크를 그린다. 없으면 `null` */
  helpId: LinkedHelpId | null;
}

/**
 * 오류가 링크하는 도움말 주제. 주제 이름(링크 글자)의 copy 키가 있는 것만 여기 둔다: 새 오류에 helpId를 붙이려면
 * 이 표에 주제를 더해야 컴파일된다(쓰지 않는 키를 미리 두지 않는다, DC11)
 */
const HELP_TOPIC = {
  editors: 'help.editors.title',
  engine: 'help.engine.title',
  // 관리자에게 보내는 오류 갈래와 로그인 거부 네 화면의 다음 행동(UI 개편 DC-27): 같은 화면 안 L2 링크
  report: 'help.report.title',
  'login-denied': 'help.loginDenied.title',
  // 앱 안에서 풀 길이가 없는 막힘 둘(ADR-0057 예외 ②였다, #344): 왜 안 되는지와 받을 수 있는 다른 길을 도움말로 잇는다
  encrypted: 'help.encrypted.title',
  'delegated-live': 'help.delegatedLive.title',
} as const satisfies Partial<Record<HelpId, CopyKey>>;
export type LinkedHelpId = keyof typeof HELP_TOPIC;
/** 링크가 있는 주제 전부(테스트가 `help/<id>.md` 제목과 대조한다) */
export const LINKED_HELP_IDS = Object.keys(HELP_TOPIC) as LinkedHelpId[];

/** 도움말 주제 이름(= `help/<id>.md`의 첫 제목) */
export function helpTopic(id: LinkedHelpId): string {
  return t(HELP_TOPIC[id]);
}

/** L2 링크 글자 "도움말 보기: {주제}"(content.md §9.1) */
export function helpLinkLabel(id: LinkedHelpId): string {
  return t('help.link.label', { topic: helpTopic(id) });
}

const ALL_CODES: Record<ErrorCode, true> = {
  invalidUrl: true,
  api: true,
  http: true,
  authRequired: true,
  noPlayback: true,
  notLive: true,
  nothingRecorded: true,
  encrypted: true,
  noQualities: true,
  qualityNotFound: true,
  playbackChanged: true,
  sourceChanged: true,
  rangeOutOfBounds: true,
  rangeUnsupported: true,
  refreshExhausted: true,
  unsupported: true,
  parse: true,
  lengthMismatch: true,
  network: true,
  diskFull: true,
  fileTooLarge: true,
  fileLocked: true,
  partialRecording: true,
  io: true,
  settings: true,
  cancelled: true,
  jobNotFound: true,
  duplicateOutput: true,
  invalidInput: true,
  fileMissing: true,
  notLoggedIn: true,
  notOwnContent: true,
  ownershipUnknown: true,
  internal: true,
};

/** 모든 오류 코드(테스트·검사용). */
export const ERROR_CODES = Object.keys(ALL_CODES) as ErrorCode[];

/** `invoke`가 던진 값이 셸 `AppError`인가. */
export function isAppError(e: unknown): e is AppError {
  if (typeof e !== 'object' || e === null) return false;
  const o = e as Record<string, unknown>;
  return typeof o.code === 'string' && o.code in ALL_CODES && typeof o.message === 'string';
}

/**
 * `invoke`가 던진 아무 값을 `AppError`로. ACL 거부·처리기 없음처럼 문자열로 오는 것과,
 * 프런트에 와서는 안 되는 `cancelled`(§5)는 `internal`로 바꾼다.
 */
export function toAppError(e: unknown): AppError {
  if (isAppError(e)) {
    return e.code === 'cancelled' ? { ...e, code: 'internal' } : e;
  }
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : String(e);
  return { code: 'internal', message, stage: null, resumable: false, payload: null };
}

type P<K extends ErrorPayload['type']> = Extract<ErrorPayload, { type: K }>;

function payload<K extends ErrorPayload['type']>(e: AppError, type: K): P<K> | null {
  return e.payload && e.payload.type === type ? (e.payload as P<K>) : null;
}

function pathOf(e: AppError): string | null {
  return payload(e, 'path')?.path ?? null;
}

function copy(
  title: string,
  body: string,
  actions: ActionId[],
  detail: string | null = null,
  rows: string[] = [],
  helpId: LinkedHelpId | null = null,
): ErrorCopy {
  return { title, body, rows, detail, actions, helpId };
}

/** 줄 목록에서 빈 것을 빼고 잇는다. 하나도 없으면 `null` */
function lines(...xs: (string | null | undefined | false)[]): string | null {
  const l = xs.filter((x): x is string => typeof x === 'string' && x !== '');
  return l.length > 0 ? l.join('\n') : null;
}

/** 코어·셸 원문. 개발자용이라 L1에만 간다(content §2 "코어 원문 비노출") */
function rawOf(e: AppError): string | null {
  const m = e.message?.trim();
  return m ? m : null;
}

/** 429 다음 시도까지 기다리라고 말하는 분(`{mins}`). 숫자와 단위를 문구에 박지 않는다 */
const RATE_LIMIT_RETRY_MINS = 1;

/** 받다 만 파일이 남은 실패: 현우의 첫 질문에 답한다(content §9.2-5) */
const PART_KEPT = '다운로드한 부분은 그대로 있어요.';
/** 같은 문장의 녹화 갈래(마치지 않은 생방송 녹화가 남은 실패, `ErrorContext.keptRecording`). content.md §4 `.part` 행 "녹화는 녹화한 부분" */
const PART_KEPT_RECORDING = '녹화한 부분은 그대로 있어요.';
/**
 * 마치지 않은 녹화 행에서 다시 시도·이어서 다운로드를 시키던 문장을 갈음하는 문장. 녹화는 다시 시도할 수 없고 행의 단추는
 * [녹화 마치기]다(DC-26 ④). 값은 `job.live.partial.body`(문구표 C-26-8) 둘째 문장 그대로다(새 문장 아님, 검증 v3 copy-2, 문구표 부록 G-1)
 */
const FINISH_RECORDING = '녹화 마치기를 누르면 녹화한 부분까지 저장해요.';
/** 녹화 행에서 할 수 없는 동작을 시키는 문장: 다시 시도·이어서 다운로드·그 뒤를 잇는 '계속되면' */
const RETRY_SENTENCE = /다시 시도|이어서 다운로드하면|계속되면/;

/**
 * 마치지 않은 녹화 행의 본문. 다시 시도·이어서 다운로드를 시키는 문장이 있으면 그 문장(과 받은 부분 문장)을 빼고
 * 끝에 [녹화 마치기] 문장을 둔다(그 문장이 녹화한 부분이 남았다는 것도 말한다). 없으면 받은 부분 문장을 녹화 갈래로 바꾸거나 붙인다
 */
function recordingBody(body: string): string {
  const sentences = body.split(/(?<=\.)\s+/);
  if (sentences.some((x) => RETRY_SENTENCE.test(x))) {
    const rest = sentences.filter((x) => !RETRY_SENTENCE.test(x) && x !== PART_KEPT && x !== PART_KEPT_RECORDING);
    return [...rest, FINISH_RECORDING].join(' ');
  }
  // 녹화 행의 양은 '녹화한 부분'이다(content.md §4 `.part` 행, DC-26 ②): withPart가 붙인 VOD 문장도 바꾼다
  if (body.includes(PART_KEPT)) return body.replace(PART_KEPT, PART_KEPT_RECORDING);
  // 파일을 지웠다고 말하는 본문(녹화에는 오지 않는 VOD 전용 코드)에는 붙이지 않는다
  if (!/지웠|지우고/.test(body)) return `${body} ${PART_KEPT_RECORDING}`;
  return body;
}

/** 같은 요청이 끝내 실패하는 4xx가 아니면 코어가 `.part`를 남긴다(`Error::is_resumable`의 `HttpStatus`) */
function httpKeepsPart(status: number): boolean {
  return !(status >= 400 && status < 500) || status === 408 || status === 429;
}

/** 이 오류로 끝나도 `.part`가 남는 코드(코어 `is_resumable`). 본문 끝에 `PART_KEPT`를 붙이는 코드의 집합 */
function keepsPart(e: AppError): boolean {
  switch (e.code) {
    case 'api':
    case 'noQualities':
    case 'parse':
    case 'network':
    case 'fileTooLarge':
    case 'fileLocked':
    case 'io':
    case 'refreshExhausted':
      return true;
    case 'http':
      return httpKeepsPart(payload(e, 'http')?.status ?? 0);
    default:
      return false;
  }
}

/** 본문 끝에 받은 부분 문장을 붙인다 */
function withKept(sentences: string): string {
  return `${sentences} ${PART_KEPT}`;
}

/** 본문 문장 뒤에 받은 부분 문장을 붙인다. 목록 항목에 `.part`가 있을 때만 */
function withPart(e: AppError, sentences: string, ctx: ErrorContext): string {
  const hasPart = ctx.place === 'job' && (ctx.partialBytes ?? 0) > 0;
  return hasPart && keepsPart(e) ? withKept(sentences) : sentences;
}

/** L1: 치지직 응답(원문 메시지와 번호). 제목·본문에는 들어가지 않는다 */
function apiDetail(e: AppError): string | null {
  const p = payload(e, 'api');
  const msg = p?.apiMessage?.trim();
  return lines(msg ? `치지직 응답: ${msg}` : null, p ? `치지직 응답 코드: ${p.code}` : null);
}

/** L1: HTTP 번호는 소문자 kebab 오류 코드로만 보인다(`http-404`) */
function httpDetail(status: number): string | null {
  return status > 0 ? `오류 코드: http-${status}` : null;
}

/** L1 한 줄 "경로: …" */
function pathLine(label: string, path: string | null): string | null {
  return path ? `${label}: ${path}` : null;
}

/**
 * §15.2 표를 조합한다. 같은 코드라도 위치(R/D/T), 단계, 쿠키 사용 여부, `.part` 유무, 연결 진단으로
 * 문구·동작이 달라진다. 자리 조합은 이 함수 하나가 한다(content §9.2-10).
 */
export function errorCopy(raw: AppError, ctx: ErrorContext): ErrorCopy {
  const c = codeCopy(raw, ctx);
  // 받다 만 녹화는 남는다. 이미 받은 부분을 말했거나(withPart) 파일을 지웠다고 말하는 본문(녹화에는 오지 않는
  // VOD 전용 코드)에는 붙이지 않는다
  // 받다 만 녹화는 [처음부터 다시 받기]로 지우지 않는다(core.md 61): 행에 그 단추가 없으므로 동작에서도 뺀다(UI 개편 DC-55 (1)).
  // 녹화한 부분 저장은 행의 [녹화 마치기]가 맡는다(jobButtons, UI 개편 DC-26 ④)
  const kept = ctx.place === 'job' && !!ctx.keptRecording;
  // 녹화에는 [이어서 다운로드]가 없다: 같은 명령(resume)을 [녹화 마치기]로 부른다(DC-26 ④)
  const d = kept ? { ...c, actions: c.actions.filter((a) => a !== 'restartFresh').map((a) => (a === 'resume' ? 'finishRecording' : a)) } : c;
  if (!kept) return d;
  // 본문도 화면의 동작과 맞춘다: 녹화 행에 없는 [다시 시도]를 시키지 않는다(content.md §9 L0 C6, 검증 v3 copy-2)
  return { ...d, body: recordingBody(d.body) };
}

/**
 * 꺼진 채 실패한 뒤 사용자가 켜고 돌아온 행의 제목·본문(DC-28 C-28 쿠키 오류 제목 2). 같은 값을 다시 넣으라고 하지 않고 [다시 불러오기]로 이끈다.
 * 제목은 켜기 전 갈래(none·savedOff)의 제목과 다른 문자열이다: 켠 뒤에도 같은 제목이면 켠 일이 반영되지 않은 것처럼 읽힌다
 */
const JUST_ENABLED_TITLE = '네이버 로그인 정보를 켰어요';
const JUST_ENABLED_BODY = '켠 네이버 로그인 정보로 다시 불러와 주세요.';
/**
 * 막 켠 갈래의 단추는 본문이 부르는 이름 [다시 불러오기]다(content.md §15.2 justEnabled 행, 본문 동사와 단추 이름을 맞춘다).
 * R 자리에서도 reresolve다: 같은 주소를 다시 불러온다(소유권 확인 못 함과 같은 처리, M12 리뷰 D3)
 */
const JUST_ENABLED_ACTION: ActionId = 'reresolve';
/** 쿠키가 필요한 영상의 제목(none·savedOff): 대상 이름은 같은 알림의 단추([네이버 로그인 정보 넣기…]·[… 켜기…])와 같다(DC-28) */
const COOKIE_NEEDED_TITLE = '네이버 로그인 정보가 필요한 영상이에요';
const ADULT_COOKIE_NEEDED_TITLE = '성인 인증한 네이버 로그인 정보가 필요한 영상이에요';
/** 관리자에게 보내라는 오류 갈래의 L2 링크(DC-27): 본문이 '관리자에게'를 말하면 [문제 보고용 정보 복사] + 이 주제 */
const REPORT_HELP: LinkedHelpId = 'report';

type CookieMode = 'expired' | 'justEnabled' | 'savedOff' | 'none';

/**
 * 로그인 오류의 쿠키 갈래. 실패한 그때 쿠키를 보냈으면 만료(expired), 안 보냈는데 지금 켜져 있으면 막 켠 것(justEnabled),
 * 꺼져 있고 저장돼 있으면 켜기(savedOff), 저장도 없으면 넣기(none)다.
 */
function cookieMode(ctx: ErrorContext): CookieMode {
  const now = ctx.cookiesEnabled ?? false;
  if (ctx.cookiesAtFailure ?? now) return 'expired';
  if (now) return 'justEnabled';
  return ctx.naverCookiesSaved ? 'savedOff' : 'none';
}

function codeCopy(raw: AppError, ctx: ErrorContext): ErrorCopy {
  const e = raw.code === 'cancelled' ? { ...raw, code: 'internal' as const } : raw;
  const job = ctx.place === 'job';
  const hasPart = job && (ctx.partialBytes ?? 0) > 0;
  // "다시 시도 / 이어받기": R은 다시 불러오고, D는 `.part`가 있으면 이어받기, 없으면 다시 시도(§6.3)
  const again: ActionId = hasPart ? 'resume' : 'retry';
  // "다시 불러오기": D는 그 작업의 주소를 입력줄에 넣고 다시 불러온다. R은 같은 주소를 다시 부르는 retry다
  const reload: ActionId = job ? 'reresolve' : 'retry';
  // "처음부터 다시 받기": R에는 지울 받다 만 파일이 없다
  const fresh: ActionId = job ? 'restartFresh' : 'retry';
  // "닫기 / 목록에서 지우기"
  const dismiss: ActionId = job ? 'remove' : 'close';
  const diagnosis = ctx.diagnosis ?? 'unknown';

  switch (e.code) {
    case 'invalidUrl':
      // 유일하게 버튼이 없다: 입력칸이 행동이다
      return copy(
        '치지직 영상 주소가 아니에요',
        '영상 주소는 chzzk.naver.com/video/…, …/clips/…, …/live/… 모양이에요.',
        [],
      );

    case 'api':
      return copy(
        '치지직이 요청을 거절했어요',
        withPart(e, '잠시 뒤 다시 시도해 주세요. 계속되면 문제 보고용 정보를 복사해 관리자에게 보내 주세요.', ctx),
        [again, 'copyReport'],
        apiDetail(e),
        [],
        REPORT_HELP,
      );

    case 'http': {
      const status = payload(e, 'http')?.status ?? 0;
      if (status === 404 || status === 410) {
        return copy('영상을 찾을 수 없어요', '삭제됐거나 비공개로 바뀌었을 수 있어요.', [dismiss], httpDetail(status));
      }
      if (status === 429) {
        return copy(
          '요청이 너무 많아요',
          withPart(e, `${RATE_LIMIT_RETRY_MINS}분쯤 뒤 다시 시도해 주세요.`, ctx),
          [again],
          httpDetail(status),
        );
      }
      if (diagnosis === 'service') {
        return copy(
          '치지직이 응답하지 않아요',
          withPart(e, '인터넷은 연결된 것 같아요. 치지직 쪽 문제일 수 있어 잠시 뒤 다시 시도해 주세요.', ctx),
          [again],
          httpDetail(status),
        );
      }
      return copy(
        '치지직 응답을 받지 못했어요',
        withPart(e, '잠시 뒤 다시 시도해 주세요. 계속되면 문제 보고용 정보를 복사해 관리자에게 보내 주세요.', ctx),
        [again, 'copyReport'],
        httpDetail(status),
        [],
        REPORT_HELP,
      );
    }

    case 'authRequired':
      if (e.stage === 'download') {
        // 생방송은 받던 중에 거절돼도 `.part`가 남는다(녹화는 다시 받을 수 없다, core.md 61). 그 밖은 코어가 지운다
        return hasPart
          ? copy('영상 서버가 접근을 막았어요', withKept('주소를 새로 받아도 계속 거절돼요.'), ['resume'])
          : copy('영상 서버가 접근을 막았어요', '주소를 새로 받아도 계속 거절돼요. 완료되지 않은 파일은 지웠어요.', [fresh]);
      }
      switch (cookieMode(ctx)) {
        case 'expired':
          return copy(
            '네이버 로그인 정보가 만료됐어요',
            '브라우저에서 네이버에 다시 로그인한 뒤 새 값을 넣어 주세요.',
            ['reenterCookies'],
          );
        case 'justEnabled':
          return copy(JUST_ENABLED_TITLE, JUST_ENABLED_BODY, [JUST_ENABLED_ACTION]);
        case 'savedOff':
          return copy(
            COOKIE_NEEDED_TITLE,
            '연령 제한이나 구독자 전용 영상이에요. 저장한 네이버 로그인 정보를 켜면 다운로드할 수 있어요.',
            ['enableCookies'],
          );
        default:
          return copy(
            COOKIE_NEEDED_TITLE,
            '연령 제한이나 구독자 전용 영상이에요. 설정에서 네이버 로그인 정보를 넣으면 다운로드할 수 있어요.',
            ['openCookieSettings'],
          );
      }

    case 'noPlayback':
      if (payload(e, 'noPlayback')?.adult) {
        switch (cookieMode(ctx)) {
          case 'expired':
            return copy(
              '성인 인증이 필요한 영상이에요',
              '성인 인증한 계정의 네이버 로그인 정보인지 확인해 주세요.',
              ['reenterCookies'],
            );
          case 'justEnabled':
            return copy(JUST_ENABLED_TITLE, JUST_ENABLED_BODY, [JUST_ENABLED_ACTION]);
          case 'savedOff':
            return copy(ADULT_COOKIE_NEEDED_TITLE, '저장한 네이버 로그인 정보를 켜면 다운로드할 수 있어요.', ['enableCookies']);
          default:
            return copy(ADULT_COOKIE_NEEDED_TITLE, '네이버 로그인 정보가 있어야 다운로드할 수 있어요.', ['openCookieSettings']);
        }
      }
      return copy(
        '아직 다운로드할 수 없는 영상이에요',
        '방송 직후라 처리 중이거나 다시보기가 꺼져 있을 수 있어요.',
        [reload],
      );

    case 'notLive':
      // 생방송 주소인데 방송 중이 아니다(ADR-0025). 방송이 시작된 뒤 다시 시도하면 된다
      // job 자리의 [다시 시도]는 방송이 꺼진 동안 늘 같은 오류이고, 켜지면 다른 방송을 옛 제목·시각 파일로 녹화한다.
      // 그래서 주소를 다시 불러와 카드의 [받기]로 새로 시작하는 [다시 녹화]를 준다(받다 만 조각은 jobs.ts가 [이어받기]를 앞에 둔다)
      return job
        ? copy('지금 방송 중이 아니에요', '방송이 다시 시작되면 [다시 녹화]로 새로 녹화할 수 있어요.', ['recordAgain'])
        : copy('지금 방송 중이 아니에요', '방송이 시작된 뒤 다시 시도해 주세요.', [again]);

    case 'nothingRecorded':
      // 받기 시작했지만 영상 조각이 하나도 오기 전에 마쳤다. 저장할 것이 없어 파일이 남지 않았다
      return copy('녹화된 내용이 없어요', '방송 영상이 오기 전에 마쳤어요. 방송 중일 때 다시 시도해 주세요.', [again]);

    case 'encrypted':
      // 우회 방법이나 쿠키 안내를 넣지 않는다(§9.2-6).
      return copy(
        '보호된 영상이라 다운로드할 수 없어요',
        '중계권 등의 이유로 암호화된 영상은 지원하지 않아요.',
        [dismiss],
        null,
        [],
        'encrypted',
      );

    case 'noQualities':
      return copy(
        '다운로드할 수 있는 화질이 없어요',
        withPart(e, '영상 처리가 끝나지 않았을 수 있어요. 잠시 뒤 다시 시도해 주세요.', ctx),
        [reload],
      );

    case 'qualityNotFound': {
      const requested = payload(e, 'qualityNotFound')?.requested;
      return copy(
        '고른 화질이 더 이상 없어요',
        '다시 불러와서 다른 화질을 골라 주세요. 완료되지 않은 파일은 지우고 새로 다운로드해요.',
        [reload],
        requested ? `고른 화질: ${requested}` : null,
      );
    }

    case 'playbackChanged':
      return copy(
        '영상 형식이 바뀌었어요',
        '치지직이 영상을 다시 처리했어요. 다시 불러와서 화질을 골라 처음부터 다운로드해야 해요.',
        [reload],
      );

    case 'rangeOutOfBounds':
      // 고른 구간이 playlist 밖이다(기능 ②, R1). 받다 만 파일은 없다(구간을 고르기 전에 끝난다)
      return copy(
        '고른 구간을 이 영상에서 찾지 못했어요',
        '영상 길이가 바뀌었을 수 있어요. 구간을 다시 골라 주세요.',
        [reload],
      );

    case 'rangeUnsupported':
      // 전체는 받을 수 있다. 다시 불러온 카드에서 구간 없이 받는다(app.md 구현 중 변경 986)
      return copy('이 영상은 구간만 다운로드할 수 없어요', '구간을 지우고 전체를 다운로드해 주세요.', [reload]);

    case 'sourceChanged':
      return copy(
        '원본 영상이 바뀌어 이어서 다운로드할 수 없어요',
        '완료되지 않은 파일은 지웠어요. 처음부터 다시 다운로드해 주세요.',
        [fresh],
      );

    case 'refreshExhausted':
      return copy(
        '영상 주소가 계속 만료돼요',
        hasPart
          ? withKept('주소를 여러 번 새로 받았지만 이어서 다운로드하지 못했어요.')
          : '주소를 여러 번 새로 받았지만 이어서 다운로드하지 못했어요.',
        [again, 'copyReport'],
      );

    case 'unsupported':
      return copy(
        '아직 지원하지 않는 영상 형식이에요',
        '문제 보고용 정보를 복사해 관리자에게 보내 주세요.',
        ['copyReport'],
        rawOf(e),
        [],
        REPORT_HELP,
      );

    case 'parse':
      return copy(
        '치지직 응답을 읽지 못했어요',
        withPart(
          e,
          '치지직이 바뀌었을 수 있어요. 잠시 뒤 다시 시도하고, 계속되면 문제 보고용 정보를 복사해 관리자에게 보내 주세요.',
          ctx,
        ),
        [again, 'copyReport'],
        rawOf(e),
        [],
        REPORT_HELP,
      );

    case 'lengthMismatch':
      return copy(
        '다운로드한 파일이 손상됐어요',
        '다운로드한 크기가 예상과 달라 완료되지 않은 파일을 지웠어요. 처음부터 다시 다운로드해 주세요.',
        [fresh],
      );

    case 'network':
      // 3분류 진단(g-outage §5.5): 진단 없이 사용자의 인터넷부터 의심하지 않는다
      if (diagnosis === 'local') {
        return copy(
          '인터넷에 연결되지 않은 것 같아요',
          withPart(e, '연결을 확인한 뒤 다시 시도해 주세요.', ctx),
          [again],
        );
      }
      if (diagnosis === 'service') {
        return copy(
          '치지직이 응답하지 않아요',
          withPart(e, '인터넷은 연결된 것 같아요. 치지직 쪽 문제일 수 있어 잠시 뒤 다시 시도해 주세요.', ctx),
          [again],
        );
      }
      return copy('연결이 끊겼어요', withPart(e, '잠시 뒤 다시 시도해 주세요.', ctx), [again]);

    case 'diskFull': {
      const detail = pathLine('저장 폴더', pathOf(e));
      // 행: 받다 만 파일이 남아 있어 이어받을 수 있다. 그 밖(카드·토스트·받다 만 파일 없음): 저장 폴더를 바꾸거나 다시 시도
      return hasPart
        ? copy(
            '저장 공간이 부족해요',
            withKept('공간을 비운 뒤 이어서 다운로드하면 멈춘 곳부터 이어가요.'),
            ['resume', 'openFolder'],
            detail,
          )
        : // 행(D)에는 [저장 폴더 변경…]이 없다: 작업의 출력 경로는 추가할 때 정해져 다시 시도가 새 폴더를 쓰지 않는다
          // (셸 시험 `retry_keeps_output_after_folder_change`, UI 개편 DC-55 (1))
          copy('저장 공간이 부족해요', '공간을 비운 뒤 다시 시도해 주세요.', job ? ['retry'] : ['retry', 'changeFolder'], detail);
    }

    case 'fileTooLarge':
      // FAT32 등 파일 하나의 크기를 제한하는 저장 장치(EFBIG·Windows 223). 받은 부분은 남는다(core.md 61)
      return copy(
        '파일이 저장 장치의 크기 한도를 넘었어요',
        withPart(e, 'FAT32처럼 파일 하나의 크기를 제한하는 저장 장치예요. 다른 저장 장치의 폴더로 바꿔 주세요.', ctx),
        job ? [again, 'openFolder'] : ['changeFolder'],
        pathLine('경로', pathOf(e)),
      );

    case 'fileLocked':
      return copy(
        '다른 프로그램이 파일을 쓰고 있어요',
        withPart(e, '이 파일을 연 플레이어나 백신 검사가 끝난 뒤 다시 시도해 주세요.', ctx),
        job ? [again, 'openFolder'] : [again],
        pathLine('경로', pathOf(e)),
      );

    case 'partialRecording':
      // 같은 경로에 다른 작업의 녹화가 마치지 않은 채로 있다. 다시 녹화할 수 없어 코어가 건드리지 않았다(core.md 61).
      // 제목은 카드 충돌 안내와 같은 글자라 같은 키를 쓴다(UI 개편 DC-26, 문구표 부록 A-9 · content.md §2)
      return copy(
        t('conflict.partialRecording.title'),
        '녹화는 다시 할 수 없어 그 파일을 지우지 않았어요. 다시 불러와 다른 이름으로 녹화해 주세요.',
        [reload],
        pathLine('경로', pathOf(e)),
      );

    case 'io':
      return copy(
        // 쿠키 [저장] 아래(자격 증명 파일 쓰기 실패)는 무엇을 못 저장했는지 말한다(UI 개편 DC-87 87-4, 문구표 C-87-1).
        // 쿠키 사용 스위치를 켤 때는 자격 증명 파일 읽기 실패다(#341). 쓰기 권한 본문은 읽기 실패와 맞지 않아 본문 없이 둔다
        ctx.place === 'cookie'
          ? '네이버 로그인 정보를 저장하지 못했어요'
          : ctx.cookieSwitch
            ? '네이버 로그인 정보를 읽지 못했어요'
            : '파일을 저장하지 못했어요',
        ctx.cookieSwitch && ctx.place !== 'cookie' ? '' : withPart(e, '폴더에 쓸 권한이 있는지 확인해 주세요.', ctx),
        job ? [again, 'openFolder'] : [again],
        lines(pathLine('경로', pathOf(e)), rawOf(e)),
      );

    case 'settings':
      // 예전 설정 가져오기의 경로 없는 `settings`는 옛 settings.json 형식 오류다: 설정 폴더에 쓰지 못한 것이 아니다(#341).
      // 다시 해도 같으므로 행동이 없고, 원문은 L1에만 간다
      if (ctx.legacyImport && !pathOf(e)) return copy('예전 설정 파일을 읽지 못했어요', '', [], rawOf(e));
      return copy(
        '설정을 저장하지 못했어요',
        // 행의 [이어서 다운로드](again = resume)를 주면 다운로드한 부분이 남는다고도 말한다(§9.2-5, 검증 v3 copy-3)
        hasPart ? withKept('설정 폴더에 쓸 수 없어요. 디스크 공간과 권한을 확인해 주세요.') : '설정 폴더에 쓸 수 없어요. 디스크 공간과 권한을 확인해 주세요.',
        // 행(D)에서는 폴더를 고친 뒤 그 작업을 다시 받을 길을 함께 둔다(M8 리뷰 D1, DC-55 (1))
        job ? ['openConfigFolder', again] : ['openConfigFolder'],
        pathLine('경로', pathOf(e)),
      );

    case 'duplicateOutput':
      // 행(D)에서는 [목록에서 보기]를 뺀다: 이미 그 목록 안이다(UI 개편 DC-55 (1))
      return copy(t('conflict.inQueue'), '같은 파일 이름으로 다운로드 중이거나 대기 중이에요.', job ? [] : ['showInList']);

    case 'fileMissing':
      // 완료 항목의 [열기]에서 나온다(토스트·항목). 폴더는 그 작업의 폴더다.
      return copy(
        '파일을 찾을 수 없어요',
        '옮기거나 지웠을 수 있어요.',
        ctx.place === 'resolve' ? [] : job ? ['openFolder', 'restartFresh'] : ['openFolder'],
        pathLine('경로', pathOf(e)),
      );

    case 'invalidInput':
      // 입력칸이 행동이다. 합니다체 원문은 L1에만 간다
      return ctx.place === 'cookie'
        ? copy(t('settings.cookie.bothRequired'), '', [])
        : copy('입력한 값을 쓸 수 없어요', '다른 값을 넣어 주세요.', [], rawOf(e));

    case 'notLoggedIn':
      // 로그인 화면이 막는 게이트 뒤의 command가 로그인 전에 불렸을 때(드물다)
      // 행(D)은 로그인한 동안에만 보인다(작업 목록은 `auth.unlocked`일 때만 그리고, 게이트가 꺼진 빌드는 이 오류를 내지 않는다).
      // 이 행이 생기는 길은 로그인하지 않은 동안 예약 시각이 와서 시작 때 판정(f7 DC-F7.14)이 거절한 것이다. 이미 로그인했으니
      // [치지직으로 로그인]은 아무 일도 하지 않는다(셸 AlreadySignedIn): 빼고 원인과 다시 받을 길만 둔다(검증 v3 ux-1, decisions.md 개정 30 ①)
      if (job) {
        const why = '로그인하지 않은 동안 예약한 시각이 와서 시작하지 못했어요.';
        return copy('로그인이 필요해요', hasPart ? withKept(why) : why, [again]);
      }
      return copy('로그인이 필요해요', '치지직 계정으로 로그인한 뒤 다시 시도해 주세요.', ['login']);

    case 'notOwnContent': {
      // 맡은 채널의 생방송(L-D1 (A)): 이미 편집자라 초대 안내와 다시 불러오기는 막다른 길이다. [닫기]와 L2 도움말 링크(#344)
      if (ctx.delegatedLive) {
        const liveRows = ctx.channelName ? [`영상의 채널: ‘${ctx.channelName}’`] : [];
        return copy('맡은 채널의 생방송은 녹화할 수 없어요', '방송이 끝나고 영상이 올라오면 다운로드할 수 있어요.', [dismiss], null, liveRows, 'delegated-live');
      }
      // 본문은 한 문자열, 두 채널 이름은 "라벨: ‘값’" 행이다(서술형과 섞지 않는다, §6.4)
      const rows =
        ctx.channelName && ctx.myChannel
          ? [`영상의 채널: ‘${ctx.channelName}’`, `로그인한 채널: ‘${ctx.myChannel}’`]
          : [];
      const title = (ctx.delegatedCount ?? 0) > 0 ? '내 채널이나 맡은 채널의 영상만 다운로드할 수 있어요' : '내 채널의 영상만 다운로드할 수 있어요';
      // 카드(R)만 편집자 안내와 [다시 불러오기]가 있다. 작업 행(D)은 job.otherChannel.body가 맡는다
      // L2: 편집자 안내를 하는 카드만 도움말 '다른 채널의 영상 다운로드'로 잇는다(맡은 채널의 생방송은 위에서 끝났다)
      if (ctx.place === 'resolve') {
        return copy(title, '이 영상은 다른 채널의 영상이에요. 이 채널의 편집자라면 채널 주인에게 초대 주소를 받아 열어 주세요.', ['recheck', dismiss], null, rows, 'editors');
      }
      return copy(title, '이 영상은 다른 채널의 영상이에요.', [dismiss], null, rows);
    }

    case 'ownershipUnknown':
      return copy(
        '영상의 채널을 확인하지 못했어요',
        '내 채널의 영상인지 확인해야 다운로드할 수 있어요. 다시 불러와 주세요.',
        // 본문이 시키는 동작과 같은 [다시 불러오기](c§9.1, DC-35). R에서도 reresolve다: 열린 카드의 같은 주소를 다시 불러온다
        ['reresolve'],
        rawOf(e),
      );

    case 'jobNotFound':
    case 'internal':
    case 'cancelled': // 위에서 internal로 바꿨다. 타입 검사를 위해 남긴다.
    default:
      return copy(
        '문제가 생겼어요',
        '앱을 다시 시작해 주세요. 계속되면 문제 보고용 정보를 복사해 관리자에게 보내 주세요.',
        ['copyReport'],
        rawOf(e),
        [],
        REPORT_HELP,
      );
  }
}

/** 동작 버튼 글자의 키. `openFolder`만 OS마다 다르다(D39) */
const ACTION_LABEL: Record<Exclude<ActionId, 'openFolder'>, CopyKey> = {
  retry: 'action.retry',
  resume: 'action.resume',
  finishRecording: 'action.stopRecording',
  restartFresh: 'action.restartFresh',
  close: 'common.close',
  remove: 'action.remove',
  openCookieSettings: 'action.openCookieSettings',
  reenterCookies: 'action.reenterCookies',
  enableCookies: 'action.enableCookies',
  reresolve: 'action.reresolve',
  recordAgain: 'action.recordAgain',
  recheck: 'action.reresolve',
  copyReport: 'action.copyReport',
  openConfigFolder: 'common.openConfigFolder',
  showInList: 'common.showInList',
  // 오류 Notice 안에서는 앞 문맥(설정 행 라벨)이 없어 바꿀 대상을 라벨에 담는다(C-35-1, DF-17)
  changeFolder: 'action.changeFolder',
  login: 'auth.login',
};

/**
 * 동작 버튼 글자(용어집 라벨, 다른 창을 여는 버튼은 끝에 …). 폴더 보기(`openFolder`)만 OS마다 다르다
 * (D39: Finder에서 보기 / 폴더에서 보기).
 * 이 파일은 e2e(Node)도 읽는 순수 TS라 스토어를 읽지 않고, 호출부가 `platform.os`를 넘긴다(기본은 macOS가 아닌 쪽).
 */
export function actionLabel(a: ActionId, os: Os = 'linux'): string {
  return a === 'openFolder' ? revealLabel(os) : t(ACTION_LABEL[a]);
}

/**
 * 소유권 재확인([다시 불러오기] = `recheck`) 실패의 결과 글(DC-35, DF-15). 누른 단추 바로 뒤 결과 자리(Notice 동작 `status`)에 그린다:
 * 로그인 서버에 닿지 못함 = 경고 아이콘 + `receive.recheck.offline`, 그 밖 = 오류 아이콘 + 그 오류의 제목. 실패가 없으면 `null`(빈 자리)
 */
export function recheckStatus(failure: AppError | null): { tone: 'warning' | 'danger'; text: string } | null {
  if (!failure) return null;
  return failure.code === 'network'
    ? { tone: 'warning', text: t('receive.recheck.offline') }
    : { tone: 'danger', text: errorCopy(failure, { place: 'other' }).title };
}

/**
 * 35-R1(DC-35, ADR-0057)의 예외: 불러오기 자리(R) 오류·경고 Notice에 해결 수단(단추 = `actions` − `close`, 또는 L2 도움말 링크)이
 * 하나도 없어도 되는 코드와 그 까닭. 이 밖의 코드는 수단이 하나 이상이어야 한다(`errors.test.ts` 표 시험, e2e `notice-actions.spec.ts`).
 * ① 입력칸에 묶인 검증 오류: 칸이 동작이고 칸의 `aria-describedby`가 Notice를 가리킨다.
 * ② 앱 안에서 풀 길이가 없는 막힘: 지금은 없다. 맡은 채널의 생방송(`notOwnContent` + `delegatedLive`)과 암호화 VOD(`encrypted`)가
 *    여기 있었으나 도움말 주제(`delegated-live`·`encrypted`)의 L2 링크가 생겨 빠졌다(#344). 새로 생기면 도움말 주제를 먼저 만든다.
 * 닿지 않음: R 자리의 `fileMissing`은 셸이 `open_output`·`reveal_output`에서만 낸다(✕만 받는다)
 */
export const NO_ACTION_EXCEPTIONS = {
  invalidUrl: '①',
  invalidInput: '①',
  fileMissing: '닿지 않음',
} as const;

/**
 * 불러오기 자리(R) 오류 Notice의 톤(DC-16 톤 표·R16-3 "키 하나에 톤 하나"): 이미 일어난 오류는 danger, 막힘은 warning이다.
 * `duplicateOutput`의 제목은 카드 충돌 안내 `conflict.inQueue`와 같은 키라 같은 warning이다. 소유권 둘(`notOwnContent`·`ownershipUnknown`)은
 * [받기]를 막는 이유(DC-34·DC-39)이고 막힌 카드의 소유권 알림·미리보기 게이트 거부 알림과 같은 제목이라 모두 warning이다(리뷰 M3 D6)
 */
export function errorTone(code: ErrorCode): 'warning' | 'danger' {
  return WARNING_CODES.has(code) ? 'warning' : 'danger';
}

const WARNING_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['duplicateOutput', 'notOwnContent', 'ownershipUnknown']);
