// M5 앱 틀: 앱 마크(DC-01)와 끌어 놓기 덮개 표시(DC-32)
import { render } from '@testing-library/svelte';
import { readFileSync } from 'node:fs';
import { tick } from 'svelte';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppMark from './AppMark.svelte';
import DropOverlay from './DropOverlay.svelte';
import ReceiveDropOverlay from '../receive/DropOverlay.svelte';

describe('AppMark(DC-01)', () => {
  it('장식이다: alt="" + aria-hidden, 끌 수 없다. 툴바 자리 .mark, 정보 절 자리 .mark-about', () => {
    const { container } = render(AppMark);
    const img = container.querySelector('img')!;
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('aria-hidden', 'true');
    expect(img).toHaveAttribute('draggable', 'false');
    expect(img).toHaveClass('mark');
    expect(img).not.toHaveClass('mark-about');
    const about = render(AppMark, { place: 'about' }).container.querySelector('img')!;
    expect(about).toHaveClass('mark', 'mark-about');
  });

  it('원천은 앱 아이콘 icon-source.svg 하나: 판 #0067DF, 청록 #0f766e 0, 획 128(T01.1)', () => {
    const svg = readFileSync(resolve(__dirname, '../../../../src-tauri/icons/icon-source.svg'), 'utf8');
    expect(svg).toContain('fill="#0067DF"');
    expect(svg.toLowerCase()).not.toContain('#0f766e');
    expect(svg.match(/stroke-width="(\d+)"/g)).toEqual(['stroke-width="128"', 'stroke-width="128"', 'stroke-width="128"']);
  });
});

describe('DropOverlay 표시(DC-32 32-4)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('열면 붙인 다음 프레임에 data-shown(불투명도 1), 닫으면 data-shown을 떼고 전환 뒤 뗀다', async () => {
    const view = render(DropOverlay, { open: true });
    const el = () => document.querySelector('.drop-overlay');
    expect(el()).not.toBeNull();
    expect(el()).not.toHaveAttribute('data-shown');
    await vi.advanceTimersByTimeAsync(20);
    expect(el()).toHaveAttribute('data-shown');
    await view.rerender({ open: false });
    expect(el()).not.toBeNull();
    expect(el()).not.toHaveAttribute('data-shown');
    await vi.advanceTimersByTimeAsync(200);
    expect(el()).toBeNull();
    view.unmount();
  });

  it('놓으면 전환 없이 바로 뗀다(사용처가 컴포넌트째 뗀다)', async () => {
    const view = render(ReceiveDropOverlay, { ondropurl: () => {} });
    // jsdom에는 DataTransfer가 없어 종류·읽기만 흉내 낸다
    const dt = () => ({ types: ['text/plain'], getData: () => 'https://example.invalid/x', dropEffect: 'none' });
    window.dispatchEvent(Object.assign(new Event('dragenter', { bubbles: true, cancelable: true }), { dataTransfer: dt() }));
    await vi.advanceTimersByTimeAsync(20);
    expect(document.querySelector('.drop-overlay')).not.toBeNull();
    window.dispatchEvent(Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: dt() }));
    await tick();
    expect(document.querySelector('.drop-overlay')).toBeNull();
    view.unmount();
  });

  it('CSS: 막은 단색 + 알파(color-mix … transparent), 흐림·그림자 없음, 전환은 opacity --motion-fast뿐, 점선은 --space-6 안쪽', () => {
    const css = readFileSync(resolve(__dirname, '../../../styles/ui.css'), 'utf8');
    const block = (sel: string) => css.match(new RegExp(`\\n${sel.replace(/[.[\]:]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? '';
    const overlay = block('.drop-overlay');
    expect(overlay).toMatch(/background: color-mix\(in srgb, var\(--bg\) 80%, transparent\)/);
    expect(overlay).toMatch(/transition: opacity var\(--motion-fast\) linear/);
    expect(overlay).not.toMatch(/backdrop-filter|box-shadow|transform/);
    expect(block('.drop-overlay::before')).toMatch(/inset: var\(--space-6\)/);
  });
});
