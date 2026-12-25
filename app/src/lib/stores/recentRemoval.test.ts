import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../copy/ko';

// 셸 저장은 settings.patch 하나로만 나간다: 그것을 가로챈다
vi.mock('./settings.svelte', () => ({ settings: { patch: vi.fn(async () => null) } }));

const { settings } = await import('./settings.svelte');
const { toasts } = await import('./toast.svelte');
const { recentRemoval } = await import('./recentRemoval.svelte');

const A = 'https://chzzk.naver.com/video/1';
const B = 'https://chzzk.naver.com/video/2';
const lastId = () => toasts.visible[toasts.visible.length - 1].id;

afterEach(async () => {
  await toasts.clear();
  recentRemoval.hidden.clear();
  vi.mocked(settings.patch).mockClear();
});

describe('최근 영상 지연 삭제(app.md 구현 중 변경 963)', () => {
  it('바로 숨기고 되돌리기 토스트, 닫히면 셸에서 지우고 숨김을 푼다', async () => {
    recentRemoval.remove(A, '방송 1');
    expect(recentRemoval.hidden.has(A)).toBe(true);
    expect(toasts.visible.at(-1)?.message).toBe(t('toast.removed', { title: '방송 1' }));
    toasts.dismiss(lastId());
    await vi.waitFor(() => expect(settings.patch).toHaveBeenCalledWith({ removeRecent: A }, 'outside'));
    await vi.waitFor(() => expect(recentRemoval.hidden.has(A)).toBe(false));
  });

  it('[되돌리기]면 보이고 셸에 보내지 않는다', async () => {
    recentRemoval.remove(A, '방송 1');
    toasts.runAction(lastId());
    expect(recentRemoval.hidden.has(A)).toBe(false);
    await Promise.resolve();
    expect(settings.patch).not.toHaveBeenCalled();
  });

  it('기다리는 동안 다시 불러오면(cancel) 지우기를 거둔다: 토스트가 닫혀도 보내지 않는다', async () => {
    recentRemoval.remove(A, '방송 1');
    recentRemoval.cancel(A);
    expect(recentRemoval.hidden.has(A)).toBe(false);
    toasts.dismiss(lastId());
    await new Promise((r) => setTimeout(r, 0));
    expect(settings.patch).not.toHaveBeenCalled();
  });

  it('같은 주소는 두 번 등록하지 않고, 둘을 지우면 순서대로 하나씩 보낸다', async () => {
    recentRemoval.remove(A, '방송 1');
    recentRemoval.remove(A, '방송 1');
    recentRemoval.remove(B, '방송 2');
    expect(toasts.visible.at(-1)?.message).toBe(t('toast.removedMany', { n: '2' }));
    await toasts.clear();
    expect(vi.mocked(settings.patch).mock.calls.map((c) => c[0])).toEqual([{ removeRecent: A }, { removeRecent: B }]);
  });
});
