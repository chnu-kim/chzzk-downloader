// 구간 편집 화면 틀(UI 개편 M15, 사양 2부 §22: DC-43·44·45·47·49·50). 높이 예산·영상 상자 불변·조작 줄 배치·안내 블록·길이 모름을
// 실제 배치(chromium, 프로덕션 dist + 가짜 백엔드)에서 잰다. 하네스 제안 점검(H+ 탐침)의 몫을 이 시험이 맡는다(구현 중 변경 참조).
// 화면 글자는 모두 e2e/copy.ts(copy deck)에서 가져온다. 예시 값은 모두 가짜다.
import type { Locator, Page } from '@playwright/test';
import { formatClockLong } from '../src/lib/format/duration';
import { resolved } from '../src/test/fixtures';
import { t } from './copy';
import { expect, test, type App } from './fixtures';

const HLS_SRC = 'http://watch.example.invalid/pl.m3u8';
const REWIND = resolved();
const NO_LENGTH = resolved({ meta: { ...REWIND.meta, durationSecs: null } });
const dialog = (app: App) => app.page.getByRole('dialog', { name: t('rangeEditor.title') });
const editBtn = (card: Locator) => card.getByRole('button', { name: t('range.edit.label') });
const videoOf = (app: App) => dialog(app).locator('video');
const videobox = (app: App) => dialog(app).locator('.videobox');
const controls = (app: App) => dialog(app).getByRole('group', { name: t('rangeEditor.controls.label') });
const markStart = (app: App) => dialog(app).getByRole('button', { name: t('watch.mark.start') });
const markEnd = (app: App) => dialog(app).getByRole('button', { name: t('watch.mark.end') });
const start = (app: App) => dialog(app).getByRole('textbox', { name: t('range.start') });
const end = (app: App) => dialog(app).getByRole('textbox', { name: t('range.end') });
const clearBtn = (app: App) => dialog(app).getByRole('button', { name: t('range.clear.label') });
const applyBtn = (app: App) => dialog(app).getByRole('button', { name: new RegExp(t('rangeEditor.apply.label')) });
const timeGroup = (app: App) => dialog(app).getByRole('group', { name: t('rangeEditor.timeline.title') });

type Scale = 'default' | 'large' | 'x-large';

async function openCard(app: App, view = REWIND, scale: Scale = 'default') {
  await app.open({ resolve: { [view.url]: view }, watchSrc: HLS_SRC, ...(scale !== 'default' ? { settings: { textScale: scale } } : {}) });
  await app.page.getByLabel(t('url.label')).fill(view.url);
  await app.page.getByRole('button', { name: t('common.load') }).click();
  const card = app.page.getByRole('region', { name: view.meta.title });
  await expect(card).toBeVisible();
  return card;
}

async function openEditor(app: App, card: Locator) {
  await editBtn(card).scrollIntoViewIfNeeded();
  await editBtn(card).click();
  await expect(dialog(app)).toBeVisible();
}

/** 이 Chromium 컨텍스트는 any-pointer: coarse를 켜지 않는다: 토큰 블록(tokens.css [coarse])과 같은 값을 직접 건다 */
async function coarse(page: Page) {
  await page.evaluate(() => {
    const r = document.documentElement.style;
    r.setProperty('--control-h', '40px');
    r.setProperty('--control-h-sm', '40px');
    r.setProperty('--hit-min', '40px');
  });
}

/** playlist 응답을 쥐고 놓지 않는다: hls.js가 읽는 동안(결합 전후)의 모습을 안정적으로 본다(실패 단계로 가지 않게) */
function holdPlaylist(page: Page) {
  void page.route(HLS_SRC, () => new Promise<void>(() => {}));
}

async function openPlayer(app: App) {
  holdPlaylist(app.page);
  await dialog(app).locator('.stage').getByRole('button', { name: t('watch.start.label') }).click();
  await expect(videoOf(app)).toBeVisible();
}

async function loadedAt(app: App, time: number, duration?: number) {
  await videoOf(app).evaluate(
    (v: HTMLVideoElement, [tm, dur]: [number, number | undefined]) => {
      Object.defineProperty(v, 'currentTime', { value: tm, configurable: true, writable: true });
      if (dur != null) Object.defineProperty(v, 'duration', { value: dur, configurable: true });
      v.dispatchEvent(new Event('loadedmetadata'));
    },
    [time, duration] as [number, number | undefined],
  );
}

