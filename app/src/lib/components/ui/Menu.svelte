<script lang="ts" module>
  import type { IconName } from './icons';
  import type { NameProps, Size } from './vocab';

  export interface MenuItem {
    id: string;
    label: string;
    icon?: IconName;
    /** danger: 확인 없이 되돌릴 수 없는 동작("처음부터 다시 받기"). 글자가 danger이고 지우는 동작 묶음에 든다 */
    tone?: 'neutral' | 'danger';
    /**
     * 지우는 동작 묶음(UI 개편 DC-52 ⑤): 맨 아래에 모이고 묶음 위에 구분선 하나. danger 항목은 늘 이 묶음이다.
     * 톤과 따로인 까닭: [목록에서 지우기]는 neutral(확인·되돌리기가 있다)이어도 지우는 동작이다
     */
    separated?: boolean;
    disabled?: boolean;
    /** 있으면 여럿 가운데 하나를 고르는 항목이다(`menuitemradio`). 메뉴를 열면 고른 항목에 초점이 간다 */
    checked?: boolean;
    /** 묶음의 이름(읽는 말). 이어진 같은 이름끼리 한 묶음이다. 묶음은 길면 그 안에서만 스크롤하고 앞뒤에 선이 있다 */
    group?: string;
    /** 채널 표시(Avatar)의 채널 ID. 이름은 `label` */
    avatar?: string;
    /** 채널 표시의 프로필 사진 주소 */
    photo?: string | null;
    onclick: () => void;
  }

  export type MenuProps = Extract<NameProps, { label: string }> & {
    items: MenuItem[];
    size?: Exclude<Size, 'lg'>;
    el?: HTMLButtonElement | null;
    /** 트리거의 tabindex. 작업 행처럼 roving 목록 안의 트리거는 현재 행이 아니면 -1이다(UI 개편 DC-59) */
    tabindex?: number;
    /**
     * 트리거에서 ↑↓가 메뉴를 여는가(기본 참). 작업 행은 ↑↓를 이웃 행 이동에 쓰므로 끈다(DC-59).
     * 끄면 ↑↓는 트리거가 받지 않고 위로 올라간다. Enter·Space·누름으로는 그대로 연다
     */
    arrowOpens?: boolean;
    /** 글자 트리거 단추에 그대로 붙이는 속성(data-* 표식 등) */
    triggerAttrs?: Record<string, string | boolean>;
    /** 열릴 때 한 번 */
    onopen?: () => void;
  } & (
      | { trigger?: 'icon'; icon?: 'ellipsis' | 'settings'; text?: never; avatar?: never; photo?: never }
      | {
          trigger: 'text';
          text: string;
          icon?: never;
          /** 글 앞의 채널 표시(채널 ID) */
          avatar?: string;
          /** 채널 표시의 프로필 사진 주소 */
          photo?: string | null;
        }
    );
</script>

