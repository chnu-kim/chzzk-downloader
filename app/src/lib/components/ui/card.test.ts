// 영상 카드와 그 조각(썸네일·상태 배지·아바타)
import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { createRawSnippet, tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARD_TIP_MS } from '../../timing';
import Avatar from './Avatar.svelte';
import { avatarHue, avatarLetter } from './avatar';
import StatusBadge from './StatusBadge.svelte';
import Thumb from './Thumb.svelte';
import VideoCard from './VideoCard.svelte';
import { ICONS } from './icons';

const iconPath = (root: Element | null) => root?.querySelector('svg.icon path')?.getAttribute('d');

describe('Thumb', () => {
  it('그림이 없으면 종류 아이콘, 실패하면 저장해 둔 그림, 그것도 실패하면 아이콘', async () => {
    const r = render(Thumb, { src: null, kind: 'video' });
    expect(r.container.querySelector('img')).toBeNull();
    expect(iconPath(r.container)).toBe(ICONS.video.paths[0]);
    await r.rerender({ src: 'https://img.example/1.jpg', fallback: 'https://img.example/2.jpg', kind: 'image' });
    const img = () => r.container.querySelector('img');
    expect(img()).toHaveAttribute('src', 'https://img.example/1.jpg');
    expect(img()).toHaveAttribute('alt', '');
    await fireEvent.error(img()!);
    expect(img()).toHaveAttribute('src', 'https://img.example/2.jpg');
    await fireEvent.error(img()!);
    expect(img()).toBeNull();
    expect(iconPath(r.container)).toBe(ICONS.image.paths[0]);
    await r.rerender({ src: 'https://img.example/3.jpg' });
    expect(img()).toHaveAttribute('src', 'https://img.example/3.jpg');
  });
});

describe('StatusBadge', () => {
  it('글자가 뜻을 전하고 톤은 표식이다', () => {
    const r = render(StatusBadge, { tone: 'done', icon: 'check', label: '다운로드함' });
    expect(screen.getByText('다운로드함')).toBeInTheDocument();
    expect(r.container.querySelector('[data-tone="done"]')).not.toBeNull();
  });

  it('숫자만 보이는 배지는 숨은 앞말로 무엇의 값인지 읽는다', () => {
    const r = render(StatusBadge, { tone: 'active', icon: 'download', label: '57%', lead: '다운로드 중' });
    expect(r.container.querySelector('.badge-status')).toHaveTextContent('다운로드 중 57%');
    expect(screen.getByText('다운로드 중')).toHaveClass('sr-only');
  });
});

describe('Avatar', () => {
  it('사진은 다 받은 뒤에만 보이고, 주소가 바뀌면 다시 글자부터다', async () => {
    const r = render(Avatar, { name: '가나다', seed: 'a', size: 44, src: 'thumb://localhost/p/a?v=1' });
    const el = r.container.firstElementChild as HTMLElement;
    const img = () => el.querySelector('img') as HTMLImageElement;
    expect(el).toHaveTextContent('가');
    await fireEvent.error(img());
    expect(el).toHaveTextContent('가');
    await fireEvent.load(img());
    expect(el).not.toHaveTextContent('가');
    expect(img()).toHaveClass('shown');
    await r.rerender({ src: 'thumb://localhost/p/a?v=2' });
    expect(el).toHaveTextContent('가');
    expect(img()).not.toHaveClass('shown');
    await r.rerender({ src: null });
    expect(img()).toBeNull();
    expect(el).toHaveTextContent('가');
  });

  it('첫 글자와 채널 ID로 정한 색. 읽히지 않는다', () => {
    const r = render(Avatar, { name: ' 가나다', seed: 'channel-a', size: 24 });
    const el = r.container.firstElementChild as HTMLElement;
    expect(el).toHaveTextContent('가');
    expect(el).toHaveAttribute('aria-hidden', 'true');
    expect(el.style.backgroundColor).not.toBe('');
    expect(avatarHue('channel-a')).toBe(avatarHue('channel-a'));
    expect(avatarHue('channel-a')).not.toBe(avatarHue('channel-b'));
    expect(avatarHue('')).toBeGreaterThanOrEqual(0);
    expect(avatarLetter('abc')).toBe('A');
    expect(avatarLetter('  ')).toBe('');
  });
});

