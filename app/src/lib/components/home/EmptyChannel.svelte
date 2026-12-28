<script lang="ts">
  // 영상·클립이 없는 채널(계약 50 §3). 읽기만 한다: 클립 첫 쪽은 채널을 고를 때 이미 불렀다.
  import { tick } from 'svelte';
  import { t } from '../../copy/ko';
  import { formatCount } from '../../format/duration';
  import { channels } from '../../stores/channels.svelte';
  import { home } from '../../stores/home.svelte';
  import EmptyState from '../ui/EmptyState.svelte';

  interface Props {
    tab: 'videos' | 'clips';
  }
  let { tab }: Props = $props();

  const label = $derived.by(() => {
    const n = channels.clips?.clips.length ?? 0;
    if (tab === 'clips' || channels.clipsLoading || n === 0) return null;
    // 다 받지 않았으면 센 만큼만 말하는 것이 틀린 수가 된다
    return channels.clipsDone && !channels.clips?.truncated ? t('guide.empty.clips', { n: formatCount(n) }) : t('guide.empty.clipsMore');
  });

  async function openClips() {
    home.scroll.clips = 0;
    home.setTab('clips');
    await tick();
    document.querySelector<HTMLElement>('.home-ctl [data-tab="clips"]')?.focus();
  }
</script>

<EmptyState
  class="empty-channel"
  title={t(tab === 'clips' ? 'home.empty.clips.title' : 'guide.empty.videos.title')}
  heading="h2"
  action={label ? { id: 'clips', label, onclick: () => void openClips() } : undefined}
>
  {t(tab === 'clips' ? 'home.empty.clips.note' : 'guide.empty.videos.note')}
</EmptyState>
