import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { err, job } from '../../test/jobFixtures';
import { libraryRecord as rec } from '../../test/fixtures';
import type { ChannelClipsDto, ChannelVideosDto, JobDto, MyChannelDto } from '../bindings';
import { HOME_SAVE_MS } from '../timing';
import { channels } from './channels.svelte';
import { HomeStore } from './home.svelte';
import { jobs } from './jobs.svelte';
import { emptyJobs } from './jobs.apply';
import { library } from './library.svelte';

const A: MyChannelDto = { channelId: 'a', channelName: '가', own: true, photo: null };
const B: MyChannelDto = { channelId: 'b', channelName: '나', own: false, photo: null };
const videos = (nos: number[], over: Partial<ChannelVideosDto> = {}): ChannelVideosDto => ({
  channelId: 'a',
  videos: nos.map((videoNo) => ({ videoNo, title: `영상 ${videoNo}`, replay: true, publishedMs: videoNo * 1000, publishDate: null, durationSecs: 10, adult: false, thumbnail: null })),
  truncated: false,
  fetchedAt: 1_800_000_000,
  error: null,
  ...over,
});
const setJobs = (...list: JobDto[]) => (jobs.state = { ...emptyJobs(), jobs: new Map(list.map((j) => [j.id, j])) });

let home: HomeStore;
let stop: () => void = () => {};
const start = () => {
  stop = home.start();
  flushSync();
};
const saved = () => JSON.parse(sessionStorage.getItem('home') ?? 'null');

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  channels.reset();
  library.records = null;
  jobs.hidden.clear();
  setJobs();
  home = new HomeStore();
});
afterEach(() => {
  stop();
  stop = () => {};
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('파생값', () => {
  it('영상 카드와 누르면 받는 카드 수', () => {
    channels.current = A;
    channels.videos = videos([1, 2, 3]);
    library.records = [rec(2, { channelId: 'a' }), rec(9, { channelId: 'a', finishedAt: 5 })];
    setJobs(job(3, { status: 'running' }));
    expect(home.videoCards.map((c) => c.key)).toEqual(['v9', 'v3', 'v2', 'v1']);
    // 3은 받는 중, 9는 치지직에서 사라졌다
    expect(home.downloadable).toBe(2);
  });

  it('목록에서 지우는 중인 작업은 카드에 보이지 않는다', () => {
    channels.current = A;
    channels.videos = videos([3]);
    setJobs(job(3, { status: 'failed' }));
    expect(home.videoCards[0].job?.id).toBe(3);
    jobs.hidden.add(3);
    expect(home.videoCards[0].job).toBeNull();
  });

  it('진행 이벤트는 카드를 다시 만들지 않는다', () => {
    channels.current = A;
    channels.videos = videos([3]);
    setJobs(job(3, { status: 'running' }));
    const before = home.videoCards;
    jobs.state = { ...jobs.state, percent: new Map([[3, 5]]) };
    expect(home.videoCards).toBe(before);
  });

  it('목록 상태', () => {
    expect(home.listState).toBe('loading');
    channels.videos = videos([]);
    expect(home.listState).toBe('ok');
    channels.videosError = err('network');
    expect(home.listState).toBe('saved');
    channels.videos = null;
    expect(home.listState).toBe('failed');
  });

  it('클립의 목록 상태는 따로다', () => {
    channels.clips = { channelId: 'a', clips: [], nextCursor: null, truncated: false, fetchedAt: 0, error: null } satisfies ChannelClipsDto;
    expect(home.clipsState).toBe('ok');
    expect(home.listState).toBe('loading');
  });
});

describe('탭·거르기·채널', () => {
  it('탭을 바꾸면 거르기만 처음으로 가고 찾는 말과 탭마다의 자리는 남는다', () => {
    let top = 300;
    home.readScroll = () => top;
    home.setFilter('full');
    home.sort = 'finished';
    home.query = '사과';
    home.setTab('clips');
    expect(home).toMatchObject({ tab: 'clips', filter: 'all', sort: 'published', query: '사과' });
    expect(home.scroll).toEqual({ live: 0, videos: 300, clips: 0 });
    top = 40;
    home.setTab('videos');
    expect(home.scroll).toEqual({ live: 0, videos: 300, clips: 40 });
  });

  it('정렬은 받은 것만 볼 때만 남는다', () => {
    home.setFilter('full');
    home.sort = 'finished';
    home.setFilter('part');
    expect(home.sort).toBe('finished');
    home.setFilter('none');
    expect(home.sort).toBe('published');
  });

  it('채널을 바꾸면 탭만 남는다', () => {
    home.setTab('clips');
    home.setFilter('full');
    home.query = '사과';
    home.scroll.clips = 50;
    home.reset();
    expect(home).toMatchObject({ tab: 'clips', filter: 'all', sort: 'published', query: '' });
    expect(home.scroll).toEqual({ live: 0, videos: 0, clips: 0 });
  });
});

describe('새로고침 뒤 되살리기', () => {
  const VALUE = { v: 1, channelId: 'b', tab: 'videos', filter: 'full', sort: 'finished', query: '사과', scroll: { live: 1, videos: 2, clips: 3 } };

  it('바뀐 뒤 잠시 멈추면 적고, 새 화면이 그대로 읽는다', () => {
    channels.list = [A, B];
    channels.current = B;
    start();
    home.setFilter('full');
    home.sort = 'finished';
    home.query = '사과';
    home.readScroll = () => 777;
    flushSync();
    vi.advanceTimersByTime(HOME_SAVE_MS - 1);
    expect(saved()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(saved()).toEqual({ ...VALUE, scroll: { live: 0, videos: 777, clips: 0 } });
    const next = new HomeStore();
    expect(next.restore()).toBe('b');
    expect(next).toMatchObject({ tab: 'videos', filter: 'full', sort: 'finished', query: '사과' });
    expect(next.scroll.videos).toBe(777);
  });

  it('화면이 닫힐 때도 적는다', () => {
    channels.current = A;
    start();
    home.query = '배';
    window.dispatchEvent(new Event('pagehide'));
    expect(saved()).toMatchObject({ channelId: 'a', query: '배' });
  });

  it.each([
    ['없음', null],
    ['깨진 글', '{'],
    ['다른 판', { ...VALUE, v: 2 }],
    ['모르는 탭', { ...VALUE, tab: 'x' }],
    ['모르는 거르기', { ...VALUE, filter: 'x' }],
    ['글이 아닌 찾는 말', { ...VALUE, query: 3 }],
    ['자리 없음', { ...VALUE, scroll: null }],
    ['수가 아닌 자리', { ...VALUE, scroll: { live: 0, videos: 'x', clips: 0 } }],
    ['클립의 일부만', { ...VALUE, tab: 'clips', filter: 'part' }],
  ])('형식이 다르면 버린다: %s', (_n, v) => {
    if (v !== null) sessionStorage.setItem('home', typeof v === 'string' ? v : JSON.stringify(v));
    expect(home.restore()).toBeUndefined();
    expect(home).toMatchObject({ tab: 'videos', filter: 'all', sort: 'published', query: '' });
  });

  it('그 채널이 없어 다른 채널이 열리면 처음부터다', () => {
    sessionStorage.setItem('home', JSON.stringify({ ...VALUE, tab: 'clips', filter: 'full' }));
    start();
    expect(home.restore()).toBe('b');
    channels.current = A;
    flushSync();
    expect(home).toMatchObject({ tab: 'videos', filter: 'all', query: '' });
    expect(home.scroll).toEqual({ live: 0, videos: 0, clips: 0 });
  });

  it('그 채널이 열리면 그대로다', () => {
    sessionStorage.setItem('home', JSON.stringify(VALUE));
    start();
    home.restore();
    channels.current = B;
    flushSync();
    expect(home).toMatchObject({ filter: 'full', query: '사과' });
    channels.current = { ...B, channelName: '새 이름' };
    flushSync();
    expect(home.query).toBe('사과');
  });

  it('잠기면 앞 사람의 값을 지운다', () => {
    channels.current = A;
    start();
    home.setTab('clips');
    home.query = '사과';
    home.save();
    channels.reset();
    flushSync();
    expect(saved()).toBeNull();
    expect(home).toMatchObject({ tab: 'videos', query: '' });
    vi.advanceTimersByTime(HOME_SAVE_MS * 2);
    expect(saved()).toBeNull();
  });

  it('저장소를 쓸 수 없어도 동작한다', () => {
    const boom = () => {
      throw new Error('막힘');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom);
    channels.current = A;
    start();
    expect(home.restore()).toBeUndefined();
    home.query = '배';
    expect(() => home.save()).not.toThrow();
    channels.reset();
    expect(() => flushSync()).not.toThrow();
  });
});
