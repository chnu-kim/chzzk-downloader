<script lang="ts">
  // 파일 이름 행(system/patterns.md §6.5): 입력칸(fg) + 확장자 + [원래 이름으로]. 최종 이름이 입력과 다르면 아래 caption으로 저장될 이름.
  // 이름이 비면 help가 사유 문장이다(§6.4, 오류 표시는 없다 §6.1). 한글을 치는 칸이라 Enter에 동작을 달지 않는다(제출은 카드의 Mod+Enter).
  // DC-41: [원래 이름으로] 자리는 늘 단추 폭만큼 잡고 값이 제안과 같으면 비운다(visibility hidden = 포커스·접근성 트리에 없음).
  // 그래서 단추가 나타나고 사라져도 입력칸 폭·위치가 그대로다. '저장될 이름' 줄은 실제 파일 이름 전체(확장자 포함)를 말줄임 없이 감고,
  // 이름이 달라진 원인 가운데 정리·절단마다 이유 한 줄을 그 아래 둔다(구간 접미사만이면 이유 0). 줄은 모두 입력칸 aria-describedby다.
  import type { NameChange } from '../../bindings';
  import { t } from '../../copy/ko';
  import Button from '../ui/Button.svelte';
  import FieldRow from '../ui/FieldRow.svelte';
  import TextField from '../ui/TextField.svelte';

  interface Props {
    value: string;
    suggested: string;
    /** 실제로 저장될 파일 이름(확장자 포함, `OutputCheck.path`의 이름 성분). 이름이 입력과 다를 때만(원인 집합이 빔 = null) */
    savedName: string | null;
    /** 이름이 달라진 원인(`OutputCheck.nameChanges`). 화면은 정리·절단만 이유로 보인다 */
    changes?: readonly NameChange[];
    disabled?: boolean;
    /** 확장자 라벨(고른 화질로 정한다: 영상 `.mp4`, 오디오만 `.m4a`) */
    ext: string;
  }

  let { value = $bindable(), suggested, savedName, changes = [], disabled = false, ext }: Props = $props();
  const empty = $derived(!value.trim());
  const same = $derived(value === suggested);
  /** 이유 줄(원인 순서 그대로: 정리 → 절단). 바이트·글자 수는 넣지 않는다(DC-76-5) */
  const reasons = $derived(
    changes.flatMap((c) =>
      c === 'cleaned' ? [t('filename.reason.cleaned')] : c === 'truncated' ? [t('filename.reason.truncated')] : [],
    ),
  );
  const help = $derived(
    empty ? t('filename.empty.help') : savedName ? [t('filename.willSaveAs', { name: savedName }), ...reasons] : undefined,
  );
</script>

<FieldRow class="fieldrow-name" label={t('filename.label')} {help}>
  {#snippet control({ labelId, helpId })}
    <TextField labelledby={labelId} bind:value {disabled} aria-describedby={helpId} />
    <span class="ext">{ext}</span>
  {/snippet}
  {#snippet actions()}
    <!-- 자리는 늘 있다(DC-41-1). 이미 원래 이름이면 할 일이 없어 보이지 않게 비운다(사유 없는 비활성은 두지 않는다, patterns.md §6.4).
         카드 줄 끝 단추는 모두 secondary sm(DC-14 14.4) -->
    <span class="reset" class:vacant={same} data-vacant={same ? '' : undefined}>
      <Button size="sm" {disabled} tabindex={same ? -1 : undefined} onclick={() => (value = suggested)}>
        {t('filename.reset')}
      </Button>
    </span>
  {/snippet}
</FieldRow>

<style>
  .ext {
    flex: none;
  }
  .reset {
    display: contents;
  }
  /* 비운 자리: 폭은 남기고 그리지 않는다. visibility는 물려받으므로(display: contents여도) 안의 단추가 그려지지 않고
     포커스·접근성 트리에서도 빠진다 */
  .reset.vacant {
    visibility: hidden;
  }
</style>
