// 토스트(docs/design/system/components.md §2.13, 계약 §3, DC-60·DC-61): 최대 3장을 쌓아 보이고 넘치면 기다린다.
// - 보이는 장(`visible`)은 오래된 것부터 새 것 순(새 것이 아래 가장자리). 기다리는 장(`queue`)은 FIFO이고, 보류된 장은 맨 앞이다.
// - 정보·완료 토스트(danger 아님, action 없음)는 묶음 안에 최대 1장이다. 새 정보·완료 토스트가 오면 옛 것(보이든 기다리든)은
//   `replaced`로 닫힌다(교체 계기는 새 정보·완료 토스트뿐, DC-60 ①).
// - 같은 글의 동작 없는 danger가 또 오면 옛 장을 대신한다: 되풀이한 실패를 한 장씩 닫게 하지 않는다(app.md 구현 중 변경 1010).
// - 그 밖의 danger·동작 토스트(되돌리기 포함)는 대체되지 않고 1000ms 안에 보인다(DC-61): 자리가 없으면 보이는 정보 장을 `replaced`로
//   닫아 자리를 만들고, 그것도 없으면 가장 오래 보인 동작·danger 장을 보류(대기열 맨 앞, onclose·확정 없음)로 돌린다(DC-60 ⑯).
//   보류된 장의 수명 타이머는 멈추지 않는다: 시간으로 닫히는 장(`timed`, 편집자 빼기)은 보류 중에도 제때 닫혀 회수를 확정한다
//   (DC-61 예외 "회수가 닫을 때까지 밀리면 안 된다"가 ⑯ "보류 = 타이머 없음"보다 앞선다, app.md 구현 중 변경 172 ⑱). 닫을 때까지 남는 장은 원래 타이머가 없다.
// - 보이는 장 수 상한 n(DC-60 ③·⑮): 묶음 높이(장 높이 합 + 사이 16px)가 `space.limit` 안에 드는 가장 큰 수(1 ≤ n ≤ 3).
//   기본 레이아웃에서 동작·danger의 보이는 수 하한은 2(그 두 장 높이가 `space.band` 안일 때만). n은 새로 보일 장에만 적용하고
//   이미 보이는 장은 창이 줄어도 숨기지 않는다. 높이는 Toaster가 잰다(`measure`). 재지 못하면(jsdom) 높이 0으로 본다.
// - 수명(DC-61): 동작 없는 정보·완료는 TOAST_MS. 동작이 있으면(되돌리기 포함) 입력 방식과 상관없이 닫을 때까지.
//   예외 `timed`(편집자 빼기 하나): 동작이 있어도 TOAST_MS에 닫히며 회수를 확정한다. danger는 닫을 때까지.
//   타이머는 장마다 따로이고, 포인터가 묶음 위이거나 포커스가 묶음 안이면(`hold`) 보이는 모든 장이 멈추고 풀리면 각자 처음부터 센다
//   (보류된 장은 보이지 않으므로 멈추지 않는다).
// - 합치기(DC-61): 되돌리기 토스트가 보이는 동안 같은 `merge.key`의 지우기가 또 오면 한 장으로 합친다. 글은 합친 개수로 바뀌고,
//   [되돌리기]·Mod+Z는 합친 지우기를 모두 되돌린다(각 동작과 각 onclose('action')을 부른다).
//   합친 몫(part)은 저마다 수명 타이머를 갖는다: 시간 장(`timed`)에 합친 빼기는 각자 TOAST_MS에 그 몫만 확정되고(onclose('timeout')),
//   남은 몫의 수로 글이 바뀐다(한 몫이면 그 몫의 처음 글). 장은 마지막 몫이 확정될 때 닫힌다(T61.6 "빼기마다 6000±100ms",
//   앞 빼기의 회수를 늦추지 않고 뒤 빼기의 되돌리기 창도 줄이지 않는다, app.md 구현 중 변경 181 ⑥).
// - 지연 삭제의 확정(`onclose`)은 Promise를 돌려줄 수 있고 `clear()`가 그것들을 모아 기다린다(종료 전 비움, CloseGuard).
// - `undo`: 이 동작이 방금 한 일을 되돌린다. 보이는 되돌리기 가운데 가장 최근 것이 창 단축키 Mod+Z의 대상이다(DC-60 ⑥, DC-08 ④).
// - 낭독: 토스트는 role 없이 그려지고, 도착할 때 한 번 상주 LiveAnnouncer로 읽는다(오류는 assertive). 기다렸다 보일 때·보류에서
//   돌아올 때 다시 읽지 않는다(DC-60 ④·⑯). 합쳐지면 바뀐 글을 한 번 읽는다.
import { toastSpeech } from '../spoken';
import { TOAST_MS } from '../timing';
import { announcer } from './announce.svelte';
import { platform } from './platform.svelte';

