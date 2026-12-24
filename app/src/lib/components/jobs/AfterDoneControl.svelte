<script lang="ts">
  // 모두 받은 뒤 동작 고르기(f6 DC-F6.1·F6.4, UI 개편 F6-M4): 목록 제목 줄 끝의 라벨 + 네이티브 Select(patterns.md §6.3, ADR-0401).
  // 못 하는 항목은 숨기지 않고 `<option disabled>`이고, 그런 항목이 하나라도 있으면 이유 한 줄(C-f6-6)이 Select의 설명이다(§6.4).
  // 제목 줄 아래 두 줄(`AfterDoneLines`)과 짝이다: 이유 줄의 id를 같은 `uid`로 만든다
  import { afterDoneOptions } from '../../afterDone';
  import type { AfterActionDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { afterDoneReasonText } from '../../platform';
  import { reasonInView } from '../../reveal';
  import { afterDone } from '../../stores/afterDone.svelte';
  import Select from '../ui/Select.svelte';

  let { dto, uid }: { dto: AfterActionDto; uid: string } = $props();

  const options = $derived(afterDoneOptions(dto).map((o) => ({ value: o.value, label: t(o.label), disabled: o.disabled })));
  const reason = $derived(afterDoneReasonText(dto.sleep, dto.shutDown));
</script>

<span class="after-done">
  <span id="{uid}-after-label" class="after-done-label">{t('afterDone.label')}</span>
  <!-- 이유 줄은 칸 바로 아래(JobList)라 낮은 창에서 창 밖으로 나갈 수 있다: 쉬는 자리·포커스 때 이유까지 보이게 스크롤 자리를 잡는다 -->
  <span class="after-done-field" use:reasonInView>
    <Select
      labelledby="{uid}-after-label"
      value={dto.choice}
      {options}
      aria-describedby={reason ? `${uid}-after-reason` : undefined}
      onchange={(v) => void afterDone.choose(v)}
    />
  </span>
</span>

<style>
  /* 좁은 창에서는 먼저 라벨 글이 칸 앞에서 감긴다(라벨 자리 8em까지): 칸을 라벨 아래로 내리면 바로 아래 이유 줄이 낮은 창(320×231)에서
     화면 밖으로 밀려 막힌 항목과 이유를 함께 볼 수 없었다(하네스 sticky/reason-hidden). 그래도 모자라면(아주 크게 320) 칸이 줄을 내려간다:
     칸은 줄지 않아 고른 값이 잘리지 않는다(F6-M4).
     라벨·칸 모두 끝(오른쪽)에 붙인다: 아래 이유·상태 줄이 끝 맞춤이라, 칸이 줄을 내려가도 라벨 글·칸·이유 줄이 같은 끝선에 선다
     (F6-M4 화면 리뷰: 아주 크게 320에서 칸만 왼쪽에 붙어 바로 아래 이유 줄과 다른 열이었다) */
  .after-done {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--gap-label);
    row-gap: var(--space-4);
    justify-content: flex-end;
    min-width: 0;
    /* 앞의 [완료 항목 지우기] 끝자리 보정만큼 되돌린다. 제목 줄(.list-head)이 같은 만큼 시작 쪽으로 넓어 감긴 줄 폭은 줄지 않는다(구현 중 변경 602 ①) */
    margin-inline-start: var(--space-6);
  }
  @media (forced-colors: active) {
    .after-done {
      margin-inline-start: 0;
    }
  }
  .after-done-label {
    flex: 1 1 8em;
    min-width: 0;
    font-size: var(--text-body);
    line-height: var(--leading-body);
    color: var(--fg);
    text-align: end;
  }
  .after-done-field {
    flex: none;
    max-width: 100%;
  }
</style>
