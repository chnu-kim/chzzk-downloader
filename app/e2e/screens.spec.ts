// 화면 갤러리(design-gallery의 화면 몫, docs/design/system/governance.md §2.6, 계약 J6): 실제 앱(dist) + 가짜 백엔드 시나리오로
// 홈 빈 상태 두 종류·영상 카드·불러오는 중·다운로드 창(최악 조합, 영상 자리, 구간 고르기)·펼친 다운로드 목록·내 파일·설정(macOS·Linux·Windows)·로그인·대화상자 6종(D6은 v1.1)을 연다.
// `gallery.html`에 가짜 화면을 만들지 않는다: 화면은 진짜이고 데이터만 합성이다.
//
// 환경 행렬은 한 번에 한 축씩 바꾼 목록이다(곱집합은 너무 크다. gallery.spec의 ui/ 행렬과 같은 방식):
// 라이트·다크 × 960×700·720×520·320×231, forced-colors, contrast more, reduce 해제, 글자 "아주 크게"(720·320), OS(macOS·Windows·Linux).
// 검사: axe 위반 0 · 가로 스크롤 0 · 정렬선(위 막대 = 창 가장자리 여백, 배너·카드 격자·토스트 = 열 안쪽, 다운로드 목록 = 창 오른쪽 여백, 다운로드 창 = 창 가운데, 모두 ± 2) ·
//   `inert` 아닌 층의 `.btn-primary` ≤ 1(대화상자가 열려 있으면 그 안의 하나, 다운로드 창이면 바닥 줄의 하나) · 대화상자의 첫 포커스 = 오른쪽 끝 ·
//   720×520 기본 글자·마우스에서 다운로드 창의 주 단추와 로그인 요소가 뷰포트 안(그 밖의 조합은 스크롤로 닿음) · 토스트 중 마지막 행 버튼이 가려지지 않음.
// 화면의 글자는 모두 e2e/copy.ts(copy deck)에서 온다.
import type { Locator, Page } from '@playwright/test';
import { LOADER_DELAY_MS, t } from './copy';
import { expect, test } from './fixtures';
import { ENVS, SCREENS, V720, downloadGo, open, scenarioFor, type App, type Env, type Screen } from './screens-data';

// ───────────────────────── 검사 ─────────────────────────

/**
 * 화면 안(뷰포트 안)에 있는가. `full`이면 통째로, 아니면 위쪽 가장자리가 보이고 가로로 안에 있으면 된다
 * (320 폭 "아주 크게"의 긴 안내 글처럼 화면보다 큰 것은 스크롤로 나눠 읽는다)
 */
const inViewport = (l: Locator, full: boolean) =>
  l.evaluate((el, whole) => {
    const r = el.getBoundingClientRect();
    const toolbar = document.querySelector('header.toolbar')?.getBoundingClientRect().bottom ?? 0;
    const horizontal = r.left >= -0.5 && r.right <= innerWidth + 0.5;
    if (whole) return horizontal && r.top >= -0.5 && r.bottom <= innerHeight + 0.5;
    return horizontal && r.top >= toolbar - 0.5 && r.top < innerHeight;
  }, full);

