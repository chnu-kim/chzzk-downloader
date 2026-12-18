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

/**
 * (UI 개편 DC-59 T59.2) 작업 목록 Tab 정지점 수: 목록(`.groups`) 바로 앞에 임시 정지점을 끼워 거기서 Tab을 눌러 목록 안에 머무는 정지점을 센다.
 * 기대 = 현재 행(article 하나) 1 + 그 행 안 보이는 단추 수 + 행 밖 그룹 머리 토글(접힘 Disclosure) 수. 다른 행의 단추·[⋯]는
 * `tabindex=-1`이어야 한다(roving). 목록이 없거나 대화상자가 열린 장면은 건너뛴다(examined 0). 끝나면 임시 정지점을 떼고 앞 포커스로 되돌린다
 * (뒤의 흐름 점검이 포커스·스크롤 상태를 본다).
 */
export async function listTabStops(page: Page): Promise<{ findings: Finding[]; examined: number }> {
  const findings: Finding[] = [];
  const setup = await page.evaluate(() => {
    if (document.querySelector('[aria-modal="true"], dialog[open]')) return null;
    const list = [...document.querySelectorAll<HTMLElement>('.groups')].find((l) => l.querySelector('article[data-job-id]'));
    if (!list) return null;
    const shown = (e: HTMLElement) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    };
    const zero = [...list.querySelectorAll<HTMLElement>('article[data-job-id]')].filter((a) => a.tabIndex === 0);
    const cur = zero[0];
    // 현재 행의 조작: 단추와 링크(UI 개편 M12 DC-27: 오류 행의 L2 도움말 링크도 현재 행에서만 탭 정지다)
    const rowButtons = cur ? [...cur.querySelectorAll<HTMLElement>('button, a[href], [role="link"]')].filter((b) => !(b as HTMLButtonElement).disabled && b.tabIndex >= 0 && shown(b) && !b.closest('[role="menu"]')).length : 0;
    const toggles = [...list.querySelectorAll<HTMLButtonElement>('button')].filter((b) => !b.closest('article') && !b.disabled && shown(b)).length;
    const w = window as unknown as { __vfPrevFocus?: Element | null; __vfScroll?: [Element, number][] };
    w.__vfPrevFocus = document.activeElement;
    w.__vfScroll = [...document.querySelectorAll('*')].filter((e) => e.scrollTop > 0).map((e) => [e, e.scrollTop] as [Element, number]);
    const sentinel = document.createElement('span');
    sentinel.tabIndex = 0;
    sentinel.dataset.vfSentinel = '';
    list.before(sentinel);
    sentinel.focus({ preventScroll: true });
    return { zero: zero.length, expected: 1 + rowButtons + toggles };
  });
  if (!setup) return { findings, examined: 0 };
  if (setup.zero !== 1) {
    findings.push({ check: 'focus', kind: 'list-tab-stops', sc: '2.4.3', selector: '.groups', name: '', value: `tabindex 0인 행 ${setup.zero}개(하나여야 함)`, phase: 'focus' });
  }
  let inside = 0;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    const inList = await page.evaluate(() => !!document.activeElement?.closest('.groups'));
    if (!inList) break;
    inside++;
  }
  if (inside !== setup.expected) {
    findings.push({
      check: 'focus',
      kind: 'list-tab-stops',
      sc: '2.4.3',
      selector: '.groups',
      name: '',
      value: `목록 Tab 정지점 ${inside}개, 기대 ${setup.expected}(현재 행 1 + 그 행 단추 + 그룹 토글)`,
      phase: 'focus',
    });
  }
  await page.evaluate(() => {
    document.querySelector('[data-vf-sentinel]')?.remove();
    const w = window as unknown as { __vfPrevFocus?: Element | null; __vfScroll?: [Element, number][] };
    const prev = w.__vfPrevFocus as HTMLElement | null | undefined;
    if (prev && prev !== document.body && prev.isConnected) prev.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
    for (const [e, top] of w.__vfScroll ?? []) e.scrollTop = top;
    for (const e of document.querySelectorAll('*')) if (e.scrollTop > 0 && !(w.__vfScroll ?? []).some(([x]) => x === e)) e.scrollTop = 0;
  });
  return { findings, examined: 1 };
}
