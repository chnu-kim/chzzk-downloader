// 다운로드 창의 [구간](docs/design/system/patterns.md §6.6, components.md §2.49): 열기(요청 0) → 재생 단추 → hls.js → 찍기·손잡이·I/O·칸 ↑/↓ →
// [구간 다운로드] 요청의 range. 확대·범위 막대·조작 줄·반복, 좁은 창·큰 글자. 화면 글자는 모두 e2e/copy.ts(copy deck)에서 가져온다.
// Playwright chromium은 실제 재생을 하지 않는다(§10): playlist 응답은 가짜이고, 메타데이터가 읽힌 상태는 스크립트로 만든다.
import type { Locator, Page } from '@playwright/test';
import { resolved } from '../src/test/fixtures';
import { formatClock } from '../src/lib/format/duration';
import { t } from './copy';
import {
  HLS_SRC,
  blocked,
  button,
  choose,
  coarse,
  controls,
  dialogOf,
  enabled,
  field,
  go,
  handle,
  holdPlaylist,
  leave,
  length,
  load,
  mark,
  nowOf,
  overflowX,
  playStart,
  rectOf,
  requests,
  seek,
  setTimes,
  settle,
  stage,
  tickTo,
  track,
  video,
  zoomIn,
} from './download-window';
import { expect, openDownload, test, type App } from './fixtures';
import type { Scenario } from './mock/backend';

const REWIND = resolved();
const TITLE = REWIND.meta.title;
const DURATION = REWIND.meta.durationSecs!;

/** 응답을 쥐고 있다가 놓는다. 놓으면 200이지만 playlist가 아니다: 브라우저 console.error 없이 hls.js만 치명 오류로 간다 */
function gatePlaylist(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const seen: string[] = [];
  void page.route(HLS_SRC, async (route) => {
    seen.push(route.request().url());
    await gate;
    await route.fulfill({ status: 200, contentType: 'application/vnd.apple.mpegurl', body: 'not a playlist' });
  });
  return { release, seen };
}

/** 창을 열고 [구간]을 고른다 */
async function open(app: App, extra: Scenario = {}) {
  await app.open({ resolve: { [REWIND.url]: REWIND }, watchSrc: HLS_SRC, ...extra });
  await openDownload(app, REWIND.url);
  await enabled(app);
  await choose(app, 'range');
}
/** 영상까지 연다. 메타데이터는 아직이다 */
async function openPlayer(app: App) {
  await holdPlaylist(app.page);
  await open(app);
  await playStart(app, TITLE).click();
  await expect(video(app)).toBeVisible();
}

/** 제목에서 시작해 Tab을 눌러 `target`에 닿는지 본다(Tab 순서·창의 Tab 돌리기를 거친다). 닿으면 보이는지도 본다 */
async function tabTo(app: App, target: Locator) {
  await dialogOf(app).getByRole('heading', { name: TITLE }).focus();
  for (let i = 0; i < 60; i += 1) {
    await app.page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement)) {
      await expect(target).toBeInViewport({ ratio: 0.99 });
      return;
    }
  }
  throw new Error('Tab으로 닿지 않았다');
}

test('창을 열고 [구간]을 고르기만 해서는 요청이 없고, 재생 단추를 누르면 hls.js가 playlist를 읽는다', async ({ app }) => {
  const held = gatePlaylist(app.page);
  await app.open({ resolve: { [REWIND.url]: REWIND }, watchSrc: HLS_SRC });
  await openDownload(app, REWIND.url);
  await expect(dialogOf(app).getByRole('heading', { level: 2, name: TITLE })).toBeFocused();
  await enabled(app);
  await choose(app, 'range');
  expect(await app.args('watch_open')).toEqual([]);
  await app.axe('구간(열기 직후)', '[role=dialog]');

  await playStart(app, TITLE).click();
  const v = video(app);
  await expect(v).toBeVisible();
  await expect(v).toHaveAttribute('aria-label', t('watch.player.a11y', { title: TITLE }));
  // MSE로 붙이므로 video의 src는 playlist 주소가 아니라 hls.js가 만든 blob 주소다(CSP media-src blob:)
  const src = await v.getAttribute('src');
  expect(src === null || src.startsWith('blob:')).toBe(true);
  expect(await app.args('watch_open')).toEqual([{ url: REWIND.url, content: REWIND.content }]);
  await expect.poll(() => held.seen.length).toBeGreaterThan(0);
  await app.axe('구간(영상 보기)', '[role=dialog]');

  // playlist가 깨져 있으면(치명 오류) 한 문구의 실패 안내와 세션 닫기
  held.release();
  await expect(dialogOf(app).getByRole('alert')).toContainText(t('watch.error.body'), { timeout: 15_000 });
  await expect(v).toHaveCount(0);
  await expect.poll(() => app.args('watch_close')).toEqual([{ id: 'a'.repeat(32) }]);
  // 실패해도 타임라인과 칸은 남아 계속 고칠 수 있다
  await expect(dialogOf(app).getByRole('slider')).toHaveCount(3);
  await setTimes(app, '0:10:00', '0:20:00');
  await enabled(app);
  await app.axe('구간(미리보기 실패)', '[role=dialog]');
});

