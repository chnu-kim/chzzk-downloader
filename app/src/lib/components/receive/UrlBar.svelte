<script lang="ts">
  // URL 입력줄(system/patterns.md §6.1·§7·§14.1). 붙여넣기는 곧바로 불러오고, 직접 입력은 Enter나 [불러오기].
  // 스크롤 영역 `.main` 안에서 위에 붙는다(sticky, J8). 카드와 `.main` 사이에 overflow를 두지 않아야 붙는다.
  // 모양(.urlbar)은 ui.css에 있다: 좁은 레이아웃(layout.css)이 고정을 풀 수 있게(UI 개편 Y4)
  import { t } from '../../copy/ko';
  import { ariaShortcut } from '../../platform';
  import { platform } from '../../stores/platform.svelte';
  import { resolver } from '../../stores/resolve.svelte';
  import { ui } from '../../stores/ui.svelte';
  import Button from '../ui/Button.svelte';
  import TextField from '../ui/TextField.svelte';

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
  const failed = $derived(resolver.state.kind === 'error');
  // 오류면 설명 요소(ResolveError의 #resolve-error)를 aria-describedby로 잇는다(InvalidProps 타입이 강제)
  // [불러오기] 변형(DC-14 14.2): 같은 층에 다른 채움이 없으면(카드 없는 홈) primary, 카드가 [받기]를 보이면 secondary.
  // 불러오는 중 300ms가 지나면 같은 단추가 [취소]가 되고 늘 secondary다(빨강 금지, DC-29·X2). 같은 요소의 class·라벨만 바뀐다:
  // DOM·포커스·폭이 그대로다(primary와 secondary는 테두리 1px·안쪽 여백이 같고, 두 라벨을 한 칸에 겹쳐 폭은 긴 쪽이다).
  // 300ms 안에는 모양을 바꾸지 않는다
  const look = $derived(
    resolver.state.kind === 'ready' || cancelable ? ({ variant: 'secondary' } as const) : ({ variant: 'primary' } as const),
  );
  const invalidProps = $derived(
    failed ? { invalid: true as const, 'aria-describedby': 'resolve-error' } : { invalid: false as const },
  );

  // [취소] 누름. 기본 동작을 막는다: 처리기 뒤 마이크로태스크에서 단추가 이미 type=submit([불러오기])으로 돌아와 있어
  // 그대로 두면 같은 누름의 활성화 동작이 폼을 제출해 방금 취소한 주소를 다시 불러온다
  function cancelClick(e: MouseEvent) {
    e.preventDefault();
    oncancel();
  }

  // 단축키(Mod+L, 입력칸 밖 Mod+V)가 부를 곳
  $effect(() => {
    ui.urlTarget = {
      focus: () => input?.focus(),
      paste: (text) => void resolver.load(text),
    };
    return () => {
      ui.urlTarget = null;
    };
  });

  // 주소가 아니면 입력을 지우지 않고 전체를 골라 둔다(다시 붙여넣기 쉽게). 조합 중이면 건드리지 않는다
  $effect(() => {
    const s = resolver.state;
    if (s.kind === 'error' && s.error.code === 'invalidUrl' && !composing) input?.select();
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
    void resolver.load(text);
  }
</script>

<form class="urlbar" {onsubmit} aria-busy={loading ? 'true' : undefined}>
  <div class="urlbar-field">
    <TextField
      id="url-input"
      label={t('url.label')}
      bind:el={input}
      bind:value={resolver.input}
      placeholder={t('url.placeholder')}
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
    aria-disabled={!loading && !resolver.input.trim() ? 'true' : undefined}
    onclick={cancelable ? cancelClick : undefined}
  >
    <span class="label-swap"
      ><span class:off={cancelable} aria-hidden={cancelable ? 'true' : undefined}>{t('common.load')}</span><span
        class:off={!cancelable}
        aria-hidden={cancelable ? undefined : 'true'}>{t('common.cancel')}</span
      ></span
    >
  </Button>
</form>

