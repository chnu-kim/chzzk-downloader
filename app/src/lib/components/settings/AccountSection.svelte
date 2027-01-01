<script lang="ts">
  // 계정: 채널 이름 / 마지막 확인(또는 오프라인) / [로그아웃…] 다음에 편집자 머리 행·편집자 목록·맡은 채널 머리 행·맡은 채널 목록
  // (patterns.md §14.4, delegation.md §4·§5.6). 위계(UI 개편 DC-78 ②): 첫 단 = 계정 행·편집자 머리·맡은 채널 머리·쿠키 펼침 행(라벨 굵게, .row-head),
  // 둘째 단 = 사람·채널 행(role=listitem, 보통 굵기). 목록은 머리 행 라벨로 aria-labelledby된 role=list이고 0명이면 목록이 없다. 절의 마지막 행은 네이버 로그인 정보 펼침 행(CookieSection)이다(UI 개편 DC-74):
  // 앱이 잠기지 않은 모든 인증 상태(disabled·signedIn·오프라인)에서 정확히 하나, signedIn이 아니면 이 절은 h2 + 쿠키 행만이다.
  // 로그아웃은 쿠키를 지우지 않는다(쿠키는 앱 로그인과 따로인 네이버 자격 증명). 로그아웃 확인(D4)은 App의 LogoutDialog가 맡고, 여기서는 요청 플래그만 올린다.
  // 편집자 빼기는 지연 회수: 행을 숨기고 토스트 [되돌리기], 토스트가 닫힐 때 보낸다(stores/editors.svelte.ts).
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import type { EditorDto } from '../../bindings';
  import { announcer } from '../../stores/announce.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { t } from '../../copy/ko';
  import { statusLine } from '../../jobs';
  import { cleanDisplayText, keepSepWithPrev } from '../../format/display';
  import { useDelayedLoading } from '../../useDelayedLoading.svelte';
  import { auth } from '../../stores/auth.svelte';
  import { editors, shownName } from '../../stores/editors.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { ui } from '../../stores/ui.svelte';
  import { COPIED_LABEL_MS } from '../../timing';
  import { dayText, whenText } from '../../when';
  import CopyLabel from '../app/CopyLabel.svelte';
  import Button from '../ui/Button.svelte';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import FieldRow from '../ui/FieldRow.svelte';
  import Notice from '../ui/Notice.svelte';
  import Skeleton from '../ui/Skeleton.svelte';
  import CookieSection from './CookieSection.svelte';
  import SettingsSection from './SettingsSection.svelte';
  import { banners } from '../../stores/banners.svelte';

  const uid = $props.id();
  const accountHelpId = `${uid}-account-help`;
  const edLabelId = `${uid}-ed-label`;
  const edHelpId = `${uid}-ed-help`;
  const dlLabelId = `${uid}-dl-label`;

  const status = $derived(auth.status);
  // 오프라인(UI 개편 DC-04 ④): 오프라인 배너가 보이면 유예 끝 시각은 배너에 있으니 계정 행은 풀이(`account.offline.help`),
  // 배너가 안 보이면(닫음·더 높은 배너) 계정 행이 시각을 말한다. 보이는 `account.offline`은 화면에 하나 이하
  const stateText = $derived(
    status?.offline
      ? banners.offlineShown
        ? t('account.offline.help')
        : t('account.offline', { until: whenText(status.offline.graceUntil, clock.now) })
      : status?.verifiedAt != null
        ? t('account.lastSeen', { time: whenText(status.verifiedAt, clock.now) })
        : '',
  );

  const dto = $derived(editors.dto);
  const offline = $derived(status?.offline != null);
  const full = $derived(dto != null && dto.editors.length >= dto.editorsMax);
  // 목록을 처음 읽는 중에는 바쁨(`aria-busy`)으로 누름을 막는다(DF-X16: 불러오는 중 [초대 주소 만들기]가 켜져 있었다).
  // 이유 문장이 없는 막힘(`aria-disabled`)으로 두지 않는다: DC-13 ①의 불러오는 중 예외는 바쁨이다(M19a 리뷰 D1)
  const listLoading = $derived(dto == null && editors.load === 'loading');
  const blocked = $derived(offline || full);
  // 목록 읽기 실패(DC-35, DF-43): 목록 자리의 오류 Notice + [다시 시도]. 다시 읽는 동안에도 Notice는 남고 단추가 바쁨이다
  let retrying = $state(false);
  const loadFailed = $derived(dto == null && (editors.load === 'failed' || retrying));
  async function retryEditors() {
    retrying = true;
    try {
      await editors.openView();
    } finally {
      retrying = false;
    }
    // 성공하면 포커스를 가진 [다시 시도]가 든 알림이 사라진다: body로 떨어지지 않게 같은 머리 행의 [초대 주소 만들기]로 옮긴다
    // (2부 DC-07 ⑤, 리뷰 M3 D9). 사용자가 그 사이 다른 곳으로 옮겼으면 건드리지 않는다
    await tick();
    if (!loadFailed && (document.activeElement == null || document.activeElement === document.body)) makeBtn?.focus();
  }
  const loading = useDelayedLoading(() => dto == null && editors.load === 'loading' && !retrying);

  /**
   * 머리 행 도움말 조각: 위에서 먼저 맞는 것 하나(delegation.md §4.3). 처음 읽는 중이면 빈 목록.
   * 보낸 초대가 있고 화면에 주소가 없으면 '새로 만들면 앞 주소는 쓸 수 없게 됨' 문장을 둘째 줄(helpNote)로 함께 말한다(DC-78 ③ (가), C-78-1).
   * 그 문장은 상태 조각이 아니라 ` · `로 잇지 않는다(content.md §3.1-2, 검증 v2 copy-1).
   * 보낸 주소는 해시만 저장해 다시 보일 수 없다(delegation.md §4.3)
   */
  const helpParts = $derived.by((): string[] => {
    if (offline) return [t('editors.offline')];
    if (dto && full) return [t('editors.limit', { n: dto.editorsMax })];
    if (dto?.pendingInviteUntil != null) {
      const pending = t('editors.pending', { date: dayText(dto.pendingInviteUntil, clock.now) });
      return [pending];
    }
    if (editors.editors.length >= 1) return [t('editors.help')];
    if (dto) return [t('editors.empty')];
    // 읽기 실패는 머리 행 도움말이 아니라 목록 자리의 오류 Notice다(DC-35)
    return [];
  });
  const help = $derived(statusLine(helpParts));
  /** 도움말 둘째 줄 문장(보낸 초대 ∧ 화면에 주소 없음). 첫 줄 조각과 같은 도움말 요소 안이라 [초대 주소 만들기]의 설명에 함께 든다 */
  const helpNote = $derived(!offline && !(dto && full) && dto?.pendingInviteUntil != null && !editors.invite ? t('editors.pending.replaceNote') : null);

  const inviteDays = $derived(
    editors.invite ? Math.max(1, Math.round((editors.invite.expiresAt - Date.now() / 1000) / 86400)) : 7,
  );

  // 설정이 열려 있는 동안만 읽는다(마운트 ∧ 로그인)
  onMount(() => {
    void editors.openView();
    return () => editors.closeView();
  });
  // 브라우저나 메신저에 갔다 돌아오면 그 사이 수락한 편집자를 보인다
  $effect(() => {
    if (ui.windowFocused) untrack(() => editors.refreshIfStale());
  });
  // 이미 마운트된 채 로그인한 계정이 바뀌면(다시 signedIn, 또는 A → B) 다시 읽는다
  const signedInChannel = () => (auth.signedIn ? (auth.status?.channelId?.toLowerCase() ?? null) : null);
  let lastChannel = signedInChannel();
  $effect(() => {
    const now = signedInChannel();
    if (now && now !== lastChannel) void editors.openView();
    lastChannel = now;
  });

  // ── 주소 복사 ──
  // [복사했어요]는 복사한 그 주소에 묶는다: 다시 만들어 주소가 바뀌면(앞 주소는 무효) 곧바로 [주소 복사]로 돌아간다
  let copiedUrl: string | null = $state(null);
  const copied = $derived(copiedUrl != null && copiedUrl === editors.invite?.url);
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;
  onDestroy(() => {
    if (copiedTimer) clearTimeout(copiedTimer);
  });
  async function copyInvite() {
    if (!editors.invite) return;
    const url = editors.invite.url;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      toasts.push(t('toast.copyFailed.invite'), 'danger');
      return;
    }
    // 기다리는 사이 주소가 바뀌었으면(앞 주소는 무효) 틀린 내용을 알리지 않는다
    if (editors.invite?.url !== url) return;
    copiedUrl = url;
    announcer.say(t('action.copied'));
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copiedUrl = null), COPIED_LABEL_MS);
  }

  // ── 포커스(F-4): 행이 사라지면 다음 행 → 이전 행 → 머리 행 버튼 ──
  // 응답을 기다리는 사이 사용자가 포커스를 다른 곳으로 옮겼으면 빼앗지 않는다(JobList와 같은 규칙):
  // 사라진 행에 있던 포커스는 body로 떨어지므로, body(또는 없음)일 때만 옮긴다
  let makeBtn: HTMLButtonElement | null = $state(null);

  function focusRowButton(attr: 'data-editor' | 'data-delegated', id: string | undefined) {
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const el = id ? document.querySelector<HTMLElement>(`[${attr}="${CSS.escape(id)}"] button`) : null;
    (el ?? makeBtn)?.focus();
  }

  function nextOf<T extends { channelId: string }>(rows: T[], id: string): string | undefined {
    const i = rows.findIndex((r) => r.channelId === id);
    return (rows[i + 1] ?? rows[i - 1])?.channelId;
  }

  // 응답이 왔는데도 행이 아직 있으면(dto가 없어 auth-changed가 와야 사라지는 경로) 포커스가 그 행에 있는 채로 기다린다.
  // 행이 사라질 때 포커스가 아직 그 행이었거나 body로 떨어졌을 때만 옮긴다(다른 곳으로 옮겼으면 빼앗지 않는다)
  let handoff: { attr: 'data-editor' | 'data-delegated'; id: string; next: string | undefined } | null = null;
  const rowOf = (attr: string, id: string) => document.querySelector<HTMLElement>(`[${attr}="${CSS.escape(id)}"]`);

  async function settle(attr: 'data-editor' | 'data-delegated', id: string, next: string | undefined) {
    await tick();
    const row = rowOf(attr, id);
    if (!row) return focusRowButton(attr, next);
    if (row.contains(document.activeElement)) handoff = { attr, id, next };
  }

  $effect(() => {
    void editors.editors;
    void editors.delegated;
    const h = handoff;
    if (!h) return;
    void tick().then(() => {
      if (rowOf(h.attr, h.id)) return;
      if (handoff === h) handoff = null;
      focusRowButton(h.attr, h.next);
    });
  });

  const canCancel = $derived(!offline && dto?.pendingInviteUntil != null);
  async function cancelInvite() {
    await editors.cancelInvite();
    await tick();
    // 단추가 사라졌으면 옆의 [초대 주소 만들기]로 옮긴다
    const active = document.activeElement;
    if (!canCancel && (active == null || active === document.body)) makeBtn?.focus();
  }

  async function removeEditor(ed: EditorDto) {
    const next = nextOf(editors.editors, ed.channelId);
    if (await editors.remove(ed)) await settle('data-editor', ed.channelId, next);
  }

  async function leave(ch: { channelId: string; channelName: string }) {
    const next = nextOf(editors.delegated, ch.channelId);
    if (await editors.leave(ch)) await settle('data-delegated', ch.channelId, next);
  }

  // ── 편집자 그만두기 확인(DC-54): 되돌릴 수 없고 위임 청구를 지우므로 확인 대화상자를 거친다 ──
  // 오른쪽 끝 = 안전([편집자 유지], 채움·Enter·Esc·첫 포커스), 왼쪽 = 실행([편집자 그만두기], secondary danger). 막 누름은 닫지 않는다(DC-73)
  let leaveAsk = $state<{ channelId: string; channelName: string } | null>(null);
  // 닫힌 뒤에도 퇴장 전환 동안 제목이 비지 않게 마지막 대상을 둔다
  let leaveShown = $state<{ channelId: string; channelName: string } | null>(null);
  function askLeave(ch: { channelId: string; channelName: string }) {
    leaveAsk = ch;
    leaveShown = ch;
  }
  function confirmLeave() {
    const ch = leaveAsk;
    leaveAsk = null;
    if (ch) void leave(ch);
  }

  // [되돌리기]로 행이 돌아오면(토스트 안에 있던 포커스가 body로 떨어진다) 그 행의 버튼으로 옮긴다
  let prevHidden = new Set<string>();
  $effect(() => {
    const now = new Set(editors.hidden);
    const back = [...prevHidden].find((id) => !now.has(id) && editors.editors.some((e) => e.channelId.toLowerCase() === id));
    prevHidden = now;
    if (!back) return;
    void tick().then(() => {
      const id = editors.editors.find((e) => e.channelId.toLowerCase() === back)?.channelId;
      focusRowButton('data-editor', id);
    });
  });

  const name = (s: string) => cleanDisplayText(s);

  // 툴바 계정 단추(DC-03 ②): 이 절 제목으로 포커스를 옮기고 보이는 곳으로 스크롤한다. 첫 포커스를 [로그아웃…]에 두지 않는다.
  // 요청은 한 번 쓰고 비운다(정보 절의 focusAbout과 같은 모양)
  let headingEl: HTMLHeadingElement | null = $state(null);
  $effect(() => {
    if (!ui.focusAccount || !headingEl) return;
    const el = headingEl;
    untrack(() => (ui.focusAccount = false));
    void tick().then(() => {
      el.focus();
      el.scrollIntoView?.({ block: 'start' });
    });
  });
