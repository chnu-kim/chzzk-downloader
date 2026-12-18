// revealFromHead(decisions.md 개정 17, M10 리뷰 D1): 머리부터 오류·포커스까지가 들어가면 머리를, 안 들어가면 오류를 보인다
import { afterEach, describe, expect, it, vi } from 'vitest';
import { revealFromHead } from './reveal';

/** 화면 좌표 세로 범위만 쓰는 가짜 상자 */
function box(el: Element, top: number, bottom: number) {
  el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
}

/** 스크롤 영역(main, 화면 0~520, scroll-padding 위 48·아래 0) 안에 머리(details) > 오류 + [저장] */
function setup() {
  const main = document.createElement('main');
  main.style.overflowY = 'auto';
  main.style.scrollPaddingTop = '48px';
  Object.defineProperty(main, 'clientHeight', { value: 520 });
  Object.defineProperty(main, 'scrollHeight', { value: 2000 });
  box(main, 0, 520);
  const head = document.createElement('details');
  const err = document.createElement('div');
  const save = document.createElement('button');
  head.append(err, save);
  main.append(head);
  document.body.append(main);
  const calls: string[] = [];
  for (const [name, el] of [['head', head], ['error', err], ['save', save]] as const) el.scrollIntoView = vi.fn((o?: ScrollIntoViewOptions | boolean) => void calls.push(`${name}:${typeof o === 'object' ? o.block : o}`));
  return { main, head, err, save, calls };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('revealFromHead', () => {
  it('머리가 화면 위로 나가 있고 머리~[저장]이 한 화면에 들어가면 머리를 위(scroll-padding 존중)에 맞춘다', () => {
    const { head, err, save, calls } = setup();
    box(head, -32, 400);
    box(err, 250, 300);
    box(save, 312, 344);
    expect(revealFromHead(head, err, save)).toBe('head');
    expect(calls).toEqual(['head:start']);
  });

  it('머리~[저장]이 보이는 높이(520 − 48)보다 길면 오류를 우선하고 포커스도 보인다', () => {
    const { head, err, save, calls } = setup();
    box(head, -400, 500);
    box(err, 300, 380);
    box(save, 392, 440);
    expect(revealFromHead(head, err, save)).toBe('error');
    expect(calls).toEqual(['error:nearest', 'save:nearest']);
  });

  it('이미 머리와 오류·포커스가 다 보이면 움직이지 않는다', () => {
    const { head, err, save, calls } = setup();
    box(head, 60, 400);
    box(err, 250, 300);
    box(save, 312, 344);
    expect(revealFromHead(head, err, save)).toBe('none');
    expect(calls).toEqual([]);
  });

  it('포커스가 펼침 행 밖이면 범위에 넣지 않는다(머리~오류만)', () => {
    const { head, err, calls } = setup();
    const outside = document.createElement('button');
    document.body.append(outside);
    box(outside, 900, 940);
    box(head, -32, 400);
    box(err, 250, 300);
    expect(revealFromHead(head, err, outside)).toBe('head');
    expect(calls).toEqual(['head:start']);
  });
});
