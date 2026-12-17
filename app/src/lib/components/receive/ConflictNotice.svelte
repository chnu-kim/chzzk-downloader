<script lang="ts">
  // 카드 안 충돌 안내(system/patterns.md §6.5). 완성 파일 / 같은 작업의 .part / 다른 .part / 받다 만 녹화 / 목록 중복은 서로 독립이다.
  // 모두 Notice 하나씩이고 선택은 RadioGroup이다. 목록 중복은 [받기]를 막으므로 id(BLOCK_REASON_ID)로 사유를 잇는다.
  // 빈 번호 이름이 없으면 그 문장을 BLOCK_REASON_ID.noFreeName으로 잇는다.
  // 톤(DC-16·DC-17): 막힘(목록 중복·빈 번호 이름 없음)과 받으면 지우는 조건(조건이 다른 .part·같은 이름 파일)은 warning,
  // 잃는 것도 막히는 것도 없는 안내(같은 작업의 .part 이어받기, 새 이름으로 받는 녹화)는 info다. 라디오 구성은 DC-17(M7) 몫이다
  import type { OutputCheck } from '../../bindings';
  import { t } from '../../copy/ko';
  import { formatFileSize, sizeBaseOf } from '../../format/bytes';
  import { BLOCK_REASON_ID, notices, type CardChoices, type ExistingChoice } from '../../receive';
  import { platform } from '../../stores/platform.svelte';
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
</script>

{#snippet noFreeDetails()}
  <p id={BLOCK_REASON_ID.noFreeName} class="line">{t('conflict.noFreeName.body')}</p>
{/snippet}

{#if n.duplicate}
  <Notice
    id={BLOCK_REASON_ID.duplicate}
    variant="inline"
    tone="warning"
    actions={[{ id: 'show', label: t('common.showInList'), onclick: onshowinlist }]}
  >
    {t('conflict.inQueue')}
  </Notice>
{/if}

{#if n.exists}
  <Notice variant="inline" tone="warning" details={noFree ? noFreeDetails : undefined}>
    <p id="exists-title" class="line">{t('conflict.exists')}</p>
    <RadioGroup name="existing" labelledby="exists-title" options={existingOptions} bind:value={choices.existing} />
  </Notice>
{/if}

{#if n.partialSame != null}
  <Notice
    variant="inline"
    tone="info"
    title={t('conflict.partial.title')}
    actions={[
      {
        id: 'fresh',
        label: choices.partialFresh ? t('action.resume') : t('action.restartFresh'),
        onclick: () => (choices.partialFresh = !choices.partialFresh),
      },
    ]}
  >
    {choices.partialFresh ? t('conflict.partial.freshChosen') : t('conflict.partial.body', { size: formatFileSize(n.partialSame, sizeBaseOf(platform.os)) })}
  </Notice>
{/if}

{#if n.partialOther}
  <Notice variant="inline" tone="warning">{t('conflict.partialOther')}</Notice>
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
</style>
