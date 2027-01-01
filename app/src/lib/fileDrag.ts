// 받은 파일을 창 밖으로 끌어 놓기(app.md 구현 중 변경 1009). 줄을 끌기 시작하면 웹뷰의 끌기를 멈추고 셸의 파일 끌기로 바꾼다.
// 끌지 못하는 사람에게는 [파일 열기]와 폴더 단추가 같은 일을 한다.
import type { Attachment } from 'svelte/attachments';
import type { DragPicture } from './api';
import { isImeKey } from './components/ui/focus';
import { dragPicture } from './dragPicture';
import { platform } from './stores/platform.svelte';

/** 끌기를 취소한 Esc가 셸의 답보다 늦게 웹뷰에 올 수 있는 시간 */
const ESC_LATE_MS = 300;

/** 끌기를 취소한 Esc는 웹뷰에도 온다: 보던 화면까지 닫지 않게 끄는 동안 받아 둔다 */
async function keepEscape(run: () => Promise<unknown>) {
  const eat = (e: KeyboardEvent) => {
    if (isImeKey(e) || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', eat, true);
  try {
    await run();
  } finally {
    setTimeout(() => window.removeEventListener('keydown', eat, true), ESC_LATE_MS);
  }
}

export type DragOut = (picture: DragPicture | null) => Promise<unknown>;

/** `call`이 null이면 끌 수 없는 줄이다. `title`은 끄는 동안 커서를 따라다니는 그림에 적고, `count`는 함께 나가는 파일 수다 */
export function fileDrag(call: DragOut | null, title: string, count = 1): Attachment<HTMLElement> | undefined {
  if (!call || platform.known !== 'windows') return undefined;
  return (el) => {
    el.draggable = true;
    // 단추나 확인란에서 누르기 시작했다: 손이 흔들린 것이지 끄는 것이 아니다
    let onButton = false;
    const press = (e: PointerEvent) => (onButton = (e.target as Element).closest('button, label') !== null);
    const start = (e: DragEvent) => {
      // 줄 안의 그림이나 링크가 아니라 파일이 나간다
      e.preventDefault();
      if (!onButton) void keepEscape(async () => call(await dragPicture(el, title, count)));
    };
    el.addEventListener('pointerdown', press);
    el.addEventListener('dragstart', start);
    return () => {
      el.removeEventListener('pointerdown', press);
      el.removeEventListener('dragstart', start);
      el.removeAttribute('draggable');
    };
  };
}
