// 설정(S2), 글자 크기·테마, 비활성 창, 닫기 가드(D1).
import type { Locator } from '@playwright/test';
import type { AuthStatusDto } from '../src/lib/bindings';
import { resolved } from '../src/test/fixtures';
import { actionLabel, errorCopy, revealLabel, t } from './copy';
import { openPane, paneTab } from './settings-nav';
import { expect, openDownload, test } from './fixtures';
import { cancelOf, expectName, windowOf } from './window';
import { pick } from './select';

const signedIn: AuthStatusDto = {
  state: 'signedIn',
  channelId: null,
  channelName: '테스트 채널',
  reason: null,
  pending: null,
  offline: null,
  verifiedAt: 1_767_322_800,
  canReconnect: false,
  isAdmin: false,
  delegatedChannels: [],
  delegationsCheckedAt: null,
};

test('설정: 값을 바꾸면 바로 저장하고, 쿠키는 저장 뒤 다시 채우지 않는다', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: t('header.settings') }).click();
  await expect(page.getByRole('heading', { name: t('header.settings'), level: 1 })).toBeVisible();
  await app.axe('설정');

  await pick(page.getByRole('combobox', { name: t('settings.parallel') }), '3');
  await pick(page.getByRole('combobox', { name: t('settings.segments') }), '8');
  await page.getByRole('switch', { name: t('settings.autoResume') }).click();
  await expect.poll(() => app.args('update_settings')).toEqual([
    { patch: { maxParallelDownloads: 3 } },
    { patch: { segmentConcurrency: 8 } },
    { patch: { autoResumeInterrupted: true } },
  ]);

  await openPane(page, 'account');
  // 계정 절의 네이버 로그인 정보 펼침 행(DC-74): 접힌 동안은 쿠키 입력이 DOM에 없다. 가짜 값이다(실제 쿠키 모양이 아니다)
  // 펼침 행은 네이티브 <details>라 머리줄이 <summary>다(role=button이 아니다)
  await expect(page.getByLabel('NID_AUT', { exact: true })).toHaveCount(0);
  await page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
  await app.axe('쿠키 섹션');
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.getByText(t('settings.cookie.bothRequired'))).toBeVisible();
  await page.getByLabel('NID_AUT', { exact: true }).fill('e2e-aut');
  await page.getByLabel('NID_SES', { exact: true }).fill('e2e-ses');
  await page.getByRole('button', { name: t('common.save'), exact: true }).click();
  await expect(page.getByText(t('settings.cookie.saved'), { exact: true })).toBeVisible();
  expect(await app.args('set_naver_cookies')).toEqual([{ nidAut: 'e2e-aut', nidSes: 'e2e-ses' }]);
  // 처음 저장하면 사용도 켜진다
  await expect(page.getByRole('switch', { name: t('settings.cookie.use') })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('NID_AUT', { exact: true })).toHaveValue('');

  // 뒤로 → 홈, 포커스는 눌렀던 [설정]
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('header.settings') })).toBeFocused();
});

test('T06.4: 즉시 저장한 설정 값이 새로고침 뒤에도 남는다', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: t('header.settings') }).click();
  await pick(page.getByRole('combobox', { name: t('settings.parallel') }), '3');
  await page.getByRole('switch', { name: t('settings.autoResume') }).click();
  await expect.poll(() => app.args('update_settings')).toEqual([{ patch: { maxParallelDownloads: 3 } }, { patch: { autoResumeInterrupted: true } }]);
  const parallel = page.getByRole('combobox', { name: t('settings.parallel') });
  const resume = page.getByRole('switch', { name: t('settings.autoResume') });
  // 새로고침 = 콜드 스타트: 가짜 백엔드는 저장한 설정을 이어받는다
  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
  await page.getByRole('button', { name: t('header.settings') }).click();
  await expect(parallel).toHaveText('3');
  await expect(resume).toHaveAttribute('aria-checked', 'true');
});

