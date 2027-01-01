/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { audioQuality, check, liveResolved, quality, resolved, vodResolved } from '../test/fixtures';
import type { ErrorCode, ResolvedDto, TimeRangeDto } from './bindings';
import { t } from './copy/ko';
import { formatClock } from './format/duration';
import {
  BLOCK_REASON_ID,
  CHECK_DEBOUNCE_MS,
  bestQualityIndex,
  downloadBlock,
  DEFAULT_CHOICES,
  askFolderBeforeDownload,
  askBypassesBlock,
  askStartFolder,
  askStops,
  plannedFileName,
  buildEnqueueRequest,
  canDownload,
  checkKey,
  kindTone,
  notices,
  qualitySize,
  RANGE_FORMAT_EXAMPLE_SECS,
  effectiveRange,
  fileExt,
  footerReasonText,
  ownershipBlocks,
  urlFieldInvalid,
  savedFileName,
  rangeChip,
  rangeError,
  rangeSecs,
  shouldSuggestClipboard,
  usesFreeName,
  lowSpace,
} from './receive';

describe('표시', () => {
  it('종류 라벨', () => {
    expect(kindTone('clip', 'progressive')).toBe('clip');
    expect(kindTone('video', 'liveRewindHls')).toBe('rewind');
    expect(kindTone('video', 'progressive')).toBe('vod');
    // 생방송은 종류와 재생 방식 어느 쪽으로 와도 live(ADR-0025)
    expect(kindTone('live', 'live')).toBe('live');
    expect(kindTone('video', 'live')).toBe('live');
  });

  it('화질 예상 크기', () => {
    // 8 Mbps × 3600초 / 8 = 3.6e9 B
    expect(qualitySize(quality(), 3600)).toBe('약 3.6GB');
    expect(qualitySize(quality(), 3600, 1024)).toBe('약 3.3GB'); // 1024 진법은 두 단계 자르기(DC-68): floor(floor(3.6e9/1024²)·10/1024) = 33
    expect(qualitySize(quality({ bandwidth: null }), 3600)).toBeNull();
    expect(qualitySize(quality(), null)).toBeNull();
  });
});

describe('buildEnqueueRequest (§6.4 표)', () => {
  const r = resolved();
  const q = r.qualities[1];

  it('충돌이 없으면 검사한 이름 그대로, restart=false, skip(그사이 생긴 파일을 덮어쓰지 않는다)', () => {
    const req = buildEnqueueRequest(r, q, null, check({ fileName: '정리된 이름' }), DEFAULT_CHOICES);
    expect(req).toEqual({
      url: r.url,
      content: r.content,
      title: r.meta.title,
      channelName: '채널이름',
      channelId: 'ch1',
      qualityId: 'q720',
      qualityLabel: '720p',
      expectedKind: 'liveRewindHls',
      folder: null,
      fileName: '정리된 이름',
      onExisting: 'skip',
      restart: false,
      contentDate: '2026-10-03 21:00:00',
    });
  });

  it('contentDate: 방송 날짜 → 공개 날짜 → 없으면 보내지 않는다', () => {
    const a = resolved();
    expect(buildEnqueueRequest(a, q, null, check(), DEFAULT_CHOICES).contentDate).toBe('2026-10-03 21:00:00');
    a.meta.liveOpenDate = null;
    expect(buildEnqueueRequest(a, q, null, check(), DEFAULT_CHOICES).contentDate).toBe('2026-10-04 01:00:00');
    a.meta.publishDate = null;
    expect(buildEnqueueRequest(a, q, null, check(), DEFAULT_CHOICES).contentDate).toBeUndefined();
  });

  it('완성 파일: 번호(기본)는 freeFileName + skip, 덮어쓰기는 그 이름 + overwrite', () => {
    const c = check({ exists: true, freeFileName: '이름 (2)' });
    // 번호 붙인 새 이름은 검사 뒤에 생긴 같은 이름의 파일을 덮어쓰면 안 된다.
    expect(buildEnqueueRequest(r, q, '/v', c, DEFAULT_CHOICES)).toMatchObject({
      fileName: '이름 (2)',
      folder: '/v',
      onExisting: 'skip',
      restart: false,
    });
    expect(buildEnqueueRequest(r, q, '/v', c, { existing: 'overwrite', partialFresh: false, partialOtherFresh: false })).toMatchObject({
      fileName: c.fileName,
      onExisting: 'overwrite',
      restart: false,
    });
  });

  it('덮어쓰기는 완성 파일이 있을 때 직접 고른 경우에만', () => {
    // 파일이 없으면 덮어쓰기 선택이 남아 있어도(이전 입력) skip이다.
    expect(buildEnqueueRequest(r, q, null, check(), { existing: 'overwrite', partialFresh: false, partialOtherFresh: false }).onExisting).toBe('skip');
    // 같은 작업의 .part만 있을 때도 skip(이어받아 마무리할 때 그사이 생긴 파일을 덮어쓰지 않는다).
    const p = check({ partial: { bytes: 5, sameJob: true, recording: false } });
    expect(buildEnqueueRequest(r, q, null, p, DEFAULT_CHOICES).onExisting).toBe('skip');
  });

  it('같은 작업의 .part: 이어받기 false / 처음부터 true', () => {
    const c = check({ partial: { bytes: 1_288_490_188, sameJob: true, recording: false } });
    expect(buildEnqueueRequest(r, q, null, c, DEFAULT_CHOICES).restart).toBe(false);
    expect(buildEnqueueRequest(r, q, null, c, { existing: 'number', partialFresh: true, partialOtherFresh: false }).restart).toBe(true);
  });

  it('다른 .part는 안내만: restart=false', () => {
    const c = check({ partial: { bytes: 10, sameJob: false, recording: false } });
    expect(buildEnqueueRequest(r, q, null, c, { existing: 'number', partialFresh: true, partialOtherFresh: false }).restart).toBe(false);
  });

  it('번호 붙인 새 이름에는 .part 선택이 해당하지 않는다', () => {
    const c = check({ exists: true, freeFileName: '이름 (2)', partial: { bytes: 5, sameJob: true, recording: false } });
    expect(buildEnqueueRequest(r, q, null, c, { existing: 'number', partialFresh: true, partialOtherFresh: false })).toMatchObject({
      fileName: '이름 (2)',
      restart: false,
    });
    expect(notices(c, DEFAULT_CHOICES)).toEqual({
      duplicate: false,
      exists: true,
      partialSame: null,
      partialOther: false,
      partialOtherChoice: false,
      partialRecording: false,
    });
    // 덮어쓰기를 고르면 그 이름의 .part 안내가 다시 나온다
    expect(notices(c, { existing: 'overwrite', partialFresh: false, partialOtherFresh: false }).partialSame).toBe(5);
  });
});

