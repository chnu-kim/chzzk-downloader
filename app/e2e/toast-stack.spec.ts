// 토스트 동시 표시(UI 개편 M9, DC-60 T60.11~T60.14)와 지우기 되돌리기(DC-54 T54.3).
// 복사 실패(danger)와 지우기([되돌리기])는 둘 다 닫을 때까지 남아 두 장이 쌓인다
import { job } from '../src/test/jobFixtures';
import { jobRowName } from '../src/test/jobRow';
import { t } from './copy';
import { expect, test, type App } from './fixtures';

const A = '받은 영상 하나';
const B = '받은 영상 둘';
const done = (id: number, title: string) => job(id, { id, title, status: 'completed', finalBytes: 10, createdAt: 10 - id });

async function twoToasts(app: App) {
  const { page } = app;
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('합성 거부')) } });
  });
  await page.getByRole('button', { name: t('a11y.more', { title: A }) }).click();
  await page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
  // 둘째는 키보드 Delete: 좁은 창에서는 떠 있는 첫 토스트가 메뉴 아래쪽 항목을 덮는다(--z-menu < --z-toast)
  await page.getByRole('article', { name: jobRowName(B) }).focus();
  await page.keyboard.press('Delete');
}

const geometry = (app: App) =>
  app.page.evaluate(() => {
    const cards = [...document.querySelectorAll('.toast-card:not([data-leaving]) .notice-toast')].map((e) => e.getBoundingClientRect());
    const band = document.querySelector('.toast-band') as HTMLElement | null;
    const room = document.querySelector('.toast-room') as HTMLElement | null;
    return {
      cards: cards.map((r) => ({ top: r.top, bottom: r.bottom })),
      band: band?.getBoundingClientRect().height ?? 0,
      room: room?.getBoundingClientRect().height ?? 0,
      held: document.querySelectorAll('.toast-card').length - cards.length,
    };
  });

test('T60.11·T60.12: 두 장은 16±1px 띄워 겹치지 않게 쌓이고(새 것 아래), 바닥 여백 = 묶음 높이', async ({ app }) => {
  await app.open({ jobs: [done(1, A), done(2, B)] });
  await twoToasts(app);
  const toasts = app.page.locator('.notice-toast');
  await expect(toasts).toHaveCount(2);
  await expect(toasts.nth(0)).toContainText(t('toast.copyFailed.url'));
  await expect(toasts.nth(1)).toContainText(t('toast.removed', { title: B }));
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(2);
  // 들어오는 움직임이 끝난 자리에서 잰다
  await expect.poll(async () => { const g = await geometry(app); return Math.round(g.cards[1].top - g.cards[0].bottom); }).toBeGreaterThanOrEqual(15);
  await expect.poll(async () => { const g = await geometry(app); return Math.round(g.cards[1].top - g.cards[0].bottom); }).toBeLessThanOrEqual(17);
  const g = await geometry(app);
  expect(Math.abs(g.room - g.band)).toBeLessThanOrEqual(1);
  // 대화상자 없음·포커스가 body로 떨어지지 않음(T54.3)
  await expect(app.page.getByRole('dialog')).toHaveCount(0);
  await app.axe('토스트 두 장');
});

test('T54.3: 지우기 되돌리기는 대화상자 없이, 되돌린 뒤 행이 돌아오고 포커스는 body가 아니다', async ({ app }) => {
  const { page } = app;
  await app.open({ jobs: [done(1, A), done(2, B)] });
  const row = page.getByRole('article', { name: jobRowName(B) });
  await row.focus();
  await page.keyboard.press('Delete');
  await expect(row).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.notice-toast').getByRole('button', { name: t('action.undo') }).click();
  await expect(row).toBeVisible();
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  expect(await app.args('remove_job')).toEqual([]);
});

test('T60.13: 320×231 아주 크게는 동작·danger 둘 가운데 1장 보이고 1장 보류, 보이는 장을 닫으면 보류 장이 보인다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 231 });
  await app.open({ jobs: [done(1, A), done(2, B)], settings: { textScale: 'x-large' } });
  await twoToasts(app);
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(1);
  // 보이는 것은 새 장(지우기 되돌리기), 복사 실패는 보류(닫힌 것이 아니다)
  const toast = page.locator('.toast-card:not([data-leaving]) .notice-toast');
  await expect(toast).toContainText(t('toast.removed', { title: B }));
  await toast.getByRole('button', { name: t('common.close') }).click();
  await expect.poll(() => app.args('remove_job')).toEqual([{ id: 2 }]);
  await expect(toast).toContainText(t('toast.copyFailed.url'));
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(1);
});

test('T60.14: 창 높이 768 → 231 → 768 왕복에서 보이던 장을 숨기지 않고, 231에서 넘치는 묶음은 B 높이로 스크롤한다', async ({ app }) => {
  const { page } = app;
  const C = '받은 영상 셋';
  await page.setViewportSize({ width: 1366, height: 768 });
  await app.open({ jobs: [done(1, A), done(2, B), done(3, C)] });
  // 세 장: 복사 실패 둘 + 지우기 되돌리기
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('합성 거부')) } });
  });
  for (const title of [A, C]) {
    await page.getByRole('button', { name: t('a11y.more', { title }) }).click();
    await page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
  }
  await page.getByRole('article', { name: jobRowName(B) }).focus();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(3);
  await page.setViewportSize({ width: 1366, height: 231 });
  // 숨기지 않는다(n은 새 장에만, DC-60 ③·⑯), 묶음은 상한 B 안에서 스크롤
  await expect(page.locator('.toast-band[data-overflow]')).toHaveCount(1);
  expect((await geometry(app)).cards.length).toBe(3);
  const band = await page.evaluate(() => {
    const b = document.querySelector('.toast-band') as HTMLElement;
    const bar = document.querySelector('header.toolbar')!.getBoundingClientRect();
    return { top: b.getBoundingClientRect().top, barBottom: bar.bottom, scroll: b.scrollHeight > b.clientHeight };
  });
  expect(band.scroll).toBe(true);
  expect(band.top).toBeGreaterThanOrEqual(band.barBottom);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('.toast-band[data-overflow]')).toHaveCount(0);
  expect((await geometry(app)).cards.length).toBe(3);
});
