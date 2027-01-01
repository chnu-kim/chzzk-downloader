// 목록의 확인란에서 Shift를 누른 채 고르면 마지막으로 누른 줄부터 그 줄까지를 함께 바꾼다(app.md 구현 중 변경 1012).

export class RangePicker<T> {
  /** 마지막으로 누른 줄 */
  #last: T | null = null;

  /** `order`는 지금 화면에 보이는 차례이고 고를 수 있는 것만 든다. 사이의 줄은 모두 누른 줄과 같은 상태가 된다 */
  pick(picked: Set<T>, order: readonly T[], id: T, on: boolean, range: boolean) {
    const to = order.indexOf(id);
    const from = range && this.#last !== null ? order.indexOf(this.#last) : -1;
    const ids = from < 0 || to < 0 ? [id] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
    for (const x of ids) {
      if (on) picked.add(x);
      else picked.delete(x);
    }
    this.#last = id;
  }
}
