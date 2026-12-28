// 로그인 화면과 AuthGate(worker.md 구현 중 변경 62): 잠긴 동안 로그인 화면만 보이고, 풀리면 홈이 열린다.
import type { AuthStatusDto, ChannelRefDto } from '../src/lib/bindings';
import { channelRow, LOADER_DELAY_MS, SPINNER_STOP_MS, t, TOAST_MS, whenText } from './copy';
import { expect, test } from './fixtures';

/** playwright.config의 timezoneId(Asia/Seoul)와 같은 UTC 오프셋(분) */
const KST_OFFSET_MIN = 540;

const EMPTY = { channelId: null, channelName: null, reason: null, pending: null, offline: null, verifiedAt: null, canReconnect: false, isAdmin: false, delegatedChannels: [] as ChannelRefDto[], delegationsCheckedAt: null } as const;
const auth = (over: Partial<AuthStatusDto> & Pick<AuthStatusDto, 'state'>): AuthStatusDto => ({ ...EMPTY, ...over });
/** `auth.reconnectFailed`는 시도 시각({time})으로 시작한다(C-84-5) */
const RECONNECT_FAILED = new RegExp(`(오전|오후) \\d{1,2}:\\d\\d${t('auth.reconnectFailed').replace('{time}', '').replace(/[.]/g, '\\.')}`);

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

test('로그인하면 브라우저 안내를 보이고(남은 시간 줄 없음, DC-83 83-2), 끝나면 홈으로 간다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'signedOut' }) });
  await page.getByRole('button', { name: t('auth.login') }).click();
  await expect(page.getByText(/[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}/)).toHaveCount(0);
  await expect(page.getByText(t('auth.pending.sameDevice'))).toBeVisible();
  await expect(page.getByText(t('auth.pending.stuck'))).toHaveCount(0);
  await expect(page.locator('.login')).not.toContainText(/남은 시간|\d+:\d\d/);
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
  // 차단은 [다시 시도] 대신 채운 [다른 계정으로 로그인] 하나(DC-84 ①)
  await expect(page.getByRole('button', { name: t('action.retry') })).toHaveCount(0);
  await expect(page.getByRole('button', { name: t('auth.otherAccount') })).toHaveClass(/btn-primary/);
  await app.axe('로그인 거부(차단)');

  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'expired', reason: 'graceExpired' }));
  await expect(page.getByRole('heading', { name: t('auth.graceExpired.title') })).toBeVisible();
  await page.getByRole('button', { name: t('auth.reconnect') }).click();
  expect(await app.cmds()).toContain('auth_retry');
  await expect(page.locator('[data-login-result="reconnect"]')).toContainText(RECONNECT_FAILED);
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
  await expect(page.locator('[data-login-result="reconnect"]')).toContainText(RECONNECT_FAILED);
  expect(await page.evaluate(() => window.__e2e.authEvents)).toEqual(['expired', 'checking', 'expired']);
});

test('브라우저를 다시 열지 못하면 패널 안 결과 줄로 알리고(토스트 아님) 포커스를 로그인 주소 복사로 옮긴다', async ({ app }) => {
  const { page } = app;
  await app.open({
    auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }),
    authOpenFails: true,
  });
  await page.getByRole('button', { name: t('auth.reopen') }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-login-result="reopen"] [role="alert"]')).toHaveText(t('toast.browserOpenFailed'));
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  await expect(page.getByRole('button', { name: t('auth.copyLoginUrl') })).toBeFocused();
  await app.axe('다시 열기 실패');
});

