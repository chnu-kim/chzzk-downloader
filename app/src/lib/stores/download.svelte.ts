// 다운로드 창의 상태(계약 10 §5.2, 레인 D). 지금은 자리만 있다: 열어도 창이 뜨지 않는다.
import type { AppError, ContentRef, ResolvedDto } from '../bindings';

export type DownloadMode = 'whole' | 'range';
export type DownloadPhase = 'closed' | 'loading' | 'ready' | 'error';

export class DownloadStore {
  target: { key: string; ref: ContentRef; opener: HTMLElement | null } | null = $state.raw(null);
  mode: DownloadMode = $state('whole');
  phase: DownloadPhase = $state('closed');
  view: ResolvedDto | null = $state.raw(null);
  error: AppError | null = $state.raw(null);
  /** 고른 구간(초). [영상 전체]이거나 아직 정하지 않았으면 null */
  selection: { start: number; end: number } | null = $state.raw(null);
  /** 창을 연 뒤 목록에 넣은 수 */
  enqueuedCount = $state(0);
  /** 마지막으로 창을 닫은 까닭. 열 때 null */
  lastClose: 'cancel' | 'enqueue' | null = $state(null);

  /** 카드를 눌렀다: 창을 바로 열고 화질을 불러온다 */
  openCard(_ref: ContentRef, _opener: HTMLElement): void {}

  /** 주소 칸에서 불러온 영상으로 연다 */
  openResolved(_view: ResolvedDto): void {}

  /** `quiet`: 초점을 옮기지 않는다(잠기거나 화면이 바뀌어 닫힐 때) */
  close(_opts: { quiet?: boolean } = {}): void {}

  setMode(_mode: DownloadMode): void {}
}

export const download = new DownloadStore();
