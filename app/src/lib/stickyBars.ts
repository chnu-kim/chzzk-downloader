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

import { isImeKey } from './components/ui/focus';
import { keepRing, settleFocusLines } from './reveal';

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

/** 쉼 자리 맞추기를 다시 재는 최대 횟수(한 번 옮기면 다른 열의 줄이 새로 걸칠 수 있다) */
export const ALIGN_PASSES = 4;

/**
 * 쉼 자리 맞추기 고리(UI 개편 MG1). step이 이번 이동량(0이면 끝: 걸침 없음·옮길 수 없음·주소 줄이 붙지 않음)을 내고, 0이 아니면 apply로 옮긴 뒤 다시 잰다.
 * ALIGN_PASSES번까지. 실제로 옮긴 횟수를 낸다
 */
export function alignLoop(step: () => number, apply: (d: number) => void): number {
  let moved = 0;
  for (let i = 0; i < ALIGN_PASSES; i++) {
    const d = step();
    if (!d) break;
    apply(d);
    moved++;
  }
  return moved;
}

/**
 * 포커스가 간 요소가 쉼 자리 맞추기 대상인가(UI 개편 MG1 리뷰 결함 1·2). 대상 밖: 포인터를 누르는 동안 생긴 포커스(pressed. 누른 칸이
 * 포인터 밑에서 움직이면 이어 끌어 고르기가 어긋난다. 텍스트 칸은 마우스로 눌러도 `:focus-visible`이라 그것만으로는 가려지지 않는다),
 * `:focus-visible`이 아님, 지금 포커스가 아님, `.main` 밖, 주소 줄·바닥 줄 안, 메뉴·대화상자·popover 안, 주소 줄이 고정이 아님(풀렸다)
 */
export function alignTarget(main: HTMLElement, bar: HTMLElement | null, footer: HTMLElement | null, target: HTMLElement, pressed: boolean): boolean {
  if (pressed || !bar) return false;
  if (document.activeElement !== target || !main.contains(target) || bar.contains(target) || footer?.contains(target)) return false;
  if (!target.matches(':focus-visible')) return false;
  if (target.closest('[role="menu"], [role="dialog"], [popover]')) return false;
  return stuck(bar);
}

/**
 * 포인터를 누르고 있는가: pointerdown부터 pointerup·pointercancel까지. 마우스로 누른 칸의 포커스는 이 사이(pointerdown의 기본 동작)에 생긴다.
 * 뗀 뒤 클릭 처리기가 옮긴 포커스(라벨·단추가 칸으로 보냄)는 누름 밖이라 `:focus-visible` 판단에 맡긴다: 그때는 끌기가 끝나 내용이 움직여도
 * 고르기가 어긋나지 않는다. 터치는 손을 뗀 뒤 포커스가 생겨 누름 밖이다. 창 밖에서 떼어 pointerup을 놓쳐도 키를 누르면 풀린다.
 * 잡는 단계(capture)에서 문서에 걸어 다른 처리기가 전파를 막아도 놓치지 않는다
 */
export function pointerPress(doc: Document = document) {
  let pressed = false;
  const down = () => {
    pressed = true;
  };
  const up = () => {
    pressed = false;
  };
  const events = [
    ['pointerdown', down],
    ['pointerup', up],
    ['pointercancel', up],
    ['keydown', up],
  ] as const;
  for (const [type, fn] of events) doc.addEventListener(type, fn, true);
  return {
    pressed: () => pressed,
    destroy() {
      for (const [type, fn] of events) doc.removeEventListener(type, fn, true);
    },
  };
}

// tabindex="-1"(코드가 포커스만 보내는 카드 제목 등)은 누를 자리가 아니라 조작으로 세지 않는다. 세면 붙은 주소 줄이 라벨만큼 높아진 뒤(MV1)
// `.main` 위끝에 걸친 카드 제목을 다 숨기는 이동과 [구간 편집…]을 다 보이는 이동이 서로 되돌려 쉼 자리가 걸친 채 끝났다(MG2·MV1 합친 뒤)
const CONTROLS = 'button, a[href], input, select, textarea, [role="radio"], [tabindex]:not([tabindex="-1"])';

