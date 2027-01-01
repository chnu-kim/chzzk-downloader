// 받은 파일을 창 밖으로 끌어 놓기(app.md 구현 중 변경 1009). 줄을 끌기 시작하면 웹뷰의 끌기를 멈추고 셸의 파일 끌기로 바꾼다.
// 끌지 못하는 사람에게는 [파일 열기]와 폴더 단추가 같은 일을 한다.
import type { Attachment } from 'svelte/attachments';
import { platform } from './stores/platform.svelte';

/** `call`이 null이면 끌 수 없는 줄이다 */
export function fileDrag(call: (() => Promise<unknown>) | null): Attachment<HTMLElement> | undefined {
  if (!call || platform.known !== 'windows') return undefined;
  return (el) => {
    el.draggable = true;
    const start = (e: DragEvent) => {
      // 줄 안의 그림이나 링크가 아니라 파일이 나간다
      e.preventDefault();
      void call();
    };
    el.addEventListener('dragstart', start);
    return () => {
      el.removeEventListener('dragstart', start);
      el.removeAttribute('draggable');
    };
  };
}
