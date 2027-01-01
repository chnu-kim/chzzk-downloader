// 다운로드 창·홈의 고정 줄 M7(UI 개편 1부 §9 DC-34·DC-36·DC-39·DC-40, 2부 §19 DC-37·DC-41)의 받아들임 기준 가운데 상자·좌표·실제 Chromium이
// 필요한 것. 단위 시험(jsdom)은 상자를 재지 못한다. 실제 앱(dist) + 가짜 백엔드 장면을 여러 창 크기로 열어 잰다.
// 채널 홈(ADR-0807·0809) 뒤로 영상 카드가 하던 일은 다운로드 창이, 붙는 줄은 홈의 탭과 거르기(.home-ctl)가 한다.
//   T34.2 고정 줄 이력(창 높이 1px 단계, 전환 방향당 1회) · T34.3 카드 격자 위변 · T34.4 바닥 이유 요소 ≤ 1·막힌 단추 describedby
//   T36.1·T36.2·T17.4 [취소]와 주 단추·두 경로 같은 결과 · T37.2~T37.7 영상 자리 · T39.1·T39.4 막힌 창
//   T40.2 크기 글자 1회 · T41.7·T41.8 이름 칸 자리
import type { Page } from '@playwright/test';
import type { AppError, AuthStatusDto, ResolvedDto, SettingsDto } from '../src/lib/bindings';
import { channelVideos } from '../src/test/channelFixtures';
import { libraryRecord, liveResolved, resolved, vodResolved, worstCaseResolved } from '../src/test/fixtures';
import { job, liveProg, MY_CHANNEL_ID, OTHER_CHANNEL_ID, signedInAs } from '../src/test/jobFixtures';
import { jobRowName } from '../src/test/jobRow';
import { t } from './copy';
import { expect, openDownload, openJobs, openWithJobs, pickMenu, test, type App } from './fixtures';
import type { Scenario } from './mock/backend';
import type { Env } from './screens-data';
import { listOf } from './select';
import { cancelOf, expectBlocked, expectReady, folderOf, goOf, nameAreaOf, nameRowOf, pickRow, qualityOf, timeOf, toRange, whenOf, windowOf } from './window';
import { EXTRA_SCENES } from '../e2e-verify/scenes-extra';

type Cond = { name: string; vp: { width: number; height: number }; scale?: SettingsDto['textScale'] };
const W1366: Cond = { name: '1366×768', vp: { width: 1366, height: 768 } };
const W720: Cond = { name: '720×520', vp: { width: 720, height: 520 } };
const W320: Cond = { name: '320×231', vp: { width: 320, height: 231 } };

const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
/** 고정 줄 예산·스크롤 맞춤은 두 프레임 뒤에 정해진다 */
async function rest(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await frames(page);
  await frames(page);
}

// ── 다운로드 창 장면. 데이터는 모두 합성이다 ──
const R = resolved();
const VOD = vodResolved();
const LIVE = liveResolved();
const WORST = worstCaseResolved();
/** 길이가 소수(3:12:45.4)라 끝을 비운 구간의 끝을 맞춰야 한다(DC-42) */
const CEIL = resolved({ meta: { ...R.meta, durationSecs: 11565.4 } });
const NOT_OWN = resolved({ ownership: 'notOwn', meta: { ...R.meta, title: '남의 방송', channelName: '다른 채널', channelId: OTHER_CHANNEL_ID } });
/** 저장 폴더를 물었을 때 고른 폴더(기본 폴더와 다르다) */
const ASK_FOLDER = '/e2e/외장 디스크/다른 폴더';
const auth: AuthStatusDto = signedInAs(MY_CHANNEL_ID);
const PARTIAL = 1_288_490_189;
const fresh = `${R.suggestedFileName} (2)`;
const io: AppError = { code: 'io', message: '합성 오류 io', stage: null, resumable: false, payload: null };
const dup: Scenario = { jobs: [job(1, { title: R.meta.title, status: 'queued', output: `/e2e/videos/${R.suggestedFileName}.mp4` })] };

type Scene = { view: ResolvedDto; over?: Scenario; after?: (app: App) => Promise<void>; blocked?: true };
/** 키보드로 고른다: 포커스 스크롤이 사용자와 같다 */
async function radioByKey(p: Page, name: string) {
  const radio = windowOf(p).getByRole('radio', { name });
  await p.keyboard.press('Shift');
  await radio.evaluate((el) => (el as HTMLElement).focus());
  await p.keyboard.press('Space');
  await expect(radio).toBeChecked();
  await expect(windowOf(p).getByText(t('dialog.overwrite.body'))).toBeVisible();
}
async function editName(p: Page) {
  await nameRowOf(p).focus();
  await p.keyboard.press('Enter');
  await expect(nameAreaOf(p)).toBeFocused();
}
async function submitByKey(p: Page) {
  await expectReady(p);
  await p.keyboard.press('Control+Enter');
}
const play = async ({ page }: App) => {
  await expectReady(page);
  await windowOf(page).getByRole('button', { name: t('watch.start.a11y', { title: VOD.meta.title }) }).click();
};

