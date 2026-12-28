// 구간 받기(range.md §5.7, docs/design/system/patterns.md §6.6): 다운로드 창 [구간] → 시각 → [구간 다운로드] → 작업 행 조각.
// 가짜 백엔드가 check_output에서 접미사를 붙인다. 화면 글자는 모두 e2e/copy.ts(copy deck)에서 가져온다.
import type { ResolvedDto } from '../src/lib/bindings';
import { liveResolved, resolved, vodResolved } from '../src/test/fixtures';
import { errorCopy, rangeChip, t } from './copy';
import { blocked, choose, dialogOf, enabled, field, go, hint, leave, length, nameRow, part, pickQuality, quality, requests, savedAs, setTimes } from './download-window';
import { expect, openDownload, openJobs, test, type App } from './fixtures';
import { listOf } from './select';
import { jobRowName } from '../src/test/jobRow';

const url = (app: App) => app.page.locator('#url-input');

async function open(app: App, r: ResolvedDto = resolved()) {
  await app.open({ resolve: { [r.url]: r } });
  await openDownload(app, r.url);
  await enabled(app);
}
async function openRange(app: App, r?: ResolvedDto) {
  await open(app, r);
  await choose(app, 'range');
}

test('구간을 골라 받으면 이름에 구간이 한 번 붙고 작업 행에 조각이 보인다', async ({ app }) => {
  const r = resolved();
  await open(app, r);
  await expect(part(app, 'whole')).toBeChecked();
  await choose(app, 'range');
  await setTimes(app, '0:10:00', '0:20:00');
  await expect(length(app)).toHaveText('0:10:00');
  await savedAs(app, `${r.suggestedFileName} (0.10.00~0.20.00).mp4`);
  await enabled(app);
  await app.axe('구간을 정한 창', '[role=dialog]');

  await go(app).click();
  await expect.poll(async () => (await requests(app)).length).toBe(1);
  const [req] = await requests(app);
  expect(req.range).toEqual({ startMs: 600000, endMs: 1200000 });
  expect(req.fileName).toBe(`${r.suggestedFileName} (0.10.00~0.20.00)`);
  expect((req.fileName as string).split('(0.10.00~')).toHaveLength(2);
  await leave(app).click();
  await openJobs(app);
  const item = app.page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item.locator('.job-meta')).toContainText(`1080p · ${rangeChip({ startMs: 600000, endMs: 1200000 })}`);
});

test('손대지 않고 받으면 구간이 없다([영상 전체])', async ({ app }) => {
  await open(app);
  await expect(part(app, 'whole')).toBeChecked();
  await go(app).click();
  await expect(dialogOf(app)).toHaveCount(0);
  const reqs = await requests(app);
  expect(reqs).toHaveLength(1);
  expect('range' in reqs[0]).toBe(false);
});

test('고치다 닫으면 묻지 않고 닫히며, 다시 열면 적은 시각이 그대로라 그 구간으로 받는다', async ({ app }) => {
  const r = resolved();
  await openRange(app, r);
  await setTimes(app, '0:10:00', '0:20:00');
  await field(app, 'start').fill('0:15:00');
  await leave(app).click();
  await expect(dialogOf(app)).toHaveCount(0);
  await expect(app.page.getByRole('alertdialog')).toHaveCount(0);
  await expect(url(app)).toBeFocused();
  await openDownload(app, r.url);
  await expect(part(app, 'range')).toBeChecked();
  await expect(field(app, 'start')).toHaveValue('0:15:00');
  await expect(field(app, 'end')).toHaveValue('0:20:00');
  await enabled(app);
  await go(app).click();
  await expect.poll(async () => (await requests(app)).map((q) => q.range)).toEqual([{ startMs: 900000, endMs: 1200000 }]);
});

