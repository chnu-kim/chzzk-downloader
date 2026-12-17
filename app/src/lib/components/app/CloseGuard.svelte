<script lang="ts">
  // D1 창 닫기 확인(§8.8). Rust가 받는 중인 작업이 있을 때 창 닫기·Cmd+Q를 막고 `close-requested`를 보내면 띄운다.
  // 오른쪽(primary, 첫 포커스)은 안전한 쪽 [계속 받기], 왼쪽(secondary)이 실행 쪽 [닫기]다(components.md §2.8).
  // [닫기]는 `quit`(받는 중인 작업을 멈춰 저장하고 종료)이고 한 번만 누를 수 있다(진행 중 loading).
  // 종료 중에는 keep()이 막는다(눌러도 되돌릴 수 없는데 살아 있는 버튼으로 보이지 않게).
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
  let quitting = $state(false);
  /** 받는 중인 생방송 수: 있으면 닫을 때 그 녹화는 일시정지가 아니라 받은 만큼 저장하고 끝난다(ADR-0025) */
  const liveCount = $derived(
    [...jobs.state.jobs.values()].filter(
      (j) => j.playbackKind === 'live' && (j.status === 'running' || j.status === 'pausing'),
    ).length,
  );
  const hasLive = $derived(liveCount > 0);
  /** 받는 중인 것이 전부 생방송이면 "나머지는 일시정지돼요"가 거짓이다. 프런트 상태가 셸 수보다 늦을 수 있어 `>=`(D5와 같은 셈) */
  const allLive = $derived(liveCount > 0 && liveCount >= running);

  onMount(() => {
    let off: (() => void) | null = null;
    let gone = false;
    // 열려 있는 동안 다시 오면(작업 수가 바뀌었을 수 있다) 수만 고친다
    void api
      .onCloseRequested((n) => {
        running = n;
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
  title={t(hasLive ? 'dialog.closeLive.title' : 'dialog.close.title')}
  body={t(allLive ? 'dialog.closeLive.allBody' : hasLive ? 'dialog.closeLive.body' : 'dialog.close.body', { n: running })}
  onclose={keep}
  primary={{ id: 'keep', label: t('dialog.cancel.keepRunning'), onclick: keep }}
  secondary={{ id: 'confirm', label: t(hasLive ? 'dialog.closeLive.confirm' : 'dialog.close.confirm'), loading: quitting, onclick: () => void quit() }}
/>
