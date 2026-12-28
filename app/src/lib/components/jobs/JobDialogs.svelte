<script lang="ts">
  // 작업의 확인 창 셋(취소·녹화 마치기·덮어쓰기). 아래 막대와 펼친 목록이 함께 연다: 면을 접어도 창은 남는다.
  import { tick, untrack } from 'svelte';
  import type { JobId } from '../../bindings';
  import { t } from '../../copy/ko';
  import { jobs } from '../../stores/jobs.svelte';
  import { ui } from '../../stores/ui.svelte';
  import OverwriteDialog from '../app/OverwriteDialog.svelte';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';

  /** 녹화 확인이 열려 있는 동안의 작업과 그 자리. 저절로 닫힐 때는 store가 stopConfirm을 먼저 비우므로 열려 있을 때 잡아 둔다 */
  let stopFocus: { id: JobId; index: number } | null = null;
  $effect(() => {
    const c = jobs.stopConfirm;
    if (c) stopFocus = { id: c.id, index: untrack(() => jobs.order.indexOf(c.id)) };
  });

  /** 녹화 확인을 연 단추가 사라졌을 때(방송이 끝남): 그 행 → 이웃 행 → [다운로드 n] → 목록 제목 */
  async function returnFromStopConfirm() {
    const s = stopFocus;
    stopFocus = null;
    if (!s) return;
    await tick();
    const order = jobs.order;
    const id = order.includes(s.id) ? s.id : order[Math.min(Math.max(s.index, 0), order.length - 1)];
    const el =
      document.querySelector<HTMLElement>(`article[data-job-id="${id}"]`) ??
      document.querySelector<HTMLElement>('[aria-controls="download-panel"]') ??
      document.querySelector<HTMLElement>('.list-title');
    el?.focus();
    el?.scrollIntoView?.({ block: 'nearest' });
  }

  // 열린 채 설정으로 가면(Mod+,) 돌아왔을 때 다시 뜨지 않게 닫는다
  $effect(() => {
    if (ui.view !== 'settings') return;
    untrack(() => {
      jobs.cancelConfirm();
      jobs.cancelStopConfirm();
      jobs.cancelOverwrite();
    });
  });
</script>

<!-- D2: 생방송 분기는 제목·유지 단추가 '녹화'다(UI 개편 DC-26 ②, C-26-4·C-26-6) -->
<ConfirmDialog
  open={jobs.confirm != null}
  title={t(jobs.confirm?.live ? 'dialog.cancel.live.title' : 'dialog.cancel.title')}
  target={jobs.confirm?.title ?? ''}
  body={t(jobs.confirm?.live ? 'dialog.cancel.live.body' : 'dialog.cancel.body', { size: jobs.confirmSize })}
  onclose={() => jobs.cancelConfirm()}
  primary={{
    id: 'back',
    label: t(jobs.confirm?.running === false ? 'dialog.cancel.keepPaused' : jobs.confirm?.live ? 'dialog.cancel.live.keepRunning' : 'dialog.cancel.keepRunning'),
    onclick: () => jobs.cancelConfirm(),
  }}
  secondary={{ id: 'confirm', label: t('dialog.cancel.confirm'), tone: 'danger', onclick: () => void jobs.confirmRemove() }}
/>

<ConfirmDialog
  open={jobs.stopConfirm != null}
  title={t('dialog.stopLive.title')}
  target={jobs.stopConfirm?.title ?? ''}
  body={t('dialog.stopLive.body', { size: jobs.stopConfirmSize })}
  onclose={() => jobs.cancelStopConfirm()}
  returnFocus={() => void returnFromStopConfirm()}
  primary={{ id: 'keep', label: t('dialog.cancel.live.keepRunning'), onclick: () => jobs.cancelStopConfirm() }}
  secondary={{ id: 'confirm', label: t('action.stopRecording'), onclick: () => void jobs.confirmStop() }}
/>

<OverwriteDialog
  open={jobs.overwrite != null}
  name={jobs.overwrite?.name ?? ''}
  onconfirm={() => void jobs.confirmOverwrite()}
  onclose={() => jobs.cancelOverwrite()}
/>
