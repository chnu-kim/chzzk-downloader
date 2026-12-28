// 다운로드 창(docs/design/system/patterns.md §6.6)을 다루는 도우미. 여는 길은 fixtures.ts의 openDownload 하나다.
// Playwright chromium은 실제 재생을 하지 않는다: playlist 응답은 쥐고 놓지 않고, 메타데이터가 읽힌 상태는 스크립트로 만든다.
import type { Locator, Page } from '@playwright/test';
import { t, tRegex } from './copy';
import { expect, type App } from './fixtures';

export const dialogOf = (app: App) => app.page.getByRole('dialog').filter({ has: app.page.locator('.download') });
export const button = (app: App, name: string) => dialogOf(app).getByRole('button', { name, exact: true });
/** 바닥의 주 단추([다운로드]·[구간 다운로드]·[예약]·[녹화하기]) */
export const go = (app: App) => dialogOf(app).locator('.download-foot .btn-primary');
/** 바닥의 [취소]·[닫기] */
export const leave = (app: App) => dialogOf(app).locator('.download-foot .btn:not(.btn-primary)');
export const status = (app: App) => dialogOf(app).locator('.download-status');
export const enabled = (app: App) => expect(go(app)).not.toHaveAttribute('aria-disabled', 'true');
export const blocked = (app: App) => expect(go(app)).toHaveAttribute('aria-disabled', 'true');

export const part = (app: App, which: 'whole' | 'range') => dialogOf(app).getByRole('radio', { name: t(which === 'whole' ? 'download.whole' : 'range.label'), exact: true });
/** [영상 전체]·[구간]을 누른다 */
export async function choose(app: App, which: 'whole' | 'range') {
  await part(app, which).click();
  await expect(part(app, which)).toBeChecked();
}

export type Side = 'start' | 'end';
export const field = (app: App, which: Side) => dialogOf(app).getByRole('textbox', { name: t(which === 'start' ? 'download.start' : 'download.end'), exact: true });
export const handle = (app: App, which: Side) => dialogOf(app).getByRole('slider', { name: t(which === 'start' ? 'download.handle.start' : 'download.handle.end'), exact: true });
export const mark = (app: App, which: Side) => button(app, t(which === 'start' ? 'watch.mark.start' : 'watch.mark.end'));
/** 타임라인의 트랙(영상이 그려지는 막대) */
export const track = (app: App) => dialogOf(app).locator('[data-timeline] .track');
export const seek = (app: App) => dialogOf(app).getByRole('slider', { name: t('rangeEditor.position.label'), exact: true });
export const length = (app: App) => dialogOf(app).locator('.download-length .length');
/** 시각 아래 안내 한 줄(틀렸으면 까닭) */
export const hint = (app: App) => dialogOf(app).locator('.panel .hint');
/** 두 칸을 적고 칸을 떠난다 */
export async function setTimes(app: App, start: string, end: string) {
  await field(app, 'start').fill(start);
  await field(app, 'end').fill(end);
  await field(app, 'end').press('Tab');
}

export const quality = (app: App) => dialogOf(app).getByRole('combobox', { name: new RegExp(`^${t('quality.title')}`) });
/** 화질 목록을 열고 그 이름으로 시작하는 줄을 누른다 */
export async function pickQuality(app: App, label: string) {
  await quality(app).click();
  await app.page.getByRole('listbox').getByRole('option').filter({ hasText: label }).click();
  await expect(quality(app)).toContainText(label);
}
export const nameRow = (app: App) => dialogOf(app).getByRole('button', { name: tRegex('download.name.a11y') });
/** 저장될 이름이 글자 그대로 이것이다(고친 부분 + 붙는 꼬리) */
export const savedAs = (app: App, name: string) => expect(nameRow(app)).toHaveAccessibleName(t('download.name.a11y', { name }));
export const nameArea = (app: App) => dialogOf(app).getByRole('textbox', { name: t('filename.label') });

