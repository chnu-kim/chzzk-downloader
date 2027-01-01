import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { libraryRecord as rec } from '../../test/fixtures';
import type { AppError, LibraryFileDto, LibraryRecordDto } from '../bindings';
import { t } from '../copy/ko';

let changed: () => void = () => {};
vi.mock('../api', () => ({
  listLibrary: vi.fn(),
  removeLibraryRecord: vi.fn(),
  checkLibraryFiles: vi.fn(),
  trashLibraryFiles: vi.fn(),
  onLibraryChanged: vi.fn(async (cb: () => void) => {
    changed = cb;
    return () => {
      changed = () => {};
    };
  }),
}));
const api = vi.mocked(await import('../api'));
const { LibraryStore } = await import('./library.svelte');
const { toasts } = await import('./toast.svelte');

const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });
const recording = (id: number, over: Partial<LibraryRecordDto> = {}) =>
  rec(id, { origin: 'recorded', playbackKind: 'live', content: { kind: 'live', channelId: 'c' }, ...over });
/** 밖에서 푸는 약속 */
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}
const flush = () => vi.advanceTimersByTimeAsync(0);

async function open(records: LibraryRecordDto[]) {
  api.listLibrary.mockResolvedValue(records);
  const s = new LibraryStore();
  await s.reload();
  return s;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  api.onLibraryChanged.mockImplementation(async (cb) => {
    changed = cb;
    return () => {
      changed = () => {};
    };
  });
  api.removeLibraryRecord.mockResolvedValue(undefined);
  api.checkLibraryFiles.mockImplementation(async (ids) => ids.map((id): LibraryFileDto => ({ id, state: 'present' })));
});
afterEach(async () => {
  await toasts.clear();
  vi.useRealTimers();
});

describe('기록 읽기', () => {
  it('처음에는 모르고(null), 읽으면 목록이다. 못 읽으면 다시 null이고 오류가 남는다', async () => {
    const s = new LibraryStore();
    expect(s.records).toBeNull();
    api.listLibrary.mockResolvedValueOnce([rec(1)]);
    await s.reload();
    expect(s.records?.map((r) => r.id)).toEqual([1]);
    api.listLibrary.mockRejectedValueOnce(appError('settings'));
    await s.reload();
    expect(s.records).toBeNull();
    expect(s.error?.code).toBe('settings');
    expect(s.byContent({ kind: 'video', videoNo: 1 })).toEqual([]);
    api.listLibrary.mockResolvedValueOnce([rec(1)]);
    await s.reload();
    expect(s.error).toBeNull();
  });

  it('언제 부른 기록인지 셸과 같은 초 단위로 남기고, 못 읽으면 모른다', async () => {
    vi.setSystemTime(100_900);
    const s = new LibraryStore();
    expect(s.readAt).toBe(Infinity);
    const a = later<LibraryRecordDto[]>();
    api.listLibrary.mockReturnValueOnce(a.promise);
    const reading = s.reload();
    vi.setSystemTime(105_000);
    a.resolve([]);
    await reading;
    // 답이 온 때가 아니라 부른 때다: 그 사이 끝난 다운로드는 들어 있지 않을 수 있다
    expect(s.readAt).toBe(100);
    api.listLibrary.mockRejectedValueOnce(appError('settings'));
    await s.reload();
    expect(s.readAt).toBe(Infinity);
  });

  it('늦게 온 앞의 답은 버린다', async () => {
    const s = new LibraryStore();
    const a = later<LibraryRecordDto[]>();
    api.listLibrary.mockReturnValueOnce(a.promise).mockResolvedValueOnce([rec(2)]);
    const first = s.reload();
    await s.reload();
    a.resolve([rec(1)]);
    await first;
    expect(s.records?.map((r) => r.id)).toEqual([2]);
  });

  it('library-changed는 200ms 동안 묶어 한 번만 다시 읽고, 그만 들으면 읽지 않는다', async () => {
    const s = await open([rec(1)]);
    const off = await s.start();
    api.listLibrary.mockClear();
    changed();
    changed();
    await vi.advanceTimersByTimeAsync(199);
    expect(api.listLibrary).not.toHaveBeenCalled();
    changed();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.listLibrary).toHaveBeenCalledTimes(1);
    changed();
    off();
    await vi.advanceTimersByTimeAsync(400);
    expect(api.listLibrary).toHaveBeenCalledTimes(1);
  });
});

