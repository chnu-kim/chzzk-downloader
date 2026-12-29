<script lang="ts">
  // 예전 설정 가져오기(patterns.md §14.4): 폴더를 골라 예전 명령줄 버전의 저장 폴더·로그인 정보·마지막 화질을 가져온다. 경고(평문 쿠키 등)는
  // 사용자가 행동해야 하는 내용이라 토스트가 아니라 여기 Notice로 남긴다(patterns.md §1.2).
  import { onDestroy } from 'svelte';
  import * as api from '../../api';
  import type { AppError } from '../../bindings';
  import { errorCopy } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { noticeHelp, reportActions } from '../../help';
  import { settings } from '../../stores/settings.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import Button from '../ui/Button.svelte';
  import ErrorDetails from '../app/ErrorDetails.svelte';
  import Notice from '../ui/Notice.svelte';
  import SettingsRow from '../ui/SettingsRow.svelte';
  import SettingsSection from './SettingsSection.svelte';

  let busy = $state(false);
  let error = $state<AppError | null>(null);
  const errCopy = $derived(error ? errorCopy(error, { place: 'other', legacyImport: true }) : null);
  // 관리자에게 보내는 갈래(DC-27): [문제 보고용 정보 복사] + L2 report 링크(M12 리뷰 D2). 오류가 바뀌면 라벨을 되돌린다
  const reportCopied = new CopiedLabel();
  onDestroy(() => reportCopied.dispose());
  $effect(() => {
    void error;
    reportCopied.reset();
  });
  const errActions = $derived(reportActions(errCopy, error, settings.info, reportCopied));
  const last = $derived(settings.dto?.importedFrom ?? null);

  async function pick() {
    error = null;
    busy = true;
    try {
      const dir = await api.pickFolder();
      if (!dir) return;
      const r = await settings.importLegacy(dir);
      toasts.push(r ? t('legacy.done') : t('legacy.notFound'), r ? 'success' : 'info');
    } catch (e) {
      error = e as AppError;
    } finally {
      busy = false;
    }
  }
</script>

<SettingsSection title={t('settings.legacy.title')}>
  <!-- 행 라벨은 명사구(C-71-2), 옛 라벨 문장은 help 줄로 그대로 옮기고 마지막 가져오기 경로를 그 뒤에 잇는다(UI 개편 DC-71 71.4) -->
  <SettingsRow
    label={t('settings.legacy.label')}
    help={last ? `${t('settings.legacy.body')} ${t('settings.legacy.last', { path: last })}` : t('settings.legacy.body')}
  >
    {#snippet control({ labelId, helpId })}
      <Button aria-describedby={[labelId, helpId].filter(Boolean).join(' ')} disabled={busy} onclick={pick}>{t('settings.legacy.pick')}</Button>
    {/snippet}
  </SettingsRow>
  {#each settings.legacyWarnings as w, i (i)}
    <div class="row"><div class="slot"><Notice tone="warning">{w}</Notice></div></div>
  {/each}
  {#if errCopy}
    <div class="row">
      <div class="slot">
        <Notice tone="danger" title={errCopy.title} actions={errActions} help={noticeHelp(errCopy.helpId)} details={errCopy.detail ? errorDetails : undefined}>
          {#if errCopy.body}<p class="msg">{errCopy.body}</p>{/if}
        </Notice>
      </div>
    </div>
  {/if}
</SettingsSection>

{#snippet errorDetails()}<ErrorDetails detail={errCopy?.detail ?? ''} />{/snippet}

<style>
  .slot {
    flex: 1 1 100%;
    min-width: 0;
  }
  .msg {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>
