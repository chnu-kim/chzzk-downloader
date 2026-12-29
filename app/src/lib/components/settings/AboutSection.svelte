<script lang="ts">
  // 정보 7요소(patterns.md §14.4): 앱 이름 · 버전 · [정보 복사] · 비공식 고지 · 처리방침 · 오픈소스 라이선스, [업데이트 확인] + 결과 한 줄.
  // [정보 복사] 아래에 복사될 글을 미리 보는 펼침 하나(F3 DC-F3.3, AF-07).
  // 저작권 줄은 그리지 않는다(소유자 문구가 정해지지 않았다).
  import { tick, untrack } from 'svelte';
  import * as api from '../../api';
  import type { AppError, AppFolder } from '../../bindings';
  import { t } from '../../copy/ko';
  import { aboutReportInput } from '../../aboutInput';
  import { buildAboutReport, copyAboutReport, stampReportTime } from '../../report';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import CopyLabel from '../app/CopyLabel.svelte';
  import { onDestroy } from 'svelte';
  import { auth } from '../../stores/auth.svelte';
  import { channels } from '../../stores/channels.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { crash } from '../../stores/crash.svelte';
  import { guide } from '../../stores/guide.svelte';
  import { whenText } from '../../when';
  import { settings } from '../../stores/settings.svelte';
  import { ui } from '../../stores/ui.svelte';
  import { update } from '../../stores/update.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { updateProgressText } from '../../banners';
  import { formatFileSize, formatPercent, sizeBaseOf } from '../../format/bytes';
  import { keepSepWithPrev } from '../../format/display';
  import { useDelayedLoading } from '../../useDelayedLoading.svelte';
  import AppMark from '../ui/AppMark.svelte';
  import Button from '../ui/Button.svelte';
  import Disclosure from '../ui/Disclosure.svelte';
  import Icon from '../ui/Icon.svelte';
  import Link from '../ui/Link.svelte';
  import ReportBlock from '../ui/ReportBlock.svelte';
  import { TONE_ICON } from '../ui/Notice.svelte';
  import { HLSJS_VERSION, aboutLicenseRow } from '../../licenses';
  import { ICON_SET_VERSION } from '../ui/icons';
  import SettingsRow from '../ui/SettingsRow.svelte';
  import Skeleton from '../ui/Skeleton.svelte';
  import Switch from '../ui/Switch.svelte';
  import SettingsSection from './SettingsSection.svelte';

  let { onerror }: { onerror: (e: AppError) => void } = $props();

  let headingEl: HTMLHeadingElement | null = $state(null);

  // [문제 보고용 정보 복사]: 성공하면 라벨이 "복사했어요"로 2초 바뀐다(토스트 없음, DC-F3.2·DC-16)
  const reportCopied = new CopiedLabel();
  onDestroy(() => reportCopied.dispose());
  async function copyAbout() {
    if (await copyAboutReport(aboutReportInput())) reportCopied.flash();
  }

  // [복사할 내용] 펼침(DC-F3.3): 기본 접힘이고 열림 상태를 저장하지 않는다(화면을 떠났다 오거나 새로고침하면 접힘).
  // 펼친 동안 블록 = 지금 복사하면 들어갈 글(같은 빌더, 이미 가진 스토어 값만 읽어 네트워크·command 0, R13).
  // 시각 줄(`time`)은 펼친 때 또는 다른 값이 바뀐 때의 시각이다. 받는 중에는 진행 이벤트(250ms)마다 jobs 스토어가 새 객체가
  // 되어 빌더가 다시 돈다: 시각을 고정한 본문이 같으면 글을 바꾸지 않아 선택이 풀리지 않는다(F3-M4 리뷰 D1)
  const PREVIEW_EPOCH = new Date(0);
  let reportShown = $state(false);
  const previewBody = $derived(reportShown ? buildAboutReport(aboutReportInput(), PREVIEW_EPOCH) : '');
  const previewText = $derived(previewBody === '' ? '' : stampReportTime(previewBody, new Date()));

  // macOS 메뉴 "…에 관하여"(`menu-about`): 설정 화면이 열리면 이 절 제목으로 포커스를 옮기고 보이는 곳으로 스크롤한다.
  // 요청은 한 번 쓰고 비운다(남겨 두면 설정을 다시 열 때마다 이 절로 끌려온다)
  $effect(() => {
    if (!ui.focusAbout || !headingEl) return;
    const el = headingEl;
    untrack(() => (ui.focusAbout = false));
    void tick().then(() => {
      el.focus();
      el.scrollIntoView?.({ block: 'start' });
    });
  });

  const info = $derived(settings.info);

  // 크래시 보고 자동 보내기 스위치(f2 C-f2-10·11, 사양 보충 S-5: 정보 절, 복사할 내용 펼침 위). 상태는 `AppInfo.crashReportAuto`
  // (유효값)이고 쓰기는 `resolve_crash_report`뿐이다(M-5). 켜기 = D10 자동 판을 연다(동의해야 켜진다, 그 동안 스위치는 꺼짐),
  // 끄기 = 곧바로 철회 + C-f2-12 토스트. 스위치 글(aria-checked)은 늘 셸 값이라 D10 [보내지 않기]·Esc 뒤 꺼진 채 남는다
  let autoSwitch = $state(false);
  $effect.pre(() => {
    autoSwitch = info?.crashReportAuto ?? false;
  });
  function toggleAuto(on: boolean) {
    autoSwitch = info?.crashReportAuto ?? false;
    if (on) crash.openConsent('auto');
    else void crash.turnOff();
  }

  // 자동 판 미리 보기(M-4, DC-F2.12): 기록이 있고 자동 보내기가 켜진 동안 흔적 줄 아래 펼침 하나(기본 접힘, 열림을 저장하지 않음).
  // 블록 = 셸이 보낼(또는 보낸) 바이트 그대로. 기록·설정이 다시 읽히면(`settings.loadInfo`) 본문도 다시 읽는다
  let autoPreviewOpen = $state(false);
  // 이 OS에서 보낼 수 없으면(`features.crashReport` 거짓) 스위치와 함께 숨긴다(app.md 구현 중 변경 654)
  const autoPreviewOn = $derived(
    !!info?.features.auth && !!info.features.crashReport && !!info.crashReportAuto && crash.notice !== null,
  );
  $effect(() => {
    if (autoPreviewOn && crash.notice) void crash.loadPreview();
  });

  // 비정상 종료 흔적 한 줄(f1 C-f1-7): 기록이 있는 동안(확인과 무관, 7일까지). 시각은 when.ts 표기, 분 시계를 따른다
  const crashAt = $derived.by(() => {
    const c = crash.notice?.crash;
    if (!c) return null;
    return c.exit === 'panic' ? c.panickedAt : c.detectedAt;
  });
  // 라이선스 행: 이름 버전 (라이선스) · …(항목 집합은 Worker /licenses와 맞춘다, DC-80 T80.2)
  const licenseRow = aboutLicenseRow({ Lucide: ICON_SET_VERSION, 'hls.js': HLSJS_VERSION });
  const loading = useDelayedLoading(() => !settings.info);

  /** [업데이트 확인] 결과 한 줄 */
  const checkText = $derived.by(() => {
    switch (update.check) {
      case 'checking':
        return t('settings.about.checking');
      case 'upToDate':
        return t('settings.about.upToDate');
      // 오프라인도 같은 글이다(content.md §3.1-3·§4 '우리 Worker': 업데이트 문구에 서버 이름·이유 겹침 없음, decisions 개정 28 ②). 톤만 다르다
      case 'failed':
      case 'offline':
        return t('settings.about.checkFailed');
      case 'untrusted':
        // 배너 제목(update.untrusted)을 빌리지 않는다(UI 개편 DC-65 R65-4)
        return t('settings.about.checkUntrusted');
      case 'available':
        // 설치 결과 등으로 available이 비었으면 줄을 숨긴다(빈 버전을 보이지 않게)
        return update.available ? t('update.banner', { version: update.available.version }) : '';
      default:
        return '';
    }
  });

  /**
   * 결과 넷의 아이콘(DC-35, DF-44): 최신 = 체크(성공색 없음, D10), 확인 실패·확인 불가 = 오류, 오프라인 = 경고. 톤 아이콘은 Notice와 같다.
   * 확인 중·새 버전 있음은 결과 아이콘이 없다
   */
  const checkTone = $derived<'success' | 'warning' | 'danger' | null>(
    update.check === 'upToDate'
      ? 'success'
      : update.check === 'offline'
        ? 'warning'
        : update.check === 'failed' || update.check === 'untrusted'
          ? 'danger'
          : null,
  );

  // 결과 줄 [지금 업데이트](UI 개편 DC-64 ②, DF-45): 결과가 새 버전이면 그 줄에서 바로 설치한다(배너와 같은 `update.install()`).
  // 받는 중·설치 중에는 라벨 그대로 aria-disabled이고, 배너와 같은 함수가 만든 진행 글을 옆에 보이며 그 글을 가리킨다.
  // 진행 글은 결과 줄의 라이브 영역(role=status) 밖이다: 낭독은 배너 쪽 하나(T64.4)
  const aboutUid = $props.id();
  const progressId = `${aboutUid}-update-progress`;
  const progressText = $derived(
    updateProgressText({ phase: update.phase, received: update.received, total: update.total }, (n) => formatFileSize(n, sizeBaseOf(platform.os)), formatPercent),
  );
  const showInstall = $derived(update.check === 'available' && (update.available !== null || update.busy));

  /** 확인 실패 줄 아래 한 줄: 지금 버전은 계속 쓸 수 있다는 안내(`update.failed`의 도움말과 같은 키) */
  const checkHelp = $derived(update.check === 'failed' ? t('common.keepUsing') : '');

  async function openFolder(kind: AppFolder) {
    try {
      await api.openAppFolder(kind);
    } catch (e) {
      onerror(e as AppError);
    }
  }

  /** 웹 링크(바뀐 점·개인정보 처리방침·오픈소스 라이선스): Worker 페이지를 외부 브라우저로 연다(DC-15·DC-80) */
  async function openPage(page: 'changes' | 'privacy' | 'licenses') {
    try {
      await api.openWebPage(page);
    } catch (e) {
      onerror(e as AppError);
    }
  }
