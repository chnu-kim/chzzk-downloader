// 복사 성공 피드백(patterns.md §1.2 "복사 완료", README D37, DC-16·DC-F1.7·DC-F3.2): 토스트를 띄우지 않고 누른 단추의 라벨을
// `action.copied`로 `COPIED_LABEL_MS` 동안 바꾼다. 라벨 바뀜은 낭독되지 않으므로 같은 글을 상주 라이브 영역으로 한 번 읽는다.
// 단추가 사라지는 자리(작업 행 메뉴 항목)는 라벨을 바꿀 단추가 없어 낭독만 한다(app.md 구현 중 변경 154).
import { t } from './copy/ko';
import { announcer } from './stores/announce.svelte';
import { COPIED_LABEL_MS } from './timing';

/**
 * 복사가 끝났음을 낭독한다(라벨 전환과 함께, 또는 라벨을 바꿀 단추가 없는 자리에서 홀로).
 * 같은 틱에 올라온 경로 경고 토스트(`toast.reportHasPath`)의 낭독을 덮어쓰지 않게 `lead`로 그 앞에 붙인다(DC-F3.2)
 */
export function announceCopied(): void {
  announcer.lead(t('action.copied'));
}

/** 단추 하나의 "복사했어요" 라벨 상태. 컴포넌트가 하나씩 갖고 사라질 때 `dispose()`한다 */
export class CopiedLabel {
  on = $state(false);
  #timer: ReturnType<typeof setTimeout> | null = null;

  /** 복사에 성공했다: 라벨을 바꾸고 낭독한다. 이어서 다시 누르면 2초를 처음부터 센다 */
  flash(): void {
    this.on = true;
    announceCopied();
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.on = false;
      this.#timer = null;
    }, COPIED_LABEL_MS);
  }

  /** 라벨을 곧바로 되돌린다(복사한 내용이 무효가 됐을 때) */
  reset(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.on = false;
  }

  dispose(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }
}
