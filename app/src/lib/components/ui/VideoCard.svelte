<script lang="ts" module>
  import type { IconName } from './icons';
  import type { CardNoteTone, ProgressState, StatusBadgeTone, ThumbKind } from './vocab';

  export interface CardNote {
    text: string;
    tone: CardNoteTone;
    icon?: IconName;
    /** 숨은 꼬리말(누르면 무엇이 되는지) */
    hint?: string;
    onclick?: () => void;
  }

  export interface VideoCardProps {
    /** 제목 글의 id는 `{id}-title`이다: 덧붙인 단추가 `aria-labelledby`로 제목을 이름에 넣는다 */
    id?: string;
    title: string;
    meta: string;
    thumb: { src: string | null; fallback?: string | null; kind: ThumbKind; duration?: string; /** 길이를 읽는 말(3시간 7분) */ spoken?: string };
    badge?: { tone: StatusBadgeTone; icon: IconName; label: string; /** 숨은 앞말(StatusBadge) */ lead?: string };
    /** 준 순서대로 보인다. `onclick`이 있으면 단추 */
    notes?: CardNote[];
    /** 카드 전체의 동작. 없으면 단추·올림 면·흰 단추가 모두 없다 */
    action?: { label: string; icon: IconName; onclick: () => void };
    /** 올렸을 때 왼쪽에 더해지는 흰 단추. 주 동작과 같은 일이면 넘기지 않는다 */
    folder?: { label: string; /** 접근 이름(제목을 넣은 말). 없으면 `label` */ name?: string; onclick: () => void };
    /** 그림 아래 끝의 막대. 값은 배지 글이 말하므로 읽지 않는다. 값을 모르면 null */
    progress?: { value: number | null; state: ProgressState };
    /** 잠깐 두르는 테두리(찾아온 카드) */
    highlighted?: boolean;
    /** 둘러보기가 짚을 자리(`data-guide`) */
    guide?: string;
    /** `data-status` */
    status?: string;
  }
</script>

