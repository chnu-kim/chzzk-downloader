// 토스트 동시 표시(UI 개편 M9, DC-60 T60.11~T60.14)와 지우기 되돌리기(DC-54 T54.3).
// 복사 실패(danger)와 지우기([되돌리기])는 둘 다 닫을 때까지 남아 두 장이 쌓인다
import { clipGraphemes } from '../src/lib/format/display';
import { resolved } from '../src/test/fixtures';
import { job } from '../src/test/jobFixtures';
import { jobRowName } from '../src/test/jobRow';
import { t } from './copy';
import { expect, openWithJobs, test, type App } from './fixtures';

const A = '받은 영상 하나';
const B = '받은 영상 둘';
const done = (id: number, title: string) => job(id, { id, title, status: 'completed', finalBytes: 10, createdAt: 10 - id });

async function twoToasts(app: App) {
  const { page } = app;
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('합성 거부')) } });
  });
  await page.getByRole('button', { name: t('a11y.more', { title: A }) }).click();
  await page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
  // 둘째도 메뉴를 포인터로 누른다: 메뉴가 토스트 위라(--z-toast < --z-menu, M9b 개정 13 ①) 좁은 창(320×231 아주 크게, T60.13)에서도
  // 떠 있는 첫 토스트가 열린 메뉴 아래쪽 항목을 덮지 않는다. 덮이면 Playwright click이 "다른 요소가 포인터를 가로챔"으로 실패한다
  await page.getByRole('button', { name: t('a11y.more', { title: B }) }).click();
  await page.getByRole('menuitem', { name: t('action.remove') }).click();
}

// 320×231에서는 메뉴가 토스트 바로 위에 떠 겹치지 않는다. 겹치는 자리는 720×520이다
for (const c of [{ width: 320, height: 231, meets: false }, { width: 720, height: 520, meets: true }]) test(`M9b(개정 13 ①): 토스트가 떠 있어도 열린 메뉴 항목은 토스트에 덮이지 않는다(${c.width}×${c.height} 아주 크게, 가운데 점이 그 항목)`, async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: c.width, height: c.height });
  await openWithJobs(app, { jobs: [done(1, A), done(2, B), done(3, '받은 영상 셋')], settings: { textScale: 'x-large' } });
  await page.getByRole('article', { name: jobRowName(A) }).focus();
  await page.keyboard.press('Delete');
  await page.locator('.notice-toast').first().waitFor();
  const more = page.getByRole('button', { name: t('a11y.more', { title: '받은 영상 셋' }) });
  await more.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await more.click();
  const items = page.getByRole('menuitem');
  await expect(items.first()).toBeVisible();
  const covered = await items.evaluateAll((els) =>
    els
      .map((el) => {
        const r = el.getBoundingClientRect();
        const x = (r.left + r.right) / 2;
        const y = (r.top + r.bottom) / 2;
        const hit = document.elementFromPoint(x, y);
        return !hit || !el.contains(hit) ? (el.textContent ?? '') : null;
      })
      .filter(Boolean),
  );
  expect(covered).toEqual([]);
  // 토스트와 메뉴가 실제로 겹치는 자리여야 시험이 뜻이 있다
  const overlap = await page.evaluate(() => {
    const m = document.querySelector('[role="menu"]')!.getBoundingClientRect();
    const b = document.querySelector('.toast-band')!.getBoundingClientRect();
    return Math.min(m.bottom, b.bottom) - Math.max(m.top, b.top) > 0 && Math.min(m.right, b.right) - Math.max(m.left, b.left) > 0;
  });
  expect(overlap).toBe(c.meets);
});

const geometry = (app: App) =>
  app.page.evaluate(() => {
    const cards = [...document.querySelectorAll('.toast-card:not([data-leaving]) .notice-toast')].map((e) => e.getBoundingClientRect());
    const band = document.querySelector('.toast-band') as HTMLElement | null;
    const room = document.querySelector('.toast-room') as HTMLElement | null;
    return {
      cards: cards.map((r) => ({ top: r.top, bottom: r.bottom })),
      band: band?.getBoundingClientRect().height ?? 0,
      room: room?.getBoundingClientRect().height ?? 0,
      held: document.querySelectorAll('.toast-card').length - cards.length,
    };
  });

