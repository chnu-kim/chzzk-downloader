import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, tick } from 'svelte';
import type { ChannelLiveStatusDto, JobDto, LibraryRecordDto, ResolvedDto } from '../bindings';
import { t } from '../copy/ko';
import { check, libraryRecord, liveResolved, settingsDto } from '../../test/fixtures';
import { err, job, liveProg, MY_CHANNEL_ID, OTHER_CHANNEL_ID } from '../../test/jobFixtures';
import { fromSnapshot, applyEvent, emptyJobs } from './jobs.apply';

vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  channelLiveStatus: vi.fn(),
  resolve: vi.fn(),
  checkOutput: vi.fn(),
  enqueue: vi.fn(),
  getSettings: vi.fn(),
  checkLibraryFiles: vi.fn(),
}));
const api = vi.mocked(await import('../api'));
const { LiveStore } = await import('./live.svelte');
const { announcer } = await import('./announce.svelte');
const { channels } = await import('./channels.svelte');
const { home } = await import('./home.svelte');
const { jobs } = await import('./jobs.svelte');
const { library } = await import('./library.svelte');
const { settings } = await import('./settings.svelte');

const status = (on = true): ChannelLiveStatusDto => ({ channelId: MY_CHANNEL_ID, live: on ? { liveId: 7, title: '방송', openDate: null, adult: false, thumbnail: null } : null });
const resolvedLive = (over: Partial<ResolvedDto> = {}) => liveResolved({ content: { kind: 'live', channelId: MY_CHANNEL_ID }, ...over });
const rec = (id: number, over: Partial<JobDto> = {}) => job(id, { playbackKind: 'live', kind: 'live', channelId: MY_CHANNEL_ID, ...over });
const recording = (id: number, over: Partial<JobDto> = {}) => rec(id, { status: 'running', recordingStartedAt: 100, progress: liveProg(), ...over });
const recorded = (id: number, over: Partial<LibraryRecordDto> = {}) =>
  libraryRecord(id, { content: { kind: 'live', channelId: MY_CHANNEL_ID }, channelId: MY_CHANNEL_ID, origin: 'recorded', playbackKind: 'live', ...over });
const put = (j: JobDto) => {
  jobs.state = applyEvent(jobs.state, { type: 'status', job: j });
  flushSync();
};
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r));
};

const later = () => {
  let resolve!: (s: ChannelLiveStatusDto) => void;
  return { promise: new Promise<ChannelLiveStatusDto>((r) => (resolve = r)), resolve: (s: ChannelLiveStatusDto) => resolve(s) };
};

let live: InstanceType<typeof LiveStore>;

beforeEach(() => {
  vi.resetAllMocks();
  api.channelLiveStatus.mockResolvedValue(status());
  api.resolve.mockResolvedValue(resolvedLive());
  api.checkOutput.mockResolvedValue(check());
  api.enqueue.mockImplementation(async () => {
    const j = rec(50);
    jobs.state = applyEvent(jobs.state, { type: 'added', job: j });
    return j;
  });
  api.getSettings.mockResolvedValue(settingsDto());
  api.checkLibraryFiles.mockResolvedValue([]);
  channels.reset();
  channels.current = { channelId: MY_CHANNEL_ID, channelName: '내 채널', own: true, photo: null };
  channels.live = status().live;
  channels.liveCheckedAt = Date.now();
  jobs.state = emptyJobs();
  jobs.ready = true;
  library.records = [];
  library.error = null;
  settings.dto = settingsDto();
  home.tab = 'videos';
  home.query = '';
  live = new LiveStore();
  flushSync();
});
afterEach(() => live.dispose());

describe('now', () => {
  it('작업 목록을 읽기 전에는 방송 상태를 알아도 확인하는 중이다', () => {
    jobs.ready = false;
    expect(live.now.kind).toBe('checking');
    channels.liveError = err('network');
    expect(live.now.kind).toBe('checking');
    jobs.ready = true;
    expect(live.now.kind).toBe('error');
  });

  it('진행률은 이벤트로 온 최신 값을 본다', () => {
    put(rec(1, { status: 'running' }));
    expect(live.now.kind).toBe('starting');
    jobs.state = applyEvent(jobs.state, { type: 'progress', id: 1, progress: liveProg() });
    expect(live.now.kind).toBe('rec');
  });

  it('채널이 없으면 확인하는 중으로 둔다', () => {
    channels.current = null;
    expect(live.now.kind).toBe('checking');
    expect(live.recordings).toEqual([]);
  });
});

