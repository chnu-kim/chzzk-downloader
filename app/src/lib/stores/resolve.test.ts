import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedDto } from '../bindings';
import { resolved } from '../../test/fixtures';
import { errorCopy } from '../copy/errors';

vi.mock('../api', () => ({ resolve: vi.fn(), ownershipRecheck: vi.fn() }));
const api = await import('../api');
const { ResolveStore } = await import('./resolve.svelte');

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ResolveStore 세대 번호', () => {
  beforeEach(() => vi.mocked(api.resolve).mockReset());

  it('늦게 온 앞 요청의 결과는 버린다', async () => {
    const a = deferred<ResolvedDto>();
    const b = deferred<ResolvedDto>();
    vi.mocked(api.resolve).mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const s = new ResolveStore();
    const pa = s.load('https://chzzk.naver.com/video/1');
    const pb = s.load(' https://chzzk.naver.com/video/2 ');
    expect(s.input).toBe('https://chzzk.naver.com/video/2');
    b.resolve(resolved({ url: 'B' }));
    await pb;
    a.resolve(resolved({ url: 'A' }));
    await pa;
    expect(s.state.kind === 'ready' && s.state.view.url).toBe('B');
  });

  it('취소 뒤에 온 결과·오류도 버리고 입력은 남긴다', async () => {
    const a = deferred<ResolvedDto>();
    vi.mocked(api.resolve).mockReturnValueOnce(a.promise);
    const s = new ResolveStore();
    const p = s.load('https://chzzk.naver.com/video/1');
    expect(s.state.kind).toBe('loading');
    s.cancel();
    a.reject({ code: 'network', message: '', stage: null, resumable: true, payload: null });
    await p;
    expect(s.state.kind).toBe('idle');
    expect(s.input).toBe('https://chzzk.naver.com/video/1');
  });

  it('오류는 주소와 함께 남고, finish는 입력을 비운다', async () => {
    vi.mocked(api.resolve).mockRejectedValueOnce({
      code: 'invalidUrl',
      message: '',
      stage: null,
      resumable: false,
      payload: null,
    });
    const s = new ResolveStore();
    await s.load('https://chzzk.naver.com/live/x');
    expect(s.state).toMatchObject({ kind: 'error', url: 'https://chzzk.naver.com/live/x' });
    s.finish();
    expect(s.state.kind).toBe('idle');
    expect(s.input).toBe('');
  });

  it('빈 글은 부르지 않는다', async () => {
    const s = new ResolveStore();
    await s.load('   ');
    expect(api.resolve).not.toHaveBeenCalled();
    expect(s.state.kind).toBe('idle');
  });
});

describe('ResolveStore.recheck single-flight는 카드마다', () => {
  beforeEach(() => {
    vi.mocked(api.resolve).mockReset();
    vi.mocked(api.ownershipRecheck).mockReset();
  });

  it('앞 카드의 다시 불러오기가 끝나지 않았어도 새 카드의 다시 불러오기는 나간다', async () => {
    const first = deferred<ResolvedDto>();
    const second = deferred<ResolvedDto>();
    vi.mocked(api.ownershipRecheck).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.mocked(api.resolve)
      .mockResolvedValueOnce(resolved({ url: 'X', ownership: 'notOwn' }))
      .mockResolvedValueOnce(resolved({ url: 'Y', ownership: 'notOwn' }));
    const s = new ResolveStore();
    await s.load('https://chzzk.naver.com/video/1');
    const px = s.recheck();
    expect(s.rechecking).toBe(true);
    await s.load('https://chzzk.naver.com/video/2');
    expect(s.rechecking).toBe(false);
    const py = s.recheck();
    expect(api.ownershipRecheck).toHaveBeenCalledTimes(2);
    expect(api.ownershipRecheck).toHaveBeenLastCalledWith('Y');
    expect(s.rechecking).toBe(true);
    // 같은 카드에서 두 번째 누름은 여전히 막는다
    void s.recheck();
    expect(api.ownershipRecheck).toHaveBeenCalledTimes(2);
    // 늦게 온 앞 카드의 응답은 새 카드의 loading을 끄지 않는다
    first.resolve(resolved({ url: 'X', ownership: 'delegated' }));
    await px;
    expect(s.rechecking).toBe(true);
    expect(s.state.kind === 'ready' && s.state.view.url).toBe('Y');
    second.resolve(resolved({ url: 'Y', ownership: 'notOwn' }));
    await py;
    expect(s.rechecking).toBe(false);
  });
});

