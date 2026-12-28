// 보고 글(§9 "문제 보고용 정보 복사")은 이 파일의 빌더 하나가 만든다(DC-F1.12·DC-F3.9, content.md §15.4).
// 줄 순서: `kind` → `app`·`os`·`webview` → 종류별 줄 → `time`. 비밀 값은 들어가지 않는다
// (AppError.message는 코어 불변식상 비밀이 없다). 오류 보고에는 경로가 들어갈 수 있어 복사 때 토스트로 알린다.
import type { AppError, AppInfo, CrashExitDto, JobDto, JobStatus, SettingsDto, UpdateInfoDto } from './bindings';
import { t } from './copy/ko';
import { toasts } from './stores/toast.svelte';
import type { CheckState } from './stores/update.svelte';

/** 보고 줄의 필드 이름은 전부 영문이고 모르는 값은 `unknown`이다(개발자가 읽는 글이라 deck이 아니다, content.md §15.4) */
const UNKNOWN = 'unknown';

/**
 * 모든 보고 첫 줄 `kind: <값>`의 값 집합(DC-F3.9). 값은 이 목록 하나에서만 온다.
 * `crash`는 비정상 종료 안내(B6)의 보고다. 크래시 종류 필드 이름은 `kind`가 아니라 `exit`다(DC-F1.6, C-f1-9).
 */
export const REPORT_KINDS = ['error', 'about', 'crash'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** 모든 보고가 함께 쓰는 환경 줄: 앱·코어 버전, OS 종류·버전·CPU 구조, 웹뷰 버전 */
function envLines(info: AppInfo | null): string[] {
  // 앱 정보가 없으면(AppInfo = null) 세 줄 모두 `unknown`이고 줄 수는 같다
  return [
    `app: ${info ? `${info.version} (core ${info.coreVersion})` : UNKNOWN}`,
    `os: ${info ? `${info.platform} ${info.osVersion ?? UNKNOWN} (${info.arch})` : UNKNOWN}`,
    `webview: ${info?.webviewVersion ?? UNKNOWN}`,
  ];
}

/** 단일 빌더: 종류별 줄(`body`)을 정해진 순서 자리에 끼운다 */
function buildReport(kind: ReportKind, info: AppInfo | null, body: readonly string[], now: Date): string {
  return [`kind: ${kind}`, ...envLines(info), ...body, `time: ${now.toISOString()}`].join('\n');
}

/** 오류 "자세히"의 보고: 종류별 줄은 `code`·`status`(http일 때만)·`stage`·`message` */
export function buildErrorReport(err: AppError, info: AppInfo | null, now = new Date()): string {
  const status = err.payload?.type === 'http' ? String(err.payload.status) : null;
  const body = [`code: ${err.code}`, ...(status ? [`status: ${status}`] : []), `stage: ${err.stage ?? '-'}`, `message: ${err.message}`];
  return buildReport('error', info, body, now);
}

export function reportHasPath(err: AppError): boolean {
  return err.payload?.type === 'path' || /[\\/]/.test(err.message);
}

/**
 * 사용자 제스처(버튼 클릭) 안에서 부른다. 복사에 성공하면 `true`: 성공 피드백은 누른 단추의 라벨 전환이고 토스트는 없다
 * (DC-16, `copyFeedback.svelte.ts`). 경로가 들어 있다는 경고(`toast.reportHasPath`)는 성공 피드백과 다른 사건이라 토스트로 남는다(DC-F3.2).
 * 실패하면 `toast.copyFailed.report`(danger, 대상 종류별 키 DC-62)를 띄우고 `false`
 */
export async function copyReport(err: AppError, info: AppInfo | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(buildErrorReport(err, info));
  } catch {
    toasts.push(t('toast.copyFailed.report'), 'danger');
    return false;
  }
  if (reportHasPath(err)) toasts.push(t('toast.reportHasPath'), 'info');
  return true;
}

