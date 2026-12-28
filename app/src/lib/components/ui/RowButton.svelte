<script lang="ts">
  // 줄 전체가 단추인 설정 줄(docs/design/system/components.md §2.45): 왼쪽 라벨, 오른쪽 값, 끝에 아이콘.
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import Icon from './Icon.svelte';
  import type { IconName } from './icons';

  type Props = Omit<HTMLButtonAttributes, 'children'> & {
    label: string;
    icon?: IconName;
    disabled?: boolean;
    el?: HTMLButtonElement | null;
    /** 오른쪽 값 */
    children?: Snippet;
  };
  let { label, icon, disabled = false, el = $bindable(null), children, class: klass = '', ...rest }: Props = $props();
</script>

<button bind:this={el} type="button" {...rest} class={['rowbutton', klass]} {disabled}>
  <span class="rowbutton-label">{label}</span>
  {' '}<span class="rowbutton-value">{@render children?.()}</span>
  {#if icon}<Icon name={icon} size="sm" />{/if}
</button>

<style>
  .rowbutton {
    display: flex;
    align-items: center;
    gap: var(--space-8);
    width: 100%;
    min-height: calc(var(--row-h) + var(--space-4));
    padding: var(--space-4) var(--space-12);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--fg-muted);
    font-size: var(--text-body);
    line-height: var(--leading-body);
    text-align: start;
  }
  /* 낮은 창에서는 36 */
  @media (max-height: 560px) {
    .rowbutton {
      min-height: var(--row-h);
    }
  }
  .rowbutton:not([disabled]):hover {
    background: var(--surface-2);
  }
  .rowbutton:not([disabled]):active {
    background: var(--surface-pressed);
  }
  .rowbutton:focus-visible {
    outline-offset: -2px;
  }
  .rowbutton-label {
    flex: none;
  }
  .rowbutton-value {
    min-width: 0;
    flex: 1;
    color: var(--fg);
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  .rowbutton[disabled],
  .rowbutton[disabled] > .rowbutton-value {
    color: var(--fg-disabled);
  }
</style>
