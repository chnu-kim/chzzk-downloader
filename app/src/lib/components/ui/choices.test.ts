// 고르는 부품 셋: 탭·거르기 칩·떠오르는 면(ADR-0805)
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Chips from './Chips.svelte';
import Segmented from './Segmented.svelte';
import Tabs from './Tabs.svelte';

const TABS = [
  { id: 'a', label: '첫째' },
  { id: 'b', label: '둘째' },
  { id: 'c', label: '셋째' },
];

describe('Tabs', () => {
  it('화살표로 바로 바뀌고 끝에서 돈다. Tab으로 닿는 것은 고른 탭 하나', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    const r = render(Tabs, { label: '종류', tabs: TABS, value: 'a', onchange, controls: 'panel' });
    expect(screen.getByRole('tablist')).toHaveAccessibleName('종류');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    expect(tabs[0]).toHaveAttribute('aria-controls', 'panel');
    expect(tabs[1]).toHaveAttribute('id', 'panel-tab-b');
    await user.tab();
    await user.keyboard('{ArrowLeft}');
    expect(onchange).toHaveBeenLastCalledWith('c');
    expect(tabs[2]).toHaveFocus();
    await r.rerender({ value: 'c' });
    await user.keyboard('{ArrowRight}');
    expect(onchange).toHaveBeenLastCalledWith('a');
    await user.keyboard('{End}');
    expect(tabs[2]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(tabs[0]).toHaveFocus();
  });

  it('고른 탭을 다시 눌러도 알리지 않는다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(Tabs, { label: '종류', tabs: TABS, value: 'a', onchange, controls: 'panel' });
    await user.click(screen.getByRole('tab', { name: '첫째' }));
    expect(onchange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('tab', { name: '둘째' }));
    expect(onchange).toHaveBeenCalledExactlyOnceWith('b');
  });
});

describe('Chips', () => {
  it('라디오 묶음이고 수는 라벨 뒤에서 함께 읽힌다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(Chips, { label: '거르기', options: [{ id: 'all', label: '모두', count: 12 }, { id: 'none', label: '안 한 것' }], value: 'all', onchange });
    expect(screen.getByRole('radiogroup')).toHaveAccessibleName('거르기');
    const all = screen.getByRole('radio', { name: '모두 12' });
    expect(all).toBeChecked();
    const none = screen.getByRole('radio', { name: '안 한 것' });
    expect(none).not.toBeChecked();
    expect([all.tabIndex, none.tabIndex]).toEqual([0, -1]);
    all.focus();
    await user.keyboard('{ArrowDown}');
    expect(onchange).toHaveBeenCalledExactlyOnceWith('none');
    expect(none).toHaveFocus();
  });

  it('꺼진 칩은 눌러도, 화살표로도 고르지 못한다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(Chips, { label: '거르기', options: [{ id: 'all', label: '모두' }, { id: 'none', label: '안 한 것', disabled: true }], value: 'all', onchange });
    const none = screen.getByRole('radio', { name: '안 한 것' });
    expect(none).toBeDisabled();
    await user.click(none);
    screen.getByRole('radio', { name: '모두' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(onchange).not.toHaveBeenCalled();
  });
});

describe('Segmented', () => {
  const options = [
    { id: 'all', label: '전체' },
    { id: 'range', label: '구간', guide: 'range' },
  ];
  it('고른 쪽만 켜지고 짚을 자리 표식은 그 단추에 붙는다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(Segmented, { label: '범위', options, value: 'all', onchange });
    const range = screen.getByRole('radio', { name: '구간' });
    expect(range).toHaveAttribute('data-guide', 'range');
    expect(screen.getByRole('radio', { name: '전체' })).toBeChecked();
    await user.click(range);
    expect(onchange).toHaveBeenCalledExactlyOnceWith('range');
  });

  it('못 고르는 쪽은 눌러도, 화살표로도 바뀌지 않는다', async () => {
    const user = userEvent.setup();
    const onchange = vi.fn();
    render(Segmented, { label: '범위', options: [options[0], { ...options[1], disabled: true }], value: 'all', onchange });
    expect(screen.getByRole('radio', { name: '구간' })).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: '구간' }));
    screen.getByRole('radio', { name: '전체' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(onchange).not.toHaveBeenCalled();
  });
});
