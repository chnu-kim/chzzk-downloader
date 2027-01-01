// 생방송 탭의 화면(ADR-0810): 단추가 하는 일, 초점, 파일 상태에 따른 카드.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChannelLiveStatusDto, JobDto, LibraryFileState, LibraryRecordDto } from '../../bindings';
import { t } from '../../copy/ko';
import { errorCopy } from '../../copy/errors';
import { check, libraryRecord, liveResolved, settingsDto } from '../../../test/fixtures';
import { err, job, liveProg, MY_CHANNEL_ID, OTHER_CHANNEL_ID } from '../../../test/jobFixtures';
import { applyEvent, emptyJobs } from '../../stores/jobs.apply';

vi.mock('../../api', async (orig) => ({
  ...(await orig<typeof import('../../api')>()),
  channelLiveStatus: vi.fn(),
  resolve: vi.fn(),
  checkOutput: vi.fn(),
  enqueue: vi.fn(),
  getSettings: vi.fn(),
  checkLibraryFiles: vi.fn(),
  revealLibraryFile: vi.fn(),
  removeJob: vi.fn(),
  resumeJob: vi.fn(),
  stopJob: vi.fn(),
}));
const api = vi.mocked(await import('../../api'));
const { announcer } = await import('../../stores/announce.svelte');
const { channels } = await import('../../stores/channels.svelte');
const { files } = await import('../../stores/files.svelte');
const { home } = await import('../../stores/home.svelte');
const { jobs } = await import('../../stores/jobs.svelte');
const { library } = await import('../../stores/library.svelte');
const { live } = await import('../../stores/live.svelte');
const { platform } = await import('../../stores/platform.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { ui } = await import('../../stores/ui.svelte');
const { revealLabel } = await import('../../platform');
const { default: LiveTab } = await import('./LiveTab.svelte');

const onAir = (over = {}): ChannelLiveStatusDto => ({ channelId: MY_CHANNEL_ID, live: { liveId: 7, title: '지금 하는 방송', openDate: '2026-12-28 20:02:00', adult: false, thumbnail: null, ...over } });
const offAir: ChannelLiveStatusDto = { channelId: MY_CHANNEL_ID, live: null };
const rec = (id: number, over: Partial<JobDto> = {}) => job(id, { title: '지금 하는 방송', playbackKind: 'live', kind: 'live', channelId: MY_CHANNEL_ID, ...over });
const recording = (id = 1, over: Partial<JobDto> = {}) => rec(id, { status: 'running', recordingStartedAt: 100, progress: liveProg(), ...over });
const cut = (id = 1, over: Partial<JobDto> = {}) => rec(id, { title: '끊긴 방송', status: 'interrupted', partialBytes: 2_000_000_000, recordingStartedAt: 100, ...over });
const recorded = (id: number, over: Partial<LibraryRecordDto> = {}) =>
  libraryRecord(id, { title: `녹화 ${id}`, content: { kind: 'live', channelId: MY_CHANNEL_ID }, channelId: MY_CHANNEL_ID, origin: 'recorded', playbackKind: 'live', broadcastAt: '2026-12-20 20:00:00', ...over });
const put = (j: JobDto) => (jobs.state = applyEvent(jobs.state, { type: 'status', job: j }));
/** 다른 채널 셋이 녹화 자리를 다 썼다 */
const fill = () => {
  for (const id of [91, 92, 93]) put(recording(id, { channelId: OTHER_CHANNEL_ID }));
  flushSync();
};
const drop = (id: number) => (jobs.state = applyEvent(jobs.state, { type: 'removed', id }));

function setLive(s: ChannelLiveStatusDto) {
  channels.live = s.live;
  channels.liveError = null;
  channels.liveCheckedAt = Date.now();
  api.channelLiveStatus.mockResolvedValue(s);
}
let states: Record<number, LibraryFileState> = {};
const row = () => screen.getByRole('region', { name: t('live.now.label') });
const button = (name: string) => screen.getByRole('button', { name });
const user = userEvent.setup();

beforeEach(() => {
  vi.resetAllMocks();
  states = {};
  api.resolve.mockResolvedValue(liveResolved({ content: { kind: 'live', channelId: MY_CHANNEL_ID } }));
  api.checkOutput.mockResolvedValue(check());
  api.enqueue.mockImplementation(async () => {
    put(rec(50));
    return rec(50);
  });
  api.getSettings.mockResolvedValue(settingsDto());
  api.checkLibraryFiles.mockImplementation(async (ids) => ids.map((id) => ({ id, state: states[id] ?? 'present' })));
  api.removeJob.mockImplementation(async (id) => void drop(id));
  channels.reset();
  channels.current = { channelId: MY_CHANNEL_ID, channelName: '내 채널', own: true, photo: null };
  setLive(onAir());
  jobs.state = emptyJobs();
  jobs.ready = true;
  library.records = [];
  library.error = null;
  settings.dto = settingsDto();
  home.query = '';
  live.startError = null;
  live.starting = false;
  live.highlighted = null;
  ui.view = 'home';
  ui.windowFocused = true;
  flushSync();
});
afterEach(() => vi.useRealTimers());

describe('지금 방송 줄', () => {
  it('제목의 방향 제어·보이지 않는 글자를 지우고 따로 가둔다. 녹화 카드의 제목도 같다', () => {
    setLive(onAir({ title: '겨울\u202E밤\u200B 방송' }));
    library.records = [recorded(1, { title: '지난\u202E 방송' })];
    render(LiveTab);
    expect(row().querySelector('strong bdi')?.textContent).toBe('겨울밤 방송');
    expect(document.querySelector('article [id$="-title"]')?.textContent).toBe('지난 방송');
    put(rec(3, { title: '녹화\u202E 중' }));
    fill();
    expect(row().querySelector('strong bdi')?.textContent).toBe('녹화 중');
  });

  it('[녹화하기]를 누르면 바로 넣고, 초점은 [녹화 마치기]로 가서 녹화가 시작돼도 남는다', async () => {
    render(LiveTab);
    await user.click(button(t('card.live.start')));
    await waitFor(() => expect(button(t('action.stopRecording'))).toHaveFocus());
    expect(api.enqueue).toHaveBeenCalledTimes(1);
    expect(within(row()).queryByText(t('live.now.wait.body'))).toBeNull();
    put(recording(50));
    flushSync();
    expect(button(t('action.stopRecording'))).toHaveFocus();
  });

  it('자리가 없어 [녹화 대기]를 누르면 초점은 [취소]로 간다', async () => {
    fill();
    render(LiveTab);
    await user.click(button(t('live.now.queue')));
    const cancel = await screen.findByRole('button', { name: t('a11y.cancelLive', { title: '지금 하는 방송' }) });
    expect(api.enqueue).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveFocus();
    expect(within(row()).getByText(t('live.now.wait.body'))).toBeInTheDocument();
  });

  it('[취소]하면 새로 생긴 [녹화 대기]로, 그새 방송이 끝났으면 줄로 초점이 간다', async () => {
    fill();
    put(rec(3));
    render(LiveTab);
    await user.click(button(t('a11y.cancelLive', { title: '지금 하는 방송' })));
    await waitFor(() => expect(button(t('live.now.queue'))).toHaveFocus());

    put(rec(4));
    channels.live = null;
    flushSync();
    await user.click(button(t('a11y.cancelLive', { title: '지금 하는 방송' })));
    await waitFor(() => expect(row()).toHaveFocus());
  });

  it('단추가 저절로 사라지면 초점이 그 단추에 있었을 때만 줄로 옮긴다', async () => {
    put(recording());
    render(LiveTab);
    button(t('action.stopRecording')).focus();
    put(recording(1, { status: 'pausing' }));
    flushSync();
    expect(row()).toHaveFocus();
    expect(within(row()).queryByRole('button')).toBeNull();

    (document.activeElement as HTMLElement).blur();
    put(recording());
    flushSync();
    put(recording(1, { status: 'pausing' }));
    flushSync();
    expect(document.body).toHaveFocus();
  });

  it('녹화가 저절로 끝나 [녹화하기]로 바뀌면 그 단추가 아니라 줄에 초점을 둔다', () => {
    put(recording());
    render(LiveTab);
    button(t('action.stopRecording')).focus();
    put(rec(1, { status: 'completed' }));
    flushSync();
    expect(button(t('card.live.start'))).not.toHaveFocus();
    expect(row()).toHaveFocus();
  });

  it('받은 것이 있으면 [녹화 마치기]는 확인 창을 먼저 연다', async () => {
    put(recording());
    render(LiveTab);
    await user.click(button(t('action.stopRecording')));
    expect(jobs.stopConfirm?.id).toBe(1);
    expect(api.stopJob).not.toHaveBeenCalled();
    jobs.cancelStopConfirm();
    flushSync();
    expect(button(t('action.stopRecording'))).toHaveFocus();
  });

  it('아직 줄 서 있는 녹화의 [녹화 마치기]는 목록에서 뺀다', async () => {
    put(rec(1));
    render(LiveTab);
    await user.click(button(t('action.stopRecording')));
    expect(api.removeJob).toHaveBeenCalledWith(1);
    expect(api.stopJob).not.toHaveBeenCalled();
    await waitFor(() => expect(row()).toHaveFocus());
  });

  it('확인 없이 마친 뒤에는 다른 곳에서 연 확인 창이 닫혀도 초점을 가져오지 않는다', async () => {
    put(rec(1, { status: 'running' }));
    render(LiveTab);
    await user.click(button(t('action.stopRecording')));
    expect(api.stopJob).toHaveBeenCalledWith(1);
    put(rec(1, { status: 'failed', error: err('nothingRecorded') }));
    flushSync();
    put(recording(2));
    flushSync();
    (document.activeElement as HTMLElement).blur();
    // 아래 막대에서 연 창
    await jobs.act(2, 'stop');
    flushSync();
    jobs.cancelStopConfirm();
    flushSync();
    await new Promise((r) => setTimeout(r, 60));
    expect(document.body).toHaveFocus();
  });

  it('확인 창이 열린 사이 방송이 끝나면 줄로 초점이 간다', async () => {
    put(recording());
    render(LiveTab);
    await user.click(button(t('action.stopRecording')));
    (document.activeElement as HTMLElement).blur();
    put(rec(1, { status: 'completed' }));
    jobs.cancelStopConfirm();
    await waitFor(() => expect(row()).toHaveFocus());
  });

  it('조회에 실패하면 [다시 시도]가 있고, 누른 결과를 읽는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    channels.liveError = err('network');
    render(LiveTab);
    expect(within(row()).getByText(t('live.now.failed'))).toBeInTheDocument();
    await user.click(button(t('action.retry')));
    await waitFor(() => expect(row()).toHaveFocus());
    expect(button(t('card.live.start'))).toBeInTheDocument();
    expect(say).toHaveBeenLastCalledWith(`${t('live.now.on')}, 지금 하는 방송`);
  });

  it('시작하지 못하면 까닭을 줄에 적고 읽으며, 초점은 단추에 남는다', async () => {
    const alert = vi.spyOn(announcer, 'alert');
    api.checkOutput.mockRejectedValue(err('network'));
    render(LiveTab);
    await user.click(button(t('card.live.start')));
    const c = errorCopy(err('network'), { place: 'resolve' });
    expect(await within(row()).findByText(c.title)).toBeInTheDocument();
    expect(alert).toHaveBeenCalledExactlyOnceWith(`${c.title}. ${c.body}`);
    expect(button(t('card.live.start'))).toHaveFocus();
  });

  it.each([
    [false, 'input'],
    [true, 'switch'],
  ] as const)('성인 방송의 [설정 열기]는 로그인 정보 칸으로 간다(저장됨 %s)', async (saved, focus) => {
    setLive(onAir({ adult: true }));
    settings.dto = settingsDto({ naverCookiesSaved: saved });
    render(LiveTab);
    await user.click(button(t('live.now.adult.action')));
    expect([ui.view, ui.openCookieSection, ui.cookieFocus]).toEqual(['settings', true, focus]);
  });

  it('맡은 채널에는 글만 있고 방송 상태를 묻지 않는다', () => {
    channels.current = { channelId: OTHER_CHANNEL_ID, channelName: '맡은 채널', own: false, photo: null };
    channels.live = null;
    channels.liveCheckedAt = null;
    render(LiveTab);
    expect(row()).toHaveTextContent(t('live.editor.title'));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(t('live.recorded.empty'))).toBeNull();
    ui.windowFocused = false;
    flushSync();
    ui.windowFocused = true;
    flushSync();
    expect(api.channelLiveStatus).not.toHaveBeenCalled();
  });

  it('기다리던 방송이 끝나 시작하지 못했으면 줄 아래에 적는다', () => {
    setLive(offAir);
    put(rec(1, { status: 'failed', error: err('notLive') }));
    render(LiveTab);
    expect(screen.getByText(t('live.now.missed'))).toBeInTheDocument();
    drop(1);
    flushSync();
    expect(screen.queryByText(t('live.now.missed'))).toBeNull();
  });

  it('확인하는 중이라는 글은 300ms 뒤에 나온다', () => {
    vi.useFakeTimers();
    channels.live = null;
    channels.liveCheckedAt = null;
    api.channelLiveStatus.mockReturnValue(new Promise(() => {}));
    render(LiveTab);
    expect(row()).toHaveTextContent('');
    expect(screen.queryByText(t('live.now.checking'))).toBeNull();
    vi.advanceTimersByTime(301);
    flushSync();
    expect(screen.getByText(t('live.now.checking'))).toBeInTheDocument();
  });

  it('창이 앞으로 오면 30초가 지났을 때만 다시 묻는다', () => {
    render(LiveTab);
    const back = () => {
      ui.windowFocused = false;
      flushSync();
      ui.windowFocused = true;
      flushSync();
    };
    back();
    expect(api.channelLiveStatus).not.toHaveBeenCalled();
    channels.liveCheckedAt = Date.now() - 31_000;
    back();
    expect(api.channelLiveStatus).toHaveBeenCalledTimes(1);
  });
});

