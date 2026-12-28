import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { libraryRecord as rec } from '../../../test/fixtures';
import type { AppError, ChannelClipsDto, ChannelVideosDto, LibraryFileState, LibraryRecordDto, RelinkResultDto } from '../../bindings';
import { t } from '../../copy/ko';
import { revealLabel } from '../../platform';
import { channels } from '../../stores/channels.svelte';
import { download } from '../../stores/download.svelte';
import { files } from '../../stores/files.svelte';
import { library } from '../../stores/library.svelte';
import { platform } from '../../stores/platform.svelte';
import { toasts } from '../../stores/toast.svelte';

vi.mock(import('../../api'), async (actual) => ({
  ...(await actual()),
  listLibrary: vi.fn(),
  checkLibraryFiles: vi.fn(),
  removeLibraryRecord: vi.fn(),
  relinkLibraryFile: vi.fn(),
  openLibraryFile: vi.fn(),
  revealLibraryFile: vi.fn(),
}));
const api = vi.mocked(await import('../../api'));
const { default: FileDialog } = await import('./FileDialog.svelte');

const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });
const live = (id: number, over: Partial<LibraryRecordDto> = {}) =>
  rec(id, { origin: 'recorded', content: { kind: 'live', channelId: 'c' }, live: { liveId: 1, startedAt: null, end: null }, ...over });

let list: LibraryRecordDto[];
let states: Record<number, LibraryFileState>;
let opener: HTMLButtonElement;
let after: HTMLButtonElement;

async function open(records: LibraryRecordDto[], st: Record<number, LibraryFileState> = {}) {
  list = records;
  states = st;
  await library.reload();
  await library.recheck(records.map((r) => r.id));
  render(FileDialog);
  files.openFile(records.map((r) => r.id), { opener, returnTo: () => after });
  await screen.findByRole('dialog');
  await tick();
}
const dialog = () => screen.getByRole('dialog');
const btn = (name: string | RegExp) => within(dialog()).getByRole('button', { name });
const has = (name: string | RegExp) => within(dialog()).queryByRole('button', { name }) !== null;
const starts = (s: string) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
const names = (root: HTMLElement) => within(root).queryAllByRole('button').map((b) => b.textContent?.trim());
const row = (id: number) => dialog().querySelector<HTMLElement>(`[data-record="${id}"]`)!;
const foot = () => dialog().querySelector<HTMLElement>('.footer')!;
const reveal = () => revealLabel(platform.os);

beforeEach(() => {
  vi.resetAllMocks();
  api.listLibrary.mockImplementation(async () => list);
  api.checkLibraryFiles.mockImplementation(async (ids) => ids.map((id) => ({ id, state: states[id] ?? 'present' })));
  api.removeLibraryRecord.mockResolvedValue(undefined);
  opener = document.body.appendChild(document.createElement('button'));
  after = document.body.appendChild(document.createElement('button'));
});
afterEach(async () => {
  files.dialog = null;
  await tick();
  await toasts.clear();
  channels.reset();
  opener.remove();
  after.remove();
});

