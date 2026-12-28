import { afterEach, describe, expect, it } from 'vitest';
import type { JobDto, LibraryLiveDto, LibraryRecordDto, LiveEndReason } from '../bindings';
import { t } from '../copy/ko';
import { libraryRecord } from '../../test/fixtures';
import { job, MY_CHANNEL_ID, OTHER_CHANNEL_ID } from '../../test/jobFixtures';
import { cardNote, kstWallToUnix, lateSecs, recordedCards, startTimeText, type RecordedCard } from './recorded';

const OPEN = '2026-12-20 20:00:00';
/** 방송을 시작하고 `secs` 뒤 */
const after = (secs: number) => Date.UTC(2026, 11, 20, 11, 0, 0) / 1000 + secs;

const recorded = (id: number, live: Partial<LibraryLiveDto> = {}, over: Partial<LibraryRecordDto> = {}): LibraryRecordDto =>
  libraryRecord(id, {
    content: { kind: 'live', channelId: MY_CHANNEL_ID },
    channelId: MY_CHANNEL_ID,
    origin: 'recorded',
    playbackKind: 'live',
    broadcastAt: OPEN,
    live: { liveId: 7, startedAt: after(0), end: null, ...live },
    ...over,
  });
const cut = (id: number, over: Partial<JobDto> = {}): JobDto =>
  job(id, { playbackKind: 'live', kind: 'live', channelId: MY_CHANNEL_ID, status: 'interrupted', partialBytes: 5, broadcastAt: OPEN, liveId: 7, recordingStartedAt: after(0), ...over });
const cards = (records: LibraryRecordDto[] | null, jobs: JobDto[] = []) => recordedCards(records, jobs, MY_CHANNEL_ID);
const notes = (list: RecordedCard[]) => list.map((c) => cardNote(c, list));
const end = (reason: LiveEndReason, gaps: number | null = 0) => ({ end: { reason, gaps } });
const late = (span: string) => t('live.late', { span });

describe('cardNote', () => {
  it('해당하는 것을 정한 순서로 잇고, 하나도 없으면 빈 글이다', () => {
    const list = cards([recorded(1, { startedAt: after(420), ...end('stopped', 3) }), recorded(2, { startedAt: after(9000), ...end('other', 1) })]);
    expect(notes(list)).toEqual([
      [t('live.part', { i: 2, n: 2 }), t('live.gap'), t('live.cut')].join(' · '),
      [t('live.part', { i: 1, n: 2 }), late('7분'), t('live.gap'), t('live.ended')].join(' · '),
    ]);
    expect(notes(cards([recorded(1, end('ended'))]))).toEqual(['']);
  });

  it('빠진 수를 모르거나, 정상으로 끝났거나, 다시 시작한 방송이면 그 조각이 없다', () => {
    for (const e of [end('ended', null), end('restarted'), {}]) expect(notes(cards([recorded(1, e)]))).toEqual(['']);
  });

  it.each([
    [59, ''],
    [60, late('1분')],
    [59 * 60, late('59분')],
    [2 * 3600 + 3 * 60, late('2시간')],
    [2 * 3600 + 26 * 60, late('2시간 30분')],
  ])('%d초 늦게 시작', (secs, text) => expect(notes(cards([recorded(1, { startedAt: after(secs) })]))).toEqual([text]));

  it('시각을 모르면 늦게 시작했다고 적지 않는다', () => {
    expect(notes(cards([recorded(1, { startedAt: null })]))).toEqual(['']);
    expect(notes(cards([recorded(1, { startedAt: after(600) }, { broadcastAt: null })]))).toEqual(['']);
    expect(notes(cards([recorded(1, { startedAt: after(600) }, { broadcastAt: '2026-12-20' })]))).toEqual(['']);
  });
});

it('lateSecs는 초까지 센다', () => {
  expect(lateSecs('2026-12-20 20:00:50', after(100))).toBe(50);
  expect(lateSecs(null, 1)).toBeNull();
  expect(lateSecs(OPEN, null)).toBeNull();
});

describe('묶기와 순서', () => {
  it('번호는 시작한 순서이고 보이는 순서는 늦게 시작한 것부터다', () => {
    const list = cards([recorded(1, { startedAt: after(50) }), recorded(2, { startedAt: after(10) }), recorded(3, { startedAt: after(30) })]);
    expect(list.map((c) => c.record?.id)).toEqual([1, 3, 2]);
    expect(notes(list)).toEqual([3, 2, 1].map((i) => t('live.part', { i, n: 3 })));
  });

  it('방송 번호를 모르면 방송 시각으로, 둘 다 모르면 묶지 않는다', () => {
    const anon = { liveId: null };
    expect(notes(cards([recorded(1, anon), recorded(2, anon)])).filter(Boolean)).toHaveLength(2);
    expect(notes(cards([recorded(1, anon, { broadcastAt: null }), recorded(2, anon, { broadcastAt: null })]))).toEqual(['', '']);
    // 번호가 다르면 시각이 같아도 다른 방송이다
    expect(notes(cards([recorded(1), recorded(2, { liveId: 8 })]))).toEqual(['', '']);
  });

  it('끊긴 녹화도 센다', () => {
    const list = cards([recorded(1)], [cut(5, { recordingStartedAt: after(900) })]);
    expect(list.map((c) => c.key)).toEqual(['job:5', 'job:1']);
    expect(notes(list)).toEqual([t('live.part', { i: 2, n: 2 }), t('live.part', { i: 1, n: 2 })]);
    expect(cardNote(list[0], list, '1GB 녹화됨')).toBe(`${t('live.part', { i: 2, n: 2 })} · 1GB 녹화됨`);
  });

  it('방송 시각이 최근인 것부터, 모르면 녹화를 마친 때로 센다', () => {
    const list = cards([
      recorded(1, { liveId: 1 }, { broadcastAt: '2026-12-18 20:00:00' }),
      recorded(2, { liveId: null }, { broadcastAt: null, finishedAt: after(-86400) }),
      recorded(3, { liveId: 3 }),
    ]);
    expect(list.map((c) => c.record?.id)).toEqual([3, 2, 1]);
  });
});