test('Esc는 창을 닫고 세션도 닫는다. 초점은 주소 칸으로 돌아간다', async ({ app }) => {
  await openPlayer(app);
  await app.page.keyboard.press('Escape');
  await expect(dialogOf(app)).toHaveCount(0);
  await expect(app.page.locator('#url-input')).toBeFocused();
  await expect.poll(() => app.args('watch_close')).toEqual([{ id: 'a'.repeat(32) }]);
});

test('찍은 시각이 칸을 채우고, 그대로 받기 요청의 range가 된다', async ({ app }) => {
  await openPlayer(app);
  // 메타데이터가 읽히기 전에는 영상을 움직일 수 없어 조작 줄이 모두 꺼져 있다(PS12)
  for (const b of await controls(app).getByRole('button').all()) await expect(b).toBeDisabled();
  await app.axe('구간(영상이 읽히기 전)', '[role=dialog]');

  await load(app, 600.7, DURATION);
  for (const b of await controls(app).getByRole('button').all()) await expect(b).toBeEnabled();
  await mark(app, 'start').click();
  await tickTo(app, 1200.1);
  await mark(app, 'end').click();
  await expect(field(app, 'start')).toHaveValue('0:10:00');
  await expect(field(app, 'end')).toHaveValue('0:20:00');
  await enabled(app);
  await app.axe('구간(찍은 구간)', '[role=dialog]');

  await enabled(app);
  await go(app).click();
  await expect.poll(async () => (await requests(app)).map((r) => r.range)).toEqual([{ startMs: 600000, endMs: 1200000 }]);
});

test('영상을 열기 전에도 타임라인과 칸이 있고 처음에는 양 끝이다. 손잡이를 키로 옮기면 그때 한 번만 영상을 연다', async ({ app }) => {
  await holdPlaylist(app.page);
  await open(app);
  for (const side of ['start', 'end'] as const) await expect(handle(app, side)).toHaveCount(1);
  await expect(field(app, 'start')).toHaveValue('0:00:00');
  await expect(field(app, 'end')).toHaveValue('3:12:45');
  await expect(length(app)).toHaveText('3:12:45');
  await app.axe('구간(재생 전)', '[role=dialog]');
  expect(await app.args('watch_open')).toEqual([]);

  await handle(app, 'start').press('ArrowRight');
  await expect(field(app, 'start')).toHaveValue('0:00:01');
  await expect(length(app)).toHaveText('3:12:44');
  await handle(app, 'start').press('ArrowRight');
  await expect(field(app, 'start')).toHaveValue('0:00:02');
  await expect.poll(() => app.args('watch_open')).toHaveLength(1);
  // 칸을 비우면 그 끝으로 돌아간다
  await setTimes(app, '', '');
  await expect(field(app, 'start')).toHaveValue('0:00:00');
  await blocked(app);
});

