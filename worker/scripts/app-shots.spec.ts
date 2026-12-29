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
import { CHECK_DEBOUNCE_MS, LOADER_DELAY_MS, t } from '../../app/e2e/copy';
import { expect, openJobs, test } from '../../app/e2e/fixtures';
import { downloadGo, downloadWindow, SCREENS, scenarioFor, type App, type Env, type Screen } from '../../app/e2e/screens-data';
import { libraryRecord } from '../../app/src/test/fixtures';
import { job, prog } from '../../app/src/test/jobFixtures';
import { jobRowName } from '../../app/src/test/jobRow';
import { CHANNEL, CHANNEL_ID, channelScene, OTHER, thumbOf, TITLES } from './app-scene';

/** 그림 표. clip은 CSS 픽셀이다. 크기는 worker-gen.mjs SHOTS와 같아야 한다 */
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

// ---- 웹 그림 전용 장면: 첫 방문자가 보는 그림은 문제 상태가 아니라 대표 상태다 ----
// 채널·영상은 합성이다(app-scene.ts). 처음 안내와 업데이트 안내는 뜨지 않는 상태다(가짜 백엔드 기본값 guide 'done')
/**
 * 창 폭. 앱 창의 최소 폭이 720이라(app/src-tauri/tauri.conf.json minWidth) 모든 그림을 720 창에서 찍는다.
 * 휴대폰·좁은 화면도 같은 그림을 원래 크기 그대로 보이고 웹이 가로로 밀어 보게 한다(site.css .shot-scroll, 사이트 개편 6회차)
 */
const APP_MIN_W = 720;
/**
 * 720 창 그림의 가로 잘림: 창 가장자리 여백(20) 중 바깥 8을 뺀 x 8부터 704 폭. 카드·머리줄은 모두 이 안에 통째로 든다(inside 검사).
 * 704인 까닭: 1024 노트북 폭의 문서 본문 열이 712라 그림을 줄이지 않고 원래 크기(1배) 이상으로 보인다(desktop-figure-text-too-small)
 */
const APP_X = 8;
const APP_W = 704;
/** 편집자 목록 그림의 폭: 960 창에서 설정 상자 하나의 폭이다(왼쪽 목록이 생겨 720 창의 상자는 524로 좁다) */
const CROP_W = 552;
/**
 * 휴대폰 판(이름 끝 -narrow, 2026-12-25): 앱을 좁은 창에서 다시 배치해 찍은 그림이다. 앱은 큰 글자 설정(Windows 텍스트 225%)에서 CSS 폭 320까지
 * 이 배치로 그리므로(app/e2e/gallery.spec.ts) 잘라 낸 것도 줄인 것도 아니다. 316은 360 휴대폰의 본문 폭(318) 안에 든다.
 * 편집자 목록(340 창)과 구간 부분(332 창)만 300 폭이다: 390 휴대폰의 랜딩 카드(왼쪽 안쪽 여백 24)에서 좌우 여백이 같다
 */
const NARROW_VW = 320;
const NARROW_X = 2;
const NARROW_W = 316;
/** 그림 속 앱 글자의 최소 크기(CSS px). 웹이 그림을 원래 크기 이상으로만 그리므로 화면에서도 이 크기 아래로 내려가지 않는다 */
const MIN_TEXT_PX = 12;
/** 기기 배율(파일 픽셀 = CSS 크기 × 2.5, app-shots.config.mjs·worker-gen SHOT_SCALE과 같다) */
const SCALE = 2.5;
/** 첫 영상의 방송일: 촬영 시계(T0)의 전날 */
const LAST = '2026-10-03';
/** 완료 시각: 촬영 시계(T0, 2026. 10. 4. 오후 10:30) 바로 전인 같은 날 오후 9:47(shot-sample-data-placeholder) */
const FINISHED_AT = 1_791_118_020;
/** 남은 시간 = 남은 크기 ÷ 속도(shot-sample-eta-mismatch: 합성 값끼리 계산이 맞게) */
const withEta = (p: ReturnType<typeof prog>): ReturnType<typeof prog> => {
  return p.totalBytes === null || p.speedBps === null ? p : { ...p, etaSecs: Math.round((p.totalBytes - p.bytes) / p.speedBps) };
};
/** 빠른 다시보기 행의 전체 크기 */
const HLS_TOTAL = 5_476_083_302;
/** 목록의 행 하나: 제목·그림·방송일이 채널 화면의 같은 영상과 맞는다 */
const row = (id: number, videoNo: number, title: string, over: Parameters<typeof job>[1] = {}) =>
  job(id, { title, channelName: CHANNEL, channelId: CHANNEL_ID, content: { kind: 'video', videoNo }, thumb: thumbOf(videoNo), ...over });
