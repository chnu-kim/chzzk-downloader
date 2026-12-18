// `subscribe_jobs` Channel 이벤트를 목록 상태에 반영하는 순수 함수(§10 `stores/jobs.apply.ts`).
// 상태 판단은 Rust가 한다. 여기서는 받은 레코드를 그대로 갈아 끼울 뿐이다.
import type { JobDto, JobEvent, JobId, ProgressDto } from '../bindings';
import { displayPercent, FINALIZING_PERCENT, nextShown, remainingAmount, type Calib } from '../jobs';

export interface JobsState {
  jobs: ReadonlyMap<JobId, JobDto>;
  /** 마지막 진행률. `status` 레코드의 `progress`와 `progress` 이벤트 중 나중 것 */
  progress: ReadonlyMap<JobId, ProgressDto>;
  /**
   * 작업마다 지금까지 보인 가장 큰 퍼센트(0~99). 코어 값이 줄어도(재조회·총량 재추정) 표시는 뒤로 가지 않는다(P-4).
   * 받은 부분 없이 대기가 되면(처음 줄 섬·처음부터 다시 받기·덮어쓰고 받기)·완료·건너뜀이 되면 비운다. 이어받기(받은 부분 있음)는 남긴다. 100%는 완료 행에서만 보인다(P-6).
   */
  percent: ReadonlyMap<JobId, number>;
  /**
   * 남은 양 다시 맞춤 중인 작업의 보정 상태(UI 개편 DC-19 ⑥). 있으면 `percent`는 코어 값이 아니라 보정 값이고,
   * 상태 줄 크기 글은 받은 양 한 값만이다(총량 0). 바닥과 같은 때 비운다
   */
  calib: ReadonlyMap<JobId, Calib>;
}

export function emptyJobs(): JobsState {
  return { jobs: new Map(), progress: new Map(), percent: new Map(), calib: new Map() };
}

type Shown = Pick<JobsState, 'percent' | 'calib'>;

/** 이 작업의 표시 퍼센트(바닥·보정)를 갱신한 두 지도를 돌려준다. 바뀌지 않으면 같은 지도 */
function withPercent(cur: Shown, job: JobDto, progress: ProgressDto | null | undefined): Shown {
  const prev = cur.percent.get(job.id);
  const prevCalib = cur.calib.get(job.id);
  // 대기: 받은 부분(`.part`)을 이어 쓰는 이어받기는 바닥·보정을 남긴다. 받은 부분 0으로 다시 줄 선 것(처음부터 다시 받기·
  // 덮어쓰고 받기: 셸 `requeue(restart)`가 `partialBytes`를 비운다)만 지운다(UI 개편 DC-19 ①·⑥, M17 리뷰 D2)
  if (job.status === 'queued' && (job.partialBytes ?? 0) > 0) return { percent: cur.percent, calib: cur.calib };
  if (job.status === 'queued' || job.status === 'completed' || job.status === 'skipped') {
    if (prev === undefined && prevCalib === undefined) return { percent: cur.percent, calib: cur.calib };
    const percent = new Map(cur.percent);
    percent.delete(job.id);
    const calib = new Map(cur.calib);
    calib.delete(job.id);
    return { percent, calib };
  }
  const core = job.status === 'running' && progress?.phase === 'finalizing' ? FINALIZING_PERCENT : displayPercent(job, progress);
  const next = nextShown(prev, prevCalib, core, remainingAmount(job, progress));
  if (next.shown === prev && next.calib === prevCalib) return { percent: cur.percent, calib: cur.calib };
  const percent = next.shown === prev ? cur.percent : new Map(cur.percent).set(job.id, next.shown!);
  let calib = cur.calib;
  if (next.calib !== prevCalib) {
    const m = new Map(cur.calib);
    if (next.calib) m.set(job.id, next.calib);
    else m.delete(job.id);
    calib = m;
  }
  return { percent, calib };
}

/** `subscribe_jobs`·`list_jobs` 스냅샷으로 전부 바꾼다(웹뷰 새로고침·재구독). */
export function fromSnapshot(list: readonly JobDto[]): JobsState {
  const jobs = new Map<JobId, JobDto>();
  const progress = new Map<JobId, ProgressDto>();
  let shown: Shown = { percent: new Map(), calib: new Map() };
  for (const job of list) {
    jobs.set(job.id, job);
    if (job.progress) progress.set(job.id, job.progress);
    shown = withPercent(shown, job, job.progress);
  }
  return { jobs, progress, ...shown };
}

/**
 * 이벤트 하나를 반영한 새 상태. 바뀌지 않으면 같은 객체를 돌려준다.
 * - `added`·`status`: 레코드 전체를 바꾼다. 레코드의 `progress`가 없으면 진행률도 지운다. 퍼센트 바닥은 올리기만 한다.
 * - `progress`: 모르는 id(이미 지워졌거나 스냅샷 전)는 버린다.
 * - `removed`: 둘 다에서 지운다.
 * - `chat`: 그 작업의 `chat`만 바꾼다(모르는 id는 버린다).
 */
export function applyEvent(state: JobsState, event: JobEvent): JobsState {
  switch (event.type) {
    case 'added':
    case 'status': {
      const { job } = event;
      const jobs = new Map(state.jobs);
      jobs.set(job.id, job);
      const progress = new Map(state.progress);
      if (job.progress) progress.set(job.id, job.progress);
      else progress.delete(job.id);
      return { jobs, progress, ...withPercent(state, job, job.progress) };
    }
    case 'progress': {
      const job = state.jobs.get(event.id);
      if (!job) return state;
      const progress = new Map(state.progress);
      progress.set(event.id, event.progress);
      return { jobs: state.jobs, progress, ...withPercent(state, job, event.progress) };
    }
    case 'chat': {
      // 채팅 하위 상태만 갈아 끼운다(chat.md §4.2). 영상 상태·진행률·퍼센트 바닥은 그대로다.
      // 모르는 id(이미 지워졌거나 스냅샷 전)는 버린다
      const job = state.jobs.get(event.id);
      if (!job) return state;
      const jobs = new Map(state.jobs);
      jobs.set(event.id, { ...job, chat: event.chat });
      return { jobs, progress: state.progress, percent: state.percent, calib: state.calib };
    }
    case 'removed': {
      if (!state.jobs.has(event.id) && !state.progress.has(event.id)) return state;
      const jobs = new Map(state.jobs);
      jobs.delete(event.id);
      const progress = new Map(state.progress);
      progress.delete(event.id);
      const percent = new Map(state.percent);
      percent.delete(event.id);
      const calib = new Map(state.calib);
      calib.delete(event.id);
      return { jobs, progress, percent, calib };
    }
    default: {
      const never: never = event;
      void never;
      return state;
    }
  }
}