test('손잡이를 끌거나 키로 옮기면 칸이 바뀌고 그 값이 받기 요청의 range가 된다', async ({ app }) => {
  await openPlayer(app);
  await load(app, 0, DURATION);
  await app.axe('구간(손잡이)', '[role=dialog]');

  // 시작 손잡이를 마우스로 막대 가운데까지 끈다(pointer capture가 실제 브라우저에서 도는지 본다).
  // 손잡이의 누름 자리는 바깥쪽(시작은 왼쪽)으로 더 넓다: 보이는 몸통 왼쪽 밖을 누른다
  const tb = await rectOf(track(app));
  const hb = await rectOf(handle(app, 'start'));
  const face = await rectOf(handle(app, 'start').locator('.face'));
  expect(face.x - hb.x).toBeGreaterThan(4);
  const y = hb.y + hb.height / 2;
  await app.page.mouse.move(face.x - 4, y);
  await app.page.mouse.down();
  // 창 밖으로 벗어나도 놓치지 않는다
  await app.page.mouse.move(tb.x + tb.width / 4, y + 200, { steps: 4 });
  await app.page.mouse.move(tb.x + tb.width / 2, y, { steps: 6 });
  await app.page.mouse.up();
  await expect(field(app, 'start')).not.toHaveValue('0:00:00');
  await expect(field(app, 'end')).toHaveValue('3:12:45');
  const startValue = await field(app, 'start').inputValue();
  const [h, m, sec] = startValue.split(':').map(Number);
  const secs = h * 3600 + m * 60 + sec;
  // 잡은 자리와 손잡이의 어긋남(잡은 점은 몸통 왼쪽 밖)은 끄는 내내 그대로다: 옮긴 거리만큼 옮겨 간다(두 픽셀 안)
  const ax = await rectOf(dialogOf(app).locator('.axis'));
  const want = ((tb.x + tb.width / 2 - (face.x - 4)) / ax.width) * DURATION;
  expect(Math.abs(secs - want)).toBeLessThan((DURATION / ax.width) * 2);

  // 끝 손잡이: Shift+←(−10초) 두 번
  await handle(app, 'end').press('Shift+ArrowLeft');
  await handle(app, 'end').press('Shift+ArrowLeft');
  await expect(field(app, 'end')).toHaveValue('3:12:25');

  await enabled(app);
  await go(app).click();
  await expect.poll(async () => (await requests(app)).map((r) => r.range)).toEqual([{ startMs: secs * 1000, endMs: 11545000 }]);
});

test('타임라인을 누른 뒤 I·O 키로 시작·끝을 찍으면 칸이 채워진다', async ({ app }) => {
  await openPlayer(app);
  await load(app, 0, DURATION);
  const tb = await rectOf(track(app));
  const y = tb.y + tb.height / 2;
  const now = async () => Math.floor(await nowOf(app));

  // 막대를 누르면 그 시각으로 가고, 초점은 지금 위치가 받아 I가 바로 동작한다(V8)
  await app.page.mouse.click(tb.x + tb.width * 0.25, y);
  await expect(seek(app)).toBeFocused();
  const a = await now();
  expect(a).toBeGreaterThan(0);
  await app.page.keyboard.press('i');
  await expect(field(app, 'start')).toHaveValue(formatClock(a));

  await app.page.mouse.click(tb.x + tb.width * 0.5, y);
  const b = await now();
  expect(b).toBeGreaterThan(a);
  await app.page.keyboard.press('o');
  await expect(field(app, 'end')).toHaveValue(formatClock(b));
});

test('칸 ↑/↓가 칸을 고치고, 칸을 고친 뒤 빠져나가면 영상이 그 시각으로 간다', async ({ app }) => {
  await openPlayer(app);
  await load(app, 0, DURATION);
  const now = async () => Math.floor(await nowOf(app));

  await field(app, 'start').fill('0:10:00');
  expect(await now()).toBe(0);
  await field(app, 'start').press('Tab');
  await expect.poll(now).toBe(600);

  // ↑/↓: 칸이 1초씩 바뀌고 영상도 따라간다
  await field(app, 'start').press('ArrowUp');
  await expect(field(app, 'start')).toHaveValue('0:10:01');
  await expect.poll(now).toBe(601);
  await field(app, 'end').press('ArrowDown');
  await expect(field(app, 'end')).toHaveValue('3:12:44');
  await expect(length(app)).toHaveText('3:02:43');
  await enabled(app);
  await app.axe('구간(칸 ↑/↓와 구간 길이)', '[role=dialog]');

  await enabled(app);
  await go(app).click();
  await expect.poll(async () => (await requests(app)).map((r) => r.range)).toEqual([{ startMs: 601000, endMs: 11564000 }]);
});

