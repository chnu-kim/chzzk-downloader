// 고르는 칸(components.md §2.5, ADR-0804)을 실제 브라우저에서: 키보드 전 과정, 자리(뒤집기·높이·창 가장자리), 닫히는 때, 대화상자 안, 강제 색.
// 값 저장·화면별 흐름은 settings·rate-window·schedule·after-done.spec.ts가 본다.
import type { Locator, Page } from '@playwright/test';
import { resolved } from '../src/test/fixtures';
import { job } from '../src/test/jobFixtures';
import { t } from './copy';
import { dialogOf } from './download-window';
import { expect, openDownload, openJobs, openWithJobs, test, type App } from './fixtures';
import { activeOption, listOf } from './select';

const paused = job(1, { title: '멈춘 영상', status: 'paused', partialBytes: 1_288_490_189 });
const combo = (p: Page, name: string) => p.getByRole('combobox', { name, exact: true });
async function openSettings({ page }: App) {
  await page.getByRole('button', { name: t('header.settings') }).click();
  await expect(combo(page, t('settings.totalRate'))).toBeVisible();
}

/** 열린 목록이 창 안(가장자리 8px)이고 칸과 겹치지 않으며, 보이는 항목이 다른 것에 덮이지 않는다 */
async function expectListInView(box: Locator) {
  const list = listOf(box);
  await expect(list).toBeVisible();
  // 등장 전환이 끝난 뒤 잰다
  await expect(list).toHaveCSS('opacity', '1');
  const r = await list.evaluate((el, id) => {
    const l = el.getBoundingClientRect();
    const b = document.querySelector(`[aria-controls="${id}"]`)!.getBoundingClientRect();
    const covered = [...el.children].filter((o) => {
      const q = o.getBoundingClientRect();
      const y = (q.top + q.bottom) / 2;
      if (y < l.top || y > l.bottom) return false;
      return [q.left + 4, (q.left + q.right) / 2, q.right - 4].some((x) => !o.contains(document.elementFromPoint(x, y)));
    });
    const act = el.querySelector('[data-active]')!.getBoundingClientRect();
    return {
      covered: covered.map((o) => o.textContent),
      inside: l.left >= 7.5 && l.top >= 7.5 && l.right <= innerWidth - 7.5 && l.bottom <= innerHeight - 7.5,
      apart: l.top >= b.bottom || l.bottom <= b.top,
      up: l.bottom <= b.top,
      gap: Math.round(l.top >= b.bottom ? l.top - b.bottom : b.top - l.bottom),
      wide: l.width >= b.width - 0.5,
      activeShown: act.top >= l.top - 0.5 && act.bottom <= l.bottom + 0.5,
      height: l.height,
      scrolls: el.scrollHeight > el.clientHeight,
      sideScroll: el.scrollWidth > el.clientWidth,
    };
  }, await list.getAttribute('id'));
  expect(r).toMatchObject({ covered: [], inside: true, apart: true, gap: 4, wide: true, activeShown: true, sideScroll: false });
  return r;
}

