// 같은 Surface 묶음에서 연달아 놓인 고르는 칸(Select)을 같은 폭으로(DC-21 21-4, components.md §2.5).
// 폭 = 그 묶음 안 가장 넓은 내용 폭, 넘치면 Select가 말줄임한다. 열 폭 이하는 재는 값이 이미 보장한다: 가장 넓은 칸도
// max-width 100%로 자기 행 안에 있고 같은 면의 행은 폭이 같다(퍼센트 min-width는 내용 폭 flex 칸 안에서 순환 참조라 0이 된다).
// "연달아" = Surface의 바로 아래 행(.row)들 가운데 조작 칸(.row-control)에 고르는 칸 하나만 있는 행이 이어진 것.
// `data-select-pass` 행은 이음으로 친다(묶음에 들지도 끊지도 않는다: 받기 절 속도 칸 사이에 끼운 시간대 묶음, app.md 구현 중 변경 200).
// 불러오는 중 자리 표시(.skeleton-select)도 고르는 칸으로 친다(DC-24 24-2: 자리 표시 폭 = 묶음 폭).
// CSS만으로는 형제 행 사이 폭을 맞출 수 없어(행은 줄바꿈하는 flex) 재고 min-width를 건다.

const ITEM = '.select-wrap, .skeleton-select';

/** 묶음(두 개 이상 이어진 고르는 칸) 목록 */
export function selectRuns(root: Element): HTMLElement[][] {
  const runs: HTMLElement[][] = [];
  let cur: HTMLElement[] = [];
  const close = () => {
    if (cur.length > 1) runs.push(cur);
    cur = [];
  };
  for (const row of root.children) {
    // 묶음을 끊지 않고 건너뛰는 행(설정 › 받기의 시간대 스위치·시각 행, f7 S-10): 그 아래위 Select가 한 묶음으로 남는다
    if (row instanceof HTMLElement && row.dataset.selectPass != null) continue;
    const ctl = row.classList.contains('row') ? row.querySelector(':scope > .row-control') : null;
    const only = ctl && ctl.children.length === 1 && ctl.children[0].matches(ITEM) ? (ctl.children[0] as HTMLElement) : null;
    if (only) cur.push(only);
    else close();
  }
  close();
  return runs;
}

const applied = new WeakMap<Element, Set<HTMLElement>>();

/** 지금 묶음을 다시 재서 폭을 맞춘다. 묶음에서 빠진 칸은 건 폭을 푼다 */
export function equalizeSelects(root: Element): void {
  const before = applied.get(root) ?? new Set<HTMLElement>();
  const now = new Set<HTMLElement>();
  const runs = selectRuns(root);
  for (const el of before) el.style.minWidth = '';
  for (const run of runs) {
    for (const el of run) el.style.minWidth = '';
    const w = Math.max(...run.map((el) => el.getBoundingClientRect().width));
    if (!(w > 0)) continue;
    for (const el of run) {
      el.style.minWidth = `${Math.ceil(w)}px`;
      now.add(el);
    }
  }
  applied.set(root, now);
}

/** Svelte action: 묶음 안 행·선택지 글자가 바뀌거나 글자 크기·폭이 바뀌면 다시 맞춘다 */
export function selectGroup(node: HTMLElement) {
  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      equalizeSelects(node);
    });
  };
  equalizeSelects(node);
  const mo = new MutationObserver(schedule);
  mo.observe(node, { childList: true, subtree: true, characterData: true });
  // 글자 크기 단계는 뿌리 요소 속성이다(appearance.ts)
  const rootMo = new MutationObserver(schedule);
  rootMo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-text-scale'] });
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
  ro?.observe(node);
  void document.fonts?.ready.then(schedule);
  return {
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      mo.disconnect();
      rootMo.disconnect();
      ro?.disconnect();
    },
  };
}