test('Mod+Enter는 [다운로드]다: 구간을 안 정했으면 시작 칸으로 가고, 한 번 누르면 한 번만 넣으며, 창이 닫힌 뒤에는 아무것도 넣지 않는다', async ({ app }) => {
  await open(app);
  await app.page.keyboard.press('Control+Enter');
  await expect(field(app, 'start')).toBeFocused();
  expect(await requests(app)).toEqual([]);
  await choose(app, 'whole');
  await enabled(app);
  await app.page.keyboard.press('Control+Enter');
  await expect(dialogOf(app)).toHaveCount(0);
  await expect(app.page.locator('#url-input')).toBeFocused();
  await app.page.keyboard.press('Control+Enter');
  // 실제 사용자 이벤트에서는 리스너 하나가 끝날 때마다 microtask가 돌아 깃발이 먼저 내려간다(jsdom 동기 디스패치로는 못 본다, RE15)
  await app.page.waitForTimeout(400);
  expect(await requests(app)).toHaveLength(1);
});

for (const [label, size, scale] of [
  ['720×520', { width: 720, height: 520 }, 'default'],
  ['320×231', { width: 320, height: 231 }, 'default'],
  ['큰 글자(x-large) 720×520', { width: 720, height: 520 }, 'x-large'],
] as const) {
  test(`${label}에서도 바닥의 두 단추가 뷰포트 안에 있고 가로 스크롤이 없으며, 두 시각 칸에 Tab으로 닿는다`, async ({ app }) => {
    await app.page.setViewportSize(size);
    await open(app, { settings: { textScale: scale } });
    await expect(leave(app)).toBeInViewport({ ratio: 0.99 });
    await expect(go(app)).toBeInViewport({ ratio: 0.99 });
    expect(await overflowX(app)).toBeLessThanOrEqual(0);
    await tabTo(app, field(app, 'start'));
    await tabTo(app, field(app, 'end'));
    await app.axe(`구간(${label})`, '[role=dialog]');
  });
}

for (const key of ['Tab', 'Shift+Tab'] as const) {
  test(`320×231에서 ${key}으로 도는 동안 초점이 간 것이 바닥 단추 줄 밑에 가리지 않는다(WCAG 2.4.11)`, async ({ app }) => {
    await app.page.setViewportSize({ width: 320, height: 231 });
    await open(app);
    const seen = new Set<string>();
    for (let i = 0; i < 24; i += 1) {
      await app.page.keyboard.press(key);
      await settle(app.page);
      const r = await app.page.evaluate(() => {
        const a = document.activeElement as HTMLElement;
        const b = a.getBoundingClientRect();
        const foot = document.querySelector('.download-foot')!.getBoundingClientRect();
        const x = (Math.max(0, b.left) + Math.min(innerWidth, b.right)) / 2;
        return { name: a.getAttribute('aria-label') ?? a.id ?? a.textContent, inFoot: !!a.closest('.download-foot'), top: b.top, shown: Math.min(b.bottom, foot.top) - Math.max(b.top, 0), height: b.height, x };
      });
      seen.add(r.name ?? '');
      if (r.inFoot) continue;
      // 바닥 줄 위로 남은 자리보다 큰 것은 다 보일 수 없다: 그때도 절반은 보인다
      expect(r.shown, `${r.name} 보이는 높이`).toBeGreaterThanOrEqual(Math.min(r.height - 1, r.height / 2 + 1));
    }
    expect(seen.size, '여러 요소를 지났다').toBeGreaterThan(8);
  });
}

// ---- 확대·이동·범위 막대·화면 밖 손잡이 ----
const scrollbar = (app: App) => dialogOf(app).getByRole('scrollbar', { name: t('rangeEditor.viewport.label') });
const zoomOut = (app: App) => button(app, t('download.zoomOut'));
const zoomInButton = (app: App) => button(app, t('download.zoomIn'));

/** 트랙 위로 마우스를 옮기고 Ctrl+휠로 확대한다(휠 리스너가 passive:false라 페이지 확대로 새지 않는다) */
async function ctrlWheel(app: App, deltaY: number, at = 0.5) {
  await track(app).scrollIntoViewIfNeeded();
  const tb = await rectOf(track(app));
  await app.page.mouse.move(tb.x + tb.width * at, tb.y + tb.height / 2);
  await app.page.keyboard.down('Control');
  await app.page.mouse.wheel(0, deltaY);
  await app.page.keyboard.up('Control');
}

