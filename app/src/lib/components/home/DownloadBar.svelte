<script lang="ts">
  // 아래 막대(계약 00 §1.3): 지금 급한 작업 한 줄 + [다운로드 n], 펼치면 다운로드 목록. 스크롤 영역(.main) 밖에 늘 붙어 있다.
  // 떠 있는 면이 아니라 세로 배치 안에서 자란다: 카드가 밑에 가리지 않는다. 치수는 styles/home.css.
  import { tick, untrack } from 'svelte';
  import type { JobDto, JobId, ProgressDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { keepSepWithPrev } from '../../format/display';
  import { sizeBaseOf } from '../../format/bytes';
  import {
    barView,
    blockCopyKey,
    failedCopy,
    isWaitingNetwork,
    jobActionLabel,
    jobBlock,
    jobButtons,
    jobSpeech,
    queueAhead,
    REQUEUE_ACTIONS,
    statusLine,
    statusParts,
    statusWord,
    type JobAction,
  } from '../../jobs';
  import { pickBarJob } from '../../jobs/barJob';
  import { afterDone } from '../../stores/afterDone.svelte';
  import { auth } from '../../stores/auth.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { ui } from '../../stores/ui.svelte';
  import { ETA_REFRESH_MS } from '../../timing';
  import CopyLabel from '../app/CopyLabel.svelte';
  import JobList from '../jobs/JobList.svelte';
  import Button from '../ui/Button.svelte';
  import { editable, firstControl, isImeKey } from '../ui/focus';
  import Icon from '../ui/Icon.svelte';
  import ProgressBar from '../ui/ProgressBar.svelte';
  import Thumb from '../ui/Thumb.svelte';

  const PANEL_ID = 'download-panel';

  let root: HTMLElement | null = $state(null);
  let toggleEl: HTMLButtonElement | null = $state(null);
  let actionEl: HTMLButtonElement | null = $state(null);

  const n = $derived(jobs.visibleCount);
  const shown = $derived(n > 0 && ui.view !== 'settings');

  // ───────── 어느 작업을 보이나 ─────────
  let hovered = $state(false);
  let focused = $state(false);
  let barId = $state<JobId | null>(null);
  /** 붙들고 있는 작업이 목록에서 빠져도 나갈 때까지 보일 마지막 모습 */
  let kept: { job: JobDto; progress: ProgressDto | null } | null = null;
  // 앞에 고른 것을 기억해야 하므로 $derived가 아니다
  $effect.pre(() => {
    const list = jobs.visible;
    const held = hovered || focused;
    barId = pickBarJob(list, untrack(() => barId), held);
    const job = barId === null ? undefined : jobs.get(barId);
    if (job) kept = { job, progress: jobs.state.progress.get(job.id) ?? null };
  });
  const seen = $derived.by(() => {
    if (barId === null) return null;
    const job = jobs.get(barId);
    return job ? { job, progress: jobs.state.progress.get(job.id) ?? null } : kept;
  });
  const job = $derived(seen?.job ?? null);
  const progress = $derived(seen?.progress ?? null);

  // ───────── 그 작업의 글과 동작 ─────────
  const block = $derived(job && jobBlock(job, auth.status));
  const cookiesAtFailure = $derived(job ? jobs.cookiesAtFailure.get(job.id) : undefined);
  const err = $derived(
    job?.status === 'failed'
      ? failedCopy(job, settings.cookiesEnabled, auth.status?.delegatedChannels.length ?? 0, settings.naverCookiesSaved, cookiesAtFailure)
      : null,
  );
  const bar = $derived(job && !err ? barView(job, progress, jobs.state.percent.get(job.id) ?? 0) : null);
  const waiting = $derived(!!job && isWaitingNetwork(job, progress));
  const recording = $derived(job?.playbackKind === 'live' && job.status === 'running' && !waiting);
  // 연결 대기 중에는 진행 이벤트가 없어도 경과 시간이 흐른다
  let now = $state(Date.now());
  $effect(() => {
    if (!waiting || !shown) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), ETA_REFRESH_MS);
    return () => clearInterval(timer);
  });
  const line = $derived.by(() => {
    if (!job) return '';
    if (block) return t(blockCopyKey(block));
    if (err) return err.title;
    return statusLine(
      statusParts(job, progress, {
        ahead: queueAhead(jobs.queueOrder, job.id, jobs.state.jobs),
        runStartedAt: jobs.runStartedAt.get(job.id) ?? null,
        base: sizeBaseOf(platform.os),
        waitingSince: jobs.waitingSince.get(job.id) ?? null,
        now: waiting ? now : undefined,
        calibrating: jobs.state.calib.has(job.id),
      }),
    );
  });
  const action = $derived(
    job
      ? (jobButtons(job, progress, settings.cookiesEnabled, block, settings.naverCookiesSaved, cookiesAtFailure).primary[0] ?? null)
      : null,
  );
  const label = $derived(action && jobActionLabel(action, platform.os));

  /** 누르기 시작한 때의 동작. 떼는 사이 그 자리의 동작이 바뀌었으면 실행하지 않는다 */
  let pressed: string | null = null;
  const keyOf = (a: JobAction | null) => `${barId}:${a}`;
  /** 뗄 때까지 기억한다. click은 뗌과 같은 태스크라 다음 그리기 앞에서 지우면 늦지 않다(UrlBar의 [취소]와 같은 방식) */
  const press = () => (pressed = keyOf(action));
  const release = () => requestAnimationFrame(() => (pressed = null));
  function pointerPress() {
    press();
    window.addEventListener('pointerup', release, { once: true });
    window.addEventListener('pointercancel', release, { once: true });
  }
  /** 단추를 누르는 키만: 지나가는 Tab을 기억하면 낭독기가 낸 click을 삼킨다 */
  function keyPress(e: KeyboardEvent) {
    if (!isImeKey(e) && !e.repeat && (e.key === ' ' || e.key === 'Enter')) press();
  }
  // 누른 단추가 할 일이 없어져 사라지면(멈추는 중·마무리 중) 초점은 옆의 [다운로드 n]으로
  $effect.pre(() => {
    void action;
    const el = untrack(() => actionEl);
    if (!el || document.activeElement !== el) return;
    void tick().then(() => {
      if (!el.isConnected && document.activeElement === document.body) toggleEl?.focus();
    });
  });
  function run(a: JobAction) {
    const changed = pressed !== null && pressed !== keyOf(a);
    pressed = null;
    if (!changed && job) void jobs.request(job.id, a);
  }

  // ───────── 펼친 면 ─────────
  // 초점이 막대나 면 안일 때만 Esc가 면을 접는다
  $effect(() => {
    if (!shown || !jobs.panelOpen) return;
    return ui.onEscape(() => {
      if (!root?.contains(document.activeElement)) return false;
      jobs.panelOpen = false;
      toggleEl?.focus();
      return true;
    });
  });
  // 안 보이는 곳의 오류가 되지 않게 펼친다
  $effect(() => {
    if (afterDone.failed) jobs.panelOpen = true;
  });
  // 비었다 돌아오면 접힌 채다
  $effect.pre(() => {
    if (n === 0) jobs.panelOpen = false;
  });

  // 막대가 사라지면서 초점이 body로 떨어지면 본문의 첫 조작 요소로, 없으면(채널 없는 빈 홈) [불러오기]로 옮긴다. 설정으로 간 것은 App이 옮긴다.
  // 글을 치는 칸은 건너뛴다: 거기서는 Mod+Z가 방금 지운 항목이 아니라 글을 되돌린다(ADR-0033)
  $effect.pre(() => {
    if (shown) return;
    const inside = untrack(() => root)?.contains(document.activeElement);
    hovered = focused = false;
    if (!inside || untrack(() => ui.view) === 'settings') return;
    void tick().then(() => {
      const a = document.activeElement;
      if (a && a !== document.body) return;
      const main = document.querySelector<HTMLElement>('.main');
      const to = (main && firstControl(main, editable)) ?? document.querySelector<HTMLElement>('form.urlbar button');
      to?.focus();
    });
  });
