<script lang="ts">
  // 썸네일 위 상태 배지(docs/design/system/components.md §2.41, ADR-0806). 왼쪽 위에 얹힌다.
  // 파랑은 다운로드함(done)만이고 나머지는 검정 바탕이다. 뜻은 글자가 전하고 색과 아이콘은 거든다.
  import Icon from './Icon.svelte';
  import type { IconName } from './icons';
  import type { StatusBadgeTone } from './vocab';

  interface Props {
    id?: string;
    tone: StatusBadgeTone;
    icon: IconName;
    label: string;
  }
  let { id, tone, icon, label }: Props = $props();
</script>

<span {id} class="badge-status num" data-tone={tone}><Icon name={icon} size="sm" />{label}</span>

<style>
  .badge-status {
    position: absolute;
    inset-block-start: var(--space-6);
    inset-inline-start: var(--space-6);
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    min-height: var(--space-20);
    max-width: calc(100% - 2 * var(--space-6));
    padding-inline: var(--space-4) var(--space-6);
    border-radius: var(--radius-badge);
    background: var(--stage-chip);
    color: var(--on-stage);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    font-weight: var(--weight-strong);
  }
  .badge-status[data-tone='done'] {
    background: var(--accent);
    color: var(--on-accent);
  }
  @media (forced-colors: active) {
    .badge-status {
      outline: 1px solid CanvasText;
    }
  }
</style>
