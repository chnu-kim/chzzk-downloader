// 폼 행·선택 컨트롤 배치(UI 개편 M4, DC-21). 하네스(e2e-verify)의 탐침 기준을 웹 E2E로도 고정한다:
//   T21.4 720×520@1 다운로드 창(빠른 다시보기·일반 VOD): [다운로드]가 스크롤 없이 보이고 첫 설정 줄 윗변이 뷰포트 안, 라벨은 왼쪽·값은 오른쪽 끝
//   T21.5 같은 묶음 Select 폭 차·왼쪽 변 차 ≤ 1px(설정 받기 절의 고르는 칸 넷)
//   T21.6 Windows 켬↔끔 전후 스위치 왼쪽 x ±1px(상태 글자 칸 폭 = 두 낱말 중 넓은 쪽)
import type { AuthStatusDto } from '../src/lib/bindings';
import { resolved, vodResolved } from '../src/test/fixtures';
import { installHook } from '../e2e-verify/ipc-hook';
import { LOADER_DELAY_MS, t } from './copy';
import { expect, openDownload, test } from './fixtures';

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

// 영상 종류(M4 리뷰 D2): 빠른 다시보기와 일반 VOD. 설정 줄(components.md §2.49)은 라벨이 왼쪽, 값이 오른쪽 끝인 한 줄이다
for (const [kind, r] of [['빠른 다시보기', resolved()], ['일반 VOD', vodResolved()]] as const) {
  test(`T21.4: 720×520 ${kind} 다운로드 창에서 [다운로드]가 스크롤 없이 보이고 첫 설정 줄 윗변이 화면 안, 줄마다 라벨 왼쪽 변과 값 오른쪽 변이 같다`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 720, height: 520 });
    await app.open({ resolve: { [r.url]: r } });
    const dialog = await openDownload(app, r.url);
    // 스크롤 없이: 연 그대로의 화면에서 [다운로드] 상자가 뷰포트 안에 다 들어온다
    const sb = (await dialog.getByRole('button', { name: t('card.download'), exact: true }).boundingBox())!;
    expect(sb.y).toBeGreaterThanOrEqual(0);
    expect(sb.y + sb.height).toBeLessThanOrEqual(520);
    const rows = await dialog.locator('.setting').evaluateAll((els) =>
      els.map((el) => {
        const box = el.getBoundingClientRect();
        const lab = el.querySelector('.select-row-label, .rowbutton-label')!.getBoundingClientRect();
        const ends = [...el.querySelectorAll('svg')].map((x) => x.getBoundingClientRect().right);
        return { top: box.top, bottom: box.bottom, labelLeft: lab.left - box.left, labelMid: (lab.top + lab.bottom) / 2, end: box.right - Math.max(...ends), mid: (box.top + box.bottom) / 2 };
      }),
    );
    expect(rows.length).toBe(4);
    expect(rows[0].top).toBeGreaterThanOrEqual(0);
    expect(rows[0].top).toBeLessThan(520);
    for (const row of rows) {
      expect(Math.abs(row.labelLeft - rows[0].labelLeft), '라벨 왼쪽 변').toBeLessThanOrEqual(1);
      expect(Math.abs(row.end - rows[0].end), '값 오른쪽 변').toBeLessThanOrEqual(1);
      expect(Math.abs(row.labelMid - row.mid), '라벨이 줄 가운데').toBeLessThanOrEqual(1);
    }
  });
}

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
