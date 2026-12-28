<script lang="ts">
  // 다운로드 창의 영상 자리(docs/design/system/patterns.md §6.6): 그림 → 재생 단추 → 영상. 창을 연 것만으로는 아무것도 열지 않는다.
  // `player`가 없으면(불러오는 중·실패·생방송·막힘) 그림뿐이다.
  import * as api from '../../api';
  import type { ResolvedDto } from '../../bindings';
  import { errorCopy, errorTone } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { formatClock } from '../../format/duration';
  import { noticeHelp } from '../../help';
  import { EDITOR_ARIA_KEYS, EDITOR_KEYS } from '../../platform';
  import { SEEK_STEP_SECS } from '../../rangeEdit';
  import type { ResolveStore } from '../../stores/resolve.svelte';
  import { CONTROLS_IDLE_MS } from '../../timing';
  import { useDelayedLoading } from '../../useDelayedLoading.svelte';
  import { gateActions } from '../receive/gateActions';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Notice from '../ui/Notice.svelte';
  import Spinner from '../ui/Spinner.svelte';
  import type { Player } from './player.svelte';

  interface Props {
    title: string;
    thumb: string | null;
    durationSecs: number | null;
    /** 구간을 고르는 중: 배지는 지금 위치이고, 열린 영상은 앱의 조작 줄로 움직인다 */
    range?: boolean;
    player?: Player | null;
    view?: ResolvedDto | null;
    /** 문이 닫혔을 때 [다시 불러오기]가 쓸 곳 */
    store?: ResolveStore;
    el?: HTMLElement | null;
  }
  let { title, thumb, durationSecs, range = false, player = null, view = null, store, el = $bindable(null) }: Props = $props();

  const uid = $props.id();
  const OPENING_ID = `${uid}-opening`;
  let failed: string | null = $state(null);
  const src = $derived(thumb !== null && thumb !== failed ? thumb : null);
  const phase = $derived(player?.session.phase ?? 'idle');
  const badge = $derived(range && player ? formatClock(Math.floor(player.now)) : durationSecs ? formatClock(durationSecs) : null);
  const gate = $derived(player?.session.gateError ?? null);
  const gateCopy = $derived(gate ? errorCopy(gate, { place: 'resolve' }) : null);
  const denied = $derived(gate?.code === 'notOwnContent' || gate?.code === 'ownershipUnknown');

  const slow = useDelayedLoading(() => phase === 'opening');

  /** 보는 동안 움직임이 없으면 조작 줄이 물러난다 */
  let idle = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function wake() {
    idle = false;
    clearTimeout(timer);
    timer = setTimeout(() => (idle = true), CONTROLS_IDLE_MS);
  }
  $effect(() => {
    if (player?.playing) wake();
    return () => clearTimeout(timer);
  });

  /** 첫 장면이 오기 전인가. 화면 읽기가 빈 영상을 다 된 것으로 읽지 않게 한다 */
  let mediaBusy = $state(true);
  $effect(() => {
    if (phase !== 'ready') mediaBusy = true;
  });

  const hint = (label: string, key: string) => t('shortcut.hint.label', { label, key });
  const playLabel = $derived(player?.playing ? t('action.pause') : t('watch.start.label'));
  const backLabel = t('rangeEditor.back.label', { n: SEEK_STEP_SECS });
  const forwardLabel = t('rangeEditor.forward.label', { n: SEEK_STEP_SECS });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="download-video" onpointermove={wake} bind:this={el}>
  {#if phase !== 'ready'}
    {#if src !== null}
      {#if !range}<img class="behind" {src} alt="" aria-hidden="true" draggable="false" />{/if}
      <img class="poster" {src} alt="" draggable="false" onerror={() => (failed = src)} />
    {:else}
      <span class="none"><Icon name="video" /></span>
    {/if}
  {/if}

  {#if player}
    {#if phase === 'idle' || phase === 'opening' || (phase === 'failed' && denied)}
      {#if !denied}
        <span class="start" bind:this={player.startEl}>
          <IconButton
            icon="play"
            class="download-play"
            label={t('watch.start.a11y', { title })}
            hint={t('watch.start.label')}
            aria-busy={phase === 'opening' ? 'true' : undefined}
            aria-disabled={phase === 'opening' ? 'true' : undefined}
            aria-describedby={phase === 'opening' ? OPENING_ID : undefined}
            data-loading={slow.visible ? '' : undefined}
            onclick={() => player.start()}
          />
          {#if phase === 'opening'}<span id={OPENING_ID} class="sr-only">{t('watch.opening')}</span>{/if}
          {#if slow.visible}<span class="opening"><Spinner /></span>{/if}
        </span>
      {/if}
    {:else if phase === 'failed'}
      <div class="lost" role={gateCopy ? undefined : 'alert'}>
        {#if gateCopy}
          <Notice variant="inline" tone={errorTone(gate?.code ?? 'internal')} title={gateCopy.title} actions={gateActions(gateCopy, () => player.start(), store)} help={noticeHelp(gateCopy.helpId)}>
            {#if gateCopy.body}<p class="line">{gateCopy.body}</p>{/if}
          </Notice>
        {:else}
          <p class="line">{t('watch.error.body')}</p>
          <span class="ways">
            <Button onclick={() => player.start()}>{t('action.retry')}</Button>
            <Button onclick={() => view && void api.openContentPage(view.content).catch(() => {})}>{t('watch.openInChzzk.label')}</Button>
          </span>
        {/if}
      </div>
    {:else if phase === 'ready'}
      <!-- 같은 <video>를 [영상 전체]와 [구간]이 이어 쓴다: 바뀌는 것은 조작 줄뿐이다 -->
      <!-- svelte-ignore a11y_media_has_caption -->
      <video
        class="player"
        controls={!range || !player.session.controllable}
        tabindex={range && player.session.controllable ? -1 : 0}
        preload="metadata"
        playsinline
        bind:this={player.video}
        src={player.session.src || undefined}
        aria-label={t('watch.player.a11y', { title })}
        aria-busy={mediaBusy ? 'true' : undefined}
        onloadeddata={() => (mediaBusy = false)}
        onemptied={() => (mediaBusy = true)}
        onerror={() => player.session.videoFailed()}
        onloadedmetadata={player.onmeta}
        ondurationchange={player.ondur}
        ontimeupdate={player.ontime}
        onseeked={player.onseeked}
        onplay={player.onplay}
        onpause={player.onpause}
        onended={player.onended}
        onvolumechange={() => (player.muted = !!player.video?.muted)}
      ></video>
      {#if range && player.session.controllable}
        <div class="controls download-chip" data-idle={player.playing && idle ? '' : undefined} role="group" aria-label={t('rangeEditor.controls.label')}>
          <IconButton icon="skip-back" label={t('rangeEditor.toStart.label')} disabled={!player.coupled} onclick={() => player.toStart()} />
          <IconButton
            icon="rewind"
            class="download-step"
            label={backLabel}
            hint={hint(backLabel, EDITOR_KEYS.back)}
            aria-keyshortcuts={EDITOR_ARIA_KEYS.back}
            disabled={!player.coupled}
            onclick={() => player.stepBy(-SEEK_STEP_SECS)}
          />
          <IconButton
            icon={player.playing ? 'pause' : 'play'}
            label={playLabel}
            hint={hint(playLabel, EDITOR_KEYS.play)}
            aria-keyshortcuts={EDITOR_ARIA_KEYS.play}
            disabled={!player.coupled}
            onclick={() => player.togglePlay()}
          />
          <IconButton
            icon="fast-forward"
            class="download-step"
            label={forwardLabel}
            hint={hint(forwardLabel, EDITOR_KEYS.forward)}
            aria-keyshortcuts={EDITOR_ARIA_KEYS.forward}
            disabled={!player.coupled}
            onclick={() => player.stepBy(SEEK_STEP_SECS)}
          />
          <IconButton icon="skip-forward" label={t('rangeEditor.toEnd.label')} disabled={!player.coupled} onclick={() => player.toEnd()} />
          <span class="now num">
            <span aria-hidden="true">{badge}</span>
            <span class="sr-only">{t('rangeEditor.now.label', { time: badge ?? '' })}</span>
          </span>
          <IconButton icon="repeat" label={t('watch.range.loop.label')} aria-pressed={player.loop} disabled={!player.coupled} onclick={() => player.toggleLoop()} />
          <IconButton icon={player.muted ? 'volume-x' : 'volume-2'} label={t('rangeEditor.mute.label')} aria-pressed={player.muted} disabled={!player.coupled} onclick={() => player.toggleMute()} />
        </div>
      {/if}
    {/if}
  {/if}

  {#if badge !== null && phase !== 'ready' && phase !== 'failed'}<span class="clock download-chip num" data-badge>{badge}</span>{/if}
</div>

<style>
  .behind,
  .poster,
  .player {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .behind {
    /* 흐린 가장자리가 보이지 않게 밖으로 넓힌다. 넘친 것은 영상 자리가 자른다 */
    inset: -2.5rem;
    width: calc(100% + 5rem);
    height: calc(100% + 5rem);
    max-width: none;
    object-fit: cover;
    filter: blur(1.75rem) brightness(0.6);
  }
  .poster,
  .player {
    object-fit: contain;
  }
  /* 웹뷰의 조작 줄은 늘 어두운 바탕 위에 있다 */
  .player {
    color-scheme: dark;
  }
  .none {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }
  .start {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }
  .opening {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  .lost {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-12);
    padding: var(--space-16);
    overflow-y: auto;
    background: var(--stage);
    text-align: center;
  }
  .ways {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--gap-sibling);
  }
  .line {
    margin: 0;
  }
  .clock {
    position: absolute;
    inset-block-end: var(--space-6);
    inset-inline-end: var(--space-6);
    padding: var(--space-2) var(--space-6);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .controls {
    position: absolute;
    inset-inline: 0;
    inset-block-end: var(--space-8);
    display: flex;
    align-items: center;
    width: max-content;
    max-width: calc(100% - 2 * var(--space-8));
    margin-inline: auto;
    padding: var(--space-2);
    border-radius: var(--radius-control);
    transition: opacity var(--motion-fast) var(--ease-out);
  }
  /* 보는 동안 포인터도 초점도 없으면 장면을 가리지 않게 물러난다. 접근 트리에는 남는다 */
  .controls[data-idle]:not(:focus-within) {
    opacity: 0;
  }
  .now {
    padding-inline: var(--space-8);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  @media (forced-colors: active) {
    .behind {
      display: none;
    }
    .player {
      color-scheme: inherit;
    }
  }
</style>
