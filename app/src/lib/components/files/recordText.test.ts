import { describe, expect, it } from 'vitest';
import { libraryRecord as rec } from '../../../test/fixtures';
import type { ScanResultDto } from '../../bindings';
import { t } from '../../copy/ko';
import { rangeChip } from '../../receive';
import { fileName } from '../../library/group';
import { notesOf, pathParts, qualityOf, rowMeta, scanMessage, titleOf, whatText, windowLine } from './recordText';

const now = { y: 2026, mo: 12, d: 28, h: 12, mi: 0 };
const live = (over = {}) => rec(1, { origin: 'recorded', content: { kind: 'live', channelId: 'c' }, live: { liveId: 1, startedAt: null, end: null }, ...over });
const range = { startMs: 3_900_000, endMs: 4_350_000 };

describe('whatText·qualityOf', () => {
  it('무엇을 받았는가', () => {
    expect(whatText(rec(1))).toBe(t('files.whole'));
    expect(whatText(rec(1, { range }))).toBe(`${t('range.label')} ${rangeChip(range)}`);
    expect(whatText(rec(1, { range: { startMs: 600_000, endMs: null } }))).toBe(`${t('range.label')} ${t('range.chipToEnd', { start: '0:10:00' })}`);
    expect(whatText(rec(1, { rangeUnknown: true }))).toBe(t('home.filter.part'));
    expect(whatText(rec(1, { content: { kind: 'clip', clipId: 'c' } }))).toBe(t('kind.clip'));
    expect(whatText(live())).toBe(t('files.recording'));
    expect(whatText(rec(1, { origin: 'linked', content: { kind: 'live', channelId: 'c' } }))).toBe(t('files.recording'));
  });

  it('화질: 오디오만은 그 말로, 폴더에서 찾은 파일은 모르니 뺀다', () => {
    expect(qualityOf(rec(1))).toBe('1080p');
    expect(qualityOf(rec(1, { audioOnly: true, qualityLabel: 'audio' }))).toBe(t('quality.audioOnly'));
    expect(qualityOf(rec(1, { origin: 'linked', qualityLabel: '' }))).toBeNull();
    expect(qualityOf(rec(1, { origin: 'linked', qualityLabel: '', audioOnly: true }))).toBe(t('quality.audioOnly'));
  });
});

describe('rowMeta', () => {
  const r = rec(1, { channelName: '별마루', drive: 'D:', broadcastAt: '2026-12-19 21:00:00', finishedAt: Date.UTC(2026, 11, 28, 1) / 1000 });
  it('채널 · 방송일 · 드라이브', () => {
    expect(rowMeta(r, now)).toEqual(['별마루', t('meta.liveDate', { date: '12. 19.' }), t('files.drive', { drive: 'D:' })]);
  });
  it('방송한 날을 모르면 올린 날, 둘 다 모르거나 이름이 없으면 그 조각을 뺀다', () => {
    expect(rowMeta({ ...r, broadcastAt: null, publishedAt: '2025-01-02 00:00:00' }, now)[1]).toBe(t('meta.publishDate', { date: '2025. 1. 2.' }));
    expect(rowMeta({ ...r, broadcastAt: null, channelName: '', drive: null }, now)).toEqual([]);
  });
  it('파일이 없으면 드라이브를 빼고, 드라이브가 없으면 이름을 남긴다', () => {
    expect(rowMeta(r, now, { state: 'missing' })).toHaveLength(2);
    expect(rowMeta(r, now, { state: 'different' })).toHaveLength(2);
    expect(rowMeta(r, now, { state: 'driveMissing' })).toHaveLength(3);
  });
  it('날 묶음이 없는 차례에서는 다운로드하거나 녹화한 날을 더한다', () => {
    expect(rowMeta(r, now, { day: true, offsetMin: 540 })[2]).toBe(t('files.day.downloaded', { day: t('files.today') }));
    expect(rowMeta({ ...live(), finishedAt: r.finishedAt }, now, { day: true, offsetMin: 540 })).toContain(t('files.day.recorded', { day: t('files.today') }));
  });
});

describe('파일 창의 글', () => {
  it('무엇 · 화질 · 날. 녹화한 파일은 생방송이라고 적는다', () => {
    const at = { finishedAt: Date.UTC(2026, 11, 23, 3) / 1000 };
    expect(windowLine(rec(1, at), now, 540)).toBe(`${t('files.whole')} · 1080p · ${t('files.day.downloaded', { day: '12. 23.' }).replace(/ /g, '\u00a0')}`);
    expect(windowLine(live(at), now, 540)).toBe(`${t('kind.live')} · 1080p · ${t('files.day.recorded', { day: '12. 23.' }).replace(/ /g, '\u00a0')}`);
  });
  it('녹화 설명: 빠진 곳과 끝난 까닭', () => {
    const end = (reason: 'ended' | 'stopped' | 'restarted' | 'other', gaps: number | null) => live({ live: { liveId: 1, startedAt: null, end: { reason, gaps } } });
    expect(notesOf(end('ended', 0))).toEqual([]);
    expect(notesOf(end('stopped', 3))).toEqual([t('job.live.gaps.help'), t('job.live.end.stopped.body')]);
    expect(notesOf(end('other', null))).toEqual([t('job.live.end.other.body')]);
    expect(notesOf(rec(1))).toEqual([]);
  });
});

describe('이름과 경로', () => {
  it('제목이 없으면 확장자를 뺀 파일 이름', () => {
    expect(titleOf(rec(1, { title: '  ', output: 'D:\\a\\12.24 방송.mp4' }))).toBe('12.24 방송');
    expect(titleOf(rec(1, { title: '제목\u202E' }))).toBe('제목');
    expect(fileName('/v/a/b.m4a')).toBe('b.m4a');
  });
  it('구분자 뒤에서 나누고 이으면 원래 경로다', () => {
    const p = 'D:\\방송 원본\\겨울/노래.mp4';
    expect(pathParts(p)).toEqual(['D:\\', '방송 원본\\', '겨울/', '노래.mp4']);
    expect(pathParts('\\\\서버\\공유\\a.mp4').join('')).toBe('\\\\서버\\공유\\a.mp4');
  });
});

describe('scanMessage', () => {
  const res = (over: Partial<ScanResultDto>): ScanResultDto => ({ linked: 0, already: 0, noAddress: 0, truncated: false, ...over });
  const done = t('files.scan.done', { n: 3 });
  const none = t('files.scan.none');
  const bare = (s: string) => s.replace(/\.$/, '');
  const no = bare(t('files.scan.noAddress', { n: 2 }));
  const cut = bare(t('files.scan.truncated'));
  it.each([
    [res({ linked: 3, already: 5 }), done],
    [res({ already: 5 }), none],
    [res({ linked: 3, noAddress: 2 }), `${done}. ${no}`],
    [res({ noAddress: 2 }), `${none}. ${no}`],
    [res({ linked: 3, truncated: true }), `${done}. ${cut}`],
    [res({ noAddress: 2, truncated: true }), `${none}. ${no}. ${cut}`],
  ])('%#', (r, want) => {
    expect(scanMessage(r)).toBe(want);
  });
});
