import { describe, expect, it } from 'vitest';
import type { ChatStateDto, JobDto, ProgressDto } from '../bindings';
import { applyEvent, emptyJobs, fromSnapshot } from './jobs.apply';

function progress(bytes: number): ProgressDto {
  return {
    phase: 'downloading',
    bytes,
    totalBytes: 1000,
    totalBytesEstimate: null,
    segmentsDone: null,
    segmentsTotal: null,
    mediaSecsDone: null,
    mediaSecsTotal: null,
    speedBps: 10,
    etaSecs: 5,
    resumedFrom: 0,
    refreshes: 0,
    liveRecordedSecs: null,
    liveGaps: null,
  };
}

function job(id: number, over: Partial<JobDto> = {}): JobDto {
  return {
    id,
    url: `https://chzzk.naver.com/video/${id}`,
    title: `영상 ${id}`,
    channelName: '채널',
    channelId: null,
    kind: 'video',
    playbackKind: 'progressive',
    qualityLabel: '1080p',
    audioOnly: false,
    output: `/v/${id}.mp4`,
    status: 'queued',
    progress: null,
    error: null,
    partialBytes: null,
    partialTotalBytes: null,
    finalBytes: null,
    missing: false,
    createdAt: 1,
    finishedAt: null,
    stoppedAt: null,
    range: null,
    liveEnd: null,
    chat: null,
    scheduledAt: null,
    ...over,
  };
}

function chat(over: Partial<ChatStateDto> = {}): ChatStateDto {
  return {
    phase: 'running',
    subtitle: 'ass',
    onExisting: 'skip',
    messages: 0,
    percent: null,
    error: null,
    subtitleFailed: false,
    partialBytes: null,
    ...over,
  };
}

describe('applyEvent', () => {
  it('added → progress → status(completed) → removed', () => {
    let s = emptyJobs();
    s = applyEvent(s, { type: 'added', job: job(1) });
    expect(s.jobs.get(1)?.status).toBe('queued');
    expect(s.progress.has(1)).toBe(false);

    s = applyEvent(s, { type: 'status', job: job(1, { status: 'running' }) });
    s = applyEvent(s, { type: 'progress', id: 1, progress: progress(10) });
    s = applyEvent(s, { type: 'progress', id: 1, progress: progress(20) });
    expect(s.progress.get(1)?.bytes).toBe(20);
    expect(s.jobs.get(1)?.status).toBe('running');

    s = applyEvent(s, { type: 'status', job: job(1, { status: 'completed', finalBytes: 1000 }) });
    expect(s.jobs.get(1)?.finalBytes).toBe(1000);
    // 레코드에 진행률이 없으면 지난 진행률을 남기지 않는다.
    expect(s.progress.has(1)).toBe(false);

    s = applyEvent(s, { type: 'removed', id: 1 });
    expect(s.jobs.size).toBe(0);
    expect(s.progress.size).toBe(0);
  });

  it('status 레코드의 progress를 진행률로 쓴다(일시정지 막대)', () => {
    let s = fromSnapshot([job(2, { status: 'running' })]);
    s = applyEvent(s, { type: 'status', job: job(2, { status: 'paused', progress: progress(400), partialBytes: 400 }) });
    expect(s.progress.get(2)?.bytes).toBe(400);
  });

  it('UI 개편 M8b: 재시작 뒤 스냅숏의 멈춘 행은 진행률이 없어도 받은 양·총량으로 퍼센트 바닥을 잡는다', () => {
    const s = fromSnapshot([job(3, { status: 'interrupted', progress: null, partialBytes: 250, partialTotalBytes: 1000 })]);
    expect(s.progress.has(3)).toBe(false);
    expect(s.percent.get(3)).toBe(25);
  });

  it('모르는 id의 progress·removed는 버리고 같은 객체를 돌려준다', () => {
    const s = fromSnapshot([job(1)]);
    expect(applyEvent(s, { type: 'progress', id: 9, progress: progress(1) })).toBe(s);
    expect(applyEvent(s, { type: 'removed', id: 9 })).toBe(s);
  });

  it('이전 상태를 고치지 않는다', () => {
    const s0 = fromSnapshot([job(1, { status: 'running', progress: progress(5) })]);
    const s1 = applyEvent(s0, { type: 'progress', id: 1, progress: progress(6) });
    expect(s0.progress.get(1)?.bytes).toBe(5);
    expect(s1.progress.get(1)?.bytes).toBe(6);
    const s2 = applyEvent(s1, { type: 'removed', id: 1 });
    expect(s1.jobs.has(1)).toBe(true);
    expect(s2.jobs.has(1)).toBe(false);
  });

  it('스냅샷은 전부 바꾸고 레코드의 진행률을 채운다', () => {
    const s = fromSnapshot([job(1, { status: 'running', progress: progress(3) }), job(2)]);
    expect([...s.jobs.keys()]).toEqual([1, 2]);
    expect(s.progress.get(1)?.bytes).toBe(3);
    expect(s.progress.has(2)).toBe(false);
  });

  it('퍼센트 바닥은 작업별로 올라가기만 한다(P-4)', () => {
    let s = fromSnapshot([job(1, { status: 'running' }), job(2, { status: 'running' })]);
    s = applyEvent(s, { type: 'progress', id: 1, progress: progress(500) });
    s = applyEvent(s, { type: 'progress', id: 2, progress: progress(100) });
    expect(s.percent.get(1)).toBe(50);
    expect(s.percent.get(2)).toBe(10);
    // 코어가 총량을 다시 추정해 값이 줄어도 바닥은 그대로, 다른 작업은 영향이 없다
    s = applyEvent(s, { type: 'progress', id: 1, progress: progress(300) });
    expect(s.percent.get(1)).toBe(50);
    expect(s.percent.get(2)).toBe(10);
    s = applyEvent(s, { type: 'progress', id: 1, progress: progress(700) });
    expect(s.percent.get(1)).toBe(70);
  });

  it('100%는 완료에서만(P-6): 받은 양이 총량과 같아도 99에서 멈춘다', () => {
    let s = fromSnapshot([job(1, { status: 'running' })]);
    s = applyEvent(s, { type: 'progress', id: 1, progress: { ...progress(1000), phase: 'finalizing' } });
    expect(s.percent.get(1)).toBe(99);
  });

  it('준비 중 진행률은 퍼센트를 만들지 않는다', () => {
    let s = fromSnapshot([job(1, { status: 'running' })]);
    s = applyEvent(s, { type: 'progress', id: 1, progress: { ...progress(0), phase: 'resolving' } });
    expect(s.percent.has(1)).toBe(false);
  });

  it('대기(처음부터 다시 받기·덮어쓰고 받기 포함)·완료·삭제가 바닥을 비운다', () => {
    let s = fromSnapshot([job(1, { status: 'running' }), job(2, { status: 'running' }), job(3, { status: 'running' })]);
    for (const id of [1, 2, 3]) s = applyEvent(s, { type: 'progress', id, progress: progress(800) });
    s = applyEvent(s, { type: 'status', job: job(1, { status: 'queued' }) });
    s = applyEvent(s, { type: 'status', job: job(2, { status: 'completed', finalBytes: 1000 }) });
    s = applyEvent(s, { type: 'removed', id: 3 });
    expect([...s.percent.keys()]).toEqual([]);
    // 다시 받기 시작하면 0부터 올라간다
    s = applyEvent(s, { type: 'status', job: job(1, { status: 'running' }) });
    s = applyEvent(s, { type: 'progress', id: 1, progress: progress(20) });
    expect(s.percent.get(1)).toBe(2);
  });

  it('상태 이벤트에 진행률이 없어도 바닥은 남는다(멈추는 중에 값이 되돌아가지 않는다)', () => {
    let s = fromSnapshot([job(1, { status: 'running' })]);
    s = applyEvent(s, { type: 'progress', id: 1, progress: progress(600) });
    s = applyEvent(s, { type: 'status', job: job(1, { status: 'pausing' }) });
    expect(s.percent.get(1)).toBe(60);
  });

  it('스냅샷의 진행률로 바닥을 채운다', () => {
    const s = fromSnapshot([job(1, { status: 'paused', progress: progress(250), partialBytes: 250 })]);
    expect(s.percent.get(1)).toBe(25);
  });
});

