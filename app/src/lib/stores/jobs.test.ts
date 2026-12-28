import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipGraphemes } from '../format/display';
import type { JobDto, JobEvent } from '../bindings';
import { err, job, liveProg, prog, signedInAs } from '../../test/jobFixtures';
import { errorCopy } from '../copy/errors';
import { t } from '../copy/ko';
import { formatFileSize, formatProgressSize } from '../format/bytes';
import { jobSpeech, statusParts } from '../jobs';
import { RECOVERY_NOTICE_MS, RECOVERY_SILENT_MS } from '../timing';

class FakeChannel {
  onmessage: (e: JobEvent) => void = () => {};
}

vi.mock('../api', () => ({
  Channel: FakeChannel,
  subscribeJobs: vi.fn(),
  resumeJob: vi.fn(),
  removeJob: vi.fn(),
  pauseJob: vi.fn(),
  stopJob: vi.fn(),
  startScheduledNow: vi.fn(),
  openOutput: vi.fn(),
  revealOutput: vi.fn(),
  clearFinished: vi.fn(),
  resolve: vi.fn(),
}));

const api = await import('../api');
const { JobsStore, HIGHLIGHT_MS } = await import('./jobs.svelte');
const { toasts } = await import('./toast.svelte');
const { auth } = await import('./auth.svelte');
const { announcer } = await import('./announce.svelte');
const { ui } = await import('./ui.svelte');
const { setInputModality } = await import('../inputModality');
const { TOAST_MS } = await import('../timing');

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

/** 구독을 시작하고, 넘겨받은 Channel과 스냅샷을 돌려줄 함수를 준다 */
function begin(store: InstanceType<typeof JobsStore>) {
  const snap = deferred<JobDto[]>();
  let channel!: FakeChannel;
  vi.mocked(api.subscribeJobs).mockImplementationOnce((c) => {
    channel = c as unknown as FakeChannel;
    return snap.promise;
  });
  const started = store.start();
  return { send: (e: JobEvent) => channel.onmessage(e), snapshot: snap.resolve, started };
}

describe('실패한 때의 쿠키 사용 기록', () => {
  it('실패 이벤트가 올 때 사용 여부를 적고, 상태가 바뀌거나 지우면 잊는다', async () => {
    const { settings } = await import('./settings.svelte');
    settings.dto = { useNaverCookies: true, naverCookiesSaved: true } as never;
    const store = new JobsStore();
    const b = begin(store);
    b.snapshot([job(1, { status: 'running' })]);
    await b.started;
    b.send({ type: 'status', job: job(1, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) }) });
    expect(store.cookiesAtFailure.get(1)).toBe(true);
    // 설정이 바뀌어도 이미 적은 값은 그대로(같은 실패의 다른 이벤트)
    settings.dto = { useNaverCookies: false, naverCookiesSaved: true } as never;
    b.send({ type: 'status', job: job(1, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) }) });
    expect(store.cookiesAtFailure.get(1)).toBe(true);
    // 다시 받다 실패하면 새로 적는다
    b.send({ type: 'status', job: job(1, { status: 'queued' }) });
    expect(store.cookiesAtFailure.has(1)).toBe(false);
    b.send({ type: 'status', job: job(1, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) }) });
    expect(store.cookiesAtFailure.get(1)).toBe(false);
    b.send({ type: 'removed', id: 1 });
    expect(store.cookiesAtFailure.has(1)).toBe(false);
    settings.dto = null;
  });
});

describe('실패 기록은 그 실행을 시작한 때의 쿠키 사용 여부', () => {
  it('꺼진 채 시작한 작업이 도는 동안 켜도 실패는 "안 보냈다"로 적고 다시 시도 길을 보인다', async () => {
    const { settings } = await import('./settings.svelte');
    const { jobButtons } = await import('../jobs');
    settings.dto = { useNaverCookies: false, naverCookiesSaved: true } as never;
    const store = new JobsStore();
    const b = begin(store);
    b.snapshot([job(1, { status: 'queued' })]);
    await b.started;
    // 셸이 queued → running에서 클라이언트를 잡는다(쿠키 없음)
    b.send({ type: 'status', job: job(1, { status: 'running' }) });
    settings.dto = { useNaverCookies: true, naverCookiesSaved: true } as never;
    const failed = job(1, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) });
    b.send({ type: 'status', job: failed });
    expect(store.cookiesAtFailure.get(1)).toBe(false);
    const btn = jobButtons(failed, null, settings.cookiesEnabled, null, settings.naverCookiesSaved, store.cookiesAtFailure.get(1));
    expect(btn.primary).toEqual(['reresolve']); // 작업 자리의 다시 시도 길(막 켠 갈래)
    expect(btn.primary).not.toContain('reenterCookies');
    settings.dto = null;
  });

  it('다시 시작한 실행은 그때의 값을 새로 적고, 구독 전에 이미 돌던 작업은 스냅샷 때의 값을 쓴다', async () => {
    const { settings } = await import('./settings.svelte');
    settings.dto = { useNaverCookies: true, naverCookiesSaved: true } as never;
    const store = new JobsStore();
    const b = begin(store);
    b.snapshot([job(1, { status: 'running' }), job(2, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) })]);
    await b.started;
    settings.dto = { useNaverCookies: false, naverCookiesSaved: true } as never;
    b.send({ type: 'status', job: job(1, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) }) });
    expect(store.cookiesAtFailure.get(1)).toBe(true);
    // 꺼진 채 다시 시작 → 그 사이 켬 → 실패: 이번 실행은 안 보냈다
    b.send({ type: 'status', job: job(2, { status: 'running' }) });
    settings.dto = { useNaverCookies: true, naverCookiesSaved: true } as never;
    b.send({ type: 'status', job: job(2, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) }) });
    expect(store.cookiesAtFailure.get(2)).toBe(false);
    settings.dto = null;
  });
});

beforeEach(() => {
  // 앞 테스트가 남긴 되돌리기 토스트가 닫히며 remove_job을 부르므로 목을 비우기 전에 먼저 치운다
  toasts.clear();
  vi.mocked(api.subscribeJobs).mockReset();
  vi.mocked(api.resumeJob).mockReset().mockResolvedValue();
  vi.mocked(api.removeJob).mockReset().mockResolvedValue();
  vi.mocked(api.openOutput).mockReset().mockResolvedValue();
  vi.mocked(api.revealOutput).mockReset().mockResolvedValue();
  ui.view = 'settings';
  ui.windowFocused = true;
  setInputModality('pointer');
});

afterEach(() => {
  auth.status = null;
  ui.view = 'home';
  vi.useRealTimers();
});

