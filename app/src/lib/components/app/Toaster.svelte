<script lang="ts">
  // 토스트 묶음(components.md §2.13, DC-60·DC-61): 창 아래 본문 열 가운데에 최대 3장을 쌓는다(새 것이 아래, 장 사이 16px).
  // - 자리: 아래에 붙은 카드 바닥 줄이 고정(sticky)이면 그 줄 실제 높이 위로, 풀리면 `--edge` 자리로(DC-61, DC-34와 같은 실측값).
  // - 높이 상한 B = 창 높이 − 툴바 아래끝 − `--control-h` − `--edge`(올라간 만큼 뺀다): 툴바는 덮지 않고 그 아래 컨트롤 한 개 높이가
  //   늘 남는다. 넘치면 묶음이 세로로 스크롤한다(장을 숨기거나 자르지 않음, DC-60 ⑭). 넘친 묶음 안에 포커스 요소가 없으면
  //   스크롤 영역이 tabindex 0 + 장 글을 이름으로 갖는다.
  // - 자리를 재 store에 넘긴다(`space`·`measure`): 보이는 장 수 상한 n은 store가 정한다(DC-60 ③·⑮).
  // - 포인터가 묶음 위이거나 포커스가 묶음 안이면 보이는 모든 장의 타이머를 멈춘다(DC-60 ⑤).
  // - 닫힌 장 안에 있던 포커스는 body로 떨어지지 않는다: 남은 장의 같은 자리 단추, 없으면 사건 전 자리(DC-60 ⑦, ADR-0033).
  // - 빠진 장은 퇴장 전환이 끝난 뒤에 떼어 낸다(그동안 inert).
  import { tick, untrack } from 'svelte';
  import { toasts, type ToastItem, type ToastSpace } from '../../stores/toast.svelte';
  import { leaveMotion } from '../ui/focus';
  import Toast from '../ui/Toast.svelte';
  import { applyToastFit } from '../ui/toastFit';

  interface Shown {
    item: ToastItem;
    leaving: boolean;
  }

  let shown = $state<Shown[]>([]);
  let col = $state<HTMLElement | null>(null);
  let probe = $state<HTMLElement | null>(null);
  /** 카드 바닥 줄 위로 올라간 높이(px) */
  let lift = $state(0);
  /** 묶음 높이 상한(px, 재기 전 null) */
  let bandMax = $state<number | null>(null);
  let overflow = $state(false);
  /** 묶음 넘침·높이를 다시 잰다(묶음 효과가 단다) */
  let refreshBand: (() => void) | null = null;
  let labelIds = $state('');
  const cancels = new Map<number, () => void>();

  // Mod+Z 대상 = 보이는 되돌리기 가운데 가장 최근 것(DC-60 ⑥): 그 장만 단축키를 알린다
  const undoTarget = $derived([...toasts.visible].reverse().find((i) => i.undo)?.id ?? null);

  $effect(() => {
    const vis = toasts.visible;
    untrack(() => sync(vis));
  });

  /** store의 보이는 장 순서를 따르고, 빠진 장은 제자리에 두고 퇴장시킨다 */
  function sync(vis: ToastItem[]) {
    const ids = new Set(vis.map((i) => i.id));
    const leavingNow = shown.filter((s) => !ids.has(s.item.id));
    const next: Shown[] = vis.map((item) => ({ item, leaving: false }));
    // 빠진 장을 옛 자리 순서대로 끼운다(옛 앞 이웃 뒤)
    for (const s of leavingNow) {
      const i = shown.indexOf(s);
      const prev = shown.slice(0, i).reverse().find((p) => next.some((n) => n.item.id === p.item.id));
      const at = prev ? next.findIndex((n) => n.item.id === prev.item.id) + 1 : 0;
      next.splice(at, 0, { item: s.item, leaving: true });
    }
    shown = next;
    for (const s of leavingNow) if (!s.leaving) void leave(s.item.id);
  }

  async function leave(id: number) {
    await tick();
    const el = col?.querySelector<HTMLElement>(`[data-toast="${id}"] .notice-toast`);
    const done = () => {
      cancels.delete(id);
      shown = shown.filter((s) => !(s.leaving && s.item.id === id));
    };
    if (el) cancels.set(id, leaveMotion(el, done));
    else done();
  }

  $effect(() => () => {
    for (const c of cancels.values()) c();
  });

  // ── 사건 전 자리(DC-60 ⑦): 바깥에서 묶음으로 포커스가 들어올 때 그 자리를 기억한다 ──
  let before: HTMLElement | null = null;
  let hovering = false;
  let focusWithin = false;
  function syncHold() {
    toasts.hold(hovering || focusWithin);
  }
  function onfocusin(e: FocusEvent) {
    const from = e.relatedTarget;
    if (from instanceof HTMLElement && !col?.contains(from)) before = from;
    focusWithin = true;
    syncHold();
  }
  function onfocusout(e: FocusEvent) {
    const to = e.relatedTarget;
    if (to instanceof Node && col?.contains(to)) return;
    focusWithin = false;
    syncHold();
  }
  function onmouseover() {
    if (hovering) return;
    hovering = true;
    syncHold();
  }
  function onmouseout(e: MouseEvent) {
    const to = e.relatedTarget;
    if (to instanceof Node && col?.contains(to)) return;
    hovering = false;
    syncHold();
  }

  /** 장이 닫힌다. 포커스가 그 장 안이었으면 남은 장의 같은 자리 단추로, 없으면 사건 전 자리로 옮긴다 */
  async function close(item: ToastItem, reason: Parameters<typeof toasts.dismiss>[1]) {
    const slot = col?.querySelector<HTMLElement>(`[data-toast="${item.id}"]`);
    const active = document.activeElement;
    const had = !!slot && !!active && slot.contains(active);
    const role = had && active instanceof Element && active.closest('.notice-close') ? 'close' : 'action';
    const live = shown.filter((s) => !s.leaving);
    const idx = live.findIndex((s) => s.item.id === item.id);
    toasts.dismiss(item.id, reason);
    if (!had) return;
    await tick();
    const now = document.activeElement;
    // 다른 쪽(행 복귀 등)이 이미 포커스를 옮겼으면 건드리지 않는다
    if (now && now !== document.body && !col?.contains(now)) return;
    const rest = shown.filter((s) => !s.leaving);
    const target = rest[Math.min(Math.max(idx, 0), rest.length - 1)];
    if (target) {
      const el = col?.querySelector<HTMLElement>(`[data-toast="${target.item.id}"]`);
      const btn =
        (role === 'action' ? el?.querySelector<HTMLElement>('.notice-actions button') : null) ??
        el?.querySelector<HTMLElement>('.notice-close');
      btn?.focus();
      return;
    }
    if (before?.isConnected && !before.closest('[inert]')) before.focus();
  }

  // ── 재기: 묶음 높이·자리·상한(DC-60 ③·⑭·⑮) ──
  /** CSS 길이 토큰을 px로(값을 박지 않는다) */
  function tokenPx(name: string): number {
    if (!probe) return 0;
    const el = document.createElement('div');
    el.style.position = 'absolute';
    el.style.height = `var(${name})`;
    probe.append(el);
    const v = el.getBoundingClientRect().height;
    el.remove();
    return v;
  }

  /** 카드 바닥 줄이 고정 상태면 그 높이(풀렸거나 없으면 0) */
  function footerLift(): number {
    const f = document.querySelector<HTMLElement>('.main .card-footer');
    if (!f || getComputedStyle(f).position !== 'sticky') return 0;
    return Math.ceil(f.getBoundingClientRect().height);
  }

  /** 아직 그리지 않은 장의 높이: 같은 폭의 숨은 자리에서 같은 모양으로 잰다 */
  function measureItem(item: ToastItem): number {
    const live = col?.querySelector<HTMLElement>(`[data-toast="${item.id}"]`);
    if (live) return live.getBoundingClientRect().height;
    if (!probe) return 0;
    const box = document.createElement('div');
    box.className = `notice notice-toast tone-${item.kind}`;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'icon icon-md');
    const text = document.createElement('div');
    text.className = 'notice-text';
    const body = document.createElement('div');
    body.textContent = item.message;
    text.append(body);
    box.append(icon, text);
    if (item.action) {
      const acts = document.createElement('div');
      acts.className = 'notice-actions';
      const b = document.createElement('button');
      b.className = 'btn btn-sm';
      const l = document.createElement('span');
      l.className = 'btn-label';
      l.textContent = item.action.label;
      b.append(l);
      acts.append(b);
      box.append(acts);
    }
    const x = document.createElement('button');
    x.className = 'icon-btn icon-btn-sm notice-close';
    const xi = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    xi.setAttribute('class', 'icon');
    x.append(xi);
    box.append(x);
    probe.append(box);
    applyToastFit(box);
    const h = box.getBoundingClientRect().height;
    box.remove();
    return h;
  }

  function measureSpace() {
    if (!col || !probe) return;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const bar = document.querySelector('.toolbar')?.getBoundingClientRect();
    const barBottom = bar ? Math.max(0, bar.bottom) : 0;
    const barH = bar ? bar.height : 0;
    const edge = tokenPx('--edge');
    const controlH = tokenPx('--control-h');
    lift = footerLift();
    const band = Math.max(0, Math.floor(vh - barBottom - controlH - edge - lift));
    bandMax = band;
    const narrow = vw < 600 || document.documentElement.getAttribute('data-text-scale') === 'x-large';
    const space: ToastSpace = { narrow, band, limit: Math.min(band, Math.floor(vh / 2 - barH - edge)) };
    toasts.space = space;
    toasts.lift = lift;
    toasts.relayout();
    // 상한이 바뀌어도 묶음 크기가 그대로면 ResizeObserver가 안 불린다: 넘침 판정을 DOM 갱신 뒤 다시 한다
    // (창을 줄이는 중간 프레임의 넘침 표시가 남아 768로 되돌린 뒤에도 스크롤 영역으로 남았다)
    void tick().then(() => refreshBand?.());
  }

  $effect(() => {
    if (!col || !probe || typeof ResizeObserver === 'undefined') return;
    toasts.measure = measureItem;
    measureSpace();
    // 한 프레임에 한 번만 잰다(목록이 자주 바뀌어도 레이아웃을 거듭 읽지 않는다)
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measureSpace();
      });
    };
    const ro = new ResizeObserver(schedule);
    const bar = document.querySelector('.toolbar');
    if (bar) ro.observe(bar);
    ro.observe(document.documentElement);
    const main = document.querySelector('.main');
    // 카드가 열리고 닫히거나 바닥 줄 고정이 풀리면 자리가 바뀐다
    const mo = new MutationObserver(schedule);
    if (main) mo.observe(main, { childList: true, subtree: true });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-sticky', 'data-text-scale'] });
    window.addEventListener('resize', schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', schedule);
      toasts.measure = null;
      toasts.space = null;
      toasts.lift = 0;
    };
  });

  // 묶음의 실제 높이(상한 적용)를 store에 둔다: App이 스크롤 영역 끝을 그만큼 비운다(DC-60 ⑧, DC-61).
  // 넘치면 묶음 스크롤 영역에 키보드로 닿게 하고 장 글로 이름을 단다(포커스 요소가 없을 때만, DC-60 ⑭)
  $effect(() => {
    const el = col;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = (refreshBand = () => {
      toasts.height = shown.length > 0 ? el.offsetHeight : 0;
      overflow = el.scrollHeight > el.clientHeight + 1;
      const focusable = el.querySelector('button, a[href], [tabindex="0"]:not(.col)');
      if (overflow && !focusable) {
        el.tabIndex = 0;
        labelIds = [...el.querySelectorAll<HTMLElement>('.notice-text > [id]')].map((n) => n.id).join(' ');
      } else {
        el.removeAttribute('tabindex');
        labelIds = '';
      }
    });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true, subtree: true });
    // 들어오고 나가는 움직임의 transform도 스크롤 넘침에 들어간다: 움직임이 끝나면 다시 잰다(크기는 그대로라 ResizeObserver가 안 불린다)
    el.addEventListener('transitionend', update);
    el.addEventListener('animationend', update);
    update();
    return () => {
      ro.disconnect();
      mo.disconnect();
      el.removeEventListener('transitionend', update);
      el.removeEventListener('animationend', update);
      refreshBand = null;
      toasts.height = 0;
    };
  });
</script>

<div class="toaster" style:--p={lift > 0 ? `${lift}px` : undefined}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="col toast-band"
    bind:this={col}
    data-overflow={overflow ? '' : undefined}
    style:--p={bandMax != null ? `${bandMax}px` : 'none'}
    aria-labelledby={labelIds || undefined}
    role={labelIds ? 'region' : undefined}
    {onfocusin}
    {onfocusout}
    {onmouseover}
    {onmouseout}
  >
    {#each shown as s (s.item.id)}
      <div class="toast-card" inert={s.leaving || undefined} data-leaving={s.leaving ? '' : undefined}>
        <Toast
          item={s.item}
          {undoTarget}
          onclose={(reason) => void close(s.item, reason ?? 'dismiss')}
        />
      </div>
    {/each}
  </div>
  <!-- 높이 재기 자리(같은 폭, 보이지 않음, 읽히지 않음) -->
  <div class="col toast-probe" bind:this={probe} aria-hidden="true" inert></div>
</div>
