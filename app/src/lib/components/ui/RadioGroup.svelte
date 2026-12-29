<script lang="ts" generics="T extends string | number">
  // 라디오 묶음(docs/design/system/components.md §2.7). 네이티브 라디오라 방향키·탭 순서는 브라우저가 맡는다.
  import type { Snippet } from 'svelte';
  import type { NameProps, RadioGroupVariant } from './vocab';

  type Option = { id: string; value: T; label: string; description?: string; disabled?: boolean };
  type Props = NameProps & {
    /** list: 세로 행(기본, 화질). inline: 한 줄 가로(짧은 라벨 2~3개, 글자 크기·모양) */
    variant?: RadioGroupVariant;
    name: string;
    value: T;
    onchange?: (value: T) => void;
    options: ReadonlyArray<Option>;
    /** 라벨 바로 뒤의 보조 글자(fps·꼬리표). 대화형 요소 금지 */
    tail?: Snippet<[Option]>;
    trailing?: Snippet<[Option]>;
    disabled?: boolean;
    /** 위아래로 붙은 다른 줄의 라벨(차례대로). 칸이 둘 가운데 긴 쪽 너비를 잡아 두 줄의 점이 나란히 선다(inline) */
    alongside?: ReadonlyArray<string>;
  };

  let {
    variant = 'list',
    name,
    value = $bindable(),
    onchange,
    options,
    tail,
    trailing,
    label,
    labelledby,
    disabled = false,
    alongside,
  }: Props = $props();

  /**
   * 키보드 포커스 때 링을 그리는 선택지 상자를 가까운 쪽으로 보인다(UI 개편 MG2): 숨긴 입력은 선택지 왼쪽 위 2px 상자라 브라우저 포커스 스크롤이
   * 선택지 아래쪽과 링(굵기 2 + 간격 2)을 스크롤 영역 끝에서 자른 채 둔다. 선택지는 링 자리 scroll-margin을 갖는다(ui.css).
   * 포인터로 누른 포커스(:focus-visible 아님)는 움직이지 않는다(누른 자리가 포인터 밑에서 움직이지 않게, MG1)
   */
  function showChoice(e: FocusEvent) {
    const input = e.currentTarget as HTMLInputElement;
    if (!input.matches(':focus-visible')) return;
    input.closest('label')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); // jsdom에는 없다
  }

  function choose(option: Option) {
    if (option.value === value) return;
    value = option.value;
    onchange?.(option.value);
  }
</script>

<fieldset class={['radiogroup', variant === 'inline' && 'radiogroup-inline']} role="radiogroup" aria-label={label} aria-labelledby={labelledby}>
  {#each options as option, i (option.id)}
    <label class="choice">
      <input
        type="radio"
        class="sr-only"
        {name}
        checked={option.value === value}
        disabled={disabled || option.disabled}
        onchange={() => choose(option)}
        onfocus={showChoice}
      />
      <span class="radio" aria-hidden="true"></span>
      <span class="choice-main">
        <span class="choice-label" data-alongside={alongside?.[i]}>{option.label}{#if tail}<span class="choice-tail">{@render tail(option)}</span>{/if}</span>
        {#if trailing}<span class="choice-trailing">{@render trailing(option)}</span>{/if}
      </span>
      {#if option.description}<span class="choice-description">{option.description}</span>{/if}
    </label>
  {/each}
</fieldset>