test('대기 90초가 지나면 연결 오류 안내와 [다시 로그인]이 보이고, 누르면 취소 뒤 새로 시작한다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 500 } }) });
  await expect(page.getByText(t('auth.pending.stuck'))).toBeVisible();
  await app.axe('로그인 대기 지연');
  // [다시 로그인]은 90초 안내 Notice의 동작이다(DC-83 83-5)
  await page.locator('[data-login-stuck]').getByRole('button', { name: t('auth.relogin') }).click();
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
  // 오프라인은 툴바 글자가 아니라 오프라인 배너 하나다(UI 개편 DC-04 ①)
  await expect(page.locator('[data-banner-slot]').getByText(t('account.offline', { until: whenText(graceUntil, Date.now(), KST_OFFSET_MIN) }))).toBeVisible();
  // 계정 메뉴(app.md 구현 중 변경 960): 오프라인이면 [다시 연결]이 [로그아웃…] 앞에 있다
  await page.getByRole('button', { name: '테스트 채널' }).click();
  await expect(page.getByRole('menuitem', { name: t('auth.reconnect') })).toBeVisible();
  await page.getByRole('menuitem', { name: t('account.logout') }).click();
  const dialog = page.getByRole('alertdialog', { name: t('dialog.logout.title') });
  await expect(dialog).toBeVisible();
  // 안전한 쪽([로그인 유지])이 오른쪽 끝·첫 포커스다
  await expect(dialog.getByRole('button', { name: t('dialog.logout.keep') })).toBeFocused();
  await app.axe('로그아웃 확인');
  await dialog.getByRole('button', { name: t('dialog.logout.confirm') }).click();
  await expect(page.getByRole('heading', { name: t('auth.signedOut.title') })).toBeVisible();
  expect(await app.cmds()).toContain('auth_logout');
});

