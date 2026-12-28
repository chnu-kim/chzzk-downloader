// 다운로드 창(docs/design/system/patterns.md §6.6, components.md §2.49): 여는 길과 돌아가는 자리, 구간을 이어 넣기, 초안의 왕복,
// 이미 받은 영상, 화질·이름, 형식이 바뀐 영상, 창 크기마다의 배치, 고대비. 화면 글자는 모두 e2e/copy.ts(copy deck)에서 가져온다.
// Playwright chromium은 실제 재생을 하지 않는다: 메타데이터가 읽힌 상태는 스크립트로 만든다.
import type { Locator } from '@playwright/test';
import type { AppError, AuthStatusDto, ResolvedDto } from '../src/lib/bindings';
import { libraryRecord, liveResolved, resolved, vodResolved, worstCaseResolved } from '../src/test/fixtures';
import { actionLabel, t, tRegex } from './copy';
import { expect, openDownload, test, type App } from './fixtures';
import { listOf } from './select';

const V = resolved();
const dialog = (app: App) => app.page.getByRole('dialog').filter({ has: app.page.locator('.download') });
const button = (app: App, name: string) => dialog(app).getByRole('button', { name, exact: true });
const go = (app: App) => dialog(app).locator('.download-foot .btn-primary');
const close = (app: App, name = t('common.cancel')) => dialog(app).locator('.download-foot').getByRole('button', { name, exact: true }).click();
const part = (app: App, name: string) => dialog(app).getByRole('radio', { name, exact: true });
const field = (app: App, which: 'start' | 'end') => dialog(app).getByRole('textbox', { name: t(which === 'start' ? 'download.start' : 'download.end'), exact: true });
const handle = (app: App, which: 'start' | 'end') => dialog(app).getByRole('slider', { name: t(which === 'start' ? 'download.handle.start' : 'download.handle.end'), exact: true });
const quality = (app: App) => dialog(app).getByRole('combobox', { name: new RegExp(`^${t('quality.title')}`) });
const nameRow = (app: App) => dialog(app).getByRole('button', { name: tRegex('download.name.a11y') });
const nameArea = (app: App) => dialog(app).getByRole('textbox', { name: t('filename.label') });
const status = (app: App) => dialog(app).locator('.download-status');
const requests = async (app: App) => ((await app.args('enqueue')) as { req: Record<string, unknown> }[]).map((e) => e.req);
const enabled = (app: App) => expect(go(app)).not.toHaveAttribute('aria-disabled', 'true');
const blocked = (app: App) => expect(go(app)).toHaveAttribute('aria-disabled', 'true');
const error = (code: AppError['code'], stage: AppError['stage'] = null): AppError => ({ code, message: code, stage, resumable: false, payload: null });
const scene = (view: ResolvedDto, ...rest: ResolvedDto[]) => ({ resolve: { [view.url]: [view, ...rest] } });
/** 로그인한 채널의 홈에 이 영상의 카드가 있다 */
const MINE = '000000000000000000000000000000e5';
const auth: AuthStatusDto = {
  state: 'signedIn', channelId: MINE, channelName: V.meta.channelName, reason: null, pending: null, offline: null, verifiedAt: 1_767_322_800,
  canReconnect: false, isAdmin: false, delegatedChannels: [], delegationsCheckedAt: null,
};
const video = { videoNo: 1234567, title: V.meta.title, replay: true, publishedMs: null, publishDate: V.meta.publishDate, durationSecs: V.meta.durationSecs, adult: false, thumbnail: null };
const home = { auth, channels: { [MINE]: { videos: { videos: [video] } } } };
/** 다른 영상 */
const other = resolved({ url: 'https://chzzk.naver.com/video/7654321', content: { kind: 'video', videoNo: 7654321 }, meta: { ...V.meta, title: '다른 영상' } });

