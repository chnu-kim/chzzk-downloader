import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { libraryRecord as rec } from '../../test/fixtures';
import type { AppError, LibraryFileState, LibraryRecordDto } from '../bindings';
import { t } from '../copy/ko';
import { formatFileSize, sizeBaseOf } from '../format/bytes';
import { announcer } from '../stores/announce.svelte';
import { files } from '../stores/files.svelte';
import { library } from '../stores/library.svelte';
import { platform } from '../stores/platform.svelte';
import { toasts } from '../stores/toast.svelte';
import { ui } from '../stores/ui.svelte';

vi.mock(import('../api'), async (actual) => ({
  ...(await actual()),
  listLibrary: vi.fn(),
  removeLibraryRecord: vi.fn(),
  checkLibraryFiles: vi.fn(),
  revealLibraryFile: vi.fn(),
  scanLibraryFolder: vi.fn(),
}));
const api = vi.mocked(await import('../api'));
const { default: FilesView } = await import('./FilesView.svelte');
const { PAGE } = await import('../components/files/FileList.svelte');

const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });
const at = (day: number) => new Date(2026, 11, day, 12).getTime() / 1000;
let states: Record<number, LibraryFileState>;

async function show(records: LibraryRecordDto[] | null) {
  if (records) api.listLibrary.mockResolvedValue(records);
  else api.listLibrary.mockRejectedValue(appError('settings'));
  await library.reload();
  return render(FilesView);
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-file]')].map((r) => Number(r.dataset.file));
const search = () => screen.getByRole('searchbox', { name: t('files.search') });
async function choose(label: string, option: string) {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(screen.getByRole('option', { name: option }));
}
const scan = () => screen.queryByRole('button', { name: t('library.scan') });

const gb = (n: number) => formatFileSize(n * 2 ** 30, sizeBaseOf(platform.os));

const SAMPLE = [
  rec(1, { title: '금요일 신작', channelId: 'a', channelName: '별마루', finishedAt: at(28), bytes: 3 * 2 ** 30 }),
  rec(2, { title: '비 오는 날', channelId: 'b', channelName: '달빛', finishedAt: at(28), bytes: 2 ** 30 }),
  rec(3, { title: '첫 소절', channelId: 'b', channelName: '달빛', finishedAt: at(27), content: { kind: 'clip', clipId: 'c' }, bytes: 5 * 2 ** 30 }),
  rec(4, { title: '겨울 방송', channelId: 'a', channelName: '별마루', finishedAt: at(13), origin: 'recorded', content: { kind: 'live', channelId: 'a' }, bytes: null }),
];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 15), toFake: ['Date'] });
  vi.resetAllMocks();
  states = {};
  api.checkLibraryFiles.mockImplementation(async (ids) => ids.map((id) => ({ id, state: states[id] ?? 'present' })));
  Object.assign(files, { query: '', channel: null, kind: 'all', sort: 'finished', dialog: null, scanning: false });
  ui.view = 'files';
});
afterEach(async () => {
  await toasts.clear();
  vi.useRealTimers();
});

