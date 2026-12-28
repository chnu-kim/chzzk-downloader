<script lang="ts">
  // 영상·클립 카드 격자. 가상 목록은 쓰지 않는다: 창 안 찾기·낭독·둘러보기가 카드를 못 찾는다.
  import type { Card } from '../../home/cards';
  import { Visible } from '../../home/visible';
  import ContentCard from './ContentCard.svelte';

  let { cards }: { cards: readonly Card[] } = $props();

  const visible = new Visible();
</script>

<ul class="card-grid">
  {#each cards as card (card.key)}
    <ContentCard {card} {visible} />
  {/each}
</ul>
