/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ChannelLiveDto, JobDto, ProgressDto } from '../bindings';
import { err, job, liveProg, MY_CHANNEL_ID, OTHER_CHANNEL_ID } from '../../test/jobFixtures';
import { isFinishing, liveNowState, MAX_LIVE, missedRecording, type LiveNowState, type LiveStatusView } from './nowState';

const onAir: ChannelLiveDto = { liveId: 7, title: '방송', openDate: '2026-12-28 20:02:00', adult: false, thumbnail: null };
const own = { channelId: MY_CHANNEL_ID, own: true, sendsLogin: false };
const off: LiveStatusView = { live: null, checked: true, failed: false };
const on: LiveStatusView = { ...off, live: onAir };
const failed: LiveStatusView = { live: null, checked: true, failed: true };

type Entry = { job: JobDto; progress: ProgressDto | null };
const rec = (id: number, over: Partial<JobDto> = {}, progress: ProgressDto | null = null): Entry => ({
  job: job(id, { playbackKind: 'live', kind: 'live', channelId: MY_CHANNEL_ID, status: 'running', progress, ...over }),
  progress,
});
const running = (id: number, over: Partial<JobDto> = {}) => rec(id, { recordingStartedAt: 100, ...over }, liveProg());
const others = (n: number) => Array.from({ length: n }, (_, i) => running(90 + i, { channelId: OTHER_CHANNEL_ID }));
/** 끊긴 녹화를 마무리하는 실행: 녹화한 적이 있는데 이번 진행에는 녹화 길이가 없다 */
const finishing = (id: number, over: Partial<JobDto> = {}) => rec(id, { recordingStartedAt: 100, partialBytes: 10, ...over });