describe('applyEvent: chat(④-4)', () => {
  it('같은 id의 chat만 바꾸고 영상 상태·진행률·퍼센트는 그대로다', () => {
    let s = fromSnapshot([
      job(1, { status: 'completed', finalBytes: 10, chat: chat({ phase: 'waiting' }) }),
      job(2, { status: 'running', progress: progress(500) }),
    ]);
    const before = s;
    s = applyEvent(s, { type: 'chat', id: 1, chat: chat({ messages: 12, percent: 38 }) });
    expect(s.jobs.get(1)?.status).toBe('completed');
    expect(s.jobs.get(1)?.finalBytes).toBe(10);
    expect(s.jobs.get(1)?.chat).toEqual(chat({ messages: 12, percent: 38 }));
    expect(s.jobs.get(2)).toBe(before.jobs.get(2));
    expect(s.progress).toBe(before.progress);
    expect(s.percent).toBe(before.percent);
  });

  it('모르는 id와 지워진 뒤 늦게 온 chat은 버린다', () => {
    let s = fromSnapshot([job(1, { status: 'completed' })]);
    const same = applyEvent(s, { type: 'chat', id: 9, chat: chat() });
    expect(same).toBe(s);
    s = applyEvent(s, { type: 'removed', id: 1 });
    const late = applyEvent(s, { type: 'chat', id: 1, chat: chat() });
    expect(late).toBe(s);
    expect(late.jobs.has(1)).toBe(false);
  });

  it('재동기화 스냅샷에 실린 chat을 그대로 쓴다', () => {
    const s = fromSnapshot([job(1, { status: 'completed', chat: chat({ phase: 'paused', partialBytes: 7 }) })]);
    expect(s.jobs.get(1)?.chat?.phase).toBe('paused');
    expect(s.jobs.get(1)?.chat?.partialBytes).toBe(7);
  });
});
