<script lang="ts">
  // 채널 표시(docs/design/system/components.md §2.42): 첫 글자 + 채널 ID로 정한 색. 이름이 늘 옆에 있어 읽지 않는다.
  import { avatarHue, avatarLetter } from './avatar';

  interface Props {
    name: string;
    /** 채널 ID */
    seed: string;
    /** 24: 위 막대·메뉴, 44: 홈 머리 */
    size: 24 | 44;
  }
  let { name, seed, size }: Props = $props();

  /** 채도·밝기는 고정이라 어느 색상에서도 흰 글자가 4.5:1을 넘는다. 색은 자료라 토큰이 아니고 CSSOM으로 넣는다 */
  function tint(node: HTMLElement) {
    $effect(() => {
      node.style.backgroundColor = `hsl(${avatarHue(seed)} 42% 32%)`;
    });
  }
</script>

<span class="avatar" data-size={size} aria-hidden="true" {@attach tint}>{avatarLetter(name)}</span>

<style>
  .avatar {
    display: inline-grid;
    flex: none;
    place-items: center;
    /* 아주 크게에서는 글자 줄이 원보다 높아진다: 원도 함께 커진다 */
    width: max(var(--space-24), var(--leading-caption));
    height: max(var(--space-24), var(--leading-caption));
    overflow: hidden;
    border-radius: var(--radius-pill);
    color: var(--on-stage);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    font-weight: var(--weight-strong);
  }
  .avatar[data-size='44'] {
    width: calc(var(--space-40) + var(--space-4));
    height: calc(var(--space-40) + var(--space-4));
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
