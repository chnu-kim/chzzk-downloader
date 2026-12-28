import { type Mock, afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { AppError, WatchOpenDto } from '../../bindings';

vi.mock('../../api', () => ({
  watchOpen: vi.fn(),
  watchClose: vi.fn(),
}));

// hls.js/light 흉내: 호출 순서를 log에 남긴다
const hlsMock = vi.hoisted(() => {
  const log: string[] = [];
  const instances: FakeHls[] = [];
  class FakeHls {
    static supported = true;
    static isSupported = () => FakeHls.supported;
    static Events = { ERROR: 'hlsError', LEVEL_LOADED: 'hlsLevelLoaded' };
    handlers = new Map<string, (event: string, data: unknown) => void>();
    loadSource = vi.fn();
    attachMedia = vi.fn(() => void log.push('attach'));
    destroy = vi.fn(() => void log.push('destroy'));
    constructor() {
      instances.push(this);
    }
    on(event: string, handler: (event: string, data: unknown) => void) {
      this.handlers.set(event, handler);
    }
  }
  return { FakeHls, instances, log };
});
vi.mock('hls.js/light', () => ({ default: hlsMock.FakeHls }));

const api = await import('../../api');
const { WatchSession } = await import('./watchSession.svelte');

const SID = 'ab'.repeat(16);
const SRC = `watch://localhost/${SID}/v`;
const HLS_SRC = `watch://localhost/${SID}/pl.m3u8`;
const opened = (over: Partial<WatchOpenDto> = {}): WatchOpenDto => ({ id: SID, kind: 'mp4', src: SRC, ...over });
const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });
const content = { kind: 'video', videoNo: 1234567 } as const;

let video: HTMLVideoElement | null;
let onready: Mock<() => void>;
let onfailed: Mock<(videoFocused: boolean, cause: 'open' | 'video') => void>;
let onclosed: Mock<() => void>;

function make(initialOpen = true) {
  return new WatchSession({
    initialOpen,
    target: () => ({ url: 'https://chzzk.naver.com/video/1234567', content }),
    video: () => video,
    onready,
    onfailed,
    onclosed,
  });
}

/** 마이크로태스크를 비운다(tick·동적 import) */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

beforeEach(() => {
  video = document.createElement('video');
  document.body.append(video);
  onready = vi.fn<() => void>();
  onfailed = vi.fn<(videoFocused: boolean, cause: 'open' | 'video') => void>();
  onclosed = vi.fn<() => void>();
  hlsMock.instances.length = 0;
  hlsMock.log.length = 0;
  hlsMock.FakeHls.supported = true;
  vi.mocked(api.watchOpen).mockReset().mockResolvedValue(opened());
  vi.mocked(api.watchClose)
    .mockReset()
    .mockImplementation(async () => void hlsMock.log.push('close') as never);
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type) => (type === 'video/mp4' ? 'maybe' : ''));
});
afterEach(() => {
  video?.remove();
  vi.restoreAllMocks();
});

