// 로그인 화면과 AuthGate(worker.md 구현 중 변경 62): 잠긴 동안 로그인 화면만 보이고, 풀리면 홈이 열린다.
import type { AuthStatusDto, ChannelRefDto } from '../src/lib/bindings';
import { channelRow, t, tRegex, whenText } from './copy';
import { expect, test } from './fixtures';

/** playwright.config의 timezoneId(Asia/Seoul)와 같은 UTC 오프셋(분) */
const KST_OFFSET_MIN = 540;

const EMPTY = { channelId: null, channelName: null, reason: null, pending: null, offline: null, verifiedAt: null, canReconnect: false, isAdmin: false, delegatedChannels: [] as ChannelRefDto[], delegationsCheckedAt: null } as const;
const auth = (over: Partial<AuthStatusDto> & Pick<AuthStatusDto, 'state'>): AuthStatusDto => ({ ...EMPTY, ...over });

test('로그인 전에는 로그인 화면만 보이고 게이트 뒤 command를 부르지 않는다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'signedOut' }) });
  await expect(page.getByRole('heading', { name: t('auth.signedOut.title') })).toBeVisible();
  await expect(page.getByRole('button', { name: t('auth.login') })).toBeVisible();
  await expect(page.getByLabel(t('url.label'))).toHaveCount(0);
  await expect(page.getByRole('button', { name: t('header.settings') })).toHaveCount(0);
  const cmds = await app.cmds();
  for (const gated of ['get_settings', 'clipboard_link', 'import_legacy', 'update_available', 'update_check']) expect(cmds).not.toContain(gated);
  await app.axe('로그인 화면');
});

test('로그인하면 브라우저 안내와 남은 시간을 보이고, 끝나면 홈으로 간다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'signedOut' }) });
  await page.getByRole('button', { name: t('auth.login') }).click();
  await expect(page.getByText(/[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}/)).toHaveCount(0);
  await expect(page.getByText(t('auth.pending.sameDevice'))).toBeVisible();
  await expect(page.getByText(t('auth.pending.stuck'))).toHaveCount(0);
  await expect(page.getByText(tRegex('auth.pending.remaining'))).toContainText(/(10:00|9:\d\d)/);
  await page.getByRole('button', { name: t('auth.copyLoginUrl') }).click();
  // 복사 성공은 단추 라벨 전환이고 토스트는 없다(DC-16 T16.2)
  await expect(page.getByRole('button', { name: t('action.copied') })).toBeVisible();
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  expect(await app.cmds()).toContain('auth_copy_login_url');
  await app.axe('로그인 대기');

  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'signedIn', channelName: '테스트 채널', verifiedAt: 1_767_322_800 }));
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  // 계정 메뉴 트리거는 채널 이름이고, 로그인 성공은 토스트 한 번으로 알린다
  await expect(page.getByRole('button', { name: '테스트 채널' })).toBeVisible();
  await expect(page.locator('.notice-toast').getByText(t('toast.signedIn', { channelName: '테스트 채널' }))).toBeVisible();
  const cmds = await app.cmds();
  expect(cmds.indexOf('get_settings')).toBeGreaterThan(cmds.indexOf('auth_login'));
});

test('거부·유예 만료 화면과 다시 연결', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'denied', channelName: '테스트 채널' }) });
  await expect(page.getByRole('heading', { name: t('auth.denied.title') })).toBeVisible();
  await expect(page.getByText(t('auth.denied.body'))).toBeVisible();
  await expect(page.getByText(channelRow('테스트 채널') ?? '')).toBeVisible();
  await expect(page.getByRole('button', { name: t('action.retry') })).toBeVisible();
  await expect(page.getByText(t('auth.otherAccount.help'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('auth.otherAccount') })).toBeVisible();
  await app.axe('로그인 거부');

  // 거부 이유별 화면(허용목록 자동 허가 명세 §5.1): 하루 상한은 자정 뒤 다시, 차단은 다른 채널이나 관리자에게
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'denied', reason: 'dailyLimit', channelName: '테스트 채널' }));
  await expect(page.getByRole('heading', { name: t('auth.dailyLimit.title') })).toBeVisible();
  await expect(page.getByText(t('auth.dailyLimit.body'))).toBeVisible();
  await expect(page.getByText(t('auth.dailyLimit.editorHint'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('action.retry') })).toBeVisible();
  await app.axe('로그인 거부(하루 상한)');
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'denied', reason: 'blocked', channelName: '테스트 채널' }));
  await expect(page.getByRole('heading', { name: t('auth.blocked.title') })).toBeVisible();
  await expect(page.getByText(t('auth.blocked.body'))).toBeVisible();
  await expect(page.getByText(t('auth.dailyLimit.editorHint'))).toHaveCount(0);
  await app.axe('로그인 거부(차단)');

  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'expired', reason: 'graceExpired' }));
  await expect(page.getByRole('heading', { name: t('auth.graceExpired.title') })).toBeVisible();
  await page.getByRole('button', { name: t('auth.reconnect') }).click();
  expect(await app.cmds()).toContain('auth_retry');
  await expect(page.getByText(t('auth.reconnectFailed'))).toBeVisible();
});

