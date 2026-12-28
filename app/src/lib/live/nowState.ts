// 지금 방송 줄의 상태(계약 40 마, 레인 L). 순수 함수. 지금은 자리만 있다.
import type { ChannelLiveDto, JobDto, ProgressDto } from '../bindings';

/** 함께 녹화할 수 있는 수. crates/shell/src/manager.rs의 값과 같다 */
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

/** `jobs`는 모든 채널의 생방송 작업이다(자리를 세야 한다) */
export function liveNowState(
  _status: LiveStatusView,
  _jobs: readonly { job: JobDto; progress: ProgressDto | null }[],
  _own: { channelId: string; own: boolean; sendsLogin: boolean },
): LiveNowState {
  return { kind: 'checking' };
}
