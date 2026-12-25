// 웹 페이지용 앱 화면 그림(ADR-0040, docs/design/system/web.md §10). app-shots.mjs가 app/의 Playwright로 돈다(설정 app-shots.config.mjs).
// 실제 앱(app/dist) + 가짜 백엔드 시나리오(app/e2e/screens-data.ts의 합성 데이터)로 찍는다. 앱 코드는 바꾸지 않는다.
//
// 그림마다 라이트·다크 두 벌을 기기 배율 2.5로 찍어 WebP로 worker/assets/<이름>-<light|dark>.webp에 쓴다(파일 픽셀 = CSS 크기 × 2.5).
// 2.5인 까닭(사이트 개편 5회차): 히어로는 틀 폭 1120, 홈·문서 그림은 800까지 그려 배율 2 파일로는 고해상도(DPR 2) 화면에서 늘어나 흐렸다.
// CSS 크기는 모두 짝수라 파일 픽셀이 정수다
// OS는 모두 Windows다(단축키 표시가 Ctrl, 캡션이 "Windows 화면"). 시계는 고정 시각이라 남은 시간 같은 글자가 실행마다 같다.
// 시나리오에서 바꾸는 것은 셋이다: 업데이트 안내 줄을 끈다(그림 속 가짜 버전 번호가 사이트 버전과 헷갈린다),
// 저장 폴더를 Windows 모양의 합성 경로로 바꾼다(가짜 백엔드 기본값은 /e2e/videos라 Windows 화면과 맞지 않는다),
// 로그인한 채널 이름을 모든 그림이 같이 쓰는 예시 채널로 바꾼다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { LOADER_DELAY_MS } from '../../app/e2e/copy';
import { expect, test } from '../../app/e2e/fixtures';
import { SCREENS, scenarioFor, type Env, type Screen } from '../../app/e2e/screens-data';
import { resolved } from '../../app/src/test/fixtures';
import { hlsProg, job, prog } from '../../app/src/test/jobFixtures';
import { jobRowName } from '../../app/src/test/jobRow';

/** 그림 표. clip은 CSS 픽셀이다. 크기는 spec §8.1 표이고 worker-gen.mjs SHOT_SIZES와 같아야 한다 */
interface Shot {
  name: string;
  /** 찍을 장면(app/e2e/screens-data.ts SCREENS 장면 또는 아래 웹 그림 전용 장면) */
  scene: Screen;
  viewport: { width: number; height: number };
  clip: { x: number; y: number; width: number; height: number };
  /** 그림 안에 통째로 들어와야 하는 요소(선택자, 앞에서부터 n개). 앱 배치가 바뀌어 잘림이 어긋나면 촬영이 실패한다 */
  inside: { selector: string; count: number }[];
  /** 그림 안에 있어야 하는 글자(대체 글과 그림이 어긋나지 않게: 대표 상태 행이 실제로 찍혔는지 본다) */
  texts?: string[];
  /** 그림에서 비울 요소(visibility: hidden, 자리는 그대로). 펼친 메뉴가 그 아래 단추를 반쯤 가려 깨진 화면처럼 보이는 것을 막는다 */
  hide?: string[];
}

const bySlug = (slug: string) => {
  const s = SCREENS.find((x) => x.slug === slug);
  if (!s) throw new Error(`screens-data.ts에 ${slug} 장면이 없다`);
  return s;
};

