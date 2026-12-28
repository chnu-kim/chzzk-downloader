// 본인 영상 게이트(worker.md 구현 중 변경 82·83): 남의 영상은 다운로드 창에서 막히고, 다른 채널의 멈춘 작업은 이어받을 수 없다.
// 판정은 셸이 한다. 가짜 백엔드는 resolve 시나리오의 `ownership`과 로그인 채널로 셸을 흉내 낸다.
import type { AuthStatusDto } from '../src/lib/bindings';
import { err, job } from '../src/test/jobFixtures';
import { resolved } from '../src/test/fixtures';
import { errorCopy, helpLinkLabel, t } from './copy';
import { expect, openDownload, openJobs, openWithJobs, test } from './fixtures';
import { cancelOf, expectBlocked, expectReady, folderOf, goOf, nameRowOf, qualityOf, whenOf, windowOf } from './window';
import { jobRowName } from '../src/test/jobRow';

const A1 = '000000000000000000000000000000a1';
const C3 = '000000000000000000000000000000c3';

const notOwn = (channelName: string) =>
  errorCopy({ code: 'notOwnContent', message: '', stage: null, resumable: false, payload: null }, { place: 'resolve', channelName, myChannel: '내 채널' });

const me: AuthStatusDto = {
  state: 'signedIn',
  channelId: A1,
  channelName: '내 채널',
  reason: null,
  pending: null,
  offline: null,
  verifiedAt: 1_767_322_800,
  canReconnect: false,
  isAdmin: false,
  delegatedChannels: [],
  delegationsCheckedAt: null,
};

test('남의 영상은 다운로드 창에서 막히고, 본인 영상은 받는다', async ({ app }) => {
  const own = resolved({
    url: 'https://chzzk.naver.com/video/1234567',
    ownership: 'own',
    meta: { ...resolved().meta, title: '내 방송', channelName: '내 채널', channelId: A1 },
  });
  const other = resolved({
    url: 'https://chzzk.naver.com/video/7654321',
    content: { kind: 'video', videoNo: 7654321 },
    ownership: 'notOwn',
    meta: { ...resolved().meta, title: '남의 방송', channelName: '다른 채널', channelId: C3 },
  });
  const { page } = app;
  await app.open({ auth: me, resolve: { [own.url]: own, [other.url]: other } });

  const card = await openDownload(app, other.url);
  await expect(card).toHaveAccessibleName('남의 방송');
  const why = notOwn('다른 채널');
  await expect(card.locator('.ownership').getByText(why.title, { exact: true })).toBeVisible();
  await expect(card.getByText(why.body as string, { exact: true })).toBeVisible();
  // 못 받는 이유가 있으면 [다운로드]는 aria-disabled이고, 설명은 바닥의 이유 한 줄이다(DC-34)
  await expectBlocked(page);
  await expect(goOf(page)).toHaveAccessibleDescription(why.title);
  // 고르는 줄과 부분 고르기는 값이 보이는 채로 꺼진다(DC-39). [취소]는 켜져 있다
  for (const row of [qualityOf(page), folderOf(page), whenOf(page), nameRowOf(page), ...(await card.getByRole('radio').all())]) await expect(row).toBeDisabled();
  await expect(cancelOf(page)).toBeEnabled();
  await goOf(page).click({ force: true });
  await page.keyboard.press('Control+Enter');
  expect(await app.cmds()).not.toContain('enqueue');
  await app.axe('남의 영상 창');
  // L2 도움말 링크: 웹 도움말의 그 주제(`/help#editors`)를 연다(app.md 구현 중 변경 84)
  await card.getByRole('link', { name: helpLinkLabel('editors') }).click();
  await expect.poll(() => app.args('open_web_page')).toEqual([{ page: 'help', anchor: 'editors' }]);

  await cancelOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);
  await expect(await openDownload(app, own.url)).toHaveAccessibleName('내 방송');
  await expectReady(page);
  await goOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);
  await openJobs(app);
  await expect(page.locator('article[data-job-id]')).toHaveCount(1);
  await expect(page.getByRole('article', { name: jobRowName('내 방송') })).toBeVisible();
});