describe('머리와 목록', () => {
  it('개수·크기는 전체 기준이고, 날마다 묶는다', async () => {
    await show(SAMPLE);
    expect(screen.getByText(t('files.summary', { n: 4, size: gb(9) }))).toBeVisible();
    const heads = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent!.trim());
    expect(heads).toEqual([
      t('files.group', { day: t('files.today'), n: 2, size: gb(4) }),
      t('files.group', { day: t('files.yesterday'), n: 1, size: gb(5) }),
      t('files.groupCount', { day: '12월 13일', n: 1 }),
    ]);
    expect(rows()).toEqual([2, 1, 3, 4]);
    expect(screen.getByRole('region', { name: heads[0] })).toBeVisible();
  });

  it('큰 파일 순은 묶지 않고 줄마다 다운로드한 날을 적는다', async () => {
    await show(SAMPLE);
    await choose(t('common.sort'), t('files.sort.size'));
    expect(rows()).toEqual([3, 1, 2, 4]);
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    const list = screen.getByRole('list', { name: t('files.title') });
    expect(list).toHaveTextContent(t('files.day.downloaded', { day: t('files.yesterday') }));
    expect(list).toHaveTextContent(t('files.day.recorded', { day: '12월 13일' }));
  });

  it('채널 선택지는 이름 순이고, 종류·채널로 거른다', async () => {
    await show(SAMPLE);
    await userEvent.click(screen.getByRole('combobox', { name: t('common.channel') }));
    expect(screen.getAllByRole('option').map((o) => o.textContent!.trim())).toEqual([t('files.allChannels'), '달빛', '별마루']);
    await userEvent.click(screen.getByRole('option', { name: '별마루' }));
    expect(rows()).toEqual([1, 4]);
    expect(screen.getByText(t('files.summary', { n: 4, size: gb(9) }))).toBeVisible();
    await choose(t('common.kind'), t('files.recording'));
    expect(rows()).toEqual([4]);
  });

  it('고른 채널의 기록이 모두 사라지면 모든 채널로 돌아간다', async () => {
    await show(SAMPLE);
    await choose(t('common.channel'), '별마루');
    api.listLibrary.mockResolvedValue(SAMPLE.filter((r) => r.channelId === 'b'));
    await library.reload();
    await tick();
    expect(files.channel).toBeNull();
    expect(rows()).toEqual([2, 3]);
  });

  it('기록이 5,000개여도 처음에는 200줄만 그리고, 묶음 머리는 모두 센다', async () => {
    await show(Array.from({ length: 5000 }, (_, i) => rec(i + 1, { finishedAt: at(28), bytes: null, title: i % 2 ? '홀수' : '짝수' })));
    expect(rows()).toHaveLength(PAGE);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(t('files.groupCount', { day: t('files.today'), n: 5000 }));
    await userEvent.type(search(), '홀');
    expect(rows()).toHaveLength(PAGE);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(t('files.groupCount', { day: t('files.today'), n: 2500 }));
  });
});

describe('빈 화면', () => {
  it('기록이 없으면 찾기 칸이 없고, 들어온 초점은 제목이 받는다. 단추는 하나', async () => {
    await show([]);
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.getByRole('heading', { name: t('list.empty.title') })).toBeVisible();
    expect(screen.getAllByRole('button', { name: t('library.scan') })).toHaveLength(1);
    ui.searchTarget!.focus();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('빈 화면에서 찾아 기록이 생기면 초점은 찾기 칸으로 간다', async () => {
    await show([]);
    api.scanLibraryFolder.mockImplementation(async () => {
      api.listLibrary.mockResolvedValue(SAMPLE);
      return { linked: 4, already: 0, noAddress: 0, truncated: false };
    });
    await userEvent.click(scan()!);
    await library.reload();
    await waitFor(() => expect(search()).toHaveFocus());
  });

  it('읽지 못했으면 비었다고 하지 않고 다시 시도하게 한다', async () => {
    await show(null);
    expect(screen.getByRole('alert')).toHaveTextContent(t('files.loadFailed'));
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(scan()).toBeNull();
    api.listLibrary.mockResolvedValue(SAMPLE);
    await userEvent.click(screen.getByRole('button', { name: t('action.retry') }));
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(search()).toHaveFocus();
  });

  it('찾은 것이 없으면 거르기를 풀 수 있고, 찾는 말은 남고 초점은 찾기 칸', async () => {
    await show(SAMPLE);
    await userEvent.type(search(), '금요일');
    await choose(t('common.kind'), t('kind.clip'));
    expect(screen.getByRole('heading', { name: t('files.empty.title') })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: t('files.empty.action') }));
    expect(rows()).toEqual([1]);
    expect(search()).toHaveValue('금요일');
    expect(search()).toHaveFocus();
    await userEvent.type(search(), '없는말');
    expect(screen.getByRole('heading', { name: t('files.empty.title') })).toBeVisible();
    expect(screen.queryByRole('button', { name: t('files.empty.action') })).toBeNull();
  });
});

