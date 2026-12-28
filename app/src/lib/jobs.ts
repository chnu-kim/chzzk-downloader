// 다운로드 목록(§8.5·§8.11, docs/design/system/patterns.md §2·§3·§14.3)의 판단을 순수 함수로 둔다. 상태 판단은 Rust가 하고,
// 여기서는 받은 레코드로 무엇을 어떻게 보일지만 정한다. 컴포넌트는 표시와 입력만 한다.
import type { AuthStatusDto, JobDto, JobId, JobStatus, LiveEndReason, Os, ProgressDto } from './bindings';
import { actionLabel, errorCopy, type ActionId } from './copy/errors';
import { t, type CopyKey } from './copy/ko';
import { rangeChip } from './receive';
import {
  formatEstimate,
  formatFileSize,
  formatPercent,
  formatProgressSize,
  formatSpeed,
  type SizeBase,
} from './format/bytes';
import { formatClock, formatCount, formatElapsed, formatRemaining } from './format/duration';
import type { ProgressState } from './components/ui/vocab';
import { COMPLETED_FOLD_AT, RECOVERY_SILENT_MS, STALE_DAYS } from './timing';
import { localOffsetMin, whenText } from './when';

// ───────────────────────── 그룹·정렬 ─────────────────────────

export type JobGroupId = 'running' | 'queued' | 'stopped' | 'finished';

const GROUP_OF: Record<JobStatus, JobGroupId> = {
  running: 'running',
  pausing: 'running',
  queued: 'queued',
  paused: 'stopped',
  interrupted: 'stopped',
  failed: 'stopped',
  completed: 'finished',
  skipped: 'finished',
};

const GROUP_ORDER: JobGroupId[] = ['running', 'queued', 'stopped', 'finished'];

const GROUP_LABEL: Record<JobGroupId, CopyKey> = {
  running: 'list.group.running',
  queued: 'list.group.queued',
  stopped: 'list.group.stopped',
  finished: 'list.group.finished',
};

export function groupOf(status: JobStatus): JobGroupId {
  return GROUP_OF[status];
}

export interface JobGroup {
  id: JobGroupId;
  /** `받는 중 2` */
  label: string;
  jobs: JobDto[];
  /** 완료 `COMPLETED_FOLD_AT`개부터 접을 수 있다(patterns.md §14.1, README D39) */
  foldable: boolean;
}

/** 접힌 완료 그룹이 머리 아래에 미리 보이는 최신 항목 수 */
export const FOLD_PREVIEW_COUNT = 5;

/** 지금 화면에 그려지는 항목: 접을 수 있는 그룹이 접혀 있으면 최신 `FOLD_PREVIEW_COUNT`개만 */
export function shownJobs(group: JobGroup, open: boolean): JobDto[] {
  return group.foldable && !open ? group.jobs.slice(0, FOLD_PREVIEW_COUNT) : group.jobs;
}

/** 접힌 완료 그룹에서 숨은 항목 수(n − `FOLD_PREVIEW_COUNT`). 접을 수 없거나 펼쳐 있으면 0(UI 개편 DC-53 R53-3) */
export function hiddenCount(group: JobGroup, open: boolean): number {
  return group.foldable && !open ? Math.max(0, group.jobs.length - FOLD_PREVIEW_COUNT) : 0;
}

/**
 * 진행 중 → 대기 → 일시정지·중단·실패 → 완료·건너뜀(그룹 넷, 실패는 '받다 만', UI 개편 DC-53 R53-1). 빈 그룹은 뺀다.
 * 대기 그룹은 매니저가 시작할 추정 순서(`queueOrder`, `nextQueueOrder`) 그대로라 맨 위가 '곧 시작', i번째가 '앞에 i개'다(R53-2).
 * 나머지 세 그룹은 최신이 위(`createdAt` 내림, 같으면 id 내림, §8.5). 순서에 없는 대기 작업은 id 순으로 뒤에 둔다
 */
export function groupJobs(jobs: Iterable<JobDto>, queueOrder: readonly JobId[] = []): JobGroup[] {
  const by = new Map<JobGroupId, JobDto[]>();
  for (const j of jobs) {
    const g = groupOf(j.status);
    const list = by.get(g) ?? [];
    list.push(j);
    by.set(g, list);
  }
  const out: JobGroup[] = [];
  for (const id of GROUP_ORDER) {
    const list = by.get(id);
    if (!list?.length) continue;
    if (id === 'queued') {
      const at = new Map(queueOrder.map((q, i) => [q, i]));
      const pos = (j: JobDto) => at.get(j.id) ?? Number.MAX_SAFE_INTEGER;
      list.sort((a, b) => pos(a) - pos(b) || a.id - b.id);
    } else {
      list.sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
    }
    out.push({
      id,
      label: t(GROUP_LABEL[id], { n: formatCount(list.length) }),
      jobs: list,
      foldable: id === 'finished' && list.length >= COMPLETED_FOLD_AT,
    });
  }
  return out;
}

/** 목록에 보이는 순서대로 펼친 id(키보드 위·아래 이동용). 접힌 완료 그룹은 미리 보이는 항목만 든다 */
export function visibleOrder(groups: readonly JobGroup[], finishedOpen = true): JobId[] {
  return groups.flatMap((g) => shownJobs(g, finishedOpen).map((j) => j.id));
}

// ───────────────────────── 대기 순서 ─────────────────────────

/**
 * 매니저가 다음에 시작할 순서(FIFO, `queued`가 된 순서)를 프런트에서 따라간다. `JobDto`에는 줄 번호가 없고,
 * 다시 줄 선 작업은 id와 순서가 다르다(구현 중 변경 29(나)). 그래서 `queued`가 아니게 된 것은 빼고,
 * 새로 `queued`가 된 것은 맨 뒤에 붙인다. 같은 때 여럿이면(스냅샷) id 순이다.
 */
export function nextQueueOrder(prev: readonly JobId[], jobs: ReadonlyMap<JobId, JobDto>): JobId[] {
  const queued = (id: JobId) => jobs.get(id)?.status === 'queued';
  const kept = prev.filter(queued);
  const seen = new Set(kept);
  const fresh = [...jobs.values()]
    .filter((j) => j.status === 'queued' && !seen.has(j.id))
    .map((j) => j.id)
    .sort((a, b) => a - b);
  const next = [...kept, ...fresh];
  return next.length === prev.length && next.every((id, i) => id === prev[i]) ? (prev as JobId[]) : next;
}

/**
 * 앞에 선 대기 작업 수. 줄에 없으면 0. `jobs`를 주면 아직 시각이 오지 않은 예약 대기는 세지 않는다: 매니저는 예약 시각 전 작업을
 * 시작하지 않고 건너뛴다(f7 DC-F7.1, F7-M2 `pump`). 예약이 풀리면 등록 순서 자리 그대로 줄에 든다(DC-F7.7)
 */
export function queueAhead(order: readonly JobId[], id: JobId, jobs?: ReadonlyMap<JobId, JobDto>): number {
  const at = order.indexOf(id);
  if (at <= 0) return 0;
  if (!jobs) return at;
  return order.slice(0, at).filter((other) => jobs.get(other)?.scheduledAt == null).length;
}

// ───────────────────────── 진행률 ─────────────────────────

