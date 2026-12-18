import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOAST_MS } from '../timing';
import { ToastStore } from './toast.svelte';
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

describe('ToastStore', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('정보 토스트는 TOAST_MS 뒤 사라지고, 올려 둔 동안은 멈췄다가 떠나면 처음부터 센다', () => {
    vi.useFakeTimers();
    const s = new ToastStore();
    const a = s.push('완료했어요', 'success');
    expect(s.items.map((i) => i.id)).toEqual([a]);

    vi.advanceTimersByTime(TOAST_MS - 1000);
    s.pause(a);
    vi.advanceTimersByTime(TOAST_MS * 3);
    expect(s.items.map((i) => i.id)).toEqual([a]);
    s.resume(a);
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(s.items).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(s.items).toHaveLength(0);
    expect(s.current).toBeNull();
  });

  it('한 번에 하나만 보이고, 정보·완료 토스트는 새 토스트가 오면 대체되어 items에서 빠진다', () => {
    const s = new ToastStore();
    s.push('가져왔어요', 'success');
    const b = s.push('저장했어요', 'info');
    expect(s.items.map((i) => i.id)).toEqual([b]);
    expect(s.current?.id).toBe(b);
    const c = s.push('오류', 'danger');
    expect(s.items.map((i) => i.id)).toEqual([c]); // b도 대체됐다
  });

  it('danger·action 토스트는 대체되지 않고 FIFO로 기다린다', () => {
    const s = new ToastStore();
    const d1 = s.push('첫째 오류', 'danger');
    const d2 = s.push('둘째 오류', 'danger');
    const act = s.push('지웠어요', 'info', { action: { label: '되돌리기', run: () => {} } });
    expect(s.items.map((i) => i.id)).toEqual([d1, d2, act]);
    expect(s.current?.id).toBe(d1);
    s.push('가져왔어요', 'success');
    expect(s.items.slice(0, 3).map((i) => i.id)).toEqual([d1, d2, act]); // 오류는 하나도 잃지 않는다
    s.dismiss(d1);
    expect(s.current?.id).toBe(d2);
    s.dismiss(d2);
    expect(s.current?.id).toBe(act);
  });

  it('danger는 타이머가 없고, action 토스트는 타이머가 있다', () => {
    vi.useFakeTimers();
    const s = new ToastStore();
    const d = s.push('오류', 'danger');
    vi.advanceTimersByTime(TOAST_MS * 10);
    expect(s.items.map((i) => i.id)).toEqual([d]);
    s.dismiss(d);
    const a = s.push('지웠어요', 'info', { action: { label: '되돌리기', run: () => {} } });
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(s.items.map((i) => i.id)).toEqual([a]);
    vi.advanceTimersByTime(1);
    expect(s.items).toEqual([]);
  });

  it('대기 중이던 토스트는 보이게 된 때부터 수명을 센다', () => {
    vi.useFakeTimers();
    const s = new ToastStore();
    const d = s.push('오류', 'danger');
    const act = s.push('지웠어요', 'info', { action: { label: '되돌리기', run: () => {} } });
    vi.advanceTimersByTime(TOAST_MS * 2);
    expect(s.items.map((i) => i.id)).toEqual([d, act]);
    s.dismiss(d);
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(s.items.map((i) => i.id)).toEqual([act]);
    vi.advanceTimersByTime(1);
    expect(s.items).toEqual([]);
  });

  it('dismiss는 바로 지우고, clear는 모두 지운다', () => {
    const s = new ToastStore();
    const id = s.push('x');
    s.dismiss(id);
    expect(s.items).toEqual([]);
    s.push('a', 'danger');
    s.push('b', 'danger');
    s.clear();
    expect(s.items).toEqual([]);
    expect(s.current).toBeNull();
  });
});
