// 내 파일(app.md 구현 중 변경 990): 찾기·거르기, 파일 창, 폴더에서 찾기.
import type { Locator } from '@playwright/test';
import type { LibraryRecordDto } from '../src/lib/bindings';
import { channelVideos } from '../src/test/channelFixtures';
import { resolved } from '../src/test/fixtures';
import { MY_CHANNEL_ID, signedInAs } from '../src/test/jobFixtures';
import { formatFileSize, revealLabel, sizeBaseOf, t } from './copy';
import { pick } from './select';
import { expect, test, type App } from './fixtures';
import type { Scenario } from './mock/backend';

const day = (d: number, h = 12) => Date.UTC(2026, 11, d, h - 9) / 1000;
const NOW = new Date(Date.UTC(2026, 11, 28, 6));
const DRIVE = 'E:';
const rec = (id: number, title: string, over: Partial<LibraryRecordDto> = {}): LibraryRecordDto => ({
  id,
  jobId: 1000 + id,
  content: { kind: 'video', videoNo: 5000 + id },
  channelId: 'a',
  channelName: '별마루',
  title,
  origin: 'downloaded',
  playbackKind: 'liveRewindHls',
  qualityLabel: '1080p',
  audioOnly: false,
  range: null,
  rangeUnknown: false,
  output: `/v/${id}.mp4`,
  drive: DRIVE,
  bytes: 2 ** 30,
  finishedAt: day(28) + id,
  broadcastAt: '2026-12-20 20:00:00',
  publishedAt: null,
  durationSecs: 3600,
  live: null,
  replaced: false,
  thumb: null,
  linkedVideo: null,
  ...over,
});
/** 위에서부터 셋째 줄이 '산책하며' */
const FEW = [
  rec(4, '금요일 신작'),
  rec(3, '모래성 쌓기', { channelId: 'b', channelName: '달빛라디오' }),
  rec(2, '산책하며 이야기하기'),
  rec(1, '첫 소절', { content: { kind: 'clip', clipId: 'c1' }, finishedAt: day(27) }),
];
const MANY = Array.from({ length: 40 }, (_, i) => rec(100 - i, `긴 목록 ${i + 1}`));

const search = (app: App) => app.page.getByRole('searchbox', { name: t('files.search') });
const tab = (app: App) => app.page.locator('[data-view-button="files"]');
const row = (app: App, id: number) => app.page.locator(`[data-file="${id}"]`);
/** 줄의 단추 가운데 [⋯]가 아닌 것(폴더 또는 '찾을 수 없음') */
const fileButton = (app: App, id: number) => row(app, id).locator('button:not([aria-haspopup])');
const rows = (app: App) => app.page.locator('[data-file]');
const lost = (app: App, id: number) => row(app, id).getByRole('button', { name: t('file.notFound') });
const windowOf = (app: App) => app.page.getByRole('dialog');
const scrollTop = (app: App) => app.page.locator('.main').evaluate((el) => el.scrollTop);
const noSideScroll = (root: Locator) => root.evaluate((el) => el.scrollWidth - el.clientWidth);

/** 내 파일로 들어간다 */
async function open(app: App, scenario: Scenario) {
  await app.page.clock.setFixedTime(NOW);
  await app.open(scenario);
  await tab(app).click();
  await expect(app.page.getByRole('heading', { name: t('files.title'), level: 1 })).toBeVisible();
}

test('들어가면 찾기 칸, 뒤로 가면 [내 파일]. 다시 들어가면 맨 위에서 연다', async ({ app }) => {
  await open(app, { library: MANY });
  await expect(search(app)).toBeFocused();
  await row(app, 70).scrollIntoViewIfNeeded();
  expect(await scrollTop(app)).toBeGreaterThan(0);
  await app.page.getByRole('button', { name: t('header.back') }).click();
  await expect(tab(app)).toBeFocused();
  await tab(app).click();
  await expect(search(app)).toBeFocused();
  expect(await scrollTop(app)).toBe(0);
});

test('설정에 다녀오면 보던 자리에서 이어진다', async ({ app }) => {
  await open(app, { library: MANY });
  await row(app, 70).scrollIntoViewIfNeeded();
  const at = await scrollTop(app);
  await app.page.getByRole('button', { name: t('header.settings') }).click();
  await app.page.getByRole('button', { name: t('header.back') }).click();
  await expect(rows(app).first()).toBeAttached();
  expect(Math.abs((await scrollTop(app)) - at)).toBeLessThanOrEqual(1);
});

