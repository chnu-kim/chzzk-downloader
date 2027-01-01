// 토스트 store(DC-60·DC-61). 높이·자리는 `measure`·`space`를 주입해 진리표로 본다(T60.17, stack 높이 주입).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../copy/ko';
import { TOAST_MS } from '../timing';
import { announcer } from './announce.svelte';
import { platform } from './platform.svelte';
import { TOAST_GAP, ToastStore, type ToastItem, type ToastSpace } from './toast.svelte';

const undoAction = (run = () => {}) => ({ label: t('action.undo'), run });
const ids = (xs: ToastItem[]) => xs.map((i) => i.id);

let say: ReturnType<typeof vi.spyOn>;
let alert: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  say = vi.spyOn(announcer, 'say').mockImplementation(() => {});
  alert = vi.spyOn(announcer, 'alert').mockImplementation(() => {});
  platform.set('linux');
});
afterEach(() => {
  say.mockRestore();
  alert.mockRestore();
  platform.set('linux');
  vi.useRealTimers();
});

describe('토스트 닫힘 알림(지연 삭제, patterns.md §4)', () => {
  it('까닭마다 onclose를 한 번만 부른다: 동작·닫기·시간·대체·비우기', () => {
    const s = new ToastStore();
    const seen: string[] = [];
    const a = s.push('지웠어요', 'success', { action: undoAction(() => seen.push('run')), onclose: (r) => seen.push(`a:${r}`) });
    s.runAction(a);
    expect(seen).toEqual(['run', 'a:action']);
    s.dismiss(a);
    expect(seen).toEqual(['run', 'a:action']);
    const b = s.push('지웠어요', 'success', { action: undoAction(), onclose: (r) => seen.push(`b:${r}`) });
    s.dismiss(b);
    s.push('정보', 'info', { onclose: (r) => seen.push(`c:${r}`) });
    vi.advanceTimersByTime(TOAST_MS);
    s.push('정보', 'info', { onclose: (r) => seen.push(`d:${r}`) });
    s.push('새 정보', 'info', { onclose: (r) => seen.push(`e:${r}`) });
    s.clear();
    expect(seen).toEqual(['run', 'a:action', 'b:dismiss', 'c:timeout', 'd:replaced', 'e:clear']);
  });

  it('clear()는 onclose가 돌려준 확정이 모두 끝나야 풀리고, 하나가 실패해도 거부하지 않는다', async () => {
    vi.useRealTimers();
    const s = new ToastStore();
    let ok!: () => void;
    let bad!: (e: unknown) => void;
    s.push('하나', 'success', { action: undoAction(), onclose: () => new Promise<void>((r) => (ok = r)) });
    s.push('둘', 'success', { action: undoAction(), onclose: () => new Promise<void>((_, j) => (bad = j)) });
    s.push('셋', 'success', { action: undoAction(), onclose: () => {} });
    let settled = false;
    const p = s.clear().then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    bad(new Error('x'));
    await Promise.resolve();
    expect(settled).toBe(false);
    ok();
    await p;
    expect(settled).toBe(true);
  });
});

