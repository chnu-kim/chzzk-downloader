// 대화상자 대기열(components.md §2.10, DC-73): 모달 둘 겹침 금지. 한 번에 하나이고 뒤에 온 것은 먼저 것이 닫힐 때까지 기다린다(FIFO).
// Dialog와 처음 안내 카드(ModalWindow size="card")가 함께 선다. 다운로드 창·파일 창(normal·wide)은 서지 않는다: 서면 창 위에
// 떠야 할 덮어쓰기(D7)·닫기 확인(D1)·약관(D9)이 창이 닫힐 때까지 뜨지 않는다.
export interface DialogSlot {
  kind: string | null;
  grant: () => void;
  /** 물러날 수 있는 자리(처음 안내 카드): 뒤에 대화상자가 기다리면 불린다. 대기 중에는 대화상자가 먼저 들어간다 */
  yieldto?: () => void;
}
let holder: DialogSlot | null = null;
const pending: DialogSlot[] = [];

/**
 * 지금 보이는(대기열 맨 앞, 대화상자 가운데 `[aria-modal=true]`가 이것 하나) 대화상자의 종류 이름. 없거나 이름 없는 대화상자면 null.
 * D9(f6 카운트다운)의 실행 요청은 이 값이 D9인 누적 시간이 30초가 될 때만 나간다(DC-73, F6-M2가 센다)
 */
export const dialogFront: { kind: string | null } = $state({ kind: null });

function hold(slot: DialogSlot | null) {
  holder = slot;
  dialogFront.kind = slot?.kind ?? null;
  slot?.grant();
}

export function acquire(slot: DialogSlot) {
  if (!holder) hold(slot);
  else {
    pending.push(slot);
    if (!slot.yieldto) holder.yieldto?.();
  }
}

export function release(slot: DialogSlot) {
  if (holder === slot) {
    const i = Math.max(
      pending.findIndex((s) => !s.yieldto),
      0,
    );
    hold(pending.splice(i, 1)[0] ?? null);
  } else {
    const i = pending.indexOf(slot);
    if (i >= 0) pending.splice(i, 1);
  }
}
