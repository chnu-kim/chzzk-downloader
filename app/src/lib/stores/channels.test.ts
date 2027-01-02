import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError, ChannelClipDto, ChannelClipsDto, ChannelLiveStatusDto, ChannelVideoDto, ChannelVideosDto, MyChannelDto } from '../bindings';

vi.mock('../api', () => ({
  listChannels: vi.fn(),
  listChannelVideos: vi.fn(),
  listChannelClips: vi.fn(),
  channelLiveStatus: vi.fn(),
  linkChannelLibrary: vi.fn(),
}));
const api = vi.mocked(await import('../api'));
const { ChannelsStore } = await import('./channels.svelte');

const ch = (channelId: string, own = false): MyChannelDto => ({ channelId, channelName: `채널 ${channelId}`, own, photo: null });
const video = (videoNo: number): ChannelVideoDto => ({ videoNo, title: `영상 ${videoNo}`, replay: true, publishedMs: null, publishDate: null, durationSecs: 60, adult: false, thumbnail: null });
const clip = (clipId: string): ChannelClipDto => ({ clipId, title: clipId, createdDate: null, durationSecs: 30, adult: false, thumbnail: null });
const videos = (channelId: string, over: Partial<ChannelVideosDto> = {}): ChannelVideosDto => ({ channelId, videos: [video(1)], truncated: false, fetchedAt: 100, error: null, ...over });
const clips = (channelId: string, ids: string[], nextCursor: string | null = null, over: Partial<ChannelClipsDto> = {}): ChannelClipsDto => ({ channelId, clips: ids.map(clip), nextCursor, truncated: false, fetchedAt: 100, error: null, ...over });
const live = (channelId: string, on = false): ChannelLiveStatusDto => ({ channelId, live: on ? { liveId: 7, title: '방송', openDate: null, adult: false, thumbnail: null } : null });
const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}
const flush = () => new Promise((r) => setTimeout(r));

beforeEach(() => {
  vi.resetAllMocks();
  api.listChannels.mockResolvedValue([ch('me', true), ch('b'), ch('c')]);
  api.listChannelVideos.mockImplementation(async (id) => videos(id));
  api.listChannelClips.mockImplementation(async (id) => clips(id, ['x']));
  api.channelLiveStatus.mockImplementation(async (id) => live(id));
  api.linkChannelLibrary.mockResolvedValue(0);
});

async function open(preferId?: string) {
  const s = new ChannelsStore();
  await s.load(preferId);
  await flush();
  return s;
}

describe('채널 고르기', () => {
  it('처음에는 본인 채널을 고르고 영상·클립·방송 상태를 한 번씩 부른다', async () => {
    const s = new ChannelsStore();
    expect(s.ready).toBe(false);
    const p = s.load();
    await flush();
    await p;
    expect(s.ready).toBe(true);
    expect(s.current?.channelId).toBe('me');
    expect(s.videos?.videos).toHaveLength(1);
    expect(s.clips?.clips).toHaveLength(1);
    expect(s.clipsDone).toBe(true);
    expect(s.live).toBeNull();
    expect(s.liveCheckedAt).not.toBeNull();
    for (const f of [api.listChannelVideos, api.listChannelClips, api.channelLiveStatus]) expect(f).toHaveBeenCalledTimes(1);
  });

  it('원하는 채널이 목록에 있으면 그것을, 없으면 본인 채널을 고른다', async () => {
    expect((await open('b')).current?.channelId).toBe('b');
    expect((await open('zzz')).current?.channelId).toBe('me');
  });

  it('로그인 없는 빌드는 빈 목록이고 아무것도 부르지 않는다', async () => {
    api.listChannels.mockResolvedValue([]);
    const s = await open();
    expect([s.ready, s.current, s.list.length]).toEqual([true, null, 0]);
    await s.refresh();
    await s.refreshLive();
    expect(api.listChannelVideos).not.toHaveBeenCalled();
  });

  it('다시 load해도 고른 채널은 그대로이고 목록을 다시 부르지 않는다. 이름만 새것이 된다', async () => {
    const s = await open('b');
    api.listChannels.mockResolvedValue([ch('me', true), { ...ch('b'), channelName: '새 이름' }]);
    await s.load();
    expect(s.current).toMatchObject({ channelId: 'b', channelName: '새 이름' });
    expect(api.listChannelVideos).toHaveBeenCalledTimes(1);
  });

  it('맡은 채널이면 방송 상태를 언제도 부르지 않는다', async () => {
    const s = await open('b');
    await s.refresh();
    await s.refreshLive();
    expect(api.channelLiveStatus).not.toHaveBeenCalled();
    expect(s.liveCheckedAt).toBeNull();
  });

  it('바꾸면 앞 채널의 값을 바로 비우고, 늦게 온 앞 채널의 답을 버린다', async () => {
    const s = await open();
    const slow = later<ChannelVideosDto>();
    const slowClips = later<ChannelClipsDto>();
    api.listChannelVideos.mockReturnValueOnce(slow.promise);
    api.listChannelClips.mockReturnValueOnce(slowClips.promise);
    const p = s.select('b');
    expect([s.videos, s.clips, s.live, s.liveCheckedAt]).toEqual([null, null, null, null]);
    expect(s.videosLoading).toBe(true);
    await s.select('c');
    expect(s.videosLoading).toBe(false);
    slow.resolve(videos('b', { videos: [video(1), video(2)] }));
    slowClips.reject(appError('network'));
    await p;
    expect(s.videos?.channelId).toBe('c');
    expect([s.videosError, s.clipsError]).toEqual([null, null]);
  });

  it('다녀온 채널의 옛 답이 다시 고른 뒤에 와도 버린다', async () => {
    const s = await open('b');
    const old = later<ChannelVideosDto>();
    api.listChannelVideos.mockReturnValueOnce(old.promise);
    const p = s.refresh();
    await s.select('c');
    await s.select('b');
    old.resolve(videos('b', { videos: [], fetchedAt: 1 }));
    await p;
    expect(s.videos?.fetchedAt).toBe(100);
  });
});

