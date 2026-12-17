// clipTitle(DC-14 14.6): 저장 위치 경로가 실제로 잘렸을 때만 포인터 툴팁(title)을 단다
import { describe, expect, it } from 'vitest';
import { clipTitle } from './clipTitle';

function el(text: string, scrollWidth: number, clientWidth: number): HTMLElement {
  const e = document.createElement('span');
  e.textContent = text;
  Object.defineProperty(e, 'scrollWidth', { configurable: true, get: () => scrollWidth });
  Object.defineProperty(e, 'clientWidth', { configurable: true, get: () => clientWidth });
  return e;
}

describe('clipTitle', () => {
  it('잘렸으면 포인터가 올라올 때 전체 글을 title로, 안 잘렸으면 title 없음', () => {
    const cut = el('/Users/me/아주/긴/경로', 400, 200);
    const fit = el('/짧은/경로', 100, 200);
    const a = clipTitle(cut);
    const b = clipTitle(fit);
    expect(cut).not.toHaveAttribute('title'); // 올라오기 전에는 없다
    cut.dispatchEvent(new Event('pointerenter'));
    fit.dispatchEvent(new Event('pointerenter'));
    expect(cut).toHaveAttribute('title', '/Users/me/아주/긴/경로');
    expect(fit).not.toHaveAttribute('title');
    a.destroy();
    b.destroy();
  });

  it('창이 넓어져 더는 잘리지 않으면 다음에 올라올 때 title을 뗀다', () => {
    let sw = 400;
    const e = el('/경로', 0, 200);
    Object.defineProperty(e, 'scrollWidth', { configurable: true, get: () => sw });
    clipTitle(e);
    e.dispatchEvent(new Event('pointerenter'));
    expect(e).toHaveAttribute('title');
    sw = 150;
    e.dispatchEvent(new Event('pointerenter'));
    expect(e).not.toHaveAttribute('title');
  });
});
