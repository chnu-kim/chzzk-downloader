// 채널 메뉴(계약 30 가-2)
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { channelClips, channelVideos, MINE, THEIRS } from '../../../test/channelFixtures';
import { settingsDto } from '../../../test/fixtures';
import { signedInAs } from '../../../test/jobFixtures';
import type { AuthStatusDto } from '../../bindings';
import { t } from '../../copy/ko';

vi.mock('../../api', () => ({
  clipboardLink: vi.fn(async () => null),
  editorsList: vi.fn(async () => ({})),
  listChannels: vi.fn(),
  listChannelVideos: vi.fn(),
  listChannelClips: vi.fn(),
  channelLiveStatus: vi.fn(),
  linkChannelLibrary: vi.fn(async () => 0),
}));
const api = await import('../../api');
const { default: AppHeader } = await import('./AppHeader.svelte');
const { announcer } = await import('../../stores/announce.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { channels } = await import('../../stores/channels.svelte');
const { home } = await import('../../stores/home.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { ui } = await import('../../stores/ui.svelte');

const DELEGATED = t('account.delegated', { name: THEIRS.channelName });
const now = () => Date.now() / 1000;
const show = (over: Partial<AuthStatusDto> = {}) => {
  auth.status = { ...signedInAs(MINE.channelId), channelName: MINE.channelName, delegationsCheckedAt: now(), ...over };
  return render(AppHeader, { view: ui.view, locked: false, onsettings: () => {}, onback: () => {} });
};
const button = () => document.querySelector<HTMLElement>('[data-account-button]')!;
const open = async () => {
  await fireEvent.click(button());
  await tick();
  return screen.getByRole('menu', { name: t('account.channels') });
};

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(api.listChannels).mockResolvedValue([MINE, THEIRS]);
  vi.mocked(api.listChannelVideos).mockImplementation(async (id) => channelVideos([1], { channelId: id }));
  vi.mocked(api.listChannelClips).mockImplementation(async (id) => channelClips([], { channelId: id }));
  vi.mocked(api.channelLiveStatus).mockImplementation(async (channelId) => ({ channelId, live: null }));
  settings.dto = settingsDto();
  channels.reset();
  await channels.load();
  ui.goHome();
  home.reset();
  home.tab = 'videos';
});
afterEach(() => {
  vi.restoreAllMocks();
  void toasts.clear();
});

describe('채널 메뉴', () => {
  it('단추는 지금 채널이고, 열면 지금 채널에 초점과 체크가 있다', async () => {
    show();
    expect(button()).toHaveAccessibleName(MINE.channelName);
    expect(button()).toHaveAttribute('data-guide', 'account');
    const menu = await open();
    const group = within(menu).getByRole('group', { name: t('common.channel') });
    expect(within(group).getAllByRole('menuitemradio').map((e) => [e.querySelector('.menu-item-text')?.textContent, e.getAttribute('aria-checked')])).toEqual([
      [MINE.channelName, 'true'],
      [DELEGATED, 'false'],
    ]);
    await waitFor(() => expect(within(group).getByRole('menuitemradio', { name: MINE.channelName })).toHaveFocus());
    expect(within(menu).getAllByRole('menuitem').map((e) => e.textContent?.trim())).toEqual([t('account.logout')]);
  });

  it('다른 채널을 고르면 거르기·찾는 말이 비고 탭은 남으며 초점은 단추다', async () => {
    const say = vi.spyOn(announcer, 'say');
    show();
    home.setTab('clips');
    home.setFilter('none');
    home.query = '사과';
    await open();
    await fireEvent.click(screen.getByRole('menuitemradio', { name: DELEGATED }));
    expect(channels.current).toEqual(THEIRS);
    expect([home.tab, home.filter, home.query]).toEqual(['clips', 'all', '']);
    expect(say).toHaveBeenCalledWith(t('home.switched', { name: THEIRS.channelName }));
    await waitFor(() => expect(button()).toHaveFocus());
    expect(button()).toHaveAccessibleName(DELEGATED);
  });

  it('지금 채널을 다시 고르면 다시 불러오지 않고 닫힌다', async () => {
    show();
    vi.mocked(api.listChannelVideos).mockClear();
    home.query = '사과';
    await open();
    await userEvent.setup().keyboard('{Enter}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(api.listChannelVideos).not.toHaveBeenCalled();
    expect(home.query).toBe('사과');
    expect(button()).toHaveFocus();
  });

  it('내 파일에서 고르면 홈으로 간다', async () => {
    ui.view = 'files';
    show();
    await open();
    await fireEvent.click(screen.getByRole('menuitemradio', { name: MINE.channelName }));
    expect(ui.view).toBe('home');
    await waitFor(() => expect(button()).toHaveFocus());
  });

  it('열 때 1분이 지났으면 맡은 채널을 한 번 다시 묻고, 실패해도 조용하다', async () => {
    vi.mocked(api.editorsList).mockRejectedValue({ code: 'network' });
    show({ delegationsCheckedAt: now() - 61 });
    expect(api.editorsList).not.toHaveBeenCalled();
    await open();
    expect(api.editorsList).toHaveBeenCalledTimes(1);
    expect(toasts.visible).toHaveLength(0);
  });

  it('방금 확인했거나 오프라인이면 묻지 않는다. 오프라인이면 [다시 연결]이 있다', async () => {
    const { unmount } = show();
    await open();
    expect(api.editorsList).not.toHaveBeenCalled();
    expect(screen.queryByRole('menuitem', { name: t('auth.reconnect') })).toBeNull();
    unmount();
    const again = vi.spyOn(auth, 'reconnect').mockResolvedValue();
    show({ delegationsCheckedAt: null, offline: { until: 1 } as never });
    await open();
    expect(api.editorsList).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('menuitem', { name: t('auth.reconnect') }));
    expect(again).toHaveBeenCalled();
  });

  it('채널 목록을 못 읽었으면 로그인한 채널 한 줄이고, 열 때 다시 읽는다', async () => {
    channels.reset();
    vi.mocked(api.listChannels).mockClear();
    show();
    expect(button()).toHaveAccessibleName(MINE.channelName);
    await open();
    expect(api.listChannels).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getAllByRole('menuitemradio')).toHaveLength(2));
  });

  it('보던 채널의 권한이 끝나면 한 번 알리고 처음 모습으로 돌아온다', async () => {
    const push = vi.spyOn(toasts, 'push');
    show();
    home.query = '사과';
    channels.lost = true;
    await tick();
    expect(home.query).toBe('');
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(t('account.lostChannel'));
    expect(channels.lost).toBe(false);
  });
});
