// 다운로드 창 [구간]의 배치(docs/design/system/patterns.md §6.6, components.md §2.49): 상태가 바뀌어도 자리가 그대로인지, 넘치거나 가리지 않는지,
// 대비와 고대비를 실제 배치(chromium, 프로덕션 dist + 가짜 백엔드)에서 잰다. 화면 글자는 모두 e2e/copy.ts(copy deck)에서 가져온다.
import type { Locator } from '@playwright/test';
import { formatClockLong } from '../src/lib/format/duration';
import { resolved } from '../src/test/fixtures';
import { t } from './copy';
import {
  HLS_SRC,
  button,
  choose,
  coarse,
  controls,
  dialogOf,
  enabled,
  field,
  go,
  handle,
  hint,
  holdPlaylist,
  leave,
  load,
  mark,
  nowOf,
  overflowX,
  playStart,
  rectOf,
  seek,
  setTimes,
  settle,
  stage,
  tickTo,
  video,
  zoomIn,
} from './download-window';
import { expect, openDownload, test, type App } from './fixtures';
import type { Scenario } from './mock/backend';

const REWIND = resolved();
const NO_LENGTH = resolved({ meta: { ...REWIND.meta, durationSecs: null } });
const LONG = resolved({ meta: { ...REWIND.meta, durationSecs: 12 * 3600 + 34 * 60 + 56 } });
const DURATION = REWIND.meta.durationSecs!;
const TITLE = REWIND.meta.title;
const SIZES = [
  { width: 1366, height: 768 },
  { width: 720, height: 520 },
] as const;

async function open(app: App, view = REWIND, extra: Scenario = {}) {
  await app.open({ resolve: { [view.url]: view }, watchSrc: HLS_SRC, ...extra });
  await openDownload(app, view.url);
  await enabled(app);
  await choose(app, 'range');
  await settle(app.page);
}
async function openPlayer(app: App, view = REWIND, extra: Scenario = {}) {
  await holdPlaylist(app.page);
  await open(app, view, extra);
  await playStart(app, TITLE).click();
  await expect(video(app)).toBeVisible();
}
/** 포인터를 영상 빈 곳에 둔다: 조작 줄이 보이는 채로 단추의 올림 면은 걷힌다 */
async function parkOnVideo(app: App) {
  const b = await rectOf(stage(app));
  await app.page.mouse.move(b.x + b.width / 2, b.y + 8);
}
type Box = Awaited<ReturnType<typeof rectOf>>;
/** 영상 자리·타임라인 칸·시각 줄·안내 줄·바닥 두 단추. 상태가 바뀌어도 제자리여야 하는 것들 */
const places = (app: App): Record<string, Locator> => ({
  영상: stage(app),
  타임라인: dialogOf(app).locator('.panel .lane'),
  시작: field(app, 'start'),
  끝: field(app, 'end'),
  안내: hint(app),
  취소: leave(app),
  다운로드: go(app),
});
async function snap(app: App) {
  await settle(app.page);
  const out: Record<string, Box> = {};
  for (const [k, l] of Object.entries(places(app))) out[k] = await rectOf(l);
  return out;
}
function same(a: Record<string, Box>, b: Record<string, Box>, what: string, tol = 0.5) {
  const moved = Object.keys(a).filter((k) => (['x', 'y', 'width', 'height'] as const).some((d) => Math.abs(a[k][d] - b[k][d]) > tol));
  expect(moved, `${what}: 움직인 것`).toEqual([]);
}