/** 기본 글자·마우스의 720×520에서는 스크롤 없이 통째로 안에 있어야 하고, 그 밖의 조합은 스크롤로 닿으면 된다 */
async function expectReachable(l: Locator, label: string, mustFit: boolean, full = true) {
  if (mustFit) {
    expect(await inViewport(l, true), `${label}: 720×520 기본 글자에서 스크롤 없이 뷰포트 안`).toBe(true);
    return;
  }
  await l.evaluate((el) => el.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  // 화면보다 큰 글(full=false)이 이미 위로 걸쳐 있으면 'nearest'는 움직이지 않는다(로그인 첫 화면은 포커스가 주 단추라
  // 시작 때 아래로 스크롤돼 있다, DC-07 ③). 글 머리가 보이게 한 번 더 올려 읽기 시작점에 닿는지 본다
  if (!full && !(await inViewport(l, false))) await l.evaluate((el) => el.scrollIntoView({ block: 'start', inline: 'nearest' }));
  expect(await inViewport(l, full), `${label}: 스크롤로 닿는다`).toBe(true);
}

async function checkNoHorizontalScroll(page: Page, label: string) {
  const over = await page.evaluate(() => {
    const boxes = ['.main', '#download-panel', '.job-scroll', '.window', '.window > .body', '.download', '.download-stage', '.download-side', '.download-foot'];
    const els: [string, Element][] = [['html', document.documentElement], ['body', document.body]];
    for (const sel of boxes) for (const el of document.querySelectorAll(sel)) els.push([sel, el]);
    const out = els.filter(([, el]) => el.scrollWidth > el.clientWidth).map(([name, el]) => `${name} ${el.scrollWidth - el.clientWidth}px`);
    // 문서는 세로로도 스크롤하지 않는다: 스크롤은 안쪽 영역의 몫이다
    const tall = document.documentElement.scrollHeight - innerHeight;
    if (tall > 0) out.push(`문서 세로 ${tall}px`);
    return out;
  });
  expect(over, `가로 스크롤(${label}): 문서·본문·.main·펼친 다운로드 목록·다운로드 창 모두 0(문서는 세로도)`).toEqual([]);
}

/**
 * 정렬선(± 2). 위 막대는 창 전체 폭이라 첫·끝 요소와 (줄이 갈리면) 주소 칸이 창 가장자리 여백에, 나머지는 본문 열 안쪽에 선다:
 * 배너·카드 격자·토스트. 다운로드 목록은 창 오른쪽 여백에 붙고 440이나 창 폭을 채운다. 다운로드 창은 가로 가운데이고 창 폭이나 920 중 작은 쪽을 채운다
 */
async function checkAlignment(page: Page, label: string, expected: string[]) {
  const { misses, checked } = await page.evaluate(() => {
    const out: string[] = [];
    const checked: string[] = [];
    const col = document.querySelector<HTMLElement>('.main > .col');
    if (!col) return { misses: ['.main > .col 없음'], checked };
    const inner = (el: Element) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight) };
    };
    const { left, right } = inner(col);
    const near = (name: string, x: number, want: number, what = '열 안쪽') => {
      checked.push(name);
      if (Math.abs(x - want) > 2) out.push(`${name} x=${x.toFixed(1)} (${what} ${want.toFixed(1)})`);
    };
    const pair = (name: string, box: { left: number; right: number }, l = left, r = right, what?: string) => {
      near(`${name} 왼쪽`, box.left, l, what);
      near(`${name} 오른쪽`, box.right, r, what);
    };
    // 위 막대: 첫 요소는 .edge-start 보정(음수 margin) 뒤의 왼쪽, 끝 요소는 .edge-end 보정 뒤의 오른쪽
    const edge = parseFloat(getComputedStyle(col).paddingLeft);
    const [winLeft, winRight] = [edge, innerWidth - edge];
    const bar = document.querySelector('header.toolbar > .col');
    // 홈·내 파일에는 마크가 없고 이름은 읽어 주기만 하므로 주소 칸이 첫 요소다. 주소 칸의 자리는 아래에서 따로 본다
    const first = [...(bar?.children ?? [])].find((e) => getComputedStyle(e).clipPath === 'none') as HTMLElement | undefined;
    if (first?.matches('.topbar-url')) checked.push('툴바 첫 요소');
    else if (first && !first.matches('.toolbar-end')) near('툴바 첫 요소', first.getBoundingClientRect().left - parseFloat(getComputedStyle(first).marginLeft), winLeft, '창 여백');
    const end = bar?.querySelector('.toolbar-end');
    const lastEnd = end?.lastElementChild as HTMLElement | null;
    if (lastEnd) near('툴바 끝 요소', lastEnd.getBoundingClientRect().right + parseFloat(getComputedStyle(lastEnd).marginRight), winRight, '창 여백');
    // 위 막대 단추들은 안의 아이콘·글까지 옆 단추와 겹치지 않는다. 열린 다운로드 목록은 단추 아래 뜨는 면이라 뺀다(좁은 창에서 계정 단추의 화살표가 설정 단추 위에 그려졌다)
    const ink = [...(first && !first.matches('.topbar-url, .toolbar-end') ? [first] : []), ...(end?.children ?? [])]
      .map((e) => [e, ...e.querySelectorAll('*')].filter((x) => !x.closest('#download-panel')).map((x) => x.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1))
      .filter((r) => r.length)
      .map((r) => ({ left: Math.min(...r.map((x) => x.left)), right: Math.max(...r.map((x) => x.right)) }));
    ink.slice(1).forEach((b, i) => {
      if (b.left < ink[i].right - 0.5) out.push(`위 막대 ${i + 1}·${i + 2}번째가 겹친다(${ink[i].right.toFixed(1)} > ${b.left.toFixed(1)})`);
    });
    // 주소 칸: 좁은 배치에서는 둘째 줄을 다 채우고, 한 줄이면 창 여백(880부터는 창 가운데)에서 시작해 오른쪽 단추들과 겹치지 않는다.
    // 낮고 좁은 창에서 목록을 펼친 동안은 접힌다(layout.css)
    const url = document.querySelector('header form.urlbar')?.getBoundingClientRect();
    if (url?.width && end) {
      const e = end.getBoundingClientRect();
      if (url.top >= e.bottom - 0.5) pair('주소 칸', url, winLeft, winRight, '창 여백');
      else {
        checked.push('주소 칸 왼쪽', '주소 칸 오른쪽');
        if (innerWidth < 880) near('주소 칸 왼쪽', url.left, winLeft, '창 여백');
        if (url.left < winLeft - 0.5 || url.right > e.left + 0.5) out.push(`주소 칸 ${url.left.toFixed(1)}~${url.right.toFixed(1)}이 창 여백(${winLeft.toFixed(1)})이나 단추(${e.left.toFixed(1)})와 겹친다`);
      }
    }
    const boxes: [string, string][] = [
      ['배너', '.notice-banner'],
      ['카드 격자', '.card-grid'],
      ['토스트', '.notice-toast'],
    ];
    for (const [name, sel] of boxes) {
      const el = document.querySelector(sel);
      if (el) pair(name, el.getBoundingClientRect());
    }
    // 다운로드 목록: 오른쪽 끝은 창 여백, 폭은 27.5rem과 창 안쪽 가운데 작은 쪽. 위 막대 아래에서 시작해 창 안에서 끝난다
    const list = document.querySelector('#download-panel')?.getBoundingClientRect();
    if (list) {
      const w = Math.min(27.5 * parseFloat(getComputedStyle(document.documentElement).fontSize), innerWidth - 2 * edge);
      pair('다운로드 목록', list, winRight - w, winRight, '창 여백');
      const under = document.querySelector('header.toolbar')!.getBoundingClientRect().bottom;
      if (list.top < under - 1 || list.bottom > innerHeight + 0.5) out.push(`다운로드 목록 위아래 ${list.top.toFixed(1)}~${list.bottom.toFixed(1)}(위 막대 ${under.toFixed(1)}, 창 ${innerHeight})`);
    }
    const win = document.querySelector('.window[data-size="wide"]');
    if (win) {
      const gap = 16;
      const w = Math.min(57.5 * parseFloat(getComputedStyle(document.documentElement).fontSize), innerWidth - 2 * gap);
      pair('창', win.getBoundingClientRect(), (innerWidth - w) / 2, (innerWidth + w) / 2, '창 가운데');
      const b = win.getBoundingClientRect();
      if (b.top < gap - 0.5 || b.bottom > innerHeight - gap + 0.5) out.push(`창 위아래 ${b.top.toFixed(1)}~${b.bottom.toFixed(1)}(가장자리 ${gap} 안)`);
    }
    // 배너 ↔ 첫 내용 = 절 사이 간격(UI 개편 DC-64 ② DF-55, AppBanners .banner-slot --space-24)
    const slot = document.querySelector('.banner-slot');
    if (slot) {
      checked.push('배너 아래 간격');
      const px = parseFloat(getComputedStyle(slot).marginBottom);
      if (Math.abs(px - 24) > 0.5) out.push(`배너 아래 간격 ${px} (기대 24)`);
    }
    return { misses: out, checked };
  });
  expect(misses, `정렬선(${label})`).toEqual([]);
  expect(checked, `정렬선을 잰 상자(${label})`).toEqual(expect.arrayContaining(['툴바 첫 요소', ...expected]));
}

