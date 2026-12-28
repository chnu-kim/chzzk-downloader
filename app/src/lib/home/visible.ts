// 화면에 들어온 것만 알려 주는 관찰자 하나(계약 30 마-9). 카드가 수백 장이어도 관찰자는 격자에 하나다.

/** 화면에 들어오기 조금 전에 알린다: 스크롤해서 닿을 때는 답이 와 있게 */
const MARGIN = '200px';

export class Visible {
  #io: IntersectionObserver | null = null;
  #items = new Map<Element, { enter: () => () => void; leave: (() => void) | null }>();

  /** `el`이 보이면 `enter`를 부르고, 안 보이면 그것이 돌려준 함수를 부른다. 돌려준 함수로 그만 본다 */
  watch(el: Element, enter: () => () => void): () => void {
    this.#items.set(el, { enter, leave: null });
    // 관찰할 수 없는 환경에서는 늘 보이는 것으로 친다
    if (typeof IntersectionObserver === 'undefined') this.#set(el, true);
    else {
      this.#io ??= new IntersectionObserver((list) => list.forEach((e) => this.#set(e.target, e.isIntersecting)), {
        root: el.closest('.main'),
        rootMargin: MARGIN,
      });
      this.#io.observe(el);
    }
    return () => {
      this.#io?.unobserve(el);
      this.#set(el, false);
      this.#items.delete(el);
    };
  }

  #set(el: Element, on: boolean) {
    const item = this.#items.get(el);
    if (!item) return;
    if (on) item.leave ??= item.enter();
    else {
      item.leave?.();
      item.leave = null;
    }
  }
}
