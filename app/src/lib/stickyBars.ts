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
  measure();

  return {
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      ro?.disconnect();
      mo.disconnect();
      attrs.disconnect();
      window.removeEventListener('resize', schedule);
      main.removeEventListener('scroll', under);
      root.removeAttribute('data-sticky');
    },
  };
}
