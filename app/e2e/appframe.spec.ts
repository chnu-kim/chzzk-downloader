// 앱 틀(UI 개편 M5): 머리 계정 메뉴(app.md 구현 중 변경 960) · 화면 전환 뒤 포커스(DC-07) · 설정 왕복 복원(DC-06) · 끌어 놓기 덮개(DC-32).
// 기준 ID는 work/app-v2/spec/ui-part2.md §16·ui-part1.md §1. 실제 레이아웃이 필요한 것(포커스·스크롤·rAF)만 여기서 본다.
import type { Page } from '@playwright/test';
import type { AuthStatusDto } from '../src/lib/bindings';
import { resolved } from '../src/test/fixtures';
import { channelVideos } from '../src/test/channelFixtures';
import { err, job, MY_CHANNEL_ID } from '../src/test/jobFixtures';
import { installHook } from '../e2e-verify/ipc-hook';
import { actionLabel, t } from './copy';
import { choose, dialogOf, enabled, field, go, leave, nameArea, nameRow, part, pickQuality, quality, requests, savedAs, setTimes } from './download-window';
import { expect, openDownload, test } from './fixtures';

const base: AuthStatusDto = {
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
const signedOut: AuthStatusDto = { ...base, state: 'signedOut', channelName: null, verifiedAt: null };

const urlInput = (p: Page) => p.getByLabel(t('url.label'), { exact: true });
const accountBtn = (p: Page) => p.locator('header [data-account-button]');
const gear = (p: Page) => p.getByRole('banner').getByRole('button', { name: t('header.settings') });
const settingsH1 = (p: Page) => p.getByRole('heading', { name: t('header.settings'), level: 1 });
/** 설정 뷰 첫 조작 요소(목표 절 없는 진입의 포커스 대상, DC-07 ②) */
/** 설정에 들어왔을 때 초점이 가는 곳: 왼쪽 목록에서 고른 이름(ADR-0814) */
const firstSettingsControl = (p: Page) => p.locator('[data-settings-root]').getByRole('tab', { selected: true });

test('왕복: 홈 → 계정 메뉴 열기·Esc로 닫기(설정으로 가지 않음) → 새로고침 뒤에도 계정 단추(app.md 구현 중 변경 960)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: base });
  const btn = accountBtn(page);
  await expect(btn).toHaveAccessibleName('테스트 채널');
  await expect(btn).toHaveAttribute('aria-haspopup', 'menu');
  await btn.click();
  await expect(page.getByRole('menuitem', { name: t('account.logout') })).toBeVisible();
  await expect(settingsH1(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await expect(btn).toBeFocused();
  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
  await expect(accountBtn(page)).toBeVisible();
  await app.axe('계정 단추 홈');
});

test('설정에서 계정 메뉴: 뷰·설정 루트 노드 그대로, 메뉴가 열린다(app.md 구현 중 변경 960)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: base });
  await gear(page).click();
  await expect(settingsH1(page)).toBeVisible();
  await page.evaluate(() => ((document.querySelector('[data-settings-root]') as HTMLElement & { __mark?: number }).__mark = 1));
  await accountBtn(page).click();
  await expect(page.getByRole('menuitem', { name: t('account.logout') })).toBeVisible();
  await expect(settingsH1(page)).toBeVisible();
  expect(await page.evaluate(() => (document.querySelector('[data-settings-root]') as HTMLElement & { __mark?: number }).__mark)).toBe(1);
});

test('툴바 끝 칸 = [내 파일, 계정 단추, ⚙], 로그인 화면은 비고, 로그인 없는 빌드는 계정 단추만 없다(T03.7)', async ({ app }) => {
  const { page } = app;
  const endControls = () =>
    page.evaluate(() => [...document.querySelectorAll('header .toolbar-end button')].map((b) => (b.hasAttribute('data-account-button') ? 'account' : b.getAttribute('aria-label') ?? b.textContent?.trim())));
  await app.open({ auth: base });
  await expect(accountBtn(page)).toBeVisible();
  expect(await endControls()).toEqual([t('files.title'), 'account', t('header.settings')]);
  await app.ctl((c, s) => c.setAuth(s), signedOut);
  await expect(page.locator('[data-login-primary]')).toBeVisible();
  expect(await endControls()).toEqual([]);
});

test('로그인 없는 빌드(disabled)의 툴바 끝 칸은 [내 파일, ⚙](T03.7)', async ({ app }) => {
  const { page } = app;
  await app.open();
  await expect(gear(page)).toBeVisible();
  const end = page.locator('header .toolbar-end button');
  await expect(end).toHaveCount(2);
  await expect(end.first()).toHaveAccessibleName(t('files.title'));
});

test('계정 메뉴: 오프라인이면 [다시 연결]이 [로그아웃…] 앞, [로그아웃…]은 확인 대화상자를 연다(app.md 구현 중 변경 960)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: { ...base, offline: { since: 1_767_322_800, graceUntil: 1_767_582_000 } } });
  await accountBtn(page).click();
  const items = page.getByRole('menuitem');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toHaveAccessibleName(t('auth.reconnect'));
  await expect(items.nth(1)).toHaveAccessibleName(t('account.logout'));
  await items.nth(1).click();
  await expect(page.getByRole('alertdialog', { name: t('dialog.logout.title') })).toBeVisible();
});