test('처음 로그인 화면은 제목·로그인 단추·개인정보 처리방침 링크만 보이고, 링크는 페이지를 연다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'signedOut' }) });
  await expect(page.getByRole('button', { name: t('auth.login') })).toBeVisible();
  await expect(page.locator('.login .panel :is(p, .notice)')).toHaveCount(0);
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
  // 감김을 글꼴과 무관하게 만든다: Linux 글꼴(DejaVu)은 글자 폭이 좁아 320 아주 크게에서도 라벨이 한 줄이라 볼 대상이 없었다
  // (CI 라벨 높이 34.9). 이 시험이 보는 것은 "감겼을 때 아이콘이 마지막 낱말에 붙는가"다
  await link.evaluate((el) => ((el.parentElement as HTMLElement).style.inlineSize = '8em'));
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

// ── UI 개편 M11(DC-83·DC-84) ──

// M11 리뷰 D2: 대기·확인 중 제목에 회전 표시가 붙어도 320(기본·크게·아주 크게)에서 제목이 낱말 가운데에서 끊기지 않고,
// 회전 표시는 마지막 낱말 바로 뒤 같은 줄(홀로 다음 줄에 남지 않음)이며 줄 높이를 키우지 않고 패널 밖으로 나가지 않는다
for (const kind of ['pending', 'checking'] as const)
  for (const scale of ['default', 'large', 'x-large'] as const)
    test(`320 ${scale} ${kind}: 제목은 낱말 사이에서만 감기고 회전 표시는 마지막 낱말 바로 뒤에 있다`, async ({ app }) => {
      const { page } = app;
      await page.setViewportSize({ width: 320, height: 640 });
      await app.open({ auth: kind === 'pending' ? auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 590 } }) : auth({ state: 'checking' }) });
      await page.evaluate((v) => (document.documentElement.dataset.textScale = v), scale);
      await page.evaluate(() => document.fonts.ready);
      // 마크업 모양에 기대지 않는다: 제목 머리 안의 회전 표시(확인 중은 300ms 지연 뒤 나타난다)
      await expect(page.locator('.login .head svg.spinner')).toHaveCount(1);
      const geo = await page.evaluate(() => {
        const h = document.querySelector('#login-title') as HTMLElement;
        // 제목 안 글자를 모두 글자 하나씩 잰다(글자 노드가 여럿이어도). 줄이 바뀌는 자리 앞 글자가 공백이 아니면 낱말 가운데에서 끊긴 것이다
        const chars: { ch: string; rect: DOMRect; node: Text }[] = [];
        const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
        const r = document.createRange();
        for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
          const text = n.textContent ?? '';
          for (let i = 0; i < text.length; i++) {
            if (!text[i].trim() && !chars.length) continue;
            r.setStart(n, i);
            r.setEnd(n, i + 1);
            chars.push({ ch: text[i], rect: r.getBoundingClientRect(), node: n });
          }
        }
        while (chars.length && !chars[chars.length - 1].ch.trim()) chars.pop();
        const all = chars.map((c) => c.ch).join('');
        const midBreaks: string[] = [];
        let lines = 1;
        for (let i = 1; i < chars.length; i++) {
          if (!chars[i].ch.trim() || chars[i].rect.top <= chars[i - 1].rect.top + 1) continue;
          lines += 1;
          if (chars[i - 1].ch.trim()) midBreaks.push(`${all.slice(0, i)} / ${all.slice(i)}`);
        }
        const last = chars[chars.length - 1].rect;
        const el = document.querySelector('.login .head svg.spinner') as SVGElement;
        const sp = el.getBoundingClientRect();
        // 마지막 글자의 잉크 가운데. 글자 상자(줄 상자) 가운데는 주 글꼴의 위·아래 높이로 정해져 글꼴마다 다르다
        // (Linux DejaVu에서 2px 어긋나 보였지만 잉크로는 1.13px 이하). 바탕선 = 마지막 글자 노드 바로 뒤에 넣은 0×0 inline-block의 아래
        const lastChar = chars[chars.length - 1];
        const probe = document.createElement('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
        lastChar.node.after(probe);
        const baseline = probe.getBoundingClientRect().bottom;
        probe.remove();
        const ctx = document.createElement('canvas').getContext('2d')!;
        // font 단축 속성은 비어 있을 수 있다(그러면 캔버스 기본 10px로 잰다): 낱개 속성으로 조립한다
        const hs = getComputedStyle(h);
        ctx.font = `${hs.fontStyle} ${hs.fontWeight} ${hs.fontSize} ${hs.fontFamily}`;
        const m = ctx.measureText(lastChar.ch);
        const inkMid = baseline - (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
        const panel = document.querySelector('.login .panel')!.getBoundingClientRect();
        // 회전 표시의 높이만 0으로 한 제목 높이(폭은 그대로라 줄 감김이 같다): 회전 표시가 줄 높이를 키우지 않아야 한다
        const withSp = h.getBoundingClientRect().height;
        el.style.height = '0px';
        const withoutSp = h.getBoundingClientRect().height;
        el.style.height = '';
        return {
          withSp,
          withoutSp,
          midBreaks,
          lines,
          last: { top: last.top, bottom: last.bottom, right: last.right },
          inkMid,
          fontSize: parseFloat(hs.fontSize),
          sp: { top: sp.top, bottom: sp.bottom, left: sp.left, right: sp.right },
          panel: { left: panel.left, right: panel.right },
        };
      });
      expect(geo.midBreaks).toEqual([]);
      expect(geo.sp.right).toBeLessThanOrEqual(geo.panel.right + 0.5);
      expect(geo.sp.left).toBeGreaterThanOrEqual(geo.panel.left - 0.5);
      // 마지막 글자와 같은 줄(세로로 겹침)이고 그 글자 바로 오른쪽
      expect(geo.sp.top).toBeLessThan(geo.last.bottom);
      expect(geo.sp.bottom).toBeGreaterThan(geo.last.top);
      expect(geo.sp.left).toBeGreaterThanOrEqual(geo.last.right - 1);
      expect(geo.sp.left - geo.last.right).toBeLessThan(16);
      // 세로 가운데가 그 글자의 잉크 가운데와 맞는다(줄 안 원자 인라인이 바탕선에 붙어 내려앉지 않게)
      // 세로 가운데가 그 글자의 잉크 가운데와 맞는다(줄 안 원자 인라인이 바탕선에 붙어 내려앉지 않게).
      // 허용 0.1em(아주 크게 34px에서 3.4px): 비교 대상이 마지막 한 글자의 잉크라 글자 모양을 탄다. 캡처 픽셀 실측(2026-12-25)에서 "중"(받침 ㅇ이
      // 잉크를 아래로 끈다)으로 끝나는 확인 중 아주 크게는 회전 표시가 Windows 2px·Linux 3px 위였고, 다른 글자로 끝나는 제목은 ±1.5px 안이었다.
      // 한 글자에 맞춰 옮기면 다른 제목이 어긋난다. 바탕선에 내려앉는 결함은 글자 높이 절반(≥ 0.35em)이라 여전히 잡힌다
      expect(Math.abs((geo.sp.top + geo.sp.bottom) / 2 - geo.inkMid)).toBeLessThan(geo.fontSize * 0.1);
      expect(Math.abs(geo.withSp - geo.withoutSp)).toBeLessThan(0.5);
      // 대기 아주 크게 320은 실제로 감기는 조건이다(감기지 않으면 시험이 아무것도 보지 않는다)
      if (kind === 'pending' && scale === 'x-large') expect(geo.lines).toBeGreaterThan(1);
    });

