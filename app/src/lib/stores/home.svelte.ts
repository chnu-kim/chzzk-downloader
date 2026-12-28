// 채널 홈의 탭·거르기·찾기·스크롤(계약 30 마-6, 레인 H). 지금은 자리만 있다.
// library·channels·jobs를 import할 수 있고 그 반대는 안 된다. ui도 import하지 않는다(순환).
import type { Card, Filter, HomeSort } from '../home/cards';

export type HomeTab = 'live' | 'videos' | 'clips';
/** ok: 새 목록, saved: 저장해 둔 목록, failed: 목록 없음 */
export type ListState = 'loading' | 'ok' | 'saved' | 'failed';

export class HomeStore {
  tab: HomeTab = $state('videos');
  filter: Filter = $state('all');
  sort: HomeSort = $state('published');
  query = $state('');
  /** 탭마다 따로 기억하는 스크롤 자리 */
  scroll: Record<HomeTab, number> = $state({ live: 0, videos: 0, clips: 0 });

  videoCards: Card[] = $derived([]);
  clipCards: Card[] = $derived([]);
  /** 누르면 다운로드 창이 열리는 영상 카드 수(거르기·찾기 전) */
  downloadable: number = $derived(0);
  listState: ListState = $derived('loading');

  /** 탭을 바꾼다: 거르기는 모두로, 찾는 말은 그대로 */
  setTab(tab: HomeTab): void {
    this.tab = tab;
  }

  /** 채널을 바꿨다: 거르기·찾는 말·스크롤을 처음으로, 탭은 그대로 */
  reset(): void {}

  /** 새로고침 전의 값을 되살린다. 그때 보던 채널 ID를 돌려준다(App이 `channels.load`에 넘긴다) */
  restore(): string | undefined {
    return undefined;
  }
}

export const home = new HomeStore();