test('목표 절 없는 설정 진입(⚙ 클릭·⚙ Enter·Mod+,·macOS 설정…) → 첫 tick에 설정 첫 조작 요소(T07.1)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: base });
  // 목표 절 없이 들어갔다 나오면 들어간 단추로 돌아온다
  const back = async () => {
    await page.keyboard.press('Escape');
    await expect(gear(page)).toBeFocused();
  };
  await gear(page).click();
  await expect(firstSettingsControl(page)).toBeFocused();
  await back();
  await gear(page).focus();
  await page.keyboard.press('Enter');
  await expect(firstSettingsControl(page)).toBeFocused();
  await back();
  await page.keyboard.press('Control+Comma');
  await expect(firstSettingsControl(page)).toBeFocused();
  await back();
  await app.ctl((c) => c.emit('menu-settings', null), null);
  await expect(firstSettingsControl(page)).toBeFocused();
});

test('설정을 아직 못 읽었어도 초점은 고른 묶음 이름에 있고, 읽은 뒤 2초 동안 옮기지 않는다(T07.1)', async ({ app }) => {
  const { page } = app;
  await installHook(page, { hold: ['get_settings'] });
  await app.open({ auth: base });
  await gear(page).click();
  await expect(firstSettingsControl(page)).toBeFocused();
  await page.evaluate(() => (window as unknown as { __cap: { release(x: string): void } }).__cap.release('get_settings'));
  await expect(page.locator('[data-settings-root]').getByRole('button', { name: t('folder.change') })).toBeEnabled();
  const seen = await page.evaluate(
    () =>
      new Promise<string[]>((done) => {
        const out = new Set<string>();
        const t0 = performance.now();
        const step = () => {
          const a = document.activeElement;
          out.add(a?.getAttribute('role') ?? a?.tagName ?? 'none');
          if (performance.now() - t0 < 2000) requestAnimationFrame(step);
          else done([...out]);
        };
        requestAnimationFrame(step);
      }),
  );
  expect(seen).toEqual(['tab']);
});

test('목표 절 진입: …에 관하여 → 정보 절 h2, 쿠키가 필요한 실패 → 쿠키 절. 둘 다 [변경…]으로 가지 않는다(T07.2)', async ({ app }) => {
  const { page } = app;
  const url = 'https://chzzk.naver.com/video/1234567';
  await app.open({ auth: base, resolve: { [url]: { error: err('authRequired', { stage: 'resolve' }) } } });
  await app.ctl((c) => c.emit('menu-about', null), null);
  await expect(page.getByRole('heading', { name: t('settings.about.title'), level: 2 })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(urlInput(page)).toBeFocused();

  await urlInput(page).fill(url);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: actionLabel('openCookieSettings') }).click();
  await expect(settingsH1(page)).toBeVisible();
  await expect(firstSettingsControl(page)).not.toBeFocused();
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-settings-root]') && document.activeElement?.tagName === 'INPUT')).toBe(true);
  await page.keyboard.press('Escape');

});

