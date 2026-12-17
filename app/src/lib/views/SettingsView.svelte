<script lang="ts">
  // 설정(patterns.md §14.4): 저장 위치 · 받기 · 보기 · 계정 · 고급 · 이전 버전 · 정보.
  // 열(폭·좌우 여백)은 App의 PageContainer가 소유한다. 이 뷰는 구역을 세로로 쌓기만 한다.
  // 즉시 저장 방식이다. 컨트롤은 저장된 값(`settings.dto`)을 읽기만 하고 바꾸면 패치를 보낸다. 저장이 실패하면
  // `settings.revision`이 올라 `{#key}`가 컨트롤을 저장된 값으로 되돌린다.
  import * as api from '../api';
  import type { AppError, SettingsPatch } from '../bindings';
  import AboutSection from '../components/settings/AboutSection.svelte';
  import AccountSection from '../components/settings/AccountSection.svelte';
  import FileNameTemplateRow from '../components/settings/FileNameTemplateRow.svelte';
  import CookieSection from '../components/settings/CookieSection.svelte';
  import LegacySection from '../components/settings/LegacySection.svelte';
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
  import { errorCopy } from '../copy/errors';
  import { t } from '../copy/ko';
  import { sizeBaseOf } from '../format/bytes';
  import { revealLabel } from '../platform';
  import { rateLimitFromStored, rateLimitOptions, rateLimitToStored } from '../rateLimit';
  import { platform } from '../stores/platform.svelte';
  import { settings } from '../stores/settings.svelte';
  import { useDelayedLoading } from '../useDelayedLoading.svelte';

  const PARALLEL = [1, 2, 3].map((n) => ({ value: n, label: String(n) }));
  const SEGMENTS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) }));

  /** 이 화면의 저장 오류(설정 파일 문제는 B2가 따로 띄운다) */
  let error = $state<AppError | null>(null);
  const errCopy = $derived(error && error.code !== 'settings' ? errorCopy(error, { place: 'other' }) : null);

  const dto = $derived(settings.dto);
  // 속도 프리셋은 OS 진법의 MB다(Windows 1024, 그 밖 1000). 저장된 값이 프리셋에 없으면 그 값을 한 칸 더해 보인다.
  const sizeBase = $derived(sizeBaseOf(platform.os));
  const totalRateOptions = $derived(rateLimitOptions(sizeBase, dto?.totalRateLimit ?? null, t('settings.rateLimit.off')));
  const jobRateOptions = $derived(rateLimitOptions(sizeBase, dto?.jobRateLimit ?? null, t('settings.rateLimit.off')));
  // 설정을 아직 못 읽었으면 값 자리는 가짜 기본값이 아니라 Skeleton이다(지연 표시)
  const loading = useDelayedLoading(() => !settings.dto);

  async function save(p: SettingsPatch) {
    error = await settings.patch(p);
  }

  async function changeFolder() {
    try {
      const picked = await api.pickFolder(dto?.effectiveDownloadFolder || undefined);
      if (picked) await save({ downloadFolder: picked });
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

{#snippet pending()}
  {#if loading.visible}<span class="pending"><Skeleton variant="control" /></span>{/if}
{/snippet}

<div class="settings">
  {#if errCopy}
    <Notice tone="danger" title={errCopy.title} details={errCopy.detail ? errorDetails : undefined}>
      {#if errCopy.body}<p class="line">{errCopy.body}</p>{/if}
    </Notice>
  {/if}

  <SettingsSection title={t('settings.storage')}>
    <SettingsRow label={t('settings.defaultFolder')}>
      {#snippet control({ labelId })}
        {#if dto}
          <!-- 경로가 실제로 잘렸을 때만 포인터 툴팁(DC-14 14.6) -->
          <span class="path selectable ellipsis" use:clipTitle>{dto.effectiveDownloadFolder}</span>
        {:else}
          {@render pending()}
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
  </SettingsSection>

  <SettingsSection title={t('card.download')}>
    {#key settings.revision}
      <SettingsRow label={t('settings.parallel')} help={t('settings.parallel.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Select
              value={dto.maxParallelDownloads}
              options={PARALLEL}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(n) => save({ maxParallelDownloads: n })}
            />
          {:else}
            {@render pending()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SettingsRow label={t('settings.segments')} help={t('settings.segments.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Select
              value={dto.segmentConcurrency}
              options={SEGMENTS}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(n) => save({ segmentConcurrency: n })}
            />
          {:else}
            {@render pending()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SettingsRow label={t('settings.totalRate')} help={t('settings.totalRate.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Select
              value={rateLimitFromStored(dto.totalRateLimit)}
              options={totalRateOptions}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(v) => save({ totalRateLimit: rateLimitToStored(v) })}
            />
          {:else}
            {@render pending()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SettingsRow label={t('settings.jobRate')} help={t('settings.jobRate.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Select
              value={rateLimitFromStored(dto.jobRateLimit)}
              options={jobRateOptions}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(v) => save({ jobRateLimit: rateLimitToStored(v) })}
            />
          {:else}
            {@render pending()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SettingsRow label={t('settings.autoResume')} help={t('settings.autoResume.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Switch
              value={dto.autoResumeInterrupted}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(on) => save({ autoResumeInterrupted: on })}
            />
          {:else}
            {@render pending()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SettingsRow label={t('settings.keepAwake')} help={t('settings.keepAwake.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Switch
              value={dto.keepAwake}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(on) => save({ keepAwake: on })}
            />
          {:else}
            {@render pending()}
          {/if}
        {/snippet}
      </SettingsRow>
      <SettingsRow label={t('settings.embedMetadata')} help={t('settings.embedMetadata.help')}>
        {#snippet control({ labelId, helpId })}
          {#if dto}
            <Switch
              value={dto.embedMetadata}
              labelledby={labelId}
              aria-describedby={helpId}
              onchange={(on) => save({ embedMetadata: on })}
            />
          {:else}
            {@render pending()}
          {/if}
        {/snippet}
      </SettingsRow>
    {/key}
    <!-- 입력 중인 값을 저장 실패(revision)로 지우지 않으려고 위 {#key} 밖에 둔다 -->
    {#if dto}
      <FileNameTemplateRow />
    {:else}
      <SettingsRow label={t('settings.fileNameTemplate')} help={t('settings.fileNameTemplate.help')}>
        {#snippet control()}
          {@render pending()}
        {/snippet}
      </SettingsRow>
    {/if}
  </SettingsSection>

  <ViewSection {save} />

  <AccountSection />

  <CookieSection />

  <LegacySection />

  <AboutSection onerror={(e) => (error = e)} />
</div>

{#snippet errorDetails()}<ErrorDetails detail={errCopy?.detail ?? ''} />{/snippet}

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: var(--space-24);
  }
  .pending {
    width: var(--label-w);
  }
  .path {
    color: var(--fg-muted);
  }
  .line {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>
