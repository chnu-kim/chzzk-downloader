<script lang="ts">
  // 최근 영상(system/patterns.md §14.1, DC-30). 섹션 제목 + 그룹 상자. 행: 제목 + 둘째 줄 `{kind} · {date}` + [다시 열기].
  // 둘째 줄은 같은 이름의 회차를 구별한다. 옛 항목(종류 없음)은 둘째 줄이 없다. 비어 있으면 아무것도 그리지 않는다
  // (붙여넣기 힌트는 InputPanel의 상태 칸이 늘 한 줄 둔다).
  // 제목은 기본 배율에서 두 줄 + 끝 말줄임이고 실제로 잘렸을 때만 포인터 툴팁(title)으로 전체를 준다. 글자 크게·아주 크게에서는
  // 줄 제한이 풀려(.clamp-2, DC-86 86-4) 잘리지 않으므로 title도 없다. 불러오는 동안(busy)은 같은 자리에 남고 [다시 열기]만 막힌다
  import type { RecentVodDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { recentSecondLine } from '../../receive';
  import { RECENT_MAX } from '../../timing';
  import Button from '../ui/Button.svelte';
  import { clipTitle } from '../ui/clipTitle';
  import Icon from '../ui/Icon.svelte';
  import Surface from '../ui/Surface.svelte';

  interface Props {
    items: readonly RecentVodDto[];
    onreopen: (url: string) => void;
    /** 불러오는 중: [다시 열기]를 aria-disabled로 막는다(목록은 그대로) */
    busy?: boolean;
    /** 막힌 [다시 열기]가 aria-describedby로 가리킬 이유 요소 id(상태 칸) */
    busyReason?: string;
  }

  let { items, onreopen, busy = false, busyReason }: Props = $props();
  const shown = $derived(items.slice(0, RECENT_MAX));
</script>

{#if shown.length > 0}
  <section class="recent" aria-labelledby="recent-title">
    <h2 id="recent-title" class="section-title">{t('recent.title')}</h2>
    <Surface variant="group" role="list">
      {#each shown as item (item.url)}
        {@const name = item.title || item.url}
        {@const second = recentSecondLine(item)}
        <div class="row recent-row" role="listitem">
          <!-- 디자인 개편 R6: 행 앞 영상 아이콘 타일(장식, aria-hidden) -->
          <span class="recent-tile" aria-hidden="true"><Icon name="file-video" /></span>
          <div class="row-main">
            <span class="row-label recent-title clamp-2" use:clipTitle>{name}</span>
            {#if second}<span class="row-help">{second}</span>{/if}
          </div>
          <Button
            variant="ghost"
            size="sm"
            class="edge-end"
            aria-label={t('a11y.reopen', { title: name })}
            aria-disabled={busy ? 'true' : undefined}
            aria-describedby={busy ? busyReason : undefined}
            onclick={() => onreopen(item.url)}
          >
            {t('recent.reopen')}
          </Button>
        </div>
      {/each}
    </Surface>
  </section>
{/if}

<style>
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
