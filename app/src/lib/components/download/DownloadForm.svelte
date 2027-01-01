<script lang="ts">
  // 준비된 다운로드 창의 몸(docs/design/system/patterns.md §6.6, ADR-0807): 고른 값 전부와 목록에 넣는 흐름.
  // 영상을 새로 불러올 때마다 새로 만들어진다(부모가 {#key}). 넣기 직전에 다시 확인한 정보는 `view`만 바꾼다.
  import { onDestroy, onMount, tick, untrack, type Snippet } from 'svelte';
  import * as api from '../../api';
  import type { AppError, OutputCheck, ResolvedDto } from '../../bindings';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { actionLabel, errorCopy, errorTone, recheckStatus, type ActionId } from '../../copy/errors';
  import { copyReport } from '../../report';
  import { t } from '../../copy/ko';
  import { hadLines } from '../../download/hadLines';
  import { cleanName, contentKey, defaultVideoQuality, footerText, hatches, qualityGone, rangeCapable, sameFormat, splitTail } from '../../download/rules';
  import { noticeHelp } from '../../help';
  import { formatEstimate, formatFileSize, sizeBaseOf } from '../../format/bytes';
  import { ariaShortcut, shortcutTitle } from '../../platform';
  import { SEEK_STEP_SECS } from '../../rangeEdit';
  import { zoomKey } from '../../rangeView';
  import {
    BLOCK_REASON_ID,
    CHECK_DEBOUNCE_MS,
    CHECK_ERROR_ID,
    DEFAULT_CHOICES,
    FOOTER_REASON_ID,
    askBypassesBlock,
    askFolderBeforeDownload,
    askStartFolder,
    buildEnqueueRequest,
    canDownload,
    checkKey,
    downloadBlock,
    fileExt,
    footerReasonText,
    kindTone,
    lowSpace,
    notices,
    ownershipBlocks,
    plannedFileName,
    rangeChip,
    rangeSecs,
    savedFileName,
    usesFreeName,
    type AskOutcome,
    type CardChoices,
  } from '../../receive';
  import { firstHourAfter, nextOccurrence } from '../../schedule';
  import { announcer } from '../../stores/announce.svelte';
  import { auth } from '../../stores/auth.svelte';
  import { clock } from '../../stores/clock.svelte';
  import { download } from '../../stores/download.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { library } from '../../stores/library.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { modKey, ui } from '../../stores/ui.svelte';
  import { LOADER_DELAY_MS } from '../../timing';
  import { whenText } from '../../when';
  import ErrorDetails from '../app/ErrorDetails.svelte';
  import OverwriteDialog from '../app/OverwriteDialog.svelte';
  import ConflictNotice from '../receive/ConflictNotice.svelte';
  import OwnershipNotice from '../receive/OwnershipNotice.svelte';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import Notice from '../ui/Notice.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import { editable, isImeKey } from '../ui/focus';
  import HadLines from './HadLines.svelte';
  import NameRow from './NameRow.svelte';
  import { Player } from './player.svelte';
  import RangePanel from './RangePanel.svelte';
  import SettingRows from './SettingRows.svelte';
  import Stage from './Stage.svelte';

  interface Props {
    view: ResolvedDto;
    /** 정리한 제목 */
    title: string;
    /** 제목과 메타 */
    head: Snippet;
    onclose: () => void;
    /** 막혀서 떨어진 초점이 갈 마지막 자리 */
    onfocustitle: () => void;
  }
  let { view, title, head, onclose, onfocustitle }: Props = $props();

  const uid = $props.id();
  const HINT_ID = `${uid}-hint`;
  const store = untrack(() => download.source);
  const key0 = untrack(() => contentKey(view.content));
  const draft = untrack(() => download.draft);
  const first = untrack(() => view.qualities[view.defaultQualityIndex]);

  // ---- 고른 값 ----
  const rangeOn = $derived(download.mode === 'range' && rangeCapable(view));
  let videoId: string | null = $state(untrack(() => view.qualities.find((q) => !q.audioOnly && q.id === draft?.qualityId)?.id ?? defaultVideoQuality(view)));
  /** 화질을 직접 골랐는가. 고르지 않은 화질은 초안에 남기지 않는다 */
  let pickedVideo = $state(untrack(() => !!draft?.qualityId && draft.qualityId === videoId));
  /** 오디오만은 [영상 전체]에서만 쓴다. [구간]에 다녀와도 두 값이 그대로다 */
  let audio = $state(untrack(() => draft?.audio ?? !!first?.audioOnly));
  /** 지난번에 골랐지만 이 영상에 없는 화질의 이름 */
  let gone: string | null = $state(untrack(() => (draft?.qualityId || draft?.audio ? null : qualityGone(view, settings.dto?.lastQualityLabel ?? null))));
  let fileName = $state(untrack(() => draft?.fileName ?? view.suggestedFileName));
  /** null = 설정의 저장 폴더 */
  let folder: string | null = $state(null);
  let when = $state<'now' | 'at'>('now');
  let hour = $state(0);
  let minute = $state(0);
  let choices: CardChoices = $state({ ...DEFAULT_CHOICES });

  const offered = $derived(rangeOn ? view.qualities.filter((q) => !q.audioOnly) : view.qualities);
  const quality = $derived((audio && offered.find((q) => q.audioOnly)) || offered.find((q) => !q.audioOnly && q.id === videoId) || offered[0]);
  const ext = $derived(fileExt(quality));
  /** 저장할 이름. 칸에 적은 그대로가 아니라 정리한 것으로 검사한다: 칸이 닫히며 정리돼도 같은 이름이라 누르던 단추가 막히지 않는다 */
  const name = $derived(cleanName(fileName, ext));
  const tone = $derived(kindTone(view.meta.kind, view.playbackKind));
  const live = $derived(tone === 'live');

  // ---- 막힘 ----
  /** 미리 보기나 다시 확인이 거부해 갱신한 판정 */
  let denied: 'notOwn' | 'unknown' | null = $state(null);
  const ownership = $derived(denied ?? view.ownership);
  const locked = $derived(ownershipBlocks(ownership));
  const watchable = $derived((view.playbackKind === 'progressive' || view.playbackKind === 'liveRewindHls') && !locked);
  let ownershipTitle: string | null = $state(null);
  /** 창이 떠 있는가. 늦게 온 답은 닫힌 창에서 아무 일도 하지 않는다 */
  let alive = true;
  onDestroy(() => (alive = false));

  async function deny(code: AppError['code']) {
    if (!alive) return;
    if (code === 'notOwnContent') denied = 'notOwn';
    else if (code === 'ownershipUnknown') denied = 'unknown';
    else return;
    await tick();
    focusBlocked();
  }

  function lost(): boolean {
    const a = document.activeElement;
    return !a || a === document.body || !a.isConnected;
  }
  /** 꺼진 줄에 있던 초점은 막은 알림의 첫 동작으로 간다 */
  function focusBlocked() {
    const a = document.activeElement;
    if (!lost() && !(a instanceof HTMLElement && a.matches(':disabled'))) return;
    const to = ownerEl?.querySelector<HTMLElement>('button:not([disabled]), a[href]');
    if (to) to.focus();
    else onfocustitle();
  }

  // ---- 미리 보기와 구간 ----
  let panel: RangePanel | null = $state(null);
  const player = new Player({
    view: () => view,
    range: () => rangeOn,
    watchable: () => watchable,
    times: { start: draft?.start ?? '', end: draft?.end ?? '' },
    onchange: () => {},
    ondenied: (code) => void deny(code),
    onallowed: () => (denied = null),
    onfocuslost: () => (rangeOn && panel ? panel.focusField('start') : onfocustitle()),
  });
  $effect(() => {
    if (!watchable) untrack(() => player.session.phase !== 'idle' && player.session.collapse());
  });
  const range = $derived(rangeOn ? player.range : null);
  const undecided = $derived(rangeOn && range === null);
  $effect(() => {
    const { sel } = player;
    download.selection = range && sel ? { start: sel.start, end: sel.end } : null;
  });

  $effect(() => {
    const next = {
      start: player.times.start,
      end: player.times.end,
      qualityId: pickedVideo ? videoId : null,
      audio,
      fileName: name && name !== view.suggestedFileName ? name : null,
    };
    untrack(() => download.saveDraft(key0, next));
  });

  // ---- 받은 것 ----
  const records = $derived(library.byContent(view.content));
  const had = $derived(hadLines(records, (id) => library.fileState(id)));
  const marks = $derived(player.length === null ? [] : hatches(records, jobs.state.jobs.values(), view.content, player.length));

  // ---- 저장 위치 ----
  const folderPath = $derived(folder ?? settings.dto?.effectiveDownloadFolder ?? settings.info?.defaultDownloadFolder ?? '');
  /** 다운로드할 때 묻는 창에서 이번에 고른 폴더 */
  let askPicked: string | null = $state(null);
  let askHeld: string | null = $state(null);
  /** 묻기 전의 폴더. 구간을 넣고 창이 남으면 여기로 돌아간다 */
  let beforeAsk: string | null = null;
  const once = $derived(askHeld !== null && folder === askHeld && askHeld !== (settings.dto?.effectiveDownloadFolder ?? settings.info?.defaultDownloadFolder ?? ''));

  // ---- 이름 검사 ----
  let check: OutputCheck | null = $state(null);
  let checkedKey: string | null = $state(null);
  let checkError: AppError | null = $state<AppError | null>(null);
  let enqueueError: AppError | null = $state<AppError | null>(null);
  /** 오류가 난 그때 네이버 로그인 정보를 보냈는가 */
  let errorSent: boolean | undefined = $state(undefined);
  let recheck = $state(0);
  const key = $derived(checkKey(folder, name, quality?.id ?? '', range));
  const fresh = $derived(check !== null && checkedKey === key);
  /** 마지막에 부탁한 검사. 늦게 온 다른 답은 버린다 */
  let latest = '';

  const checkArgs = (at: string | null) => ({
    folder: at,
    fileName: name,
    content: view.content,
    qualityId: quality.id,
    expectedKind: view.playbackKind,
    ...(range ? { range, durationSecs: view.meta.durationSecs } : {}),
  });

  $effect(() => {
    const k = key;
    void recheck;
    latest = k;
    if (!quality || !name || locked || undecided) {
      untrack(() => {
        check = null;
        checkedKey = null;
      });
      return;
    }
    const args = checkArgs(folder);
    const timer = setTimeout(async () => {
      const sent = settings.cookiesEnabled;
      try {
        const c = await api.checkOutput(args);
        if (latest !== k) return;
        check = c;
        checkedKey = k;
        checkError = null;
      } catch (e) {
        if (latest !== k) return;
        check = null;
        checkedKey = null;
        checkError = e as AppError;
        errorSent = sent;
      }
    }, CHECK_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });

  // 저장될 이름. 검사가 돌아올 때까지는 마지막 꼬리를 둔다
  const saved = $derived(fresh && check ? splitTail(savedFileName(plannedFileName(check, choices), ext), { range: range !== null, numbered: usesFreeName(check, choices), ext }) : null);
  let lastTail = $state('');
  $effect(() => {
    if (saved) lastTail = saved.tail.slice(0, -ext.length);
    else if (undecided) lastTail = '';
  });
  const base = $derived(saved?.base ?? name);
  const tail = $derived(saved?.tail ?? (undecided ? ext : lastTail + ext));

  // ---- 남은 공간 ----
  const sizeBase = $derived(sizeBaseOf(platform.os));
  const spaceFor = (c: OutputCheck) => (live ? null : lowSpace(c, quality?.bandwidth ?? null, rangeSecs(range, view.meta.durationSecs)));
  const short = $derived(fresh && check && !locked ? spaceFor(check) : null);

  // ---- 누를 수 있는가 ----
  let busy = $state(false);
  let asking = $state(false);
  const blocked = $derived(downloadBlock({ ownership, fileName: name, check: fresh ? check : null, choices }));
  const ready = $derived(!!quality && !undecided && canDownload({ fileName: name, check, checkedKey, currentKey: key, busy, ownership, choices }));
  /** 다른 폴더를 고르면 풀리는 막힘: 폴더를 묻는 설정이면 누를 수 있다 */
  const askable = $derived(!!settings.dto?.askDownloadFolder && !!quality && !busy && !undecided && fresh && blocked !== null && askBypassesBlock(blocked));
  const checkFailed = $derived(!ready && !!checkError && !enqueueError);
  const pending = $derived(!ready && !blocked && !undecided && !checkFailed && !!quality && ((busy && !asking) || !fresh));
  let checking = $state(false);
  $effect(() => {
    if (!pending) {
      checking = false;
      return;
    }
    const timer = setTimeout(() => (checking = true), LOADER_DELAY_MS);
    return () => clearTimeout(timer);
  });

  // ---- 오류 ----
  const shownError: AppError | null = $derived<AppError | null>(enqueueError ?? checkError);
  const errCopy = $derived(
    shownError
      ? errorCopy(shownError, {
          place: 'resolve',
          cookiesEnabled: settings.cookiesEnabled,
          naverCookiesSaved: settings.naverCookiesSaved,
          cookiesAtFailure: errorSent,
          delegatedCount: auth.status?.delegatedChannels.length ?? 0,
        })
      : null,
  );
  const reported = new CopiedLabel();
  onDestroy(() => reported.dispose());
  $effect(() => {
    void shownError;
    untrack(() => reported.reset());
  });
  const errActions = $derived(
    (errCopy?.actions ?? [])
      .filter((a) => a !== 'close')
      .map((a) => ({
        id: a,
        label: actionLabel(a),
        ...(a === 'copyReport' ? { copied: reported.on } : {}),
        ...(a === 'recheck' ? { loading: store.rechecking, status: locked ? null : recheckStatus(store.recheckFailure) } : {}),
        onclick: () => act(a),
      })),
  );

  function act(a: ActionId) {
    const err = shownError;
    if (!err) return;
    switch (a) {
      case 'retry':
        if (enqueueError) {
          enqueueError = null;
          if (pending) waiting = true;
          else void go();
        } else {
          checkError = null;
          recheck += 1;
        }
        break;
      case 'recheck':
        void store.recheck();
        break;
      case 'reresolve':
        void store.reload();
        break;
      case 'changeFolder':
        void pickFolder();
        break;
      case 'copyReport':
        void copyReport(err, settings.info).then((ok) => ok && reported.flash());
        break;
      case 'showInList':
        if (err.payload?.type === 'duplicateOutput') download.close({ job: err.payload.jobId });
        break;
      case 'login':
        void auth.login();
        break;
      case 'openCookieSettings':
      case 'reenterCookies':
      case 'enableCookies':
        download.close({ quiet: true });
        ui.goSettings({ cookies: a === 'enableCookies' ? 'switch' : true });
        break;
    }
  }

  // ---- 바닥 글 ----
  let lastRange = $state('');
  const reason = $derived(
    ready || undecided || !(blocked || checkFailed) ? null : footerReasonText(blocked, { ownership: ownershipTitle, checkError: checkFailed ? (errCopy?.title ?? null) : null }),
  );
  /** 막은 까닭을 말하는 글의 id */
  const reasonId = $derived(reason ? (blocked ? BLOCK_REASON_ID[blocked] : CHECK_ERROR_ID) : null);
  /** 그 글이 지금 다 보인다: 바닥에 겹쳐 적지 않는다. 스크롤에 가려지면 바닥이 말한다 */
  let reasonSeen = $state(true);
  const status = $derived(
    reason && reasonSeen
      ? null
      : footerText({
          reason,
          checking,
          startsAt: when === 'at' && !live ? t('schedule.startsAt', { when: whenText(nextOccurrence(hour, minute, clock.now), clock.now) }) : null,
          added: download.enqueuedCount > 0 && lastRange ? t('download.addedStatus', { n: download.enqueuedCount, range: lastRange }) : null,
        }),
  );
  const goLabel = $derived(live ? t('card.live.start') : when === 'at' ? t('card.schedule') : rangeOn ? t('download.startRange') : t('card.download'));

  // ---- 스크롤 ----
  let sideEl: HTMLElement | null = $state(null);
  let footEl: HTMLElement | null = $state(null);
  /** 단추 줄 아래로 내용이 더 있다 */
  let more = $state(false);

  function look() {
    if (!sideEl || !footEl) return;
    const top = Math.max(sideEl.getBoundingClientRect().top, sideEl.parentElement!.getBoundingClientRect().top);
    const edge = footEl.getBoundingClientRect().top + 1;
    more = [...sideEl.children].some((el) => el.getBoundingClientRect().bottom > edge);
    const why = reasonId && document.getElementById(reasonId)?.getBoundingClientRect();
    reasonSeen = !!why && why.top >= top - 1 && why.bottom <= edge;
  }
  $effect(() => {
    void reasonId;
    untrack(look);
  });
  /** 사람이 이 창에서 무엇이든 눌렀거나 쳤다. 그 전에 생긴 알림은 따라가지 않는다: 열린 창은 영상 제목부터 보인다 */
  let acted = false;
  const markActed = () => (acted = true);

  /** 스크롤·크기·내용이 바뀌면 다시 본다. 두 칸이면 오른쪽 칸이, 한 칸이면 창이 스크롤된다 */
  function watchScroll(side: HTMLElement) {
    const root = side.parentElement!;
    const mutations = new MutationObserver(look);
    mutations.observe(side, { childList: true, subtree: true, characterData: true });
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look);
    sizes?.observe(root);
    sizes?.observe(side);
    root.addEventListener('scroll', look, true);
    for (const type of ['click', 'input']) side.addEventListener(type, markActed, true);
    return () => {
      mutations.disconnect();
      sizes?.disconnect();
      root.removeEventListener('scroll', look, true);
      for (const type of ['click', 'input']) side.removeEventListener(type, markActed, true);
    };
  }

  /** 알림과, 지우는 쪽을 골라 늘어난 글이 보이게 스크롤한다. 초점은 옮기지 않고, 초점이 있는 칸은 화면에 남긴다 */
  function reveal() {
    if (!noticesEl?.querySelector('.notice')) return;
    noticesEl.scrollIntoView?.({ block: 'nearest' });
    if (choices.existing === 'overwrite' || choices.partialOtherFresh) [...noticesEl.querySelectorAll('.notice-details')].at(-1)?.scrollIntoView?.({ block: 'nearest' });
    const at = document.activeElement;
    if (at instanceof HTMLElement && at.tabIndex >= 0 && sideEl?.contains(at)) at.scrollIntoView?.({ block: 'nearest' });
    look();
  }
  // 알림이 새로 생겼거나 고른 쪽이 바뀌었다. 지우는 쪽을 골라 둔 채 다시 열었으면 처음에도 되돌릴 수 없다는 글까지 보인다
  $effect(() => {
    const erases = choices.existing === 'overwrite' || choices.partialOtherFresh;
    // acted는 반응형이 아니다: 알림 쪽을 먼저 읽어야 나중에 생긴 알림에도 다시 돈다
    const shown = !!shownError || !!(fresh && check && !locked);
    if (shown && (acted || erases)) untrack(reveal);
  });

  // ---- 바꾸기 ----
  function pickQuality(id: string) {
    download.settle();
    gone = null;
    audio = !!view.qualities.find((q) => q.id === id)?.audioOnly;
    if (audio) return;
    videoId = id;
    pickedVideo = true;
  }

  async function pickFolder() {
    let picked: string | null;
    try {
      picked = await api.pickFolder(folderPath || undefined);
    } catch (e) {
      checkError = e as AppError;
      errorSent = settings.cookiesEnabled;
      return;
    }
    if (!picked) return;
    download.settle();
    folder = picked;
    askHeld = null;
    enqueueError = null;
    void settings.patch({ downloadFolder: picked }, 'outside');
  }

  function pickWhen(next: 'now' | 'at') {
    download.settle();
    when = next;
    if (next === 'at') ({ hour, minute } = firstHourAfter(Date.now()));
  }

  // ---- 넣기 ----
  let goEl: HTMLButtonElement | null = $state(null);
  let ownerEl: HTMLElement | null = $state(null);
  let noticesEl: HTMLElement | null = $state(null);
  let nameRow: NameRow | null = $state(null);
  let overwrite = $state(false);
  /** 형식이 바뀌어 구간을 쓸 수 없게 됐다. 정해 두었던 구간의 글 */
  let changed: { kept: string | null } | null = $state(null);
  /** 안내가 보이게 하고 누른 단추로 초점을 돌려준다 */
  async function halt(byKey: boolean, show = true) {
    await tick();
    goEl?.focus({ preventScroll: true, focusVisible: byKey } as FocusOptions);
    if (show) reveal();
  }

  /** 치지직이 영상을 다시 만들면 받는 방식과 화질이 바뀐다. 넣기 직전에 다시 확인하고, 달라져 고를 것이 생기면 멈춘다 */
  async function verify(byKey: boolean): Promise<boolean> {
    const before = check;
    if (view.content.kind !== 'video' || !before) return true;
    const old = { view, quality, plan: plan(before), range };
    let next: ResolvedDto;
    busy = true;
    try {
      next = await api.resolve(view.url);
    } catch (e) {
      busy = false;
      const { code } = e as AppError;
      if (code !== 'notOwnContent' && code !== 'ownershipUnknown') return alive;
      await deny(code);
      return false;
    }
    busy = false;
    if (!alive || download.source !== store || download.target?.key !== key0) return false;
    if (ownershipBlocks(next.ownership)) {
      await deny(next.ownership === 'notOwn' ? 'notOwnContent' : 'ownershipUnknown');
      return false;
    }
    if (sameFormat(old.view, next, old.quality.id)) return true;

    let stop = false;
    if (rangeCapable(old.view) && !rangeCapable(next)) {
      changed = { kept: old.range ? rangeChip(old.range) : null };
      stop = rangeOn;
      download.setMode('whole');
    }
    store.replace(next);
    const same = next.qualities.find((q) => q.audioOnly === old.quality.audioOnly && q.label === old.quality.label);
    if (!same) {
      gone = old.quality.audioOnly ? null : old.quality.label;
      audio = false;
      pickedVideo = false;
      videoId = defaultVideoQuality({ qualities: next.qualities, defaultQualityIndex: -1 });
      stop = true;
    } else if (!same.audioOnly) videoId = same.id;
    if (stop) {
      await halt(byKey);
      return false;
    }
    let after: OutputCheck;
    busy = true;
    try {
      after = await api.checkOutput(checkArgs(folder));
    } catch (e) {
      checkError = e as AppError;
      errorSent = settings.cookiesEnabled;
      await halt(byKey);
      return false;
    } finally {
      busy = false;
    }
    if (!alive) return false;
    check = after;
    checkedKey = key;
    if (plan(after) === old.plan) return true;
    await halt(byKey);
    return false;
  }
  /** 이 검사로 무엇을 보이고 어떤 이름으로 저장하는가 */
  const plan = (c: OutputCheck) => JSON.stringify([notices(c, choices), plannedFileName(c, choices)]);

  async function go(byKey = false) {
    if (!quality || busy || asking) return;
    if (undecided) {
      if (byKey) panel?.focusField(player.say() ?? 'start');
      return;
    }
    if (!check || !(ready || askable)) return;
    if (!(await verify(byKey))) return;
    // 다시 확인하는 사이 화질이나 이름을 바꿨다: 그 검사가 온 뒤 이어진다
    if (!ready && pending) {
      waiting = true;
      return;
    }
    if (settings.dto?.askDownloadFolder) await askThenGo(byKey);
    else proceed();
  }

  function proceed() {
    if (check?.exists && choices.existing === 'overwrite' && !usesFreeName(check, choices)) overwrite = true;
    else void enqueueNow();
  }

  async function enqueueNow() {
    if (ready && check) await submit(folder, check, choices);
  }

  /** 다운로드할 때마다 폴더를 묻는 설정. 고른 폴더는 이번에만 쓰고, 그 폴더에 새 안내가 있으면 멈춘다 */
  async function askThenGo(byKey: boolean) {
    const before = check;
    if (!before) return;
    asking = true;
    busy = true;
    let out: AskOutcome;
    try {
      out = await askFolderBeforeDownload({
        start: askStartFolder(askPicked, settings.dto?.lastAskFolder ?? null, folderPath),
        cardFolder: folderPath,
        before,
        choices,
        pick: (initial) => api.pickFolder(initial, t('pickFolder.askTitle')),
        recheck: (f) => api.checkOutput(checkArgs(f)),
        warns: (c) => spaceFor(c) !== null,
      });
    } catch (e) {
      if (!alive) return;
      checkError = e as AppError;
      errorSent = settings.cookiesEnabled;
      return halt(byKey);
    } finally {
      asking = false;
      busy = false;
    }
    if (!alive) return;
    if (out.kind === 'cancelled') return halt(byKey, false);
    askPicked = out.folder;
    void settings.patch({ lastAskFolder: out.folder }, 'outside');
    if (out.kind === 'same') return ready ? proceed() : halt(byKey, false);
    if (askHeld === null) beforeAsk = folder;
    folder = out.folder;
    askHeld = out.folder;
    enqueueError = null;
    choices = { ...DEFAULT_CHOICES };
    if (out.kind === 'checkFailed') {
      check = null;
      checkedKey = null;
      checkError = out.error as AppError;
      errorSent = settings.cookiesEnabled;
      return halt(byKey);
    }
    check = out.check;
    checkedKey = key;
    checkError = null;
    if (out.kind === 'go') await submit(out.folder, out.check, choices);
    else await halt(byKey);
  }

  async function submit(f: string | null, c: OutputCheck, ch: CardChoices) {
    busy = true;
    enqueueError = null;
    const sent = settings.cookiesEnabled;
    const mode = rangeOn ? 'range' : 'whole';
    const text = range ? rangeChip(range) : '';
    try {
      // 다음 그 시각은 넣는 순간에 정한다: 묻는 창이 오래 열려 있었어도 지난 시각이 되지 않는다
      const at = when === 'at' && !live ? { scheduledAt: nextOccurrence(hour, minute, Date.now()) } : {};
      await api.enqueue({ ...buildEnqueueRequest(view, quality, f, c, ch, range), ...at });
    } catch (e) {
      if (!alive) return void toasts.push(errorCopy(e as AppError, { place: 'other' }).title, 'danger');
      enqueueError = e as AppError;
      errorSent = sent;
      checkedKey = null;
      recheck += 1;
      return;
    } finally {
      busy = false;
      overwrite = false;
    }
    void settings.refresh();
    if (!alive) {
      // 넣는 사이 창을 닫았다: 목록에는 들어갔으니 알린다
      toasts.push(t('card.added'), 'success');
      download.forget(key0);
      return;
    }
    if (mode === 'whole') {
      toasts.push(t('card.added'), 'success');
      download.added('whole');
      return;
    }
    announcer.say(t('card.added'));
    download.added('range');
    lastRange = text;
    when = 'now';
    if (askHeld !== null) {
      folder = beforeAsk;
      askHeld = null;
    }
    choices = { ...DEFAULT_CHOICES };
    changed = null;
    player.clear();
    await tick();
    panel?.focusField('start');
  }

  let kept = false;
  function keepFile() {
    kept = true;
    overwrite = false;
  }
  /** 확인 창이 다 내려간 뒤: 돌아온 초점이 창 안의 칸이면 두고, 아니면 누른 단추로 */
  function afterOverwrite() {
    if (!kept) return;
    kept = false;
    const a = document.activeElement;
    void halt(false).then(() => a instanceof HTMLElement && a.isConnected && a.tabIndex >= 0 && a !== document.body && a.focus({ preventScroll: true }));
  }

  // ---- 키 ----
  /** 이름을 막 고쳐 아직 검사가 안 왔을 때 누른 Mod+Enter는 답이 온 뒤 이어진다 */
  let waiting = $state(false);
  $effect(() => {
    if (!waiting || pending) return;
    waiting = false;
    if (ready || askable) untrack(() => void go(true));
  });

  /** Esc가 창보다 먼저 닫을 것이 있었으면 참 */
  export function escape(): boolean {
    return player.cancelDrag() || (nameRow?.revert() ?? false);
  }

  function onkeydown(e: KeyboardEvent) {
    // 창 위에 다른 창(닫기 확인·약관)이 떠 있으면 그 창의 키다
    if (isImeKey(e) || overwrite || goEl?.closest('[inert]')) return;
    if (e.key === 'Enter' && modKey(e)) {
      if (e.repeat || e.defaultPrevented) return;
      e.preventDefault();
      if (nameRow && !nameRow.save(true)) return;
      // 넣는 중에 겹쳐 누른 것은 버린다: 멈추고 물을 것이 생겼는데 저절로 넘어가면 안 된다
      if (busy) return;
      if (pending) waiting = true;
      else void go(true);
      return;
    }
    if (!rangeOn || locked || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (!(e.target instanceof Element) || editable(e.target) || player.dragging) return;
    if (e.code === 'KeyI' || e.code === 'KeyO') {
      if (e.shiftKey || e.repeat) return;
      e.preventDefault();
      player.mark(e.code === 'KeyI' ? 'start' : 'end');
      return;
    }
    // 오른쪽의 단추와 고르는 칸도 이 키들을 쓴다
    if (!e.target.closest('.download-stage')) return;
    const zoom = zoomKey(e.key);
    if (zoom) {
      e.preventDefault();
      player.zoom(zoom);
      return;
    }
    if (e.shiftKey || player.nativeOnly) return;
    if (e.key === ' ') {
      if (e.target.closest('button')) return;
      e.preventDefault();
      if (!e.repeat) player.togglePlay();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      player.stepBy(e.key === 'ArrowLeft' ? -SEEK_STEP_SECS : SEEK_STEP_SECS);
    }
  }

  onMount(() => announcer.say(t('a11y.resolved', { title })));
</script>

<svelte:window {onkeydown} />

<div class="download-stage" tabindex="-1" data-focus-container>
  <Stage
    {title}
    thumb={view.thumb ?? download.preview?.thumb ?? null}
    durationSecs={live ? null : view.meta.durationSecs}
    range={rangeOn}
    player={watchable ? player : null}
    {view}
    {store}
  />
  {#if rangeOn}<RangePanel bind:this={panel} {player} {marks} hintId={HINT_ID} />{/if}
</div>

<div class="download-side" bind:this={sideEl} {@attach watchScroll}>
  {@render head()}
  <HadLines lines={had} />
  {#if ownership === 'adminOverride' || locked}
    <div class="ownership" bind:this={ownerEl}>
      <OwnershipNotice
        {ownership}
        channelName={view.meta.channelName}
        channelId={view.meta.channelId}
        {live}
        channelKnown={!!view.meta.channelId}
        bind:title={ownershipTitle}
        onsame={() => (denied = null)}
        {store}
      />
    </div>
  {/if}

  {#if changed}
    <div class="download-plain" data-tone="warning" role="status">
      <Icon name="triangle-alert" size="sm" />
      <span>
        {t('download.changed')}
        {#if changed.kept}<span class="kept num">{t('download.kept', { range: changed.kept })}</span>{/if}
      </span>
    </div>
  {:else if live}
    {#if !locked}<Notice variant="inline" tone="info">{t('card.live.body')}</Notice>{/if}
  {:else if rangeCapable(view)}
    <Segmented
      label={t('download.part.label')}
      value={download.mode}
      options={[
        { id: 'whole', label: t('download.whole'), disabled: locked },
        { id: 'range', label: t('range.label'), disabled: locked, guide: 'range' },
      ]}
      onchange={(id) => download.setMode(id === 'range' ? 'range' : 'whole')}
    />
  {:else}
    <p class="download-plain">{t('download.wholeOnly')}</p>
  {/if}

  <SettingRows
    qualities={offered}
    quality={quality?.id ?? ''}
    onquality={pickQuality}
    secs={rangeSecs(range, view.meta.durationSecs)}
    {gone}
    folder={folderPath}
    {once}
    onfolder={() => void pickFolder()}
    {live}
    {when}
    onwhen={pickWhen}
    bind:hour
    bind:minute
    disabled={locked}
  >
    <NameRow bind:this={nameRow} bind:value={fileName} original={view.suggestedFileName} {base} {tail} {ext} changes={fresh ? (check?.nameChanges ?? []) : []} disabled={locked} />
  </SettingRows>

  <div class="notices" bind:this={noticesEl}>
    {#if fresh && check && !locked}<ConflictNotice {check} bind:choices onshowinlist={() => check?.duplicateJobId != null && download.close({ job: check.duplicateJobId })} />{/if}
    {#if short}
      <Notice variant="inline" tone="warning" title={t('lowSpace.title')}>
        <p class="line num">{t('lowSpace.need', { size: formatEstimate(short.need, sizeBase) })}</p>
        <p class="line num">{t('lowSpace.free', { size: formatFileSize(short.free, sizeBase) })}</p>
      </Notice>
    {/if}
    {#if errCopy && shownError}
      <Notice
        titleId={enqueueError ? undefined : CHECK_ERROR_ID}
        variant="inline"
        tone={errorTone(shownError.code)}
        title={errCopy.title}
        actions={errActions}
        help={noticeHelp(errCopy.helpId)}
        details={errCopy.detail ? errorDetails : undefined}
      >
        {#if errCopy.body}<p class="line">{errCopy.body}</p>{/if}
      </Notice>
    {/if}
  </div>

</div>

<div class="download-foot" data-more={more ? '' : undefined} bind:this={footEl}>
  <p id={FOOTER_REASON_ID} class="download-status" role="status">{status ?? ''}</p>
  <Button data-keep="close" onclick={onclose}>{download.enqueuedCount > 0 ? t('common.close') : t('common.cancel')}</Button>
  <Button
    variant="primary"
    bind:el={goEl}
    loading={busy && !asking}
    aria-disabled={ready || askable || busy ? undefined : 'true'}
    aria-describedby={undecided ? HINT_ID : reasonId && reasonSeen ? reasonId : status ? FOOTER_REASON_ID : undefined}
    title={shortcutTitle(platform.os, 'submit', goLabel)}
    aria-keyshortcuts={ariaShortcut(platform.os, 'submit')}
    onclick={(e) => void go(e.detail === 0)}>{goLabel}</Button
  >
</div>

{#snippet errorDetails()}<ErrorDetails detail={errCopy?.detail ?? ''} />{/snippet}

<OverwriteDialog
  open={overwrite}
  name={check ? savedFileName(check.fileName, ext) : ''}
  {busy}
  onconfirm={() => void enqueueNow()}
  onclose={keepFile}
  onclosed={afterOverwrite}
/>

<style>
  .kept {
    display: block;
    color: var(--fg-muted);
  }
  .notices {
    display: grid;
    flex: none;
    gap: var(--space-8);
  }
  .notices:empty {
    display: none;
  }
  .line {
    margin: 0;
  }
</style>
