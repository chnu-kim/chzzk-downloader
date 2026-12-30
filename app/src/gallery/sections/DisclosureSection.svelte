<svelte:options runes />

<script lang="ts">
  // 펼침 매트릭스: section · inline · group · row × (닫힘·열림). row는 설정 그룹 상자 안 행이라 그룹 면 안에 그린다(UI 개편 DC-74)(docs/design/system/components.md §2.8)
  import Disclosure from '../../lib/components/ui/Disclosure.svelte';
  import Surface from '../../lib/components/ui/Surface.svelte';
  import { DISCLOSURE_VARIANT } from '../../lib/components/ui/vocab';
  import { DISCLOSURE, STATE_LABEL, SURFACE, TITLE } from '../fixtures';
  import Row from '../Row.svelte';
  import Section from '../Section.svelte';
</script>

<Section name="disclosure" heading={TITLE.disclosure}>
  {#each DISCLOSURE_VARIANT as variant (variant)}
    {const title = $derived(variant === 'section' ? DISCLOSURE.sectionTitle : variant === 'inline' ? DISCLOSURE.inlineTitle : variant === 'row' ? DISCLOSURE.rowTitle : DISCLOSURE.groupTitle)}
    <Row label={variant} vocab="DISCLOSURE_VARIANT:{variant}" stack>
      {#if variant === 'row'}
        <Row label={STATE_LABEL.rest} stack>
          <Surface aria-label={SURFACE.groupLabel}>
            <Disclosure {variant} {title} description={DISCLOSURE.rowDescription}>{DISCLOSURE.body}</Disclosure>
          </Surface>
        </Row>
        <Row label={STATE_LABEL.open} stack>
          <Surface aria-label={SURFACE.groupLabel}>
            <Disclosure {variant} {title} description={DISCLOSURE.rowDescription} open>{DISCLOSURE.body}</Disclosure>
          </Surface>
        </Row>
      {:else}
        <Row label={STATE_LABEL.rest} stack>
          <Disclosure {variant} {title} heading="h3">{DISCLOSURE.body}</Disclosure>
        </Row>
        <Row label={STATE_LABEL.open} stack>
          <Disclosure {variant} {title} heading="h3" open>{DISCLOSURE.body}</Disclosure>
        </Row>
      {/if}
    </Row>
  {/each}
</Section>
