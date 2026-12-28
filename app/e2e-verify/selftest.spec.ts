// 음성 대조(고정 통과 방지): 합성 HTML에 결함을 일부러 넣고 점검이 그것을 잡는지, 결함 없는 쌍둥이는 잡지 않는지 본다.
// 점검 코드(page-checks.ts·focus-walk.ts)나 대상 목록(rules.ts)이 망가져 아무것도 못 잡게 되면 여기가 먼저 빨개진다.
import { expect, test, type Page } from '@playwright/test';
import { listTabStops, walkFocus } from './focus-walk';
import { forcedStateChecks } from './forced-states';
import { installHelpers, type Finding, type StaticResult } from './page-checks';
import { clampFree, installHelpers2, loadShift, shiftSlot, slotSnap, type SettingsShape, type Static2Result } from './layout-checks';
import { CLAMP_FREE, DUP_VISIBLE, ONE_LINE, oneLineFor, TARGETS } from './rules';
import { cookieProbe, countSwitches, emptyKind, progressStripes, restoreScroll, saveScroll, titleMenu } from './pixel-checks';
import { judgeTimedVisible } from './flows';

// 이 파일의 시험은 한 worker에서 차례로 돈다: 4 worker로 나눠 돌리면 포커스(:focus-visible)·비텍스트 시험이 가끔 다르게 나왔다(2026-12-16, 3/27 실패 → 다시 돌리면 통과)
test.describe.configure({ mode: 'default' });

const run = async (page: Page, html: string): Promise<StaticResult> => {
  await page.setContent(`<!doctype html><html><head><style>
    body{margin:0;font:16px/20px sans-serif}
    :focus-visible{outline:2px solid #0067df;outline-offset:2px}
  </style></head><body>${html}</body></html>`);
  await page.evaluate(installHelpers);
  return page.evaluate(([oneLine, targets]) => window.__vf.staticChecks({ oneLine, targets }), [ONE_LINE, TARGETS] as const);
};
const has = (fs: Finding[], check: string, kind: string, sel: RegExp) => fs.some((f) => f.check === check && f.kind === kind && sel.test(f.selector));

test.use({ viewport: { width: 320, height: 256 } });

test('넘침: 고정 층이 뷰포트를 넘으면 잡고, max-width로 줄인 쌍둥이는 잡지 않는다', async ({ page }) => {
  const r = await run(page, `<div style="position:fixed;inset:0;display:grid;place-items:center">
      <div class="bad" style="width:440px;max-width:calc(100% - 24px)">넓은 상자</div></div>
    <div style="position:fixed;inset:0;display:grid;place-items:center;pointer-events:none">
      <div class="good" style="width:min(440px,calc(100vw - 24px))">좁은 상자</div></div>`);
  expect(has(r.findings, 'overflow', 'fixed-x', /\.bad/)).toBe(true);
  expect(has(r.findings, 'overflow', 'fixed-x', /\.good/)).toBe(false);
  expect(r.examined.overflow).toBeGreaterThan(0);
});

// 아주 크게 320×231 D3 모양: 상자 max-height 안에서 제목·단추 줄은 줄지 않고 본문만 0으로 눌려 단추가 상자 밖으로 나간다(UI 개편 Y4)
const dialogHtml = (cls: string, boxStyle: string) => `<div style="position:fixed;inset:0;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center">
    <div class="${cls}" role="dialog" aria-modal="true" style="display:flex;flex-direction:column;width:280px;max-height:calc(100% - 40px);padding:20px;box-sizing:border-box;${boxStyle}">
      <h2 style="flex:none;margin:0;font-size:32px;line-height:40px">예전 설정을 가져올까요?</h2>
      <div class="${cls}-body" style="flex:1 1 auto;min-height:0;overflow-y:auto;margin-top:12px;line-height:24px">예전 버전에서 찾은 설정을 이 앱으로 옮겨요. 저장 위치와 받기 설정이 함께 옮겨져요.</div>
      <div style="flex:none;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:20px">
        <button class="${cls}-a" style="height:56px;font-size:26px">가져오기</button><button class="${cls}-b" style="height:56px;font-size:26px">나중에 하기</button>
      </div></div></div>`;

test('대화상자: 본문이 눌려 단추가 상자 밖으로 나가면 잡고, 상자째 스크롤하는 쌍둥이·넉넉한 창은 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 231 });
  const bad = await run(page, dialogHtml('bad', ''));
  expect(has(bad.findings, 'dialog', 'child-outside', /bad-[ab]/)).toBe(true);
  expect(has(bad.findings, 'dialog', 'scroll-collapsed', /bad-body/)).toBe(true);
  expect(bad.examined.dialog).toBeGreaterThan(0);
  // 고친 모양: 상자 전체가 스크롤, 본문은 흐름 안(좁은 레이아웃 layout.css)
  const good = await run(page, dialogHtml('good', 'overflow-y:auto').replace('flex:1 1 auto;min-height:0;overflow-y:auto', 'flex:none').replace('</h2>', '<span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">화면 읽기 전용 설명 문장</span></h2>'));
  // 화면 읽기 전용 글(.sr-only)은 눌린 스크롤 영역이 아니다
  expect(good.findings.filter((f) => f.check === 'dialog')).toEqual([]);
  // 넉넉한 창에서는 고치기 전 모양도 결함이 아니다(본문만 스크롤하는 기본 레이아웃)
  await page.setViewportSize({ width: 720, height: 520 });
  const roomy = await run(page, dialogHtml('roomy', ''));
  expect(roomy.findings.filter((f) => f.check === 'dialog')).toEqual([]);
});

test('넘침: 문서 가로 스크롤을 잡는다', async ({ page }) => {
  const r = await run(page, `<div style="width:600px">넓은 본문</div>`);
  expect(has(r.findings, 'overflow', 'doc-scroll', /html|body/)).toBe(true);
});

test('한 줄: 좁은 퍼센트 칸의 감김과 버튼 라벨 넘침을 잡고, 넉넉한 쌍둥이는 잡지 않는다', async ({ page }) => {
  const r = await run(page, `
    <span class="job-pct bad-pct" style="display:inline-block;width:20px;font-size:24px;line-height:30px;overflow-wrap:anywhere">57%</span>
    <span class="job-pct good-pct" style="display:inline-block;white-space:nowrap">57%</span>
    <button class="btn bad-btn" style="width:40px;white-space:nowrap;overflow:visible">아주 긴 라벨</button>
    <button class="btn good-btn">짧음</button>`);
  expect(has(r.findings, 'one-line', 'wrap', /bad-pct/)).toBe(true);
  expect(has(r.findings, 'one-line', 'spill', /bad-btn/)).toBe(true);
  expect(r.findings.some((f) => /good-/.test(f.selector) && f.check === 'one-line')).toBe(false);
});

