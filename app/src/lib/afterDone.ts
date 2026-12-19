// 모두 받은 뒤 동작(f6, UI 개편 F6-M4)의 화면 쪽 순수 규칙: 목록 제목 줄 Select의 선택지·상태 줄·D9 열림·D9 글자·낭독 시점.
// 셈·발동·실행은 셸(`crates/shell/src/after_action.rs`)이 하고 앱은 `AfterActionDto`를 그리기만 한다(DC-F6.6: 시간은 Rust가 잰다).
import type { AfterActionChoice, AfterActionDto, CountdownClosedDto, PowerOpDto } from './bindings';
import type { CopyKey } from './copy/ko';
import { formatSpan } from './format/duration';
import { SHUTDOWN_COUNTDOWN_SECS } from './timing';

/** D9의 대화상자 종류 이름(`Dialog` `kind`). 대기열 맨 앞에서 실제로 보이는 대화상자가 이것일 때만 보인 시간을 센다(DC-73) */
export const D9_KIND = 'afterDoneCountdown';

export interface AfterDoneOption {
  value: AfterActionChoice;
  label: CopyKey;
  /** 이 OS·환경에서 고를 수 없다(숨기지 않고 `<option disabled>`, DC-F6.1) */
  disabled: boolean;
}

/** Select 선택지 셋(아무것도 안 하기·잠재우기·끄기). 아무것도 안 하기는 늘 고를 수 있다 */
export function afterDoneOptions(dto: Pick<AfterActionDto, 'sleep' | 'shutDown'>): AfterDoneOption[] {
  return [
    { value: 'nothing', label: 'afterDone.none', disabled: false },
    { value: 'sleep', label: 'afterDone.sleep', disabled: dto.sleep !== 'available' },
    { value: 'shutDown', label: 'afterDone.shutdown', disabled: dto.shutDown !== 'available' },
  ];
}

/** 선택이 켜진 동안 제목 줄 아래 상태 줄(C-f6-14). 아무것도 안 하기면 없다 */
export function afterDoneStatusKey(choice: AfterActionChoice): CopyKey | null {
  if (choice === 'sleep') return 'afterDone.status.sleep';
  if (choice === 'shutDown') return 'afterDone.status.shutdown';
  return null;
}

/** 실행 실패 안내 제목(C-f6-13). 본문은 둘 다 `afterDone.failed.body` */
export function afterDoneFailedKey(op: PowerOpDto): CopyKey {
  return op === 'sleep' ? 'afterDone.failed.sleep' : 'afterDone.failed.shutdown';
}

/**
 * D9를 열어 둘 동작. 셸이 열어 달라고 한 때(`pending`)부터 셈이 끝나 실행에 들어가기 전(`counting`)까지다.
 * 실행 중(`executing`)·대기(`idle`)에는 닫는다(실행 중에 누를 단추가 없다, app.md 구현 중 변경 601 ①)
 */
export function d9Op(dto: AfterActionDto | null): PowerOpDto | null {
  const c = dto?.countdown;
  return c && (c.phase === 'pending' || c.phase === 'counting') ? c.op : null;
}

/** D9 본문의 남은 초. 셈 전(`pending`)이면 길이 전체 */
export function d9Remaining(dto: AfterActionDto | null): number {
  const c = dto?.countdown;
  return c?.phase === 'counting' ? c.remainingSecs : SHUTDOWN_COUNTDOWN_SECS;
}

export function d9TitleKey(op: PowerOpDto): CopyKey {
  return op === 'sleep' ? 'dialog.afterDoneSleep.title' : 'dialog.afterDoneShutdown.title';
}

export function d9BodyKey(op: PowerOpDto): CopyKey {
  return op === 'sleep' ? 'dialog.afterDoneSleep.body' : 'dialog.afterDoneShutdown.body';
}

/** 낭독 한 마디(키와 자리 값). 화면 글자의 남은 초는 라이브 영역이 아니다(DC-F6.13) */
export interface AfterDoneSpeech {
  key: CopyKey;
  vars?: Record<string, string>;
}

const span = (secs: number) => ({ time: formatSpan(secs) });

/** 낭독을 남은 10초에 한 번 하는 문턱(C-f6-15 '남은 10초') */
export const D9_REMAINING_SPEECH_SECS = 10;

/**
 * C-f6-15 낭독 시점(시작·남은 10초·켜 두기·더 기다리기·자동 중지)만 고르는 기계. 셸 상태가 올 때마다 `next`에 넣는다.
 * - 시작: 셈(`counting`)에 처음 들어갈 때 한 번(D9가 실제로 보여 셈이 시작된 때)
 * - 남은 10초: 한 셈 안에서 남은 초가 10 이하가 된 첫 상태에 한 번. [더 기다리기]로 10을 넘게 되돌아가면 다시 한 번 할 수 있다
 * - 켜 두기·자동 중지: 그 일을 알리는 상태 한 번(`closed`). 잠에서 깸(`wokeUp`)은 낭독 자리가 없어 읽지 않는다(구현 중 변경 601 ④)
 * - 더 기다리기: 셸 상태가 아니라 사용자가 누른 순간 `extended()`
 */
export class AfterDoneAnnouncer {
  #counting = false;
  #saidRemaining = false;

  next(dto: AfterActionDto): AfterDoneSpeech | null {
    const closed: CountdownClosedDto | null = dto.closed;
    const c = dto.countdown;
    if (closed) {
      this.#reset();
      if (closed === 'cancelled') return { key: 'a11y.afterDone.cancelled' };
      if (closed === 'autoStopped') return { key: 'a11y.afterDone.autoStopped' };
      return null;
    }
    if (c.phase !== 'counting') {
      this.#reset();
      return null;
    }
    if (!this.#counting) {
      this.#counting = true;
      this.#saidRemaining = c.remainingSecs <= D9_REMAINING_SPEECH_SECS;
      return { key: c.op === 'sleep' ? 'a11y.afterDone.start.sleep' : 'a11y.afterDone.start.shutdown', vars: span(c.remainingSecs) };
    }
    if (c.remainingSecs > D9_REMAINING_SPEECH_SECS) {
      this.#saidRemaining = false;
      return null;
    }
    if (this.#saidRemaining) return null;
    this.#saidRemaining = true;
    return { key: 'a11y.afterDone.remaining', vars: span(c.remainingSecs) };
  }

  /** [더 기다리기]를 누른 순간: 남은 시간이 길이 전체로 돌아간다 */
  extended(): AfterDoneSpeech {
    this.#saidRemaining = false;
    return { key: 'a11y.afterDone.extended', vars: span(SHUTDOWN_COUNTDOWN_SECS) };
  }

  #reset() {
    this.#counting = false;
    this.#saidRemaining = false;
  }
}
