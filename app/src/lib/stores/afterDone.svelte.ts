// 모두 받은 뒤 동작(f6, UI 개편 F6-M4)의 앱 쪽 상태: 셸이 보내는 `after-action`을 그대로 들고(저장 안 함, DC-F6.3),
// 목록 제목 줄 Select의 값 바꾸기·D9 단추·D9가 실제로 보이는지 보고·낭독(C-f6-15)·실행 실패 안내(C-f6-13)를 맡는다.
// 셈은 셸이 한다: 앱은 D9가 대기열 맨 앞에서 보이는 동안만 `countdown_visible(true)`를 보낸다(DC-73, DC-F6.6).
import * as api from '../api';
import { AfterDoneAnnouncer, d9Op } from '../afterDone';
import type { AfterActionChoice, AfterActionDto, PowerOpDto } from '../bindings';
import { t } from '../copy/ko';
import { announcer } from './announce.svelte';

/** 보임 보고가 실패했을 때 다시 보내기까지(ms)와 횟수 */
const REPORT_RETRY_MS = 1000;
const REPORT_RETRIES = 3;

class AfterDoneStore {
  /** 셸의 마지막 상태. 처음 읽기 전(로그인 전 포함)에는 null이고 Select를 그리지 않는다 */
  dto = $state<AfterActionDto | null>(null);
  /** 실행 실패 안내(C-f6-13)의 동작. 안내를 닫거나 다시 고르거나 새 카운트다운이 시작될 때까지 남는다 */
  failed = $state<PowerOpDto | null>(null);
  #speech = new AfterDoneAnnouncer();
  /** 화면이 마지막으로 알린 보임 */
  #want = false;
  /** 셸이 알고 있다고 보는 보임(보냈거나 보내는 중. 같은 값을 거듭 보내지 않는다). 보내기가 실패하면 되돌린다 */
  #sent = false;
  /** 실패 뒤 다시 보내기 예약과 남은 횟수(로그인이 풀려 command가 막혀도 끝없이 보내지 않는다) */
  #retry: ReturnType<typeof setTimeout> | null = null;
  #retriesLeft = REPORT_RETRIES;
  /** 카운트다운 세대. 새 D9가 시작되면 올려, 앞 세대에 보낸 보고의 늦은 실패가 다시 맞춘 `#sent`를 뒤집지 못하게 한다 */
  #epoch = 0;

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
    if (s.countdown.phase === 'pending' && !d9Op(this.dto)) this.#resync();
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
    this.#want = visible;
    this.#retriesLeft = REPORT_RETRIES;
    this.#flush();
  }

  /** 새 D9 시작(셸이 `pending`을 처음 보냄): 셸은 발동 때 보임을 거짓으로 되돌리므로(`after_action.rs` `observe`) 보낸 값도
   * 거짓으로 맞추고 재시도 횟수를 채운다. 앞 D9의 '안 보임' 보고가 재시도까지 모두 실패해 `#sent`가 참으로 남아 있으면,
   * 새 D9의 '보임' 보고를 같은 값이라 보내지 않아 셈이 시작되지 않는다(이슈 #349) */
  #resync() {
    this.#epoch += 1;
    this.#sent = false;
    this.#retriesLeft = REPORT_RETRIES;
    if (this.#retry) {
      clearTimeout(this.#retry);
      this.#retry = null;
    }
    this.#flush();
  }

  /** 원하는 보임이 셸이 아는 값과 다르면 보낸다. 실패하면 셸은 앞 값을 그대로 들고 있으므로 되돌리고 잠시 뒤 다시
   * 보낸다(Codex 리뷰 medium 8: 되돌리지 않으면 같은 값을 다시 보내지 않아 셸과 화면의 보임이 어긋난 채 남는다) */
  #flush() {
    const v = this.#want;
    if (v === this.#sent) return;
    this.#sent = v;
    const epoch = this.#epoch;
    void api.countdownVisible(v).catch(() => {
      // 그사이 다른 값을 보냈거나 새 D9로 다시 맞췄으면 그쪽 결과를 따른다
      if (this.#sent !== v || this.#epoch !== epoch) return;
      this.#sent = !v;
      if (this.#retry || this.#retriesLeft <= 0) return;
      this.#retriesLeft -= 1;
      this.#retry = setTimeout(() => {
        this.#retry = null;
        this.#flush();
      }, REPORT_RETRY_MS);
    });
  }

  dismissFailed() {
    this.failed = null;
  }
}

export const afterDone = new AfterDoneStore();
