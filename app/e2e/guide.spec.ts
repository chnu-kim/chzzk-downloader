// 처음 안내(app.md 구현 중 변경 993, ADR-0811): 카드, 직접 해 보는 네 단계, 마침 띠, 영상이 없는 채널, 설정에서 다시 보기.
// 다운로드 창·채널 메뉴·설정은 실제 화면 그대로다. 데이터는 합성이다.
import type { Page } from '@playwright/test';
import { channelClips, channelVideos } from '../src/test/channelFixtures';
import { libraryRecord, resolved } from '../src/test/fixtures';
import { err, MY_CHANNEL_ID, OTHER_CHANNEL_ID, signedInAs } from '../src/test/jobFixtures';
import { t, type CopyKey } from './copy';
import { openPane } from './settings-nav';
import { expect, openDownload, test, type App } from './fixtures';
import type { Scenario } from './mock/backend';

const OTHER_NAME = '맡은 채널';
const solo = signedInAs(MY_CHANNEL_ID);
const auth = { ...solo, delegatedChannels: [{ channelId: OTHER_CHANNEL_ID, channelName: OTHER_NAME }] };
const url = (no: number) => `https://chzzk.naver.com/video/${no}`;
const video = (no: number, over: Parameters<typeof resolved>[0] = {}) => {
  const v = resolved({ url: url(no), content: { kind: 'video', videoNo: no }, ownership: 'own', ...over });
  return { ...v, meta: { ...v.meta, title: `영상 ${no}`, channelId: MY_CHANNEL_ID } };
};
/** 손잡이를 잡으면 영상을 연다. 답이 오지 않는 주소를 주어 읽는 중에 머물게 한다 */
const HLS_SRC = 'http://watch.example.invalid/pl.m3u8';
const nine = Array.from({ length: 9 }, (_, i) => i + 1);
/** 내 채널에 영상 9개(9번이 맨 앞)와 클립 2개, 맡은 채널에 영상 3개. 카드에 아직 답하지 않았다 */
const base = {
  auth,
  guide: 'updated',
  channels: {
    [MY_CHANNEL_ID]: { videos: channelVideos(nine), clips: [{ clips: channelClips(['a', 'b']).clips }] },
    [OTHER_CHANNEL_ID]: { videos: { videos: channelVideos([21, 22, 23]).videos } },
  },
  watchSrc: HLS_SRC,
  resolve: Object.fromEntries(nine.map((n) => [url(n), video(n)])),
} satisfies Scenario;
/** 바뀐 것은 이미 알린 사람 */
const none = { ...base, guide: 'noticed', guideTipSeen: false, channels: { ...base.channels, [MY_CHANNEL_ID]: { videos: channelVideos([]), clips: base.channels[MY_CHANNEL_ID].clips } } } satisfies Scenario;

test.beforeEach(({ page }) => page.route(HLS_SRC, () => {}));

