// 검증 하네스가 더하는 장면. 커밋 장면 데이터(e2e/screens-data.ts SCREENS)에 없는 상태를 1단계 결함이 요구하는 만큼만 더한다.
// 데이터는 모두 합성(src/test/fixtures·jobFixtures, 실제 채널·영상 값 아님). 1단계 보충 장면(e2e-capture/scenes.ts·extra-scenes.ts)의
// 강제 방법을 옮겼다(그 도구는 커밋하지 않으므로 import하지 않고 이 파일에 둔다). 장면마다 어느 결함을 위한 것인지 `ref`에 적는다.
//
// 갤러리(gallery.html): 넣는다. 근거 — 1단계 결함 8개(DF-77·78·79·81·82·83·84·85)가 갤러리에서만 재현됐고, 갤러리는 앱과 같은
// ui/ 컴포넌트를 상태 매트릭스로 그린 것이라(Gallery.svelte 머리 주석) 컴포넌트 상태 구별·비텍스트 대비를 한 화면에서 모두 잴 수 있다.
// 갤러리 고유 배치(g-*, 섹션 제목·견본 틀)는 앱 화면이 아니므로 rules.ts 허용 목록에서 갤러리 장면만 좁게 거른다.
import type { Locator, Page } from '@playwright/test';
import type { AppError, AuthStatusDto, ErrorCode, JobDto, Os, ResolvedDto } from '../src/lib/bindings';
import { liveResolved, resolved, vodResolved } from '../src/test/fixtures';
import { job, liveProg, MY_CHANNEL_ID, OTHER_CHANNEL_ID, prog } from '../src/test/jobFixtures';
import { CHECK_DEBOUNCE_MS, t } from '../e2e/copy';
import type { App } from '../e2e/fixtures';
import type { Scenario } from '../e2e/mock/backend';
import type { Env } from '../e2e/screens-data';
import type { Hook } from './ipc-hook';
import { CLOCK_START_MS, CLOCK_YEAR_END_MS } from './flows';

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
const done = (id: number, title: string): JobDto => job(id, { title, status: 'completed', finalBytes: 3_000_000_000, finishedAt: 1_767_322_000 + id });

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

export const EXTRA_SCENES: VScene[] = [
  // ── DF-07(720에서 받기가 막힌 이유가 바닥 고정 줄 아래로 숨음)·DF-13(macOS ⌘⏎ 배지) ──
  cardScene('x-card-dup-job', '카드(충돌: 이미 목록에 있음)', 'DF-07', R, DUP, undefined, undefined, 'conflict-in-queue'),
  cardScene('x-card-dup-job-macos', '카드(충돌: 이미 목록에 있음, macOS 표기)', 'DF-13', R, DUP, 'macos', undefined, 'conflict-in-queue'),
  cardScene('x-card-name-empty', '카드(이름 비움 → [받기] 막힘)', 'DF-07', R, {}, undefined, async (app, env) => {
    await app.page.getByRole('textbox', { name: t('filename.label') }).fill('');
    await env.tick?.(CHECK_DEBOUNCE_MS + 50);
    // 이름 검사(디바운스)가 끝나 [받기]가 막힐 때까지
    await app.page.getByRole('region', { name: R.meta.title }).locator('[aria-disabled="true"], button:disabled').first().waitFor();
  }),
  cardScene('x-card-partial-recording-nofree', '카드(충돌: 받다 만 녹화, 번호 이름 없음)', 'DF-07', LIVE, {
    outputs: { [LIVE.suggestedFileName]: { partial: { bytes: 1_288_490_189, sameJob: false, recording: true }, freeFileName: null } },
  }, undefined, undefined, 'conflict-no-free-name'),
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
  // ── UI 개편 M3(DC-35 T35.8): 소유권 확인 못 함 카드([다시 시도])·편집자 목록 실패(목록 자리 danger + [다시 시도]) ──
  cardScene('x-card-own-unknown', '카드(소유권 확인 못 함)', 'DF-09', OWN_UNKNOWN),
  {
    id: '설정(편집자 목록 불러오기 실패)',
    slug: 'x-settings-editors-loadfail',
    ref: 'DF-43',
    scenario: () => ({ auth: SIGNED_IN, fail: { editors_list: appError('network') } }),
    drive: openSettings,
    ready: (p) => p.getByText(t('editors.loadFailed'), { exact: true }),
  },
  // ── DF-X13(다크에서 카드 위 토스트 경계) ──
  // 복사 성공은 이제 토스트가 아니라 낭독뿐이다(DC-16 T16.2). 예전에도 정보 토스트는 다음 토스트가 바로 대체해 보이는 것은 지우기 토스트였다
  {
    id: '토스트 두 장(복사 성공 → 지우기)',
    slug: 'x-toast-stack',
    ref: 'DF-X13',
    scenario: () => ({ jobs: [done(1, '받은 영상 하나'), done(2, '받은 영상 둘')] }),
    drive: async (app) => {
      await fixClipboard(app, true);
      await openMenu(app, '받은 영상 하나');
      await app.page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
      await openMenu(app, '받은 영상 둘');
      await app.page.getByRole('menuitem', { name: t('action.remove') }).click();
    },
    ready: (p) => toast(p).first(),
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
    id: '설정 계정 절(계정 단추로 진입, 마지막 확인 방금)',
    slug: 'settings-account',
    ref: 'DC-05',
    scenario: () => ({ auth: { ...SIGNED_IN, verifiedAt: Math.floor(CLOCK_START_MS / 1000) - 30 } }),
    drive: async (app) => {
      await app.page.locator('header [data-account-button]').click();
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
    ready: (p) => p.locator('button[aria-busy="true"]', { hasText: t('card.download') }),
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

/** 지금(KST)이 든 세 시간 시간대(시작은 15분 칸, 한 시간 앞), 값 5MB/s. 장면을 여는 순간에 만든다 */
function windowAroundNow() {
  const kstMinute = (Math.floor(Date.now() / 60_000) + 540) % 1440;
  const start = (Math.floor(kstMinute / 15) * 15 - 60 + 1440) % 1440;
  return { enabled: true, start, end: (start + 180) % 1440, totalRateLimit: 5_000_000 };
}
