<script lang="ts">
  // 네이버 로그인 정보: 계정 절의 마지막 펼침 행(patterns.md §14.4, UI 개편 DC-74). 쿠키 입력은 사용자가 펼쳤을 때만 DOM에 있다.
  // 저장된 쿠키 값은 Rust가 다시 보내지 않으므로 입력칸은 늘 비어서 시작하고, 저장·지우기 뒤에도 비운다. "저장됨 / 저장된 값 없음"만 보인다.
  // 그 상태 글은 펼침 행 머리의 라벨 아래 설명 자리 한 곳에만 있고(DC-79, 안쪽 스위치 행에는 없음), 값이 없어 사용 스위치가 꺼진
  // 이유도 이 글이 말한다(문구표: settings.cookie.notSaved 재사용). 사용 스위치의 aria-describedby는 이 머리 상태 글이다.
  import { onDestroy, tick } from 'svelte';
  import type { AppError } from '../../bindings';
  import { errorCopy } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { noticeHelp, reportActions } from '../../help';
  import { revealFromHead } from '../../reveal';
  import { shortcutText } from '../../platform';
  import { platform } from '../../stores/platform.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import Disclosure from '../ui/Disclosure.svelte';
  import FieldRow from '../ui/FieldRow.svelte';
  import ErrorDetails from '../app/ErrorDetails.svelte';
  import Notice from '../ui/Notice.svelte';
  import SecretField from '../ui/SecretField.svelte';
  import SettingsRow from '../ui/SettingsRow.svelte';
  import Switch from '../ui/Switch.svelte';

  /** 네이버 로그인 쿠키 이름(문구가 아니라 코드 상수, content.md §2 기술 상수) */
  const COOKIE_A = 'NID_AUT';
  const COOKIE_B = 'NID_SES';

  let open = $state(false);
  let nidAut = $state('');
  let nidSes = $state('');
  let busy = $state(false);
  let error = $state<AppError | null>(null);
  let missing = $state(false);
  let root: HTMLElement | null = $state(null);
  let switchEl: HTMLButtonElement | null = $state(null);
  const uid = $props.id();
  /** 머리의 상태 글(저장됨·저장된 값 없음) id: 사용 스위치의 설명 */
  const statusId = `${uid}-status`;
  /** 저장·지우기 오류 Notice id(입력 누락은 입력칸 설명이라 고정 id `cookie-missing`) */
  const errorId = `${uid}-error`;

  /** 입력칸 오류 표시는 설명 요소(`cookie-missing`)가 반드시 있어야 한다(InvalidProps) */
  function invalidProps(bad: boolean): { invalid: true; 'aria-describedby': string } | { invalid?: false } {
    return bad ? { invalid: true, 'aria-describedby': 'cookie-missing' } : {};
  }

  const saved = $derived(settings.dto?.naverCookiesSaved ?? false);
  const enabled = $derived(settings.dto?.useNaverCookies ?? false);
  // `settings`(설정 파일을 못 씀)는 B2 배너가 알리고 다시 보낸다(46). 여기서 또 보이면 B2로 고친 뒤에도 남는다.
  const errCopy = $derived(error && error.code !== 'settings' ? errorCopy(error, { place: 'cookie' }) : null);
  // 관리자에게 보내는 갈래(DC-27): [문제 보고용 정보 복사] + L2 report 링크(M12 리뷰 D2). 오류가 바뀌면 라벨을 되돌린다
  const reportCopied = new CopiedLabel();
  onDestroy(() => reportCopied.dispose());
  $effect(() => {
    void error;
    reportCopied.reset();
  });
  const errActions = $derived(reportActions(errCopy, error, settings.info, reportCopied));
  const steps = $derived([
    t('settings.cookie.howto.step1'),
    t('settings.cookie.howto.step2', { devtools: shortcutText(platform.os, 'devtools') }),
    t('settings.cookie.howto.step3'),
    t('settings.cookie.howto.step4', { cookieA: COOKIE_A, cookieB: COOKIE_B }),
  ]);

  // 오류 동작으로 들어오면 펼치고 그 자리로 간다: [네이버 로그인 정보 넣기…]·[다시 넣기…]는 첫 입력칸, [켜기…]는 사용 스위치
  $effect(() => {
    if (open) return;
    // 접으면 입력 중이던 값도 버린다(비밀값을 화면 밖에 남기지 않는다)
    nidAut = '';
    nidSes = '';
    missing = false;
  });

  $effect(() => {
    if (!ui.openCookieSection) return;
    const target = ui.cookieFocus;
    ui.openCookieSection = false;
    ui.cookieFocus = 'input';
    open = true;
    void tick().then(() => {
      root?.scrollIntoView?.({ block: 'start' });
      // [켜기…]로 왔으면 사용 스위치로. 그사이 값이 지워져 스위치가 비활성이면 첫 입력칸으로(넣는 길)
      if (target === 'switch' && switchEl && !switchEl.disabled) switchEl.focus();
      else root?.querySelector<HTMLElement>('input')?.focus();
    });
  });

  /**
   * 방금 생긴 오류를 보인다(decisions.md 개정 17): 펼침 행 머리(비활성 스위치의 이유 글)부터 오류·포커스까지가 한 화면에
   * 들어가면 머리를 맞추고, 안 들어가면 오류를 우선한다. 오류가 없으면(성공) 아무것도 하지 않는다
   */
  async function revealError() {
    await tick();
    const err = root?.querySelector<HTMLElement>(`#cookie-missing, #${errorId}`);
    if (root && err) revealFromHead(root, err, document.activeElement);
  }

  async function save() {
    missing = !nidAut.trim() || !nidSes.trim();
    error = null;
    if (missing) return revealError();
    busy = true;
    error = await settings.setCookies(nidAut, nidSes);
    busy = false;
    // `settings` 오류는 쿠키가 저장된 뒤 자동 켜기를 못 쓴 것이다(B2 배너가 알린다). 값은 이미 저장됐으니 비운다
    if (!error || error.code === 'settings') {
      nidAut = '';
      nidSes = '';
    }
    await revealError();
  }

  async function clear() {
    busy = true;
    missing = false;
    error = await settings.clearCookies();
    busy = false;
    nidAut = '';
    nidSes = '';
    await revealError();
  }

  async function toggle(on: boolean) {
    error = await settings.patch({ useNaverCookies: on });
  }
