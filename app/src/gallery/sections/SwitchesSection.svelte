<script lang="ts">
  // 스위치 매트릭스: 켜짐·꺼짐 × (기본·꺼짐 상태), 설명 연결(docs/design/system/components.md §2.6).
  // 확인란(§2.36, ADR-0501) 켜짐·꺼짐 견본도 여기에 둔다(켜고 끄는 컨트롤 묶음)
  import Checkbox from '../../lib/components/ui/Checkbox.svelte';
  import Switch from '../../lib/components/ui/Switch.svelte';
  import { FIELD, STATE_LABEL, TITLE, pair } from '../fixtures';
  import Note from '../Note.svelte';
  import Row from '../Row.svelte';
  import Section from '../Section.svelte';

  const uid = $props.id();
  const helpId = `${uid}-help`;

  let on = $state(true);
  let off = $state(false);
  let disabledOn = $state(true);
  let disabledOff = $state(false);
  let described = $state(false);
  let checkOn = $state(true);
  let checkOff = $state(false);
  let checkMixed = $state(false);
  let checkBare = $state(true);
</script>

<Section name="switches" heading={TITLE.switches}>
  <Note id={helpId}>{FIELD.switchLabel}</Note>
  <Row>
    <Row label={STATE_LABEL.on}><Switch label={FIELD.switchLabel} bind:value={on} /></Row>
    <Row label={STATE_LABEL.off}><Switch label={FIELD.switchLabel} bind:value={off} /></Row>
    <Row label={pair(STATE_LABEL.disabled, STATE_LABEL.on)}><Switch label={FIELD.switchLabel} bind:value={disabledOn} disabled /></Row>
    <Row label={pair(STATE_LABEL.disabled, STATE_LABEL.off)}><Switch label={FIELD.switchLabel} bind:value={disabledOff} disabled /></Row>
    <Row label="describedby"><Switch label={FIELD.switchLabel} bind:value={described} aria-describedby={helpId} /></Row>
  </Row>
  <Row vocab="CHECKBOX_VARIANT:line">
    <Row label={STATE_LABEL.on}><Checkbox label={FIELD.switchLabel} bind:value={checkOn} /></Row>
    <Row label={STATE_LABEL.off}><Checkbox label={FIELD.switchLabel} bind:value={checkOff} /></Row>
    <Row label="mixed"><Checkbox label={FIELD.switchLabel} bind:value={checkMixed} state={checkMixed ? undefined : 'mixed'} /></Row>
  </Row>
  <Row vocab="CHECKBOX_VARIANT:bare"><Checkbox label={FIELD.switchLabel} bind:value={checkBare} variant="bare" /></Row>
</Section>