describe('쌓기·교체·보류(DC-60)', () => {
  it('T60.1: 보이는 토스트 ≤ 3, 보이는 정보·완료 ≤ 1', () => {
    const s = new ToastStore();
    for (let i = 0; i < 5; i++) s.push(`오류 ${i}`, 'danger');
    s.push('정보', 'info');
    expect(s.visible.length).toBeLessThanOrEqual(3);
    expect(s.visible.filter((i) => i.kind !== 'danger' && !i.action).length).toBeLessThanOrEqual(1);
    s.push('정보 둘', 'success');
    expect(s.items.filter((i) => i.kind !== 'danger' && !i.action)).toHaveLength(1);
    s.clear();
  });

  it('T60.2: 교체 진리표 — 정보 + 새 정보 → 옛 것 replaced 1회 / 정보 + danger(자리 있음) → 정보 남음 / 상한 참 → 정보 교체', () => {
    const s = new ToastStore();
    const closed: string[] = [];
    s.push('정보 1', 'info', { onclose: (r) => closed.push(`1:${r}`) });
    s.push('정보 2', 'info', { onclose: (r) => closed.push(`2:${r}`) });
    expect(closed).toEqual(['1:replaced']);
    const d1 = s.push('오류 1', 'danger');
    expect(s.visible.map((i) => i.message)).toEqual(['정보 2', '오류 1']);
    s.push('오류 2', 'danger');
    expect(s.visible).toHaveLength(3);
    // 상한(3)이 찬 채 danger가 오면 보이는 정보 장을 교체해 자리를 만든다
    s.push('오류 3', 'danger');
    expect(closed).toEqual(['1:replaced', '2:replaced']);
    expect(s.visible.map((i) => i.message)).toEqual(['오류 1', '오류 2', '오류 3']);
    // danger·동작 토스트는 대체되지 않는다: 어떤 것도 replaced로 닫히지 않았다
    expect(s.items.some((i) => i.id === d1)).toBe(true);
    s.clear();
  });

  it('T60.3·T61.4: 되돌리기가 보이는 동안 danger를 넣으면 곧바로(1000ms 안) 보인다', () => {
    const s = new ToastStore();
    s.push('지웠어요', 'success', { undo: true, action: undoAction() });
    const d = s.push('실패했어요', 'danger');
    vi.advanceTimersByTime(999);
    expect(s.isVisible(d)).toBe(true);
    s.clear();
  });

  it('T60.4: 상한이 찬 동안 온 정보 토스트는 FIFO로 기다리고 도착 때 한 번 읽고 보일 때 다시 읽지 않으며 유실 0', () => {
    const s = new ToastStore();
    s.space = { narrow: true, band: 100, limit: 100 };
    s.measure = () => 60;
    const closed: string[] = [];
    const d = s.push('오류', 'danger');
    say.mockClear();
    const i1 = s.push('정보', 'info', { onclose: (r) => closed.push(r) });
    expect(s.isVisible(i1)).toBe(false);
    expect(ids(s.queue)).toEqual([i1]);
    expect(say).toHaveBeenCalledExactlyOnceWith('정보');
    expect(closed).toEqual([]);
    s.dismiss(d);
    expect(s.isVisible(i1)).toBe(true);
    expect(say).toHaveBeenCalledTimes(1);
    s.clear();
  });

  it('T60.5·T61.6: 장마다 타이머, 묶음을 멈추면 모든 장이 멈추고 풀리면 각자 처음부터(편집자 내보내기 토스트 포함, 6000 ± 100ms)', () => {
    const s = new ToastStore();
    const ed = s.push('편집자를 뺐어요', 'success', { undo: true, timed: true, action: undoAction() });
    vi.advanceTimersByTime(3000);
    s.hold(true);
    vi.advanceTimersByTime(TOAST_MS * 5);
    expect(s.isVisible(ed)).toBe(true);
    s.hold(false);
    vi.advanceTimersByTime(TOAST_MS - 100);
    expect(s.isVisible(ed)).toBe(true);
    vi.advanceTimersByTime(100);
    expect(s.isVisible(ed)).toBe(false);
  });

  it('T61.6: 편집자 내보내기(timed)는 6000ms에 회수를 확정하며 닫히고, 다른 동작 토스트는 닫을 때까지 남는다(입력 방식 무관)', () => {
    const s = new ToastStore();
    const closed: string[] = [];
    s.push('편집자를 뺐어요', 'success', { undo: true, timed: true, action: undoAction(), onclose: (r) => closed.push(`ed:${r}`) });
    const job = s.push('지웠어요', 'success', { undo: true, action: undoAction(), onclose: (r) => closed.push(`job:${r}`) });
    vi.advanceTimersByTime(TOAST_MS + 100);
    expect(closed).toEqual(['ed:timeout']);
    vi.advanceTimersByTime(TOAST_MS * 20);
    expect(s.isVisible(job)).toBe(true);
    s.clear();
  });

  it('T60.6·T08.9: Mod+Z는 보이는 되돌리기 가운데 가장 최근 것만, 대기·보류·닫힌 것은 되돌리지 않는다', () => {
    const s = new ToastStore();
    expect(s.undoLatest()).toBe(false);
    const ran: string[] = [];
    s.push('A', 'success', { undo: true, action: undoAction(() => ran.push('A')) });
    s.push('B', 'success', { undo: true, action: undoAction(() => ran.push('B')) });
    // 대기 하나: 장 수 상한 3을 오류로 채우고 정보 하나를 줄 세우는 대신, 좁은 자리로 하나 더 넣어 보류를 만든다
    s.space = { narrow: true, band: 1000, limit: 1000 };
    s.measure = () => 10;
    s.push('C 오류', 'danger');
    const d = s.push('D', 'success', { undo: true, action: undoAction(() => ran.push('D')) });
    // 상한 3이 차서 가장 오래 보인 A가 보류됐다
    expect(s.queue.map((i) => i.message)).toEqual(['A']);
    expect(s.undoLatest()).toBe(true);
    expect(ran).toEqual(['D']);
    expect(s.isVisible(d)).toBe(false);
    // D가 닫히며 보류된 A가 돌아왔다: 이제 보이는 되돌리기 가운데 가장 최근은 B
    expect(s.undoLatest()).toBe(true);
    expect(ran).toEqual(['D', 'B']);
    s.clear();
    // 닫혀 확정된 되돌리기는 실행하지 않는다
    const undo = vi.fn();
    const e = s.push('E', 'success', { undo: true, action: undoAction(undo) });
    s.dismiss(e);
    expect(s.undoLatest()).toBe(false);
    expect(undo).not.toHaveBeenCalled();
  });

  it('T61.5: 되돌리기가 보이는 동안 같은 종류 지우기 둘 → 보이는 토스트 1·확정 0, [되돌리기] → 두 동작·onclose(action) 두 건, replaced 0', () => {
    const s = new ToastStore();
    const ran: string[] = [];
    const closed: string[] = [];
    const msg = (n: number) => `항목 ${n}개를 지웠어요`;
    const a = s.push('‘가’ 항목을 지웠어요', 'success', {
      undo: true,
      merge: { key: 'jobs.remove', count: 1, message: msg },
      action: undoAction(() => ran.push('가')),
      onclose: (r) => closed.push(`가:${r}`),
    });
    say.mockClear();
    const b = s.push('‘나’ 항목을 지웠어요', 'success', {
      undo: true,
      merge: { key: 'jobs.remove', count: 1, message: msg },
      action: undoAction(() => ran.push('나')),
      onclose: (r) => closed.push(`나:${r}`),
    });
    expect(b).toBe(a);
    expect(s.visible).toHaveLength(1);
    expect(s.visible[0].message).toBe(msg(2));
    expect(say).toHaveBeenCalledTimes(1); // 합친 글을 한 번 읽는다
    expect(closed).toEqual([]);
    expect(s.undoLatest()).toBe(true);
    expect(ran).toEqual(['가', '나']);
    expect(closed).toEqual(['가:action', '나:action']);
    // 종류가 다르면 합치지 않는다
    s.push('하나', 'success', { undo: true, merge: { key: 'jobs.remove', count: 1, message: msg }, action: undoAction() });
    s.push('편집자', 'success', { undo: true, merge: { key: 'editors.remove', count: 1, message: msg }, action: undoAction() });
    expect(s.visible).toHaveLength(2);
    s.clear();
  });

  it('T61.11·T60.13: 상한 n = 1에서 되돌리기 보임 → danger → 곧바로 danger 보임, 되돌리기 보류(onclose 0·다시 읽지 않음), danger 닫으면 되돌리기 다시 보임', () => {
    const s = new ToastStore();
    s.space = { narrow: true, band: 98, limit: 98 };
    s.measure = () => 64;
    const closed: string[] = [];
    const u = s.push('지웠어요', 'success', { undo: true, action: undoAction(), onclose: (r) => closed.push(r) });
    say.mockClear();
    const d = s.push('실패했어요', 'danger');
    expect(ids(s.visible)).toEqual([d]);
    expect(ids(s.queue)).toEqual([u]);
    expect(closed).toEqual([]);
    vi.advanceTimersByTime(TOAST_MS * 10);
    expect(closed).toEqual([]);
    s.dismiss(d);
    expect(ids(s.visible)).toEqual([u]);
    expect(say).not.toHaveBeenCalled();
    s.clear();
  });

  it('M9 리뷰 D2: 보류된 편집자 빼기(timed) 토스트도 TOAST_MS에 닫혀 회수를 확정한다(danger가 닫히기를 기다리지 않음)', () => {
    const s = new ToastStore();
    s.space = { narrow: true, band: 98, limit: 98 };
    s.measure = () => 64;
    const closed: string[] = [];
    const e = s.push('편집자를 뺐어요', 'success', { timed: true, undo: true, action: undoAction(), onclose: (r) => closed.push(r) });
    vi.advanceTimersByTime(TOAST_MS / 2);
    const d = s.push('초대 주소를 복사하지 못했어요', 'danger');
    expect(ids(s.visible)).toEqual([d]);
    expect(ids(s.queue)).toEqual([e]);
    expect(closed).toEqual([]);
    // 남은 절반이 지나면 대기열에서 바로 닫히며 확정(onclose('timeout'))한다. danger는 그대로
    vi.advanceTimersByTime(TOAST_MS / 2 - 100);
    expect(closed).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(closed).toEqual(['timeout']);
    expect(ids(s.items)).toEqual([d]);
    s.clear();
  });

  it('M9 리뷰 D2: 묶음을 멈춘 동안(hold) 보류에서 돌아온 timed 장은 확정하지 않고, 풀리면 다시 센다', () => {
    const s = new ToastStore();
    s.space = { narrow: true, band: 98, limit: 98 };
    s.measure = () => 64;
    const closed: string[] = [];
    const e = s.push('편집자를 뺐어요', 'success', { timed: true, undo: true, action: undoAction(), onclose: (r) => closed.push(r) });
    const d = s.push('오류', 'danger');
    s.hold(true);
    s.dismiss(d);
    expect(ids(s.visible)).toEqual([e]);
    vi.advanceTimersByTime(TOAST_MS * 2);
    expect(closed).toEqual([]);
    s.hold(false);
    vi.advanceTimersByTime(TOAST_MS + 100);
    expect(closed).toEqual(['timeout']);
    s.clear();
  });

  it('T60.18: 상한이 찬 뒤 danger → 보이는 정보 장이 있으면 그 장 replaced, 없으면 가장 오래 보인 동작 장 보류', () => {
    const s = new ToastStore();
    const closed: string[] = [];
    s.push('지웠어요 1', 'success', { undo: true, action: undoAction() });
    s.push('지웠어요 2', 'success', { undo: true, action: undoAction() });
    s.push('정보', 'info', { onclose: (r) => closed.push(`정보:${r}`) });
    s.push('오류', 'danger');
    expect(closed).toEqual(['정보:replaced']);
    expect(s.visible.map((i) => i.message)).toEqual(['지웠어요 1', '지웠어요 2', '오류']);
    s.push('오류 2', 'danger');
    expect(s.queue.map((i) => i.message)).toEqual(['지웠어요 1']);
    // Mod+Z 대상 = 보이는 것만(보류 장 아님)
    expect(s.undoLatest()).toBe(true);
    expect(s.items.map((i) => i.message)).toContain('지웠어요 1');
    s.clear();
  });

  it('n은 새로 보일 장에만 적용한다: 자리가 줄어도 보이는 장은 숨기지 않는다(DC-60 ③)', () => {
    const s = new ToastStore();
    s.measure = () => 60;
    s.space = { narrow: false, band: 600, limit: 300 };
    s.push('오류 1', 'danger');
    s.push('오류 2', 'danger');
    s.push('오류 3', 'danger');
    s.space = { narrow: true, band: 98, limit: 98 };
    s.relayout();
    expect(s.visible).toHaveLength(3);
    s.clear();
  });
});

