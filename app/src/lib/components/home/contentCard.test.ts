import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MINE } from '../../../test/channelFixtures';
import { libraryRecord as rec } from '../../../test/fixtures';
import { err, job, prog } from '../../../test/jobFixtures';
import type { JobDto, LibraryFileDto, LibraryRecordDto } from '../../bindings';
import { t } from '../../copy/ko';
import { videoCards } from '../../home/cards';
import { revealLabel } from '../../platform';

vi.mock('../../api', () => ({
  revealLibraryFile: vi.fn(async () => {}),
  checkLibraryFiles: vi.fn(async (ids: number[]): Promise<LibraryFileDto[]> => ids.map((id) => ({ id, state: 'present' }))),
}));
const api = await import('../../api');
const { default: CardGrid } = await import('./CardGrid.svelte');
const { download } = await import('../../stores/download.svelte');
const { files } = await import('../../stores/files.svelte');
const { jobs } = await import('../../stores/jobs.svelte');
const { emptyJobs } = await import('../../stores/jobs.apply');
const { library } = await import('../../stores/library.svelte');
const { live } = await import('../../stores/live.svelte');
const { platform } = await import('../../stores/platform.svelte');
const { toasts } = await import('../../stores/toast.svelte');

const video = (over = {}) => ({ videoNo: 1, title: '첫 영상', replay: true, publishedMs: null, publishDate: '2026-01-05 12:00:00', durationSecs: 11_265, adult: false, thumbnail: null, ...over });
const list = (over = {}) => ({ channelId: MINE.channelId, videos: [video(over)], truncated: false, fetchedAt: 1_900_000_000, error: null });
const setJobs = (...all: JobDto[]) => {
  jobs.state = { ...emptyJobs(), jobs: new Map(all.map((j) => [j.id, j])), progress: new Map(all.flatMap((j) => (j.progress ? [[j.id, j.progress] as const] : []))) };
};
const cardsOf = (records: LibraryRecordDto[], over = {}, gone = false) =>
  videoCards(gone ? { ...list(), videos: [] } : list(over), records, [...jobs.state.jobs.values()], MINE.channelId);
const show = (records: LibraryRecordDto[] = [], over = {}, gone = false) => {
  library.records = records;
  return render(CardGrid, { cards: cardsOf(records, over, gone) });
};
const titleButton = () => document.querySelector<HTMLElement>('[data-card-title]')!;
const reveal = () => revealLabel(platform.os);

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  setJobs();
  library.records = null;
  void toasts.clear();
  vi.mocked(api.checkLibraryFiles).mockImplementation(async (ids) => ids.map((id) => ({ id, state: 'present' })));
});

describe('카드의 이름과 설명', () => {
  it('제목 단추의 이름에 누르면 되는 일이, 설명에 종류·날짜·길이가 있다', () => {
    show();
    expect(titleButton()).toHaveAccessibleName(/^첫 영상\s*, 다운로드…$/);
    expect(titleButton()).toHaveAccessibleDescription(/지난 방송 · .*1\. 5\..*3시간 7분/);
    expect(screen.getByText('3:07:45')).toBeInTheDocument();
  });

  it('제목이 비었으면 종류를 제목 자리에 쓴다', () => {
    show([], { title: ' ', replay: false });
    expect(titleButton()).toHaveAccessibleName(/^업로드한 영상/);
  });

  it('단추 안에 단추가 없다', () => {
    show([rec(1), rec(2, { content: { kind: 'video', videoNo: 1 } })]);
    expect(document.querySelector('button button')).toBeNull();
  });

  it('길이와 날짜를 모르면 그 자리를 비운다', () => {
    show([], { durationSecs: null, publishDate: null });
    expect(titleButton()).toHaveAccessibleDescription('지난 방송');
  });
});

