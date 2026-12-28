// 구간 받기(range.md §5.7, range-editor.md): 카드 구간 줄 → [구간 편집…] → 편집 화면에서 시각 → [구간 적용하기] → [받기] → 작업 행 1줄 조각.
// 가짜 백엔드가 check_output에서 접미사를 붙인다. 화면 글자는 모두 e2e/copy.ts(copy deck)에서 가져온다.
import type { Locator } from '@playwright/test';
import { liveResolved, resolved, vodResolved } from '../src/test/fixtures';
import { errorCopy, rangeChip, t } from './copy';
import { expect, test, type App } from './fixtures';
import { jobRowName } from '../src/test/jobRow';

const editBtn = (card: Locator) => card.getByRole('button', { name: t('range.edit.label') });
const clearBtn = (card: Locator) => card.getByRole('button', { name: t('range.clear.label') });
const dialog = (app: App) => app.page.getByRole('dialog', { name: t('rangeEditor.title') });
const start = (app: App) => dialog(app).getByRole('textbox', { name: t('range.start') });
const end = (app: App) => dialog(app).getByRole('textbox', { name: t('range.end') });
const applyBtn = (app: App) => dialog(app).getByRole('button', { name: new RegExp(t('rangeEditor.apply.label')) });
const enqReqs = async (app: App) => ((await app.args('enqueue')) as { req: Record<string, unknown> }[]).map((e) => e.req);

async function openCard(app: App, r = resolved()) {
  await app.open({ resolve: { [r.url]: r } });
  await app.page.getByLabel(t('url.label')).fill(r.url);
  await app.page.getByRole('button', { name: t('common.load') }).click();
  const card = app.page.getByRole('region', { name: r.meta.title });
  await expect(card).toBeVisible();
  return card;
}

/** [구간 편집…] → 두 칸 입력 → [구간 적용하기] */
async function setRange(app: App, card: Locator, s: string, e: string) {
  await editBtn(card).click();
  await expect(dialog(app)).toBeVisible();
  if (s) await start(app).fill(s);
  if (e) await end(app).fill(e);
  await applyBtn(app).click();
  await expect(dialog(app)).toBeHidden();
}

const downloadBtn = (card: Locator) => card.getByRole('button', { name: t('card.download'), exact: true });

test('구간을 골라 받으면 이름에 구간이 한 번 붙고 작업 행에 조각이 보인다', async ({ app }) => {
  const r = resolved();
  const card = await openCard(app, r);
  await expect(card.getByText(t('range.summaryWhole.label'))).toBeVisible();
  await setRange(app, card, '0:10:00', '0:20:00');
  await expect(card.getByText(t('range.summary.label', { range: rangeChip({ startMs: 600000, endMs: 1200000 }), length: '0:10:00' }))).toBeVisible();
  await expect(card.getByText(t('filename.willSaveAs', { name: `${r.suggestedFileName} (0.10.00~0.20.00).mp4` }))).toBeVisible();
  await expect(downloadBtn(card)).not.toHaveAttribute('aria-disabled', 'true');
  // 카드를 입력줄 바로 아래에 두고 잰다
  await card.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await app.axe('구간 줄(확정값)');

  await downloadBtn(card).click();
  await expect(card).toBeHidden();
  const reqs = await enqReqs(app);
  expect(reqs).toHaveLength(1);
  expect(reqs[0].range).toEqual({ startMs: 600000, endMs: 1200000 });
  expect(reqs[0].fileName).toBe(`${r.suggestedFileName} (0.10.00~0.20.00)`);
  expect((reqs[0].fileName as string).split('(0.10.00~')).toHaveLength(2);
  const item = app.page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item.locator('.job-meta')).toContainText(`1080p · ${rangeChip({ startMs: 600000, endMs: 1200000 })}`);
});

test('손대지 않고 받으면 구간이 없다(구간 줄은 "전체")', async ({ app }) => {
  const card = await openCard(app);
  await expect(downloadBtn(card)).not.toHaveAttribute('aria-disabled', 'true');
  await downloadBtn(card).click();
  await expect(card).toBeHidden();
  const reqs = await enqReqs(app);
  expect(reqs).toHaveLength(1);
  expect('range' in reqs[0]).toBe(false);
});

