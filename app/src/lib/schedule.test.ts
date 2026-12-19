import { describe, expect, it } from 'vitest';
import { wallOf } from './format/date';
import { job } from '../test/jobFixtures';
import {
  firstHourAfter,
  HOUR_OPTIONS,
  hourLabel,
  isScheduled,
  isScheduleMissed,
  MINUTE_OPTIONS,
  minuteLabel,
  nextOccurrence,
  offsetAt,
  scheduleReleased,
  startsOtherDay,
} from './schedule';

// 합성 시각. KST(+540) 고정 오프셋으로 계산한다(실행 환경 시간대와 무관하게)
const KST = () => 540;
/** KST 벽시계 → unix ms */
const kst = (y: number, mo: number, d: number, h: number, mi: number, s = 0, ms = 0) => Date.UTC(y, mo - 1, d, h - 9, mi, s, ms);
/** unix 초 → KST 벽시계 `M/D H:MM` */
const wall = (secs: number, off = 540) => {
  const w = wallOf(secs, off);
  return `${w.mo}/${w.d} ${w.h}:${String(w.mi).padStart(2, '0')}`;
};

describe('AC-F7-09 다음 발생 시각(자정·같은 분·15분 경계)', () => {
  it('오늘 아직 오지 않은 시각은 오늘 그 시각', () => {
    const now = kst(2026, 12, 19, 14, 20);
    expect(wall(nextOccurrence(15, 0, now, KST))).toBe('12/19 15:00');
    expect(wall(nextOccurrence(23, 45, now, KST))).toBe('12/19 23:45');
  });

  it('같은 분은 이미 지난 것으로 보고 내일 그 시각이다(초가 0이어도)', () => {
    expect(wall(nextOccurrence(14, 15, kst(2026, 12, 19, 14, 15, 30), KST))).toBe('12/20 14:15');
    expect(wall(nextOccurrence(14, 15, kst(2026, 12, 19, 14, 15, 0, 0), KST))).toBe('12/20 14:15');
  });

  it('15분 경계: 1초 전이면 오늘, 지난 칸이면 내일', () => {
    expect(wall(nextOccurrence(14, 15, kst(2026, 12, 19, 14, 14, 59), KST))).toBe('12/19 14:15');
    expect(wall(nextOccurrence(14, 0, kst(2026, 12, 19, 14, 14, 59), KST))).toBe('12/20 14:00');
    expect(wall(nextOccurrence(14, 30, kst(2026, 12, 19, 14, 14, 59), KST))).toBe('12/19 14:30');
  });

  it('자정: 23시 50분에 0시를 고르면 다음 날 0시, 해가 바뀌는 자정도 같다', () => {
    expect(wall(nextOccurrence(0, 0, kst(2026, 12, 19, 23, 50), KST))).toBe('12/20 0:00');
    const nye = nextOccurrence(0, 0, kst(2026, 12, 31, 23, 50), KST);
    expect(wallOf(nye, 540)).toEqual({ y: 2027, mo: 1, d: 1, h: 0, mi: 0 });
    // 자정 바로 뒤에 0시를 고르면 하루 뒤(같은 분 규칙)
    expect(wall(nextOccurrence(0, 0, kst(2026, 12, 20, 0, 0, 10), KST))).toBe('12/21 0:00');
  });

  it('결과는 늘 지금 뒤 24시간 안이고 초는 0이다(UTC 초)', () => {
    const now = kst(2026, 12, 19, 9, 7, 33);
    for (const { value: h } of HOUR_OPTIONS) {
      for (const { value: m } of MINUTE_OPTIONS) {
        const at = nextOccurrence(h, m, now, KST);
        expect(at * 1000).toBeGreaterThan(now);
        expect(at * 1000 - now).toBeLessThanOrEqual(24 * 3600 * 1000);
        expect(at % 60).toBe(0);
      }
    }
  });

  it('서머타임: 후보 시각의 오프셋이 다르면 그 오프셋으로 한 번 더 맞춘다(DC-F7.10)', () => {
    // 합성: 2026-03-08 07:00 UTC(현지 02:00, -300 → -240)에 한 시간 당겨지는 시간대
    const SWITCH = Date.UTC(2026, 2, 8, 7, 0);
    const us = (ms: number) => (ms < SWITCH ? -300 : -240);
    const now = Date.UTC(2026, 2, 8, 3, 0); // 현지 3월 7일 22:00(-300)
    const at = nextOccurrence(9, 0, now, us);
    // 전환 뒤 오프셋(-240)으로 본 벽시계가 고른 9:00이다(앞 오프셋을 그대로 쓰면 10:00이 된다)
    expect(wall(at, -240)).toBe('3/8 9:00');
    expect(at * 1000).toBe(Date.UTC(2026, 2, 8, 13, 0));
    // 전환 전 시각은 그대로
    expect(wall(nextOccurrence(23, 0, now, us), -300)).toBe('3/7 23:00');
  });

  it('서머타임 끝(-240 → -300) 날에도 고른 벽시계 시각이다', () => {
    const SWITCH = Date.UTC(2026, 10, 1, 6, 0); // 현지 02:00(-240) → 01:00(-300)
    const us = (ms: number) => (ms < SWITCH ? -240 : -300);
    const now = Date.UTC(2026, 10, 1, 2, 0); // 현지 10월 31일 22:00(-240)
    const at = nextOccurrence(8, 30, now, us);
    expect(wall(at, -300)).toBe('11/1 8:30');
  });

  it('기본 오프셋은 그 시각 자체의 getTimezoneOffset이다', () => {
    const ms = kst(2026, 7, 1, 12, 0);
    expect(offsetAt(ms)).toBe(-new Date(ms).getTimezoneOffset());
    const now = Date.now();
    expect(nextOccurrence(3, 15, now)).toBe(nextOccurrence(3, 15, now, offsetAt));
  });
});