/** 배치가 한 프레임 안정될 때까지(ResizeObserver → 크기 쓰기) */
async function settle(page: Page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function rectOf(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error('상자 없음');
  return b;
}

const close = (a: { x: number; y: number; width: number; height: number }, b: typeof a, tol: number) =>
  Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol && Math.abs(a.width - b.width) <= tol && Math.abs(a.height - b.height) <= tol;

/** 몸통(기본 레이아웃) 또는 레이어(좁은 레이아웃)의 세로 넘침 px */
async function overflowY(app: App) {
  return dialog(app).evaluate((d) => {
    const body = d.querySelector('.body') as HTMLElement;
    const scroller = getComputedStyle(body).overflowY === 'auto' ? body : (d as HTMLElement);
    return scroller.scrollHeight - scroller.clientHeight;
  });
}

/** 오류 없는 장면의 시작·끝 칸·[구간 지우기]·길이 줄 아랫변 중 가장 낮은 것(px) */
async function fieldsBottom(app: App) {
  const boxes = await Promise.all([start(app), end(app), clearBtn(app), dialog(app).locator('.range-length')].map(rectOf));
  return Math.max(...boxes.map((b) => b.y + b.height));
}

async function zoomIn(app: App) {
  await timeGroup(app).locator('.lane').first().click();
  await app.page.keyboard.press('+');
  await expect(dialog(app).getByRole('scrollbar')).toBeVisible();
  await settle(app.page);
}

// R49-0 예산표의 예외 칸: 720×520 coarse·확대는 빈 간격을 줄여도 40px 모자라 스크롤을 허용한다(range-editor.md 구현 중 변경 R49-0)
const EXCEPTION_SCROLL_MAX = 40;

for (const [w, h] of [
  [1366, 768],
  [720, 520],
] as const) {
  for (const isCoarse of [false, true]) {
    test(`T47.3·T49.7 ${w}×${h}${isCoarse ? ' coarse' : ''}: 오류 없는 장면의 칸·[구간 지우기]·길이 줄이 스크롤 0으로 뷰포트 안(예외 칸은 가림 0 + 스크롤 ≤ 예산)`, async ({ app }) => {
      await app.page.setViewportSize({ width: w, height: h });
      const card = await openCard(app);
      await openEditor(app, card);
      if (isCoarse) await coarse(app.page);
      await settle(app.page);
      expect(await overflowY(app)).toBeLessThanOrEqual(0);
      expect(await fieldsBottom(app)).toBeLessThanOrEqual(h);
      await zoomIn(app);
      const exception = w === 720 && isCoarse;
      if (!exception) {
        expect(await overflowY(app)).toBeLessThanOrEqual(0);
        expect(await fieldsBottom(app)).toBeLessThanOrEqual(h);
      } else {
        expect(await overflowY(app)).toBeLessThanOrEqual(EXCEPTION_SCROLL_MAX);
        // 가림 0: 포커스를 옮기면 칸이 뷰포트 안·머리 밑이 아닌 곳으로 온다(R49-5)
        const head = await rectOf(dialog(app).locator('.head'));
        for (const target of [end(app), clearBtn(app)]) {
          await target.focus();
          await settle(app.page);
          const r = await rectOf(target);
          expect(r.y).toBeGreaterThanOrEqual(head.y + head.height - 0.5);
          expect(r.y + r.height).toBeLessThanOrEqual(h + 0.5);
        }
      }
    });
  }
}

test('T43.6: 기본 레이아웃 머리 줄 ≤ 뷰포트 25%, 몸통을 끝까지 스크롤해도 머리가 뷰포트 안', async ({ app }) => {
  for (const [w, h] of [
    [1366, 768],
    [720, 520],
  ] as const) {
    await app.page.setViewportSize({ width: w, height: h });
    const card = await openCard(app);
    await openEditor(app, card);
    await coarse(app.page);
    await zoomIn(app);
    const head = dialog(app).locator('.head');
    expect((await rectOf(head)).height).toBeLessThanOrEqual(h * 0.25);
    await dialog(app).locator('.body').evaluate((b) => (b.scrollTop = b.scrollHeight));
    await settle(app.page);
    const r = await rectOf(head);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y + r.height).toBeLessThanOrEqual(h);
    await app.page.keyboard.press('Escape');
  }
});

test('T49.6·T49.2: 같은 창에서 확대·오류·반복·[영상 보기]·결합으로 영상 상자가 ±1px 그대로(R49-2)', async ({ app }) => {
  for (const [w, h] of [
    [1366, 768],
    [720, 520],
  ] as const) {
    await app.page.setViewportSize({ width: w, height: h });
    const card = await openCard(app);
    await openEditor(app, card);
    await settle(app.page);
    const base = await rectOf(videobox(app));
    const same = async (what: string) => {
      await settle(app.page);
      const r = await rectOf(videobox(app));
      expect(Math.abs(r.width - base.width), `${w} ${what} 폭`).toBeLessThanOrEqual(1);
      expect(Math.abs(r.height - base.height), `${w} ${what} 높이`).toBeLessThanOrEqual(1);
    };
    await zoomIn(app);
    await same('확대');
    await dialog(app).getByRole('button', { name: t('watch.range.loop.label') }).click();
    await same('반복');
    await start(app).fill('9:99:99:99');
    await applyBtn(app).click();
    await expect(dialog(app).locator('.range-error')).toBeVisible();
    await same('오류');
    await start(app).fill('');
    await app.page.keyboard.press('0');
    await openPlayer(app);
    await same('영상 보기');
    await loadedAt(app, 30, REWIND.meta.durationSecs ?? 600);
    await same('결합');
    await app.page.keyboard.press('Escape');
  }
});

test('T49.8: 영상 상자는 16:9(±1px)', async ({ app }) => {
  for (const [w, h] of [
    [1366, 768],
    [960, 700],
    [720, 520],
  ] as const) {
    await app.page.setViewportSize({ width: w, height: h });
    const card = await openCard(app);
    await openEditor(app, card);
    await settle(app.page);
    const r = await rectOf(videobox(app));
    expect(Math.abs(r.width - (r.height * 16) / 9)).toBeLessThanOrEqual(1.5);
    await app.page.keyboard.press('Escape');
  }
});

