// Link(DC-15, T15.4 단위 몫): role=link·tabindex=0, Enter로 실행(Space·조합 중 Enter는 아님), 웹뷰 안에서 이동하지 않음,
// 웹 링크만 바깥 아이콘(이름에는 들지 않음)
import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Link from './Link.svelte';

describe('Link', () => {
  it('role=link·tabindex=0, 클릭 1회 = 열기 1회, 주소(location.href)는 그대로', async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    const before = location.href;
    render(Link, { variant: 'web', onclick: open, label: '처리방침' });
    const link = screen.getByRole('link', { name: '처리방침' });
    expect(link).toHaveAttribute('tabindex', '0');
    expect(link).not.toHaveAttribute('href');
    expect(link).toHaveClass('text-link');
    await user.click(link);
    expect(open).toHaveBeenCalledOnce();
    expect(location.href).toBe(before);
  });

  it('Enter는 실행하고 Space·IME 조합 중 Enter·자동 반복은 실행하지 않는다', async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    render(Link, { variant: 'folder', onclick: open, label: '로그 폴더' });
    const link = screen.getByRole('link', { name: '로그 폴더' });
    link.focus();
    await user.keyboard(' ');
    expect(open).not.toHaveBeenCalled();
    fireEvent.keyDown(link, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(link, { key: 'Enter', keyCode: 229 });
    fireEvent.keyDown(link, { key: 'Enter', repeat: true });
    expect(open).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(open).toHaveBeenCalledOnce();
  });

  it('웹 링크만 바깥 아이콘이 있고 아이콘은 이름에 들지 않는다. 밑줄은 글자에만', () => {
    render(Link, { variant: 'web', onclick: () => {}, label: '웹' });
    render(Link, { variant: 'folder', onclick: () => {}, label: '폴더' });
    const web = screen.getByRole('link', { name: '웹' });
    const folder = screen.getByRole('link', { name: '폴더' });
    expect(web.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(folder.querySelector('svg')).toBeNull();
    expect(web.querySelector('.text-link-label')).toHaveTextContent('웹');
    // 아이콘은 라벨 글자 흐름 안 마지막 낱말 바로 뒤(공백 없음)에 있다: 감겨도 마지막 줄 글자에 붙는다
    const icon = web.querySelector('.text-link-label > .text-link-tail > svg');
    expect(icon).not.toBeNull();
    // 라벨 글자와 아이콘 사이에 공백이 없다(공백이 있으면 밑줄이 아이콘 앞까지 늘어나고 줄바꿈 자리가 생긴다)
    expect(web.querySelector('.text-link-label')?.textContent).toBe('웹');
    expect(folder.querySelector('.text-link-tail')).toBeNull();
  });

  // M2 리뷰 D4: 한글 뒤 아이콘 앞은 줄바꿈 자리라 아이콘만 다음 줄로 떨어졌다. 마지막 낱말과 아이콘을 줄바꿈 없는 묶음으로 감싼다
  // (배치 자체는 e2e-web login.spec의 아주 크게 320 시험이 본다)
  it('웹 링크는 마지막 낱말과 아이콘을 한 묶음(.text-link-tail)으로 감싸고 앞 낱말은 묶음 밖에 둔다. 이름은 라벨 그대로', () => {
    render(Link, { variant: 'web', onclick: () => {}, label: '개인정보 처리방침' });
    render(Link, { variant: 'web', onclick: () => {}, label: '한낱말' });
    const two = screen.getByRole('link', { name: '개인정보 처리방침' });
    expect(two.querySelector('.text-link-label')?.textContent).toBe('개인정보 처리방침');
    const tail = two.querySelector('.text-link-tail') as HTMLElement;
    expect(tail.textContent).toBe('처리방침');
    expect(tail.lastElementChild?.tagName.toLowerCase()).toBe('svg');
    const one = screen.getByRole('link', { name: '한낱말' });
    expect(one.querySelector('.text-link-tail')?.textContent).toBe('한낱말');
  });
});
