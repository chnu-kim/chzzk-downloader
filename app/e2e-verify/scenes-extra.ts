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
import { job, MY_CHANNEL_ID, OTHER_CHANNEL_ID, SAME_PREFIX_TITLES } from '../src/test/jobFixtures';
import { CHECK_DEBOUNCE_MS, t } from '../e2e/copy';
import type { App } from '../e2e/fixtures';
import type { Scenario } from '../e2e/mock/backend';
import { zoomEditor, type Env } from '../e2e/screens-data';
import { jobRowName } from '../src/test/jobRow';
import type { Hook } from './ipc-hook';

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
const done = (id: number, title: string): JobDto => job(id, { title, status: 'completed', finalBytes: 3_000_000_000, finishedAt: 1_767_322_000 + id });

/**
 * 입력칸에 사용자처럼 포커스를 준다(Tab·클릭과 같은 브라우저 포커스 스크롤: `.main`의 scroll-padding을 지킨다).
 * Playwright `fill`만 쓰면 그 자체의 스크롤(프로토콜 scrollIntoViewIfNeeded)이 scroll-padding을 보지 않아, 칸이 고정 바닥 줄 밑에
 * 걸치고 카드 머리 ✕가 주소 줄 밑에 몇 px만 남는 사용자에게 없는 자리에서 멈췄다(M7 리뷰 D1·D7, 탐침 기록은 app.md 구현 중 변경 158).
 * 포커스로 이미 보이면 뒤의 `fill`은 스크롤하지 않는다
 */
async function focusLikeKeyboard(field: Locator) {
  await field.evaluate((el) => (el as HTMLElement).focus());
}

/** 라디오를 키보드처럼 고른다: focus()로 scroll-padding을 지켜 스크롤한 뒤 Space */
async function selectRadioLikeKeyboard(app: App, name: string) {
  const radio = app.page.locator('.video-card').getByRole('radio', { name });
  await focusLikeKeyboard(radio);
  await app.page.keyboard.press('Space');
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

const DUP: Partial<Scenario> = { jobs: [job(1, { title: R.meta.title, status: 'queued', output: `/e2e/videos/${R.suggestedFileName}.mp4` })] };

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
    id: '설정 고급(쿠키 둘 다 필요)',
    slug: 'x-settings-cookie-both-required',
    ref: 'DF-50',
    scenario: () => ({}),
    drive: async (app) => {
      await openSettings(app);
      await app.page.locator('summary', { hasText: t('settings.advanced') }).click();
      await app.page.getByLabel('NID_AUT', { exact: true }).fill('합성값');
      await app.page.getByRole('button', { name: t('common.save'), exact: true }).last().click();
    },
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
    ready: (p) => p.getByRole('dialog', { name: t('dialog.leave.title', { name: '맡긴 채널' }) }),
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
];
