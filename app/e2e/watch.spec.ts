// 다운로드 창의 미리보기(preview.md PV14, docs/design/system/patterns.md §6.6): 창을 연 것만으로는 요청이 없다 → 재생 단추 → watch_open 인자 →
// 실패 안내·[치지직에서 보기]. Playwright chromium은 실제 재생을 하지 않는다(§10): 웹뷰의 mp4 지원 여부는 스크립트로 고정하고(canPlayType),
// 재생기 화면은 media 오류 이벤트를 막아 모습만 확인한다. 매 단계 axe 위반 0. 화면 글자는 모두 e2e/copy.ts(copy deck)에서 가져온다.
import type { Page } from '@playwright/test';
import type { ResolvedDto } from '../src/lib/bindings';
import { liveResolved, vodResolved } from '../src/test/fixtures';
import { errorCopy, t } from './copy';
import { blocked, button, choose, controls, dialogOf, enabled, go, leave, mark, playStart, status, video } from './download-window';
import { expect, openDownload, test, type App } from './fixtures';
import type { Scenario } from './mock/backend';

const VOD = vodResolved();
const PLAY = VOD.meta.title;
/** 브라우저가 읽을 수 있는 자리표시 주소(`watch:` 주소는 console.error를 남긴다) */
const DUMMY_SRC = 'data:video/mp4;base64,AAAA';

/** 이 웹뷰가 mp4를 읽는지 고정한다(열기 전에 불러야 한다) */
const canPlay = (page: Page, value: '' | 'maybe') =>
  page.addInitScript((v) => {
    HTMLMediaElement.prototype.canPlayType = () => v;
  }, value);

/** media 오류를 앱이 보기 전에 삼킨다(존재하지 않는 주소 때문에 재생기가 곧바로 실패로 넘어가지 않게) */
const swallowMediaErrors = (page: Page) =>
  page.addInitScript(() => {
    window.addEventListener('error', (e) => e.target instanceof HTMLMediaElement && e.stopImmediatePropagation(), true);
  });

/** 창을 열고 이름 검사가 끝나 주 단추가 켜질 때까지 기다린다(꺼진 면의 대비는 잴 대상이 아니다) */
async function open(app: App, r: ResolvedDto = VOD, extra: Scenario = {}) {
  await app.open({ resolve: { [r.url]: r }, ...extra });
  await openDownload(app, r.url);
  await enabled(app);
}

test('창을 열기만 해서는 그림과 재생 단추만 있고 watch_open이 없다. 전체와 구간을 오가도 같다', async ({ app }) => {
  await canPlay(app.page, 'maybe');
  await swallowMediaErrors(app.page);
  await open(app, VOD, { watchSrc: DUMMY_SRC });
  await expect(playStart(app, PLAY)).toBeVisible();
  await expect(playStart(app, PLAY)).toHaveAttribute('title', t('watch.start.label'));
  await expect(video(app)).toHaveCount(0);
  await app.axe('미리보기를 열기 전', '[role=dialog]');
  await choose(app, 'range');
  await choose(app, 'whole');
  expect(await app.args('watch_open')).toEqual([]);
  await playStart(app, PLAY).click();
  await expect(video(app)).toBeVisible();
  expect(await app.args('watch_open')).toEqual([{ url: VOD.url, content: VOD.content }]);
});

test('재생 단추를 누르면 영상의 주소와 content로 watch_open을 부르고 재생기가 뜬다. 창을 닫으면 세션도 닫는다', async ({ app }) => {
  await canPlay(app.page, 'maybe');
  await swallowMediaErrors(app.page);
  await open(app, VOD, { watchSrc: DUMMY_SRC });
  await playStart(app, PLAY).click();
  const v = video(app);
  await expect(v).toBeVisible();
  // 접근 이름(VM 실기 vm-1): 이름은 영상 노드 하나에만(같은 이름 묶음이 두 겹이면 화면 읽기가 두 번 읽는다, 구현 중 변경 913).
  // 데이터가 오기 전에는 aria-busy, 오면 지워 웹뷰가 다시 계산하게 한다
  const name = t('watch.player.a11y', { title: PLAY });
  await expect(dialogOf(app).getByLabel(name, { exact: true })).toHaveCount(1);
  await expect(v).toHaveAccessibleName(name);
  await expect(v).toHaveAttribute('aria-busy', 'true');
  await v.evaluate((el) => el.dispatchEvent(new Event('loadeddata')));
  await expect(v).not.toHaveAttribute('aria-busy', /.*/);
  await expect(v).toHaveAccessibleName(name);
  await expect(v).toHaveAttribute('preload', 'metadata');
  await expect(v).toHaveAttribute('src', DUMMY_SRC);
  expect(await v.evaluate((el: HTMLVideoElement) => el.autoplay)).toBe(false);
  // [영상 전체]에서는 웹뷰의 조작 줄을 쓴다
  await expect(v).toHaveAttribute('controls', '');
  expect(await app.args('watch_open')).toEqual([{ url: VOD.url, content: VOD.content }]);
  await app.axe('미리보기 재생기', '[role=dialog]');

  expect(await app.args('watch_close')).toEqual([]);
  await leave(app).click();
  await expect(dialogOf(app)).toHaveCount(0);
  await expect.poll(() => app.args('watch_close')).toEqual([{ id: 'a'.repeat(32) }]);
});

