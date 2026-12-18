// DC-05: 떠 있는 상대·날짜 표기를 분마다(자정 뒤 60초 안) 다시 계산한다(T05.2). 표기 규칙(D49) 자체는 when.json 골든이 본다(T05.1)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayText, whenText } from '../when';
import { ClockStore } from './clock.svelte';

const KST = 540;
/** KST 벽시계 → unix ms */
const kst = (y: number, mo: number, d: number, h: number, mi: number, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s) - KST * 60_000;

describe('ClockStore(T05.2)', () => {
  let clock: ClockStore;
  beforeEach(() => {
    vi.useFakeTimers();
    clock = new ClockStore();
  });
  afterEach(() => {
    clock.stop();
    vi.useRealTimers();
  });

  it('대상 23:00: 23:59:30 → "59분 전", 자정 넘어 00:00:30 → "어제 오후 11:00"(분 경계에서 다시 계산)', () => {
    const target = kst(2026, 12, 17, 23, 0) / 1000;
    vi.setSystemTime(kst(2026, 12, 17, 23, 59, 30));
    clock.start();
    const text = () => whenText(target, clock.now, KST);
    expect(text()).toBe('59분 전');
    // 60초 진행: 00:00:30. 자정(분 경계) 뒤 50ms에 한 번 다시 계산했다
    vi.advanceTimersByTime(60_000);
    expect(text()).toBe('어제 오후 11:00');
  });

  it('60초 진행이면 "방금" → "1분 전"', () => {
    vi.setSystemTime(kst(2026, 10, 3, 9, 0, 10));
    const target = Math.floor(Date.now() / 1000);
    clock.start();
    expect(whenText(target, clock.now, KST)).toBe('방금');
    vi.advanceTimersByTime(60_000);
    expect(whenText(target, clock.now, KST)).toBe('1분 전');
  });

  it('dayText: 12-31 → 01-01이 되면 "10월 23일" → "2026년 10월 23일"', () => {
    const target = kst(2026, 10, 23, 12, 0) / 1000;
    vi.setSystemTime(kst(2026, 12, 31, 23, 59, 40));
    clock.start();
    expect(dayText(target, clock.now, KST)).toBe('10월 23일');
    vi.advanceTimersByTime(60_000);
    expect(dayText(target, clock.now, KST)).toBe('2026년 10월 23일');
  });

  it('간격은 60초 이하(분 경계 뒤 50ms), 멈추면 타이머가 없고 now는 그때그때 Date.now()', () => {
    vi.setSystemTime(kst(2026, 10, 3, 9, 0, 0) + 10);
    clock.start();
    const first = clock.now;
    // 첫 깨어남은 다음 분 경계 뒤 50ms, 그다음부터는 정확히 60초마다
    vi.advanceTimersByTime(60_040);
    const second = clock.now;
    expect(second - first).toBe(60_040);
    vi.advanceTimersByTime(60_000);
    expect(clock.now - second).toBe(60_000);
    clock.stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(kst(2026, 10, 3, 10, 0, 0));
    expect(clock.now).toBe(kst(2026, 10, 3, 10, 0, 0));
  });
});