/** 토스트 종류 = Notice 톤(DC-16): 복사 성공은 토스트가 아니라 단추 라벨 전환이다(patterns.md §1.2, 토스트 0) */
export type ToastKind = 'success' | 'danger' | 'info';

/** 토스트 안의 버튼 하나(예: `fileMissing`의 [폴더 열기]). 누르면 실행하고 토스트를 닫는다 */
export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
  /** 닫을 때까지 둔다(타이머 없음): danger와 `timed`가 아닌 동작 토스트 */
  sticky?: true;
  /** 이 동작이 방금 한 일을 되돌린다(Mod+Z 대상) */
  undo?: true;
}

/** 토스트가 사라진 까닭. `action`은 동작 버튼을 눌러서다(되돌리기 등) */
export type ToastCloseReason = 'action' | 'dismiss' | 'timeout' | 'replaced' | 'clear';

export interface ToastOptions {
  timeout?: number;
  action?: ToastAction;
  /** 동작이 있어도 시간으로 닫는다(DC-61 예외: 편집자 빼기. 회수가 닫을 때까지 밀리면 안 된다) */
  timed?: boolean;
  /** 이 동작이 방금 한 일을 되돌린다(Mod+Z 대상·낭독 안내) */
  undo?: boolean;
  /**
   * 합치기(DC-61): 같은 `key`의 되돌리기 토스트가 보이는 동안 또 오면 그 장에 합친다. `count`는 이번 지우기의 항목 수,
   * `message(n)`은 합친 뒤 글(n = 합친 항목 수 전체)
   */
  merge?: { key: string; count: number; message: (n: number) => string };
  /**
   * 목록에서 빠질 때 한 번 부른다(어떤 까닭이든). 지연 삭제(patterns.md §4)는 `reason !== 'action'`일 때
   * 실제로 지운다: 토스트가 사는 동안은 숨기기만 하고 닫힐 때 확정한다. 확정이 비동기면 그 Promise를 돌려준다(그 밖의 반환값은 무시)
   * (`clear()`가 기다린다). 보류(DC-60 ⑯)는 닫힘이 아니라 부르지 않는다
   */
  onclose?: (reason: ToastCloseReason) => unknown;
}

/** Toaster가 재서 넘기는 자리(DC-60 ③·⑭·⑮). 없으면(재기 전·jsdom) 장 수 상한 3만 본다 */
export interface ToastSpace {
  /** 좁은 레이아웃(폭 600 미만 또는 아주 크게): 동작·danger 하한 2가 없다 */
  narrow: boolean;
  /** 묶음 높이 상한 B = 창 높이 − 툴바 아래끝 − `--control-h` − 위아래 링 자리 − 가장자리 둘(UI 개편 MG2, app.md 구현 중 변경 301 ⑥) */
  band: number;
  /** 새 장을 받을 수 있는 묶음 높이 = min(B, 창 높이/2 − 툴바 높이(링 자리 뺌, 301 ④) − `--edge`) */
  limit: number;
}

/** 보이는 장 수 상한(DC-60 ①) */
export const TOAST_MAX = 3;
/** 장 사이 간격 px(DC-60 ②, foundations.md §14 상수 표) */
export const TOAST_GAP = 16;
/** 기본 레이아웃의 동작·danger 보이는 수 하한(DC-60 ③) */
export const TOAST_KEPT_FLOOR = 2;

/** 대체되지 않는 토스트(danger·동작) */
export function isKept(i: ToastItem): boolean {
  return i.kind === 'danger' || i.action !== undefined;
}

interface Merge {
  key: string;
  message: (n: number) => string;
}

/** 한 장에 든 몫 하나(합치지 않은 장은 몫 하나). 시간 장이면 몫마다 따로 센다 */
interface Part {
  count: number;
  /** 이 몫만 남았을 때의 글(push 때 받은 글) */
  message: string;
  run?: () => void;
  onclose?: (reason: ToastCloseReason) => unknown;
  timer?: ReturnType<typeof setTimeout>;
}