const SCENES = {
  worst: { view: WORST, over: { outputs: { [WORST.suggestedFileName]: { exists: true, freeFileName: `${WORST.suggestedFileName} (1)` } } }, after: ({ page }) => expect(windowOf(page).getByText(t('conflict.exists'))).toBeVisible() },
  'vod-audio': { view: VOD, after: async ({ page }) => { await pickRow(qualityOf(page), t('quality.audioOnly')); await expect(qualityOf(page)).toContainText(t('quality.audioOnly')); } },
  'watch-idle': { view: VOD },
  'rewind-default': { view: R },
  watch: {
    view: VOD,
    over: { watchSrc: 'data:video/mp4;base64,AAAA' },
    after: async (app) => {
      // 실제 재생은 하지 않는다: 웹뷰가 mp4를 읽는다고 하고, 자리표시 주소의 media 오류를 앱이 보기 전에 삼킨다
      await app.page.evaluate(() => {
        HTMLMediaElement.prototype.canPlayType = () => 'maybe';
        window.addEventListener('error', (e) => e.target instanceof HTMLMediaElement && e.stopImmediatePropagation(), true);
      });
      await play(app);
      await expect(app.page.locator('video')).toBeVisible();
    },
  },
  'watch-failed': { view: VOD, over: { watch: 'error' }, after: async (app) => { await play(app); await expect(app.page.getByText(t('watch.error.body'))).toBeVisible(); } },
  'watch-denied': { view: VOD, over: { watch: 'denied' }, blocked: true, after: async (app) => { await play(app); await expectBlocked(app.page); } },
  range: { view: R, after: async ({ page }) => { await toRange(page); await timeOf(page, 'start').fill('0:10:00'); await timeOf(page, 'end').fill('2:30:00'); await page.keyboard.press('Tab'); await expectReady(page); await expect(goOf(page)).toHaveText(t('download.startRange')); } },
  'range-end-ceil': { view: CEIL, after: async ({ page }) => { await toRange(page); await timeOf(page, 'start').fill('0:10:00'); await page.keyboard.press('Tab'); await expectReady(page); } },
  schedule: { view: R, after: async ({ page }) => { await pickRow(whenOf(page), t('schedule.confirm')); await expect(goOf(page)).toHaveText(t('card.schedule')); } },
  'not-own': { view: NOT_OWN, blocked: true },
  'vod-not-own': { view: vodResolved({ ownership: 'notOwn' }), blocked: true },
  'own-unknown': { view: vodResolved({ ownership: 'unknown' }), blocked: true },
  'dup-job': { view: R, over: dup, blocked: true, after: ({ page }) => expect(windowOf(page).locator('.notices .notice')).toBeVisible() },
  'name-empty': { view: R, blocked: true, after: async ({ page }) => { await expectReady(page); await editName(page); await nameAreaOf(page).fill(''); await expectBlocked(page); } },
  'name-edited': { view: R, after: async ({ page }) => { await editName(page); await page.keyboard.press('Backspace'); await expect(windowOf(page).getByRole('button', { name: t('filename.reset') })).toBeVisible(); } },
  truncated: { view: R, after: async ({ page }) => { await editName(page); await nameAreaOf(page).fill(`합성:이름 ${'가'.repeat(80)}`); await expect(windowOf(page).getByText(t('filename.reason.truncated'))).toBeVisible(); } },
  live: { view: LIVE },
  'recording-nofree': { view: LIVE, over: { outputs: { [LIVE.suggestedFileName]: { partial: { bytes: PARTIAL, sameJob: false, recording: true }, freeFileName: null } } }, blocked: true, after: ({ page }) => expect(windowOf(page).locator('.notices .notice').first()).toBeVisible() },
  'partial-other': { view: R, over: { outputs: { [R.suggestedFileName]: { partial: { bytes: PARTIAL, sameJob: false, recording: false }, freeFileName: fresh } } }, after: ({ page }) => expect(windowOf(page).getByRole('radiogroup', { name: t('conflict.partialOther') })).toBeVisible() },
  'partial-other-fresh': { view: R, over: { outputs: { [R.suggestedFileName]: { partial: { bytes: PARTIAL, sameJob: false, recording: false }, freeFileName: fresh } } }, after: ({ page }) => radioByKey(page, t('action.restartFresh')) },
  'partial-same': { view: R, over: { outputs: { [R.suggestedFileName]: { partial: { bytes: PARTIAL, sameJob: true, recording: false } } } }, after: ({ page }) => expect(windowOf(page).getByRole('radiogroup', { name: t('conflict.partial.title') })).toBeVisible() },
  'low-space': { view: R, over: { freeBytes: 1_500_000_000 }, after: ({ page }) => expect(windowOf(page).getByText(t('lowSpace.title'))).toBeVisible() },
  'exists-overwrite': { view: R, over: { outputs: { [R.suggestedFileName]: { exists: true, freeFileName: fresh } } }, after: ({ page }) => radioByKey(page, t('conflict.overwrite')) },
  'ask-stopped': {
    view: R,
    over: { settings: { askDownloadFolder: true }, pickFolder: ASK_FOLDER, outputs: { [`${ASK_FOLDER}/${R.suggestedFileName}`]: { exists: true, freeFileName: `${R.suggestedFileName} (1)` } } },
    after: async ({ page }) => { await submitByKey(page); await expect(windowOf(page).getByText(t('card.askFolder.once'), { exact: true })).toBeVisible(); await expect(goOf(page)).toBeFocused(); },
  },
  asking: { view: R, over: { settings: { askDownloadFolder: true }, pickFolderPending: true }, after: async (app) => { await submitByKey(app.page); await expect.poll(() => app.args('pick_folder')).toHaveLength(1); } },
  'ask-check-failed': {
    view: R,
    over: { settings: { askDownloadFolder: true }, pickFolder: ASK_FOLDER, outputErrors: { [`${ASK_FOLDER}/${R.suggestedFileName}`]: io } },
    after: async ({ page }) => { await submitByKey(page); await expect(folderOf(page)).toHaveAccessibleName(t('download.folder.a11y', { path: ASK_FOLDER })); await expect(windowOf(page).locator('.notices .notice')).toBeVisible(); },
  },
  'ask-dup': { view: R, over: { ...dup, settings: { askDownloadFolder: true } }, after: async ({ page }) => { await expect(windowOf(page).locator('.notices .notice')).toBeVisible(); await expectReady(page); } },
} satisfies Record<string, Scene>;
type SceneName = keyof typeof SCENES;
const NAMES = Object.keys(SCENES) as SceneName[];
const BLOCKED = NAMES.filter((n) => (SCENES[n] as Scene).blocked);

async function openWindow(app: App, name: SceneName, c: Cond) {
  const s: Scene = SCENES[name];
  await app.page.setViewportSize(c.vp);
  await app.open({ auth, resolve: { [s.view.url]: s.view }, ...s.over, settings: { ...s.over?.settings, ...(c.scale ? { textScale: c.scale } : {}) } });
  await expect(await openDownload(app, s.view.url)).toHaveAccessibleName(s.view.meta.title);
  if (s.after) await s.after(app);
  else if (s.blocked) await expectBlocked(app.page);
  else await expectReady(app.page);
  await rest(app.page);
}

