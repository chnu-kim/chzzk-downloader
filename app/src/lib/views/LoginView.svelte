<script lang="ts">
  // 로그인 화면(S3, system/patterns.md §13, worker.md §11.7·구현 중 변경 62). 뷰가 아니라 App의 게이트 분기다: 잠긴 동안 본문은 이것뿐이다.
  // 열(폭·패딩)은 App의 PageContainer가 소유한다. 스스로 authLogin을 부르지 않는다(설치 스모크는 자리표시 주소로 auth:true다).
  // 문구·버튼은 loginScreen 표(auth.ts)가 정한다 — 이 파일은 그 표를 그릴 뿐이고 버튼 구성을 바꾸지 않는다.
  import { onDestroy, tick } from 'svelte';
  import * as api from '../api';
  import { loginScreen } from '../auth';
  import { errorCopy, helpLinkLabel, toAppError } from '../copy/errors';
  import { t } from '../copy/ko';
  import CopyLabel from '../components/app/CopyLabel.svelte';
  import Button from '../components/ui/Button.svelte';
  import { CopiedLabel } from '../copyFeedback.svelte';
  import { openHelp } from '../help';
  import Link from '../components/ui/Link.svelte';
  import Icon from '../components/ui/Icon.svelte';
  import Notice from '../components/ui/Notice.svelte';
  import Spinner from '../components/ui/Spinner.svelte';
  import { auth } from '../stores/auth.svelte';
  import { jobs } from '../stores/jobs.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { SPINNER_STOP_MS } from '../timing';
  import { useDelayedLoading } from '../useDelayedLoading.svelte';

  // stuck 판정(남은 시간): pending일 때만 1초마다 다시 계산한다. 남은 시간은 화면에 쓰지 않는다(DC-83 83-2)
  let now = $state(Date.now());
  const status = $derived(auth.status);
  const screen = $derived(status ? loginScreen(status, now) : null);
  const pending = $derived(status?.state === 'pending' ? status.pending : null);
  // 회전 표시가 붙는 제목(대기·확인 중)은 마지막 낱말과 회전 표시를 한 덩어리로 감는다(회전 표시만 홀로 다음 줄에 남지 않게, M11 리뷰 D2)
  const titleCut = $derived(screen ? screen.title.lastIndexOf(' ') + 1 : 0);
  /**
   * 처음 로그인하는 화면(signedOut): 제목·주 단추·흐린 처리방침 링크만 둔다(ADR-0901).
   * 브라우저 쪽 취소(cancelled)도 같은 첫 화면이다(DC-84 ⑨)
   */
  const idle = $derived((status?.state === 'signedOut' || status?.state === 'cancelled') && screen?.kind === 'message');
  const uid = $props.id();
  /** 차단 화면의 조건 문장(채운 [다른 계정으로 로그인]의 aria-describedby, DC-84 ①) */
  const conditionId = `${uid}-condition`;
  // 상태 확인 스피너는 300ms 안에 끝나면 보이지 않는다(깜박임 방지, patterns.md §2.2)
  const checkingLoader = useDelayedLoading(() => screen?.kind === 'checking');

  $effect(() => {
    if (!pending) return;
    now = Date.now();
    const h = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(h);
  });

  let reopenEl: HTMLButtonElement | null = $state(null);
  let copyEl: HTMLButtonElement | null = $state(null);
  // [로그인 주소 복사]: 성공하면 라벨이 "복사했어요"로 2초 바뀐다(토스트 없음, DC-16)
  const loginUrlCopied = new CopiedLabel();
  onDestroy(() => loginUrlCopied.dispose());
  async function copyLoginUrl() {
    if (await auth.copyLoginUrl()) loginUrlCopied.flash();
  }

  /** 실패 알림(role=alert)이 낭독될 틈. 포커스 이동 낭독이 바로 끼어들어 알림을 끊지 않게 한다(patterns.md §13 로그인) */
  const FOCUS_AFTER_ALERT_MS = 1500;

  /**
   * 열지 못하면 단추 묶음 바로 다음의 결과 줄(danger Notice, role=alert)이 알리고(DC-84 ⑦), 다음 길([로그인 주소 복사])로
   * 포커스를 옮긴다. 그사이 사용자가 포커스를 다른 곳에 두었으면 빼앗지 않는다. 알림이 낭독된 뒤에 옮기고,
   * 결과 줄이 DOM에 없으면 옮기지 않는다: 알림 없이 포커스만 움직이면 이유를 알 수 없다.
   */
  async function reopen() {
    const failed = await auth.reopen();
    await tick();
    if (!failed || !reopenEl || document.activeElement !== reopenEl || !document.querySelector('[data-login-result="reopen"]')) return;
    setTimeout(() => {
      // 그 사이 결과 줄이 걷혔으면(상태·대기가 바뀌었거나 다시 열기가 성공했다) 옮기지 않는다
      if (copyEl && reopenEl && document.activeElement === reopenEl && auth.reopenFailed) copyEl.focus();
    }, FOCUS_AFTER_ALERT_MS);
  }

  function run(action: 'login' | 'reconnect') {
    if (action === 'login') void auth.login();
    else void auth.reconnect();
  }

  /** 개인정보 처리방침: 로그인 전에도 열린다(고정 Worker 경로를 브라우저로 열 뿐이다) */
  function openPrivacy() {
    api.openWebPage('privacy').catch((e) => toasts.push(errorCopy(toAppError(e), { place: 'other' }).title, 'danger'));
  }

  // 화면이 바뀌면(누른 버튼이 사라진다) 포커스가 body로 떨어지니 옮긴다. 첫 화면(idle: 잠긴 채 시작·사용 중 잠김)은
  // 그 화면의 주 단추(DC-07 ③), 그 밖의 화면은 제목(DC-82)
  let lastKey = '';
  $effect(() => {
    const k = `${status?.state}:${status?.reason ?? ''}`;
    if (k === lastKey) return;
    lastKey = k;
    void tick().then(() => {
      const a = document.activeElement;
      if (a && a !== document.body) return;
      (document.querySelector<HTMLElement>('[data-login-primary]') ?? document.querySelector<HTMLElement>('[data-view-heading]'))?.focus();
    });
  });
