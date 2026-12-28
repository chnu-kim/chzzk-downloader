// 처음 안내의 화면: 카드, 말풍선의 초점·Esc·Tab, 창 안팎으로 옮기기, 닉네임 말풍선, 마침 띠(계약 50 (다)).
// 실제 배치는 웹 E2E(guide.spec.ts)와 ui/callout.test.ts가 본다.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { channelVideos, MINE, THEIRS } from '../../../test/channelFixtures';
import { resolved, settingsDto, vodResolved } from '../../../test/fixtures';
import { signedInAs } from '../../../test/jobFixtures';
import type { AppInfo } from '../../bindings';
import { t } from '../../copy/ko';

vi.mock('../../api', () => ({
  updateSettings: vi.fn(async () => settingsDto()),
  getSettings: vi.fn(async () => settingsDto()),
  resolve: vi.fn(),
  cancelResolve: vi.fn(async () => null),
  checkLibraryFiles: vi.fn(async () => []),
}));
const api = await import('../../api');
const { default: GuideLayer } = await import('./GuideLayer.svelte');
const { default: ModalWindow } = await import('../ui/ModalWindow.svelte');
const { createRawSnippet } = await import('svelte');
const { announcer } = await import('../../stores/announce.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { channels } = await import('../../stores/channels.svelte');
const { download } = await import('../../stores/download.svelte');
const { guide } = await import('../../stores/guide.svelte');
const { home } = await import('../../stores/home.svelte');
const { emptyJobs } = await import('../../stores/jobs.apply');
const { jobs } = await import('../../stores/jobs.svelte');
const { library } = await import('../../stores/library.svelte');
const { resolver } = await import('../../stores/resolve.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { ui } = await import('../../stores/ui.svelte');

/** 안내가 짚는 것만 있는 홈 */
const PAGE = `<div class="topbar"><input id="url"><button data-guide="account" data-account-button aria-expanded="false">내 채널</button></div>
<main class="main"><article class="card" data-guide="card" data-status="full"><button data-card-title>받은 영상</button></article>
<article class="card" data-guide="card" data-status="none"><button data-card-title>새 영상</button></article></main>`;
/** 다운로드 창의 안 */
const FORM = `<div><div class="segmented"><button>영상 전체</button><button data-guide="range">구간</button></div>
<div data-timeline><div class="handle" data-side="start" data-guide="handle" role="slider" tabindex="0" aria-valuenow="0"><span class="face"></span></div>
<div class="handle" data-side="end" role="slider" tabindex="0" aria-valuenow="9"><span class="face"></span></div></div></div>`;

let page: HTMLElement;
const el = (s: string) => document.querySelector<HTMLElement>(s)!;
const box = () => document.querySelector<HTMLElement>('.callout');
const layer = () => el('[data-guide-layer]');
const heading = () => box()?.querySelector('h2')?.textContent;
const at = (title: Parameters<typeof t>[0]) => waitFor(() => expect(heading()).toBe(t(title)));
const button = (name: Parameters<typeof t>[0]) => within(layer()).getByRole('button', { name: t(name) });
const key = (k: string, over = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...over });

/** 다운로드 창을 연 것처럼: 스토어와 창의 껍데기 */
async function openWindow(view = vodResolved()) {
  const win = render(ModalWindow, { labelledby: 'x', size: 'wide', opener: null, onclose: () => {}, children: createRawSnippet(() => ({ render: () => FORM })) });
  download.openResolved(view);
  ui.downloadOpen = true;
  flushSync();
  return win;
}
async function closeWindow(win: { unmount: () => void }) {
  download.close();
  flushSync();
  win.unmount();
  ui.downloadOpen = false;
  flushSync();
}
async function start() {
  render(GuideLayer);
  guide.openTour();
  await at('guide.video.title');
}

beforeEach(() => {
  vi.clearAllMocks();
  page = document.createElement('div');
  page.innerHTML = PAGE;
  document.body.append(page);
  auth.status = signedInAs(MINE.channelId);
  settings.dto = settingsDto();
  settings.info = { platform: 'windows', legacyCandidate: null, autoResumeSettling: false, features: { auth: true, crashReport: false } } as unknown as AppInfo;
  jobs.ready = true;
  jobs.state = emptyJobs();
  library.records = [];
  channels.reset();
  channels.list = [MINE, THEIRS];
  channels.current = MINE;
  channels.videos = channelVideos([2, 1]);
  home.tab = 'videos';
  home.reset();
  ui.view = 'home';
  ui.downloadOpen = false;
  ui.urlTarget = { focus: () => el('#url').focus(), paste: () => {} };
});
afterEach(() => {
  download.close({ quiet: true });
  resolver.close();
  page.remove();
  ui.urlTarget = null;
  vi.restoreAllMocks();
});

// 스토어 하나를 함께 쓴다: 답한 것은 이 파일이 끝날 때까지 남으므로 카드 시험은 카드만 따로 그린다
describe('카드', () => {
  const show = async (kind: 'installed' | 'updated') => {
    const { default: GuideCard } = await import('./GuideCard.svelte');
    guide.card = kind;
    const view = render(GuideCard, { kind });
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toHaveFocus());
    return { dialog, view };
  };

  it.each(['installed', 'updated'] as const)('%s: 글과 두 단추, 첫 초점은 카드', async (kind) => {
    const { dialog } = await show(kind);
    expect(dialog).toHaveAccessibleName(t(`guide.${kind}.title`));
    expect(dialog).toHaveAccessibleDescription(t(`guide.${kind}.body`));
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([t('common.close'), t('guide.start')]);
    expect(within(dialog).queryByRole('img')).toBeNull();
  });

  it('Tab은 두 단추 사이를 돌고, 막을 눌러도 그대로다', async () => {
    const { dialog } = await show('updated');
    const user = userEvent.setup();
    const [close, tour] = within(dialog).getAllByRole('button');
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(tour).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.click(el('.scrim'));
    expect(guide.card).toBe('updated');
    expect(close).toHaveFocus();
  });

  it('Esc는 닫기이고, 닫히면 초점은 주소 칸이다', async () => {
    const close = vi.spyOn(guide, 'closeCard');
    const { view } = await show('updated');
    key('Escape');
    expect(close).toHaveBeenCalledOnce();
    view.unmount();
    await waitFor(() => expect(el('#url')).toHaveFocus());
  });
});