// ── 진단 본문(`kind: about`, DC-F3.1·F3.4·F3.7·F3.10) ──────────────────────────────────────────
// 허용 목록 방식: 아래 줄만 담고 목록 밖 값은 한 줄도 나오지 않는다(R1). 경로·주소·제목·로그인 상태·로그는 없다.

/** 설정 키 하나의 진단 분류(R2·R3): 값이 bool·enum·숫자면 allow, 경로·주소·제목·자유 글은 deny, 자유 글의 기본 여부만 derived */
export type SettingsReportClass = 'allow' | 'deny' | 'derived';
export type SettingsReportTable = Record<keyof SettingsDto, SettingsReportClass>;

/**
 * R2 분류 표. `SettingsDto`에 키가 늘면 여기서 tsc가 실패한다(분류 없이 진단에 들어가거나 빠지는 키가 없게).
 * 순서는 본문 `settings:` 아래 줄 순서다. 새 설정을 더하는 PR이 같은 PR에서 분류를 더한다(features.md F3 (5)).
 */
export const SETTINGS_REPORT_CLASS = {
  downloadFolder: 'derived',
  effectiveDownloadFolder: 'deny',
  // 쿠키 사용 스위치는 공개 약속("로그인 정보가 들어가지 않아요")과 글자가 부딪혀 뺀다(DC-F3.1)
  useNaverCookies: 'deny',
  naverCookiesSaved: 'deny',
  lastQualityLabel: 'deny',
  lastUrl: 'deny',
  recentVods: 'deny',
  segmentConcurrency: 'allow',
  maxParallelDownloads: 'allow',
  autoResumeInterrupted: 'allow',
  importedFrom: 'deny',
  textScale: 'allow',
  theme: 'allow',
  keepAwake: 'allow',
  embedMetadata: 'allow',
  saveChat: 'allow',
  chatSubtitle: 'allow',
  fileNameTemplate: 'derived',
  totalRateLimit: 'allow',
  jobRateLimit: 'allow',
  notifyCompleted: 'allow',
  notifyProblems: 'allow',
  askDownloadFolder: 'allow',
  // 묻기 창에서 고른 폴더 경로는 싣지 않는다(DC-F5.9)
  lastAskFolder: 'deny',
  // 시간대별 속도 제한은 켬 여부·시간대 안 값만 싣고 시작·끝 시각은 뺀다(DC-F7.14·F3.10)
  rateWindow: 'derived',
  guide: 'allow',
  guideTipSeen: 'allow',
} as const satisfies SettingsReportTable;

type KeysOf<C extends SettingsReportClass> = {
  [K in keyof SettingsDto]: (typeof SETTINGS_REPORT_CLASS)[K] extends C ? K : never;
}[keyof SettingsDto];
type AllowKey = KeysOf<'allow'>;
type DerivedKey = KeysOf<'derived'>;

/** allow 키의 값은 bool·숫자·enum(문자열 리터럴 합)만이어야 한다. 자유 글(`string`)·배열·객체면 그 키 이름이 남는다 */
type NotScalar<K extends keyof SettingsDto> =
  Exclude<SettingsDto[K], null> extends boolean | number | string ? (string extends Exclude<SettingsDto[K], null> ? K : never) : K;
// allow로 분류한 키에 자유 글·목록이 섞이면 아래 줄이 tsc에서 실패한다(R3)
const allowIsScalar: [{ [K in AllowKey]: NotScalar<K> }[AllowKey]] extends [never] ? true : false = true;
void allowIsScalar;

/**
 * derived 키는 값 대신 값에서 꺼낸 것만 낸다. 자유 글 둘은 기본인지 여부(`default`/`custom`, null이면 기본, DTO 정의),
 * 시간대(`rateWindow`)는 `<켬 on/off>, totalRateLimit <값|none>`이다(시각 `start`·`end`는 싣지 않는다, DC-F7.14)
 */