async function setTimes(app: App, start: string, end: string) {
  await field(app, 'start').fill(start);
  await field(app, 'end').fill(end);
  await field(app, 'end').press('Tab');
}
async function toRange(app: App) {
  await dialog(app).getByText(t('range.label'), { exact: true }).first().click();
  await expect(part(app, t('range.label'))).toBeChecked();
}
/** 창과 문서의 가로 넘침(px) */
const overflow = (app: App) =>
  app.page.evaluate(() =>
    Math.max(
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ...[...document.querySelectorAll('[role=dialog], .download, .download-stage, .download-side, .download-foot')].map((el) => el.scrollWidth - el.clientWidth),
    ),
  );

/** 손잡이를 잡으면 영상을 연다. 답이 오지 않는 주소를 주어 읽는 중에 머물게 한다 */
const HLS_SRC = 'http://watch.example.invalid/pl.m3u8';
const holdVideo = (app: App) => app.page.route(HLS_SRC, () => {});

test.describe('여닫기', () => {
  test('카드를 누르면 열리고, 전체를 넣으면 닫히며 초점이 그 카드로 돌아간다', async ({ app }) => {
    const view = resolved({ meta: { ...V.meta, channelId: MINE }, ownership: 'own' });
    await app.open({ ...scene(view), ...home });
    const card = app.page.locator('[data-card-title]', { hasText: V.meta.title });
    await card.click();
    await expect(dialog(app)).toHaveAccessibleName(V.meta.title);
    await enabled(app);
    await app.axe('다운로드 창', '[role=dialog]');
    await go(app).click();
    await expect(dialog(app)).toHaveCount(0);
    await expect(card).toBeFocused();
    const [req] = await requests(app);
    expect(req).not.toHaveProperty('range');
  });

  test('주소로 열면 제목에서 시작하고, 닫으면 주소 칸으로 돌아간다', async ({ app }) => {
    await app.open(scene(V));
    await openDownload(app, V.url);
    await expect(dialog(app).getByRole('heading', { name: V.meta.title })).toBeFocused();
    await enabled(app);
    await app.axe('다운로드 창(주소)', '[role=dialog]');
    await app.page.keyboard.press('Escape');
    await expect(dialog(app)).toHaveCount(0);
    await expect(app.page.locator('#url-input')).toBeFocused();
    expect(await requests(app)).toEqual([]);
  });

  test('Tab은 창 안에서만 돈다', async ({ app }) => {
    await app.open(scene(V));
    await openDownload(app, V.url);
    await enabled(app);
    await toRange(app);
    for (let i = 0; i < 30; i += 1) {
      await app.page.keyboard.press('Tab');
      expect(await app.page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true);
    }
  });
});

