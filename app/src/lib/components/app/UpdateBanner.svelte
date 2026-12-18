<script lang="ts">
  // 업데이트 배너(B4, system/patterns.md §12, worker.md §11.6). 표시 전용이다: 배선은 AppBanners와 update store가 한다.
  // 새 버전·받는 중·설치 중·실패(다시 받을 새 버전이 있을 때 [다시 시도], 없거나 서명 확인 실패면 [업데이트 확인])가 모두 이 한 노드다.
  // 동작 단추의 id가 늘 같아 같은 단추 노드로 남는다: 누른 단추의 포커스와 라이브 영역이 끊기지 않는다(worker.md 77, app.md 129,
  // UI 개편 DC-65 R65-5: 실패 배너에서 [업데이트 확인] → 새 버전이면 포커스가 그 주 단추에 그대로 있다).
  //
  // 받는 중·설치 중(UI 개편 DC-64 ①): 본문 글 아래 진행 막대 하나(같은 노드, 받는 중 → 설치 중에도 바뀌지 않는다). 총량을 알면 값 = 화면
  // 퍼센트 정수, 모르거나 설치 중이면 값 모름(정지 무늬, valuetext = 화면 글). 막대 이름은 진행 글(aria-labelledby).
  // [지금 업데이트]는 라벨 글자를 그대로 보이고 회전 표시 없이 aria-disabled이며 진행 글을 가리킨다(aria-describedby). [×] 없음.
  // 낭독은 AppBanners가 상주 LiveAnnouncer로 25% 문턱마다 한다(DC-57): 이 노드에는 라이브 영역이 없다.
  // 새 버전(UI 개편 DC-64 ②): [지금 업데이트] + [×](이번 실행만), [나중에] 없음. 바뀐 점은 기본 접힘(DC-22).
  // 실패(UI 개편 DC-65 R65-1·R65-2): 두 칸(제목 + 본문 `common.keepUsing`) + 해결 동작 하나 + [×]. 서명 확인 실패는 danger(낭독은 alert).
  import { t } from '../../copy/ko';
  import { keepSepWithPrev, updateNoteLines } from '../../format/display';
  import Notice from '../ui/Notice.svelte';
  import ProgressBar from '../ui/ProgressBar.svelte';
  import UpdateNotes from './UpdateNotes.svelte';

  type Mode = 'available' | 'progress' | 'failed' | 'untrusted';

  interface Props {
    mode: Mode;
    version: string;
    /** 진행 글(받는 중·설치 중, 배너·설정 결과 줄 같은 문자열). progress에서만 */
    progressText?: string | null;
    /** 진행 막대 값(0~99 정수). null이면 값 모름(총량 모름·설치 중) */
    progressValue?: number | null;
    /** latest.json의 바뀐 점(서명되지 않는 일반 텍스트). 새 버전을 알릴 때만 접는 줄로 보인다 */
    notes?: string | null;
    /** 동작 단추 라벨: [지금 업데이트]·[다시 시도]·[업데이트 확인] */
    actionLabel: string;
    /** 동작이 진행 중이라 다시 누를 수 없다([업데이트 확인] 확인 중, R65-5) — 눌린 채 회전 */
    actionLoading?: boolean;
    /** 설치 요청 중·받는 중·설치 중: [지금 업데이트]가 라벨 그대로 눌리지 않는다(회전 없음) */
    actionBlocked?: boolean;
    onaction: () => void;
    /** [×]. 없으면 [×]를 그리지 않는다(받는 중·설치 중) */
    onclose?: () => void;
  }

  let { mode, version, progressText = null, progressValue = null, notes = null, actionLabel, actionLoading = false, actionBlocked = false, onaction, onclose }: Props = $props();

  const uid = $props.id();
  const progressId = `${uid}-progress`;
  const failedMode = $derived(mode === 'failed' || mode === 'untrusted');
  // 정리 뒤 남는 줄이 있을 때만 슬롯을 넘긴다(빈 자기 줄이 생기지 않게)
  const hasNotes = $derived(updateNoteLines(notes).length > 0);
</script>

<Notice
  variant="banner"
  tone={mode === 'untrusted' ? 'danger' : mode === 'failed' ? 'warning' : 'info'}
  title={mode === 'untrusted' ? t('update.untrusted') : mode === 'failed' ? t('update.failed') : undefined}
  actions={[
    {
      id: 'install',
      label: actionLabel,
      loading: actionLoading,
      blocked: actionBlocked,
      describedby: mode === 'progress' ? progressId : undefined,
      onclick: onaction,
    },
  ]}
  {onclose}
  details={mode === 'available' && hasNotes ? details : undefined}
>
  {#if failedMode}
    {t('common.keepUsing')}
  {:else if mode === 'progress'}
    <!-- 가운뎃점을 앞 조각에 붙여 그린다(감길 때 줄 앞에 오지 않게, MG1). 막대 valuetext·라이브 영역은 원래 글 -->
    <span id={progressId} class="progress-text">{progressText == null ? null : keepSepWithPrev(progressText)}</span>
    <div class="update-progress"><ProgressBar value={progressValue} valuetext={progressValue === null ? (progressText ?? undefined) : undefined} labelledby={progressId} /></div>
  {:else}
    {t('update.banner', { version })}
  {/if}
</Notice>

{#snippet details()}
  <UpdateNotes {notes} />
{/snippet}

<style>
  /* 진행 글 아래 막대(글 줄과 같은 폭, 위 간격 8) */
  .progress-text {
    display: block;
  }
  .update-progress {
    display: block;
    margin-top: var(--space-8);
  }
</style>