export class ToastStore {
  /** 보이는 장, 오래된 것부터(마지막이 가장 새 것 = 아래 가장자리) */
  visible: ToastItem[] = $state([]);
  /** 기다리는 장(FIFO). 보류된 장은 맨 앞이다 */
  queue: ToastItem[] = $state([]);
  /**
   * 묶음의 실제 높이(px, Toaster가 잰다. 상한 B 적용). 토스트가 떠 있는 동안 스크롤 영역 아래에 이만큼 자리를 비워
   * 마지막 행이 토스트에 가리지 않게 한다(DC-60 ⑧, DC-61)
   */
  height = $state(0);
  /** 묶음이 아래 붙은 줄(카드 바닥 줄) 위로 올라간 높이(px, Toaster가 잰다. 고정이 풀리면 0, DC-61) */
  lift = $state(0);
  /** 자리(Toaster가 잰다). 없으면 장 수만 본다 */
  space: ToastSpace | null = null;
  /** 한 장의 높이(px). Toaster가 단다. 없으면 0 */
  measure: ((item: ToastItem) => number) | null = null;

  #next = 1;
  #timeouts = new Map<number, number>();
  #parts = new Map<number, Part[]>();
  #merge = new Map<number, Merge>();
  #held = false;

  /** 지금 보이는 것 + 기다리는 것(보일 순서대로) */
  get items(): ToastItem[] {
    return [...this.visible, ...this.queue];
  }

  /** 가장 새로 보인 토스트(없으면 null) */
  get current(): ToastItem | null {
    return this.visible[this.visible.length - 1] ?? null;
  }

  /** 이 토스트가 지금 보이는가 */
  isVisible(id: number): boolean {
    return this.visible.some((i) => i.id === id);
  }

