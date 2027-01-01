<script lang="ts">
  // 다운로드 목록 행(docs/design/system/patterns.md §3.2·§10.3·§14.3). `job`과 `progress`로 그리고(남은 양 다시 맞춤 중인지와 다시 줄 세우는 중인지만 전역 `jobs` 스토어에서 읽는다: 갤러리·단독 렌더에서는 둘 다 꺼진다), 동작은 전부 `onaction`으로 올린다.
  // 확인란 | 그림 | 제목·메타·막대·상태·본문 | 동작 하나 + [⋯](ADR-0812). 나머지 동작은 [⋯] 안에 있다.
  // 상태는 막대 색 + 글자로 말하고 문제는 아이콘을 더한다(색만으로 말하지 않는다).
  import type { JobDto, ProgressDto } from '../../bindings';
  import { t } from '../../copy/ko';
  import { sizeBaseOf } from '../../format/bytes';
  import {
    barView,
    blockCopyKey,
    bodyLine,
    cancelLabel,
    failedCopy,
    jobActionLabel,
    jobActionTone,
    MENU_DESTRUCTIVE,
    REQUEUE_ACTIONS,
    jobButtons,
    isWaitingNetwork,
    jobSpeech,
    qualityParts,
    PART_SEP,
    statusLine,
    statusParts,
    statusWord,
    type JobAction,
    type JobBlock,
  } from '../../jobs';
  import { fileDrag, type DragOut } from '../../fileDrag';
  import { noticeHelp } from '../../help';
  import { jobs } from '../../stores/jobs.svelte';
  import { kindTone } from '../../receive';
  import { auth } from '../../stores/auth.svelte';
  import { channels } from '../../stores/channels.svelte';
  import { platform } from '../../stores/platform.svelte';
  import { ETA_REFRESH_MS } from '../../timing';
  import CopyLabel from '../app/CopyLabel.svelte';
  import Badge from '../ui/Badge.svelte';
  import Button from '../ui/Button.svelte';
  import Checkbox from '../ui/Checkbox.svelte';
  import { isImeKey } from '../ui/focus';
  import Link from '../ui/Link.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Menu from '../ui/Menu.svelte';
  import Notice from '../ui/Notice.svelte';
  import { keepSepWithPrev } from '../../format/display';
  import ProgressBar from '../ui/ProgressBar.svelte';
  import Thumb from '../ui/Thumb.svelte';

  interface Props {
    /** 완료한 줄을 창 밖으로 끌면 */
    ondragout?: DragOut;
    /** 이 줄을 끌면 함께 나가는 파일 수 */
    dragCount?: number;
    job: JobDto;
    progress: ProgressDto | null;
    /** 이 작업이 지금까지 보인 가장 큰 퍼센트(P-4). 스토어가 작업별로 기억한다 */
    floor: number;
    /** 대기 줄에서 앞에 선 수 */
    ahead: number;
    runStartedAt: number | null;
    /** 연결 대기에 들어온 것을 처음 본 시각(ms). 없으면 대기 중이 아니다 */
    waitingSince?: number | null;
    /** 연결 대기에서 막 풀려 회복 줄을 보이는 동안 */
    recovered?: boolean;
    cookiesEnabled: boolean;
    /** 네이버 로그인 정보가 저장돼 있는가(오류 문구의 "켜면 받을 수 있어요" 갈래) */
    naverCookiesSaved?: boolean;
    /** 실패했을 때 쿠키를 보냈는가(없으면 지금 설정). 꺼진 채 실패한 행이 켠 뒤 '만료됐어요'로 바뀌지 않게 한다 */
    cookiesAtFailure?: boolean;
    /** 이어받기를 셸이 거부할 작업이면 이유(A5). 안내를 보이고 이어받기 계열 버튼을 뺀다 */
    block: JobBlock | null;
    highlighted: boolean;
    /** roving tabindex: 목록에서 하나만 0 */
    tabbable: boolean;
    /** 이 행의 [문제 보고용 정보 복사]가 막 성공했다: 주 단추 라벨이 '복사했어요'다(DC-16 T16.2) */
    reportCopied?: boolean;
    /** 고를 수 있는가. null이면 목록에 고를 것이 없어 확인란 자리도 없다 */
    pickable?: boolean | null;
    picked?: boolean;
    onpick?: (on: boolean, range: boolean) => void;
    onaction: (a: JobAction) => void;
    onkeydown: (e: KeyboardEvent) => void;
    onfocus: () => void;
    /**
     * 행 안을 눌렀다: 포커스와 상관없이 이 행을 현재 행(tabindex 0)으로 삼는다. macOS WebKit은 누른 `<button>`에 포커스를 주지 않아
     * focusin이 나지 않는다(M8 리뷰 D4, DC-59)
     */
    onpointer?: () => void;
    el?: HTMLElement | null;
  }

  let {
    job,
    progress,
    floor,
    ahead,
    runStartedAt,
    waitingSince = null,
    recovered = false,
    cookiesEnabled,
    naverCookiesSaved = false,
    cookiesAtFailure,
    block,
    highlighted,
    tabbable,
    reportCopied = false,
    pickable = null,
    picked = false,
    onpick,
    dragCount = 1,
    onaction,
    onkeydown,
    onfocus,
    onpointer,
    ondragout,
    el = $bindable(null),
  }: Props = $props();

  /** 이보다 긴 단추 이름은 아래 줄로 내린다(글자 수) */
  const LONG_LABEL = 9;

  const uid = $props.id();
  const tone = $derived(kindTone(job.kind, job.playbackKind));
  const bar = $derived(barView(job, progress, floor));
  const waiting = $derived(isWaitingNetwork(job, progress));
  // 연결 대기 중에는 진행률 이벤트가 없어도 경과 시간(`{elapsed}째`)이 흐른다: 대기 중일 때만 1초 시계를 켠다
  let now = $state(Date.now());
  $effect(() => {
    if (!waiting) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), ETA_REFRESH_MS);
    return () => clearInterval(timer);
  });
  const base = $derived(sizeBaseOf(platform.os));
  // 남은 양 다시 맞춤 중이면 크기 글은 받은 양 한 값만이다(DC-19 ⑥)
  const calibrating = $derived(jobs.state.calib.has(job.id));
  const parts = $derived(
    statusParts(job, progress, { ahead, runStartedAt, base, waitingSince, now: waiting ? now : undefined, calibrating }),
  );
  /**
   * 제목이 실제로 잘렸는가(DC-56 R56-2): 기본 배율에서 2줄 말줄임이 걸렸을 때만 포인터 툴팁과 [⋯] › [제목 전체 보기]가 있다.
   * 창·글자 크기가 바뀌면 다시 잰다(글자 크게·아주 크게는 줄 제한이 없어 잘리지 않는다)
   */
  let titleTruncated = $state(false);
  function measureTitle(el: HTMLElement) {
    // 툴팁(title)은 잘렸을 때만 DOM에 직접 단다(clipTitle과 같은 규칙: 포인터 편의뿐, 글은 이미 화면·접근 이름에 있다)
    const check = () => {
      titleTruncated = el.scrollHeight > el.clientHeight + 1;
      if (titleTruncated) el.setAttribute('title', el.textContent?.trim() ?? '');
      else el.removeAttribute('title');
    };
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }
  const buttons = $derived(
    jobButtons(job, progress, cookiesEnabled, block, naverCookiesSaved, cookiesAtFailure, titleTruncated),
  );
  /** 완료 행의 폴더는 아이콘 단추다. 여는 길이 하나뿐인 파일 없음 행도 같은 자리에 같은 모양으로 둔다 */
  const folder = $derived(job.status === 'completed' && buttons.primary.includes('openFolder'));
  /** 글자 단추로 보일 하나: 그 상태에서 먼저 할 일, 할 일이 없으면 [취소] */
  const main = $derived(buttons.primary.find((a) => !(folder && a === 'openFolder') && a !== 'recordAgain') ?? buttons.primary.find((a) => a === 'recordAgain') ?? (buttons.exit === 'cancel' ? 'cancel' : null));
  /** 긴 이름의 단추는 제목 칸을 좁히지 않게 내용 아래 줄에 둔다 */
  const long = $derived(main !== null && main !== 'cancel' && jobActionLabel(main, platform.os).length > LONG_LABEL);
  // 잘림이 풀리면 펼친 전체 제목도 걷는다(메뉴에 닫을 길이 없어진다)
  $effect(() => {
    if (!titleTruncated) titleOpen = false;
  });
  /** 다시 줄 세우는 중(DF-X16): 그 단추는 눌린 채 막힌다 */
  const requeuing = $derived(jobs.requeuing.has(job.id));
  // notOwnContent 제목은 맡은 채널 수로 넓어진다(카드와 같은 규칙, content.md §15.2)
  const err = $derived(
    job.status === 'failed' ? failedCopy(job, cookiesEnabled, auth.status?.delegatedChannels.length ?? 0, naverCookiesSaved, cookiesAtFailure) : null,
  );
  const body = $derived(bodyLine(job, progress, { base, recovered }));
  const missing = $derived(job.status === 'completed' && job.missing);
  const drag = $derived(fileDrag(job.status === 'completed' && !job.missing && ondragout ? ondragout : null, job.title, dragCount));
  // 행 접근 이름(patterns.md §14.3, content.md §10): `‘제목’: 상태`. 상태 줄 전체가 아니라 **바뀌지 않는 조각**만 쓴다.
  // 상태 줄의 속도·남은 시간(`runningLine`)·상대 시각(`whenText`)은 매초 바뀌어 포커스 둔 행의 이름이 계속 바뀐다(K6, ADR-0033).
  // 퍼센트도 넣지 않는다: 진행 퍼센트는 행 안 progressbar(`aria-valuenow` = 화면 `.job-pct`)가 맡는다(UI 개편 DC-57)
  const rowStatus = $derived(err ? err.title : missing ? t('job.completedMissing') : statusWord(job, progress));
  const rowLabel = $derived(jobSpeech(job.title, rowStatus, null));
  // roving(DC-59): 탭 정지는 현재 행(article) + 그 행 안의 단추들뿐이다. 다른 행의 단추·[⋯]는 -1
  const innerTab = $derived(tabbable ? undefined : -1);
  /** 제목 전체 보기(행 아래 인라인 펼침). 잘린 제목에 키보드·터치로 닿는 길이다 */
  let titleOpen = $state(false);
  /** 오류 원문(L1 "자세히", 행 아래 인라인 펼침). 재시도로 실패를 벗어나면 err가 null이라 사라진다 */
  let detailOpen = $state(false);
  // 실패를 벗어나면(재시도 등) 접는다: 다시 실패했을 때 새 원문이 열린 채 나오지 않게 한다
  $effect(() => {
    if (!err) detailOpen = false;
  });

  // 메뉴 항목: 글자 단추로 나가지 못한 동작 → 보기 → 복사 → 구분선 → 지우는 동작(DC-52 ⑤·⑥). [처음부터 다시 다운로드]만 danger(⑦)
  const menuActions = $derived([
    ...buttons.primary.filter((a) => a !== main && !(folder && a === 'openFolder')),
    ...buttons.menu,
    ...(buttons.exit !== null && buttons.exit !== main ? [buttons.exit] : []),
  ]);
  const menuItems = $derived(
    menuActions.map((a) => ({
      id: a,
      label: a === 'cancel' ? cancelLabel(job, progress).label : jobActionLabel(a, platform.os),
      tone: jobActionTone(a),
      separated: a === 'cancel' || a === 'remove' || MENU_DESTRUCTIVE.includes(a),
      disabled: REQUEUE_ACTIONS.includes(a) && requeuing,
      onclick: () =>
        a === 'showTitle' ? (titleOpen = !titleOpen) : a === 'showDetail' ? (detailOpen = !detailOpen) : onaction(a),
    })),
  );

  // IME 조합 중의 키는 항목이 받지 않는다(DX6). 안쪽 버튼·메뉴의 키는 목록이 걸러 낸다
  function handleKeydown(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    onkeydown(e);
  }
  /** 구간·오디오만처럼 전체와 다르게 받은 것만 적는다: 같은 영상을 여러 번 받은 행을 가른다 */
  const cut = $derived(job.range || job.audioOnly ? qualityParts(job) : null);
  const otherChannel = $derived(!!job.channelName && job.channelId !== null && job.channelId !== channels.current?.channelId);
  const live = $derived(job.playbackKind === 'live');