test('웹뷰가 mp4를 읽지 못하면 실패 안내와 [치지직에서 보기]가 나오고, 누르면 content로 open_content_page를 부른다', async ({ app }) => {
  await canPlay(app.page, '');
  await open(app);
  await playStart(app, PLAY).click();
  await expect(dialogOf(app).getByRole('alert')).toContainText(t('watch.error.body'));
  await expect(video(app)).toHaveCount(0);
  await app.axe('미리보기 실패', '[role=dialog]');
  // 미리보기가 안 돼도 다운로드는 된다
  await enabled(app);
  await button(app, t('watch.openInChzzk.label')).click();
  await expect.poll(() => app.args('open_content_page')).toEqual([{ content: VOD.content }]);
});

test('열기에 실패하면 한 문구와 [다시 시도]가 나오고 재시도는 watch_open을 다시 부른다', async ({ app }) => {
  await canPlay(app.page, 'maybe');
  await open(app, VOD, { watch: 'error' });
  await playStart(app, PLAY).click();
  await expect(dialogOf(app).getByRole('alert')).toContainText(t('watch.error.body'));
  await app.axe('미리보기 열기 실패', '[role=dialog]');
  await button(app, t('action.retry')).click();
  await expect.poll(async () => (await app.args('watch_open')).length).toBe(2);
});

test('게이트가 거부하면 불러올 때와 같은 까닭으로 창 전체가 막힌다', async ({ app }) => {
  await canPlay(app.page, 'maybe');
  await open(app, VOD, { watch: 'denied' });
  await playStart(app, PLAY).click();
  // 소유권 거부는 막힘이라 warning(role=status)이다(DC-16 톤 표, 리뷰 M3 D6)
  const title = errorCopy({ code: 'notOwnContent' } as never, { place: 'resolve' }).title;
  await expect(dialogOf(app).locator('.notice.tone-warning').getByRole('status').filter({ hasText: title })).toBeVisible();
  await expect(dialogOf(app).getByRole('alert')).toHaveCount(0);
  await blocked(app);
  await expect(go(app)).toHaveAccessibleDescription(title);
  await expect(status(app)).toHaveText('');
  await expect(playStart(app, PLAY)).toHaveCount(0);
  await app.axe('미리보기 게이트 거부', '[role=dialog]');
});

test('생방송에는 미리보기가 없다', async ({ app }) => {
  const live = liveResolved();
  await open(app, live);
  await expect(playStart(app, live.meta.title)).toHaveCount(0);
  await expect(video(app)).toHaveCount(0);
  await expect(go(app)).toHaveText(t('card.live.start'));
  await app.axe('생방송 창(미리보기 없음)', '[role=dialog]');
});

test('영상 전체를 보는 동안에는 찍기·손잡이가 없고, [구간]으로 바꾸면 같은 영상에 생긴다', async ({ app }) => {
  await canPlay(app.page, 'maybe');
  await swallowMediaErrors(app.page);
  await open(app, VOD, { watchSrc: DUMMY_SRC });
  await playStart(app, PLAY).click();
  await expect(video(app)).toBeVisible();
  await video(app).evaluate((v) => (v.dataset.same = 'yes'));
  for (const side of ['start', 'end'] as const) await expect(mark(app, side)).toHaveCount(0);
  await expect(dialogOf(app).getByRole('slider')).toHaveCount(0);
  await expect(controls(app)).toHaveCount(0);
  await app.axe('일반 VOD 창(영상 전체)', '[role=dialog]');

  await choose(app, 'range');
  for (const side of ['start', 'end'] as const) await expect(mark(app, side)).toHaveCount(1);
  await expect(dialogOf(app).getByRole('slider')).toHaveCount(3);
  await expect(controls(app)).toHaveCount(1);
  await expect(video(app)).toHaveAttribute('data-same', 'yes');
  expect(await app.args('watch_open')).toHaveLength(1);
  await app.axe('일반 VOD 창(구간)', '[role=dialog]');
});

test('720×520에서도 [다운로드]는 스크롤 없이 화면 안에 있다', async ({ app }) => {
  await app.page.setViewportSize({ width: 720, height: 520 });
  await open(app, VOD, { watchSrc: DUMMY_SRC });
  await expect(go(app)).toBeInViewport({ ratio: 0.99 });
  await choose(app, 'range');
  await expect(go(app)).toBeInViewport({ ratio: 0.99 });
});
