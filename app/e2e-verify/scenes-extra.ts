// 검증 하네스가 더하는 장면. 커밋 장면 데이터(e2e/screens-data.ts SCREENS)에 없는 상태를 1단계 결함이 요구하는 만큼만 더한다.
// 데이터는 모두 합성(src/test/fixtures·jobFixtures, 실제 채널·영상 값 아님). 1단계 보충 장면(e2e-capture/scenes.ts·extra-scenes.ts)의
// 강제 방법을 옮겼다(그 도구는 커밋하지 않으므로 import하지 않고 이 파일에 둔다). 장면마다 어느 결함을 위한 것인지 `ref`에 적는다.
//
// 갤러리(gallery.html): 넣는다. 근거 — 1단계 결함 8개(DF-77·78·79·81·82·83·84·85)가 갤러리에서만 재현됐고, 갤러리는 앱과 같은
// ui/ 컴포넌트를 상태 매트릭스로 그린 것이라(Gallery.svelte 머리 주석) 컴포넌트 상태 구별·비텍스트 대비를 한 화면에서 모두 잴 수 있다.
// 갤러리 고유 배치(g-*, 섹션 제목·견본 틀)는 앱 화면이 아니므로 rules.ts 허용 목록에서 갤러리 장면만 좁게 거른다.
import type { Locator, Page } from '@playwright/test';
import type { AppError, AuthStatusDto, CrashNoticeDto, EditorsDto, ErrorCode, JobDto, Os, ResolvedDto, UpdateInfoDto } from '../src/lib/bindings';
import { liveResolved, resolved, vodResolved } from '../src/test/fixtures';
import { job, liveProg, MY_CHANNEL_ID, OTHER_CHANNEL_ID, prog, SAME_PREFIX_TITLES } from '../src/test/jobFixtures';
import { CHECK_DEBOUNCE_MS, t } from '../e2e/copy';
import type { App } from '../e2e/fixtures';
import type { Scenario } from '../e2e/mock/backend';
import { zoomEditor, type Env } from '../e2e/screens-data';
import { jobRowName } from '../src/test/jobRow';
import type { Hook } from './ipc-hook';
import { CLOCK_START_MS, CLOCK_YEAR_END_MS, TIMED_TITLE } from './flows';

export interface VScene {
  id: string;
  slug: string;
  /** 이 장면이 필요한 1단계 결함 */
  ref: string;
  os?: Os;
  /** 앱(/) 대신 열 주소(갤러리). 있으면 가짜 백엔드를 싣지 않는다 */
  url?: string;
  hook?: Hook;
  scenario(env: Env, now: number): Scenario;
  drive?(app: App, env: Env): Promise<void>;
  ready?(page: Page): Locator;
  settle?(page: Page, env: Env): Promise<void>;
  toastAction?(app: App): Promise<void>;
  /** 장면이 준비된 뒤 놓을 붙든 command(hook.hold). 놓기 전후 행을 비교한다(layout/load-shift, UI 개편 M4) */
  release?: string[];
  /** 장면 내내 한 번도 붙으면 안 되는 설정 행 라벨(layout/os-row) */
  neverRows?: string[];
  /**
   * 상태 칸 밀림(layout/shift-slot, UI 개편 M6 T29.1): 장면이 준비된 뒤 `slot` 다음 첫 요소를 재고 `act`(불러오기 시작) 뒤 `ready`까지
   * 기다려 다시 잰다. 정적 점검은 그 뒤 상태(불러오는 중)에서 돈다
   */
  shift?: { slot: string; act(app: App, env: Env): Promise<void>; ready(page: Page): Locator };
  /** 앱을 열기 전에 건다(addInitScript, UI 개편 M14: 엔진 프로브 흉내) */
  init?(page: Page): Promise<void>;
  /**
   * 장면의 핵심 요소. 긴 화면 가운데에 있어 맨 위·맨 아래 캡처에 안 찍히는 장면(검증 v2 visual3-4)은 이것을 화면 안으로 스크롤해
   * 따로 한 장(`<조건>__<slug>__core.png`) 찍는다. 스크롤은 찍은 뒤 되돌린다
   */
  core?(page: Page): Locator;
}

const SIGNED_IN: AuthStatusDto = {
  state: 'signedIn',
  channelId: MY_CHANNEL_ID,
  channelName: '테스트 채널',
  reason: null,
  pending: null,
  offline: null,
  verifiedAt: 1_767_322_800,
  canReconnect: false,
  isAdmin: false,
  delegatedChannels: [],
  delegationsCheckedAt: null,
};
const EDITOR_ID = '000000000000000000000000000000b2';
const R = resolved();
/** DC-42 장면: 길이가 소수(11565.4초 = 3:12:45.4)라 끝을 비우면 요청 끝이 올림(3:12:46)이다 */
const CEIL = resolved({ meta: { ...R.meta, durationSecs: 11565.4 } });
const VOD = vodResolved();
const OWN_UNKNOWN = vodResolved({ ownership: 'unknown' });
const LIVE = liveResolved();
const RESOLVE_ERR_URL = 'https://chzzk.naver.com/video/5555555';
const appError = (code: ErrorCode, over: Partial<AppError> = {}): AppError => ({ code, message: `합성 오류 ${code}`, stage: null, resumable: false, payload: null, ...over });

const btn = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const loadCard = async (app: App, url: string) => {
  await app.page.getByLabel(t('url.label')).fill(url);
  await btn(app.page, t('common.load')).click();
};
const editorDialog = (page: Page) => page.getByRole('dialog', { name: t('rangeEditor.title') });
const openEditor = async (app: App, env: Env, url: string) => {
  await loadCard(app, url);
  await env.tick?.(CHECK_DEBOUNCE_MS + 50);
  await btn(app.page, t('range.edit.label')).click();
  await editorDialog(app.page).waitFor();
};
const openSettings = async (app: App) => {
  await btn(app.page, t('header.settings')).click();
  await app.page.getByRole('heading', { name: t('header.settings'), level: 1 }).waitFor();
};
const openMenu = async (app: App, title: string) => {
  await btn(app.page, t('a11y.more', { title })).click();
  await app.page.getByRole('menu').waitFor();
};
const fixClipboard = (app: App, ok: boolean) =>
  app.page.evaluate((good) => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => (good ? Promise.resolve() : Promise.reject(new Error('합성 거부'))) } });
  }, ok);
const toast = (p: Page) => p.locator('.notice-toast');
/** 동의 전 패닉 기록(B6 배너 [검토…] → D10 이번 건 판) */
const d10Panic = (now: number): CrashNoticeDto => ({
  crash: { exit: 'panic', panickedAt: now - 3600, location: 'crates/shell/src/app.rs:42' },
  acknowledged: false,
  send: 'pending',
  autoEligible: true,
});
const done = (id: number, title: string): JobDto => job(id, { title, status: 'completed', finalBytes: 3_000_000_000, finishedAt: 1_767_322_000 + id });

/**
 * 입력칸에 사용자처럼 포커스를 준다(Tab·클릭과 같은 브라우저 포커스 스크롤: `.main`의 scroll-padding을 지킨다).
 * Playwright `fill`만 쓰면 그 자체의 스크롤(프로토콜 scrollIntoViewIfNeeded)이 scroll-padding을 보지 않아, 칸이 고정 바닥 줄 밑에
 * 걸치고 카드 머리 ✕가 주소 줄 밑에 몇 px만 남는 사용자에게 없는 자리에서 멈췄다(M7 리뷰 D1·D7, 탐침 기록은 app.md 구현 중 변경 158).
 * 포커스로 이미 보이면 뒤의 `fill`은 스크롤하지 않는다
 */
async function focusLikeKeyboard(field: Locator) {
  // 키보드 입력 방식으로 둔다(브라우저가 포커스를 :focus-visible로 그리고, 앱의 키보드 포커스 처리가 돈다, MG1). Shift는 아무 동작도 하지 않는다
  await field.page().keyboard.press('Shift');
  await field.evaluate((el) => (el as HTMLElement).focus());
}

/** 라디오를 키보드처럼 고른다: focus()로 scroll-padding을 지켜 스크롤한 뒤 Space */
async function selectRadioLikeKeyboard(app: App, name: string) {
  const radio = app.page.locator('.video-card').getByRole('radio', { name });
  await focusLikeKeyboard(radio);
  await app.page.keyboard.press('Space');
}