// B6 제목 한 줄(C-f1-1, UI 개편 F2-M4): 창 폭 720 이상에서만 대상이다(320에서는 감겨도 된다)
test('한 줄(넓은 창): 감긴 B6 제목을 720에서 잡고, 한 줄 쌍둥이와 320 목록은 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const html = `<div data-banner-kind="crash"><div class="notice notice-banner"><div class="notice-text"><p class="notice-title bad-title" style="width:120px;margin:0">지난번에 앱이 갑자기 꺼졌어요</p></div></div></div>
    <div data-banner-kind="crash"><div class="notice notice-banner"><div class="notice-text"><p class="notice-title good-title" style="margin:0">지난번에 앱이 갑자기 꺼졌어요</p></div></div></div>`;
  await page.setContent(`<!doctype html><html><head><style>body{margin:0;font:16px/20px sans-serif}</style></head><body>${html}</body></html>`);
  await page.evaluate(installHelpers);
  const wide: StaticResult = await page.evaluate(([oneLine, targets]) => window.__vf.staticChecks({ oneLine, targets }), [oneLineFor(720), TARGETS] as const);
  expect(has(wide.findings, 'one-line', 'wrap', /bad-title/)).toBe(true);
  expect(has(wide.findings, 'one-line', 'wrap', /good-title/)).toBe(false);
  const narrow: StaticResult = await page.evaluate(([oneLine, targets]) => window.__vf.staticChecks({ oneLine, targets }), [oneLineFor(320), TARGETS] as const);
  expect(narrow.findings.some((f) => /title/.test(f.selector) && f.check === 'one-line')).toBe(false);
});

test('한 줄: 단추 안 말줄임 상자가 글 전체를 품으면 넘침이 아니고, 말줄임 없는 안쪽 상자는 넘침으로 잡는다(계정 단추, UI 개편 M5)', async ({ page }) => {
  const r = await run(page, `
    <button class="btn ell-good" style="display:flex;width:60px;min-width:0;white-space:nowrap;overflow:visible"><span style="display:block;min-width:0;overflow:hidden;text-overflow:ellipsis">아주 긴 채널 이름</span></button>
    <button class="btn ell-bad" style="display:flex;width:60px;min-width:0;white-space:nowrap;overflow:visible"><span style="display:block">아주 긴 채널 이름</span></button>`);
  expect(has(r.findings, 'one-line', 'spill', /ell-bad/)).toBe(true);
  expect(has(r.findings, 'one-line', 'spill', /ell-good/)).toBe(false);
});

test('forced: HighlightText 글자가 Canvas 받침 위에 오면 잡고, forced-color-adjust: none 쌍둥이는 잡지 않는다', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run(page, `
    <button class="bad" style="background:Highlight;color:HighlightText">받기</button>
    <button class="good" style="forced-color-adjust:none;background:Highlight;color:HighlightText">받기</button>
    <p class="plain">보통 글자</p>`);
  expect(has(r.findings, 'forced-text', 'backplate', /\.bad/)).toBe(true);
  expect(r.findings.some((f) => f.check === 'forced-text' && /\.good|\.plain/.test(f.selector))).toBe(false);
});

test('forced: forced-color-adjust: none 요소의 작성자 색을 잡고, 시스템 색만 쓰는 쌍둥이는 잡지 않는다(T11.2)', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run(page, `
    <button style="background:Highlight;color:HighlightText"><span class="bad" style="forced-color-adjust:none;color:#3355aa">받기</span></button>
    <button style="background:Highlight;color:HighlightText"><span class="good" style="forced-color-adjust:none;color:inherit">받기</span></button>`);
  expect(has(r.findings, 'forced-text', 'system-only', /\.bad/)).toBe(true);
  expect(has(r.findings, 'forced-text', 'system-only', /\.good/)).toBe(false);
});

test('forced: 막힌 주 단추가 Highlight 면이면 잡고, Canvas·GrayText 쌍둥이와 불러오는 중(Highlight)은 잡지 않는다(T11.7)', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run(page, `
    <style>.btn-primary{border:1px solid ButtonText;background:Highlight;color:HighlightText}
      .ok[aria-disabled="true"]:not([aria-busy="true"]){background:Canvas;border-color:GrayText;color:GrayText}</style>
    <button class="btn-primary bad" aria-disabled="true">받기</button>
    <button class="btn-primary ok good" aria-disabled="true">받기</button>
    <button class="btn-primary ok busy" aria-disabled="true" aria-busy="true">받기</button>
    <button class="btn-primary ok on">받기</button>`);
  expect(has(r.findings, 'forced-text', 'primary-signature', /\.bad/)).toBe(true);
  expect(r.findings.some((f) => f.kind === 'primary-signature' && /\.(good|busy|on)/.test(f.selector))).toBe(false);
});

test('forced 상태 강제: 올림·눌림에 Highlight 면을 잃는 켜진 토글과 none 라벨의 작성자 색을 잡고, 상태 규칙을 다시 적은 쌍둥이는 잡지 않는다(T11.2, M2b 리뷰 D4)', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  // bad: 보통 hover·active 규칙(0,4,0)이 forced 켜짐 규칙(0,3,0)을 이겨 면이 Canvas가 된다(리뷰 D1의 모양)
  // good: forced 블록에 :hover·:active를 다시 적었다. lbl-bad: none 라벨 상자가 hover에서 작성자 색을 받는다
  await run(page, `<style>
    .icon-btn{border:1px solid ButtonText;width:32px;height:32px;transition:background-color 20s linear}
    .icon-btn:not([disabled]):not([aria-disabled="true"]):hover{background:#eeeeee}
    .icon-btn:not([disabled]):not([aria-disabled="true"]):active{background:#dddddd}
    .icon-btn[aria-pressed="true"]:not([disabled],[aria-disabled="true"]){background:Highlight;color:HighlightText}
    .good[aria-pressed="true"]:not([disabled],[aria-disabled="true"]):hover,
    .good[aria-pressed="true"]:not([disabled],[aria-disabled="true"]):active{background:Highlight;color:HighlightText}
    .btn-label{forced-color-adjust:none;color:ButtonText}
    .lbl-bad:hover .btn-label{color:#3355aa}
  </style>
    <button class="icon-btn bad" aria-pressed="true" aria-label="보기">◎</button>
    <button class="icon-btn good" aria-pressed="true" aria-label="보기">◎</button>
    <button class="btn lbl-bad"><span class="btn-label">받기</span></button>
    <button class="btn lbl-good"><span class="btn-label">받기</span></button>`);
  const r = await forcedStateChecks(page);
  expect(r.examined['forced-state-targets']).toBe(4);
  expect(r.examined['forced-state-face-hover']).toBe(2);
  for (const st of ['hover', 'active']) {
    expect(r.findings.some((f) => f.kind === 'state-signature' && /\.bad/.test(f.selector) && f.value.startsWith(`[${st}]`)), st).toBe(true);
  }
  expect(r.findings.some((f) => f.kind === 'state-signature' && f.value.startsWith('[focus-visible]') && /\.bad/.test(f.selector))).toBe(false);
  expect(r.findings.some((f) => /\.good|lbl-good/.test(f.selector))).toBe(false);
  expect(r.findings.some((f) => f.kind === 'system-only' && f.value.startsWith('[hover]'))).toBe(true);
  // 끝나면 강제와 표지가 풀린다
  expect(await page.locator('[data-vf-st]').count()).toBe(0);
  expect(await page.locator('.bad').evaluate((e) => e.matches(':hover'))).toBe(false);
});

test('forced: 진행 중인 색 전환은 끝난 상태로 잰다(전환 중간의 흰 면을 잡지 않음), 끝난 상태가 틀리면 잡는다', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setContent(`<!doctype html><html><head><style>
    .btn-primary{transition:background-color 20s linear;border:1px solid ButtonText;background:Canvas;color:HighlightText}
    .btn-primary.on{background:Highlight}
  </style></head><body><button class="btn-primary good">받기</button><button class="btn-primary bad">받기</button></body></html>`);
  await page.evaluate(installHelpers);
  await page.evaluate(() => {
    document.querySelector('.good')!.getBoundingClientRect();
    document.querySelector('.good')!.classList.add('on');
  });
  const r = await page.evaluate(([oneLine, targets]) => window.__vf.staticChecks({ oneLine, targets }), [ONE_LINE, TARGETS] as const);
  expect(has(r.findings, 'forced-text', 'primary-signature', /\.good/)).toBe(false);
  expect(has(r.findings, 'forced-text', 'primary-signature', /\.bad/)).toBe(true);
});

test('forced: 포커스 링이 작성자 색이거나 offset이 없으면 잡고, Highlight 2px·2px 쌍둥이는 잡지 않는다(T11.6)', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await run(page, `<style>@media (forced-colors: active){ .good:focus-visible{outline:2px solid Highlight;outline-offset:2px} .bad:focus-visible{outline:2px solid Highlight;outline-offset:0} }</style>
    <button class="good" style="margin:20px">좋은 링</button><button class="bad" style="margin:20px">붙은 링</button>`);
  const w = await walkFocus(page);
  expect(has(w.findings, 'focus-visible', 'forced-ring', /\.bad/)).toBe(true);
  expect(has(w.findings, 'focus-visible', 'forced-ring', /\.good/)).toBe(false);
});

test('forced: forced가 아니면 이 점검은 돌지 않는다', async ({ page }) => {
  const r = await run(page, `<button style="background:Highlight;color:HighlightText">받기</button>`);
  expect(r.examined['forced-text']).toBeUndefined();
});

test('대상 크기: 붙은 작은 대상은 잡고, 홀로 떨어진 작은 대상(간격 예외)과 24px 대상은 잡지 않는다', async ({ page }) => {
  const r = await run(page, `
    <button class="bad1" style="position:absolute;left:10px;top:10px;width:16px;height:16px;padding:0"></button>
    <button class="bad2" style="position:absolute;left:28px;top:10px;width:16px;height:16px;padding:0"></button>
    <button class="lone" style="position:absolute;left:200px;top:200px;width:16px;height:16px;padding:0"></button>
    <button class="big" style="position:absolute;left:100px;top:100px;width:24px;height:24px;padding:0"></button>`);
  expect(has(r.findings, 'target-size', 'small', /bad1/)).toBe(true);
  expect(has(r.findings, 'target-size', 'small', /bad2/)).toBe(true);
  expect(r.findings.some((f) => f.check === 'target-size' && /lone|big/.test(f.selector))).toBe(false);
});

test('포커스: 링을 끈 버튼과 고정 막에 덮인 버튼을 잡고, 보통 버튼은 잡지 않는다', async ({ page }) => {
  await run(page, `
    <button class="ok" style="margin:20px">보통</button>
    <button class="noring" style="margin:20px;outline:none!important">링 없음</button>
    <div style="box-shadow:0 0 4px #000"><button class="shadowparent" style="outline:none!important">그림자 부모</button></div>
    <style>.fw:has(input:focus-visible){outline:2px solid #0067df} .fw input:focus-visible{outline-color:transparent}</style>
    <div class="fw" style="display:inline-block;margin:8px"><input class="wrapped" aria-label="겉 상자 링"></div>
    <button class="under" style="position:absolute;left:20px;top:150px">덮임</button>
    <div style="position:fixed;left:0;top:130px;width:320px;height:80px;background:#eee">고정 막</div>`);
  const w = await walkFocus(page);
  expect(has(w.findings, 'focus-visible', 'no-indicator', /noring/)).toBe(true);
  expect(has(w.findings, 'focus-obscured', 'obscured', /under/)).toBe(true);
  // 조상의 늘 있는 그림자는 표시로 치지 않는다
  expect(has(w.findings, 'focus-visible', 'no-indicator', /shadowparent/)).toBe(true);
  // 겉 상자가 :has(:focus-visible)로 그리는 링은 표시로 친다
  expect(w.findings.some((f) => /\.ok|wrapped/.test(f.selector))).toBe(false);
  expect(w.stops).toBe(5);
});

// (UI 개편 MG2) 링(offset 2 + 굵기 2)이 스크롤 영역 끝에서 잘린다: 단추 상자는 다 보이면 키보드 포커스가 스크롤하지 않고,
// 앱의 scrollIntoView({ block: 'nearest' })도 상자 끝을 영역 끝에 맞춘다. 링 두께만큼 scroll-margin을 둔 쌍둥이는 두 경우 모두
// 링 자리까지 스크롤해 잡지 않는다(Chromium 실측: 미리 끝에 붙은 단추에 focus()하면 scroll-margin만큼 옮긴다). 뷰포트 끝에 걸린 링도 같은 점검이다
const ringCutHtml = (cls: string, margin: string) => `<style>.${cls} button{scroll-margin:${margin}}</style>
  <div class="${cls}" style="height:120px;overflow-y:auto;margin:8px;padding:0 8px 8px">
    <div style="height:300px"></div><button class="${cls}-a">아래 단추</button><div style="height:300px"></div>
    <button class="${cls}-b">끝 단추</button><div style="height:300px"></div><button class="${cls}-c">맞춘 단추</button>
  </div>`;
/** 첫 단추(-a)의 아랫변을 영역 아랫변에 딱 붙여 둔다(사용자가 그만큼 스크롤해 둔 자리) */
const flushFirst = (page: Page, cls: string) =>
  page.evaluate((c) => {
    const s = document.querySelector<HTMLElement>(`.${c}`)!;
    const a = document.querySelector<HTMLElement>(`.${c}-a`)!;
    s.scrollTop = 0;
    s.scrollTop = a.getBoundingClientRect().bottom - s.getBoundingClientRect().bottom;
  }, cls);
/** 앱이 하듯 포커스를 옮기고 가까운 끝으로 스크롤(-c), 그 자리의 focusInfo */
const programmatic = (page: Page, cls: string) =>
  page.evaluate((c) => {
    const el = document.querySelector<HTMLElement>(`.${c}-c`)!;
    document.querySelector<HTMLElement>(`.${c}`)!.scrollTop = 0;
    el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    el.scrollIntoView({ block: 'nearest' });
    return window.__vf.focusInfo().problems.map((p) => p.kind);
  }, cls);

test('포커스: 스크롤 영역 끝에 닿은 단추의 링 일부 잘림을 잡고, scroll-margin 쌍둥이·네 변 잘림은 이 종류로 잡지 않는다(UI 개편 MG2)', async ({ page }) => {
  await run(page, ringCutHtml('bad', '0'));
  await flushFirst(page, 'bad');
  const bad = await walkFocus(page);
  expect(has(bad.findings, 'focus-visible', 'ring-cut', /bad-a/)).toBe(true);
  expect(await programmatic(page, 'bad')).toContain('ring-cut');
  await run(page, ringCutHtml('good', '4px'));
  await flushFirst(page, 'good');
  const good = await walkFocus(page);
  expect(good.findings.filter((f) => f.kind === 'ring-cut')).toEqual([]);
  expect(good.stops).toBe(3);
  expect(await programmatic(page, 'good')).not.toContain('ring-cut');
  // 뷰포트 아래 끝에 걸린 링(문서 스크롤 없음): 요소는 다 보이지만 링 아래가 창 밖
  await run(page, `<button class="vp" style="position:fixed;left:20px;bottom:0;height:30px">창 끝</button>`);
  const vp = await walkFocus(page);
  expect(has(vp.findings, 'focus-visible', 'ring-cut', /\.vp/)).toBe(true);
  // 요소 + 링이 스크롤 영역의 보이는 높이(scroll-padding 뺌)보다 크면 그 축 링 잘림은 어떤 스크롤로도 못 고친다: 세지 않는다.
  // 같은 크기 단추가 띠 안에 들어가는 쌍둥이(padding 없음)는 영역 끝에 붙여 두면 잡는다
  await run(page, `<div class="tall" style="height:120px;overflow-y:auto;margin:8px;padding:0 8px;scroll-padding-bottom:40px"><div style="height:20px"></div><button class="tall-a" style="height:80px">큰 단추</button><div style="height:200px"></div></div>
    <div class="fit" style="height:120px;overflow-y:auto;margin:8px;padding:0 8px"><div style="height:300px"></div><button class="fit-a" style="height:80px">큰 단추</button><div style="height:200px"></div></div>`);
  await page.evaluate(() => {
    const t = document.querySelector<HTMLElement>('.tall')!;
    t.scrollTop = 30;
    const f = document.querySelector<HTMLElement>('.fit')!;
    const b = document.querySelector<HTMLElement>('.fit-a')!;
    f.scrollTop = b.getBoundingClientRect().bottom - f.getBoundingClientRect().bottom;
  });
  const tall = await walkFocus(page);
  expect(has(tall.findings, 'focus-visible', 'ring-cut', /tall-a/)).toBe(false);
  expect(has(tall.findings, 'focus-visible', 'ring-cut', /fit-a/)).toBe(true);
  // 네 변 모두 잘림은 ring-clipped 한 종류로만 센다
  await run(page, `<div style="overflow:hidden;width:60px;height:24px;margin:20px"><button class="all" style="width:60px;height:24px">꽉 찬 단추</button></div>`);
  const all = await walkFocus(page);
  expect(has(all.findings, 'focus-visible', 'ring-clipped', /\.all/)).toBe(true);
  expect(has(all.findings, 'focus-visible', 'ring-cut', /\.all/)).toBe(false);
});

// M19b 리뷰 R1: 저장 실패 뒤 scrollIntoView가 상자만 맞춰 링 윗변이 스크롤 영역 위 끝(고정 머리 줄 밑)에 잘렸다. 쉬는 상태 점검(verify.spec
// focus-obscured/ring-clipped-at-rest)이 쓰는 ringClip이 그 모양을 잡고, 링 폭만큼 여유를 둔 쌍둥이는 잡지 않는다
test('포커스 링 일부 잘림: 스크롤 영역 위 끝에 붙은 단추는 ringClip(top), 링 폭 여유를 둔 쌍둥이는 없음', async ({ page }) => {
  await run(page, `
    <div class="sc" style="height:80px;overflow-y:auto"><div style="height:300px"><button class="flush" style="display:block;margin-left:8px">붙음</button></div></div>
    <div class="sc" style="height:80px;overflow-y:auto"><div style="height:300px;padding-top:4px"><button class="roomy" style="display:block;margin-left:8px">여유</button></div></div>`);
  const ring = async (cls: string) => {
    await page.keyboard.press('Shift');
    await page.locator(cls).evaluate((el) => (el as HTMLElement).focus());
    return page.evaluate(() => window.__vf.focusInfo());
  };
  const bad = await ring('.flush');
  expect(bad.focusVisible).toBe(true);
  expect(bad.ringClip?.sides).toEqual(['top']);
  const good = await ring('.roomy');
  expect(good.focusVisible).toBe(true);
  expect(good.ringClip).toBeUndefined();
});

test('대화상자: 가두지 않고 Esc도 받지 않는 모달은 잡는다', async ({ page }) => {
  await run(page, `<button class="opener">열기</button>
    <div role="dialog" aria-modal="true" class="leaky"><button class="in1">확인</button><button class="in2">취소</button></div>`);
  await page.locator('.opener').focus();
  await page.locator('.in1').focus();
  const w = await walkFocus(page);
  expect(w.findings.some((f) => f.check === 'dialog' && f.kind === 'trap')).toBe(true);
  expect(w.findings.some((f) => f.check === 'dialog' && f.kind === 'esc')).toBe(true);
});

test('대화상자: 가두고 Esc로 닫고 여는 요소로 돌려주는 모달은 통과한다', async ({ page }) => {
  await run(page, `<button class="opener">열기</button>
    <div role="dialog" aria-modal="true" class="tight"><button class="in1">확인</button><button class="in2">취소</button></div>
    <script>
      const d = document.querySelector('.tight'), o = document.querySelector('.opener');
      d.addEventListener('keydown', (e) => {
        const b = [...d.querySelectorAll('button')];
        if (e.key === 'Tab') { e.preventDefault(); const i = b.indexOf(document.activeElement); b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length].focus(); }
        if (e.key === 'Escape') { d.remove(); o.focus(); }
      });
    </script>`);
  await page.locator('.opener').focus();
  await page.locator('.in1').focus();
  const w = await walkFocus(page);
  expect(w.findings.filter((f) => f.check === 'dialog')).toEqual([]);
});

// ───────── 2차 점검(layout-checks.ts) 음성 대조 ─────────
const run2 = async (page: Page, html: string, css = ''): Promise<Static2Result> => {
  await page.setContent(`<!doctype html><html><head><style>
    body{margin:0;font:16px/20px system-ui, 'Malgun Gothic', sans-serif}
    :focus-visible{outline:2px solid #0067df;outline-offset:2px}
    ${css}
  </style></head><body>${html}</body></html>`);
  await page.evaluate(installHelpers);
  await page.evaluate(installHelpers2);
  return page.evaluate((targets) => window.__vf2.run({ targets }), TARGETS);
};
const hit = (r: Static2Result, check: string, kind: string, sel: RegExp) => r.findings.some((f) => f.check === check && f.kind === kind && sel.test(f.selector));

test('겹침: 위치선(pointer-events: none)이 글자를 덮거나 상자가 단추 가운데를 덮으면 잡고, 옆에 둔 쌍둥이는 잡지 않는다', async ({ page }) => {
  const r = await run2(page, `
    <div style="position:relative;height:40px"><span class="bad-label">1:15:00</span>
      <div style="position:absolute;left:10px;top:0;width:3px;height:30px;background:#0067df;pointer-events:none"></div></div>
    <div style="position:relative;height:40px"><span class="good-label">1:15:00</span>
      <div style="position:absolute;left:120px;top:0;width:3px;height:30px;background:#0067df;pointer-events:none"></div></div>
    <div style="position:relative;height:40px"><button class="bad-btn" style="width:120px">눌러 주세요</button>
      <div style="position:absolute;left:40px;top:0;width:40px;height:40px;background:#fff"></div></div>
    <div style="position:relative;height:40px"><button class="good-btn" style="width:120px">눌러 주세요</button>
      <div style="position:absolute;left:160px;top:0;width:40px;height:40px;background:#fff"></div></div>`);
  expect(hit(r, 'overlap', 'text-covered', /bad-label/)).toBe(true);
  expect(hit(r, 'overlap', 'control-covered', /bad-btn/)).toBe(true);
  expect(r.findings.some((f) => f.check === 'overlap' && /good-/.test(f.selector))).toBe(false);
});

test('겹침: 스크롤 영역 가장자리에 일부만 남은 줄은 재지 않고, 스크롤 영역 안에서 통째로 보이는 줄은 잰다', async ({ page }) => {
  // 줄 간격 10px에 16px 글자: 글자 상자가 다음 줄과 겹친다. 위로 7px 밀린 첫 줄(clip-top)은 스크롤 상태라 재지 않는다.
  // 쌍둥이(covered): 같은 스크롤 영역 안에서 통째로 보이는 줄을 위치 지정 상자가 덮으면 그대로 잡는다
  const tight = '<p style="margin:0;font:16px/10px system-ui;width:60px"><span class="clip-top">첫째줄</span><br><span>둘째줄</span><br><span>셋째줄</span></p>';
  await run2(
    page,
    `<div class="sc-a" style="height:60px;overflow:auto;margin-bottom:8px">${tight}<div style="height:200px"></div></div>` +
      `<div style="height:60px;overflow:auto;position:relative"><p style="margin:0"><span class="covered">덮이는 글자 줄</span></p>` +
      `<div style="position:absolute;left:4px;top:0;width:40px;height:20px;background:#fff"></div><div style="height:200px"></div></div>`,
  );
  await page.evaluate(() => {
    (document.querySelector('.sc-a') as HTMLElement).scrollTop = 7;
  });
  const r = await page.evaluate((targets) => window.__vf2.run({ targets }), TARGETS);
  expect(hit(r, 'overlap', 'text-covered', /clip-top/)).toBe(false);
  expect(hit(r, 'overlap', 'text-covered', /covered/)).toBe(true);
});

test('겹침: 뷰포트를 덮는 덮개가 통째로 덮은 것은 세지 않고, 덮개의 점선이 가로지른 글자는 잡는다', async ({ page }) => {
  const r = await run2(
    page,
    `<p class="crossed" style="margin:0;padding-top:2px">가로지르는 글자 줄</p><p class="under" style="margin-top:80px">덮개 아래 글자</p>
     <div class="ov" style="position:fixed;inset:0"></div>`,
    `.ov::before{content:'';position:absolute;left:8px;right:8px;top:10px;bottom:8px;border:2px dashed #0067df}`,
  );
  expect(hit(r, 'overlap', 'text-covered', /crossed/)).toBe(true);
  expect(hit(r, 'overlap', 'text-covered', /under/)).toBe(false);
  // 불투명 덮개가 통째로 덮은 글자는 의도한 덮개다
  const full = await run2(page, '<p class="hidden-under" style="margin-top:80px">덮개 아래 글자</p><div style="position:fixed;inset:0;background:#fff"></div>');
  expect(full.findings.some((f) => f.check === 'overlap')).toBe(false);
});

test('고정 줄: 붙은 머리·바닥 줄이 높이의 절반 넘게 먹으면 잡고, 얇은 쌍둥이는 잡지 않는다', async ({ page }) => {
  const page2 = async (h: number) =>
    run2(page, `<div class="sc" style="height:256px;overflow:auto"><div style="position:sticky;top:0;height:${h}px;background:#eee">머리</div>
      <p style="height:600px">긴 내용</p><div style="position:sticky;bottom:0;height:${h}px;background:#eee">바닥</div></div>`);
  expect(hit(await page2(70), 'sticky', 'budget', /\.sc/)).toBe(true);
  expect(hit(await page2(30), 'sticky', 'budget', /\.sc/)).toBe(false);
  // 바깥 영역을 내려야 보이는(지금 뷰포트 밖) 안쪽 스크롤 영역은 띠를 재지 않는다
  const below = await run2(page, `<div style="height:300px"></div><div class="inner" style="height:80px;overflow:auto"><div style="position:sticky;top:0;height:60px;background:#eee">머리</div><p style="height:400px">긴 내용</p></div>`);
  expect(hit(below, 'sticky', 'budget', /\.inner/)).toBe(false);
  // 윗부분만 뷰포트에 걸린 안쪽 영역: 바깥(문서)을 더 내릴 수 있으면 내린 자리에서 잰다(잡지 않음). 바깥이 더 못 내려가면 잡는다
  const peek = await run2(page, `<div style="height:220px"></div><div class="peek" style="height:200px;overflow:auto"><p style="height:400px">긴 내용</p></div><div style="height:300px"></div>`);
  expect(hit(peek, 'sticky', 'budget', /\.peek/)).toBe(false);
  const stuck = await run2(page, `<div style="height:256px;overflow:hidden"><div style="height:220px"></div><div class="stuck" style="height:200px;overflow:auto"><p style="height:400px">긴 내용</p></div></div>`);
  expect(hit(stuck, 'sticky', 'budget', /\.stuck/)).toBe(true);
  // 높이 상한으로 스크롤하는 업데이트 배너 자리(⑭, data-banner-slot + data-overflow)는 내용 스크롤 영역이 아니다. 쌍둥이: 표지가 없으면 잡는다
  const slot = (mark: string) =>
    run2(page, `<div style="height:256px;overflow:hidden"><div class="cap" ${mark} style="height:90px;overflow:auto"><p style="height:300px">배너 글</p></div><p style="height:400px">본문</p></div>`);
  expect(hit(await slot('data-banner-slot data-overflow'), 'sticky', 'budget', /\.cap/)).toBe(false);
  expect(hit(await slot(''), 'sticky', 'budget', /\.cap/)).toBe(true);
});

test('고정 줄: 위에 붙은 줄의 아랫변이 글자 줄을 가로지르면 잡고, 줄 아래에서 시작하는 글자는 잡지 않는다', async ({ page }) => {
  const at = async (scroll: number) => {
    await run2(page, `<div class="sc" style="height:256px;overflow:auto"><div style="position:sticky;top:0;height:40px;background:#eee">머리</div>
      <p class="line" style="margin:0;padding-top:60px;line-height:20px">반쯤 가려질 글자 줄</p><p style="height:600px"></p></div>`);
    return page.evaluate((s) => {
      document.querySelector('.sc')!.scrollTop = s;
      return window.__vf2.run({ targets: 'button' });
    }, scroll);
  };
  // 머리 줄(40px)도 흐름 안에 있어 글자 줄은 100px에서 시작한다: 75만큼 내리면 25~45로 머리 줄 아랫변(40)에 걸친다
  expect(hit(await at(75), 'sticky', 'cut', /\.line/)).toBe(true);
  expect(hit(await at(0), 'sticky', 'cut', /\.line/)).toBe(false);
});

test('스크롤 영역 위끝: 흐름 안 툴바 밑에서 포커스 칸의 라벨 글줄 가운데가 잘리면 잡고, 줄이 다 밖·다 안이거나 포커스의 글이 아니면 잡지 않는다(MG2 덧붙임)', async ({ page }) => {
  const at = async (scroll: number, focus = true) => {
    await run2(page, `<div style="display:flex;flex-direction:column;height:231px"><header style="height:44px;flex:none;background:#eee">툴바</header>
      <main class="m" style="flex:1;min-height:0;overflow-y:auto"><label class="lab" for="u" style="display:block;margin:0;padding-top:10px;line-height:20px">치지직 영상 주소</label><input id="u"><p style="height:600px"></p></main></div>`);
    return page.evaluate(([s, f]) => {
      if (f) (document.getElementById('u') as HTMLInputElement).focus({ preventScroll: true });
      document.querySelector('.m')!.scrollTop = s as number;
      return window.__vf2.run({ targets: 'button' });
    }, [scroll, focus] as const);
  };
  // 글자 줄은 영역 안 10~30: 17만큼 올리면 -7~13으로 영역 위끝(0)에 걸친다. 30이면 다 밖, 0이면 다 안
  expect(hit(await at(17), 'sticky', 'cut-edge', /\.lab/)).toBe(true);
  expect(hit(await at(30), 'sticky', 'cut-edge', /\.lab/)).toBe(false);
  expect(hit(await at(0), 'sticky', 'cut-edge', /\.lab/)).toBe(false);
  // 포커스가 없으면(사용자가 둔 아무 스크롤 자리) 보지 않는다
  expect(hit(await at(17, false), 'sticky', 'cut-edge', /\.lab/)).toBe(false);
});

test('막힌 이유: aria-describedby 이유가 바닥 고정 줄에 덮이면 잡고, 보이는 쌍둥이는 잡지 않는다', async ({ page }) => {
  const r = await run2(page, `<div style="height:256px;overflow:auto"><p style="height:190px;margin:0"></p>
      <p id="why1" style="margin:0">이름을 넣으면 받을 수 있어요</p><p style="height:400px"></p>
      <div style="position:sticky;bottom:0;height:60px;background:#fff"><button class="bad" aria-disabled="true" aria-describedby="why1">받기</button></div></div>`);
  expect(hit(r, 'sticky', 'reason-hidden', /\.bad/)).toBe(true);
  const g = await run2(page, `<p id="why2">이름을 넣으면 받을 수 있어요</p><button class="good" aria-disabled="true" aria-describedby="why2">받기</button>`);
  expect(hit(g, 'sticky', 'reason-hidden', /\.good/)).toBe(false);
  // 조작도 가운데가 화면 안이어야 센다: 화면 아래 끝에 윗변만 걸친 막힌 단추(이유는 그 아래 화면 밖)는 잡지 않고, 가운데가 보이는 쌍둥이는 잡는다
  const edge = async (top: number) =>
    run2(page, `<div style="position:absolute;left:0;top:${top}px"><button class="edge" style="height:36px" aria-disabled="true" aria-describedby="why3">받기</button>
      <p id="why3" style="margin:0">이름을 넣으면 받을 수 있어요</p></div><div style="height:2000px"></div>`);
  const vh = await page.evaluate(() => window.innerHeight);
  expect(hit(await edge(vh - 8), 'sticky', 'reason-hidden', /\.edge/)).toBe(false);
  expect(hit(await edge(vh - 30), 'sticky', 'reason-hidden', /\.edge/)).toBe(true);
  // 못 고르는 선택지를 품은 Select(F6-M4): 이유가 덮이면 잡고, 보이는 쌍둥이·꺼진 선택지 없는 Select는 잡지 않는다
  const sel = (dis: string, cls: string, cover: boolean) =>
    run2(page, `<div style="height:256px;overflow:auto"><p style="height:150px;margin:0"></p><select class="${cls}" aria-describedby="why4"><option>아무것도 안 하기</option><option ${dis}>컴퓨터 끄기</option></select>
      <p id="why4" style="margin:0">이 컴퓨터에서 앱이 쓸 수 없는 항목은 꺼 두었어요.</p><p style="height:400px"></p>${cover ? '<div style="position:sticky;bottom:0;height:90px;background:#fff">바닥</div>' : ''}</div>`);
  expect(hit(await sel('disabled', 'sbad', true), 'sticky', 'reason-hidden', /\.sbad/)).toBe(true);
  expect(hit(await sel('disabled', 'sgood', false), 'sticky', 'reason-hidden', /\.sgood/)).toBe(false);
  expect(hit(await sel('', 'snone', true), 'sticky', 'reason-hidden', /\.snone/)).toBe(false);
  // 직접 그린 고르는 칸(ADR-0804): 닫힌 칸은 폭 견본의 data-off가 못 고르는 선택지를 말한다
  const box = (off: string, cls: string, cover: boolean) =>
    run2(page, `<div style="height:256px;overflow:auto"><p style="height:150px;margin:0"></p><button role="combobox" aria-expanded="false" class="${cls}" aria-describedby="why5">아무것도 안 하기<span ${off}></span></button>
      <p id="why5" style="margin:0">이 컴퓨터에서 앱이 쓸 수 없는 항목은 꺼 두었어요.</p><p style="height:400px"></p>${cover ? '<div style="position:sticky;bottom:0;height:90px;background:#fff">바닥</div>' : ''}</div>`);
  expect(hit(await box('data-off', 'cbad', true), 'sticky', 'reason-hidden', /\.cbad/)).toBe(true);
  expect(hit(await box('data-off', 'cgood', false), 'sticky', 'reason-hidden', /\.cgood/)).toBe(false);
  expect(hit(await box('', 'cnone', true), 'sticky', 'reason-hidden', /\.cnone/)).toBe(false);
});

// (UI 개편 MG2, decisions.md 개정 17) 이유·막힌 컨트롤과 지금 키보드 포커스가 포커스의 스크롤 영역 보이는 높이에 함께 들어가지 않으면
// 포커스가 이긴다: 세지 않는다. 같은 모양이 한 화면에 들어가는 쌍둥이(내용이 짧음)는 이유를 스크롤로 치워 두면 잡는다
test('막힌 이유: 이유·컨트롤·포커스가 한 화면에 안 들어가 포커스를 보인 자리는 세지 않고, 들어가는 쌍둥이는 잡는다(개정 17)', async ({ page }) => {
  const at = (gap: number) =>
    run2(page, `<div class="sc" style="height:150px;overflow:auto;margin-top:40px"><p id="why" style="margin:0;line-height:20px">받는 중이에요</p>
      <button class="blocked" aria-disabled="true" aria-describedby="why" style="height:30px">지금 업데이트</button>
      <div style="height:${gap}px"></div><input class="focus" aria-label="주소" style="height:30px"><div style="height:8px"></div></div>
      <div style="position:fixed;top:0;left:0;right:0;height:62px;background:#fff">머리</div>`).then(() =>
      page.evaluate(() => {
        const sc = document.querySelector<HTMLElement>('.sc')!;
        const inp = document.querySelector<HTMLInputElement>('.focus')!;
        inp.focus();
        sc.scrollTop = sc.scrollHeight;
        return window.__vf2.run({ targets: 'button' });
      }),
    );
  // 띠 150: 이유 위끝 ~ 포커스 아래끝이 120+30+30+…로 150을 넘는다 → 포커스 우선, 이유 가림을 세지 않는다
  const far = await at(120);
  expect(hit(far, 'sticky', 'reason-hidden', /\.blocked/)).toBe(false);
  expect(far.notes.some((n) => /reason-hidden 예외/.test(n))).toBe(true);
  // 쌍둥이: 짧은 틈(40)이면 셋이 150 안에 들어간다. 끝까지 내려 이유가 머리 밑으로 들어간 자리는 잡는다
  const near = await at(40);
  expect(hit(near, 'sticky', 'reason-hidden', /\.blocked/)).toBe(true);
});

test('토스트: 끝까지 내려도 토스트 밑에 남는 단추는 잡고, 아래 여백이 있는 쌍둥이는 잡지 않는다', async ({ page }) => {
  const at = (pad: number) =>
    run2(page, `<div class="sc" style="height:256px;overflow:auto;padding-bottom:${pad}px;box-sizing:border-box"><p style="height:300px"></p><button class="last">마지막 단추</button></div>
      <div style="position:fixed;left:0;right:0;bottom:8px"><div class="notice-toast" style="height:40px;background:#333;color:#fff">알림</div></div>`);
  expect(hit(await at(0), 'toast', 'covers-end', /\.last/)).toBe(true);
  expect(hit(await at(60), 'toast', 'covers-end', /\.last/)).toBe(false);
});

test('잘림: 말줄임 없는 읽기 전용 칸 값과 overflow: hidden에 반쯤 잘린 글자를 잡고, 말줄임·line-clamp 쌍둥이는 잡지 않는다', async ({ page }) => {
  const long = 'https://example.invalid/'.padEnd(120, 'x');
  // 포커스가 없는 읽기 전용 칸(tabindex=-1)은 caret으로도 값 끝에 닿지 못한다(개정 12 ①)
  const r = await run2(page, `
    <input readonly tabindex="-1" class="bad-in" style="width:120px" value="${long}">
    <input readonly class="good-in" style="width:120px;text-overflow:ellipsis" value="${long}">
    <div style="height:30px;overflow:hidden;width:200px"><p class="bad-p" style="margin:0;line-height:20px">첫 줄 글자<br>둘째 줄 글자</p></div>
    <div style="height:40px;overflow:hidden;width:200px"><p class="good-p" style="margin:0;line-height:20px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">첫 줄 글자<br>둘째 줄 글자<br>셋째 줄</p></div>`);
  expect(hit(r, 'clip', 'input-value', /bad-in/)).toBe(true);
  expect(hit(r, 'clip', 'text', /bad-p/)).toBe(true);
  expect(r.findings.some((f) => f.check === 'clip' && /good-/.test(f.selector))).toBe(false);
});

test('잘림: 포커스할 수 있는 읽기 전용 칸은 caret을 끝으로 옮겨 값 끝이 보이면 잡지 않고, 포커스가 없거나 덮개 뒤면 잡는다(개정 12 ①)', async ({ page }) => {
  const long = 'https://example.invalid/'.padEnd(120, 'x');
  const r = await run2(page, `
    <input readonly class="good-reach" style="width:120px" value="${long}">
    <div inert><input readonly class="bad-inert" style="width:120px" value="${long}"></div>
    <input readonly tabindex="-1" class="bad-tab" style="width:120px" value="${long}">
    <button class="keep">포커스</button>`);
  expect(hit(r, 'clip', 'input-value', /good-reach/)).toBe(false);
  expect(hit(r, 'clip', 'input-value', /bad-inert/)).toBe(true);
  expect(hit(r, 'clip', 'input-value', /bad-tab/)).toBe(true);
  // 재는 동안 포커스를 옮기지 않고 스크롤은 되돌린다
  await page.locator('.keep').focus();
  await page.evaluate((targets) => window.__vf2.run({ targets }), TARGETS);
  expect(await page.evaluate(() => document.activeElement?.className)).toBe('keep');
  expect(await page.locator('.good-reach').evaluate((e: HTMLInputElement) => e.scrollLeft)).toBe(0);
});

test('잘림: 입력 요소가 아닌 읽기 전용 글 칸(role=textbox)이 감기지 않아 값이 잘리거나 새면 잡고, 감긴 쌍둥이는 잡지 않는다(DC-78 ③ (다)·DF-59)', async ({ page }) => {
  const long = 'https://example.invalid/invite/cdi_'.padEnd(120, 'x');
  const box = 'width:120px;border:1px solid #888;padding:4px';
  const r = await run2(page, `
    <div role="textbox" aria-readonly="true" tabindex="0" class="bad-nowrap" style="${box};white-space:nowrap;overflow:hidden">${long}</div>
    <div role="textbox" aria-readonly="true" tabindex="0" class="bad-spill" style="${box};white-space:nowrap">${long}</div>
    <div role="textbox" aria-readonly="true" tabindex="0" class="good-wrap" style="${box};overflow-wrap:anywhere">${long}</div>
    <div role="textbox" aria-readonly="true" tabindex="0" class="good-scroll" style="${box};white-space:nowrap;overflow-x:auto">${long}</div>`);
  expect(hit(r, 'clip', 'input-value', /bad-nowrap/)).toBe(true);
  expect(hit(r, 'clip', 'input-value', /bad-spill/)).toBe(true);
  expect(hit(r, 'clip', 'input-value', /good-wrap/)).toBe(false);
  expect(hit(r, 'clip', 'input-value', /good-scroll/)).toBe(false);
  expect(r.examined.clip).toBeGreaterThanOrEqual(4);
});

test('글자 여백: 테두리 있는 단추의 글자가 변에 닿으면 잡고, 안쪽 여백이 있는 쌍둥이는 잡지 않는다', async ({ page }) => {
  const r = await run2(page, `
    <button class="bad" style="border:1px solid #000;padding:0;font-size:20px;line-height:1;background:#fff">값을 찾는 방법</button>
    <button class="good" style="border:1px solid #000;padding:4px 10px;font-size:20px;line-height:1;background:#fff">값을 찾는 방법</button>
    <button class="cut-good" style="border:1px solid #000;padding:4px 10px;width:80px;display:grid;font-size:20px;line-height:1.4;background:#fff"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">값을 찾는 아주 긴 방법</span></button>
    <button class="cut-bad" style="border:1px solid #000;padding:4px 0;width:80px;display:grid;font-size:20px;line-height:1.4;background:#fff"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">값을 찾는 아주 긴 방법</span></button>`);
  expect(hit(r, 'text-inset', 'touch', /\.bad/)).toBe(true);
  expect(hit(r, 'text-inset', 'touch', /\.good/)).toBe(false);
  // 스스로 말줄임하는 글 칸은 보이는 폭으로 잰다(ADR-0804). 칸이 변에 붙어 있으면 여전히 닿음이다
  expect(hit(r, 'text-inset', 'touch', /cut-good/)).toBe(false);
  expect(hit(r, 'text-inset', 'touch', /cut-bad/)).toBe(true);
});

test('비텍스트 대비: 흐린 칸 경계·흐린 아이콘·0% 트랙·트랙과 같은 채움을 잡고, 3:1 쌍둥이는 잡지 않는다', async ({ page }) => {
  // 값을 아는 막대(aria-valuenow)만 채움 대비를 본다: 값 모름 막대는 무늬 점검(progress-indeterminate)이 맡는다(UI 개편 DC-19)
  const svg = (c: string) => `<svg width="16" height="16" viewBox="0 0 16 16"><path d="M2 2L14 14" stroke="${c}" stroke-width="2"/></svg>`;
  const r = await run2(page, `
    <input class="bad-in" aria-label="흐린 칸" style="border:1px solid #e0e0e0;background:#fff">
    <input class="good-in" aria-label="진한 칸" style="border:1px solid #767676;background:#fff">
    <button class="bad-ic" aria-label="흐린 아이콘" style="border:0;background:#fff">${svg('#cccccc')}</button>
    <button class="good-ic" aria-label="진한 아이콘" style="border:0;background:#fff">${svg('#333333')}</button>
    <div class="bad-tr" role="progressbar" aria-valuenow="0" aria-label="트랙" style="height:6px;width:100px;background:#f3f3f3"></div>
    <div class="good-tr" role="progressbar" aria-valuenow="0" aria-label="트랙" style="height:6px;width:100px;background:#fff;border:1px solid #767676"></div>
    <div class="bad-fill" role="progressbar" aria-valuenow="50" aria-label="채움" style="height:6px;width:100px;background:#fff;border:1px solid #767676"><div style="height:6px;width:50px;background:#fff"></div></div>
    <div class="good-fill" role="progressbar" aria-valuenow="50" aria-label="채움" style="height:6px;width:100px;background:#fff;border:1px solid #767676"><div style="height:6px;width:50px;background:#0067df"></div></div>`);
  expect(hit(r, 'nontext', 'field', /bad-in/)).toBe(true);
  expect(hit(r, 'nontext', 'icon', /bad-ic/)).toBe(true);
  expect(hit(r, 'nontext', 'progress-track', /bad-tr/)).toBe(true);
  expect(hit(r, 'nontext', 'progress-fill', /bad-fill/)).toBe(true);
  expect(r.findings.some((f) => f.check === 'nontext' && /good-/.test(f.selector))).toBe(false);
});

test('비텍스트 대비: forced-colors에서도 같은 계산을 한다(시스템 색으로 강제된 칸 경계는 통과)', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run2(page, `<input class="f-in" aria-label="칸" style="border:1px solid #e0e0e0">`);
  expect(r.examined.nontext).toBeGreaterThan(0);
  expect(hit(r, 'nontext', 'field', /f-in/)).toBe(false);
});

test('포커스 링 대비: 흐린 링(3:1 미만)은 잡고, 진한 링은 잡지 않는다', async ({ page }) => {
  await run(page, `<button class="faint" style="margin:20px">흐린 링</button><button class="strong" style="margin:20px">진한 링</button>
    <style>.faint:focus-visible{outline-color:#cfe0ff}</style>`);
  const w = await walkFocus(page);
  expect(has(w.findings, 'nontext', 'ring-low-contrast', /faint/)).toBe(true);
  expect(has(w.findings, 'nontext', 'ring-low-contrast', /strong/)).toBe(false);
});

test('상태 구별: 꾸밈 없는 aria-invalid·aria-disabled는 잡고, 꾸민 쌍둥이(전환이 걸려 있어도)는 잡지 않는다', async ({ page }) => {
  const r = await run2(
    page,
    `<input class="bad-inv" aria-label="a" aria-invalid="true"><input class="good-inv" aria-label="b" aria-invalid="true">
     <button class="bad-dis" aria-disabled="true">받기</button><button class="good-dis" aria-disabled="true">받기</button>
     <button class="good-sw" role="switch" aria-checked="true" aria-label="스위치"></button>`,
    `.good-inv[aria-invalid="true"]{border-color:#c00}
     .good-dis{border:1px solid #555;background:#fff;color:#222}
     .good-dis[aria-disabled="true"], .good-dis:disabled{opacity:.5}
     .good-sw{width:32px;height:18px;border:1px solid #555;background:#fff;transition:background-color 1s}
     .good-sw[aria-checked="true"]{background:#0067df}`,
  );
  expect(hit(r, 'state', 'same', /bad-inv/)).toBe(true);
  expect(hit(r, 'state', 'same', /bad-dis/)).toBe(true);
  expect(r.findings.some((f) => f.check === 'state' && /good-/.test(f.selector))).toBe(false);
});

test('상태 구별: forced에서 비활성 단추가 글자색만 바뀌고 테두리가 같으면 잡고, 테두리도 GrayText인 쌍둥이는 잡지 않는다', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run2(
    page,
    `<button class="bad" disabled>시작 찍기</button><button class="good" disabled>시작 찍기</button>`,
    `button{border:1px solid ButtonText;background:ButtonFace;color:ButtonText}
     .bad:disabled{color:GrayText}
     .good:disabled{color:GrayText;border-color:GrayText}`,
  );
  expect(hit(r, 'state', 'disabled-boundary', /\.bad/)).toBe(true);
  expect(hit(r, 'state', 'disabled-boundary', /\.good/)).toBe(false);
});

test('상태 구별(DF-M04): forced에서 자리 글이 보이는 빈 칸과 꺼진 칸의 경계가 같으면 잡고, 꺼진 칸 테두리가 GrayText인 쌍둥이는 잡지 않는다', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run2(
    page,
    `<input class="field bad-ph" aria-label="a" placeholder="여기에 입력해요"><input class="field good-ph" aria-label="b" placeholder="여기에 입력해요">
     <input class="field filled" aria-label="c" placeholder="여기에 입력해요" value="값">`,
    `.field{border:1px solid CanvasText;color:CanvasText;background:Canvas}
     .field::placeholder{color:GrayText}
     .field:disabled{color:GrayText}
     .good-ph:disabled{border-color:GrayText}`,
  );
  expect(hit(r, 'state', 'disabled-boundary', /bad-ph/)).toBe(true);
  expect(hit(r, 'state', 'disabled-boundary', /good-ph/)).toBe(false);
  // 값이 있는 칸은 자리 글이 없어 비교하지 않는다
  expect(r.findings.some((f) => f.check === 'state' && /filled/.test(f.selector))).toBe(false);
});