<script lang="ts">
  // 영상 카드(docs/design/system/components.md §2.48): 그림 + 제목 + 한 줄 + 알림 줄들.
  // 누르는 자리는 제목 단추 하나이고 그 영역을 카드 전체로 넓힌다: 단추 안에 단추를 두지 않으면서 카드 어디를 눌러도 된다.
  // 폴더 단추·알림 줄·덧붙인 단추는 제목 뒤에 그려져 그 위에 놓인다.
  import type { Snippet } from 'svelte';
  import { CARD_TIP_MS } from '../../timing';
  import { clipTitle, setClippedTitle } from './clipTitle';
  import { isImeKey } from './focus';
  import Icon from './Icon.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import Thumb from './Thumb.svelte';

  let { id, title, meta, thumb, badge, notes = [], action, folder, progress, highlighted = false, guide, status, children }: VideoCardProps & { children?: Snippet } = $props();

  const uid = $props.id();
  const titleId = $derived(`${id ?? uid}-title`);
  let titleText: HTMLElement | null = $state(null);
  /** 제목 단추의 설명: 배지 · 한 줄 · 길이 */
  const describedby = $derived([badge && `${uid}-badge`, `${uid}-meta`, thumb.spoken && `${uid}-length`].filter(Boolean).join(' '));

  /** 포인터가 위에 있거나 안에 초점이 있다: 흰 단추를 보인다(:hover로 나타나게 하지 않는다: 초점에서도 같은 모양이어야 한다) */
  let hovered = $state(false);
  let focused = $state(false);
  const over = $derived(!!action && (hovered || focused));

  let tip = $state<'action' | 'folder' | null>(null);
  let wait: ReturnType<typeof setTimeout> | undefined;
  const tipText = $derived(tip === 'action' ? action?.label : tip === 'folder' ? folder?.label : undefined);

  function showTip(which: 'action' | 'folder') {
    clearTimeout(wait);
    wait = setTimeout(() => (tip = which), CARD_TIP_MS);
  }
  function hideTip() {
    clearTimeout(wait);
    tip = null;
  }
  function onfocusin(e: FocusEvent) {
    focused = true;
    const el = e.target as HTMLElement;
    if (!el.matches(':focus-visible')) return;
    clearTimeout(wait);
    tip = el.closest('[data-card-folder]') ? 'folder' : el.closest('[data-card-title]') ? 'action' : null;
  }
  function onfocusout(e: FocusEvent) {
    if (e.currentTarget instanceof HTMLElement && e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    focused = false;
    hideTip();
  }
  $effect(() => {
    if (tip === null) return;
    // Esc는 말풍선부터 한 층씩 닫는다. 위에 뜬 메뉴·창 안의 Esc는 그쪽 것이다
    const onEsc = (e: KeyboardEvent) => {
      if (isImeKey(e) || e.key !== 'Escape') return;
      hideTip();
      if (e.target instanceof Element && e.target.closest('[role="menu"], [aria-modal="true"]')) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onEsc, true);
    window.addEventListener('scroll', hideTip, true);
    return () => {
      window.removeEventListener('keydown', onEsc, true);
      window.removeEventListener('scroll', hideTip, true);
    };
  });
  $effect(() => () => clearTimeout(wait));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<article
  {id}
  class="card"
  tabindex="-1"
  data-focus-container
  data-guide={guide}
  data-status={status}
  data-action={action ? '' : undefined}
  data-over={over ? '' : undefined}
  data-highlighted={highlighted ? '' : undefined}
  onpointerenter={() => (hovered = true)}
  onpointerleave={() => {
    hovered = false;
    hideTip();
  }}
  onpointerdown={hideTip}
  {onfocusin}
  {onfocusout}
>
  <Thumb src={thumb.src} fallback={thumb.fallback} kind={thumb.kind} duration={thumb.duration}>
    {#if badge}<StatusBadge id="{uid}-badge" {...badge} />{/if}
    {#if progress}
      <span class="bar" data-state={progress.state} aria-hidden="true"><span class="fill" style:--p={progress.value == null ? 0 : Math.min(100, Math.max(0, progress.value)) / 100}></span></span>
    {/if}
  </Thumb>
  <h3 class="title">
    {#if action}
      <button
        type="button"
        class="title-button"
        data-card-title
        aria-describedby={describedby}
        onclick={action.onclick}
        onpointerenter={(e) => titleText && setClippedTitle(e.currentTarget, titleText, title)}
        ><span class="clamp-2" bind:this={titleText}><span id={titleId}>{title}</span><span class="sr-only">, {action.label}</span></span></button
      >
    {:else}
      <span class="clamp-2" id={titleId} {@attach clipTitle}>{title}</span>
    {/if}
  </h3>
  {#if action}
    <div class="tools">
      {#if folder}
        <button type="button" class="tool" data-card-folder aria-label={folder.name ?? folder.label} onclick={folder.onclick} onpointerenter={() => showTip('folder')} onpointerleave={hideTip}>
          <Icon name="folder" size="sm" />
        </button>
      {/if}
      <!-- 보이는 표시일 뿐이다: 이름과 초점은 제목 단추가 갖는다 -->
      <span class="tool" aria-hidden="true" onclick={action.onclick} onpointerenter={() => showTip('action')} onpointerleave={hideTip}><Icon name={action.icon} size="sm" /></span>
    </div>
    {#if tipText}<span class="tip" data-tip aria-hidden="true">{tipText}</span>{/if}
  {/if}
  {#each notes as note, i (i)}
    <div class="note">
      {#if note.onclick}
        <button type="button" class="note-line note-button" data-tone={note.tone} onclick={note.onclick}>
          {#if note.icon}<Icon name={note.icon} size="sm" />{/if}
          <span>{note.text}{#if note.hint}<span class="sr-only">, {note.hint}</span>{/if}</span>
          <span class="note-go"><Icon name="chevron-right" size="sm" /></span>
        </button>
      {:else}
        <p class="note-line" data-tone={note.tone}>
          {#if note.icon}<Icon name={note.icon} size="sm" />{/if}
          <span>{note.text}{#if note.hint}<span class="sr-only">, {note.hint}</span>{/if}</span>
        </p>
      {/if}
    </div>
  {/each}
  <p class="meta num" id="{uid}-meta">{meta}</p>
  {#if thumb.spoken}<span id="{uid}-length" hidden>{thumb.spoken}</span>{/if}
  {#if children}<div class="extra">{@render children()}</div>{/if}
</article>

<style>
  /* 같은 줄의 카드는 높이가 같고 한 줄(종류 · 날짜)은 맨 아래에서 가지런하다.
     올림 면이 그림 밖으로 6 나오게 안여백을 두고 같은 양을 바깥 여백으로 뺀다: 그림과 글의 자리는 격자 칸 그대로다 */
  .card {
    position: relative;
    display: flex;
    min-width: 0;
    height: calc(100% + 2 * var(--space-6));
    flex-direction: column;
    gap: var(--space-4);
    margin: calc(0px - var(--space-6));
    padding: var(--space-6);
    border-radius: var(--radius-overlay);
  }
  .card[data-action]:hover {
    background: color-mix(in srgb, var(--fg) 5%, var(--bg));
  }
  .card[data-action]:has(.title-button:active) {
    background: color-mix(in srgb, var(--fg) 11%, var(--bg));
  }
  .card[data-highlighted] {
    outline: 2px solid var(--accent-ink);
  }
  .title {
    margin-block-start: var(--space-4);
    font-size: var(--text-title);
    line-height: var(--leading-title);
    font-weight: var(--weight-strong);
  }
  /* 한 줄 제목도 단추 상자는 --hit-min 이상이다. 더한 만큼 바깥 여백으로 빼서 글자 자리는 그대로다 */
  .title-button {
    display: block;
    width: 100%;
    margin-block: calc(0px - max(0px, (var(--hit-min) - var(--leading-title)) / 2));
    padding: max(0px, (var(--hit-min) - var(--leading-title)) / 2) 0;
    border: 0;
    background: transparent;
    font-weight: var(--weight-strong);
    text-align: start;
  }
  .title-button::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: var(--radius-overlay);
  }
  /* 고리는 카드 전체에 두른다 */
  .title-button:focus-visible {
    outline-color: transparent;
  }
  .title-button:focus-visible::after {
    outline: 2px solid var(--focus);
  }
  .meta {
    margin-block-start: auto;
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .note,
  .extra {
    position: relative;
    display: flex;
  }
  .extra {
    margin-block-start: var(--space-4);
  }
  .note-line {
    display: flex;
    align-items: center;
    gap: var(--space-6);
    color: var(--fg);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  /* 누를 자리는 28이고 줄 사이는 24다: 카드가 필요 이상 길어지지 않게. 글만 있는 줄은 제 높이다 */
  .note-button {
    min-height: var(--control-h);
    margin-block: calc(0px - var(--space-4));
    margin-inline-start: calc(0px - var(--space-8));
    padding: 0 var(--space-8);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    text-align: start;
  }
  /* 화살표 상자의 빈자리만큼 글에 붙인다 */
  .note-go {
    display: flex;
    margin-inline-start: calc(0px - var(--space-6));
  }
  .note-button:hover {
    background: var(--surface-2);
  }
  .note-button:active {
    background: var(--surface-pressed);
  }
  .note-line[data-tone='plain'] {
    color: var(--fg-muted);
  }
  .note-line[data-tone='warning'] {
    color: var(--warning-ink);
    font-weight: var(--weight-strong);
  }
  .note-button[data-tone='warning']:hover {
    background: var(--warning-soft);
  }
  .bar {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    height: var(--space-4);
    background: var(--stage);
  }
  .fill {
    display: block;
    width: 100%;
    height: 100%;
    background: var(--accent);
    transform: scaleX(var(--p, 0));
    transform-origin: left;
    transition: transform var(--progress-tween) linear;
  }
  .bar[data-state='paused'] > .fill {
    background: var(--border-strong);
  }
  .bar[data-state='failed'] > .fill {
    background: var(--danger);
  }
  .tools {
    position: absolute;
    inset-block-start: var(--space-12);
    inset-inline-end: var(--space-12);
    display: flex;
    gap: var(--space-4);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-out);
  }
  .card[data-over] > .tools {
    opacity: 1;
  }
  .tool {
    display: grid;
    place-items: center;
    width: var(--control-h);
    height: var(--control-h);
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--on-stage);
    color: var(--stage);
  }
  .tool:hover {
    background: color-mix(in srgb, var(--on-stage) 90%, var(--stage));
  }
  .tip {
    position: absolute;
    inset-block-start: calc(var(--space-12) + var(--control-h) + var(--space-4));
    inset-inline-end: var(--space-12);
    padding: var(--space-2) var(--space-6);
    border-radius: var(--radius-badge);
    background: var(--fg);
    color: var(--bg);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    white-space: nowrap;
    pointer-events: none;
  }
  @media (forced-colors: active) {
    .card[data-action]:hover {
      outline: 1px solid Highlight;
    }
    .card[data-highlighted] {
      outline: 2px solid Highlight;
    }
    .title-button:focus-visible::after {
      outline-color: Highlight;
    }
    .tool,
    .tip {
      border: 1px solid CanvasText;
    }
    .bar > .fill {
      background: Highlight;
    }
  }
</style>
