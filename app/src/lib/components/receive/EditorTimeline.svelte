<script lang="ts">
  // 구간 편집 타임라인(range-editor.md §7, D67). 시간 영역 group 하나: (확대했을 때만) 범위 막대 · 눈금 · 영상 트랙 · 소리 트랙 ·
  // 구간 밖 흐림 · 위아래 띠 · 지금 위치선 · 손잡이 둘. 좌표는 모두 `rangeView`의 순수 변환(`view` = 보이는 범위)을 거치고,
  // x와 폭은 트랙 칸(.track)의 rect에서 잰다(이름 칸을 뺀 시간 축. group의 rect를 쓰면 이름 칸만큼 어긋난다, §7.4).
  // 이 컴포넌트는 값을 고치지 않는다: 손잡이는 `onmove`(초안 쪽 계산은 부모), 보이는 범위는 `onview`, 탐색은 `onseek`으로 알린다.
  // 끌기 중에는 보이는 범위가 고정이다(RE13): 휠은 `preventDefault`만 하고 범위 막대·눈금 조작은 부모가 `dragging`으로 막는다.
  import { onDestroy } from 'svelte';
  import { t } from '../../copy/ko';
  import { formatClock, formatClockLong } from '../../format/duration';
  import { clampHandle, handleBounds, handleKey, seekKey, type Handle } from '../../rangeEdit';
  import {
    MIN_VIEW_SECS,
    offscreenPair,
    TICK_LABEL_PX,
    dragViewEdge,
    panBy,
    placement,
    reveal,
    scrollThumb,
    secsAtX,
    startAtThumbX,
    visibleTicks,
    wheelIntent,
    wheelPanSecs,
    xOfSecs,
    zoomAt,
    zoomFactor,
    zoomed,
    type View,
  } from '../../rangeView';
  import { platform } from '../../stores/platform.svelte';
  import Icon from '../ui/Icon.svelte';
  import { isImeKey } from '../ui/focus';

  interface Props {
    /** 타임라인 길이(초, 정수가 아니어도 된다) */
    length: number;
    /** 손잡이 값(초, `rangeEdit.selection`의 결과) */
    start: number;
    end: number;
    /** 띠를 그리는가. false면(순서가 뒤집힘) 손잡이 둘만 그린다 */
    band: boolean;
    /** 지금 위치(초). 영상이 결합되기 전에는 null이라 위치선을 그리지 않는다(PS11) */
    position: number | null;
    /** 영상과 결합돼 있는가: 눈금·트랙 누름 탐색은 결합 중에만 한다 */
    coupled: boolean;
    /** 보이는 범위(부모가 가진다) */
    view: View;
    /** 시간 영역 group의 `aria-describedby`(안내 줄 id) */
    describedby?: string;
    /** 좁은 레이아웃: 이름 칸을 접는다(트랙 이름은 장식이라 정보 손실이 없다, §6.3). 신호는 부모가 읽는다(DL13) */
    narrow?: boolean;
    /** 구간 줄 칸의 id: 손잡이 slider의 `aria-controls`(같은 쪽 칸, §7.4) */
    fieldIds?: { start: string; end: string };
    /** 시간 영역 group 요소(칸 blur 탐색의 예외 판정·포커스 보관용) */
    el?: HTMLElement | null;
    onmove: (h: Handle, secs: number, phase: 'drag' | 'commit') => void;
    onseek: (secs: number) => void;
    onview: (v: View) => void;
    /** 따라가기를 끌 때(휠·범위 막대·눈금 두 번 누르기·화면 밖 손잡이) */
    onfollow?: (following: boolean) => void;
    /** 손잡이 끌기가 시작·끝났을 때(끌기 중에는 키 확대·범위 조작을 막는다, RE13) */
    ondrag?: (active: boolean) => void;
    /** 끌기를 Esc로 취소했을 때(부모가 누르기 전 초안으로 되돌린다) */
    oncancel?: () => void;
    /**
     * 길이를 모를 때(UI 개편 M15 DC-50): 같은 높이의 빈 트랙 면만 그리고 그 안 세로 가운데에 이 문장을 한 번 둔다.
     * 눈금·띠·손잡이·위치선·범위 막대는 그리지 않는다(slider 0). group의 aria-describedby가 이 문장 id도 가리킨다
     */
    empty?: { id: string; text: string } | null;
  }

  let {
    length,
    start,
    end,
    band,
    position,
    coupled,
    view,
    describedby,
    narrow = false,
    fieldIds,
    el = $bindable(null),
    onmove,
    onseek,
    onview,
    onfollow,
    ondrag,
    oncancel,
    empty = null,
  }: Props = $props();

  const uid = $props.id();
  const groupId = `${uid}-time`;

  let trackEl: HTMLDivElement | null = $state(null);
  /** 트랙 칸 폭(px). 눈금 간격 계산용. 첫 측정 전에는 0이라 눈금이 없다 */
  let trackW = $state(0);
  /** 눈금 글자 한 개가 차지하는 폭(선에서 글자 끝까지, px). 글자 크기 설정을 따라 커진다(Y4). 첫 측정 전·jsdom은 상수 */
  let tickLabelW = $state(TICK_LABEL_PX);
  let tickProbe: HTMLSpanElement | null = $state(null);

  const isZoomed = $derived(zoomed(view, length));
  /** 그릴 손잡이. 길이를 모를 때는 없다(DC-50 ③: slider 0) */
  const handles = $derived<Handle[]>(empty ? [] : ['start', 'end']);
  const sel = $derived({ start, end, band });
  const bounds = $derived({
    start: handleBounds('start', sel, length),
    end: handleBounds('end', sel, length),
  });
  const tickList = $derived(visibleTicks(view, trackW, tickLabelW));

  /** 띠·흐림의 보이는 범위 안 비율(0..1로 자른다) */
  const fraction = (secs: number) => Math.min(1, Math.max(0, xOfSecs(secs, 1, view)));
  const bandA = $derived(fraction(Math.min(start, end)));
  const bandB = $derived(fraction(Math.max(start, end)));
  /** 띠 폭: 시작에서 시작한 바깥 상자 안의 비율. 요소마다 사용자 속성은 --p 하나뿐이라 두 겹으로 나눠 그린다(DL7) */
  const bandW = $derived(bandA < 1 ? (bandB - bandA) / (1 - bandA) : 0);
  /** 범위 막대의 구간 위치(전체 길이 기준 비율) */
  const selA = $derived(length > 0 ? Math.min(1, Math.max(0, Math.min(start, end) / length)) : 0);
  const selB = $derived(length > 0 ? Math.min(1, Math.max(0, Math.max(start, end) / length)) : 0);
  const selW = $derived(selA < 1 ? (selB - selA) / (1 - selA) : 0);

  function valueNow(h: Handle): number {
    const b = bounds[h];
    const v = Math.floor(h === 'start' ? start : end);
    return Math.min(b.max, Math.max(b.min, v));
  }
  const valueOf = (h: Handle) => (h === 'start' ? start : end);
  const placeOf = (h: Handle) => placement(Math.min(length, Math.max(0, valueOf(h))), view);
  /** 같은 쪽 밖에 둘이면 시간 순서대로 가로로 나란히(DC-46 ②): 가장자리 칩(edge)과 그 안쪽 옆 칩(next) */
  const pairOf = (h: Handle) => offscreenPair(placeOf('start'), placeOf('end'), h);

  function measure() {
    if (trackEl) trackW = trackEl.getBoundingClientRect().width;
    // 선에서 글자 끝까지 = 표지의 눈금 칸 기준 왼쪽(--space-4) + 폭(정수로 반올림되므로 1을 더한다).
    // 상수보다 좁으면 상수(기본 글자 크기의 간격 그대로). jsdom은 둘 다 0이라 상수
    if (tickProbe) tickLabelW = Math.max(TICK_LABEL_PX, tickProbe.offsetLeft + tickProbe.offsetWidth + 1);
  }
  $effect(() => {
    if (!trackEl) return;
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(trackEl);
    // 글자 크기 설정이 바뀌면 표지 글자 폭이 바뀐다
    if (tickProbe) ro.observe(tickProbe);
    return () => ro.disconnect();
  });

  function trackRect(): { left: number; width: number } {
    const r = trackEl?.getBoundingClientRect();
    return { left: r?.left ?? 0, width: r?.width ?? 0 };
  }

  function setView(next: View) {
    if (next.start === view.start && next.span === view.span) return;
    onview(next);
  }

  /** `--hit-min`(마우스 24, coarse 40)을 px로. 읽지 못하면 24 */
  function hitMin(): number {
    const n = Number.parseFloat(el ? getComputedStyle(el).getPropertyValue('--hit-min') : '');
    return Number.isFinite(n) && n > 0 ? n : 24;
  }

  // ---- 손잡이 ----
  /** 끌고 있는 손잡이와 마지막으로 낸 값(놓을 때 commit으로 다시 낸다). offset = 누른 점과 앵커의 거리(px) */
  let drag: { h: Handle; last: number | null; offset: number; node: HTMLElement; pointerId: number } | null = null;

  function release(d: NonNullable<typeof drag>) {
    try {
      d.node.releasePointerCapture?.(d.pointerId);
    } catch {
      // 이미 놓인 캡처다
    }
  }

  function endDrag() {
    drag = null;
    ondrag?.(false);
  }

  // 끌기 중에 사라지면(길이를 잃는 등) 부모의 `dragging`이 남지 않게 끝났다고 알린다
  onDestroy(() => {
    if (drag) endDrag();
  });

  /** 끌기를 취소한다. 끌고 있지 않았으면 false (Esc 사다리 처리기가 받은 것으로 칠지 정한다) */
  export function cancelDrag(): boolean {
    const d = drag;
    if (!d) return false;
    release(d);
    endDrag();
    oncancel?.();
    return true;
  }

  function down(h: Handle, e: PointerEvent) {
    if (e.button !== 0) return;
    // 기본 동작(글자 선택·포커스)은 막고 포커스는 직접 준다
    e.preventDefault();
    const node = e.currentTarget as HTMLElement;
    node.focus();
    const cur = valueOf(h);
    if (placeOf(h) !== 'inside') {
      // 화면 밖 손잡이는 끌지 않는다: 값은 그대로 두고 보이는 범위만 옮긴다(RE12)
      onfollow?.(false);
      setView(reveal(view, cur, length));
      return;
    }
    const r = trackRect();
    drag = { h, last: null, offset: e.clientX - (r.left + xOfSecs(cur, r.width, view)), node, pointerId: e.pointerId };
    ondrag?.(true);
    try {
      node.setPointerCapture?.(e.pointerId);
    } catch {
      // 캡처를 못 잡아도 끌기는 이어진다(손잡이 위에서만 움직임이 온다)
    }
  }

  /**
   * 끌기 값: 보이는 범위 안으로 자른다(RE13: 끌기 중에는 범위가 고정이고 가장자리 자동 이동은 없다).
   * 부모가 값을 내림하므로 보이는 범위가 실수여도(휠 확대 뒤) 안쪽 정수가 되게 하한은 올림, 상한은 내림으로 자른다
   */
  function dragSecs(x: number): number {
    const v = secsAtX(x, trackRect().width, view);
    const lo = Math.ceil(view.start);
    const hi = Math.floor(view.start + view.span);
    return lo > hi ? v : Math.min(hi, Math.max(lo, v));
  }

  function move(h: Handle, e: PointerEvent) {
    if (!drag || drag.h !== h) return;
    const v = dragSecs(e.clientX - drag.offset - trackRect().left);
    drag.last = v;
    onmove(h, v, 'drag');
  }

  function up(h: Handle, e: PointerEvent) {
    if (!drag || drag.h !== h) return;
    const d = drag;
    // 움직이지 않았으면(last == null) commit하지 않는다. pointercancel은 마지막 끌기 값으로 commit한다
    let v: number | null = null;
    if (e.type === 'pointercancel') v = d.last;
    else if (d.last != null) {
      v = dragSecs(e.clientX - d.offset - trackRect().left);
    }
    endDrag();
    if (v != null) onmove(h, v, 'commit');
  }

  function keydown(h: Handle, e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.key === 'Escape') {
      // 끌기 중이면 취소하고 여기서 멈춘다(RE16 (1)). 아니면 위(편집 화면 뿌리)가 규칙대로 처리한다
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      cancelDrag();
      return;
    }
    // 끌기 중에는 Esc 말고 값도 보이는 범위도 바꾸지 않는다(RE13)
    if (drag) return;
    const step = handleKey(e.key, { shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey });
    if (step == null) return;
    e.preventDefault();
    const cur = valueOf(h);
    const target = step === 'min' ? -Infinity : step === 'max' ? Infinity : cur + step;
    const other = band ? (h === 'start' ? end : start) : null;
    const v = clampHandle(h, target, other, length);
    if (v == null) return;
    onmove(h, v, 'commit');
    // 바뀐 값이 보이게 범위를 옮긴다(포커스만으로는 옮기지 않는다)
    const next = reveal(view, v, length);
    if (next.start !== view.start || next.span !== view.span) {
      onfollow?.(false);
      onview(next);
    }
  }

  // ---- 지금 위치 slider(UI 개편 M15 DC-44 ②, APG Media Seek Slider) ----
  // 결합된 동안 하나. 보이는 선(.position)은 장식(aria-hidden)이고, 눈금 줄 높이의 --hit-min 정사각 손잡이가 slider다.
  // 보이는 범위 밖이면 그쪽 가장자리에 붙는다(포커스가 있는 채로 확대해도 요소가 사라지지 않게)
  const posShown = $derived(!empty && coupled && position != null);
  const posPlace = $derived(position == null ? 'inside' : placement(Math.min(length, Math.max(0, position)), view));
  const posNow = $derived(position == null ? 0 : Math.min(Math.floor(length), Math.max(0, Math.floor(position))));
  const posText = $derived(
    t('rangeEditor.position.value', { current: formatClockLong(posNow), total: formatClockLong(Math.floor(length)) }),
  );

  /** 키로 옮긴 위치가 보이게 범위를 옮긴다(조작 줄 [N초 뒤로·앞으로]처럼 따라가기를 켠다) */
  function posSeek(secs: number) {
    const v = Math.min(length, Math.max(0, secs));
    onseek(v);
    onfollow?.(true);
    setView(reveal(view, v, length));
  }

  function posKey(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const step = seekKey(e.key, { shift: false, alt: false, ctrl: false, meta: false });
    const target = step != null ? (position ?? 0) + step : e.key === 'Home' ? 0 : e.key === 'End' ? length : null;
    if (target == null) return;
    // 뿌리 처리기는 slider 위의 ←/→를 탐색하지 않는다(두 번 옮기지 않는다)
    e.preventDefault();
    posSeek(target);
  }

  /** 손잡이 끌기 = 탐색(보이는 범위 안으로 자른다). 누르기만 하면 옮기지 않는다 */
  let posDrag: { pointerId: number; node: HTMLElement } | null = null;
  function posDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const node = e.currentTarget as HTMLElement;
    node.focus();
    posDrag = { pointerId: e.pointerId, node };
    try {
      node.setPointerCapture?.(e.pointerId);
    } catch {
      // 캡처를 못 잡아도 손잡이 위 움직임으로 이어진다
    }
  }
  function posMove(e: PointerEvent) {
    if (!posDrag || e.pointerId !== posDrag.pointerId) return;
    const r = trackRect();
    const v = secsAtX(e.clientX - r.left, r.width, view);
    onseek(Math.min(view.start + view.span, Math.max(view.start, v)));
  }
  function posUp() {
    const d = posDrag;
    posDrag = null;
    try {
      d?.node.releasePointerCapture?.(d.pointerId);
    } catch {
      // 이미 놓였다
    }
  }

  // ---- 트랙 ----
  function trackDown(e: PointerEvent) {
    if (e.button !== 0 || !coupled) return;
    if ((e.target as Element).closest('[role="slider"], [role="scrollbar"]')) return;
    const r = trackRect();
    onseek(secsAtX(e.clientX - r.left, r.width, view));
  }

  /** 눈금 줄 두 번 누르기: 그 자리를 중심으로 ×2 확대(포인터 하나로 하는 확대, WCAG 2.5.1, §7.2) */
  function rulerDbl(e: MouseEvent) {
    const r = trackRect();
    const next = zoomAt(view, 2, secsAtX(e.clientX - r.left, r.width, view), length, MIN_VIEW_SECS);
    if (next.start === view.start && next.span === view.span) return;
    onfollow?.(false);
    onview(next);
  }

  // ---- 휠(§7.3) ----
  function onwheel(e: WheelEvent) {
    const r = trackRect();
    const intent = wheelIntent(e, { mac: platform.isMac, trackW: r.width });
    if (!intent) return;
    if (drag) {
      e.preventDefault();
      return;
    }
    if (intent.kind === 'zoom') {
      if (length < MIN_VIEW_SECS) return;
      // 상하한에 닿아 더 안 바뀌어도 처리한 것으로 친다(바깥 확대·스크롤로 새지 않게)
      e.preventDefault();
      const anchor = secsAtX(e.clientX - r.left, r.width, view);
      const next = zoomAt(view, zoomFactor(intent.dyPx), anchor, length, MIN_VIEW_SECS);
      if (next.start === view.start && next.span === view.span) return;
      onfollow?.(false);
      onview(next);
      return;
    }
    if (!isZoomed) return;
    const res = panBy(view, wheelPanSecs(intent.px, r.width, view.span), length);
    if (!res.moved) return;
    e.preventDefault();
    onfollow?.(false);
    onview(res.view);
  }

  // Svelte의 onwheel 속성은 passive라 preventDefault가 안 된다: 직접 { passive: false }로 단다
  $effect(() => {
    const node = el;
    if (!node) return;
    node.addEventListener('wheel', onwheel, { passive: false });
    return () => node.removeEventListener('wheel', onwheel);
  });

  // ---- 범위 막대(§7.5) ----
  let thumbEl: HTMLSpanElement | null = $state(null);
  // 엄지 폭·위치는 계산값이라 DOM에 직접 쓴다(DS2). 최소 폭은 --hit-min이고 끌기 식(startAtThumbX)과 같은 scrollThumb를 쓴다
  $effect(() => {
    if (!thumbEl) return;
    const th = scrollThumb(view, length, trackW, hitMin());
    thumbEl.style.width = `${th.w}px`;
    thumbEl.style.left = `${th.x}px`;
  });
  const valueNowPct = $derived(length - view.span > 0 ? Math.round((view.start / (length - view.span)) * 100) : 0);
  const viewText = $derived(
    t('rangeEditor.viewport.value.label', {
      from: formatClockLong(Math.floor(view.start)),
      to: formatClockLong(Math.floor(view.start + view.span)),
    }),
  );

  /** base = 누를 때의 보이는 범위, x0 = 누른 clientX. 가장자리 끌기는 누른 점에서의 이동량(px)만 시간으로 바꾼다 */
  type SbDrag = { kind: 'move' | 'start' | 'end'; offset: number; node: HTMLElement; pointerId: number; base: View; x0: number };
  let sbDrag: SbDrag | null = null;
  let sbEl: HTMLDivElement | null = $state(null);

  function barRect(): { left: number; width: number } {
    const r = sbEl?.getBoundingClientRect();
    return { left: r?.left ?? 0, width: r?.width ?? 0 };
  }

  function sbGrab(kind: SbDrag['kind'], e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    sbEl?.focus();
    const bar = barRect();
    const th = scrollThumb(view, length, bar.width, hitMin());
    const anchor = kind === 'move' ? th.x : kind === 'start' ? th.x : th.x + th.w;
    const node = e.currentTarget as HTMLElement;
    sbDrag = { kind, offset: e.clientX - bar.left - anchor, node, pointerId: e.pointerId, base: view, x0: e.clientX };
    onfollow?.(false);
    try {
      node.setPointerCapture?.(e.pointerId);
    } catch {
      // 캡처를 못 잡아도 이어진다
    }
  }

  function sbMove(kind: SbDrag['kind'], e: PointerEvent) {
    if (!sbDrag || sbDrag.kind !== kind) return;
    // 다른 포인터의 움직임이거나 누르지 않은 마우스 움직임이면 낡은 끌기 상태다(놓음을 못 받은 경우): 지우고 무시한다
    if (e.pointerId !== sbDrag.pointerId || (e.pointerType === 'mouse' && e.buttons === 0)) {
      sbDrag = null;
      return;
    }
    const bar = barRect();
    if (kind === 'move') {
      const x = e.clientX - bar.left - sbDrag.offset;
      setView({ start: startAtThumbX(x, view, length, bar.width, hitMin()), span: view.span });
      return;
    }
    // 가장자리 끌기: 반대쪽 끝을 고정하고 움직인 끝만 옮긴다. 엄지 폭은 최소 폭 때문에 시간에 비례하지 않으므로
    // 엄지 위치가 아니라 누른 점에서의 이동량(px)을 막대 비율(길이/폭)로 시간에 옮긴다
    if (!(bar.width > 0)) return;
    const b = sbDrag.base;
    const dSecs = ((e.clientX - sbDrag.x0) / bar.width) * length;
    setView(dragViewEdge(b, kind, (kind === 'start' ? b.start : b.start + b.span) + dSecs, length, MIN_VIEW_SECS));
  }

  function sbUp() {
    sbDrag = null;
  }

  // 가장자리 끌기로 전체 보기에 닿으면 막대가 끌기 도중 사라져 놓음이 오지 않는다: 낡은 끌기 상태를 지운다
  $effect.pre(() => {
    if (!isZoomed) sbDrag = null;
  });

  /** 엄지 밖 막대를 누르면 그쪽으로 1 span 옮긴다 */
  function sbDown(e: PointerEvent) {
    if (e.button !== 0) return;
    if ((e.target as Element).closest('.sb-thumb')) return;
    const bar = barRect();
    const th = scrollThumb(view, length, bar.width, hitMin());
    const x = e.clientX - bar.left;
    const dir = x < th.x ? -1 : x > th.x + th.w ? 1 : 0;
    if (dir === 0) return;
    onfollow?.(false);
    setView(panBy(view, dir * view.span, length).view);
  }

  function sbKey(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    let next: View | null = null;
    const step = e.shiftKey ? view.span : view.span * 0.1;
    switch (e.key) {
      case 'ArrowLeft':
        next = panBy(view, -step, length).view;
        break;
      case 'ArrowRight':
        next = panBy(view, step, length).view;
        break;
      case 'PageUp':
        next = panBy(view, -view.span, length).view;
        break;
      case 'PageDown':
        next = panBy(view, view.span, length).view;
        break;
      case 'Home':
        next = { start: 0, span: view.span };
        break;
      case 'End':
        next = { start: length - view.span, span: view.span };
        break;
      default:
        return;
    }
    e.preventDefault();
    onfollow?.(false);
    setView(next);
  }
