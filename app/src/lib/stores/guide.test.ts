// 처음 안내가 뜨는 조건과 미룸, 둘러보기의 시작·끝, 저장(계약 50 §1~§3).
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { channelVideos, MINE, THEIRS } from '../../test/channelFixtures';
import { libraryRecord as rec, resolved, settingsDto, vodResolved } from '../../test/fixtures';
import { err, job, signedInAs } from '../../test/jobFixtures';
import type { AppInfo, JobDto, ResolvedDto, SettingsDto, SettingsPatch } from '../bindings';

let stored: SettingsDto;
vi.mock('../api', () => ({
  updateSettings: vi.fn(),
  getSettings: vi.fn(),
  resolve: vi.fn(),
  cancelResolve: vi.fn(async () => null),
  checkLibraryFiles: vi.fn(async () => []),
}));
const api = await import('../api');
const { auth } = await import('./auth.svelte');
const { channels } = await import('./channels.svelte');
const { download } = await import('./download.svelte');
const { GuideStore } = await import('./guide.svelte');
const { home } = await import('./home.svelte');
const { jobs } = await import('./jobs.svelte');
const { emptyJobs } = await import('./jobs.apply');
const { library } = await import('./library.svelte');
const { resolver } = await import('./resolve.svelte');
const { settings } = await import('./settings.svelte');
const { ui } = await import('./ui.svelte');

let guide: InstanceType<typeof GuideStore>;
let busy = false;
let stop = () => {};
const follow = () => {
  const off = guide.follow(() => busy);
  flushSync();
  return off;
};
const info = (over: Partial<AppInfo> = {}) => ({ platform: 'windows', legacyCandidate: null, autoResumeSettling: false, features: { auth: true, crashReport: false }, ...over }) as AppInfo;
const setJobs = (...list: JobDto[]) => (jobs.state = { ...emptyJobs(), jobs: new Map(list.map((j) => [j.id, j])) });
const saves = () => vi.mocked(api.updateSettings).mock.calls.map(([p]) => p);
const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  flushSync();
};
/** 다운로드 창을 이 결과로 연다 */
function openWindow(view: ResolvedDto) {
  download.openResolved(view);
  flushSync();
}
const range = (start: number, end: number) => {
  download.selection = { start, end };
  flushSync();
};

beforeEach(() => {
  vi.clearAllMocks();
  stored = settingsDto({ guide: 'updated', guideTipSeen: false });
  vi.mocked(api.updateSettings).mockImplementation(async (p: SettingsPatch) => (stored = { ...stored, ...(p as Partial<SettingsDto>) }));
  vi.mocked(api.getSettings).mockImplementation(async () => stored);
  busy = false;
  auth.status = signedInAs(MINE.channelId);
  settings.dto = stored;
  settings.info = info();
  settings.legacyPromptDone = false;
  setJobs();
  jobs.ready = true;
  library.records = [];
  library.error = null;
  channels.reset();
  channels.list = [MINE, THEIRS];
  channels.current = MINE;
  channels.videos = channelVideos([3, 2, 1]);
  home.tab = 'videos';
  home.reset();
  ui.view = 'home';
  ui.downloadOpen = false;
  guide = new GuideStore();
  stop = follow();
});
afterEach(() => {
  stop();
  download.close({ quiet: true });
  resolver.close();
  vi.restoreAllMocks();
});
/** 조건을 바꾼 뒤 처음부터 다시 켠 것처럼 */
function restart(change: () => void) {
  stop();
  guide = new GuideStore();
  change();
  stop = follow();
}

