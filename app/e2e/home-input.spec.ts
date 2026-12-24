// 홈 입력 영역(UI 개편 M6, DC-29·DC-30·DC-31). 하네스(e2e-verify)의 탐침 기준을 웹 E2E로도 고정한다:
//   T29.1 상태 칸 아래 첫 요소가 불러오기 시작 전후로 ±1px(빈 홈·최근 목록 있는 홈, 조건 넷)
//   T29.2 300ms 뒤 [취소]의 폭 = [불러오기]의 폭(실제 상자), 같은 요소
//   T29.4 카드가 열리면 상태 칸 높이 0(DOM에 없음)
//   T30.3 기본 배율 최근 제목 ≤ 2줄·잘렸을 때만 title, 크게·아주 크게 줄 제한 없음·title 없음
//   T30.4 "(1부)·(2부)"가 720×520 네 조건 + 1366 크게·아주 크게에서 보인다
//   T30.5 불러오는 중 최근 목록 섹션 높이·자리 불변, ready에서 DOM 없음
//   T31.1 띠는 주소 칸 아래·최근 목록 위
//   T31.2 [다시 열기] 누름 → 창 포커스 → 뗌: 불러온 주소 = 둘째 행, 띠는 누름 동안 들어오지 않는다
//   T31.3 띠가 떠도 자동 요청 0
import type { Page } from '@playwright/test';
import type { RecentVodDto } from '../src/lib/bindings';
import { resolved } from '../src/test/fixtures';
import { SAME_PREFIX_TITLES } from '../src/test/jobFixtures';
import { LOADER_DELAY_MS, t } from './copy';
import { expect, test, type App } from './fixtures';

const RECENT: RecentVodDto[] = [
  { url: 'https://chzzk.naver.com/video/1111111', title: SAME_PREFIX_TITLES[0], kind: 'rewind', date: '2026-10-03 21:00:00' },
  { url: 'https://chzzk.naver.com/video/2222222', title: SAME_PREFIX_TITLES[1], kind: 'vod', date: '2026-10-02 20:00:00' },
  { url: 'https://chzzk.naver.com/clips/3333333', title: '짧은 클립', kind: 'clip', date: null },
];
const SLOW = 'https://chzzk.naver.com/video/7777777';
const CLIP = 'https://chzzk.naver.com/video/9999999';
const R = resolved();

const loadBtn = (p: Page) => p.getByRole('button', { name: t('common.load') });
const cancelBtn = (p: Page) => p.getByRole('button', { name: t('common.cancel') });
const band = (p: Page) => p.getByRole('group', { name: t('url.clipboard.title') });
const statusRegion = (p: Page) => p.locator('#url-status');

async function startSlow(app: App) {
  await app.page.getByLabel(t('url.label')).fill(SLOW);
  await loadBtn(app.page).click();
  await expect(statusRegion(app.page)).toHaveText(t('resolve.loading'), { timeout: LOADER_DELAY_MS + 5_000 });
}

/** 상태 칸 다음에 오는 첫 보이는 요소(칸 밖)의 윗변. 같은 요소를 두 번 재도록 표시를 남긴다 */
async function nextTop(page: Page): Promise<number> {
  return page.evaluate(() => {
    let el = document.querySelector('[data-t-next]') as HTMLElement | null;
    if (!el) {
      const slot = document.querySelector('#url-status')!.parentElement!;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
      walker.currentNode = slot;
      let n: Node | null;
      while ((n = walker.nextNode())) {
        const e = n as HTMLElement;
        if (slot.contains(e)) continue;
        const r = e.getBoundingClientRect();
        if (r.height > 0 && r.width > 0) {
          el = e;
          break;
        }
      }
      el!.setAttribute('data-t-next', '');
    }
    return el!.getBoundingClientRect().top + (document.scrollingElement?.scrollTop ?? 0);
  });
}

const CONDS = [
  { name: '1366 기본', vp: { width: 1366, height: 768 }, textScale: 'default' as const },
  { name: '720×520', vp: { width: 720, height: 520 }, textScale: 'default' as const },
  { name: '1366 아주 크게', vp: { width: 1366, height: 768 }, textScale: 'x-large' as const },
  { name: '320 아주 크게', vp: { width: 320, height: 640 }, textScale: 'x-large' as const },
];

