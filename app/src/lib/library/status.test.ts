import { describe, expect, it } from 'vitest';
import { libraryRecord as rec } from '../../test/fixtures';
import { isRecording, videoStatus } from './status';

const range = (start: number, end: number) => ({ startMs: start * 1000, endMs: end * 1000 });
const recorded = () => rec(9, { origin: 'recorded', playbackKind: 'live', content: { kind: 'live', channelId: 'c' }, linkedVideo: 1 });

describe('videoStatus(channel-library.md §5.2)', () => {
  it('기록이 없으면 none, 전체가 하나라도 있으면 full', () => {
    expect(videoStatus([])).toBe('none');
    expect(videoStatus([rec(1)])).toBe('full');
    expect(videoStatus([rec(1, { range: range(0, 60) }), rec(2)])).toBe('full');
  });

  it('구간·오디오만·시각을 모르는 일부는 part다. 구간을 합쳐 전체가 되어도 part다', () => {
    expect(videoStatus([rec(1, { range: range(0, 60) })])).toBe('part');
    expect(videoStatus([rec(1, { audioOnly: true })])).toBe('part');
    expect(videoStatus([rec(1, { rangeUnknown: true })])).toBe('part');
    expect(videoStatus([rec(1, { range: range(0, 1800) }), rec(2, { range: range(1800, 3600) })])).toBe('part');
  });

  it('녹화만 있으면 none이고, 녹화는 다른 기록의 판정을 바꾸지 않는다', () => {
    expect(videoStatus([recorded()])).toBe('none');
    expect(videoStatus([recorded(), rec(1, { range: range(0, 60) })])).toBe('part');
  });

  it('폴더에서 찾은 파일도 채널 주소면 녹화다', () => {
    expect(isRecording(rec(1, { origin: 'linked', content: { kind: 'live', channelId: 'c' } }))).toBe(true);
    expect(isRecording(rec(1, { origin: 'linked' }))).toBe(false);
  });
});
