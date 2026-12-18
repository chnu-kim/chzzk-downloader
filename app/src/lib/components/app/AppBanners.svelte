<script lang="ts" module>
  import { t } from '../../copy/ko';
  import { noticeSpeech, ThresholdText } from '../../spoken';
  // 배너 우선순위(system/patterns.md §1.4): 한 번에 하나만 보이고 오류가 먼저다.
  //   ① B2 설정 저장 실패 → ② B4 업데이트 실패 → ③ B4 진행(받는 중·설치 중) → (④ B5 서비스 공지 block·warn: 자리만) →
  //   ⑤ 웹 구성요소 미달 경고(platform.md §5, 이번 실행만 닫을 수 있다) → ⑥ B1 받다 만 영상 → ⑦ B6 비정상 종료 안내(f1) →
  //   ⑧ B4 새 버전 → (⑨ B5 info: 자리만). B6는 B1 바로 다음이라 B1을 닫거나 대상이 없어지면 보인다(DC-F1.9, AF-03)
  // B5(서비스 공지)는 Worker `/notice`가 생기는 단계(e)에서 이 표에 들어온다(앱에 공지 데이터가 아직 없다).
  // B4 진행·새 버전·실패(다시 받을 새 버전이 있을 때)는 같은 배너 노드('update' 분기)로 그려진다: 버튼을 눌러도 포커스·라이브 영역이 끊기지 않게(worker.md 77, app.md 129).
  export type BannerKind = 'settings' | 'updateFailed' | 'update' | 'engine' | 'interrupted' | 'crash';

  export interface BannerState {
    /** 설정 저장 실패(B2) */
    settingsError: boolean;
    /** 설치 실패(B4 실패) */
    updateFailure: boolean;
    /** 받는 중·설치 중(B4 진행) */
    updateBusy: boolean;
    /** 웹뷰 엔진 프로브가 하나라도 false이고 닫지 않았다 */
    engineOld: boolean;
    /** 재시작 직후 중단된 작업이 있고 닫지 않았다(B1) */
    interrupted: boolean;
    /** 확인하지 않은 크래시 기록이 있고 이번 실행에 닫지 않았다(B6, f1 DC-F1.4·F1.5) */
    crash: boolean;
    /** 새 버전이 있고 닫지 않았다(B4 새 버전) */
    updateAvailable: boolean;
  }

  /** 지금 보일 배너 하나. 없으면 null */
  export function pickBanner(s: BannerState): BannerKind | null {
    if (s.settingsError) return 'settings';
    if (s.updateFailure) return 'updateFailed';
    if (s.updateBusy) return 'update';
    if (s.engineOld) return 'engine';
    if (s.interrupted) return 'interrupted';
    if (s.crash) return 'crash';
    if (s.updateAvailable) return 'update';
    return null;
  }

  export interface BannerSpeechInput {
    which: BannerKind | null;
    updateVersion: string;
    /** 받는 중·설치 중 낭독 문구(25% 단위). 없으면 null */
    updateStatus: string | null;
    updateFailure: 'failed' | 'untrusted' | null;
    /** 실패 배너에 [다시 시도]가 있는가 */
    updateRetry: boolean;
    resumableCount: number;
    /** B6 본문 갈래: 크래시 보고 자동 보내기가 켜져 있다(C-f1-2 (나)) */
    crashAuto: boolean;
  }

  /** B6 본문(C-f1-2): 자동 보내기가 꺼져 있으면 (가) 이 컴퓨터에만 있음, 켜져 있으면 (나) 보냄 */
  export function crashBodyText(auto: boolean): string {
    return t(auto ? 'crash.banner.body.auto' : 'crash.banner.body.local');
  }

  /** 업데이트 실패 배너를 읽을 글. 서명 확인 실패는 본문 한 문장, 그 밖은 제목 `update.failed` + 본문 `common.keepUsing`(화면과 같은 두 문장) */
  export function updateFailedText(failure: 'failed' | 'untrusted' | null): string {
    return failure === 'untrusted' ? t('update.untrusted') : `${t('update.failed')}. ${t('common.keepUsing')}`;
  }

  /**
   * 배너를 읽을 문장(ADR-0033). `key`가 바뀔 때만 읽는다: 배너가 처음 보이거나 다른 배너로 바뀔 때, 업데이트 진행 문구가 바뀔 때.
   * B1의 개수가 줄어드는 것(모두 이어받기 중)은 다시 읽지 않는다. 동작이 하나면 그 이름을 함께 읽고, 둘 이상(B2)이면 글만 읽는다
   */
  export function bannerSpeech(s: BannerSpeechInput): { key: string; text: string; urgent: boolean } | null {
    switch (s.which) {
      case null:
        return null;
      case 'update':
        return s.updateStatus !== null
          ? { key: `update:${s.updateStatus}`, text: s.updateStatus, urgent: false }
          : {
              key: 'update',
              text: noticeSpeech(t('update.banner', { version: s.updateVersion }), t('update.install')),
              urgent: false,
            };
      case 'updateFailed': {
        const text = updateFailedText(s.updateFailure);
        return {
          key: `updateFailed:${s.updateFailure}`,
          text: s.updateRetry ? noticeSpeech(text, t('action.retry')) : text,
          urgent: s.updateFailure === 'untrusted',
        };
      }
      case 'settings':
        return { key: 'settings', text: t('banner.settingsError'), urgent: true };
      case 'engine':
        return { key: 'engine', text: t('engine.old.title'), urgent: false };
      case 'interrupted':
        return {
          key: 'interrupted',
          text: noticeSpeech(t('banner.interrupted', { n: s.resumableCount }), t('banner.resumeAll')),
          urgent: false,
        };
      case 'crash':
        // 동작이 둘 이상이 될 수 있어(f2 보내기 단추) 동작 이름은 함께 읽지 않는다(patterns.md §1.4 낭독)
        return { key: `crash:${s.crashAuto}`, text: `${t('crash.banner.title')}. ${crashBodyText(s.crashAuto)}`, urgent: false };
    }
  }
