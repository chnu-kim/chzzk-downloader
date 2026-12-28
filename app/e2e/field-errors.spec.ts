// 입력 칸 오류 표시(UI 개편 M4b, DC-18). 하네스(e2e-verify)의 상태 구별 점검과 별도로 실제 Chromium 계산값으로 고정한다:
//   T18.5 forced에서 오류 ↔ 보통 뒤집기 때 안쪽 글자 x·y 차 ≤ 0.5px, 오류 테두리 2px·보통 1px·꺼짐 1px GrayText,
//         오류 글 윗변 − 칸 아랫변 ≤ --space-8
//   T18.6 x-home-url-invalid: 주소 칸 포커스·값 전체 선택
//   T18.7 x-resolve-error-auth: 주소 칸 aria-invalid 없음·aria-describedby = 상태 칸
import type { Locator, Page } from '@playwright/test';
import type { AppError, ErrorCode } from '../src/lib/bindings';
import { resolved } from '../src/test/fixtures';
import { t } from './copy';
import { expect, test, type App } from './fixtures';

const SLOT_ID = 'url-status-slot';
const ERR_URL = 'https://chzzk.naver.com/video/5555555';
const appError = (code: ErrorCode): AppError => ({ code, message: `합성 오류 ${code}`, stage: null, resumable: false, payload: null });
const urlField = (p: Page) => p.getByLabel(t('url.label'));

async function load(app: App, url: string) {
  await urlField(app.page).fill(url);
  await app.page.getByRole('button', { name: t('common.load') }).click();
}

/** 테두리를 그리는 상자의 테두리(SecretField는 겉 상자 .field-wrap) */
async function border(el: Locator) {
  return el.evaluate((e) => {
    const cs = getComputedStyle(e.parentElement?.classList.contains('field-wrap') ? e.parentElement : e);
    return { w: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth], color: cs.borderTopColor };
  });
}

/** 시스템 색 이름을 이 페이지에서 계산된 색으로 */
async function systemColor(page: Page, name: string) {
  return page.evaluate((n) => {
    const p = document.createElement('span');
    p.style.color = n;
    document.body.append(p);
    const c = getComputedStyle(p).color;
    p.remove();
    return c;
  }, name);
}

/**
 * aria-invalid를 떼었다 붙이며 안쪽 글자 자리(글자를 품는 입력칸의 내용 상자 왼쪽 변·세로 가운데) 차와 두 상태의 테두리를 잰다.
 * 한 번의 evaluate 안에서 한다(떼는 동안 aria-invalid 선택자로는 요소를 다시 찾지 못한다)
 */
async function flipInvalid(input: Locator) {
  return input.evaluate((el) => {
    const px = (v: string) => parseFloat(v) || 0;
    // 테두리는 칸이나 칸을 품은 상자(비밀 칸, 위 막대의 주소 칸)가 진다
    const box = el.closest('.field-wrap, .topbar .urlbar') ?? el;
    const take = () => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const top = r.top + px(cs.borderTopWidth) + px(cs.paddingTop);
      const bottom = r.bottom - px(cs.borderBottomWidth) - px(cs.paddingBottom);
      const b = getComputedStyle(box);
      return {
        origin: { x: r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft), mid: (top + bottom) / 2 },
        border: { w: [b.borderTopWidth, b.borderRightWidth, b.borderBottomWidth, b.borderLeftWidth], color: b.borderTopColor },
      };
    };
    const bad = take();
    el.removeAttribute('aria-invalid');
    const ok = take();
    el.setAttribute('aria-invalid', 'true');
    return { bad, ok, dx: Math.abs(bad.origin.x - ok.origin.x), dy: Math.abs(bad.origin.mid - ok.origin.mid) };
  });
}

