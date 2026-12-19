<script lang="ts">
  // 다운로드 목록(docs/design/system/patterns.md §2.4·§3·§4·§14.3): 머리(완료 항목 지우기) · 그룹 · 행 · 빈 상태 · D2(취소 확인) · D7(덮어쓰기 확인).
  // 키보드: 행 사이 위·아래(roving tabindex), Space 일시정지·이어받기, Enter 기본 동작, Delete 지우기·취소(§8 단축키).
  import { onDestroy, tick, untrack } from 'svelte';
  import type { JobDto, JobId } from '../../bindings';
  import { t, type CopyKey } from '../../copy/ko';
  import { formatCount } from '../../format/duration';
  import {
    deleteAction,
    enterAction,
    FOLD_PREVIEW_COUNT,
    hiddenCount,
    jobBlock,
    jobButtons,
    queueAhead,
    spaceAction,
    type JobAction,
  } from '../../jobs';
  import { afterDoneFailedKey, afterDoneStatusKey } from '../../afterDone';
  import { afterDoneReasonText } from '../../platform';
  import { rateWindowActive, rateWindowNote } from '../../rateWindow';
  import { afterDone } from '../../stores/afterDone.svelte';
  import { auth } from '../../stores/auth.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { power } from '../../stores/power.svelte';
  import { resolver } from '../../stores/resolve.svelte';
  import { settings } from '../../stores/settings.svelte';
  import OverwriteDialog from '../app/OverwriteDialog.svelte';
  import Button from '../ui/Button.svelte';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import Disclosure from '../ui/Disclosure.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import Notice from '../ui/Notice.svelte';
  import { isImeKey } from '../ui/focus';
  import { modalLayerDepth } from '../ui/modalLayer';
  import Surface from '../ui/Surface.svelte';
  import { localOffsetMin } from '../../when';
  import AfterDoneControl from './AfterDoneControl.svelte';
  import JobItem from './JobItem.svelte';

  const uid = $props.id();

  let listEl: HTMLElement | null = $state(null);
  let headingEl: HTMLHeadingElement | null = $state(null);
  /** 목록 안에서 마지막으로 포커스를 가진 행과 그 자리(지워지면 이웃으로 옮긴다) */
  let focusedId: JobId | null = $state(null);
  let focusedIndex = 0;
  /** 행 안에서 마지막으로 포커스를 받은 실제 요소(article 또는 안쪽 버튼). 이것이 DOM에서 빠졌는지로 "다시 그려져 잃음"을 안다 */
  let lastFocusedEl: Element | null = null;
  /** 사용자가 목록을 스스로 떠났다(포인터로 빈 곳을 눌러 body로 갔다). 다음 행 포커스 때 지운다. 이때는 포커스를 되돌리지 않는다 */
  let leftList = false;
  /** D8이 열려 있는 동안의 작업과 그 자리. 자동으로 닫힐 때는 store가 stopConfirm을 먼저 비우므로 열려 있을 때 잡아 둔다 */
  let stopFocus: { id: JobId; index: number } | null = null;

  // 시간대별 속도 제한이 지금 합계 상한이다(f7 DC-F7.3): 받는 중 그룹 머리 옆 한 줄. 생방송은 제한 밖이라(Throttles 없음)
  // 받는 중이 생방송뿐이면 쓰이는 제한이 없어 보이지 않는다
  const windowActive = $derived(rateWindowActive(settings.dto?.rateWindow, clock.now, localOffsetMin()));
  const throttled = (list: readonly JobDto[]) => list.some((j) => j.playbackKind !== 'live');

  const tabbableId = $derived(
    focusedId != null && jobs.order.includes(focusedId) ? focusedId : (jobs.order[0] ?? null),
  );

  /**
   * 빈 상태 종류(J13, UI 개편 DC-23 23-2). (a) 기록이 없으면 첫 실행 안내(제목 + 범위 줄 + 3단계), (c) 있으면(비운 뒤) 한 줄이다:
   * 비운 뒤에 첫 실행 안내를 되풀이하면 거짓이 된다(patterns.md §2.4). (b) 카드·불러오는 중·불러오기 오류가 떠 있으면 기록이 없어도
   * 한 줄이다: 바로 위에서 받기가 진행 중인데 "주소를 복사해 주세요"부터 다시 말하지 않는다. 카드를 닫고 기록이 없으면 (a)로 돌아간다.
   * 설정을 아직 모르면 아무것도 그리지 않는다(로딩 중에 "없음"을 먼저 보이지 않는다).
   */
  const emptyKind = $derived.by(() => {
    const dto = settings.dto;
    if (!jobs.ready || jobs.groups.length > 0 || !dto) return null;
    if (!resolver.idle) return 'cleared';
    return dto.recentVods.length === 0 && dto.lastUrl == null ? 'first' : 'cleared';
  });

  /**
   * 첫 실행 안내의 범위 줄(DC-23 23-2 (d)). 로그인 상태를 처음 안 렌더(`auth.status !== null`, 상태 종류 무관)의 맡은 채널 유무로
   * 한 번 정하고 이 화면에 있는 동안 바꾸지 않는다(확인 중 → 로그인됨 변화는 다음 진입 때). 끝내 모르면 범위 줄이 없다
   */
  let scopeKey = $state<CopyKey | null>(null);
  $effect.pre(() => {
    const status = auth.status;
    if (status == null || untrack(() => scopeKey) != null) return;
    scopeKey = status.delegatedChannels.length > 0 ? 'list.empty.scopeDelegated' : 'list.empty.scope';
  });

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

  $effect(() => {
    const c = jobs.stopConfirm;
    if (c) stopFocus = { id: c.id, index: jobs.order.indexOf(c.id) };
  });
  /** D8을 연 버튼이 사라졌을 때(방송이 끝나 완료 그룹으로 옮김·사라짐): 그 행 → 다음 행 → 이전 행 → 목록 제목(F-4) */
  function returnFromStopConfirm() {
    const s = stopFocus;
    stopFocus = null;
    if (!s) return;
    void tick().then(() => {
      const order = jobs.order;
      if (order.includes(s.id)) return focusItem(s.id);
      const next = order[Math.min(Math.max(s.index, 0), order.length - 1)];
      if (next != null) focusItem(next);
      else headingEl?.focus();
    });
  }

  // [목록에서 보기]·다른 곳에서 행을 보여 달라고 할 때. 요청은 한 번 쓰고 비운다(남겨 두면 설정에서 돌아와
  // 목록이 다시 그려질 때 옛 행으로 포커스를 빼앗는다).
  $effect(() => {
    const req = jobs.focusRequest;
    if (!req) return;
    untrack(() => (jobs.focusRequest = null));
    void tick().then(() => focusItem(req.id));
  });

  // D2·D7·D8은 이 목록 안에 있다. 열린 채 뷰가 바뀌면(Mod+,) 돌아왔을 때 다시 뜨지 않게 닫는다.
  onDestroy(() => {
    jobs.cancelConfirm();
    jobs.cancelStopConfirm();
    jobs.cancelOverwrite();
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
    return (el.tagName === 'BUTTON' || el.getAttribute('role') === 'link') && !el.closest('[role="menu"]');
  }

  function onkeydown(e: KeyboardEvent, job: JobDto) {
    if (isImeKey(e)) return;
    // 행 안 단추·메뉴의 Space·Enter·Delete는 그쪽이 받는다(두 번 돌지 않게). ↑↓·Home·End만 행 이동으로 받는다(DC-59)
    if (e.target !== e.currentTarget && !innerNav(e)) return;
    const order = jobs.order;
    const i = order.indexOf(job.id);
    const b = jobButtons(job, jobs.state.progress.get(job.id), settings.cookiesEnabled, jobBlock(job, auth.status), settings.naverCookiesSaved, jobs.cookiesAtFailure.get(job.id));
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

{#snippet scopeLine()}{scopeKey ? t(scopeKey) : ''}{/snippet}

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
          reportCopied={jobs.reportCopied.on && jobs.reportCopiedId === job.id}
          onaction={(a) => void jobs.request(job.id, a)}
          onkeydown={(e) => onkeydown(e, job)}
          onfocus={() => onfocus(job)}
          onpointer={() => onpoint(job)}
        />
      </li>
    {/each}
  </ul>
{/snippet}

<section class="list" aria-labelledby="{uid}-title">
  <div class="list-head">
    <h2 id="{uid}-title" class="list-title" tabindex="-1" data-focus-container bind:this={headingEl}>{t('list.title')}</h2>
    <!-- 지울 것이 없으면 버튼이 없다. 도움말은 읽어 주기만 한다(파일은 그대로라는 안심) -->
    {#if jobs.hasFinished}
      <Button
        variant="ghost"
        size="sm"
        class="edge-end"
        aria-describedby="{uid}-clear-help"
        onclick={() => jobs.clearFinished()}
      >
        {t('list.clearFinished')}
      </Button>
      <span id="{uid}-clear-help" class="sr-only">{t('list.clearFinished.help')}</span>
    {/if}
    <!-- 모두 받은 뒤 동작(f6 DC-F6.4): 제목 줄 끝. 빈 목록에서도 보인다. 셸 상태를 읽기 전에는 그리지 않는다 -->
    {#if afterDone.dto}<AfterDoneControl dto={afterDone.dto} {uid} />{/if}
  </div>
  {#if afterDone.dto}
    {@const reason = afterDoneReasonText(afterDone.dto.sleep, afterDone.dto.shutDown)}
    {@const status = afterDoneStatusKey(afterDone.dto.choice)}
    {#if reason || status}
      <!-- 이유 줄(C-f6-6)이 컨트롤 바로 아래(Select의 설명), 상태 줄(C-f6-14, 라이브 아님)이 그 아래 -->
      <div class="after-done-lines">
        {#if reason}<p id="{uid}-after-reason" class="after-done-reason">{reason}</p>{/if}
        {#if status}<p class="after-done-status">{t(status)}</p>{/if}
      </div>
    {/if}
  {/if}
  {#if afterDone.failed}
    <!-- 실행 실패 안내(C-f6-13): 일을 시작한 컨트롤(Select) 바로 아래 인라인. 다시 고르거나 닫을 때까지(구현 중 변경 601 ②) -->
    <div class="after-done-failed">
      <Notice tone="danger" title={t(afterDoneFailedKey(afterDone.failed))} onclose={() => afterDone.dismissFailed()}>
        {t('afterDone.failed.body')}
      </Notice>
    </div>
  {/if}

  {#if emptyKind === 'first'}
    <Surface variant="group">
      <!-- 목록 제목(h2) 아래라 h3(DC-23 23-1). 범위 줄을 모르면(로그인 상태를 끝내 모름) 본문 문단이 없다 -->
      <EmptyState
        title={t('list.empty.title')}
        heading="h3"
        steps={[t('list.empty.step1'), t('list.empty.step2'), t('list.empty.step3')]}
        children={scopeKey ? scopeLine : undefined}
      />
    </Surface>
  {:else if emptyKind === 'cleared'}
    <EmptyState variant="inline">{t('list.cleared')}</EmptyState>
  {:else}
    <div class="groups" bind:this={listEl} onfocusout={onfocusout}>
      {#each jobs.groups as group (group.id)}
        <section class="job-group" aria-labelledby={group.foldable ? undefined : `${uid}-${group.id}`}>
          {#if group.foldable}
            <!-- 완료 11개부터 기본 접힘(DC-53 R53-3). 머리 줄이 토글이고 접힌 동안은 숨은 개수를 단추에 더한다. 최신 5개는 늘 보이는 줄이라
                 펼침이 다루는 영역 밖이고, 나머지가 aria-controls 영역이다(닫히면 hidden, DC-22 22-1). 둘은 같은 그룹 상자 안에 있다 -->
            {@const hidden = hiddenCount(group, jobs.finishedOpen)}
            <Disclosure
              variant="group"
              title={group.label}
              heading="h3"
              note={hidden > 0 ? t('list.group.hiddenCount', { n: formatCount(hidden) }) : undefined}
              bind:open={jobs.finishedOpen}
            >
              {#snippet frame(panel)}
                <Surface variant="group">
                  {@render rows(group.jobs.slice(0, FOLD_PREVIEW_COUNT))}
                  {@render panel()}
                </Surface>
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
                {@const notes = [
                  power.keepingAwake ? t('power.keepingAwake') : null,
                  windowActive && throttled(group.jobs) ? rateWindowNote() : null,
                ].filter((n) => n != null)}
                {#if notes.length}<span class="group-note">{notes.join('\u00a0· ')}</span>{/if}
              {/if}
            </div>
            <Surface variant="group">{@render rows(group.jobs)}</Surface>
          {/if}
        </section>
      {/each}
    </div>
  {/if}
</section>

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
  returnFocus={returnFromStopConfirm}
  primary={{ id: 'keep', label: t('dialog.cancel.live.keepRunning'), onclick: () => jobs.cancelStopConfirm() }}
  secondary={{ id: 'confirm', label: t('action.stopRecording'), onclick: () => void jobs.confirmStop() }}
/>

<OverwriteDialog
  open={jobs.overwrite != null}
  name={jobs.overwrite?.name ?? ''}
  onconfirm={() => void jobs.confirmOverwrite()}
  onclose={() => jobs.cancelOverwrite()}
/>

<style>
  /* 좁은 창·큰 글자에서 [완료 항목 지우기]가 자리를 다 먹으면 다음 줄로 내려간다: 제목은 낱말 가운데서 끊지 않는다("다운/로드", UI 개편 Y4) */
  .list-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    /* 버튼은 늘 끝에 붙는다(내려가도). 한 줄일 때는 제목의 auto 여백이 사이를 채운다 */
    justify-content: flex-end;
    gap: var(--gap-sibling);
    min-height: var(--control-h-sm);
    margin-bottom: var(--gap-label);
  }
  /* 제목 줄 아래 두 줄: 이유(본문 크기 --fg, patterns.md §6.4)·상태(그룹 머리 옆 줄과 같은 캡션 muted) */
  .after-done-lines {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-4);
    margin-bottom: var(--gap-label);
    text-align: end;
  }
  .after-done-lines p {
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
  .after-done-failed {
    margin-bottom: var(--gap-label);
  }
  /* [완료 항목 지우기]는 Select 묶음이 있어도 늘 끝자리 보정(edge-end)을 단다: 좁은 창에서 제목 줄이 감기면 그 단추가 줄 끝이 되어
     글자 끝이 열 끝선에 맞아야 한다(F6-M4 화면 리뷰, 하네스 align/ghost-edge). 같은 줄에 묶음이 이어지면 보정이 당긴 만큼 묶음 앞에
     되돌려 단추와 라벨 사이가 줄지 않는다(구현 중 변경 602 ①). 되돌림 여백이 묶음이 다음 줄로 감겼을 때 그 줄 폭을 깎지 않도록
     제목 줄 상자를 같은 만큼 시작 쪽으로 넓히고 줄 시작에 서는 제목·묶음에 그만큼 여백을 준다(감긴 줄의 시작 여백은 넓힌 자리에 들어간다).
     강제 색에서는 단추 테두리가 보여 보정이 접히므로(ui.css) 셋 다 접는다 */
  .list-head {
    margin-inline-start: calc(0px - var(--space-6));
  }
  /* 묶음 쪽 여백은 AfterDoneControl의 .after-done이 단다 */
  .list-head > .list-title {
    margin-inline-start: var(--space-6);
  }
  @media (forced-colors: active) {
    .list-head,
    .list-head > .list-title {
      margin-inline-start: 0;
    }
  }
  .list-title {
    margin: 0;
    margin-inline-end: auto;
    white-space: nowrap;
    font-size: var(--text-body);
    line-height: var(--leading-body);
    font-weight: var(--weight-strong);
  }

  /* 그룹 머리: 캡션 크기 600 muted, 개수는 tabular */
  .job-group + .job-group {
    margin-top: var(--space-16);
  }
  /* 좁은 창·큰 글자에서는 잠자기 방지 줄이 그룹 이름을 누르지 않고 다음 줄로 내려가 감긴다(UI 개편 DC-58, M8 캡처 XL320) */
  .group-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--space-8);
    margin: 0 0 var(--gap-label);
    min-width: 0;
  }
  .group-note {
    min-width: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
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
  .job-list > li + li {
    border-top: 1px solid var(--separator);
  }
  .job-list:not(.job-list-rest) > li:first-child {
    border-top-left-radius: var(--radius-group);
    border-top-right-radius: var(--radius-group);
  }
  .job-list > li:last-child {
    border-bottom-left-radius: var(--radius-group);
    border-bottom-right-radius: var(--radius-group);
  }
  /* 접힌 완료 그룹의 나머지 행(펼침 영역): 앞 목록의 마지막 행과도 1px 선으로 나뉜다 */
  .job-list-rest > li:first-child {
    border-top: 1px solid var(--separator);
  }
</style>
