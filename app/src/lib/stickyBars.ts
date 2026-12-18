// 고정 줄 예산(DC-34, system/patterns.md §14.1). 스크롤 영역 `.main` 안의 위 주소 줄(.urlbar)과 아래 카드 바닥 줄(.card-footer)은
// 보통 높이에서 고정(sticky)이다. 머리(툴바) + 주소 줄 + 바닥 줄 합이 창 높이 × STICKY_RELEASE를 넘으면 둘 다 고정을 풀고,
// × STICKY_RESTORE 이하로 돌아와야 다시 고정한다(이력: 경계에서 창 높이를 1px씩 바꿔도 깜박이지 않게).
// 합은 늘 "고정 상태라면의 높이"다(위치만 바뀌고 높이는 같으므로 지금 재면 된다). 좁은 레이아웃(폭 600 미만·아주 크게)은
// 재지 않고 CSS(layout.css)가 늘 푼다(Y4). 판정은 뿌리의 data-sticky="off"로 CSS(ui.css)에 건넨다.
// 같은 측정으로 카드가 열린 `.main`의 scroll-padding-bottom에 고정 상태 바닥 줄 실제 높이(풀리면 0)를 더한다: CSS가 정한 값(토스트 자리,
// App.svelte .has-toast)을 읽어 그 위에 더하므로 둘이 함께여도 덮어쓰지 않는다. 잰 값은 토큰이 아니라 CSS 변수로 두지 않는다(DT2).
// 위쪽도 같은 실측값이다(DC-34 개정 11 ①): `.main`의 scroll-padding-top = `.main` 안에 고정된 머리 + 주소 줄 실제 높이, 풀리면 0.
// 포커스·scrollIntoView로 옮겨진 대상(카드 머리 ✕, 이름 칸)이 주소 줄 밑에 걸치지 않게 한다. 툴바는 `.main` 밖이라(App.svelte) 지금은 0이다.
// 주소 줄 아래 경계선(data-under)은 주소 줄이 붙어 있고 그 밑으로 내용이 들어갔을 때만이다.

/** 이 비율을 넘으면 고정을 푼다(DC-34, foundations.md §14 상수 표) */
export const STICKY_RELEASE = 0.5;
/** 풀린 뒤 이 비율 이하로 돌아와야 다시 고정한다([우리 값], 이력) */
export const STICKY_RESTORE = 0.45;

/** 이력 판정: 지금 고정(sticky)인지와 고정 줄 합·창 높이로 다음 상태를 낸다 */
export function nextSticky(sticky: boolean, sum: number, height: number): boolean {
  if (height <= 0) return sticky;
  return sticky ? sum <= height * STICKY_RELEASE : sum <= height * STICKY_RESTORE;
}

/** 요소의 테두리 상자 높이(없으면 0) */
function h(el: Element | null): number {
  return el ? el.getBoundingClientRect().height : 0;
}

/** 고정 상태인가(sticky) */
function stuck(el: Element | null): boolean {
  return !!el && getComputedStyle(el).position === 'sticky';
}

/**
 * `.main` 위쪽 scroll-padding(DC-34 개정 11 ①): `.main` 안에 고정된 머리 + 고정 상태 주소 줄의 실제 높이(올림). 주소 줄이 풀렸거나 없으면 0
 */
export function topPadding(main: HTMLElement, head: Element | null, bar: Element | null): number {
  if (!stuck(bar)) return 0;
  const headIn = head && main.contains(head) && stuck(head) ? h(head) : 0;
  return Math.ceil(headIn + h(bar));
}

/** 세로 구간(뷰포트 좌표) */
export interface Span {
  top: number;
  bottom: number;
  /** 걸침 허용 오차(px). 없으면 CUT_SLACK(글자 줄). 조작 요소는 0.5(반올림 오차만): 누를 자리가 조금이라도 가리면 걸친 것이다(axe target-size) */
  slack?: number;
}

/** 글자 줄 걸침 허용 오차(px): 아랫변이 글자 줄 위아래 2px 안이면 걸친 것으로 보지 않는다(하네스 sticky/cut과 같은 값) */
export const CUT_SLACK = 2;