describe('WatchSession', () => {
  it('처음 단계는 initialOpen이 정한다', () => {
    expect(make(true).phase).toBe('idle');
    expect(make(false).phase).toBe('closed');
  });

  it('open → ready(mp4): phase·src·watch_open 1회, onready', async () => {
    const s = make();
    await s.start();
    await settle();
    expect(s.phase).toBe('ready');
    expect(s.src).toBe(SRC);
    expect(api.watchOpen).toHaveBeenCalledTimes(1);
    expect(api.watchOpen).toHaveBeenCalledWith('https://chzzk.naver.com/video/1234567', content);
    expect(onready).toHaveBeenCalledTimes(1);
  });

  it('opening 동안 phase는 opening', async () => {
    const s = make();
    const p = s.start();
    expect(s.phase).toBe('opening');
    await p;
  });

  it('open → ready(hls.js): controllable, attachMedia 뒤 onready', async () => {
    vi.mocked(api.watchOpen).mockResolvedValue(opened({ kind: 'hls', src: HLS_SRC }));
    // onready가 불린 순간 attachMedia가 이미 끝나 있어야 한다(상태로 본다)
    let attachedAtReady = false;
    onready.mockImplementation(() => {
      attachedAtReady = hlsMock.instances[0]?.attachMedia.mock.calls.length === 1;
      hlsMock.log.push('ready');
    });
    const s = make();
    await s.start();
    await settle();
    expect(s.phase).toBe('ready');
    expect(s.controllable).toBe(true);
    expect(attachedAtReady).toBe(true);
    expect(hlsMock.instances[0].attachMedia).toHaveBeenCalledWith(video);
    expect(hlsMock.instances[0].loadSource).toHaveBeenCalledWith(HLS_SRC);
    expect(hlsMock.log).toEqual(['attach', 'ready']);
  });

  it('native m3u8 fallback: controllable = false, src를 단다', async () => {
    hlsMock.FakeHls.supported = false;
    vi.mocked(HTMLMediaElement.prototype.canPlayType).mockImplementation((type) => (type === 'application/vnd.apple.mpegurl' ? 'maybe' : ''));
    vi.mocked(api.watchOpen).mockResolvedValue(opened({ kind: 'hls', src: HLS_SRC }));
    const s = make();
    await s.start();
    await settle();
    expect(s.phase).toBe('ready');
    expect(s.controllable).toBe(false);
    expect(s.src).toBe(HLS_SRC);
    expect(hlsMock.instances).toHaveLength(0);
    expect(onready).toHaveBeenCalledTimes(1);
  });

  it('hls.js도 네이티브 m3u8도 없으면 실패하고 세션을 닫는다', async () => {
    hlsMock.FakeHls.supported = false;
    vi.mocked(api.watchOpen).mockResolvedValue(opened({ kind: 'hls', src: HLS_SRC }));
    const s = make();
    await s.start();
    await settle();
    expect(s.phase).toBe('failed');
    expect(api.watchClose).toHaveBeenCalledTimes(1);
    expect(onfailed).toHaveBeenCalledWith(false, 'open');
  });

  it('mp4를 못 읽는 웹뷰: src 없이 실패, 세션 1회 닫기', async () => {
    vi.mocked(HTMLMediaElement.prototype.canPlayType).mockReturnValue('');
    const s = make();
    await s.start();
    await settle();
    expect(s.phase).toBe('failed');
    expect(s.src).toBe('');
    expect(api.watchClose).toHaveBeenCalledTimes(1);
  });

  it('late result after close is closed immediately', async () => {
    let resolve!: (d: WatchOpenDto) => void;
    vi.mocked(api.watchOpen).mockReturnValue(new Promise((r) => (resolve = r)));
    const s = make();
    const p = s.start();
    s.collapse();
    resolve(opened());
    await p;
    await settle();
    expect(api.watchClose).toHaveBeenCalledTimes(1);
    expect(api.watchClose).toHaveBeenCalledWith(SID);
    expect(s.phase).toBe('idle');
    expect(s.src).toBe('');
    expect(onready).not.toHaveBeenCalled();
  });

  it('reopen during opening discards first', async () => {
    const first = opened({ id: 'aa'.repeat(16), src: 'watch://localhost/first/v' });
    const second = opened({ id: 'bb'.repeat(16), src: 'watch://localhost/second/v' });
    let resolveFirst!: (d: WatchOpenDto) => void;
    vi.mocked(api.watchOpen)
      .mockReturnValueOnce(new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce(second);
    const s = make();
    const p1 = s.start();
    const p2 = s.start();
    await p2;
    resolveFirst(first);
    await p1;
    await settle();
    expect(s.src).toBe('watch://localhost/second/v');
    expect(api.watchClose).toHaveBeenCalledTimes(1);
    expect(api.watchClose).toHaveBeenCalledWith(first.id);
    expect(onready).toHaveBeenCalledTimes(1);
  });

  it('close order: hls.destroy before watch_close', async () => {
    vi.mocked(api.watchOpen).mockResolvedValue(opened({ kind: 'hls', src: HLS_SRC }));
    const s = make();
    await s.start();
    await settle();
    hlsMock.log.length = 0;
    s.collapse();
    expect(hlsMock.log).toEqual(['destroy', 'close']);
    expect(s.controllable).toBe(false);
    expect(onclosed).toHaveBeenCalled();
  });

  it('collapse는 세션을 한 번만 닫고 phase를 idle로 돌린다', async () => {
    const s = make();
    await s.start();
    await settle();
    s.collapse();
    s.collapse();
    expect(api.watchClose).toHaveBeenCalledTimes(1);
    expect(s.phase).toBe('idle');
    expect(s.src).toBe('');
  });

  it('video error → failed, session closed once, onfailed(영상에 포커스)', async () => {
    const s = make();
    await s.start();
    await settle();
    video!.tabIndex = 0;
    video!.focus();
    s.videoFailed();
    s.videoFailed();
    await settle();
    expect(s.phase).toBe('failed');
    expect(s.src).toBe('');
    expect(api.watchClose).toHaveBeenCalledTimes(1);
    expect(onfailed).toHaveBeenCalledWith(true, 'video');
  });

  it('video error: 포커스가 영상 밖이면 false', async () => {
    const s = make();
    await s.start();
    await settle();
    s.videoFailed();
    await settle();
    expect(onfailed).toHaveBeenCalledWith(false, 'video');
  });

  it('C-47-3 여유 값: level을 읽기 전 null → targetduration → 접으면 null, 닫은 옛 재생기의 늦은 이벤트는 버린다(개정 15)', async () => {
    vi.mocked(api.watchOpen).mockResolvedValue(opened({ kind: 'hls', src: HLS_SRC }));
    const s = make();
    expect(s.targetDuration).toBeNull();
    await s.start();
    await settle();
    expect(s.targetDuration).toBeNull();
    const old = hlsMock.instances[0];
    const loaded = (h: typeof old, d: unknown) => h.handlers.get('hlsLevelLoaded')?.('hlsLevelLoaded', { details: { targetduration: d } });
    loaded(old, 6);
    expect(s.targetDuration).toBe(6);
    // 값이 아닌 것은 모름으로
    loaded(old, 0);
    expect(s.targetDuration).toBeNull();
    loaded(old, Number.NaN);
    expect(s.targetDuration).toBeNull();
    loaded(old, 4);
    s.collapse();
    expect(s.targetDuration).toBeNull();
    loaded(old, 8);
    expect(s.targetDuration).toBeNull();
    // 다시 열면 새 재생기 값만 받는다
    await s.start();
    await settle();
    loaded(old, 9);
    expect(s.targetDuration).toBeNull();
    loaded(hlsMock.instances[1], 2);
    expect(s.targetDuration).toBe(2);
  });

  it('hls fatal 오류도 같은 실패 경로', async () => {
    vi.mocked(api.watchOpen).mockResolvedValue(opened({ kind: 'hls', src: HLS_SRC }));
    const s = make();
    await s.start();
    await settle();
    hlsMock.instances[0].handlers.get('hlsError')?.('hlsError', { fatal: false });
    expect(s.phase).toBe('ready');
    hlsMock.instances[0].handlers.get('hlsError')?.('hlsError', { fatal: true });
    expect(s.phase).toBe('failed');
    expect(api.watchClose).toHaveBeenCalledTimes(1);
  });

  it.each(['notLoggedIn', 'notOwnContent', 'ownershipUnknown'] as const)('gate denial keeps error for copy: %s', async (code) => {
    vi.mocked(api.watchOpen).mockRejectedValue(appError(code));
    const s = make();
    await s.start();
    await settle();
    expect(s.phase).toBe('failed');
    expect(s.gateError?.code).toBe(code);
    expect(onfailed).toHaveBeenCalledWith(false, 'open');
  });

  it('그 밖의 오류는 gateError 없이 실패, 다시 열면 비운다', async () => {
    vi.mocked(api.watchOpen).mockRejectedValueOnce(appError('network'));
    const s = make();
    await s.start();
    expect(s.phase).toBe('failed');
    expect(s.gateError).toBeNull();
    vi.mocked(api.watchOpen).mockRejectedValueOnce(appError('notLoggedIn'));
    await s.start();
    expect(s.gateError).not.toBeNull();
    vi.mocked(api.watchOpen).mockResolvedValueOnce(opened());
    await s.start();
    expect(s.gateError).toBeNull();
  });

  it('늦게 온 실패는 버린다(접은 뒤)', async () => {
    let reject!: (e: AppError) => void;
    vi.mocked(api.watchOpen).mockReturnValue(new Promise((_, r) => (reject = r)));
    const s = make();
    const p = s.start();
    s.collapse();
    reject(appError('network'));
    await p;
    await settle();
    expect(s.phase).toBe('idle');
    expect(onfailed).not.toHaveBeenCalled();
  });

  it('destroy는 세션을 닫고 늦은 결과를 막는다', async () => {
    const s = make();
    await s.start();
    await settle();
    s.destroy();
    expect(api.watchClose).toHaveBeenCalledTimes(1);
  });

  it('destroy 뒤에 도착한 열기 결과는 바로 닫고 ready로 가지 않는다', async () => {
    let resolve!: (d: WatchOpenDto) => void;
    vi.mocked(api.watchOpen).mockReturnValue(new Promise((r) => (resolve = r)));
    const s = make();
    const p = s.start();
    s.destroy();
    resolve(opened());
    await p;
    await settle();
    expect(api.watchClose).toHaveBeenCalledTimes(1);
    expect(api.watchClose).toHaveBeenCalledWith(SID);
    expect(s.phase).toBe('opening');
    expect(onready).not.toHaveBeenCalled();
  });

  it('no signed URL leaves the controller: 노출 값은 src·phase 등 화면 상태뿐', async () => {
    vi.mocked(api.watchOpen).mockResolvedValue(opened({ kind: 'hls', src: HLS_SRC }));
    const s = make();
    await s.start();
    await settle();
    // 세션 ID는 어떤 열거 가능한 속성에도 없다(Svelte 5 $state 필드는 프로토타입 접근자라 keys로는 비어 있다)
    const own = Object.keys(s);
    expect(JSON.stringify(Object.fromEntries(own.map((k) => [k, (s as unknown as Record<string, unknown>)[k]])))).not.toContain(SID);
    // 공개 이름은 허용 목록과 정확히 같다(새 공개 필드는 이 시험을 고쳐야 들어온다)
    const proto = Object.getOwnPropertyNames(Object.getPrototypeOf(s)).filter((k) => k !== 'constructor');
    expect([...proto].sort()).toEqual(
      ['collapse', 'destroy', 'expand', 'gateError', 'phase', 'src', 'start', 'targetDuration', 'controllable', 'videoFailed', 'scrub'].sort(),
    );
    // 읽기 값(getter)을 문자열로 만들어도 src 밖에는 세션 ID가 없다
    for (const k of ['phase', 'gateError', 'controllable', 'targetDuration']) {
      expect(JSON.stringify((s as unknown as Record<string, unknown>)[k] ?? null)).not.toContain(SID);
    }
    // 타입 수준: 공개 키 집합 고정
    expectTypeOf<keyof InstanceType<typeof WatchSession>>().toEqualTypeOf<
      'phase' | 'src' | 'gateError' | 'controllable' | 'targetDuration' | 'start' | 'expand' | 'collapse' | 'videoFailed' | 'scrub' | 'destroy'
    >();
  });
});
