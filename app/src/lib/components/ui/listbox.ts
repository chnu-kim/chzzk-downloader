// 고르기 목록(Select)이 쓰는 순수 계산: 자리 잡기, 꺼진 항목 건너뛰기, 글자로 찾기(docs/design/system/components.md §2.5, ADR-0804).
import { isImeKey } from './focus';

// ---- 자리 ----

/** 목록이 창 가장자리와 띄우는 최소 간격(px, --space-8과 같은 값. Menu의 MENU_VIEW_MARGIN과 같다) */
export const VIEW_MARGIN = 8;
/** 칸과 목록 사이(px, --space-4와 같은 값. Menu와 같다) */
const GAP = 4;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Placement {
  left: number;
  top: number;
  /** 자리가 모자랄 때의 높이 상한(남은 자리 전부) */
  maxHeight: number;
}

/**
 * 칸 아래에 두고, 모자라면 자리가 더 넓은 쪽으로 뒤집는다. 어느 쪽도 모자라면 남은 높이로 줄인다(안에서 스크롤).
 * 가로는 칸의 시작 변에 맞추고, 칸 가운데가 창 가운데보다 오른쪽이면 끝 변에 맞춘다(설정 행처럼 끝에 붙은 칸).
 */
export function placeList(trigger: Box, size: { width: number; height: number }, view: { width: number; height: number }): Placement {
  const below = view.height - trigger.bottom - GAP - VIEW_MARGIN;
  const above = trigger.top - GAP - VIEW_MARGIN;
  const up = below < size.height && above > below;
  const maxHeight = Math.max(0, Math.floor(up ? above : below));
  const height = Math.min(size.height, maxHeight);
  const end = trigger.left + trigger.right > view.width;
  const left = Math.max(VIEW_MARGIN, Math.min(end ? trigger.right - size.width : trigger.left, view.width - VIEW_MARGIN - size.width));
  return { left, top: up ? trigger.top - GAP - height : trigger.bottom + GAP, maxHeight };
}

// ---- 글 ----

/** 선택지 라벨에 덧붙는 글(예상 크기 등)을 이은 한 줄. 닫힌 칸에 보인다 */
export function withDetail(label: string, detail?: string): string {
  return detail ? `${label} · ${detail}` : label;
}

// ---- 움직이기 ----

export interface ListItem {
  label: string;
  disabled?: boolean;
}

/** `from`에서 `delta`칸. 꺼진 항목은 건너뛰고 끝에서 돌지 않는다. 갈 곳이 없으면 `from` 그대로 */
export function stepIndex(items: readonly ListItem[], from: number, delta: number): number {
  const dir = delta < 0 ? -1 : 1;
  const target = Math.max(0, Math.min(items.length - 1, from + delta));
  for (let i = target; i >= 0 && i < items.length; i += dir) if (!items[i].disabled) return i;
  // 목표 너머에 켜진 항목이 없으면 목표에서 되짚는다(PageDown·End가 꺼진 끝 항목에 걸릴 때)
  for (let i = target; i !== from && i >= 0 && i < items.length; i -= dir) if (!items[i].disabled) return i;
  return from;
}

// ---- 글자로 찾기 ----
// 단추에 포커스가 있으면 입력기가 꺼지는 엔진(Windows)에서는 한글 자판을 눌러도 영문이 온다. 켜진 채 오는 엔진에서는 낱자나
// 조합 중 keydown(keyCode 229)이 온다. 셋을 두벌식 낱자로 풀어 같은 식으로 견준다.

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅗㅏ ㅗㅐ ㅗㅣ ㅛ ㅜ ㅜㅓ ㅜㅔ ㅜㅣ ㅠ ㅡ ㅡㅣ ㅣ'.split(' ');
const JONG = ' ㄱ ㄲ ㄱㅅ ㄴ ㄴㅈ ㄴㅎ ㄷ ㄹ ㄹㄱ ㄹㅁ ㄹㅂ ㄹㅅ ㄹㅌ ㄹㅍ ㄹㅎ ㅁ ㅂ ㅂㅅ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ'.split(' ');
/** 두벌식 자판: 영문 글쇠 자리의 낱자 */
const KEYS: Record<string, string> = Object.fromEntries(
  [...'qwertyuiopasdfghjklzxcvbnmQWERTOP'].map((k, i) => [k, 'ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔㅁㄴㅇㄹㅎㅗㅓㅏㅣㅋㅌㅊㅍㅠㅜㅡㅃㅉㄸㄲㅆㅒㅖ'[i]]),
);

/** 한글 음절을 치는 순서의 낱자로 푼다. `initials`면 첫소리만 남긴다 */
function jamo(text: string, initials = false): string {
  return [...text]
    .map((c) => {
      const n = c.charCodeAt(0) - 0xac00;
      if (n < 0 || n >= 11172) return c;
      const cho = CHO[Math.floor(n / 588)];
      return initials ? cho : cho + JUNG[Math.floor((n % 588) / 28)] + JONG[n % 28];
    })
    .join('');
}

const plain = (s: string) => s.normalize('NFC').toLowerCase();

/** 이 keydown이 넣은 글자(찾기에 더할 것). 찾기가 아니면 null */
export function typedText(e: KeyboardEvent): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  // 조합 중에는 key가 글자를 말하지 않는다: 누른 글쇠 자리로 읽는다
  if (isImeKey(e)) {
    const m = /^(?:Key([A-Z])|Digit(\d))$/.exec(e.code);
    if (!m) return null;
    if (m[2]) return m[2];
    return KEYS[e.shiftKey ? m[1] : m[1].toLowerCase()] ?? KEYS[m[1].toLowerCase()];
  }
  return [...e.key].length === 1 && e.key !== ' ' ? e.key : null;
}

/**
 * 친 글자로 시작하는 다음 항목(없으면 -1). 항목 글 머리를 먼저, 없으면 낱말 머리를 본다(`오전 9`를 9로 찾는다).
 * 한 글자는 지금 항목의 다음부터, 이어 친 글은 지금 항목부터 한 바퀴 돈다. 같은 글자를 거듭 쳐 맞는 글이 없으면 한 글자로 넘긴다.
 */
export function findByText(items: readonly ListItem[], from: number, query: string): number {
  const q = plain(query);
  const typed = jamo([...query.normalize('NFC')].map((c) => KEYS[c] ?? KEYS[c.toLowerCase()] ?? c).join(''));
  const hit = (s: string) => plain(s).startsWith(q) || jamo(plain(s)).startsWith(typed) || jamo(plain(s), true).startsWith(typed);
  const n = items.length;
  const start = from + (query.length > 1 ? 0 : 1);
  for (const words of [false, true])
    for (let k = 0; k < n; k++) {
      const i = (start + k + n) % n;
      const { label, disabled } = items[i];
      if (!disabled && (words ? label.split(/\s+/).some(hit) : hit(label))) return i;
    }
  return query.length > 1 && [...query].every((c) => c === query[0]) ? findByText(items, from, query[0]) : -1;
}
