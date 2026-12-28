// f7 F7-M5 시간대별 속도 제한 설정 UI·적용 중 표시(features.md §F7 (1) 시간대 설정·knob 표, AC-F7-06·07 [frontend]의 화면 몫,
// 사양 S-10 자리, Q-f7-11 "키보드만으로·새로고침 뒤 설정 유지·axe"). 시계는 KST(playwright timezoneId) 23:30으로 고정한다.
// 가짜 백엔드는 시간대 패치를 칸마다 합치고 시작 == 끝이면 invalidInput을 낸다(셸 흉내), 저장한 설정은 새로고침 뒤에도 남는다.
import type { Page } from '@playwright/test';
import { job, prog } from '../src/test/jobFixtures';
import { t } from './copy';
import { expect, openWithJobs, test } from './fixtures';
import { pick } from './select';

/** KST 벽시계 → unix ms(playwright.config timezoneId Asia/Seoul) */
const kstMs = (y: number, mo: number, d: number, h: number, mi: number) => Date.UTC(y, mo - 1, d, h, mi) - 9 * 3600_000;
const NOW = kstMs(2026, 12, 17, 23, 30);

const sw = (p: Page) => p.getByRole('switch', { name: t('settings.rateWindow') });
const sel = (p: Page, name: string) => p.getByRole('combobox', { name, exact: true });
const hour = (row: 'range.start' | 'range.end') => `${t(row)} ${t('schedule.hour')}`;
const minute = (row: 'range.start' | 'range.end') => `${t(row)} ${t('schedule.minute')}`;
const polite = (p: Page) => p.locator('.sr-only[aria-live="polite"]');

async function openSettings(p: Page) {
  await p.getByRole('button', { name: t('header.settings') }).click();
  await expect(p.getByRole('heading', { name: t('header.settings'), level: 1 })).toBeVisible();
}