test('T83.4: 90초가 지나 stuck 안내가 생겨도 [브라우저 다시 열기] 자리는 그대로이고, 안내 Notice 글자색은 --fg다', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await app.open({ auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }) });
  const reopen = page.getByRole('button', { name: t('auth.reopen') });
  await expect(reopen).toBeVisible();
  const y0 = (await reopen.boundingBox())!.y;
  await expect(page.locator('[data-login-stuck]')).toHaveCount(0);
  await page.clock.runFor(91_000);
  await expect(page.locator('[data-login-stuck]')).toBeVisible();
  expect((await reopen.boundingBox())!.y).toBe(y0);
  const colors = await page.locator('[data-login-stuck] .notice-text').evaluate((el) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--fg)';
    el.appendChild(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return { got: getComputedStyle(el).color, want };
  });
  expect(colors.got).toBe(colors.want);
});

/** 패널 직계 자식 중 그 요소를 품은 것의 차례 */
const panelIndex = (page: import('@playwright/test').Page, sel: string) =>
  page.evaluate((s) => {
    const panel = document.querySelector('.login .panel')!;
    const el = document.querySelector(s);
    return el ? [...panel.children].findIndex((k) => k === el || k.contains(el)) : -1;
  }, sel);

test('T84.8·T27.2: 거부 네 화면의 DOM 순서(제목 → 본문 → 채널 행 → 힌트 → 도움말 링크 → [차단: 조건 문장] → 단추 묶음 → [나머지: 다른 계정 줄]), 채널 행 1', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'denied', channelName: '테스트 채널' }) });
  const screens = [
    { a: auth({ state: 'denied', reason: 'blocked', channelName: '테스트 채널' }), title: 'auth.blocked.title', body: 'auth.blocked.body', hint: null, blocked: true },
    { a: auth({ state: 'denied', channelName: '테스트 채널' }), title: 'auth.denied.title', body: 'auth.denied.body', hint: 'auth.denied.editorHint', blocked: false },
    { a: auth({ state: 'denied', reason: 'dailyLimit', channelName: '테스트 채널' }), title: 'auth.dailyLimit.title', body: 'auth.dailyLimit.body', hint: 'auth.dailyLimit.editorHint', blocked: false },
    { a: auth({ state: 'denied', reason: 'removedFromAllowlist', channelName: '테스트 채널' }), title: 'auth.removed.title', body: 'auth.removed.body', hint: null, blocked: false },
  ] as const;
  for (const sc of screens) {
    await app.ctl((c, s) => c.setAuth(s), sc.a);
    await expect(page.getByRole('heading', { name: t(sc.title) })).toBeVisible();
    await expect(page.getByText(channelRow('테스트 채널')!, { exact: true })).toHaveCount(1);
    const order = await page.evaluate(
      ({ body, row, hint, cond }) => {
        const panel = document.querySelector('.login .panel')!;
        const kids = [...panel.children];
        const at = (pred: (k: Element) => boolean) => kids.findIndex(pred);
        const text = (s: string) => at((k) => k.textContent?.trim() === s);
        return {
          head: at((k) => k.classList.contains('head')),
          body: text(body),
          row: text(row),
          hint: hint ? text(hint) : null,
          cond: text(cond),
          buttons: at((k) => k.classList.contains('buttons')),
          // L2 도움말 링크(UI 개편 DC-27): 네 화면 같은 자리
          help: at((k) => k.hasAttribute('data-login-help')),
          // 다른 계정 줄: 안내 문장 뒤 sm 단추 줄
          other: at((k) => k.classList.contains('link') && !k.hasAttribute('data-login-help') && !!k.querySelector('.btn')),
        };
      },
      { body: t(sc.body), row: channelRow('테스트 채널')!, hint: sc.hint ? t(sc.hint) : null, cond: t('auth.otherAccount.help') },
    );
    const where = sc.title;
    expect(order.head, where).toBe(0);
    expect(order.body, where).toBeGreaterThan(order.head);
    expect(order.row, where).toBeGreaterThan(order.body);
    if (order.hint !== null) expect(order.hint, where).toBeGreaterThan(order.row);
    expect(order.help, where).toBe((order.hint ?? order.row) + 1);
    const before = order.help;
    if (sc.blocked) {
      expect(order.cond, where).toBe(before + 1);
      expect(order.buttons, where).toBe(order.cond + 1);
      expect(order.other, where).toBe(-1);
    } else {
      expect(order.buttons, where).toBe(before + 1);
      // 안내 문장 → 단추 줄이 단추 묶음 뒤
      expect(order.cond, where).toBeGreaterThan(order.buttons);
      expect(order.other, where).toBe(order.cond + 1);
    }
  }
});

