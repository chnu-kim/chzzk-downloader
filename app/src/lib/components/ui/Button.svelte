<script lang="ts">
  // 동작 버튼(docs/design/system/components.md §2.1). 못 만드는 조합은 타입으로 막는다:
  // primary+danger, primary+disabled, lg+icon, children 없음.
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { textGlyphs } from '../../platform';
  import Icon from './Icon.svelte';
  import Kbd from './Kbd.svelte';
  import Spinner from './Spinner.svelte';
  import type { IconName } from './icons';

  type Base = Omit<HTMLButtonAttributes, 'children' | 'disabled'> & {
    /** 단추 밖 보조 힌트로 보일 단축키 표기(DC-08 ③). 단추에는 호출부가 `title`·`aria-keyshortcuts`를 함께 단다 */
    kbd?: string;
    loading?: boolean;
    children: Snippet;
    el?: HTMLButtonElement | null;
  };
  type Sizing = { size?: 'sm' | 'md'; icon?: IconName } | { size: 'lg'; icon?: never };
  type Look =
    | { variant: 'primary'; tone?: 'neutral'; disabled?: false }
    | { variant?: 'secondary' | 'ghost'; tone?: 'neutral' | 'danger'; disabled?: boolean };
  type Props = Base & Sizing & Look;

  let {
    variant = 'secondary',
    tone = 'neutral',
    size = 'md',
    icon,
    kbd,
    loading = false,
    disabled = false,
    children,
    el = $bindable(null),
    class: klass = '',
    onclick,
    ...rest
  }: Props = $props();

  const ariaDisabled = $derived(rest['aria-disabled'] === 'true' || rest['aria-disabled'] === true);

  // 불러오는 중·aria-disabled 에서는 클릭을 여기서 막는다(포커스는 그대로 둔다)
  function handleClick(e: MouseEvent) {
    if (loading || ariaDisabled) {
      e.preventDefault();
      return;
    }
    (onclick as ((e: MouseEvent) => void) | null | undefined)?.(e);
  }

  // ---- 단추 밖 단축키 힌트(DC-08 ③, AD-29) ----
  // 단추 바로 뒤 형제(가장 가까운 단추가 자기 단추). 단추가 꺼지거나 막히거나 바쁘면 숨긴다(R08-2).
  // 막힘 숨김은 자리를 남긴다(visibility, data-blocked): 막힘이 풀리고 걸릴 때마다(파일 이름을 고치는 동안 검사가 돌아오기 전 등)
  // 줄 끝 정렬인 이웃 단추가 힌트 폭만큼 가로로 뛰지 않게 한다(M2b 리뷰 D2, app.md 구현 중 변경 153). 안 들어가는 폭에서만 자리째 뺀다(hidden)
  // 단추와 같은 줄에 온전히 들어가지 않으면 숨긴다: 줄을 넘기거나 부모 상자 밖으로 나가거나 단추 라벨을 감기게 하면 안 들어가는 것이다
  // 줄 높이(부모·그 위 한 단)를 늘려도 안 들어가는 것이다(바닥 줄 높이 불변, 툴팁·aria-keyshortcuts·도움말은 남는다). 잰 결과는 부모·단추 크기가 바뀔 때마다 다시 본다
  const blocked = $derived(disabled || loading || ariaDisabled);
  let hintEl: HTMLSpanElement | null = $state(null);
  let fits = $state(true);

  function measureFit(): boolean {
    const hint = hintEl;
    const btn = el;
    const parent = hint?.parentElement;
    if (!hint || !btn || !parent) return true;
    // 줄 높이: 부모(단추 줄)와 그 위 한 단(제목과 단추가 함께 놓인 머리 줄)의 높이가 힌트 때문에 늘면 안 된다(T08.6)
    const rows = [parent, parent.parentElement].filter((e): e is HTMLElement => e instanceof HTMLElement);
    hint.hidden = true;
    const bare = btn.getBoundingClientRect();
    const bareRows = rows.map((r) => r.getBoundingClientRect().height);
    hint.hidden = false;
    const rowsKept = rows.every((r, i) => r.getBoundingClientRect().height - bareRows[i] < 0.5);
    const b = btn.getBoundingClientRect();
    const h = hint.getBoundingClientRect();
    const ps = getComputedStyle(parent);
    const p = parent.getBoundingClientRect();
    const left = p.left + parseFloat(ps.paddingLeft) + parseFloat(ps.borderLeftWidth);
    const right = p.right - parseFloat(ps.paddingRight) - parseFloat(ps.borderRightWidth);
    const sameLine = h.top < b.bottom - 1 && h.bottom > b.top + 1;
    // 부모가 단추 묶음(카드 바닥 줄 .footer-actions처럼 힌트만큼 넓어지는 상자)이면 그 위 한 단의 상자 밖으로 나가는 것도 안 들어가는 것이다
    const outer = parent.parentElement?.getBoundingClientRect();
    const inside = h.left >= left - 0.5 && h.right <= right + 0.5 && (!outer || (h.left >= outer.left - 0.5 && h.right <= outer.right + 0.5));
    const labelKept = Math.abs(b.height - bare.height) < 0.5 && Math.abs(b.width - bare.width) < 0.5;
    // 힌트에 가장 가까운 단추가 자기 단추여야 한다(T08.5): 단추가 홀로 다음 줄로 접히면 힌트가 윗줄 다른 단추 바로 아래에 와
    // 그 단추의 단축키로 읽혔다(UI 개편 M20: [받기] → [다운로드]로 라벨이 길어져 320에서 생김, app.md 구현 중 변경 651 ⑭)
    const cx = (h.left + h.right) / 2;
    const cy = (h.top + h.bottom) / 2;
    const dist = (r: DOMRect) => Math.hypot(Math.max(r.left - cx, 0, cx - r.right), Math.max(r.top - cy, 0, cy - r.bottom));
    const own = dist(b);
    const nearestOwn = [...parent.querySelectorAll('button')].every((o) => o === btn || !(o.getBoundingClientRect().width > 0) || dist(o.getBoundingClientRect()) >= own);
    return sameLine && inside && labelKept && rowsKept && nearestOwn;
  }

  $effect(() => {
    const hint = hintEl;
    const btn = el;
    const parent = hint?.parentElement;
    // 막힌 동안에도 잰다: 막힌 채 열린 단추도 힌트 자리를 두므로 그 자리가 줄에 들어가는지 미리 알아야 한다
    if (!hint || !btn || !parent || typeof ResizeObserver === 'undefined') return;
    const check = () => {
      const ok = measureFit();
      hint.hidden = !ok;
      fits = ok;
    };
    const ro = new ResizeObserver(check);
    ro.observe(parent);
    ro.observe(btn);
    if (parent.parentElement) ro.observe(parent.parentElement);
    check();
    return () => ro.disconnect();
  });
</script>

<button
  bind:this={el}
  type="button"
  {...rest}
  class={[
    'btn',
    variant === 'primary' && 'btn-primary',
    variant === 'ghost' && 'btn-ghost',
    size === 'sm' && 'btn-sm',
    size === 'lg' && 'btn-lg',
    tone === 'danger' && 'tone-danger',
    klass,
  ]}
  {disabled}
  aria-busy={loading ? 'true' : undefined}
  aria-disabled={loading ? 'true' : rest['aria-disabled']}
  onclick={handleClick}
>
  <span class="btn-label">
    {#if icon}<Icon name={icon} size="sm" />{/if}
    {@render children()}
  </span>
  {#if loading}<Spinner size="sm" />{/if}
</button>
{#if kbd}
  <!-- 단축키 힌트는 보이기만 한다(aria-hidden): 단추 이름에 들어가지 않고(2.5.3), 알림은 단추의 aria-keyshortcuts가 맡는다 -->
  <span class="kbd-hint" aria-hidden="true" data-blocked={blocked ? '' : undefined} hidden={!fits} bind:this={hintEl}><Kbd>{textGlyphs(kbd)}</Kbd></span>
{/if}
