<script lang="ts" module>
  import { SvelteSet } from 'svelte/reactivity';

  /** 닫았거나 이미 불러온 주소는 다시 제안하지 않는다. 화면을 오가도 이 실행 동안 남는다 */
  const dismissed = new SvelteSet<string>();
  /** 다운로드 창을 연 마지막 결과. 같은 결과로 두 번 열지 않는다 */
  let openedGen = 0;

  /** 시험만 쓴다 */
  export function forgetUrlStatus() {
    dismissed.clear();
    openedGen = 0;
  }
</script>

<script lang="ts">
  // 주소 칸 아래에 뜨는 면(계약 00 §1.2, 30 가-3): 불러오는 중 > 오류 > 클립보드 제안. 한 번에 하나다.
  // 불러오기에 성공하면 면이 닫히고 다운로드 창이 열린다.
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import * as api from '../../api';
  import type { AppError } from '../../bindings';
  import { isChzzkContentUrl } from '../../chzzkUrl';
  import { CopiedLabel } from '../../copyFeedback.svelte';
  import type { ActionId } from '../../copy/errors';
  import { t } from '../../copy/ko';
  import { shouldSuggestClipboard, URL_STATUS_ID, URL_STATUS_SLOT_ID, urlFieldInvalid } from '../../receive';
  import { copyReport } from '../../report';
  import { announcer } from '../../stores/announce.svelte';
  import { channels } from '../../stores/channels.svelte';
  import { download } from '../../stores/download.svelte';
  import { jobs } from '../../stores/jobs.svelte';
  import { resolver } from '../../stores/resolve.svelte';
  import { settings } from '../../stores/settings.svelte';
  import { ui } from '../../stores/ui.svelte';
  import ClipboardSuggestion from '../receive/ClipboardSuggestion.svelte';
  import ResolveError from '../receive/ResolveError.svelte';

  interface Props {
    /** 불러온 지 LOADER_DELAY_MS가 지났다: 주소 칸의 [취소]와 같은 판단이다 */
    slow: boolean;
    /** 면이 떠 있다 */
    open?: boolean;
  }
  let { slow, open = $bindable(false) }: Props = $props();

  let suggestion: string | null = $state(null);
  const reportCopied = new CopiedLabel();
  onDestroy(() => reportCopied.dispose());
  // 불러오기 오류가 바뀌면(다시 시도·새 주소) 라벨을 곧바로 되돌린다: 새 알림의 단추가 처음부터 '복사했어요'로 나오지 않게
  $effect(() => {
    void (resolver.state.kind === 'error' ? resolver.state.gen : null);
    untrack(() => reportCopied.reset());
  });

  // 어느 길(붙여넣기·Enter·드롭·제안)로든 불러온 주소는 다시 제안하지 않는다(patterns.md §7 "같은 값은 한 번만")
  $effect(() => {
    const s = resolver.state;
    if (s.kind === 'loading') untrack(() => dismissed.add(s.url));
  });

  $effect(() => {
    const s = resolver.state;
    if (s.kind !== 'ready' || s.gen === openedGen || ui.downloadOpen) return;
    openedGen = s.gen;
    untrack(() => download.openResolved(s.view));
  });

  // 입력줄에 글이 생겨 숨긴 제안은 버린다(비우면 다음 창 포커스 때 다시 묻는다).
  // 형식이 틀렸던 글이 치지직 주소가 되면 오류는 할 말이 없다
  $effect(() => {
    const text = resolver.input;
    untrack(() => {
      if (text.trim() !== '') suggestion = null;
      const s = resolver.state;
      if (s.kind === 'error' && urlFieldInvalid(s.error.code) && text.trim() !== s.url && isChzzkContentUrl(text)) resolver.close();
    });
  });

  /** 화면이나 채널을 바꾸면 앞에서 하던 말은 접는다. 불러오는 중이면 계속한다 */
  function fold() {
    if (resolver.state.kind === 'error') resolver.close();
    suggestion = null;
  }
  onDestroy(fold);
  let channel = channels.current?.channelId;
  $effect(() => {
    const now = channels.current?.channelId;
    if (now === channel) return;
    // 처음 채널이 정해지는 것은 바꾼 것이 아니다
    const switched = channel !== undefined;
    channel = now;
    if (switched) untrack(fold);
  });

  const idle = $derived(resolver.input.trim() === '' && resolver.idle);
  const suggesting = $derived(shouldSuggestClipboard(suggestion, { inputEmpty: idle, idle, dismissed }));
  $effect.pre(() => {
    open = slow || resolver.state.kind === 'error' || suggesting;
  });
  $effect(() => {
    if (suggesting) untrack(() => announcer.say(t('url.clipboard.title')));
  });

  // 포인터 누름 중에는 제안을 넣지 않는다(DC-31): 창 밖에서 단추를 눌러 창 포커스를 얻으면, 누름과 뗌 사이에 면이 끼어 뗀 자리를 덮는다.
  // 누름이 끝나고 그 click 처리까지 돈 뒤(다음 태스크) 넣는다. 키보드·Alt+Tab으로 얻은 포커스는 누름이 없으니 곧바로 넣는다
  let pressing = false;
  /** 누름 동안 받아 둔 클립보드 답(undefined = 없음) */
  let held: string | null | undefined;

  function offer(link: string | null) {
    // 묻는 사이·누름 사이 사용자가 입력했거나 불러오기를 시작했을 수 있다
    suggestion = shouldSuggestClipboard(link, { inputEmpty: idle, idle: true, dismissed }) ? link : null;
  }

  // 창이 포커스를 얻을 때 클립보드에 치지직 주소가 있는지 Rust에 묻는다(글 자체는 Rust 밖으로 나오지 않는다)
  async function checkClipboard() {
    if (!idle) return;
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
    suggestion = null;
    void resolver.load(link);
    void focusInput();
  }

  function dismissSuggestion() {
    if (suggestion) dismissed.add(suggestion);
    suggestion = null;
    void focusInput();
  }

  // 면이 닫히면 누르던 단추가 사라지므로 포커스를 주소 칸으로 돌려 둔다(patterns.md §9 F-6)
  async function focusInput() {
    await tick();
    ui.urlTarget?.focus();
  }

  function close() {
    resolver.close();
    void focusInput();
  }

  /** [취소]와 Esc: 불러오기를 멈추고 글은 남긴다 */
  export function cancel() {
    resolver.cancel();
    void focusInput();
  }

  function onaction(a: ActionId, err: AppError) {
    switch (a) {
      case 'retry':
      case 'reresolve':
        void resolver.load(resolver.state.kind === 'error' ? resolver.state.url : resolver.input);
        void focusInput();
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
        if (err.payload?.type !== 'duplicateOutput') break;
        resolver.close();
        jobs.reveal(err.payload.jobId);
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
    return () => {
      window.removeEventListener('focus', onfocus);
      window.removeEventListener('pointerdown', pressStart, true);
      window.removeEventListener('pointerup', pressEnd, true);
      window.removeEventListener('pointercancel', pressEnd, true);
    };
  });

  // Esc: 면이 뜰 때마다 새로 쌓는다. 나중에 뜬 것이 먼저 닫힌다. 아직 면이 없는 불러오기 첫 순간에도 취소된다
  const closable = $derived(open || resolver.state.kind === 'loading');
  $effect(() => {
    if (!closable) return;
    return ui.onEscape(() => {
      // 펼친 다운로드 목록 안에 있으면 그것부터 접는다
      if (jobs.panelOpen && document.activeElement?.closest('.download-panel')) return false;
      const kind = resolver.state.kind;
      if (kind === 'loading') cancel();
      else if (kind === 'error') close();
      else if (suggesting) dismissSuggestion();
      else return false;
      return true;
    });
  });
