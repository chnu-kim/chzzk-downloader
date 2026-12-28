// 다운로드 창의 순수 규칙(계약 10 §1.2·§1.5·§1.6·§5.6).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { audioQuality, liveResolved, libraryRecord, quality, resolved, vodResolved } from '../../test/fixtures';
import { job } from '../../test/jobFixtures';
import type { LibraryFileState, ResolvedDto } from '../bindings';
import { t } from '../copy/ko';
import { contentKey, dotted, footerText, hatches, initialMode, qualityGone, qualityName, rangeCapable, sameFormat, splitTail } from './rules';

const clip = (): ResolvedDto => {
  const base = resolved();
  return resolved({ content: { kind: 'clip', clipId: 'clipA' }, meta: { ...base.meta, kind: 'clip' }, playbackKind: 'progressive', qualities: [quality()] });
};
const states = (m: Record<number, LibraryFileState>) => (id: number) => m[id] ?? null;

describe('contentKey', () => {
  it('종류와 번호를 함께 적는다', () => {
    expect(contentKey({ kind: 'video', videoNo: 7 })).toBe('video:7');
    expect(contentKey({ kind: 'clip', clipId: 'a' })).toBe('clip:a');
    expect(contentKey({ kind: 'live', channelId: 'c' })).toBe('live:c');
  });
});

describe('rangeCapable', () => {
  it('빠른 다시보기와 일반 VOD만 구간을 고른다', () => {
    expect(rangeCapable(resolved())).toBe(true);
    expect(rangeCapable(vodResolved())).toBe(true);
    expect(rangeCapable(clip())).toBe(false);
    expect(rangeCapable({ ...clip(), playbackKind: 'liveRewindHls' })).toBe(false);
    expect(rangeCapable(liveResolved())).toBe(false);
  });
});

describe('initialMode', () => {
  const none = states({});
  const whole = libraryRecord(1);
  it('처음 여는 영상은 전체', () => {
    expect(initialMode(resolved(), null, [], none)).toBe('whole');
  });
  it('적다 만 시각이 있으면 구간', () => {
    expect(initialMode(resolved(), { start: '0:10:00', end: '' }, [], none)).toBe('range');
    expect(initialMode(resolved(), { start: '', end: '0:20:00' }, [], none)).toBe('range');
    expect(initialMode(resolved(), { start: ' ', end: '' }, [], none)).toBe('whole');
  });
  it('전체를 받았으면 구간, 파일을 확인하기 전이거나 모르면 있는 것으로 본다', () => {
    expect(initialMode(resolved(), null, [whole], none)).toBe('range');
    expect(initialMode(resolved(), null, [whole], states({ 1: 'present' }))).toBe('range');
    expect(initialMode(resolved(), null, [whole], states({ 1: 'unknown' }))).toBe('range');
  });
  it('받은 파일을 찾을 수 없으면 전체를 다시 받게 둔다', () => {
    for (const s of ['missing', 'different', 'driveMissing'] as const) expect(initialMode(resolved(), null, [whole], states({ 1: s })), s).toBe('whole');
    // 다른 전체 파일이 남아 있으면 구간
    expect(initialMode(resolved(), null, [whole, libraryRecord(2)], states({ 1: 'missing' }))).toBe('range');
  });
  it('일부나 오디오만 받은 것은 전체가 아니다', () => {
    expect(initialMode(resolved(), null, [libraryRecord(1, { range: { startMs: 0, endMs: 1000 } })], none)).toBe('whole');
    expect(initialMode(resolved(), null, [libraryRecord(1, { audioOnly: true })], none)).toBe('whole');
    expect(initialMode(resolved(), null, [libraryRecord(1, { rangeUnknown: true })], none)).toBe('whole');
  });
  it('클립과 생방송은 무엇이 있어도 전체', () => {
    expect(initialMode(clip(), { start: '0:01', end: '' }, [whole], none)).toBe('whole');
    expect(initialMode(liveResolved(), { start: '0:01', end: '' }, [whole], none)).toBe('whole');
  });
});

describe('qualityGone', () => {
  const v = resolved();
  it('지난번 화질이 이 영상에 없으면 그 이름', () => {
    expect(qualityGone(v, '1440p')).toBe('1440p');
  });
  it('있거나, 기억이 없거나, 오디오만이었으면 말하지 않는다', () => {
    expect(qualityGone(v, '720p')).toBeNull();
    expect(qualityGone(v, null)).toBeNull();
    expect(qualityGone(v, '')).toBeNull();
    expect(qualityGone(v, t('quality.audioOnly'))).toBeNull();
  });
  it('고를 화질이 하나뿐이면 말하지 않는다(오디오만은 화질로 세지 않는다)', () => {
    expect(qualityGone(resolved({ qualities: [quality()] }), '1440p')).toBeNull();
    expect(qualityGone(vodResolved({ qualities: [quality(), audioQuality()] }), '1440p')).toBeNull();
  });
});

describe('sameFormat', () => {
  it('받는 방식과 고른 화질이 그대로인가', () => {
    expect(sameFormat(resolved(), resolved(), 'q720')).toBe(true);
    expect(sameFormat(resolved(), resolved({ playbackKind: 'progressive' }), 'q720')).toBe(false);
    expect(sameFormat(resolved(), resolved({ qualities: [quality()] }), 'q720')).toBe(false);
  });
});