const running = () => row(1, 6, TITLES.a, { status: 'running', progress: withEta(prog()) });
/** 랜딩 첫 그림: 내 채널의 영상 카드. 하나는 받는 중(위 막대의 단추와 카드에 진행률), 둘은 이미 받았다 */
const got = (videoNo: number, title: string) => libraryRecord(videoNo, { content: { kind: 'video', videoNo }, channelId: CHANNEL_ID, channelName: CHANNEL, title, finishedAt: FINISHED_AT });
const HOME: Screen = {
  id: '웹 채널 화면',
  slug: 'web-home',
  scenario: () => ({ ...channelScene(LAST), jobs: [running()], library: [got(5, TITLES.d), got(3, TITLES.c)] }),
  // 처음 열면 주소 칸에 초점이 있다. 그림에서는 초점 테두리가 주소 칸을 고르라는 말처럼 보여 뺀다
  drive: (app) => app.page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()),
  ready: (p) => p.locator('[data-card-title]', { hasText: TITLES.a }),
};
/** 펼친 다운로드 목록: 받는 중 하나(진행 막대·속도·남은 시간) → 대기 하나 → 완료 하나. 한 번에 하나만 받는 설정이라 둘째가 기다린다 */
const JOBS: Screen = {
  id: '웹 다운로드 목록',
  slug: 'web-jobs',
  scenario: () => ({
    ...channelScene(LAST),
    settings: { maxParallelDownloads: 1 },
    jobs: [running(), row(3, 4, TITLES.b, { status: 'queued' }), row(5, 3, TITLES.c, { qualityLabel: '720p', status: 'completed', finalBytes: 1_288_490_189, finishedAt: FINISHED_AT })],
  }),
  drive: async (app) => {
    await openJobs(app);
    // 초점 테두리는 그림에서 뺀다
    await app.page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  },
  ready: (p) => p.getByRole('article', { name: jobRowName(TITLES.a) }),
};
/** 랜딩 ‘끊겨도 이어서’: 받다가 멈춘 영상 둘(멈춘 자리의 진행 막대와 받은 크기) */
const RESUME: Screen = {
  ...JOBS,
  id: '웹 이어받기',
  slug: 'web-resume',
  scenario: () => ({
    ...channelScene(LAST),
    jobs: [
      row(1, 6, TITLES.a, { status: 'paused', partialBytes: 2_362_232_013, partialTotalBytes: 4_294_967_296 }),
      row(2, 5, TITLES.d, { status: 'paused', playbackKind: 'liveRewindHls', partialBytes: 1_187_466_300, partialTotalBytes: HLS_TOTAL }),
      // 그림에서 숨기는 묶음: 두 행 아래에 면이 이어지게 한다
      row(5, 3, TITLES.c, { status: 'completed', finalBytes: 1_288_490_189, finishedAt: FINISHED_AT }),
    ],
  }),
};
/** 첫 영상의 다운로드 창을 카드에서 연다. 이름 검사가 끝나 주 단추가 켜질 때까지 시간을 흘린다 */
const openCard = async (app: App, env: Env) => {
  await app.page.locator('[data-card-title]').first().click();
  await downloadWindow(app.page).locator('.download-foot').waitFor();
  await env.tick?.(CHECK_DEBOUNCE_MS + 200);
  await expect(downloadGo(app.page)).not.toHaveAttribute('aria-disabled', 'true');
};
/** 영상 다운로드 문서: 화질 목록을 편 창 */
const QUALITY_LIST: Screen = {
  id: '웹 화질 목록',
  slug: 'web-quality',
  scenario: () => channelScene(LAST),
  drive: async (app, env) => {
    await openCard(app, env);
    await downloadWindow(app.page).getByRole('combobox', { name: /^화질/ }).click();
  },
  ready: (p) => p.getByRole('option', { name: /480p/ }),
};
/** 구간 문서·랜딩 ‘필요한 구간만’: 영상을 보며 두 곳을 찍은 창. 실제 재생은 하지 않는다: 영상 자리에는 그 영상의 그림이 놓인다 */
const HLS_PLAYLIST = 'http://watch.example.invalid/pl.m3u8';
const RANGE_START = 1_200;
const RANGE_END = 3_600;
const RANGE: Screen = {
  id: '웹 구간',
  slug: 'web-range',
  scenario: () => ({ ...channelScene(LAST), watchSrc: HLS_PLAYLIST }),
  drive: async (app, env) => {
    const { page } = app;
    const win = downloadWindow(page);
    await openCard(app, env);
    await win.getByText(t('range.label'), { exact: true }).first().click();
    // playlist 응답은 끝내 쥐고 있는다
    await page.route(HLS_PLAYLIST, () => new Promise<void>(() => {}));
    await win.locator('.download-play').click();
    const video = win.locator('video');
    await expect(video).toBeVisible();
    await video.evaluate(
      (v: HTMLVideoElement, a: { poster: string; secs: number }) => {
        let at = 0;
        v.poster = a.poster;
        Object.defineProperty(v, 'duration', { value: a.secs, configurable: true });
        Object.defineProperty(v, 'currentTime', {
          configurable: true,
          get: () => at,
          set: (x: number) => {
            at = x;
            queueMicrotask(() => ['seeked', 'timeupdate'].forEach((e) => v.dispatchEvent(new Event(e))));
          },
        });
        v.dispatchEvent(new Event('loadedmetadata'));
      },
      { poster: thumbOf(6), secs: 11_565 },
    );
    const seek = async (secs: number) => {
      await video.evaluate((v: HTMLVideoElement, x: number) => {
        v.currentTime = x;
      }, secs);
      await expect(win.getByRole('slider', { name: t('rangeEditor.position.label'), exact: true })).toHaveAttribute('aria-valuenow', String(secs));
    };
    await seek(RANGE_START);
    await win.getByRole('button', { name: t('watch.mark.start') }).click();
    await seek(RANGE_END);
    await win.getByRole('button', { name: t('watch.mark.end') }).click();
    await seek((RANGE_START + RANGE_END) / 2);
    await env.tick?.(CHECK_DEBOUNCE_MS + 200);
    await expect(downloadGo(page)).not.toHaveAttribute('aria-disabled', 'true');
  },
  ready: (p) => downloadWindow(p).getByRole('slider', { name: t('download.handle.end'), exact: true }).and(p.locator(`[aria-valuenow="${RANGE_END}"]`)),
};
/** 설정 문서. 로그인한 채널은 다른 그림과 같다 */
const SETTINGS: Screen = { ...bySlug('settings-windows'), slug: 'web-settings', scenario: () => channelScene(LAST) };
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
    await app.page.getByRole('tab', { name: '계정', exact: true }).click();
    // 편집자 묶음의 첫 행이 창 위쪽(고정 머리줄 아래)에 오게 한다
    await app.page.getByRole('button', { name: '초대 주소 만들기' }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  },
  ready: (p) => p.getByRole('button', { name: '초대 주소 만들기' }),
};
/** 계정과 기기 문서: 머리줄의 채널 이름을 눌러 연 계정 메뉴(내 채널과 맡은 채널) */
const ACCOUNT: Screen = {
  id: '웹 계정 메뉴',
  slug: 'web-account',
  // 받은 기록이 있는 채널: ‘폴더에서 찾기’ 안내 줄이 메뉴 뒤에 겹치지 않는다
  scenario: () => ({ ...channelScene(LAST), library: [got(3, TITLES.c), got(2, TITLES.f)] }),
  drive: async (app) => {
    await app.page.locator('[data-account-button]').click();
  },
  ready: (p) => p.getByRole('menuitem', { name: '로그아웃…' }),
};

