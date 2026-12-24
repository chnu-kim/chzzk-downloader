<script lang="ts">
  // 토스트 하나(components.md §2.13): Notice variant="toast". role은 없다. 낭독은 토스트 store가 상주 LiveAnnouncer로 한다(ADR-0033).
  // 수명 타이머 멈춤은 묶음 단위다(Toaster, DC-60 ⑤).
  // - [✕]는 늘 첫 줄 끝이다. 글(최소 12글자 폭)과 동작 단추·[✕]가 한 줄에 안 들어가면 동작 단추만 글 아래 자기 줄(끝 정렬)로
  //   내려간다(`data-stack`, DC-60 ⑬). 판정은 실제 폭으로 한다(라벨 길이·글자 크기에 따라 다르다).
  // - 포커스가 토스트 안이면 Esc = 이 토스트 닫기(`dismiss`). 이벤트를 멈춰 창 단축키의 카드 닫기·설정 → 홈이 돌지 않는다(DC-60 ⑰).
  import { ariaShortcut, shortcutTitle } from '../../platform';
  import { platform } from '../../stores/platform.svelte';
  import type { ToastCloseReason, ToastItem } from '../../stores/toast.svelte';
  import { isImeKey } from './focus';
  import Notice from './Notice.svelte';
  import type { NoticeAction } from './vocab';

  interface Props {
    item: ToastItem;
    /** 닫힘. 동작 버튼은 `'action'`, [×]·Esc는 `'dismiss'` */
    onclose: (reason?: ToastCloseReason) => void;
    /** Mod+Z 대상(보이는 되돌리기 가운데 가장 최근)의 id. 대상만 단축키를 알린다(Z 키 aria-keyshortcuts 요소 ≤ 1). 없으면 이 장이 대상 */
    undoTarget?: number | null;
  }

  let { item, onclose, undoTarget }: Props = $props();

  // 동작 버튼은 실행하고 닫는다
  const actions = $derived<NoticeAction[] | undefined>(
    item.action
      ? [
          {
            id: 'action',
            label: item.action.label,
            // 보이는 되돌리기 토스트의 [되돌리기]만 Mod+Z를 알린다(DC-08 ①·④). 둘 이상 보이면 가장 최근 것 하나만(DC-60 ⑥, Toaster가 고른다)
            ...(item.undo && (undoTarget === undefined || undoTarget === item.id)
              ? { shortcut: { aria: ariaShortcut(platform.os, 'undo'), title: shortcutTitle(platform.os, 'undo', item.action.label) } }
              : {}),
            onclick: () => {
              item.action?.run();
              onclose('action');
            },
          },
        ]
      : undefined,
  );

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || isImeKey(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) onclose('dismiss');
  }
</script>

{#snippet message()}{item.message}{/snippet}

<!-- 토스트 종류 = Notice 톤(DC-16): 아이콘은 톤이 정한다(완료 = 체크) -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="toast-slot" data-toast={item.id} {onkeydown}>
  <Notice variant="toast" tone={item.kind} {actions} onclose={() => onclose('dismiss')}>{@render message()}</Notice>
</div>
