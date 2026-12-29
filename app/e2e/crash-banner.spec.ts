// B6 비정상 종료 안내(f1 F1-M4): AC-F1-12(기록 주입 → B6 → 복사(가짜 클립보드 == 빌더 출력, 토스트 0, 라벨 2초 복귀) →
// [×] → 새로고침 → B6 없음 / [×] 없이 새로고침 → B6 있음), AC-F1-13(비정상 기록 + interrupted 2 → B1 먼저, B1 닫으면 B6),
// AC-F1-15(B6 장면 axe 0, 720×520에서 동작 줄 넘침 0·대상 크기 통과). D10 선택 뒤 보내기 단추 0과 f2 D10·스위치(AC-F2-16~18)는
// 아래 F2-M4 절이 본다.
// 크래시 기록은 `app_info.crashNotice`로 넣는다(가짜 백엔드는 [×] 확인만 sessionStorage에 남겨 새로고침을 견딘다).
import type { Page } from '@playwright/test';
import type { AppError, AuthStatusDto, CrashNoticeDto } from '../src/lib/bindings';
import { job } from '../src/test/jobFixtures';
import { COPIED_LABEL_MS, errorCopy, t, tRegex } from './copy';
import { openPane } from './settings-nav';
import { expect, test } from './fixtures';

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

const AT = 1_767_322_800;
const PANIC: CrashNoticeDto = {
  crash: { exit: 'panic', panickedAt: AT, location: 'crates/shell/src/app.rs:42' },
  acknowledged: false,
  send: 'pending',
  autoEligible: true,
};

const title = (p: Page) => p.getByText(t('crash.banner.title'), { exact: true });
const banner = (p: Page) => p.locator('.notice-banner');
const close = (p: Page) => banner(p).getByRole('button', { name: t('common.close') });

/** 받은 글을 남기는 가짜 클립보드(새로고침 뒤에도 같은 가짜가 걸린다) */
async function fakeClipboard(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (s: string) => (w.__copied.push(s), Promise.resolve()) },
    });
  });
}

async function reload(page: Page) {
  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
}

test('AC-F1-12: B6 → 복사(빌더 출력·토스트 0·라벨 2초) → [×] 없이 새로고침 → 남음 → [×] → 새로고침 → 없음, 흔적 줄은 남는다', async ({ app }) => {
  const { page } = app;
  await fakeClipboard(page);
  await app.open({ auth: signedIn, info: { crashNotice: PANIC } });
  await expect(title(page)).toBeVisible();
  await expect(banner(page).getByText(t('crash.banner.body.local'))).toBeVisible();
  await app.axe('B6');

  // 복사: 라벨 전환, 토스트 0, 클립보드 = kind: crash 빌더 출력(환경 줄은 가짜 백엔드 INFO, 시각 줄만 누른 시각)
  await banner(page).getByRole('button', { name: t('action.copyReport') }).click();
  await expect(banner(page).getByRole('button', { name: t('action.copied') })).toBeVisible();
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toHaveLength(1);
  const lines = copied[0].split('\n');
  expect(lines.slice(0, -1)).toEqual([
    'kind: crash',
    'app: 0.0.0-e2e (core 0.0.0-e2e)',
    'os: linux ubuntu 22.04 (x86_64)',
    'webview: 2.44.0',
    'exit: panic',
    `panickedAt: ${new Date(AT * 1000).toISOString()}`,
    'location: crates/shell/src/app.rs:42',
  ]);
  expect(lines.at(-1)).toMatch(/^time: \d{4}-\d\d-\d\dT/);
  // 2초 뒤 라벨이 돌아온다. 복사는 확인이 아니라 B6는 남는다
  await expect(banner(page).getByRole('button', { name: t('action.copyReport') })).toBeVisible({ timeout: COPIED_LABEL_MS + 2000 });
  await expect(title(page)).toBeVisible();
  expect(await app.cmds()).not.toContain('acknowledge_crash');

  // [×] 없이 새로고침 → 다시 후보
  await reload(page);
  await expect(title(page)).toBeVisible();

  // [×] → 사라짐 → 새로고침해도 없음
  await close(page).click();
  await expect(title(page)).toHaveCount(0);
  expect(await app.cmds()).toContain('acknowledge_crash');
  await reload(page);
  await expect(page.getByLabel(t('url.label'), { exact: true })).toBeVisible();
  await expect(title(page)).toHaveCount(0);

  // 확인한 뒤에도 설정 › 정보 흔적 줄은 남는다(7일, 확인과 무관)
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  await expect(page.getByText(tRegex('crash.trace'))).toBeVisible();
  await app.axe('정보 절 흔적 줄');
});