/** 영상 카드 30장이 있는 채널 홈 */
async function openHome(app: App, c: Cond, over: Scenario = {}) {
  await app.page.setViewportSize(c.vp);
  await app.open({ auth, channels: { [MY_CHANNEL_ID]: { videos: channelVideos(Array.from({ length: 30 }, (_, i) => i + 1)) } }, ...over, settings: { ...over.settings, ...(c.scale ? { textScale: c.scale } : {}) } });
  await app.page.locator('.card-grid > li').first().waitFor();
  await rest(app.page);
}

/** 업데이트 배너 장면은 검증 하네스와 같은 것을 쓴다 */
async function openScene(app: App, slug: string, c: Cond) {
  const s = EXTRA_SCENES.find((x) => x.slug === slug);
  if (!s) throw new Error(`장면 없음 ${slug}`);
  const env: Env = { name: c.name, vp: c.vp, scheme: 'light', os: s.os ?? 'windows', xlarge: c.scale === 'x-large' };
  const sc = s.scenario(env, 1_767_322_800);
  await app.page.setViewportSize(c.vp);
  await app.open({ ...sc, settings: { ...sc.settings, ...(c.scale ? { textScale: c.scale } : {}) } });
  await s.drive?.(app, env);
  await s.ready!(app.page).first().waitFor();
  await rest(app.page);
}

test.describe('남은 공간(platform.md §16.2)', () => {
  const at = (folder: string, freeBytes: number) => ({ [`${folder}/${R.suggestedFileName}`]: { freeBytes } });

  test('모자랄 것 같으면 알리고, 그대로 다운로드할 수 있다', async ({ app }, info) => {
    await openWindow(app, 'low-space', { name: '960', vp: { width: 960, height: 700 } } as Cond);
    await expectReady(app.page);
    await info.attach('low-space', { body: await app.page.screenshot(), contentType: 'image/png' });
    await goOf(app.page).click();
    await expect.poll(() => app.args('enqueue')).toHaveLength(1);
  });

  test('다운로드할 때 고른 폴더가 모자라면 넣지 않고 먼저 알린다. 한 번 더 누르면 넣는다', async ({ app }) => {
    await app.page.setViewportSize({ width: 960, height: 700 });
    await app.open({ auth, resolve: { [R.url]: R }, settings: { askDownloadFolder: true }, pickFolder: ASK_FOLDER, freeBytes: 900_000_000_000, outputs: at(ASK_FOLDER, 1_500_000_000) });
    await openDownload(app, R.url);
    await expectReady(app.page);
    await goOf(app.page).click();
    await expect(windowOf(app.page).getByText(t('lowSpace.title'))).toBeVisible();
    expect(await app.args('enqueue')).toHaveLength(0);
    await goOf(app.page).click();
    await expect.poll(() => app.args('enqueue')).toHaveLength(1);
  });
});

test.describe('창 닫기(DC-36, ADR-0807)', () => {
  for (const name of NAMES) {
    test(`T36.1·T17.4 ${name}: 바닥은 [취소]와 주 단추 둘, 막혀도 [취소] 켜짐, ✕ 없음`, async ({ app }) => {
      await openWindow(app, name, W1366);
      const { page } = app;
      const live = (SCENES[name] as Scene).view === LIVE;
      // 생방송 창의 주 단추는 [녹화하기](UI 개편 DC-26 ②), 구간·예약은 그 일의 이름이다
      const submit = t(live ? 'card.live.start' : name.startsWith('range') ? 'download.startRange' : name === 'schedule' ? 'card.schedule' : 'card.download');
      await expect(page.locator('.download-foot').getByRole('button')).toHaveText([t('common.cancel'), submit]);
      await expect(cancelOf(page)).toBeEnabled();
      await expect(cancelOf(page)).not.toHaveAttribute('aria-disabled', 'true');
      await expect(windowOf(page).getByRole('button', { name: t('common.close'), exact: true })).toHaveCount(0);
      // 시작 시점은 생방송이 아닌 창에만
      await expect(whenOf(page)).toHaveCount(live ? 0 : 1);
    });
  }

  for (const how of ['cancel', 'esc'] as const) {
    test(`T36.2 rewind-default: ${how}로 닫으면 창이 사라지고 포커스는 주소 칸`, async ({ app }) => {
      await openWindow(app, 'rewind-default', W1366);
      if (how === 'cancel') await cancelOf(app.page).click();
      else await app.page.keyboard.press('Escape');
      await expect(windowOf(app.page)).toHaveCount(0);
      await expect(app.page.getByLabel(t('url.label'))).toBeFocused();
      expect(await app.args('enqueue')).toEqual([]);
    });
  }
});