describe('VideoCard', () => {
  const base = { title: '견본 영상', meta: '12. 24.', thumb: { src: null, kind: 'image' as const } };
  afterEach(() => vi.useRealTimers());

  it('제목 단추가 카드 전체의 이름과 동작이고 꼬리말로 할 일을 읽는다', async () => {
    const user = userEvent.setup();
    const onclick = vi.fn();
    const r = render(VideoCard, { ...base, id: 'c1', guide: 'card', status: 'none', action: { label: '다운로드', icon: 'download', onclick } });
    const card = r.container.querySelector('article')!;
    expect(card).toHaveAttribute('id', 'c1');
    expect(card).toHaveAttribute('tabindex', '-1');
    expect(card).toHaveAttribute('data-guide', 'card');
    expect(card).toHaveAttribute('data-status', 'none');
    const heading = screen.getByRole('heading', { level: 3 });
    const button = screen.getByRole('button', { name: '견본 영상, 다운로드' });
    expect(heading).toContainElement(button);
    await user.click(button);
    expect(onclick).toHaveBeenCalledOnce();
    expect(button).toHaveAccessibleDescription('12. 24.');
    // 단추 안에 단추가 없다
    expect(r.container.querySelector('button button')).toBeNull();
  });

  it('동작이 없으면 단추도 올림 면도 없다', () => {
    const r = render(VideoCard, base);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('견본 영상');
    expect(r.container.querySelector('[data-action]')).toBeNull();
  });

  it('설명은 배지·한 줄·길이이고, 탭 순서는 제목 → 폴더 → 줄이다', async () => {
    const user = userEvent.setup();
    render(VideoCard, {
      ...base,
      thumb: { ...base.thumb, duration: '3:07:12', spoken: '3시간 7분' },
      badge: { tone: 'done', icon: 'check', label: '다운로드함' },
      action: { label: '다운로드', icon: 'download', onclick: vi.fn() },
      folder: { label: '폴더에서 보기', name: '‘견본 영상’ 폴더에서 보기', onclick: vi.fn() },
      notes: [{ text: '구간 2개', tone: 'neutral', onclick: vi.fn() }],
    });
    const title = screen.getByRole('button', { name: '견본 영상, 다운로드' });
    expect(title).toHaveAccessibleDescription('다운로드함 12. 24. 3시간 7분');
    await user.tab();
    expect(title).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: '‘견본 영상’ 폴더에서 보기' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: '구간 2개' })).toHaveFocus();
  });

  it('폴더 단추와 아래 줄 단추는 카드 동작을 부르지 않는다', async () => {
    const user = userEvent.setup();
    const main = vi.fn();
    const folder = vi.fn();
    const note = vi.fn();
    render(VideoCard, {
      ...base,
      action: { label: '다운로드', icon: 'download', onclick: main },
      folder: { label: '폴더에서 보기', onclick: folder },
      notes: [
        { text: '파일이 없어요', tone: 'warning', icon: 'triangle-alert', hint: '파일 찾기', onclick: note },
        { text: '녹화가 있어요', tone: 'plain' },
      ],
    });
    await user.click(screen.getByRole('button', { name: '폴더에서 보기' }));
    expect(folder).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: '파일이 없어요, 파일 찾기' }));
    expect(note).toHaveBeenCalledOnce();
    expect(main).not.toHaveBeenCalled();
    // 누를 것이 없는 줄은 글이다
    expect(screen.queryByRole('button', { name: /녹화가 있어요/ })).toBeNull();
    expect(screen.getByText('녹화가 있어요')).toBeInTheDocument();
  });

  it('흰 단추는 올리거나 초점이 왔을 때만 보인다', async () => {
    const r = render(VideoCard, { ...base, action: { label: '다운로드', icon: 'download', onclick: vi.fn() } });
    const card = r.container.querySelector('article')!;
    expect(card).not.toHaveAttribute('data-over');
    await fireEvent.pointerEnter(card);
    expect(card).toHaveAttribute('data-over');
    await fireEvent.pointerLeave(card);
    expect(card).not.toHaveAttribute('data-over');
    screen.getByRole('button').focus();
    await tick();
    expect(card).toHaveAttribute('data-over');
  });

  it('말풍선은 머무른 뒤에 뜨고 Esc·스크롤로 사라진다', async () => {
    vi.useFakeTimers();
    const r = render(VideoCard, { ...base, action: { label: '다운로드', icon: 'download', onclick: vi.fn() }, folder: { label: '폴더에서 보기', onclick: vi.fn() } });
    const tip = () => r.container.querySelector('[data-tip]');
    const folder = screen.getByRole('button', { name: '폴더에서 보기' });
    await fireEvent.pointerEnter(folder);
    vi.advanceTimersByTime(CARD_TIP_MS - 1);
    await tick();
    expect(tip()).toBeNull();
    vi.advanceTimersByTime(1);
    await tick();
    expect(tip()).toHaveTextContent('폴더에서 보기');
    expect(tip()).toHaveAttribute('aria-hidden', 'true');
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(tip()).toBeNull();
    await fireEvent.pointerLeave(folder);
    await fireEvent.pointerEnter(folder);
    vi.advanceTimersByTime(CARD_TIP_MS);
    await tick();
    expect(tip()).not.toBeNull();
    await fireEvent.scroll(window);
    expect(tip()).toBeNull();
  });

  it('말풍선이 떠 있으면 Esc는 말풍선만 없앤다. 메뉴 안의 Esc는 메뉴가 받는다', async () => {
    vi.useFakeTimers();
    const r = render(VideoCard, { ...base, action: { label: '다운로드', icon: 'download', onclick: vi.fn() }, folder: { label: '폴더에서 보기', onclick: vi.fn() } });
    const tip = () => r.container.querySelector('[data-tip]');
    const folder = screen.getByRole('button', { name: '폴더에서 보기' });
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    const menu = document.body.appendChild(document.createElement('div'));
    menu.setAttribute('role', 'menu');
    try {
      const show = async () => {
        await fireEvent.pointerLeave(folder);
        await fireEvent.pointerEnter(folder);
        vi.advanceTimersByTime(CARD_TIP_MS);
        await tick();
        expect(tip()).not.toBeNull();
      };
      await show();
      expect(await fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
      expect(tip()).toBeNull();
      expect(behind).not.toHaveBeenCalled();
      await fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(behind).toHaveBeenCalledOnce();
      await show();
      expect(await fireEvent.keyDown(menu, { key: 'Escape' })).toBe(true);
      expect(behind).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener('keydown', behind);
      menu.remove();
    }
  });

  it('제목이 잘렸을 때만 제목 전체를 도움말로 띄운다. 꼬리말은 섞이지 않는다', async () => {
    const r = render(VideoCard, { ...base, id: 'c1', action: { label: '다운로드', icon: 'download', onclick: vi.fn() } });
    const button = screen.getByRole('button');
    const text = r.container.querySelector<HTMLElement>('.clamp-2')!;
    await fireEvent.pointerEnter(button);
    expect(button).not.toHaveAttribute('title');
    Object.defineProperty(text, 'scrollHeight', { configurable: true, value: 60 });
    Object.defineProperty(text, 'clientHeight', { configurable: true, value: 40 });
    await fireEvent.pointerEnter(button);
    expect(button).toHaveAttribute('title', '견본 영상');
    // 이름도 설명도 그대로다
    expect(button).toHaveAccessibleName('견본 영상, 다운로드');
    expect(button).toHaveAccessibleDescription('12. 24.');
  });

  it('제목 글에 id가 있어 덧붙인 단추가 제목을 이름에 넣는다', async () => {
    const children = createRawSnippet(() => ({ render: () => '<button id="fin" aria-labelledby="fin c1-title">녹화 마치기</button>' }));
    const r = render(VideoCard, { ...base, id: 'c1', children });
    expect(screen.getByRole('button', { name: '녹화 마치기 견본 영상' })).toBeInTheDocument();
    await r.rerender({ action: { label: '다운로드', icon: 'download', onclick: vi.fn() } });
    expect(screen.getByRole('button', { name: '녹화 마치기 견본 영상' })).toBeInTheDocument();
  });

  it('진행 값이 바뀌어도 제목 단추는 같은 요소다. 멈춤은 회색', async () => {
    const action = { label: '목록에서 보기', icon: 'download' as const, onclick: vi.fn() };
    const r = render(VideoCard, { ...base, action, progress: { value: 10, state: 'active' } });
    const button = screen.getByRole('button');
    await r.rerender({ progress: { value: 11, state: 'paused' } });
    expect(screen.getByRole('button')).toBe(button);
    expect(r.container.querySelector('[data-state="paused"]')).not.toBeNull();
  });

  it('덧붙인 단추는 늘 보인다', () => {
    const children = createRawSnippet(() => ({ render: () => '<button>녹화 마치기</button>' }));
    render(VideoCard, { ...base, highlighted: true, children });
    expect(screen.getByRole('button', { name: '녹화 마치기' })).toBeVisible();
  });
});
