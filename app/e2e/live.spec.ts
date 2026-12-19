// 생방송 녹화(ADR-0025): 주소 → 카드(생방송 배지·안내, 크기 예상 없음) → [녹화하기] → 녹화 중(막대 없이 글자만) → [녹화 마치기] → 완료.
// 가짜 백엔드는 시간을 쓰지 않으므로 녹화 진행은 테스트가 window.__e2e로 일으킨다. 화면 글자는 e2e/copy.ts에서 가져온다.
import { liveResolved } from '../src/test/fixtures';
import { err, job } from '../src/test/jobFixtures';
import { errorCopy, formatFileSize, RECOVERY_NOTICE_MS, RECOVERY_SILENT_MS, t, tRegex } from './copy';
import { expect, test } from './fixtures';
import { jobRowName } from '../src/test/jobRow';

const GB = 1024 ** 3;

test('생방송 주소를 불러와 녹화하고 [녹화 마치기]로 마친다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });

  await page.getByLabel(t('url.label')).fill(r.url);
  await page.getByRole('button', { name: t('common.load') }).click();
  const card = page.getByRole('region', { name: r.meta.title });
  await expect(card).toBeVisible();
  await expect(card.locator('.badge').filter({ hasText: t('kind.live') })).toBeVisible();
  // 방송 중 안내: [녹화하기]를 누르면 방송이 끝나거나 [녹화 마치기]를 누를 때까지 녹화한다
  await expect(card.getByText(t('card.live.body'))).toBeVisible();
  // T26.6(2.5.3): 주 단추 이름이 보이는 라벨을 품는다. 생방송은 [다운로드]가 아니라 [녹화하기](DC-26 ②)
  await expect(card.getByRole('button', { name: t('card.live.start') })).toContainText(t('card.live.start'));
  await expect(card.getByRole('button', { name: t('card.download'), exact: true })).toHaveCount(0);
  await expect(card.getByRole('button', { name: t('card.live.start') })).not.toHaveAttribute('aria-disabled', 'true');
  await app.axe('생방송 카드');

  await card.getByRole('button', { name: t('card.live.start') }).click();
  await expect(card).toBeHidden();
  const enq = (await app.args('enqueue')) as { req: { content: unknown; expectedKind: string } }[];
  expect(enq).toHaveLength(1);
  expect(enq[0].req.content).toEqual(r.content);
  expect(enq[0].req.expectedKind).toBe('live');

  // 녹화 중: 막대·퍼센트·남은 시간 없이 상태 줄 글자만. 일시정지는 없고 [녹화 마치기]가 있다
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  await app.ctl((c, gb) => c.liveProgress(1, 3 * gb, 3725), GB);
  await expect(item).toContainText(tRegex('job.live.running'));
  await expect(item.locator('.badge').filter({ hasText: t('kind.live') })).toBeVisible();
  await expect(item.getByRole('progressbar')).toHaveCount(0);
  await expect(item.getByRole('button', { name: t('action.pause') })).toHaveCount(0);
  await app.axe('녹화 중');

  // 놓친 조각이 생기면 상태 줄 끝에 알린다
  await app.ctl((c, gb) => c.liveProgress(1, 3 * gb, 3730, 2), GB);
  await expect(item).toContainText(t('job.live.gaps', { n: 2 }));

  // [녹화 마치기]: 취소가 아니라 stop_job → 완료(받은 만큼 저장)
  await item.getByRole('button', { name: t('action.stopRecording') }).click();
  // 되돌릴 수 없어 D8로 먼저 묻는다. [녹화 계속]은 아무것도 하지 않는다. D8에 다운로드 낱말 0(T26.7)
  const d8 = page.getByRole('alertdialog', { name: t('dialog.stopLive.title', { title: r.meta.title }) });
  await expect(d8).toBeVisible();
  await app.axe('녹화 마치기 확인');
  await expect(d8).not.toContainText('다운로드');
  await d8.getByRole('button', { name: t('dialog.cancel.live.keepRunning') }).click();
  await expect(d8).toHaveCount(0);
  expect(await app.cmds()).not.toContain('stop_job');
  await item.getByRole('button', { name: t('action.stopRecording') }).click();
  await d8.getByRole('button', { name: t('action.stopRecording') }).click();
  await expect(item).toContainText(tRegex('job.completed'));
  // 끝난 이유와 놓친 조각(앞에서 2를 보냈다)이 남는다
  await expect(item).toContainText(t('job.live.end.stopped.body'));
  await expect(item).toContainText(t('job.live.gaps', { n: 2 }));
  expect(await app.args('stop_job')).toEqual([{ id: 1 }]);
  expect(await app.cmds()).not.toContain('pause_job');
  expect(await app.cmds()).not.toContain('remove_job');
  await app.axe('녹화를 마침');
});