test('저장됨·꺼짐: 불러오기 오류의 [켜기]는 사용 스위치로 가고, Space로 켜면 저장한다', async ({ app }) => {
  const { page } = app;
  const url = 'https://chzzk.naver.com/video/9200001';
  const error = { code: 'authRequired', message: 'e2e', stage: 'resolve', resumable: false, payload: null } as const;
  await app.open({
    settings: { naverCookiesSaved: true, useNaverCookies: false },
    resolve: { [url]: { error } },
  });
  const input = page.getByLabel(t('url.label'));
  await input.fill(url);
  await input.press('Enter');
  const want = errorCopy(error, { place: 'resolve', cookiesEnabled: false, naverCookiesSaved: true });
  await expect(page.getByRole('alert')).toContainText(want.body);
  await page.getByRole('button', { name: actionLabel('enableCookies'), exact: true }).click();
  const sw = page.getByRole('switch', { name: t('settings.cookie.use') });
  await expect(sw).toBeFocused();
  await app.axe('쿠키 켜기 진입');
  await page.keyboard.press('Space');
  await expect.poll(() => app.args('update_settings')).toContainEqual({ patch: { useNaverCookies: true } });
});

test('예전 설정 알림: 옛 쿠키가 꺼진 채 들어오면 안내 한 줄을 보인다', async ({ app }) => {
  const { page } = app;
  await app.open({ info: { legacyCandidate: { dir: '/e2e/legacy', hasCookies: true, cookiesOff: true } } });
  const notice = page.locator('.legacy-notice');
  await expect(notice.getByText(t('dialog.legacy.cookiesOff.help'))).toBeVisible();
});

test('속도 상한: 두 Select에서 고르면 바이트/초 패치를 보내고, 제한 없음으로 되돌리면 null을 보낸다', async ({ app }) => {
  const { page } = app;
  await app.open({ platform: 'macos' });
  await page.getByRole('button', { name: t('header.settings') }).click();
  const total = page.getByRole('combobox', { name: t('settings.totalRate') });
  const job = page.getByRole('combobox', { name: t('settings.jobRate') });
  await expect(total).toBeVisible();
  await expect(job).toBeVisible();
  await expect(total).toHaveText(t('settings.rateLimit.off'));
  await app.axe('설정 › 속도 상한');

  await pick(total, '5.0MB/s');
  await pick(job, '2.0MB/s');
  await expect(total).toHaveText('5.0MB/s');
  await pick(total, t('settings.rateLimit.off'));
  await expect.poll(() => app.args('update_settings')).toEqual([
    { patch: { totalRateLimit: 5_000_000 } },
    { patch: { jobRateLimit: 2_000_000 } },
    { patch: { totalRateLimit: null } },
  ]);
  await expect(total).toHaveText(t('settings.rateLimit.off'));
  await expect(job).toHaveText('2.0MB/s');
});

test('글자 크기를 바꾸면 바로 적용·저장하고, 다시 열어도 유지한다', async ({ app }) => {
  const { page } = app;
  await app.open();
  const html = page.locator('html');
  await expect(html).not.toHaveAttribute('data-text-scale', /.+/);
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'view');
  const group = page.getByRole('radiogroup', { name: t('settings.textScale') });
  await expect(group.getByRole('radio', { name: t('settings.textScale.default') })).toBeChecked();
  await group.locator('label.choice').filter({ hasText: t('settings.textScale.xLarge') }).click();
  await expect(html).toHaveAttribute('data-text-scale', 'x-large');
  expect(await app.args('update_settings')).toEqual([{ patch: { textScale: 'x-large' } }]);
  await app.axe('아주 크게');

  // 홈으로 돌아가도 유지하고, 기본으로 되돌리면 속성이 빠진다
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(html).toHaveAttribute('data-text-scale', 'x-large');
  await page.getByRole('button', { name: t('header.settings') }).click();
  await group.locator('label.choice').filter({ hasText: t('settings.textScale.default') }).click();
  await expect(html).not.toHaveAttribute('data-text-scale', /.+/);
});