describe('liveNowState', () => {
  it.each<[LiveNowState['kind'], LiveStatusView, Entry[], Partial<typeof own>]>([
    ['editor', off, [], { own: false }],
    ['net', off, [rec(1, {}, liveProg({ phase: 'waitingNetwork' }))], {}],
    ['starting', on, [rec(1)], {}],
    ['starting', on, [rec(1, {}, liveProg({ phase: 'resolving', liveRecordedSecs: null }))], {}],
    ['rec', on, [running(1)], {}],
    ['stopping', on, [rec(1, { status: 'pausing', recordingStartedAt: 1 }, liveProg())], {}],
    ['stopping', on, [rec(1, { recordingStartedAt: 1 }, liveProg({ phase: 'finalizing' }))], {}],
    ['wait', on, [...others(3), rec(1, { status: 'queued' })], {}],
    // 자리가 있으면 셸이 곧바로 시작한다: 앞의 녹화를 기다린다는 말을 잠깐이라도 보이지 않는다
    ['starting', on, [...others(2), rec(1, { status: 'queued' })], {}],
    ['checking', { live: null, checked: false, failed: false }, [], {}],
    ['error', failed, [], {}],
    ['off', off, [], {}],
    ['adult', { ...on, live: { ...onAir, adult: true } }, [], {}],
    ['full', on, others(3), {}],
    ['on', on, others(2), {}],
    ['on', { ...on, live: { ...onAir, adult: true } }, [], { sendsLogin: true }],
  ])('%s', (kind, status, jobs, over) => {
    expect(liveNowState(status, jobs, { ...own, ...over }).kind).toBe(kind);
  });

  it('녹화 중이면 조회가 실패했거나 방송 중이 아니라고 와도 녹화 중이다', () => {
    for (const s of [failed, off, { live: null, checked: false, failed: false }]) expect(liveNowState(s, [running(1)], own)).toMatchObject({ kind: 'rec', job: { id: 1 } });
  });

  it('맡은 채널이 가장 먼저이고, 성인 방송의 설정이 자리보다 먼저다', () => {
    expect(liveNowState(on, [running(1)], { ...own, own: false }).kind).toBe('editor');
    expect(liveNowState({ ...on, live: { ...onAir, adult: true } }, others(3), own).kind).toBe('adult');
  });

  it('다른 채널의 녹화는 자리에만 세고, 마무리하는 실행도 자리를 차지한다', () => {
    expect(liveNowState(on, others(1), own).kind).toBe('on');
    expect(liveNowState(on, [...others(2), finishing(1)], own)).toMatchObject({ kind: 'full', busy: 3 });
    // 대기 중인 녹화와 녹화가 아닌 작업은 자리가 아니다
    const idle = [rec(5, { status: 'queued', channelId: OTHER_CHANNEL_ID }), { job: job(6, { status: 'running' }), progress: null }];
    expect(liveNowState(on, [...others(2), ...idle], own).kind).toBe('on');
  });

  it('마무리하거나 마무리를 기다리는 옛 녹화는 이 줄에 나오지 않는다', () => {
    expect(liveNowState(on, [finishing(1)], own).kind).toBe('on');
    expect(liveNowState(on, [finishing(1, { status: 'queued' })], own).kind).toBe('on');
    expect(liveNowState(on, [finishing(1, { recordingStartedAt: null })], own).kind).toBe('on');
  });

  it('연결 대기에는 녹화 길이가 없어도 마무리로 보지 않는다', () => {
    const p = liveProg({ phase: 'waitingNetwork', liveRecordedSecs: null });
    expect(isFinishing(running(1).job, p)).toBe(false);
    expect(liveNowState(on, [rec(1, { recordingStartedAt: 3 }, p)], own).kind).toBe('net');
  });

  it('이 채널의 녹화가 여럿이면 녹화 중 → 마치는 중 → 대기, 같으면 나중에 넣은 것이다', () => {
    const q = rec(3, { status: 'queued' });
    const p = rec(2, { status: 'pausing', recordingStartedAt: 1 }, liveProg());
    expect(liveNowState(on, [q, p, running(1)], own)).toMatchObject({ kind: 'rec', job: { id: 1 } });
    expect(liveNowState(on, [q, p], own).kind).toBe('stopping');
    expect(liveNowState(on, [running(1), running(4)], own)).toMatchObject({ job: { id: 4 } });
  });

  it('작업의 채널을 모르면 주소의 채널로 안다', () => {
    const e = running(1, { channelId: null, content: { kind: 'live', channelId: MY_CHANNEL_ID } });
    expect(liveNowState(off, [e], own).kind).toBe('rec');
  });
});

describe('missedRecording', () => {
  const missed = (id: number, over: Partial<JobDto> = {}) => rec(id, { status: 'failed', error: err('notLive'), ...over }).job;
  it('녹화를 시작하지 못하고 방송이 끝난 작업이 있으면 참이다', () => {
    expect(missedRecording([missed(1)], MY_CHANNEL_ID)).toBe(true);
  });
  it.each([
    ['다른 채널', missed(1, { channelId: OTHER_CHANNEL_ID })],
    ['다른 오류', missed(1, { error: err('network') })],
    ['녹화한 부분이 있음', missed(1, { partialBytes: 5 })],
    ['녹화를 시작했음', missed(1, { recordingStartedAt: 5 })],
    ['녹화가 아님', { ...missed(1), playbackKind: 'progressive' as const }],
  ])('%s: 거짓', (_, j) => expect(missedRecording([j], MY_CHANNEL_ID)).toBe(false));
  it('그 뒤에 이 채널의 녹화를 새로 시작했으면 거짓이다', () => {
    expect(missedRecording([missed(1), running(2).job], MY_CHANNEL_ID)).toBe(false);
    expect(missedRecording([running(1).job, missed(2)], MY_CHANNEL_ID)).toBe(true);
  });
});

it('MAX_LIVE가 셸의 값과 같다', () => {
  const rust = readFileSync(fileURLToPath(new globalThis.URL('../../../../crates/shell/src/manager.rs', import.meta.url).href), 'utf8');
  expect(Number(/^pub const MAX_LIVE: usize = (\d+);/m.exec(rust)?.[1])).toBe(MAX_LIVE);
});