/** 받은 바이트: 받는 중이면 마지막 진행률, 멈춘 작업이면 실제 `.part` 크기(§5) */
export function receivedBytes(job: JobDto, progress: ProgressDto | null | undefined): number {
  switch (job.status) {
    case 'running':
    case 'pausing':
      return progress?.bytes ?? job.partialBytes ?? 0;
    case 'paused':
    case 'interrupted':
    case 'failed':
    // 이어서 다운로드했지만 동시 다운로드 칸이 차 다시 줄 선 작업은 받은 `.part`를 든 채 대기한다(셸 `requeue`, 검증 v4 ux-1)
    case 'queued':
    // 받는 동안 같은 이름의 파일이 생겨 건너뛴 작업은 다 받은 `.part`가 남고, 지우면 그것도 지운다(구현 중 변경 53)
    case 'skipped':
      return job.partialBytes ?? 0;
    default:
      return 0;
  }
}

/** 0~1, 모르면 `null`. HLS는 재생 시간 비율(ETA와 맞춘다), progressive는 바이트 비율(§8.11) */
export function progressFraction(job: JobDto, p: ProgressDto | null | undefined): number | null {
  if (!p) return null;
  // 생방송은 전체 길이를 모른다(ADR-0025)
  if (job.playbackKind === 'live') return null;
  if (job.playbackKind === 'liveRewindHls') {
    if (p.mediaSecsDone == null || !p.mediaSecsTotal || p.mediaSecsTotal <= 0) return null;
    return Math.min(1, Math.max(0, p.mediaSecsDone / p.mediaSecsTotal));
  }
  if (!p.totalBytes || p.totalBytes <= 0) return null;
  return Math.min(1, Math.max(0, p.bytes / p.totalBytes));
}

/**
 * 진행률이 없는 멈춘 작업(앱을 다시 연 뒤의 일시정지·중단·실패)의 받은 비율. 셸이 `.part`에서 읽은 받은 양(`partialBytes`)과
 * 총량(`partialTotalBytes`)으로 센다(UI 개편 M8b, DC-55 (2) 재시작 경우). 생방송·총량 모름·받은 것 없음은 `null`
 */
export function stoppedFraction(job: JobDto): number | null {
  if (job.playbackKind === 'live') return null;
  if (job.status !== 'paused' && job.status !== 'interrupted' && job.status !== 'failed') return null;
  const done = job.partialBytes;
  const total = job.partialTotalBytes;
  if (!done || done <= 0 || !total || total <= 0) return null;
  return Math.min(1, Math.max(0, done / total));
}

/**
 * 막대 오른쪽에 보일 퍼센트(정수, 내림). 100%는 완료 행에서만 보이므로(P-6) 완료 전에는 99에서 멈춘다:
 * 마무리 중(`finalizing`)에 받은 양이 총량과 같아져도 99%다. 준비 중이거나 총량을 모르면 `null`(P-1).
 */
export function displayPercent(job: JobDto, p: ProgressDto | null | undefined): number | null {
  const f = p ? (p.phase === 'resolving' ? null : progressFraction(job, p)) : stoppedFraction(job);
  // 57/100 × 100은 56.99…다: 소수 계산의 끝자리만 메우고 내린다
  return f == null ? null : Math.min(99, Math.floor(f * 100 + 1e-9));
}

export interface BarView {
  /** 0~100 정수. 모르면 `null`(값 모름 막대: 정지 사선 무늬) */
  value: number | null;
  /** 채움 색 = 작업 상태(UI 개편 DC-19 ②). 연결 대기·새로 받기·마무리도 받는 중(`active`)이다 */
  state: ProgressState;
  /** 막대 오른쪽 칸 `58%`. 값을 모르면 `null`(칸은 비워 두고 폭은 유지한다) */
  percent: string | null;
  /** 값을 모를 때만 상태 낱말(`aria-valuetext`, DC-19 ⑤). 값을 아는 막대는 `null`(`aria-valuenow`만 읽힌다) */
  valueText: string | null;
}

/** 마무리 중에 보이는 퍼센트(DC-19 ①: 마무리는 99% 확정. 100%는 완료 행에서만, P-6) */
export const FINALIZING_PERCENT = 99;

/**
 * 진행 막대(patterns.md §3.1 P-1·P-2·P-4·P-6, §3.2 표, UI 개편 DC-19). 받는 중·멈추는 중·멈춘 작업·실패 모두 퍼센트를 가진다.
 * 대기·완료·건너뜀과 진행률이 없는 멈춤·`.part` 없는 실패에는 막대가 없다. 생방송 녹화 행도 막대가 없다(ADR-0025).
 * `floor`는 이 작업이 지금까지 보인 퍼센트(바닥, 보정 중이면 보정 값)다: 코어 값이 줄어도 표시는 뒤로 가지 않는다(P-4).
 * 값 모름은 이 작업에 퍼센트가 한 번도 정해진 적 없을 때만이다: 바닥이 있으면 준비 중도 바닥값 확정 막대다(①, 한 방향).
 */
export function barView(job: JobDto, p: ProgressDto | null | undefined, floor = 0): BarView | null {
  // 생방송은 막대·퍼센트·남은 시간이 없다. 상태 줄 글자만 말한다(ADR-0025, DC-19 ⑦)
  if (job.playbackKind === 'live') return null;
  const s = job.status;
  if (s === 'queued' || s === 'completed' || s === 'skipped') return null;
  // 진행률이 없는 멈춘 작업은 셸이 `.part`로 아는 받은 비율이 있을 때만 막대를 남긴다(M8b)
  if ((s === 'paused' || s === 'interrupted' || s === 'failed') && !p && stoppedFraction(job) == null) return null;
  if (s === 'failed' && !(job.partialBytes && job.partialBytes > 0)) return null;
  const raw = s === 'running' && p?.phase === 'finalizing' ? FINALIZING_PERCENT : displayPercent(job, p);
  const value = raw == null ? (floor > 0 ? Math.min(99, floor) : null) : Math.min(99, Math.max(raw, floor));
  const state: ProgressState = s === 'failed' ? 'failed' : s === 'running' ? 'active' : 'paused';
  return {
    value,
    state,
    percent: value == null ? null : formatPercent(value, 100),
    valueText: value == null ? statusWord(job, p) : null,
  };
}

// ───────────────────────── 남은 양 다시 맞춤(P-4 보완, DC-19 ⑥) ─────────────────────────

/** 보정 상태: 다시 맞춘 시점의 표시값 f₀와 남은 양 R₀(작업 종류가 퍼센트를 세는 단위: 바이트 또는 재생 초) */
export interface Calib {
  f0: number;
  r0: number;
}

/**
 * 표시 퍼센트를 계산한 단위로 센 남은 양. 빠른 다시보기는 재생 시간(초), 그 밖은 바이트(`progressFraction`과 같은 단위).
 * 모르면 `null`
 */
export function remainingAmount(job: JobDto, p: ProgressDto | null | undefined): number | null {
  if (!p || job.playbackKind === 'live') return null;
  if (job.playbackKind === 'liveRewindHls') {
    if (p.mediaSecsDone == null || !p.mediaSecsTotal || p.mediaSecsTotal <= 0) return null;
    return Math.max(0, p.mediaSecsTotal - p.mediaSecsDone);
  }
  if (!p.totalBytes || p.totalBytes <= 0) return null;
  return Math.max(0, p.totalBytes - p.bytes);
}

