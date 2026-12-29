import { describe, expect, it } from 'vitest';
import { applyAppearance, applyWindowActive } from './appearance';
import { t } from './copy/ko';
import { EDITOR_ARIA_KEYS, EDITOR_KEYS, ariaShortcut, engineFixText, modPressed, osFamily, revealLabel, shortcutText, shortcutTitle, textGlyphs } from './platform';

describe('OS 분기(platform.md §20)', () => {
  it('macOS와 그 밖 두 갈래: 단축키 표기·폴더 보기 라벨', () => {
    expect(osFamily('macos')).toBe('mac');
    expect(osFamily('windows')).toBe('other');
    expect(osFamily('linux')).toBe('other');
    expect(shortcutText('macos', 'submit')).toBe(t('platform.mac.submit'));
    expect(shortcutText('linux', 'submit')).toBe(t('platform.other.submit'));
    // 쿠키 안내의 `{devtools}`: macOS ⌥⌘I, 그 밖 F12
    expect(shortcutText('macos', 'devtools')).toBe(t('platform.mac.devtools'));
    expect(shortcutText('windows', 'devtools')).toBe(t('platform.other.devtools'));
    expect(revealLabel('macos')).toBe(t('platform.mac.reveal'));
    expect(revealLabel('windows')).toBe(t('platform.other.reveal'));
  });

  it('확대 수식 키(RE-4): macOS ⌘, 그 밖 Ctrl. 확대·축소·전체 키 글자는 OS와 무관한 코드 상수다', () => {
    expect(shortcutText('macos', 'zoomMod')).toBe(t('platform.mac.zoomMod'));
    expect(shortcutText('windows', 'zoomMod')).toBe(t('platform.other.zoomMod'));
    expect(shortcutText('linux', 'zoomMod')).toBe(t('platform.other.zoomMod'));
    expect(EDITOR_KEYS).toMatchObject({ zoomIn: '+', zoomOut: '-', fit: '0' });
  });

  it('조작 줄 단축키 글자(RE-5)는 OS와 무관한 코드 상수고, aria-keyshortcuts는 ARIA 키 이름이다', () => {
    expect(EDITOR_KEYS).toMatchObject({ markIn: 'I', markOut: 'O', play: 'Space', back: '←', forward: '→' });
    expect(EDITOR_ARIA_KEYS).toEqual({ markIn: 'I', markOut: 'O', play: 'Space', back: 'ArrowLeft', forward: 'ArrowRight' });
  });

  it('전역 단축키 aria-keyshortcuts·툴팁 골든 3 OS(T08.8, R08-3·R08-4)', () => {
    const golden = {
      macos: { submit: 'Meta+Enter', settings: 'Meta+,', undo: 'Meta+Z', focusUrl: 'Meta+L', settingsTitle: '설정(⌘,)', submitTitle: '다운로드(⌘↩)', undoTitle: '되돌리기(⌘Z)' },
      windows: { submit: 'Control+Enter', settings: 'Control+,', undo: 'Control+Z', focusUrl: 'Control+L', settingsTitle: '설정(Ctrl+,)', submitTitle: '다운로드(Ctrl+Enter)', undoTitle: '되돌리기(Ctrl+Z)' },
      linux: { submit: 'Control+Enter', settings: 'Control+,', undo: 'Control+Z', focusUrl: 'Control+L', settingsTitle: '설정(Ctrl+,)', submitTitle: '다운로드(Ctrl+Enter)', undoTitle: '되돌리기(Ctrl+Z)' },
    } as const;
    for (const os of ['macos', 'windows', 'linux'] as const) {
      const g = golden[os];
      expect(ariaShortcut(os, 'submit')).toBe(g.submit);
      expect(ariaShortcut(os, 'settings')).toBe(g.settings);
      expect(ariaShortcut(os, 'undo')).toBe(g.undo);
      expect(ariaShortcut(os, 'focusUrl')).toBe(g.focusUrl);
      expect(shortcutTitle(os, 'settings', t('header.settings'))).toBe(g.settingsTitle);
      expect(shortcutTitle(os, 'submit', t('card.download'))).toBe(g.submitTitle);
      expect(shortcutTitle(os, 'undo', t('action.undo'))).toBe(g.undoTitle);
    }
    expect([ariaShortcut('macos', 'refresh'), ariaShortcut('windows', 'refresh')]).toEqual(['Meta+R', 'Control+R']);
    expect(shortcutTitle('macos', 'refresh', t('action.reresolve'))).toBe('다시 불러오기(⌘R)');
    expect(shortcutTitle('windows', 'refresh', t('action.reresolve'))).toBe('다시 불러오기(Ctrl+R)');
    // 툴팁 꼴은 shortcut.hint.label 하나다
    expect(shortcutTitle('windows', 'settings', 'X')).toBe(t('shortcut.hint.label', { label: 'X', key: t('platform.other.settings') }));
  });

  it('textGlyphs: ⌘·↩에만 U+FE0E를 한 번 붙이고 그 밖 글자는 그대로다(R08-5)', () => {
    expect(textGlyphs('⌘↩')).toBe('⌘\ufe0e↩\ufe0e');
    expect(textGlyphs(textGlyphs('⌘↩'))).toBe('⌘\ufe0e↩\ufe0e');
    expect(textGlyphs('Ctrl+Enter')).toBe('Ctrl+Enter');
  });

  it('웹 구성요소를 고치는 법만 OS마다 세 갈래다', () => {
    expect(engineFixText('macos')).toBe(t('platform.mac.engineFix'));
    expect(engineFixText('windows')).toBe(t('platform.windows.engineFix'));
    expect(engineFixText('linux')).toBe(t('platform.linux.engineFix'));
    expect(new Set([engineFixText('macos'), engineFixText('windows'), engineFixText('linux')]).size).toBe(3);
  });

  it('Mod 키: macOS는 ⌘만, 그 밖은 Ctrl만', () => {
    const cmd = { metaKey: true, ctrlKey: false };
    const ctrl = { metaKey: false, ctrlKey: true };
    const both = { metaKey: true, ctrlKey: true };
    expect(modPressed(cmd, 'macos')).toBe(true);
    expect(modPressed(ctrl, 'macos')).toBe(false);
    expect(modPressed(ctrl, 'windows')).toBe(true);
    expect(modPressed(cmd, 'linux')).toBe(false);
    expect(modPressed(both, 'macos')).toBe(false);
  });
});