describe('작업이 있는 카드', () => {
  const mine = (over: Partial<JobDto>) => job(1, over);

  it('받는 중이면 퍼센트이고 무엇의 값인지 숨은 말이 있다', () => {
    setJobs(mine({ status: 'running', progress: prog() }));
    show();
    expect(titleButton()).toHaveAccessibleDescription(new RegExp(`^${t('job.phase.downloading')}\\s*57% `));
    expect(document.querySelector('.bar')).toHaveAttribute('data-state', 'active');
  });

  it.each([
    ['준비 중', mine({ status: 'running', progress: prog({ phase: 'resolving', bytes: 0, totalBytes: null }) }), t('job.status.resolving'), false],
    ['대기', mine({ status: 'queued' }), t('job.status.queued'), false],
    ['실패', mine({ status: 'failed', error: err('network'), partialBytes: 9, progress: prog() }), t('card.failed'), false],
    ['일시정지', mine({ status: 'paused', partialBytes: 9, progress: prog() }), t('card.paused', { percent: '57%' }), true],
    ['얼마나 받았는지 모르는 일시정지', mine({ status: 'paused' }), t('job.status.paused'), false],
  ])('%s', (_n, j, badge, bar) => {
    setJobs(j);
    show();
    expect(screen.getByText(badge)).toBeInTheDocument();
    expect(document.querySelector('.bar') !== null).toBe(bar);
  });

  it('막 끝났으면 기록이 오기 전에도 받은 것으로 보인다. 구간이나 소리만이면 일부만이다', () => {
    const at = (over: Partial<JobDto>) => {
      setJobs(mine({ status: 'completed', finishedAt: 200, finalBytes: 9, ...over }));
      const { unmount } = render(CardGrid, { cards: videoCards(list(), [], [...jobs.state.jobs.values()], MINE.channelId, 100) });
      const text = document.querySelector('.badge-status')?.textContent?.trim();
      unmount();
      return text;
    };
    expect(at({})).toBe(t('home.filter.full'));
    expect(at({ range: { startMs: 0, endMs: 1000 } })).toBe(t('home.filter.part'));
    expect(at({ audioOnly: true })).toBe(t('home.filter.part'));
  });

  it('누르면 목록의 그 작업으로 간다', async () => {
    const go = vi.spyOn(jobs, 'reveal').mockImplementation(() => {});
    setJobs(mine({ status: 'failed' }));
    show([rec(1)]);
    expect(titleButton()).toHaveAccessibleName(new RegExp(t('card.open.job')));
    await fireEvent.click(titleButton());
    expect(go).toHaveBeenCalledWith(1);
  });

  it('퍼센트가 바뀌어도 제목 단추는 같은 요소다', async () => {
    setJobs(mine({ status: 'running', progress: prog() }));
    show();
    const before = titleButton();
    jobs.state = { ...jobs.state, progress: new Map([[1, prog({ bytes: 4_000_000_000 })]]) };
    await tick();
    expect(screen.getByText('93%')).toBeInTheDocument();
    expect(titleButton()).toBe(before);
  });
});

