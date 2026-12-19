<script lang="ts">
  // D1 창 닫기 확인(§8.8). Rust가 받는 중인 작업이나 아직 시각 안 온 예약이 있을 때 창 닫기·Cmd+Q를 막고 `close-requested`를 보내면 띄운다.
  // 오른쪽(primary, 첫 포커스)은 안전한 쪽 [다운로드 계속](생방송만이면 [녹화 계속]), 왼쪽(secondary)이 실행 쪽 [닫기]다(components.md §2.8).
  // [닫기]는 `quit`(받는 중인 작업을 멈춰 저장하고 종료)이고 한 번만 누를 수 있다(진행 중 loading).
  // 종료 중에는 keep()이 막는다(눌러도 되돌릴 수 없는데 살아 있는 버튼으로 보이지 않게).
  // 받는 중이 0이고 아직 시각 안 온 예약만 있으면 같은 D1 형식의 예약 판이다(f7 DC-F7.8): 오른쪽 채움 = 첫 포커스 = Enter·Esc =
  // [창 열어 두기], 왼쪽 [닫기]는 회색 테두리, "다시 묻지 않기" 없음. 받는 중과 예약이 함께면 보통 D1 하나다.
  import { onMount } from 'svelte';
  import * as api from '../../api';
  import type { AppError } from '../../bindings';
  import { errorCopy } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { jobs } from '../../stores/jobs.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { QUIT_FLUSH_MS } from '../../timing';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';

  let open = $state(false);
  let running = $state(0);
  /** 아직 시각이 오지 않은 예약 수(셸이 함께 보낸다) */
  let scheduled = $state(0);
  /** 프런트가 아는 받는 중(running·pausing, 셸 `busy`와 같은 셈) 수 */
  const busyNow = $derived(
    [...jobs.state.jobs.values()].filter((j) => j.status === 'running' || j.status === 'pausing').length,
  );
  /**
   * 판을 고르고 본문 {n}에 쓰는 받는 중 수. 셸은 닫기 요청 때만 수를 보내므로, 예약 판이 열린 채 예약 시각이 와서
   * 작업이 시작되면(셸 1초 틱 → pump, close-requested는 다시 오지 않는다) 프런트 상태로 보통 D1로 바꾼다
   * (DC-F7.8 "받는 중과 함께면 D1 하나": [닫기]가 그 작업을 일시정지하는데 예약 판 문구로 묻지 않게).
   * 셸이 1 이상을 보냈으면 그 수를 그대로 쓴다(프런트 상태가 늦을 수 있다, 아래 allLive와 같은 이유)
   */
  const runningShown = $derived(running > 0 ? running : busyNow);
  /** 받는 중이 없고 예약만 남았다: 예약 판 */
  const scheduledOnly = $derived(runningShown === 0 && scheduled > 0);
  let quitting = $state(false);
  /** 받는 중인 생방송 수: 있으면 닫을 때 그 녹화는 일시정지가 아니라 받은 만큼 저장하고 끝난다(ADR-0025) */
  const liveCount = $derived(
    [...jobs.state.jobs.values()].filter(
      (j) => j.playbackKind === 'live' && (j.status === 'running' || j.status === 'pausing'),
    ).length,
  );
  const hasLive = $derived(liveCount > 0);
  /** 받는 중인 것이 전부 생방송이면 "나머지는 일시정지돼요"가 거짓이다. 프런트 상태가 셸 수보다 늦을 수 있어 `>=`(D5와 같은 셈) */
  const allLive = $derived(liveCount > 0 && liveCount >= runningShown);

  onMount(() => {
    let off: (() => void) | null = null;
    let gone = false;
    // 열려 있는 동안 다시 오면(작업 수가 바뀌었을 수 있다) 수만 고친다
    void api
      .onCloseRequested((n, s) => {
        running = n;
        scheduled = s;
        open = true;
      })
      .then((f) => {
        if (gone) f();
        else off = f;
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  });

  function keep() {
    if (quitting) return;
    open = false;
  }

  async function flushToasts() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cap = new Promise<void>((r) => (timer = setTimeout(r, QUIT_FLUSH_MS)));
    try {
      await Promise.race([toasts.clear(), cap]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function quit() {
    if (quitting) return;
    quitting = true;
    try {
      // 남은 되돌리기 토스트(작업 목록의 sticky, 아직 시간이 남은 편집자 내보내기 등)의 지연 삭제를 먼저 확정하고
      // 그 요청이 끝날 때까지 기다린다(아니면 종료가 요청보다 먼저라 지운 항목이 다시 나온다, ADR-0033).
      // 실패해도 종료는 한다. 끝나지 않는 요청(네트워크)에 종료가 묶이지 않게 QUIT_FLUSH_MS를 넘기면 그냥 간다
      await flushToasts();
      await api.quit();
      // 정상이면 Rust가 앱을 끝낸다. 이미 종료 중이었으면 아무 일도 없이 돌아온다(그쪽이 끝낸다).
    } catch (e) {
      quitting = false;
      open = false;
      toasts.push(errorCopy(e as AppError, { place: 'other' }).title, 'danger');
    }
  }
</script>

<ConfirmDialog
  {open}
  opener="app"
  title={t(scheduledOnly ? 'dialog.closeScheduled.title' : hasLive ? 'dialog.closeLive.title' : 'dialog.close.title')}
  body={scheduledOnly
    ? t('dialog.closeScheduled.body', { n: scheduled })
    : t(allLive ? 'dialog.closeLive.allBody' : hasLive ? 'dialog.closeLive.body' : 'dialog.close.body', { n: runningShown })}
  onclose={keep}
  primary={{ id: 'keep', label: t(scheduledOnly ? 'dialog.closeScheduled.keep' : allLive ? 'dialog.cancel.live.keepRunning' : 'dialog.cancel.keepRunning'), onclick: keep }}
  secondary={{
    id: 'confirm',
    label: t(scheduledOnly ? 'common.close' : hasLive ? 'dialog.closeLive.confirm' : 'dialog.close.confirm'),
    loading: quitting,
    onclick: () => void quit(),
  }}
/>