test('T49.9·T49.10: 320×231 아주 크게 영상 높이 ≤ max(VIDEO_MIN_H, 92), 가로 스크롤 0, 좁은 레이아웃 scroll-padding-top 0', async ({ app }) => {
  await app.page.setViewportSize({ width: 320, height: 231 });
  const card = await openCard(app, REWIND, 'x-large');
  await openEditor(app, card);
  await settle(app.page);
  expect((await rectOf(videobox(app))).height).toBeLessThanOrEqual(92 + 0.5);
  const layer = await dialog(app).evaluate((d) => ({ sw: d.scrollWidth, cw: d.clientWidth, pad: getComputedStyle(d).scrollPaddingTop, bodyPad: getComputedStyle(d.querySelector('.body')!).scrollPaddingTop }));
  expect(layer.sw).toBeLessThanOrEqual(layer.cw);
  expect(['auto', '0px']).toContain(layer.pad);
  expect(['auto', '0px']).toContain(layer.bodyPad);
});

test('T49.10: 포커스 직후 대상이 뷰포트 안이고 머리와 겹치지 않는다(720×520 coarse 확대, Tab 순서 전부)', async ({ app }) => {
  await app.page.setViewportSize({ width: 720, height: 520 });
  const card = await openCard(app);
  await openEditor(app, card);
  await coarse(app.page);
  await zoomIn(app);
  await dialog(app).getByRole('heading', { name: t('rangeEditor.title') }).focus();
  const head = await rectOf(dialog(app).locator('.head'));
  for (let i = 0; i < 30; i += 1) {
    await app.page.keyboard.press('Tab');
    await settle(app.page);
    const r = await app.page.evaluate(() => {
      const a = document.activeElement as HTMLElement;
      const b = a.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, inHead: !!a.closest('.head') };
    });
    if (r.inHead) continue;
    expect(r.top).toBeGreaterThanOrEqual(head.y + head.height - 0.5);
    expect(r.bottom).toBeLessThanOrEqual(520.5);
  }
});

test('T49.11: 미리보기 실패 알림은 폭 = 조작 줄 폭, 높이 = max(영상, 알림), 글자를 자르지 않는다(720×520)', async ({ app }) => {
  await app.page.setViewportSize({ width: 720, height: 520 });
  await app.open({ resolve: { [REWIND.url]: REWIND }, watch: 'error' });
  await app.page.getByLabel(t('url.label')).fill(REWIND.url);
  await app.page.getByRole('button', { name: t('common.load') }).click();
  const card = app.page.getByRole('region', { name: REWIND.meta.title });
  await openEditor(app, card);
  await dialog(app).locator('.stage').getByRole('button', { name: t('watch.start.label') }).click();
  await expect(dialog(app).getByText(t('watch.error.body'))).toBeVisible();
  await settle(app.page);
  const box = await rectOf(videobox(app));
  const row = await rectOf(controls(app));
  expect(Math.abs(box.width - row.width)).toBeLessThanOrEqual(1);
  const clipped = await videobox(app).evaluate((b) => {
    const out: string[] = [];
    for (const el of b.querySelectorAll('*')) {
      const e = el as HTMLElement;
      if (e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).overflowY !== 'visible') out.push(e.className);
    }
    const n = b.querySelector('.notice')!.getBoundingClientRect();
    const r = b.getBoundingClientRect();
    return { out, inside: n.top >= r.top - 0.5 && n.bottom <= r.bottom + 0.5, h: r.height, nh: n.height };
  });
  expect(clipped.out).toEqual([]);
  expect(clipped.inside).toBe(true);
  expect(clipped.h).toBeGreaterThanOrEqual(clipped.nh - 0.5);
});

test('T44.8: hls.js 결합 뒤 controls 없음, 보이는 지금 시각 글자 하나, 보이는 진행·탐색 막대는 타임라인 하나', async ({ app }) => {
  const card = await openCard(app);
  await openEditor(app, card);
  await openPlayer(app);
  await loadedAt(app, 75, REWIND.meta.durationSecs ?? 600);
  await expect(videoOf(app)).not.toHaveAttribute('controls');
  await expect(videoOf(app)).toHaveAttribute('tabindex', '-1');
  const n = await dialog(app).evaluate((d) => {
    const times = [...d.querySelectorAll('.editor-now [aria-hidden="true"]')].filter((e) => (e as HTMLElement).offsetParent !== null);
    const bars = d.querySelectorAll('progress, [role="progressbar"], input[type="range"]');
    return { times: times.length, bars: bars.length, groups: d.querySelectorAll('[data-timeline]').length };
  });
  expect(n).toEqual({ times: 1, bars: 0, groups: 1 });
});

test('T45.4: 찍기 ↔ 이웃 간격 ≥ 아이콘끼리 간격 + 8px(두 곳, 1366·720 × md·coarse)', async ({ app }) => {
  for (const w of [1366, 720]) {
    for (const isCoarse of [false, true]) {
      await app.page.setViewportSize({ width: w, height: w === 1366 ? 768 : 520 });
      const card = await openCard(app);
      await openEditor(app, card);
      if (isCoarse) await coarse(app.page);
      await settle(app.page);
      const g = await controls(app).locator('.editor-cluster').evaluate((c) => {
        const r = [...c.children].map((e) => e.getBoundingClientRect());
        return { s: r[1].left - r[0].right, mid: r[2].left - r[1].right, e: r[6].left - r[5].right };
      });
      expect(g.s, `${w} ${isCoarse}`).toBeGreaterThanOrEqual(g.mid + 8 - 0.5);
      expect(g.e, `${w} ${isCoarse}`).toBeGreaterThanOrEqual(g.mid + 8 - 0.5);
      await app.page.keyboard.press('Escape');
    }
  }
});

