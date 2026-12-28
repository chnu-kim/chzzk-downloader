// 위 막대의 주소 칸과 그 아래 면(계약 30 가-2, ADR-0809). 실제 배치와 실제 누름이 필요한 것만 여기서 본다:
//   T29.1 면(불러오는 중·오류·복사한 주소)이 떠도 본문이 1px도 밀리지 않는다(조건 넷)
//   T29.2 300ms 뒤 [취소]의 폭 = [불러오기]의 폭(실제 상자), 같은 요소
//   T31.1 복사한 주소 줄은 주소 칸 바로 아래·같은 폭, T31.2 누르는 동안에는 뜨지 않는다, T31.3 떠도 자동 요청 0
import type { Page } from '@playwright/test';
import { channelVideos } from '../src/test/channelFixtures';
import { resolved } from '../src/test/fixtures';
import { MY_CHANNEL_ID, signedInAs } from '../src/test/jobFixtures';
import { LOADER_DELAY_MS, t } from './copy';
import { expect, test, type App } from './fixtures';

const SLOW = 'https://chzzk.naver.com/video/7777777';
const CLIP = 'https://chzzk.naver.com/video/9999999';
const R = resolved();

const loadBtn = (p: Page) => p.getByRole('button', { name: t('common.load'), exact: true });
const cancelBtn = (p: Page) => p.getByRole('button', { name: t('common.cancel') });
const panel = (p: Page) => p.locator('.topbar-url .url-status[data-open]');
const band = (p: Page) => p.getByRole('group', { name: t('url.clipboard.title') });
const signedIn = { auth: signedInAs(MY_CHANNEL_ID), channels: { [MY_CHANNEL_ID]: { videos: channelVideos([1, 2, 3, 4, 5, 6]) } } };

async function startSlow(app: App) {
  await app.page.getByLabel(t('url.label')).fill(SLOW);
  await loadBtn(app.page).click();
  await expect(panel(app.page)).toContainText(t('resolve.loading'), { timeout: LOADER_DELAY_MS + 5_000 });
}

const CONDS = [
  { name: '1366 기본', vp: { width: 1366, height: 768 }, textScale: 'default' as const },
  { name: '720×520', vp: { width: 720, height: 520 }, textScale: 'default' as const },
  { name: '1366 아주 크게', vp: { width: 1366, height: 768 }, textScale: 'x-large' as const },
  { name: '320 아주 크게', vp: { width: 320, height: 640 }, textScale: 'x-large' as const },
];

for (const c of CONDS) {
  test(`T29.1 면이 떠도 본문이 밀리지 않는다: ${c.name}`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize(c.vp);
    await app.open({ ...signedIn, resolveHold: [SLOW], settings: { textScale: c.textScale } });
    const body = page.locator('.card-grid');
    await body.waitFor();
    const before = (await body.boundingBox())!;
    const still = async () => {
      const now = (await body.boundingBox())!;
      expect(Math.abs(now.y - before.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(now.height - before.height)).toBeLessThanOrEqual(1);
      // 면은 창 안에 든다
      const p = (await panel(page).boundingBox())!;
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + p.width).toBeLessThanOrEqual(c.vp.width);
      expect(p.y + p.height).toBeLessThanOrEqual(c.vp.height);
    };
    await startSlow(app);
    await still();
    await cancelBtn(page).click();
    await expect(panel(page)).toHaveCount(0);
    await page.getByLabel(t('url.label')).fill('https://chzzk.naver.com/other');
    await page.getByLabel(t('url.label')).press('Enter');
    await expect(panel(page).getByRole('alert')).toBeVisible();
    await still();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
  });
}

