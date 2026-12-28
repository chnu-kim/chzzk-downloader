// 설정 › 정보의 '화면 안내' 줄(계약 50 §4): 둘러보기를 다시 켜는 다섯 경우.
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { channelVideos, MINE } from '../../../test/channelFixtures';
import { settingsDto } from '../../../test/fixtures';
import { err } from '../../../test/jobFixtures';
import { t } from '../../copy/ko';

vi.mock('../../api', async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(real).map(([k, v]) => [k, typeof v === 'function' ? vi.fn() : v]));
});
const { default: AboutSection } = await import('./AboutSection.svelte');
const { channels } = await import('../../stores/channels.svelte');
const { guide } = await import('../../stores/guide.svelte');
const { library } = await import('../../stores/library.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { ui } = await import('../../stores/ui.svelte');

beforeEach(() => {
  guide.stop();
  settings.dto = settingsDto();
  library.records = [];
  channels.reset();
  channels.list = [MINE];
  channels.current = MINE;
  ui.view = 'settings';
});
const show = () => {
  render(AboutSection, { onerror: () => {} });
  return screen.getByRole('button', { name: t('guide.start') });
};

describe('누를 수 있다', () => {
  it.each<[string, () => void]>([
    ['영상이 있는 채널', () => (channels.videos = channelVideos([1]))],
    ['목록을 불러오는 중', () => {}],
    ['저장해 둔 목록에 영상이 있다', () => ((channels.videos = channelVideos([1])), (channels.videosError = err('network')))],
  ])('%s', async (_, set) => {
    set();
    const button = show();
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).toHaveAccessibleDescription(`${t('guide.settings.title')} ${t('guide.settings.help')}`);
    await fireEvent.click(button);
    expect(ui.view).toBe('home');
    expect(guide.touring).toBe(true);
  });
});

describe('흐리게 두고 까닭을 말한다', () => {
  it.each<[string, () => void]>([
    ['영상이 없다', () => (channels.videos = channelVideos([]))],
    ['목록을 못 불러왔다', () => (channels.videosError = err('network'))],
  ])('%s', async (_, set) => {
    set();
    const button = show();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(`${t('guide.settings.title')} ${t('guide.settings.blocked.help')}`);
    await fireEvent.click(button);
    expect(ui.view).toBe('settings');
    expect(guide.touring).toBe(false);
  });
});

it('채널 목록이 비면(로그인 없는 빌드) 줄이 없다', () => {
  channels.list = [];
  render(AboutSection, { onerror: () => {} });
  expect(screen.queryByText(t('guide.settings.title'))).toBeNull();
});