/** 채움 버튼: 대화상자가 열려 있으면 그 안의 하나, 다운로드 창이면 바닥 줄의 하나, 아니면 `inert` 아닌 층에 많아야 하나 */
async function checkPrimary(page: Page, label: string, screen: Screen) {
  const prim = await page.evaluate(() =>
    [...document.querySelectorAll('.btn-primary')].filter((e) => !e.closest('[inert]')).map((e) => (e.closest('.dialog') ? 'dialog' : e.closest('.download-foot') ? 'download' : 'page')),
  );
  if (screen.dialog) expect(prim, `채움 버튼(${label}): 대화상자 안의 하나`).toEqual(['dialog']);
  else if (screen.card) expect(prim, `채움 버튼(${label}): 다운로드 창 바닥 줄의 하나`).toEqual(['download']);
  else expect(prim.length, `채움 버튼(${label}): 층에 많아야 하나`).toBeLessThanOrEqual(1);
}

/** 대화상자의 첫 포커스는 오른쪽 끝 버튼(= 안전한 쪽, 채움, Enter) */
async function checkDialogFocus(page: Page, label: string) {
  const r = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    const buttons = [...document.querySelectorAll<HTMLElement>('.dialog .actions button')];
    const maxRight = Math.max(...buttons.map((b) => b.getBoundingClientRect().right));
    return {
      isButton: !!active && buttons.includes(active),
      rightmost: !!active && Math.abs(active.getBoundingClientRect().right - maxRight) < 0.5,
      primary: !!active?.classList.contains('btn-primary'),
    };
  });
  expect(r, `대화상자 첫 포커스(${label})`).toEqual({ isButton: true, rightmost: true, primary: true });
}