test('방송이 다시 시작되어 끝난 녹화는 [다시 녹화]로 그 주소를 다시 불러온다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });

  await page.getByLabel(t('url.label')).fill(r.url);
  await page.getByRole('button', { name: t('common.load') }).click();
  const card = page.getByRole('region', { name: r.meta.title });
  await card.getByRole('button', { name: t('card.live.start') }).click();
  await expect(card).toBeHidden();

  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  await app.ctl((c, gb) => c.liveProgress(1, 3 * gb, 3725), GB);
  await expect(item).toContainText(tRegex('job.live.running'));
  await app.ctl((c, gb) => c.complete(1, 3 * gb, { reason: 'restarted', gaps: 0 }), GB);
  await expect(item).toContainText(t('job.live.end.restarted.body'));
  await expect(item).not.toContainText(t('job.live.gaps', { n: 0 }));
  await app.axe('재시작으로 끝난 녹화');

  // [다시 녹화]: 그 주소를 다시 불러와 카드가 뜬다. [녹화하기]는 사용자가 누른다(자동으로 시작하지 않는다)
  await item.getByRole('button', { name: t('action.recordAgain') }).click();
  await expect(page.getByLabel(t('url.label'))).toHaveValue(r.url);
  const again = page.getByRole('region', { name: r.meta.title });
  await expect(again).toBeVisible();
  await expect(again.getByText(t('card.live.body'))).toBeVisible();
  expect(await app.args('enqueue')).toHaveLength(1);
});

test('T26.8: 방송이 끝난 뒤 멈춘 녹화는 끊김으로 보이고 [녹화 마치기]가 D8 없이 녹화한 부분을 저장한다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  const j = job(1, {
    url: r.url,
    title: r.meta.title,
    kind: 'live',
    playbackKind: 'live',
    status: 'interrupted',
    partialBytes: 3 * GB,
  });
  await app.open({ jobs: [j], resolve: { [r.url]: r } });
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  // 생방송에는 일시정지가 없다: "일시정지됨"이 아니라 "녹화 끊김"이다
  await expect(item).toContainText(tRegex('job.live.interruptedBytes'));
  await expect(item).not.toContainText('일시정지');
  await app.axe('끊긴 녹화');

  // [이어서 다운로드]가 아니라 [녹화 마치기](DC-26 ④). 녹화한 부분 본문 줄은 [녹화 마치기]를 가리킨다(C-26-8)
  await expect(item.getByRole('button', { name: t('action.resume') })).toHaveCount(0);
  await expect(item).toContainText(t('job.live.partial.body'));
  // 이어서 다운로드할 것이 아니라 B1(모두 이어서 다운로드)에 세지 않는다(T26.4)
  await expect(page.getByRole('button', { name: t('banner.resumeAll') })).toHaveCount(0);
  await expect(page.getByText(t('banner.resumable', { n: 1 }))).toHaveCount(0);
  await item.getByRole('button', { name: t('action.stopRecording') }).click();
  // 잃는 것이 없어 D8 없이 바로 마무리 명령(resume) 한 번. 받는 중 녹화의 stop 명령은 보내지 않는다
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await app.args('resume_job')).toEqual([{ id: 1, restart: false }]);
  expect(await app.cmds()).not.toContain('stop_job');
  await app.ctl((c, gb) => c.complete(1, 3 * gb, { reason: 'other', gaps: 0 }), GB);
  await expect(item).toContainText(tRegex('job.completed'));
  await expect(item).toContainText(t('job.live.end.other.body'));
  expect(await app.cmds()).not.toContain('pause_job');
  expect(await app.args('resume_job')).toHaveLength(1);
});

