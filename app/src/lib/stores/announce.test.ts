import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announcer } from './announce.svelte';

describe('Announcer', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    announcer.message = '';
  });
  afterEach(() => vi.useRealTimers());

  it('먼저 비우고 다음 프레임에 문장을 넣는다(같은 문장도 다시 읽히게)', () => {
    announcer.say('완료');
    expect(announcer.message).toBe('');
    vi.advanceTimersToNextFrame();
    expect(announcer.message).toBe('완료');
    announcer.say('완료');
    expect(announcer.message).toBe('');
    vi.advanceTimersToNextFrame();
    expect(announcer.message).toBe('완료');
  });

  it('lead는 기다리는 문장 앞에 붙여 한 번에 읽는다. 기다리는 문장이 없으면 say와 같다', () => {
    announcer.lead('혼자');
    vi.advanceTimersToNextFrame();
    expect(announcer.message).toBe('혼자');
    announcer.say('다음');
    announcer.lead('되돌렸어요');
    vi.advanceTimersToNextFrame();
    expect(announcer.message).toBe('되돌렸어요. 다음');
  });

  it('prefix는 같은 프레임의 뒤따르는 say에 덮이지 않고 앞에 붙는다. 거듭 넣어도 한 번이다(f7 DC-F7.12)', () => {
    announcer.prefix('예약 시작');
    announcer.say('상태 하나');
    announcer.prefix('예약 시작');
    announcer.say('상태 둘');
    vi.advanceTimersToNextFrame();
    expect(announcer.message).toBe('예약 시작. 상태 둘');
    // 다음 프레임에는 남지 않는다
    announcer.say('다음');
    vi.advanceTimersToNextFrame();
    expect(announcer.message).toBe('다음');
    announcer.prefix('혼자');
    vi.advanceTimersToNextFrame();
    expect(announcer.message).toBe('혼자');
  });

  it('프레임 안에 연달아 부르면 마지막 문장만 남는다', () => {
    announcer.say('하나');
    announcer.say('둘');
    vi.advanceTimersToNextFrame();
    expect(announcer.message).toBe('둘');
  });
});

describe('Announcer.alert(오류용 assertive)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    announcer.message = '';
    announcer.urgent = '';
  });
  afterEach(() => vi.useRealTimers());

  it('먼저 비우고 다음 프레임에 넣는다. 같은 글도 다시 비웠다 넣는다', () => {
    announcer.alert('오류');
    expect(announcer.urgent).toBe('');
    vi.advanceTimersToNextFrame();
    expect(announcer.urgent).toBe('오류');
    announcer.alert('오류');
    expect(announcer.urgent).toBe('');
    vi.advanceTimersToNextFrame();
    expect(announcer.urgent).toBe('오류');
  });

  it('say와 alert를 같은 프레임에 불러도 서로 지우지 않는다', () => {
    announcer.say('a');
    announcer.alert('b');
    vi.advanceTimersToNextFrame();
    expect(announcer.message).toBe('a');
    expect(announcer.urgent).toBe('b');
  });
});
