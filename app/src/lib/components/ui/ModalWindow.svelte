<script lang="ts">
  // 큰 창(docs/design/system/components.md §2.46): 다운로드 창(wide)·파일 창(normal)·처음 안내 카드(card).
  // 그려지면 열린 것이고 떼면 닫힌다. 안여백·머리·선은 그리지 않는다. ✕도 없고 막을 눌러도 닫히지 않는다: Esc만 onclose를 부른다.
  // card만 대화상자 대기열에 선다(까닭은 dialogQueue.svelte.ts).
  import { onDestroy, untrack, type Snippet } from 'svelte';
  import { acquire, release, type DialogSlot } from './dialogQueue.svelte';
  import { enterMotion, focusables, isImeKey, trapTab } from './focus';
  import { modalLayer } from './modalLayer';
  import type { ModalWindowSize } from './vocab';

  interface Props {
    /** 제목 요소의 id */
    labelledby: string;
    describedby?: string;
    size: ModalWindowSize;
    /** 닫힐 때 초점을 돌려줄 요소. 기본은 열릴 때 초점이 있던 곳 */
    opener?: HTMLElement | null;
    /** 연 요소가 없어졌거나 초점을 받지 못할 때 대신 둘 곳 */
    returnFocus?: () => void;
    /** `yield`: 기다리는 대화상자에 자리를 내준다(card만). 사람이 닫은 것이 아니다 */
    onclose: (why?: 'yield') => void;
    /** 여백 없는 위쪽 조각. 창 높이가 모자라면 이것부터 줄어든다 */
    media?: Snippet;
    children: Snippet;
    /** 스크롤되지 않는 바닥 줄 */
    footer?: Snippet;
  }
  let { labelledby, describedby, size, opener, returnFocus, onclose, media, children, footer }: Props = $props();

  // 크기는 열린 동안 바뀌지 않는다
  const queued = untrack(() => size === 'card');
  let visible = $state(!queued);
  let box: HTMLElement | null = $state(null);

  const slot: DialogSlot = {
    kind: null,
    grant: () => {
      visible = true;
    },
    yieldto: () => onclose('yield'),
  };
  if (queued) {
    acquire(slot);
    onDestroy(() => release(slot));
  }

  function layer(el: HTMLElement) {
    const stopLayer = untrack(() => modalLayer(el, { ...(opener === undefined ? {} : { opener }), returnFocus: () => returnFocus?.() }));
    const stopEnter = enterMotion(el);
    // 내용이 스스로 초점을 정했으면 둔다
    queueMicrotask(() => {
      if (box && !box.contains(document.activeElement)) box.focus({ preventScroll: true });
    });
    return () => {
      stopEnter();
      stopLayer();
    };
  }

  /** 넘치는데 안에 초점을 둘 것이 없으면 칸 자체에 초점을 줄 수 있게 한다: 키보드로 스크롤할 길(WCAG 2.1.1) */
  function scrollByKey(el: HTMLElement) {
    if (typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const alone = el.scrollHeight > el.clientHeight + 1 && focusables(el).length === 0;
      if (alone) {
        el.tabIndex = 0;
        el.setAttribute('role', 'group');
        el.setAttribute('aria-labelledby', labelledby);
      } else if (document.activeElement !== el) for (const name of ['tabindex', 'role', 'aria-labelledby']) el.removeAttribute(name);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    return () => ro.disconnect();
  }

  /** 퇴장: 막과 함께 흐려진다. 시간은 ui.css의 .scrim 전환을 그대로 읽는다(없거나 움직임 줄이기면 0) */
  function leave(node: HTMLElement) {
    const secs = parseFloat(getComputedStyle(node).transitionDuration) || 0;
    const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still || secs === 0) return { duration: 0 };
    return { duration: secs * 1000, css: (t: number) => `opacity: ${t}` };
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || isImeKey(e)) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      // 전체 화면을 푸는 Esc는 웹뷰의 것이다: 기본 동작을 막지 않는다
      if (document.fullscreenElement) return;
      e.preventDefault();
      // 길게 누른 Esc는 한 층만 닫는다(Dialog와 같다)
      if (!e.repeat) onclose();
      return;
    }
    trapTab(e, e.currentTarget as HTMLElement);
  }
</script>

{#if visible}
  <!-- 막 누름은 닫지 않고 초점도 창 안에 남긴다(DC-73) -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="scrim" out:leave|global {@attach layer} onmousedown={(e) => e.target === e.currentTarget && e.preventDefault()}>
    <div
      class="window"
      data-size={size}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledby}
      aria-describedby={describedby}
      tabindex="-1"
      data-focus-container
      data-guide-host
      bind:this={box}
      {onkeydown}
    >
      {#if media}<div class="media">{@render media()}</div>{/if}
      <div class="body" {@attach scrollByKey}>{@render children()}</div>
      {#if footer}<div class="foot">{@render footer()}</div>{/if}
    </div>
  </div>
{/if}

<style>
  .window {
    display: flex;
    flex-direction: column;
    width: var(--dialog-w);
    max-width: calc(100% - 2 * var(--edge));
    max-height: calc(100% - 2 * var(--edge));
    overflow: hidden;
    border-radius: var(--radius-overlay);
    background: var(--raised);
    color: var(--fg);
    box-shadow: var(--shadow-dialog);
  }
  .window[data-size='normal'] {
    /* 560 */
    width: 35rem;
  }
  .window[data-size='wide'] {
    /* 920 */
    width: 57.5rem;
    max-width: calc(100% - 2 * var(--space-16));
    max-height: calc(100% - 2 * var(--space-16));
  }
  .media {
    min-height: 0;
    flex: 0 1000 auto;
    overflow: hidden;
  }
  /* 안의 조각도 세로로 줄어들 수 있게(다운로드 창은 자기 안에서 스크롤한다) */
  .body {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 0 1 auto;
    overflow-y: auto;
  }
  .foot {
    flex: none;
  }
  /* 아주 낮은 창(400% 확대): 바닥 줄까지 함께 스크롤한다. 아니면 내용이 볼 자리 없이 눌린다 */
  @media (max-height: 25rem) {
    .window[data-size='normal'] {
      overflow-y: auto;
    }
    .window[data-size='normal'] > .body {
      flex: none;
      overflow-y: visible;
    }
  }
  @media (forced-colors: active) {
    .window {
      outline: 1px solid CanvasText;
    }
  }
</style>
