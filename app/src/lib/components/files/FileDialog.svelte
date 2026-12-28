<script lang="ts">
  // 파일 창(app.md 구현 중 변경 990). `files.openFile`로 연다.
  import { files } from '../../stores/files.svelte';
  import FileWindow from './FileWindow.svelte';
</script>

{#if files.dialog}
  {#key files.dialog}<FileWindow target={files.dialog} />{/key}
{/if}
