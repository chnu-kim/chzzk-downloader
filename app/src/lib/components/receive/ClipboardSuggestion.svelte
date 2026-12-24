<script lang="ts">
  // 창 포커스 때 클립보드의 치지직 주소 제안(system/patterns.md §7). 자동으로 불러오거나 받지 않는다.
  // Notice 하나: 클립보드 아이콘 · 안내 · 주소(말줄임, 선택 가능) · [불러오기] · [×].
  import { t } from '../../copy/ko';
  import Notice from '../ui/Notice.svelte';

  interface Props {
    link: string;
    onload: () => void;
    ondismiss: () => void;
  }

  let { link, onload, ondismiss }: Props = $props();
  const shown = $derived(link.replace(/^https?:\/\//, ''));
</script>

<div class="clip-suggest" role="group" aria-label={t('url.clipboard.title')}>
  <Notice
    variant="inline"
    tone="info"
    glyph="clipboard-paste"
    actions={[{ id: 'load', label: t('common.load'), onclick: onload }]}
    onclose={ondismiss}
  >
    <div class="suggest">
      <span class="suggest-title">{t('url.clipboard.title')}</span>
      <span class="suggest-link selectable ellipsis">{shown}</span>
    </div>
  </Notice>
</div>

<style>
  /* 좁은 폭·큰 글자에서는 주소가 제목 아래 줄로 내려간다(가로 넘침 0) */
  .suggest {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--space-8);
  }
  .suggest-title {
    flex: 0 1 auto;
    min-width: 0;
  }
  .suggest-link {
    flex: 1 1 12em;
    color: var(--fg-muted);
  }
  /* 글자 크게·아주 크게에서는 주소를 자르지 않고 감는다: app.css :root[data-text-scale] .suggest-link */
</style>
