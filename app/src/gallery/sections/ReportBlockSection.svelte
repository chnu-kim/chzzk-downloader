<svelte:options runes />

<script lang="ts">
  // 고정폭 보고 블록(docs/design/system/components.md §2.35): 짧은 글 · 앞 공백 줄 · 블록 폭보다 긴 줄(블록 안에서 감김)
  // · inline 펼침 안(설정 › 정보의 쓰임: caption → 블록). 변형·상태가 없는 읽기 전용 부품이라 어휘 행이 없다
  import Disclosure from '../../lib/components/ui/Disclosure.svelte';
  import ReportBlock from '../../lib/components/ui/ReportBlock.svelte';
  import { REPORT_BLOCK, STATE_LABEL, TITLE } from '../fixtures';
  import Row from '../Row.svelte';
  import Section from '../Section.svelte';
</script>

<Section name="report-block" heading={TITLE.reportBlock}>
  <Row label={STATE_LABEL.rest} stack>
    <ReportBlock text={REPORT_BLOCK.short} />
  </Row>
  <Row label={STATE_LABEL.longLine} stack>
    <ReportBlock text={REPORT_BLOCK.long} />
  </Row>
  <Row label={STATE_LABEL.inDisclosure} stack>
    <Disclosure variant="inline" title={REPORT_BLOCK.title} open>
      <p class="g-caption">{REPORT_BLOCK.caption}</p>
      <ReportBlock text={REPORT_BLOCK.short} />
    </Disclosure>
  </Row>
</Section>

<style>
  .g-caption {
    margin: 0 0 var(--gap-label);
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>