</script>

{#snippet statusText(text: string)}
  <!-- 조각 구분 가운뎃점을 앞 조각에 붙여 그린다(감길 때 줄 앞에 오지 않게, UI 개편 MG1) -->
  <span class="job-status num">{keepSepWithPrev(text)}</span>
{/snippet}

<!-- 항목은 버튼이 아니라 키보드 이동 대상이다(roving tabindex: 위·아래·Space·Enter·Delete).
     포커스 모드 role(listbox·grid)을 쓰지 않는다(ADR-0071, UI 개편 DC-59): 행 안에 버튼이 있어 listbox는 axe nested-interactive 위반이고,
     grid는 2차원 방향키를 기대하게 하는데 열이 맞지 않는다. 탭 정지는 현재 행 + 그 행 안 단추들, ↑↓·Home·End는 행 안 단추에서도 이웃 행으로.
     비대화형 요소의 tabindex·keydown 경고는 그래서 끈다. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<article
  bind:this={el}
  class={[
    'item',
    'job-item',
    {
      new: highlighted,
      failed: job.status === 'failed',
      picked: picked && pickable,
      wide: !!bar || !!err || !!body || !!block || missing,
    },
  ]}
  data-job-id={job.id}
  data-status={job.status}
  data-playback={job.playbackKind}
  aria-label={rowLabel}
  aria-describedby={block ? `${uid}-blocked` : undefined}
  tabindex={tabbable ? 0 : -1}
  onkeydown={handleKeydown}
  onfocusin={onfocus}
  onpointerdown={onpointer}
  {@attach drag}
>
  {#if pickable !== null}
    <span class="job-check">{#if pickable}<Checkbox variant="bare" label={job.title} value={picked} tabindex={innerTab} onchange={onpick} />{/if}</span>
  {/if}
  <div class="job-thumb"><Thumb src={job.thumb} kind={live ? 'video' : 'image'} /></div>
  <!-- 제목은 잘렸을 때만 포인터 툴팁이 전체 제목이다(R56-2) -->
  <div class="job-head"><span class="job-title clamp-2" {@attach measureTitle}>{job.title}</span></div>
  {#if live || otherChannel || cut}
    <!-- 메타 줄: 보고 있는 채널의 전체 영상이면 없다. 좁으면 줄을 바꾼다(말줄임 없음) -->
    <p class="job-meta">
      {#if live}<Badge kind={tone} />{/if}
      {#if otherChannel}<span class="job-channel">{job.channelName}{#if cut}{PART_SEP}{/if}</span>{/if}
      <!-- 화질·구간은 줄바꿈 없는 덩어리 둘(조각 사이에서만 감긴다). 구분 기호는 앞 덩어리 끝에 붙는다 -->
      {#if cut}{#each cut as part, i (i)}{#if i > 0}{' '}{/if}<span class="job-quality num">{part}{#if i < cut.length - 1}{PART_SEP}{/if}</span>{/each}{/if}
    </p>
  {/if}

  {#if bar}
    <div class="job-bar">
      <!-- 준비 중은 value = null 막대다(행 안에는 스피너를 두지 않는다, P-8) -->
      <ProgressBar value={bar.value} state={bar.state} valuetext={bar.valueText ?? undefined} label={job.title} />
      <span class="job-pct num">{bar.percent ?? ''}</span>
    </div>
  {/if}

  {#if err}
    <Notice variant="row" tone="danger">{@render statusText(err.title)}</Notice>
  {:else if missing}
    <Notice variant="row" tone="warning">{@render statusText(statusLine(parts))}</Notice>
  {:else if parts.length}
    <!-- 정해진 톤이 없는 보통 상태 줄(받는 중·대기·연결 대기 등)은 Notice가 아니라 글자다(DC-16 ③: Notice에는 늘 톤 아이콘이 있다) -->
    <p class="job-line">{@render statusText(statusLine(parts))}</p>
  {/if}

  {#if err && !block}
    <!-- 막힌 작업은 다시 시도할 버튼이 없으므로 '다시 시도해 주세요' 같은 본문을 숨기고 막힌 이유만 둔다(app.md 구현 중 변경 63) -->
    {#if err.body}<p class="job-body indent">{err.body}</p>{/if}
  {/if}
  {#if detailOpen && err?.detail}
    <!-- 오류 원문(L1, [⋯] › 자세히): 오류 본문 바로 아래·동작 줄 위, 본문과 같은 들여쓰기 + 이름표(UI 개편 DC-55 (3), C-55-3) -->
    <div class="job-detail">
      <p class="job-detail-label">{t('job.error.rawLabel')}</p>
      <p class="job-detail-text selectable"><bdi>{err.detail}</bdi></p>
    </div>
  {/if}
  <!-- 본문 줄: 연결 대기 · 회복 직후 · 멈춘 지 30일 · 완료(파일 없음) · 끝난 생방송 녹화(끝난 이유) · 건너뜀. 실패 작업은 위 오류 본문 아래에 멈춘 지 30일 줄만 더한다.
       완료 행은 상태 줄에 늘 아이콘(✓ 또는 ⚠)이 있으므로 들여쓴다 -->
  {#if body}
    <p class={['job-body', { indent: missing || !!err }]}>{body}</p>
  {/if}

  {#if err?.helpId && !block}
    <!-- L2 도움말 링크(patterns.md §10.1, UI 개편 DC-27): 오류 글(본문·펼친 원문·멈춘 지 30일 줄) 다음, 동작 줄과 분리된 줄. 관리자에게 보내는 갈래는 [문제 보고용 정보 복사](동작 줄) + 이 링크다(M12 리뷰 D1) -->
    {const help = $derived(noticeHelp(err.helpId)!)}
    <p class="job-help indent"><Link variant="web" label={help.label} onclick={help.onclick} tabindex={innerTab ?? 0} /></p>
  {/if}

  {#if block}
    <Notice variant="row" tone="warning" id="{uid}-blocked">{@render statusText(t(blockCopyKey(block)))}</Notice>
  {/if}

  <!-- data-action·article data-status는 시험과 네이티브 E2E가 쓴다 -->
  {#snippet mainButton(a: JobAction)}
    <Button
      variant="ghost"
      size="sm"
      tabindex={innerTab}
      aria-label={a === 'cancel' ? t(live ? 'a11y.cancelLive' : 'a11y.cancelJob', { title: job.title }) : undefined}
      loading={REQUEUE_ACTIONS.includes(a) && requeuing}
      data-action={a}
      onclick={() => onaction(a)}
    >
      {#if a === 'cancel'}{cancelLabel(job, progress).label}{:else if a === 'copyReport'}<CopyLabel label={jobActionLabel(a, platform.os)} copied={reportCopied} />{:else}{jobActionLabel(a, platform.os)}{/if}
    </Button>
  {/snippet}
  <div class="job-actions">
    {#if main && !long}{@render mainButton(main)}{/if}
    {#if folder}
      <IconButton icon="folder" size="sm" label={jobActionLabel('openFolder', platform.os)} tabindex={innerTab} data-action="openFolder" onclick={() => onaction('openFolder')} />
    {/if}
    <Menu size="sm" label={t('a11y.more', { title: job.title })} items={menuItems} tabindex={innerTab} arrowOpens={false} />
  </div>
  {#if main && long}<div class="job-long fit-row">{@render mainButton(main)}</div>{/if}

  {#if titleOpen}
    <p class="job-fulltitle selectable">{job.title}</p>
  {/if}
</article>

<style>
  /* 칸 나누기는 styles/app-v2.css(.job-item)와 좁은 창의 layout.css가 맡는다 */
  .item {
    display: grid;
    column-gap: var(--space-12);
    row-gap: var(--space-4);
    align-content: center;
    align-items: center;
    border-radius: var(--radius-group);
    background: transparent;
    transition: background-color var(--motion-base) var(--ease-out);
  }
  /* 새 항목 강조: 클래스가 붙어 있는 동안(HIGHLIGHT_MS) 면을 칠하고, 떨어지면 --motion-base로 사라진다(reduce면 즉시) */
  .item.new,
  .item.picked {
    background: var(--accent-soft);
  }
  .job-check {
    align-self: center;
    /* 고를 수 없는 행도 그림이 같은 선에 선다. 확인란 바깥 여백은 누르는 자리만 넓힌다 */
    width: var(--radio-size);
  }
  .job-head {
    min-width: 0;
  }
  /* 제목은 기본 배율에서 2줄까지 보여 끝에서 갈리는 "1부/2부"를 구별한다(.clamp-2: 글자 크게·아주 크게는 제한 없음, DC-56 R56-2).
     제목 폭 = 행 내용 폭(배지·화질은 메타 줄로 내려갔다) */
  .job-title {
    min-width: 0;
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
    line-height: var(--leading-body);
  }
  /* 메타 줄(DC-56 R56-3): 배지 → 화질, 흐린 글자, 좁으면 줄바꿈(말줄임 없음) */
  .job-meta {
    display: flex;
    font-size: var(--text-caption);
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4) var(--space-8);
    margin: 0;
    min-width: 0;
    color: var(--fg-muted);
    line-height: var(--leading-body);
  }
  /* 화질·구간 표기는 한 덩어리 숫자(하네스 ONE_LINE span.num): 메타 줄 안에서 배지 다음 줄로 내려가고, 혼자서도 줄보다 넓을 때만
     (아주 좁은 창의 큰 글자) 안에서 감긴다 */
  .job-quality {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  /* 뒤의 구분 기호와 화질 사이는 띄어쓰기 한 칸만큼만 */
  .job-channel {
    margin-inline-end: calc(0px - var(--space-4));
    min-width: 0;
    overflow-wrap: anywhere;
  }

  /* 막대 줄 높이는 퍼센트 칸이 비어도(값 모름) 한 줄이다: 비면 칸 높이가 0이 되어 받기 시작할 때 행이 한 줄만큼 뛰었다(M17 리뷰 캡처) */
  .job-bar {
    display: flex;
    align-items: center;
    gap: var(--space-12);
    min-width: 0;
    min-height: var(--leading-body);
    line-height: var(--leading-body);
  }
  .job-pct {
    flex: none;
    width: var(--pct-w);
    /* 퍼센트는 한 줄(DC-86 86-3). 폭은 글자 크기를 따라 40 → 52 → 80 */
    white-space: nowrap;
    text-align: end;
    font-weight: var(--weight-regular);
  }

  /* 상태 줄·오류 제목·막힌 이유: 줄을 바꾸고 말줄임하지 않는다(DC-56 R56-1, 상한 없음. 툴팁을 전체 글의 유일한 길로 쓰지 않는다) */
  .job-line {
    margin: 0;
  }
  .job-status {
    display: block;
    min-width: 0;
    overflow-wrap: anywhere;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
  }

  /* 본문 줄: 해요체 한 문장. 아이콘이 있는 상태 줄 밑에서는 아이콘 폭만큼 들여쓴다(§10.3) */
  .job-body {
    margin: 0;
    color: var(--fg-muted);
    line-height: var(--leading-read);
  }
  .job-body.indent,
  .job-help.indent {
    padding-inline-start: calc(var(--icon-sm) + var(--space-8));
  }
  /* L2 링크 줄: 본문과 같은 들여쓰기(x 차 0), 링크 글자는 본문 줄 높이 */
  .job-help {
    margin: 0;
    line-height: var(--leading-read);
  }

  .job-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    /* 단추가 하나 빠지는 단계에서도 행 높이가 그대로다 */
    min-height: var(--control-h-sm);
    /* 오른쪽 끝 아이콘 단추의 안쪽 여백만큼 당긴다 */
    margin-inline-end: calc(0px - var(--space-6));
  }

  /* 오류 원문 상자: 들여쓰기는 .job-body.indent와 같은 값(본문과 x 차 0) */
  .job-detail {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-inline-start: calc(var(--icon-sm) + var(--space-8));
  }
  .job-detail-label {
    margin: 0;
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    font-weight: var(--weight-strong);
    color: var(--fg-muted);
  }
  .job-detail-text {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .job-fulltitle {
    margin: 0;
    overflow-wrap: anywhere;
    line-height: var(--leading-read);
  }
</style>
