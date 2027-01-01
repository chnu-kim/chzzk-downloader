<script lang="ts">
  // 위 막대의 다운로드 단추와 그 아래 뜨는 목록(patterns.md §2.4, ADR-0812). 목록에 작업이 있을 때만 보인다. 치수는 styles/home.css.
  // 단추의 고리 = 받는 중인 작업들의 평균 진행. 점 = 목록을 닫은 사이 끝났거나(강조색) 끝나지 못한 작업이 있다(빨강).
  // 색과 고리는 보조다: 같은 내용이 단추 이름에 글로 있다.
  import { tick, untrack } from 'svelte';
  import { t } from '../../copy/ko';
  import { barView, downloadsLabel } from '../../jobs';
  import { afterDone } from '../../stores/afterDone.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { ui } from '../../stores/ui.svelte';
  import { editable, enterMotion, firstControl } from '../ui/focus';
  import IconButton from '../ui/IconButton.svelte';
  import JobList from './JobList.svelte';

  const PANEL_ID = 'download-panel';
  /** 눌러도 목록을 닫지 않는 곳: 목록의 동작이 띄운 것들(되돌리기 토스트·확인 창) */
  const KEEPS_OPEN = '.toaster, dialog, [role="dialog"], [role="alertdialog"]';

  let el: HTMLButtonElement | null = $state(null);
  let panel: HTMLElement | null = $state(null);

  const n = $derived(jobs.visibleCount);
  const shown = $derived(n > 0 && ui.view !== 'settings');
  const open = $derived(shown && jobs.panelOpen);

  const running = $derived(jobs.visible.filter((j) => j.status === 'running' || j.status === 'pausing'));
  /** 0~100. 값을 아는 작업이 없으면 null(고리 바탕만) */
  const percent = $derived.by(() => {
    const known = running
      .map((j) => barView(j, jobs.state.progress.get(j.id) ?? null, jobs.state.percent.get(j.id) ?? 0)?.value)
      .filter((v): v is number => typeof v === 'number');
    return known.length > 0 ? known.reduce((a, b) => a + b, 0) / known.length : null;
  });
  const failed = $derived(jobs.visible.some((j) => j.status === 'failed'));
  const label = $derived(downloadsLabel(n, jobs.groups));

  function close(back: boolean) {
    jobs.panelOpen = false;
    if (back) el?.focus();
  }

  $effect(() => {
    if (open) jobs.unseenDone = false;
  });
  // 설정으로 갔거나 비었다 돌아오면 닫힌 채다
  $effect.pre(() => {
    if (!shown) jobs.panelOpen = false;
  });
  // 안 보이는 곳의 오류가 되지 않게 연다
  $effect(() => {
    if (afterDone.failed) jobs.panelOpen = true;
  });

  $effect(() => {
    if (!open) return;
    const own = (x: EventTarget | null) => x instanceof Element && (panel?.contains(x) || el?.contains(x) || x.closest(KEEPS_OPEN) !== null);
    const onDown = (e: PointerEvent) => {
      if (!own(e.target)) close(false);
    };
    // 탭 키로 나가면 닫는다: 목록이 초점 받은 것을 가리지 않게
    const onFocus = (e: FocusEvent) => {
      if (!own(e.target)) close(false);
    };
    // 주소를 끌어오면 놓는 자리를 가리지 않게 비킨다. 목록의 파일을 창 밖으로 끄는 동안에는 그대로 둔다(fileDrag.ts)
    const onDrag = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) close(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('focusin', onFocus);
    window.addEventListener('dragenter', onDrag, true);
    const offEscape = ui.onEscape(() => {
      const at = document.activeElement;
      if (at && at !== document.body && !own(at)) return false;
      close(true);
      return true;
    });
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('focusin', onFocus);
      window.removeEventListener('dragenter', onDrag, true);
      offEscape();
    };
  });

  // 목록이 비어 단추째 사라지면서 초점이 body로 떨어지면 본문의 첫 조작 요소로, 없으면 [불러오기]로 옮긴다. 설정으로 간 것은 App이 옮긴다.
  // 글을 치는 칸은 건너뛴다: 거기서는 Mod+Z가 방금 지운 항목이 아니라 글을 되돌린다(ADR-0033)
  $effect.pre(() => {
    if (shown) return;
    const at = document.activeElement;
    const inside = untrack(() => panel?.contains(at) || el?.contains(at));
    if (!inside || untrack(() => ui.view) === 'settings') return;
    void tick().then(() => {
      const a = document.activeElement;
      if (a && a !== document.body) return;
      const main = document.querySelector<HTMLElement>('.main');
      const to = (main && firstControl(main, editable)) ?? document.querySelector<HTMLElement>('form.urlbar button');
      to?.focus();
    });
  });

  /** 위 막대는 좁은 창에서 두 줄이 된다: 목록이 시작하는 높이를 재서 창 안에 남는 만큼만 쓴다 */
  let top = $state(0);
  let winH = $state(0);
  /** 목록이 줄어들 수 있는 가장 낮은 높이(머리·바닥 줄과 행 하나) */
  const MIN_H = 240;
  /** 토스트가 뜨면 그 위에서 끝난다: [되돌리기]와 바닥 줄이 서로 덮지 않는다. 낮은 창이라 자리가 없으면 줄이지 않고 토스트 아래에 깔린다 */
  const clear = $derived(winH - top - toasts.height >= MIN_H);
  function arrive(node: HTMLElement) {
    const measure = () => {
      top = Math.ceil(node.closest('.topbar')?.getBoundingClientRect().bottom ?? 0);
      winH = window.innerHeight;
    };
    measure();
    window.addEventListener('resize', measure);
    const stop = enterMotion(node);
    return () => {
      window.removeEventListener('resize', measure);
      stop();
    };
  }
</script>

{#if shown}
  <span class="download-toggle">
    <IconButton
      bind:el
      icon="download"
      {label}
      hint={t('list.title')}
      aria-expanded={open}
      aria-controls={PANEL_ID}
      onclick={() => (jobs.panelOpen = !jobs.panelOpen)}
    />
    {#if running.length > 0}
      <span class="download-ring" aria-hidden="true" style:--p={percent ?? 0}></span>
    {/if}
    {#if failed || jobs.unseenDone}<span class={['download-dot', { failed }]} aria-hidden="true"></span>{/if}
  </span>
  {#if open}
    <section id={PANEL_ID} class={['download-panel', clear ? 'layer-menu' : 'layer-drop']} aria-label={t('list.title')} style:--p="{top + (clear ? toasts.height : 0)}px" bind:this={panel} {@attach arrive}>
      <JobList onempty={() => el?.focus()} />
    </section>
  {/if}
{/if}