test('저장된 글자 크기는 시작하자마자 적용한다(로그인 전 화면 포함)', async ({ app }) => {
  const { page } = app;
  await app.open({
    settings: { textScale: 'x-large' },
    auth: { state: 'signedOut', channelId: null, channelName: null, reason: null, pending: null, offline: null, verifiedAt: null, canReconnect: false, isAdmin: false, delegatedChannels: [], delegationsCheckedAt: null },
  });
  await expect(page.getByRole('heading', { name: t('auth.signedOut.title') })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-text-scale', 'x-large');
});

for (const os of ['macos', 'windows', 'linux'] as const) test(`${os}: 테마를 고르면 바로 바뀌고, 시스템으로 되돌리면 OS를 따른다`, async ({ app }) => {
  const { page } = app;
  await app.open({ platform: os });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'view');
  const group = page.getByRole('radiogroup', { name: t('settings.theme') });
  await group.locator('label.choice').filter({ hasText: t('settings.theme.dark') }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await bg();
  await group.locator('label.choice').filter({ hasText: t('settings.theme.system') }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  expect(await bg()).not.toBe(dark);
  expect(await app.args('update_settings')).toEqual([{ patch: { theme: 'dark' } }, { patch: { theme: 'system' } }]);
});

for (const os of ['macos', 'windows'] as const) {
  test(`${os}: 테마 행이 있고, 폴더 보기 버튼 글자가 OS 표기다`, async ({ app }) => {
    const { page } = app;
    await app.open({ platform: os });
    await page.getByRole('button', { name: t('header.settings') }).click();
    await expect(page.getByRole('button', { name: revealLabel(os), exact: true })).toBeVisible();
    await app.axe(`설정 ${os}`);
    await openPane(page, 'view');
    await expect(page.getByText(t('settings.textScale'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('settings.theme'), { exact: true })).toBeVisible();
    await app.axe(`설정 디스플레이 ${os}`);
  });
}

test('로그인한 빌드의 설정: 계정 행의 [로그아웃…]은 확인(D4)을 열고, 개인정보 처리방침 링크는 페이지를 연다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'account');
  await expect(page.getByRole('region', { name: t('settings.account') }).getByText(signedIn.channelName!, { exact: true })).toBeVisible();
  await openPane(page, 'about');
  await page.getByRole('link', { name: t('auth.privacy') }).click();
  await expect.poll(() => app.args('open_web_page')).toEqual([{ page: 'privacy' }]);
  await openPane(page, 'account');

  await page.getByRole('main').getByRole('button', { name: t('account.logout') }).click();
  const dialog = page.getByRole('alertdialog', { name: t('dialog.logout.title') });
  await expect(dialog).toBeVisible();
  // 안전한 쪽([로그인 유지])이 오른쪽 끝·첫 포커스다
  await expect(dialog.getByRole('button', { name: t('dialog.logout.keep') })).toBeFocused();
  await dialog.getByRole('button', { name: t('dialog.logout.keep') }).click();
  await expect(dialog).toBeHidden();
  expect(await app.cmds()).not.toContain('auth_logout');
});

test('비활성 창(macOS): 포커스를 잃으면 html[data-window-active="false"], 돌아오면 "true"', async ({ app }) => {
  const { page } = app;
  await app.open({ platform: 'macos' });
  const html = page.locator('html');
  await app.ctl((c) => c.windowFocus(false), null);
  await expect(html).toHaveAttribute('data-window-active', 'false');
  await app.ctl((c) => c.windowFocus(true), null);
  await expect(html).toHaveAttribute('data-window-active', 'true');
});

test('비활성 창 속성은 macOS에만 붙는다', async ({ app }) => {
  const { page } = app;
  await app.open({ platform: 'windows' });
  await app.ctl((c) => c.windowFocus(false), null);
  // 이벤트가 처리될 시간을 한 번 준 뒤에도 속성이 없다
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  await expect(page.locator('html')).not.toHaveAttribute('data-window-active', /.+/);
});

test('닫기 가드: [계속 받기]는 닫지 않고, [닫기]는 quit을 한 번 부른다', async ({ app }) => {
  const { page } = app;
  await app.open();
  await app.ctl((c, p) => c.emit('close-requested', p), { running: 2 });
  const dialog = page.getByRole('alertdialog', { name: t('dialog.close.title') });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(t('dialog.close.body', { n: 2 }));
  await expect(dialog.getByRole('button', { name: t('dialog.cancel.keepRunning') })).toBeFocused();
  await app.axe('닫기 확인');
  await dialog.getByRole('button', { name: t('dialog.cancel.keepRunning') }).click();
  await expect(dialog).toBeHidden();
  expect(await app.cmds()).not.toContain('quit');

  await app.ctl((c, p) => c.emit('close-requested', p), { running: 1 });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: t('dialog.close.confirm'), exact: true }).click();
  await expect.poll(async () => (await app.cmds()).filter((c) => c === 'quit').length).toBe(1);
});

// UI 개편 DC-71(T71.5): 옛 D3 대화상자 → 홈 알림. 모달 0, 홈 ↔ 설정 왕복에도 같은 자리 1개, 답은 다음 실행까지 남는다
const LEGACY = { dir: '/e2e/legacy', hasCookies: false, cookiesOff: false };

