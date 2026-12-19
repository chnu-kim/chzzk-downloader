<script lang="ts" module>
  // 판정·낭독은 순수 함수(lib/banners.ts)다. 예전 import 경로를 쓰는 테스트를 위해 다시 내보낸다
  export { bannerSpeech, crashBodyText, pickBanner, updateFailedText, type BannerKind, type BannerSpeechInput, type BannerState } from '../../banners';
</script>

<script lang="ts">
  // 배너 자리(patterns.md §1.4): 열의 첫 요소에 한 번에 하나. 무엇을 보일지는 banners store(`pickBanner` 순위)가 정한다.
  // B4 새 버전·진행·실패는 같은 배너 노드(UpdateBanner)다: 누른 단추의 포커스·라이브 영역이 끊기지 않게(worker.md 77, app.md 129).
  // 배너가 사라질 때 포커스는 App이 옮긴다(DC-07 ⑤(c)).
  import { onDestroy, untrack } from 'svelte';
  import * as api from '../../api';
  import { bannerShape, bannerSpeech, crashBodyText, resumeLabel, updateProgressText, updateProgressValue } from '../../banners';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { t } from '../../copy/ko';
  import { formatFileSize, formatPercent, sizeBaseOf } from '../../format/bytes';
  import { noticeHelp } from '../../help';
  import { engineFixText } from '../../platform';
  import { copyCrashReport } from '../../report';
  import { ThresholdText } from '../../spoken';
  import { announcer } from '../../stores/announce.svelte';
  import { auth } from '../../stores/auth.svelte';
  import { banners } from '../../stores/banners.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { crash } from '../../stores/crash.svelte';
  import { engine } from '../../stores/engine.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { update } from '../../stores/update.svelte';
  import { whenText } from '../../when';
  import Notice from '../ui/Notice.svelte';
  import UpdateBanner from './UpdateBanner.svelte';

  let resuming = $state(false);
  /** [모두 이어받기]를 누른 그때의 라벨: 누르는 동안 n이 줄어도 라벨·낭독을 바꾸지 않는다(DC-33 ②) */
  let resumingLabel = $state<string | null>(null);
  /** [다시 시도]로 시작한 설치 요청 중(첫 진행 이벤트·결과 전) */
  let retrying = $state(false);
  /** 실패 배너의 [업데이트 확인]이 같은 결과(untrusted)를 낸 횟수: 그때마다 배너를 한 번 다시 읽는다(R65-5) */
  let recheck = $state(0);

  const which = $derived(banners.which);

  function install() {
    retrying = update.failure === 'failed';
    void update.install().finally(() => (retrying = false));
  }

  /** 실패 배너에 다시 받을 새 버전이 있는가([다시 시도]). 없거나 서명 확인 실패면 해결 동작은 [업데이트 확인](R65-1) */
  const canRetry = $derived(update.failure === 'failed' && update.available !== null);

  /** 실패 배너 [업데이트 확인](R65-5): 확인 중 눌린 채, 같은 결과면 배너를 한 번 다시 읽고, 최신이면 배너가 사라지며 토스트 한 줄 */
  async function recheckUpdate() {
    const before = update.failure;
    await update.checkNow();
    if (update.check === 'upToDate') toasts.push(t('settings.about.upToDate'));
    else if (before === 'untrusted' && update.check === 'untrusted' && update.failure === 'untrusted') recheck += 1;
  }

  // B6 [문제 보고용 정보 복사]: 성공하면 라벨이 2초 `action.copied`(토스트 0, DC-F1.7). 복사는 확인이 아니라 B6는 남는다(DC-F1.5)
  const crashCopied = new CopiedLabel();
  onDestroy(() => crashCopied.dispose());
  async function copyCrash() {
    const n = crash.notice;
    if (n && (await copyCrashReport(n.crash, settings.info))) crashCopied.flash();
  }

  async function resumeAll() {
    resumingLabel = resumeLabel(jobs.resumableCount);
    resuming = true;
    try {
      await jobs.resumeAllInterrupted();
    } finally {
      resuming = false;
      resumingLabel = null;
    }
  }

  /** 받는 중에는 시작 때 본 버전(그사이 확인 결과가 available을 비워도 진행 배너가 남는다) */
  const updateVersion = $derived(update.busy ? (update.installVersion ?? update.available?.version ?? '') : (update.available?.version ?? ''));
  // 진행 글(받는 중·설치 중): 배너와 설정 › 정보 결과 줄이 같은 함수로 만든다(DC-64 ②). 화면에는 정확한 값이 보이고,
  // 라이브로 읽히는 글(`updateStatus`)은 25% 문턱(크기를 모르면 100MB)을 처음 넘을 때만 바뀌며 그 순간의 화면 글과 같다(DC-57, ADR-0069)
  const LIVE_PERCENT_STEP = 25;
  const LIVE_BYTES_STEP = 100_000_000;
  const base = $derived(sizeBaseOf(platform.os));
  const progress = $derived({ phase: update.phase, received: update.received, total: update.total });
  const progressText = $derived(updateProgressText(progress, (n) => formatFileSize(n, base), formatPercent));
  const progressValue = $derived(updateProgressValue(progress));
  const liveText = new ThresholdText();
  const updateStatus = $derived.by(() => {
    if (update.phase !== 'downloading' || progressText == null) {
      liveText.reset();
      return update.phase === 'installing' ? t('update.installing') : null;
    }
    // 문턱 키: 화면이 퍼센트면 25% 단위, 바이트면 100MB 단위(화면 글과 같은 갈래)
    const key =
      update.total
        ? `p${Math.floor((update.received * 100) / update.total / LIVE_PERCENT_STEP)}`
        : `b${Math.floor(update.received / LIVE_BYTES_STEP)}`;
    return liveText.next(key, progressText);
  });

  /**
   * B4 노드의 모양. [다시 시도]로 시작한 요청이 첫 진행 이벤트 전이면 실패 모양을 그대로 둔다(라이브 영역에 엉뚱한 문장이 읽히지 않게, app.md 129).
   * [지금 업데이트]를 누르고 첫 진행 이벤트 전(pending)은 새 버전 모양에 단추만 막힌다
   */
  const updateMode = $derived(
    which === 'updateFailed'
      ? update.failure === 'untrusted'
        ? 'untrusted'
        : 'failed'
      : update.busy
        ? 'progress'
        : retrying
          ? 'failed'
          : 'available',
  );
  // 동작 단추 상태: 받는 중·설치 중이면 [다시 시도]로 시작했어도 막힌다(aria-disabled, T64.3).
  // [다시 시도] 요청 중(첫 진행 이벤트 전)만 회전하고, [지금 업데이트] 요청 중(pending)은 회전 없이 막힌다
  /** 동작 라벨: 새 버전·진행은 [지금 업데이트](받는 중에도 라벨 그대로, DC-64 ①), 실패는 [다시 시도](다시 받을 새 버전이 있을 때) 또는 [업데이트 확인] */
  const updateAction = $derived(
    updateMode === 'available' || updateMode === 'progress' ? t('update.install') : canRetry || retrying ? t('action.retry') : t('settings.about.checkUpdate'),
  );

  const offlineText = $derived(auth.status?.offline ? t('account.offline', { until: whenText(auth.status.offline.graceUntil, clock.now) }) : '');
  const label = $derived(resumingLabel ?? resumeLabel(jobs.resumableCount));

  // 배너 낭독(ADR-0033): `key`가 바뀔 때만 상주 LiveAnnouncer로 읽는다. 배너 요소 자체는 role이 없다
  const speech = $derived(
    bannerSpeech({
      which,
      updateVersion,
      updateStatus,
      updateFailure: update.failure,
      updateFailedAction: canRetry ? t('action.retry') : t('settings.about.checkUpdate'),
      updateRecheck: recheck,
      resumableCount: jobs.resumableCount,
      resumeLabel: label,
      offlineText,
      crashAuto: crash.bodyAuto,
    }),
  );
  let spokenKey: string | null = null;
  $effect(() => {
    const s = speech;
    untrack(() => {
      if (!s) {
        spokenKey = null;
        return;
      }
      if (s.key === spokenKey) return;
      spokenKey = s.key;
      if (s.urgent) announcer.alert(s.text);
      else announcer.say(s.text);
    });
  });
