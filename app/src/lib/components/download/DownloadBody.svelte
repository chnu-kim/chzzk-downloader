<script lang="ts">
  // 다운로드 창의 안: 불러오는 중·실패·준비를 갈아 끼운다. 제목과 메타는 셋이 같다.
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import type { ResolvedDto } from '../../bindings';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { actionLabel, errorCopy, errorTone, type ActionId } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { formatShortDate, parseKstDay, wallOf } from '../../format/date';
  import { cleanDisplayText } from '../../format/display';
  import { formatClock } from '../../format/duration';
  import { noticeHelp } from '../../help';
  import { copyReport } from '../../report';
  import { auth } from '../../stores/auth.svelte';
  import { channels } from '../../stores/channels.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { download } from '../../stores/download.svelte';
  import { dotted } from '../../download/rules';
  import { library } from '../../stores/library.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { ui } from '../../stores/ui.svelte';
  import { localOffsetMin } from '../../when';
  import ErrorDetails from '../app/ErrorDetails.svelte';
  import Badge from '../ui/Badge.svelte';
  import Button from '../ui/Button.svelte';
  import { clipTitle } from '../ui/clipTitle';
  import { focusables, isImeKey } from '../ui/focus';
  import Notice from '../ui/Notice.svelte';
  import Spinner from '../ui/Spinner.svelte';
  import { useDelayedLoading } from '../../useDelayedLoading.svelte';
  import DownloadForm from './DownloadForm.svelte';
  import Stage from './Stage.svelte';

  interface Props {
    titleId: string;
    /** Esc: 안의 것부터 하나씩 */
    onescape: () => void;
    /** [취소]·[닫기] */
    onclose: () => void;
  }
  let { titleId, onescape, onclose }: Props = $props();

  let root: HTMLElement | null = $state(null);
  let titleEl: HTMLElement | null = $state(null);
  let form: DownloadForm | null = $state(null);

  // 창이 흐려지며 사라지는 동안 스토어는 이미 비었다. 마지막 값을 쥔다: 떼는 순간 안의 부품이 이 값을 한 번 더 읽는다(없으면 오류로 멈춘다)
  let last: ResolvedDto | null = null;
  const view = $derived((last = download.view ?? (download.target ? null : last)));
  const preview = $derived(download.preview);

  // ---- 메타: 카드와 같은 이름, 같은 날짜 ----
  const kind = $derived.by(() => {
    if (download.target?.ref.kind === 'live' || view?.playbackKind === 'live') return t('kind.live');
    if (download.target?.ref.kind === 'clip') return t('kind.clip');
    if (preview?.kind) return t(preview.kind === 'upload' ? 'kind.upload' : 'kind.replay');
    return view ? t(view.meta.liveOpenDate ? 'kind.replay' : 'kind.upload') : null;
  });
  const title = $derived.by(() => {
    const raw = view?.meta.title ?? preview?.title;
    return raw === undefined ? null : cleanDisplayText(raw) || kind;
  });
  const meta = $derived.by(() => {
    const day = parseKstDay(preview?.date ?? view?.meta.liveOpenDate ?? view?.meta.publishDate);
    const secs = view?.meta.durationSecs ?? preview?.durationSecs;
    const other = view && channels.current && view.meta.channelId !== channels.current.channelId ? cleanDisplayText(view.meta.channelName) : null;
    return dotted([
      other,
      other && view?.ownership === 'delegated' ? t('delegated.title') : null,
      kind,
      day && formatShortDate(day, wallOf(Math.floor(clock.now / 1000), localOffsetMin())),
      secs ? formatClock(secs) : null,
    ]);
  });
  const adult = $derived(view?.meta.adult ?? false);

  // ---- 실패 ----
  const copy = $derived(
    download.error
      ? errorCopy(download.error, {
          place: 'resolve',
          cookiesEnabled: settings.cookiesEnabled,
          naverCookiesSaved: settings.naverCookiesSaved,
          cookiesAtFailure: download.source.state.kind === 'error' ? download.source.state.cookiesAtFailure : undefined,
        })
      : null,
  );
  const reported = new CopiedLabel();
  onDestroy(() => reported.dispose());
  const actions = $derived(
    (copy?.actions ?? [])
      .filter((a) => a !== 'close' && a !== 'retry')
      .map((a) => ({ id: a, label: actionLabel(a), ...(a === 'copyReport' ? { copied: reported.on } : {}), onclick: () => act(a) })),
  );

  function act(a: ActionId) {
    const err = download.error;
    if (!err) return;
    if (a === 'copyReport') void copyReport(err, settings.info).then((ok) => ok && reported.flash());
    else if (a === 'login') void auth.login();
    else if (a === 'openCookieSettings' || a === 'reenterCookies' || a === 'enableCookies') {
      download.close({ quiet: true });
      ui.goSettings({ cookies: a === 'enableCookies' ? 'switch' : true });
    } else void download.retry();
  }

  // 금방 끝나는 불러오기는 번쩍이지 않는다. 글은 접근 트리에 처음부터 있다
  const slow = useDelayedLoading(() => download.phase === 'loading');

  // ---- 받은 파일 ----
  // 있는지는 창을 열자마자 묻는다: 없어진 파일이면 [영상 전체]부터 고른다
  const ids = $derived(download.target ? library.byContent(download.target.ref).map((r) => r.id) : []);
  $effect(() => library.watch(ids));
  $effect(() => {
    void library.unread;
    for (const id of ids) void library.fileState(id);
    untrack(() => download.reguess());
  });

  // ---- 초점과 층 ----
  export function escape(): boolean {
    return form?.escape() ?? false;
  }

  onMount(() => {
    ui.downloadOpen = true;
    // 초점이 body로 떨어진 때의 Esc
    const off = ui.onEscape(() => {
      onescape();
      return true;
    });
    // 창은 그려진 뒤 body로 옮겨지면서 초점을 잃는다. 그다음에 제목으로 간다
    queueMicrotask(() => titleEl?.focus({ preventScroll: true }));
    return () => {
      off();
      ui.downloadOpen = false;
    };
  });

  // 갈아 끼울 때 사라지는 것에 초점이 있었으면 같은 자리의 새것으로 옮긴다
  $effect.pre(() => {
    void download.phase;
    void download.source.state;
    untrack(() => {
      const had = document.activeElement;
      if (!root?.contains(had)) return;
      const keep = had?.closest('[data-keep]')?.getAttribute('data-keep') ?? 'title';
      void tick().then(() => {
        if (had?.isConnected || !root || root.contains(document.activeElement)) return;
        (root.querySelector<HTMLElement>(`[data-keep="${keep}"]`) ?? titleEl)?.focus({ preventScroll: true });
      });
    });
  });

  /** 제목은 탭으로 닿지 않아 창의 Tab 돌리기가 모른다 */
  function onkeydown(e: KeyboardEvent) {
    if (isImeKey(e) || e.key !== 'Tab' || !e.shiftKey || document.activeElement !== titleEl || !root) return;
    e.preventDefault();
    focusables(root).at(-1)?.focus();
  }
