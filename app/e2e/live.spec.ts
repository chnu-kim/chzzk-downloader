// 생방송 녹화(ADR-0025): 주소 → 다운로드 창(생방송·안내, 크기 예상 없음) → [녹화하기] → 녹화 중(막대 없이 글자만) → [녹화 마치기] → 완료.
// 가짜 백엔드는 시간을 쓰지 않으므로 녹화 진행은 테스트가 window.__e2e로 일으킨다. 화면 글자는 e2e/copy.ts에서 가져온다.
import type { Locator } from '@playwright/test';
import type { ChannelLiveDto, JobDto, LibraryRecordDto } from '../src/lib/bindings';
import { libraryRecord, liveResolved } from '../src/test/fixtures';
import { err, job, liveProg, MY_CHANNEL_ID, OTHER_CHANNEL_ID, signedInAs } from '../src/test/jobFixtures';
import { jobRowName } from '../src/test/jobRow';
import { errorCopy, formatFileSize, RECOVERY_NOTICE_MS, RECOVERY_SILENT_MS, t, tRegex, type CopyKey } from './copy';
import { expect, openDownload, openJobs, test, type App } from './fixtures';
import type { Scenario } from './mock/backend';
import { expectReady, goOf, qualityOf, whenOf, windowOf } from './window';

const GB = 1024 ** 3;