describe('카드가 뜨는 조건', () => {
  it('영상이 있는 홈에서 설정 값의 글로 뜬다', () => {
    expect(guide.card).toBe('updated');
    restart(() => (settings.dto = settingsDto({ guide: 'installed' })));
    expect(guide.card).toBe('installed');
  });

  it('이미 답했으면 안 뜬다', () => {
    restart(() => (settings.dto = settingsDto()));
    expect(guide.card).toBeNull();
  });

  it.each<[string, () => void, () => void]>([
    ['목록을 불러오는 중', () => (channels.videos = null), () => (channels.videos = channelVideos([1]))],
    ['누를 영상이 모두 받는 중', () => ((channels.videos = channelVideos([3])), setJobs(job(3, { status: 'running' }))), () => setJobs()],
    ['생방송 탭', () => home.setTab('live'), () => home.setTab('videos')],
    ['클립 탭', () => home.setTab('clips'), () => home.setTab('videos')],
    ['내 파일', () => (ui.view = 'files'), () => (ui.view = 'home')],
    ['작업 목록을 읽기 전', () => (jobs.ready = false), () => (jobs.ready = true)],
    ['이어받기가 정해지기 전', () => (settings.info = info({ autoResumeSettling: true })), () => (settings.info = info())],
    ['앱 정보를 읽기 전', () => (settings.info = null), () => (settings.info = info())],
    ['채널 목록이 비었다', () => (channels.list = []), () => (channels.list = [MINE])],
  ])('%s이면 기다렸다가 뜬다', (_, block, clear) => {
    restart(block);
    expect(guide.card).toBeNull();
    clear();
    flushSync();
    expect(guide.card).toBe('updated');
  });

  it('영상 없는 채널이면 업데이트한 사람에게는 바뀐 것만 알리고, 영상이 생기면 둘러보기를 권한다', async () => {
    restart(() => (channels.videos = channelVideos([])));
    expect([guide.card, guide.hint]).toEqual(['news', false]);
    guide.closeCard();
    await settle();
    expect(saves()).toEqual([{ guide: 'noticed' }]);
    expect([guide.card, guide.hint]).toEqual([null, true]);
    channels.videos = channelVideos([1]);
    flushSync();
    expect(guide.card).toBe('installed');
    guide.closeCard();
    await settle();
    expect(saves()).toEqual([{ guide: 'noticed' }, { guide: 'done' }]);
  });

  it('알림만 본 사람은 다시 켜도 영상이 있을 때까지 기다린다', () => {
    restart(() => ((settings.dto = settingsDto({ guide: 'noticed' })), (channels.videos = channelVideos([]))));
    expect(guide.card).toBeNull();
    channels.videos = channelVideos([1]);
    flushSync();
    expect(guide.card).toBe('installed');
  });

  it('처음 설치한 사람은 영상이 있을 때까지 기다린다', () => {
    restart(() => ((settings.dto = settingsDto({ guide: 'installed' })), (channels.videos = channelVideos([]))));
    expect(guide.card).toBeNull();
    channels.videos = channelVideos([1]);
    flushSync();
    expect(guide.card).toBe('installed');
  });

  it('알린 것을 저장하지 못해도 이 실행에서는 다시 알리지 않는다', async () => {
    vi.mocked(api.updateSettings).mockRejectedValue(err('io'));
    restart(() => (channels.videos = channelVideos([])));
    guide.closeCard();
    await settle();
    expect([guide.card, settings.dto?.guide]).toEqual([null, 'updated']);
    channels.videos = channelVideos([1]);
    flushSync();
    expect(guide.card).toBe('installed');
  });

  it.each<[string, () => void, () => void]>([
    ['배너가 있다', () => (settings.saveError = err('io')), () => (settings.saveError = null)],
    ['예전 설정 알림이 있다', () => (settings.info = info({ legacyCandidate: { path: '/old' } as unknown as AppInfo['legacyCandidate'] })), () => (settings.info = info())],
    ['목록을 못 불러왔다', () => ((channels.videos = null), (channels.videosError = err('network'))), () => ((channels.videos = channelVideos([1])), (channels.videosError = null))],
    ['저장해 둔 목록이다', () => (channels.videosError = err('network')), () => (channels.videosError = null)],
    ['모달이나 주소 줄의 안내가 떠 있다', () => (busy = true), () => ((busy = false), (channels.videos = channelVideos([5])))],
    ['주소를 불러온 것이 있다', () => resolver.show(resolved()), () => resolver.close()],
    ['다운로드 창이 먼저 열렸다', () => (ui.downloadOpen = true), () => (ui.downloadOpen = false)],
  ])('%s면 이 실행에서는 안 뜬다', (_, block, clear) => {
    restart(block);
    expect(guide.card).toBeNull();
    clear();
    flushSync();
    expect(guide.card).toBeNull();
    expect(saves()).toEqual([]);
  });
});

