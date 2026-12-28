// 찾기 칸·두 줄 칸·줄 단추
import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import RowButton from './RowButton.svelte';
import SearchField from './SearchField.svelte';
import TextArea from './TextArea.svelte';

describe('SearchField', () => {
  it('자리표시가 곧 이름이고 조합 중에도 바로 찾는다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(SearchField, { label: '영상 찾기', value: '', onchange });
    const box = screen.getByRole('searchbox', { name: '영상 찾기' });
    expect(box).toHaveAttribute('placeholder', '영상 찾기');
    await user.type(box, 'ab');
    expect(onchange).toHaveBeenLastCalledWith('ab');
    (box as HTMLInputElement).value = 'ㄱ';
    await fireEvent(box, new InputEvent('input', { bubbles: true, isComposing: true }));
    expect(onchange).toHaveBeenLastCalledWith('ㄱ');
  });
});

describe('TextArea', () => {
  it('줄 수를 받고, 조합 중에는 알리지 않다가 끝날 때 한 번 알린다', async () => {
    const onchange = vi.fn();
    render(TextArea, { label: '이름', value: '가', onchange, rows: 2 });
    const box = screen.getByRole('textbox', { name: '이름' }) as HTMLTextAreaElement;
    expect(box.rows).toBe(2);
    box.value = '가ㄴ';
    await fireEvent(box, new InputEvent('input', { bubbles: true, isComposing: true }));
    expect(onchange).not.toHaveBeenCalled();
    box.value = '가나';
    await fireEvent(box, new CompositionEvent('compositionend', { bubbles: true }));
    expect(onchange).toHaveBeenCalledExactlyOnceWith('가나');
  });

  it('오류는 설명과 함께 표시된다', () => {
    render(TextArea, { label: '이름', value: '', invalid: true, 'aria-describedby': 'why' });
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('RowButton', () => {
  const children = createRawSnippet(() => ({ render: () => '<span>D:\\견본</span>' }));
  it('라벨과 값이 함께 읽히고, 따로 준 이름이 있으면 그것을 쓴다', async () => {
    const user = userEvent.setup();
    const onclick = vi.fn();
    const r = render(RowButton, { label: '저장 폴더', icon: 'folder', onclick, children });
    const b = screen.getByRole('button', { name: '저장 폴더 D:\\견본' });
    await user.click(b);
    expect(onclick).toHaveBeenCalledOnce();
    await r.rerender({ 'aria-label': '저장 폴더 바꾸기', disabled: true });
    expect(screen.getByRole('button', { name: '저장 폴더 바꾸기' })).toBeDisabled();
  });
});