test('생방송 주소를 불러와 녹화하고 [녹화 마치기]로 마친다', async ({ app }) => {
  const r = liveResolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });

  const card = await openDownload(app, r.url);
  await expect(card).toHaveAccessibleName(r.meta.title);
  await expect(card.locator('.meta')).toContainText(t('kind.live'));
  // 지금 시작할 수밖에 없고, 언제 끝날지 몰라 크기도 모른다
  await expect(whenOf(page)).toHaveCount(0);
  await expect(qualityOf(page)).toContainText(t('quality.sizeUnknown'));
  // 방송 중 안내: [녹화하기]를 누르면 방송이 끝나거나 [녹화 마치기]를 누를 때까지 녹화한다
  await expect(card.getByText(t('card.live.body'))).toBeVisible();
  // T26.6(2.5.3): 주 단추 이름이 보이는 라벨을 품는다. 생방송은 [다운로드]가 아니라 [녹화하기](DC-26 ②)
  await expect(goOf(page)).toHaveAccessibleName(t('card.live.start'));
  await expect(goOf(page)).toContainText(t('card.live.start'));
  await expect(card.getByRole('button', { name: t('card.download'), exact: true })).toHaveCount(0);
  await expectReady(page);
  await app.axe('생방송 창');

  await goOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);
  const enq = (await app.args('enqueue')) as { req: { content: unknown; expectedKind: string } }[];
  expect(enq).toHaveLength(1);
  expect(enq[0].req.content).toEqual(r.content);
  expect(enq[0].req.expectedKind).toBe('live');

  // 녹화 중: 막대·퍼센트·남은 시간 없이 상태 줄 글자만. 일시정지는 없고 [녹화 마치기]가 있다
  await openJobs(app);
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

  await openDownload(app, r.url);
  await expectReady(page);
  await goOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);

  await openJobs(app);
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  await app.ctl((c, gb) => c.liveProgress(1, 3 * gb, 3725), GB);
  await expect(item).toContainText(tRegex('job.live.running'));
  await app.ctl((c, gb) => c.complete(1, 3 * gb, { reason: 'restarted', gaps: 0 }), GB);
  await expect(item).toContainText(t('job.live.end.restarted.body'));
  await expect(item).not.toContainText(t('job.live.gaps', { n: 0 }));
  await app.axe('재시작으로 끝난 녹화');

  // [다시 녹화]: 그 주소를 다시 불러와 다운로드 창이 열린다. [녹화하기]는 사용자가 누른다(자동으로 시작하지 않는다)
  await item.getByRole('button', { name: t('action.recordAgain') }).click();
  await expect(page.getByLabel(t('url.label'))).toHaveValue(r.url);
  const again = windowOf(page);
  await expect(again).toHaveAccessibleName(r.meta.title);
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
  await openJobs(app);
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
  await openJobs(app);
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item.getByRole('button', { name: t('action.recordAgain') })).toBeVisible();
  await expect(item.getByRole('button', { name: t('action.retry') })).toHaveCount(0);
  await app.axe('방송 중 아님으로 실패한 녹화');

  // 그 주소를 다시 불러와 창의 [녹화하기]로 새 녹화를 시작한다(옛 제목·시각 파일로 이어 쓰지 않는다)
  await item.getByRole('button', { name: t('action.recordAgain') }).click();
  await expect(page.getByLabel(t('url.label'))).toHaveValue(r.url);
  await expect(windowOf(page)).toHaveAccessibleName(r.meta.title);
  await expect(goOf(page)).toHaveText(t('card.live.start'));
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
  await openJobs(app);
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
  await openJobs(app);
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
  await openJobs(app);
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
  const card = await openDownload(app, r.url);
  // 마치지 않은 녹화는 지우지 않고 번호 이름으로 녹화한다: 처음부터 다시 다운로드 안내는 없다
  await expect(card.getByText(t('conflict.partialRecording.title'))).toBeVisible();
  await expect(card.getByText(t('conflict.partialRecording.body', { name: free }))).toBeVisible();
  await expect(card.getByRole('button', { name: t('action.restartFresh') })).toHaveCount(0);
  await app.axe('마치지 않은 녹화');

  // T26.9(R26-3, DC-26 ③): 생방송 안내가 첫 알림이고, 안내 ↔ 설정 줄 간격 = 설정 줄 ↔ 다음 알림 간격(±1px)
  const gaps = await card.locator('.download-side').evaluate((side) => {
    const notices = [...side.querySelectorAll<HTMLElement>('.notice')];
    const rows = side.querySelector('.settings')!.getBoundingClientRect();
    const box = (el: Element) => el.getBoundingClientRect();
    return { firstText: notices[0].textContent?.trim() ?? '', n: notices.length, above: rows.top - box(notices[0]).bottom, below: box(notices[1]).top - rows.bottom };
  });
  expect(gaps.firstText).toBe(t('card.live.body'));
  expect(gaps.n).toBeGreaterThanOrEqual(2);
  expect(gaps.above).toBeGreaterThan(0);
  expect(Math.abs(gaps.above - gaps.below)).toBeLessThanOrEqual(1);

  await expectReady(page);
  await goOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);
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
  await openJobs(app);
  const item = page.getByRole('article', { name: r.meta.title });
  await item.getByRole('button', { name: t('action.stopRecording') }).click();
  const d8 = page.getByRole('alertdialog', { name: t('dialog.stopLive.title', { title: r.meta.title }) });
  await expect(d8).toBeVisible();
  await app.ctl((c, gb) => c.complete(1, 3 * gb, { reason: 'other', gaps: 0 }), GB);
  await expect(d8).toHaveCount(0);
  await expect(page.getByRole('article', { name: r.meta.title })).toBeFocused();
  expect(await app.cmds()).not.toContain('stop_job');
});

// ───────────────────────── 생방송 탭(ADR-0810) ─────────────────────────

const LIVE: ChannelLiveDto = { liveId: 77, title: '연말 견본 방송', openDate: '2026-12-28 20:02:00', adult: false, thumbnail: null };
/** 방송이 시작하고 1시간쯤 지난 때 */
const NOW = new Date('2026-12-28T21:00:00+09:00');
const OTHER_NAME = '맡은 채널';

