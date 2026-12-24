// 폼 행·선택 컨트롤 배치(UI 개편 M4, DC-21). 하네스(e2e-verify)의 탐침 기준을 웹 E2E로도 고정한다:
//   T21.4 720×520@1 받기 카드(빠른 다시보기·일반 VOD 미리보기 접음): [받기]가 스크롤 없이 보이고 첫 FieldRow 윗변이 뷰포트 안, 라벨은 컨트롤 위
//   T21.5 같은 묶음 Select 폭 차·왼쪽 변 차 ≤ 1px(설정 받기 절의 고르는 칸 넷)
//   T21.6 Windows 켬↔끔 전후 스위치 왼쪽 x ±1px(상태 글자 칸 폭 = 두 낱말 중 넓은 쪽)
import type { AuthStatusDto } from '../src/lib/bindings';
import { resolved, vodResolved } from '../src/test/fixtures';
import { installHook } from '../e2e-verify/ipc-hook';
import { LOADER_DELAY_MS, t } from './copy';
import type { Locator } from '@playwright/test';
import { expect, test, type App } from './fixtures';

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

// 카드 종류(M4 리뷰 D2): 빠른 다시보기(구간 줄 하나)와 일반 VOD(미리보기 섹션). 일반 VOD는 미리보기를 접은 상태로 잰다.
// 미리보기를 펼친 채(처음 값)의 상자 높이는 DC-37(M7, 720×520에서 ⌊520 × 0.3⌋ = 156)이 정하고 그 기준(T37.3~T37.5)이 그때 본다.
// 지금(M4)의 펼친 상자는 열 폭 16:9라 첫 폼 행이 화면 밖이다: 펼친 카드에서는 [받기]가 화면 안인지만 본다
async function loadCard(app: App, r: ReturnType<typeof resolved>) {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 520 });
  await app.open({ resolve: { [r.url]: r } });
  await page.getByLabel(t('url.label')).fill(r.url);
  await page.getByRole('button', { name: t('common.load') }).click();
  const card = page.getByRole('region', { name: r.meta.title });
  await expect(card).toBeVisible();
  return card;
}

async function expectSubmitInView(app: App, card: Locator) {
  const submit = card.getByRole('button', { name: t('card.download'), exact: true });
  await expect(submit).toBeVisible();
  const vp = app.page.viewportSize()!;
  const sb = (await submit.boundingBox())!;
  expect(sb.y).toBeGreaterThanOrEqual(0);
  expect(sb.y + sb.height).toBeLessThanOrEqual(vp.height);
}

async function expectFirstRowInViewAndLabelsAbove(app: App, card: Locator) {
  const vp = app.page.viewportSize()!;
  const rows = card.locator('.fieldrow');
  expect(await rows.count()).toBeGreaterThan(0);
  const first = (await rows.first().boundingBox())!;
  expect(first.y).toBeGreaterThanOrEqual(0);
  expect(first.y).toBeLessThan(vp.height);
  // 모든 폼 행: 라벨 아랫변 ≤ 값 칸 윗변, 왼쪽 변 같음(DC-21 21-1)
  for (const row of await rows.all()) {
    const lab = (await row.locator(':scope > .fieldrow-label').boundingBox())!;
    const val = (await row.locator(':scope > .fieldrow-value').boundingBox())!;
    expect(lab.y + lab.height).toBeLessThanOrEqual(val.y + 1);
    expect(Math.abs(lab.x - val.x)).toBeLessThanOrEqual(1);
  }
}

test('T21.4: 720×520 빠른 다시보기 카드에서 [받기]가 스크롤 없이 보이고 첫 폼 행 윗변이 화면 안, 라벨은 컨트롤 위', async ({ app }) => {
  const card = await loadCard(app, resolved());
  // 스크롤 없이: 불러온 그대로의 화면에서 [받기] 상자가 뷰포트 안에 다 들어온다
  await expectSubmitInView(app, card);
  await expectFirstRowInViewAndLabelsAbove(app, card);
});

test('T21.4: 720×520 일반 VOD 카드(미리보기 접음)에서 [받기]가 스크롤 없이 보이고 첫 폼 행 윗변이 화면 안, 라벨은 컨트롤 위', async ({ app }) => {
  const card = await loadCard(app, vodResolved());
  // 미리보기를 펼친 처음 상태에서도 [받기]는 화면 안이다(바닥 고정 줄)
  await expectSubmitInView(app, card);
  await card.getByText(t('watch.toggle'), { exact: true }).click();
  await expect(card.locator('.watch details')).not.toHaveAttribute('open', '');
  await expectSubmitInView(app, card);
  await expectFirstRowInViewAndLabelsAbove(app, card);
});

