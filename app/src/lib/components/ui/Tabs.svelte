<script lang="ts">
  // 탭(docs/design/system/components.md §2.37, ADR-0805). W3C APG 탭: 화살표로 옮기면 바로 바뀐다.
  // 탭 판은 부르는 쪽이 하나 두고 `id={controls}`·`aria-labelledby="{controls}-tab-{값}"`을 단다.
  import { isImeKey } from './focus';
  import { focusStop, rove, rovingStop } from './roving';
  import type { TabsVariant } from './vocab';

  interface Props {
    /** `side`: 왼쪽에 세로로 놓는 목록(설정). 좁은 창에서는 가로로 감긴다 */
    variant?: TabsVariant;
    label: string;
    tabs: ReadonlyArray<{ id: string; label: string }>;
    value: string;
    onchange?: (id: string) => void;
    /** 탭 판의 id */
    controls: string;
  }
  let { variant = 'line', label, tabs, value, onchange, controls }: Props = $props();

  let list: HTMLElement | null = $state(null);
  const stop = $derived(rovingStop(tabs, value));

  function choose(id: string) {
    if (id !== value) onchange?.(id);
  }
  function onkeydown(e: KeyboardEvent, from: string) {
    if (isImeKey(e)) return;
    const to = rove(e, tabs, from);
    if (to === null) return;
    e.preventDefault();
    focusStop(list?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(to)}"]`));
    choose(to);
  }
</script>

<div class={['tabs', variant === 'side' && 'tabs-side']} role="tablist" aria-label={label} aria-orientation={variant === 'side' ? 'vertical' : undefined} bind:this={list}>
  {#each tabs as tab (tab.id)}
    <button
      type="button"
      class="tab"
      role="tab"
      id="{controls}-tab-{tab.id}"
      data-tab={tab.id}
      aria-selected={tab.id === value}
      aria-controls={controls}
      tabindex={tab.id === stop ? 0 : -1}
      onclick={() => choose(tab.id)}
      onkeydown={(e) => onkeydown(e, tab.id)}>{tab.label}</button
    >
  {/each}
</div>

<style>
  .tabs {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-20);
  }
  .tab {
    min-height: var(--control-h-lg);
    padding: 0;
    border: 0;
    border-block: 2px solid transparent;
    background: transparent;
    color: var(--fg-muted);
    font-size: var(--text-title);
    line-height: var(--leading-title);
    font-weight: var(--weight-strong);
  }
  .tab:hover {
    color: var(--fg);
  }
  .tab[aria-selected='true'] {
    border-block-end-color: var(--accent);
    color: var(--fg);
  }
  /* 왼쪽 목록: 고른 것은 옅은 파란 면(Chips와 같은 색 짝) + 왼쪽 막대(색만으로 알리지 않는다, WCAG 1.4.1. 가로 탭의 아래 줄과 같은 뜻) */
  .tabs-side {
    flex-flow: column nowrap;
    gap: var(--space-2);
  }
  .tabs-side .tab {
    position: relative;
    min-height: var(--control-h);
    padding: 0 var(--space-12);
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    color: var(--fg);
    font-size: var(--text-body);
    line-height: var(--leading-body);
    font-weight: inherit;
    text-align: start;
  }
  .tabs-side .tab:hover {
    background: var(--surface-2);
  }
  .tabs-side .tab:active {
    background: var(--surface-pressed);
  }
  .tabs-side .tab[aria-selected='true'] {
    border-color: transparent;
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }
  .tabs-side .tab[aria-selected='true']::before {
    content: '';
    position: absolute;
    inset-block: var(--space-6);
    inset-inline-start: 0;
    border-inline-start: 2px solid var(--accent);
  }
  @media (forced-colors: active) {
    .tabs-side .tab[aria-selected='true']::before {
      border-color: Highlight;
    }
    .tabs-side .tab[aria-selected='true'] {
      border-color: Highlight;
      outline: 1px solid Highlight;
    }
    .tab {
      border-block-color: Canvas;
    }
    .tab[aria-selected='true'] {
      border-block-end-color: Highlight;
    }
  }
</style>