describe('받다 만 녹화 .part (core.md 61)', () => {
  const r = liveResolved();
  const q = r.qualities[0];
  const rec = (over = {}) =>
    check({
      exists: true,
      freeFileName: '이름 (2)',
      partial: { bytes: 5, sameJob: false, recording: true },
      ...over,
    });

  it('안내만 띄우고 같은 이름 파일·받다 만 안내는 숨긴다', () => {
    const n = notices(rec(), { existing: 'overwrite', partialFresh: true, partialOtherFresh: false });
    expect(n).toEqual({
      duplicate: false,
      exists: false,
      partialSame: null,
      partialOther: false,
      partialOtherChoice: false,
      partialRecording: true,
    });
    // 완성 파일이 없는 이름이어도 같다
    expect(notices(rec({ exists: false }), DEFAULT_CHOICES).partialRecording).toBe(true);
  });

  it('덮어쓰기를 골라 둬도 늘 번호 이름이고 restart는 false다', () => {
    for (const exists of [true, false]) {
      const c = rec({ exists });
      for (const existing of ['number', 'overwrite'] as const) {
        expect(usesFreeName(c, { existing, partialFresh: true, partialOtherFresh: false })).toBe(true);
        expect(buildEnqueueRequest(r, q, null, c, { existing, partialFresh: true, partialOtherFresh: false })).toMatchObject({
          fileName: '이름 (2)',
          restart: false,
          onExisting: 'skip',
        });
      }
    }
  });

  it('빈 번호 이름이 없으면 받을 수 없다', () => {
    const base = {
      fileName: 'a',
      checkedKey: checkKey(null, 'a', 'q'),
      currentKey: checkKey(null, 'a', 'q'),
      busy: false,
      ownership: 'unchecked' as const,
      choices: DEFAULT_CHOICES,
    };
    expect(canDownload({ ...base, check: rec({ exists: false }) })).toBe(true);
    expect(canDownload({ ...base, check: rec({ exists: false, freeFileName: null }) })).toBe(false);
  });
});

