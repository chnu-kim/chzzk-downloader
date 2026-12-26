// UI 개편 M3(DC-35, ADR-0057): 오류·경고 알림의 해결 수단·닫기·'자세히' 글꼴·재확인 결과 자리·업데이트 결과 넷.
// 기대값은 앱과 같은 errorCopy가 만든다(문구 표 자체는 vitest errors.test.ts가 본다). 데이터는 모두 합성이다
import type { Locator, Page } from '@playwright/test';
import type { AppError, AuthStatusDto, ErrorCode, ResolvedDto, UpdateCheckDto } from '../src/lib/bindings';
import { NO_ACTION_EXCEPTIONS } from '../src/lib/copy/errors';
import { resolved, vodResolved } from '../src/test/fixtures';
import { job } from '../src/test/jobFixtures';
import { CHECK_DEBOUNCE_MS, actionLabel, errorCopy, helpLinkLabel, t } from './copy';
import { expect, test, type App } from './fixtures';

const A1 = '000000000000000000000000000000a1';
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
const appError = (code: ErrorCode, over: Partial<AppError> = {}): AppError => ({ code, message: `합성 ${code}`, stage: null, resumable: false, payload: null, ...over });
const ERR_URL = 'https://chzzk.naver.com/video/5555555';

const load = async (app: App, url: string) => {
  await app.page.getByLabel(t('url.label')).fill(url);
  await app.page.getByRole('button', { name: t('common.load'), exact: true }).click();
};
/** 알림 안 해결 수단: 글자 단추(✕ 아이콘 단추 제외) + L2 도움말 링크 */
async function means(notice: Locator) {
  const buttons = await notice.locator('.notice-actions > button').evaluateAll((bs) =>
    // 보이는 라벨만(복사 단추의 숨은 '복사했어요' 칸은 visibility: hidden이라 innerText에 없다)
    bs.map((b) => (b as HTMLElement).innerText.replace(/\s+/g, ' ').trim()).filter((s) => s !== ''),
  );
  // Link는 href 없는 role=link span이다(a가 아니다)
  const links = await notice.locator('.notice-help [role="link"]').count();
  return { buttons, links, total: buttons.length + links };
}
/** 계산된 CSS 변수 색(probe 요소에 칠해 rgb로 받는다) */
const varColor = (page: Page, name: string) =>
  page.evaluate((n) => {
    const s = document.createElement('span');
    s.style.color = `var(${n})`;
    document.body.append(s);
    const c = getComputedStyle(s).color;
    s.remove();
    return c;
  }, name);

// T35.1·T35.2: 불러오기 오류의 동작 = actions − close, 닫기는 ✕ 하나(글자 [닫기] 없음)이고 Esc와 같다
test('불러오기 오류: 그리는 단추는 actions − close, ✕ 하나, 수단이 없으면 예외 표의 코드뿐이다', async ({ app }) => {
  const { page } = app;
  const codes: ErrorCode[] = ['network', 'diskFull', 'encrypted', 'authRequired', 'unsupported', 'duplicateOutput'];
  const url = (i: number) => `https://chzzk.naver.com/video/${9_200_000 + i}`;
  await app.open({ resolve: Object.fromEntries(codes.map((c, i) => [url(i), { error: appError(c, { stage: 'resolve' }) }])) });
  for (const [i, code] of codes.entries()) {
    await load(app, url(i));
    const want = errorCopy(appError(code, { stage: 'resolve' }), { place: 'resolve', cookiesEnabled: false });
    const notice = page.locator('.notice').filter({ hasText: want.title });
    await expect(notice, code).toBeVisible();
    const m = await means(notice);
    expect(m.buttons, code).toEqual(want.actions.filter((a) => a !== 'close').map((a) => actionLabel(a)));
    // L2 링크는 helpId가 있을 때만 하나(encrypted는 #344에서 예외 ②를 벗어나 링크가 생겼다)
    expect(m.links, `${code} 링크`).toBe(want.helpId ? 1 : 0);
    if (want.helpId) await expect(notice.getByRole('link', { name: helpLinkLabel(want.helpId) }), code).toBeVisible();
    if (code in NO_ACTION_EXCEPTIONS) expect(m.total, code).toBe(0);
    else expect(m.total, code).toBeGreaterThanOrEqual(1);
    await expect(notice.getByRole('button', { name: t('common.close'), exact: true }), `${code} ✕`).toHaveCount(1);
    expect(m.buttons, `${code} 글자 [닫기] 없음`).not.toContain(t('common.close'));
  }
  // diskFull 라벨은 바꿀 대상을 담는다(C-35-1)
  expect(actionLabel('changeFolder')).toContain('저장 폴더');
});

