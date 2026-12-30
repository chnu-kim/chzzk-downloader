<script lang="ts">
  // 복사 단추의 라벨(patterns.md §1.2 복사 완료): 성공하면 `action.copied`로 바뀌고, 단추 폭은 두 라벨 가운데 긴 쪽이다.
  // 안 보이는 라벨은 visibility: hidden(ui.css .label-swap)이고 aria-hidden이라 접근 이름에서도 빠진다
  import { t } from '../../copy/ko';

  let { label, copied }: { label: string; copied: boolean } = $props();
</script>

<span class="label-swap"
  ><span class={{ off: copied }} aria-hidden={copied ? 'true' : undefined}>{label}</span><span
    class={{ off: !copied }}
    aria-hidden={copied ? undefined : 'true'}>{t('action.copied')}</span
  ></span
>