const card = (p: Page) => p.locator('.window[data-size="card"]');
const callout = (p: Page) => p.locator('.callout');
const ring = (p: Page) => p.locator('.guide-ring');
const done = (p: Page) => p.getByRole('group', { name: t('guide.done.title') });
const dialog = (p: Page) => p.locator('.window[data-size="wide"]');
const button = (p: Page, key: CopyKey) => p.getByRole('button', { name: t(key), exact: true });
const account = (p: Page) => p.locator('[data-account-button]');
const nav = (p: Page, view: 'files' | 'settings') => p.locator(`[data-view-button="${view}"]`);
const tab = (p: Page, key: CopyKey) => p.getByRole('tab', { name: t(key) });
const startHandle = (p: Page) => p.locator('[data-guide="handle"]');
const at = (p: Page, key: CopyKey) => expect(callout(p).getByRole('heading', { name: t(key), exact: true })).toBeVisible();
const patches = async (app: App) => ((await app.args('update_settings')) as { patch: object }[]).map((a) => a.patch);
/** 고리가 이 요소를 두르는가 */
async function ringed(p: Page, selector: string, gap: number) {
  await expect(async () => {
    const [r, a] = [(await ring(p).boundingBox())!, (await p.locator(selector).first().boundingBox())!];
    for (const [got, want] of [[r.x, a.x - gap], [r.y, a.y - gap], [r.width, a.width + 2 * gap], [r.height, a.height + 2 * gap]]) expect(Math.abs(got - want)).toBeLessThanOrEqual(1);
  }).toPass({ timeout: 5000 });
}
/** 말풍선이 창 안에 다 들어온다 */
async function inView(p: Page, box = callout(p)) {
  const { width, height } = p.viewportSize()!;
  const b = (await box.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(width);
  expect(b.y + b.height).toBeLessThanOrEqual(height);
}
/** 처음 켠 것처럼 연다: 한 시험에서 두 번 열 때 앞에서 답한 것이 남지 않게 */
async function open(app: App, over: Scenario = {}) {
  if (app.page.url().startsWith('http')) await app.page.evaluate(() => sessionStorage.clear());
  await app.open({ ...base, ...over });
}
async function start(app: App, over: Scenario = {}) {
  await open(app, over);
  await button(app.page, 'guide.start').click();
  await at(app.page, 'guide.video.title');
}
async function toHandle(p: Page) {
  await button(p, 'guide.skip').click();
  await at(p, 'guide.range.title');
  await button(p, 'guide.skip').click();
  await at(p, 'guide.handle.title');
}
async function drag(p: Page, by: number) {
  const b = (await startHandle(p).locator('.face').boundingBox())!;
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await p.mouse.down();
  await expect(ring(p)).toHaveCount(0);
  await p.mouse.move(b.x + by, b.y + b.height / 2, { steps: 5 });
  await p.mouse.up();
}

test.describe('카드', () => {
  for (const kind of ['installed', 'updated'] as const)
    test(`${kind}: 닫으면 초점은 주소 칸이고, 새로고침해도 다시 안 뜬다`, async ({ app }) => {
      const { page } = app;
      await app.open({ ...base, guide: kind });
      await expect(card(page)).toHaveAccessibleName(t(`guide.${kind}.title`));
      await expect(card(page)).toHaveAccessibleDescription(t(`guide.${kind}.body`));
      await expect(card(page)).toBeFocused();
      await button(page, 'common.close').click();
      await expect(card(page)).toHaveCount(0);
      await expect(page.locator('#url-input')).toBeFocused();
      expect(await patches(app)).toEqual([{ guide: 'done' }]);
      await page.reload();
      await page.locator('[data-guide="card"]').first().waitFor();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expect(card(page)).toHaveCount(0);
    });

  test('두 단추는 다운로드 창의 두 단추와 글자·높이가 같고, 그림의 동그라미는 닉네임과 같은 색이다', async ({ app }) => {
    const { page } = app;
    await app.open(base);
    const look = (l: ReturnType<Page['locator']>) =>
      l.evaluateAll((all) => all.map((el) => ({ size: getComputedStyle(el).fontSize, weight: getComputedStyle(el).fontWeight, height: el.getBoundingClientRect().height })));
    const mine = await look(card(page).getByRole('button'));
    const face = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await face('.window .round')).toBe(await face('[data-account-button] .avatar'));
    await button(page, 'common.close').click();
    await page.locator('[data-card-title]').first().click();
    await expect(dialog(page).locator('.download-foot .btn')).toHaveCount(2);
    expect(mine).toEqual(await look(dialog(page).locator('.download-foot .btn')));
    expect(mine.map((b) => b.height)).toEqual([36, 36]);
  });

  test('채널 메뉴를 키보드로 열면 줄의 초점 테두리가 잘리지 않는다', async ({ app }) => {
    const { page } = app;
    await app.open({ ...base, guide: 'done' });
    await account(page).focus();
    await page.keyboard.press('Enter');
    const row = page.getByRole('menuitemradio').first();
    await expect(row).toBeFocused();
    const cut = await row.evaluate((el) => {
      const s = getComputedStyle(el);
      const out = s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth);
      const reach = out + parseFloat(s.outlineOffset);
      const r = el.getBoundingClientRect();
      const box = el.closest('.menu-group')!.getBoundingClientRect();
      return { out, left: box.left - (r.left - reach), top: box.top - (r.top - reach), right: r.right + reach - box.right };
    });
    expect(cut.out).toBe(2);
    expect(Math.max(cut.left, cut.top, cut.right)).toBeLessThanOrEqual(0);
  });

  test('답하지 않고 새로고침하면 다시 뜬다', async ({ app }) => {
    await app.open(base);
    await expect(card(app.page)).toBeVisible();
    await app.page.reload();
    await expect(card(app.page)).toBeVisible();
    expect(await patches(app)).toEqual([]);
  });

  test('배너가 있거나 주소로 창을 먼저 열었으면 그 실행에서는 뜨지 않는다', async ({ app }) => {
    const { page } = app;
    await app.open({ ...base, auth: { ...auth, offline: { since: 1_767_322_800, graceUntil: 1_999_999_999 } } });
    await expect(page.locator('[data-banner-slot]').first()).toBeVisible();
    await page.locator('[data-guide="card"]').first().waitFor();
    await expect(card(page)).toHaveCount(0);

    // 새로고침은 다시 켠 것과 같다. 목록이 늦게 오는 사이에 주소로 창을 연다
    await app.open({ ...base, channelHold: [MY_CHANNEL_ID] });
    await openDownload(app, url(9));
    await app.ctl((c, id) => c.releaseHold(id), MY_CHANNEL_ID);
    await button(page, 'common.cancel').click();
    await expect(dialog(page)).toHaveCount(0);
    await page.locator('[data-guide="card"]').first().waitFor();
    await expect(card(page)).toHaveCount(0);
    expect(await patches(app)).toEqual([]);

    await app.open(base);
    await expect(card(page)).toBeVisible();
  });
});

