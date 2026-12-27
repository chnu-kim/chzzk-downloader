// 같은 Surface 묶음의 연달아 놓인 고르는 칸 = 같은 폭(DC-21 21-4, T21.5의 단위 몫). 실제 픽셀은 하네스 탐침·e2e가 본다
import { describe, expect, it } from 'vitest';
import { equalizeSelects, selectRuns } from './selectGroup';

const row = (ctl: string) => `<div class="row"><div class="row-main"><span class="row-label">라벨</span></div><div class="row-control">${ctl}</div></div>`;
const sel = (id: string) => `<span class="select-wrap" id="${id}"><button class="select" role="combobox"></button></span>`;

function mount(html: string): HTMLElement {
  const root = document.createElement('section');
  root.innerHTML = html;
  document.body.append(root);
  return root;
}

describe('selectRuns', () => {
  it('고르는 칸 하나만 둔 행이 이어지면 한 묶음, 다른 행이 끼면 끊긴다', () => {
    const root = mount(
      row(sel('a')) + row(sel('b')) + row('<button>스위치</button>') + row(sel('c')) + row(sel('d')) + row(sel('e')) + `<div class="template">${row(sel('x'))}</div>` + row(sel('f')),
    );
    expect(selectRuns(root).map((r) => r.map((e) => e.id))).toEqual([
      ['a', 'b'],
      ['c', 'd', 'e'],
    ]);
  });

  it('data-select-pass 행은 묶음을 끊지도 들지도 않는다(받기 절 시간대 스위치·시각 행, f7 S-10)', () => {
    const pass = (ctl: string) => row(ctl).replace('<div class="row">', '<div class="row" data-select-pass>');
    const root = mount(
      row(sel('a')) + row(sel('b')) + pass('<button>스위치</button>') + pass(sel('h1') + sel('m1')) + pass(sel('only')) + row(sel('c')) + row('<button>끊음</button>') + row(sel('d')),
    );
    expect(selectRuns(root).map((r) => r.map((e) => e.id))).toEqual([['a', 'b', 'c']]);
  });

  it('혼자 놓인 칸·같은 칸에 단추가 함께 있는 행은 묶지 않는다, 불러오는 중 자리 표시도 고르는 칸으로 친다', () => {
    const root = mount(row(sel('a')) + row(sel('b') + '<button>더</button>') + row('<span class="skeleton skeleton-select" id="s1"></span>') + row('<span class="skeleton skeleton-select" id="s2"></span>'));
    expect(selectRuns(root).map((r) => r.map((e) => e.id))).toEqual([['s1', 's2']]);
  });
});

describe('equalizeSelects', () => {
  it('묶음 안 가장 넓은 폭을 모두의 min-width로 걸고, 묶음에서 빠지면 푼다', () => {
    const root = mount(row(sel('a')) + row(sel('b')) + row(sel('c')));
    const widths: Record<string, number> = { a: 52, b: 103.4, c: 80 };
    for (const el of root.querySelectorAll<HTMLElement>('.select-wrap')) el.getBoundingClientRect = () => ({ width: widths[el.id] }) as DOMRect;
    equalizeSelects(root);
    expect([...root.querySelectorAll<HTMLElement>('.select-wrap')].map((e) => e.style.minWidth)).toEqual(['104px', '104px', '104px']);
    // 가운데 행이 스위치로 바뀌면 a·c는 혼자라 묶음이 없다 → 건 폭을 푼다
    root.children[1].querySelector('.row-control')!.innerHTML = '<button>스위치</button>';
    equalizeSelects(root);
    expect([...root.querySelectorAll<HTMLElement>('.select-wrap')].map((e) => e.style.minWidth)).toEqual(['', '']);
  });
});