/**
 * 표시 퍼센트의 다음 값(DC-19 ⑥). `shown`은 지금 화면 값(없으면 `undefined`), `core`는 코어 값으로 센 퍼센트, `remaining`은 남은 양이다.
 * - 코어 값이 화면 값 이상이면 코어 값을 쓰고 보정을 끈다(c).
 * - 코어 값이 화면 값보다 작아지면(재추정으로 총량이 늘었다) 되감지 않고 그 순간의 화면 값 f₀·남은 양 R₀에서
 *   표시 = f₀ + (99 − f₀) × (R₀ − R) / R₀ (내림, 99 상한, 단조)로 남은 양에 맞춘다.
 * - 보정 중 R > R₀이면(또 재추정) 그 순간 표시값을 새 f₀, 그 R을 새 R₀로 다시 고정한다(a).
 */
export function nextShown(
  shown: number | undefined,
  calib: Calib | undefined,
  core: number | null,
  remaining: number | null,
): { shown: number | undefined; calib: Calib | undefined } {
  if (core == null) return { shown, calib };
  if (shown === undefined || core >= shown) return { shown: core, calib: undefined };
  // 코어 값 < 화면 값: 다시 맞춘다. 남은 양을 모르면 화면 값을 지킨다(P-4)
  if (remaining == null) return { shown, calib };
  let c = calib;
  if (!c || remaining > c.r0) c = { f0: shown, r0: remaining };
  const v = c.r0 <= 0 ? 99 : Math.floor(c.f0 + ((99 - c.f0) * (c.r0 - remaining)) / c.r0);
  return { shown: Math.min(99, Math.max(shown, v)), calib: c };
}

/** 상태를 한 낱말로(스크린 리더·알림) */
export function statusWord(job: JobDto, p: ProgressDto | null | undefined): string {
  switch (job.status) {
    case 'running':
      if (job.playbackKind === 'live' && p?.phase === 'downloading') return t('job.phase.recording');
      return t(PHASE_KEY[p?.phase ?? 'resolving']);
    case 'queued':
      // 예약 대기는 상태 낱말이 예약 시각 조각이다(C-f7-8). 미래 시각이라 D49 표기는 절대 시각이고 매초 바뀌지 않는다(행 이름 K6)
      return job.scheduledAt != null ? scheduledText(job.scheduledAt) : t('job.status.queued');
    case 'pausing':
      return t(job.playbackKind === 'live' ? 'job.live.stopping' : 'job.pausing');
    // 중단(앱 종료·치지직 끊김)도 사용자가 멈춘 것과 같은 말이다: 다시 받으면 이어 받는다
    case 'paused':
    case 'interrupted':
      // 생방송은 일시정지가 없다: 끊겨 멈춘 녹화다(옛 기록의 paused도 같은 말)
      return t(job.playbackKind === 'live' ? 'job.live.interrupted' : 'job.status.paused');
    case 'completed':
      return t('job.status.completed');
    case 'skipped':
      return t('job.status.skipped');
    case 'failed':
      return job.error ? errorCopy(job.error, { place: 'job', partialBytes: job.partialBytes }).title : '';
  }
}

const PHASE_KEY = {
  resolving: 'job.status.resolving',
  downloading: 'job.phase.downloading',
  waitingNetwork: 'job.phase.waitingNetwork',
  reresolving: 'job.phase.reresolving',
  finalizing: 'job.status.finalizing',
} as const satisfies Record<NonNullable<ProgressDto['phase']>, CopyKey>;

// ───────────────────────── 상태 줄·본문 줄 ─────────────────────────

/** 예약 대기 상태 조각 `예약됨 · {time}`(C-f7-8). 시각은 D49 `whenText`(미래 시각은 날짜 + 시각) */
function scheduledText(at: number, now: number = Date.now(), offsetMin: number = localOffsetMin()): string {
  return t('job.scheduled', { time: whenText(at, now, offsetMin) });
}

/** 이어받음 표시는 받기를 다시 시작하고 10초 동안만(§8.11) */
export const RESUMED_NOTE_MS = 10_000;

export interface StatusContext {
  /** 줄에서 앞에 선 대기 작업 수 */
  ahead?: number;
  /** 이번에 받기 시작한 시각(ms). 이어받음 표시에 쓴다 */
  runStartedAt?: number | null;
  now?: number;
  /** 크기 진법(Windows 1024, 그 밖 1000, `sizeBaseOf(os)`). 기본 1000 */
  base?: SizeBase;
  /** 사용자 시간대의 UTC 오프셋(분). 기본은 실행 환경(테스트가 고정한다) */
  offsetMin?: number;
  /** 이 작업이 연결 대기(`waitingNetwork`)로 들어온 것을 처음 본 시각(ms). 경과 시간 `{elapsed}`의 기준 */
  waitingSince?: number | null;
  /**
   * 남은 양 다시 맞춤 중인가(UI 개편 DC-19 ⑥). 그동안 크기 글은 받은 양 한 값만이다: '/' 뒤 총량이 화면 퍼센트와 맞지 않는다
   * (총량 없는 줄 키 `job.runningNoTotal`·`job.runningSegmentedNoTotal`, 문구표 C-19-2)
   */
  calibrating?: boolean;
}

/** 진행 "받은 양 / 전체"의 두 값. 빠른 다시보기의 전체는 예상치라 `약 …`이다. 전체를 모르면 `total`이 null */
function sizeParts(job: JobDto, p: ProgressDto, base: SizeBase): { received: string; total: string | null } {
  const hls = job.playbackKind === 'liveRewindHls';
  const total = hls ? p.totalBytesEstimate : p.totalBytes;
  if (!total) return formatProgressSize(p.bytes, null, base);
  const shown = formatProgressSize(p.bytes, total, base);
  return hls ? { received: shown.received, total: formatEstimate(total, base) } : shown;
}

/**
 * 대화상자(D2·D8) 본문의 받은 양: 그 순간 목록 행 상태 줄이 보이는 받은 양과 **같은 함수의 같은 글자**(UI 개편 DC-68 (1), DF-72).
 * 받는 중 VOD = 진행 표기(같은 단위 소수 1자리, 남은 양 다시 맞춤 중이면 자기 단위), 생방송·연결 대기·일시정지·끊김·실패 = 완료 크기 표기.
 * 행에 크기가 없는 순간(`pausing`·준비·주소 새로 받기·마무리)은 직전 `running` 표기와 같은 함수다
 */
export function receivedSizeText(job: JobDto, p: ProgressDto | null | undefined, base: SizeBase, calibrating = false): string {
  const bytes = receivedBytes(job, p);
  const receiving = job.status === 'running' || job.status === 'pausing';
  if (!receiving || !p || job.playbackKind === 'live' || p.phase === 'waitingNetwork') return formatFileSize(bytes, base);
  return (calibrating ? formatProgressSize(p.bytes, null, base) : sizeParts(job, p, base)).received;
}

/** 녹화 중 상태 줄: `녹화 중 · 1:02:05 · 3.4GB`. 길이를 모르므로 총량·속도·남은 시간이 없다(ADR-0025) */
function liveLine(p: ProgressDto, base: SizeBase): string {
  return t('job.live.running', {
    span: formatClock(p.liveRecordedSecs ?? 0),
    received: formatFileSize(p.bytes, base),
  });
}