test('T60.11·T60.12: 두 장은 16±1px 띄워 겹치지 않게 쌓이고(새 것 아래), 바닥 여백 = 묶음 높이', async ({ app }) => {
  await openWithJobs(app, { jobs: [done(1, A), done(2, B)] });
  await twoToasts(app);
  const toasts = app.page.locator('.notice-toast');
  await expect(toasts).toHaveCount(2);
  await expect(toasts.nth(0)).toContainText(t('toast.copyFailed.url'));
  await expect(toasts.nth(1)).toContainText(t('toast.removed', { title: B }));
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(2);
  // 들어오는 움직임이 끝난 자리에서 잰다
  await expect.poll(async () => { const g = await geometry(app); return Math.round(g.cards[1].top - g.cards[0].bottom); }).toBeGreaterThanOrEqual(15);
  await expect.poll(async () => { const g = await geometry(app); return Math.round(g.cards[1].top - g.cards[0].bottom); }).toBeLessThanOrEqual(17);
  const g = await geometry(app);
  expect(Math.abs(g.room - g.band)).toBeLessThanOrEqual(1);
  // 대화상자 없음·포커스가 body로 떨어지지 않음(T54.3)
  await expect(app.page.getByRole('alertdialog')).toHaveCount(0);
  await app.axe('토스트 두 장');
});

test('T54.3: 지우기 되돌리기는 대화상자 없이, 되돌린 뒤 행이 돌아오고 포커스는 body가 아니다', async ({ app }) => {
  const { page } = app;
  await openWithJobs(app, { jobs: [done(1, A), done(2, B)] });
  const row = page.getByRole('article', { name: jobRowName(B) });
  await row.focus();
  await page.keyboard.press('Delete');
  await expect(row).toBeHidden();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await page.locator('.notice-toast').getByRole('button', { name: t('action.undo') }).click();
  await expect(row).toBeVisible();
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  expect(await app.args('remove_job')).toEqual([]);
});

test('T60.13: 320×231 아주 크게는 동작·danger 둘 가운데 1장 보이고 1장 보류, 보이는 장을 닫으면 보류 장이 보인다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 231 });
  await openWithJobs(app, { jobs: [done(1, A), done(2, B)], settings: { textScale: 'x-large' } });
  await twoToasts(app);
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(1);
  // 보이는 것은 새 장(지우기 되돌리기), 복사 실패는 보류(닫힌 것이 아니다)
  const toast = page.locator('.toast-card:not([data-leaving]) .notice-toast');
  await expect(toast).toContainText(t('toast.removed', { title: B }));
  await toast.getByRole('button', { name: t('common.close') }).click();
  await expect.poll(() => app.args('remove_job')).toEqual([{ id: 2 }]);
  await expect(toast).toContainText(t('toast.copyFailed.url'));
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(1);
  // 넘친 묶음에서 포커스를 받은 장은 위끝이 묶음 위끝에 맞는다(장 위 테두리가 잘리지 않음, MG2 수정 캡처). 포커스는 그 장의 [✕]
  await expect(page.locator('.toast-band[data-overflow]')).toHaveCount(1);
  await expect(toast.getByRole('button', { name: t('common.close') })).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => Math.round(document.querySelector('.toast-card:not([data-leaving])')!.getBoundingClientRect().top - document.querySelector('.toast-band')!.getBoundingClientRect().top)))
    .toBe(0);
});

