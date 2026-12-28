<script lang="ts">
  // 다운로드 창(docs/design/system/patterns.md §6.6, ADR-0807): 카드나 주소로 연 영상 하나.
  import { download } from '../../stores/download.svelte';
  import ModalWindow from '../ui/ModalWindow.svelte';
  import DownloadBody from './DownloadBody.svelte';

  const TITLE_ID = 'download-title';
  let body: DownloadBody | null = $state(null);

  // 끌기·이름 칸이 창보다 먼저 닫힌다. 전체 화면은 웹뷰가 푼다
  function close() {
    if (document.fullscreenElement || body?.escape()) return;
    download.close();
  }
</script>

{#if download.target}
  <!-- 돌아갈 곳은 스토어가 안다: 연 카드가 사라졌을 수 있다 -->
  <ModalWindow labelledby={TITLE_ID} size="wide" opener={null} returnFocus={() => download.returnFocus()} onclose={close}>
    <DownloadBody bind:this={body} titleId={TITLE_ID} onclose={close} />
  </ModalWindow>
{/if}