for (const size of SIZES) {
  test(`T49.6 ${size.width}×${size.height}: 확대·오류·재생기 열기·메타데이터·반복에서 영상 자리·시각 칸·안내 줄·바닥 단추가 그대로다(R49-2)`, async ({ app }) => {
    await app.page.setViewportSize(size);
    await holdPlaylist(app.page);
    await open(app);
    const base = await snap(app);
    await zoomIn(app);
    same(base, await snap(app), '확대');
    await app.page.keyboard.press('0');
    await expect(dialogOf(app).getByRole('scrollbar')).toHaveCount(0);
    await setTimes(app, '9:99:99:99', '');
    await expect(hint(app)).toHaveAttribute('data-error', '');
    same(base, await snap(app), '오류');
    await setTimes(app, '', '');
    await playStart(app, TITLE).click();
    await expect(video(app)).toBeVisible();
    same(base, await snap(app), '재생기');
    await load(app, 30, DURATION);
    same(base, await snap(app), '메타데이터');
    await stage(app).hover();
    await button(app, t('watch.range.loop.label')).click();
    await setTimes(app, '0:10:00', '0:20:00');
    same(base, await snap(app), '반복·구간');
  });

  test(`R49-2 ${size.width}×${size.height}: 미리보기가 실패해도 아래 칸들이 재생 전과 같은 자리다`, async ({ app }) => {
    await app.page.setViewportSize(size);
    await open(app, REWIND, { watch: 'error' });
    const before = await snap(app);
    await playStart(app, TITLE).click();
    await expect(dialogOf(app).getByText(t('watch.error.body'))).toBeVisible();
    same(before, await snap(app), '실패');
  });

  test(`T50.1 ${size.width}×${size.height}: 길이를 몰라도 영상 자리·시각 칸이 길이를 알 때와 같다`, async ({ app }) => {
    await app.page.setViewportSize(size);
    await open(app);
    const known = await snap(app);
    await app.page.keyboard.press('Escape');
    await expect(dialogOf(app)).toHaveCount(0);
    await open(app, NO_LENGTH);
    await expect(dialogOf(app).getByText(t('rangeEditor.noLength.body'))).toBeVisible();
    same(known, await snap(app), '길이 모름');
  });
}