describe('둘러보기', () => {
  it('안 받은 영상을 짚고, 말풍선에 초점을 옮긴다', async () => {
    await start();
    expect(box()).toHaveFocus();
    expect(guide.target).toHaveAttribute('data-status', 'none');
    expect(within(box()!).getByRole('img', { name: t('guide.progress.a11y', { now: 1, total: 4 }) })).toBeInTheDocument();
    expect(el('.guide-ring')).toHaveAttribute('data-shade', 'dim');
  });

  it('짚은 카드의 상태가 바뀌어도 그대로 짚고, 빠지면 다시 고른다', async () => {
    await start();
    const card = guide.target!;
    card.removeAttribute('data-guide');
    card.dataset.status = 'part';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(guide.target).toBe(card);
    card.remove();
    await waitFor(() => expect(guide.target).toHaveTextContent('받은 영상'));
  });

  it('Tab은 짚은 것과 말풍선 사이를 돈다', async () => {
    await start();
    const round = [guide.target!.querySelector('button'), button('guide.skip'), button('guide.stop')];
    for (const stop of [...round, round[0]]) {
      key('Tab');
      expect(stop).toHaveFocus();
    }
    key('Tab', { shiftKey: true });
    expect(round[2]).toHaveFocus();
    box()!.focus();
    key('Tab', { shiftKey: true });
    expect(round[2]).toHaveFocus();
  });

  it('다른 곳으로 나간 초점의 Tab은 건드리지 않는다', async () => {
    await start();
    el('#url').focus();
    expect(key('Tab')).toBeTruthy();
  });

  it('다른 화면에 갔다 오면 같은 단계가 다시 보이고, 초점은 뺏지 않고 읽기만 한다', async () => {
    await start();
    ui.view = 'files';
    await waitFor(() => expect(box()).toBeNull());
    el('#url').focus();
    const say = vi.spyOn(announcer, 'say');
    ui.view = 'home';
    await at('guide.video.title');
    expect(el('#url')).toHaveFocus();
    expect(say).toHaveBeenCalledExactlyOnceWith(`${t('guide.video.title')}. ${t('guide.video.body')}`);
  });

  it('창이 열리면 그 안으로 옮겨 눌리고, 닫히면 body로 돌아온다', async () => {
    await start();
    const win = await openWindow();
    await at('guide.range.title');
    expect(el('.window')).toContainElement(layer());
    expect(layer().closest('[inert]')).toBeNull();
    expect(box()).toHaveFocus();
    expect(el('.guide-ring')).toHaveAttribute('data-shade', 'clear');
    await fireEvent.click(button('guide.skip'));
    await at('guide.handle.title');
    expect(box()).toHaveFocus();
    await closeWindow(win);
    await at('guide.account.title');
    expect(layer().parentElement).toBe(document.body);
    expect(box()).toHaveFocus();
  });

  it('손잡이를 누르면 고리가 숨고, 끈 뒤에는 초점을 두고 한 번만 읽는다', async () => {
    await start();
    await openWindow();
    await at('guide.range.title');
    await fireEvent.click(button('guide.skip'));
    await at('guide.handle.title');
    const handle = el('[data-guide="handle"]');
    await waitFor(() => expect(guide.target).toBe(handle));
    handle.focus();
    await fireEvent.pointerDown(handle);
    expect(document.querySelector('.guide-ring')).toBeNull();
    await fireEvent.pointerUp(handle);
    expect(document.querySelector('.guide-ring')).not.toBeNull();
    const say = vi.spyOn(announcer, 'say');
    for (const start of [60, 120]) {
      download.selection = { start, end: 600 };
      flushSync();
    }
    await at('guide.handleDone.title');
    expect(box()).toHaveTextContent('0:02:00~0:10:00');
    expect(document.querySelector('.guide-ring')).toBeNull();
    expect(handle).toHaveFocus();
    expect(say).toHaveBeenCalledOnce();
    expect(button('guide.next')).toBeInTheDocument();
  });

  it('창 안에서 Esc는 안내만 닫고 초점을 짚던 자리로 돌려준다', async () => {
    await start();
    await openWindow();
    await at('guide.range.title');
    key('Escape');
    await waitFor(() => expect(box()).toBeNull());
    expect(guide.step).toBeNull();
    expect(download.phase).toBe('ready');
    expect(el('[data-guide="range"]')).toHaveFocus();
  });

  it('홈에서 Esc는 초점을 닉네임 단추로 돌려준다', async () => {
    await start();
    key('Escape');
    expect(guide.step).toBeNull();
    expect(el('[data-guide="account"]')).toHaveFocus();
  });

  it.each<[string, () => void, object?]>([
    ['한글을 조합하는 중', () => {}, { isComposing: true }],
    ['길게 누른 Esc', () => {}, { repeat: true }],
    ['펼친 단추에 초점', () => (el('#url').setAttribute('aria-expanded', 'true'), el('#url').focus())],
    ['위에 다른 모달', () => void render(ModalWindow, { labelledby: 'y', size: 'normal', opener: null, onclose: () => {}, children: createRawSnippet(() => ({ render: () => '<p>창</p>' })) })],
  ])('%s이면 Esc를 넘긴다', async (_, before, over = {}) => {
    await start();
    before();
    flushSync();
    fireEvent.keyDown(document.body, { key: 'Escape', ...over });
    expect(guide.step).toBe('video');
  });

  it.each(['start', 'end'])('손잡이를 끄는 중의 Esc는 넘긴다(%s)', async (side) => {
    await start();
    await openWindow();
    await at('guide.range.title');
    guide.skip();
    await at('guide.handle.title');
    // 앱에서도 누르면 손잡이가 초점을 받는다
    const handle = el(`[data-side="${side}"]`);
    handle.focus();
    await fireEvent.pointerDown(handle);
    key('Escape');
    expect(guide.step).toBe('handle');
  });

  it('구간을 고를 수 없는 창에서는 숨는다', async () => {
    await start();
    const win = await openWindow(resolved({ playbackKind: 'live' }));
    el('[data-guide="range"]').remove();
    await waitFor(() => expect(guide.step).toBe('range'));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(box()).toBeNull();
    await closeWindow(win);
    await at('guide.account.title');
  });

  it('메뉴를 열면 마침 띠가 뜨고 초점은 그대로다. 밖을 누르면 닫힌다', async () => {
    await start();
    guide.step = 'account';
    await at('guide.account.title');
    const account = el('[data-guide="account"]');
    account.focus();
    account.setAttribute('aria-expanded', 'true');
    const done = await screen.findByRole('group', { name: t('guide.done.title') });
    expect(account).toHaveFocus();
    await fireEvent.pointerDown(done);
    expect(guide.step).toBe('done');
    await fireEvent.pointerDown(el('#url'));
    expect(guide.step).toBeNull();
  });

  it('건너뛰어 끝나면 마침 띠에 초점이 가고, Esc와 [닫기]로 닫힌다', async () => {
    await start();
    guide.step = 'account';
    await at('guide.account.title');
    await fireEvent.click(button('guide.skip'));
    const done = await screen.findByRole('group', { name: t('guide.done.title') });
    expect(done).toHaveFocus();
    key('Escape');
    expect(guide.step).toBeNull();
    expect(el('[data-guide="account"]')).toHaveFocus();
  });

  it('떼면 감시를 멈추고 둘러보기를 끝낸다', async () => {
    const off = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const view = render(GuideLayer);
    guide.openTour();
    await at('guide.video.title');
    view.unmount();
    expect(off).toHaveBeenCalled();
    expect(guide.step).toBeNull();
    expect(document.querySelector('[data-guide-layer]')).toBeNull();
  });
});

