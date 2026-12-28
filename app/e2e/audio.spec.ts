// 오디오만 받기(audio-only.md §6): 일반 VOD 창의 화질 목록 맨 끝 "오디오만" → 이름의 꼬리 `.m4a` → [다운로드] → 작업 행.
// 가짜 백엔드가 check_output·enqueue에서 셸처럼 화질 키(`audio`)로 확장자를 정한다. 화면 글자는 e2e/copy.ts(copy deck)에서 가져온다.
import type { ResolvedDto } from '../src/lib/bindings';
import { quality as qualityDto, resolved, vodResolved } from '../src/test/fixtures';
import { t } from './copy';
import { dialogOf, enabled, go, leave, pickQuality, quality, requests, savedAs } from './download-window';
import { expect, openDownload, openJobs, test, type App } from './fixtures';
import { listOf } from './select';
import { jobRowName } from '../src/test/jobRow';

const AUDIO = t('quality.audioOnly');

async function open(app: App, r: ResolvedDto) {
  await app.open({ resolve: { [r.url]: r } });
  await openDownload(app, r.url);
  await enabled(app);
}

test('"오디오만"을 고르면 확장자가 .m4a가 되고, 받으면 작업 행에 "오디오만"이 보인다', async ({ app }) => {
  const r = vodResolved();
  await open(app, r);
  await savedAs(app, `${r.suggestedFileName}.mp4`);
  await quality(app).click();
  const rows = listOf(quality(app)).getByRole('option');
  await expect(rows).toHaveCount(3);
  // 맨 끝 줄: 이름과 크기, 꼬리말 없음. 꼬리말은 비디오 줄 하나에만
  await expect(rows.last()).toContainText(AUDIO);
  await expect(rows.last()).toContainText('약');
  await expect(rows.last()).not.toContainText(t('quality.best'));
  await expect(rows.filter({ hasText: t('quality.best') })).toHaveCount(1);
  await expect(rows.first()).toContainText(t('quality.best'));
  await app.axe('화질 목록(오디오만)');

  await rows.last().click();
  await expect(quality(app)).toContainText(AUDIO);
  await savedAs(app, `${r.suggestedFileName}.m4a`);
  await enabled(app);
  const checks = (await app.args('check_output')) as { qualityId: string }[];
  expect(checks.at(-1)?.qualityId).toBe('audio');
  await app.axe('오디오만 고름', '[role=dialog]');

  await go(app).click();
  await expect(dialogOf(app)).toHaveCount(0);
  const reqs = await requests(app);
  expect(reqs).toHaveLength(1);
  expect(reqs[0]).toMatchObject({ qualityId: 'audio', qualityLabel: AUDIO, expectedKind: 'progressive' });
  expect('range' in reqs[0]).toBe(false);
  await openJobs(app);
  const item = app.page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item.locator('.job-quality')).toHaveText(AUDIO);
  // 작업의 산출 경로는 .m4a(가짜 백엔드가 셸처럼 화질 키로 정한다)
  const job = await app.ctl((c) => c.job(1), null);
  expect(job?.output.endsWith('.m4a')).toBe(true);
  expect(job?.audioOnly).toBe(true);
});

test('비디오 화질로 되돌리면 .mp4이고, 오디오가 기본 선택이 되지 않는다', async ({ app }) => {
  const r = vodResolved();
  await open(app, r);
  await expect(quality(app)).toContainText(r.qualities[0].label);
  await quality(app).click();
  await expect(listOf(quality(app)).getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await app.page.keyboard.press('Escape');
  await pickQuality(app, AUDIO);
  await savedAs(app, `${r.suggestedFileName}.m4a`);
  await pickQuality(app, '720p');
  await savedAs(app, `${r.suggestedFileName}.mp4`);
  await enabled(app);
  await go(app).click();
  await expect(dialogOf(app)).toHaveCount(0);
  expect((await requests(app))[0]).toMatchObject({ qualityId: 'q720', qualityLabel: '720p' });
});

test('빠른 다시보기·클립의 화질 목록에는 "오디오만"이 없다', async ({ app }) => {
  const rewind = resolved();
  const clip = resolved({
    url: 'https://chzzk.naver.com/clips/abc',
    content: { kind: 'clip', clipId: 'abc' },
    meta: { ...rewind.meta, kind: 'clip', title: '재미있는 클립' },
    playbackKind: 'progressive',
    qualities: [qualityDto(), qualityDto({ id: 'q720', label: '720p', resolution: 720 })],
  });
  await app.open({ resolve: { [rewind.url]: rewind, [clip.url]: clip } });
  for (const [r, n] of [[rewind, 3], [clip, 2]] as const) {
    await openDownload(app, r.url);
    await enabled(app);
    await savedAs(app, `${r.suggestedFileName}.mp4`);
    await quality(app).click();
    await expect(listOf(quality(app)).getByRole('option')).toHaveCount(n);
    await expect(app.page.getByText(AUDIO)).toHaveCount(0);
    await app.page.keyboard.press('Escape');
    await leave(app).click();
    await expect(dialogOf(app)).toHaveCount(0);
  }
});
