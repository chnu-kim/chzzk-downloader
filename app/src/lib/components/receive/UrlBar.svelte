<script lang="ts">
  // URL 입력줄(system/patterns.md §6.1·§7·§14.1). 붙여넣기는 곧바로 불러오고, 직접 입력은 Enter나 [불러오기].
  // 위 막대에 있다. 불러오는 중 글·오류·클립보드 제안은 바로 아래 뜨는 면(UrlStatus)이 보인다
  import { t } from '../../copy/ko';
  import { ariaShortcut } from '../../platform';
  import { platform } from '../../stores/platform.svelte';
  import { URL_STATUS_SLOT_ID, urlFieldInvalid } from '../../receive';
  import { resolver } from '../../stores/resolve.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import Icon from '../ui/Icon.svelte';
  import TextField from '../ui/TextField.svelte';
  import { isImeKey } from '../ui/focus';

  interface Props {
    /** 불러오는 중 LOADER_DELAY_MS가 지나 [불러오기] 자리가 [취소]로 바뀐 동안(DC-29, 아래 면과 같은 판단으로 넘긴다) */
    cancelable?: boolean;
    /** [취소] 누름: 불러오기를 멈춘다 */
    oncancel?: () => void;
    /** 아래 면에 읽을 것이 있다 */
    described?: boolean;
  }

  let { cancelable = false, oncancel = () => {}, described = false }: Props = $props();

  let input: HTMLInputElement | null = $state(null);
  let composing = false;
  const loading = $derived(resolver.state.kind === 'loading');
  // 주소 칸을 지목하는 오류는 주소 형식 오류(invalidUrl)뿐이다(DC-18 ③). 다른 불러오기 오류는 칸을 지목하지 않는다
  const invalid = $derived(resolver.state.kind === 'error' && urlFieldInvalid(resolver.state.error.code));
  // 형식 오류만 칸을 지목하지만(aria-invalid) 설명은 면이 떠 있으면 늘 면이다(DC-18 ③)
  const describedby = $derived(described ? URL_STATUS_SLOT_ID : undefined);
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
    if (loading) return;
    // 빈 칸: 누르면 넣을 자리로 간다. 끄지 않는다(ADR-0809)
    if (resolver.input.trim()) void resolver.load(resolver.input);
    else input?.focus();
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
  <Icon name="link" size="sm" />
  <TextField
    id="url-input"
    label={t('url.label')}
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
  <!-- [취소]인 동안은 type=button: 주소 칸 Enter의 암묵 제출이 기본 단추를 누르지 않게 한다(Enter = 아무 일 없음, T29.2).
       같은 요소의 라벨만 바뀐다: 두 라벨을 한 칸에 겹쳐 폭이 그대로다. 300ms 안에는 바꾸지 않는다 -->
  <Button type={cancelable ? 'button' : 'submit'} variant="ghost" onclick={buttonClick} {onpointerdown} {onkeydown} {onkeyup}>
    <span class="label-swap"
      ><span class={{ off: cancelable }} aria-hidden={cancelable ? 'true' : undefined}>{t('common.load')}</span><span
        class={{ off: !cancelable }}
        aria-hidden={cancelable ? undefined : 'true'}>{t('common.cancel')}</span
      ></span
    >
  </Button>
</form>