test('Esc·[←] → [설정], 내 파일에서 Esc → [내 파일], 잠김 → 로그인 첫 화면 주 단추, 잠김 풀림 → 주소 칸(T07.3)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: base });
  await expect(urlInput(page)).toBeFocused();
  await gear(page).click();
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(gear(page)).toBeFocused();
  await gear(page).click();
  await page.keyboard.press('Escape');
  await expect(gear(page)).toBeFocused();
  const filesBtn = page.getByRole('banner').getByRole('button', { name: t('files.title') });
  await filesBtn.click();
  await expect(filesBtn).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(filesBtn).not.toHaveAttribute('aria-current');
  await expect(filesBtn).toBeFocused();
  await app.ctl((c, s) => c.setAuth(s), signedOut);
  await expect(page.locator('[data-login-primary]')).toBeFocused();
  await app.ctl((c, s) => c.setAuth(s), base);
  await expect(urlInput(page)).toBeFocused();
});

test('잠긴 채 시작하면 로그인 첫 화면의 주 단추에 포커스(T07.3 ③)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: signedOut });
  await expect(page.locator('[data-login-primary]')).toBeFocused();
});

/** 동작 동안 rAF마다 activeElement가 body였던 프레임 수 */
async function bodyFrames(page: Page, act: () => Promise<void>, ms = 1500): Promise<number> {
  await page.evaluate(() => {
    const w = window as unknown as { __bodyFrames: number; __stopFrames: boolean };
    w.__bodyFrames = 0;
    w.__stopFrames = false;
    const step = () => {
      if (document.activeElement === document.body || !document.activeElement) w.__bodyFrames++;
      if (!w.__stopFrames) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  await act();
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const w = window as unknown as { __bodyFrames: number; __stopFrames: boolean };
    w.__stopFrames = true;
    return w.__bodyFrames;
  });
}

test('B1 [모두 이어받기] 키보드 실행 — 모두 성공: 배너가 사라지며 포커스는 body를 거치지 않고 주소 칸(T07.4)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: base, jobs: [job(1, { status: 'interrupted', title: '하나', partialBytes: 1024 }), job(2, { status: 'interrupted', title: '둘', partialBytes: 1024 })] });
  const btn = page.getByRole('button', { name: t('banner.resumeAll') });
  await btn.focus();
  const frames = await bodyFrames(page, () => page.keyboard.press('Enter'));
  await expect(btn).toHaveCount(0);
  expect(frames).toBe(0);
  await expect(urlInput(page)).toBeFocused();
});

test('B1 [모두 이어받기] — 하나 실패로 배너가 남으면 단추 그대로, 포커스가 배너 밖이었으면 그대로(T07.4)', async ({ app }) => {
  const { page } = app;
  await installHook(page, { fail: { resume_job: { ...err('network'), times: 1 } } });
  await app.open({ auth: base, jobs: [job(1, { status: 'interrupted', title: '하나', partialBytes: 1024 }), job(2, { status: 'interrupted', title: '둘', partialBytes: 1024 })] });
  const btn = page.getByRole('button', { name: t('banner.resumeAll') });
  await btn.focus();
  const frames = await bodyFrames(page, () => page.keyboard.press('Enter'));
  expect(frames).toBe(0);
  // 하나가 남으면 같은 단추 노드가 [이어받기]가 된다(UI 개편 DC-33 ②: 누르는 동안은 라벨 그대로, 끝난 뒤 n = 1)
  await expect(page.locator('[data-banner-slot]').getByRole('button', { name: t('action.resume') })).toBeFocused();
});

