<script lang="ts">
  import type { NoticeAction, NoticeHelp } from '../vocab';
  import Notice from '../Notice.svelte';

  // Notice의 tone×variant 조합을 문자열 props로 흔들기 위한 하네스(타입 유니온을 풀어 준다)
  interface Props {
    tone?: 'info' | 'success' | 'warning' | 'danger';
    variant?: 'inline' | 'banner' | 'row' | 'toast';
    /** 클립보드 제안 예외(info 톤에서만) */
    glyph?: 'clipboard-paste' | 'folder';
    title?: string;
    actions?: NoticeAction[];
    onclose?: () => void;
    help?: NoticeHelp;
    /** 본문 아래 자기 줄에 그릴 글(details 슬롯 시험) */
    detailsText?: string;
  }
  let { tone = 'info', variant = 'inline', glyph, title, actions, onclose, help, detailsText }: Props = $props();
</script>

{#if variant === 'row'}
  <Notice variant="row" {tone} {title}>본문 글</Notice>
{:else if detailsText !== undefined}
  <Notice {variant} tone="info" {title} {actions} {onclose} {help}>
    본문 글
    {#snippet details()}<span class="probe-details">{detailsText}</span>{/snippet}
  </Notice>
{:else if glyph}
  <Notice {variant} tone="info" {glyph} {title} {actions} {onclose} {help}>본문 글</Notice>
{:else}
  <Notice {variant} {tone} {title} {actions} {onclose} {help}>본문 글</Notice>
{/if}