const mine = liveResolved({
  url: `https://chzzk.naver.com/live/${MY_CHANNEL_ID}`,
  content: { kind: 'live', channelId: MY_CHANNEL_ID },
  meta: { ...liveResolved().meta, title: LIVE.title, channelId: MY_CHANNEL_ID, liveOpenDate: LIVE.openDate },
});
const onAir = (over: Partial<ChannelLiveDto> = {}) => ({ [MY_CHANNEL_ID]: { live: { ...LIVE, ...over } } });
const withEditor = { ...signedInAs(MY_CHANNEL_ID), delegatedChannels: [{ channelId: OTHER_CHANNEL_ID, channelName: OTHER_NAME }] };
/** 이 채널의 녹화 작업 */
const recording = (id: number, over: Partial<JobDto> = {}) =>
  job(id, { title: LIVE.title, kind: 'live', playbackKind: 'live', channelId: MY_CHANNEL_ID, liveId: LIVE.liveId, broadcastAt: LIVE.openDate, ...over });
const running = (id: number, over: Partial<JobDto> = {}) =>
  recording(id, { status: 'running', recordingStartedAt: NOW.getTime() / 1000 - 600, progress: liveProg({ liveRecordedSecs: 600 }), ...over });
/** 다른 채널 셋이 녹화 자리를 다 썼다 */
const fullOfOthers = () => [11, 12, 13].map((id) => running(id, { title: `다른 방송 ${id}`, channelId: OTHER_CHANNEL_ID, liveId: id }));
/** 이 채널의 녹화 기록. 방송은 날마다 하나 */
const recorded = (id: number, over: Partial<LibraryRecordDto> = {}) =>
  libraryRecord(id, {
    title: `녹화 견본 ${id}`,
    content: { kind: 'live', channelId: MY_CHANNEL_ID },
    channelId: MY_CHANNEL_ID,
    origin: 'recorded',
    playbackKind: 'live',
    broadcastAt: `2026-12-${String(id).padStart(2, '0')} 20:00:00`,
    live: { liveId: id, startedAt: null, end: { reason: 'ended', gaps: 0 } },
    ...over,
  });

const nowLine = (app: App) => app.page.getByRole('region', { name: t('live.now.label') });
const nowButton = (app: App, key: CopyKey) => nowLine(app).getByRole('button', { name: t(key), exact: true });
const tab = (app: App, key: CopyKey) => app.page.getByRole('tab', { name: t(key), exact: true });
const cards = (app: App) => app.page.getByRole('tabpanel').getByRole('article');
const statusCalls = async (app: App) => (await app.args('channel_live_status')).length;

/** 로그인한 채널의 생방송 탭을 연다 */
async function openLive(app: App, scenario: Scenario = {}) {
  await app.page.clock.install({ time: NOW });
  await app.open({ auth: signedInAs(MY_CHANNEL_ID), channels: onAir(), resolve: { [mine.url]: mine }, ...scenario });
  await tab(app, 'kind.live').click();
  await expect(nowLine(app)).toBeVisible();
}

async function pickChannel(app: App, name: string) {
  await app.page.locator('[data-account-button]').click();
  await app.page.getByRole('menuitemradio', { name }).click();
}