/**
 * 토스트가 떠 있어도 마지막 행의 버튼이 가려지지 않는다: 펼친 목록을 바닥까지 스크롤하면 버튼이 목록 안에 다 보이고 토스트와 겹치지 않는다.
 * 아주 낮은 창은 목록이 토스트 자리보다 낮아 바닥까지 가면 행이 위로 지나간다: 버튼마다 목록 맨 위로 올린 자리에서 본다(스크롤로 닿는다).
 */
async function checkToastClearance(page: Page, label: string) {
  const r = await page.evaluate((low) => {
    const panel = document.querySelector<HTMLElement>('#download-panel');
    const box = (e: Element | null | undefined) => {
      const b = e?.getBoundingClientRect();
      return b ? { name: (e?.textContent ?? "").trim().slice(0, 20), left: b.left, right: b.right, top: b.top, bottom: b.bottom } : null;
    };
    // 보통은 행 묶음이, 아주 낮은 창에서는 면 전체가 스크롤된다
    const rows = panel?.querySelector<HTMLElement>('.job-scroll');
    const scroller = rows && getComputedStyle(rows).overflowY !== 'visible' ? rows : panel;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
    const last = [...(panel?.querySelectorAll('article') ?? [])].at(-1);
    const buttons = [...(last?.querySelectorAll('button') ?? [])].map((b) => {
      // 4 = 링 자리
      if (low && scroller) scroller.scrollTop += b.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 4;
      return box(b)!;
    });
    return { panel: box(panel), toast: box(document.querySelector('.notice-toast')), buttons };
  }, (page.viewportSize()?.height ?? 0) < 400);
  expect(r.toast, `토스트(${label})`).not.toBeNull();
  expect(r.panel, `펼친 다운로드 목록(${label})`).not.toBeNull();
  expect(r.buttons.length, `마지막 행의 버튼(${label})`).toBeGreaterThan(0);
  const [toast, panel] = [r.toast!, r.panel!];
  for (const b of r.buttons) {
    expect(b.top >= panel.top - 0.5 && b.bottom <= panel.bottom + 0.5, `마지막 행 버튼이 목록 안에 다 보인다(${label}) ${JSON.stringify({ b, panel })}`).toBe(true);
    // 아주 낮은 창의 큰 글자: 토스트와 위 막대 사이가 단추 하나보다 좁다. 토스트를 닫으면 닿는다(ADR-0812, 토스트가 목록을 덮는 유일한 경우)
    if (toast.top - panel.top < b.bottom - b.top + 4) continue;
    const over = b.left < toast.right && b.right > toast.left && b.top < toast.bottom - 0.5 && b.bottom > toast.top + 0.5;
    expect(over, `마지막 행 버튼이 토스트에 가려진다(${label}) ${JSON.stringify({ b, toast })}`).toBe(false);
  }
}

