import { describe, expect, it } from 'vitest';
import { job } from '../../test/jobFixtures';
import { pickBarJob } from './barJob';

const run = job(1, { status: 'running' });
const fail = job(2, { status: 'failed', stoppedAt: 50 });
const pause = job(3, { status: 'paused', stoppedAt: 60 });
const wait = job(4);
const done = job(5, { status: 'completed', finishedAt: 100 });
const later = job(6, { status: 'completed', finishedAt: 200 });
const skip = job(7, { status: 'skipped', finishedAt: 300 });

describe('pickBarJob(00 §1.3)', () => {
  it('받는 중, 실패·멈춤, 대기, 마지막 완료 순으로 고른다', () => {
    expect(pickBarJob([later, wait, pause, fail, run], null, false)).toBe(1);
    expect(pickBarJob([later, wait, pause, fail], null, false)).toBe(3);
    expect(pickBarJob([later, wait, done], null, false)).toBe(4);
    expect(pickBarJob([done, later], null, false)).toBe(6);
    expect(pickBarJob([skip, later], null, false)).toBe(6);
    expect(pickBarJob([skip], null, false)).toBe(7);
    expect(pickBarJob([], null, false)).toBeNull();
  });

  it('받는 중과 대기는 먼저 넣은 것부터다', () => {
    expect(pickBarJob([job(9, { status: 'running', createdAt: 9 }), job(8, { status: 'pausing', createdAt: 8 })], null, false)).toBe(8);
    expect(pickBarJob([job(9, { createdAt: 9 }), job(8, { createdAt: 8 })], null, false)).toBe(8);
  });

  it('더 급한 것이 생겨도 고른 작업을 바꾸지 않는다', () => {
    expect(pickBarJob([run, wait], 4, false)).toBe(4);
    expect(pickBarJob([run, fail], 2, false)).toBe(2);
  });

  it('고른 작업이 끝나거나 빠지면 다시 고른다', () => {
    expect(pickBarJob([wait, done], 5, false)).toBe(4);
    expect(pickBarJob([wait], 1, false)).toBe(4);
    expect(pickBarJob([done, later], 5, false)).toBe(6);
  });

  it('포인터나 초점이 안에 있으면 나갈 때까지 미룬다', () => {
    expect(pickBarJob([wait, done], 5, true)).toBe(5);
    expect(pickBarJob([wait], 1, true)).toBe(1);
    expect(pickBarJob([wait], null, true)).toBe(4);
    expect(pickBarJob([], 1, true)).toBeNull();
  });
});