test('예전 설정 알림: [나중에]는 가져오지 않고 다시 열어도(새로고침) 없다', async ({ app }) => {
  const { page } = app;
  await app.open({ info: { legacyCandidate: LEGACY } });
  const notice = page.locator('.legacy-notice');
  await expect(notice).toHaveCount(1);
  await expect(page.locator('[aria-modal="true"]')).toHaveCount(0);
  await app.axe('예전 설정 알림');
  await notice.getByRole('button', { name: t('common.later') }).click();
  await expect(notice).toHaveCount(0);
  expect(await app.cmds()).not.toContain('import_legacy');
  expect(await app.cmds()).toContain('answer_legacy');
  // 사라질 때 포커스가 안에 있었으면 주소 칸으로
  await expect(page.getByLabel(t('url.label'))).toBeFocused();
  await page.reload();
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await expect(page.locator('.legacy-notice')).toHaveCount(0);
});

test('예전 설정 알림: 설정 왕복 뒤에도 그대로 → [가져오기] → 사라짐 → 새로고침 뒤 없음, 답 없이 새로고침하면 다시 1개', async ({ app }) => {
  const { page } = app;
  await app.open({ info: { legacyCandidate: LEGACY } });
  const notice = page.locator('.legacy-notice');
  await expect(notice).toHaveCount(1);
  // 나타날 때 제목만 한 번 낭독(글자 요소는 라이브 영역이 아니다)
  const liveText = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')]
        .filter((el, _i, all) => !all.some((o) => o !== el && o.contains(el)))
        .map((el) => el.textContent ?? '')
        .join('\n'),
    );
  await expect.poll(liveText).toContain(t('dialog.legacy.title'));
  const live = await liveText();
  expect(live.split(t('dialog.legacy.title')).length - 1).toBe(1);
  expect(live).not.toContain(t('dialog.legacy.body'));
  // 답 없이 새로고침(= 다시 실행)하면 같은 알림이 다시 1개
  await page.reload();
  await expect(page.locator('.legacy-notice')).toHaveCount(1);
  // 설정에 갔다 돌아와도 그대로
  await page.getByRole('button', { name: t('header.settings') }).click();
  await expect(page.locator('.legacy-notice')).toHaveCount(0);
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(page.locator('.legacy-notice')).toHaveCount(1);
  await page.locator('.legacy-notice').getByRole('button', { name: t('dialog.legacy.import') }).click();
  await expect(page.locator('.legacy-notice')).toHaveCount(0);
  await expect.poll(() => app.args('import_legacy')).toEqual([{ dir: null }]);
  await expect(page.locator('.notice-toast')).toContainText(t('legacy.notFound'));
  await page.reload();
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await expect(page.locator('.legacy-notice')).toHaveCount(0);
});