describe('뿌리 속성(foundations §3.2·§10)', () => {
  it('글자 크기: default면 속성을 떼고, large·x-large는 붙인다', () => {
    const root = document.createElement('html');
    applyAppearance(root, { textScale: 'x-large', theme: 'system' });
    expect(root.getAttribute('data-text-scale')).toBe('x-large');
    applyAppearance(root, { textScale: 'default', theme: 'system' });
    expect(root.hasAttribute('data-text-scale')).toBe(false);
  });

  it('모양: 고른 밝게·어둡게만 붙이고 시스템이면 뗀다(D7, ADR-0813)', () => {
    const root = document.createElement('html');
    applyAppearance(root, { textScale: 'default', theme: 'dark' });
    expect(root.getAttribute('data-theme')).toBe('dark');
    applyAppearance(root, { textScale: 'default', theme: 'light' });
    expect(root.getAttribute('data-theme')).toBe('light');
    applyAppearance(root, { textScale: 'default', theme: 'system' });
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('비활성 창: macOS만 data-window-active를 둔다', () => {
    const root = document.createElement('html');
    applyWindowActive(root, false, 'macos');
    expect(root.getAttribute('data-window-active')).toBe('false');
    applyWindowActive(root, true, 'macos');
    expect(root.getAttribute('data-window-active')).toBe('true');
    applyWindowActive(root, false, 'windows');
    expect(root.hasAttribute('data-window-active')).toBe(false);
  });
});
