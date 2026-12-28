<script lang="ts">
  // 결과와 같은 자리를 차지하는 회색 막대(docs/design/system/components.md §2.22). 정지, 장식.
  // select·switch는 불러온 뒤 그 컨트롤과 같은 자리·높이다(DC-24 24-2). select·라디오 줄은 ghost로 폭을 잡는다:
  //   ghost: 불러온 뒤 그릴 컨트롤을 보이지 않게(visibility hidden, aria-hidden 안) 그려 그 상자 크기(줄바꿈 포함).
  //   고르는 칸은 같은 선택지의 꺼진 Select를 그려 폭(가장 긴 선택지)·테두리까지 같다(M4 리뷰 D4: 글자 하나로 재면 5~7px 어긋났다)
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import type { SkeletonVariant } from './vocab';

  type Props = Omit<HTMLAttributes<HTMLSpanElement>, 'children'> & {
    variant: SkeletonVariant;
    width?: 'full' | 'half';
    /** 크기를 정하는 보이지 않는 컨트롤(포커스·접근성 트리에 없다: visibility hidden + aria-hidden) */
    ghost?: Snippet;
  };

  let { variant, width = 'full', ghost, class: klass, ...rest }: Props = $props();
</script>

<span
  {...rest}
  class={['skeleton', `skeleton-${variant}`, width === 'half' && 'skeleton-half', ghost && 'skeleton-fit', klass]}
  aria-hidden="true"
>{#if ghost}<span class="skeleton-ghost">{@render ghost()}</span>{/if}</span>
