// 채널 홈(계약 30, ADR-0809): 홈을 드나드는 왕복, 카드와 다운로드 단추, 목록을 다시 불러오기, 배치. 데이터는 합성이다.
import type { Locator, Page } from '@playwright/test';
import type { ChannelVideosDto, JobDto, SettingsDto } from '../src/lib/bindings';
import { channelClip, channelClips, channelVideo, channelVideos } from '../src/test/channelFixtures';
import { libraryRecord, resolved } from '../src/test/fixtures';
import { err, job, MY_CHANNEL_ID, OTHER_CHANNEL_ID, prog, signedInAs } from '../src/test/jobFixtures';
import { errorCopy, t, type CopyKey } from './copy';
import { expect, openJobs, test, type App } from './fixtures';
import type { Scenario } from './mock/backend';

const OTHER_NAME = '맡은 채널';
const auth = { ...signedInAs(MY_CHANNEL_ID), delegatedChannels: [{ channelId: OTHER_CHANNEL_ID, channelName: OTHER_NAME }] };
const nos = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const clips = (from: number, n: number) => channelClips([]).clips.concat(nos(n).map((i) => channelClip(`c${from + i}`, { title: `클립 ${from + i}` })));
/** 내 채널: 영상 30개(1~3은 다운로드함), 클립 30개. 맡은 채널: 영상 12개 */
const base = {
  auth,
  channels: {
    [MY_CHANNEL_ID]: { videos: channelVideos(nos(30)), clips: [{ clips: clips(0, 30) }] },
    [OTHER_CHANNEL_ID]: { videos: { videos: nos(12).map((i) => channelVideo(100 + i, { title: `맡은 영상 ${i}` })) } },
  },
  library: nos(3).map((id) => libraryRecord(id, { channelId: MY_CHANNEL_ID, jobId: null })),
} satisfies Scenario;
const running = (over: Partial<JobDto> = {}) =>
  job(1, { title: '영상 30', status: 'running', channelId: MY_CHANNEL_ID, content: { kind: 'video', videoNo: 30 }, progress: prog({ bytes: 40, totalBytes: 100 }), ...over });
const done = (id: number, title: string) => job(id, { title, status: 'completed', finalBytes: 10 });

const main = (p: Page) => p.locator('.main');
const card = (p: Page, title: string) => p.getByRole('article').filter({ has: p.locator('[data-card-title]').getByText(title, { exact: true }) });
const cardButton = (p: Page, title: string) => p.locator('[data-card-title]').filter({ hasText: new RegExp(`^${title}(?!\\d)`) });
const cards = (p: Page) => p.locator('.card-grid > li');
const tab = (p: Page, key: CopyKey) => p.getByRole('tab', { name: t(key) });
const chip = (p: Page, key: CopyKey) => p.getByRole('radio', { name: new RegExp(`^${t(key)}`) });
const search = (p: Page) => p.getByRole('searchbox');
const urlInput = (p: Page) => p.getByLabel(t('url.label'), { exact: true });
const nav = (p: Page, view: 'files' | 'settings') => p.locator(`[data-view-button="${view}"]`);
const account = (p: Page) => p.locator('[data-account-button]');
const toggle = (p: Page) => p.locator('[aria-controls="download-panel"]');
const dialog = (p: Page) => p.getByRole('dialog');
const top = (l: Locator) => l.evaluate((e) => e.scrollTop);
const line = (p: Page) => p.locator('.home-head h1 + p');

async function open(app: App, over: Scenario = {}) {
  await app.open({ ...base, ...over });
  await cards(app.page).first().waitFor();
}
/** 준비: 찾는 말을 넣은 직후에는 앱이 새 목록의 처음으로 한 번 맞춘다. 그 뒤에 자리가 남을 때까지 옮긴다 */
async function scrollTo(page: Page, y: number) {
  await expect(async () => {
    await main(page).evaluate((e, v) => (e.scrollTop = v), y);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await top(main(page))).toBe(y);
  }).toPass({ timeout: 5000 });
}
async function switchTo(page: Page, name: string | RegExp) {
  await account(page).click();
  await page.getByRole('menuitemradio', { name }).click();
}
const near = (page: Page, y: number) => expect.poll(async () => Math.abs((await top(main(page))) - y)).toBeLessThanOrEqual(1);

