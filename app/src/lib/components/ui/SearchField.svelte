<script lang="ts">
  // 찾기 칸(docs/design/system/components.md §2.43). 치는 대로 찾는다: 한글을 조합하는 중에도 알린다(초성으로 찾을 수 있어
  // 중간 글자도 뜻이 있다). 그래서 TextField와 달리 조합 중을 거르지 않는다.
  import type { HTMLInputAttributes } from 'svelte/elements';
  import Icon from './Icon.svelte';

  type Props = Omit<HTMLInputAttributes, 'type' | 'value' | 'size' | 'onchange' | 'placeholder'> & {
    label: string;
    value: string;
    onchange?: (value: string) => void;
    el?: HTMLInputElement | null;
  };
  let { label, value = $bindable(), onchange, el = $bindable(null), class: klass = '', ...rest }: Props = $props();
</script>

<span class={['search', klass]}>
  <span class="glass"><Icon name="search" size="sm" /></span>
  <input
    bind:this={el}
    bind:value
    {...rest}
    type="search"
    autocomplete="off"
    spellcheck="false"
    class="field"
    aria-label={label}
    placeholder={label}
    oninput={(e) => onchange?.(e.currentTarget.value)}
  />
</span>

<style>
  .search {
    position: relative;
    display: inline-flex;
    align-items: center;
    /* 220 */
    width: 13.75rem;
    max-width: 100%;
    color: var(--fg-muted);
  }
  .glass {
    position: absolute;
    display: flex;
    inset-inline-start: var(--space-8);
    pointer-events: none;
  }
  .field {
    padding-inline-start: calc(var(--space-8) + var(--icon-sm) + var(--space-6));
  }
  /* 엔진이 그리는 지우기 단추는 앱의 ×와 모양이 다르고 Tab으로 닿지 않는다. 지우기는 화면의 Esc다 */
  .field::-webkit-search-cancel-button {
    display: none;
  }
</style>