test('AC-F1-13: 비정상 기록 + interrupted 2 → B1 먼저, B1 닫으면 B6', async ({ app }) => {
  const { page } = app;
  await app.open({
    auth: signedIn,
    info: { crashNotice: PANIC },
    jobs: [job(1, { status: 'interrupted', title: '하나', partialBytes: 1024 }), job(2, { status: 'interrupted', title: '둘', partialBytes: 1024 })],
  });
  await expect(banner(page).getByText(t('banner.resumable', { n: 2 }), { exact: true })).toBeVisible();
  await expect(title(page)).toHaveCount(0);
  await close(page).click();
  await expect(title(page)).toBeVisible();
  await expect(banner(page).getByText(t('banner.resumable', { n: 2 }), { exact: true })).toHaveCount(0);
  // B1 [×]는 B6 확인이 아니다
  expect(await app.cmds()).not.toContain('acknowledge_crash');
});

for (const textScale of ['default', 'x-large'] as const) {
  test(`AC-F1-15: 720×520 글자 ${textScale}에서 B6 동작 줄 넘침 0·대상 크기 24 이상·제목 한 줄·axe 0`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 720, height: 520 });
    await app.open({ auth: signedIn, info: { crashNotice: PANIC, crashReportAuto: textScale === 'x-large' }, settings: { textScale } });
    await expect(title(page)).toBeVisible();
    const m = await banner(page).evaluate((b) => {
      const box = b.getBoundingClientRect();
      const buttons = [...b.querySelectorAll('button')].map((x) => x.getBoundingClientRect());
      return {
        bannerFits: box.left >= 0 && box.right <= innerWidth + 0.5,
        buttonsInside: buttons.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5),
        minSide: Math.min(...buttons.flatMap((r) => [r.width, r.height])),
        docOver: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        mainOver: (document.querySelector('.main')?.scrollWidth ?? 0) - (document.querySelector('.main')?.clientWidth ?? 0),
        titleLines: (() => {
          const el = b.querySelector('.notice-title') as HTMLElement;
          const r = document.createRange();
          r.selectNodeContents(el);
          return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
        })(),
      };
    });
    expect(m.bannerFits, `${textScale}: 배너가 열 안`).toBe(true);
    expect(m.buttonsInside, `${textScale}: 동작 단추가 배너 안`).toBe(true);
    expect(m.minSide, `${textScale}: 대상 크기`).toBeGreaterThanOrEqual(24);
    expect([m.docOver, m.mainOver], `${textScale}: 가로 넘침 0`).toEqual([0, 0]);
    // C-f1-1: 720×520·글자 아주 크게에서도 제목 1줄
    expect(m.titleLines, `${textScale}: 제목 한 줄`).toBe(1);
    await app.axe(`B6 720×520 ${textScale}`);
  });
}

// ───────── f2 F2-M4: D10 크래시 보고 동의·B6 [관리자에게 보내기…]·설정 › 정보 자동 보내기 스위치 ─────────

const review = (p: Page) => banner(p).getByRole('button', { name: t('crash.review') });
const d10 = (p: Page, auto = false) => p.getByRole('alertdialog', { name: t(auto ? 'crash.consent.titleAuto' : 'crash.consent.title') });
const autoSwitch = (p: Page) => p.getByRole('switch', { name: t('settings.crashReportAuto') });
const CONSENT_KEYS = ['crash.consent.purpose', 'crash.consent.items', 'crash.consent.optional', 'crash.consent.withdraw'] as const;