</script>

<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import * as api from '../../api';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { formatFileSize, formatPercent, sizeBaseOf } from '../../format/bytes';
  import { copyCrashReport } from '../../report';
  import { crash } from '../../stores/crash.svelte';
  import { engineFixText } from '../../platform';
  import { engine } from '../../stores/engine.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { announcer } from '../../stores/announce.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { update } from '../../stores/update.svelte';
  import Notice from '../ui/Notice.svelte';
  import UpdateBanner from './UpdateBanner.svelte';

  let resuming = $state(false);
  /** [다시 시도]로 시작한 설치 요청 중(첫 진행 이벤트·결과 전) */
  let retrying = $state(false);

  function install() {
    retrying = update.failure === 'failed';
    void update.install().finally(() => (retrying = false));
  }

  // B6 [문제 보고용 정보 복사]: 성공하면 라벨이 2초 `action.copied`(토스트 0, DC-F1.7). 복사는 확인이 아니라 B6는 남는다(DC-F1.5)
  const crashCopied = new CopiedLabel();
  onDestroy(() => crashCopied.dispose());
  async function copyCrash() {
    const n = crash.notice;
    if (n && (await copyCrashReport(n.crash, settings.info))) crashCopied.flash();
  }

  async function resumeAll() {
    resuming = true;
    try {
      await jobs.resumeAllInterrupted();
    } finally {
      resuming = false;
    }
  }

  const which = $derived(
    pickBanner({
      settingsError: settings.saveError !== null,
      updateFailure: update.failure !== null,
      // 설치 요청 중(`pending`, 첫 진행 이벤트·결과 전)도 B4 진행 자리다: [다시 시도] 뒤 B1·엔진 배너로 갈아타 누른 버튼을 잃지 않게(app.md 129).
      // phase는 바꾸지 않으므로 worker.md 77 (라)는 그대로다.
      updateBusy: update.busy || update.pending,
      engineOld: engine.showBanner,
      interrupted: jobs.showInterruptedBanner,
      crash: crash.showBanner,
      updateAvailable: update.showBanner,
    }),
  );
  /** 받는 중에는 시작 때 본 버전(그사이 확인 결과가 available을 비워도 진행 배너가 남는다) */
  const updateVersion = $derived(update.busy ? (update.installVersion ?? update.available?.version ?? '') : (update.available?.version ?? ''));
  // 받는 중 문구는 진행 정도(퍼센트, 크기를 모르면 받은 바이트)까지 deck 한 줄이다(`update.downloading`).
  // 화면(`updateShown`)에는 정확한 값이 보이고, 라이브로 읽히는 글(`updateStatus`)은 25% 문턱(크기를 모르면 100MB)을 처음 넘을 때만
  // 바뀌며 그 순간의 화면 글과 같다(UI 개편 DC-57, ADR-0301: 내린 숫자를 읽지 않는다)
  const LIVE_PERCENT_STEP = 25;
  const LIVE_BYTES_STEP = 100_000_000;
  const base = $derived(sizeBaseOf(platform.os));
  const updateShown = $derived(
    update.phase === 'downloading'
      ? t('update.downloading', {
          percent:
            update.pct !== null && update.total
              ? formatPercent(update.received, update.total)
              : formatFileSize(update.received, base),
        })
      : null,
  );
  const liveText = new ThresholdText();
  const updateStatus = $derived.by(() => {
    if (update.phase !== 'downloading' || updateShown == null) {
      liveText.reset();
      return update.phase === 'installing' ? t('update.installing') : null;
    }
    // 문턱 키: 화면이 퍼센트면 25% 단위, 바이트면 100MB 단위(화면 글과 같은 갈래)
    const key =
      update.pct !== null && update.total
        ? `p${Math.floor((update.received * 100) / update.total / LIVE_PERCENT_STEP)}`
        : `b${Math.floor(update.received / LIVE_BYTES_STEP)}`;
    return liveText.next(key, updateShown);
  });

  // 배너 낭독(ADR-0033): `key`가 바뀔 때만 상주 LiveAnnouncer로 읽는다. 배너 요소 자체는 role이 없다
  const speech = $derived(
    bannerSpeech({
      which,
      updateVersion,
      updateStatus,
      updateFailure: update.failure,
      updateRetry: update.failure === 'failed' && !!update.available,
      resumableCount: jobs.resumableCount,
      crashAuto: settings.info?.crashReportAuto ?? false,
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
<div class="banner-slot" data-banner-slot>
{#if which === 'update' || (which === 'updateFailed' && update.failure === 'failed' && update.available !== null)}
  <!-- B4 새 버전·진행·실패(다시 받을 새 버전이 있을 때)는 같은 노드다: 누른 버튼의 포커스와 라이브 영역이 끊기지 않게(worker.md 77 (가), app.md 129) -->
  <UpdateBanner
    version={updateVersion}
    busy={update.busy || update.pending}
    status={updateStatus}
    shown={updateShown}
    notes={update.available?.notes ?? null}
    failed={which === 'updateFailed'}
    oninstall={install}
    {retrying}
    onlater={() => update.later()}
    ondismiss={() => update.dismissFailure()}
  />
{:else if which === 'updateFailed'}
  <!-- 서명 확인 실패(danger, role=alert, 버튼 없음)와 다시 받을 새 버전이 없는 실패(warning, 버튼 없음).
       alert↔status를 살아 있는 노드에서 바꾸지 않으려고 따로 그린다 -->
  <Notice
    variant="banner"
    tone={update.failure === 'untrusted' ? 'danger' : 'warning'}
    title={update.failure === 'untrusted' ? undefined : t('update.failed')}
    onclose={() => update.dismissFailure()}
  >
    {update.failure === 'untrusted' ? t('update.untrusted') : t('common.keepUsing')}
  </Notice>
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
{:else if which === 'engine'}
  <!-- 앱을 막지 않는다: 화면 일부가 다르게 보일 수 있다는 경고와 OS별로 고치는 법. 이번 실행만 닫을 수 있다 -->
  <Notice variant="banner" tone="warning" title={t('engine.old.title')} onclose={() => engine.dismiss()}>
    {t('engine.old.body', { fix: engineFixText(platform.os) })}
  </Notice>
{:else if which === 'interrupted'}
  <Notice
    variant="banner"
    tone="info"
    actions={[{ id: 'resumeAll', label: t('banner.resumeAll'), loading: resuming, onclick: () => void resumeAll() }]}
    onclose={() => jobs.dismissBanner()}
  >
    {t('banner.interrupted', { n: jobs.resumableCount })}
  </Notice>
{:else if which === 'crash'}
  <!-- B6 비정상 종료 안내(f1, 톤 info). 이어받기 단추 없음(DC-F1.9). [×] = 확인(재시작해도 다시 안 보임, AF-04) -->
  <Notice
    variant="banner"
    tone="info"
    title={t('crash.banner.title')}
    actions={[{ id: 'copyCrash', label: t('action.copyReport'), copied: crashCopied.on, onclick: () => void copyCrash() }]}
    onclose={() => void crash.acknowledge()}
  >
    {crashBodyText(settings.info?.crashReportAuto ?? false)}
  </Notice>
{/if}
</div>
{/if}

<style>
  /* 배너 아래 여백 8: 세로 예산 "배너 B1 +48" = 높이 40 + 8(patterns.md §14.1·§15) */
  .banner-slot {
    margin-bottom: var(--space-8);
  }
</style>
