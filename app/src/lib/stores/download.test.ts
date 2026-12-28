// 다운로드 창 스토어(계약 10 §1.1·§5.2): 여는 길 둘, 늦은 답, 초안, 닫을 때의 정리와 초점.
import { mockIPC } from '@tauri-apps/api/mocks';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { libraryRecord, resolved } from '../../test/fixtures';
import type { AppError, ContentRef, ResolvedDto } from '../bindings';
import { channels } from './channels.svelte';
import { DownloadStore } from './download.svelte';
import { jobs } from './jobs.svelte';
import { library } from './library.svelte';
import { resolver } from './resolve.svelte';
import { ui } from './ui.svelte';

const video = (videoNo: number): ContentRef => ({ kind: 'video', videoNo });
const view = (videoNo: number, over: Partial<ResolvedDto> = {}) => resolved({ url: `https://chzzk.naver.com/video/${videoNo}`, content: video(videoNo), ...over });
const settled = () => new Promise((ok) => setTimeout(ok));
const error = { code: 'network', message: '', stage: null, resumable: false, payload: null };

let store: DownloadStore;
let calls: string[];
/** 주소 → 답. 함수면 부를 때마다 */
let answer: (url: string) => unknown;
const button = () => {
  const b = document.createElement('button');
  document.body.append(b);
  return b;
};

beforeEach(() => {
  store = new DownloadStore();
  calls = [];
  answer = (url) => view(Number(url.split('/').pop()));
  mockIPC((cmd, args) => {
    if (cmd !== 'resolve') return null;
    const { url } = args as { url: string };
    calls.push(url);
    return answer(url);
  });
  resolver.close();
  resolver.input = '';
  library.records = [];
  library.error = null;
  channels.reset();
});
afterEach(() => {
  document.body.replaceChildren();
  ui.urlTarget = null;
  vi.restoreAllMocks();
});

describe('카드로 열기', () => {
  it('바로 열리고 주소를 한 번 불러온다. 주소 칸의 글과 전역 불러오기는 그대로다', async () => {
    resolver.input = '적던 글';
    store.openCard(video(1), button());
    expect(store.phase).toBe('loading');
    expect(store.target?.key).toBe('video:1');
    await settled();
    expect(calls).toEqual(['https://chzzk.naver.com/video/1']);
    expect(store.phase).toBe('ready');
    expect(store.view?.content).toEqual(video(1));
    expect([resolver.input, resolver.state.kind]).toEqual(['적던 글', 'idle']);
  });

  it('목록과 받은 기록에서 제목·그림·길이·종류를 먼저 채운다', () => {
    channels.videos = {
      channelId: 'c', truncated: false, fetchedAt: 0, error: null,
      videos: [{ videoNo: 1, title: '목록 제목', replay: true, publishedMs: null, publishDate: '2026-12-24 10:00:00', durationSecs: 90, adult: false, thumbnail: 'thumb:1' }],
    };
    library.records = [libraryRecord(2, { title: '기록 제목', thumb: 'thumb:2' })];
    store.openCard(video(1), button());
    expect(store.preview).toEqual({ title: '목록 제목', thumb: 'thumb:1', durationSecs: 90, date: '2026-12-24 10:00:00', kind: 'replay' });
    store.openCard(video(2), button());
    expect(store.preview).toEqual({ title: '기록 제목', thumb: 'thumb:2', durationSecs: 3600, date: null, kind: null });
    store.openCard(video(3), button());
    expect(store.preview).toBeNull();
  });

  it('닫은 뒤 온 답과 다른 영상으로 바뀐 뒤 온 답은 버린다', async () => {
    const waits = new Map<string, (v: unknown) => void>();
    answer = (url) => new Promise((ok) => waits.set(url, ok));
    store.openCard(video(1), button());
    await settled();
    store.close();
    waits.get('https://chzzk.naver.com/video/1')!(view(1));
    await settled();
    expect(store.phase).toBe('closed');

    store.openCard(video(2), button());
    await settled();
    store.openCard(video(3), button());
    await settled();
    waits.get('https://chzzk.naver.com/video/3')!(view(3));
    await settled();
    store.setMode('range');
    waits.get('https://chzzk.naver.com/video/2')!(view(2));
    await settled();
    expect(store.view?.content).toEqual(video(3));
    // 고르던 쪽도 그대로다
    expect(store.mode).toBe('range');
  });

  it('실패하면 오류이고 다시 시도하면 같은 영상을 다시 불러온다', async () => {
    answer = () => Promise.reject(error);
    store.openCard(video(1), button());
    await settled();
    expect([store.phase, store.error?.code]).toEqual(['error', 'network']);
    answer = () => view(1);
    void store.retry();
    expect(store.phase).toBe('loading');
    await settled();
    expect(store.phase).toBe('ready');
    expect(calls).toHaveLength(2);
  });
});