describe('record', () => {
  it('두 번 불러도 한 번만 넣고, 덮어쓰지 않으며, 다운로드 목록에 넣었다고 읽는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    await Promise.all([live.record(), live.record()]);
    expect(api.resolve).toHaveBeenCalledExactlyOnceWith(`https://chzzk.naver.com/live/${MY_CHANNEL_ID}`);
    expect(api.enqueue).toHaveBeenCalledTimes(1);
    const r = resolvedLive();
    expect(api.checkOutput).toHaveBeenCalledWith({ folder: null, fileName: r.suggestedFileName, content: r.content, qualityId: r.qualities[r.defaultQualityIndex].id, expectedKind: 'live' });
    expect(api.enqueue.mock.calls[0][0]).toMatchObject({ onExisting: 'skip', restart: false, folder: null, expectedKind: 'live' });
    expect(say).toHaveBeenCalledWith(t('card.added'));
    flushSync();
    expect(live.starting).toBe(false);
    expect(live.now).toMatchObject({ kind: 'starting', job: { id: 50 } });
  });

  it('넣은 작업이 목록에 올 때까지 단추를 돌려주지 않는다', async () => {
    api.enqueue.mockResolvedValue(rec(51));
    await live.record();
    flushSync();
    expect(live.starting).toBe(true);
    await live.record();
    expect(api.enqueue).toHaveBeenCalledTimes(1);
    put(rec(51));
    expect(live.starting).toBe(false);
  });

  it.each([
    ['같은 이름이 있으면', { exists: true, freeFileName: '방송 (2)' }],
    ['마치지 않은 녹화가 있으면', { freeFileName: '방송 (2)', partial: { bytes: 3, sameJob: false, recording: true } as never }],
  ])('%s 번호를 붙인다', async (_, over) => {
    api.checkOutput.mockResolvedValue(check(over));
    await live.record();
    expect(api.enqueue.mock.calls[0][0]).toMatchObject({ fileName: '방송 (2)', onExisting: 'skip', restart: false });
  });

  it('누르는 사이 방송이 끝났으면 상태를 다시 묻고 오류를 적지 않는다', async () => {
    api.resolve.mockRejectedValue(err('notLive'));
    api.channelLiveStatus.mockResolvedValue(status(false));
    await live.record();
    flushSync();
    expect(api.channelLiveStatus).toHaveBeenCalledTimes(1);
    expect(live.now.kind).toBe('off');
    expect([live.startError, live.starting]).toEqual([null, false]);
  });

  it('넣자마자 취소해 응답보다 먼저 목록에서 빠졌어도 단추를 돌려준다', async () => {
    let answer!: (j: JobDto) => void;
    api.enqueue.mockReturnValue(new Promise((r) => (answer = r)));
    const p = live.record();
    await flush();
    put(rec(50));
    jobs.state = applyEvent(jobs.state, { type: 'removed', id: 50 });
    flushSync();
    answer(rec(50));
    await p;
    flushSync();
    expect(live.starting).toBe(false);
  });

  it('상태를 묻는 중에 방송이 끝난 것을 알았으면, 그 앞선 답이 아니라 새로 물은 답을 쓴다', async () => {
    const slow = later();
    api.channelLiveStatus.mockReturnValueOnce(slow.promise).mockResolvedValue(status(false));
    void channels.refreshLive();
    api.resolve.mockRejectedValue(err('notLive'));
    const p = live.record();
    await flush();
    slow.resolve(status());
    await p;
    flushSync();
    expect(live.now.kind).toBe('off');
    expect([live.startError, live.starting]).toEqual([null, false]);
  });

  it('다시 물어도 방송 중이면 그 오류를 적는다', async () => {
    api.resolve.mockRejectedValue(err('notLive'));
    await live.record();
    expect(live.startError?.code).toBe('notLive');
  });

  it('누를 때 보이던 방송 번호를 싣는다: 조회하는 사이 상태가 바뀌어도 그대로다', async () => {
    api.checkOutput.mockImplementation(async () => {
      channels.live = { ...status().live!, liveId: 8 };
      return check();
    });
    await live.record();
    expect(api.enqueue.mock.calls[0][0].liveId).toBe(7);
  });

  it('그 사이 다른 방송이 켜졌으면 녹화하지 않고, 새 방송을 보이며 읽는다', async () => {
    api.enqueue.mockRejectedValue(err('notLive'));
    api.channelLiveStatus.mockResolvedValue({ channelId: MY_CHANNEL_ID, live: { ...status().live!, liveId: 8, title: '다음 방송' } });
    const say = vi.spyOn(announcer, 'say');
    await live.record();
    flushSync();
    expect(live.now).toMatchObject({ kind: 'on', live: { liveId: 8 } });
    expect([live.startError, live.starting]).toEqual([null, false]);
    expect(say).toHaveBeenLastCalledWith(`${t('live.now.on')}, 다음 방송`);
  });

  it('다른 실패는 오류로 남고, 다시 누르면 지운다', async () => {
    api.checkOutput.mockRejectedValueOnce(err('io'));
    await live.record();
    expect([live.startError?.code, live.starting]).toEqual(['io', false]);
    const p = live.record();
    expect(live.startError).toBeNull();
    await p;
    expect(live.startError).toBeNull();
  });

  it('방송 상태가 바뀌거나 채널을 옮기면 오류를 지운다', async () => {
    api.resolve.mockRejectedValue(err('network'));
    await live.record();
    flushSync();
    expect(live.startError).not.toBeNull();
    channels.live = null;
    flushSync();
    expect(live.startError).toBeNull();

    channels.live = status().live;
    await live.record();
    channels.current = { channelId: OTHER_CHANNEL_ID, channelName: '맡은 채널', own: false, photo: null };
    flushSync();
    expect(live.startError).toBeNull();
  });

  it('녹화할 수 없는 상태에서는 아무것도 부르지 않는다', async () => {
    channels.live = null;
    await live.record();
    expect(api.resolve).not.toHaveBeenCalled();
  });
});

