<script lang="ts">
  // 입력 영역(system/patterns.md §14.1·§14.2): 입력줄(sticky) · 상태 칸(힌트·불러오는 중·오류) · 클립보드 제안 ·
  // 영상 카드 · 최근 영상 · 드롭. 래퍼 요소를 두지 않는다: 입력줄의 sticky가 이 아래의 목록까지 붙어 있으려면
  // 입력줄의 부모가 목록과 같은 열이어야 해서다(HomeView가 이 컴포넌트와 목록을 같은 열에 둔다).
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import * as api from '../../api';
  import type { AppError } from '../../bindings';
  import { pickChzzkLink } from '../../chzzkUrl';
  import { t } from '../../copy/ko';
  import type { ActionId } from '../../copy/errors';
  import { copyReport } from '../../report';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import { shortcutText } from '../../platform';
  import { shouldSuggestClipboard, URL_STATUS_ID, URL_STATUS_SLOT_ID } from '../../receive';
  import { platform } from '../../stores/platform.svelte';
  import { resolver } from '../../stores/resolve.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { removedManyText } from '../../stores/jobs.svelte';
  import { toasts } from '../../stores/toast.svelte';
  import { clipGraphemes } from '../../format/display';
  import { NOTIFY_TITLE_MAX_GRAPHEMES } from '../../timing';
  import { ui } from '../../stores/ui.svelte';
  import { useDelayedLoading } from '../../useDelayedLoading.svelte';
  import ClipboardSuggestion from './ClipboardSuggestion.svelte';
  import DropOverlay from './DropOverlay.svelte';
  import RecentList from './RecentList.svelte';
  import ResolveCard from './ResolveCard.svelte';
  import ResolveError from './ResolveError.svelte';
  import UrlBar from './UrlBar.svelte';

  interface Props {
    /** 충돌 안내·중복 오류의 [목록에서 보기] (목록이 받는다) */
    onshowjob?: (jobId: number) => void;
  }

  let { onshowjob = () => {} }: Props = $props();

  let suggestion: string | null = $state(null);
  const reportCopied = new CopiedLabel();
  onDestroy(() => reportCopied.dispose());
  // 불러오기 오류가 바뀌면(다시 시도·새 주소) 라벨을 곧바로 되돌린다: 새 알림의 단추가 처음부터 '복사했어요'로 나오지 않게
  $effect(() => {
    void (resolver.state.kind === 'error' ? resolver.state.gen : null);
    untrack(() => reportCopied.reset());
  });
  /**
   * 최근 영상 [×](app.md 구현 중 변경 963): 작업 목록 [목록에서 지우기]와 같은 지연 삭제(patterns.md §4, DC-61).
   * 바로 숨기고 [되돌리기] 토스트를 올린다. 토스트가 되돌리기 말고 다른 까닭으로 닫히면 셸에서 지운다.
   * 셸 저장은 한 줄로 순서대로 보낸다: 응답이 늦게 온 앞 지우기가 뒤 지우기의 결과를 덮어 항목이 되살아나지 않게
   */
  const hiddenRecent = new SvelteSet<string>();
  let recentRemoval: Promise<unknown> = Promise.resolve();
  function removeRecent(url: string, title: string) {
    hiddenRecent.add(url);
    toasts.push(t('toast.removed', { title: clipGraphemes(title, NOTIFY_TITLE_MAX_GRAPHEMES) }), 'success', {
      undo: true,
      merge: { key: 'recent.remove', count: 1, message: removedManyText },
      action: { label: t('action.undo'), run: () => hiddenRecent.delete(url) },
      onclose: (reason) => {
        if (reason === 'action') return;
        recentRemoval = recentRemoval.then(async () => {
          await settings.patch({ removeRecent: url }, 'outside');
          // 성공이면 목록에서 이미 빠졌고, 실패면(B2 배너) 다시 보인다
          hiddenRecent.delete(url);
        });
        return recentRemoval;
      },
    });
  }
  const recentItems = $derived((settings.dto?.recentVods ?? []).filter((v) => !hiddenRecent.has(v.url)));

  /** 닫았거나 이미 불러온 주소는 다시 제안하지 않는다 */
  const dismissed = new SvelteSet<string>();

  // 어느 길(붙여넣기·Enter·드롭·최근 VOD·제안)로든 불러온 주소는 다시 제안하지 않는다(patterns.md §7 "같은 값은 한 번만")
  $effect(() => {
    const s = resolver.state;
    if (s.kind === 'loading') untrack(() => dismissed.add(s.url));
  });

  // 입력줄에 글이 생겨 숨긴 제안은 버린다(비우면 다음 창 포커스 때 다시 묻는다)
  $effect(() => {
    if (resolver.input.trim() !== '') untrack(() => (suggestion = null));
  });

  const loading = $derived(resolver.state.kind === 'loading');
  // 상태 칸의 불러오는 중 글과 [불러오기] → [취소]는 LOADER_DELAY_MS 뒤에야 바뀐다(빨리 끝나면 한 번도 보이지 않는다,
  // patterns.md §2.2·§14.2, DC-29). 끝나면 곧바로 거둔다: 남은 [취소]가 아무 일도 하지 않는 순간이 없게 최소 유지를 쓰지 않는다
  const delayed = useDelayedLoading(() => loading);
  const slow = $derived(loading && delayed.visible);

  const showSuggestion = $derived(
    shouldSuggestClipboard(suggestion, {
      inputEmpty: resolver.input.trim() === '',
      idle: resolver.idle,
      dismissed,
    }),
  );

  function canSuggest() {
    return resolver.input.trim() === '' && resolver.idle;
  }

  // 포인터 누름 중에는 띠를 넣지 않는다(DC-31): 창 밖에서 최근 목록 [다시 열기]를 눌러 창 포커스를 얻으면, 누름과 뗌 사이에
  // 띠가 끼어 목록이 밀리고 뗀 자리가 다른 행이 된다. 누름이 끝나고 그 click 처리까지 돈 뒤(다음 태스크) 넣는다.
  // 키보드·Alt+Tab으로 얻은 포커스는 누름이 없으니 곧바로 넣는다
  let pressing = false;
  /** 누름 동안 받아 둔 클립보드 답(undefined = 없음) */
  let held: string | null | undefined;

  function offer(link: string | null) {
    // 묻는 사이·누름 사이 사용자가 입력했거나 불러오기를 시작했을 수 있다
    suggestion = shouldSuggestClipboard(link, { inputEmpty: canSuggest(), idle: true, dismissed }) ? link : null;
  }

  // 창이 포커스를 얻을 때 클립보드에 치지직 주소가 있는지 Rust에 묻는다(글 자체는 Rust 밖으로 나오지 않는다).
  async function checkClipboard() {
    if (!canSuggest()) return;
    let link: string | null;
    try {
      link = await api.clipboardLink();
    } catch {
      return;
    }
    if (pressing) held = link;
    else offer(link);
  }

  function pressStart() {
    pressing = true;
  }

  function pressEnd() {
    if (!pressing) return;
    pressing = false;
    if (held === undefined) return;
    const link = held;
    held = undefined;
    // 그 누름의 click 처리기가 먼저 돌게 한다: 창에 거품으로 올라온 click(대상의 처리기 뒤)에서 넣는다.
    // click이 없는 누름(끌기·취소)은 다음 그리기 앞에서 넣는다(click은 pointerup과 같은 태스크라 그보다 늦지 않다)
    let done = false;
    const place = () => {
      if (done) return;
      done = true;
      window.removeEventListener('click', place);
      if (!pressing) offer(link);
      else held = link;
    };
    window.addEventListener('click', place);
    requestAnimationFrame(place);
  }

  function loadSuggestion() {
    if (!suggestion) return;
    const link = suggestion;
    dismissed.add(link);
    suggestion = null;
    void resolver.load(link);
  }

  function dismissSuggestion() {
    if (suggestion) dismissed.add(suggestion);
    suggestion = null;
  }

  // 카드·오류·불러오기를 접으면 누르던 버튼이 사라지므로 포커스를 입력줄로 돌려 둔다(patterns.md §9 F-6)
  async function focusInput() {
    await tick();
    ui.urlTarget?.focus();
  }

  async function added() {
    resolver.finish();
    await focusInput();
  }

  function close() {
    resolver.close();
    void focusInput();
  }

  function cancel() {
    resolver.cancel();
    void focusInput();
  }

  // 창 밖에서 끌어다 놓은 글. 카드·오류·불러오기가 열려 있으면 진짜 치지직 주소일 때만 바꾼다
  // (주소가 아닌 글로 고르던 카드를 버리지 않는다).
  function ondropurl(text: string) {
    // 구간 편집 화면이 열려 있으면 받지 않는다(새 주소가 카드를 바꾼다, range-editor.md RE15)
    if (ui.rangeEditorOpen) return;
    if (!resolver.idle && !pickChzzkLink(text)) return;
    void resolver.load(text);
  }

  function onaction(a: ActionId, err: AppError) {
    switch (a) {
      case 'retry': {
        const s = resolver.state;
        void resolver.load(s.kind === 'error' ? s.url : resolver.input);
        break;
      }
      case 'reresolve':
        // 소유권 확인 못 함의 [다시 불러오기](카드 오류 알림): 열린 카드의 같은 주소를 다시 불러온다(T35.4). 카드가 없으면 retry와 같다
        if (resolver.state.kind === 'ready') void resolver.reload();
        else void resolver.load(resolver.state.kind === 'error' ? resolver.state.url : resolver.input);
        break;
      case 'close':
        close();
        break;
      case 'openCookieSettings':
      case 'reenterCookies':
        ui.goSettings({ cookies: true });
        break;
      case 'enableCookies':
        ui.goSettings({ cookies: 'switch' });
        break;
      case 'copyReport':
        // 성공 피드백은 누른 단추의 라벨 전환(토스트 없음, DC-16)
        void copyReport(err, settings.info).then((ok) => ok && reportCopied.flash());
        break;
      case 'showInList':
        if (err.payload?.type === 'duplicateOutput') onshowjob(err.payload.jobId);
        break;
      default:
        // 목록 동작(resume·remove 등)은 불러오기 오류에 나오지 않는다(errorCopy 표 테스트)
        break;
    }
  }

  onMount(() => {
    void checkClipboard();
    const onfocus = () => void checkClipboard();
    window.addEventListener('focus', onfocus);
    // 누름은 잡는 단계에서 본다(안쪽 처리기가 전파를 멈춰도 놓치지 않게)
    window.addEventListener('pointerdown', pressStart, true);
    window.addEventListener('pointerup', pressEnd, true);
    window.addEventListener('pointercancel', pressEnd, true);
    // Esc: 불러오기 취소 → 카드·오류 닫기(patterns.md §8)
    const off = ui.onEscape(() => {
      const kind = resolver.state.kind;
      if (kind === 'loading') cancel();
      else if (kind === 'ready' || kind === 'error') close();
      else return false;
      return true;
    });
    return () => {
      window.removeEventListener('focus', onfocus);
      window.removeEventListener('pointerdown', pressStart, true);
      window.removeEventListener('pointerup', pressEnd, true);
      window.removeEventListener('pointercancel', pressEnd, true);
      off();
    };
  });