test('저장 세션이 있으면 로그인을 취소해도 유예 만료 화면으로 돌아가고, [다시 연결]은 확인 중을 거친다', async ({ app }) => {
  const { page } = app;
  const grace = auth({ state: 'expired', reason: 'graceExpired' });
  await app.open({
    auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }),
    authHeld: grace,
  });
  await page.getByRole('button', { name: t('common.cancel') }).click();
  await expect(page.getByRole('heading', { name: t('auth.graceExpired.title') })).toBeVisible();
  await page.getByRole('button', { name: t('auth.reconnect') }).click();
  await expect(page.getByText(t('auth.reconnectFailed'))).toBeVisible();
  expect(await page.evaluate(() => window.__e2e.authEvents)).toEqual(['expired', 'checking', 'expired']);
});

test('브라우저를 다시 열지 못하면 알리고 포커스를 로그인 주소 복사로 옮긴다', async ({ app }) => {
  const { page } = app;
  await app.open({
    auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }),
    authOpenFails: true,
  });
  await page.getByRole('button', { name: t('auth.reopen') }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.notice-toast').getByText(t('toast.browserOpenFailed'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('auth.copyLoginUrl') })).toBeFocused();
  await app.axe('다시 열기 실패');
});

test('대기 90초가 지나면 연결 오류 안내와 [다시 로그인]이 보이고, 누르면 취소 뒤 새로 시작한다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 500 } }) });
  await expect(page.getByText(t('auth.pending.stuck'))).toBeVisible();
  await app.axe('로그인 대기 지연');
  await page.getByRole('button', { name: t('auth.relogin') }).click();
  await expect(page.getByText(t('auth.pending.stuck'))).toHaveCount(0);
  const cmds = await app.cmds();
  expect(cmds.lastIndexOf('auth_cancel')).toBeGreaterThanOrEqual(0);
  expect(cmds.lastIndexOf('auth_cancel')).toBeLessThan(cmds.lastIndexOf('auth_login'));
  await expect(page.getByRole('heading', { name: t('auth.pending.title') })).toBeVisible();
});

test('수신기를 열지 못하면 안내와 [다시 로그인]', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'error', reason: 'receiver' }) });
  await expect(page.getByRole('heading', { name: t('auth.receiver.title') })).toBeVisible();
  await expect(page.getByText(t('auth.receiver.body'))).toBeVisible();
  await app.axe('수신기 실패');
  await page.getByRole('button', { name: t('auth.relogin') }).click();
  expect(await app.cmds()).toContain('auth_login');
});

test('오프라인 배지와 로그아웃', async ({ app }) => {
  const { page } = app;
  const graceUntil = 1_767_582_000;
  await app.open({
    auth: auth({
      state: 'signedIn',
      channelName: '테스트 채널',
      verifiedAt: 1_767_322_800,
      offline: { since: 1_767_322_800, graceUntil },
    }),
  });
  await expect(page.getByText(t('account.offline', { until: whenText(graceUntil, Date.now(), KST_OFFSET_MIN) }))).toBeVisible();
  // 계정 단추는 설정 › 계정 절로 간다(DC-03). [다시 연결]·[로그아웃…]은 그 절의 계정 행에 있다
  await page.getByRole('button', { name: '테스트 채널' }).click();
  await expect(page.getByRole('button', { name: t('auth.reconnect') })).toBeVisible();
  await page.getByRole('button', { name: t('account.logout') }).click();
  const dialog = page.getByRole('dialog', { name: t('dialog.logout.title') });
  await expect(dialog).toBeVisible();
  // 안전한 쪽([로그인 유지])이 오른쪽 끝·첫 포커스다
  await expect(dialog.getByRole('button', { name: t('dialog.logout.keep') })).toBeFocused();
  await app.axe('로그아웃 확인');
  await dialog.getByRole('button', { name: t('dialog.logout.confirm') }).click();
  await expect(page.getByRole('heading', { name: t('auth.signedOut.title') })).toBeVisible();
  expect(await app.cmds()).toContain('auth_logout');
});