/** 받는 중 상태 줄 하나(조각 결합도 deck이 한다, content.md §15.1 `job.running`) */
function runningLine(job: JobDto, p: ProgressDto, base: SizeBase, calibrating = false): string {
  // 보정 중은 총량 모름 갈래와 같이 받은 양 자기 값으로 단위를 정한다(사양 2부 notes (a)-2)
  const size = calibrating ? formatProgressSize(p.bytes, null, base) : sizeParts(job, p, base);
  const vars: Record<string, string | number> = {
    received: size.received,
    total: size.total ?? '',
    speed: formatSpeed(p.speedBps != null && p.speedBps > 0 ? p.speedBps : 0, base),
    remaining: formatRemaining(p.etaSecs),
  };
  const known = size.total != null;
  if (job.playbackKind === 'liveRewindHls' && p.segmentsDone != null && p.segmentsTotal != null) {
    vars.segDone = formatCount(p.segmentsDone);
    vars.segTotal = formatCount(p.segmentsTotal);
    return t(known ? 'job.runningSegmented' : 'job.runningSegmentedNoTotal', vars);
  }
  return t(known ? 'job.running' : 'job.runningNoTotal', vars);
}

/**
 * 상태 줄(patterns.md §3.2): **명사형 조각**만 담는다. 사건 설명은 본문 줄(`bodyKey`)이다. 조각 사이는 ` · `로 잇는다.
 * 실패는 오류 제목이 상태 줄이라 호출부가 `failedCopy`로 그리므로 빈 배열이다.
 */
export function statusParts(job: JobDto, p: ProgressDto | null | undefined, ctx: StatusContext = {}): string[] {
  const base = ctx.base ?? 1000;
  switch (job.status) {
    case 'queued': {
      if (job.scheduledAt != null) return [scheduledText(job.scheduledAt, ctx.now, ctx.offsetMin)];
      const n = ctx.ahead ?? 0;
      return [n > 0 ? t('job.queued', { n: formatCount(n) }) : t('job.queuedNext')];
    }
    case 'running': {
      if (!p || p.phase === 'resolving') return [t('job.status.resolving')];
      if (p.phase === 'finalizing') return [t('job.status.finalizing')];
      // 연결 대기: 속도·남은 시간은 의미가 없어 숨기고 경과와 받은 양만 보인다(오류가 아니다, D40)
      if (p.phase === 'waitingNetwork') {
        const now = ctx.now ?? Date.now();
        const since = ctx.waitingSince ?? now;
        return [
          t(job.playbackKind === 'live' ? 'job.live.status.waitingNetwork' : 'job.status.waitingNetwork', {
            elapsed: formatElapsed(Math.max(0, (now - since) / 1000)),
            received: formatFileSize(p.bytes, base),
          }),
        ];
      }
      // 주소를 새로 받는 동안은 속도·남은 시간이 의미가 없다: 상태 조각 하나만 보인다
      const parts = [
        p.phase === 'reresolving'
          ? t('job.phase.reresolving')
          : job.playbackKind === 'live'
            ? liveLine(p, base)
            : runningLine(job, p, base, ctx.calibrating),
      ];
      if (liveGapsShown(job, p)) {
        parts.push(t('job.live.gaps', { n: formatCount(p.liveGaps ?? 0) }));
      }
      const now = ctx.now ?? Date.now();
      if (p.resumedFrom > 0 && ctx.runStartedAt != null && now - ctx.runStartedAt < RESUMED_NOTE_MS) {
        parts.push(t('job.resumedFrom', { size: formatFileSize(p.resumedFrom, base) }));
      }
      return parts;
    }
    case 'pausing':
      return [t(job.playbackKind === 'live' ? 'job.live.stopping' : 'job.pausing')];
    case 'paused':
    case 'interrupted': {
      const bytes = receivedBytes(job, p);
      if (job.playbackKind === 'live') {
        return [bytes <= 0 ? t('job.live.interrupted') : t('job.live.interruptedBytes', { bytes: formatFileSize(bytes, base) })];
      }
      return [bytes <= 0 ? t('job.status.paused') : t('job.paused', { bytes: formatFileSize(bytes, base) })];
    }
    case 'completed': {
      if (job.missing) return [t('job.completedMissing')];
      const size = formatFileSize(job.finalBytes ?? 0, base);
      const parts = [
        job.finishedAt != null
          ? t('job.completed', {
              size,
              time: whenText(job.finishedAt, ctx.now ?? Date.now(), ctx.offsetMin ?? localOffsetMin()),
            })
          : t('job.completedNoTime', { size }),
      ];
      // 끝난 녹화의 놓친 조각(있을 때만, L8). 녹화 중 상태 줄과 같은 조각이다
      const gaps = job.liveEnd?.gaps ?? 0;
      if (gaps > 0) parts.push(t('job.live.gaps', { n: formatCount(gaps) }));
      return parts;
    }
    case 'skipped':
      return [t('job.status.skipped')];
    case 'failed': {
      // 실패 행은 오류 Notice가 상태 줄을 그린다(JobItem). 조각으로는 오류 제목 하나다: 막대가 남은 실패도 상태 조각이 있다(UI 개편 DC-51 T51.1)
      const word = statusWord(job, p);
      return word ? [word] : [];
    }
  }
}

/** 작업 행 1줄 화질 칸(patterns.md §3.2): 구간 작업은 `1080p · 0:10:00~0:20:00`(조각 구분은 deck 함수가 잇는다, content.md §6.5) */
export function qualityText(job: Pick<JobDto, 'qualityLabel' | 'range' | 'audioOnly'>): string {
  return statusLine(qualityParts(job));
}

/**
 * 메타 줄의 화질 조각들: [화질] 또는 [화질, 구간]. 행은 조각마다 줄바꿈 없는 덩어리로 그리고 조각 사이에서만 줄을 바꾼다
 * (한 덩어리로 두면 "1080p · 0:10:00~0:20:00"이 320 폭 큰 글자에서 열보다 넓어 가로 스크롤이 생겼다, Linux 글꼴 CI 실측)
 */
export function qualityParts(job: Pick<JobDto, 'qualityLabel' | 'range' | 'audioOnly'>): string[] {
  // 오디오만 작업은 저장된 라벨(옛 앱이 만든 것일 수 있다)이 아니라 deck 문구를 보인다
  const label = job.audioOnly ? t('quality.audioOnly') : job.qualityLabel;
  return job.range ? [label, rangeChip(job.range)] : [label];
}

/** 조각 사이 구분 기호(statusLine과 같은 가운뎃점). 앞 조각 끝에 붙여 줄 머리로 내려가지 않게 한다 */
export const PART_SEP = ' ·';

/** 상태 줄 조각을 ` · `로 잇는다 */
export function statusLine(parts: readonly string[]): string {
  return parts.join(' · ');
}

/** 끝난 생방송 녹화의 본문 줄(L8, app.md 구현 중 변경 82). 키를 조립하지 않고 표로 고른다 */
const LIVE_END_BODY: Record<LiveEndReason, CopyKey> = {
  ended: 'job.live.end.ended.body',
  stopped: 'job.live.end.stopped.body',
  restarted: 'job.live.end.restarted.body',
  other: 'job.live.end.other.body',
};

/**
 * 본문 줄(해요체 한 문장)의 키. 완료인데 파일이 없을 때, 끝난 생방송 녹화(끝난 이유), 건너뜀에만 있다. 건너뜀은 받은 `.part`가 남았으면
 * (`partialBytes`) 시작 전이 아니라 받는 동안 같은 이름의 파일이 생겨 덮어쓰지 않은 것이다.
 * 실패의 본문은 오류 표(`failedCopy`)가, 막힌 작업의 안내는 `blockCopyKey`가 맡는다.
 */
