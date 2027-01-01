<script lang="ts">
  // 채널 홈의 머리와 고정 줄(계약 30 가-4·마-7). 머리는 흘러가고 탭과 거르기(.home-ctl)만 위에 붙는다.
  // 정렬은 거르기 줄이 아니라 머리의 찾기 칸 옆이다: 나왔다 사라질 때 누르던 거르기 단추와 카드가 밀리지 않는다.
  import { tick } from 'svelte';
  import { t, type CopyKey } from '../../copy/ko';
  import { cleanDisplayText } from '../../format/display';
  import { formatCount } from '../../format/duration';
  import { countCards, type Filter, type HomeSort } from '../../home/cards';
  import { ariaShortcut, shortcutTitle } from '../../platform';
  import { auth } from '../../stores/auth.svelte';
  import { announcer } from '../../stores/announce.svelte';
  import { channels } from '../../stores/channels.svelte';
  import { home, type HomeTab } from '../../stores/home.svelte';
  import { library } from '../../stores/library.svelte';
  import { live } from '../../stores/live.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { ui } from '../../stores/ui.svelte';
  import { SEARCH_SAY_MS } from '../../timing';
  import { useDelayedLoading } from '../../useDelayedLoading.svelte';
  import Avatar from '../ui/Avatar.svelte';
  import Chips from '../ui/Chips.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import SearchField from '../ui/SearchField.svelte';
  import Select from '../ui/Select.svelte';
  import Tabs from '../ui/Tabs.svelte';
  import { clipTitle } from '../ui/clipTitle';

  /** 탭 판의 id */
  let { controls }: { controls: string } = $props();

  const uid = $props.id();

  const TABS: { id: HomeTab; key: CopyKey; search: CopyKey }[] = [
    { id: 'live', key: 'kind.live', search: 'home.search.live' },
    { id: 'videos', key: 'home.tab.videos', search: 'home.search.videos' },
    { id: 'clips', key: 'kind.clip', search: 'home.search.clips' },
  ];
  const FILTERS: Record<Filter, CopyKey> = { all: 'home.filter.all', none: 'home.filter.none', part: 'home.filter.part', full: 'home.filter.full' };

  const clips = $derived(home.tab === 'clips');
  const listState = $derived(clips ? home.clipsState : home.listState);
  const error = $derived(clips ? home.clipsError : home.videosError);
  /** 수를 말할 수 있을 때만: 덜 받은 목록의 수를 채널 전체의 수로 보이지 않는다 */
  const whole = $derived(clips ? channels.clipsDone && !channels.clips?.truncated : !channels.videos?.truncated);

  const id = $derived(channels.current?.channelId ?? auth.status?.channelId ?? '');
  const plain = $derived(cleanDisplayText(channels.current?.channelName ?? auth.status?.channelName ?? ''));
  const name = $derived(channels.current?.own === false ? t('account.delegated', { name: plain }) : plain);

  const loading = useDelayedLoading(() => home.tab !== 'live' && listState === 'loading');

  /** 이름 아래 한 줄. 말할 것이 없으면 빈 글 */
  const line = $derived.by(() => {
    if (home.tab === 'live' && !live.counted) return '';
    if (home.tab === 'live') return live.count > 0 ? t('live.recorded.count', { n: formatCount(live.count) }) : t('live.recorded.none');
    if (listState === 'loading') return loading.visible ? t(clips ? 'home.loading.clips' : 'home.loading.videos') : '';
    if (listState !== 'ok') return t(error?.code === 'network' ? 'home.failed.network' : 'home.failed');
    if (clips) return whole ? t('home.count.clips', { n: formatCount(channels.clips!.clips.length) }) : '';
    return whole ? t('home.count.videos', { n: formatCount(channels.videos!.videos.length) }) : t('home.truncated');
  });

  const cards = $derived(clips ? home.clipCards : home.videoCards);
  const counts = $derived(listState === 'ok' && whole && library.records ? countCards(cards, home.query) : null);
  // 클립은 전체만 받는다: '일부만'이 없다
  const filters = $derived((['all', 'none', 'part', 'full'] as const).filter((f) => !(clips && f === 'part')));
  const options = $derived(
    // 기록을 못 읽으면 무엇을 받았는지 모른다: 모두만 남긴다
    filters.map((f) => ({ id: f, label: t(FILTERS[f]), count: counts?.[f], disabled: f !== 'all' && library.error !== null })),
  );
  const filterable = $derived(home.tab !== 'live' && listState !== 'failed');
  const sortable = $derived(filterable && (home.shownFilter === 'part' || home.shownFilter === 'full'));
  const sorts: { value: HomeSort; label: string }[] = [
    { value: 'published', label: t('sort.published') },
    { value: 'finished', label: t('sort.finished') },
  ];

  let field: HTMLInputElement | null = $state(null);
  $effect(() => {
    const el = field;
    if (!el) return;
    const target = {
      focus() {
        const main = el.closest('.main');
        if (main) main.scrollTop = 0;
        el.focus();
        el.select();
      },
    };
    ui.searchTarget = target;
    return () => {
      if (ui.searchTarget === target) ui.searchTarget = null;
    };
  });
  $effect(() =>
    ui.onEscape(() => {
      if (!home.query || document.activeElement !== field) return false;
      home.query = '';
      return true;
    }),
  );

  let sayTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(sayTimer));
  /** 치다가 멈추면 결과를 한 번 읽는다 */
  function onquery() {
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => {
      // 불러오는 중이거나 찾을 목록이 없으면 '없다'고 하지 않는다
      if (!home.query.trim() || (home.tab === 'live' ? live.waiting || live.count === 0 : listState === 'loading' || home.waiting || cards.length === 0)) return;
      const n = home.tab === 'live' ? live.shown.length : countCards(cards, home.query)[home.shownFilter];
      const more = home.tab === 'clips' && !channels.clipsDone;
      if (more) return;
      if (n === 0) announcer.say(t('home.noMatch', { query: home.query.trim() }));
      else announcer.say(t(home.tab === 'live' ? 'live.recorded.count' : clips ? 'home.count.clips' : 'home.count.videos', { n: formatCount(n) }));
    }, SEARCH_SAY_MS);
  }

  const busy = $derived(channels.listLoading || channels.videosLoading || channels.clipsLoading);
  $effect(() => {
    const run = () => void refresh();
    ui.refresh = run;
    return () => {
      if (ui.refresh === run) ui.refresh = null;
    };
  });
  async function refresh() {
    if (busy) return;
    if (library.error) void library.reload();
    const channelId = channels.current?.channelId;
    await channels.again();
    await tick();
    // 그 사이 채널을 바꿨거나 홈을 떠났으면 이 줄은 다른 이야기다
    if (!field || channels.current?.channelId !== channelId) return;
    // 생방송 탭에서 새로 안 것은 방송 상태다. 맡은 채널은 방송 상태를 묻지 않는다
    if (home.tab === 'live' && channels.current?.own) live.announceNow();
    else if (line) announcer.say(line);
  }
