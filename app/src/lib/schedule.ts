// 예약 받기(f7 DC-F7.1·F7.10·F7.11·F7.12)의 화면 쪽 규칙. 카드 인라인 예약 펼침의 시(24)·분(00·15·30·45) Select 값과
// 고른 시각의 "다음 발생 시각"(UTC 초)을 정한다. 예약은 작업마다 시작 시각 하나(한 번, 24시간 안, "다음에 오는 그 시각")다.
// 시각 표시는 D49 함수(`format/date.ts`)를 그대로 쓴다(새 시각 피커·Intl 없음).
import type { JobDto } from './bindings';
import { formatTimeOfDay, wallOf } from './format/date';

/** 하루(분) */
const MINUTES_PER_DAY = 1440;
const MINUTE_MS = 60_000;

/** 분 칸 선택지(DC-F7.11: 00·15·30·45) */
export const MINUTE_STEPS: readonly number[] = [0, 15, 30, 45];

/**
 * 시 칸 라벨: D49 시각 함수(`formatTimeOfDay`)의 정시 글자에서 `:00`만 뗀다(`오전 12`·`오후 9`). 단위 '시'는 칸 이름
 * (`schedule.hour`)이 말한다. 12시간제·오전/오후는 D49 그대로다(AF-19, 24시간제는 이번 범위 밖)
 */
export function hourLabel(h: number): string {
  return formatTimeOfDay({ y: 2000, mo: 1, d: 1, h, mi: 0 }).replace(/:00$/, '');
}

/** 분 칸 라벨: 두 자리(`00`·`15`). D49 시각 글자의 분 자리와 같은 꼴 */
export function minuteLabel(m: number): string {
  return String(m).padStart(2, '0');
}

/** 시 칸 선택지 24개(0~23시) */
export const HOUR_OPTIONS: ReadonlyArray<{ value: number; label: string }> = Array.from({ length: 24 }, (_, h) => ({
  value: h,
  label: hourLabel(h),
}));

/** 분 칸 선택지 넷 */
export const MINUTE_OPTIONS: ReadonlyArray<{ value: number; label: string }> = MINUTE_STEPS.map((m) => ({
  value: m,
  label: minuteLabel(m),
}));

/** unix ms 시각의 현지 오프셋(분, 현지 − UTC). 그 시각 자체의 `getTimezoneOffset()`이라 서머타임 전환 뒤 시각도 맞다 */
export function offsetAt(ms: number): number {
  return -new Date(ms).getTimezoneOffset();
}

/** 서머타임 전환을 찾을 때 후보 앞뒤로 볼 거리(전환 폭은 많아야 몇 시간이다) */
const PROBE_MS = 3 * 3_600_000;

/**
 * 고른 현지 시각 `h:m`의 다음 발생 시각(UTC unix 초, DC-F7.1·F7.10). "다음에 오는 그 벽시계 시각"이다.
 * 같은 분은 이미 지난 것으로 본다(초 단위로 이미 지났다).
 *
 * 현지 날짜(오늘·내일·모레)마다 벽시계 분 L을 두고, 그 근처의 오프셋들(지금 오프셋과 후보 시각 자체의 오프셋, 앞뒤 3시간)로
 * UTC 후보 `L − o`를 만들어 `offAt(후보) = o`인 것(그 오프셋에서 실제로 L로 보이는 시각)만 쓴다. 지금 뒤의 것 가운데 가장 이른 것이 답이다.
 * - 겹치는 시각(서머타임 끝, 01:00~02:00이 두 번): 지금 뒤에 오는 첫 번째다(앞 01:05가 지났으면 55분 뒤의 뒤 01:05).
 * - 사라지는 시각(서머타임 시작, 02:00~03:00이 없음): 그 날에는 맞는 후보가 없다. 전환 전 오프셋으로 센 시각을 쓴다:
 *   벽시계로는 전환 폭만큼 뒤(02:30 → 03:30)다. JS `new Date(y, m, d, h, mi)`와 같은 규칙이다(구현 중 변경 401 ⑫, F7-M3 리뷰 D3)
 */
