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

/** 스크롤 영역에서 scroll-padding을 뺀 보이는 세로 범위(화면 좌표). `raw`면 scroll-padding을 빼지 않는다 */
function viewBand(sp: Element, raw = false): { top: number; bottom: number } {
  const cs = getComputedStyle(sp);
  const padTop = raw ? 0 : parseFloat(cs.scrollPaddingTop) || 0;
  const padBottom = raw ? 0 : parseFloat(cs.scrollPaddingBottom) || 0;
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

/**
 * 요소가 창 위아래로 링 자리(scroll-margin, app.css 링 자리 규칙)까지 다 보이지 않는가(UI 개편 MG2). 요소 상자만 보면 창 끝에 딱 붙은
 * [받기]의 링(굵기 2 + 간격 2)이 잘린 채로 "보인다"고 판정했다(아주 크게 320×231, 셸 합치기 179271b8 보고).
 * 그 판정 뒤 부르는 `scrollIntoView({ block: 'nearest' })`는 scroll-margin을 지켜 링 자리를 남긴다
 */
export function outOfViewWithRing(el: Element): boolean {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const mt = parseFloat(cs.scrollMarginTop) || 0;
  const mb = parseFloat(cs.scrollMarginBottom) || 0;
  return r.top - mt < 0 || r.bottom + mb > window.innerHeight;
}

/**
 * 키보드 포커스(:focus-visible)를 받은 요소의 링 자리(scroll-margin)가 스크롤 영역의 보이는 띠(scroll-padding 뺌) 밖이면 가장 가까운 쪽으로
 * 보인다(UI 개편 MG2). Chromium의 Tab 포커스 스크롤은 요소 상자가 다 보이면 움직이지 않아 scroll-margin을 지키지 않는다: 띠 위끝에서
 * 2px 아래 멈춘 주소 칸의 링 위쪽이 잘렸다(아주 크게 320×231 토스트 장면). 요소 + 링 자리가 띠보다 크면(어떤 스크롤로도 다 못 보임) 움직이지 않는다.
 * 붙어 있는(sticky) 줄 안의 요소(카드 바닥 줄 [받기]·붙은 주소 줄)는 scroll-padding 자리에 사는 것이라 그 여백을 빼지 않은 영역으로 본다:
 * 빼면 늘 띠 밖으로 보여 바닥 줄이 풀릴 때까지 끌어내렸다. 움직였으면 true
 */
export function keepRing(el: Element): boolean {
  if (!(el instanceof HTMLElement) || !el.matches(':focus-visible')) return false;
  const sp = scrollParent(el);
  let stuck = false;
  for (let a = el.parentElement; a && a !== sp; a = a.parentElement) if (getComputedStyle(a).position === 'sticky') stuck = true;
  const band = viewBand(sp, stuck);
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const mt = parseFloat(cs.scrollMarginTop) || 0;
  const mb = parseFloat(cs.scrollMarginBottom) || 0;
  if (r.height + mt + mb > band.bottom - band.top + 0.5) return false;
  if (r.top - mt >= band.top - 0.5 && r.bottom + mb <= band.bottom + 0.5) return false;
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); // jsdom에는 없다
  return true;
}

/**
 * 위쪽 내용(배너 등)이 `grow`px 자라 포커스 요소를 스크롤 영역 아래로 밀어냈으면 가장 가까운 쪽으로 되돌린다(UI 개편 MG2, 2.4.11).
 * 자라기 전에 보이던 요소만이다: 사용자가 스크롤로 치워 둔 포커스는 당기지 않는다. 포커스가 자란 요소 안이거나 그보다 앞이면 밀리지 않았다.
 * 되돌렸으면 true
 */