test('방송 중이 아니라 실패한 녹화는 [다시 시도] 대신 [다시 녹화]를 준다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  const j = job(1, {
    url: r.url,
    title: r.meta.title,
    kind: 'live',
    playbackKind: 'live',
    status: 'failed',
    partialBytes: null,
    error: err('notLive'),
  });
  await app.open({ jobs: [j], resolve: { [r.url]: r } });
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item.getByRole('button', { name: t('action.recordAgain') })).toBeVisible();
  await expect(item.getByRole('button', { name: t('action.retry') })).toHaveCount(0);
  await app.axe('방송 중 아님으로 실패한 녹화');

  // 그 주소를 다시 불러와 카드의 [녹화하기]로 새 녹화를 시작한다(옛 제목·시각 파일로 이어 쓰지 않는다)
  await item.getByRole('button', { name: t('action.recordAgain') }).click();
  await expect(page.getByLabel(t('url.label'))).toHaveValue(r.url);
  await expect(page.getByRole('region', { name: r.meta.title })).toBeVisible();
  expect(await app.cmds()).not.toContain('resume_job');
});

test('T26.10: 녹화한 부분 없이 끊긴 녹화는 [다시 녹화]이고 본문 줄 하나로 알리며 모두 이어서 다운로드에서 빠진다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  const j = job(1, {
    url: r.url,
    title: r.meta.title,
    kind: 'live',
    playbackKind: 'live',
    status: 'interrupted',
    partialBytes: null,
  });
  await app.open({ jobs: [j], resolve: { [r.url]: r } });
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item).toContainText(t('job.live.interrupted'));
  // 상태 줄 아래 본문 줄 하나: 녹화한 부분이 없다는 것과 [다시 녹화]가 새 녹화를 시작한다는 것(DC-26 ⑤, DF-X10)
  await expect(item.locator('.job-body')).toHaveCount(1);
  await expect(item.locator('.job-body')).toHaveText(t('job.live.interrupted.body'));
  await expect(item.getByRole('button', { name: t('action.recordAgain') })).toBeVisible();
  await expect(item.getByRole('button', { name: t('action.resume') })).toHaveCount(0);
  // 이어서 다운로드할 것이 없으니 B1도 뜨지 않는다
  await expect(page.getByRole('button', { name: t('banner.resumeAll') })).toHaveCount(0);
  await app.axe('조각 없이 끊긴 녹화');

  await item.getByRole('button', { name: t('action.recordAgain') }).click();
  await expect(page.getByLabel(t('url.label'))).toHaveValue(r.url);
  expect(await app.cmds()).not.toContain('resume_job');
});

test('M20 리뷰 D2: 녹화 행의 연결 대기·회복 줄은 녹화 낱말이고 다운로드가 없다(DC-26 ②)', async ({ app }) => {
  const { page } = app;
  await page.clock.install({ time: new Date('2026-03-01T00:00:00+09:00') });
  await app.open({ jobs: [job(1, { title: '끊기는 녹화', kind: 'live', playbackKind: 'live', status: 'running' })] });
  const item = page.getByRole('article', { name: jobRowName('끊기는 녹화') });
  await app.ctl((c, gb) => c.liveProgress(1, 3 * gb, 3725), GB);
  await app.ctl((c, gb) => c.progress(1, 3 * gb, 0, 'waitingNetwork'), GB);
  await expect(item.getByText(t('job.live.waitingNetwork.body'))).toBeVisible();
  await expect(item).toContainText(`연결 대기 중 · 1분째 · ${formatFileSize(3 * GB, 1000)} 녹화됨`);
  await expect(item).not.toContainText('다운로드');
  // 1분 넘겨 풀리면 회복 줄도 녹화 갈래
  await page.clock.runFor(RECOVERY_SILENT_MS + 5000);
  await app.ctl((c, gb) => c.liveProgress(1, 3 * gb, 3790), GB);
  await expect(item.getByText(t('job.live.recovered.body'))).toBeVisible();
  await expect(item).not.toContainText('다운로드');
  await page.clock.runFor(RECOVERY_NOTICE_MS + 100);
  await expect(item.getByText(t('job.live.recovered.body'))).toHaveCount(0);
});

test('녹화 중인 작업을 취소하면 녹화한 부분이 지워진다고 묻는다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await page.getByLabel(t('url.label')).fill(r.url);
  await page.getByRole('button', { name: t('common.load') }).click();
  await page.getByRole('button', { name: t('card.live.start') }).click();
  await app.ctl((c, gb) => c.liveProgress(1, 1 * gb, 600), GB);
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  // 생방송 행 [취소]의 이름은 '녹화 취소'(DC-26 ②), D2 생방송 분기는 제목·유지 단추가 '녹화'이고 다운로드 낱말 0(T26.7)
  await item.getByRole('button', { name: t('a11y.cancelLive', { title: r.meta.title }), exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: t('dialog.cancel.live.title') });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(tRegex('dialog.cancel.live.body'))).toBeVisible();
  await expect(dialog).not.toContainText('다운로드');
  await dialog.getByRole('button', { name: t('dialog.cancel.live.keepRunning') }).click();
  await expect(dialog).toBeHidden();
  expect(await app.cmds()).not.toContain('remove_job');
});