describe('ResolveStore.recheck 결과(리뷰 M3 D8)', () => {
  beforeEach(() => {
    vi.mocked(api.resolve).mockReset();
    vi.mocked(api.ownershipRecheck).mockReset();
  });

  it('판정이 같으면 same이고 카드는 그대로, 바뀌면 changed이고 새 카드, 실패하면 failed, 카드가 없으면 skipped', async () => {
    const s = new ResolveStore();
    expect(await s.recheck()).toBe('skipped');
    vi.mocked(api.resolve).mockResolvedValueOnce(resolved({ url: 'X', ownership: 'own' }));
    await s.load('https://chzzk.naver.com/video/1');
    const gen = s.state.kind === 'ready' ? s.state.gen : -1;
    vi.mocked(api.ownershipRecheck).mockResolvedValueOnce(resolved({ url: 'X', ownership: 'own' }));
    expect(await s.recheck()).toBe('same');
    expect(s.state.kind === 'ready' && s.state.gen).toBe(gen);
    vi.mocked(api.ownershipRecheck).mockRejectedValueOnce({ code: 'network', message: '', stage: null, resumable: true, payload: null });
    expect(await s.recheck()).toBe('failed');
    expect(s.recheckFailure?.code).toBe('network');
    vi.mocked(api.ownershipRecheck).mockResolvedValueOnce(resolved({ url: 'X', ownership: 'notOwn' }));
    expect(await s.recheck()).toBe('changed');
    expect(s.state.kind === 'ready' && s.state.gen).not.toBe(gen);
  });
});

describe('ResolveStore 오류 상태의 쿠키 기록', () => {
  it('실패한 그때 네이버 로그인 정보를 보냈는지 적는다', async () => {
    const { settings } = await import('./settings.svelte');
    vi.mocked(api.resolve).mockRejectedValue({ code: 'authRequired' });
    settings.dto = { useNaverCookies: false, naverCookiesSaved: true } as never;
    const s = new ResolveStore();
    await s.load('https://chzzk.naver.com/video/1');
    expect(s.state.kind === 'error' && s.state.cookiesAtFailure).toBe(false);
    settings.dto = { useNaverCookies: true, naverCookiesSaved: true } as never;
    await s.load('https://chzzk.naver.com/video/1');
    expect(s.state.kind === 'error' && s.state.cookiesAtFailure).toBe(true);
    settings.dto = null;
  });
});

describe('ResolveStore 쿠키 기록은 요청을 보낸 때의 값', () => {
  it('꺼진 채 보낸 요청이 도는 동안 켜도 실패는 "안 보냈다"로 적고 다시 불러오기 길을 보인다', async () => {
    const { settings } = await import('./settings.svelte');
    const d = deferred<ResolvedDto>();
    vi.mocked(api.resolve).mockReset().mockReturnValueOnce(d.promise);
    settings.dto = { useNaverCookies: false, naverCookiesSaved: true } as never;
    const s = new ResolveStore();
    const p = s.load('https://chzzk.naver.com/video/1');
    // 요청이 도는 동안 켠다(셸은 이미 쿠키 없는 클라이언트로 보냈다)
    settings.dto = { useNaverCookies: true, naverCookiesSaved: true } as never;
    d.reject({ code: 'authRequired' });
    await p;
    expect(s.state.kind).toBe('error');
    if (s.state.kind !== 'error') return;
    expect(s.state.cookiesAtFailure).toBe(false);
    const c = errorCopy(s.state.error, {
      place: 'resolve',
      cookiesEnabled: settings.cookiesEnabled,
      naverCookiesSaved: settings.naverCookiesSaved,
      cookiesAtFailure: s.state.cookiesAtFailure,
    });
    expect(c.actions).toContain('reresolve'); // 막 켠 갈래의 [다시 불러오기](M12 리뷰 D3)
    expect(c.actions).not.toContain('reenterCookies');
    settings.dto = null;
  });
});

describe('ResolveStore 카드 고른 값(DC-06 설정 왕복, MV1 ux-1)', () => {
  beforeEach(() => vi.mocked(api.resolve).mockReset());
  const draft = (fileName: string) => ({
    applied: { startMs: 600_000, endMs: 9_000_000 },
    qualityIndex: 1,
    folder: 'D:/받기',
    fileName,
    choices: { existing: 'overwrite' as const, partialFresh: false, partialOtherFresh: false },
    askPicked: null,
    askHeld: null,
    deniedOwnership: null,
  });

  it('지금 카드 gen의 값만 돌려주고, 새로 불러오면(다음 gen) 앞 카드 값을 주지 않는다', async () => {
    vi.mocked(api.resolve).mockResolvedValue(resolved());
    const s = new ResolveStore();
    await s.load('https://chzzk.naver.com/video/1');
    const g1 = s.state.kind === 'ready' ? s.state.gen : -1;
    s.saveDraft(g1, draft('첫 카드'));
    expect(s.draftFor(g1)?.fileName).toBe('첫 카드');
    expect(s.draftFor(g1)?.applied).toEqual({ startMs: 600_000, endMs: 9_000_000 });
    await s.load('https://chzzk.naver.com/video/2');
    const g2 = s.state.kind === 'ready' ? s.state.gen : -1;
    expect(g2).not.toBe(g1);
    expect(s.draftFor(g2)).toBeNull();
    // 떨어지는 앞 카드의 늦은 쓰기는 받지 않는다
    s.saveDraft(g1, draft('늦은 쓰기'));
    expect(s.draftFor(g1)).toBeNull();
  });

  it('카드가 없으면(닫힘) 적지 않는다', async () => {
    vi.mocked(api.resolve).mockResolvedValue(resolved());
    const s = new ResolveStore();
    await s.load('https://chzzk.naver.com/video/1');
    const g = s.state.kind === 'ready' ? s.state.gen : -1;
    s.close();
    s.saveDraft(g, draft('닫힌 뒤'));
    expect(s.draftFor(g)).toBeNull();
  });
});
