// 웹 화면의 [VOD 클립 다운로더로 열기](ADR-1001)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { channelClips, channelVideos, MINE, THEIRS } from '../../test/channelFixtures';
import { signedInAs } from '../../test/jobFixtures';
import { t } from '../copy/ko';

vi.mock('../api', () => ({
  takeOpenChannel: vi.fn(),
  editorsList: vi.fn(),
  listChannels: vi.fn(),
  listChannelVideos: vi.fn(),
  listChannelClips: vi.fn(),
  channelLiveStatus: vi.fn(),
  linkChannelLibrary: vi.fn(async () => 0),
}));
const api = vi.mocked(await import('../api'));
const { announcer } = await import('./announce.svelte');
const { auth } = await import('./auth.svelte');
const { channels } = await import('./channels.svelte');
const { home } = await import('./home.svelte');
const { openLinkedChannel } = await import('./openChannel');
const { modalLayer } = await import('../components/ui/modalLayer');
const { ui } = await import('./ui.svelte');

const say = vi.spyOn(announcer, 'say');

beforeEach(async () => {
  vi.clearAllMocks();
  channels.reset();
  api.editorsList.mockResolvedValue({} as never);
  api.listChannelVideos.mockImplementation(async (id) => channelVideos([1], { channelId: id }));
  api.listChannelClips.mockImplementation(async (id) => channelClips(['a'], { channelId: id }));
  api.channelLiveStatus.mockImplementation(async (channelId) => ({ channelId, live: null }));
  api.takeOpenChannel.mockResolvedValue(THEIRS.channelId);
  auth.status = signedInAs(MINE.channelId);
  api.listChannels.mockResolvedValue([MINE]);
  await channels.load();
  ui.goHome();
});

describe('웹에서 넘긴 채널', () => {
  it('서버에 맡은 채널을 먼저 묻고, 새로 생긴 그 채널로 바꾼 뒤 알린다', async () => {
    api.editorsList.mockImplementation(async () => {
      api.listChannels.mockResolvedValue([MINE, THEIRS]);
      return {} as never;
    });
    home.query = '찾던 말';
    ui.goSettings();
    await openLinkedChannel();
    expect(channels.current?.channelId).toBe(THEIRS.channelId);
    expect(home.query).toBe('');
    expect(ui.view).toBe('home');
    expect(say).toHaveBeenCalledWith(t('home.switched', { name: THEIRS.channelName }));
  });

  it('읽는 사이에 App이 목록을 다시 읽어도 그 채널로 바뀐다', async () => {
    api.editorsList.mockImplementation(async () => {
      api.listChannels.mockResolvedValue([MINE, THEIRS]);
      setTimeout(() => void channels.load());
      return {} as never;
    });
    let first = true;
    api.listChannels.mockImplementation(async () => {
      if (first) {
        first = false;
        await new Promise((r) => setTimeout(r, 20));
      }
      return [MINE, THEIRS];
    });
    await openLinkedChannel();
    expect(channels.current?.channelId).toBe(THEIRS.channelId);
    expect(channels.lost).toBe(false);
  });

  it('내 목록에 없는 채널이면 아무것도 바꾸지 않는다', async () => {
    ui.goSettings();
    await openLinkedChannel();
    expect(channels.current?.channelId).toBe(MINE.channelId);
    expect(ui.view).toBe('settings');
    expect(say).not.toHaveBeenCalled();
  });

  it('이미 그 채널이면 거르기와 찾기를 그대로 둔다', async () => {
    api.takeOpenChannel.mockResolvedValue(MINE.channelId);
    home.query = '찾던 말';
    await openLinkedChannel();
    expect(home.query).toBe('찾던 말');
    expect(say).not.toHaveBeenCalled();
  });

  it('로그인 전에는 가져가지 않는다', async () => {
    auth.status = { ...signedInAs(MINE.channelId), state: 'signedOut' };
    await openLinkedChannel();
    expect(api.takeOpenChannel).not.toHaveBeenCalled();
  });

  it('다운로드 창이나 대화상자가 떠 있으면 닫힌 뒤에 바꾼다', async () => {
    api.listChannels.mockResolvedValue([MINE, THEIRS]);
    const close = modalLayer(document.createElement('div'));
    await openLinkedChannel();
    await openLinkedChannel();
    expect(api.takeOpenChannel).not.toHaveBeenCalled();
    close();
    await vi.waitFor(() => expect(channels.current?.channelId).toBe(THEIRS.channelId));
    expect(api.takeOpenChannel).toHaveBeenCalledTimes(1);
  });

  it('서버나 목록을 못 읽으면 지금 화면 그대로다', async () => {
    api.editorsList.mockRejectedValue({ code: 'network' });
    api.listChannels.mockRejectedValue({ code: 'network' });
    await openLinkedChannel();
    expect(channels.current?.channelId).toBe(MINE.channelId);
  });
});
