// 창 전체의 뷰와 단축키 연결(§10 App·GlobalShortcuts).
import { modPressed, shortcutText } from '../platform';
import { platform } from './platform.svelte';

export type View = 'home' | 'files' | 'settings';

/** 설정 화면의 묶음(왼쪽 목록 차례, ADR-0814) */
export const SETTINGS_PANES = ['download', 'notifications', 'view', 'account', 'about'] as const;
export type SettingsPane = (typeof SETTINGS_PANES)[number];

/** URL 입력줄이 단축키에 내놓는 동작(Mod+L, 입력칸 밖 Mod+V). */
export interface UrlTarget {
  focus(): void;
  /** 붙여넣은 글을 입력줄에 넣고 바로 불러온다(§8.10) */
  paste(text: string): void;
}

/** Esc 처리기. 처리했으면 true. */
export type EscapeHandler = () => boolean;

export class UiStore {
  view: View = $state('home');
  /** 설정에서 보고 있는 묶음. 설정을 나갔다 와도 남고 앱을 끄면 처음으로 돌아간다. 목표 절로 들어가면 그 절의 묶음이 된다 */
  settingsPane: SettingsPane = $state('download');
  urlTarget: UrlTarget | null = null;
  /** 지금 화면의 찾기 칸(Mod+F). 홈·내 파일의 칸이 붙을 때 등록하고 떨어질 때 지운다 */
  searchTarget: { focus(): void } | null = null;
  /** 지금 화면의 새로고침(F5·Mod+R). 채널 화면만 넣는다 */
  refresh: (() => void) | null = null;
  /** 설정의 쿠키 섹션을 펼쳐 열어 달라는 요청(오류 동작 `openCookieSettings`) */
  openCookieSection = $state(false);
  /** 쿠키 섹션을 연 뒤 포커스할 곳. 'switch'는 오류 동작 `enableCookies`(사용 스위치), 그 밖은 첫 입력칸. 쿠키 섹션이 한 번 읽고 'input'으로 되돌린다 */
  cookieFocus: 'input' | 'switch' = $state('input');
  /** 설정의 정보 절 제목으로 포커스를 옮겨 달라는 요청(macOS 메뉴 "…에 관하여", `menu-about`). 정보 절이 한 번 받고 비운다 */
  focusAbout = $state(false);
  /** 설정의 계정 절 제목으로 포커스를 옮겨 달라는 요청(툴바 계정 단추, DC-03 ②). 계정 절이 한 번 받고 비운다 */
  focusAccount = $state(false);
  /**
   * 이번 설정 진입의 목표 절(DC-07 ②). 있으면 App은 첫 조작 요소로 포커스를 보내지 않고 그 절이 자기 규칙으로 옮긴다.
   * goSettings가 쓰고 goHome이 비운다(읽기만 하는 값이라 $state가 아니다)
   */
  settingsTarget: 'about' | 'cookies' | 'account' | null = null;
  /** D4 로그아웃 확인을 띄워 달라는 요청(설정 계정 행 [로그아웃…]이 올리고, App의 대화상자 하나가 받는다) */
  logoutConfirm = $state(false);
  /** main 창에 포커스가 있는가(Rust `window-focus`). 완료 토스트는 창이 활성이고 홈이 아닐 때만(patterns §1.1-1) */
  windowFocused = $state(true);
  /**
   * 다운로드 창이 열려 있는가. 창이 붙을 때 true, 떨어질 때 false로 쓴다
   * (창이 갑자기 사라져도 false로 돌아온다). 창 수준 처리기(Mod+L·Mod+,·붙여넣기·드롭·메뉴)가 이것을 보고 거른다
   */
  downloadOpen = $state(false);
  /** 설정에 들어온 화면. 설정에서 나가면 이리로 간다 */
  #back: Exclude<View, 'settings'> = 'home';
  #escape: EscapeHandler[] = [];

  /**
   * Esc 처리기를 쌓는다. 나중에 쌓은 것(더 안쪽)이 먼저다(§10 단축키: 불러오기 취소 → 카드 닫기 → … → 설정에서 뒤로).
   * 대화상자는 스스로 Esc를 받아 멈추므로 여기에 넣지 않는다. 돌려준 함수로 뺀다.
   */
  onEscape(handler: EscapeHandler): () => void {
    this.#escape.push(handler);
    return () => {
      const i = this.#escape.lastIndexOf(handler);
      if (i >= 0) this.#escape.splice(i, 1);
    };
  }

  /** Esc 한 번. 안쪽부터 처리기를 부르고, 아무도 받지 않으면 설정은 들어온 화면으로, 내 파일은 홈으로 돌아간다. */
  escape(): boolean {
    for (let i = this.#escape.length - 1; i >= 0; i--) {
      if (this.#escape[i]()) return true;
    }
    if (this.view === 'home') return false;
    if (this.view === 'settings') this.leaveSettings();
    else this.goHome();
    return true;
  }

  /**
   * 설정으로 간다. 이미 설정이면 뷰는 그대로다(⚙ 무동작, DC-06). 목표 절(정보·쿠키·계정)을 주면 그 절이 포커스를 받는다(DC-07 ②).
   * 설정 안에서 목표 절을 주면 뷰를 바꾸지 않고 그 절로만 옮긴다
   */
  goSettings(opts: { cookies?: boolean | 'switch'; about?: boolean; account?: boolean } = {}) {
    const target = opts.about ? 'about' : opts.cookies ? 'cookies' : opts.account ? 'account' : null;
    if (this.view !== 'settings') {
      this.settingsTarget = target;
      this.#back = this.view;
    }
    if (opts.cookies) {
      this.openCookieSection = true;
      this.cookieFocus = opts.cookies === 'switch' ? 'switch' : 'input';
    }
    if (target) this.settingsPane = target === 'about' ? 'about' : 'account';
    if (opts.about) this.focusAbout = true;
    if (opts.account) this.focusAccount = true;
    this.view = 'settings';
  }

  goHome() {
    this.#go('home');
  }

  /** 내 파일. 이미 거기면 찾기 칸으로 초점만 옮긴다 */
  goFiles() {
    if (this.view === 'files') this.searchTarget?.focus();
    else this.#go('files');
  }

  /** 설정에서 나간다: 들어온 화면(홈·내 파일)으로 */
  leaveSettings() {
    this.#go(this.#back);
  }

  #go(view: Exclude<View, 'settings'>) {
    this.focusAbout = false;
    this.focusAccount = false;
    this.settingsTarget = null;
    this.view = view;
  }
}

export const ui = new UiStore();

/** macOS인가. OS는 Rust가 준다(`AppInfo.platform` → platform store, design-lint DX5) */
export function isMac(): boolean {
  return platform.isMac;
}

/** macOS는 Cmd, 그 밖은 Ctrl(§10 단축키). */
export function modKey(e: KeyboardEvent, mac = isMac()): boolean {
  return modPressed(e, mac ? 'macos' : 'linux');
}

/** 버튼 안 단축키 표시: `⌘↩` / `Ctrl+Enter`(copy deck `platform.*.submit`) */
export function modLabel(_key: 'Enter', mac = isMac()): string {
  return shortcutText(mac ? 'macos' : 'linux', 'submit');
}