test.describe('고정 줄(DC-34)', () => {
  test('T34.3 고정 상태(1366×768)는 카드 격자 위변 − 고정 줄 아랫변 ≤ 24px', async ({ app }) => {
    // 다운로드한 기록이 있으면 '예전 파일 찾기' 띠가 끼지 않는다
    await openHome(app, W1366, { library: [libraryRecord(1, { channelId: MY_CHANNEL_ID, jobId: null })] });
    const g = await app.page.evaluate(() => {
      const bar = document.querySelector('.home-ctl')!;
      return { gap: document.querySelector('.card-grid')!.getBoundingClientRect().top - bar.getBoundingClientRect().bottom, pos: getComputedStyle(bar).position };
    });
    expect(g.pos).toBe('sticky');
    expect(g.gap).toBeLessThanOrEqual(24);
    expect(g.gap).toBeGreaterThanOrEqual(-0.5);
  });

  test('T34.3 풀린 상태는 창을 열고 닫아도 스크롤 0(320×231, 좁은 레이아웃)', async ({ app }) => {
    await openHome(app, W320, { resolve: { [R.url]: R } });
    const look = () => app.page.evaluate(() => ({ pos: getComputedStyle(document.querySelector('.home-ctl')!).position, top: document.querySelector('.main')!.scrollTop }));
    expect(await look()).toEqual({ pos: 'static', top: 0 });
    await openDownload(app, R.url);
    expect((await look()).top).toBe(0);
    await cancelOf(app.page).click();
    await expect(windowOf(app.page)).toHaveCount(0);
    expect((await look()).top).toBe(0);
  });

  for (const forcedColors of ['none', 'active'] as const)
    test(`고정 줄 아래 경계선은 내용이 밑으로 들어갔을 때만 보인다(고대비 ${forcedColors}, M7 리뷰 D3)`, async ({ app }) => {
      await app.page.emulateMedia({ forcedColors });
      await openHome(app, W1366);
      const line = () =>
        app.page.evaluate(() => {
          const bar = document.querySelector<HTMLElement>('.home-ctl')!;
          const cs = getComputedStyle(bar);
          const clear = /rgba\(.*, 0\)$/.test(cs.borderBottomColor);
          return { under: bar.hasAttribute('data-under'), shown: cs.borderBottomWidth === '1px' && !clear && cs.borderBottomColor !== cs.backgroundColor, h: bar.offsetHeight, top: document.querySelector('.main')!.scrollTop };
        });
      const before = await line();
      expect(before).toMatchObject({ top: 0, under: false, shown: false });
      await app.page.locator('.main').evaluate((m) => (m.scrollTop = 200));
      await expect.poll(async () => (await line()).under).toBe(true);
      expect(await line()).toMatchObject({ shown: true, h: before.h });
    });

  test('T34.2 이력: 창 높이를 1px씩 경계 ±20px 오가면 풀림·다시 고정이 방향마다 한 번', async ({ app }) => {
    await openHome(app, W1366);
    const sum = await app.page.evaluate(() => ['.toolbar', '.home-ctl'].reduce((a, s) => a + document.querySelector(s)!.getBoundingClientRect().height, 0));
    const release = Math.floor(sum / 0.5);
    const restore = Math.ceil(sum / 0.45);
    const state = async (h: number) => {
      await app.page.setViewportSize({ width: 1366, height: h });
      await frames(app.page);
      return app.page.evaluate(() => document.documentElement.getAttribute('data-sticky') !== 'off');
    };
    const changes: Array<[number, boolean]> = [];
    let prev = await state(release + 20);
    expect(prev).toBe(true);
    for (let h = release + 19; h >= release - 20; h--) {
      const now = await state(h);
      if (now !== prev) changes.push([h, now]);
      prev = now;
    }
    for (let h = release - 19; h <= restore + 20; h++) {
      const now = await state(h);
      if (now !== prev) changes.push([h, now]);
      prev = now;
    }
    expect(changes.map(([, s]) => s)).toEqual([false, true]);
    // 풀린 곳은 합 > 0.5 × 높이, 다시 고정한 곳은 합 ≤ 0.45 × 높이
    expect(sum).toBeGreaterThan(changes[0][0] * 0.5);
    expect(sum).toBeLessThanOrEqual(changes[1][0] * 0.45);
    // 고정이면 .main 위 포커스 여백 = 고정 줄 높이, 풀리면 더하지 않는다
    await state(release + 20);
    const pad = await app.page.evaluate(() => ({
      pad: parseFloat(getComputedStyle(document.querySelector('.main')!).scrollPaddingTop),
      bar: Math.ceil(document.querySelector('.home-ctl')!.getBoundingClientRect().height),
    }));
    expect(pad.pad).toBe(pad.bar);
    await state(changes[0][0]);
    expect(await app.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.main')!).scrollPaddingTop) || 0)).toBe(0);
  });

  /** 고정 줄 아랫변이 가로지르는 글자 줄·조작 요소와 포커스 요소의 자리 */
  const cutBy = (page: Page) =>
    page.evaluate(() => {
      const main = document.querySelector<HTMLElement>('.main')!;
      const bar = document.querySelector<HTMLElement>('.home-ctl')!;
      const edge = bar.getBoundingClientRect().bottom;
      const cut: string[] = [];
      // 글자 줄은 하네스 sticky/cut과 같은 2px 오차, 조작 요소는 반올림 오차만(누를 자리가 조금이라도 가리면 걸침, axe target-size)
      const crosses = (q: DOMRect, slack = 2) => q.width > 1 && q.height > 1 && q.top < edge - slack && q.bottom > edge + slack;
      const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      const rg = document.createRange();
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.textContent?.trim() || bar.contains(n)) continue;
        rg.selectNodeContents(n);
        if ([...rg.getClientRects()].some((q) => crosses(q))) cut.push(n.textContent.trim().slice(0, 20));
      }
      for (const el of main.querySelectorAll('button, a[href], input, [role="radio"]')) if (!bar.contains(el) && crosses(el.getBoundingClientRect(), 0.5)) cut.push(el.outerHTML.slice(0, 40));
      const a = document.activeElement as HTMLElement;
      const f = a.getBoundingClientRect();
      return { pos: getComputedStyle(bar).position, top: main.scrollTop, cut, focusIn: f.top >= edge - 0.5 && f.bottom <= main.getBoundingClientRect().bottom + 0.5, focusVisible: a.matches(':focus-visible') };
    });

  // DF-31·T34.1(UI 개편 MG1): 키보드 포커스가 스크롤을 옮긴 뒤 고정 줄 아랫변이 글자 줄·조작 요소를 가로지르지 않는다(걸친 줄은 다 보이거나 다
  // 숨는다). 포커스 요소는 띠 안에 다 보인다. 아래로 갈 때와 되돌아 올라올 때를 모두 본다
  for (const back of [false, true])
    test(`MG1 카드를 Tab으로 ${back ? '거슬러 올라가도' : '내려가도'}(720×520) 고정 줄 아랫변이 줄을 가로지르지 않는다`, async ({ app }) => {
      await openHome(app, W720);
      const { page } = app;
      const titles = page.locator('[data-card-title]');
      await page.keyboard.press('Shift');
      await titles.nth(back ? 24 : 3).evaluate((el) => (el as HTMLElement).focus());
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
        await frames(page);
        await frames(page);
        const r = await cutBy(page);
        expect(r, `${i}번째`).toMatchObject({ pos: 'sticky', cut: [], focusIn: true, focusVisible: true });
        expect(r.top).toBeGreaterThan(0);
      }
    });

  // MG1 리뷰 결함 1: 포인터를 누르는 동안 생긴 포커스로는 쉼 자리를 옮기지 않는다(누른 것이 포인터 밑에서 움직인다). 같은 자리에서 키보드 포커스는 옮긴다(대조군)
  test('MG1(720×520): 마우스로 누른 카드는 옮기지 않고, 같은 자리의 키보드 포커스는 옮긴다', async ({ app }) => {
    await openHome(app, W720);
    const { page } = app;
    const title = page.locator('[data-card-title]').nth(6);
    // 첫 줄 카드의 제목이 고정 줄 아랫변에 걸치는 자리로 둔다
    const place = async () => {
      // 고정 줄은 붙은 뒤에야 제자리다
      await page.locator('.main').evaluate((m) => (m.scrollTop = 200));
      return page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        const main = document.querySelector<HTMLElement>('.main')!;
        const rg = document.createRange();
        rg.selectNodeContents(document.querySelectorAll('[data-card-title]')[3]);
        const q = rg.getClientRects()[0];
        main.scrollTop = Math.round(main.scrollTop + (q.top + q.height / 2 - document.querySelector('.home-ctl')!.getBoundingClientRect().bottom));
        return main.scrollTop;
      });
    };
    const start = await place();
    await frames(page);
    expect((await cutBy(page)).cut.length, '되돌린 자리에서 걸친 줄이 있어야 시험이 뜻이 있다').toBeGreaterThan(0);
    const box = (await title.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(title).toBeFocused();
    await rest(page);
    expect((await cutBy(page)).top).toBe(start);
    // 다른 곳에서 떼어 누르지 않은 것으로 한다
    await page.mouse.move(2, 200);
    await page.mouse.up();
    await expect(windowOf(page)).toHaveCount(0);

    expect(await place()).toBe(start);
    await page.keyboard.press('Shift');
    await title.evaluate((el) => (el as HTMLElement).focus());
    await rest(page);
    const keyboard = await cutBy(page);
    expect(keyboard.top).not.toBe(start);
    expect(keyboard.cut).toEqual([]);
  });

  // 창 안: 설정 면이 스크롤되고 두 단추는 늘 보인다. 포커스가 간 것은 그 사이에 다 보인다(묻기 멈춤 뒤 포커스는 바닥의 주 단추다)
  for (const name of ['name-empty', 'name-edited', 'truncated', 'exists-overwrite', 'partial-other-fresh', 'ask-stopped'] as const) {
    test(`MG1 ${name}(720×520): 포커스가 간 것이 바닥 단추 줄에 가리지 않고 다 보인다`, async ({ app }) => {
      await openWindow(app, name, W720);
      const r = await app.page.evaluate(() => {
        const side = document.querySelector('.download-side')!.getBoundingClientRect();
        const foot = document.querySelector('.download-foot')!;
        const a = document.activeElement as HTMLElement;
        const f = (a instanceof HTMLInputElement ? a.closest('label')! : a).getBoundingClientRect();
        const last = [...document.querySelectorAll('.notices .notice')].pop()?.getBoundingClientRect();
        const inFoot = foot.contains(a);
        return {
          focus: inFoot ? f.top >= foot.getBoundingClientRect().top && f.bottom <= innerHeight : f.top >= side.top - 0.5 && f.bottom <= side.bottom + 0.5,
          // 멈춘 까닭도 함께 보인다
          notice: !inFoot || (!!last && last.bottom <= side.bottom + 0.5 && last.top >= side.top - 0.5),
        };
      });
      expect(r).toEqual({ focus: true, notice: true });
    });
  }

  for (const name of BLOCKED) {
    test(`T34.4 ${name}(720×520): 까닭은 알림이나 바닥 한 곳에서만 보이고, 막힌 바닥 단추가 그 글을 가리킨다`, async ({ app }) => {
      await openWindow(app, name, W720);
      const r = await app.page.evaluate(() => {
        const footer = document.querySelector('.download-foot')!;
        const status = footer.querySelector('.download-status')!;
        const blocked = [...footer.querySelectorAll('button[aria-disabled="true"]')];
        const reason = document.getElementById(blocked[0]?.getAttribute('aria-describedby') ?? '');
        const text = reason?.textContent?.trim() ?? '';
        const seen = (e: Element) => {
          const r = e.getBoundingClientRect();
          const side = document.querySelector('.download-side')!.getBoundingClientRect();
          const [top, bottom] = footer.contains(e) ? [0, window.innerHeight] : [side.top - 1, side.bottom + 1];
          return r.height > 0 && r.top >= top && r.bottom <= bottom;
        };
        return {
          blocked: blocked.length,
          text: text !== '',
          visible: !!reason && seen(reason),
          once: [...document.querySelectorAll('.download p, .download span')].filter((e) => e.textContent?.trim() === text && seen(e)).length,
          foot: reason === status ? status.textContent?.trim() === text : status.textContent === '',
        };
      });
      expect(r).toEqual({ blocked: 1, text: true, visible: true, once: 1, foot: true });
    });
  }
});

