// 진단 본문 입력 모으기(DC-F3.1·F3.3 R13): 스토어 값만 읽고 command를 부르지 않는다.
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aboutReportInput } from './aboutInput';
import { buildAboutReport } from './report';
import { engine } from './stores/engine.svelte';
import { fromSnapshot, emptyJobs } from './stores/jobs.apply';
import { jobs } from './stores/jobs.svelte';
import { power } from './stores/power.svelte';
import { update } from './stores/update.svelte';
import { job } from '../test/jobFixtures';

const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
  mockIPC((cmd) => {
    calls.push(cmd);
    return null;
  });
});

afterEach(() => {
  clearMocks();
  engine.missing = null;
  power.keepingAwake = false;
  jobs.ready = false;
  jobs.state = emptyJobs();
  update.check = 'idle';
  update.available = null;
});

describe('aboutReportInput', () => {
  it('스토어가 비어 있으면 모르는 값(null)으로 모은다', () => {
    const input = aboutReportInput();
    expect(input.engineMissing).toBeNull();
    expect(input.jobs).toBeNull();
    expect(input.keepAwakeHeld).toBe(false);
  });

  it('엔진·잠자기 방지·작업·업데이트 스토어 값을 그대로 모으고 command를 부르지 않는다', () => {
    engine.missing = ['inert'];
    power.keepingAwake = true;
    jobs.state = fromSnapshot([job(1, { status: 'running' }), job(2, { status: 'failed' })]);
    jobs.ready = true;
    update.check = 'upToDate';
    const text = buildAboutReport(aboutReportInput());
    expect(text).toContain('engine: inert');
    expect(text).toContain('acquired yes');
    expect(text).toContain('jobs: running 1, failed 1');
    expect(text).toContain('update: upToDate');
    expect(calls).toEqual([]);
  });

  it('시작 때 자동 확인이 채운 새 버전(check는 idle)을 본문에 싣는다', () => {
    update.available = { version: '0.2.0', current: '0.1.0', notes: null, pubDate: null };
    expect(update.check).toBe('idle');
    expect(buildAboutReport(aboutReportInput())).toContain('update: available 0.2.0');
  });
});