describe('녹화가 끝나면 상태를 다시 묻는다', () => {
  it.each(['completed', 'failed', 'interrupted'] as const)('%s: 한 번', (s) => {
    put(recording(1));
    put(rec(1, { status: s, recordingStartedAt: 100 }));
    put(rec(1, { status: s, recordingStartedAt: 100, missing: true }));
    expect(api.channelLiveStatus).toHaveBeenCalledTimes(1);
  });

  it('묻는 중에 끝났으면 그 답은 끝나기 전의 것이다: 이어서 한 번 더 묻는다', async () => {
    put(recording(1));
    const slow = later();
    api.channelLiveStatus.mockReturnValueOnce(slow.promise).mockResolvedValue(status(false));
    void channels.refreshLive();
    put(rec(1, { status: 'completed', recordingStartedAt: 100 }));
    slow.resolve(status());
    await flush();
    expect(api.channelLiveStatus).toHaveBeenCalledTimes(2);
    expect(live.now.kind).toBe('off');
  });

  it('다른 채널의 녹화, 켤 때 이미 끝나 있던 것, 옛 녹화의 마무리면 묻지 않는다', () => {
    put(recording(1, { channelId: OTHER_CHANNEL_ID }));
    put(rec(1, { channelId: OTHER_CHANNEL_ID, status: 'completed' }));
    jobs.state = fromSnapshot([rec(2, { status: 'completed' }), rec(3, { status: 'failed' })]);
    flushSync();
    put(rec(4, { status: 'running', recordingStartedAt: 5, partialBytes: 9 }));
    put(rec(4, { status: 'completed', recordingStartedAt: 5 }));
    expect(api.channelLiveStatus).not.toHaveBeenCalled();
  });

  it('맡은 채널이면 어떤 길로도 묻지 않는다', async () => {
    channels.current = { channelId: OTHER_CHANNEL_ID, channelName: '맡은 채널', own: false, photo: null };
    channels.liveCheckedAt = null;
    flushSync();
    put(recording(1, { channelId: OTHER_CHANNEL_ID }));
    put(rec(1, { channelId: OTHER_CHANNEL_ID, status: 'completed' }));
    live.refreshIfStale();
    await live.recheck();
    await live.record();
    expect(live.now.kind).toBe('editor');
    expect(api.channelLiveStatus).not.toHaveBeenCalled();
    expect(api.resolve).not.toHaveBeenCalled();
  });
});

