<script lang="ts">
  // 확인란(docs/design/system/components.md §2.36, ADR-0501). 네이티브 input type=checkbox를 라벨이 감싼다: 이름 = 라벨 글자,
  // Space로 바꾸고 줄 전체를 눌러도 바뀐다. 네모·체크 표시는 ui.css `.checkbox`가 그린다. 지금 쓰는 곳은 D10 "앞으로 자동으로 보내기" 하나
  // (설정의 켜고 끄기는 Switch, 고르기는 RadioGroup)
  type Props = {
    value: boolean;
    label: string;
  };

  let { value = $bindable(), label }: Props = $props();
  const id = $props.id();
</script>

<label class="checkbox" for={id}><input {id} type="checkbox" bind:checked={value} /><span>{label}</span></label>