test.describe('구간', () => {
  test('손잡이를 끌면 시각이 따라온다. 넣은 뒤에도 창이 남아 다음 구간을 이어 넣는다', async ({ app }) => {
    await holdVideo(app);
    await app.open({ ...scene(V), watchSrc: HLS_SRC });
    await openDownload(app, V.url);
    await toRange(app);
    await blocked(app);
    await expect(dialog(app).getByText(t('download.need'))).toBeVisible();

    const h = (await handle(app, 'start').boundingBox())!;
    const y = h.y + h.height / 2;
    await app.page.mouse.move(h.x + h.width / 2, y);
    await app.page.mouse.down();
    await app.page.mouse.move(h.x + 60, y, { steps: 4 });
    await app.page.mouse.move(h.x + 120, y, { steps: 4 });
    await app.page.mouse.up();
    await expect(field(app, 'start')).toHaveValue(/^\d:\d\d:\d\d$/);
    expect(Number(await handle(app, 'start').getAttribute('aria-valuenow'))).toBeGreaterThan(0);

    await setTimes(app, '0:10:00', '0:20:00');
    await expect(handle(app, 'start')).toHaveAttribute('aria-valuenow', '600');
    await expect(go(app)).toHaveText(t('download.startRange'));
    await enabled(app);
    await app.axe('다운로드 창(구간)', '[role=dialog]');
    await go(app).click();
    await expect(status(app)).toContainText(t('download.addedStatus', { n: 1, range: '0:10:00~0:20:00' }));
    await expect(field(app, 'start')).toHaveValue('0:00:00');
    await blocked(app);
    await expect(dialog(app).locator('[data-mark]')).toHaveCount(1);

    await setTimes(app, '0:30:00', '0:40:00');
    await enabled(app);
    await go(app).click();
    await expect(dialog(app).locator('[data-mark]')).toHaveCount(2);
    await close(app, t('common.close'));
    await expect(dialog(app)).toHaveCount(0);
    expect((await requests(app)).map((r) => r.range)).toEqual([
      { startMs: 600_000, endMs: 1_200_000 },
      { startMs: 1_800_000, endMs: 2_400_000 },
    ]);
  });

  test('영상을 열지 못해도 시각을 적어 넣을 수 있다', async ({ app }) => {
    await app.open({ ...scene(V), watch: 'error' });
    await openDownload(app, V.url);
    await toRange(app);
    await dialog(app).getByRole('button', { name: t('watch.start.a11y', { title: V.meta.title }) }).click();
    await expect(dialog(app).getByText(t('watch.error.body'))).toBeVisible();
    await expect(button(app, t('action.retry'))).toBeVisible();
    await expect(button(app, t('watch.openInChzzk.label'))).toBeVisible();
    await setTimes(app, '0:10:00', '0:20:00');
    await enabled(app);
    await go(app).click();
    await expect.poll(async () => (await requests(app)).length).toBe(1);
  });

  test('읽힌 영상에서는 지금 위치가 손잡이와 따로 움직이고, 반복·소리 끄기가 눌림을 알린다', async ({ app }) => {
    await holdVideo(app);
    await app.open({ ...scene(V), watchSrc: HLS_SRC });
    await openDownload(app, V.url);
    await toRange(app);
    await setTimes(app, '0:10:00', '0:20:00');
    await dialog(app).getByRole('button', { name: t('watch.start.a11y', { title: V.meta.title }) }).click();
    const video = dialog(app).locator('video');
    await expect(video).toBeVisible();
    await video.evaluate((v: HTMLVideoElement, dur) => {
      let at = 75;
      Object.defineProperty(v, 'currentTime', {
        configurable: true,
        get: () => at,
        set: (t: number) => {
          at = t;
          queueMicrotask(() => ['seeked', 'timeupdate'].forEach((e) => v.dispatchEvent(new Event(e))));
        },
      });
      Object.defineProperty(v, 'duration', { value: dur, configurable: true });
      v.dispatchEvent(new Event('loadedmetadata'));
    }, V.meta.durationSecs!);
    const now = () => video.evaluate((v: HTMLVideoElement) => v.currentTime);
    const seek = dialog(app).getByRole('slider', { name: t('rangeEditor.position.label'), exact: true });
    await seek.focus();
    const at = await now();
    await app.page.keyboard.press('ArrowRight');
    expect(await now()).toBe(at + 5);
    await app.page.keyboard.press('Home');
    expect(await now()).toBe(0);
    await expect(handle(app, 'start')).toHaveAttribute('aria-valuenow', '600');

    await dialog(app).locator('.download-video').hover();
    const loop = button(app, t('watch.range.loop.label'));
    await loop.click();
    await expect(loop).toHaveAttribute('aria-pressed', 'true');
    await button(app, t('rangeEditor.toStart.label')).click();
    expect(await now()).toBe(600);
    const mute = button(app, t('rangeEditor.mute.label'));
    const before = await mute.locator('svg').innerHTML();
    await mute.click();
    await expect(mute).toHaveAttribute('aria-pressed', 'true');
    expect(await mute.locator('svg').innerHTML()).not.toBe(before);
    await app.axe('구간 재생', '[role=dialog]');
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`빈 시각 칸의 안내 글자가 읽힌다(${colorScheme})`, async ({ app }) => {
      await app.page.emulateMedia({ colorScheme });
      // 길이를 모르면 칸이 비어 안내 글자가 보인다
      const view = resolved({ meta: { ...V.meta, durationSecs: null } });
      await app.open(scene(view));
      await openDownload(app, view.url);
      await toRange(app);
      await expect(field(app, 'start')).toHaveValue('');
      const ratio = await field(app, 'start').evaluate((el) => {
        const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const over = (color: string, under: number[]) => {
          canvas.fillStyle = `rgb(${under.join(' ')})`;
          canvas.fillRect(0, 0, 1, 1);
          canvas.fillStyle = color;
          canvas.fillRect(0, 0, 1, 1);
          return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const layers: string[] = [];
        for (let n: Element | null = el; n; n = n.parentElement) layers.unshift(getComputedStyle(n).backgroundColor);
        const face = layers.reduce((under, c) => over(c, under), [255, 255, 255]);
        const text = over(getComputedStyle(el, '::placeholder').color, face);
        const lum = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const [a, b] = [lum(text), lum(face)].sort((x, y) => y - x);
        return (a + 0.05) / (b + 0.05);
      });
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    });
  }
});

test.describe('왕복', () => {
  test('적은 시각은 닫았다 열어도 남고 다른 영상에는 없다. 넣고 나면 빈다', async ({ app }) => {
    await app.open({ resolve: { [V.url]: V, [other.url]: other } });
    await openDownload(app, V.url);
    await toRange(app);
    await setTimes(app, '0:10:00', '0:20:00');
    await close(app);

    await openDownload(app, other.url);
    await expect(part(app, t('download.whole'))).toBeChecked();
    await toRange(app);
    await expect(field(app, 'start')).toHaveValue('0:00:00');
    await close(app);

    await openDownload(app, V.url);
    await expect(part(app, t('range.label'))).toBeChecked();
    await expect(field(app, 'start')).toHaveValue('0:10:00');
    await expect(field(app, 'end')).toHaveValue('0:20:00');
    await enabled(app);
    await go(app).click();
    await expect(status(app)).toContainText(t('download.addedStatus', { n: 1, range: '0:10:00~0:20:00' }));
    await close(app, t('common.close'));

    await openDownload(app, V.url);
    await toRange(app);
    await expect(field(app, 'start')).toHaveValue('0:00:00');
    await blocked(app);
  });

  test('오류를 고치러 설정에 다녀와도 화질·이름·시각이 남고, 새로고침하면 비어 있다', async ({ app }) => {
    await app.open({ ...scene(V), outputErrors: { '/e2e/videos/고친 이름': error('authRequired', 'resolve') } });
    await openDownload(app, V.url);
    await toRange(app);
    await setTimes(app, '0:10:00', '0:20:00');
    await quality(app).click();
    await listOf(quality(app)).getByRole('option').nth(1).click();
    await nameRow(app).click();
    await nameArea(app).fill('고친 이름');
    await app.page.keyboard.press('Enter');
    await button(app, actionLabel('openCookieSettings')).click();
    await expect(dialog(app)).toHaveCount(0);
    await expect(app.page.getByRole('heading', { name: t('header.settings'), exact: true })).toBeVisible();
    await app.page.keyboard.press('Escape');

    await openDownload(app, V.url);
    await expect(quality(app)).toContainText('720p');
    await expect(nameRow(app)).toHaveAccessibleName(/고친 이름/);
    await expect(field(app, 'start')).toHaveValue('0:10:00');
    await expect(field(app, 'end')).toHaveValue('0:20:00');

    await app.page.reload();
    await app.page.waitForFunction(() => window.__e2e?.subscribed() === true);
    await expect(dialog(app)).toHaveCount(0);
    await openDownload(app, V.url);
    await expect(part(app, t('download.whole'))).toBeChecked();
    await expect(nameRow(app)).not.toHaveAccessibleName(/고친 이름/);
  });
});

test.describe('영상마다', () => {
  test('전체를 이미 받았으면 구간부터 보이고, 영상 전체로 바꾸면 다시 넣을 수 있다', async ({ app }) => {
    await app.open({ ...scene(V), library: [libraryRecord(1, { content: V.content, qualityLabel: '1080p' })] });
    await openDownload(app, V.url);
    await expect(dialog(app).getByText(t('download.had', { quality: '1080p' }), { exact: true })).toBeVisible();
    await expect(part(app, t('range.label'))).toBeChecked();
    await blocked(app);
    await expect(go(app)).toHaveAccessibleDescription(t('download.need'));
    await dialog(app).getByText(t('download.whole'), { exact: true }).click();
    await enabled(app);
    await go(app).click();
    await expect(dialog(app)).toHaveCount(0);
    expect(await requests(app)).toHaveLength(1);
  });

  test('클립은 전체만 있고, 생방송에는 시작 시점이 없다', async ({ app }) => {
    const clip = resolved({ url: 'https://chzzk.naver.com/clips/synthclip', content: { kind: 'clip', clipId: 'synthclip' }, playbackKind: 'progressive', meta: { ...V.meta, kind: 'clip', durationSecs: 42 } });
    const live = liveResolved();
    await app.open({ resolve: { [clip.url]: clip, [live.url]: live } });
    await openDownload(app, clip.url);
    await expect(dialog(app).getByRole('radio')).toHaveCount(0);
    await expect(dialog(app).getByText(t('download.wholeOnly'))).toBeVisible();
    await expect(dialog(app).getByRole('combobox', { name: new RegExp(`^${t('download.when')}`) })).toBeVisible();
    await close(app);

    await openDownload(app, live.url);
    await expect(dialog(app).getByRole('radio')).toHaveCount(0);
    await expect(dialog(app).getByRole('combobox', { name: new RegExp(`^${t('download.when')}`) })).toHaveCount(0);
    await expect(dialog(app).getByRole('button', { name: new RegExp(`^${t('watch.start.label')}`) })).toHaveCount(0);
    await enabled(app);
    await go(app).click();
    await expect.poll(async () => (await requests(app)).length).toBe(1);
  });

  test('넣기 직전에 형식이 바뀐 것을 알면 멈추고 전체만 남긴다. 화질만 새로 오면 그대로 넣는다', async ({ app }) => {
    const turned = resolved({ playbackKind: 'progressive', meta: { ...V.meta, kind: 'clip' } });
    const renewed = { ...other, qualities: other.qualities.map((q) => ({ ...q, id: `n-${q.id}` })) };
    await app.open({ resolve: { [V.url]: [V, turned], [other.url]: [other, renewed] } });
    await openDownload(app, V.url);
    await toRange(app);
    await setTimes(app, '0:10:00', '0:20:00');
    await enabled(app);
    await go(app).click();
    await expect(dialog(app).getByText(t('download.changed'))).toBeVisible();
    await expect(dialog(app).getByText(t('download.kept', { range: '0:10:00~0:20:00' }))).toBeVisible();
    await expect(go(app)).toHaveText(t('card.download'));
    expect(await requests(app)).toEqual([]);
    await close(app);

    await openDownload(app, other.url);
    await enabled(app);
    await go(app).click();
    await expect(dialog(app)).toHaveCount(0);
    expect((await requests(app)).map((r) => r.qualityId)).toEqual([renewed.qualities[0].id]);
  });
});

test.describe('화질과 이름', () => {
  test('화질 목록은 키로 고르고, Esc는 목록만 닫은 다음 창을 닫는다', async ({ app }) => {
    const v = vodResolved();
    await app.open(scene(v));
    await openDownload(app, v.url);
    await enabled(app);
    await quality(app).focus();
    await app.page.keyboard.press('Enter');
    await expect(listOf(quality(app)).getByRole('option')).toHaveCount(3);
    await app.page.keyboard.press('ArrowDown');
    await app.page.keyboard.press('Enter');
    await expect(quality(app)).toContainText('720p');
    await expect(quality(app)).toBeFocused();
    await app.page.keyboard.press('Enter');
    await app.page.keyboard.press('Escape');
    await expect(listOf(quality(app))).toHaveCount(0);
    await expect(dialog(app)).toBeVisible();
    await app.page.keyboard.press('Escape');
    await expect(dialog(app)).toHaveCount(0);
  });

  test('이름은 Enter·바깥 누르기로 두고 Esc로 되돌린다. 붙는 끝은 늘 보인다', async ({ app }) => {
    await app.open(scene(V));
    await openDownload(app, V.url);
    await toRange(app);
    await setTimes(app, '0:10:00', '0:20:00');
    const tail = ' (0.10.00~0.20.00).mp4';
    const has = (name: string) => expect(nameRow(app)).toHaveAccessibleName(t('download.name.a11y', { name: name + tail }));
    await has(V.suggestedFileName);

    await nameRow(app).click();
    await expect(nameArea(app)).toBeFocused();
    await expect(dialog(app).getByText(t('download.nameTail', { tail: tail.trim() }))).toBeVisible();
    await nameArea(app).fill('첫째');
    await app.page.keyboard.press('Enter');
    await has('첫째');
    await expect(nameRow(app)).toBeFocused();

    await nameRow(app).click();
    await nameArea(app).fill('버릴 이름');
    await app.page.keyboard.press('Escape');
    await has('첫째');

    await nameRow(app).click();
    await nameArea(app).fill('둘째');
    await dialog(app).getByRole('heading').click();
    await has('둘째');
    // 이름을 고치던 창은 그대로다
    await enabled(app);
    await go(app).click();
    await expect.poll(async () => (await requests(app))[0]?.fileName).toBe('둘째 (0.10.00~0.20.00)');
  });
});

test.describe('배치', () => {
  const SIZES = [
    { name: '960×700', width: 960, height: 700 },
    { name: '720×520', width: 720, height: 520 },
    { name: '599×600', width: 599, height: 600 },
    { name: '720×520 아주 크게', width: 720, height: 520, scale: 'x-large' as const },
    { name: '320×231', width: 320, height: 231 },
  ];
  /** 화면 안에 온전히 들어온다(필요하면 스크롤한 뒤) */
  const reachable = async (el: Locator) => {
    await el.scrollIntoViewIfNeeded();
    await expect(el).toBeInViewport({ ratio: 0.99 });
  };
  for (const s of SIZES) {
    test(`${s.name}: 가로로 넘치지 않고 두 단추에 닿는다`, async ({ app }) => {
      const long = worstCaseResolved();
      await app.page.setViewportSize({ width: s.width, height: s.height });
      await app.open({ ...scene(long), settings: s.scale ? { textScale: s.scale } : {} });
      await openDownload(app, long.url);
      await enabled(app);
      const cancel = button(app, t('common.cancel'));
      const check = async () => {
        expect(await overflow(app)).toBeLessThanOrEqual(0);
        if (s.width >= 720) {
          await expect(cancel).toBeInViewport({ ratio: 0.99 });
          await expect(go(app)).toBeInViewport({ ratio: 0.99 });
        }
        await reachable(cancel);
        await reachable(go(app));
      };
      await check();
      if (await part(app, t('range.label')).count()) {
        await toRange(app);
        await check();
        await reachable(field(app, 'end'));
      }
    });
  }
});

/** 창 안에서 실제로 보이는 높이의 비율: 바닥 단추 줄에 가린 만큼은 보이지 않는 것이다 */
const shownRatio = (app: App, el: Locator) =>
  el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const top = document.querySelector('.download')!.getBoundingClientRect().top;
    const foot = document.querySelector('.download-foot')!.getBoundingClientRect().top;
    return (Math.min(r.bottom, foot) - Math.max(r.top, top)) / r.height;
  });

