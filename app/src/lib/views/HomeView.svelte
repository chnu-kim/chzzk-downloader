<script lang="ts">
  // 채널 홈(계약 30 가-4·가-5): 머리와 고정 줄, 띠, 탭 판(카드 격자나 생방송 탭).
  // 열(폭·좌우 여백)은 App이 소유한다(PageContainer). 로그인을 쓰지 않는 빌드는 고를 채널이 없어 처음 안내만 둔다.
  import { tick, untrack } from 'svelte';
  import CardGrid from '../components/home/CardGrid.svelte';
  import EmptyChannel from '../components/home/EmptyChannel.svelte';
  import HomeControls from '../components/home/HomeControls.svelte';
  import NoMatch from '../components/home/NoMatch.svelte';
  import LiveTab from '../components/live/LiveTab.svelte';
  import LegacyNotice from '../components/receive/LegacyNotice.svelte';
  import Button from '../components/ui/Button.svelte';
  import EmptyState from '../components/ui/EmptyState.svelte';
  import Notice from '../components/ui/Notice.svelte';
  import Spinner from '../components/ui/Spinner.svelte';
  import Surface from '../components/ui/Surface.svelte';
  import { errorCopy } from '../copy/errors';
  import { t, type CopyKey } from '../copy/ko';
  import { formatShortDate, formatTimeOfDay, wallOf } from '../format/date';
  import { filterCards, sortCards } from '../home/cards';
  import { announcer } from '../stores/announce.svelte';
  import { auth } from '../stores/auth.svelte';
  import { channels } from '../stores/channels.svelte';
  import { clock } from '../stores/clock.svelte';
  import { files } from '../stores/files.svelte';
  import { home } from '../stores/home.svelte';
  import { jobs } from '../stores/jobs.svelte';
  import { library } from '../stores/library.svelte';
  import { live } from '../stores/live.svelte';
  import { settings } from '../stores/settings.svelte';
  import { onUserScroll } from '../reveal';
  import { useDelayedLoading } from '../useDelayedLoading.svelte';
  import { localOffsetMin } from '../when';

  const PANEL = 'home-panel';
  /** 새로고침 전 자리로 돌아가려고 클립을 더 부르는 쪽 수 */
  const RESTORE_PAGES = 10;

  /** 사용자가 스스로 움직이기 시작하는 입력(휠·터치는 `onUserScroll`) */
  const MOVES = ['keydown', 'pointerdown'] as const;

  const clips = $derived(home.tab === 'clips');
  const cards = $derived(clips ? home.clipCards : home.videoCards);
  const listState = $derived(clips ? home.clipsState : home.listState);
  const error = $derived(clips ? home.clipsError : home.videosError);
  const refreshing = $derived(channels.listLoading || (clips ? channels.clipsLoading : channels.videosLoading));
  const shown = $derived(home.waiting ? [] : sortCards(filterCards(cards, home.shownFilter, home.query), home.shownFilter === 'all' ? 'published' : home.sort));
  /** 더 부르면 맞는 카드가 나올 수 있다 */
  const more = $derived(clips && channels.clips !== null && !channels.clipsDone);
  /** 다시 시도하는 동안의 목록. 답이 와서 목록이 바뀌면 저절로 끝난다 */
  let retryOf: object | null = $state.raw(null);
  /** 다음 쪽을 못 불러왔다. 다시 시도하는 동안에도 단추가 남는다 */
  const moreFailed = $derived(clips && more && (channels.clipsMoreError !== null || (channels.clipsMoreLoading && retryOf === channels.clips)));
  const searching = $derived(!home.waiting && shown.length === 0 && more && !moreFailed);
  const emptyChannel = $derived(cards.length === 0 && listState === 'ok' && !more && !(clips && channels.clips?.truncated));
  const loading = useDelayedLoading(() => home.tab !== 'live' && (listState === 'loading' ? shown.length === 0 : searching || home.waiting));
  const loadingMore = useDelayedLoading(() => clips && shown.length > 0 && channels.clipsMoreLoading);

  // ───────────────────────── 띠 ─────────────────────────

  const savedAt = $derived.by(() => {
    const at = (clips ? channels.clips : channels.videos)?.fetchedAt ?? 0;
    const offset = localOffsetMin();
    const [then, now] = [wallOf(at, offset), wallOf(clock.now / 1000, offset)];
    const today = then.y === now.y && then.mo === now.mo && then.d === now.d;
    return today ? formatTimeOfDay(then) : formatShortDate(then, now);
  });
  const band = $derived.by((): { title?: string; body: string } | null => {
    if (home.tab === 'live' || !error) return null;
    if (listState === 'saved') return { body: t('home.savedAt', { date: savedAt }) };
    const network = error.code === 'network';
    if (cards.length > 0) return { body: t(network ? 'home.offline.network' : 'home.offline.body') };
    if (!network) return { body: t('home.failed.body') };
    return errorCopy(error, { place: 'resolve' });
  });
  const retry = $derived({ id: 'retry', label: t('action.retry'), loading: refreshing, onclick: () => void channels.refresh() });
  /** 처음 쓰는 사람에게만: 하나라도 받았으면 기록이 있다 */
  const oldFiles = $derived(
    home.tab === 'videos' && home.listState === 'ok' && library.records?.length === 0 && home.videoCards.length > 0 && settings.dto?.guide === 'done',
  );

  // ───────────────────────── 로그인 없는 빌드 ─────────────────────────

  // 작업도 기록도 없으면 첫 실행 안내, 있으면 한 줄이다: 다운로드해 본 사람에게 처음 안내를 되풀이하지 않는다.
  // 아직 모르면 아무것도 그리지 않는다
  const emptyKind = $derived.by(() => {
    if (!jobs.ready || library.unread) return null;
    // 목록에 보이는 작업이 있으면 아래 막대가 말한다
    if (jobs.visibleCount > 0) return null;
    return jobs.state.jobs.size === 0 && library.records?.length === 0 ? 'first' : 'cleared';
  });
  let scopeKey = $state<CopyKey | null>(null);
  $effect.pre(() => {
    const status = auth.status;
    if (status == null || untrack(() => scopeKey) != null) return;
    scopeKey = status.delegatedChannels.length > 0 ? 'list.empty.scopeDelegated' : 'list.empty.scope';
  });

  // ───────────────────────── 클립 더 불러오기 ─────────────────────────

  /** 끝이 가까워지면 한 쪽을 더 부른다. 쪽이 붙을 때마다 다시 본다: 붙고도 끝이 보이면 이어 부른다 */
  function atEnd(el: HTMLElement) {
    void channels.clips;
    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((list) => list.some((e) => e.isIntersecting) && void channels.loadMoreClips(), {
      root: el.closest('.main'),
      rootMargin: '400px',
    });
    io.observe(el);
    return () => io.disconnect();
  }
  $effect(() => {
    if (channels.clipsMoreError && untrack(() => clips)) announcer.say(t('home.more.failed'));
  });

  // ───────────────────────── 스크롤 ─────────────────────────

  let root: HTMLElement | null = $state(null);
  let panel: HTMLElement | null = $state(null);
  const mainOf = () => root?.closest<HTMLElement>('.main') ?? null;

  /** 돌아갈 자리. 목록이 그만큼 길어질 때까지 남는다 */
  let goal: number | null = $state(null);
  let pages = 0;

  $effect(() => {
    if (!root) return;
    const main = mainOf();
    if (!main) return;
    const read = () => goal ?? main.scrollTop;
    home.readScroll = read;
    // 돌아가는 동안 사용자가 움직이면 그 자리가 이긴다
    const stop = () => (goal = null);
    const keep = () => {
      if (goal === null) home.scroll[home.tab] = main.scrollTop;
    };
    const offScroll = onUserScroll(stop);
    for (const e of MOVES) window.addEventListener(e, stop, { capture: true, passive: true });
    main.addEventListener('scroll', keep, { passive: true });
    return () => {
      offScroll();
      for (const e of MOVES) window.removeEventListener(e, stop, true);
      main.removeEventListener('scroll', keep);
      if (home.readScroll === read) home.readScroll = null;
    };
  });

  // 홈에 들어올 때와 탭·채널이 바뀔 때: 그 탭에서 보던 자리로
  $effect(() => {
    void [home.tab, channels.current?.channelId];
    untrack(() => {
      pages = 0;
      goal = home.scroll[home.tab];
    });
  });
  $effect(() => {
    const at = goal;
    void [shown, listState, channels.clips];
    if (at === null) return;
    const main = mainOf();
    if (!main) return;
    let live = true;
    // App의 화면 전환이 자리를 옮긴 뒤에 놓는다
    void tick().then(tick).then(() => {
      if (!live || goal !== at) return;
      main.scrollTop = at;
      const short = main.scrollHeight - main.clientHeight < at;
      if (short && (listState === 'loading' || home.waiting)) return;
      if (short && more && pages < RESTORE_PAGES && !channels.clipsMoreError) {
        pages++;
        void channels.loadMoreClips();
        return;
      }
      goal = null;
    });
    return () => (live = false);
  });

  // 거르기·정렬·찾는 말이 바뀌면 새 목록의 처음부터: 고정 줄이 붙어 그 밑으로 넘어가 있을 때만 옮긴다
  let first = true;
  $effect(() => {
    void [home.filter, home.sort, home.query];
    if (first) {
      first = false;
      return;
    }
    untrack(() => {
      const main = mainOf();
      const ctl = root?.querySelector('.home-ctl');
      if (!main || !ctl || !panel || goal !== null) return;
      const under = ctl.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
      if (under > 0 && getComputedStyle(ctl).position === 'sticky') main.scrollTop -= under;
    });
  });

  // ───────────────────────── 초점 ─────────────────────────

  // 초점을 가진 카드가 거르기나 새 목록으로 사라지면 같은 자리의 카드 → 마지막 카드 → 고른 칩.
  // 다시 시도가 성공해 띠나 끝줄의 단추가 사라져도 같다: 띠는 첫 카드, 끝줄은 새로 붙은 첫 카드
  $effect.pre(() => {
    const next = shown;
    void [band, oldFiles, moreFailed];
    const el = document.activeElement;
    if (!el || !root?.contains(el)) return;
    const lis = [...root.querySelectorAll('.card-grid > li')];
    const li = el.closest('.card-grid > li');
    const at = li ? lis.indexOf(li) : el.closest('.tail') ? lis.length : el.closest('.home-band') ? 0 : -1;
    if (at < 0) return;
    void tick().then(() => {
      if (el.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
      const card = panel?.querySelectorAll('.card-grid > li')[Math.min(at, next.length - 1)];
      const to = card?.querySelector<HTMLElement>('[data-card-title]') ?? root?.querySelector<HTMLElement>('[data-chip][aria-checked="true"]');
      to?.focus();
    });
  });
</script>

{#snippet failedTail()}
  <div class="tail">
    <p>{t('home.more.failed')}</p>
    <Button
      variant="secondary"
      loading={channels.clipsMoreLoading}
      onclick={() => {
        retryOf = channels.clips;
        void channels.loadMoreClips();
      }}>{t('action.retry')}</Button
    >
  </div>
{/snippet}
{#snippet scopeLine()}{scopeKey ? t(scopeKey) : ''}{/snippet}

<div class="home" bind:this={root}>
  <LegacyNotice />
  {#if auth.status?.state === 'disabled'}
    {#if emptyKind === 'first'}
      <Surface variant="group">
        <EmptyState
          title={t('list.empty.title')}
          icon="download"
          steps={[t('list.empty.step1'), t('list.empty.step2'), t('list.empty.step3')]}
          children={scopeKey ? scopeLine : undefined}
        />
      </Surface>
    {:else if emptyKind === 'cleared'}
      <EmptyState variant="inline">{t('list.cleared')}</EmptyState>
    {/if}
  {:else}
    <HomeControls controls={PANEL} />
    {#if band}
      <Notice class="home-band" tone="warning" title={band.title} actions={[retry]}>
        {band.body}
      </Notice>
    {:else if oldFiles}
      <Notice class="home-band" tone="info" glyph="folder" live="announcer" actions={[{ id: 'scan', label: t('library.scan'), loading: files.scanning, onclick: () => void files.scan() }]}>
        {t('home.oldFiles.body')}
      </Notice>
    {/if}
    <div id={PANEL} role="tabpanel" aria-labelledby="{PANEL}-tab-{home.tab}" bind:this={panel}>
      {#if home.tab === 'live'}
        <LiveTab />
        {#if !live.waiting && home.query.trim() && live.shown.length === 0 && live.count > 0}<NoMatch />{/if}
      {:else if shown.length > 0}
        <CardGrid cards={shown} />
        {#if moreFailed}
          {@render failedTail()}
        {:else if more}
          <div class="tail" {@attach atEnd}>
            {#if loadingMore.visible}<Spinner /><p>{t('home.loading.clips')}</p>{/if}
          </div>
        {:else if clips && channels.clips?.truncated && !error}
          <div class="tail"><p>{t('home.more.end')}</p></div>
        {/if}
      {:else if emptyChannel}
        <EmptyChannel tab={clips ? 'clips' : 'videos'} />
      {:else if listState === 'loading' || searching || home.waiting}
        <div class="tail" {@attach searching ? atEnd : undefined}>
          {#if loading.visible}<Spinner /><p>{t(clips ? 'home.loading.clips' : 'home.loading.videos')}</p>{/if}
        </div>
      {:else if moreFailed}
        {@render failedTail()}
      {:else if cards.length > 0}
        <NoMatch />
      {/if}
    </div>
  {/if}
</div>

<style>
  .tail {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-8);
    min-height: var(--space-64);
    color: var(--fg-muted);
  }
  .tail p {
    margin: 0;
  }
</style>
