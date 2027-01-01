import { describe, expect, it } from 'vitest';
import { err, job } from '../../test/jobFixtures';
import { libraryRecord as rec } from '../../test/fixtures';
import type { ChannelClipDto, ChannelClipsDto, ChannelVideoDto, ChannelVideosDto, JobStatus, LibraryFileState, LibraryRecordDto } from '../bindings';
import { type Card, cardAction, cardFolder, cardNotes, clipCards, countCards, filterCards, sortCards, videoCards } from './cards';

const CH = 'channel-a';
const FETCHED = 1_767_400_000;

const video = (videoNo: number, day: number, over: Partial<ChannelVideoDto> = {}): ChannelVideoDto => ({
  videoNo,
  title: `영상 ${videoNo}`,
  replay: true,
  publishedMs: Date.UTC(2026, 0, day, 3),
  publishDate: `2026-01-${String(day).padStart(2, '0')} 12:00:00`,
  durationSecs: 600,
  adult: false,
  thumbnail: `t${videoNo}`,
  ...over,
});
const videos = (list: ChannelVideoDto[], over: Partial<ChannelVideosDto> = {}): ChannelVideosDto => ({
  channelId: CH,
  videos: list,
  truncated: false,
  fetchedAt: FETCHED,
  error: null,
  ...over,
});
const clip = (clipId: string, day: number): ChannelClipDto => ({
  clipId,
  title: `클립 ${clipId}`,
  createdDate: `2026-01-${String(day).padStart(2, '0')} 12:00:00`,
  durationSecs: 30,
  adult: false,
  thumbnail: null,
});
const clips = (list: ChannelClipDto[], over: Partial<ChannelClipsDto> = {}): ChannelClipsDto => ({
  channelId: CH,
  clips: list,
  nextCursor: null,
  truncated: false,
  fetchedAt: FETCHED,
  error: null,
  ...over,
});
const mine = (id: number, over: Partial<LibraryRecordDto> = {}) => rec(id, { channelId: CH, ...over });
const clipRec = (id: number, clipId: string, over: Partial<LibraryRecordDto> = {}) => mine(id, { content: { kind: 'clip', clipId }, ...over });
const range = (start: number, end: number) => ({ startMs: start * 1000, endMs: end * 1000 });
const recording = (id: number, linkedVideo: number | null) =>
  mine(id, { origin: 'recorded', playbackKind: 'live', content: { kind: 'live', channelId: CH }, linkedVideo });
const keys = (cards: Card[]) => cards.map((c) => c.key);
const states = (m: Record<number, LibraryFileState | null>) => (id: number) => m[id] ?? null;
const present = states({});
const one = (records: LibraryRecordDto[], no = 1) => videoCards(videos([video(no, 5)]), records, [], CH)[0];

describe('상태(30 가-7)', () => {
  it.each([
    ['기록 없음', [], 'none'],
    ['구간만', [mine(1, { range: range(0, 60) })], 'part'],
    ['구간을 합치면 전체', [mine(1, { range: range(0, 300) }), mine(2, { content: { kind: 'video', videoNo: 1 }, range: range(300, 600) })], 'part'],
    ['전체와 구간', [mine(1), mine(2, { content: { kind: 'video', videoNo: 1 }, range: range(0, 60) })], 'full'],
    ['오디오만', [mine(1, { audioOnly: true })], 'part'],
    ['어느 부분인지 모름', [mine(1, { rangeUnknown: true })], 'part'],
    ['녹화만', [recording(9, 1)], 'none'],
  ] as const)('%s', (_n, records, status) => {
    expect(one([...records]).status).toBe(status);
  });

  it('클립은 일부만 받아도 다운로드함이다', () => {
    const [c] = clipCards(clips([clip('A', 1)]), true, [clipRec(1, 'A', { audioOnly: true })], [], CH);
    expect(c.status).toBe('full');
  });

  it('녹화는 records가 아니라 recordings에 든다. 최근 기록이 앞이다', () => {
    const c = one([mine(1, { finishedAt: 10 }), mine(2, { content: { kind: 'video', videoNo: 1 }, finishedAt: 20 }), recording(3, 1)]);
    expect(c.records.map((r) => r.id)).toEqual([2, 1]);
    expect(c.recordings.map((r) => r.id)).toEqual([3]);
    expect(c.lastFinishedAt).toBe(20);
  });
});