test('처음 로그인 화면은 비공식 고지·동의 문구·개인정보 처리방침 링크를 보이고, 링크는 페이지를 연다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'signedOut' }) });
  await expect(page.getByText(t('auth.intro'))).toBeVisible();
  await expect(page.getByText(t('notice.short'))).toBeVisible();
  await expect(page.getByText(t('auth.consent'))).toBeVisible();
  await page.getByRole('link', { name: t('auth.privacy') }).click();
  await expect.poll(() => app.args('open_web_page')).toEqual([{ page: 'privacy' }]);
  // 로그인 전이라 게이트 뒤 command는 부르지 않았다
  expect(await app.cmds()).not.toContain('get_settings');
});

// M2 리뷰 D4: 아주 크게 320에서 [개인정보 처리방침]이 감길 때 바깥 아이콘이 홀로 다음 줄로 떨어지지 않는다.
// 아이콘은 마지막 낱말(처리방침)의 마지막 줄 글자와 같은 줄(세로로 겹침)이고 그 글자 바로 오른쪽에 있다
test('아주 크게 320: 감긴 웹 링크의 바깥 아이콘은 마지막 낱말과 같은 줄에 붙는다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 640 });
  await app.open({ auth: auth({ state: 'signedOut' }) });
  await page.evaluate(() => (document.documentElement.dataset.textScale = 'x-large'));
  const link = page.getByRole('link', { name: t('auth.privacy') });
  await link.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const geo = await link.evaluate((el) => {
    // 마크업 모양에 기대지 않는다: 링크 안 마지막 글자 노드의 마지막 줄 상자와 아이콘(svg) 상자를 비교한다
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
    let textNode: Node | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) textNode = n;
    const range = document.createRange();
    range.selectNodeContents(textNode as Node);
    const rects = [...range.getClientRects()];
    const last = rects[rects.length - 1];
    const icon = (el.querySelector('svg') as SVGElement).getBoundingClientRect();
    return { last: { top: last.top, bottom: last.bottom, right: last.right }, icon: { top: icon.top, bottom: icon.bottom, left: icon.left } };
  });
  // 이 조건에서 라벨이 실제로 감기는지(감기지 않으면 시험이 아무것도 보지 않는다)
  const labelHeight = (await link.locator('.text-link-label').boundingBox())!.height;
  expect(labelHeight).toBeGreaterThan((geo.last.bottom - geo.last.top) * 1.5);
  // 아이콘과 마지막 글자 줄이 세로로 겹친다(아이콘만 다음 줄이면 아이콘 위가 글자 줄 아래보다 아래다)
  expect(geo.icon.top).toBeLessThan(geo.last.bottom);
  expect(geo.icon.bottom).toBeGreaterThan(geo.last.top);
  // 아이콘은 그 글자 바로 뒤(오른쪽)에서 시작한다
  expect(geo.icon.left).toBeGreaterThanOrEqual(geo.last.right - 1);
});

// M2 리뷰 D3(같은 종류): 아주 크게 320 로그인 거부 화면의 [다른 계정으로 로그인](secondary sm)이 패널 오른쪽 변 밖으로 나가지 않는다
test('아주 크게 320: 로그인 거부 화면의 단추는 패널 안에 있다', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 640 });
  await app.open({ auth: auth({ state: 'denied', channelName: '테스트 채널' }) });
  await page.evaluate(() => (document.documentElement.dataset.textScale = 'x-large'));
  const other = page.getByRole('button', { name: t('auth.otherAccount') });
  await other.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() => {
    const panel = document.querySelector('section.panel, .login .panel') as HTMLElement;
    const p = panel.getBoundingClientRect();
    return [...panel.querySelectorAll('.btn')].flatMap((b) => {
      const r = b.getBoundingClientRect();
      return r.right > p.right + 0.5 || r.left < p.left - 0.5 ? [`${b.textContent?.trim()} ${r.left}..${r.right} / ${p.left}..${p.right}`] : [];
    });
  });
  expect(over).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