test.describe('홈을 떠났다 돌아오기', () => {
  test('홈 → 내 파일 → 홈: 클립 탭·거르기·찾는 말·스크롤이 그대로이고 초점은 [내 파일]', async ({ app }) => {
    const { page } = app;
    await open(app);
    await tab(page, 'kind.clip').click();
    await chip(page, 'home.filter.none').click();
    await search(page).fill('클립');
    await scrollTo(page, 300);
    await nav(page, 'files').click();
    await expect(page.locator('.home-head')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(tab(page, 'kind.clip')).toHaveAttribute('aria-selected', 'true');
    await expect(chip(page, 'home.filter.none')).toBeChecked();
    await expect(search(page)).toHaveValue('클립');
    await near(page, 300);
    await expect(nav(page, 'files')).toBeFocused();
  });

  test('홈 → 설정 → [←]·Esc → 홈, 내 파일 → 설정 → 내 파일: 스크롤은 남고 다운로드 목록은 닫힌 채다', async ({ app }) => {
    const { page } = app;
    await open(app, { jobs: [running()] });
    await scrollTo(page, 300);
    for (const leave of [() => page.getByRole('button', { name: t('header.back') }).click(), () => page.keyboard.press('Escape')]) {
      await openJobs(app);
      await nav(page, 'settings').click();
      await expect(page.locator('[data-settings-root]')).toBeVisible();
      await expect(toggle(page)).toHaveCount(0);
      await leave();
      await near(page, 300);
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(nav(page, 'settings')).toBeFocused();
    }
    await nav(page, 'files').click();
    await nav(page, 'settings').click();
    await page.keyboard.press('Escape');
    await expect(nav(page, 'files')).toHaveAttribute('aria-current', 'page');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('새로고침: 채널·탭·거르기·찾는 말·위치가 돌아온다', async ({ app }) => {
    const { page } = app;
    await open(app);
    await switchTo(page, new RegExp(OTHER_NAME));
    await expect(cards(page)).toHaveCount(12);
    await chip(page, 'home.filter.none').click();
    await search(page).fill('맡은 영상');
    await scrollTo(page, 200);
    await page.reload();
    await page.waitForFunction(() => window.__e2e?.subscribed() === true);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(OTHER_NAME);
    await expect(chip(page, 'home.filter.none')).toBeChecked();
    await expect(search(page)).toHaveValue('맡은 영상');
    await near(page, 200);
  });

  test('기억이 없는 새 창은 본인 채널의 영상 탭으로 연다', async ({ app }) => {
    const { page } = app;
    await open(app);
    await switchTo(page, new RegExp(OTHER_NAME));
    await tab(page, 'kind.clip').click();
    // 떠나며 적는 값까지 지운다: 다음 문서가 앱보다 먼저 비운다
    await page.addInitScript(() => sessionStorage.removeItem('home'));
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('내 채널');
    await expect(tab(page, 'home.tab.videos')).toHaveAttribute('aria-selected', 'true');
  });
});

test('화살표로 탭과 거르기를 오가도 탭마다 보던 자리가 남는다', async ({ app }) => {
  const { page } = app;
  await open(app);
  await tab(page, 'home.tab.videos').focus();
  await scrollTo(page, 300);
  await page.keyboard.press('ArrowRight');
  await expect(tab(page, 'kind.clip')).toBeFocused();
  await expect.poll(() => top(main(page))).toBe(0);
  await page.keyboard.press('ArrowLeft');
  await expect(tab(page, 'home.tab.videos')).toBeFocused();
  await near(page, 300);
  // 거르기는 새 목록의 처음으로 간다: 붙은 줄 바로 아래이지 채널 머리까지 되감지 않는다
  await chip(page, 'home.filter.all').evaluate((e) => e.focus({ preventScroll: true }));
  await scrollTo(page, 300);
  await page.keyboard.press('ArrowRight');
  await expect(chip(page, 'home.filter.none')).toBeFocused();
  await expect(cards(page)).toHaveCount(27);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await top(main(page))).toBeGreaterThan(0);
});

test('[내 파일]의 고른 색은 마우스를 올려도 그대로다', async ({ app }) => {
  const { page } = app;
  await open(app);
  const color = () => nav(page, 'files').evaluate((e) => getComputedStyle(e).backgroundColor);
  await nav(page, 'files').focus();
  await page.keyboard.press('Enter');
  await expect(nav(page, 'files')).toHaveAttribute('aria-current', 'page');
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const rest = await color();
  await nav(page, 'files').hover();
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  expect(await color()).toBe(rest);
});

test('고른 거르기 단추의 색은 마우스를 올려도 그대로다', async ({ app }) => {
  const { page } = app;
  await open(app);
  const chip = page.getByRole('radio', { checked: true }).first();
  const color = () => chip.evaluate((e) => getComputedStyle(e).backgroundColor);
  const settled = () => page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await settled();
  const rest = await color();
  await chip.hover();
  await settled();
  expect(await color()).toBe(rest);
});

test('찾기 칸에 브라우저가 그린 지우기 단추가 없고, Esc로 지운다', async ({ app }) => {
  const { page } = app;
  await open(app);
  await search(page).fill('영상');
  // 칸 끝을 눌러도 지워지지 않는다. 단추가 있으면 그 자리다
  const box = (await search(page).boundingBox())!;
  for (let x = 4; x <= 24; x += 4) await page.mouse.click(box.x + box.width - x, box.y + box.height / 2);
  await expect(search(page)).toHaveValue('영상');
  await page.keyboard.press('Escape');
  await expect(search(page)).toHaveValue('');
});

test.describe('채널 바꾸기', () => {
  test('A → B → A: 거르기·찾는 말·스크롤은 처음으로, 탭은 그대로, 초점은 계정 단추', async ({ app }) => {
    const { page } = app;
    await open(app);
    await tab(page, 'kind.clip').click();
    await chip(page, 'home.filter.none').click();
    await search(page).fill('클립 1');
    await switchTo(page, new RegExp(OTHER_NAME));
    await expect(account(page)).toBeFocused();
    await expect(tab(page, 'kind.clip')).toHaveAttribute('aria-selected', 'true');
    await expect(search(page)).toHaveValue('');
    await switchTo(page, '내 채널');
    await expect(cards(page)).toHaveCount(30);
    await expect(chip(page, 'home.filter.all')).toBeChecked();
    await expect(search(page)).toHaveValue('');
    expect(await top(main(page))).toBe(0);
    await expect(account(page)).toBeFocused();
  });

  test('Alt+←는 바꾸기 전 채널로, Alt+→는 다시 바꾼 채널로 간다', async ({ app }) => {
    const { page } = app;
    await open(app);
    await switchTo(page, new RegExp(OTHER_NAME));
    await expect(cards(page)).toHaveCount(12);
    await nav(page, 'settings').click();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(OTHER_NAME);
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('내 채널');
    await expect(cards(page)).toHaveCount(30);
    await page.keyboard.press('Alt+ArrowRight');
    await expect(cards(page)).toHaveCount(12);
  });

  test('F5는 새로고침 단추처럼 지금 채널을 다시 부르고, 설정에서는 아무 일도 없다', async ({ app }) => {
    const { page } = app;
    await open(app);
    const count = async () => (await app.args('list_channel_videos')).length;
    const before = await count();
    // 막 받은 목록은 다시 부르지 않는다(구현 중 변경 1006)
    await page.keyboard.press('F5');
    await page.clock.setSystemTime(Date.now() + 10_000);
    await page.keyboard.press('F5');
    await expect.poll(count).toBe(before + 1);
    await expect(cards(page)).toHaveCount(30);
    await nav(page, 'settings').click();
    await page.keyboard.press('F5');
    await expect(page.getByRole('heading', { name: t('header.settings'), level: 1 })).toBeVisible();
    expect(await count()).toBe(before + 1);
  });

  test('앞 채널의 늦은 답은 지금 채널에 그려지지 않는다', async ({ app }) => {
    const { page } = app;
    await app.open({ ...base, channelHold: [MY_CHANNEL_ID] });
    await expect(line(page)).toHaveText(t('home.loading.videos'));
    await switchTo(page, new RegExp(OTHER_NAME));
    await expect(cards(page)).toHaveCount(12);
    await app.ctl((c, id) => c.releaseHold(id), MY_CHANNEL_ID);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 100)));
    await expect(cards(page)).toHaveCount(12);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(OTHER_NAME);
    await expect(cardButton(page, '영상 30')).toHaveCount(0);
  });
});