</script>

<div class="home-head">
  <Avatar name={plain} seed={id} src={channels.current?.photo} size={44} />
  <div class="who">
    <h1 class="name ellipsis" {@attach clipTitle}>{name}</h1>
    <p class="line num">{line}</p>
  </div>
  <div class="home-tools">
    {#if sortable}<Select class="home-sort" label={t('common.sort')} options={sorts} bind:value={home.sort} />{/if}
    <SearchField class="home-search" label={t(TABS.find((x) => x.id === home.tab)!.search)} bind:value={home.query} bind:el={field} onchange={onquery} />
    <IconButton
      icon="rotate-cw"
      class={busy ? 'spin' : ''}
      label={t('action.reresolve')}
      hint={shortcutTitle(platform.os, 'refresh', t('action.reresolve'))}
      aria-keyshortcuts={ariaShortcut(platform.os, 'refresh')}
      aria-describedby="{uid}-refresh"
      aria-disabled={busy ? 'true' : undefined}
      aria-busy={busy ? 'true' : undefined}
      onclick={() => void refresh()}
    />
    <span id="{uid}-refresh" hidden>{t('home.refresh.help')}</span>
  </div>
</div>
<div class="home-ctl layer-sticky">
  <Tabs label={t('common.kind')} tabs={TABS.map((x) => ({ id: x.id, label: t(x.key) }))} value={home.tab} onchange={(v) => home.setTab(v as HomeTab)} {controls} />
  {#if filterable}<Chips label={t('home.view')} {options} value={home.shownFilter} onchange={(v) => home.setFilter(v as Filter)} />{/if}
</div>

<style>
  .home-head {
    display: flex;
    align-items: center;
    gap: var(--space-12);
  }
  .who {
    /* 192. 정렬이 나와 자리가 모자라면 찾기 칸이 먼저 줄고, 아래 한 줄은 줄이 바뀌지 않는다 */
    flex: 1 0 calc(2 * var(--space-96));
    min-width: 0;
  }
  .name {
    margin: 0;
    font-size: var(--text-display);
    line-height: var(--leading-display);
    font-weight: var(--weight-strong);
  }
  .line {
    min-height: var(--leading-caption);
    margin: 0;
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .home-ctl {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-8) var(--space-16);
    margin: var(--space-8) calc(0px - var(--space-8)) var(--space-6);
    padding: var(--space-8);
    background: var(--bg);
  }
</style>
