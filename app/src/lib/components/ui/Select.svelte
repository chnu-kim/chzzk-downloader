<script lang="ts" generics="T extends string | number">
  // 고르는 칸(docs/design/system/components.md §2.5, ADR-0804). 직접 그린 고르기 전용 콤보박스다(W3C APG select-only combobox).
  // 포커스는 늘 칸(단추)에 있고 목록 안의 자리는 aria-activedescendant가 말한다. 움직이는 동안 값은 그대로이고
  // Enter·Space·Tab·누름으로 정한다. Esc·바깥 누름·포커스 잃음·스크롤은 바꾸지 않고 닫는다.
  import { untrack } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import Icon from './Icon.svelte';
  import { enterMotion, isImeKey } from './focus';
  import { VIEW_MARGIN, findByText, placeList, stepIndex, typedText, withDetail } from './listbox';
  import type { InvalidProps, NameProps, SelectVariant } from './vocab';

  type Props = Omit<HTMLButtonAttributes, 'value' | 'onchange' | 'type' | 'role' | 'children'> &
    NameProps &
    InvalidProps & {
      value: T;
      /** `detail`: 목록 오른쪽 끝의 흐린 글(예상 크기). 접근 이름에도 든다. `note`: 펼친 목록에서만 라벨 옆에 붙는 흐린 글 */
      options: ReadonlyArray<{ value: T; label: string; note?: string; detail?: string; disabled?: boolean }>;
      /** row: 줄 전체가 단추(왼쪽 라벨, 오른쪽 값). 라벨이 보이므로 `label`을 준다 */
      variant?: SelectVariant;
      onchange?: (value: T) => void;
      disabled?: boolean;
      required?: boolean;
      el?: HTMLButtonElement | null;
    };

  let {
    value = $bindable(),
    options,
    onchange,
    label,
    labelledby,
    variant = 'field',
    invalid = false,
    disabled = false,
    required: must = false,
    el = $bindable(null),
    class: klass = '',
    ...rest
  }: Props = $props();

  const uid = $props.id();
  const listId = `${uid}-list`;
  const optionId = (i: number) => `${uid}-option-${i}`;
  /** 이어 친 글자로 칠 때까지의 틈(ms). 넘으면 새로 찾는다 */
  const TYPE_GAP_MS = 700;
  /** 배치를 잴 수 없을 때(줄 높이 0) PageUp·PageDown이 움직이는 칸 수 */
  const PAGE_FALLBACK = 8;

  let open = $state(false);
  /** 목록에서 지금 가리키는 항목(값이 아니다) */
  let active = $state(0);
  let list: HTMLElement | null = $state(null);
  let typed = '';
  let typedAt = 0;

  const selected = $derived(options.findIndex((o) => o.value === value));
  const shown = $derived(options[selected] ?? options[0]);

  function show(at = Math.max(0, selected)) {
    if (disabled || options.length === 0) return;
    typed = '';
    active = at;
    open = true;
  }

  function hide() {
    open = false;
  }

  /** 가리키는 항목으로 정하고 닫는다. 꺼진 항목·같은 값이면 닫기만 한다 */
  function commit(i: number) {
    const picked = options[i];
    hide();
    if (!picked || picked.disabled || picked.value === value) return;
    value = picked.value;
    onchange?.(picked.value);
  }

  /** 항목이 목록의 보이는 높이 안에 오게 목록만 스크롤한다(scrollIntoView는 바깥 화면까지 움직인다) */
  function reveal(i: number) {
    const item = list?.children[i];
    if (!list || !(item instanceof HTMLElement)) return;
    const pad = parseFloat(getComputedStyle(list).paddingTop) || 0;
    list.scrollTop = Math.max(item.offsetTop + item.offsetHeight + pad - list.clientHeight, Math.min(list.scrollTop, item.offsetTop - pad));
  }

  function go(i: number) {
    active = i;
    reveal(i);
  }

  function page(): number {
    const row = (list?.children[0] as HTMLElement | undefined)?.offsetHeight;
    return row ? Math.max(1, Math.floor(list!.clientHeight / row)) : PAGE_FALLBACK;
  }

  function type(text: string) {
    const now = performance.now();
    typed = now - typedAt < TYPE_GAP_MS ? typed + text : text;
    typedAt = now;
    const i = findByText(options, active, typed);
    if (i >= 0) go(i);
  }

  function onkeydown(e: KeyboardEvent) {
    if (disabled) return;
    const eat = () => {
      e.preventDefault();
      // 목록이 쓴 키는 대화상자·카드·창 단축키로 새지 않는다(Esc가 두 층을 닫지 않게)
      e.stopPropagation();
    };
    const text = typedText(e);
    if (text !== null) {
      eat();
      if (!open) show();
      type(text);
      return;
    }
    if (isImeKey(e)) return;
    const last = options.length - 1;
    if (!open) {
      // Mod+Enter 등은 화면의 단축키다
      if (e.ctrlKey || e.metaKey) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        eat();
        show();
      } else if (e.key === 'Home' || e.key === 'End') {
        eat();
        show(e.key === 'Home' ? stepIndex(options, last, -last) : stepIndex(options, 0, last));
      }
      return;
    }
    switch (e.key) {
      case 'Escape':
        eat();
        hide();
        break;
      case 'Enter':
      case ' ':
        eat();
        commit(active);
        break;
      case 'Tab':
        // 정하고 다음 칸으로 간다(기본 동작을 막지 않는다)
        commit(active);
        break;
      case 'ArrowDown':
      case 'ArrowUp':
        eat();
        if (e.altKey && e.key === 'ArrowUp') commit(active);
        else go(stepIndex(options, active, e.key === 'ArrowDown' ? 1 : -1));
        break;
      case 'PageDown':
      case 'PageUp':
        eat();
        go(stepIndex(options, active, e.key === 'PageDown' ? page() : -page()));
        break;
      case 'Home':
      case 'End':
        eat();
        go(e.key === 'Home' ? stepIndex(options, last, -last) : stepIndex(options, 0, last));
        break;
    }
  }

  function onclick() {
    // WKWebView는 단추를 눌러도 포커스를 주지 않는다: 키가 이 칸으로 오게 직접 준다
    el?.focus({ preventScroll: true });
    if (open) hide();
    else show();
  }

  /** 붙은 목록: 자리 잡기, 포인터, 칸이 움직이거나 바깥을 누르면 닫기. 모두 닫힐 때 풀린다 */
  function panel(node: HTMLElement) {
    const trigger = el;
    if (!trigger) return;
    const place = () => {
      const r = trigger.getBoundingClientRect();
      const view = { width: document.documentElement.clientWidth, height: window.innerHeight };
      // CSSOM 직접 설정이라 CSP style-src에 걸리지 않는다. 높이 상한은 ui.css 값을 먼저 재고 자리가 모자랄 때만 줄인다
      node.style.maxHeight = '';
      const width = `${Math.min(r.width, view.width - 2 * VIEW_MARGIN)}px`;
      node.style.minWidth = width;
      // 줄 모양은 목록 폭도 줄 폭이다
      if (variant === 'row') node.style.width = width;
      const p = placeList(r, { width: node.offsetWidth, height: node.offsetHeight }, view);
      if (node.offsetHeight > p.maxHeight) node.style.maxHeight = `${p.maxHeight}px`;
      node.style.left = `${p.left}px`;
      node.style.top = `${p.top}px`;
    };
    const spot = () => {
      const r = trigger.getBoundingClientRect();
      return `${r.left},${r.top},${r.width},${r.height}`;
    };
    let at = spot();
    place();
    untrack(() => reveal(active));

    // 위에 끼는 배너·작업 행 때문에 칸이 스크롤 없이 밀리면 따라간다(열린 동안만 돈다)
    let frame = requestAnimationFrame(function follow() {
      if (spot() !== at) {
        at = spot();
        place();
      }
      frame = requestAnimationFrame(follow);
    });
    const indexOf = (e: Event) => {
      const item = (e.target as Element).closest('[role="option"]');
      return item ? [...node.children].indexOf(item) : -1;
    };
    const onMove = (e: PointerEvent) => {
      const i = indexOf(e);
      if (i >= 0 && !options[i]?.disabled) active = i;
    };
    const onPick = (e: MouseEvent) => {
      const i = indexOf(e);
      if (i >= 0 && !options[i]?.disabled) commit(i);
    };
    // 포커스를 칸에 남긴다(목록·스크롤 막대를 눌러도 칸이 포커스를 잃어 닫히지 않게)
    const keepFocus = (e: MouseEvent) => e.preventDefault();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!node.contains(target) && !trigger.contains(target)) hide();
    };
    // 스크롤로 칸이 움직이면 닫는다. 포커스 맞춤처럼 칸이 제자리인 스크롤 알림과 목록 안 스크롤은 지나친다
    const onScroll = (e: Event) => {
      if (e.target !== node && spot() !== at) hide();
    };
    node.addEventListener('pointermove', onMove);
    node.addEventListener('click', onPick);
    node.addEventListener('mousedown', keepFocus);
    // 열린 칸을 다시 누를 때 WKWebView가 포커스를 빼면 닫힌 뒤 click이 다시 연다: 누름이 포커스를 옮기지 않게
    trigger.addEventListener('mousedown', keepFocus);
    trigger.addEventListener('blur', hide);
    window.addEventListener('pointerdown', onDown, true);
    // 다른 앱에서 주소를 끌어 오면 드롭 덮개 위에 목록이 남는다(Menu와 같은 까닭)
    window.addEventListener('dragenter', hide, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', hide);
    const stopEnter = enterMotion(node);
    return () => {
      cancelAnimationFrame(frame);
      stopEnter();
      trigger.removeEventListener('mousedown', keepFocus);
      trigger.removeEventListener('blur', hide);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('dragenter', hide, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', hide);
    };
  }

  // 열린 사이 칸이 꺼지면(요청 중) 닫고, 선택지가 줄면 가리키는 자리를 안으로 당긴다
  $effect(() => {
    if (disabled) hide();
    if (active >= options.length) active = Math.max(0, options.length - 1);
  });
</script>

<span class={['select-wrap', klass]} data-variant={variant}>
  <button
    bind:this={el}
    {...rest}
    type="button"
    class="select"
    role="combobox"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={open ? listId : undefined}
    aria-activedescendant={open ? optionId(active) : undefined}
    aria-label={label}
    aria-labelledby={labelledby}
    aria-invalid={invalid ? 'true' : undefined}
    aria-required={must ? 'true' : undefined}
    {disabled}
    {onclick}
    {onkeydown}
  >
    {#if variant === 'row'}<span class="select-row-label" aria-hidden="true">{label}</span>{/if}
    <span class="select-value">{shown ? withDetail(shown.label, shown.detail) : ''}</span>
    <!-- 폭은 값이 아니라 가장 긴 선택지가 정한다(고를 때마다 칸이 출렁이지 않게). 글은 CSS 생성 내용이라 칸의 글·낭독에 섞이지 않는다.
         data-off: 닫힌 칸이 못 고르는 선택지를 품었는지 하네스(sticky/reason-hidden)가 읽는다 -->
    {#each options as option (option.value)}<span class="select-size" data-label={withDetail(option.label, option.detail)} data-off={option.disabled ? '' : undefined} aria-hidden="true"></span>{/each}
  </button>
  <Icon name="chevron-down" size="sm" />
  {#if open}
    <div id={listId} class="select-list" role="listbox" tabindex="-1" aria-label={label} aria-labelledby={labelledby} bind:this={list} {@attach panel}>
      {#each options as option, i (option.value)}
        <div
          id={optionId(i)}
          class="select-option"
          role="option"
          aria-selected={i === selected}
          aria-disabled={option.disabled ? 'true' : undefined}
          data-active={i === active ? '' : undefined}
        >
          <Icon name="check" size="sm" />
          <span>{option.label}{#if option.note}{' '}<span class="select-note">{option.note}</span>{/if}</span>
          {#if option.detail}{' '}<span class="select-detail num">{option.detail}</span>{/if}
        </div>
      {/each}
    </div>
  {/if}
</span>

<style>
  /* 줄 모양: 테두리 없이 줄 전체가 단추다. 값은 오른쪽 끝, 꺾쇠는 그 뒤 */
  .select-wrap[data-variant='row'] {
    display: flex;
    width: 100%;
  }
  .select-wrap[data-variant='row'] > .select {
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: var(--space-8);
    min-height: calc(var(--row-h) + var(--space-4));
    padding-block: var(--space-4);
    padding-inline: var(--space-12) calc(var(--space-12) + var(--icon-sm) + var(--space-8));
    border-color: transparent;
    background: transparent;
  }
  /* 낮은 창에서는 36(RowButton과 같다) */
  @media (max-height: 560px) {
    .select-wrap[data-variant='row'] > .select {
      min-height: var(--row-h);
    }
  }
  .select-wrap[data-variant='row'] > .select:not([disabled]):hover {
    background: var(--surface-2);
  }
  .select-wrap[data-variant='row'] > .select:not([disabled]):active,
  .select-wrap[data-variant='row'] > .select[aria-expanded='true'] {
    background: var(--surface-pressed);
  }
  .select-wrap[data-variant='row'] > .select:focus-visible {
    outline-offset: -2px;
  }
  /* 줄과 같은 폭이라 좁다: 꼬리말이 접히지 않게 사이와 오른쪽 여백을 줄인다 */
  .select-wrap[data-variant='row'] .select-option {
    gap: var(--space-4);
    padding-inline-end: var(--space-8);
  }
  .select-wrap[data-variant='row'] .select-detail {
    padding-inline-start: 0;
  }
  .select-row-label {
    grid-area: 1 / 1;
    color: var(--fg-muted);
  }
  .select-wrap[data-variant='row'] .select-value,
  .select-wrap[data-variant='row'] .select-size {
    grid-area: 1 / 2;
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  .select[disabled] > .select-row-label {
    color: var(--fg-disabled);
  }
  .select-detail {
    white-space: nowrap;
    margin-inline-start: auto;
    padding-inline-start: var(--space-12);
    color: var(--fg-muted);
  }
</style>
