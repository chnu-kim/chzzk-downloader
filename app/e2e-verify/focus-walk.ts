// (d) 포커스 표시·가려짐과 (f) 대화상자 포커스 가둠·첫 포커스·Esc를 Node 쪽에서 키보드로 돈다.
// verify.spec(실제 장면)과 selftest.spec(합성 결함)이 같은 함수를 쓴다.
import type { Page } from '@playwright/test';
import type { Finding, FocusInfo } from './page-checks';

/** Tab 순회 상한(한 화면에 이보다 많은 Tab 정지점이 있으면 앞부분만 본다 — notes에 남긴다) */
export const MAX_TABS = 70;

/** 앱보다 먼저 싣는다: 포커스가 거쳐 간 요소를 기억해 대화상자를 연 요소(opener)가 있었는지 안다 */
export const focusLogInit = () => {
  const log: Element[] = [];
  (window as unknown as { __vfFocusLog: Element[] }).__vfFocusLog = log;
  document.addEventListener('focusin', (e) => log.push(e.target as Element), true);
};

export interface WalkResult {
  findings: Finding[];
  notes: string[];
  stops: number;
  /** 처음 실패한 포커스 순간에 부르면 찍는다 */
}

export async function walkFocus(page: Page, onFirstFail?: () => Promise<void>): Promise<WalkResult> {
  const findings: Finding[] = [];
  const notes: string[] = [];
  const add = (f: Omit<Finding, 'phase'>, phase: string) => findings.push({ ...f, phase });
  const info = (): Promise<FocusInfo> => page.evaluate(() => window.__vf.focusInfo());

  const modal = await page.evaluate(() => window.__vf.modal());
  if (modal) {
    const fi = await info();
    if (fi.none || fi.inModal === false) add({ check: 'dialog', kind: 'initial-focus', sc: '2.4.3', selector: fi.selector || 'body', name: fi.name, value: `열린 뒤 포커스가 대화상자(${modal}) 밖` }, 'dialog');
  }

  let failedOnce = false;
  const seen = new Set<string>();
  let first: string | null = null;
  let bodyHits = 0;
  let cycled = false;
  let stops = 0;
  for (let i = 0; i < MAX_TABS; i++) {
    await page.keyboard.press('Tab');
    const fi = await info();
    if (fi.none) {
      if (modal) add({ check: 'dialog', kind: 'trap', sc: '2.1.2/2.4.3', selector: 'body', name: '', value: `Tab ${i + 1}번째에 포커스가 대화상자를 떠나 body로` }, 'focus');
      if (++bodyHits >= 2) break;
      continue;
    }
    const key = `${fi.selector}|${fi.name}`;
    if (key === first) {
      cycled = true;
      break;
    }
    first ??= key;
    if (seen.has(key)) continue;
    seen.add(key);
    stops++;
    if (modal && fi.inModal === false) add({ check: 'dialog', kind: 'trap', sc: '2.1.2/2.4.3', selector: fi.selector, name: fi.name, value: `Tab이 대화상자(${modal}) 밖으로 나감` }, 'focus');
    for (const p of fi.problems) {
      add({ check: p.sc === '2.4.11' ? 'focus-obscured' : p.sc === '1.4.11' ? 'nontext' : 'focus-visible', kind: p.kind, sc: p.sc, selector: fi.selector, name: fi.name, value: p.value }, 'focus');
      if (!failedOnce && onFirstFail) {
        failedOnce = true;
        await onFirstFail();
      }
    }
    if (fi.notes.length) notes.push(`포커스 ${fi.selector}: ${fi.notes.join('; ')}`);
  }
  if (!cycled && stops >= MAX_TABS - 2) notes.push(`Tab ${MAX_TABS}번 안에 한 바퀴를 돌지 못함(앞부분만 봄)`);

  if (modal) {
    if (!cycled) add({ check: 'dialog', kind: 'trap-no-cycle', sc: '2.1.2', selector: modal, name: '', value: `Tab ${MAX_TABS}번 안에 첫 정지점으로 돌아오지 않음(정지점 ${stops})` }, 'focus');
    await page.keyboard.press('Shift+Tab');
    const back = await info();
    if (back.none || back.inModal === false) add({ check: 'dialog', kind: 'trap-shift-tab', sc: '2.1.2', selector: back.selector || 'body', name: back.name, value: 'Shift+Tab이 대화상자 밖으로 나감' }, 'focus');
    // 대화상자를 연 요소(opener)가 있었는가: 대화상자 밖에서 포커스를 받은 요소가 기록에 있으면 닫힌 뒤 그쪽으로 돌아가야 한다
    const hadOpener = await page.evaluate(() => {
      const ms = [...document.querySelectorAll('[aria-modal="true"], dialog[open]')];
      const m = ms[ms.length - 1];
      const log = (window as unknown as { __vfFocusLog?: Element[] }).__vfFocusLog ?? [];
      return log.some((e) => e !== document.body && m && !m.contains(e));
    });
    await page.keyboard.press('Escape');
    const closed = await page
      .waitForFunction((m) => window.__vf.modal() !== m, modal, { timeout: 3000 })
      .then(() => true)
      .catch(() => false);
    if (!closed) add({ check: 'dialog', kind: 'esc', sc: '2.1.2', selector: modal, name: '', value: 'Esc로 닫히지 않음' }, 'dialog');
    else {
      const after = await info();
      if (after.none) {
        // 여는 요소가 없던 대화상자(창 닫기 요청 등)는 돌아갈 곳이 없다: 실패가 아니라 메모로 둔다
        if (hadOpener) add({ check: 'dialog', kind: 'focus-lost', sc: '2.4.3', selector: 'body', name: '', value: '닫힌 뒤 포커스가 여는 요소로 돌아가지 않고 body로 떨어짐' }, 'dialog');
        else notes.push('대화상자를 연 요소가 없음(포커스 기록에 대화상자 밖 요소 없음): 닫힌 뒤 body는 메모만');
      }
    }
  }
  return { findings, notes, stops };
}