describe('recordedCards', () => {
  it('이 채널의 녹화만 넣는다. 폴더에서 찾은 녹화도 들어간다', () => {
    const list = cards([
      recorded(1),
      recorded(2, {}, { channelId: OTHER_CHANNEL_ID, content: { kind: 'live', channelId: OTHER_CHANNEL_ID } }),
      libraryRecord(3, { channelId: MY_CHANNEL_ID }),
      recorded(4, { liveId: 9 }, { jobId: null, origin: 'linked', live: null, channelId: null }),
    ]);
    expect(list.map((c) => c.key).sort()).toEqual(['job:1', 'rec:4']);
  });

  it('작업과 그 작업의 기록이 함께 있으면 기록 하나다', () => {
    const list = cards([recorded(8, {}, { jobId: 5 })], [cut(5)]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ key: 'job:5', job: null, record: { id: 8 } });
  });

  it('작업 번호가 처음부터 다시 매겨져 겹쳐도 열쇠는 하나씩이다', () => {
    // 작업 목록 파일이 깨지면 번호가 1부터 다시 시작한다. 받은 기록에는 옛 번호가 남아 있다
    const list = cards([recorded(9, {}, { jobId: 5, finishedAt: 2000 }), recorded(8, {}, { jobId: 5, finishedAt: 1000 })]);
    expect(list.map((c) => c.key).sort()).toEqual(['job:5', 'rec:8']);
    expect(list.find((c) => c.key === 'job:5')?.record?.id).toBe(9);
  });

  it('같은 번호의 옛 기록이 있어도 새로 끊긴 녹화의 카드는 남는다', () => {
    const list = cards([recorded(8, {}, { jobId: 5, finishedAt: 1000 })], [cut(5, { createdAt: 5000 })]);
    expect(list.map((c) => [c.key, c.record?.id ?? c.job?.id]).sort()).toEqual([
      ['job:5', 5],
      ['rec:8', 8],
    ]);
  });

  it('받은 부분이 남아 멈춘 녹화와 그것을 마무리하는 실행만 카드다', () => {
    const keep = [cut(1), cut(2, { status: 'paused' }), cut(3, { status: 'failed' }), cut(4, { status: 'queued' }), cut(5, { status: 'running' })];
    const drop = [
      cut(11, { partialBytes: null }),
      cut(12, { partialBytes: 0, status: 'failed' }),
      cut(13, { status: 'completed', partialBytes: null }),
      cut(14, { status: 'queued', partialBytes: null, recordingStartedAt: null }),
      cut(15, { channelId: OTHER_CHANNEL_ID }),
      cut(16, { playbackKind: 'progressive' }),
    ];
    expect(cards([], [...keep, ...drop]).map((c) => c.job?.id).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('제목이 정리하고 나면 비는 끊긴 녹화도 종류로 부른다', () => expect(cards([], [cut(1, { title: ' \u202E\u200B' })])[0].title).toBe(t('kind.live')));

  it('기록을 못 읽어도 끊긴 녹화는 남는다', () => expect(cards(null, [cut(1)])).toHaveLength(1));
});

describe('kstWallToUnix', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  it.each(['UTC', 'America/New_York', 'Asia/Seoul'])('PC 시간대가 %s여도 같다', (tz) => {
    process.env.TZ = tz;
    expect(kstWallToUnix({ y: 2027, mo: 1, d: 1, h: 0, mi: 0 })).toBe(Date.parse('2026-12-31T15:00:00Z') / 1000);
    expect(kstWallToUnix({ y: 2026, mo: 12, d: 28, h: 9, mi: 5 })).toBe(Date.parse('2026-12-28T00:05:00Z') / 1000);
  });
});

describe('startTimeText', () => {
  const now = Date.parse('2027-01-02T00:30:00+09:00');
  it.each([
    ['2027-01-02 00:10:00', '오전 12:10'],
    ['2027-01-01 20:02:00', t('live.yesterday', { time: '오후 8:02' })],
    ['2026-12-31 20:02:00', '2026년 12월 31일 오후 8:02'],
  ])('%s', (at, text) => expect(startTimeText(at, now)).toBe(text));
  it('같은 해의 그 앞', () => expect(startTimeText('2026-12-20 20:02:00', Date.parse('2026-12-28T00:00:00+09:00'))).toBe('12월 20일 오후 8:02'));
  it('모르면 빈 글', () => expect(startTimeText(null, now)).toBe(''));
});