test('배너 밖에 포커스가 있었으면 배너가 사라져도 포커스를 옮기지 않는다: 주소 칸 · 배너에서 빈 곳 클릭(body)(T07.4 후반, DC-07 ⑤(c))', async ({ app }) => {
  const { page } = app;
  const interrupted = () => [job(1, { status: 'interrupted', title: '하나', partialBytes: 1024 })];
  // 이어받을 영상이 하나면 B1 단추는 행 단추와 같은 [이어받기](UI 개편 DC-33 ②): 배너 안으로 좁힌다
  const btn = page.locator('[data-banner-slot]').getByRole('button', { name: t('action.resume') });
  // 행에서 이어받기처럼 배너 밖의 경로로 배너를 없앤다(중단 작업이 다시 받는 중이 된다)
  const dropBanner = async () => {
    await app.ctl((c) => c.progress(1, 2048, 4096), null);
    await expect(btn).toHaveCount(0);
  };
  // ① 포커스가 주소 칸
  await app.open({ auth: base, jobs: interrupted() });
  await urlInput(page).focus();
  await dropBanner();
  await expect(urlInput(page)).toBeFocused();
  // ② 배너 단추에 있다가 빈 곳을 눌러 body로 빠졌으면, 배너가 사라져도 body 그대로(주소 칸으로 끌려가지 않는다)
  await app.open({ auth: base, jobs: interrupted() });
  await btn.focus();
  const box = (await page.locator('main').boundingBox())!;
  await page.mouse.click(box.x + box.width - 4, box.y + box.height - 4);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await dropBanner();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('툴바 계정 단추에 포커스가 있어도 뷰 진입 포커스가 돈다: 설정 Esc → [설정], 홈 Mod+, → 첫 조작 요소(T07.1·T07.3)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: base });
  await gear(page).click();
  await expect(firstSettingsControl(page)).toBeFocused();
  await accountBtn(page).focus();
  await page.keyboard.press('Escape');
  await expect(gear(page)).toBeFocused();
  await accountBtn(page).focus();
  await page.keyboard.press('Control+Comma');
  await expect(firstSettingsControl(page)).toBeFocused();
});

test(':focus-visible 링을 끄는 규칙은 [data-focus-container]에만 있다(T07.6)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: base });
  const offenders = await page.evaluate(() => {
    const out: string[] = [];
    const walk = (rules: CSSRuleList) => {
      for (const r of rules) {
        if ('cssRules' in r && (r as CSSGroupingRule).cssRules && !(r instanceof CSSStyleRule)) walk((r as CSSGroupingRule).cssRules);
        if (!(r instanceof CSSStyleRule) || !r.selectorText.includes(':focus-visible')) continue;
        const off = /^(none|0|0px)\b/.test(r.style.outline) || r.style.outlineStyle === 'none' || r.style.outlineWidth === '0px';
        if (off && r.selectorText.split(',').some((s) => !s.includes('[data-focus-container]'))) out.push(r.selectorText);
      }
    };
    for (const s of document.styleSheets) walk(s.cssRules);
    return out;
  });
  expect(offenders).toEqual([]);
});

