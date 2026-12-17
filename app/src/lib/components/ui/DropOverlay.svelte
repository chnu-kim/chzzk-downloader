<script lang="ts">
  // 끌어 놓기 안내(표시만, docs/design/system/components.md §2.27, DC-32). 끌기 이벤트 처리는 사용처가 한다.
  // 전환은 불투명도만(32-4): 열리면 붙인 다음 프레임에 data-shown을 달아 0→1(--motion-fast), 닫히면 data-shown을 떼고
  // 전환이 끝나면 뗀다. 놓았을 때 바로 없애는 것은 사용처가 이 컴포넌트째 떼어서 한다(불리언 prop은 DP2가 막는다).
  // scale·translate는 쓰지 않는다.
  import { t } from '../../copy/ko';
  import Icon from './Icon.svelte';

  interface Props {
    open: boolean;
  }

  let { open }: Props = $props();

  /** 붙어 있는가(퇴장 전환 동안에도 true) */
  let mounted = $state(false);
  /** 불투명도 1 상태인가 */
  let shown = $state(false);
  let el: HTMLElement | null = $state(null);

  $effect(() => {
    if (open) {
      mounted = true;
      // 붙인 프레임은 불투명도 0으로 그려야 전환이 돈다
      const raf = requestAnimationFrame(() => (shown = true));
      return () => cancelAnimationFrame(raf);
    }
    shown = false;
    if (!el) {
      mounted = false;
      return;
    }
    // 퇴장 전환이 끝나면 뗀다. 전환이 돌지 않는 환경(jsdom 등)을 위해 길이를 재서 타이머로도 뗀다
    const node = el;
    const ms = parseFloat(getComputedStyle(node).transitionDuration || '0') * 1000 || 0;
    const done = () => (mounted = false);
    node.addEventListener('transitionend', done, { once: true });
    const timer = setTimeout(done, ms + 50);
    return () => {
      node.removeEventListener('transitionend', done);
      clearTimeout(timer);
    };
  });
</script>

{#if mounted}
  <div class="drop-overlay" data-shown={shown ? true : undefined} bind:this={el}>
    <div class="drop-label"><Icon name="download" /> <span>{t('url.dropHere')}</span></div>
  </div>
{/if}