/** 붙은 주소 줄 아랫변(edge)을 가로지르는 `.main` 안 글자 줄·조작 요소(주소 줄·바닥 줄 안은 뺀다) */
function cutItems(main: HTMLElement, edge: number, bar: Element, footer: Element | null, top = main.getBoundingClientRect().top): Span[] {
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
  // 붙은 주소 줄 위로 `.main` 위끝(top)에 걸친 조작 요소(UI 개편 MG2): 위끝 밖은 잘리고 나머지는 주소 줄 밑이라 사람 눈에는 다 숨었지만
  // 누를 자리 판정(axe target-size)은 잘림을 모르고 일부 가려진 대상으로 본다(크게 1366 묻기 재검사 실패 뒤 카드 머리 ✕ 32×10).
  // 주소 줄 높이만큼 내려 아랫변(edge) 걸침으로 바꿔 넣는다: 다 숨기는 이동(down) = 위끝 밖으로 다 올림, 보이는 이동(up) = 주소 줄 밑으로 다 내림
  const lift = edge - top;
  const crossesTop = (r: DOMRect) => r.width > 1 && r.height > 1 && r.top < top - 0.5 && r.bottom > top + 0.5;
  for (const el of main.querySelectorAll(CONTROLS)) {
    if (outside(el)) continue;
    const r = el.getBoundingClientRect();
    if (crosses(r)) out.push({ top: r.top, bottom: r.bottom, slack: 0.5 });
    else if (crossesTop(r)) out.push({ top: r.top + lift, bottom: r.bottom + lift, slack: 0.5 });
  }
  return out;
}

/**
 * 쉼 자리 맞추기(UI 개편 MG1): 주소 줄이 붙어 있으면 그 아랫변이 가로지르는 줄을 다 보이거나 다 숨기는 쪽으로 `.main`을 조금 옮긴다(cutShift·alignLoop).
 * `keep`은 옮긴 뒤에도 띠(주소 줄 아랫변 ~ 붙은 바닥 줄 윗변) 안에 다 남아야 하는 요소다. 키보드 포커스 스크롤 뒤(stickyBars의 focusin, 대상 판단은
 * alignTarget)와, 포커스가 바닥 줄에 있어 그 판단 밖인 채 코드가 안내를 화면에 맞춘 스크롤 뒤(카드 묻기 멈춤, ResolveCard `focusDownload`)가 부른다.
 * 실제로 옮긴 횟수를 낸다
 */
export function settleCut(main: HTMLElement, keep: HTMLElement | null): number {
  const bar = main.querySelector<HTMLElement>('.urlbar');
  if (!bar || !stuck(bar)) return 0;
  const footer = main.querySelector<HTMLElement>('.card-footer');
  return alignLoop(
    () => {
      const mr = main.getBoundingClientRect();
      const br = bar.getBoundingClientRect();
      // 붙어 있을 때만(아직 안 붙었으면 내용이 그 밑으로 들어가지 않았다)
      if (main.scrollTop <= 0 || Math.abs(br.top - mr.top) >= 1) return 0;
      const edge = br.bottom;
      let bandBottom = mr.bottom;
      if (footer && getComputedStyle(footer).position === 'sticky') {
        const fr = footer.getBoundingClientRect();
        if (fr.bottom >= mr.bottom - 1) bandBottom = Math.min(bandBottom, fr.top);
      }
      const kr = keep?.getBoundingClientRect();
      return cutShift(edge, cutItems(main, edge, bar, footer), kr ? { top: kr.top, bottom: kr.bottom } : null, bandBottom, main.scrollTop, main.scrollHeight - main.clientHeight);
    },
    (d) => {
      main.scrollTop += d;
    },
  );
}

