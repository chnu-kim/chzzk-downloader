// 흐름 점검(UI 개편 M5): 정적 점검이 못 보는 왕복·시간·포커스 잃음을 장면 끝에 한 번 돈다. 장면 slug로 고른다.
//   flow/restore        DC-06·DC-07: 설정 ⚙ 무동작(뷰·scrollTop·activeElement·설정 루트 노드 불변), 홈 스크롤 복원(주소 줄 고정 레이아웃 ±1px,
//                       좁은 레이아웃은 주소 칸이 뷰포트 안), ⚙로 다시 열면 맨 위·포커스 = 첫 조작 요소, 즉시 저장 스위치 새로고침 뒤 같은 값,
//                       history 증가 0·pushState/replaceState 0, ⚙ 중심 x 홈 = 설정(T06.1~T06.6·T07.9)
//   focus/lost          DC-07 ⑤: 동작 전 포커스가 body 밖이었는데 동작 뒤 rAF 한 프레임이라도 body로 떨어짐(대화상자 밖으로 넓힌 dialog/focus-lost, T07.7)
//   time/stale-relative DC-05: 떠 있는 상대 표기("방금")가 60초 뒤·자정 뒤에도 그대로, 다시 계산이 포커스 요소의 접근 이름을 바꿈(T05.3·T05.4)
//   time/no-sample      위 점검의 표본(장면별 정규식에 걸리는 글자 노드)이 0개: 점검이 실패할 수 없는 장면
//   dialog/timed-visible DC-73 T73.6(f6 D9): 다른 대화상자(D2)를 연 채 발동하면 60초 동안 실행 요청 0, D2를 닫아 D9가 맨 앞에 보인 뒤
//                       30초 안에 실행 요청 정확히 1. 셈은 가짜 백엔드가 프런트의 보임 보고(countdown_visible)로만 한다(UI 개편 F6-M4)
import type { Page } from '@playwright/test';
import { t } from '../e2e/copy';
import type { App } from '../e2e/fixtures';
import type { Env } from '../e2e/screens-data';
import type { Finding } from './page-checks';

type F = Omit<Finding, 'phase'>;

export interface Flow {
  /** 열기 전에 page.clock을 이 시각(ms)으로 건다(time/stale-relative). 인자는 장면 시나리오의 now(초) */
  clockAt?: (nowSecs: number) => number;
  run(app: App, env: Env): Promise<F[]>;
}

/** 지역(KST, 하네스 timezoneId) 벽시계 → unix ms */
export const kstMs = (y: number, mo: number, d: number, h: number, mi: number, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s) - 9 * 3600_000;
/** 시간 흐름 장면의 시계: 자정 30초 전(60초 진행이 자정을 넘는다) */
export const CLOCK_START_MS = kstMs(2026, 12, 17, 23, 59, 30);
/** 해 바뀜 장면의 시계: 해 마지막 날 자정 30초 전. 미래 시각 표기(오프라인 유예 끝 "…까지")는 상대 표기가 없어 연도 표기만 바뀐다 */
export const CLOCK_YEAR_END_MS = kstMs(2026, 12, 31, 23, 59, 30);

/** 떠 있는 상대 표기 후보(방금·N분 전) */
const RELATIVE_RE = /방금|분 전/;

const gear = (p: Page) => p.getByRole('banner').getByRole('button', { name: t('header.settings') });

