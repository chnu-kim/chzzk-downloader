import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { ko } from '../../copy/ko';
import Menu from './Menu.svelte';
import { MENU_TRIGGER } from './vocab';

describe('Menu', () => {
  it('열면 첫 항목, ↑↓로 이동, 위험 항목은 맨 아래(위에 선), Esc는 버튼으로 돌아간다', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();
    const copy = vi.fn();
    render(Menu, {
      label: '더 보기',
      items: [
        { id: 'remove', label: '목록에서 지우기', tone: 'danger', onclick: remove },
        { id: 'copy', label: '주소 복사', onclick: copy },
      ],
    });
    const trigger = screen.getByRole('button', { name: '더 보기' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent?.trim())).toEqual(['주소 복사', '목록에서 지우기']);
    expect(items[1]).toHaveClass('menu-item', 'tone-danger');
    expect(screen.getByRole('menu')).toHaveClass('menu');
    expect(screen.getByRole('menu')).toHaveAccessibleName('더 보기');
    // 위험 항목 위에만 구분선이 있다
    const separator = screen.getByRole('separator');
    expect(separator).toHaveClass('menu-separator');
    expect(separator.nextElementSibling).toBe(items[1]);
    expect(items[0]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(items[1]).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(screen.getByRole('menuitem', { name: '주소 복사' }));
    expect(copy).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('위험 항목이 없으면 구분선도 없다', async () => {
    const user = userEvent.setup();
    render(Menu, {
      label: '더 보기',
      items: [
        { id: 'a', label: '하나', onclick: () => {} },
        { id: 'b', label: '둘', onclick: () => {} },
      ],
    });
    await user.click(screen.getByRole('button', { name: '더 보기' }));
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('disabled 항목은 aria-disabled이고 속성 disabled가 아니다. 포커스를 받지만 실행하지 않는다', async () => {
    const user = userEvent.setup();
    const run = vi.fn();
    render(Menu, {
      label: '더 보기',
      items: [
        { id: 'open', label: '열기', disabled: true, onclick: run },
        { id: 'copy', label: '복사', onclick: () => {} },
      ],
    });
    await user.click(screen.getByRole('button', { name: '더 보기' }));
    const disabled = screen.getByRole('menuitem', { name: '열기' });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    expect(disabled).not.toHaveAttribute('disabled');
    expect(disabled).toHaveFocus(); // 첫 항목이라 포커스가 닿는다
    await user.click(disabled);
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('trigger="text"는 보이는 글자가 이름이고 aria-haspopup·aria-expanded를 가진다', async () => {
    const user = userEvent.setup();
    render(Menu, { label: '계정 메뉴', trigger: 'text', text: '내 채널', items: [{ id: 'out', label: '로그아웃', onclick: () => {} }] });
    const trigger = screen.getByRole('button', { name: '내 채널' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu')).toHaveAccessibleName('계정 메뉴');
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
  });

  it('trigger="text"의 글자는 말줄임 칸(.menu-text) 하나에 있고, ▾는 그 밖에 있다(Y4)', () => {
    render(Menu, { label: '계정 메뉴', trigger: 'text', text: '아주 긴 채널 이름', items: [{ id: 'out', label: '로그아웃', onclick: () => {} }] });
    const trigger = screen.getByRole('button', { name: '아주 긴 채널 이름' });
    const text = trigger.querySelector('.menu-text');
    expect(text).toHaveTextContent('아주 긴 채널 이름');
    expect(text?.querySelector('svg')).toBeNull();
    expect(trigger.querySelector('svg')).not.toBeNull();
  });

  it('Home·End·Tab, 바깥 누르기', async () => {
    const user = userEvent.setup();
    render(Menu, {
      label: '더 보기',
      items: ['a', 'b', 'c'].map((id) => ({ id, label: id, onclick: () => {} })),
    });
    const trigger = screen.getByRole('button', { name: '더 보기' });
    await user.click(trigger);
    await user.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'c' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('menuitem', { name: 'a' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'c' })).toHaveFocus();
    await user.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('IME 조합 중의 키는 무시한다', async () => {
    const user = userEvent.setup();
    render(Menu, { label: '더 보기', items: [{ id: 'a', label: 'a', onclick: () => {} }] });
    const trigger = screen.getByRole('button', { name: '더 보기' });
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, isComposing: true }));
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });
});

describe('Menu 위치', () => {
  it('아래로 나가면 위로 뒤집고(data-placement="top"), 들어가면 그대로 둔다', async () => {
    const rect = (top: number, bottom: number) =>
      ({ top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element) {
        return this.getAttribute('role') === 'menu' ? rect(window.innerHeight - 20, window.innerHeight + 80) : rect(400, 428);
      });
    const user = userEvent.setup();
    render(Menu, { label: '더 보기', items: [{ id: 'a', label: 'a', onclick: () => {} }] });
    await user.click(screen.getByRole('button', { name: '더 보기' }));
    expect(screen.getByRole('menu')).toHaveAttribute('data-placement', 'top');
    await user.keyboard('{Escape}');
    spy.mockImplementation(() => rect(0, 10));
    await user.click(screen.getByRole('button', { name: '더 보기' }));
    expect(screen.getByRole('menu')).not.toHaveAttribute('data-placement');
    spy.mockRestore();
  });

  // 세 레인 합친 뒤 menu/covered(320×231 목록 행 메뉴): 위로 뒤집은 첫 항목이 스크롤 영역 윗변 밖(툴바 밑)으로 잘렸다
  it('위로 뒤집어도 자르는 스크롤 조상 윗변 위로 나가면 뒤집지 않고, 그 안에 들어오면 뒤집는다', async () => {
    const rect = (top: number, bottom: number) =>
      ({ top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    document.body.append(scroller);
    let clip = 350;
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this === scroller) return rect(clip, window.innerHeight);
      // 패널 높이 100, 트리거 윗변 400: 위로 뒤집으면 윗변이 300
      return this.getAttribute('role') === 'menu' ? rect(window.innerHeight - 20, window.innerHeight + 80) : rect(400, 428);
    });
    const user = userEvent.setup();
    render(Menu, { target: scroller, props: { label: '더 보기', items: [{ id: 'a', label: 'a', onclick: () => {} }] } });
    await user.click(screen.getByRole('button', { name: '더 보기' }));
    expect(screen.getByRole('menu')).not.toHaveAttribute('data-placement');
    await user.keyboard('{Escape}');
    clip = 280;
    await user.click(screen.getByRole('button', { name: '더 보기' }));
    expect(screen.getByRole('menu')).toHaveAttribute('data-placement', 'top');
    spy.mockRestore();
    scroller.remove();
  });

  it('위아래 어느 쪽도 스크롤 영역 안에 다 안 들어오면 창 기준으로 띄우고, 둘레가 스크롤되면 닫는다', async () => {
    const rect = (top: number, bottom: number) =>
      ({ top, bottom, height: bottom - top, left: 100, right: 200, width: 100, x: 100, y: top, toJSON: () => ({}) }) as DOMRect;
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    document.body.append(scroller);
    let menuTop = 432;
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this === scroller) return rect(menuTop - 52, menuTop + 28);
      return this.getAttribute('role') === 'menu' ? rect(menuTop, menuTop + 100) : rect(menuTop - 32, menuTop - 4);
    });
    const user = userEvent.setup();
    render(Menu, { target: scroller, props: { label: '더 보기', items: [{ id: 'a', label: 'a', onclick: () => {} }] } });
    const btn = screen.getByRole('button', { name: '더 보기' });
    await user.click(btn);
    expect(screen.getByRole('menu').style).toMatchObject({ position: 'fixed', top: '432px', right: `${window.innerWidth - 200}px` });
    await fireEvent.scroll(screen.getByRole('menu'));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    // 단추가 그대로면(열기 전 스크롤의 늦은 이벤트) 닫지 않는다
    await fireEvent.scroll(scroller);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    menuTop -= 10;
    await fireEvent.scroll(scroller);
    expect(screen.queryByRole('menu')).toBeNull();
    // 창 아래로 나가면 단추 위에 띄운다: 단추 윗변 - 사이 4 - 높이 100
    menuTop = window.innerHeight - 60;
    await user.click(btn);
    expect(screen.getByRole('menu').style.top).toBe(`${window.innerHeight - 60 - 32 - 4 - 100}px`);
    spy.mockRestore();
    scroller.remove();
  });

  // carryover 45: 아주 크게 320에서 패널 왼쪽 변이 창 밖(x<0)으로 나갔다
  it('왼쪽 창 밖으로 나가면 오른쪽 여백을 넘지 않는 만큼 창 안으로 민다, 들어가면 그대로', async () => {
    const box = (left: number, width: number) => ({ top: 0, bottom: 10, height: 10, left, right: left + width, width, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
    const w = window.innerWidth;
    let panel = box(-10, w - 18);
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.getAttribute('role') === 'menu' ? panel : box(w - 40, 24);
    });
    const user = userEvent.setup();
    render(Menu, { label: '더 보기', items: [{ id: 'a', label: 'a', onclick: () => {} }] });
    await user.click(screen.getByRole('button', { name: '더 보기' }));
    // 왼쪽 -10 → 8로 18 민다(오른쪽 끝 w - 28 + 18 = w - 10 ≤ w - 8)
    expect(screen.getByRole('menu').style.right).toBe('-18px');
    await user.keyboard('{Escape}');
    panel = box(20, 100);
    await user.click(screen.getByRole('button', { name: '더 보기' }));
    expect(screen.getByRole('menu').style.right).toBe('');
    spy.mockRestore();
  });
});

describe('Menu 스크롤', () => {
  it('열 때 메뉴 항목 포커스가 둘레를 스크롤하지 않는다(preventScroll)', async () => {
    const user = userEvent.setup();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    render(Menu, { label: '더 보기', items: [{ id: 'copy', label: '주소 복사', onclick: () => {} }] });
    await user.click(screen.getByRole('button', { name: '더 보기' }));
    const item = screen.getByRole('menuitem', { name: '주소 복사' });
    expect(item).toHaveFocus();
    const call = focus.mock.contexts.findIndex((c) => c === item);
    expect(call).toBeGreaterThanOrEqual(0);
    expect(focus.mock.calls[call][0]).toEqual({ preventScroll: true });
    focus.mockRestore();
  });
});

describe('Menu 끌기(리뷰 M9b D2)', () => {
  it('열린 메뉴는 창에 끌기가 들어오면 닫힌다(드롭 덮개보다 높은 층에 남지 않게), 포커스는 옮기지 않는다', async () => {
    const user = userEvent.setup();
    render(Menu, { label: '더 보기', items: [{ id: 'copy', label: '주소 복사', onclick: () => {} }] });
    const trigger = screen.getByRole('button', { name: '더 보기' });
    await user.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    // 다른 앱에서 끌어 온 끌기: 창 안 pointerdown 없이 dragenter만 온다
    document.body.dispatchEvent(new Event('dragenter', { bubbles: true }));
    await tick();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('Menu: 고르는 항목(checked·group, ADR-0805)', () => {
  const items = (pick = vi.fn(), out = vi.fn()) => [
    { id: 'a', label: '첫째 채널', group: '볼 채널', checked: false, onclick: pick },
    { id: 'b', label: '둘째 채널', group: '볼 채널', checked: true, onclick: pick },
    { id: 'out', label: '로그아웃', onclick: out },
  ];
  it('고르는 항목은 라디오이고 열면 고른 항목에 초점이 간다. 묶음 뒤에 선이 있다', async () => {
    const user = userEvent.setup();
    const pick = vi.fn();
    render(Menu, { label: '채널', trigger: 'text', text: '둘째 채널', items: items(pick) });
    await user.click(screen.getByRole('button', { name: '둘째 채널' }));
    await tick();
    const radios = screen.getAllByRole('menuitemradio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(radios[1]).toHaveFocus();
    expect(screen.getByRole('group', { name: '볼 채널' })).toContainElement(radios[0]);
    expect(screen.getAllByRole('separator')).toHaveLength(1);
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: '로그아웃' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(radios[0]).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(pick).toHaveBeenCalledOnce();
  });
});
