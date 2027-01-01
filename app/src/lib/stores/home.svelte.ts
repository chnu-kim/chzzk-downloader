// 채널 홈의 탭·거르기·찾기·스크롤(계약 30 마-6). library·channels·jobs를 import하고 그 반대는 안 된다.
// ui도 import하지 않는다(순환). DOM은 읽지 않는다: 지금 스크롤 자리는 HomeView가 `readScroll`로 알려 준다.
import { untrack } from 'svelte';
import type { AppError } from '../bindings';
import { type Card, cardAction, type CardJob, clipCards, type Filter, type HomeSort, videoCards } from '../home/cards';
import { HOME_SAVE_MS } from '../timing';
import { channels } from './channels.svelte';
import { jobs } from './jobs.svelte';
import { library } from './library.svelte';

export type HomeTab = 'live' | 'videos' | 'clips';
/** ok: 새 목록, saved: 저장해 둔 목록, failed: 목록 없음 */
export type ListState = 'loading' | 'ok' | 'saved' | 'failed';

const TABS: readonly HomeTab[] = ['live', 'videos', 'clips'];
const FILTERS: readonly Filter[] = ['all', 'none', 'part', 'full'];
const SORTS: readonly HomeSort[] = ['published', 'finished'];
const STORAGE_KEY = 'home';

interface Saved {
  v: 1;
  channelId: string;
  tab: HomeTab;
  filter: Filter;
  sort: HomeSort;
  query: string;
  scroll: Record<HomeTab, number>;
}

function listStateOf(list: object | null, error: AppError | null): ListState {
  if (list) return error ? 'saved' : 'ok';
  return error ? 'failed' : 'loading';
}

/** 저장된 글을 읽는다. 모양이 하나라도 다르면 버린다: 옛 판이 적은 값일 수 있다 */
function parseSaved(raw: string | null): Saved | null {
  if (!raw) return null;
  const s = JSON.parse(raw) as Saved | null;
  const ok =
    s?.v === 1 &&
    typeof s.channelId === 'string' &&
    TABS.includes(s.tab) &&
    FILTERS.includes(s.filter) &&
    !(s.tab === 'clips' && s.filter === 'part') &&
    SORTS.includes(s.sort) &&
    typeof s.query === 'string' &&
    TABS.every((t) => Number.isFinite(s.scroll?.[t]));
  return ok ? s : null;
}

export class HomeStore {
  tab: HomeTab = $state('videos');
  filter: Filter = $state('all');
  sort: HomeSort = $state('published');
  query = $state('');
  /** 탭마다 따로 기억하는 스크롤 자리 */
  scroll: Record<HomeTab, number> = $state({ live: 0, videos: 0, clips: 0 });
  /** 지금 화면의 스크롤 자리. 홈이 보이는 동안만 있다 */
  readScroll: (() => number) | null = null;

  // 진행 이벤트마다 상태는 새 객체지만 작업 지도는 그대로다: 여기서 끊어 카드를 다시 계산하지 않는다
  #jobMap = $derived(jobs.state.jobs);
  #work: CardJob[] = $derived([...this.#jobMap.values()].filter((j) => !jobs.hidden.has(j.id)));