</script>

<!-- 그룹 상자의 행으로 바로 놓이도록 펼침 행(details)이 바깥 요소다. 바로가기(스크롤·포커스)는 그 요소를 쓴다 -->
<Disclosure
  variant="row"
  title={t('dialog.legacy.item.cookies')}
  description={saved ? t('settings.cookie.saved') : t('settings.cookie.notSaved')}
  descriptionId={statusId}
  bind:open
  bind:el={root}
>
  {#if open}
    <div class="cookie">
      {#key settings.revision}
        <!-- 스위치는 SettingsRow 안에서만(DC-21 21-5, M4 리뷰 D3). 저장 상태 글은 이 행이 아니라 펼침 행 머리에 한 번(DC-79).
             그래서 스위치 행을 패널 맨 위, 머리 바로 아래에 둔다: 비활성 이유(머리 상태 글)와 스위치가 한 화면에 함께 보이게 -->
        <div class="use">
          <SettingsRow label={t('settings.cookie.use')}>
            {#snippet control({ labelId })}
              <Switch value={enabled && saved} labelledby={labelId} aria-describedby={statusId} disabled={!saved || busy} onchange={toggle} bind:el={switchEl} />
            {/snippet}
          </SettingsRow>
        </div>
      {/key}

      <p class="why">{t('settings.cookie.body')}</p>
      <Notice tone="warning">{t('settings.cookie.help')}</Notice>

      <!-- 칸 둘과 그 아래 오류 글은 한 묶음이다: 칸 아랫변 → 오류 글 윗변 --space-8(DC-18 ①, T18.5). 묶음 밖 줄 사이는 --space-12 -->
      <div class="fields-err">
        <div class="fields">
          <FieldRow label={COOKIE_A}>
            {#snippet control({ labelId })}
              <SecretField labelledby={labelId} bind:value={nidAut} {...invalidProps(missing && !nidAut.trim())} aria-required="true" disabled={busy} />
            {/snippet}
          </FieldRow>
          <FieldRow label={COOKIE_B}>
            {#snippet control({ labelId })}
              <SecretField labelledby={labelId} bind:value={nidSes} {...invalidProps(missing && !nidSes.trim())} aria-required="true" disabled={busy} />
            {/snippet}
          </FieldRow>
        </div>

        {#if missing}
          <Notice id="cookie-missing" tone="danger">{t('settings.cookie.bothRequired')}</Notice>
        {:else if errCopy}
          <Notice id={errorId} tone="danger" title={errCopy.title} actions={errActions} help={noticeHelp(errCopy.helpId)} details={errCopy.detail ? errorDetails : undefined}>
            {#if errCopy.body}<p class="line">{errCopy.body}</p>{/if}
          </Notice>
        {/if}
      </div>

      <div class="acts">
        <Button loading={busy} onclick={save}>{t('common.save')}</Button>
        <!-- 확인 없이 곧바로 저장된 자격 증명을 지운다: danger(DC-14 14.3). 같은 줄 [저장]과 같은 secondary -->
        <Button tone="danger" icon="trash-2" disabled={busy || !saved} onclick={clear}>{t('settings.cookie.clear')}</Button>
        <span class="howto">
          <Disclosure title={t('settings.cookie.howto')} variant="inline">
            <ol class="steps">
              {#each steps as step, i (i)}<li>{step}</li>{/each}
            </ol>
          </Disclosure>
        </span>
      </div>
    </div>
  {/if}
</Disclosure>

{#snippet errorDetails()}<ErrorDetails detail={errCopy?.detail ?? ''} />{/snippet}

<style>
  .cookie {
    display: flex;
    flex-direction: column;
    gap: var(--space-12);
  }
  .fields-err {
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
  }
  .why {
    margin: 0;
    color: var(--fg-muted);
    line-height: var(--leading-read);
  }
  /* 펼침 안 다른 줄(제목·Notice·입력 칸)과 같은 왼쪽·오른쪽 변: 설정 행의 좌우 안쪽 여백(12)만큼 바깥으로 넓힌다 */
  .use {
    margin-inline: calc(-1 * var(--space-12));
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--gap-sibling);
  }
  .howto {
    margin-inline-start: auto;
  }
  .steps {
    margin: 0;
    padding-inline-start: var(--space-20);
    color: var(--fg-muted);
    line-height: var(--leading-read);
  }
  .line {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>