const DERIVED: { [K in DerivedKey]: (v: SettingsDto[K]) => string } = {
  downloadFolder: (v) => (v === null ? 'default' : 'custom'),
  fileNameTemplate: (v) => (v === null ? 'default' : 'custom'),
  rateWindow: (v) => `${onOff(v.enabled)}, totalRateLimit ${settingValue(v.totalRateLimit)}`,
};

/** 작업 상태 순서(작업 줄은 이 순서로 0이 아닌 상태만, R5). `JobStatus`가 늘면 tsc가 실패한다 */
const JOB_STATUS_ORDER: Record<JobStatus, true> = {
  queued: true,
  running: true,
  pausing: true,
  paused: true,
  interrupted: true,
  completed: true,
  skipped: true,
  failed: true,
};

// ── 크래시 줄(DC-F1.6·F1.12, F1-M3) ─────────────────────────────────────────────────────────
// 필드 이름은 셸 크래시 기록(`crash_record.json`, 앱 설계 구현 중 변경 704)과 같다: `exit`(종류),
// `panickedAt`(패닉 시각) 또는 `detectedAt`(`unknown`은 끝난 시각을 몰라 다음 실행이 감지한 시각, 사양 보충 S-12),
// `location`(정규화한 패닉 위치). payload·로그·덤프·실행 ID는 싣지 않는다.

/** 크래시 기록 중 보고에 싣는 필드. 시각은 unix 초(셸 기록과 같다). `AppInfo.crashNotice.crash`(셸 `CrashExitDto`) 그대로다 */
export type CrashReportInput = CrashExitDto;

/**
 * 셸 `normalize_panic_location`(crates/shell/src/crash.rs)이 내는 값 + `:<줄>`의 모양(DC-F1.6).
 * 작업 공간 상대·registry `<crate>-<ver>/src/…`·`library/…`·`external`만 받는다. 절대 경로·드라이브 문자·`\`는 맞지 않는다.
 * 이 정규식이 `kind: about`의 R4 예외(위치 줄만 `/` 허용)를 대신 검사한다(DC-F3.4).
 */
export const CRASH_LOCATION_RE =
  /^(?:external|(?:crates|app\/src-tauri|library|[A-Za-z0-9_-]+-\d[A-Za-z0-9.+-]*\/src)(?:\/[A-Za-z0-9_.+-]+)+\.rs):\d+$/;

/** 위치 값 한 칸. 모양이 어긋나거나 `.`·`..` 마디가 있으면 `unknown`(바깥 경로가 새지 않게), 패닉인데 위치가 없으면 `unknown` */
function crashLocation(loc: string | null): string {
  if (loc === null || !CRASH_LOCATION_RE.test(loc)) return UNKNOWN;
  return loc.split(/[/:]/).some((seg) => seg === '.' || seg === '..') ? UNKNOWN : loc;
}

/** unix 초 → ISO 시각. 범위 밖·숫자가 아니면 `unknown` */
function isoFromSecs(secs: number): string {
  const d = new Date(secs * 1000);
  return Number.isFinite(secs) && secs >= 0 && !Number.isNaN(d.getTime()) ? d.toISOString() : UNKNOWN;
}

/**
 * 크래시 줄 세 줄(줄 수는 종류와 무관하게 상수, M-9): `exit` → 시각 → `location`(늘 마지막).
 * `unknown` 종류는 패닉이 없어 위치가 `none`이다.
 */
function crashLines(c: CrashReportInput): string[] {
  if (c.exit === 'panic') return ['exit: panic', `panickedAt: ${isoFromSecs(c.panickedAt)}`, `location: ${crashLocation(c.location)}`];
  return ['exit: unknown', `detectedAt: ${isoFromSecs(c.detectedAt)}`, 'location: none'];
}

/** 크래시 줄 수(M-9의 k). 진단 본문은 기록이 있으면 없을 때보다 정확히 이만큼 길다 */
export const CRASH_LINE_COUNT = 3;

