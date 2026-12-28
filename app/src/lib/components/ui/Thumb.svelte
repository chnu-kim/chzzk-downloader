<script lang="ts">
  // 영상 그림 한 장(docs/design/system/components.md §2.40). 16:9. 그림은 장식이다: 제목이 옆에 있다.
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import type { ThumbKind } from './vocab';

  interface Props {
    src: string | null;
    /** `src`를 못 받으면 보일 그림(저장해 둔 것) */
    fallback?: string | null;
    /** 그림이 없을 때의 아이콘. 녹화는 video */
    kind: ThumbKind;
    /** 오른쪽 아래 길이(모양을 갖춘 글) */
    duration?: string;
    /** 그림 위에 얹는 것(배지·진행 막대) */
    children?: Snippet;
  }
  let { src, fallback = null, kind, duration, children }: Props = $props();

  let failed = $state<string[]>([]);
  const shown = $derived([src, fallback].find((s): s is string => !!s && !failed.includes(s)) ?? null);
</script>

<div class="thumb" data-thumb>
  {#if shown !== null}
    <img src={shown} alt="" draggable="false" loading="lazy" decoding="async" onerror={() => (failed = [...failed, shown])} />
  {:else}
    <span class="none"><Icon name={kind} /></span>
  {/if}
  {@render children?.()}
  {#if duration}<span class="duration num">{duration}</span>{/if}
</div>

<style>
  .thumb {
    position: relative;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border-radius: var(--radius-control);
    background: var(--surface-2);
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .none {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--fg-muted);
  }
  .duration {
    position: absolute;
    inset-block-end: var(--space-6);
    inset-inline-end: var(--space-6);
    /* 배지와 같은 높이(20) */
    padding: var(--space-2) var(--space-6);
    border-radius: var(--radius-badge);
    background: var(--stage-chip);
    color: var(--on-stage);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  @media (forced-colors: active) {
    .thumb,
    .duration {
      outline: 1px solid CanvasText;
    }
  }
</style>
