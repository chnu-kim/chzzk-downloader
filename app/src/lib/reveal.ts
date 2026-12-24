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
 * `el`을 스크롤 영역의 보이는 띠(scroll-padding 뺌: 고정 주소 줄·고정 바닥 줄 자리) 안으로 가장 적게 스크롤해 맞춘다. 띠보다 크면 위끝을 띠 위끝에.
 * 이미 띠 안이면 움직이지 않는다. 띠를 이 파일의 `viewBand` 한 곳에서 재므로 판정(하네스·시험이 보는 고정 줄 경계)과 이동이 같은 값을 쓴다
 * (D7 닫은 뒤 충돌 안내, app.md 구현 중 변경 911). 움직였으면 true
 */
export function revealInBand(el: Element): boolean {
  const sp = scrollParent(el);
  const band = viewBand(sp);
  const r = el.getBoundingClientRect();
  const delta = r.height > band.bottom - band.top || r.top < band.top ? r.top - band.top : r.bottom > band.bottom ? r.bottom - band.bottom : 0;
  if (Math.abs(delta) < 0.5) return false;
  const before = sp.scrollTop;
  sp.scrollTop += delta;
  return Math.abs(sp.scrollTop - before) >= 0.5;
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
  return revealReasonOf(a);
}

/**
 * 스크롤 영역 안에서 스크롤과 함께 움직이는 글줄 상자(sticky·fixed 줄 안의 글은 띠 끝에 붙어 있어 빼고, 빈 글·1px 이하 상자도 뺀다).
 * `within`이 있으면 그 요소들 안의 글만 본다(포커스의 라벨·설명 글)
 */
function lineBoxes(sp: Element, within?: Element[]): { top: number; bottom: number }[] {
  const out: { top: number; bottom: number }[] = [];
  const rg = document.createRange();
  if (typeof rg.getClientRects !== 'function') return out; // jsdom
  const pinned = new Map<Element, boolean>();
  const isPinned = (el: Element | null): boolean => {
    if (!el || el === sp) return false;
    let v = pinned.get(el);
    if (v === undefined) {
      const p = getComputedStyle(el).position;
      v = p === 'sticky' || p === 'fixed' || isPinned(el.parentElement);
      pinned.set(el, v);
    }
    return v;
  };
  for (const root of within ?? [sp]) {
    if (root !== sp && !sp.contains(root)) continue;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.textContent?.trim() || isPinned(t.parentElement)) continue;
      rg.selectNodeContents(t);
      for (const r of rg.getClientRects()) if (r.width > 1 && r.height > 1) out.push({ top: r.top, bottom: r.bottom });
    }
  }
  return out;
}

/**
 * `delta`만큼 스크롤한 자리에서 띠 위끝이 글줄을 가로지르면(글자 가운데가 잘린 줄은 깨진 화면으로 보인다, MG2 덧붙임) 잘림 없는 자리로 고친다.
 * 1) 그 글줄을 다 띠 밖으로 더 민다(줄 아래끝 = 띠 위끝) — 보일 범위(`want`: 이유·컨트롤·지킬 포커스)가 여전히 다 띠 안일 때만.
 * 2) 안 되면 글줄 위끝을 띠 위끝에 맞춘다(덜 민다). 이때 이유가 띠 밖으로 남을 수 있다: 개정 17 예외(포커스 우선, app.md 구현 중 변경 301).
 * `lessFirst`면 차례가 거꾸로다(포커스 자리 맞춤 `settleFocusLines`: 포커스의 라벨·도움말 줄은 먼저 온전히 보인다).
 * 어느 쪽이든 포커스 몫(`focus`: 컨트롤·지킬 포커스의 링 자리)은 띠 안이어야 하고, 그런 자리가 없으면 null(움직이지 않는다).
 * 스크롤 범위 끝에서 멈추는 만큼은 실제로 움직일 양으로 줄여 판정한다(끝에 막혀 그 줄이 여전히 잘리면 다음 차례로 간다).
 * `lines`가 있으면 그 글줄만 본다(없으면 영역 안 모든 글줄). 처음 자리에 잘린 줄이 없으면 `delta` 그대로다
 */
