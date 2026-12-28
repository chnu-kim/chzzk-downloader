<script lang="ts">
  // D9 카운트다운(f6 DC-F6.13, patterns.md §5.2, UI 개편 DC-67 67.1·DC-73). 셸이 열어 달라고 하면(`pending`) 대기열에 들어가고,
  // 맨 앞에서 실제로 보이는 동안만 셸이 30초를 센다(보고는 `afterDone.report`). 앱이 스스로 연 대화상자라 첫 포커스 링이 보인다(DC-09 09.4).
  // 오른쪽 채움 = [켜 두기](역할 [취소], 실행을 막는 안전한 쪽 = Enter = 첫 포커스), 왼쪽 neutral = [더 기다리기](역할 [연장]). Esc = [켜 두기].
  // 본문 남은 초는 라이브 영역이 아니다: 낭독은 C-f6-15 시점에만 상주 영역이 한다(afterDone.ts `AfterDoneAnnouncer`)
  import { d9BodyKey, d9Op, d9Remaining, d9TitleKey, D9_KIND } from '../../afterDone';
  import type { PowerOpDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { formatSpan } from '../../format/duration';
  import { afterDone } from '../../stores/afterDone.svelte';
  import Dialog from '../ui/Dialog.svelte';
  import { dialogFront } from '../ui/dialogQueue.svelte';

  const op = $derived(d9Op(afterDone.dto));
  // 닫히는 동안(퇴장 모션)에도 제목·본문이 비지 않게 마지막 동작을 기억한다
  let lastOp: PowerOpDto = $state('shutDown');
  $effect.pre(() => {
    if (op) lastOp = op;
  });
  const remaining = $derived(d9Remaining(afterDone.dto));

  // 보인 시간 보고(DC-73): 열려 있고 대기열 맨 앞이 D9일 때만 true
  $effect(() => {
    afterDone.report(op != null && dialogFront.kind === D9_KIND);
  });
  $effect(() => () => afterDone.report(false));
</script>

<Dialog
  open={op != null}
  kind={D9_KIND}
  opener="app"
  title={t(d9TitleKey(lastOp))}
  onclose={() => afterDone.cancel()}
  primary={{ id: 'keep', label: t('dialog.afterDone.keep'), onclick: () => afterDone.cancel() }}
  secondary={{ id: 'extend', label: t('dialog.afterDone.extend'), onclick: () => afterDone.extend() }}
>
  <p>{t(d9BodyKey(lastOp), { time: formatSpan(remaining) })}</p>
</Dialog>
