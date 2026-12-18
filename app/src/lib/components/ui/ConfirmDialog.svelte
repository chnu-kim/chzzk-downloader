<script lang="ts" module>
  import type { DialogProps } from './Dialog.svelte';

  /**
   * 제목은 질문 한 문장, 본문은 해요체 1~2문장(components.md §2.11). `target`은 길이 상한이 없는 대상 이름(작업 제목 등):
   * 제목에 넣지 않고 본문 첫 블록에 자르지 않고 감아 둔다(UI 개편 DC-70 70.2, C-70-2)
   */
  export type ConfirmDialogProps = Omit<DialogProps, 'children' | 'describe'> & { body: string; target?: string };
</script>

<script lang="ts">
  import Dialog from './Dialog.svelte';

  let { body, target, open, title, primary, secondary, onclose, returnFocus, opener, kind }: ConfirmDialogProps = $props();
</script>

<!-- 본문은 문단 하나(대상 이름이 있으면 이름 블록 + 문단): 대화상자 설명(aria-describedby)이 이 블록들을 가리킨다(DC-67 67.4) -->
<Dialog {open} {title} {primary} {secondary} {onclose} {returnFocus} {opener} {kind} describe={target == null ? 1 : 2}>
  {#if target != null}
    <p class="target">{target}</p>
    <p class="lead">{body}</p>
  {:else}
    <p>{body}</p>
  {/if}
</Dialog>

<style>
  .target {
    overflow-wrap: anywhere;
  }
  .lead {
    margin-top: var(--space-8);
  }
</style>