for (const [label, size, scale] of [
  ['720×520', { width: 720, height: 520 }, 'default'],
  ['아주 크게 320×520(T49.15)', { width: 320, height: 520 }, 'x-large'],
] as const) {
  test(`T50.2 ${label}: 길이 없는 영상을 열어 길이를 알게 되면 손잡이가 생기고, 자리와 초점은 그대로다`, async ({ app }) => {
    await app.page.setViewportSize(size);
    await openPlayer(app, NO_LENGTH, { settings: { textScale: scale } });
    await expect(dialogOf(app).getByRole('slider')).toHaveCount(0);
    await field(app, 'start').focus();
    const before = await snap(app);
    await load(app, 10, 600);
    // 손잡이 둘 + 지금 위치
    await expect(dialogOf(app).getByRole('slider')).toHaveCount(3);
    const after = await snap(app);
    if (scale === 'default') same(before, after, '길이를 앎');
    else {
      // 아주 크게 좁은 폭은 길이 모름 글이 감긴 만큼 아래 칸이 움직일 수 있다: 약속은 영상 자리 크기다(T49.15)
      expect(Math.abs(before.영상.width - after.영상.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(before.영상.height - after.영상.height)).toBeLessThanOrEqual(0.5);
    }
    await expect(field(app, 'start')).toBeFocused();
  });
}

test('T49.10: Tab으로 돈 모든 자리가 화면 안이고 바닥 단추 줄에 가리지 않는다(720×520 coarse 확대)', async ({ app }) => {
  await app.page.setViewportSize({ width: 720, height: 520 });
  await open(app);
  await coarse(app.page);
  await zoomIn(app);
  await dialogOf(app).getByRole('heading', { name: TITLE }).focus();
  const seen = new Set<string>();
  for (let i = 0; i < 30; i += 1) {
    await app.page.keyboard.press('Tab');
    await settle(app.page);
    const r = await app.page.evaluate(() => {
      const a = document.activeElement as HTMLElement;
      const b = a.getBoundingClientRect();
      const inDialog = !!a.closest('[role=dialog]');
      // 가운데 점을 눌러 그 요소(또는 그 안)가 잡혀야 덮이지 않은 것이다
      const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
      return { name: a.getAttribute('aria-label') || a.id || a.textContent?.trim() || '', top: b.top, bottom: b.bottom, inDialog, role: a.getAttribute('role'), covered: !!hit && !a.contains(hit) && !hit.contains(a) };
    });
    expect(r.inDialog, r.name).toBe(true);
    expect(r.top, r.name).toBeGreaterThanOrEqual(-0.5);
    expect(r.bottom, r.name).toBeLessThanOrEqual(520.5);
    // 지금 위치는 트랙 전체 크기의 누름면이라 가운데에 손잡이가 겹칠 수 있다
    if (r.role !== 'slider') expect(r.covered, `${r.name} 덮임`).toBe(false);
    seen.add(r.name);
  }
  expect(seen.size).toBeGreaterThan(12);
});

for (const [size, scale] of [
  [{ width: 720, height: 520 }, 'default'],
  [{ width: 720, height: 520 }, 'x-large'],
  [{ width: 320, height: 520 }, 'x-large'],
] as const) {
  test(`T49.11 ${size.width}×${size.height} ${scale}: 미리보기 실패 글과 두 단추가 영상 자리 안에 잘리지 않고 들어온다`, async ({ app }) => {
    await app.page.setViewportSize(size);
    await open(app, REWIND, { watch: 'error', settings: { textScale: scale } });
    await playStart(app, TITLE).click();
    const lost = dialogOf(app).getByRole('alert');
    await expect(lost).toContainText(t('watch.error.body'));
    await settle(app.page);
    const box = await rectOf(stage(app));
    for (const l of [lost.getByText(t('watch.error.body')), button(app, t('action.retry')), button(app, t('watch.openInChzzk.label'))]) {
      const b = await rectOf(l);
      expect(b.y).toBeGreaterThanOrEqual(box.y - 0.5);
      expect(b.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
      expect(b.x).toBeGreaterThanOrEqual(box.x - 0.5);
      expect(b.right).toBeLessThanOrEqual(box.right + 0.5);
      expect(await l.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1)).toBe(true);
    }
  });
}

for (const scale of ['default', 'large', 'x-large'] as const) {
  test(`T45.6 글자 ${scale}: 1366·720·600·320 × md·coarse에서 가로 넘침 0, 두 자리 시까지 칸 안에 다 보이고, 찍기 글자가 잘리지 않고, 시작·끝 칸이 화면 폭 안이다`, async ({ app }) => {
    for (const w of [1366, 720, 600, 320]) {
      await app.page.setViewportSize({ width: w, height: w === 320 ? 520 : 768 });
      await open(app, LONG, { settings: { textScale: scale } });
      await expect(field(app, 'end')).toHaveValue('12:34:56');
      for (const big of [false, true]) {
        if (big) await coarse(app.page);
        await settle(app.page);
        const tag = `${scale} ${w} ${big ? 'coarse' : 'md'}`;
        expect(await overflowX(app), tag).toBeLessThanOrEqual(0);
        for (const l of [leave(app), go(app)]) {
          const [b, label] = [await rectOf(l), await rectOf(l.locator('.btn-label'))];
          expect(label.x, `${tag} 바닥 단추 글자`).toBeGreaterThanOrEqual(b.x);
          expect(label.right, `${tag} 바닥 단추 글자`).toBeLessThanOrEqual(b.right);
        }
        for (const side of ['start', 'end'] as const) {
          await expect(mark(app, side), tag).toHaveText(t(side === 'start' ? 'watch.mark.start' : 'watch.mark.end'));
          for (const l of [mark(app, side), field(app, side)]) {
            const b = await rectOf(l);
            expect(b.x, tag).toBeGreaterThanOrEqual(0);
            expect(b.right, tag).toBeLessThanOrEqual(w + 0.5);
            expect(await l.evaluate((e) => e.scrollWidth - e.clientWidth), tag).toBeLessThanOrEqual(0);
          }
        }
      }
      await app.page.keyboard.press('Escape');
    }
  });
}

test('T44.8: 재생기가 열리면 웹뷰의 조작 줄은 없고, 보이는 지금 시각은 하나, 진행·탐색 막대는 타임라인 하나다', async ({ app }) => {
  await openPlayer(app);
  await load(app, 75, DURATION);
  await expect(video(app)).not.toHaveAttribute('controls');
  await expect(video(app)).toHaveAttribute('tabindex', '-1');
  const n = await dialogOf(app).evaluate((d) => ({
    times: [...d.querySelectorAll('.controls .now [aria-hidden="true"], [data-badge]')].filter((e) => (e as HTMLElement).offsetParent !== null).length,
    bars: d.querySelectorAll('progress, [role="progressbar"], input[type="range"]').length,
    groups: d.querySelectorAll('[data-timeline]').length,
  }));
  expect(n).toEqual({ times: 1, bars: 0, groups: 1 });
});

test('T45.9(자동 부분): Tab으로 찍기 단추에 닿아 Enter로 찍는다', async ({ app }) => {
  await openPlayer(app);
  await load(app, 42, DURATION);
  await dialogOf(app).getByRole('heading', { name: TITLE }).focus();
  for (let i = 0; i < 40 && !(await mark(app, 'start').evaluate((e) => e === document.activeElement)); i += 1) await app.page.keyboard.press('Tab');
  await expect(mark(app, 'start')).toBeFocused();
  await app.page.keyboard.press('Enter');
  await expect(field(app, 'start')).toHaveValue('0:00:42');
  await app.page.keyboard.press('Tab');
  await expect(mark(app, 'end')).toBeFocused();
  await tickTo(app, 50);
  await app.page.keyboard.press('Enter');
  await expect(field(app, 'end')).toHaveValue('0:00:50');
});

test('T44.4: 지금 위치 slider 하나 — 값·이름·키(←/→·Home/End)·크기 ≥ 24×24, Tab 순서는 시작 → 끝 → 지금 위치', async ({ app }) => {
  await openPlayer(app);
  await load(app, 75, DURATION);
  const pos = seek(app);
  await expect(pos).toHaveCount(1);
  await expect(dialogOf(app).getByRole('slider')).toHaveCount(3);
  await expect(pos).toHaveAttribute('aria-valuemin', '0');
  await expect(pos).toHaveAttribute('aria-valuenow', '75');
  await expect(pos).toHaveAttribute('aria-valuetext', t('rangeEditor.position.value', { current: formatClockLong(75), total: formatClockLong(DURATION) }));
  await expect(pos).toHaveAttribute('aria-valuemax', String(DURATION));
  // 이름이 손잡이와 다르다
  expect(new Set([t('rangeEditor.position.label'), t('download.handle.start'), t('download.handle.end')]).size).toBe(3);
  // 손잡이도 같은 크기 하한이다
  for (const l of [pos, handle(app, 'start'), handle(app, 'end')]) {
    const b = await rectOf(l);
    expect(b.width).toBeGreaterThanOrEqual(24);
    expect(b.height).toBeGreaterThanOrEqual(24);
  }
  await pos.focus();
  await app.page.keyboard.press('ArrowRight');
  expect(await nowOf(app)).toBe(80);
  await app.page.keyboard.press('ArrowLeft');
  await app.page.keyboard.press('ArrowLeft');
  expect(await nowOf(app)).toBe(70);
  await app.page.keyboard.press('Home');
  expect(await nowOf(app)).toBe(0);
  await app.page.keyboard.press('End');
  expect(await nowOf(app)).toBe(DURATION);
  await expect(pos).toBeFocused();
  await dialogOf(app).getByRole('heading', { name: TITLE }).focus();
  const order: string[] = [];
  for (let i = 0; i < 40; i += 1) {
    await app.page.keyboard.press('Tab');
    const n = await app.page.evaluate(() => (document.activeElement?.getAttribute('role') === 'slider' ? document.activeElement.getAttribute('aria-label') : null));
    if (n && !order.includes(n)) order.push(n);
  }
  expect(order).toEqual([t('download.handle.start'), t('download.handle.end'), t('rangeEditor.position.label')]);
  await app.axe('구간(지금 위치 slider)', '[role=dialog]');
});

test('T44.4: 확대한 채 키로 끝까지 옮기면 slider는 남고 보이는 범위가 따라간다', async ({ app }) => {
  await openPlayer(app);
  await load(app, 0, DURATION);
  await zoomIn(app);
  const bar = dialogOf(app).getByRole('scrollbar');
  const from = await bar.getAttribute('aria-valuetext');
  await seek(app).focus();
  await app.page.keyboard.press('End');
  await expect(seek(app)).toHaveCount(1);
  await expect(seek(app)).toBeFocused();
  await expect(bar).toHaveAttribute('aria-valuenow', '100');
  expect(await bar.getAttribute('aria-valuetext')).not.toBe(from);
  // 재생선이 보이는 트랙 안에 있다
  const line = await rectOf(dialogOf(app).locator('.position'));
  const axis = await rectOf(dialogOf(app).locator('.axis'));
  expect(line.x).toBeGreaterThanOrEqual(axis.x - 2);
  expect(line.right).toBeLessThanOrEqual(axis.right + 2);
});

/** 페이지 안 대비 계산(WCAG 상대 휘도). 칠한 면은 투명이 아닐 때까지 위로 올라가 찾는다 */
const CONTRAST_SRC = `(() => {
  const parse = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => { const x = lum(parse(a)), y = lum(parse(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // 반투명 면은 건너뛰지 않고 아래 면 위에 합성한다: Linux 강제 색에서 눌린 면이 rgba(…, 0.8)이라 건너뛰면 흰 바탕으로 잘못 재서 대비 1이 나왔다
  const bg = (el) => { const layers = []; let base = { r: 255, g: 255, b: 255 }; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0.99) { base = c; break; } if (c.a > 0) layers.push(c); } for (const l of layers.reverse()) base = { r: l.r * l.a + base.r * (1 - l.a), g: l.g * l.a + base.g * (1 - l.a), b: l.b * l.a + base.b * (1 - l.a) }; return 'rgb(' + base.r + ', ' + base.g + ', ' + base.b + ')'; };
  return { ratio, bg, parse };
})()`

for (const mode of ['light', 'dark', 'forced'] as const) {
  test(`T44.7 ${mode}: 소리 끄기 켜짐·꺼짐 — 아이콘 모양이 다르고 아이콘·눌림 테두리가 이웃 면과 ≥ 3:1`, async ({ app }) => {
    await app.page.emulateMedia(mode === 'forced' ? { forcedColors: 'active' } : { colorScheme: mode });
    await openPlayer(app);
    await load(app, 10, 600);
    await stage(app).hover();
    const mute = controls(app).getByRole('button', { name: t('rangeEditor.mute.label') });
    await expect(mute).toBeEnabled();
    // 면 전환(transition)이 끝난 뒤 잰다
    const look = () =>
      mute.evaluate(async (b, src) => {
        await Promise.all(b.getAnimations().map((a) => a.finished));
        const c = (0, eval)(src);
        const svg = b.querySelector('svg') as SVGElement;
        const s = getComputedStyle(b);
        const face = c.bg(b);
        const outside = c.bg(b.parentElement);
        const bw = Number.parseFloat(s.borderTopWidth);
        return {
          shape: svg.innerHTML,
          pressed: b.getAttribute('aria-pressed'),
          icon: c.ratio(getComputedStyle(svg).color, face),
          // 진단용: Linux 강제 색에서만 대비 1이 나왔다(Windows 재현 안 됨). 실패 메시지에 계산값을 남긴다
          colors: { icon: getComputedStyle(svg).color, fill: getComputedStyle(svg).fill, face: s.backgroundColor, faceResolved: String(face) },
          border: bw > 0 && s.borderTopStyle !== 'none' && c.parse(s.borderTopColor).a > 0 ? c.ratio(s.borderTopColor, outside) : null,
        };
      }, CONTRAST_SRC);
    await parkOnVideo(app);
    const off = await look();
    await mute.click();
    await parkOnVideo(app);
    const on = await look();
    expect(off.pressed).toBe('false');
    expect(on.pressed).toBe('true');
    expect(on.shape).not.toBe(off.shape);
    expect(off.icon, `off icon ${JSON.stringify(off.colors)}`).toBeGreaterThanOrEqual(3);
    expect(on.icon, `on icon ${JSON.stringify(on.colors)}`).toBeGreaterThanOrEqual(3);
    if (on.border != null) expect(on.border, 'on border').toBeGreaterThanOrEqual(3);
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`T47.10 ${scheme}: 시작·끝 칸 자리표시 글자 대비 ≥ 4.5:1`, async ({ app }) => {
    await app.page.emulateMedia({ colorScheme: scheme });
    // 자리표시는 길이를 모를 때 보인다(길이를 알면 양 끝 시각이 들어 있다)
    await open(app, NO_LENGTH);
    for (const side of ['start', 'end'] as const) {
      await expect(field(app, side)).toHaveValue('');
      const ratio = await field(app, side).evaluate((i, src) => {
        const c = (0, eval)(src);
        return c.ratio(getComputedStyle(i, '::placeholder').color, c.bg(i));
      }, CONTRAST_SRC);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test('T50.7: 고대비에서 길이 모름 자리는 1px CanvasText 테두리이고 글이 안에 다 들어온다', async ({ app }) => {
  await app.page.emulateMedia({ forcedColors: 'active' });
  await open(app, NO_LENGTH);
  const got = await dialogOf(app).locator('.unknown').evaluate((l) => {
    const p = document.createElement('span');
    p.style.color = 'CanvasText';
    document.body.append(p);
    const want = getComputedStyle(p).color;
    p.remove();
    const s = getComputedStyle(l);
    const outlined = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
    return { w: outlined ? s.outlineWidth : s.borderTopWidth, style: outlined ? s.outlineStyle : s.borderTopStyle, same: (outlined ? s.outlineColor : s.borderTopColor) === want, fits: l.scrollWidth <= l.clientWidth && l.scrollHeight <= l.clientHeight };
  });
  expect(got).toEqual({ w: '1px', style: 'solid', same: true, fits: true });
});

for (const size of [...SIZES, { width: 320, height: 231 }]) {
  test(`T43.1 ${size.width}×${size.height}: 창 뒤의 화면은 어느 점에서도 눌리지 않고, 창은 화면 안이다`, async ({ app }) => {
    await app.page.setViewportSize(size);
    await open(app);
    const r = await dialogOf(app).evaluate((d) => {
      const b = d.getBoundingClientRect();
      const leaks: string[] = [];
      for (let x = 1; x < innerWidth; x += Math.max(8, Math.floor(innerWidth / 40)))
        for (let y = 1; y < innerHeight; y += Math.max(8, Math.floor(innerHeight / 30))) {
          const e = document.elementFromPoint(x, y);
          if (e?.closest('header, main, .download-panel, [data-app-home]')) leaks.push(`${x},${y}:${e.tagName}`);
        }
      return { inside: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, leaks: leaks.slice(0, 5) };
    });
    expect(r).toEqual({ inside: true, leaks: [] });
  });
}