test('200줄 넘게 넘겨 보다가 설정에 다녀와도 보던 자리다. 홈에서 다시 들어가면 처음 200줄이다', async ({ app }) => {
  await open(app, { library: Array.from({ length: 450 }, (_, i) => rec(1000 - i, `긴 목록 ${i + 1}`)) });
  await expect(rows(app)).toHaveCount(200);
  await rows(app).last().scrollIntoViewIfNeeded();
  await expect(rows(app)).toHaveCount(400);
  await rows(app).nth(350).scrollIntoViewIfNeeded();
  const at = await scrollTop(app);
  await app.page.getByRole('button', { name: t('header.settings') }).click();
  await app.page.getByRole('button', { name: t('header.back') }).click();
  await expect(rows(app).nth(350)).toBeInViewport();
  expect(Math.abs((await scrollTop(app)) - at)).toBeLessThanOrEqual(1);
  await app.page.getByRole('button', { name: t('header.back') }).click();
  await tab(app).click();
  await expect(rows(app)).toHaveCount(200);
  expect(await scrollTop(app)).toBe(0);
});

test('거르기는 다녀와도 남고, 새로고침하면 처음으로 돌아간다', async ({ app }) => {
  await open(app, { library: FEW });
  await expect(rows(app)).toHaveCount(4);
  await search(app).fill('ㅅㅊ');
  await expect(rows(app)).toHaveCount(1);
  await search(app).fill('1220');
  await expect(rows(app)).toHaveCount(4);
  await pick(app.page.getByRole('combobox', { name: t('common.channel') }), '별마루');
  await pick(app.page.getByRole('combobox', { name: t('common.sort') }), t('files.sort.size'));
  await expect(rows(app)).toHaveCount(3);
  await expect(app.page.getByRole('heading', { level: 2 })).toHaveCount(0);
  await app.page.getByRole('button', { name: t('header.back') }).click();
  await tab(app).click();
  await expect(search(app)).toHaveValue('1220');
  await expect(rows(app)).toHaveCount(3);
  await app.page.reload();
  await tab(app).click();
  await expect(search(app)).toHaveValue('');
  await expect(rows(app)).toHaveCount(4);
});

test('찾은 것이 없으면 거르기를 풀고 이어서 찾는다', async ({ app }) => {
  await open(app, { library: FEW });
  await pick(app.page.getByRole('combobox', { name: t('common.kind') }), t('kind.clip'));
  await search(app).fill('산책');
  await expect(app.page.getByRole('heading', { name: t('files.empty.title') })).toBeVisible();
  await expect(app.page.locator('[data-live-announcer]')).toContainText(t('files.empty.title'));
  await app.page.getByRole('button', { name: t('files.empty.action') }).click();
  await expect(rows(app)).toHaveCount(1);
  await expect(search(app)).toBeFocused();
  await expect(search(app)).toHaveValue('산책');
});

test('옮긴 파일을 고르면 보통 줄이 되고, 닫으면 초점이 그 줄의 폴더 단추로 간다', async ({ app }) => {
  await open(app, { library: FEW, libraryFiles: { 2: 'missing', 1: 'missing' }, relink: { kind: 'linked', others: 1 } });
  await lost(app, 2).click();
  const dialog = windowOf(app);
  await expect(dialog.getByRole('button', { name: t('common.close') })).toBeFocused();
  await dialog.getByRole('button', { name: t('file.pick') }).click();
  await expect(dialog.getByRole('status')).toHaveText(t('file.linkedMore', { n: 1 }));
  await expect(dialog.getByRole('button', { name: t('common.close') })).toBeFocused();
  expect(await app.args('relink_library_file')).toEqual([{ id: 2, title: t('file.pickTitle') }]);
  await app.page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(lost(app, 1)).toHaveCount(0);
  await expect(fileButton(app, 2)).toBeFocused();
  await app.page.keyboard.press('Enter');
  await expect.poll(() => app.args('reveal_library_file')).toEqual([{ id: 2 }]);
});

