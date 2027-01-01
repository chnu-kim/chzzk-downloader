import { describe, expect, it } from 'vitest';
import { RangePicker } from './pickRange';

const order = [5, 4, 3, 2, 1];

describe('RangePicker', () => {
  it('Shift를 누르면 마지막으로 누른 줄부터 그 줄까지 고른다. 위아래 어느 쪽이든 된다', () => {
    const [p, picked] = [new RangePicker<number>(), new Set<number>()];
    p.pick(picked, order, 2, true, false);
    p.pick(picked, order, 4, true, true);
    expect([...picked].sort()).toEqual([2, 3, 4]);
    p.pick(picked, order, 5, true, true);
    expect([...picked].sort()).toEqual([2, 3, 4, 5]);
  });

  it('고른 것을 Shift로 풀면 그 사이를 모두 푼다', () => {
    const [p, picked] = [new RangePicker<number>(), new Set(order)];
    p.pick(picked, order, 5, false, false);
    p.pick(picked, order, 3, false, true);
    expect([...picked].sort()).toEqual([1, 2]);
  });

  it('처음 누르거나 앞서 누른 줄이 없어졌으면 그 줄만 고른다', () => {
    const [p, picked] = [new RangePicker<number>(), new Set<number>()];
    p.pick(picked, order, 3, true, true);
    expect([...picked]).toEqual([3]);
    p.pick(picked, [5, 4, 2, 1], 1, true, true);
    expect([...picked].sort()).toEqual([1, 3]);
  });
});
