<script lang="ts">
  // 여러 줄 입력(docs/design/system/components.md §2.44). 규칙은 TextField와 같다(한글 조합 중에는 알리지 않는다).
  import type { HTMLTextareaAttributes } from 'svelte/elements';
  import type { InvalidProps, NameProps } from './vocab';

  type Props = Omit<HTMLTextareaAttributes, 'value' | 'onchange'> &
    NameProps &
    InvalidProps & {
      value: string;
      onchange?: (value: string) => void;
      rows?: number;
      readonly?: boolean;
      disabled?: boolean;
      required?: boolean;
      el?: HTMLTextAreaElement | null;
    };

  let {
    value = $bindable(),
    onchange,
    rows = 2,
    label,
    labelledby,
    invalid = false,
    el = $bindable(null),
    class: klass = '',
    oninput,
    oncompositionend,
    ...rest
  }: Props = $props();

  function handleInput(e: Event) {
    (oninput as ((e: Event) => void) | null | undefined)?.(e);
    const ie = e as unknown as InputEvent & { keyCode?: number };
    if (ie.isComposing || ie.keyCode === 229) return;
    onchange?.((e.currentTarget as HTMLTextAreaElement).value);
  }
  function handleCompositionEnd(e: CompositionEvent) {
    (oncompositionend as ((e: CompositionEvent) => void) | null | undefined)?.(e);
    onchange?.((e.currentTarget as HTMLTextAreaElement).value);
  }
</script>

<textarea
  bind:this={el}
  bind:value
  {...rest}
  {rows}
  autocomplete="off"
  spellcheck="false"
  autocapitalize="off"
  class={['field', 'area', klass]}
  aria-label={label}
  aria-labelledby={labelledby}
  aria-invalid={invalid ? 'true' : undefined}
  oninput={handleInput}
  oncompositionend={handleCompositionEnd}
></textarea>

<style>
  .area {
    display: block;
    resize: none;
    overflow-y: auto;
  }
</style>
