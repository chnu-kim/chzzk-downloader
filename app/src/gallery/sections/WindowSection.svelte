<svelte:options runes />

<script lang="ts">
  // 큰 창과 말풍선(docs/design/system/components.md §2.46·§2.47). 눌러야 열린다
  import Button from '../../lib/components/ui/Button.svelte';
  import Callout from '../../lib/components/ui/Callout.svelte';
  import ModalWindow from '../../lib/components/ui/ModalWindow.svelte';
  import { CALLOUT_ENTRY, CALLOUT_PLACEMENT, MODAL_WINDOW_SIZE, type CalloutEntry, type CalloutPlacement, type ModalWindowSize } from '../../lib/components/ui/vocab';
  import { TITLE, WINDOW } from '../fixtures';
  import Row from '../Row.svelte';
  import Section from '../Section.svelte';

  const uid = $props.id();
  let size = $state<ModalWindowSize | null>(null);
  let callout = $state<{ anchor: HTMLElement; placement: CalloutPlacement; entry: CalloutEntry } | null>(null);
  const close = () => (size = null);
  const shut = () => (callout = null);
</script>

<Section name="windows" heading={TITLE.windows}>
  {#each MODAL_WINDOW_SIZE as value (value)}
    <Row label={value} vocab="MODAL_WINDOW_SIZE:{value}"><Button data-window-trigger={value} onclick={() => (size = value)}>{WINDOW.open}</Button></Row>
  {/each}
  {#each CALLOUT_PLACEMENT as placement (placement)}
    <Row label={placement} vocab="CALLOUT_PLACEMENT:{placement}">
      <span class="g-end"><Button data-callout-trigger={placement} onclick={(e) => (callout = { anchor: e.currentTarget as HTMLElement, placement, entry: 'focus' })}>{WINDOW.callout}</Button></span>
    </Row>
  {/each}
  {#each CALLOUT_ENTRY as entry (entry)}
    <Row label={entry} vocab="CALLOUT_ENTRY:{entry}">
      <Button onclick={(e) => (callout = { anchor: e.currentTarget as HTMLElement, placement: 'below', entry })}>{WINDOW.callout}</Button>
    </Row>
  {/each}
</Section>

{#if size}
  <ModalWindow {size} labelledby="{uid}-title" onclose={close}>
    {#snippet media()}{#if size === 'card'}<div class="g-media"></div>{/if}{/snippet}
    <div class="g-body">
      <h2 id="{uid}-title">{WINDOW.title}</h2>
      <p>{WINDOW.body}</p>
    </div>
    {#snippet footer()}<div class="g-body g-end"><Button onclick={close}>{WINDOW.close}</Button></div>{/snippet}
  </ModalWindow>
{/if}
{#if callout}
  <Callout
    anchor={callout.anchor}
    ring={callout.anchor}
    ringgap={-2}
    placement={callout.placement}
    entry={callout.entry}
    role={callout.entry === 'announce' ? 'group' : 'dialog'}
    title={WINDOW.calloutTitle}
    body={WINDOW.calloutBody}
    progress={{ label: WINDOW.progress, total: 4, now: 2 }}
    close={{ label: WINDOW.quit }}
    actions={[{ id: 'next', label: WINDOW.next, emphasis: 'strong', onclick: shut }]}
    onclose={shut}
  />
{/if}

<style>
  .g-end {
    margin-inline-start: auto;
    text-align: end;
  }
  .g-media {
    aspect-ratio: 16 / 9;
    background: var(--bg);
  }
  .g-body {
    padding: var(--space-20);
  }
  h2 {
    font-size: var(--text-display);
    line-height: var(--leading-display);
    font-weight: var(--weight-strong);
  }
</style>