describe('JobsStore 구독', () => {
  it('스냅샷보다 먼저 온 이벤트는 모았다가 스냅샷 뒤에 순서대로 반영한다', async () => {
    const s = new JobsStore();
    const b = begin(s);
    b.send({ type: 'status', job: job(1, { status: 'running' }) });
    b.send({ type: 'progress', id: 1, progress: prog({ bytes: 7 }) });
    b.send({ type: 'added', job: job(2) });
    expect(s.ready).toBe(false);
    expect(s.state.jobs.size).toBe(0);
    b.snapshot([job(1)]);
    await b.started;
    expect(s.ready).toBe(true);
    expect(s.state.jobs.get(1)?.status).toBe('running');
    expect(s.state.progress.get(1)?.bytes).toBe(7);
    expect([...s.state.jobs.keys()]).toEqual([1, 2]);
  });

  it('다시 구독하면 앞 Channel의 늦은 메시지와 늦은 스냅샷은 버린다', async () => {
    const s = new JobsStore();
    const first = begin(s);
    const second = begin(s);
    second.snapshot([job(5, { status: 'paused' })]);
    await second.started;
    first.send({ type: 'added', job: job(9) });
    first.snapshot([job(1)]);
    await first.started;
    expect([...s.state.jobs.keys()]).toEqual([5]);
    second.send({ type: 'added', job: job(6) });
    expect([...s.state.jobs.keys()]).toEqual([5, 6]);
  });

  it('T63.2(DC-63 ①): 완료로 바뀌는 status 이벤트는 토스트도 낭독도 하지 않는다(갈래는 셸이 묶음 창 끝에 정해 completion-batch로 보낸다)', async () => {
    const say = vi.spyOn(announcer, 'say');
    ui.view = 'settings';
    ui.windowFocused = true;
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot([job(1, { status: 'completed' }), job(2, { status: 'running' })]);
    await b.started;
    say.mockClear();
    b.send({ type: 'added', job: job(3, { status: 'completed' }) });
    b.send({ type: 'status', job: job(2, { status: 'completed', title: '금요 방송' }) });
    expect(toasts.items).toHaveLength(0);
    expect(say).not.toHaveBeenCalled();
    say.mockRestore();
  });

  describe('완료 알림(completion-batch, DC-63 ①④): 셸이 포커스를 보고 보낸 묶음을 지금 화면으로 나눈다', () => {
    const one = (title: string) => ({ count: 1, title });

    it('T63.1: 설정 화면 → 토스트 하나(제목)', () => {
      ui.view = 'settings';
      new JobsStore().notifyCompleted(one('금요 방송'));
      expect(toasts.items.map((i) => i.message)).toEqual([t('toast.completed', { title: '금요 방송' })]);
    });

    it('T63.1: 묶음 둘 이상 → 토스트 하나(toast.completedMany, C-63-1)', () => {
      ui.view = 'settings';
      new JobsStore().notifyCompleted({ count: 3, title: '첫 영상' });
      expect(toasts.items.map((i) => i.message)).toEqual([t('toast.completedMany', { n: 3 })]);
    });

    it('M9 리뷰 D6: 긴 제목은 40자소로 잘라 본문이 60자소를 넘지 않는다(DC-62, toast.removed와 같은 방식)', () => {
      ui.view = 'settings';
      const long = '가'.repeat(70);
      new JobsStore().notifyCompleted(one(long));
      const msg = toasts.items[0]?.message ?? '';
      expect(msg).toBe(t('toast.completed', { title: clipGraphemes(long, 40) }));
      expect(msg).not.toContain('가'.repeat(41));
      expect([...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(msg)].length).toBeLessThanOrEqual(60);
    });

    it('T63.1: 다운로드 목록이 열려 있으면 → 토스트 없이 라이브 영역이 한 줄 읽는다(하나면 a11y.jobStatus, 여럿이면 묶음 글)', () => {
      ui.view = 'home';
      const say = vi.spyOn(announcer, 'say');
      const s = new JobsStore();
      s.panelOpen = true;
      s.notifyCompleted(one('금요 방송'));
      s.notifyCompleted({ count: 2, title: '금요 방송' });
      expect(toasts.items).toHaveLength(0);
      expect(say.mock.calls.map((c) => c[0])).toEqual([
        t('a11y.jobStatus', { title: '금요 방송', status: t('job.status.completed') }),
        t('toast.completedMany', { n: 2 }),
      ]);
      say.mockRestore();
    });

    it('홈이어도 다운로드 목록이 닫혀 있으면 토스트로 알리고, 목록을 닫은 사이 끝난 것을 기억한다(ADR-0812)', async () => {
      ui.view = 'home';
      const s = new JobsStore();
      const b = begin(s);
      b.snapshot([job(1, { status: 'running' })]);
      await b.started;
      expect(s.unseenDone).toBe(false);
      b.send({ type: 'status', job: job(1, { status: 'completed' }) });
      expect(s.unseenDone).toBe(true);
      s.notifyCompleted(one('금요 방송'));
      expect(toasts.items.map((i) => i.message)).toEqual([t('toast.completed', { title: '금요 방송' })]);
    });

    // AC-F4-04(DC-F4.3): OS 알림 두 스위치는 앱 안 완료 토스트에 닿지 않는다
    it('알림 두 설정 끔 + 홈 밖 → 완료 토스트 1', async () => {
      const { settings } = await import('./settings.svelte');
      const before = settings.dto;
      settings.dto = { ...(before ?? {}), notifyCompleted: false, notifyProblems: false } as never;
      ui.view = 'settings';
      try {
        new JobsStore().notifyCompleted(one('금요 방송'));
        expect(toasts.items.map((i) => i.message)).toEqual([t('toast.completed', { title: '금요 방송' })]);
      } finally {
        settings.dto = before;
      }
    });

    it('count 0은 무시한다', () => {
      ui.view = 'settings';
      new JobsStore().notifyCompleted({ count: 0, title: '' });
      expect(toasts.items).toHaveLength(0);
    });
  });

  it('added만 1초 강조한다', async () => {
    vi.useFakeTimers();
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot([job(1)]);
    await b.started;
    b.send({ type: 'added', job: job(2) });
    b.send({ type: 'status', job: job(1, { status: 'running' }) });
    expect([...s.highlight]).toEqual([2]);
    vi.advanceTimersByTime(HIGHLIGHT_MS);
    expect(s.highlight.size).toBe(0);
  });

  it('대기 순서를 따라간다', async () => {
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot([job(1), job(2), job(3, { status: 'paused' })]);
    await b.started;
    expect(s.queueOrder).toEqual([1, 2]);
    b.send({ type: 'status', job: job(3) });
    b.send({ type: 'status', job: job(1, { status: 'running' }) });
    expect(s.queueOrder).toEqual([2, 3]);
  });
});

