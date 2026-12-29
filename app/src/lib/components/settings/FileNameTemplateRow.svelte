<script lang="ts">
  // 설정 › 받기의 파일 이름 규칙 행(docs/design/features/filename-template.md §5.1, patterns.md §14.4, UI 개편 DC-76).
  // 행 안 순서는 고정이다(76-1): 입력칸 줄 → 예시 줄('예: …') → '저장 안 됨' 자리(DC-48 ⑧, 초안 ≠ 저장값일 때) → Notice(형식 오류·저장 실패, 행의 마지막 자식).
  // 초안은 settings store에 둔다(DC-48 ⑦⑨): 설정 화면을 떠났다 돌아와도 값과 [저장]이 남고, 저장 성공·[기본값으로]·앱 종료에 사라진다.
  // 설정 파일을 못 쓴 저장 실패(`settings`)도 이 행의 마지막 자식 Notice다(DC-87 87-2: 화면 전체 1개라 settings.rowFailure를 읽는다).
  // 입력칸 줄(76-2) = 입력칸(남는 폭) + 같은 줄 끝의 [저장]·[기본값으로]. 폭이 모자라면 단추 묶음이 다음 줄 시작선으로 감긴다(ui.css .field-line).
  // 검증 시점(76-4, patterns.md §6.1): [저장] 때(포커스 칸·조합 중 아니면 select) + 입력칸 blur 때. 타이핑 중에는 오류가 없고
  // CHECK_DEBOUNCE_MS 뒤 예시 이름만 갱신한다(읽을 수 없으면 예시 줄을 비운다). blur 검증은 포커스가 행 밖으로 나갈 때(행의 focusout,
  // 입력칸 → [저장]·[기본값으로] 이동은 행 안이라 검증하지 않는다: 값이 바뀌면 [저장]이 늘 있어 입력칸의 blur만 보면 Tab으로는 검증할 수 없다,
  // app.md 구현 중 변경 201 ②) 값 ≠ 저장값 ∧ 조합 중 아님 ∧ 행 안 pointerdown 직후가 아님 ∧ [←]·Esc 등 보기 전환으로 생긴 blur가 아님일 때만 돈다. 포인터로 생긴
  // blur는 그 누름이 끝난 뒤(클릭 처리 뒤) 보기가 그대로일 때만 본다(WKWebView·WebKitGTK는 단추 클릭에 포커스가 가지 않아 relatedTarget이 null).
  // blur 오류는 [저장] 오류와 같은 inline Notice(role=alert)·aria-invalid이고 포커스를 옮기지 않는다. 늦은 응답은 seq로 버린다.
  // 검증과 예시는 Rust `preview_file_name_template` 한 곳이 한다(정리 규칙을 TS로 옮기지 않는다, T7).
  // 한글을 치는 칸이라 Enter에 동작을 달지 않는다.
  import { onDestroy, tick } from 'svelte';
  import * as api from '../../api';
  import type { AppError, TemplateErrorDto } from '../../bindings';
  import { errorCopy } from '../../copy/errors';
  import { t, type CopyKey } from '../../copy/ko';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { noticeHelp, reportActions } from '../../help';
  import { DEFAULT_FILE_NAME_TEMPLATE } from '../../fileNameTemplate';
  import { CHECK_DEBOUNCE_MS } from '../../receive';
  import { settings } from '../../stores/settings.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import ErrorDetails from '../app/ErrorDetails.svelte';
  import Notice from '../ui/Notice.svelte';
  import SettingsRow from '../ui/SettingsRow.svelte';
  import SaveFailedNotice from './SaveFailedNotice.svelte';
  import TextField from '../ui/TextField.svelte';

  const uid = $props.id();
  const errorId = `${uid}-error`;
  const unsavedId = `${uid}-unsaved`;
  /** 저장 실패 자리 이름(settings.rowFailure.row) */
  const ROW = 'fileNameTemplate';

  /** 저장된 값. 규칙이 없으면(기본 이름) 기본 템플릿 문자열을 보인다 */
  const saved = $derived(settings.dto?.fileNameTemplate ?? DEFAULT_FILE_NAME_TEMPLATE);

  // 칸 값 = 저장 안 한 초안이 있으면 그 값, 없으면 저장값. 저장값과 같아지면 초안을 지운다(원래 글자로 돌아오면 바뀜 아님)
  const draft = $derived(settings.templateDraft ?? saved);
  function setDraft(v: string) {
    settings.templateDraft = v === saved ? null : v;
  }
  let el: HTMLInputElement | null = $state(null);
  let rowEl: HTMLDivElement | null = $state(null);
  let composing = false;
  let preview = $state<string | null>(null);
  /** 첫 예시 응답을 받았는가. 그 전(디바운스 동안)은 예시 줄 자리를 비워 둔다 */
  let previewSettled = $state(false);
  let invalid = $state<TemplateErrorDto | null>(null);
  let failure = $state<AppError | null>(null);
  let busy = $state(false);
  let destroyed = false;

  // 입력이 바뀌면 이전 오류를 걷고(진행 중인 blur 검증도 버린다), 디바운스 뒤 예시 이름을 새로 받는다. 늦게 온 응답은 버린다.
  let seq = 0;
  let blurSeq = 0;
  $effect(() => {
    const value = draft;
    invalid = null;
    blurSeq++;
    const timer = setTimeout(async () => {
      const mine = ++seq;
      let next: string | null = null;
      try {
        const p = await api.previewFileNameTemplate(value);
        next = p.status === 'ok' ? (p.names[0]?.name ?? null) : null;
      } catch {
        next = null;
      }
      if (mine === seq) {
        preview = next;
        previewSettled = true;
      }
    }, CHECK_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });

  // ── blur 검증(76-4) ──
  // 문서 어디서든 pointerdown이 나면 그 누름이 행 안인지 적어 둔다. 누름 때문에 생긴 blur는 같은 작업 안에서 오므로
  // 다음 작업(setTimeout 0)에서 표지를 지운다
  let down: { inRow: boolean } | null = null;
  function onDocPointerDown(e: PointerEvent) {
    const mark = { inRow: !!rowEl && e.target instanceof Node && rowEl.contains(e.target) };
    down = mark;
    // 다음 작업에서 지운다(지연 없는 setTimeout: 같은 누름이 만든 blur만 이 표지를 본다)
    setTimeout(() => {
      if (down === mark) down = null;
    });
  }
  $effect(() => {
    document.addEventListener('pointerdown', onDocPointerDown, true);
    return () => document.removeEventListener('pointerdown', onDocPointerDown, true);
  });
  onDestroy(() => {
    destroyed = true;
  });

  function onFocusOut(e: FocusEvent) {
    const value = draft;
    if (busy || composing || value === saved) return;
    // 포커스가 행 안([저장]·[기본값으로]·입력칸)으로 갔다
    const to = e.relatedTarget;
    if (to instanceof Node && rowEl?.contains(to)) return;
    const pointer = down;
    // 행 안을 누른 직후(WebKit: 단추 클릭에 포커스가 가지 않아 relatedTarget이 null)
    if (pointer?.inRow) return;
    const mine = ++blurSeq;
    const stale = () => destroyed || ui.view !== 'settings' || ui.settingsPane !== 'download' || mine !== blurSeq || draft !== value || composing;
    const check = async () => {
      // 보기 전환(Esc·[←])이나 다른 묶음으로 옮겨 생긴 blur는 사라질 화면이라 알리지 않는다
      if (stale()) return;
      try {
        const p = await api.previewFileNameTemplate(value);
        if (stale()) return;
        if (p.status === 'invalid') {
          invalid = p.error;
          // 행 안에 오류가 생겨 그 아래 컨트롤이 밀린다: 옮겨 간 포커스가(링까지, app.css scroll-margin) 보이게 둔다(2.4.11, M19b 리뷰 R1 점검)
          await tick();
          const f = document.activeElement;
          if (f instanceof HTMLElement && f !== document.body && !rowEl?.contains(f)) f.scrollIntoView?.({ block: 'nearest' });
        }
      } catch {
        // 검증 command가 실패하면 blur에서는 알리지 않는다([저장]이 알린다)
      }
    };
    if (pointer) {
      // 누름이 끝나고 그 클릭이 처리된 뒤(보기 전환이면 이미 바뀌었다) 본다
      let done = false;
      const after = () => {
        if (done) return;
        done = true;
        document.removeEventListener('pointerup', after, true);
        document.removeEventListener('pointercancel', after, true);
        setTimeout(() => void check());
      };
      document.addEventListener('pointerup', after, true);
      document.addEventListener('pointercancel', after, true);
    } else setTimeout(() => void check());
  }

  const changed = $derived(draft !== saved);
  /** 설정 파일을 못 쓴 저장 실패가 이 행의 것인가(DC-87). 그 밖의 실패는 지역 `failure` */
  const settingsFail = $derived(settings.rowFailure?.row === ROW);
  const notDefault = $derived(draft.trim() !== DEFAULT_FILE_NAME_TEMPLATE);
  // `settings`(설정 파일을 못 씀)는 아래 SaveFailedNotice가 같은 자리(행의 마지막 자식)에 그린다
  const failCopy = $derived(failure && failure.code !== 'settings' ? errorCopy(failure, { place: 'other' }) : null);
  // 관리자에게 보내는 갈래(DC-27): [문제 보고용 정보 복사] + L2 report 링크(M12 리뷰 D2). 오류가 바뀌면 라벨을 되돌린다
  const reportCopied = new CopiedLabel();
  onDestroy(() => reportCopied.dispose());
  $effect(() => {
    void failure;
    reportCopied.reset();
  });
  const failActions = $derived(reportActions(failCopy, failure, settings.info, reportCopied));

  const ERROR_KEY = {
    unbalancedBrace: 'settings.fileNameTemplate.error.brace',
    unknownToken: 'settings.fileNameTemplate.error.unknown',
    duplicateToken: 'settings.fileNameTemplate.error.duplicate',
    pathSeparator: 'settings.fileNameTemplate.error.separator',
    missingTitle: 'settings.fileNameTemplate.error.noTitle',
    tooLong: 'settings.fileNameTemplate.error.tooLong',
  } as const satisfies Record<TemplateErrorDto['kind'], CopyKey>;

  // 길이 초과 문장에는 바이트 수·상한을 넣지 않는다(DC-76 76-5, C-76-1). DTO `max`는 남지만 문구에 쓰지 않는다
  const invalidText = $derived(
    invalid ? t(ERROR_KEY[invalid.kind], { token: invalid.token === undefined ? '' : `{${invalid.token}}` }) : '',
  );

  // 설명 순서: 오류 → 도움말 → '저장 안 됨'(DC-48 ⑧, 초안 ≠ 저장값일 때)
  function fieldProps(helpId: string | undefined) {
    const rest = [helpId, changed ? unsavedId : undefined].filter(Boolean).join(' ') || undefined;
    return invalid
      ? { invalid: true as const, 'aria-describedby': rest ? `${errorId} ${rest}` : errorId }
      : { invalid: false as const, 'aria-describedby': rest };
  }

  async function save() {
    busy = true;
    failure = null;
    invalid = null;
    blurSeq++;
    try {
      // 마지막 미리보기가 아니라 지금 값으로 새로 검증한다
      const p = await api.previewFileNameTemplate(draft);
      if (p.status === 'invalid') {
        invalid = p.error;
        busy = false;
        await tick();
        el?.focus();
        if (!composing) el?.select();
        return;
      }
    } catch (e) {
      failure = e as AppError;
      busy = false;
      return;
    }
    const err = await settings.patch({ fileNameTemplate: draft }, { row: ROW });
    failure = err?.code === 'settings' ? null : err;
    busy = false;
    // 저장 성공이면 초안이 사라진다(DC-48 ⑨). 셸은 앞뒤 공백만 붙은 기본 규칙을 "규칙 없음"으로 저장해 저장값이 그대로일 수 있어
    // 직접 지운다(안 그러면 [저장]이 남는다). 실패하면 입력값·[저장]을 남긴다(DC-87 87-2)
    if (!err) settings.templateDraft = null;
  }

  async function reset() {
    failure = null;
    invalid = null;
    blurSeq++;
    if (settings.dto?.fileNameTemplate != null) {
      busy = true;
      const err = await settings.patch({ fileNameTemplate: null }, { row: ROW });
      failure = err?.code === 'settings' ? null : err;
      busy = false;
      // 실패하면 입력값을 남긴다(DC-87 87-2)
      if (err) return;
    }
    // [기본값으로]는 초안을 버린다(DC-48 ⑨)
    settings.templateDraft = null;
  }
</script>

<div class="template" bind:this={rowEl} data-template-row onfocusout={onFocusOut}>
  <SettingsRow class="row-stack" label={t('settings.fileNameTemplate')} help={t('settings.fileNameTemplate.help')}>
    {#snippet control({ labelId, helpId })}
      <!-- 입력칸 줄(76-2): 입력칸이 남는 폭, [저장]·[기본값으로]는 같은 줄 끝. 좁으면 묶음이 다음 줄 시작선(layout.css) -->
      <div class="field-line">
        <span class="field-line-input">
          <TextField
            labelledby={labelId}
            bind:value={() => draft, setDraft}
            bind:el
            disabled={busy}
            {...fieldProps(helpId)}
            oncompositionstart={() => (composing = true)}
            oncompositionend={() => (composing = false)}
          />
        </span>
        <!-- 이미 같은 값이면 할 일이 없어 그리지 않는다(사유 없는 비활성은 두지 않는다, patterns.md §6.4) -->
        {#if changed || notDefault}
          <div class="field-line-actions">
            {#if changed}
              <Button size="sm" loading={busy} onclick={save}>{t('common.save')}</Button>
            {/if}
            {#if notDefault}
              <Button size="sm" disabled={busy} onclick={reset}>{t('settings.fileNameTemplate.reset')}</Button>
            {/if}
          </div>
        {/if}
      </div>
    {/snippet}
  </SettingsRow>
  {#if preview !== null}
    <p class="preview selectable">{t('settings.fileNameTemplate.preview', { name: preview })}</p>
  {:else if !previewSettled && !invalid}
    <!-- 첫 예시가 오기 전(디바운스)에는 예시 줄 자리를 비워 둔다. 불러오는 중 자리 표시(전폭 입력 + 예시 줄)에서
         불러온 직후 행이 한 줄 줄었다가 다시 느는 것을 막는다(DC-24 24-2, layout/load-shift) -->
    <p class="preview preview-reserve" aria-hidden="true"></p>
  {/if}
  {#if changed}
    <!-- '저장 안 됨'(DC-48 ⑧): 예시 줄 다음·Notice 앞, 칸의 설명(aria-describedby)이다. 상태 조각이라 낭독 영역이 아니다 -->
    <p class="unsaved" id={unsavedId} data-unsaved>{t('settings.unsaved')}</p>
  {/if}
  <!-- Notice는 행의 마지막 자식이다(76-1): 형식 오류와 저장 실패(설정 파일을 못 씀 포함, DC-87)가 같은 자리 -->
  {#if invalid}
    <div class="below">
      <Notice id={errorId} variant="inline" tone="danger">{invalidText}</Notice>
    </div>
  {:else if settingsFail}
    <div class="below"><SaveFailedNotice row={ROW} bare /></div>
  {:else if failCopy}
    <div class="below">
      <Notice variant="inline" tone="danger" title={failCopy.title} actions={failActions} help={noticeHelp(failCopy.helpId)} details={failCopy.detail ? errorDetails : undefined}>
        {#if failCopy.body}<p class="line">{failCopy.body}</p>{/if}
      </Notice>
    </div>
  {/if}
</div>

{#snippet errorDetails()}<ErrorDetails detail={failCopy?.detail ?? ''} />{/snippet}

<style>
  /* 설정 그룹의 행 사이 선(.surface-group > .row + .row)은 직계 자식 행에만 걸려 여기서 직접 긋는다 */
  .template {
    border-top: 1px solid var(--separator);
    padding-bottom: var(--space-6);
  }
  /* 예시 줄이 없으면(형식 오류) 칸 아랫변 → 알림 윗변 = 행 아래 여백 6 + 2 = 8(DC-18 ①, T18.5).
     예시 줄이 있으면 예시와 알림 사이를 8 띄운다 */
  .below {
    padding: var(--space-2) var(--space-12) 0;
  }
  .preview + .below,
  .unsaved + .below {
    padding-top: var(--space-8);
  }
  .preview {
    margin: 0;
    padding: 0 var(--space-12);
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    overflow-wrap: anywhere;
  }
  /* 상태 조각: 보조 글(4.5:1 이상, --fg-muted) caption 크기, 예시 줄과 같은 좌우 여백 */
  .unsaved {
    margin: 0;
    padding: 0 var(--space-12);
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .preview-reserve {
    height: var(--leading-caption);
  }
  .line {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>