test('Windows: 줄을 잡아 끌면 그 파일과 그림을 셸에 넘기고, 단추와 없는 파일은 끌리지 않는다', async ({ app }, info) => {
  await open(app, { platform: 'windows', library: FEW, libraryFiles: { 2: 'missing' } });
  await expect(lost(app, 2)).toBeVisible();
  const pull = async (target: Locator) => {
    const b = (await target.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await app.page.mouse.move(x, y);
    await app.page.mouse.down();
    await app.page.mouse.move(x - 40, y + 20, { steps: 5 });
    await app.page.mouse.up();
  };
  await pull(row(app, 2).locator('.title'));
  await pull(fileButton(app, 4));
  await pull(row(app, 4).locator('.title'));
  await expect.poll(async () => (await app.args('drag_library_file')).length).toBe(1);
  const [{ ids, picture }] = (await app.args('drag_library_file')) as { ids: number[]; picture: { width: number; height: number; rgba: string } }[];
  expect(ids).toEqual([4]);
  const px = Buffer.from(picture.rgba, 'base64');
  expect(px.length).toBe(picture.width * picture.height * 4);
  // 기본 그림(정사각형)이 아니라 장면과 제목이 나란한 카드다
  expect(picture.width).toBeGreaterThan(picture.height * 2);
  await expect(row(app, 4)).toHaveCSS('cursor', 'grab');
  await expect(fileButton(app, 4)).toHaveCSS('cursor', 'default');
  const url = await app.page.evaluate(({ width, height, rgba }) => {
    const c = Object.assign(document.createElement('canvas'), { width, height });
    const bytes = Uint8ClampedArray.from(atob(rgba), (ch) => ch.charCodeAt(0));
    c.getContext('2d')!.putImageData(new ImageData(bytes, width, height), 0, 0);
    return c.toDataURL();
  }, picture);
  await info.attach('drag-picture', { body: Buffer.from(url.split(',')[1], 'base64'), contentType: 'image/png' });
});

test('Windows: 고른 줄을 끌면 고른 파일이 함께 나가고, 고르지 않은 줄은 그것만 나간다', async ({ app }, info) => {
  await open(app, { platform: 'windows', library: FEW, libraryFiles: { 2: 'missing' } });
  await expect(lost(app, 2)).toBeVisible();
  const ids = FEW.map((r) => r.id);
  const shown = await app.page.locator('[data-file]').evaluateAll((l) => l.map((e) => Number((e as HTMLElement).dataset.file)));
  // 첫 줄을 고르고 Shift로 끝에서 둘째 줄까지 고른다
  const box = (id: number) => row(app, id).getByRole('checkbox');
  await box(shown[0]).click();
  await box(shown.at(-2)!).click({ modifiers: ['Shift'] });
  for (const id of shown.slice(0, -1)) await expect(box(id)).toBeChecked();
  await expect(box(shown.at(-1)!)).not.toBeChecked();
  const pull = async (id: number) => {
    const b = (await row(app, id).locator('.title').boundingBox())!;
    await app.page.mouse.move(b.x + 20, b.y + b.height / 2);
    await app.page.mouse.down();
    await app.page.mouse.move(b.x + 60, b.y + b.height / 2 + 20, { steps: 5 });
    await app.page.mouse.up();
  };
  await pull(shown.find((id) => id !== 2)!);
  await pull(shown.at(-1)!);
  await expect.poll(async () => (await app.args('drag_library_file')).length).toBe(2);
  const calls = (await app.args('drag_library_file')) as { ids: number[]; picture: { width: number; height: number; rgba: string } }[];
  expect(calls[0].ids).toEqual(shown.slice(0, -1).filter((id) => id !== 2));
  expect(calls[1].ids).toEqual([shown.at(-1)]);
  expect(ids).toContain(calls[1].ids[0]);
  const url = await app.page.evaluate(({ width, height, rgba }) => {
    const c = Object.assign(document.createElement('canvas'), { width, height });
    c.getContext('2d')!.putImageData(new ImageData(Uint8ClampedArray.from(atob(rgba), (ch) => ch.charCodeAt(0)), width, height), 0, 0);
    return c.toDataURL();
  }, calls[0].picture);
  await info.attach('drag-many', { body: Buffer.from(url.split(',')[1], 'base64'), contentType: 'image/png' });
});

test('파일이 있는 줄도 [⋯]에서 기록을 지우고 되돌린다', async ({ app }) => {
  await open(app, { library: FEW });
  await expect(row(app, 4)).toBeVisible();
  await row(app, 4).locator('[aria-haspopup="menu"]').click();
  await app.page.getByRole('menuitem', { name: t('file.forget') }).click();
  await expect(row(app, 4)).toHaveCount(0);
  await expect.poll(() => app.args('remove_library_record')).toEqual([{ id: 4, stage: 'hold' }]);
  await app.page.getByRole('button', { name: t('action.undo') }).click();
  await expect(row(app, 4)).toBeVisible();
});

test('여러 줄을 골라 한꺼번에 지우고 되돌린다. 거르기로 가려진 줄은 지우지 않는다', async ({ app }) => {
  await open(app, { library: FEW });
  const { page } = app;
  const all = page.getByRole('checkbox', { name: t('list.selectAll') });
  const remove = page.getByRole('button', { name: t('action.remove') });
  const total = await rows(app).count();
  await expect(remove).toHaveCount(0);
  await all.click();
  await expect(page.getByText(t('list.selected', { n: String(total) }))).toBeVisible();
  await search(app).fill('금요일');
  await expect(rows(app)).toHaveCount(1);
  await expect(page.getByText(t('list.selected', { n: '1' }))).toBeVisible();
  await remove.click();
  await expect.poll(() => app.args('remove_library_record')).toEqual([{ id: 4, stage: 'hold' }]);
  await search(app).fill('');
  await expect(rows(app)).toHaveCount(total - 1);
  await remove.click();
  await expect(rows(app)).toHaveCount(0);
  await page.getByRole('button', { name: t('action.undo') }).click();
  await expect(rows(app)).toHaveCount(total);
  await expect(remove).toHaveCount(0);
});

test('없어진 파일의 [다시 다운로드]는 다운로드 창으로 이어지고, 닫으면 그 줄로 돌아온다', async ({ app }) => {
  const url = 'https://chzzk.naver.com/video/5002';
  await open(app, { library: FEW, libraryFiles: { 2: 'missing' }, resolve: { [url]: resolved({ url, content: { kind: 'video', videoNo: 5002 } }) } });
  await lost(app, 2).click();
  await windowOf(app).getByRole('button', { name: t('file.again') }).click();
  await expect(windowOf(app)).toHaveCount(1);
  await expect(windowOf(app).locator('.download')).toBeVisible();
  await app.page.keyboard.press('Escape');
  await expect(windowOf(app)).toHaveCount(0);
  await expect(lost(app, 2)).toBeFocused();
  // 다운로드 창은 내 파일 위에 떴다: 화면은 그대로다
  await expect(search(app)).toBeVisible();
});

test('파일 창이 열린 사이 파일이 돌아와 누르던 단추가 사라져도 키보드로 닫힌다', async ({ app }) => {
  await open(app, { library: FEW, libraryFiles: { 2: 'missing' } });
  await lost(app, 2).click();
  const dialog = windowOf(app);
  await dialog.getByRole('button', { name: t('file.pick') }).focus();
  await app.ctl((c) => c.windowFocus(false), null);
  await app.ctl((c) => c.setLibraryFiles({ 2: 'present' }), null);
  await app.ctl((c) => c.windowFocus(true), null);
  await expect(dialog.getByRole('button', { name: t('file.pick') })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: t('common.close') })).toBeFocused();
  await app.page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(fileButton(app, 2)).toBeFocused();
});