describe('목록', () => {
  it('저장본은 값과 오류가 함께 있고, 저장본도 없으면 오류만 있다', async () => {
    api.listChannelVideos.mockResolvedValueOnce(videos('me', { error: appError('network') }));
    const s = await open();
    expect(s.videos?.videos).toHaveLength(1);
    expect(s.videosError?.code).toBe('network');
    await s.refresh();
    expect(s.videosError).toBeNull();
    api.listChannelVideos.mockRejectedValueOnce(appError('api'));
    const n = await (async () => {
      const x = new ChannelsStore();
      await x.load();
      return x;
    })();
    expect([n.videos, n.videosError?.code]).toEqual([null, 'api']);
  });

  it('다시 부르기가 실패하면 보이던 목록은 두고 오류를 단다', async () => {
    const s = await open();
    api.listChannelVideos.mockRejectedValueOnce(appError('network'));
    await s.refresh();
    expect(s.videos?.videos).toHaveLength(1);
    expect(s.videosError?.code).toBe('network');
  });

  it('영상 목록을 끝까지 새로 받은 직후에만 기록과 잇는다. 실패해도 조용하다', async () => {
    api.linkChannelLibrary.mockRejectedValue(appError('network'));
    const s = await open();
    expect(api.linkChannelLibrary.mock.calls).toEqual([['me']]);
    api.listChannelVideos.mockResolvedValueOnce(videos('me', { truncated: true }));
    await s.refresh();
    api.listChannelVideos.mockResolvedValueOnce(videos('me', { error: appError('network') }));
    await s.refresh();
    expect(api.linkChannelLibrary).toHaveBeenCalledTimes(1);
    expect(s.videosError?.code).toBe('network');
  });

  it('방송 상태는 마지막으로 답을 받은 때를 적고, 실패하면 오류만 단다', async () => {
    api.channelLiveStatus.mockResolvedValueOnce(live('me', true));
    const s = await open();
    const at = s.liveCheckedAt;
    expect(s.live?.liveId).toBe(7);
    api.channelLiveStatus.mockRejectedValueOnce(appError('network'));
    await s.refreshLive();
    expect([s.liveError?.code, s.liveCheckedAt]).toEqual(['network', at]);
  });

  it('방송 상태를 묻는 중에 또 부르면 요청을 늘리지 않고 그 답을 함께 기다린다', async () => {
    const s = await open();
    const slow = later<ChannelLiveStatusDto>();
    api.channelLiveStatus.mockClear();
    api.channelLiveStatus.mockReturnValueOnce(slow.promise);
    const first = s.refreshLive();
    let answered = false;
    const second = s.refreshLive().then(() => (answered = true));
    await Promise.resolve();
    expect(answered).toBe(false);
    slow.resolve({ channelId: 'me', live: null });
    await Promise.all([first, second]);
    expect(s.live).toBeNull();
    expect(api.channelLiveStatus).toHaveBeenCalledTimes(1);
  });
});