describe('무엇을 보이는가', () => {
  it('파일이 있으면 줄마다 [열기]·[폴더에서 보기], 바닥은 [닫기]. 첫 초점은 [닫기]', async () => {
    await open([rec(1, { title: '겨울밤', output: 'D:\\방송\\겨울.mp4' })]);
    expect(dialog()).toHaveAccessibleName(t('file.dialog.title'));
    expect(dialog()).toHaveTextContent('겨울밤');
    expect(dialog().querySelector('.path')).toHaveTextContent('D:\\방송\\겨울.mp4');
    expect(dialog().querySelectorAll('.path wbr')).toHaveLength(2);
    expect(names(row(1))).toEqual([t('action.openFile'), reveal()]);
    expect(names(foot())).toEqual([t('common.close')]);
    expect(btn(t('common.close'))).toHaveFocus();
    expect(dialog()).not.toHaveTextContent(t('file.pick.help'));
    expect(dialog().querySelector('.axis')).toBeNull();
  });

  it('하나뿐인 파일이 없으면 동작이 바닥에 온다', async () => {
    await open([rec(1)], { 1: 'missing' });
    expect(dialog()).toHaveTextContent(t('file.missing'));
    expect(dialog()).toHaveTextContent(t('file.pick.help'));
    expect(names(row(1))).toEqual([]);
    expect(names(foot())).toEqual([t('file.forget'), t('file.again'), t('common.close'), t('file.pick')]);
  });

  it('다른 파일로 바뀌었으면 글만 다르다', async () => {
    await open([rec(1)], { 1: 'different' });
    expect(dialog()).toHaveTextContent(t('file.different'));
    expect(names(foot())).toHaveLength(4);
  });

  it('녹화한 파일이 없으면 다시 다운로드할 수 없다', async () => {
    await open([live(1)], { 1: 'missing' });
    expect(dialog()).toHaveAccessibleName(t('file.dialog.recording'));
    expect(names(foot())).toEqual([t('file.forget.recording'), t('common.close'), t('file.pick')]);
  });

  it('여럿 중 일부만 없으면 그 줄에 동작이 있고 도움말은 한 번', async () => {
    await open([rec(1), rec(2), rec(3)], { 2: 'missing', 3: 'missing' });
    expect(names(row(1))).toEqual([t('action.openFile'), reveal()]);
    expect(names(row(2))).toEqual([t('file.forget'), t('file.pick')]);
    expect(within(dialog()).getAllByText(t('file.pick.help'))).toHaveLength(1);
    expect(names(foot())).toEqual([t('file.again'), t('common.close')]);
  });

  it('드라이브가 없으면 이름을 말하고 누를 것이 없다', async () => {
    await open([rec(1, { drive: 'E:' }), rec(2)], { 1: 'driveMissing', 2: 'driveMissing' });
    expect(row(1)).toHaveTextContent(t('file.drive', { drive: 'E:' }));
    expect(row(2)).toHaveTextContent(t('file.driveGone'));
    expect(names(row(1))).toEqual([]);
    expect(names(foot())).toEqual([t('common.close')]);
  });

  it('구간 파일이 있고 길이를 알 때만 영상 길이와 띠를 그린다', async () => {
    const range = { startMs: 600_000, endMs: 1_200_000 };
    await open([rec(1, { range, durationSecs: 3600 }), rec(2, { durationSecs: 3600 }), rec(3, { rangeUnknown: true, durationSecs: null })]);
    expect(dialog().querySelector('.axis')).toHaveTextContent('0:00:001:00:00');
    expect(row(1).querySelector('.band')).toHaveAttribute('aria-hidden', 'true');
    expect(row(1).querySelector<HTMLElement>('.skip')!.style.getPropertyValue('--p')).toMatch(/^0\.1666/);
    expect(row(2).querySelector<HTMLElement>('.part')!.style.getPropertyValue('--p')).toBe('1');
    expect(row(3).querySelector('.band')).toBeNull();
  });

  it('길이를 모르면 띠가 없다', async () => {
    await open([rec(1, { range: { startMs: 0, endMs: 1000 }, durationSecs: null })]);
    expect(dialog().querySelector('.axis, .band')).toBeNull();
  });

  const videos = (over: Partial<ChannelVideosDto> = {}): ChannelVideosDto => ({ channelId: 'c', videos: [], truncated: false, fetchedAt: 1_800_000_000, error: null, ...over });
  it('치지직에서 사라진 영상이면 [다시 다운로드]를 뺀다', async () => {
    channels.videos = videos();
    await open([rec(1, { channelId: 'c' })], { 1: 'missing' });
    expect(has(t('file.again'))).toBe(false);
  });
  it('목록을 받은 뒤에 다운로드한 영상이면 사라졌다고 보지 않는다. 옛 기록을 봐도 같다', async () => {
    channels.videos = videos();
    const content = { kind: 'video', videoNo: 1 } as const;
    await open([rec(2, { channelId: 'c', content, finishedAt: 1_800_000_000 }), rec(1, { channelId: 'c', content })], { 1: 'missing' });
    expect(has(t('file.again'))).toBe(true);
  });
  it('클립은 끝까지 불러온 목록에 없을 때만 사라졌다고 본다', async () => {
    const clips = (nextCursor: string | null): ChannelClipsDto => ({ channelId: 'C', clips: [], nextCursor, truncated: false, fetchedAt: 1_800_000_000, error: null });
    channels.clips = clips('n');
    await open([rec(1, { channelId: 'c', content: { kind: 'clip', clipId: 'x' } })], { 1: 'missing' });
    expect(has(t('file.again'))).toBe(true);
    channels.clips = clips(null);
    await tick();
    expect(has(t('file.again'))).toBe(false);
  });
  it.each([
    ['저장본이면', videos({ error: appError('network') })],
    ['다 못 받았으면', videos({ truncated: true })],
    ['다른 채널이면', videos({ channelId: 'd' })],
  ])('목록이 %s 사라졌다고 보지 않는다', async (_n, v) => {
    channels.videos = v;
    await open([rec(1, { channelId: 'c' })], { 1: 'missing' });
    expect(has(t('file.again'))).toBe(true);
  });
});