describe('찾기와 키보드', () => {
  it('Esc는 찾는 말을 먼저 비우고, 비어 있으면 홈으로', async () => {
    await show(SAMPLE);
    await userEvent.type(search(), '금요일');
    expect(rows()).toEqual([1]);
    expect(ui.escape()).toBe(true);
    await tick();
    expect(search()).toHaveValue('');
    expect(rows()).toHaveLength(4);
    expect(ui.view).toBe('files');
    ui.escape();
    expect(ui.view).toBe('home');
  });

  it('떠나면 찾기 칸 등록이 풀리고, 거르기는 남는다', async () => {
    const { unmount } = await show(SAMPLE);
    await userEvent.type(search(), '금요일');
    unmount();
    expect(ui.searchTarget).toBeNull();
    render(FilesView);
    expect(search()).toHaveValue('금요일');
    expect(rows()).toEqual([1]);
  });

  it('거른 결과는 멈춘 뒤 한 번 읽는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    await show(SAMPLE);
    await userEvent.type(search(), '금요');
    await waitFor(() => expect(say).toHaveBeenCalledWith(t('files.found', { n: 1 })));
    expect(say).toHaveBeenCalledTimes(1);
    await userEvent.type(search(), '없음');
    await waitFor(() => expect(say).toHaveBeenLastCalledWith(t('files.empty.title')));
    say.mockRestore();
  });
});

describe('줄의 동작', () => {
  it('폴더도 없으면 오류를 알리고 줄이 바뀐다', async () => {
    await show(SAMPLE.slice(0, 1));
    api.revealLibraryFile.mockImplementation(async () => {
      states[1] = 'missing';
      throw appError('fileMissing');
    });
    await userEvent.click(within(document.querySelector<HTMLElement>('[data-file="1"]')!).getAllByRole('button')[0]);
    const lost = await screen.findByRole('button', { name: new RegExp(`^${t('file.notFound')}`) });
    expect(toasts.visible[0].kind).toBe('danger');
    expect(lost).toHaveFocus();
  });

  it('파일 창을 닫을 때: 이은 줄은 폴더 단추, 지운 줄은 다음 줄, 하나도 없으면 제목(글 칸에서는 Ctrl+Z가 글을 되돌린다)', async () => {
    states = { 1: 'missing' };
    await show(SAMPLE);
    const lost = await screen.findByRole('button', { name: new RegExp(`^${t('file.notFound')}`) });
    await userEvent.click(lost);
    const { returnTo, opener, ids } = files.dialog!;
    expect([ids, opener]).toEqual([[1], lost]);
    states = {};
    await library.recheck([1]);
    await tick();
    expect(returnTo!()).toBe(document.querySelector('[data-file="1"] button'));
    api.listLibrary.mockResolvedValue(SAMPLE.slice(1));
    await library.reload();
    await tick();
    expect(returnTo!()).toBe(document.querySelector('[data-file="3"] button'));
    api.listLibrary.mockResolvedValue([SAMPLE[1]]);
    await library.reload();
    await tick();
    expect(returnTo!()).toBe(document.querySelector('[data-file="2"] button'));
    files.query = '없는말';
    await tick();
    expect(returnTo!()).toBe(screen.getByRole('heading', { level: 1 }));
  });
});

it('지우는 동안 [목록에서 지우기]를 또 눌러도 한 번만 지운다', async () => {
  await show(SAMPLE);
  let go!: () => void;
  api.removeLibraryRecord.mockImplementationOnce(() => new Promise<void>((ok) => (go = ok)));
  await userEvent.click(screen.getByRole('checkbox', { name: t('list.selectAll') }));
  const remove = screen.getByRole('button', { name: t('action.remove') });
  await userEvent.click(remove);
  await userEvent.click(remove);
  go();
  await vi.waitFor(() => expect(library.records).toEqual([]));
  const held = api.removeLibraryRecord.mock.calls.filter(([, stage]) => stage === 'hold').map(([id]) => id);
  expect(held.sort()).toEqual(SAMPLE.map((r) => r.id).sort());
});

it.each([
  ['목록에서', SAMPLE],
  ['빈 화면에서', []],
])('폴더에서 찾는 동안 단추가 막히고 상태는 스토어에 남는다(%s)', async (_n, records) => {
  await show(records);
  let done!: (v: null) => void;
  api.scanLibraryFolder.mockReturnValue(new Promise((ok) => (done = ok)));
  await userEvent.click(scan()!);
  const busy = screen.getByRole('button', { name: t('files.scan.running') });
  expect(busy).toHaveAttribute('aria-disabled', 'true');
  expect(busy).toHaveFocus();
  done(null);
  await waitFor(() => expect(scan()).not.toBeNull());
});