test.describe('둘러보기', () => {
  test('카드에서 마침까지: 실제 다운로드 창으로 하고, 다운로드는 하지 않는다', async ({ app }) => {
    const { page } = app;
    await start(app);
    await expect(callout(page)).toBeFocused();
    await ringed(page, '.card .thumb', 0);
    await page.locator('[data-card-title]').first().click();
    await at(page, 'guide.range.title');
    await expect(callout(page)).toBeFocused();
    await ringed(page, '[data-guide="range"]', -2);
    await page.locator('[data-guide="range"]').click();
    await at(page, 'guide.handle.title');
    await ringed(page, '[data-guide="handle"] .face', 2);
    await drag(page, 120);
    await at(page, 'guide.handleDone.title');
    await expect(callout(page).locator('p')).toHaveText(/^\d+:\d\d:\d\d~3:12:45$/);
    await expect(ring(page)).toHaveCount(0);
    await button(page, 'guide.next').click();
    await expect(dialog(page)).toHaveCount(0);
    await at(page, 'guide.account.title');
    await expect(callout(page)).toBeFocused();
    await ringed(page, '[data-account-button]', -2);
    await account(page).click();
    await expect(done(page)).toBeVisible();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByRole('menuitemradio').first()).toBeFocused();
    // 띠 밖을 누르면 닫히고, 누른 것은 그대로 된다
    await page.getByRole('menuitemradio', { name: OTHER_NAME }).click();
    await expect(done(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(OTHER_NAME);
    expect(await app.args('enqueue')).toEqual([]);
    expect(await patches(app)).toEqual([{ guide: 'done' }]);
  });

  test('키보드만으로 끝까지. 단계마다 Tab이 짚은 것과 말풍선을 돈다', async ({ app }) => {
    const { page } = app;
    await app.open(base);
    await expect(card(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(button(page, 'guide.start')).toBeFocused();
    await page.keyboard.press('Enter');
    await at(page, 'guide.video.title');
    const lap = async (target: ReturnType<Page['locator']>) => {
      await expect(callout(page)).toBeFocused();
      for (const stop of [target, button(page, 'guide.skip'), button(page, 'guide.stop'), target]) {
        await page.keyboard.press('Tab');
        await expect(stop).toBeFocused();
      }
    };
    await lap(page.locator('[data-card-title]').first());
    await page.keyboard.press('Enter');
    await at(page, 'guide.range.title');
    await lap(page.locator('[data-guide="range"]'));
    await page.keyboard.press('Space');
    await at(page, 'guide.handle.title');
    await lap(startHandle(page));
    await page.keyboard.press('ArrowRight');
    await at(page, 'guide.handleDone.title');
    await expect(startHandle(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(button(page, 'guide.next')).toBeFocused();
    await page.keyboard.press('Enter');
    await at(page, 'guide.account.title');
    await lap(account(page));
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(button(page, 'guide.skip')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(done(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(done(page)).toHaveCount(0);
    await expect(account(page)).toBeFocused();
  });

  test('창 안에서 Esc 두 번: 안내가 먼저, 그다음 창', async ({ app }) => {
    const { page } = app;
    await start(app);
    await button(page, 'guide.skip').click();
    await at(page, 'guide.range.title');
    await page.keyboard.press('Escape');
    await expect(callout(page)).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
    await expect(page.locator('[data-guide="range"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(callout(page)).toHaveCount(0);
  });

  for (const [side, by] of [['start', 100], ['end', -100]] as const)
    test(`끄는 중의 Esc는 끌기만 되돌린다(${side})`, async ({ app }) => {
      const { page } = app;
      await start(app);
      await toHandle(page);
      const handle = page.locator(`[data-timeline] [data-side="${side}"]`);
      const before = await handle.getAttribute('aria-valuenow');
      const b = (await handle.locator('.face').boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + by, b.y + b.height / 2, { steps: 4 });
      await expect(handle).not.toHaveAttribute('aria-valuenow', before!);
      await page.keyboard.press('Escape');
      await expect(handle).toHaveAttribute('aria-valuenow', before!);
      await expect(callout(page)).toBeVisible();
      await expect(dialog(page)).toBeVisible();
      await page.mouse.up();
    });

  test('타임라인을 확대해 손잡이가 옮겨지면 화살표도 따라간다', async ({ app }) => {
    const { page } = app;
    await start(app);
    await toHandle(page);
    await drag(page, 150);
    await at(page, 'guide.handleDone.title');
    const face = startHandle(page).locator('.face');
    const mid = async (l: ReturnType<Page['locator']>) => {
      const b = (await l.boundingBox())!;
      return b.x + b.width / 2;
    };
    // 손잡이보다 오른쪽을 붙들고 확대한다: 손잡이는 왼쪽으로 밀린다
    const track = (await page.locator('[data-timeline] .track').boundingBox())!;
    await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2);
    await page.keyboard.down('Control');
    const twoFrames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    // 처음 확대하면 범위 막대가 생긴다. 그다음 확대는 손잡이의 자리만 바꾼다
    await page.mouse.wheel(0, -100);
    await expect(dialog(page).getByRole('scrollbar')).toBeVisible();
    for (let i = 0; i < 3; i++) {
      await twoFrames();
      const before = await mid(face);
      await page.mouse.wheel(0, -100);
      await expect.poll(async () => Math.abs((await mid(face)) - before)).toBeGreaterThan(3);
      await twoFrames();
      expect(Math.abs((await mid(callout(page).locator('.callout-arrow'))) - (await mid(face)))).toBeLessThanOrEqual(2);
    }
    await expect(startHandle(page)).toHaveAttribute('data-placement', 'inside');
    await page.keyboard.up('Control');
  });

  test('채널이 하나면 세 단계이고 닉네임을 묻지 않는다', async ({ app }) => {
    const { page } = app;
    await start(app, { auth: solo, channels: { [MY_CHANNEL_ID]: base.channels[MY_CHANNEL_ID] } });
    await expect(callout(page).getByRole('img', { name: t('guide.progress.a11y', { total: 3, now: 1 }) })).toBeVisible();
    await toHandle(page);
    await button(page, 'guide.skip').click();
    await expect(done(page)).toBeFocused();
    await button(page, 'common.close').click();
    await expect(done(page)).toHaveCount(0);
  });

  test.describe('움직임을 켠 채', () => {
    test.use({ reducedMotion: 'no-preference' });
    test('창이 사라진 뒤에도 초점은 마침 띠에 있다', async ({ app }) => {
      const { page } = app;
      await start(app, { auth: solo, channels: { [MY_CHANNEL_ID]: base.channels[MY_CHANNEL_ID] } });
      await toHandle(page);
      await button(page, 'guide.skip').click();
      await expect(page.locator('.window')).toHaveCount(0);
      await expect(done(page)).toBeVisible();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expect(done(page)).toBeFocused();
    });
  });

  test('가장 작은 창의 아주 큰 글자에서도 짚은 카드를 덮지 않는다', async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 720, height: 520 });
    await start(app, { settings: { textScale: 'x-large' } });
    await inView(page);
    await expect(async () => {
      const [c, a] = [(await callout(page).boundingBox())!, (await page.locator('#card-v9').boundingBox())!];
      const across = Math.min(c.x + c.width, a.x + a.width) - Math.max(c.x, a.x);
      const down = Math.min(c.y + c.height, a.y + a.height) - Math.max(c.y, a.y);
      expect(Math.min(across, down)).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5000 });
  });

  test('안 받은 영상부터 짚고, 모두 받았으면 첫 영상을 짚는다', async ({ app }) => {
    const { page } = app;
    const got = (nos: number[]) => nos.map((id) => libraryRecord(id, { channelId: MY_CHANNEL_ID, jobId: null }));
    await start(app, { library: got([9, 8]) });
    await ringed(page, '#card-v7 .thumb', 0);
    await start(app, { library: got(nine) });
    await ringed(page, '#card-v9 .thumb', 0);
  });

  test('구간을 고를 수 없는 영상은 닫으면 넘어가고, 불러오기 실패는 영상으로 돌아온다', async ({ app }) => {
    const { page } = app;
    await start(app, { resolve: { ...base.resolve, [url(9)]: { ...video(9), playbackKind: 'live' } } });
    await button(page, 'guide.skip').click();
    await expect(dialog(page).locator('.download-status')).toBeAttached();
    await expect(callout(page)).toHaveCount(0);
    await dialog(page).getByRole('button', { name: t('common.cancel'), exact: true }).click();
    await at(page, 'guide.account.title');

    await start(app, { resolve: { [url(9)]: { error: err('network') } } });
    await button(page, 'guide.skip').click();
    await expect(dialog(page)).toBeVisible();
    await expect(callout(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await at(page, 'guide.video.title');
  });

  test('도중에 정말로 다운로드해도 이어진다', async ({ app }) => {
    const { page } = app;
    await start(app);
    await button(page, 'guide.skip').click();
    await at(page, 'guide.range.title');
    await dialog(page).locator('.download-foot .btn-primary').click();
    await expect(dialog(page)).toHaveCount(0);
    await at(page, 'guide.account.title');
    expect(await app.args('enqueue')).toHaveLength(1);
  });

  test('구간을 넣고 창이 남으면 숨었다가, 창을 닫으면 이어진다', async ({ app }) => {
    const { page } = app;
    await start(app);
    await toHandle(page);
    await startHandle(page).focus();
    await page.keyboard.press('PageUp');
    await at(page, 'guide.handleDone.title');
    await dialog(page).locator('.download-foot .btn-primary').click();
    await expect.poll(async () => (await app.args('enqueue')).length).toBe(1);
    await expect(callout(page)).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await at(page, 'guide.account.title');
  });

  test('다른 화면에 갔다 오면 같은 단계가 다시 보이고 초점은 그대로다', async ({ app }) => {
    const { page } = app;
    await start(app);
    await nav(page, 'settings').click();
    await expect(callout(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await at(page, 'guide.video.title');
    await expect(nav(page, 'settings')).toBeFocused();
    await nav(page, 'files').click();
    await expect(callout(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await at(page, 'guide.video.title');
    await expect(nav(page, 'files')).toBeFocused();
    await tab(page, 'kind.clip').click();
    await expect(callout(page)).toHaveCount(0);
    await tab(page, 'home.tab.videos').click();
    await at(page, 'guide.video.title');
    await expect(tab(page, 'home.tab.videos')).toBeFocused();
    await ringed(page, '.card .thumb', 0);
  });

  const pick = async (page: Page, name: string) => {
    await account(page).click();
    await page.getByRole('menuitemradio', { name }).click();
  };
  test('도중에 채널을 바꾸면 그 채널의 영상을 짚는다', async ({ app }) => {
    const { page } = app;
    await start(app);
    await pick(page, OTHER_NAME);
    await ringed(page, '#card-v23 .thumb', 0);
    await at(page, 'guide.video.title');
  });

  test('영상이 없는 채널로 바꾸면 숨었다가, 돌아오면 다시 보인다', async ({ app }) => {
    const { page } = app;
    await start(app, { channels: { ...base.channels, [OTHER_CHANNEL_ID]: { videos: channelVideos([]) } } });
    await pick(page, OTHER_NAME);
    await expect(callout(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: t('guide.empty.videos.title') })).toBeVisible();
    await pick(page, '내 채널');
    await at(page, 'guide.video.title');
    await ringed(page, '#card-v9 .thumb', 0);
  });

  test('도중에 새로고침하면 끝나고 다시 뜨지 않는다', async ({ app }) => {
    const { page } = app;
    await start(app);
    await page.reload();
    await page.locator('[data-guide="card"]').first().waitFor();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(card(page)).toHaveCount(0);
    await expect(callout(page)).toHaveCount(0);
  });

  test('스크롤로 대상이 나가면 고리만 숨고, 돌아오면 다시 두른다. 창 크기를 바꿔도 따라간다', async ({ app }) => {
    const { page } = app;
    await start(app, { channels: { ...base.channels, [MY_CHANNEL_ID]: { videos: channelVideos(Array.from({ length: 30 }, (_, i) => i + 1)) } } });
    const main = page.locator('.main');
    await main.evaluate((e) => (e.scrollTop = e.scrollHeight));
    await expect(ring(page)).toBeHidden();
    await inView(page);
    await main.evaluate((e) => (e.scrollTop = 0));
    await ringed(page, '.card .thumb', 0);
    for (const [width, height] of [[720, 520], [1280, 800], [600, 560]]) {
      await page.setViewportSize({ width, height });
      await ringed(page, '.card .thumb', 0);
      await inView(page);
    }
  });
});

test.describe('영상이 없는 채널', () => {
  test('업데이트한 뒤에는 [둘러보기] 없는 카드로 알리고, 새로고침해도 다시 안 뜬다', async ({ app }) => {
    const { page } = app;
    await app.open({ ...none, guide: 'updated' });
    await expect(card(page).getByRole('heading', { name: t('guide.updated.title') })).toBeVisible();
    await expect(card(page).getByRole('button')).toHaveText([t('common.close')]);
    await expect(callout(page)).toHaveCount(0);
    await card(page).getByRole('button', { name: t('common.close') }).click();
    await at(page, 'guide.hint.title');
    expect(await patches(app)).toEqual([{ guide: 'noticed' }]);
    await page.reload();
    await at(page, 'guide.hint.title');
    await expect(card(page)).toHaveCount(0);
    // 영상이 있는 채널로 바꾸면 그때 둘러보기를 권한다
    await account(page).click();
    await page.getByRole('menuitemradio', { name: OTHER_NAME }).click();
    await expect(card(page).getByRole('heading', { name: t('guide.installed.title') })).toBeVisible();
    await expect(button(page, 'guide.start')).toBeVisible();
  });

  test('닉네임 말풍선은 초점을 두고 뜨고, 영상이 있는 채널을 고르면 카드가 뜬다', async ({ app }) => {
    const { page } = app;
    await app.open(none);
    await at(page, 'guide.hint.title');
    await expect(page.locator('#url-input')).toBeFocused();
    await expect(account(page)).toHaveAccessibleDescription(`${t('guide.hint.title')} ${t('guide.hint.body')}`);
    await ringed(page, '[data-account-button]', -2);
    await expect(card(page)).toHaveCount(0);
    await account(page).click();
    await expect(callout(page)).toHaveCount(0);
    expect(await patches(app)).toEqual([{ guideTipSeen: true }]);
    await page.getByRole('menuitemradio', { name: OTHER_NAME }).click();
    await expect(card(page)).toBeVisible();
  });

  test('[확인]과 Esc로 닫고, 새로고침해도 다시 안 뜬다', async ({ app }) => {
    const { page } = app;
    await app.open(none);
    await at(page, 'guide.hint.title');
    await page.keyboard.press('Escape');
    await expect(callout(page)).toHaveCount(0);
    await expect(page.locator('#url-input')).toBeFocused();
    await page.reload();
    await page.getByRole('heading', { name: t('guide.empty.videos.title') }).waitFor();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(callout(page)).toHaveCount(0);
  });

  test('[클립 n개 보기]로 클립 탭에 갔다 돌아온다', async ({ app }) => {
    const { page } = app;
    await app.open(none);
    await at(page, 'guide.hint.title');
    await button(page, 'guide.ok').click();
    await expect(account(page)).toBeFocused();
    await page.getByRole('button', { name: t('guide.empty.clips', { n: '2' }) }).click();
    await expect(tab(page, 'kind.clip')).toBeFocused();
    await expect(tab(page, 'kind.clip')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.card-grid > li')).toHaveCount(2);
    await tab(page, 'home.tab.videos').click();
    await expect(page.getByRole('heading', { name: t('guide.empty.videos.title') })).toBeVisible();
    await expect(callout(page)).toHaveCount(0);
  });
});

test.describe('설정에서 다시 보기', () => {
  test('홈으로 가서 시작하고, 끝낸 뒤 다시 볼 수 있다', async ({ app }) => {
    const { page } = app;
    await app.open({ ...base, guide: 'done' });
    await tab(page, 'kind.clip').click();
    for (let i = 0; i < 2; i++) {
      await nav(page, 'settings').click();
      await openPane(page, 'about');
      await button(page, 'guide.start').click();
      await at(page, 'guide.video.title');
      await expect(callout(page)).toBeFocused();
      await expect(tab(page, 'home.tab.videos')).toHaveAttribute('aria-selected', 'true');
      await button(page, 'guide.stop').click();
      await expect(callout(page)).toHaveCount(0);
      await expect(account(page)).toBeFocused();
    }
    expect(await patches(app)).toEqual([]);
  });

  test('영상이 없는 채널에서는 흐리고 눌러도 그대로다', async ({ app }) => {
    const { page } = app;
    await app.open({ ...none, guide: 'done', guideTipSeen: true });
    await nav(page, 'settings').click();
    await openPane(page, 'about');
    const start = button(page, 'guide.start');
    await expect(start).toHaveAttribute('aria-disabled', 'true');
    await expect(start).toHaveAccessibleDescription(`${t('guide.settings.title')} ${t('guide.settings.blocked.help')}`);
    await start.click({ force: true });
    await expect(start).toBeVisible();
  });
});

test('720×520과 아주 크게 글자: 카드의 단추와 말풍선이 창 안에 들어온다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 520 });
  for (const textScale of ['default', 'x-large'] as const) {
    await open(app, { settings: { textScale } });
    await inView(page, card(page));
    for (const key of ['common.close', 'guide.start'] as const) await expect(button(page, key)).toBeInViewport({ ratio: 1 });
    await button(page, 'guide.start').click();
    await at(page, 'guide.video.title');
    await inView(page);
    await button(page, 'guide.skip').click();
    await at(page, 'guide.range.title');
    await inView(page);
    await button(page, 'guide.skip').click();
    await at(page, 'guide.handle.title');
    await inView(page);
    await button(page, 'guide.skip').click();
    await at(page, 'guide.account.title');
    await inView(page);
    await button(page, 'guide.skip').click();
    await expect(done(page)).toBeVisible();
    await inView(page, done(page));
  }
});

for (const colorScheme of ['light', 'dark'] as const)
  test(`접근성(${colorScheme}): 카드, 단계, 마침 띠, 빈 화면`, async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ colorScheme });
    await app.open(base);
    await expect(card(page)).toBeVisible();
    await app.axe('카드', '.window');
    await button(page, 'guide.start').click();
    await at(page, 'guide.video.title');
    await app.axe('영상 단계', '[data-guide-layer]');
    await toHandle(page);
    await app.axe('손잡이 단계', '.window');
    await button(page, 'guide.skip').click();
    await at(page, 'guide.account.title');
    await button(page, 'guide.skip').click();
    await expect(done(page)).toBeVisible();
    await app.axe('마침 띠', '[data-guide-layer]');
    await open(app, none);
    await at(page, 'guide.hint.title');
    await app.axe('빈 화면과 말풍선');
  });

test('강제 색: 고리는 선으로 남고 어둠과 화살표는 없다. 움직임을 켜도 끝까지 간다', async ({ app }) => {
  const { page } = app;
  await page.emulateMedia({ forcedColors: 'active' });
  await start(app);
  const look = await ring(page).evaluate((e) => [getComputedStyle(e).outlineStyle, getComputedStyle(e).outlineWidth, getComputedStyle(e).boxShadow]);
  expect(look).toEqual(['solid', '2px', 'none']);
  await expect(page.locator('.callout-arrow')).toBeHidden();

  await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'no-preference' });
  await start(app);
  await toHandle(page);
  await ringed(page, '[data-guide="handle"] .face', 2);
  await button(page, 'guide.skip').click();
  await at(page, 'guide.account.title');
  await ringed(page, '[data-account-button]', -2);
  await expect(callout(page)).toBeFocused();
});
