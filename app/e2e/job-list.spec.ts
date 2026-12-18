// UI 개편 M8 작업 목록(DC-51·DC-55·DC-57·DC-58): 막대·퍼센트 칸 정렬, 행 이름의 퍼센트 0, 실패 행 원문 펼침 위치,
// 파일 없음 → 행 글자·단추·처음부터 다시 받는 길, 잠자기 방지 줄. 데이터는 모두 합성이다(jobFixtures).
import type { Page } from '@playwright/test';
import type { AuthStatusDto } from '../src/lib/bindings';
import { err, finishedSet, job, jobStateSet, prog, SAME_PREFIX_TITLES } from '../src/test/jobFixtures';
import { jobRowName } from '../src/test/jobRow';
import { revealLabel, t } from './copy';
import { expect, test } from './fixtures';

const row = (page: Page, title: string) => page.getByRole('article', { name: jobRowName(title) });

test.describe('작업 목록 jobs-all(DC-51·DC-57·DC-58)', () => {
  test.beforeEach(async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 900 });
    await app.open({ jobs: jobStateSet(false), keepAwake: true });
    await expect(row(app.page, SAME_PREFIX_TITLES[0])).toBeVisible();
  });

  test('T51.2: 행끼리 막대 좌우 변 차 0px, .job-pct = aria-valuenow%, 값이 없어도 칸 폭이 같다', async ({ app }) => {
    const bars = await app.page.locator('article .job-bar').evaluateAll((els) =>
      els.map((el) => {
        const bar = el.querySelector('[role="progressbar"]') as HTMLElement;
        const pct = el.querySelector('.job-pct') as HTMLElement;
        const b = bar.getBoundingClientRect();
        return {
          left: b.left,
          right: b.right,
          now: bar.getAttribute('aria-valuenow'),
          text: pct.textContent?.trim() ?? '',
          pctWidth: pct.getBoundingClientRect().width,
        };
      }),
    );
    expect(bars.length).toBeGreaterThan(3);
    const lefts = new Set(bars.map((b) => b.left));
    const rights = new Set(bars.map((b) => b.right));
    expect([...lefts]).toHaveLength(1);
    expect([...rights]).toHaveLength(1);
    for (const b of bars) expect(b.text).toBe(b.now == null ? '' : `${b.now}%`);
    // 준비 중(값 없음) 칸이 있고, 폭은 다른 칸과 같다
    expect(bars.some((b) => b.now == null)).toBe(true);
    expect(new Set(bars.map((b) => b.pctWidth)).size).toBe(1);
  });

  test('T57.3: 행(article) 이름에 퍼센트가 없고, aria-valuenow = .job-pct 정수', async ({ app }) => {
    const names = await app.page.locator('article').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    expect(names.length).toBeGreaterThan(10);
    for (const n of names) expect(n).not.toMatch(/\d+\s*(%|퍼센트)/);
    const pairs = await app.page.locator('article .job-bar').evaluateAll((els) =>
      els.map((el) => [el.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') ?? null, el.querySelector('.job-pct')?.textContent?.trim() ?? '']),
    );
    for (const [now, text] of pairs) if (now != null) expect(text).toBe(`${Number.parseInt(now, 10)}%`);
  });

  test('DC-58: 잠자기 방지 줄은 받는 중 그룹 머리 옆, 라이브 영역이 아니고, axe 0', async ({ app }) => {
    const note = app.page.locator('.group-head .group-note');
    await expect(note).toHaveText(t('power.keepingAwake'));
    await expect(note).not.toHaveAttribute('aria-live', /.+/);
    await app.axe('jobs-all 잠자기 방지 줄');
  });
});