// ---- 웹 그림 전용 장면(사이트 개편 K5): 첫 방문자가 보는 그림은 문제 상태가 아니라 대표 상태(받는 중·완료·대기)다 ----
// 합성 제목·채널(실제 방송 아님). 받다 만 작업(중단·실패)이 없어 ‘이어받기’ 띠도 나오지 않는다
/** 모든 그림의 예시 채널 이름(그림끼리 같은 이름이고 채우지 않은 자리표시처럼 보이지 않는다) */
const CHANNEL = '예시 채널';
const TITLES = {
  a: '금요 저녁 방송 - 신작 게임 첫 플레이 (1부)',
  b: '주말 합동 방송 다시보기',
  c: '새벽 노래 방송 하이라이트',
  d: '목요 토크 방송 다시보기',
  e: '오늘의 명장면 클립',
} as const;
/**
 * 창 폭. 앱 창의 최소 폭이 720이라(app/src-tauri/tauri.conf.json minWidth) 히어로 넓은 판을 뺀 모든 그림을 720 창에서 찍는다.
 * 휴대폰·좁은 화면도 같은 그림을 원래 크기 그대로 보이고 웹이 가로로 밀어 보게 한다(site.css .shot-scroll, 사이트 개편 6회차).
 * 예전 휴대폰 판(창 왼쪽 300만 잘라 낸 판)은 본문이 가리키는 오른쪽 단추와 글자를 잘라 내서 지웠다(phone-figure-crop-*)
 */
const APP_MIN_W = 720;
/**
 * 720 창 그림의 가로 잘림: 창 가장자리 여백(20) 중 바깥 8을 뺀 x 8부터 704 폭. 카드·머리줄은 모두 이 안에 통째로 든다(inside 검사).
 * 704인 까닭: 1024 노트북 폭의 문서 본문 열이 712라 그림을 줄이지 않고 원래 크기(1배) 이상으로 보인다(desktop-figure-text-too-small)
 */
const APP_X = 8;
const APP_W = 704;
/** 다운로드 목록(720 창): 머리줄부터 넷째 행(완료) 카드 바닥(722) 아래 8까지 */
const CLIP_JOBS_H = 730;
/** 구간 카드(720 창): 머리줄부터 카드 바닥(660) 아래 8까지 */
const CLIP_RANGE_H = 668;
/** 설정 넓은 판: 받기 묶음 카드(파일 이름 규칙 행과 예시 줄까지) 바닥 아래 여백까지(짝수). 행 중간에서 끊기지 않는다(2026-12-17 캡처 검토) */
const CLIP_SETTINGS_H = 888;
/** 로그인 화면(720 창): 머리줄부터 로그인 패널 바닥(404) 아래 8까지 */
const CLIP_LOGIN_H = 412;
/** 계정 메뉴(720 창): 머리줄부터 펼친 메뉴 아래까지. 앱의 채널 이름을 누르면 [로그아웃…] 메뉴가 열린다(AccountSlot.svelte) */
const CLIP_ACCOUNT_H = 148;
/** 랜딩 기능 줄 잘라 보기(720 창 좌표): 폭 680, 구간 편집 화면은 타임라인 눈금 위 16부터 구간 길이 아래까지(그 위 도움말 줄은 비운다), 받는 중 카드는 카드 둘 둘레에 앱 바탕 12를 둔다(묶음 제목은 비운다) */
const CROP_W = 680;
const CROP_RANGE_Y = 692;
const CROP_RANGE_H = 208;
const CROP_JOBS_Y = 198;
const CROP_JOBS_H = 268;
/**
 * 휴대폰 판(이름 끝 -narrow, 2026-12-25): 앱을 좁은 창에서 다시 배치해 찍은 그림이다. 앱은 큰 글자 설정(Windows 텍스트 225%)에서 CSS 폭 320까지
 * 이 배치로 그리므로(app/e2e/gallery.spec.ts) 잘라 낸 것도 줄인 것도 아니다. 316은 360 휴대폰의 본문 폭(318) 안에 든다.
 * 편집자 목록만 340 창의 카드 폭(300)이다: 390 휴대폰의 랜딩 카드(왼쪽 안쪽 여백 24)에서 좌우 여백이 같다
 */
const NARROW_VW = 320;
const NARROW_X = 2;
const NARROW_W = 316;
/** 그림 속 앱 글자의 최소 크기(CSS px). 웹이 그림을 원래 크기 이상으로만 그리므로 화면에서도 이 크기 아래로 내려가지 않는다 */
const MIN_TEXT_PX = 12;
/** 기기 배율(파일 픽셀 = CSS 크기 × 2.5, app-shots.config.mjs·worker-gen SHOT_SCALE과 같다) */
const SCALE = 2.5;
/**
 * 완료 시각: 촬영 시계(T0, 방송 다음 날 2026. 10. 4. 오후 10:30) 바로 전인 같은 날 오후 9:47(shot-sample-data-placeholder:
 * 예전 값은 T0보다 뒤인 1월 1일 오전 8:00이라 기본값처럼 보였다)
 */
