// 펼침 행 안의 오류를 보일 때의 스크롤(decisions.md 개정 17, M10 리뷰 D1).
// 비활성 컨트롤의 이유 글이 펼침 행 머리 한 곳에 있으므로(DC-79), 오류만 화면에 맞추면 머리가 화면 위로 나가 이유가 안 보인다.
// 머리부터 오류(와 그 아래 지금 포커스)까지가 스크롤 영역의 보이는 높이(scroll-padding 뺀 값)에 들어가면 머리를 맞추고,
// 안 들어갈 때만 오류를 우선한다(WCAG 3.3.1). 이미 다 보이면 움직이지 않는다(쓸데없는 화면 튐 없음).

/** 세로로 스크롤되는 가장 가까운 조상(없으면 문서) */
function scrollParent(el: Element): Element {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

/** 스크롤 영역에서 scroll-padding을 뺀 보이는 세로 범위(화면 좌표) */
function viewBand(sp: Element): { top: number; bottom: number } {
  const cs = getComputedStyle(sp);
  const padTop = parseFloat(cs.scrollPaddingTop) || 0;
  const padBottom = parseFloat(cs.scrollPaddingBottom) || 0;
  const doc = sp === document.scrollingElement || sp === document.documentElement;
  const top = doc ? 0 : sp.getBoundingClientRect().top;
  const height = doc ? window.innerHeight : sp.clientHeight;
  return { top: top + padTop, bottom: top + height - padBottom };
}

export type RevealResult = 'none' | 'head' | 'error';

/**
 * `head`(펼침 행 바깥 요소)부터 `error`까지를 보인다. `focus`가 있으면(오류 아래 [저장] 등) 그 아래끝까지를 범위로 친다:
 * 머리를 맞추느라 포커스를 화면 밖으로 밀지 않게(2.4.11).
 */
export function revealFromHead(head: HTMLElement, error: HTMLElement, focus?: Element | null): RevealResult {
  const sp = scrollParent(head);
  const band = viewBand(sp);
  const h = head.getBoundingClientRect();
  const e = error.getBoundingClientRect();
  const f = focus && head.contains(focus) ? focus.getBoundingClientRect() : null;
  const bottom = Math.max(e.bottom, f?.bottom ?? -Infinity);
  if (h.top >= band.top - 1 && bottom <= band.bottom + 1) return 'none';
  if (bottom - h.top <= band.bottom - band.top) {
    head.scrollIntoView?.({ block: 'start' });
    return 'head';
  }
  error.scrollIntoView?.({ block: 'nearest' });
  if (f) (focus as HTMLElement).scrollIntoView?.({ block: 'nearest' });
  return 'error';
}