/** 앱 창의 최소 높이(tauri.conf.json minHeight). 채널 화면 그림은 이 높이의 창이다 */
const APP_MIN_H = 520;
/** 다운로드 창 그림의 창 높이: 다운로드 창의 위 끝이 머리줄(56)과 채널 이름(75) 사이에 와서 뒤 화면의 글자가 반쯤 가려지지 않는다 */
const DIALOG_H = 584;
const MARKS = ['시작 찍기', '끝 찍기'];

export const SHOTS: Shot[] = [
  { name: 'shot-home', scene: HOME, viewport: { width: APP_MIN_W, height: APP_MIN_H }, clip: { x: APP_X, y: 0, width: APP_W, height: APP_MIN_H }, inside: [], texts: [TITLES.a, '57%', '다운로드함'] },
  { name: 'shot-quality', scene: QUALITY_LIST, viewport: { width: APP_MIN_W, height: DIALOG_H }, clip: { x: APP_X, y: 0, width: APP_W, height: DIALOG_H }, inside: [{ selector: '[role="option"]', count: 3 }], texts: ['약 10.7GB', '약 5.3GB', '약 2.0GB'] },
  { name: 'shot-quality-narrow', scene: QUALITY_LIST, viewport: { width: NARROW_VW, height: 890 }, clip: { x: NARROW_X, y: 162, width: NARROW_W, height: 566 }, inside: [{ selector: '.download', count: 1 }, { selector: '[role="option"]', count: 3 }] },
  { name: 'shot-range', scene: RANGE, viewport: { width: APP_MIN_W, height: DIALOG_H }, clip: { x: APP_X, y: 0, width: APP_W, height: DIALOG_H }, inside: [{ selector: '[data-timeline]', count: 1 }], texts: MARKS },
  // 구간 부분(재생 줄·타임라인·시각 칸·안내 줄): 창 왼쪽 칸의 아래쪽. 740 창이면 이 칸이 랜딩 카드(1024 폭에서 428)에 통째로 들고, 높이는 옆 카드 그림(shot-jobs-active)과 같다
  { name: 'shot-range-card', scene: RANGE, viewport: { width: 740, height: APP_MIN_H }, clip: { x: 20, y: 226, width: 412, height: 258 }, inside: [{ selector: '.download-times', count: 1 }, { selector: '[data-timeline]', count: 1 }], texts: MARKS },
  { name: 'shot-range-card-narrow', scene: RANGE, viewport: { width: 332, height: 900 }, clip: { x: 16, y: 228, width: 300, height: 190 }, inside: [{ selector: '.download-times', count: 1 }, { selector: '[data-timeline]', count: 1 }], texts: MARKS },
  // 위 막대의 단추 아래 뜬 목록까지 창 하나
  { name: 'shot-jobs', scene: JOBS, viewport: { width: APP_MIN_W, height: APP_MIN_H }, clip: { x: APP_X, y: 0, width: APP_W, height: APP_MIN_H }, inside: [{ selector: '.job-group', count: 3 }, { selector: '.download-panel', count: 1 }], texts: [TITLES.a, TITLES.b, TITLES.c] },
  { name: 'shot-jobs-active', scene: RESUME, viewport: { width: APP_MIN_W, height: 720 }, clip: { x: 287, y: 79, width: 412, height: 258 }, inside: [], texts: [TITLES.a, TITLES.d], hide: ['.list-head', '.job-group h3', '.job-group ~ .job-group'] },
  { name: 'shot-editors', scene: EDITORS, viewport: { width: 960, height: 900 }, clip: { x: 308, y: 162, width: CROP_W, height: 158 }, inside: [], texts: ['편집자 하나', '편집자 둘'] },
  { name: 'shot-editors-narrow', scene: EDITORS, viewport: { width: 340, height: 900 }, clip: { x: 20, y: 240, width: 300, height: 190 }, inside: [], texts: ['편집자 하나', '편집자 둘'] },
  { name: 'shot-settings', scene: SETTINGS, viewport: { width: APP_MIN_W, height: 1000 }, clip: { x: APP_X, y: 0, width: APP_W, height: 1000 }, inside: [{ selector: 'h1', count: 1 }, { selector: 'section.surface', count: 2 }] },
  { name: 'shot-login', scene: LOGIN, viewport: { width: APP_MIN_W, height: 600 }, clip: { x: APP_X, y: 0, width: APP_W, height: 424 }, inside: [{ selector: 'h1, h2', count: 1 }, { selector: 'main button', count: 1 }, { selector: 'section.surface', count: 1 }], texts: ['치지직으로 로그인'] },
  { name: 'shot-login-narrow', scene: LOGIN, viewport: { width: NARROW_VW, height: 600 }, clip: { x: NARROW_X, y: 0, width: NARROW_W, height: 504 }, inside: [{ selector: 'h1, h2', count: 1 }, { selector: 'main button', count: 1 }, { selector: 'section.surface', count: 1 }], texts: ['치지직으로 로그인'] },
  { name: 'shot-account', scene: ACCOUNT, viewport: { width: APP_MIN_W, height: 600 }, clip: { x: APP_X, y: 0, width: APP_W, height: 204 }, inside: [{ selector: '[role="menu"]', count: 1 }], texts: [CHANNEL, OTHER.channelName, '로그아웃…'] },
];

/** WebP 품질(0~1). 글자 가장자리가 번지지 않는 값 중 예산안에 드는 값(6회차에 0.9 → 0.88, 2026-12-28에 채널 화면·화질 그림을 더하며 0.86) */
const QUALITY = 0.86;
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
        const sel = ['form.urlbar', '.list h2', 'article', '.video-card', 'h1', 'h2', 'main button', 'section.surface', '[role="menu"]', 'header', '[data-timeline]', '.track', '.range-length', 'dialog input', '[role="dialog"] input', '[role="dialog"] button', '.stage', '.download-panel', '.job-group', '.list-head', '.panel-foot', '[role="dialog"]', '.download-length', '[role="dialog"] .help'];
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
