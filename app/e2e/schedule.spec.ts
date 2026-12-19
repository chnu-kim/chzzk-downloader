// f7 F7-M3 카드 인라인 예약·예약 행(features.md F7 (1), AC-F7-05·AC-F7-11).
// 키보드만으로 예약 등록(axe 0), 예약 행 [지금 다운로드] 뒤 곧바로 줄에 듦, f5 묻기 켬이면 등록 때 1회·시작 때 0.
// 가짜 백엔드는 시각을 판정하지 않는다: 예약이 풀리는 1초 틱은 `releaseSchedules`로 흉내 낸다(폴더를 묻지 않는 셸과 같다).
import type { Page } from '@playwright/test';
import { resolved } from '../src/test/fixtures';
import { jobRowName } from '../src/test/jobRow';
import { t } from './copy';
import { expect, test } from './fixtures';

const r = resolved();
const ASK = '/e2e/외장 디스크/다른 폴더';

const card = (p: Page) => p.getByRole('region', { name: r.meta.title });
const downloadBtn = (p: Page) => card(p).getByRole('button', { name: t('card.download') });
const group = (p: Page) => p.getByRole('group', { name: t('schedule.group') });
/** 행 이름의 상태 낱말이 예약됨(job.scheduled의 {time} 앞 글자) */
const SCHEDULED_TEXT = t('job.scheduled', { time: '' }).trim();
const SCHEDULED_NAME = new RegExp(`: ${SCHEDULED_TEXT}`);
const row = (p: Page) => p.getByRole('article', { name: jobRowName(r.meta.title) });

/** 포커스된 요소의 접근 이름 비슷한 것(글자·aria-label·labelledby 글) */
const focusedName = (p: Page) =>
  p.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return '';
    const by = el.getAttribute('aria-labelledby');
    if (by) return by.split(' ').map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ');
    return el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
  });

/** Tab만 눌러 그 이름의 요소까지 간다 */
async function tabTo(p: Page, name: string) {
  for (let i = 0; i < 40; i++) {
    if ((await focusedName(p)) === name) return;
    await p.keyboard.press('Tab');
  }
  throw new Error(`Tab으로 '${name}'에 닿지 못함`);
}

/** 키보드만으로 주소를 넣어 카드를 연다(Mod+L → 입력 → Enter) */
async function loadCardByKeyboard(p: Page) {
  await p.keyboard.press('Control+L');
  await p.keyboard.insertText(r.url);
  await p.keyboard.press('Enter');
  await expect(card(p)).toBeVisible();
  await expect(downloadBtn(p)).not.toHaveAttribute('aria-disabled', 'true');
}

/** 키보드만으로 펼치고 시를 한 칸 올리고(화살표, Chromium 기본 키) 분을 15로, [예약]을 Enter로 누른다 */
async function scheduleByKeyboard(p: Page) {
  await tabTo(p, t('card.schedule'));
  await p.keyboard.press('Enter');
  await expect(group(p)).toBeVisible();
  const hour = group(p).getByRole('combobox', { name: t('schedule.hour') });
  await expect(hour).toBeFocused();
  const before = Number(await hour.inputValue());
  await p.keyboard.press('ArrowDown');
  await expect(hour).toHaveValue(String((before + 1) % 24));
  await p.keyboard.press('Tab');
  const minute = group(p).getByRole('combobox', { name: t('schedule.minute') });
  await expect(minute).toBeFocused();
  await p.keyboard.press('ArrowDown');
  await expect(minute).toHaveValue('15');
  return { hour: (before + 1) % 24, minute: 15 };
}

