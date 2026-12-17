import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_OFFSET_RESEND_MS } from './timing';
import { dayText, localOffsetMin, syncLocalOffset, whenText } from './when';

// 2025-10-05 12:41 UTC = 21:41 KST(오프셋 540분)
const T = Date.UTC(2025, 9, 5, 12, 41) / 1000;

describe('whenText: 사용자 시간대 오프셋으로 최근 표기를 낸다', () => {
  it('같은 해 지난 날은 연도 없는 날짜, 시간대마다 시각이 다르다', () => {
    const now = (T + 3 * 86400) * 1000;
    expect(whenText(T, now, 540)).toBe('10월 5일 오후 9:41');
    expect(whenText(T, now, 0)).toBe('10월 5일 오후 12:41');
  });

  it('오늘이면 방금·N분 전·N시간 전, 어제면 어제, 해가 다르면 연도를 붙인다', () => {
    expect(whenText(T, T * 1000 + 30_000, 540)).toBe('방금');
    expect(whenText(T, (T + 5 * 60) * 1000, 540)).toBe('5분 전');
    expect(whenText(T, (T + 2 * 3600) * 1000, 540)).toBe('2시간 전');
    expect(whenText(T, (T + 86400) * 1000, 540)).toBe('어제 오후 9:41');
    expect(whenText(T, (T + 400 * 86400) * 1000, 540)).toBe('2025. 10. 5. 오후 9:41');
  });

  it('기본 오프셋은 실행 환경의 시간대다', () => {
    expect(localOffsetMin()).toBe(-new Date().getTimezoneOffset());
    expect(whenText(T, (T + 3 * 86400) * 1000)).toBe(whenText(T, (T + 3 * 86400) * 1000, localOffsetMin()));
  });
});

describe('dayText: 날짜만, 사용자 시간대 오프셋으로 경계를 가른다', () => {
  // 2026-10-23 23:59 UTC = KST 10월 24일 08:59
  const edge = Date.UTC(2026, 9, 23, 23, 59) / 1000;
  const now = Date.UTC(2026, 9, 16, 0, 0);
  it('KST(540분)에서는 다음 날로 넘어간다', () => {
    expect(dayText(edge, now, 540)).toBe('10월 24일');
    expect(dayText(edge, now, 0)).toBe('10월 23일');
  });
  it('다른 해는 연도를 붙인다', () => {
    expect(dayText(Date.UTC(2027, 0, 2, 3) / 1000, now, 540)).toBe('2027년 1월 2일');
  });
});

// 시간대별 속도 제한의 현지 시각 원천(f7 DC-F7.10, AC-F7-08 프런트 몫): 시작·visibilitychange·60초마다 오프셋을 보낸다
describe('syncLocalOffset: 현지 오프셋 전송 시점', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('시작 때 한 번, 그 뒤 LOCAL_OFFSET_RESEND_MS마다, visibilitychange마다 보내고 멈추면 더 보내지 않는다', () => {
    const sent: number[] = [];
    const stop = syncLocalOffset(
      async (m) => void sent.push(m),
      () => 540,
    );
    expect(sent).toEqual([540]);
    vi.advanceTimersByTime(LOCAL_OFFSET_RESEND_MS - 1);
    expect(sent).toEqual([540]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([540, 540]);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sent).toEqual([540, 540, 540]);
    stop();
    vi.advanceTimersByTime(LOCAL_OFFSET_RESEND_MS * 3);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sent).toHaveLength(3);
  });

  it('서머타임 전환일: 다음 전송이 바뀐 오프셋(−300 → −240)을 싣는다', () => {
    const sent: number[] = [];
    let offset = -300;
    const stop = syncLocalOffset(
      async (m) => void sent.push(m),
      () => offset,
    );
    offset = -240;
    vi.advanceTimersByTime(LOCAL_OFFSET_RESEND_MS);
    expect(sent).toEqual([-300, -240]);
    stop();
  });

  it('기본 오프셋은 localOffsetMin(실행 환경 시간대), 보내기 실패는 삼키고 다음 주기에 다시 보낸다', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(null);
    const stop = syncLocalOffset(send);
    await vi.advanceTimersByTimeAsync(LOCAL_OFFSET_RESEND_MS);
    expect(send.mock.calls).toEqual([[localOffsetMin()], [localOffsetMin()]]);
    stop();
  });
});
