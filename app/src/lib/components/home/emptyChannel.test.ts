// 영상·클립이 없는 채널(계약 50 §3).
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { channelClips, MINE } from '../../../test/channelFixtures';
import { err } from '../../../test/jobFixtures';
import type { ChannelClipsDto } from '../../bindings';
import { t } from '../../copy/ko';

vi.mock('../../api', () => ({ listChannelClips: vi.fn(), listChannelVideos: vi.fn() }));
const api = await import('../../api');
const { default: EmptyChannel } = await import('./EmptyChannel.svelte');
const { channels } = await import('../../stores/channels.svelte');
const { home } = await import('../../stores/home.svelte');

beforeEach(() => {
  vi.clearAllMocks();
  channels.reset();
  channels.current = MINE;
  home.tab = 'videos';
});

describe('영상 탭', () => {
  it.each<[string, () => void, string | null]>([
    ['불러오는 중', () => (channels.clipsLoading = true), null],
    ['불러오기 실패', () => (channels.clipsError = err('network')), null],
    ['클립 0개', () => (channels.clips = channelClips([])), null],
    ['모두 받았다', () => (channels.clips = channelClips(['A', 'B'])), t('guide.empty.clips', { n: '2' })],
    ['다음 쪽이 있다', () => (channels.clips = channelClips(['A'], { nextCursor: 'next' as unknown as ChannelClipsDto['nextCursor'] })), t('guide.empty.clipsMore')],
    ['치지직이 다 주지 않았다', () => (channels.clips = channelClips(['A'], { truncated: true })), t('guide.empty.clipsMore')],
  ])('클립 %s', (_, set, label) => {
    set();
    render(EmptyChannel, { tab: 'videos' });
    expect(screen.getByRole('heading', { level: 2, name: t('guide.empty.videos.title') })).toBeInTheDocument();
    expect(screen.getByText(t('guide.empty.videos.note'))).toBeInTheDocument();
    expect(screen.queryByRole('button')?.textContent?.trim() ?? null).toBe(label);
    // 읽기만 한다
    expect(api.listChannelClips).not.toHaveBeenCalled();
  });

  it('누르면 클립 탭의 맨 위로 가고 초점은 그 탭이다', async () => {
    const bar = document.createElement('div');
    bar.className = 'home-ctl';
    bar.innerHTML = '<button data-tab="clips">클립</button>';
    document.body.append(bar);
    channels.clips = channelClips(['A']);
    home.scroll.clips = 300;
    render(EmptyChannel, { tab: 'videos' });
    await fireEvent.click(screen.getByRole('button', { name: t('guide.empty.clips', { n: '1' }) }));
    expect([home.tab, home.scroll.clips]).toEqual(['clips', 0]);
    await waitFor(() => expect(bar.firstElementChild).toHaveFocus());
    bar.remove();
  });
});

it('클립 탭은 제목과 한 줄뿐이다', () => {
  channels.clips = channelClips(['A']);
  render(EmptyChannel, { tab: 'clips' });
  expect(screen.getByRole('heading', { level: 2, name: t('home.empty.clips.title') })).toBeInTheDocument();
  expect(screen.getByText(t('home.empty.clips.note'))).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
});
