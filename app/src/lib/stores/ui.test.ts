import { afterEach, describe, expect, it, vi } from 'vitest';
import { platform } from './platform.svelte';
import { UiStore, isMac, modKey, modLabel } from './ui.svelte';

describe('UiStore Esc', () => {
  it('안쪽(나중에 쌓은) 처리기부터, 받지 않으면 다음으로', () => {
    const ui = new UiStore();
    const order: string[] = [];
    ui.onEscape(() => {
      order.push('card');
      return true;
    });
    const offLoading = ui.onEscape(() => {
      order.push('loading');
      return false;
    });
    expect(ui.escape()).toBe(true);
    expect(order).toEqual(['loading', 'card']);
    offLoading();
    order.length = 0;
    ui.escape();
    expect(order).toEqual(['card']);
  });

  it('아무도 받지 않으면 설정에서 홈으로', () => {
    const ui = new UiStore();
    ui.goSettings({ cookies: true });
    expect(ui.view).toBe('settings');
    expect(ui.openCookieSection).toBe(true);
    expect(ui.escape()).toBe(true);
    expect(ui.view).toBe('home');
    expect(ui.escape()).toBe(false);
  });

  it('Mod는 macOS에서 Cmd, 그 밖은 Ctrl', () => {
    const cmd = new KeyboardEvent('keydown', { key: 'l', metaKey: true });
    const ctrl = new KeyboardEvent('keydown', { key: 'l', ctrlKey: true });
    expect(modKey(cmd, true)).toBe(true);
    expect(modKey(ctrl, true)).toBe(false);
    expect(modKey(ctrl, false)).toBe(true);
    expect(modKey(cmd, false)).toBe(false);
  });
});

describe('UiStore 요청 플래그', () => {
  it('goSettings({ cookies: "switch" })는 사용 스위치 포커스를 요청한다', () => {
    const ui = new UiStore();
    expect(ui.cookieFocus).toBe('input');
    ui.goSettings({ cookies: 'switch' });
    expect(ui.openCookieSection).toBe(true);
    expect(ui.cookieFocus).toBe('switch');
    ui.goSettings({ cookies: true });
    expect(ui.cookieFocus).toBe('input');
    ui.goSettings({ cookies: 'switch' });
    ui.goSettings();
    expect(ui.cookieFocus).toBe('switch');
  });

  it('goSettings({ account: true }) 한 번에 계정 절 포커스 요청 1회, 목표 절은 account(T03.2·DC-07 ②)', () => {
    const ui = new UiStore();
    ui.goSettings({ account: true });
    expect(ui.view).toBe('settings');
    expect(ui.focusAccount).toBe(true);
    expect(ui.focusAbout).toBe(false);
    expect(ui.settingsTarget).toBe('account');
    // 설정 안에서 다시 누르면 뷰는 그대로, 요청만 다시 올린다(목표 절은 진입 때 값 그대로)
    ui.focusAccount = false;
    ui.goSettings({ account: true });
    expect(ui.view).toBe('settings');
    expect(ui.focusAccount).toBe(true);
    // 홈으로 가면 요청·목표 절을 접는다
    ui.goHome();
    expect(ui.focusAccount).toBe(false);
    expect(ui.settingsTarget).toBeNull();
  });

  it('목표 절 없는 진입(⚙·Mod+,)은 settingsTarget null, 정보·쿠키는 about·cookies. 설정에서 ⚙(goSettings())는 아무것도 바꾸지 않는다(DC-06)', () => {
    const ui = new UiStore();
    ui.goSettings();
    expect(ui.settingsTarget).toBeNull();
    const before = { view: ui.view, about: ui.focusAbout, account: ui.focusAccount, cookie: ui.openCookieSection };
    ui.goSettings();
    expect({ view: ui.view, about: ui.focusAbout, account: ui.focusAccount, cookie: ui.openCookieSection }).toEqual(before);
    ui.goHome();
    ui.goSettings({ about: true });
    expect(ui.settingsTarget).toBe('about');
    ui.escape();
    expect(ui.view).toBe('home');
    expect(ui.settingsTarget).toBeNull();
    ui.goSettings({ cookies: true });
    expect(ui.settingsTarget).toBe('cookies');
  });

  it('D4 로그아웃 요청과 창 포커스의 처음 값', () => {
    const ui = new UiStore();
    expect(ui.logoutConfirm).toBe(false);
    expect(ui.windowFocused).toBe(true);
  });
});

describe('플랫폼 store를 따르는 Mod 표기', () => {
  afterEach(() => platform.set('linux'));

  it('isMac·modKey 기본값·modLabel은 platform.os를 본다(navigator를 보지 않는다)', () => {
    const cmd = new KeyboardEvent('keydown', { key: 'l', metaKey: true });
    const ctrl = new KeyboardEvent('keydown', { key: 'l', ctrlKey: true });
    platform.set('macos');
    expect(isMac()).toBe(true);
    expect(modKey(cmd)).toBe(true);
    expect(modKey(ctrl)).toBe(false);
    expect(modLabel('Enter')).toBe('⌘↩');
    platform.set('windows');
    expect(isMac()).toBe(false);
    expect(modKey(ctrl)).toBe(true);
    expect(modLabel('Enter')).toBe('Ctrl+Enter');
  });
});

describe('UiStore 뷰 셋(app.md 구현 중 변경 988)', () => {
  it('설정에서 나가면 들어온 화면으로 간다', () => {
    const ui = new UiStore();
    ui.goFiles();
    ui.goSettings();
    // 설정 안에서 다시 부른 것은 들어온 곳을 바꾸지 않는다
    ui.goSettings({ about: true });
    ui.leaveSettings();
    expect([ui.view, ui.settingsTarget, ui.focusAbout]).toEqual(['files', null, false]);
    ui.goHome();
    ui.goSettings();
    ui.leaveSettings();
    expect(ui.view).toBe('home');
  });

  it('Esc는 설정 → 들어온 화면 → 홈 차례로 물러난다', () => {
    const ui = new UiStore();
    ui.goFiles();
    ui.goSettings();
    expect([ui.escape(), ui.view]).toEqual([true, 'files']);
    expect([ui.escape(), ui.view]).toEqual([true, 'home']);
    expect(ui.escape()).toBe(false);
  });

  it('이미 내 파일이면 찾기 칸으로 초점만 옮긴다', () => {
    const ui = new UiStore();
    const focus = vi.fn();
    ui.searchTarget = { focus };
    ui.goFiles();
    expect(focus).not.toHaveBeenCalled();
    ui.goFiles();
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