test('Ctrl+휠로 커서를 중심으로 확대하면 범위 막대가 나오고 [축소]가 켜지며, 휠로 이동하고, [축소]·0 키로 돌아온다', async ({ app }) => {
  await open(app);
  await expect(scrollbar(app)).toHaveCount(0);
  await expect(zoomOut(app)).toHaveAttribute('aria-disabled', 'true');

  await ctrlWheel(app, -300);
  await expect(scrollbar(app)).toBeVisible();
  await expect(zoomOut(app)).not.toHaveAttribute('aria-disabled', 'true');
  const text0 = await scrollbar(app).getAttribute('aria-valuetext');

  // 휠(수식 키 없음)은 이동이다
  await app.page.mouse.wheel(0, 200);
  await expect.poll(() => scrollbar(app).getAttribute('aria-valuetext')).not.toBe(text0);
  await app.axe('구간(확대)', '[role=dialog]');

  await expect(async () => {
    await zoomOut(app).click({ timeout: 500 });
    await expect(scrollbar(app)).toHaveCount(0, { timeout: 200 });
  }).toPass();
  await expect(zoomOut(app)).toHaveAttribute('aria-disabled', 'true');
  await expect(zoomOut(app)).toBeFocused();

  // 키: 타임라인에 초점을 두고 + 로 확대, 0 으로 전체
  await seek(app).focus();
  await app.page.keyboard.press('+');
  await expect(scrollbar(app)).toBeVisible();
  await app.page.keyboard.press('0');
  await expect(scrollbar(app)).toHaveCount(0);
  await zoomInButton(app).click();
  await expect(scrollbar(app)).toBeVisible();
});

test('트랙을 두 번 누르면 그 자리를 중심으로 확대한다', async ({ app }) => {
  await holdPlaylist(app.page);
  await open(app);
  const tb = await rectOf(track(app));
  await app.page.mouse.dblclick(tb.x + tb.width * 0.25, tb.y + tb.height / 2);
  await expect(scrollbar(app)).toBeVisible();
  // 누른 자리(전체의 4분의 1)가 보이는 범위에서도 같은 자리에 있다
  const [from, to] = await dialogOf(app).evaluate((d) => {
    const th = d.querySelector('.bar .thumb')!.getBoundingClientRect();
    const bar = d.querySelector('.bar')!.getBoundingClientRect();
    return [(th.left - bar.left) / bar.width, (th.right - bar.left) / bar.width];
  });
  expect(to - from).toBeLessThan(0.99);
  expect((0.25 - from) / (to - from)).toBeCloseTo(0.25, 1);
});

/** 범위 막대의 끝 시각(낭독 글에서) */
const endOf = async (app: App) => ((await scrollbar(app).getAttribute('aria-valuetext')) ?? '').split('부터 ')[1];
/** 보이는 엄지의 왼쪽 가장자리를 `dx`만큼 끈다 */
async function dragLeftEdge(app: App, dx: number) {
  const eb = await rectOf(dialogOf(app).locator('.edge[data-edge="start"]'));
  const [x, y] = [eb.x + eb.width / 2, eb.y + eb.height / 2];
  await app.page.mouse.move(x, y);
  await app.page.mouse.down();
  await app.page.mouse.move(x + dx, y, { steps: 6 });
  await app.page.mouse.up();
}

test('범위 막대: 엄지를 끌어 이동하고, 키로 움직이며, 가장자리를 끌어 폭을 바꾼다', async ({ app }) => {
  await open(app);
  await ctrlWheel(app, -600);
  const sb = scrollbar(app);
  await expect(sb).toBeVisible();
  const value = async () => Number(await sb.getAttribute('aria-valuenow'));
  const start0 = await value();

  const thumb = dialogOf(app).locator('.bar .thumb');
  const tb = await rectOf(thumb);
  const y = tb.y + tb.height / 2;
  await app.page.mouse.move(tb.x + tb.width / 2, y);
  await app.page.mouse.down();
  await app.page.mouse.move(tb.x + tb.width / 2 + 60, y, { steps: 6 });
  await app.page.mouse.up();
  await expect.poll(value).toBeGreaterThan(start0);

  await sb.focus();
  expect(await value()).toBeGreaterThan(0);
  await sb.press('Home');
  await expect(sb).toHaveAttribute('aria-valuenow', '0');
  await sb.press('End');
  await expect(sb).toHaveAttribute('aria-valuenow', '100');

  // 왼쪽 가장자리를 끌어 폭을 넓힌다: 엄지가 길어지고 반대(오른쪽) 끝 시각은 그대로다
  const end0 = await endOf(app);
  expect(end0).toBeTruthy();
  const w0 = (await rectOf(thumb)).width;
  await dragLeftEdge(app, -60);
  await expect.poll(async () => (await rectOf(thumb)).width).toBeGreaterThan(w0);
  expect(await endOf(app)).toBe(end0);
});