test('불러오기 오류: ✕와 Esc는 같은 결과(알림이 닫히고 주소 칸에 포커스)', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [ERR_URL]: { error: appError('network', { stage: 'resolve' }) } } });
  const title = errorCopy(appError('network'), { place: 'resolve' }).title;
  const input = page.getByLabel(t('url.label'));
  for (const how of ['x', 'esc'] as const) {
    await load(app, ERR_URL);
    const notice = page.locator('.notice').filter({ hasText: title });
    await expect(notice).toBeVisible();
    if (how === 'x') await notice.getByRole('button', { name: t('common.close'), exact: true }).click();
    else await page.keyboard.press('Escape');
    await expect(notice, how).toHaveCount(0);
    await expect(input, how).toBeFocused();
    await expect(input, how).toHaveValue(ERR_URL);
  }
});

// T35.3: '자세히' 원문은 본문 글꼴(--font-sans)이다(고정폭이 아니다)
test("불러오기 오류 '자세히'의 계산 글꼴은 --font-sans다", async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [ERR_URL]: { error: appError('api', { stage: 'resolve', payload: { type: 'api', code: 9999, apiMessage: '합성 응답 메시지' } }) } } });
  await load(app, ERR_URL);
  await page.getByText(t('common.details'), { exact: true }).first().click();
  const detail = page.locator('.error-detail').first();
  await expect(detail).toBeVisible();
  const [font, sans, mono] = await detail.evaluate((el) => {
    const probe = (v: string) => {
      const s = document.createElement('span');
      s.style.fontFamily = `var(${v})`;
      document.body.append(s);
      const f = getComputedStyle(s).fontFamily;
      s.remove();
      return f;
    };
    return [getComputedStyle(el).fontFamily, probe('--font-sans'), probe('--font-mono')];
  });
  expect(font).toBe(sans);
  expect(font).not.toBe(mono);
  expect(await detail.evaluate((el) => getComputedStyle(el).fontVariantNumeric)).toContain('tabular-nums');
});

// T35.4: 소유권 확인 못 함 카드의 [다시 불러오기]는 같은 주소로 resolve를 한 번 더 부른다(DF-09). 본문 "다시 불러와 주세요"와 같은 라벨이다
test('소유권 확인 못 함 카드: [다시 불러오기]가 같은 주소를 다시 불러온다', async ({ app }) => {
  const { page } = app;
  const unknown = vodResolved({ ownership: 'unknown' });
  await app.open({ auth: me, resolve: { [unknown.url]: unknown } });
  await load(app, unknown.url);
  const notice = page.locator('.notice.tone-warning').filter({ has: page.getByRole('button', { name: actionLabel('reresolve'), exact: true }) });
  await expect(notice).toBeVisible();
  expect((await means(notice)).total).toBeGreaterThanOrEqual(1);
  await expect(notice.getByRole('button', { name: t('common.close'), exact: true })).toHaveCount(0);
  await notice.getByRole('button', { name: actionLabel('reresolve'), exact: true }).click();
  await expect.poll(async () => (await app.args('resolve')).length).toBe(2);
  const urls = (await app.args('resolve')).map((a) => (a as { url: string }).url);
  expect(urls).toEqual([unknown.url, unknown.url]);
});

