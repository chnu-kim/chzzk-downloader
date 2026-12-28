import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { channelClips, channelVideo, channelVideos, MINE, THEIRS } from '../../test/channelFixtures';
import { libraryRecord as rec, settingsDto } from '../../test/fixtures';
import { err, job, signedInAs } from '../../test/jobFixtures';
import type { AppError, ChannelClipsDto, ChannelVideosDto } from '../bindings';
import { t } from '../copy/ko';
import { LOADER_DELAY_MS, SEARCH_SAY_MS } from '../timing';

vi.mock('../api', () => ({
  listChannels: vi.fn(),
  listChannelVideos: vi.fn(),
  listChannelClips: vi.fn(),
  channelLiveStatus: vi.fn(),
  linkChannelLibrary: vi.fn(async () => 0),
  listLibrary: vi.fn(async () => []),
  checkLibraryFiles: vi.fn(async () => []),
}));
const api = await import('../api');
const { default: HomeView } = await import('../views/HomeView.svelte');
const { announcer } = await import('../stores/announce.svelte');
const { AUTH_DISABLED, auth } = await import('../stores/auth.svelte');
const { channels } = await import('../stores/channels.svelte');
const { files } = await import('../stores/files.svelte');
const { home } = await import('../stores/home.svelte');
const { jobs } = await import('../stores/jobs.svelte');
const { emptyJobs, fromSnapshot } = await import('../stores/jobs.apply');
const { library } = await import('../stores/library.svelte');
const { live } = await import('../stores/live.svelte');
const { settings } = await import('../stores/settings.svelte');
const { ui } = await import('../stores/ui.svelte');

const mine = (id: number, over = {}) => rec(id, { channelId: MINE.channelId, ...over });
/** 목록을 받은 화면을 그린다 */
function show(over: { videos?: ChannelVideosDto | null; error?: AppError | null; clips?: ChannelClipsDto | null; clipsError?: AppError | null; records?: ReturnType<typeof rec>[] | null } = {}) {
  channels.current ??= MINE;
  channels.videos = over.videos === undefined ? channelVideos([3, 2, 1]) : over.videos;
  channels.videosError = over.error ?? null;
  channels.clips = over.clips === undefined ? channelClips(['A', 'B']) : over.clips;
  channels.clipsError = over.clipsError ?? null;
  library.records = over.records === undefined ? [mine(1)] : over.records;
  return render(HomeView);
}
const titles = () => [...document.querySelectorAll('[data-card-title]')].map((e) => e.textContent?.split(',')[0]);
const line = () => document.querySelector('.home-head h1 + p')?.textContent;
const chip = (name: string | RegExp) => screen.getByRole('radio', { name });
const chips = () => screen.queryAllByRole('radio').map((e) => e.textContent?.replace(/\s+/g, ' ').trim());
const afterDelay = async () => {
  vi.advanceTimersByTime(LOADER_DELAY_MS);
  await tick();
};
/** 생방송 탭의 녹화 카드. 무엇을 카드로 보일지는 live/recorded.ts의 시험이 본다 */
function recordings(count: number, shown = count) {
  const cards = Array.from({ length: count }, (_, i) => {
    const record = mine(900 + i, { title: `녹화 ${i + 1}`, origin: 'recorded', content: { kind: 'live', channelId: MINE.channelId } });
    return { key: `rec:${record.id}`, title: record.title, record, job: null };
  });
  vi.spyOn(live, 'count', 'get').mockReturnValue(count);
  vi.spyOn(live, 'shown', 'get').mockReturnValue(cards.slice(0, shown));
}