// M18 리뷰 D4: 홈 알림을 두고 설정에서 폴더를 골라 가져오면 그것이 답이다. 돌아오면 알림이 없고 새로고침 뒤에도 없다
test('예전 설정 알림: 설정에서 폴더를 골라 가져오면 홈으로 돌아와도 알림이 없다', async ({ app }) => {
  const { page } = app;
  await app.open({
    info: { legacyCandidate: LEGACY },
    pickFolder: '/e2e/legacy-picked',
    legacyImport: { hasCookies: false, warnings: [] },
  });
  await expect(page.locator('.legacy-notice')).toHaveCount(1);
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  await page.getByRole('button', { name: t('settings.legacy.pick') }).click();
  await expect(page.locator('.notice-toast')).toContainText(t('legacy.done'));
  await expect.poll(() => app.args('import_legacy')).toEqual([{ dir: '/e2e/legacy-picked' }]);
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await expect(page.locator('.legacy-notice')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await expect(page.locator('.legacy-notice')).toHaveCount(0);
});

test('파일 이름 규칙: 기본 문자열 · 예시 · 저장 때만 오류 · 저장 · 기본값으로 · 다운로드 창의 제안 이름', async ({ app }) => {
  const { page } = app;
  const r = resolved();
  await app.open({ resolve: { [r.url]: r } });
  await page.getByRole('button', { name: t('header.settings') }).click();
  const field = page.getByRole('textbox', { name: t('settings.fileNameTemplate') });
  const save = page.getByRole('button', { name: t('common.save'), exact: true });
  const reset = page.getByRole('button', { name: t('settings.fileNameTemplate.reset') });

  // ① 기본 문자열이 보이고 [저장]·[기본값으로]는 없다
  await expect(field).toHaveValue('{prefix} {channel} - {title}');
  await expect(save).toHaveCount(0);
  await expect(reset).toHaveCount(0);
  await expect(page.getByText(t('settings.fileNameTemplate.preview', { name: '[261018] 채널이름 - 저녁 방송.mp4' }))).toBeVisible();
  await app.axe('파일 이름 규칙');

  // ② 치면 예시가 바뀐다
  await field.fill('{date}_{channel}_{title}');
  await expect(page.getByText(t('settings.fileNameTemplate.preview', { name: '261018_채널이름_저녁 방송.mp4' }))).toBeVisible();

  // ③ 읽을 수 없는 값은 치는 동안 조용하고, [저장]을 누르면 칸 아래 오류가 뜬다
  await field.fill('{foo}');
  await expect(page.getByText(/^예: /)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await save.click();
  await expect(page.getByRole('alert')).toContainText(t('settings.fileNameTemplate.error.unknown', { token: '{foo}' }));
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toBeFocused();
  await app.axe('파일 이름 규칙 오류');
  expect(await app.args('update_settings')).toEqual([]);

  // ④ 올바른 값을 저장하면 [기본값으로]가 나타나고, 누르면 사라진다
  await field.fill('{date}_{channel}_{title}');
  await save.click();
  await expect(reset).toBeVisible();
  await expect(save).toHaveCount(0);
  expect(await app.args('update_settings')).toEqual([{ patch: { fileNameTemplate: '{date}_{channel}_{title}' } }]);

  // ⑤ 저장 뒤 영상을 불러오면 창의 제안 이름이 새 규칙을 따른다
  await page.getByRole('button', { name: t('header.back') }).click();
  await openDownload(app, r.url);
  await expectName(page, '261003_채널이름_금요 노가리 방송 - 신작 게임 해보기.mp4');
  await cancelOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);

  await page.getByRole('button', { name: t('header.settings') }).click();
  await reset.click();
  await expect(field).toHaveValue('{prefix} {channel} - {title}');
  await expect(reset).toHaveCount(0);
  expect((await app.args('update_settings')).at(-1)).toEqual({ patch: { fileNameTemplate: null } });
});

// DC-15·DC-80(T15.4·T80.1): 정보 절 링크는 role=link(href 없음)이고 Enter로 실행한다. 웹뷰 주소는 그대로이고 열기 command는 한 번.
// [오픈소스 라이선스]는 [개인정보 처리방침]과 같은 표시 조건(features.auth)이고 open_web_page(licenses)를 부른다
test('정보 절 링크: Enter·클릭이 열기 command를 한 번씩 부르고 웹뷰 안에서 이동하지 않는다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  const href = page.url();
  const licenses = page.getByRole('link', { name: t('settings.about.licenses') });
  await expect(licenses).toHaveAttribute('tabindex', '0');
  await expect(licenses).not.toHaveAttribute('href');
  await licenses.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => app.args('open_web_page')).toEqual([{ page: 'licenses' }]);
  // Space는 링크를 실행하지 않는다
  await page.keyboard.press('Space');
  await page.getByRole('link', { name: t('settings.about.openLogs') }).click();
  await expect.poll(() => app.args('open_app_folder')).toEqual([{ kind: 'logs' }]);
  expect(await app.args('open_web_page')).toEqual([{ page: 'licenses' }]);
  expect(page.url()).toBe(href);
  await app.axe('설정 정보 절 링크');
});

test('로그인 기능이 없는 빌드에는 처리방침·라이선스 링크가 없고 폴더 링크만 있다', async ({ app }) => {
  const { page } = app;
  await app.open({});
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  await expect(page.getByRole('link', { name: t('common.openConfigFolder') })).toBeVisible();
  await expect(page.getByRole('link', { name: t('auth.privacy') })).toHaveCount(0);
  await expect(page.getByRole('link', { name: t('settings.about.licenses') })).toHaveCount(0);
});