test('T29.2 [취소]는 [불러오기]와 같은 요소·같은 폭, 누르면 취소. T29.4 다 불러오면 면이 없다', async ({ app }) => {
  await app.open({ resolveHold: [SLOW], resolve: { [R.url]: R } });
  const load = loadBtn(app.page);
  const w0 = (await load.boundingBox())!.width;
  await load.evaluate((e) => e.setAttribute('data-t-btn', ''));
  await startSlow(app);
  const cancel = cancelBtn(app.page);
  await expect(cancel).toHaveAttribute('data-t-btn', '');
  expect(Math.abs((await cancel.boundingBox())!.width - w0)).toBeLessThanOrEqual(0.5);
  // 주소 칸 Enter: 아무 일 없음(요청 0·취소 0)
  await app.page.getByLabel(t('url.label')).press('Enter');
  await expect(cancel).toBeVisible();
  expect((await app.cmds()).filter((x) => x === 'resolve')).toHaveLength(1);
  await cancel.click();
  await expect(loadBtn(app.page)).toHaveAttribute('data-t-btn', '');
  await expect(panel(app.page)).toHaveCount(0);

  await app.page.getByLabel(t('url.label')).fill(R.url);
  await loadBtn(app.page).click();
  await expect.poll(async () => (await app.cmds()).filter((x) => x === 'resolve').length).toBe(2);
  await expect(loadBtn(app.page)).toHaveAttribute('type', 'submit');
  await expect(panel(app.page)).toHaveCount(0);
});

// M6 리뷰 D1: [취소]를 누른 채 응답이 오면 같은 단추가 [불러오기]로 돌아온다. 그 뗌의 click이 폼을 제출해
// 방금 열린 창을 닫고 같은 주소를 다시 불러오면 안 된다(실제 브라우저의 submit 단추 활성화 동작으로 확인)
test('[취소] 누름 도중 응답이 와도 뗌이 다시 불러오지 않는다', async ({ app }) => {
  await app.open({ resolveHold: [SLOW], resolve: { [SLOW]: R } });
  await startSlow(app);
  const box = (await cancelBtn(app.page).boundingBox())!;
  await app.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await app.page.mouse.down();
  await app.ctl((c, url) => c.releaseHold(url), SLOW);
  await expect(loadBtn(app.page)).toHaveAttribute('type', 'submit');
  await app.page.mouse.up();
  await app.page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))));
  await expect(panel(app.page)).toHaveCount(0);
  expect((await app.cmds()).filter((x) => x === 'resolve')).toHaveLength(1);
});

test('T31.1·T31.3 복사한 주소 줄은 주소 칸 바로 아래에 같은 폭으로 뜨고 자동 요청 0', async ({ app }) => {
  const { page } = app;
  await app.open({ ...signedIn, clipboardLink: CLIP });
  await expect(band(page)).toBeVisible();
  const bar = (await page.locator('form.urlbar').boundingBox())!;
  const p = (await panel(page).boundingBox())!;
  expect(p.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(p.y - (bar.y + bar.height)).toBeLessThanOrEqual(8);
  expect(Math.abs(p.x - bar.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(p.width - bar.width)).toBeLessThanOrEqual(1);
  expect(await app.cmds()).not.toContain('resolve');
  // 포커스를 뺏지 않는다
  await expect(band(page).getByRole('button').first()).not.toBeFocused();
});

test('T31.2 누르는 동안에는 뜨지 않고 뗀 뒤에 뜬다. 누른 단추는 제 일을 한다', async ({ app }) => {
  const { page } = app;
  await app.open(signedIn);
  const tab = page.getByRole('tab', { name: t('kind.clip') });
  await tab.waitFor();
  await app.ctl((c, l) => c.setClipboardLink(l), CLIP);
  const box = (await tab.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(async () => (await app.cmds()).filter((x) => x === 'clipboard_link').length).toBe(2);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  await expect(band(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(band(page)).toBeVisible();
  expect(await app.cmds()).not.toContain('resolve');
});

test('복사한 주소: [불러오기]는 그 주소를 불러오고, [✕]는 닫고 같은 주소를 다시 권하지 않는다', async ({ app }) => {
  const { page } = app;
  await app.open({ ...signedIn, clipboardLink: CLIP, resolveHold: [CLIP] });
  await band(page).getByRole('button', { name: t('common.close') }).click();
  await expect(band(page)).toHaveCount(0);
  await expect(page.getByLabel(t('url.label'))).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(async () => (await app.cmds()).filter((x) => x === 'clipboard_link').length).toBe(2);
  await expect(band(page)).toHaveCount(0);
  const next = 'https://chzzk.naver.com/video/8888888';
  await app.ctl((c, l) => c.setClipboardLink(l), next);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await band(page).getByRole('button', { name: t('common.load') }).click();
  await expect.poll(() => app.args('resolve')).toEqual([{ url: next }]);
  await expect(page.getByLabel(t('url.label'))).toHaveValue(next);
});
