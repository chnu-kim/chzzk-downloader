<svelte:options runes />

<script lang="ts">
  // 탭·거르기 칩·떠오르는 면·찾기 칸·두 줄 칸·줄 단추(docs/design/system/components.md §2.37~§2.39, §2.43~§2.45)
  import Chips from '../../lib/components/ui/Chips.svelte';
  import RowButton from '../../lib/components/ui/RowButton.svelte';
  import SearchField from '../../lib/components/ui/SearchField.svelte';
  import Segmented from '../../lib/components/ui/Segmented.svelte';
  import Tabs from '../../lib/components/ui/Tabs.svelte';
  import TextArea from '../../lib/components/ui/TextArea.svelte';
  import { CHOICES, ERROR_TEXT, STATE_LABEL, TEXT, TITLE } from '../fixtures';
  import Note from '../Note.svelte';
  import Row from '../Row.svelte';
  import Section from '../Section.svelte';

  const uid = $props.id();
  let tab = $state('live');
  let chip = $state('all');
  let part = $state('range');
  let query = $state('');
  let name = $state<string>(TEXT.long);
  const noop = () => {};
</script>

<Section name="choices" heading={TITLE.choices}>
  <Row label={CHOICES.tabs} stack>
    <div data-vocab="TABS_VARIANT:line"><Tabs label={CHOICES.tabs} tabs={CHOICES.tabList} value={tab} onchange={(id) => (tab = id)} controls="{uid}-panel" /></div>
    <div id="{uid}-panel" role="tabpanel" aria-labelledby="{uid}-panel-tab-{tab}" class="g-note">{CHOICES.panel}</div>
  </Row>
  <Row label={CHOICES.tabsSide} stack>
    <div data-vocab="TABS_VARIANT:side"><Tabs variant="side" label={CHOICES.tabsSide} tabs={CHOICES.tabList} value={tab} onchange={(id) => (tab = id)} controls="{uid}-side" /></div>
    <div id="{uid}-side" role="tabpanel" aria-labelledby="{uid}-side-tab-{tab}" class="g-note">{CHOICES.panel}</div>
  </Row>
  <Row label={CHOICES.chips} stack>
    <Chips label={CHOICES.chips} options={CHOICES.chipList} value={chip} onchange={(id) => (chip = id)} />
    <Chips label={CHOICES.chipsPlain} options={CHOICES.chipListPlain} value="none" />
    <Chips label={CHOICES.chipsOff} options={CHOICES.chipListOff} value="all" />
  </Row>
  <Row label={CHOICES.segmented} stack>
    <Segmented label={CHOICES.segmented} options={CHOICES.segments} value={part} onchange={(id) => (part = id)} />
    <Segmented label={CHOICES.segmentedOff} options={CHOICES.segmentsOff} value="all" />
  </Row>
  <Row label={CHOICES.search}>
    <SearchField label={CHOICES.search} value={query} onchange={(v) => (query = v)} />
    <SearchField label={CHOICES.searchFilled} value={TEXT.short} />
  </Row>
  <Row label={CHOICES.area} stack>
    <TextArea label={CHOICES.area} value={name} onchange={(v) => (name = v)} />
    <Note id="{uid}-err">{ERROR_TEXT}</Note>
    <TextArea label={STATE_LABEL.invalid} value={TEXT.unbroken} invalid aria-describedby="{uid}-err" />
    <TextArea label={STATE_LABEL.disabled} value={TEXT.short} disabled />
  </Row>
  <Row label={CHOICES.rowButton} stack>
    <RowButton label={CHOICES.folder} icon="folder" onclick={noop}>{CHOICES.path}</RowButton>
    <RowButton label={CHOICES.fileName} icon="pencil" onclick={noop}>{TEXT.long}</RowButton>
    <RowButton label={STATE_LABEL.disabled} icon="folder" disabled>{CHOICES.path}</RowButton>
  </Row>
</Section>

<style>
  .g-note {
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }
</style>
