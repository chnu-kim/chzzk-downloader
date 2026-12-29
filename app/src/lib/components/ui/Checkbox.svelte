<script lang="ts">
  // 확인란(docs/design/system/components.md §2.36, ADR-0501). 네이티브 input type=checkbox를 라벨이 감싼다: 이름 = 라벨 글자,
  // Space로 바꾸고 줄 전체를 눌러도 바뀐다. 네모·체크 표시는 ui.css `.checkbox`가 그린다. 쓰는 곳은 D10 "앞으로 자동으로 보내기"와 다운로드 목록의 고르기다
  // (설정의 켜고 끄기는 Switch, 고르기는 RadioGroup)
  import type { CheckboxVariant } from './vocab';

  type Props = {
    value: boolean;
    label: string;
    /** 일부만 고른 상태(전체 선택). 네모에 줄 하나를 그린다 */
    state?: 'mixed';
    /** bare는 네모만 그린다. 라벨은 읽어 주기만 한다(이름이 옆에 보이는 목록 행) */
    variant?: CheckboxVariant;
    tabindex?: number;
    onchange?: (value: boolean) => void;
  };

  let { value = $bindable(), label, state, variant = 'line', tabindex, onchange }: Props = $props();
  const id = $props.id();
</script>

<label class={['checkbox', variant === 'bare' && 'checkbox-bare', state === 'mixed' && 'checkbox-mixed']} for={id}
  ><input {id} type="checkbox" bind:checked={value} indeterminate={state === 'mixed'} {tabindex} onchange={(e) => onchange?.(e.currentTarget.checked)} /><span class={{ 'sr-only': variant === 'bare' }}>{label}</span></label
>