test.describe('T18.5 forced 오류 칸 굵기(갤러리 견본)', () => {
  test('TextField·SecretField·Select: 오류 2px CanvasText, 보통 1px CanvasText, 꺼짐 1px GrayText, 뒤집어도 글자 자리 ±0.5px', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/gallery.html');
    await page.locator('[data-gallery="fields"]').waitFor();
    const canvasText = await systemColor(page, 'CanvasText');
    const grayText = await systemColor(page, 'GrayText');
    expect(canvasText).not.toBe(grayText);

    const fields = page.locator('[data-gallery="fields"]');
    const select = page.locator('[data-gallery="select"]');
    const invalids = [
      fields.locator('input.field[aria-invalid="true"]'),
      fields.locator('.field-wrap > input[aria-invalid="true"]'),
      select.locator('button.select[aria-invalid="true"]'),
    ];
    for (const inv of invalids) {
      await expect(inv).toHaveCount(1);
      const r = await flipInvalid(inv);
      expect(r.bad.border.w).toEqual(['2px', '2px', '2px', '2px']);
      expect(r.bad.border.color).toBe(canvasText);
      expect(r.ok.border.w).toEqual(['1px', '1px', '1px', '1px']);
      expect(r.ok.border.color).toBe(canvasText);
      expect(r.dx).toBeLessThanOrEqual(0.5);
      expect(r.dy).toBeLessThanOrEqual(0.5);
    }
    const disabled = [fields.locator('input.field:disabled'), fields.locator('.field-wrap > input:disabled'), select.locator('button.select:disabled')];
    for (const d of disabled) {
      const b = await border(d.first());
      expect(b.w).toEqual(['1px', '1px', '1px', '1px']);
      expect(b.color).toBe(grayText);
    }
  });

  test('포커스된 오류 칸: 2px 테두리와 2px offset 포커스 링이 둘 다 있다(링을 outline으로, 오류는 테두리로)', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/gallery.html');
    const inv = page.locator('[data-gallery="fields"] .field-wrap > input[aria-invalid="true"]');
    await inv.focus();
    await page.keyboard.press('End');
    const wrap = page.locator('[data-gallery="fields"] .field-wrap:has(> input[aria-invalid="true"])');
    const s = await wrap.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bw: cs.borderTopWidth, ow: cs.outlineWidth, os: cs.outlineStyle, off: cs.outlineOffset };
    });
    expect(s).toEqual({ bw: '2px', ow: '2px', os: 'solid', off: '2px' });
  });
});