test.describe('카드와 다운로드', () => {
  test('카드 → 다운로드 창 → [취소]: 초점이 그 카드로 돌아오고 스크롤은 움직이지 않는다', async ({ app }) => {
    const { page } = app;
    const url = 'https://chzzk.naver.com/video/20';
    await open(app, { resolve: { [url]: resolved({ url, content: { kind: 'video', videoNo: 20 } }) } });
    const at = cardButton(page, '영상 20');
    await at.scrollIntoViewIfNeeded();
    const y = await top(main(page));
    await at.click();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: t('common.cancel') }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(at).toBeFocused();
    expect(await top(main(page))).toBe(y);
  });

  test('카드 → 파일 창 → 닫기: 구간 줄·폴더 단추·없어진 파일 줄이 저마다 누른 자리로 돌아온다', async ({ app }) => {
    const { page } = app;
    const part = (id: number, videoNo: number) =>
      libraryRecord(id, { content: { kind: 'video', videoNo }, channelId: MY_CHANNEL_ID, jobId: null, range: { startMs: id * 1000, endMs: id * 1000 + 60_000 } });
    await open(app, { library: [part(11, 30), part(12, 30), part(13, 2), ...base.library], libraryFiles: { 3: 'missing' } });
    const ranges = card(page, '영상 30').getByRole('button', { name: t('card.note.ranges', { n: 2 }) });
    const folder = page.getByRole('article').getByRole('button', { name: t('a11y.cardAction', { title: '영상 2', action: t('card.files') }) });
    const lost = page.getByRole('article').getByRole('button', { name: t('file.notFound') });
    for (const [at, rows] of [[ranges, 2], [folder, 2], [lost, 1]] as const) {
      await at.click();
      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page).locator('[data-record]')).toHaveCount(rows);
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
      await expect(at).toBeFocused();
    }
  });

  test('다운로드한 카드의 배지는 대기 → 퍼센트 → 다운로드함으로 바뀐다', async ({ app }) => {
    const { page } = app;
    await open(app, { jobs: [running({ status: 'queued', progress: null, startedAt: null } as Partial<JobDto>)] });
    const badge = card(page, '영상 30').locator('.badge-status');
    await expect(badge).toContainText(t('job.status.queued'));
    await app.ctl((c) => c.progress(1, 50, 100), null);
    await expect(badge).toContainText('50%');
    await app.ctl((c) => c.complete(1, 100), null);
    await expect(badge).toHaveText(t('home.filter.full'));
    await expect(chip(page, 'home.filter.full')).toHaveAccessibleName(new RegExp('4$'));
  });

  test('진행 중인 카드를 누르면 목록이 펼쳐지고 그 행에 초점, Esc는 [다운로드 n]으로', async ({ app }) => {
    const { page } = app;
    await open(app, { jobs: [running(), done(2, '다른 영상')] });
    await cardButton(page, '영상 30').click();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('article[data-job-id="1"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle(page)).toBeFocused();
  });

  test('주소 붙여넣기: 창에서 [취소]하면 글이 남고, 다운로드하면 비운다. 끌어 놓기도 같은 길', async ({ app }) => {
    const { page } = app;
    const R = resolved();
    await open(app, { resolve: { [R.url]: R } });
    await urlInput(page).focus();
    await page.evaluate((text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, R.url);
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: t('common.cancel') }).click();
    await expect(urlInput(page)).toHaveValue(R.url);
    await page.evaluate((text) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/uri-list', text);
      dataTransfer.setData('text/plain', text);
      for (const type of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
    }, R.url);
    await expect(dialog(page)).toBeVisible();
    const go = dialog(page).getByRole('button', { name: t('card.download'), exact: true });
    await expect(go).not.toHaveAttribute('aria-disabled', 'true');
    await go.click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(urlInput(page)).toHaveValue('');
    await expect(toggle(page)).toHaveAccessibleName(new RegExp(`^${t('bar.jobs', { n: 1 })}, `));
  });
});

