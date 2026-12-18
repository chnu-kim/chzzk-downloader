<script lang="ts">
  // 진행 표시 호(docs/design/system/components.md §2.21). 장식이다: 상태는 옆 글자나 aria-busy가 전한다.
  // 3/4 호 하나라 reduce 모션에서 멈춰도 "진행 중" 모양이 남는다(ui.css).
  // stopAfterMs: 저절로 시작한 회전이 다른 내용과 함께 5초 넘게 돌지 않게 그 시간 뒤 멈춘다(WCAG 2.2.2, UI 개편 DC-83 83-1·DC-84 ⑩).
  // 멈춘 뒤에도 호 모양은 남는다(.spinner-still은 회전만 끈다). 다시 돌리려면 호출부가 {#key}로 새로 그린다
  let { size = 'md', stopAfterMs }: { size?: 'sm' | 'md'; stopAfterMs?: number } = $props();

  let still = $state(false);
  $effect(() => {
    if (stopAfterMs === undefined) return;
    const h = setTimeout(() => (still = true), stopAfterMs);
    return () => clearTimeout(h);
  });
</script>

<svg class={['spinner', size === 'sm' && 'spinner-sm', still && 'spinner-still']} viewBox="0 0 24 24" aria-hidden="true">
  <path d="M12 3a9 9 0 1 0 9 9" />
</svg>
