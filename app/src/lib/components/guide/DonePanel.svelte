<script lang="ts">
  // 둘러보기의 마침 띠(계약 50 §2.5). 스스로 사라지지 않는다. Esc와 띠 밖 누름은 GuideLayer가 받는다.
  import { untrack } from 'svelte';
  import { t } from '../../copy/ko';
  import { announcer } from '../../stores/announce.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';

  interface Props {
    /** 메뉴를 열어 끝났으면 초점은 메뉴에 둔 채 읽기만 한다 */
    entry: 'focus' | 'announce';
    onclose: () => void;
  }
  let { entry, onclose }: Props = $props();

  const uid = $props.id();
  /** 아래 막대의 높이. 펼치면 따라 올라간다 */
  let bar = $state(0);

  function arrive(el: HTMLElement) {
    if (untrack(() => entry) === 'focus') el.focus({ preventScroll: true });
    else announcer.say(`${t('guide.done.title')}. ${t('guide.done.body')}`);
    const dock = document.querySelector<HTMLElement>('.download-bar');
    if (!dock) return;
    const measure = () => (bar = dock.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(dock);
    return () => ro.disconnect();
  }
</script>

<div
  class="done layer-menu"
  role="group"
  aria-labelledby="{uid}-title"
  aria-describedby="{uid}-body"
  tabindex="-1"
  data-focus-container
  style:--p="{bar + toasts.height}px"
  {@attach arrive}
>
  <span class="mark"><Icon name="check" /></span>
  <p class="text"><strong id="{uid}-title">{t('guide.done.title')}</strong> <span id="{uid}-body">{t('guide.done.body')}</span></p>
  <Button variant="ghost" onclick={onclose}><span class="strong">{t('common.close')}</span></Button>
</div>

<style>
  .done {
    position: fixed;
    inset-inline: 0;
    bottom: calc(var(--p) + var(--edge));
    display: flex;
    align-items: center;
    gap: var(--space-12);
    width: fit-content;
    max-width: calc(100% - 2 * var(--edge));
    margin-inline: auto;
    padding: var(--space-8) var(--space-8) var(--space-8) var(--space-16);
    border-radius: var(--radius-overlay);
    background: var(--raised);
    color: var(--fg);
    box-shadow: var(--shadow-toast);
  }
  .mark {
    display: inline-flex;
    flex: none;
    color: var(--accent-ink);
  }
  .text {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-12);
    color: var(--fg-muted);
  }
  strong {
    color: var(--fg);
    font-weight: var(--weight-strong);
  }
  .strong {
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
  }
  @media (forced-colors: active) {
    .done {
      outline: 1px solid CanvasText;
    }
  }
</style>
