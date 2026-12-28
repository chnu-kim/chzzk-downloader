// 지금 방송 줄의 상태(ADR-0810). DOM·스토어를 읽지 않는다.
import type { ChannelLiveDto, JobDto, ProgressDto } from '../bindings';

/** 함께 녹화할 수 있는 수. crates/shell/src/manager.rs의 값과 같다(시험이 견준다) */
export const MAX_LIVE = 3;

export type LiveNowState =
  | { kind: 'editor' }
  | { kind: 'checking' }
  | { kind: 'error' }
  | { kind: 'off' }
  | { kind: 'on' | 'adult'; live: ChannelLiveDto }
  | { kind: 'full'; live: ChannelLiveDto; busy: number }
  | { kind: 'starting' | 'rec' | 'net' | 'stopping' | 'wait'; job: JobDto };

/** `checked`는 작업 목록까지 읽었을 때만 참 */
export interface LiveStatusView {
  live: ChannelLiveDto | null;
  checked: boolean;
  failed: boolean;
}

/** 이 채널의 방송을 녹화하는 작업인가 */
export function isRecordingOf(job: JobDto, channelId: string): boolean {
  if (job.playbackKind !== 'live') return false;
  return (job.channelId ?? (job.content.kind === 'live' ? job.content.channelId : null)) === channelId;
}

/**
 * 끊긴 녹화를 마무리하는(또는 마무리를 기다리는) 실행인가. 새 녹화는 첫 조각을 받을 때 시작 시각이 적히고 그 뒤 진행에는 늘
 * 녹화 길이가 있다. 연결 대기는 방송을 받는 실행에만 있다.
 */
export function isFinishing(job: JobDto, progress: ProgressDto | null = job.progress): boolean {
  const partial = (job.partialBytes ?? 0) > 0;
  if (job.status === 'queued') return partial;
  if (job.status !== 'running' && job.status !== 'pausing') return false;
  if (job.recordingStartedAt === null && !partial) return false;
  return ![job.progress, progress].some((p) => p && (p.liveRecordedSecs !== null || p.phase === 'waitingNetwork'));
}

const ORDER: Partial<Record<JobDto['status'], number>> = { running: 0, pausing: 1, queued: 2 };

/** `jobs`는 모든 채널의 생방송 작업이다(자리를 세야 한다) */
export function liveNowState(
  status: LiveStatusView,
  jobs: readonly { job: JobDto; progress: ProgressDto | null }[],
  own: { channelId: string; own: boolean; sendsLogin: boolean },
): LiveNowState {
  if (!own.own) return { kind: 'editor' };
  // 녹화가 조회보다 먼저다: 조회가 실패했거나 방송이 끝났다고 와도 녹화 중이면 녹화 중이다
  const mine = jobs
    .filter((e) => isRecordingOf(e.job, own.channelId) && ORDER[e.job.status] !== undefined && !isFinishing(e.job, e.progress))
    .sort((a, b) => ORDER[a.job.status]! - ORDER[b.job.status]! || b.job.createdAt - a.job.createdAt || b.job.id - a.job.id)[0];
  const busy = jobs.filter(({ job }) => job.playbackKind === 'live' && (job.status === 'running' || job.status === 'pausing')).length;
  if (mine) return { kind: recordingKind(mine.job, mine.progress, busy >= MAX_LIVE), job: mine.job };
  if (status.failed) return { kind: 'error' };
  if (!status.checked) return { kind: 'checking' };
  const { live } = status;
  if (!live) return { kind: 'off' };
  if (live.adult && !own.sendsLogin) return { kind: 'adult', live };
  return busy >= MAX_LIVE ? { kind: 'full', live, busy } : { kind: 'on', live };
}

function recordingKind(job: JobDto, progress: ProgressDto | null, full: boolean): 'starting' | 'rec' | 'net' | 'stopping' | 'wait' {
  // 자리가 있으면 셸이 곧바로 시작한다: 앞의 녹화를 기다린다고 적지 않는다
  if (job.status === 'queued') return full ? 'wait' : 'starting';
  if (job.status === 'pausing' || progress?.phase === 'finalizing') return 'stopping';
  if (progress?.phase === 'waitingNetwork') return 'net';
  return !progress || progress.phase === 'resolving' ? 'starting' : 'rec';
}

/** 차례를 기다리던 녹화가 방송이 끝나 시작하지 못했고, 그 뒤로 이 채널의 새 녹화가 없다 */
export function missedRecording(jobs: readonly JobDto[], channelId: string): boolean {
  const last = jobs.filter((j) => isRecordingOf(j, channelId)).sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)[0];
  return !!last && last.status === 'failed' && last.error?.code === 'notLive' && !last.partialBytes && last.recordingStartedAt === null;
}