test('T84.9: 결과 줄 Notice는 그 단추 묶음 바로 다음·role(열기 alert·다시 연결 status)·폭 ≤ 패널 내용 상자, TOAST_MS×10 뒤에도 남고 상태가 바뀌면 0', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await app.open({
    auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 590 } }),
    authOpenFails: true,
    authHeld: auth({ state: 'expired', reason: 'graceExpired' }),
  });
  const geo = (sel: string) =>
    page.evaluate((s) => {
      const n = document.querySelector(s) as HTMLElement;
      const panel = document.querySelector('.login .panel') as HTMLElement;
      const cs = getComputedStyle(panel);
      const content = panel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      return { w: n.getBoundingClientRect().width, content, prevIsButtons: n.previousElementSibling?.classList.contains('buttons') ?? false, role: n.querySelector('[role]')?.getAttribute('role') };
    }, sel);
  await page.getByRole('button', { name: t('auth.reopen') }).click();
  const reopenSel = '[data-login-result="reopen"]';
  await expect(page.locator(reopenSel)).toBeVisible();
  let g = await geo(reopenSel);
  expect(g.prevIsButtons).toBe(true);
  expect(g.role).toBe('alert');
  expect(g.w).toBeLessThanOrEqual(g.content + 0.5);
  await page.clock.runFor(TOAST_MS * 10);
  await expect(page.locator(reopenSel)).toBeVisible();
  // 상태가 바뀌면(취소 → 유예 끝 화면) 걷힌다
  await page.getByRole('button', { name: t('common.cancel') }).click();
  await expect(page.getByRole('heading', { name: t('auth.graceExpired.title') })).toBeVisible();
  await expect(page.locator(reopenSel)).toHaveCount(0);

  await page.getByRole('button', { name: t('auth.reconnect') }).click();
  const rcSel = '[data-login-result="reconnect"]';
  await expect(page.locator(rcSel)).toContainText(RECONNECT_FAILED);
  g = await geo(rcSel);
  expect(g.prevIsButtons).toBe(true);
  expect(g.role).toBe('status');
  expect(g.w).toBeLessThanOrEqual(g.content + 0.5);
  await page.clock.runFor(TOAST_MS * 10);
  await expect(page.locator(rcSel)).toBeVisible();
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'signedOut' }));
  await expect(page.locator(rcSel)).toHaveCount(0);
});

test('T84.9: stuck과 열기 실패가 함께면 결과 줄 → stuck 순서, 1500ms 뒤 포커스 [로그인 주소 복사]', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 500 } }), authOpenFails: true });
  await expect(page.locator('[data-login-stuck]')).toBeVisible();
  const reopen = page.getByRole('button', { name: t('auth.reopen') });
  await reopen.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-login-result="reopen"]')).toBeVisible();
  expect(await panelIndex(page, '[data-login-stuck]')).toBe((await panelIndex(page, '[data-login-result="reopen"]')) + 1);
  // 결과 줄이 낭독될 틈: 곧바로는 옮기지 않는다
  await expect(reopen).toBeFocused();
  await expect(page.getByRole('button', { name: t('auth.copyLoginUrl') })).toBeFocused({ timeout: 3000 });
});

