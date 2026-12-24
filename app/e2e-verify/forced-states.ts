// forced 조건의 상태 강제 점검(T11.2 "상태 전부": rest·hover·active·focus-visible, M2b 리뷰 D4).
// 정적 점검은 장면의 지금 상태만 본다. 포인터를 실제로 옮기면 장면이 바뀌므로(툴팁·메뉴) 여기서는 CDP CSS.forcePseudoState로
// 보이는 단추마다 의사 클래스만 강제하고 page-checks.ts forcedStateCheck로 같은 규칙을 다시 잰다. 끝나면 강제를 풀고 표지를 지운다
import type { Page } from '@playwright/test';
import type { Finding } from './page-checks';

/** 한 장면에서 강제할 단추 수 상한(갤러리처럼 단추가 수백 개인 장면의 시간을 묶는다) */
const MAX = 400;
export const FORCED_STATES: { name: string; classes: string[] }[] = [
  { name: 'hover', classes: ['hover'] },
  { name: 'active', classes: ['hover', 'active'] },
  { name: 'focus-visible', classes: ['focus', 'focus-visible'] },
];

export async function forcedStateChecks(page: Page): Promise<{ findings: Finding[]; examined: Record<string, number> }> {
  const marked = await page.evaluate((max) => {
    let i = 0;
    for (const el of document.querySelectorAll('button, [role="button"], [role="switch"], [role="tab"], [role="menuitem"]')) {
      if (i >= max) break;
      if (el.closest('[inert]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      el.setAttribute('data-vf-st', String(i++));
    }
    return i;
  }, MAX);
  const findings: Finding[] = [];
  const examined: Record<string, number> = { 'forced-state-targets': marked };
  if (!marked) return { findings, examined };
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-vf-st]' });
    for (const st of FORCED_STATES) {
      for (const nodeId of nodeIds) await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: st.classes });
      try {
        const r = await page.evaluate((s) => window.__vf.forcedStateCheck(s), st.name);
        findings.push(...r.findings);
        Object.assign(examined, r.examined);
      } finally {
        for (const nodeId of nodeIds) await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      }
    }
  } finally {
    await page.evaluate(() => document.querySelectorAll('[data-vf-st]').forEach((e) => e.removeAttribute('data-vf-st')));
    await cdp.detach();
  }
  return { findings, examined };
}