export function bodyKey(job: JobDto): CopyKey | null {
  if (job.status === 'completed' && job.missing) return 'job.completedMissing.body';
  // 끝난 생방송 녹화: 끝난 이유 한 문장(L8). 옛 기록(`liveEnd` 없음)은 지금처럼 본문이 없다
  if (job.status === 'completed' && job.liveEnd) return LIVE_END_BODY[job.liveEnd.reason];
  if (job.status === 'skipped') return job.partialBytes != null ? 'job.skippedMeanwhile.body' : 'job.skipped.body';
  // 놓친 예약(paused + 예약 시각 유지, f7 DC-F7.7): 이유를 단정하지 않는 한 문장(C-f7-11). [이어받기]가 예약을 지우고 받는다
  if (job.status === 'paused' && job.scheduledAt != null) return 'job.scheduleMissed.body';
  return null;
}

/** 녹화 중 상태 줄에 '놓친 조각 N'이 보이는가(N ≥ 1, 새로 받는 동안은 상태 조각 하나만이라 없다) */
export function liveGapsShown(job: JobDto, p: ProgressDto | null | undefined): boolean {
  return job.status === 'running' && job.playbackKind === 'live' && !!p && p.phase !== 'resolving' && p.phase !== 'finalizing' && p.phase !== 'waitingNetwork' && p.phase !== 'reresolving' && (p.liveGaps ?? 0) > 0;
}

/** 연결 대기 중인가(본문·진입 알림의 기준) */
export function isWaitingNetwork(job: JobDto, p: ProgressDto | null | undefined): boolean {
  return job.status === 'running' && p?.phase === 'waitingNetwork';
}

/**
 * 멈춘 지 `STALE_DAYS`가 넘은 작업의 일수. 아니면 `null`. 멈춘 시각(`stoppedAt`)이 있고 받은 부분(`.part`)이 남은
 * paused·interrupted·failed만이다: 디스크를 차지하는 채 잊힌 작업을 알려 주는 줄이다(patterns.md §3.2).
 * 옛 레코드(`stoppedAt` 없음)는 줄이 없다.
 */
export function staleDays(job: JobDto, now: number = Date.now()): number | null {
  if (job.status !== 'paused' && job.status !== 'interrupted' && job.status !== 'failed') return null;
  if (job.stoppedAt == null || !(job.partialBytes && job.partialBytes > 0)) return null;
  const days = Math.floor((now / 1000 - job.stoppedAt) / 86400);
  return days >= STALE_DAYS ? days : null;
}

/** 단절에서 풀렸을 때 회복 줄을 보일 만큼 오래 기다렸는가(`RECOVERY_SILENT_MS` 안에 풀리면 조용히 넘어간다) */
export function shouldNoticeRecovery(waitedMs: number): boolean {
  return waitedMs >= RECOVERY_SILENT_MS;
}

export interface BodyContext {
  now?: number;
  base?: SizeBase;
  /** 회복 줄을 보이는 동안인가(스토어가 `RECOVERY_NOTICE_MS` 동안 true로 준다) */
  recovered?: boolean;
}

/**
 * 본문 줄(해요체 한 문장) 글자. 연결 대기 → 회복 직후 → 멈춘 지 30일 → 그 밖의 정해진 줄 순서다.
 * 실패 작업의 본문은 오류 표가 맡으므로 여기서는 멈춘 지 30일 줄만 더한다(호출부가 오류 본문 아래에 둔다).
 */
export function bodyLine(job: JobDto, p: ProgressDto | null | undefined, ctx: BodyContext = {}): string | null {
  // 녹화 행은 같은 줄의 녹화 갈래다(DC-26 ②: 생방송은 처음부터 끝까지 '녹화')
  const live = job.playbackKind === 'live';
  if (isWaitingNetwork(job, p)) return t(live ? 'job.live.waitingNetwork.body' : 'job.waitingNetwork.body');
  // 녹화 중 '놓친 조각 N'(N ≥ 1, 상태 줄)의 풀이(UI 개편 DC-19 ⑦, C-19-1). 연결 대기 다음·회복 직후 앞(DC-56). 상태 줄 조각과 같은 조건이다
  if (liveGapsShown(job, p)) return t('job.live.gaps.help');
  if (job.status === 'running' && ctx.recovered) return t(live ? 'job.live.recovered.body' : 'job.recovered.body');
  const days = staleDays(job, ctx.now);
  if (days != null) {
    return t('job.stale.body', {
      days: formatCount(days),
      size: formatFileSize(job.partialBytes ?? 0, ctx.base ?? 1000),
    });
  }
  if (job.status === 'failed') return null;
  // 끊긴 생방송: 녹화한 부분이 있으면 이어 붙일 수 없어 [녹화 마치기]로 녹화한 부분까지 저장한다(ADR-0025, DC-26 ④).
  // 녹화한 부분이 없으면 그 사실과 [다시 녹화]가 새 녹화를 시작한다는 것을 한 줄로 말한다(DC-26 ⑤, DF-X10)
  if (job.playbackKind === 'live' && (job.status === 'paused' || job.status === 'interrupted')) {
    return t((job.partialBytes ?? 0) > 0 ? 'job.live.partial.body' : 'job.live.interrupted.body');
  }
  const key = bodyKey(job);
  return key ? t(key) : null;
}

// ───────────────────────── 버튼 ─────────────────────────

/** 목록 항목의 동작 하나 */
export type JobAction =
  | 'pause'
  | 'stop'
  /**
   * 녹화한 부분이 남은 멈춘 생방송(끊김·일시정지·실패 + kept)을 녹화한 만큼 마무리한다(UI 개편 DC-26 ④). 라벨은 받는 중 녹화의
   * [녹화 마치기]와 같고 명령은 마무리 경로 `resume`(코어가 조회 없이 녹화한 만큼 마무리)다. 잃는 것이 없어 D8 없이 바로 한다
   */
  | 'finishRecording'
  | 'resume'
  | 'retry'
  | 'restartFresh'
  | 'cancel'
  | 'openFile'
  | 'openFolder'
  | 'remove'
  | 'copyUrl'
  | 'copyReport'
  | 'reresolve'
  /** 예약 대기를 지금 시작한다(예약 시각을 지우고 곧바로 줄에, f7 DC-F7.4) */
  | 'startNow'
  /** 재시작으로 끝난 녹화: 그 주소를 다시 불러와 새로 녹화한다(동작은 reresolve와 같다) */
  | 'recordAgain'
  | 'overwrite'
  | 'openCookieSettings'
  | 'reenterCookies'
  | 'enableCookies'
  /** 설정 폴더를 연다(settings 실패의 해결 동작, DC-55 (1)) */
  | 'openConfigFolder'
  /** 제목 전체를 행 아래에 펼친다(화면 안의 일이라 셸 command가 없다) */
  | 'showTitle'
  /** 실패 오류의 L1 "자세히"를 행 아래에 펼친다(화면 안의 일이라 셸 command가 없다) */
  | 'showDetail';

/** 행을 목록에서 내보내는 동작(나가기 자리, UI 개편 DC-52 ③): [취소] 또는 [목록에서 지우기] */
export type JobExit = 'cancel' | 'remove';

export interface JobButtons {
  /**
   * 동작 줄의 글자 단추(0~3개), 왼쪽부터 화면 순서: 조건 동작(맨 왼쪽, 재시작으로 끝난 녹화의 [다시 녹화]) → 그 상태의 고정 동작.
   * 첫째가 Enter 기본 동작이다(`enterAction`)
   */
  primary: JobAction[];
  /** 나가기 자리(오른쪽 끝 [⋯] 바로 왼쪽, ≤ 1). 라벨·확인은 `cancelLabel`·`removeRoute` */
  exit: JobExit | null;
  /** [⋯] 메뉴, 화면 순서: 보기 → 복사 → (구분선) → 지우는 동작(`MENU_DESTRUCTIVE`). 행 단추에 이미 있는 동작은 없다 */
  menu: JobAction[];
}