test('상태 구별: 눌림 토글이 글자색만 바뀌면 잡고, 면·테두리도 바뀌는 쌍둥이는 잡지 않는다(T11.4). 켜진 토글 경계가 흐리면 잡는다(T11.5)', async ({ page }) => {
  const r = await run2(
    page,
    `<button class="btn bad" aria-pressed="true">반복</button><button class="btn good" aria-pressed="true">반복</button><button class="btn faint" aria-pressed="true">반복</button>`,
    `.btn{border:1px solid #555;background:#fff;color:#222}
     .bad[aria-pressed="true"]{color:#0067df}
     .good[aria-pressed="true"]{background:#0067df;border-color:#0067df;color:#fff}
     .faint{border-color:#eee}
     .faint[aria-pressed="true"]{background:#f4f4f4;border-color:#f0f0f0;color:#000}`,
  );
  expect(hit(r, 'state', 'pressed-weak', /\.bad/)).toBe(true);
  expect(hit(r, 'state', 'pressed-weak', /\.good/)).toBe(false);
  expect(hit(r, 'nontext', 'indicator', /\.faint/)).toBe(true);
  expect(hit(r, 'nontext', 'indicator', /\.good/)).toBe(false);
});

test('상태 구별: aria-disabled 서명이 disabled 서명과 다르면 잡고, 두 상태를 같은 규칙으로 꾸민 쌍둥이는 잡지 않는다(T13.1)', async ({ page }) => {
  const r = await run2(
    page,
    `<button class="bad" aria-disabled="true">받기</button><button class="good" aria-disabled="true">받기</button>`,
    `button{border:1px solid #555;background:#fff;color:#222}
     .bad[aria-disabled="true"]{opacity:.5}
     .bad:disabled{color:#999}
     .good[aria-disabled="true"], .good:disabled{color:#999;border-color:#bbb}`,
  );
  expect(hit(r, 'state', 'disabled-pair', /\.bad/)).toBe(true);
  expect(hit(r, 'state', 'disabled-pair', /\.good/)).toBe(false);
});

// 글꼴 목록은 앱 --font-sans(tokens.css)와 같은 갈래: 컬러 이모지 글꼴이 목록에 있으면 ↩가 그쪽으로 그려진다
test('상태 구별: 비활성 단추 안 컬러 글리프(↩)를 잡고, 보통 글자 쌍둥이는 잡지 않는다', async ({ page }) => {
  const r = await run2(page, `<button class="bad" aria-disabled="true" style="color:#999;font:16px system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Segoe UI Emoji', sans-serif"><kbd style="font-family:inherit">⌘↩</kbd></button><button class="good" aria-disabled="true" style="color:#999;font:16px system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Segoe UI Emoji', sans-serif"><kbd style="font-family:inherit">Ctrl+Enter</kbd></button>`);
  expect(r.findings.some((f) => f.kind === 'color-glyph' && /bad/.test(f.selector + f.name + f.value) && /↩/.test(f.value))).toBe(true);
  expect(r.findings.some((f) => f.kind === 'color-glyph' && /Ctrl/.test(f.value))).toBe(false);
});