describe('찾기', () => {
  it('byContent는 같은 콘텐츠와 번호가 이어진 기록을 주고 녹화는 뺀다', async () => {
    const s = await open([
      rec(5, { content: { kind: 'video', videoNo: 10 } }),
      rec(4, { content: { kind: 'video', videoNo: 3 }, linkedVideo: 10 }),
      rec(3, { content: { kind: 'clip', clipId: '10' } }),
      recording(2, { linkedVideo: 10 }),
      recording(1),
    ]);
    expect(s.byContent({ kind: 'video', videoNo: 10 }).map((r) => r.id)).toEqual([5, 4]);
    expect(s.byContent({ kind: 'video', videoNo: 3 }).map((r) => r.id)).toEqual([4]);
    expect(s.byContent({ kind: 'clip', clipId: '10' }).map((r) => r.id)).toEqual([3]);
    expect(s.byContent({ kind: 'live', channelId: 'c' })).toEqual([]);
    expect(s.recordingsOf(10).map((r) => r.id)).toEqual([2]);
    expect(s.recordingsOf(11)).toEqual([]);
  });
});

describe('파일 확인', () => {
  it('보는 동안만 확인하고, 드라이브마다 따로 부른다. 멈춘 드라이브가 다른 답을 늦추지 않는다', async () => {
    const s = await open([rec(1, { drive: 'D:' }), rec(2, { drive: 'E:' }), rec(3, { drive: 'D:' })]);
    const stuck = later<LibraryFileDto[]>();
    api.checkLibraryFiles.mockImplementation((ids) => (ids.includes(2) ? stuck.promise : Promise.resolve(ids.map((id) => ({ id, state: 'missing' as const })))));
    expect(s.fileState(1)).toBeNull();
    s.watch([1, 2]);
    s.watch([3]);
    await flush();
    expect(api.checkLibraryFiles.mock.calls.map(([ids]) => ids)).toEqual([[1, 3], [2]]);
    expect(s.fileState(1)).toBe('missing');
    expect(s.fileState(2)).toBeNull();
    stuck.resolve([{ id: 2, state: 'unknown' }]);
    await flush();
    expect(s.fileState(2)).toBe('unknown');
  });

  it('한 번에 200개까지 나눠 부른다', async () => {
    const many = Array.from({ length: 401 }, (_, i) => rec(i + 1));
    const s = await open(many);
    s.watch(many.map((r) => r.id));
    await flush();
    expect(api.checkLibraryFiles.mock.calls.map(([ids]) => ids.length)).toEqual([200, 200, 1]);
  });

  it('창이 앞으로 오면 보고 있는 것만 다시 확인한다', async () => {
    const s = await open([rec(1), rec(2)]);
    const off = s.watch([1]);
    s.watch([1, 2]);
    await flush();
    api.checkLibraryFiles.mockClear();
    off();
    off();
    s.wake();
    await flush();
    expect(api.checkLibraryFiles.mock.calls.map(([ids]) => ids)).toEqual([[1, 2]]);
  });

  it('더는 보지 않는 것은 다시 확인하지 않지만 알던 상태는 남는다', async () => {
    const s = await open([rec(1)]);
    s.watch([1])();
    await flush();
    expect(api.checkLibraryFiles).not.toHaveBeenCalled();
    const off = s.watch([1]);
    await flush();
    off();
    s.wake();
    await flush();
    expect(api.checkLibraryFiles).toHaveBeenCalledTimes(1);
    expect(s.fileState(1)).toBe('present');
  });

  it('뒤에 물은 것이 이긴다. 확인이 실패하면 알던 상태 그대로다', async () => {
    const s = await open([rec(1)]);
    const old = later<LibraryFileDto[]>();
    api.checkLibraryFiles.mockReturnValueOnce(old.promise).mockResolvedValueOnce([{ id: 1, state: 'missing' }]);
    const a = s.recheck([1]);
    await s.recheck([1]);
    old.resolve([{ id: 1, state: 'present' }]);
    await a;
    expect(s.fileState(1)).toBe('missing');
    api.checkLibraryFiles.mockRejectedValueOnce(appError('internal'));
    await s.recheck([1]);
    expect(s.fileState(1)).toBe('missing');
  });

  it('기록이 바뀌면 보던 것을 다시 확인하고, 파일이 바뀌었거나 없어진 기록의 상태는 잊는다', async () => {
    const s = await open([rec(1), rec(2), rec(3)]);
    s.watch([1]);
    await s.recheck([2, 3]);
    await flush();
    await s.start();
    api.checkLibraryFiles.mockClear();
    api.listLibrary.mockResolvedValue([rec(1), rec(2, { output: '/other/2.mp4' })]);
    changed();
    await vi.advanceTimersByTimeAsync(200);
    expect(api.checkLibraryFiles.mock.calls.map(([ids]) => ids)).toEqual([[1]]);
    expect([1, 2, 3].map((id) => s.fileState(id))).toEqual(['present', null, null]);
  });
});