</script>

{#if screen}
  <div class="login">
    <section class={['surface', 'panel', idle && 'first']} aria-labelledby="login-title" data-login-state={status?.state}>
      <div class="head">
        <h2 id="login-title" class="title" tabindex="-1" data-focus-container data-view-heading data-login-part="title">
          {#if screen.problem}<span class="alert"><Icon name="circle-x" /></span>{/if}
          <!-- 제목 글자가 상태를 말한다(Spinner는 글자가 없다, aria-hidden). 회전은 SPINNER_STOP_MS 뒤 멈추고 호가 남는다(DC-83 83-1·DC-84 ⑩).
               대기는 지연 없이, 새 대기(기한이 바뀜)면 다시 돈다. 확인 중은 300ms 지연 뒤(patterns.md §2.2).
               회전 표시는 제목 글자 줄 안의 마지막 낱말 바로 뒤에 붙여 함께 감는다: 제목 옆 칸을 따로 잡으면 아주 크게 320에서
               제목 칸이 낱말보다 좁아져 "브라우저에 / 서"처럼 낱말 가운데가 끊긴다(M11 리뷰 D2) -->
          <span class="title-text"
            >{screen.title.slice(0, titleCut)}<span class={['title-tail', (screen.kind === 'pending' || screen.kind === 'checking') && 'keep']}
              >{screen.title.slice(titleCut)}{#if screen.kind === 'checking' && checkingLoader.visible}<span class="spin"><Spinner stopAfterMs={SPINNER_STOP_MS} /></span>{/if}{#if screen.kind === 'pending' && pending}{#key pending.expiresAt}<span class="spin"><Spinner
                  stopAfterMs={SPINNER_STOP_MS}
                /></span>{/key}{/if}</span
            ></span
          >
        </h2>
      </div>

      {#if screen.kind === 'pending' && pending}
        <p class="body">{t('auth.pending.body')}</p>
        <div class="buttons fit-row">
          <Button variant="primary" bind:el={reopenEl} loading={auth.isBusy('reopen')} onclick={() => void reopen()}>{t('auth.reopen')}</Button>
          <Button disabled={auth.isBusy('cancel')} onclick={() => void auth.cancel()}>{t('common.cancel')}</Button>
        </div>
        <!-- 결과 줄(그 단추 묶음 바로 다음) → 90초 안내 순서(DC-84 ⑦). 둘 다 단추 묶음 아래라 단추 자리가 바뀌지 않는다(DC-83 83-5) -->
        {#if auth.reopenFailed}
          <Notice tone="danger" data-login-result="reopen">{t('toast.browserOpenFailed')}</Notice>
        {/if}
        {#if screen.stuck}
          <Notice
            tone="warning"
            data-login-stuck=""
            actions={[{ id: 'relogin', label: t('auth.relogin'), loading: auth.isBusy('login'), onclick: () => void auth.restartLogin() }]}
          >
            {t('auth.pending.stuck')}
          </Notice>
        {/if}
        <div class="help-block">
          <p class="help">{t('auth.browserHelp')}</p>
          <div class="link fit-row">
            <!-- 동작이라 단추(secondary, DC-14 14.1 [로그인 주소 복사]). 상자 변이 본문 시작선에 선다(14.5) -->
            <Button size="sm" bind:el={copyEl} disabled={auth.isBusy('copy')} onclick={() => void copyLoginUrl()}>
              <CopyLabel label={t('auth.copyLoginUrl')} copied={loginUrlCopied.on} />
            </Button>
          </div>
        </div>
        <p class="help">{t('auth.pending.sameDevice')}</p>
      {:else}
        <!-- data-login-part: 거부 네 화면의 상대 순서(제목 → 본문 → 채널 행 → 힌트 → 도움말 링크 → [조건] → 단추 묶음 → [다른 계정 줄])를
             하네스 help/consistent-order가 잰다(DC-27 T27.4·DC-84 ③) -->
        {#if screen.body}<p class="body" role={screen.problem ? 'alert' : undefined} data-login-part="body">{screen.body}</p>{/if}
        {#if screen.channelRow}<p class="help" data-login-part="channel">{screen.channelRow}</p>{/if}
        {#if screen.hint}<p class="help" data-login-part="hint">{screen.hint}</p>{/if}
        {#if screen.help}
          <!-- 같은 화면 안 다음 행동(UI 개편 DC-27): 거부 네 화면 모두 힌트 다음·[차단: 조건 문장]·단추 묶음 앞의 같은 자리(DC-84 ③, 3.2.6) -->
          <div class="link" data-login-help="" data-login-part="help">
            <Link variant="web" onclick={() => screen?.help && void openHelp(screen.help)} label={helpLinkLabel(screen.help)} />
          </div>
        {/if}
        {#if screen.otherAccount === 'condition'}
          <!-- 차단: 조건 문장은 단추 묶음 바로 앞이고 채운 단추가 이 문장으로 설명된다(DC-84 ①③) -->
          <p class="help" id={conditionId} data-login-part="condition">{t('auth.otherAccount.help')}</p>
        {/if}
        {#if screen.buttons.length > 0}
          <!-- 처음 로그인의 주 버튼은 전폭(stack)이라 fit-row를 두지 않는다: 아주 크게 320에서 라벨이 안쪽 여백에 1~2px 닿을 뿐인데
               줄을 바꾸면 두 줄 단추가 된다(테두리 밖으로 나가는 것은 fit-row 줄의 secondary다, M2 리뷰 D3) -->
          <div class={['buttons', idle ? 'stack' : 'fit-row']} data-login-part="buttons">
            {#each screen.buttons as b (b.action + b.label)}
              {#if b.variant === 'primary'}
                <Button
                  variant="primary"
                  size={idle ? 'lg' : 'md'}
                  data-login-primary={idle ? true : undefined}
                  aria-describedby={screen.otherAccount === 'condition' ? conditionId : undefined}
                  loading={auth.isBusy(b.action)}
                  onclick={() => run(b.action)}>{b.label}</Button
                >
              {:else}
                <Button variant="secondary" disabled={auth.isBusy(b.action)} onclick={() => run(b.action)}>{b.label}</Button>
              {/if}
            {/each}
          </div>
        {/if}
        <!-- [다시 연결] 실패: 단추 묶음 바로 다음의 결과 줄(warning, role=status, DC-84 ⑦). 되풀이면 비웠다 다시 채운다(⑧) -->
        {#if auth.reconnectFailed && screen.kind === 'message'}
          <Notice tone="warning" data-login-result="reconnect">{auth.reconnectFailText}</Notice>
        {/if}
        {#if screen.buttonsHelp}<p class="help" data-login-buttons-help="">{screen.buttonsHelp}</p>{/if}
        {#if idle}
          <div class="privacy">
            <Link variant="web" class="text-link-muted" onclick={openPrivacy} label={t('auth.privacy')} />
          </div>
        {/if}
      {/if}

      {#if screen.otherAccount === 'link'}
        <!-- 완결 문장 하나 + 따로 선 단추(로그인 동작이라 링크가 아니다, DC-14 14.1·DC-15. 단추 글자가 문장의 일부가 되지 않는다, content.md §2) -->
        <p class="help" data-login-part="other">{t('auth.otherAccount.help')}</p>
        <div class="link fit-row">
          <Button size="sm" disabled={auth.isBusy('login')} onclick={() => run('login')}>
            {t('auth.otherAccount')}
          </Button>
        </div>
      {/if}
    </section>

    <!-- 패널 아래 한 줄: 로그인 화면이 열린 동안 받던 다운로드가 어떻게 되는지 -->
    {#if jobs.activeCount > 0}
      <p class="note">{t('auth.runningNote', { n: jobs.activeCount })}</p>
    {:else if jobs.interruptedCount > 0}
      <p class="note">{t('banner.resumeNeedsLogin', { n: jobs.interruptedCount })}</p>
    {/if}
  </div>
{/if}

<style>
  /* 폭 400·제목 24·단추 44는 브라우저의 로그인·약관 동의 판과 같은 비율이다(ADR-0901, patterns.md §13 규칙 1).
     폭과 위치는 모든 로그인 상태가 같다: 상태가 바뀌어도 판이 옆이나 위아래로 튀지 않는다. 가운데 정렬과 큰 제목은 제목·단추·링크뿐인 처음 화면만이다 */
  .login {
    display: flex;
    flex-direction: column;
    gap: var(--space-12);
    width: calc(var(--space-96) * 4 + var(--space-16));
    max-width: 100%;
    margin: calc(var(--space-64) + var(--space-24)) auto 0;
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-12);
    padding: var(--space-20);
  }
  .panel.first {
    padding: var(--space-40) var(--space-32);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-8);
  }
  .first .head {
    justify-content: center;
    text-align: center;
  }
  /* 아이콘은 첫 줄 옆(검증 v1 visual2-9): 제목이 두 줄로 감기면 두 줄 사이 가운데가 아니라 첫 줄 가운데에 선다(Notice·라디오와 같은 첫 줄 정렬) */
  .title {
    display: inline-flex;
    align-items: flex-start;
    gap: var(--space-8);
    min-width: 0;
    color: var(--fg);
    font-size: var(--text-display);
    line-height: var(--leading-display);
    font-weight: var(--weight-strong);
  }
  /* 24/32. 아주 크게에서는 글자 크기 설정을 따라 더 커진다 */
  .first .title {
    font-size: max(var(--text-display), var(--space-24));
    line-height: max(var(--leading-display), var(--space-32));
  }
  .title-text {
    min-width: 0;
  }
  /* 회전 표시는 글자 줄 안의 원자 인라인이다: 마지막 낱말과 한 덩어리(줄바꿈 없음)로 감겨 홀로 다음 줄에 남지 않는다 */
  .title-tail.keep {
    white-space: nowrap;
  }
  /* 회전 표시를 감싼 칸(:global 없이 자리를 잡는다, design-lint DS3). inline-flex의 바탕선은 회전 표시 아래 변이다 */
  .spin {
    display: inline-flex;
    /* 회전 표시 가운데를 글자 바탕선 위 0.43em에: 한글 글자 상자 가운데와 맞는다(실측 ±0.2px, 기본·크게·아주 크게) */
    vertical-align: calc(0.43em - var(--icon-md) / 2);
    margin-inline-start: var(--space-8);
    /* 위아래 음수 여백으로 여백 상자 높이를 0으로: 회전 표시가 글자 줄 높이를 키우지 않는다(확인 중 300ms 뒤 나타날 때 아래 내용이 밀리지 않게) */
    margin-block: calc(var(--icon-md) / -2);
  }
  .alert {
    display: inline-flex;
    flex: none;
    /* 첫 줄 높이 안 가운데: 줄 높이 칸을 잡고 그 안에서 아이콘을 가운데에 둔다 */
    align-items: center;
    height: var(--leading-display);
    color: var(--danger-ink);
  }
  .body {
    color: var(--fg);
    line-height: var(--leading-read);
  }
  .help,
  .note {
    color: var(--fg-muted);
    line-height: var(--leading-read);
  }
  .help-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--gap-sibling);
  }
  /* 처음 로그인: 주 버튼이 전폭이고 높이가 44다(격자 줄의 최소 높이를 버튼이 채운다). 제목과 24 간격 */
  .buttons.stack {
    display: grid;
    grid-auto-rows: minmax(calc(var(--space-40) + var(--space-4)), auto);
    margin-top: var(--space-12);
  }
  .privacy {
    display: flex;
    justify-content: center;
    margin-top: var(--space-4);
  }
</style>