function settleCut(
  sp: Element,
  band: { top: number; bottom: number },
  delta: number,
  want: { top: number; bottom: number },
  focus: { top: number; bottom: number },
  opt: { lines?: () => { top: number; bottom: number }[]; lessFirst?: boolean } = {},
): number | null {
  const max = sp.scrollHeight - sp.clientHeight;
  // 실제로 움직일 양(스크롤 범위 끝에서 멈춘다). 판정은 이것으로 하고, 돌려주는 값은 그대로 둔다(브라우저가 같은 끝에서 멈춘다)
  const eff = (d: number) => (max > 0 ? Math.min(Math.max(sp.scrollTop + d, 0), max) - sp.scrollTop : d);
  const inBand = (r: { top: number; bottom: number }, d: number) => r.top - eff(d) >= band.top - 0.5 && r.bottom - eff(d) <= band.bottom + 0.5;
  let lines: { top: number; bottom: number }[] | null = null;
  // 2px 안쪽 걸침은 잘림으로 치지 않는다: 큰 글자에서 이웃 줄 상자가 2px 겹쳐(줄 높이 < 글자 상자), 한 줄을 띠 위끝에 맞추면 윗줄 아래끝이 늘 걸쳤다(하네스 cut-edge와 같은 여유)
  const cuts = (l: { top: number; bottom: number }, d: number) => l.top - eff(d) < band.top - 2 && l.bottom - eff(d) > band.top + 2;
  const cutAt = (d: number) => (lines ??= opt.lines ? opt.lines() : lineBoxes(sp)).find((l) => cuts(l, d));
  if (!cutAt(delta)) return delta;
  let d = delta;
  let fallback = false;
  for (let i = 0; i < 8; i++) {
    const l = cutAt(d);
    if (!l) break;
    const out = l.bottom - band.top;
    const back = l.top - band.top;
    const [first, second] = opt.lessFirst ? [back, out] : [out, back];
    if (!fallback && !cuts(l, first) && inBand(want, first) && inBand(focus, first)) {
      d = first;
      continue;
    }
    // 다음 차례로 넘어가면 그 뒤로는 같은 쪽으로만 간다(위아래로 오가며 돌지 않게)
    fallback = true;
    d = second;
  }
  if (cutAt(d) || !inBand(focus, d)) return null;
  return d;
}

/** 요소 상자에 링 자리(scroll-margin, app.css 링 자리 규칙)를 더한 세로 범위. `raw`는 요소 상자 그대로 */
function ringBox(el: Element): { top: number; bottom: number; raw: DOMRect } {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return { top: r.top - (parseFloat(cs.scrollMarginTop) || 0), bottom: r.bottom + (parseFloat(cs.scrollMarginBottom) || 0), raw: r };
}

/**
 * `ctl`의 이유 글(aria-describedby가 가리키는 그려진 글)이 스크롤 영역의 보이는 띠 밖이면, 이유와 컨트롤(링 자리 포함)이 — `keep`이 있으면
 * (컨트롤 밖의 지금 포커스) 그 링 자리까지 — 함께 들어갈 때만 가장 적게 스크롤해 함께 보인다(decisions.md 개정 17: 안 들어가면 포커스가 이긴다).
 * 그 자리에서 띠 위끝이 글줄을 가로지르면 `settleCut`으로 잘림 없는 자리로 고친다(줄을 다 밖으로, 안 되면 줄 위끝을 띠 위끝에).
 * 컨트롤이 띠 밖이면 당기지 않는다. `revealReasonIn`(막힌 단추에 포커스)과 `reasonInView`(못 고르는 선택지를 품은 Select)가 함께 쓴다.
 * 움직였으면 true
 */