test('방송 중이 아니면 안내하고 다시 시도할 수 있다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  const error = { code: 'notLive', message: 'x', stage: null, resumable: true, payload: null } as const;
  await app.open({ resolve: { [r.url]: { error } } });
  await page.getByLabel(t('url.label')).fill(r.url);
  await page.getByRole('button', { name: t('common.load') }).click();
  await expect(page.getByText(errorCopy(error, { place: 'resolve' }).title)).toBeVisible();
  await app.axe('방송 중 아님');
});

test('마치지 않은 녹화가 있는 이름이면 번호 이름으로 녹화한다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  const free = `${r.suggestedFileName} (2)`;
  await app.open({
    resolve: { [r.url]: r },
    outputs: { [r.suggestedFileName]: { partial: { bytes: 5, sameJob: false, recording: true }, freeFileName: free } },
  });
  await page.getByLabel(t('url.label')).fill(r.url);
  await page.getByRole('button', { name: t('common.load') }).click();
  const card = page.getByRole('region', { name: r.meta.title });
  // 마치지 않은 녹화는 지우지 않고 번호 이름으로 녹화한다: 처음부터 다시 다운로드 안내는 없다
  await expect(card.getByText(t('conflict.partialRecording.title'))).toBeVisible();
  await expect(card.getByText(t('conflict.partialRecording.body', { name: free }))).toBeVisible();
  await expect(card.getByRole('button', { name: t('action.restartFresh') })).toHaveCount(0);
  await app.axe('마치지 않은 녹화');

  // T26.9(R26-3, DC-26 ③): 생방송 안내는 카드 경고 묶음(.warnings)의 첫 자식이고, 파일 이름 칸 ↔ 생방송 안내 간격 = 안내 ↔ 다음 안내 간격(±1px)
  const gaps = await card.locator('.warnings').evaluate((w) => {
    const first = w.firstElementChild as HTMLElement;
    const notices = [...w.querySelectorAll<HTMLElement>('.notice')];
    const fields = w.previousElementSibling as HTMLElement;
    const box = (el: Element) => el.getBoundingClientRect();
    return {
      firstIsLive: first.matches('.notice.live-note'),
      firstText: first.textContent?.trim() ?? '',
      fieldsIsFields: fields.matches('.fields'),
      n: notices.length,
      above: box(notices[0]).top - box(fields).bottom,
      between: box(notices[1]).top - box(notices[0]).bottom,
    };
  });
  expect(gaps.firstIsLive).toBe(true);
  expect(gaps.firstText).toBe(t('card.live.body'));
  expect(gaps.fieldsIsFields).toBe(true);
  expect(gaps.n).toBeGreaterThanOrEqual(2);
  expect(gaps.above).toBeGreaterThan(0);
  expect(Math.abs(gaps.above - gaps.between)).toBeLessThanOrEqual(1);

  await card.getByRole('button', { name: t('card.live.start') }).click();
  const enq = (await app.args('enqueue')) as { req: { fileName: string; restart: boolean } }[];
  expect(enq).toHaveLength(1);
  expect(enq[0].req.fileName).toBe(free);
  expect(enq[0].req.restart).toBe(false);
});

test('녹화 마치기 확인을 연 사이 방송이 끝나면 그 녹화 행으로 포커스가 돌아온다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await page.getByLabel(t('url.label')).fill(r.url);
  await page.getByRole('button', { name: t('common.load') }).click();
  await page.getByRole('button', { name: t('card.live.start') }).click();
  await app.ctl((c, gb) => c.liveProgress(1, 1 * gb, 600), GB);
  const item = page.getByRole('article', { name: r.meta.title });
  await item.getByRole('button', { name: t('action.stopRecording') }).click();
  const d8 = page.getByRole('alertdialog', { name: t('dialog.stopLive.title', { title: r.meta.title }) });
  await expect(d8).toBeVisible();
  await app.ctl((c, gb) => c.complete(1, 3 * gb, { reason: 'other', gaps: 0 }), GB);
  await expect(d8).toHaveCount(0);
  await expect(page.getByRole('article', { name: r.meta.title })).toBeFocused();
  expect(await app.cmds()).not.toContain('stop_job');
});