test.describe('실패 행 원문 펼침(DC-55 (3), T55.4)', () => {
  for (const width of [1366, 720, 320]) {
    test(`원문은 오류 본문 바로 아래·동작 줄 위, 이름표 + 본문과 같은 들여쓰기(${width})`, async ({ app }) => {
      await app.page.setViewportSize({ width, height: 800 });
      await app.open({
        jobs: [job(1, { title: '원문 있는 실패', status: 'failed', error: err('unsupported', { message: '합성 코어 원문 한 줄' }) })],
      });
      const item = row(app.page, '원문 있는 실패');
      await item.getByRole('button', { name: t('a11y.more', { title: '원문 있는 실패' }) }).click();
      await app.page.getByRole('menuitem', { name: t('common.details') }).click();
      const detail = item.locator('.job-detail');
      await expect(detail.locator('.job-detail-label')).toHaveText(t('job.error.rawLabel'));
      await expect(detail.locator('.job-detail-text')).toHaveText('합성 코어 원문 한 줄');
      const geo = await item.evaluate((el) => {
        const body = el.querySelector('.job-body.indent') as HTMLElement;
        const det = el.querySelector('.job-detail') as HTMLElement;
        const actions = el.querySelector('.job-actions') as HTMLElement;
        // 글자 시작 x(들여쓰기 뒤): 블록 왼쪽 + padding-inline-start
        const textX = (e: HTMLElement) => e.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(e).paddingInlineStart);
        return {
          next: body.nextElementSibling === det,
          before: !!(det.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING),
          dx: Math.abs(textX(body) - textX(det)),
        };
      });
      expect(geo.next).toBe(true);
      expect(geo.before).toBe(true);
      expect(geo.dx).toBeLessThanOrEqual(1);
    });
  }

  test('아주 크게 320: 원문 펼친 행의 동작 단추가 행 안에 든다(M8 리뷰 D5 촬영)', async ({ app }) => {
    await app.page.setViewportSize({ width: 320, height: 640 });
    await app.open({
      jobs: [job(1, { title: '원문 있는 실패', status: 'failed', error: err('unsupported', { message: '합성 코어 원문 한 줄' }) })],
      settings: { textScale: 'x-large' },
    });
    const item = row(app.page, '원문 있는 실패');
    await item.getByRole('button', { name: t('a11y.more', { title: '원문 있는 실패' }) }).click();
    await app.page.getByRole('menuitem', { name: t('common.details') }).click();
    await expect(item.locator('.job-detail')).toBeVisible();
    const out = await item.evaluate((el) => {
      const a = el.getBoundingClientRect();
      return [...el.querySelectorAll<HTMLElement>('.job-actions button')]
        .map((b) => ({ name: b.textContent?.trim(), r: b.getBoundingClientRect() }))
        .filter(({ r }) => r.left < a.left - 0.5 || r.right > a.right + 0.5)
        .map(({ name, r }) => `${name}: ${r.left}~${r.right} (행 ${a.left}~${a.right})`);
    });
    expect(out).toEqual([]);
  });
});