</script>

<!-- 불러오는 중 글의 자리는 늘 있다: 처음부터 있어야 글이 생길 때 읽힌다 -->
<div class="url-status layer-drop" id={URL_STATUS_SLOT_ID} data-open={open ? '' : undefined}>
  <p id={URL_STATUS_ID} role="status">{#if slow}{t('resolve.loading')}{/if}</p>
  {#if resolver.state.kind === 'error'}
    <ResolveError
      error={resolver.state.error}
      cookiesEnabled={settings.cookiesEnabled}
      naverCookiesSaved={settings.naverCookiesSaved}
      cookiesAtFailure={resolver.state.cookiesAtFailure}
      reportCopied={reportCopied.on}
      onaction={(a) => resolver.state.kind === 'error' && onaction(a, resolver.state.error)}
    />
  {:else if suggesting && suggestion}
    <ClipboardSuggestion link={suggestion} onload={loadSuggestion} ondismiss={dismissSuggestion} />
  {/if}
</div>

<style>
  .url-status {
    position: absolute;
    inset: calc(100% + var(--space-6)) 0 auto;
  }
  .url-status[data-open] {
    /* 창이 낮으면 면 안에서 스크롤한다 */
    max-height: calc(100vh - var(--site-header-h) - var(--edge));
    padding: var(--space-12);
    overflow-y: auto;
    border-radius: var(--radius-group);
    background: var(--raised);
    box-shadow: var(--shadow-menu);
  }
  p {
    margin: 0;
  }
  @media (forced-colors: active) {
    .url-status[data-open] {
      border: 1px solid CanvasText;
    }
  }
</style>