// 아주 크게 320×231에서는 짧은 정보 토스트도 두 줄(100px)이라 어느 식의 B(사양 98·링 자리 62)보다 커 넘친다. 한 줄 토스트(64px)가 링 자리까지
// 남긴 상한(62)과 사양 상한 사이에 드는 자리는 같은 높이의 넓은 창(720×231, 아주 크게 = 좁은 레이아웃)에서 잰다
test('MG2 리뷰 D1: 아주 크게 231 높이 창의 한 줄 토스트는 링 자리를 내주고 통째로 보인다(묶음이 스크롤 상자가 되지 않음), 툴바 아래 컨트롤 한 개는 남는다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 231 });
  // 한 줄 정보 토스트: 서명 확인 실패 배너의 [업데이트 확인]이 최신이면 '최신 버전이에요'(AppBanners recheckUpdate)
  const available = { version: '9.9.9', current: '0.0.0-e2e', notes: null, pubDate: null };
  const auth = { state: 'signedIn' as const, channelId: null, channelName: '테스트 채널', reason: null, pending: null, offline: null, verifiedAt: 1_767_322_800, canReconnect: false, isAdmin: false, delegatedChannels: [], delegationsCheckedAt: null };
  await app.open({ auth, jobs: [done(1, A)], settings: { textScale: 'x-large' }, update: { available, install: 'untrusted', check: { result: 'upToDate' } } });
  await page.getByRole('button', { name: t('update.install') }).click();
  await page.getByRole('region', { name: t('update.untrusted') }).getByRole('button', { name: t('settings.about.checkUpdate') }).click();
  const toast = page.locator('.toast-card:not([data-leaving]) .notice-toast');
  await expect(toast).toContainText(t('settings.about.upToDate'));
  const g = () =>
    page.evaluate(() => {
      const px = (v: string) => {
        const p = document.createElement('div');
        p.style.cssText = `position:absolute;visibility:hidden;height:${v}`;
        document.body.append(p);
        const h = p.getBoundingClientRect().height;
        p.remove();
        return h;
      };
      const band = document.querySelector('.toast-band') as HTMLElement;
      const card = document.querySelector('.toast-card:not([data-leaving]) .notice-toast')!.getBoundingClientRect();
      const bar = document.querySelector('header.toolbar')!.getBoundingClientRect();
      const b = band.getBoundingClientRect();
      // 링 자리까지 남긴 상한(Toaster fitBand의 bandRing): 창 − 툴바 아래끝 − 컨트롤 − 위아래 링 자리 − 가장자리 둘
      const ringBand = Math.floor(innerHeight - bar.bottom - px('var(--control-h)') - 2 * px('var(--space-4)') - 2 * px('var(--edge)'));
      return { card: card.height, band: b.height, overflow: band.hasAttribute('data-overflow'), gap: b.top - bar.bottom, controlH: px('var(--control-h)'), ringBand };
    });
  await expect.poll(async () => (await g()).band).toBeGreaterThan(0);
  const r = await g();
  // 이 창에서 한 줄 토스트가 링 자리까지 남긴 상한보다 크다(시험이 뜻이 있는 조건)
  expect(r.card).toBeGreaterThan(r.ringBand);
  expect(r.card).toBeLessThanOrEqual(r.ringBand + 8);
  expect(r.overflow).toBe(false);
  expect(Math.abs(r.band - r.card)).toBeLessThanOrEqual(1);
  expect(r.gap).toBeGreaterThanOrEqual(r.controlH);
});

test('T60.14: 창 높이 768 → 231 → 768 왕복에서 보이던 장을 숨기지 않고, 231에서 넘치는 묶음은 B 높이로 스크롤한다', async ({ app }) => {
  const { page } = app;
  const C = '받은 영상 셋';
  await page.setViewportSize({ width: 1366, height: 768 });
  await openWithJobs(app, { jobs: [done(1, A), done(2, B), done(3, C)] });
  // 세 장: 복사 실패 둘 + 지우기 되돌리기
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('합성 거부')) } });
  });
  for (const title of [A, C]) {
    await page.getByRole('button', { name: t('a11y.more', { title }) }).click();
    await page.getByRole('menuitem', { name: t('action.copyUrl') }).click();
  }
  await page.getByRole('article', { name: jobRowName(B) }).focus();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(3);
  await page.setViewportSize({ width: 1366, height: 231 });
  // 숨기지 않는다(n은 새 장에만, DC-60 ③·⑯), 묶음은 상한 B 안에서 스크롤
  await expect(page.locator('.toast-band[data-overflow]')).toHaveCount(1);
  expect((await geometry(app)).cards.length).toBe(3);
  const band = await page.evaluate(() => {
    const b = document.querySelector('.toast-band') as HTMLElement;
    const bar = document.querySelector('header.toolbar')!.getBoundingClientRect();
    return { top: b.getBoundingClientRect().top, barBottom: bar.bottom, scroll: b.scrollHeight > b.clientHeight };
  });
  expect(band.scroll).toBe(true);
  expect(band.top).toBeGreaterThanOrEqual(band.barBottom);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('.toast-band[data-overflow]')).toHaveCount(0);
  expect((await geometry(app)).cards.length).toBe(3);
});