describe('고른 쪽', () => {
  it('전체를 받은 영상은 구간부터, 구간을 못 쓰는 영상은 늘 전체', async () => {
    library.records = [libraryRecord(1)];
    store.openCard(video(1), button());
    await settled();
    expect(store.mode).toBe('range');
    store.setMode('whole');
    expect(store.mode).toBe('whole');

    answer = () => view(2, { meta: { ...view(2).meta, kind: 'clip' } });
    store.openCard(video(2), button());
    await settled();
    store.setMode('range');
    expect(store.mode).toBe('whole');
  });

  it('받은 파일이 없다는 것을 늦게 알면 전체로 다시 고르고, 사람이 고른 뒤에는 그대로 둔다', async () => {
    library.records = [libraryRecord(1)];
    const state = vi.spyOn(library, 'fileState').mockReturnValue(null);
    store.openCard(video(1), button());
    await settled();
    expect(store.mode).toBe('range');
    state.mockReturnValue('missing');
    store.reguess();
    expect(store.mode).toBe('whole');

    store.setMode('range');
    store.reguess();
    expect(store.mode).toBe('range');
  });

  it('기록을 읽기 전에 열었으면 읽은 뒤에 정한다', async () => {
    library.records = null;
    library.error = null;
    store.openCard(video(1), button());
    await settled();
    expect(store.mode).toBe('whole');
    vi.spyOn(library, 'fileState').mockReturnValue('present');
    library.records = [libraryRecord(1)];
    store.reguess();
    expect(store.mode).toBe('range');
  });

  it('기록을 읽지 못했으면 전체로 정한다. 나중에 읽혀도 넘어가지 않는다', async () => {
    library.records = null;
    library.error = error as AppError;
    store.openCard(video(1), button());
    await settled();
    library.records = [libraryRecord(1)];
    library.error = null;
    store.reguess();
    expect(store.mode).toBe('whole');
  });

  it('파일이 있는지 알고 나면 정해진 것이다. 그 뒤에 새 기록이 생기거나 드라이브가 빠져도 넘어가지 않는다', async () => {
    library.records = [libraryRecord(1)];
    const state = vi.spyOn(library, 'fileState').mockReturnValue('present');
    store.openCard(video(1), button());
    await settled();
    expect(store.mode).toBe('range');
    state.mockReturnValue('driveMissing');
    store.reguess();
    expect(store.mode).toBe('range');

    library.records = [];
    store.openCard(video(2), button());
    await settled();
    library.records = [libraryRecord(2, { content: video(2) })];
    state.mockReturnValue('present');
    store.reguess();
    expect(store.mode).toBe('whole');
  });
});

describe('주소로 열기', () => {
  async function byUrl(no = 1) {
    answer = () => view(no);
    await resolver.load(`https://chzzk.naver.com/video/${no}`);
    if (resolver.state.kind !== 'ready') throw new Error('불러오지 못했다');
    store.openResolved(resolver.state.view);
  }
  it('불러오지 않고 바로 준비되고, 다시 불러오기는 전역 불러오기를 쓴다', async () => {
    await byUrl();
    expect(store.phase).toBe('ready');
    expect(calls).toHaveLength(1);
    expect(store.source).toBe(resolver);
  });
  it('아무것도 넣지 않고 닫으면 주소 칸의 글을 남기고 한 번만 정리한다', async () => {
    const close = vi.spyOn(resolver, 'close');
    const finish = vi.spyOn(resolver, 'finish');
    await byUrl();
    close.mockClear();
    store.close();
    store.close();
    expect([close.mock.calls.length, finish.mock.calls.length]).toEqual([1, 0]);
    expect(resolver.input).toBe('https://chzzk.naver.com/video/1');
  });
  it('구간 둘을 넣고 닫아도 주소 칸은 닫힐 때 한 번만 비운다', async () => {
    const finish = vi.spyOn(resolver, 'finish');
    await byUrl();
    store.added('range');
    store.added('range');
    expect([store.enqueuedCount, store.phase, finish.mock.calls.length]).toEqual([2, 'ready', 0]);
    store.close();
    expect([store.lastClose, finish.mock.calls.length, resolver.input]).toEqual(['cancel', 1, '']);
  });
  it('전역 불러오기에 없는 영상을 주어도 열린다', () => {
    store.openResolved(view(4));
    expect([store.phase, store.view?.content]).toEqual(['ready', video(4)]);
    expect(resolver.state.kind).toBe('idle');
  });
});