test('생방송 탭: 다운로드 창 없이 바로 녹화하고, 마치면 카드가 생긴다', async ({ app }) => {
  const { page } = app;
  await openLive(app);
  await expect(nowLine(app)).toContainText(LIVE.title);
  await expect(nowLine(app)).toContainText(t('live.now.startedAt', { time: '오후 8:02' }));
  await expect(page.getByText(t('live.recorded.empty'))).toBeVisible();
  await app.axe('방송 중');

  await nowButton(app, 'card.live.start').click();
  await app.ctl((c, gb) => c.liveProgress(1, gb, 728), GB);
  await expect(nowLine(app)).toContainText(tRegex('job.live.running'));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // 누른 단추가 [녹화 마치기]로 바뀌어도 초점을 잃지 않는다
  await expect(nowButton(app, 'action.stopRecording')).toBeFocused();
  const enq = (await app.args('enqueue')) as { req: { content: unknown; expectedKind: string } }[];
  expect(enq).toHaveLength(1);
  expect(enq[0].req).toMatchObject({ content: mine.content, expectedKind: 'live' });

  // 되돌릴 수 없어 D8로 묻는다. [녹화 계속]은 그 단추로 돌아온다
  const d8 = page.getByRole('alertdialog', { name: t('dialog.stopLive.title', { title: LIVE.title }) });
  await nowButton(app, 'action.stopRecording').click();
  await d8.getByRole('button', { name: t('dialog.cancel.live.keepRunning') }).click();
  await expect(nowButton(app, 'action.stopRecording')).toBeFocused();
  expect(await app.cmds()).not.toContain('stop_job');

  // 마치는 동안 방송도 끝났다: 줄은 다시 물은 상태다
  await app.ctl((c, id) => c.setChannel(id, { live: null }), MY_CHANNEL_ID);
  await nowButton(app, 'action.stopRecording').click();
  await d8.getByRole('button', { name: t('action.stopRecording') }).click();
  await expect(nowLine(app)).toContainText(t('live.now.off'));
  await expect(nowLine(app)).toBeFocused();
  await expect(cards(app)).toHaveCount(1);
  await expect(cards(app)).toContainText(LIVE.title);
  await expect(cards(app)).toContainText(t('live.ended'));
  await app.axe('녹화한 뒤');
});

test('생방송 탭: 녹화 셋이 차 있으면 차례를 기다리고, 취소했다가 다시 기다릴 수 있다', async ({ app }) => {
  await openLive(app, { jobs: fullOfOthers() });
  await expect(nowLine(app)).toContainText(t('live.now.full.body', { n: 3 }));

  await nowButton(app, 'live.now.queue').click();
  await expect(nowLine(app)).toContainText(t('live.now.wait.body'));
  const cancel = nowLine(app).getByRole('button', { name: t('a11y.cancelLive', { title: LIVE.title }) });
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(nowButton(app, 'live.now.queue')).toBeFocused();

  await nowButton(app, 'live.now.queue').click();
  await expect(cancel).toBeVisible();
  // 하나가 끝나 차례가 왔다
  await app.ctl((c, gb) => c.complete(11, gb, { reason: 'ended', gaps: 0 }), GB);
  // 앞의 셋이 11~13이고 넣은 것은 두 번째다
  await app.ctl((c, gb) => c.liveProgress(15, gb, 5), GB);
  await expect(nowButton(app, 'action.stopRecording')).toBeVisible();
  await expect(nowLine(app)).toContainText(tRegex('job.live.running'));
});

test('생방송 탭: 기다리던 방송이 끝나 버리면 녹화하지 않았다고 남긴다', async ({ app }) => {
  await openLive(app, { jobs: [recording(1), ...fullOfOthers()] });
  await expect(nowLine(app)).toContainText(t('live.now.wait.body'));
  await app.ctl((c, id) => c.setChannel(id, { live: null }), MY_CHANNEL_ID);
  await app.ctl((c, e) => c.fail(1, e), err('notLive'));
  await expect(nowLine(app)).toContainText(t('live.now.off'));
  await expect(app.page.getByText(t('live.now.missed'))).toBeVisible();
  await expect(cards(app)).toHaveCount(0);
});

test('생방송 탭: 보던 방송이 끝나고 다른 방송이 켜졌으면 녹화하지 않고 새 방송을 보인다', async ({ app }) => {
  await openLive(app);
  const next = { ...LIVE, liveId: 78, title: '다음 견본 방송' };
  await app.ctl((c, [id, live]) => c.setChannel(id, { live }), [MY_CHANNEL_ID, next] as const);
  await nowButton(app, 'card.live.start').click();
  await expect(nowLine(app)).toContainText(next.title);
  await expect(nowLine(app)).not.toContainText(t('live.now.off'));
  expect(await app.args('enqueue')).toHaveLength(1);
  // 다시 누르면 보이는 그 방송을 녹화한다
  await nowButton(app, 'card.live.start').click();
  await app.ctl((c, gb) => c.liveProgress(1, gb, 5), GB);
  await expect(nowButton(app, 'action.stopRecording')).toBeVisible();
  const enq = (await app.args('enqueue')) as { req: { liveId: number } }[];
  expect(enq.map((e) => e.req.liveId)).toEqual([77, 78]);
});