test('설정 왕복: 홈 스크롤 복원, ⚙ 다시 열면 맨 위, 설정의 ⚙는 무동작, history 늘지 않음(T06.1·T06.2·T06.5·T07.9)', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => {
    const w = window as unknown as { __hist: number };
    w.__hist = 0;
    for (const k of ['pushState', 'replaceState'] as const) {
      const orig = history[k].bind(history);
      history[k] = (...a: Parameters<History['pushState']>) => {
        w.__hist++;
        return orig(...a);
      };
    }
  });
  await app.open({ auth: { ...base, channelId: MY_CHANNEL_ID }, channels: { [MY_CHANNEL_ID]: { videos: channelVideos(Array.from({ length: 30 }, (_, i) => i + 1)) } } });
  await expect(page.getByRole('article')).toHaveCount(30);
  const len0 = await page.evaluate(() => history.length);
  const main = page.locator('main.main');
  await main.evaluate((m) => (m.scrollTop = 400));
  const top0 = await main.evaluate((m) => m.scrollTop);
  expect(top0).toBeGreaterThan(100);
  await gear(page).click();
  await expect(firstSettingsControl(page)).toBeFocused();
  expect(await main.evaluate((m) => m.scrollTop)).toBe(0);
  // 설정의 ⚙: 뷰·스크롤·포커스 그대로
  await main.evaluate((m) => (m.scrollTop = 120));
  await gear(page).focus();
  const before = await main.evaluate((m) => m.scrollTop);
  await gear(page).click();
  await expect(gear(page)).toBeFocused();
  await expect(settingsH1(page)).toBeVisible();
  expect(await main.evaluate((m) => m.scrollTop)).toBe(before);
  await page.getByRole('button', { name: t('header.back') }).click();
  // 들어온 단추로 돌아온다
  await expect(gear(page)).toBeFocused();
  expect(Math.abs((await main.evaluate((m) => m.scrollTop)) - top0)).toBeLessThanOrEqual(1);
  // 다시 ⚙: 맨 위
  await gear(page).click();
  expect(await main.evaluate((m) => m.scrollTop)).toBe(0);
  expect(await page.evaluate(() => history.length)).toBe(len0);
  expect(await page.evaluate(() => (window as unknown as { __hist: number }).__hist)).toBe(0);
});

test('설정 왕복: 다운로드 창에서 고친 구간·화질·파일 이름이 그대로이고 [구간 다운로드]가 그 값으로 넣는다(DC-06 "카드 상태 유지", MV1 ux-1)', async ({ app }) => {
  const { page } = app;
  const r = resolved();
  await app.open({ auth: base, resolve: { [r.url]: r } });
  await openDownload(app, r.url);
  // 구간 0:10:00~0:20:00을 적고, 화질은 둘째(720p), 파일 이름을 고친다
  await choose(app, 'range');
  await setTimes(app, '0:10:00', '0:20:00');
  await pickQuality(app, '720p');
  await nameRow(app).click();
  await nameArea(app).fill('고친 이름');
  await nameArea(app).press('Enter');
  await savedAs(app, '고친 이름 (0.10.00~0.20.00).mp4');
  // 창을 닫고 설정에 갔다가 [←]로 돌아온다(홈이 언마운트됐다 다시 붙는다)
  await leave(app).click();
  await expect(dialogOf(app)).toHaveCount(0);
  await gear(page).click();
  await expect(settingsH1(page)).toBeVisible();
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(gear(page)).toBeFocused();
  await openDownload(app, r.url);
  await expect(part(app, 'range')).toBeChecked();
  await expect(field(app, 'start')).toHaveValue('0:10:00');
  await expect(field(app, 'end')).toHaveValue('0:20:00');
  await expect(quality(app)).toContainText('720p');
  await savedAs(app, '고친 이름 (0.10.00~0.20.00).mp4');
  await enabled(app);
  await go(app).click();
  await expect.poll(async () => (await requests(app)).length).toBe(1);
  const [req] = await requests(app);
  expect(req.range).toEqual({ startMs: 600000, endMs: 1200000 });
  expect(req.qualityId).toBe('q720');
  expect(req.fileName).toBe('고친 이름 (0.10.00~0.20.00)');
});

/** 창에 글 끌기 이벤트를 보낸다(대상 요소 위) */
async function drag(page: Page, type: 'dragenter' | 'dragleave' | 'drop' | 'dragover', selector = 'body') {
  await page.evaluate(
    ([type, selector]) => {
      const w = window as unknown as { __dt?: DataTransfer };
      w.__dt ??= (() => {
        const dt = new DataTransfer();
        dt.setData('text/uri-list', 'https://chzzk.naver.com/video/1234567');
        dt.setData('text/plain', 'https://chzzk.naver.com/video/1234567');
        return dt;
      })();
      document.querySelector(selector)!.dispatchEvent(new DragEvent(type, { dataTransfer: w.__dt, bubbles: true, cancelable: true }));
    },
    [type, selector] as const,
  );
}

