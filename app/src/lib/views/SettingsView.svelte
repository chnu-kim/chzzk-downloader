<script lang="ts">
  // 설정(patterns.md §14.4): 묶음 다섯 = 다운로드(저장 위치 + 다운로드) · 알림 · 디스플레이 · 계정 · 정보(정보 + 예전 설정 가져오기). 절마다 h2 + 그 h2로
  // aria-labelledby된 그룹 하나, h2 없는 최상위 펼침 없음(DC-74). 네이버 로그인 정보는 계정 절의 마지막 펼침 행이다).
  // 왼쪽 목록에서 고른 묶음 하나만 보인다(ADR-0814). 나머지 묶음도 붙인 채 숨긴다: 치던 글·펼침·저장 실패 안내가 묶음을 옮겨도 남는다.
  // 열(폭·좌우 여백)은 App의 PageContainer가 소유한다. 이 뷰는 구역을 세로로 쌓기만 한다.
  // 즉시 저장 방식이다. 컨트롤은 저장된 값(`settings.dto`)을 읽기만 하고 바꾸면 패치를 보낸다. 저장이 실패하면
  // `settings.revision`이 올라 `{#key}`가 컨트롤을 저장된 값으로 되돌린다.
  import { onDestroy, onMount, type Snippet } from 'svelte';
  import * as api from '../api';
  import type { AppError, SettingsPatch } from '../bindings';
  import AboutSection from '../components/settings/AboutSection.svelte';
  import AccountSection from '../components/settings/AccountSection.svelte';
  import FileNameTemplateRow from '../components/settings/FileNameTemplateRow.svelte';
  import LegacySection from '../components/settings/LegacySection.svelte';
  import SaveFailedNotice from '../components/settings/SaveFailedNotice.svelte';
  import SettingsSection from '../components/settings/SettingsSection.svelte';
  import ViewSection from '../components/settings/ViewSection.svelte';
  import Button from '../components/ui/Button.svelte';
  import { clipTitle } from '../components/ui/clipTitle';
  import ErrorDetails from '../components/app/ErrorDetails.svelte';
  import Notice from '../components/ui/Notice.svelte';
  import Select from '../components/ui/Select.svelte';
  import SettingsRow from '../components/ui/SettingsRow.svelte';
  import Skeleton from '../components/ui/Skeleton.svelte';
  import Switch from '../components/ui/Switch.svelte';
  import Tabs from '../components/ui/Tabs.svelte';
  import { errorCopy } from '../copy/errors';
  import { t, type CopyKey } from '../copy/ko';
  import { sizeBaseOf } from '../format/bytes';
  import { revealLabel } from '../platform';
  import { rateLimitFromStored, rateLimitOptions, rateLimitToStored } from '../rateLimit';
  import { rateWindowActive, rateWindowNote, timeOptions } from '../rateWindow';
  import { refocusRow } from '../settingsSave';
  import { clock } from '../stores/clock.svelte';
  import { localOffsetMin } from '../when';
  import { platform } from '../stores/platform.svelte';
  import { settings } from '../stores/settings.svelte';
  import { SETTINGS_PANES, ui, type SettingsPane } from '../stores/ui.svelte';
  import { useDelayedLoading } from '../useDelayedLoading.svelte';

  const PARALLEL = [1, 2, 3].map((n) => ({ value: n, label: String(n) }));
  const SEGMENTS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) }));

  /** 이 화면의 저장 오류(설정 파일 문제는 그 행 아래 SaveFailedNotice가 띄운다, DC-87) */
  let error = $state<AppError | null>(null);
  /** 저장 결과를 기다리는 사이 다른 묶음으로 옮겨, 행 아래 안내가 안 보이는 쪽에 뜬 실패. 이때만 맨 위에도 알린다(ADR-0814) */
  let unseen = $state(false);
  const errCopy = $derived(error && (unseen || error.code !== 'settings') ? errorCopy(error, { place: 'other' }) : null);

  const dto = $derived(settings.dto);
  // 속도 프리셋은 OS 진법의 MB다(Windows 1024, 그 밖 1000). 저장된 값이 프리셋에 없으면 그 값을 한 칸 더해 보인다.
  const sizeBase = $derived(sizeBaseOf(platform.os));
  const totalRateOptions = $derived(rateLimitOptions(sizeBase, dto?.totalRateLimit ?? null, t('settings.rateLimit.off')));
  const jobRateOptions = $derived(rateLimitOptions(sizeBase, dto?.jobRateLimit ?? null, t('settings.rateLimit.off')));
  // 시간대별 속도 제한(f7 DC-F7.2): 시간대 안 값도 같은 `rateLimitOptions`(DC-75). 시각 칸은 상대 값과 같은 선택지를 막는다
  const windowRateOptions = $derived(
    rateLimitOptions(sizeBase, dto?.rateWindow.totalRateLimit ?? null, t('settings.rateLimit.off')),
  );
  // 적용 중(DC-F7.3): 켬이고 현지 시각이 시간대 안. 앱 공용 분 시계로 경계를 지나면 다시 판정한다(경계는 분 단위)
  const windowActive = $derived(rateWindowActive(dto?.rateWindow, clock.now, localOffsetMin()));
  // 설정을 아직 못 읽었으면 값 자리는 가짜 기본값이 아니라 Skeleton이다(지연 표시). 자리 표시는 칸마다 불러온 뒤 컨트롤과
  // 같은 자리·높이다(DC-24 24-2): 고르는 칸은 묶음 폭(가장 넓은 기본 선택지 글자), 스위치는 스위치 크기, 파일 이름 규칙은 전폭 입력 + 예시 줄.
  // 값 칸을 담는 절은 불러오는 동안 aria-busy다(제목 h2는 절 밖)
  // 읽기가 실패해 끝났으면(settings.loadFailed) 더는 불러오는 중이 아니다: aria-busy·자리 표시를 풀고 값 칸은 비운다(M4 리뷰 D5)
  const pending = $derived(!settings.dto && !settings.loadFailed);
  const loading = useDelayedLoading(() => pending);
  const busy = $derived(pending);
  /** 알림 절 두 스위치가 함께 쓰는 도움말 줄의 id(DC-F4.6) */
  const uid = $props.id();

  // 이름은 그 묶음에 있는 같은 이름의 절 제목과 같은 글이다
  const PANE_TITLE = {
    download: 'card.download',
    notifications: 'settings.notifications',
    view: 'settings.view',
    account: 'settings.account',
    about: 'settings.about.title',
  } as const satisfies Record<SettingsPane, CopyKey>;
  const panes = SETTINGS_PANES.map((id) => ({ id, label: t(PANE_TITLE[id]) }));
  const panelId = `${uid}-panel`;
  let rootEl: HTMLElement | null = $state(null);

  /** 묶음을 고르면 그 묶음의 맨 위부터 보인다 */
  function choosePane(id: string) {
    ui.settingsPane = id as SettingsPane;
    const main = rootEl?.closest('.main');
    if (main) main.scrollTop = 0;
  }

  const notifyHelpId = `${uid}-notify-help`;

  // 앞선 읽기가 실패했거나 OS를 모르면 들어올 때마다 다시 묻는다(M4 리뷰 D5·D6)
  onMount(() => void settings.retryMissing());
  // 설정 화면을 떠나면 행 아래 저장 실패 Notice를 걷는다(DC-87 87-2). 저장 안 한 초안은 남는다(DC-48 ⑦)
  onDestroy(() => settings.leaveSettings());

  /**
   * 즉시 저장(행 `row`의 컨트롤). 설정 파일을 못 쓴 실패(`settings`)는 그 행 아래 Notice가 알리고(DC-87 87-2, SaveFailedNotice)
   * 그 밖의 실패만 화면 맨 위 Notice다. 실패하면 포커스를 그 행 컨트롤로 돌려준다
   */
  async function save(row: string, p: SettingsPatch) {
    const err = await settings.patch(p, { row });
    unseen = !!err && !!rootEl?.querySelector(`[data-save-row="${CSS.escape(row)}"]`)?.closest('.pane-off');
    error = err && (unseen || err.code !== 'settings') ? err : null;
    if (err) await refocusRow(row);
  }

  async function changeFolder() {
    try {
      const picked = await api.pickFolder(dto?.effectiveDownloadFolder || undefined);
      if (picked) await save('defaultFolder', { downloadFolder: picked });
    } catch (e) {
      error = e as AppError;
    }
  }

  async function revealDownloads() {
    try {
      await api.openAppFolder('downloads');
    } catch (e) {
      error = e as AppError;
    }
  }