for (const c of CONDS) {
  for (const withRecent of [false, true]) {
    test(`T29.1 상태 칸 아래 밀림 0: ${c.name}${withRecent ? ' + 최근 목록' : ''}`, async ({ app }) => {
      await app.page.setViewportSize(c.vp);
      await app.open({ resolveHold: [SLOW], settings: { textScale: c.textScale, ...(withRecent ? { recentVods: RECENT } : {}) } });
      await expect(statusRegion(app.page)).toBeAttached();
      if (withRecent) await app.page.getByRole('heading', { name: t('recent.title') }).waitFor();
      const before = await nextTop(app.page);
      const slotH = await statusRegion(app.page).evaluate((e) => e.parentElement!.getBoundingClientRect().height);
      await startSlow(app);
      expect(Math.abs((await nextTop(app.page)) - before)).toBeLessThanOrEqual(1);
      expect(Math.abs((await statusRegion(app.page).evaluate((e) => e.parentElement!.getBoundingClientRect().height)) - slotH)).toBeLessThanOrEqual(1);
    });
  }
}

test('T29.2 [취소]는 [불러오기]와 같은 요소·같은 폭, 누르면 취소. T29.4 카드가 열리면 상태 칸 없음', async ({ app }) => {
  await app.open({ resolveHold: [SLOW], resolve: { [R.url]: R } });
  const load = loadBtn(app.page);
  const w0 = (await load.boundingBox())!.width;
  await load.evaluate((e) => e.setAttribute('data-t-btn', ''));
  await startSlow(app);
  const cancel = cancelBtn(app.page);
  await expect(cancel).toHaveAttribute('data-t-btn', '');
  expect(Math.abs((await cancel.boundingBox())!.width - w0)).toBeLessThanOrEqual(0.5);
  // 주소 칸 Enter: 아무 일 없음(요청 0·취소 0)
  await app.page.getByLabel(t('url.label')).press('Enter');
  await expect(cancel).toBeVisible();
  expect((await app.cmds()).filter((x) => x === 'resolve')).toHaveLength(1);
  await cancel.click();
  await expect(loadBtn(app.page)).toHaveAttribute('data-t-btn', '');
  await expect(statusRegion(app.page)).toBeEmpty();

  await app.page.getByLabel(t('url.label')).fill(R.url);
  await loadBtn(app.page).click();
  await expect(app.page.getByRole('region', { name: R.meta.title })).toBeVisible();
  await expect(statusRegion(app.page)).toHaveCount(0);
  await expect(app.page.locator('section.recent')).toHaveCount(0);
});

// M6 리뷰 D1: [취소]를 누른 채 응답이 오면 같은 단추가 [불러오기]로 돌아온다. 그 뗌의 click이 폼을 제출해
// 방금 열린 카드를 닫고 같은 주소를 다시 불러오면 안 된다(실제 브라우저의 submit 단추 활성화 동작으로 확인)
test('[취소] 누름 도중 응답이 와도 뗌이 다시 불러오지 않는다', async ({ app }) => {
  await app.open({ resolveHold: [SLOW], resolve: { [SLOW]: R } });
  await startSlow(app);
  const box = (await cancelBtn(app.page).boundingBox())!;
  await app.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await app.page.mouse.down();
  await app.ctl((c, url) => c.releaseHold(url), SLOW);
  const card = app.page.getByRole('region', { name: R.meta.title });
  await expect(card).toBeVisible();
  await expect(loadBtn(app.page)).toHaveAttribute('type', 'submit');
  await app.page.mouse.up();
  await app.page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0))));
  await expect(card).toBeVisible();
  expect((await app.cmds()).filter((x) => x === 'resolve')).toHaveLength(1);
});

