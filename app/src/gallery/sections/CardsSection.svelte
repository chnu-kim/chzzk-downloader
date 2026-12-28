<svelte:options runes />

<script lang="ts">
  // 영상 카드와 조각(docs/design/system/components.md §2.40~§2.42, §2.48)
  import Avatar from '../../lib/components/ui/Avatar.svelte';
  import Button from '../../lib/components/ui/Button.svelte';
  import Thumb from '../../lib/components/ui/Thumb.svelte';
  import VideoCard from '../../lib/components/ui/VideoCard.svelte';
  import { CARD_NOTE_TONE, STATUS_BADGE_TONE, THUMB_KIND } from '../../lib/components/ui/vocab';
  import { CARDS, TITLE, thumbArt } from '../fixtures';
  import Row from '../Row.svelte';
  import Section from '../Section.svelte';

  const noop = () => {};
  const action = { label: CARDS.download, icon: 'download' as const, onclick: noop };
  const folder = { label: CARDS.folder, onclick: noop };
  const art = (i: number) => ({ src: thumbArt(i), kind: 'image' as const, duration: CARDS.duration });
</script>

<Section name="cards" heading={TITLE.cards}>
  <Row label={CARDS.kinds}>
    {#each THUMB_KIND as kind (kind)}
      <Row label={kind} vocab="THUMB_KIND:{kind}"><div class="g-thumb"><Thumb src={null} {kind} duration={CARDS.duration} /></div></Row>
    {/each}
  </Row>
  <div class="card-grid">
    <VideoCard title={CARDS.titles[0]} meta={CARDS.meta} thumb={art(0)} {action} />
    {#each STATUS_BADGE_TONE as tone, i (tone)}
      <div data-vocab="STATUS_BADGE_TONE:{tone}">
        <VideoCard
          title={CARDS.titles[(i + 1) % CARDS.titles.length]}
          meta={CARDS.meta}
          thumb={art(i + 1)}
          badge={{ tone, ...CARDS.badges[tone] }}
          progress={tone === 'active' ? { value: 37, state: 'active' } : tone === 'problem' ? { value: 62, state: 'paused' } : undefined}
          {action}
          folder={tone === 'part' ? folder : undefined}
        />
      </div>
    {/each}
    <VideoCard title={CARDS.titles[1]} meta={CARDS.meta} thumb={art(5)} highlighted {action} />
    {#each CARD_NOTE_TONE as tone (tone)}
      <div data-vocab="CARD_NOTE_TONE:{tone}">
        <VideoCard
          title={CARDS.titles[2]}
          meta={CARDS.meta}
          thumb={{ src: null, kind: 'video' }}
          {action}
          notes={[
            { text: CARDS.notes[tone], tone, icon: tone === 'warning' ? 'triangle-alert' : undefined, hint: CARDS.hint, onclick: noop },
            { text: CARDS.notes[tone], tone },
          ]}
        />
      </div>
    {/each}
    <VideoCard title={CARDS.titles[3]} meta={CARDS.meta} thumb={{ src: null, kind: 'video' }} badge={{ tone: 'active', icon: 'video', label: CARDS.recording }}>
      <Button size="sm">{CARDS.finish}</Button>
    </VideoCard>
  </div>
  <Row label={CARDS.avatars}>
    {#each CARDS.channels as c (c.seed)}
      <Avatar name={c.name} seed={c.seed} size={24} />
      <Avatar name={c.name} seed={c.seed} size={44} />
    {/each}
    <Avatar name={CARDS.channels[0].name} seed={CARDS.channels[0].seed} src={thumbArt(3)} size={24} />
    <Avatar name={CARDS.channels[0].name} seed={CARDS.channels[0].seed} src={thumbArt(3)} size={44} />
  </Row>
</Section>

<style>
  .g-thumb {
    width: calc(2 * var(--space-96));
  }
</style>