test('키보드 전 과정: Tab으로 닿아 열고, 움직이고, 글자로 찾고, 정하고, 되돌린다', async ({ app }) => {
  const { page } = app;
  await app.open({ platform: 'macos' });
  await openSettings(app);
  const total = combo(page, t('settings.totalRate'));
  const off = t('settings.rateLimit.off');
  await combo(page, t('settings.segments')).focus();
  await page.keyboard.press('Tab');
  await expect(total).toBeFocused();
  await expect(total).toHaveAttribute('aria-expanded', 'false');

  await page.keyboard.press('Space');
  await expect(total).toHaveAttribute('aria-expanded', 'true');
  await expect(listOf(total)).toHaveAccessibleName(t('settings.totalRate'));
  await expect(await activeOption(total)).toHaveText(off);
  await page.keyboard.press('End');
  await expect(await activeOption(total)).toHaveText('100.0MB/s');
  await page.keyboard.press('Home');
  await page.keyboard.press('PageDown');
  await expect(await activeOption(total)).toHaveText('100.0MB/s');
  await page.keyboard.press('PageUp');
  await expect(await activeOption(total)).toHaveText(off);
  await page.keyboard.type('5');
  await expect(await activeOption(total)).toHaveText('5.0MB/s');
  await page.keyboard.type('0');
  await expect(await activeOption(total)).toHaveText('50.0MB/s');
  // 여기까지 값은 그대로이고 저장도 없다
  await expect(total).toHaveText(off);
  expect(await app.args('update_settings')).toEqual([]);

  // Esc는 목록만 닫는다(설정 화면은 그대로). 다시 Esc면 홈으로 간다
  await page.keyboard.press('Escape');
  await expect(listOf(total)).toHaveCount(0);
  await expect(total).toBeFocused();
  await expect(total).toHaveText(off);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(total).toHaveText('1.0MB/s');
  await expect(total).toBeFocused();
  // Tab은 정하고 다음 칸으로 간다
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await expect(total).toHaveText('2.0MB/s');
  await expect(page.getByRole('switch', { name: t('settings.rateWindow') })).toBeFocused();
  expect(await app.args('update_settings')).toEqual([{ patch: { totalRateLimit: 1_000_000 } }, { patch: { totalRateLimit: 2_000_000 } }]);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Escape');
  // 들어온 단추로 돌아온다
  await expect(page.getByRole('button', { name: t('header.settings') })).toBeFocused();
});

test('마우스: 올리기는 값을 바꾸지 않고, 칸 다시 누르기·바깥 누르기·휠 스크롤·창 크기 바꾸기로 닫힌다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 520 });
  await app.open({ platform: 'macos' });
  await openSettings(app);
  const total = combo(page, t('settings.totalRate'));
  const list = listOf(total);
  await total.click();
  await list.getByRole('option', { name: '2.0MB/s' }).hover();
  await expect(await activeOption(total)).toHaveText('2.0MB/s');
  await expect(total).toHaveText(t('settings.rateLimit.off'));
  await total.click();
  await expect(list).toHaveCount(0);

  await total.click();
  await page.getByText(t('settings.totalRate'), { exact: true }).click();
  await expect(list).toHaveCount(0);

  await total.click();
  await expect(list).toBeVisible();
  const label = (await page.getByText(t('settings.totalRate'), { exact: true }).boundingBox())!;
  await page.mouse.move(label.x + 2, label.y + 2);
  await page.mouse.wheel(0, 40);
  await expect(list).toHaveCount(0);

  await total.click();
  await expect(list).toBeVisible();
  await page.setViewportSize({ width: 730, height: 520 });
  await expect(list).toHaveCount(0);
  expect(await app.args('update_settings')).toEqual([]);
});

test('폭: 어떤 값을 골라도 칸 폭이 그대로이고 가장 긴 선택지가 잘리지 않는다', async ({ app }) => {
  const { page } = app;
  await openWithJobs(app, { jobs: [paused] });
  const sel = combo(page, t('afterDone.label'));
  const width = async () => (await sel.boundingBox())!.width;
  const w = await width();
  for (const key of ['afterDone.shutdown', 'afterDone.sleep', 'afterDone.none'] as const) {
    await sel.click();
    await listOf(sel).getByRole('option', { name: t(key) }).click();
    await expect(sel).toHaveText(t(key));
    expect(Math.abs((await width()) - w)).toBeLessThanOrEqual(0.5);
    expect(await sel.locator('.select-value').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  }
});

for (const c of [
  { name: '기본 창', width: 960, height: 700, scale: 'default' },
  { name: '최소 창', width: 720, height: 520, scale: 'default' },
  { name: '최소 창·아주 크게', width: 720, height: 520, scale: 'x-large' },
  { name: '좁은 폭·아주 크게', width: 320, height: 256, scale: 'x-large' },
] as const) {
  test(`자리(${c.name}): 칸이 창 위·아래 어디 있어도 목록이 창 안에 다 보이고 덮이지 않는다`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: c.width, height: c.height });
    await app.open({ settings: { textScale: c.scale, rateWindow: { enabled: true, start: 23 * 60, end: 360, totalRateLimit: null } } } as never);
    await openSettings(app);
    const hour = combo(page, `${t('range.start')} ${t('schedule.hour')}`);
    const total = combo(page, t('settings.totalRate'));
    const ups: boolean[] = [];
    for (const box of [hour, total])
      for (const block of ['start', 'center', 'end'] as const) {
        await box.evaluate((e, b) => e.scrollIntoView({ block: b }), block);
        await box.focus();
        await page.keyboard.press('Enter');
        const r = await expectListInView(box);
        ups.push(r.up);
        // 스물네 칸은 늘 여덟 줄 안에서 스크롤하고, 끝까지 가면 끝이 보인다
        if (box === hour) expect(r.scrolls).toBe(true);
        await page.keyboard.press('Home');
        await expectListInView(box);
        await page.keyboard.press('End');
        await expectListInView(box);
        await page.keyboard.press('Escape');
      }
    expect(new Set(ups).size, '위·아래 두 쪽을 모두 지난다').toBe(2);
  });
}