/** 사용자가 스크롤 영역을 직접 움직이는 키(이 키가 눌리면 라벨·도움말 줄 맞춤을 그만둔다) */
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']);
// 사용자가 직접 스크롤하는 입력(보기만 한다: passive, 기본 동작을 막지 않는다. 휠 가드는 guards.ts 몫이고 reveal.ts INPUT_EVENTS와 같은 쓰임)
const USER_SCROLL_EVENTS = ['wheel', 'touchstart'] as const;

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
  const press = pointerPress();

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
      const cs = getComputedStyle(main);
      const base = parseFloat(cs.scrollPaddingBottom) || 0;
      // 붙은 바닥 줄은 스크롤 영역의 아래 안쪽 여백(토스트가 뜬 동안 가장자리 둘) 위에 붙고 토스트는 그 위에 뜬다: 여백도 더한다
      // (검증 v1 MV1: 720×520 카드 + 토스트에서 Tab으로 간 화질 선택지가 토스트 아래 20px 띠에 쉬어 가려졌다)
      const pad = parseFloat(cs.paddingBottom) || 0;
      main.style.setProperty('scroll-padding-bottom', `${base + Math.ceil(h(footer) + pad)}px`);
    }
    attrs.takeRecords();
    under();
  }

  // 키보드 포커스가 옮긴 스크롤의 쉼 자리에서 붙은 주소 줄 아랫변이 줄을 반쯤 가리지 않게(DF-31, UI 개편 MG1).
  // 브라우저 포커스 스크롤(scroll-padding을 지킨 최소 이동)은 포커스 요소만 보고 위쪽 줄은 아무 데서나 자른다. 문서 끝에서
  // 스크롤이 멈추는 짧은 목록(720×520 카드)에서 그 자리가 화질 줄·구간 줄 가운데였다. 포커스 스크롤 뒤 프레임에서 걸친 줄을
  // 다 보이거나 다 숨기는 쪽으로 조금 옮긴다(cutShift). 포인터를 누르는 동안 생긴 포커스·주소 줄·바닥 줄·메뉴·대화상자 안은 대상 밖(alignTarget)
  let alignFrame = 0;

  function alignCut(target: HTMLElement, pressed: boolean) {
    const bar = main.querySelector<HTMLElement>('.urlbar');
    const footer = main.querySelector<HTMLElement>('.card-footer');
    if (!bar || !alignTarget(main, bar, footer, target, pressed)) return;
    settleCut(main, target);
  }

  // 포커스의 라벨·도움말 줄 맞춤(settleFocusLines, UI 개편 MG2 덧붙임): 포커스가 옮겨 간 사용자 동작마다 한 번, 자리가 다 정해진 뒤에 본다.
  // 브라우저 포커스 스크롤, 저장 실패로 다시 만든 컨트롤에 돌려준 포커스의 스크롤, 그 뒤 배치 변화의 스크롤 고정이 한두 프레임에 걸쳐
  // 끝나므로 두 프레임 뒤다. 누름으로 생긴 포커스는 뗀 뒤(끌어 고르기가 끝나) 센다. 그사이 사용자가 직접 스크롤하면(휠·터치·스크롤 키·새 누름)
  // 그만둔다: 사용자가 둔 자리에는 개입하지 않는다
  let lineFrame = 0;
  // 맞춤 차례 번호: 그만두거나 새 포커스가 오면 올라 이전 차례의 남은 프레임이 아무것도 하지 않는다
  let lineGen = 0;
  let lineStop: (() => void) | null = null;

  function cancelLines() {
    lineGen++;
    if (lineFrame) cancelAnimationFrame(lineFrame);
    lineFrame = 0;
    lineStop?.();
    lineStop = null;
  }

  function queueLines(target: HTMLElement, pressed: boolean) {
    cancelLines();
    if (target.closest('[role="menu"], [role="dialog"], [popover]')) return;
    const gen = lineGen;
    const run = () => {
      lineFrame = requestAnimationFrame(() => {
        if (gen !== lineGen) return;
        lineFrame = requestAnimationFrame(() => {
          if (gen !== lineGen) return;
          lineFrame = 0;
          lineStop?.();
          lineStop = null;
          settleFocusLines(target);
        });
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (!isImeKey(e) && SCROLL_KEYS.has(e.key)) cancelLines();
    };
    const onUp = () => {
      document.removeEventListener('pointerup', onUp, true);
      if (gen === lineGen) run();
    };
    const userScroll = () => cancelLines();
    const opts = { capture: true, passive: true } as const;
    for (const t of USER_SCROLL_EVENTS) window.addEventListener(t, userScroll, opts);
    window.addEventListener('keydown', onKey, true);
    if (pressed) {
      document.addEventListener('pointerup', onUp, true);
      document.addEventListener('pointercancel', userScroll, true);
    } else window.addEventListener('pointerdown', userScroll, opts);
    lineStop = () => {
      for (const t of USER_SCROLL_EVENTS) window.removeEventListener(t, userScroll, opts);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', userScroll, opts);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', userScroll, true);
    };
    if (!pressed) run();
  }

  function onFocusIn(e: FocusEvent) {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    // 포커스 순간의 누름을 붙잡는다(다음 프레임 전에 떼어도 이 포커스는 누름으로 생긴 것). 대상 판단은 alignTarget 한 곳
    const pressed = press.pressed();
    queueLines(target, pressed);
    if (pressed) return;
    // 링 자리까지 보인다(UI 개편 MG2): 브라우저 Tab 스크롤은 상자가 다 보이면 scroll-margin을 지키지 않는다
    keepRing(target);
    if (alignFrame) cancelAnimationFrame(alignFrame);
    alignFrame = requestAnimationFrame(() => {
      alignFrame = 0;
      alignCut(target, pressed);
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
      cancelLines();
      main.removeEventListener('focusin', onFocusIn);
      press.destroy();
      ro?.disconnect();
      mo.disconnect();
      attrs.disconnect();
      window.removeEventListener('resize', schedule);
      main.removeEventListener('scroll', under);
      root.removeAttribute('data-sticky');
    },
  };
}