test('AC-F2-16: 첫 실행·로그인 화면 동의 요소 0', async ({ app }) => {
  const { page } = app;
  // 로그인 화면: 기록이 있어도 B6·D10·스위치 없음(묻지 않는다, DC-F2.4)
  await app.open({ auth: { ...signedIn, state: 'signedOut', channelName: null, verifiedAt: null }, info: { crashNotice: PANIC } });
  await expect(page.getByRole('heading', { name: t('auth.signedOut.title') })).toBeVisible();
  await expect(page.getByText(t('crash.consent.title'))).toHaveCount(0);
  await expect(page.getByText(t('crash.review'))).toHaveCount(0);
  await expect(autoSwitch(page)).toHaveCount(0);
  // 첫 실행(기록 없음): B6·D10 없음, 홈에 동의 요소 0
  await app.open({ auth: signedIn });
  await expect(page.getByLabel(t('url.label'), { exact: true })).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByText(t('crash.review'))).toHaveCount(0);
});

test('AC-F2-16·17·AC-F1-12: 기록 → B6 → D10(alertdialog·설명 한 문단·확인란 해제·네 항목) → [보내지 않기] → B6 남고 보내기 단추 0·받기·로그인 그대로', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, info: { crashNotice: PANIC } });
  await expect(title(page)).toBeVisible();
  // Tab 순서 = 복사 → 보내기 → [×](F1 (1))
  const names = await banner(page).locator('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim()));
  expect(names[1]).toBe(t('crash.review'));
  expect(names).toHaveLength(3);
  await review(page).click();
  const d = d10(page);
  await expect(d).toBeVisible();
  await expect(d.getByRole('button', { name: t('crash.consent.dontSend') })).toBeFocused();
  // describedby = 본문 첫 문단 하나(자손 ul·ol·input·details·a 0, 개정 10: Z2)
  const desc = await d.evaluate((el) => {
    const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    const e = ids.length === 1 ? document.getElementById(ids[0]) : null;
    return { n: ids.length, tag: e?.tagName, text: e?.textContent, bad: e?.querySelectorAll('ul, ol, input, details, a, [role="link"]').length };
  });
  expect(desc).toEqual({ n: 1, tag: 'P', text: t('crash.consent.purpose'), bad: 0 });
  for (const k of CONSENT_KEYS) await expect(d.getByText(t(k), { exact: true })).toBeVisible();
  await expect(d.getByText(tRegex('crash.consent.retention'))).toBeVisible();
  await expect(d.getByRole('checkbox', { name: t('crash.consent.auto') })).not.toBeChecked();
  await app.axe('D10 이번 건');
  // Enter = [보내지 않기]
  await page.keyboard.press('Enter');
  await expect(d).toHaveCount(0);
  expect(await app.args('resolve_crash_report')).toEqual([{ decision: { kind: 'once', send: false, autoFuture: false } }]);
  await expect(title(page)).toBeVisible();
  await expect(review(page)).toHaveCount(0);
  // 연 단추가 사라졌으니 포커스는 B6 복사 단추(사양 보충 S-4)
  await expect(banner(page).getByRole('button', { name: t('action.copyReport') })).toBeFocused();
  // 받기·로그인 그대로: 주소 칸에 쓸 수 있고 로그인 상태가 남는다
  const url = page.getByLabel(t('url.label'), { exact: true });
  await url.fill('https://chzzk.naver.com/video/1');
  await expect(url).toHaveValue('https://chzzk.naver.com/video/1');
  await expect(page.getByRole('heading', { name: t('auth.signedOut.title') })).toHaveCount(0);
  expect(await app.cmds()).not.toContain('logout');
});

