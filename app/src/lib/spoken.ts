// 알림(토스트·배너)을 상주 라이브 영역으로 읽는 문장(content.md §10, ADR-0033). 토스트 store와 AppBanners가 같이 쓴다.
import type { Os } from './bindings';
import { t } from './copy/ko';
import { shortcutText } from './platform';
import type { ToastItem } from './stores/toast.svelte';

/** 알림 글 + 동작 이름. 배너 글 끝 마침표는 떼고 deck 문장이 잇는다 */
export function noticeSpeech(message: string, action?: string): string {
  return action ? t('a11y.noticeAction', { message: message.replace(/\.$/, ''), action }) : message;
}

/**
 * Mod+Z 안내를 읽는 OS. macOS는 기본 메뉴의 "실행 취소"(⌘Z, `menu.rs`)가 웹뷰 keydown보다 먼저 받을 수 있어
 * (platform.md [잠정]) §21 M27로 확인하기 전에는 단축키를 말하지 않고 ‘되돌리기’ 버튼만 말한다
 */
const UNDO_HINT_OS: readonly Os[] = ['windows', 'linux'];

export function toastSpeech(item: Pick<ToastItem, 'message' | 'action' | 'undo'>, os: Os): string {
  if (item.undo && UNDO_HINT_OS.includes(os)) {
    return t('a11y.noticeUndo', { message: item.message.replace(/\.$/, ''), shortcut: shortcutText(os, 'undo') });
  }
  return noticeSpeech(item.message, item.action?.label);
}

/**
 * 진행 라이브 글의 문턱 낭독(UI 개편 DC-57, ADR-0069). 라이브 글은 문턱(25% 또는 100MB 단위)을 처음 넘을 때만 바뀌고,
 * 그 순간의 글은 화면 글 그대로다(내린 숫자를 읽지 않는다). 처음 본 값도 화면 글이다. 문턱 키가 달라지면(내려가거나
 * 총량을 알게 되어 단위가 바뀌면) 그때의 화면 글로 바꾼다.
 */
export class ThresholdText {
  #key: string | null = null;
  #text: string | null = null;

  /** `key` = 지금 값이 지난 문턱(단위 포함, 예: `p2`·`b3`), `shown` = 지금 화면 글. 읽힐 글을 돌려준다 */
  next(key: string, shown: string): string {
    if (this.#text == null || key !== this.#key) {
      this.#key = key;
      this.#text = shown;
    }
    return this.#text;
  }

  /** 진행이 끝나면 비운다(다음 진행은 처음 값부터 읽는다) */
  reset(): void {
    this.#key = null;
    this.#text = null;
  }
}