for (const where of ['header.toolbar', 'main.main'] as const) {
  test(`끌어 놓기: ${where === 'main.main' ? '본문' : '툴바'} 위에 놓아도 받는다(T32.8)`, async ({ app }) => {
    const { page } = app;
    await app.open({ auth: base });
    await drag(page, 'dragenter', where);
    await drag(page, 'dragover', where);
    await expect(page.getByText(t('url.dropHere'))).toBeVisible();
    await drag(page, 'drop', where);
    await expect.poll(async () => (await app.cmds()).includes('resolve')).toBe(true);
    await expect(page.locator('.drop-overlay')).toHaveCount(0);
  });
}

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`덮개 전환: 불투명도만 100ms로 들고 나며, 놓으면 다음 프레임에 없다, 자식 20번 넘나들어도 깜빡임 0(T32.9·T32.10, ${motion})`, async ({ app }) => {
    const { page } = app;
    await page.emulateMedia({ reducedMotion: motion });
    await app.open({ auth: base });
    // rAF마다 덮개 불투명도를 적는다(없으면 -1)
    await page.evaluate(() => {
      const w = window as unknown as { __op: { t: number; o: number }[]; __ev: { t: number; type: string }[] };
      w.__op = [];
      // 화면이 끌기 이벤트를 받은 때. 시험 도구가 오가는 시간은 전환 시간에 넣지 않는다
      w.__ev = [];
      for (const type of ['dragenter', 'dragleave']) window.addEventListener(type, () => w.__ev.push({ t: performance.now(), type }), true);
      const step = () => {
        const el = document.querySelector('.drop-overlay');
        w.__op.push({ t: performance.now(), o: el ? Number(getComputedStyle(el).opacity) : -1 });
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    const mark = () => page.evaluate(() => performance.now());
    const t0 = await mark();
    await drag(page, 'dragenter');
    await page.waitForTimeout(300);
    const style = await page.locator('.drop-overlay').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { prop: cs.transitionProperty, transform: cs.transform, dur: cs.transitionDuration, labelTransform: getComputedStyle(el.querySelector('.drop-label')!).transform };
    });
    expect(style).toEqual({ prop: 'opacity', transform: 'none', dur: '0.1s', labelTransform: 'none' });
    // 자식 20번 넘나들기: 들어갈 때 enter, 나올 때 leave(깊이 계수로 덮개 유지)
    const t1 = await mark();
    for (let i = 0; i < 20; i++) {
      await drag(page, 'dragenter', 'main.main');
      await drag(page, 'dragleave', 'main.main');
    }
    await page.waitForTimeout(150);
    const t2 = await mark();
    await drag(page, 'dragleave');
    await page.waitForTimeout(300);
    const t3 = await mark();
    await drag(page, 'dragenter');
    await page.waitForTimeout(200);
    await drag(page, 'drop');
    const t4 = await mark();
    await page.waitForTimeout(100);
    const op = await page.evaluate(() => (window as unknown as { __op: { t: number; o: number }[] }).__op);
    const ev = await page.evaluate(() => (window as unknown as { __ev: { t: number; type: string }[] }).__ev);
    const after = (t: number, type: string) => ev.find((x) => x.t >= t && x.type === type)!.t;
    // 전환은 프레임에 맞춰 시작하고 끝난다. 바쁜 기계에서는 프레임이 늦게 오므로 그 구간에서 가장 벌어진 프레임 사이를 더한다
    const slack = (from: number, to: number) => {
      const ts = op.filter((x) => x.t >= from - 50 && x.t <= to).map((x) => x.t);
      return 2 * Math.max(1000 / 60, ...ts.slice(1).map((t, i) => t - ts[i])) + 2;
    };
    const entered = after(t0, 'dragenter');
    const firstFull = op.find((x) => x.t > entered && x.o === 1);
    expect(firstFull!.t - entered).toBeLessThanOrEqual(100 + slack(entered, firstFull!.t));
    // 넘나드는 동안 보임 변화 0
    expect(op.filter((x) => x.t > t1 && x.t < t2).every((x) => x.o === 1)).toBe(true);
    const left = after(t2, 'dragleave');
    const gone = op.find((x) => x.t > left && x.o <= 0);
    expect(gone!.t - left).toBeLessThanOrEqual(100 + slack(left, gone!.t));
    expect(op.filter((x) => x.t > t3 && x.t < t4).some((x) => x.o > 0)).toBe(true);
    // 놓은 다음 프레임부터 덮개 없음
    expect(op.filter((x) => x.t > t4 + slack(t4, t4 + 100)).every((x) => x.o === -1)).toBe(true);
  });
}