</script>

{#if which !== null}
<!-- 톤은 갈래마다 글자로 둔다(T16.1 정적 검사가 읽는다). 표는 bannerTone(lib/banners.ts, T60.10)과 같다 -->
<div class="banner-slot" data-banner-slot data-banner-kind={which} data-banner-shape={bannerShape(which, update.failure, update.busy || update.pending || retrying, which === 'update' && updateMode === 'failed', crash.canReview)}>
{#if which === 'update' || which === 'updateFailed'}
  <!-- B4 새 버전·진행·실패는 같은 노드다: 누른 버튼의 포커스와 라이브 영역이 끊기지 않게(worker.md 77 (가), app.md 129, DC-65 R65-5) -->
  <UpdateBanner
    mode={updateMode}
    version={updateVersion}
    {progressText}
    {progressValue}
    notes={update.available?.notes ?? null}
    actionLabel={updateAction}
    actionLoading={(update.check === 'checking' && which === 'updateFailed' && !canRetry) || (retrying && !update.busy)}
    actionBlocked={update.busy || (!retrying && update.pending)}
    onaction={which === 'updateFailed' && !canRetry ? () => void recheckUpdate() : install}
    onclose={which === 'updateFailed' ? () => update.dismissFailure() : updateMode === 'available' && !retrying && !update.pending ? () => update.later() : undefined}
  />
{:else if which === 'settings'}
  <Notice
    variant="banner"
    tone="danger"
    actions={[
      { id: 'openConfig', label: t('common.openConfigFolder'), onclick: () => void api.openAppFolder('config').catch(() => {}) },
      { id: 'retry', label: t('action.retry'), onclick: () => void settings.retrySave() },
    ]}
    onclose={() => settings.dismissSaveError()}
  >
    {t('banner.settingsError')}
  </Notice>
{:else if which === 'offline'}
  <!-- 오프라인(DC-04 ②): 유예 끝 시각을 품은 글 하나 + [다시 연결] + ✕(이번 오프라인 동안). 온라인이 되면 저절로 사라진다 -->
  <Notice
    variant="banner"
    tone="warning"
    actions={[{ id: 'reconnect', label: t('auth.reconnect'), loading: auth.isBusy('reconnect'), onclick: () => void auth.reconnect() }]}
    onclose={() => banners.dismissOffline()}
  >
    {offlineText}
  </Notice>
{:else if which === 'engine'}
  <!-- 앱을 막지 않는다: 화면 일부가 다르게 보일 수 있다는 경고와 OS별 한 문장 + 도움말 링크 하나(DC-66 ①). 이번 실행만 닫을 수 있다 -->
  <Notice variant="banner" tone="warning" title={t('engine.old.title')} help={noticeHelp('engine')} onclose={() => engine.dismiss()}>
    {t('engine.old.body', { fix: engineFixText(platform.os) })}
  </Notice>
{:else if which === 'interrupted'}
  <Notice
    variant="banner"
    tone="info"
    actions={[{ id: 'resumeAll', label, loading: resuming, onclick: () => void resumeAll() }]}
    onclose={() => jobs.dismissBanner()}
  >
    {t('banner.resumable', { n: jobs.resumableCount })}
  </Notice>
{:else if which === 'crash'}
  <!-- B6 비정상 종료 안내(f1, 톤 info). 이어받기 단추 없음(DC-F1.9). [×] = 확인(재시작해도 다시 안 보임, AF-04).
       동작 순서 = [문제 보고용 정보 복사] → [관리자에게 보내기…](f2 조건일 때만, D10을 연다) → [×](F1 (1) Tab 순서) -->
  <Notice
    variant="banner"
    tone="info"
    title={t('crash.banner.title')}
    actions={[
      { id: 'copyCrash', label: t('action.copyReport'), copied: crashCopied.on, onclick: () => void copyCrash() },
      ...(crash.canReview ? [{ id: 'reviewCrash', label: t('crash.review'), onclick: () => crash.openConsent('once') }] : []),
    ]}
    onclose={() => void crash.acknowledge()}
  >
    {crashBodyText(crash.bodyAuto)}
  </Notice>
{/if}
</div>
{/if}

<style>
  /* 배너 ↔ 첫 내용 간격 = 절 사이 간격(UI 개편 DC-64 ② DF-55, patterns.md §14.1·§15 세로 예산 "배너 B1 +64 = 40 + 24") */
  .banner-slot {
    margin-bottom: var(--space-24);
  }
</style>