describe('canDownload', () => {
  const base = {
    fileName: 'a',
    check: check(),
    checkedKey: checkKey(null, 'a', 'q'),
    currentKey: checkKey(null, 'a', 'q'),
    busy: false,
    ownership: 'unchecked' as const,
    choices: DEFAULT_CHOICES,
  };

  it('지금 입력의 검사 결과가 있어야 한다', () => {
    expect(canDownload(base)).toBe(true);
    expect(canDownload({ ...base, checkedKey: checkKey(null, 'b', 'q') })).toBe(false);
    expect(canDownload({ ...base, check: null })).toBe(false);
    expect(canDownload({ ...base, fileName: '  ' })).toBe(false);
    expect(canDownload({ ...base, busy: true })).toBe(false);
  });

  it('목록 중복·빈 이름 없음·본인 영상 아님은 막는다', () => {
    expect(canDownload({ ...base, check: check({ duplicateJobId: 4 }) })).toBe(false);
    expect(canDownload({ ...base, check: check({ exists: true, freeFileName: null }) })).toBe(false);
    expect(
      canDownload({ ...base, check: check({ exists: true }), choices: { existing: 'overwrite', partialFresh: false, partialOtherFresh: false } }),
    ).toBe(true);
    expect(canDownload({ ...base, ownership: 'notOwn' })).toBe(false);
    expect(canDownload({ ...base, ownership: 'unknown' })).toBe(false);
  });

  it('사유가 있으면 늘 받을 수 없다(downloadBlock과 어긋나지 않는다)', () => {
    const overwrite = { existing: 'overwrite', partialFresh: false, partialOtherFresh: false } as const;
    const rec = { bytes: 10, sameJob: false, recording: true };
    const cases = [
      { ownership: 'notOwn' as const, fileName: 'a', check: check(), choices: DEFAULT_CHOICES },
      { ownership: 'unchecked' as const, fileName: ' ', check: check(), choices: DEFAULT_CHOICES },
      { ownership: 'unchecked' as const, fileName: 'a', check: check({ duplicateJobId: 3 }), choices: DEFAULT_CHOICES },
      { ownership: 'unchecked' as const, fileName: 'a', check: check({ exists: true, freeFileName: null }), choices: DEFAULT_CHOICES },
      { ownership: 'unchecked' as const, fileName: 'a', check: check({ partial: rec, freeFileName: null }), choices: overwrite },
      { ownership: 'unchecked' as const, fileName: 'a', check: check({ exists: true, freeFileName: null }), choices: overwrite },
      { ownership: 'unchecked' as const, fileName: 'a', check: check(), choices: DEFAULT_CHOICES },
    ];
    for (const c of cases) {
      const key = checkKey(null, c.fileName, 'q');
      const ok = canDownload({ ...c, checkedKey: key, currentKey: key, busy: false });
      expect(ok).toBe(downloadBlock(c) == null);
    }
  });

  it('adminOverride는 받을 수 있고 중복은 여전히 막는다', () => {
    expect(canDownload({ ...base, ownership: 'adminOverride' })).toBe(true);
    expect(canDownload({ ...base, ownership: 'adminOverride', check: check({ duplicateJobId: 4 }) })).toBe(false);
  });
});

describe('shouldSuggestClipboard', () => {
  const link = 'https://chzzk.naver.com/video/1';
  const ok = { inputEmpty: true, idle: true, dismissed: new Set<string>() };
  it('입력이 비고 카드가 없을 때, 닫은 적 없는 주소만', () => {
    expect(shouldSuggestClipboard(link, ok)).toBe(true);
    expect(shouldSuggestClipboard(null, ok)).toBe(false);
    expect(shouldSuggestClipboard(link, { ...ok, inputEmpty: false })).toBe(false);
    expect(shouldSuggestClipboard(link, { ...ok, idle: false })).toBe(false);
    expect(shouldSuggestClipboard(link, { ...ok, dismissed: new Set([link]) })).toBe(false);
  });
});

describe('bestQualityIndex', () => {
  it('목록 순서가 아니라 해상도가 가장 높은 행, 같으면 대역폭', () => {
    const q = [
      quality({ id: 'a', resolution: 480 }),
      quality({ id: 'b', resolution: 1080, bandwidth: 5 }),
      quality({ id: 'c', resolution: 1080, bandwidth: 9 }),
      quality({ id: 'd', resolution: null, bandwidth: 99 }),
    ];
    expect(bestQualityIndex(q)).toBe(2);
  });

  it('고를 것이 하나뿐이면 꼬리표를 붙일 곳이 없다', () => {
    expect(bestQualityIndex([quality()])).toBeNull();
    expect(bestQualityIndex([])).toBeNull();
  });

  it('오디오만 행은 후보도 행 수 세기도 아니다(꼬리표는 비디오 행에만)', () => {
    const q = [quality({ id: 'a', resolution: 480 }), quality({ id: 'b', resolution: 1080 }), audioQuality()];
    expect(bestQualityIndex(q)).toBe(1);
    // 오디오가 앞에 와도 비디오 위치를 가리킨다
    expect(bestQualityIndex([audioQuality(), ...q.slice(0, 2)])).toBe(2);
    // 비디오 행이 하나뿐이면 오디오가 있어도 꼬리표가 뜻이 없다
    expect(bestQualityIndex([quality(), audioQuality()])).toBeNull();
    // 오디오 대역폭이 커도 이기지 않는다
    expect(bestQualityIndex([quality({ resolution: null, bandwidth: 1 }), quality({ id: 'c', resolution: null, bandwidth: 2 }), audioQuality({ bandwidth: 9_999_999 })])).toBe(1);
  });
});