test('범위 막대: 깊게 확대해도 가장자리를 끌면 반대 끝이 고정이다(엄지 최소 폭)', async ({ app }) => {
  await open(app);
  for (let i = 0; i < 4; i += 1) await ctrlWheel(app, -600);
  await expect(scrollbar(app)).toBeVisible();
  const text0 = await scrollbar(app).getAttribute('aria-valuetext');
  const end0 = await endOf(app);
  expect(end0).toBeTruthy();
  await dragLeftEdge(app, -2);
  await expect.poll(() => scrollbar(app).getAttribute('aria-valuetext')).not.toBe(text0);
  expect(await endOf(app)).toBe(end0);
});

test('화면 밖 손잡이는 DOM에 남아 있고, 누르면 값은 그대로 두고 보이는 범위만 옮겨 간다', async ({ app }) => {
  await open(app);
  await setTimes(app, '0:10:00', '0:20:00');
  // 오른쪽 끝(영상 뒤쪽)을 중심으로 확대하면 10~20분 손잡이는 왼쪽 밖이다
  await ctrlWheel(app, -900, 0.98);
  const start = handle(app, 'start');
  await expect(start).toHaveAttribute('data-placement', 'before');
  await enabled(app);
  await app.axe('구간(화면 밖 손잡이)', '[role=dialog]');
  await start.click();
  await expect(start).toHaveAttribute('data-placement', 'inside');
  await expect(field(app, 'start')).toHaveValue('0:10:00');
  await expect(field(app, 'end')).toHaveValue('0:20:00');
});

for (const [label, size] of [
  ['720×520', { width: 720, height: 520 }],
  ['320×231', { width: 320, height: 231 }],
] as const) {
  test(`${label}에서 확대해도 가로 스크롤이 없다`, async ({ app }) => {
    await app.page.setViewportSize(size);
    await open(app);
    await setTimes(app, '0:10:00', '0:20:00');
    await zoomIn(app);
    await enabled(app);
    expect(await overflowX(app)).toBeLessThanOrEqual(0);
    await app.axe(`구간(확대 ${label})`, '[role=dialog]');
  });
}

// ---- 조작 줄·반복 토글·키 우선순위 ----
const ctl = (app: App, name: string) => controls(app).getByRole('button', { name, exact: true });
const playCtl = (app: App) => controls(app).getByRole('button', { name: new RegExp(`^(${t('watch.start.label')}|${t('action.pause')})$`) });

test('조작 줄: 툴팁 "{이름}({키})", Space·I·O·←·→·+ 한 흐름, 보기 단추의 이름이 바뀐다', async ({ app }) => {
  await openPlayer(app);
  await load(app, 600.7, DURATION);
  // 처음·뒤로·보기·앞으로·끝·반복·소리 끄기
  await expect(controls(app).getByRole('button')).toHaveCount(7);
  await stage(app).hover();

  const titled = (label: string, key: string) => t('shortcut.hint.label', { label, key });
  await expect(mark(app, 'start')).toHaveAttribute('title', titled(t('watch.mark.start'), 'I'));
  await expect(mark(app, 'end')).toHaveAttribute('title', titled(t('watch.mark.end'), 'O'));
  const back = t('rangeEditor.back.label', { n: 5 });
  await expect(ctl(app, back)).toHaveAttribute('title', titled(back, '←'));
  await expect(playCtl(app)).toHaveAttribute('title', titled(t('action.pause'), 'Space'));
  await expect(ctl(app, t('rangeEditor.toStart.label'))).toHaveAttribute('title', t('rangeEditor.toStart.label'));
  await app.axe('구간(조작 줄)', '[role=dialog]');

  // 영상에 초점이 있을 때 I는 찍기다(hls.js 영상은 Tab 정지점이 아니지만 열릴 때 초점을 받을 수 있다, DC-44)
  await video(app).focus();
  await app.page.keyboard.press('i');
  await expect(field(app, 'start')).toHaveValue('0:10:00');

  // 단추 위 →/←는 5초 이동
  await ctl(app, t('rangeEditor.forward.label', { n: 5 })).focus();
  await app.page.keyboard.press('ArrowRight');
  expect(await nowOf(app)).toBeCloseTo(605.7, 1);
  await app.page.keyboard.press('ArrowRight');
  await app.page.keyboard.press('ArrowLeft');
  expect(await nowOf(app)).toBeCloseTo(605.7, 1);
  await app.page.keyboard.press('o');
  await expect(field(app, 'end')).toHaveValue('0:10:05');

  // 영상이 열리면 곧바로 보기가 시작되므로(play 이벤트) 단추는 일시정지다. 타임라인에서 Space: 일시정지 ↔ 보기, 같은 단추의 이름이 바뀐다
  await expect(playCtl(app)).toHaveAccessibleName(t('action.pause'));
  await seek(app).focus();
  await app.page.keyboard.press('Space');
  await expect(playCtl(app)).toHaveAccessibleName(t('watch.start.label'));
  await app.page.keyboard.press('Space');
  await expect(playCtl(app)).toHaveAccessibleName(t('action.pause'));

  // + 는 왼쪽 칸 어디서든 확대
  await playCtl(app).focus();
  await app.page.keyboard.press('+');
  await expect(scrollbar(app)).toBeVisible();
  await app.page.keyboard.press('0');
  await expect(scrollbar(app)).toHaveCount(0);
});