describe('열기', () => {
  it('그새 파일이 없어졌으면 줄이 바뀐다', async () => {
    await open([rec(1)]);
    states[1] = 'missing';
    api.openLibraryFile.mockRejectedValue(appError('fileMissing'));
    await userEvent.click(btn(starts(t('action.openFile'))));
    await waitFor(() => expect(dialog()).toHaveTextContent(t('file.missing')));
    expect(within(dialog()).queryByRole('alert')).toBeNull();
    expect(btn(t('common.close'))).toHaveFocus();
  });

  it('다른 오류는 창 안에 말한다', async () => {
    await open([rec(1)]);
    api.revealLibraryFile.mockRejectedValue(appError('internal'));
    await userEvent.click(btn(starts(reveal())));
    expect(await within(dialog()).findByRole('alert')).toBeVisible();
    expect(api.revealLibraryFile).toHaveBeenCalledWith(1);
  });
});

describe('파일 고르기', () => {
  it('취소하면 그대로이고 초점은 그 단추. 고르는 동안 다른 단추는 막히고 두 번 눌러도 한 번이다', async () => {
    await open([rec(1)], { 1: 'missing' });
    let done!: (r: RelinkResultDto | null) => void;
    api.relinkLibraryFile.mockReturnValue(new Promise((ok) => (done = ok)));
    const pick = btn(t('file.pick'));
    await userEvent.click(pick);
    await userEvent.click(pick);
    expect(api.relinkLibraryFile).toHaveBeenCalledTimes(1);
    expect(api.relinkLibraryFile).toHaveBeenCalledWith(1, t('file.pickTitle'));
    const others = within(dialog()).getAllByRole('button').filter((b) => b !== pick);
    expect(others).toHaveLength(3);
    for (const b of others) {
      expect(b).toHaveAttribute('aria-disabled', 'true');
      expect(b).toHaveAccessibleDescription(t('file.pick'));
    }
    done(null);
    await waitFor(() => expect(others[0]).not.toHaveAttribute('aria-disabled'));
    expect(pick).toHaveFocus();
    expect(within(dialog()).getByRole('status')).toHaveTextContent(/^$/);
  });

  it.each([
    [0, t('file.linked')],
    [3, t('file.linkedMore', { n: 3 })],
  ])('이으면 있는 파일이 되고 결과를 창 안에 말한다(함께 찾은 것 %i)', async (others, said) => {
    await open([rec(1)], { 1: 'missing' });
    api.relinkLibraryFile.mockImplementation(async () => {
      states[1] = 'present';
      list = [{ ...list[0], output: '/new/1.mp4' }];
      return { kind: 'linked', others };
    });
    await userEvent.click(btn(t('file.pick')));
    await waitFor(() => expect(within(dialog()).getByRole('status')).toHaveTextContent(said));
    expect(names(row(1))).toEqual([t('action.openFile'), reveal()]);
    expect(dialog()).toHaveTextContent('/new/1.mp4');
    expect(btn(t('common.close'))).toHaveFocus();
  });

  it.each([
    ['otherVideo', 'file.otherVideo'],
    ['taken', 'file.taken'],
  ] as const)('%s: 오류로 말하고 다시 고를 수 있다', async (kind, key) => {
    await open([rec(1)], { 1: 'missing' });
    api.relinkLibraryFile.mockResolvedValue({ kind });
    await userEvent.click(btn(t('file.pick')));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(t(key));
    expect(btn(t('file.pick'))).toHaveFocus();
  });

  it('기록을 못 쓰면 설정이 아니라 기록이라고 말한다', async () => {
    await open([rec(1)], { 1: 'missing' });
    api.relinkLibraryFile.mockRejectedValue(appError('settings'));
    await userEvent.click(btn(t('file.pick')));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(t('files.saveFailed'));
  });
});