  push(message: string, kind: ToastKind = 'info', { timeout = TOAST_MS, action, timed, undo, merge, onclose }: ToastOptions = {}): number {
    // 합치기: 같은 종류의 되돌리기 토스트가 보이고 있다
    if (merge) {
      const host = this.visible.find((i) => this.#merge.get(i.id)?.key === merge.key);
      if (host) return this.#mergeInto(host, merge, message, action, onclose);
    }
    if (kind === 'danger' && !action && !onclose) this.#dropSame(message);
    const id = this.#next++;
    const item: ToastItem = { id, kind, message };
    if (action) item.action = { label: action.label, run: () => this.#runAll(id) };
    if (kind === 'danger' || (action && !timed)) item.sticky = true;
    if (undo) item.undo = true;
    this.#timeouts.set(id, timeout);
    this.#parts.set(id, [{ count: merge?.count ?? 1, message, run: action?.run, onclose }]);
    if (merge) this.#merge.set(id, { key: merge.key, message: merge.message });
    this.#speak(item);

    if (!isKept(item)) {
      // 새 정보·완료 토스트는 옛 정보·완료 토스트를 교체한다(보이든 기다리든)
      const old = this.items.filter((i) => !isKept(i));
      this.visible = this.visible.filter((i) => isKept(i));
      this.queue = this.queue.filter((i) => isKept(i));
      for (const i of old) this.#closed(i.id, 'replaced');
      if (this.#fits(this.visible, item) || this.visible.length === 0) this.#show(item);
      else this.queue = [...this.queue, item];
      return id;
    }
    if (this.#fits(this.visible, item) || this.#floor(item) || this.visible.length === 0) {
      this.#show(item);
      // 하한으로 받았는데 정보 장까지 두면 넘친다: 그때 정보 장을 교체한다(DC-60 ①)
      if (this.space && this.#stack(this.visible) > this.space.band) this.#replaceInfo();
      return id;
    }
    // 상한이 찼다(DC-60 ⑯): 보이는 정보 장을 교체하고, 없으면 가장 오래 보인 동작·danger 장을 보류한다
    if (!this.#replaceInfo()) {
      const oldest = this.visible.find(isKept);
      if (oldest) this.#hold(oldest);
    }
    this.#show(item);
    return id;
  }

  /** 같은 말만 하는 옛 오류 장을 뺀다. 동작이나 확정이 있는 장은 저마다 다른 일이라 둔다 */
  #dropSame(message: string) {
    const same = this.items.filter((i) => i.kind === 'danger' && i.message === message && !i.action && !this.#parts.get(i.id)?.some((p) => p.onclose));
    if (same.length === 0) return;
    const old = new Set(same.map((i) => i.id));
    this.visible = this.visible.filter((i) => !old.has(i.id));
    this.queue = this.queue.filter((i) => !old.has(i.id));
    for (const id of old) this.#closed(id, 'replaced');
  }

  dismiss(id: number, reason: ToastCloseReason = 'dismiss') {
    if (!this.items.some((i) => i.id === id)) return;
    this.visible = this.visible.filter((i) => i.id !== id);
    this.queue = this.queue.filter((i) => i.id !== id);
    this.#closed(id, reason);
    this.#promote();
  }

  /** 동작 버튼: 실행하고 닫는다(`onclose('action')`) */
  runAction(id: number) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    item.action?.run();
    this.dismiss(id, 'action');
  }

  /**
   * Mod+Z: 보이는 되돌리기(`undo`) 토스트 가운데 가장 최근 것의 동작을 실행한다(DC-60 ⑥, DC-08 ④, T08.9 둘째 단계).
   * 기다리는·보류된 토스트는 보이지 않는 단추라 되돌리지 않고, 닫혀 확정된 것도 되돌리지 않는다. 없으면 `false`
   */
  undoLatest(): boolean {
    const cur = [...this.visible].reverse().find((i) => i.undo);
    if (!cur) return false;
    this.runAction(cur.id);
    return true;
  }

  /**
   * 포인터가 묶음 위이거나 포커스가 묶음 안인 동안(`true`) 보이는 모든 장의 타이머를 멈춘다. 풀리면(`false`) 각자 처음부터 센다(DC-60 ⑤)
   */
  hold(on: boolean) {
    if (on === this.#held) return;
    this.#held = on;
    // 보이는 장만 멈춘다: 보류된 시간 장(`timed`)은 보이지 않는 동안에도 제때 닫혀야 한다(⑱)
    if (on) for (const i of this.visible) this.#disarm(i.id);
    else for (const i of this.visible) this.#arm(i);
  }

  /** 자리가 바뀌었다(창 크기·글자 크기). 이미 보이는 장은 그대로 두고, 기다리는 장이 들어갈 수 있으면 띄운다 */
  relayout() {
    this.#promote();
  }

  /**
   * 모두 닫는다(`onclose('clear')`). 돌려준 Promise는 각 `onclose`가 돌려준 확정(지연 삭제)이 모두 끝나면 풀린다.
   * 실패한 것이 있어도 거부하지 않는다(종료는 그래도 진행한다). 시간 상한은 기다리는 쪽(CloseGuard)이 둔다
   */
  clear(): Promise<void> {
    const ids = this.items.map((i) => i.id);
    for (const id of [...this.#parts.keys()]) this.#disarm(id);
    this.visible = [];
    this.queue = [];
    const pending = ids.map((id) => this.#closed(id, 'clear'));
    this.#timeouts.clear();
    return Promise.allSettled(pending).then(() => {});
  }

  #mergeInto(
    host: ToastItem,
    merge: ToastOptions['merge'] & object,
    message: string,
    action?: ToastAction,
    onclose?: ToastOptions['onclose'],
  ): number {
    this.#merge.get(host.id)!.message = merge.message;
    this.#parts.get(host.id)!.push({ count: merge.count, message, run: action?.run, onclose });
    const next = this.#retext(host.id)!;
    this.#speak(next);
    // 새 몫의 타이머만 건다(앞 몫은 제 시간을 그대로 센다). 멈춘 동안·sticky면 걸지 않는다
    this.#arm(next);
    return host.id;
  }

  /** 남은 몫으로 글을 다시 쓴다(여럿이면 합친 개수 글, 하나면 그 몫의 글). 바뀐 장을 돌려준다 */
  #retext(id: number): ToastItem | null {
    const parts = this.#parts.get(id) ?? [];
    const m = this.#merge.get(id);
    const n = parts.reduce((s, p) => s + p.count, 0);
    const message = parts.length === 1 || !m ? (parts[0]?.message ?? '') : m.message(n);
    let next: ToastItem | null = null;
    const swap = (i: ToastItem) => (i.id === id ? (next = { ...i, message }) : i);
    this.visible = this.visible.map(swap);
    this.queue = this.queue.map(swap);
    return next;
  }

  /** 몫 하나의 시간이 다 됐다: 마지막 몫이면 장을 닫고, 아니면 그 몫만 확정하고 글을 줄인다 */
  #expire(id: number, part: Part) {
    part.timer = undefined;
    const parts = this.#parts.get(id);
    if (!parts) return;
    if (parts.length <= 1) {
      this.dismiss(id, 'timeout');
      return;
    }
    this.#parts.set(
      id,
      parts.filter((p) => p !== part),
    );
    this.#retext(id);
    part.onclose?.('timeout');
  }

  #runAll(id: number) {
    for (const p of this.#parts.get(id) ?? []) p.run?.();
  }

  /** 장 하나의 높이 */
  #h(item: ToastItem): number {
    return this.measure?.(item) ?? 0;
  }

  /** 장들을 쌓은 높이(사이 16px) */
  #stack(items: ToastItem[]): number {
    if (items.length === 0) return 0;
    return items.reduce((s, i) => s + this.#h(i), 0) + TOAST_GAP * (items.length - 1);
  }

  /** `item`을 더해도 상한 안인가(장 수 3, 묶음 높이 limit) */
  #fits(list: ToastItem[], item: ToastItem): boolean {
    if (list.length >= TOAST_MAX) return false;
    if (!this.space) return true;
    return this.#stack([...list, item]) <= this.space.limit;
  }

  /** 기본 레이아웃의 동작·danger 하한 2: 보이는 동작·danger가 2장 미만이고 그 두 장이 B 안이면 받는다(DC-60 ③) */
  #floor(item: ToastItem): boolean {
    if (!isKept(item) || this.visible.length >= TOAST_MAX) return false;
    const kept = this.visible.filter(isKept);
    if (kept.length >= TOAST_KEPT_FLOOR) return false;
    if (!this.space) return true;
    if (this.space.narrow) return false;
    return this.#stack([...kept, item]) <= this.space.band;
  }