const FINISHED_AT = 1_791_118_020;
/** 남은 시간 = 남은 크기 ÷ 속도(shot-sample-eta-mismatch: 합성 값끼리 계산이 맞게) */
const withEta = (p: ReturnType<typeof prog>): ReturnType<typeof prog> => {
  const total = p.totalBytes ?? p.totalBytesEstimate;
  return total === null || p.speedBps === null ? p : { ...p, etaSecs: Math.round((total - p.bytes) / p.speedBps) };
};
/**
 * 조각으로 받는 행: 받은 크기를 조각 진행률(1,210/5,580 ≈ 21.7%)과 같은 비율로 둔다(shot-progress-percent-mismatch: 1.2GB / 약 5.1GB = 23.5%가
 * 21%와 어긋났다). 남은 시간은 withEta가 다시 계산한다
 */
const HLS_TOTAL = 5_476_083_302;
const hlsHero = () => hlsProg({ bytes: Math.round((HLS_TOTAL * 1210) / 5580), totalBytesEstimate: HLS_TOTAL });
/** 넓은 판: 받는 중 둘(진행 막대·속도·남은 시간) → 대기 하나 → 완료 하나. 마지막 카드가 그림 안에서 끝난다(카드 머리만 보이다 잘리지 않게) */
const HERO_WIDE: Screen = {
  id: '웹 히어로(넓은 판)',
  slug: 'web-hero-wide',
  scenario: () => ({
    jobs: [
      job(1, { title: TITLES.a, channelName: CHANNEL, status: 'running', progress: withEta(prog()) }),
      job(2, { title: TITLES.b, channelName: CHANNEL, status: 'running', playbackKind: 'liveRewindHls', progress: withEta(hlsHero()) }),
      job(3, { title: TITLES.c, channelName: CHANNEL, status: 'queued' }),
      job(5, { title: TITLES.e, channelName: CHANNEL, kind: 'clip', qualityLabel: '720p', status: 'completed', finalBytes: 52_428_800, finishedAt: FINISHED_AT }),
    ],
  }),
  ready: (p) => p.getByRole('article', { name: jobRowName(TITLES.a) }),
};
/** 랜딩 ‘끊겨도 이어서’: 받다가 멈춘 영상 둘(멈춘 자리의 진행 막대와 받은 크기) */
const RESUME: Screen = {
  ...HERO_WIDE,
  id: '웹 이어받기',
  slug: 'web-resume',
  scenario: () => ({
    jobs: [
      job(1, { title: TITLES.a, channelName: CHANNEL, status: 'paused', progress: null, partialBytes: 2_362_232_013, partialTotalBytes: 4_294_967_296 }),
      job(2, { title: TITLES.b, channelName: CHANNEL, status: 'paused', playbackKind: 'liveRewindHls', progress: null, partialBytes: 1_187_466_300, partialTotalBytes: HLS_TOTAL }),
    ],
  }),
};
/** 구간 카드: app 장면 card-range의 동작 그대로, 파일 이름 머리 날짜를 방송일(2026. 10. 3.)과 맞춘 영상 정보로 */
const RANGE_BASE = bySlug('card-range');
// 파일 이름은 기본 규칙({prefix} {channel} - {title})대로 만든 전체 제목이다(문서가 말하는 규칙과 그림이 같다).
// 제목은 히어로 첫 영상과 같은 예시 방송이고(shot-sample-data-placeholder), 480p에도 예상 크기가 보이게 비트레이트를 준다(문서: 길이를 알면 화질마다 예상 크기)
const RANGE_BASE_R = resolved();
const RANGE_R = resolved({
  meta: { ...RANGE_BASE_R.meta, channelName: CHANNEL, title: TITLES.a },
  qualities: RANGE_BASE_R.qualities.map((q) => (q.bandwidth === null ? { ...q, bandwidth: 1_500_000 } : q)),
  suggestedFileName: `[261003] ${CHANNEL} - ${TITLES.a}`,
});
const RANGE: Screen = {
  ...RANGE_BASE,
  slug: 'web-range',
  scenario: () => ({ resolve: { [RANGE_R.url]: RANGE_R } }),
  ready: (p) => p.getByText(/\(0\.10\.00~2\.30\.00\)/).first(),
};
/** 랜딩 ‘필요한 구간만’: 시작·끝을 정하는 구간 편집 화면의 타임라인과 시각 칸(재생 전). 휴대폰 폭(326)에서도 손잡이 둘과 시각 칸 둘이 모두 보이게 앞쪽 40분을 고른다 */
const RANGE_EDITOR: Screen = {
  ...bySlug('editor-idle'),
  slug: 'web-range-editor',
  scenario: (env, now) => ({ ...bySlug('editor-idle').scenario(env, now), resolve: { [RANGE_R.url]: RANGE_R } }),
  drive: async (app, env) => {
    await bySlug('editor-idle').drive?.(app, env);
    await app.page.getByRole('textbox', { name: '시작 시각' }).fill('0:20:00');
    await app.page.getByRole('textbox', { name: '끝 시각' }).fill('1:00:00');
    await app.page.getByRole('textbox', { name: '끝 시각' }).blur();
  },
  ready: (p) => p.locator('.range-length'),
};
/** 구간만 받기 문서의 ‘시작 찍기·끝 찍기’: 영상을 보며 두 곳을 찍은 구간 편집 화면(찍기 버튼은 영상이 열려 있을 때만 눌린다) */
const MARK: Screen = {
  ...bySlug('editor-coupled'),
  slug: 'web-mark',
  scenario: (env, now) => ({ ...bySlug('editor-coupled').scenario(env, now), resolve: { [RANGE_R.url]: RANGE_R } }),
};
const SETTINGS: Screen = bySlug('settings-windows');
/** 처음 쓰기 문서의 로그인 화면(로그인하지 않은 앱의 첫 화면) */
const LOGIN: Screen = { ...bySlug('login-idle'), slug: 'web-login' };
/** 랜딩 ‘편집자와 함께’: 설정의 편집자 묶음 */
const EDITORS: Screen = {
  ...bySlug('settings-editors'),
  slug: 'web-editors',
  scenario: (env, now) => {
    const base = bySlug('settings-editors').scenario(env, now);
    const e = base.editors;
    // 초대 주소를 만들기 전, 편집자 둘이 모두 등록된 상태
    return e === undefined ? base : { ...base, editors: { ...e, editors: e.editors.map((x) => ({ ...x, status: 'active' as const })) } };
  },
  drive: async (app) => {
    await app.page.getByRole('button', { name: '설정', exact: true }).click();
    // 편집자 묶음의 첫 행이 창 위쪽(고정 머리줄 아래)에 오게 한다
    await app.page.getByRole('button', { name: '초대 주소 만들기' }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  },
  ready: (p) => p.getByRole('button', { name: '초대 주소 만들기' }),
};
/** 계정과 기기 문서: 머리줄의 채널 이름을 눌러 연 계정 메뉴. 로그인 상태는 설정 장면과 같다 */
const ACCOUNT: Screen = {
  ...HERO_WIDE,
  id: '웹 계정 메뉴',
  slug: 'web-account',
  scenario: (env, now) => ({ ...HERO_WIDE.scenario(env, now), auth: SETTINGS.scenario(env, now).auth }),
  drive: async (app) => {
    await app.page.getByRole('button', { name: CHANNEL }).click();
  },
  ready: (p) => p.getByRole('menuitem', { name: '로그아웃…' }),
};

export const SHOTS: Shot[] = [
  // 다운로드 목록(720 창): 랜딩 히어로(바탕판 위 앱 창)·/docs/jobs. 1200 이상 넓은 판(960 창)은 2026-12-17에 뺐다(히어로를 글 옆 바탕판으로)
  { name: 'shot-jobs', scene: HERO_WIDE, viewport: { width: APP_MIN_W, height: 900 }, clip: { x: APP_X, y: 0, width: APP_W, height: CLIP_JOBS_H }, inside: [{ selector: 'form.urlbar', count: 1 }, { selector: 'article', count: 4 }], texts: [TITLES.a, TITLES.b, TITLES.c, TITLES.e] },
  // 랜딩 기능·/docs/range·/docs/download: 구간과 화질을 고른 카드(머리줄부터 카드 끝까지)
  { name: 'shot-range', scene: RANGE, viewport: { width: APP_MIN_W, height: 900 }, clip: { x: APP_X, y: 0, width: APP_W, height: CLIP_RANGE_H }, inside: [{ selector: '.video-card', count: 1 }] },
  // 랜딩 기능 줄(부분 잘라 보기, 2026-12-17): 구간 편집 화면의 타임라인·시각 칸과 다운로드 목록의 받는 중 카드 둘. 카드 왼쪽 여백 12 안쪽 680 폭
  { name: 'shot-range-card', scene: RANGE_EDITOR, viewport: { width: APP_MIN_W, height: 900 }, clip: { x: 0, y: CROP_RANGE_Y, width: CROP_W, height: CROP_RANGE_H }, inside: [], texts: ['시작 시각', '끝 시각'], hide: ['[role="dialog"] .help'] },
  { name: 'shot-jobs-active', scene: RESUME, viewport: { width: APP_MIN_W, height: 900 }, clip: { x: APP_X, y: CROP_JOBS_Y, width: CROP_W, height: CROP_JOBS_H }, inside: [], texts: [TITLES.a, TITLES.b], hide: ['.list h3', 'article button'] },
  { name: 'shot-editors', scene: EDITORS, viewport: { width: APP_MIN_W, height: 900 }, clip: { x: APP_X + 12, y: 442, width: CROP_W, height: 158 }, inside: [], texts: ["편집자 하나", "편집자 둘"] },
  { name: 'shot-editors-narrow', scene: EDITORS, viewport: { width: 340, height: 900 }, clip: { x: 20, y: 426, width: 300, height: 190 }, inside: [], texts: ["편집자 하나", "편집자 둘"] },
  // /docs/settings: 설정 목록 위쪽
  { name: 'shot-settings', scene: SETTINGS, viewport: { width: APP_MIN_W, height: 900 }, clip: { x: APP_X, y: 0, width: APP_W, height: CLIP_SETTINGS_H }, inside: [{ selector: 'h1', count: 1 }, { selector: 'section.surface', count: 1 }] },
  // /docs/start: 로그인 화면
  { name: 'shot-login', scene: LOGIN, viewport: { width: APP_MIN_W, height: 600 }, clip: { x: APP_X, y: 0, width: APP_W, height: CLIP_LOGIN_H }, inside: [{ selector: 'h1, h2', count: 1 }, { selector: 'main button', count: 1 }], texts: ['치지직으로 로그인'] },
  { name: 'shot-login-narrow', scene: LOGIN, viewport: { width: NARROW_VW, height: 600 }, clip: { x: NARROW_X, y: 0, width: NARROW_W, height: 494 }, inside: [{ selector: 'h1, h2', count: 1 }, { selector: 'main button', count: 1 }, { selector: 'section.surface', count: 1 }], texts: ['치지직으로 로그인'] },
  // /docs/range: 구간 편집 화면의 재생 줄(찍기 버튼 둘)과 타임라인
  { name: 'shot-mark', scene: MARK, viewport: { width: APP_MIN_W, height: 720 }, clip: { x: APP_X, y: 352, width: APP_W, height: 288 }, inside: [{ selector: '[data-timeline]', count: 1 }], texts: ['시작 찍기', '끝 찍기'] },
  { name: 'shot-mark-narrow', scene: MARK, viewport: { width: NARROW_VW, height: 900 }, clip: { x: NARROW_X, y: 305, width: NARROW_W, height: 306 }, inside: [{ selector: '[data-timeline]', count: 1 }], texts: ['시작 찍기', '끝 찍기'] },
  // /docs/account: 펼친 계정 메뉴
  { name: 'shot-account', scene: ACCOUNT, viewport: { width: APP_MIN_W, height: 600 }, clip: { x: APP_X, y: 0, width: APP_W, height: CLIP_ACCOUNT_H }, inside: [{ selector: '[role="menu"]', count: 1 }], texts: [CHANNEL, '로그아웃…'] },
];

/** WebP 품질(0~1). 글자 가장자리가 번지지 않는 값 중 예산(합계 800 KiB) 안에 드는 값(6회차 그림 여섯에서 0.9 → 0.88) */
const QUALITY = 0.88;
const T0 = new Date('2026-10-04T22:30:00+09:00');
const NOW = Math.floor(T0.getTime() / 1000);
const ASSETS = new URL('../assets/', import.meta.url);
const PNG_DIR = new URL('../../target/app-shots/png/', import.meta.url);
const SYNTHETIC_FOLDER = 'D:\\동영상';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: T0 });
  // 전체 Chrome은 파비콘을 스스로 요청한다(앱 dist에 없다): 빈 응답으로 막아 console.error가 생기지 않게 한다
  await page.route('**/favicon.ico', (r) => r.fulfill({ status: 204, body: '' }));
});