/** 다시 줄 세우는 동작: 셸이 받을 때까지 그 단추가 막힌다(DF-X16) */
export const REQUEUE_ACTIONS: readonly JobAction[] = ['resume', 'finishRecording', 'retry', 'restartFresh', 'overwrite'];

/** 메뉴의 지우는 동작 집합(DC-52 ⑤): 구분선 하나 뒤에만 온다 */
export const MENU_DESTRUCTIVE: readonly JobAction[] = ['restartFresh', 'remove'];

/** 메뉴 순서(DC-52 ⑤): 보기 → 복사 → 지우는 동작 */
const MENU_ORDER: readonly JobAction[] = ['showTitle', 'showDetail', 'copyUrl', 'copyReport', 'restartFresh', 'remove'];

/**
 * 행 단추·메뉴 항목의 톤(DC-52 ⑦, 개정 4 DC-14.3). [처음부터 다시 받기]만 danger다: 확인 없이 곧바로 받은 부분을 지운다.
 * [취소]·[목록에서 지우기]는 neutral이다(받은 부분이 있으면 D2를 열고 빨강은 D2 실행 단추 한 곳)
 */
export function jobActionTone(a: JobAction): 'neutral' | 'danger' {
  return a === 'restartFresh' ? 'danger' : 'neutral';
}

const FROM_ERROR: Partial<Record<ActionId, JobAction>> = {
  retry: 'retry',
  resume: 'resume',
  finishRecording: 'finishRecording',
  restartFresh: 'restartFresh',
  remove: 'remove',
  openCookieSettings: 'openCookieSettings',
  reenterCookies: 'reenterCookies',
  enableCookies: 'enableCookies',
  reresolve: 'reresolve',
  recordAgain: 'recordAgain',
  copyReport: 'copyReport',
  openFolder: 'openFolder',
  // login은 잇지 않는다: 작업 행은 로그인한 동안에만 보여 그 단추가 할 일이 없고, 오류 표도 place job에 주지 않는다(검증 v3 ux-1, 개정 30 ①)
  openConfigFolder: 'openConfigFolder',
};

/** 실패 항목의 오류 줄과 버튼(§9 D 열) */
export function failedCopy(
  job: JobDto,
  cookiesEnabled: boolean,
  delegatedCount = 0,
  naverCookiesSaved = false,
  cookiesAtFailure?: boolean,
) {
  if (!job.error) return null;
  return errorCopy(job.error, {
    place: 'job',
    partialBytes: job.partialBytes,
    cookiesEnabled,
    naverCookiesSaved,
    cookiesAtFailure,
    delegatedCount,
    keptRecording: keepsRecording(job),
  });
}

/** 받다 만 녹화가 남은 생방송 작업. 셸은 영상 조각이 있을 때만 `partialBytes`를 준다(init만이면 `null`, core.md 61 M3) */
function keepsRecording(job: JobDto): boolean {
  return job.playbackKind === 'live' && (job.partialBytes ?? 0) > 0;
}

/**
 * 상태별 버튼(patterns.md §3.2 표가 app.md §8.5보다 우선한다, 자리·개수·순서는 UI 개편 DC-52).
 * - 받는 중: [일시정지][취소] / 준비 중: [취소] / 마무리 중·멈추는 중: 없음. 생방송은 [녹화 마치기][취소](R69-2: [취소]보다 앞, ⋯ 밖)
 * - 대기: [취소] / 일시정지·중단: [이어서 다운로드][취소](생방송은 녹화한 부분이 남았으면 [녹화 마치기][취소], 없으면 [다시 녹화][취소], DC-26 ④)
 * - 실패: 오류 표(§9)의 동작 + 나가기 자리 [목록에서 지우기](모든 실패 행, ⑧) / 완료: [파일 열기][폴더에서 보기](파일이 없으면 [폴더에서 보기]),
 *   재시작으로 끝난 녹화는 맨 왼쪽에 [다시 녹화](조건 동작, ④) / 건너뜀: [파일 열기][덮어쓰고 받기…]
 * 메뉴(보기 → 복사 → 구분선 → 지우는 동작): 제목 전체 보기(제목이 실제로 잘렸을 때만, DC-56 R56-2), 자세히(실패, detail이 있을 때),
 * 주소 복사(늘), 문제 보고용 정보 복사(실패), 처음부터 다시 받기(`.part`가 있을 때, 받다 만 녹화는 빼고. 또 파일 없음 완료 행,
 * 생방송 제외 — DC-55 (4)), 목록에서 지우기(끝난 항목, 실패는 단추라 빠진다). 행 단추에 이미 있는 동작은 메뉴에 다시 넣지 않는다.
 */
export function jobButtons(
  job: JobDto,
  p: ProgressDto | null | undefined,
  cookiesEnabled = false,
  block: JobBlock | null = null,
  naverCookiesSaved = false,
  cookiesAtFailure?: boolean,
  titleTruncated = false,
): JobButtons {
  let primary: JobAction[] = [];
  let exit: JobExit | null = null;
  let failDetail: string | null = null;
  let freshMissing = false;
  // 받다 만 녹화는 다시 받을 수 없다: [처음부터 다시 받기]로 확인 없이 지우지 않는다(core.md 61). 지우려면 [취소]·[목록에서 지우기]다
  const kept = keepsRecording(job);
  switch (job.status) {
    case 'queued':
      // 예약 대기: [지금 다운로드](C-f7-9)가 고정 동작이다(DC-F7.4)
      if (job.scheduledAt != null) primary = ['startNow'];
      exit = 'cancel';
      break;
    case 'running': {
      const phase = p?.phase ?? 'resolving';
      if (phase === 'finalizing') break;
      exit = 'cancel';
      if (phase === 'downloading' || phase === 'reresolving' || phase === 'waitingNetwork') {
        // 생방송은 일시정지가 없다: 받은 만큼 마무리하는 [녹화 마치기]다(ADR-0025)
        primary = [job.playbackKind === 'live' ? 'stop' : 'pause'];
      }
      break;
    }
    case 'pausing':
      break;
    case 'paused':
    case 'interrupted':
      // 영상 조각이 없는 생방송은 이어받을 녹화가 없다: [이어받기]는 지금 켜진(다른) 방송을 옛 제목·시각의 파일로
      // 녹화한다(셸 자동 이어받기가 같은 이유로 뺀다, manager `auto_resume_video`). 새 녹화는 [다시 녹화]로 카드를 거친다(ADR-0031)
      // 녹화한 부분이 남은 생방송은 [이어서 다운로드]가 아니라 [녹화 마치기](DC-26 ④): 이어 붙일 수 없고 녹화한 만큼 저장한다
      primary = job.playbackKind === 'live' ? [kept ? 'finishRecording' : 'recordAgain'] : ['resume'];
      exit = 'cancel';
      break;
    case 'failed': {
      const c = failedCopy(job, cookiesEnabled, 0, naverCookiesSaved, cookiesAtFailure);
      failDetail = c?.detail ?? null;
      // 오류 표가 준 `remove`는 나가기 자리에만 둔다(고정 동작 자리 0, ③). 실패 행은 늘 [목록에서 지우기]가 단추다(⑧)
      primary = (c?.actions ?? ['retry'])
        .map((a) => FROM_ERROR[a])
        .filter((a): a is JobAction => !!a && a !== 'remove');
      // 마치지 않은 녹화는 [처음부터 다시 다운로드]로 지우지 않는다(core.md 61). 녹화한 부분 저장은 어떤 오류든 [녹화 마치기]다(DC-26 ④,
      // 명령 resume): 코어는 녹화를 남기고 다음 실행이 조회 없이 녹화한 만큼 마무리한다. 오류가 고른 다른 동작은 그 뒤에 둔다
      if (kept) {
        primary = ['finishRecording', ...primary.filter((a) => a !== 'restartFresh' && a !== 'resume' && a !== 'finishRecording')];
      }
      exit = 'remove';
      break;
    }
    case 'completed':
      primary = job.missing ? ['openFolder'] : ['openFile', 'openFolder'];
      // 파일 없음(UI 개편 DC-55 (4)): 폴더까지 없으면 [폴더에서 보기]도 실패한다. 처음부터 다시 받는 길을 메뉴에 둔다.
      // 셸은 최종 파일이 없는 완료 작업만 처음부터 다시 줄 세운다(생방송은 지난 방송을 다시 받을 수 없어 뺀다)
      if (job.missing && job.playbackKind !== 'live') freshMissing = true;
      // 스트림이 다시 시작되어 끝난 녹화: 같은 채널을 새로 녹화하는 길(카드의 [받기]를 거친다, R12). 조건 동작이라 맨 왼쪽(DC-52 ④)
      if (job.liveEnd?.reason === 'restarted') primary.unshift('recordAgain');
      break;
    case 'skipped':
      primary = ['openFile', 'overwrite'];
      break;
  }
  const menu = new Set<JobAction>(['copyUrl']);
  if (titleTruncated) menu.add('showTitle');
  const stopped = job.status === 'paused' || job.status === 'interrupted' || job.status === 'failed';
  if ((stopped && (job.partialBytes ?? 0) > 0 && !kept) || freshMissing) menu.add('restartFresh');
  if (job.status === 'failed' && failDetail != null) menu.add('showDetail');
  if (job.status === 'failed') menu.add('copyReport');
  if (job.status === 'completed' || job.status === 'skipped') menu.add('remove');
  const open = (a: JobAction) => !block || !RESUMING.includes(a);
  primary = primary.filter(open);
  return {
    primary,
    exit,
    menu: MENU_ORDER.filter((a) => menu.has(a) && open(a) && !primary.includes(a) && a !== exit),
  };
}