describe('다시 묻기', () => {
  it('30초 안에 받은 답이 있으면 묻지 않는다', () => {
    channels.liveCheckedAt = Date.now() - 29_000;
    live.refreshIfStale();
    expect(api.channelLiveStatus).not.toHaveBeenCalled();
    channels.liveCheckedAt = Date.now() - 31_000;
    live.refreshIfStale();
    expect(api.channelLiveStatus).toHaveBeenCalledTimes(1);
  });

  it('사용자가 누른 결과만 읽는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    channels.liveCheckedAt = null;
    live.refreshIfStale();
    await flush();
    expect(say).not.toHaveBeenCalled();
    await live.recheck();
    expect(say).toHaveBeenLastCalledWith(`${t('live.now.on')}, 방송`);
    api.channelLiveStatus.mockResolvedValue(status(false));
    await live.recheck();
    expect(say).toHaveBeenLastCalledWith(t('live.now.off'));
    api.channelLiveStatus.mockRejectedValue(err('network'));
    await live.recheck();
    expect(say).toHaveBeenLastCalledWith(t('live.now.failed'));
  });

  it('읽는 제목도 화면처럼 정리하고, 비면 상태만 읽는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    const titled = (title: string) => ({ ...status(), live: { ...status().live!, title } });
    api.channelLiveStatus.mockResolvedValue(titled('겨울\u202E밤\u200B'));
    await live.recheck();
    expect(say).toHaveBeenLastCalledWith(`${t('live.now.on')}, 겨울밤`);
    api.channelLiveStatus.mockResolvedValue(titled('\u200B'));
    await live.recheck();
    expect(say).toHaveBeenLastCalledWith(t('live.now.on'));
  });

  it('이미 묻고 있었으면 그 답이 온 뒤에, 그새 채널을 옮겼으면 아무것도 읽지 않는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    let slow = later();
    api.channelLiveStatus.mockReturnValueOnce(slow.promise);
    void channels.refreshLive();
    let p = live.recheck();
    await flush();
    expect(say).not.toHaveBeenCalled();
    slow.resolve(status(false));
    await p;
    expect(say).toHaveBeenLastCalledWith(t('live.now.off'));

    say.mockClear();
    slow = later();
    api.channelLiveStatus.mockReturnValueOnce(slow.promise);
    p = live.recheck();
    channels.reset();
    channels.current = { channelId: OTHER_CHANNEL_ID, channelName: '다른 채널', own: true, photo: null };
    channels.live = null;
    channels.liveCheckedAt = Date.now();
    slow.resolve(status());
    await p;
    expect(say).not.toHaveBeenCalled();
  });
});

describe('녹화한 방송', () => {
  it('찾는 말은 제목만 보고, 수는 그대로다', () => {
    library.records = [recorded(1, { title: '저녁 방송' }), recorded(2, { title: '아침 방송' })];
    home.query = '저녁';
    expect(live.count).toBe(2);
    expect(live.shown.map((c) => c.title)).toEqual(['저녁 방송']);
  });

  it('마무리가 끝나고 기록이 올 때까지 카드를 그대로 둔다', () => {
    const cut = { recordingStartedAt: 5, partialBytes: 9 };
    put(rec(1, { ...cut, status: 'interrupted' }));
    expect(live.recordings.map((c) => c.key)).toEqual(['job:1']);
    put(rec(1, { ...cut, status: 'running' }));
    expect(live.recordings).toHaveLength(1);
    put(rec(1, { recordingStartedAt: 5, status: 'completed' }));
    expect(live.recordings).toMatchObject([{ key: 'job:1', record: null }]);
    library.records = [recorded(9, { jobId: 1 })];
    expect(live.recordings).toMatchObject([{ key: 'job:1', job: null }]);
  });

  it('기록이 끝내 오지 않으면 다음에 읽을 때 뺀다', () => {
    put(rec(1, { recordingStartedAt: 5, partialBytes: 9, status: 'running' }));
    expect(live.recordings).toHaveLength(1);
    put(rec(1, { recordingStartedAt: 5, status: 'completed' }));
    expect(live.recordings).toHaveLength(1);
    library.records = [];
    expect(live.recordings).toEqual([]);
  });

  it('지우는 중인 작업은 빼고, 기다리던 방송이 끝난 것을 안다', () => {
    put(rec(1, { status: 'failed', error: err('notLive') }));
    expect([live.missed, live.recordings.length]).toEqual([true, 0]);
    jobs.hidden.add(1);
    expect(live.missed).toBe(false);
    jobs.hidden.clear();
  });
});

describe('reveal', () => {
  const linked = (id: number, finishedAt: number) => recorded(id, { linkedVideo: 77, finishedAt });
  it('생방송 탭으로 옮기고 찾는 말을 비운 뒤 최근 녹화를 고른다', () => {
    library.records = [linked(2, 200), linked(1, 100)];
    home.query = '찾는 말';
    live.reveal(77);
    expect([home.tab, home.query, live.highlighted]).toEqual(['live', '', 'job:2']);
    expect(live.revealing?.key).toBe('job:2');
  });

  it('파일이 없다고 아는 녹화보다 파일이 있는 녹화가 먼저다', async () => {
    library.records = [linked(2, 200), linked(1, 100)];
    api.checkLibraryFiles.mockResolvedValue([
      { id: 2, state: 'missing' },
      { id: 1, state: 'present' },
    ]);
    await library.recheck([1, 2]);
    live.reveal(77);
    expect(live.highlighted).toBe('job:1');
  });

  it('이은 녹화가 없으면 아무 일도 없다', async () => {
    live.reveal(1);
    await tick();
    expect([home.tab, live.highlighted]).toEqual(['videos', null]);
  });
});