for (const shot of SHOTS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${shot.name}-${scheme}`, async ({ app, browser }) => {
      const { page } = app;
      await page.setViewportSize(shot.viewport);
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'none', reducedMotion: 'reduce' });
      const screen: Screen = { ...shot.scene, os: 'windows' };
      const env: Env = { name: '웹 그림', vp: shot.viewport, scheme, os: 'windows', tick: (ms) => page.clock.runFor(ms) };
      await page.clock.pauseAt(new Date(T0.getTime() + 1000));
      const base = scenarioFor(screen, env, NOW);
      // 로그인한 채널 이름도 예시 채널(설정 그림의 계정 줄)
      const auth = base.auth === undefined ? undefined : { ...base.auth, channelName: CHANNEL, verifiedAt: NOW - 600 };
      await app.open({ ...base, auth, update: undefined, settings: { ...base.settings, downloadFolder: SYNTHETIC_FOLDER, effectiveDownloadFolder: SYNTHETIC_FOLDER } });
      await screen.drive?.(app, env);
      await page.clock.runFor(LOADER_DELAY_MS + 100);
      await screen.ready(page).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.clock.runFor(500);

      expect(await page.evaluate(() => devicePixelRatio), '기기 배율 2.5').toBe(SCALE);
      // 잘림 값 재기(APP_SHOTS_MEASURE=1): 요소 상자를 찍고 전체 화면만 남긴다(그림 파일은 쓰지 않는다)
      if (process.env.APP_SHOTS_MEASURE === '1') {
        const sel = ['form.urlbar', '.list h2', 'article', '.video-card', 'h1', 'h2', 'main button', 'section.surface', '[role="menu"]', 'header', '[data-timeline]', '.track', '.range-length', 'dialog input', '[role="dialog"] input', '[role="dialog"] button', '.stage'];
        const rects = await page.evaluate((ss) => ss.map((q) => [q, [...document.querySelectorAll(q)].slice(0, 4).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; })]), sel);
        console.log(`measure ${shot.name}-${scheme} ${JSON.stringify(rects)}`);
        mkdirSync(PNG_DIR, { recursive: true });
        writeFileSync(new URL(`${shot.name}-${scheme}-full.png`, PNG_DIR), await page.screenshot({ type: 'png', fullPage: true, animations: 'disabled', caret: 'hide' }));
        return;
      }
      if (shot.hide !== undefined) await page.addStyleTag({ content: `${shot.hide.join(', ')} { visibility: hidden !important; }` });
      // 잘림 안에 통째로 있어야 하는 요소
      for (const { selector, count } of shot.inside) {
        const boxes = await page.locator(selector).evaluateAll((els, n) => els.slice(0, n).map((e) => e.getBoundingClientRect().toJSON() as DOMRect), count);
        expect(boxes.length, `${selector} ${count}개`).toBe(count);
        for (const b of boxes) {
          const c = shot.clip;
          const inX = b.left >= c.x && b.right <= c.x + c.width;
          expect(inX && b.top >= c.y && b.bottom <= c.y + c.height, `${selector}이(가) 잘림 안에 있다: ${JSON.stringify(b)}`).toBe(true);
        }
      }
      // 그림 속 가장 작은 글자(desktop-figure-text-too-small): 잘림 안에 보이는 글자 조각의 글자 크기 중 최솟값이 MIN_TEXT_PX 이상
      const minText = await page.evaluate((c) => {
        let min = Infinity;
        let where = '';
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
          if ((n.textContent ?? '').trim() === '' || n.parentElement === null) continue;
          const cs = getComputedStyle(n.parentElement);
          if (cs.visibility === 'hidden' || n.parentElement.closest('.sr-only, [aria-hidden="true"]') !== null) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          const seen = [...range.getClientRects()].some((r) => r.width > 0 && r.height > 0 && r.right > c.x && r.left < c.x + c.width && r.bottom > c.y && r.top < c.y + c.height);
          if (!seen) continue;
          const px = parseFloat(cs.fontSize);
          if (px < min) {
            min = px;
            where = (n.textContent ?? '').trim().slice(0, 20);
          }
        }
        return { min, where };
      }, shot.clip);
      console.log(`${shot.name}-${scheme}: 가장 작은 글자 ${minText.min}px("${minText.where}")`);
      expect(minText.min, `그림 속 가장 작은 글자("${minText.where}")`).toBeGreaterThanOrEqual(MIN_TEXT_PX);
      // 그림 속 글자 검사: 실제 치지직 주소가 아닌 합성 번호만, 업데이트 줄 없음
      const text = await page.evaluate(() => document.body.innerText);
      for (const t of shot.texts ?? []) expect(text, `그림 글자 ${t}`).toContain(t);
      expect(text).not.toContain('9.9.9');
      expect(text).not.toContain('/e2e/');

      mkdirSync(PNG_DIR, { recursive: true });
      // 잘림을 정할 때 보는 전체 화면(체크인하지 않는다)
      writeFileSync(new URL(`${shot.name}-${scheme}-full.png`, PNG_DIR), await page.screenshot({ type: 'png', fullPage: true, animations: 'disabled', caret: 'hide' }));
      const png = await page.screenshot({ type: 'png', clip: shot.clip, animations: 'disabled', caret: 'hide' });
      writeFileSync(new URL(`${shot.name}-${scheme}.png`, PNG_DIR), png);

      // WebP 인코딩은 빈 페이지의 캔버스에서 한다(앱 페이지의 CSP·오류 감시와 떨어뜨린다)
      const enc = await browser.newPage();
      try {
        const out = await enc.evaluate(
          async ([b64, q]) => {
            const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
            const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = new OffscreenCanvas(bmp.width, bmp.height);
            // 불투명 캔버스: 알파 청크 없는 VP8(손실) 하나로 나온다(화면 그림에는 투명한 곳이 없다)
            canvas.getContext('2d', { alpha: false })!.drawImage(bmp, 0, 0);
            const blob = await canvas.convertToBlob({ type: 'image/webp', quality: q });
            const buf = new Uint8Array(await blob.arrayBuffer());
            let s = '';
            for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
            return { type: blob.type, w: bmp.width, h: bmp.height, b64: btoa(s) };
          },
          [png.toString('base64'), QUALITY] as const,
        );
        expect(out.type).toBe('image/webp');
        expect([out.w, out.h], '파일 픽셀 = CSS 크기 × 2.5').toEqual([shot.clip.width * SCALE, shot.clip.height * SCALE]);
        writeFileSync(new URL(`${shot.name}-${scheme}.webp`, ASSETS), Buffer.from(out.b64, 'base64'));
      } finally {
        await enc.close();
      }
    });
  }
}
