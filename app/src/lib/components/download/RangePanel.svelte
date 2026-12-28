<script lang="ts">
  // 구간 고르기(docs/design/system/patterns.md §6.6): 타임라인, 시작·길이·끝, 안내 한 줄.
  // 고치는 동안에는 틀렸다고 말하지 않는다. 칸을 떠나거나 Enter를 누르면 말한다.
  import { tick, untrack } from 'svelte';
  import { t } from '../../copy/ko';
  import type { Span } from '../../download/rules';
  import { formatClock, formatSpan } from '../../format/duration';
  import { EDITOR_ARIA_KEYS, EDITOR_KEYS, shortcutText } from '../../platform';
  import type { Handle } from '../../rangeEdit';
  import { RANGE_FORMAT_EXAMPLE_SECS } from '../../receive';
  import { platform } from '../../stores/platform.svelte';
  import { modKey } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import TextField from '../ui/TextField.svelte';
  import { isImeKey } from '../ui/focus';
  import type { Player } from './player.svelte';
  import EditorTimeline from './EditorTimeline.svelte';

  interface Props {
    player: Player;
    marks: readonly Span[];
    /** 안내 줄의 id. 막힌 [구간 다운로드]가 까닭으로 가리킨다 */
    hintId: string;
  }
  let { player, marks, hintId }: Props = $props();

  const uid = $props.id();
  const helpId = `${uid}-help`;
  const ids: Record<Handle, string> = { start: `${uid}-start`, end: `${uid}-end` };
  const NAME = { start: 'download.start', end: 'download.end' } as const;
  const MARK = {
    start: { label: 'watch.mark.start', key: EDITOR_KEYS.markIn, aria: EDITOR_ARIA_KEYS.markIn },
    end: { label: 'watch.mark.end', key: EDITOR_KEYS.markOut, aria: EDITOR_ARIA_KEYS.markOut },
  } as const;

  const fields: Record<Handle, HTMLInputElement | null> = $state({ start: null, end: null });
  let timelineEl: HTMLElement | null = $state(null);
  let timeline: EditorTimeline | null = $state(null);
  $effect(() => {
    player.cancelDrag = () => timeline?.cancelDrag() ?? false;
    return () => {
      player.cancelDrag = () => false;
    };
  });

  /** 시각 칸으로 초점을 옮기고 글을 모두 고른다 */
  export function focusField(f: Handle) {
    fields[f]?.focus();
    fields[f]?.select();
  }

  const zoomHint = $derived(t('rangeEditor.timeline.help', { mod: shortcutText(platform.os, 'zoomMod') }));
  const keysHint = t('rangeEditor.timeline.keys', EDITOR_KEYS);

  const hint = $derived.by(() => {
    const e = player.shownError;
    if (e) return e.kind === 'format' ? t('range.error.format', { example: formatClock(RANGE_FORMAT_EXAMPLE_SECS) }) : t(e.kind === 'order' ? 'range.error.order' : 'range.error.beyond');
    if (player.nativeOnly) return t('rangeEditor.uncoupled.body');
    if (player.needs) return t('download.need');
    const margin = player.session.targetDuration;
    return margin === null ? t('range.help.unknown') : t('range.help', { margin: formatSpan(margin) });
  });

  function onkeydown(f: Handle, e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.key === 'Enter' && !modKey(e)) {
      e.preventDefault();
      player.commitField(f);
      return;
    }
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    player.nudgeField(f, e.key === 'ArrowUp' ? 1 : -1, e.repeat);
  }

  // 막대는 전체가 보이면 사라진다. 초점이 거기 있었으면 타임라인이 이어받아 확대 키가 계속 듣는다
  let wasZoomed = false;
  $effect.pre(() => {
    const on = player.zoomed;
    untrack(() => {
      if (wasZoomed && !on && document.activeElement?.getAttribute('role') === 'scrollbar') void tick().then(() => timelineEl?.focus());
      wasZoomed = on;
    });
  });

  const invalid = (f: Handle) => (player.shownError?.field === f ? ({ invalid: true, 'aria-describedby': hintId } as const) : ({ invalid: false, 'aria-describedby': hintId } as const));

  /** 타임라인이나 손잡이로 옮겨 갔으면 그쪽이 영상을 움직인다 */
  const toTimeline = (to: EventTarget | null) => to instanceof Element && to.closest('[data-timeline]') !== null;
</script>