test('잘림: 막힌 이유 문장(aria-describedby 대상)이 말줄임으로 잘리면 잡고, title로 전문을 주는 쌍둥이·제목 말줄임은 잡지 않는다', async ({ page }) => {
  const st = 'display:block;width:120px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  const r = await run2(page, `
    <article aria-describedby="why-bad"><span id="why-bad" class="bad" style="${st}">지금 로그인한 채널로는 이어받을 수 없는 영상이에요</span></article>
    <article aria-describedby="why-good"><span id="why-good" class="good" title="지금 로그인한 채널로는 이어받을 수 없는 영상이에요" style="${st}">지금 로그인한 채널로는 이어받을 수 없는 영상이에요</span></article>
    <span class="title" style="${st}">아주 긴 영상 제목이라 말줄임이 걸리는 제목</span>`);
  expect(hit(r, 'clip', 'ellipsis-reason', /why-bad/)).toBe(true);
  expect(r.findings.some((f) => f.kind === 'ellipsis-reason' && /why-good|title/.test(f.selector))).toBe(false);
});

test('배치: 표시와 떨어진 라벨·칸 밖 ▾·좁은 열·들여 쓴 조작 칸·다른 자리 글 글꼴을 잡고, 바른 쌍둥이는 잡지 않는다', async ({ page }) => {
  const r = await run2(
    page,
    `<label class="ch bad-ch"><input type="radio" class="sr" name="a"><span class="dot" aria-hidden="true"></span><span class="lab">긴 라벨</span></label>
     <label class="ch good-ch"><input type="radio" class="sr" name="b"><span class="dot" aria-hidden="true"></span><span class="lab">짧은 라벨</span></label>
     <div class="sw" style="position:relative;width:400px"><select class="bad-sel" style="width:120px"><option>하나</option></select><svg style="position:absolute;right:0;top:4px" width="16" height="16"></svg></div>
     <div class="sw" style="position:relative;width:120px"><select class="good-sel" style="width:120px"><option>하나</option></select><svg style="position:absolute;right:4px;top:4px" width="16" height="16"></svg></div>
     <div class="select-wrap" style="position:relative;width:400px"><button role="combobox" aria-expanded="false" class="bad-cmb" style="width:120px">하나</button><svg style="position:absolute;right:0;top:4px" width="16" height="16"></svg></div>
     <div class="select-wrap" style="position:relative;width:120px"><button role="combobox" aria-expanded="false" class="good-cmb" style="width:120px">하나</button><svg style="position:absolute;right:4px;top:4px" width="16" height="16"></svg></div>
     <div style="width:60px"><p class="bad-sq" style="margin:0">아주 긴 라벨이 좁은 열에 들어가 여러 줄로 쪼개지는 모습을 만든다</p></div>
     <div class="row" style="display:block"><div class="row-main">라벨</div><div class="row-control bad-ind" style="margin-left:28px"><input aria-label="x"></div></div>
     <div class="row" style="display:block"><div class="row-main">라벨</div><div class="row-control good-ind"><input aria-label="y"></div></div>
     <input class="field good-ph" placeholder="여기에 입력해요"><input class="field good-ph2" placeholder="여기에 입력해요"><input class="field bad-ph" type="password" placeholder="여기에 입력해요" style="font-family:monospace">`,
    `.sr{position:absolute;width:1px;height:1px;clip:rect(0 0 0 0);overflow:hidden}
     .ch{display:flex;gap:8px;width:300px}.dot{flex:none;width:16px;height:16px;border:1px solid #555;border-radius:50%}
     .bad-ch{flex-wrap:wrap}.bad-ch .lab{flex:1 0 100%}`,
  );
  expect(hit(r, 'layout', 'choice-detached', /bad-ch/)).toBe(true);
  expect(hit(r, 'layout', 'select-arrow', /bad-sel/)).toBe(true);
  expect(hit(r, 'layout', 'select-arrow', /bad-cmb/)).toBe(true);
  expect(hit(r, 'layout', 'squeezed', /bad-sq/)).toBe(true);
  expect(hit(r, 'layout', 'stack-indent', /bad-ind/)).toBe(true);
  expect(hit(r, 'layout', 'placeholder-font', /bad-ph/)).toBe(true);
  expect(r.findings.some((f) => f.check === 'layout' && /good-/.test(f.selector))).toBe(false);
});

test('배치: 글자 크기를 키웠을 때 고정 px 아이콘이 글자의 0.75배보다 작으면 잡고, 글자를 따라 커지는 쌍둥이는 잡지 않는다', async ({ page }) => {
  await page.setContent('<!doctype html><html data-text-scale="x-large"><body></body></html>');
  const r = await run2(page, `<button class="bad" style="font-size:24px"><svg width="14" height="14"></svg>받기</button>
    <button class="good" style="font-size:24px"><svg style="width:1em;height:1em"></svg>받기</button>`);
  // run2가 문서를 새로 쓰므로 속성을 다시 걸고 잰다
  const r2 = await page.evaluate((targets) => {
    document.documentElement.setAttribute('data-text-scale', 'x-large');
    return window.__vf2.run({ targets });
  }, TARGETS);
  void r;
  expect(r2.findings.some((f) => f.kind === 'fixed-icon' && /bad/.test(f.selector))).toBe(true);
  expect(r2.findings.some((f) => f.kind === 'fixed-icon' && /good/.test(f.selector))).toBe(false);
});

test('영역 쌍: 고른 구간 안과 밖의 칠한 면이 같으면 잡고, 흐림 막이 칠해진 쌍둥이는 잡지 않는다', async ({ page }) => {
  const scene = (dim: string) => `<div data-timeline style="position:relative;width:300px;height:40px">
      <div class="lane-video" style="position:absolute;inset:0;background:#dbdbdb"></div>
      <div class="dim" style="position:absolute;left:0;top:0;width:100px;height:40px;background:${dim}"></div>
      <span class="band-in" style="position:absolute;left:100px;top:0;width:200px;height:2px;background:#085dc7"></span></div>`;
  const regions = [{ name: '구간', inside: '[data-timeline] .band-in', outside: '[data-timeline] .dim', row: '[data-timeline] .lane-video' }];
  await run2(page, scene('rgba(255,255,255,0)'));
  const bad = await page.evaluate(([t, g]) => window.__vf2.run({ targets: t, regions: g }), [TARGETS, regions] as const);
  expect(bad.findings.some((f) => f.kind === 'region-same')).toBe(true);
  await run2(page, scene('rgba(255,255,255,.6)'));
  const good = await page.evaluate(([t, g]) => window.__vf2.run({ targets: t, regions: g }), [TARGETS, regions] as const);
  expect(good.findings.some((f) => f.kind === 'region-same')).toBe(false);
});



test('배치: 줄을 바꿔 오른쪽 끝에 붙은 조작 칸은 남는 칸이 넓으면(25% 초과) 들여 씀으로 치지 않고, 좁으면 잡는다', async ({ page }) => {
  const row = (cls: string, w: number) => `<div class="row" style="display:flex;flex-wrap:wrap;width:400px"><div class="row-main" style="flex:1 1 100%">라벨</div>
    <div class="row-control ${cls}" style="display:flex;margin-left:auto;width:${w}px"><button style="flex:1">조작</button></div></div>`;
  const r = await run2(page, row('wide-gap', 150) + row('narrow-gap', 370));
  expect(hit(r, 'layout', 'stack-indent', /narrow-gap/)).toBe(true);
  expect(hit(r, 'layout', 'stack-indent', /wide-gap/)).toBe(false);
});

// UI 개편 M2(DC-14·DC-15): 단추 변형·정렬선·링크 점검의 결함 + 쌍둥이
test('변형: 한 층의 채움 둘·한 줄 끝 묶음의 변형 섞임을 잡고, 층이 다른 채움·같은 변형 묶음은 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const r = await run2(
    page,
    `<button class="btn btn-primary bad-p1">받기</button><button class="btn btn-primary bad-p2">불러오기</button>
     <div role="dialog" aria-modal="false"><button class="btn btn-primary good-dlg">확인</button></div>
     <div class="row"><div class="row-main">라벨</div><div class="row-control bad-mix"><button class="btn btn-sm">변경</button><button class="btn btn-ghost btn-sm">열기</button></div></div>
     <div class="row"><div class="row-main">라벨</div><div class="row-control good-mix"><button class="btn btn-sm">변경</button><button class="btn btn-sm">열기</button></div></div>`,
  );
  expect(hit(r, 'variant', 'primary-count', /bad-p2/)).toBe(true);
  expect(hit(r, 'variant', 'primary-count', /good-dlg/)).toBe(false);
  expect(hit(r, 'variant', 'row-mix', /bad-mix/)).toBe(true);
  expect(hit(r, 'variant', 'row-mix', /good-mix/)).toBe(false);
  expect(r.examined.variant).toBeGreaterThan(0);
});

test('정렬선: 줄 시작 링크 잉크·테두리 단추 변이 열 내용 변에서 7px 안쪽이면 잡고, 딱 맞은 쌍둥이·앞에 다른 것이 있는 단추는 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const row = (cls: string, inner: string) => `<div class="row ${cls}" style="display:flex;align-items:center;gap:8px;width:600px;padding:6px 12px">${inner}</div>`;
  const r = await run2(
    page,
    row('r1', `<span role="link" tabindex="0" class="text-link bad-ink" style="padding-left:7px">설정 폴더 열기</span>`) +
      row('r2', `<span role="link" tabindex="0" class="text-link good-ink">설정 폴더 열기</span>`) +
      row('r3', `<span style="flex:1">라벨</span><button class="btn bad-end" style="margin-right:7px">기본값으로</button>`) +
      row('r4', `<span style="flex:1">라벨</span><button class="btn good-end">기본값으로</button>`) +
      row('r5', `<span style="width:200px">라벨</span><button class="btn good-mid">변경</button><span style="flex:1"></span>`),
  );
  expect(hit(r, 'align', 'edge-inline', /bad-ink/)).toBe(true);
  expect(hit(r, 'align', 'edge-inline', /bad-end/)).toBe(true);
  expect(r.findings.some((f) => f.check === 'align' && /good-/.test(f.selector))).toBe(false);
  expect(r.examined.align).toBeGreaterThan(0);
});

test('정렬선(ghost-edge): 감긴 줄의 끝이 된 유령 단추가 보정 없이 안쪽 여백만큼 들어오면 잡고, 보정한 쌍둥이·뒤에 같은 줄 형제가 있는 단추는 잡지 않는다(F6-M4)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const css = `.btn-ghost{padding:0 6px;border:1px solid transparent;background:transparent;font:inherit}.edge-end{margin-right:-7px}`;
  // 300px 줄: 제목 + 유령 단추가 한 줄, 넓은 묶음(240px)은 다음 줄로 감긴다(justify flex-end)
  const head = (cls: string, edge: boolean, wide: number) =>
    `<div class="head ${cls}" style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;width:300px;padding:0 10px">
      <h2 style="margin:0 auto 0 0;font-size:16px">목록</h2><button class="btn btn-ghost ${cls}-b ${edge ? 'edge-end' : ''}">완료 항목 지우기</button>
      <span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">도움말</span>
      <span style="display:inline-block;width:${wide}px;height:20px">묶음</span></div>`;
  const r = await run2(page, head('bad', false, 240) + head('good', true, 240) + head('mid', false, 40), css);
  // 제목 없는 감기는 줄(카드 동작 줄 모양)은 이 점검 밖이다
  const notitle = await run2(page, head('nt', false, 240).replace('<h2 style="margin:0 auto 0 0;font-size:16px">목록</h2>', '<span style="margin-right:auto">목록</span>'), css);
  expect(hit(notitle, 'align', 'ghost-edge', /nt-b/)).toBe(false);
  expect(hit(r, 'align', 'ghost-edge', /bad-b/)).toBe(true);
  expect(hit(r, 'align', 'ghost-edge', /good-b/)).toBe(false);
  // 묶음이 같은 줄에 남으면 단추는 줄 끝이 아니다
  expect(hit(r, 'align', 'ghost-edge', /mid-b/)).toBe(false);
});

test('정렬선(ghost-edge): 카드 동작 줄이 감겨 줄 끝이 된 고정 동작 유령 단추가 보정 없이 들어오면 잡고, 보정한 쌍둥이·한 줄에 든 쌍둥이는 잡지 않는다(#346)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const css = `.btn-ghost{padding:0 6px;border:1px solid transparent;background:transparent;font:inherit;white-space:nowrap}.edge-end{margin-right:-7px}
    .job-actions,.job-actions-end,.job-actions-tail{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px;min-width:0;max-width:100%}
    .fixed .job-actions,.fixed .job-actions-end,.fixed .job-actions-tail{column-gap:15px}
    .more{width:24px;height:24px;padding:0;border:0}`;
  // 실제 구조(동작 줄 > 끝 묶음 > 고정 동작 단추 + 나가기·[⋯] 덩어리). 150px이면 [열기] / [폴더에서 보기][⋯]로 감기고 260px이면 한 줄이다
  const row = (cls: string, fixed: boolean, w: number) =>
    `<article class="${fixed ? 'fixed' : ''}" style="width:${w}px;padding:0 12px"><div class="job-actions">
      <div class="job-actions-end"><button class="btn btn-ghost ${cls}-open ${fixed ? 'edge-end' : ''}">열기</button><button class="btn btn-ghost ${cls}-folder ${fixed ? 'edge-end' : ''}">폴더에서 보기</button>
        <div class="job-actions-tail"><span><button class="more" aria-label="더 보기">⋯</button></span></div></div></div></article>`;
  const r = await run2(page, row('bad', false, 150) + row('good', true, 150) + row('one', false, 260), css);
  expect(hit(r, 'align', 'ghost-edge', /bad-open/)).toBe(true);
  expect(hit(r, 'align', 'ghost-edge', /good-/)).toBe(false);
  // 한 줄이면 [열기]·[폴더에서 보기] 모두 뒤에 같은 줄 단추가 있어 줄 끝이 아니다(묶음 상자 끝이 아니라 동작 줄 기준)
  expect(hit(r, 'align', 'ghost-edge', /one-/)).toBe(false);
  // 감긴 [폴더에서 보기]는 뒤에 같은 줄 [⋯]이 있어 줄 끝이 아니다
  expect(hit(r, 'align', 'ghost-edge', /bad-folder/)).toBe(false);
});

test('링크: 테두리·면이 있는 링크와 16px보다 가까운 이웃 링크를 잡고, 글자만 있는 링크·16 띄운 쌍둥이는 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const link = (cls: string, style = '') => `<span role="link" tabindex="0" class="${cls}" style="text-decoration:underline;${style}">링크 글자</span>`;
  const r = await run2(
    page,
    `<div class="near" style="display:flex;gap:4px">${link('a1')}${link('bad-gap')}</div>
     <div class="far" style="display:flex;gap:16px">${link('a2')}${link('good-gap')}</div>
     <div style="display:flex;gap:16px;margin-top:8px">${link('bad-box', 'border:1px solid #000')}${link('bad-fill', 'background:#eee')}${link('good-box')}</div>`,
  );
  expect(hit(r, 'link', 'gap', /bad-gap/)).toBe(true);
  expect(hit(r, 'link', 'gap', /good-gap/)).toBe(false);
  expect(hit(r, 'link', 'forced-box', /bad-box/)).toBe(true);
  expect(hit(r, 'link', 'forced-box', /bad-fill/)).toBe(true);
  expect(hit(r, 'link', 'forced-box', /good-box|good-gap|a1|a2/)).toBe(false);
  // forced-colors에서도 같은 판정이다(단추 테두리를 받은 링크 = DF-51)
  await page.emulateMedia({ forcedColors: 'active' });
  const f = await run2(page, `<div style="display:flex;gap:16px">${link('bad-forced', 'border:1px solid CanvasText')}${link('good-forced')}</div>`);
  expect(hit(f, 'link', 'forced-box', /bad-forced/)).toBe(true);
  expect(hit(f, 'link', 'forced-box', /good-forced/)).toBe(false);
  await page.emulateMedia({ forcedColors: 'none' });
});

test('배치: 흘러 감기는 링크 줄은 줄 시작 칸만 본다(같은 줄 가운데 칸은 들여 씀이 아니다), 들여 쓴 줄 시작은 잡는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const link = (cls: string, w: number, extra = '') => `<span role="link" tabindex="0" class="text-link ${cls}" style="display:inline-block;width:${w}px;${extra}">링크</span>`;
  // 300px 행에 120px 링크 넷: 둘째 줄은 셋째(줄 시작)·넷째(가운데)
  const flow = `<div class="row link-row flow" style="display:flex;flex-wrap:wrap;column-gap:16px;width:300px;padding:0">${link('f1', 120)}${link('f2', 120)}${link('f3-start', 120)}${link('f4-mid', 120)}</div>`;
  const indented = `<div class="row link-row ind" style="display:flex;flex-wrap:wrap;column-gap:16px;width:300px;padding:0">${link('i1', 120)}${link('i2', 120)}${link('i3-bad', 120, 'margin-left:20px')}</div>`;
  const r = await run2(page, flow + indented);
  expect(hit(r, 'layout', 'stack-indent', /f4-mid/)).toBe(false);
  expect(hit(r, 'layout', 'stack-indent', /f3-start/)).toBe(false);
  expect(hit(r, 'layout', 'stack-indent', /i3-bad/)).toBe(true);
});

test('정렬선: 아래 줄로 내려와 왼쪽에 선 단추 묶음은 끝 단추 오른쪽 변을 보지 않고, 오른쪽에 붙은 묶음은 본다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const row = (cls: string, ctl: string) =>
    `<div class="row ${cls}" style="display:flex;flex-wrap:wrap;width:300px;padding:6px 12px"><div class="row-main" style="flex:1 1 100%">라벨</div>${ctl}</div>`;
  const r = await run2(
    page,
    row('left', `<div class="row-control" style="display:flex;gap:8px"><button class="btn" style="width:120px">변경</button><button class="btn good-left" style="width:144px">폴더에서 보기</button></div>`) +
      row('right', `<div class="row-control" style="display:flex;gap:8px;margin-left:auto;margin-right:4px"><button class="btn" style="width:80px">변경</button><button class="btn bad-right" style="width:80px">열기</button></div>`),
  );
  expect(hit(r, 'align', 'edge-inline', /good-left/)).toBe(false);
  expect(hit(r, 'align', 'edge-inline', /bad-right/)).toBe(true);
});

// ── UI 개편 M4(DC-21·DC-24) ──
test('배치: 카드 폼 라벨이 컨트롤 왼쪽(라벨 열)이면 잡고, 컨트롤 위인 쌍둥이는 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const row = (cls: string, style: string) =>
    `<div class="fieldrow ${cls}" style="${style}"><span class="fieldrow-label">파일 이름</span><div class="fieldrow-value"><input aria-label="이름" style="width:100%;box-sizing:border-box"></div></div>`;
  const r = await run2(
    page,
    row('bad-fr', 'display:grid;grid-template-columns:80px minmax(0,1fr);width:400px') + row('good-fr', 'display:grid;grid-template-columns:minmax(0,1fr);row-gap:8px;width:400px'),
  );
  expect(hit(r, 'layout', 'label-above', /bad-fr/)).toBe(true);
  expect(hit(r, 'layout', 'label-above', /good-fr/)).toBe(false);
  expect(r.examined.layout).toBeGreaterThan(0);
});

test('배치: 선택지 라벨 둘째 줄이 원 아래로 파고들거나 trailing이 라벨 가운데로 내려오면 잡고, 매달린 들여쓰기 쌍둥이는 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const long = '긴 제목이 들어오면 두 줄로 나뉘고 그래도 넘치면 감겨서 보이는 견본 문장이에요';
  const sr = 'position:absolute;width:1px;height:1px;clip:rect(0 0 0 0);overflow:hidden';
  const dot = '<span class="radio" aria-hidden="true" style="display:inline-block;width:16px;height:16px;border:1px solid #555;border-radius:50%;box-sizing:border-box;vertical-align:middle"></span>';
  // 고치기 전: 원과 라벨이 한 흐름이라 둘째 줄이 원 아래 왼쪽 끝에서 시작, trailing은 가운데 정렬
  const bad = `<label class="choice bad-hang" style="display:flex;align-items:center;width:260px"><input type="radio" style="${sr}" name="a"><span style="display:block;flex:1 1 auto">${dot} <span class="choice-label">${long}</span></span><span class="choice-trailing bad-tr">약 10GB</span></label>`;
  // 고친 모양: [원 | 라벨 | trailing] 세 칸, 위 정렬
  const good = `<label class="choice good-hang" style="display:grid;grid-template-columns:16px minmax(0,1fr) auto;column-gap:8px;align-items:start;width:260px"><input type="radio" style="${sr}" name="b">${dot.replace('vertical-align:middle', 'margin-top:2px')}<span class="choice-label">${long}</span><span class="choice-trailing good-tr">약 10GB</span></label>`;
  const r = await run2(page, bad + good);
  expect(hit(r, 'layout', 'choice-hang', /bad-hang/)).toBe(true);
  expect(hit(r, 'layout', 'choice-hang', /bad-tr/)).toBe(true);
  expect(r.findings.some((f) => f.kind === 'choice-hang' && /good-/.test(f.selector))).toBe(false);

  // 좁은 레이아웃: trailing이 라벨 아래 줄이면 시작 x가 라벨 첫 줄 x여야 한다(아래 줄 원 밑으로 파고든 쌍둥이는 잡는다)
  const grid = 'display:grid;grid-template-columns:16px minmax(0,1fr) auto;column-gap:8px;align-items:start;width:260px';
  const lowGood = `<label class="choice" style="${grid}"><input type="radio" style="${sr}" name="c">${dot}<span class="choice-label">${long}</span><span class="choice-trailing low-good" style="grid-column:2/-1;grid-row:auto">약 10GB</span></label>`;
  const lowBad = `<label class="choice" style="${grid}"><input type="radio" style="${sr}" name="d">${dot}<span class="choice-label">${long}</span><span class="choice-trailing low-bad" style="grid-column:1/-1;grid-row:auto">약 10GB</span></label>`;
  const r2 = await run2(page, lowGood + lowBad);
  expect(hit(r2, 'layout', 'choice-hang', /low-bad/)).toBe(true);
  expect(r2.findings.some((f) => f.kind === 'choice-hang' && /low-good/.test(f.selector))).toBe(false);
});

test('상태 구별: forced 자리 표시가 GrayText·CanvasText 테두리 상자면 잡고, CanvasText로 채운 면 쌍둥이는 잡지 않는다', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run2(
    page,
    `<span class="skeleton bad-gray" aria-hidden="true"></span><span class="skeleton bad-text" aria-hidden="true"></span><span class="skeleton good-fill" aria-hidden="true"></span>`,
    `.skeleton{display:block;width:120px;height:28px;margin:8px;background:#e6e6e6}
     .bad-gray{border:1px solid GrayText}
     .bad-text{border:1px solid CanvasText}
     .good-fill{border:0;background:CanvasText}`,
  );
  expect(hit(r, 'state', 'placeholder-like-disabled', /bad-gray/)).toBe(true);
  expect(hit(r, 'state', 'placeholder-like-disabled', /bad-text/)).toBe(true);
  expect(hit(r, 'state', 'placeholder-like-disabled', /good-fill/)).toBe(false);
  expect(r.examined.placeholders).toBe(3);
});

test('불러오는 중: aria-busy 영역 안 제목을 잡고, 제목이 영역 밖인 쌍둥이는 잡지 않는다', async ({ page }) => {
  const r = await run2(
    page,
    `<div class="bad-sec"><div aria-busy="true"><h2 class="bad-h">받기</h2><div class="row">동시에 받는 영상 수</div></div></div>
     <div class="good-sec"><h2 class="good-h">보기</h2><div aria-busy="true"><div class="row">글자 크기</div></div></div>`,
  );
  expect(hit(r, 'a11y', 'busy', /bad-h/)).toBe(true);
  expect(hit(r, 'a11y', 'busy', /good-h/)).toBe(false);
  expect(r.examined.busy).toBe(2);
});

test('불러오기 전후: 행 높이가 2px 넘게 늘거나 윗변이 1px 넘게 밀리면 잡고, 그대로인 쌍둥이는 잡지 않는다', async ({ page }) => {
  const html = `<div class="row" style="display:flex;padding:6px 12px"><span class="row-label">파일 이름 규칙</span><span class="v" style="display:block;width:80px;height:28px"></span></div>
    <div class="row" style="display:flex;padding:6px 12px"><span class="row-label">글자 크기</span><span style="display:block;width:80px;height:28px"></span></div>`;
  await run2(page, html);
  const before = await page.evaluate(() => window.__vf2.rows());
  expect(before.map((x) => x.key)).toEqual(['파일 이름 규칙', '글자 크기']);
  // 그대로(쌍둥이)
  expect(loadShift(before, await page.evaluate(() => window.__vf2.rows()))).toEqual([]);
  // 첫 행이 한 줄(+24) 늘어 아래 행이 밀린다
  await page.evaluate(() => ((document.querySelector('.v') as HTMLElement).style.height = '52px'));
  const shifted = loadShift(before, await page.evaluate(() => window.__vf2.rows()));
  expect(shifted.some((f) => f.kind === 'load-shift' && f.name === '파일 이름 규칙')).toBe(true);
  expect(shifted.some((f) => f.kind === 'load-shift' && f.name === '글자 크기')).toBe(true);
  // 행이 사라지거나 생기면
  expect(loadShift(before, before.slice(1)).some((f) => /없다/.test(f.value))).toBe(true);
  expect(loadShift(before.slice(1), before).some((f) => /새로/.test(f.value))).toBe(true);
});

// ── UI 개편 M5: 끌어 놓기 덮개(DC-32)·앱 틀(DC-02)·포커스 잃음(DC-07) ──
const dropHtml = (scrim: string, inset: string, pillStyle = '') => `
  <p class="under" style="margin:0;position:absolute;top:110px;left:20px;color:#1a1a1a">덮개 아래에 깔린 본문 글자 줄입니다</p>
  <div class="drop-overlay" style="position:fixed;inset:0;display:grid;place-items:center;pointer-events:none;background:${scrim}">
    <div class="drop-label" style="padding:12px 20px;background:#fff;border:1px solid #6e6e6e;border-radius:8px;${pillStyle}">여기에 놓으면 불러와요</div>
  </div>`;
const dashCss = (inset: string) => `.drop-overlay::before{content:'';position:absolute;inset:${inset};border:2px dashed #0067df;border-radius:8px}`;

test('덮개 허용 ⑨: 막 없는 덮개의 알약이 글자 줄을 덮으면 잡고, 막(2:1 이하)이 있는 쌍둥이는 허용, 옅은 막은 막 아래 대비로 잡는다(T32.2·T32.5)', async ({ page }) => {
  const none = await run2(page, dropHtml('transparent', '6px'), dashCss('6px'));
  expect(hit(none, 'overlap', 'text-covered', /under/)).toBe(true);
  const scrim = await run2(page, dropHtml('rgba(255,255,255,0.8)', '6px'), dashCss('6px'));
  expect(hit(scrim, 'overlap', 'text-covered', /under/)).toBe(false);
  expect(hit(scrim, 'overlay', 'underlay-contrast', /under/)).toBe(false);
  expect(scrim.examined.overlay).toBeGreaterThan(0);
  const weak = await run2(page, dropHtml('rgba(255,255,255,0.2)', '6px'), dashCss('6px'));
  expect(hit(weak, 'overlap', 'text-covered', /under/)).toBe(true);
  expect(hit(weak, 'overlay', 'underlay-contrast', /under/)).toBe(true);
});

test('덮개 탐침: 점선이 가장자리에서 20px이면 잡고 6px 쌍둥이는 잡지 않는다, 알약이 창 변 8px 안이면 잡는다, 흐린 알약 경계를 잡는다(T32.3·T32.4·T32.6)', async ({ page }) => {
  const far = await run2(page, dropHtml('rgba(255,255,255,0.8)', '20px'), dashCss('20px'));
  expect(hit(far, 'overlay', 'dash-inset', /drop-overlay/)).toBe(true);
  const ok = await run2(page, dropHtml('rgba(255,255,255,0.8)', '6px'), dashCss('6px'));
  expect(ok.findings.filter((f) => f.check === 'overlay' || (f.check === 'nontext' && f.kind === 'pill-edge'))).toEqual([]);
  const wide = await run2(page, dropHtml('rgba(255,255,255,0.8)', '6px', 'width:310px;box-sizing:border-box'), dashCss('6px'));
  expect(hit(wide, 'overlay', 'pill-edge', /drop-label/)).toBe(true);
  const faint = await run2(page, dropHtml('rgba(255,255,255,0.8)', '6px', 'border-color:#eee'), dashCss('6px'));
  expect(hit(faint, 'nontext', 'pill-edge', /drop-label/)).toBe(true);
});

test('앱 틀: 툴바 열과 본문 열의 변이 1px 넘게 다르면 잡고, 같은 쌍둥이는 잡지 않는다. 툴바 앱 이름이 두 번이면 잡는다(T02.1·T01.4)', async ({ page }) => {
  const frame = (barPad: number, extra = '') => `
    <header class="toolbar"><div class="col" style="box-sizing:border-box;max-width:280px;margin:0 auto;padding:0 ${barPad}px;display:flex">${extra}<span class="app-name">VOD 클립 다운로더</span></div></header>
    <main class="main"><div class="col" style="box-sizing:border-box;max-width:280px;margin:0 auto;padding:0 20px">본문</div></main>`;
  const bad = await run2(page, frame(12));
  expect(hit(bad, 'layout', 'column-align', /toolbar/)).toBe(true);
  const good = await run2(page, frame(20, '<img alt="" aria-hidden="true" style="width:20px;height:20px">'));
  expect(good.findings.filter((f) => f.kind === 'column-align' || f.kind === 'app-name')).toEqual([]);
  const twice = await run2(page, frame(20, '<img alt="VOD 클립 다운로더" style="width:20px;height:20px">'));
  expect(hit(twice, 'a11y', 'app-name', /toolbar/)).toBe(true);
});

test('포커스 잃음: 누른 단추가 스스로 사라지면 body 프레임을 세고, 사라지기 전에 포커스를 옮기는 쌍둥이는 0이다(T07.7)', async ({ page }) => {
  const { lostFrames } = await import('./flows');
  await page.setContent(`<input class="dest"><div class="slot"><button class="bad">닫기</button></div>`);
  await page.evaluate(() => document.querySelector('.bad')!.addEventListener('click', (e) => (e.target as Element).remove()));
  await page.locator('.bad').focus();
  expect(await lostFrames(page, () => page.locator('.bad').click(), 200)).toBeGreaterThan(0);
  await page.setContent(`<input class="dest"><div class="slot"><button class="good">닫기</button></div>`);
  await page.evaluate(() =>
    document.querySelector('.good')!.addEventListener('click', (e) => {
      (document.querySelector('.dest') as HTMLElement).focus();
      (e.target as Element).remove();
    }),
  );
  await page.locator('.good').focus();
  expect(await lostFrames(page, () => page.locator('.good').click(), 200)).toBe(0);
});

// UI 개편 M3(DC-16 T16.4): 아이콘 없는 Notice를 잡고, 아이콘 하나인 쌍둥이는 잡지 않는다
test('Notice: 톤 아이콘이 없거나 둘이면 잡고, 하나면 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const svg = '<svg class="icon" width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>';
  const r = await run2(
    page,
    `<div class="bad-none notice notice-inline tone-info" role="status"><p class="notice-text">아이콘 없음</p></div>
     <div class="bad-two notice notice-inline tone-danger" role="alert">${svg}${svg}<p class="notice-text">아이콘 둘</p></div>
     <div class="good-one notice notice-inline tone-warning" role="status">${svg}<p class="notice-text">아이콘 하나</p></div>
     <div class="good-row notice notice-row tone-success">${svg}<p class="notice-text">끝났어요</p></div>`,
  );
  expect(hit(r, 'notice', 'icon-missing', /bad-none/)).toBe(true);
  expect(hit(r, 'notice', 'icon-missing', /bad-two/)).toBe(true);
  expect(hit(r, 'notice', 'icon-missing', /good-one/)).toBe(false);
  expect(hit(r, 'notice', 'icon-missing', /good-row/)).toBe(false);
  expect(r.examined.notice).toBe(4);
});

// M20 캡처 리뷰 F1: 감긴 배너 동작 줄에서 [✕]가 다음 줄 왼쪽에 홀로 떨어지면 잡고, [✕]만 끝으로 민 쌍둥이·한 줄 쌍둥이·[✕] 없는 감긴 줄은 잡지 않는다
test('Notice 배너: 감긴 동작 줄의 [✕]가 왼쪽에 붙으면 잡고, [✕]가 오른끝이거나 한 줄·[✕] 없음이면 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const svg = '<svg class="icon" width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>';
  const banner = (cls: string, width: number, closeStyle: string, close = true) =>
    `<section><div class="${cls} notice notice-banner tone-info" style="display:flex;flex-wrap:wrap;gap:8px;width:${width}px">${svg}<div class="notice-text" style="flex:1 1 0;min-width:120px">이어서 다운로드할 수 있는 영상이 1개 있어요.</div>` +
    `<div class="notice-actions" style="display:flex;flex-wrap:wrap;gap:8px;max-width:100%;margin-inline-start:auto"><button style="width:200px;height:32px">이어서 다운로드</button>${close ? `<button class="icon-btn" aria-label="닫기" style="width:32px;height:32px${closeStyle}">x</button>` : '<button style="width:120px;height:32px">나중에</button>'}</div></div></section>`;
  const r = await run2(
    page,
    banner('bad-start', 220, '') + banner('good-end', 220, ';margin-inline-start:auto') + banner('good-wide', 600, '') + banner('good-noclose', 220, '', false),
  );
  expect(hit(r, 'notice', 'actions-end', /bad-start/)).toBe(true);
  expect(hit(r, 'notice', 'actions-end', /good-end/)).toBe(false);
  expect(hit(r, 'notice', 'actions-end', /good-wide/)).toBe(false);
  expect(hit(r, 'notice', 'actions-end', /good-noclose/)).toBe(false);
});

// UI 개편 M12(DC-27 T27.4): 거부 화면의 도움말 링크가 정해진 상대 순서를 벗어나거나 빠지면 잡고, 순서를 지킨 쌍둥이는 잡지 않는다
test('도움말 링크 자리: 단추 뒤로 간 링크·빠진 링크를 잡고, 제목 → 본문 → 힌트 → 링크 → 단추 쌍둥이는 잡지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const part = (p: string, txt: string) => `<p data-login-part="${p}">${txt}</p>`;
  const panel = (cls: string, state: string, inner: string) => `<section class="${cls}" data-login-state="${state}">${inner}</section>`;
  const r = await run2(
    page,
    [
      panel('bad-after', 'denied', part('title', '제목') + part('body', '본문') + '<div data-login-part="buttons"><button>다시 시도</button></div>' + part('help', '도움말 보기')),
      panel('bad-missing', 'denied', part('title', '제목') + part('body', '본문') + '<div data-login-part="buttons"><button>다시 시도</button></div>'),
      panel('bad-gap', 'denied', part('title', '제목') + part('help', '도움말 보기') + part('other', '다른 계정') ),
      panel('good-denied', 'denied', part('title', '제목') + part('body', '본문') + part('hint', '힌트') + part('help', '도움말 보기') + '<div data-login-part="buttons"><button>다시 시도</button></div>' + part('other', '다른 계정')),
      panel('good-blocked', 'denied', part('title', '제목') + part('body', '본문') + part('help', '도움말 보기') + part('condition', '조건') + '<div data-login-part="buttons"><button>다른 계정으로 로그인</button></div>'),
      panel('good-other', 'error', part('title', '제목') + part('body', '본문') + '<div data-login-part="buttons"><button>다시 시도</button></div>'),
    ].join(''),
  );
  expect(hit(r, 'help', 'consistent-order', /bad-after/)).toBe(true);
  expect(hit(r, 'help', 'consistent-order', /bad-missing/)).toBe(true);
  expect(hit(r, 'help', 'consistent-order', /bad-gap/)).toBe(true);
  expect(hit(r, 'help', 'consistent-order', /good-denied/)).toBe(false);
  expect(hit(r, 'help', 'consistent-order', /good-blocked/)).toBe(false);
  expect(hit(r, 'help', 'consistent-order', /good-other/)).toBe(false);
  // 거부 다섯을 쟀고, 링크 없는 오류 화면은 대상이 아니다
  expect(r.examined.help).toBe(5);
});

// UI 개편 M3: 행 안 알림의 단추는 알림 내용 상자가 열이다(행 끝선에서 알림 패딩만큼 안쪽이어도 어긋남이 아니다). 행에 바로 놓인 단추는 그대로 잡는다
test('정렬선: 행 안 알림의 단추는 알림 내용 상자에 맞추고, 행에 바로 8px 들여 놓인 단추는 잡는다', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const r = await run2(
    page,
    `<div class="row" style="display:flex;flex-wrap:wrap;width:400px;padding:0 16px">
       <div class="notice notice-inline tone-danger good-notice" style="display:flex;width:100%;padding:8px 12px;box-sizing:border-box"><svg class="icon" width="16" height="16"></svg><p class="notice-text" style="flex:1;margin:0">목록 실패</p>
         <div class="notice-actions"><button class="btn btn-sm good-in-notice" style="border:1px solid #888">다시 시도</button></div></div></div>
     <div class="notice notice-inline tone-warning" style="display:flex;flex-wrap:wrap;width:300px;padding:8px 12px;box-sizing:border-box"><svg class="icon" width="16" height="16"></svg><p class="notice-text" style="flex:1 0 100%;margin:0">아래 줄로 내려온 동작</p>
       <div class="notice-actions" style="display:flex;flex-wrap:wrap;gap:8px;width:100%"><button class="btn btn-sm" style="border:1px solid #888;width:120px">하나</button><button class="btn btn-sm" style="border:1px solid #888;width:120px">둘</button><button class="btn btn-sm good-wrapped" style="border:1px solid #888;width:268px;box-sizing:border-box">셋</button></div></div>
     <div class="row" style="display:flex;justify-content:flex-end;width:400px;padding:0 16px"><button class="btn btn-sm bad-inset" style="border:1px solid #888;margin-right:8px">변경</button></div>`,
  );
  expect(hit(r, 'align', 'edge-inline', /good-in-notice/)).toBe(false);
  expect(hit(r, 'align', 'edge-inline', /good-wrapped/)).toBe(false);
  expect(hit(r, 'align', 'edge-inline', /bad-inset/)).toBe(true);
});

// UI 개편 DC-59 T59.2: 작업 목록 Tab 정지점 = 현재 행 1 + 그 행 단추. 다른 행 단추가 tabindex를 빼먹으면 잡는다
const listHtml = (leak: boolean) => `<section><h2 tabindex="-1">다운로드 목록</h2><button>목록 앞</button><div class="groups"><ul>
    <li><article data-job-id="1" tabindex="0">하나 <button>이어받기</button><button>취소</button></article></li>
    <li><article data-job-id="2" tabindex="-1">둘 <button ${leak ? '' : 'tabindex="-1"'}>이어받기</button><button tabindex="-1">취소</button></article></li>
  </ul></div><button>목록 밖</button></section>`;

test('목록 Tab 정지점: 다른 행 단추가 탭 순서에 새면 잡고, roving 쌍둥이는 잡지 않는다(T59.2)', async ({ page }) => {
  await run(page, listHtml(true));
  const bad = await listTabStops(page);
  expect(bad.examined).toBe(1);
  expect(bad.findings.some((f) => f.check === 'focus' && f.kind === 'list-tab-stops')).toBe(true);
  await run(page, listHtml(false));
  const good = await listTabStops(page);
  expect(good.examined).toBe(1);
  expect(good.findings).toEqual([]);
});

// UI 개편 M6(DC-29 T29.1): 불러오기를 시작하며 칸 높이가 바뀌어 아래가 밀리면 잡고, 겹친 글로 높이를 잡아 둔 쌍둥이는 잡지 않는다
test('상태 칸 밀림: 힌트 → 더 큰 불러오는 중 상자로 바뀌어 아래가 밀리면 잡고, 높이를 고정한 쌍둥이는 잡지 않는다', async ({ page }) => {
  const html = (fixed: boolean) => `<div class="slot" style="${fixed ? 'display:grid' : ''}"><p class="a" style="margin:0;grid-area:1/1">힌트</p>${fixed ? '<p style="margin:0;grid-area:1/1;visibility:hidden">불러오는 중</p>' : ''}<p class="b" style="margin:0;grid-area:1/1"></p></div><section class="next" style="height:40px">목록</section>`;
  const go = async (fixed: boolean) => {
    await run2(page, html(fixed));
    const before = await page.evaluate(slotSnap, '.slot');
    await page.evaluate((f) => {
      const a = document.querySelector('.a') as HTMLElement;
      if (f) a.style.visibility = 'hidden';
      else a.remove();
      // 고정 안 된 쪽은 테두리 있는 알림 상자(옛 Notice)처럼 더 높다
      (document.querySelector('.b') as HTMLElement).outerHTML = f ? '<p class="b" style="margin:0;grid-area:1/1">불러오는 중</p>' : '<p class="b" style="margin:0;padding:12px;border:1px solid">불러오는 중</p>';
    }, fixed);
    return shiftSlot(before, await page.evaluate(slotSnap, '.slot'), '.slot');
  };
  expect((await go(false)).some((f) => f.check === 'layout' && f.kind === 'shift-slot' && /section\.next/.test(f.selector))).toBe(true);
  expect(await go(true)).toEqual([]);
  // 칸이 사라지면(전후 어느 쪽이든) 실패
  expect(shiftSlot(null, { slot: 20, top: 0, selector: 'x' }, '.slot').length).toBe(1);
});

// UI 개편 M6(DC-30 T30.2 · DC-86 T86.5): 글자를 키운 배율에서 제목이 두 줄 제한으로 잘리면 잡고, 제한을 푼 쌍둥이·기본 배율은 잡지 않는다
test('줄 제한 제목: 크게에서 line-clamp로 잘린 .recent-title·.video-title을 잡고, 풀린 쌍둥이와 기본 배율은 잡지 않는다', async ({ page }) => {
  const long = '금요 저녁 방송 - 신작 게임 첫 플레이 전체 다시보기 모음 오프닝부터 엔딩까지 쉬지 않고 달린 날 (1부)';
  const clamp = 'display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden';
  await run2(page, `<div style="width:200px"><span class="recent-title bad-r" style="${clamp}">${long}</span><h3 class="video-title bad-v" style="${clamp}">${long}</h3><span class="recent-title good-r" style="display:block">${long}</span></div>`);
  // 기본 배율(data-text-scale 없음)은 두 줄 제한이 규칙이라 보지 않는다
  expect((await page.evaluate(clampFree, CLAMP_FREE)).findings).toEqual([]);
  await page.evaluate(() => document.documentElement.setAttribute('data-text-scale', 'x-large'));
  const r = await page.evaluate(clampFree, CLAMP_FREE);
  expect(r.examined).toBe(3);
  expect(r.findings.some((f) => f.check === 'clip' && f.kind === 'clamp' && /bad-r/.test(f.selector))).toBe(true);
  expect(r.findings.some((f) => /bad-v/.test(f.selector))).toBe(true);
  expect(r.findings.some((f) => /good-r/.test(f.selector))).toBe(false);
});

// ───────── UI 개편 M9: 토스트 자리·묶음(T60.20)·대화상자 하나·뷰포트 안(T73.4·T73.5) ─────────
const toastPage = (o: { bandBottom: number; closeSecondRow: boolean; offCenter?: boolean; scrollBand?: boolean; footer?: boolean }) => `
  <header class="toolbar" style="position:fixed;top:0;left:0;right:0;height:56px;background:#eee">툴바</header>
  ${o.footer ? '<div class="main" style="position:fixed;left:0;right:0;bottom:0;height:60px;overflow:auto"><div class="card-footer" style="position:sticky;bottom:0;height:60px;background:#ddd">받기</div></div>' : ''}
  <div class="toaster" style="position:fixed;left:0;right:0;bottom:${o.bandBottom}px">
    <div class="col" style="max-width:600px;margin:0 auto;padding:0 16px">
      <div class="toast-band" style="display:flex;flex-direction:column;gap:16px;${o.scrollBand ? 'overflow-y:auto' : ''}">
        <div class="notice notice-toast" style="padding:12px;background:#fff;border:1px solid #888;${o.offCenter ? 'margin-left:40px;' : ''}display:${o.closeSecondRow ? 'block' : 'flex'};gap:8px">
          <span class="notice-text" style="flex:1">항목을 목록에서 지웠어요</span><button class="notice-close" style="width:32px;height:32px;${o.closeSecondRow ? 'display:block' : ''}">✕</button>
        </div>
      </div>
    </div>
  </div>`;
const tcss = ':root{--control-h:40px}';

test('토스트: 툴바를 덮는 묶음·[✕] 둘째 줄·열 가운데를 벗어난 장을 잡고, 한 줄 토스트 쌍둥이는 잡지 않는다(T60.20)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 231 });
  const bad = await run2(page, toastPage({ bandBottom: 150, closeSecondRow: true, offCenter: true }), tcss);
  expect(hit(bad, 'toast', 'covers-toolbar', /toast-band/)).toBe(true);
  expect(hit(bad, 'toast', 'close-row', /notice-close/)).toBe(true);
  expect(hit(bad, 'toast', 'place', /notice-toast/)).toBe(true);
  // 툴바와는 안 겹치지만 툴바 아래 한 줄 높이를 비우지 않음
  const tight = await run2(page, toastPage({ bandBottom: 105, closeSecondRow: false }), tcss);
  expect(hit(tight, 'toast', 'band', /toast-band/)).toBe(true);
  const good = await run2(page, toastPage({ bandBottom: 12, closeSecondRow: false }), tcss);
  expect(good.findings.filter((f) => f.check === 'toast')).toEqual([]);
  expect(good.examined['toast-geometry']).toBeGreaterThan(0);
});