let ends: { on: () => void }[] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.clearAllMocks();
  ends = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private cb: (l: { target: Element; isIntersecting: boolean }[]) => void) {}
      observe(target: Element) {
        if (!target.matches('.tail')) return;
        ends.push({ on: () => this.cb([{ target, isIntersecting: true }]) });
      }
      unobserve() {}
      disconnect() {}
    },
  );
  auth.status = signedInAs(MINE.channelId);
  settings.dto = settingsDto();
  jobs.ready = true;
  jobs.state = emptyJobs();
  channels.reset();
  library.error = null;
  home.tab = 'videos';
  home.reset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('머리와 거르기(30 가-4)', () => {
  it('채널 이름과 전체 수, 칩마다의 수', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: '내 채널' })).toBeInTheDocument();
    expect(line()).toBe(t('home.count.videos', { n: '3' }));
    expect(chips()).toEqual(['모두 3', '다운로드 안 함 2', '일부만 0', '다운로드함 1']);
  });

  it('맡은 채널은 편집자로 보인다', () => {
    channels.current = THEIRS;
    show();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(t('account.delegated', { name: '맡은 채널' }));
  });

  it('찾으면 칩의 수만 줄고 머리의 수는 그대로다', async () => {
    show({ videos: channelVideos([], { videos: [channelVideo(3, { title: '사과' }), channelVideo(2, { title: '배' })] }), records: [] });
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: '사과' } });
    expect(line()).toBe(t('home.count.videos', { n: '2' }));
    expect(chips()[0]).toBe('모두 1');
  });

  it('처음 불러오는 동안: 잠시 뒤에만 말하고 칩에 수가 없다', async () => {
    show({ videos: null, records: [] });
    expect(line()).toBe('');
    await afterDelay();
    expect(line()).toBe(t('home.loading.videos'));
    expect(chips()).toEqual(['모두', '다운로드 안 함', '일부만', '다운로드함']);
  });

  it('덜 받은 목록은 수를 말하지 않는다', () => {
    show({ videos: channelVideos([1], { truncated: true }) });
    expect(line()).toBe(t('home.truncated'));
    expect(chips()[0]).toBe('모두');
  });

  it('클립은 일부만이 없고, 다음 쪽이 있으면 수를 말하지 않는다', () => {
    home.tab = 'clips';
    show();
    expect(line()).toBe(t('home.count.clips', { n: '2' }));
    expect(chips()).toEqual(['모두 2', '다운로드 안 함 2', '다운로드함 0']);
  });

  it('클립이 더 있으면 줄이 비고 칩에 수가 없다', () => {
    home.tab = 'clips';
    show({ clips: channelClips(['A'], { nextCursor: 'p1' }) });
    expect(line()).toBe('');
    expect(chips()).toEqual(['모두', '다운로드 안 함', '다운로드함']);
  });

  it('생방송 탭에는 거르기가 없고 녹화한 수를 말한다', () => {
    home.tab = 'live';
    recordings(2);
    show();
    expect(line()).toBe(t('live.recorded.count', { n: '2' }));
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('녹화한 것을 아직 모르거나 기록을 읽지 못했으면 생방송 탭의 머리는 수도 없다는 말도 하지 않는다', async () => {
    home.tab = 'live';
    show({ records: null });
    expect(line()).toBe('');
    library.error = err('settings');
    await tick();
    expect(line()).toBe('');
    library.error = null;
    library.records = [];
    jobs.ready = false;
    await tick();
    expect(line()).toBe('');
    jobs.ready = true;
    await tick();
    expect(line()).toBe(t('live.recorded.none'));
  });

  it('기록을 읽지 못한 맡은 채널에서 다시 불러와도 녹화한 방송이 없다고 읽지 않는다', async () => {
    vi.mocked(api.listChannelVideos).mockResolvedValue(channelVideos([1], { channelId: THEIRS.channelId }));
    vi.mocked(api.listChannelClips).mockResolvedValue(channelClips([], { channelId: THEIRS.channelId }));
    vi.mocked(api.listLibrary).mockRejectedValueOnce(err('settings'));
    const say = vi.spyOn(announcer, 'say');
    home.tab = 'live';
    channels.current = THEIRS;
    library.error = err('settings');
    show({ records: null });
    const b = screen.getByRole('button', { name: t('action.reresolve') });
    await fireEvent.click(b);
    await waitFor(() => expect(b).not.toHaveAttribute('aria-disabled'));
    for (let i = 0; i < 5; i++) await tick();
    expect(say).not.toHaveBeenCalled();
  });

  it('정렬은 받은 것을 볼 때만 나온다', async () => {
    show({ records: [mine(1, { finishedAt: 900 }), mine(3, { finishedAt: 100 })] });
    expect(screen.queryByRole('combobox')).toBeNull();
    await fireEvent.click(chip(/^다운로드함/));
    expect(titles()).toEqual(['영상 3', '영상 1']);
    const sort = screen.getByRole('combobox', { name: t('common.sort') });
    await fireEvent.click(sort);
    await fireEvent.click(screen.getByRole('option', { name: t('sort.finished') }));
    expect(titles()).toEqual(['영상 1', '영상 3']);
    await fireEvent.click(chip(/^모두/));
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(home.sort).toBe('published');
  });

  it('생방송 탭에서 다시 불러오면 방송 중인지를 읽는다. 맡은 채널은 녹화한 수', async () => {
    vi.mocked(api.listChannelVideos).mockResolvedValue(channelVideos([1]));
    vi.mocked(api.listChannelClips).mockResolvedValue(channelClips([]));
    vi.mocked(api.channelLiveStatus).mockResolvedValue({ channelId: MINE.channelId, live: null });
    const say = vi.spyOn(announcer, 'say');
    home.tab = 'live';
    show();
    await fireEvent.click(screen.getByRole('button', { name: t('action.reresolve') }));
    await waitFor(() => expect(say).toHaveBeenCalledWith(t('live.now.off')));
    expect(say).toHaveBeenCalledTimes(1);

    channels.current = THEIRS;
    await tick();
    say.mockClear();
    await fireEvent.click(screen.getByRole('button', { name: t('action.reresolve') }));
    await waitFor(() => expect(say).toHaveBeenCalledWith(t('live.recorded.none')));
  });

  it('다시 불러오는 동안 단추가 막히고, 끝나면 머리 한 줄을 읽는다', async () => {
    let answer: (v: ChannelVideosDto) => void = () => {};
    vi.mocked(api.listChannelVideos).mockReturnValue(new Promise((r) => (answer = r)));
    vi.mocked(api.listChannelClips).mockResolvedValue(channelClips([]));
    vi.mocked(api.channelLiveStatus).mockResolvedValue({ channelId: MINE.channelId, live: null });
    const say = vi.spyOn(announcer, 'say');
    show();
    const b = screen.getByRole('button', { name: t('action.reresolve') });
    expect(b).toHaveAccessibleDescription(t('home.refresh.help'));
    await fireEvent.click(b);
    expect(b).toHaveAttribute('aria-disabled', 'true');
    expect(titles()).toHaveLength(3);
    await fireEvent.click(b);
    expect(api.listChannelVideos).toHaveBeenCalledTimes(1);
    answer(channelVideos([4, 3, 2, 1]));
    await waitFor(() => expect(say).toHaveBeenCalledWith(t('home.count.videos', { n: '4' })));
    expect(b).not.toHaveAttribute('aria-disabled');
  });

  it('치다가 멈추면 맞는 수를 한 번 읽는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    show();
    const box = screen.getByRole('searchbox', { name: t('home.search.videos') });
    await fireEvent.input(box, { target: { value: '영' } });
    await fireEvent.input(box, { target: { value: '영상 3' } });
    vi.advanceTimersByTime(SEARCH_SAY_MS);
    expect(say.mock.calls).toEqual([[t('home.count.videos', { n: '1' })]]);
    await fireEvent.input(box, { target: { value: 'x' } });
    vi.advanceTimersByTime(SEARCH_SAY_MS);
    expect(say).toHaveBeenLastCalledWith(t('home.noMatch', { query: 'x' }));
  });

  it('거르고 있으면 보이는 수를 읽고, 아직 불러오는 중이면 읽지 않는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    const { unmount } = show();
    await fireEvent.click(chip(/^다운로드함/));
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: '영상' } });
    vi.advanceTimersByTime(SEARCH_SAY_MS);
    expect(say.mock.calls).toEqual([[t('home.count.videos', { n: '1' })]]);
    unmount();
    say.mockClear();
    home.reset();
    show({ videos: null, records: [] });
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: '영상' } });
    vi.advanceTimersByTime(SEARCH_SAY_MS);
    expect(say).not.toHaveBeenCalled();
  });

  it('다시 불러오는 사이 채널을 바꾸면 끝났다고 읽지 않는다', async () => {
    let answer: (v: ChannelVideosDto) => void = () => {};
    vi.mocked(api.listChannelVideos)
      .mockReturnValueOnce(new Promise((r) => (answer = r)))
      .mockResolvedValue(channelVideos([9], { channelId: THEIRS.channelId }));
    vi.mocked(api.listChannelClips).mockImplementation(async (id) => channelClips([], { channelId: id }));
    vi.mocked(api.channelLiveStatus).mockResolvedValue({ channelId: MINE.channelId, live: null });
    channels.list = [MINE, THEIRS];
    const say = vi.spyOn(announcer, 'say');
    show();
    await fireEvent.click(screen.getByRole('button', { name: t('action.reresolve') }));
    await channels.select(THEIRS.channelId);
    answer(channelVideos([4, 3, 2, 1]));
    for (let i = 0; i < 20; i++) await tick();
    expect(titles()).toEqual(['영상 9']);
    expect(say).not.toHaveBeenCalled();
  });

  it('찾기 칸은 단축키의 목적지이고 Esc는 글부터 지운다', async () => {
    const { unmount } = show();
    const box = screen.getByRole<HTMLInputElement>('searchbox');
    home.query = '사과';
    await tick();
    ui.searchTarget!.focus();
    expect(box).toHaveFocus();
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 2]);
    expect(ui.escape()).toBe(true);
    expect(home.query).toBe('');
    expect(ui.escape()).toBe(false);
    unmount();
    expect(ui.searchTarget).toBeNull();
  });
});