test('편집 화면을 [닫기]로 닫으면 확인을 거쳐 초안을 버리고 앞에 적용한 구간으로 받는다', async ({ app }) => {
  const card = await openCard(app);
  await setRange(app, card, '0:10:00', '0:20:00');
  await editBtn(card).click();
  await start(app).fill('0:15:00');
  await dialog(app).getByRole('button', { name: t('common.close') }).click();
  // 바뀐 초안이라 확인을 거쳐 버린다(UI 개편 DC-48)
  await app.page.getByRole('alertdialog').getByRole('button', { name: t('rangeEditor.discard.confirm') }).click();
  await expect(dialog(app)).toBeHidden();
  await expect(editBtn(card)).toBeFocused();
  await expect(downloadBtn(card)).not.toHaveAttribute('aria-disabled', 'true');
  await downloadBtn(card).click();
  await expect(card).toBeHidden();
  const reqs = await enqReqs(app);
  expect(reqs[0].range).toEqual({ startMs: 600000, endMs: 1200000 });
});

test('카드의 [구간 지우기]는 곧바로 전체로 되돌린다', async ({ app }) => {
  const card = await openCard(app);
  await setRange(app, card, '0:10:00', '0:20:00');
  await clearBtn(card).click();
  await expect(clearBtn(card)).toHaveCount(0);
  await expect(editBtn(card)).toBeFocused();
  await expect(card.getByText(t('range.summaryWhole.label'))).toBeVisible();
  await expect(downloadBtn(card)).not.toHaveAttribute('aria-disabled', 'true');
  await downloadBtn(card).click();
  await expect(card).toBeHidden();
  const reqs = await enqReqs(app);
  expect(reqs).toHaveLength(1);
  expect('range' in reqs[0]).toBe(false);
});

test('T42.9: 카드 [구간 지우기] → 포커스 → 편집 화면 열기·닫기 왕복에서 지운 값이 되살아나지 않고 포커스가 돌아온다', async ({ app }) => {
  const r = resolved();
  const card = await openCard(app, r);
  await setRange(app, card, '0:10:00', '0:20:00');
  await clearBtn(card).click();
  await expect(editBtn(card)).toBeFocused();
  // 키보드로 편집 화면을 연다: 지운 구간이 초안으로 돌아오지 않는다(두 칸 비어 전체)
  await app.page.keyboard.press('Enter');
  await expect(dialog(app)).toBeVisible();
  await expect(start(app)).toHaveValue('');
  await expect(end(app)).toHaveValue('');
  // Esc로 닫으면 [구간 편집…]으로 돌아오고 카드는 그대로 전체
  await app.page.keyboard.press('Escape');
  await expect(dialog(app)).toBeHidden();
  await expect(editBtn(card)).toBeFocused();
  await expect(card.getByText(t('range.summaryWhole.label'))).toBeVisible();
  await expect(clearBtn(card)).toHaveCount(0);
  // 지운 구간의 이름 접미사가 남지 않는다(구간 없는 이름은 "저장될 이름" 줄이 없다)
  await expect(card.getByText(/\(0\.10\.00~0\.20\.00\)/)).toHaveCount(0);
  // 다시 열어 [닫기]로 닫아도 같다(두 번째 왕복)
  await editBtn(card).click();
  await expect(start(app)).toHaveValue('');
  await dialog(app).getByRole('button', { name: t('common.close') }).click();
  await expect(dialog(app)).toBeHidden();
  await expect(editBtn(card)).toBeFocused();
  await expect(clearBtn(card)).toHaveCount(0);
  // 왕복 뒤에도 새 구간을 고를 수 있다
  await setRange(app, card, '0:05:00', '0:06:00');
  await expect(clearBtn(card)).toHaveCount(1);
  await expect(card.getByText(t('filename.willSaveAs', { name: `${r.suggestedFileName} (0.05.00~0.06.00).mp4` }))).toBeVisible();
});

test('형식이 틀리면 [구간 적용하기] 때 칸 아래에 알리고 입력을 지우지 않는다. 화면은 열린 채다', async ({ app }) => {
  const card = await openCard(app);
  await editBtn(card).click();
  await start(app).fill('abc');
  await expect(dialog(app).getByRole('alert')).toHaveCount(0);
  await applyBtn(app).click();
  await expect(dialog(app).getByRole('alert')).toHaveText(t('range.error.format', { example: '0:10:00' }));
  await expect(start(app)).toHaveAttribute('aria-invalid', 'true');
  await expect(start(app)).toBeFocused();
  await expect(start(app)).toHaveValue('abc');
  await app.axe('구간 형식 오류(편집 화면)');
  expect(await enqReqs(app)).toHaveLength(0);
  await expect(dialog(app)).toBeVisible();
});