describe('fileExt (산출 파일 확장자)', () => {
  it('오디오만 행은 .m4a, 그 밖은 .mp4', () => {
    expect(fileExt(audioQuality())).toBe('.m4a');
    expect(fileExt(quality())).toBe('.mp4');
    // 화질이 아직 없으면(빈 목록) 영상 기본
    expect(fileExt(undefined)).toBe('.mp4');
  });
});

describe('오디오만 행', () => {
  it('크기 예상은 대역폭 × 길이(128kbps, 1시간)', () => {
    expect(qualitySize(audioQuality(), 3600)).toBe('약 57.6MB');
    expect(qualitySize(audioQuality(), null)).toBeNull();
  });

  it('요청은 화질 키 audio와 문구 deck의 라벨을 싣는다(코어 라벨 "audio"를 저장하지 않는다)', () => {
    const r = vodResolved();
    const a = r.qualities[2];
    const req = buildEnqueueRequest(r, a, null, check({ fileName: '정리된 이름' }), DEFAULT_CHOICES);
    expect(req.qualityId).toBe('audio');
    expect(req.qualityLabel).toBe(t('quality.audioOnly'));
    expect(req.expectedKind).toBe('progressive');
    expect(req.fileName).toBe('정리된 이름');
    expect('range' in req).toBe(false);
    // 비디오 행은 코어가 준 라벨 그대로
    const v = buildEnqueueRequest(r, r.qualities[0], null, check(), DEFAULT_CHOICES);
    expect(v.qualityLabel).toBe('1080p');
  });
});

describe('downloadBlock', () => {
  const blk = (
    ownership: Parameters<typeof downloadBlock>[0]['ownership'],
    fileName: string,
    c: ReturnType<typeof check> | null,
    choices = DEFAULT_CHOICES,
  ) => downloadBlock({ ownership, fileName, check: c, choices });

  it('본인 영상이 아니거나 모르면 ownership, 목록에 있으면 duplicate, 먼저 맞는 쪽', () => {
    expect(blk('own', 'a', check())).toBeNull();
    expect(blk('unchecked', 'a', null)).toBeNull();
    expect(blk('notOwn', 'a', null)).toBe('ownership');
    expect(blk('unknown', 'a', check())).toBe('ownership');
    expect(blk('own', 'a', check({ duplicateJobId: 3 }))).toBe('duplicate');
    expect(blk('notOwn', 'a', check({ duplicateJobId: 3 }))).toBe('ownership');
  });

  it('adminOverride는 소유권으로 막지 않지만 중복은 관리자도 막는다', () => {
    expect(blk('adminOverride', 'a', null)).toBeNull();
    expect(blk('adminOverride', 'a', check())).toBeNull();
    expect(blk('adminOverride', 'a', check({ duplicateJobId: 3 }))).toBe('duplicate');
  });

  it('빈 이름은 emptyName: 공백만 있어도, 소유권 다음·중복 앞', () => {
    expect(blk('own', '  ', null)).toBe('emptyName');
    expect(blk('own', '', check({ duplicateJobId: 3 }))).toBe('emptyName');
    expect(blk('notOwn', '', null)).toBe('ownership');
    expect(blk('adminOverride', '', null)).toBe('emptyName');
  });

  it('빈 번호 이름이 없으면 noFreeName: 번호를 골랐을 때와 받다 만 녹화', () => {
    const overwrite = { existing: 'overwrite', partialFresh: false, partialOtherFresh: false } as const;
    const noFree = check({ exists: true, freeFileName: null });
    expect(blk('own', 'a', noFree)).toBe('noFreeName');
    expect(blk('own', 'a', noFree, overwrite)).toBeNull();
    expect(blk('own', 'a', check({ exists: true, freeFileName: 'a (2)' }))).toBeNull();
    const rec = check({ partial: { bytes: 10, sameJob: false, recording: true }, freeFileName: null });
    expect(blk('own', 'a', rec, overwrite)).toBe('noFreeName');
    expect(blk('own', 'a', check({ partial: { bytes: 10, sameJob: false, recording: true }, freeFileName: 'a (2)' }))).toBeNull();
    expect(blk('own', 'a', check({ duplicateJobId: 3, exists: true, freeFileName: null }))).toBe('duplicate');
    expect(blk('notOwn', 'a', noFree)).toBe('ownership');
  });

  it('BLOCK_REASON_ID는 넷 모두 다른 id', () => {
    expect(new Set(Object.values(BLOCK_REASON_ID)).size).toBe(4);
  });
});