describe('닉네임 말풍선', () => {
  beforeEach(() => {
    settings.dto = settingsDto({ guideTipSeen: false });
    channels.videos = channelVideos([]);
  });

  // 스토어는 하나라 한 번 닫으면 다시 뜨지 않는다: 닫는 시험은 하나로 묶는다
  it('초점을 가져가지 않고 한 번 읽으며, 닉네임 단추의 설명이 된다. Esc로 닫으면 저장한다', async () => {
    // 앞의 둘러보기에서 이미 본 것으로 적혔을 수 있다
    const { GuideStore } = await import('../../stores/guide.svelte');
    const fresh = new GuideStore();
    const off = fresh.follow(() => false);
    flushSync();
    expect(fresh.hint).toBe(true);
    off();

    vi.spyOn(guide, 'hint', 'get').mockReturnValue(true);
    const close = vi.spyOn(guide, 'closeHint').mockImplementation(() => {});
    const say = vi.spyOn(announcer, 'say');
    el('#url').focus();
    render(GuideLayer);
    await at('guide.hint.title');
    expect(box()).toHaveAttribute('role', 'group');
    expect(el('#url')).toHaveFocus();
    expect(say).toHaveBeenCalledExactlyOnceWith(`${t('guide.hint.title')}. ${t('guide.hint.body')}`);
    const account = el('[data-guide="account"]');
    await waitFor(() => expect(account).toHaveAccessibleDescription(`${t('guide.hint.title')} ${t('guide.hint.body')}`));
    expect(box()!.querySelector('.callout-close')).toBeNull();
    key('Escape');
    expect(close).toHaveBeenCalledOnce();
    await fireEvent.click(button('guide.ok'));
    expect(close).toHaveBeenCalledTimes(2);
    account.setAttribute('aria-expanded', 'true');
    await waitFor(() => expect(close).toHaveBeenCalledTimes(3));
    expect(api.updateSettings).not.toHaveBeenCalled();
  });
});