test('다른 채널의 멈춘 작업은 이어받을 수 없고 B1이 세지 않는다', async ({ app }) => {
  const { page } = app;
  await openWithJobs(app, {
    auth: me,
    jobs: [
      job(1, { status: 'interrupted', title: '내 작업', channelId: A1 }),
      job(2, { status: 'interrupted', title: '남의 작업', channelId: C3 }),
    ],
  });
  await expect(page.locator('.notice-banner').getByText(t('banner.resumable', { n: 1 }))).toBeVisible();
  const other = page.getByRole('article', { name: jobRowName('남의 작업') });
  await expect(other.getByText(t('job.otherChannel.body'))).toBeVisible();
  await expect(other.getByRole('button', { name: t('action.resume') })).toHaveCount(0);
  await app.axe('다른 채널 작업');

  // 이어받을 영상이 하나라 B1 단추는 [이어받기](UI 개편 DC-33 ②)
  // 열린 목록은 알림을 덮는다: 닫고 누른다
  await page.keyboard.press('Escape');
  await page.locator('[data-banner-slot]').getByRole('button', { name: t('action.resume') }).click();
  await expect.poll(async () => (await app.args('resume_job')).length).toBe(1);
  expect(await app.args('resume_job')).toEqual([{ id: 1, restart: false }]);
});

test('실패한 다른 채널 작업은 다시 시도 안내 없이 막힌 이유만 보이고, 항목 설명으로 읽힌다', async ({ app }) => {
  const { page } = app;
  await openWithJobs(app, {
    auth: me,
    jobs: [job(3, { status: 'failed', title: '남의 실패', channelId: C3, error: err('network', { resumable: true }), partialBytes: 1024 })],
  });
  const item = page.getByRole('article', { name: jobRowName('남의 실패') });
  const netCopy = errorCopy(err('network', { resumable: true }), { place: 'job', partialBytes: 1024, cookiesEnabled: false });
  await expect(item.getByText(netCopy.title)).toBeVisible();
  await expect(item.getByText(netCopy.body as string, { exact: false })).toHaveCount(0);
  await expect(item).toHaveAccessibleDescription(t('job.otherChannel.body'));
  await expect(item.getByRole('button', { name: t('action.retry') })).toHaveCount(0);
  await app.axe('실패한 다른 채널 작업');
});

test('관리자는 남의 영상을 안내와 함께 받고, 다른 채널의 멈춘 작업도 이어받는다', async ({ app }) => {
  const other = resolved({
    url: 'https://chzzk.naver.com/video/7654321',
    content: { kind: 'video', videoNo: 7654321 },
    ownership: 'adminOverride',
    meta: { ...resolved().meta, title: '남의 방송', channelName: '다른 채널', channelId: C3 },
  });
  const { page } = app;
  await openWithJobs(app, {
    auth: { ...me, isAdmin: true },
    resolve: { [other.url]: other },
    jobs: [job(2, { status: 'interrupted', title: '남의 작업', channelId: C3 })],
  });

  // 막힌 작업이 아니라서 이어받기 버튼이 보이고 B1도 센다
  const stopped = page.getByRole('article', { name: jobRowName('남의 작업') });
  await expect(stopped.getByRole('button', { name: t('action.resume') })).toBeVisible();
  await expect(stopped.getByText(t('job.otherChannel.body'))).toHaveCount(0);

  const card = await openDownload(app, other.url);
  await expect(card).toHaveAccessibleName('남의 방송');
  await expect(card.getByText(t('receive.admin.otherChannel.title'))).toBeVisible();
  await expect(card.getByText(t('receive.admin.otherChannel.body'))).toBeVisible();
  await expectReady(page);
  await app.axe('관리자 남의 영상 창');
  await goOf(page).click();
  await expect.poll(async () => (await app.cmds()).includes('enqueue')).toBe(true);
});
