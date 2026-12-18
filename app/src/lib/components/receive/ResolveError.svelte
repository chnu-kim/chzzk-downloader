<script lang="ts">
  // 불러오기 실패. 문구와 동작은 errorCopy. 알림은 Notice 하나(components.md §2.12), 입력줄 바로 아래(patterns.md §6.1).
  import type { AppError } from '../../bindings';
  import { actionLabel, errorCopy, errorTone, type ActionId } from '../../copy/errors';
  import ErrorDetails from '../app/ErrorDetails.svelte';
  import Notice from '../ui/Notice.svelte';
  import { noticeHelp } from '../../help';

  interface Props {
    error: AppError;
    cookiesEnabled: boolean;
    naverCookiesSaved?: boolean;
    /** 실패했을 때 쿠키를 보냈는가(없으면 지금 설정) */
    cookiesAtFailure?: boolean;
    onaction: (a: ActionId) => void;
    /** [문제 보고용 정보 복사]에 성공해 라벨이 "복사했어요"인 동안 참(토스트 없음, DC-16) */
    reportCopied?: boolean;
  }

  let { error, cookiesEnabled, naverCookiesSaved = false, cookiesAtFailure, onaction, reportCopied = false }: Props = $props();
  const copy = $derived(errorCopy(error, { place: 'resolve', cookiesEnabled, naverCookiesSaved, cookiesAtFailure }));
  // 35-R2(DC-35): 카드 밖 불러오기 오류는 모든 코드에서 ✕ 하나로 닫는다. 글자 [닫기](`close`)는 그리지 않고 나머지 동작은 모두 그린다(35-R1)
  const actions = $derived(
    copy.actions
      .filter((a) => a !== 'close')
      .map((a) => ({
        id: a,
        label: actionLabel(a),
        ...(a === 'copyReport' ? { copied: reportCopied } : {}),
        onclick: () => onaction(a),
      })),
  );
</script>

<!-- 오류 알림 자리. 주소 칸은 이 알림을 품은 상태 칸 전체(URL_STATUS_SLOT_ID)를 aria-describedby로 가리킨다(DC-18 ③) -->
<div id="resolve-error">
  <Notice tone={errorTone(error.code)} title={copy.title} {actions} onclose={() => onaction('close')} help={noticeHelp(copy.helpId)} details={copy.detail ? errorDetails : undefined}>
    {#if copy.body}<p class="line">{copy.body}</p>{/if}
  </Notice>
</div>

{#snippet errorDetails()}<ErrorDetails detail={copy.detail ?? ''} />{/snippet}

<style>
  .line {
    margin: 0;
  }
</style>