</script>

<SettingsSection title={t('settings.account')} focusable bind:headingEl>
  {#if auth.signedIn}
    <!-- 계정 행 = 제목(채널 이름) + 설명 한 줄(마지막 확인 시각 또는 오프라인 문구, DC-78 ①). 늘 참인 허가 범위 조각은 없다 -->
    <div class="row row-head">
      <div class="row-main">
        <span class="row-label" id="l-account">{status?.channelName ?? t('settings.account')}</span>
        {#if stateText}<span class="row-help" id={accountHelpId}>{stateText}</span>{/if}
      </div>
      <div class="row-control">
        <!-- [다시 연결]은 오프라인일 때만, [로그아웃…]보다 앞(DC-03 ④). 온라인 [다시 연결]은 셸이 무시한다(61) -->
        {#if offline}
          <Button size="sm" aria-describedby="l-account" onclick={() => void auth.reconnect()}>{t('auth.reconnect')}</Button>
        {/if}
        <Button size="sm" aria-describedby="l-account" onclick={() => (ui.logoutConfirm = true)}>
          {t('account.logout')}
        </Button>
      </div>
    </div>

    <div class="row row-head">
      <div class="row-main">
        <span class="row-label" id={edLabelId}>{t('editors.title')}</span>
        <span class="row-help" id={edHelpId}>
          {keepSepWithPrev(help)}{#if help && helpNote}{' '}<span class="help-note">{helpNote}</span>{/if}
          {#if !help && loading.visible}<Skeleton variant="line" width="half" />{/if}
        </span>
      </div>
      <div class="row-control">
        {#if canCancel}
          <Button size="sm" loading={editors.cancelling} aria-describedby={edHelpId} onclick={() => void cancelInvite()}>
            {t('editors.invite.cancel')}
          </Button>
        {/if}
        <Button
          variant="secondary"
          size="sm"
          bind:el={makeBtn}
          loading={editors.inviting || listLoading}
          aria-disabled={blocked ? 'true' : undefined}
          aria-describedby={help ? edHelpId : undefined}
          onclick={() => void editors.createInvite()}
        >
          {t('editors.invite.make')}
        </Button>
      </div>
      {#if editors.invite || editors.inviteError}
        <div class="row-extra">
          {#if editors.inviteError}
            <Notice variant="inline" tone="danger">{editors.inviteError}</Notice>
          {/if}
          {#if editors.invite}
            <!-- 주소가 보이는 동안 도움말에 '이 화면을 닫으면 다시 볼 수 없음' 조각 1회(DC-78 ③ (나), C-78-2).
                 값은 자르지 않고 감긴 글로 보인다(③ (다), DF-59: 한 줄 읽기 전용 칸은 끝이 잘렸다). 키보드로 닿아 고를 수 있게 읽기 전용 textbox -->
            <FieldRow label={t('editors.invite.label')} help={[t('editors.invite.help', { days: inviteDays }), t('editors.invite.once')]}>
              {#snippet control({ labelId, helpId })}
                <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                <div
                  class="field invite-url selectable"
                  role="textbox"
                  aria-readonly="true"
                  aria-multiline="true"
                  tabindex="0"
                  aria-labelledby={labelId}
                  aria-describedby={helpId}
                  data-invite-url
                >{editors.invite!.url}</div>
              {/snippet}
              {#snippet actions()}
                <Button variant="secondary" size="sm" onclick={() => void copyInvite()}>
                  <CopyLabel label={t('action.copyUrl')} {copied} />
                </Button>
              {/snippet}
            </FieldRow>
          {/if}
        </div>
      {/if}
    </div>

    {#if loadFailed}
      <div class="row">
        <div class="row-extra">
          <Notice
            variant="inline"
            tone="danger"
            actions={[{ id: 'retry', label: t('action.retry'), loading: retrying, onclick: () => void retryEditors() }]}
          >
            {t('editors.loadFailed')}
          </Notice>
        </div>
      </div>
    {/if}

    {#if editors.editors.length > 0}
    <div class="row-list" role="list" aria-labelledby={edLabelId}>
    {#each editors.editors as ed (ed.channelId)}
      {const id = $derived(`${uid}-e-${ed.channelId}`)}
      <div class="row" role="listitem" data-editor={ed.channelId}>
        <div class="row-main">
          <span class="row-label" id="{id}-l"><bdi>{name(ed.channelName)}</bdi></span>
          <span class="row-help" id="{id}-h">
            {ed.status === 'pending'
              ? keepSepWithPrev(t('editors.waiting', { date: dayText(ed.since, clock.now) }))
              : t('editors.since', { date: dayText(ed.since, clock.now) })}
          </span>
        </div>
        <div class="row-control">
          <Button
            size="sm"
            loading={editors.removing.has(ed.channelId.toLowerCase())}
            aria-label={t('a11y.removeEditor', { name: shownName(ed.channelName) })}
            aria-disabled={offline ? 'true' : undefined}
            aria-describedby={offline ? accountHelpId : `${id}-h`}
            onclick={() => void removeEditor(ed)}
          >
            {t('editors.remove')}
          </Button>
        </div>
        {#if editors.rowError.get(ed.channelId.toLowerCase())}
          <div class="row-extra">
            <Notice variant="inline" tone="danger">{editors.rowError.get(ed.channelId.toLowerCase())}</Notice>
          </div>
        {/if}
      </div>
    {/each}
    </div>
    {/if}

    {#if editors.delegated.length > 0}
      <div class="row row-head">
        <div class="row-main">
          <span class="row-label" id={dlLabelId}>{t('delegated.title')}</span>
          <span class="row-help">{t('delegated.help')}</span>
        </div>
      </div>
      <div class="row-list" role="list" aria-labelledby={dlLabelId}>
      {#each editors.delegated as ch (ch.channelId)}
        {const id = $derived(`${uid}-d-${ch.channelId}`)}
        <div class="row" role="listitem" data-delegated={ch.channelId}>
          <div class="row-main">
            <span class="row-label" id="{id}-l"><bdi>{name(ch.channelName)}</bdi></span>
            {#if ch.since != null}
              <span class="row-help" id="{id}-h">{t('editors.since', { date: dayText(ch.since, clock.now) })}</span>
            {/if}
          </div>
          <div class="row-control">
            <Button
              size="sm"
              loading={editors.leaving.has(ch.channelId.toLowerCase())}
              aria-label={t('a11y.leaveDelegation', { name: shownName(ch.channelName) })}
              aria-disabled={offline ? 'true' : undefined}
              aria-describedby={offline ? accountHelpId : ch.since != null ? `${id}-h` : undefined}
              onclick={() => askLeave(ch)}
            >
              {t('delegated.leave')}
            </Button>
          </div>
          {#if editors.leaveError.get(ch.channelId.toLowerCase())}
            <div class="row-extra">
              <Notice variant="inline" tone="danger">{editors.leaveError.get(ch.channelId.toLowerCase())}</Notice>
            </div>
          {/if}
        </div>
      {/each}
      </div>
    {/if}
  {/if}
  <CookieSection />
</SettingsSection>
{#if auth.signedIn}
  <ConfirmDialog
    open={leaveAsk !== null}
    title={t('dialog.leave.title')}
    target={cleanDisplayText(leaveShown?.channelName ?? '')}
    body={t('dialog.leave.body')}
    onclose={() => (leaveAsk = null)}
    returnFocus={() => makeBtn?.focus()}
    primary={{ id: 'keep', label: t('dialog.leave.keep'), onclick: () => (leaveAsk = null) }}
    secondary={{ id: 'leave', tone: 'danger', label: t('delegated.leave'), onclick: confirmLeave }}
  />
{/if}

<style>
  /* 도움말 둘째 줄 문장(editors.pending.replaceNote): 첫 줄 상태 조각과 다른 줄(검증 v2 copy-1) */
  .help-note {
    display: block;
  }
  /* 만든 직후 초대 주소: 읽기 전용 칸 모양(.field[readonly]와 같은 면)의 감긴 글. 자르지 않는다(DC-78 ③ (다), DC-70과 같은 처리) */
  .invite-url {
    background: var(--surface-2);
    overflow-wrap: anywhere;
    white-space: normal;
  }
  .row-extra {
    flex: 1 0 100%;
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
  }
</style>