export function nextOccurrence(h: number, m: number, nowMs: number, offAt: (ms: number) => number = offsetAt): number {
  const off0 = offAt(nowMs);
  const localNowMin = Math.floor((nowMs + off0 * MINUTE_MS) / MINUTE_MS);
  const dayStart = Math.floor(localNowMin / MINUTES_PER_DAY) * MINUTES_PER_DAY;
  let best: number | null = null;
  for (let d = 0; d <= 2 && best == null; d++) {
    const wallMin = dayStart + d * MINUTES_PER_DAY + h * 60 + m;
    const guess = (wallMin - off0) * MINUTE_MS;
    const offs = new Set([off0, offAt(guess), offAt(guess - PROBE_MS), offAt(guess + PROBE_MS)]);
    let found: number | null = null;
    for (const o of offs) {
      const u = (wallMin - o) * MINUTE_MS;
      if (offAt(u) === o && u > nowMs && (found == null || u < found)) found = u;
    }
    if (found == null) {
      // 맞는 후보가 하나도 지금 뒤에 없다: 사라지는 시각이면(어느 오프셋으로도 L로 보이지 않음) 전환 전 오프셋(작은 값)으로 센다
      const gap = [...offs].every((o) => offAt((wallMin - o) * MINUTE_MS) !== o);
      if (gap) {
        const u = (wallMin - Math.min(...offs)) * MINUTE_MS;
        if (u > nowMs) found = u;
      }
    }
    best = found;
  }
  // 오프셋 함수가 모순되면(합성 시험 밖) 지금 오프셋으로 센 내일 그 시각으로 떨어진다
  return Math.floor((best ?? (dayStart + MINUTES_PER_DAY + h * 60 + m - off0) * MINUTE_MS) / 1000);
}

/**
 * 펼침의 처음 값: 지금 이후 첫 정시(DC-F7.11, 확정 바로 가능). 정각 그 순간도 "이후"가 아니라 다음 정시다.
 * 분은 늘 00이다
 */
export function firstHourAfter(nowMs: number, offAt: (ms: number) => number = offsetAt): { hour: number; minute: number } {
  const off = offAt(nowMs);
  const localNowMin = Math.floor((nowMs + off * MINUTE_MS) / MINUTE_MS);
  const hourNow = Math.floor((((localNowMin % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY) / 60);
  return { hour: (hourNow + 1) % 24, minute: 0 };
}

/**
 * 고른 시각의 다음 발생이 오늘(현지 날짜)이 아닌가(C-f7-15 "시작 예정: {when}"을 보일 조건). 날짜는 각 시각 자신의 오프셋으로 본다
 */
export function startsOtherDay(atSecs: number, nowMs: number, offAt: (ms: number) => number = offsetAt): boolean {
  const a = wallOf(atSecs, offAt(atSecs * 1000));
  const n = wallOf(Math.floor(nowMs / 1000), offAt(nowMs));
  return a.y !== n.y || a.mo !== n.mo || a.d !== n.d;
}

/** 아직 시각이 오지 않은 예약 대기인가(작업 행 C-f7-8·[지금 다운로드]) */
export function isScheduled(job: Pick<JobDto, 'status' | 'scheduledAt'>): boolean {
  return job.status === 'queued' && job.scheduledAt != null;
}

/** 놓친 예약인가(`paused` + 예약 시각 유지, DC-F7.7, 행 본문 C-f7-11) */
export function isScheduleMissed(job: Pick<JobDto, 'status' | 'scheduledAt'>): boolean {
  return job.status === 'paused' && job.scheduledAt != null;
}

/**
 * 예약이 풀렸는가: 앞 상태가 예약 대기였고 지금은 예약이 지워진 채 대기·받는 중이다. 놓쳐서 멈춘 것(`paused` + 예약 유지)·
 * 취소(지움)·사용자 일시정지는 풀린 것이 아니다. 시작 낭독(DC-F7.12)은 풀린 작업이 `running`이 될 때다: 슬롯이 없으면
 * 대기로 남으므로 스토어가 기억해 두었다가 읽는다(`jobs.svelte.ts` `#trackScheduleStart`, F7-M3 리뷰 D2)
 */
export function scheduleReleased(prev: JobDto | undefined, next: JobDto): boolean {
  return !!prev && isScheduled(prev) && next.scheduledAt == null && (next.status === 'queued' || next.status === 'running');
}