test('반복을 켜고 구간 처음으로 → 보기: 구간 끝을 넘기지 않고 시작으로 되돌아온다. 끄면 넘어간다', async ({ app }) => {
  await openPlayer(app);
  await load(app, 0, DURATION);
  await stage(app).hover();
  // 열리면 곧바로 보기가 시작된다: 일시정지해 둔다(멈춘 채 반복을 켜고 구간 처음으로 간 뒤 보기를 누르는 흐름)
  await expect(playCtl(app)).toHaveAccessibleName(t('action.pause'));
  await playCtl(app).click();
  await expect(playCtl(app)).toHaveAccessibleName(t('watch.start.label'));
  const loop = ctl(app, t('watch.range.loop.label'));
  await expect(loop).toHaveAttribute('aria-pressed', 'false');
  await loop.click();
  await expect(loop).toHaveAttribute('aria-pressed', 'true');
  await app.axe('구간(반복 켜짐)', '[role=dialog]'); // 구간이 좁으면 두 손잡이가 붙어 axe 대상 크기에 걸리므로 구간은 그 뒤에 좁힌다
  await setTimes(app, '0:10:00', '0:10:30');

  await ctl(app, t('rangeEditor.toStart.label')).click();
  expect(await nowOf(app)).toBe(600);
  await playCtl(app).click(); // play 이벤트: 지금 자리가 구간 안이라 그대로 반복한다
  await expect(playCtl(app)).toHaveAccessibleName(t('action.pause'));
  expect(await nowOf(app)).toBe(600);
  await tickTo(app, 629.8);
  expect(await nowOf(app)).toBeCloseTo(629.8, 1);
  await tickTo(app, 630.3); // 끝을 넘으면 시작으로
  expect(await nowOf(app)).toBe(600);

  // 반복을 끄면(보는 중이라 되돌리기도 풀린다) 끝을 넘어 계속 간다
  await loop.click();
  await tickTo(app, 631);
  expect(await nowOf(app)).toBeCloseTo(631, 1);
});

for (const [label, big] of [
  ['720×520 확대', false],
  ['720×520 확대 coarse(40px)', true],
] as const) {
  test(`${label}에서 조작 줄이 영상 안에 다 들어온다`, async ({ app }) => {
    await app.page.setViewportSize({ width: 720, height: 520 });
    await openPlayer(app);
    if (big) await coarse(app.page);
    await load(app, 0, DURATION);
    await zoomIn(app);
    await stage(app).hover();
    expect(await overflowX(app)).toBeLessThanOrEqual(0);
    const area = await rectOf(stage(app));
    const row = await rectOf(controls(app));
    expect(row.x).toBeGreaterThanOrEqual(area.x);
    expect(row.right).toBeLessThanOrEqual(area.right);
    expect(row.y).toBeGreaterThanOrEqual(area.y);
    expect(row.bottom).toBeLessThanOrEqual(area.bottom);
    // 폭이 모자라면 앞뒤 5초만 줄어든다(키로 된다). 나머지는 온전하다
    const small = await controls(app).evaluate((el, min) => [...el.querySelectorAll<HTMLElement>('button:not(.download-step)')].filter((b) => b.getBoundingClientRect().width < min - 0.5).map((b) => b.getAttribute('aria-label')), big ? 40 : 28);
    expect(small).toEqual([]);
    await app.axe(`구간(조작 줄 ${label})`, '[role=dialog]');
  });
}
