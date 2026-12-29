// OS별로 달라지는 화면 글자의 유일한 자리(system/platform.md §20). OS는 Rust가 준다(`AppInfo.platform`):
// 컴포넌트는 `navigator`를 읽지 않는다(design-lint DX5). 문자열은 copy deck의 `platform.*` 키에만 있다(design-copy DC9).
// 대부분의 표는 macOS와 그 밖(Windows·Linux) 두 갈래다. 웹 구성요소를 고치는 법(`engineFixText`)만 OS마다 달라 세 갈래다.
import type { Os, PowerAvailabilityDto } from './bindings';
import { t, type CopyKey } from './copy/ko';

export type OsFamily = 'mac' | 'other';

export function osFamily(os: Os): OsFamily {
  return os === 'macos' ? 'mac' : 'other';
}

/** 단축키 표기(§6): [다운로드] 단추의 Kbd, 쿠키 안내의 `{devtools}` */
const SHORTCUT = {
  submit: { mac: 'platform.mac.submit', other: 'platform.other.submit' },
  /** 쿠키 안내 둘째 단계의 `{devtools}`(개발자 도구를 여는 키) */
  devtools: { mac: 'platform.mac.devtools', other: 'platform.other.devtools' },
  /** 되돌리기 토스트 낭독의 `{shortcut}`, Mod+Z(ADR-0033) */
  undo: { mac: 'platform.mac.undo', other: 'platform.other.undo' },
  /** 구간 편집 타임라인 확대 수식 키(휠과 함께, range-editor.md §7.3): macOS ⌘, 그 밖 Ctrl */
  zoomMod: { mac: 'platform.mac.zoomMod', other: 'platform.other.zoomMod' },
  /** 설정 톱니 툴팁의 `{key}`, Mod+,(DC-08 ①) */
  settings: { mac: 'platform.mac.settings', other: 'platform.other.settings' },
  refresh: { mac: 'platform.mac.refresh', other: 'platform.other.refresh' },
} as const satisfies Record<string, Record<OsFamily, CopyKey>>;

export type Shortcut = keyof typeof SHORTCUT;

/**
 * 다운로드 창 [구간]의 단축키 글자(range-editor.md §11). OS와 무관한 코드 상수라 `platform.*` deck 키가 아니다(DC9는 deck 문자열만 본다).
 * 문구는 `{zoomIn}`·`{zoomOut}`·`{fit}` 자리표시로 받는다
 */
export const EDITOR_KEYS = {
  zoomIn: '+',
  zoomOut: '-',
  fit: '0',
  markIn: 'I',
  markOut: 'O',
  play: 'Space',
  back: '←',
  forward: '→',
} as const;

/** 조작 줄 단추의 `aria-keyshortcuts` 값(ARIA 키 이름). 툴팁의 글자(`EDITOR_KEYS`)와 같은 키다 */
export const EDITOR_ARIA_KEYS = {
  markIn: 'I',
  markOut: 'O',
  play: 'Space',
  back: 'ArrowLeft',
  forward: 'ArrowRight',
} as const;

export function shortcutText(os: Os, s: Shortcut): string {
  return t(SHORTCUT[s][osFamily(os)]);
}

/**
 * 창 전체 Mod 단축키의 `aria-keyshortcuts` 값(ARIA 키 이름, DC-08 ①·R08-3). macOS는 `Meta`, 그 밖은 `Control`.
 * 보이는 표기(`shortcutText`)와 같은 키다. 주소 칸(Mod+L)은 툴팁 없이 이 값만 단다
 */
const ARIA_MOD_KEY = { submit: 'Enter', settings: ',', undo: 'Z', focusUrl: 'L', refresh: 'R' } as const;
export type ModShortcut = keyof typeof ARIA_MOD_KEY;

export function ariaShortcut(os: Os, s: ModShortcut): string {
  return `${os === 'macos' ? 'Meta' : 'Control'}+${ARIA_MOD_KEY[s]}`;
}

/** 단축키가 있는 단추의 툴팁 "{이름}({키})"(`shortcut.hint.label`, DC-08 ①) */
export function shortcutTitle(os: Os, s: Shortcut, label: string): string {
  return t('shortcut.hint.label', { label, key: shortcutText(os, s) });
}

/**
 * 보이는 단축키 힌트의 글자(DC-08 ③ R08-5): macOS ⌘·↩·⌥·⇧는 컬러 이모지 글꼴로 그려지지 않게 텍스트 표현 선택자(U+FE0E)를 붙인다
 * (꺼진 [받기] 안 ↩만 파랑이던 DF-13). 문구(deck 값)는 바꾸지 않고 그릴 때만 붙인다
 */
export function textGlyphs(s: string): string {
  return s.replace(/[\u2318\u21a9\u2325\u21e7](?!\ufe0e)/g, (c) => `${c}\ufe0e`);
}

/** 완료 행·설정의 폴더 보기 버튼 라벨(D39): macOS [Finder에서 보기] / 그 밖 [폴더에서 보기] */
const REVEAL = { mac: 'platform.mac.reveal', other: 'platform.other.reveal' } as const satisfies Record<OsFamily, CopyKey>;

export function revealLabel(os: Os): string {
  return t(REVEAL[osFamily(os)]);
}

/** `Mod` 키(macOS ⌘, 그 밖 Ctrl)가 눌렸는가. 다른 쪽 수식 키가 함께 눌리면 아니다 */
export function modPressed(e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey'>, os: Os): boolean {
  return os === 'macos' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/** 웹 구성요소(엔진)가 오래됐을 때 고치는 법(platform.md §5): OS마다 방법이 다른 유일한 문구라 세 갈래다 */
const ENGINE_FIX = {
  macos: 'platform.mac.engineFix',
  windows: 'platform.windows.engineFix',
  linux: 'platform.linux.engineFix',
} as const satisfies Record<Os, CopyKey>;

export function engineFixText(os: Os): string {
  return t(ENGINE_FIX[os]);
}

/**
 * 모두 마친 뒤 동작에서 고를 수 없는 항목의 이유 한 줄(f6 DC-F6.1, 문구표 C-f6-6). 문구표가 OS 두 갈래(macOS·Linux)만 주므로
 * OS 이름이 아니라 셸이 준 이유로 고른다: 실측 전(`notVerified`, macOS)이면 macOS 문장, 허락 없음·쓸 수 없음이면 OS 이름 없는
 * Linux 문장(Windows·격리 실행은 셸이 늘 `available`이라 닿지 않는다, app.md 구현 중 변경 601 ③). 고를 수 없는 항목이 없으면 null
 */
export function afterDoneReasonText(sleep: PowerAvailabilityDto, shutDown: PowerAvailabilityDto): string | null {
  const blocked = [sleep, shutDown].filter((a) => a !== 'available');
  if (blocked.length === 0) return null;
  return t(blocked.includes('notVerified') ? 'platform.mac.afterDoneReason' : 'platform.linux.afterDoneReason');
}
