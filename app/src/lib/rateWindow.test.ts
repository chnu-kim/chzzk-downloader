// 시간대별 속도 제한의 화면 쪽 규칙(f7 AC-F7-06·07·08 [frontend] 몫). 판정 표는 코어 `settings::tests`의
// `in_window_table`·`local_minute_of_day_offsets`와 같은 값이다(거울이 어긋나면 화면 "적용 중"과 셸 knob이 갈린다).
import { describe, expect, it } from 'vitest';
import type { RateWindowDto } from './bindings';
import { formatTimeOfDay } from './format/date';
import { t } from './copy/ko';
import {
  glueLastWord,
  hourLabel,
  inWindow,
  localMinuteOfDay,
  MINUTE_STEPS,
  minuteLabel,
  rateWindowActive,
  RateWindowAnnouncer,
  rateWindowNote,
  timeOptions,
} from './rateWindow';

describe('inWindow(코어 in_window 거울)', () => {
  it.each([
    // 같은 날 08:00~20:00: 시작 포함·끝 제외
    [480, 1200, 479, false],
    [480, 1200, 480, true],
    [480, 1200, 1199, true],
    [480, 1200, 1200, false],
    [480, 1200, 0, false],
    // 자정 넘김 23:00~06:00
    [1380, 360, 1379, false],
    [1380, 360, 1380, true],
    [1380, 360, 1439, true],
    [1380, 360, 0, true],
    [1380, 360, 359, true],
    [1380, 360, 360, false],
    // 같은 값은 빈 구간(늘 밖, 저절로 제한이 걸리지 않는 쪽)
    [600, 600, 600, false],
    [600, 600, 0, false],
  ])('[%i, %i) 안에 %i → %s', (start, end, minute, want) => {
    expect(inWindow(start, end, minute)).toBe(want);
  });
});

describe('localMinuteOfDay(코어 local_minute_of_day 거울, AC-F7-08 합성 오프셋)', () => {
  // 2026-03-08T06:30:00Z(합성 시각)
  const t = 1_772_951_400_000;
  it.each([
    [0, 390],
    [540, 930],
    [-300, 90],
    // 서머타임 전환일(미국 동부 −300 → −240)의 같은 UTC 순간: 오프셋만 바뀌어 현지 분이 한 시간 밀린다
    [-240, 150],
    // 날을 거꾸로 넘는 오프셋
    [-480, 1350],
  ])('오프셋 %i → %i분', (offset, want) => {
    expect(localMinuteOfDay(t, offset)).toBe(want);
  });

  it('초 단위는 버린다(분 경계 직전은 앞 분)', () => {
    expect(localMinuteOfDay(t + 59_999, 0)).toBe(390);
    expect(localMinuteOfDay(t + 60_000, 0)).toBe(391);
  });
});

describe('rateWindowActive(AC-F7-07 표시 조건)', () => {
  const w = (over: Partial<RateWindowDto> = {}): RateWindowDto => ({ enabled: true, start: 1380, end: 360, totalRateLimit: 5_000_000, ...over });
  // UTC 15:30 = 서울 00:30
  const at = Date.UTC(2026, 11, 17, 15, 30);

  it('켬 + 시간대 안이면 적용 중', () => {
    expect(rateWindowActive(w(), at, 540)).toBe(true);
  });
  it('꺼짐이면 시간대 안이어도 아님(값은 남는다)', () => {
    expect(rateWindowActive(w({ enabled: false }), at, 540)).toBe(false);
  });
  it('켬이어도 시간대 밖이면 아님', () => {
    expect(rateWindowActive(w(), at, 0)).toBe(false); // UTC 15:30은 23:00~06:00 밖
  });
  it('끝 시각 정각부터는 아님(끝 제외), 시작 정각은 적용 중(시작 포함)', () => {
    expect(rateWindowActive(w(), Date.UTC(2026, 11, 17, 21, 0), 540)).toBe(false); // 서울 06:00
    expect(rateWindowActive(w(), Date.UTC(2026, 11, 17, 14, 0), 540)).toBe(true); // 서울 23:00
  });
  it('시간대 값이 "제한 없음"이어도 그 값이 쓰이므로 적용 중이다(합계 knob = 시간대 값)', () => {
    expect(rateWindowActive(w({ totalRateLimit: null }), at, 540)).toBe(true);
  });
  it('설정을 모르면 아님', () => {
    expect(rateWindowActive(null, at, 540)).toBe(false);
    expect(rateWindowActive(undefined, at, 540)).toBe(false);
  });
});

