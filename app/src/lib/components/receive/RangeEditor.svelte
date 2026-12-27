<script lang="ts">
  // 구간 편집 화면(range-editor.md, D67): 빠른 다시보기와 일반 VOD 카드가 소유하는 창 전체 레이어. 위는 영상(모니터), 아래는 타임라인 패널이다.
  // 상태는 셋이다(RE2). 카드의 확정 구간 `applied`는 이 화면이 읽기만 하고, 여기서 고치는 것은 초안 `draft`(칸 두 글자)뿐이다.
  // [구간 적용하기]는 `applyDraft`로 검증해 통과할 때만 `onapply`로 확정값을 카드에 돌려준다. [닫기]·Esc는 초안이 열 때와 같으면 바로 닫고,
  // 달라졌으면 초안 버리기 확인 대화상자를 띄운다(UI 개편 DC-48 ①~④, RE17 뒤집기). 대화상자가 열린 동안 편집 화면은 inert다(공용 modalLayer).
  // 레이어는 공용 `modalLayer`로 body 직속에 붙고 다른 층은 inert다(RE1). 붙는 동안 `ui.rangeEditorOpen`이 true라 창 수준 처리기가 거른다(RE15).
  // 세션은 [영상 보기]를 눌렀을 때 연다(RE7, watchSession). 영상과 구간의 결합(`coupled` = hls.js나 통짜 mp4로 붙고 메타데이터를 읽음, PS12/RE8)이 되면
  // 조작 줄·재생 위치·영상 탐색이 켜진다. 그 전에는 타임라인과 칸이 칸 편집기로만 동작한다(손잡이는 초안만 고친다).
  // 타임라인 패널(RE-4)은 EditorTimeline이 그린다: 보이는 범위 `tview`(확대·이동)와 따라가기 `following`은 이 화면이 갖고,
  // 컴포넌트는 휠·눈금·범위 막대 조작을 `onview`로 알린다. 조작 줄(RE-5)은 3칸 격자의 아이콘 단추 일곱이고, 보기·반복 규칙은 `<video>`의 play 이벤트 한 곳이 판단한다(§8.2).
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import * as api from '../../api';
  import type { AppError, ResolvedDto, TimeRangeDto } from '../../bindings';
  import { errorCopy, errorTone } from '../../copy/errors';
  import { t, tParts, type CopyKey, type CopyPart } from '../../copy/ko';
  import { formatClock, formatSpan } from '../../format/duration';
  import { EDITOR_ARIA_KEYS, EDITOR_KEYS, ariaShortcut, shortcutText, shortcutTitle } from '../../platform';
  import { outOfViewWithRing } from '../../reveal';
  import {
    consumeOwnSeek,
    mark as markFields,
    moveHandle,
    nudge as nudgeFields,
    playStep,
    reachesEnd,
    SEEK_STEP_SECS,
    seekKey,
    seekTargetOf,
    selection,
    timelineLength,
    type Fields,
    type Handle,
    type HandlePair,
    type PlayMode,
  } from '../../rangeEdit';
  import {
    KEY_ZOOM_FACTOR,
    MIN_VIEW_SECS,
    VIDEO_MIN_H,
    controlsMinW,
    follow,
    fullView,
    monitorSize,
    panelBudget,
    reserveErrorRow,
    retargetView,
    reveal,
    zoomAnchor,
    zoomAt,
    zoomKey,
    zoomed,
    type View,
    type ZoomKey,
  } from '../../rangeView';
  import {
    RANGE_FORMAT_EXAMPLE_SECS,
    applyDraft,
    draftOf,
    effectiveRange,
    kindLabel,
    kindTone,
    lengthLine,
    rangeError,
    type RangeError,
  } from '../../receive';
  import { platform } from '../../stores/platform.svelte';
  import { modKey, ui } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import FieldRow from '../ui/FieldRow.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Kbd from '../ui/Kbd.svelte';
  import { editable, focusables, isImeKey, trapTab } from '../ui/focus';
  import Notice from '../ui/Notice.svelte';
  import { noticeHelp } from '../../help';
  import { gateActions } from './gateActions';
  import ConfirmDialog from '../ui/ConfirmDialog.svelte';
  import { modalLayerDepth } from '../ui/modalLayer';
  import Sheet from '../ui/Sheet.svelte';
  import TextField from '../ui/TextField.svelte';
  import EditorTimeline from './EditorTimeline.svelte';
  import { WatchSession } from './watchSession.svelte';

  interface Props {
    view: ResolvedDto;
    /** 카드의 확정 구간. 열 때 초안의 출발점이다(RE4) */
    applied: TimeRangeDto | null;
    /** 고른 화질의 예상 크기(길이 줄). 화질을 고를 수 없는 화면이라 열린 동안 고정이다 */
    sizeOf: (secs: number) => string | null;
    /** 연 단추([구간 편집…]). 닫을 때 포커스를 돌려준다. 없어졌으면 입력줄로 */
    opener?: HTMLElement | null;
    /** 검증을 통과한 확정값(전체이면 null). 카드가 `applied`를 바꾸고 이 화면을 닫는다 */
    onapply: (applied: TimeRangeDto | null) => void;
    /** [닫기]·Esc: 초안을 버리고 닫는다 */
    onclose: () => void;
    /** 게이트 거부(notOwnContent·ownershipUnknown): 카드가 소유권 상태를 갱신한다(DC-39). 이 화면은 닫지 않는다 */
    ondenied?: (code: AppError['code']) => void;
    /** 게이트가 열기를 허락했다(영상이 붙었다): 앞서 거부로 막힌 카드를 푼다(M7 리뷰 D5, [다시 시도] 성공 뒤 카드와 어긋나지 않게) */
    onallowed?: () => void;
  }

  let { view, applied, sizeOf, opener = null, onapply, onclose, ondenied, onallowed }: Props = $props();

  const durationSecs = $derived(view.meta.durationSecs);

  // 초안은 열 때 확정값에서 만든다(이후 확정값이 바뀌어도 따라가지 않는다: 열린 동안 카드는 inert다)
  let draft: Fields = $state(untrack(() => draftOf(applied, view.meta.durationSecs)));
  /** 열 때의 초안(DC-48 ①의 비교 기준) */
  const opened: Fields = untrack(() => draftOf(applied, view.meta.durationSecs));
  /** 초안 버리기 확인이 열려 있는가(DC-48 ②) */
  let discardAsk = $state(false);
  let draftErr: RangeError | null = $state(null);

  const uid = $props.id();
  const titleId = `${uid}-title`;
  const subId = `${uid}-sub`;
  const panelTitleId = `${uid}-panel`;
  const errorId = `${uid}-error`;
  const helpId = `${uid}-help`;
  /** 안내 줄 안의 range.help 문장 id: 시각 칸이 이 문장만 설명으로 가리킨다 */
  const rangeHelpId = `${uid}-range-help`;
  /** 대체 경로에서 조작 줄이 꺼진 이유(DC-13 ⑤): 조작 줄 바로 다음 형제 */
  const uncoupledId = `${uid}-uncoupled`;
  const startFieldId = `${uid}-start`;
  const endFieldId = `${uid}-end`;
  /** 시작·끝 칸의 보이는 라벨(DC-47 ⑦): 칸의 접근 이름이 이 글자다 */
  const startLabelId = `${uid}-start-label`;
  const endLabelId = `${uid}-end-label`;
  /** 길이 모름 안내 문장(DC-50 ⑤): 시간 영역 group이 설명으로 가리킨다 */
  const noLengthId = `${uid}-no-length`;

  let rootEl: HTMLDivElement | null = $state(null);
  let probeEl: HTMLElement | null = $state(null);
  let videoboxEl: HTMLElement | null = $state(null);
  let h1El: HTMLHeadingElement | null = $state(null);
  let monitorEl: HTMLElement | null = $state(null);
  let controlsEl: HTMLDivElement | null = $state(null);
  let markStartEl: HTMLButtonElement | null = $state(null);
  let markEndEl: HTMLButtonElement | null = $state(null);
  let panelEl: HTMLElement | null = $state(null);
  let bodyEl: HTMLDivElement | null = $state(null);
  let rangeErrorEl: HTMLDivElement | null = $state(null);
  let uncoupledEl: HTMLParagraphElement | null = $state(null);
  let startEl: HTMLButtonElement | null = $state(null);
  let timelineEl: HTMLElement | null = $state(null);
  let tl: EditorTimeline | null = $state(null);
  let videoEl: HTMLVideoElement | null = $state(null);
  let startField: HTMLInputElement | null = $state(null);
  let endField: HTMLInputElement | null = $state(null);
  /** video의 메타데이터를 읽었는가(그 전의 currentTime은 믿지 않는다) */
  let metaReady = $state(false);
  /** 지금 위치(초). timeupdate·seeked에서 읽는다 */
  let position = $state(0);
  /** 영상이 알려 준 길이(meta가 없을 때만 막대 길이가 된다, PVU7) */
  let videoSecs: number | null = $state(null);
  /** 구간 반복 모드(§8.2). 사용자 탐색·일시정지·손잡이 조작에서 'off' */
  let playMode: PlayMode = $state('off');
  /** 구간 반복하기 토글(열 때마다 새로 시작한다). 보기 시작(play 이벤트)에서 모드를 건다 */
  let loop = $state(false);
  /** 지금 보는 중인가(play/pause/ended 이벤트로 따라간다). 보기 ↔ 일시정지 단추의 아이콘·이름을 정한다 */
  let playing = $state(false);
  /** 영상 소리가 꺼져 있는가(volumechange로 따라간다). 소리 끄기 토글의 aria-pressed다(DC-44 ①) */
  let muted = $state(false);
  /** 우리가 currentTime을 쓴 목표(다음 seeked가 byUs인지 가린다)와 우리가 부른 pause 깃발. 한 번 쓰고 버린다 */
  let pendingSeek: number | null = null;
  let pausedByUs = false;
  let reportedSecs: number | null | undefined;
  /** 칸에서 IME 조합 중인가(오류 포커스가 전체 선택을 하지 않는다) */
  let composingNow = false;

  function resetPlay() {
    playMode = 'off';
    playing = false;
    pendingSeek = null;
    pausedByUs = false;
    position = 0;
    muted = false;
  }

  /** 소리 끄기 토글(DC-44 ①): 영상 요소의 muted를 뒤집는다. 화면 상태는 volumechange가 따라간다 */
  function toggleMute() {
    const v = videoEl;
    if (!v || !coupled) return;
    v.muted = !v.muted;
    muted = v.muted;
  }

  function reportDuration(secs: number | null) {
    if (secs === reportedSecs) return;
    reportedSecs = secs;
    videoSecs = secs;
  }

  /** loadedmetadata: 이제부터 currentTime을 믿는다 */
  function onmeta() {
    metaReady = true;
    ondur();
  }

  /** durationchange: 길이만 알린다(MSE는 loadedmetadata 전에도 쏠 수 있어 metaReady는 세우지 않는다). 유한한 양수만 */
  function ondur() {
    const d = videoEl?.duration;
    reportDuration(d != null && Number.isFinite(d) && d > 0 ? d : null);
    if (videoEl && metaReady) position = videoEl.currentTime || 0;
  }

  /** 포커스가 [영상 보기] 단추나 body에 있는가(그 사이 다른 곳으로 옮겨 간 사용자를 끌어내지 않는다, PS6) */
  function focusIsFree(): boolean {
    const a = document.activeElement;
    return !a || a === document.body || a === startEl;
  }

  /** 이 세션 닫힘으로 타임라인이 사라지는가(meta 길이가 없어 영상 길이에만 기대는 영상) */
  function timelineLost(): boolean {
    return durationSecs == null;
  }

  /** [다시 시도]: 누른 단추가 사라지고 [영상 보기]가 그려지므로, 포커스가 거기 있었으면 새 단추로 옮긴다(F-4) */
  async function retry() {
    const had = document.activeElement?.closest('[data-retry-stage]') != null;
    void session.start();
    if (!had) return;
    await tick();
    if (focusIsFree()) startEl?.focus();
  }

  function focusTitle() {
    h1El?.focus();
  }

  const session = new WatchSession({
    // 편집 화면은 표지 자리(idle)부터다: 열기만으로는 watch_open을 부르지 않는다(RE7)
    initialOpen: true,
    target: () => ({ url: view.url, content: view.content }),
    video: () => videoEl,
    onready: () => {
      if (focusIsFree()) videoEl?.focus();
      startPlay();
    },
    // 실패 뒤 포커스: 열기 실패는 단추·body에 있을 때만, 재생 중 오류는 영상에 있었을 때만 제목(h1)으로(편집 화면에는 섹션 머리가 없다)
    onfailed: (videoFocused, cause) => {
      if (cause === 'video' ? videoFocused : focusIsFree()) focusTitle();
    },
    onclosed: () => {
      // 결합이 풀려 조작 줄이 disabled가 될 때 포커스가 그 줄에 있었으면 제목으로(포커스를 잃으면 키가 뿌리를 지나지 않는다)
      // 길이를 모르는 영상이면 타임라인도 안내 줄로 바뀐다: 그 안(손잡이)에 있던 포커스도 같다
      if (controlsEl?.contains(document.activeElement) || (timelineLost() && timelineEl?.contains(document.activeElement))) {
        queueMicrotask(focusTitle);
      }
      metaReady = false;
      resetPlay();
      reportDuration(null);
    },
  });

  // ---- 조작 줄 문구(§8.1): 보기 ↔ 일시정지는 한 단추에서 아이콘과 이름이 함께 바뀐다 ----
  const backLabel = $derived(t('rangeEditor.back.label', { n: SEEK_STEP_SECS }));
  const forwardLabel = $derived(t('rangeEditor.forward.label', { n: SEEK_STEP_SECS }));
  const playLabel = $derived(playing ? t('action.pause') : t('watch.start.label'));
  const playIcon = $derived(playing ? ('pause' as const) : ('play' as const));
  /** 툴팁 "{이름}({키})": 키가 있는 단추만(괄호는 앞말에 붙인다, content §6.5) */
  function shortcutHint(label: string, key: string): string {
    return t('shortcut.hint.label', { label, key });
  }

  /** 영상과 구간의 결합(PS12/RE8): hls.js로 붙었고 메타데이터를 읽었을 때만 */
  const coupled = $derived(session.controllable && metaReady);
  const gateCopy = $derived(session.gateError ? errorCopy(session.gateError, { place: 'resolve' }) : null);
  /**
   * 소유권 게이트 거부(DC-39): 영상 자리 알림(동작 포함)은 그대로 두고 [구간 적용하기]를 aria-disabled + 그 알림으로 막는다.
   * [닫기]·Esc는 막지 않는다. 카드에도 알려 닫은 뒤 카드가 막힌 상태로 보인다
   */
  const deniedCode = $derived(
    session.gateError?.code === 'notOwnContent' || session.gateError?.code === 'ownershipUnknown' ? session.gateError.code : null,
  );
  const GATE_NOTICE_ID = 'range-editor-gate';
  $effect(() => {
    if (session.phase === 'ready') untrack(() => onallowed?.());
  });
  $effect(() => {
    if (!deniedCode) return;
    ondenied?.(deniedCode);
    // 막힌 이유(게이트 알림)를 보이는 자리로: [구간 적용하기]가 이 알림을 설명으로 가리킨다(DC-39, 낮은 창에서 몸통 아래에 숨지 않게)
    void tick().then(() => document.getElementById(GATE_NOTICE_ID)?.scrollIntoView?.({ block: 'nearest' }));
  });

  // ---- 타임라인 길이·선택 ----
  const len = $derived(timelineLength(durationSecs, videoSecs));
  /**
   * 직전 유효 선택(DC-18 ④): 칸이 틀린 동안 틀린 칸의 손잡이는 이 값에 남는다(두 손잡이 교차 0).
   * 선택이 유효할 때마다 고쳐 둔다. 유효한 선택은 이 값을 쓰지 않으므로 고쳐도 sel은 같은 값이다(고리가 멈춘다)
   */
  let lastValid: HandlePair | null = $state(null);
  const sel = $derived(len ? selection(draft, len.secs, lastValid) : null);
  $effect.pre(() => {
    const s = sel;
    if (!s?.band) return;
    untrack(() => {
      if (lastValid?.start !== s.start || lastValid?.end !== s.end) lastValid = { start: s.start, end: s.end };
    });
  });
  const barShown = $derived(!!len && !!sel);

  // ---- 보이는 범위·따라가기(RE-4, §7.2·§7.7) ----
  /** 보이는 범위(초 단위라 창 크기가 바뀌어도 유지된다). 길이가 바뀌면 `retargetView`가 맞춘다(§5.5) */
  let tview: View = $state(untrack(() => fullView(len?.secs ?? 0)));
  let lastLen: number | null = untrack(() => len?.secs ?? null);
  $effect.pre(() => {
    const L = len?.secs ?? null;
    untrack(() => {
      if (L === lastLen) return;
      tview = retargetView(tview, lastLen, L, MIN_VIEW_SECS);
      lastLen = L;
    });
  });
  /** 따라가기: 확대돼 있고 보는 중이면 지금 위치선이 보이는 범위를 벗어날 때 쪽을 넘긴다 */
  let following = $state(true);
  /** 손잡이를 끄는 중(RE13: 확대 키·범위 조작을 무시한다) */
  let dragging = $state(false);
  /** 끌기 시작 때의 초안(Esc 취소로 되돌릴 글자 그대로의 값) */
  let dragSnap: Fields | null = null;
  /** 네이티브 m3u8 대체 경로: 영상 탐색 없이 타임라인과 칸만 쓴다 */
  const uncoupledNote = $derived(session.phase === 'ready' && !session.controllable);
  /**
   * 안내 블록 문장들(§11, UI 개편 M15 DC-47): 휠·확대 방법 + 앞뒤 도움말 + 확대 키, 문장마다 자기 줄이고 키 이름은 키마다 kbd 칩 하나다.
   * 대체 경로는 휠 문장 없이 나머지만이다: 대체 경로 안내(`rangeEditor.uncoupled.body`)는 조작 줄이 꺼진 이유라 조작 줄 바로 아래로
   * 옮겼다(DC-13 ⑤, DF-28). 길이를 모를 때도 같은 문장을 둔다(DC-50 ④: 길이를 알게 되어도 안내 블록 높이가 같다 — '같은 문장 유지')
   */
  const helpLines = $derived.by((): { key: string; parts: CopyPart[]; id?: string }[] => {
    // C-47-3 여유 값(개정 15): 미리보기 hls.js의 targetduration. 모르면(미리보기 전·HLS 아님) E-5 문장. 정적 안내라 낭독하지 않는다
    const margin = session.targetDuration;
    const helpText = margin != null ? t('range.help', { margin: formatSpan(margin) }) : t('range.help.unknown');
    const rangeHelp = { key: 'range', parts: [{ text: helpText }], id: rangeHelpId };
    const keys = { key: 'keys', parts: tParts('rangeEditor.timeline.keys', EDITOR_KEYS) };
    const lead = { key: 'lead', parts: tParts('rangeEditor.timeline.help', { mod: shortcutText(platform.os, 'zoomMod') }) };
    return uncoupledNote ? [rangeHelp, keys] : [lead, rangeHelp, keys];
  });
  /** 시각 칸이 가리키는 설명: range.help 문장만 */
  const fieldHelpId = rangeHelpId;
  const fitShown = $derived(barShown && !!len && zoomed(tview, len.secs));

  function fit() {
    if (!len) return;
    tview = fullView(len.secs);
    following = true;
  }

  // [전체 보기] 단추·범위 막대는 전체 보기가 되면 DOM에서 빠진다: 포커스가 거기 있었으면 시간 영역으로 옮겨
  // body로 떨어지지 않게 한다(떨어지면 + - 0·I/O·Space 같은 뿌리 키가 모두 먹지 않는다, §9.1·F-4)
  let fitEl: HTMLElement | null = $state(null);
  let wasFitShown = false;
  $effect.pre(() => {
    const shown = fitShown;
    untrack(() => {
      const a = document.activeElement;
      if (wasFitShown && !shown && a && (fitEl?.contains(a) || a.closest('[role="scrollbar"]'))) {
        void tick().then(() => {
          if (focusIsFree() || document.activeElement === document.body) timelineEl?.focus();
        });
      }
      wasFitShown = shown;
    });
  });

  /** `+`·`-`·`0`(§9.1): 결합 전에도 동작한다. 끌기 중에는 무시한다 */
  function zoomByKey(k: ZoomKey) {
    if (!len || dragging) return;
    if (k === 'fit') return fit();
    if (len.secs < MIN_VIEW_SECS) return;
    const factor = k === 'in' ? KEY_ZOOM_FACTOR : 1 / KEY_ZOOM_FACTOR;
    tview = zoomAt(tview, factor, zoomAnchor(tview, coupled ? position : null), len.secs, MIN_VIEW_SECS);
    following = false;
  }

  /** timeupdate·seeked마다: 켜져 있고 보는 중일 때만 쪽을 넘긴다(끌기 중에는 범위 고정) */
  function followPosition() {
    if (!following || dragging || !len || !coupled) return;
    if (!videoEl || videoEl.paused) return;
    const next = follow(tview, position, len.secs);
    if (next !== tview) tview = next;
  }

  /** 끌기 취소(Esc): 누르기 전 초안으로 되돌린다. commit도 탐색도 없다 */
  function restoreDrag() {
    if (dragSnap) changeDraft({ ...dragSnap });
  }

  // ---- 초안 ----
  function setDraft(next: Fields) {
    draft.start = next.start;
    draft.end = next.end;
  }

  /** 손잡이·↑/↓·찍기·[구간 지우기]로 초안이 바뀌면 앞 적용의 오류는 맞지 않다(타이핑은 지우지 않는다, §5.1) */
  function changeDraft(next: Fields) {
    setDraft(next);
    draftErr = null;
  }

  function mark(field: 'start' | 'end') {
    if (!videoEl || !metaReady) return;
    changeDraft(markFields(draft, field, Math.floor(videoEl.currentTime)));
  }

  /** 편집 화면 [구간 지우기]는 초안만 지운다(RE6). 단추는 늘 있고 늘 누를 수 있어 포커스가 그 자리에 남는다 */
  function clearDraft() {
    changeDraft({ start: '', end: '' });
  }

  const rangeInput = $derived({ open: true as const, start: draft.start, end: draft.end });
  /** 길이 줄(PS10): 받을 구간이 전체이면 "전체 길이", 읽히면 "구간 길이". 칸이 틀렸으면 줄이 없다 */
  const lengthText = $derived(
    lengthLine({
      error: rangeError(rangeInput, durationSecs),
      range: effectiveRange(rangeInput, durationSecs),
      durationSecs,
      size: sizeOf,
    }),
  );

  const ERROR_KEY = {
    format: 'range.error.format',
    order: 'range.error.order',
    beyond: 'range.error.beyond',
  } as const satisfies Record<RangeError['kind'], CopyKey>;

  function errorTextOf(e: RangeError | null): string {
    if (!e) return '';
    return e.kind === 'format' ? t(ERROR_KEY.format, { example: formatClock(RANGE_FORMAT_EXAMPLE_SECS) }) : t(ERROR_KEY[e.kind]);
  }
  const errorText = $derived(errorTextOf(draftErr));

  // 오류면 설명 요소(아래 Notice)를 aria-describedby로 잇는다(InvalidProps 타입이 강제)
  function fieldProps(field: 'start' | 'end', helpId: string | undefined) {
    return draftErr?.field === field
      ? { invalid: true as const, 'aria-describedby': helpId ? `${errorId} ${helpId}` : errorId }
      : { invalid: false as const, 'aria-describedby': helpId };
  }

  // 적용 실패: 그 칸에 포커스하고 IME 조합이 아닐 때만 전체 선택한다(RE3). 같은 오류가 다시 나도 새 객체라 다시 포커스한다
  $effect(() => {
    const e = draftErr;
    if (!e) return;
    const el = e.field === 'start' ? startField : endField;
    el?.focus();
    if (!composingNow) el?.select();
    // 새로 나타난 오류 Notice도 보이는 곳으로(R49-5, 가장 가까운 쪽으로만). 그 뒤 포커스한 칸을 다시 가장 가까운 쪽으로:
    // 좁은 창(320×231 아주 크게)에서 Notice가 길면 칸이 뷰포트 위로 밀려 나가지 않게 칸이 이긴다
    void tick().then(() => {
      rangeErrorEl?.scrollIntoView?.({ block: 'nearest' });
      el?.scrollIntoView?.({ block: 'nearest' });
    });
  });

  /** [구간 적용하기]·Mod+Enter (RE3) */
  function applyNow() {
    if (deniedCode) return;
    const r = applyDraft({ start: draft.start, end: draft.end }, durationSecs);
    if (!r.ok) {
      draftErr = r.error;
      return;
    }
    draftErr = null;
    onapply(r.applied);
  }

  // ---- 영상 탐색·구간 보기 ----
  /**
   * 영상을 secs초로 옮긴다(손잡이·키·막대·칸). 먼저 구간 보기를 끈다(§6.3): 그래서 이 탐색은 playStep에 닿지 않는다.
   * 목표는 [0, video.duration]으로 한 번 더 자른다(meta 길이가 실제 영상보다 길 수 있다, 검토 반영 V11)
   */
  function seek(secs: number) {
    playMode = 'off';
    const v = videoEl;
    if (!v || !coupled || Number.isNaN(secs)) return;
    const d = v.duration;
    const hi = Number.isFinite(d) && d > 0 ? d : Number.POSITIVE_INFINITY;
    const target = Math.min(Math.max(secs, 0), hi);
    v.currentTime = target;
    position = target;
  }

  /** 손잡이 이동. 끌기 중에는 초안만 바꾸고, 놓을 때·키에서는 영상도 그 손잡이 시각으로 간다 */
  function moveTo(h: Handle, secs: number, phase: 'drag' | 'commit') {
    if (!len) return;
    // 구간을 고치는 동안에는 끌기 중에도 restart·pause가 끼어들지 않는다(§6.3·V6)
    playMode = 'off';
    const next = moveHandle(draft, h, secs, len);
    if (!next) return;
    changeDraft(next);
    if (phase === 'commit') seek(selection(next, len.secs)[h]);
  }

  /** 반복 규칙이 읽는 구간. 길이를 모르거나 구간이 비었으면(순서가 뒤집힘) 반복은 없다 */
  function stepSel() {
    if (!sel || !len || !sel.band) return null;
    return { start: sel.start, end: sel.end, toEnd: reachesEnd(sel, draft.end, len.secs) };
  }

  /** 우리가 currentTime을 쓴다: 다음 seeked를 byUs로 알아볼 수 있게 목표를 남긴다. 목표는 [0, video.duration]으로 자른다 */
  function ownSeek(secs: number) {
    const v = videoEl;
    if (!v) return;
    const d = v.duration;
    const hi = Number.isFinite(d) && d > 0 ? d : Number.POSITIVE_INFINITY;
    const target = Math.min(Math.max(secs, 0), hi);
    pendingSeek = target;
    v.currentTime = target;
    position = target;
  }

  /**
   * 보기를 시작한다. 규칙은 여기 없다: 어느 경로(이 단추·Space·네이티브 controls)로 시작하든 `play` 이벤트
   * 한 곳(onplay)이 판단한다(§8.2). 웹뷰가 거부하면 반복 모드는 걸리지 않은 것으로 되돌린다
   */
  function startPlay() {
    const v = videoEl;
    if (!v) return;
    try {
      void Promise.resolve(v.play()).catch(() => {
        playMode = 'off';
      });
    } catch {
      playMode = 'off';
    }
  }

  /** 보기 ↔ 일시정지(Space·단추). 멈춰 있으면 보기 시작, 보는 중이면 사용자 일시정지(모드 off) */
  function togglePlay() {
    const v = videoEl;
    if (!v || !coupled) return;
    if (v.paused) startPlay();
    else v.pause();
  }

  /** 반복 토글을 바꾼다. 보는 중이면 그 자리에서 모드를 걸거나 풀고, 멈춰 있으면 다음 보기 시작에서 건다 */
  function toggleLoop() {
    loop = !loop;
    const v = videoEl;
    if (!v || !coupled || v.paused) return;
    const g = stepSel();
    if (!g) {
      playMode = 'off';
      return;
    }
    apply(playStep(playMode, { kind: 'toggle', on: loop }, g), g.start);
  }

  /** 지금 위치가 보이는 범위를 벗어났으면 한 번 보이게 옮긴다(확대했을 때만, 조작 줄 단추 뒤) */
  function revealPosition(secs: number) {
    if (len && zoomed(tview, len.secs)) tview = reveal(tview, secs, len.secs);
  }

  /** [N초 뒤로·앞으로] · ←/→. 사용자 탐색이라 반복 모드를 끈다(seek). 따라가기를 켠다 */
  function stepBy(delta: number) {
    const v = videoEl;
    if (!v || !coupled) return;
    seek(v.currentTime + delta);
    following = true;
    revealPosition(position);
  }

  /** [구간 처음으로 가기]: 보던 상태를 그대로 두고 시작으로 간다. 반복이 켜져 있고 보는 중이면 반복 모드 */
  function toStart() {
    const v = videoEl;
    if (!v || !coupled || !sel) return;
    playMode = loop && !v.paused && stepSel() ? 'loop' : 'off';
    ownSeek(sel.start);
    following = true;
    revealPosition(position);
  }

  /** [구간 끝으로 가기]: 보는 중이면 먼저 일시정지(우리가 건 것)하고 끝으로 간다. 끝이 "끝까지"면 floor(길이) */
  function toEnd() {
    const v = videoEl;
    if (!v || !coupled || !sel || !len) return;
    const toEnd = reachesEnd(sel, draft.end, len.secs);
    playMode = 'off';
    if (!v.paused) {
      pausedByUs = true;
      v.pause();
    }
    ownSeek(toEnd ? Math.floor(len.secs) : sel.end);
    following = true;
    revealPosition(position);
  }

  function apply(r: { mode: PlayMode; action: 'none' | 'restart' }, start: number) {
    playMode = r.mode;
    if (r.action === 'restart') ownSeek(start);
  }

  function ontimeupdate() {
    if (!videoEl) return;
    position = videoEl.currentTime;
    followPosition();
    if (!coupled) return void (playMode = 'off'); // 결합 전에는 영상 탐색이 없다(RE8·§5.5)
    const g = stepSel();
    if (!g) return;
    apply(playStep(playMode, { kind: 'time', t: position, byUs: false }, g), g.start);
  }

  function onseeked() {
    if (!videoEl) return;
    position = videoEl.currentTime;
    followPosition();
    const c = consumeOwnSeek(pendingSeek, position);
    pendingSeek = null;
    if (!coupled) return void (playMode = 'off');
    const g = stepSel();
    if (!g) return void (playMode = 'off');
    apply(playStep(playMode, { kind: 'seeked', t: position, byUs: c.byUs }, g), g.start);
  }

  /**
   * 보기가 시작되면(어떤 경로든) 따라가기를 켜고 반복 규칙을 판단한다(§7.7·§8.2): 조작 줄 단추·Space·네이티브 controls·
   * [영상 보기] 뒤 `play()` 모두 같은 처리기다. 반복이 켜져 있고 지금 자리가 구간 밖이면 시작으로 가서 본다
   */
  function onplay() {
    playing = true;
    following = true;
    const v = videoEl;
    const g = coupled ? stepSel() : null; // 결합 전에는 반복 규칙을 걸지 않는다(RE8·§5.5)
    if (!v || !g) {
      playMode = 'off';
      return;
    }
    apply(playStep(playMode, { kind: 'play', t: v.currentTime, loop }, g), g.start);
  }

  function onpause() {
    playing = false;
    const byUs = pausedByUs;
    pausedByUs = false;
    // 끝에 닿아 브라우저가 건 일시정지는 사용자 일시정지가 아니다: 곧 오는 ended가 이어받는다
    if (videoEl?.ended) return;
    if (!coupled) return void (playMode = 'off');
    const g = stepSel();
    if (!g) return void (playMode = 'off');
    apply(playStep(playMode, { kind: 'pause', t: position, byUs }, g), g.start);
  }

  function onended() {
    playing = false;
    if (!coupled) return void (playMode = 'off');
    const g = stepSel();
    if (!g) return void (playMode = 'off');
    const r = playStep(playMode, { kind: 'ended', t: position, byUs: false }, g);
    apply(r, g.start);
    // 끝에서 멈춘 영상은 처음으로 돌아간 뒤 다시 재생해야 이어진다
    if (r.action === 'restart') startPlay();
  }

  // ---- 칸 ↔ 영상(PVU10, 카드에서 옮겨 왔다) ----
  /** 칸에 포커스가 들어올 때의 글자(PVU10: 바뀌었는지 비교) */
  let focusText: string | null = null;
  const fieldText = (f: 'start' | 'end') => draft[f];

  function focusField(f: 'start' | 'end') {
    focusText = fieldText(f);
  }

  /**
   * 칸 → 영상(PVU10): 값이 바뀌었고, 포커스가 타임라인 영역·손잡이로 가는 게 아니고(막대를 누른 쪽이 이긴다),
   * 읽히면 영상을 그 시각으로 보낸다. 영상이 결합되기 전이면 seek이 아무것도 하지 않는다
   */
  function blurField(f: 'start' | 'end', to: EventTarget | null) {
    flushSeek(f); // keyup 없이 포커스가 떠나도 길게 누른 마지막 탐색은 보낸다(PS2)
    const before = focusText;
    focusText = null;
    const text = fieldText(f);
    if (before == null || before === text) return;
    if (to instanceof Element && (to.hasAttribute('data-timeline') || to.getAttribute('role') === 'slider')) return;
    if (!len) return;
    const secs = seekTargetOf(text, len.secs, f);
    if (secs != null) seek(secs);
  }

  /** 칸 → 영상 탐색 목표(초). 끝 칸이 빈칸("끝까지")이면 맨 끝(floor(길이)). 못 정하면 null */
  function seekSecsOf(f: 'start' | 'end', text: string): number | null {
    if (!len) return null;
    return f === 'end' && text.trim() === '' ? Math.floor(len.secs) : seekTargetOf(text, len.secs, f);
  }

  /** 길게 누르는 동안 미룬 마지막 탐색이 있는 칸(PS2). keyup이나 blur에서 한 번 보낸다 */
  let pendingFieldSeek: 'start' | 'end' | null = null;

  function flushSeek(f: 'start' | 'end') {
    if (pendingFieldSeek !== f) return;
    pendingFieldSeek = null;
    const secs = seekSecsOf(f, fieldText(f));
    if (secs != null) seek(secs);
  }

  /**
   * 칸의 ↑/↓(PS1~PS3): ±1초. 수식 키 조합은 처리하지 않아 칸의 기본 편집 동작을 남긴다(IME 조합 중 거름은 keydown 첫 줄).
   * 그 밖의 ↑/↓는 늘 기본 동작(캐럿 이동)을 막는다. 칸을 못 읽으면 값은 그대로다.
   * 칸을 고치고 앞 적용의 구간 오류를 지운다. 영상은 첫 keydown에만 따라가고 길게 누른 뒤에는 keyup·blur에서 한 번이다
   */
  function fieldKey(f: 'start' | 'end', e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const next = nudgeFields(draft, f, e.key === 'ArrowUp' ? 1 : -1, len);
    if (!next) return;
    changeDraft(next);
    // 포커스 때 글자를 새 값으로 바꿔 blur가 같은 시각으로 한 번 더 탐색하지 않게 한다(PS3)
    focusText = next[f];
    if (e.repeat) {
      pendingFieldSeek = f;
      return;
    }
    pendingFieldSeek = null;
    const secs = seekSecsOf(f, next[f]);
    if (secs != null) seek(secs);
  }

  function fieldKeyUp(f: 'start' | 'end', e: KeyboardEvent) {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') flushSeek(f);
  }

  // ---- 닫기(DC-48) ----
  /** 초안이 열 때와 달라졌는가: 앞뒤 공백을 뺀 칸 글자 비교(지우기·손잡이·I/O 모두 칸 글자를 바꾼다, 원래 글자로 돌아오면 바뀜 아님) */
  const draftChanged = $derived(draft.start.trim() !== opened.start.trim() || draft.end.trim() !== opened.end.trim());

  /** 확인을 열 때의 모달 층 수(편집 화면까지). 확인 층이 떨어진 뒤에 편집 화면을 닫는다 */
  let depthBeforeAsk = 0;

  /**
   * 확인의 [적용하지 않고 닫기]: 초안을 버리고 닫는다(onapply 없음). 확인 층이 먼저 떨어진 뒤(퇴장 움직임이 끝난 뒤) 편집 화면을
   * 닫는다: 확인 층이 맨 위에 남은 채 편집 화면 층이 떨어지면 카드 쪽이 아직 inert라 연 단추로 포커스가 돌아가지 못한다
   */
  function discard() {
    discardAsk = false;
    const wait = () => {
      if (unmounted) return;
      if (modalLayerDepth() <= depthBeforeAsk) onclose();
      else requestAnimationFrame(wait);
    };
    wait();
  }

  /** [닫기]·Esc(사다리 3단계): 바뀌지 않았으면 바로 닫고, 바뀌었으면 확인을 묻는다 */
  function requestClose() {
    if (draftChanged) {
      depthBeforeAsk = modalLayerDepth();
      discardAsk = true;
    }
    else onclose();
  }

  // ---- 키 ----
  /** 영상이 전체 화면인가(웹뷰가 Esc로 전체 화면을 푼다, RE16 (2)) */
  function inFullscreen(): boolean {
    const v = videoEl as (HTMLVideoElement & { webkitDisplayingFullscreen?: boolean }) | null;
    return !!document.fullscreenElement || !!v?.webkitDisplayingFullscreen;
  }

  /**
   * Esc 순서(RE16, 첫 줄은 isImeKey). (0) 길게 누른 Esc는 거르기만 하고 아무것도 닫지 않는다. (2) 영상이 전체 화면이면 preventDefault 없이
   * 전파만 막는다(웹뷰가 전체 화면을 풀고, 창 처리기가 카드를 닫지 않게). (3) 편집 화면을 닫는다(초안을 버린다).
   * (1) 손잡이 끌기 취소는 EditorTimeline이 손잡이에서 먼저 받고(전파를 멈춘다), 여기서는 둘째 경로를 맡는다
   */
  function onEscape(e: KeyboardEvent) {
    if (e.repeat) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // (1) 손잡이 끌기 취소: 손잡이가 먼저 받지만, 포커스가 다른 곳에 있어도 같은 규칙이다
    if (tl?.cancelDrag()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (inFullscreen()) {
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    requestClose();
  }

  /**
   * 뿌리 keydown 하나가 받는다(§9.1). Esc·Mod+Enter·Tab 순환을 먼저 처리하고, 나머지는 편집 키다.
   * 손잡이가 이미 처리한 키(defaultPrevented)와 입력칸·IME 조합은 거른다.
   * I/O는 칸 밖 어디서나(결합 뒤) 찍고, Space는 손잡이·뿌리·범위 막대에서 보기 ↔ 일시정지(단추는 자기가 누른다),
   * ←/→는 단추·뿌리에서 지금 위치 ∓5초(손잡이·범위 막대는 자기 몫).
   * 영상 위의 나머지 키는 네이티브 몫이고, Alt·Ctrl·Meta 조합은 창·OS 몫이다
   */
  function onkeydown(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.key === 'Escape') return onEscape(e);
    // Mod+Enter는 적용의 성공·실패·반복과 관계없이 막고 전파를 끊는다: 카드의 창 Mod+Enter가 [받기]로 받지 않게(RE15)
    if (e.key === 'Enter' && modKey(e)) {
      e.preventDefault();
      e.stopPropagation();
      // 길게 눌러 반복되는 키는 막기만 한다: 첫 keydown이 적용한 뒤 반복이 다시 적용하거나 아래 층으로 새지 않게(RE16)
      if (!e.repeat) applyNow();
      return;
    }
    // 제목(h1, tabindex -1)에서 Shift+Tab은 마지막 요소로 돈다(trapTab은 제목을 화면 밖 요소로 본다)
    if (e.key === 'Tab' && e.shiftKey && rootEl && document.activeElement === h1El) {
      const list = focusables(rootEl);
      if (list.length > 0) {
        e.preventDefault();
        list[list.length - 1].focus();
        return;
      }
    }
    if (rootEl && trapTab(e, rootEl)) return;
    if (e.defaultPrevented || editable(e.target)) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    // 손잡이를 끄는 동안에는 Esc·Mod+Enter 말고 처리하지 않는다(RE13: 보이는 범위·값·재생이 고정이다)
    if (dragging) return;
    // 확대 키는 결합 전에도 쓴다. 끌기 중·타임라인이 없을 때·길이가 모자랄 때는 처리하지 않아 글자 그대로 둔다
    const zk = zoomKey(e.key);
    if (zk && barShown && len) {
      if (zk === 'fit' || len.secs >= MIN_VIEW_SECS) {
        e.preventDefault();
        zoomByKey(zk);
      }
      return;
    }
    const v = videoEl;
    if (!v || !coupled || !(e.target instanceof Element)) return;
    const el = e.target;
    const command = el.closest('button, [role="switch"]');
    const slider = el.closest('[role="slider"]');
    if (e.code === 'KeyI' || e.code === 'KeyO') {
      if (e.shiftKey || e.repeat) return;
      // 편집 화면은 창 전체가 편집 영역이라 어느 단추 위에서도 찍는다(§9.1). 칸 위의 글자는 위에서 이미 걸렀다
      e.preventDefault();
      mark(e.code === 'KeyI' ? 'start' : 'end');
      return;
    }
    // 결합된 hls.js 영상에는 네이티브 controls가 없어(DC-44) 영상 위 키도 편집 화면 몫이다. 단추(반복 토글 포함)에서는 화살표만 우리 몫이다
    if (command && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.key === ' ' && !e.shiftKey) {
      e.preventDefault();
      togglePlay();
      return;
    }
    const step = slider ? null : seekKey(e.key, { shift: e.shiftKey, alt: false, ctrl: false, meta: false });
    if (step != null) {
      e.preventDefault();
      stepBy(step);
    }
  }

  function openInChzzk() {
    void api.openContentPage(view.content).catch(() => {});
  }

  // ---- 레이어 ----
  /**
   * 붙는 동안 `ui.rangeEditorOpen`이 true다(카드가 갑자기 사라져도 정리에서 false로 돌아온다, §5.1).
   * 포커스가 body로 떨어져 키가 뿌리를 지나지 않는 경우를 위해 Esc 사다리 맨 안쪽에도 같은 규칙의 처리기를 쌓는다(RE16):
   * 전체 화면이면 건드리지 않고(받은 것으로 친다) 아니면 닫는다. 열리면 제목(h1)으로 포커스를 옮긴다(F-10)
   */
  onMount(() => {
    ui.rangeEditorOpen = true;
    const offEscape = ui.onEscape(() => {
      // 끌기 중이면 취소만 하고 닫지 않는다(받은 것으로 친다)
      if (tl?.cancelDrag()) return true;
      if (!inFullscreen()) requestClose();
      return true;
    });
    queueMicrotask(focusTitle);
    return () => {
      offEscape();
      ui.rangeEditorOpen = false;
    };
  });

  // ---- 크기(§6.2 monitorSize) ----
  // 영상 상자·조작 줄 폭은 모니터 크기에서 JS 한 곳이 계산한다(CSS만으로는 조작 줄 폭이 영상 폭과 최소 380에 묶이는 것을 못 쓴다).
  // 인라인 style 디렉티브는 쓰지 않는다(DS2): 계산값을 DOM에 직접 쓴다. ResizeObserver가 없으면(jsdom) 쓰지 않아 CSS가 폭 100%·16:9로 둔다
  let sizes: { videoW: number; videoH: number; rowW: number; floor: number } | null = $state(null);
  /** 좁은 레이아웃인가(표지 신호). 타임라인의 이름 칸을 접는다(§6.3) */
  let narrowNow = $state(false);

  function px(v: string, fallback: number): number {
    const n = Number.parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }

  /**
   * 패널 최대 높이의 창 조건 열쇠(R49-2): 창 크기·글자 배율·포인터·레이아웃이 같으면 그동안 잰 최댓값을 지킨다.
   * 편집 화면 안 상태(확대·오류·반복·재생 단계·길이 모름 → 앎)로는 영상 상자가 줄지 않게 하는 안전판이다
   */
  let budgetKey = '';
  let budgetMax = 0;

  function measure() {
    const stage = monitorEl;
    const body = bodyEl;
    if (!stage || !body) return;
    const ss = getComputedStyle(stage);
    const padY = px(ss.paddingTop, 0) + px(ss.paddingBottom, 0);
    const stageW = stage.clientWidth - px(ss.paddingLeft, 0) - px(ss.paddingRight, 0);
    // 대체 경로 이유 줄(조작 줄 바로 아래)도 조작 줄 높이에 넣는다: 영상 상자가 그만큼 줄어 모니터가 넘치지 않는다
    const noteH = uncoupledEl ? uncoupledEl.offsetHeight + px(getComputedStyle(uncoupledEl).marginTop, 0) : 0;
    const controlsH = (controlsEl?.offsetHeight ?? 0) + noteH;
    // 좁은 레이아웃 신호는 layout.css가 표지(.fullsheet-probe)를 block으로 바꾸는 것이다(폭 쿼리는 layout.css에만, DL13)
    const narrow = !!probeEl && getComputedStyle(probeEl).display === 'block';
    narrowNow = narrow;
    const controlH = px(ss.getPropertyValue('--control-h'), 28);
    // 찍기 둘의 실제 폭(글자 배율 반영, DC-45 (5))
    const marksW = (markStartEl?.offsetWidth ?? 0) + (markEndEl?.offsetWidth ?? 0);
    const viewportH = window.innerHeight;
    // 패널 최대 높이(R49-2): 지금 높이에서 지금 상태 몫(오류 줄)을 빼고 닿을 수 있는 범위 막대 줄을 더한다
    const leadingBody = px(ss.getPropertyValue('--leading-body'), 16);
    const space4 = px(ss.getPropertyValue('--space-4'), 4);
    const lengthLineH = space4 + leadingBody;
    // 오류 줄 위 간격은 .range-error margin-top(--space-12, 검증 v1 visual-4)과 같은 토큰이다
    const errorGap = px(ss.getPropertyValue('--space-12'), 12);
    const errorRowH = errorGap + 2 * px(ss.getPropertyValue('--space-8'), 8) + Math.max(px(ss.getPropertyValue('--leading-read'), 20), px(ss.getPropertyValue('--icon-md'), 20));
    const canZoom = !len || len.secs >= MIN_VIEW_SECS;
    const b = panelBudget({
      panelH: panelEl?.offsetHeight ?? 0,
      scrollbarShown: fitShown,
      scrollbarH: canZoom ? px(ss.getPropertyValue('--hit-min'), 24) : 0,
      errorShown: !!rangeErrorEl,
      errorShownDeltaH: rangeErrorEl ? rangeErrorEl.offsetHeight + px(getComputedStyle(rangeErrorEl).marginTop, errorGap) : 0,
      lengthLineMissingH: lengthText ? 0 : lengthLineH,
      errorDeltaH: errorRowH,
    });
    // 같은 창 조건이면 그동안의 최댓값을 지킨다(길이 모름 문장이 넘쳐 늘어난 트랙 칸도 열 때의 상태로 남는다, DC-50 ②·Z8)
    const key = `${window.innerWidth}x${viewportH}|${document.documentElement.dataset.textScale ?? ''}|${controlH}|${narrow}`;
    if (key !== budgetKey) {
      budgetKey = key;
      budgetMax = 0;
    }
    budgetMax = Math.max(budgetMax, b.baseH);
    const base = {
      stageW,
      bodyH: body.clientHeight,
      viewportH,
      controlsH,
      padY,
      narrow,
      videoMinH: VIDEO_MIN_H,
      controlsMinW: controlsMinW(controlH, marksW),
    };
    // 오류 줄은 그것을 넣고도 영상이 하한 이상일 때만 예약한다(R49-2·T49.3)
    const withError = budgetMax + (b.withErrorH - b.baseH);
    const panelMaxH = reserveErrorRow(base, withError) ? withError : budgetMax;
    const m = monitorSize({ ...base, panelMaxH });
    // 영상 상자 + 조작 줄 + 여백이 모니터의 바닥 높이다: 이보다 모자라면 몸통(좁은 레이아웃은 레이어)이 스크롤된다
    sizes = { ...m, floor: m.videoH + controlsH + padY };
  }

  $effect(() => {
    if (typeof ResizeObserver === 'undefined' || !monitorEl) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(monitorEl);
    if (bodyEl) ro.observe(bodyEl);
    if (panelEl) ro.observe(panelEl);
    if (controlsEl) ro.observe(controlsEl);
    if (uncoupledEl) ro.observe(uncoupledEl);
    if (markStartEl) ro.observe(markStartEl);
    if (rootEl) ro.observe(rootEl);
    untrack(measure);
    return () => ro.disconnect();
  });

  $effect(() => {
    const m = sizes;
    // 실패 알림(R49-6): 영상 상자 상태 불변의 예외다. 폭 = 조작 줄 폭, 높이 = max(영상, 알림), 글자는 자르지 않는다(DF-20)
    const failed = session.phase === 'failed';
    if (monitorEl) monitorEl.style.minHeight = m && !failed ? `${m.floor}px` : '';
    if (videoboxEl) {
      videoboxEl.style.width = m ? `${failed ? m.rowW : m.videoW}px` : '';
      videoboxEl.style.height = m && !failed ? `${m.videoH}px` : '';
      videoboxEl.style.minHeight = m && failed ? `${m.videoH}px` : '';
    }
    if (controlsEl) controlsEl.style.width = m ? `${m.rowW}px` : '';
    // 크기를 쓴 뒤 편집 화면 안(머리 밖)의 포커스가 밀려 뷰포트 밖으로 나갔으면 가장 가까운 쪽으로 되돌린다(R49-5, T49.10:
    // 영상 높이가 ResizeObserver 뒤에 정해져 칸이 아래로 밀리는 경우)
    if (m) {
      const ae = document.activeElement as HTMLElement | null;
      if (ae && rootEl?.contains(ae) && !ae.closest('.head') && ae !== rootEl) {
        void tick().then(() => {
          if (outOfViewWithRing(ae)) ae.scrollIntoView?.({ block: 'nearest' });
        });
      }
    }
  });

  let unmounted = false;
  onDestroy(() => {
    unmounted = true;
    session.destroy();
  });
</script>

<Sheet labelledby={titleId} describedby={subId} {opener} returnFocus={() => ui.urlTarget?.focus()} bind:el={rootEl} aria-modal={discardAsk ? undefined : 'true'} {onkeydown}>
  <header class="head">
    <div class="titles">
      <h1 id={titleId} class="title" tabindex="-1" data-focus-container bind:this={h1El}>{t('rangeEditor.title')}</h1>
      <p id={subId} class="fullsheet-context">{t('rangeEditor.context.label', { kind: kindLabel(kindTone(view.meta.kind, view.playbackKind)), title: view.meta.title })}</p>
    </div>
    <div class="actions">
      <Button onclick={requestClose}>{t('common.close')}</Button>
      <Button
        variant="primary"
        kbd={shortcutText(platform.os, 'submit')}
        title={shortcutTitle(platform.os, 'submit', t('rangeEditor.apply.label'))}
        aria-keyshortcuts={ariaShortcut(platform.os, 'submit')}
        aria-disabled={deniedCode ? 'true' : undefined}
        aria-describedby={deniedCode ? GATE_NOTICE_ID : undefined}
        onclick={applyNow}>{t('rangeEditor.apply.label')}</Button
      >
    </div>
  </header>
  <!-- 몸통: 머리 줄은 늘 보이고 이 안만 스크롤된다(VIDEO_MIN_H에 닿은 뒤).
       좁은 레이아웃(폭 600 미만·아주 크게)에서는 머리도 고정을 풀고 레이어 전체가 스크롤된다(UI 개편 Y4: 아주 크게 320×231에서
       두 줄 부제 + 두 단추 줄의 머리가 높이를 다 먹어 몸통이 0이 됐다) -->
  <div class="body" class:flow={narrowNow} bind:this={bodyEl}>
    <span class="fullsheet-probe" aria-hidden="true" bind:this={probeEl}></span>

  <section class="monitor" class:failed={session.phase === 'failed'} aria-label={t('rangeEditor.track.video.label')} bind:this={monitorEl}>
    <!-- 영상 자리: 표지 자리+[영상 보기] | <video controls> | 실패 Notice. 크기는 monitorSize가 정한다 -->
    <div class="videobox" class:failed={session.phase === 'failed'} bind:this={videoboxEl}>
      {#if session.phase === 'idle' || session.phase === 'opening'}
        <div class="stage">
          <Button icon="play" loading={session.phase === 'opening'} bind:el={startEl} aria-label={t('watch.start.a11y', { title: view.meta.title })} onclick={() => void session.start()}>
            {t('watch.start.label')}
          </Button>
        </div>
      {:else if session.phase === 'failed'}
        <div class="stage" data-retry-stage>
          {#if gateCopy}
            <Notice id={GATE_NOTICE_ID} variant="inline" tone={errorTone(session.gateError?.code ?? 'internal')} title={gateCopy.title} actions={gateActions(gateCopy, () => void retry())} help={noticeHelp(gateCopy.helpId)}>
              {#if gateCopy.body}<p class="line">{gateCopy.body}</p>{/if}
            </Notice>
          {:else}
            <Notice
              variant="inline"
              tone="danger"
              actions={[
                { id: 'retry', label: t('action.retry'), onclick: () => void retry() },
                { id: 'open', label: t('watch.openInChzzk.label'), onclick: openInChzzk },
              ]}
            >
              {t('watch.error.body')}
            </Notice>
          {/if}
        </div>
      {:else if session.phase === 'ready'}
        <!-- hls.js·mp4 경로는 네이티브 controls 없이 앱 조작 줄 하나만이고 영상은 Tab 정지점이 아니다(UI 개편 M15 DC-44).
             controls 여부는 controllable로만 정한다(세션 동안 불변). 네이티브 m3u8 대체 경로(RE8)는 controls를 남긴다 -->
        <!-- svelte-ignore a11y_media_has_caption -->
        <video
          class="player"
          controls={!session.controllable}
          tabindex={session.controllable ? -1 : 0}
          preload="metadata"
          playsinline
          bind:this={videoEl}
          src={session.src || undefined}
          aria-label={t('watch.player.a11y', { title: view.meta.title })}
          onerror={() => session.videoFailed()}
          onloadedmetadata={onmeta}
          ondurationchange={ondur}
          {ontimeupdate}
          {onseeked}
          {onplay}
          {onpause}
          {onended}
          onvolumechange={() => (muted = !!videoEl?.muted)}
        ></video>
      {/if}
    </div>
    <!-- 조작 줄(role=group, RE18): 늘 그린다(배치가 흔들리지 않게). 결합 전에는 모두 disabled다. 3칸: 지금 시각 · 단추 일곱 · 전체 길이 -->
    <div
      class="editor-controls"
      role="group"
      aria-label={t('rangeEditor.controls.label')}
      aria-describedby={uncoupledNote ? uncoupledId : undefined}
      bind:this={controlsEl}
    >
      <span class="editor-now">
        {#if coupled}
          <span aria-hidden="true">{formatClock(Math.floor(position))}</span>
          <span class="sr-only">{t('rangeEditor.now.label', { time: formatClock(Math.floor(position)) })}</span>
        {/if}
      </span>
      <span class="editor-cluster">
        <!-- 찍기 둘은 아이콘 + 보이는 글자 ghost(DC-45). 접근 이름 = 보이는 글자, 툴팁은 단축키 알림이다. 이웃과는 간격 +8px로 뗀다 -->
        <Button
          variant="ghost"
          icon="flag-triangle-left"
          class="editor-mark editor-mark-start"
          title={shortcutHint(t('watch.mark.start'), EDITOR_KEYS.markIn)}
          aria-keyshortcuts={EDITOR_ARIA_KEYS.markIn}
          disabled={!coupled} aria-describedby={uncoupledNote ? uncoupledId : undefined}
          bind:el={markStartEl}
          onclick={() => mark('start')}>{t('watch.mark.start')}</Button
        >
        <IconButton icon="skip-back" label={t('rangeEditor.toStart.label')} disabled={!coupled || !sel} aria-describedby={uncoupledNote ? uncoupledId : undefined} onclick={toStart} />
        <IconButton
          icon="rewind"
          label={backLabel}
          hint={shortcutHint(backLabel, EDITOR_KEYS.back)}
          aria-keyshortcuts={EDITOR_ARIA_KEYS.back}
          disabled={!coupled} aria-describedby={uncoupledNote ? uncoupledId : undefined}
          onclick={() => stepBy(-SEEK_STEP_SECS)}
        />
        <IconButton
          icon={playIcon}
          label={playLabel}
          hint={shortcutHint(playLabel, EDITOR_KEYS.play)}
          aria-keyshortcuts={EDITOR_ARIA_KEYS.play}
          disabled={!coupled} aria-describedby={uncoupledNote ? uncoupledId : undefined}
          onclick={togglePlay}
        />
        <IconButton
          icon="fast-forward"
          label={forwardLabel}
          hint={shortcutHint(forwardLabel, EDITOR_KEYS.forward)}
          aria-keyshortcuts={EDITOR_ARIA_KEYS.forward}
          disabled={!coupled} aria-describedby={uncoupledNote ? uncoupledId : undefined}
          onclick={() => stepBy(SEEK_STEP_SECS)}
        />
        <IconButton icon="skip-forward" label={t('rangeEditor.toEnd.label')} disabled={!coupled || !sel} aria-describedby={uncoupledNote ? uncoupledId : undefined} onclick={toEnd} />
        <Button
          variant="ghost"
          icon="flag-triangle-right"
          class="editor-mark editor-mark-end"
          title={shortcutHint(t('watch.mark.end'), EDITOR_KEYS.markOut)}
          aria-keyshortcuts={EDITOR_ARIA_KEYS.markOut}
          disabled={!coupled} aria-describedby={uncoupledNote ? uncoupledId : undefined}
          bind:el={markEndEl}
          onclick={() => mark('end')}>{t('watch.mark.end')}</Button
        >
      </span>
      <span class="editor-total">
        <!-- 소리 끄기 토글(DC-44 ①): 전체 길이 앞. 이름은 고정이고 켜짐(소리 꺼짐)은 aria-pressed + 눌림 면 + 아이콘 모양이 말한다 -->
        <IconButton
          icon={muted ? 'volume-x' : 'volume-2'}
          label={t('rangeEditor.mute.label')}
          aria-pressed={muted}
          disabled={!coupled}
          onclick={toggleMute}
        />
        {#if len}
          <span class="editor-total-text">
            <span aria-hidden="true">{formatClock(Math.floor(len.secs))}</span>
            <span class="sr-only">{t('range.wholeLength.label', { length: formatClock(Math.floor(len.secs)) })}</span>
          </span>
        {/if}
      </span>
    </div>
    {#if uncoupledNote}
      <!-- 조작 줄이 꺼진 이유(DC-13 ③·⑤): 묶음 바로 뒤 형제, 본문 크기 --fg(고대비 CanvasText). 꺼진 단추 일곱에 aria-describedby로 잇는다 -->
      <p id={uncoupledId} class="uncoupled" bind:this={uncoupledEl}>{t('rangeEditor.uncoupled.body')}</p>
    {/if}
  </section>

  <section class="panel" aria-labelledby={panelTitleId} bind:this={panelEl}>
    <div class="panel-head">
      <h2 id={panelTitleId} class="panel-title">{t('rangeEditor.timeline.title')}</h2>
      {#if fitShown}
        <span class="fit" bind:this={fitEl}>
          <IconButton
            icon="scan"
            label={t('rangeEditor.fit.label')}
            hint={t('shortcut.hint.label', { label: t('rangeEditor.fit.label'), key: EDITOR_KEYS.fit })}
            aria-keyshortcuts="0"
            onclick={fit}
          />
        </span>
      {/if}
      <!-- 구간 반복하기: 토글 단추 하나(RE20). 켜짐은 중립 눌림 면 + 1px 테두리. 영상이 없어도 켜 둘 수 있다(다음 보기 시작에서 건다) -->
      <span class="loop">
        <Button variant="ghost" size="sm" icon="repeat" aria-pressed={loop} onclick={toggleLoop}>{t('watch.range.loop.label')}</Button>
      </span>
    </div>
    <!-- 안내 블록(DC-47 ①~⑤): 제목 줄 바로 아래 늘 보이는 글, 문장마다 자기 줄, 키 이름은 키마다 kbd 칩 하나.
         시간 영역 group이 이 블록 전체를, 시각 칸이 range.help 문장만 설명으로 가리킨다 -->
    <div id={helpId} class="help">
      {#each helpLines as line (line.key)}
        <p id={line.id} class="help-line">
          {#each line.parts as part, i (i)}{#if part.slot}<span class="key"><Kbd>{part.text}</Kbd></span>{:else}{part.text}{/if}{/each}
        </p>
      {/each}
    </div>
    {#if barShown && len && sel}
      <div class="timeline">
        <EditorTimeline
          bind:this={tl}
          bind:el={timelineEl}
          length={len.secs}
          start={sel.start}
          end={sel.end}
          band={sel.band && !draftErr}
          position={coupled ? position : null}
          {coupled}
          narrow={narrowNow}
          view={tview}
          describedby={helpId}
          fieldIds={{ start: startFieldId, end: endFieldId }}
          onmove={moveTo}
          onseek={seek}
          onview={(v) => (tview = v)}
          onfollow={(f) => (following = f)}
          ondrag={(active) => {
            dragging = active;
            if (active) dragSnap = { start: draft.start, end: draft.end };
          }}
          oncancel={restoreDrag}
        />
      </div>
    {:else}
      <!-- 길이 모름(DC-50): 타임라인 자리를 같은 높이의 빈 트랙 면으로 남기고 그 안에 안내 문장을 둔다(slider 0) -->
      <div class="timeline">
        <EditorTimeline
          bind:el={timelineEl}
          length={0}
          start={0}
          end={0}
          band={false}
          position={null}
          coupled={false}
          narrow={narrowNow}
          view={{ start: 0, span: 0 }}
          describedby={helpId}
          empty={{ id: noLengthId, text: t('rangeEditor.noLength.body') }}
          onmove={() => {}}
          onseek={() => {}}
          onview={() => {}}
        />
      </div>
    {/if}

    <div class="range" role="group" aria-label={t('range.label')}>
      <FieldRow class="fieldrow-snug fieldrow-pair" label={t('range.label')}>
        {#snippet control()}
          <span class="groups">
            <!-- 시작 칸과 `~`는 한 묶음이라 좁은 폭에서도 떨어지지 않는다(PVU-5 V23) -->
            <span class="group">
              <span class="clock">
                <label id={startLabelId} class="clock-label" for={startFieldId}><span>{t('range.start')}</span><span class="clock-sizer" aria-hidden="true">{t('range.start')}</span><span class="clock-sizer" aria-hidden="true">{t('range.end')}</span></label>
                <span class="clock-input">
                <TextField
                  id={startFieldId}
                  labelledby={startLabelId}
                  bind:value={draft.start}
                  bind:el={startField}
                  placeholder={t('range.fromBegin')}
                  {...fieldProps('start', fieldHelpId)}
                  oncompositionstart={() => (composingNow = true)}
                  oncompositionend={() => (composingNow = false)}
                  onfocus={() => focusField('start')}
                  onblur={(e) => blurField('start', e.relatedTarget)}
                  onkeydown={(e) => fieldKey('start', e)}
                  onkeyup={(e) => fieldKeyUp('start', e)}
                  aria-keyshortcuts="ArrowUp ArrowDown"
                />
                </span>
              </span>
              <span aria-hidden="true">~</span>
            </span>
            <span class="group">
              <span class="clock">
                <label id={endLabelId} class="clock-label" for={endFieldId}><span>{t('range.end')}</span><span class="clock-sizer" aria-hidden="true">{t('range.start')}</span><span class="clock-sizer" aria-hidden="true">{t('range.end')}</span></label>
                <span class="clock-input">
                <TextField
                  id={endFieldId}
                  labelledby={endLabelId}
                  bind:value={draft.end}
                  bind:el={endField}
                  placeholder={t('range.toEnd')}
                  {...fieldProps('end', fieldHelpId)}
                  oncompositionstart={() => (composingNow = true)}
                  oncompositionend={() => (composingNow = false)}
                  onfocus={() => focusField('end')}
                  onblur={(e) => blurField('end', e.relatedTarget)}
                  onkeydown={(e) => fieldKey('end', e)}
                  onkeyup={(e) => fieldKeyUp('end', e)}
                  aria-keyshortcuts="ArrowUp ArrowDown"
                />
                </span>
              </span>
            </span>
          </span>
        {/snippet}
        {#snippet actions()}
          <Button size="sm" onclick={clearDraft}>{t('range.clear.label')}</Button>
        {/snippet}
      </FieldRow>
      {#if lengthText}
        <!-- 값이 바뀔 때마다 읽으면 시끄러워 aria-live를 두지 않는다 -->
        <p class="range-length">{lengthText}</p>
      {/if}
      {#if draftErr}
        <div class="range-error" bind:this={rangeErrorEl}>
          <Notice id={errorId} variant="inline" tone="danger">{errorText}</Notice>
        </div>
      {/if}
    </div>
  </section>
  </div>
</Sheet>

<!-- 초안 버리기 확인(DC-48 ②, DC-67): 오른쪽 채움 = 첫 포커스 = Enter = 편집 계속, 왼쪽 = 적용하지 않고 닫기(secondary danger).
     Esc는 이 대화상자만 닫는다. 셋째 단추([적용하고 닫기])는 없다(③). 닫히면 포커스는 연 요소([닫기] 등)로 돌아간다 -->
<ConfirmDialog
  open={discardAsk}
  title={t('rangeEditor.discard.title')}
  body={t('rangeEditor.discard.body')}
  onclose={() => (discardAsk = false)}
  primary={{ id: 'keep', label: t('rangeEditor.discard.keep'), onclick: () => (discardAsk = false) }}
  secondary={{ id: 'discard', tone: 'danger', label: t('rangeEditor.discard.confirm'), onclick: discard }}
/>

<style>
  /* 시트(.fullsheet, ui.css)는 세로 flex다: 머리 줄은 늘 보이고(스크롤되지 않는다) 몸통만 스크롤된다 */
  .head {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-8);
    padding: var(--space-8) var(--space-16);
    background: var(--surface);
    border-bottom: 1px solid var(--separator);
  }
  .body {
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }
  /* 좁은 레이아웃: 몸통은 스크롤 영역이 아니다. 레이어(.fullsheet, layout.css)가 머리째 스크롤한다 */
  .body.flow {
    flex: none;
    overflow-y: visible;
  }
  .titles {
    min-width: 0;
    flex: 1 1 auto;
  }
  .title {
    margin: 0;
    font-size: var(--text-title);
    line-height: var(--leading-title);
    font-weight: var(--weight-strong);
  }
  /* 모니터: 남는 높이를 가져가고, 모자라면 레이어가 스크롤된다. 바닥 높이는 monitorSize가 inline min-height로 준다 */
  .monitor {
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    /* 영상 상자는 상태로 바뀌지 않는다(R49-2): 남는 높이는 영상 둘레 여백이고 영상은 가운데다 */
    justify-content: center;
    /* 위 여백은 8(R49-1 ②: 720×520에서 빈 간격부터 줄인다, 글·단추·대상 크기는 그대로) */
    padding: var(--space-8) var(--space-16);
  }
  /* 영상 자리는 자르지 않는다(overflow 없음): 안의 영상·자리(.stage)가 포커스를 받으면 링(바깥 2px)이 상자 밖에 온전히 그려진다
     (DC-09 09.2). 모서리는 안의 요소가 반경을 물려받아 둥글게 한다 */
  .videobox {
    flex: none;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-control);
    background: var(--surface-2);
  }
  /* 실패 알림이어도 모니터는 남는 높이를 가져간다(R49-2: 상태로 패널 자리가 바뀌지 않는다, 검증 v1 visual2-2 — 내용 높이로 줄어
     패널이 64px 올라가고 창 바닥이 비었다). 다만 내용 높이 밑으로는 줄지 않는다(flex-basis 0이면 알림이 아래 패널 위로 넘친다, 리뷰 M3 D5):
     모자라면 다른 상태처럼 레이어가 스크롤된다 */
  .monitor.failed {
    flex: 1 0 auto;
  }
  /* 실패 알림 자리: 16:9 상자를 풀고 모니터 폭 전체에 알림 높이만큼(리뷰 M3 D5). 면 색은 두지 않는다(알림이 자기 면을 갖는다) */
  .videobox.failed {
    aspect-ratio: auto;
    background: none;
  }
  /* 알림은 상자 폭(= 조작 줄 폭, R49-6) 전체를 쓰고, 상자가 영상 높이보다 높으면 세로 가운데에 둔다(M15 리뷰: 알림이 내용 폭으로 줄어
     조작 줄과 폭·가운데가 어긋났다) */
  .videobox.failed {
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .videobox.failed .stage {
    display: block;
    height: auto;
    overflow: visible;
  }
  /* 넘침은 보이게 둔다(UI 개편 M15): 좁은 레이아웃 영상 상자(320×231 아주 크게 164px)보다 [영상 보기]가 조금 넓어도
     가로 스크롤을 만들지 않고 상자 양옆으로 몇 px 나온다(글자를 자르지 않는다) */
  .stage {
    border-radius: inherit;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .player {
    border-radius: inherit;
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: var(--surface-2);
    /* 영상 면은 테마와 관계없이 어둡다: 네이티브 조작 단추·불러오는 중 고리를 어두운 바탕용(흰색)으로 그린다. 라이트에서 검정 고리가 묻혔다(검증 v4 visual2-1, app.md 구현 중 변경 914) */
    color-scheme: dark;
  }
  /* 반복 토글은 패널 머리 오른쪽 끝에 둔다([전체 보기]가 있으면 그 오른쪽) */
  .loop {
    margin-inline-start: auto;
  }
  .fit + .loop {
    margin-inline-start: 0;
  }
  .panel {
    flex: none;
    /* 아래 여백 16 → 8(R49-1 ②) */
    padding: var(--space-8) var(--space-16);
    background: var(--surface);
    border-top: 1px solid var(--separator);
  }
  /* 제목 줄 높이는 [전체 보기](아이콘 단추 --control-h)가 나타나도 같다(R49-2: 확대해도 패널 높이·영상 상자가 그대로) */
  .panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-8);
    min-height: var(--control-h);
  }
  /* 확대했을 때만 있는 [전체 보기]는 머리 오른쪽 끝에 둔다 */
  .fit {
    margin-inline-start: auto;
  }
  .panel-title {
    margin: 0;
    font-size: var(--text-body);
    line-height: var(--leading-body);
    font-weight: var(--weight-strong);
  }
  /* 대체 경로 이유(DC-13 ⑤): 조작 줄 바로 아래 가운데, 본문 크기 --fg(이유는 보조 글이 아니다, rb-D-61). 줄 사이 4 ≤ --space-8 */
  .uncoupled {
    flex: none;
    max-width: 100%;
    margin: var(--space-4) 0 0;
    font-size: var(--text-body);
    line-height: var(--leading-body);
    color: var(--fg);
    text-align: center;
  }
  /* 좁은 레이아웃(UI 개편 M15): 꺼진 이유 문장을 조작 줄 위로 올린다. 줄이 2~3줄로 감기면 문장이 뷰포트 아래로 밀려
     꺼진 단추만 보이고 이유는 안 보였다(DC-13 ③, 하네스 sticky/reason-hidden 320×231) */
  .flow .uncoupled {
    order: 1;
  }
  .flow .editor-controls {
    order: 2;
  }
  /* 안내 블록(DC-47): 제목 줄 바로 아래, 문장마다 자기 줄(블록). 늘 보이고 접거나 숨기지 않는다 */
  .help {
    margin-top: var(--space-4);
  }
  .help-line {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }
  /* 키 칩과 문장부호·글자 사이 2px(DC-47 ④) */
  .key {
    padding-inline: var(--space-2);
  }
  /* 손잡이의 누름 영역은 EditorTimeline 안에서 안쪽으로 들였다(몸통이 가로로 스크롤되지 않게) */
  .timeline {
    margin-top: var(--space-4);
  }
  /* '구간' 라벨은 자기가 이끄는 칸 쪽에 붙는다(검증 v1 visual-5, 근접): 위(타임라인) 12 > 아래(칸, .fieldrow-snug) 4.
     합(16)은 예전 위 8 + 라벨 아래 8과 같아 DC-49 R49-3 높이 예산이 그대로다 */
  .range {
    margin-top: var(--space-12);
  }
  /* 시작 묶음과 끝 묶음은 좁은 폭에서 두 줄로 접힌다(PVU-5 V23) */
  .groups {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--gap-sibling);
    min-width: 0;
  }
  /* 묶음 안은 감기지 않는다: 칸이 좁아지면 .clock 안에서 칸이 라벨 아래로 가고, `~`는 칸 글자 줄(마지막 기준선)에 붙어 남는다.
     감기게 두면 보이는 라벨이 들어온 뒤(DC-47 ⑦) 아주 크게 320에서 `~`가 혼자 한 줄을 차지했다(M15 리뷰 D3) */
  .group {
    flex: 0 1 auto;
    max-width: 100%;
    display: inline-flex;
    flex-wrap: nowrap;
    align-items: last baseline;
    gap: var(--space-8);
    min-width: 0;
  }
  /* 시작·끝 칸의 보이는 라벨(DC-47 ⑦): 칸 바로 왼쪽 같은 줄(위에 두면 720×520 높이 예산에서 한 줄을 더 먹는다, DC-49) */
  .clock-label {
    flex: none;
    white-space: nowrap;
    color: var(--fg);
    /* 두 라벨 폭을 긴 쪽에 맞춘다(보이지 않는 두 글자를 같은 칸에 겹쳐 둔다): 두 줄로 감겨도 시작·끝 칸 왼쪽 끝이 맞는다 */
    display: inline-grid;
  }
  .clock-label > span {
    grid-area: 1 / 1;
  }
  /* 보이는 라벨은 칸 쪽(끝)에 붙인다: 한 줄일 때 남는 폭이 라벨과 칸 사이가 아니라 앞(`~` 쪽)에 생긴다 */
  .clock-label > span:first-child {
    justify-self: end;
  }
  .clock-sizer {
    visibility: hidden;
  }
  .range-length {
    margin: var(--space-4) 0 0;
    color: var(--fg-muted);
  }
  /* 라벨 + 칸. 좁으면 칸이 라벨 아래 줄로 간다 */
  .clock {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4) var(--space-8);
    min-width: 0;
  }
  /* 줄 바꿈 판정은 min-width 기준(basis 0)이라 5글자 폭으로 한 줄에 들고, 남는 만큼 6글자까지 늘어난다 */
  .clock-input {
    flex: 1 1 0;
    min-width: calc(5 * var(--text-body));
    max-width: calc(6 * var(--text-body));
  }
  /* 구간 오류 알림 위 간격은 카드 알림(.warnings)과 같은 12(검증 v1 visual-4: 4px로 칸에 붙어 한 덩어리로 보였다) */
  .range-error {
    margin-top: var(--space-12);
  }
  .line {
    margin: 0;
  }
  @media (forced-colors: active) {
    .videobox {
      border: 1px solid CanvasText;
    }
    .player {
      /* 강제 색에서는 페이지 색 체계 그대로(MV1 실기 판정 범위를 바꾸지 않는다) */
      color-scheme: inherit;
    }
    /* 실패 알림은 자기 테두리가 있다: 빈 영상 상자 테두리를 겹쳐 그리지 않는다 */
    .videobox.failed {
      border: none;
    }
  }
</style>