test.describe('목록을 불러오지 못했을 때', () => {
  const band = (p: Page) => p.locator('.home-band');
  const saved = (over: Partial<ChannelVideosDto>) => ({ channels: { [MY_CHANNEL_ID]: { videos: { ...channelVideos(nos(5)), ...over } } } });

  test('저장해 둔 목록이면 언제 것인지 말하고 [다시 시도]로 새 목록', async ({ app }) => {
    const { page } = app;
    await open(app, saved({ error: err('network') }));
    await expect(cards(page)).toHaveCount(5);
    await expect(line(page)).toHaveText(t('home.failed.network'));
    await expect(band(page)).toContainText(t('home.savedAt', { date: '' }).trim());
    await app.ctl((c, a) => c.setChannel(a.id, { videos: a.videos }), { id: MY_CHANNEL_ID, videos: channelVideos(nos(5)) });
    await band(page).getByRole('button', { name: t('action.retry') }).click();
    await expect(band(page)).toHaveCount(0);
    await expect(line(page)).toHaveText(t('home.count.videos', { n: 5 }));
  });

  for (const code of ['network', 'internal'] as const) {
    test(`저장해 둔 것이 없으면 다운로드한 영상만 보이고 [다시 시도]로 정상 목록(${code})`, async ({ app }) => {
      const { page } = app;
      await open(app, { fail: { list_channel_videos: err(code) } });
      await expect(cards(page)).toHaveCount(3);
      await expect(line(page)).toHaveText(t(code === 'network' ? 'home.failed.network' : 'home.failed'));
      await expect(band(page)).toContainText(t(code === 'network' ? 'home.offline.network' : 'home.offline.body'));
      await expect(page.getByRole('radio')).toHaveCount(0);
      await band(page).getByRole('button', { name: t('action.retry') }).click();
      await expect(cards(page)).toHaveCount(30);
      await expect(band(page)).toHaveCount(0);
    });
  }

  test('다운로드한 것도 없으면 까닭과 고칠 방법을 말한다', async ({ app }) => {
    const { page } = app;
    const e = err('network');
    await app.open({ ...base, library: [], fail: { list_channel_videos: e } });
    await expect(band(page)).toContainText(errorCopy(e, { place: 'resolve' }).title);
    await expect(cards(page)).toHaveCount(0);
    await band(page).getByRole('button', { name: t('action.retry') }).click();
    await expect(cards(page)).toHaveCount(30);
  });

  test('채널 목록을 못 읽으면 기다리게 두지 않고, [다시 시도]가 그것부터 읽는다', async ({ app }) => {
    const { page } = app;
    const e = err('network');
    await app.open({ ...base, channelsError: e });
    for (const key of ['home.tab.videos', 'kind.clip'] as const) {
      await tab(page, key).click();
      await expect(line(page)).toHaveText(t('home.failed.network'));
      await expect(band(page)).toContainText(errorCopy(e, { place: 'resolve' }).title);
      await expect(page.locator('.tail')).toHaveCount(0);
    }
    await tab(page, 'home.tab.videos').click();
    await band(page).getByRole('button', { name: t('action.retry') }).click();
    await expect(band(page)).toBeVisible();
    await app.ctl((c) => c.setChannelsError(null), null);
    await band(page).getByRole('button', { name: t('action.retry') }).click();
    await expect(cards(page)).toHaveCount(30);
    await expect(band(page)).toHaveCount(0);
  });

  test('클립을 두 쪽 본 뒤 새로고침해도 본 만큼 남는다', async ({ app }) => {
    const { page } = app;
    await open(app, {
      channels: { [MY_CHANNEL_ID]: { videos: channelVideos(nos(3)), clips: [{ clips: clips(0, 30), nextCursor: 'p1' }, { clips: clips(30, 30), nextCursor: 'p2' }, { clips: clips(60, 30) }] } },
    });
    await tab(page, 'kind.clip').click();
    await main(page).evaluate((m) => (m.scrollTop = m.scrollHeight));
    await expect.poll(() => cards(page).count()).toBeGreaterThanOrEqual(60);
    const [n, y] = [await cards(page).count(), await top(main(page))];
    // 막 받은 목록은 다시 부르지 않는다
    await page.waitForTimeout(3100);
    const answered = page.locator('.home-head [aria-busy="true"]');
    await page.keyboard.press('F5');
    await expect(answered).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await cards(page).count()).toBeGreaterThanOrEqual(n);
    await near(page, y);
  });

  test('클립 두 쪽: 끝까지 내리면 더 불러오고, 실패하면 [다시 시도]로 마저 불러온다', async ({ app }) => {
    const { page } = app;
    await open(app, {
      channels: { [MY_CHANNEL_ID]: { videos: channelVideos(nos(3)), clips: [{ clips: clips(0, 30), nextCursor: 'p1' }, { clips: clips(30, 30) }] } },
    });
    await tab(page, 'kind.clip').click();
    await expect(cards(page)).toHaveCount(30);
    await app.ctl((c, e) => c.failNext('list_channel_clips', e), err('network'));
    await main(page).evaluate((e) => (e.scrollTop = e.scrollHeight));
    await expect(page.getByRole('tabpanel').getByText(t('home.more.failed'))).toBeVisible();
    await page.getByRole('tabpanel').getByRole('button', { name: t('action.retry') }).click();
    await expect(cards(page)).toHaveCount(60);
    await expect(line(page)).toHaveText(t('home.count.clips', { n: 60 }));
  });
});

