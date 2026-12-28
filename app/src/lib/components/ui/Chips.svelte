<script lang="ts">
  // 거르기 칩(docs/design/system/components.md §2.38, ADR-0805). 하나만 고르는 라디오 묶음이다.
  import { isImeKey } from './focus';
  import { focusStop, rove, rovingStop } from './roving';

  interface Props {
    label: string;
    /** `count`는 라벨 뒤에 보이고 함께 읽힌다. 수를 모르면 넘기지 않는다 */
    options: ReadonlyArray<{ id: string; label: string; count?: number; disabled?: boolean }>;
    value: string;
    onchange?: (id: string) => void;
  }
  let { label, options, value, onchange }: Props = $props();

  let list: HTMLElement | null = $state(null);
  const stop = $derived(rovingStop(options, value));

  function choose(id: string) {
    if (id !== value) onchange?.(id);
  }
  function onkeydown(e: KeyboardEvent, from: string) {
    if (isImeKey(e)) return;
    const to = rove(e, options, from);
    if (to === null) return;
    e.preventDefault();
    focusStop(list?.querySelector<HTMLElement>(`[data-chip="${CSS.escape(to)}"]`));
    choose(to);
  }
</script>

<div class="chips" role="radiogroup" aria-label={label} bind:this={list}>
  {#each options as option (option.id)}
    <button
      type="button"
      class="chip"
      role="radio"
      data-chip={option.id}
      aria-checked={option.id === value}
      disabled={option.disabled}
      tabindex={option.id === stop ? 0 : -1}
      onclick={() => choose(option.id)}
      onkeydown={(e) => onkeydown(e, option.id)}
    >
      <!-- 고르면 굵어진다: 굵은 글의 자리를 미리 잡아 옆 칩이 밀리지 않게 한다 -->
      <span class="chip-label"><span class="chip-size" data-label={option.label} aria-hidden="true"></span>{option.label}</span>
      {#if option.count !== undefined}
        {' '}<span class="chip-label chip-count num"><span class="chip-size" data-label={option.count} aria-hidden="true"></span>{option.count}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-6);
  }
  .chip {
    display: inline-flex;
    align-items: center;
    min-height: var(--control-h);
    padding: 0 var(--space-12);
    border: 1px solid var(--separator);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--fg);
    font-size: var(--text-body);
    line-height: var(--leading-body);
    white-space: nowrap;
  }
  .chip:not([disabled]):hover {
    background: var(--surface-2);
  }
  .chip:not([disabled]):active {
    background: var(--surface-pressed);
  }
  .chip[aria-checked='true'] {
    border-color: var(--accent-ink);
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }
  /* 고른 표시는 마우스를 올려도 남는다: 눌러서 고르면 마우스가 그 위에 있다 */
  .chip[aria-checked='true']:not([disabled]):hover:not(:active) {
    background: var(--accent-soft);
  }
  .chip[disabled] {
    color: var(--fg-disabled);
  }
  .chip-label {
    display: inline-grid;
    justify-items: center;
  }
  .chip-size {
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-weight: var(--weight-strong);
  }
  .chip-size::before {
    content: attr(data-label);
  }
  .chip-count {
    margin-inline-start: var(--space-4);
  }
  @media (forced-colors: active) {
    .chip[aria-checked='true'] {
      border-color: Highlight;
      outline: 1px solid Highlight;
    }
    .chip[disabled] {
      border-color: GrayText;
      outline-color: GrayText;
    }
  }
</style>