describe('시각 칸 선택지', () => {
  it('시 라벨은 D49 시각 함수의 정시 글자에서 :00만 뗀 것이다(12시간제·오전/오후)', () => {
    expect(hourLabel(0)).toBe('오전 12');
    expect(hourLabel(9)).toBe('오전 9');
    expect(hourLabel(12)).toBe('오후 12');
    expect(hourLabel(23)).toBe('오후 11');
    for (let h = 0; h < 24; h++) expect(`${hourLabel(h)}:00`).toBe(formatTimeOfDay({ y: 2000, mo: 1, d: 1, h, mi: 0 }));
  });

  it('시 24칸·분 넷(00·15·30·45)', () => {
    const { hours, minutes } = timeOptions(480, 1200);
    expect(hours.map((o) => o.value)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    expect(minutes.map((o) => o.label)).toEqual(['00', '15', '30', '45']);
    expect(MINUTE_STEPS.map(minuteLabel)).toEqual(['00', '15', '30', '45']);
  });

  it('상대 값과 같아지는 선택지만 막는다(시작 08:00, 끝 20:00 → 시 20만, 분은 없음)', () => {
    const { hours, minutes } = timeOptions(480, 1200);
    expect(hours.filter((o) => o.disabled).map((o) => o.value)).toEqual([20]);
    expect(minutes.filter((o) => o.disabled)).toEqual([]);
    // 같은 시라면 분 칸이 상대 분을 막는다(시작 20:15, 끝 20:30)
    const same = timeOptions(1215, 1230);
    expect(same.minutes.filter((o) => o.disabled).map((o) => o.value)).toEqual([30]);
    expect(same.hours.filter((o) => o.disabled)).toEqual([]);
  });

  it('AC-F7-06: 15분 칸 어느 두 값에서도 막지 않은 선택지 하나를 고른 결과는 상대 값과 같지 않다(시작 == 끝 경로 0)', () => {
    // 9천여 쌍 × 선택지마다 expect를 부르면 26만 번이라 기본 5초를 넘겼다(다른 레인과 함께 돌 때 시간 초과). 어긋난 경우를 모아 한 번에 단언한다(같은 판정)
    const grid = Array.from({ length: 96 }, (_, i) => i * 15);
    let picks = 0;
    const bad: string[] = [];
    for (const value of grid) {
      for (const other of grid) {
        if (value === other) continue;
        const { hours, minutes } = timeOptions(value, other);
        const h = Math.floor(value / 60);
        const mi = value % 60;
        for (const o of hours) {
          const got = o.value * 60 + mi;
          if (!o.disabled) (picks++, got === other && bad.push(`${value}→${other}: 시 ${o.value} 열림`));
          // 막은 칸은 정확히 상대 값을 만드는 것뿐이다(그 밖을 막아 고를 수 있는 값을 줄이지 않는다)
          else if (got !== other) bad.push(`${value}→${other}: 시 ${o.value} 막힘`);
        }
        for (const o of minutes) {
          const got = h * 60 + o.value;
          if (!o.disabled) (picks++, got === other && bad.push(`${value}→${other}: 분 ${o.value} 열림`));
          else if (got !== other) bad.push(`${value}→${other}: 분 ${o.value} 막힘`);
        }
      }
    }
    expect(bad).toEqual([]);
    expect(picks).toBeGreaterThan(0);
  });

  it('저장된 분이 15분 칸이 아니면(손으로 고친 파일) 그 분을 크기 순 자리에 한 칸 더한다', () => {
    const { minutes } = timeOptions(8 * 60 + 7, 1200);
    expect(minutes.map((o) => o.label)).toEqual(['00', '07', '15', '30', '45']);
  });
});

describe('RateWindowAnnouncer(C-f7-14 낭독 시점)', () => {
  it('처음 판정·모르는 동안은 읽지 않고, 바뀔 때만 켬/끝남 키를 낸다', () => {
    const a = new RateWindowAnnouncer();
    expect(a.next(null)).toBeNull();
    expect(a.next(true)).toBeNull(); // 처음 본 상태
    expect(a.next(true)).toBeNull();
    expect(a.next(false)).toBe('a11y.rateWindow.off');
    expect(a.next(null)).toBeNull(); // 설정을 잠시 모름: 앞 판정은 그대로 둔다
    expect(a.next(false)).toBeNull();
    expect(a.next(true)).toBe('a11y.rateWindow.on');
  });
});

describe('적용 중 한 줄의 끝말 묶기(F7-M5 화면 리뷰: 아주 크게에서 "중" 한 글자만 다음 줄)', () => {
  it('마지막 띄어쓰기만 줄바꿈 없는 공백으로 바꾸고 나머지 띄어쓰기는 둔다', () => {
    expect(glueLastWord('가 나 다')).toBe('가 나\u00a0다');
    expect(glueLastWord('한낱말')).toBe('한낱말');
    expect(glueLastWord('')).toBe('');
  });

  it('C-f7-10 글자는 그대로이고 "적용 중" 사이만 묶인다', () => {
    const note = rateWindowNote();
    expect(note.replace(/\u00a0/g, ' ')).toBe(t('job.group.rateWindowActive'));
    expect(note.endsWith('적용\u00a0중')).toBe(true);
    expect(note.match(/\u00a0/g)).toHaveLength(1);
  });
});
