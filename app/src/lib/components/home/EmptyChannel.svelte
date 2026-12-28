<script lang="ts">
  // 영상·클립이 없는 채널(계약 50 §3, 레인 G). 지금은 자리만 있다.
  interface Props {
    tab: 'videos' | 'clips';
  }
  let { tab: _tab }: Props = $props();
</script>