for (const vp of [
  { width: 1366, height: 768 },
  { width: 720, height: 520 },
]) {
  test(`T21.5: 설정 받기 절의 고르는 칸 넷은 폭·왼쪽 변이 같다(${vp.width})`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize(vp);
    await app.open({ auth: signedIn });
    await page.getByRole('button', { name: t('header.settings') }).click();
    const names = [t('settings.parallel'), t('settings.segments'), t('settings.totalRate'), t('settings.jobRate')];
    const boxes = async () => Promise.all(names.map(async (n) => (await page.getByRole('combobox', { name: n }).boundingBox())!));
    await expect.poll(async () => {
      const b = await boxes();
      return Math.max(...b.map((x) => x.width)) - Math.min(...b.map((x) => x.width));
    }).toBeLessThanOrEqual(1);
    const b = await boxes();
    expect(Math.max(...b.map((x) => x.x)) - Math.min(...b.map((x) => x.x))).toBeLessThanOrEqual(1);
    // ▾는 상자 안(DC-21 21-4)
    for (const n of names) {
      const sel = page.getByRole('combobox', { name: n });
      const sb = (await sel.boundingBox())!;
      const ib = (await sel.locator('xpath=following-sibling::*[1]').boundingBox())!;
      expect(ib.x).toBeGreaterThanOrEqual(sb.x - 1);
      expect(ib.x + ib.width).toBeLessThanOrEqual(sb.x + sb.width + 1);
    }
  });
}

// M4 리뷰 D4(T24.2 보강): 불러오는 중 고르는 칸 자리 표시는 불러온 고르는 칸과 왼쪽 변·폭·높이가 같다(하네스 load-shift는 높이·윗변만 본다).
// forced에서 .skeleton 테두리가 0이 되어도 폭이 같아야 한다
for (const forced of [false, true]) {
  test(`T24.2: 고르는 칸 자리 표시와 불러온 칸의 왼쪽 변·폭 차 ≤ 1px(${forced ? 'forced' : '기본'})`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.emulateMedia({ forcedColors: forced ? 'active' : 'none' });
    await installHook(page, { hold: ['get_settings'] });
    await app.open({ auth: signedIn, platform: 'windows' });
    await page.getByRole('button', { name: t('header.settings') }).click();
    const rects = (sel: string) =>
      page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.left, w: r.width, h: r.height })), sel);
    await expect(page.locator('.skeleton-select')).toHaveCount(4, { timeout: LOADER_DELAY_MS + 5_000 });
    const pending = await rects('.skeleton-select');
    await page.evaluate(() => (window as unknown as { __cap: { release: (c: string) => void } }).__cap.release('get_settings'));
    await expect(page.getByRole('combobox', { name: t('settings.parallel') })).toBeVisible();
    await expect(page.locator('.skeleton-select')).toHaveCount(0);
    // 같은 묶음 폭을 맞춘 뒤(selectGroup은 다음 프레임에 잰다)
    await expect.poll(async () => new Set((await rects('.row-control > .select-wrap')).map((r) => Math.round(r.w))).size).toBe(1);
    const loaded = (await rects('.row-control > .select-wrap')).slice(0, 4);
    expect(loaded).toHaveLength(4);
    for (const [i, r] of loaded.entries()) {
      expect(Math.abs(r.x - pending[i].x)).toBeLessThanOrEqual(1);
      expect(Math.abs(r.w - pending[i].w)).toBeLessThanOrEqual(1);
      expect(Math.abs(r.h - pending[i].h)).toBeLessThanOrEqual(2);
    }
  });
}

test('T21.6: Windows 스위치는 왼쪽에 켬/끔 글자가 있고 켬↔끔에도 스위치 x가 그대로다. macOS에는 글자가 없다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, platform: 'windows' });
  await page.getByRole('button', { name: t('header.settings') }).click();
  const sw = page.getByRole('switch', { name: t('settings.autoResume') });
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  const field = sw.locator('xpath=..');
  await expect(field.locator('.switch-state')).toHaveAttribute('aria-hidden', 'true');
  const x0 = (await sw.boundingBox())!.x;
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  const x1 = (await sw.boundingBox())!.x;
  expect(Math.abs(x1 - x0)).toBeLessThanOrEqual(1);
  // 상태 글자는 스위치 왼쪽
  const st = (await field.locator('.switch-state').boundingBox())!;
  expect(st.x + st.width).toBeLessThanOrEqual(x1 + 1);
  await app.axe('설정(Windows 스위치 상태 글자)');
});

test('T21.6: macOS 스위치에는 상태 글자가 없고 접근 이름은 같다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, platform: 'macos' });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await expect(page.getByRole('switch', { name: t('settings.autoResume') })).toBeVisible();
  await expect(page.locator('.switch-state')).toHaveCount(0);
});