test('AC-F7-11 키보드만으로 예약: 펼침 axe 0, [예약]으로 예약 시각과 함께 한 번 등록, 행은 예약됨', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await loadCardByKeyboard(page);
  const picked = await scheduleByKeyboard(page);
  await app.axe('카드 예약 펼침');
  await page.keyboard.press('Tab');
  await expect(group(page).getByRole('button', { name: t('schedule.confirm') })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card(page)).toBeHidden();
  const [args] = (await app.args('enqueue')) as { req: { scheduledAt?: number } }[];
  const at = args.req.scheduledAt!;
  // 고른 벽시계 시각의 다음 발생(24시간 안, 브라우저 시간대)
  const now = await page.evaluate(() => Date.now());
  expect(at * 1000).toBeGreaterThan(now);
  expect(at * 1000 - now).toBeLessThanOrEqual(24 * 3600 * 1000);
  const wall = await page.evaluate((s) => {
    const d = new Date(s * 1000);
    return { h: d.getHours(), m: d.getMinutes() };
  }, at);
  expect(wall).toEqual({ h: picked.hour, m: picked.minute });
  // 상태 줄 글자는 조각마다 나뉘어 그려질 수 있어 행 이름(상태 낱말 포함)으로 본다
  await expect(row(page)).toHaveAccessibleName(SCHEDULED_NAME);
  await expect(row(page)).toContainText(SCHEDULED_TEXT);
  await app.axe('예약 행');
});

test('AC-F7-10 펼친 동안 Mod+Enter는 [받기]: 예약 없이 한 번 등록', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await loadCardByKeyboard(page);
  await scheduleByKeyboard(page);
  await page.keyboard.press('Control+Enter');
  await expect(card(page)).toBeHidden();
  const calls = (await app.args('enqueue')) as { req: Record<string, unknown> }[];
  expect(calls).toHaveLength(1);
  expect(calls[0].req.scheduledAt ?? null).toBeNull();
});

test('Esc는 펼침만 접고 포커스를 [다운로드 예약]으로, 카드는 남는다', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await loadCardByKeyboard(page);
  await scheduleByKeyboard(page);
  await page.keyboard.press('Escape');
  await expect(group(page)).toBeHidden();
  await expect(card(page).getByRole('button', { name: t('card.schedule') })).toBeFocused();
  await expect(card(page)).toBeVisible();
});

test('AC-F7-05 예약 행 [지금 다운로드] 뒤 곧바로 줄에 들고(예약 지움), 예약 시작 낭독은 실제로 받기 시작할 때 한 번', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await loadCardByKeyboard(page);
  await scheduleByKeyboard(page);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(card(page)).toBeHidden();
  const now = row(page).getByRole('button', { name: t('action.startNow') });
  await expect(now).toBeVisible();
  await now.click();
  expect(await app.args('start_scheduled_now')).toEqual([{ id: 1 }]);
  await expect(row(page)).not.toHaveAccessibleName(SCHEDULED_NAME);
  await expect(row(page)).not.toContainText(SCHEDULED_TEXT);
  await expect(row(page).getByText(t('job.queuedNext'))).toBeVisible();
  // 대기로 남은 동안은 "시작했어요"를 읽지 않는다(F7-M3 리뷰 D2): 슬롯이 나서 받기를 시작할 때 읽는다
  await expect(page.locator('[aria-live="polite"]')).not.toContainText(t('a11y.schedule.started'));
  await app.ctl((c) => c.progress(1, 1_000_000, 10_000_000), null);
  await expect(page.locator('[aria-live="polite"]')).toContainText(t('a11y.schedule.started'));
});

test('AC-F7-11 f5 묻기 켬 + 예약: 등록 때 폴더 창 1회, 예약이 풀려 시작할 때 0회', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r }, settings: { askDownloadFolder: true }, pickFolder: ASK });
  await loadCardByKeyboard(page);
  await scheduleByKeyboard(page);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(card(page)).toBeHidden();
  expect(await app.args('pick_folder')).toHaveLength(1);
  const [args] = (await app.args('enqueue')) as { req: { folder: string | null; scheduledAt?: number } }[];
  expect(args.req.folder).toBe(ASK);
  expect(typeof args.req.scheduledAt).toBe('number');
  // 셸 1초 틱이 예약을 푼다 → 받기 시작. 폴더를 다시 묻지 않는다
  await app.ctl((c) => c.releaseSchedules([1]), null);
  await app.ctl((c) => c.progress(1, 1_000_000, 10_000_000), null);
  await expect(row(page)).not.toHaveAccessibleName(SCHEDULED_NAME);
  await expect(row(page)).not.toContainText(SCHEDULED_TEXT);
  expect(await app.args('pick_folder')).toHaveLength(1);
  await expect(page.locator('[aria-live="polite"]')).toContainText(t('a11y.schedule.started'));
});