describe('카드에 답하기', () => {
  it('[닫기]는 한 번 저장하고 다시 안 뜬다', async () => {
    guide.closeCard();
    await settle();
    expect(guide.card).toBeNull();
    expect(saves()).toEqual([{ guide: 'done' }]);
    expect(settings.dto?.guide).toBe('done');
  });

  it('저장에 실패해도 이 실행에서는 답한 것이고 알리지 않는다', async () => {
    vi.mocked(api.updateSettings).mockRejectedValue(err('io'));
    guide.closeCard();
    await settle();
    channels.videos = channelVideos([7]);
    flushSync();
    expect(guide.card).toBeNull();
    expect(settings.dto?.guide).toBe('updated');
    expect(settings.saveError).toBeNull();
  });

  it('다른 대화상자에 물러나면 저장하지 않고 이 실행에서 다시 안 뜬다', async () => {
    guide.yieldCard();
    flushSync();
    await settle();
    expect(guide.card).toBeNull();
    expect(saves()).toEqual([]);
  });

  it('잠기면 사라지고 다시 들어오면 조건을 새로 본다', () => {
    stop();
    expect(guide.card).toBeNull();
    stop = follow();
    expect(guide.card).toBe('updated');
  });
});

describe('둘러보기', () => {
  it('홈의 영상 탭을 처음 모양으로 돌리고 시작한다', async () => {
    guide.closeCard();
    ui.view = 'settings';
    home.setTab('clips');
    home.setFilter('full');
    home.query = '없는 말';
    guide.openTour();
    flushSync();
    expect([ui.view, home.tab, home.filter, home.query, guide.step]).toEqual(['home', 'videos', 'all', '', 'video']);
    expect(guide.steps).toEqual(['video', 'range', 'handle', 'account']);
    await settle();
    expect(saves()).toEqual([{ guide: 'done' }]);
  });

  it('채널이 하나면 세 단계다', () => {
    channels.list = [MINE];
    guide.openTour();
    flushSync();
    expect(guide.steps).toHaveLength(3);
  });

  it('목록이 오면 시작하고, 비었으면 시작하지 않는다', () => {
    channels.videos = null;
    guide.openTour();
    flushSync();
    expect(guide.step).toBeNull();
    channels.videos = channelVideos([1]);
    flushSync();
    expect(guide.step).toBe('video');

    guide.stop();
    channels.videos = null;
    guide.openTour();
    flushSync();
    channels.videos = channelVideos([]);
    flushSync();
    channels.videos = channelVideos([1]);
    flushSync();
    expect(guide.step).toBeNull();
  });

  it('무엇을 받았는지 알 때까지 기다린다', () => {
    library.records = null;
    guide.openTour();
    flushSync();
    expect(guide.step).toBeNull();
    library.records = [];
    flushSync();
    expect(guide.step).toBe('video');
  });

  it('짚을 영상이 없으면 눌러도 아무 일이 없다', () => {
    restart(() => (channels.videos = channelVideos([])));
    guide.openTour();
    flushSync();
    expect(guide.canTour).toBe(false);
    expect(guide.step).toBeNull();
    expect(saves()).toEqual([]);
  });

  it('카드가 떠 있는 사이 영상 없는 채널로 바뀌면, 카드의 [둘러보기]는 답으로 치지 않고 카드를 닫는다', () => {
    expect(guide.card).toBe('updated');
    channels.videos = channelVideos([]);
    flushSync();
    guide.openTour();
    flushSync();
    expect([guide.card, guide.step]).toEqual([null, null]);
    expect(saves()).toEqual([]);
  });

  it('모두 받은 채널에서도 볼 수 있다', () => {
    library.records = [3, 2, 1].map((n) => rec(n, { channelId: MINE.channelId }));
    expect(guide.canTour).toBe(true);
  });

  it('창을 따라 넘어간다: 구간, 손잡이, 끈 뒤, 닉네임, 마침', async () => {
    guide.openTour();
    flushSync();
    openWindow(vodResolved());
    expect(guide.step).toBe('range');
    guide.skip();
    flushSync();
    expect([guide.step, download.mode]).toEqual(['handle', 'range']);
    guide.mark();
    flushSync();
    expect(guide.range).toBeNull();
    range(60, 600);
    expect(guide.range).toEqual({ start: 60, end: 600 });
    download.selection = null;
    flushSync();
    expect(guide.range).toEqual({ start: 60, end: 600 });
    guide.skip();
    flushSync();
    expect([guide.step, download.phase]).toEqual(['account', 'closed']);
    guide.skip();
    expect(guide.step).toBe('done');
    guide.skip();
    expect(guide.step).toBeNull();
    await settle();
    expect(saves()).toEqual([{ guide: 'done' }, { guideTipSeen: true }]);
  });

  it('정해 둔 구간이 되살아난 것은 끈 것이 아니다', () => {
    guide.openTour();
    flushSync();
    openWindow(vodResolved());
    guide.skip();
    range(10, 20);
    guide.mark();
    flushSync();
    expect(guide.range).toBeNull();
    range(10, 30);
    expect(guide.range).toEqual({ start: 10, end: 30 });
  });

  it('구간을 고를 수 없는 영상의 창을 닫으면 넘어가고, 불러오기 실패는 영상으로 돌아간다', () => {
    guide.openTour();
    flushSync();
    openWindow(resolved({ playbackKind: 'live' }));
    expect(guide.step).toBe('range');
    download.close();
    flushSync();
    expect(guide.step).toBe('account');

    guide.start();
    flushSync();
    resolver.state = { kind: 'error', gen: 1, url: '', error: err('network'), cookiesAtFailure: false };
    download.source = resolver;
    download.target = { key: 'v:1', ref: { kind: 'video', videoNo: 1 }, opener: null };
    flushSync();
    expect(guide.step).toBe('range');
    download.close();
    flushSync();
    expect(guide.step).toBe('video');
  });
});