describe('휴지통으로 보내기', () => {
  it('보낸 것만 목록에서 빠지고, 못 보낸 것은 까닭마다 몇 개인지 알린다', async () => {
    const s = await open([rec(1), rec(2), rec(3), rec(4)]);
    api.trashLibraryFiles.mockResolvedValueOnce([
      { id: 1, failure: null },
      { id: 2, failure: 'noTrash' },
      { id: 3, failure: 'missing' },
      { id: 4, failure: 'failed' },
    ]);
    await s.trash(s.records!);
    expect(s.records?.map((r) => r.id)).toEqual([2, 3, 4]);
    expect(toasts.visible.map((x) => x.message).sort()).toEqual(
      [t('toast.trashed', { title: '영상 1' }), t('toast.trash.noTrash', { n: '1' }), t('toast.trash.failed', { n: '2' })].sort(),
    );
    expect(toasts.visible.some((x) => x.undo)).toBe(false);
  });

  it('통째로 거부되면 오류를 던지고 목록은 그대로다', async () => {
    const s = await open([rec(1)]);
    api.trashLibraryFiles.mockRejectedValueOnce({ code: 'settings' });
    await expect(s.trash(s.records!)).rejects.toMatchObject({ code: 'settings' });
    expect(s.records).toHaveLength(1);
  });
});

