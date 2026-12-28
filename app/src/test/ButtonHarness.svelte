<script lang="ts">
  // 시험용: 위 막대의 다운로드 단추·목록·확인 창과 그 바깥의 단추
  import DownloadButton from '../lib/components/jobs/DownloadButton.svelte';
  import JobDialogs from '../lib/components/jobs/JobDialogs.svelte';
</script>

<header class="topbar"><DownloadButton /></header>
<main class="main"><button type="button">바깥</button></main>
<div class="toaster"><button type="button">토스트</button></div>
<JobDialogs />