/** 파일 이름 규칙 칸에 키보드처럼 포커스를 주고 값을 바꾼다(UI 개편 M19a) */
async function typeTemplate(app: App, value: string) {
  const field = app.page.getByRole('textbox', { name: t('settings.fileNameTemplate') });
  await focusLikeKeyboard(field);
  await field.fill(value);
}
/** 파일 이름 규칙 [저장]을 키보드로 누른다(입력칸 → Tab → Enter: Playwright click 스크롤이 scroll-padding을 무시하지 않게) */
async function saveTemplate(app: App) {
  const save = app.page.locator('[data-template-row]').getByRole('button', { name: t('common.save'), exact: true });
  await save.waitFor();
  await focusLikeKeyboard(save);
  await app.page.keyboard.press('Enter');
}
// 가짜 채널 ID(32자리 hex 리터럴은 공개 누출 검사 hex-id에 걸려 실행 때 만든다)
const DELEGATED_ID = '0'.repeat(30) + 'd1';
/** 계정 절 편집자 장면(UI 개편 M19a T78.8): 편집자 목록 상태를 바꿔 계정 단추로 계정 절에 들어간다 */
function editorsScene(
  slug: string,
  id: string,
  editors: (now: number) => Partial<EditorsDto>,
  ready: (p: Page) => Locator,
  auth: AuthStatusDto = SIGNED_IN,
): VScene {
  return {
    id,
    slug,
    ref: 'DC-78',
    scenario: (_e, now) => ({ auth, editors: { editors: [], delegatedChannels: [], pendingInviteUntil: null, editorsMax: 10, delegationsMax: 20, ...editors(now) } }),
    drive: async (app) => {
      // 계정 단추는 메뉴다(app.md 구현 중 변경 960): ⚙로 설정에 들어가 계정 절로 스크롤한다
      await app.page.getByRole('banner').getByRole('button', { name: t('header.settings') }).click();
      await app.page.getByRole('heading', { name: t('settings.account'), level: 2 }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    },
    ready,
  };
}

/** 카드 불러오기 장면(1단계 cardScene과 같은 강제) */
const cardScene = (slug: string, id: string, ref: string, r: ResolvedDto, extra: Partial<Scenario> = {}, os?: Os, after?: (app: App, env: Env) => Promise<void>, readyFor?: string): VScene => ({
  id,
  slug,
  ref,
  os,
  scenario: () => ({ auth: SIGNED_IN, resolve: { [r.url]: r }, ...extra }),
  drive: async (app, env) => {
    await loadCard(app, r.url);
    await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    await after?.(app, env);
  },
  // 막힌 이유가 이어질 때까지(디바운스 뒤 파일 확인 → [받기]의 aria-describedby). 없으면 카드만
  ready: (p) => (readyFor ? p.locator(`[aria-describedby="${readyFor}"]`) : p.getByRole('region', { name: r.meta.title })),
});

/** 카드를 불러와 검사가 끝나 [받기]가 열리면 Mod+Enter(Linux Ctrl)로 받는다(키보드 조작이라 돌아온 포커스의 링이 보인다, f5) */
const submitCardByKey = async (app: App, env: Env, url: string) => {
  await loadCard(app, url);
  await env.tick?.(CHECK_DEBOUNCE_MS + 50);
  await btn(app.page, t('card.download')).and(app.page.locator(':not([aria-disabled="true"])')).waitFor();
  await app.page.keyboard.press('Control+Enter');
};

/** 로그인 화면 장면(UI 개편 M11 DC-82·DC-84). 잠긴 상태라 홈 대신 로그인 패널이 준비 표지다 */
const LOGIN_EMPTY: Omit<AuthStatusDto, 'state'> = { channelId: null, channelName: null, reason: null, pending: null, offline: null, verifiedAt: null, canReconnect: false, isAdmin: false, delegatedChannels: [], delegationsCheckedAt: null };
const loginAuth = (o: Partial<AuthStatusDto> & Pick<AuthStatusDto, 'state'>): AuthStatusDto => ({ ...LOGIN_EMPTY, ...o });
const loginScene = (slug: string, id: string, ref: string, a: AuthStatusDto, title: string, extra: Partial<VScene> = {}): VScene => ({
  id,
  slug,
  ref,
  scenario: () => ({ auth: a }),
  ready: (p) => p.getByRole('heading', { name: title, level: 2 }),
  ...extra,
});

// ── 홈 입력(UI 개편 M6, DC-29·DC-30·DC-31) ──
const SLOW_URL = 'https://chzzk.naver.com/video/7777777';
const CLIP_URL = 'https://chzzk.naver.com/video/9999999';
const RECENT_ROWS = [
  { url: 'https://chzzk.naver.com/video/1111111', title: SAME_PREFIX_TITLES[0], kind: 'rewind' as const, date: '2026-10-03 21:00:00' },
  { url: 'https://chzzk.naver.com/video/2222222', title: SAME_PREFIX_TITLES[1], kind: 'vod' as const, date: '2026-10-02 20:00:00' },
  { url: 'https://chzzk.naver.com/clips/3333333', title: '짧은 클립', kind: 'clip' as const, date: null },
  { url: 'https://chzzk.naver.com/video/4444444', title: '옛 항목(종류 없음)', kind: null, date: null },
];
const STATUS_SLOT = '.status-slot';
const startSlow = {
  slot: STATUS_SLOT,
  act: async (app: App) => {
    await app.page.getByLabel(t('url.label')).fill(SLOW_URL);
    await btn(app.page, t('common.load')).click();
  },
  ready: (p: Page) => p.locator('#url-status').filter({ hasText: t('resolve.loading') }),
};

// ── UI 개편 M17h 목록 장면 재료(1단계 e2e-capture/scenes.ts와 같은 합성 값) ──
const ALL_CODES: ErrorCode[] = [
  'invalidUrl', 'api', 'http', 'authRequired', 'noPlayback', 'notLive', 'nothingRecorded', 'encrypted', 'noQualities', 'qualityNotFound',
  'playbackChanged', 'sourceChanged', 'rangeOutOfBounds', 'refreshExhausted', 'unsupported', 'parse', 'lengthMismatch', 'network', 'diskFull',
  'fileTooLarge', 'fileLocked', 'partialRecording', 'io', 'settings', 'cancelled', 'jobNotFound', 'duplicateOutput', 'invalidInput', 'fileMissing',
  'notLoggedIn', 'notOwnContent', 'ownershipUnknown', 'internal',
];
const JOB_CODES = ALL_CODES.filter((c) => c !== 'network' && c !== 'diskFull');
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const failedJob = (id: number, code: ErrorCode, over: Partial<JobDto> = {}) =>
  job(id, { title: `실패한 영상 ${code}`, status: 'failed', error: appError(code, { resumable: true }), partialBytes: 1_000_000, finishedAt: 1_767_322_000, ...over });
const liveJob = (id: number, over: Partial<JobDto> = {}) => job(id, { title: `녹화 ${id}`, kind: 'live', playbackKind: 'live', url: `https://chzzk.naver.com/live/${'0'.repeat(31)}${id}`, ...over });
const LONG_TITLE_1 = '아주 긴 제목 - 금요 저녁 방송 신작 게임 첫 플레이 전체 다시보기 모음 오프닝부터 엔딩까지 쉬지 않고 달린 날의 기록 (2부)';
const LONG_TITLE = `${LONG_TITLE_1} · ${LONG_TITLE_1}`;

/** f5 묻기 창이 돌려줄 합성 폴더(기본 저장 폴더 /e2e/videos와 다르다) */
const ASK_FOLDER = '/e2e/외장 디스크/다른 폴더';

const DUP: Partial<Scenario> = { jobs: [job(1, { title: R.meta.title, status: 'queued', output: `/e2e/videos/${R.suggestedFileName}.mp4` })] };


const AVAILABLE: UpdateInfoDto = { version: '9.9.9', current: '0.0.0-e2e', notes: null, pubDate: null };
/** 엔진 오래됨 장면(UI 개편 M14 DC-66): oklch 프로브를 거짓으로 만들어 배너를 띄운다(1단계 캡처 장면과 같은 방법) */
const engineScene = (os: Os): VScene => ({
  id: `웹 구성요소(엔진) 오래됨 경고(${os})`,
  slug: `x-engine-old-${os}`,
  ref: 'DC-66',
  os,
  scenario: () => ({ auth: SIGNED_IN }),
  init: async (page) => {
    await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS);
      CSS.supports = ((a: string, b?: string) => (String(b ?? a).includes('oklch') ? false : b === undefined ? supports(a) : supports(a, b))) as typeof CSS.supports;
    });
  },
  ready: (p) => p.locator('[data-banner-slot]').getByText(t('engine.old.title')),
});