describe('splitTail', () => {
  const none = { range: false, numbered: false, ext: '.mp4' };
  it('확장자만 뗀다', () => {
    expect(splitTail('방송.mp4', none)).toEqual({ base: '방송', tail: '.mp4' });
    expect(splitTail('방송.M4A', { ...none, ext: '.m4a' })).toEqual({ base: '방송', tail: '.M4A' });
  });
  it('구간 접미사는 셸과 같은 글자다(공유 벡터)', () => {
    const v = JSON.parse(readFileSync(resolve(__dirname, '../../../../crates/core/testdata/range-name-end-vectors.json'), 'utf8')) as { rows: { suffix: string }[] };
    expect(v.rows.length).toBeGreaterThanOrEqual(6);
    for (const { suffix } of v.rows) {
      expect(splitTail(`방송${suffix}.mp4`, { ...none, range: true }), suffix).toEqual({ base: '방송', tail: `${suffix}.mp4` });
      expect(splitTail(`방송${suffix} (2).mp4`, { range: true, numbered: true, ext: '.mp4' }), suffix).toEqual({ base: '방송', tail: `${suffix} (2).mp4` });
    }
  });
  it('사용자가 쓴 괄호는 이름이다', () => {
    expect(splitTail('방송 (2).mp4', none)).toEqual({ base: '방송 (2)', tail: '.mp4' });
    expect(splitTail('방송 (0.10.00~0.20.00).mp4', none)).toEqual({ base: '방송 (0.10.00~0.20.00)', tail: '.mp4' });
    expect(splitTail('방송 (2부) (3).mp4', { ...none, numbered: true })).toEqual({ base: '방송 (2부)', tail: ' (3).mp4' });
    expect(splitTail('방송 (2) (0.10.00~).mp4', { ...none, range: true, numbered: true })).toEqual({ base: '방송 (2)', tail: ' (0.10.00~).mp4' });
  });
  it('이름이 꼬리뿐이어도 깨지지 않는다', () => {
    expect(splitTail('.mp4', none)).toEqual({ base: '', tail: '.mp4' });
  });
});

describe('footerText', () => {
  const all = { reason: '막힘', checking: true, startsAt: '예정', added: '넣음' };
  it('막힌 이유 → 확인 중 → 시작 예정 → 넣은 구간', () => {
    expect(footerText(all)).toBe('막힘');
    expect(footerText({ ...all, reason: null })).toBe(t('card.download.checking'));
    expect(footerText({ ...all, reason: null, checking: false })).toBe('예정');
    expect(footerText({ ...all, reason: null, checking: false, startsAt: null })).toBe('넣음');
    expect(footerText({ reason: null, checking: false, startsAt: null, added: null })).toBeNull();
  });
});

describe('hatches', () => {
  const content = { kind: 'video', videoNo: 5 } as const;
  const r = (startMs: number, endMs: number | null) => ({ startMs, endMs });
  it('받은 구간과 목록에 있는 구간을 모은다', () => {
    const recs = [libraryRecord(1, { range: r(60_000, 120_000) }), libraryRecord(2), libraryRecord(3, { rangeUnknown: true })];
    const list = [
      job(11, { content, status: 'running', range: r(300_000, 360_000) }),
      job(12, { content, status: 'queued', range: r(600_000, null) }),
      job(13, { content, status: 'queued', range: null }),
      job(14, { content: { kind: 'video', videoNo: 6 }, status: 'queued', range: r(1_000, 2_000) }),
    ];
    expect(hatches(recs, list, content, 900.4)).toEqual([
      { start: 60, end: 120 },
      { start: 300, end: 360 },
      { start: 600, end: 900.4 },
    ]);
  });
  it('끝난 작업은 기록이 대신한다: 작업이 사라지면 빗금도 사라진다', () => {
    expect(hatches([], [job(11, { content, status: 'completed', range: r(0, 1000) }), job(12, { content, status: 'skipped', range: r(0, 1000) })], content, 900)).toEqual([]);
    expect(hatches([], [], content, 900)).toEqual([]);
  });
  it('길이를 넘는 끝은 자르고, 길이 밖이거나 같은 구간은 한 번만', () => {
    const recs = [libraryRecord(1, { range: r(60_000, 2_000_000) }), libraryRecord(2, { range: r(60_000, 2_000_000) }), libraryRecord(3, { range: r(950_000, 960_000) })];
    expect(hatches(recs, [], content, 900)).toEqual([{ start: 60, end: 900 }]);
  });
});

describe('download.nameTail', () => {
  it('꼬리는 늘 4나 a로 끝나 조사 "가"가 맞다', () => {
    for (const ext of ['.mp4', '.m4a']) {
      const { tail } = splitTail(`방송 (0.10.00~) (2)${ext}`, { range: true, numbered: true, ext });
      expect(tail).toMatch(/[4a]$/);
      expect(t('download.nameTail', { tail })).toContain(`${tail}가`);
    }
  });
});

describe('qualityName', () => {
  it('30을 넘는 장면 수만 높이 뒤에 붙인다', () => {
    expect(qualityName(quality({ label: '1080p', frameRate: '60' }))).toBe('1080p60');
    expect(qualityName(quality({ label: '1080p', frameRate: '59.94' }))).toBe('1080p60');
    expect(qualityName(quality({ label: '720p', frameRate: '30' }))).toBe('720p');
    expect(qualityName(quality({ label: '720p', frameRate: null }))).toBe('720p');
  });
  it('높이로 끝나지 않는 이름과 오디오만에는 붙이지 않는다', () => {
    expect(qualityName(quality({ label: '원본', frameRate: '60' }))).toBe('원본');
    expect(qualityName(audioQuality({ frameRate: '60' }))).toBe(t('quality.audioOnly'));
  });
});

describe('dotted', () => {
  it('없는 것은 가운뎃점째 뺀다', () => {
    expect(dotted(['다시보기', null, '', undefined, false, '1:00:00'])).toBe('다시보기 · 1:00:00');
    expect(dotted([null])).toBe('');
  });
});