test('AC-F2-17: Esc = [보내지 않기](송신 상태 안 보냄, 보내기 단추 0)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, info: { crashNotice: PANIC } });
  await review(page).click();
  await expect(d10(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(d10(page)).toHaveCount(0);
  expect(await app.args('resolve_crash_report')).toEqual([{ decision: { kind: 'once', send: false, autoFuture: false } }]);
  await expect(review(page)).toHaveCount(0);
  await expect(banner(page).getByText(t('crash.banner.body.local'))).toBeVisible();
});

test('D10 [보내기] + 확인란 → 이 건과 앞으로 자동(스위치 켜짐), B6 본문 (나)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, info: { crashNotice: PANIC } });
  await review(page).click();
  const d = d10(page);
  await d.getByText(t('crash.consent.auto'), { exact: true }).click();
  await expect(d.getByRole('checkbox')).toBeChecked();
  await d.getByRole('button', { name: t('crash.consent.send') }).click();
  await expect(d).toHaveCount(0);
  expect(await app.args('resolve_crash_report')).toEqual([{ decision: { kind: 'once', send: true, autoFuture: true } }]);
  await expect(banner(page).getByText(t('crash.banner.body.auto'))).toBeVisible();
  await expect(review(page)).toHaveCount(0);
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'true');
});

for (const textScale of ['default', 'x-large'] as const) {
  // 기본 글자: 네 항목·철회·링크가 스크롤 없이(AC-F2-16). 아주 크게: 대화상자 네 변이 창 안(AC-F2-19, 본문은 상자째 스크롤될 수 있다)
  test(`AC-F2-16·19: 720×520 글자 ${textScale}에서 D10`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 720, height: 520 });
    await app.open({ auth: signedIn, info: { crashNotice: PANIC }, settings: { textScale } });
    await review(page).click();
    const d = d10(page);
    await expect(d).toBeVisible();
    const m = await d.evaluate((el) => {
      const body = el.querySelector('.dialog-body') as HTMLElement;
      const scrollers = [el as HTMLElement, body].map((x) => x.scrollHeight - x.clientHeight);
      const items = [...body.querySelectorAll('p')].map((p) => p.getBoundingClientRect());
      const box = el.getBoundingClientRect();
      return {
        scroll: Math.max(...scrollers),
        inside: items.every((r) => r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5 && r.bottom <= innerHeight),
        boxInView: box.left >= -0.5 && box.top >= -0.5 && box.right <= innerWidth + 0.5 && box.bottom <= innerHeight + 0.5,
        n: items.length,
      };
    });
    expect(m.n).toBe(6);
    expect(m.boxInView, `${textScale}: 대화상자 네 변이 창 안`).toBe(true);
    if (textScale === 'default') {
      expect(m.scroll, '스크롤 없음').toBeLessThanOrEqual(0);
      expect(m.inside, '네 항목·철회·링크가 상자·창 안').toBe(true);
    }
    await app.axe(`D10 720×520 ${textScale}`);
  });
}

test('AC-F2-16: 스위치 켬 → D10 자동 판(확인란 없음) → [보내기] → 켜짐 / 다시 끔 → 토스트 / 켬 → [보내지 않기] → 꺼짐 유지', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  const sw = autoSwitch(page);
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  const d = d10(page, true);
  await expect(d).toBeVisible();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(d.getByRole('checkbox')).toHaveCount(0);
  await app.axe('D10 자동 판');
  await d.getByRole('button', { name: t('crash.consent.send') }).click();
  await expect(d).toHaveCount(0);
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(sw).toBeFocused();
  // 끔 = 곧바로(대화상자 없음) + C-f2-12 토스트
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.locator('.notice-toast').getByText(t('toast.crashReportOff'), { exact: true })).toBeVisible();
  // 다시 켬 → [보내지 않기] → 꺼짐 유지
  await sw.click();
  await d.getByRole('button', { name: t('crash.consent.dontSend') }).click();
  await expect(d).toHaveCount(0);
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  expect(await app.args('resolve_crash_report')).toEqual([{ decision: { kind: 'auto', send: true } }, { decision: { kind: 'off' } }]);
});

const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });

