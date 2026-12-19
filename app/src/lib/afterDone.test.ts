// 모두 받은 뒤 동작(f6, UI 개편 F6-M4) 순수 규칙: 선택지·이유 줄·상태 줄·D9 열림·낭독 시점(AC-F6-01·02·14·15 몫)
import { describe, expect, it } from 'vitest';
import {
  afterDoneFailedKey,
  afterDoneOptions,
  afterDoneStatusKey,
  AfterDoneAnnouncer,
  d9BodyKey,
  d9Op,
  d9Remaining,
  d9TitleKey,
} from './afterDone';
import type { AfterActionDto, CountdownDto, PowerAvailabilityDto } from './bindings';
import { t } from './copy/ko';
import { afterDoneReasonText } from './platform';
import { SHUTDOWN_COUNTDOWN_SECS } from './timing';

const dto = (countdown: CountdownDto = { phase: 'idle' }, over: Partial<AfterActionDto> = {}): AfterActionDto => ({
  choice: 'shutDown',
  sleep: 'available',
  shutDown: 'available',
  countdown,
  closed: null,
  failed: null,
  ...over,
});
const counting = (remainingSecs: number, op: 'sleep' | 'shutDown' = 'shutDown'): CountdownDto => ({ phase: 'counting', op, remainingSecs, visible: true });

describe('Select 선택지(AC-F6-01)', () => {
  it('항목 셋, 아무것도 안 하기가 처음이고 늘 고를 수 있다', () => {
    const o = afterDoneOptions(dto());
    expect(o.map((x) => x.value)).toEqual(['nothing', 'sleep', 'shutDown']);
    expect(o.map((x) => t(x.label))).toEqual([t('afterDone.none'), t('afterDone.sleep'), t('afterDone.shutdown')]);
    expect(o.every((x) => !x.disabled)).toBe(true);
  });

  it.each<[PowerAvailabilityDto, PowerAvailabilityDto, boolean[]]>([
    ['available', 'notPermitted', [false, false, true]],
    ['notSupported', 'available', [false, true, false]],
    ['notVerified', 'notVerified', [false, true, true]],
  ])('고를 수 없는 항목만 꺼진다(%s·%s)', (sleep, shutDown, want) => {
    expect(afterDoneOptions(dto(undefined, { sleep, shutDown })).map((x) => x.disabled)).toEqual(want);
  });
});

describe('이유 한 줄(AC-F6-02, C-f6-6)', () => {
  it('고를 수 없는 항목이 없으면 없다', () => {
    expect(afterDoneReasonText('available', 'available')).toBeNull();
  });
  it('macOS 가짜(실측 전 둘)는 macOS 문장', () => {
    expect(afterDoneReasonText('notVerified', 'notVerified')).toBe(t('platform.mac.afterDoneReason'));
  });
  it('허락 없음·쓸 수 없음(Linux logind)은 OS 이름 없는 문장', () => {
    expect(afterDoneReasonText('available', 'notPermitted')).toBe(t('platform.linux.afterDoneReason'));
    expect(afterDoneReasonText('notSupported', 'notSupported')).toBe(t('platform.linux.afterDoneReason'));
  });
});

describe('상태 줄·실패 안내', () => {
  it('켜진 동안만 상태 줄(C-f6-14)', () => {
    expect(afterDoneStatusKey('nothing')).toBeNull();
    expect(afterDoneStatusKey('sleep')).toBe('afterDone.status.sleep');
    expect(afterDoneStatusKey('shutDown')).toBe('afterDone.status.shutdown');
  });
  it('실패 안내 제목은 동작별(C-f6-13)', () => {
    expect(afterDoneFailedKey('sleep')).toBe('afterDone.failed.sleep');
    expect(afterDoneFailedKey('shutDown')).toBe('afterDone.failed.shutdown');
  });
});

describe('D9 열림·글자', () => {
  it('열기 요청(pending)·셈(counting) 동안만 연다. 대기·실행 중은 닫는다', () => {
    expect(d9Op(null)).toBeNull();
    expect(d9Op(dto())).toBeNull();
    expect(d9Op(dto({ phase: 'pending', op: 'sleep' }))).toBe('sleep');
    expect(d9Op(dto(counting(12)))).toBe('shutDown');
    expect(d9Op(dto({ phase: 'executing', op: 'shutDown' }))).toBeNull();
  });
  it('남은 초: 셈 전은 길이 전체, 셈 중은 셸 값', () => {
    expect(d9Remaining(dto({ phase: 'pending', op: 'sleep' }))).toBe(SHUTDOWN_COUNTDOWN_SECS);
    expect(d9Remaining(dto(counting(7)))).toBe(7);
  });
  it('제목·본문은 동작별 둘(C-f6-7·8)', () => {
    expect(t(d9TitleKey('sleep'))).toBe(t('dialog.afterDoneSleep.title'));
    expect(t(d9TitleKey('shutDown'))).toBe(t('dialog.afterDoneShutdown.title'));
    expect(t(d9BodyKey('shutDown'), { time: '30초' })).toBe('다운로드를 모두 마쳤어요. 30초 뒤 컴퓨터를 꺼요.');
  });
});

describe('낭독 시점(C-f6-15: 시작·남은 10초·켜 두기·더 기다리기·자동 중지만)', () => {
  const said = (a: AfterDoneAnnouncer, d: AfterActionDto) => {
    const s = a.next(d);
    return s ? t(s.key, s.vars) : null;
  };

  it('열기 요청은 읽지 않고 셈이 시작될 때 한 번, 매초는 읽지 않으며 10초에 한 번', () => {
    const a = new AfterDoneAnnouncer();
    expect(said(a, dto({ phase: 'pending', op: 'shutDown' }))).toBeNull();
    expect(said(a, dto(counting(30)))).toBe(t('a11y.afterDone.start.shutdown', { time: '30초' }));
    const out = [29, 20, 11, 10, 9, 5, 1].map((r) => said(a, dto(counting(r))));
    expect(out).toEqual([null, null, null, t('a11y.afterDone.remaining', { time: '10초' }), null, null, null]);
  });

  it('[더 기다리기]는 누른 순간 30초를 읽고, 다시 10초가 되면 한 번 더 읽는다', () => {
    const a = new AfterDoneAnnouncer();
    said(a, dto(counting(30, 'sleep')));
    said(a, dto(counting(10, 'sleep')));
    const e = a.extended();
    expect(t(e.key, e.vars)).toBe(t('a11y.afterDone.extended', { time: '30초' }));
    expect(said(a, dto(counting(30, 'sleep')))).toBeNull();
    expect(said(a, dto(counting(10, 'sleep')))).toBe(t('a11y.afterDone.remaining', { time: '10초' }));
  });

  it('켜 두기·자동 중지는 닫힘 상태 한 번에 읽고, 잠에서 깸은 읽지 않는다', () => {
    const a = new AfterDoneAnnouncer();
    said(a, dto(counting(20)));
    expect(said(a, dto(undefined, { closed: 'cancelled', choice: 'nothing' }))).toBe(t('a11y.afterDone.cancelled'));
    said(a, dto(counting(20)));
    expect(said(a, dto(undefined, { closed: 'autoStopped' }))).toBe(t('a11y.afterDone.autoStopped'));
    said(a, dto(counting(20)));
    expect(said(a, dto(undefined, { closed: 'wokeUp', choice: 'nothing' }))).toBeNull();
    // 닫힌 뒤 새 셈은 다시 '시작'부터
    expect(said(a, dto(counting(30)))).toBe(t('a11y.afterDone.start.shutdown', { time: '30초' }));
  });
});
