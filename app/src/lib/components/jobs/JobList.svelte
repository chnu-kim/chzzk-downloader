<script lang="ts">
  // 다운로드 목록(docs/design/system/patterns.md §2.4·§3·§4·§14.3): 머리(고르기) · 그룹 · 행 · 바닥(모두 마친 뒤 동작). 위 막대 단추 아래 뜨는 면 안에 있다(DownloadButton).
  // 작업이 없으면 단추째 없으므로 빈 상태가 없다. 확인 창은 JobDialogs가 그린다(면을 닫아도 남는다).
  // 키보드: 행 사이 위·아래(roving tabindex), Space 일시정지·이어받기, Enter 기본 동작, Delete 지우기·취소(§8 단축키).
  import { tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { JobDto, JobId } from '../../bindings';
  import { t } from '../../copy/ko';
  import { formatCount } from '../../format/duration';
  import {
    deleteAction,
    enterAction,
    FOLD_PREVIEW_COUNT,
    hiddenCount,
    jobBlock,
    jobButtons,
    queueAhead,
    retryable,
    spaceAction,
    type JobAction,
  } from '../../jobs';
  import { afterDoneFailedKey, afterDoneStatusKey } from '../../afterDone';
  import { afterDoneReasonText } from '../../platform';
  import { RangePicker } from '../../pickRange';
  import { rateWindowActive, rateWindowNote } from '../../rateWindow';
  import { afterDone } from '../../stores/afterDone.svelte';
  import { auth } from '../../stores/auth.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { power } from '../../stores/power.svelte';
  import { settings } from '../../stores/settings.svelte';
  import Button from '../ui/Button.svelte';
  import Checkbox from '../ui/Checkbox.svelte';
  import Disclosure from '../ui/Disclosure.svelte';
  import Notice from '../ui/Notice.svelte';
  import { isImeKey } from '../ui/focus';
  import { modalLayerDepth } from '../ui/modalLayer';
  import { localOffsetMin } from '../../when';
  import AfterDoneControl from './AfterDoneControl.svelte';
  import JobItem from './JobItem.svelte';

  interface Props {
    /** 고른 것을 지운 뒤 초점을 둘 행이 없다 */
    onempty?: () => void;
  }
  let { onempty }: Props = $props();

  const uid = $props.id();

  // ───────── 고르기 ─────────
  // 고를 수 있는 것은 확인 없이 목록에서만 빠지는 작업이다(jobs.selectable). 받는 중이거나 받은 부분이 남은 것은 행에서 하나씩 다룬다.
  // 목록을 닫으면 고른 것도 사라진다
  const picked = new SvelteSet<JobId>();
  const canPick = $derived(new Set(jobs.selectable));
  const chosen = $derived(jobs.selectable.filter((id) => picked.has(id)));
  const all = $derived(chosen.length > 0 && chosen.length === canPick.size);

  function pickAll(on: boolean) {
    picked.clear();
    if (on) for (const id of jobs.selectable) picked.add(id);
  }
  const ranges = new RangePicker<JobId>();
  const pick = (id: JobId, on: boolean, range: boolean) =>
    ranges.pick(
      picked,
      jobs.order.filter((x) => canPick.has(x)),
      id,
      on,
      range,
    );
  // 고른 줄을 끌면 고른 것 가운데 파일이 있는 것이 함께 나간다(내 파일과 같다)
  const movable = $derived(
    chosen.filter((id) => {
      const j = jobs.state.jobs.get(id);
      return j?.status === 'completed' && !j.missing;
    }),
  );
  const dragged = (id: JobId) => (movable.includes(id) ? movable : [id]);

  async function removePicked() {
    jobs.removeSelected(chosen);
    picked.clear();
    await tick();
    const next = tabbableId;
    if (next !== null) focusItem(next);
    else onempty?.();
  }

  let listEl: HTMLElement | null = $state(null);
  let headingEl: HTMLHeadingElement | null = $state(null);
  /** 목록 안에서 마지막으로 포커스를 가진 행과 그 자리(지워지면 이웃으로 옮긴다) */
  let focusedId: JobId | null = $state(null);
  let focusedIndex = 0;
  /** 행 안에서 마지막으로 포커스를 받은 실제 요소(article 또는 안쪽 버튼). 이것이 DOM에서 빠졌는지로 "다시 그려져 잃음"을 안다 */
  let lastFocusedEl: Element | null = null;
  /** 사용자가 목록을 스스로 떠났다(포인터로 빈 곳을 눌러 body로 갔다). 다음 행 포커스 때 지운다. 이때는 포커스를 되돌리지 않는다 */
  let leftList = false;

  // 시간대별 속도 제한이 지금 합계 상한이다(f7 DC-F7.3): 받는 중 그룹 머리 옆 한 줄. 생방송은 제한 밖이라(Throttles 없음)
  // 받는 중이 생방송뿐이면 쓰이는 제한이 없어 보이지 않는다
  const windowActive = $derived(rateWindowActive(settings.dto?.rateWindow, clock.now, localOffsetMin()));
  const throttled = (list: readonly JobDto[]) => list.some((j) => j.playbackKind !== 'live');

  const tabbableId = $derived(
    focusedId != null && jobs.order.includes(focusedId) ? focusedId : (jobs.order[0] ?? null),
  );

  function itemEl(id: JobId): HTMLElement | null {
    return listEl?.querySelector<HTMLElement>(`[data-job-id="${id}"]`) ?? null;
  }

  function focusItem(id: JobId) {
    const el = itemEl(id);
    if (!el) return;
    el.focus();
    el.scrollIntoView?.({ block: 'nearest' });
  }

  function onfocus(job: JobDto) {
    focusedId = job.id;
    focusedIndex = jobs.order.indexOf(job.id);
    lastFocusedEl = document.activeElement;
    leftList = false;
  }

  // 행 안을 누르면 포커스가 오지 않아도(macOS WebKit은 누른 단추에 포커스를 주지 않는다) 그 행을 현재 행으로 삼는다(M8 리뷰 D4).
  // 포커스 기억(lastFocusedEl·leftList)은 건드리지 않는다: 실제 포커스가 오면 onfocus가 적는다
  function onpoint(job: JobDto) {
    focusedId = job.id;
    focusedIndex = jobs.order.indexOf(job.id);
  }

  // 목록 밖 요소로 포커스가 나가면 잊는다(나중에 그 행이 지워져도 포커스를 빼앗지 않게).
  // relatedTarget이 없으면 셋 중 하나다: ① 포커스를 가진 노드가 다시 그려져 DOM에서 빠졌다(기억한다, 아래 effect가 되돌린다)
  // ② 창이 포커스를 잃었다(activeElement는 그대로라 아무것도 하지 않는다) ③ 포인터로 빈 곳을 눌러 body로 갔다(떠났다고 적는다).
  // 엔진마다 노드 제거 때 focusout을 내는지가 달라 ①을 이 이벤트에 기대지 않는다: 셋은 이벤트 직후에야 구별된다.
  function onfocusout(e: FocusEvent) {
    const next = e.relatedTarget as Node | null;
    if (next && listEl?.contains(next)) return;
    if (next) {
      focusedId = null;
      return;
    }
    const from = e.target as Element;
    queueMicrotask(() => {
      const active = document.activeElement;
      if (from.isConnected && active !== from && !(active && listEl?.contains(active))) leftList = true;
    });
  }

  // 포커스를 가진 행이 사라지면(취소·지우기·숨김·접힘) 포커스가 body로 떨어진다. 다음 행 → 이전 행 → 목록 제목으로 옮긴다(F-4).
  $effect(() => {
    const order = jobs.order;
    const id = focusedId;
    if (id == null || order.includes(id)) return;
    if (leftList) return;
    const active = document.activeElement;
    if (active && active !== document.body && !listEl?.contains(active)) return;
    focusedId = null;
    void tick().then(() => {
      const next = order[Math.min(focusedIndex, order.length - 1)];
      if (next != null) focusItem(next);
      else headingEl?.focus();
    });
  });

  // 포커스를 가진 행이 그룹을 옮겨(상태가 바뀌어 다른 {#each}에서 다시 그려짐) article이 새로 생기거나, 행 안에서 누른 버튼이
  // 상태에 따라 사라지면 포커스가 body로 떨어진다. 그 작업이 아직 목록에 있으면 그 행 article로 되돌린다(F-4, app.md 구현 중 변경 129).
  // 사용자가 다른 곳으로 옮긴 포커스(입력줄·대화상자)와 스스로 떠난 경우(leftList)는 빼앗지 않는다.
  $effect(() => {
    void jobs.groups; // 상태 이벤트마다 다시 돈다(groups는 jobs 값이 바뀔 때마다 새 배열)
    const id = focusedId;
    if (id == null) return;
    void jobs.state.progress.get(id); // 진행 단계만 바뀌어 버튼이 사라지는 경우(state가 이벤트마다 통째로 바뀌어 groups·order로도 다시 돌지만 의존을 글로 남긴다)
    if (!jobs.order.includes(id)) return; // 행이 사라진 경우는 위 effect 몫
    void tick().then(() => {
      if (focusedId !== id || leftList) return;
      if (!lastFocusedEl || lastFocusedEl.isConnected) return; // 누른 노드가 그대로면 할 일 없음
      const active = document.activeElement;
      if (active && active !== document.body) return;
      if (modalLayerDepth() > 0) return;
      if (!jobs.order.includes(id)) return;
      focusItem(id);
    });
  });

  // [목록에서 보기]·다른 곳에서 행을 보여 달라고 할 때. 요청은 한 번 쓰고 비운다(남겨 두면 설정에서 돌아와
  // 목록이 다시 그려질 때 옛 행으로 포커스를 빼앗는다).
  $effect(() => {
    const req = jobs.focusRequest;
    if (!req) return;
    untrack(() => (jobs.focusRequest = null));
    void tick().then(() => focusItem(req.id));
  });

  /** 행 이동 키(↑↓·Home·End). 행 안 단추에 포커스가 있어도 이웃 행으로 옮긴다(UI 개편 DC-59) */
  const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

  /**
   * 행 안에서 온 키 중 행 이동으로 받을 것: 단추·IconButton·메뉴 트리거·도움말 링크에서 누른 ↑↓·Home·End.
   * 펼친 메뉴 안(메뉴가 자기 ↑↓를 쓴다)·글 입력칸·이미 처리된 키는 받지 않는다. ←·→는 어디서도 무동작이다
   */
  function innerNav(e: KeyboardEvent): boolean {
    const el = e.target as HTMLElement | null;
    if (!NAV_KEYS.has(e.key) || e.defaultPrevented || !el) return false;
    // 행 안 L2 도움말 링크(role=link, M12 리뷰 D1)도 단추와 같이 ↑↓로 이웃 행에 간다
    return (el.tagName === 'BUTTON' || el.getAttribute('role') === 'link' || el.matches('input[type="checkbox"]')) && !el.closest('[role="menu"]');
  }

  const buttonsOf = (job: JobDto) =>
    jobButtons(job, jobs.state.progress.get(job.id), settings.cookiesEnabled, jobBlock(job, auth.status), settings.naverCookiesSaved, jobs.cookiesAtFailure.get(job.id));

  // ───────── 실패한 것을 한꺼번에 ─────────
  let retrying = $state(false);
  async function retryAll(ids: readonly JobId[]) {
    retrying = true;
    try {
      await jobs.resumeEach(ids);
    } finally {
      retrying = false;
    }
    await tick();
    // 누른 단추는 사라진다
    if (document.activeElement === document.body && tabbableId !== null) focusItem(tabbableId);
  }

  function onkeydown(e: KeyboardEvent, job: JobDto) {
    if (isImeKey(e)) return;
    // 행 안 단추·메뉴의 Space·Enter·Delete는 그쪽이 받는다(두 번 돌지 않게). ↑↓·Home·End만 행 이동으로 받는다(DC-59)
    if (e.target !== e.currentTarget && !innerNav(e)) return;
    const order = jobs.order;
    const i = order.indexOf(job.id);
    const b = buttonsOf(job);
    let action: JobAction | null = null;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (i < order.length - 1) focusItem(order[i + 1]);
        return;
      case 'ArrowUp':
        e.preventDefault();
        if (i > 0) focusItem(order[i - 1]);
        return;
      case 'Home':
        e.preventDefault();
        if (order.length) focusItem(order[0]);
        return;
      case 'End':
        e.preventDefault();
        if (order.length) focusItem(order[order.length - 1]);
        return;
      case ' ':
        action = spaceAction(b);
        break;
      case 'Enter':
        action = enterAction(job, b);
        break;
      case 'Delete':
      case 'Backspace':
        action = deleteAction(job, b);
        break;
      default:
        return;
    }
    e.preventDefault();
    if (action) void jobs.request(job.id, action);
  }