test.describe('T18.5 앱 화면(forced): 뒤집기 글자 자리·오류 글 간격', () => {
  test('주소 칸 invalidUrl: 글자 자리 ±0.5px, 오류 글 윗변 − 칸 아랫변 ≤ --space-8', async ({ app }) => {
    await app.page.emulateMedia({ forcedColors: 'active' });
    await app.open({});
    await load(app, '주소 아님');
    const input = urlField(app.page);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    const r = await flipInvalid(input);
    expect(r.bad.border.w).toEqual(['2px', '2px', '2px', '2px']);
    expect(r.dx).toBeLessThanOrEqual(0.5);
    expect(r.dy).toBeLessThanOrEqual(0.5);
    const gap = await app.page.evaluate((id) => {
      const field = document.getElementById('url-input')!.closest('.urlbar')!.getBoundingClientRect();
      // 오류 글은 칸 바로 아래 뜬 면이 품는다: 면의 윗변까지다
      const slot = document.getElementById(id)!;
      if (!slot.querySelector('.notice')) throw new Error('오류 글이 없다');
      const notice = slot.getBoundingClientRect();
      const space8 = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-8'));
      return { gap: notice.top - field.bottom, space8 };
    }, SLOT_ID);
    expect(gap.space8).toBe(8);
    expect(gap.gap).toBeGreaterThanOrEqual(0);
    expect(gap.gap).toBeLessThanOrEqual(gap.space8);
  });

  test('쿠키 칸 둘 다 필요: SecretField 글자 자리 ±0.5px·2px', async ({ app }) => {
    await app.page.emulateMedia({ forcedColors: 'active' });
    await app.open({});
    await app.page.getByRole('button', { name: t('header.settings'), exact: true }).click();
    await app.page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
    await app.page.getByLabel('NID_AUT', { exact: true }).fill('합성값');
    await app.page.getByRole('button', { name: t('common.save'), exact: true }).last().click();
    const input = app.page.getByLabel('NID_SES', { exact: true });
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAttribute('aria-required', 'true');
    const r = await flipInvalid(input);
    expect(r.bad.border.w).toEqual(['2px', '2px', '2px', '2px']);
    expect(r.dx).toBeLessThanOrEqual(0.5);
    expect(r.dy).toBeLessThanOrEqual(0.5);
  });

  test('구간 칸 형식 오류: 틀린 칸만 2px, 글자 자리 ±0.5px', async ({ app }) => {
    const R = resolved();
    await app.page.emulateMedia({ forcedColors: 'active' });
    await app.open({ resolve: { [R.url]: R } });
    await load(app, R.url);
    await app.page.getByRole('button', { name: t('range.edit.label') }).click();
    const dialog = app.page.getByRole('dialog', { name: t('rangeEditor.title') });
    await dialog.waitFor();
    const start = dialog.getByRole('textbox', { name: t('range.start') });
    await start.fill('열시');
    await dialog.getByRole('button', { name: new RegExp(t('rangeEditor.apply.label')) }).click();
    await expect(start).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('textbox', { name: t('range.end') })).not.toHaveAttribute('aria-invalid');
    const r = await flipInvalid(start);
    expect(r.bad.border.w).toEqual(['2px', '2px', '2px', '2px']);
    expect(r.dx).toBeLessThanOrEqual(0.5);
    expect(r.dy).toBeLessThanOrEqual(0.5);
    // 오류 동안 띠 없음·도움말 남음(DC-18 ④)
    await expect(dialog.locator('.band')).toHaveCount(0);
    await expect(dialog.getByText(t('range.help.unknown'))).toBeVisible();
  });
});

test('T18.6 x-home-url-invalid: 주소 칸에 포커스가 가고 값 전체가 골라진다', async ({ app }) => {
  await app.open({});
  await load(app, '주소 아님');
  const input = urlField(app.page);
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toBeFocused();
  const sel = await input.evaluate((el) => {
    const i = el as HTMLInputElement;
    return [i.selectionStart, i.selectionEnd, i.value.length];
  });
  expect(sel).toEqual([0, '주소 아님'.length, '주소 아님'.length]);
  await expect(input).toHaveAttribute('aria-describedby', SLOT_ID);
});

test('T18.7 x-resolve-error-auth: 주소 칸 aria-invalid 없음·aria-describedby = 상태 칸·값과 포커스 그대로', async ({ app }) => {
  await app.open({ resolve: { [ERR_URL]: { error: appError('authRequired') } }, settings: { useNaverCookies: false, naverCookiesSaved: false } });
  await load(app, ERR_URL);
  const slot = app.page.locator(`#${SLOT_ID}`);
  await expect(slot.locator('.notice')).toBeVisible();
  const input = urlField(app.page);
  await expect(input).not.toHaveAttribute('aria-invalid');
  await expect(input).toHaveAttribute('aria-describedby', SLOT_ID);
  await expect(input).toHaveValue(ERR_URL);
  await expect(input).not.toBeFocused();
  // 상태 칸은 주소 칸 바로 아래 한 자리(DC-29)다: 오류 알림을 품는다
  await expect(slot.getByRole('alert').or(slot.getByRole('status')).first()).toBeVisible();
});

/** 칸(들)의 아랫변 중 가장 아래 → 오류 글(Notice) 윗변. 칸 둘이 한 행이면 행 아래에서 잰다(사양 모순 절 1) */
async function gapBelow(fields: Locator[], notice: Locator) {
  const bottoms = await Promise.all(fields.map((f) => f.evaluate((e) => (e.parentElement?.classList.contains('field-wrap') ? e.parentElement : e).getBoundingClientRect().bottom)));
  const top = await notice.evaluate((e) => e.getBoundingClientRect().top);
  const space8 = await notice.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-8')));
  return { gap: top - Math.max(...bottoms), space8 };
}