test.describe('영상 자리(DC-37)', () => {
  const box = (page: Page) =>
    page.evaluate(() => {
      const r = document.querySelector('.download-video')!.getBoundingClientRect();
      const col = document.querySelector('.download-stage')!.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, colLeft: col.left, colW: col.width, colH: col.height };
    });

  for (const c of [W1366, W720, { name: '1366×520', vp: { width: 1366, height: 520 } }, { name: '560×520', vp: { width: 560, height: 520 } }]) {
    test(`T37.2 ${c.name}: 폭 = 왼쪽 칸 전체, 높이 = ${c.vp.width < 600 ? '16:9' : '칸 전체'}`, async ({ app }) => {
      await openWindow(app, 'watch-idle', c);
      const b = await box(app.page);
      expect(Math.abs(b.width - b.colW)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(b.left - b.colLeft)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(b.height - (c.vp.width < 600 ? (b.colW * 9) / 16 : b.colH))).toBeLessThanOrEqual(1);
    });
  }

  test('T37.2 idle → ready 상자 rect 차 ≤ 0.5px', async ({ app }) => {
    await openWindow(app, 'watch-idle', W1366);
    const idle = await box(app.page);
    await openWindow(app, 'watch', W1366);
    const ready = await box(app.page);
    for (const k of ['left', 'top', 'width', 'height'] as const) expect(Math.abs(idle[k] - ready[k]), k).toBeLessThanOrEqual(0.5);
  });

  test('T37.3 1366×768: 열자마자 설정 줄 마지막 아랫변 ≤ 바닥 줄 윗변', async ({ app }) => {
    await openWindow(app, 'watch-idle', W1366);
    const r = await app.page.evaluate(() => ({
      last: document.querySelector('.settings')!.getBoundingClientRect().bottom,
      footer: document.querySelector('.download-foot')!.getBoundingClientRect().top,
      top: document.querySelector('.download-side')!.scrollTop,
    }));
    expect(r.top).toBe(0);
    expect(r.last).toBeLessThanOrEqual(r.footer);
  });

  test('T37.4 720×520: 재생 단추 다섯 점 모두 덮이지 않음', async ({ app }) => {
    await openWindow(app, 'watch-idle', W720);
    const covered = await app.page.evaluate(() => {
      const b = document.querySelector<HTMLElement>('.download-play')!;
      const r = b.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      // 둥근 단추라 네 끝의 안쪽이다
      const pts = [[x, y], [r.left + 2, y], [r.right - 2, y], [x, r.top + 2], [x, r.bottom - 2]];
      return pts.filter(([px, py]) => !b.contains(document.elementFromPoint(px, py))).length;
    });
    expect(covered).toBe(0);
  });

  test('T37.6 재생을 누르기 전에는 watch_open 0, video 없음(controls·autoplay 없음)', async ({ app }) => {
    await openWindow(app, 'watch-idle', W1366);
    expect(await app.args('watch_open')).toHaveLength(0);
    await expect(app.page.locator('video')).toHaveCount(0);
  });

  test('T37.7 장면별 재생 단추와 [구간]', async ({ app }) => {
    const want: Array<[SceneName, number, 'on' | 'off' | 'none']> = [
      ['watch-idle', 1, 'on'],
      ['rewind-default', 1, 'on'],
      // 남의 영상·소유권을 모르는 영상: 고르는 것은 숨기지 않고 꺼진 채다(DC-39)
      ['not-own', 0, 'off'],
      ['own-unknown', 0, 'off'],
      ['live', 0, 'none'],
      ['recording-nofree', 0, 'none'],
    ];
    for (const [name, watch, range] of want) {
      await openWindow(app, name, W1366);
      await expect(app.page.locator('.download-play'), name).toHaveCount(watch);
      const radio = windowOf(app.page).getByRole('radio', { name: t('range.label'), exact: true });
      await expect(radio, name).toHaveCount(range === 'none' ? 0 : 1);
      if (range === 'on') await expect(radio, name).toBeEnabled();
      if (range === 'off') await expect(radio, name).toBeDisabled();
    }
  });
});