// F2-M4 리뷰 D3·D4: 결정 쓰기·처리방침 링크 실패가 조용히 묻히지 않는다(다른 command 실패와 같은 글). 결정 쓰기는 오류 토스트,
// 대화상자 안 처리방침 링크는 링크 아래 인라인(대화상자 뒤 층의 토스트는 창을 덮는 대화상자에 가려진다, #347)
test('스위치 끔 쓰기 실패 → 오류 토스트·스위치 켜진 채 / D10 처리방침 링크 실패 → 링크 아래 인라인 오류·대화상자 그대로', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, info: { crashReportAuto: true, crashNotice: PANIC } });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  const sw = autoSwitch(page);
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await app.ctl((c, e) => c.failNext('resolve_crash_report', e), appError('io'));
  await sw.click();
  const toast = page.locator('.notice-toast');
  await expect(toast.getByText(errorCopy(appError('io'), { place: 'other' }).title, { exact: true })).toBeVisible();
  await expect(toast.getByText(t('toast.crashReportOff'), { exact: true })).toHaveCount(0);
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  // 다시 끄면 된다(실패는 한 번뿐)
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  // D10 자동 판의 처리방침 링크가 브라우저를 못 열면
  await sw.click();
  const d = d10(page, true);
  await expect(d).toBeVisible();
  await app.ctl((c, e) => c.failNext('open_web_page', e), appError('internal'));
  await d.getByRole('link', { name: t('auth.privacy') }).click();
  await expect(d.getByRole('alert')).toHaveText(errorCopy(appError('internal'), { place: 'other' }).title);
  await expect(toast.getByText(errorCopy(appError('internal'), { place: 'other' }).title, { exact: true })).toHaveCount(0);
  await expect(d).toBeVisible();
});

// #347: 대화상자가 창을 거의 덮는 크기(아주 크게 320×231)에서도 처리방침 링크 실패가 보인다. 오류는 대화상자 안(링크 바로 아래)이라
// 대화상자(--z-dialog) 뒤에 가려지지 않고, 그 자리를 실제로 맨 위에서 그리는 것이 그 오류다(elementFromPoint)
test('#347 아주 크게 320×231: D10 처리방침 링크 실패 → 대화상자 안 인라인 오류가 맨 위에 보이고 토스트 0, 닫아도 토스트로 옮겨 가지 않음', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 231 });
  await app.open({ auth: signedIn, info: { crashNotice: PANIC }, settings: { textScale: 'x-large' } });
  await review(page).click();
  const d = d10(page);
  await expect(d).toBeVisible();
  await app.ctl((c, e) => c.failNext('open_web_page', e), appError('internal'));
  await d.getByRole('link', { name: t('auth.privacy') }).click();
  const err = d.getByRole('alert');
  await expect(err).toHaveText(errorCopy(appError('internal'), { place: 'other' }).title);
  await err.scrollIntoViewIfNeeded();
  await expect(err).toBeInViewport({ ratio: 1 });
  const onTop = await err.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && el.closest('.notice')!.contains(hit);
  });
  expect(onTop).toBe(true);
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  // 대화상자 안이라 inert 밖이고, 포커스는 링크에 남는다(알림은 포커스를 가져가지 않는다)
  await expect(err).not.toHaveAttribute('inert');
  expect(await err.evaluate((el) => el.closest('[inert]') === null)).toBe(true);
  await expect(d.getByRole('link', { name: t('auth.privacy') })).toBeFocused();
  await app.axe('D10 처리방침 링크 실패 인라인 오류');
  // [보내지 않기]로 닫아도 오류가 토스트로 옮겨 가지 않는다(한 사건 한 수단)
  await d.getByRole('button', { name: t('crash.consent.dontSend') }).click();
  await expect(d).toHaveCount(0);
  await expect(page.locator('.notice-toast')).toHaveCount(0);
});

// 셸 crash_send.rs `Body` 필드 순서(= Worker CRASH_BODY_KEYS 집합). 미리 보기 펼침의 키 목록이 이것과 같아야 한다(AC-F2-14)
const BODY_KEYS = ['format', 'appVersion', 'os', 'osVersion', 'arch', 'kind', 'location'];