describe('목록 몸통(30 가-5)', () => {
  it('첫 답이 오기 전에도 받은 영상은 먼저 보인다', async () => {
    show({ videos: null });
    await afterDelay();
    expect(titles()).toEqual(['영상 1']);
    expect(document.querySelector('.tail')).toBeNull();
  });

  it('보일 것이 없으면 잠시 뒤 불러오는 중을 보인다', async () => {
    show({ videos: null, records: [] });
    expect(document.querySelector('.spinner')).toBeNull();
    await afterDelay();
    expect(document.querySelector('.tail .spinner')).not.toBeNull();
  });

  it('저장본이면 언제 것인지 말하고 다시 시도할 수 있다', async () => {
    const again = vi.spyOn(channels, 'refresh').mockResolvedValue();
    show({ videos: channelVideos([2], { fetchedAt: Date.UTC(2020, 4, 6, 12) / 1000 }), error: err('api'), records: [mine(1, { publishedAt: '2026-01-01 00:00:00' })] });
    expect(line()).toBe(t('home.failed'));
    expect(chips()[0]).toBe('모두');
    expect(screen.getByText(t('home.savedAt', { date: '2020. 5. 6.' }))).toBeInTheDocument();
    expect(titles()).toEqual(['영상 2', '영상 1']);
    await fireEvent.click(screen.getByRole('button', { name: t('action.retry') }));
    expect(again).toHaveBeenCalled();
  });

  it('저장본이 없으면 받은 영상만 보이고 거르기를 숨긴다', () => {
    show({ videos: null, error: err('api') });
    expect(screen.getByText(t('home.offline.body'))).toBeInTheDocument();
    expect(titles()).toEqual(['영상 1']);
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('거르기를 되살렸는데 목록이 실패하면 거르기를 숨긴 채 모두 보인다', () => {
    home.filter = 'full';
    show({ videos: null, error: err('api'), records: [mine(1), mine(2, { range: { startMs: 0, endMs: 1000 } })] });
    expect(chips()).toEqual([]);
    expect(titles()).toHaveLength(2);
  });

  it('연결이 안 되면 다르게 말한다', () => {
    show({ videos: null, error: err('network') });
    expect(line()).toBe(t('home.failed.network'));
    expect(screen.getByText(t('home.offline.network'))).toBeInTheDocument();
  });

  it('보일 것이 하나도 없으면 까닭만 말한다. 인터넷 탓은 진단이 있을 때만 한다', () => {
    show({ videos: null, error: err('network'), records: [] });
    expect(screen.getByText('연결이 끊겼어요')).toBeInTheDocument();
    expect(screen.queryByText(t('home.offline.network'))).toBeNull();
    expect(screen.getAllByRole('button', { name: t('action.retry') })).toHaveLength(1);
  });

  it('보일 것이 없고 연결 문제가 아니면', () => {
    show({ videos: null, error: err('api'), records: [] });
    expect(screen.getByText(t('home.failed.body'))).toBeInTheDocument();
  });

  it('기록을 못 읽으면 목록만 보이고 거르기를 끈다', () => {
    library.error = err('settings');
    home.setFilter('full');
    show({ records: null });
    expect(titles()).toHaveLength(3);
    expect(screen.queryByText(t('home.filter.full'), { selector: '[data-tone]' })).toBeNull();
    expect(chips()).toEqual(['모두', '다운로드 안 함', '일부만', '다운로드함']);
    expect(chip('모두')).toBeChecked();
    expect(chip('다운로드함')).toBeDisabled();
  });

  it.each(['none', 'full'] as const)('기록을 읽기 전에는 거른 결과(%s)를 말하지 않고 기다린다', async (filter) => {
    home.setFilter(filter);
    show({ records: null });
    await afterDelay();
    expect(titles()).toEqual([]);
    expect(document.querySelector('.tail .spinner')).not.toBeNull();
    expect(screen.queryByText(t('home.noFilter'))).toBeNull();
    expect(chip(t(filter === 'none' ? 'home.filter.none' : 'home.filter.full'))).toBeChecked();
    library.records = [mine(1)];
    await tick();
    expect(titles()).toEqual(filter === 'none' ? ['영상 3', '영상 2'] : ['영상 1']);
  });

  it('기록을 읽기 전에도 거르지 않은 목록은 보인다', () => {
    show({ records: null });
    expect(titles()).toHaveLength(3);
  });

  it('기록을 읽기 전에는 거른 클립을 찾으려고 다음 쪽을 부르지 않는다', async () => {
    home.setTab('clips');
    home.setFilter('full');
    show({ records: null, clips: channelClips(['A'], { nextCursor: 'n' }) });
    await afterDelay();
    ends.forEach((e) => e.on());
    expect(api.listChannelClips).not.toHaveBeenCalled();
  });

  it('기록을 읽기 전에는 찾은 것이 없다고 읽지 않는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    home.setFilter('full');
    show({ records: null });
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: '영상' } });
    vi.advanceTimersByTime(SEARCH_SAY_MS);
    expect(say).not.toHaveBeenCalled();
  });

  it('기록을 읽기 전에는 생방송 탭에서도 찾은 것이 없다고 하지 않는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    recordings(1, 0);
    home.tab = 'live';
    show({ records: null });
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: '영상' } });
    vi.advanceTimersByTime(SEARCH_SAY_MS);
    expect(say).not.toHaveBeenCalled();
    expect(screen.queryByText(t('home.noMatch', { query: '영상' }))).toBeNull();
    library.records = [];
    await tick();
    expect(screen.getByText(t('home.noMatch', { query: '영상' }))).toBeInTheDocument();
  });

  it('받은 기록이 하나도 없으면 폴더에서 찾기를 권한다', async () => {
    const scan = vi.spyOn(files, 'scan').mockResolvedValue();
    show({ records: [] });
    expect(screen.getByText(t('home.oldFiles.body'))).toBeInTheDocument();
    await fireEvent.click(screen.getByRole('button', { name: t('library.scan') }));
    expect(scan).toHaveBeenCalled();
  });

  it('처음 안내가 끝나기 전이거나 받은 것이 있으면 권하지 않는다', () => {
    settings.dto = settingsDto({ guide: 'installed' });
    const { unmount } = show({ records: [] });
    expect(screen.queryByText(t('home.oldFiles.body'))).toBeNull();
    unmount();
    settings.dto = settingsDto();
    show();
    expect(screen.queryByText(t('home.oldFiles.body'))).toBeNull();
  });

  it('거른 결과가 없으면 모두로 돌아갈 수 있다', async () => {
    show({ records: [] });
    await fireEvent.click(chip(/^다운로드함/));
    expect(screen.getByText(t('home.noFilter'))).toBeInTheDocument();
    await fireEvent.click(screen.getByRole('button', { name: t('home.showAll') }));
    await tick();
    expect(titles()).toHaveLength(3);
    expect(chip(/^모두/)).toHaveFocus();
  });

  it('누를 수 있는 카드만 안내가 짚는다', () => {
    jobs.state = { ...emptyJobs(), jobs: new Map([[3, job(3, { status: 'running' })]]) };
    show();
    expect(document.querySelectorAll('[data-guide="card"]')).toHaveLength(2);
    expect(home.downloadable).toBe(2);
  });
});

