// f7 F7-M3 다운로드 창의 예약·예약 행(features.md F7 (1), AC-F7-05·AC-F7-11), F7-M4 예약만 남은 채 창 닫기(AC-F7-14).
// 키보드만으로 예약 등록(axe 0), 예약 행 [지금 다운로드] 뒤 곧바로 줄에 듦, f5 묻기 켬이면 등록 때 1회·시작 때 0.
// 가짜 백엔드는 시각을 판정하지 않는다: 예약이 풀리는 1초 틱은 `releaseSchedules`로 흉내 낸다(폴더를 묻지 않는 셸과 같다).
// 창 ✕는 가짜 셸의 닫기 판단 `requestClose`(작업 상태로 받는 중·예약 수를 센다)로 흉내 낸다.
// 시각은 `page.clock.setFixedTime`으로 고정한다(타이머는 그대로 흐른다): 예약을 고른 처음 시 값이 "지금 이후 첫 정시"라 실제 시각에 기대면
// 22시대(처음 값 23시)에 돌 때 시 칸 아래 화살표가 마지막 선택지에서 멈춰(엔진 기본 키, ADR-0401) 기대 값이 어긋났다.
//
// 낭독은 상주 polite 영역에 들어간 글을 **차례대로 기록해** 본다(`recordPolite`). 영역의 지금 글만 보면 예약 시작 낭독 바로 뒤의
// 다른 낭독(받는 중 전이)이 다음 프레임에 영역을 바꿔, 느린 실행에서 확인 폴링이 그 사이를 놓쳤다(동시 실행 25회 중 2회 실패).
// 보조 기술은 영역에 들어간 글마다 변화로 받으므로 기록이 관찰 대상과 같다. 한 번만 읽었는지(묶음 1회)도 기록으로 센다.
import type { Locator, Page } from '@playwright/test';
import { resolved } from '../src/test/fixtures';
import { job } from '../src/test/jobFixtures';
import { hourLabel } from '../src/lib/schedule';
import { jobRowName } from '../src/test/jobRow';
import { t } from './copy';
import { expect, openDownload, openJobs, openWithJobs, test, type App } from './fixtures';
import { activeOption } from './select';
import { cancelOf, expectReady, goOf, nameRowOf, pickRow, whenOf, windowOf } from './window';

const r = resolved();
const ASK = '/e2e/외장 디스크/다른 폴더';

const group = (p: Page) => windowOf(p).getByRole('group', { name: t('download.when.at') });
const hourOf = (p: Page) => group(p).getByRole('combobox', { name: t('schedule.hour') });
const minuteOf = (p: Page) => group(p).getByRole('combobox', { name: t('schedule.minute') });
const hourText = (h: number) => t('download.when.hour', { hour: hourLabel(h) });
const minuteText = (m: string) => t('download.when.minute', { minute: m });
/** 행 이름의 상태 낱말이 예약됨(job.scheduled의 {time} 앞 글자) */
const SCHEDULED_TEXT = t('job.scheduled', { time: '' }).trim();
const SCHEDULED_NAME = new RegExp(`: ${SCHEDULED_TEXT}`);
const row = (p: Page) => p.getByRole('article', { name: jobRowName(r.meta.title) });

/** 고정 현재 시각(시간대는 playwright.config의 Asia/Seoul과 같은 +09:00): 처음 시 값 11시, 아래 화살표 한 번이면 12시 */
const FIXED_NOW = new Date('2026-06-01T10:20:00+09:00');
/** 시 칸 마지막 선택지(23시)가 처음 값이 되는 시각 */
const LAST_HOUR_NOW = new Date('2026-06-01T22:20:00+09:00');

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW);
});

/**
 * 앱보다 먼저 싣는다: 상주 polite 영역(`[data-live-announcer] [aria-live="polite"]`)에 들어간 비지 않은 글을 바뀔 때마다 차례로
 * `window.__politeLog`에 적는다(영역은 마운트 때 body 직속으로 옮겨지므로 문서 전체를 본다)
 */