test('토스트: 넘치지 않는 묶음의 스크롤 영역(가장자리 잘림)·고정 바닥 줄에 걸친 묶음을 잡고, 바닥 줄 위 쌍둥이는 잡지 않는다(M9 리뷰 D3·D4)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 231 });
  const bad = await run2(page, toastPage({ bandBottom: 20, closeSecondRow: false, scrollBand: true, footer: true }), tcss);
  expect(hit(bad, 'toast', 'clip-edge', /toast-band/)).toBe(true);
  expect(hit(bad, 'toast', 'covers-footer', /toast-band/)).toBe(true);
  const good = await run2(page, toastPage({ bandBottom: 70, closeSecondRow: false, footer: true }), tcss);
  expect(good.findings.filter((f) => f.check === 'toast')).toEqual([]);
});

test('대화상자: aria-modal 둘·뷰포트 밖 상자를 잡고, 하나만 안에 있는 쌍둥이는 잡지 않는다(T73.4·T73.5)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 231 });
  const box = (cls: string, style: string) => `<div class="${cls}" role="dialog" aria-modal="true" style="position:fixed;${style};background:#fff;border:1px solid #888">상자</div>`;
  const bad = await run2(page, box('one', 'left:10px;top:10px;width:200px;height:100px') + box('two', 'left:-20px;top:120px;width:360px;height:140px'));
  expect(hit(bad, 'dialog', 'single-modal', /one/)).toBe(true);
  expect(hit(bad, 'dialog', 'geometry', /two/)).toBe(true);
  const good = await run2(page, box('only', 'left:10px;top:10px;width:300px;height:200px'));
  expect(good.findings.filter((f) => f.check === 'dialog')).toEqual([]);
});

// ── UI 개편 M16(DC-46·DC-42): 타임라인 자리·대비와 구간 끝 표기 ──
// 합성 타임라인: 눈금 줄(글자 16px 줄 + 아래 8px 머리 자리) + 트랙. 위치선 머리의 자리·화면 밖 칩 배치·forced 칠을 바꿔 가며 본다
const tl = (o: { rulerH: number; posTop: number; pins?: string; fill?: string; posOutline?: string; thumbBg?: string; divider?: string }) => `
  <div data-timeline style="width:600px;margin:40px">
    <div class="track" style="position:relative">
      <div class="ruler" style="position:relative;height:${o.rulerH}px">
        <span class="tick" style="position:absolute;left:100px;top:0;bottom:0"><span class="tick-label" style="position:absolute;top:0;left:4px;font:12px/16px monospace;white-space:nowrap">0:10:00</span></span>
      </div>
      <div class="lanes" style="position:relative">
        <div class="lane lane-video" style="height:48px;background:Canvas"></div>
        <div class="lane lane-audio" style="height:32px;background:Canvas"></div>
        <div class="shade" style="position:absolute;inset:0">
          <span class="fill" style="position:absolute;top:0;bottom:0;left:200px;width:200px"><span class="fill-in" style="display:block;width:100%;height:100%;background:${o.fill ?? 'transparent'}"></span></span>
          <span class="band" style="position:absolute;top:0;left:200px;width:200px;height:2px"><span class="band-in" style="display:block;width:100%;height:100%;background:CanvasText"></span></span>
        </div>
        <div class="position" style="position:absolute;top:${o.posTop}px;bottom:0;left:104px;width:0;border-left:2px solid CanvasText;${o.posOutline ?? ''}"></div>
        <style>.position::before{content:'';position:absolute;top:0;left:-6px;width:12px;height:8px;background:CanvasText}${o.divider === 'none' ? '' : `.fill-in{position:relative}.fill-in::after{content:'';position:absolute;left:0;right:0;top:47px;height:2px;background:${o.divider ?? 'HighlightText'}}`}</style>
        <div class="anchor anchor-start" style="position:absolute;top:0;bottom:0;left:200px;width:0"><div class="thumb" role="slider" tabindex="0" aria-label="시작" data-side="start" data-placement="inside" style="position:absolute;top:0;bottom:0;right:0;width:12px;box-sizing:border-box;background:${o.thumbBg ?? 'ButtonFace'};border:2px solid ButtonText"></div></div>
        ${o.pins ?? ''}
      </div>
    </div>
  </div>`;

test('타임라인: 위치선 머리가 눈금 글자를 덮으면·눈금 줄 아랫변에 없으면·눈금 줄이 낮으면 잡고, 글자 칸 아래 머리는 잡지 않는다(T46.9)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 400 });
  // 옛 모양: 눈금 줄 24, 머리가 눈금 줄 위끝(선이 눈금 줄 높이만큼 위로)
  const bad = await run2(page, tl({ rulerH: 20, posTop: -20 }));
  expect(hit(bad, 'timeline', 'head-tick', /tick-label/)).toBe(true);
  expect(hit(bad, 'timeline', 'head-place', /position/)).toBe(true);
  expect(hit(bad, 'timeline', 'ruler-h', /ruler/)).toBe(true);
  const good = await run2(page, tl({ rulerH: 24, posTop: -8 }));
  expect(good.findings.filter((f) => f.check === 'timeline' && /head|ruler/.test(f.kind))).toEqual([]);
  expect(good.examined.timeline).toBeGreaterThan(0);
});

test('타임라인: 같은 쪽 밖 칩 둘이 위아래로 쌓이면 잡고, 시간 순서대로 가로로 나란히면 잡지 않는다(T46.7)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 400 });
  const chip = (side: string, css: string) =>
    `<div class="anchor pinned" style="position:absolute;top:0;bottom:0;left:0;width:0"><div class="thumb" role="slider" tabindex="0" aria-label="${side}" data-side="${side}" data-placement="before" style="position:absolute;box-sizing:border-box;width:32px;${css}"></div></div>`;
  const noStart = (h: string) => h.replace(/<div class="anchor anchor-start"[\s\S]*?<\/div><\/div>/, '');
  const stacked = noStart(tl({ rulerH: 24, posTop: -8, pins: chip('start', 'left:0;top:8px;height:32px') + chip('end', 'left:0;top:40px;height:32px') }));
  const bad = await run2(page, stacked);
  expect(hit(bad, 'timeline', 'offscreen-pair', /thumb/)).toBe(true);
  const row = noStart(tl({ rulerH: 24, posTop: -8, pins: chip('start', 'left:0;top:8px;height:64px') + chip('end', 'left:32px;top:8px;height:64px') }));
  const good = await run2(page, row);
  expect(good.findings.filter((f) => f.kind === 'offscreen-pair')).toEqual([]);
  // 순서가 뒤바뀐(끝 칩이 가장자리) 앞쪽 배치도 잡는다
  const swapped = noStart(tl({ rulerH: 24, posTop: -8, pins: chip('start', 'left:32px;top:8px;height:64px') + chip('end', 'left:0;top:8px;height:64px') }));
  expect(hit(await run2(page, swapped), 'timeline', 'offscreen-pair', /thumb/)).toBe(true);
});

test('타임라인 forced: 안쪽 칠이 없거나 위치선·손잡이가 칠과 짝이 아니면 잡고, Highlight 칠 + Canvas 윤곽 + ButtonFace 몸통은 잡지 않는다(T46.3·T46.4)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 400 });
  await page.emulateMedia({ forcedColors: 'active' });
  const none = await run2(page, tl({ rulerH: 24, posTop: -8 }));
  expect(hit(none, 'nontext', 'timeline-fill', /band-in/)).toBe(true);
  // 칠은 있으나 손잡이 몸통이 Highlight(칠과 1:1), 위치선 윤곽 없음(Highlight 칠과 CanvasText 심은 테마에 따라 약 1.4:1 — 이 브라우저의 값으로 계산)
  const pairBad = await run2(page, tl({ rulerH: 24, posTop: -8, fill: 'Highlight', thumbBg: 'Highlight' }));
  expect(hit(pairBad, 'nontext', 'timeline-handle', /thumb/)).toBe(true);
  const good = await run2(page, tl({ rulerH: 24, posTop: -8, fill: 'Highlight', posOutline: 'outline:1px solid Canvas' }));
  expect(good.findings.filter((f) => /^timeline-|^handle-overlap$/.test(f.kind))).toEqual([]);
  // 손잡이가 칠 안으로 들어오면 가로 겹침으로 잡는다
  const inside = await run2(page, tl({ rulerH: 24, posTop: -8, fill: 'Highlight', posOutline: 'outline:1px solid Canvas' }).replace('left:200px;width:0"><div class="thumb"', 'left:212px;width:0"><div class="thumb"'));
  expect(hit(inside, 'timeline', 'handle-overlap', /thumb/)).toBe(true);
  await page.emulateMedia({ forcedColors: 'none' });
});

test('타임라인 forced: 칠 안 두 트랙 경계선이 없거나 칠과 같은 색이면 잡고, HighlightText 선은 잡지 않는다(M16 리뷰 캡처 D1)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 400 });
  await page.emulateMedia({ forcedColors: 'active' });
  const base = { rulerH: 24, posTop: -8, fill: 'Highlight', posOutline: 'outline:1px solid Canvas' };
  expect(hit(await run2(page, tl({ ...base, divider: 'none' })), 'nontext', 'timeline-divider', /fill-in/)).toBe(true);
  expect(hit(await run2(page, tl({ ...base, divider: 'Highlight' })), 'nontext', 'timeline-divider', /fill-in/)).toBe(true);
  const good = await run2(page, tl(base));
  expect(good.findings.filter((f) => f.kind === 'timeline-divider')).toEqual([]);
  await page.emulateMedia({ forcedColors: 'none' });
});

test('타임라인 forced 화면 밖 칩: 같은 쪽 둘이 현행 색(Highlight)이 아니면·칠 위 칩이 칠과 같은 색이면 잡고, 짝이 맞으면 잡지 않는다(M16 리뷰 D3)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 400 });
  await page.emulateMedia({ forcedColors: 'active' });
  const noStart = (h: string) => h.replace(/<div class="anchor anchor-start"[\s\S]*?<\/div><\/div>/, '');
  const chip = (side: string, left: number, bg: string, pair: string | null) =>
    `<div class="anchor pinned" style="position:absolute;top:0;bottom:0;left:0;width:0"><div class="thumb" role="slider" tabindex="0" aria-label="${side}" data-side="${side}" data-placement="before"${pair ? ` data-pair="${pair}"` : ''} style="position:absolute;box-sizing:border-box;width:32px;left:${left}px;top:8px;height:64px;background:${bg};border:2px solid CanvasText"></div></div>`;
  // 같은 쪽 둘: 칠 없음(fill 투명). ButtonFace면 잡고 Highlight면 잡지 않는다
  const pair = (bg: string) => noStart(tl({ rulerH: 24, posTop: -8, posOutline: 'outline:1px solid Canvas', pins: chip('start', 0, bg, 'edge') + chip('end', 32, bg, 'next') }));
  expect(hit(await run2(page, pair('ButtonFace')), 'nontext', 'timeline-chip', /thumb/)).toBe(true);
  expect((await run2(page, pair('Highlight'))).findings.filter((f) => f.kind === 'timeline-chip')).toEqual([]);
  // 한쪽만 밖이고 칠 위(칠 x 200~400에 칩 x 200~232): Highlight면 칠과 1:1로 잡고 ButtonFace면 잡지 않는다
  const one = (bg: string) =>
    tl({ rulerH: 24, posTop: -8, fill: 'Highlight', posOutline: 'outline:1px solid Canvas', pins: chip('end', 200, bg, null).replace('data-placement="before"', 'data-placement="after"') });
  expect(hit(await run2(page, one('Highlight')), 'nontext', 'timeline-chip', /thumb/)).toBe(true);
  expect((await run2(page, one('ButtonFace'))).findings.filter((f) => f.kind === 'timeline-chip')).toEqual([]);
  await page.emulateMedia({ forcedColors: 'none' });
});

test('구간 끝: 카드 구간 줄 끝과 저장될 이름 끝이 다르면 잡고, 같으면 잡지 않는다(T42.6)', async ({ page }) => {
  const card = (name: string) => `<section class="video-card"><div class="summary"><span class="value">0:10:00~3:12:45 · 길이 3:02:45</span></div><p>저장될 이름: 제목 ${name}</p></section>`;
  expect(hit(await run2(page, card('(0.10.00~3.12.46)')), 'range', 'end-mismatch', /value/)).toBe(true);
  const good = await run2(page, card('(0.10.00~3.12.45)'));
  expect(good.findings.filter((f) => f.check === 'range')).toEqual([]);
  expect(good.examined.timeline).toBeGreaterThan(0);
});

