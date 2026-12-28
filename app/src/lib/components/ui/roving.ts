// 한 줄에서 하나를 고르는 부품(탭·거르기 칩·떠오르는 면)의 화살표 이동. W3C APG 탭·라디오 묶음과 같이 옮기면 바로 고른다.

export interface RovingOption {
  id: string;
  disabled?: boolean;
}

/** 이 키가 옮겨 갈 자리의 id(조합 중인 키는 부르는 쪽이 거른다). 옮기는 키가 아니면 null. 꺼진 것은 건너뛰고 끝에서 돈다 */
export function rove(e: KeyboardEvent, options: readonly RovingOption[], current: string): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const on = options.filter((o) => !o.disabled);
  if (on.length === 0) return null;
  const i = on.findIndex((o) => o.id === current);
  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return on[(i + 1) % on.length].id;
    case 'ArrowLeft':
    case 'ArrowUp':
      return on[(Math.max(i, 0) - 1 + on.length) % on.length].id;
    case 'Home':
      return on[0].id;
    case 'End':
      return on[on.length - 1].id;
    default:
      return null;
  }
}

/**
 * 옮겨 간 자리에 초점을 준다. 위에 붙는 줄 안이면 스크롤을 막는다: 줄은 늘 보이는데 Chromium은 붙기 전 자리로 되감아 보던 자리를 잃는다.
 * 줄이 풀린 좁은 창에서는 보통 초점처럼 보이는 자리로 옮긴다.
 */
export function focusStop(el: HTMLElement | null | undefined): void {
  const bar = el?.closest('.layer-sticky');
  el?.focus({ preventScroll: !!bar && getComputedStyle(bar).position === 'sticky' });
}

/** Tab으로 닿는 자리 하나: 고른 것, 없거나 꺼졌으면 첫 켜진 것 */
export function rovingStop(options: readonly RovingOption[], current: string): string | undefined {
  return (options.find((o) => o.id === current && !o.disabled) ?? options.find((o) => !o.disabled))?.id;
}