  /** 보이는 정보 장을 교체로 닫는다. 닫았으면 true */
  #replaceInfo(): boolean {
    const info = this.visible.find((i) => !isKept(i));
    if (!info) return false;
    this.visible = this.visible.filter((i) => i.id !== info.id);
    this.#closed(info.id, 'replaced');
    return true;
  }

  /**
   * 보류(DC-60 ⑯): 대기열 맨 앞으로. onclose·확정 없음, 다시 보일 때 다시 읽지 않는다.
   * 타이머는 끄지 않는다(⑱): 시간 장(`timed`)은 보류 중에 시간이 다 되면 대기열에서 바로 닫혀 확정한다. 다시 보이면 남은 시간을 이어 센다
   */
  #hold(item: ToastItem) {
    this.visible = this.visible.filter((i) => i.id !== item.id);
    this.queue = [item, ...this.queue];
  }

  /** 보이는 장은 도착 순서(id)대로 둔다: 보류에서 돌아온 옛 장은 제자리(위)로, 새 장은 아래 가장자리로 */
  #show(item: ToastItem) {
    const at = this.visible.findIndex((i) => i.id > item.id);
    this.visible = at < 0 ? [...this.visible, item] : [...this.visible.slice(0, at), item, ...this.visible.slice(at)];
    // 묶음이 멈춘 동안 돌아온 보류 장은 남은 타이머도 멈춘다(올려 두기·포커스 동안 확정 안 됨, DC-61)
    if (this.#held) this.#disarm(item.id);
    else this.#arm(item);
  }

  /** 자리가 나면 기다리는 장을 앞에서부터 띄운다(보일 때 다시 읽지 않는다) */
  #promote() {
    while (this.queue.length > 0) {
      const head = this.queue[0];
      if (!(this.visible.length === 0 || this.#fits(this.visible, head) || this.#floor(head))) break;
      this.queue = this.queue.slice(1);
      this.#show(head);
    }
  }

  #closed(id: number, reason: ToastCloseReason): unknown {
    this.#disarm(id);
    this.#timeouts.delete(id);
    this.#merge.delete(id);
    const cbs = (this.#parts.get(id) ?? []).flatMap((p) => (p.onclose ? [p.onclose] : []));
    this.#parts.delete(id);
    const results = cbs.map((cb) => cb(reason));
    const promises = results.filter((r): r is Promise<unknown> => r instanceof Promise);
    if (promises.length === 0) return results[0];
    return Promise.allSettled(promises);
  }

  #disarm(id: number) {
    for (const p of this.#parts.get(id) ?? []) {
      if (p.timer) clearTimeout(p.timer);
      p.timer = undefined;
    }
  }

  /** 보이는 장의 수명 타이머를 몫마다 건다(danger·sticky·멈춤 중에는 걸지 않는다. 이미 걸린 몫은 그대로 센다) */
  #arm(item: ToastItem) {
    if (item.sticky || this.#held) return;
    const id = item.id;
    const ms = this.#timeouts.get(id) ?? TOAST_MS;
    for (const p of this.#parts.get(id) ?? []) {
      if (!p.timer) p.timer = setTimeout(() => this.#expire(id, p), ms);
    }
  }

  /** 도착할 때 한 번 상주 라이브 영역으로 읽는다(ADR-0033, DC-60 ④) */
  #speak(item: ToastItem) {
    const text = toastSpeech(item, platform.os);
    if (item.kind === 'danger') announcer.alert(text);
    else announcer.say(text);
  }
}

export const toasts = new ToastStore();