// ───────── UI 개편 M9b: 토스트 쌓기 단언(T60.11·T60.12, x-toast-stack-next)·열린 메뉴 항목 가림(개정 13 ①) ─────────
const stackPage = (o: { gap: number; shift?: number; reverse?: boolean; room?: number; lift?: number }) => `
  <div class="main"><div class="toast-room" style="height:${o.room ?? 120 + 2 * o.gap + (o.shift ?? 0) + (o.lift ?? 0)}px"></div></div>
  <div class="toaster" style="position:fixed;left:0;right:0;bottom:${8 + (o.lift ?? 0)}px;${o.lift ? `--p:${o.lift}px` : ''}">
    <div class="col toast-band" style="display:flex;flex-direction:${o.reverse ? 'column-reverse' : 'column'};gap:${o.gap}px;padding:0 16px">
      <div class="toast-card"><div class="notice notice-toast tone-danger" style="height:40px;box-sizing:border-box;background:#fff;border:1px solid #888">앞 장</div></div>
      <div class="toast-card" style="margin-top:${o.shift ?? 0}px"><div class="notice notice-toast tone-success" style="height:40px;box-sizing:border-box;background:#fff;border:1px solid #888">새 장</div></div>
      <div class="toast-card" data-leaving><div class="notice notice-toast" style="height:40px;box-sizing:border-box;background:#fff">나가는 장</div></div>
    </div>
  </div>`;
const stackHits = (r: Static2Result) => r.findings.filter((f) => f.check === 'toast' && f.kind.startsWith('stack-')).map((f) => f.kind).sort();

test('토스트 쌓기: 새 장이 위·간격 어긋남·겹침·여백 ≠ 묶음 높이를 잡고, 16px 아래로 쌓은 쌍둥이(나가는 장·올림 포함)는 잡지 않는다(T60.11·T60.12)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  // 여백 기본값 = 실제 묶음 높이(장 셋 120 + 사이 둘, 나가는 장 자리 포함) + 올림
  const good = await run2(page, stackPage({ gap: 16 }));
  expect(stackHits(good)).toEqual([]);
  expect(good.examined['toast-stack']).toBe(2);
  expect(stackHits(await run2(page, stackPage({ gap: 16, lift: 30 })))).toEqual([]);
  expect(stackHits(await run2(page, stackPage({ gap: 24 })))).toEqual(['stack-gap']);
  expect(stackHits(await run2(page, stackPage({ gap: 16, shift: -26 })))).toEqual(['stack-overlap']);
  expect(stackHits(await run2(page, stackPage({ gap: 16, reverse: true })))).toEqual(['stack-order']);
  expect(stackHits(await run2(page, stackPage({ gap: 16, room: 132 })))).toEqual(['stack-room']);
});

const menuPage = (menuZ: number) => `
  <button class="under-menu" style="position:absolute;left:60px;top:75px;width:100px;height:24px">아래 행 단추</button>
  <div style="position:relative;margin:40px 0 0 40px;display:inline-block"><button aria-haspopup="menu">더 보기</button>
    <div role="menu" style="position:absolute;top:100%;left:0;z-index:${menuZ};background:#fff;padding:6px;border:1px solid #888;width:180px">
      <button role="menuitem" class="item-top" style="display:block;width:100%;height:28px;text-align:start">영상 주소 복사</button>
      <button role="menuitem" class="item-low" style="display:block;width:100%;height:28px;text-align:start">목록에서 지우기</button>
    </div></div>
  <div class="toaster" style="position:fixed;left:0;right:0;top:100px;z-index:40;pointer-events:none">
    <div class="notice notice-toast" style="pointer-events:auto;height:60px;margin:0 16px;background:#333;color:#fff">항목을 목록에서 지웠어요</div></div>`;

test('메뉴 가림: 토스트가 열린 메뉴 아래 항목을 덮으면 잡고(위 항목은 아님), 메뉴가 토스트 위인 쌍둥이는 잡지 않는다(개정 13 ①)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 231 });
  const bad = await run2(page, menuPage(20));
  expect(hit(bad, 'menu', 'covered', /item-low/)).toBe(true);
  expect(hit(bad, 'menu', 'covered', /item-top/)).toBe(false);
  const good = await run2(page, menuPage(45));
  expect(good.findings.filter((f) => f.check === 'menu')).toEqual([]);
  expect(good.examined['menu-cover']).toBe(2);
  // 열린 메뉴가 아래 행 단추를 덮는 것은 겹침(overlap)으로 세지 않는다(떠 있는 층의 뜻)
  expect(hit(good, 'overlap', 'control-covered', /under-menu/)).toBe(false);
  expect(good.findings.filter((f) => f.check === 'overlap' && /under-menu/.test(f.selector))).toEqual([]);
});

// ───────── #347: 대화상자 뒤에 가려진 토스트 ─────────
const modalToastPage = (o: { modal: boolean; toastZ: number }) => `
  <button class="behind">뒤 단추</button>
  ${o.modal ? `<div class="scrim" style="position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.4);display:grid;place-items:center">
    <div role="alertdialog" aria-modal="true" aria-label="동의" class="dlg" style="background:#fff;width:300px;height:220px;padding:8px">
      <a href="#" class="privacy">개인정보 처리방침</a>
      <div class="notice notice-inline" role="alert">브라우저를 열지 못했어요</div></div></div>` : ''}
  <div class="toaster" style="position:fixed;left:0;right:0;bottom:8px;z-index:${o.toastZ};pointer-events:none">
    <div class="notice notice-toast" style="pointer-events:auto;height:40px;margin:0 16px;background:#333;color:#fff">브라우저를 열지 못했어요</div></div>`;

test('대화상자 뒤 토스트: 대화상자가 열린 동안 scrim 뒤 층의 토스트를 잡고, 대화상자가 없거나 토스트가 위 층인 쌍둥이·대화상자 안 인라인 알림은 잡지 않는다(#347)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 231 });
  const bad = await run2(page, modalToastPage({ modal: true, toastZ: 40 }));
  expect(hit(bad, 'toast', 'behind-modal', /notice-toast/)).toBe(true);
  expect(bad.examined['toast-behind-modal']).toBe(1);
  expect(hit(bad, 'toast', 'behind-modal', /notice-inline/)).toBe(false);
  const noModal = await run2(page, modalToastPage({ modal: false, toastZ: 40 }));
  expect(noModal.findings.filter((f) => f.check === 'toast' && f.kind === 'behind-modal')).toEqual([]);
  const above = await run2(page, modalToastPage({ modal: true, toastZ: 60 }));
  expect(above.findings.filter((f) => f.check === 'toast' && f.kind === 'behind-modal')).toEqual([]);
  expect(above.examined['toast-behind-modal']).toBe(1);
});

// ───────── UI 개편 M14: 배너 ↔ 첫 절 간격(T64.11)·같은 문구 두 번(T04.9) ─────────
const gapPage = (margin: number) => `
  <div class="col">
    <div data-banner-slot style="margin-bottom:${margin}px"><section class="notice notice-banner" style="height:40px;background:#eef;border:1px solid #88a">새 버전이 있어요</section></div>
    <div class="view" style="display:flex;flex-direction:column;gap:24px"><div><h2 class="first">저장 위치</h2></div><div>둘째 절</div></div>
  </div>`;

test('배너 간격: 배너 아래가 절 간격(24) − 1보다 좁으면(11px) 잡고, 27px 쌍둥이는 잡지 않는다(T64.11)', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const css = 'h2{margin:0;font-size:16px}';
  const bad = await run2(page, gapPage(11), css);
  expect(hit(bad, 'layout', 'banner-gap', /first/)).toBe(true);
  const good = await run2(page, gapPage(27), css);
  expect(good.findings.filter((f) => f.kind === 'banner-gap')).toEqual([]);
  expect(good.examined['banner-gap']).toBe(1);
});

// MV1 수정: 뒤와 같은 색의 면 + 안쪽 여백만 있는 감싸개(붙는 주소 줄)는 첫 내용이 아니다. 그 안 글자가 24 아래면 잡지 않고(쌍둥이),
// 감싸개 면이 뒤와 다른 색이면 감싸개 위끝(16)을 첫 내용으로 잰다(잡는다)
const gapWrapPage = (wrapBg: string) => `
  <div class="col" style="background:#f2f2f2">
    <div data-banner-slot style="margin-bottom:24px"><section class="notice notice-banner" style="height:40px;background:#eef;border:1px solid #88a">새 버전이 있어요</section></div>
    <div class="view"><form class="bar" style="margin-top:-8px;padding-top:8px;background:${wrapBg}"><label class="first">치지직 영상 주소</label></form><div>둘째 절</div></div>
  </div>`;

test('배너 간격: 뒤와 같은 색 면의 감싸개는 건너뛰고 안 글자(24)로 잰다, 다른 색 면이면 감싸개 위끝(16)을 잡는다(MV1 수정)', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const css = 'label{display:block;margin:0;font-size:12px;line-height:12px}';
  const same = await run2(page, gapWrapPage('#f2f2f2'), css);
  expect(same.findings.filter((f) => f.kind === 'banner-gap')).toEqual([]);
  expect(same.examined['banner-gap']).toBe(1);
  const diff = await run2(page, gapWrapPage('#dde'), css);
  expect(hit(diff, 'layout', 'banner-gap', /bar/)).toBe(true);
});

const dupPage = (both: boolean) => `
  <div data-banner-slot><section class="notice notice-banner"><p>오프라인 · 오후 3:00까지 사용 가능</p></section></div>
  <div class="row"><span class="row-help">${both ? '오프라인 · 오후 3:00까지 사용 가능' : '허가받은 채널이에요'}</span></div>
  <span class="sr" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">오프라인 · 오후 3:00까지 사용 가능</span>`;

test('같은 문구 두 번: 보이는 account.offline이 둘이면 잡고, 하나(+ 숨긴 낭독 글)인 쌍둥이는 잡지 않는다(T04.9)', async ({ page }) => {
  const runDup = async (html: string) => {
    await run2(page, html);
    return page.evaluate((d) => window.__vf2.run({ targets: 'button', dupVisible: d }), DUP_VISIBLE);
  };
  const bad = await runDup(dupPage(true));
  expect(bad.findings.filter((f) => f.check === 'copy' && f.kind === 'dup-visible').length).toBe(1);
  const good = await runDup(dupPage(false));
  expect(good.findings.filter((f) => f.check === 'copy')).toEqual([]);
  expect(good.examined['dup-visible']).toBe(1);
});

// ───────── UI 개편 M17h(DC-19·DC-22·DC-23·DC-52·DC-56): 새 점검 일곱 + 진행 막대 트랙·무늬 ─────────

test('펼침: 닫힌 group 패널이 그려지거나 0 크기로만 숨어 접근성 트리에 남으면 잡고, hidden 쌍둥이는 잡지 않는다(T22.2 쌍 1)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const g = (cls: string, panel: string) =>
    `<div class="${cls}"><h3><button type="button" aria-expanded="false" aria-controls="${cls}-p">완료 12</button></h3>${panel.replace('ID', `${cls}-p`)}</div>`;
  const r = await run2(
    page,
    g('bad-drawn', '<div id="ID"><p>숨었어야 할 행</p></div>') +
      g('bad-tree', '<div id="ID" style="height:0;overflow:hidden"><p>크기만 0인 행</p></div>') +
      g('good-hidden', '<div id="ID" hidden><p>숨은 행</p></div>'),
  );
  expect(hit(r, 'disclosure', 'closed-visible', /bad-drawn/)).toBe(true);
  expect(r.findings.some((f) => f.kind === 'closed-visible' && /bad-tree/.test(f.selector) && /접근성 트리/.test(f.value))).toBe(true);
  expect(hit(r, 'disclosure', 'closed-visible', /good-hidden/)).toBe(false);
  expect(r.examined.disclosure).toBeGreaterThanOrEqual(3);
});

test('펼침: aria-controls가 없는 id·겹친 id를 가리키면 잡고, 한 요소를 가리키는 쌍둥이·메뉴 단추(aria-haspopup)는 잡지 않는다(T22.2 쌍 2)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const r = await run2(
    page,
    `<div class="bad-none"><button type="button" aria-expanded="true" aria-controls="nowhere">열림</button></div>
     <div class="bad-dup"><button type="button" aria-expanded="true" aria-controls="twice">열림</button><div id="twice">하나</div><div id="twice">둘</div></div>
     <div class="good-one"><button type="button" aria-expanded="true" aria-controls="once">열림</button><div id="once">하나</div></div>
     <div class="good-menu"><button type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="menu-later">⋯</button></div>
     <details class="good-det"><summary>자세히</summary><p>닫힌 내용</p></details>`,
  );
  expect(hit(r, 'disclosure', 'closed-visible', /bad-none/)).toBe(true);
  expect(hit(r, 'disclosure', 'closed-visible', /bad-dup/)).toBe(true);
  expect(hit(r, 'disclosure', 'closed-visible', /good-/)).toBe(false);
});

test('강제 색 펼침: inline 테두리·section 2px 테두리·테두리에 붙은 패널 글자를 잡고, 규칙대로인 쌍둥이는 잡지 않는다(T22.7)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run2(
    page,
    `<details class="disclosure disclosure-inline bad-inline" open><summary>미리보기</summary><div class="disclosure-panel">안</div></details>
     <details class="disclosure bad-sec" open><summary>자세히</summary><div class="disclosure-panel" style="padding:0 4px">테두리에 붙은 글자</div></details>
     <details class="disclosure good-sec" open><summary>자세히</summary><div class="disclosure-panel" style="padding:0 12px">안쪽 12px 글자</div></details>
     <details class="disclosure disclosure-inline good-inline" open><summary>미리보기</summary><div class="disclosure-panel">안</div></details>`,
    `.disclosure{border:1px solid CanvasText;margin:8px}
     .disclosure-inline{border:0}
     .bad-inline{border:1px solid CanvasText}
     .bad-sec{border-width:2px}`,
  );
  expect(hit(r, 'disclosure', 'forced-border', /bad-inline/)).toBe(true);
  expect(r.findings.filter((f) => f.kind === 'forced-border' && /bad-sec/.test(f.selector)).length).toBe(2);
  expect(hit(r, 'disclosure', 'forced-border', /good-/)).toBe(false);
});

test('강제 색 이중선: 테두리 상자 안에 2px 틈으로 붙은 테두리 상자를 잡고, 12px 띄운 쌍둥이·forced 밖은 잡지 않는다(T22.6)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const html = `<div class="outer-bad" style="border:1px solid CanvasText;padding:2px;margin:8px"><div class="inner-bad" style="border:1px solid CanvasText;height:60px">이중선</div></div>
     <div class="outer-good" style="border:1px solid CanvasText;padding:12px;margin:8px"><div class="inner-good" style="border:1px solid CanvasText;height:60px">띄움</div></div>`;
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run2(page, html);
  expect(hit(r, 'forced', 'double-border', /inner-bad/)).toBe(true);
  expect(hit(r, 'forced', 'double-border', /good/)).toBe(false);
  expect(r.examined['forced-double']).toBeGreaterThan(0);
  await page.emulateMedia({ forcedColors: 'none' });
  const plain = await run2(page, html);
  expect(plain.findings.filter((f) => f.check === 'forced')).toEqual([]);
});

test('강제 색 이중선: 스크롤 영역 밖 툴바 아랫변 바로 밑으로 스크롤된 내용 테두리는 잡지 않고, 스크롤하지 않은 같은 자리 쌍둥이는 잡는다(T22.6, 세 레인 합치기 뒤)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  // 툴바(높이 44, 아랫변 1px) 밑 스크롤 영역. 안쪽 칸 아랫변이 툴바 아랫변 1px 밑에 오도록 둔다
  const page2 = (cls: string, top: number) =>
    `<div style="height:44px;box-sizing:border-box;border-bottom:1px solid CanvasText">툴바</div>
     <div class="sc ${cls}" style="height:300px;overflow:auto"><div style="height:${Math.max(top, 0)}px"></div><input class="field-${cls}" style="display:block;margin-top:${top < 0 ? top : 0}px;box-sizing:border-box;width:600px;height:36px;border:1px solid CanvasText"><div style="height:900px"></div></div>`;
  await page.emulateMedia({ forcedColors: 'active' });
  // 스크롤해서 그 자리에 온 칸(아랫변 띠가 툴바 아랫변 1px 밑): 잡지 않는다(서로 움직여 지나감)
  await run2(page, page2('moved', 200));
  await page.evaluate(() => {
    const sc = document.querySelector('.sc')!;
    const f = document.querySelector('.field-moved')!;
    sc.scrollTop = f.getBoundingClientRect().bottom - sc.getBoundingClientRect().top - 2;
  });
  const moved: Static2Result = await page.evaluate((targets) => window.__vf2.run({ targets }), TARGETS);
  const bottom = await page.evaluate(() => document.querySelector('.field-moved')!.getBoundingClientRect().bottom);
  expect(bottom).toBe(46);
  expect(moved.findings.filter((f) => f.kind === 'double-border' && /field-moved/.test(f.selector))).toEqual([]);
  expect(moved.examined['forced-double']).toBeGreaterThan(0);
  // 스크롤 없이 늘 그 자리인 칸(위로 당겨 아랫변 띠가 툴바 아랫변 1px 밑): 잡는다
  const still = await run2(page, page2('still', -34));
  expect(await page.evaluate(() => document.querySelector('.field-still')!.getBoundingClientRect().bottom)).toBe(46);
  expect(hit(still, 'forced', 'double-border', /field-still/)).toBe(true);
  await page.emulateMedia({ forcedColors: 'none' });
});

const stepsHtml = (cls: string, olStyle: string, items = ['치지직에서 영상 주소를 복사해 주세요', '위 칸에 붙여넣어 주세요', '화질을 고르고 받아 주세요']) =>
  `<div class="empty ${cls}" style="width:600px;margin:0 auto;text-align:center"><ol class="steps" style="display:flex;gap:8px 24px;margin:0;padding:0;list-style:none;${olStyle}">${items
    .map((s) => `<li style="text-align:start">${s}</li>`)
    .join('')}</ol></div>`;

test('3단계 배치: 2+1 감김·들어가는데 세로·왼쪽 변이 어긋난 세로·한쪽으로 쏠린 덩어리를 잡고, 가로 한 줄·가운데 세로 쌍둥이는 잡지 않는다(T23.7)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const wrap = await run2(page, stepsHtml('bad-wrap', 'flex-wrap:wrap;justify-content:center;width:480px', ['치지직에서 영상 주소를 복사해 주세요', '위 칸에 붙여넣어 주세요', '화질을 고르고 받아 주세요']));
  expect(wrap.findings.some((f) => f.kind === 'orphan-wrap' && /2|줄/.test(f.value))).toBe(true);
  const col = await run2(page, stepsHtml('bad-col', 'flex-direction:column;align-items:center', ['주소 복사', '붙여넣기', '화질을 고르고 받기']));
  // 600px에 다 들어가는데 세로이고, 항목마다 가운데 정렬이라 왼쪽 변이 어긋난다
  expect(col.findings.filter((f) => f.kind === 'orphan-wrap').map((f) => f.value).join(' ')).toMatch(/들어가는데[\s\S]*왼쪽 변/);
  const lean = await run2(page, stepsHtml('bad-lean', 'flex-direction:column;align-items:flex-start;width:fit-content', ['아주 긴 첫 단계 문장이 가로 한 줄에 들어가지 않게 길게 쓴 합성 문장입니다', '둘째 단계도 꽤 길게 쓴 합성 문장입니다 여기', '셋째 단계도 길게 써서 넘치게 합니다 정말로']));
  expect(lean.findings.some((f) => f.kind === 'orphan-wrap' && /가운데/.test(f.value))).toBe(true);
  const row = await run2(page, stepsHtml('good-row', 'flex-wrap:nowrap;justify-content:center'));
  expect(row.findings.filter((f) => f.kind === 'orphan-wrap')).toEqual([]);
  const colGood = await run2(page, stepsHtml('good-col', 'flex-direction:column;align-items:flex-start;width:fit-content;max-width:100%;margin-inline:auto', ['아주 긴 첫 단계 문장이 가로 한 줄에 들어가지 않게 길게 쓴 합성 문장입니다', '둘째 단계도 꽤 길게 쓴 합성 문장입니다 여기', '셋째 단계도 길게 써서 넘치게 합니다 정말로']));
  expect(colGood.findings.filter((f) => f.kind === 'orphan-wrap')).toEqual([]);
  expect(colGood.examined['orphan-wrap']).toBe(1);
});

test('메뉴: 항목 글자 시작 x가 1px 넘게 다르면 잡고, 같은 쌍둥이는 잡지 않는다(T52.4)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const item = (txt: string, pad: number) => `<button role="menuitem" style="display:block;width:100%;text-align:start;padding:4px ${pad}px 4px ${pad}px">${txt}</button>`;
  const r = await run2(
    page,
    `<div role="menu" class="bad-menu" style="width:200px">${item('주소 복사', 12)}${item('제목 전체 보기', 12)}<hr>${item('처음부터 다시 받기', 32)}</div>
     <div role="menu" class="good-menu" style="width:200px">${item('주소 복사', 12)}${item('제목 전체 보기', 12)}<hr>${item('처음부터 다시 받기', 12)}</div>`,
  );
  expect(hit(r, 'menu', 'text-start', /bad-menu/)).toBe(true);
  expect(hit(r, 'menu', 'text-start', /good-menu/)).toBe(false);
  expect(r.examined['menu-text']).toBe(2);
});

const jobRow = (cls: string, status: string, fixed: string, exit: string, extraRight = '') =>
  `<article class="item ${cls}" data-status="${status}" style="width:600px;padding:0 16px;box-sizing:border-box"><div class="job-actions" style="display:flex;justify-content:flex-end;gap:8px">
     <button class="btn btn-ghost" data-action="${fixed}">이어받기</button><button class="btn btn-ghost" data-action="${exit}">취소</button>${extraRight}<span class="job-more"><button class="icon-btn" aria-label="더 보기">⋯</button></span></div></article>`;

test('행 동작 자리: 같은 상태 행끼리 고정 동작 오른쪽 거리가 1px 넘게 다르면 잡고, 같은 쌍둥이·다른 상태 행은 잡지 않는다(T52.5)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const bad = await run2(page, jobRow('a1', 'paused', 'resume', 'cancel') + jobRow('a2', 'paused', 'resume', 'cancel', '<span style="width:20px;flex:none"></span>'));
  expect(hit(bad, 'row', 'action-anchor', /a[12]/)).toBe(true);
  const good = await run2(page, jobRow('b1', 'paused', 'resume', 'cancel') + jobRow('b2', 'paused', 'resume', 'cancel') + jobRow('b3', 'failed', 'retry', 'remove', '<span style="width:20px;flex:none"></span>'));
  expect(good.findings.filter((f) => f.check === 'row')).toEqual([]);
  expect(good.examined['action-anchor']).toBe(1);
});

// 실제 동작 줄 구조(앞 묶음 + 끝 묶음, 고정 동작 둘). 단추 폭을 고정해 줄 바꿈을 정한다: 행 안쪽 268px,
// [다시 녹화] 80 + [열기] 50 + [폴더에서 보기] 100 + [⋯] 24, 사이 8 → 조건 동작이 있으면 한 줄(278)에 안 들어간다
const rowCss = `.item{width:300px;padding:0 16px;box-sizing:border-box;margin-bottom:8px}
  .job-actions,.job-actions-lead,.job-actions-end,.job-actions-tail{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;max-width:100%}
  .btn{flex:none;padding:0;border:0;height:24px}.w80{width:80px}.w50{width:50px}.w100{width:100px}.w24{width:24px}`;
const actBtn = (action: string, w: string) => `<button class="btn btn-ghost ${w}" data-action="${action}">${action}</button>`;
const more = `<span class="job-more"><button class="icon-btn btn w24" aria-label="더 보기">⋯</button></span>`;
/** 지금 구조: 앞 묶음 = 조건 동작만, 끝 묶음 = 고정 동작 단추 + 나가기·[⋯] 덩어리 */
const rowNow = (cls: string, lead: string, fixed: string, tail = '') =>
  `<article class="item ${cls}" data-status="completed"><div class="job-actions">${lead ? `<div class="job-actions-lead">${lead}</div>` : ''}<div class="job-actions-end">${fixed}<div class="job-actions-tail">${tail}${more}</div></div></div></article>`;
/** 45e0a662 구조: 앞 묶음 = 마지막이 아닌 동작 전부(고정 동작 [열기] 포함), 끝 묶음 = 마지막 동작 + [⋯] */
const rowLastSplit = (cls: string, lead: string, last: string) =>
  `<article class="item ${cls}" data-status="completed"><div class="job-actions">${lead ? `<div class="job-actions-lead">${lead}</div>` : ''}<div class="job-actions-end">${last}${more}</div></div></article>`;

test('행 동작 자리(실제 구조): 마지막 단추로 묶음을 나눠 앞쪽 고정 동작 [열기]가 위 줄로 간 행을 잡고, 조건 동작만 앞 묶음인 쌍둥이는 잡지 않는다(T52.5, M17h 리뷰 D1·D2)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const plain = (cls: string) => rowNow(cls, '', actBtn('openFile', 'w50') + actBtn('openFolder', 'w100'));
  // 45e0a662의 나눔: [다시 녹화][열기] / [폴더에서 보기][⋯] → [열기]만 140px 어긋난다(마지막 동작 [폴더에서 보기]는 맞는다)
  const bad = await run2(page, plain('p1') + rowLastSplit('r-bad', actBtn('recordAgain', 'w80') + actBtn('openFile', 'w50'), actBtn('openFolder', 'w100')), rowCss);
  expect(bad.findings.some((f) => f.kind === 'action-anchor' && /openFile/.test(f.value))).toBe(true);
  expect(bad.examined['action-anchor']).toBe(1);
  // 조건 동작만 앞 묶음: [다시 녹화] / [열기][폴더에서 보기][⋯]
  const good = await run2(page, plain('p2') + rowNow('r-good', actBtn('recordAgain', 'w80'), actBtn('openFile', 'w50') + actBtn('openFolder', 'w100')), rowCss);
  expect(good.findings.filter((f) => f.check === 'row')).toEqual([]);
  expect(good.examined['action-anchor']).toBe(1);
  // 고정 동작 목록이 다른 행(실패 행의 오류 표가 다른 동작을 준 경우)은 서로 비교하지 않는다
  const other = await run2(page, plain('p3') + rowNow('o1', '', actBtn('openFolder', 'w100')), rowCss);
  expect(other.examined['action-anchor']).toBe(0);
});

test('행 동작 줄 변형: 한 줄 안 단추 변형이 섞이면 잡는다(T52.5, variant/row-mix 재사용)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const r = await run2(page, `<div class="job-actions bad-mix"><button class="btn btn-ghost">이어받기</button><button class="btn btn-secondary">취소</button></div>
    <div class="job-actions good-mix"><button class="btn btn-ghost">이어받기</button><button class="btn btn-ghost">취소</button></div>`);
  expect(hit(r, 'variant', 'row-mix', /bad-mix/)).toBe(true);
  expect(hit(r, 'variant', 'row-mix', /good-mix/)).toBe(false);
});

test('진행 막대: 테두리 없는 흐린 트랙을 채움이 있어도 잡고, 1px 진한 테두리 트랙은 잡지 않는다(T19.5, 오탐 표 ⑩ 갱신)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const bar = (cls: string, v: number) => `<div class="progress ${cls}" role="progressbar" aria-valuenow="${v}" aria-valuemin="0" aria-valuemax="100" aria-label="막대"><div class="fill" style="width:${v}%"></div></div>`;
  const r = await run2(page, bar('bad-track', 40) + bar('good-track', 40), `.progress{height:6px;width:300px;margin:8px;background:#eee;box-sizing:border-box}.fill{height:100%;background:#0067df}.good-track{border:1px solid #767676}`);
  expect(hit(r, 'nontext', 'progress-track', /bad-track/)).toBe(true);
  expect(hit(r, 'nontext', 'progress-track', /good-track/)).toBe(false);
});