describe('받은 카드', () => {
  it('배지와 상태 표지', () => {
    show([rec(1)]);
    expect(screen.getByText(t('home.filter.full')).closest('[data-tone]')).toHaveAttribute('data-tone', 'done');
    expect(document.querySelector('article')).toHaveAttribute('data-status', 'full');
    expect(document.querySelector('article')).toHaveAttribute('data-guide', 'card');
  });

  it('누르면 다운로드 창, 폴더 단추는 폴더를 연다', async () => {
    const open = vi.spyOn(download, 'openCard').mockImplementation(() => {});
    show([rec(1)]);
    await fireEvent.click(titleButton());
    expect(open).toHaveBeenCalledWith({ kind: 'video', videoNo: 1 }, titleButton());
    await fireEvent.click(screen.getByRole('button', { name: t('a11y.cardAction', { title: '첫 영상', action: reveal() }) }));
    expect(api.revealLibraryFile).toHaveBeenCalledWith(1);
  });

  it('폴더를 열지 못하면 알리고 파일을 다시 확인한다', async () => {
    vi.mocked(api.revealLibraryFile).mockRejectedValueOnce(err('fileMissing'));
    const again = vi.spyOn(library, 'recheck').mockResolvedValue();
    const push = vi.spyOn(toasts, 'push');
    show([rec(1)]);
    await fireEvent.click(screen.getByRole('button', { name: new RegExp(reveal()) }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.any(String), 'danger'));
    expect(again).toHaveBeenCalledWith([1]);
  });

  it('누른 폴더 단추가 파일이 없어져 사라지면 초점은 그 카드의 제목으로 간다', async () => {
    vi.mocked(api.revealLibraryFile).mockRejectedValueOnce(err('fileMissing'));
    show([rec(31, { content: { kind: 'video', videoNo: 1 } })]);
    await waitFor(() => expect(api.checkLibraryFiles).toHaveBeenCalled());
    const folder = screen.getByRole('button', { name: new RegExp(reveal()) });
    vi.mocked(api.checkLibraryFiles).mockResolvedValue([{ id: 31, state: 'missing' }]);
    folder.focus();
    await fireEvent.click(folder);
    await waitFor(() => expect(folder).not.toBeInTheDocument());
    await waitFor(() => expect(titleButton()).toHaveFocus());
  });

  it('파일이 여럿이면 파일 창을 연다. 구간은 줄에서 연다', async () => {
    const open = vi.spyOn(files, 'openFile').mockImplementation(() => {});
    show([rec(1), rec(2, { content: { kind: 'video', videoNo: 1 } })]);
    await fireEvent.click(screen.getByRole('button', { name: t('a11y.cardAction', { title: '첫 영상', action: t('card.files') }) }));
    expect(open.mock.calls[0][0]).toEqual([2, 1]);
    expect(open.mock.calls[0][1]?.returnTo?.()).toBe(titleButton());
    expect(screen.queryByRole('button', { name: t('card.note.files', { n: 2 }) })).toBeNull();
  });

  it('구간만 받았으면 그 줄이 단추다', async () => {
    const open = vi.spyOn(files, 'openFile').mockImplementation(() => {});
    show([rec(1, { range: { startMs: 0, endMs: 9000 } })]);
    expect(screen.getByText(t('home.filter.part'))).toBeInTheDocument();
    await fireEvent.click(screen.getByRole('button', { name: t('card.note.ranges', { n: 1 }) }));
    expect(open).toHaveBeenCalled();
  });

  it('없어진 파일을 먼저 보인다', async () => {
    vi.mocked(api.checkLibraryFiles).mockResolvedValue([
      { id: 21, state: 'missing' },
      { id: 22, state: 'present' },
    ]);
    const open = vi.spyOn(files, 'openFile').mockImplementation(() => {});
    const same = { content: { kind: 'video', videoNo: 1 } } as const;
    show([rec(21, same), rec(22, same)]);
    const line = await screen.findByRole('button', { name: `${t('card.note.someMissing', { n: 2, m: 1 })}, ${t('file.pick')}` });
    await fireEvent.click(line);
    expect(open.mock.calls[0][0]).toEqual([21, 22]);
  });

  it('치지직에서 사라진 영상은 누르면 폴더를 연다', async () => {
    show([rec(1, { channelId: MINE.channelId, finishedAt: 5 })], {}, true);
    expect(screen.getByText(t('card.note.gone'))).toBeInTheDocument();
    expect(document.querySelector('article')).not.toHaveAttribute('data-guide');
    await fireEvent.click(titleButton());
    expect(api.revealLibraryFile).toHaveBeenCalledWith(1);
  });

  it('같은 방송을 녹화한 파일이 있으면 그 카드로 간다', async () => {
    const go = vi.spyOn(live, 'reveal').mockImplementation(() => {});
    show([rec(7, { origin: 'recorded', content: { kind: 'live', channelId: 'c' }, linkedVideo: 1 })]);
    await fireEvent.click(screen.getByRole('button', { name: t('card.note.recorded') }));
    expect(go).toHaveBeenCalledWith(1);
  });
});

describe('그림과 누름', () => {
  it('목록 그림 → 저장한 그림 → 아이콘', async () => {
    show([rec(1, { thumb: 'saved.jpg' })], { thumbnail: 'list.jpg' });
    const img = () => document.querySelector('[data-thumb] img');
    expect(img()).toHaveAttribute('src', 'list.jpg');
    await fireEvent.error(img()!);
    expect(img()).toHaveAttribute('src', 'saved.jpg');
    await fireEvent.error(img()!);
    expect(img()).toBeNull();
  });

  it('글을 끌어 고르다 뗀 것은 누름이 아니다', async () => {
    const open = vi.spyOn(download, 'openCard').mockImplementation(() => {});
    show();
    const s = { isCollapsed: false, containsNode: () => true } as unknown as Selection;
    const sel = vi.spyOn(window, 'getSelection').mockReturnValue(s);
    await fireEvent.pointerUp(titleButton());
    await fireEvent.click(titleButton());
    expect(open).not.toHaveBeenCalled();
    sel.mockReturnValue(null);
    await new Promise((r) => setTimeout(r));
    await fireEvent.click(titleButton());
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('보이는 카드의 파일만 확인하고, 기록이 없는 카드는 보지 않는다', async () => {
    const seen: { el: Element; on: (v: boolean) => void }[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private cb: (l: { target: Element; isIntersecting: boolean }[]) => void) {}
        observe(el: Element) {
          seen.push({ el, on: (isIntersecting) => this.cb([{ target: el, isIntersecting }]) });
        }
        unobserve() {}
      },
    );
    const { unmount } = show();
    expect(seen).toHaveLength(0);
    unmount();
    show([rec(1)]);
    expect(seen).toHaveLength(1);
    await tick();
    expect(api.checkLibraryFiles).not.toHaveBeenCalled();
    seen[0].on(true);
    await waitFor(() => expect(api.checkLibraryFiles).toHaveBeenCalledWith([1]));
    vi.unstubAllGlobals();
  });
});