for (const scale of ['default', 'large', 'x-large'] as const) {
  test(`T45.6·T45.10 글자 ${scale}: 1366·720·600·320 × md·coarse 조작 줄 가로 넘침 0, 찍기 글자 숨김 0, 줄 수 최소·순서 = DOM 순서`, async ({ app }) => {
    for (const w of [1366, 720, 600, 320]) {
      for (const isCoarse of [false, true]) {
        await app.page.setViewportSize({ width: w, height: w === 320 ? 520 : 768 });
        const card = await openCard(app, REWIND, scale);
        await openEditor(app, card);
        if (isCoarse) await coarse(app.page);
        await settle(app.page);
        const m = await controls(app).evaluate((row) => {
          const cluster = row.querySelector('.editor-cluster') as HTMLElement;
          const kids = [...cluster.children] as HTMLElement[];
          const rects = kids.map((k) => k.getBoundingClientRect());
          const lines: number[] = [];
          for (const r of rects) if (!lines.some((y) => Math.abs(y - r.top) < 2)) lines.push(r.top);
          // 단추 폭 합(덤 간격 포함)으로 계산한 최소 줄 수: 탐욕 채움
          const cs = getComputedStyle(cluster);
          const gap = parseFloat(cs.columnGap) || 0;
          const avail = cluster.getBoundingClientRect().width;
          let need = 1;
          let used = 0;
          kids.forEach((k, i) => {
            const st = getComputedStyle(k);
            const wv = rects[i].width + parseFloat(st.marginLeft) + parseFloat(st.marginRight);
            const add = used === 0 ? wv : gap + wv;
            if (used > 0 && used + add > avail + 0.5) {
              need += 1;
              used = wv;
            } else used += add;
          });
          // DOM 순서 = 보이는 순서(위→아래, 왼→오른)
          const order = rects.map((r, i) => ({ i, y: Math.round(r.top), x: r.left })).sort((a, b) => a.y - b.y || a.x - b.x).map((o) => o.i);
          const marks = [kids[0], kids[6]].map((k) => ({ sw: k.scrollWidth, cw: k.clientWidth, text: (k.textContent ?? '').trim(), vis: k.offsetParent !== null }));
          return { sw: row.scrollWidth, cw: row.clientWidth, csw: cluster.scrollWidth, ccw: cluster.clientWidth, lines: lines.length, need, order, marks };
        });
        const tag = `${scale} ${w} ${isCoarse ? 'coarse' : 'md'}`;
        expect(m.sw, tag).toBeLessThanOrEqual(m.cw);
        expect(m.csw, tag).toBeLessThanOrEqual(m.ccw + 0.5);
        expect(m.lines, tag).toBe(m.need);
        expect(m.order, tag).toEqual([0, 1, 2, 3, 4, 5, 6]);
        expect(m.marks.map((k) => k.text), tag).toEqual([t('watch.mark.start'), t('watch.mark.end')]);
        for (const k of m.marks) {
          expect(k.vis, tag).toBe(true);
          expect(k.sw, tag).toBeLessThanOrEqual(k.cw + 0.5);
        }
        await app.page.keyboard.press('Escape');
      }
    }
  });
}

test('T47.4: 1366·720 기본 글자에서 안내 문장마다 1줄, kbd 안 키 하나', async ({ app }) => {
  for (const [w, h] of [
    [1366, 768],
    [720, 520],
  ] as const) {
    await app.page.setViewportSize({ width: w, height: h });
    const card = await openCard(app);
    await openEditor(app, card);
    await settle(app.page);
    const lines = await dialog(app).locator('.help-line').evaluateAll((ps) =>
      ps.map((p) => {
        const lh = parseFloat(getComputedStyle(p).lineHeight);
        return Math.round(p.getBoundingClientRect().height / lh);
      }),
    );
    expect(lines.length).toBe(3);
    for (const n of lines) expect(n, `${w}`).toBe(1);
    const kbds = await dialog(app).locator('.help kbd').allTextContents();
    for (const k of kbds) expect(k.trim()).toMatch(/^\S+$/);
    await app.page.keyboard.press('Escape');
  }
});

test('T50.1: 같은 창·배율에서 길이 모름 대 길이 앎 — 영상 상자 rect·패널 높이 차이 ≤ 0.5px', async ({ app }) => {
  for (const [w, h] of [
    [1366, 768],
    [720, 520],
  ] as const) {
    await app.page.setViewportSize({ width: w, height: h });
    const measure = async (v: typeof REWIND) => {
      const card = await openCard(app, v);
      await openEditor(app, card);
      await settle(app.page);
      const r = { box: await rectOf(videobox(app)), panel: await rectOf(dialog(app).locator('.panel')) };
      await app.page.keyboard.press('Escape');
      return r;
    };
    const idle = await measure(REWIND);
    const none = await measure(NO_LENGTH);
    expect(close(idle.box, none.box, 0.5), `${w} 영상 상자`).toBe(true);
    expect(Math.abs(idle.panel.height - none.panel.height), `${w} 패널`).toBeLessThanOrEqual(0.5);
  }
});