export function keepFocusAfterGrow(grown: Element, grow: number): boolean {
  if (grow <= 0) return false;
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || a === document.body || grown.contains(a)) return false;
  if (!(grown.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
  const sp = scrollParent(a);
  const band = viewBand(sp);
  const r = a.getBoundingClientRect();
  const cs = getComputedStyle(a);
  const mb = parseFloat(cs.scrollMarginBottom) || 0;
  const bottom = Math.min(band.bottom, window.innerHeight);
  const before = r.bottom - grow;
  if (before > bottom + 0.5 || r.bottom + mb <= bottom + 0.5) return false;
  a.scrollIntoView?.({ block: 'nearest' });
  return true;
}

/**
 * 포커스가 `node` 안의 막힌 컨트롤(aria-disabled)이고 그 이유(aria-describedby가 가리키는 글)가 스크롤 영역의 보이는 띠 밖이면,
 * 이유와 컨트롤(링 자리 포함)이 함께 들어갈 때만 가장 적게 스크롤해 함께 보인다(UI 개편 MG2, decisions.md 개정 17).
 * 안 들어가면 움직이지 않는다(포커스가 이긴다). 업데이트 배너에서 [지금 업데이트]를 누르면 단추 위에 진행 글(이유)이 새로 생기는데,
 * 아주 크게 320×231에서 그 글이 머리 줄 밑으로 나가 있었다(`x-update-installing`). 움직였으면 true
 */
export function revealReasonIn(node: Element): boolean {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || !node.contains(a) || a.getAttribute('aria-disabled') !== 'true') return false;
  const reasons = (a.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .map((id) => (id ? document.getElementById(id) : null))
    .filter((el): el is HTMLElement => !!el && el.getClientRects().length > 0);
  if (!reasons.length) return false;
  const sp = scrollParent(a);
  const band = viewBand(sp);
  const cs = getComputedStyle(a);
  const r = a.getBoundingClientRect();
  // 컨트롤이 띠 밖이면 사용자가 스크롤로 치워 둔 것이다: 당기지 않는다(MG2 리뷰 D4, keepFocusAfterGrow와 같은 막)
  if (r.bottom <= band.top + 0.5 || r.top >= band.bottom - 0.5) return false;
  const boxes = reasons.map((el) => el.getBoundingClientRect());
  if (boxes.every((b) => b.top >= band.top - 1 && b.bottom <= band.bottom + 1)) return false;
  const top = Math.min(r.top - (parseFloat(cs.scrollMarginTop) || 0), ...boxes.map((b) => b.top));
  const bottom = Math.max(r.bottom + (parseFloat(cs.scrollMarginBottom) || 0), ...boxes.map((b) => b.bottom));
  if (bottom - top > band.bottom - band.top) return false;
  const delta = top < band.top ? top - band.top : bottom > band.bottom ? bottom - band.bottom : 0;
  if (!delta) return false;
  sp.scrollTop += delta;
  return true;
}

/**
 * Svelte 동작: 붙은 요소(배너 자리)가 나타나거나 크기가 바뀔 때마다 `keepFocusAfterGrow`를, 막힌 단추에 새 이유가 생겼을 때 한 번 `revealReasonIn`을
 * 부른다(UI 개편 MG2). 나타남은 0에서 자란 것으로 친다: 앱을 켠 뒤 업데이트 배너가 늦게 나타나 그 아래 주소 칸(포커스)을 창 밖으로 밀었다
 * (아주 크게 320×231 `x-update-downloading`)
 */
export function focusKeeper(node: HTMLElement) {
  if (typeof ResizeObserver === 'undefined') return {};
  let last = 0;
  // 이유를 맞춘 (포커스, 이유 id들) 짝. 같은 짝이면 다시 맞추지 않는다: 진행 글 길이가 바뀌어 배너 크기가 바뀔 때마다 사용자가 치워 둔
  // 스크롤을 되당겼다(MG2 리뷰 D4). 막힌 단추를 누른 직후처럼 새 이유가 생겼을 때 한 번만 맞춘다
  let reasonFor: { el: Element; ids: string } | null = null;
  const ro = new ResizeObserver(() => {
    const h = node.getBoundingClientRect().height;
    const grow = h - last;
    last = h;
    if (grow === 0) return;
    keepFocusAfterGrow(node, grow);
    const a = document.activeElement;
    const ids = a && node.contains(a) && a.getAttribute('aria-disabled') === 'true' ? (a.getAttribute('aria-describedby') ?? '') : '';
    if (!a || !ids) {
      reasonFor = null;
      return;
    }
    if (reasonFor?.el === a && reasonFor.ids === ids) return;
    reasonFor = { el: a, ids };
    revealReasonIn(node);
  });
  ro.observe(node);
  return {
    destroy() {
      ro.disconnect();
    },
  };
}