const indet = (cls: string) => `<div class="progress ${cls}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuetext="준비 중" aria-label="막대"><div class="fill"></div></div>`;
const zero = (cls: string) => `<div class="progress ${cls}" role="progressbar" aria-valuenow="0" aria-valuemin="0" aria-valuemax="100" aria-label="막대"><div class="fill" style="width:0"></div></div>`;
const barCss = `.progress{height:8px;width:300px;margin:8px;box-sizing:border-box;border:1px solid #767676;background:#fff}.fill{height:100%}`;

test('값 모름 막대: 흐린 무늬·무늬 없음·움직이는 무늬를 잡고, 진한 정지 무늬 쌍둥이는 잡지 않는다(T19.6 색 대비)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const r = await run2(
    page,
    indet('bad-faint') + indet('bad-none') + indet('bad-move') + indet('good-stripe'),
    `${barCss}
     @keyframes slide{from{background-position:0 0}to{background-position:16px 0}}
     .bad-faint .fill{background:repeating-linear-gradient(-45deg,#e8e8e8 0 4px,transparent 4px 8px)}
     .bad-none .fill{background:#fff}
     .bad-move .fill{background:repeating-linear-gradient(-45deg,#0067df 0 4px,transparent 4px 8px);animation:slide 1s linear infinite}
     .good-stripe .fill{background:repeating-linear-gradient(-45deg,#0067df 0 4px,transparent 4px 8px)}`,
  );
  expect(hit(r, 'nontext', 'progress-indeterminate', /bad-faint/)).toBe(true);
  expect(hit(r, 'nontext', 'progress-indeterminate', /bad-none/)).toBe(true);
  expect(r.findings.some((f) => f.kind === 'progress-indeterminate' && /bad-move/.test(f.selector) && /animation/.test(f.value))).toBe(true);
  expect(hit(r, 'nontext', 'progress-indeterminate', /good-stripe/)).toBe(false);
});