</script>

{#snippet head()}
  <div class="head">
    <h2 id={title ? titleId : undefined} class="video-title" tabindex="-1" data-focus-container data-keep="title" bind:this={titleEl} {@attach clipTitle}>{#if title}<bdi>{title}</bdi>{/if}</h2>
    {#if meta}
      <p class="meta num">{#if adult}<Badge kind="adult" />{' '}{/if}{meta}</p>
    {/if}
  </div>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="download" data-wait={view ? undefined : ''} bind:this={root} {onkeydown}>
  {#if view && download.source.state.kind === 'ready'}
    {#key download.source.state.gen}
      <DownloadForm bind:this={form} {view} title={title ?? ''} {head} {onclose} onfocustitle={() => titleEl?.focus({ preventScroll: true })} />
    {/key}
  {:else}
    <div class="download-stage">
      <Stage title={title ?? ''} thumb={preview?.thumb ?? null} durationSecs={preview?.durationSecs ?? null} />
    </div>
    <div class="download-side">
      {@render head()}
      <div class="wait">
        {#if copy && download.error}
          <Notice variant="inline" tone={errorTone(download.error.code)} title={copy.title} {actions} help={noticeHelp(copy.helpId)} details={copy.detail ? errorDetails : undefined}>
            {#if copy.body}<p class="line">{copy.body}</p>{/if}
          </Notice>
        {:else}
          <p id={title ? undefined : titleId} class="loading" data-early={slow.visible ? undefined : ''} role="status"><Spinner size="sm" />{t('resolve.loading')}</p>
        {/if}
      </div>
    </div>
    <div class="download-foot">
      <Button data-keep="close" class={copy?.actions.includes('retry') ? '' : 'download-alone'} onclick={onclose}>{t(copy ? 'common.close' : 'common.cancel')}</Button>
      {#if copy?.actions.includes('retry')}<Button variant="primary" onclick={() => void download.retry()}>{t('action.retry')}</Button>{/if}
    </div>
  {/if}
</div>

{#snippet errorDetails()}<ErrorDetails detail={copy?.detail ?? ''} />{/snippet}

<style>
  .video-title {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    font-size: var(--text-title);
    font-weight: var(--weight-strong);
    line-height: var(--leading-title);
    overflow-wrap: anywhere;
  }
  .video-title:empty {
    display: none;
  }
  .meta {
    margin: var(--space-4) 0 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }
  .wait {
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    justify-content: center;
    min-height: calc(var(--space-64) + var(--space-48));
  }
  .loading {
    display: flex;
    align-items: center;
    gap: var(--space-8);
    margin: 0;
  }
  .loading[data-early] {
    opacity: 0;
  }
  .line {
    margin: 0;
  }
</style>
