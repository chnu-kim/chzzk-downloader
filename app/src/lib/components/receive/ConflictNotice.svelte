<script lang="ts">
  // 카드 안 충돌 안내(system/patterns.md §6.5). 완성 파일 / 같은 작업의 .part / 다른 .part / 받다 만 녹화 / 목록 중복은 서로 독립이다.
  // 모두 Notice 하나씩이고 선택은 RadioGroup이다. 목록 중복은 [받기]를 막으므로 id(BLOCK_REASON_ID)로 사유를 잇는다.
  // 빈 번호 이름이 없으면 그 문장을 BLOCK_REASON_ID.noFreeName으로 잇는다.
  // 톤(DC-16·DC-17): 막힘(목록 중복·빈 번호 이름 없음)과 받으면 지우는 조건(조건이 다른 .part·같은 이름 파일)은 warning,
  // 잃는 것도 막히는 것도 없는 안내(같은 작업의 .part 이어받기)는 info다.
  // 선택(DC-17)은 알림 안 라디오이고 기본은 늘 아무것도 지우지 않는 쪽이다: 같은 이름 파일 = 번호를 붙여 받기, 같은 작업의 .part = 이어받기.
  // 조건이 다른 .part = 번호를 붙여 받기(원 .part는 그대로, 다음에 같은 이름을 열면 다시 이 안내가 보인다).
  // 지우는 쪽(덮어쓰기·조건이 다른 .part의 처음부터)을 고르면 그 결과 문장(D7 대화상자 본문과 같은 키)을 라디오 details 자리에 둔다.
  // 조건이 다른 .part의 선택 문장은 문구표 부록 D(D-1~D-4)의 재사용 키다(구현 중 변경 158)
  // 같은 이름 파일 알림에는 기존 파일을 열어 보는 동작 하나(UI 개편 DC-70 70.1): 덮어쓸지 판단할 파일을 확인한다.
  // 셸은 check_output이 "있다"고 돌려준 경로만 연다(open_existing_output)
  import * as api from '../../api';
  import type { AppError, OutputCheck } from '../../bindings';
  import { errorCopy } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { formatFileSize, sizeBaseOf } from '../../format/bytes';
  import { BLOCK_REASON_ID, notices, type CardChoices, type ExistingChoice } from '../../receive';
  import { platform } from '../../stores/platform.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import Notice from '../ui/Notice.svelte';
  import RadioGroup from '../ui/RadioGroup.svelte';

  interface Props {
    check: OutputCheck;
    choices: CardChoices;
    onshowinlist: () => void;
  }

  let { check, choices = $bindable(), onshowinlist }: Props = $props();
  const n = $derived(notices(check, choices));

  const existingOptions: { id: string; value: ExistingChoice; label: string }[] = [
    { id: 'number', value: 'number', label: t('conflict.number') },
    { id: 'overwrite', value: 'overwrite', label: t('conflict.overwrite') },
  ];
  /** 같은 이름 파일 + 번호 붙이기인데 빈 번호 이름이 없다. 사유 문장은 라이브 영역 밖(details 줄)에 둔다:
   *  라디오를 바꿀 때 알림 전체(제목·라디오)가 다시 낭독되지 않게 한다 */
  const noFree = $derived(check.freeFileName == null && choices.existing === 'number');

  async function openExisting() {
    try {
      await api.openExistingOutput(check.path);
    } catch (e) {
      toasts.push(errorCopy(e as AppError, { place: 'other' }).title, 'danger');
    }
  }

  /** 같은 작업의 .part: 이어받기(기본) / 처음부터 다시 받기 */
  type PartialChoice = 'resume' | 'fresh';
  const partialOptions: { id: string; value: PartialChoice; label: string }[] = [
    { id: 'resume', value: 'resume', label: t('action.resume') },
    { id: 'fresh', value: 'fresh', label: t('action.restartFresh') },
  ];

  /** 조건이 다른 .part: 번호 붙이기(기본, 지우지 않음) / 처음부터 다시 받기(그 .part를 지운다) */
  type PartialOtherChoice = 'number' | 'fresh';
  const partialOtherOptions: { id: string; value: PartialOtherChoice; label: string }[] = [
    { id: 'number', value: 'number', label: t('conflict.number') },
    { id: 'fresh', value: 'fresh', label: t('action.restartFresh') },
  ];
  /** 조건이 다른 .part + 번호 붙이기인데 빈 번호 이름이 없다(같은 이름 파일 쪽과 같은 사유 문장) */
  const otherNoFree = $derived(n.partialOtherChoice && check.freeFileName == null && !choices.partialOtherFresh);
