// 토스트 한 장의 줄 배치(DC-60 ⑬): [✕]는 늘 첫 줄 끝이고, 아이콘·글(최소 12글자 폭)·동작 단추·[✕]가 한 줄에 안 들어가면
// 동작 단추만 글 아래 자기 줄(끝 정렬)로 내려간다(`data-stack`). '본문 최소 12글자 폭' 규칙은 진짜 동작 단추가 있을 때만이다.
// Notice(토스트 변형)와 Toaster의 높이 재기(아직 그리지 않은 장)가 같은 판정을 쓴다.

/** 글 열의 최소 폭(글자 수, components.md §2.12 "좁으면 아래 줄"과 같은 값) */
export const TOAST_TEXT_MIN_CH = 12;

/** 한 줄에 필요한 폭(px). 동작 단추가 없으면 0(늘 한 줄) */
export function toastNeedWidth(box: HTMLElement): number {
  const acts = box.querySelector<HTMLElement>(':scope > .notice-actions');
  if (!acts) return 0;
  const cs = getComputedStyle(box);
  const gap = parseFloat(cs.columnGap) || 0;
  const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const icon = box.querySelector<HTMLElement>(':scope > .icon')?.getBoundingClientRect().width ?? 0;
  const close = box.querySelector<HTMLElement>(':scope > .notice-close')?.getBoundingClientRect().width ?? 0;
  const text = box.querySelector<HTMLElement>(':scope > .notice-text');
  const fs = text ? parseFloat(getComputedStyle(text).fontSize) || 16 : 16;
  // 동작 줄의 자연 폭(감기기 전): 단추 폭 합 + 사이 간격
  const btns = [...acts.children] as HTMLElement[];
  const actGap = parseFloat(getComputedStyle(acts).columnGap) || 0;
  const actW = btns.reduce((s, b) => s + b.scrollWidth, 0) + actGap * Math.max(0, btns.length - 1);
  return pad + icon + TOAST_TEXT_MIN_CH * fs + actW + close + gap * (close ? 3 : 2);
}

/** `data-stack`을 붙이거나 뗀다 */
export function applyToastFit(box: HTMLElement): void {
  const need = toastNeedWidth(box);
  if (need > 0 && box.clientWidth + 0.5 < need) box.setAttribute('data-stack', '');
  else box.removeAttribute('data-stack');
}