describe('녹화한 방송', () => {
  const cardOf = (title: string) => screen.getByText(title, { selector: '[id$="-title"]' }).closest('article')!;

  it('없으면 여기에 모인다고 알리고, 기록을 못 읽었으면 그 말을 하지 않는다', () => {
    render(LiveTab);
    expect(screen.getByText(t('live.recorded.empty'))).toBeInTheDocument();
    library.records = null;
    flushSync();
    expect(screen.queryByText(t('live.recorded.empty'))).toBeNull();
    put(cut());
    flushSync();
    expect(screen.getByRole('heading', { level: 2, name: t('live.recorded.title') })).toBeInTheDocument();
  });

  it('정리하고 나면 빈 제목은 종류로 부른다', () => {
    library.records = [recorded(1, { title: '\u200B' })];
    render(LiveTab);
    expect(cardOf(t('kind.live'))).toBeInTheDocument();
    expect(button(`${t('kind.live')}, ${revealLabel(platform.os)}`)).toBeInTheDocument();
  });

  it('찾는 말에 맞는 카드가 없으면 줄만 그린다(그 화면은 홈이 그린다)', () => {
    library.records = [recorded(1)];
    home.query = '없는 말';
    render(LiveTab);
    expect(row()).toBeInTheDocument();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByText(t('live.recorded.empty'))).toBeNull();
  });

  it('카드를 누르면 파일이 있는 폴더를 연다. 그새 없어졌으면 다시 확인해 카드가 말한다', async () => {
    library.records = [recorded(1)];
    render(LiveTab);
    const open = button(`녹화 1, ${revealLabel(platform.os)}`);
    await user.click(open);
    expect(api.revealLibraryFile).toHaveBeenCalledWith(1);
    api.revealLibraryFile.mockRejectedValue(err('fileMissing'));
    states[1] = 'missing';
    await user.click(open);
    expect(await screen.findByText(t('file.notFound'))).toBeInTheDocument();
    expect(toasts.items).toHaveLength(0);
  });

  it('파일에서 뽑은 장면보다 이어진 다시보기의 그림이 먼저다', () => {
    const frame = 'thumb://localhost/f/1?v=a';
    library.records = [recorded(1, { linkedVideo: 77, thumb: frame }), recorded(2, { linkedVideo: 77, thumb: 'thumb://localhost/l/5?v=a' })];
    channels.videos = { channelId: MY_CHANNEL_ID, videos: [{ videoNo: 77, thumbnail: 'thumb://localhost/v/77' }] } as unknown as typeof channels.videos;
    render(LiveTab);
    expect(cardOf('녹화 1').querySelector('img')).toHaveAttribute('src', 'thumb://localhost/v/77');
    expect(cardOf('녹화 2').querySelector('img')).toHaveAttribute('src', 'thumb://localhost/l/5?v=a');
  });

  it.each(['missing', 'different'] as const)('파일이 %s면 그 단추만 있고 파일 창을 연다', async (state) => {
    states[1] = state;
    library.records = [recorded(1)];
    const openFile = vi.spyOn(files, 'openFile');
    render(LiveTab);
    const pick = await screen.findByRole('button', { name: `${t(state === 'missing' ? 'file.notFound' : 'file.different')}, ${t('file.pick')}, 녹화 1` });
    expect(within(cardOf('녹화 1')).getAllByRole('button')).toEqual([pick]);
    await user.click(pick);
    const [ids, opts] = openFile.mock.calls[0];
    expect(ids).toEqual([1]);
    expect(opts?.opener).toBe(pick);
    expect(opts?.returnTo?.()).toBe(cardOf('녹화 1'));
  });

  it('단추가 없는 카드에는 단추 자리도 두지 않는다(격자의 줄 사이가 벌어진다)', () => {
    library.records = [recorded(1)];
    put(cut(5));
    render(LiveTab);
    expect(cardOf('녹화 1').querySelector('.extra')).toBeNull();
    expect(cardOf('끊긴 방송').querySelector('.extra')).not.toBeNull();
  });

  it('드라이브가 없으면 글만 있다', async () => {
    states[1] = 'driveMissing';
    library.records = [recorded(1, { drive: 'E:' })];
    render(LiveTab);
    // 문제가 아니다: 영상 카드·내 파일처럼 회색 글이고 경고 그림이 없다(ADR-0808)
    const note = (await screen.findByText(t('file.drive', { drive: 'E:' }))).closest('.note-line')!;
    expect(note).toHaveAttribute('data-tone', 'plain');
    expect(note.querySelector('svg')).toBeNull();
    expect(within(cardOf('녹화 1')).queryByRole('button')).toBeNull();
  });

  it('끊긴 녹화의 [녹화 마치기]는 바로 저장하고, 기록 카드로 바뀌어도 초점이 그 카드에 남는다', async () => {
    api.resumeJob.mockImplementation(async (id) => void put(cut(id, { status: 'running' })));
    put(cut());
    render(LiveTab);
    const card = cardOf('끊긴 방송');
    expect(card).toHaveTextContent(t('job.live.interrupted'));
    await user.click(within(card).getByRole('button', { name: `${t('action.stopRecording')} 끊긴 방송` }));
    expect(jobs.stopConfirm).toBeNull();
    expect(api.resumeJob).toHaveBeenCalledWith(1, false);
    flushSync();
    expect(card).toHaveFocus();
    expect(card).toHaveTextContent(t('job.live.stopping'));
    expect(within(card).queryByRole('button')).toBeNull();
    put(rec(1, { title: '끊긴 방송', status: 'completed', recordingStartedAt: 100 }));
    flushSync();
    library.records = [recorded(9, { jobId: 1, title: '끊긴 방송' })];
    flushSync();
    expect(cardOf('끊긴 방송')).toBe(card);
    expect(card).toHaveFocus();
    expect(within(card).getByRole('button')).toBeInTheDocument();
  });

  it('마무리를 기다리면 대기 중, 실패했으면 까닭을 적고 다시 마칠 수 있다', () => {
    put(cut(1, { status: 'queued' }));
    put(cut(2, { title: '못 마친 방송', status: 'failed', error: err('diskFull') }));
    render(LiveTab);
    expect(cardOf('끊긴 방송')).toHaveTextContent(t('job.status.queued'));
    const card = cardOf('못 마친 방송');
    expect(card).toHaveTextContent(errorCopy(err('diskFull'), { place: 'job' }).title);
    expect(within(card).getByRole('button')).toBeInTheDocument();
  });

  it('영상 카드에서 온 녹화에 초점과 테두리를 두고, 초점이 떠나면 테두리를 없앤다', async () => {
    library.records = [recorded(1), recorded(2, { linkedVideo: 77, broadcastAt: '2026-12-01 20:00:00' })];
    render(LiveTab);
    live.reveal(77);
    const card = cardOf('녹화 2');
    await waitFor(() => expect(card).toHaveFocus());
    expect(card).toHaveAttribute('data-highlighted');
    // 카드 안에서 옮기는 것은 떠난 것이 아니다
    within(card).getByRole('button').focus();
    flushSync();
    expect(card).toHaveAttribute('data-highlighted');
    await fireEvent.focusOut(within(card).getByRole('button'), { relatedTarget: null });
    expect(card).toHaveAttribute('data-highlighted');
    within(cardOf('녹화 1')).getByRole('button').focus();
    flushSync();
    expect(card).not.toHaveAttribute('data-highlighted');
  });

  it('초점이 카드에 있는 채 다른 화면에 다녀오면 테두리는 없다', async () => {
    library.records = [recorded(2, { linkedVideo: 77 })];
    const first = render(LiveTab);
    live.reveal(77);
    await waitFor(() => expect(cardOf('녹화 2')).toHaveFocus());
    first.unmount();
    render(LiveTab);
    expect(cardOf('녹화 2')).not.toHaveAttribute('data-highlighted');
  });

  it('작업 목록을 읽기 전에는 녹화한 방송이 없다고 하지 않는다', () => {
    jobs.ready = false;
    render(LiveTab);
    expect(screen.queryByText(t('live.recorded.empty'))).toBeNull();
    jobs.ready = true;
    flushSync();
    expect(screen.getByText(t('live.recorded.empty'))).toBeInTheDocument();
  });

  it('진행률이 올 때마다 파일을 다시 확인하지 않는다', async () => {
    put(recording(8));
    library.records = [recorded(1)];
    render(LiveTab);
    await waitFor(() => expect(api.checkLibraryFiles).toHaveBeenCalledTimes(1));
    for (let i = 0; i < 3; i++) {
      jobs.state = applyEvent(jobs.state, { type: 'progress', id: 8, progress: liveProg({ bytes: i }) });
      flushSync();
    }
    await new Promise((r) => setTimeout(r));
    expect(api.checkLibraryFiles).toHaveBeenCalledTimes(1);
  });
});