test('구간을 정한 뒤 [영상 전체]로 바꾸면 곧바로 전체다: 이름의 구간도 사라진다', async ({ app }) => {
  const r = resolved();
  await openRange(app, r);
  await setTimes(app, '0:10:00', '0:20:00');
  await savedAs(app, `${r.suggestedFileName} (0.10.00~0.20.00).mp4`);
  await choose(app, 'whole');
  await savedAs(app, `${r.suggestedFileName}.mp4`);
  await enabled(app);
  await go(app).click();
  await expect(dialogOf(app)).toHaveCount(0);
  const reqs = await requests(app);
  expect(reqs).toHaveLength(1);
  expect('range' in reqs[0]).toBe(false);
  expect(reqs[0].fileName).toBe(r.suggestedFileName);
});

test('T42.9: 지운 시각은 창을 닫았다 열어도 되살아나지 않고, 초점이 돌아오며, 다시 고를 수 있다', async ({ app }) => {
  const r = resolved();
  const whole = async () => {
    await expect(field(app, 'start')).toHaveValue('0:00:00');
    await expect(field(app, 'end')).toHaveValue('3:12:45');
    await blocked(app);
    await expect(nameRow(app)).not.toHaveAccessibleName(/0\.10\.00/);
  };
  await openRange(app, r);
  await setTimes(app, '0:10:00', '0:20:00');
  await savedAs(app, `${r.suggestedFileName} (0.10.00~0.20.00).mp4`);
  await setTimes(app, '', '');
  await whole();
  // 두 길로 닫는다: Esc, [취소]
  for (const shut of [() => app.page.keyboard.press('Escape'), () => leave(app).click()]) {
    await shut();
    await expect(dialogOf(app)).toHaveCount(0);
    await expect(url(app)).toBeFocused();
    await openDownload(app, r.url);
    if (!(await part(app, 'range').isChecked())) await choose(app, 'range');
    await whole();
  }
  await setTimes(app, '0:05:00', '0:06:00');
  await savedAs(app, `${r.suggestedFileName} (0.05.00~0.06.00).mp4`);
  await enabled(app);
});

test('형식이 틀리면 다 고쳤을 때 안내 줄이 알리고 입력을 지우지 않는다. 창은 열린 채다', async ({ app }) => {
  await openRange(app);
  await field(app, 'start').fill('abc');
  // 고치는 중에는 아직 말하지 않는다. 막기는 바로 막는다
  await expect(hint(app)).toHaveText(t('download.need'));
  await expect(field(app, 'start')).not.toHaveAttribute('aria-invalid', 'true');
  await blocked(app);
  await app.page.keyboard.press('Control+Enter');
  await expect(hint(app)).toHaveText(t('range.error.format', { example: '0:10:00' }));
  await expect(hint(app)).toHaveAttribute('role', 'status');
  await expect(field(app, 'start')).toHaveAttribute('aria-invalid', 'true');
  await expect(field(app, 'start')).toHaveAccessibleDescription(t('range.error.format', { example: '0:10:00' }));
  await expect(field(app, 'start')).toBeFocused();
  await expect(field(app, 'start')).toHaveValue('abc');
  await app.axe('구간 형식 오류', '[role=dialog]');
  expect(await requests(app)).toHaveLength(0);
  await expect(dialogOf(app)).toBeVisible();
});

test('끝이 시작보다 앞이면 끝 칸에 알린다', async ({ app }) => {
  await openRange(app);
  await field(app, 'start').fill('0:30:00');
  await field(app, 'end').fill('0:20:00');
  await app.page.keyboard.press('Control+Enter');
  await expect(hint(app)).toHaveText(t('range.error.order'));
  await expect(field(app, 'end')).toHaveAttribute('aria-invalid', 'true');
  await expect(field(app, 'start')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(field(app, 'end')).toBeFocused();
  expect(await requests(app)).toHaveLength(0);
});

test('구간만 바꾸고 바로 [구간 다운로드]를 눌러도 새 구간 이름으로 받는다', async ({ app }) => {
  await openRange(app);
  await setTimes(app, '0:10:00', '0:20:00');
  await enabled(app);
  await field(app, 'end').fill('0:30:00');
  // 단추가 켜지기를 기다리지 않고 사람처럼 곧바로 누른다
  await go(app).click({ force: true });
  await expect(async () => {
    if ((await requests(app)).length === 0) {
      await expect(go(app)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 1000 });
      await go(app).click({ timeout: 1000 });
    }
    expect((await requests(app)).length).toBeGreaterThan(0);
  }).toPass();
  const reqs = await requests(app);
  for (const req of reqs) {
    const name = req.fileName as string;
    expect(name.split('(0.10.00~0.30.00)')).toHaveLength(2);
    expect(name).not.toContain('(0.10.00~0.20.00)');
    expect((req.range as { endMs: number }).endMs).toBe(1800000);
  }
});

