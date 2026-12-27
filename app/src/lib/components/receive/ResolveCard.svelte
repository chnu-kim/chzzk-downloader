<script lang="ts">
  // 영상 카드(system/patterns.md §6.5·§14.2 (c)). 화질·폴더·파일 이름을 고르고 `enqueue`한다.
  // 파일 이름·화질·폴더가 바뀔 때마다 CHECK_DEBOUNCE_MS 뒤 `check_output`을 부르고, 지금 입력의 결과가 올 때까지
  // [받기]를 막는다(낡은 결과로 충돌 안내를 건너뛰지 않게). 같은 이름 파일을 "덮어쓰기"로 골랐으면 [받기]가 D7을 연다.
  // 빠른 다시보기는 구간 줄 하나(RangeSummary)만 두고, 구간은 창 전체 편집 화면(RangeEditor, range-editor.md D67)에서 고른다.
  // 카드가 가진 상태는 확정 구간 `applied`(처음은 null = 전체)와 편집 화면 열림 `editorOpen`이고, 검사 열쇠·요청·크기 미리보기는 `applied` 하나만 읽는다(RE2).
  // 일반 VOD·클립은 지금처럼 "미리보기" 섹션(WatchPanel)이 있다(RE14).
  // 영역(region)의 이름은 영상 제목이다(h3). 머리 h2는 섹션 제목 급의 `card.title`.
  // 카드와 `.main` 사이 어떤 조상에도 overflow를 두지 않는다: 바닥 줄(.card-footer)이 sticky라서다.
  // 바닥 줄(DC-34·DC-36): ([다운로드 예약], f7 시작 쪽) [취소] 다음 [받기]. [받기]가 이유 있는 비활성이면 바닥 줄 시작 쪽에 그 이유 한 줄(FOOTER_REASON_ID)을 두고
  // 막힌 바닥 줄 단추가 그 id를 가리킨다. 소유권으로 막힌 카드(DC-39)는 소유권 알림을 메타 줄 바로 아래에 두고 받기 전용 입력을 disabled로
  // (값 유지, 충돌 검사 생략) 둔다. 미리보기·구간 편집의 게이트 거부는 카드의 소유권 상태를 갱신한다(deniedOwnership).
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import * as api from '../../api';
  import type { AppError, OutputCheck, ResolvedDto, TimeRangeDto } from '../../bindings';
  import { actionLabel, errorCopy, errorTone, recheckStatus, type ActionId } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { sizeBaseOf } from '../../format/bytes';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { noticeHelp } from '../../help';
  import { ariaShortcut, shortcutText, shortcutTitle } from '../../platform';
  import { copyReport } from '../../report';
  import {
    BLOCK_REASON_ID,
    CHECK_ERROR_ID,
    FOOTER_REASON_ID,
    CHECK_DEBOUNCE_MS,
    DEFAULT_CHOICES,
    askFolderBeforeDownload,
    askBypassesBlock,
    askStartFolder,
    fileExt,
    buildEnqueueRequest,
    canDownload,
    checkKey,
    downloadBlock,
    footerReasonText,
    ownershipBlocks,
    pathFileName,
    kindTone,
    metaParts,
    notices,
    rangeSecs,
    qualitySize,
    savedFileName,
    usesFreeName,
    type AskOutcome,
    type CardChoices,
  } from '../../receive';
  import { announcer } from '../../stores/announce.svelte';
  import { auth } from '../../stores/auth.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { resolver } from '../../stores/resolve.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { modKey, ui } from '../../stores/ui.svelte';
  import { outOfViewWithRing, revealInBand } from '../../reveal';
  import { LOADER_DELAY_MS } from '../../timing';
  import { settleCut } from '../../stickyBars';
  import OverwriteDialog from '../app/OverwriteDialog.svelte';
  import Badge from '../ui/Badge.svelte';
  import Button from '../ui/Button.svelte';
  import { isImeKey } from '../ui/focus';
  import IconButton from '../ui/IconButton.svelte';
  import ErrorDetails from '../app/ErrorDetails.svelte';
  import Notice from '../ui/Notice.svelte';
  import Surface from '../ui/Surface.svelte';
  import ConflictNotice from './ConflictNotice.svelte';
  import FilenameField from './FilenameField.svelte';
  import FolderField from './FolderField.svelte';
  import OwnershipNotice from './OwnershipNotice.svelte';
  import QualityPicker from './QualityPicker.svelte';
  import RangeEditor from './RangeEditor.svelte';
  import RangeSummary from './RangeSummary.svelte';
  import SchedulePanel from './SchedulePanel.svelte';
  import WatchPanel from './WatchPanel.svelte';
  import { firstHourAfter, nextOccurrence } from '../../schedule';

  interface Props {
    view: ResolvedDto;
    /** 이 카드의 불러오기 세대(부모 {#key}). 고른 값을 이 세대에 묶어 스토어에 둔다(설정 왕복 유지, DC-06·MV1) */
    gen: number;
    onclose: () => void;
    /** 목록에 넣은 뒤(카드를 접고 입력줄로 돌아간다) */
    onadded: () => void;
    /** 오류 동작 중 카드가 처리하지 않는 것(설정 열기·보고 복사 등) */
    onaction: (a: ActionId, err: AppError) => void;
    /** 충돌 안내의 [목록에서 보기] */
    onshowjob: (jobId: number) => void;
  }

  let { view, gen, onclose, onadded, onaction, onshowjob }: Props = $props();

  /**
   * 미리보기·구간 편집의 게이트 거부(notOwnContent·ownershipUnknown)로 알게 된 소유권(DC-39). 불러올 때의 판정보다 앞선다.
   * 카드는 불러올 때마다 새로 만들어져(부모 {#key}) 다음 영상으로 넘어가지 않는다
   */
  // 설정 왕복 뒤 다시 붙는 같은 카드는 앞서 알게 된 거부를 이어받는다(DC-06, MV1 리뷰 D3: 막힌 카드가 왕복으로 풀리지 않게)
  let deniedOwnership: 'notOwn' | 'unknown' | null = $state(untrack(() => resolver.draftFor(gen)?.deniedOwnership ?? null));
  const ownership = $derived(deniedOwnership ?? view.ownership);
  /** 소유권 알림 제목(바닥 줄 이유가 그대로 쓴다) */
  let ownershipTitle: string | null = $state(null);
  async function denied(code: AppError['code']) {
    if (code === 'notOwnContent') deniedOwnership = 'notOwn';
    else if (code === 'ownershipUnknown') deniedOwnership = 'unknown';
    else return;
    // 미리보기 섹션이 사라지며 그 안에 있던 포커스([영상 보기]·줄 머리)가 body로 떨어지면 새로 생긴 소유권 알림으로 옮긴다
    // (그 알림의 첫 동작, 없으면 카드 제목. M7 리뷰 D4). 편집 화면이 열려 있으면 그 층이 포커스를 쥐고 있어 건드리지 않는다
    await tick();
    const a = document.activeElement;
    if (editorOpen || (a && a !== document.body && a.isConnected)) return;
    const card = titleEl?.closest<HTMLElement>('.card');
    const target = card?.querySelector<HTMLElement>('.ownership button:not([disabled]), .ownership a[href]') ?? titleEl;
    target?.focus();
  }
  /**
   * 소유권이 다시 허락됐다(M7 리뷰 D5): 편집 화면의 미리보기가 열렸거나, 소유권 알림 [다시 불러오기]의 판정이 불러올 때와 같다(`same`).
   * 거부로 갱신한 막힘을 풀어 불러올 때의 판정으로 돌아간다(미리보기 섹션이 다시 생기고 게이트가 다시 판정한다, 리뷰 M3 D8과 같은 뜻)
   */
  function allowed() {
    deniedOwnership = null;
  }

  // 카드는 불러올 때마다 새로 만들어지므로(부모가 {#key}) 처음 값만 쓴다.
  const initial = untrack(() => ({
    quality: Math.min(Math.max(view.defaultQualityIndex, 0), Math.max(view.qualities.length - 1, 0)),
    fileName: view.suggestedFileName,
  }));
  /**
   * 설정에 다녀와 다시 붙는 같은 카드(같은 gen)면 앞서 고른 값으로 시작한다(DC-06 "왕복에서 카드 상태 유지", 검증 v1 ux-1).
   * 새로 불러온 카드는 없다(null)
   */
  const restored = untrack(() => resolver.draftFor(gen));

  // 구간(range.md §5, range-editor.md RE2): 확정 구간은 카드마다 null(전체)로 시작한다(다음 영상에서 실수로 구간을 받지 않게, R62).
  // 편집 화면의 초안은 [구간 적용하기]가 검증을 통과할 때만 여기로 온다. [닫기]·Esc는 이 값을 건드리지 않는다.
  let applied: TimeRangeDto | null = $state(restored?.applied ?? null);
  /** 구간 편집 화면이 열려 있는가(열려 있는 동안 이 카드는 inert 층 아래다) */
  let editorOpen = $state(false);
  /** [구간 편집…] 단추: 편집 화면이 닫힐 때 포커스를 돌려받는다 */
  let editBtn: HTMLButtonElement | null = $state(null);

  let qualityIndex = $state(restored?.qualityIndex ?? initial.quality);
  /** null = 설정의 저장 폴더 */
  let folder: string | null = $state(restored?.folder ?? null);
  let fileName = $state(restored?.fileName ?? initial.fileName);
  let choices: CardChoices = $state({ ...(restored?.choices ?? DEFAULT_CHOICES) });
  let check: OutputCheck | null = $state(null);
  let checkedKey: string | null = $state(null);
  let checkError: AppError | null = $state(null);
  let enqueueError: AppError | null = $state(null);
  /** 보이는 오류가 생긴 그때 네이버 로그인 정보를 보냈는가(켜고 돌아와도 '만료됐어요'로 바뀌지 않게) */
  let errorSent: boolean | undefined = $state(undefined);
  let busy = $state(false);
  let titleEl: HTMLHeadingElement | null = $state(null);
  /** D7: 덮어쓰기를 고르고 [받기]를 눌렀을 때의 확인 대화상자 */
  let confirmOverwrite = $state(false);
  /** 같은 입력으로 다시 검사하고 싶을 때 올린다 */
  let recheck = $state(0);
  /** f5: 묻기 폴더 창이 열려 있다(카드 busy, [받기] aria-busy, 이중 입력 0, DC-F5.6) */
  let asking = $state(false);
  /** f5: 이 카드에서 묻기로 마지막에 고른 폴더(다음 묻기 창의 시작 폴더 (가), DC-F5.5) */
  let askPicked: string | null = $state(restored?.askPicked ?? null);
  /** f5: 묻기로 고른 폴더를 들고 멈췄다(그 폴더). [변경…]으로 폴더를 바꾸면 놓는다 */
  let askHeld: string | null = $state(restored?.askHeld ?? null);
  /** [받기]: 묻기 창 취소·멈춤 뒤 포커스가 돌아온다(DC-F5.6) */
  let downloadEl: HTMLButtonElement | null = $state(null);
  /** 카드 안내 묶음(충돌·소유권·오류). 묻기로 멈춘 뒤 화면에 맞춘다 */
  let warningsEl: HTMLDivElement | null = $state(null);

  // 카드 인라인 예약(f7 DC-F7.11). 펼침은 카드 안 한 행이고 대화상자가 아니다
  /** 예약 펼침이 열려 있다 */
  let scheduleOpen = $state(false);
  let scheduleHour = $state(0);
  let scheduleMinute = $state(0);
  /** 바닥 줄 [다운로드 예약](접으면 포커스가 돌아온다) */
  let scheduleBtn: HTMLButtonElement | null = $state(null);
  /** 펼침의 시 칸(펼치면 포커스가 간다) */
  let scheduleHourEl: HTMLSelectElement | null = $state(null);
  /** 펼침의 [예약](예약 흐름의 묻기 뒤 포커스가 돌아온다) */
  let scheduleConfirmEl: HTMLButtonElement | null = $state(null);
  /**
   * 지금 진행 중인 등록의 예약(고른 현지 시·분). [예약]이 묻기·D7·[다시 시도]를 거쳐 등록까지 들고 간다. [받기]·Mod+Enter는 늘 null이다
   * (펼친 동안에도 즉시 받기, M-6·M-8). UTC 시각은 누를 때가 아니라 등록하는 순간(`submit`)에 "다음에 오는 그 시각"으로 정한다:
   * 묻기 창·덮어쓰기 확인·[다시 시도]로 등록이 늦어져도 지난 시각으로 등록되지 않는다(F7-M3 리뷰 D1)
   */
  let submitAt: { hour: number; minute: number } | null = null;
  const SCHEDULE_PANEL_ID = 'card-schedule';

  function wantsOverwrite(c: OutputCheck | null, ch: CardChoices): boolean {
    return !!c && c.exists && ch.existing === 'overwrite' && !usesFreeName(c, ch);
  }

  const quality = $derived(view.qualities[qualityIndex]);
  /** 산출 파일 확장자: 오디오만 행은 `.m4a` */
  const ext = $derived(fileExt(quality));
  const tone = $derived(kindTone(view.meta.kind, view.playbackKind));
  /**
   * 미리보기를 그리는 카드인가: 받을 수 있는 영상의 통짜 mp4(progressive)와 빠른 다시보기(liveRewindHls). 생방송은 없다.
   * tone이 아니라 재생 방식으로 판정한다(클립은 재생 방식과 무관하게 tone이 clip이다)
   */
  const watchable = $derived(
    (view.playbackKind === 'progressive' || view.playbackKind === 'liveRewindHls') && !ownershipBlocks(ownership),
  );
  /**
   * 구간 줄이 있는 카드: 빠른 다시보기와 일반 VOD(클립·생방송에는 없다, app.md 구현 중 변경 985). 소유권으로 막혀도 숨기지 않고
   * 꺼진 채 보인다(DC-39, README D67). 그때 구간은 늘 null(전체)이다
   */
  const rangeShown = $derived(tone === 'rewind' || tone === 'vod');
  /** 오디오만 받기에는 구간이 없다: 줄은 "전체"로 꺼지고, 영상 화질로 돌아오면 정해 둔 구간이 다시 보인다 */
  const rangeApplies = $derived(rangeShown && watchable && !quality?.audioOnly);
  const range = $derived(rangeApplies ? applied : null);
  const key = $derived(checkKey(folder, fileName, quality?.id ?? '', range));
  /** 화질 행 "약 N GB"의 길이: 칸이 파싱될 때만 구간 기준(조용한 미리보기) */
  const sizeSecs = $derived(rangeSecs(range, view.meta.durationSecs));
  const defaultFolder = $derived(settings.dto?.effectiveDownloadFolder ?? settings.info?.defaultDownloadFolder ?? '');
  const folderPath = $derived(folder ?? defaultFolder);
  /** "이번 한 건만" caption(C-f5-4, DC-F5.2): 카드가 묻기로 고른 폴더를 들고 멈췄고 그 폴더가 기본 저장 폴더가 아닐 때 */
  const askOnce = $derived(askHeld != null && folder === askHeld && askHeld !== defaultFolder);
  const ready = $derived(
    !!quality &&
      canDownload({ fileName, check, checkedKey, currentKey: key, busy, ownership, choices }),
  );
  /** 이 검사 결과가 지금 입력의 것인가(낡은 결과의 충돌 안내·사유를 보이지 않는다) */
  const fresh = $derived(check != null && checkedKey === key);
  /** [받기]를 막는 사유(없으면 null). 사유가 있으면 그 문장 요소를 aria-describedby로 잇는다 */
  const blocked = $derived(downloadBlock({ ownership, fileName, check: fresh ? check : null, choices }));
  /**
   * 막힌 [받기]가 가리킬 이유 요소 id(T13.4): 사유가 있으면 그 문장, 사유 없이 검사가 실패해 못 받으면 보이는 오류 Notice.
   * 검사가 돌아오기 전(디바운스·응답 대기)과 큐에 넣는 중의 잠깐은 바닥 줄 이유 글(card.download.checking)이다(LOADER_DELAY_MS 뒤, #340, 문구 C-13-1)
   */
  const checkFailed = $derived(!ready && !!checkError && !enqueueError);
  /**
   * 사유 없이 잠깐 막힘: 지금 입력의 검사가 돌아오기 전(디바운스·응답 대기)이거나 큐에 넣는 중(#340, 문구 C-13-1).
   * f5 묻기 폴더 창이 열린 동안(asking)은 사용자가 폴더를 고르는 중이라 확인 중 글을 보이지 않는다
   */
  const pending = $derived(!ready && !blocked && !checkFailed && !!quality && ((busy && !asking) || !fresh));
  /**
   * 그 막힘이 LOADER_DELAY_MS를 넘겼는가. 이유 글은 그 뒤에만 보인다: 300ms 안에는 모양을 바꾸지 않는다(patterns.md §2.2, DC-29).
   * 이름을 칠 때마다 검사가 다시 돌아 바로 보이면 바닥 줄 글이 글자마다 깜빡였다
   */
  let checking = $state(false);
  $effect(() => {
    if (!pending) {
      checking = false;
      return;
    }
    const timer = setTimeout(() => (checking = true), LOADER_DELAY_MS);
    return () => clearTimeout(timer);
  });
  const reasonId = $derived(
    blocked ? BLOCK_REASON_ID[blocked] : checkFailed ? CHECK_ERROR_ID : pending && checking ? FOOTER_REASON_ID : undefined,
  );
  /**
   * f5 묻기가 켜져 있으면 폴더에 묶인 막힘(목록에 있음·빈 번호 이름 없음)은 [받기]를 막지 않는다: 폴더 창에서 다른 폴더를 골라
   * 이번 한 건만 받는 길이다(DC-F5.1 "재검사·D7보다 먼저", F5-M2 리뷰 D1). 소유권·빈 이름·검사 전·바쁨은 지금처럼 막는다
   */
  const askable = $derived(
    !!settings.dto?.askDownloadFolder && !!quality && !busy && fresh && blocked != null && askBypassesBlock(blocked),
  );
  /** 같은 이름의 파일을 지우고 받는다: 확인(D7)을 거친다. 저장될 이름은 검사가 정리한 이름이다 */
  const overwriting = $derived(fresh && wantsOverwrite(check, choices));
  const shownError: AppError | null = $derived<AppError | null>(enqueueError ?? checkError);
  const errCopy = $derived(
    shownError
      ? errorCopy(shownError, {
          place: 'resolve',
          cookiesEnabled: settings.cookiesEnabled,
          naverCookiesSaved: settings.naverCookiesSaved,
          cookiesAtFailure: errorSent,
          // notOwnContent 제목은 막힌 카드 Notice와 같은 규칙으로 맡은 채널 수를 본다(content.md §15.2)
          delegatedCount: auth.status?.delegatedChannels.length ?? 0,
        })
      : null,
  );
  /** 바닥 줄 이유 글(DC-34): 막힌 동안만. 막힌 바닥 줄 단추([받기])의 aria-describedby는 이 글 하나다 */
  const footerReason = $derived(
    reasonId == null || ready
      ? null
      : pending && checking
        ? t('card.download.checking')
        : footerReasonText(blocked, { ownership: ownershipTitle, checkError: reasonId === CHECK_ERROR_ID ? (errCopy?.title ?? null) : null }),
  );
  // 카드 안 Notice는 닫기 수단이 없다(35-R2, DC-35): [닫기](close)는 카드 바닥 줄이 맡아 그리지 않고 나머지는 모두 그린다(35-R1).
  // [다시 불러오기](recheck)의 실패 글은 단추 바로 뒤 결과 자리다(DF-15). 막힌 카드면 OwnershipNotice가 같은 결과 자리를 갖는다
  // 카드 오류 알림 [문제 보고용 정보 복사]의 라벨 상태. 보이는 오류가 바뀌면 곧바로 되돌린다(새 알림의 단추가 '복사했어요'로 나오지 않게)
  const reportCopied = new CopiedLabel();
  onDestroy(() => reportCopied.dispose());
  $effect(() => {
    void shownError;
    untrack(() => reportCopied.reset());
  });
  const errActions = $derived(
    (errCopy?.actions ?? [])
      .filter((a) => a !== 'close')
      .map((a) => ({
        id: a,
        label: actionLabel(a),
        // [문제 보고용 정보 복사]의 성공은 이 단추의 라벨 전환이다(T16.2, ADR-0056 R16-4): 카드가 열린 동안 ResolveError는 그려지지 않는다
        ...(a === 'copyReport' ? { copied: reportCopied.on } : {}),
        ...(a === 'recheck'
          ? {
              loading: resolver.rechecking,
              status: ownershipBlocks(ownership) ? null : recheckStatus(resolver.recheckFailure),
            }
          : {}),
        onclick: () => onErrorAction(a),
      })),
  );
  /** 편집 화면 길이 줄의 예상 크기: 고른 화질로(열린 동안 화질은 고정이다) */
  const sizeOf = (secs: number) => (quality ? qualitySize(quality, secs, sizeBaseOf(platform.os)) : null);

  /** [구간 적용하기] 통과: 확정값을 바꾸고 화면을 닫는다. 알림은 레이어가 떨어진 뒤 한다(LiveAnnouncer가 inert 아래에 있어서다, §6.1). 바뀐 것이 없으면 알리지 않는다 */
  async function applyRange(next: TimeRangeDto | null) {
    const changed = JSON.stringify(next) !== JSON.stringify(applied);
    applied = next;
    editorOpen = false;
    if (!changed) return;
    await tick();
    announcer.say(next ? t('range.applied.body') : t('range.appliedWhole.body'));
  }

  /** 카드의 [구간 지우기]는 확정값을 곧바로 지운다(초안이 아니다, RE5) */
  function clearRange() {
    applied = null;
    announcer.say(t('range.cleared.body'));
  }

  /** 예약 진입점은 생방송 카드에 없다(DC-F7.1) */
  const schedulable = $derived(tone !== 'live');
  /** [다운로드 예약]·[예약]이 막혔는가: [받기]와 같은 조건이다(DC-34 "막힌 바닥 줄 단추 모두") */
  const downloadBlocked = $derived(!(ready || askable));

  /** [다운로드 예약]: 펼치고 시 칸으로 포커스(처음 값 = 지금 이후 첫 정시). 펼친 채 다시 누르면 접는다 */
  async function toggleSchedule() {
    if (scheduleOpen) {
      collapseSchedule();
      return;
    }
    if (downloadBlocked) return;
    const first = firstHourAfter(Date.now());
    scheduleHour = first.hour;
    scheduleMinute = first.minute;
    scheduleOpen = true;
    await tick();
    const hour = scheduleHourEl;
    if (!hour) return;
    hour.focus({ preventScroll: true });
    // 펼침이 바닥 줄 밑에 남지 않게 보이는 자리로(바닥 줄 고정이면 scroll-padding이 그 높이를 뺀다). 포인터로 연 펼침은 stickyBars의
    // 키보드 포커스 맞추기 대상 밖이라 붙은 주소 줄 아랫변이 위쪽 줄(카드 머리 ✕ 등)을 반쯤 가리지 않게 같은 쉼 자리 맞추기를 한다
    const panel = hour.closest<HTMLElement>('.schedule');
    panel?.scrollIntoView?.({ block: 'nearest' }); // jsdom에는 없다
    const main = hour.closest<HTMLElement>('.main');
    // keep = 포커스(시 칸): 키보드 포커스 뒤 stickyBars가 하는 맞추기와 같은 식이라 포인터로 열어도 같은 자리에서 멈춘다
    if (main) settleCut(main, hour);
    // 포커스가 화면 밖이거나 붙은 주소 줄·바닥 줄에 가리면 포커스가 이긴다(2.4.11, scroll-padding이 두 줄 높이를 뺀다)
    const r = hour.getBoundingClientRect();
    const barBottom = main?.querySelector('.urlbar')?.getBoundingClientRect().bottom ?? 0;
    const footTop = main?.querySelector('.card-footer')?.getBoundingClientRect().top ?? window.innerHeight;
    if (r.top < Math.max(0, barBottom) || r.bottom > Math.min(window.innerHeight, footTop)) hour.scrollIntoView?.({ block: 'nearest' });
  }

  /** 접기·Esc: 펼침을 닫고 포커스를 [다운로드 예약]으로 돌린다 */
  function collapseSchedule() {
    scheduleOpen = false;
    void tick().then(() => scheduleBtn?.focus({ preventScroll: true }));
  }

  // 펼친 동안 Esc는 접기다(카드 닫기보다 안쪽 층). 대화상자·편집 화면이 열려 있으면 그쪽이 먼저 받는다
  $effect(() => {
    if (!scheduleOpen) return;
    return ui.onEscape(() => {
      if (confirmOverwrite || editorOpen) return false;
      collapseSchedule();
      return true;
    });
  });

  /** [예약]: 고른 시각의 다음 발생으로 등록한다. f5 묻기가 켜져 있으면 [받기]와 같은 묻기 흐름(멈춤 규칙 포함)을 거친다(DC-F7.13) */
  function confirmSchedule(byKey = false) {
    download(byKey, { hour: scheduleHour, minute: scheduleMinute });
  }

  /** 소유권으로 막힌 카드: 생방송 안내("녹화하기를 누르면 …녹화해요")가 막힘 안내와 반대 말을 하지 않게 그리지 않는다 */
  const ownershipBlocked = $derived(ownershipBlocks(ownership));
  /** 생방송 안내 Notice(UI 개편 DC-26 ③): 카드 경고 묶음(.warnings)의 맨 앞 자식이다 */
  const liveNote = $derived(tone === 'live' && !ownershipBlocked);
  /** 주 단추 라벨: 생방송은 처음부터 끝까지 '녹화'(UI 개편 DC-26 ②, C-26-5). 접근 이름 = 보이는 라벨(2.5.3, T26.6) */
  const submitLabel = $derived(t(tone === 'live' ? 'card.live.start' : 'card.download'));

  /** 카드 안 경고가 하나라도 있는가(없으면 간격도 두지 않는다) */
  const hasWarnings = $derived.by(() => {
    const n = fresh && check ? notices(check, choices) : null;
    const conflict = !!n && (n.duplicate || n.exists || n.partialSame != null || n.partialOther || n.partialRecording);
    return liveNote || conflict || !!shownError;
  });
  // 고른 값을 이 카드 gen에 적는다: 설정으로 가며 카드가 언마운트되어도 돌아오면 그대로다(DC-06, MV1 ux-1)
  $effect(() => {
    const draft = {
      applied: applied ? { ...applied } : null,
      qualityIndex,
      folder,
      fileName,
      choices: { ...choices },
      askPicked,
      askHeld,
      deniedOwnership,
    };
    untrack(() => resolver.saveDraft(gen, draft));
  });

  // 가장 최근에 요청한 열쇠. 늦게 온 결과는 이것과 다르면 버린다.
  let latestKey = '';

  $effect(() => {
    const k = key;
    const name = fileName;
    const f = folder;
    const q = quality;
    const r = range;
    void recheck;
    latestKey = k;
    // 소유권으로 막힌 카드는 충돌 검사를 하지 않는다(DC-39: 받을 수 없는 이름의 충돌 안내는 뜻이 없다)
    if (!q || !name.trim() || ownershipBlocks(ownership)) {
      check = null;
      checkedKey = null;
      return;
    }
    const handle = setTimeout(async () => {
      // 요청을 보낸 때의 값(도는 동안 설정을 바꿔도 이 요청과 상관없다, 구현 중 변경 130 리뷰 반영)
      const sent = settings.cookiesEnabled;
      try {
        const c = await api.checkOutput({
          folder: f,
          fileName: name,
          content: view.content,
          qualityId: q.id,
          expectedKind: view.playbackKind,
          ...(r ? { range: r, durationSecs: view.meta.durationSecs } : {}),
        });
        if (latestKey !== k) return;
        check = c;
        checkedKey = k;
        checkError = null;
      } catch (e) {
        if (latestKey !== k) return;
        check = null;
        checkedKey = null;
        checkError = e as AppError;
        errorSent = sent;
      }
    }, CHECK_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  });

  onMount(() => {
    // 설정에서 돌아와 다시 붙은 같은 카드: 새로 불러온 것이 아니라 포커스·스크롤은 홈 진입 규칙(App, DC-06 주소 칸·스크롤 복원)에 맡기고 다시 알리지 않는다
    if (restored) return;
    // 불러오기가 끝나면 카드 제목으로 포커스(patterns.md §9 F-6). 스크롤은 아래 정렬이 정한다
    titleEl?.focus({ preventScroll: true });
    // 고정 줄 예산(stickyBars)이 새 바닥 줄을 잰 다음 그리기 뒤에 맞춘다(그 사이 고정이 풀릴 수 있다)
    requestAnimationFrame(() => requestAnimationFrame(alignCardTop));
    announcer.say(t('a11y.resolved', { title: view.meta.title }));
  });

  /**
   * 카드를 열면(DC-34) 주소 줄이 위에 붙어 있으면 카드 위변을 주소 줄 바로 밑(카드 자리 위 여백만큼)에 맞추고, 고정이 풀려 있으면 스크롤 0으로 둔다
   * (풀린 상태에서는 주소 줄이 흐름 안에 있어 맨 위에서 둘 다 보인다)
   */
  function alignCardTop() {
    const card = titleEl?.closest<HTMLElement>('.card');
    const main = card?.closest<HTMLElement>('.main');
    if (!card || !main) return;
    // 그 사이 사용자가 포커스를 옮겼으면(입력칸 등) 그 자리를 보이게 둔 스크롤을 빼앗지 않는다
    if (document.activeElement !== titleEl) return;
    const bar = main.querySelector<HTMLElement>('.urlbar');
    if (!bar || getComputedStyle(bar).position !== 'sticky') {
      main.scrollTop = 0;
      return;
    }
    // 카드 자리의 위 여백(섹션 간격)은 남긴다: 맨 위에서 열면 그대로(스크롤 0, T39.4), 아래에 열리면 그만큼만 올린다(T34.3 ≤ 24px)
    const keep = parseFloat(getComputedStyle(card.parentElement ?? card).marginTop) || 0;
    const gap = card.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    if (gap > keep) main.scrollTop += gap - keep;
  }

  async function changeFolder() {
    let picked: string | null;
    try {
      picked = await api.pickFolder(folderPath || undefined);
    } catch (e) {
      checkError = e as AppError;
      errorSent = settings.cookiesEnabled;
      return;
    }
    if (!picked) return;
    folder = picked;
    // [변경…]은 기본도 바꾼다(DC-F5.2): 묻기로 든 폴더가 아니다
    askHeld = null;
    // 앞 폴더로 받기를 누르다 난 오류(diskFull 등)는 새 폴더와 상관없다: 새 폴더의 검사 결과가 대신한다
    enqueueError = null;
    // 카드에서 바꾼 폴더는 다음에도 기본값이 된다(patterns.md §6.5, "마지막 화질"과 같은 기억 방식)
    void settings.patch({ downloadFolder: picked }, 'outside');
  }

  /**
   * [받기]·Mod+Enter: 받을 때마다 묻기(f5)가 켜져 있으면 폴더 창을 먼저 열고, 아니면(또는 고른 폴더가 카드 폴더면)
   * 덮어쓰기면 확인을 먼저 묻고 아니면 곧바로 등록한다
   */
  /** `byKey`: 키보드로 눌렀다(Mod+Enter, 단추에서 Enter·Space). 묻기 뒤 돌아온 포커스의 링을 보일지 정한다 */
  function download(byKey = false, at: { hour: number; minute: number } | null = null) {
    if (!quality || asking) return;
    submitAt = at;
    // 구간은 적용할 때 검증됐다(`applied`). 편집 화면이 열려 있는 동안은 Mod+Enter가 그쪽 [구간 적용하기]다
    if (!check || !(ready || askable)) return;
    if (settings.dto?.askDownloadFolder) void askThenDownload(byKey);
    else proceed();
  }

  /** D7을 [그대로 두기]·Esc로 닫았다: 층이 다 내려간 뒤(`afterOverwrite`) 포커스와 충돌 안내를 맞춘다 */
  let keptOverwrite = false;

  function closeOverwrite() {
    keptOverwrite = true;
    confirmOverwrite = false;
  }

  /**
   * D7을 [그대로 두기]·Esc로 닫으면 덮어쓰기를 고른 충돌 안내(.warnings)를 고정 주소 줄·바닥 줄 사이 띠에 맞추고 포커스는 [다운로드](예약 흐름이면
   * [예약], focusDownload와 같은 대상)다(app.md 구현 중 변경 908·911). 같은 영상을 다시 불러오면 이 안내는 카드를 연 뒤 이름 검사 결과로 생겨
   * 고정 바닥 줄 밑에 반쯤 걸린 채 남는다(쓰는 도중 화면을 끌어가지 않는 규칙대로 그때는 맞추지 않는다).
   * 대화상자가 층을 내린 뒤(퇴장 전환 → 연 요소로 포커스 복귀) 한다: 그 전에 맞추면 복귀의 포커스 스크롤이 덮었다. 연 요소는 [다운로드]라는
   * 보장이 없다(UIA Invoke·스크립트 누름은 포커스를 옮기지 않아 카드 제목이 연 요소였다, VM 실기 vm-2 재발). 둘이 한 화면에 안 들어가면 포커스가 이긴다.
   * 연 요소가 카드 안의 탭으로 닿는 컨트롤(Mod+Enter를 누른 파일 이름 칸 등)이면 층이 돌려준 포커스를 그대로 둔다(DC-73 '닫으면 연 요소로',
   * 검증 v5 decision-1, 구현 중 변경 957). [다운로드]로 보내는 것은 연 요소가 그 단추 자신이거나 카드 제목(tabindex -1)·body·사라진 요소일 때다
   */
  function afterOverwrite() {
    if (!keptOverwrite) return;
    keptOverwrite = false;
    const el = submitAt != null && scheduleOpen ? scheduleConfirmEl : downloadEl;
    if (!el?.isConnected) return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const keep =
      active != null &&
      active !== el &&
      active.isConnected &&
      active.tabIndex >= 0 &&
      !active.matches(':disabled') &&
      !!el.closest('.video-card')?.contains(active);
    const focused = keep ? active : el;
    if (!keep) el.focus({ preventScroll: true });
    const target = warningsEl;
    if (target?.isConnected) {
      revealInBand(target);
      // 맞춘 자리에서 붙은 주소 줄 아랫변이 위쪽 줄을 반쯤 가리지 않게(focusDownload와 같다)
      const main = target.closest<HTMLElement>('.main');
      if (main) settleCut(main, target);
    }
    if (outOfViewWithRing(focused)) focused.scrollIntoView?.({ block: 'nearest' }); // jsdom에는 없다
  }

  /** 지금 카드 폴더로 이어 간다: D7은 같은 폴더이고 덮어쓰기일 때만(DC-F5.1) */
  function proceed() {
    keptOverwrite = false;
    if (overwriting) confirmOverwrite = true;
    else void enqueueNow();
  }

  /**
   * 묻기 창 취소·멈춤·실패 뒤 포커스는 [받기](DC-F5.6). 포커스 스크롤은 쓰지 않는다: 바닥 줄이 sticky라 Chromium이 [받기]의
   * 흐름 자리로 문서를 끌어내려 카드 머리가 고정 주소 줄 밑으로 들어간다(키보드로 멈춘 장면, F5-M2 리뷰 D2). [받기]는 화면 밖일 때만 맞춘다.
   * `reveal`(멈춤·재검사 실패·창 열기 실패)이면 새로 생긴 안내를 화면에 맞춘다: [받기]가 이유와 함께 막혀 있으면 그 이유
   * (sticky/reason-hidden, decisions.md 개정 17과 같은 방향), 아니면 안내 묶음(.warnings: 새 폴더의 충돌 안내)
   */
  async function focusDownload(byKey: boolean, reveal = false) {
    await tick();
    // 예약 흐름이면 누른 [예약]으로 돌아온다(펼침이 그대로 열려 있다)
    const el = submitAt != null && scheduleOpen ? scheduleConfirmEl : downloadEl;
    if (!el) return;
    // 키보드로 시작한 묻기면 링을 보인다: Chromium은 수정 키(Mod+Enter) 누름을 키보드 조작으로 치지 않아 코드로 옮긴 포커스에
    // :focus-visible을 켜지 않는다(F5-M2 리뷰 D2 캡처). focusVisible을 모르는 엔진은 이 값을 무시하고 지금 규칙대로다
    el.focus({ preventScroll: true, focusVisible: byKey });
    // 링 자리(scroll-margin)까지 보는다: 창 끝에 딱 붙은 [받기]의 링이 잘린 채 남았다(UI 개편 MG2)
    if (outOfViewWithRing(el)) el.scrollIntoView?.({ block: 'nearest' }); // jsdom에는 없다
    if (!reveal) return;
    const target = (!ready && reasonId ? document.getElementById(reasonId) : null) ?? warningsEl;
    // 창 높이의 절반을 넘으면(고정 주소 줄·바닥 줄 사이에 다 들어가지 않는다: 아주 크게 + 낮은 창) 머리(제목)부터 보이게 맞춘다
    if (!target) return;
    target.scrollIntoView?.({ block: target.getBoundingClientRect().height > window.innerHeight / 2 ? 'start' : 'nearest' });
    // 맞춘 자리에서 붙은 주소 줄 아랫변이 위쪽 줄(구간 줄 [구간 편집…] 등)을 반쯤 가리지 않게 키보드 포커스 스크롤과 같은 쉼 자리 맞추기를 한다.
    // 포커스([받기])가 바닥 줄 안이라 stickyBars의 focusin 맞추기 대상 밖이다(UI 개편 MG1, 세 레인 합치기 뒤 x-card-ask-stopped)
    const main = el.closest<HTMLElement>('.main');
    if (main) settleCut(main, target);
    // 둘이 한 화면에 안 들어가면(좁은 레이아웃은 바닥 줄이 sticky가 아니다) 포커스가 이긴다: 포커스를 화면 밖에 두지 않는다(2.4.11, reveal.ts와 같은 순서)
    if (outOfViewWithRing(el)) el.scrollIntoView?.({ block: 'nearest' });
  }

  /** f5 묻기(DC-F5.1·F5.2·F5.5·F5.6). 묻기 함수(`askFolderBeforeDownload`)의 결과대로 이어 가거나·등록하거나·멈춘다 */
  async function askThenDownload(byKey: boolean) {
    const before = check;
    const q = quality;
    if (!before || !q) return;
    const r = range;
    const name = fileName;
    const ch = choices;
    asking = true;
    busy = true;
    let out: AskOutcome;
    try {
      out = await askFolderBeforeDownload({
        start: askStartFolder(askPicked, settings.dto?.lastAskFolder ?? null, folderPath),
        cardFolder: folderPath,
        before,
        choices: ch,
        pick: (initial) => api.pickFolder(initial, t('pickFolder.askTitle')),
        recheck: (f) =>
          api.checkOutput({ folder: f, fileName: name, content: view.content, qualityId: q.id, expectedKind: view.playbackKind, ...(r ? { range: r, durationSecs: view.meta.durationSecs } : {}) }),
      });
    } catch (e) {
      // 폴더 창을 열지 못함: 카드 [변경…]과 같은 오류 경로(사양 보충 S-7), 등록 0
      asking = false;
      busy = false;
      checkError = e as AppError;
      errorSent = settings.cookiesEnabled;
      await focusDownload(byKey, true);
      return;
    }
    asking = false;
    busy = false;
    if (out.kind === 'cancelled') {
      await focusDownload(byKey);
      return;
    }
    askPicked = out.folder;
    // 다음 묻기 창의 시작 폴더 (나). 기본 저장 폴더(`downloadFolder`)는 바꾸지 않는다(DC-F5.2)
    void settings.patch({ lastAskFolder: out.folder }, 'outside');
    if (out.kind === 'same') {
      // 막힌 채 물었는데 같은 폴더를 골랐다: 막힘은 그대로이니 등록 0, 포커스만 [받기]로(F5-M2 리뷰 D1)
      if (!ready) await focusDownload(byKey);
      else proceed();
      return;
    }
    // 이 카드는 이제 고른 폴더를 든다(등록이 실패해도 그 폴더의 오류다)
    folder = out.folder;
    askHeld = out.folder;
    enqueueError = null;
    choices = { ...DEFAULT_CHOICES };
    if (out.kind === 'go') {
      check = out.check;
      checkedKey = checkKey(out.folder, name, q.id, r);
      await submit(out.folder, out.check, choices);
      return;
    }
    if (out.kind === 'stop') {
      // 등록 0: 새 폴더의 안내를 보이고 선택은 기본값(아무것도 지우지 않는 쪽)이다
      check = out.check;
      checkedKey = checkKey(out.folder, name, q.id, r);
      checkError = null;
    } else {
      // 재검사 실패: 지금의 재검사 오류 표시, 등록 0
      check = null;
      checkedKey = null;
      checkError = out.error as AppError;
      errorSent = settings.cookiesEnabled;
    }
    await focusDownload(byKey, true);
  }

  async function enqueueNow() {
    if (!ready || !check || !quality) return;
    await submit(folder, check, choices);
  }

  async function submit(f: string | null, c: OutputCheck, ch: CardChoices) {
    if (!quality) return;
    busy = true;
    enqueueError = null;
    const sent = settings.cookiesEnabled;
    try {
      const pick = submitAt;
      const at = pick ? nextOccurrence(pick.hour, pick.minute, Date.now()) : null;
      await api.enqueue({ ...buildEnqueueRequest(view, quality, f, c, ch, range), ...(at != null ? { scheduledAt: at } : {}) });
      announcer.say(t('card.added'));
      void settings.refresh(); // 최근 VOD·마지막 화질이 바뀌었다
      onadded();
    } catch (e) {
      enqueueError = e as AppError;
      errorSent = sent;
      // 그 사이 목록이나 파일이 바뀌었을 수 있다. 같은 입력으로 다시 검사한다.
      checkedKey = null;
      recheck += 1;
    } finally {
      busy = false;
      confirmOverwrite = false;
    }
  }

  function onErrorAction(a: ActionId) {
    const err = shownError;
    if (!err) return;
    if (a === 'close') onclose();
    else if (a === 'recheck') void resolver.recheck();
    else if (a === 'showInList' && err.payload?.type === 'duplicateOutput') onshowjob(err.payload.jobId);
    // [저장 폴더 변경…](diskFull·fileTooLarge): 카드의 [변경…]과 같은 폴더 고르기 창을 연다(35-R1, 바뀐 폴더로 검사가 다시 돈다)
    else if (a === 'changeFolder') void changeFolder();
    else if (a === 'copyReport') void copyReport(err, settings.info).then((ok) => ok && reportCopied.flash());
    else if (a === 'retry') {
      if (enqueueError) {
        enqueueError = null;
        // 실패한 등록이 예약이었으면 같은 시·분으로 다시 한다(다음 발생 시각은 다시 등록하는 순간에 정한다)
        download(false, submitAt);
      } else {
        checkError = null;
        recheck += 1;
      }
    } else onaction(a, err);
  }

  function onwindowkeydown(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    // 확인 대화상자가 열려 있으면 그 대화상자의 Enter가 맡는다. 구간 편집 화면이 열려 있으면 그 화면이 받는다:
    // 화면 뿌리가 늘 preventDefault하므로 주 근거는 defaultPrevented이고, 깃발은 포커스가 body에 떨어진 경우의 둘째 거름이다(RE15)
    // 길게 눌러 반복되는 키(repeat)는 받지 않는다: 적용 직후 레이어가 떨어진 뒤 이어지는 반복이 [받기]가 되지 않게(RE16)
    if (e.key === 'Enter' && modKey(e) && !e.repeat && !e.defaultPrevented && !ui.rangeEditorOpen && !confirmOverwrite) {
      e.preventDefault();
      download(true);
    }
  }
</script>

<svelte:window onkeydown={onwindowkeydown} />

<Surface variant="card" class="card video-card" aria-labelledby="card-title">
  {#snippet header()}
    <h2>{t('card.title')}</h2>
    <IconButton icon="x" size="sm" label={t('common.close')} onclick={onclose} />
  {/snippet}

  <div class="badges">
    <Badge kind={tone} />
    {#if view.meta.adult}
      <Badge kind="adult" />
    {/if}
  </div>
  <h3 id="card-title" class="video-title clamp-2" tabindex="-1" data-focus-container bind:this={titleEl}>{view.meta.title}</h3>
  <p class="meta">
    <!-- 조각 안 낱말(숫자 묶음)은 감기지 않고 낱말 사이에서만 줄을 바꾼다: 아주 크게 320에서 날짜 조각이 카드 폭을 넘어도 숫자가
         쪼개지거나(M3 넘김 "카드 메타", 하네스 one-line) 가로로 넘치지 않는다 -->
    {#each metaParts(view) as part, i (i)}
      {#if i > 0}<span aria-hidden="true">·</span>{/if}<span class="part">{#each part.split(' ') as word, j (j)}{#if j > 0}{' '}{/if}<span class="num">{word}</span>{/each}</span>
    {/each}
  </p>

  {#if ownership === 'notOwn' || ownership === 'unknown' || ownership === 'adminOverride'}
    <!-- 소유권 알림은 메타 줄 바로 아래·입력칸 위(DC-39) -->
    <div class="ownership">
      <OwnershipNotice
        {ownership}
        channelName={view.meta.channelName}
        channelId={view.meta.channelId}
        live={view.meta.kind === 'live'}
        channelKnown={!!view.meta.channelId}
        bind:title={ownershipTitle}
        onsame={deniedOwnership ? allowed : undefined}
      />
    </div>
  {/if}

  {#if rangeShown}
    <!-- 빠른 다시보기·일반 VOD: 구간 줄 하나. 구간은 창 전체 편집 화면에서 고른다. 소유권으로 막혔으면 꺼진 채 보인다(DC-39) -->
    <RangeSummary
      applied={quality?.audioOnly ? null : applied}
      durationSecs={view.meta.durationSecs}
      busy={busy || ownershipBlocked || !!quality?.audioOnly}
      onedit={() => (editorOpen = true)}
      onclear={clearRange}
      bind:editEl={editBtn}
    />
  {/if}
  {#if watchable && tone !== 'rewind'}
    <WatchPanel {view} ondenied={denied} covered={editorOpen} />
  {/if}

  <!-- 막힌 카드(DC-39): 받기 전용 입력은 숨기지 않고 네이티브 disabled(값 유지, 풀리면 그대로 켜짐). 묶음 설명 = 소유권 알림 본문.
       받기 요청 중에도 입력을 막는다(DF-X11) -->
  <div class="fields" role={ownershipBlocked ? 'group' : undefined} aria-describedby={ownershipBlocked ? BLOCK_REASON_ID.ownership : undefined}>
    <QualityPicker qualities={view.qualities} durationSecs={sizeSecs} disabled={busy || ownershipBlocked} bind:selected={qualityIndex} />
    <FolderField path={folderPath} onchange={changeFolder} disabled={busy || ownershipBlocked} help={askOnce ? t('card.askFolder.once') : undefined} />
    <FilenameField
      bind:value={fileName}
      suggested={view.suggestedFileName}
      savedName={fresh && check && check.nameChanges.length > 0 ? pathFileName(check.path, platform.os) : null}
      changes={fresh && check ? check.nameChanges : []}
      disabled={busy || ownershipBlocked}
      {ext}
    />
  </div>

  {#if hasWarnings}
    <div class="warnings" bind:this={warningsEl}>
      {#if liveNote}
        <!-- 생방송은 길이를 모르고 [녹화하기]를 누르면 방송이 끝나거나 [녹화 마치기]를 누를 때까지 녹화한다(ADR-0025). 카드 경고 묶음의
             맨 앞(UI 개편 DC-26 ③, DF-11): 파일 이름 칸과의 간격·다음 안내와의 간격이 같은 묶음 규칙이다(R26-3, T26.9) -->
        <Notice variant="inline" tone="info" class="live-note">{t('card.live.body')}</Notice>
      {/if}
      {#if check && fresh}
        <ConflictNotice {check} bind:choices onshowinlist={() => check?.duplicateJobId != null && onshowjob(check.duplicateJobId)} />
      {/if}
      {#if errCopy}
        <Notice id={checkError && !enqueueError ? CHECK_ERROR_ID : undefined} variant="inline" tone={errorTone(shownError?.code ?? 'internal')} title={errCopy.title} actions={errActions} help={noticeHelp(errCopy.helpId)} details={errCopy.detail ? errorDetails : undefined}>
          {#if errCopy.body}<p class="line">{errCopy.body}</p>{/if}
        </Notice>
      {/if}
    </div>
  {/if}

  {#if scheduleOpen && schedulable}
    <div class="schedule-slot">
      <SchedulePanel
        id={SCHEDULE_PANEL_ID}
        bind:hour={scheduleHour}
        bind:minute={scheduleMinute}
        busy={busy}
        blocked={downloadBlocked}
        blockedBy={footerReason ? FOOTER_REASON_ID : undefined}
        onconfirm={confirmSchedule}
        oncollapse={collapseSchedule}
        bind:hourEl={scheduleHourEl}
        bind:confirmEl={scheduleConfirmEl}
      />
    </div>
  {/if}

  {#snippet footer()}
    {#if schedulable}
      <!-- 바닥 줄 시작 쪽 묶음(app.md 구현 중 변경 401 ⑩): 이유 줄 앞에 두어 [취소][다운로드]가 이유 바로 뒤에 붙는다. 바닥 줄이 접히는 좁은 레이아웃에서
           예약 단추가 둘 사이에 끼면 [받기]가 셋째 줄로 밀려 이유에서 멀어졌다(T13.5). 묶음의 끝 여백이 auto라 이유가 있든 없든 자리가 같다 -->
      <span class="footer-start">
        <!-- [다운로드 예약](C-f7-5): 펼침을 여는 단추(다른 창 아님, `…` 없음). 카드 줄 끝 단추라 secondary(DC-14 14.4).
             [받기]와 같은 막힘이고 같은 이유 요소를 가리킨다(DC-34). 펼친 동안은 접기 토글이라 막지 않는다 -->
        <Button
          aria-expanded={scheduleOpen}
          aria-controls={scheduleOpen ? SCHEDULE_PANEL_ID : undefined}
          aria-disabled={!scheduleOpen && downloadBlocked ? 'true' : undefined}
          aria-describedby={!scheduleOpen && footerReason ? FOOTER_REASON_ID : undefined}
          bind:el={scheduleBtn}
          onclick={() => void toggleSchedule()}>{t('card.schedule')}</Button
        >
      </span>
    {/if}
    {#if footerReason}<p id={FOOTER_REASON_ID} class="footer-reason">{footerReason}</p>{/if}
    <!-- 끝 쪽 묶음 [취소][다운로드](+힌트): 한 flex 항목이라 바닥 줄이 접혀도 둘 사이에서 갈리지 않고 함께 다음 줄 끝으로 간다
         (검증 v2 visual1-1, app.md 구현 중 변경 801). 막힌 힌트의 자리 남김(153 ①)은 묶음 안에서 그대로다 -->
    <span class="footer-actions">
      <!-- [취소](DC-36): ✕·Esc와 같은 일(카드 닫기, 고른 값 버림). 어떤 막힘에서도 꺼지지 않는다 -->
      <Button onclick={onclose}>{t('common.cancel')}</Button>
      <!-- primary에는 disabled가 없다(타입). 못 받는 동안은 aria-disabled이고 download()가 ready를 다시 본다.
           사유가 있으면(본인 영상 아님·빈 이름·목록에 있음·빈 번호 이름 없음) 그 문장을 aria-describedby로 잇는다(patterns.md §6.4) -->
      <!-- 단축키(DC-08 ①·③): 툴팁 "{이름}({키})"·aria-keyshortcuts는 단추에, 보이는 힌트는 단추 밖(막히면 숨김) -->
      <Button
        variant="primary"
        kbd={shortcutText(platform.os, 'submit')}
        title={shortcutTitle(platform.os, 'submit', submitLabel)}
        aria-keyshortcuts={ariaShortcut(platform.os, 'submit')}
        aria-disabled={ready || askable ? undefined : 'true'}
        aria-describedby={footerReason ? FOOTER_REASON_ID : undefined}
        loading={busy}
        bind:el={downloadEl}
        onclick={(e: MouseEvent) => download(e.detail === 0)}
      >
        {submitLabel}
      </Button>
    </span>
  {/snippet}
</Surface>

{#if editorOpen}
  <RangeEditor {view} {applied} {sizeOf} opener={editBtn} onapply={applyRange} onclose={() => (editorOpen = false)} ondenied={denied} onallowed={allowed} />
{/if}

<OverwriteDialog
  open={confirmOverwrite}
  name={savedFileName(check?.fileName ?? fileName, ext)}
  {busy}
  onconfirm={() => void enqueueNow()}
  onclose={closeOverwrite}
  onclosed={afterOverwrite}
/>

{#snippet errorDetails()}<ErrorDetails detail={errCopy?.detail ?? ''} />{/snippet}

<style>
  .badges {
    display: flex;
    gap: var(--space-4);
  }
  .video-title {
    margin: var(--space-8) 0 0;
    font-size: var(--text-title);
    line-height: var(--leading-title);
    font-weight: var(--weight-strong);
    /* 두 줄 제한은 app.css .clamp-2(글자 크기 크게·아주 크게에서는 풀린다, DC-86 86-4) */
    overflow-wrap: anywhere;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-8);
    margin: var(--space-4) 0 0;
    color: var(--fg-muted);
  }
  .meta .num {
    white-space: nowrap;
  }
  .fields {
    margin-top: var(--space-16);
  }
  .ownership {
    margin-top: var(--space-12);
  }
  /* 바닥 줄 시작 쪽 이유 한 줄(DC-34). 단추는 끝 쪽에 남고 긴 이유는 감긴다. 기준 폭은 글 폭이라 바닥 줄이 접히는
     좁은 레이아웃(layout.css flex-wrap)에서는 이유가 자기 줄을 갖고 [취소][다운로드] 묶음(.footer-actions)이 다음 줄 끝으로 간다 */
  .footer-reason {
    flex: 1 1 auto;
    min-width: 0;
    align-self: center;
    margin: 0;
    color: var(--fg-muted);
  }
  /* 안내 묶음: 파일 이름 칸과의 간격(위 여백)과 안내끼리의 간격이 같다(UI 개편 DC-26 ③ R26-3, T26.9: 맨 앞 생방송 안내가
     칸에서 12·다음 안내와 8로 떨어져 칸의 도움말처럼 읽혔다, DF-11) */
  .warnings {
    display: flex;
    flex-direction: column;
    gap: var(--space-12);
    margin-top: var(--space-12);
  }
  .line {
    margin: 0;
  }
  .footer-start {
    display: flex;
    margin-inline-end: auto;
  }
  /* 끝 쪽 묶음: 줄이 모자라면 묶음째 다음 줄 끝으로 간다(줄 나누기는 줄이기 전 max-content 폭으로 정해진다, 구현 중 변경 801).
     묶음 하나도 바닥 줄 폭보다 넓을 때(아주 크게 320)만 줄어들어 안에서 감긴다: 줄지 않으면 왼쪽으로 넘쳐 [취소] 링이 잘렸다 */
  .footer-actions {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    justify-content: flex-end;
    min-width: 0;
    gap: var(--gap-sibling);
    margin-inline-start: auto;
  }
  .schedule-slot {
    margin-top: var(--space-12);
  }
</style>