</script>

<!-- 시간 영역: 눌러도 포커스는 이 그룹이 받아 키가 뿌리로 올라간다. 칸 blur 탐색은 data-timeline으로 알아본다 -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class={['tl-area', narrow && 'narrow']}
  role="group"
  id={groupId}
  aria-label={t('rangeEditor.timeline.title')}
  aria-describedby={empty ? [describedby, empty.id].filter(Boolean).join(' ') : describedby}
  aria-keyshortcuts={empty ? undefined : 'Plus Minus 0'}
  tabindex="-1"
  data-timeline
  bind:this={el}
>
  <div class="labels" aria-hidden="true">
    {#if isZoomed}<div class="label-sb"></div>{/if}
    <div class="label-ruler"></div>
    <div class="label label-video">{t('rangeEditor.track.video.label')}</div>
    <div class="label label-audio">{t('rangeEditor.track.audio.label')}</div>
  </div>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="track" bind:this={trackEl} onpointerdown={trackDown}>
    {#if isZoomed && !empty}
      <!-- 보이는 범위 막대: 엄지 몸통 = 끌어 이동, 양 끝 8px = 끌어 폭 조절 -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div
        class="sb"
        role="scrollbar"
        tabindex="0"
        bind:this={sbEl}
        aria-label={t('rangeEditor.viewport.label')}
        aria-orientation="horizontal"
        aria-controls={groupId}
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={valueNowPct}
        aria-valuetext={viewText}
        onpointerdown={sbDown}
        onkeydown={sbKey}
      >
        <span class="sb-rail"></span>
        {#if band}
          <span class="sb-sel" style:--p={selA}><span class="sb-sel-in" style:--p={selW}></span></span>
        {/if}
        <span class="sb-thumb" bind:this={thumbEl} onpointerdown={(e) => sbGrab('move', e)} onpointermove={(e) => sbMove('move', e)} onpointerup={sbUp} onpointercancel={sbUp}>
          <span class="sb-edge" data-edge="start" onpointerdown={(e) => sbGrab('start', e)} onpointermove={(e) => sbMove('start', e)} onpointerup={sbUp} onpointercancel={sbUp}></span>
          <span class="sb-edge" data-edge="end" onpointerdown={(e) => sbGrab('end', e)} onpointermove={(e) => sbMove('end', e)} onpointerup={sbUp} onpointercancel={sbUp}></span>
        </span>
      </div>
    {/if}

    <div class="axis">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="ruler" aria-hidden="true" ondblclick={rulerDbl}>
        <!-- 눈금 글자 폭 표지(보이지 않음): 가장 긴 눈금 글자로 잰다 -->
        {#if !empty}
          <span class="tick-label tick-probe" bind:this={tickProbe}>{formatClock(Math.max(length, 0))}</span>
          {#each tickList as s (s)}
            <span class="tick" style:--p={xOfSecs(s, 1, view)}><span class="tick-label">{formatClock(s)}</span></span>
          {/each}
        {/if}
      </div>
      <div class={['lanes', empty && 'lanes-empty']}>
        <div class="lane lane-video" data-lane="video" aria-hidden="true"></div>
        <div class="lane lane-audio" data-lane="audio" aria-hidden="true"></div>
        {#if empty}
          <!-- 길이 모름(DC-50 ②): 빈 트랙 자리 안 세로 가운데에 한 번. 넘치면 트랙 칸이 문장 높이까지 늘어난다 -->
          <p id={empty.id} class="lack">{empty.text}</p>
        {:else if band}
          <!-- 흐림은 트랙 줄에만(눈금 줄은 덮지 않는다), 띠는 구간의 위아래 -->
          <div class="shade" aria-hidden="true">
            <!-- 고대비에서만 칠하는 구간 안쪽 면(DC-46 ①: 안 Highlight·밖 Canvas). 보통·다크는 흐림 + 띠라 그리지 않는다 -->
            <span class="fill" style:--p={bandA}><span class="fill-in" style:--p={bandW}></span></span>
            <span class="dim dim-before" style:--p={bandA}></span>
            <span class="dim dim-after" style:--p={bandB}></span>
            <span class="band band-top" style:--p={bandA}><span class="band-in" style:--p={bandW}></span></span>
            <span class="band band-bottom" style:--p={bandA}><span class="band-in" style:--p={bandW}></span></span>
          </div>
        {/if}
        <!-- 지금 위치선: 흐림·띠 위, 손잡이 아래(DOM 순서가 쌓임 순서다). 머리는 눈금 줄 아래 --space-8 자리(글자 칸 아래)라 위로 그만큼만 뻗는다(DC-46 ③) -->
        {#if !empty && coupled && position != null && placement(position, view) === 'inside'}
          <div class="position" aria-hidden="true" style:--p={xOfSecs(position, 1, view)}></div>
        {/if}
        {#if posShown}
          <div class={['pos-anchor', posPlace !== 'inside' && `pos-pinned pos-pinned-${posPlace}`]} style:--p={fraction(position ?? 0)}>
            <div
              class="pos-knob"
              role="slider"
              tabindex="0"
              data-placement={posPlace}
              aria-label={t('rangeEditor.position.label')}
              aria-valuemin="0"
              aria-valuemax={Math.floor(length)}
              aria-valuenow={posNow}
              aria-valuetext={posText}
              onpointerdown={posDown}
              onpointermove={posMove}
              onpointerup={posUp}
              onpointercancel={posUp}
              onkeydown={posKey}
            ></div>
          </div>
        {/if}
        {#each handles as h (h)}
          {@const place = placeOf(h)}
          {@const pair = pairOf(h)}
          <div class={['anchor', `anchor-${h}`, place !== 'inside' && `pinned pinned-${place}`, pair && `pair-${pair}`]} style:--p={fraction(valueOf(h))}>
            <div
              class="thumb"
              role="slider"
              tabindex="0"
              data-side={h}
              data-placement={place}
              data-pair={pair ?? undefined}
              aria-label={t(h === 'start' ? 'range.start' : 'range.end')}
              aria-controls={fieldIds?.[h]}
              aria-valuemin={bounds[h].min}
              aria-valuemax={bounds[h].max}
              aria-valuenow={valueNow(h)}
              aria-valuetext={place === 'inside'
                ? formatClockLong(valueNow(h))
                : t('rangeEditor.offscreen.label', { time: formatClockLong(valueNow(h)) })}
              onpointerdown={(e) => down(h, e)}
              onpointermove={(e) => move(h, e)}
              onpointerup={(e) => up(h, e)}
              onpointercancel={(e) => up(h, e)}
              onkeydown={(e) => keydown(h, e)}
            >
              {#if place !== 'inside'}<Icon name={place === 'before' ? 'chevron-left' : 'chevron-right'} size="sm" />{/if}
            </div>
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  /* 이름 칸 + 트랙 칸 두 칸 격자. 좁은 레이아웃은 이름 칸을 접는다(부모가 표지 신호를 읽어 narrow를 준다, DL13) */
  .tl-area {
    display: grid;
    grid-template-columns: var(--timeline-label-w) minmax(0, 1fr);
    /* 끝 손잡이의 누름 영역(::before)이 트랙 오른쪽 밖으로 나오므로 가로 스크롤이 생기지 않게 안쪽으로 들인다 */
    padding-inline-end: var(--space-12);
    background: var(--surface);
  }
  .tl-area.narrow {
    grid-template-columns: minmax(0, 1fr);
    /* 이름 칸이 없으면 시작 손잡이의 누름 영역(왼쪽으로 24)이 화면 밖으로 나가므로 왼쪽도 들인다 */
    padding-inline-start: var(--space-8);
  }
  .tl-area.narrow .labels {
    display: none;
  }
  .labels {
    min-width: 0;
    overflow: hidden;
  }
  .label-sb {
    height: var(--hit-min);
  }
  /* 눈금 줄 높이 = max(--hit-min, 눈금 글자 줄 + --space-8)(DC-46 ③, rangeView.rulerHeight): 기본 24·크게 28·아주 크게 38 */
  .label-ruler {
    height: max(var(--hit-min), calc(var(--leading-caption) + var(--space-8)));
  }
  .label {
    display: flex;
    align-items: center;
    padding-inline-end: var(--space-8);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }
  .label-video {
    height: var(--timeline-lane-h);
  }
  .label-audio {
    height: var(--timeline-lane-sm-h);
  }
  .track {
    position: relative;
    min-width: 0;
    touch-action: none;
  }

  /* 범위 막대 */
  .sb {
    position: relative;
    display: flex;
    align-items: center;
    height: var(--hit-min);
  }
  .sb-rail {
    position: absolute;
    inset-inline: 0;
    height: var(--space-4);
    border-radius: var(--radius-pill);
    background: var(--track);
  }
  /* 구간 위치: 바깥 상자가 시작에서 시작하고 안쪽 상자가 폭이다 */
  .sb-sel {
    position: absolute;
    left: calc(var(--p) * 100%);
    right: 0;
    height: var(--space-4);
  }
  .sb-sel-in {
    display: block;
    width: calc(var(--p) * 100%);
    height: 100%;
    background: var(--accent-ink);
  }
  /* 엄지: 폭·위치는 JS가 DOM에 쓴다(최소 폭 --hit-min) */
  .sb-thumb {
    position: absolute;
    top: calc((var(--hit-min) - var(--space-12)) / 2);
    box-sizing: border-box;
    height: var(--space-12);
    border: 2px solid var(--fg);
    border-radius: var(--radius-badge);
    background: transparent;
  }
  /* 가장자리 끌기 영역: 엄지 양 끝 8px, 누름 영역은 바깥으로 편다 */
  .sb-edge {
    position: absolute;
    top: 0;
    bottom: 0;
    width: var(--space-8);
  }
  .sb-edge[data-edge='start'] {
    left: calc(0px - var(--space-4));
  }
  .sb-edge[data-edge='end'] {
    right: calc(0px - var(--space-4));
  }

  .axis {
    position: relative;
  }
  /* 글자 칸은 위, 그 아래 --space-8은 위치선 머리 자리다(머리가 글자를 덮지 않는다, DF-25) */
  .ruler {
    position: relative;
    height: max(var(--hit-min), calc(var(--leading-caption) + var(--space-8)));
  }
  .tick {
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(var(--p) * 100%);
    width: 0;
    border-inline-start: 1px solid var(--border-strong);
  }
  .tick-label {
    position: absolute;
    top: 0;
    left: var(--space-4);
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
    white-space: nowrap;
  }
  .tick-probe {
    visibility: hidden;
  }
  .lanes {
    position: relative;
  }
  /* 길이 모름(DC-50): 트랙 두 칸 높이는 그대로이고, 문장이 넘치면(아주 크게·좁은 폭) 칸이 문장 높이까지 늘어난다 */
  .lanes-empty {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(var(--timeline-lane-h), auto) minmax(var(--timeline-lane-sm-h), auto);
  }
  .lanes-empty > .lane {
    grid-column: 1;
    height: auto;
  }
  .lanes-empty > .lane-video {
    grid-row: 1;
  }
  .lanes-empty > .lane-audio {
    grid-row: 2;
  }
  /* 타임라인이 없는 까닭을 말하는 유일한 글자라 12px --fg-muted가 아니라 본문 크기 --fg다(foundations §3) */
  .lack {
    position: relative;
    grid-column: 1;
    grid-row: 1 / span 2;
    align-self: center;
    margin: 0;
    padding: var(--space-4) var(--space-8);
    font-size: var(--text-body);
    line-height: var(--leading-body);
    color: var(--fg);
    text-align: center;
  }
  .lane {
    width: 100%;
  }
  .lane-video {
    height: var(--timeline-lane-h);
    background: var(--surface-pressed);
  }
  .lane-audio {
    height: var(--timeline-lane-sm-h);
    background: var(--surface-2);
  }
  /* 흐림·띠: 트랙 줄 위. 클릭은 트랙으로 통과한다 */
  /* 고대비 구간 안쪽 칠: 바깥 상자가 구간 시작에서 시작하고 안쪽 상자가 폭이다(띠와 같은 두 겹, DL7). 보통·다크에는 없다 */
  .fill {
    display: none;
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(var(--p) * 100%);
    right: 0;
  }
  .fill-in {
    display: block;
    width: calc(var(--p) * 100%);
    height: 100%;
  }
  .shade {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .dim {
    position: absolute;
    top: 0;
    bottom: 0;
    background: var(--range-dim);
  }
  .dim-before {
    left: 0;
    width: calc(var(--p) * 100%);
  }
  .dim-after {
    left: calc(var(--p) * 100%);
    right: 0;
  }
  /* 띠: 바깥 상자가 구간 시작에서 시작하고 안쪽 상자가 구간 폭이다. 두께는 --timeline-band-w(대비 증가에서 굵다) */
  .band {
    position: absolute;
    left: calc(var(--p) * 100%);
    right: 0;
    height: var(--timeline-band-w);
  }
  .band-in {
    display: block;
    width: calc(var(--p) * 100%);
    height: 100%;
    background: var(--accent-ink);
  }
  .band-top {
    top: 0;
  }
  .band-bottom {
    bottom: 0;
  }
  @media (prefers-contrast: more) {
    /* 흐림 α를 줄이지 않고 띠를 굵게 해 구분한다(foundations §2.5) */
    .band {
      height: calc(var(--timeline-band-w) * 1.5);
    }
  }
  /* 지금 위치선: 머리는 눈금 글자 칸 아래(눈금 줄 아랫변에 붙음), 선은 머리 윗변에서 트랙 아래끝까지(DC-46 ③).
     손잡이보다 아래, 흐림·띠보다 위 */
  .position {
    position: absolute;
    top: calc(0px - var(--space-8));
    bottom: 0;
    left: calc(var(--p) * 100%);
    width: 0;
    border-inline-start: 2px solid var(--fg);
    pointer-events: none;
  }
  .position::before {
    content: '';
    position: absolute;
    top: 0;
    left: calc(0px - var(--space-6));
    width: var(--space-12);
    height: var(--space-8);
    background: var(--fg);
    border-bottom-left-radius: var(--radius-badge);
    border-bottom-right-radius: var(--radius-badge);
  }

  /* 지금 위치 slider: 눈금 줄 아랫변에 붙은 --hit-min 정사각(≥ 24×24, coarse 40), 위치선 머리가 아래쪽 가운데에 온다.
     면은 투명이고 보이는 것은 위치선과 머리다(포커스 링은 전역 :focus-visible) */
  .pos-anchor {
    position: absolute;
    top: 0;
    left: calc(var(--p) * 100%);
    width: 0;
    height: 0;
  }
  .pos-anchor.pos-pinned-before {
    left: 0;
  }
  .pos-anchor.pos-pinned-after {
    left: 100%;
  }
  .pos-knob {
    position: absolute;
    top: calc(0px - var(--hit-min));
    left: calc(0px - var(--hit-min) / 2);
    width: var(--hit-min);
    height: var(--hit-min);
    border-radius: var(--radius-badge);
    touch-action: none;
  }
  /* 보이는 범위 밖이면 위치선이 없으므로 가장자리 손잡이에 머리만 그린다(손잡이 아랫변 = 눈금 줄 아랫변에 붙음) */
  .pos-pinned .pos-knob::before {
    content: '';
    position: absolute;
    bottom: 0;
    left: calc(50% - var(--space-6));
    width: var(--space-12);
    height: var(--space-8);
    background: var(--fg);
    border-bottom-left-radius: var(--radius-badge);
    border-bottom-right-radius: var(--radius-badge);
  }

  /* 손잡이 앵커: 너비 0, 구간 바깥쪽으로 12px 몸통과 24px 누름 영역 */
  .anchor {
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(var(--p) * 100%);
    width: 0;
  }
  .thumb {
    position: absolute;
    top: 0;
    bottom: 0;
    box-sizing: border-box;
    width: var(--timeline-handle-w);
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--accent-ink);
    border: 1px solid var(--surface);
    /* 몸통은 누르지 않는다: 누름은 바깥쪽 영역(::before)만 받아 붙은 상대 손잡이를 가리지 않는다 */
    pointer-events: none;
  }
  .anchor:not(.pinned) .thumb[data-side='start'] {
    right: 0;
    border-top-left-radius: var(--radius-badge);
    border-bottom-left-radius: var(--radius-badge);
  }
  .anchor:not(.pinned) .thumb[data-side='end'] {
    left: 0;
    border-top-right-radius: var(--radius-badge);
    border-bottom-right-radius: var(--radius-badge);
  }
  /* 가운데 세로 그립 */
  .thumb::after {
    content: '';
    width: var(--space-2);
    height: var(--space-24);
    background: var(--surface);
  }
  .thumb::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    width: var(--hit-min);
    pointer-events: auto;
  }
  .thumb[data-side='start']::before {
    right: 0;
  }
  .thumb[data-side='end']::before {
    left: 0;
  }
  .thumb:active {
    background: var(--accent-pressed);
  }

  /* 화면 밖 손잡이: 가장자리에 붙인 32×64 꼴. 안의 chevron 하나. 같은 쪽 둘이면 시간 순서대로 가로로 나란히(DC-46 ②) */
  .anchor.pinned-before {
    left: 0;
  }
  .anchor.pinned-after {
    left: 100%;
  }
  .pinned .thumb {
    width: var(--space-32);
    top: 50%;
    bottom: auto;
    height: calc(2 * var(--space-32));
    margin-top: calc(0px - var(--space-32));
    pointer-events: auto;
    color: var(--surface);
  }
  .pinned .thumb::before,
  .pinned .thumb::after {
    display: none;
  }
  .pinned-before .thumb {
    left: 0;
    border-top-right-radius: var(--radius-control);
    border-bottom-right-radius: var(--radius-control);
  }
  .pinned-after .thumb {
    right: 0;
    border-top-left-radius: var(--radius-control);
    border-bottom-left-radius: var(--radius-control);
  }
  /* 앞쪽: 시작 칩이 가장자리(x = 0), 끝 칩이 그 오른쪽 / 뒤쪽: 끝 칩이 오른쪽 가장자리, 시작 칩이 그 왼쪽 */
  .pinned-before.pair-next .thumb {
    left: var(--space-32);
  }
  .pinned-after.pair-next .thumb {
    right: var(--space-32);
  }

  @media (forced-colors: active) {
    .lane {
      background: Canvas;
      border: 1px solid CanvasText;
    }
    .dim {
      display: none;
    }
    /* 길이 모름 문장은 두 트랙 경계에 걸친다: 고대비에서는 경계선(CanvasText)이 글자 밑을 가로질러 밑줄처럼 보이므로
       글자 상자만 Canvas로 덮는다(M15 리뷰 처리 캡처 nolen-F1366) */
    .lack {
      justify-self: center;
      background: Canvas;
    }
    /* 구간 안쪽 트랙 면을 칠하고(DC-46 ①) 위아래 띠 선은 CanvasText */
    .fill {
      display: block;
    }
    .fill-in,
    .sb-sel-in {
      background: Highlight;
    }
    /* 범위 막대의 바탕 레일(전체 길이 선)은 CanvasText(검증 v1 visual2-8): 작성자 면(--track)이 바탕과 같아져 엄지와 구간만 떴다.
       구간(Highlight)이 그 위에 그려진다 */
    .sb-rail {
      background: CanvasText;
    }
    /* 칠이 두 트랙의 경계선(CanvasText)을 덮으므로 칠 안에서는 같은 자리에 HighlightText 선을 다시 긋는다(M16 리뷰 캡처 D1:
       칠 안에서 영상·소리 트랙이 한 면으로 합쳐졌다) */
    .fill-in {
      position: relative;
    }
    .fill-in::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      top: calc(var(--timeline-lane-h) - var(--timeline-band-w) / 2);
      height: var(--timeline-band-w);
      background: HighlightText;
    }
    .band-in {
      background: CanvasText;
    }
    /* 손잡이 몸통은 칠(Highlight)과 맞닿으므로 Highlight·CanvasText 몸통을 쓰지 않는다(흰 고대비에서 칠과 약 1.4:1).
       ButtonFace 몸통 + ButtonText 2px 테두리(짝 규칙 rb-D-25). 한쪽만 밖인 칩은 칠 위에 오므로(구간이 가장자리까지 칠해진다) 같은 짝이다 */
    .thumb {
      background: ButtonFace;
      border: 2px solid ButtonText;
    }
    .thumb::after {
      background: ButtonText;
    }
    .pinned .thumb {
      color: ButtonText;
    }
    /* 같은 쪽 밖 칩 둘(DC-46 ② 조건별 표 forced "현행 색"): 구간이 통째로 화면 밖이라 칠이 없고 칩은 Canvas 트랙 위에 온다.
       현행대로 Highlight 몸통 + CanvasText 테두리 + HighlightText chevron(고른 구간의 끝이라는 표시) */
    .pinned:is(.pair-edge, .pair-next) .thumb {
      background: Highlight;
      border-color: CanvasText;
      color: HighlightText;
    }
    /* 위치선: CanvasText 심 + 양옆 Canvas 1px 테두리(칠 안·밖 어디서나 바로 옆 면과 대비, DC-46 ①) */
    .position {
      border-inline-start-color: CanvasText;
      outline: 1px solid Canvas;
    }
    .position::before,
    .pos-pinned .pos-knob::before {
      background: CanvasText;
    }
    /* 범위 막대 엄지도 같은 짝: CanvasText 테두리 + 바깥 Canvas 1px(구간 표시 Highlight 위를 지날 때) */
    .sb-thumb {
      border-color: CanvasText;
      outline: 1px solid Canvas;
    }
  }
</style>