for (const [label, w, h, scale] of [
  ['720×520', 720, 520, 'default'],
  ['아주 크게 320×520(T49.15)', 320, 520, 'x-large'],
] as const) {
  test(`T50.2·T49.15 ${label}: 길이 없는 영상 → [영상 보기] → metadata 전후 영상 상자·조작 줄·구간 칸·안내 블록 ≤ 0.5px, 포커스 불변`, async ({ app }) => {
    await app.page.setViewportSize({ width: w, height: h });
    const card = await openCard(app, NO_LENGTH, scale);
    await openEditor(app, card);
    await openPlayer(app);
    await settle(app.page);
    const snap = async () => ({
      box: await rectOf(videobox(app)),
      ctl: await rectOf(controls(app)),
      start: await rectOf(start(app)),
      help: await rectOf(dialog(app).locator('.help')),
    });
    await start(app).focus();
    const before = await snap();
    await expect(dialog(app).getByRole('slider')).toHaveCount(0);
    await loadedAt(app, 10, 600);
    // 손잡이 둘 + 결합된 동안의 지금 위치 slider 하나(DC-44 ②)
    await expect(dialog(app).getByRole('slider')).toHaveCount(3);
    await settle(app.page);
    const after = await snap();
    if (scale === 'default') {
      for (const k of ['box', 'ctl', 'start', 'help'] as const) expect(close(before[k], after[k], 0.5), `${k} ${JSON.stringify(before[k])} → ${JSON.stringify(after[k])}`).toBe(true);
    } else {
      // 아주 크게 좁은 폭은 길이 모름 문장이 트랙 칸을 늘린 만큼(DC-50 ②) 아래 칸이 움직이고 레이어가 스크롤된다: 약속은 영상 상자 크기다(T49.15)
      expect(Math.abs(before.box.width - after.box.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(before.box.height - after.box.height)).toBeLessThanOrEqual(0.5);
    }
    await expect(start(app)).toBeFocused();
  });
}

test('T50.7: forced-colors에서 빈 트랙 칸은 1px CanvasText 테두리', async ({ app }) => {
  await app.page.emulateMedia({ forcedColors: 'active' });
  const card = await openCard(app, NO_LENGTH);
  await openEditor(app, card);
  const borders = await dialog(app).locator('.lanes-empty .lane').evaluateAll((ls) =>
    ls.map((l) => {
      const s = getComputedStyle(l);
      return { w: s.borderTopWidth, style: s.borderTopStyle, color: s.borderTopColor };
    }),
  );
  expect(borders).toHaveLength(2);
  const canvasText = await app.page.evaluate(() => {
    const p = document.createElement('span');
    p.style.color = 'CanvasText';
    document.body.append(p);
    const c = getComputedStyle(p).color;
    p.remove();
    return c;
  });
  for (const b of borders) expect(b).toEqual({ w: '1px', style: 'solid', color: canvasText });
  // 문장은 두 트랙 경계에 걸치므로 글자 상자가 Canvas 면으로 경계선을 덮는다(밑줄처럼 보이지 않게, M15 리뷰 처리). 상자는 글자 폭만이라 경계선은 양옆에 남는다
  const lack = await dialog(app).locator('.lack').evaluate((p) => {
    const lanes = p.parentElement!.getBoundingClientRect();
    return { bg: getComputedStyle(p).backgroundColor, w: p.getBoundingClientRect().width, lanesW: lanes.width };
  });
  const canvas = await app.page.evaluate(() => {
    const p = document.createElement('span');
    p.style.backgroundColor = 'Canvas';
    document.body.append(p);
    const c = getComputedStyle(p).backgroundColor;
    p.remove();
    return c;
  });
  expect(lack.bg).toBe(canvas);
  expect(lack.w).toBeLessThan(lack.lanesW - 1);
});

test('T45.9(자동 부분): Tab으로 찍기 단추에 닿아 Enter로 찍는다', async ({ app }) => {
  const card = await openCard(app);
  await openEditor(app, card);
  await openPlayer(app);
  await loadedAt(app, 42, REWIND.meta.durationSecs ?? 600);
  await dialog(app).getByRole('heading', { name: t('rangeEditor.title') }).focus();
  for (let i = 0; i < 30 && !(await markStart(app).evaluate((e) => e === document.activeElement)); i += 1) await app.page.keyboard.press('Tab');
  await expect(markStart(app)).toBeFocused();
  await app.page.keyboard.press('Enter');
  await expect(start(app)).toHaveValue('0:00:42');
  await markEnd(app).focus();
  await loadedAt(app, 50);
  await app.page.keyboard.press('Enter');
  await expect(end(app)).toHaveValue('0:00:50');
});

// ---- M15 리뷰 처리 ----

/** 페이지 안 대비 계산(WCAG 상대 휘도). 칠한 면은 투명이 아닐 때까지 위로 올라가 찾는다 */
const CONTRAST_SRC = `(() => {
  const parse = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => { const x = lum(parse(a)), y = lum(parse(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // 반투명 면은 건너뛰지 않고 아래 면 위에 합성한다: Linux 강제 색에서 눌린 면이 rgba(…, 0.8)이라 건너뛰면 흰 바탕으로 잘못 재서 대비 1이 나왔다
  const bg = (el) => { const layers = []; let base = { r: 255, g: 255, b: 255 }; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0.99) { base = c; break; } if (c.a > 0) layers.push(c); } for (const l of layers.reverse()) base = { r: l.r * l.a + base.r * (1 - l.a), g: l.g * l.a + base.g * (1 - l.a), b: l.b * l.a + base.b * (1 - l.a) }; return 'rgb(' + base.r + ', ' + base.g + ', ' + base.b + ')'; };
  return { ratio, bg, parse };
})()`;

test('T44.4: 결합된 동안 지금 위치 slider 하나 — 값·이름·키(←/→·Home/End)·크기 ≥ 24×24', async ({ app }) => {
  const card = await openCard(app);
  await openEditor(app, card);
  await openPlayer(app);
  // 결합 전에는 없다(손잡이 둘뿐)
  await expect(dialog(app).getByRole('slider')).toHaveCount(2);
  const L = REWIND.meta.durationSecs ?? 600;
  await loadedAt(app, 75, L);
  const pos = dialog(app).getByRole('slider', { name: t('rangeEditor.position.label'), exact: true });
  await expect(pos).toHaveCount(1);
  await expect(dialog(app).getByRole('slider')).toHaveCount(3);
  await expect(pos).toHaveAttribute('aria-valuemin', '0');
  await expect(pos).toHaveAttribute('aria-valuenow', '75');
  await expect(pos).toHaveAttribute('aria-valuetext', t('rangeEditor.position.value', { current: formatClockLong(75), total: formatClockLong(L) }));
  await expect(pos).toHaveAttribute('aria-valuemax', String(L));
  // 이름이 손잡이와 다르다
  expect(t('rangeEditor.position.label')).not.toBe(t('range.start'));
  expect(t('rangeEditor.position.label')).not.toBe(t('range.end'));
  const b = await rectOf(pos);
  expect(b.width).toBeGreaterThanOrEqual(24);
  expect(b.height).toBeGreaterThanOrEqual(24);
  const now = () => videoOf(app).evaluate((v: HTMLVideoElement) => v.currentTime);
  await pos.focus();
  await app.page.keyboard.press('ArrowRight');
  expect(await now()).toBe(80);
  await app.page.keyboard.press('ArrowLeft');
  await app.page.keyboard.press('ArrowLeft');
  expect(await now()).toBe(70);
  await app.page.keyboard.press('Home');
  expect(await now()).toBe(0);
  await app.page.keyboard.press('End');
  expect(await now()).toBe(L);
  await expect(pos).toBeFocused();
  // Tab 정지점이다(손잡이 둘 앞)
  await dialog(app).getByRole('heading', { name: t('rangeEditor.title') }).focus();
  const order: string[] = [];
  for (let i = 0; i < 40; i += 1) {
    await app.page.keyboard.press('Tab');
    const n = await app.page.evaluate(() => (document.activeElement?.getAttribute('role') === 'slider' ? document.activeElement.getAttribute('aria-label') : null));
    if (n && !order.includes(n)) order.push(n);
  }
  expect(order).toEqual([t('rangeEditor.position.label'), t('range.start'), t('range.end')]);
  await app.axe('구간 편집(지금 위치 slider)');
});

test('T44.4: 확대해 지금 위치가 보이는 범위 밖이어도 slider는 남고(가장자리), 키로 옮기면 범위가 따라간다', async ({ app }) => {
  const card = await openCard(app);
  await openEditor(app, card);
  await openPlayer(app);
  await loadedAt(app, 0, REWIND.meta.durationSecs ?? 600);
  await zoomIn(app);
  const pos = dialog(app).getByRole('slider', { name: t('rangeEditor.position.label'), exact: true });
  await pos.focus();
  await app.page.keyboard.press('End');
  await expect(pos).toHaveCount(1);
  await expect(pos).toBeFocused();
  await expect(pos).toHaveAttribute('data-placement', 'inside');
});

for (const mode of ['light', 'dark', 'forced'] as const) {
  test(`T44.7 ${mode}: 소리 끄기 켜짐·꺼짐 — 아이콘 모양이 다르고 아이콘·눌림 테두리가 이웃 면과 ≥ 3:1`, async ({ app }) => {
    await app.page.emulateMedia(mode === 'forced' ? { forcedColors: 'active' } : { colorScheme: mode });
    const card = await openCard(app);
    await openEditor(app, card);
    await openPlayer(app);
    await loadedAt(app, 10, 600);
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
    await app.page.mouse.move(0, 0);
    const off = await look();
    await mute.click();
    await app.page.mouse.move(0, 0);
    const on = await look();
    expect(off.pressed).toBe('false');
    expect(on.pressed).toBe('true');
    expect(on.shape).not.toBe(off.shape);
    expect(off.icon, `off icon ${JSON.stringify(off.colors)}`).toBeGreaterThanOrEqual(3);
    expect(on.icon, `on icon ${JSON.stringify(on.colors)}`).toBeGreaterThanOrEqual(3);
    if (on.border != null) expect(on.border, 'on border').toBeGreaterThanOrEqual(3);
  });
}

for (const [w, h] of [
  [1366, 768],
  [720, 520],
  [320, 231],
] as const) {
  test(`T43.1 ${w}×${h}: 편집 층 상자 = 뷰포트(±0px), 배경 alpha 1, 층 아래 요소가 elementFromPoint로 잡히는 점 0`, async ({ app }) => {
    await app.page.setViewportSize({ width: w, height: h });
    const card = await openCard(app);
    await openEditor(app, card);
    await settle(app.page);
    const r = await dialog(app).evaluate((d, src) => {
      const c = (0, eval)(src);
      const b = d.getBoundingClientRect();
      const leaks: string[] = [];
      for (let x = 1; x < innerWidth; x += Math.max(8, Math.floor(innerWidth / 40)))
        for (let y = 1; y < innerHeight; y += Math.max(8, Math.floor(innerHeight / 30))) {
          const e = document.elementFromPoint(x, y);
          if (e && !d.contains(e)) leaks.push(`${x},${y}:${e.tagName}.${e.className}`);
        }
      return { b: [b.left, b.top, b.width, b.height], vp: [0, 0, innerWidth, innerHeight], alpha: c.parse(getComputedStyle(d).backgroundColor).a, leaks: leaks.slice(0, 5) };
    }, CONTRAST_SRC);
    expect(r.b, `${w}×${h}`).toEqual(r.vp);
    expect(r.alpha, `${w}×${h}`).toBe(1);
    expect(r.leaks, `${w}×${h}`).toEqual([]);
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`T47.10 ${scheme}: 시작·끝 칸 자리표시 글자 대비 ≥ 4.5:1`, async ({ app }) => {
    await app.page.emulateMedia({ colorScheme: scheme });
    const card = await openCard(app);
    await openEditor(app, card);
    for (const f of [start(app), end(app)]) {
      const ratio = await f.evaluate((i, src) => {
        const c = (0, eval)(src);
        return c.ratio(getComputedStyle(i, '::placeholder').color, c.bg(i));
      }, CONTRAST_SRC);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
}

/** 칸·`~`·라벨 상자들(기준선 맞춤 판정용) */
async function rangeRow(app: App) {
  return dialog(app).locator('.groups').evaluate((g) => {
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, r: r.right, b: r.bottom };
    };
    const [s, e] = [...g.querySelectorAll('input')].map(box);
    const tilde = box([...g.querySelectorAll('[aria-hidden="true"]')].find((x) => x.textContent === '~')!);
    return { s, e, tilde };
  });
}

for (const [label, vp, scale] of [
  ['아주 크게 320×520', { width: 320, height: 520 }, 'x-large'],
  ['기본 320×231', { width: 320, height: 231 }, 'default'],
  ['아주 크게 720×520', { width: 720, height: 520 }, 'x-large'],
] as const) {
  test(`구간 칸(M15 리뷰 D3) ${label}: \`~\`는 시작 칸과 같은 줄에 붙고, 감기면 시작·끝 칸 왼쪽 끝이 맞는다`, async ({ app }) => {
    await app.page.setViewportSize(vp);
    const card = await openCard(app, REWIND, scale);
    await openEditor(app, card);
    await settle(app.page);
    const r = await rangeRow(app);
    // `~`가 시작 칸 줄 안(세로로 겹침)이고 시작 칸 오른쪽에 있다
    expect(r.tilde.y).toBeGreaterThanOrEqual(r.s.y - 0.5);
    expect(r.tilde.b).toBeLessThanOrEqual(r.s.b + 0.5);
    expect(r.tilde.x).toBeGreaterThanOrEqual(r.s.r - 0.5);
    // 끝 칸이 다음 줄로 감겼으면 두 칸 왼쪽 끝이 같다
    if (r.e.y >= r.s.b - 0.5) expect(Math.abs(r.e.x - r.s.x)).toBeLessThanOrEqual(1);
  });
}

test('좁은 레이아웃 조작 줄(M15 리뷰): 아주 크게 1366에서 시각·전체 길이가 영상 상자와 묶음 폭 밖으로 떨어지지 않는다', async ({ app }) => {
  const card = await openCard(app, REWIND, 'x-large');
  await openEditor(app, card);
  await settle(app.page);
  const v = await rectOf(videobox(app));
  const row = await rectOf(controls(app));
  const cl = await rectOf(controls(app).locator('.editor-cluster'));
  const lo = Math.min(v.x, cl.x);
  const hi = Math.max(v.x + v.width, cl.x + cl.width);
  expect(row.x).toBeGreaterThanOrEqual(lo - 1);
  expect(row.x + row.width).toBeLessThanOrEqual(hi + 1);
  // 영상 상자와 가운데가 같다
  expect(Math.abs(row.x + row.width / 2 - (v.x + v.width / 2))).toBeLessThanOrEqual(1);
});

test('T49.11(보이는 알림): 실패 알림 상자 자체의 폭이 조작 줄 폭과 같고 가운데가 맞는다(720×520)', async ({ app }) => {
  await app.page.setViewportSize({ width: 720, height: 520 });
  await app.open({ resolve: { [REWIND.url]: REWIND }, watch: 'error' });
  await app.page.getByLabel(t('url.label')).fill(REWIND.url);
  await app.page.getByRole('button', { name: t('common.load') }).click();
  const card = app.page.getByRole('region', { name: REWIND.meta.title });
  await openEditor(app, card);
  await dialog(app).locator('.stage').getByRole('button', { name: t('watch.start.label') }).click();
  await expect(dialog(app).getByText(t('watch.error.body'))).toBeVisible();
  await settle(app.page);
  const n = await rectOf(videobox(app).locator('.notice').first());
  const row = await rectOf(controls(app));
  expect(Math.abs(n.width - row.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(n.x - row.x)).toBeLessThanOrEqual(1);
});

// UI 개편 M16(DC-46 ④) T46.12: [전체 보기]가 나타나고 사라져도 [구간 반복하기]의 x가 움직이지 않는다(≤ 0.5px)
for (const [w, h] of [
  [1366, 768],
  [720, 520],
] as const)
  test(`T46.12 ${w}×${h}: [전체 보기] 나타남·사라짐에서 [구간 반복하기] x 변화 ≤ 0.5px`, async ({ app }) => {
    await app.page.setViewportSize({ width: w, height: h });
    const card = await openCard(app);
    await openEditor(app, card);
    await settle(app.page);
    const loop = dialog(app).getByRole('button', { name: t('watch.range.loop.label') });
    const fit = dialog(app).getByRole('button', { name: t('rangeEditor.fit.label') });
    await expect(fit).toHaveCount(0);
    const base = await rectOf(loop);
    await zoomIn(app);
    await expect(fit).toBeVisible();
    const zoomed = await rectOf(loop);
    expect(Math.abs(zoomed.x - base.x), '나타남').toBeLessThanOrEqual(0.5);
    await fit.click();
    await expect(fit).toHaveCount(0);
    await settle(app.page);
    const back = await rectOf(loop);
    expect(Math.abs(back.x - base.x), '사라짐').toBeLessThanOrEqual(0.5);
    // 사라질 때 포커스는 시간 영역(body로 떨어지지 않는다, T46.11 실제 배치)
    expect(await app.page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('group');
  });

test('R49-2(검증 v1 visual2-2): 미리보기 실패여도 아래 패널 위끝·아래끝이 재생 전과 같다(1366·720, 패널이 올라가고 창 바닥이 비지 않는다)', async ({ app }) => {
  for (const [w, h] of [
    [1366, 768],
    [720, 520],
  ] as const) {
    await app.page.setViewportSize({ width: w, height: h });
    await app.open({ resolve: { [REWIND.url]: REWIND }, watch: 'error' });
    await app.page.getByLabel(t('url.label')).fill(REWIND.url);
    await app.page.getByRole('button', { name: t('common.load') }).click();
    const card = app.page.getByRole('region', { name: REWIND.meta.title });
    await openEditor(app, card);
    await settle(app.page);
    const panel = dialog(app).locator('.panel');
    const before = await rectOf(panel);
    await dialog(app).locator('.stage').getByRole('button', { name: t('watch.start.label') }).click();
    await expect(dialog(app).getByText(t('watch.error.body'))).toBeVisible();
    await settle(app.page);
    const after = await rectOf(panel);
    expect(Math.abs(after.y - before.y), `${w} 패널 위끝`).toBeLessThanOrEqual(1);
    expect(Math.abs(after.y + after.height - (before.y + before.height)), `${w} 패널 아래끝`).toBeLessThanOrEqual(1);
    await app.page.keyboard.press('Escape');
  }
});

// MV1 캡처 리뷰 1-2: 320 폭에서 [구간 지우기]가 시작 칸 `~` 뒤(첫 줄 오른쪽)로 올라가 '시작 ~ 구간 지우기 / 끝'으로 읽히고 Tab 순서(시작 → 끝 →
// 단추)와 보이는 순서가 어긋났다. 좁은 레이아웃(폭 600 미만·아주 크게)에서 단추는 늘 끝 칸 아래 자기 줄 끝이다(.fieldrow-pair)
for (const c of [
  { name: '320×256', vp: { width: 320, height: 256 }, scale: 'default' as Scale, below: true },
  { name: '320×231 아주 크게', vp: { width: 320, height: 231 }, scale: 'x-large' as Scale, below: true },
  { name: '1366×768 아주 크게', vp: { width: 1366, height: 768 }, scale: 'x-large' as Scale, below: true },
]) {
  test(`[구간 지우기]의 보이는 순서 = DOM 순서(${c.name}): 좁은 레이아웃은 끝 칸 아래 줄 끝`, async ({ app }) => {
    await app.page.setViewportSize(c.vp);
    const card = await openCard(app, REWIND, c.scale);
    await openEditor(app, card);
    await settle(app.page);
    const s = await rectOf(start(app));
    const e = await rectOf(end(app));
    const b = await rectOf(clearBtn(app));
    const row = await rectOf(clearBtn(app).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " fieldrow ")][1]'));
    // 단추는 시작 칸 줄 옆에 있지 않다: 끝 칸이 다음 줄이면 단추 윗변 ≥ 끝 칸 윗변
    if (e.y > s.y + s.height - 1) expect(b.y, '단추가 끝 칸 줄보다 위').toBeGreaterThanOrEqual(e.y - 0.5);
    if (c.below) expect(b.y, '아래 줄').toBeGreaterThanOrEqual(e.y + e.height - 0.5);
    else expect(b.y < e.y + e.height && b.y + b.height > e.y, '끝 칸과 같은 줄').toBe(true);
    // 줄 끝
    expect(Math.abs(row.x + row.width - (b.x + b.width)), '줄 끝').toBeLessThanOrEqual(1);
  });
}