</script>

{#snippet overwriteDetails()}
  <p class="line">{t('dialog.overwrite.body')}</p>
{/snippet}

{#snippet noFreeDetails()}
  <p id={BLOCK_REASON_ID.noFreeName} class="line">{t('conflict.noFreeName.body')}</p>
{/snippet}

{#if n.duplicate}
  <Notice
    variant="inline"
    tone="warning"
    actions={[{ id: 'show', label: t('common.showInList'), onclick: onshowinlist }]}
  >
    <p id={BLOCK_REASON_ID.duplicate} class="line">{t('conflict.inQueue')}</p>
  </Notice>
{/if}

{#if n.exists}
  <Notice
    variant="inline"
    tone="warning"
    actions={[{ id: 'open', label: t('action.openFile'), onclick: () => void openExisting() }]}
    details={noFree ? noFreeDetails : choices.existing === 'overwrite' ? overwriteDetails : undefined}
  >
    <p id="exists-title" class="line">{t('conflict.exists')}</p>
    <div class="choices"><RadioGroup name="existing" labelledby="exists-title" options={existingOptions} bind:value={choices.existing} /></div>
  </Notice>
{/if}

{#if n.partialSame != null}
  <Notice variant="inline" tone="info">
    <p id="partial-title" class="line title">{t('conflict.partial.title')}</p>
    <p class="line">{choices.partialFresh ? t('conflict.partial.freshChosen') : t('conflict.partial.body', { size: formatFileSize(n.partialSame, sizeBaseOf(platform.os)) })}</p>
    <div class="choices"><RadioGroup
      name="partial"
      labelledby="partial-title"
      options={partialOptions}
      value={choices.partialFresh ? 'fresh' : 'resume'}
      onchange={(v) => (choices.partialFresh = v === 'fresh')}
    /></div>
  </Notice>
{/if}

{#if n.partialOther}
  {#if n.partialOtherChoice}
    <!-- DC-17: 조건이 다른 .part = warning + 선택, 기본 = 번호 붙여 받기(문구표 부록 D) -->
    <Notice variant="inline" tone="warning" details={otherNoFree ? noFreeDetails : choices.partialOtherFresh ? overwriteDetails : undefined}>
      <p id="partial-other-title" class="line">{t('conflict.partialOther')}</p>
      <div class="choices"><RadioGroup
        name="partial-other"
        labelledby="partial-other-title"
        options={partialOtherOptions}
        value={choices.partialOtherFresh ? 'fresh' : 'number'}
        onchange={(v) => (choices.partialOtherFresh = v === 'fresh')}
      /></div>
    </Notice>
  {:else}
    <!-- 같은 이름 파일을 덮어쓰기로 고른 때: 이름은 그쪽 선택이 정하고 지움은 그 보충 문장이 말한다 -->
    <Notice variant="inline" tone="warning">{t('conflict.partialOther')}</Notice>
  {/if}
{/if}

{#if n.partialRecording}
  <!-- 키 하나에 톤 하나(R16-3, 리뷰 M3 D7): 번호 이름으로 받는 갈래도 다른 작업의 받다 만 파일(partialOther)처럼 warning이다 -->
  <Notice variant="inline" tone="warning" title={t('conflict.partialRecording.title')}>
    {#if check.freeFileName}{t('conflict.partialRecording.body', { name: check.freeFileName })}{:else}<span id={BLOCK_REASON_ID.noFreeName}>{t('conflict.noFreeName.body')}</span>{/if}
  </Notice>
{/if}

<style>
  .line {
    margin: 0;
  }
  /* 문장(라디오 묶음의 이름) → 선택지 간격은 카드 폼의 라벨 → 컨트롤과 같은 8(검증 v1 visual2-13: 고른 선택지 면이 문장에 약 4px로 붙었다) */
  .choices {
    margin-top: var(--space-8);
  }
  /* 알림 제목과 같은 무게(Notice title 자리 대신 라디오 묶음 이름으로 쓴다) */
  .title {
    font-weight: var(--weight-strong);
  }
</style>
