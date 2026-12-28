import { describe, expect, it } from 'vitest';
import { libraryRecord as rec } from '../../test/fixtures';
import { wallOf } from '../format/date';
import { broadcastDay, channelIndex, dayName, groupByDay, kindOf, matchesFile, sortFiles } from './group';

const KST = 540;
/** 한국 시각의 unix 초 */
const at = (y: number, mo: number, d: number, h = 12, mi = 0) => Date.UTC(y, mo - 1, d, h, mi) / 1000 - KST * 60;
const now = wallOf(at(2026, 12, 28, 0, 30), KST);
const ids = (list: readonly { id: number }[]) => list.map((r) => r.id);

describe('groupByDay', () => {
  it('오늘·어제·올해·다른 해로 나누고 이름을 붙인다', () => {
    const groups = groupByDay(
      [
        rec(1, { finishedAt: at(2026, 12, 28, 0, 0) }),
        rec(2, { finishedAt: at(2026, 12, 27, 23, 59) }),
        rec(3, { finishedAt: at(2026, 12, 27, 0, 0) }),
        rec(4, { finishedAt: at(2026, 12, 13) }),
        rec(5, { finishedAt: at(2025, 12, 13) }),
      ],
      now,
      KST,
    );
    expect(groups.map((g) => [g.name, ids(g.records)])).toEqual([
      ['오늘', [1]],
      ['어제', [2, 3]],
      ['12월 13일', [4]],
      ['2025년 12월 13일', [5]],
    ]);
    expect(new Set(groups.map((g) => g.key)).size).toBe(4);
  });

  it('해가 바뀐 날에도 어제는 어제다', () => {
    expect(dayName({ y: 2025, mo: 12, d: 31, h: 1, mi: 0 }, { y: 2026, mo: 1, d: 1, h: 0, mi: 0 })).toBe('어제');
  });

  it('이 컴퓨터의 시간대로 나눈다', () => {
    const r = [rec(1, { finishedAt: at(2026, 12, 28, 0, 0) })];
    expect(groupByDay(r, wallOf(at(2026, 12, 28, 12), 0), 0)[0].name).toBe('어제');
  });

  it('크기를 모르는 파일은 합계에서 뺀다', () => {
    const day = at(2026, 12, 28, 0, 1);
    const [g] = groupByDay([rec(1, { finishedAt: day, bytes: 5 }), rec(2, { finishedAt: day, bytes: null }), rec(3, { finishedAt: day, bytes: 7 })], now, KST);
    expect(g.bytes).toBe(12);
    expect(g.records).toHaveLength(3);
    expect(groupByDay([rec(4, { finishedAt: day, bytes: null })], now, KST)[0].bytes).toBeNull();
  });
});

describe('sortFiles', () => {
  it('다운로드한 날 순: 최근 것부터, 같으면 나중 번호부터', () => {
    const list = [rec(1, { finishedAt: 10 }), rec(2, { finishedAt: 30 }), rec(3, { finishedAt: 30 })];
    expect(ids(sortFiles(list, 'finished'))).toEqual([3, 2, 1]);
    expect(ids(list)).toEqual([1, 2, 3]);
  });

  it('방송한 날 순: 방송 시각 → 녹화 시작 → 올린 날, 모르는 것은 끝', () => {
    const list = [
      rec(1, { finishedAt: 99 }),
      rec(2, { broadcastAt: '2026-12-10 20:00:00', publishedAt: '2026-12-25 01:00:00' }),
      rec(3, { origin: 'recorded', content: { kind: 'live', channelId: 'c' }, live: { liveId: 1, startedAt: at(2026, 12, 11, 20), end: null } }),
      rec(4, { publishedAt: '2026-12-12 10:00:00' }),
      rec(5, { broadcastAt: '2026-12-10' }),
      rec(6, { finishedAt: 100 }),
    ];
    expect(ids(sortFiles(list, 'broadcast'))).toEqual([4, 3, 2, 5, 6, 1]);
  });

  it('큰 파일 순: 크기를 모르면 끝, 같으면 최근 것부터', () => {
    const list = [rec(1, { bytes: null }), rec(2, { bytes: 5, finishedAt: 1 }), rec(3, { bytes: 9 }), rec(4, { bytes: 5, finishedAt: 2 })];
    expect(ids(sortFiles(list, 'size'))).toEqual([3, 4, 2, 1]);
  });
});

