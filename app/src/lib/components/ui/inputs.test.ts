import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Disclosure from './Disclosure.svelte';
import RadioGroup from './RadioGroup.svelte';
import SecretField from './SecretField.svelte';
import Select from './Select.svelte';
import Switch from './Switch.svelte';
import TextField from './TextField.svelte';
import RadioHarness from './test/RadioHarness.svelte';
import { t } from '../../copy/ko';
import { platform } from '../../stores/platform.svelte';
import { pickOption } from '../../../test/select';

const body = createRawSnippet(() => ({ render: () => `<p>안쪽 내용</p>` }));

describe('TextField', () => {
  it('고정 속성과 접근 이름', () => {
    render(TextField, { value: '', label: '주소' });
    const input = screen.getByRole('textbox', { name: '주소' });
    expect(input).toHaveClass('field');
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('spellcheck', 'false');
    expect(input).toHaveAttribute('autocorrect', 'off');
    expect(input).toHaveAttribute('autocapitalize', 'off');
  });

  it('입력하면 onchange(value), 조합 중에는 부르지 않는다', async () => {
    const onchange = vi.fn();
    render(TextField, { value: '', label: '주소', onchange });
    const input = screen.getByRole('textbox', { name: '주소' }) as HTMLInputElement;
    input.value = 'a';
    await fireEvent.input(input);
    expect(onchange).toHaveBeenLastCalledWith('a');
    onchange.mockClear();
    input.value = 'ㅎ';
    await fireEvent.input(input, { isComposing: true });
    expect(onchange).not.toHaveBeenCalled();
    input.value = '한';
    await fireEvent.compositionEnd(input);
    expect(onchange).toHaveBeenCalledWith('한');
  });

  it('invalid면 aria-invalid와 aria-describedby', () => {
    render(TextField, { value: 'x', label: '주소', invalid: true, 'aria-describedby': 'err' });
    const input = screen.getByRole('textbox', { name: '주소' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'err');
  });

  it('이름 없는 TextField·invalid만 준 TextField는 타입 오류다', () => {
    // @ts-expect-error 이름이 없다
    void (() => render(TextField, { value: '' }));
    // @ts-expect-error invalid만 주고 설명 요소가 없다
    void (() => render(TextField, { value: '', label: '주소', invalid: true }));
  });
});

describe('SecretField', () => {
  it('라벨은 그대로고 aria-pressed로 password와 text를 오간다', async () => {
    const user = userEvent.setup();
    const { container } = render(SecretField, { value: 'abc', label: '쿠키' });
    const input = container.querySelector('input')!;
    expect(input).toHaveAttribute('type', 'password');
    const toggle = screen.getByRole('button', { name: '값 보기' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: '값 보기' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(toggle);
    expect(input).toHaveAttribute('type', 'password');
  });

  it('입력이 disabled여도 토글은 살아 있다', async () => {
    const user = userEvent.setup();
    const { container } = render(SecretField, { value: 'abc', label: '쿠키', disabled: true });
    const input = container.querySelector('input')!;
    expect(input).toBeDisabled();
    const toggle = screen.getByRole('button', { name: '값 보기' });
    expect(toggle).not.toBeDisabled();
    await user.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
  });
});

describe('Select', () => {
  it('숫자 값을 숫자로 돌려주고 마크업은 select-wrap > .select + 화살표', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    const { container } = render(Select<number>, {
      value: 2,
      label: '동시 받기',
      options: [
        { value: 1, label: '1' },
        { value: 2, label: '2' },
        { value: 3, label: '3' },
      ],
      onchange,
    });
    const select = screen.getByRole('combobox', { name: '동시 받기' });
    expect(select).toHaveClass('select');
    expect(select.parentElement).toHaveClass('select-wrap');
    expect(container.querySelector('.select + svg.icon')).not.toBeNull();
    await pickOption(user, select, '3');
    expect(onchange).toHaveBeenCalledWith(3);
  });

  it('variant="inline"은 한 줄 가로 묶음(radiogroup-inline), 기본은 세로', () => {
    const opts = [
      { id: 'a', value: 1, label: '기본' },
      { id: 'b', value: 2, label: '크게' },
    ];
    const { container, unmount } = render(RadioGroup<number>, { name: 'x', label: '크기', value: 1, options: opts });
    expect(container.querySelector('.radiogroup')).not.toHaveClass('radiogroup-inline');
    unmount();
    const r = render(RadioGroup<number>, { name: 'x', label: '크기', value: 1, options: opts, variant: 'inline' });
    expect(r.container.querySelector('.radiogroup')).toHaveClass('radiogroup-inline');
  });

  it('이름이 필수다', () => {
    // @ts-expect-error 이름이 없다
    void (() => render(Select<string>, { value: 'a', options: [{ value: 'a', label: 'A' }] }));
  });
});

describe('Switch', () => {
  it('aria-checked로 말하고 Space로 토글한다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(Switch, { value: false, label: '자동으로 이어받기', onchange });
    const sw = screen.getByRole('switch', { name: '자동으로 이어받기' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    sw.focus();
    await user.keyboard(' ');
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(onchange).toHaveBeenCalledWith(true);
    await user.click(sw);
    expect(onchange).toHaveBeenLastCalledWith(false);
  });

  it('disabled여도 켜짐을 노출한다', () => {
    render(Switch, { value: true, label: '잠김', disabled: true });
    const sw = screen.getByRole('switch', { name: '잠김' });
    expect(sw).toBeDisabled();
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  // DC-21 21-5(T21.6): Windows만 왼쪽에 켬/끔 상태 글자(aria-hidden, 두 낱말이 한 칸에 겹쳐 지금 아닌 쪽은 숨김),
  // macOS·Linux·OS 모름은 글자 없음. 접근 이름·상태는 세 OS 모두 스위치가 말하고 글자가 이름에 섞이지 않는다
  describe('OS별 상태 글자', () => {
    afterEach(() => platform.set(null));
    it.each([
      ['windows', true],
      ['macos', false],
      ['linux', false],
      [null, false],
    ] as const)('%s: 상태 글자 %s, 접근 이름 그대로', async (os, has) => {
      platform.set(os);
      const user = userEvent.setup();
      const { container } = render(Switch, { value: false, label: '자동으로 이어받기' });
      const sw = screen.getByRole('switch', { name: '자동으로 이어받기' });
      const state = container.querySelector('.switch-state');
      expect(state !== null).toBe(has);
      if (state) {
        expect(state).toHaveAttribute('aria-hidden', 'true');
        // 스위치 왼쪽(앞 형제)이고 두 낱말 모두 있다(칸 폭 = 넓은 쪽)
        expect(state.nextElementSibling).toBe(sw);
        const [on, off] = [...state.children];
        expect(on.textContent).toBe(t('switch.state.on'));
        expect(off.textContent).toBe(t('switch.state.off'));
        expect(on).toHaveClass('switch-state-idle');
        expect(off).not.toHaveClass('switch-state-idle');
      }
      await user.click(sw);
      expect(screen.getByRole('switch', { name: '자동으로 이어받기' })).toHaveAttribute('aria-checked', 'true');
      if (state) {
        const [on, off] = [...state.children];
        expect(on).not.toHaveClass('switch-state-idle');
        expect(off).toHaveClass('switch-state-idle');
      }
    });
  });
});

describe('RadioGroup', () => {
  it('네이티브 라디오이고 방향키로 바로 고른다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(RadioHarness, { onchange });
    expect(screen.getByRole('radiogroup', { name: '화질' })).toBeInTheDocument();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios.every((r) => r.getAttribute('name') === 'quality')).toBe(true);
    expect(radios.map((r) => (r as HTMLInputElement).checked)).toEqual([false, true, false]);

    await user.tab();
    expect(radios[1]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(radios[2]).toHaveFocus();
    expect(radios[2]).toBeChecked();
    expect(screen.getByTestId('value')).toHaveTextContent('480');
    expect(onchange).toHaveBeenLastCalledWith(480);

    await user.click(radios[0]);
    expect(screen.getByTestId('value')).toHaveTextContent('1080');
    expect(onchange).toHaveBeenCalledTimes(2);
  });

  // UI 개편 MG2: 링은 선택지(label.choice)에 그리므로 키보드 포커스 때 그 선택지를 가까운 쪽으로 보인다(링 자리 scroll-margin은 CSS)
  it('키보드 포커스가 오면 링을 그리는 선택지(label)를 가까운 쪽으로 스크롤한다', async () => {
    const user = userEvent.setup();
    const calls: [string, ScrollIntoViewOptions | boolean | undefined][] = [];
    const spy = vi.fn(function (this: Element, o?: ScrollIntoViewOptions | boolean) {
      calls.push([this.tagName, o]);
    });
    Element.prototype.scrollIntoView = spy;
    try {
      render(RadioHarness, { onchange: vi.fn() });
      await user.tab();
      expect(calls[0]).toEqual(['LABEL', { block: 'nearest', inline: 'nearest' }]);
      const n = calls.length;
      await user.keyboard('{ArrowDown}');
      expect(calls.length).toBeGreaterThan(n);
      expect(calls.at(-1)![0]).toBe('LABEL');
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('description·trailing을 그리고 disabled 행은 고를 수 없다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(RadioHarness, { onchange, disabledId: 'q480' });
    expect(screen.getByText('큰 화면')).toHaveClass('choice-description');
    expect(screen.getByTestId('trail-q720').parentElement).toHaveClass('choice-trailing');
    const disabled = screen.getByRole('radio', { name: /480p/ });
    expect(disabled).toBeDisabled();
    await user.click(disabled);
    expect(onchange).not.toHaveBeenCalled();
  });

  it('이름이 필수다', () => {
    // @ts-expect-error 이름이 없다
    void (() => render(RadioGroup<number>, { name: 'x', value: 1, options: [] }));
  });
});

describe('Disclosure', () => {
  it('details/summary이고 제목은 기본 h2, heading="h3"면 h3', () => {
    const { container, unmount } = render(Disclosure, { title: '고급', children: body });
    expect(container.querySelector('details.disclosure > summary > h2')).toHaveTextContent('고급');
    unmount();
    const r = render(Disclosure, { title: '고급', heading: 'h3', children: body });
    expect(r.container.querySelector('summary > h3')).toHaveTextContent('고급');
  });

  it('inline은 disclosure-inline이고 제목이 글자 그대로다', () => {
    const { container } = render(Disclosure, { variant: 'inline', title: '값을 찾는 방법', children: body });
    expect(container.querySelector('details')).toHaveClass('disclosure', 'disclosure-inline');
    expect(container.querySelector('summary h2, summary h3')).toBeNull();
    expect(container.querySelector('.disclosure-panel')).toHaveTextContent('안쪽 내용');
  });

  // T22.4(UI 개편 DC-22 22-1): 닫힌 group은 다루는 영역을 그리지 않는다(패널 hidden), 클릭 한 번에 aria-expanded와 hidden이 함께 바뀐다
  it('group은 제목 요소 안 토글(aria-expanded + aria-controls)이고 닫히면 패널이 hidden이다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    const { container } = render(Disclosure, { variant: 'group', title: '완료 12', heading: 'h3', onchange, children: body });
    expect(container.querySelector('details')).toBeNull();
    const toggle = screen.getByRole('button', { name: '완료 12' });
    expect(toggle.closest('h3')).not.toBeNull();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panel = container.querySelector<HTMLElement>('.disclosure-group-panel')!;
    expect(toggle).toHaveAttribute('aria-controls', panel.id);
    expect(container.querySelectorAll(`#${CSS.escape(panel.id)}`)).toHaveLength(1);
    expect(panel.hidden).toBe(true);
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(panel.hidden).toBe(false);
    expect(panel).toHaveTextContent('안쪽 내용');
    expect(onchange).toHaveBeenLastCalledWith(true);
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(panel.hidden).toBe(true);
  });

  it('group의 덧붙임 글(note)은 제목과 다른 요소로 단추 안에 들어 접근 이름에 함께 든다', () => {
    render(Disclosure, { variant: 'group', title: '완료 12', heading: 'h3', note: '7개 더 보기', children: body });
    const toggle = screen.getByRole('button', { name: '완료 12 7개 더 보기' });
    expect(toggle.querySelector('.disclosure-title')).toHaveTextContent('완료 12');
    expect(toggle.querySelector('.disclosure-note')).toHaveTextContent('7개 더 보기');
  });

  it('열면 onchange(true), open prop으로 시작할 수 있다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    const { container, unmount } = render(Disclosure, { title: '고급', onchange, children: body });
    const details = container.querySelector('details')!;
    expect(details.open).toBe(false);
    await user.click(container.querySelector('summary')!);
    await vi.waitFor(() => expect(onchange).toHaveBeenCalledWith(true));
    expect(details.open).toBe(true);
    unmount();
    const r = render(Disclosure, { title: '고급', open: true, children: body });
    expect(r.container.querySelector('details')!.open).toBe(true);
  });
});
