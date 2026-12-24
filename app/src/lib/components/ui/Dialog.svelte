<script lang="ts" module>
  import type { Snippet } from 'svelte';
  import type { DialogAction, DialogOpener } from './vocab';

  export interface DialogProps {
    open: boolean;
    title: string;
    /** 오른쪽 끝 · 채움 · 기본 포커스 · 안전한 쪽(아무것도 바꾸지 않는 결과). `loading`은 진행 중인 동작을 막는다 */
    primary: DialogAction & { loading?: boolean };
    /** 왼쪽 · 실행 쪽. danger면 버튼 줄 왼쪽 끝으로 간다 */
    secondary?: DialogAction & { tone?: 'neutral' | 'danger'; loading?: boolean };
    /** Esc·닫기: 어떤 동작도 부르지 않고 닫기만 한다(결과는 primary와 같다) */
    onclose: () => void;
    /** 연 요소가 닫힐 때 사라졌으면 포커스를 둘 곳(F-4). 없으면 그대로 둔다(공용 modalLayer의 `returnFocus`) */
    returnFocus?: () => void;
    /**
     * 층이 다 내려간 뒤(퇴장 전환 끝 → 연 요소로 포커스 복귀 뒤) 한 번 부른다. 닫은 뒤 포커스·스크롤을 정하는 쪽이 복귀의 포커스 스크롤에
     * 덮이지 않게 이 뒤에 한다(D7 닫기, app.md 구현 중 변경 911)
     */
    onclosed?: () => void;
    /**
     * 연 쪽(DC-09 09.4). `user`(기본): 첫 포커스 링은 UA 휴리스틱을 따른다(키보드로 열면 보임, 포인터로 열면 안 보임).
     * `app`: 사람의 동작 없이 앱이 연 대화상자(D1 창 닫기 요청·D3 이전 설정 등). 첫 포커스에 표식 `data-focus-ring`을 달아
     * 휴리스틱과 무관하게 링을 그리고(app.css), 포커스가 떠나면 뗀다
     */
    opener?: DialogOpener;
    /**
     * 대화상자 종류 이름(예: D9 'shutdownCountdown'). 대기열 맨 앞에서 실제로 보이는 대화상자의 이름이 `dialogFront.kind`다:
     * 시간이 지나면 실행되는 창(D9)은 이 신호로 "보인 시간"을 센다(DC-73)
     */
    kind?: string;
    /**
     * 설명(`aria-describedby`)으로 이을 본문 첫 블록 수(UI 개편 DC-67 67.4). 기본 1 = 본문 첫 문단 하나(질문·결과를 말하는 문장).
     * D7은 2(이름 블록 + 비가역 문장). 본문의 첫 블록들은 목록·확인란·펼침·링크를 품지 않는 문단이어야 한다
     */
    describe?: 1 | 2;
    children?: Snippet;
  }

  // 모달 둘 겹침 금지(components.md §2.10, DC-73): 한 번에 하나. 뒤에 온 대화상자는 먼저 것이 닫힐 때까지 기다린다(FIFO)
  interface Slot {
    kind: string | null;
    grant: () => void;
  }
  let holder: Slot | null = null;
  const pending: Slot[] = [];

  /**
   * 지금 보이는(대기열 맨 앞, `[aria-modal=true]`가 이것 하나) 대화상자의 종류 이름. 없거나 이름 없는 대화상자면 null.
   * D9(f6 카운트다운)의 실행 요청은 이 값이 D9인 누적 시간이 30초가 될 때만 나간다(DC-73, F6-M2가 센다)
   */
  export const dialogFront: { kind: string | null } = $state({ kind: null });

  function acquire(slot: Slot) {
    if (holder) pending.push(slot);
    else {
      holder = slot;
      dialogFront.kind = slot.kind;
      slot.grant();
    }
  }

  function release(slot: Slot) {
    if (holder === slot) {
      holder = pending.shift() ?? null;
      dialogFront.kind = holder?.kind ?? null;
      holder?.grant();
    } else {
      const i = pending.indexOf(slot);
      if (i >= 0) pending.splice(i, 1);
    }
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import Button from './Button.svelte';
  import { enterMotion, isImeKey, leaveMotion, trapTab } from './focus';
  import { modalLayer } from './modalLayer';

  let { open, title, primary, secondary, onclose, returnFocus, onclosed, opener = 'user', kind, describe = 1, children }: DialogProps =
    $props();

  const uid = $props.id();
  const titleId = `${uid}-title`;
  const bodyId = `${uid}-body`;

  // visible: 실제로 DOM에 있다(대기열을 통과했고 퇴장이 끝나지 않았다)
  let visible = $state(false);
  let primaryEl = $state<HTMLButtonElement | null>(null);
  let box = $state<HTMLElement | null>(null);
  let scrimEl: HTMLElement | null = null;
  let held = false;
  let attached = false;

  /**
   * 본문 첫 `describe`개 블록에 id를 달고 대화상자의 `aria-describedby`로 잇는다(DC-67 67.4).
   * 본문 전체(`.dialog-body`)를 잇지 않는 까닭: 목록·확인란이 함께 낭독되지 않게 질문·결과 문장만 읽힌다
   */
  function describedBy(el: HTMLElement) {
    const ids = [...el.children].slice(0, describe).map((c, i) => {
      if (!c.id) c.id = `${bodyId}-${i}`;
      return c.id;
    });
    const dlg = el.closest('.dialog');
    if (ids.length) dlg?.setAttribute('aria-describedby', ids.join(' '));
    return () => dlg?.removeAttribute('aria-describedby');
  }

  // 본문이 넘쳐 스크롤될 때만 키보드로 닿게 한다(axe scrollable-region-focusable)
  function scrollable(el: HTMLElement) {
    const update = () => {
      if (el.scrollHeight > el.clientHeight) el.tabIndex = 0;
      else el.removeAttribute('tabindex');
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }
  let cancelLeave: (() => void) | null = null;
  let leaving = false;

  const slot: Slot = {
    // svelte-ignore state_referenced_locally
    kind: kind ?? null,
    grant: () => {
      visible = true;
    },
  };

  $effect(() => {
    const wantOpen = open;
    untrack(() => {
      if (wantOpen) {
        // 퇴장 중에 다시 열렸으면 퇴장을 취소한다
        if (leaving) {
          cancelLeave?.();
          leaving = false;
          cancelLeave = null;
        }
        if (!held) {
          held = true;
          acquire(slot);
        }
      } else if (held) {
        if (!visible || !scrimEl) {
          // 아직 뜨지 못한 채 닫혔다
          visible = false;
          held = false;
          release(slot);
        } else if (!leaving) {
          leaving = true;
          const cancel = leaveMotion(scrimEl, () => {
            leaving = false;
            cancelLeave = null;
            visible = false; // DOM이 떨어지면 layer 정리가 슬롯을 놓는다
          });
          if (leaving) cancelLeave = cancel;
        }
      }
    });
  });

  // 대화상자가 통째로 사라질 때 대기열에서 빠진다
  $effect(() => () => {
    cancelLeave?.();
    if (!attached) release(slot);
  });

  /**
   * `.scrim`을 모달 층으로 올린다(body 직속으로 옮기고 맨 위 층 말고는 inert, 공용 `modalLayer`).
   * 정리: 층 내리기(inert 다시 계산 → 요소 떼기 → 연 요소로 포커스 복귀) → 슬롯 반납(다음 대기 대화상자가 뜬다).
   */
  function layer(el: HTMLElement) {
    scrimEl = el;
    attached = true;
    // opener는 넘기지 않는다(기본 = 붙을 때의 activeElement). returnFocus는 닫힐 때의 최신 prop을 읽는다
    const stopLayer = modalLayer(el, { returnFocus: () => returnFocus?.() });
    const stopEnter = enterMotion(el);
    // 열리면 늘 primary에 포커스. 사람이 열었으면 링은 :focus-visible 휴리스틱에 맡기고, 앱이 열었으면 표식으로 링을 강제한다
    queueMicrotask(() => {
      if (opener === 'app' && primaryEl) markRing(primaryEl);
      (primaryEl ?? box)?.focus();
    });
    return () => {
      stopEnter();
      stopLayer();
      onclosed?.();
      scrimEl = null;
      attached = false;
      held = false;
      release(slot);
    };
  }

  /** 첫 포커스 링 표식(app.css `[data-focus-ring]:focus`). 포커스가 떠나면 떼어 다음부터는 휴리스틱을 따른다 */
  function markRing(el: HTMLElement) {
    el.setAttribute('data-focus-ring', '');
    el.addEventListener('blur', () => el.removeAttribute('data-focus-ring'), { once: true });
  }

  function onkeydown(e: KeyboardEvent) {
    if (isImeKey(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      // 길게 누른 Esc는 한 층만 닫는다: 대화상자가 닫힌 뒤 포커스가 돌아간 아래 층(편집 화면)을 반복 keydown이 닫지 않게 한다(RE16)
      if (!e.repeat) onclose();
      return;
    }
    // Mod+Enter(카드·편집 화면의 적용·받기 단축키)는 대화상자 안에서 아무 동작도 없다: 포커스한 단추를 누르지 않고 아래 층에도
    // 새지 않는다(UI 개편 DC-48 ②, 초안 버리기 확인에서 [구간 적용하기]가 돌지 않게. 모든 대화상자에 같은 규칙)
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // 포커스가 버튼이 아닐 때 Enter는 아무것도 하지 않는다(버튼 위 Enter는 네이티브 클릭). 펼침 요약(summary)도 Enter가 자기를
    // 여닫는 네이티브 동작이라 막지 않는다(D10 '보낼 내용' 펼침, app.md 구현 중 변경 503). 어느 쪽도 primary를 실행하지 않는다
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLElement && e.target.tagName === 'SUMMARY')) {
      e.preventDefault();
      return;
    }
    trapTab(e, e.currentTarget as HTMLElement);
  }
</script>

{#if visible}
  <!-- 막(바깥) 누름은 닫지 않고 포커스도 대화상자 안에 남긴다(DC-73): 막 위의 mousedown이 포커스를 body로 옮기지 않게 막는다 -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="scrim" {@attach layer} onmousedown={(e) => e.target === e.currentTarget && e.preventDefault()}>
    <div
      class="dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabindex="-1"
      data-focus-container
      bind:this={box}
      {onkeydown}
    >
      <h2 id={titleId}>{title}</h2>
      {#if children}<div class="dialog-body" {@attach scrollable} {@attach describedBy}>{@render children()}</div>{/if}
      <div class="actions">
        {#if secondary}
          <Button
            variant="secondary"
            tone={secondary.tone ?? 'neutral'}
            loading={secondary.loading}
            onclick={secondary.onclick}
          >
            {secondary.label}
          </Button>
        {/if}
        <Button variant="primary" bind:el={primaryEl} loading={primary.loading} onclick={primary.onclick}>
          {primary.label}
        </Button>
      </div>
    </div>
  </div>
{/if}
