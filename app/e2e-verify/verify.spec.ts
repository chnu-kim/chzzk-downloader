// 장면 × 조건 점검. 한 테스트 = (조건 프로젝트, 장면). 순서:
//   1) 조건이 실제로 걸렸는지(뷰포트·배율·forced·contrast·글자 크기) — 안 걸렸으면 condition 실패(조용한 통과 방지)
//   2) 정적 점검(page-checks.ts: 넘침·한 줄·forced 글자·대상 크기) + axe
//   3) 대화상자: 첫 포커스가 대화상자 안
//   4) Tab 순회: 포커스마다 보이는 표시·가려짐, 대화상자면 밖으로 새지 않음(가둠). Shift+Tab 한 번도 안에 머묾
//   5) 대화상자: Esc로 닫히고 포커스가 body로 떨어지지 않음
//   6) 토스트 장면: 토스트를 띄운 뒤 정적 점검을 다시
//   7) 붙든 응답 장면(release): 붙든 command를 놓고 행 높이·윗변이 그대로인지(layout/load-shift), aria-busy가 풀렸는지(a11y/busy-stuck),
//      처음부터 끝까지 나타나면 안 되는 행이 한 번도 붙지 않았는지(layout/os-row, MutationObserver) 본다(UI 개편 M4, DC-24)
// 발견은 VERIFY_OUT/raw/<조건>__<장면>.json, 실패가 있으면 같은 이름 PNG. 허용 목록(rules.ts)에 없는 발견이 있으면 테스트 실패.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { LOADER_DELAY_MS, t } from '../e2e/copy';
import type { App } from '../e2e/fixtures';
import { MOCK_BUNDLE } from '../e2e/global-setup';
import type { E2EController, Scenario } from '../e2e/mock/backend';
import { SCREENS, scenarioFor, type Env, type Screen } from '../e2e/screens-data';
import type { Cond } from './conditions';
import { focusLogInit, listTabStops, walkFocus } from './focus-walk';
import { forcedStateChecks } from './forced-states';
import { installHelpers, type Finding, type StaticResult } from './page-checks';
import { installHook } from './ipc-hook';
import { clampFree, installHelpers2, loadShift, shiftSlot, slotSnap, type SettingsShape, type Static2Result } from './layout-checks';
import { applyAllow, CLAMP_FREE, COOKIE_PROBE_SCENES, DUP_VISIBLE, EMPTY_B_SCENES, HEADING_ORDER_SCENES, LOAD_SHIFT_EXEMPT, oneLineFor, REGIONS, TARGETS } from './rules';
import { cookieProbe, emptyKind, progressStripes, restoreScroll, saveScroll, titleMenu } from './pixel-checks';
import { EXTRA_SCENES, type VScene } from './scenes-extra';
import { FLOWS } from './flows';

const require = createRequire(import.meta.url);
/** 설정 구조 점검의 기대값(UI 개편 DC-74 절 순서, 쿠키 펼침 행은 계정 절의 마지막 행) */
const SETTINGS_SHAPE: SettingsShape = {
  order: [t('settings.storage'), t('card.download'), t('settings.notifications'), t('settings.view'), t('settings.account'), t('settings.legacy.title'), t('settings.about.title')],
  cookie: t('dialog.legacy.item.cookies'),
  account: t('settings.account'),
};
const AXE = require.resolve('axe-core/axe.min.js');
// verify.config.ts가 VERIFY_OUT 없이는 시작하지 않는다
const OUT = process.env.VERIFY_OUT as string;

function makeApp(page: Page): App {
  return {
    page,
    async open(scenario: Scenario = {}) {
      await page.addInitScript((s) => {
        window.__E2E_SCENARIO__ = s;
      }, scenario);
      await page.addInitScript({ path: MOCK_BUNDLE });
      await page.goto('/');
      await page.waitForFunction(() => window.__e2e?.subscribed() === true);
    },
    ctl: <A, T>(fn: (c: E2EController, arg: A) => T | Promise<T>, arg: A) =>
      page.evaluate(([src, a]) => (0, eval)(`(${src})`)(window.__e2e, a), [fn.toString(), arg] as const) as Promise<T>,
    cmds: () => page.evaluate(() => window.__e2e.calls.map((c) => c.cmd)),
    args: (cmd) => page.evaluate((c) => window.__e2e.calls.filter((x) => x.cmd === c).map((x) => x.args), cmd),
    axe: async () => {
      throw new Error('verify.spec은 runAxe를 쓴다');
    },
  };
}

