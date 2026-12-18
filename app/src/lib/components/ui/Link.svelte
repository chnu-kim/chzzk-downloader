<script lang="ts">
  // 링크(docs/design/system/components.md §2.34, DC-15·ADR-0050): 이동은 링크, 동작은 단추(Button).
  // 대상은 웹 페이지(외부 브라우저로 넘긴다, 바깥 아이콘)와 OS 폴더 열기(아이콘 없음) 둘뿐이다.
  // href가 없는 role=link 요소라 웹뷰 안에서 이동하지 않는다: onclick이 열기 command를 부른다.
  // Enter로 실행한다(링크라 Space는 실행하지 않는다). 강조 글자색 + 평소부터 밑줄, 면·테두리 없음(forced: LinkText + 밑줄).
  // 라벨은 글자(label)로 받는다: 웹 링크는 마지막 낱말과 바깥 아이콘을 줄바꿈 없는 묶음으로 감싸야 해서 글자를 나눌 수 있어야 한다
  import type { HTMLAttributes } from 'svelte/elements';
  import { isImeKey } from './focus';
  import Icon from './Icon.svelte';
  import type { LinkVariant } from './vocab';

  type Props = Omit<HTMLAttributes<HTMLSpanElement>, 'children' | 'role' | 'tabindex' | 'onclick' | 'onkeydown'> & {
    variant: LinkVariant;
    onclick: () => void;
    label: string;
    /** 탭 정지. roving tabindex 목록(작업 행)의 현재 행이 아니면 -1을 준다. 없으면 0 */
    tabindex?: 0 | -1;
  };

  let { variant, onclick, label, tabindex = 0, class: klass = '', ...rest }: Props = $props();

  // 웹 링크: 마지막 공백까지(head)와 마지막 낱말(tail)로 나눈다. tail + 아이콘은 줄바꿈 없는 묶음이라 감겨도 아이콘이 홀로
  // 다음 줄로 떨어지지 않는다(한글 뒤 원자 인라인 앞은 줄바꿈 자리다: M2 리뷰 D4, 아주 크게 320 로그인 [개인정보 처리방침])
  const cut = $derived(variant === 'web' ? label.lastIndexOf(' ') + 1 : label.length);

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || isImeKey(e) || e.repeat) return;
    e.preventDefault();
    onclick();
  }
</script>

<span {...rest} class={['text-link', klass]} role="link" {tabindex} onclick={() => onclick()} {onkeydown}>
  <!-- 바깥 아이콘은 라벨 글자 흐름 안(공백 없이 마지막 낱말 뒤)에 두고 마지막 낱말과 한 묶음(.text-link-tail)으로 줄을 바꾸지 않는다:
       감겨도 마지막 줄 글자에 붙고 밑줄은 받지 않는다 -->
  <span class="text-link-label">{label.slice(0, cut)}{#if variant === 'web'}<span class="text-link-tail">{label.slice(cut)}<Icon name="external-link" size="sm" /></span>{/if}</span>
</span>