describe('카드의 작업 고르기', () => {
  const pick = (...list: [id: number, status: JobStatus, createdAt?: number][]) =>
    videoCards(videos([video(1, 5)]), [], list.map(([id, status, createdAt = id]) => job(id, { status, createdAt, content: { kind: 'video', videoNo: 1 } })), CH)[0].job;

  it('받는 중, 실패, 멈춤, 대기 순이다', () => {
    expect(pick([1, 'running'], [2, 'failed'], [3, 'paused'], [4, 'queued'])).toEqual({ id: 1, status: 'running' });
    expect(pick([1, 'pausing'], [2, 'failed'])?.id).toBe(1);
    expect(pick([2, 'failed'], [3, 'paused'], [4, 'queued'])?.id).toBe(2);
    expect(pick([3, 'interrupted'], [4, 'queued'])?.id).toBe(3);
    expect(pick([4, 'queued'])?.id).toBe(4);
  });

  it('같은 순위면 나중에 넣은 것이다', () => {
    expect(pick([1, 'failed', 50], [2, 'failed', 40])?.id).toBe(1);
    expect(pick([1, 'pausing', 40], [2, 'running', 50])?.id).toBe(2);
  });

  it('막 끝난 작업은 기록을 다시 읽을 때까지 남는다: 그 사이 받지 않은 카드로 보이지 않게', () => {
    const done = job(1, { status: 'completed', finishedAt: 100, content: { kind: 'video', videoNo: 1 } });
    const at = (readAt: number) => videoCards(videos([video(1, 5)]), [], [done], CH, readAt)[0].job;
    expect(at(99.5)).toEqual({ id: 1, status: 'completed' });
    expect(at(101)).toBeNull();
  });

  it('끝난 작업과 다른 영상의 작업은 고르지 않는다', () => {
    expect(pick([1, 'completed'], [2, 'skipped'])).toBeNull();
    expect(videoCards(videos([video(1, 5)]), [], [job(2, { status: 'running' })], CH)[0].job).toBeNull();
    expect(clipCards(clips([clip('A', 1)]), true, [], [job(1, { status: 'running', kind: 'clip', content: { kind: 'clip', clipId: 'A' } })], CH)[0].job?.id).toBe(1);
  });
});

describe('목록에 없는 기록', () => {
  const gone = (list: Partial<ChannelVideosDto>, over: Partial<LibraryRecordDto> = {}) =>
    videoCards(videos([video(1, 5)], list), [mine(2, { finishedAt: FETCHED - 100, ...over })], [], CH).find((c) => c.key === 'v2');

  it('끝까지 새로 받은 목록에 없으면 사라진 영상이다', () => {
    expect(gone({})?.gone).toBe(true);
  });

  it('덜 받은 목록·저장본·목록보다 늦게 받은 기록이면 사라졌다고 하지 않는다', () => {
    expect(gone({ truncated: true })?.gone).toBe(false);
    expect(gone({ error: err('network') })?.gone).toBe(false);
    expect(gone({}, { finishedAt: FETCHED })?.gone).toBe(false);
    expect(videoCards(null, [mine(2)], [], CH)[0].gone).toBe(false);
  });

  it('같은 영상의 기록 하나라도 목록보다 늦으면 사라졌다고 하지 않는다', () => {
    const again = mine(3, { content: { kind: 'video', videoNo: 2 }, finishedAt: FETCHED + 1 });
    const cards = videoCards(videos([]), [mine(2, { finishedAt: FETCHED - 100 }), again], [], CH);
    expect(cards).toHaveLength(1);
    expect(cards[0].gone).toBe(false);
  });

  it('클립은 다음 쪽이 있는 동안 사라졌다고 하지 않고, 날짜 자리에 있다가 다음 쪽과 한 장이 된다', () => {
    const r = clipRec(1, 'B', { publishedAt: '2026-01-05 12:00:00', finishedAt: FETCHED - 100 });
    const first = clipCards(clips([clip('A', 9), clip('C', 2)], { nextCursor: 'p1' }), false, [r], [], CH);
    expect(keys(first)).toEqual(['cA', 'cB', 'cC']);
    expect(first[1].gone).toBe(false);
    const all = clipCards(clips([clip('A', 9), clip('B', 5), clip('C', 2)]), true, [r], [], CH);
    expect(keys(all)).toEqual(['cA', 'cB', 'cC']);
    expect(all[1].records).toHaveLength(1);
    expect(clipCards(clips([clip('A', 9)]), true, [r], [], CH)[1].gone).toBe(true);
    expect(clipCards(clips([clip('A', 9)], { truncated: true }), true, [r], [], CH)[1].gone).toBe(false);
  });

  it('같은 ID가 두 번 오면 처음 것만 쓴다', () => {
    expect(clipCards(clips([clip('A', 9), { ...clip('A', 9), title: '나중' }]), true, [], [], CH).map((c) => c.title)).toEqual(['클립 A']);
  });
});

