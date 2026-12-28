<script lang="ts">
  // 빈 상태(docs/design/system/components.md §2.15). 제목 + 본문 + 단계 + 동작 하나. 변형은 inline·panel 둘(UI 개편 DC-23 23-1).
  // panel 제목 단계는 담은 섹션 제목 + 1이다: 호출부가 heading으로 준다(홈 목록은 h3).
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import type { IconName } from './icons';
  import type { EmptyStateVariant, NoticeAction } from './vocab';

  type Props = Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'title'> & {
    /** 본문 한 줄. 없으면 문단을 그리지 않는다(홈 범위 줄을 끝내 모를 때, DC-23 23-2) */
    children?: Snippet;
    steps?: string[];
    action?: NoticeAction;
    /** `action` 대신 단추를 직접 그린다. 누른 뒤 글과 막힘이 바뀌는 단추에만 쓴다 */
    control?: Snippet;
    /** 제목 위 장식 아이콘 타일(디자인 개편, app.md 구현 중 변경 961). 장식이라 aria-hidden */
    icon?: IconName;
  } & (
      | { variant: Extract<EmptyStateVariant, 'inline'>; title?: never; heading?: never }
      | { variant?: Exclude<EmptyStateVariant, 'inline'>; title?: string; heading?: 'h2' | 'h3' }
    );

  let { variant = 'panel', title, heading = 'h2', children, steps, action, control, icon, class: klass, ...rest }: Props = $props();

  /**
   * 3단계 배치(DC-23 23-3): 한 줄에 다 들어가면 가로 한 줄, 아니면 세로 한 열(2+1 금지). 가로로 놓았을 때의 내용 폭 합을
   * 재서 정한다(글자 크기·창 폭이 바뀌면 다시 잰다). 재는 동안만 가로 모양을 입힌다
   */
  function fitSteps(ol: HTMLOListElement) {
    const measure = () => {
      ol.dataset.layout = 'row';
      const items = [...ol.children] as HTMLElement[];
      const gap = parseFloat(getComputedStyle(ol).columnGap) || 0;
      const need = items.reduce((sum, li) => sum + li.getBoundingClientRect().width, 0) + gap * Math.max(0, items.length - 1);
      ol.dataset.layout = need <= ol.clientWidth + 0.5 ? 'row' : 'column';
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(ol);
    // 창 폭이 그대로여도 글자 크기가 바뀌면 항목 폭이 바뀐다
    for (const li of ol.children) ro.observe(li);
    // 글꼴이 늦게 오면 글자 폭이 바뀐다
    void document.fonts?.ready.then(() => ol.isConnected && measure());
    return () => ro.disconnect();
  }
</script>

<div {...rest} class={['empty', `empty-${variant}`, klass]}>
  {#if icon}<span class="empty-icon" aria-hidden="true"><Icon name={icon} /></span>{/if}
  {#if title}<svelte:element this={heading} class="empty-title">{title}</svelte:element>{/if}
  {#if children}<p>{@render children()}</p>{/if}
  {#if steps?.length}
    <ol class="steps" {@attach fitSteps}>
      {#each steps as step, i (i)}
        <li>{step}</li>
      {/each}
    </ol>
  {/if}
  {#if control}
    {@render control()}
  {:else if action}
    <Button variant="secondary" onclick={action.onclick}>{action.label}</Button>
  {/if}
</div>
