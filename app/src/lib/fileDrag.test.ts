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
  // 맨 앞에 둔다: 다른 시험이 끈 뒤 300ms 동안 남는 Esc 막이가 끼지 않게
  it('끄는 동안의 Esc는 보던 화면을 닫지 않고, 끝나면 다시 통한다', async () => {
    platform.set('windows');
    vi.useFakeTimers();
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    const esc = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    let end = () => {};
    const el = row();
    const off = fileDrag(() => new Promise<void>((done) => (end = done)), '제목')?.(el);
    try {
      dragstart(el);
      await vi.advanceTimersByTimeAsync(0);
      esc();
      end();
      await vi.advanceTimersByTimeAsync(100);
      // 셸의 답보다 늦게 온 것
      esc();
      expect(seen).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(300);
      esc();
      expect(seen).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('keydown', seen);
      if (off) off();
      vi.useRealTimers();
    }
  });

  it('Windows에서는 줄을 끌면 웹뷰의 끌기를 멈추고 셸에 넘긴다', async () => {
    platform.set('windows');
    trackInPageDrags();
    const call = vi.fn(async () => {});
    const el = row();
    const off = fileDrag(call, '제목')?.(el);
    expect(el.draggable).toBe(true);
    expect(dragstart(el).defaultPrevented).toBe(true);
    // 그릴 것이 없는 줄이라 그림은 없다
    await vi.waitFor(() => expect(call).toHaveBeenCalledExactlyOnceWith(null));
    // dragend가 오지 않으므로 창 안 끌기로 남으면 다음에 끌어온 주소를 받지 못한다
    expect(isInPageDrag()).toBe(false);
    if (off) off();
    expect(el.hasAttribute('draggable')).toBe(false);
    dragstart(el);
    await new Promise((done) => setTimeout(done));
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('줄 안의 단추에서 누르기 시작한 것은 끌지 않는다', async () => {
    platform.set('windows');
    const call = vi.fn(async () => {});
    const el = row();
    const button = el.appendChild(document.createElement('button'));
    const off = fileDrag(call, '제목')?.(el);
    const press = (on: HTMLElement) => on.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    press(button);
    expect(dragstart(el).defaultPrevented).toBe(true);
    await new Promise((done) => setTimeout(done));
    expect(call).not.toHaveBeenCalled();
    press(el);
    dragstart(el);
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(1));
    if (off) off();
  });

  it('확인하지 못한 OS와 끌 수 없는 줄은 그대로 둔다', () => {
    for (const os of ['macos', 'linux', null] as const) {
      platform.set(os);
      expect(fileDrag(async () => {}, '제목')).toBeUndefined();
    }
    platform.set('windows');
    expect(fileDrag(null, '제목')).toBeUndefined();
  });
});
