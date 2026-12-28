<script lang="ts">
  // 채널 표시(docs/design/system/components.md §2.42): 프로필 사진. 없거나 못 받으면 첫 글자 + 채널 ID로 정한 색. 이름이 늘 옆에 있어 읽지 않는다.
  import { avatarColor, avatarLetter } from './avatar';

  interface Props {
    name: string;
    /** 채널 ID */
    seed: string;
    /** 프로필 사진의 주소. 다 받기 전과 실패했을 때는 글자를 보인다 */
    src?: string | null;
    /** 24: 위 막대·메뉴, 44: 홈 머리 */
    size: 24 | 44;
  }
  let { name, seed, src = null, size }: Props = $props();

  /** 다 받은 사진의 주소. 지금 `src`와 같을 때만 보인다 */
  let loaded = $state<string | null>(null);
  const shown = $derived(!!src && loaded === src);

  function tint(node: HTMLElement) {
    $effect(() => {
      node.style.backgroundColor = avatarColor(seed);
    });
  }
</script>

<span class="avatar" data-size={size} aria-hidden="true" {@attach tint}>
  {#if !shown}{avatarLetter(name)}{/if}
  {#if src}
    {#key src}<img {src} alt="" draggable="false" decoding="async" class={{ shown }} onload={() => (loaded = src)} />{/key}
  {/if}
</span>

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
  img {
    /* 받는 동안에도 자리를 차지하지 않는다 */
    display: none;
    width: 100%;
    height: 100%;
    /* 비치는 사진 아래로 색이 보이지 않게 */
    background: var(--surface-2);
    object-fit: cover;
  }
  img.shown {
    display: block;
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
