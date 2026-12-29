// f4 알림 종류별 켜고 끄기(features.md §F4 (4) AC-F4-04·05·07, DC-F4.3·F4.6).
// 설정 › 알림 절 스위치 둘(완료·문제)의 왕복(홈 ↔ 설정, 새로고침)과, 두 스위치를 꺼도 앱 안 완료 토스트는 그대로인지.
// 가짜 백엔드는 저장한 설정을 새로고침 뒤에도 남기고(셸 흉내), 완료는 묶음 창 끝에 포커스가 있으면 `completion-batch`를 보낸다.
import type { Page } from '@playwright/test';
import { job } from '../src/test/jobFixtures';
import { t } from './copy';
import { openPane } from './settings-nav';
import { expect, test } from './fixtures';

async function openSettings(p: Page) {
  await p.getByRole('button', { name: t('header.settings') }).click();
  await expect(p.getByRole('heading', { name: t('header.settings'), level: 1 })).toBeVisible();
  await openPane(p, 'notifications');
}
const goHome = (p: Page) => p.getByRole('button', { name: t('header.back') }).click();
const done = (p: Page) => p.getByRole('switch', { name: t('settings.notifyCompleted') });
const problems = (p: Page) => p.getByRole('switch', { name: t('settings.notifyProblems') });

test('AC-F4-07: 알림 스위치를 끄면 홈에 다녀와도, 새로고침해도 꺼진 채다', async ({ app }) => {
  const { page } = app;
  await app.open();
  await openSettings(page);
  // 절 h2 + 스위치 둘, 기본 켬, 둘 다 같은 도움말 줄을 설명으로 갖는다
  const section = page.locator('.settings-section').filter({ has: page.getByRole('heading', { name: t('settings.notifications'), level: 2 }) });
  await expect(section.getByRole('switch')).toHaveCount(2);
  await expect(done(page)).toHaveAttribute('aria-checked', 'true');
  await expect(problems(page)).toHaveAttribute('aria-checked', 'true');
  await expect(done(page)).toHaveAccessibleDescription(t('settings.notifications.help'));
  await expect(problems(page)).toHaveAccessibleDescription(t('settings.notifications.help'));

  // Tab: 완료 → 문제
  await done(page).focus();
  await page.keyboard.press('Tab');
  await expect(problems(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(problems(page)).toHaveAttribute('aria-checked', 'false');
  await done(page).click();
  await expect(done(page)).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => app.args('update_settings')).toEqual([{ patch: { notifyProblems: false } }, { patch: { notifyCompleted: false } }]);
  await app.axe('설정 알림 끔');

  // 홈 → 설정: 끔 유지
  await goHome(page);
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await openSettings(page);
  await expect(done(page)).toHaveAttribute('aria-checked', 'false');
  await expect(problems(page)).toHaveAttribute('aria-checked', 'false');

  // 새로고침(콜드 스타트) → 설정: 끔 유지
  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
  await openSettings(page);
  await expect(done(page)).toHaveAttribute('aria-checked', 'false');
  await expect(problems(page)).toHaveAttribute('aria-checked', 'false');
});

test('AC-F4-04: 두 알림을 꺼도 홈 밖에서 창에 포커스가 있으면 완료 토스트는 하나 뜬다', async ({ app }) => {
  const { page } = app;
  await app.open({
    settings: { notifyCompleted: false, notifyProblems: false },
    jobs: [job(1, { status: 'running', title: '합성 하나' })],
  });
  await openSettings(page);
  await expect(done(page)).toHaveAttribute('aria-checked', 'false');
  await app.ctl((c) => c.complete(1, 10), null);
  const toast = page.locator('.notice-toast');
  await expect(toast.getByText(t('toast.completed', { title: '합성 하나' }))).toBeVisible();
  await expect(toast).toHaveCount(1);
});
