<script lang="ts">
  // 링크(docs/design/system/components.md §2.34, DC-15·ADR-0050): 이동은 링크, 동작은 단추(Button).
  // 대상은 웹 페이지(외부 브라우저로 넘긴다, 바깥 아이콘)와 OS 폴더 열기(아이콘 없음) 둘뿐이다.
  // href가 없는 role=link 요소라 웹뷰 안에서 이동하지 않는다: onclick이 열기 command를 부른다.
  // Enter로 실행한다(링크라 Space는 실행하지 않는다). 강조 글자색 + 평소부터 밑줄, 면·테두리 없음(forced: LinkText + 밑줄).
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { isImeKey } from './focus';
  import Icon from './Icon.svelte';
  import type { LinkVariant } from './vocab';

  type Props = Omit<HTMLAttributes<HTMLSpanElement>, 'children' | 'role' | 'tabindex' | 'onclick' | 'onkeydown'> & {
    variant: LinkVariant;
    onclick: () => void;
    children: Snippet;
  };

  let { variant, onclick, children, class: klass = '', ...rest }: Props = $props();

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || isImeKey(e) || e.repeat) return;
    e.preventDefault();
    onclick();
  }
</script>

<span {...rest} class={['text-link', klass]} role="link" tabindex="0" onclick={() => onclick()} {onkeydown}>
  <!-- 바깥 아이콘은 라벨 글자 흐름 안(공백 없이 마지막 낱말 뒤)에 둔다: 감겨도 마지막 줄 글자에 붙고 밑줄은 받지 않는다 -->
  <span class="text-link-label">{@render children()}{#if variant === 'web'}<Icon name="external-link" size="sm" />{/if}</span>
</span>