test('생방송 탭: 연결이 끊긴 동안 얼마나 됐는지 보이고, 돌아오면 다시 녹화 중이다', async ({ app }) => {
  await openLive(app, { jobs: [running(1)] });
  await app.ctl((c, gb) => c.progress(1, gb, 0, 'waitingNetwork'), GB);
  await expect(nowLine(app)).toContainText(t('job.live.waitingNetwork.body'));
  await expect(nowLine(app)).toContainText('1분째');
  // 진행률 이벤트가 없어도 시간이 흐른다
  await app.page.clock.runFor(125_000);
  await expect(nowLine(app)).toContainText('2분째');
  await app.ctl((c, gb) => c.liveProgress(1, gb, 730), GB);
  await expect(nowLine(app)).toContainText(tRegex('job.live.running'));
  await expect(nowLine(app)).not.toContainText(t('job.live.waitingNetwork.body'));
});

test('생방송 탭: 방송 상태를 묻지 못하면 [다시 시도]로 다시 묻는다', async ({ app }) => {
  const { page } = app;
  await page.clock.install({ time: NOW });
  await app.open({ auth: signedInAs(MY_CHANNEL_ID), channels: onAir(), fail: { channel_live_status: err('network') } });
  // 탭에 들어오면 한 번 더 묻는다: 그것도 실패시킨다
  await expect.poll(() => statusCalls(app)).toBe(1);
  await app.ctl((c, e) => c.failNext('channel_live_status', e), err('network'));
  await tab(app, 'kind.live').click();
  await expect(nowLine(app)).toContainText(t('live.now.failed'));
  await expect.poll(() => statusCalls(app)).toBe(2);
  await nowButton(app, 'action.retry').click();
  await expect(nowLine(app)).toContainText(LIVE.title);
  await expect(nowLine(app)).toBeFocused();
  // 저절로 바뀐 단추로 초점이 옮겨 가지 않는다
  await expect(nowButton(app, 'card.live.start')).not.toBeFocused();
});

test('생방송 탭: 성인 방송은 로그인 정보를 켠 뒤에 녹화할 수 있다', async ({ app }) => {
  const { page } = app;
  await openLive(app, { channels: onAir({ adult: true }), settings: { naverCookiesSaved: true, useNaverCookies: false } });
  await expect(nowLine(app)).toContainText(t('live.now.adult.body'));
  await expect(nowButton(app, 'card.live.start')).toHaveCount(0);
  await nowButton(app, 'live.now.adult.action').click();
  const use = page.getByRole('switch', { name: t('settings.cookie.use') });
  await expect(use).toBeFocused();
  await use.click();
  await expect(use).toBeChecked();
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(tab(app, 'kind.live')).toHaveAttribute('aria-selected', 'true');
  await expect(nowButton(app, 'card.live.start')).toBeVisible();
});

test('생방송 탭: 맡은 채널은 녹화할 수 없다고만 알리고 방송 상태를 묻지 않는다', async ({ app }) => {
  await openLive(app, { auth: withEditor, channels: { ...onAir(), [OTHER_CHANNEL_ID]: { live: LIVE } } });
  await pickChannel(app, OTHER_NAME);
  await expect(nowLine(app)).toContainText(t('live.editor.title'));
  await expect(nowLine(app)).toContainText(t('live.editor.body'));
  await expect(nowLine(app).getByRole('button')).toHaveCount(0);
  await app.ctl((c) => c.windowFocus(false), null);
  await app.page.clock.runFor(60_000);
  await app.ctl((c) => c.windowFocus(true), null);
  await app.axe('맡은 채널');
  const asked = (await app.args('channel_live_status')) as { channelId: string }[];
  expect(asked.filter((a) => a.channelId !== MY_CHANNEL_ID)).toEqual([]);
});