test('T30.5 불러오는 중 최근 목록 섹션 높이·자리 불변, [다시 열기] aria-disabled, ready면 없음', async ({ app }) => {
  await app.page.setViewportSize({ width: 720, height: 520 });
  await app.open({ resolveHold: [SLOW], resolve: { [RECENT[2].url]: R }, settings: { recentVods: RECENT } });
  const sec = app.page.locator('section.recent');
  const b0 = (await sec.boundingBox())!;
  await startSlow(app);
  const b1 = (await sec.boundingBox())!;
  expect(Math.abs(b1.y - b0.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(b1.height - b0.height)).toBeLessThanOrEqual(1);
  for (const b of await sec.getByRole('button').all()) await expect(b).toHaveAttribute('aria-disabled', 'true');
  await cancelBtn(app.page).click();
  await sec.getByRole('button', { name: t('a11y.reopen', { title: '짧은 클립' }) }).click();
  await expect(app.page.getByRole('region', { name: R.meta.title })).toBeVisible();
  await expect(sec).toHaveCount(0);
});

async function titleInfo(page: Page) {
  return page.locator('.recent-title').evaluateAll((els) =>
    els.map((e) => {
      e.dispatchEvent(new PointerEvent('pointerenter'));
      const lh = parseFloat(getComputedStyle(e).lineHeight);
      const r = document.createRange();
      r.selectNodeContents(e);
      const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
      // 끝 "(n부)"가 요소의 보이는 상자 안에 그려졌는가
      const txt = e.firstChild as Text;
      const i = txt.data.lastIndexOf('(');
      const tail = document.createRange();
      tail.setStart(txt, Math.max(0, i));
      tail.setEnd(txt, txt.data.length);
      const box = e.getBoundingClientRect();
      const tr = [...tail.getClientRects()].at(-1)!;
      const tailShown = tr.bottom <= box.bottom + 1 && tr.right <= box.right + 1;
      return { lines: Math.round(box.height / lh), rangeLines: lines, title: e.getAttribute('title'), clipped: e.scrollHeight > e.clientHeight + 1, tailShown, text: txt.data };
    }),
  );
}

for (const c of [
  { name: '720×520 라이트 1배', vp: { width: 720, height: 520 }, scheme: 'light' as const, dpr: 1 },
  { name: '720×520 다크 1배', vp: { width: 720, height: 520 }, scheme: 'dark' as const, dpr: 1 },
  { name: '720×520 라이트 1.5배', vp: { width: 720, height: 520 }, scheme: 'light' as const, dpr: 1.5 },
  { name: '720×520 다크 1.5배', vp: { width: 720, height: 520 }, scheme: 'dark' as const, dpr: 1.5 },
]) {
  test.describe(() => {
    test.use({ deviceScaleFactor: c.dpr, colorScheme: c.scheme });
    test(`T30.3·T30.4 기본 배율 최근 제목: ${c.name}`, async ({ app }) => {
      await app.page.setViewportSize(c.vp);
      await app.open({ settings: { recentVods: RECENT } });
      const info = await titleInfo(app.page);
      for (const x of info) {
        expect(x.lines).toBeLessThanOrEqual(2);
        // title은 잘렸을 때만, 그때는 전체 제목
        expect(x.title).toBe(x.clipped ? x.text : null);
      }
      // "(1부)·(2부)"가 보인다
      expect(info[0].tailShown).toBe(true);
      expect(info[1].tailShown).toBe(true);
    });
  });
}

for (const scale of ['large', 'x-large'] as const) {
  test(`T30.3·T30.4 ${scale}: 최근 제목 줄 제한 없음·title 없음, (1부)·(2부) 보임`, async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await app.open({ settings: { recentVods: RECENT, textScale: scale } });
    const info = await titleInfo(app.page);
    for (const x of info) {
      expect(x.clipped).toBe(false);
      expect(x.title).toBeNull();
    }
    expect(info[0].tailShown && info[1].tailShown).toBe(true);
  });
}

test('T30.3 좁은 창에서 셋째 줄로 넘치는 제목은 두 줄 + 말줄임 + 전체 제목 title', async ({ app }) => {
  await app.page.setViewportSize({ width: 320, height: 640 });
  await app.open({ settings: { recentVods: RECENT } });
  const info = await titleInfo(app.page);
  expect(info[0].lines).toBe(2);
  expect(info[0].clipped).toBe(true);
  expect(info[0].title).toBe(SAME_PREFIX_TITLES[0]);
});

test('T31.1·T31.3 띠는 주소 칸 아래·최근 목록 위, 자동 요청 0', async ({ app }) => {
  await app.open({ settings: { recentVods: RECENT }, clipboardLink: CLIP });
  await expect(band(app.page)).toBeVisible();
  const input = (await app.page.getByLabel(t('url.label')).boundingBox())!;
  const b = (await band(app.page).boundingBox())!;
  const list = (await app.page.locator('section.recent').boundingBox())!;
  expect(b.y).toBeGreaterThan(input.y + input.height);
  expect(b.y + b.height).toBeLessThanOrEqual(list.y);
  expect(await app.cmds()).not.toContain('resolve');
  // 포커스를 뺏지 않는다
  await expect(band(app.page).getByRole('button').first()).not.toBeFocused();
});

