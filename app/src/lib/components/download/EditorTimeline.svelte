<script lang="ts">
  // 다운로드 창의 타임라인(docs/design/system/components.md §2.49, ADR-0807): 트랙 하나 위에 고른 구간·받은 구간(빗금)·지금 위치·손잡이 둘.
  // 값을 고치지 않는다. 손잡이는 `onmove`, 지금 위치는 `onseek`, 보이는 범위는 `onview`로 알린다.
  // 좌표는 모두 트랙(.axis)의 자리에서 잰다. 손잡이를 끄는 동안 보이는 범위는 움직이지 않는다.
  import { onDestroy } from 'svelte';
  import { t } from '../../copy/ko';
  import type { Span } from '../../download/rules';
  import { formatClockLong } from '../../format/duration';
  import { clampHandle, handleBounds, handleKey, seekKey, type Handle } from '../../rangeEdit';
  import {
    KEY_ZOOM_FACTOR,
    MIN_VIEW_SECS,
    dragViewEdge,
    offscreenPair,
    panBy,
    placement,
    reveal,
    scrollThumb,
    secsAtX,
    startAtThumbX,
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
    /** 길이(초). 정수가 아니어도 된다 */
    length: number;
    start: number;
    end: number;
    /** 구간이 맞는가. 아니면 손잡이만 그린다 */
    band: boolean;
    position: number;
    /** 지금 위치를 옮길 수 있는가 */
    seekable: boolean;
    /** 이미 받았거나 목록에 있는 구간 */
    marks?: readonly Span[];
    view: View;
    describedby?: string;
    fieldIds?: Record<Handle, string>;
    el?: HTMLElement | null;
    onmove: (h: Handle, secs: number, phase: 'drag' | 'commit') => void;
    onseek: (secs: number, phase: 'drag' | 'commit') => void;
    onview: (v: View) => void;
    onfollow?: (following: boolean) => void;
    ondrag?: (active: boolean) => void;
    /** 끌기를 Esc로 취소했다 */
    oncancel?: () => void;
  }
  let {
    length,
    start,
    end,
    band,
    position,
    seekable,
    marks = [],
    view,
    describedby,
    fieldIds,
    el = $bindable(null),
    onmove,
    onseek,
    onview,
    onfollow,
    ondrag,
    oncancel,
  }: Props = $props();

  const uid = $props.id();
  const groupId = `${uid}-time`;
  const HANDLES: readonly Handle[] = ['start', 'end'];
  const NAME = { start: 'download.handle.start', end: 'download.handle.end' } as const;

  let axis: HTMLElement | null = $state(null);
  let axisW = $state(0);

  const isZoomed = $derived(zoomed(view, length));
  const bounds = $derived({ start: handleBounds('start', { start, end, band }, length), end: handleBounds('end', { start, end, band }, length) });
  const valueOf = (h: Handle) => (h === 'start' ? start : end);
  const placeOf = (h: Handle) => placement(Math.min(length, Math.max(0, valueOf(h))), view);
  const nowOf = (h: Handle) => Math.min(bounds[h].max, Math.max(bounds[h].min, Math.floor(valueOf(h))));
  /** 보이는 범위 안의 몫(0..1) */
  const part = (secs: number) => Math.min(1, Math.max(0, xOfSecs(secs, 1, view)));

  // 자리는 계산값이라 요소에 직접 쓴다(components.md DS2, CSP)
  const at = (p: number) => (node: HTMLElement) => {
    node.style.left = `${p * 100}%`;
  };
  const span = (a: number, b: number) => (node: HTMLElement) => {
    node.style.left = `${a * 100}%`;
    node.style.width = `${(b - a) * 100}%`;
  };

  $effect(() => {
    const node = axis;
    if (!node) return;
    const measure = () => (axisW = node.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  });

  function rect(node: HTMLElement | null) {
    const r = node?.getBoundingClientRect();
    return { left: r?.left ?? 0, width: r?.width ?? 0 };
  }

  function show(next: View) {
    if (next.start !== view.start || next.span !== view.span) onview(next);
  }

  function capture(node: HTMLElement, id: number) {
    try {
      node.setPointerCapture?.(id);
    } catch {
      // 못 잡아도 그 위에서 움직이는 동안은 이어진다
    }
  }

  function letGo(node: HTMLElement, id: number) {
    try {
      node.releasePointerCapture?.(id);
    } catch {
      // 이미 놓였다
    }
  }

  // ---- 손잡이 ----
  /** `offset`: 누른 점과 손잡이 자리의 거리. 잡는 순간 튀지 않게 한다 */
  let drag: { h: Handle; last: number | null; offset: number; node: HTMLElement; id: number } | null = null;

  function endDrag() {
    drag = null;
    ondrag?.(false);
  }
  onDestroy(() => {
    if (drag) endDrag();
  });

  /** 끌고 있었으면 취소하고 참 */
  export function cancelDrag(): boolean {
    if (!drag) return false;
    letGo(drag.node, drag.id);
    endDrag();
    oncancel?.();
    return true;
  }

  function down(h: Handle, e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const node = e.currentTarget as HTMLElement;
    node.focus();
    // 화면 밖 손잡이는 끌지 않고 그쪽을 보인다
    if (placeOf(h) !== 'inside') {
      onfollow?.(false);
      show(reveal(view, valueOf(h), length));
      return;
    }
    const r = rect(axis);
    drag = { h, last: null, offset: e.clientX - r.left - xOfSecs(valueOf(h), r.width, view), node, id: e.pointerId };
    ondrag?.(true);
    capture(node, e.pointerId);
  }

  /** 보이는 범위 안의 정수 초로 자른다(부모가 내림한다) */
  function dragSecs(x: number): number {
    const r = rect(axis);
    const v = secsAtX(x - r.left, r.width, view);
    const lo = Math.ceil(view.start);
    const hi = Math.floor(view.start + view.span);
    return lo > hi ? v : Math.min(hi, Math.max(lo, v));
  }

  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    drag.last = dragSecs(e.clientX - drag.offset);
    onmove(drag.h, drag.last, 'drag');
  }

  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    const v = d.last === null ? null : e.type === 'pointercancel' ? d.last : dragSecs(e.clientX - d.offset);
    endDrag();
    // 누르기만 했으면 값은 그대로다
    if (v !== null) onmove(d.h, v, 'commit');
  }

  function handleKeydown(h: Handle, e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.key === 'Escape') {
      if (!cancelDrag()) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (drag) return;
    const step = handleKey(e.key, { shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey });
    if (step === null) return;
    e.preventDefault();
    const target = step === 'min' ? -Infinity : step === 'max' ? Infinity : valueOf(h) + step;
    const v = clampHandle(h, target, band ? (h === 'start' ? end : start) : null, length);
    if (v === null) return;
    onmove(h, v, 'commit');
    const next = reveal(view, v, length);
    if (next.start === view.start && next.span === view.span) return;
    onfollow?.(false);
    onview(next);
  }

  // ---- 지금 위치: 트랙 전체가 누름 자리다 ----
  const now = $derived(Math.min(Math.floor(length), Math.max(0, Math.floor(position))));
  let seeking: { node: HTMLElement; id: number; last: number } | null = null;

  function seekDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const node = e.currentTarget as HTMLElement;
    node.focus();
    seeking = { node, id: e.pointerId, last: dragSecs(e.clientX) };
    capture(node, e.pointerId);
    onseek(seeking.last, 'commit');
  }
  function seekMove(e: PointerEvent) {
    if (!seeking || e.pointerId !== seeking.id) return;
    seeking.last = dragSecs(e.clientX);
    onseek(seeking.last, 'drag');
  }
  function seekUp(e: PointerEvent) {
    if (!seeking || e.pointerId !== seeking.id) return;
    const d = seeking;
    seeking = null;
    letGo(d.node, d.id);
    onseek(d.last, 'commit');
  }
  function seekKeydown(e: KeyboardEvent) {
    if (isImeKey(e) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const step = seekKey(e.key, { shift: false, alt: false, ctrl: false, meta: false });
    const target = step !== null ? position + step : e.key === 'Home' ? 0 : e.key === 'End' ? length : null;
    if (target === null) return;
    e.preventDefault();
    const v = Math.min(length, Math.max(0, target));
    onseek(v, 'commit');
    onfollow?.(true);
    show(reveal(view, v, length));
  }

  /** 두 번 누르면 그 자리를 넓힌다(포인터만으로 하는 확대) */
  function zoomHere(e: MouseEvent) {
    if (length < MIN_VIEW_SECS) return;
    const r = rect(axis);
    const next = zoomAt(view, KEY_ZOOM_FACTOR, secsAtX(e.clientX - r.left, r.width, view), length, MIN_VIEW_SECS);
    if (next.start === view.start && next.span === view.span) return;
    onfollow?.(false);
    onview(next);
  }

  // ---- 휠: 옮기기, Mod와 함께면 확대 ----
  function wheel(e: WheelEvent) {
    const r = rect(axis);
    const intent = wheelIntent(e, { mac: platform.isMac, trackW: r.width });
    if (!intent) return;
    if (drag) return e.preventDefault();
    if (intent.kind === 'zoom') {
      if (length < MIN_VIEW_SECS) return;
      // 더 넓힐 수 없어도 바깥으로 새지 않게 한다
      e.preventDefault();
      const next = zoomAt(view, zoomFactor(intent.dyPx), secsAtX(e.clientX - r.left, r.width, view), length, MIN_VIEW_SECS);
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
  // onwheel 속성은 passive라 막을 수 없다
  $effect(() => {
    const node = el;
    if (!node) return;
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  });

  // ---- 보이는 범위 막대 ----
  let bar: HTMLElement | null = $state(null);
  /** 끄는 동안 바뀌지 않는 것: 누를 때의 범위와 자리 */
  let barDrag: { kind: 'move' | Handle; offset: number; id: number; base: View; x: number } | null = null;

  /** 막대의 가장 짧은 폭(px). 읽지 못하면 24 */
  function hitMin(): number {
    const n = Number.parseFloat(el ? getComputedStyle(el).getPropertyValue('--hit-min') : '');
    return n > 0 ? n : 24;
  }
  const thumb = (node: HTMLElement) => {
    const th = scrollThumb(view, length, axisW, hitMin());
    node.style.left = `${th.x}px`;
    node.style.width = `${th.w}px`;
  };
  const barNow = $derived(length > view.span ? Math.round((view.start / (length - view.span)) * 100) : 0);

  function barDown(kind: 'move' | Handle, e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    bar?.focus();
    const r = rect(bar);
    const th = scrollThumb(view, length, r.width, hitMin());
    barDrag = { kind, offset: e.clientX - r.left - th.x, id: e.pointerId, base: view, x: e.clientX };
    onfollow?.(false);
    capture(e.currentTarget as HTMLElement, e.pointerId);
  }
  function barMove(e: PointerEvent) {
    if (!barDrag) return;
    // 놓은 것을 못 들었다
    if (e.pointerId !== barDrag.id || (e.pointerType === 'mouse' && e.buttons === 0)) {
      barDrag = null;
      return;
    }
    const r = rect(bar);
    if (!(r.width > 0)) return;
    const { kind, base } = barDrag;
    if (kind === 'move') return show({ start: startAtThumbX(e.clientX - r.left - barDrag.offset, view, length, r.width, hitMin()), span: view.span });
    const secs = ((e.clientX - barDrag.x) / r.width) * length;
    show(dragViewEdge(base, kind, (kind === 'start' ? base.start : base.start + base.span) + secs, length, MIN_VIEW_SECS));
  }
  const barUp = () => (barDrag = null);
  $effect.pre(() => {
    if (!isZoomed) barDrag = null;
  });
  function barPage(e: PointerEvent) {
    if (e.button !== 0) return;
    const r = rect(bar);
    const th = scrollThumb(view, length, r.width, hitMin());
    const x = e.clientX - r.left;
    const dir = x < th.x ? -1 : x > th.x + th.w ? 1 : 0;
    if (dir === 0) return;
    onfollow?.(false);
    show(panBy(view, dir * view.span, length).view);
  }
  function barKeydown(e: KeyboardEvent) {
    if (isImeKey(e) || e.altKey || e.ctrlKey || e.metaKey) return;
    const step = e.shiftKey ? view.span : view.span * 0.1;
    const by: Record<string, number> = { ArrowLeft: -step, ArrowRight: step, PageUp: -view.span, PageDown: view.span, Home: -length, End: length };
    if (!(e.key in by)) return;
    e.preventDefault();
    onfollow?.(false);
    show(panBy(view, by[e.key], length).view);
  }
</script>

<!-- 휠과 확대 키를 받는 묶음. 시각 칸은 data-timeline으로 초점이 이리로 오는지 본다 -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="timeline"
  role="group"
  id={groupId}
  tabindex="-1"
  aria-label={t('rangeEditor.timeline.title')}
  aria-describedby={describedby}
  aria-keyshortcuts="Plus Minus 0"
  data-timeline
  data-focus-container
  bind:this={el}
>
  <div class="track">
    <div class="axis" bind:this={axis}>
      {#each marks as m (`${m.start}~${m.end}`)}
        {#if xOfSecs(m.end, 1, view) > 0 && xOfSecs(m.start, 1, view) < 1}
          <span class="taken" aria-hidden="true" data-mark {@attach span(part(m.start), part(m.end))}></span>
        {/if}
      {/each}
      {#if band && part(end) > part(start)}<span class="picked" aria-hidden="true" {@attach span(part(start), part(end))}></span>{/if}
      {#if placement(position, view) === 'inside'}<span class="position" aria-hidden="true" {@attach at(part(position))}></span>{/if}
      <!-- 낭독 순서는 손잡이가 먼저다: 겹침은 layer-sticky로 정한다 -->
      {#each HANDLES as h (h)}
        {const place = $derived(placeOf(h))}
        {const pair = $derived(offscreenPair(placeOf('start'), placeOf('end'), h))}
        <div
          class="handle layer-sticky"
          role="slider"
          tabindex="0"
          data-side={h}
          data-placement={place}
          data-pair={pair ?? undefined}
          data-guide={h === 'start' ? 'handle' : undefined}
          aria-label={t(NAME[h])}
          aria-controls={fieldIds?.[h]}
          aria-valuemin={bounds[h].min}
          aria-valuemax={bounds[h].max}
          aria-valuenow={nowOf(h)}
          aria-valuetext={place === 'inside' ? formatClockLong(nowOf(h)) : t('rangeEditor.offscreen.label', { time: formatClockLong(nowOf(h)) })}
          onpointerdown={(e) => down(h, e)}
          onpointermove={move}
          onpointerup={up}
          onpointercancel={up}
          onkeydown={(e) => handleKeydown(h, e)}
          {@attach at(part(valueOf(h)))}
        >
          <span class="face">{#if place !== 'inside'}<Icon name={place === 'before' ? 'chevron-left' : 'chevron-right'} size="sm" />{/if}</span>
        </div>
      {/each}
      {#if seekable}
        <div
          class="seek"
          role="slider"
          tabindex="0"
          aria-label={t('rangeEditor.position.label')}
          aria-valuemin="0"
          aria-valuemax={Math.floor(length)}
          aria-valuenow={now}
          aria-valuetext={t('rangeEditor.position.value', { current: formatClockLong(now), total: formatClockLong(Math.floor(length)) })}
          onpointerdown={seekDown}
          onpointermove={seekMove}
          onpointerup={seekUp}
          onpointercancel={seekUp}
          ondblclick={zoomHere}
          onkeydown={seekKeydown}
        ></div>
      {/if}
      {#if isZoomed}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          class="bar"
          role="scrollbar"
          tabindex="0"
          aria-label={t('rangeEditor.viewport.label')}
          aria-orientation="horizontal"
          aria-controls={groupId}
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={barNow}
          aria-valuetext={t('rangeEditor.viewport.value.label', { from: formatClockLong(Math.floor(view.start)), to: formatClockLong(Math.floor(view.start + view.span)) })}
          bind:this={bar}
          onpointerdown={barPage}
          onkeydown={barKeydown}
        >
          <!-- 끄는 자리일 뿐이다. 키보드는 막대가 받는다 -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span class="thumb" {@attach thumb} onpointerdown={(e) => barDown('move', e)} onpointermove={barMove} onpointerup={barUp} onpointercancel={barUp}>
            {#each HANDLES as edge (edge)}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <span class="edge" data-edge={edge} onpointerdown={(e) => barDown(edge, e)} onpointermove={barMove} onpointerup={barUp} onpointercancel={barUp}></span>
            {/each}
          </span>
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .timeline {
    flex: 1;
    min-width: 0;
    touch-action: none;
  }
  .track {
    /* 양 끝에 선 손잡이가 설 자리 */
    padding-inline: var(--timeline-handle-w);
    border-radius: var(--radius-control);
    background: var(--bg);
  }
  .axis {
    position: relative;
    /* 안의 겹침 순서가 창 밖으로 새지 않는다 */
    isolation: isolate;
    height: var(--timeline-lane-sm-h);
  }
  .taken,
  .picked,
  .position,
  .handle,
  .seek {
    position: absolute;
    top: 0;
    bottom: 0;
  }
  .taken {
    min-width: var(--space-2);
    background: repeating-linear-gradient(135deg, var(--fg-muted) 0 var(--space-2), transparent var(--space-2) var(--space-6));
    opacity: 0.6;
  }
  .picked {
    box-sizing: border-box;
    border-block: var(--timeline-band-w) solid var(--fg);
    background: var(--separator);
  }
  .position {
    width: var(--space-2);
    margin-inline-start: calc(0px - var(--space-2) / 2);
    background: var(--accent-ink);
    pointer-events: none;
  }
  .seek {
    inset-inline: 0;
    border-radius: var(--radius-control);
  }

  /* 누름 자리. 보이는 것(.face)보다 넓고, 두 손잡이가 붙어 있어도 서로 덮지 않게 바깥쪽으로 더 넓다 */
  .handle {
    display: flex;
    width: calc(var(--hit-min) + var(--space-4));
    border-radius: var(--radius-control);
    touch-action: none;
  }
  .handle::before {
    content: '';
    position: absolute;
    inset: calc(0px - var(--space-6)) 0;
  }
  .handle[data-side='start'] {
    justify-content: flex-end;
    margin-inline-start: calc(0px - var(--hit-min));
    padding-inline-end: var(--space-4);
  }
  .handle[data-side='end'] {
    margin-inline-start: calc(0px - var(--space-4));
    padding-inline-start: var(--space-4);
  }
  /* 구간 바깥쪽에 붙는다: 고른 부분을 가리지 않는다 */
  .face {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: var(--timeline-handle-w);
    background: var(--fg);
    color: var(--raised);
  }
  .handle[data-side='start'] .face {
    border-start-start-radius: var(--radius-control);
    border-end-start-radius: var(--radius-control);
  }
  .handle[data-side='end'] .face {
    border-start-end-radius: var(--radius-control);
    border-end-end-radius: var(--radius-control);
  }
  .face::after {
    content: '';
    width: var(--space-2);
    height: var(--space-12);
    border-radius: var(--radius-pill);
    background: var(--raised);
  }
  /* 링은 보이는 손잡이를 두른다 */
  .handle:focus-visible {
    outline-color: transparent;
  }
  .handle:focus-visible .face {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }

  /* 화면 밖 손잡이: 가장자리에 흐리게 남고, 누르면 그쪽을 보인다 */
  .handle:not([data-placement='inside']) {
    width: var(--hit-min);
    margin: 0;
    padding: 0;
  }
  .handle:not([data-placement='inside']) .face {
    width: 100%;
    border-radius: var(--radius-control);
    background: var(--fg-muted);
  }
  .handle:not([data-placement='inside']) .face::after {
    content: none;
  }
  .handle[data-placement='after'] {
    margin-inline-start: calc(0px - var(--hit-min));
  }
  .handle[data-placement='before'][data-pair='next'] {
    margin-inline-start: var(--hit-min);
  }
  .handle[data-placement='after'][data-pair='next'] {
    margin-inline-start: calc(0px - 2 * var(--hit-min));
  }

  /* 트랙과 시각 사이의 틈에 겹친다: 나타나도 아래가 밀리지 않는다. 보이는 막대는 틈 안에 있고 누름 자리는 시각 이름 줄까지 24다 */
  .bar {
    position: absolute;
    inset-inline: 0;
    top: 100%;
    height: var(--space-24);
  }
  /* 링은 보이는 막대를 두른다 */
  .bar::after {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: var(--space-8);
    border-radius: var(--radius-pill);
    pointer-events: none;
  }
  .bar:focus-visible {
    outline-color: transparent;
  }
  .bar:focus-visible::after {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  .thumb {
    position: absolute;
    top: var(--space-2);
    height: var(--space-4);
    border-radius: var(--radius-pill);
    background: var(--border-strong);
  }
  .thumb::before {
    content: '';
    position: absolute;
    inset-block: calc(0px - var(--space-2)) calc(var(--space-6) - var(--space-24));
    inset-inline: 0;
  }
  .edge {
    position: absolute;
    inset-block: calc(0px - var(--space-2)) calc(var(--space-6) - var(--space-24));
    width: var(--space-8);
  }
  .edge[data-edge='start'] {
    inset-inline-start: 0;
  }
  .edge[data-edge='end'] {
    inset-inline-end: 0;
  }

  @media (forced-colors: active) {
    .track {
      outline: 1px solid CanvasText;
    }
    .taken {
      background: repeating-linear-gradient(135deg, GrayText 0 var(--space-2), transparent var(--space-2) var(--space-6));
    }
    .picked {
      border-color: CanvasText;
      background: Highlight;
    }
    .position {
      background: CanvasText;
      outline: 1px solid Canvas;
    }
    .face,
    .handle:not([data-placement='inside']) .face {
      background: ButtonFace;
      color: ButtonText;
      border: 2px solid ButtonText;
    }
    .face::after {
      background: ButtonText;
    }
    .thumb {
      background: CanvasText;
    }
  }
</style>