test.describe('막힌 창(DC-39)', () => {
  test('T39.1 watch-denied: 소유권 알림 하나·재생 단추와 거부 알림 0·[다운로드]의 설명은 그 제목', async ({ app }) => {
    await openWindow(app, 'watch-denied', W1366);
    const { page } = app;
    const w = windowOf(page);
    await expect(w.locator('.ownership .notice')).toHaveCount(1);
    await expect(w.locator('.notice')).toHaveCount(1);
    await expect(w.locator('.download-play')).toHaveCount(0);
    const reason = w.locator('.ownership .notice-title');
    await expect(reason).toBeVisible();
    await expect(w.locator('.download-status')).toHaveText('');
    await expect(goOf(page)).toHaveAccessibleDescription((await reason.textContent())!.trim());
    for (const el of [qualityOf(page), folderOf(page), whenOf(page), nameRowOf(page), ...(await w.getByRole('radio').all())]) await expect(el).toBeDisabled();
  });

  test('T39.4 not-own(1366×768): 알림은 메타 줄 아래·고르는 줄 위, 스크롤 0', async ({ app }) => {
    await openWindow(app, 'not-own', W1366);
    const r = await app.page.evaluate(() => {
      const y = (s: string) => document.querySelector(`.download-side ${s}`)!.getBoundingClientRect();
      return { meta: y('.meta').bottom, notice: y('.ownership').top, noticeEnd: y('.ownership').bottom, part: y('.segmented').top, rows: y('.settings').top, top: document.querySelector('.download-side')!.scrollTop };
    });
    expect(r.notice).toBeGreaterThanOrEqual(r.meta);
    expect(r.part).toBeGreaterThanOrEqual(r.noticeEnd);
    expect(r.rows).toBeGreaterThanOrEqual(r.part);
    expect(r.top).toBe(0);
  });
});

