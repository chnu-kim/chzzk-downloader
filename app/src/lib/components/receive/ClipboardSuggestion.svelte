<script lang="ts">
  // 창 포커스 때 클립보드의 치지직 주소 제안(system/patterns.md §7). 자동으로 불러오거나 받지 않는다.
  import { t } from '../../copy/ko';
  import Button from '../ui/Button.svelte';
  import IconButton from '../ui/IconButton.svelte';

  interface Props {
    link: string;
    onload: () => void;
    ondismiss: () => void;
  }

  let { link, onload, ondismiss }: Props = $props();
  const shown = $derived(link.replace(/^https?:\/\//, ''));
</script>

<div class="clip-suggest" role="group" aria-label={t('url.clipboard.title')}>
  <div class="suggest">
    <span>{t('url.clipboard.title')}</span>
    <span class="suggest-link selectable ellipsis">{shown}</span>
  </div>
  <Button onclick={onload}>{t('common.load')}</Button>
  <IconButton icon="x" label={t('common.close')} onclick={ondismiss} />
</div>

<style>
  .clip-suggest {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-6);
  }
  .suggest {
    display: grid;
    /* 128: 이보다 좁으면 단추가 아래 줄로 간다 */
    flex: 1 1 calc(var(--space-64) + var(--space-64));
    min-width: 0;
  }
  .suggest-link {
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  /* 글자 크게·아주 크게에서는 주소를 자르지 않고 감는다: app.css :root[data-text-scale] .suggest-link */
</style>
