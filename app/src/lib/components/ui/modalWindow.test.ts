// 큰 창(다운로드 창·파일 창·처음 안내 카드): 모달 층, Esc, 대화상자와 겹칠 때
import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Harness from './test/ModalWindowHarness.svelte';
import Scroll from './test/ModalWindowScroll.svelte';
import { modalLayerDepth } from './modalLayer';
import type { ModalWindowSize } from './vocab';

async function open(size: ModalWindowSize) {
  const user = userEvent.setup();
  const onclosed = vi.fn();
  const r = render(Harness, { size, onclosed });
  const opener = screen.getByRole('button', { name: '창 열기' });
  await user.click(opener);
  await tick();
  return { ...r, user, onclosed, opener };
}

describe('ModalWindow', () => {
  it('열리면 상자에 초점, 뒤는 inert, 안내가 붙을 자리가 있다. 닫히면 연 단추로 돌아온다', async () => {
    const { user, onclosed, opener, container } = await open('wide');
    const win = screen.getByRole('dialog', { name: '창 제목' });
    expect(win).toHaveAttribute('aria-modal', 'true');
    expect(win).toHaveAttribute('data-guide-host');
    expect(win).toHaveFocus();
    expect(container).toHaveAttribute('inert');
    await user.keyboard('{Escape}');
    expect(onclosed).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(modalLayerDepth()).toBe(0);
    expect(opener).toHaveFocus();
  });

  it('막을 눌러도, 길게 누른 Esc로도 닫히지 않는다', async () => {
    const { onclosed } = await open('normal');
    const win = screen.getByRole('dialog');
    await fireEvent.mouseDown(win.parentElement!);
    await fireEvent.click(win.parentElement!);
    await fireEvent.keyDown(win, { key: 'Escape', repeat: true });
    await fireEvent.keyDown(win, { key: 'Escape', isComposing: true });
    expect(onclosed).not.toHaveBeenCalled();
  });

  it.each(['normal', 'wide'] as const)('%s 위에 대화상자가 바로 뜨고 Esc는 위의 것만 닫는다', async (size) => {
    const { user, onclosed } = await open(size);
    const inner = screen.getByRole('button', { name: '안에서 열기' });
    await user.click(inner);
    await tick();
    expect(screen.getByRole('alertdialog', { name: '물어보기' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onclosed).not.toHaveBeenCalled();
    expect(inner).toHaveFocus();
  });

  it('card는 뒤에 대화상자가 기다리면 물러난다', async () => {
    const { onclosed } = await open('card');
    await fireEvent.click(screen.getByText('대화상자 열기'));
    await tick();
    await tick();
    expect(onclosed).toHaveBeenCalledExactlyOnceWith('yield');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('alertdialog', { name: '물어보기' })).toBeInTheDocument();
  });

  it('card는 떠 있는 대화상자가 닫힐 때까지 기다린다', async () => {
    const user = userEvent.setup();
    render(Harness, { size: 'card', onclosed: vi.fn() });
    await user.click(screen.getByText('대화상자 열기'));
    await tick();
    await fireEvent.click(screen.getByText('창 열기'));
    await tick();
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.keyboard('{Escape}');
    await tick();
    expect(screen.getByRole('dialog', { name: '창 제목' })).toBeInTheDocument();
  });
});

describe('넘치는 본문', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  /** 본문이 `content` 높이이고 칸은 100이다 */
  function sized(content: number) {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(content);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly run: () => void) {}
        observe() {
          this.run();
        }
        disconnect() {}
      },
    );
  }

  it('안에 초점을 둘 것이 없으면 본문이 초점을 받아 키보드로 스크롤된다', () => {
    sized(300);
    render(Scroll);
    expect(screen.getByRole('group', { name: '긴 창' })).toHaveAttribute('tabindex', '0');
  });

  it.each([
    ['단추가 있으면', 300, true],
    ['넘치지 않으면', 100, false],
  ])('%s 본문은 탭 차례에 들지 않는다', (_why, content, control) => {
    sized(content);
    render(Scroll, { control });
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.getByRole('dialog', { name: '긴 창' }).querySelector('[tabindex="0"]')).toBeNull();
  });
});