test('T40.2 worst: 화질 항목 이름 + 설명에 크기 글자가 정확히 한 번', async ({ app }) => {
  await openWindow(app, 'worst', W1366);
  const quality = qualityOf(app.page);
  await quality.click();
  const options = listOf(quality).getByRole('option');
  const n = await options.count();
  expect(n).toBeGreaterThan(1);
  // 크기를 모르는 화질은 그렇다고 한 번 적는다
  const SIZE = new RegExp(`[\\d.,]+\\s?(?:GB|MB|KB)|${t('quality.sizeUnknown')}`, 'g');
  for (let i = 0; i < n; i++) {
    const o = options.nth(i);
    const size = ((await o.textContent()) ?? '').match(SIZE) ?? [];
    expect(size, `${i}번째`).toEqual([expect.any(String)]);
    expect((await o.getAttribute('aria-describedby')) ?? '').toBe('');
    await expect(o).toHaveAccessibleName(new RegExp(size[0]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test.describe('이름 칸(DC-41)', () => {
  const conds: Cond[] = [
    W1366,
    W720,
    W320,
    { name: '1366 크게', vp: W1366.vp, scale: 'large' },
    { name: '1366 아주 크게', vp: W1366.vp, scale: 'x-large' },
    { name: '320 아주 크게', vp: W320.vp, scale: 'x-large' },
  ];
  for (const c of conds) {
    test(`T41.7 ${c.name}: 한 글자 지우기 → [원래 이름으로] → 되돌리기 왕복에서 입력칸 상자 차 0`, async ({ app }) => {
      await openWindow(app, 'rewind-default', c);
      const { page } = app;
      await editName(page);
      const input = nameAreaOf(page);
      // 스크롤과 무관한 자리: 창 제목에서 잰다
      const rect = () =>
        input.evaluate((e) => {
          const r = e.getBoundingClientRect();
          return { x: r.x, y: r.y - document.querySelector('.download h2')!.getBoundingClientRect().y, w: r.width, h: r.height };
        });
      const a = await rect();
      await page.keyboard.press('End');
      await page.keyboard.press('Backspace');
      const reset = page.getByRole('button', { name: t('filename.reset') });
      await expect(reset).toBeVisible();
      const b = await rect();
      await reset.click();
      await expect(reset).toHaveCount(0);
      await expect(input).toHaveValue(R.suggestedFileName);
      const d = await rect();
      expect(b).toEqual(a);
      expect(d).toEqual(a);
    });
  }

  // MV1 캡처 리뷰 1-1·검증 v1 visual2-4(DC-41-1 "이름 입력칸 내용 폭"): 칸은 줄 전체를 쓰고 [원래 이름으로]는 칸 위 줄의 끝에 있어 겹치지 않는다
  for (const c of [
    W1366,
    { name: '1366 아주 크게', vp: W1366.vp, scale: 'x-large' as const },
    { name: '320 아주 크게', vp: W320.vp, scale: 'x-large' as const },
    { name: '320', vp: { width: 320, height: 256 } },
    { name: '420', vp: { width: 420, height: 520 } },
    { name: '560', vp: { width: 560, height: 520 } },
  ]) {
    test(`T41.8·DC-41-1 ${c.name}: 칸 폭 ≥ 설정 면 내용 폭 50%, [원래 이름으로]는 칸 위 줄 끝에서 라벨·칸과 겹치지 않는다`, async ({ app }) => {
      await openWindow(app, 'name-edited', c);
      const reset = windowOf(app.page).getByRole('button', { name: t('filename.reset') });
      const r = await reset.evaluate((btn) => {
        const side = document.querySelector('.download-side')!;
        const cs = getComputedStyle(side);
        const area = side.querySelector('textarea')!;
        const label = document.querySelector(`label[for="${area.id}"]`)!;
        const rg = document.createRange();
        rg.selectNodeContents(label);
        const [a, b, l] = [area.getBoundingClientRect(), btn.getBoundingClientRect(), rg.getBoundingClientRect()];
        const content = side.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        return { ratio: a.width / content, above: b.bottom <= a.top + 0.5, clear: b.left >= l.right - 0.5 || b.top >= l.bottom - 0.5, end: Math.abs(b.right - parseFloat(getComputedStyle(btn).paddingRight) - a.right) };
      });
      expect(r.ratio).toBeGreaterThanOrEqual(0.5);
      expect(r.above, '칸 위 줄').toBe(true);
      expect(r.clear, '라벨과 겹치지 않음').toBe(true);
      expect(r.end, '줄 끝').toBeLessThanOrEqual(16);
    });
  }
});

// 검증 v1 visual3-7: 아주 크게 + 토스트에서 목록 머리의 sr-only 글(position: absolute)이 스크롤 영역 밖 문서 기준으로 놓여
// 문서가 484px 넘쳤다(창 전체가 위로 밀려 머리 줄이 사라질 수 있음). 스크롤 영역이 절대 위치 자손을 품어 문서는 넘치지 않는다
const removed: Scenario = { jobs: [job(1, { title: '받은 영상 하나', status: 'completed', finalBytes: 3_000_000_000, finishedAt: 1_767_322_001 }), job(2, { title: '받은 영상 둘', status: 'completed', finalBytes: 3_000_000_000, finishedAt: 1_767_322_002 })] };
/** 목록에서 하나를 지워 되돌리기 토스트를 띄운다 */
async function raiseToast(app: App) {
  await openJobs(app);
  await app.page.getByRole('article', { name: jobRowName('받은 영상 둘') }).focus();
  await app.page.keyboard.press('Delete');
  await app.page.locator('.notice-toast').waitFor();
  await rest(app.page);
}
for (const c of [W1366, { name: '1366 아주 크게', vp: W1366.vp, scale: 'x-large' as const }, { name: '320 아주 크게', vp: W320.vp, scale: 'x-large' as const }]) {
  test(`문서는 넘치지 않는다(펼친 목록 + 토스트 + 다운로드 창, ${c.name})`, async ({ app }) => {
    await openHome(app, c, { ...removed, resolve: { [R.url]: R } });
    await raiseToast(app);
    const over = () =>
      app.page.evaluate(() => {
        const se = document.scrollingElement as HTMLElement;
        return { y: Math.max(0, se.scrollHeight - se.clientHeight), x: Math.max(0, se.scrollWidth - se.clientWidth) };
      });
    expect(await over(), '토스트').toEqual({ y: 0, x: 0 });
    // 가장 낮은 창에서는 토스트가 단추 가까이 오므로 키로 닫는다
    await app.page.locator('[aria-controls="download-panel"]').press('Enter');
    await expect(app.page.locator('#download-panel')).toHaveCount(0);
    expect(await over(), '접은 목록').toEqual({ y: 0, x: 0 });
    await openDownload(app, R.url);
    await rest(app.page);
    expect(await over(), '토스트와 창').toEqual({ y: 0, x: 0 });
  });
}

// 검증 v1 MV1 하네스(x-card-toast w720 focus-obscured): 토스트가 뜬 동안 Tab으로 간 것이 토스트 아래 띠에 쉬어 가려졌다.
// 스크롤 영역의 아래 포커스 여백이 토스트 위끝까지 덮는다(+ 가장자리 하나)
test('홈 + 토스트: 아래 포커스 여백이 토스트 위끝 위까지 덮고, Tab으로 간 카드가 가리지 않는다(720×520)', async ({ app }) => {
  await openHome(app, W720, removed);
  await raiseToast(app);
  const { page } = app;
  await page.locator('[aria-controls="download-panel"]').click();
  await rest(page);
  const r = await page.evaluate(() => {
    const m = document.querySelector<HTMLElement>('.main')!;
    return { spb: parseFloat(getComputedStyle(m).scrollPaddingBottom), need: m.getBoundingClientRect().bottom - document.querySelector('.toast-card')!.getBoundingClientRect().top };
  });
  expect(r.need).toBeGreaterThan(0);
  expect(r.spb).toBeGreaterThanOrEqual(r.need);
  await page.keyboard.press('Shift');
  await page.locator('[data-card-title]').nth(3).evaluate((el) => (el as HTMLElement).focus());
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    await frames(page);
    const gap = await page.evaluate(() => document.querySelector('.toast-card')!.getBoundingClientRect().top - document.activeElement!.getBoundingClientRect().bottom);
    expect(gap, `${i}번째`).toBeGreaterThanOrEqual(0);
  }
});

// 검증 v1 visual-1(decisions 개정 22): 업데이트 배너도 DC-60 ⑭ 높이 상한 B = 창 높이 − 툴바 아래끝 − control-h − edge. 넘치면 배너 자리가
// 스크롤하고, 배너가 밀어낸 본문 포커스(홈의 찾기 칸)는 창 안이다(2.4.11 offscreen-at-rest). 위 막대의 주소 칸도 가리지 않는다
// 업데이트 실패 배너(updateFailed)도 같은 상한이다(MV1 리뷰 D6): 실패 장면은 누른 단추에 포커스가 남으므로 배너 밖으로 옮겨 본문 포커스 갈래를 본다
for (const slug of ['x-update-downloading', 'x-update-downloading-bytes', 'x-update-failed', 'x-update-untrusted']) {
  for (const c of [{ name: '320×231 아주 크게', vp: W320.vp, scale: 'x-large' as const }, W1366]) {
    test(`업데이트 배너 높이 상한·포커스 창 안(${slug}, ${c.name})`, async ({ app }) => {
      await openScene(app, slug, c);
      const search = app.page.getByRole('searchbox');
      await search.focus();
      await frames(app.page);
      await frames(app.page);
      const r = await app.page.evaluate(() => {
        const slot = document.querySelector<HTMLElement>('[data-banner-slot]')!;
        const bar = document.querySelector('.toolbar')!.getBoundingClientRect();
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--control-h);width:var(--edge)';
        document.body.append(probe);
        const pr = probe.getBoundingClientRect();
        probe.remove();
        const cap = Math.floor(innerHeight - bar.bottom - pr.height - pr.width);
        const a = document.activeElement as HTMLElement;
        const ar = a.getBoundingClientRect();
        const url = document.querySelector('#url-input')!;
        const ur = url.getBoundingClientRect();
        return {
          cap,
          h: slot.getBoundingClientRect().height,
          overflow: slot.hasAttribute('data-overflow'),
          scrolls: getComputedStyle(slot).overflowY,
          inView: ar.top >= bar.bottom - 0.5 && ar.bottom <= innerHeight + 0.5,
          urlInView: ur.top >= 0 && ur.bottom <= innerHeight + 0.5 && document.elementFromPoint(ur.left + ur.width / 2, ur.top + ur.height / 2) === url,
        };
      });
      expect(r.h).toBeLessThanOrEqual(r.cap + 1);
      if (r.overflow) expect(r.scrolls).toBe('auto');
      await expect(search).toBeFocused();
      expect(r.inView, '본문 포커스 창 안').toBe(true);
      expect(r.urlInView, '주소 칸이 보임').toBe(true);
    });
  }
}

// MV1 리뷰 D6, app.md 351 ④ (나): 포커스가 배너 안(누른 [지금 업데이트]·[다시 시도]·[업데이트 확인])이면 상한을 두지 않는다. 상한 안 스크롤이면
// 단추만 맞춰지고 같은 배너의 진행·실패 글(막힌 이유)이 칸 밖으로 잘렸다. 배너 칸은 max-height 없음·넘침 없음이고 포커스 단추는 창 안이다
for (const slug of ['x-update-installing', 'x-update-failed', 'x-update-untrusted']) {
  test(`업데이트 배너 안 포커스면 상한 없음(${slug}, 320×231 아주 크게)`, async ({ app }) => {
    await openScene(app, slug, { name: '320×231 아주 크게', vp: W320.vp, scale: 'x-large' });
    await frames(app.page);
    await frames(app.page);
    const r = await app.page.evaluate(() => {
      const slot = document.querySelector<HTMLElement>('[data-banner-slot]')!;
      const a = document.activeElement as HTMLElement;
      const ar = a.getBoundingClientRect();
      const bar = document.querySelector('.toolbar')!.getBoundingClientRect();
      return {
        inside: slot.contains(a) && a !== slot,
        maxH: getComputedStyle(slot).maxHeight,
        overflow: slot.hasAttribute('data-overflow'),
        clipped: slot.scrollHeight > slot.clientHeight + 1,
        inView: ar.top >= bar.bottom - 0.5 && ar.bottom <= innerHeight + 0.5,
      };
    });
    expect(r.inside, '포커스가 배너 안').toBe(true);
    expect(r.maxH).toBe('none');
    expect(r.overflow).toBe(false);
    expect(r.clipped, '배너 칸 안에서 잘린 내용').toBe(false);
    expect(r.inView, '포커스 단추 창 안').toBe(true);
  });
}

// UI 개편 DC-26 ② T26.7: 생방송만 다루는 대화상자(D2 생방송 분기·D8·받는 것이 모두 생방송인 D1)에는 '다운로드' 낱말이 없고 '녹화'가 있다
const REC = '녹화 중인 방송';
for (const [name, ask] of [
  ['D2', (app: App) => pickMenu(app.page.locator('article[data-job-id]').first(), t('common.cancel'))],
  ['D8', (app: App) => app.page.locator('article[data-job-id]').getByRole('button', { name: t('action.stopRecording'), exact: true }).click()],
  ['D1', (app: App) => app.ctl((c) => c.emit('close-requested', { running: 1 }), null)],
] as const) {
  test(`T26.7 ${name}: 대화상자에 다운로드 낱말 0, 녹화 ≥ 1`, async ({ app }) => {
    await openWithJobs(app, { auth, jobs: [job(1, { title: REC, kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() })] });
    await ask(app);
    const dialog = app.page.getByRole('alertdialog');
    await expect(dialog).toHaveCount(1);
    const text = (await dialog.textContent()) ?? '';
    expect(text).not.toContain('다운로드');
    expect(text).toContain('녹화');
  });
}