// M2 리뷰 D3: 아주 크게 320에서 정보 절 조작 칸 단추([업데이트 확인]·[문제 보고용 정보 복사])가 카드(그룹 상자) 오른쪽 변 밖으로
// 나가지 않는다. 라벨이 칸보다 길면 단추 안에서 줄을 바꾼다
test('아주 크게 320: 설정 행 조작 칸 단추는 그룹 상자 안에 있다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 640 });
  await app.open({ auth: signedIn });
  await page.evaluate(() => (document.documentElement.dataset.textScale = 'x-large'));
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  const copy = page.getByRole('button', { name: t('action.copyReport') });
  await copy.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() =>
    [...document.querySelectorAll('.settings-section .row-control > .btn')].flatMap((b) => {
      const box = b.closest('.settings-section')!.lastElementChild!.getBoundingClientRect();
      const r = b.getBoundingClientRect();
      return r.right > box.right + 0.5 || r.left < box.left - 0.5 ? [`${b.textContent?.trim()} ${r.left}..${r.right} / ${box.left}..${box.right}`] : [];
    }),
  );
  expect(over).toEqual([]);
  // 그 단추가 이 조건에서 실제로 줄을 바꿨는지(한 줄로 들어가면 시험이 아무것도 보지 않는다)
  const h = (await copy.boundingBox())!.height;
  const one = await copy.evaluate((b) => parseFloat(getComputedStyle(b).lineHeight));
  expect(h).toBeGreaterThan(one * 1.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

// UI 개편 DC-74(T74.2·T74.3): 기본 상태(로그인 기능 꺼짐 disabled)에서도 쿠키 바로가기가 계정 절의 펼침 행으로 간다.
// 펼침 상태는 접근성 트리에 있고(Playwright 1.64에는 toBeExpanded가 없다: Chromium 접근성 트리(CDP)에서 summary 노드
// DisclosureTriangle의 expanded 속성을 직접 읽는다), 펼침 중첩은 2단까지다
test('DC-74: disabled에서 불러오기 오류 [네이버 로그인 정보 넣기…] → 계정 절 펼침 행이 펼쳐지고 첫 입력칸, 왕복하면 접힌다', async ({ app }) => {
  const { page } = app;
  const cdp = await page.context().newCDPSession(page);
  /** 접근성 트리에서 이름이 label로 시작하는 펼침 머리(summary = DisclosureTriangle)의 expanded 값 */
  const axExpanded = async (label: string) => {
    const tree = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: { role?: { value: string }; name?: { value: string }; properties?: { name: string; value: { value: unknown } }[] }[] };
    const n = tree.nodes.find((x) => x.role?.value === 'DisclosureTriangle' && (x.name?.value ?? '').startsWith(label));
    return n ? n.properties?.find((p) => p.name === 'expanded')?.value.value : 'missing';
  };
  const expanded = (label: string, on: boolean) => expect.poll(() => axExpanded(label)).toBe(on);
  const cookie = t('dialog.legacy.item.cookies');
  const url = 'https://chzzk.naver.com/video/9200002';
  const error = { code: 'authRequired', message: 'e2e', stage: 'resolve', resumable: false, payload: null } as const;
  await app.open({ resolve: { [url]: { error } } });
  const input = page.getByLabel(t('url.label'));
  await input.fill(url);
  await input.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: actionLabel('openCookieSettings'), exact: true }).click();
  const account = page.getByRole('heading', { name: t('settings.account'), level: 2 });
  await expect(account).toBeVisible();
  const row = page.locator('details', { has: page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }) });
  await expect(row).toHaveCount(1);
  await expanded(cookie, true);
  await expect(page.getByLabel('NID_AUT', { exact: true })).toBeFocused();
  // 쿠키 행은 계정 그룹의 마지막 행
  // (계정 h2로 aria-labelledby된 그룹의 마지막 자식 = 쿠키 펼침 행)
  expect(await account.evaluate((h) => document.querySelector(`[aria-labelledby="${h.id}"]`)?.lastElementChild === document.querySelector('details:has(> summary .row-label)'))).toBe(true);
  // 안쪽 [값을 찾는 방법]까지 펼쳐도 중첩 2단
  await page.locator('summary', { hasText: t('settings.cookie.howto') }).click();
  await expanded(t('settings.cookie.howto'), true);
  const depth = await page.evaluate(() => Math.max(...[...document.querySelectorAll('[data-settings-root] details')].map((d) => { let n = 0; for (let a: Element | null = d; a; a = a.parentElement) if (a.matches('details')) n++; return n; })));
  expect(depth).toBe(2);
  await app.axe('계정 절 쿠키 펼침 행');
  // 홈으로 갔다가 ⚙로 다시 열면 접힌 채(새로 연 설정)
  await page.getByRole('button', { name: t('header.back') }).click();
  await page.getByRole('button', { name: t('header.settings') }).click();
  await expanded(cookie, false);
  await expect(page.getByLabel('NID_AUT', { exact: true })).toHaveCount(0);
  // 머리를 눌러 펼치고 다시 눌러 접는다(펼침 상태가 접근성 트리에 따라간다)
  await row.locator('> summary').click();
  await expanded(cookie, true);
  await row.locator('> summary').click();
  await expanded(cookie, false);
});

