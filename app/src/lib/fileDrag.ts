// 받은 파일을 창 밖으로 끌어 놓기(app.md 구현 중 변경 1009). 줄을 끌기 시작하면 웹뷰의 끌기를 멈추고 셸의 파일 끌기로 바꾼다.
// 끌지 못하는 사람에게는 [파일 열기]와 폴더 단추가 같은 일을 한다.
import type { Attachment } from 'svelte/attachments';
import type { DragPicture } from './api';
import { dragPicture } from './dragPicture';
import { platform } from './stores/platform.svelte';

export type DragOut = (picture: DragPicture | null) => Promise<unknown>;

/** `call`이 null이면 끌 수 없는 줄이다. `title`은 끄는 동안 커서를 따라다니는 그림에 적는다 */
export function fileDrag(call: DragOut | null, title: string): Attachment<HTMLElement> | undefined {
  if (!call || platform.known !== 'windows') return undefined;
  return (el) => {
    el.draggable = true;
    // 단추에서 누르기 시작했다: 손이 흔들린 것이지 끄는 것이 아니다
    let onButton = false;
    const press = (e: PointerEvent) => (onButton = (e.target as Element).closest('button') !== null);
    const start = (e: DragEvent) => {
      // 줄 안의 그림이나 링크가 아니라 파일이 나간다
      e.preventDefault();
      if (!onButton) void dragPicture(el, title).then(call);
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
