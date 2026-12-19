<script lang="ts">
  // 설정 화면 컨트롤의 저장 실패(설정 파일을 못 씀, UI 개편 DC-87 87-2·87-3) 한 모양: 그 행 바로 아래 칸 안 Notice(inline danger,
  // role=alert). 화면 전체 1개라(settings.rowFailure) `row`가 지금 실패한 행일 때만 그린다. 동작은 [설정 폴더 열기]와 자세히뿐이고
  // [다시 시도]·[✕]가 없다(같은 컨트롤을 다시 조작한다, DC-35 R2 칸 안 Notice 닫기 없음). 다음 저장 성공·설정 화면 떠남에 사라진다.
  import * as api from '../../api';
  import { errorCopy } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { settings } from '../../stores/settings.svelte';
  import ErrorDetails from '../app/ErrorDetails.svelte';
  import Notice from '../ui/Notice.svelte';

  /** `bare`: 여백·선 없는 칸(부른 쪽이 자리·여백을 갖는다: 파일 이름 규칙 행의 마지막 자식) */
  let { row, bare = false }: { row: string; bare?: boolean } = $props();

  const failure = $derived(settings.rowFailure?.row === row ? settings.rowFailure.error : null);
  const copy = $derived(failure ? errorCopy(failure, { place: 'other' }) : null);
  /**
   * 나타나면 가장 가까운 쪽으로 보이게 한다(T87.11: 받기 그룹 마지막 행처럼 창 아래쪽 행의 실패도 Notice 윗변이 뷰포트 안).
   * 포커스는 옮기지 않고(조작한 컨트롤에 남는다) 그 컨트롤이 보이는 것이 먼저다. scrollIntoView는 .main의 scroll-padding(고정 줄)을 지킨다
   */
  function reveal(el: HTMLElement) {
    queueMicrotask(() => {
      el.scrollIntoView?.({ block: 'nearest' });
      // 창이 Notice보다 낮으면(아주 크게 320×231) 조작한 컨트롤이 밀려 나간다: 포커스가 보이는 쪽이 먼저다(WCAG 2.4.11)
      const f = document.activeElement;
      if (f instanceof HTMLElement && f !== document.body) f.scrollIntoView?.({ block: 'nearest' });
    });
  }
  const actions = [{ id: 'openConfig', label: t('common.openConfigFolder'), onclick: () => void api.openAppFolder('config').catch(() => {}) }];
</script>

{#snippet notice()}
  <Notice variant="inline" tone="danger" title={copy?.title} {actions} details={copy?.detail ? errorDetails : undefined} data-save-failed={row}>
    {#if copy?.body}<p class="line">{copy.body}</p>{/if}
  </Notice>
{/snippet}

{#if copy}
  <div class={bare ? undefined : 'save-failed'} {@attach reveal}>{@render notice()}</div>
{/if}

{#snippet errorDetails()}<ErrorDetails detail={copy?.detail ?? ''} />{/snippet}

<style>
  /* 설정 그룹 안 행 바로 아래: 행과 같은 좌우 안쪽 여백(12), 행과 사이 선 없이 붙고 다음 행과는 선으로 나뉜다
     (그룹의 행 사이 선 .row + .row는 이 칸이 끼면 걸리지 않아 여기서 아래 선을 긋는다) */
  .save-failed {
    padding: 0 var(--space-12) var(--space-12);
  }
  .save-failed:not(:last-child) {
    border-bottom: 1px solid var(--separator);
  }
  .line {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>