describe('JobsStore 동작', () => {
  async function loaded(list: JobDto[]) {
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot(list);
    await b.started;
    return { s, send: b.send };
  }

  it('모두 이어받기: 중단된 작업을 id 순으로, 하나가 거부돼도 나머지는 계속한다', async () => {
    const { s } = await loaded([
      job(4, { status: 'interrupted' }),
      job(2, { status: 'interrupted' }),
      job(3, { status: 'paused' }),
      job(1, { status: 'interrupted' }),
    ]);
    expect(s.interruptedCount).toBe(3);
    expect(s.showInterruptedBanner).toBe(true);
    vi.mocked(api.resumeJob).mockImplementation(async (id) => {
      if (id === 2) throw err('duplicateOutput', { payload: { type: 'duplicateOutput', jobId: 9 } });
    });
    await s.resumeAllInterrupted();
    expect(vi.mocked(api.resumeJob).mock.calls).toEqual([
      [1, false],
      [2, false],
      [4, false],
    ]);
    expect(toasts.items.map((t) => t.message)).toEqual([
      errorCopy(err('duplicateOutput', { payload: { type: 'duplicateOutput', jobId: 9 } }), { place: 'other' }).title,
    ]);
  });

  it('로그인 화면 안내 수(interruptedCount)는 B1처럼 끊긴 녹화를 세지 않는다(M20 리뷰 D3)', async () => {
    const live = (id: number) => job(id, { status: 'interrupted', kind: 'live', playbackKind: 'live', partialBytes: id === 2 ? 1000 : null });
    const { s } = await loaded([job(1, { status: 'interrupted' }), live(2), live(3)]);
    expect(s.interruptedCount).toBe(1);
    expect(s.interruptedCount).toBe(s.resumableCount);
  });

  it('다른 채널 작업은 B1이 세지 않고 모두 이어받기도 건너뛴다', async () => {
    const A1 = '000000000000000000000000000000a1';
    const C3 = '000000000000000000000000000000c3';
    auth.status = signedInAs(A1);
    const { s, send } = await loaded([
      job(1, { status: 'interrupted', channelId: A1 }),
      job(2, { status: 'interrupted', channelId: C3 }),
    ]);
    expect(s.interruptedCount).toBe(2);
    expect(s.resumableCount).toBe(1);
    await s.resumeAllInterrupted();
    expect(vi.mocked(api.resumeJob).mock.calls).toEqual([[1, false]]);
    // 이어받을 작업이 사라지고 다른 채널만 남으면 배너가 없다
    send({ type: 'status', job: job(1, { status: 'running', channelId: A1 }) });
    expect(s.showInterruptedBanner).toBe(false);
  });

  it('채널 모르는 옛 작업은 B1이 세고, 셸이 남의 영상으로 거부해 채널을 고치면 빠진다', async () => {
    const A1 = '000000000000000000000000000000a1';
    const C3 = '000000000000000000000000000000c3';
    auth.status = signedInAs(A1);
    const { s, send } = await loaded([
      job(1, { status: 'interrupted', channelId: null }),
      job(2, { status: 'interrupted', channelId: A1 }),
    ]);
    expect(s.resumableCount).toBe(2);
    vi.mocked(api.resumeJob).mockImplementation(async (id) => {
      if (id === 1) {
        // 셸은 거부하면서 기록을 실제 채널로 고쳐 상태 이벤트를 보낸다(worker.md 86)
        send({ type: 'status', job: job(1, { status: 'interrupted', channelId: C3 }) });
        throw err('notOwnContent');
      }
    });
    await s.resumeAllInterrupted();
    expect(vi.mocked(api.resumeJob).mock.calls).toEqual([
      [1, false],
      [2, false],
    ]);
    expect(s.resumableIds).toEqual([2]);
  });

  it('배너는 중단된 작업이 없거나 닫으면 숨는다', async () => {
    const { s, send } = await loaded([job(1, { status: 'interrupted' })]);
    expect(s.showInterruptedBanner).toBe(true);
    send({ type: 'status', job: job(1) });
    expect(s.showInterruptedBanner).toBe(false);
    send({ type: 'status', job: job(1, { status: 'interrupted' }) });
    s.dismissBanner();
    expect(s.showInterruptedBanner).toBe(false);
  });

  it('취소: .part가 없으면 바로 지우고, 1바이트라도 있으면 D2를 거친다', async () => {
    const { s } = await loaded([
      job(1, { status: 'paused' }),
      job(2, { status: 'paused', partialBytes: 1 }),
      job(3, { status: 'queued' }),
    ]);
    await s.act(1, 'cancel');
    expect(api.removeJob).toHaveBeenCalledWith(1);
    await s.act(3, 'cancel');
    expect(api.removeJob).toHaveBeenLastCalledWith(3);
    expect(toasts.items).toHaveLength(0);
    await s.act(2, 'cancel');
    expect(api.removeJob).toHaveBeenCalledTimes(2);
    // 멈춘 작업의 D2 안전 쪽 라벨은 [그대로 두기](running=false)
    expect(s.confirm).toMatchObject({ id: 2, bytes: 1, running: false });
    expect(s.confirmSize).toBe(formatFileSize(1, 1000));
    s.cancelConfirm();
    expect(s.confirm).toBeNull();
    expect(api.removeJob).toHaveBeenCalledTimes(2);
    await s.act(2, 'remove');
    await s.confirmRemove();
    expect(api.removeJob).toHaveBeenLastCalledWith(2);
  });

  it('받는 중 VOD의 D2 본문 크기는 연 순간 목록 행의 받은 양 글자와 같다(DC-68 (1), 검증 v1 copy-3: 행 2.3GB ↔ 본문 2.30GB)', async () => {
    const p = prog({ bytes: 2_300_000_000, totalBytes: 4_000_000_000 });
    const { s, send } = await loaded([job(1, { title: '받는 중인 영상', status: 'running', progress: p })]);
    await s.act(1, 'cancel');
    expect(s.confirm).toMatchObject({ id: 1, running: true });
    // 행 상태 줄 첫 조각 "2.3GB / 4.0GB · …"의 받은 양과 같은 글자, 유효숫자 3자리(2.30GB)가 아니다
    const row = statusParts(job(1, { status: 'running' }), p, { base: 1000 })[0];
    expect(row).toContain(` ${s.confirmSize} / `);
    expect(s.confirmSize).toBe(formatProgressSize(2_300_000_000, 4_000_000_000, 1000).received);
    expect(s.confirmSize).not.toBe(formatFileSize(2_300_000_000, 1000));
    // 본문은 스냅숏: 연 뒤 행 값이 바뀌어도 그대로다
    const opened = s.confirmSize;
    send({ type: 'progress', id: 1, progress: prog({ bytes: 3_100_000_000, totalBytes: 4_000_000_000 }) });
    expect(s.confirmSize).toBe(opened);
  });

  it('받는 중 생방송 녹화의 D2 본문 크기는 행과 같은 formatFileSize다(DC-68 (1))', async () => {
    const { s } = await loaded([job(1, { title: '오늘 방송', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() })]);
    await s.act(1, 'cancel');
    expect(s.confirm).toMatchObject({ id: 1, live: true });
    expect(s.confirmSize).toBe(formatFileSize(3_650_722_201, 1000));
  });

  it('녹화 마치기: 받은 것이 있으면 D8을 열고 확인 뒤에만 stop_job을 부른다', async () => {
    const { s } = await loaded([
      job(1, { title: '오늘 방송', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() }),
    ]);
    await s.act(1, 'stop');
    expect(api.stopJob).not.toHaveBeenCalled();
    expect(s.stopConfirm).toMatchObject({ id: 1, title: '오늘 방송', bytes: 3_650_722_201 });
    expect(s.stopConfirmSize).toBe(formatFileSize(3_650_722_201, 1000));
    s.cancelStopConfirm();
    expect(s.stopConfirm).toBeNull();
    expect(api.stopJob).not.toHaveBeenCalled();
    await s.act(1, 'stop');
    await s.confirmStop();
    expect(api.stopJob).toHaveBeenCalledTimes(1);
    expect(api.stopJob).toHaveBeenCalledWith(1);
    expect(s.stopConfirm).toBeNull();
  });

  it('녹화 마치기 D8은 그 녹화가 받는 중이 아니게 되거나 사라지면 닫힌다', async () => {
    const live = (over: Partial<JobDto> = {}) =>
      job(1, { title: '오늘 방송', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg(), ...over });
    const { s, send } = await loaded([live(), job(2, { status: 'running' })]);
    await s.act(1, 'stop');
    // 다른 작업의 변화와 같은 작업의 마치는 중(pausing)은 닫지 않는다
    send({ type: 'status', job: job(2, { status: 'completed' }) });
    send({ type: 'status', job: live({ status: 'pausing' }) });
    expect(s.stopConfirm).toMatchObject({ id: 1 });
    // 방송이 스스로 끝나 완료되면 닫는다
    send({ type: 'status', job: live({ status: 'completed', progress: null }) });
    expect(s.stopConfirm).toBeNull();
    // 사라져도 닫는다
    send({ type: 'status', job: live() });
    await s.act(1, 'stop');
    expect(s.stopConfirm).not.toBeNull();
    send({ type: 'removed', id: 1 });
    expect(s.stopConfirm).toBeNull();
    expect(api.stopJob).not.toHaveBeenCalled();
  });

  it('D2는 그 작업이 완료·사라짐으로 더는 확인할 길이 아니게 되면 닫힌다(검증 v5 ux-1, D8과 같은 방식)', async () => {
    const running = (over: Partial<JobDto> = {}) =>
      job(1, { title: '받는 중인 영상', status: 'running', partialBytes: 5, progress: prog({ bytes: 5 }), ...over });
    const { s, send } = await loaded([running(), job(2, { status: 'running' })]);
    await s.act(1, 'cancel');
    expect(s.confirm).toMatchObject({ id: 1 });
    // 다른 작업의 변화와 같은 작업의 받은 부분이 남은 일시정지는 닫지 않는다(여전히 D2 길)
    send({ type: 'status', job: job(2, { status: 'completed' }) });
    send({ type: 'status', job: running({ status: 'paused' }) });
    expect(s.confirm).toMatchObject({ id: 1 });
    // 받기가 끝나 완료되면 닫는다
    send({ type: 'status', job: running({ status: 'completed', partialBytes: null, progress: null }) });
    expect(s.confirm).toBeNull();
    // 사라져도 닫는다
    send({ type: 'status', job: running() });
    await s.act(1, 'cancel');
    expect(s.confirm).not.toBeNull();
    send({ type: 'removed', id: 1 });
    expect(s.confirm).toBeNull();
    expect(api.removeJob).not.toHaveBeenCalled();
  });

  it('D2 확인을 누른 순간 이미 완료된 작업은 D2 길이 아니라 그 길(숨기고 되돌리기 토스트)을 따른다(검증 v5 ux-1)', async () => {
    const { s } = await loaded([job(1, { title: '끝난 영상', status: 'completed' })]);
    // 이벤트로 닫히기 전에 누른 경우(열린 D2 상태를 직접 둔다)
    s.confirm = { id: 1, title: '끝난 영상', bytes: 5, running: true, live: false, size: '5B' };
    await s.confirmRemove();
    expect(s.confirm).toBeNull();
    expect(api.removeJob).not.toHaveBeenCalled();
    expect(s.order).toEqual([]);
    expect(toasts.items.map((i) => i.message)).toEqual([t('toast.removed', { title: '끝난 영상' })]);
    // 사라진 작업이면 아무것도 하지 않는다
    s.confirm = { id: 9, title: '없는 영상', bytes: 5, running: false, live: false, size: '5B' };
    await s.confirmRemove();
    expect(api.removeJob).not.toHaveBeenCalled();
  });

  it('녹화 마치기: 받은 것이 없으면 묻지 않고 바로 마친다', async () => {
    const { s } = await loaded([
      job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg({ bytes: 0 }) }),
    ]);
    await s.act(1, 'stop');
    expect(api.stopJob).toHaveBeenCalledWith(1);
    expect(s.stopConfirm).toBeNull();
  });

  it('받는 중인 작업의 D2는 running=true라 안전 쪽이 [계속 받기]다', async () => {
    const { s } = await loaded([job(1, { status: 'running', partialBytes: 5, progress: prog({ bytes: 5 }) })]);
    await s.act(1, 'cancel');
    expect(s.confirm).toMatchObject({ id: 1, running: true });
  });

  it('고를 수 있는 것: 받은 .part가 남은 건너뜀·실패는 확인을 거쳐야 하므로 뺀다', async () => {
    const { s } = await loaded([job(1, { status: 'skipped', partialBytes: 7 })]);
    expect(s.selectable).toEqual([]);
    const { s: s2 } = await loaded([job(1, { status: 'skipped' })]);
    expect(s2.selectable).toEqual([1]);
  });

  it('덮어쓰고 받기는 D7을 거쳐야 resume이 간다(저장된 파일 이름으로 묻는다)', async () => {
    const { s } = await loaded([job(2, { status: 'skipped', output: 'C:\\영상\\a b.mp4' })]);
    await s.request(2, 'overwrite');
    expect(s.overwrite).toEqual({ id: 2, name: 'a b.mp4' });
    expect(api.resumeJob).not.toHaveBeenCalled();
    s.cancelOverwrite();
    expect(s.overwrite).toBeNull();
    expect(api.resumeJob).not.toHaveBeenCalled();
    await s.request(2, 'overwrite');
    await s.confirmOverwrite();
    expect(api.resumeJob).toHaveBeenCalledWith(2, false);
    expect(s.overwrite).toBeNull();
  });

  it('처음부터 다시 받기는 restart, 덮어쓰고 받기는 resume', async () => {
    const { s } = await loaded([job(1, { status: 'failed', partialBytes: 5, error: err('network') }), job(2, { status: 'skipped' })]);
    await s.act(1, 'restartFresh');
    await s.act(2, 'overwrite');
    expect(vi.mocked(api.resumeJob).mock.calls).toEqual([
      [1, true],
      [2, false],
    ]);
  });

  it('동작이 실패하면 오류 문구를 토스트로', async () => {
    const { s } = await loaded([job(1, { status: 'paused' })]);
    vi.mocked(api.resumeJob).mockRejectedValueOnce(err('jobNotFound', { message: 'job 1' }));
    await s.act(1, 'resume');
    // 토스트에는 제목만 보이고 원문('job 1')은 없다
    expect(toasts.items.map((t) => [t.message, t.kind])).toEqual([
      [errorCopy(err('jobNotFound', { message: 'job 1' }), { place: 'other' }).title, 'danger'],
    ]);
  });

  it('[파일 열기]에서 파일이 없으면 §9 문구 그대로, [폴더 열기]는 그 작업의 폴더를 연다', async () => {
    const { s } = await loaded([job(4, { status: 'completed' })]);
    vi.mocked(api.openOutput).mockRejectedValueOnce(err('fileMissing', { payload: { type: 'path', path: '/v/4.mp4' } }));
    vi.mocked(api.revealOutput).mockResolvedValueOnce();
    await s.act(4, 'openFile');
    expect(toasts.items).toHaveLength(1);
    const [toast] = toasts.items;
    expect(toast.message).toBe(errorCopy(err('fileMissing'), { place: 'other' }).title);
    expect(toast.kind).toBe('danger');
    expect(toast.action?.label).toBe(t('platform.other.reveal'));
    toast.action!.run();
    expect(api.revealOutput).toHaveBeenCalledWith(4);
  });

  it('작업 id 없이 난 오류 토스트에는 동작 버튼이 없다', async () => {
    const { s } = await loaded([job(1, { status: 'paused' })]);
    vi.mocked(api.resumeJob).mockRejectedValueOnce(err('fileMissing'));
    await s.act(1, 'resume');
    expect(toasts.items[0].action).toBeUndefined();
  });
});