describe('클립 더 부르기', () => {
  it('다음 쪽을 이어 붙이고 겹친 것은 한 번만 둔다. 한 번에 하나만 부른다', async () => {
    api.listChannelClips.mockResolvedValueOnce(clips('me', ['a', 'b'], 'n1'));
    const s = await open();
    expect(s.clipsDone).toBe(false);
    api.listChannelClips.mockResolvedValueOnce(clips('me', ['b', 'c']));
    await Promise.all([s.loadMoreClips(), s.loadMoreClips()]);
    expect(api.listChannelClips.mock.calls).toEqual([
      ['me', null],
      ['me', 'n1'],
    ]);
    expect(s.clips?.clips.map((c) => c.clipId)).toEqual(['a', 'b', 'c']);
    expect(s.clipsDone).toBe(true);
    await s.loadMoreClips();
    expect(api.listChannelClips).toHaveBeenCalledTimes(2);
  });

  it('실패하면 받은 것은 두고 따로 알린다. 다시 부르면 지운다', async () => {
    api.listChannelClips.mockResolvedValueOnce(clips('me', ['a'], 'n1')).mockRejectedValueOnce(appError('network'));
    const s = await open();
    await s.loadMoreClips();
    expect([s.clipsMoreError?.code, s.clipsError, s.clips?.clips.length, s.clipsDone]).toEqual(['network', null, 1, false]);
    api.listChannelClips.mockResolvedValueOnce(clips('me', ['c']));
    await s.loadMoreClips();
    expect([s.clipsMoreError, s.clips?.clips.length]).toEqual([null, 2]);
  });

  it('셸이 커서를 모르면(앱 재시작) 첫 쪽부터 다시 부르고 보이던 것과 합친다', async () => {
    api.listChannelClips
      .mockResolvedValueOnce(clips('me', ['a', 'b'], 'n1'))
      .mockRejectedValueOnce(appError('invalidInput'))
      .mockResolvedValueOnce(clips('me', ['new', 'a'], 'm1'));
    const s = await open();
    await s.loadMoreClips();
    expect(s.clips?.clips.map((c) => c.clipId)).toEqual(['new', 'a', 'b']);
    expect([s.clips?.nextCursor, s.clipsMoreError]).toEqual(['m1', null]);
  });
});

describe('여러 쪽을 펼친 클립을 다시 부르기', () => {
  const ids = (s: InstanceType<typeof ChannelsStore>) => s.clips!.clips.map((c) => c.clipId);
  async function opened() {
    api.listChannelClips.mockImplementation(async (id, cursor) => (cursor === null ? clips(id, ['a', 'b'], 'p2') : cursor === 'p2' ? clips(id, ['c', 'd'], 'p3') : clips(id, ['e'], null)));
    const s = await open();
    await s.loadMoreClips();
    expect(ids(s)).toEqual(['a', 'b', 'c', 'd']);
    return s;
  }

  it('보이던 만큼 다시 부른 뒤 한 번에 바꾼다', async () => {
    const s = await opened();
    const second = later<ChannelClipsDto>();
    api.listChannelClips.mockImplementation((id, cursor) => (cursor === null ? Promise.resolve(clips(id, ['new', 'a'], 'q2')) : second.promise));
    const p = s.refresh();
    await flush();
    expect(ids(s)).toEqual(['a', 'b', 'c', 'd']);
    second.resolve(clips('me', ['b', 'c'], 'q3'));
    await p;
    expect(ids(s)).toEqual(['new', 'a', 'b', 'c']);
    expect([s.clips?.nextCursor, s.clipsMoreError, s.clipsLoading]).toEqual(['q3', null, false]);
  });

  it('뒤쪽을 못 부르면 보이던 것은 남고 못 부른 데서 이어 부른다', async () => {
    for (const fail of [() => Promise.reject(appError('network')), (id: string) => Promise.resolve(clips(id, [], null, { error: appError('network') }))]) {
      const s = await opened();
      api.listChannelClips.mockImplementation((id, cursor) => (cursor === null ? Promise.resolve(clips(id, ['new', 'a'], 'q2')) : fail(id)));
      await s.refresh();
      expect(ids(s)).toEqual(['new', 'a', 'b', 'c', 'd']);
      expect([s.clips?.nextCursor, s.clipsError, s.clipsMoreError?.code]).toEqual(['q2', null, 'network']);
    }
  });

  it('부르는 사이 채널을 바꾸면 버린다', async () => {
    const s = await opened();
    const second = later<ChannelClipsDto>();
    api.listChannelClips.mockImplementation((id, cursor) => (id === 'b' ? Promise.resolve(clips(id, ['z'])) : cursor === null ? Promise.resolve(clips(id, ['a'], 'q2')) : second.promise));
    const p = s.refresh();
    await flush();
    await s.select('b');
    second.resolve(clips('me', ['b'], null));
    await p;
    expect(ids(s)).toEqual(['z']);
  });
});