// T35.5: 재확인 실패 글은 [다시 불러오기] 단추의 다음 형제(처음부터 있는 빈 role=status)에 쓰인다(DF-15)
test('재확인 실패: 결과 자리는 실패 전후 같은 요소이고 단추 다음 형제다, 줄이 감기면 세로 간격 ≤ 8px', async ({ app }) => {
  const { page } = app;
  const other = resolved({ ownership: 'notOwn', meta: { ...resolved().meta, title: '남의 방송', channelName: '다른 채널', channelId: '000000000000000000000000000000c3' } });
  for (const [width, failure, tone] of [
    [1366, appError('network'), 'warning'],
    [320, appError('internal'), 'danger'],
  ] as const) {
    await page.setViewportSize({ width, height: 720 });
    await app.open({ auth: me, resolve: { [other.url]: other }, fail: { ownership_recheck: failure } });
    await load(app, other.url);
    const btn = page.getByRole('button', { name: t('action.reresolve'), exact: true });
    await expect(btn).toBeVisible();
    // 실패 전: 단추 다음 형제가 빈 결과 자리
    await btn.evaluate((b) => {
      const s = b.nextElementSibling as HTMLElement & { __mark?: number };
      if (!s || s.getAttribute('role') !== 'status' || s.textContent?.trim() !== '') throw new Error('빈 결과 자리가 단추 다음 형제가 아니다');
      s.__mark = 1;
    });
    await btn.click();
    const status = btn.locator('xpath=following-sibling::*[1]');
    const want = failure.code === 'network' ? t('receive.recheck.offline') : errorCopy(failure, { place: 'other' }).title;
    await expect(status).toHaveText(want);
    expect(await status.evaluate((s) => (s as HTMLElement & { __mark?: number }).__mark), `${width} 같은 요소`).toBe(1);
    await expect(status).toHaveAttribute('role', 'status');
    await expect(status.locator(`.status-icon.tone-${tone} svg`)).toHaveCount(1);
    const [b, s] = await Promise.all([btn.boundingBox(), status.boundingBox()]);
    if (!b || !s) throw new Error('상자 없음');
    if (s.y >= b.y + b.height - 1) expect(s.y - (b.y + b.height), `${width} 감긴 간격`).toBeLessThanOrEqual(8);
    // 결과 글이 생기면 동작 줄은 본문 아래 자기 줄로 내려가 본문 열 폭을 줄이지 않는다(본문이 몇 글자씩 꺾이지 않게)
    const geo = await btn.evaluate((el) => {
      const notice = el.closest('.notice') as HTMLElement;
      const text = notice.querySelector(':scope > .notice-text') as HTMLElement;
      const row = el.parentElement as HTMLElement;
      const t = text.getBoundingClientRect(), r = row.getBoundingClientRect(), n = notice.getBoundingClientRect();
      return { rowTop: r.top, textBottom: t.bottom, textLeft: t.left, rowStart: r.left + parseFloat(getComputedStyle(row).paddingInlineStart), textW: t.width, noticeW: n.width };
    });
    expect(geo.rowTop, `${width} 동작 줄이 본문 아래`).toBeGreaterThanOrEqual(geo.textBottom - 1);
    expect(Math.abs(geo.rowStart - geo.textLeft), `${width} 동작 줄이 본문 열에 맞춤`).toBeLessThanOrEqual(1);
    expect(geo.textW, `${width} 본문 열 폭`).toBeGreaterThan(geo.noticeW * 0.6);
  }
});

// T35.1: 미리보기 거부 알림(카드·편집 화면)·편집자 목록 실패는 해결 수단이 하나 이상이다
test('미리보기 거부(카드·편집 화면): 알림에 해결 수단이 하나 이상이고 글자 [닫기]가 없다', async ({ app }) => {
  const { page } = app;
  const vod = vodResolved();
  await app.open({ auth: me, resolve: { [vod.url]: vod }, watch: 'denied' });
  await load(app, vod.url);
  const card = page.getByRole('region', { name: vod.meta.title });
  await card.getByRole('button', { name: t('watch.start.label') }).click();
  // 소유권 거부는 막힘이라 warning(role=status)이다(DC-16 톤 표, 리뷰 M3 D6)
  const alert = card.locator('.notice.tone-warning').first();
  await expect(alert).toBeVisible();
  const m = await means(alert);
  expect(m.total).toBeGreaterThanOrEqual(1);
  expect(m.buttons).not.toContain(t('common.close'));

  // 편집 화면: 구간을 고를 수 있는 영상(하네스 x-editor-watch-denied와 같은 데이터)
  const r = resolved();
  await app.ctl((c, x) => c.setResolve(x.url, x), r);
  await card.getByRole('button', { name: t('common.close'), exact: true }).first().click();
  await load(app, r.url);
  await page.waitForTimeout(CHECK_DEBOUNCE_MS + 50);
  await page.getByRole('button', { name: t('range.edit.label') }).click();
  const dialog = page.getByRole('dialog', { name: t('rangeEditor.title') });
  await dialog.locator('.stage').getByRole('button', { name: t('watch.start.label') }).click();
  const inEditor = dialog.locator('.stage .notice').first();
  await expect(inEditor).toBeVisible();
  const e = await means(inEditor);
  expect(e.total).toBeGreaterThanOrEqual(1);
  expect(e.buttons).not.toContain(t('common.close'));
});