test('T84.10: 회전 표시는 SPINNER_STOP_MS 안에 멈추고 호가 남는다(대기·확인 중), reduce면 처음부터 정지, 확인이 300ms 안에 끝나면 회전 DOM 0', async ({ app }) => {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await app.open({ auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 590 } }) });
  const sp = page.locator('.login .head svg.spinner');
  await expect(sp).toHaveCount(1);
  const running = () => sp.evaluate((el) => el.getAnimations().filter((a) => a.playState === 'running').length);
  expect(await running()).toBe(1);
  await page.clock.runFor(SPINNER_STOP_MS);
  await expect.poll(running).toBe(0);
  await expect(sp).toHaveCount(1);
  // 확인 중: 300ms 지연 뒤 보이고 SPINNER_STOP_MS 안에 멈춘다
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'checking' }));
  await expect(page.getByRole('heading', { name: t('auth.checking') })).toBeVisible();
  await page.clock.runFor(LOADER_DELAY_MS + 50);
  await expect(sp).toHaveCount(1);
  expect(await running()).toBe(1);
  await page.clock.runFor(SPINNER_STOP_MS);
  await expect.poll(running).toBe(0);
  // 300ms 안에 끝나는 확인: 회전 DOM이 한 번도 생기지 않는다
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'signedOut' }));
  await page.evaluate(() => {
    (window as unknown as { __spins: number }).__spins = 0;
    new MutationObserver(() => {
      if (document.querySelector('.login .head svg.spinner')) (window as unknown as { __spins: number }).__spins += 1;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'checking' }));
  await page.clock.runFor(LOADER_DELAY_MS - 100);
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'signedOut' }));
  await page.clock.runFor(LOADER_DELAY_MS * 2);
  expect(await page.evaluate(() => (window as unknown as { __spins: number }).__spins)).toBe(0);
  // reduce 모션: 처음부터 돌지 않는다
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }));
  await expect(sp).toHaveCount(1);
  expect(await running()).toBe(0);
});

test('T84.11: 고대비에서 제목 ⊗와 결과 줄 Notice 아이콘의 계산 색이 같다', async ({ app }) => {
  const { page } = app;
  await page.emulateMedia({ forcedColors: 'active' });
  await app.open({ auth: auth({ state: 'error', reason: 'network', canReconnect: true }), authHeld: auth({ state: 'error', reason: 'network', canReconnect: true }) });
  await page.getByRole('button', { name: t('auth.reconnect') }).click();
  await expect(page.locator('[data-login-result="reconnect"]')).toContainText(RECONNECT_FAILED);
  const [title, notice] = await page.evaluate(() => [
    getComputedStyle(document.querySelector('.login .title .alert svg')!).color,
    getComputedStyle(document.querySelector('[data-login-result="reconnect"] > svg')!).color,
  ]);
  expect(notice).toBe(title);
});

test('T84.11: 고대비에서 열기 실패 Notice 아이콘 색 = 문제 화면 제목 ⊗ 색', async ({ app }) => {
  const { page } = app;
  await page.emulateMedia({ forcedColors: 'active' });
  await app.open({ auth: auth({ state: 'error', reason: 'server' }), authOpenFails: true });
  await expect(page.locator('.login .title .alert svg')).toBeVisible();
  const title = await page.evaluate(() => getComputedStyle(document.querySelector('.login .title .alert svg')!).color);
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }));
  await page.getByRole('button', { name: t('auth.reopen') }).click();
  await expect(page.locator('[data-login-result="reopen"]')).toBeVisible();
  const notice = await page.evaluate(() => getComputedStyle(document.querySelector('[data-login-result="reopen"] > svg')!).color);
  expect(notice).toBe(title);
});

