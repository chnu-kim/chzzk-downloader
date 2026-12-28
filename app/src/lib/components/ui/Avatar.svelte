<script lang="ts">
  // 채널 표시(docs/design/system/components.md §2.42): 첫 글자 + 채널 ID로 정한 색. 이름이 늘 옆에 있어 읽지 않는다.
  import { avatarColor, avatarLetter } from './avatar';

  interface Props {
    name: string;
    /** 채널 ID */
    seed: string;
    /** 24: 위 막대·메뉴, 44: 홈 머리 */
    size: 24 | 44;
  }
  let { name, seed, size }: Props = $props();

  function tint(node: HTMLElement) {
    $effect(() => {
      node.style.backgroundColor = avatarColor(seed);
    });
  }
</script>

<span class="avatar" data-size={size} aria-hidden="true" {@attach tint}>{avatarLetter(name)}</span>

<style>
  .avatar {
    display: inline-grid;
    flex: none;
    place-items: center;
    /* 보통 크기에서 24와 44다. 글자가 커지면 원도 같은 비율로 커진다 */
    width: calc(1.5 * var(--leading-caption));
    height: calc(1.5 * var(--leading-caption));
    overflow: hidden;
    border-radius: var(--radius-pill);
    color: var(--on-stage);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    font-weight: var(--weight-strong);
  }
  .avatar[data-size='44'] {
    width: calc(2 * var(--leading-display));
    height: calc(2 * var(--leading-display));
    font-size: var(--text-display);
    line-height: var(--leading-display);
  }
  @media (forced-colors: active) {
    .avatar {
      border: 1px solid CanvasText;
      color: CanvasText;
    }
  }
</style>