describe('기록 지우기', () => {
  it('hold 뒤 목록에서 빠지고 되돌리기 토스트가 뜬다. 토스트를 닫으면 commit이고 비움이 그 끝을 기다린다', async () => {
    const s = await open([rec(1), rec(2)]);
    await s.forget(s.records![0]);
    expect(api.removeLibraryRecord.mock.calls).toEqual([[1, 'hold']]);
    expect(s.records?.map((r) => r.id)).toEqual([2]);
    expect(toasts.current?.message).toBe(t('toast.removed', { title: '영상 1' }));
    expect(toasts.current?.undo).toBe(true);
    const commit = later<void>();
    api.removeLibraryRecord.mockReturnValueOnce(commit.promise);
    let done = false;
    void toasts.clear().then(() => (done = true));
    await flush();
    expect(api.removeLibraryRecord).toHaveBeenLastCalledWith(1, 'commit');
    expect(done).toBe(false);
    commit.resolve();
    await flush();
    expect(done).toBe(true);
  });

  it('연달아 지우면 한 장으로 합치고, 되돌리기는 모두 되돌린다', async () => {
    const s = await open([rec(1), rec(2)]);
    await s.forget(rec(1));
    await s.forget(rec(2));
    expect(toasts.visible).toHaveLength(1);
    expect(toasts.current?.message).toBe(t('toast.removedMany', { n: '2' }));
    api.removeLibraryRecord.mockClear();
    api.listLibrary.mockClear();
    expect(toasts.undoLatest()).toBe(true);
    await flush();
    expect(api.removeLibraryRecord.mock.calls).toEqual([
      [1, 'undo'],
      [2, 'undo'],
    ]);
    expect(api.listLibrary).toHaveBeenCalled();
    expect(s.records?.map((r) => r.id)).toEqual([1, 2]);
  });

  it('여럿을 한꺼번에 지우면 한 장이고, 되돌리기는 모두 되돌린 뒤 한 번만 읽는다', async () => {
    const s = await open([rec(1), rec(2), rec(3)]);
    await s.forget(rec(1), rec(3));
    expect(s.records?.map((r) => r.id)).toEqual([2]);
    expect(toasts.visible).toHaveLength(1);
    expect(toasts.current?.message).toBe(t('toast.removedMany', { n: '2' }));
    api.removeLibraryRecord.mockClear();
    api.listLibrary.mockClear();
    toasts.undoLatest();
    await flush();
    expect(api.removeLibraryRecord.mock.calls).toEqual([
      [1, 'undo'],
      [3, 'undo'],
    ]);
    expect(api.listLibrary).toHaveBeenCalledTimes(1);
  });

  it('한꺼번에 지우다 거부되면 이미 뺀 것만 빠지고 되돌릴 수 있다', async () => {
    const s = await open([rec(1), rec(2)]);
    api.removeLibraryRecord.mockResolvedValueOnce(undefined).mockRejectedValueOnce(appError('settings'));
    await expect(s.forget(rec(1), rec(2))).rejects.toMatchObject({ code: 'settings' });
    expect(s.records?.map((r) => r.id)).toEqual([2]);
    expect(toasts.current?.message).toBe(t('toast.removed', { title: '영상 1' }));
    expect(toasts.current?.undo).toBe(true);
  });

  it('셸이 hold를 거부하면 목록은 그대로이고 오류를 던진다(부른 자리에서 알린다)', async () => {
    const s = await open([rec(1)]);
    api.removeLibraryRecord.mockRejectedValueOnce(appError('settings'));
    await expect(s.forget(rec(1))).rejects.toMatchObject({ code: 'settings' });
    expect(s.records).toHaveLength(1);
    expect(toasts.items).toHaveLength(0);
  });

  it('확정에 실패하면 알리고 목록을 다시 읽는다', async () => {
    const s = await open([rec(1)]);
    await s.forget(rec(1));
    api.removeLibraryRecord.mockRejectedValueOnce(appError('settings'));
    toasts.dismiss(toasts.current!.id);
    await flush();
    expect(toasts.current?.kind).toBe('danger');
    // 쓰지 못한 것은 설정이 아니라 받은 기록이다
    expect(toasts.current?.message).toBe(t('files.saveFailed'));
    expect(s.records?.map((r) => r.id)).toEqual([1]);
  });
});

describe('로그인 화면에서 누른 되돌리기', () => {
  it('거절되면 로그인한 뒤 먼저 되돌리고 목록을 읽는다', async () => {
    const s = await open([rec(1)]);
    await s.forget(rec(1));
    api.removeLibraryRecord.mockRejectedValueOnce(appError('notLoggedIn'));
    toasts.undoLatest();
    await flush();
    api.removeLibraryRecord.mockClear();
    api.listLibrary.mockClear();
    await s.unlocked();
    expect(api.removeLibraryRecord.mock.calls).toEqual([[1, 'undo']]);
    expect(api.removeLibraryRecord.mock.invocationCallOrder[0]).toBeLessThan(api.listLibrary.mock.invocationCallOrder[0]);
    api.removeLibraryRecord.mockClear();
    await s.unlocked();
    expect(api.removeLibraryRecord).not.toHaveBeenCalled();
  });
});