export const EXTRA_SCENES: VScene[] = [
  // ── DF-07(720에서 받기가 막힌 이유가 바닥 고정 줄 아래로 숨음)·DF-13(macOS ⌘⏎ 배지) ──
  cardScene('x-card-dup-job', '카드(충돌: 이미 목록에 있음)', 'DF-07', R, DUP, undefined, undefined, 'card-footer-reason'),
  cardScene('x-card-dup-job-macos', '카드(충돌: 이미 목록에 있음, macOS 표기)', 'DF-13', R, DUP, 'macos', undefined, 'card-footer-reason'),
  cardScene('x-card-name-empty', '카드(이름 비움 → [받기] 막힘)', 'DF-07', R, {}, undefined, async (app, env) => {
    await focusLikeKeyboard(app.page.getByRole('textbox', { name: t('filename.label') }));
    await app.page.getByRole('textbox', { name: t('filename.label') }).fill('');
    await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    // 이름 검사(디바운스)가 끝나 [받기]가 막힐 때까지
    await app.page.getByRole('region', { name: R.meta.title }).locator('[aria-disabled="true"], button:disabled').first().waitFor();
  }),
  cardScene('x-card-partial-recording-nofree', '카드(충돌: 받다 만 녹화, 번호 이름 없음)', 'DF-07', LIVE, {
    outputs: { [LIVE.suggestedFileName]: { partial: { bytes: 1_288_490_189, sameJob: false, recording: true }, freeFileName: null } },
  }, undefined, undefined, 'card-footer-reason'),
  // ── DF-05(고대비 펼침 이중선) ──
  cardScene('x-card-watch-denied', '카드(미리보기 거부 + 펼침)', 'DF-05', VOD, { watch: 'denied' }, undefined, async (app) => {
    await app.page.getByRole('button', { name: t('watch.start.label') }).click();
  }),
  {
    id: '홈(불러오기 실패, 자세히 펼침)',
    slug: 'x-resolve-error-details-open',
    ref: 'DF-05',
    scenario: () => ({ resolve: { [RESOLVE_ERR_URL]: { error: appError('api', { payload: { type: 'api', code: 9999, apiMessage: '합성 응답 메시지' } }) } } }),
    drive: async (app) => {
      await loadCard(app, RESOLVE_ERR_URL);
      await app.page.getByText(t('common.details'), { exact: true }).first().click({ timeout: 5000 });
    },
  },
  // ── DF-04(고대비 오류 칸 = 보통 칸) ──
  {
    id: '홈(불러오기 실패 authRequired, 주소 칸 오류)',
    slug: 'x-resolve-error-auth',
    ref: 'DF-04',
    scenario: () => ({ resolve: { [RESOLVE_ERR_URL]: { error: appError('authRequired') } }, settings: { useNaverCookies: false, naverCookiesSaved: false } }),
    drive: (app) => loadCard(app, RESOLVE_ERR_URL),
  },
  {
    id: '홈(주소 형식 오류)',
    slug: 'x-home-url-invalid',
    ref: 'DF-04',
    scenario: () => ({}),
    drive: async (app) => {
      await app.page.getByLabel(t('url.label')).fill('주소 아님');
      await btn(app.page, t('common.load')).click();
    },
    ready: (p) => p.locator('[aria-invalid="true"]'),
  },
  {
    id: '구간 편집(적용 오류: 형식)',
    slug: 'x-editor-error-format',
    ref: 'DF-04',
    scenario: () => ({ resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openEditor(app, env, R.url);
      await app.page.getByRole('textbox', { name: t('range.start') }).fill('열시');
      await app.page.getByRole('button', { name: new RegExp(t('rangeEditor.apply.label')) }).click();
    },
    ready: (p) => p.locator('[aria-invalid="true"]'),
  },
  // ── DF-20(720 편집기 미리보기 거부 알림이 영상 자리 안에서 잘림) ──
  {
    id: '구간 편집(미리보기 거부)',
    slug: 'x-editor-watch-denied',
    ref: 'DF-20',
    scenario: () => ({ resolve: { [R.url]: R }, watch: 'denied' }),
    drive: async (app, env) => {
      await openEditor(app, env, R.url);
      await editorDialog(app.page).locator('.stage').getByRole('button', { name: t('watch.start.label') }).click();
    },
    ready: (p) => editorDialog(p).locator('.stage [role="alert"], .stage .notice').first(),
  },
  // ── DF-32(720 막힌 작업 이유 문장 말줄임) ──
  {
    id: '목록(다른 채널 작업 실패)',
    slug: 'x-jobs-other-channel-failed',
    ref: 'DF-32',
    scenario: () => ({
      auth: SIGNED_IN,
      jobs: [job(1, { title: '실패한 영상 network', status: 'failed', error: appError('network', { resumable: true }), partialBytes: 1_000_000, finishedAt: 1_767_322_000, channelId: OTHER_CHANNEL_ID, channelName: '다른 채널' })],
    }),
    ready: (p) => p.getByRole('article', { name: /실패한 영상 network/ }),
  },
  // ── UI 개편 M8b(DC-55 (2) 재시작 경우): 앱을 다시 연 뒤 진행률 없이 받은 양·총량만 있는 실패·일시정지·중단 행의 막대,
  // 총량을 모르는 행(막대 없음). 강제 색 채움 대비(nontext/progress-fill)가 이 막대를 잰다 ──
  {
    id: '목록(다시 연 뒤 멈춘 행의 받은 만큼 막대)',
    slug: 'x-jobs-restart-bars',
    ref: 'DC-55',
    scenario: () => {
      const GiB = 1_073_741_824;
      return {
        auth: SIGNED_IN,
        jobs: [
          job(1, { title: '다시 연 뒤 실패한 영상', status: 'failed', error: appError('network', { resumable: true }), progress: null, partialBytes: GiB, partialTotalBytes: 4 * GiB, finishedAt: 1_767_322_000 }),
          job(2, { title: '다시 연 뒤 일시정지한 영상', status: 'paused', progress: null, partialBytes: 3 * GiB, partialTotalBytes: 4 * GiB }),
          job(3, { title: '다시 연 뒤 중단된 영상', status: 'interrupted', progress: null, partialBytes: 2 * GiB, partialTotalBytes: 4 * GiB }),
          job(4, { title: '총량을 모르는 영상', status: 'interrupted', progress: null, partialBytes: GiB, partialTotalBytes: null }),
        ],
      };
    },
    ready: (p) => p.getByRole('article', { name: /다시 연 뒤 실패한 영상/ }).getByRole('progressbar'),
  },
  // ── DF-06(끌어 놓기 덮개가 헤더·빈 상태 문구와 겹침) ──
  {
    id: '홈(끌어 놓기 덮개)',
    slug: 'x-home-drop-overlay',
    ref: 'DF-06',
    scenario: () => ({}),
    drive: async (app) => {
      await app.page.evaluate(() => {
        const dt = new DataTransfer();
        dt.setData('text/uri-list', 'https://chzzk.naver.com/video/1234567');
        dt.setData('text/plain', 'https://chzzk.naver.com/video/1234567');
        window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
        window.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
      });
    },
    ready: (p) => p.getByText(t('url.dropHere')),
    // 등장 전환(--motion-fast 100ms)이 끝난 뒤 찍는다(DC-32 T32.11)
    settle: async (p) => {
      await p.waitForTimeout(120);
    },
  },
  // ── DF-41(토스트가 맨 아래 내용을 덮음) ──
  {
    id: '설정 편집자(빼기 [되돌리기] 토스트)',
    slug: 'x-settings-editors-remove-toast',
    ref: 'DF-41',
    scenario: (_e, now) => ({
      auth: SIGNED_IN,
      editors: { editors: [{ channelId: EDITOR_ID, channelName: '편집자 하나', since: now - 13 * 86400, status: 'active' }], delegatedChannels: [], pendingInviteUntil: null, editorsMax: 10, delegationsMax: 20 },
    }),
    drive: async (app) => {
      await openSettings(app);
      await btn(app.page, t('a11y.removeEditor', { name: '편집자 하나' })).click();
    },
    ready: (p) => toast(p).first(),
  },
  // ── DF-50(고대비 [값을 찾는 방법] 글자가 테두리에 닿음) ──
  {
    id: '설정 네이버 로그인 정보(쿠키 둘 다 필요)',
    slug: 'x-settings-cookie-both-required',
    ref: 'DF-50',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      await app.page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
      await app.page.getByLabel('NID_AUT', { exact: true }).fill('합성값');
      await app.page.getByRole('button', { name: t('common.save'), exact: true }).last().click();
    },
  },
  // ── DF-56·UI 개편 DC-79 T79.1(저장됨·꺼짐: 상태 글은 펼침 행 머리 한 곳, 스위치 옆 글자 없음, 입력칸 전폭) ──
  // 1단계 보충 장면 x-settings-cookie-saved-off를 옮겼다. DC-74 뒤 준비 조건은 계정 절의 쿠키 펼침 행을 펼친 것이다(탐침 rules.ts COOKIE_PROBE_SCENES)
  {
    id: '설정 네이버 로그인 정보(저장됨·꺼짐)',
    slug: 'x-settings-cookie-saved-off',
    ref: 'DF-56',
    scenario: () => ({ settings: { naverCookiesSaved: true, useNaverCookies: false } }),
    drive: async (app) => {
      await openSettings(app);
      await app.page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
    },
    ready: (p) => p.getByRole('switch', { name: t('settings.cookie.use') }),
  },
  // ── DF-X12·DC-24(설정 불러오는 중 자리 표시 = 컨트롤 자리·높이, OS 모르는 동안 OS 전용 행 없음) ──
  // OS(app_info)와 설정(get_settings)을 둘 다 붙든 채 설정을 열고, OS만 먼저 놓아 Windows로 정한 뒤 자리 표시를 본다.
  // 하네스가 설정을 놓아 행 높이·윗변(load-shift)·aria-busy 풀림을 재고, 모양 행(Linux 전용)이 한 번도 붙지 않았는지 본다
  {
    id: '설정 불러오는 중(Windows)',
    slug: 'x-settings-loading-windows',
    ref: 'DF-X12',
    os: 'windows',
    hook: { hold: ['app_info', 'get_settings'] },
    scenario: () => ({ auth: SIGNED_IN }),
    drive: async (app) => {
      await openSettings(app);
      await app.page.evaluate(() => (window as unknown as { __cap: { release(x: string): void } }).__cap.release('app_info'));
    },
    ready: (p) => p.locator('.skeleton-select'),
    release: ['get_settings'],
    neverRows: [t('settings.theme')],
  },
  // ── UI 개편 M19a(DC-76 T76.6·T76.7·T76.8): 파일 이름 규칙 행 — 고친 값([저장]·[기본값으로] 같은 줄 끝)·형식 오류·저장 실패(DC-87과 함께 쓰는 장면)·
  //    기본값이 아닌 규칙을 불러오는 중(좁은 레이아웃에서 늘어나는 한 줄은 rules.ts LOAD_SHIFT_EXEMPT) ──
  {
    id: '설정 파일 이름 규칙(고친 값: [저장]·[기본값으로]·예시)',
    slug: 'settings-template-edited',
    ref: 'DC-76',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      await typeTemplate(app, '{date}_{channel}_{title}');
    },
    ready: (p) => p.locator('[data-template-row] .preview', { hasText: '_' }),
  },
  {
    id: '설정 파일 이름 규칙(형식 오류)',
    slug: 'settings-template-error',
    ref: 'DC-76',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      await typeTemplate(app, '{foo}');
      await saveTemplate(app);
    },
    ready: (p) => p.locator('[data-template-row] [role="alert"]'),
  },
  {
    id: '설정 파일 이름 규칙(저장 실패)',
    slug: 'settings-template-save-failed',
    ref: 'DC-76·DC-87',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      // 설정 파일을 못 쓴 실패(셸이 settings 코드로 올림, DC-87 87-1). M19a는 io로 대신 찍었다(carryover)
      await app.ctl((c, e) => c.failNext('update_settings', e), appError('settings', { payload: { type: 'path', path: '/합성/설정/settings.json' } }));
      await typeTemplate(app, '{date}_{channel}_{title}');
      await app.page.locator('[data-template-row] .preview', { hasText: '_' }).waitFor();
      await saveTemplate(app);
    },
    ready: (p) => p.locator('[data-template-row] [role="alert"]'),
  },
  // ── UI 개편 M19b(DC-87 T87.12): 설정 화면 컨트롤의 저장 실패 = 그 행 아래 Notice 하나. 쿠키 자동 켜기 실패는 쿠키 사용 스위치 아래 ──
  {
    id: '설정 저장 실패(스위치)',
    slug: 'settings-save-failed-switch',
    ref: 'DC-87',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      await app.ctl((c, e) => c.failNext('update_settings', e), appError('settings', { payload: { type: 'path', path: '/합성/설정/settings.json' } }));
      // 받기 그룹 마지막 스위치(메타데이터 넣기)를 키보드처럼
      const sw = app.page.getByRole('switch', { name: t('settings.embedMetadata') });
      await focusLikeKeyboard(sw);
      await app.page.keyboard.press('Space');
    },
    ready: (p) => p.locator('[data-save-row="embedMetadata"] + .save-failed [role="alert"]'),
  },
  {
    id: '설정 네이버 로그인 정보(자동 켜기 실패)',
    slug: 'settings-cookie-autoenable-failed',
    ref: 'DC-87',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      await app.page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
      await app.page.getByLabel('NID_AUT', { exact: true }).fill('합성값');
      await app.page.getByLabel('NID_SES', { exact: true }).fill('합성값');
      await app.ctl((c, e) => c.failNext('set_naver_cookies', e), appError('settings'));
      await app.page.getByRole('button', { name: t('common.save'), exact: true }).last().click();
    },
    ready: (p) => p.locator('[data-save-row="useNaverCookies"] + .save-failed [role="alert"]'),
  },
  // ── UI 개편 M19b 리뷰(D1·D3·D4·D5): 라디오 행 저장 실패, 쿠키 [저장]의 자격 증명 쓰기 실패(저장 안 됨 줄 + [저장] 아래 Notice),
  //    쿠키 사용 스위치의 자격 증명 읽기 실패(스위치 행 아래) ──
  {
    id: '설정 저장 실패(글자 크기 라디오)',
    slug: 'settings-save-failed-radio',
    ref: 'DC-87',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      await app.ctl((c, e) => c.failNext('update_settings', e), appError('settings', { payload: { type: 'path', path: '/합성/설정/settings.json' } }));
      // 저장값(선택된 라디오)에서 화살표로 다른 값을 고른다: 실패하면 포커스는 저장값 라디오로 돌아온다(87-2)
      const row = app.page.locator('[data-save-row="textScale"]');
      await focusLikeKeyboard(row.getByRole('radio', { checked: true }));
      await app.page.keyboard.press('ArrowLeft');
    },
    ready: (p) => p.locator('[data-save-row="textScale"] + .save-failed [role="alert"]'),
  },
  {
    id: '설정 네이버 로그인 정보(자격 증명 쓰기 실패)',
    slug: 'settings-cookie-write-failed',
    ref: 'DC-87·DC-48',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      await app.page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
      await app.page.getByLabel('NID_AUT', { exact: true }).fill('합성값');
      await app.page.getByLabel('NID_SES', { exact: true }).fill('합성값');
      await app.ctl((c, e) => c.failNext('set_naver_cookies', e), appError('io', { payload: { type: 'path', path: '/합성/설정/credentials.json' } }));
      const save = app.page.getByRole('button', { name: t('common.save'), exact: true }).last();
      await focusLikeKeyboard(save);
      await app.page.keyboard.press('Enter');
    },
    ready: (p) => p.getByRole('alert').filter({ hasText: '네이버 로그인 정보를 저장하지 못했어요' }),
  },
  {
    id: '설정 네이버 로그인 정보(사용 스위치 읽기 실패)',
    slug: 'settings-cookie-toggle-failed',
    ref: 'DC-87',
    scenario: () => ({ settings: { naverCookiesSaved: true, useNaverCookies: false } }),
    drive: async (app) => {
      await openSettings(app);
      await app.page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
      await app.ctl((c, e) => c.failNext('update_settings', e), appError('io', { payload: { type: 'path', path: '/합성/설정/credentials.json' } }));
      const sw = app.page.getByRole('switch', { name: t('settings.cookie.use') });
      await focusLikeKeyboard(sw);
      await app.page.keyboard.press('Space');
    },
    ready: (p) => p.locator('[data-save-row="useNaverCookies"] ~ .use-err [role="alert"]'),
    // 스위치와 실패 안내는 설정 화면 가운데라 맨 위·맨 아래 캡처 둘 다 빠졌다(검증 v2 visual3-4): 스위치 행부터 안내까지 한 장 더 찍는다
    core: (p) => p.locator('[data-save-row="useNaverCookies"] ~ .use-err'),
  },
  // ── UI 개편 M19b(DC-48 T48.9): 편집기 초안 버리기 확인 대화상자 ──
  {
    id: '구간 편집(초안 버리기 확인)',
    slug: 'x-editor-discard-confirm',
    ref: 'DC-48',
    scenario: () => ({ resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openEditor(app, env, R.url);
      await app.page.getByRole('textbox', { name: t('range.start') }).fill('0:10:00');
      await app.page.keyboard.press('Escape');
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('rangeEditor.discard.title') }),
  },
  {
    id: '설정 불러오는 중(기본값이 아닌 파일 이름 규칙)',
    slug: 'x-settings-loading-template',
    ref: 'DC-76',
    hook: { hold: ['get_settings'] },
    scenario: () => ({ auth: SIGNED_IN, settings: { fileNameTemplate: '{title} [{no}]' } }),
    drive: openSettings,
    ready: (p) => p.locator('.skeleton-select'),
    release: ['get_settings'],
  },
  // ── UI 개편 M19a(DC-78 T78.8): 1단계 보충 장면 x-settings-editors-pending·-empty·-limit을 옮기고 맡은 채널만 있는 장면을 더한다.
  //    계정 단추로 계정 절에 들어간다(DC-03 ②, 사용자 길) ──
  editorsScene('x-settings-editors-pending', '설정 편집자(보낸 초대 있음·주소 안 보임)', (now) => ({ editors: [], pendingInviteUntil: now + 5 * 86400 }), (p) => p.getByText(t('editors.pending.replaceNote'), { exact: false })),
  editorsScene('x-settings-editors-empty', '설정 편집자(없음)', () => ({ editors: [] }), (p) => p.getByText(t('editors.empty'), { exact: true })),
  editorsScene(
    'x-settings-editors-limit',
    '설정 편집자(상한)',
    (now) => ({ editors: Array.from({ length: 10 }, (_, i) => ({ channelId: `${'e'.repeat(30)}${String(i).padStart(2, '0')}`, channelName: `편집자 ${i + 1}`, since: now - (i + 1) * 86400, status: i === 9 ? ('pending' as const) : ('active' as const) })) }),
    (p) => p.getByText(t('editors.limit', { n: 10 }), { exact: true }),
  ),
  editorsScene(
    'x-settings-delegated-only',
    '설정 맡은 채널만(편집자 없음)',
    (now) => ({ editors: [], delegatedChannels: [{ channelId: DELEGATED_ID, channelName: '맡긴 채널', since: now - 13 * 86400 }] }),
    (p) => p.getByText(t('delegated.title'), { exact: true }),
    { ...SIGNED_IN, delegatedChannels: [{ channelId: DELEGATED_ID, channelName: '맡긴 채널' }] },
  ),
  // ── M19a 리뷰 D1·D4: 편집자 목록을 처음 읽는 중 [초대 주소 만들기]는 바쁨(aria-busy, DC-13 ① 예외)이다. 놓으면 바쁨이 풀린다(a11y/busy-stuck) ──
  {
    ...editorsScene('x-settings-editors-loading', '설정 편집자(목록 처음 읽는 중)', () => ({}), (p) => p.getByRole('button', { name: t('editors.invite.make') }).and(p.locator('[aria-busy="true"]'))),
    hook: { hold: ['editors_list'] },
    release: ['editors_list'],
  },
  // ── M19a 리뷰 D4: 행 밖 blur 검증(DC-76 76-4) — 읽을 수 없는 규칙을 넣고 키보드로 행 밖으로 나가면 [저장] 없이 행 안 오류가 뜬다 ──
  {
    id: '설정 파일 이름 규칙(행 밖으로 나가 blur 검증 오류)',
    slug: 'settings-template-blur-error',
    ref: 'DC-76',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      await typeTemplate(app, '{foo}');
      // Tab으로 행 안 단추를 지나 행 밖 다음 컨트롤까지 간다(입력칸 → [저장] → [기본값으로] → 행 밖)
      for (let i = 0; i < 6; i++) {
        await app.page.keyboard.press('Tab');
        if (await app.page.evaluate(() => !document.activeElement?.closest('[data-template-row]'))) break;
      }
    },
    ready: (p) => p.locator('[data-template-row] [role="alert"]'),
  },
  // ── UI 개편 M3(DC-35 T35.8): 소유권 확인 못 함 카드([다시 시도])·편집자 목록 실패(목록 자리 danger + [다시 시도]) ──
  cardScene('x-card-own-unknown', '카드(소유권 확인 못 함)', 'DF-09', OWN_UNKNOWN),
  // ── UI 개편 M7(DC-41 T41.9·DC-39 T39.5): 이름 칸 두 상태·저장될 이름 + 이유 둘, 막힌 빠른 다시보기의 꺼진 구간 줄 ──
  cardScene('x-card-name-edited', '카드(이름을 고쳐 [원래 이름으로]가 보임)', 'DF-16', R, {}, undefined, async (app, env) => {
    const field = app.page.getByRole('textbox', { name: t('filename.label') });
    await field.focus();
    await app.page.keyboard.press('End');
    await app.page.keyboard.press('Backspace');
    await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    await btn(app.page, t('filename.reset')).waitFor();
  }),
  cardScene('x-card-truncated', '카드(쓸 수 없는 글자 + 긴 이름: 저장될 이름과 이유 둘)', 'DF-16', R, {}, undefined, async (app, env) => {
    // 합성 이름: Windows 금지 글자(정리) + 200바이트 넘는 길이(절단). 가짜 백엔드 check_output이 원인 집합을 돌려준다
    await focusLikeKeyboard(app.page.getByRole('textbox', { name: t('filename.label') }));
    await app.page.getByRole('textbox', { name: t('filename.label') }).fill(`합성:이름 ${'가'.repeat(80)}`);
    await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    await app.page.getByText(t('filename.reason.truncated')).waitFor();
  }),
  cardScene('x-card-rewind-not-own', '카드(남의 빠른 다시보기: 구간 줄 꺼짐)', 'DF-08', resolved({ ownership: 'notOwn' })),
  // ── DC-42 T42.6: 끝을 비워(영상 끝까지, 올림 끝) 적용한 구간. 길이가 정수가 아니면 카드 구간 줄 끝과 저장될 이름 끝이 같은 숫자인지
  //    (옛 모양: 카드 3:12:45, 이름 3.12.46). 점검 range/end-mismatch가 두 줄을 한 화면에서 비교한다
  {
    id: '카드(구간 끝을 비워 적용: 올림 끝, 길이 소수)',
    slug: 'x-card-range-end-ceil',
    ref: 'DC-42',
    scenario: () => ({ auth: SIGNED_IN, resolve: { [CEIL.url]: CEIL } }),
    drive: async (app, env) => {
      await openEditor(app, env, CEIL.url);
      await app.page.getByRole('textbox', { name: t('range.start') }).fill('0:10:00');
      await app.page.getByRole('button', { name: new RegExp(t('rangeEditor.apply.label')) }).click();
      await editorDialog(app.page).waitFor({ state: 'hidden' });
      await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    },
    ready: (p) => p.getByText(t('filename.willSaveAs', { name: `${CEIL.suggestedFileName} (0.10.00~3.12.45)` })),
  },
  // ── DC-46 ② T46.7: 두 손잡이가 같은 쪽 밖 — 뒤쪽 갈래(앞쪽 갈래는 커밋 장면 editor-offscreen-both). 끝 칩이 오른쪽 가장자리 ──
  {
    id: '구간 편집 화면(손잡이 둘이 같은 쪽 밖, 뒤쪽)',
    slug: 'editor-offscreen-both-after',
    ref: 'DC-46',
    scenario: () => ({ auth: SIGNED_IN, resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await openEditor(app, env, R.url);
      await app.page.getByRole('textbox', { name: t('range.start') }).fill('2:20:00');
      await app.page.getByRole('textbox', { name: t('range.end') }).fill('2:50:00');
      // 왼쪽 끝을 중심으로 확대하면 두 손잡이가 모두 오른쪽 밖이다
      await zoomEditor(app.page, 0.02, -1200);
    },
    ready: (p) => editorDialog(p).getByRole('slider', { name: t('range.end') }).and(p.locator('[data-pair="edge"]')),
  },
  // ── DC-17 충돌 라디오(M7 리뷰 D2·D9): 조건이 다른 .part(기본 번호 붙이기), 같은 작업의 .part(기본 이어받기), 같은 이름 파일 + 덮어쓰기(보충 문장) ──
  cardScene('x-card-partial-other', '카드(충돌: 조건이 다른 받다 만 파일, 번호 붙이기 기본)', 'DF-10', R, {
    outputs: { [R.suggestedFileName]: { partial: { bytes: 1_288_490_189, sameJob: false, recording: false }, freeFileName: `${R.suggestedFileName} (2)` } },
  }, undefined, async (app) => {
    await app.page.getByRole('radiogroup', { name: t('conflict.partialOther') }).waitFor();
  }),
  cardScene('x-card-partial-other-fresh', '카드(충돌: 조건이 다른 받다 만 파일, 처음부터 고름 → 보충 문장)', 'DF-10', R, {
    outputs: { [R.suggestedFileName]: { partial: { bytes: 1_288_490_189, sameJob: false, recording: false }, freeFileName: `${R.suggestedFileName} (2)` } },
  }, undefined, async (app) => {
    // 사용자가 Tab으로 라디오에 와서 고르는 것처럼(Playwright click 스크롤은 scroll-padding을 무시해 위 고정 줄에 글자가 걸린다)
    await selectRadioLikeKeyboard(app, t('action.restartFresh'));
    await app.page.getByText(t('dialog.overwrite.body')).waitFor();
  }),
  cardScene('x-card-partial-same', '카드(충돌: 같은 작업의 받다 만 파일, 이어받기 기본)', 'DF-10', R, {
    outputs: { [R.suggestedFileName]: { partial: { bytes: 1_288_490_189, sameJob: true, recording: false } } },
  }, undefined, async (app) => {
    await app.page.getByRole('radiogroup', { name: t('conflict.partial.title') }).waitFor();
  }),
  cardScene('x-card-exists-overwrite', '카드(충돌: 같은 이름 파일, 덮어쓰기 고름 → 보충 문장)', 'DF-10', R, {
    outputs: { [R.suggestedFileName]: { exists: true, freeFileName: `${R.suggestedFileName} (2)` } },
  }, undefined, async (app) => {
    await selectRadioLikeKeyboard(app, t('conflict.overwrite'));
    await app.page.getByText(t('dialog.overwrite.body')).waitFor();
  }),
  {
    id: '설정(편집자 목록 불러오기 실패)',
    slug: 'x-settings-editors-loadfail',
    ref: 'DF-43',
    scenario: () => ({ auth: SIGNED_IN, fail: { editors_list: appError('network') } }),
    drive: openSettings,
    ready: (p) => p.getByText(t('editors.loadFailed'), { exact: true }),
  },
  // ── DF-X13(다크에서 카드 위 토스트 경계)·UI 개편 M9 DC-60(동시 표시) ──
  // 복사 실패(danger, 닫을 때까지) → 지우기([되돌리기], 닫을 때까지): 두 장이 16px 띄워 쌓인다. 좁은 레이아웃(320×231 아주 크게)은
  // 보이는 장 상한이 1이라 둘째가 보이고 첫째는 보류된다(T60.13)
  {
    id: '토스트 두 장(복사 실패 → 지우기 되돌리기)',
    slug: 'x-toast-stack',
    ref: 'DF-X13 (DC-60)',
    scenario: () => ({ jobs: [done(1, '받은 영상 하나'), done(2, '받은 영상 둘')] }),
    drive: async (app) => {
      await fixClipboard(app, false);
      await openMenu(app, '받은 영상 하나');
      await app.page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
      await openMenu(app, '받은 영상 둘');
      await app.page.getByRole('menuitem', { name: t('action.remove') }).click();
    },
    ready: (p) => toast(p).last(),
  },
  // ── UI 개편 M9b DC-60 T60.12(개정 13 ③): 대기 뒤 다음 장이 보이는 상태. 복사 실패 둘(danger) + 지우기 되돌리기로 상한을 채우고
  //    (좁은 레이아웃은 n = 1이라 앞 장이 보류된다), 설정으로 가 받던 영상을 끝내 완료(정보) 토스트를 기다리게 한 뒤, 맨 위 장을 [✕]로
  //    닫아 기다리던 장(1366은 완료, 좁은 레이아웃은 보류된 복사 실패)이 자리를 받는다. toast/stack-*(T60.11 단언)이 이 상태를 잰다 ──
  {
    id: '토스트 대기 뒤 다음 장(세 장 + 기다림 → 하나 닫기)',
    slug: 'x-toast-stack-next',
    ref: 'DC-60 T60.12',
    scenario: () => ({ jobs: [done(1, '받은 영상 하나'), done(2, '받은 영상 둘'), done(3, '받은 영상 셋'), job(4, { title: '받는 영상 넷', status: 'running', createdAt: 0 })] }),
    drive: async (app) => {
      const { page } = app;
      await fixClipboard(app, false);
      for (const title of ['받은 영상 하나', '받은 영상 셋']) {
        await openMenu(app, title);
        await page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
        await toast(page).filter({ hasText: t('toast.copyFailed.url') }).first().waitFor();
      }
      await page.getByRole('article', { name: jobRowName('받은 영상 둘') }).evaluate((el) => (el as HTMLElement).focus());
      await page.keyboard.press('Delete');
      await openSettings(app);
      await app.ctl((c, id) => c.complete(id, 10), 4);
      // 완료 토스트가 도착(낭독)했지만 1366에서는 상한 3이 차 기다린다
      const ids = () => [...document.querySelectorAll('.toast-card:not([data-leaving]) [data-toast]')].map((e) => e.getAttribute('data-toast') ?? '');
      const before = await page.evaluate(ids);
      await page.locator('.toast-card:not([data-leaving]) .notice-close').first().click();
      // 닫은 장 자리를 기다리던 장이 받는다: 닫기 전에 없던 장(id)이 보이고 나가는 장이 떨어질 때까지(장 하나만 닫는다: 더 닫아
      // 통과시키면 남은 장과 받은 장의 쌓기(T60.12 간격·순서)를 재지 못하는 조건이 생긴다. MG2 리뷰 D2)
      await page.waitForFunction(
        ([src, b]) => document.querySelectorAll('.toast-card[data-leaving]').length === 0 && (0, eval)(src)().some((x: string) => !b.includes(x)),
        [ids.toString(), before] as const,
      );
      await page.mouse.move(0, 0);
    },
    ready: (p) => toast(p).last(),
  },
  // ── UI 개편 M9b(개정 13 ①): 토스트가 떠 있는 동안 연 메뉴. 메뉴가 토스트 위(--z-toast < --z-menu)라 항목이 덮이지 않는다(menu/covered).
  //    맨 아래 행의 [⋯] 메뉴를 열어 토스트 묶음과 가장 가깝게 둔다 ──
  {
    id: '토스트 + 열린 행 메뉴(지우기 되돌리기 뒤)',
    slug: 'x-toast-menu',
    ref: 'DC-60 (개정 13 ①)',
    scenario: () => ({ jobs: [done(1, '받은 영상 하나'), done(2, '받은 영상 둘'), done(3, '받은 영상 셋')] }),
    drive: async (app) => {
      await app.page.getByRole('article', { name: jobRowName('받은 영상 하나') }).evaluate((el) => (el as HTMLElement).focus());
      await app.page.keyboard.press('Delete');
      await toast(app.page).first().waitFor();
      await openMenu(app, '받은 영상 셋');
    },
    ready: (p) => p.getByRole('menu'),
  },
  // ── UI 개편 M9 DC-62(T62.2): 40자소 넘는 제목을 지운 토스트(제목 40자소 자름, 두 줄) ──
  {
    id: '토스트(긴 제목 지우기: 두 줄)',
    slug: 'x-toast-long',
    ref: 'DC-62',
    scenario: () => ({ jobs: [done(1, `합성 긴 제목 ${'가나다라마바사아자차'.repeat(5)}`), done(2, '받은 영상 둘')] }),
    drive: async (app) => {
      await openMenu(app, `합성 긴 제목 ${'가나다라마바사아자차'.repeat(5)}`);
      await app.page.getByRole('menuitem', { name: t('action.remove') }).click();
    },
    ready: (p) => toast(p).first(),
  },
  // ── UI 개편 M9 DC-61(T61.2·T61.3·T61.7, M9 리뷰 D4): 영상 카드가 열린 채 토스트. 목록에서 지운 뒤([되돌리기], 닫을 때까지)
  //    주소를 불러와 카드를 연다. 720×520 등에서 카드 바닥 줄이 고정돼 붙으면 묶음이 그 줄 위로 올라간다(toast/covers-footer),
  //    1366은 카드 끝이 화면 안이라 --edge 자리. 다크 조건은 카드 면 위 토스트 경계(DF-X13) 원본이다
  {
    id: '카드 + 토스트(지우기 되돌리기 뒤 카드 열기)',
    slug: 'x-card-toast',
    ref: 'DC-61 (DF-X13)',
    scenario: () => ({ auth: SIGNED_IN, resolve: { [R.url]: R }, jobs: [done(1, '받은 영상 하나'), done(2, '받은 영상 둘')] }),
    drive: async (app, env) => {
      await app.page.getByRole('article', { name: jobRowName('받은 영상 둘') }).evaluate((el) => (el as HTMLElement).focus());
      await app.page.keyboard.press('Delete');
      await toast(app.page).first().waitFor();
      await loadCard(app, R.url);
      await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    },
    ready: (p) => p.getByRole('region', { name: R.meta.title }),
  },
  // ── UI 개편 M9 DC-54(T54.4): 편집자 그만두기 확인 대화상자 ──
  {
    id: '설정(편집자 그만두기 확인)',
    slug: 'x-settings-delegation-leave-confirm',
    ref: 'DC-54',
    scenario: (_e, now) => ({
      auth: { ...SIGNED_IN, delegatedChannels: [{ channelId: EDITOR_ID, channelName: '맡긴 채널' }] },
      editors: { editors: [], delegatedChannels: [{ channelId: EDITOR_ID, channelName: '맡긴 채널', since: now - 13 * 86400 }], pendingInviteUntil: null, editorsMax: 10, delegationsMax: 20 },
    }),
    drive: async (app) => {
      await openSettings(app);
      await btn(app.page, t('a11y.leaveDelegation', { name: '맡긴 채널' })).click();
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('dialog.leave.title') }),
  },
  {
    id: '홈 빈 상태 → 불러오는 중(상태 칸 밀림)',
    slug: 'x-home-first-loading',
    ref: 'DF-19 (DC-29 T29.1)',
    scenario: () => ({ resolveHold: [SLOW_URL] }),
    ready: (p) => p.getByText(t('list.empty.title')),
    shift: startSlow,
  },
  {
    id: '홈 최근 영상 → 불러오는 중(목록 있는 불러오는 중, 상태 칸 밀림)',
    slug: 'x-home-recent-loading',
    ref: 'DF-19 (DC-29 T29.1·DC-30 T30.5)',
    scenario: () => ({ resolveHold: [SLOW_URL], settings: { recentVods: RECENT_ROWS } }),
    ready: (p) => p.getByRole('heading', { name: t('recent.title') }),
    shift: startSlow,
  },
  {
    id: '홈 클립보드 제안 띠',
    slug: 'x-home-clipboard',
    ref: 'DC-31 T31.1',
    scenario: () => ({ clipboardLink: CLIP_URL }),
    ready: (p) => p.getByRole('group', { name: t('url.clipboard.title') }),
  },
  {
    id: '홈 최근 영상 + 클립보드 제안 띠(띠가 목록 위)',
    slug: 'x-home-recent-clipboard',
    ref: 'DC-31 T31.1',
    scenario: () => ({ clipboardLink: CLIP_URL, settings: { recentVods: RECENT_ROWS } }),
    ready: (p) => p.getByRole('group', { name: t('url.clipboard.title') }),
  },
  // ── 갤러리(DF-77·78·79·81·82·83·84·85) ──
  {
    id: '갤러리(ui 컴포넌트 × 상태)',
    slug: 'gallery',
    ref: 'DF-77·78·79·81·82·83·84·85',
    url: '/gallery.html',
    scenario: () => ({}),
    ready: (p) => p.locator('section[data-gallery="icons"]'),
  },
  // ── UI 개편 M5: 앱 틀(DC-03 계정 단추·DC-05 떠 있는 시각·DC-06 왕복·DC-07 포커스). 흐름 점검은 flows.ts가 slug로 붙는다 ──
  {
    id: '홈 툴바 계정 단추(긴 채널 이름)',
    slug: 'x-account-button',
    ref: 'DF-57',
    scenario: () => ({ auth: { ...SIGNED_IN, channelName: '아주아주 긴 채널 이름을 가진 테스트 채널입니다' } }),
    ready: (p) => p.locator('header [data-account-button]'),
  },
  {
    id: '오프라인(툴바 계정 자리)',
    slug: 'x-offline',
    ref: 'DC-05',
    // 해 마지막 날 자정 전 시계(flows.ts): 유예 끝이 다음 해라 연도가 붙었다가 자정 뒤 빠진다(DC-05 다시 계산 표본)
    scenario: () => ({ auth: { ...SIGNED_IN, verifiedAt: Math.floor(CLOCK_YEAR_END_MS / 1000) - 30, offline: { since: Math.floor(CLOCK_YEAR_END_MS / 1000) - 30, graceUntil: Math.floor(CLOCK_YEAR_END_MS / 1000) + 2 * 86400 } } }),
    ready: (p) => p.locator('header [data-account-button]'),
  },
  {
    id: '설정 계정 절(⚙로 진입, 마지막 확인 방금)',
    slug: 'settings-account',
    ref: 'DC-05',
    scenario: () => ({ auth: { ...SIGNED_IN, verifiedAt: Math.floor(CLOCK_START_MS / 1000) - 30 } }),
    drive: async (app) => {
      await app.page.getByRole('banner').getByRole('button', { name: t('header.settings') }).click();
      await app.page.getByRole('heading', { name: t('settings.account'), level: 2 }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    },
    ready: (p) => p.getByRole('heading', { name: t('settings.account'), level: 2 }),
  },
  {
    id: '설정 ↔ 홈 왕복(작업 여럿)',
    slug: 'x-flow-restore',
    ref: 'DC-06',
    scenario: () => ({ auth: SIGNED_IN, jobs: Array.from({ length: 16 }, (_, i) => job(i + 1, { title: `기다리는 영상 ${i + 1}`, status: 'queued' })) }),
    ready: (p) => p.getByLabel(t('url.label'), { exact: true }),
  },
  {
    // f6 D9 보인 시간(DC-73 T73.6, UI 개편 F6-M4): 흐름 점검 dialog/timed-visible이 D2를 열고 발동시킨다(정적 점검은 목록 상태에서)
    id: 'D2를 연 채 끝난 뒤 끄기 발동 — 보인 시간만 셈',
    slug: 'x-d9-timed-visible',
    ref: 'DC-73',
    scenario: () => ({
      auth: SIGNED_IN,
      afterAction: { choice: 'shutDown' },
      jobs: [job(1, { title: TIMED_TITLE, status: 'running', progress: prog(), partialBytes: 2_469_606_195 })],
    }),
    ready: (p) => p.getByRole('combobox', { name: t('afterDone.label') }),
  },
  {
    // f6 실행 실패 안내(C-f6-13, F6 (1) 오류 행·AC-F6-16): 잠재우기가 실패한 뒤의 목록 제목 줄. 이유 줄(끄기 고를 수 없음)·[완료 항목 지우기]와 함께
    // 제목 줄 아래 안내가 겹치거나 [✕]가 상자 밖으로 나가지 않는지(F6-M4 리뷰 D2)
    id: '목록 제목 줄 — 모두 마친 뒤 잠재우기 실패 안내',
    slug: 'x-after-done-failed',
    ref: 'DC-F6.1',
    os: 'linux',
    scenario: () => ({
      auth: SIGNED_IN,
      afterAction: { shutDown: 'notPermitted', failed: 'sleep' },
      jobs: [
        job(1, { title: '받는 중인 영상', status: 'running', progress: prog() }),
        job(2, { title: '받은 영상', status: 'completed', finalBytes: 1_234_567_890 }),
      ],
    }),
    ready: (p) => p.getByRole('alert').filter({ hasText: t('afterDone.failed.sleep') }),
  },
  {
    // f6 macOS 이유 줄(C-f6-6, 리눅스 것보다 긴 문장): 둘 다 고를 수 없음 + 완료 항목 지우기. 좁은 창·아주 크게에서 이유가 가려지지 않는지(F6-M4 리뷰 D3)
    id: '목록 제목 줄 — macOS 고를 수 없음 이유',
    slug: 'x-after-done-mac',
    ref: 'DC-F6.1',
    os: 'macos',
    scenario: () => ({
      auth: SIGNED_IN,
      afterAction: { sleep: 'notVerified', shutDown: 'notVerified' },
      jobs: [job(2, { title: '받은 영상', status: 'completed', finalBytes: 1_234_567_890 })],
    }),
    ready: (p) => p.getByText(t('platform.mac.afterDoneReason')),
  },
  {
    id: '받다 만 배너(둘) — [모두 이어받기] 키보드 실행',
    slug: 'x-banner-resume',
    ref: 'DC-07',
    scenario: () => ({ auth: SIGNED_IN, jobs: [job(1, { title: '멈춘 영상 하나', status: 'interrupted', partialBytes: 1024 }), job(2, { title: '멈춘 영상 둘', status: 'interrupted', partialBytes: 1024 })] }),
    ready: (p) => p.getByRole('button', { name: t('banner.resumeAll') }),
  },
  // ── UI 개편 M11: 로그인 문제 분류(DC-82 T82.2)·결과 화면 단추·결과 줄(DC-84 T84.8·T84.9·T84.12·T84.13) ──
  loginScene('x-login-expired-loginTimeout', '로그인 만료(10분 기한 끝, 문제 아님)', 'DC-82', loginAuth({ state: 'expired', reason: 'loginTimeout' }), t('auth.loginTimeout.title')),
  loginScene('x-login-expired-graceExpired', '로그인 만료(유예 끝, 문제 아님)', 'DC-82', loginAuth({ state: 'expired', reason: 'graceExpired' }), t('auth.graceExpired.title')),
  // 브라우저 쪽 취소는 첫 화면이다(DC-84 ⑨). DTO에 남은 cancelled가 와도 '로그인을 취소했어요' 화면이 나오지 않는 회귀 장면
  loginScene('x-login-cancelled', '로그인 취소(첫 화면으로)', 'DC-84', loginAuth({ state: 'cancelled' }), t('auth.signedOut.title')),
  loginScene('x-login-removed', '로그인 거부(허가 취소)', 'DC-84', loginAuth({ state: 'denied', reason: 'removedFromAllowlist', channelName: '테스트 채널' }), t('auth.removed.title')),
  loginScene('x-login-blocked-reconnect', '로그인 거부(차단 + 저장 세션)', 'DC-84', loginAuth({ state: 'denied', reason: 'blocked', channelName: '테스트 채널', canReconnect: true }), t('auth.blocked.title')),
  loginScene('x-login-canreconnect', '로그인 만료(60일 + 저장 세션, 두 동작)', 'DC-84', loginAuth({ state: 'expired', reason: 'sessionExpired', canReconnect: true }), t('auth.sessionExpired.title')),
  loginScene('x-login-error-network', '로그인 오류(네트워크)', 'DC-84', loginAuth({ state: 'error', reason: 'network' }), t('auth.network.title')),
  {
    id: '로그인 대기(브라우저 다시 열기 실패)',
    slug: 'x-login-reopen-failed',
    ref: 'DC-84',
    scenario: (_env, now) => ({ auth: loginAuth({ state: 'pending', pending: { expiresAt: now + 590 } }), authOpenFails: true }),
    drive: async (app) => {
      await btn(app.page, t('auth.reopen')).click();
    },
    ready: (p) => p.locator('[data-login-result="reopen"]'),
  },
  {
    id: '로그인 대기 지연(브라우저 다시 열기 실패 + 90초 안내)',
    slug: 'x-login-stuck-reopen-failed',
    ref: 'DC-84',
    scenario: (_env, now) => ({ auth: loginAuth({ state: 'pending', pending: { expiresAt: now + 500 } }), authOpenFails: true }),
    drive: async (app) => {
      await btn(app.page, t('auth.reopen')).click();
    },
    ready: (p) => p.locator('[data-login-result="reopen"] + [data-login-stuck]'),
  },
  // ── UI 개편 M8b(DF-M11-1): 확인 중에 시작한 로그인을 앱 [취소]로 그만두면 앞 상태인 확인 중 화면(유예 끝 아님).
  // 가짜 백엔드 auth_cancel은 저장 세션(authHeld)으로 돌아간다. 셸 갈래는 auth_service g7c~g7f가 본다 ──
  {
    id: '로그인 대기 → 앱 [취소] → 확인 중(M8b)',
    slug: 'x-login-cancel-checking',
    ref: 'DF-M11-1',
    scenario: (_env, now) => ({ auth: loginAuth({ state: 'pending', pending: { expiresAt: now + 590 } }), authHeld: loginAuth({ state: 'checking' }) }),
    drive: async (app) => {
      await btn(app.page, t('common.cancel')).click();
    },
    ready: (p) => p.getByRole('heading', { name: t('auth.checking'), level: 2 }),
  },
  {
    id: '로그인 유예 끝([다시 연결] 실패 결과 줄)',
    slug: 'x-login-reconnect-failed',
    ref: 'DC-84',
    scenario: () => ({ auth: loginAuth({ state: 'expired', reason: 'graceExpired' }) }),
    drive: async (app) => {
      await btn(app.page, t('auth.reconnect')).click();
    },
    ready: (p) => p.locator('[data-login-result="reconnect"]').filter({ hasText: /\S/ }),
  },
  // ── UI 개편 M14(§21): 배너·업데이트 장면. 1단계 캡처 장면(e2e-capture/scenes.ts)을 옮겨 판정 대상으로 둔다(T64.10·T66.6·T04.5·T33.2) ──
  {
    id: '오프라인 배너(홈)',
    slug: 'x-offline-banner',
    ref: 'DC-04',
    scenario: (_env, now) => ({ auth: { ...SIGNED_IN, offline: { since: now - 600, graceUntil: now + 3 * 86400 } } }),
    ready: (p) => p.locator('[data-banner-slot]').getByRole('button', { name: t('auth.reconnect') }),
  },
  {
    id: '설정 계정 절(오프라인, 배너 보임)',
    slug: 'x-settings-account-offline',
    ref: 'DC-04',
    scenario: (_env, now) => ({ auth: { ...SIGNED_IN, offline: { since: now - 60, graceUntil: now + 86400 } } }),
    drive: async (app) => {
      await openSettings(app);
    },
    ready: (p) => p.getByRole('heading', { name: t('settings.account'), level: 2 }),
  },
  {
    id: '설정 계정 절(오프라인, 배너 닫음 → 계정 행에 유예 끝 시각)',
    slug: 'x-settings-account-offline-dismissed',
    ref: 'DC-04',
    scenario: (_env, now) => ({ auth: { ...SIGNED_IN, offline: { since: now - 60, graceUntil: now + 86400 } } }),
    drive: async (app) => {
      await app.page.locator('[data-banner-slot]').getByRole('button', { name: t('common.close') }).click();
      await openSettings(app);
    },
    ready: (p) => p.getByRole('heading', { name: t('settings.account'), level: 2 }),
  },
  {
    id: '받다 만 배너(하나)',
    slug: 'x-banner-interrupted-1',
    ref: 'DC-33',
    scenario: () => ({ auth: SIGNED_IN, jobs: [job(1, { title: '멈춘 영상 하나', status: 'interrupted', partialBytes: 1024 })] }),
    ready: (p) => p.locator('[data-banner-slot]').getByRole('button', { name: t('action.resume') }),
  },
  {
    id: 'B4 업데이트 받는 중(총량 앎)',
    slug: 'x-update-downloading',
    ref: 'DC-64',
    scenario: () => ({ auth: SIGNED_IN, update: { available: AVAILABLE } }),
    drive: async (app) => {
      await app.ctl((c) => c.emit('update-progress', { type: 'started', total: 1000 }), null);
      await app.ctl((c) => c.emit('update-progress', { type: 'chunk', received: 450, total: 1000 }), null);
    },
    ready: (p) => p.locator('[data-banner-slot] [role=progressbar]'),
  },
  {
    id: 'B4 업데이트 받는 중(총량 모름, 바이트)',
    slug: 'x-update-downloading-bytes',
    ref: 'DC-64',
    scenario: () => ({ auth: SIGNED_IN, update: { available: AVAILABLE } }),
    drive: async (app) => {
      await app.ctl((c) => c.emit('update-progress', { type: 'started', total: null }), null);
      await app.ctl((c) => c.emit('update-progress', { type: 'chunk', received: 31_457_280, total: null }), null);
    },
    ready: (p) => p.locator('[data-banner-slot] [role=progressbar]'),
  },
  {
    id: 'B4 설치 중',
    slug: 'x-update-installing',
    ref: 'DC-64',
    scenario: () => ({ auth: SIGNED_IN, update: { available: AVAILABLE } }),
    drive: async (app) => {
      await btn(app.page, t('update.install')).click();
    },
    ready: (p) => p.locator('[data-banner-slot]').getByText(t('update.installing')),
  },
  {
    id: '설정 › 정보 [업데이트 확인] → 새 버전(결과 줄 [지금 업데이트])',
    slug: 'x-settings-update-check-available',
    ref: 'DC-64',
    scenario: () => ({ auth: SIGNED_IN, update: { check: { result: 'available', info: AVAILABLE } } }),
    drive: async (app) => {
      await openSettings(app);
      const b = btn(app.page, t('settings.about.checkUpdate'));
      await b.scrollIntoViewIfNeeded();
      await b.click();
    },
    ready: (p) => p.locator('[data-settings-root]').getByRole('button', { name: t('update.install') }),
  },
  {
    id: 'B4 설치 실패와 [다시 시도]',
    slug: 'x-update-failed',
    ref: 'DC-65',
    scenario: () => ({ auth: SIGNED_IN, update: { available: AVAILABLE, install: 'failed' } }),
    drive: async (app) => {
      await btn(app.page, t('update.install')).click();
    },
    ready: (p) => p.locator('[data-banner-slot]').getByRole('button', { name: t('action.retry') }),
  },
  {
    id: 'B4 서명 확인 실패(untrusted)와 [업데이트 확인]',
    slug: 'x-update-untrusted',
    ref: 'DC-65',
    scenario: () => ({ auth: SIGNED_IN, update: { available: AVAILABLE, install: 'untrusted' } }),
    drive: async (app) => {
      await btn(app.page, t('update.install')).click();
    },
    ready: (p) => p.locator('[data-banner-slot]').getByRole('button', { name: t('settings.about.checkUpdate') }),
  },
  engineScene('macos'),
  engineScene('windows'),
  engineScene('linux'),
  // ── UI 개편 M17h(DC-19·DC-23·DC-52·DC-56): 1단계 보충 장면(e2e-capture/scenes.ts)을 옮겼다(장면 이동, 신설 아님).
  // 데이터는 1단계와 같은 합성 값이고, 로그인한 상태로 연다(잠긴 홈에서는 목록이 그려지지 않는다) ──
  {
    id: '홈(빈 목록: 맡은 채널 있음)',
    slug: 'x-home-delegated-empty',
    ref: 'DC-23 T23.6',
    scenario: () => ({ auth: { ...SIGNED_IN, delegatedChannels: [{ channelId: OTHER_CHANNEL_ID, channelName: '맡긴 채널' }] } }),
    ready: (p) => p.getByText(t('list.empty.scopeDelegated')),
  },
  ...chunk(JOB_CODES, 6)
    .map((codes, i): VScene => ({
      id: `목록(실패 오류 코드별 행 ${i + 1}: ${codes.join(', ')})`,
      slug: `x-jobs-errors-${i + 1}`,
      ref: 'DC-52 T52.3',
      scenario: () => ({ auth: SIGNED_IN, jobs: codes.map((c, k) => failedJob(k + 1, c)) }),
      ready: (p) => p.getByRole('article', { name: new RegExp(`실패한 영상 ${codes[0]}`) }),
    }))
    .filter((s) => s.slug === 'x-jobs-errors-4' || s.slug === 'x-jobs-errors-5'),
  {
    id: '목록(생방송 녹화 중, 놓친 조각 3)',
    slug: 'x-jobs-live-recording',
    ref: 'DC-19 T19.5·DC-52 T52.3',
    scenario: () => ({ auth: SIGNED_IN, jobs: [liveJob(1, { status: 'running', progress: liveProg({ liveGaps: 3 }) })] }),
    ready: (p) => p.getByRole('article', { name: /녹화 1/ }),
  },
  {
    id: '목록(끊긴 녹화: 받은 부분 있음·없음, 멈춘 녹화)',
    slug: 'x-jobs-live-cut',
    ref: 'DC-19 T19.5',
    scenario: () => ({
      auth: SIGNED_IN,
      jobs: [
        liveJob(1, { title: '끊긴 녹화 받은 부분 있음', status: 'interrupted', partialBytes: 1_288_490_189, progress: liveProg() }),
        liveJob(2, { title: '끊긴 녹화 받은 부분 없음', status: 'interrupted', partialBytes: null }),
        liveJob(3, { title: '멈춘 녹화', status: 'paused', partialBytes: 2_000_000_000, progress: liveProg() }),
      ],
    }),
    ready: (p) => p.getByRole('article', { name: /멈춘 녹화/ }),
  },
  {
    // M20 리뷰 D2: 녹화 행의 연결 대기 상태 줄·본문은 녹화 갈래(VOD 행과 나란히, 낱말만 다르다)
    id: '목록(연결 대기: 녹화 행·VOD 행)',
    slug: 'x-jobs-live-waiting',
    ref: 'DC-26 ②·D40',
    scenario: () => ({
      auth: SIGNED_IN,
      jobs: [
        liveJob(1, { title: '연결 대기 녹화', status: 'running', progress: liveProg({ phase: 'waitingNetwork' }) }),
        job(2, { title: '연결 대기 영상', status: 'running', progress: prog({ phase: 'waitingNetwork' }) }),
      ],
    }),
    ready: (p) => p.getByRole('article', { name: /연결 대기 영상/ }),
  },
  {
    // M20 리뷰 D1: 녹화한 부분이 남은 실패 녹화 행 본문 끝 문장은 '녹화한 부분은 그대로 있어요.'
    id: '목록(녹화한 부분이 남은 실패 녹화)',
    slug: 'x-jobs-live-failed-kept',
    ref: 'DC-26 ②④',
    scenario: () => ({
      auth: SIGNED_IN,
      jobs: [
        liveJob(1, { title: '막힌 녹화', status: 'failed', partialBytes: 1_288_490_189, finishedAt: 1_767_322_000, error: appError('authRequired', { stage: 'download', resumable: true }) }),
        liveJob(2, { title: '연결 끊긴 녹화', status: 'failed', partialBytes: 1_288_490_189, finishedAt: 1_767_322_001, error: appError('network', { stage: 'download', resumable: true }) }),
      ],
    }),
    ready: (p) => p.getByRole('article', { name: /연결 끊긴 녹화/ }),
  },
  {
    id: '목록(끝난 녹화 4갈래)',
    slug: 'x-jobs-live-ended',
    ref: 'DC-52 T52.3',
    scenario: () => ({
      auth: SIGNED_IN,
      jobs: (['ended', 'stopped', 'restarted', 'other'] as const).map((reason, i) =>
        liveJob(i + 1, { title: `끝난 녹화 ${reason}`, status: 'completed', finalBytes: 3_000_000_000, finishedAt: 1_767_322_000 + i, liveEnd: { reason, gaps: i === 0 ? 2 : 0 } }),
      ),
    }),
    ready: (p) => p.getByRole('article', { name: /끝난 녹화 other/ }),
  },
  {
    id: '목록(실패 행 [⋯] 메뉴 열림)',
    slug: 'x-jobs-row-menu',
    ref: 'DC-52 T52.3·T52.4',
    scenario: () => ({ auth: SIGNED_IN, jobs: [failedJob(1, 'io'), job(2, { title: '받는 영상', status: 'running', progress: prog() })] }),
    drive: (app) => openMenu(app, '실패한 영상 io'),
    ready: (p) => p.getByRole('menu'),
  },
  {
    // 기본 배율에서 2줄을 넘는 합성 제목(1366·1920에서도 잘리게 1단계 제목을 두 번 잇는다). 글자 크게·아주 크게는 줄 제한이 없어
    // 잘리지 않으므로 메뉴에 [제목 전체 보기]가 없다: 그때는 메뉴만 닫는다
    id: '목록(잘린 제목 → [⋯] › 제목 전체 보기)',
    slug: 'x-jobs-full-title',
    ref: 'DC-56 T56.5·T56.6',
    scenario: () => ({ auth: SIGNED_IN, jobs: [job(1, { title: LONG_TITLE, status: 'completed', finalBytes: 3_000_000_000, finishedAt: 1_767_322_000 })] }),
    drive: async (app) => {
      await openMenu(app, LONG_TITLE);
      const item = app.page.getByRole('menuitem', { name: t('action.showTitle') });
      if (await item.count()) await item.click();
      else await app.page.keyboard.press('Escape');
    },
    ready: (p) => p.getByRole('article', { name: new RegExp(LONG_TITLE.slice(0, 10)) }),
  },
  // ── UI 개편 M18: 대화상자 2(DC-67·DC-69·DC-70·DC-72)·크기 숫자(DC-68)·홈 가져오기 알림(DC-71). 1단계 보충 장면을 옮기고 새 장면을 더한다 ──
  {
    id: 'D1 닫기 확인(생방송 + VOD 받는 중)',
    slug: 'x-d1-live-mixed',
    ref: 'DC-67 T67.4·DC-69 T69.5',
    scenario: () => ({
      auth: SIGNED_IN,
      jobs: [
        job(1, { title: '녹화 중인 방송', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() }),
        job(2, { title: '받는 중인 영상', status: 'running', progress: prog() }),
      ],
    }),
    drive: async (app) => {
      await app.page.getByRole('article', { name: jobRowName('받는 중인 영상') }).waitFor();
      await app.ctl((c, p) => c.emit('close-requested', p), { running: 2 });
    },
    ready: (p) => modalNamed(p, t('dialog.closeLive.title')),
  },
  {
    id: 'D1 닫기 확인(받는 것이 모두 생방송)',
    slug: 'x-d1-live-all',
    ref: 'DC-69 T69.5',
    scenario: () => ({ auth: SIGNED_IN, jobs: [job(1, { title: '녹화 중인 방송', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() })] }),
    drive: async (app) => {
      await app.page.getByRole('article', { name: jobRowName('녹화 중인 방송') }).waitFor();
      await app.ctl((c, p) => c.emit('close-requested', p), { running: 1 });
    },
    ready: (p) => modalNamed(p, t('dialog.closeLive.title')),
  },
  // f7 F7-M4 D1 예약 판(features.md §8.3 dialog-close-scheduled, AC-F7-17): 받는 중 0 + 아직 시각 안 온 예약만 남은 채 창 ✕.
  // 가짜 셸의 닫기 판단(requestClose)이 작업 상태로 예약 수를 세어 close-requested를 보낸다. 점검 dialog/*(initial-focus = [창 열어 두기])
  {
    id: 'D1 닫기 확인(예약만 남음)',
    slug: 'x-dialog-close-scheduled',
    ref: 'DC-F7.8',
    scenario: (_e, now) => ({
      auth: SIGNED_IN,
      jobs: [
        job(1, { title: '예약한 영상 하나', status: 'queued', scheduledAt: now + 3 * 3600 }),
        job(2, { title: '예약한 영상 둘', status: 'queued', scheduledAt: now + 20 * 3600 }),
      ],
    }),
    drive: async (app) => {
      await app.page.getByRole('article', { name: jobRowName('예약한 영상 하나') }).waitFor();
      await app.ctl((c) => c.requestClose(), null);
    },
    ready: (p) => modalNamed(p, t('dialog.closeScheduled.title')),
  },
  {
    id: 'D2 녹화 취소 확인(생방송)',
    slug: 'x-d2-live',
    ref: 'DC-67 T67.4·DC-69 T69.5·DC-70 T70.3',
    scenario: () => ({ auth: SIGNED_IN, jobs: [job(1, { title: '녹화 중인 방송', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() })] }),
    drive: async (app) => {
      await btn(app.page, t('a11y.cancelLive', { title: '녹화 중인 방송' })).click();
    },
    ready: (p) => modalNamed(p, t('dialog.cancel.confirm')),
  },
  {
    id: 'D2 취소 확인(일시정지한 영상)',
    slug: 'x-d2-paused',
    ref: 'DC-69 T69.5·DC-70 T70.3',
    scenario: () => ({ auth: SIGNED_IN, jobs: [job(1, { title: '일시정지한 영상', status: 'paused', partialBytes: 2_469_606_195, progress: prog() })] }),
    drive: async (app) => {
      await btn(app.page, t('a11y.cancelJob', { title: '일시정지한 영상' })).click();
    },
    ready: (p) => modalNamed(p, t('dialog.cancel.keepPaused')),
  },
  cardScene('x-d7-from-card', 'D7 덮어쓰기 확인(카드에서 덮어쓰기 고르고 [받기])', 'DC-70 T70.3', R, {
    outputs: { [R.suggestedFileName]: { exists: true, freeFileName: `${R.suggestedFileName} (2)` } },
  }, undefined, async (app) => {
    await selectRadioLikeKeyboard(app, t('conflict.overwrite'));
    await app.page.getByText(t('dialog.overwrite.body')).first().waitFor();
    await app.page.locator('.video-card').getByRole('button', { name: t('card.download'), exact: true }).click();
    await modalNamed(app.page, t('dialog.overwrite.confirm')).waitFor();
  }),
  ...[200, 255].map(
    (n): VScene => ({
      id: `D7 덮어쓰기 확인(합성 ${n}자 이름)`,
      slug: n === 200 ? 'x-d7-long-name' : 'x-d7-long-name-255',
      ref: 'DC-70 T70.3·T70.4',
      scenario: () => ({
        auth: SIGNED_IN,
        jobs: [job(1, { title: '같은 이름이 있어 받지 않은 영상', status: 'skipped', output: `/e2e/videos/${longName(n)}.mp4`, finishedAt: 1_767_322_800 })],
      }),
      drive: async (app) => {
        await btn(app.page, t('action.overwriteAndDownload')).click();
      },
      ready: (p) => modalNamed(p, t('dialog.overwrite.confirm')),
    }),
  ),
  {
    id: 'D4 로그아웃 확인(받는 작업 없음)',
    slug: 'x-dialog-d4-no-jobs',
    ref: 'DC-72 T72.4',
    scenario: () => ({ auth: SIGNED_IN }),
    drive: async (app) => {
      await app.page.locator('header [data-account-button]').click();
      await app.page.getByRole('menuitem', { name: t('account.logout') }).click();
    },
    ready: (p) => modalNamed(p, t('dialog.logout.title')),
  },
  {
    id: '목록(Windows 1024 진법 경계 크기: 1010MiB 받음·1000MiB/s·1023B 완료)',
    slug: 'x-size-boundary-1024',
    ref: 'DC-68 T68.6',
    os: 'windows',
    scenario: () => ({
      auth: SIGNED_IN,
      jobs: [
        job(1, { title: '경계 크기를 받는 영상', status: 'running', progress: prog({ bytes: 1010 * 1024 ** 2, totalBytes: 1023 * 1024 ** 2, speedBps: 1000 * 1024 ** 2 }) }),
        job(2, { title: '경계 크기로 멈춘 영상', status: 'paused', partialBytes: 1010 * 1024, progress: prog() }),
        job(3, { title: '경계 크기로 끝난 영상', status: 'completed', finalBytes: 1023, finishedAt: 1_767_322_000 }),
      ],
    }),
    ready: (p) => p.getByRole('article', { name: jobRowName('경계 크기로 끝난 영상') }),
  },
  {
    id: '홈 가져오기 알림(최근 0개·쿠키 없음)',
    slug: 'x-home-legacy-minimal',
    ref: 'DC-71 T71.6',
    scenario: () => ({ info: { legacyCandidate: { dir: '/e2e/legacy', recentCount: 0, hasCookies: false, cookiesOff: false } } }),
    ready: (p) => p.locator('.legacy-notice'),
  },
  {
    id: '홈 가져오기 알림 + 클립보드 제안(띠 순서)',
    slug: 'x-home-legacy-clipboard',
    ref: 'DC-71 T71.7',
    scenario: () => ({ clipboardLink: CLIP_URL, info: { legacyCandidate: { dir: '/e2e/legacy', recentCount: 3, hasCookies: true, cookiesOff: true } } }),
    ready: (p) => p.locator('.legacy-notice'),
  },
  cardScene('x-home-legacy-card', '홈 가져오기 알림 + 불러온 카드(알림은 카드 아래)', 'DC-71 T71.1·T71.7', R, {
    info: { legacyCandidate: { dir: '/e2e/legacy', recentCount: 3, hasCookies: true, cookiesOff: false } },
  }),
  // ── f5 F5-M2(DC-F5.1·F5.2·F5.7, 사양 features.md §8.3 settings-ask-folder·card-ask-stopped) ──
  {
    id: '설정(받을 때마다 저장 폴더 묻기 켬)',
    slug: 'x-settings-ask-folder',
    ref: 'DC-F5.7',
    scenario: () => ({ auth: SIGNED_IN, settings: { askDownloadFolder: true } }),
    // 스위치에 키보드 포커스(포커스 링, F5-M2 리뷰 D2): 앞 칸에서 Tab으로 들어온다
    drive: async (app, env) => {
      await openSettings(app);
      const sw = app.page.getByRole('switch', { name: t('settings.askFolder') });
      await sw.focus();
      await app.page.keyboard.press('Shift+Tab');
      await app.page.keyboard.press('Tab');
    },
    ready: (p) => p.getByRole('switch', { name: t('settings.askFolder') }),
  },
  // D10 자동 보내기 판(f2 F2-M4): 설정 › 정보 스위치를 켜면 열린다(확인란 없음, 사양 보충 S-3). dialog/*·axe·overflow
  {
    id: 'D10 크래시 보고 동의(자동 보내기 판)',
    slug: 'x-dialog-d10-auto',
    ref: 'DC-F2.4·F2.5',
    scenario: () => ({ auth: SIGNED_IN }),
    drive: async (app) => {
      await openSettings(app);
      await app.page.getByRole('switch', { name: t('settings.crashReportAuto') }).click();
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('crash.consent.titleAuto') }),
  },
  // #347: D10 이번 건 판에서 [개인정보 처리방침]이 브라우저를 열지 못함. 실패는 링크 바로 아래 인라인 Notice(대화상자 안)로 나와
  // 대화상자가 창을 거의 덮는 조건(text-xlarge-w320-h231 등)에서도 가려지지 않는다. 토스트로 내면 대화상자 뒤 층이라 가려진다
  // (toast/behind-modal). dialog/*·axe·overflow·notice
  {
    id: 'D10 크래시 보고 동의(처리방침 링크 실패: 인라인 오류)',
    slug: 'x-dialog-d10-privacy-fail',
    ref: '#347 (patterns.md §1.2 대화상자 안 동작 실패)',
    scenario: (_env, now) => ({ auth: SIGNED_IN, info: { crashNotice: d10Panic(now) } }),
    drive: async (app) => {
      await app.page.locator('.notice-banner').getByRole('button', { name: t('crash.review') }).click();
      const d = app.page.getByRole('alertdialog', { name: t('crash.consent.title') });
      await d.waitFor();
      await app.ctl((c, e) => c.failNext('open_web_page', e), appError('internal'));
      await d.getByRole('link', { name: t('auth.privacy') }).click();
    },
    ready: (p) => p.getByRole('alertdialog', { name: t('crash.consent.title') }).getByRole('alert'),
    core: (p) => p.getByRole('alertdialog', { name: t('crash.consent.title') }).getByRole('alert'),
  },
  // 설정 › 정보: 자동 보내기 켜짐 + 기록 흔적 줄(f2 F2-M4). 스위치 행 axe·one-line·nontext
  {
    id: '설정 정보(자동 보내기 켜짐·흔적 줄)',
    slug: 'x-settings-crash-auto-on',
    ref: 'DC-F2.5·F1.4',
    scenario: (_env, now) => ({
      auth: SIGNED_IN,
      info: { crashReportAuto: true, crashNotice: { crash: { exit: 'unknown', detectedAt: now - 7200 }, acknowledged: true, send: 'sent', autoEligible: false } },
    }),
    drive: async (app) => {
      await openSettings(app);
      await app.page.getByRole('switch', { name: t('settings.crashReportAuto') }).scrollIntoViewIfNeeded();
    },
    ready: (p) => p.getByRole('switch', { name: t('settings.crashReportAuto'), checked: true }),
  },
  // 묻기로 다른 폴더를 골랐는데 그 폴더에 같은 이름 파일이 있다 → 등록하지 않고 멈춘 카드(충돌 안내 + "이번 한 건만" caption)
  {
    id: '카드(묻기 뒤 멈춤: 다른 폴더에 같은 이름 파일)',
    slug: 'x-card-ask-stopped',
    ref: 'DC-F5.1·F5.2',
    scenario: () => ({
      auth: SIGNED_IN,
      resolve: { [R.url]: R },
      settings: { askDownloadFolder: true },
      pickFolder: ASK_FOLDER,
      outputs: { [`${ASK_FOLDER}/${R.suggestedFileName}`]: { exists: true, freeFileName: `${R.suggestedFileName} (1)` } },
    }),
    // Mod+Enter(키보드)로 받는다: 멈춘 뒤 [받기]로 돌아온 포커스의 링이 보인다(DC-F5.6, F5-M2 리뷰 D2)
    drive: async (app, env) => {
      await submitCardByKey(app, env, R.url);
      await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    },
    ready: (p) => p.getByText(t('card.askFolder.once'), { exact: true }),
  },
  // 폴더 창이 열린 동안(돌아오지 않음): [받기] 스피너·aria-busy, 카드 폴더·이름 칸 꺼짐(F5-M2 리뷰 D2)
  {
    id: '카드(묻기 창이 열린 동안)',
    slug: 'x-card-asking',
    ref: 'DC-F5.6',
    scenario: () => ({ auth: SIGNED_IN, resolve: { [R.url]: R }, settings: { askDownloadFolder: true }, pickFolderPending: true }),
    drive: async (app, env) => {
      await submitCardByKey(app, env, R.url);
    },
    ready: (p) => p.locator('button[aria-busy="true"]', { hasText: new RegExp(`^\\s*${t('card.download')}\\s*$`) }),
  },
  // 묻기로 고른 폴더의 재검사가 실패: 카드가 그 폴더를 들고 오류 알림을 보인다(patterns.md §6.5 표 마지막 행, F5-M2 리뷰 D2)
  {
    id: '카드(묻기 뒤 새 폴더 재검사 실패)',
    slug: 'x-card-ask-check-failed',
    ref: 'DC-F5.1',
    scenario: () => ({
      auth: SIGNED_IN,
      resolve: { [R.url]: R },
      settings: { askDownloadFolder: true },
      pickFolder: ASK_FOLDER,
      outputErrors: { [`${ASK_FOLDER}/${R.suggestedFileName}`]: appError('io') },
    }),
    drive: async (app, env) => {
      await submitCardByKey(app, env, R.url);
      await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    },
    ready: (p) => p.getByText(ASK_FOLDER, { exact: true }),
  },
  // 기본 폴더에서는 목록에 있어 막혔지만 묻기가 켜져 [받기]가 열린 카드(다른 폴더로 이번 한 건만, F5-M2 리뷰 D1)
  {
    id: '카드(묻기 켬: 목록에 있음 막힘을 묻기로 넘음)',
    slug: 'x-card-ask-dup',
    ref: 'DC-F5.1',
    scenario: () => ({ ...DUP, auth: SIGNED_IN, resolve: { [R.url]: R }, settings: { askDownloadFolder: true } }),
    drive: async (app, env) => {
      await loadCard(app, R.url);
      await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    },
    ready: (p) => p.locator('#conflict-in-queue'),
  },
  // f7 F7-M3 카드 인라인 예약 펼침(features.md §8.3 card-schedule-open, AC-F7-17): 키보드로 펼쳐 시 칸에 포커스가 있는 자리.
  // 점검 one-line/wrap·layout/select-arrow·sticky/*(펼침 행이 바닥 줄 밑에 가리지 않는가)
  {
    id: '카드(예약 펼침)',
    slug: 'x-card-schedule-open',
    ref: 'DC-F7.11',
    scenario: () => ({ auth: SIGNED_IN, resolve: { [R.url]: R } }),
    drive: async (app, env) => {
      await loadCard(app, R.url);
      await env.tick?.(CHECK_DEBOUNCE_MS + 50);
      const open = btn(app.page, t('card.schedule'));
      await open.and(app.page.locator(':not([aria-disabled="true"])')).waitFor();
      await focusLikeKeyboard(open);
      await app.page.keyboard.press('Enter');
    },
    ready: (p) => p.getByRole('group', { name: t('schedule.group') }).getByRole('combobox', { name: t('schedule.hour') }),
  },
  // 막힌 카드의 [다운로드 예약](DC-34: 막힌 바닥 줄 단추 모두가 이유 한 줄을 가리킨다)은 x-card-dup-job(같은 막힘)이 sticky/reason-hidden으로 함께 본다
  // f7 예약 행·지난 예약 행(features.md §8.3 jobs-scheduled, AC-F7-17): axe·clip/ellipsis-reason
  {
    id: '목록(예약 행·지난 예약 행)',
    slug: 'x-jobs-scheduled',
    ref: 'DC-F7.1·F7.7',
    scenario: (_e, now) => ({
      auth: SIGNED_IN,
      jobs: [
        job(1, { title: '예약한 영상 하나', status: 'queued', scheduledAt: now + 3 * 3600 }),
        job(2, { title: LONG_TITLE, status: 'queued', scheduledAt: now + 20 * 3600 }),
        job(3, { title: '기다리는 영상', status: 'queued' }),
        job(4, { title: '예약을 놓친 영상', status: 'paused', scheduledAt: now - 2 * 3600 }),
      ],
    }),
    ready: (p) => p.getByText(t('job.scheduleMissed.body'), { exact: true }),
  },
  // ── f7 F7-M5(DC-F7.2·F7.3, 사양 features.md §8.3 settings-rate-window): 시간대 켬·적용 중 표시 ──
  // 하네스는 시계를 고정하지 않으므로 지금(KST, 하네스 timezoneId)이 드는 시간대를 장면마다 만든다
  {
    id: '설정(시간대별 속도 제한 켬·적용 중)',
    slug: 'x-settings-rate-window',
    ref: 'DC-F7.2·F7.3',
    scenario: () => ({ auth: SIGNED_IN, settings: { rateWindow: windowAroundNow() } }),
    // 시작 시 칸에 키보드 포커스(포커스 링): 스위치에서 Tab으로 들어온다
    drive: async (app) => {
      await openSettings(app);
      await app.page.getByRole('switch', { name: t('settings.rateWindow') }).focus();
      await app.page.keyboard.press('Tab');
    },
    ready: (p) => p.getByText(t('job.group.rateWindowActive'), { exact: true }),
  },
  {
    id: '목록(시간대 속도 제한 적용 중 + 잠자기 방지)',
    slug: 'x-jobs-rate-window',
    ref: 'DC-F7.3',
    scenario: () => ({
      auth: SIGNED_IN,
      keepAwake: true,
      settings: { rateWindow: windowAroundNow() },
      jobs: [job(1, { title: '받는 영상', status: 'running', progress: prog() }), job(2, { title: '두 번째 영상', status: 'running', progress: prog() })],
    }),
    ready: (p) => p.locator('.group-head .group-note', { hasText: t('job.group.rateWindowActive') }),
  },
];

/** 대화상자(aria-modal)를 글자로 찾는다: role(dialog·alertdialog)과 무관하게 같은 장면이 고치기 전후에 준비된다 */
function modalNamed(p: Page, text: string) {
  return p.locator('[aria-modal="true"]').filter({ hasText: text });
}

/** 합성 긴 파일 이름(확장자 제외 n자): 낱말 사이 공백이 거의 없는 이름도 감겨야 한다(overflow-wrap: anywhere) */
function longName(n: number) {
  const unit = '아주긴합성파일이름_';
  return unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
}

/** 지금(KST)이 든 세 시간 시간대(시작은 15분 칸, 한 시간 앞), 값 5MB/s. 장면을 여는 순간에 만든다 */
function windowAroundNow() {
  const kstMinute = (Math.floor(Date.now() / 60_000) + 540) % 1440;
  const start = (Math.floor(kstMinute / 15) * 15 - 60 + 1440) % 1440;
  return { enabled: true, start, end: (start + 180) % 1440, totalRateLimit: 5_000_000 };
}