/** 초점 요소가 고정 줄에 가리거나 창 밖에 있지 않는가: 네 모서리 안쪽 점이 그 요소의 카드나 자신에 닿는다 */
const covered = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const box = (el.closest('article') ?? el).getBoundingClientRect();
    const r = el.matches('[data-card-title]') ? box : el.getBoundingClientRect();
    const ctl = document.querySelector('.home-ctl')!;
    const stuck = ctl.contains(el) ? 0 : ctl.getBoundingClientRect().bottom;
    const inMain = document.querySelector('.main')!.contains(el);
    return inMain && (r.bottom > innerHeight + 1 || r.top < stuck - 1) ? `${el.textContent?.trim()}: ${r.top}~${r.bottom}, 고정 줄 ${stuck}, 창 ${innerHeight}` : null;
  });

test('키보드만으로: 찾기 → 탭 → 거르기 → 카드 → 폴더 단추, 초점은 가리지 않는다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 960, height: 700 });
  await open(app, { jobs: [running()] });
  await page.keyboard.press('Control+f');
  await expect(search(page)).toBeFocused();
  await page.keyboard.type('영상');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: t('action.reresolve') })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(tab(page, 'home.tab.videos')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(chip(page, 'home.filter.all')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(chip(page, 'home.filter.none')).toBeFocused();
  await expect(cards(page)).toHaveCount(27);
  await page.keyboard.press('ArrowLeft');
  await expect(cards(page)).toHaveCount(30);
  await page.keyboard.press('Tab');
  await expect(cardButton(page, '영상 30')).toBeFocused();
  // 카드를 지나는 동안 폴더 단추도 차례에 있다
  let folders = 0;
  for (let i = 0; i < 80; i++) {
    expect(await covered(page)).toBeNull();
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const a = document.activeElement!;
      return a.closest('article') && !a.matches('[data-card-title]') ? 'tool' : 'card';
    });
    if (at === 'tool') folders++;
    if (folders > 1) break;
  }
  expect(folders).toBeGreaterThan(0);
  await toggle(page).focus();
  await page.keyboard.press('Enter');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle(page)).toBeFocused();
});