describe('찾는 것이 없을 때(30 가-6)', () => {
  const find = async (q: string) => {
    home.query = q;
    await tick();
  };
  const buttons = () => within(screen.getByRole('tabpanel')).getAllByRole('button').map((b) => b.textContent?.trim());

  it('볼 곳이 있는 것만 단추로 준다', async () => {
    show();
    await find('없는 말');
    expect(screen.getByText(t('home.noMatch', { query: '없는 말' }))).toBeInTheDocument();
    expect(buttons()).toEqual([t('home.findFiles')]);
    await find('클립 A');
    expect(buttons()).toEqual([t('home.findTab', { tab: t('kind.clip'), n: '1' }), t('home.findFiles')]);
  });

  it('다른 탭으로 가면 찾는 말이 남고 초점은 그 탭이다', async () => {
    show();
    await find('클립 A');
    await fireEvent.click(screen.getByRole('button', { name: /1개 보기/ }));
    await tick();
    expect(home.query).toBe('클립 A');
    expect(screen.getByRole('tab', { name: t('kind.clip') })).toHaveFocus();
    expect(titles()).toEqual(['클립 A']);
  });

  it('모두에는 있으면 모두에서 찾기', async () => {
    show();
    home.setFilter('full');
    await find('영상 3');
    await fireEvent.click(screen.getByRole('button', { name: t('home.findAll') }));
    await tick();
    expect(titles()).toEqual(['영상 3']);
    expect(chip(/^모두/)).toHaveFocus();
  });

  it('클립을 덜 불러왔으면 수를 말하지 않는다', async () => {
    show({ clips: channelClips(['A'], { nextCursor: 'p1' }) });
    await find('클립 A');
    expect(buttons()).toEqual([t('home.findIn', { tab: t('kind.clip') }), t('home.findFiles')]);
  });

  it('내 파일에서 찾기는 찾는 말을 넘긴다', async () => {
    const go = vi.spyOn(files, 'showSearch').mockImplementation(() => {});
    show();
    await find('없는 말');
    await fireEvent.click(screen.getByRole('button', { name: t('home.findFiles') }));
    expect(go).toHaveBeenCalledWith('없는 말');
  });

  it('생방송 탭도 같은 화면이다', async () => {
    recordings(2, 0);
    home.tab = 'live';
    show();
    expect(screen.queryByText(/맞는 것이 없어요/)).toBeNull();
    await find('영상 3');
    expect(buttons()).toEqual([t('home.findTab', { tab: t('home.tab.videos'), n: '1' }), t('home.findFiles')]);
  });
});