test.describe('재시작 뒤 멈춘·실패 행의 받은 만큼 막대(UI 개편 M8b, DC-55 (2))', () => {
  const GiB = 1_073_741_824;
  // 앱을 다시 연 뒤의 스냅숏: 진행률(progress)이 없고 셸이 `.part`에서 읽은 받은 양·총량만 있다
  const jobs = [
    job(1, { title: '다시 연 뒤 실패한 영상', status: 'failed', error: err('network', { resumable: true }), progress: null, partialBytes: GiB, partialTotalBytes: 4 * GiB }),
    job(2, { title: '다시 연 뒤 일시정지한 영상', status: 'paused', progress: null, partialBytes: 3 * GiB, partialTotalBytes: 4 * GiB }),
    job(3, { title: '총량을 모르는 영상', status: 'interrupted', progress: null, partialBytes: GiB, partialTotalBytes: null }),
  ];

  test('진행률이 없어도 막대·퍼센트가 남고, aria-valuenow = .job-pct, 총량을 모르면 막대가 없다', async ({ app }) => {
    await app.open({ jobs });
    for (const [title, pct] of [
      ['다시 연 뒤 실패한 영상', 25],
      ['다시 연 뒤 일시정지한 영상', 75],
    ] as const) {
      const item = row(app.page, title);
      const bar = item.getByRole('progressbar');
      await expect(bar).toHaveAttribute('aria-valuenow', String(pct));
      await expect(item.locator('.job-pct')).toHaveText(`${pct}%`);
    }
    await expect(row(app.page, '총량을 모르는 영상').getByRole('progressbar')).toHaveCount(0);
  });

  test('같은 세션에서 일시정지해도 셸 흉내가 받은 양·총량을 남긴다', async ({ app }) => {
    await app.open({ jobs: [job(4, { title: '받는 중인 영상', status: 'running', progress: prog({ bytes: GiB, totalBytes: 4 * GiB }) })] });
    await app.ctl((c, g) => c.fail(4, { code: 'network', message: 'network', stage: null, resumable: true, payload: null }, g, 4 * g), GiB);
    const item = row(app.page, '받는 중인 영상');
    await expect(item.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    await expect(item.locator('.job-pct')).toHaveText('25%');
  });
});

test.describe('파일 없음(DC-55 (4), T55.4)', () => {
  const done = job(1, { title: '옮겨진 파일', status: 'completed', finalBytes: 1_048_576, finishedAt: 1_767_322_800 });

  test('[파일 열기]가 파일 없음이면 행이 곧바로 "완료 · 파일 없음"과 [폴더에서 보기]만 남는다', async ({ app }) => {
    await app.open({ jobs: [done], files: { 1: 'gone' } });
    const item = row(app.page, '옮겨진 파일');
    await item.getByRole('button', { name: t('action.openFile') }).click();
    await expect(item).toContainText(t('job.completedMissing'));
    await expect(item.getByRole('button', { name: t('action.openFile') })).toHaveCount(0);
    await expect(item.getByRole('button', { name: revealLabel('linux') })).toBeVisible();
    await expect(item).toHaveAttribute('aria-label', t('a11y.jobStatus', { title: '옮겨진 파일', status: t('job.completedMissing') }));
  });

  test('폴더까지 없으면 [폴더에서 보기]도 실패하고, 행의 [⋯] › 처음부터 다시 받기로 다시 받는다', async ({ app }) => {
    await app.open({ jobs: [done], files: { 1: 'folderGone' } });
    const item = row(app.page, '옮겨진 파일');
    await item.getByRole('button', { name: revealLabel('linux') }).click();
    await expect(item).toContainText(t('job.completedMissing'));
    await item.getByRole('button', { name: t('a11y.more', { title: '옮겨진 파일' }) }).click();
    const fresh = app.page.getByRole('menuitem', { name: t('action.restartFresh') });
    await expect(fresh).toHaveCount(1);
    await fresh.click();
    await expect.poll(() => app.args('resume_job')).toEqual([{ id: 1, restart: true }]);
    await expect.poll(() => app.ctl((c) => c.job(1)?.status, null)).toBe('queued');
  });

  test('파일을 되돌리면 [폴더에서 보기]가 파일을 보여 주고 행이 다시 완료로 돌아온다', async ({ app }) => {
    await app.open({ jobs: [{ ...done, missing: true }], files: { 1: 'present' } });
    const item = row(app.page, '옮겨진 파일');
    await expect(item).toContainText(t('job.completedMissing'));
    await item.getByRole('button', { name: revealLabel('linux') }).click();
    await expect(item).not.toContainText(t('job.completedMissing'));
    await expect(item.getByRole('button', { name: t('action.openFile') })).toBeVisible();
  });
});

test.describe('해결한 뒤 다시 받는 길(DC-55 (1), M8 리뷰 D1)', () => {
  const signedIn = {
    state: 'signedIn',
    channelId: null,
    channelName: '합성 채널',
    reason: null,
    pending: null,
    offline: null,
    verifiedAt: 1,
    canReconnect: false,
    isAdmin: false,
    delegatedChannels: [],
    delegationsCheckedAt: null,
  } satisfies AuthStatusDto;

  test('로그인한 뒤 notLoggedIn 행의 [다시 시도]가 그 작업을 다시 줄 세운다', async ({ app }) => {
    await app.open({ jobs: [job(1, { title: '로그인이 필요했던 작업', status: 'failed', error: err('notLoggedIn') })], auth: signedIn });
    const item = row(app.page, '로그인이 필요했던 작업');
    await expect(item.getByRole('button', { name: t('auth.login') })).toBeVisible();
    await item.getByRole('button', { name: t('action.retry') }).click();
    await expect.poll(() => app.args('resume_job')).toEqual([{ id: 1, restart: false }]);
    await expect.poll(() => app.ctl((c) => c.job(1)?.status, null)).toBe('queued');
  });

  test('settings 행은 [설정 폴더 열기] 옆에 [다시 시도]가 있다', async ({ app }) => {
    await app.open({ jobs: [job(1, { title: '설정 저장 실패', status: 'failed', error: err('settings') })] });
    const item = row(app.page, '설정 저장 실패');
    await expect(item.getByRole('button', { name: t('common.openConfigFolder') })).toBeVisible();
    await item.getByRole('button', { name: t('action.retry') }).click();
    await expect.poll(() => app.args('resume_job')).toEqual([{ id: 1, restart: false }]);
  });
});

test('받는 중 행의 퍼센트 칸은 진행 이벤트를 따라가고 행 이름은 그대로다(DC-57)', async ({ app }) => {
  await app.open({ jobs: [job(1, { title: '진행 중', status: 'running', progress: prog({ bytes: 0 }) })] });
  const item = row(app.page, '진행 중');
  const before = await item.getAttribute('aria-label');
  await app.ctl((c) => c.progress(1, 63, 100), null);
  await expect(item.locator('.job-pct')).toHaveText('63%');
  await expect(item.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '63');
  expect(await item.getAttribute('aria-label')).toBe(before);
});

// UI 개편 M17(DC-19·DC-22·DC-52·DC-53·DC-56): 실제 배치에서 본다. 데이터는 합성이다
test.describe('UI 개편 M17 작업 목록', () => {
  test('T22.1·T53.5 접힌 완료 그룹: 영역 hidden·미리보기 5행만 보임, 펼치면 전부, 숨은 개수는 단추 안 따로', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 900 });
    await app.open({ jobs: finishedSet(12) });
    const toggle = app.page.getByRole('button', { name: t('list.group.finished', { n: 12 }) });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle.locator('.disclosure-note')).toHaveText(t('list.group.hiddenCount', { n: 7 }));
    const panel = app.page.locator(`[id="${await toggle.getAttribute('aria-controls')}"]`);
    await expect(panel).toBeHidden();
    await expect(app.page.getByRole('article')).toHaveCount(5);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toBeVisible();
    await expect(app.page.getByRole('article')).toHaveCount(12);
    await expect(toggle.locator('.disclosure-note')).toHaveCount(0);
  });

  test('T19.7 막대: 값을 알면 valuetext 없음, 값 모름은 상태 낱말, 연결 대기·링크 갱신은 확정 active', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 900 });
    await app.open({ jobs: jobStateSet(false) });
    for (const title of ['링크를 새로 받는 영상', '연결을 기다리는 영상']) {
      const bar = row(app.page, title).getByRole('progressbar');
      await expect(bar).toHaveAttribute('data-state', 'active');
      await expect(bar).toHaveAttribute('aria-valuenow', /\d+/);
      await expect(bar).not.toHaveAttribute('aria-valuetext');
    }
    const unknown = row(app.page, '준비 중인 영상').getByRole('progressbar');
    await expect(unknown).not.toHaveAttribute('aria-valuenow');
    await expect(unknown).toHaveAttribute('aria-valuetext', t('job.status.resolving'));
  });

  test('T52.6 실패 행: [목록에서 지우기]는 [⋯] 바로 왼쪽 단추, 메뉴는 구분선 하나 뒤 지우는 동작, 아이콘 0', async ({ app }) => {
    await app.page.setViewportSize({ width: 720, height: 520 });
    await app.open({ jobs: [job(1, { title: '디스크', status: 'failed', partialBytes: 5, error: err('diskFull') })] });
    const r = row(app.page, '디스크');
    const buttons = r.locator('.job-actions button');
    await expect(buttons.nth(-2)).toHaveText(t('action.remove'));
    await expect(r.locator('.job-actions button svg')).toHaveCount(1); // [⋯] 아이콘 하나뿐
    await r.getByRole('button', { name: t('a11y.more', { title: '디스크' }) }).click();
    const menu = app.page.getByRole('menu');
    await expect(menu.locator('hr')).toHaveCount(1);
    await expect(menu.getByRole('menuitem').last()).toHaveText(t('action.restartFresh'));
    await expect(menu.locator('svg')).toHaveCount(0);
  });

  test('T56.3 메타 줄: 배지·화질은 제목 아래 줄, 320에서도 제목 칸이 행 폭을 쓴다', async ({ app }) => {
    await app.page.setViewportSize({ width: 320, height: 640 });
    const long = '메타 줄 아래로 배지가 내려간 긴 제목 영상';
    await app.open({ jobs: [job(1, { title: long, status: 'completed', finalBytes: 1 })] });
    const r = row(app.page, long);
    const title = await r.locator('.job-title').boundingBox();
    const meta = await r.locator('.job-meta').boundingBox();
    const head = await r.locator('.job-head').boundingBox();
    expect(meta!.y).toBeGreaterThanOrEqual(title!.y + title!.height - 1);
    // 제목 칸이 배지·화질에 눌리지 않는다(carryover 30: 전에는 17px)
    expect(title!.width).toBeGreaterThan(head!.width * 0.8);
  });
});