test.describe('배치', () => {
  const columns = (p: Page) =>
    cards(p).evaluateAll((els) => {
      const y = els[0].getBoundingClientRect().top;
      return els.filter((e) => Math.abs(e.getBoundingClientRect().top - y) < 1).length;
    });
  const sideScroll = (p: Page) => p.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('.main')!.scrollWidth - document.querySelector('.main')!.clientWidth));

  for (const c of [
    { vp: { width: 960, height: 700 }, scale: 'default', n: 3, sticky: true },
    { vp: { width: 720, height: 520 }, scale: 'default', n: 3, sticky: true },
    { vp: { width: 720, height: 520 }, scale: 'x-large', n: 2, sticky: false },
    { vp: { width: 320, height: 231 }, scale: 'default', n: 1, sticky: false },
  ] satisfies { vp: { width: number; height: number }; scale: SettingsDto['textScale']; n: number; sticky: boolean }[]) {
    test(`${c.vp.width}×${c.vp.height} ${c.scale}: ${c.n}열, 가로 스크롤 없음, 고정 줄 ${c.sticky ? '붙음' : '풀림'}`, async ({ app }) => {
      const { page } = app;
      await page.setViewportSize(c.vp);
      await open(app, { jobs: [running()], settings: { textScale: c.scale } });
      expect(await columns(page)).toBe(c.n);
      expect(await sideScroll(page)).toBe(0);
      const header = (await page.getByRole('banner').boundingBox())!;
      await scrollTo(page, 400);
      const ctl = (await page.locator('.home-ctl').boundingBox())!;
      if (c.sticky) expect(Math.abs(ctl.y - (header.y + header.height))).toBeLessThanOrEqual(1);
      else expect(ctl.y).toBeLessThan(header.y);
    });
  }

  for (const c of [
    { vp: { width: 960, height: 700 }, scale: 'default' },
    { vp: { width: 720, height: 520 }, scale: 'x-large' },
    { vp: { width: 320, height: 231 }, scale: 'x-large' },
  ] satisfies { vp: { width: number; height: number }; scale: SettingsDto['textScale'] }[]) {
    test(`행이 하나뿐인 다운로드 목록에서도 행 메뉴가 잘리지 않고, 위 막대도 눌리지 않는다(${c.vp.width}×${c.vp.height} ${c.scale})`, async ({ app }) => {
      const { page } = app;
      await page.setViewportSize(c.vp);
      await open(app, { jobs: [done(2, '받은 영상')], settings: { textScale: c.scale } });
      await openJobs(app);
      await page.getByRole('button', { name: t('a11y.more', { title: '받은 영상' }) }).click();
      const hits = await page.getByRole('menuitem').evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }),
      );
      expect(hits.length).toBeGreaterThan(1);
      expect(hits).toEqual(hits.map(() => true));
      expect(await page.evaluate(() => { const [b, c] = ['.toolbar', '.toolbar > .col'].map((s) => document.querySelector(s)!.getBoundingClientRect()); return c.bottom - b.bottom; })).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
    });
  }

  for (const c of [
    { vp: { width: 960, height: 700 }, scale: 'default' },
    { vp: { width: 720, height: 520 }, scale: 'default' },
    { vp: { width: 720, height: 520 }, scale: 'large' },
    { vp: { width: 720, height: 520 }, scale: 'x-large' },
    { vp: { width: 600, height: 520 }, scale: 'default' },
    { vp: { width: 320, height: 520 }, scale: 'default' },
    { vp: { width: 320, height: 520 }, scale: 'x-large' },
  ] satisfies { vp: { width: number; height: number }; scale: SettingsDto['textScale'] }[]) {
    test(`정렬은 찾기 칸 바로 왼쪽에 나오고, 나와도 거르기 단추와 카드는 제자리다(${c.vp.width} ${c.scale})`, async ({ app }) => {
      const { page } = app;
      await page.setViewportSize(c.vp);
      const channelName = '아주 긴 이름을 쓰는 채널도 여기에 들어와요 그리고 더 길게 이어지는 이름';
      await open(app, { auth: { ...auth, channelName }, settings: { textScale: c.scale } });
      const y = () => page.evaluate(() => document.querySelector('.main')!.scrollTop);
      const boxes = async () => {
        const at = await y();
        const list = await page.locator('[data-chip], .card-grid').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.x), Math.round(r.y), Math.round(r.width)]));
        return list.map(([x, top, w]) => [x, top + at, w]);
      };
      const before = await boxes();
      await chip(page, 'home.filter.full').click();
      const sort = page.getByRole('combobox', { name: t('common.sort') });
      await expect(sort).toBeVisible();
      expect(await boxes()).toEqual(before);
      const [s, f] = [(await sort.boundingBox())!, (await search(page).boundingBox())!];
      expect(Math.abs(s.y + s.height / 2 - (f.y + f.height / 2))).toBeLessThanOrEqual(1);
      expect(f.x - (s.x + s.width)).toBeGreaterThanOrEqual(4);
      expect(f.x - (s.x + s.width)).toBeLessThanOrEqual(16);
      expect(f.width).toBeGreaterThanOrEqual(88);
      expect(await sideScroll(page)).toBe(0);
      const h1 = page.getByRole('heading', { level: 1 });
      expect(await h1.evaluate((e) => [getComputedStyle(e).textOverflow, e.getClientRects().length, e.clientHeight < 2 * parseFloat(getComputedStyle(e).lineHeight)])).toEqual(['ellipsis', 1, true]);
      await chip(page, 'home.filter.all').click();
      await expect(sort).toHaveCount(0);
      expect(await boxes()).toEqual(before);
    });
  }

  test('다른 곳을 누르면 목록이 닫히고, 지운 뒤 뜬 토스트를 누를 때는 그대로다', async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 720, height: 520 });
    await open(app, { jobs: [running(), done(2, '지울 영상'), done(3, '남는 영상')] });
    await openJobs(app);
    await page.locator('article[data-job-id="2"]').focus();
    await page.keyboard.press('Delete');
    await page.locator('.notice-toast').getByRole('button', { name: t('action.undo') }).click();
    await expect(page.locator('article[data-job-id="2"]')).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('heading', { level: 1 }).click();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  });
});