describe('볼 수 없게 된 채널', () => {
  it('목록이 거부되면 채널 목록을 다시 부르고 본인 채널로 옮긴 뒤 알린다', async () => {
    const s = await open('b');
    expect(s.lost).toBe(false);
    api.listChannels.mockResolvedValue([ch('me', true), ch('c')]);
    api.listChannelVideos.mockRejectedValueOnce(appError('notOwnContent'));
    api.listChannelClips.mockRejectedValueOnce(appError('notOwnContent'));
    await s.refresh();
    await flush();
    expect(api.listChannels).toHaveBeenCalledTimes(2);
    expect([s.current?.channelId, s.lost, s.videosError]).toEqual(['me', true, null]);
    expect(s.videos?.channelId).toBe('me');
  });

  it('다시 부른 목록에 아직 있어도 그 채널에 머물지 않는다', async () => {
    const s = await open('b');
    api.listChannelVideos.mockRejectedValueOnce(appError('notOwnContent'));
    await s.refresh();
    await flush();
    expect([s.current?.channelId, s.lost]).toEqual(['me', true]);
  });

  it('맡은 채널이 빠진 것을 load가 먼저 알아도 같다', async () => {
    const s = await open('b');
    api.listChannels.mockResolvedValue([ch('me', true)]);
    await s.load();
    expect([s.current?.channelId, s.lost]).toEqual(['me', true]);
  });

  it('거부된 뒤 다른 채널에 갔다 돌아오면 늦은 목록이 다시 내보내지 않는다', async () => {
    const s = await open('b');
    const slow = later<MyChannelDto[]>();
    api.listChannels.mockReturnValueOnce(slow.promise);
    api.listChannelVideos.mockRejectedValueOnce(appError('notOwnContent'));
    await s.refresh();
    await s.select('c');
    await s.select('b');
    slow.resolve([ch('me', true), ch('b'), ch('c')]);
    await flush();
    expect([s.current?.channelId, s.lost, s.videos?.channelId]).toEqual(['b', false, 'b']);
  });

  it('돌아온 채널이 다시 거부되면 앞의 늦은 목록과 상관없이 옮긴다', async () => {
    const s = await open('b');
    const [first, second] = [later<MyChannelDto[]>(), later<MyChannelDto[]>()];
    api.listChannels.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    api.listChannelVideos.mockRejectedValueOnce(appError('notOwnContent'));
    await s.refresh();
    await s.select('c');
    api.listChannelVideos.mockRejectedValueOnce(appError('notOwnContent'));
    await s.select('b');
    first.resolve([ch('me', true), ch('b'), ch('c')]);
    await flush();
    second.resolve([ch('me', true), ch('c')]);
    await flush();
    expect([s.current?.channelId, s.lost, s.videosError]).toEqual(['me', true, null]);
  });

  it('다시 부른 목록을 더 늦게 부른 load가 대신해도 거부된 채널에 남지 않는다', async () => {
    const s = await open('b');
    const slow = later<MyChannelDto[]>();
    api.listChannels.mockReturnValueOnce(slow.promise);
    api.listChannelVideos.mockRejectedValueOnce(appError('notOwnContent'));
    await s.refresh();
    await s.load();
    slow.resolve([ch('b')]);
    await flush();
    expect([s.current?.channelId, s.lost]).toEqual(['me', true]);
  });

  it('본인 채널이 거부되면 옮길 곳이 없어 오류만 단다', async () => {
    api.listChannelVideos.mockRejectedValue(appError('notOwnContent'));
    const s = await open();
    expect([s.current?.channelId, s.lost, s.videosError?.code]).toEqual(['me', false, 'notOwnContent']);
  });
});

