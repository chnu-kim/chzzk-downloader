// UI 개편 M8 작업 목록(DC-51·DC-55·DC-57·DC-58): 막대·퍼센트 칸 정렬, 행 이름의 퍼센트 0, 실패 행 원문 펼침 위치,
// 파일 없음 → 행 글자·단추·처음부터 다시 받는 길, 잠자기 방지 줄. 데이터는 모두 합성이다(jobFixtures).
import type { Page } from '@playwright/test';
import type { AuthStatusDto } from '../src/lib/bindings';
import { err, finishedSet, job, jobStateSet, prog, SAME_PREFIX_TITLES } from '../src/test/jobFixtures';
import { jobRowName } from '../src/test/jobRow';
import { revealLabel, t } from './copy';
import { expect, openJobs, openWithJobs, pickMenu, test } from './fixtures';

const row = (page: Page, title: string) => page.getByRole('article', { name: jobRowName(title) });

test.describe('작업 목록 jobs-all(DC-51·DC-57·DC-58)', () => {
  test.beforeEach(async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 900 });
    await openWithJobs(app, { jobs: jobStateSet(false), keepAwake: true });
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

test.describe('실패한 것을 한꺼번에', () => {
  const failed = (id: number, title: string) => job(id, { title, status: 'failed', error: err('network'), partialBytes: id % 2 ? 1_200_000_000 : null, finishedAt: 100 + id });
  const all = (page: Page) => page.getByRole('button', { name: t('action.retryAll') });

  test('실패한 것만 다시 줄 세우고, 일시정지한 것은 그대로 둔다', async ({ app }, info) => {
    await app.page.setViewportSize({ width: 960, height: 700 });
    await openWithJobs(app, { jobs: [failed(1, '첫째 영상'), failed(2, '둘째 영상'), job(3, { title: '멈춘 영상', status: 'paused', partialBytes: 5_000_000 })] });
    await expect(all(app.page)).toBeVisible();
    await info.attach('retry-all', { body: await app.page.screenshot(), contentType: 'image/png' });
    await all(app.page).focus();
    await app.page.keyboard.press('Enter');
    await expect.poll(async () => ((await app.args('resume_job')) as { id: number }[]).map((a) => a.id).sort()).toEqual([1, 2]);
    await expect(all(app.page)).toHaveCount(0);
    await expect(app.page.locator('article:focus')).toHaveCount(1);
  });

  test('실패한 것이 하나뿐이면 그 행의 단추만 있다', async ({ app }) => {
    await openWithJobs(app, { jobs: [failed(1, '첫째 영상'), job(2, { title: '멈춘 영상', status: 'paused' })] });
    await expect(row(app.page, '첫째 영상')).toBeVisible();
    await expect(all(app.page)).toHaveCount(0);
  });
});

test.describe('실패 행 원문 펼침(DC-55 (3), T55.4)', () => {
  for (const width of [1366, 720, 320]) {
    test(`원문은 오류 본문 바로 아래·동작 줄 위, 이름표 + 본문과 같은 들여쓰기(${width})`, async ({ app }) => {
      await app.page.setViewportSize({ width, height: 800 });
      await openWithJobs(app, {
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
    await openWithJobs(app, {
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

// 동작 줄은 어느 폭에서도 한 줄이고 행 안에 들며, 행마다 오른쪽 끝([⋯])이 같은 선이다(ADR-0812). 데이터는 합성이다
test.describe('동작 줄은 한 줄이고 오른쪽 끝이 맞는다', () => {
  const GB = 1_073_741_824;
  const jobs = [
    job(1, { title: '받은 영상', status: 'completed', finalBytes: GB }),
    job(2, { title: '재시작으로 끝난 녹화', status: 'completed', playbackKind: 'live', finalBytes: GB, liveEnd: { reason: 'restarted', gaps: 0 } }),
    job(3, { title: '잠긴 파일', status: 'failed', error: err('fileLocked') }),
    job(4, { title: '받는 영상', status: 'running', progress: prog() }),
  ];
  for (const c of [
    { name: '아주 크게 320×231', vp: { width: 320, height: 231 }, scale: 'x-large' as const },
    { name: '아주 크게 720', vp: { width: 720, height: 520 }, scale: 'x-large' as const },
    { name: '기본 320', vp: { width: 320, height: 640 }, scale: 'default' as const },
    { name: '기본 1366', vp: { width: 1366, height: 768 }, scale: 'default' as const },
  ]) {
    test(c.name, async ({ app }) => {
      await app.page.setViewportSize(c.vp);
      await openWithJobs(app, { jobs, settings: { textScale: c.scale } });
      const out = await app.page.locator('article[data-job-id]').evaluateAll((rows) =>
        rows.map((r) => {
          const box = r.getBoundingClientRect();
          const b = [...r.querySelectorAll('.job-actions button')].map((x) => x.getBoundingClientRect());
          return { mid: b.map((x) => x.top + x.height / 2), end: b.at(-1)!.right, inside: b.every((x) => x.left >= box.left && x.right <= box.right), gaps: b.slice(1).map((x, i) => x.left - b[i].right) };
        }),
      );
      expect(out).toHaveLength(jobs.length);
      expect(new Set(out.map((o) => Math.round(o.end))).size).toBe(1);
      for (const o of out) {
        expect(o.inside).toBe(true);
        expect(Math.max(...o.mid) - Math.min(...o.mid)).toBeLessThanOrEqual(1);
        for (const g of o.gaps) expect(g).toBeGreaterThanOrEqual(0);
      }
    });
  }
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
    await openWithJobs(app, { jobs });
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
    await openWithJobs(app, { jobs: [job(4, { title: '받는 중인 영상', status: 'running', progress: prog({ bytes: GiB, totalBytes: 4 * GiB }) })] });
    await app.ctl((c, g) => c.fail(4, { code: 'network', message: 'network', stage: null, resumable: true, payload: null }, g, 4 * g), GiB);
    const item = row(app.page, '받는 중인 영상');
    await expect(item.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    await expect(item.locator('.job-pct')).toHaveText('25%');
  });
});

test.describe('파일 없음(DC-55 (4), T55.4)', () => {
  const done = job(1, { title: '옮겨진 파일', status: 'completed', finalBytes: 1_048_576, finishedAt: 1_767_322_800 });

  test('[파일 열기]가 파일 없음이면 행이 곧바로 "완료 · 파일 없음"과 [폴더에서 보기]만 남는다', async ({ app }) => {
    await openWithJobs(app, { jobs: [done], files: { 1: 'gone' } });
    const item = row(app.page, '옮겨진 파일');
    await item.getByRole('button', { name: t('action.openFile') }).click();
    await expect(item).toContainText(t('job.completedMissing'));
    await expect(item.getByRole('button', { name: t('action.openFile') })).toHaveCount(0);
    await expect(item.getByRole('button', { name: revealLabel('linux') })).toBeVisible();
    await expect(item).toHaveAttribute('aria-label', t('a11y.jobStatus', { title: '옮겨진 파일', status: t('job.completedMissing') }));
  });

  test('T55.6: 파일 없음 표시는 새로고침과 설정 왕복 뒤에도 남는다', async ({ app }) => {
    await openWithJobs(app, { jobs: [done], files: { 1: 'gone' } });
    const item = row(app.page, '옮겨진 파일');
    await item.getByRole('button', { name: t('action.openFile') }).click();
    await expect(item).toContainText(t('job.completedMissing'));
    // 설정 왕복
    await app.page.getByRole('banner').getByRole('button', { name: t('header.settings') }).click();
    await app.page.getByRole('button', { name: t('header.back') }).click();
    await openJobs(app);
    await expect(item).toContainText(t('job.completedMissing'));
    // 새로고침: 셸은 그대로라 같은 표시가 남는다(파일을 다시 열어 보지 않아도)
    await app.page.reload();
    await app.page.waitForFunction(() => window.__e2e?.subscribed() === true);
    await openJobs(app);
    await expect(item).toContainText(t('job.completedMissing'));
    await expect(item.getByRole('button', { name: t('action.openFile') })).toHaveCount(0);
  });

  test('폴더까지 없으면 [폴더에서 보기]도 실패하고, 행의 [⋯] › 처음부터 다시 받기로 다시 받는다', async ({ app }) => {
    await openWithJobs(app, { jobs: [done], files: { 1: 'folderGone' } });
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
    await openWithJobs(app, { jobs: [{ ...done, missing: true }], files: { 1: 'present' } });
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
    await openWithJobs(app, { jobs: [job(1, { title: '로그인이 필요했던 작업', status: 'failed', error: err('notLoggedIn') })], auth: signedIn });
    const item = row(app.page, '로그인이 필요했던 작업');
    // 이미 로그인한 동안에만 보이는 행이라 [치지직으로 로그인]은 없다(검증 v3 ux-1, 개정 30 ①). 본문은 원인을 말한다
    await expect(item.getByRole('button', { name: t('auth.login') })).toHaveCount(0);
    await expect(item).toContainText('로그인하지 않은 동안 예약한 시각이 와서 시작하지 못했어요.');
    await item.getByRole('button', { name: t('action.retry') }).click();
    await expect.poll(() => app.args('resume_job')).toEqual([{ id: 1, restart: false }]);
    await expect.poll(() => app.ctl((c) => c.job(1)?.status, null)).toBe('queued');
  });

  test('settings 행은 [설정 폴더 열기]가 보이고 [다시 시도]는 [⋯] 안에 있다', async ({ app }) => {
    await openWithJobs(app, { jobs: [job(1, { title: '설정 저장 실패', status: 'failed', error: err('settings') })] });
    const item = row(app.page, '설정 저장 실패');
    await expect(item.getByRole('button', { name: t('common.openConfigFolder') })).toBeVisible();
    await pickMenu(item, t('action.retry'));
    await expect.poll(() => app.args('resume_job')).toEqual([{ id: 1, restart: false }]);
  });
});

test('받는 중 행의 퍼센트 칸은 진행 이벤트를 따라가고 행 이름은 그대로다(DC-57)', async ({ app }) => {
  await openWithJobs(app, { jobs: [job(1, { title: '진행 중', status: 'running', progress: prog({ bytes: 0 }) })] });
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
    await openWithJobs(app, { jobs: finishedSet(12) });
    const toggle = app.page.locator('#download-panel .disclosure-toggle');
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
    await openWithJobs(app, { jobs: jobStateSet(false) });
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

  test('T52.1·T52.2 실패 행(실제 배치): 단추는 먼저 할 동작 하나와 [⋯], 메뉴는 구분선 하나 뒤 지우는 동작, 아이콘 0', async ({ app }) => {
    await app.page.setViewportSize({ width: 720, height: 520 });
    await openWithJobs(app, { jobs: [job(1, { title: '디스크', status: 'failed', partialBytes: 5, error: err('diskFull') })] });
    const r = row(app.page, '디스크');
    const buttons = r.locator('.job-actions button');
    await expect(buttons).toHaveCount(2);
    await expect(r.locator('.job-actions button svg')).toHaveCount(1); // [⋯] 아이콘 하나뿐
    await r.getByRole('button', { name: t('a11y.more', { title: '디스크' }) }).click();
    const menu = app.page.getByRole('menu');
    await expect(menu.locator('hr')).toHaveCount(1);
    await expect(menu.getByRole('menuitem').last()).toHaveText(t('action.remove'));
    await expect(menu.locator('svg')).toHaveCount(0);
  });

  test('T56.3 메타 줄: 채널·화질은 제목 아래 줄, 320에서도 제목 칸이 눌리지 않는다', async ({ app }) => {
    await app.page.setViewportSize({ width: 320, height: 640 });
    const long = '메타 줄 아래로 배지가 내려간 긴 제목 영상';
    await openWithJobs(app, { jobs: [job(1, { title: long, status: 'completed', finalBytes: 1, range: { startMs: 0, endMs: 60_000 } })] });
    const r = row(app.page, long);
    const title = await r.locator('.job-title').boundingBox();
    const meta = await r.locator('.job-meta').boundingBox();
    const head = await r.locator('.job-head').boundingBox();
    expect(meta!.y).toBeGreaterThanOrEqual(title!.y + title!.height - 1);
    // 제목 칸이 배지·화질에 눌리지 않는다(carryover 30: 전에는 17px)
    expect(title!.width).toBeGreaterThan(head!.width * 0.8);
  });
});

// UI 개편 M17 리뷰(D1·D2·D3): 받아들임 기준 중 시험이 없던 것(T19.4·T19.11·T23.3·T23.5·T23.7 일부·T52.6·T56.3 일부)과
// 고친 퇴행(아주 크게 3단계 가운데 정렬, 이어받기 뒤 값 모름 막대)을 실제 배치에서 본다. 데이터는 합성이다
test.describe('UI 개편 M17 리뷰', () => {
  /** 빈 상태 3단계의 배치(배지 = li::before 자리는 li 왼쪽 변) */
  const stepsGeo = (page: Page) =>
    page.locator('.empty > ol.steps').evaluate((ol) => {
      const lis = [...ol.children].map((li) => li.getBoundingClientRect());
      const box = ol.getBoundingClientRect();
      const panel = (ol.parentElement as HTMLElement).getBoundingClientRect();
      return {
        layout: (ol as HTMLElement).dataset.layout,
        alignItems: getComputedStyle(ol).alignItems,
        lefts: lis.map((r) => r.left),
        tops: lis.map((r) => Math.round(r.top)),
        blockCenter: box.left + box.width / 2,
        panelCenter: panel.left + panel.width / 2,
      };
    });

  // T23.7(세로일 때 배지 왼쪽 변 차 ≤ 1px·덩어리 가운데 ≤ 2px), M17 리뷰 D1: layout.css의 아주 크게 규칙이 가운데 정렬로 이겼다
  for (const c of [
    { name: '아주 크게 1366', vp: { width: 1366, height: 768 }, scale: 'x-large' as const },
    { name: '아주 크게 320', vp: { width: 320, height: 640 }, scale: 'x-large' as const },
    { name: '기본 720', vp: { width: 720, height: 520 }, scale: 'default' as const },
    { name: '기본 320', vp: { width: 320, height: 640 }, scale: 'default' as const },
  ]) {
    test(`T23.7 빈 상태 3단계 세로 한 열: 항목 왼쪽 정렬·덩어리 가운데(${c.name})`, async ({ app }) => {
      await app.page.setViewportSize(c.vp);
      await app.open({ settings: { textScale: c.scale } });
      await expect(app.page.getByText(t('list.empty.title'))).toBeVisible();
      await expect(app.page.locator('.empty > ol.steps')).toHaveAttribute('data-layout', 'column');
      const g = await stepsGeo(app.page);
      expect(g.alignItems).toBe('flex-start');
      expect(Math.max(...g.lefts) - Math.min(...g.lefts)).toBeLessThanOrEqual(1);
      expect(Math.abs(g.blockCenter - g.panelCenter)).toBeLessThanOrEqual(2);
      // 읽는 순서 1 → 2 → 3(위에서 아래)
      expect([...g.tops].sort((a, b) => a - b)).toEqual(g.tops);
      expect(new Set(g.tops).size).toBe(3);
    });
  }

  test('T23.7 1366 기본: 세 항목이 한 줄에 들어가면 가로 한 줄(윗변 하나)', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await app.open();
    await expect(app.page.locator('.empty > ol.steps')).toHaveAttribute('data-layout', 'row');
    expect(new Set((await stepsGeo(app.page)).tops).size).toBe(1);
  });

  test('T23.3 로그인 상태가 500ms 늦게 와도 범위 줄은 한 번 정해지고 바뀌지 않는다', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await app.open({ authStatusDelay: 500 });
    const empty = app.page.locator('.empty').filter({ has: app.page.locator('ol.steps') });
    await expect(empty.locator('ol.steps > li')).toHaveCount(3);
    // 범위 줄 <p>의 글자를 변화마다 적는다(나타남 = 처음 한 번)
    await empty.evaluate((el) => {
      const seen: (string | null)[] = [];
      (window as unknown as { __scope: (string | null)[] }).__scope = seen;
      const read = () => el.querySelector(':scope > p')?.textContent ?? null;
      seen.push(read());
      new MutationObserver(() => {
        const v = read();
        if (seen[seen.length - 1] !== v) seen.push(v);
      }).observe(el, { subtree: true, childList: true, characterData: true });
    });
    await expect(empty.locator(':scope > p')).toHaveText(t('list.empty.scope'));
    // 로그인되면 범위 줄의 글자를 바꾸지 않고 채널 화면으로 넘어간다
    await app.ctl(
      (c) =>
        c.setAuth({
          state: 'signedIn',
          channelId: 'c-mine',
          channelName: '합성 채널',
          reason: null,
          pending: null,
          offline: null,
          verifiedAt: 1,
          canReconnect: false,
          isAdmin: false,
          delegatedChannels: [{ channelId: 'c-synthetic', channelName: '맡은 합성 채널' }],
          delegationsCheckedAt: 1,
        }),
      null,
    );
    await expect(app.page.getByRole('heading', { level: 1, name: '합성 채널', exact: true })).toBeVisible();
    await expect(empty).toHaveCount(0);
    const seen = await app.page.evaluate(() => (window as unknown as { __scope: (string | null)[] }).__scope);
    // 없음 → 범위 줄 한 번뿐(글자가 바뀐 적 0)
    expect(seen.filter((v) => v !== null)).toEqual([t('list.empty.scope')]);
  });

  // T23.3 '응답 없음': 홈은 로그인 상태를 안 뒤에만 열린다(auth.unlocked = status !== null, 응답 오류는 'error'로 잠겨 로그인 화면).
  // 그래서 범위 줄이 없는 홈은 앱에서 나오지 않고, 그 렌더(children 없음 → <p> 0)는 컴포넌트 시험(components/jobs/jobs.test.ts)이 본다.
  // app.md 구현 중 변경 176
  test('T23.3 로그인 상태 응답이 끝내 없으면 홈(빈 상태)을 그리지 않는다', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await app.open({ authStatusDelay: 'never' });
    await expect(app.page.getByRole('main')).toBeVisible();
    await app.page.waitForTimeout(700);
    await expect(app.page.locator('.empty')).toHaveCount(0);
    await expect(app.page.getByLabel(t('url.label'))).toHaveCount(0);
  });

  test('T23.5 작업이 생기면 3단계 안내가 사라지고, 다 지우면 한 줄로 바뀐다', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    const steps = app.page.locator('.empty > ol.steps');
    const cleared = app.page.locator('.empty-inline', { hasText: t('list.cleared') });
    await openWithJobs(app, { jobs: [job(1, { title: '받은 영상', status: 'completed', finalBytes: 1 })] });
    await expect(steps).toHaveCount(0);
    await expect(cleared).toHaveCount(0);
    await row(app.page, '받은 영상').focus();
    await app.page.keyboard.press('Delete');
    await expect(app.page.locator('[aria-controls="download-panel"]')).toHaveCount(0);
    await expect(cleared).toBeVisible();
    await expect(steps).toHaveCount(0);
    // 되돌리면 단추가 닫힌 채 돌아오고 안내는 다시 없다
    await app.page.locator('.notice-toast').getByRole('button', { name: t('action.undo') }).click();
    await expect(app.page.locator('[aria-controls="download-panel"]')).toHaveAttribute('aria-expanded', 'false');
    await expect(cleared).toHaveCount(0);
  });

  // T19.4(바깥 = --progress-h, 채움 = −2px)·T19.11(아주 크게 1366·320에서 바깥 6·채움 4)
  for (const c of [
    { name: '기본 1366', vp: { width: 1366, height: 768 }, scale: 'default' as const, px: null },
    { name: '아주 크게 1366', vp: { width: 1366, height: 768 }, scale: 'x-large' as const, px: 6 },
    { name: '아주 크게 320', vp: { width: 320, height: 640 }, scale: 'x-large' as const, px: 6 },
  ]) {
    test(`T19.4·T19.11 막대 박스: 바깥 = --progress-h, 채움 = 바깥 − 2px, 값 모름도 같다(${c.name})`, async ({ app }) => {
      await app.page.setViewportSize(c.vp);
      await openWithJobs(app, { jobs: jobStateSet(false), settings: { textScale: c.scale } });
      await expect(row(app.page, '준비 중인 영상')).toBeVisible();
      const boxes = await app.page.locator('article .progress').evaluateAll((els) =>
        els.map((el) => ({
          outer: el.getBoundingClientRect().height,
          fill: (el.querySelector('.fill') as HTMLElement).getBoundingClientRect().height,
          token: parseFloat(getComputedStyle(el).getPropertyValue('--progress-h')),
          unknown: !el.hasAttribute('aria-valuenow'),
        })),
      );
      expect(boxes.length).toBeGreaterThan(3);
      expect(boxes.some((b) => b.unknown)).toBe(true);
      for (const b of boxes) {
        expect(b.outer).toBeCloseTo(b.token, 2);
        expect(b.fill).toBeCloseTo(b.outer - 2, 2);
        if (c.px != null) {
          expect(b.outer).toBeCloseTo(c.px, 2);
          expect(b.fill).toBeCloseTo(c.px - 2, 2);
        }
      }
    });
  }

  test('값 모름 행도 막대 줄 높이가 같아 준비 중 → 받는 중에 행이 뛰지 않는다', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await openWithJobs(app, { jobs: [job(1, { title: '준비하는 영상', status: 'running', progress: prog({ phase: 'resolving', bytes: 0, totalBytes: null }) })] });
    const item = row(app.page, '준비하는 영상');
    await expect(item.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
    const before = { bar: (await item.locator('.job-bar').boundingBox())!.height, row: (await item.boundingBox())!.height };
    await app.ctl((c) => c.progress(1, 2, 4), null);
    await expect(item.locator('.job-pct')).toHaveText('50%');
    expect((await item.locator('.job-bar').boundingBox())!.height).toBe(before.bar);
    expect((await item.boundingBox())!.height).toBe(before.row);
  });

  // M17 리뷰 D2(DC-19 ①·⑥): 이어받기는 받은 부분을 이어 쓰므로 바닥이 남아 준비 중 막대도 바닥값 확정이다
  test('받은 부분이 있는 작업을 이어받으면 준비 중에도 막대가 바닥값(값 모름 무늬로 돌아가지 않음)', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await openWithJobs(app, { jobs: [job(1, { title: '멈춘 영상', status: 'paused', progress: null, partialBytes: 3, partialTotalBytes: 4 })] });
    const item = row(app.page, '멈춘 영상');
    await expect(item.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75');
    await item.getByRole('button', { name: t('action.resume') }).click();
    await expect.poll(() => app.ctl((c) => c.job(1)?.status, null)).toBe('queued');
    await app.ctl((c) => c.progress(1, 0, 0, 'resolving'), null);
    const bar = item.getByRole('progressbar');
    await expect(bar).toHaveAttribute('aria-valuenow', '75');
    await expect(bar).not.toHaveAttribute('aria-valuetext');
    await expect(item.locator('.job-pct')).toHaveText('75%');
  });

  // 검증 v4 ux-1: 이어서 다운로드했지만 동시 다운로드 칸이 차 받은 `.part`를 든 채 다시 줄 섰다(셸 흉내는 줄 세운 채 둔다).
  // 그 [취소]도 일시정지 행처럼 D2를 거치고, 확인 전에는 지우지 않는다
  test('다시 줄 선 대기 작업(받은 부분 있음)의 [취소]는 D2를 거친다', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await openWithJobs(app, { jobs: [job(1, { title: '멈춘 영상', status: 'paused', progress: null, partialBytes: 3, partialTotalBytes: 4 })] });
    const item = row(app.page, '멈춘 영상');
    await item.getByRole('button', { name: t('action.resume') }).click();
    await expect.poll(() => app.ctl((c) => c.job(1)?.status, null)).toBe('queued');
    await item.getByRole('button', { name: t('a11y.cancelJob', { title: '멈춘 영상' }) }).click();
    const d2 = app.page.getByRole('alertdialog', { name: t('dialog.cancel.title') });
    await expect(d2).toBeVisible();
    expect(await app.args('remove_job')).toEqual([]);
    await d2.getByRole('button', { name: t('dialog.cancel.keepPaused') }).click();
    await expect(d2).toBeHidden();
    await expect(item).toBeVisible();
    expect(await app.args('remove_job')).toEqual([]);
    await item.getByRole('button', { name: t('a11y.cancelJob', { title: '멈춘 영상' }) }).click();
    await d2.getByRole('button', { name: t('dialog.cancel.confirm') }).click();
    await expect.poll(() => app.args('remove_job')).toEqual([{ id: 1 }]);
  });

  test('처음부터 다시 받기는 바닥을 지워 준비 중 막대가 값 모름이다', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await openWithJobs(app, { jobs: [job(1, { title: '멈춘 영상', status: 'paused', progress: null, partialBytes: 3, partialTotalBytes: 4 })] });
    const item = row(app.page, '멈춘 영상');
    await item.getByRole('button', { name: t('a11y.more', { title: '멈춘 영상' }) }).click();
    await app.page.getByRole('menuitem', { name: t('action.restartFresh') }).click();
    await expect.poll(() => app.args('resume_job')).toEqual([{ id: 1, restart: true }]);
    await app.ctl((c) => c.progress(1, 0, 0, 'resolving'), null);
    const bar = item.getByRole('progressbar');
    await expect(bar).not.toHaveAttribute('aria-valuenow');
    await expect(bar).toHaveAttribute('aria-valuetext', t('job.status.resolving'));
  });

  test('T52.6 받는 중 phase를 바꿔도 동작 줄 높이가 같고, 행에 포인터를 올려도 동작 줄 계산 스타일이 같다', async ({ app }) => {
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await openWithJobs(app, { jobs: [job(1, { title: '단계가 바뀌는 영상', status: 'running', progress: prog() })] });
    const item = row(app.page, '단계가 바뀌는 영상');
    await expect(item).toBeVisible();
    const actions = item.locator('.job-actions');
    const frame = () => app.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const seen: { status: string; h: number }[] = [];
    for (const phase of ['resolving', 'downloading', 'waitingNetwork', 'reresolving', 'finalizing', 'downloading'] as const) {
      await app.ctl((c, ph) => c.progress(1, 2, 4, ph), phase);
      await frame();
      seen.push({ status: (await item.locator('.job-status').textContent()) ?? '', h: (await actions.boundingBox())!.height });
    }
    // phase가 실제로 그려졌다(상태 줄 글자가 바뀜)
    expect(new Set(seen.map((s) => s.status)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(seen.map((s) => s.h)).size, JSON.stringify(seen)).toBe(1);

    const style = () =>
      actions.evaluate((el) =>
        [el, ...el.querySelectorAll('button')].map((e) => {
          const cs = getComputedStyle(e);
          const r = e.getBoundingClientRect();
          return [cs.visibility, cs.opacity, cs.display, r.width, r.height].join('|');
        }),
      );
    await app.page.mouse.move(1, 1);
    await frame();
    const off = await style();
    await item.locator('.job-title').hover();
    await frame();
    expect(await style()).toEqual(off);
  });

  test('T56.3 제목은 잘렸을 때만 title·[제목 전체 보기], 창 폭이 바뀌면 다시 잰다. 상태 줄은 감긴다', async ({ app }) => {
    const long = '좁은 창에서는 두 줄 안에 다 들지 않아 끝이 잘리는 합성 제목';
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await openWithJobs(app, { jobs: [job(1, { title: long, status: 'completed', finalBytes: 1 })] });
    const item = row(app.page, long);
    const title = item.locator('.job-title');
    const more = item.getByRole('button', { name: t('a11y.more', { title: long }) });
    const menuHasShowTitle = async () => {
      await more.click();
      const menu = app.page.getByRole('menu');
      await expect(menu).toBeVisible();
      const n = await menu.getByRole('menuitem', { name: t('action.showTitle') }).count();
      await app.page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      return n;
    };
    await expect(title).not.toHaveAttribute('title');
    expect(await menuHasShowTitle()).toBe(0);
    // 좁히면 2줄을 넘어 잘린다 → 툴팁·메뉴 항목이 생긴다
    await app.page.setViewportSize({ width: 280, height: 640 });
    await expect(title).toHaveAttribute('title', long);
    expect(await menuHasShowTitle()).toBe(1);
    // 다시 넓히면 걷힌다
    await app.page.setViewportSize({ width: 1366, height: 768 });
    await expect(title).not.toHaveAttribute('title');
    expect(await menuHasShowTitle()).toBe(0);
    // 상태 줄: 줄바꿈 허용·말줄임 없음
    const st = await item.locator('.job-status').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { ws: cs.whiteSpace, to: cs.textOverflow, clipped: el.scrollWidth > el.clientWidth + 1 };
    });
    expect(st.ws).not.toBe('nowrap');
    expect(st.to).not.toBe('ellipsis');
    expect(st.clipped).toBe(false);
  });

  test('T56.3 아주 크게는 제목 줄 제한이 없어 320에서도 잘리지 않는다(title 없음)', async ({ app }) => {
    const long = '창 폭이 좁아지면 두 줄을 넘어 잘리는 아주 긴 합성 제목입니다 '.repeat(2).trim();
    await app.page.setViewportSize({ width: 320, height: 640 });
    await openWithJobs(app, { jobs: [job(1, { title: long, status: 'completed', finalBytes: 1 })], settings: { textScale: 'x-large' } });
    const title = row(app.page, long).locator('.job-title');
    await expect(title).toBeVisible();
    const h = await title.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
    expect(h.sh).toBeLessThanOrEqual(h.ch + 1);
    await expect(title).not.toHaveAttribute('title');
  });
});
