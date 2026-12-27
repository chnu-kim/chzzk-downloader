<script lang="ts">
  // 받기 전 미리보기 섹션(preview.md PV14, preview-ux2 PS5~PS8, system/components.md WatchPanel). 일반 VOD·클립(통짜 mp4) 카드 안 `Disclosure inline` 하나이고 기본 펼침이다.
  // 빠른 다시보기는 구간 편집 화면(RangeEditor, D67)이 대신하므로 여기에는 구간 기능이 없다(range-editor.md RE14). 일반 VOD는 이 섹션 위에 구간 줄도 있다(app.md 구현 중 변경 985).
  // 열림은 앱 메모리 `ui.previewOpen`이 기억한다(PS8). 펼쳐도 표지 자리(.stage)와 [영상 보기]만 보이고 요청은 없다. 그 단추를 눌렀을 때 `watch_open`을 부르고(preload=metadata, 네이티브 controls,
  // 준비되면 `play()`를 한 번 시도), 접거나 카드가 사라지면 `watch_close`를 부른다.
  // `src`는 Rust가 만든 `watch:` 주소뿐이고 서명 주소·토큰은 프런트에 오지 않는다. 상태는 closed·idle·opening·ready·failed 다섯.
  // HLS 종류가 오면(드물다) hls.js light를 동적으로 불러(PV9) MSE로 붙인다. 못 쓰면 네이티브 m3u8, 그것도 없으면 실패(PV16).
  import { onDestroy, tick } from 'svelte';
  import * as api from '../../api';
  import type { AppError, ResolvedDto } from '../../bindings';
  import { errorCopy, errorTone } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { ui } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import Disclosure from '../ui/Disclosure.svelte';
  import Notice from '../ui/Notice.svelte';
  import { noticeHelp } from '../../help';
  import { gateActions } from './gateActions';
  import { WatchSession } from './watchSession.svelte';

  interface Props {
    view: ResolvedDto;
    /** 게이트 거부(notOwnContent·ownershipUnknown): 카드가 소유권 상태를 갱신하고 이 섹션은 사라진다(DC-39) */
    ondenied?: (code: AppError['code']) => void;
    /** 구간 편집 화면이 위에 떠 있다: 보던 영상을 멈춘다(닫아도 저절로 이어 보지 않는다) */
    covered?: boolean;
  }

  let { view, ondenied, covered = false }: Props = $props();

  /** 이 섹션의 뿌리와 [영상 보기] 단추(포커스 판단용) */
  let rootEl: HTMLDivElement | null = $state(null);
  let startEl: HTMLButtonElement | null = $state(null);
  let videoEl: HTMLVideoElement | null = $state(null);
  /**
   * 영상 데이터가 오기 전(`aria-busy`). WebView2는 소스 없이 그려진 video(hls.js는 그린 뒤 붙인다)를 '재생할 수 없음'·비활성으로
   * 접근성 트리에 내보내고 networkState가 바뀌어도 다시 계산하지 않았다(VM 실기 vm-1: UIA 이름 '미디어를 재생할 수 없습니다.').
   * 데이터가 오면 aria 속성이 바뀌어 그 노드를 다시 계산하게 한다
   */
  let mediaBusy = $state(true);
  $effect(() => {
    // 새로 그려지는 영상은 늘 데이터를 기다리는 데서 시작한다(닫았다 다시 열기)
    if (session.phase !== 'ready') mediaBusy = true;
  });

  $effect(() => {
    if (covered) videoEl?.pause();
  });

  /** 포커스가 [영상 보기] 단추나 body에 있는가(그 사이 다른 곳으로 옮겨 간 사용자를 끌어내지 않는다, PS6) */
  function focusIsFree(): boolean {
    const a = document.activeElement;
    return !a || a === document.body || a === startEl;
  }

  /** 줄 머리(summary)로 포커스를 옮긴다(포커스 있던 요소가 사라져 body로 떨어지지 않게) */
  function focusSummary() {
    rootEl?.querySelector<HTMLElement>('summary')?.focus();
  }

  function startPlay() {
    const v = videoEl;
    if (!v || covered) return;
    try {
      // 웹뷰가 재생을 거부해도 조용히 넘어간다(controls가 남는다)
      void Promise.resolve(v.play()).catch(() => {});
    } catch {
      // 같다
    }
  }

  // 세션 수명은 watchSession이 맡는다. 여기서는 포커스 판단만 콜백으로 준다
  const session = new WatchSession({
    // 마운트 때 이미 펼쳐져 있으면 표지 자리부터다(Disclosure의 onchange는 사용자가 바꿀 때만 불린다)
    initialOpen: ui.previewOpen,
    target: () => ({ url: view.url, content: view.content }),
    video: () => videoEl,
    // 열기 성공: 포커스가 비어 있었으면 video로 옮기고 재생을 한 번 시도한다(거절은 조용히, controls가 남는다)
    onready: () => {
      if (focusIsFree() && !covered) videoEl?.focus();
      startPlay();
    },
    // 열기 실패: 포커스가 비어 있었으면 줄 머리로. 재생 중 오류: 포커스가 영상에 있었을 때만 줄 머리로(다른 곳은 그대로)
    onfailed: (videoFocused, cause) => {
      if (cause === 'video' ? videoFocused : focusIsFree()) focusSummary();
    },
  });

  /** 상자 높이의 창 높이 비율(DC-37 ②) */
  const WATCH_VH_RATIO = 0.3;
  let innerHeight = $state(typeof window === 'undefined' ? 0 : window.innerHeight);
  /** ⌊창 높이 × 0.3⌋. 상한 --watch-max-h·열 폭과의 min은 CSS가 한다 */
  const boxH = $derived(Math.floor(innerHeight * WATCH_VH_RATIO));

  const gateCopy = $derived(session.gateError ? errorCopy(session.gateError, { place: 'resolve' }) : null);
  // 소유권 거부는 이 자리에 알림을 그리지 않고 카드로 넘긴다(소유권 알림 하나, 미리보기 섹션 0 — DC-39)
  $effect(() => {
    const code = session.gateError?.code;
    if (code === 'notOwnContent' || code === 'ownershipUnknown') ondenied?.(code);
  });

  /**
   * 사용자가 펼친 뒤(DC-37 ③): 상자 아랫변이 바닥 줄 윗변(고정이 풀렸으면 창 아랫변) 위에 오도록 가까운 쪽으로 스크롤한다.
   * 이미 보이면 움직이지 않는다
   */
  async function revealBox() {
    await tick();
    const box = rootEl?.querySelector<HTMLElement>('.stage, .player');
    const main = rootEl?.closest<HTMLElement>('.main');
    if (!box || !main) return;
    const footer = rootEl?.closest('.card')?.querySelector<HTMLElement>('.card-footer');
    const limit =
      footer && getComputedStyle(footer).position === 'sticky'
        ? footer.getBoundingClientRect().top
        : main.getBoundingClientRect().bottom;
    const over = box.getBoundingClientRect().bottom - limit;
    if (over > 0) main.scrollTop += Math.ceil(over);
  }

  function onchange(next: boolean) {
    if (next) {
      session.expand();
      void revealBox();
    } else session.collapse();
  }

  function openInChzzk() {
    void api.openContentPage(view.content).catch(() => {});
  }

  onDestroy(() => session.destroy());