  videoCards: Card[] = $derived(channels.current ? videoCards(channels.videos, library.records, this.#work, channels.current.channelId, library.readAt) : []);
  clipCards: Card[] = $derived(
    channels.current ? clipCards(channels.clips, channels.clipsDone, library.records, this.#work, channels.current.channelId, library.readAt) : [],
  );
  /** 누르면 다운로드 창이 열리는 영상 카드 수(거르기·찾기 전) */
  downloadable: number = $derived(this.videoCards.filter((c) => cardAction(c, library.fileState.bind(library)) === 'download').length);
  /** 채널 목록을 못 읽어 볼 채널이 없다: 영상도 클립도 못 불러온 것이다 */
  #noChannel: AppError | null = $derived(channels.current ? null : channels.listError);
  videosError: AppError | null = $derived(channels.videosError ?? this.#noChannel);
  clipsError: AppError | null = $derived(channels.clipsError ?? this.#noChannel);
  /** 영상 목록 */
  listState: ListState = $derived(listStateOf(channels.videos, this.videosError));
  clipsState: ListState = $derived(listStateOf(channels.clips, this.clipsError));
  /** 실제로 거르는 값. 기록을 못 읽었거나 거르기가 숨은 화면(목록 실패)에서는 고른 것과 상관없이 모두 보인다 */
  shownFilter: Filter = $derived(library.error || (this.tab === 'clips' ? this.clipsState : this.listState) === 'failed' ? 'all' : this.filter);
  /** 받은 정도로 걸러야 하는데 기록을 아직 읽지 않았다: 답이 올 때까지 목록을 보이지 않는다 */
  waiting: boolean = $derived(library.unread && this.shownFilter !== 'all');

  /** 새로고침 전에 보던 채널. 그 채널이 열렸는지 한 번 견준다 */
  #restored: string | null = null;

  /** 탭을 바꾼다: 거르기는 모두로, 찾는 말은 그대로 */
  setTab(tab: HomeTab): void {
    if (tab === this.tab) return;
    this.#keepScroll();
    this.setFilter('all');
    this.tab = tab;
  }

  /** 받은 것만 보는 거르기가 아니면 정렬 칸이 없다: 업로드한 날 순으로 돌아간다 */
  setFilter(filter: Filter): void {
    this.filter = filter;
    if (filter === 'all' || filter === 'none') this.sort = 'published';
  }

  /** 채널을 바꿨다: 거르기·찾는 말·스크롤을 처음으로, 탭은 그대로 */
  reset(): void {
    this.setFilter('all');
    this.query = '';
    this.scroll = { live: 0, videos: 0, clips: 0 };
  }

  #keepScroll() {
    if (this.readScroll) this.scroll[this.tab] = this.readScroll();
  }

  /** 새로고침 전의 값을 되살린다. 그때 보던 채널 ID를 돌려준다(App이 `channels.load`에 넘긴다) */
  restore(): string | undefined {
    let saved: Saved | null = null;
    try {
      saved = parseSaved(sessionStorage.getItem(STORAGE_KEY));
    } catch {
      // 저장소가 막혔거나 깨진 글이다: 처음 화면으로 연다
    }
    if (!saved) return undefined;
    this.tab = saved.tab;
    this.filter = saved.filter;
    this.sort = saved.sort;
    this.query = saved.query;
    this.scroll = { live: saved.scroll.live, videos: saved.scroll.videos, clips: saved.scroll.clips };
    this.#restored = saved.channelId;
    return saved.channelId;
  }

  save(): void {
    const channelId = channels.current?.channelId;
    if (!channelId) return;
    this.#keepScroll();
    const { tab, filter, sort, query } = this;
    const value: Saved = { v: 1, channelId, tab, filter, sort, query, scroll: { ...this.scroll } };
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
      // 기억하지 못할 뿐이다
    }
  }

  /** 다른 사람이 로그인할 수 있다: 앞 사람의 탭과 찾는 말을 남기지 않는다 */
  #forget() {
    this.tab = 'videos';
    this.reset();
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // 읽을 때 채널을 다시 견준다
    }
  }

  /** 앱 수명 동안 한 번: 채널이 열리고 닫히는 것을 따라가고, 바뀐 값을 적는다 */
  start(): () => void {
    const onhide = () => this.save();
    window.addEventListener('pagehide', onhide);
    const off = $effect.root(() => {
      let opened: string | null = null;
      $effect(() => {
        const id = channels.current?.channelId ?? null;
        untrack(() => {
          const other = id !== null && this.#restored !== null && this.#restored !== id;
          if (id !== null) this.#restored = null;
          if (other || (id === null && opened !== null)) this.#forget();
          opened = id;
        });
      });
      let first = true;
      $effect(() => {
        void [channels.current?.channelId, this.tab, this.filter, this.sort, this.query];
        if (first) {
          first = false;
          return;
        }
        const timer = setTimeout(() => this.save(), HOME_SAVE_MS);
        return () => clearTimeout(timer);
      });
    });
    return () => {
      window.removeEventListener('pagehide', onhide);
      off();
    };
  }
}

export const home = new HomeStore();