describe('클립 더 불러오기', () => {
  const page = (ids: string[], nextCursor: string | null) => channelClips(ids, { nextCursor });

  it('끝이 보이면 한 번에 한 쪽만 부르고, 붙은 뒤 다시 본다', async () => {
    let answer: (v: ChannelClipsDto) => void = () => {};
    vi.mocked(api.listChannelClips).mockImplementation(() => new Promise((r) => (answer = r)));
    home.tab = 'clips';
    show({ clips: page(['A'], 'p1') });
    ends[0].on();
    ends[0].on();
    expect(api.listChannelClips).toHaveBeenCalledTimes(1);
    answer(page(['B'], 'p2'));
    await waitFor(() => expect(titles()).toHaveLength(2));
    expect(ends).toHaveLength(2);
    ends[1].on();
    expect(api.listChannelClips).toHaveBeenLastCalledWith(MINE.channelId, 'p2');
  });

  it('실패하면 앞 카드를 두고 저절로 다시 부르지 않는다', async () => {
    vi.mocked(api.listChannelClips).mockRejectedValueOnce(err('network'));
    home.tab = 'clips';
    show({ clips: page(['A'], 'p1') });
    ends[0].on();
    expect(await screen.findByText(t('home.more.failed'))).toBeInTheDocument();
    expect(titles()).toEqual(['클립 A']);
    expect(ends).toHaveLength(1);
    vi.mocked(api.listChannelClips).mockResolvedValueOnce(page(['B'], null));
    await fireEvent.click(screen.getByRole('button', { name: t('action.retry') }));
    await waitFor(() => expect(titles()).toHaveLength(2));
    expect(api.listChannelClips).toHaveBeenLastCalledWith(MINE.channelId, 'p1');
  });

  it('맞는 것이 없는 채 다음 쪽이 실패하면 없다고 하지 않고 다시 시도할 수 있다', async () => {
    vi.mocked(api.listChannelClips).mockRejectedValueOnce(err('network'));
    home.tab = 'clips';
    home.query = 'B';
    show({ clips: page(['A'], 'p1') });
    ends[0].on();
    expect(await screen.findByText(t('home.more.failed'))).toBeInTheDocument();
    expect(screen.queryByText(t('home.noMatch', { query: 'B' }))).toBeNull();
    vi.mocked(api.listChannelClips).mockResolvedValueOnce(page(['B'], null));
    await fireEvent.click(screen.getByRole('button', { name: t('action.retry') }));
    await waitFor(() => expect(titles()).toEqual(['클립 B']));
  });

  it('[다시 시도]하는 동안 단추에 초점이 남고, 끝나 사라지면 새로 붙은 첫 카드로 간다', async () => {
    vi.mocked(api.listChannelClips).mockRejectedValueOnce(err('network'));
    home.tab = 'clips';
    show({ clips: page(['A'], 'p1') });
    ends[0].on();
    await screen.findByText(t('home.more.failed'));
    let answer: (v: ChannelClipsDto) => void = () => {};
    vi.mocked(api.listChannelClips).mockReturnValueOnce(new Promise((r) => (answer = r)));
    const retry = screen.getByRole('button', { name: t('action.retry') });
    retry.focus();
    await fireEvent.click(retry);
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-busy', 'true');
    answer(page(['B', 'C'], null));
    await waitFor(() => expect(titles()).toHaveLength(3));
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^클립 B/));
  });

  it('맞는 것이 아직 없으면 계속 찾는다', async () => {
    home.tab = 'clips';
    home.query = 'B';
    vi.mocked(api.listChannelClips).mockResolvedValueOnce(page(['B'], null));
    show({ clips: page(['A'], 'p1') });
    expect(screen.queryByText(/맞는 것이 없어요/)).toBeNull();
    await afterDelay();
    expect(screen.getByText(t('home.loading.clips'))).toBeInTheDocument();
    ends[0].on();
    await waitFor(() => expect(titles()).toEqual(['클립 B']));
  });

  it('더 부를 수 없으면 여기까지라고 말한다. 저장본이면 띠가 이미 말했다', () => {
    home.tab = 'clips';
    const { unmount } = show({ clips: channelClips(['A'], { truncated: true }) });
    expect(screen.getByText(t('home.more.end'))).toBeInTheDocument();
    unmount();
    show({ clips: channelClips(['A'], { truncated: true }), clipsError: err('api') });
    expect(screen.queryByText(t('home.more.end'))).toBeNull();
  });
});

