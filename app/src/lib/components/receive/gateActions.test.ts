// 미리보기 게이트 거부 알림의 동작(DC-35 35-R1). 리뷰 M3 D8: [다시 불러오기]의 재확인 판정이 같으면 카드가 그대로라
// 알림도 그대로 남는다. 그때는 미리보기를 다시 열어 게이트가 다시 판정하게 한다(아무 반응 없이 끝나지 않게)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError } from '../../bindings';
import { errorCopy } from '../../copy/errors';

const recheck = vi.fn();
vi.mock('../../stores/resolve.svelte', () => ({
  resolver: {
    get rechecking() {
      return false;
    },
    get recheckFailure() {
      return null;
    },
    recheck: (...a: unknown[]) => recheck(...a),
  },
}));
vi.mock('../../stores/auth.svelte', () => ({ auth: { login: vi.fn() } }));
const { gateActions } = await import('./gateActions');

const err = (code: AppError['code']): AppError => ({ code, message: '', stage: null, resumable: false, payload: null });

describe('gateActions [다시 불러오기]', () => {
  beforeEach(() => recheck.mockReset());

  it.each([
    ['same', 1],
    ['changed', 0],
    ['failed', 0],
    ['skipped', 0],
  ] as const)('재확인 결과 %s이면 미리보기 다시 열기 %i번', async (outcome, n) => {
    recheck.mockResolvedValueOnce(outcome);
    const retry = vi.fn();
    const acts = gateActions(errorCopy(err('notOwnContent'), { place: 'resolve' }), retry);
    const btn = acts.find((a) => a.id === 'recheck');
    expect(btn).toBeDefined();
    btn!.onclick();
    await vi.waitFor(() => expect(recheck).toHaveBeenCalledOnce());
    await Promise.resolve();
    await Promise.resolve();
    expect(retry).toHaveBeenCalledTimes(n);
  });

  it('소유권 확인 못 함의 [다시 불러오기](reresolve)는 미리보기를 다시 연다', () => {
    const retry = vi.fn();
    const acts = gateActions(errorCopy(err('ownershipUnknown'), { place: 'resolve' }), retry);
    expect(acts.map((a) => a.id)).toEqual(['reresolve']);
    acts[0].onclick();
    expect(retry).toHaveBeenCalledOnce();
  });
});