describe('broadcastDay', () => {
  it('방송한 날이 없으면 올린 날이고, 그것도 없으면 null', () => {
    expect(broadcastDay(rec(1, { broadcastAt: '2026-12-19 21:00:00', publishedAt: '2026-12-20 01:00:00' }))).toMatchObject({ kind: 'broadcast', day: { mo: 12, d: 19 } });
    expect(broadcastDay(rec(1, { publishedAt: '2026-12-20 01:00:00' }))).toMatchObject({ kind: 'published', day: { mo: 12, d: 20 } });
    // 녹화 시작은 다른 방송 날짜처럼 한국 시각으로 읽는다
    expect(broadcastDay(rec(1, { live: { liveId: null, startedAt: at(2026, 12, 19, 0, 10), end: null } }))).toMatchObject({ kind: 'broadcast', day: { mo: 12, d: 19 } });
    expect(broadcastDay(rec(1))).toBeNull();
  });
});

describe('channelIndex', () => {
  it('번호가 같으면 하나이고 이름은 가장 늦은 기록의 것이다. 이름 순으로 늘어놓는다', () => {
    const { options } = channelIndex([
      rec(1, { channelId: 'a', channelName: '하늘', finishedAt: 1 }),
      rec(2, { channelId: 'a', channelName: '가온', finishedAt: 2 }),
      rec(3, { channelId: 'b', channelName: '나루' }),
    ]);
    expect(options.map((o) => o.name)).toEqual(['가온', '나루']);
  });

  it('번호를 모르면 이름이 같은 채널에 넣고, 없으면 이름으로 하나를 만든다. 이름도 없으면 어디에도 넣지 않는다', () => {
    const a = rec(1, { channelId: 'a', channelName: '하늘', finishedAt: 1 });
    const renamed = rec(2, { channelId: 'a', channelName: '가온', finishedAt: 2 });
    const old = rec(3, { channelName: '하늘' });
    const other = rec(4, { channelName: '다솜' });
    const none = rec(5, { channelName: '' });
    const { options, keyOf } = channelIndex([a, renamed, old, other, none]);
    expect(options.map((o) => o.name)).toEqual(['가온', '다솜']);
    expect(keyOf(old)).toBe(keyOf(a));
    expect(keyOf(other)).toBe(options[1].key);
    expect(keyOf(none)).toBeNull();
  });
});

describe('kindOf', () => {
  it('녹화·클립·영상', () => {
    expect(kindOf(rec(1))).toBe('video');
    expect(kindOf(rec(1, { content: { kind: 'clip', clipId: 'c' } }))).toBe('clip');
    expect(kindOf(rec(1, { origin: 'linked', content: { kind: 'live', channelId: 'c' } }))).toBe('recording');
  });
});

describe('matchesFile', () => {
  const r = rec(1, { title: '금요일 신작 하기', channelName: '별마루', output: 'D:\\방송\\모음 [원본].mp4', broadcastAt: '2026-12-09 21:00:00' });
  it.each([
    ['제목', '신작', true],
    ['채널', '별마', true],
    ['파일 이름', '원본', true],
    ['초성', 'ㅂㅁㄹ', true],
    ['폴더 이름은 보지 않는다', '방송', false],
    ['제목 끝과 채널 앞을 이어 맞추지 않는다', '하기별', false],
    ['빈 말', ' ', true],
    ['날짜 여덟 자리', '20261209', true],
    ['달과 날', '1209', true],
    ['화면에 적힌 날', '12. 9.', true],
    ['다른 날', '1210', false],
  ])('%s', (_name, query, want) => {
    expect(matchesFile(r, query)).toBe(want);
  });
});