/**
 * 비정상 종료 안내(B6)의 "보고용 정보 복사"(`kind: crash`): 환경 줄 + 크래시 줄 + 시각(DC-F1.6 "기존 앱 보고 + 크래시 필드").
 * 값이 모두 허용 목록 모양이라 R4 가리기를 거치지 않는다(위치는 `CRASH_LOCATION_RE`가 대신 거른다).
 */
export function buildCrashReport(crash: CrashReportInput, info: AppInfo | null, now = new Date()): string {
  return buildReport('crash', info, crashLines(crash), now);
}

/** B6 [문제 보고용 정보 복사]. 성공하면 `true`(라벨 전환, 토스트 없음, DC-F1.7), 실패하면 `toast.copyFailed.report`(danger, DC-62)와 `false` */
export async function copyCrashReport(crash: CrashReportInput, info: AppInfo | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(buildCrashReport(crash, info));
    return true;
  } catch {
    toasts.push(t('toast.copyFailed.report'), 'danger');
    return false;
  }
}

/** 진단 본문이 읽는 값. 모두 이미 가진 앱 정보·스토어 값이다(네트워크·command 없음, DC-F3.3 R13) */
export interface AboutReportInput {
  info: AppInfo | null;
  settings: SettingsDto | null;
  /** 업데이트 확인 상태와 찾은 새 버전 */
  update: { check: CheckState; available: UpdateInfoDto | null };
  /** 웹뷰 기능 탐지에서 모자란 기능 이름. 탐지 전이면 null */
  engineMissing: readonly string[] | null;
  /** 잠자기 방지를 실제로 얻었는가(설정값은 `settings.keepAwake`) */
  keepAwakeHeld: boolean;
  /** 작업 목록(상태만 읽는다). 아직 못 받았으면 null */
  jobs: readonly Pick<JobDto, 'status'>[] | null;
  /** 남아 있는 크래시 기록(7일, 확인과 무관). 없으면 null이고 크래시 줄도 없다(F1 빈 상태, DC-F1.4·F3.4) */
  crash: CrashReportInput | null;
}

/** R4(`/`·`\`·`://`·`@` 금지)·R15(한글 없음): 진단 본문의 값은 ASCII 인쇄 문자이고 위 글자가 없다. 어기는 값은 `unknown`으로 바꾼다 */
const ABOUT_UNSAFE = /[/\\@]|[^\x20-\x7e]/;

/** `kind: about` 본문 줄의 값 하나를 R4·R15에 맞춘다 */
function aboutSafe(line: string): string {
  const i = line.indexOf(': ');
  if (i < 0) return line;
  return ABOUT_UNSAFE.test(line.slice(i + 2)) ? `${line.slice(0, i)}: ${UNKNOWN}` : line;
}

function onOff(v: boolean): string {
  return v ? 'on' : 'off';
}

/** allow 설정 값 한 칸: bool은 on/off, 숫자는 그대로, 없음(null)은 none */
function settingValue(v: boolean | number | string | null): string {
  if (v === null) return 'none';
  if (typeof v === 'boolean') return onOff(v);
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : UNKNOWN;
  return v;
}

/**
 * 찾은 버전이 있으면 `available <버전>`이 먼저다. 시작 때 자동 확인은 `available`만 채우고 `check`는
 * `idle`로 두므로(`UpdateStore.sync`·`update-available`) `check`만 보면 배너가 떠 있어도 `idle`이 된다.
 * 설정의 확인이 진행 중(`checking`)이어도 앞서 찾은 버전을 싣는다. `failed`는 확인 실패라 상태 이름이 먼저다.
 */
function updateValue(u: AboutReportInput['update']): string {
  const showVersion = u.available && (u.check === 'idle' || u.check === 'checking' || u.check === 'available');
  return showVersion && u.available ? `available ${u.available.version}` : u.check;
}

