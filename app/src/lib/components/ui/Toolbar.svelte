<script lang="ts">
  // 네이티브 타이틀바 아래 띠(docs/design/system/components.md §2.28). 안쪽은 PageContainer와 같은 .col.
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  type Props = Omit<HTMLAttributes<HTMLElement>, 'children'> & {
    start: Snippet;
    end?: Snippet;
  };

  let { start, end, class: klass, ...rest }: Props = $props();
  /** 끝 칸의 폭. 가운데 칸이 있는 막대(styles/home.css .topbar)가 앞 칸을 같은 폭으로 비워 가운데를 맞춘다 */
  let endEl: HTMLElement | null = $state(null);
  let endWidth = $state(0);
  $effect(() => {
    if (!endEl || typeof ResizeObserver === 'undefined') return;
    const el = endEl;
    const seen = new ResizeObserver(() => (endWidth = el.offsetWidth));
    seen.observe(el);
    return () => seen.disconnect();
  });
</script>

<header {...rest} class={['toolbar', klass]}>
  <div class="col" style:--p="{endWidth}px">
    {@render start()}
    <div class="toolbar-end" bind:this={endEl}>{@render end?.()}</div>
  </div>
</header>