test('강제 색 값 모름 막대(픽셀): 시스템 색 무늬가 지워진 막대·무늬가 보이는 0% 막대를 잡고, none 무늬·빈 0% 쌍둥이는 잡지 않는다(T19.6 쌍)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setContent(`<!doctype html><html><head><style>${barCss}
    .progress{border-color:CanvasText}
    .bad-erased .fill{background:repeating-linear-gradient(-45deg,#0067df 0 4px,transparent 4px 8px)}
    .good-stripe .fill{forced-color-adjust:none;background:repeating-linear-gradient(-45deg,CanvasText 0 4px,Canvas 4px 8px)}
    .bad-zero .fill{width:100%!important;forced-color-adjust:none;background:repeating-linear-gradient(-45deg,CanvasText 0 4px,Canvas 4px 8px)}
  </style></head><body>${indet('bad-erased')}${indet('good-stripe')}${zero('bad-zero')}${zero('good-zero')}</body></html>`);
  await page.evaluate(installHelpers);
  const r = await progressStripes(page);
  const at = (re: RegExp) => r.findings.some((f) => f.kind === 'progress-indeterminate' && re.test(f.selector));
  expect(at(/bad-erased/)).toBe(true);
  expect(at(/bad-zero/)).toBe(true);
  expect(at(/good-/)).toBe(false);
  expect(r.examined).toBe(4);
});

test('PNG 풀기·바뀜 세기: 줄무늬 줄은 바뀜을 세고 안티앨리어싱 중간 색은 건너뛴다', () => {
  const a = [0, 0, 0];
  const b = [255, 255, 255];
  expect(countSwitches([a, a, b, b, [128, 128, 128], a, b], a, b)).toBe(3);
  expect(countSwitches([a, a, a], a, b)).toBe(0);
});

test('제목 메뉴: 안 잘린 제목의 메뉴에 [제목 전체 보기]가 있거나 잘린 제목에 없으면 잡고, 맞는 쌍둥이는 잡지 않는다(T56.5 음성 대조)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const LONG = '아주 긴 제목 '.repeat(40);
  const row = (cls: string, title: string, items: string[]) =>
    `<article class="item ${cls}"><span class="job-title" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;width:300px">${title}</span>
      <button type="button" aria-haspopup="menu" data-items="${items.join('|')}">⋯</button></article>`;
  await page.setContent(`<!doctype html><html><body>
    ${row('bad-short', '짧은 제목', ['주소 복사', '제목 전체 보기'])}
    ${row('bad-long', LONG, ['주소 복사'])}
    ${row('good-short', '짧은 제목', ['주소 복사'])}
    ${row('good-long', LONG, ['제목 전체 보기', '주소 복사'])}
    <script>
      document.addEventListener('click', (e) => {
        const b = e.target.closest('[aria-haspopup]');
        if (!b) return;
        const m = document.createElement('div');
        m.setAttribute('role', 'menu');
        for (const l of b.dataset.items.split('|')) { const i = document.createElement('button'); i.setAttribute('role', 'menuitem'); i.textContent = l; m.append(i); }
        b.after(m);
        const close = (k) => { if (k.key === 'Escape') { m.remove(); document.removeEventListener('keydown', close); } };
        document.addEventListener('keydown', close);
      });
    </script></body></html>`);
  await page.evaluate(installHelpers);
  const r = await titleMenu(page, '제목 전체 보기');
  const at = (re: RegExp) => r.findings.some((f) => f.check === 'row' && f.kind === 'title-menu-truncated' && re.test(f.selector));
  expect(at(/bad-short/)).toBe(true);
  expect(at(/bad-long/)).toBe(true);
  expect(at(/good-/)).toBe(false);
  expect(r.examined).toBe(4);
});

test('빈 상태 종류: 행 없는 목록의 패널·3단계·(b) 둘, 행 있는 목록의 (b)를 잡고, 맞는 쌍둥이는 잡지 않는다(T23.6, M17h 리뷰 D4)', async ({ page }) => {
  const inline = '<p class="empty empty-inline">받은 영상이 여기 보여요</p>';
  const panel = '<div class="empty empty-panel">받은 영상이 없어요</div>';
  const steps = '<ol class="steps"><li>하나</li><li>둘</li><li>셋</li></ol>';
  const row = '<article data-job-id="1">받다 만 작업</article>';
  const cases: [string, string, boolean][] = [
    ['행 없음·(b) 하나', inline, false],
    ['행 있음·빈 상태 0', row, false],
    ['행 없음·패널', panel, true],
    ['행 없음·(b) + 3단계', inline + steps, true],
    ['행 없음·빈 상태 0', '', true],
    ['행 없음·(b) 둘', inline + inline, true],
    ['행 있음·(b)', row + inline, true],
    ['숨은 패널은 세지 않음', inline + '<div class="empty empty-panel" hidden>숨음</div>', false],
  ];
  for (const [name, html, bad] of cases) {
    await page.setContent(`<!doctype html><html><body>${html}</body></html>`);
    expect(!!(await emptyKind(page)), name).toBe(bad);
  }
});

test('스크롤 맡기기·되돌리기: 문서 자체(html)와 선택자가 같은 두 상자의 스크롤을 예외 없이 제자리로, 사이에 새로 스크롤된 상자는 0으로(M17h 리뷰 D3)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  // 상자 둘은 클래스·위치가 같아 5단계 선택자로는 가릴 수 없다(nth-of-type이 붙지 않게 각자 다른 부모 아래)
  const box = (id: string) => `<section><div><div class="sc" data-id="${id}" style="height:100px;overflow:auto"><div style="height:600px"></div></div></div></section>`;
  await page.setContent(`<!doctype html><html><body style="margin:0">${box('a')}${box('b')}${box('c')}<div style="height:3000px"></div></body></html>`);
  await page.evaluate(installHelpers);
  await page.evaluate(() => {
    document.scrollingElement!.scrollTop = 300;
    (document.querySelector('[data-id="a"]') as HTMLElement).scrollTop = 50;
    (document.querySelector('[data-id="b"]') as HTMLElement).scrollTop = 120;
  });
  await saveScroll(page, 't');
  await page.evaluate(() => {
    document.scrollingElement!.scrollTop = 0;
    (document.querySelector('[data-id="a"]') as HTMLElement).scrollTop = 0;
    (document.querySelector('[data-id="b"]') as HTMLElement).scrollTop = 10;
    (document.querySelector('[data-id="c"]') as HTMLElement).scrollTop = 200;
  });
  await restoreScroll(page, 't');
  const got = await page.evaluate(() => [document.scrollingElement!.scrollTop, ...[...document.querySelectorAll('.sc')].map((e) => e.scrollTop)]);
  expect(got).toEqual([300, 50, 120, 0]);
  // 예전 방식(선택자로 적기)은 문서 자체에 빈 선택자를 내 되돌릴 때 던졌다: 같은 입력에서 그 사실을 고정한다
  expect(await page.evaluate(() => window.__vf.sel(document.documentElement))).toBe('');
});

test('제목 메뉴: 고정 층이 [⋯]을 덮어 포인터로 못 눌러도 키보드로 열어 잰다(M17h 리뷰 D3, 아주 크게 320 토스트)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await page.setContent(`<!doctype html><html><body>
    <article class="item covered"><span class="job-title" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;width:300px">짧은 제목</span>
      <button type="button" aria-haspopup="menu" data-items="주소 복사|제목 전체 보기">⋯</button></article>
    <div style="position:fixed;inset:0;background:rgba(0,0,0,.01)"></div>
    <script>
      document.addEventListener('click', (e) => {
        const b = e.target.closest('[aria-haspopup]');
        if (!b) return;
        const m = document.createElement('div');
        m.setAttribute('role', 'menu');
        for (const l of b.dataset.items.split('|')) { const i = document.createElement('button'); i.setAttribute('role', 'menuitem'); i.textContent = l; m.append(i); }
        b.after(m);
        const close = (k) => { if (k.key === 'Escape') { m.remove(); document.removeEventListener('keydown', close); } };
        document.addEventListener('keydown', close);
      });
    </script></body></html>`);
  await page.evaluate(installHelpers);
  const r = await titleMenu(page, '제목 전체 보기');
  // 덮였어도 건너뛰지 않는다: 안 잘린 제목에 [제목 전체 보기]가 있는 결함을 잡는다
  expect(r.examined).toBe(1);
  expect(r.findings.some((f) => f.kind === 'title-menu-truncated' && /covered/.test(f.selector))).toBe(true);
});

test('목록 Tab 정지점: 현재 행의 도움말 링크(role=link)는 정지점으로 세고, 다른 행 링크가 새면 잡는다(M12 L2 링크, M17h)', async ({ page }) => {
  const html = (leak: boolean) => `<section><div class="groups"><ul>
    <li><article data-job-id="1" tabindex="0">하나 <span role="link" tabindex="0">도움말</span><button>지우기</button></article></li>
    <li><article data-job-id="2" tabindex="-1">둘 <span role="link" tabindex="${leak ? 0 : -1}">도움말</span><button tabindex="-1">지우기</button></article></li>
  </ul></div><button>목록 밖</button></section>`;
  await run(page, html(false));
  expect((await listTabStops(page)).findings).toEqual([]);
  await run(page, html(true));
  expect((await listTabStops(page)).findings.some((f) => f.kind === 'list-tab-stops')).toBe(true);
});

test('강제 색 이중선: sticky 머리 줄 밑으로 스크롤된 테두리 상자는 다른 층이라 잡지 않는다(M17h)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 300 });
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run2(
    page,
    `<header class="bar" style="position:sticky;top:0;height:40px;background:Canvas;z-index:1"><button class="bar-btn" style="border:1px solid CanvasText;height:40px;width:200px">툴바</button></header>
     <div class="under" style="border:1px solid CanvasText;height:400px;margin-top:-41px">아래 상자</div>`,
  );
  expect(r.findings.filter((f) => f.check === 'forced')).toEqual([]);
});

test('겹침: 열린 팝업 메뉴가 밑의 단추를 덮는 것은 세지 않고, 메뉴 안 항목끼리 덮으면 잡는다(M17h)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const r = await run2(
    page,
    `<div style="position:relative;height:120px"><button class="under-btn" style="position:absolute;top:40px;left:20px;width:120px;height:32px">취소</button>
       <div role="menu" style="position:absolute;top:0;left:0;width:200px;height:110px;background:#fff;border:1px solid #767676">
         <button role="menuitem" class="mi-a" style="position:absolute;top:8px;left:8px;width:150px;height:32px">주소 복사</button>
         <button role="menuitem" class="mi-b" style="position:absolute;top:12px;left:8px;width:150px;height:32px;background:#eee">지우기</button></div></div>`,
  );
  expect(hit(r, 'overlap', 'control-covered', /under-btn/)).toBe(false);
  expect(hit(r, 'overlap', 'control-covered', /mi-a/)).toBe(true);
});

test('강제 색 이중선: 스크롤 영역 위 끝에서 잘려 안 보이는 행 테두리는 위 툴바 단추와 나란해도 잡지 않는다(M17h)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 300 });
  await page.emulateMedia({ forcedColors: 'active' });
  const r = await run2(
    page,
    `<div style="height:40px"><button class="tb" style="border:1px solid CanvasText;height:36px;width:200px;box-sizing:border-box">툴바</button></div>
     <div class="scroller" style="height:200px;overflow:auto"><div class="clipped" style="border:1px solid CanvasText;height:400px;margin-top:-2.5px;width:300px">잘린 윗변</div></div>`,
  );
  // 잘린 띠(37.5~38.5)와 툴바 단추 아랫변(35~36)은 1.5px 틈이지만 띠가 스크롤 영역(40~) 밖이라 그려지지 않는다
  expect(r.findings.filter((f) => f.check === 'forced')).toEqual([]);
});

test('조각 구분: 감긴 줄 맨 앞의 가운뎃점을 잡고, 가운뎃점을 앞 조각에 붙인 쌍둥이·붙여 쓴 가운뎃점은 잡지 않는다(MG1)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 231 });
  const box = 'style="width:192px;font-size:24px;line-height:32px"';
  const r = await run2(
    page,
    `<p class="sep-bad" ${box}>업데이트 받는 중 · 45%</p>
     <p class="sep-span-bad" ${box}><span>업데이트 받는 중</span><span aria-hidden="true"> · </span><span>45%</span></p>
     <p class="sep-good" ${box}>업데이트 받는 중\u00a0· 45%</p>
     <p class="sep-joined" style="width:130px;font-size:24px;line-height:32px">네이버·치지직과 제휴</p>`,
  );
  expect(hit(r, 'layout', 'sep-line-start', /sep-bad/)).toBe(true);
  expect(hit(r, 'layout', 'sep-line-start', /sep-span-bad/)).toBe(true);
  expect(hit(r, 'layout', 'sep-line-start', /sep-good/)).toBe(false);
  expect(hit(r, 'layout', 'sep-line-start', /sep-joined/)).toBe(false);
  expect(r.examined['sep-line-start']).toBeGreaterThanOrEqual(3);
});

// ───────── UI 개편 M18 탐침(DC-67·DC-68·DC-69·DC-70·DC-71) ─────────
const M18_CSS = `.dialog{display:flex;flex-direction:column;width:440px;padding:20px;box-sizing:border-box}
  .dialog>h2{margin:0;font-size:20px;line-height:28px}.dialog-body{margin-top:12px}
  .actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:20px}.actions>.tone-danger{margin-inline-end:auto}
  .btn{height:32px;padding:0 12px}`;
const m18Dialog = (cls: string, o: { role?: string; desc?: string; body?: string; buttons?: string; title?: string; style?: string } = {}) => `
  <div class="dialog ${cls}" role="${o.role ?? 'alertdialog'}" aria-modal="true" aria-labelledby="${cls}-t" aria-describedby="${o.desc ?? `${cls}-d`}" style="${o.style ?? ''}">
    <h2 id="${cls}-t">${o.title ?? '다운로드를 취소할까요?'}</h2>
    <div class="dialog-body">${o.body ?? `<p id="${cls}-d">받은 2.4GB를 지워요.</p>`}</div>
    <div class="actions">${o.buttons ?? `<button class="btn tone-danger">취소하고 지우기</button><button class="btn btn-primary">계속 받기</button>`}</div>
  </div>`;

test('대화상자 role·설명: role=dialog·설명 없음·목록을 품은 설명·첫 블록 아님을 잡고, alertdialog + 첫 문단 쌍둥이와 이름 블록 + 문단 둘은 잡지 않는다(M18 T67.2)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 1600 });
  const r = await run2(
    page,
    m18Dialog('good') +
      m18Dialog('two', { desc: 'two-n two-d', body: '<p id="two-n">아주 긴 이름.mp4</p><p id="two-d">지금 있는 파일을 지워요.</p>' }) +
      m18Dialog('role-bad', { role: 'dialog' }) +
      m18Dialog('none-bad', { desc: '' }) +
      m18Dialog('list-bad', { body: '<div id="list-bad-d">가져올 것<ul><li>저장 폴더</li></ul></div>' }) +
      m18Dialog('order-bad', { body: '<p>앞 문단</p><p id="order-bad-d">뒤 문단</p>' }),
    M18_CSS,
  );
  expect(hit(r, 'dialog', 'role', /role-bad/)).toBe(true);
  expect(hit(r, 'dialog', 'describedby', /none-bad/)).toBe(true);
  expect(hit(r, 'dialog', 'describedby', /list-bad/)).toBe(true);
  expect(hit(r, 'dialog', 'describedby', /order-bad/)).toBe(true);
  expect(r.findings.filter((f) => /good|two/.test(f.selector) && f.check === 'dialog' && f.kind !== 'single-modal')).toEqual([]);
  expect(r.examined['dialog-m18']).toBe(6);
});

test('대화상자 단추 자리: 위험 단추가 채움 옆·채움이 DOM 처음·neutral 간격 틀림을 잡고, 맞는 쌍둥이는 잡지 않는다(M18 T67.4)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 1400 });
  const r = await run2(
    page,
    m18Dialog('good') +
      m18Dialog('neutral', { buttons: '<button class="btn">녹화 마치기</button><button class="btn btn-primary">계속 받기</button>' }) +
      m18Dialog('dng-bad', { buttons: '<button class="btn tone-danger" style="margin-inline-end:0">취소하고 지우기</button><button class="btn btn-primary">계속 받기</button>' }) +
      m18Dialog('first-bad', { buttons: '<button class="btn btn-primary" style="order:2">계속 받기</button><button class="btn" style="order:1">녹화 마치기</button>' }) +
      m18Dialog('gap-bad', { buttons: '<button class="btn" style="margin-inline-end:20px">녹화 마치기</button><button class="btn btn-primary">계속 받기</button>' }),
    M18_CSS,
  );
  expect(hit(r, 'dialog', 'button-geometry', /dng-bad/)).toBe(true);
  expect(hit(r, 'dialog', 'button-geometry', /first-bad/)).toBe(true);
  expect(hit(r, 'dialog', 'button-geometry', /gap-bad/)).toBe(true);
  expect(r.findings.filter((f) => /good|neutral/.test(f.selector) && f.check === 'dialog' && f.kind !== 'single-modal')).toEqual([]);
});

test('대화상자 제목 줄: 이름을 품은 제목이 세 줄로 감기면 잡고, 짧은 질문 쌍둥이는 잡지 않는다(M18 T70.3)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  const narrow = 'width:300px';
  const r = await run2(
    page,
    m18Dialog('title-bad', { style: narrow, title: '‘아주 아주 긴 이름이 붙은 다시보기 영상 파일 이름 예시.mp4’ 파일을 덮어쓸까요?' }) +
      m18Dialog('title-good', { style: narrow, title: '같은 이름의 파일을 덮어쓸까요?' }),
    M18_CSS,
  );
  expect(hit(r, 'dialog', 'title-lines', /title-bad/)).toBe(true);
  expect(hit(r, 'dialog', 'title-lines', /title-good/)).toBe(false);
});

test('크기 글자: 정수부 네 자리(1023KB·1000.0MB/s)를 잡고, 0.99MB·999B·1000TB·네 자리 다른 숫자는 잡지 않는다(M18 T68.6)', async ({ page }) => {
  const r = await run2(
    page,
    `<p class="sz-bad1">받는 중 · 1023KB / 2.0MB</p><p class="sz-bad2">속도 1000.0MB/s</p>
     <p class="sz-good1">0.99MB · 999B</p><p class="sz-good2">1000TB</p><p class="sz-good3">2026년 1234번째</p>`,
  );
  expect(hit(r, 'format', 'size-4digit', /sz-bad1/)).toBe(true);
  expect(hit(r, 'format', 'size-4digit', /sz-bad2/)).toBe(true);
  expect(r.findings.filter((f) => /sz-good/.test(f.selector))).toEqual([]);
  expect(r.examined['size-digits']).toBeGreaterThanOrEqual(4);
});

test('작업 행 순서: 생방송 행 [녹화 마치기]가 [취소] 뒤·메뉴 안이면 잡고, 건너뜀 행 [열기]가 다른 묶음이면 잡는다. 맞는 쌍둥이는 잡지 않는다(M18 T69.6·T70.5)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 800 });
  const row = (cls: string, status: string, playback: string, inner: string) =>
    `<article class="item ${cls}" data-status="${status}" data-playback="${playback}"><div class="job-actions" style="display:flex;gap:8px">${inner}</div></article>`;
  const b = (a: string, txt: string) => `<button class="btn" data-action="${a}">${txt}</button>`;
  const r = await run2(
    page,
    row('live-good', 'running', 'live', `<div class="fit-row">${b('stop', '녹화 마치기')}<div class="fit-row">${b('cancel', '취소')}</div></div>`) +
      row('live-bad', 'running', 'live', `<div class="fit-row"><div class="fit-row">${b('cancel', '취소')}</div>${b('stop', '녹화 마치기')}</div>`) +
      row('live-menu', 'running', 'live', `<div class="fit-row">${b('cancel', '취소')}<div role="menu">${b('stop', '녹화 마치기')}</div></div>`) +
      row('vod-run', 'running', 'vod', `<div class="fit-row">${b('pause', '일시정지')}${b('cancel', '취소')}</div>`) +
      row('skip-good', 'skipped', 'vod', `<div class="fit-row">${b('openFile', '열기')}${b('overwrite', '덮어쓰고 받기…')}</div>`) +
      row('skip-bad', 'skipped', 'vod', `<div class="fit-row">${b('openFile', '열기')}</div><div class="fit-row">${b('overwrite', '덮어쓰고 받기…')}</div>`),
  );
  expect(hit(r, 'row', 'live-stop-order', /live-bad/)).toBe(true);
  expect(hit(r, 'row', 'live-stop-order', /live-menu/)).toBe(true);
  expect(hit(r, 'row', 'open-overwrite-line', /skip-bad/)).toBe(true);
  expect(r.findings.filter((f) => /live-good|vod-run|skip-good/.test(f.selector) && f.check === 'row')).toEqual([]);
  expect(r.examined['row-m18']).toBe(5);
});

test('홈 띠: 가져오기 알림이 카드 위·좁은 폭이면 잡고, 카드 아래 열 폭 쌍둥이는 잡지 않는다(M18 T71.1·T71.7)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 900 });
  const home = (cls: string, inner: string) => `<div class="home ${cls}" style="width:600px">${inner}</div>`;
  const url = '<form class="urlbar" style="height:40px">주소</form>';
  const card = '<div class="card-slot" style="height:120px">카드</div>';
  const list = '<div class="list"><h2 class="list-title">다운로드</h2></div>';
  const good = home('h-good', url + card + '<div class="legacy-notice" style="height:60px">예전 설정</div>' + list);
  const r = await run2(page, good);
  expect(r.findings.filter((f) => f.check === 'home')).toEqual([]);
  expect(r.examined['home-band']).toBe(4);
  const bad = home('h-bad', url + '<div class="legacy-notice" style="height:60px">예전 설정</div>' + card + list);
  const r2 = await run2(page, bad);
  expect(r2.findings.some((f) => f.kind === 'band-order' && /legacy-notice/.test(f.selector) && /DOM/.test(f.value))).toBe(true);
  const narrow = home('h-narrow', url + card + '<div class="legacy-notice" style="height:60px;width:400px">예전 설정</div>' + list);
  const r3 = await run2(page, narrow);
  expect(hit(r3, 'home', 'band-order', /legacy-notice/)).toBe(true);
});

// ───────── UI 개편 M10(DC-74·DC-79·DC-86) ─────────
test('글자 여백 tight: 컨트롤 잉크-테두리 4px 미만(2px)을 잡고, 6px 쌍둥이·0px(닿음은 touch)은 tight로 잡지 않는다(T86.4·T79.2)', async ({ page }) => {
  const r = await run2(page, `
    <button class="t-bad" style="border:1px solid #000;padding:10px 2px;font-size:20px;line-height:1;background:#fff">값을 찾는 방법</button>
    <button class="t-good" style="border:1px solid #000;padding:10px 6px;font-size:20px;line-height:1;background:#fff">값을 찾는 방법</button>
    <button class="t-touch" style="border:1px solid #000;padding:10px 0;font-size:20px;line-height:1;background:#fff">값을 찾는 방법</button>
    <div class="t-box" style="border:1px solid #000;padding:10px 2px">상자 글은 컨트롤이 아니다</div>`);
  expect(hit(r, 'text-inset', 'tight', /t-bad/)).toBe(true);
  expect(hit(r, 'text-inset', 'tight', /t-good/)).toBe(false);
  expect(hit(r, 'text-inset', 'tight', /t-touch/)).toBe(false);
  expect(hit(r, 'text-inset', 'touch', /t-touch/)).toBe(true);
  expect(hit(r, 'text-inset', 'tight', /t-box/)).toBe(false);
});

const SHAPE: SettingsShape = { order: ['저장 위치', '받기', '계정', '정보'], cookie: '네이버 로그인 정보', account: '계정' };
const sec = (id: string, title: string, body = '<div class="row">행</div>') =>
  `<div class="settings-section"><h2 id="${id}">${title}</h2><div class="surface surface-group" role="group" aria-labelledby="${id}">${body}</div></div>`;
const cookieRowHtml = `<details class="disclosure-row"><summary class="row"><span class="row-main"><span class="row-label">네이버 로그인 정보</span><span class="row-help">저장됨</span></span></summary><div>안</div></details>`;
const runShape = async (page: Page, html: string) => {
  await page.setContent(`<!doctype html><html><body><div class="settings" data-settings-root>${html}</div></body></html>`);
  await page.evaluate(installHelpers);
  await page.evaluate(installHelpers2);
  return page.evaluate(([targets, settings]) => window.__vf2.run({ targets, settings }), [TARGETS, SHAPE] as const);
};

test('설정 구조: h2 없는 최상위 펼침·순서 어긋남·쿠키 행이 계정 마지막이 아님·쿠키 행 둘을 잡고, 맞는 쌍둥이는 잡지 않는다(T74.1·T74.3)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const good = sec('a', '저장 위치') + sec('b', '받기') + sec('c', '계정', `<div class="row">채널</div>${cookieRowHtml}`) + sec('d', '정보');
  const ok = await runShape(page, `<div class="notice">저장 오류</div>${good}`);
  // 이 조각에는 앱 CSS가 없어 첫 단 굵기(kind tier, 따로 쌍둥이가 있다)는 여기서 보지 않는다
  expect(ok.findings.filter((f) => f.check === 'settings' && f.kind !== 'tier')).toEqual([]);
  expect(ok.examined['settings-shape']).toBe(4);
  // 옛 모양: '고급' 펼침 카드(h2 없음)에 쿠키
  const old = await runShape(page, sec('a', '저장 위치') + sec('b', '받기') + sec('c', '계정') + `<details class="disclosure"><summary><span class="row-label">네이버 로그인 정보</span></summary></details>` + sec('d', '정보'));
  expect(old.findings.some((f) => f.check === 'settings' && f.kind === 'section-shape' && /최상위 펼침/.test(f.value))).toBe(true);
  expect(old.findings.some((f) => f.check === 'settings' && /마지막 행이 아니다/.test(f.value))).toBe(true);
  // 순서가 다름
  const order = await runShape(page, sec('b', '받기') + sec('a', '저장 위치') + sec('c', '계정', cookieRowHtml) + sec('d', '정보'));
  expect(order.findings.some((f) => f.check === 'settings' && /절 순서/.test(f.value))).toBe(true);
  // 쿠키 행이 계정 그룹 가운데, 그룹이 h2로 이름 붙지 않음
  const mid = await runShape(page, sec('a', '저장 위치') + sec('b', '받기') + sec('c', '계정', `${cookieRowHtml}<div class="row">채널</div>`) + `<div class="settings-section"><h2 id="d">정보</h2><div role="group">행</div></div>`);
  expect(mid.findings.some((f) => f.check === 'settings' && /마지막 행이 아니다/.test(f.value))).toBe(true);
  expect(mid.findings.some((f) => f.check === 'settings' && /labelledby된 그룹 0개/.test(f.value))).toBe(true);
  // 쿠키 행 둘
  const two = await runShape(page, sec('a', '저장 위치') + sec('b', '받기') + sec('c', '계정', cookieRowHtml + cookieRowHtml) + sec('d', '정보'));
  expect(two.findings.some((f) => f.check === 'settings' && /펼침 행 2개/.test(f.value))).toBe(true);
});

test('펼침 깊이: details 셋 겹침과 aria-expanded 영역 안 details 둘을 잡고, 두 단은 잡지 않는다(T74.3)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const d = (inner: string) => `<details open><summary>머리</summary>${inner}</details>`;
  const ok = await runShape(page, sec('a', '저장 위치', d(d('끝'))));
  expect(ok.findings.filter((f) => f.kind === 'expander-depth')).toEqual([]);
  expect(ok.examined['expander-depth']).toBe(2);
  const deep = await runShape(page, sec('a', '저장 위치', d(d(d('끝')))));
  expect(deep.findings.filter((f) => f.kind === 'expander-depth')).toHaveLength(1);
  const mixed = await runShape(page, sec('a', '저장 위치', `<button aria-expanded="true" aria-controls="p">머리</button><div id="p">${d(d('끝'))}</div>`));
  expect(mixed.findings.filter((f) => f.kind === 'expander-depth')).toHaveLength(1);
});

// 쿠키 펼침 행 탐침(T79.1): 고친 모양(상태 글은 머리 라벨 아래 한 곳, 스위치 옆 글자 없음, 칸 전폭)과 옛 모양(DF-56: 스위치 왼쪽 '저장됨', 칸 고정 폭)
const cookieDom = (fixed: boolean) => `<div style="width:600px;font:13px/20px sans-serif">
  <details open class="disclosure-row"><summary class="row" style="display:flex;padding:6px 12px"><span class="row-main" style="display:flex;flex-direction:column;flex:1"><span class="row-label">네이버 로그인 정보</span>${fixed ? '<span class="row-help">저장됨</span>' : ''}</span></summary>
    <div style="padding:0 12px 12px">
      <div class="row" style="display:flex;align-items:center"><span class="row-main" style="flex:1"><span class="row-label">사용</span></span>
        <span class="row-control" style="display:flex;align-items:center;gap:4px">${fixed ? '' : '<span>저장됨</span>'}<button role="switch" aria-checked="false" style="width:40px;height:20px"></button></span></div>
      <div class="fieldrow" style="display:grid;grid-template-columns:minmax(0,1fr)"><span>NID_AUT</span><div><div class="field-wrap" style="${fixed ? '' : 'width:186px'}"><input type="password" aria-labelledby="l1" style="width:100%;box-sizing:border-box"></div></div></div>
    </div></details></div>`;

test('쿠키 행 탐침: 옛 모양의 스위치 옆 상태 글·머리에 없는 상태 글·고정 폭 칸을 잡고, 고친 모양은 잡지 않는다(T79.1)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const want = { label: '네이버 로그인 정보', saved: '저장됨', notSaved: '저장된 값 없음' };
  await page.setContent(`<!doctype html><html><body>${cookieDom(true)}</body></html>`);
  const ok = await cookieProbe(page, want);
  expect(ok.findings).toEqual([]);
  expect(ok.examined).toBeGreaterThanOrEqual(4);
  await page.setContent(`<!doctype html><html><body>${cookieDom(false)}</body></html>`);
  const bad = await cookieProbe(page, want);
  const kinds = bad.findings.map((f) => f.kind);
  expect(kinds).toContain('cookie-switch-text');
  expect(kinds).toContain('cookie-status-place');
  expect(kinds).toContain('cookie-field-width');
  // 닫힌 행은 준비 실패로
  await page.setContent(`<!doctype html><html><body>${cookieDom(true).replace('<details open', '<details')}</body></html>`);
  expect((await cookieProbe(page, want)).findings.map((f) => f.kind)).toEqual(['cookie-row']);
  // 상태 글이 둘이면
  await page.setContent(`<!doctype html><html><body>${cookieDom(true)}<p>저장됨</p></body></html>`);
  expect((await cookieProbe(page, want)).findings.map((f) => f.kind)).toContain('cookie-status-count');
});

test('보인 시간(dialog/timed-visible): 가려진 동안 센 실행·일찍 실행·실행 없음·가려진 D9 그림을 잡고, 맞는 쌍둥이는 잡지 않는다(F6-M4 T73.6)', () => {
  const good = { execWhileHidden: 0, shownWhileHidden: false, shownAfter: true, execBefore30: 0, execAfter30: 1 };
  expect(judgeTimedVisible(good)).toEqual([]);
  const kinds = (o: Partial<typeof good>) => judgeTimedVisible({ ...good, ...o }).map((f) => `${f.check}/${f.kind}:${f.name}`);
  expect(kinds({ execWhileHidden: 1 })).toEqual(['dialog/timed-visible:counted-hidden']);
  expect(kinds({ shownWhileHidden: true })).toEqual(['dialog/timed-visible:shown-behind']);
  expect(kinds({ execBefore30: 1, execAfter30: 1 })).toEqual(['dialog/timed-visible:early']);
  expect(kinds({ execAfter30: 0 })).toEqual(['dialog/timed-visible:count']);
  expect(kinds({ execAfter30: 2 })).toEqual(['dialog/timed-visible:count']);
  expect(kinds({ shownAfter: false, execAfter30: 0 })).toEqual(['dialog/timed-visible:never-shown']);
});

// ── UI 개편 M19a: 파일 이름 규칙 입력칸 줄(DC-76 T76.7·T76.8)·설정 그룹 두 단 위계(DC-78 T78.2·T78.3·T78.9)·load-shift 예외(T76.8) ──
const templateDom = (opts: { wrap: boolean; btnH?: number; inputW?: string; indentActs?: number }) => `<div style="width:${opts.wrap ? 280 : 640}px;padding:6px 12px">
  <div class="template" data-template-row>
    <div class="row" style="display:flex;flex-wrap:wrap"><div class="row-main" style="flex:1 1 100%"><span class="row-label">파일 이름 규칙</span></div>
      <div class="row-control" style="flex:1 1 100%;display:flex">
        <div class="field-line" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;flex:1 1 100%">
          <span class="field-line-input" style="display:flex;flex:1 1 ${opts.inputW ?? '240px'};min-width:0${opts.wrap ? ';flex-basis:100%' : ''}"><input class="field" aria-label="규칙" style="width:100%;height:28px;box-sizing:border-box"></span>
          <div class="field-line-actions" style="display:flex;gap:8px${opts.indentActs ? `;margin-left:${opts.indentActs}px` : ''}"><button class="btn btn-sm" style="height:${opts.btnH ?? 24}px">저장</button><button class="btn btn-sm" style="height:${opts.btnH ?? 24}px">기본값으로</button></div>
        </div></div></div>
    <p class="preview">예: 이름.mp4</p>
  </div></div>`;
const runLine = async (page: Page, html: string, sameLine: boolean) => {
  await page.setContent(`<!doctype html><html><body style="margin:0;font:13px/20px sans-serif">${html}</body></html>`);
  await page.evaluate(installHelpers);
  await page.evaluate(installHelpers2);
  return page.evaluate(([targets, s]) => window.__vf2.run({ targets, templateSameLine: s }), [TARGETS, sameLine] as const);
};
const lineHits = (r: Static2Result) => r.findings.filter((f) => f.check === 'settings' && f.kind === 'template-line').map((f) => f.value);

test('파일 이름 규칙 입력칸 줄: 넓은 창 같은 줄·좁은 창 다음 줄 시작선은 통과, 감김·높은 단추·좁은 칸·들여 쓴 묶음·기대와 다른 줄을 잡는다(T76.7·T76.8)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const ok = await runLine(page, templateDom({ wrap: false }), true);
  expect(lineHits(ok)).toEqual([]);
  expect(ok.examined['template-line']).toBe(1);
  const okWrap = await runLine(page, templateDom({ wrap: true }), false);
  expect(lineHits(okWrap)).toEqual([]);
  // 넓은 창인데 감김(기대와 다른 줄)
  expect(lineHits(await runLine(page, templateDom({ wrap: true }), true)).some((v) => /감겼다/.test(v))).toBe(true);
  // 좁은 레이아웃인데 같은 줄
  expect(lineHits(await runLine(page, templateDom({ wrap: false }), false)).some((v) => /같은 줄이다/.test(v))).toBe(true);
  // 단추가 입력칸보다 높아 행이 늘어남(높이 차)·윗변 차
  const tall = lineHits(await runLine(page, templateDom({ wrap: false, btnH: 40 }), true));
  expect(tall.some((v) => /높이 차/.test(v))).toBe(true);
  // 입력칸이 240 밑으로 줄어듦
  expect(lineHits(await runLine(page, templateDom({ wrap: false, inputW: '100px' }).replace('width:640px', 'width:420px').replace('flex:1 1 100px', 'flex:0 0 100px'), true)).some((v) => /입력칸 폭/.test(v))).toBe(true);
  // 감긴 묶음이 들여 써짐
  expect(lineHits(await runLine(page, templateDom({ wrap: true, indentActs: 16 }), false)).some((v) => /왼쪽 변/.test(v))).toBe(true);
});

const tierGroup = (body: string) => `<div data-settings-root><div class="settings-section"><h2 id="h">계정</h2><div class="surface surface-group" role="group" aria-labelledby="h" style="width:600px">${body}</div></div></div>`;
const headRow = (label: string, id = '') => `<div class="row row-head" style="display:flex;padding:6px 12px"><div class="row-main"><span class="row-label"${id ? ` id="${id}"` : ''} style="font-weight:600">${label}</span></div></div>`;
const item = (label: string, w = 400) => `<div class="row" role="listitem" style="display:flex;padding:6px 12px"><div class="row-main"><span class="row-label" style="font-weight:${w}">${label}</span></div></div>`;
const cookieHead = `<details class="disclosure-row"><summary class="row" style="display:flex;padding:6px 12px"><span class="row-main"><span class="row-label" style="font-weight:600">네이버 로그인 정보</span></span></summary></details>`;
const runTier = async (page: Page, html: string) => {
  await page.setContent(`<!doctype html><html><body style="margin:0;font:13px/20px sans-serif">${html}</body></html>`);
  await page.evaluate(installHelpers);
  await page.evaluate(installHelpers2);
  return page.evaluate((targets) => window.__vf2.run({ targets }), TARGETS);
};
const tierHits = (r: Static2Result) => r.findings.filter((f) => f.check === 'settings' && f.kind === 'tier').map((f) => f.value);

test('설정 두 단 위계: 고친 모양(머리 굵게 + 이름 붙은 목록)은 통과, 같은 모양 행·이름 없는 목록·빈 목록·굵기 같은 항목·어긋난 머리를 잡는다(T78.2·T78.3·T78.9)', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const good = tierGroup(`${headRow('테스트 채널')}${headRow('편집자', 'ed')}<div class="row-list" role="list" aria-labelledby="ed">${item('편집자 하나')}${item('편집자 둘')}</div>${cookieHead}`);
  const ok = await runTier(page, good);
  expect(tierHits(ok)).toEqual([]);
  expect(ok.examined['settings-tier']).toBe(1);
  // 옛 모양(DF-53): 편집자 행이 머리와 같은 모양으로 그룹에 바로
  const old = tierHits(await runTier(page, tierGroup(`${headRow('편집자', 'ed')}<div class="row" style="display:flex"><div class="row-main"><span class="row-label">편집자 하나</span></div></div>${cookieHead}`)));
  expect(old.some((v) => /머리 행도 목록 항목도 아닌/.test(v))).toBe(true);
  // 이름 없는 목록·빈 목록
  const nameless = tierHits(await runTier(page, tierGroup(`${headRow('편집자', 'ed')}<div role="list">${item('편집자 하나')}</div><div role="list" aria-labelledby="ed"></div>`)));
  expect(nameless.some((v) => /이름 붙지 않았다/.test(v))).toBe(true);
  expect(nameless.some((v) => /빈 목록/.test(v))).toBe(true);
  // 둘째 단 굵기 = 첫 단
  expect(tierHits(await runTier(page, tierGroup(`${headRow('편집자', 'ed')}<div role="list" aria-labelledby="ed">${item('편집자 하나', 600)}</div>`))).some((v) => /둘째 단/.test(v))).toBe(true);
  // 첫 단 굵기 400·들여 쓴 머리
  const weak = tierHits(await runTier(page, tierGroup(`${headRow('테스트 채널')}<div class="row row-head" style="display:flex;padding:6px 28px"><div class="row-main"><span class="row-label" style="font-weight:400">편집자</span></div></div>`)));
  expect(weak.some((v) => /600 이상/.test(v))).toBe(true);
  expect(weak.some((v) => /왼쪽 x/.test(v))).toBe(true);
});

test('불러오기 전후 예외: 예외 라벨 행이 한 줄 늘어도 그 행과 그만큼 밀린 아래 행은 세지 않고, 예외가 아닌 조건·더 밀린 행은 잡는다(T76.8)', async ({ page }) => {
  const html = `<div class="row" style="display:flex;padding:6px 12px"><span class="row-label">파일 이름 규칙</span><span class="v" style="display:block;width:80px;height:28px"></span></div>
    <div class="row" style="display:flex;padding:6px 12px"><span class="row-label">글자 크기</span><span class="w" style="display:block;width:80px;height:28px"></span></div>`;
  await run2(page, html);
  const before = await page.evaluate(() => window.__vf2.rows());
  await page.evaluate(() => ((document.querySelector('.v') as HTMLElement).style.height = '52px'));
  const after = await page.evaluate(() => window.__vf2.rows());
  expect(loadShift(before, after, ['파일 이름 규칙'])).toEqual([]);
  // 예외 없이(넓은 창 조건)는 둘 다 잡는다
  expect(loadShift(before, after).map((f) => f.name).sort()).toEqual(['글자 크기', '파일 이름 규칙']);
  // 아래 행이 제 높이까지 바뀌면(예외 밖) 잡는다
  await page.evaluate(() => ((document.querySelector('.w') as HTMLElement).style.height = '40px'));
  const worse = loadShift(before, await page.evaluate(() => window.__vf2.rows()), ['파일 이름 규칙']);
  expect(worse.map((f) => f.name)).toEqual(['글자 크기']);
});
