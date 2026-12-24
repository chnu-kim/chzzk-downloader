// 설정 화면 즉시 저장 컨트롤의 저장 실패 뒤 포커스(UI 개편 DC-87 87-2): 포커스는 조작한 컨트롤에 남는다.
// 실패하면 `settings.revision`이 올라 `{#key}`가 컨트롤을 저장된 값으로 다시 만든다. 그때 포커스가 body로 떨어지므로
// 같은 행(`data-save-row`)의 새 컨트롤로 돌려준다. 포커스가 살아 있으면(다시 만들지 않은 [변경…] 등) 건드리지 않는다.
import { tick } from 'svelte';

/**
 * 행 안에서 포커스를 줄 컨트롤을 찾는 차례(앞이 먼저). `querySelector`에 한 목록으로 주면 선택자 차례가 아니라 문서 차례의
 * 첫 일치라서, 라디오 묶음에서는 선택되지 않은 첫 라디오가 잡힌다(M19b 리뷰 D1). 라디오 묶음은 Tab이 들어가는 자리인
 * 선택된 라디오(저장값)로 간다
 */
const CONTROLS = [
  '[role="radio"][aria-checked="true"]',
  'input[type="radio"]:checked',
  '[role="switch"]',
  'select',
  'button:not([disabled])',
  'input',
];

/** 행 안에서 포커스를 받을 컨트롤(위 차례의 첫 일치) */
export function rowControl(row: Element): HTMLElement | null {
  for (const s of CONTROLS) {
    const el = row.querySelector<HTMLElement>(s);
    if (el) return el;
  }
  return null;
}

export async function refocusRow(row: string): Promise<void> {
  await tick();
  const active = document.activeElement;
  if (active && active !== document.body && active.isConnected) return;
  const el = document.querySelector(`[data-save-row="${CSS.escape(row)}"]`);
  if (el) rowControl(el)?.focus();
}

/**
 * 행 아래 저장 실패 Notice가 나타나면 가장 가까운 쪽으로 보이게 한다(T87.11: 창 아래쪽 행의 실패도 Notice 윗변이 뷰포트 안).
 * 포커스는 옮기지 않고(조작한 컨트롤에 남는다) 그 컨트롤이 보이는 것이 먼저다: 창이 Notice보다 낮으면(아주 크게 320×231)
 * 컨트롤이 밀려 나가므로 다시 보인다(WCAG 2.4.11). scrollIntoView는 .main의 scroll-padding(고정 줄)과 링 여유(app.css scroll-margin)를 지킨다
 */
export function revealRowNotice(el: HTMLElement): void {
  queueMicrotask(() => {
    el.scrollIntoView?.({ block: 'nearest' });
    const f = document.activeElement;
    if (f instanceof HTMLElement && f !== document.body) f.scrollIntoView?.({ block: 'nearest' });
  });
}
