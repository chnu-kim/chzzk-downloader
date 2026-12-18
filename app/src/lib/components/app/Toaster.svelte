<script lang="ts">
  // 토스트 띠(components.md §2.13): 한 번에 하나만 보인다.
  // store에서 빠진 토스트는 퇴장 전환이 끝난 뒤에 떼어 내고, 그다음 대기열의 토스트를 띄운다.
  import { untrack } from 'svelte';
  import { toasts, type ToastItem } from '../../stores/toast.svelte';
  import { leaveMotion } from '../ui/focus';
  import Toast from '../ui/Toast.svelte';

  let shown = $state<ToastItem | null>(null);
  let wrap = $state<HTMLElement | null>(null);
  let leavingId: number | null = null;
  let cancelLeave: (() => void) | null = null;

  $effect(() => {
    const cur = toasts.current;
    untrack(() => {
      if (cur?.id === shown?.id) return;
      if (!shown) {
        shown = cur;
        return;
      }
      if (leavingId === shown.id) return; // 이미 나가는 중: 끝나면 그때의 현재 토스트를 띄운다
      const el = wrap?.querySelector<HTMLElement>('.notice-toast');
      leavingId = shown.id;
      const done = () => {
        leavingId = null;
        cancelLeave = null;
        shown = toasts.current;
      };
      if (el) cancelLeave = leaveMotion(el, done);
      else done();
    });
  });

  $effect(() => () => cancelLeave?.());

  // 보이는 토스트의 실제 높이를 store에 둔다: App이 스크롤 영역 끝을 그만큼 비운다(DC-61, Y4).
  // ResizeObserver가 없으면(jsdom) 재지 않는다(0, 바닥 여백은 가장자리 둘만)
  $effect(() => {
    const el = wrap;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => (toasts.height = el.offsetHeight));
    ro.observe(el);
    toasts.height = el.offsetHeight;
    return () => {
      ro.disconnect();
      toasts.height = 0;
    };
  });
</script>

<div class="toaster">
  <div class="col">
    {#if shown}
      {@const item = shown}
      <div bind:this={wrap}>
        {#key item.id}
          <Toast {item} onclose={(reason) => toasts.dismiss(item.id, reason)} />
        {/key}
      </div>
    {/if}
  </div>
</div>
