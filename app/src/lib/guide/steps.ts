// 둘러보기의 단계(계약 50 §2.3·§5.3, 레인 G). 화면이 실제로 어떤지 보고 정한다. DOM을 읽지 않는다. 지금은 자리만 있다.
import type { DownloadMode } from '../stores/download.svelte';

export type GuideStep = 'video' | 'range' | 'handle' | 'account' | 'done';

export interface GuideInput {
  step: GuideStep;
  /** 이번 둘러보기에 있는 단계(채널이 하나면 `account`가 없다) */
  steps: readonly GuideStep[];
  windowOpen: boolean;
  lastClose: 'cancel' | 'enqueue' | null;
  enqueuedCount: number;
  mode: DownloadMode;
  selection: { start: number; end: number } | null;
  menuOpen: boolean;
}

/** `hidden`: 말풍선을 잠깐 숨긴다 */
export function nextStep(state: GuideInput): { step: GuideStep; hidden: boolean } {
  return { step: state.step, hidden: false };
}
