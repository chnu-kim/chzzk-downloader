<script lang="ts">
  // 처음 안내 카드의 그림: 채널 홈을 단순하게 그린 것. 글자는 막대이고 그림 여섯은 지어낸 장면이다(실제 영상이 아니다).
  import { auth } from '../../stores/auth.svelte';
  import { channels } from '../../stores/channels.svelte';
  import { avatarColor } from '../ui/avatar';
  import scene1 from '../../guide/scenes/1.svg';
  import scene2 from '../../guide/scenes/2.svg';
  import scene3 from '../../guide/scenes/3.svg';
  import scene4 from '../../guide/scenes/4.svg';
  import scene5 from '../../guide/scenes/5.svg';
  import scene6 from '../../guide/scenes/6.svg';

  const scenes = [scene1, scene2, scene3, scene4, scene5, scene6];

  /** 뒤에 비치는 위 막대의 닉네임 동그라미와 같은 색 */
  const seed = $derived(channels.current?.channelId ?? auth.status?.channelId ?? '');
  function tint(node: HTMLElement) {
    $effect(() => {
      node.style.backgroundColor = avatarColor(seed);
    });
  }
</script>

<div class="screen" aria-hidden="true">
  <div class="top">
    <i class="mark"></i><i class="name"></i><span class="address"></span><i class="mark round" {@attach tint}></i><i class="name"></i>
  </div>
  <div class="tabs"><i class="on"></i><i></i><i></i></div>
  <div class="grid">
    {#each scenes as src (src)}
      <div><img {src} alt="" draggable="false" /><i class="line"></i><i class="line short"></i></div>
    {/each}
  </div>
</div>

<style>
  .screen {
    display: flex;
    flex-direction: column;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border-block-end: 1px solid var(--separator);
    background: var(--bg);
  }
  i {
    display: block;
    flex: none;
    border-radius: var(--radius-pill);
    background: var(--surface-pressed);
  }
  .top {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-8);
    height: 12.5%;
    padding: 0 4%;
    border-block-end: 1px solid var(--separator);
    background: var(--surface);
  }
  .mark {
    width: var(--space-12);
    height: var(--space-12);
    border-radius: var(--radius-badge);
    background: var(--accent);
  }
  .round {
    border-radius: var(--radius-pill);
  }
  .name {
    width: 10%;
    height: var(--space-4);
  }
  .address {
    flex: 1;
    height: 52%;
    margin: 0 6%;
    border: 1px solid var(--separator);
    border-radius: var(--radius-badge);
    background: var(--bg);
  }
  .tabs {
    display: flex;
    flex: none;
    gap: var(--space-8);
    padding: 4% 9% 3%;
  }
  .tabs i {
    width: 7%;
    height: var(--space-6);
  }
  .tabs .on {
    width: 9%;
    background: var(--fg);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-12) 3%;
    padding: 0 9%;
  }
  img {
    display: block;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-badge);
  }
  .line {
    width: 70%;
    height: var(--space-4);
    margin-block-start: var(--space-6);
  }
  .short {
    width: 42%;
    margin-block-start: var(--space-4);
  }
</style>