/** 동작 동안 rAF마다 activeElement가 body였던 프레임 수(동작 전 포커스가 body 밖일 때만 센다) */
export async function lostFrames(page: Page, act: () => Promise<void>, settleMs = 600): Promise<number | null> {
  const outside = await page.evaluate(() => document.activeElement != null && document.activeElement !== document.body);
  if (!outside) return null;
  await page.evaluate(() => {
    const w = window as unknown as { __lost: number; __lostStop: boolean };
    w.__lost = 0;
    w.__lostStop = false;
    const step = () => {
      if (!document.activeElement || document.activeElement === document.body) w.__lost++;
      if (!w.__lostStop) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  await act();
  await page.waitForTimeout(settleMs);
  return page.evaluate(() => {
    const w = window as unknown as { __lost: number; __lostStop: boolean };
    w.__lostStop = true;
    return w.__lost;
  });
}

const lost = (what: string, n: number | null): F[] =>
  n ? [{ check: 'focus', kind: 'lost', sc: '2.4.3', selector: 'body', name: what, value: `동작 뒤 포커스가 body로 떨어진 프레임 ${n}` }] : [];

/** 설정 ↔ 홈 왕복(flow/restore) */
const restore: Flow = {
  async run(app, env) {
    const { page } = app;
    const out: F[] = [];
    const f = (kind: string, value: string, sc = '2.4.3'): F => ({ check: 'flow', kind, sc, selector: 'main.main', name: '', value });
    const main = page.locator('main.main');
    const st = () => main.evaluate((m) => ({ top: m.scrollTop, h: m.scrollHeight, active: document.activeElement ? window.__vf.sel(document.activeElement) : 'none' }));
    const histLen0 = await page.evaluate(() => {
      const w = window as unknown as { __hist: number };
      w.__hist = 0;
      for (const k of ['pushState', 'replaceState'] as const) {
        const orig = history[k].bind(history);
        history[k] = (...a: Parameters<History['pushState']>) => {
          w.__hist++;
          return orig(...a);
        };
      }
      return history.length;
    });
    const gearX = () => gear(page).evaluate((b) => (b.getBoundingClientRect().left + b.getBoundingClientRect().right) / 2);
    // 홈을 중간쯤 스크롤해 둔다
    await main.evaluate((m) => (m.scrollTop = Math.floor((m.scrollHeight - m.clientHeight) / 2)));
    const home = await st();
    const gx0 = await gearX();
    const sticky = await page.evaluate(() => {
      const bar = document.querySelector('.urlbar');
      return !!bar && getComputedStyle(bar).position === 'sticky';
    });
    // 설정 열기(⚙): 맨 위, 포커스 = 첫 조작 요소(꺼져 있으면 툴바 h1)
    const n1 = await lostFrames(page, () => gear(page).click());
    out.push(...lost('⚙ → 설정', n1));
    const want = await page.evaluate(() => {
      const root = document.querySelector('[data-settings-root]');
      const first = root?.querySelector<HTMLElement>('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])');
      const el = first && !first.matches(':disabled') ? first : document.querySelector('[data-view-heading]');
      return el ? window.__vf.sel(el) : null;
    });
    const s1 = await st();
    if (s1.top !== 0) out.push(f('settings-top', `⚙로 연 설정 scrollTop ${s1.top}(0이어야)`));
    if (s1.active !== want) out.push(f('settings-focus', `⚙로 연 설정 포커스 ${s1.active}(기대 ${want})`));
    const gx1 = await gearX();
    if (Math.abs(gx1 - gx0) > 1) out.push(f('gear-x', `⚙ 중심 x 홈 ${gx0.toFixed(1)} · 설정 ${gx1.toFixed(1)}`, '3.2.3'));
    // 설정에서 ⚙: 무동작(뷰·scrollTop·activeElement·설정 루트 노드 불변)
    await main.evaluate((m) => (m.scrollTop = Math.min(120, m.scrollHeight - m.clientHeight)));
    await gear(page).focus();
    await page.evaluate(() => ((document.querySelector('[data-settings-root]') as HTMLElement & { __vfMark?: number }).__vfMark = 1));
    const before = await st();
    await gear(page).click();
    await page.waitForTimeout(100);
    const after = await st();
    const same = await page.evaluate(() => (document.querySelector('[data-settings-root]') as (HTMLElement & { __vfMark?: number }) | null)?.__vfMark === 1);
    if (after.top !== before.top || after.active !== before.active || !same) out.push(f('gear-noop', `설정의 ⚙가 상태를 바꿈: scrollTop ${before.top}→${after.top}, 포커스 ${before.active}→${after.active}, 루트 노드 같음 ${same}`, '3.2.1'));
    // [←] → 홈: 주소 칸 포커스, 스크롤 복원
    const n2 = await lostFrames(page, () => page.getByRole('button', { name: t('header.back') }).click());
    out.push(...lost('[←] → 홈', n2));
    const h = await st();
    const urlSel = await page.getByLabel(t('url.label'), { exact: true }).evaluate((e) => window.__vf.sel(e));
    if (h.active !== urlSel) out.push(f('home-focus', `홈 복귀 포커스 ${h.active}(주소 칸이어야)`));
    if (sticky) {
      if (Math.abs(h.h - home.h) <= 1 && Math.abs(h.top - home.top) > 1) out.push(f('home-scroll', `홈 scrollTop ${home.top} → ${h.top}(±1px 복원)`, '2.4.3'));
    } else {
      const inView = await page.getByLabel(t('url.label'), { exact: true }).evaluate((e) => {
        const r = e.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight;
      });
      if (!inView) out.push(f('home-scroll', '좁은 레이아웃에서 [←] 뒤 주소 칸이 뷰포트 밖', '2.4.11'));
    }
    // ⚙로 다시 열면 맨 위(T07.9)
    await gear(page).click();
    await page.waitForTimeout(100);
    const s2 = await st();
    if (s2.top !== 0) out.push(f('settings-top', `다시 연 설정 scrollTop ${s2.top}`));
    const hist = await page.evaluate(() => [history.length, (window as unknown as { __hist: number }).__hist]);
    if (hist[0] !== histLen0 || hist[1] !== 0) out.push(f('history', `history.length ${histLen0}→${hist[0]}, pushState/replaceState ${hist[1]}회`, '3.2.1'));
    // T06.4(즉시 저장 값의 새로고침 뒤 유지)는 여기서 보지 않는다: 가짜 백엔드가 새로고침마다 시나리오로 다시 시작해 저장값이 남지 않는다
    void env;
    return out;
  },
};

/**
 * 떠 있는 시각 표기가 60초 뒤(자정을 넘어)에 다시 계산되는가(time/stale-relative) + 접근 이름 불변.
 * `pattern`은 표본 글자 노드를 고르는 정규식(기본 방금·N분 전). 표본이 0개면 점검이 실패할 수 없으므로 time/no-sample로 알린다(M5 리뷰 4)
 */
const relative = (clockAt: (now: number) => number = () => Date.now(), focusSel?: string, pattern: RegExp = RELATIVE_RE): Flow => ({
  clockAt,
  async run(app) {
    const { page } = app;
    const out: F[] = [];
    const texts = () =>
      page.evaluate(
        ([src, flags]) => {
          const re = new RegExp(src, flags);
          // 상주 라이브 영역(LiveAnnouncer)은 이미 읽은 문장을 담아 둘 뿐 화면의 시각 표기가 아니다: 표본에서 뺀다.
          // 합치기 전에는 흐름 점검이 낭독 프레임보다 먼저 돌아 비어 있었고, 제목 메뉴 점검(M17h)이 앞에 들어오며 채워졌다
          return [...document.querySelectorAll('body *')]
            .filter((e) => !e.closest('[data-live-announcer]'))
            .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && re.test(n.textContent ?? '')))
            .map((e) => ({ sel: window.__vf.sel(e), text: e.textContent?.trim() ?? '' }));
        },
        [pattern.source, pattern.flags] as const,
      );
    const t0 = await texts();
    if (t0.length === 0) out.push({ check: 'time', kind: 'no-sample', sc: '1.3.1', selector: 'body', name: String(pattern), value: `시각 표기 표본 0개(${pattern}): 다시 계산을 볼 수 없다` });
    if (focusSel) await page.locator(focusSel).first().focus().catch(() => {});
    const name0 = await page.evaluate(() => (document.activeElement && document.activeElement !== document.body ? window.__vf.name(document.activeElement) : null));
    await page.clock.runFor(61_000);
    await page.waitForTimeout(50);
    const all1 = await page.evaluate((sels) => sels.map((s) => document.querySelector(s)?.textContent?.trim() ?? null), t0.map((x) => x.sel));
    t0.forEach((x, i) => {
      if (all1[i] === x.text) out.push({ check: 'time', kind: 'stale-relative', sc: '1.3.1', selector: x.sel, name: x.text.slice(0, 30), value: `60초(자정 넘김) 뒤에도 그대로: "${x.text.slice(0, 40)}"` });
    });
    const name1 = await page.evaluate(() => (document.activeElement && document.activeElement !== document.body ? window.__vf.name(document.activeElement) : null));
    if (name0 !== name1) out.push({ check: 'time', kind: 'name-changed', sc: '4.1.2', selector: 'activeElement', name: String(name0).slice(0, 30), value: `다시 계산이 포커스 요소 이름을 바꿈: ${name0} → ${name1}` });
    return out;
  },
});

/** dialog/timed-visible 판정(순수, selftest 쌍둥이가 같은 함수를 부른다) */
export interface TimedVisibleObs {
  /** D2가 맨 앞인 채 60초가 지난 뒤 실행 요청 수 */
  execWhileHidden: number;
  /** 그동안 D9가 화면에 그려졌는가(맨 앞이 아닌데 보였다) */
  shownWhileHidden: boolean;
  /** D2를 닫은 뒤 D9가 보였는가 */
  shownAfter: boolean;
  /** D9가 보인 뒤 29초에 실행 요청 수 */
  execBefore30: number;
  /** D9가 보인 뒤 31초에 실행 요청 수 */
  execAfter30: number;
}

export function judgeTimedVisible(o: TimedVisibleObs): F[] {
  const out: F[] = [];
  const f = (kind: string, value: string): F => ({ check: 'dialog', kind: 'timed-visible', sc: '2.2.1', selector: '.dialog', name: kind, value });
  if (o.execWhileHidden > 0) out.push(f('counted-hidden', `D9가 맨 앞이 아닌 60초 동안 실행 요청 ${o.execWhileHidden}`));
  if (o.shownWhileHidden) out.push(f('shown-behind', '다른 대화상자가 맨 앞인데 D9가 그려졌다'));
  if (!o.shownAfter) out.push(f('never-shown', '앞 대화상자를 닫았는데 D9가 보이지 않았다'));
  else {
    if (o.execBefore30 > 0) out.push(f('early', `D9가 보인 지 29초에 실행 요청 ${o.execBefore30}`));
    if (o.execAfter30 !== 1) out.push(f('count', `D9가 보인 지 31초에 실행 요청 ${o.execAfter30}(1이어야)`));
  }
  return out;
}

/** D2를 연 채 f6 발동 → 60초 → D2 닫기 → 30초(dialog/timed-visible, T73.6) */
const timedVisible: Flow = {
  clockAt: () => CLOCK_START_MS,
  async run(app) {
    const { page } = app;
    const d9 = page.getByRole('alertdialog', { name: t('dialog.afterDoneShutdown.title') });
    await page.getByRole('button', { name: t('a11y.cancelJob', { title: TIMED_TITLE }) }).first().click();
    await page.getByRole('alertdialog', { name: t('dialog.cancel.title') }).waitFor();
    await app.ctl((c) => c.fireAfterAction(), null);
    const executed = () => app.ctl((c) => c.afterActionExecuted().length, null);
    await page.clock.runFor(60_000);
    const execWhileHidden = await executed();
    const shownWhileHidden = (await d9.count()) > 0;
    await page.keyboard.press('Escape');
    const shownAfter = await d9.waitFor({ timeout: 3000 }).then(() => true, () => false);
    await page.clock.runFor(29_000);
    const execBefore30 = await executed();
    await page.clock.runFor(2_000);
    const execAfter30 = await executed();
    return judgeTimedVisible({ execWhileHidden, shownWhileHidden, shownAfter, execBefore30, execAfter30 });
  },
};
/** timed-visible 장면의 받는 중 작업 제목(scenes-extra.ts와 같은 값) */
export const TIMED_TITLE = '받는 중인 영상';

/** B1 [모두 이어받기]를 키보드로 실행: 배너가 사라질 때 포커스가 body로 떨어지지 않는가(focus/lost, T07.4·T07.7) */
const bannerResume: Flow = {
  async run(app) {
    const { page } = app;
    const b = page.getByRole('button', { name: t('banner.resumeAll') });
    await b.focus();
    const n = await lostFrames(page, () => page.keyboard.press('Enter'), 1000);
    return lost('B1 [모두 이어서 다운로드]', n);
  },
};

export const FLOWS: Record<string, Flow> = {
  'x-flow-restore': restore,
  // home-recent(T05.3이 적은 장면)는 빠졌다: 최근 영상 둘째 줄은 방송 날짜 절대 표기(recentSecondLine, now와 무관)라 떠 있는 시각 표기가 없다.
  // 표본 0을 time/no-sample이 19조건 모두에서 보였다(M5 리뷰 4, app.md 구현 중 변경 161 ⑤)
  'settings-account': relative(() => CLOCK_START_MS, '[data-settings-root] button'),
  // 툴바 오프라인 글자(유예 끝 = 미래 시각)는 해가 바뀔 때 연도 표기가 빠진다: 해 마지막 날 자정 전 시계로 그 글자만 표본으로 삼는다
  'x-offline': relative(() => CLOCK_YEAR_END_MS, 'header [data-account-button]', /까지 사용 가능/),
  'x-banner-resume': bannerResume,
  'x-d9-timed-visible': timedVisible,
};
