<script lang="ts">
  // 떠오르는 면(docs/design/system/components.md §2.39, ADR-0805). 둘셋 가운데 하나를 바로 고르고, 고른 쪽 아래로 면이 옮겨 간다.
  import { isImeKey } from './focus';
  import { rove, rovingStop } from './roving';

  interface Props {
    label: string;
    /** `guide`: 둘러보기가 짚을 자리(그 단추의 `data-guide`) */
    options: ReadonlyArray<{ id: string; label: string; disabled?: boolean; guide?: string }>;
    value: string;
    onchange?: (id: string) => void;
  }
  let { label, options, value, onchange }: Props = $props();

  let root: HTMLElement | null = $state(null);
  const stop = $derived(rovingStop(options, value));
  const index = $derived(options.findIndex((o) => o.id === value));

  function choose(id: string) {
    if (id !== value) onchange?.(id);
  }
  function onkeydown(e: KeyboardEvent, from: string) {
    if (isImeKey(e)) return;
    const to = rove(e, options, from);
    if (to === null) return;
    e.preventDefault();
    root?.querySelector<HTMLElement>(`[data-segment="${CSS.escape(to)}"]`)?.focus();
    choose(to);
  }

  /** 면의 자리(CSSOM: CSP style-src에 걸리지 않는다). 칸은 모두 같은 폭이라 몫으로 정한다 */
  function face(node: HTMLElement) {
    $effect(() => {
      node.style.width = `${100 / options.length}%`;
      node.style.left = `${(100 / options.length) * Math.max(index, 0)}%`;
    });
  }
</script>

<div class="segmented" role="radiogroup" aria-label={label} bind:this={root}>
  <span class="track" aria-hidden="true">{#if index >= 0}<span class="face" {@attach face}></span>{/if}</span>
  {#each options as option (option.id)}
    <button
      type="button"
      class="segment"
      role="radio"
      data-segment={option.id}
      data-guide={option.guide}
      aria-checked={option.id === value}
      disabled={option.disabled}
      tabindex={option.id === stop ? 0 : -1}
      onclick={() => choose(option.id)}
      onkeydown={(e) => onkeydown(e, option.id)}>{option.label}</button
    >
  {/each}
</div>

<style>
  .segmented {
    position: relative;
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    padding: calc(var(--space-6) / 2);
    border-radius: var(--radius-group);
    background: var(--bg);
  }
  .track {
    position: absolute;
    inset: calc(var(--space-6) / 2);
  }
  .face {
    position: absolute;
    inset-block: 0;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: var(--raised);
    transition: left var(--motion-base) var(--ease-out);
  }
  .segment {
    position: relative;
    min-height: calc(var(--control-h) + var(--space-4));
    padding: 0 var(--space-8);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--fg-muted);
    font-size: var(--text-title);
    line-height: var(--leading-title);
  }
  .segment:not([disabled]):hover,
  .segment[aria-checked='true'] {
    color: var(--fg);
  }
  .segment[aria-checked='true'] {
    font-weight: var(--weight-strong);
  }
  .segment[disabled] {
    color: var(--fg-disabled);
  }
  @media (forced-colors: active) {
    .segmented {
      outline: 1px solid CanvasText;
    }
    .face {
      border: 2px solid Highlight;
    }
  }
</style>