/**
 * 동작 줄의 두 갈래(DC-52 ③·④, T52.5): 조건 동작(맨 왼쪽, 재시작으로 끝난 녹화의 [다시 녹화])과 그 상태의 고정 동작.
 * 실패 행의 고정 동작은 오류 표가 고른 동작 전부다(T52.1 상태 × 오류 코드). 화면 순서는 `lead` → `fixed`로 `primary`와 같다.
 * `JobItem`은 `lead`만 앞 묶음에 두고 `fixed`는 나가기·[⋯]와 함께 끝 묶음에 둔다: 줄을 바꿔도 고정 동작이 한 덩어리로
 * 같은 자리에 남는다(app.md 구현 중 변경 180)
 */
export function actionGroups(job: JobDto, b: Pick<JobButtons, 'primary'>): { lead: JobAction[]; fixed: JobAction[] } {
  const n = job.status === 'completed' && b.primary[0] === 'recordAgain' ? 1 : 0;
  return { lead: b.primary.slice(0, n), fixed: b.primary.slice(n) };
}

// ───────────────────────── 막힌 작업(A5) ─────────────────────────

/** 이어받기 계열 동작: 막힌 작업에서는 셸이 거부하므로 버튼을 보이지 않는다 */
const RESUMING: readonly JobAction[] = ['resume', 'finishRecording', 'retry', 'restartFresh', 'overwrite'];

export type JobBlock = 'otherChannel';

const REQUEUEABLE: readonly JobStatus[] = ['paused', 'interrupted', 'failed', 'skipped'];

/**
 * 이어받기를 셸이 거부할 멈춘 작업(worker.md §11.5 "채널이 바뀜"). 로그인을 쓰지 않거나(`disabled`) 로그인 전이거나
 * 내 채널을 모르면 `null`이다(비교 대상이 없으면 막지 않는다). 기록의 채널 ID는 안내용이다: 셸은 이어받을 때 작업의
 * 영상을 다시 판정하고 통과한 채널로 기록을 고친다(worker.md 86). 그래서 채널 ID가 없는 옛 작업도 막지 않고 셸에 맡긴다.
 */
export function jobBlock(job: JobDto, me: AuthStatusDto | null): JobBlock | null {
  if (!me || me.state !== 'signedIn' || !me.channelId) return null;
  // 관리자는 다른 채널의 작업도 이어받는다(worker.md 102)
  if (me.isAdmin) return null;
  if (!REQUEUEABLE.includes(job.status) || job.channelId == null) return null;
  // 맡은 채널의 영상·클립은 이어받는다(생방송은 v1에서 맡은 채널로 받지 않는다, delegation.md §9.1)
  const ch = job.channelId.toLowerCase();
  if (job.kind !== 'live' && me.delegatedChannels.some((d) => d.channelId.toLowerCase() === ch)) return null;
  return job.channelId.toLowerCase() === me.channelId.trim().toLowerCase() ? null : 'otherChannel';
}

/**
 * B1이 이어서 다운로드할 interrupted 작업 id(오름차순). 막힌 작업은 뺀다. 생방송은 모두 뺀다(UI 개편 DC-26 ④): 녹화한 부분이 남은
 * 녹화는 행의 [녹화 마치기]로, 없는 녹화는 [다시 녹화]로 다룬다. 불변식 = 셸 `auto_resume_video` 집합 − 생방송(T26.4,
 * 셸 자동 마무리는 그대로라 설정 `settings.autoResume.help`가 녹화 범위를 말한다)
 */
export function resumableInterrupted(jobs: Iterable<JobDto>, me: AuthStatusDto | null): JobId[] {
  return [...jobs]
    .filter((j) => j.status === 'interrupted' && jobBlock(j, me) === null && j.playbackKind !== 'live')
    .map((j) => j.id)
    .sort((a, b) => a - b);
}

export function blockCopyKey(_b: JobBlock): CopyKey {
  return 'job.otherChannel.body';
}

/** 폴더 보기(`openFolder`)는 OS마다 글자가 다르다(D39). 그 한 가지만 `actionLabel`이 OS로 고른다 */
const ACTION_LABEL: Record<Exclude<JobAction, 'openFolder'>, CopyKey> = {
  pause: 'action.pause',
  stop: 'action.stopRecording',
  finishRecording: 'action.stopRecording',
  resume: 'action.resume',
  retry: 'action.retry',
  restartFresh: 'action.restartFresh',
  cancel: 'common.cancel',
  openFile: 'action.openFile',
  remove: 'action.remove',
  copyUrl: 'action.copyUrl',
  copyReport: 'action.copyReport',
  reresolve: 'action.reresolve',
  startNow: 'action.startNow',
  recordAgain: 'action.recordAgain',
  overwrite: 'action.overwriteAndDownload',
  openCookieSettings: 'action.openCookieSettings',
  reenterCookies: 'action.reenterCookies',
  enableCookies: 'action.enableCookies',
  showTitle: 'action.showTitle',
  showDetail: 'common.details',
  openConfigFolder: 'common.openConfigFolder',
};

