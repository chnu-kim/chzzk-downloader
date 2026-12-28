<script lang="ts">
  // 생방송 탭(ADR-0810): 지금 방송 줄 → 녹화한 방송 카드. 찾는 말에 맞는 카드가 없을 때의 화면은 홈이 그린다.
  import { onDestroy, tick, untrack } from 'svelte';
  import * as api from '../../api';
  import type { AppError, JobDto } from '../../bindings';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { t } from '../../copy/ko';
  import { sizeBaseOf } from '../../format/bytes';
  import { nowView, type NowActionId } from '../../live/nowView';
  import { copyReport } from '../../report';
  import { announcer } from '../../stores/announce.svelte';
  import { channels } from '../../stores/channels.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { library } from '../../stores/library.svelte';
  import { live } from '../../stores/live.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { ui } from '../../stores/ui.svelte';
  import { ETA_REFRESH_MS } from '../../timing';
  import { useDelayedLoading } from '../../useDelayedLoading.svelte';
  import { modalLayerDepth } from '../ui/modalLayer';
  import LiveNow from './LiveNow.svelte';
  import RecordedCard from './RecordedCard.svelte';

  let nowEl: HTMLElement | null = $state(null);
  const reportCopied = new CopiedLabel();
  onDestroy(() => reportCopied.dispose());

  // ---- 지금 방송 줄 ----
  const job = $derived('job' in live.now ? live.now.job : null);
  const checking = useDelayedLoading(() => live.now.kind === 'checking');
  // 연결 대기 중에는 진행률 이벤트가 없어도 경과 시간이 흐른다(다운로드 목록의 행과 같은 간격)
  let ticking = $state(0);
  const waiting = $derived(live.now.kind === 'net');
  $effect(() => {
    if (!waiting) return;
    ticking = Date.now();
    const timer = setInterval(() => (ticking = Date.now()), ETA_REFRESH_MS);
    return () => clearInterval(timer);
  });
  const view = $derived.by(() => {
    const v = nowView(live.now, {
      progress: job ? (jobs.state.progress.get(job.id) ?? null) : null,
      now: waiting && ticking ? ticking : clock.now,
      waitingSince: job ? (jobs.waitingSince.get(job.id) ?? null) : null,
      base: sizeBaseOf(platform.os),
      live: channels.live,
      starting: live.starting,
      refreshing: channels.liveLoading,
      checkingShown: checking.visible,
      error: live.startError,
      errorContext: { cookiesEnabled: settings.cookiesEnabled, naverCookiesSaved: settings.naverCookiesSaved, cookiesAtFailure: live.startErrorSent },
    });
    return reportCopied.on ? { ...v, actions: v.actions.map((a) => (a.id === 'copyReport' ? { ...a, label: t('action.copied') } : a)) } : v;
  });

  // 시작하지 못한 까닭은 누른 결과라 바로 읽는다(처음 그릴 때 이미 있던 것은 읽지 않는다)
  let told = live.startError;
  $effect(() => {
    const e = live.startError;
    if (e === told) return;
    told = e;
    const c = untrack(() => view.error);
    if (c) announcer.alert([c.title, c.body].filter(Boolean).join('. '));
  });

  function act(id: NowActionId) {
    const error = live.startError;
    if (id === 'record') void live.record();
    else if (id === 'retry') void live.recheck();
    else if (id === 'cancel') job && void jobs.act(job.id, 'cancel');
    else if (id === 'stop') job && stop(job);
    else if (id === 'settings') ui.goSettings({ cookies: settings.naverCookiesSaved ? 'switch' : true });
    else if (id === 'enableCookies') ui.goSettings({ cookies: 'switch' });
    else if (id === 'openCookieSettings' || id === 'reenterCookies') ui.goSettings({ cookies: true });
    else if (id === 'changeFolder') void changeFolder();
    else if (id === 'showInList') error?.payload?.type === 'duplicateOutput' && jobs.reveal(error.payload.jobId);
    else if (id === 'copyReport') error && void copyReport(error, settings.info).then((ok) => ok && reportCopied.flash());
  }

  async function changeFolder() {
    try {
      const picked = await api.pickFolder(settings.dto?.effectiveDownloadFolder);
      if (!picked) return;
      live.startError = null;
      await settings.patch({ downloadFolder: picked }, 'outside');
    } catch (e) {
      live.startError = e as AppError;
    }
  }

  // ---- 녹화 마치기 확인 창 뒤의 초점: 연 단추가 남아 있으면 그 단추(창이 돌려준다), 없어졌으면 줄 ----
  let frame = 0;
  onDestroy(() => cancelAnimationFrame(frame));
  let stopOpener: Element | null = null;
  function stop(j: JobDto) {
    // 아직 줄 서 있으면 마칠 녹화가 없다(셸은 받는 중인 녹화만 마친다): 목록에서 뺀다
    void jobs.act(j.id, j.status === 'queued' ? 'cancel' : 'stop');
    stopOpener = jobs.stopConfirm?.id === j.id ? document.activeElement : null;
  }
  const confirming = $derived(jobs.stopConfirm !== null);
  $effect(() => {
    if (confirming || !stopOpener) return;
    const opener = stopOpener;
    stopOpener = null;
    // 창은 사라지는 움직임이 끝난 뒤 초점을 돌려준다. 그다음 프레임에 본다
    const settle = () => {
      if (modalLayerDepth() > 0) frame = requestAnimationFrame(settle);
      else frame = requestAnimationFrame(() => !opener.isConnected && nowEl?.focus());
    };
    settle();
  });

  // ---- 방송 상태를 다시 묻는 때: 들어올 때와 창이 앞으로 올 때 ----
  $effect(() => {
    if (ui.windowFocused) untrack(() => live.refreshIfStale());
  });

  // ---- 녹화한 방송 ----
  const cardId = (key: string) => `live-${key.replace(':', '-')}`;
  // 진행률이 올 때마다 다시 확인하지 않게 번호만 본다
  const watched = $derived(live.shown.flatMap((c) => (c.record ? [c.record.id] : [])).join());
  $effect(() => (watched ? library.watch(watched.split(',').map(Number)) : undefined));
  const empty = $derived(live.count === 0 && jobs.ready && library.records !== null && !!channels.current?.own);

  $effect(() => {
    const to = live.revealing;
    if (!to) return;
    live.revealing = null;
    // 홈이 탭의 스크롤 자리를 되돌린 다음에 옮긴다
    void tick().then(() => {
      frame = requestAnimationFrame(() => {
        const el = document.getElementById(cardId(to.key));
        el?.scrollIntoView?.({ block: 'center', behavior: 'auto' }); // jsdom에는 없다
        el?.focus({ preventScroll: true });
      });
    });
  });

  // 초점이 카드에 있는 채 화면을 떠나면 focusout이 오지 않을 수 있다
  onDestroy(() => (live.highlighted = null));
  function leaveCard(e: FocusEvent) {
    const card = e.target instanceof Element ? e.target.closest('article') : null;
    // 창만 뒤로 갔으면 초점은 그 카드에 그대로 있다
    if (!card || card.id !== (live.highlighted && cardId(live.highlighted)) || card.contains(e.relatedTarget as Node | null) || card.contains(document.activeElement)) return;
    live.highlighted = null;
  }
</script>

<LiveNow {view} onaction={act} bind:el={nowEl} />
{#if live.missed}<p class="missed">{t('live.now.missed')}</p>{/if}
{#if live.shown.length > 0}
  <h2 class="heading">{t('live.recorded.title')}</h2>
  <ul class="card-grid" onfocusout={leaveCard}>
    {#each live.shown as card (card.key)}
      <li><RecordedCard id={cardId(card.key)} {card} siblings={live.recordings} highlighted={live.highlighted === card.key} /></li>
    {/each}
  </ul>
{:else if empty}
  <p class="nothing">{t('live.recorded.empty')}</p>
{/if}

<style>
  .missed {
    /* 줄에 붙은 말이다: 줄의 아래 여백 안으로 올린다 */
    margin-block: calc(0px - var(--space-12)) var(--space-24);
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .heading {
    margin-block-end: var(--space-8);
    font-size: var(--text-title);
    line-height: var(--leading-title);
    font-weight: var(--weight-strong);
  }
  .nothing {
    /* 56 */
    padding-block: calc(var(--space-48) + var(--space-8));
    color: var(--fg-muted);
    text-align: center;
  }
</style>