</script>

<SettingsSection title={t('settings.about.title')} focusable bind:headingEl>
  <!-- 이름·버전·동작과 업데이트 결과 줄. 결과 줄이 role=status라 SettingsRow 대신 같은 클래스로 직접 짠다 -->
  <div class="row about-head">
    <!-- 정보 절 머리 마크 64px(DC-01, 장식) -->
    <AppMark place="about" />
    <div class="row-main">
      <span class="row-label">{t('app.title')}</span>
      <span class="row-help num">
        {#if info}
          {t('settings.about.version', { app: info.version })}
        {:else if loading.visible}
          <Skeleton variant="line" width="half" />
        {/if}
      </span>
    </div>
    <div class="row-control">
      {#if auth.signedIn}
        <Button size="sm" disabled={update.check === 'checking'} onclick={() => void update.checkNow()}>
          {t('settings.about.checkUpdate')}
        </Button>
      {/if}
      <Button size="sm" onclick={() => void copyAbout()}>
        <CopyLabel label={t('action.copyReport')} copied={reportCopied.on} />
      </Button>
    </div>
    {#if auth.signedIn}
      <span class="row-help status" role="status"
        >{#if checkTone && checkText}<span class="status-line"
            ><span class="status-icon tone-{checkTone}"><Icon name={TONE_ICON[checkTone]} size="sm" /></span><span>{checkText}</span></span
          >{:else}{checkText}{/if}{#if checkHelp}<span class="status-help">{checkHelp}</span>{/if}</span
      >
      {#if showInstall}
        <span class="row-help update-line" data-about-update>
          <!-- 배너 진행 글과 같은 글자(가운뎃점을 앞 조각에 붙임, MG1) -->
          {#if progressText}<span id={progressId}>{keepSepWithPrev(progressText)}</span>{/if}
          <Button
            size="sm"
            aria-disabled={update.busy || update.pending ? 'true' : undefined}
            aria-describedby={progressText ? progressId : undefined}
            onclick={() => void update.install()}>{t('update.install')}</Button
          >
        </span>
      {/if}
    {/if}
  </div>

  {#if channels.list.length > 0}
    <SettingsRow label={t('guide.settings.title')} help={t(guide.canTour ? 'guide.settings.help' : 'guide.settings.blocked.help')} data-guide-start>
      {#snippet control({ labelId, helpId })}
        <Button
          size="sm"
          aria-disabled={guide.canTour ? undefined : 'true'}
          aria-describedby={[labelId, helpId].filter(Boolean).join(' ')}
          onclick={() => guide.openTour()}>{t('guide.start')}</Button
        >
      {/snippet}
    </SettingsRow>
  {/if}

  {#if crashAt !== null}
    <!-- 비정상 종료 흔적(f1 DC-F1.4): 이 줄이 있는 동안 [복사]·[복사할 내용]에 크래시 줄이 함께 실린다(DC-F3.4) -->
    <div class="row crash-trace">
      <p class="read">{t('crash.trace', { time: whenText(crashAt, clock.now) })}</p>
    </div>
    {#if autoPreviewOn && crash.preview !== null}
      <!-- 자동 판 미리 보기(M-4): 제목 E-12, caption은 D10과 같은 E-11 -->
      <div class="row preview-row" data-crash-auto-preview>
        <div class="preview">
          <Disclosure variant="inline" title={t('crash.preview.autoTitle')} bind:open={autoPreviewOpen}>
            {#if autoPreviewOpen}
              <p class="preview-caption">{t('crash.preview.caption')}</p>
              <ReportBlock text={crash.preview} />
            {/if}
          </Disclosure>
        </div>
      </div>
    {/if}
  {/if}

  {#if info?.features.auth && info.features.crashReport}
    <!-- 자동 보내기 스위치(f2): Worker 없는 빌드는 요소 0(DC-F2.9, AC-F2-18). 이 OS에서 보낼 수 없어도(features.crashReport 거짓) 요소 0(app.md 구현 중 변경 654) -->
    <SettingsRow label={t('settings.crashReportAuto')} help={t('settings.crashReportAuto.help')} data-crash-auto>
      {#snippet control({ labelId, helpId })}
        <Switch bind:value={autoSwitch} labelledby={labelId} aria-describedby={helpId} onchange={toggleAuto} />
      {/snippet}
    </SettingsRow>
  {/if}

  <!-- 복사할 내용 펼침(F3 DC-F3.3): caption은 블록 바로 앞 DOM(설명 연결 대신 순서로 읽힌다). 블록은 Tab을 받지 않는다 -->
  <div class="row preview-row">
    <div class="preview">
      <Disclosure variant="inline" title={t('about.preview.title')} bind:open={reportShown}>
        {#if reportShown}
          <p class="preview-caption">{t('about.preview.caption')}</p>
          <ReportBlock text={previewText} />
        {/if}
      </Disclosure>
    </div>
  </div>

  <!-- 링크 줄(DC-15·DC-80): 웹 페이지 셋은 [개인정보 처리방침]과 같은 표시 조건(features.auth, 릴리스는 늘 보임), 폴더 둘은 늘 -->
  <div class="row link-row">
    {#if info?.features.auth}
      <Link variant="web" onclick={() => void openPage('changes')} label={t('settings.about.changes')} />
      <Link variant="web" onclick={() => void openPage('privacy')} label={t('auth.privacy')} />
      <Link variant="web" onclick={() => void openPage('licenses')} label={t('settings.about.licenses')} />
    {/if}
    <Link variant="folder" onclick={() => void openFolder('config')} label={t('common.openConfigFolder')} />
    <Link variant="folder" onclick={() => void openFolder('logs')} label={t('settings.about.openLogs')} />
  </div>

  <SettingsRow label={t('settings.about.licenses')} value={licenseRow} class="num" />

  <div class="row">
    <p class="read">{t('notice.unofficial')}</p>
  </div>
</SettingsSection>

<style>
  /* 결과 글자는 본문 색(DC-35 T35.6: 결과 넷이 회색 하나로 묻히지 않게). 도움말 줄(status-help)은 회색 그대로 */
  .status {
    flex: 1 1 100%;
    color: var(--fg);
  }
  /* 결과 줄 [지금 업데이트]와 진행 글(DC-64 ②): 결과 줄 바로 아래 한 줄, 좁으면 단추가 다음 줄로 */
  .update-line {
    flex: 1 1 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-8);
    color: var(--fg);
  }
  .status-line {
    display: flex;
    align-items: flex-start;
    gap: var(--space-4);
  }
  .status-help {
    color: var(--fg-muted);
  }
  /* 마크(64px)가 든 머리 행(M5 리뷰 3): 이름·버전 묶음은 글자 6자 폭(6em)에서 시작해 남는 폭을 받는다.
     공통 기준 50%면 720 창에서 마크 + 50% + 단추 둘이 행 폭을 넘겨 단추가 다음 줄로 내려가고(DC-01 "720×520: 같음"),
     글 전체 폭(auto)이면 좁은 창에서 이름이 마크 옆을 떠나고, 가장 긴 낱말 폭(min-content)이면 아주 크게 720에서 이름이
     음절마다 꺾인다. 6em이면 기본 720은 한 줄, 아주 크게 720·320은 단추 묶음이 먼저 다음 줄로 감기고 이름은 마크 옆에 남는다 */
  .about-head .row-main {
    flex-basis: 6em;
  }
  /* 결과가 없으면 줄이 없는 것처럼 접는다(role=status 자리는 늘 있어야 알림이 읽힌다) */
  .status-help {
    display: block;
  }
  .status:empty {
    margin-block-start: calc(0px - var(--gap-sibling));
  }
  /* 펼침이 행 폭 전체를 쓴다(블록의 긴 줄은 블록 안에서 감긴다) */
  .preview {
    flex: 1 1 100%;
    min-width: 0;
  }
  .preview-caption {
    margin: 0 0 var(--gap-label);
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .read {
    margin: 0;
    color: var(--fg-muted);
    font-size: var(--text-body);
    line-height: var(--leading-read);
  }
</style>
