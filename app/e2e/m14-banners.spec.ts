// UI 개편 M14: 배너 순위·오프라인 배너(DC-04)·B1 이어서 다운로드(DC-33)·업데이트 진행과 실패(DC-64·DC-65)·완료 알림 묶음(DC-63).
// 가짜 백엔드가 셸을 흉내 낸다: 완료는 묶음 창(NOTIFY_BATCH_MS) 끝에 포커스가 있으면 `completion-batch`, 자동 이어받기 끝은 `auto-resume-settled`.
import type { Page } from '@playwright/test';
import type { AuthStatusDto, UpdateInfoDto } from '../src/lib/bindings';
import { job } from '../src/test/jobFixtures';
import { t, tRegex } from './copy';
import { openPane } from './settings-nav';
import { expect, test } from './fixtures';

const signedIn: AuthStatusDto = {
  state: 'signedIn',
  channelId: null,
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
const offline: AuthStatusDto = { ...signedIn, offline: { since: 1_767_322_000, graceUntil: 1_767_582_000 }, canReconnect: true };
const available: UpdateInfoDto = { version: '9.9.9', current: '0.0.0-e2e', notes: null, pubDate: null };
const next: UpdateInfoDto = { version: '9.9.10', current: '0.0.0-e2e', notes: null, pubDate: null };

/** `auth.reconnectFailed`는 시도 시각({time})으로 시작한다(C-84-5, login.spec.ts와 같은 식) */
const RECONNECT_FAILED = new RegExp(`(오전|오후) \\d{1,2}:\\d\\d${t('auth.reconnectFailed').replace('{time}', '').replace(/[.]/g, '\\.')}`);
const slot = (p: Page) => p.locator('[data-banner-slot]');
/** 화면에 보이는 유예 끝 글자(상주 낭독 영역 .sr-only는 화면에 보이지 않아 세지 않는다) */
const offlineText = (p: Page) => p.getByText(tRegex('account.offline')).filter({ visible: true }).and(p.locator(':not(.sr-only)'));

test('T04.3·T04.5·T04.6·T04.7: 오프라인 배너 하나(툴바 글자 0), ✕ 뒤 같은 오프라인 0([다시 연결] 실패에도)·계정 행이 시각, 새로고침이면 다시', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: offline, update: { check: { result: 'offline' } } });
  await expect(slot(page)).toHaveAttribute('data-banner-kind', 'offline');
  const banner = slot(page).locator('.notice-banner');
  await expect(banner).toHaveClass(/tone-warning/);
  await expect(banner.getByRole('button', { name: t('auth.reconnect') })).toBeVisible();
  // 툴바 안 오프라인 글자 0(T04.3)
  await expect(page.locator('.toolbar').getByText(tRegex('account.offline'))).toHaveCount(0);
  await expect(page.locator('.slot .offline')).toHaveCount(0);
  await expect(offlineText(page)).toHaveCount(1);
  // 설정: 배너가 보이는 동안 계정 행은 풀이 글(보이는 유예 시각은 하나)
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'account');
  await expect(offlineText(page)).toHaveCount(1);
  await expect(page.getByText(t('account.offline.help'))).toBeVisible();
  // [업데이트 확인]은 오프라인에서도 눌리고 결과 줄이 나온다(T04.7). 글은 실패와 같고(서버 이름 없음, decisions 개정 28 ②) 오프라인은 위 배너·계정 행이 말한다
  await openPane(page, 'about');
  const check = page.getByRole('button', { name: t('settings.about.checkUpdate') });
  await expect(check).toBeEnabled();
  await expect(check).not.toHaveAttribute('aria-disabled', 'true');
  await check.click();
  await expect(page.getByText(t('settings.about.checkFailed'))).toBeVisible();
  // ✕ → 배너 0, 계정 행이 유예 끝 시각 1회
  await openPane(page, 'account');
  await banner.getByRole('button', { name: t('common.close') }).click();
  await expect(slot(page)).toHaveCount(0);
  await expect(offlineText(page)).toHaveCount(1);
  await expect(page.getByText(t('account.offline.help'))).toHaveCount(0);
  // 같은 오프라인 동안 [다시 연결]이 실패해도 배너 0(계정 행의 [다시 연결]: 로그인된 채 오프라인이면 실패는 토스트로 알린다). 홈으로 돌아가도 0
  const settingsRoot = page.locator('[data-settings-root]');
  await settingsRoot.getByRole('button', { name: t('auth.reconnect') }).click();
  await expect(page.locator('.notice-toast').filter({ hasText: RECONNECT_FAILED })).toHaveCount(1);
  await expect(slot(page)).toHaveCount(0);
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(slot(page)).toHaveCount(0);
  // 새로고침(= 재시작과 같은 메모리 초기화)이면 같은 오프라인이어도 배너가 다시 하나(T04.6: ✕ 기억은 이번 실행만)
  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
  await expect(slot(page)).toHaveAttribute('data-banner-kind', 'offline');
  await expect(offlineText(page)).toHaveCount(1);
  // 온라인 → 배너 0, 다시 오프라인(새 시작 시각) → 1
  await app.ctl((c, s) => c.setAuth(s), signedIn);
  await expect(slot(page)).toHaveCount(0);
  await app.ctl((c, s) => c.setAuth(s), { ...offline, offline: { since: 1_767_323_000, graceUntil: 1_767_582_000 } });
  await expect(slot(page)).toHaveAttribute('data-banner-kind', 'offline');
  await app.axe('오프라인 배너');
});

