<script lang="ts">
  // 파일을 휴지통으로 보내기 전 확인(patterns.md §5.1, app.md 구현 중 변경 1013). 오른쪽 끝 = 안전([그대로 두기]).
  import type { LibraryRecordDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { formatFileSize, sizeBaseOf } from '../../format/bytes';
  import { formatCount } from '../../format/duration';
  import { platform } from '../../stores/platform.svelte';
  import Dialog from '../ui/Dialog.svelte';
  import { titleOf } from './recordText';

  interface Props {
    open: boolean;
    records: readonly LibraryRecordDto[];
    busy: boolean;
    onconfirm: () => void;
    onclose: () => void;
    returnFocus: () => void;
  }
  let { open, records, busy, onconfirm, onclose, returnFocus }: Props = $props();

  const one = $derived(records.length === 1 ? records[0] : null);
  /** 하나라도 크기를 모르면 null */
  const bytes = $derived(records.reduce<number | null>((sum, r) => (sum === null || r.bytes === null ? null : sum + r.bytes), 0));
  const size = $derived(bytes === null ? null : formatFileSize(bytes, sizeBaseOf(platform.os)));
  const what = $derived(one ? titleOf(one) : size && t('dialog.trash.size', { size }));
</script>

<Dialog
  {open}
  title={one ? t('dialog.trash.title') : t('dialog.trashMany.title', { n: formatCount(records.length) })}
  describe={what ? 2 : 1}
  {onclose}
  {returnFocus}
  primary={{ id: 'keep', label: t('dialog.cancel.keepPaused'), onclick: onclose }}
  secondary={{ id: 'trash', label: t('file.trash'), tone: 'danger', loading: busy, onclick: onconfirm }}
>
  {#if what}<p class="what">{what}{#if one && size}<span class="size num">{size}</span>{/if}</p>{/if}
  <p>{t('dialog.trash.body')}</p>
</Dialog>

<style>
  .what {
    margin-bottom: var(--space-8);
    overflow-wrap: anywhere;
  }
  .size {
    display: block;
    color: var(--fg-muted);
  }
</style>