test('생방송 탭: 끊긴 녹화 카드의 [녹화 마치기]는 묻지 않고 저장하고 초점이 그 카드에 남는다', async ({ app }) => {
  const cut = recording(1, { status: 'interrupted', partialBytes: 3 * GB, liveId: 5, broadcastAt: '2026-12-20 20:00:00', recordingStartedAt: 5 });
  await openLive(app, { jobs: [cut], channels: {}, library: [recorded(24)] });
  const card = cards(app).filter({ hasText: LIVE.title });
  await expect(card).toContainText(t('job.live.interrupted'));
  await app.axe('끊긴 녹화 카드');
  await card.getByRole('button', { name: t('action.stopRecording') }).click();
  await expect(app.page.getByRole('alertdialog')).toHaveCount(0);
  expect(await app.args('resume_job')).toEqual([{ id: 1, restart: false }]);
  await expect(card).toBeFocused();
  await expect(card.getByRole('button', { name: t('action.stopRecording') })).toHaveCount(0);
  await app.ctl((c, gb) => c.complete(1, 3 * gb, { reason: 'other', gaps: 0 }), GB);
  await expect(card).toContainText(t('live.cut'));
  await expect(card).toBeFocused();
  await expect(cards(app)).toHaveCount(2);
});

test('생방송 탭: 파일이 없는 녹화는 파일 창을 열고, 닫으면 그 단추로 돌아온다', async ({ app }) => {
  await openLive(app, { library: [recorded(24), recorded(20)], libraryFiles: { 20: 'missing' } });
  const lost = cards(app).filter({ hasText: '녹화 견본 20' }).getByRole('button', { name: t('file.notFound') });
  await expect(lost).toBeVisible();
  await app.axe('파일이 없는 녹화');
  await lost.click();
  const dialog = app.page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: t('common.close') }).click();
  await expect(dialog).toHaveCount(0);
  await expect(lost).toBeFocused();
});

test('영상 카드의 녹화 줄을 누르면 생방송 탭의 그 녹화로 간다', async ({ app }) => {
  const list = [28, 27, 26, 25, 24, 23, 22, 21, 20, 19].map((d) => recorded(d));
  const last = recorded(3, { linkedVideo: 900 });
  const video = { videoNo: 900, title: '다시보기 견본', replay: true, publishDate: '2026-12-03 23:00:00', publishedMs: Date.parse('2026-12-03T23:00:00+09:00'), durationSecs: 3600, thumbnail: null, adult: false };
  await openLive(app, { library: [...list, last], channels: { [MY_CHANNEL_ID]: { videos: { videos: [video] } } } });
  await tab(app, 'home.tab.videos').click();
  await cards(app).filter({ hasText: video.title }).locator('.note-button').click();
  await expect(tab(app, 'kind.live')).toHaveAttribute('aria-selected', 'true');
  const card = cards(app).filter({ hasText: last.title });
  await expect(card).toBeFocused();
  await expect(card).toHaveAttribute('data-highlighted', '');
  await expect(card).toBeInViewport({ ratio: 1 });
  // 다른 곳으로 옮기면 테두리가 없어진다
  await tab(app, 'kind.live').focus();
  await expect(card).not.toHaveAttribute('data-highlighted', '');
});

for (const textScale of ['default', 'x-large'] as const) {
  test(`아래 막대의 녹화 줄은 생방송 탭의 줄처럼 진하고 굵고, 점은 글 가운데에 있다(${textScale})`, async ({ app }) => {
    await openLive(app, { jobs: [running(1)], settings: { textScale } });
    const line = app.page.locator('.bar-line');
    const look = (l: Locator) => l.evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).fontWeight]);
    expect(await look(line)).toEqual(await look(nowLine(app).locator('.status')));
    const off = await line.evaluate((e) => {
      const dot = e.querySelector('.bar-rec')!.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents([...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()).at(-1)!);
      const r = text.getClientRects()[0];
      return dot.y + dot.height / 2 - (r.y + r.height / 2);
    });
    expect(Math.abs(off)).toBeLessThanOrEqual(1);
  });
}