test('T84.12: 브라우저 쪽 취소는 첫 화면(signedOut)으로, 저장 세션이 있으면 유예 끝 화면으로 간다("로그인을 취소했어요" 화면 없음)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }) });
  await app.ctl((c) => c.browserCancel(), null);
  await expect(page.getByRole('heading', { name: t('auth.signedOut.title') })).toBeVisible();
  await expect(page.getByRole('link', { name: t('auth.privacy') })).toBeVisible();
  await expect(page.getByText('로그인을 취소했어요')).toHaveCount(0);
  // 왕복: 다시 로그인 → 앱 [취소] → 같은 첫 화면
  await page.getByRole('button', { name: t('auth.login') }).click();
  await expect(page.getByRole('heading', { name: t('auth.pending.title') })).toBeVisible();
  await page.getByRole('button', { name: t('common.cancel') }).click();
  await expect(page.getByRole('heading', { name: t('auth.signedOut.title') })).toBeVisible();
  expect(await page.evaluate(() => window.__e2e.authEvents)).not.toContain('cancelled');
});

test('T84.12: 단추 구성 — 두 동작 화면(60일 + 저장 세션)·유예 끝·네트워크 오류', async ({ app }) => {
  const { page } = app;
  const names = async () =>
    page.evaluate(() => [...document.querySelectorAll('.login .panel > .buttons .btn')].map((b) => `${b.textContent?.trim()}:${b.classList.contains('btn-primary') ? 'p' : 's'}`));
  await app.open({ auth: auth({ state: 'expired', reason: 'sessionExpired', canReconnect: true }) });
  await expect(page.getByRole('heading', { name: t('auth.sessionExpired.title') })).toBeVisible();
  expect(await names()).toEqual([`${t('auth.relogin')}:p`, `${t('auth.reconnect')}:s`]);
  await expect(page.getByText(t('auth.reconnect.help'))).toBeVisible();
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'expired', reason: 'graceExpired' }));
  await expect(page.getByRole('heading', { name: t('auth.graceExpired.title') })).toBeVisible();
  expect(await names()).toEqual([`${t('auth.reconnect')}:p`, `${t('auth.relogin')}:s`]);
  await expect(page.getByText(t('auth.reconnect.help'))).toBeVisible();
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'error', reason: 'network' }));
  await expect(page.getByRole('heading', { name: t('auth.network.title') })).toBeVisible();
  expect(await names()).toEqual([`${t('action.retry')}:p`]);
  await expect(page.getByText(t('auth.reconnect.help'))).toHaveCount(0);
  await app.axe('로그인 네트워크 오류');
});

test('로그인 상태가 바뀌어도 패널의 폭과 위쪽 자리가 그대로다(ADR-0901)', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 520 });
  await app.open({ auth: auth({ state: 'signedOut' }) });
  const place = async () => {
    const b = (await page.locator('.login .panel').boundingBox())!;
    return [b.x, b.y, b.width];
  };
  const first = await place();
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 590 } }));
  await expect(page.getByRole('heading', { name: t('auth.pending.title') })).toBeVisible();
  expect(await place()).toEqual(first);
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'denied', channelName: '테스트 채널' }));
  await expect(page.getByRole('heading', { name: t('auth.denied.title') })).toBeVisible();
  expect(await place()).toEqual(first);
});

