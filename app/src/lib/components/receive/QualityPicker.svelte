<script lang="ts">
  // 화질 라디오 행(system/patterns.md §6.5, components.md §2.7). 꼬리표 `quality.best`는 늘 가장 높은 화질 행에 붙고
  // 기본 선택과 무관하다. 맨 끝의 "오디오만" 행(`audioOnly`)은 꼬리표도 fps도 없다. 행의 면은 FieldRow 값 열 x에서 시작한다.
  import type { QualityDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { sizeBaseOf } from '../../format/bytes';
  import { bestQualityIndex, qualityFps, qualityRowLabel, qualitySize } from '../../receive';
  import { platform } from '../../stores/platform.svelte';
  import FieldRow from '../ui/FieldRow.svelte';
  import RadioGroup from '../ui/RadioGroup.svelte';

  interface Props {
    qualities: readonly QualityDto[];
    durationSecs: number | null;
    /** 고른 화질의 위치(RadioGroup의 값은 이 위치다) */
    selected: number;
    /** 소유권으로 막힌 카드(DC-39)·받기 요청 중(DF-X11): 값은 그대로 두고 네이티브 disabled */
    disabled?: boolean;
  }

  let { qualities, durationSecs, selected = $bindable(), disabled = false }: Props = $props();

  const options = $derived(qualities.map((q, i) => ({ id: q.id, value: i, label: qualityRowLabel(q) })));
  const best = $derived(bestQualityIndex(qualities));
</script>

<FieldRow label={t('quality.title')}>
  {#snippet control({ labelId })}
    <div class="picker">
      <RadioGroup name="quality" labelledby={labelId} {options} {disabled} bind:value={selected}>
        {#snippet tail(option)}
          {@const q = qualities[option.value]}
          {@const fps = qualityFps(q)}
          <span class="tails">
            {#if fps}<span class="num">{fps}</span>{/if}
            {#if option.value === best}<span>{t('quality.best')}</span>{/if}
          </span>
        {/snippet}
        {#snippet trailing(option)}
          <!-- 셀 수 없으면 비우지 않고 '크기 모름'을 같은 열·같은 크기·muted로(DC-40). 이웃 화질로 추정하지 않는다.
               라벨 안 글자라 접근 이름에 한 번 들어간다(aria-describedby를 더하지 않는다) -->
          {@const size = qualitySize(qualities[option.value], durationSecs, sizeBaseOf(platform.os))}
          {#if size != null}<span class="num">{size}</span>{:else}<span class="size-unknown" data-size-unknown>{t('quality.sizeUnknown')}</span>{/if}
        {/snippet}
      </RadioGroup>
    </div>
  {/snippet}
</FieldRow>

<style>
  /* 화질 라벨(1080p 등)·크기는 낱말 안에서 꺾지 않는다(DF-M02: 아주 크게 320에서 '108/0p'). 본문의 overflow-wrap: anywhere를
     이 묶음에서만 되돌린다(낱말 사이 줄바꿈 keep-all은 그대로 물려받는다) */
  .picker {
    overflow-wrap: normal;
    flex: 1;
    min-width: 0;
  }
  /* 라벨 바로 뒤 보조 글자(fps · 꼬리표)는 한 줄에 나란히 놓는다. 크기만 오른쪽 열에 둔다 */
  .tails {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--space-8);
  }
</style>