/**
 * 키보드 포커스 스크롤 뒤 위 고정 줄 아랫변(edge)이 내용 줄을 가로지르면(반쯤 가려 보임, DF-31) 그 줄을 다 보이거나 다 숨기는 스크롤 이동량.
 * 양수 = scrollTop을 늘린다(내용이 위로), 음수 = 줄인다(내용이 아래로). 걸친 것이 없거나 옮길 수 없으면 0.
 * 이동 뒤에도 포커스 요소(keep)가 띠(edge ~ bandBottom) 안에 다 남는 쪽만, 스크롤 범위(0 ~ max) 안에서, 둘 다 되면 작은 쪽.
 * 한 번 옮기면 다른 열의 줄이 새로 걸칠 수 있어 호출부가 다시 잰다(UI 개편 MG1)
 */
export function cutShift(edge: number, items: readonly Span[], keep: Span | null, bandBottom: number, scrollTop: number, maxScroll: number): number {
  const cut = items.filter((r) => r.top < edge - (r.slack ?? CUT_SLACK) && r.bottom > edge + (r.slack ?? CUT_SLACK));
  if (!cut.length) return 0;
  const up = edge - Math.min(...cut.map((r) => r.top)); // 내용을 내려 걸친 줄을 다 보인다
  const down = Math.max(...cut.map((r) => r.bottom)) - edge; // 내용을 올려 걸친 줄을 다 숨긴다
  const upOk = scrollTop - up >= 0 && (!keep || keep.bottom + up <= bandBottom);
  const downOk = scrollTop + down <= maxScroll && (!keep || keep.top - down >= edge);
  if (upOk && (!downOk || up <= down)) return -Math.ceil(up);
  if (downOk) return Math.ceil(down);
  return 0;
}

/**
 * `.main`에 거는 동작. 머리·주소 줄·바닥 줄의 크기와 창 크기가 바뀔 때마다 다시 재고, 스크롤 때 경계선만 고친다.
 * 카드가 열리고 닫히면(자식이 바뀌면) 지켜볼 요소를 다시 찾는다
 */
