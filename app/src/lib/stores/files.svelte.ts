// 내 파일의 거르기와 파일 창(계약 20 마-1, 레인 F). 지금은 자리만 있다.
import type { FileSort } from '../library/group';

export type FileKind = 'all' | 'video' | 'clip' | 'recording';

/** 파일 창이 보이는 기록들 */
export interface FileDialogTarget {
  ids: number[];
  opener: HTMLElement | null;
  /** 연 단추가 없어졌을 때 초점이 갈 곳 */
  returnTo: (() => HTMLElement | null) | null;
}

export class FilesStore {
  query = $state('');
  /** 고른 채널의 열쇠. null이면 모든 채널 */
  channel: string | null = $state(null);
  kind: FileKind = $state('all');
  sort: FileSort = $state('finished');
  dialog: FileDialogTarget | null = $state.raw(null);
  scanning = $state(false);

  /** 그 기록들의 파일 창을 연다 */
  openFile(_ids: number[], _opts: { opener?: HTMLElement; returnTo?: () => HTMLElement | null } = {}): void {}

  /** 홈의 [내 파일에서 찾기]: 거르기를 풀고 찾는 말을 넣어 내 파일로 간다 */
  showSearch(_query: string): void {}

  /** 폴더에서 예전 파일 찾기 */
  async scan(): Promise<void> {}
}

export const files = new FilesStore();