describe('바닥 글과 막힘', () => {
  it('바닥의 까닭은 본문에 있는 글을 그대로 쓴다', () => {
    const titles = { ownership: '소유권 제목', checkError: '검사 실패 제목' };
    expect(footerReasonText('ownership', titles)).toBe('소유권 제목');
    expect(footerReasonText('emptyName', titles)).toBe(t('filename.empty.help'));
    expect(footerReasonText('duplicate', titles)).toBe(t('conflict.inQueue'));
    expect(footerReasonText('noFreeName', titles)).toBe(t('conflict.noFreeName.body'));
    expect(footerReasonText(null, titles)).toBe('검사 실패 제목');
    expect(footerReasonText(null, { ownership: null, checkError: null })).toBeNull();
  });

  it('소유권으로 막는 것은 notOwn·unknown뿐이다', () => {
    const all: Record<ResolvedDto['ownership'], boolean> = { notOwn: true, unknown: true, own: false, unchecked: false, delegated: false, adminOverride: false };
    for (const [o, blocks] of Object.entries(all)) expect(ownershipBlocks(o as ResolvedDto['ownership']), o).toBe(blocks);
  });

  it('충돌 선택의 기본은 늘 아무것도 지우지 않는 쪽이다', () => {
    expect(DEFAULT_CHOICES).toEqual({ existing: 'number', partialFresh: false, partialOtherFresh: false });
  });

  it('주소 칸을 지목하는 오류는 형식 오류 하나다', () => {
    // 오류 코드가 늘면 형 검사가 이 표를 채우게 한다
    const all: Record<ErrorCode, boolean> = {
      invalidUrl: true,
      ...{ api: false, http: false, authRequired: false, noPlayback: false, notLive: false, nothingRecorded: false, encrypted: false },
      ...{ noQualities: false, qualityNotFound: false, playbackChanged: false, sourceChanged: false, rangeOutOfBounds: false },
      ...{ rangeUnsupported: false, refreshExhausted: false, unsupported: false, parse: false, lengthMismatch: false, network: false },
      ...{ diskFull: false, fileTooLarge: false, fileLocked: false, partialRecording: false, io: false, settings: false, cancelled: false },
      ...{ jobNotFound: false, duplicateOutput: false, invalidInput: false, fileMissing: false, notLoggedIn: false, notOwnContent: false },
      ...{ ownershipUnknown: false, internal: false },
    };
    for (const [code, own] of Object.entries(all)) expect(urlFieldInvalid(code as ErrorCode), code).toBe(own);
    expect(urlFieldInvalid(null)).toBe(false);
  });
});

describe('상수', () => {
  it('check_output 디바운스는 150ms', () => {
    expect(CHECK_DEBOUNCE_MS).toBe(150);
  });
});