describe('기록 지우기', () => {
  it('하나뿐이면 묻지 않고 지우고 창을 닫는다. 되돌리기가 뜬다', async () => {
    await open([rec(1, { title: '겨울밤' })], { 1: 'missing' });
    await userEvent.click(btn(t('file.forget')));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.removeLibraryRecord).toHaveBeenCalledWith(1, 'hold');
    expect(toasts.visible[0].message).toBe(t('toast.removed', { title: '겨울밤' }));
    expect(toasts.visible[0].action?.label).toBe(t('action.undo'));
    expect(opener).toHaveFocus();
  });

  it('여럿이면 그 줄만 빠지고 초점은 다음 줄, 마지막이면 [닫기]', async () => {
    await open([rec(1), rec(2), rec(3)], { 1: 'missing', 3: 'missing' });
    await userEvent.click(within(row(1)).getByRole('button', { name: starts(t('file.forget')) }));
    await waitFor(() => expect(row(1)).toBeNull());
    expect(within(row(2)).getAllByRole('button')[0]).toHaveFocus();
    await waitFor(() => expect(btn(t('common.close'))).not.toHaveAttribute('aria-disabled'));
    await userEvent.click(within(row(3)).getByRole('button', { name: starts(t('file.forget')) }));
    await waitFor(() => expect(row(3)).toBeNull());
    expect(btn(t('common.close'))).toHaveFocus();
  });

  it('셸이 거부하면 숨기지 않고 말한다', async () => {
    await open([rec(1)], { 1: 'missing' });
    api.removeLibraryRecord.mockRejectedValue(appError('settings'));
    await userEvent.click(btn(t('file.forget')));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(t('files.saveFailed'));
    expect(row(1)).not.toBeNull();
    expect(toasts.visible).toHaveLength(0);
  });
});