<script lang="ts">
  import Avatar from './Avatar.svelte';
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import IconButton from './IconButton.svelte';
  import { enterMotion, isImeKey } from './focus';

  let {
    label,
    items,
    size = 'md',
    el = $bindable(null),
    icon = 'ellipsis',
    trigger = 'icon',
    text = '',
    avatar,
    photo,
    triggerAttrs = {},
    tabindex,
    arrowOpens = true,
    onopen,
  }: MenuProps = $props();

  const uid = $props.id();
  const panelId = `${uid}-menu`;

  let open = $state(false);
  let list: HTMLElement | null = $state(null);
  let placement = $state<'bottom' | 'top'>('bottom');

  // 지우는 동작 묶음은 맨 아래로(components.md §2.9, DC-52 ⑤). 묶음 안 순서는 받은 그대로
  const grouped = (i: MenuItem) => i.separated === true || i.tone === 'danger';
  const ordered = $derived([...items.filter((i) => !grouped(i)), ...items.filter(grouped)]);

  /** 이어진 같은 묶음끼리 모은 것. 선은 지우는 동작 묶음 위와 `group`이 바뀌는 자리에 있다 */
  const chunks = $derived.by(() => {
    const out: { key: string; group?: string; line: boolean; items: MenuItem[] }[] = [];
    for (const item of ordered) {
      const last = out[out.length - 1];
      const prev = last?.items[last.items.length - 1];
      if (last && prev && last.group === item.group && grouped(prev) === grouped(item)) last.items.push(item);
      else out.push({ key: item.id, group: item.group, line: prev !== undefined, items: [item] });
    }
    return out;
  });
  const choosing = $derived(items.some((i) => i.checked !== undefined));

  function entries(): HTMLElement[] {
    return list ? [...list.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]')] : [];
  }

  function show(focusIndex: number) {
    open = true;
    onopen?.();
    queueMicrotask(() => {
      const e = entries();
      const picked = focusIndex === 0 ? e.findIndex((x) => x.getAttribute('aria-checked') === 'true') : -1;
      // 메뉴를 여는 것으로 둘레(목록·항목)가 스크롤되지 않게
      const to = e[picked >= 0 ? picked : (focusIndex + e.length) % e.length];
      to?.focus({ preventScroll: true });
      // 긴 채널 묶음은 그 묶음만 스크롤한다
      const box = to?.closest<HTMLElement>('.menu-group');
      if (to && box) box.scrollTop = to.offsetTop - (box.clientHeight - to.offsetHeight) / 2;
    });
  }

  function hide(returnFocus = true) {
    open = false;
    placement = 'bottom';
    floatAt = null;
    if (returnFocus) el?.focus();
  }

  function select(item: MenuItem) {
    // aria-disabled 항목은 포커스는 받지만 실행하지 않는다
    if (item.disabled) return;
    hide();
    item.onclick();
  }

  function onTriggerKey(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.key === 'Enter' || e.key === ' ' || (arrowOpens && e.key === 'ArrowDown')) {
      e.preventDefault();
      show(0);
    } else if (arrowOpens && e.key === 'ArrowUp') {
      e.preventDefault();
      show(-1);
    }
  }

  function onListKey(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    const all = entries();
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      hide();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      all[(i + 1) % all.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      all[(i - 1 + all.length) % all.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      all[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      all[all.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      hide(false);
    }
  }

  /** 메뉴 패널이 창 가장자리와 띄울 최소 간격(px, --space-8과 같은 값) */
  const MENU_VIEW_MARGIN = 8;

  /** 패널을 자르는 가장 가까운 스크롤 조상의 위아래 변(없으면 창). 스크롤 영역 위의 툴바 밑으로 뒤집지 않고, 아래 막대 밑에 깔리지 않게 쓴다 */
  function clipOf(from: Element | null): { top: number; bottom: number } {
    for (let e = from?.parentElement ?? null; e; e = e.parentElement) {
      if (!/auto|scroll|hidden|clip/.test(getComputedStyle(e).overflowY)) continue;
      const r = e.getBoundingClientRect();
      return { top: Math.max(0, r.top), bottom: Math.min(window.innerHeight, r.bottom) };
    }
    return { top: 0, bottom: window.innerHeight };
  }

  /** 창 기준으로 띄웠을 때의 단추 윗변(안 띄웠으면 null). 둘레가 스크롤돼 단추에서 떨어지면 닫는다. 열기 전에 끝난 스크롤의 늦은 이벤트로는 닫지 않는다 */
  let floatAt: number | null = null;

  // 창 밖으로 나가면 위로 뒤집는다(JS 측정). 위로 뒤집어도 자르는 스크롤 영역 윗변 안에 다 들어올 때만 뒤집는다:
  // 320×231에서 위로 뒤집은 목록 행 메뉴의 첫 항목이 스크롤 영역 밖(툴바 밑)으로 잘려 누를 수 없었다(세 레인 합친 뒤 menu/covered).
  // 등장 전환은 enterMotion
  function place(panel: HTMLElement) {
    const rect = panel.getBoundingClientRect();
    const triggerRect = el?.getBoundingClientRect();
    const clip = clipOf(el);
    if (triggerRect && rect.bottom > clip.bottom) {
      if (triggerRect.top - rect.height >= clip.top) placement = 'top';
      else if (rect.height > 0) {
        // 위아래 어느 쪽도 스크롤 영역 안에 다 안 들어온다(펼친 다운로드 목록의 한두 행): 잘리지 않게 창 기준으로 띄운다
        const gap = rect.top - triggerRect.bottom;
        const room = window.innerHeight - 2 * MENU_VIEW_MARGIN;
        const height = Math.min(rect.height, room);
        const below = rect.top + height <= window.innerHeight - MENU_VIEW_MARGIN;
        const top = below ? rect.top : Math.max(MENU_VIEW_MARGIN, triggerRect.top - gap - height);
        floatAt = triggerRect.top;
        Object.assign(panel.style, { position: 'fixed', top: `${top}px`, right: `${window.innerWidth - rect.right}px`, bottom: 'auto', maxHeight: `${room}px`, overflowY: 'auto' });
        if (rect.left < MENU_VIEW_MARGIN) panel.style.right = `${Math.max(MENU_VIEW_MARGIN, window.innerWidth - MENU_VIEW_MARGIN - rect.width)}px`;
        return enterMotion(panel);
      }
    }
    // 트리거 오른쪽 끝에 맞춘 패널이 창 왼쪽 밖으로 나가면(아주 크게 320, carryover 45) 창 안으로 민다.
    // 오른쪽 여백을 넘지 않는 만큼만 민다. CSSOM 직접 설정이라 CSP style-src에 걸리지 않는다(EditorTimeline과 같은 방식)
    const shift = Math.min(MENU_VIEW_MARGIN - rect.left, window.innerWidth - MENU_VIEW_MARGIN - rect.right);
    if (rect.left < MENU_VIEW_MARGIN && shift > 0) panel.style.right = `${-shift}px`;
    return enterMotion(panel);
  }

  // 바깥을 누르면 닫는다. 끌기가 창에 들어와도 닫는다: 다른 앱으로 갔다(웹뷰에 pointerdown이 오지 않는다) 주소를 끌어 오면
  // 메뉴(--z-menu 45)가 드롭 덮개(--z-drop 30) 위에 남기 때문이다(app.md 구현 중 변경 181 ⑥, 리뷰 M9b D2)
  $effect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!list?.contains(target) && !el?.contains(target)) hide(false);
    };
    const onDrag = () => hide(false);
    const onScroll = (e: Event) => {
      if (floatAt !== null && !list?.contains(e.target as Node) && Math.abs((el?.getBoundingClientRect().top ?? floatAt) - floatAt) > 1) hide(false);
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('dragenter', onDrag, true);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('dragenter', onDrag, true);
    };
  });