describe('구간 받기 순수 함수(range.md §5)', () => {
  const D = 11565; // 3:12:45
  const open = (start: string, end: string) => ({ open: true, start, end });

  describe('rangeError', () => {
    it('접혀 있으면 검증하지 않는다', () => {
      expect(rangeError({ open: false, start: 'abc', end: 'x' }, D)).toBeNull();
    });
    it('시작이 틀리면 start/format', () => {
      expect(rangeError(open('abc', ''), D)).toEqual({ field: 'start', kind: 'format' });
    });
    it('빈 시작 칸은 0초라 오류가 아니다(PS10)', () => {
      expect(rangeError(open('', ''), D)).toBeNull();
      expect(rangeError(open('   ', '0:10:00'), D)).toBeNull();
    });
    it('빈 시작(0초)에 끝이 0이면 end/order', () => {
      expect(rangeError(open('  ', '0:00:00'), D)).toEqual({ field: 'end', kind: 'order' });
    });
    it('끝이 틀리면 end/format, 둘 다 틀리면 앞 칸 먼저', () => {
      expect(rangeError(open('0:00:00', 'x'), D)).toEqual({ field: 'end', kind: 'format' });
      expect(rangeError(open('abc', 'x'), D)).toEqual({ field: 'start', kind: 'format' });
    });
    it('시작이 길이 이상이면 start/beyond, 올림 길이 안이면 통과', () => {
      expect(rangeError(open('3:12:44', ''), D)).toBeNull();
      expect(rangeError(open('3:12:45', ''), D)).toEqual({ field: 'start', kind: 'beyond' });
      expect(rangeError(open('3:12:45', ''), 11565.4)).toBeNull();
      expect(rangeError(open('3:12:46', ''), 11565.4)).toEqual({ field: 'start', kind: 'beyond' });
    });
    it('끝이 시작보다 앞이거나 같으면 end/order', () => {
      expect(rangeError(open('0:30:00', '0:20:00'), D)).toEqual({ field: 'end', kind: 'order' });
      expect(rangeError(open('0:10:00', '0:10:00'), D)).toEqual({ field: 'end', kind: 'order' });
    });
    it('끝이 길이를 넘는 것은 오류가 아니다', () => {
      expect(rangeError(open('0:10:00', '9:00:00'), D)).toBeNull();
    });
    it('길이를 모르면 길이 비교를 하지 않는다', () => {
      expect(rangeError(open('9:00:00', ''), null)).toBeNull();
    });
  });

  describe('effectiveRange', () => {
    it('접힘·오류·초깃값(전체)은 null', () => {
      expect(effectiveRange({ open: false, start: '0:10:00', end: '0:20:00' }, D)).toBeNull();
      expect(effectiveRange(open('0:30:00', '0:20:00'), D)).toBeNull();
      expect(effectiveRange(open('abc', ''), D)).toBeNull();
      expect(effectiveRange(open(formatClock(0), formatClock(D)), D)).toBeNull();
    });
    it('빈 시작 칸은 0초: 끝만 적으면 처음부터, 둘 다 비면 전체(PS10)', () => {
      expect(effectiveRange(open('', '0:10:00'), D)).toEqual({ startMs: 0, endMs: 600000 });
      expect(effectiveRange(open('  ', '0:10:00'), null)).toEqual({ startMs: 0, endMs: 600000 });
      expect(effectiveRange(open('', ''), D)).toBeNull();
      expect(effectiveRange(open('', ''), null)).toBeNull();
    });
    it('내림 길이 이상이면 끝까지(11565.4 초깃값 = 전체)', () => {
      expect(effectiveRange(open('0:00:00', formatClock(11565.4)), 11565.4)).toBeNull();
    });
    it('구간은 ms, 표기가 달라도 같은 값', () => {
      expect(effectiveRange(open('0:10:00', '0:20:00'), D)).toEqual({ startMs: 600000, endMs: 1200000 });
      expect(effectiveRange(open('10:00', '20:00'), D)).toEqual({ startMs: 600000, endMs: 1200000 });
    });
    it('끝이 길이를 넘으면 올림 길이로 자른다', () => {
      expect(effectiveRange(open('0:10:00', '9:00:00'), 11565.4)).toEqual({ startMs: 600000, endMs: 11566000 });
    });
    it('끝 칸이 비면 올림 길이까지(시작 0이면 전체)', () => {
      expect(effectiveRange(open('0:10:00', ''), 11565.4)).toEqual({ startMs: 600000, endMs: 11566000 });
      expect(effectiveRange(open('0:00:00', ''), D)).toBeNull();
    });
    it('길이를 모르면 끝 없음(null)을 그대로 둔다', () => {
      expect(effectiveRange(open('0:10:00', ''), null)).toEqual({ startMs: 600000, endMs: null });
      expect(effectiveRange(open('0:00:00', ''), null)).toBeNull();
      expect(effectiveRange(open('0:00:00', '0:20:00'), null)).toEqual({ startMs: 0, endMs: 1200000 });
    });
    it('결과는 늘 1000의 배수', () => {
      const r = effectiveRange(open('0:10:01', '0:20:59'), 11565.4);
      expect(r!.startMs % 1000).toBe(0);
      expect(r!.endMs! % 1000).toBe(0);
    });
  });

  it('rangeSecs: 없으면 영상 길이, 끝 없음이면 null', () => {
    expect(rangeSecs(null, D)).toBe(D);
    expect(rangeSecs({ startMs: 600000, endMs: 1200000 }, D)).toBe(600);
    expect(rangeSecs({ startMs: 600000, endMs: null }, D)).toBeNull();
  });

  it('rangeChip', () => {
    expect(rangeChip({ startMs: 600000, endMs: 1200000 })).toBe(t('range.chip', { start: '0:10:00', end: '0:20:00' }));
    expect(rangeChip({ startMs: 600000, endMs: null })).toBe(t('range.chipToEnd', { start: '0:10:00' }));
  });

  it('형식 오류 예시는 0:10:00', () => {
    expect(formatClock(RANGE_FORMAT_EXAMPLE_SECS)).toBe('0:10:00');
  });

  it('checkKey: 구간이 열쇠에 들어간다', () => {
    expect(checkKey(null, 'a', 'q')).toBe(checkKey(null, 'a', 'q', null));
    const r1 = effectiveRange(open('0:10:00', '0:20:00'), D);
    const r2 = effectiveRange(open('10:00', '20:00'), D);
    const r3 = effectiveRange(open('0:10:00', '0:30:00'), D);
    expect(checkKey(null, 'a', 'q', r1)).toBe(checkKey(null, 'a', 'q', r2));
    expect(checkKey(null, 'a', 'q', r1)).not.toBe(checkKey(null, 'a', 'q', r3));
    expect(checkKey(null, 'a', 'q', r1)).not.toBe(checkKey(null, 'a', 'q'));
    for (const inp of [
      { open: false, start: '0:10:00', end: '0:20:00' },
      open('abc', ''),
      open(formatClock(0), formatClock(D)),
    ]) {
      expect(checkKey(null, 'a', 'q', effectiveRange(inp, D))).toBe(checkKey(null, 'a', 'q', null));
    }
  });

  it('buildEnqueueRequest: range가 있을 때만 키가 있다', () => {
    const r = resolved();
    const q = r.qualities[1];
    const range = { startMs: 600000, endMs: 1200000 };
    expect(buildEnqueueRequest(r, q, null, check(), DEFAULT_CHOICES, range).range).toEqual(range);
    expect('range' in buildEnqueueRequest(r, q, null, check(), DEFAULT_CHOICES, null)).toBe(false);
    expect('range' in buildEnqueueRequest(r, q, null, check(), DEFAULT_CHOICES)).toBe(false);
  });
});