test('T33.2: 이어받을 영상이 하나면 [이어받기], 배너는 위 막대 바로 아래 열의 첫 요소이고 영상 제목이 없다', async ({ app }) => {
  const { page } = app;
  await app.open({ jobs: [job(1, { status: 'interrupted', title: '합성 제목 하나' })] });
  const b = slot(page);
  await expect(b).toHaveAttribute('data-banner-kind', 'interrupted');
  await expect(b.getByText(t('banner.resumable', { n: 1 }))).toBeVisible();
  await expect(b.getByRole('button', { name: t('action.resume'), exact: true })).toBeVisible();
  await expect(b).not.toContainText('합성 제목 하나');
  // 주소 칸은 위 막대에 있다(ADR-0809): 배너는 막대 아래, 홈의 내용 위다
  const [barBox, bannerBox, homeBox] = await Promise.all([page.locator('.topbar').boundingBox(), b.boundingBox(), page.locator('.home').boundingBox()]);
  expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(bannerBox!.y);
  expect(bannerBox!.y + bannerBox!.height).toBeLessThanOrEqual(homeBox!.y);
  expect(await b.evaluate((el) => el.parentElement?.firstElementChild === el)).toBe(true);
});

test('T33.3: 자동 이어받기 시도가 끝나기 전에는 B1이 없고, 끝난 뒤 남은 하나에 B1과 [이어받기]', async ({ app }) => {
  const { page } = app;
  await app.open({ info: { autoResumeSettling: true }, jobs: [job(1, { status: 'interrupted' })] });
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await expect(slot(page)).toHaveCount(0);
  await app.ctl((c) => c.settleAutoResume(), null);
  await expect(slot(page)).toHaveAttribute('data-banner-kind', 'interrupted');
  await expect(slot(page).getByRole('button', { name: t('action.resume'), exact: true })).toBeVisible();
});

test('T63.5: 묶음 창 안에 끝난 둘은 앱 안 토스트 하나(개수 자리)', async ({ app }) => {
  const { page } = app;
  await app.open({
    jobs: [job(1, { status: 'running', title: '합성 하나' }), job(2, { status: 'running', title: '합성 둘' })],
  });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await app.ctl((c) => c.complete(1, 10), null);
  await app.ctl((c) => c.complete(2, 10), null);
  const toast = page.locator('.notice-toast');
  await expect(toast.getByText(t('toast.completedMany', { n: 2 }))).toBeVisible();
  await expect(toast).toHaveCount(1);
  await expect(page.getByText(t('toast.completed', { title: '합성 하나' }))).toHaveCount(0);
});

