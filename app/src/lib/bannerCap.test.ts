import { describe, expect, it, vi } from 'vitest';
import { bannerCap, fitCap, keepFocusInView } from './bannerCap';

describe('업데이트 배너 높이 상한(DC-60 ⑭를 업데이트 배너에도, MV1 visual-1)', () => {
  it('본문 포커스까지 창에 들어가게 B보다 줄인다: 231 − 배너 위끝 65 − 아래 내용 118 − 링 4 = 44', () => {
    expect(fitCap(90, 231, { slotTop0: 65, below: 118, ring: 4, floor: 32 })).toBe(44);
    // 넉넉하면 B 그대로(B보다 크게는 늘리지 않는다)
    expect(fitCap(90, 768, { slotTop0: 65, below: 118, ring: 4, floor: 32 })).toBe(90);
  });

  it('줄이면 본문 한 줄보다 낮아지거나, 포커스가 배너 위·없으면 B 그대로', () => {
    expect(fitCap(90, 200, { slotTop0: 65, below: 118, ring: 4, floor: 32 })).toBe(90);
    expect(fitCap(90, 231, { slotTop0: 65, below: -10, ring: 4, floor: 32 })).toBe(90);
    expect(fitCap(90, 231, null)).toBe(90);
  });

  it('B = 창 높이 − 툴바 아래끝 − control-h − edge: 아주 크게 320×231은 231 − 57 − 56 − 20 = 98', () => {
    expect(bannerCap({ vh: 231, barBottom: 57, controlH: 56, edge: 20 })).toBe(98);
    // 기본 글자 1366×768: 768 − 45 − 28 − 20
    expect(bannerCap({ vh: 768, barBottom: 45, controlH: 28, edge: 20 })).toBe(675);
  });

  it('0 아래로 내려가지 않고 툴바가 위로 나가 있으면 0으로 센다', () => {
    expect(bannerCap({ vh: 80, barBottom: 57, controlH: 56, edge: 20 })).toBe(0);
    expect(bannerCap({ vh: 200, barBottom: -10, controlH: 50, edge: 20 })).toBe(130);
  });
});

describe('keepFocusInView: 배너가 자라 밀어낸 본문 포커스를 창 안으로(2.4.11)', () => {
  function setup(rect: { top: number; bottom: number }) {
    document.body.innerHTML = '<main class="main"><div data-banner-slot><button id="b">b</button></div><input id="url"></main>';
    const main = document.querySelector<HTMLElement>('.main')!;
    const slot = document.querySelector<HTMLElement>('[data-banner-slot]')!;
    const input = document.getElementById('url') as HTMLInputElement;
    main.getBoundingClientRect = () => ({ top: 57 }) as DOMRect;
    input.getBoundingClientRect = () => ({ ...rect }) as DOMRect;
    const spy = vi.fn();
    input.scrollIntoView = spy;
    return { main, slot, input, spy };
  }

  it('창 아래로 밀린 포커스는 가장 가까운 자리로 옮긴다', () => {
    const { main, slot, input, spy } = setup({ top: 263, bottom: 319 });
    input.focus();
    expect(keepFocusInView(main, slot, 231)).toBe(true);
    expect(spy).toHaveBeenCalledWith({ block: 'nearest' });
  });

  it('창 안의 포커스·배너 안 포커스·포커스 없음은 건드리지 않는다', () => {
    const a = setup({ top: 120, bottom: 176 });
    a.input.focus();
    expect(keepFocusInView(a.main, a.slot, 231)).toBe(false);
    const b = setup({ top: 263, bottom: 319 });
    document.getElementById('b')!.focus();
    expect(keepFocusInView(b.main, b.slot, 231)).toBe(false);
    (document.activeElement as HTMLElement).blur();
    expect(keepFocusInView(b.main, b.slot, 231)).toBe(false);
    expect(b.spy).not.toHaveBeenCalled();
  });
  it('slot이 null이면(상한을 푼 뒤) 배너 안 포커스도 창 밖이면 옮긴다', () => {
    const { main } = setup({ top: 0, bottom: 0 });
    const btn = document.getElementById('b')!;
    btn.getBoundingClientRect = () => ({ top: 297, bottom: 345 }) as DOMRect;
    const spy = vi.fn();
    btn.scrollIntoView = spy;
    btn.focus();
    expect(keepFocusInView(main, null, 231)).toBe(true);
    expect(spy).toHaveBeenCalledWith({ block: 'nearest' });
  });
});
