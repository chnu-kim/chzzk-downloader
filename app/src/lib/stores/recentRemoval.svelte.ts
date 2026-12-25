// 최근 영상 [×]의 지연 삭제(app.md 구현 중 변경 963). 작업 목록 [목록에서 지우기]와 같은 방식(patterns.md §4, DC-61):
// 바로 숨기고 [되돌리기] 토스트를 올린 뒤, 토스트가 되돌리기 말고 닫히면 셸에서 지운다.
// 숨김·저장 줄은 화면(InputPanel) 수명이 아니라 앱 수명이다: 설정에 다녀와 홈이 다시 그려져도 숨긴 항목이 되살아나지 않고
// 같은 항목이 두 번 지워지지 않는다. 지우기를 기다리는 동안 같은 주소를 다시 불러오면 지우기를 거둔다(다시 쓰려는 항목을 지우지 않게).
import { SvelteSet } from 'svelte/reactivity';
import { t } from '../copy/ko';
import { clipGraphemes } from '../format/display';
import { NOTIFY_TITLE_MAX_GRAPHEMES } from '../timing';
import { removedManyText } from './jobs.svelte';
import { settings } from './settings.svelte';
import { toasts } from './toast.svelte';

class RecentRemoval {
  /** 숨긴(지우기를 기다리는) 주소 */
  readonly hidden = new SvelteSet<string>();
  /** 셸 저장은 한 줄로 순서대로: 늦게 온 앞 응답이 뒤 지우기의 결과를 덮어 항목이 되살아나지 않게 */
  #chain: Promise<unknown> = Promise.resolve();

  remove(url: string, title: string) {
    if (this.hidden.has(url)) return;
    this.hidden.add(url);
    toasts.push(t('toast.removed', { title: clipGraphemes(title, NOTIFY_TITLE_MAX_GRAPHEMES) }), 'success', {
      undo: true,
      merge: { key: 'recent.remove', count: 1, message: removedManyText },
      action: { label: t('action.undo'), run: () => this.hidden.delete(url) },
      onclose: (reason) => {
        if (reason === 'action') return;
        this.#chain = this.#chain.then(async () => {
          // 기다리는 동안 다시 불러와 지우기를 거뒀으면(cancel) 보내지 않는다
          if (!this.hidden.has(url)) return;
          await settings.patch({ removeRecent: url }, 'outside');
          // 성공이면 목록에서 이미 빠졌고, 실패면(B2 배너) 다시 보인다
          this.hidden.delete(url);
        });
        return this.#chain;
      },
    });
  }

  /** 그 주소를 다시 불러왔다: 기다리는 지우기를 거둔다(토스트는 남아도 닫힐 때 아무것도 보내지 않는다) */
  cancel(url: string) {
    this.hidden.delete(url);
  }
}

export const recentRemoval = new RecentRemoval();