test('개정 17: 720×520에서 [저장]이 두 값을 모두 넣으라고 하면 펼침 행 머리(비활성 스위치의 이유)·스위치·오류·[저장]이 한 화면에 보인다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 520 });
  await app.open();
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'account');
  const row = page.locator('details', { has: page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }) });
  await row.locator('> summary').click();
  await page.getByLabel('NID_AUT', { exact: true }).fill('e2e');
  const save = page.getByRole('button', { name: t('common.save'), exact: true });
  await save.click();
  const err = page.getByText(t('settings.cookie.bothRequired'));
  await expect(err).toBeVisible();
  // 스위치의 설명(aria-describedby) = 머리 상태 글. 그 글과 스위치·오류·포커스([저장])가 모두 화면 안
  const sw = page.getByRole('switch', { name: t('settings.cookie.use') });
  await expect(sw).toBeDisabled();
  const reasonId = await sw.getAttribute('aria-describedby');
  const reason = page.locator(`[id="${reasonId}"]`);
  await expect(reason).toHaveText(t('settings.cookie.notSaved'));
  for (const l of [reason, sw, err, save]) await expect(l).toBeInViewport({ ratio: 1 });
  await expect(save).toBeFocused();
});

// UI 개편 DC-48 T48.5: 1단계 flows/settings.json 1·3단계(고친 파일 이름 규칙·쿠키 칸 → 홈 → 설정)를 다섯 번 왕복해도
// 입력이 남고 [저장]·'저장 안 됨'이 그대로이며 묻는 대화상자가 없다
test('T48.5 저장 안 한 파일 이름 규칙·쿠키 입력은 설정을 떠났다 돌아와도 남고, 묻지 않는다', async ({ app }) => {
  const { page } = app;
  await app.open();
  const settingsBtn = page.getByRole('button', { name: t('header.settings') });
  const template = page.getByRole('textbox', { name: t('settings.fileNameTemplate') });
  const row = page.locator('[data-template-row]');
  await settingsBtn.click();
  await template.fill('{date}_{channel}_{title}');
  await openPane(page, 'account');
  await page.locator('summary', { hasText: t('dialog.legacy.item.cookies') }).click();
  await page.getByLabel('NID_AUT', { exact: true }).fill('합성값');
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: t('header.back') }).click();
    await expect(page.getByLabel(t('url.label'))).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    // 보던 묶음으로 돌아온다
    await settingsBtn.click();
    await expect(page.getByLabel('NID_AUT', { exact: true })).toHaveValue('합성값');
    await openPane(page, 'download');
    await expect(template).toHaveValue('{date}_{channel}_{title}');
    await expect(row.getByRole('button', { name: t('common.save'), exact: true })).toBeVisible();
    await expect(row.getByText(t('settings.unsaved'), { exact: true })).toBeVisible();
    await openPane(page, 'account');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  }
  expect(await app.args('update_settings')).toEqual([]);
  expect(await app.args('set_naver_cookies')).toEqual([]);
});

