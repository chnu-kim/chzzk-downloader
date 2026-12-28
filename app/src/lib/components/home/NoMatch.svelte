<script lang="ts">
  // 찾거나 거른 결과가 없을 때(계약 30 가-6). 세 탭이 함께 쓴다. 다음에 볼 곳만 단추로 준다.
  import { tick } from 'svelte';
  import { t } from '../../copy/ko';
  import { formatCount } from '../../format/duration';
  import { countCards } from '../../home/cards';
  import { channels } from '../../stores/channels.svelte';
  import { files } from '../../stores/files.svelte';
  import { home, type HomeTab } from '../../stores/home.svelte';
  import { live } from '../../stores/live.svelte';
  import Button from '../ui/Button.svelte';

  const query = $derived(home.query.trim());
  const cards = $derived(home.tab === 'clips' ? home.clipCards : home.videoCards);
  const inAll = $derived(home.tab !== 'live' && home.shownFilter !== 'all' && countCards(cards, query).all > 0);

  const clipsWhole = $derived(home.clipsState === 'ok' && channels.clipsDone && !channels.clips?.truncated);
  /** 다른 탭에 맞는 것. 끝까지 불러온 목록만 센다 */
  const others = $derived.by(() => {
    const list: { id: HomeTab; tab: string; n: number }[] = [
      { id: 'live', tab: t('kind.live'), n: live.shown.length },
      { id: 'videos', tab: t('home.tab.videos'), n: home.listState === 'ok' && !channels.videos?.truncated ? countCards(home.videoCards, query).all : 0 },
      { id: 'clips', tab: t('kind.clip'), n: clipsWhole ? countCards(home.clipCards, query).all : 0 },
    ];
    return list.filter((x) => x.id !== home.tab && x.n > 0);
  });
  const clipsPartial = $derived(home.tab === 'videos' && !clipsWhole && channels.clips !== null);

  /** 누른 단추가 사라진다: 바뀐 것을 고르는 자리로 초점을 옮긴다 */
  async function focusOn(selector: string) {
    await tick();
    document.querySelector<HTMLElement>(`.home-ctl ${selector}`)?.focus();
  }
  function showAll() {
    home.setFilter('all');
    void focusOn('[data-chip="all"]');
  }
  function showTab(tab: HomeTab) {
    home.setTab(tab);
    void focusOn(`[data-tab="${tab}"]`);
  }
</script>

<div class="none">
  {#if query}
    <p>{t('home.noMatch', { query })}</p>
    <div class="ways">
      {#if inAll}<Button variant="secondary" onclick={showAll}>{t('home.findAll')}</Button>{/if}
      {#each others as o (o.id)}
        <Button variant="secondary" onclick={() => showTab(o.id)}>{t('home.findTab', { tab: o.tab, n: formatCount(o.n) })}</Button>
      {/each}
      {#if clipsPartial}<Button variant="secondary" onclick={() => showTab('clips')}>{t('home.findIn', { tab: t('kind.clip') })}</Button>{/if}
      <Button variant="secondary" onclick={() => files.showSearch(home.query)}>{t('home.findFiles')}</Button>
    </div>
  {:else}
    <p>{t(home.tab === 'clips' ? 'home.noFilter.clips' : 'home.noFilter')}</p>
    <div class="ways"><Button variant="secondary" onclick={showAll}>{t('home.showAll')}</Button></div>
  {/if}
</div>

<style>
  .none {
    padding-block: var(--space-48);
    color: var(--fg-muted);
    text-align: center;
  }
  p {
    margin: 0;
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }
  .ways {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-8);
    margin-block-start: var(--space-12);
  }
</style>