export function revealReasonOf(ctl: HTMLElement, keep?: Element | null): boolean {
  const reasons = (ctl.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .map((id) => (id ? document.getElementById(id) : null))
    .filter((el): el is HTMLElement => !!el && el.getClientRects().length > 0);
  if (!reasons.length) return false;
  const sp = scrollParent(ctl);
  const band = viewBand(sp);
  const c = ringBox(ctl);
  // 컨트롤이 띠 밖이면 사용자가 스크롤로 치워 둔 것이다: 당기지 않는다(MG2 리뷰 D4, keepFocusAfterGrow와 같은 막)
  if (c.raw.bottom <= band.top + 0.5 || c.raw.top >= band.bottom - 0.5) return false;
  const boxes = reasons.map((el) => el.getBoundingClientRect());
  if (boxes.every((b) => b.top >= band.top - 1 && b.bottom <= band.bottom + 1)) return false;
  let top = Math.min(c.top, ...boxes.map((b) => b.top));
  let bottom = Math.max(c.bottom, ...boxes.map((b) => b.bottom));
  // 지킬 포커스: 컨트롤 밖이고 같은 스크롤 영역에서 지금 띠에 걸려 있을 때만(다른 영역·치워 둔 포커스는 이 스크롤로 움직이지 않거나 이미 안 보인다)
  let kept: { top: number; bottom: number } | null = null;
  if (keep && keep !== ctl && !ctl.contains(keep) && !keep.contains(ctl) && scrollParent(keep) === sp) {
    const k = ringBox(keep);
    if (k.raw.bottom > band.top + 0.5 && k.raw.top < band.bottom - 0.5) {
      kept = k;
      top = Math.min(top, k.top);
      bottom = Math.max(bottom, k.bottom);
    }
  }
  if (bottom - top > band.bottom - band.top) return false;
  const delta = top < band.top ? top - band.top : bottom > band.bottom ? bottom - band.bottom : 0;
  if (!delta) return false;
  // 포커스 몫(컨트롤과 지킬 포커스의 링 자리): 글줄 잘림을 피하느라 옮긴 자리에서도 이것만은 띠 안이어야 한다(포커스가 이긴다)
  const focus = { top: Math.min(c.top, kept?.top ?? Infinity), bottom: Math.max(c.bottom, kept?.bottom ?? -Infinity) };
  const d = settleCut(sp, band, delta, { top, bottom }, focus);
  if (d === null || Math.abs(d) < 0.5) return false;
  sp.scrollTop += d;
  return true;
}

/** 요소의 이름·설명 글: 연결된 label, aria-labelledby·aria-describedby가 가리키는 요소(자기 자신은 뺀다) */
function ownTexts(el: Element): Element[] {
  const out: Element[] = [];
  for (const l of (el as HTMLInputElement).labels ?? []) if (!l.contains(el)) out.push(l);
  for (const a of ['aria-labelledby', 'aria-describedby'])
    for (const id of (el.getAttribute(a) ?? '').split(/\s+/)) {
      const e = id ? document.getElementById(id) : null;
      if (e && e !== el && !e.contains(el) && !out.includes(e)) out.push(e);
    }
  return out;
}

/**
 * 포커스가 옮겨 가 스크롤 자리가 정해진 뒤(브라우저 포커스 스크롤·`keepRing`·저장 실패 Notice 맞춤·오류 맞춤 등), 띠 위끝(고정 막대 밑)이
 * 그 포커스의 라벨·도움말 글줄을 가로지르면 잘림 없는 자리로 고친다(UI 개편 MG2 덧붙임, app.md 구현 중 변경 301). 아주 크게 320×231 설정 화면에서
 * Tab·저장 실패 뒤 되돌린 포커스의 행 라벨 줄이 툴바 밑에서 반쯤 잘렸다(하네스 sticky/cut-edge 9건).
 * 1) 먼저 그 줄 위끝을 띠 위끝에 맞춘다(덜 민다) — 포커스 링 자리와 지금 띠 안에 다 보이는 오류(role=alert)가 함께 띠 안에 남을 때만.
 * 2) 안 되면 그 줄을 다 띠 밖으로 민다(더 민다) — 포커스 링 자리는 띠 안에 남을 때만. 둘 다 안 되면 움직이지 않는다.
 * 포커스가 붙은(sticky) 줄 안이거나 링 자리가 이미 띠 밖이면(사용자가 치워 둔 자리, 띠보다 큰 요소) 손대지 않는다. 움직였으면 true
 */
export function settleFocusLines(el: Element): boolean {
  if (!(el instanceof HTMLElement) || document.activeElement !== el) return false;
  const sp = scrollParent(el);
  for (let a = el.parentElement; a && a !== sp; a = a.parentElement) if (getComputedStyle(a).position === 'sticky') return false;
  const own = ownTexts(el);
  if (!own.length) return false;
  const band = viewBand(sp);
  const fits = (r: { top: number; bottom: number }) => r.top >= band.top - 0.5 && r.bottom <= band.bottom + 0.5;
  const ring = ringBox(el);
  if (!fits(ring)) return false;
  let top = ring.top;
  let bottom = ring.bottom;
  for (const a of sp.querySelectorAll('[role="alert"]')) {
    if (a.getClientRects().length === 0) continue;
    const r = a.getBoundingClientRect();
    if (r.height < 1 || !fits(r)) continue;
    top = Math.min(top, r.top);
    bottom = Math.max(bottom, r.bottom);
  }
  const d = settleCut(sp, band, 0, { top, bottom }, ring, { lines: () => lineBoxes(sp, own), lessFirst: true });
  if (d === null || Math.abs(d) < 0.5) return false;
  sp.scrollTop += d;
  return true;
}

/**
 * Svelte 동작: 안의 컨트롤(aria-describedby 이유가 딸린 Select 등)의 이유 글을 컨트롤과 함께 보이게 스크롤 자리를 잡는다(UI 개편 MG2 덧붙임).
 * 목록 제목 줄의 [모두 마친 뒤 동작] Select는 못 고르는 선택지의 이유 두 줄이 칸 바로 아래에 있는데, 낮은 창(320×231)에서 칸은 보이고
 * 이유만 창 밖이었다(합치기 뒤 하네스 sticky/reason-hidden). 두 때에 `revealReasonOf`를 부른다.
 * - 컨트롤이 포커스를 받을 때(자신이 포커스라 따로 지킬 것이 없다)
 * - 쉬는 자리: 앱을 연 뒤 사용자가 아직 아무것도 하지 않았을 때(키·포인터·휠 입력 전, 스크롤이 이 동작이 둔 자리 그대로) 둘레 크기가 바뀔
 *   때마다. 지금 포커스(주소 칸)는 링 자리까지 함께 남긴다. 사용자가 움직이기 시작하면 그만둔다: 쓰는 도중 화면을 끌어가지 않는다
 */
export function reasonInView(node: HTMLElement) {
  const ctl = () => node.querySelector<HTMLElement>('[aria-describedby]');
  const onFocus = (e: FocusEvent) => {
    const c = ctl();
    if (c && e.target === c) revealReasonOf(c);
  };
  node.addEventListener('focusin', onFocus);
  let ro: ResizeObserver | null = null;
  // 이 동작이 마지막으로 둔 (스크롤 영역, scrollTop). 다르면 누가(사용자·다른 장치) 움직인 것이다
  let left: { sp: Element; top: number } | null = null;
  let stopped = false;
  let offScroll: (() => void) | null = null;
  const stop = () => {
    stopped = true;
    ro?.disconnect();
    ro = null;
    for (const t of INPUT_EVENTS) window.removeEventListener(t, stop, true);
    offScroll?.();
    offScroll = null;
  };
  const rest = () => {
    const c = ctl();
    if (stopped || !c) return;
    const sp = scrollParent(c);
    if (left && (left.sp !== sp || Math.abs(sp.scrollTop - left.top) > 0.5)) return stop();
    const a = document.activeElement;
    revealReasonOf(c, a instanceof HTMLElement && a !== document.body ? a : null);
    left = { sp, top: sp.scrollTop };
  };
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(rest);
    // 제목 줄을 품은 구역과 그 부모(위에 끼는 형제: 배너·결과 카드가 자라면 부모 크기가 바뀐다)
    const sec = node.closest('section') ?? node;
    ro.observe(sec);
    if (sec.parentElement) ro.observe(sec.parentElement);
    for (const t of INPUT_EVENTS) window.addEventListener(t, stop, { capture: true, passive: true });
    offScroll = onUserScroll(stop);
  }
  return {
    destroy() {
      node.removeEventListener('focusin', onFocus);
      stop();
    },
  };
}

/** 쉬는 자리가 끝나는 사용자 입력(휠·터치는 `onUserScroll`) */
const INPUT_EVENTS = ['keydown', 'pointerdown'] as const;

/**
 * 사용자가 직접 스크롤을 시작하는 입력(휠·터치 시작)을 보기만 하는 리스너를 창에 단다. 떼는 함수를 돌려준다.
 * 쉬는 자리(`reasonInView`)와 포커스 줄 맞춤(stickyBars.ts)이 사용자가 움직이면 그만두는 데 쓴다.
 * DX4는 휠 리스너를 guards.ts에만 두게 하지만, 이것은 기본 동작을 막지 않고 보기만 하는 감지라(passive: true) 이 함수 하나만
 * 예외로 둔다(design-lint `PASSIVE_WHEEL_FILES`, app.md 구현 중 변경 301 덧붙임). 휠 가드·확대 막기는 여전히 guards.ts 몫이다
 */
export function onUserScroll(fn: () => void): () => void {
  window.addEventListener('wheel', fn, { capture: true, passive: true });
  window.addEventListener('touchstart', fn, { capture: true, passive: true });
  return () => {
    window.removeEventListener('wheel', fn, true);
    window.removeEventListener('touchstart', fn, true);
  };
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
