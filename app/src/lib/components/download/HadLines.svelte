<script lang="ts">
  // 이미 다운로드한 것(docs/design/system/patterns.md §6.6): 많아야 세 줄. 폴더 단추는 그 파일을 고른 채 폴더를 연다.
  import * as api from '../../api';
  import type { AppError } from '../../bindings';
  import { errorCopy } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import type { HadLine } from '../../download/hadLines';
  import { revealLabel } from '../../platform';
  import { library } from '../../stores/library.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';

  let { lines }: { lines: readonly HadLine[] } = $props();
  const reveal = $derived(revealLabel(platform.os));

  async function open(id: number) {
    try {
      await api.revealLibraryFile(id);
    } catch (e) {
      toasts.push(errorCopy(e as AppError, { place: 'other' }).title, 'danger');
      void library.reload();
    }
  }
</script>

{#if lines.length > 0}
  <ul class="had">
    {#each lines as line (line.id)}
      <li>
        <span class="tick"><Icon name="check" size="sm" /></span>
        <span class="text">{line.text}{#if line.gone}<span class="gone">{line.gone}</span>{/if}</span>
        {#if !line.gone}
          <IconButton icon="folder" class="download-tool edge-end" label={t('download.reveal.a11y', { had: line.text, reveal })} hint={reveal} onclick={() => void open(line.id)} />
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .had {
    display: grid;
    flex: none;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-8);
    min-height: var(--control-h);
  }
  .tick {
    display: flex;
    flex: none;
    color: var(--accent-ink);
  }
  .text {
    flex: 1;
    min-width: 0;
  }
  .gone {
    display: block;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }
</style>