export function stickyBars(main: HTMLElement) {
  const root = document.documentElement;
  let sticky = true;
  let frame = 0;
  let watched: Element[] = [];
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule());

  function parts() {
    return {
      head: document.querySelector('.toolbar'),
      bar: main.querySelector<HTMLElement>('.urlbar'),
      footer: main.querySelector<HTMLElement>('.card-footer'),
    };
  }

  function watch() {
    if (!ro) return;
    const { head, bar, footer } = parts();
    const next = [main, head, bar, footer].filter((e): e is Element => e != null);
    if (next.length === watched.length && next.every((e, i) => e === watched[i])) return;
    ro.disconnect();
    for (const e of next) ro.observe(e);
    watched = next;
  }

  function under() {
    const bar = main.querySelector<HTMLElement>('.urlbar');
    if (!bar) return;
    const stuck =
      getComputedStyle(bar).position === 'sticky' &&
      main.scrollTop > 0 &&
      Math.abs(bar.getBoundingClientRect().top - main.getBoundingClientRect().top) < 1;
    if (stuck) bar.setAttribute('data-under', '');
    else bar.removeAttribute('data-under');
  }

  function measure() {
    frame = 0;
    watch();
    const { head, bar, footer } = parts();
    sticky = nextSticky(sticky, h(head) + h(bar) + h(footer), window.innerHeight);
    if (sticky) root.removeAttribute('data-sticky');
    else root.setAttribute('data-sticky', 'off');
    const footerSticky = !!footer && getComputedStyle(footer).position === 'sticky';
    main.style.setProperty('scroll-padding-top', `${topPadding(main, head, bar)}px`);
    // 인라인 값을 지우고 CSS 값을 읽은 뒤 더한다. 이 쓰기가 부른 style 변경 기록은 버린다(다시 재는 고리 방지)
    main.style.removeProperty('scroll-padding-bottom');
    if (footerSticky && main.classList.contains('has-card')) {
      const base = parseFloat(getComputedStyle(main).scrollPaddingBottom) || 0;
      main.style.setProperty('scroll-padding-bottom', `${base + Math.ceil(h(footer))}px`);
    }
    attrs.takeRecords();
    under();
  }

  // 키보드 포커스가 옮긴 스크롤의 쉼 자리에서 붙은 주소 줄 아랫변이 줄을 반쯤 가리지 않게(DF-31, UI 개편 MG1).
  // 브라우저 포커스 스크롤(scroll-padding을 지킨 최소 이동)은 포커스 요소만 보고 위쪽 줄은 아무 데서나 자른다. 문서 끝에서
  // 스크롤이 멈추는 짧은 목록(720×520 카드)에서 그 자리가 화질 줄·구간 줄 가운데였다. 포커스 스크롤 뒤 프레임에서 걸친 줄을
  // 다 보이거나 다 숨기는 쪽으로 조금 옮긴다(cutShift). 포인터 포커스(:focus-visible 아님)·주소 줄·바닥 줄·메뉴·대화상자 안은 대상 밖
  let alignFrame = 0;
  const CONTROLS = 'button, a[href], input, select, textarea, [role="radio"], [tabindex]';

  function cutItems(edge: number, bar: Element, footer: Element | null): Span[] {
    const out: Span[] = [];
    const crosses = (r: DOMRect) => r.width > 1 && r.height > 1 && r.top < edge && r.bottom > edge;
    const outside = (e: Element) => bar.contains(e) || !!footer?.contains(e);
    const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const rg = document.createRange();
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const p = n.parentElement;
      if (!p || !n.textContent?.trim() || outside(p)) continue;
      rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) if (crosses(r)) out.push({ top: r.top, bottom: r.bottom });
    }
    for (const el of main.querySelectorAll(CONTROLS)) {
      if (outside(el)) continue;
      const r = el.getBoundingClientRect();
      if (crosses(r)) out.push({ top: r.top, bottom: r.bottom, slack: 0.5 });
    }
    return out;
  }

  function alignCut(target: HTMLElement) {
    const bar = main.querySelector<HTMLElement>('.urlbar');
    if (!bar || document.activeElement !== target || !main.contains(target) || bar.contains(target)) return;
    if (target.closest('[role="menu"], [role="dialog"], [popover]')) return;
    if (getComputedStyle(bar).position !== 'sticky') return;
    const footer = main.querySelector<HTMLElement>('.card-footer');
    if (footer?.contains(target)) return;
    // 한 번 옮기면 다른 열의 줄이 새로 걸칠 수 있어 몇 번 다시 잰다
    for (let i = 0; i < 4; i++) {
      const mr = main.getBoundingClientRect();
      const br = bar.getBoundingClientRect();
      // 붙어 있을 때만(아직 안 붙었으면 내용이 그 밑으로 들어가지 않았다)
      if (main.scrollTop <= 0 || Math.abs(br.top - mr.top) >= 1) return;
      const edge = br.bottom;
      let bandBottom = mr.bottom;
      if (footer && getComputedStyle(footer).position === 'sticky') {
        const fr = footer.getBoundingClientRect();
        if (fr.bottom >= mr.bottom - 1) bandBottom = Math.min(bandBottom, fr.top);
      }
      const tr = target.getBoundingClientRect();
      const d = cutShift(edge, cutItems(edge, bar, footer), { top: tr.top, bottom: tr.bottom }, bandBottom, main.scrollTop, main.scrollHeight - main.clientHeight);
      if (!d) return;
      main.scrollTop += d;
    }
  }

  function onFocusIn(e: FocusEvent) {
    const target = e.target;
    if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
    if (alignFrame) cancelAnimationFrame(alignFrame);
    alignFrame = requestAnimationFrame(() => {
      alignFrame = 0;
      alignCut(target);
    });
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(measure);
  }

  const mo = new MutationObserver(() => schedule());
  mo.observe(main, { childList: true, subtree: true });
  // 카드·토스트 표지(class)와 토스트 높이(style의 --p)가 바뀌면 다시 더한다
  const attrs = new MutationObserver(() => schedule());
  attrs.observe(main, { attributes: true, attributeFilter: ['class', 'style'] });
  window.addEventListener('resize', schedule);
  main.addEventListener('scroll', under, { passive: true });
  main.addEventListener('focusin', onFocusIn);
  measure();

  return {
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      if (alignFrame) cancelAnimationFrame(alignFrame);
      main.removeEventListener('focusin', onFocusIn);
      ro?.disconnect();
      mo.disconnect();
      attrs.disconnect();
      window.removeEventListener('resize', schedule);
      main.removeEventListener('scroll', under);
      root.removeAttribute('data-sticky');
    },
  };
}