/** 전환이 끝날 때까지(끝없이 도는 스피너는 빼고) */
async function settleAnimations(page: Page) {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 5000 });
}

async function runAxe(page: Page, extraRules: string[] = []): Promise<Finding[]> {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async (extra) => {
    type AxeNode = { target: string[]; html: string; any?: { message: string }[]; all?: { message: string }[]; none?: { message: string }[] };
    type AxeV = { id: string; tags: string[]; nodes: AxeNode[] };
    const r = await (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: AxeV[] }> } }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      resultTypes: ['violations'],
    });
    // 태그 밖 규칙(best-practice)을 장면마다 더 켠다(UI 개편 T23.4 heading-order)
    if (extra.length) {
      const r2 = await (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: AxeV[] }> } }).axe.run(document, { runOnly: { type: 'rule', values: extra }, resultTypes: ['violations'] });
      r.violations.push(...r2.violations);
    }
    return r.violations.flatMap((v) =>
      v.nodes.map((n) => {
        const msg = n.any?.[0]?.message ?? n.all?.[0]?.message ?? n.none?.[0]?.message ?? '';
        const el = document.querySelector(n.target.join(' '));
        return {
          check: 'axe' as const,
          kind: v.id,
          sc: v.tags.filter((t) => /^wcag\d{3,4}$/.test(t)).map((t) => t.replace(/^wcag(\d)(\d)(\d+)$/, '$1.$2.$3')).join(',') || v.id,
          selector: el ? window.__vf.sel(el) : n.target.join(' '),
          name: el ? window.__vf.name(el).slice(0, 30) : '',
          value: msg.slice(0, 200),
        };
      }),
    );
  }, extraRules);
}

async function shot(page: Page, file: string): Promise<string | null> {
  try {
    await page.screenshot({ path: file, animations: 'disabled', caret: 'hide', timeout: 15_000 });
    return file;
  } catch {
    return null;
  }
}

/** 커밋 장면(SCREENS) + 이 하네스의 장면(scenes-extra.ts). 같은 모양으로 맞춘다 */
type AnyScene = Pick<Screen, 'id' | 'slug' | 'scenario' | 'os' | 'drive' | 'settle' | 'toastAction'> & {
  ready(page: Page): ReturnType<Screen['ready']>;
  url?: string;
  hook?: VScene['hook'];
  ref?: string;
  release?: VScene['release'];
  neverRows?: VScene['neverRows'];
  shift?: VScene['shift'];
  init?: VScene['init'];
  core?: VScene['core'];
};
const ALL: AnyScene[] = [...SCREENS, ...EXTRA_SCENES.map((x) => ({ ...x, ready: x.ready ?? ((p: Page) => p.locator('body')) }))];
const dup = ALL.map((s) => s.slug).filter((s, i, a) => a.indexOf(s) !== i);
if (dup.length) throw new Error(`장면 slug 중복: ${dup.join(', ')}`);