describe('닉네임 말풍선', () => {
  // 화면이 바뀐 것은 이미 알렸다
  beforeEach(() => restart(() => ((stored = settings.dto = settingsDto({ guide: 'noticed', guideTipSeen: false })), (channels.videos = channelVideos([])))));

  it('영상 없는 채널이고 채널이 둘 이상이면 뜬다', () => {
    expect(guide.hint).toBe(true);
    channels.list = [MINE];
    expect(guide.hint).toBe(false);
  });

  it('다른 탭·화면에서는 숨고 저장하지 않는다', () => {
    home.setTab('clips');
    expect(guide.hint).toBe(false);
    home.setTab('videos');
    ui.view = 'files';
    expect(guide.hint).toBe(false);
    ui.view = 'home';
    expect(guide.hint).toBe(true);
    expect(saves()).toEqual([]);
  });

  it('배너가 있으면 기다린다', () => {
    settings.saveError = err('io');
    expect(guide.hint).toBe(false);
    settings.saveError = null;
    expect(guide.hint).toBe(true);
  });

  it('닫으면 저장하고, 카드의 답은 그대로다', async () => {
    guide.closeHint();
    expect(guide.hint).toBe(false);
    await settle();
    expect(saves()).toEqual([{ guideTipSeen: true }]);
    channels.videos = channelVideos([1]);
    flushSync();
    expect(guide.card).toBe('installed');
  });
});