for (const c of [
  { name: '밝은 화면', media: { colorScheme: 'light' } },
  { name: '어두운 화면', media: { colorScheme: 'dark' } },
  { name: '강제 색', media: { forcedColors: 'active' } },
] as const) {
  test(`접근성 위반 0: 기본·채널 메뉴·주소 오류·펼친 목록(${c.name})`, async ({ app }) => {
    const { page } = app;
    await page.emulateMedia(c.media);
    await open(app, { jobs: [running(), done(2, '받은 영상')] });
    await app.axe('기본');
    await account(page).click();
    await app.axe('채널 메뉴');
    await page.keyboard.press('Escape');
    await urlInput(page).fill('https://chzzk.naver.com/other');
    await urlInput(page).press('Enter');
    await expect(page.locator('.url-status').getByRole('alert')).toBeVisible();
    await app.axe('주소 오류');
    await page.keyboard.press('Escape');
    await openJobs(app);
    await app.axe('펼친 목록');
  });
}

// 기준값은 두지 않는다: 느려졌는지 볼 숫자만 남긴다
test('고를 채널이 없는 홈도 낮은 창에서 키보드로 스크롤한다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 231 });
  await app.open();
  await expect(page.getByRole('heading', { name: t('list.empty.title') })).toBeVisible();
  await app.axe('채널이 없는 홈');
  await nav(page, 'settings').focus();
  await page.keyboard.press('Tab');
  await expect(main(page)).toBeFocused();
  await page.keyboard.press('End');
  await expect.poll(() => top(main(page))).toBeGreaterThan(0);
  // 채널이 있으면 누를 것이 있어 따로 멈추지 않는다
  await open(app);
  await expect(main(page)).not.toHaveAttribute('tabindex');
});

test('영상 600개에서 한 글자 찾은 뒤 다시 그리는 시간을 적는다', async ({ app }, info) => {
  const { page } = app;
  await open(app, { channels: { [MY_CHANNEL_ID]: { videos: channelVideos(nos(600)) } } });
  await expect(cards(page)).toHaveCount(600);
  const ms = await search(page).evaluate(async (el: HTMLInputElement) => {
    const t0 = performance.now();
    el.value = '7';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    return performance.now() - t0;
  });
  await expect(cards(page)).not.toHaveCount(600);
  info.annotations.push({ type: '찾기 600개', description: `${ms.toFixed(1)}ms` });
  console.log(`찾기 600개: ${ms.toFixed(1)}ms`);
});
