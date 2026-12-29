<script lang="ts">
  // 처음 안내 카드(계약 50 §1.2). 처음 설치했을 때와 앞 버전에서 올라왔을 때 글만 다르다.
  // 둘러볼 영상이 없으면(`news`) [둘러보기]를 빼고 바뀐 것만 알린다.
  import { untrack } from 'svelte';
  import { t } from '../../copy/ko';
  import { guide } from '../../stores/guide.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import ModalWindow from '../ui/ModalWindow.svelte';
  import MiniScreen from './MiniScreen.svelte';

  let { kind }: { kind: 'installed' | 'updated' | 'news' } = $props();

  const uid = $props.id();
  // 닫히는 동안 글이 바뀌지 않게 처음 값을 쥔다
  const [installed, news] = untrack(() => [kind === 'installed', kind === 'news']);

  // 둘러보기로 넘어가면 초점은 첫 말풍선이 가져간다
  function returnFocus() {
    if (!guide.touring) ui.urlTarget?.focus();
  }
</script>

<!-- 물러난 것은 답이 아니다: 다음에 켤 때 다시 뜬다 -->
<ModalWindow
  labelledby="{uid}-title"
  describedby="{uid}-body"
  size="card"
  opener={null}
  {returnFocus}
  onclose={(why) => (why === 'yield' ? guide.yieldCard() : guide.closeCard())}
>
  {#snippet media()}<MiniScreen />{/snippet}
  <div class="text">
    <h2 id="{uid}-title">{t(installed ? 'guide.installed.title' : 'guide.updated.title')}</h2>
    <p id="{uid}-body">{t(installed ? 'guide.installed.body' : 'guide.updated.body')}</p>
  </div>
  {#snippet footer()}
    <div class={['actions', 'guide-card-foot', { one: news }]}>
      <Button onclick={() => guide.closeCard()}>{t('common.close')}</Button>
      {#if !news}<Button variant="primary" onclick={() => guide.openTour()}>{t('guide.start')}</Button>{/if}
    </div>
  {/snippet}
</ModalWindow>

<style>
  .text {
    padding: var(--space-20) var(--space-20) 0;
  }
  h2 {
    font-size: var(--text-display);
    line-height: var(--leading-display);
    font-weight: var(--weight-strong);
  }
  p {
    margin: var(--space-6) 0 0;
    color: var(--fg-muted);
    line-height: var(--leading-read);
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-8);
    padding: var(--space-16) var(--space-20);
  }
  .one {
    grid-template-columns: 1fr;
  }
</style>