test('끝이 시작보다 앞이면 끝 칸에 알린다', async ({ app }) => {
  const card = await openCard(app);
  await editBtn(card).click();
  await start(app).fill('0:30:00');
  await end(app).fill('0:20:00');
  await applyBtn(app).click();
  await expect(dialog(app).getByRole('alert')).toHaveText(t('range.error.order'));
  await expect(end(app)).toHaveAttribute('aria-invalid', 'true');
  await expect(end(app)).toBeFocused();
});

test('구간만 바꾸고 바로 [받기]를 눌러도 새 구간 이름으로 받는다', async ({ app }) => {
  const card = await openCard(app);
  await setRange(app, card, '0:10:00', '0:20:00');
  await expect(downloadBtn(card)).not.toHaveAttribute('aria-disabled', 'true');
  await setRange(app, card, '', '0:30:00');
  await downloadBtn(card).click();
  // 검사가 끝나 활성이 된 뒤 카드가 남아 있으면 한 번 더 누른다
  await expect(async () => {
    if (await card.isVisible()) {
      await expect(downloadBtn(card)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 1000 });
      await downloadBtn(card).click({ timeout: 1000 });
    }
    expect((await enqReqs(app)).length).toBeGreaterThan(0);
  }).toPass();
  const reqs = await enqReqs(app);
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
  const card = await openCard(app, r);
  await editBtn(card).click();
  await expect(end(app)).toHaveValue('');
  await expect(end(app)).toHaveAttribute('placeholder', t('range.toEnd'));
  await start(app).fill('0:10:00');
  await applyBtn(app).click();
  await expect(dialog(app)).toBeHidden();
  await expect(card.getByText(t('filename.willSaveAs', { name: `${r.suggestedFileName} (0.10.00~).mp4` }))).toBeVisible();
  await expect(downloadBtn(card)).not.toHaveAttribute('aria-disabled', 'true');
  await downloadBtn(card).click();
  await expect(card).toBeHidden();
  const reqs = await enqReqs(app);
  expect(reqs[0].range).toEqual({ startMs: 600000, endMs: null });
  const item = app.page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item.locator('.job-meta')).toContainText(`1080p · ${rangeChip({ startMs: 600000, endMs: null })}`);
});

test('일반 VOD도 구간을 골라 받는다. "오디오만"을 고르면 구간 줄이 꺼지고 전체를 받는다', async ({ app }) => {
  const r = vodResolved();
  const card = await openCard(app, r);
  await editBtn(card).click();
  await expect(dialog(app)).toContainText(t('rangeEditor.context.label', { kind: t('kind.vod'), title: r.meta.title }));
  await start(app).fill('0:10:00');
  await end(app).fill('0:20:00');
  await app.axe('구간 편집(일반 VOD)');
  await applyBtn(app).click();
  await expect(dialog(app)).toBeHidden();
  await expect(card.getByText(t('filename.willSaveAs', { name: `${r.suggestedFileName} (0.10.00~0.20.00).mp4` }))).toBeVisible();

  const summary = t('range.summary.label', { range: rangeChip({ startMs: 600000, endMs: 1200000 }), length: '0:10:00' });
  await card.locator('label').filter({ hasText: t('quality.audioOnly') }).click();
  await expect(editBtn(card)).toBeDisabled();
  await expect(card.getByText(summary)).toHaveCount(0);
  await card.locator('label').filter({ hasText: '720p' }).click();
  await expect(card.getByText(summary)).toBeVisible();

  await expect(downloadBtn(card)).not.toHaveAttribute('aria-disabled', 'true');
  await downloadBtn(card).click();
  await expect(card).toBeHidden();
  const reqs = await enqReqs(app);
  expect(reqs).toHaveLength(1);
  expect(reqs[0]).toMatchObject({ range: { startMs: 600000, endMs: 1200000 }, expectedKind: 'progressive', qualityId: 'q720' });
});

test('생방송 카드에는 구간 줄이 없다', async ({ app }) => {
  const r = liveResolved();
  const card = await openCard(app, r);
  await expect(card.getByText(t('card.live.body'))).toBeVisible();
  await expect(editBtn(card)).toHaveCount(0);
});

test('구간을 찾지 못하면 작업 행이 알린다', async ({ app }) => {
  const r = resolved();
  const card = await openCard(app, r);
  await setRange(app, card, '0:10:00', '0:20:00');
  await expect(downloadBtn(card)).not.toHaveAttribute('aria-disabled', 'true');
  await downloadBtn(card).click();
  await expect(card).toBeHidden();
  const e = { code: 'rangeOutOfBounds', message: 'x', stage: null, resumable: false, payload: null } as const;
  await app.ctl((c, error) => c.fail(1, error), e);
  const item = app.page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item).toContainText(errorCopy(e, { place: 'job' }).title);
});