describe('번호가 바뀐 영상과 채널', () => {
  it('이어진 번호가 목록에 있으면 그 카드에 붙고 옛 번호의 카드는 없다', () => {
    const cards = videoCards(videos([video(1, 5)]), [mine(7, { linkedVideo: 1, finishedAt: 1 })], [], CH);
    expect(keys(cards)).toEqual(['v1']);
    expect(cards[0].status).toBe('full');
  });

  it('이어진 번호도 목록에 없으면 같은 영상으로 카드 한 장이다', () => {
    const cards = videoCards(null, [mine(7, { linkedVideo: 1 }), mine(1)], [], CH);
    expect(keys(cards)).toEqual(['v1']);
    expect(cards[0].records).toHaveLength(2);
  });

  it('제목과 날짜가 같아도 잇지 않는다', () => {
    const cards = videoCards(videos([video(1, 5)]), [mine(7, { title: '영상 1', publishedAt: '2026-01-05 12:00:00' })], [], CH);
    expect(keys(cards).sort()).toEqual(['v1', 'v7']);
    expect(cards.find((c) => c.key === 'v1')?.status).toBe('none');
  });

  it('목록에 있는 영상에는 채널을 보지 않고 기록을 붙인다', () => {
    expect(one([rec(1)]).status).toBe('full');
    expect(one([rec(1, { channelId: 'other' })]).status).toBe('full');
  });

  it('목록에 없는 기록은 채널이 같을 때만 카드가 된다', () => {
    const cards = videoCards(videos([]), [rec(1), rec(2, { channelId: 'other' }), rec(3, { channelId: CH.toUpperCase() })], [], CH);
    expect(keys(cards)).toEqual(['v3']);
  });

  it('영상 탭에 클립·녹화 기록은 끼어들지 않는다', () => {
    expect(videoCards(videos([]), [clipRec(1, 'A'), recording(2, null), recording(3, 8)], [], CH)).toEqual([]);
    expect(clipCards(clips([]), true, [mine(1)], [], CH)).toEqual([]);
  });
});

describe('카드의 값', () => {
  it('목록의 값을 쓰고, 저장한 그림은 따로 둔다', () => {
    const c = one([mine(1, { thumb: 'saved', title: '받을 때 제목' })]);
    expect(c).toMatchObject({ title: '영상 1', kind: 'replay', durationSecs: 600, thumb: 't1', savedThumb: 'saved', date: { y: 2026, mo: 1, d: 5 } });
    expect(videoCards(videos([video(1, 5, { replay: false })]), [], [], CH)[0].kind).toBe('upload');
  });

  it('게시 글자를 못 읽으면 게시 시각의 한국 날짜, 둘 다 없으면 null이다', () => {
    const at = (over: Partial<ChannelVideoDto>) => videoCards(videos([video(1, 5, over)]), [], [], CH)[0].date;
    expect(at({ publishDate: null, publishedMs: Date.UTC(2026, 0, 5, 20) })).toMatchObject({ mo: 1, d: 6 });
    expect(at({ publishDate: '?', publishedMs: null })).toBeNull();
  });

  it('목록에 없는 영상은 기록의 값이다', () => {
    const at = (over: Partial<LibraryRecordDto>) => videoCards(null, [mine(2, over)], [], CH)[0];
    expect(at({ broadcastAt: '2026-01-04 21:00:00', publishedAt: '2026-01-05 01:00:00', thumb: 's' })).toMatchObject({
      kind: 'replay',
      title: '영상 2',
      thumb: null,
      savedThumb: 's',
      durationSecs: 3600,
      date: { mo: 1, d: 5 },
    });
    expect(at({})).toMatchObject({ kind: 'upload', date: null });
  });
});