test.describe('아주 크게 720×520', () => {
  test.beforeEach(({ app }) => app.page.setViewportSize({ width: 720, height: 520 }));

  test('불러오지 못한 까닭이 스크롤하지 않아도 보인다', async ({ app }) => {
    await app.open({ ...home, settings: { textScale: 'x-large' }, resolve: { [V.url]: { error: error('network', 'resolve') } } });
    await app.page.locator('[data-card-title]', { hasText: V.meta.title }).click();
    const notice = dialog(app).locator('.notice');
    await expect(notice).toBeVisible();
    expect(await shownRatio(app, notice)).toBeGreaterThan(0.99);
  });

  test('이름 칸을 열면 단추 줄에 가리지 않는다', async ({ app }) => {
    await app.open({ ...scene(V), settings: { textScale: 'x-large' } });
    await openDownload(app, V.url);
    await nameRow(app).click();
    await expect(nameArea(app)).toBeFocused();
    await expect.poll(() => shownRatio(app, nameArea(app))).toBeGreaterThan(0.99);
  });
});

test.describe('창 안에서 보이는 것', () => {
  const side = (app: App) => dialog(app).locator('.download-side');
  const foot = (app: App) => dialog(app).locator('.download-foot');
  const same = { outputs: { [V.suggestedFileName]: { exists: true, freeFileName: `${V.suggestedFileName} (2)` } } };
  /** 전체·오디오·구간을 모두 받아 받은 것이 세 줄이다 */
  const had = [{}, { audioOnly: true }, { range: { startMs: 600_000, endMs: 660_000 } }].map((over, i) => libraryRecord(i + 1, { content: V.content, ...over }));
  const openFile = (app: App) => side(app).getByRole('button', { name: t('action.openFile'), exact: true });
  const warning = (app: App) => side(app).getByText(t('dialog.overwrite.body'), { exact: true });
  const whole = (app: App, el: Locator) => expect.poll(() => shownRatio(app, el)).toBeGreaterThan(0.99);

  for (const [width, height] of [[960, 700], [720, 520]] as const)
    for (const [name, library] of [['받은 것 없음', []], ['받은 것 세 줄', had]] as const)
      test(`같은 이름 알림이 생기면 [열기]까지, [덮어쓰기]를 고르면 되돌릴 수 없다는 글까지 보인다(${width}×${height}, ${name})`, async ({ app }) => {
        await app.page.setViewportSize({ width, height });
        await app.open({ ...scene(V), ...same, library: [...library] });
        await openDownload(app, V.url);
        if (library.length) {
          await expect(side(app).getByText(t('download.hadAudio'), { exact: true })).toBeVisible();
          await dialog(app).getByText(t('download.whole'), { exact: true }).click();
        }
        await enabled(app);
        await whole(app, openFile(app));
        await whole(app, side(app).locator('.notices .notice'));
        await side(app).getByText(t('conflict.overwrite'), { exact: true }).click();
        await whole(app, warning(app));
        await expect(dialog(app).getByRole('radio', { name: t('conflict.overwrite') })).toBeFocused();
      });

  test('이름을 치는 동안 알림이 생겨도 초점과 치던 칸은 그대로 보인다', async ({ app }) => {
    await app.page.setViewportSize({ width: 720, height: 520 });
    await app.open({ ...scene(V), outputs: { 겹침: { exists: true, freeFileName: '겹침 (2)' } } });
    await openDownload(app, V.url);
    await enabled(app);
    await nameRow(app).click();
    await nameArea(app).fill('겹침');
    await whole(app, openFile(app));
    await expect(nameArea(app)).toBeFocused();
    await whole(app, nameArea(app));
  });

  test('아래에 더 있을 때만 단추 줄 위에 구분선이 있다', async ({ app }) => {
    await app.open({ ...scene(V), ...same });
    await openDownload(app, V.url);
    await enabled(app);
    const line = () => foot(app).evaluate((el) => getComputedStyle(el, '::before').borderTopWidth);
    await whole(app, openFile(app));
    await expect.poll(line).toBe('0px');
    await side(app).evaluate((el) => (el.scrollTop = 0));
    await expect.poll(line).toBe('1px');
    await side(app).evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect.poll(line).toBe('0px');
  });

  test('막힌 까닭은 한 곳에서만 보인다: 알림이 보이면 바닥은 비고, 스크롤에 가려지면 바닥이 말한다', async ({ app }) => {
    const view = resolved({ ownership: 'notOwn' });
    await app.page.setViewportSize({ width: 720, height: 520 });
    await app.open({ auth, ...scene(view) });
    await openDownload(app, view.url);
    await blocked(app);
    const title = side(app).locator('.ownership .notice-title');
    const why = (await title.textContent())!;
    await whole(app, title);
    await expect(status(app)).toHaveText('');
    await expect(go(app)).toHaveAccessibleDescription(why);
    await side(app).evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(status(app)).toHaveText(why);
    await expect(go(app)).toHaveAccessibleDescription(why);
    await side(app).evaluate((el) => (el.scrollTop = 0));
    await expect(status(app)).toHaveText('');
  });

  test('설정 네 줄은 라벨과 값의 끝이 한 선에 선다', async ({ app }) => {
    await app.open(scene(V));
    await openDownload(app, V.url);
    await enabled(app);
    const rows = await side(app).locator('.setting').evaluateAll((all) =>
      all.map((row) => {
        const left = row.querySelector('.select-row-label, .rowbutton-label')!.getBoundingClientRect().left;
        const right = row.querySelector('.select-value, .rowbutton-value')!.getBoundingClientRect().right;
        return [left, right];
      }),
    );
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(row).toEqual(rows[0]);
  });

  test('두 칸에서는 단추 줄이 창의 테두리를 덮지 않고, 한 칸에서는 아래로 지나가는 글을 가린다', async ({ app }) => {
    await app.page.emulateMedia({ colorScheme: 'dark' });
    await app.open(scene(V));
    await openDownload(app, V.url);
    const face = () => foot(app).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await face()).toBe('rgba(0, 0, 0, 0)');
    await app.page.setViewportSize({ width: 599, height: 600 });
    expect(await face()).not.toBe('rgba(0, 0, 0, 0)');
  });
});