describe('지연 삭제(patterns.md §4): 되돌리기 토스트가 사는 동안은 숨기기만 한다', () => {
  async function loaded(list: JobDto[]) {
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot(list);
    await b.started;
    return { s, send: b.send };
  }
  const ids = (s: InstanceType<typeof JobsStore>) => s.order;

  it('지우기: 즉시 숨고 토스트가 뜨며, 아직 remove_job은 가지 않는다', async () => {
    const { s } = await loaded([job(1, { status: 'completed' }), job(2, { status: 'completed' })]);
    await s.act(1, 'remove');
    expect(ids(s)).toEqual([2]);
    expect(api.removeJob).not.toHaveBeenCalled();
    expect(toasts.items.map((i) => [i.message, i.action?.label])).toEqual([[t('toast.removed', { title: '영상 1' }), t('action.undo')]]);
  });

  it('T62.2: 항목 하나 지우기 토스트는 맨 앞 대상 자리에 그 제목, 40자소 넘는 제목은 자른다', async () => {
    const long = '가'.repeat(45);
    const { s } = await loaded([job(1, { status: 'completed', title: long })]);
    await s.act(1, 'remove');
    const msg = toasts.items[0].message;
    expect(msg.startsWith(`‘${'가'.repeat(39)}…’`)).toBe(true);
    expect(msg).toBe(t('toast.removed', { title: `${'가'.repeat(39)}…` }));
  });

  it('[되돌리기]: 항목이 돌아오고 remove_job은 부르지 않는다', async () => {
    const { s } = await loaded([job(1, { status: 'completed' })]);
    await s.act(1, 'remove');
    toasts.runAction(toasts.items[0].id);
    expect(ids(s)).toEqual([1]);
    expect(toasts.items).toHaveLength(0);
    expect(api.removeJob).not.toHaveBeenCalled();
  });

  it.each(['dismiss', 'timeout'] as const)('토스트가 %s로 닫히면 remove_job', async (reason) => {
    const { s } = await loaded([job(1, { status: 'skipped' })]);
    await s.act(1, 'remove');
    toasts.dismiss(toasts.items[0].id, reason);
    expect(api.removeJob).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('되돌리기 토스트는 입력 방식과 상관없이 닫을 때까지 남는다: 시간이 지나도 확정하지 않는다(DC-61)', async () => {
    vi.useFakeTimers();
    const { s } = await loaded([job(1, { status: 'completed' })]);
    await s.act(1, 'remove');
    expect(toasts.current).toMatchObject({ sticky: true, undo: true });
    vi.advanceTimersByTime(TOAST_MS * 10);
    expect(api.removeJob).not.toHaveBeenCalled();
    toasts.dismiss(toasts.current!.id);
    expect(api.removeJob).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('T61.5: 되돌리기가 보이는 동안 또 지우면 한 장으로 합치고(개수 글), [되돌리기]는 두 행을 모두 되돌린다. 확정 0', async () => {
    const { s } = await loaded([job(1, { status: 'completed' }), job(2, { status: 'completed' })]);
    await s.act(1, 'remove');
    await s.act(2, 'remove');
    expect(toasts.items).toHaveLength(1);
    expect(toasts.items[0].message).toBe(t('toast.removedMany', { n: 2 }));
    expect(api.removeJob).not.toHaveBeenCalled();
    expect(ids(s)).toEqual([]);
    toasts.runAction(toasts.items[0].id);
    expect([...ids(s)].sort()).toEqual([1, 2]);
    expect(api.removeJob).not.toHaveBeenCalled();
  });

  it('합친 토스트를 닫으면 합친 항목마다 remove_job', async () => {
    const { s } = await loaded([job(1, { status: 'completed' }), job(2, { status: 'completed' })]);
    await s.act(1, 'remove');
    await s.act(2, 'remove');
    toasts.dismiss(toasts.items[0].id);
    expect(vi.mocked(api.removeJob).mock.calls.map((c) => c[0])).toEqual([1, 2]);
  });

  it('실패 항목도 .part가 없으면 지연 삭제, 있으면 D2', async () => {
    const { s } = await loaded([
      job(1, { status: 'failed', error: err('network') }),
      job(2, { status: 'failed', partialBytes: 1, error: err('network') }),
    ]);
    await s.act(2, 'remove');
    expect(s.confirm).toMatchObject({ id: 2 });
    expect(toasts.items).toHaveLength(0);
    await s.act(1, 'remove');
    expect(toasts.items).toHaveLength(1);
    expect(ids(s)).toEqual([2]);
  });

  it('remove_job이 실패하면 숨겨 두지 않고 오류를 알린다', async () => {
    const { s } = await loaded([job(1, { status: 'completed' })]);
    vi.mocked(api.removeJob).mockRejectedValueOnce(err('jobNotFound', { message: 'job 1' }));
    await s.act(1, 'remove');
    toasts.dismiss(toasts.items[0].id);
    await vi.waitFor(() => expect(toasts.items.map((i) => i.kind)).toEqual(['danger']));
    expect(ids(s)).toEqual([1]);
  });

  it('removed 이벤트가 오면 숨김 표시도 정리된다', async () => {
    const { s, send } = await loaded([job(1, { status: 'completed' })]);
    await s.act(1, 'remove');
    toasts.dismiss(toasts.items[0].id);
    send({ type: 'removed', id: 1 });
    expect(s.hidden.has(1)).toBe(false);
    expect(s.state.jobs.size).toBe(0);
  });

  describe('고른 항목 지우기', () => {
    it('그때의 완료·건너뜀 id를 숨기고, 닫힐 때 숨긴 id마다 remove_job(clear_finished는 부르지 않는다)', async () => {
      const { s, send } = await loaded([
        job(1, { status: 'completed' }),
        job(2, { status: 'skipped' }),
        job(3, { status: 'skipped', partialBytes: 5 }),
        job(4, { status: 'running' }),
      ]);
      expect(s.selectable).toEqual([1, 2]);
      s.removeSelected([1, 2, 3, 4]);
      expect(s.order.sort()).toEqual([3, 4]);
      expect(s.selectable).toEqual([]);
      expect(toasts.items.map((i) => i.message)).toEqual([t('toast.removedMany', { n: 2 })]);
      // 토스트가 살아 있는 동안 끝난 작업은 지워지지 않는다
      send({ type: 'status', job: job(4, { status: 'completed' }) });
      toasts.dismiss(toasts.items[0].id);
      expect(vi.mocked(api.removeJob).mock.calls).toEqual([[1], [2]]);
      expect(api.clearFinished).not.toHaveBeenCalled();
    });

    it('[되돌리기]면 전부 돌아온다', async () => {
      const { s } = await loaded([job(1, { status: 'completed' }), job(2, { status: 'completed' })]);
      s.removeSelected(s.selectable);
      expect(s.order).toEqual([]);
      toasts.runAction(toasts.items[0].id);
      expect(s.order).toEqual([2, 1]);
      expect(api.removeJob).not.toHaveBeenCalled();
    });

    it('지울 것이 없으면 토스트도 없다', async () => {
      const { s } = await loaded([job(1, { status: 'running' })]);
      s.removeSelected(s.selectable);
      expect(toasts.items).toHaveLength(0);
    });
  });
});

describe('접힘과 보이는 순서', () => {
  it('완료 11개: 접힌 동안 order는 최신 5개, 펼치면 전부', async () => {
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot(Array.from({ length: 11 }, (_, i) => job(i + 1, { status: 'completed', createdAt: i + 1 })));
    await b.started;
    expect(s.finishedOpen).toBe(false);
    expect(s.order).toEqual([11, 10, 9, 8, 7]);
    s.finishedOpen = true;
    expect(s.order).toHaveLength(11);
  });
});

describe('연결 대기·회복 추적(patterns.md §3.2·§1.2)', () => {
  const WAIT = prog({ phase: 'waitingNetwork', speedBps: null, etaSecs: null });
  let say: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    say = vi.spyOn(announcer, 'say').mockImplementation(() => {});
  });
  afterEach(() => say.mockRestore());

  async function running() {
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot([job(1, { status: 'running', progress: prog() })]);
    await b.started;
    return { s, b };
  }
  const enter = (b: ReturnType<typeof begin>) => b.send({ type: 'progress', id: 1, progress: WAIT });
  const leave = (b: ReturnType<typeof begin>) => b.send({ type: 'progress', id: 1, progress: prog() });

  it('진입은 처음 본 시각을 적고 polite 알림을 한 번만 낸다(진행 틱은 되풀이하지 않는다)', async () => {
    const { s, b } = await running();
    expect(s.waitingSince.has(1)).toBe(false);
    enter(b);
    const t0 = Date.now();
    expect(s.waitingSince.get(1)).toBe(t0);
    expect(say).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenCalledWith(t('a11y.jobStatus', { title: '영상 1', status: t('job.phase.waitingNetwork') }));
    vi.advanceTimersByTime(5000);
    enter(b);
    b.send({ type: 'status', job: job(1, { status: 'running', progress: WAIT }) });
    expect(say).toHaveBeenCalledTimes(1);
    expect(s.waitingSince.get(1)).toBe(t0);
  });

  it('스냅샷에서 이미 연결 대기인 작업은 지금부터 세고 알리지 않는다', async () => {
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot([job(1, { status: 'running', progress: WAIT })]);
    await b.started;
    expect(s.waitingSince.get(1)).toBe(Date.now());
    expect(say).not.toHaveBeenCalled();
  });

  it('RECOVERY_SILENT_MS 안에 풀리면 조용하다', async () => {
    const { s, b } = await running();
    enter(b);
    vi.advanceTimersByTime(RECOVERY_SILENT_MS - 1);
    leave(b);
    expect(s.waitingSince.has(1)).toBe(false);
    expect(s.recovered.has(1)).toBe(false);
  });

  it('RECOVERY_SILENT_MS를 넘기고 풀리면 회복 줄이 RECOVERY_NOTICE_MS 동안 보인다', async () => {
    const { s, b } = await running();
    enter(b);
    vi.advanceTimersByTime(RECOVERY_SILENT_MS);
    leave(b);
    expect(s.recovered.has(1)).toBe(true);
    vi.advanceTimersByTime(RECOVERY_NOTICE_MS - 1);
    expect(s.recovered.has(1)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(s.recovered.has(1)).toBe(false);
  });

  it('오래 기다리다 일시정지·실패·삭제로 벗어난 것은 회복이 아니다', async () => {
    for (const next of [
      { type: 'status', job: job(1, { status: 'paused', partialBytes: 5 }) },
      { type: 'status', job: job(1, { status: 'failed', error: err('network'), partialBytes: 5 }) },
      { type: 'removed', id: 1 },
    ] as JobEvent[]) {
      const { s, b } = await running();
      enter(b);
      vi.advanceTimersByTime(RECOVERY_SILENT_MS * 2);
      b.send(next);
      expect(s.waitingSince.has(1)).toBe(false);
      expect(s.recovered.has(1)).toBe(false);
    }
  });

  it('회복 줄이 떠 있는 동안 다시 연결 대기에 들어가면 회복 줄은 사라진다', async () => {
    const { s, b } = await running();
    enter(b);
    vi.advanceTimersByTime(RECOVERY_SILENT_MS);
    leave(b);
    expect(s.recovered.has(1)).toBe(true);
    b.send({ type: 'status', job: job(1, { status: 'paused', partialBytes: 5 }) });
    expect(s.recovered.has(1)).toBe(false);
  });
});

describe('25% 문턱 낭독(patterns.md P-9, UI 개편 DC-57: 읽는 숫자는 화면 값)', () => {
  const TOTAL = 4_294_967_296;
  const at = (pct: number, over: Partial<ReturnType<typeof prog>> = {}) => prog({ bytes: Math.round((TOTAL * pct) / 100), ...over });
  const tick = (title: string, pct: number) => jobSpeech(title, t('job.phase.downloading'), pct);

  async function running(over: Partial<JobDto> = {}, pct = 0) {
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot([job(1, { title: '영상', status: 'running', progress: at(pct), ...over })]);
    await b.started;
    return { s, send: b.send };
  }
  const calls = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => c[0]);

  it('25·50·75%를 처음 넘을 때만 한 번씩 읽는다', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const { send } = await running();
    for (const p of [10, 24]) send({ type: 'progress', id: 1, progress: at(p) });
    expect(spy).not.toHaveBeenCalled();
    send({ type: 'progress', id: 1, progress: at(25) });
    expect(calls(spy)).toEqual([tick('영상', 25)]);
    for (const p of [30, 40]) send({ type: 'progress', id: 1, progress: at(p) });
    expect(spy).toHaveBeenCalledTimes(1);
    send({ type: 'progress', id: 1, progress: at(50) });
    send({ type: 'progress', id: 1, progress: at(75) });
    send({ type: 'progress', id: 1, progress: at(99) });
    expect(calls(spy)).toEqual([tick('영상', 25), tick('영상', 50), tick('영상', 75)]);
    spy.mockRestore();
  });

  it('T57.1: 문턱을 넘는 순간 읽는 숫자는 내린 단위가 아니라 화면 .job-pct 정수다', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const { s, send } = await running();
    const shown: number[] = [];
    for (const p of [38, 63, 97]) {
      send({ type: 'progress', id: 1, progress: at(p) });
      shown.push(s.state.percent.get(1)!);
    }
    // 화면 값(바닥 = 지금까지 보인 가장 큰 퍼센트, 행 .job-pct와 같은 수)과 같은 숫자다. 25·50·75로 내린 숫자는 어디에도 없다
    expect(shown.every((v) => v % 25 !== 0)).toBe(true);
    expect(calls(spy)).toEqual(shown.map((v) => tick('영상', v)));
    spy.mockRestore();
  });

  it('P-4: 값이 줄었다 다시 올라도 같은 단위를 다시 읽지 않는다', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const { send } = await running();
    for (const p of [52, 48, 51]) send({ type: 'progress', id: 1, progress: at(p) });
    // 52에서 한 번만 읽는다(25 문턱은 건너뛰었으므로 가장 큰 문턱 하나). 숫자는 그 순간 화면 값 52
    expect(calls(spy)).toEqual([tick('영상', 52)]);
    spy.mockRestore();
  });

  it('finalizing·reresolving·waitingNetwork 단계의 진행은 읽지 않는다', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const { send } = await running();
    for (const phase of ['finalizing', 'reresolving', 'waitingNetwork'] as const) {
      send({ type: 'progress', id: 1, progress: at(80, { phase }) });
    }
    expect(spy.mock.calls.filter((c) => String(c[0]).includes('퍼센트'))).toEqual([]);
    spy.mockRestore();
  });

  it('이어받기: 55%에서 멈췄다 다시 받으면 50은 다시 읽지 않고 75만 읽는다', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const { send } = await running({ status: 'paused' }, 55);
    // 실제 셸은 requeue가 queued(퍼센트 바닥을 지운다)를 보낸 뒤 running으로 올린다
    send({ type: 'status', job: job(1, { title: '영상', status: 'queued' }) });
    send({ type: 'status', job: job(1, { title: '영상', status: 'running', progress: at(55) }) });
    spy.mockClear();
    send({ type: 'progress', id: 1, progress: at(55) });
    send({ type: 'progress', id: 1, progress: at(60) });
    expect(spy).not.toHaveBeenCalled();
    send({ type: 'progress', id: 1, progress: at(75) });
    expect(calls(spy)).toEqual([tick('영상', 75)]);
    spy.mockRestore();
  });

  it('완료한 작업을 다시 받으면 25%부터 다시 읽는다', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const { send } = await running();
    send({ type: 'progress', id: 1, progress: at(75) });
    send({ type: 'status', job: job(1, { title: '영상', status: 'completed' }) });
    send({ type: 'status', job: job(1, { title: '영상', status: 'running', progress: at(0) }) });
    spy.mockClear();
    send({ type: 'progress', id: 1, progress: at(25) });
    expect(calls(spy)).toEqual([tick('영상', 25)]);
    spy.mockRestore();
  });

  it('포커스가 행 자체에 있어도 틱을 읽는다(행 이름에 퍼센트가 없어 이름이 바뀌지 않는다, DC-57)', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const row = document.createElement('article');
    row.setAttribute('data-job-id', '1');
    row.tabIndex = 0;
    const btn = document.createElement('button');
    row.append(btn);
    document.body.append(row);
    row.focus();
    const { send } = await running();
    send({ type: 'progress', id: 1, progress: at(25) });
    expect(calls(spy)).toEqual([tick('영상', 25)]);
    btn.focus();
    send({ type: 'progress', id: 1, progress: at(51) });
    expect(calls(spy)).toEqual([tick('영상', 25), tick('영상', 51)]);
    row.remove();
    spy.mockRestore();
  });

  it('다시 구독한 스냅샷이 60%면 첫 진행 70%는 읽지 않고 75%에서 읽는다', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const { send } = await running({}, 60);
    send({ type: 'progress', id: 1, progress: at(70) });
    expect(spy).not.toHaveBeenCalled();
    send({ type: 'progress', id: 1, progress: at(75) });
    expect(calls(spy)).toEqual([tick('영상', 75)]);
    spy.mockRestore();
  });

  it('생방송은 진행 이벤트를 여러 번 보내도 읽지 않는다', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const { send } = await running({ kind: 'live', playbackKind: 'live', progress: liveProg() });
    for (let i = 0; i < 3; i++) send({ type: 'progress', id: 1, progress: liveProg({ bytes: 9_000_000_000 * (i + 1) }) });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('지운 작업의 기준은 남지 않는다: 같은 id의 새 작업은 25%에서 읽는다', async () => {
    const spy = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const { send } = await running();
    send({ type: 'progress', id: 1, progress: at(50) });
    send({ type: 'removed', id: 1 });
    send({ type: 'added', job: job(1, { title: '영상', status: 'running', progress: at(0) }) });
    spy.mockClear();
    send({ type: 'progress', id: 1, progress: at(25) });
    expect(calls(spy)).toEqual([tick('영상', 25)]);
    spy.mockRestore();
  });
});