describe('누르면 하는 일', () => {
  const FULL = { finishedAt: FETCHED - 100 };
  const card = (records: LibraryRecordDto[], over: Partial<Card> = {}): Card => ({ ...one(records), ...over });

  it('작업이 있으면 진행 보기, 사라졌으면 폴더나 파일, 그 밖은 다운로드다', () => {
    const doing = { id: 5, status: 'running' as const };
    expect(cardAction(card([]), present)).toBe('download');
    expect(cardAction(card([mine(1)]), present)).toBe('download');
    expect(cardAction(card([mine(1)], { gone: true }), present)).toBe('folder');
    expect(cardAction(card([mine(1)], { gone: true, job: doing }), present)).toBe('job');
  });

  it('사라졌는데 파일이 없거나 여럿이면 파일 창이다', () => {
    const goneCard = card([mine(1, FULL)], { gone: true });
    for (const s of ['missing', 'different', 'driveMissing'] as const) expect(cardAction(goneCard, states({ 1: s }))).toBe('files');
    for (const s of ['present', 'unknown'] as const) expect(cardAction(goneCard, states({ 1: s }))).toBe('folder');
    const two = card([mine(1), mine(2, { content: { kind: 'video', videoNo: 1 } })], { gone: true });
    expect(cardAction(two, present)).toBe('files');
  });

  it('폴더 단추: 전체를 받은 카드에만, 파일이 여럿이거나 드라이브가 빠졌으면 파일 창', () => {
    const second = mine(2, { content: { kind: 'video', videoNo: 1 } });
    expect(cardFolder(card([mine(1)]), present)).toBe('folder');
    expect(cardFolder(card([mine(1)]), states({ 1: 'driveMissing' }))).toBe('files');
    expect(cardFolder(card([mine(1), second]), present)).toBe('files');
    expect(cardFolder(card([mine(1)]), states({ 1: 'missing' }))).toBeNull();
    expect(cardFolder(card([mine(1), second]), states({ 2: 'different' }))).toBeNull();
    expect(cardFolder(card([mine(1, { range: range(0, 9) })]), present)).toBeNull();
    expect(cardFolder(card([]), present)).toBeNull();
    expect(cardFolder(card([mine(1)], { gone: true }), present)).toBeNull();
    expect(cardFolder(card([mine(1)], { job: { id: 1, status: 'queued' } }), present)).toBeNull();
  });
});

