import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError, ScanResultDto } from '../bindings';
import { t } from '../copy/ko';

vi.mock('../api', () => ({ scanLibraryFolder: vi.fn(), removeLibraryRecord: vi.fn(), listLibrary: vi.fn(), checkLibraryFiles: vi.fn(), onLibraryChanged: vi.fn() }));
const api = vi.mocked(await import('../api'));
const { FilesStore, fileErrorCopy } = await import('./files.svelte');
const { toasts } = await import('./toast.svelte');
const { ui } = await import('./ui.svelte');

const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });
const found = (over: Partial<ScanResultDto> = {}): ScanResultDto => ({ linked: 0, already: 0, noAddress: 0, truncated: false, ...over });
const shown = () => toasts.visible.map((x) => [x.kind, x.message]);

beforeEach(async () => {
  await toasts.clear();
  vi.resetAllMocks();
  ui.view = 'home';
  ui.searchTarget = null;
});

describe('showSearch', () => {
  it('거르기를 풀고 찾는 말을 넣어 내 파일로 간다. 차례는 그대로다', () => {
    const s = new FilesStore();
    s.channel = 'id:a';
    s.kind = 'clip';
    s.sort = 'size';
    s.showSearch('신작');
    expect([s.channel, s.kind, s.sort, s.query, ui.view]).toEqual([null, 'all', 'size', '신작', 'files']);
  });
});

describe('openFile', () => {
  it('넘겨받은 차례대로 한 번씩 담고, 없으면 열지 않는다', () => {
    const s = new FilesStore();
    s.openFile([]);
    expect(s.dialog).toBeNull();
    const opener = document.createElement('button');
    s.openFile([3, 1, 3], { opener });
    expect(s.dialog).toEqual({ ids: [3, 1], opener, returnTo: null });
  });
});

describe('scan', () => {
  it('찾는 동안 상태가 남고, 두 번 눌러도 한 번이다', async () => {
    let done!: (r: ScanResultDto) => void;
    api.scanLibraryFolder.mockReturnValue(new Promise((ok) => (done = ok)));
    const s = new FilesStore();
    const first = s.scan();
    const second = s.scan();
    expect(s.scanning).toBe(true);
    expect(api.scanLibraryFolder).toHaveBeenCalledTimes(1);
    expect(api.scanLibraryFolder).toHaveBeenCalledWith(t('files.scan.pickTitle'));
    done(found({ linked: 2 }));
    await Promise.all([first, second]);
    expect(s.scanning).toBe(false);
    expect(shown()).toEqual([['success', t('files.scan.done', { n: 2 })]]);
  });

  it('새로 더한 것이 없으면 안내, 취소하면 말이 없다', async () => {
    const s = new FilesStore();
    api.scanLibraryFolder.mockResolvedValueOnce(null);
    await s.scan();
    expect(shown()).toEqual([]);
    api.scanLibraryFolder.mockResolvedValueOnce(found({ already: 4 }));
    await s.scan();
    expect(shown()).toEqual([['info', t('files.scan.none')]]);
  });

  it('실패하면 오류 토스트이고 다시 누를 수 있다. 기록을 못 쓴 것은 설정이라고 말하지 않는다', async () => {
    const s = new FilesStore();
    api.scanLibraryFolder.mockRejectedValue(appError('settings'));
    await s.scan();
    expect(s.scanning).toBe(false);
    expect(shown()).toEqual([['danger', t('files.saveFailed')]]);
  });
});

it('fileErrorCopy: 그 밖의 오류는 공통 문구를 쓴다', () => {
  expect(fileErrorCopy(appError('fileMissing')).title).toBe('파일을 찾을 수 없어요');
  expect(fileErrorCopy(appError('settings'))).toEqual({ title: t('files.saveFailed'), body: '' });
});