<div class="panel">
  <div class="lane">
    {#if player.length !== null && player.sel}
      <EditorTimeline
        bind:this={timeline}
        bind:el={timelineEl}
        length={player.length}
        start={player.sel.start}
        end={player.sel.end}
        band={player.sel.band && !player.shownError}
        position={player.now}
        seekable={!player.nativeOnly}
        {marks}
        view={player.view}
        describedby={helpId}
        fieldIds={ids}
        onmove={(h, secs, phase) => player.move(h, secs, phase)}
        onseek={(secs, phase) => player.track(secs, phase)}
        onview={(v) => player.setView(v)}
        onfollow={(on) => player.setFollowing(on)}
        ondrag={(on) => player.drag(on)}
        oncancel={() => player.restore()}
      />
    {:else}
      <p class="unknown">{t('rangeEditor.noLength.body')}</p>
    {/if}
    <span class="zoom">
      <IconButton icon="zoom-out" class="download-tool" label={t('download.zoomOut')} hint={`${t('download.zoomOut')}\n${zoomHint}\n${keysHint}`} aria-disabled={player.zoomed ? undefined : 'true'} aria-describedby={helpId} onclick={() => player.zoom('out')} />
      <IconButton icon="zoom-in" class="download-tool" label={t('download.zoomIn')} hint={`${t('download.zoomIn')}\n${zoomHint}\n${keysHint}`} aria-disabled={player.canZoomIn ? undefined : 'true'} aria-describedby={helpId} onclick={() => player.zoom('in')} />
    </span>
  </div>
  <p id={helpId} class="sr-only">{zoomHint} {keysHint}</p>

  {#snippet field(f: Handle)}
    <label id={`${ids[f]}-name`} class="name" for={ids[f]}>{t(NAME[f])}</label>
    <TextField
      id={ids[f]}
      labelledby={`${ids[f]}-name`}
      class="download-time num"
      bind:value={() => player.fieldText(f, formatClock), (v) => player.type(f, v)}
      bind:el={fields[f]}
      inputmode="numeric"
      placeholder={t(f === 'start' ? 'range.fromBegin' : 'range.toEnd')}
      aria-keyshortcuts="ArrowUp ArrowDown"
      {...invalid(f)}
      onfocus={(e) => player.focusField(f, e.currentTarget.value)}
      onblur={(e) => player.blurField(f, !toTimeline(e.relatedTarget))}
      onkeydown={(e) => onkeydown(f, e)}
      onkeyup={(e) => (e.key === 'ArrowUp' || e.key === 'ArrowDown') && player.releaseField(f)}
    />
  {/snippet}
  {#snippet mark(f: Handle)}
    <Button
      variant="ghost"
      class="download-mark"
      title={t('shortcut.hint.label', { label: t(MARK[f].label), key: MARK[f].key })}
      aria-keyshortcuts={MARK[f].aria}
      aria-disabled={player.nativeOnly ? 'true' : undefined}
      aria-describedby={player.nativeOnly ? hintId : undefined}
      onclick={() => player.mark(f)}>{t(MARK[f].label)}</Button
    >
  {/snippet}

  <!-- 찍기 둘이 한 까닭으로 막히면 묶음도 그 글을 가리킨다 -->
  <div class="download-times" role="group" aria-label={t('range.label')} aria-describedby={player.nativeOnly ? hintId : undefined}>
    <div class="time">
      <span class="cell">{@render field('start')}</span>
      {@render mark('start')}
    </div>
    <div class="download-length">
      <span class="name">{t('download.length')}</span>
      <span class="length num">{player.selectedSecs === null ? '-' : formatClock(player.selectedSecs)}</span>
    </div>
    <div class="time" data-end>
      {@render mark('end')}
      <span class="cell">{@render field('end')}</span>
    </div>
  </div>

  <p id={hintId} class="hint" data-error={player.shownError ? '' : undefined} role="status">{hint}</p>
</div>

<style>
  .panel {
    display: grid;
    flex: none;
    gap: var(--space-8);
    padding: var(--space-12) var(--space-16) calc(var(--space-12) + var(--space-2));
  }
  .lane {
    display: flex;
    align-items: center;
    gap: var(--space-12);
  }
  .unknown {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: var(--timeline-lane-sm-h);
    margin: 0;
    /* 두 줄로 접혀도 트랙과 같은 높이다 */
    padding: 0 var(--space-8);
    border-radius: var(--radius-control);
    background: var(--bg);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    text-align: center;
  }
  .zoom {
    display: flex;
    flex: none;
    gap: var(--space-4);
  }
  .time {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-4);
  }
  .time[data-end] {
    flex-wrap: wrap-reverse;
    align-items: flex-start;
    justify-content: flex-end;
  }
  .cell {
    display: grid;
    gap: var(--space-2);
  }
  .time[data-end] .name {
    text-align: end;
  }
  .name,
  .hint {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }
  .download-length {
    display: grid;
    gap: var(--space-2);
    text-align: center;
  }
  .length {
    display: grid;
    place-items: center;
    min-height: calc(var(--control-h) + var(--space-2));
    font-size: var(--text-title);
  }
  /* 글이 없어도 자리는 남는다 */
  .hint {
    min-height: var(--leading-caption);
  }
  .hint[data-error] {
    color: var(--danger-ink);
  }
  @media (forced-colors: active) {
    .unknown {
      outline: 1px solid CanvasText;
    }
  }
</style>