describe('채널 목록을 못 읽음·잠김', () => {
  it('못 읽으면 오류를 남기고, 알던 채널은 그대로다', async () => {
    const s = await open('b');
    api.listChannels.mockRejectedValueOnce(appError('internal'));
    await s.load();
    expect([s.listError?.code, s.current?.channelId, s.list.length]).toEqual(['internal', 'b', 3]);
    await s.load();
    expect(s.listError).toBeNull();
  });

  it('처음부터 못 읽었으면 다시 시도가 채널 목록부터 읽고, 원하던 채널을 고른다', async () => {
    api.listChannels.mockRejectedValueOnce(appError('network'));
    const s = await open('b');
    expect([s.current, s.listError?.code, s.listLoading]).toEqual([null, 'network', false]);
    await s.again();
    expect([s.current?.channelId, s.listError, s.videos?.channelId]).toEqual(['b', null, 'b']);
    expect(api.listChannels).toHaveBeenCalledTimes(2);
  });

  it('reset은 모두 비우고 가던 답을 버린다', async () => {
    const s = await open('b');
    const slow = later<ChannelVideosDto>();
    api.listChannelVideos.mockReturnValueOnce(slow.promise);
    const p = s.refresh();
    s.reset();
    slow.resolve(videos('b'));
    await p;
    expect([s.ready, s.current, s.videos, s.videosLoading, s.lost, s.list.length]).toEqual([false, null, null, false, false, 0]);
  });
});

describe('채널 목록의 늦은 답', () => {
  it('잠갔다 다른 사람으로 다시 열면 앞 사람의 늦은 목록을 버린다', async () => {
    const s = await open();
    const old = later<MyChannelDto[]>();
    api.listChannels.mockReturnValueOnce(old.promise);
    const slow = s.load();
    s.reset();
    api.listChannels.mockResolvedValue([ch('you', true)]);
    await s.load();
    old.resolve([ch('me', true), ch('b')]);
    await slow;
    expect(s.list.map((c) => c.channelId)).toEqual(['you']);
    expect(s.current?.channelId).toBe('you');
    expect(s.lost).toBe(false);
  });

  it('두 번 부르면 늦게 온 앞 답(값·오류)이 새 목록을 덮지 않는다', async () => {
    const s = await open();
    const old = later<MyChannelDto[]>();
    api.listChannels.mockReturnValueOnce(old.promise).mockResolvedValueOnce([ch('me', true), ch('d')]);
    const slow = s.load();
    await s.load();
    old.reject(appError('network'));
    await slow;
    expect(s.list.map((c) => c.channelId)).toEqual(['me', 'd']);
    expect(s.listError).toBeNull();
  });
});

describe('요청을 되풀이하지 않는다', () => {
  const at = (ms: number) => vi.spyOn(Date, 'now').mockReturnValue(ms);
  afterEach(() => vi.restoreAllMocks());

  it('막 받은 목록은 다시 불러와도 부르지 않고, 3초가 지나면 부른다', async () => {
    at(100_000);
    const s = await open();
    at(102_999);
    await s.again();
    expect(api.listChannelVideos).toHaveBeenCalledTimes(1);
    at(103_000);
    await s.again();
    for (const f of [api.listChannelVideos, api.listChannelClips, api.channelLiveStatus]) expect(f).toHaveBeenCalledTimes(2);
  });

  it('하나라도 받지 못했으면 바로 다시 부른다', async () => {
    api.listChannelClips.mockRejectedValueOnce(appError('network'));
    const s = await open();
    await s.again();
    expect(api.listChannelClips).toHaveBeenCalledTimes(2);
    expect(s.clipsError).toBeNull();
  });

  it('30초 안에 돌아온 채널은 떠날 때의 목록이고, 지나면 다시 부른다', async () => {
    at(100_000);
    api.channelLiveStatus.mockImplementation(async (id) => live(id, true));
    const s = await open();
    const [v, c, on] = [s.videos, s.clips, s.live];
    await s.select('b');
    at(129_999);
    await s.select('me');
    expect([s.videos, s.clips, s.live, s.liveCheckedAt]).toEqual([v, c, on, 100_000]);
    expect(api.listChannelVideos).toHaveBeenCalledTimes(2);
    expect(api.channelLiveStatus).toHaveBeenCalledTimes(1);
    await s.select('c');
    at(130_000);
    await s.select('me');
    expect(api.listChannelVideos).toHaveBeenCalledTimes(4);
  });

  it('받지 못한 목록과 잠그기 전의 목록은 남기지 않는다', async () => {
    api.listChannelVideos.mockRejectedValueOnce(appError('network'));
    const s = await open();
    await s.select('b');
    await s.select('me');
    expect(api.listChannelVideos).toHaveBeenCalledTimes(3);
    await s.select('b');
    s.reset();
    await s.load('b');
    expect(api.listChannelVideos).toHaveBeenCalledTimes(4);
  });
});
