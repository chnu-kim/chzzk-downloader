<script lang="ts">
  // 펼침(docs/design/system/components.md §2.8). section·inline은 네이티브 details라 키보드·접근성은 브라우저가 맡는다.
  // 닫힌 펼침은 다루는 영역을 그리지 않는다(세 변형 모두, UI 개편 DC-22 22-1).
  // group은 목록 그룹 머리: 제목 요소 안 button[aria-expanded] + aria-controls이고, 닫히면 패널이 hidden이다.
  // 접혀도 보이는 줄(완료 그룹의 최신 몇 개)은 펼침이 다루는 영역 밖이다: 호출부가 `frame`으로 패널 앞에 둔다(DC-53).
  // 무엇을 보일지는 호출부가 open으로 정한다(§7-36).
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import type { DisclosureVariant } from './vocab';

  type Props = {
    variant?: DisclosureVariant;
    title: string;
    heading?: 'h2' | 'h3';
    open?: boolean;
    onchange?: (open: boolean) => void;
    /**
     * group만: 제목 뒤 단추 안의 덧붙임 글(접힌 완료 그룹의 숨은 개수, DC-53 C-53-1). 제목과 다른 요소라
     * 자리가 모자라면 통째로 다음 줄로 간다. 단추의 보이는 글자·접근 이름에 함께 든다
     */
    note?: string;
    /**
     * group만: 머리 아래 틀. 받은 snippet(= 다루는 영역, 닫히면 hidden)을 틀 안 원하는 자리에 그린다.
     * 틀 안 나머지(늘 보이는 줄)는 다루는 영역 밖이다. 없으면 영역만 그린다
     */
    frame?: Snippet<[Snippet]>;
    children: Snippet;
  };

  let {
    variant = 'section',
    title,
    heading = 'h2',
    open = $bindable(false),
    onchange,
    note,
    frame,
    children,
  }: Props = $props();

  const uid = $props.id();
  const panelId = `${uid}-panel`;

  // prop이 바뀌어 생긴 toggle은 이미 같은 값이라 건너뛴다(사용자가 바꿀 때만 onchange)
  function handleToggle(e: Event & { currentTarget: EventTarget & HTMLDetailsElement }) {
    const next = e.currentTarget.open;
    if (next === open) return;
    open = next;
    onchange?.(next);
  }

  function toggle() {
    open = !open;
    onchange?.(open);
  }
</script>

{#snippet panel()}
  <div id={panelId} class="disclosure-group-panel" hidden={!open}>
    {@render children()}
  </div>
{/snippet}

{#if variant === 'group'}
  <div class="disclosure-group">
    <svelte:element this={heading} class="disclosure-head">
      <button type="button" class="disclosure-toggle" aria-expanded={open} aria-controls={panelId} onclick={toggle}>
        <Icon name="chevron-right" size="sm" />
        <span class="disclosure-title">{title}</span>
        {#if note}<span class="disclosure-note">{note}</span>{/if}
      </button>
    </svelte:element>
    {#if frame}{@render frame(panel)}{:else}{@render panel()}{/if}
  </div>
{:else}
  <details class={['disclosure', variant === 'inline' && 'disclosure-inline']} {open} ontoggle={handleToggle}>
    <summary>
      <Icon name="chevron-right" size="sm" />
      {#if variant === 'inline'}
        {title}
      {:else}
        <svelte:element this={heading}>{title}</svelte:element>
      {/if}
    </summary>
    <div class="disclosure-panel">
      {@render children()}
    </div>
  </details>
{/if}