describe('제목 아래 줄', () => {
  const same = (id: number, over: Partial<LibraryRecordDto> = {}) => mine(id, { content: { kind: 'video', videoNo: 1 }, ...over });

  it('파일이 모두 없으면 그 말만, 일부만 없으면 수를 말한다', () => {
    expect(cardNotes(one([same(1)]), states({ 1: 'missing' }))).toEqual([{ kind: 'notFound' }]);
    expect(cardNotes(one([same(1), same(2)]), states({ 1: 'missing' }))).toEqual([{ kind: 'someMissing', total: 2, missing: 1 }]);
    expect(cardNotes(one([same(1)]), states({ 1: 'different' }))).toEqual([{ kind: 'different' }]);
  });

  it('일부 없음·드라이브 빠짐·구간·녹화를 정한 순서로 함께 적는다', () => {
    const c = one([
      same(1, { range: range(0, 9) }),
      same(2, { range: range(9, 19), drive: 'E:' }),
      same(3, { range: range(20, 29), drive: 'E:' }),
      same(4, { range: range(30, 39), drive: 'F:' }),
      recording(9, 1),
    ]);
    expect(cardNotes(c, states({ 1: 'missing', 2: 'driveMissing', 3: 'driveMissing', 4: 'driveMissing' }))).toEqual([
      { kind: 'someMissing', total: 4, missing: 1 },
      { kind: 'drive', drive: 'F:' },
      { kind: 'drive', drive: 'E:' },
      { kind: 'ranges', count: 4 },
      { kind: 'recorded' },
    ]);
  });

  it('구간만이면 구간 수, 오디오나 모르는 부분이 섞이면 파일 수다', () => {
    expect(cardNotes(one([same(1, { range: range(0, 9) }), same(2, { audioOnly: true })]), present)).toEqual([{ kind: 'files', count: 2 }]);
    expect(cardNotes(one([same(1, { rangeUnknown: true })]), present)).toEqual([{ kind: 'files', count: 1 }]);
    expect(cardNotes(one([same(1, { range: range(0, 9) })]), present)).toEqual([{ kind: 'ranges', count: 1 }]);
  });

  it('전체를 받은 카드는 파일이 둘 이상일 때만 수를 적는다', () => {
    expect(cardNotes(one([same(1)]), present)).toEqual([]);
    expect(cardNotes(one([same(1), same(2)]), present)).toEqual([{ kind: 'files', count: 2 }]);
  });

  it('아직 모르는 것은 문제로 적지 않는다', () => {
    expect(cardNotes(one([same(1)]), states({ 1: 'unknown' }))).toEqual([]);
    expect(cardNotes(one([same(1)]), states({ 1: null }))).toEqual([]);
  });

  it('치지직에서 사라졌으면 적는다', () => {
    expect(cardNotes({ ...one([same(1)]), gone: true }, present)).toEqual([{ kind: 'gone' }]);
  });
});

describe('거르기와 순서', () => {
  const cards = videoCards(
    videos([video(4, 9, { title: '사과 하나' }), video(3, 8, { title: '사과 둘' }), video(2, 7, { title: '배' }), video(1, 6, { title: '사과 셋' })]),
    [mine(3, { finishedAt: 100 }), mine(2, { finishedAt: 300 }), mine(1, { range: range(0, 9), finishedAt: 200 })],
    [],
    CH,
  );

  it('수는 찾는 말을 따르고 합이 모두와 같다', () => {
    expect(countCards(cards, '')).toEqual({ all: 4, none: 1, part: 1, full: 2 });
    expect(countCards(cards, '사과')).toEqual({ all: 3, none: 1, part: 1, full: 1 });
  });

  it('상태와 제목으로 거른다', () => {
    expect(keys(filterCards(cards, 'all', ''))).toEqual(['v4', 'v3', 'v2', 'v1']);
    expect(keys(filterCards(cards, 'full', ''))).toEqual(['v3', 'v2']);
    expect(keys(filterCards(cards, 'full', 'ㅅㄱ'))).toEqual(['v3']);
  });

  it('업로드한 날과 다운로드한 날', () => {
    expect(keys(sortCards(cards, 'published'))).toEqual(['v4', 'v3', 'v2', 'v1']);
    expect(keys(sortCards(cards, 'finished'))).toEqual(['v2', 'v1', 'v3', 'v4']);
  });

  it('게시일을 모르는 기록은 받은 날의 자리에 선다', () => {
    const at = Date.UTC(2026, 0, 7, 12) / 1000;
    const merged = videoCards(videos([video(4, 9), video(3, 6)]), [mine(2, { finishedAt: at })], [], CH);
    expect(keys(merged)).toEqual(['v4', 'v2', 'v3']);
  });

  it('날짜가 없는 목록 항목은 받은 자리를 지킨다', () => {
    const list = [video(4, 9), video(3, 8, { publishDate: null, publishedMs: null }), video(2, 7)];
    expect(keys(videoCards(videos(list), [], [], CH))).toEqual(['v4', 'v3', 'v2']);
  });
});
