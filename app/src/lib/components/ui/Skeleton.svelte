<script lang="ts">
  // 결과와 같은 자리를 차지하는 회색 막대(docs/design/system/components.md §2.22). 정지, 장식.
  // select·switch는 불러온 뒤 그 컨트롤과 같은 자리·높이다(DC-24 24-2). 폭을 정하는 방법 둘(보이지 않고 aria-hidden 안에 있다):
  //   sizer: 그 글자를 넣은 고르는 칸과 같은 폭 · ghost: 불러온 뒤 그릴 컨트롤을 보이지 않게 그려 그 상자 크기(줄바꿈 포함)
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { SkeletonVariant } from './vocab';

  type Props = Omit<HTMLAttributes<HTMLSpanElement>, 'children'> & {
    variant: SkeletonVariant;
    width?: 'full' | 'half';
    /** 폭을 정하는 보이지 않는 글자(select) */
    sizer?: string;
    /** 크기를 정하는 보이지 않는 컨트롤(포커스·접근성 트리에 없다: visibility hidden + aria-hidden) */
    ghost?: Snippet;
  };

  let { variant, width = 'full', sizer, ghost, class: klass, ...rest }: Props = $props();
</script>

<span
  {...rest}
  class={['skeleton', `skeleton-${variant}`, width === 'half' && 'skeleton-half', ghost && 'skeleton-fit', klass]}
  aria-hidden="true"
>{#if sizer}<span class="skeleton-sizer">{sizer}</span>{:else if ghost}<span class="skeleton-ghost">{@render ghost()}</span>{/if}</span>