test('홈에서 찾은 말로 내 파일을 찾고, 돌아가면 홈의 찾는 말이 남아 있다', async ({ app }) => {
  const { page } = app;
  await page.clock.setFixedTime(NOW);
  await app.open({ library: FEW, auth: signedInAs(MY_CHANNEL_ID), channels: { [MY_CHANNEL_ID]: { videos: channelVideos([1, 2, 3]) } } });
  await page.getByRole('searchbox').fill('모래성');
  await page.getByRole('button', { name: t('home.findFiles') }).click();
  await expect(search(app)).toHaveValue('모래성');
  await expect(search(app)).toBeFocused();
  await expect(rows(app)).toHaveCount(1);
  await expect(row(app, 3)).toBeVisible();
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('모래성');
  await expect(tab(app)).toBeFocused();
});

/** 창이 떠오르는 움직임이 끝날 때까지 */
const settled = (page: App['page']) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

test('파일을 휴지통으로 보낸다: 먼저 묻고, 그만두면 그대로다', async ({ app }, info) => {
  await open(app, { library: FEW });
  const { page } = app;
  const more = row(app, 2).getByRole('button', { name: t('a11y.more', { title: '산책하며 이야기하기' }) });
  const dialog = page.getByRole('alertdialog');
  const ask = async () => {
    await more.click();
    await page.getByRole('menuitem', { name: t('file.trash') }).click();
    await expect(dialog).toContainText('산책하며 이야기하기');
  };
  await more.click();
  await settled(page);
  await info.attach('trash-menu', { body: await page.screenshot(), contentType: 'image/png' });
  await page.keyboard.press('Escape');
  await ask();
  await expect(dialog.getByRole('button', { name: t('dialog.cancel.keepPaused') })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(row(app, 2)).toBeVisible();
  await expect(more).toBeFocused();
  expect(await app.args('trash_library_files')).toEqual([]);
  await ask();
  await settled(page);
  await info.attach('trash-one', { body: await page.screenshot(), contentType: 'image/png' });
  await dialog.getByRole('button', { name: t('file.trash') }).click();
  await expect(row(app, 2)).toHaveCount(0);
  await expect(page.getByText(t('toast.trashed', { title: '산책하며 이야기하기' })).first()).toBeVisible();
  await expect(fileButton(app, 1)).toBeFocused();
  expect(await app.args('trash_library_files')).toEqual([{ ids: [2] }]);
});

test('골라서 휴지통으로 보낸다: 없는 파일은 세지 않고, 못 보낸 파일은 남아 까닭을 말한다', async ({ app }, info) => {
  await open(app, { library: FEW, libraryFiles: { 2: 'missing' }, trash: { 3: 'noTrash' } });
  const { page } = app;
  await expect(lost(app, 2)).toBeVisible();
  const total = await rows(app).count();
  await page.getByRole('checkbox', { name: t('list.selectAll') }).click();
  await page.getByRole('button', { name: t('file.trash') }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(t('dialog.trashMany.title', { n: String(total - 1) }));
  await settled(page);
  await info.attach('trash-many', { body: await page.screenshot(), contentType: 'image/png' });
  await dialog.getByRole('button', { name: t('file.trash') }).click();
  await expect(rows(app)).toHaveCount(2);
  await expect(row(app, 2)).toBeVisible();
  await expect(row(app, 3)).toBeVisible();
  await expect(page.getByText(t('toast.trash.noTrash', { n: '1' })).first()).toBeVisible();
  await settled(page);
  await info.attach('trash-left', { body: await page.screenshot(), contentType: 'image/png' });
});

test('마지막 파일까지 휴지통으로 보내면 창이 닫히고 초점이 남는다', async ({ app }) => {
  await open(app, { library: FEW });
  const { page } = app;
  await page.getByRole('checkbox', { name: t('list.selectAll') }).click();
  await page.getByRole('button', { name: t('file.trash') }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: t('file.trash') }).click();
  await expect(rows(app)).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  await tab(app).click();
});

test('기록을 지우고 되돌린다', async ({ app }) => {
  await open(app, { library: FEW, libraryFiles: { 2: 'missing' } });
  await lost(app, 2).click();
  await windowOf(app).getByRole('button', { name: t('file.forget') }).click();
  await expect(windowOf(app)).toHaveCount(0);
  await expect(row(app, 2)).toHaveCount(0);
  // 다음 줄의 단추
  await expect(fileButton(app, 1)).toBeFocused();
  await expect(app.page.getByText(t('toast.removed', { title: '산책하며 이야기하기' })).first()).toBeVisible();
  await app.page.getByRole('button', { name: t('action.undo') }).click();
  await expect(lost(app, 2)).toBeVisible();
  expect((await app.args('remove_library_record')).map((a) => (a as { stage: string }).stage)).toEqual(['hold', 'undo']);
});

test('지우고 되돌리기가 떠 있는 동안 새로고침해도 돌아오지 않는다', async ({ app }) => {
  await open(app, { library: FEW, libraryFiles: { 2: 'missing' } });
  await lost(app, 2).click();
  await windowOf(app).getByRole('button', { name: t('file.forget') }).click();
  await expect(row(app, 2)).toHaveCount(0);
  await app.page.reload();
  await tab(app).click();
  await expect(rows(app)).toHaveCount(3);
  await expect(row(app, 2)).toHaveCount(0);
});

test('드라이브가 없으면 누를 것이 없고, 다시 꽂고 돌아오면 보통 줄이 된다', async ({ app }) => {
  await open(app, { library: FEW, libraryFiles: { 2: 'driveMissing' } });
  await expect(row(app, 2)).toContainText(t('file.driveGone'));
  await expect(row(app, 2)).toContainText(t('files.drive', { drive: DRIVE }).replace(' ', '\u00a0'));
  await expect(fileButton(app, 2)).toHaveCount(0);
  await app.ctl((c) => c.windowFocus(false), null);
  await app.ctl((c) => c.setLibraryFiles({ 2: 'present' }), null);
  await app.ctl((c) => c.windowFocus(true), null);
  await expect(fileButton(app, 2)).toBeVisible();
  await expect(row(app, 2)).not.toContainText(t('file.driveGone'));
});

test.describe('폴더에서 찾기', () => {
  const button = (app: App) => app.page.getByRole('button', { name: t('library.scan') });

  test('찾은 파일을 목록에 더하고 알린다', async ({ app }) => {
    await open(app, { library: [], scan: { linked: 2, already: 0, noAddress: 1, truncated: false, records: FEW.slice(0, 2) } });
    await expect(app.page.getByRole('heading', { name: t('files.title'), level: 1 })).toBeFocused();
    await button(app).click();
    await expect(rows(app)).toHaveCount(2);
    await expect(search(app)).toBeFocused();
    const said = `${t('files.scan.done', { n: 2 })}. ${t('files.scan.noAddress', { n: 1 }).replace(/\.$/, '')}`;
    await expect(app.page.getByText(said, { exact: true }).first()).toBeVisible();
  });

  test('새로 더할 것이 없거나 다 못 봤으면 그렇게 말한다', async ({ app }) => {
    await open(app, { library: FEW, scan: { linked: 0, already: 4, noAddress: 0, truncated: true } });
    await button(app).click();
    await expect(app.page.getByText(`${t('files.scan.none')}. ${t('files.scan.truncated').replace(/\.$/, '')}`, { exact: true }).first()).toBeVisible();
    await expect(button(app)).toBeFocused();
  });

  test('취소하면 아무 말이 없고, 실패하면 오류를 알린다', async ({ app }) => {
    await open(app, { library: FEW });
    await button(app).click();
    await expect.poll(() => app.args('scan_library_folder')).toEqual([{ title: t('files.scan.pickTitle') }]);
    await expect(app.page.locator('.toaster .notice')).toHaveCount(0);
    await app.ctl((c) => c.failNext('scan_library_folder', { code: 'settings', message: 'x', stage: null, resumable: false, payload: null }), null);
    await button(app).click();
    await expect(app.page.getByText(t('files.saveFailed'), { exact: true }).first()).toBeVisible();
  });
});

test('기록을 읽지 못하면 다시 시도한다', async ({ app }) => {
  await open(app, { library: FEW, fail: { list_library: { code: 'settings', message: 'x', stage: null, resumable: false, payload: null } } });
  await expect(app.page.getByRole('alert')).toContainText(t('files.loadFailed'));
  await app.page.getByRole('button', { name: t('action.retry') }).click();
  await expect(rows(app)).toHaveCount(4);
  await expect(search(app)).toBeFocused();
});

test('키보드만으로 찾고, 파일 창을 열고, 닫고, 홈으로 간다', async ({ app }) => {
  await open(app, { library: FEW, libraryFiles: { 2: 'missing' } });
  const kb = app.page.keyboard;
  await expect(search(app)).toBeFocused();
  await kb.type('산책');
  await expect(rows(app)).toHaveCount(1);
  for (const name of ['common.channel', 'common.kind', 'common.sort'] as const) {
    await kb.press('Tab');
    await expect(app.page.getByRole('combobox', { name: t(name) })).toBeFocused();
  }
  for (const name of [t('list.selectAll'), '산책하며 이야기하기']) {
    await kb.press('Tab');
    await expect(app.page.getByRole('checkbox', { name })).toBeFocused();
  }
  await kb.press('Tab');
  await expect(lost(app, 2)).toBeFocused();
  await kb.press('Enter');
  await expect(windowOf(app).getByRole('button', { name: t('common.close') })).toBeFocused();
  await kb.press('Escape');
  await expect(windowOf(app)).toHaveCount(0);
  await expect(lost(app, 2)).toBeFocused();
  await kb.press('Escape');
  await expect(search(app)).toHaveValue('');
  await expect(rows(app)).toHaveCount(4);
  await kb.press('Escape');
  await expect(tab(app)).toBeFocused();
});

const MIXED: Scenario = {
  library: [
    rec(4, '아주 긴 제목이 이어지는 영상 '.repeat(4), { channelName: '이름이아주긴채널'.repeat(3), range: { startMs: 60_000, endMs: 120_000 } }),
    ...FEW.slice(1),
  ],
  libraryFiles: { 3: 'different', 2: 'missing', 1: 'driveMissing' },
};

for (const mode of ['light', 'dark', 'forced'] as const) {
  test(`접근성 위반이 없다(${mode})`, async ({ app }) => {
    await app.page.emulateMedia(mode === 'forced' ? { forcedColors: 'active' } : { colorScheme: mode });
    await open(app, { ...MIXED, relink: { kind: 'linked', others: 0 } });
    await expect(lost(app, 2)).toBeVisible();
    await app.axe('내 파일');
    await lost(app, 2).click();
    const dialog = windowOf(app);
    await expect(dialog).toBeVisible();
    await app.axe('파일 창: 없음');
    await dialog.getByRole('button', { name: t('file.pick') }).click();
    await expect(dialog.getByRole('button', { name: t('action.openFile') })).toBeVisible();
    await app.axe('파일 창: 있음');
    await app.page.keyboard.press('Escape');
    await search(app).fill('없는 말');
    await expect(app.page.getByRole('heading', { name: t('files.empty.title') })).toBeVisible();
    await app.axe('찾은 것 없음');
  });
}

for (const [name, width, textScale] of [['폭 560', 560, 'default'], ['아주 큰 글자', 960, 'x-large']] as const) {
  test(`${name}에서는 없는 파일의 말이 아랫줄로 내려가고, 제목과 크기는 다른 줄과 나란하다`, async ({ app }) => {
    await app.page.setViewportSize({ width, height: 700 });
    await open(app, { library: FEW, libraryFiles: { 2: 'missing', 3: 'driveMissing' }, settings: { textScale } });
    await row(app, 2).scrollIntoViewIfNeeded();
    await expect(lost(app, 2)).toBeVisible();
    const box = async (id: number, part: string) => (await row(app, id).locator(part).first().boundingBox())!;
    const right = (b: { x: number; width: number }) => b.x + b.width;
    // 두 말의 시작선이 같다
    const from = async (id: number, part: string) => (await box(id, part)).x;
    expect(Math.abs((await from(2, '.file-alert .icon')) - (await from(3, '.file-state')))).toBeLessThanOrEqual(1);
    expect(Math.abs((await from(2, '.file-alert .icon')) - (await from(2, '.file-thumb')))).toBeLessThanOrEqual(1);
    for (const [id, state] of [[2, '.file-alert'], [3, '.file-state']] as const) {
      const [text, size, said] = [await box(id, '.text'), await box(id, '.size'), await box(id, state)];
      expect(size.y).toBeLessThan(text.y + text.height);
      expect(Math.abs(right(size) - right(await box(4, '.size')))).toBeLessThanOrEqual(1);
      expect(said.y).toBeGreaterThanOrEqual(text.y + text.height);
      expect(await row(app, id).locator('.title').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
}

test('가장 좁은 창에서도 파일 상태가 달라도 크기와 더 보기가 모든 줄에서 같은 자리다', async ({ app }) => {
  await app.page.setViewportSize({ width: 720, height: 700 });
  // 채널 이름과 방송 날짜가 함께 있는 줄이 가장 길다
  const library = [4, 3, 2, 1].map((id) => rec(id, `영상 ${id}`, { channelName: '테스트 채널', broadcastAt: '2025-12-20 20:00:00' }));
  await open(app, { library, libraryFiles: { 1: 'different', 2: 'missing', 3: 'driveMissing' } });
  const middle = (id: number) => row(app, id).evaluate((li) => {
    const [a, b] = [li.getBoundingClientRect(), li.querySelector('.end')!.getBoundingClientRect()];
    return { off: Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)), height: a.height, title: li.querySelector('.text')!.getBoundingClientRect().width };
  });
  for (const id of [1, 2, 3]) {
    await row(app, id).scrollIntoViewIfNeeded();
    await expect(row(app, id).locator('.file-state')).toBeVisible();
    const [it, plain] = [await middle(id), await middle(4)];
    expect(it.off).toBeLessThanOrEqual(1);
    // 빠진 드라이브는 어느 드라이브인지도 적어 글이 한 줄 더 있다
    if (id !== 3) expect(Math.abs(it.height - plain.height)).toBeLessThanOrEqual(1);
    expect(it.title).toBeGreaterThanOrEqual(150);
  }
});

test('긴 채널 이름이 있어도 거르기 줄은 한 줄이고, 펼친 목록에서는 이름이 다 보인다', async ({ app }) => {
  const channelName = '달빛 아래 라디오 다시듣기 채널 그리고 더 길게 이어지는 이름';
  await open(app, { library: [...FEW, rec(9, '긴 이름의 영상', { channelId: 'z', channelName })] });
  const box = (name: 'common.channel' | 'common.kind' | 'common.sort') => app.page.getByRole('combobox', { name: t(name) });
  for (const width of [720, 960]) {
    await app.page.setViewportSize({ width, height: 520 });
    const y = (await search(app).boundingBox())!.y;
    for (const name of ['common.channel', 'common.kind', 'common.sort'] as const) expect(Math.abs((await box(name).boundingBox())!.y - y)).toBeLessThanOrEqual(1);
    expect((await box('common.channel').boundingBox())!.width).toBeLessThanOrEqual(180);
  }
  await box('common.channel').click();
  const option = app.page.getByRole('option', { name: channelName });
  expect(await option.evaluate((e) => [e.scrollWidth - e.clientWidth, e.getBoundingClientRect().height])).toEqual([0, 28]);
  await option.click();
  await expect(rows(app)).toHaveCount(1);
  expect(await box('common.channel').locator('.select-value').evaluate((e) => [getComputedStyle(e).textOverflow, e.scrollWidth > e.clientWidth])).toEqual(['ellipsis', true]);
});

for (const kind of ['otherVideo', 'taken'] as const) {
  test(`파일 창의 오류 상자는 위의 글과 떨어져 있다(${kind})`, async ({ app }) => {
    await open(app, { library: FEW, libraryFiles: { 2: 'missing' }, relink: { kind } });
    await lost(app, 2).click();
    const dialog = windowOf(app);
    await dialog.getByRole('button', { name: t('file.pick') }).click();
    const alert = dialog.locator('.notice');
    await expect(alert).toContainText(t(kind === 'taken' ? 'file.taken' : 'file.otherVideo'));
    const [help, box] = [(await dialog.locator('.help').boundingBox())!, (await alert.boundingBox())!];
    expect(box.y - (help.y + help.height)).toBeGreaterThanOrEqual(12);
  });
}

test('폭 320과 아주 큰 글자에서도 가로로 넘치지 않는다', async ({ app }) => {
  await app.page.setViewportSize({ width: 320, height: 700 });
  await open(app, { ...MIXED, settings: { textScale: 'x-large' } });
  // 화면에 들어온 줄만 확인한다
  await row(app, 2).scrollIntoViewIfNeeded();
  await expect(lost(app, 2)).toBeVisible();
  expect(await noSideScroll(app.page.locator('.main'))).toBeLessThanOrEqual(0);
  await lost(app, 2).click();
  expect(await noSideScroll(windowOf(app))).toBeLessThanOrEqual(0);
  await expect(windowOf(app).getByRole('button', { name: t('file.pick') })).toBeInViewport();
});

test('줄에는 무엇을 언제 받았는지와 크기가 있다', async ({ app }) => {
  await open(app, { platform: 'windows', library: FEW });
  const size = formatFileSize(2 ** 30, sizeBaseOf('windows'));
  await expect(row(app, 4)).toContainText(size);
  await expect(fileButton(app, 4)).toHaveAccessibleName(t('a11y.file.reveal', { title: '금요일 신작', what: t('files.whole'), action: revealLabel('windows') }));
  const total = formatFileSize(3 * 2 ** 30, sizeBaseOf('windows'));
  await expect(app.page.getByRole('heading', { name: t('files.group', { day: t('files.today'), n: 3, size: total }) })).toBeVisible();
});