describe('초점', () => {
  it('초점을 가진 카드가 사라지면 같은 자리의 카드로 간다', async () => {
    show();
    const second = document.querySelectorAll<HTMLElement>('[data-card-title]')[1];
    second.focus();
    channels.videos = channelVideos([3, 1]);
    await tick();
    await tick();
    expect(document.activeElement?.textContent).toMatch(/^영상 1/);
  });

  it('띠의 [다시 시도]가 성공해 띠가 사라지면 초점은 목록의 첫 카드로 간다', async () => {
    vi.mocked(api.listChannelVideos).mockResolvedValue(channelVideos([3, 2, 1]));
    vi.mocked(api.listChannelClips).mockResolvedValue(channelClips([]));
    vi.mocked(api.channelLiveStatus).mockResolvedValue({ channelId: MINE.channelId, live: null });
    show({ error: err('network') });
    const retry = screen.getByRole('button', { name: t('action.retry') });
    retry.focus();
    await fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole('button', { name: t('action.retry') })).toBeNull());
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^영상 3/));
  });

  it('탭은 화살표로 바로 바뀐다', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    show();
    screen.getByRole('tab', { name: t('home.tab.videos') }).focus();
    await user.keyboard('{ArrowRight}');
    expect(home.tab).toBe('clips');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName(t('kind.clip'));
    expect(screen.getByRole('tab', { name: t('kind.clip') })).toHaveFocus();
  });
});

describe('로그인 없는 빌드', () => {
  beforeEach(() => {
    auth.status = AUTH_DISABLED;
  });

  it('작업도 기록도 없으면 처음 안내, 탭과 카드는 없다', () => {
    show({ videos: null, clips: null, records: [] });
    expect(screen.getByText(t('list.empty.title'))).toBeInTheDocument();
    expect(screen.getByText(t('list.empty.scope'))).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('목록에 작업이 있으면 비어 있다고 하지 않는다', async () => {
    show({ videos: null, clips: null });
    jobs.state = fromSnapshot([job(1)]);
    await tick();
    expect(screen.queryByText(t('list.cleared'))).toBeNull();
    expect(screen.queryByText(t('list.empty.title'))).toBeNull();
  });

  it('작업은 없고 기록이 있으면 한 줄이다', () => {
    show({ videos: null, clips: null });
    expect(screen.getByText(t('list.cleared'))).toBeInTheDocument();
    expect(screen.queryByText(t('list.empty.title'))).toBeNull();
  });

  it('아직 모르면 아무 말도 하지 않는다', () => {
    show({ videos: null, clips: null, records: null });
    expect(document.querySelector('.home')?.textContent?.trim()).toBe('');
  });
});