test('키보드만으로 켜고 시각을 고르면 칸마다 패치하고, 적용 중 표시·낭독이 바뀌며, 새로고침 뒤에도 남는다', async ({ app }) => {
  const { page } = app;
  await page.clock.install({ time: NOW });
  await app.open({ platform: 'macos' });
  await openSettings(page);

  // 꺼짐(기본): 시각·값 행 없음
  await expect(sw(page)).toHaveAttribute('aria-checked', 'false');
  await expect(sel(page, t('settings.rateWindow.limit'))).toHaveCount(0);
  // 키보드: 전체 속도 칸에서 Tab 한 번이면 스위치(사양 S-10: 전체 속도 행 바로 아래), Space로 켠다
  await sel(page, t('settings.totalRate')).focus();
  await page.keyboard.press('Tab');
  await expect(sw(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(sw(page)).toHaveAttribute('aria-checked', 'true');

  // 저장값(기본 08:00~20:00, 제한 없음)이 보인다. 23:30은 밖이라 적용 중 표시가 없다
  await expect(sel(page, hour('range.start'))).toHaveText('오전 8');
  await expect(sel(page, minute('range.start'))).toHaveText('00');
  await expect(sel(page, hour('range.end'))).toHaveText('오후 8');
  await expect(sel(page, t('settings.rateWindow.limit'))).toHaveText(t('settings.rateLimit.off'));
  await expect(page.getByText(t('job.group.rateWindowActive'))).toHaveCount(0);
  // 끝 20:00과 같아지는 시작 시(오후 8)는 고를 수 없다(DC-F7.2)
  await sel(page, hour('range.start')).click();
  await expect(page.getByRole('listbox').getByRole('option', { disabled: true })).toHaveText(['오후 8']);
  await app.axe('설정 › 시작 시 목록 펼침');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await app.axe('설정 › 시간대 켬');

  // 스위치에서 Tab으로 시작 시 칸에 닿고, 키보드로 오후 11을 고른다(End로 열어 가리키고 Enter로 정한다)
  await sw(page).focus();
  await page.keyboard.press('Tab');
  await expect(sel(page, hour('range.start'))).toBeFocused();
  await page.keyboard.press('End');
  await expect(sel(page, hour('range.start'))).toHaveText('오전 8');
  await page.keyboard.press('Enter');
  await expect(sel(page, hour('range.start'))).toHaveText('오후 11');
  // 23:00~20:00(자정 넘김)에 23:30이 들어 적용 중이 되고, 값 칸의 설명이 된다
  const limit = sel(page, t('settings.rateWindow.limit'));
  await expect(limit).toHaveAccessibleDescription(t('job.group.rateWindowActive'));
  await expect(polite(page)).toHaveText(t('a11y.rateWindow.on'));
  await pick(limit, '5.0MB/s');
  await expect.poll(() => app.args('update_settings')).toEqual([
    { patch: { rateWindow: { enabled: true } } },
    { patch: { rateWindow: { start: 23 * 60 } } },
    { patch: { rateWindow: { totalRateLimit: 5_000_000 } } },
  ]);
  await app.axe('설정 › 시간대 적용 중');

  // 받기 절 고르는 칸은 시간대 묶음을 사이에 두고도 한 묶음이다(DC-21 21-4): 값 칸까지 다섯이 같은 폭·왼쪽 변
  const names = [t('settings.parallel'), t('settings.segments'), t('settings.totalRate'), t('settings.rateWindow.limit'), t('settings.jobRate')];
  await expect
    .poll(async () => {
      const b = await Promise.all(names.map(async (n) => (await sel(page, n).boundingBox())!));
      return [Math.max(...b.map((x) => x.width)) - Math.min(...b.map((x) => x.width)), Math.max(...b.map((x) => x.x)) - Math.min(...b.map((x) => x.x))];
    })
    .toEqual([0, 0]);

  // 새로고침 뒤에도 켬·시각·값이 남는다
  await page.reload();
  await openSettings(page);
  await expect(sw(page)).toHaveAttribute('aria-checked', 'true');
  await expect(sel(page, hour('range.start'))).toHaveText('오후 11');
  await expect(sel(page, t('settings.rateWindow.limit'))).toHaveText('5.0MB/s');
  await expect(sel(page, t('settings.rateWindow.limit'))).toHaveAccessibleDescription(t('job.group.rateWindowActive'));

  // 끄면 enabled만 보내고 시각·값 행이 사라진다(값은 남는다), 적용이 끝났다고 읽는다
  await sw(page).focus();
  await page.keyboard.press('Space');
  await expect(sel(page, t('settings.rateWindow.limit'))).toHaveCount(0);
  await expect(polite(page)).toHaveText(t('a11y.rateWindow.off'));
  await expect.poll(async () => (await app.args('update_settings')).at(-1)).toEqual({ patch: { rateWindow: { enabled: false } } });
});

test('적용 중이면 받는 중 그룹 머리 옆에 한 줄이 보인다', async ({ app }) => {
  const { page } = app;
  await page.clock.install({ time: NOW });
  const running = [job(1, { title: '받는 중인 영상', status: 'running', progress: prog() })];
  await openWithJobs(app, { jobs: running, settings: { rateWindow: { enabled: true, start: 23 * 60, end: 6 * 60, totalRateLimit: 2_000_000 } } });
  const note = page.locator('.group-head .group-note');
  await expect(note).toHaveText(t('job.group.rateWindowActive'));
  await expect(note.locator('xpath=..').locator('.group-title')).toHaveText(t('list.group.running', { n: '1' }));
  await app.axe('목록 › 시간대 적용 중');
});

test('시간대 밖이면 받는 중 그룹 머리에 적용 중 한 줄이 없다', async ({ app }) => {
  const { page } = app;
  await page.clock.install({ time: NOW });
  const running = [job(1, { title: '받는 중인 영상', status: 'running', progress: prog() })];
  await openWithJobs(app, { jobs: running, settings: { rateWindow: { enabled: true, start: 8 * 60, end: 20 * 60, totalRateLimit: 2_000_000 } } });
  await expect(page.getByRole('heading', { name: t('list.group.running', { n: '1' }) })).toBeVisible();
  await expect(page.getByText(t('job.group.rateWindowActive'))).toHaveCount(0);
});

// 경계 통과(F7-M5 리뷰 D1): 설정 값은 그대로 두고 시간만 흘러 시간대에 들어가고 나갈 때 표시·낭독이 바뀌는가(DC-F7.3 "경계 뒤 2초 안",
// knob 표 "경계 통과 | 낭독 C-f7-14"). 세 곳(App 낭독·설정 값 행 설명·받는 중 그룹 머리)이 앱 공용 분 시계(clock.now)를 읽어야
// 지나간다 — 한 곳이라도 Date.now()를 직접 읽거나 $derived 의존을 잃으면 이 시험이 실패한다. 시계는 경계 30초 전에 두고
// 경계 + 2초까지만 흘려 "2초 안"도 함께 본다(분 시계는 경계 + 50ms에 깬다).
const WINDOW = { enabled: true, start: 23 * 60, end: 6 * 60, totalRateLimit: 2_000_000 };
const BEFORE_START = kstMs(2026, 12, 17, 22, 59) + 30_000;
/** 지금부터 경계 + 2초까지(경계는 BEFORE_START + 30초, 끝 경계는 그 뒤 7시간) */
const TO_START = 32_000;
const START_TO_END = 7 * 3600_000;

test('시간이 흘러 시작 경계를 지나면 설정 값 행에 적용 중이 붙고 낭독하며, 끝 경계를 지나면 사라지고 끝났다고 읽는다', async ({ app }) => {
  const { page } = app;
  await page.clock.install({ time: BEFORE_START });
  await app.open({ platform: 'macos', settings: { rateWindow: WINDOW } });
  await openSettings(page);
  const limit = sel(page, t('settings.rateWindow.limit'));
  await expect(limit).toBeVisible();
  // 22:59:30: 밖이라 표시 없음, 처음 판정은 읽지 않는다
  await expect(limit).not.toHaveAccessibleDescription(t('job.group.rateWindowActive'));
  await expect(polite(page)).not.toHaveText(t('a11y.rateWindow.on'));

  // 23:00:02: 설정을 바꾸지 않고 시간만 흘렀다
  await page.clock.runFor(TO_START);
  await expect(limit).toHaveAccessibleDescription(t('job.group.rateWindowActive'));
  await expect(page.locator('.row-help', { hasText: t('job.group.rateWindowActive') })).toBeVisible();
  await expect(polite(page)).toHaveText(t('a11y.rateWindow.on'));

  // 06:00:02: 끝 경계(끝 제외)
  await page.clock.fastForward(START_TO_END);
  await expect(limit).not.toHaveAccessibleDescription(t('job.group.rateWindowActive'));
  await expect(page.getByText(t('job.group.rateWindowActive'))).toHaveCount(0);
  await expect(polite(page)).toHaveText(t('a11y.rateWindow.off'));
  // 설정 값은 하나도 보내지 않았다(바뀐 것은 시간뿐)
  expect(await app.args('update_settings')).toEqual([]);
});

test('시간이 흘러 경계를 지나면 받는 중 그룹 머리의 적용 중 한 줄이 나타나고 사라진다', async ({ app }) => {
  const { page } = app;
  await page.clock.install({ time: BEFORE_START });
  const running = [job(1, { title: '받는 중인 영상', status: 'running', progress: prog() })];
  await openWithJobs(app, { jobs: running, settings: { rateWindow: WINDOW } });
  await expect(page.getByRole('heading', { name: t('list.group.running', { n: '1' }) })).toBeVisible();
  await expect(page.getByText(t('job.group.rateWindowActive'))).toHaveCount(0);

  await page.clock.runFor(TO_START);
  await expect(page.locator('.group-head .group-note')).toHaveText(t('job.group.rateWindowActive'));
  await expect(polite(page)).toHaveText(t('a11y.rateWindow.on'));

  await page.clock.fastForward(START_TO_END);
  await expect(page.getByText(t('job.group.rateWindowActive'))).toHaveCount(0);
  await expect(polite(page)).toHaveText(t('a11y.rateWindow.off'));
});