test("AC-F2-14: D10 '보낼 내용' 펼침(기본 접힘) → 열면 caption·JSON → [보내기](확인란 해제) → 받은 본문 == 미리 보기, B6 본문 E-13", async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, info: { crashNotice: PANIC } });
  await review(page).click();
  const d = d10(page);
  await expect(d).toBeVisible();
  const summary = d.locator('[data-crash-preview] summary');
  await expect(summary).toHaveText(t('crash.preview.title'));
  await expect(d.locator('pre.report-block')).toHaveCount(0);
  // Tab 순서 = 링크 → 확인란 → 펼침 요약 → [보내기]
  await page.keyboard.press('Shift+Tab');
  await expect(d.getByRole('button', { name: t('crash.consent.send') })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(summary).toBeFocused();
  await page.keyboard.press('Enter');
  const block = d.locator('pre.report-block');
  await expect(block).toBeVisible();
  await expect(d.getByText(t('crash.preview.caption'), { exact: true })).toBeVisible();
  const shown = (await block.textContent()) ?? '';
  // 보내기 전에는 아무것도 보내지 않았다(펼침은 읽기만)
  expect(await app.ctl((c) => c.crashSent(), null)).toEqual([]);
  expect(Object.keys(JSON.parse(shown) as object)).toEqual(BODY_KEYS);
  await app.axe('D10 보낼 내용 펼침');
  await d.getByRole('button', { name: t('crash.consent.send') }).click();
  await expect(d).toHaveCount(0);
  expect(await app.args('resolve_crash_report')).toEqual([{ decision: { kind: 'once', send: true, autoFuture: false } }]);
  expect(await app.ctl((c) => c.crashSent(), null)).toEqual([shown]);
  // 보냈고 자동 꺼짐 → 셋째 본문(E-13)
  await expect(banner(page).getByText(t('crash.banner.body.sent'), { exact: true })).toBeVisible();
  await expect(banner(page).getByText(t('crash.banner.body.local'))).toHaveCount(0);
});

test('M-4: 기록 + 자동 켬 → 설정 › 정보 흔적 줄 아래 ‘보내는 내용’ 펼침(기본 접힘) → 열면 caption·같은 본문, 자동 꺼지면 없음', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, info: { crashNotice: { ...PANIC, acknowledged: true }, crashReportAuto: true } });
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  const row = page.locator('[data-crash-auto-preview]');
  const summary = row.locator('summary');
  await expect(summary).toHaveText(t('crash.preview.autoTitle'));
  await expect(row.locator('pre')).toHaveCount(0);
  await summary.click();
  await expect(row.getByText(t('crash.preview.caption'), { exact: true })).toBeVisible();
  const text = (await row.locator('pre.report-block').textContent()) ?? '';
  expect(Object.keys(JSON.parse(text) as object)).toEqual(BODY_KEYS);
  await app.axe('설정 자동 판 미리 보기');
  // 스위치 끔 → 펼침 없음
  await autoSwitch(page).click();
  await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await expect(row).toHaveCount(0);
});

test('AC-F2-18: Worker 없는 빌드는 [관리자에게 보내기…]·스위치·D10 요소 0', async ({ app }) => {
  const { page } = app;
  await app.open({ info: { crashNotice: PANIC } });
  await expect(title(page)).toBeVisible();
  await expect(review(page)).toHaveCount(0);
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  await expect(page.getByRole('heading', { name: t('settings.about.title') })).toBeVisible();
  await expect(autoSwitch(page)).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('이 OS에서 보낼 수 없으면(features.crashReport 거짓, app.md 구현 중 변경 654) 로그인 빌드여도 [관리자에게 보내기…]·스위치·자동 판 펼침·D10 요소 0', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedIn, info: { crashNotice: PANIC, crashReportAuto: true, features: { auth: true, crashReport: false } } });
  await expect(title(page)).toBeVisible();
  await expect(review(page)).toHaveCount(0);
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'about');
  await expect(page.getByRole('heading', { name: t('settings.about.title') })).toBeVisible();
  // 흔적 줄은 그대로(기록은 남는다), 보내기 쪽 요소만 없다
  await expect(page.locator('.crash-trace')).toHaveCount(1);
  await expect(autoSwitch(page)).toHaveCount(0);
  await expect(page.locator('[data-crash-auto-preview]')).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});