</script>

{#snippet pendingSelect(options: ReadonlyArray<{ value: number; label: string }>, labelId: string)}
  {#if loading.visible}
    <!-- 같은 선택지의 꺼진 Select를 숨겨 그려 폭·테두리를 불러온 칸과 맞춘다(M4 리뷰 D4). 포커스·접근성 트리 밖(visibility hidden·aria-hidden·tabindex -1) -->
    <Skeleton variant="select">
      {#snippet ghost()}<Select value={options[0].value} {options} labelledby={labelId} disabled tabindex={-1} />{/snippet}
    </Skeleton>
  {/if}
{/snippet}
<!-- 시각 칸(f7 DC-F7.11 꼴): 시 Select + '시' + 분 Select + '분'. 칸 이름 = 행 라벨 + 단위 라벨(`시작 시각 시`).
     상대 값과 같아지는 선택지는 disabled라 시작 == 끝이 되는 패치가 없다(DC-F7.2) -->
{#snippet timeControl(labelId: string, value: number, other: number, onpick: (minutes: number) => void)}
  {const opts = $derived(timeOptions(value, other))}
  {const h = $derived(Math.floor(value / 60))}
  {const mi = $derived(value % 60)}
  <span class="time-field">
    <Select value={h} options={opts.hours} labelledby="{labelId} {labelId}-h" onchange={(v) => onpick(v * 60 + mi)} />
    <span class="time-unit" id="{labelId}-h">{t('schedule.hour')}</span>
  </span>
  <span class="time-field">
    <Select value={mi} options={opts.minutes} labelledby="{labelId} {labelId}-m" onchange={(v) => onpick(h * 60 + v)} />
    <span class="time-unit" id="{labelId}-m">{t('schedule.minute')}</span>
  </span>
{/snippet}
{#snippet pendingSwitch()}
  {#if loading.visible}
    {#if platform.known === 'windows'}
      <!-- Windows 스위치는 왼쪽에 상태 글자 칸이 있다(Switch.svelte): 그 폭까지 같은 자리를 잡는다(글자는 보이지 않음) -->
      <span class="switch-field" aria-hidden="true">
        <span class="switch-state"><span class="switch-state-idle">{t('switch.state.on')}</span><span class="switch-state-idle">{t('switch.state.off')}</span></span>
        <Skeleton variant="switch" />
      </span>
    {:else}
      <Skeleton variant="switch" />
    {/if}
  {/if}
{/snippet}

{#snippet pane(id: SettingsPane, body: Snippet)}
  <div class={['pane', ui.settingsPane !== id && 'pane-off']} data-settings-pane={id}>{@render body()}</div>
{/snippet}

<div class="settings" data-settings-root bind:this={rootEl}>
  {#if errCopy}
    <Notice tone="danger" title={errCopy.title} details={errCopy.detail ? errorDetails : undefined}>
      {#if errCopy.body}<p class="line">{errCopy.body}</p>{/if}
    </Notice>
  {/if}

  <div class="settings-body">
    <div class="settings-nav">
      <Tabs variant="side" label={t('header.settings')} tabs={panes} value={ui.settingsPane} onchange={choosePane} controls={panelId} />
    </div>
    <div class="settings-panel" id={panelId} role="tabpanel" aria-labelledby="{panelId}-tab-{ui.settingsPane}">
      {@render pane('download', download)}
      {@render pane('notifications', notifications)}
      {@render pane('view', viewPane)}
      {@render pane('account', account)}
      {@render pane('about', about)}
    </div>
  </div>
</div>

{#snippet download()}
  <SettingsSection title={t('settings.storage')} {busy}>
    <SettingsRow data-save-row="defaultFolder" label={t('settings.defaultFolder')}>
      {#snippet control({ labelId })}
        {#if dto}
          <!-- 경로가 실제로 잘렸을 때만 포인터 툴팁(DC-14 14.6) -->
          <span class="path selectable ellipsis" {@attach clipTitle}>{dto.effectiveDownloadFolder}</span>
        {:else if loading.visible}
          <span class="pending-path"><Skeleton variant="line" /></span>
        {/if}
        <!-- 같은 행에 [변경…]과 짝인 폴더 열기는 링크가 아니라 secondary sm(DC-14 14.1·14.6) -->
        <Button size="sm" disabled={!dto} aria-describedby={labelId} onclick={changeFolder}>
          {t('folder.change')}
        </Button>
        <Button size="sm" disabled={!dto} aria-describedby={labelId} onclick={revealDownloads}>
          {revealLabel(platform.os)}
        </Button>
      {/snippet}
    </SettingsRow>
    <SaveFailedNotice row="defaultFolder" />
    <!-- f5(DC-F5.7): 기본 저장 폴더 행 바로 아래, 기본 꺼짐. 도움말이 묻지 않는 경로와 "기본은 바뀌지 않음"을 말한다 -->
    {#key settings.revision}
      <SettingsRow data-save-row="askFolder" label={t('settings.askFolder')} help={t('settings.askFolder.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Switch
              value={dto.askDownloadFolder}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(on) => save('askFolder', { askDownloadFolder: on })}
            />
          {:else}
            {@render pendingSwitch()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="askFolder" />
    {/key}
  </SettingsSection>

  <SettingsSection title={t('card.download')} {busy}>
    {#key settings.revision}
      <SettingsRow data-save-row="parallel" label={t('settings.parallel')} help={t('settings.parallel.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Select
              value={dto.maxParallelDownloads}
              options={PARALLEL}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(n) => save('parallel', { maxParallelDownloads: n })}
            />
          {:else}
            {@render pendingSelect(PARALLEL, labelId)}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="parallel" />
      <SettingsRow data-save-row="segments" label={t('settings.segments')} help={t('settings.segments.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Select
              value={dto.segmentConcurrency}
              options={SEGMENTS}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(n) => save('segments', { segmentConcurrency: n })}
            />
          {:else}
            {@render pendingSelect(SEGMENTS, labelId)}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="segments" />
      <SettingsRow data-save-row="totalRate" label={t('settings.totalRate')} help={t('settings.totalRate.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Select
              value={rateLimitFromStored(dto.totalRateLimit)}
              options={totalRateOptions}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(v) => save('totalRate', { totalRateLimit: rateLimitToStored(v) })}
            />
          {:else}
            {@render pendingSelect(totalRateOptions, labelId)}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="totalRate" />
      <!-- 시간대별 속도 제한(f7, 사양 S-10: 전체 속도 행 바로 아래). 끄기는 값을 지우지 않는다: 켜면 시각·값 행이 저장값으로 다시 보인다.
           스위치·시각 행은 받기 절 Select 묶음을 끊지 않는다(data-select-pass, selectGroup.ts): 위아래 속도 칸 폭이 같게 남는다 -->
      <SettingsRow data-save-row="rateWindow" label={t('settings.rateWindow')} help={t('settings.rateWindow.help')} data-select-pass>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Switch
              value={dto.rateWindow.enabled}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(on) => save('rateWindow', { rateWindow: { enabled: on } })}
            />
          {:else}
            {@render pendingSwitch()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="rateWindow" />
      {#if dto?.rateWindow.enabled}
        {const w = $derived(dto.rateWindow)}
        <SettingsRow data-save-row="rateWindowStart" label={t('range.start')} data-select-pass>
          {#snippet control({ labelId })}
            {@render timeControl(labelId, w.start, w.end, (v) => save('rateWindowStart', { rateWindow: { start: v } }))}
          {/snippet}
        </SettingsRow>
        <SaveFailedNotice row="rateWindowStart" />
        <SettingsRow data-save-row="rateWindowEnd" label={t('range.end')} data-select-pass>
          {#snippet control({ labelId })}
            {@render timeControl(labelId, w.end, w.start, (v) => save('rateWindowEnd', { rateWindow: { end: v } }))}
          {/snippet}
        </SettingsRow>
        <SaveFailedNotice row="rateWindowEnd" />
        <!-- 적용 중이면 이 행 아래 한 줄(C-f7-10, 값 칸의 aria-describedby). 저장값과 다른 값이 쓰이는 이유가 이 행이다 -->
        <SettingsRow data-save-row="rateWindowLimit" label={t('settings.rateWindow.limit')} help={windowActive ? rateWindowNote() : undefined}>
          {#snippet control({ labelId, helpId })}
            <Select
              value={rateLimitFromStored(w.totalRateLimit)}
              options={windowRateOptions}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(v) => save('rateWindowLimit', { rateWindow: { totalRateLimit: rateLimitToStored(v) } })}
            />
          {/snippet}
        </SettingsRow>
        <SaveFailedNotice row="rateWindowLimit" />
      {/if}
      <SettingsRow data-save-row="jobRate" label={t('settings.jobRate')} help={t('settings.jobRate.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Select
              value={rateLimitFromStored(dto.jobRateLimit)}
              options={jobRateOptions}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(v) => save('jobRate', { jobRateLimit: rateLimitToStored(v) })}
            />
          {:else}
            {@render pendingSelect(jobRateOptions, labelId)}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="jobRate" />
      <SettingsRow data-save-row="autoResume" label={t('settings.autoResume')} help={t('settings.autoResume.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Switch
              value={dto.autoResumeInterrupted}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(on) => save('autoResume', { autoResumeInterrupted: on })}
            />
          {:else}
            {@render pendingSwitch()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="autoResume" />
      <SettingsRow data-save-row="keepAwake" label={t('settings.keepAwake')} help={t('settings.keepAwake.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Switch
              value={dto.keepAwake}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(on) => save('keepAwake', { keepAwake: on })}
            />
          {:else}
            {@render pendingSwitch()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="keepAwake" />
      <SettingsRow data-save-row="embedMetadata" label={t('settings.embedMetadata')} help={t('settings.embedMetadata.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Switch
              value={dto.embedMetadata}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(on) => save('embedMetadata', { embedMetadata: on })}
            />
          {:else}
            {@render pendingSwitch()}
          {/if}
        {/snippet}
      </SettingsRow>
      <!-- 다음 행(파일 이름 규칙)이 윗선을 직접 긋는다: 아래 선을 겹쳐 긋지 않는다(검증 v2 visual3-2) -->
      <SaveFailedNotice row="embedMetadata" ownLine={false} />
    {/key}
    <!-- 입력 중인 값을 저장 실패(revision)로 지우지 않으려고 위 {#key} 밖에 둔다 -->
    {#if dto}
      <FileNameTemplateRow />
    {:else}
      <!-- FileNameTemplateRow와 같은 뼈대: 쌓은 행(전폭 입력) + 예시 줄 -->
      <div class="template-pending">
        <SettingsRow class="row-stack" label={t('settings.fileNameTemplate')} help={t('settings.fileNameTemplate.help')}>
          {#snippet control()}
            {#if loading.visible}<Skeleton variant="control" />{/if}
          {/snippet}
        </SettingsRow>
        {#if loading.visible}<span class="preview-pending"><Skeleton variant="line" width="half" /></span>{/if}
      </div>
    {/if}
  </SettingsSection>

{/snippet}

  <!-- 알림(f4 DC-F4.6): 스위치 둘(완료·문제), 기본 켬, 즉시 저장. 도움말은 두 행이 함께 쓰는 한 줄(그룹 끝)이고
       두 스위치 모두 그 줄을 aria-describedby로 갖는다. 전체 끄기·주의 요청·제목 토글 행은 없다(DC-F4.2·F4.4·F4.5) -->
{#snippet notifications()}
  <SettingsSection title={t('settings.notifications')} {busy}>
    {#key settings.revision}
      <SettingsRow data-save-row="notifyCompleted" label={t('settings.notifyCompleted')}>
        {#snippet control({ labelId })}
          {#if dto}
            <Switch
              value={dto.notifyCompleted}
              labelledby={labelId}
              aria-describedby={notifyHelpId}
              onchange={(on) => save('notifyCompleted', { notifyCompleted: on })}
            />
          {:else}
            {@render pendingSwitch()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="notifyCompleted" />
      <SettingsRow data-save-row="notifyProblems" label={t('settings.notifyProblems')}>
        {#snippet control({ labelId })}
          {#if dto}
            <Switch
              value={dto.notifyProblems}
              labelledby={labelId}
              aria-describedby={notifyHelpId}
              onchange={(on) => save('notifyProblems', { notifyProblems: on })}
            />
          {:else}
            {@render pendingSwitch()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SaveFailedNotice row="notifyProblems" />
    {/key}
    <div class="row" data-notify-help>
      <div class="row-main"><span class="row-help" id={notifyHelpId}>{t('settings.notifications.help')}</span></div>
    </div>
  </SettingsSection>

{/snippet}

{#snippet viewPane()}<ViewSection {save} {busy} />{/snippet}
{#snippet account()}<AccountSection />{/snippet}
{#snippet about()}
  <AboutSection onerror={(e) => (error = e)} />
  <LegacySection />
{/snippet}

{#snippet errorDetails()}<ErrorDetails detail={errCopy?.detail ?? ''} />{/snippet}

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: var(--space-24);
  }
  /* 왼쪽 목록 + 고른 묶음. 목록은 긴 묶음을 내려도 보인다 */
  .settings-body {
    display: grid;
    /* 176 */
    grid-template-columns: 11rem minmax(0, 1fr);
    gap: var(--space-32);
    align-items: start;
  }
  .settings-nav {
    position: sticky;
    top: var(--space-16);
    /* 첫 이름의 윗선 = 오른쪽 첫 그룹 상자의 윗선(제목 한 줄 + 제목 아래 여백만큼 내린다) */
    margin-top: calc(var(--leading-title) + var(--space-8));
  }
  .settings-panel {
    min-width: 0;
  }
  /* 한 묶음에 절이 둘일 수 있다(저장 위치 + 다운로드, 정보 + 예전 설정 가져오기) */
  .pane {
    display: flex;
    flex-direction: column;
    gap: var(--space-24);
  }
  .pane-off {
    display: none;
  }
  /* 목록이 창보다 길면 아래 이름에 닿을 수 있게 함께 올라간다 */
  @media (max-height: 360px) {
    .settings-nav {
      position: static;
    }
  }
  /* 경로 글자 자리: 길이를 모르니 짧은 막대 하나(높이 = 글자 줄) */
  .pending-path {
    width: calc(10 * var(--space-8));
  }
  /* FileNameTemplateRow .template·.preview와 같은 선·여백·줄 높이 */
  .template-pending {
    border-top: 1px solid var(--separator);
    padding-bottom: var(--space-6);
  }
  /* 예시 줄 높이(caption 줄)에 맞춰 막대를 자른다 */
  .preview-pending {
    display: block;
    height: var(--leading-caption);
    overflow: hidden;
    padding: 0 var(--space-12);
  }
  .path {
    color: var(--fg-muted);
  }
  /* 시각 칸 하나 = Select + 단위 글자. 좁은 폭에서 줄이 바뀌어도 칸과 단위는 떨어지지 않는다 */
  .time-field {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
  }
  .time-unit {
    color: var(--fg);
  }
  .line {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>
