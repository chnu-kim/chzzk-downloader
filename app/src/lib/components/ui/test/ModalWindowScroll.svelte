<script lang="ts">
  import ModalWindow from '../ModalWindow.svelte';

  // 본문에 초점을 둘 것이 없는 창(파일 창의 글만 있는 본문)과 있는 창
  let { control = false }: { control?: boolean } = $props();
</script>

<ModalWindow labelledby="scroll-title" size="normal" onclose={() => {}}>
  <h2 id="scroll-title">긴 창</h2>
  {#if control}<button>안의 단추</button>{/if}
</ModalWindow>