test('720×520에서 화질 줄은 접히지 않고, 빈 시각 칸의 안내 글자가 잘리지 않는다', async ({ app }) => {
  await app.page.setViewportSize({ width: 720, height: 520 });
  await app.open(scene({ ...V, meta: { ...V.meta, durationSecs: null } }));
  await openDownload(app, V.url);
  await quality(app).click();
  const heights = await app.page.getByRole('option').evaluateAll((all) => all.map((o) => o.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThan(1);
  expect(new Set(heights.map(Math.round)).size).toBe(1);
  await app.page.keyboard.press('Escape');
  await toRange(app);
  for (const which of ['start', 'end'] as const) {
    // 안내 글자의 실제 폭을 같은 글꼴로 재서 칸 안쪽 폭과 견준다
    const { text, room } = await field(app, which).evaluate((e) => {
      const el = e as HTMLInputElement;
      const look = getComputedStyle(el, '::placeholder');
      const probe = document.createElement('span');
      probe.textContent = el.placeholder;
      Object.assign(probe.style, { position: 'fixed', whiteSpace: 'nowrap', fontFamily: look.fontFamily, fontSize: look.fontSize, fontWeight: look.fontWeight, letterSpacing: look.letterSpacing });
      el.parentElement!.append(probe);
      const text = probe.getBoundingClientRect().width;
      probe.remove();
      const box = getComputedStyle(el);
      return { text, room: el.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight) };
    });
    expect(text, which).toBeGreaterThan(0);
    expect(text, which).toBeLessThanOrEqual(room);
  }
});

test('고대비에서 손잡이·고른 쪽·시간 막대가 보인다', async ({ app }) => {
  await app.page.emulateMedia({ forcedColors: 'active' });
  await app.open(scene(V));
  await openDownload(app, V.url);
  await toRange(app);
  await setTimes(app, '0:10:00', '0:20:00');
  await enabled(app);
  const look = await dialog(app).evaluate((d) => {
    const probe = document.createElement('i');
    d.append(probe);
    const system = (c: string) => ((probe.style.color = c), getComputedStyle(probe).color);
    const canvas = system('Canvas');
    const line = (sel: string, kind: 'border-top' | 'outline') => {
      const s = getComputedStyle(d.querySelector(sel)!);
      return { width: Number.parseFloat(s.getPropertyValue(`${kind}-width`)), color: s.getPropertyValue(`${kind}-color`) };
    };
    const out = { canvas, highlight: system('Highlight'), handle: line('.handle .face', 'border-top'), track: line('.track:has(.axis)', 'outline'), picked: line('.segmented .face', 'border-top'), play: line('.download-play', 'border-top'), badge: line('.download-video .download-chip', 'border-top') };
    probe.remove();
    return out;
  });
  for (const e of [look.handle, look.track, look.picked, look.play, look.badge]) {
    expect(e.width).toBeGreaterThanOrEqual(1);
    expect(e.color).not.toBe(look.canvas);
  }
  expect(look.picked.color).toBe(look.highlight);
  // 배지는 글자를 다 품는다
  expect(await dialog(app).locator('.download-video .download-chip').first().evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
  await app.axe('다운로드 창(고대비)', '[role=dialog]');
});
