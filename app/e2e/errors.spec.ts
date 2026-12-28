// copy deck의 오류 카드 전부(docs/design/system/content.md §15.2 표): 모든 ErrorCode를 불러오기(R)와 목록 항목(D)에 띄워 제목·본문·행·동작
// 버튼이 copy deck(errorCopy)과 같은지 본다. 기대값은 앱과 같은 errorCopy가 만든다(문구가 바뀌어도 이 파일은 고치지 않는다):
// 이 테스트는 문구 표 자체가 아니라 표가 화면에 실제로 그려지는지(그리고 접근성 위반이 없는지)를 본다.
// L1(detail)은 "자세히" 안에 접혀 있다(D51): 알림 낭독에 섞이지 않고, 작업 행은 [⋯] › 자세히로 펼친다.
// 표의 내용(코드 28개 골든)은 vitest(errors.test.ts)가 본다. 연결 진단은 앱이 넘기지 않으므로 기본값(unknown)이다.
import type { AppError, ErrorCode, JobDto } from '../src/lib/bindings';
import { ERROR_CODES } from '../src/lib/copy/errors';
import { job } from '../src/test/jobFixtures';
import { resolved } from '../src/test/fixtures';
import { actionLabel, errorCopy, helpLinkLabel, t } from './copy';
import { expect, openWithJobs, test } from './fixtures';
import { windowOf } from './window';
import { jobRowName } from '../src/test/jobRow';

const err = (code: ErrorCode, stage: AppError['stage']): AppError => ({ code, message: `e2e ${code}`, stage, resumable: false, payload: null });
const urlFor = (i: number) => `https://chzzk.naver.com/video/${9_100_000 + i}`;

test('불러오기 오류: 모든 코드의 Notice가 copy deck대로 그려진다', async ({ app }) => {
  const { page } = app;
  const resolve = Object.fromEntries(ERROR_CODES.map((c, i) => [urlFor(i), { error: err(c, 'resolve') }]));
  await app.open({ resolve });
  const input = page.getByLabel(t('url.label'));
  for (const [i, code] of ERROR_CODES.entries()) {
    await input.fill(urlFor(i));
    await input.press('Enter');
    const want = errorCopy(err(code, 'resolve'), { place: 'resolve', cookiesEnabled: false });
    // 톤은 키마다 하나다(DC-16 R16-3): 이미 일어난 오류는 danger(alert), 카드 충돌과 같은 제목의 duplicateOutput은 warning(status)
    const alert = page.locator('[role="alert"], [role="status"]').filter({ hasText: want.title });
    await expect(alert, code).toBeVisible();
    if (want.body) await expect(alert, code).toContainText(want.body);
    // role=alert는 .notice-text에만 있고 동작 버튼은 그 바깥(.notice-actions)이다: 알림 전체는 alert를 품은 .notice
    const notice = page.locator('.notice').filter({ has: alert });
    if (want.detail) {
      await expect(notice.getByText(t('common.details'), { exact: true }), `${code} 자세히`).toBeVisible();
      const raw = notice.getByText(want.detail.split('\n')[0], { exact: false });
      // 원문이 DOM에 실제로 있어야 "접힘"이 뜻을 가진다(0개여도 통과하는 거짓 녹색 방지)
      await expect(raw, `${code} 원문 있음`).toHaveCount(1);
      await expect(raw, `${code} 원문 접힘`).toBeHidden();
      await expect(alert, `${code} 낭독`).not.toContainText(want.detail.split('\n')[0]);
    }
    // 닫기는 ✕ 아이콘 단추 하나다(DC-35 35-R2): 이름이 같은 '닫기'라 이 줄이 ✕를 확인한다
    for (const a of want.actions) await expect(notice.getByRole('button', { name: actionLabel(a), exact: true }), `${code} ${a}`).toBeVisible();
    if (i === 0) await app.axe(`불러오기 오류 ${code}`);
  }
  expect((await app.args('resolve')).length).toBe(ERROR_CODES.length);
});

test('작업 오류: 모든 코드의 실패 항목이 copy deck대로 그려진다', async ({ app }) => {
  const { page } = app;
  const jobs: JobDto[] = ERROR_CODES.map((c, i) =>
    job(i + 1, { title: `오류 ${c}`, status: 'failed', error: err(c, 'download'), partialBytes: i % 2 ? 1024 : null, finishedAt: 100 + i }),
  );
  await openWithJobs(app, { jobs });
  for (const j of jobs) {
    const item = page.getByRole('article', { name: jobRowName(j.title) });
    const want = errorCopy(j.error as AppError, { place: 'job', partialBytes: j.partialBytes, cookiesEnabled: false });
    await expect(item, j.title).toContainText(want.title);
    if (want.body) await expect(item, j.title).toContainText(want.body);
    for (const row of want.rows) await expect(item, `${j.title} ${row}`).toContainText(row);
    // L2 도움말 링크는 helpId가 있을 때만 하나(#344: encrypted도 작업 행에서 같은 링크를 그린다)
    await expect(item.getByRole('link'), `${j.title} 링크 수`).toHaveCount(want.helpId ? 1 : 0);
    if (want.helpId) await expect(item.getByRole('link', { name: helpLinkLabel(want.helpId) }), j.title).toBeVisible();
    // L1은 행에 DOM이 없다([⋯] › 자세히로 펼칠 때만)
    if (want.detail) await expect(item, `${j.title} 원문`).not.toContainText(want.detail.split('\n')[0]);
  }
  await app.axe('실패 항목 전부');

  // [⋯] › 자세히: 원문이 있는 한 행만 펼쳐 본다
  const target = jobs.find((j) => errorCopy(j.error as AppError, { place: 'job', partialBytes: j.partialBytes, cookiesEnabled: false }).detail);
  if (target) {
    const detail = errorCopy(target.error as AppError, { place: 'job', partialBytes: target.partialBytes, cookiesEnabled: false }).detail as string;
    const item = page.getByRole('article', { name: jobRowName(target.title) });
    await item.getByRole('button', { name: t('a11y.more', { title: target.title }) }).click();
    await page.getByRole('menuitem', { name: t('common.details') }).click();
    await expect(item.locator('.job-detail')).toContainText(detail.split('\n')[0]);
  }
});

test('불러오기 오류의 [다시 시도]는 같은 주소로 다시 부르고, 성공하면 다운로드 창이 열린다', async ({ app }) => {
  const r = resolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: { error: err('network', 'resolve') } } });
  await page.getByLabel(t('url.label')).fill(r.url);
  await page.getByRole('button', { name: t('common.load') }).click();
  const want = errorCopy(err('network', 'resolve'), { place: 'resolve', cookiesEnabled: false });
  await expect(page.getByRole('alert').filter({ hasText: want.title })).toBeVisible();
  // 시나리오를 바꾼다: 다음 resolve는 성공
  await app.ctl((c, view) => c.setResolve(view.url, view), r);
  await page.getByRole('button', { name: actionLabel('retry'), exact: true }).click();
  await expect(windowOf(page)).toHaveAccessibleName(r.meta.title);
  expect(await app.args('resolve')).toEqual([{ url: r.url }, { url: r.url }]);
});