</script>

{#if shown && job}
  <section class="download-bar" aria-label={t('list.title')} bind:this={root}>
    {#if jobs.panelOpen}
      <div id={PANEL_ID} class="download-panel">
        <JobList />
        <!-- 낮은 창에서 토스트가 면을 덮는 동안(Toaster) 마지막 행을 토스트 위로 올릴 자리 -->
        {#if toasts.visible.length > 0 && toasts.lift < 0}<div class="bar-room" aria-hidden="true" style:--p="{toasts.height}px"></div>{/if}
      </div>
      <div class="bar-rule"></div>
    {/if}
    <!-- 이 줄에 포인터나 초점이 있는 동안은 다른 작업으로 바뀌지 않는다 -->
    <div
      class="bar-row"
      role="presentation"
      data-bar-job={job.id}
      onpointerenter={() => (hovered = true)}
      onpointerleave={() => (hovered = false)}
      onfocusin={() => (focused = true)}
      onfocusout={(e) => (focused = e.currentTarget.contains(e.relatedTarget as Node | null))}
    >
      <div class="bar-thumb"><Thumb src={job.thumb} kind={job.playbackKind === 'live' ? 'video' : 'image'} /></div>
      <div class="bar-text">
        <div class="bar-head">
          <p class="bar-name">
            {#if job.channelName}<span class="bar-channel">{job.channelName}</span>{' '}{/if}<span class="bar-title">{job.title}</span>
          </p>
          {#if bar?.percent}<span class="bar-pct num">{bar.percent}</span>{/if}
        </div>
        {#if bar}
          <ProgressBar
            value={bar.value}
            state={bar.state}
            valuetext={bar.valueText ?? undefined}
            label={jobSpeech(job.title, statusWord(job, progress), null)}
          />
        {/if}
        <p class="bar-line num" class:recording class:failed={err && !block}>{#if recording}<span class="bar-rec" aria-hidden="true"></span>{/if}{keepSepWithPrev(line)}</p>
      </div>
      <div class="bar-actions">
        {#if action && label}
          <Button
            variant={err ? 'secondary' : 'ghost'}
            aria-label={t('a11y.cardAction', { title: job.title, action: label })}
            data-action={action}
            loading={REQUEUE_ACTIONS.includes(action) && jobs.requeuing.has(job.id)}
            onpointerdown={pointerPress}
            onkeydown={keyPress}
            onkeyup={release}
            bind:el={actionEl}
            onclick={() => run(action)}
          >
            {#if action === 'copyReport'}<CopyLabel {label} copied={jobs.reportCopied.on && jobs.reportCopiedId === job.id} />{:else}{label}{/if}
          </Button>
        {/if}
        <Button
          variant={err ? 'ghost' : 'secondary'}
          class="bar-toggle"
          aria-expanded={jobs.panelOpen}
          aria-controls={PANEL_ID}
          onclick={() => (jobs.panelOpen = !jobs.panelOpen)}
          bind:el={toggleEl}
        >
          <span class="num">{t('bar.jobs', { n })}</span>
          <Icon name={jobs.panelOpen ? 'chevron-down' : 'chevron-up'} />
        </Button>
      </div>
    </div>
  </section>
{/if}