for (const screen of ALL) {
  test(screen.slug, async ({ page }, info) => {
    const c = info.project.metadata as Cond;
    const tag = `${c.name}__${screen.slug}`;
    const findings: Finding[] = [];
    const notes: string[] = [];
    const pngs: string[] = [];
    const examined: Record<string, number> = {};
    const add = (f: Finding, phase: string) => findings.push(applyAllow({ ...f, phase }, screen.slug, c.name));
    // 파일 이름 규칙 행 단추 묶음(DC-76 76-2): 좁은 레이아웃(폭 < 600 또는 아주 크게)이면 다음 줄, 아니면 입력칸과 같은 줄
    const sameLine = c.vp.width >= 600 && c.textScale !== 'x-large';
    page.on('pageerror', (e) => notes.push(`pageerror: ${e.message.slice(0, 200)}`));
    mkdirSync(join(OUT, 'raw'), { recursive: true });
    mkdirSync(join(OUT, 'png'), { recursive: true });

    await page.emulateMedia({ colorScheme: c.scheme, forcedColors: c.forced ? 'active' : 'none', contrast: c.contrast ?? 'no-preference', reducedMotion: 'reduce' });
    const app = makeApp(page);
    const env: Env = { name: c.name, vp: c.vp, scheme: c.scheme, forced: c.forced, contrast: c.contrast, os: 'windows' };
    const sc = scenarioFor(screen as Screen, env);
    sc.settings = { ...sc.settings, textScale: c.textScale ?? 'default' };
    let driven = true;
    await page.addInitScript(focusLogInit);
    // 흐름 점검(flows.ts, UI 개편 M5): 시간 흐름 장면은 열기 전에 가짜 시계를 건다
    const flow = FLOWS[screen.slug];
    if (flow?.clockAt) await page.clock.install({ time: flow.clockAt(Math.floor(Date.now() / 1000)) });
    if (screen.hook) await installHook(page, screen.hook);
    if (screen.init) await screen.init(page);
    // 나타나면 안 되는 행(라벨 글자)이 한 번이라도 붙으면 기록한다(장면 전 과정, 문서가 생기기 전부터)
    if (screen.neverRows) {
      await page.addInitScript((labels: string[]) => {
        const w = window as unknown as { __rowSeen: string[] };
        w.__rowSeen = [];
        const look = (n: Node) => {
          if (!(n instanceof Element)) return;
          for (const l of [n, ...n.querySelectorAll('.row-label')]) {
            const txt = l.classList?.contains('row-label') ? (l.textContent ?? '').trim() : '';
            if (txt && labels.includes(txt) && !w.__rowSeen.includes(txt)) w.__rowSeen.push(txt);
          }
        };
        new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(look))).observe(document, { childList: true, subtree: true });
      }, screen.neverRows);
    }
    if (screen.url) {
      // 갤러리: 가짜 백엔드 없이 연다. 글자 크기는 앱 설정 대신 같은 속성(data-text-scale)을 직접 건다
      await page.goto(screen.url);
      if (c.textScale) await page.evaluate((v) => document.documentElement.setAttribute('data-text-scale', v), c.textScale);
    } else await app.open(sc);
    try {
      await screen.drive?.(app, env);
      await screen.ready(page).first().waitFor({ timeout: LOADER_DELAY_MS + 5_000 });
      await page.evaluate(() => document.fonts.ready);
      await screen.settle?.(page, env);
      await settleAnimations(page);
    } catch (e) {
      driven = false;
      notes.push(`장면 준비 실패: ${(e as Error).message.split('\n')[0]}`);
    }

    // 8) 상태 칸 밀림(UI 개편 M6, DC-29 T29.1): 재고 → 불러오기 시작 → 불러오는 중 글까지 기다려 다시 잰다. 정적 점검은 그 뒤 상태에서
    if (screen.shift && driven) {
      try {
        const sh = screen.shift;
        const before = await page.evaluate(slotSnap, sh.slot);
        await sh.act(app, env);
        await sh.ready(page).first().waitFor({ timeout: LOADER_DELAY_MS + 5_000 });
        await settleAnimations(page);
        const after = await page.evaluate(slotSnap, sh.slot);
        examined['shift-slot'] = 1;
        for (const f of shiftSlot(before, after, sh.slot)) add(f, 'shift');
      } catch (e) {
        driven = false;
        notes.push(`밀림 단계 실패: ${(e as Error).message.split('\n')[0]}`);
      }
    }
    await page.evaluate(installHelpers);
    // 탐침(조사용): VERIFY_PROBE=<js 파일>이면 장면이 준비된 순간 그 식을 평가해 probe/<태그>.json과 PNG를 남긴다(판정에는 안 쓴다)
    if (process.env.VERIFY_PROBE) {
      mkdirSync(join(OUT, 'probe'), { recursive: true });
      const src = readFileSync(process.env.VERIFY_PROBE, 'utf8');
      const r = await page.evaluate((code) => (0, eval)(code), src).catch((e) => String(e));
      writeFileSync(join(OUT, 'probe', `${tag}.json`), JSON.stringify(r, null, 1));
      await shot(page, join(OUT, 'probe', `${tag}.png`));
    }
    const st: StaticResult = await page.evaluate(([oneLine, targets]) => window.__vf.staticChecks({ oneLine, targets }), [oneLineFor(c.vp.width), TARGETS] as const);
    Object.assign(examined, st.examined);

    // 1) 조건이 실제로 걸렸는가
    const want = { innerWidth: c.vp.width, innerHeight: c.vp.height, dpr: c.dpr, forced: !!c.forced, contrastMore: c.contrast === 'more', dark: c.scheme === 'dark', textScale: c.textScale ?? null };
    for (const [k, v] of Object.entries(want)) {
      const got = st.env[k as keyof typeof st.env];
      // forced에서는 prefers-color-scheme을 Chromium이 시스템 쪽으로 둔다: dark 판정은 forced가 아닐 때만 본다
      if (k === 'dark' && c.forced) continue;
      if (got !== v) add({ check: 'condition', kind: 'not-applied', sc: '-', selector: k, name: '', value: `기대 ${v} 실제 ${got}` }, 'base');
    }
    if (!driven) add({ check: 'condition', kind: 'scene-not-ready', sc: '-', selector: screen.slug, name: '', value: notes[notes.length - 1] }, 'base');

    // 2) 정적 + 2차 점검(겹침·고정 줄·토스트·잘림·글자 여백·비텍스트 대비·상태 구별) + axe
    for (const f of st.findings) add(f, 'base');
    await page.evaluate(installHelpers2);
    const st2: Static2Result = await page.evaluate(([targets, regions, dupVisible, settings, templateSameLine]) => window.__vf2.run({ targets, regions, dupVisible, settings, templateSameLine }), [TARGETS, REGIONS, DUP_VISIBLE, SETTINGS_SHAPE, sameLine] as const);
    for (const [k, v] of Object.entries(st2.examined)) examined[k] = v;
    for (const f of st2.findings) add(f, 'base');
    notes.push(...st2.notes);
    // clip/clamp(T86.5·T30.2): 글자를 키운 배율에서 줄 제한이 없어야 하는 제목
    const cf = await page.evaluate(clampFree, CLAMP_FREE);
    examined['clamp-free'] = cf.examined;
    for (const f of cf.findings) add(f, 'base');
    // 2.4.11: 장면이 끝난 뒤 지금 포커스(키보드 포커스 표시가 뜨는 것)가 화면 밖이거나 덮였는가(DF-21: 확대 뒤 '끝 시각' 칸이 화면 밖)
    const rest = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || !el.matches(':focus-visible')) return null;
      return window.__vf.focusInfo();
    });
    for (const p of rest?.problems.filter((q) => q.sc === '2.4.11') ?? []) {
      add({ check: 'focus-obscured', kind: `${p.kind}-at-rest`, sc: p.sc, selector: rest!.selector, name: rest!.name, value: `장면 끝의 포커스: ${p.value}` }, 'rest');
    }
    // (UI 개편 MG2) 장면 끝 포커스의 링 일부 잘림: 앱이 옮겨 둔 포커스(묻기 멈춤 뒤 [받기] 등)는 Tab 순회가 지나가 버리므로 여기서 잰다
    for (const p of rest?.problems.filter((q) => q.kind === 'ring-cut') ?? []) {
      add({ check: 'focus-visible', kind: 'ring-cut-at-rest', sc: p.sc, selector: rest!.selector, name: rest!.name, value: `장면 끝의 포커스: ${p.value}` }, 'rest');
    }
    // 쉬는 상태의 포커스 링이 스크롤 영역 끝에 일부(1~3변) 잘림: 요소 상자는 보여도 표시가 가려진다(M19b 리뷰 R1, 2.4.11·2.4.7).
    // 상자 자체가 화면 밖·덮임(위 offscreen·obscured-at-rest)이면 링 잘림은 그 결함에 들어 있어 따로 세지 않는다. MG2 ring-cut-at-rest(위)가
    // 이미 센 잘림도 다시 세지 않는다(MG2·M19b가 같은 결함을 따로 잡던 것을 합치며 하나로 맞춤)
    if (rest?.ringClip && !rest.problems.some((q) => q.sc === '2.4.11' || q.kind === 'ring-cut')) {
      add({ check: 'focus-obscured', kind: 'ring-clipped-at-rest', sc: '2.4.11', selector: rest.selector, name: rest.name, value: `장면 끝의 포커스 링 ${rest.ringClip.sides.join('·')} 변이 ${rest.ringClip.by}에 잘림` }, 'rest');
    }
    // 2′) forced 조건: 단추마다 :hover·:active·:focus-visible을 강제해 T11.2 시스템 색·Highlight 면 서명을 다시 본다(M2b 리뷰 D4).
    // 같은 발견(점검·종류·선택자)이 지금 상태에서 이미 나왔으면 다시 세지 않는다
    if (c.forced && driven) {
      try {
        const fs2 = await forcedStateChecks(page);
        Object.assign(examined, fs2.examined);
        const key = (f: Finding) => `${f.check}|${f.kind}|${f.selector}`;
        const known = new Set(findings.map(key));
        for (const f of fs2.findings) {
          if (known.has(key(f))) continue;
          known.add(key(f));
          add(f, 'state');
        }
      } catch (e) {
        notes.push(`상태 강제 점검 실패: ${(e as Error).message.split('\n')[0]}`);
      }
    }
    // 강제 색 값 모름 막대의 무늬 줄 수·0% 막대 무늬 없음(픽셀, UI 개편 T19.6)
    if (c.forced && driven) {
      try {
        const ps = await progressStripes(page);
        examined['progress-stripes'] = ps.examined;
        for (const f of ps.findings) add(f, 'base');
      } catch (e) {
        notes.push(`무늬 픽셀 점검 실패: ${(e as Error).message.split('\n')[0]}`);
      }
    }
    // 카드·불러오는 중이 떠 있는 빈 목록은 (b) inline 한 줄, 3단계 없음(UI 개편 DC-23 T23.6)
    if (EMPTY_B_SCENES.includes(screen.slug) && driven) {
      // 목록에 행이 있는 장면(card-worst: 받다 만 작업 하나)은 빈 상태가 아예 없어야 한다(app.md 구현 중 변경 179 ⑤)
      const ek = await emptyKind(page);
      examined['empty-kind'] = 1;
      if (ek) add(ek, 'base');
    }
    // 쿠키 펼침 행 탐침(UI 개편 DC-79 T79.1): 상태 글 자리·개수, 스위치 옆 글자, 입력칸 폭
    if (COOKIE_PROBE_SCENES.includes(screen.slug) && driven) {
      const cp = await cookieProbe(page, { label: t('dialog.legacy.item.cookies'), saved: t('settings.cookie.saved'), notSaved: t('settings.cookie.notSaved') });
      examined['cookie-probe'] = cp.examined;
      for (const f of cp.findings) add(f, 'base');
    }
    try {
      for (const f of await runAxe(page, HEADING_ORDER_SCENES.includes(screen.slug) ? ['heading-order'] : [])) add(f, 'base');
    } catch (e) {
      notes.push(`axe 실패: ${(e as Error).message.split('\n')[0]}`);
    }
    if (findings.some((f) => !f.allowed)) {
      const p = await shot(page, join(OUT, 'png', `${tag}.png`));
      if (p) pngs.push(p);
    }
    // 핵심 요소 한 장(검증 v2 visual3-4): 화면 가운데 요소를 보이게 스크롤해 찍고 스크롤을 되돌린다(다음 단계는 같은 자리에서 돈다)
    if (screen.core && driven) {
      await saveScroll(page, 'core');
      try {
        // 가운데로: 가장자리에 붙이면 고정 머리줄 밑에 위쪽 문맥(스위치 행)이 가려진다
        await screen.core(page).first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settleAnimations(page);
        const p = await shot(page, join(OUT, 'png', `${tag}__core.png`));
        if (p) pngs.push(p);
      } catch (e) {
        notes.push(`핵심 요소 촬영 실패: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await restoreScroll(page, 'core');
      }
    }

    // 7) 붙든 응답을 놓는다(자리 표시 → 실제 값). 순회 전에 해서 순회는 불러온 화면을 돈다
    if (screen.release && driven) {
      try {
        const before = await page.evaluate(() => window.__vf2.rows());
        for (const cmd of screen.release) await page.evaluate((c) => (window as unknown as { __cap: { release(x: string): void } }).__cap.release(c), cmd);
        await page.waitForFunction(() => ![...document.querySelectorAll('[aria-busy="true"]')].some((e) => !e.matches('button, .btn')), null, { timeout: 5_000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        await settleAnimations(page);
        const after = await page.evaluate(() => window.__vf2.rows());
        examined['load-shift'] = before.length;
        const exempt = LOAD_SHIFT_EXEMPT.filter((x) => x.cond.test(c.name)).map((x) => x.key);
        for (const f of loadShift(before, after, exempt)) add(f, 'release');
        const stuck = await page.evaluate(() => [...document.querySelectorAll('[aria-busy="true"]')].filter((e) => !e.matches('button, .btn')).map((e) => window.__vf.sel(e)));
        for (const sl of stuck) add({ check: 'a11y', kind: 'busy-stuck', sc: '4.1.3', selector: sl, name: '', value: '응답을 놓은 뒤에도 aria-busy="true"' }, 'release');
        if (screen.neverRows) {
          const seen = await page.evaluate(() => (window as unknown as { __rowSeen: string[] }).__rowSeen);
          for (const l of seen) add({ check: 'layout', kind: 'os-row', sc: '-', selector: '.row-label', name: l, value: '이 OS에서(또는 OS를 모르는 동안) 그리면 안 되는 행이 한 번 붙었다' }, 'release');
        }
      } catch (e) {
        notes.push(`놓기 단계 실패: ${(e as Error).message.split('\n')[0]}`);
      }
    }

    // 2.5) 막 누름(UI 개편 M9, DC-73 T73.3): 대화상자가 떠 있으면 상자 밖 막을 눌러도 열린 채이고 포커스가 상자 안에 남아야 한다
    try {
      const spot = await page.evaluate(() => {
        const d = [...document.querySelectorAll('[aria-modal="true"]')].find((x) => x.getBoundingClientRect().width > 0);
        if (!d) return null;
        const r = d.getBoundingClientRect();
        const vw = document.documentElement.clientWidth;
        const vh = document.documentElement.clientHeight;
        const pts: [number, number][] = [[2, vh - 2], [vw - 2, vh - 2], [2, 2], [vw - 2, 2]];
        const p = pts.find(([x, y]) => x < r.left - 1 || x > r.right + 1 || y < r.top - 1 || y > r.bottom + 1);
        return p ? { x: p[0], y: p[1], sel: window.__vf.sel(d) } : null;
      });
      if (spot) {
        await page.mouse.click(spot.x, spot.y);
        await settleAnimations(page);
        const st = await page.evaluate((s) => {
          const d = document.querySelector(s);
          return { open: !!d && d.getBoundingClientRect().width > 0, inside: !!d && d.contains(document.activeElement) };
        }, spot.sel);
        examined['scrim-click'] = 1;
        if (!st.open || !st.inside) add({ check: 'dialog', kind: 'scrim-click', sc: '2.4.3', selector: spot.sel, name: '', value: !st.open ? '막을 누르자 대화상자가 닫혔다' : '막을 누르자 포커스가 대화상자 밖으로 나갔다' }, 'base');
      }
    } catch (e) {
      notes.push(`막 누름 단계 실패: ${(e as Error).message.split('\n')[0]}`);
    }

    // 3)~5) 대화상자 첫 포커스·Tab 순회(표시·가려짐·가둠)·Esc
    const walk = await walkFocus(page, async () => {
      const p = await shot(page, join(OUT, 'png', `${tag}__focus.png`));
      if (p) pngs.push(p);
    });
    for (const f of walk.findings) findings.push(applyAllow(f, screen.slug, c.name));
    notes.push(...walk.notes);
    examined['focus-stops'] = walk.stops;
    // 작업 목록 Tab 정지점(UI 개편 DC-59 T59.2): 현재 행 + 그 행 단추만
    const lts = await listTabStops(page);
    for (const f of lts.findings) findings.push(applyAllow(f, screen.slug, c.name));
    examined['list-tab-stops'] = lts.examined;
    // 6) 토스트 장면
    if (screen.toastAction && driven) {
      try {
        // 앞 단계(포커스 순회)가 남긴 스크롤 자리는 실행마다 달라 sticky/cut이 3~13으로 흔들렸다(M2b 리뷰 넘김): 맨 위에서 시작한다
        await page.evaluate(() => document.querySelectorAll('*').forEach((e) => e.scrollTop > 0 && (e.scrollTop = 0)));
        await page.mouse.move(0, 0);
        await screen.toastAction(app);
        await page.locator('.notice-toast').first().waitFor();
        await settleAnimations(page);
        const t2: StaticResult = await page.evaluate(([oneLine, targets]) => window.__vf.staticChecks({ oneLine, targets }), [oneLineFor(c.vp.width), TARGETS] as const);
        const before = findings.length;
        // 토스트 전과 같은 발견(점검·종류·선택자)은 다시 세지 않는다
        const key = (f: Finding) => `${f.check}|${f.kind}|${f.selector}`;
        const known = new Set(findings.map(key));
        const t3: Static2Result = await page.evaluate(([targets, regions, dupVisible, settings, templateSameLine]) => window.__vf2.run({ targets, regions, dupVisible, settings, templateSameLine }), [TARGETS, REGIONS, DUP_VISIBLE, SETTINGS_SHAPE, sameLine] as const);
        for (const f of [...t2.findings, ...t3.findings]) if (!known.has(key(f))) add(f, 'toast');
        if (findings.slice(before).some((f) => !f.allowed)) {
          const p = await shot(page, join(OUT, 'png', `${tag}__toast.png`));
          if (p) pngs.push(p);
        }
      } catch (e) {
        notes.push(`토스트 단계 실패: ${(e as Error).message.split('\n')[0]}`);
      }
    }

    // 작업 행 제목 잘림 ↔ 메뉴 [제목 전체 보기](UI 개편 DC-56 T56.5). 메뉴를 열고 닫고 스크롤하므로 토스트 점검 뒤·흐름 점검 앞에 돌고, 스크롤을 되돌린다
    if (driven) {
      try {
        if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
        // 스크롤은 요소 참조째 맡겨 두고 되돌린다(문서 자체가 스크롤된 갤러리에서 빈 선택자 예외로 결과를 잃었다, M17h 리뷰 D3)
        await saveScroll(page, 'title-menu');
        try {
          const tm = await titleMenu(page, t('action.showTitle'));
          examined['title-menu'] = tm.examined;
          for (const f of tm.findings) add(f, 'menu');
        } finally {
          await restoreScroll(page, 'title-menu');
        }
      } catch (e) {
        notes.push(`제목 메뉴 점검 실패: ${(e as Error).message.split('\n')[0]}`);
      }
    }

    // 8) 흐름 점검(왕복·시간·포커스 잃음). 화면 상태를 바꾸므로 맨 끝에 돈다
    if (flow && driven) {
      try {
        const got = await flow.run(app, env);
        for (const f of got) add(f, 'flow');
        notes.push(`흐름 점검 돎: 발견 ${got.length}`);
      } catch (e) {
        notes.push(`흐름 점검 실패: ${(e as Error).message.split('\n')[0]}`);
        add({ check: 'flow', kind: 'error', sc: '-', selector: screen.slug, name: '', value: (e as Error).message.split('\n')[0].slice(0, 200) }, 'flow');
      }
    }

    const fails = findings.filter((f) => !f.allowed);
    writeFileSync(
      join(OUT, 'raw', `${tag}.json`),
      JSON.stringify({ scene: screen.slug, screen: screen.id, condition: c.name, driven, examined, failures: fails.length, findings, notes, pngs }, null, 1),
    );
    expect(fails.map((f) => `${f.check}/${f.kind} ${f.selector} ${f.value}`), `${tag} 점검 실패`).toEqual([]);
  });
}

export type { Screen };
