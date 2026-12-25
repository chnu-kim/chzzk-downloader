<script lang="ts">
  // URL 입력줄(system/patterns.md §6.1·§7·§14.1). 붙여넣기는 곧바로 불러오고, 직접 입력은 Enter나 [불러오기].
  // 스크롤 영역 `.main` 안에서 위에 붙는다(sticky, J8). 카드와 `.main` 사이에 overflow를 두지 않아야 붙는다.
  // 모양(.urlbar)은 ui.css에 있다: 좁은 레이아웃(layout.css)이 고정을 풀 수 있게(UI 개편 Y4)
  import { t } from '../../copy/ko';
  import { ariaShortcut } from '../../platform';
  import { platform } from '../../stores/platform.svelte';
  import { URL_LOAD_REASON_ID, URL_STATUS_SLOT_ID, urlFieldInvalid } from '../../receive';
  import { resolver } from '../../stores/resolve.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import TextField from '../ui/TextField.svelte';
  import { isImeKey } from '../ui/focus';

  interface Props {
    /** 불러오는 중 LOADER_DELAY_MS가 지나 [불러오기] 자리가 [취소]로 바뀐 동안(DC-29, InputPanel이 상태 칸과 같은 판단으로 넘긴다) */
    cancelable?: boolean;
    /** [취소] 누름: 불러오기를 멈춘다 */
    oncancel?: () => void;
  }

  let { cancelable = false, oncancel = () => {} }: Props = $props();

  let input: HTMLInputElement | null = $state(null);
  let composing = false;
  const loading = $derived(resolver.state.kind === 'loading');
  // 빈 주소 칸: [불러오기]가 막히고 바로 아래 줄에 이유 글을 둔다(DC-13 ③, #340). 카드가 열린 동안에도 같다
  const empty = $derived(!loading && !resolver.input.trim());
  // 주소 칸을 지목하는 오류는 주소 형식 오류(invalidUrl)뿐이다(DC-18 ③). 다른 불러오기 오류는 칸을 지목하지 않는다
  const invalid = $derived(resolver.state.kind === 'error' && urlFieldInvalid(resolver.state.error.code));
  // [불러오기] 변형(DC-14 14.2): 같은 층에 다른 채움이 없으면(카드 없는 홈) primary, 카드가 [받기]를 보이면 secondary.
  // 불러오는 중 300ms가 지나면 같은 단추가 [취소]가 되고 늘 secondary다(빨강 금지, DC-29·X2). 같은 요소의 class·라벨만 바뀐다:
  // DOM·포커스·폭이 그대로다(primary와 secondary는 테두리 1px·안쪽 여백이 같고, 두 라벨을 한 칸에 겹쳐 폭은 긴 쪽이다).
  // 300ms 안에는 모양을 바꾸지 않는다
  const look = $derived(
    resolver.state.kind === 'ready' || cancelable ? ({ variant: 'secondary' } as const) : ({ variant: 'primary' } as const),
  );
  // 설명은 늘 상태 칸(DC-29, 힌트·불러오는 중 글·오류 글이 번갈아 쓰는 한 자리)이다: aria-invalid가 없어도 가리킨다(DC-18 ③).
  // 카드가 열리면(ready) 상태 칸이 빠지므로 가리키지 않는다
  const describedby = $derived(resolver.state.kind === 'ready' ? undefined : URL_STATUS_SLOT_ID);
  const invalidProps = $derived(
    invalid && describedby
      ? { invalid: true as const, 'aria-describedby': describedby }
      : { invalid: false as const, 'aria-describedby': describedby },
  );

  // 누름이 [취소]일 때 시작됐는지(M6 리뷰 D1). 누르고 떼는 사이 불러오기가 끝나면 같은 단추가 type=submit([불러오기])으로
  // 돌아온다: 그 click을 그대로 두면 활성화 동작이 폼을 제출해 방금 끝난 주소를 다시 불러온다(열린 카드가 닫힌다).
  // 그래서 누름 시작(포인터 누름·Space 누름)의 라벨을 기억해 두고, [취소]로 시작한 누름의 click은 제출하지 않는다.
  // 기억은 그 누름의 click이 지난 뒤(다음 그리기 앞, click은 뗌과 같은 태스크라 그보다 늦지 않다) 지운다:
  // click 없이 끝난 누름(밖에서 떼기)이 다음 Enter 제출을 삼키지 않게
  let pressedAsCancel = false;
  function pressEnd() {
    requestAnimationFrame(() => (pressedAsCancel = false));
  }
  // 포인터는 단추 밖에서 뗄 수 있으니 뗌을 창에서 받는다
  function onpointerdown() {
    pressedAsCancel = cancelable;
    window.addEventListener('pointerup', pressEnd, { once: true });
    window.addEventListener('pointercancel', pressEnd, { once: true });
  }
  function onkeydown(e: KeyboardEvent) {
    // Space는 뗄 때 click이 난다(Enter는 누를 때 곧바로 나므로 그 순간의 라벨이 맞다)
    if (!isImeKey(e) && e.key === ' ' && !e.repeat) pressedAsCancel = cancelable;
  }
  function onkeyup(e: KeyboardEvent) {
    if (e.key === ' ') pressEnd();
  }

  // 단추 click. [취소]이거나 [취소]로 시작한 누름이면 기본 동작(제출)을 막는다.
  // 아직 불러오는 중일 때만 멈춘다: 그 사이 끝났으면 멈출 것이 없으니 아무 일도 하지 않는다
  function buttonClick(e: MouseEvent) {
    const asCancel = cancelable || pressedAsCancel;
    pressedAsCancel = false;
    if (!asCancel) return;
    e.preventDefault();
    if (cancelable) oncancel();
  }

  // 단축키(Mod+L, 입력칸 밖 Mod+V)가 부를 곳
  $effect(() => {
    ui.urlTarget = {
      focus: () => input?.focus(),
      // 지금 카드와 같은 주소면 다시 불러오지 않는다(고른 값 유지, 구현 중 변경 804)
      paste: (text) => void resolver.paste(text),
    };
    return () => {
      ui.urlTarget = null;
    };
  });

  // 주소가 아니면 입력을 지우지 않고 칸에 포커스해 전체를 골라 둔다(다시 붙여넣기 쉽게, DC-18 ③). 조합 중이면 건드리지 않는다.
  // 다른 오류는 포커스·선택을 건드리지 않는다
  $effect(() => {
    // 같은 오류가 다시 나도(새 상태 객체) 다시 고른다
    const s = resolver.state;
    if (s.kind !== 'error' || !urlFieldInvalid(s.error.code) || composing) return;
    input?.focus();
    input?.select();
  });

  function onsubmit(e: SubmitEvent) {
    e.preventDefault();
    if (!loading && resolver.input.trim()) void resolver.load(resolver.input);
  }

  // 빈 칸이나 전체 선택에 붙여넣으면 바로 불러온다. 글 중간에 붙여넣는 것은 그대로 둔다.
  function onpaste(e: ClipboardEvent) {
    const text = e.clipboardData?.getData('text/plain')?.trim();
    const el = e.currentTarget as HTMLInputElement;
    if (!text || loading) return;
    const whole = el.value === '' || (el.selectionStart === 0 && el.selectionEnd === el.value.length);
    if (!whole) return;
    e.preventDefault();
    void resolver.paste(text);
  }