describe('뒤에서 바뀌어 누르던 단추가 사라질 때의 초점', () => {
  it.each(['file.forget', 'file.pick', 'file.again'] as const)('바닥 줄의 %s에 있었으면 [닫기]로 가고 Esc가 듣는다', async (key) => {
    await open([rec(1)], { 1: 'missing' });
    btn(t(key)).focus();
    states = { 1: 'present' };
    await library.recheck([1]);
    await waitFor(() => expect(has(t(key))).toBe(false));
    expect(btn(t('common.close'))).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('파일은 그대로 없고 목록에서 영상이 지워진 것만 알게 됐을 때도 같다', async () => {
    await open([rec(1, { channelId: 'c' })], { 1: 'missing' });
    btn(t('file.again')).focus();
    channels.videos = { channelId: 'c', videos: [], truncated: false, fetchedAt: 1_800_000_000, error: null } satisfies ChannelVideosDto;
    await waitFor(() => expect(has(t('file.again'))).toBe(false));
    expect(btn(t('common.close'))).toHaveFocus();
  });

  it('줄에 있었으면 같은 줄에 남은 단추, 없으면 [닫기]', async () => {
    await open([rec(1), rec(2)], { 1: 'missing', 2: 'missing' });
    within(row(1)).getByRole('button', { name: starts(t('file.pick')) }).focus();
    states = { 1: 'present', 2: 'missing' };
    await library.recheck([1, 2]);
    await waitFor(() => expect(within(row(1)).getByRole('button', { name: starts(t('action.openFile')) })).toHaveFocus());
    states = { 1: 'driveMissing', 2: 'missing' };
    await library.recheck([1, 2]);
    await waitFor(() => expect(btn(t('common.close'))).toHaveFocus());
  });

  it('남아 있는 단추의 초점은 옮기지 않는다', async () => {
    await open([rec(1), rec(2)], { 1: 'missing' });
    const other = within(row(2)).getByRole('button', { name: starts(t('action.openFile')) });
    other.focus();
    states = {};
    await library.recheck([1, 2]);
    await waitFor(() => expect(names(row(1))).toEqual([t('action.openFile'), reveal()]));
    expect(other).toHaveFocus();
  });
});

describe('닫기', () => {
  it('Esc로 닫으면 연 단추로, 없어졌으면 returnTo가 준 곳으로 돌아간다', async () => {
    await open([rec(1)]);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
    files.openFile([1], { opener, returnTo: () => after });
    await screen.findByRole('dialog');
    opener.remove();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(after).toHaveFocus();
  });

  it('[다시 다운로드]는 창을 닫고 다운로드 창을 연다. 번호가 바뀐 영상은 새 번호로', async () => {
    const openCard = vi.spyOn(download, 'openCard').mockImplementation(() => {});
    await open([rec(1, { linkedVideo: 77 })], { 1: 'missing' });
    await userEvent.click(btn(t('file.again')));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(openCard).toHaveBeenCalledWith({ kind: 'video', videoNo: 77 }, opener);
    openCard.mockRestore();
  });

  it('흐려지며 닫히는 동안 두 번 눌러도 한 번만 한다', async () => {
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = '.scrim { transition-duration: 0.16s }';
    // jsdom에는 없다. 끝나지 않는 퇴장 전환이다
    Element.prototype.animate = () => ({ cancel() {}, finished: new Promise(() => {}) }) as unknown as Animation;
    const openCard = vi.spyOn(download, 'openCard').mockImplementation(() => {});
    try {
      await open([rec(1)], { 1: 'missing' });
      const forget = btn(t('file.forget'));
      const again = btn(t('file.again'));
      await userEvent.click(forget);
      await waitFor(() => expect(files.dialog).toBeNull());
      expect(forget).toBeInTheDocument();
      await userEvent.click(forget);
      await userEvent.click(again);
      expect(api.removeLibraryRecord.mock.calls).toEqual([[1, 'hold']]);
      expect(toasts.visible[0].message).toBe(t('toast.removed', { title: list[0].title }));
      expect(openCard).not.toHaveBeenCalled();
    } finally {
      openCard.mockRestore();
      style.remove();
      delete (Element.prototype as Partial<Element>).animate;
    }
  });

  it('열린 동안 기록을 다시 읽지 못해도 보던 내용을 두고 닫지 않는다', async () => {
    await open([rec(1, { title: '겨울밤' })], { 1: 'missing' });
    api.listLibrary.mockRejectedValueOnce(appError('settings'));
    await library.reload();
    await tick();
    expect(library.records).toBeNull();
    expect(files.dialog).not.toBeNull();
    expect(dialog()).toHaveTextContent('겨울밤');
    await library.reload();
    await tick();
    expect(names(foot())).toHaveLength(4);
  });

  it('열린 동안 기록이 사라지면 줄을 빼고, 남은 것이 없으면 닫는다', async () => {
    await open([rec(1), rec(2)]);
    list = [list[1]];
    await library.reload();
    await waitFor(() => expect(row(1)).toBeNull());
    list = [];
    await library.reload();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
