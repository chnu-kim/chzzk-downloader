// 고르는 칸(components.md §2.5, ADR-0804): W3C APG 고르기 전용 콤보박스 동작. 자리·모양은 웹 E2E select.spec.ts가 본다
import { createEvent, fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Select from './Select.svelte';

const options = [
  { value: 0, label: '제한 없음' },
  { value: 1, label: '느리게' },
  { value: 2, label: '보통', disabled: true },
  { value: 3, label: '빠르게' },
  { value: 4, label: '아주 빠르게' },
];

function setup(props: Record<string, unknown> = {}) {
  const onchange = vi.fn();
  const r = render(Select<number>, { value: 1, label: '속도', options, onchange, ...props } as never);
  return { ...r, onchange, user: userEvent.setup(), box: screen.getByRole('combobox') };
}
const list = () => screen.queryByRole('listbox');
const active = (box: HTMLElement) => document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent?.trim();

afterEach(() => vi.useRealTimers());

describe('Select: 역할과 상태', () => {
  it('닫힘: 단추 콤보박스에 값 글, 목록·가리키는 자리는 없다', () => {
    const { box } = setup({ 'aria-describedby': 'why' });
    expect(box.tagName).toBe('BUTTON');
    expect(box).toHaveAttribute('type', 'button');
    expect(box).toHaveAccessibleName('속도');
    expect(box).toHaveTextContent(/^느리게$/);
    expect(box).toHaveAttribute('aria-haspopup', 'listbox');
    expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(box).not.toHaveAttribute('aria-controls');
    expect(box).not.toHaveAttribute('aria-activedescendant');
    expect(box).toHaveAttribute('aria-describedby', 'why');
    expect(list()).toBeNull();
  });

  it('열림: aria-controls·이름이 이어지고, 고른 항목만 aria-selected, 꺼진 항목은 aria-disabled', async () => {
    const { box, user } = setup();
    await user.click(box);
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(box.getAttribute('aria-controls')).toBe(list()!.id);
    expect(list()).toHaveAccessibleName('속도');
    const opts = screen.getAllByRole('option');
    expect(opts.map((o) => o.textContent?.trim())).toEqual(options.map((o) => o.label));
    expect(opts.map((o) => o.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false', 'false', 'false']);
    expect(opts.filter((o) => o.getAttribute('aria-disabled') === 'true')).toEqual([opts[2]]);
    expect(active(box)).toBe('느리게');
  });

  it('labelledby 이름은 칸과 목록에 함께 붙는다', async () => {
    const lab = document.createElement('span');
    lab.id = 'lab';
    lab.textContent = '최대 속도';
    document.body.append(lab);
    const { box, user } = setup({ label: undefined, labelledby: 'lab' });
    expect(box).toHaveAccessibleName('최대 속도');
    await user.click(box);
    expect(list()).toHaveAccessibleName('최대 속도');
    lab.remove();
  });

  it('invalid·required·disabled와 넘긴 속성', async () => {
    const { box, user, rerender } = setup({ invalid: true, 'aria-describedby': 'e', required: true, tabindex: -1, 'data-x': 'y' });
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(box).toHaveAttribute('aria-required', 'true');
    expect(box).toHaveAttribute('tabindex', '-1');
    expect(box).toHaveAttribute('data-x', 'y');
    await user.click(box);
    expect(list()).not.toBeNull();
    // 열린 사이 꺼지면 닫힌다
    await rerender({ disabled: true } as never);
    expect(box).toBeDisabled();
    expect(list()).toBeNull();
    await user.click(box);
    expect(list()).toBeNull();
  });

  it('폭 견본은 선택지마다 하나이고 칸의 글에 섞이지 않는다', () => {
    const { box } = setup();
    expect([...box.querySelectorAll('.select-size')].map((e) => e.getAttribute('data-label'))).toEqual(options.map((o) => o.label));
    expect(box.textContent?.trim()).toBe('느리게');
  });
});

describe('Select: 키보드', () => {
  it.each(['{Enter}', ' ', '{ArrowDown}', '{ArrowUp}', '{Alt>}{ArrowDown}{/Alt}'])('%s로 열고 고른 항목을 가리킨다(값은 그대로)', async (k) => {
    const { box, user, onchange } = setup();
    box.focus();
    await user.keyboard(k);
    expect(list()).not.toBeNull();
    expect(active(box)).toBe('느리게');
    expect(onchange).not.toHaveBeenCalled();
  });

  it('Home·End로 열면 처음·끝을 가리킨다', async () => {
    const { box, user } = setup();
    box.focus();
    await user.keyboard('{End}');
    expect(active(box)).toBe('아주 빠르게');
    await user.keyboard('{Escape}{Home}');
    expect(active(box)).toBe('제한 없음');
  });

  it('움직이는 동안 값이 바뀌지 않고, 꺼진 항목을 건너뛰며 끝에서 멈춘다', async () => {
    const { box, user, onchange } = setup();
    box.focus();
    await user.keyboard('{Enter}{ArrowDown}');
    expect(active(box)).toBe('빠르게');
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(active(box)).toBe('아주 빠르게');
    await user.keyboard('{Home}{ArrowUp}');
    expect(active(box)).toBe('제한 없음');
    await user.keyboard('{PageDown}');
    expect(active(box)).toBe('아주 빠르게');
    await user.keyboard('{PageUp}');
    expect(active(box)).toBe('제한 없음');
    await user.keyboard('{End}');
    expect(active(box)).toBe('아주 빠르게');
    expect(box).toHaveTextContent(/^느리게$/);
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('느리게');
    expect(onchange).not.toHaveBeenCalled();
  });

  it.each(['{Enter}', ' ', '{Alt>}{ArrowUp}{/Alt}'])('%s로 정하고 닫고 포커스는 칸에 남는다', async (k) => {
    const { box, user, onchange } = setup();
    box.focus();
    await user.keyboard(`{Enter}{ArrowDown}${k}`);
    expect(onchange.mock.calls).toEqual([[3]]);
    expect(box).toHaveTextContent(/^빠르게$/);
    expect(list()).toBeNull();
    expect(box).toHaveFocus();
  });

  it('Tab은 정하고 다음으로, Shift+Tab은 정하고 앞으로 간다', async () => {
    const next = document.createElement('button');
    const { box, user, onchange } = setup();
    document.body.append(next);
    box.focus();
    await user.keyboard('{Enter}{ArrowDown}');
    await user.tab();
    expect(onchange).toHaveBeenLastCalledWith(3);
    expect(next).toHaveFocus();
    expect(list()).toBeNull();
    await user.tab({ shift: true });
    await user.keyboard('{Enter}{End}');
    await user.tab({ shift: true });
    expect(onchange).toHaveBeenLastCalledWith(4);
    expect(box).not.toHaveFocus();
    next.remove();
  });

  it('Esc는 바꾸지 않고 닫고 바깥으로 새지 않는다. 닫힌 칸의 Esc는 바깥이 받는다', async () => {
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    const { box, user, onchange } = setup();
    box.focus();
    await user.keyboard('{Enter}{ArrowDown}{Escape}');
    expect(list()).toBeNull();
    expect(onchange).not.toHaveBeenCalled();
    expect(box).toHaveTextContent(/^느리게$/);
    expect(box).toHaveFocus();
    expect(outer).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(outer).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', outer);
  });

  it('닫힌 칸의 Mod+Enter는 화면 단축키다(열지 않는다)', async () => {
    const { box, user } = setup();
    box.focus();
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(list()).toBeNull();
  });

  it('같은 값을 다시 고르면 onchange가 없다. 꺼진 항목이 값이면 그 자리에서 열리고 정해지지 않는다', async () => {
    const { box, user, onchange, rerender } = setup();
    box.focus();
    await user.keyboard('{Enter}{Enter}');
    expect(onchange).not.toHaveBeenCalled();
    await rerender({ value: 2 } as never);
    await user.keyboard('{Enter}');
    expect(active(box)).toBe('보통');
    await user.keyboard('{Enter}');
    expect(list()).toBeNull();
    expect(onchange).not.toHaveBeenCalled();
  });
});

describe('Select: 글자로 찾기', () => {
  it('닫힌 칸에서 치면 열고 찾는다, 값은 Enter로만 바뀐다', async () => {
    const { box, user, onchange } = setup();
    box.focus();
    await user.keyboard('빠');
    expect(list()).not.toBeNull();
    expect(active(box)).toBe('빠르게');
    expect(onchange).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(onchange.mock.calls).toEqual([[3]]);
  });

  it('조합 중 keydown은 글쇠 자리로 찾고, 조합 중 Enter·화살표는 듣지 않는다', async () => {
    const { box, onchange } = setup();
    box.focus();
    await fireEvent.keyDown(box, { key: 'Process', code: 'KeyD', keyCode: 229 });
    expect(active(box)).toBe('아주 빠르게');
    await fireEvent.keyDown(box, { key: 'ArrowUp', isComposing: true });
    expect(active(box)).toBe('아주 빠르게');
    await fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    expect(list()).not.toBeNull();
    expect(onchange).not.toHaveBeenCalled();
  });

  it('틈을 두고 치면 새로 찾는다', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { box } = setup();
    box.focus();
    await fireEvent.keyDown(box, { key: '아' });
    expect(active(box)).toBe('아주 빠르게');
    now.mockReturnValue(5000);
    await fireEvent.keyDown(box, { key: '느' });
    expect(active(box)).toBe('느리게');
    now.mockRestore();
  });
});

describe('Select: 포인터와 닫기', () => {
  it('항목을 누르면 정하고, 꺼진 항목은 눌러도 그대로 열려 있다', async () => {
    const { box, user, onchange } = setup();
    await user.click(box);
    await user.click(screen.getByRole('option', { name: '보통' }));
    expect(list()).not.toBeNull();
    expect(onchange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('option', { name: '빠르게' }));
    expect(onchange.mock.calls).toEqual([[3]]);
    expect(list()).toBeNull();
    expect(box).toHaveFocus();
  });

  it('올린 항목을 가리키되 꺼진 항목은 지나친다', async () => {
    const { box, user, onchange } = setup();
    await user.click(box);
    await user.hover(screen.getByRole('option', { name: '빠르게' }));
    expect(active(box)).toBe('빠르게');
    await user.hover(screen.getByRole('option', { name: '보통' }));
    expect(active(box)).toBe('빠르게');
    expect(onchange).not.toHaveBeenCalled();
  });

  it('칸을 다시 누르거나 바깥을 누르거나 포커스를 잃으면 바꾸지 않고 닫는다', async () => {
    const { box, user, onchange } = setup();
    await user.click(box);
    await user.keyboard('{ArrowDown}');
    await user.click(box);
    expect(list()).toBeNull();
    await user.click(box);
    await user.keyboard('{ArrowDown}');
    await user.click(document.body);
    expect(list()).toBeNull();
    await user.click(box);
    await user.keyboard('{ArrowDown}');
    box.blur();
    await vi.waitFor(() => expect(list()).toBeNull());
    expect(onchange).not.toHaveBeenCalled();
  });

  it('창 크기가 바뀌거나 끌기가 들어오면 닫는다. 칸이 제자리인 스크롤 알림에는 닫지 않고, 움직였으면 닫는다', async () => {
    const { box, user } = setup();
    await user.click(box);
    await fireEvent(window, new Event('resize'));
    expect(list()).toBeNull();
    await user.click(box);
    await fireEvent(window, new Event('dragenter'));
    expect(list()).toBeNull();
    await user.click(box);
    await fireEvent.scroll(document);
    expect(list()).not.toBeNull();
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -40, 100, 28));
    await fireEvent.scroll(document);
    expect(list()).toBeNull();
  });

  it('목록 위 누름은 포커스를 빼앗지 않는다', async () => {
    const { box, user } = setup();
    await user.click(box);
    const down = createEvent.mouseDown(list()!);
    await fireEvent(list()!, down);
    expect(down.defaultPrevented).toBe(true);
  });
});

describe('Select: 줄 모양과 덧붙는 글(ADR-0805)', () => {
  const options = [
    { value: 'a', label: '1080p', detail: '약 2.1GB' },
    { value: 'b', label: '720p' },
  ];
  it('닫힌 칸에 라벨·값·덧붙는 글이 보이고 목록 항목의 이름에도 든다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(Select, { label: '화질', variant: 'row', value: 'a', options, onchange });
    const box = screen.getByRole('combobox', { name: '화질' });
    expect(box).toHaveTextContent('화질');
    expect(box.querySelector('.select-value')).toHaveTextContent('1080p · 약 2.1GB');
    await user.click(box);
    expect(screen.getByRole('option', { name: '1080p 약 2.1GB' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('option', { name: '720p' }));
    expect(onchange).toHaveBeenCalledExactlyOnceWith('b');
  });
});
