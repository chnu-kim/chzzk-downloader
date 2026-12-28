// 작업 행 키보드 지우기 · Mod+Z · 상주 라이브 영역(ADR-0033, app.md 구현 중 변경 132).
// 가짜 백엔드 명령은 그대로다: 지우기는 기존 `remove_job`, 플랫폼은 기본 linux라 되돌리기는 Ctrl+Z다.
import type { AuthStatusDto } from '../src/lib/bindings';
import { job } from '../src/test/jobFixtures';
import { jobRowName } from '../src/test/jobRow';
import { TOAST_MS, t } from './copy';
import { expect, openJobs, openWithJobs, test } from './fixtures';

const TITLE = '완료한 영상';
const scenario = { jobs: [job(1, { title: TITLE, status: 'completed', finalBytes: 10 })] };

test('키보드로 지운 되돌리기 토스트는 시간이 지나도 남고 Ctrl+Z로 되돌린다', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await openWithJobs(app, scenario);
  const row = page.getByRole('article', { name: jobRowName(TITLE) });
  await row.focus();
  await page.keyboard.press('Delete');
  await expect(row).toBeHidden();
  const toast = page.locator('.notice-toast');
  await expect(toast).toContainText(t('toast.removed', { title: TITLE }));
  await page.mouse.move(0, 0);
  await page.clock.runFor(TOAST_MS * 2);
  await expect(toast).toBeVisible();
  expect(await app.args('remove_job')).toEqual([]);
  await page.keyboard.press('Control+z');
  // 목록이 비어 막대째 사라졌었다: 되돌리면 접힌 채 돌아온다
  await openJobs(app);
  await expect(row).toBeVisible();
  await expect(toast).toHaveCount(0);
  expect(await app.args('remove_job')).toEqual([]);
  await app.axe('되돌리기 뒤');
});

test('포인터로 지워도 되돌리기 토스트는 닫을 때까지 남고(DC-61), [✕]로 닫으면 확정한다', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await openWithJobs(app, scenario);
  const row = page.getByRole('article', { name: jobRowName(TITLE) });
  await row.getByRole('button', { name: t('a11y.more', { title: TITLE }) }).click();
  await page.getByRole('menuitem', { name: t('action.remove') }).click();
  await expect(row).toBeHidden();
  await page.mouse.move(0, 0);
  await page.clock.runFor(TOAST_MS * 3);
  await expect(page.locator('.notice-toast')).toBeVisible();
  expect(await app.args('remove_job')).toEqual([]);
  await page.locator('.notice-toast').getByRole('button', { name: t('common.close') }).click();
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  await expect.poll(() => app.args('remove_job')).toEqual([{ id: 1 }]);
});

test('T61.12: 토스트 안 Esc는 그 토스트만 닫고(=[✕]) 포커스는 사건 전 자리로 간다', async ({ app }) => {
  const { page } = app;
  await openWithJobs(app, scenario);
  const row = page.getByRole('article', { name: jobRowName(TITLE) });
  await row.focus();
  await page.keyboard.press('Delete');
  const toast = page.locator('.notice-toast');
  await toast.getByRole('button', { name: t('action.undo') }).focus();
  await page.keyboard.press('Escape');
  await expect(toast).toHaveCount(0);
  await expect.poll(() => app.args('remove_job')).toEqual([{ id: 1 }]);
  await expect(page.locator('body')).not.toBeFocused();
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
});

test('상주 라이브 영역 둘이 먼저 있고, 토스트 요소에는 role이 없다', async ({ app }) => {
  const { page } = app;
  await openWithJobs(app, scenario);
  await expect(page.locator('.sr-only[aria-live="polite"]')).toHaveCount(1);
  await expect(page.locator('.sr-only[aria-live="assertive"]')).toHaveCount(1);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.resolve() } });
  });
  const row = page.getByRole('article', { name: jobRowName(TITLE) });
  await row.getByRole('button', { name: t('a11y.more', { title: TITLE }) }).click();
  await page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
  await expect(page.locator('.sr-only[aria-live="polite"]')).toHaveText(t('action.copied'));
  // 복사 성공은 낭독만 하고 토스트를 띄우지 않는다(DC-16 T16.2). 토스트 요소는 복사 실패로 띄워 본다
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('합성 거부')) } });
  });
  await row.getByRole('button', { name: t('a11y.more', { title: TITLE }) }).click();
  await page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
  await expect(page.locator('.notice-toast')).toBeVisible();
  await expect(page.locator('.notice-toast [role="status"], .notice-toast [role="alert"]')).toHaveCount(0);
});

test('입력칸 안의 Ctrl+Z는 앱이 가로채지 않는다', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await openWithJobs(app, scenario);
  const row = page.getByRole('article', { name: jobRowName(TITLE) });
  await row.focus();
  await page.keyboard.press('Delete');
  await expect(row).toBeHidden();
  const input = page.getByLabel(t('url.label'));
  await input.fill('abc');
  await input.press('Control+z');
  await expect(row).toBeHidden();
  await expect(page.locator('.notice-toast')).toContainText(t('toast.removed', { title: TITLE }));
});

// UI 개편 DC-83 T83.4: 로그인 대기 90초 안내는 라이브 영역(role=status·alert·aria-live) 글에 정확히 한 번 나온다
test('로그인 대기 stuck 안내는 라이브 영역 글에 정확히 1회', async ({ app }) => {
  const { page } = app;
  const pendingAuth: AuthStatusDto = { channelId: null, channelName: null, reason: null, offline: null, verifiedAt: null, canReconnect: false, isAdmin: false, delegatedChannels: [], delegationsCheckedAt: null, state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 500 } };
  await app.open({ auth: pendingAuth });
  await expect(page.getByText(t('auth.pending.stuck'))).toBeVisible();
  const live = await page.evaluate(() =>
    [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')]
      // 바깥 영역이 안쪽 영역을 품으면 안쪽은 바깥 글에 이미 들어 있다
      .filter((el, _i, all) => !all.some((o) => o !== el && o.contains(el)))
      .map((el) => el.textContent ?? '')
      .join('\n'),
  );
  expect(live.split(t('auth.pending.stuck')).length - 1).toBe(1);
});
