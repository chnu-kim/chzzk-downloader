<script lang="ts">
  // 탭(docs/design/system/components.md §2.37, ADR-0805). W3C APG 탭: 화살표로 옮기면 바로 바뀐다.
  // 탭 판은 부르는 쪽이 하나 두고 `id={controls}`·`aria-labelledby="{controls}-tab-{값}"`을 단다.
  import { isImeKey } from './focus';
  import { focusStop, rove, rovingStop } from './roving';

  interface Props {
    label: string;
    tabs: ReadonlyArray<{ id: string; label: string }>;
    value: string;
    onchange?: (id: string) => void;
    /** 탭 판의 id */
    controls: string;
  }
  let { label, tabs, value, onchange, controls }: Props = $props();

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

<div class="tabs" role="tablist" aria-label={label} bind:this={list}>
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
  @media (forced-colors: active) {
    .tab {
      border-block-color: Canvas;
    }
    .tab[aria-selected='true'] {
      border-block-end-color: Highlight;
    }
  }
</style>
