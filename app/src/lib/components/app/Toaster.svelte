<script lang="ts">
  // 토스트 묶음(components.md §2.13, DC-60·DC-61): 창 아래 본문 열 가운데에 최대 3장을 쌓는다(새 것이 아래, 장 사이 16px).
  // - 자리: 아래에 붙은 카드 바닥 줄이 고정(sticky)돼 붙어 있으면 그 줄 실제 위끝 위로(`--edge` 띄움), 풀리면 `--edge` 자리로(DC-61, DC-34와 같은 실측값).
  // - 높이 상한 B = 창 높이 − 툴바 아래끝 − `--control-h` − 링 자리 2 × `--space-4` − 2 × `--edge`(올라간 만큼 뺀다): 툴바는 덮지 않고
  //   그 아래 컨트롤 한 개 높이가 링까지 늘 남는다(스크롤 영역 아래 여백이 묶음 위에 `--edge`를 더 두므로 그만큼도 뺀다, UI 개편 MG2). 넘치면 묶음이 세로로 스크롤한다(장을 숨기거나 자르지 않음, DC-60 ⑭). 넘친 묶음 안에 포커스 요소가 없으면
  //   스크롤 영역이 tabindex 0 + 장 글을 이름으로 갖는다. 링 자리(2 × `--space-4`)만 내주면 묶음 전체가 들어가면 링 자리를 내주고 묶음을 자르지 않는다
  //   (MG2 리뷰 D1: 아주 크게 320×231에서 B 62 < 한 줄 토스트 64라 한 장도 스크롤 상자로 잘렸다. 컨트롤 자체 높이는 그대로 남는다).
  // - 자리를 재 store에 넘긴다(`space`·`measure`): 보이는 장 수 상한 n은 store가 정한다(DC-60 ③·⑮).
  // - 포인터가 묶음 위이거나 포커스가 묶음 안이면 보이는 모든 장의 타이머를 멈춘다(DC-60 ⑤).
  // - 닫힌 장 안에 있던 포커스는 body로 떨어지지 않는다: 남은 장의 같은 자리 단추, 없으면 사건 전 자리(DC-60 ⑦, ADR-0033).
  //   사용자가 닫을 때(close)뿐 아니라 store가 스스로 뺄 때(정보 교체·보류·바깥 dismiss)도 같다(sync가 본다, M9 리뷰 D1).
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
  /** 지켜보는 아래 막대와 그 관찰자(막대는 작업이 생길 때 붙는다) */
  let docked: Element | null = null;
  let dockSize: ResizeObserver | null = null;
  /** 묶음 높이 상한(px, 재기 전 null) */
  let bandMax = $state<number | null>(null);
  /** 링 자리까지 남긴 상한(px)과, 묶음 전체가 들어갈 때 내줄 수 있는 링 자리(px). measureSpace가 잰다 */
  let bandRing = 0;
  let ringGive = 0;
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
    // store가 스스로 뺀 장(교체·보류·바깥 dismiss) 안에 포커스가 있었다: 곧 inert가 되므로 옮길 자리를 미리 잰다
    for (const s of leavingNow) {
      if (s.leaving || rescuing.has(s.item.id)) continue;
      const info = focusInside(s.item.id);
      if (info) void rescue(info);
    }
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

  /** 포커스를 옮길 장(사용자가 닫는 중) */
  const rescuing = new Set<number>();
  interface FocusInfo {
    id: number;
    role: 'close' | 'action';
    idx: number;
  }
  /** 포커스가 그 장 안이면 자리(닫기·동작 단추, 살아 있는 장 가운데 몇째)를, 아니면 null */
  function focusInside(id: number): FocusInfo | null {
    const slot = col?.querySelector<HTMLElement>(`[data-toast="${id}"]`);
    const active = document.activeElement;
    if (!slot || !active || !slot.contains(active)) return null;
    const role = active.closest('.notice-close') ? 'close' : 'action';
    const idx = shown.filter((s) => !s.leaving).findIndex((s) => s.item.id === id);
    return { id, role, idx };
  }

  /** 장이 닫힌다. 포커스가 그 장 안이었으면 남은 장의 같은 자리 단추로, 없으면 사건 전 자리로 옮긴다 */
  async function close(item: ToastItem, reason: Parameters<typeof toasts.dismiss>[1]) {
    const info = focusInside(item.id);
    if (info) rescuing.add(item.id);
    toasts.dismiss(item.id, reason);
    if (info) await rescue(info);
  }

  /** 빠진 장 안에 있던 포커스를 남은 장의 같은 자리 단추로, 없으면 사건 전 자리로 옮긴다 */
  async function rescue({ id, role, idx }: FocusInfo) {
    rescuing.add(id);
    try {
      await tick();
      moveFocus(role, idx);
    } finally {
      rescuing.delete(id);
    }
  }

  function moveFocus(role: FocusInfo['role'], idx: number) {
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
      if (!btn || !el) return;
      // 넘친 묶음(⑭ 스크롤)에서는 받은 장의 위끝을 묶음 위끝에 맞춘다: 그냥 focus()는 단추의 링 자리(scroll-margin)만 맞춰
      // 장 위 테두리가 묶음 위로 잘린 채 남았다(아주 크게 320×231 x-toast-stack-next, MG2 수정 캡처). 단추는 장 안쪽 여백만큼 아래라 링도 보인다
      if (col && overflow) {
        btn.focus({ preventScroll: true });
        const card = el.closest<HTMLElement>('.toast-card') ?? el;
        col.scrollTop += card.getBoundingClientRect().top - col.getBoundingClientRect().top;
      } else btn.focus();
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

  /**
   * 카드 바닥 줄이 고정돼 스크롤 영역 아래에 붙어 있으면, 묶음 아래끝이 그 줄 위끝에서 `--edge`만큼 떨어지도록 올릴 높이(px).
   * 고정이 풀렸거나(좁은 레이아웃·예산 초과) 카드 끝이 화면 안 위쪽에 있어 줄이 붙어 있지 않으면 0(DC-61).
   * 줄 높이만 더하면 모자랐다: 토스트가 뜨면 `.main.has-toast`의 아래 패딩만큼 붙는 자리가 올라가 720×520에서 장이 [받기] 줄을
   * 20px 덮었다(M9 리뷰 D4 장면 `x-card-toast`). 실제 위끝에서 잰다
   */
  function footerLift(): number {
    const f = document.querySelector<HTMLElement>('.main .card-footer');
    const main = f?.closest<HTMLElement>('.main');
    if (!f || !main || getComputedStyle(f).position !== 'sticky') return 0;
    const fr = f.getBoundingClientRect();
    const mr = main.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(main).paddingBottom) || 0;
    if (fr.top >= mr.bottom || fr.bottom < mr.bottom - pad - 1) return 0;
    return Math.max(0, Math.ceil(window.innerHeight - fr.top));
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
    const dock = document.querySelector('.download-bar');
    if (dock !== docked) {
      if (docked) dockSize?.unobserve(docked);
      if (dock) dockSize?.observe(dock);
      docked = dock;
    }
    // 아래 막대(.main 밖)는 늘 붙어 있다: 그 위로 올린다
    const dockH = dock ? dock.getBoundingClientRect().height : 0;
    const above = Math.max(footerLift(), Math.ceil(dockH));
    // 남길 자리 = 컨트롤 한 개 + 위아래 링 자리(scroll-margin) + 스크롤 영역 아래 여백(.main.has-toast scroll-padding-bottom)이 묶음 위에 더 두는 --edge.
    // 옛 식(− controlH − edge)은 포커스가 머무를 띠가 컨트롤보다 --edge만큼 낮아 아주 크게 320×231에서 링이 잘렸다(UI 개편 MG2)
    const ring = tokenPx('--space-4');
    const room = (up: number, head: number) => Math.max(0, Math.floor(vh - head - controlH - 2 * ring - 2 * edge - up));
    ringGive = 2 * ring;
    // 낮은 창에서 막대 위에 한 장도 안 들어가면 차례로 물러난다: 펼친 목록만 덮기 → 막대도 덮기 → 두 줄이 된 위 막대의 주소 줄을
    // 남기는 컨트롤로 치기. 잘려 못 읽는 토스트보다 곧 사라질 토스트가 덮는 쪽이 낫다
    const cards = [...col.children] as HTMLElement[];
    const need = Math.max(controlH, cards.length ? Math.min(...cards.map((c) => c.offsetHeight)) - ringGive : 0);
    const row = Math.ceil(dock?.querySelector('.bar-row')?.getBoundingClientRect().height ?? 0);
    const head = Math.min(barBottom, controlH + ringGive + 1);
    const tries: [number, number][] = [[above, barBottom], ...(row < above && dockH > 0 ? [[row, barBottom] as [number, number]] : []), [0, barBottom], [0, head]];
    const [up, headBottom] = tries.find(([u, b]) => room(u, b) >= need) ?? tries[tries.length - 1];
    lift = up;
    const band = room(up, headBottom);
    bandRing = band;
    bandMax = fitBand(contentHeight(col));
    const narrow = vw < 600 || document.documentElement.getAttribute('data-text-scale') === 'x-large';
    // ⑮의 "툴바 높이"는 링 자리(툴바 위아래 안쪽 여백, MG2)를 뺀 툴바 높이다(사양 계산 예의 57 = 아주 크게 컨트롤 + 아래 선).
    // 링 자리는 포커스 모양의 몫이라 보이는 장 수를 바꾸지 않는다: 넣으면 아주 크게 720×520에서 되돌리기 장 옆에 완료 장이 함께
    // 안 들어갔다(MG2 리뷰 D2). 묶음이 툴바를 덮지 않는 것은 B(툴바 실제 아래끝)가 지킨다
    const barEl = document.querySelector('.toolbar');
    const barPad = barEl ? (parseFloat(getComputedStyle(barEl).paddingTop) || 0) + (parseFloat(getComputedStyle(barEl).paddingBottom) || 0) : 0;
    const barLayout = bar ? Math.max(tokenPx('--toolbar-h'), barH - barPad) : 0;
    const space: ToastSpace = { narrow, band, limit: Math.min(band, Math.floor(vh / 2 - barLayout - edge)) };
    toasts.space = space;
    // App이 스크롤 영역 끝에 비울 몫에서 막대는 뺀다: 스크롤 영역은 막대 위에서 끝난다. 막대를 덮었으면 음수(그만큼 덜 비운다)
    toasts.lift = lift - Math.ceil(dockH);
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
    dockSize = ro;
    if (docked) ro.observe(docked);
    const bar = document.querySelector('.toolbar');
    if (bar) ro.observe(bar);
    ro.observe(document.documentElement);
    const main = document.querySelector('.main');
    // 카드가 열리고 닫히거나 바닥 줄 고정이 풀리면 자리가 바뀐다
    const mo = new MutationObserver(schedule);
    if (main) mo.observe(main, { childList: true, subtree: true });
    // 아래 막대는 .main의 형제로 생기고 사라진다
    if (main?.parentElement) mo.observe(main.parentElement, { childList: true });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-sticky', 'data-text-scale'] });
    window.addEventListener('resize', schedule);
    // 스크롤하면 바닥 줄이 붙고 떨어진다(카드 끝이 화면 안으로 들어옴)
    main?.addEventListener('scroll', schedule, { passive: true });
    return () => {
      main?.removeEventListener('scroll', schedule);
      if (frame) cancelAnimationFrame(frame);
      ro.disconnect();
      dockSize = null;
      mo.disconnect();
      window.removeEventListener('resize', schedule);
      toasts.measure = null;
      toasts.space = null;
      toasts.lift = 0;
    };
  });

  /** 묶음 높이 상한: 링 자리까지 남긴 상한을 넘는 묶음이 링 자리만 내주면 다 들어가면 그 높이(자르지 않음), 아니면 링 자리까지 남긴 상한 */
  function fitBand(content: number): number {
    return content > bandRing && content <= bandRing + ringGive ? Math.ceil(content) : bandRing;
  }

  /** 묶음 안 장들의 배치 높이(사이 간격 포함, transform 무시) */
  function contentHeight(el: HTMLElement): number {
    const kids = [...el.children] as HTMLElement[];
    if (kids.length === 0) return 0;
    const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
    return kids.reduce((sum, k) => sum + k.offsetHeight, 0) + gap * (kids.length - 1);
  }

  // 묶음의 실제 높이(상한 적용)를 store에 둔다: App이 스크롤 영역 끝을 그만큼 비운다(DC-60 ⑧, DC-61).
  // 넘치면 묶음 스크롤 영역에 키보드로 닿게 하고 장 글로 이름을 단다(포커스 요소가 없을 때만, DC-60 ⑭)
  $effect(() => {
    const el = col;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = (refreshBand = () => {
      // 상한을 묶음 내용에 맞춘다(링 자리를 내주면 다 들어갈 때, fitBand). 바뀌면 다음 크기 변화에서 넘침을 다시 잰다
      if (bandMax != null) {
        const fit = fitBand(contentHeight(el));
        if (fit !== bandMax) bandMax = fit;
      }
      toasts.height = shown.length > 0 ? el.offsetHeight : 0;
      // 넘침은 장들의 배치 높이(transform 제외)로 판정한다. scrollHeight는 들어오는 움직임의 translateY를 넣어 재는데,
      // 움직임 끝(transitionend)이 안 오는 경우(reduce에서 속성이 같은 프레임에 지워짐 등) 넘침 표시가 남아 묶음이 스크롤 영역이 되고
      // 맨 아래 장의 바깥 테두리·그림자가 잘렸다(M9 리뷰 D3)
      overflow = contentHeight(el) > el.clientHeight + 1;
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
    // 움직임이 끝나면 한 번 더 잰다(퇴장한 장이 떨어진 뒤 등. 넘침 판정 자체는 transform을 보지 않는다)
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
