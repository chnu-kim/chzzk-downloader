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

