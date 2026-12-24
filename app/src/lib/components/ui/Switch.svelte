<script lang="ts">
  // 켜고 끄는 스위치(docs/design/system/components.md §2.6). 네이티브 버튼이라 Space·Enter가 클릭이다.
  // Windows만 스위치 왼쪽에 켬/끔 상태 글자를 둔다(DC-21 21-5, platform.md §20). 글자는 aria-hidden이고
  // 접근 이름·상태는 세 OS 모두 스위치(role=switch, aria-checked)가 말한다. OS를 모르는 동안은 글자가 없다(DC-24 24-3).
  import { t } from '../../copy/ko';
  import { platform } from '../../stores/platform.svelte';
  import type { NameProps } from './vocab';

  type Props = NameProps & {
    value: boolean;
    onchange?: (value: boolean) => void;
    disabled?: boolean;
    'aria-describedby'?: string;
    el?: HTMLButtonElement | null;
  };

  let {
    value = $bindable(),
    onchange,
    label,
    labelledby,
    disabled = false,
    'aria-describedby': describedby,
    el = $bindable(null),
  }: Props = $props();

  function toggle() {
    value = !value;
    onchange?.(value);
  }
</script>

{#snippet button()}
  <button
    bind:this={el}
    type="button"
    role="switch"
    class="switch"
    aria-checked={value}
    aria-label={label}
    aria-labelledby={labelledby}
    aria-describedby={describedby}
    {disabled}
    onclick={toggle}
  ></button>
{/snippet}

{#if platform.known === 'windows'}
  <span class="switch-field">
    <!-- 두 낱말을 한 칸에 겹쳐 칸 폭 = 넓은 쪽(스위치 x 고정) -->
    <span class="switch-state" aria-hidden="true">
      <span class={[!value && 'switch-state-idle']}>{t('switch.state.on')}</span>
      <span class={[value && 'switch-state-idle']}>{t('switch.state.off')}</span>
    </span>
    {@render button()}
  </span>
{:else}
  {@render button()}
{/if}
