// 모두 받은 뒤 동작(f6, UI 개편 F6-M4)의 앱 쪽 상태: 셸이 보내는 `after-action`을 그대로 들고(저장 안 함, DC-F6.3),
// 목록 제목 줄 Select의 값 바꾸기·D9 단추·D9가 실제로 보이는지 보고·낭독(C-f6-15)·실행 실패 안내(C-f6-13)를 맡는다.
// 셈은 셸이 한다: 앱은 D9가 대기열 맨 앞에서 보이는 동안만 `countdown_visible(true)`를 보낸다(DC-73, DC-F6.6).
import * as api from '../api';
import { AfterDoneAnnouncer, d9Op } from '../afterDone';
import type { AfterActionChoice, AfterActionDto, PowerOpDto } from '../bindings';
import { t } from '../copy/ko';
import { announcer } from './announce.svelte';

class AfterDoneStore {
  /** 셸의 마지막 상태. 처음 읽기 전(로그인 전 포함)에는 null이고 Select를 그리지 않는다 */
  dto = $state<AfterActionDto | null>(null);
  /** 실행 실패 안내(C-f6-13)의 동작. 안내를 닫거나 다시 고르거나 새 카운트다운이 시작될 때까지 남는다 */
  failed = $state<PowerOpDto | null>(null);
  #speech = new AfterDoneAnnouncer();
  /** 마지막으로 셸에 보고한 보임(같은 값을 거듭 보내지 않는다) */
  #visible = false;

  /** 이벤트를 듣는다. 상태 읽기는 로그인이 풀린 뒤 `load`(command가 게이트 뒤다) */
  start(): Promise<() => void> {
    return api.onAfterAction((s) => this.apply(s));
  }

  async load() {
    try {
      this.apply(await api.afterActionState());
    } catch {
      // 읽지 못하면 Select를 그리지 않은 채 둔다(다음 이벤트가 채운다)
    }
  }

  /** 셸 상태 하나를 받는다(이벤트·command 답 모두) */
  apply(s: AfterActionDto) {
    if (s.failed) this.failed = s.failed;
    if (d9Op(s)) this.failed = null;
    // closed·failed는 그 일을 알리는 이벤트 한 번에만 실린다: 들고 있는 상태에는 남기지 않는다
    this.dto = { ...s, closed: null, failed: null };
    const say = this.#speech.next(s);
    if (say) announcer.say(t(say.key, say.vars));
  }

  /** Select 값 바꾸기. 셸이 거부하면(고를 수 없게 됐거나 카운트다운 중) 셸 값을 다시 읽어 Select를 되돌린다 */
  async choose(choice: AfterActionChoice) {
    this.failed = null;
    try {
      this.apply(await api.setAfterAction(choice));
    } catch {
      await this.load();
    }
  }

  /** D9 [더 기다리기](역할 [연장]): 남은 시간을 길이 전체로 되돌린다 */
  extend() {
    const say = this.#speech.extended();
    announcer.say(t(say.key, say.vars));
    void api.extendCountdown().catch(() => {});
  }

  /** D9 [켜 두기](역할 [취소])·Enter·Esc: 닫고 선택을 아무것도 안 하기로(셸이 상태를 보낸다) */
  cancel() {
    void api.cancelCountdown().catch(() => {});
  }

  /** D9가 실제로 보이는지(대기열 맨 앞, `[aria-modal=true]`가 D9 하나). 바뀔 때만 보낸다 */
  report(visible: boolean) {
    if (visible === this.#visible) return;
    this.#visible = visible;
    void api.countdownVisible(visible).catch(() => {});
  }

  dismissFailed() {
    this.failed = null;
  }
}

export const afterDone = new AfterDoneStore();
