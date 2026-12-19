// 설정 화면 즉시 저장 컨트롤의 저장 실패 뒤 포커스(UI 개편 DC-87 87-2): 포커스는 조작한 컨트롤에 남는다.
// 실패하면 `settings.revision`이 올라 `{#key}`가 컨트롤을 저장된 값으로 다시 만든다. 그때 포커스가 body로 떨어지므로
// 같은 행(`data-save-row`)의 새 컨트롤로 돌려준다. 포커스가 살아 있으면(다시 만들지 않은 [변경…] 등) 건드리지 않는다.
import { tick } from 'svelte';

const CONTROL = '[role="radio"][aria-checked="true"], input[type="radio"]:checked, [role="switch"], select, button:not([disabled]), input';

export async function refocusRow(row: string): Promise<void> {
  await tick();
  const active = document.activeElement;
  if (active && active !== document.body && active.isConnected) return;
  const el = document.querySelector(`[data-save-row="${CSS.escape(row)}"]`);
  el?.querySelector<HTMLElement>(CONTROL)?.focus();
}