</script>

<form class="urlbar" {onsubmit} aria-busy={loading ? 'true' : undefined}>
  <!-- 늘 보이는 라벨(decisions 개정 21, 검증 v1 standard-1): 값을 넣으면 자리 글이 사라져도 칸 이름이 남고,
       접근 이름(이 라벨)이 보이는 글과 같다(WCAG 2.5.3). 고정 줄 안 칸 위라 붙은 주소 줄에서도 포커스 링 윗변이 머리 줄 밑에 들지 않는다 -->
  <label id="url-label" class="urlbar-label" for="url-input">{t('url.label')}</label>
  <div class="urlbar-field">
    <TextField
      id="url-input"
      labelledby="url-label"
      bind:el={input}
      bind:value={resolver.input}
      placeholder={t('url.label')}
      {...invalidProps}
      readonly={loading}
      inputmode="url"
      aria-keyshortcuts={ariaShortcut(platform.os, 'focusUrl')}
      {onpaste}
      oncompositionstart={() => (composing = true)}
      oncompositionend={() => (composing = false)}
    />
  </div>
  <!-- 빈 입력은 aria-disabled. 불러오는 중의 중복 제출은 onsubmit이 막는다(300ms 안에는 모양을 바꾸지 않는다).
       [취소]인 동안은 type=button: 주소 칸 Enter의 암묵 제출이 기본 단추를 누르지 않게 한다(Enter = 아무 일 없음, T29.2) -->
  <Button
    type={cancelable ? 'button' : 'submit'}
    {...look}
    aria-disabled={empty ? 'true' : undefined}
    aria-describedby={empty ? URL_LOAD_REASON_ID : undefined}
    onclick={buttonClick}
    {onpointerdown}
    {onkeydown}
    {onkeyup}
  >
    <span class="label-swap"
      ><span class:off={cancelable} aria-hidden={cancelable ? 'true' : undefined}>{t('common.load')}</span><span
        class:off={!cancelable}
        aria-hidden={cancelable ? undefined : 'true'}>{t('common.cancel')}</span
      ></span
    >
  </Button>
  <!-- 막힌 이유(DC-13 ③, patterns.md §6.4): 조작 바로 아래 줄 전체. 막힌 동안만 있고 [불러오기]가 가리킨다 -->
  {#if empty}<p id={URL_LOAD_REASON_ID} class="urlbar-reason">{t('url.loadBlocked')}</p>{/if}
</form>


<style>
  /* 빈 주소 칸에서 막힌 [불러오기]의 이유(DC-13 ③, #340): 칸·단추 아래 한 줄 전체, 카드 바닥 줄 이유(.footer-reason)와 같은 보조 색 */
  .urlbar-reason {
    flex-basis: 100%;
    margin: 0;
    color: var(--fg-muted);
  }
</style>