test.describe('T18.5 오류 글 간격: 칸 아랫변 → 오류 글 윗변 ≤ --space-8(M4b 리뷰 D3)', () => {
  test('쿠키 칸 둘 다 필요: NID_SES 칸 아래 오류 글', async ({ app }) => {
    await app.open({});
    await app.page.getByRole('button', { name: t('header.settings'), exact: true }).click();
    await app.page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
    await app.page.getByLabel('NID_AUT', { exact: true }).fill('합성값');
    await app.page.getByRole('button', { name: t('common.save'), exact: true }).last().click();
    const notice = app.page.locator('#cookie-missing');
    await expect(notice).toBeVisible();
    const g = await gapBelow([app.page.getByLabel('NID_SES', { exact: true })], notice);
    expect(g.space8).toBe(8);
    expect(g.gap).toBeGreaterThanOrEqual(0);
    expect(g.gap).toBeLessThanOrEqual(g.space8);
  });

  test('파일 이름 규칙: 칸 아래 오류 글', async ({ app }) => {
    await app.open({});
    await app.page.getByRole('button', { name: t('header.settings'), exact: true }).click();
    const field = app.page.getByRole('textbox', { name: t('settings.fileNameTemplate') });
    await field.fill('{foo}');
    await app.page.getByRole('button', { name: t('common.save'), exact: true }).first().click();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    // 오류 글 = 칸의 aria-describedby 첫 id(알림 상자 .notice의 윗변에서 잰다. role=alert는 안쪽 글 상자라 패딩만큼 아래다)
    const errorId = (await field.getAttribute('aria-describedby'))!.split(' ')[0];
    const notice = app.page.locator(`[id="${errorId}"]`);
    await expect(notice).toHaveClass(/(^|\s)notice(\s|$)/);
    await expect(notice).toContainText(t('settings.fileNameTemplate.error.unknown', { token: '{foo}' }));
    // 값이 저장값과 달라 칸 아래에 '저장 안 됨' 줄이 먼저 온다(DC-48 ⑧: 예시 줄 다음·Notice 앞, app.md 구현 중 변경 202 ⑨).
    // 오류 글은 그 줄 바로 아래 ≤ --space-8이다
    const unsaved = app.page.locator('[data-template-row] [data-unsaved]');
    await expect(unsaved).toBeVisible();
    const g = await gapBelow([field, unsaved], notice);
    expect(g.gap).toBeGreaterThanOrEqual(0);
    expect(g.gap).toBeLessThanOrEqual(g.space8);
  });

  test('구간 칸: 칸 행 아래 오류 글', async ({ app }) => {
    const R = resolved();
    await app.open({ resolve: { [R.url]: R } });
    await load(app, R.url);
    await app.page.getByRole('button', { name: t('range.edit.label') }).click();
    const dialog = app.page.getByRole('dialog', { name: t('rangeEditor.title') });
    await dialog.waitFor();
    const start = dialog.getByRole('textbox', { name: t('range.start') });
    const end = dialog.getByRole('textbox', { name: t('range.end') });
    await start.fill('열시');
    await dialog.getByRole('button', { name: new RegExp(t('rangeEditor.apply.label')) }).click();
    await expect(start).toHaveAttribute('aria-invalid', 'true');
    const g = await gapBelow([start, end], dialog.locator('.range-error .notice'));
    // 구간 오류는 칸 아래 오류 글이 아니라 알림 상자라 카드 알림과 같은 위 간격 --space-12다(decisions 개정 22 visual-4가 이 칸의 ≤ --space-8을 대신한다)
    const space12 = await app.page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-12')));
    expect(space12).toBe(12);
    expect(Math.abs(g.gap - space12)).toBeLessThanOrEqual(0.5);
  });
});