test('편집자 목록 실패: 목록 자리에 danger 알림 + [다시 시도], 누르면 다시 불러 목록을 그린다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: me, fail: { editors_list: appError('network') } });
  await page.getByRole('button', { name: t('header.settings') }).click();
  const notice = page.locator('.notice.tone-danger').filter({ hasText: t('editors.loadFailed') });
  await expect(notice).toBeVisible();
  await expect(notice.locator('svg.icon')).toHaveCount(1);
  expect((await means(notice)).buttons).toEqual([t('action.retry')]);
  // 머리 행 도움말에는 실패 문장이 따로 없다(한 곳에서만 말한다)
  await expect(page.getByText(t('editors.loadFailed'), { exact: true })).toHaveCount(1);
  const before = (await app.args('editors_list')).length;
  await notice.getByRole('button', { name: t('action.retry'), exact: true }).click();
  await expect(notice).toHaveCount(0);
  expect((await app.args('editors_list')).length).toBe(before + 1);
  await expect(page.getByText(t('editors.empty'))).toBeVisible();
  // 포커스를 가진 [다시 시도]가 사라져도 body로 떨어지지 않고 같은 머리 행의 [초대 주소 만들기]에 있다(DC-07 ⑤, 리뷰 M3 D9)
  await expect(page.getByRole('button', { name: t('editors.invite.make'), exact: true })).toBeFocused();
});

// X3(가): 충돌 경고는 본문 warning 알림으로 남고, [받기]는 같은 글의 바닥 줄 이유 한 줄을 설명으로 가진다(DC-34, M7)
test('충돌 경고: [받기]가 바닥 줄 이유(= 경고 알림 글)를 설명으로 가진다', async ({ app }) => {
  const { page } = app;
  const r = resolved();
  await app.open({ auth: me, resolve: { [r.url]: r }, jobs: [job(1, { title: r.meta.title, status: 'queued', output: `/e2e/videos/${r.suggestedFileName}.mp4` })] });
  await load(app, r.url);
  const reason = page.locator('#conflict-in-queue');
  await expect(reason).toBeVisible();
  await expect(page.locator('.notice.tone-warning').filter({ has: reason }).or(page.locator('.notice.tone-warning#conflict-in-queue'))).toHaveCount(1);
  // 막힌 바닥 줄 단추 모두([다운로드 예약](f7)·[받기])가 같은 이유 한 줄을 가리킨다
  await expect(page.locator('[aria-describedby~="card-footer-reason"]')).toHaveText([t('card.schedule'), new RegExp(`^\\s*${t('card.download')}`)]);
  await expect(page.locator('.card-footer #card-footer-reason')).toHaveText(t('conflict.inQueue'));
});

// T35.6: 업데이트 확인 결과 넷은 같은 결과 자리에 톤 아이콘과 --fg 글자로 나온다
test('업데이트 확인 결과 넷: 아이콘·아이콘 색·글자색 --fg', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: me });
  await page.getByRole('button', { name: t('header.settings') }).click();
  const fg = await varColor(page, '--fg');
  const cases: [UpdateCheckDto, string, string][] = [
    [{ result: 'upToDate' }, t('settings.about.upToDate'), '--fg-muted'],
    [{ result: 'failed' }, t('settings.about.checkFailed'), '--danger-ink'],
    // 오프라인은 실패와 같은 글이고 톤(아이콘색)만 다르다(decisions 개정 28 ②)
    [{ result: 'offline' }, t('settings.about.checkFailed'), '--warning-ink'],
    // 확인 불가 결과 줄은 배너 제목을 빌리지 않는다(UI 개편 DC-65 R65-4, C-65-1)
    [{ result: 'untrusted' }, t('settings.about.checkUntrusted'), '--danger-ink'],
  ];
  for (const [check, text, iconVar] of cases) {
    await app.ctl((c, x) => c.setUpdateCheck(x), check);
    await page.getByRole('button', { name: t('settings.about.checkUpdate'), exact: true }).click();
    const status = page.locator('.status[role="status"]').filter({ hasText: text });
    await expect(status, check.result).toBeVisible();
    expect(text.endsWith('.'), `${check.result} 마침표`).toBe(false);
    const line = status.locator('.status-line');
    expect(await line.evaluate((el) => getComputedStyle(el).color), `${check.result} 글자색`).toBe(fg);
    const icon = status.locator('.status-icon');
    await expect(icon.locator('svg')).toHaveCount(1);
    const want = await varColor(page, iconVar);
    // 글이 같은 앞 결과(실패)에서 바뀌는 동안을 기다린다
    await expect.poll(() => icon.evaluate((el) => getComputedStyle(el).color), { message: `${check.result} 아이콘색` }).toBe(want);
  }
});
