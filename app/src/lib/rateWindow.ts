// 시간대별 속도 제한(f7 DC-F7.2·F7.3·F7.10)의 화면 쪽 규칙. 판정은 코어 `settings::in_window`·`local_minute_of_day`의 거울이고
// (같은 표 시험), 셸이 합계 knob을 바꾸는 것과 같은 현지 오프셋(`localOffsetMin`, 셸에 보내는 값)으로 "적용 중"을 판정한다.
// 시각 칸은 설정 › 받기의 시(24)·분(00·15·30·45) Select 두 개씩이다(DC-F7.11과 같은 꼴, 새 시각 피커 없음).
import type { RateWindowDto } from './bindings';
import { t, type CopyKey } from './copy/ko';
import { formatTimeOfDay } from './format/date';

/** 하루(분) */
export const MINUTES_PER_DAY = 1440;
/** 분 칸 선택지(DC-F7.11: 00·15·30·45) */
export const MINUTE_STEPS: readonly number[] = [0, 15, 30, 45];

/**
 * 현지 시각 `minute`(자정부터 분)이 `[start, end)` 안인가. 시작 포함·끝 제외, `start > end`면 자정을 넘는 구간.
 * 코어 `in_window`와 같다: `start == end`는 화면·패치가 만들지 못하고 들어오면 빈 구간(늘 밖)이다.
 */
export function inWindow(start: number, end: number, minute: number): boolean {
  return start <= end ? start <= minute && minute < end : minute >= start || minute < end;
}

/** unix ms와 현지 오프셋(분, 현지 − UTC)으로 현지 자정부터 분(코어 `local_minute_of_day`와 같다) */
export function localMinuteOfDay(nowMs: number, offsetMin: number): number {
  const m = Math.floor(nowMs / 60_000) + offsetMin;
  return ((m % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/**
 * 마지막 낱말을 앞 낱말과 묶는다(마지막 띄어쓰기 하나를 줄바꿈 없는 공백으로). 아주 크게·좁은 폭에서 짧은 끝말(`적용 중`의 '중')이
 * 한 글자만 다음 줄로 떨어지지 않게 한다. 문구 값은 그대로이고 그리는 쪽만 바꾼다(띄어쓰기가 없으면 그대로)
 */
export function glueLastWord(s: string): string {
  const i = s.lastIndexOf(' ');
  return i < 0 ? s : `${s.slice(0, i)}\u00a0${s.slice(i + 1)}`;
}

/** 적용 중 한 줄(C-f7-10)을 그리는 글. 설정 값 행 설명과 받는 중 그룹 머리가 같은 글을 쓴다 */
export function rateWindowNote(): string {
  return glueLastWord(t('job.group.rateWindowActive'));
}

/**
 * 시간대 값이 지금 합계 상한으로 쓰이는가(DC-F7.3 "적용 중" 표시 조건): 켬이고 현지 시각이 시간대 안.
 * 설정을 아직 모르면 false(표시 없음).
 */
export function rateWindowActive(w: RateWindowDto | null | undefined, nowMs: number, offsetMin: number): boolean {
  return !!w && w.enabled && inWindow(w.start, w.end, localMinuteOfDay(nowMs, offsetMin));
}

export interface TimeOption {
  value: number;
  label: string;
  disabled?: boolean;
}

/**
 * 시 칸 라벨: D49 시각 함수(`formatTimeOfDay`)의 정시 글자에서 `:00`만 뗀다(`오전 12`·`오후 9`). 단위 '시'는 칸 옆 라벨
 * (`schedule.hour`)이 말한다. 12시간제·오전/오후는 D49 그대로다(AF-19, 24시간제는 이번 범위 밖).
 */
export function hourLabel(h: number): string {
  return formatTimeOfDay({ y: 2000, mo: 1, d: 1, h, mi: 0 }).replace(/:00$/, '');
}

/** 분 칸 라벨: 두 자리(`00`·`15`). D49 시각 글자의 분 자리와 같은 꼴 */
export function minuteLabel(m: number): string {
  return String(m).padStart(2, '0');
}

/**
 * 시각 칸 둘의 선택지. `value`·`other`는 자정부터 분(이 칸의 값과 상대 칸의 값)이다. 상대 값과 같아지는 선택지는
 * `disabled`다(DC-F7.2: 시작 == 끝이 되는 경로 0, 저절로 바뀌는 값 없음). 저장된 분이 00·15·30·45가 아니면(손으로 고친 파일)
 * 그 분을 크기 순 자리에 한 칸 더해 조용히 다른 값으로 보이지 않게 한다(`rateLimitOptions`와 같은 규칙).
 */
export function timeOptions(value: number, other: number): { hours: TimeOption[]; minutes: TimeOption[] } {
  const h = Math.floor(value / 60);
  const mi = value % 60;
  const minuteValues = MINUTE_STEPS.includes(mi) ? MINUTE_STEPS : [...MINUTE_STEPS, mi].sort((a, b) => a - b);
  const hours = Array.from({ length: 24 }, (_, hh) => ({ value: hh, label: hourLabel(hh), disabled: hh * 60 + mi === other }));
  const minutes = minuteValues.map((m) => ({ value: m, label: minuteLabel(m), disabled: h * 60 + m === other }));
  return { hours, minutes };
}

/**
 * 적용 제한이 바뀐 낭독(C-f7-14 `a11y.rateWindow.on`·`.off`). 앞 판정과 달라질 때만 키를 돌려준다. 처음 판정(앱이 뜰 때·설정을
 * 처음 읽을 때)과 설정을 모르는 동안(null)은 읽지 않는다: 바뀐 것이 아니라 처음 본 상태다.
 */
export class RateWindowAnnouncer {
  #last: boolean | null = null;

  next(active: boolean | null): CopyKey | null {
    if (active == null) return null;
    const prev = this.#last;
    this.#last = active;
    if (prev == null || prev === active) return null;
    return active ? 'a11y.rateWindow.on' : 'a11y.rateWindow.off';
  }
}