test('T63.5 갈래: 창이 포커스를 잃은 채 끝난 묶음은 앱 안 토스트가 없다(OS 알림 갈래)', async ({ app }) => {
  const { page } = app;
  await app.open({ jobs: [job(1, { status: 'running', title: '합성 하나' })], notifyBatchMs: 50 });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await app.ctl((c) => c.windowFocus(false), null);
  await app.ctl((c) => c.complete(1, 10), null);
  await expect.poll(async () => (await app.ctl((c) => c.job(1)?.status, null))).toBe('completed');
  // 묶음 창이 닫힌 뒤에 돌아온다: 먼저 돌아오면 앱 안 갈래가 맞다
  await expect.poll(async () => app.ctl((c) => c.batchOpen(), null)).toBe(false);
  await app.ctl((c) => c.windowFocus(true), null);
  await expect(page.locator('.notice-toast')).toHaveCount(0);
});

test('T64.12: 설정 결과 줄 [지금 업데이트] → 진행 → 설치, 배너 막대 하나', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, update: { check: { result: 'available', info: available } } });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  await page.getByRole('button', { name: t('settings.about.checkUpdate') }).click();
  const line = page.locator('[data-about-update]');
  await line.getByRole('button', { name: t('update.install') }).click();
  await expect(slot(page).getByText(t('update.installing'))).toBeVisible();
  await expect(slot(page).getByRole('progressbar')).toHaveCount(1);
  await expect(line).toContainText(t('update.installing'));
  await expect(line.getByRole('button', { name: t('update.install') })).toHaveAttribute('aria-disabled', 'true');
});

test('T65.4: 서명 확인 실패 → [업데이트 확인] → 새 버전이면 새 버전 배너, 포커스는 같은 주 단추', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, update: { available, install: 'untrusted' } });
  await page.getByRole('button', { name: t('update.install') }).click();
  const failed = page.getByRole('region', { name: t('update.untrusted') });
  await expect(failed).toBeVisible();
  await expect(failed).toContainText(t('common.keepUsing'));
  await app.ctl((c, i) => c.setUpdateCheck({ result: 'available', info: i }), next);
  const btn = failed.getByRole('button', { name: t('settings.about.checkUpdate') });
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: t('update.banner', { version: next.version }) })).toBeVisible();
  await expect(page.getByRole('button', { name: t('update.install') })).toBeFocused();
});

test('T65.4: 서명 확인 실패에서 같은 결과면 배너가 남고 포커스 유지', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, update: { available, install: 'untrusted' } });
  await page.getByRole('button', { name: t('update.install') }).click();
  const failed = page.getByRole('region', { name: t('update.untrusted') });
  await expect(failed).toBeVisible();
  await app.ctl((c) => c.setUpdateCheck({ result: 'untrusted' }), null);
  const btn = failed.getByRole('button', { name: t('settings.about.checkUpdate') });
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await app.args('update_check')).length).toBe(1);
  await expect(failed).toBeVisible();
  await expect(btn).toBeFocused();
});

test('T65.4: 설치 실패 뒤 설정 확인이 최신이면 실패 배너가 사라지고 결과 줄은 최신', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, update: { available, install: 'failed', check: { result: 'upToDate' } } });
  await page.getByRole('button', { name: t('update.install') }).click();
  await expect(page.getByRole('region', { name: t('update.failed') })).toBeVisible();
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  await page.getByRole('button', { name: t('settings.about.checkUpdate') }).click();
  await expect(page.getByText(t('settings.about.upToDate'))).toBeVisible();
  await expect(slot(page)).toHaveCount(0);
});