// UI 개편 DC-87 T87.11: 1366×768에서 받기 그룹 마지막 행(파일 이름 규칙)·마지막 스위치의 저장 실패 Notice 윗변이 뷰포트 안
test('T87.11 받기 그룹 마지막 행의 저장 실패 Notice는 윗변이 뷰포트 안이다(1366×768)', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 1366, height: 768 });
  await app.open();
  await page.getByRole('button', { name: t('header.settings') }).click();
  const fail = { code: 'settings', message: '합성', stage: null, resumable: false, payload: { type: 'path', path: '/합성/settings.json' } };
  await app.ctl((c, e) => c.failNext('update_settings', e), fail as never);
  const template = page.getByRole('textbox', { name: t('settings.fileNameTemplate') });
  await template.fill('{date}_{channel}_{title}');
  await page.locator('[data-template-row]').getByRole('button', { name: t('common.save'), exact: true }).click();
  const notice = page.locator('[data-template-row] [data-save-failed]');
  await expect(notice).toBeVisible();
  const top = async (l: typeof notice) => (await l.boundingBox())!.y;
  await expect.poll(() => top(notice)).toBeGreaterThanOrEqual(0);
  expect(await top(notice)).toBeLessThan(768);
  await expect(template).toHaveValue('{date}_{channel}_{title}');
  await expect(page.locator('[data-banner-kind="settings"]')).toHaveCount(0);
  // 스위치(받기 그룹 마지막 스위치)
  await app.ctl((c, e) => c.failNext('update_settings', e), fail as never);
  await page.getByRole('switch', { name: t('settings.embedMetadata') }).click();
  const swNotice = page.locator('[data-save-row="embedMetadata"] + .save-failed [data-save-failed]');
  await expect(swNotice).toBeVisible();
  await expect(page.locator('[data-save-failed]')).toHaveCount(1);
  const y = await top(swNotice);
  expect(y).toBeGreaterThanOrEqual(0);
  expect(y).toBeLessThan(768);
  await expect(page.getByRole('switch', { name: t('settings.embedMetadata') })).toBeFocused();
});

// ADR-0814: 왼쪽 목록
test('왼쪽 목록: 고른 묶음만 보이고, 화살표로 바뀌며, 홈에 다녀와도 남고 새로고침하면 처음으로 돌아간다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn });
  const shown = () => page.locator('[data-settings-pane]').evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0).map((e) => e.getAttribute('data-settings-pane')));
  await page.getByRole('button', { name: t('header.settings') }).click();
  await expect(paneTab(page, 'download')).toBeFocused();
  expect(await shown()).toEqual(['download']);
  for (const pane of ['notifications', 'view', 'account', 'about'] as const) {
    await page.keyboard.press('ArrowDown');
    await expect(paneTab(page, pane)).toBeFocused();
    expect(await shown()).toEqual([pane]);
    await app.axe(`설정 ${pane}`);
  }
  await page.keyboard.press('ArrowUp');
  expect(await shown()).toEqual(['account']);
  await page.getByRole('button', { name: t('header.back') }).click();
  await page.getByRole('button', { name: t('header.settings') }).click();
  await expect(paneTab(page, 'account')).toBeFocused();
  expect(await shown()).toEqual(['account']);
  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
  await page.getByRole('button', { name: t('header.settings') }).click();
  expect(await shown()).toEqual(['download']);
});

for (const [width, height, textScale] of [[960, 700, 'default'], [720, 520, 'default'], [960, 700, 'x-large'], [720, 520, 'x-large']] as const)
  test(`왼쪽 목록: 첫 이름의 윗선이 상자 윗선과 같고 이름은 한 줄이다(${width}×${height} ${textScale})`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    await app.open({ auth: signedIn, settings: { textScale } });
    await page.getByRole('button', { name: t('header.settings') }).click();
    const top = async (l: Locator) => (await l.boundingBox())!.y;
    const lineHeight = (await paneTab(page, 'notifications').boundingBox())!.height;
    for (const pane of ['download', 'notifications', 'view', 'account', 'about'] as const) {
      await openPane(page, pane);
      const box = page.locator(`[data-settings-pane="${pane}"] .surface-group`).first();
      expect(Math.abs((await top(paneTab(page, 'download'))) - (await top(box)))).toBeLessThanOrEqual(1);
      // 고른 이름은 굵어 가장 넓다: 그때도 꺾이지 않는다
      expect((await paneTab(page, pane).boundingBox())!.height).toBe(lineHeight);
    }
  });

test('왼쪽 목록: 폭 720에서는 좁아지고, 640 이하에서는 목록이 위에 가로로 놓여 내용이 전체 폭을 쓴다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 520 });
  await app.open({ auth: signedIn });
  await page.getByRole('button', { name: t('header.settings') }).click();
  const box = async (l: Locator) => (await l.boundingBox())!;
  const list = page.locator('.settings-nav');
  const group = page.locator('[data-settings-pane="download"] .surface-group').first();
  expect((await box(list)).width).toBe(136);
  await page.setViewportSize({ width: 480, height: 640 });
  const [n, g] = [await box(list), await box(group)];
  expect(n.y + n.height).toBeLessThanOrEqual(g.y);
  expect(g.width).toBeGreaterThan(400);
  expect((await box(paneTab(page, 'notifications'))).y).toBe((await box(paneTab(page, 'download'))).y);
});