test('생방송 탭: 창 폭 600에서도 줄이 넘치지 않고 단추가 보인다', async ({ app }) => {
  await app.page.setViewportSize({ width: 600, height: 700 });
  await openLive(app, { channels: onAir({ title: '띄어쓰기없이아주길게이어지는방송제목이들어와도'.repeat(4) }) });
  await expect(nowButton(app, 'card.live.start')).toBeInViewport({ ratio: 1 });
  expect(await nowLine(app).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  expect(await app.page.locator('.main').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});

test('생방송 탭: 녹화 중에 다른 곳을 다녀와도 그대로다', async ({ app }) => {
  const { page } = app;
  // 줄이 거쳐 간 글을 모두 남긴다: 새로고침 뒤 '방송 중'이 잠깐이라도 보이면 [녹화하기]를 누르게 된다
  await page.addInitScript((label) => {
    const seen: string[] = ((window as unknown as { __line: string[] }).__line = []);
    new MutationObserver(() => {
      const text = document.querySelector(`section[aria-label="${label}"] .status, section[aria-label="${label}"] .line`)?.textContent?.trim();
      if (text) seen.push(text);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  }, t('live.now.label'));
  await openLive(app, { auth: withEditor, jobs: [running(1)], library: Array.from({ length: 24 }, (_, i) => recorded(24 - i)) });
  const line = nowLine(app);
  await expect(line).toContainText('0:10:00');

  await tab(app, 'home.tab.videos').click();
  await app.ctl((c, gb) => c.liveProgress(1, gb, 720), GB);
  await tab(app, 'kind.live').click();
  await expect(line).toContainText('0:12:00');

  await pickChannel(app, OTHER_NAME);
  await expect(line).toContainText(t('live.editor.title'));
  await pickChannel(app, '내 채널');
  await expect(line).toContainText('0:12:00');

  const main = page.locator('.main');
  await main.evaluate((el) => (el.scrollTop = 500));
  const at = await main.evaluate((el) => el.scrollTop);
  expect(at).toBeGreaterThan(0);
  for (const [go, back] of [
    [page.locator('header [data-view-trigger]').last(), page.getByRole('button', { name: t('header.back') })],
    [page.locator('[data-view-button="files"]'), page.locator('main').getByRole('button', { name: t('header.back') })],
  ]) {
    await go.click();
    await expect(line).toHaveCount(0);
    await back.click();
    await expect(tab(app, 'kind.live')).toHaveAttribute('aria-selected', 'true');
    await expect(line).toContainText('0:12:00');
    await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(at);
  }

  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
  await expect(line).toContainText(tRegex('job.live.running'));
  const seen = await page.evaluate(() => (window as unknown as { __line: string[] }).__line);
  expect(seen).not.toContain(t('live.now.on'));
});

test('생방송 탭: 창이 앞으로 오면 30초가 지났을 때만 다시 묻는다', async ({ app }) => {
  const { page } = app;
  await openLive(app);
  await expect(nowLine(app)).toContainText(LIVE.title);
  const before = await statusCalls(app);
  await app.ctl((c) => c.windowFocus(false), null);
  await page.clock.runFor(20_000);
  await app.ctl((c) => c.windowFocus(true), null);
  await app.ctl((c) => c.windowFocus(false), null);
  await app.ctl((c, id) => c.setChannel(id, { live: null }), MY_CHANNEL_ID);
  await page.clock.runFor(15_000);
  expect(await statusCalls(app)).toBe(before);
  await app.ctl((c) => c.windowFocus(true), null);
  await expect(nowLine(app)).toContainText(t('live.now.off'));
  expect(await statusCalls(app)).toBe(before + 1);
});