describe('savedFileName (저장되는 이름)', () => {
  it('이미 확장자로 끝나면 더 붙이지 않는다(셸 output_path_ext와 같다)', () => {
    expect(savedFileName('x', '.m4a')).toBe('x.m4a');
    expect(savedFileName('x.m4a.m4a', '.m4a')).toBe('x.m4a.m4a');
    expect(savedFileName('x.M4A', '.m4a')).toBe('x.M4A');
    expect(savedFileName('x.mp4.mp4', '.mp4')).toBe('x.mp4.mp4');
  });
});

// f5 묻기 함수(DC-F5.1·F5.4·F5.5)
describe('f5 묻기 함수', () => {
  const ASK = '/Volumes/외장/영상';
  const base = check();
  const exists = { exists: true, freeFileName: `${base.fileName} (1)` };

  it('askBypassesBlock: 폴더에 묶인 막힘(목록에 있음·빈 번호 이름 없음)만 묻기로 넘는다(F5-M2 리뷰 D1)', () => {
    expect(askBypassesBlock('duplicate')).toBe(true);
    expect(askBypassesBlock('noFreeName')).toBe(true);
    expect(askBypassesBlock('ownership')).toBe(false);
    expect(askBypassesBlock('emptyName')).toBe(false);
  });

  it('askStartFolder: (가) → (나) → (다), 빈 값은 건너뛴다(AC-F5-08)', () => {
    expect(askStartFolder('/a', '/b', '/c')).toBe('/a');
    expect(askStartFolder(null, '/b', '/c')).toBe('/b');
    expect(askStartFolder(null, null, '/c')).toBe('/c');
    expect(askStartFolder('', '', '')).toBeUndefined();
  });

  it('plannedFileName: 번호 이름이면 freeFileName, 덮어쓰기면 원래 이름', () => {
    expect(plannedFileName(check(exists), DEFAULT_CHOICES)).toBe(exists.freeFileName);
    expect(plannedFileName(check(exists), { ...DEFAULT_CHOICES, existing: 'overwrite' })).toBe(base.fileName);
  });

  it('askStops: 충돌 안내 다섯 가지와 이름 변경은 멈추고, 아무것도 없으면 멈추지 않는다(AC-F5-02)', () => {
    expect(askStops(base, DEFAULT_CHOICES, check())).toBe(false);
    expect(askStops(base, DEFAULT_CHOICES, check({ duplicateJobId: 3 }))).toBe(true);
    expect(askStops(base, DEFAULT_CHOICES, check(exists))).toBe(true);
    expect(askStops(base, DEFAULT_CHOICES, check({ partial: { bytes: 1, sameJob: true, recording: false } }))).toBe(true);
    expect(askStops(base, DEFAULT_CHOICES, check({ partial: { bytes: 1, sameJob: false, recording: false } }))).toBe(true);
    expect(askStops(base, DEFAULT_CHOICES, check({ partial: { bytes: 1, sameJob: false, recording: true }, freeFileName: 'x (1)' }))).toBe(true);
    // 정리된 이름이 다르면 이름 변경 표지(nameChanges)와 무관하게 멈춘다
    expect(askStops(base, DEFAULT_CHOICES, check({ fileName: '다른 이름', nameChanges: [] }))).toBe(true);
    // 묻기 전이 번호 이름이었으면 새 폴더의 원래 이름은 "다른 이름"이다
    expect(askStops(check(exists), DEFAULT_CHOICES, check())).toBe(true);
    expect(askStops(check(exists), { ...DEFAULT_CHOICES, existing: 'overwrite' }, check())).toBe(false);
  });

  const run = (picked: string | null, after: ReturnType<typeof check> | Error = check()) => {
    const pick = vi.fn(async () => picked);
    const recheck = vi.fn(async () => {
      if (after instanceof Error) throw after;
      return after;
    });
    return { pick, recheck, out: askFolderBeforeDownload({ start: '/s', cardFolder: '/card', before: base, choices: DEFAULT_CHOICES, pick, recheck }) };
  };

  it('askFolderBeforeDownload: 취소면 cancelled(재검사 0), 같은 폴더면 same(재검사 0)', async () => {
    let r = run(null);
    expect(await r.out).toEqual({ kind: 'cancelled' });
    expect(r.pick).toHaveBeenCalledWith('/s');
    expect(r.recheck).not.toHaveBeenCalled();
    r = run('/card');
    expect(await r.out).toEqual({ kind: 'same', folder: '/card' });
    expect(r.recheck).not.toHaveBeenCalled();
  });

  it('askFolderBeforeDownload: 다른 폴더는 그 폴더를 재검사해 go·stop·checkFailed', async () => {
    let r = run(ASK);
    expect((await r.out).kind).toBe('go');
    expect(r.recheck).toHaveBeenCalledWith(ASK);
    r = run(ASK, check(exists));
    expect(await r.out).toMatchObject({ kind: 'stop', folder: ASK });
    r = run(ASK, new Error('io'));
    expect(await r.out).toMatchObject({ kind: 'checkFailed', folder: ASK });
  });

  it('askFolderBeforeDownload: 창 열기 실패는 던진다(호출처의 pick_folder 오류 경로, 사양 보충 S-7)', async () => {
    const pick = vi.fn(async () => {
      throw new Error('창 실패');
    });
    await expect(askFolderBeforeDownload({ start: undefined, cardFolder: '/c', before: base, choices: DEFAULT_CHOICES, pick, recheck: vi.fn() })).rejects.toThrow('창 실패');
  });

  // AC-F5-05 [grep]: 묻기 함수는 정의 하나 + 호출처는 다운로드 창 하나뿐이다(예약도 같은 함수를 부른다).
  // 묻기 제목으로 폴더 창을 여는 곳도 거기뿐이다(행 [이어받기]·[다시 시작]·모아 받기는 묻지 않는다, DC-F5.4)
  it('AC-F5-05 묻기 함수 호출처: 정의 1 + 다운로드 창 1, 묻기 창 제목도 거기에만', () => {
    const asks = ['components/download/DownloadForm.svelte'];
    const root = fileURLToPath(new globalThis.URL('.', import.meta.url).href);
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|svelte)$/.test(n) && !/\.test\.ts$/.test(n) && !p.includes('bindings')) files.push(p);
      }
    };
    walk(root);
    const hits = (re: RegExp) =>
      files.flatMap((p) => [...readFileSync(p, 'utf8').matchAll(re)].map(() => p.replace(root, '').replaceAll('\\', '/'))).sort();
    expect(hits(/export async function askFolderBeforeDownload\(/g)).toEqual(['receive.ts']);
    expect(hits(/(?<!function )askFolderBeforeDownload\(/g)).toEqual(asks);
    expect(hits(/t\('pickFolder\.askTitle'/g)).toEqual(asks);
  });
});