</script>

{#snippet row(item: MenuItem)}
  <button
    type="button"
    role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
    aria-checked={item.checked}
    tabindex="-1"
    class="menu-item {item.tone === 'danger' ? 'tone-danger' : ''}"
    aria-disabled={item.disabled ? 'true' : undefined}
    onclick={() => select(item)}
  >
    {#if item.avatar !== undefined}<Avatar name={item.label} seed={item.avatar} src={item.photo} size={24} />{/if}
    {#if item.icon}<Icon name={item.icon} size="sm" />{/if}
    <span class="menu-item-text">{item.label}</span>
    {#if item.checked}<Icon name="check" size="sm" />{/if}
  </button>
{/snippet}

<span class="menu-wrap">
  {#if trigger === 'text'}
    <!-- 보이는 글자가 이름이다(계정 메뉴, DC-03 되돌림). 패널 이름은 label -->
    <Button
      {...triggerAttrs}
      bind:el
      variant="ghost"
      {size}
      {tabindex}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={panelId}
      onclick={() => (open ? hide() : show(0))}
      onkeydown={onTriggerKey}
    >
      {#if avatar !== undefined}<Avatar name={text} seed={avatar} src={photo} size={24} />{/if}
      <span class="menu-text">{text}</span>
      <Icon name="chevron-down" size="sm" />
    </Button>
  {:else}
    <IconButton
      bind:el
      {icon}
      {label}
      {size}
      {tabindex}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={panelId}
      onclick={() => (open ? hide() : show(0))}
      onkeydown={onTriggerKey}
    />
  {/if}
  {#if open}
    <div
      id={panelId}
      class="menu"
      data-choosing={choosing ? '' : undefined}
      role="menu"
      aria-label={label}
      tabindex="-1"
      data-placement={placement === 'top' ? 'top' : undefined}
      bind:this={list}
      onkeydown={onListKey}
      {@attach place}
    >
      {#each chunks as chunk (chunk.key)}
        {#if chunk.line}<hr class="menu-separator" />{/if}
        {#if chunk.group !== undefined}
          <div class="menu-group" role="group" aria-label={chunk.group}>
            {#each chunk.items as item (item.id)}{@render row(item)}{/each}
          </div>
        {:else}
          {#each chunk.items as item (item.id)}{@render row(item)}{/each}
        {/if}
      {/each}
    </div>
  {/if}
</span>

<style>
  /* 고르는 메뉴(채널): 폭이 정해져 있고 긴 이름은 감는다. 고른 것의 체크는 줄 끝 */
  .menu[data-choosing] {
    /* 270 */
    width: min(16.875rem, calc(100vw - 2 * var(--space-8)));
  }
  .menu[data-choosing] .menu-item {
    width: 100%;
    min-height: calc(var(--control-h-lg) + var(--space-4));
    padding-block: var(--space-4);
    white-space: normal;
  }
  .menu[data-choosing] .menu-item-text {
    min-width: 0;
    flex: 1;
    overflow-wrap: anywhere;
  }
  .menu-item[aria-checked='true'] {
    font-weight: var(--weight-strong);
  }
  /* 묶음이 스크롤되어 바깥에 그리는 테두리는 잘린다 */
  .menu-item:focus-visible {
    outline-offset: -2px;
  }
  .menu-group {
    position: relative;
    /* 290 */
    max-height: 18.125rem;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
</style>