test('다운로드 창의 예약 시각과 목록 제목 줄: 최소 창에서 목록이 고정 줄에 덮이지 않는다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 520 });
  const r = resolved();
  await app.open({ resolve: { [r.url]: r }, jobs: [paused] });
  await openDownload(app, r.url);
  const when = dialogOf(app).getByRole('combobox', { name: new RegExp(`^${t('download.when')}`) });
  await when.click();
  await expectListInView(when);
  await listOf(when).getByRole('option', { name: t('schedule.confirm') }).click();
  const hour = combo(page, t('schedule.hour'));
  await hour.click();
  await expectListInView(hour);
  // Esc는 목록만 닫고 창은 남는다, 한 번 더면 창이 닫힌다
  await page.keyboard.press('Escape');
  await expect(listOf(hour)).toHaveCount(0);
  await expect(hour).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialogOf(app)).toHaveCount(0);
  await openJobs(app);
  const after = combo(page, t('afterDone.label'));
  await after.scrollIntoViewIfNeeded();
  await after.click();
  await expectListInView(after);
});

test('대화상자 안: 목록이 막 위에 눌리고, Esc 한 번은 목록만 닫는다', async ({ page }) => {
  await page.goto('/gallery.html');
  await page.locator('[data-dialog-trigger="custom"]').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  // 앱에는 아직 대화상자 안의 고르는 칸이 없다(CL-4부터). 갤러리 칸을 옮겨 모달 층(inert)·막 안에서 본다
  await page.evaluate(() => document.querySelector('.dialog-body')!.append(document.querySelector('[data-gallery="select"] .select-wrap')!));
  const box = dialog.getByRole('combobox');
  await box.click();
  await expectListInView(box);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(listOf(box)).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await box.click();
  await listOf(box).getByRole('option').nth(1).click();
  await expect(box).not.toHaveText('첫째 선택지');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('강제 색: 목록 2px 테두리, 가리키는 항목 Highlight 윤곽, 고른 항목 체크, 꺼진 항목 GrayText', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/gallery.html');
  const box = page.locator('[data-gallery="select"]').getByRole('combobox').first();
  await box.click();
  await page.keyboard.press('ArrowDown');
  const got = await listOf(box).evaluate((el) => {
    const probe = document.createElement('i');
    document.body.append(probe);
    const sys = (c: string) => ((probe.style.color = c), getComputedStyle(probe).color);
    const o = [...el.children].map((e) => getComputedStyle(e));
    const check = [...el.querySelectorAll('.icon')].map((e) => getComputedStyle(e).visibility);
    const r = {
      border: getComputedStyle(el).borderTopWidth,
      active: [o[1].outlineWidth, o[1].outlineStyle, o[1].outlineColor === sys('Highlight')],
      other: o[0].outlineStyle,
      off: o[3].color === sys('GrayText'),
      check,
    };
    probe.remove();
    return r;
  });
  expect(got).toEqual({ border: '2px', active: ['2px', 'solid', true], other: 'none', off: true, check: ['visible', 'hidden', 'hidden', 'hidden'] });
});
