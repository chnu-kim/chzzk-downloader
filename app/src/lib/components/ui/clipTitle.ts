// 말줄임으로 실제로 잘렸을 때만 전문 툴팁(DC-14 14.6 저장 위치 경로, DC-30과 같은 규칙: 포인터 전용, 잘렸을 때만).
// 포인터가 올라올 때마다 잰다: 창 폭·글자 크기가 바뀌어 잘림이 생기거나 없어져도 그때의 모양을 따른다.
// 키보드·화면 읽기 사용자는 값이 이미 글로 있다(선택해서 복사할 수 있다): title은 보이는 사람의 포인터 편의뿐이다.

/** 요소가 잘렸는가: 한 줄 말줄임(가로 넘침) 또는 줄 수 제한(line-clamp, 세로 넘침, DC-30 최근 목록 제목) */
export function isClipped(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
}

/** `box`가 잘렸으면 `el`의 title = 글 전체, 아니면 title을 뗀다. 누르는 자리가 글보다 넓으면(영상 카드) 둘이 다르다 */
export function setClippedTitle(el: HTMLElement, box: HTMLElement, text: string): void {
  if (text && isClipped(box)) el.setAttribute('title', text);
  else el.removeAttribute('title');
}

/** Svelte action: `<span class="ellipsis" use:clipTitle>`. 잘렸으면 title = 글 전체, 아니면 title을 뗀다 */
export function clipTitle(el: HTMLElement): { destroy(): void } {
  const sync = () => setClippedTitle(el, el, el.textContent?.trim() ?? '');
  el.addEventListener('pointerenter', sync);
  return {
    destroy() {
      el.removeEventListener('pointerenter', sync);
    },
  };
}