describe('T60.17: 장 수 상한 n 진리표(stack 높이 주입)', () => {
  // 높이: 한 줄 정보 토스트 64, 동작 토스트 158(아주 크게 320, 시안 계산), 기본 글자 1366의 한 줄 56
  const xl320 = (h: number): ToastSpace => {
    const toolbar = 57;
    const band = h - toolbar - 56 - 20;
    return { narrow: true, band, limit: Math.min(band, Math.floor(h / 2 - toolbar - 20)) };
  };
  const shown = (space: ToastSpace, heights: number[], kinds: ('info' | 'action')[]) => {
    const s = new ToastStore();
    s.space = space;
    const hs = new Map<number, number>();
    s.measure = (i) => hs.get(i.id) ?? 0;
    kinds.forEach((k, n) => {
      // 정보·완료는 묶음 안에 1장이라 둘째 정보는 동작 없는 오류(danger)로 넣는다(같은 높이)
      const next = n + 1;
      hs.set(next, heights[n]);
      if (k === 'info') s.push(`글 ${n}`, n === 0 ? 'info' : 'danger');
      else s.push(`지웠어요 ${n}`, 'success', { undo: true, action: undoAction() });
    });
    const v = s.visible.length;
    s.clear();
    return v;
  };

  it('아주 크게 320×640: 한 줄 둘 → 2, 동작 둘 → 1', () => {
    expect(shown(xl320(640), [64, 64], ['info', 'info'])).toBe(2);
    expect(shown(xl320(640), [158, 158], ['action', 'action'])).toBe(1);
  });

  it('아주 크게 320×231: 한 줄 둘 → 1(1장 보임 + 1장 대기/보류)', () => {
    expect(shown(xl320(231), [64, 64], ['info', 'info'])).toBe(1);
    expect(shown(xl320(231), [158, 158], ['action', 'action'])).toBe(1);
  });

  it('아주 크게 720×520(좁은 레이아웃): 한 줄 셋 → 2', () => {
    expect(shown(xl320(520), [64, 64, 64], ['info', 'info', 'info'])).toBe(2);
  });

  it('기본 레이아웃 1366×768: 한 줄 셋 → 3, 동작·danger 하한 2 유지(stack(2) ≤ B)', () => {
    const space: ToastSpace = { narrow: false, band: 651, limit: 307 };
    expect(shown(space, [56, 56, 56], ['info', 'info', 'info'])).toBe(3);
    // 큰 동작 토스트 둘(합 > limit, ≤ B): 하한 2
    expect(shown(space, [200, 200], ['action', 'action'])).toBe(2);
    // 두 장이 B를 넘으면 하한이 없다(1)
    expect(shown({ narrow: false, band: 300, limit: 200 }, [200, 200], ['action', 'action'])).toBe(1);
  });

  it('장 사이 간격은 16px다', () => {
    expect(TOAST_GAP).toBe(16);
  });
});