test('T31.2 [다시 열기] 누름 → 창 포커스 → 뗌: 둘째 행을 불러오고 띠는 누름 동안 들어오지 않는다', async ({ app }) => {
  const { page } = app;
  await app.open({ resolveHold: [RECENT[1].url], settings: { recentVods: RECENT } });
  await page.getByRole('heading', { name: t('recent.title') }).waitFor();
  await app.ctl((c, l) => c.setClipboardLink(l), CLIP);
  // 띠가 한 번이라도 붙으면 그 시각(누름 중인지)을 남긴다
  await page.evaluate(() => {
    const w = window as unknown as { __bandAt: string[]; __pressing: boolean };
    w.__bandAt = [];
    w.__pressing = false;
    window.addEventListener('pointerdown', () => (w.__pressing = true), true);
    window.addEventListener('pointerup', () => (w.__pressing = false), true);
    new MutationObserver(() => {
      if (document.querySelector('[role="group"] .notice') && !w.__bandAt.length) w.__bandAt.push(w.__pressing ? 'pressing' : 'after');
    }).observe(document.body, { childList: true, subtree: true });
  });
  const second = page.getByRole('button', { name: t('a11y.reopen', { title: RECENT[1].title! }) });
  const box = (await second.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const asked = (await app.cmds()).filter((x) => x === 'clipboard_link').length;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(async () => (await app.cmds()).filter((x) => x === 'clipboard_link').length).toBe(asked + 1);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  await expect(band(page)).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(async () => (await app.args('resolve')).at(-1)).toEqual({ url: RECENT[1].url });
  expect(await page.evaluate(() => (window as unknown as { __bandAt: string[] }).__bandAt)).not.toContain('pressing');
});

test('T31.2 단추 밖 누름이면 뗀 뒤에 띠가 들어온다', async ({ app }) => {
  const { page } = app;
  await app.open({ settings: { recentVods: RECENT } });
  const heading = page.getByRole('heading', { name: t('recent.title') });
  await heading.waitFor();
  await app.ctl((c, l) => c.setClipboardLink(l), CLIP);
  const box = (await heading.boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await page.mouse.down();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(async () => (await app.cmds()).filter((x) => x === 'clipboard_link').length).toBe(2);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  await expect(band(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(band(page)).toBeVisible();
  expect(await app.cmds()).not.toContain('resolve');
});

test('최근 영상 [×]: 바로 숨고 되돌리기 토스트, [되돌리기]면 돌아오고, 다 지우면 절이 사라지고 포커스는 주소 칸(app.md 구현 중 변경 963)', async ({ app }) => {
  await app.open({ settings: { recentVods: RECENT.slice(0, 2) } });
  const sec = app.page.locator('section.recent');
  const x0 = sec.getByRole('button', { name: t('a11y.removeRecent', { title: RECENT[0].title }) });
  await x0.focus();
  await app.page.keyboard.press('Enter');
  await expect(sec.getByRole('listitem')).toHaveCount(1);
  // 포커스는 다음 행의 [×]로 간다(body로 떨어지지 않는다)
  await expect(sec.getByRole('button', { name: t('a11y.removeRecent', { title: RECENT[1].title }) })).toBeFocused();
  await app.page.getByRole('button', { name: t('action.undo') }).click();
  await expect(sec.getByRole('listitem')).toHaveCount(2);
  await sec.getByRole('button', { name: t('a11y.removeRecent', { title: RECENT[0].title }) }).click();
  await sec.getByRole('button', { name: t('a11y.removeRecent', { title: RECENT[1].title }) }).focus();
  await app.page.keyboard.press('Enter');
  await expect(sec).toHaveCount(0);
  await expect(app.page.getByRole('textbox', { name: t('url.label') })).toBeFocused();
});

test('최근 영상 [×] 뒤 설정에 다녀와도 숨긴 항목은 돌아오지 않고, 같은 주소를 다시 불러오면 지우기를 거둔다(app.md 구현 중 변경 963)', async ({ app }) => {
  await app.open({ resolve: { [RECENT[0].url]: R }, settings: { recentVods: RECENT.slice(0, 2) } });
  const sec = app.page.locator('section.recent');
  await sec.getByRole('button', { name: t('a11y.removeRecent', { title: RECENT[0].title }) }).click();
  await expect(sec.getByRole('listitem')).toHaveCount(1);
  await app.page.getByRole('banner').getByRole('button', { name: t('header.settings') }).click();
  await app.page.getByRole('button', { name: t('header.back') }).click();
  await expect(sec.getByRole('listitem')).toHaveCount(1);
  // 같은 주소를 다시 불러오면 지우기를 거둔다: 토스트가 닫혀도 셸에 지우기를 보내지 않는다
  await app.page.getByLabel(t('url.label')).fill(RECENT[0].url);
  await app.page.getByRole('button', { name: t('common.load') }).click();
  await expect(app.page.getByRole('region', { name: R.meta.title })).toBeVisible();
  await app.page.getByRole('button', { name: t('action.undo') }).waitFor();
  await app.page.keyboard.press('Escape');
  const calls = ((await app.args('update_settings')) as { patch: { removeRecent?: string } }[]).filter((c) => c.patch.removeRecent);
  expect(calls).toEqual([]);
});