function jobsValue(jobs: AboutReportInput['jobs']): string {
  if (!jobs) return UNKNOWN;
  const counts = new Map<JobStatus, number>();
  for (const j of jobs) counts.set(j.status, (counts.get(j.status) ?? 0) + 1);
  const parts = (Object.keys(JOB_STATUS_ORDER) as JobStatus[]).filter((s) => counts.has(s)).map((s) => `${s} ${counts.get(s)}`);
  return parts.length > 0 ? parts.join(', ') : 'none';
}

/** `settings:` 머리 아래 키마다 들여쓴 한 줄(R14 셋째 꼴). 설정을 못 읽었으면 값만 `unknown`이고 줄 수는 같다(R16) */
function settingsLines(s: SettingsDto | null): string[] {
  const out: string[] = [];
  for (const key of Object.keys(SETTINGS_REPORT_CLASS) as (keyof SettingsDto)[]) {
    const cls: SettingsReportClass = SETTINGS_REPORT_CLASS[key];
    if (cls === 'deny') continue;
    let value: string;
    if (!s) value = UNKNOWN;
    else if (cls === 'derived') value = (DERIVED[key as DerivedKey] as (v: unknown) => string)(s[key]);
    else value = settingValue(s[key as AllowKey]);
    out.push(`  ${key}: ${value}`);
  }
  return out;
}

/** 진단 줄(종류별 줄 자리). 크래시 줄은 `buildAboutReport`가 이 뒤에 붙인다 */
function aboutLines(input: AboutReportInput): string[] {
  const s = input.settings;
  return [
    `update: ${updateValue(input.update)}`,
    `engine: ${input.engineMissing === null ? UNKNOWN : input.engineMissing.length === 0 ? 'ok' : input.engineMissing.join(', ')}`,
    `keepAwake: ${s ? onOff(s.keepAwake) : UNKNOWN}, acquired ${input.keepAwakeHeld ? 'yes' : 'no'}`,
    `jobs: ${jobsValue(input.jobs)}`,
    'settings:',
    ...settingsLines(s),
  ];
}

/**
 * 설정 > 정보의 "문제 보고용 정보 복사"(`kind: about`). 환경 줄 + 진단 줄 + 시각.
 * 경로는 넣지 않는다(사용자 이름이 들어갈 수 있다). 값이 R4·R15를 어기면 그 값만 `unknown`이다.
 * 크래시 기록이 있으면 진단 줄 뒤에 크래시 줄 `CRASH_LINE_COUNT`개가 붙는다(M-9). 그 위치 줄만 R4 예외라
 * `aboutSafe`를 거치지 않고 `CRASH_LOCATION_RE`로 걸러진다(DC-F3.4).
 */
export function buildAboutReport(input: AboutReportInput, now = new Date()): string {
  const crash = input.crash ? crashLines(input.crash) : [];
  const lines = buildReport('about', input.info, [...aboutLines(input), ...crash], now).split('\n');
  // 위치 줄은 크래시 줄의 마지막, 곧 `time` 바로 앞이다
  const locationAt = crash.length > 0 ? lines.length - 2 : -1;
  return lines.map((l, i) => (i === locationAt ? l : aboutSafe(l))).join('\n');
}

/**
 * 빌더 출력의 마지막 `time` 줄만 `now`로 바꾼다: `stampReportTime(buildAboutReport(x, a), b) === buildAboutReport(x, b)`.
 * 미리 보기 블록이 시각을 고정한 본문으로 바뀜을 가린 뒤 시각만 찍는 데 쓴다(F3-M4 리뷰 D1)
 */
export function stampReportTime(report: string, now: Date): string {
  const at = report.lastIndexOf('\ntime: ');
  return `${report.slice(0, at)}\ntime: ${now.toISOString()}`;
}

/** 복사에 성공하면 `true`(성공 피드백은 단추 라벨 전환, 토스트 없음). 실패하면 `toast.copyFailed.about`(danger, DC-62)와 `false` */
export async function copyAboutReport(input: AboutReportInput): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(buildAboutReport(input));
    return true;
  } catch {
    toasts.push(t('toast.copyFailed.about'), 'danger');
    return false;
  }
}