describe('토스트 낭독(ADR-0033)', () => {
  it('도착할 때 한 번만 읽고 hold는 다시 읽지 않는다', () => {
    const s = new ToastStore();
    s.push('저장했어요', 'info');
    expect(say).toHaveBeenCalledExactlyOnceWith('저장했어요');
    s.hold(true);
    s.hold(false);
    expect(say).toHaveBeenCalledTimes(1);
    s.clear();
  });

  it('같은 글의 오류는 한 장만 남고 다시 읽는다. 동작이 있거나 글이 다르면 따로 남는다', () => {
    const s = new ToastStore();
    const other = s.push('다른 오류', 'danger');
    s.push('문제가 생겼어요', 'danger');
    s.push('문제가 생겼어요', 'danger');
    const last = s.push('문제가 생겼어요', 'danger');
    expect(ids(s.items)).toEqual([other, last]);
    expect(alert).toHaveBeenCalledTimes(4);
    const action = () => ({ action: { label: '폴더 열기', run: () => {} } });
    s.push('파일을 찾을 수 없어요', 'danger', action());
    s.push('파일을 찾을 수 없어요', 'danger', action());
    expect(s.items).toHaveLength(4);
    s.push('문제가 생겼어요', 'info');
    expect(s.items.some((i) => i.id === last)).toBe(true);
  });

  it('danger는 assertive로 읽는다', () => {
    const s = new ToastStore();
    s.push('실패했어요', 'danger');
    expect(alert).toHaveBeenCalledExactlyOnceWith('실패했어요');
    expect(say).not.toHaveBeenCalled();
    s.clear();
  });

  it('동작이 하나 있으면 그 이름을 함께 읽는다', () => {
    const s = new ToastStore();
    s.push('파일을 찾을 수 없어요.', 'danger', { action: { label: '폴더 열기', run: () => {} } });
    expect(alert).toHaveBeenCalledExactlyOnceWith(t('a11y.noticeAction', { message: '파일을 찾을 수 없어요', action: '폴더 열기' }));
    s.clear();
  });

  it.each(['linux', 'windows'] as const)('undo 토스트는 %s에서 Ctrl+Z 안내를 읽는다', (os) => {
    platform.set(os);
    const s = new ToastStore();
    s.push('목록에서 지웠어요', 'success', { undo: true, action: undoAction() });
    expect(say).toHaveBeenCalledExactlyOnceWith(t('a11y.noticeUndo', { message: '목록에서 지웠어요', shortcut: 'Ctrl+Z' }));
    s.clear();
  });

  it('macOS는 M27 전까지 단축키를 말하지 않고 버튼 이름만 읽는다', () => {
    platform.set('macos');
    const s = new ToastStore();
    s.push('목록에서 지웠어요', 'success', { undo: true, action: undoAction() });
    expect(say).toHaveBeenCalledExactlyOnceWith(t('a11y.noticeAction', { message: '목록에서 지웠어요', action: '되돌리기' }));
    s.clear();
  });
});