async function recordPolite(p: Page) {
  await p.addInitScript(() => {
    const log: string[] = [];
    (window as unknown as { __politeLog: string[] }).__politeLog = log;
    let last = '';
    new MutationObserver(() => {
      const text = document.querySelector('[data-live-announcer] [aria-live="polite"]')?.textContent?.trim() ?? '';
      if (text && text !== last) log.push(text);
      last = text;
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}

/** 기록된 polite 낭독 중 그 글을 품은 것의 수 */
const spokenCount = (p: Page, text: string) =>
  p.evaluate((x) => (window as unknown as { __politeLog: string[] }).__politeLog.filter((m) => m.includes(x)).length, text);

/** Tab만 눌러 그 요소까지 간다 */
async function tabTo(p: Page, to: Locator) {
  for (let i = 0; i < 40; i++) {
    if (await to.evaluate((el) => el === document.activeElement)) return;
    await p.keyboard.press('Tab');
  }
  throw new Error('Tab으로 닿지 못함');
}

/** 키보드만으로 주소를 넣어 다운로드 창을 연다(Mod+L → 입력 → Enter) */
async function openByKeyboard(p: Page) {
  await p.keyboard.press('Control+L');
  await p.keyboard.insertText(r.url);
  await p.keyboard.press('Enter');
  await expect(windowOf(p)).toHaveAccessibleName(r.meta.title);
  await expectReady(p);
}

/** 키보드만으로 시작 시점을 [예약]으로 */
async function whenByKeyboard(p: Page) {
  await tabTo(p, whenOf(p));
  await p.keyboard.press('Enter');
  await p.keyboard.press('ArrowDown');
  await expect(await activeOption(whenOf(p))).toHaveText(t('schedule.confirm'));
  await p.keyboard.press('Enter');
  await expect(group(p)).toBeVisible();
  await expect(whenOf(p)).toBeFocused();
}

/** 이어서 시를 한 칸 올리고(화살표로 가리키고 Enter) 분을 15로 */
async function scheduleByKeyboard(p: Page) {
  await whenByKeyboard(p);
  await p.keyboard.press('Tab');
  const hour = hourOf(p);
  await expect(hour).toBeFocused();
  // 고정 시각에서 처음 값은 11시다. 23시(마지막 선택지)였다면 아래 화살표가 갈 곳이 없다: 아래 경계 시험이 따로 본다
  const before = 11;
  await expect(hour).toHaveText(hourText(before));
  await p.keyboard.press('Enter');
  await p.keyboard.press('ArrowDown');
  await expect(hour).toHaveText(hourText(before));
  await p.keyboard.press('Enter');
  await expect(hour).toHaveText(hourText(before + 1));
  await p.keyboard.press('Tab');
  const minute = minuteOf(p);
  await expect(minute).toBeFocused();
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  await expect(minute).toHaveText(minuteText('15'));
  await expect(goOf(p)).toHaveText(t('card.schedule'));
  return { hour: before + 1, minute: 15 };
}

/** 이어서 [다운로드 예약]까지 Tab으로 가 Enter로 누르고, 다운로드 목록을 편다 */
async function confirmByKeyboard(app: App) {
  const p = app.page;
  await tabTo(p, goOf(p));
  await p.keyboard.press('Enter');
  await expect(windowOf(p)).toHaveCount(0);
  await openJobs(app);
}

test('예약을 고르면 시작 시점에 포커스가 남고 다음 칸이 시다. 포커스 테두리는 키보드로 고를 때만 보인다', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openByKeyboard(page);
  const ring = () => whenOf(page).evaluate((el) => el.matches(':focus-visible'));
  await whenByKeyboard(page);
  expect(await ring()).toBe(true);
  await pickRow(whenOf(page), t('download.when.now'));
  await expect(group(page)).toHaveCount(0);
  await expect(goOf(page)).toHaveText(t('card.download'));
  // 이미 포커스가 있던 칸은 눌러도 테두리가 남는다(브라우저 규칙): 새로 연 창에서 마우스로만 고른다
  await cancelOf(page).click();
  await openDownload(app, r.url);
  await pickRow(whenOf(page), t('schedule.confirm'));
  await expect(whenOf(page)).toBeFocused();
  expect(await ring()).toBe(false);
  // 마우스로 골라도 이어서 키보드로 고른다
  await page.keyboard.press('Tab');
  await expect(hourOf(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(hourOf(page)).toHaveAttribute('aria-expanded', 'true');
});

test('AC-F7-11 키보드만으로 예약: 창 axe 0, [다운로드 예약]으로 예약 시각과 함께 한 번 등록, 행은 예약됨', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openByKeyboard(page);
  const picked = await scheduleByKeyboard(page);
  await app.axe('다운로드 창의 예약');
  // 시각 다음은 파일 이름 줄이고, 바닥 글이 시작할 때를 말한다
  await page.keyboard.press('Tab');
  await expect(nameRowOf(page)).toBeFocused();
  await expect(windowOf(page).locator('.download-status')).toContainText(t('schedule.startsAt', { when: '' }).trim());
  await confirmByKeyboard(app);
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

test('시 칸 경계: 처음 값이 마지막 선택지(23시)면 아래 화살표는 그대로 23시(0시로 돌지 않는다), 위 화살표는 22시', async ({ app }) => {
  const { page } = app;
  await page.clock.setFixedTime(LAST_HOUR_NOW);
  await app.open({ resolve: { [r.url]: r } });
  await openByKeyboard(page);
  await whenByKeyboard(page);
  await page.keyboard.press('Tab');
  const hour = hourOf(page);
  await expect(hour).toBeFocused();
  await expect(hour).toHaveText(hourText(23));
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(await activeOption(hour)).toHaveText(hourText(23));
  await page.keyboard.press('ArrowUp');
  await expect(await activeOption(hour)).toHaveText(hourText(22));
  await page.keyboard.press('Enter');
  await expect(hour).toHaveText(hourText(22));
});

const scheduledTypes = async (app: App) => ((await app.args('enqueue')) as { req: { scheduledAt?: number | null } }[]).map((c) => typeof c.req.scheduledAt);

test('AC-F7-10 Mod+Enter는 보이는 단추와 같다: 예약을 골랐으면 예약 시각과 함께 한 번 등록', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openByKeyboard(page);
  await scheduleByKeyboard(page);
  await page.keyboard.press('Control+Enter');
  await expect(windowOf(page)).toHaveCount(0);
  expect(await scheduledTypes(app)).toEqual(['number']);
});

test('AC-F7-10 지금 시작으로 되돌리면 Mod+Enter는 예약 없이 한 번 등록', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openByKeyboard(page);
  await scheduleByKeyboard(page);
  await tabTo(page, whenOf(page));
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(group(page)).toHaveCount(0);
  await expect(goOf(page)).toHaveText(t('card.download'));
  await expectReady(page);
  await page.keyboard.press('Control+Enter');
  await expect(windowOf(page)).toHaveCount(0);
  expect(await scheduledTypes(app)).toEqual(['undefined']);
});

test('Esc는 펼친 시 목록만 닫고 포커스와 고른 시각을 둔다. 창은 남는다', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openByKeyboard(page);
  await scheduleByKeyboard(page);
  await page.keyboard.press('Shift+Tab');
  await expect(hourOf(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(hourOf(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(hourOf(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(hourOf(page)).toBeFocused();
  await expect(hourOf(page)).toHaveText(hourText(12));
  await expect(minuteOf(page)).toHaveText(minuteText('15'));
  await expect(windowOf(page)).toBeVisible();
});

test('AC-F7-05 예약 행 [지금 다운로드] 뒤 곧바로 줄에 들고(예약 지움), 예약 시작 낭독은 실제로 받기 시작할 때 한 번', async ({ app }) => {
  const { page } = app;
  await recordPolite(page);
  await app.open({ resolve: { [r.url]: r } });
  await openByKeyboard(page);
  await scheduleByKeyboard(page);
  await confirmByKeyboard(app);
  const now = row(page).getByRole('button', { name: t('action.startNow') });
  await expect(now).toBeVisible();
  await now.click();
  expect(await app.args('start_scheduled_now')).toEqual([{ id: 1 }]);
  await expect(row(page)).not.toHaveAccessibleName(SCHEDULED_NAME);
  await expect(row(page)).not.toContainText(SCHEDULED_TEXT);
  await expect(row(page).getByText(t('job.queuedNext'))).toBeVisible();
  // 대기로 남은 동안은 "시작했어요"를 읽지 않는다(F7-M3 리뷰 D2): 슬롯이 나서 받기를 시작할 때 읽는다
  expect(await spokenCount(page, t('a11y.schedule.started'))).toBe(0);
  await app.ctl((c) => c.progress(1, 1_000_000, 10_000_000), null);
  await expect.poll(() => spokenCount(page, t('a11y.schedule.started'))).toBe(1);
  // 묶음 1회: 이어지는 프레임을 지나도 더 읽지 않는다
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  expect(await spokenCount(page, t('a11y.schedule.started'))).toBe(1);
});

test('AC-F7-11 f5 묻기 켬 + 예약: 등록 때 폴더 창 1회, 예약이 풀려 시작할 때 0회', async ({ app }) => {
  const { page } = app;
  await recordPolite(page);
  await app.open({ resolve: { [r.url]: r }, settings: { askDownloadFolder: true }, pickFolder: ASK });
  await openByKeyboard(page);
  await scheduleByKeyboard(page);
  await confirmByKeyboard(app);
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
  await expect.poll(() => spokenCount(page, t('a11y.schedule.started'))).toBe(1);
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  expect(await spokenCount(page, t('a11y.schedule.started'))).toBe(1);
});

// F7-M4(DC-F7.8, AC-F7-14 웹 E2E): 키보드로 예약을 등록한 뒤 창 ✕ → D1 예약 판. 첫 포커스·Enter·Esc = 창 열어 두기(quit 0회),
// [닫기] = quit 1회. 받기를 시작하면(예약이 풀림) 같은 ✕가 보통 D1 하나다. 예약도 받는 중도 없으면 묻지 않는다
test('AC-F7-14 예약만 남은 채 창 닫기: D1 예약 판, [창 열어 두기]·Esc·Enter는 창 유지, [닫기]는 quit 한 번', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  expect(await app.ctl((c) => c.requestClose(), null)).toBe(false);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await openByKeyboard(page);
  await scheduleByKeyboard(page);
  await confirmByKeyboard(app);
  await expect(row(page)).toHaveAccessibleName(SCHEDULED_NAME);

  const dialog = page.getByRole('alertdialog', { name: t('dialog.closeScheduled.title') });
  const keep = dialog.getByRole('button', { name: t('dialog.closeScheduled.keep') });
  expect(await app.ctl((c) => c.requestClose(), null)).toBe(true);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(t('dialog.closeScheduled.body', { n: 1 }));
  await expect(keep).toBeFocused();
  await expect(dialog.getByRole('button')).toHaveText([t('common.close'), t('dialog.closeScheduled.keep')]);
  await app.axe('창 닫기 예약 판');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await app.ctl((c) => c.requestClose(), null);
  await expect(keep).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await app.ctl((c) => c.requestClose(), null);
  await keep.click();
  await expect(dialog).toBeHidden();
  expect(await app.cmds()).not.toContain('quit');

  await app.ctl((c) => c.requestClose(), null);
  await dialog.getByRole('button', { name: t('common.close'), exact: true }).click();
  await expect.poll(async () => (await app.cmds()).filter((c) => c === 'quit').length).toBe(1);
});

test('AC-F7-14 예약이 풀려 받기 시작하면 창 ✕는 보통 D1 하나', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openByKeyboard(page);
  await scheduleByKeyboard(page);
  await confirmByKeyboard(app);
  await row(page).getByRole('button', { name: t('action.startNow') }).click();
  await app.ctl((c) => c.progress(1, 1_000_000, 10_000_000), null);
  await expect(row(page)).not.toHaveAccessibleName(SCHEDULED_NAME);
  await app.ctl((c) => c.requestClose(), null);
  await expect(page.getByRole('alertdialog', { name: t('dialog.close.title') })).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(1);
  await expect(page.getByRole('alertdialog')).toContainText(t('dialog.close.body', { n: 1 }));
});

// F7-M4 리뷰 N2: 위 시험은 [지금 다운로드]로 하나뿐인 예약을 지운 뒤라 payload가 받는 중 1·예약 0이다. 여기서는 예약 둘 중
// 하나만 풀어 받는 중 1 + 예약 1이 **함께인** 채로 창 ✕를 눌러, 예약 판이 아니라 보통 D1 하나({n} = 받는 중 수)임을 본다
test('AC-F7-14 받는 중과 예약이 함께면 창 ✕는 보통 D1 하나(예약 판 아님)', async ({ app }) => {
  const { page } = app;
  const at = Math.floor(Date.now() / 1000) + 3 * 3600;
  await openWithJobs(app, {
    jobs: [
      job(1, { status: 'queued', title: '하나', scheduledAt: at }),
      job(2, { status: 'queued', title: '둘', scheduledAt: at }),
    ],
  });
  const one = page.getByRole('article', { name: jobRowName('하나') });
  const two = page.getByRole('article', { name: jobRowName('둘') });
  await expect(one).toHaveAccessibleName(SCHEDULED_NAME);
  await expect(two).toHaveAccessibleName(SCHEDULED_NAME);
  await app.ctl((c) => c.releaseSchedules([1]), null);
  await app.ctl((c) => c.progress(1, 1_000_000, 10_000_000), null);
  await expect(one).not.toHaveAccessibleName(SCHEDULED_NAME);
  await expect(two).toHaveAccessibleName(SCHEDULED_NAME);

  expect(await app.ctl((c) => c.requestClose(), null)).toBe(true);
  await expect(page.getByRole('alertdialog', { name: t('dialog.close.title') })).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(1);
  await expect(page.getByRole('alertdialog', { name: t('dialog.closeScheduled.title') })).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toContainText(t('dialog.close.body', { n: 1 }));
});
