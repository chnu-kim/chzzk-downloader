// 생방송 탭(계약 40 마, 레인 L). 지금은 자리만 있다.
import type { AppError } from '../bindings';
import type { LiveNowState } from '../live/nowState';
import type { RecordedCard } from '../live/recorded';

export class LiveStore {
  now: LiveNowState = $derived({ kind: 'checking' });
  /** 이 채널의 녹화 카드 전부 */
  recordings: RecordedCard[] = $derived([]);
  /** 찾는 말에 맞는 카드 */
  shown: RecordedCard[] = $derived([]);
  count: number = $derived(this.recordings.length);
  /** [녹화]를 누르고 답을 기다리는 중 */
  starting = $state(false);
  startError: AppError | null = $state.raw(null);
  /** 기다리던 녹화가 방송이 꺼져 있어 시작하지 못했다 */
  missed: boolean = $derived(false);
  /** 테두리를 두를 카드의 열쇠 */
  highlighted: string | null = $state(null);

  /** 지금 방송을 녹화한다 */
  async record(): Promise<void> {}

  /** 그 영상과 같은 방송을 녹화한 카드로 간다 */
  reveal(_videoNo: number): void {}
}

export const live = new LiveStore();