test('T81.1: 720×520 기본 글자에서 첫 화면 요소가 뷰포트 안, 패널 폭 400·열 안 가운데(±1px), 주 단추 전폭 44', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 520 });
  await app.open({ auth: auth({ state: 'signedOut' }) });
  await page.evaluate(() => document.fonts.ready);
  const targets = [
    page.getByRole('heading', { name: t('auth.signedOut.title') }),
    page.getByRole('button', { name: t('auth.login') }),
    page.getByRole('link', { name: t('auth.privacy') }),
  ];
  for (const el of targets) {
    const b = (await el.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(520);
  }
  expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
  const button = (await targets[1].boundingBox())!;
  expect(button.height).toBeGreaterThanOrEqual(44);
  // 제목·단추·링크의 가운데 선이 같고, 단추는 안쪽 여백 32를 뺀 내용 폭 전체다
  const box = (await page.locator('.login .panel').boundingBox())!;
  expect(Math.abs(button.x + button.width / 2 - (box.x + box.width / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(button.width - (box.width - 66))).toBeLessThanOrEqual(1);
  for (const w of [720, 1366]) {
    await page.setViewportSize({ width: w, height: 768 });
    const g = await page.evaluate(() => {
      const panel = (document.querySelector('.login') as HTMLElement).getBoundingClientRect();
      const col = (document.querySelector('.login')!.parentElement as HTMLElement).getBoundingClientRect();
      const cs = getComputedStyle(document.querySelector('.login')!.parentElement as HTMLElement);
      const left = panel.left - (col.left + parseFloat(cs.paddingLeft));
      const right = col.right - parseFloat(cs.paddingRight) - panel.right;
      return { w: panel.width, left, right };
    });
    expect(g.w).toBe(400);
    expect(Math.abs(g.left - g.right)).toBeLessThanOrEqual(1);
  }
});

// UI 개편 M8b(DF-M11-1): 저장 세션은 있지만 아직 확인하지 않은 채(확인 중에) 로그인을 시작했다가 취소하면 앞 상태인 확인 중으로
// 돌아간다(셸 `cancel_end` 넷째 갈래). 유예 끝 화면으로 가지 않는다. 앱 [취소]와 브라우저 쪽 취소가 같다(DC-84 ⑨)
for (const how of ['app', 'browser'] as const)
  test(`M8b: 확인 중에 시작한 로그인을 ${how === 'app' ? '앱 [취소]' : '브라우저 쪽 취소'}로 그만두면 확인 중 화면이다`, async ({ app }) => {
    const { page } = app;
    await app.open({
      auth: auth({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 590 } }),
      authHeld: auth({ state: 'checking' }),
    });
    if (how === 'app') await page.getByRole('button', { name: t('common.cancel') }).click();
    else await app.ctl((c) => c.browserCancel(), null);
    await expect(page.getByRole('heading', { name: t('auth.checking') })).toBeVisible();
    await expect(page.getByRole('heading', { name: t('auth.graceExpired.title') })).toHaveCount(0);
  });

// M8b 리뷰(전후 캡처 판정): 로그인을 그만둔 뒤에는 로그인 성공 토스트가 없다(patterns.md §13-7 "로그인 직후 한 번").
// 확인 중으로 돌아가 그 확인이 성공해도(셸 driver tick → signedIn), 유예 안 오프라인 기록으로 signedIn(오프라인)이 돼도 로그인이 아니다
test('M8b 리뷰: 로그인을 그만둔 뒤 확인 끝·오프라인 signedIn은 로그인 성공 토스트를 내지 않는다', async ({ app }) => {
  const { page } = app;
  const now = Math.floor(Date.now() / 1000);
  await app.open({ auth: auth({ state: 'pending', pending: { expiresAt: now + 590 } }), authHeld: auth({ state: 'checking' }) });
  await page.getByRole('button', { name: t('common.cancel') }).click();
  await expect(page.getByRole('heading', { name: t('auth.checking') })).toBeVisible();
  await app.ctl((c, s) => c.setAuth(s), auth({ state: 'signedIn', channelName: '테스트 채널', verifiedAt: now }));
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await expect(page.getByRole('button', { name: '테스트 채널' })).toBeVisible();
  await expect(page.locator('.notice-toast').getByText(t('toast.signedIn', { channelName: '테스트 채널' }))).toHaveCount(0);
});

test('M8b 리뷰: 유예 안 오프라인 기록이 있을 때 로그인을 그만두면 signedIn(오프라인)이고 로그인 성공 토스트가 없다', async ({ app }) => {
  const { page } = app;
  const now = Math.floor(Date.now() / 1000);
  const offline = auth({ state: 'signedIn', channelName: '테스트 채널', reason: 'network', verifiedAt: now - 3600, offline: { since: now - 3600, graceUntil: now + 86_400 } });
  await app.open({ auth: auth({ state: 'pending', pending: { expiresAt: now + 590 } }), authHeld: offline });
  await page.getByRole('button', { name: t('common.cancel') }).click();
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await expect(page.locator('header [data-account-button]')).toBeVisible();
  await expect(page.locator('.notice-toast').getByText(t('toast.signedIn', { channelName: '테스트 채널' }))).toHaveCount(0);
});