describe('펼침 처음 값 = 지금 이후 첫 정시(AC-F7-10)', () => {
  it('정시가 아니면 다음 정시, 정각 그 순간도 다음 정시, 23시대는 0시', () => {
    expect(firstHourAfter(kst(2026, 12, 19, 14, 20), KST)).toEqual({ hour: 15, minute: 0 });
    expect(firstHourAfter(kst(2026, 12, 19, 14, 0, 0, 0), KST)).toEqual({ hour: 15, minute: 0 });
    expect(firstHourAfter(kst(2026, 12, 19, 23, 10), KST)).toEqual({ hour: 0, minute: 0 });
  });

  it('처음 값의 다음 발생은 1시간 안이다(확정 바로 가능)', () => {
    const now = kst(2026, 12, 19, 14, 20);
    const f = firstHourAfter(now, KST);
    const at = nextOccurrence(f.hour, f.minute, now, KST);
    expect(at * 1000 - now).toBe(40 * 60 * 1000);
  });
});

describe('시·분 칸 라벨(D49)', () => {
  it('시는 오전/오후 12시간제 정시 글자에서 :00만 뗀다, 분은 두 자리', () => {
    expect(hourLabel(0)).toBe('오전 12');
    expect(hourLabel(9)).toBe('오전 9');
    expect(hourLabel(12)).toBe('오후 12');
    expect(hourLabel(21)).toBe('오후 9');
    expect(HOUR_OPTIONS).toHaveLength(24);
    expect(MINUTE_OPTIONS.map((o) => o.label)).toEqual(['00', '15', '30', '45']);
    expect(minuteLabel(5)).toBe('05');
  });
});

describe('다음 날 표시 조건(C-f7-15)', () => {
  it('다음 발생이 오늘이 아니면 true', () => {
    const now = kst(2026, 12, 19, 23, 50);
    expect(startsOtherDay(nextOccurrence(0, 0, now, KST), now, KST)).toBe(true);
    expect(startsOtherDay(nextOccurrence(23, 45, now, KST), now, KST)).toBe(true);
    const noon = kst(2026, 12, 19, 12, 0);
    expect(startsOtherDay(nextOccurrence(13, 0, noon, KST), noon, KST)).toBe(false);
  });
});

describe('예약 상태 판정', () => {
  it('예약 대기·놓친 예약을 가른다', () => {
    expect(isScheduled(job(1, { status: 'queued', scheduledAt: 100 }))).toBe(true);
    expect(isScheduled(job(1, { status: 'queued', scheduledAt: null }))).toBe(false);
    expect(isScheduleMissed(job(1, { status: 'paused', scheduledAt: 100 }))).toBe(true);
    expect(isScheduleMissed(job(1, { status: 'paused', scheduledAt: null }))).toBe(false);
  });

  it('예약이 풀려 대기·받는 중이 되면 시작이고, 놓침·일시정지·예약 없던 작업은 아니다(DC-F7.12)', () => {
    const before = job(1, { status: 'queued', scheduledAt: 100 });
    expect(scheduleReleased(before, { ...before, scheduledAt: null })).toBe(true);
    expect(scheduleReleased(before, { ...before, status: 'running', scheduledAt: null })).toBe(true);
    expect(scheduleReleased(before, { ...before, status: 'paused' })).toBe(false);
    expect(scheduleReleased(before, { ...before, status: 'paused', scheduledAt: null })).toBe(false);
    expect(scheduleReleased(undefined, { ...before, scheduledAt: null })).toBe(false);
    const plain = job(2, { status: 'queued', scheduledAt: null });
    expect(scheduleReleased(plain, { ...plain, status: 'running' })).toBe(false);
  });
});