export function jobActionLabel(a: JobAction, os: Os): string {
  return a === 'openFolder' ? actionLabel('openFolder', os) : t(ACTION_LABEL[a]);
}


// ───────────────────────── 취소·지우기 확인(D2·지연 삭제) ─────────────────────────

/**
 * 지우면 받은 부분(`.part`)이 함께 사라지는가 = 비가역이라 D2로 묻는다(patterns.md §4, 크기와 무관하다).
 * 받은 바이트가 0이면(새로 줄 선 대기·준비 중·막 멈춤) 잃을 것이 없다. 다시 줄 선 대기 작업은 받은 `.part`를 들고 있고
 * 셸 `remove`가 그것도 지우므로 상태와 무관하게 묻는다(검증 v4 ux-1, patterns.md §4 "`.part` 있음 → D2"). 실패 항목의 "목록에서 지우기"도
 * `.part`를 지우므로 같은 규칙이고(구현 중 변경 45), 받은 `.part`가 남은 건너뜀도 같다(구현 중 변경 53).
 */
export function needsCancelConfirm(job: JobDto, p: ProgressDto | null | undefined): boolean {
  return receivedBytes(job, p) > 0;
}

/**
 * 녹화 마치기(생방송 `stop`)를 대화상자 D8(patterns.md §5.2)로 묻는가. 받은 만큼 저장하고 끝내며 이어 붙일 수 없다(ADR-0025).
 * 받은 영상이 없으면 잃을 것이 없어 바로 마친다(D2의 0바이트 규칙과 같은 기준, 결과는 NothingRecorded 실패 + [다시 시도]).
 */
export function needsStopConfirm(job: JobDto, p: ProgressDto | null | undefined): boolean {
  // 받는 중이면 녹화 길이로 본다: 코어는 영상 조각 없이 구멍만 셌을 때도 init 길이를 bytes로 알린다(core live.rs `report`).
  // 녹화 길이는 영상 조각을 쓸 때만 는다. 그 경우 결과는 NothingRecorded라 저장할 것이 없다
  return receivedBytes(job, p) > 0 && (p?.liveRecordedSecs == null || p.liveRecordedSecs > 0);
}

/**
 * 취소 버튼: 라벨은 늘 [취소]이고 늘 neutral이다(DC-14 14.3 개정 4). 받은 부분이 있으면 D2를 열고 빨강은 D2 실행 단추 한 곳,
 * 받은 부분이 없으면 잃을 것이 없다. 확인 여부는 `needsCancelConfirm`·`removeRoute`가 정한다
 */
export function cancelLabel(_job: JobDto, _p: ProgressDto | null | undefined): { label: string; tone: 'neutral' } {
  return { label: t('common.cancel'), tone: 'neutral' };
}

export type RemoveRoute = 'confirm' | 'defer' | 'now';

/**
 * 취소·지우기가 갈 길. `.part`가 있으면 D2(`confirm`), 끝난 항목(완료·건너뜀·실패)은 숨기고 되돌리기 토스트를 준 뒤
 * 닫힐 때 지우는 지연 삭제(`defer`), 그 밖(받은 부분 없는 대기·준비 중)은 바로(`now`).
 */
export function removeRoute(job: JobDto, p: ProgressDto | null | undefined): RemoveRoute {
  if (needsCancelConfirm(job, p)) return 'confirm';
  return job.status === 'completed' || job.status === 'skipped' || job.status === 'failed' ? 'defer' : 'now';
}

/** [완료 항목 지우기]가 지울 수 있는 작업: 완료와 받은 `.part`가 없는 건너뜀(남은 `.part`는 셸도 남긴다, manager `Job::clearable`) */
export function isClearable(job: JobDto): boolean {
  return job.status === 'completed' || (job.status === 'skipped' && job.partialBytes == null);
}

/** 저장된 파일 이름(경로의 마지막 조각). Windows·POSIX 구분자 모두 */
export function outputFileName(output: string): string {
  return output.split(/[\\/]/).pop() ?? output;
}

// ───────────────────────── 키보드 ─────────────────────────

/** Space: 일시정지·이어받기(§10 단축키). 없으면 `null` */
export function spaceAction(b: Pick<JobButtons, 'primary'>): JobAction | null {
  if (b.primary.includes('pause')) return 'pause';
  if (b.primary.includes('resume')) return 'resume';
  return null;
}

/** Enter: 완료 항목은 파일 열기, 그 밖은 기본 버튼의 첫째 */
export function enterAction(job: JobDto, b: JobButtons): JobAction | null {
  if (job.status === 'completed' && b.primary.includes('openFile')) return 'openFile';
  // 녹화 마치기는 실수로 눌러 되돌릴 수 없는 일이라 Enter로는 하지 않는다
  if (b.primary[0] === 'stop') return null;
  return b.primary[0] ?? null;
}

/** Delete: 끝난 항목은 지우기, 진행 항목은 취소(D2 규칙을 거친다) */
export function deleteAction(job: JobDto, b: JobButtons): JobAction | null {
  if (b.exit) return b.exit;
  if (job.status === 'completed' || job.status === 'skipped' || job.status === 'failed') return 'remove';
  return null;
}

// ───────────────────────── 읽어 주기 ─────────────────────────

/** 낭독 틱 문턱(patterns.md P-9 "25% 문턱"). 업데이트 배너(`AppBanners.svelte`)와 같은 값이다 */
export const SPOKEN_PERCENT_STEP = 25;

/**
 * 25% 틱의 **문턱**(25% 단위로 내림). 언제 읽을지만 정하고, 읽는 숫자는 화면 값이다(UI 개편 DC-57: 내린 숫자를 어디서도 읽지 않는다).
 * 모르거나 25 미만이면 `null`. 표시 퍼센트가 99에서 멈추므로(P-6) 최대 75다.
 */
export function spokenPercent(value: number | null | undefined): number | null {
  if (value == null) return null;
  const step = Math.floor(value / SPOKEN_PERCENT_STEP) * SPOKEN_PERCENT_STEP;
  return step >= SPOKEN_PERCENT_STEP ? step : null;
}

/**
 * 작업 하나를 읽는 문장: `‘제목’: 상태` 또는 `‘제목’: 상태, N퍼센트`(content.md §10). 행 접근 이름은 퍼센트 없이(`null`) 부르고,
 * 25% 틱만 퍼센트를 준다. 그 숫자는 화면 `.job-pct` 정수다(DC-57)
 */
export function jobSpeech(title: string, status: string, percent: number | null): string {
  return percent == null ? t('a11y.jobStatus', { title, status }) : t('a11y.jobProgress', { title, status, percent });
}

/**
 * 상태 전이 때 LiveAnnouncer가 읽을 문장. 진행률 틱(스토어가 25% 단위로 따로 읽는다)과 완료(토스트는 토스트 store가 LiveAnnouncer로 읽는다, ADR-0033)는 여기서 읽지 않는다.
 */
export function transitionAnnouncement(prev: JobDto | undefined, next: JobDto): string | null {
  if (prev && prev.status === next.status) return null;
  switch (next.status) {
    // 실패는 오류 제목이 상태 낱말이다. 오류 정보가 없으면 OS 알림과 같은 문장을 쓴다
    case 'failed':
    case 'paused':
    case 'interrupted':
    case 'skipped':
    case 'running':
      return t('a11y.jobStatus', {
        title: next.title,
        status: statusWord(next, next.progress) || t('notify.failed'),
      });
    default:
      return null;
  }
}