</script>

<svelte:window bind:innerHeight />

<div class="watch" bind:this={rootEl}>
  <Disclosure variant="inline" title={t('watch.toggle')} bind:open={ui.previewOpen} {onchange}>
    {#if session.phase === 'idle' || session.phase === 'opening'}
      <!-- 표지 자리: 이미지 없는 장식 상자(PS5). 재생기와 같은 16:9라 눌러도 배치가 밀리지 않는다 -->
      <div class="stage" style:--p="{boxH}px">
        <Button icon="play" loading={session.phase === 'opening'} bind:el={startEl} aria-label={t('watch.start.a11y', { title: view.meta.title })} onclick={() => void session.start()}>
          {t('watch.start.label')}
        </Button>
      </div>
    {:else if session.phase === 'failed'}
      {#if gateCopy}
        <Notice variant="inline" tone={errorTone(session.gateError?.code ?? 'internal')} title={gateCopy.title} actions={gateActions(gateCopy, () => void session.start())} help={noticeHelp(gateCopy.helpId)}>
          {#if gateCopy.body}<p class="line">{gateCopy.body}</p>{/if}
        </Notice>
      {:else}
        <Notice
          variant="inline"
          tone="danger"
          actions={[
            { id: 'retry', label: t('action.retry'), onclick: () => void session.start() },
            { id: 'open', label: t('watch.openInChzzk.label'), onclick: openInChzzk },
          ]}
        >
          {t('watch.error.body')}
        </Notice>
      {/if}
    {/if}
    {#if session.phase === 'ready'}
      <!-- 이름은 영상 노드 하나에만 둔다: 같은 이름의 묶음으로 감싸면 UIA에 같은 이름 그룹이 두 겹으로 나가 화면 읽기가 두 번 읽는다(VM 재확인, app.md 구현 중 변경 913) -->
      <!-- svelte-ignore a11y_media_has_caption -->
      <video
        class="player"
        style:--p="{boxH}px"
        controls
        tabindex="0"
        preload="metadata"
        playsinline
        bind:this={videoEl}
        src={session.src || undefined}
        aria-label={t('watch.player.a11y', { title: view.meta.title })}
        aria-busy={mediaBusy ? 'true' : undefined}
        onloadeddata={() => (mediaBusy = false)}
        onemptied={() => (mediaBusy = true)}
        onerror={() => session.videoFailed()}
      ></video>
    {/if}
  </Disclosure>
</div>

<style>
  .watch {
    margin-top: var(--space-12);
  }
  /* 상자(DC-37 ②, app.md 구현 중 변경 962): 폭 = 열 전체, 높이 = min(--watch-max-h, ⌊창 높이 × 0.3⌋, 열 안쪽 폭 × 9/16).
     ⌊창 높이 × 0.3⌋은 스크립트가 --p로 준다(DL2: vh 리터럴 금지). 높이는 예전 16:9 상자와 같고, 왼쪽에 치우친 좁은 상자 대신
     열을 채운다(사용자 판정 "왼쪽으로 치우친 느낌"). 표지와 재생기는 같은 상자(누른 뒤 배치 불변). 영상은 상자 가운데에 contain */
  .stage,
  .player {
    display: block;
    box-sizing: border-box;
    width: 100%;
    aspect-ratio: 16 / 9;
    max-height: min(var(--watch-max-h), var(--p));
    border-radius: var(--radius-control);
    background: var(--surface-2);
    /* 영상 면은 테마와 관계없이 어둡다: 네이티브 조작 단추·불러오는 중 고리를 어두운 바탕용(흰색)으로 그린다. 라이트에서 검정 고리가 묻혔다(검증 v4 visual2-1, app.md 구현 중 변경 914) */
    color-scheme: dark;
  }
  .stage {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .player {
    object-fit: contain;
  }
  .line {
    margin: 0;
  }
  @media (forced-colors: active) {
    .stage,
    .player {
      border: 1px solid CanvasText;
    }
    .player {
      /* 강제 색에서는 페이지 색 체계 그대로(MV1 실기 판정 범위를 바꾸지 않는다) */
      color-scheme: inherit;
    }
  }
</style>