test('T60.11(M9 리뷰 D5): 되돌리기 + danger + 정보 세 장 — 정보는 1장, 사이 16±1px, 겹침 0, 바닥 여백 = 묶음 높이, 긴 제목은 40자소', async ({ app }) => {
  const { page } = app;
  const C = `합성 긴 제목 ${'가나다라마바사아자차'.repeat(5)}`;
  await page.setViewportSize({ width: 1366, height: 768 });
  await openWithJobs(app, { jobs: [done(1, A), done(2, B), job(3, { id: 3, title: C, status: 'running', createdAt: 0 })] });
  await twoToasts(app);
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(2);
  // 홈 밖에서 받기가 끝나면 완료(정보 종류) 토스트가 셋째로 쌓인다
  await page.getByRole('button', { name: t('header.settings') }).click();
  await app.ctl((c, id) => c.complete(id, 10), 3);
  await expect.poll(async () => (await geometry(app)).cards.length).toBe(3);
  const toasts = page.locator('.toast-card:not([data-leaving]) .notice-toast');
  await expect(toasts.nth(0)).toContainText(t('toast.copyFailed.url'));
  await expect(toasts.nth(1)).toContainText(t('toast.removed', { title: B }));
  // 긴 제목은 40자소에서 잘린다(DC-62)
  await expect(toasts.nth(2)).toContainText(t('toast.completed', { title: clipGraphemes(C, 40) }));
  // 겹침 0·사이 16±1px(들어오는 움직임이 끝난 자리에서)
  await expect
    .poll(async () => {
      const g = await geometry(app);
      return [g.cards[1].top - g.cards[0].bottom, g.cards[2].top - g.cards[1].bottom].map((d) => Math.round(d));
    })
    .toEqual([16, 16]);
  const g = await geometry(app);
  expect(Math.abs(g.room - g.band)).toBeLessThanOrEqual(1);
  // 묶음은 넘치지 않아 스크롤 영역이 아니다(장 가장자리를 자르지 않는다, M9 리뷰 D3)
  await expect(page.locator('.toast-band[data-overflow]')).toHaveCount(0);
  await app.axe('토스트 세 장');
});

test('T61.3(M9 리뷰 D4): 720×520 카드 바닥 줄이 고정돼 붙어 있으면 묶음은 그 줄 위끝보다 위(겹침 0), 1366은 줄이 떠 있어 --edge 자리', async ({ app }) => {
  const { page } = app;
  const R = resolved();
  await page.setViewportSize({ width: 720, height: 520 });
  await openWithJobs(app, { jobs: [done(1, A), done(2, B)], resolve: { [R.url]: R } });
  await page.getByRole('article', { name: jobRowName(B) }).focus();
  await page.keyboard.press('Delete');
  await page.locator('.notice-toast').first().waitFor();
  await page.getByLabel(t('url.label')).fill(R.url);
  await page.getByRole('button', { name: t('common.load') }).click();
  await expect(page.getByRole('region', { name: R.meta.title })).toBeVisible();
  const at = () =>
    page.evaluate(() => {
      const f = document.querySelector('.main .card-footer')!.getBoundingClientRect();
      const b = document.querySelector('.toast-band')!.getBoundingClientRect();
      return { footTop: f.top, bandBottom: b.bottom, vh: innerHeight };
    });
  await expect.poll(async () => { const p = await at(); return p.bandBottom <= p.footTop; }).toBe(true);
  await page.setViewportSize({ width: 1366, height: 768 });
  // 카드 끝이 화면 안 위쪽이라 바닥 줄이 붙지 않음: 묶음은 창 아래 --edge(20px) 자리
  await expect.poll(async () => { const p = await at(); return Math.round(p.vh - p.bandBottom); }).toBe(20);
});