async function prepare(page: Page, env: Env) {
  await page.setViewportSize(env.vp);
  await page.emulateMedia({
    colorScheme: env.scheme,
    forcedColors: env.forced ? 'active' : 'none',
    contrast: env.contrast ?? 'no-preference',
    reducedMotion: env.motion ? 'no-preference' : 'reduce',
  });
}

async function inspect(app: App, env: Env, screen: Screen) {
  const { page } = app;
  const label = `${screen.id} · ${env.name}`;
  await app.open(scenarioFor(screen, env));
  await screen.drive?.(app, env);
  await screen.ready(page).waitFor({ timeout: LOADER_DELAY_MS + 5_000 });
  await page.evaluate(() => document.fonts.ready);
  if (env.xlarge) await expect(page.locator('html')).toHaveAttribute('data-text-scale', 'x-large');
  await screen.extra?.(page, screen.os ?? env.os);
  await screen.settle?.(page, env);
  await app.axe(label);
  await checkNoHorizontalScroll(page, label);
  await checkAlignment(page, label, screen.aligned ?? []);
  await checkPrimary(page, label, screen);
  if (screen.dialog) await checkDialogFocus(page, label);

  // 720×520 기본 글자·마우스: 다운로드 창의 주 단추와 로그인 요소는 스크롤 없이 안에 있다. 그 밖은 스크롤로 닿는다
  const mustFit = env.vp.width === V720.width && env.vp.height === V720.height && !env.xlarge;
  if (screen.card) await expectReachable(downloadGo(page), '다운로드 창의 주 단추', mustFit);
  if (screen.login) {
    const targets: [string, Locator, boolean][] = [
      ['[로그인]', open(page, t('auth.login')), true],
      ['auth.privacy', page.getByRole('link', { name: t('auth.privacy'), exact: true }), true],
    ];
    for (const [name, l, full] of targets) await expectReachable(l, `로그인 ${name}`, mustFit, full);
  }

  if (screen.toastAction) {
    // 토스트는 맨 아래를 덮는다. 스크롤 위치에 따라 행이 가려지는 것은 정상이라 axe(대상 크기)는 토스트만 보고,
    // 가림은 바닥까지 스크롤한 뒤 마지막 행이 토스트 위에 오는지로 본다
    await screen.toastAction(app);
    await page.locator('.notice-toast').waitFor();
    await app.axe(`${label} 토스트`, '.notice-toast');
    await checkAlignment(page, `${label} 토스트`, screen.alignedToast ?? []);
    await checkNoHorizontalScroll(page, `${label} 토스트`);
    await checkToastClearance(page, label);
  }
}

for (const screen of SCREENS) {
  for (const env of ENVS) {
    if (screen.only && !screen.only.includes(env.name)) continue;
    test(`${screen.id} · ${env.name}`, async ({ app }) => {
      await prepare(app.page, env);
      await inspect(app, env, screen);
    });
  }
}

