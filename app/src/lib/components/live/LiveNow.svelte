<script lang="ts">
  // 지금 방송 줄(patterns.md §3.3). 값을 받아 그리기만 한다: 갤러리와 시험이 같은 부품으로 모든 상태를 본다.
  import { t } from '../../copy/ko';
  import type { NowActionId, NowView } from '../../live/nowView';
  import Button from '../ui/Button.svelte';
  import { focusables } from '../ui/focus';
  import Icon from '../ui/Icon.svelte';
  import Notice from '../ui/Notice.svelte';
  import Thumb from '../ui/Thumb.svelte';

  interface Props {
    view: NowView;
    onaction: (id: NowActionId) => void;
    el?: HTMLElement | null;
  }
  let { view, onaction, el = $bindable(null) }: Props = $props();

  let actionsEl: HTMLElement | null = $state(null);
  /** 초점이 줄의 단추에 있었다(바뀌기 직전) */
  let hadFocus = false;
  /** 사용자가 누른 단추가 다른 단추로 바뀌면 초점이 따라간다. 저절로 바뀐 것이면 줄에 둔다: 모르고 다른 일을 누르지 않게 */
  let follow = false;

  const ids = $derived(view.actions.map((a) => a.id).join(' '));
  $effect.pre(() => {
    void ids;
    hadFocus = !!actionsEl?.contains(document.activeElement);
  });
  $effect(() => {
    void ids;
    if (hadFocus && !el?.contains(document.activeElement)) {
      const next = follow && actionsEl ? focusables(actionsEl)[0] : null;
      (next ?? el)?.focus();
    }
    hadFocus = false;
    follow = false;
  });
  // 실패해서 누른 단추가 그대로 남았다: 그 뒤의 바뀜은 누른 결과가 아니다
  $effect(() => {
    if (view.error) follow = false;
  });

  function press(id: NowActionId) {
    follow = id === 'record' || id === 'cancel';
    onaction(id);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<section class="live-now surface-row" data-line={view.line ? '' : undefined} aria-label={t('live.now.label')} tabindex="-1" data-focus-container bind:this={el}>
  {#if view.thumb}<div class="live-now-thumb"><Thumb src={view.thumb.src} fallback={view.thumb.fallback} kind="video" /></div>{/if}
  <div class="live-now-text">
    {#if view.line}
      <p class="line">{view.status}</p>
    {:else}
      <p class="status num">
        {#if view.mark === 'dot'}<span class="dot" aria-hidden="true"></span>
        {:else if view.mark === 'clock'}<Icon name="clock" size="sm" />
        {:else if view.mark === 'warning'}<span class="warning"><Icon name="triangle-alert" size="sm" /></span>{/if}
        <span>{view.status}</span>
      </p>
    {/if}
    {#if view.title}<strong class="title"><bdi>{view.title}</bdi></strong>{/if}
    {#if view.error}
      <!-- 낭독은 탭이 한다: 그때그때 끼워 넣는 알림 영역은 읽히지 않는 조합이 있다(ADR-0033) -->
      <Notice variant="row" tone="danger" title={view.error.title}><p class="sub">{view.error.body}</p></Notice>
    {:else if view.note}<p class="sub">{view.note}</p>{/if}
  </div>
  {#if view.actions.length > 0}
    <div class="live-now-actions" bind:this={actionsEl}>
      {#each view.actions as a (a.id)}
        {#if a.primary}
          <Button variant="primary" loading={a.loading} aria-label={a.name} onclick={() => press(a.id)}>{a.label}</Button>
        {:else}
          <Button loading={a.loading} aria-label={a.name} onclick={() => press(a.id)}>{a.label}</Button>
        {/if}
      {/each}
    </div>
  {/if}
</section>

<style>
  .surface-row {
    border-radius: var(--radius-overlay);
    background: var(--surface);
    box-shadow: var(--shadow-card);
  }
  .surface-row[data-line] {
    /* 10 12 10 16 */
    padding-block: calc(var(--space-4) + var(--space-6));
    padding-inline-start: var(--space-16);
  }
  .live-now-text {
    display: grid;
    gap: var(--space-4);
  }
  .line {
    min-height: var(--leading-body);
  }
  .status {
    display: flex;
    align-items: center;
    gap: var(--space-6);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    font-weight: var(--weight-strong);
  }
  /* 글이 두 줄이 되면 표시는 첫 줄에 맞춘다 */
  .warning {
    display: flex;
    align-items: center;
    align-self: flex-start;
    height: var(--leading-caption);
    color: var(--warning-ink);
  }
  .dot {
    flex: none;
    align-self: flex-start;
    margin-block-start: calc((var(--leading-caption) - var(--space-8)) / 2);
    width: var(--space-8);
    height: var(--space-8);
    border-radius: var(--radius-pill);
    background: var(--danger);
  }
  .title {
    font-size: var(--text-title);
    line-height: var(--leading-title);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }
  .sub {
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .live-now-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--gap-sibling);
  }
  @media (forced-colors: active) {
    .surface-row {
      outline: 1px solid CanvasText;
    }
    .surface-row:focus-visible {
      outline: 2px solid Highlight;
    }
    .dot {
      background: CanvasText;
    }
  }
</style>
