<script lang="ts">
  import Dialog from '../Dialog.svelte';
  import ModalWindow from '../ModalWindow.svelte';
  import type { ModalWindowSize } from '../vocab';

  // 창 위에 대화상자가 뜨는 경우(다운로드 창 위의 D7·D1·D9)와 카드가 물러나는 경우
  interface Props {
    size: ModalWindowSize;
    onclosed: (why?: 'yield') => void;
  }
  let { size, onclosed }: Props = $props();
  let open = $state(false);
  let dialog = $state(false);
</script>

<button onclick={() => (open = true)}>창 열기</button>
<button onclick={() => (dialog = true)}>대화상자 열기</button>
{#if open}
  <ModalWindow
    labelledby="window-title"
    {size}
    onclose={(why) => {
      open = false;
      onclosed(why);
    }}
  >
    <h2 id="window-title">창 제목</h2>
    <button onclick={() => (dialog = true)}>안에서 열기</button>
    <button onclick={() => (open = false)}>안에서 닫기</button>
  </ModalWindow>
{/if}
<Dialog open={dialog} title="물어보기" primary={{ id: 'ok', label: '확인', onclick: () => (dialog = false) }} onclose={() => (dialog = false)} />