describe('lowSpace', () => {
  // 8Mbps로 1000초면 1GB다
  const at = (over: Parameters<typeof check>[0], bandwidth: number | null = 8_000_000, secs: number | null = 1000) => lowSpace(check(over), bandwidth, secs);

  it('받을 크기에 5%를 더한 것보다 남은 공간이 적으면 알린다', () => {
    expect(at({ freeBytes: 1_050_000_000 })).toBeNull();
    expect(at({ freeBytes: 1_049_999_999 })).toEqual({ need: 1_000_000_000, free: 1_049_999_999 });
  });

  it('같은 작업을 받다 만 파일은 이미 자리를 차지하고 있다. 조건이 다른 것은 따로 남는다', () => {
    expect(at({ freeBytes: 500_000_000, partial: { bytes: 600_000_000, sameJob: true, recording: false } })).toBeNull();
    expect(at({ freeBytes: 500_000_000, partial: { bytes: 600_000_000, sameJob: false, recording: false } })?.need).toBe(1_000_000_000);
  });

  it('크기나 남은 공간을 모르면 알리지 않는다', () => {
    expect(at({ freeBytes: null })).toBeNull();
    expect(at({ freeBytes: 1 }, null)).toBeNull();
    expect(at({ freeBytes: 1 }, 8_000_000, null)).toBeNull();
  });
});
