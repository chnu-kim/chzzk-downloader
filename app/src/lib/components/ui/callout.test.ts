// 말풍선: 자리 계산(순수)과 초점·낭독
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { announcer } from '../../stores/announce.svelte';
import Callout from './Callout.svelte';
import { EDGE, GAP, clipBox, placeCallout } from './callout';

const view = { width: 960, height: 700 };
const size = { width: 280, height: 120 };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });

describe('placeCallout', () => {
  it('아래: 대상 가운데에 맞추고 화살표는 위 변에', () => {
    expect(placeCallout(box(400, 100, 100, 40), size, view, 'below')).toEqual({ side: 'below', left: 310, top: 140 + GAP, arrow: 140 });
  });
  it('아래가 모자라면 위, 위가 모자라면 아래로 뒤집는다', () => {
    expect(placeCallout(box(400, 600, 100, 40), size, view, 'below')).toMatchObject({ side: 'above', top: 600 - GAP - 120 });
    expect(placeCallout(box(400, 20, 100, 40), size, view, 'above')).toMatchObject({ side: 'below' });
  });
  it('창 가장자리에서 떨어지고 화살표는 대상을 따라간다', () => {
    const p = placeCallout(box(900, 100, 30, 30), size, view, 'below');
    expect(p.left).toBe(960 - EDGE - 280);
    expect(p.left + p.arrow).toBe(915);
  });
  it('옆: 왼쪽 자리가 모자라면 아래·위로 간다', () => {
    expect(placeCallout(box(600, 300, 100, 40), size, view, 'side')).toEqual({ side: 'side', left: 600 - GAP - 280, top: 260, arrow: 60 });
    expect(placeCallout(box(290, 300, 100, 40), size, view, 'side')).toMatchObject({ side: 'below' });
  });
  it('위아래가 모두 모자라면 옆으로 간다: 왼쪽, 모자라면 오른쪽', () => {
    const low = { width: 720, height: 300 };
    expect(placeCallout(box(400, 60, 300, 200), size, low, 'below')).toEqual({ side: 'side', left: 400 - GAP - 280, top: 100, arrow: 60 });
    expect(placeCallout(box(20, 60, 300, 200), size, low, 'above')).toEqual({ side: 'side', flip: true, left: 320 + GAP, top: 100, arrow: 60 });
    // 옆도 모자라면 창 안에 남는다
    expect(placeCallout(box(100, 60, 500, 200), size, low, 'below')).toMatchObject({ side: 'below', top: 300 - EDGE - 120 });
  });
  it('위아래 모두 모자라도 창 안에 남는다', () => {
    const p = placeCallout(box(400, -300, 100, 40), size, view, 'below');
    expect(p.top).toBe(EDGE);
  });
});

describe('clipBox', () => {
  it('보이는 영역으로 자르고 다 나가면 null', () => {
    expect(clipBox(box(10, 10, 100, 100), box(0, 50, 500, 500))).toEqual(box(10, 50, 100, 60));
    expect(clipBox(box(10, 10, 100, 20), box(0, 50, 500, 500))).toBeNull();
  });
});

describe('Callout', () => {
  afterEach(() => vi.restoreAllMocks());
  function anchor() {
    const el = document.createElement('button');
    document.body.append(el);
    return el;
  }

  it('초점을 옮겨 연다. 모달이 아니고 단추·닫기·Esc가 있다', async () => {
    const user = userEvent.setup();
    const next = vi.fn();
    const onclose = vi.fn();
    render(Callout, { props: {
      anchor: anchor(),
      placement: 'below',
      entry: 'focus',
      title: '여기를 눌러요',
      body: '설명이에요',
      progress: { label: '3단계 가운데 2', total: 3, now: 2 },
      close: { label: '그만 보기' },
      actions: [{ id: 'next', label: '다음', onclick: next }],
      onclose,
    } });
    const dialog = screen.getByRole('dialog', { name: '여기를 눌러요' });
    expect(dialog).toHaveAccessibleDescription('설명이에요');
    expect(dialog).not.toHaveAttribute('aria-modal');
    await tick();
    expect(dialog).toHaveFocus();
    expect(screen.getByRole('img', { name: '3단계 가운데 2' }).children).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(next).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: '그만 보기' }));
    expect(onclose).toHaveBeenCalledOnce();
    await user.keyboard('{Escape}');
    expect(onclose).toHaveBeenCalledTimes(2);
  });

  it('announce는 초점을 두고 한 번 읽는다', async () => {
    const say = vi.spyOn(announcer, 'say');
    const a = anchor();
    a.focus();
    const r = render(Callout, { props: { anchor: a, placement: 'below', entry: 'announce', title: '제목', body: '본문', actions: [], onclose: vi.fn() } });
    await tick();
    expect(a).toHaveFocus();
    expect(say).toHaveBeenCalledExactlyOnceWith('제목. 본문');
    await r.rerender({ body: '바뀐 본문' });
    expect(say).toHaveBeenCalledOnce();
  });

  it('누를 것이 없는 알림은 묶음(group)으로 읽는다', () => {
    render(Callout, { props: { anchor: anchor(), placement: 'below', entry: 'announce', role: 'group', title: '제목', actions: [], onclose: vi.fn() } });
    expect(screen.getByRole('group', { name: '제목' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('고리는 넘긴 요소를 두르고 말풍선과 함께 사라진다', async () => {
    const ring = anchor();
    const r = render(Callout, { props: { anchor: anchor(), ring, placement: 'above', entry: 'announce', title: '제목', actions: [], onclose: vi.fn() } });
    await tick();
    expect(document.querySelector('.guide-ring')).not.toBeNull();
    r.unmount();
    expect(document.querySelector('.guide-ring')).toBeNull();
  });

  it('refresh는 옮겨진 대상을 움직임 없이 따라간다', async () => {
    const a = anchor();
    const { component } = render(Callout, { props: { anchor: a, placement: 'below', entry: 'announce', title: '제목', actions: [], onclose: vi.fn() } });
    await tick();
    const box = screen.getByRole('dialog');
    const before = box.style.top;
    a.getBoundingClientRect = () => ({ left: 100, right: 200, top: 300, bottom: 340, width: 100, height: 40, x: 100, y: 300, toJSON: () => ({}) });
    component.refresh();
    expect(box.style.top).not.toBe(before);
    expect(box).not.toHaveAttribute('data-move');
  });
});