describe('키보드로 지운 되돌리기 토스트는 닫을 때까지 둔다(ADR-0033)', () => {
  async function loaded(list: JobDto[]) {
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot(list);
    await b.started;
    return s;
  }

  it('키보드여도 같다: sticky·undo, TOAST_MS가 지나도 확정되지 않고 dismiss로만 확정한다', async () => {
    vi.useFakeTimers();
    const s = await loaded([job(1, { status: 'completed' })]);
    setInputModality('keyboard');
    await s.act(1, 'remove');
    expect(toasts.current).toMatchObject({ sticky: true, undo: true });
    vi.advanceTimersByTime(TOAST_MS * 3);
    expect(api.removeJob).not.toHaveBeenCalled();
    expect(s.hidden.has(1)).toBe(true);
    toasts.dismiss(toasts.current!.id);
    expect(api.removeJob).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('clear()는 숨긴 작업의 remove_job이 모두 끝날 때까지 기다린다(종료 전 비움)', async () => {
    const s = await loaded([job(1, { status: 'completed' }), job(2, { status: 'completed' })]);
    setInputModality('keyboard');
    const done: Array<() => void> = [];
    vi.mocked(api.removeJob).mockImplementation(() => new Promise<void>((r) => done.push(r)));
    s.removeSelected(s.selectable);
    let settled = false;
    const p = toasts.clear().then(() => (settled = true));
    await Promise.resolve();
    expect(api.removeJob).toHaveBeenCalledTimes(2);
    done[0]();
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    done[1]();
    await p;
    expect(settled).toBe(true);
  });

  it('포인터여도 닫을 때까지 남는다(DC-61: 입력 방식과 상관없이)', async () => {
    vi.useFakeTimers();
    const s = await loaded([job(1, { status: 'completed' })]);
    setInputModality('pointer');
    await s.act(1, 'remove');
    expect(toasts.current).toMatchObject({ sticky: true, undo: true });
    vi.advanceTimersByTime(TOAST_MS * 3);
    expect(api.removeJob).not.toHaveBeenCalled();
  });

  it('연달아 지우면 합친 토스트 하나이고, Mod+Z(undoLatest) 한 번이 합친 지우기를 통째로 되돌린다(T08.9·DC-61)', async () => {
    vi.useFakeTimers();
    const s = await loaded([job(1, { status: 'completed' }), job(2, { status: 'completed' })]);
    setInputModality('keyboard');
    await s.act(1, 'remove');
    await s.act(2, 'remove');
    vi.advanceTimersByTime(TOAST_MS * 3);
    expect(api.removeJob).not.toHaveBeenCalled();
    expect(toasts.undoLatest()).toBe(true);
    expect(s.hidden.has(1)).toBe(false);
    expect(s.hidden.has(2)).toBe(false);
    expect(toasts.items).toHaveLength(0);
    expect(api.removeJob).not.toHaveBeenCalled();
  });

  it('완료 알림(홈 아님)은 토스트 하나만 읽는다(토스트 store가 상주 영역으로 읽고 jobs는 따로 읽지 않는다)', () => {
    const say = vi.spyOn(announcer, 'say');
    ui.view = 'settings';
    new JobsStore().notifyCompleted({ count: 1, title: '영상' });
    expect(toasts.current?.message).toBe(t('toast.completed', { title: '영상' }));
    expect(say.mock.calls.map((c) => c[0])).toEqual([t('toast.completed', { title: '영상' })]);
    say.mockRestore();
  });
});

// f7 F7-M3 예약 시작 낭독(DC-F7.12, AC-F7-13)·[지금 다운로드](DC-F7.4, AC-F7-05)
describe('예약 받기', () => {
  const AT = 1_797_000_000;
  const sched = (id: number, over: Partial<JobDto> = {}) => job(id, { title: `예약 ${id}`, status: 'queued', scheduledAt: AT, ...over });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function store(jobs: JobDto[]) {
    const s = new JobsStore();
    const b = begin(s);
    b.snapshot(jobs);
    await b.started;
    return { s, send: b.send };
  }

  it('같은 틱에 풀려 시작한 여러 예약은 한 번만 읽고(앞머리), 다음 틱의 예약은 다시 읽는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AT * 1000 + 200);
    const prefix = vi.spyOn(announcer, 'prefix').mockImplementation(() => {});
    const { send } = await store([sched(1), sched(2), sched(3, { scheduledAt: AT + 900 })]);
    send({ type: 'status', job: sched(1, { scheduledAt: null }) });
    send({ type: 'status', job: sched(2, { scheduledAt: null }) });
    send({ type: 'status', job: sched(1, { status: 'running', scheduledAt: null }) });
    send({ type: 'status', job: sched(2, { status: 'running', scheduledAt: null }) });
    expect(prefix.mock.calls).toEqual([[t('a11y.schedule.started')]]);
    vi.setSystemTime((AT + 900) * 1000 + 100);
    send({ type: 'status', job: sched(3, { status: 'running', scheduledAt: null }) });
    expect(prefix).toHaveBeenCalledTimes(2);
  });

  it('F7-M3 리뷰 D2: 풀렸지만 슬롯이 없어 대기로 남으면 읽지 않고, 나중에 받기를 시작할 때 한 번 읽는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AT * 1000 + 200);
    const prefix = vi.spyOn(announcer, 'prefix').mockImplementation(() => {});
    const { send } = await store([sched(1), sched(2)]);
    send({ type: 'status', job: sched(1, { scheduledAt: null }) });
    expect(prefix).not.toHaveBeenCalled();
    // 다른 작업이 끝나 슬롯이 나면 셸이 pump해 running으로 보낸다
    vi.setSystemTime(AT * 1000 + 30_000);
    send({ type: 'status', job: sched(1, { status: 'running', scheduledAt: null }) });
    expect(prefix.mock.calls).toEqual([[t('a11y.schedule.started')]]);
    // 대기 중 취소·일시정지된 것은 뒤에 다시 받아도 예약 시작이 아니다
    send({ type: 'status', job: sched(2, { scheduledAt: null }) });
    send({ type: 'status', job: sched(2, { status: 'paused', scheduledAt: null }) });
    vi.setSystemTime(AT * 1000 + 60_000);
    send({ type: 'status', job: sched(2, { status: 'queued', scheduledAt: null }) });
    send({ type: 'status', job: sched(2, { status: 'running', scheduledAt: null }) });
    expect(prefix).toHaveBeenCalledTimes(1);
  });

  // 이슈 #349: 예약이 풀렸지만 슬롯이 없어 대기로 남은 작업도 시작 때 로그인을 다시 판정하므로(DC-F7.14) 로그아웃 안내에서 뺀다
  it('activeCount는 예약 대기와 예약이 풀린 대기를 세지 않고, 풀린 작업이 받기를 시작하면 다시 센다', async () => {
    vi.spyOn(announcer, 'prefix').mockImplementation(() => {});
    const { s, send } = await store([sched(1), sched(2), job(3, { status: 'queued' })]);
    expect(s.activeCount).toBe(1);
    send({ type: 'status', job: sched(1, { scheduledAt: null }) });
    expect(s.activeCount).toBe(1);
    send({ type: 'status', job: sched(1, { status: 'running', scheduledAt: null }) });
    expect(s.activeCount).toBe(2);
    // 풀린 대기를 사용자가 멈췄다가 다시 줄 세우면 셸은 판정을 끈다: 보통 대기로 센다
    send({ type: 'status', job: sched(2, { scheduledAt: null }) });
    expect(s.activeCount).toBe(2);
    send({ type: 'status', job: sched(2, { status: 'paused', scheduledAt: null }) });
    send({ type: 'status', job: sched(2, { status: 'queued', scheduledAt: null }) });
    expect(s.activeCount).toBe(3);
  });

  it('놓친 예약(paused + 예약 유지)·사용자 일시정지·취소는 시작 낭독이 아니다', async () => {
    const prefix = vi.spyOn(announcer, 'prefix').mockImplementation(() => {});
    const { send } = await store([sched(1), sched(2), sched(3)]);
    send({ type: 'status', job: sched(1, { status: 'paused' }) });
    send({ type: 'status', job: sched(2, { status: 'paused', scheduledAt: null }) });
    send({ type: 'removed', id: 3 });
    expect(prefix).not.toHaveBeenCalled();
  });

  it('창이 보이지 않으면 읽지 않는다(OS 알림도 새로 만들지 않는다)', async () => {
    const prefix = vi.spyOn(announcer, 'prefix').mockImplementation(() => {});
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { send } = await store([sched(1)]);
    send({ type: 'status', job: sched(1, { scheduledAt: null }) });
    send({ type: 'status', job: sched(1, { status: 'running', scheduledAt: null }) });
    expect(prefix).not.toHaveBeenCalled();
  });

  it('AC-F7-13 OS 알림 종류는 늘지 않는다: notify.* 문구는 그대로다(셸 notify.rs 상수와 짝, 녹화 갈래 셋은 #342)', async () => {
    const { ko } = await import('../copy/ko');
    expect(Object.keys(ko).filter((k) => k.startsWith('notify.'))).toEqual([
      'notify.completed',
      'notify.failed',
      'notify.stalled',
      'notify.live.completed',
      'notify.live.failed',
      'notify.live.stalled',
      'notify.many',
    ]);
  });

  it('[지금 다운로드]는 start_scheduled_now를 한 번 부른다', async () => {
    vi.mocked(api.startScheduledNow).mockReset().mockResolvedValue(undefined);
    const { s } = await store([sched(1)]);
    await s.request(1, 'startNow');
    expect(api.startScheduledNow).toHaveBeenCalledExactlyOnceWith(1);
  });
});
