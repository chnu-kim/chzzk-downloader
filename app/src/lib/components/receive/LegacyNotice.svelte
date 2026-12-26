<script lang="ts" module>
  // 이번 실행에서 제목을 이미 읽었는지: 홈 ↔ 설정 왕복으로 다시 그려져도 낭독은 한 번(DC-71 71.1)
  let announced = false;

  /** 시험용: 실행 하나를 새로 시작한 것처럼 낭독 표식을 지운다 */
  export function resetLegacyNoticeForTest() {
    announced = false;
  }
</script>

<script lang="ts">
  // 예전 설정 가져오기 알림(UI 개편 DC-71, 옛 D3 대화상자): 첫 실행에 옛 명령줄 버전 설정을 찾았고 아직 답하지 않았으면
  // 홈 본문 열(입력 영역 아래, '다운로드' 절 위)에 info 알림 하나. 모달·막·포커스 이동 없음, ✕ 없음, 동작은 [가져오기]·[나중에].
  // 쿠키가 들어 있을 수 있어 자동으로 적용하지 않는다. 답(둘 중 하나)은 셸 표식을 지워 다음 실행에도 묻지 않는다.
  // 답하지 않고 앱을 끝내면 다음 실행에 다시 나온다(셸 '답함' 표식). 글자 요소는 라이브 영역이 아니고 나타날 때
  // LiveAnnouncer가 제목만 한 번 읽는다(components.md §2.12 예외). 사라질 때 포커스가 안에 있었으면 주소 칸으로 옮긴다.
  // 옛 쿠키가 꺼진 채 들어오면(`cookiesOff`, 옛 '성인 컨텐츠' 꺼짐) 목록 아래 안내 한 줄(구현 중 변경 130).
  import type { AppError } from '../../bindings';
  import { errorCopy } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { formatCount } from '../../format/duration';
  import { announcer } from '../../stores/announce.svelte';
  import { isSettingsWrite, settings } from '../../stores/settings.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Notice from '../ui/Notice.svelte';

  const c = $derived(settings.legacyCandidate);
  let busy = $state(false);
  let root = $state<HTMLElement | null>(null);

  function announce(_el: HTMLElement) {
    if (announced) return;
    announced = true;
    announcer.say(t('dialog.legacy.title'));
  }

  /** 알림이 사라지기 직전에 부른다: 포커스가 안에 있었으면 사라진 뒤 주소 칸으로 */
  function leaveFocus(): () => void {
    const inside = root?.contains(document.activeElement) ?? false;
    return () => {
      if (inside) queueMicrotask(() => ui.urlTarget?.focus());
    };
  }

  function later() {
    const after = leaveFocus();
    void settings.answerLegacyLater();
    after();
  }

  async function doImport() {
    if (busy) return;
    busy = true;
    const after = leaveFocus();
    try {
      const r = await settings.importLegacy(null);
      toasts.push(r ? t('legacy.done') : t('legacy.notFound'), r ? 'success' : 'info');
    } catch (e) {
      settings.legacyPromptDone = true;
      const err = e as AppError;
      // 설정 파일을 못 쓴 실패는 설정 화면 밖이라 B2가 알리고 [다시 시도]가 같은 가져오기를 다시 한다(UI 개편 DC-87 87-3).
      // 옛 settings.json 형식 오류(경로 없는 settings)는 다시 해도 같으므로 B2가 아니라 토스트다(M19b 리뷰 D2)
      if (isSettingsWrite(err)) settings.failOutside(err, () => settings.importLegacy(null));
      else toasts.push(errorCopy(err, { place: 'other', legacyImport: true }).title, 'danger');
    } finally {
      busy = false;
      after();
    }
  }
</script>

{#if c}
  <div class="legacy-notice" bind:this={root} {@attach announce}>
    <Notice
      tone="info"
      live="announcer"
      title={t('dialog.legacy.title')}
      actions={[
        { id: 'import', label: t('dialog.legacy.import'), loading: busy, onclick: () => void doImport() },
        { id: 'later', label: t('common.later'), onclick: later },
      ]}
    >
      <!-- 본문 한 문장 + 가져올 것의 목록(`ul`, 고르기 없음). 항목은 문장 조각이 아니라 항목 키로 나눈다(content.md §2) -->
      <p>{t('dialog.legacy.body')}</p>
      <ul class="items">
        <li>{t('dialog.legacy.item.folder')}</li>
        {#if c.recentCount > 0}<li>{t('dialog.legacy.item.recent', { n: formatCount(c.recentCount) })}</li>{/if}
        {#if c.hasCookies}<li>{t('dialog.legacy.item.cookies')}</li>{/if}
      </ul>
      {#if c.hasCookies && c.cookiesOff}<p class="note">{t('dialog.legacy.cookiesOff.help')}</p>{/if}
    </Notice>
  </div>
{/if}

<style>
  .legacy-notice {
    margin-top: var(--space-24);
  }
  .note {
    margin-top: var(--space-8);
    color: var(--fg-muted);
  }
  .items {
    margin-top: var(--space-8);
    padding-inline-start: var(--space-20);
  }
</style>
