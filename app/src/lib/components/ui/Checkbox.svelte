<script lang="ts">
  // 확인란(docs/design/system/components.md §2.36, ADR-0501). 네이티브 input type=checkbox를 라벨이 감싼다: 이름 = 라벨 글자,
  // Space로 바꾸고 줄 전체를 눌러도 바뀐다. 네모·체크 표시는 ui.css `.checkbox`가 그린다. 쓰는 곳은 D10 "앞으로 자동으로 보내기"와 다운로드 목록의 고르기다
  // (설정의 켜고 끄기는 Switch, 고르기는 RadioGroup)
  import type { CheckboxVariant } from './vocab';

  /** 둘째 값은 Shift를 누른 채 바꿨는가(목록에서 범위로 고르기) */
  type Change = (value: boolean, ranged: boolean) => void;
  type Props = {
    value: boolean;
    label: string;
    /** 일부만 고른 상태(전체 선택). 네모에 줄 하나를 그린다 */
    state?: 'mixed';
    /** bare는 네모만 그린다. 라벨은 읽어 주기만 한다(이름이 옆에 보이는 목록 행) */
    variant?: CheckboxVariant;
    tabindex?: number;
    onchange?: Change;
  };

  let { value = $bindable(), label, state, variant = 'line', tabindex, onchange }: Props = $props();
  const id = $props.id();
  // change에는 누른 키가 없다. 바로 앞의 click이 안다(Space로 바꿔도 온다)
  let shift = false;
</script>

<label class={['checkbox', variant === 'bare' && 'checkbox-bare', state === 'mixed' && 'checkbox-mixed']} for={id}
  ><input {id} type="checkbox" bind:checked={value} indeterminate={state === 'mixed'} {tabindex} onclick={(e) => (shift = e.shiftKey)} onchange={(e) => onchange?.(e.currentTarget.checked, shift)} /><span class={{ 'sr-only': variant === 'bare' }}>{label}</span></label
>