</script>

<DropOverlay {ondropurl} />

<UrlBar cancelable={slow} oncancel={() => resolver.cancel()} />

<div class="below">
  <!-- 상태 칸(DC-29, patterns.md §14.2): 주소 칸 바로 아래 한 자리. 힌트 ↔ 불러오는 중 글이 번갈아 쓰고 오류는 힌트를 대신한다.
       높이는 두 글 가운데 긴 쪽(겹쳐 둔 안 보이는 글이 자리를 잡는다)이라 불러오기를 시작해도 아래가 밀리지 않는다.
       role=status는 늘 있는 빈 영역이고 불러오는 중 글만 그 안에 넣는다. 카드가 열리면(ready) 칸째 빠진다.
       주소 칸의 aria-describedby가 이 칸 전체를 가리킨다(DC-18 ③, 오류 글이 힌트를 대신한 요소) -->
  {#if resolver.state.kind !== 'ready'}
    <div class="status-slot" id={URL_STATUS_SLOT_ID}>
      <!-- 첫 자식: 같은 칸에 겹친 형제(힌트·오류 알림)가 위에 칠해진다. 빈 영역이 오류 알림의 ✕를 덮지 않게 -->
      <p id={URL_STATUS_ID} class="layer hint" role="status">{#if slow}{t('resolve.loading')}{/if}</p>
      {#if resolver.state.kind === 'error'}
        <div class="layer">
          <ResolveError
            error={resolver.state.error}
            cookiesEnabled={settings.cookiesEnabled}
            naverCookiesSaved={settings.naverCookiesSaved}
            cookiesAtFailure={resolver.state.cookiesAtFailure}
            reportCopied={reportCopied.on}
            onaction={(a) => resolver.state.kind === 'error' && onaction(a, resolver.state.error)}
          />
        </div>
      {:else}
        <p class="layer hint" class:off={!resolver.idle} aria-hidden={resolver.idle ? undefined : 'true'}>
          {t('url.pasteHint', { paste: shortcutText(platform.os, 'paste') })}
        </p>
        <!-- 불러오는 중 글 자리 잡기: 글 노드 없이 가상 요소로 그린다(같은 글을 찾는 시험·낭독에 잡히지 않게) -->
        <p class="layer hint off sizer" aria-hidden="true" data-text={t('resolve.loading')}></p>
      {/if}
    </div>
  {/if}

  {#if showSuggestion && suggestion}
    <ClipboardSuggestion link={suggestion} onload={loadSuggestion} ondismiss={dismissSuggestion} />
  {/if}

  {#if resolver.state.kind === 'ready'}
    <!-- 입력줄 아래 8(입력줄 패딩) + 섹션 간격 24: 세로 예산 "입력줄 28 + 8 + 24"(patterns.md §15) -->
    <div class="card-slot">
      {#key resolver.state.gen}
        <ResolveCard
          view={resolver.state.view}
          gen={resolver.state.gen}
          onclose={close}
          onadded={added}
          {onaction}
          {onshowjob}
        />
      {/key}
    </div>
  {:else}
    <!-- 불러오는 동안에도 같은 자리·같은 높이로 남고 [다시 열기]만 막힌다(DC-30). 막힌 이유는 상태 칸의 불러오는 중 글 -->
    <RecentList
      items={recentItems}
      busy={loading}
      busyReason={URL_STATUS_ID}
      onreopen={(url) => void resolver.load(url)}
      onremove={removeRecent}
      onemptied={() => ui.urlTarget?.focus()}
    />
  {/if}
</div>

<style>
  .below {
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
  }
  .card-slot {
    margin-top: var(--space-24);
  }
  /* 겹친 글이 한 칸(grid 1/1)을 나눠 쓴다: 칸 높이 = 가장 긴 글 */
  .status-slot {
    display: grid;
  }
  .layer {
    grid-area: 1 / 1;
    min-width: 0;
  }
  .off {
    visibility: hidden;
  }
  .sizer::before {
    content: attr(data-text);
  }
  .hint {
    margin: 0;
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
</style>
