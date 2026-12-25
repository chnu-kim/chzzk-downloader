<script lang="ts">
  // 최근 영상(system/patterns.md §14.1, DC-30). 섹션 제목 + 그룹 상자. 행: 제목 + 둘째 줄 `{kind} · {date}` + [다시 열기].
  // 둘째 줄은 같은 이름의 회차를 구별한다. 옛 항목(종류 없음)은 둘째 줄이 없다. 비어 있으면 아무것도 그리지 않는다
  // (붙여넣기 힌트는 InputPanel의 상태 칸이 늘 한 줄 둔다).
  // 제목은 기본 배율에서 두 줄 + 끝 말줄임이고 실제로 잘렸을 때만 포인터 툴팁(title)으로 전체를 준다. 글자 크게·아주 크게에서는
  // 줄 제한이 풀려(.clamp-2, DC-86 86-4) 잘리지 않으므로 title도 없다. 불러오는 동안(busy)은 같은 자리에 남고 [다시 열기]만 막힌다
  import { tick } from 'svelte';
  import type { RecentVodDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { recentSecondLine } from '../../receive';
  import { RECENT_MAX } from '../../timing';
  import Button from '../ui/Button.svelte';
  import { clipTitle } from '../ui/clipTitle';
  import Icon from '../ui/Icon.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Surface from '../ui/Surface.svelte';

  interface Props {
    items: readonly RecentVodDto[];
    onreopen: (url: string) => void;
    /** 행의 [×]: 최근 영상에서 그 항목을 지운다(되돌리기 토스트, app.md 구현 중 변경 963) */
    onremove?: (url: string, title: string) => void;
    /** 마지막 행을 지워 절이 사라질 때: 포커스를 받을 곳(주소 칸)으로 옮긴다 */
    onemptied?: () => void;
    /** 불러오는 중: [다시 열기]를 aria-disabled로 막는다(목록은 그대로) */
    busy?: boolean;
    /** 막힌 [다시 열기]가 aria-describedby로 가리킬 이유 요소 id(상태 칸) */
    busyReason?: string;
  }

  let { items, onreopen, onremove, onemptied, busy = false, busyReason }: Props = $props();
  const shown = $derived(items.slice(0, RECENT_MAX));
  let listEl: HTMLElement | undefined = $state();

  /**
   * [×]로 지운 뒤 포커스가 body로 떨어지지 않게 한다. 갱신이 끝난 뒤(tick) 남은 행에서 같은 자리(없으면 마지막)의 [×]로,
   * 행이 모두 없어지면 onemptied(주소 칸). 그 사이 포커스가 이미 다른 곳으로 갔으면 건드리지 않는다
   */
  async function remove(i: number, url: string, title: string) {
    if (busy || !onremove) return;
    const hadFocus = listEl?.contains(document.activeElement) ?? false;
    onremove(url, title);
    if (!hadFocus) return;
    await tick();
    const active = document.activeElement;
    if (active && active !== document.body && document.contains(active)) return;
    const rest = listEl?.isConnected ? [...listEl.querySelectorAll<HTMLElement>('[data-remove]')] : [];
    const target = rest[Math.min(i, rest.length - 1)];
    if (target) target.focus();
    else onemptied?.();
  }
</script>

{#if shown.length > 0}
  <section class="recent" aria-labelledby="recent-title" bind:this={listEl}>
    <h2 id="recent-title" class="section-title">{t('recent.title')}</h2>
    <Surface variant="group" role="list">
      {#each shown as item, i (item.url)}
        {@const name = item.title || item.url}
        {@const second = recentSecondLine(item)}
        <div class="row recent-row" role="listitem">
          <!-- 디자인 개편 R6: 행 앞 영상 아이콘 타일(장식, aria-hidden) -->
          <span class="recent-tile" aria-hidden="true"><Icon name="file-video" /></span>
          <div class="row-main">
            <span class="row-label recent-title clamp-2" use:clipTitle>{name}</span>
            {#if second}<span class="row-help">{second}</span>{/if}
          </div>
          <!-- [다시 열기]와 [×]는 한 묶음으로 함께 줄을 바꾼다([×]만 다음 줄로 떨어지지 않게) -->
          <span class="recent-actions">
            <Button
              variant="ghost"
              size="sm"
              class={onremove ? undefined : 'edge-end'}
              aria-label={t('a11y.reopen', { title: name })}
              aria-disabled={busy ? 'true' : undefined}
              aria-describedby={busy ? busyReason : undefined}
              onclick={() => onreopen(item.url)}
            >
              {t('recent.reopen')}
            </Button>
            {#if onremove}
              <!-- 불러오는 동안은 [다시 열기]처럼 막는다(DC-30: 목록 자리·높이 불변) -->
              <IconButton
                class="edge-end"
                data-remove={item.url}
                size="sm"
                icon="x"
                label={t('a11y.removeRecent', { title: name })}
                aria-disabled={busy ? 'true' : undefined}
                aria-describedby={busy ? busyReason : undefined}
                onclick={() => void remove(i, item.url, name)}
              />
            {/if}
          </span>
        </div>
      {/each}
    </Surface>
  </section>
{/if}

<style>
  .recent-actions {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-4);
  }
  /* 힌트와 최근 영상 사이는 섹션 간격 24(= 형제 gap 8 + 16) */
  .recent-tile {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: var(--control-h-lg);
    height: var(--control-h-lg);
    border-radius: var(--radius-control);
    background: var(--surface-2);
    color: var(--fg-muted);
  }
  @media (forced-colors: active) {
    .recent-tile {
      border: 1px solid CanvasText;
    }
  }
  .recent {
    margin-top: var(--space-16);
  }
  .section-title {
    margin: 0 0 var(--gap-label);
    color: var(--fg);
    font-size: var(--text-body);
    line-height: var(--leading-body);
    font-weight: var(--weight-strong);
  }
  /* 첫·끝 행의 바깥 모서리는 그룹 상자와 같이 둥글어야 hover 면이 상자 밖으로 나오지 않는다 */
  .recent-row:first-child {
    border-top-left-radius: var(--radius-group);
    border-top-right-radius: var(--radius-group);
  }
  .recent-row:last-child {
    border-bottom-left-radius: var(--radius-group);
    border-bottom-right-radius: var(--radius-group);
  }
  .recent-row:hover {
    background: var(--surface-2);
  }
  .recent-row:active {
    background: var(--surface-pressed);
  }
</style>