describe('넣은 뒤', () => {
  it('전체를 넣으면 닫히고 까닭이 남는다. 다시 열면 처음부터 센다', async () => {
    store.openCard(video(1), button());
    await settled();
    expect(store.lastClose).toBeNull();
    store.added('whole');
    expect([store.phase, store.lastClose, store.enqueuedCount]).toEqual(['closed', 'enqueue', 1]);
    store.openCard(video(1), button());
    expect([store.lastClose, store.enqueuedCount]).toEqual([null, 0]);
  });
});

describe('초안', () => {
  const draft = { start: '0:01:00', end: '', qualityId: 'q720', audio: false, fileName: '새 이름' };
  it('영상마다 따로 남고 다시 열면 구간부터다', async () => {
    store.openCard(video(1), button());
    await settled();
    store.saveDraft('video:1', draft);
    store.close();
    store.openCard(video(2), button());
    await settled();
    expect([store.draft, store.mode]).toEqual([null, 'whole']);
    store.close();
    store.openCard(video(1), button());
    await settled();
    expect([store.draft, store.mode]).toEqual([draft, 'range']);
  });
  it('전체를 넣으면 지우고, 닫힌 창의 늦은 쓰기는 받지 않는다', async () => {
    store.openCard(video(1), button());
    await settled();
    store.saveDraft('video:1', draft);
    store.added('whole');
    store.saveDraft('video:1', draft);
    store.openCard(video(1), button());
    expect(store.draft).toBeNull();
  });
});

describe('닫을 때 초점', () => {
  const bar = () => {
    const section = document.createElement('section');
    section.className = 'download-bar';
    section.innerHTML = '<button aria-controls="download-panel"></button>';
    document.body.append(section);
    return section.firstElementChild as HTMLElement;
  };
  it('연 카드 → [다운로드 n] → 주소 칸', () => {
    const url = button();
    ui.urlTarget = { focus: () => url.focus(), paste: () => {} };
    const opener = button();
    store.openCard(video(1), opener);
    store.close();
    store.returnFocus();
    expect(document.activeElement).toBe(opener);

    const count = bar();
    store.openCard(video(1), opener);
    opener.remove();
    store.close();
    store.returnFocus();
    expect(document.activeElement).toBe(count);

    store.openCard(video(1), opener);
    count.parentElement!.remove();
    store.close();
    store.returnFocus();
    expect(document.activeElement).toBe(url);
  });
  it('연 자리를 모른 채 열었으면(body) 초점을 버리지 않고 [다운로드 n]으로', () => {
    const count = bar();
    store.openCard(video(1), document.body);
    store.close();
    store.returnFocus();
    expect(document.activeElement).toBe(count);
  });
  it('주소로 열었으면 주소 칸, 조용히 닫으면 옮기지 않는다, 목록에서 보기면 그 작업', () => {
    const url = button();
    bar();
    ui.urlTarget = { focus: () => url.focus(), paste: () => {} };
    store.openResolved(view(1));
    store.close();
    store.returnFocus();
    expect(document.activeElement).toBe(url);

    url.blur();
    store.openResolved(view(1));
    store.close({ quiet: true });
    store.returnFocus();
    expect(document.activeElement).toBe(document.body);

    const reveal = vi.spyOn(jobs, 'reveal');
    store.openResolved(view(1));
    store.close({ job: 7 });
    store.returnFocus();
    expect(reveal).toHaveBeenCalledWith(7);
    flushSync();
  });
});