test('길이를 모르면 끝 칸을 비워 끝까지 받는다', async ({ app }) => {
  const base = resolved();
  const r = resolved({ meta: { ...base.meta, durationSecs: null } });
  await openRange(app, r);
  await expect(field(app, 'end')).toHaveValue('');
  await expect(field(app, 'end')).toHaveAttribute('placeholder', t('range.toEnd'));
  await field(app, 'start').fill('0:10:00');
  await field(app, 'start').press('Tab');
  await savedAs(app, `${r.suggestedFileName} (0.10.00~).mp4`);
  await enabled(app);
  await go(app).click();
  await expect.poll(async () => (await requests(app)).map((q) => q.range)).toEqual([{ startMs: 600000, endMs: null }]);
  await leave(app).click();
  await openJobs(app);
  const item = app.page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item.locator('.job-meta')).toContainText(`1080p · ${rangeChip({ startMs: 600000, endMs: null })}`);
});

test('일반 VOD도 구간을 골라 받는다. "오디오만"은 전체에만 있고, 다녀와도 시각과 화질이 그대로다', async ({ app }) => {
  const r = vodResolved();
  const audio = t('quality.audioOnly');
  await openRange(app, r);
  await setTimes(app, '0:10:00', '0:20:00');
  await pickQuality(app, '720p');
  await savedAs(app, `${r.suggestedFileName} (0.10.00~0.20.00).mp4`);
  // 파일 이름 확인이 끝나 단추가 켜진 뒤에 잰다
  await enabled(app);
  await app.axe('구간(일반 VOD)', '[role=dialog]');

  await choose(app, 'whole');
  await pickQuality(app, audio);
  await savedAs(app, `${r.suggestedFileName}.m4a`);
  await choose(app, 'range');
  await expect(quality(app)).toContainText('720p');
  await quality(app).click();
  await expect(listOf(quality(app)).getByRole('option').filter({ hasText: audio })).toHaveCount(0);
  await app.page.keyboard.press('Escape');
  await expect(field(app, 'start')).toHaveValue('0:10:00');
  await expect(field(app, 'end')).toHaveValue('0:20:00');
  await savedAs(app, `${r.suggestedFileName} (0.10.00~0.20.00).mp4`);

  await enabled(app);
  await go(app).click();
  await expect.poll(async () => (await requests(app)).length).toBe(1);
  expect((await requests(app))[0]).toMatchObject({ range: { startMs: 600000, endMs: 1200000 }, expectedKind: 'progressive', qualityId: 'q720' });
});

test('생방송에는 고르기가 없다', async ({ app }) => {
  await open(app, liveResolved());
  await expect(dialogOf(app).getByText(t('card.live.body'))).toBeVisible();
  await expect(dialogOf(app).getByRole('radio')).toHaveCount(0);
  await expect(dialogOf(app).getByRole('slider')).toHaveCount(0);
});

test('구간을 찾지 못하면 작업 행이 알린다', async ({ app }) => {
  const r = resolved();
  await openRange(app, r);
  await setTimes(app, '0:10:00', '0:20:00');
  await enabled(app);
  await go(app).click();
  await expect.poll(async () => (await requests(app)).length).toBe(1);
  await leave(app).click();
  await openJobs(app);
  const e = { code: 'rangeOutOfBounds', message: 'x', stage: null, resumable: false, payload: null } as const;
  await app.ctl((c, error) => c.fail(1, error), e);
  const item = app.page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item).toContainText(errorCopy(e, { place: 'job' }).title);
});