test('설정 › 정보 절 머리 행: 720×520에서 마크·이름·동작 단추가 한 줄(DC-01 "720×520: 같음", M5 리뷰 3)', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 720, height: 520 });
  await app.open({ auth: base });
  await app.ctl((c) => c.emit('menu-about', null), null);
  await expect(page.getByRole('heading', { name: t('settings.about.title'), level: 2 })).toBeFocused();
  const mark = (await page.locator('[data-app-mark="about"]').boundingBox())!;
  for (const name of [t('settings.about.checkUpdate'), t('action.copyReport')]) {
    const b = (await page.locator('[data-settings-root]').getByRole('button', { name, exact: true }).boundingBox())!;
    // 단추가 마크 오른쪽, 마크와 같은 줄(세로 가운데가 마크 높이 안)
    expect(b.x).toBeGreaterThan(mark.x + mark.width);
    expect(b.y + b.height / 2).toBeGreaterThan(mark.y);
    expect(b.y + b.height / 2).toBeLessThan(mark.y + mark.height);
  }
});

test('위 막대: 마크는 없고 앱 이름은 읽어 주기만 하며, 주소 칸은 창 가운데다(app.md 구현 중 변경 997)', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: base });
  await expect(accountBtn(page)).toBeVisible();
  await expect(page.locator('header.toolbar [data-app-mark]')).toHaveCount(0);
  for (const width of [900, 960, 1366, 1920]) {
    await page.setViewportSize({ width, height: 700 });
    const at = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const url = box('.topbar-url');
      return { off: Math.abs((url.left + url.right) / 2 - innerWidth / 2), gap: box('.toolbar-end').left - url.right, over: document.documentElement.scrollWidth - innerWidth };
    });
    expect(at.off, `${width}: 가운데서 벗어난 거리`).toBeLessThanOrEqual(1);
    expect(at.gap).toBeGreaterThanOrEqual(8);
    expect(at.over).toBeLessThanOrEqual(0);
  }
  // 채널 이름이 길어 오른쪽이 넓으면 가운데를 양보하고 겹치지 않는다
  await app.open({ auth: { ...base, channelName: '아주 긴 채널 이름이 들어가는 계정입니다 정말로' } });
  for (const [width, scale] of [[960, 'default'], [720, 'default'], [600, 'default'], [320, 'x-large']] as const) {
    await page.setViewportSize({ width, height: 640 });
    await page.evaluate((x) => (document.documentElement.dataset.textScale = x), scale);
    const clash = await page.evaluate(() => {
      const a = document.querySelector('.topbar-url')!.getBoundingClientRect();
      const b = document.querySelector('.toolbar-end')!.getBoundingClientRect();
      return a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1;
    });
    expect(clash, `${width} ${scale}`).toBe(false);
    const name = page.locator('header.toolbar .app-name');
    expect(await name.evaluate((el) => getComputedStyle(el).clipPath)).not.toBe('none');
    await expect(page.getByRole('banner')).toContainText((await name.textContent())!);
  }
});