</script>

{#snippet rows(list: readonly JobDto[], rest = false)}
  <ul class={['job-list', rest && 'job-list-rest']}>
    {#each list as job (job.id)}
      <li>
        <JobItem
          {job}
          progress={jobs.state.progress.get(job.id) ?? null}
          floor={jobs.state.percent.get(job.id) ?? 0}
          ahead={queueAhead(jobs.queueOrder, job.id, jobs.state.jobs)}
          runStartedAt={jobs.runStartedAt.get(job.id) ?? null}
          waitingSince={jobs.waitingSince.get(job.id) ?? null}
          recovered={jobs.recovered.has(job.id)}
          cookiesEnabled={settings.cookiesEnabled}
          naverCookiesSaved={settings.naverCookiesSaved}
          cookiesAtFailure={jobs.cookiesAtFailure.get(job.id)}
          block={jobBlock(job, auth.status)}
          highlighted={jobs.highlight.has(job.id)}
          tabbable={tabbableId === job.id}
          pickable={canPick.size === 0 ? null : canPick.has(job.id)}
          picked={picked.has(job.id)}
          onpick={(on, range) => pick(job.id, on, range)}
          dragCount={picked.has(job.id) ? dragged(job.id).length : 1}
          reportCopied={jobs.reportCopied.on && jobs.reportCopiedId === job.id}
          onaction={(a) => void jobs.request(job.id, a)}
          onkeydown={(e) => onkeydown(e, job)}
          onfocus={() => onfocus(job)}
          onpointer={() => onpoint(job)}
          ondragout={(picture) => jobs.dragOut(dragged(job.id), picture)}
        />
      </li>
    {/each}
  </ul>
{/snippet}

<!-- 구획 이름은 DownloadButton의 section이 갖는다 -->
<div class="list">
  <h2 class="sr-only" tabindex="-1" data-focus-container bind:this={headingEl}>{t('list.title')}</h2>
  {#if canPick.size > 0}
    <div class="list-head">
      <!-- 고르는 동안에도 확인란의 이름은 그대로다: 개수는 옆의 글이 말한다 -->
      <Checkbox label={t('list.selectAll')} value={all} state={chosen.length > 0 && !all ? 'mixed' : undefined} variant={chosen.length > 0 ? 'bare' : 'line'} onchange={pickAll} />
      {#if chosen.length > 0}
        <span class="list-picked num">{t('list.selected', { n: formatCount(chosen.length) })}</span>
        <!-- 도움말은 읽어 주기만 한다(파일은 그대로라는 안심) -->
        <Button variant="ghost" size="sm" aria-describedby="{uid}-remove-help" onclick={() => void removePicked()}>{t('action.remove')}</Button>
        <span id="{uid}-remove-help" class="sr-only">{t('list.removeSelected.help')}</span>
      {/if}
    </div>
  {/if}

  <div class="job-scroll" bind:this={listEl} onfocusout={onfocusout}>
    {#each jobs.groups as group (group.id)}
      <section class="job-group" aria-labelledby={group.foldable ? undefined : `${uid}-${group.id}`}>
        {#if group.foldable}
          <!-- 완료 11개부터 기본 접힘(DC-53 R53-3). 머리 줄이 토글이고 접힌 동안은 숨은 개수를 단추에 더한다. 최신 5개는 늘 보이는 줄이라
               펼침이 다루는 영역 밖이고, 나머지가 aria-controls 영역이다(닫히면 hidden, DC-22 22-1). 둘은 같은 그룹 상자 안에 있다 -->
          {const hidden = $derived(hiddenCount(group, jobs.finishedOpen))}
          <Disclosure
            variant="group"
            title={group.label}
            heading="h3"
            note={hidden > 0 ? t('list.group.hiddenCount', { n: formatCount(hidden) }) : undefined}
            bind:open={jobs.finishedOpen}
          >
            {#snippet frame(panel)}
              {@render rows(group.jobs.slice(0, FOLD_PREVIEW_COUNT))}
              {@render panel()}
            {/snippet}
            {@render rows(group.jobs.slice(FOLD_PREVIEW_COUNT), true)}
          </Disclosure>
        {:else}
          <div class="group-head">
            <h3 id="{uid}-{group.id}" class="group-title num">{group.label}</h3>
            <!-- 받는 동안 컴퓨터가 잠들지 않게 붙들고 있을 때만(셸이 보호를 실제로 얻었을 때 `keep-awake`가 true, platform.md §15),
                 시간대 속도 제한이 지금 합계 상한일 때(f7 DC-F7.3). 둘 다면 한 줄 글로 잇는다: 가운뎃점 앞은 줄바꿈 없는 공백이라
                 좁은 폭에서 가운뎃점이 줄 머리로 내려가지 않는다 -->
            {#if group.id === 'running'}
              {const notes = $derived([
                power.keepingAwake ? t('power.keepingAwake') : null,
                windowActive && throttled(group.jobs) ? rateWindowNote() : null,
              ].filter((n) => n != null))}
              {#if notes.length}<span class="group-note">{notes.join('\u00a0· ')}</span>{/if}
            {/if}
            {#if group.id === 'stopped'}
              {const failed = $derived(retryable(group.jobs, buttonsOf))}
              <!-- 하나뿐이면 그 행의 단추로 충분하다 -->
              {#if failed.length > 1 || retrying}
                <span class="group-action"><Button variant="ghost" size="sm" loading={retrying} onclick={() => void retryAll(failed)}>{t('action.retryAll')}</Button></span>
              {/if}
            {/if}
          </div>
          {@render rows(group.jobs)}
        {/if}
      </section>
    {/each}
  </div>

  <!-- 모두 받은 뒤 동작(f6 DC-F6.4): 셸 상태를 읽기 전에는 그리지 않는다 -->
  {#if afterDone.dto}
    {const reason = $derived(afterDoneReasonText(afterDone.dto.sleep, afterDone.dto.shutDown))}
    {const status = $derived(afterDoneStatusKey(afterDone.dto.choice))}
    <div class="list-foot">
      {#if afterDone.failed}
        <!-- 실행 실패 안내(C-f6-13): 일을 시작한 컨트롤(Select) 곁의 인라인. 다시 고르거나 닫을 때까지(구현 중 변경 601 ②) -->
        <Notice tone="danger" title={t(afterDoneFailedKey(afterDone.failed))} onclose={() => afterDone.dismissFailed()}>
          {t('afterDone.failed.body')}
        </Notice>
      {/if}
      <AfterDoneControl dto={afterDone.dto} {uid} />
      <!-- 이유 줄(C-f6-6)이 컨트롤 바로 아래(Select의 설명), 상태 줄(C-f6-14, 라이브 아님)이 그 아래 -->
      {#if reason}<p id="{uid}-after-reason" class="after-done-reason">{reason}</p>{/if}
      {#if status}<p class="after-done-status">{t(status)}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .list {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .list-head {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-12);
    /* 확인란이 행의 확인란과 같은 세로선에 선다 */
    padding: var(--space-4) var(--space-12) var(--space-4) var(--space-20);
    border-block-end: 1px solid var(--separator);
  }
  .list-picked {
    flex: 1;
    /* 고르기 전의 [전체 선택] 줄과 같은 높이: 누르던 행이 움직이지 않는다 */
    line-height: var(--control-h);
    font-weight: var(--weight-strong);
  }
  .list-foot {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-8) var(--space-20);
    border-block-start: 1px solid var(--separator);
    text-align: end;
  }
  .list-foot p {
    margin: 0;
    min-width: 0;
  }
  .after-done-reason {
    font-size: var(--text-body);
    line-height: var(--leading-body);
    color: var(--fg);
  }
  .after-done-status {
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }

  /* 그룹 머리: 캡션 크기 600 muted, 개수는 tabular */
  .job-group + .job-group {
    margin-top: var(--space-4);
  }
  /* 좁은 창·큰 글자에서는 잠자기 방지 줄이 그룹 이름을 누르지 않고 다음 줄로 내려가 감긴다(UI 개편 DC-58, M8 캡처 XL320) */
  .group-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--space-8);
    margin: 0;
    padding: var(--space-4) var(--space-12);
    min-width: 0;
  }
  .group-note {
    min-width: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }
  .group-action {
    margin-inline-start: auto;
  }
  .group-title {
    flex: none;
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    font-weight: var(--weight-strong);
    color: var(--fg-muted);
  }

  /* 행 사이는 1px 선. 첫·끝 행은 그룹 상자의 반경을 따라가 강조 면이 모서리를 넘지 않는다 */
  .job-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* 디자인 개편 2차(app.md 구현 중 변경 964): 행마다 떨어진 카드. 상자 하나 + 구분선 대신 행 사이 8px 간격이고
     면·그림자·모서리는 행(li)이 가진다(styles/app-v2.css .job-cards). Chrome 다운로드 기록(refs/M1 I-30)·Gopeed·Parabolic 배치 */
  .job-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
  }
</style>
