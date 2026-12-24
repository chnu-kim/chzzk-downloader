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

describe('clipTitle: 두 줄 제한(line-clamp, DC-30 T30.3)', () => {
  const clamp = (scrollHeight: number, clientHeight: number) => {
    const e = el('금요 저녁 방송 (1부)', 200, 200);
    Object.defineProperty(e, 'scrollHeight', { configurable: true, get: () => scrollHeight });
    Object.defineProperty(e, 'clientHeight', { configurable: true, get: () => clientHeight });
    clipTitle(e);
    e.dispatchEvent(new Event('pointerenter'));
    return e;
  };

  it('세로로 잘렸으면(셋째 줄부터 말줄임) title = 전체 제목', () => {
    expect(clamp(60, 40)).toHaveAttribute('title', '금요 저녁 방송 (1부)');
  });

  it('두 줄 안이거나 줄 제한이 풀렸으면(글자 크게·아주 크게) title 없음', () => {
    expect(clamp(40, 40)).not.toHaveAttribute('title');
    expect(clamp(41, 40)).not.toHaveAttribute('title');
  });
});
