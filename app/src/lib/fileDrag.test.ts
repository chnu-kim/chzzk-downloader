import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileDrag } from './fileDrag';
import { isInPageDrag, trackInPageDrags } from './inPageDrag';
import { platform } from './stores/platform.svelte';

afterEach(() => platform.set(null));

function row() {
  const el = document.createElement('div');
  document.body.append(el);
  return el;
}
const dragstart = (el: HTMLElement) => {
  const e = new Event('dragstart', { bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e;
};

describe('fileDrag', () => {
  it('Windows에서는 줄을 끌면 웹뷰의 끌기를 멈추고 셸에 넘긴다', () => {
    platform.set('windows');
    trackInPageDrags();
    const call = vi.fn(async () => {});
    const el = row();
    const off = fileDrag(call)?.(el);
    expect(el.draggable).toBe(true);
    expect(dragstart(el).defaultPrevented).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);
    // dragend가 오지 않으므로 창 안 끌기로 남으면 다음에 끌어온 주소를 받지 못한다
    expect(isInPageDrag()).toBe(false);
    if (off) off();
    expect(el.hasAttribute('draggable')).toBe(false);
    dragstart(el);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('확인하지 못한 OS와 끌 수 없는 줄은 그대로 둔다', () => {
    for (const os of ['macos', 'linux', null] as const) {
      platform.set(os);
      expect(fileDrag(async () => {})).toBeUndefined();
    }
    platform.set('windows');
    expect(fileDrag(null)).toBeUndefined();
  });
});
