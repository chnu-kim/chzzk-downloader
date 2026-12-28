<script lang="ts">
  // 말풍선(docs/design/system/components.md §2.47). 대상 옆에 붙어 짧게 알려 준다. 모달이 아니다: 뒤의 화면은 그대로 눌린다.
  // 부르는 쪽이 붙는 자리를 정한다(position: fixed라 조상에 transform이 없어야 한다). 대상이 바뀔 때만 움직이고
  // 스크롤·크기 변화로 다시 놓을 때는 움직이지 않는다.
  import { untrack } from 'svelte';
  import { announcer } from '../../stores/announce.svelte';
  import Button from './Button.svelte';
  import IconButton from './IconButton.svelte';
  import { clipBox, EDGE, placeCallout } from './callout';
  import { isImeKey } from './focus';
  import type { Box } from './listbox';
  import type { Action, CalloutEntry, CalloutPlacement } from './vocab';

  interface Props {
    anchor: HTMLElement;
    /** 고리를 두를 요소. 없으면 고리도 어둠도 없다 */
    ring?: HTMLElement;
    /** 고리를 대상보다 얼마나 밖(+)·안(-)에 두는가(px) */
    ringgap?: number;
    /** 고리 밖을 어둡게 할지 */
    ringshade?: 'dim' | 'clear';
    placement: CalloutPlacement;
    entry: CalloutEntry;
    /** 다음으로 넘어가는 안내는 dialog, 알리기만 하는 말은 group */
    role?: 'dialog' | 'group';
    title: string;
    body?: string;
    /** 진행 점. `now`는 1부터 */
    progress?: { label: string; total: number; now: number };
    close?: { label: string };
    /** `emphasis`: 권하는 동작(굵은 파란 글자) */
    actions: (Action & { emphasis?: 'strong' })[];
    onclose: () => void;
  }
  let { anchor, ring, ringgap = 0, ringshade = 'dim', placement, entry, role = 'dialog', title, body, progress, close, actions, onclose }: Props = $props();

  const uid = $props.id();
  let box: HTMLElement | null = $state(null);
  let ringEl: HTMLElement | null = $state(null);
  let arrow: HTMLElement | null = $state(null);
  let side = $state<CalloutPlacement>('below');
  let flip = $state(false);
  let ringShown = $state(true);

  /** 대상을 자르는 스크롤 영역들의 교집합(창 안) */
  function visibleArea(el: HTMLElement): Box {
    let area: Box = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY)) area = clipBox(p.getBoundingClientRect(), area) ?? area;
    }
    return area;
  }

  function place() {
    if (!box) return;
    // 창보다 높은 말풍선(아주 큰 글자의 낮은 창)은 창 높이로 줄이고 안에서 스크롤한다: 단추가 창 밖으로 나가면 닿을 길이 없다
    const tall = (box.hasAttribute('data-tall') ? box.scrollHeight : box.offsetHeight) > window.innerHeight - 2 * EDGE;
    box.toggleAttribute('data-tall', tall);
    const p = placeCallout(anchor.getBoundingClientRect(), { width: box.offsetWidth, height: box.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, placement);
    side = p.side;
    flip = p.flip === true;
    box.style.left = `${p.left}px`;
    box.style.top = `${p.top}px`;
    if (arrow) {
      arrow.style.left = p.side === 'side' ? '' : `${p.arrow}px`;
      arrow.style.top = p.side === 'side' ? `${p.arrow}px` : '';
    }
    if (!ringEl || !ring) return;
    const r = ring.getBoundingClientRect();
    const seen = clipBox({ left: r.left - ringgap, top: r.top - ringgap, right: r.right + ringgap, bottom: r.bottom + ringgap }, visibleArea(ring));
    ringShown = seen !== null;
    if (!seen) return;
    ringEl.style.left = `${seen.left}px`;
    ringEl.style.top = `${seen.top}px`;
    ringEl.style.width = `${seen.right - seen.left}px`;
    ringEl.style.height = `${seen.bottom - seen.top}px`;
    const radius = parseFloat(getComputedStyle(ring).borderTopLeftRadius) || 0;
    ringEl.style.borderRadius = `${Math.max(0, radius + Math.min(ringgap, 0))}px`;
  }

  /** 스크롤도 크기 변화도 아닌 까닭으로 대상이 옮겨졌다(위에 배너가 생겼다): 움직임 없이 다시 놓는다 */
  export function refresh() {
    for (const n of [box, ringEl]) n?.removeAttribute('data-move');
    place();
  }

  // 대상·고리·글이 바뀌면 다시 놓는다. 처음 나타날 때와 스크롤·크기 변화는 움직임 없이
  let placed = false;
  $effect(() => {
    void [anchor, ring, ringgap, placement, title, body, actions.length];
    if (!box) return;
    const nodes = [box, ringEl].filter((n) => n !== null);
    for (const n of nodes) n.toggleAttribute('data-move', placed);
    untrack(place);
    placed = true;
  });
  $effect(() => {
    if (!box) return;
    let frame = 0;
    const again = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        for (const n of [box, ringEl]) n?.removeAttribute('data-move');
        place();
      });
    };
    window.addEventListener('scroll', again, true);
    window.addEventListener('resize', again);
    // 처음 관찰을 시작할 때도 한 번 불린다: 그때는 이미 놓은 자리라 움직임을 끊지 않게 넘긴다
    let first = true;
    const ro =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (first) first = false;
            else again();
          });
    ro?.observe(anchor);
    ro?.observe(box);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', again, true);
      window.removeEventListener('resize', again);
      ro?.disconnect();
    };
  });

  // 제목이 곧 단계다: 새 단계마다 한 번 초점을 옮기거나 한 번 읽는다. 본문만 바뀌면(끄는 동안의 시각) 아무것도 하지 않는다
  let told: string | null = null;
  $effect(() => {
    if (!box || told === title) return;
    told = title;
    untrack(() => {
      if (entry === 'focus') box?.focus({ preventScroll: true });
      else announcer.say(body ? `${title}. ${body}` : title);
    });
  });

  function onkeydown(e: KeyboardEvent) {
    if (isImeKey(e) || e.key !== 'Escape' || e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    onclose();
  }
</script>

{#if ring}
  <div class="guide-ring layer-menu" data-shade={ringshade} data-move={null} hidden={!ringShown} aria-hidden="true" bind:this={ringEl}></div>
{/if}
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="callout layer-menu"
  data-placement={side}
  data-flip={flip ? '' : undefined}
  data-move={null}
  data-tall={null}
  {role}
  aria-labelledby="{uid}-title"
  aria-describedby={body ? `${uid}-body` : undefined}
  tabindex="-1"
  data-focus-container
  bind:this={box}
  {onkeydown}
>
  <span class="callout-arrow" aria-hidden="true" bind:this={arrow}></span>
  <h2 id="{uid}-title" data-close={close ? '' : undefined}>{title}</h2>
  {#if body}<p id="{uid}-body" class="num">{body}</p>{/if}
  {#if progress || actions.length > 0}
    <div class="callout-row">
      {#if progress}
        <span class="dots" role="img" aria-label={progress.label}>
          {#each { length: progress.total }, i (i)}
            <span class="dot" data-now={i + 1 === progress.now ? '' : undefined} data-past={i + 1 < progress.now ? '' : undefined}></span>
          {/each}
        </span>
      {/if}
      <span class="callout-actions">
        {#each actions as action (action.id)}
          <Button variant="ghost" onclick={action.onclick}><span class={[action.emphasis]}>{action.label}</span></Button>
        {/each}
      </span>
    </div>
  {/if}
  {#if close}
    <span class="callout-close"><IconButton icon="x" label={close.label} onclick={onclose} /></span>
  {/if}
</div>

<style>
  .callout {
    position: fixed;
    top: 0;
    left: 0;
    width: calc(4 * var(--space-64) + var(--space-24));
    max-width: calc(100vw - var(--space-16));
    padding: var(--space-16) var(--space-8) var(--space-8) var(--space-16);
    border-radius: var(--radius-overlay);
    background: var(--raised);
    color: var(--fg);
    box-shadow: var(--shadow-toast);
    font-size: var(--text-body);
    line-height: var(--leading-read);
  }
  /* 스크롤하면 잘리므로 화살표를 그리지 않는다 */
  .callout[data-tall] {
    max-height: calc(100vh - var(--space-16));
    overflow-y: auto;
  }
  .callout[data-tall] .callout-arrow {
    display: none;
  }
  .callout[data-move] {
    transition:
      left var(--motion-slow) var(--ease-out),
      top var(--motion-slow) var(--ease-out);
  }
  h2 {
    font-size: var(--text-title);
    line-height: var(--leading-title);
    font-weight: var(--weight-strong);
    padding-inline-end: var(--space-8);
  }
  h2[data-close] {
    padding-inline-end: var(--space-32);
  }
  p {
    margin: var(--space-4) var(--space-8) 0 0;
    color: var(--fg-muted);
  }
  .callout-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-8);
    margin-block-start: var(--space-8);
  }
  .callout-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-inline-start: auto;
  }
  .callout-actions span {
    color: var(--fg-muted);
  }
  .callout-actions .strong {
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }
  .callout-close {
    position: absolute;
    inset-block-start: var(--space-8);
    inset-inline-end: var(--space-8);
  }
  .dots {
    display: flex;
    gap: var(--space-4);
  }
  .dot {
    width: var(--space-16);
    height: var(--space-4);
    border-radius: var(--radius-pill);
    background: var(--surface-pressed);
  }
  .dot[data-past],
  .dot[data-now] {
    background: var(--accent);
  }
  /* 지금 단계는 길이로도 구별된다 */
  .dot[data-now] {
    width: var(--space-24);
  }
  .callout-arrow {
    position: absolute;
    width: var(--space-12);
    height: var(--space-12);
    margin: calc(0px - var(--space-6));
    background: var(--raised);
  }
  .callout[data-placement='below'] .callout-arrow {
    top: 0;
    border: solid var(--separator);
    border-width: 1px 0 0 1px;
    transform: rotate(45deg);
  }
  .callout[data-placement='above'] .callout-arrow {
    bottom: 0;
    border: solid var(--separator);
    border-width: 0 1px 1px 0;
    transform: rotate(45deg);
  }
  .callout[data-placement='side'] .callout-arrow {
    right: 0;
    border: solid var(--separator);
    border-width: 1px 1px 0 0;
    transform: rotate(45deg);
  }
  /* 대상의 오른쪽에 섰다 */
  .callout[data-flip] .callout-arrow {
    right: auto;
    left: 0;
    border-width: 0 0 1px 1px;
  }
  @media (forced-colors: active) {
    .callout {
      outline: 1px solid CanvasText;
    }
    .callout-arrow {
      display: none;
    }
    .dot {
      border: 1px solid CanvasText;
    }
    .dot[data-past],
    .dot[data-now] {
      background: Highlight;
    }
  }
</style>
