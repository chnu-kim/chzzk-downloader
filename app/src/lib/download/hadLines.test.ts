// 다운로드 창 위쪽의 "받은 것" 줄(계약 10 §1.3).
import { describe, expect, it } from 'vitest';
import { libraryRecord } from '../../test/fixtures';
import type { LibraryFileState } from '../bindings';
import { t } from '../copy/ko';
import { hadLines } from './hadLines';

const none = () => null;
const of = (m: Record<number, LibraryFileState>) => (id: number) => m[id] ?? null;
const range = { startMs: 60_000, endMs: 120_000 };

describe('hadLines', () => {
  it('받은 것이 없으면 줄도 없다', () => {
    expect(hadLines([], none)).toEqual([]);
  });
  it('전체는 가장 최근 화질 하나', () => {
    expect(hadLines([libraryRecord(3, { qualityLabel: '720p' }), libraryRecord(2)], none)).toEqual([
      { id: 3, text: t('download.had', { quality: '720p' }), gone: null },
    ]);
  });
  it('화질을 모르면 전체라고만 한다', () => {
    expect(hadLines([libraryRecord(1, { qualityLabel: '', origin: 'linked' })], none)).toEqual([{ id: 1, text: t('download.hadPlain'), gone: null }]);
  });
  it('구간은 수를 세고 폴더는 가장 최근 것', () => {
    expect(hadLines([libraryRecord(5, { range }), libraryRecord(4, { rangeUnknown: true })], none)).toEqual([
      { id: 5, text: t('download.hadRanges', { n: 2 }), gone: null },
    ]);
  });
  it('전체 → 오디오만 → 구간 순으로 많아야 세 줄', () => {
    const recs = [libraryRecord(9, { range }), libraryRecord(8, { audioOnly: true }), libraryRecord(7), libraryRecord(6, { audioOnly: true }), libraryRecord(5)];
    expect(hadLines(recs, none).map((l) => [l.id, l.text])).toEqual([
      [7, t('download.had', { quality: '1080p' })],
      [8, t('download.hadAudio')],
      [9, t('download.hadRanges', { n: 1 })],
    ]);
  });
  it('녹화는 보이지 않는다', () => {
    expect(hadLines([libraryRecord(1, { origin: 'recorded' }), libraryRecord(2, { origin: 'linked', content: { kind: 'live', channelId: 'c' } })], none)).toEqual([]);
  });
  it('파일을 찾을 수 없거나 드라이브가 빠졌으면 그렇게 적는다', () => {
    const gone = (state: LibraryFileState, drive: string | null = null) => hadLines([libraryRecord(1, { drive })], of({ 1: state }))[0].gone;
    expect(gone('missing')).toBe(t('file.notFound'));
    expect(gone('different')).toBe(t('file.notFound'));
    expect(gone('driveMissing', 'E:')).toBe(t('file.drive', { drive: 'E:' }));
    expect(gone('driveMissing')).toBe(t('file.driveGone'));
    expect(gone('present')).toBeNull();
    expect(gone('unknown')).toBeNull();
  });
  it('가장 최근 파일이 없어도 다른 것이 남아 있으면 남은 것을 보인다', () => {
    const recs = [libraryRecord(3, { qualityLabel: '720p' }), libraryRecord(2)];
    expect(hadLines(recs, of({ 3: 'missing', 2: 'present' }))).toEqual([{ id: 2, text: t('download.had', { quality: '1080p' }), gone: null }]);
  });
});