export const requests = async (app: App) => ((await app.args('enqueue')) as { req: Record<string, unknown> }[]).map((e) => e.req);

// ---- 영상 ----
/** hls.js가 읽을 자리표시 playlist 주소 */
export const HLS_SRC = 'http://watch.example.invalid/pl.m3u8';
export const holdPlaylist = (page: Page) => page.route(HLS_SRC, () => {});
export const stage = (app: App) => dialogOf(app).locator('.download-video');
export const video = (app: App) => dialogOf(app).locator('video');
export const playStart = (app: App, title: string) => button(app, t('watch.start.a11y', { title }));
export const controls = (app: App) => dialogOf(app).getByRole('group', { name: t('rangeEditor.controls.label') });

/** 메타데이터가 읽힌 것처럼 만든다. 그 뒤의 탐색은 진짜처럼 seeked를 낸다 */
export async function load(app: App, at: number, duration: number) {
  await video(app).evaluate(
    (v: HTMLVideoElement, [start, secs]) => {
      let now = start;
      Object.defineProperty(v, 'currentTime', {
        configurable: true,
        get: () => now,
        set: (next: number) => {
          now = next;
          queueMicrotask(() => ['seeked', 'timeupdate'].forEach((e) => v.dispatchEvent(new Event(e))));
        },
      });
      Object.defineProperty(v, 'duration', { value: secs, configurable: true });
      Object.assign(v, { tickTo: (next: number) => ((now = next), v.dispatchEvent(new Event('timeupdate'))) });
      v.dispatchEvent(new Event('loadedmetadata'));
    },
    [at, duration],
  );
}
/** 보는 동안 시간이 흘러 이 자리에 왔다(사람이 옮긴 것이 아니다) */
export const tickTo = (app: App, at: number) => video(app).evaluate((v, secs) => void (v as unknown as { tickTo: (s: number) => void }).tickTo(secs), at);
export const nowOf = (app: App) => video(app).evaluate((v: HTMLVideoElement) => v.currentTime);

// ---- 배치 ----
/** 이 Chromium 컨텍스트는 any-pointer: coarse를 켜지 않는다: 토큰 블록(tokens.css [coarse])과 같은 값을 직접 건다 */
export const coarse = (page: Page) =>
  page.evaluate(() => {
    for (const name of ['--control-h', '--control-h-sm', '--hit-min']) document.documentElement.style.setProperty(name, '40px');
  });
/** 배치가 안정될 때까지 두 프레임 */
export const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
export async function rectOf(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error('상자 없음');
  return { ...b, right: b.x + b.width, bottom: b.y + b.height };
}
/** 창과 문서의 가로 넘침(px) 가운데 가장 큰 것 */
export const overflowX = (app: App) =>
  app.page.evaluate(() =>
    Math.max(
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ...[...document.querySelectorAll('[role=dialog], .download, .download-stage, .download-side, .download-foot, .panel')].map((el) => el.scrollWidth - el.clientWidth),
    ),
  );
/** 트랙을 눌러 초점을 두고 키로 한 번 넓힌다 */
export async function zoomIn(app: App) {
  await seek(app).focus();
  await app.page.keyboard.press('+');
  await expect(dialogOf(app).getByRole('scrollbar')).toBeVisible();
  await settle(app.page);
}
/** 확대한 창의 axe. 범위 막대는 얇다(8px): 같은 일을 하는 확대·축소 단추가 24px 이상이라 WCAG 2.5.8 '같은 기능' 예외다. 그 전제를 함께 본다 */
export async function axeZoomed(app: App, label: string) {
  for (const key of ['download.zoomIn', 'download.zoomOut'] as const) {
    const b = await rectOf(button(app, t(key)));
    expect(Math.min(b.width, b.height), t(key)).toBeGreaterThanOrEqual(24);
  }
  await app.axe(label, '[role=dialog]', ['target-size: .bar']);
}
