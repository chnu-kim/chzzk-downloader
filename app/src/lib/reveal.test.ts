// revealFromHead(decisions.md 개정 17, M10 리뷰 D1): 머리부터 오류·포커스까지가 들어가면 머리를, 안 들어가면 오류를 보인다
import { afterEach, describe, expect, it, vi } from 'vitest';
import { focusKeeper, keepFocusAfterGrow, keepRing, outOfViewWithRing, reasonInView, revealFromHead, revealInBand, revealReasonIn, revealReasonOf, settleFocusLines } from './reveal';

/** 화면 좌표 세로 범위만 쓰는 가짜 상자 */
function box(el: Element, top: number, bottom: number) {
  el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
}

/** 스크롤 영역(main, 화면 0~520, scroll-padding 위 48·아래 0) 안에 머리(details) > 오류 + [저장] */
function setup(height = 520) {
  const main = document.createElement('main');
  main.style.overflowY = 'auto';
  main.style.scrollPaddingTop = '48px';
  Object.defineProperty(main, 'clientHeight', { value: height });
  Object.defineProperty(main, 'scrollHeight', { value: 2000 });
  box(main, 0, height);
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

// UI 개편 MG2: 링 자리(scroll-margin)까지 보는 판정과, 위 배너가 자라 밀어낸 포커스 되돌리기
describe('revealInBand', () => {
  /** main(화면 0~700, scroll-padding 위 48·아래 53: 고정 주소 줄·바닥 줄) 안 안내 묶음 */
  function setupBand() {
    const { main } = setup(700);
    main.style.scrollPaddingBottom = '53px';
    let top = 200;
    Object.defineProperty(main, 'scrollTop', { get: () => top, set: (v: number) => void (top = v), configurable: true });
    const notice = document.createElement('div');
    main.append(notice);
    return { notice, scrollTop: () => top };
  }

  it('창 안이지만 고정 바닥 줄에 겹친 요소는 아래끝을 띠 아래끝(바닥 줄 위)에 맞춘다(VM 실기 vm-2)', () => {
    const { notice, scrollTop } = setupBand();
    box(notice, 520, 668);
    expect(revealInBand(notice)).toBe(true);
    expect(scrollTop()).toBe(200 + (668 - 647));
  });

  it('위로 나갔거나 띠보다 크면 위끝을 띠 위끝(주소 줄 밑)에 맞춘다', () => {
    const { notice, scrollTop } = setupBand();
    box(notice, 20, 100);
    expect(revealInBand(notice)).toBe(true);
    expect(scrollTop()).toBe(200 - 28);
    const big = setupBand();
    box(big.notice, 100, 800);
    expect(revealInBand(big.notice)).toBe(true);
    expect(big.scrollTop()).toBe(200 + 52);
  });

  it('이미 띠 안이면 움직이지 않는다', () => {
    const { notice, scrollTop } = setupBand();
    box(notice, 48, 647);
    expect(revealInBand(notice)).toBe(false);
    expect(scrollTop()).toBe(200);
  });
});

describe('outOfViewWithRing', () => {
  it('창 끝에 딱 붙은 요소는 상자가 다 보여도 링 자리(scroll-margin 4px)가 창 밖이면 밖으로 본다', () => {
    const b = document.createElement('button');
    b.style.scrollMargin = '4px';
    document.body.append(b);
    const vh = window.innerHeight;
    box(b, vh - 56, vh);
    expect(outOfViewWithRing(b)).toBe(true);
    box(b, vh - 60, vh - 4);
    expect(outOfViewWithRing(b)).toBe(false);
    box(b, 2, 58);
    expect(outOfViewWithRing(b)).toBe(true);
  });

  it('scroll-margin이 없으면 상자만 본다(옛 판정과 같다)', () => {
    const b = document.createElement('button');
    document.body.append(b);
    const vh = window.innerHeight;
    box(b, vh - 56, vh);
    expect(outOfViewWithRing(b)).toBe(false);
    box(b, vh - 50, vh + 1);
    expect(outOfViewWithRing(b)).toBe(true);
  });
});

describe('keepFocusAfterGrow', () => {
  /** main(화면 0~231) 안에 배너 자리 → 주소 칸(포커스) */
  function setupGrow() {
    const { main, calls } = setup(231);
    main.style.scrollPaddingTop = '0px';
    const banner = document.createElement('div');
    const input = document.createElement('input');
    input.style.scrollMargin = '4px';
    main.prepend(banner, input);
    input.scrollIntoView = vi.fn((o?: ScrollIntoViewOptions | boolean) => void calls.push(`input:${typeof o === 'object' ? o.block : o}`));
    input.focus();
    return { banner, input, calls };
  }

  it('자라기 전에 보이던 포커스가 배너에 밀려 창 밖으로 나가면 가까운 쪽으로 되돌린다', () => {
    const { banner, input, calls } = setupGrow();
    box(input, 263, 319);
    expect(keepFocusAfterGrow(banner, 120)).toBe(true);
    expect(calls).toEqual(['input:nearest']);
  });

  it('자라기 전에도 창 밖이던 포커스(사용자가 치워 둔 자리)는 당기지 않는다', () => {
    const { banner, input, calls } = setupGrow();
    box(input, 263, 319);
    expect(keepFocusAfterGrow(banner, 40)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('밀린 뒤에도 링 자리까지 보이면·줄었으면·포커스가 배너 안이면 움직이지 않는다', () => {
    const { banner, input, calls } = setupGrow();
    box(input, 100, 156);
    expect(keepFocusAfterGrow(banner, 60)).toBe(false);
    box(input, 263, 319);
    expect(keepFocusAfterGrow(banner, -40)).toBe(false);
    const inner = document.createElement('button');
    banner.append(inner);
    inner.focus();
    expect(keepFocusAfterGrow(banner, 120)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('포커스가 배너보다 앞(툴바 등)이면 밀리지 않았다', () => {
    const { banner, calls } = setupGrow();
    const before = document.createElement('button');
    banner.parentElement!.before(before);
    box(before, 263, 319);
    before.focus();
    expect(keepFocusAfterGrow(banner, 120)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('focusKeeper: 배너가 나타나면(0에서 자람) 밀린 포커스를 되돌린다', () => {
    const { banner, input, calls } = setupGrow();
    let fire: (() => void) | null = null;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          fire = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      box(banner, 0, 150);
      box(input, 263, 319);
      const a = focusKeeper(banner);
      fire!();
      expect(calls).toEqual(['input:nearest']);
      // 같은 높이로 다시 불리면(자람 0) 움직이지 않는다
      fire!();
      expect(calls).toEqual(['input:nearest']);
      a.destroy?.();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('revealReasonIn', () => {
  /** main(화면 65~231, scroll-padding 0) 안 배너: 진행 글(이유) → [지금 업데이트](aria-disabled, 포커스, scroll-margin 4) */
  function setupReason() {
    const { main } = setup(166);
    box(main, 65, 231);
    main.style.scrollPaddingTop = '0px';
    let top = 100;
    Object.defineProperty(main, 'scrollTop', { get: () => top, set: (v: number) => void (top = v), configurable: true });
    const banner = document.createElement('div');
    const reason = document.createElement('span');
    reason.id = 'c9-progress';
    reason.getClientRects = () => [{}] as unknown as DOMRectList;
    const btn = document.createElement('button');
    btn.setAttribute('aria-disabled', 'true');
    btn.setAttribute('aria-describedby', 'c9-progress');
    btn.style.scrollMargin = '4px';
    banner.append(reason, btn);
    main.prepend(banner);
    btn.focus();
    return { main, banner, reason, btn, scrollTop: () => top };
  }

  it('막힌 컨트롤의 이유가 띠 위로 나가 있고 함께 들어가면 이유 위끝을 띠 위끝에 맞춘다', () => {
    const { banner, reason, btn, scrollTop } = setupReason();
    box(reason, 3, 83);
    box(btn, 105, 145);
    expect(revealReasonIn(banner)).toBe(true);
    expect(scrollTop()).toBe(100 - 62);
  });

  it('이유가 아래로 나가 있으면 아래끝을(링 자리까지 함께) 띠 아래끝에 맞춘다', () => {
    const { banner, reason, btn, scrollTop } = setupReason();
    box(btn, 100, 140);
    box(reason, 150, 250);
    expect(revealReasonIn(banner)).toBe(true);
    expect(scrollTop()).toBe(100 + 19);
  });

  it('이유가 이미 보이거나·함께 안 들어가거나·막히지 않았거나·포커스가 밖이면 움직이지 않는다', () => {
    const { banner, reason, btn, scrollTop } = setupReason();
    box(reason, 70, 100);
    box(btn, 105, 145);
    expect(revealReasonIn(banner)).toBe(false);
    box(reason, -100, 60);
    expect(revealReasonIn(banner)).toBe(false);
    box(reason, 3, 83);
    btn.removeAttribute('aria-disabled');
    expect(revealReasonIn(banner)).toBe(false);
    btn.setAttribute('aria-disabled', 'true');
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    expect(revealReasonIn(banner)).toBe(false);
    expect(scrollTop()).toBe(100);
  });

  it('사용자가 스크롤로 컨트롤까지 띠 밖으로 치워 두었으면 당기지 않는다(MG2 리뷰 D4)', () => {
    const { banner, reason, btn, scrollTop } = setupReason();
    box(reason, -150, -70);
    box(btn, -60, -20);
    expect(revealReasonIn(banner)).toBe(false);
    box(btn, 240, 280);
    box(reason, 285, 300);
    expect(revealReasonIn(banner)).toBe(false);
    expect(scrollTop()).toBe(100);
  });

  it('focusKeeper: 새 이유가 생겼을 때 한 번만 맞추고, 같은 이유로 배너 크기만 바뀌면(진행 글 길이) 치워 둔 스크롤을 되당기지 않는다(MG2 리뷰 D4)', () => {
    const { banner, reason, btn, scrollTop } = setupReason();
    let fire: (() => void) | null = null;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          fire = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      let h = 120;
      banner.getBoundingClientRect = () => ({ top: 0, bottom: h, left: 0, right: 100, width: 100, height: h, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
      const a = focusKeeper(banner);
      // [지금 업데이트]를 누른 직후: 이유(진행 글)가 띠 위로 나가 있다 → 맞춘다
      box(reason, 3, 83);
      box(btn, 105, 145);
      fire!();
      expect(scrollTop()).toBe(100 - 62);
      // 사용자가 스크롤로 이유를 다시 띠 위로 치웠고(단추는 보임) 진행 글이 길어져 배너가 자람 → 그대로 둔다
      box(reason, 3, 83);
      h = 140;
      fire!();
      expect(scrollTop()).toBe(100 - 62);
      // 이유 id가 바뀌면(새 이유) 다시 한 번 맞춘다
      reason.id = 'c9-installing';
      btn.setAttribute('aria-describedby', 'c9-installing');
      h = 150;
      fire!();
      expect(scrollTop()).toBe(100 - 62 - 62);
      a.destroy?.();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// UI 개편 MG2: Tab 포커스가 상자만 보이고 멈춘 자리(띠 위끝 + 2px)에서 링 자리(scroll-margin)까지 보인다
describe('keepRing', () => {
  /** main(화면 0~520, scroll-padding 위 48) 안 [저장]에 키보드 포커스, scroll-margin 4 */
  function setupRing() {
    const { save, calls } = setup();
    save.style.scrollMargin = '4px';
    save.focus();
    return { save, calls };
  }

  it('키보드 포커스 요소의 링 자리가 띠(scroll-padding 뺌) 위·아래 밖이면 가까운 쪽으로 보인다', () => {
    const { save, calls } = setupRing();
    box(save, 50, 82);
    expect(keepRing(save)).toBe(true);
    box(save, 480, 518);
    expect(keepRing(save)).toBe(true);
    expect(calls).toEqual(['save:nearest', 'save:nearest']);
  });

  it('링 자리까지 띠 안이거나·요소 + 링 자리가 띠보다 크거나·포커스 표시가 없으면 움직이지 않는다', () => {
    const { save, calls } = setupRing();
    box(save, 52, 84);
    expect(keepRing(save)).toBe(false);
    box(save, 40, 520);
    expect(keepRing(save)).toBe(false);
    box(save, 50, 82);
    save.blur();
    expect(keepRing(save)).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe('keepRing: 붙은 줄 안', () => {
  it('sticky 줄 안의 요소는 scroll-padding 자리에 있어도 영역 끝 안이면 움직이지 않고, 영역 끝에 걸리면 맞춘다', () => {
    const { main, calls } = setup();
    main.style.scrollPaddingBottom = '80px';
    const footer = document.createElement('div');
    footer.style.position = 'sticky';
    const btn = document.createElement('button');
    btn.style.scrollMargin = '4px';
    btn.scrollIntoView = vi.fn((o?: ScrollIntoViewOptions | boolean) => void calls.push(`btn:${typeof o === 'object' ? o.block : o}`));
    footer.append(btn);
    main.append(footer);
    btn.focus();
    box(btn, 470, 510);
    expect(keepRing(btn)).toBe(false);
    box(btn, 480, 518);
    expect(keepRing(btn)).toBe(true);
    expect(calls).toEqual(['btn:nearest']);
  });
});

// UI 개편 MG2 덧붙임: 목록 제목 줄 Select(못 고르는 선택지)의 이유 두 줄이 낮은 창(320×231)에서 칸 아래 창 밖에 있었다(sticky/reason-hidden)
describe('revealReasonOf · reasonInView', () => {
  /** main(화면 44~231, scroll-padding 0) 안 주소 칸(포커스, 70~98) … 제목 줄 Select(180~208) → 이유 글(216~248). 링 자리 4 */
  function setupSelect() {
    const { main } = setup(187);
    box(main, 44, 231);
    main.style.scrollPaddingTop = '0px';
    let top = 0;
    Object.defineProperty(main, 'scrollTop', { get: () => top, set: (v: number) => void (top = v), configurable: true });
    const input = document.createElement('input');
    input.style.scrollMargin = '4px';
    const section = document.createElement('section');
    const field = document.createElement('span');
    const select = document.createElement('select');
    select.setAttribute('aria-describedby', 'c2-after-reason');
    select.style.scrollMargin = '4px';
    const reason = document.createElement('p');
    reason.id = 'c2-after-reason';
    reason.getClientRects = () => [{}] as unknown as DOMRectList;
    field.append(select);
    section.append(field, reason);
    main.prepend(input, section);
    box(input, 70, 98);
    box(select, 180, 208);
    box(reason, 216, 248);
    input.focus();
    return { main, input, field, select, reason, scrollTop: () => top };
  }

  it('이유가 아래로 나가 있고 지킬 포커스(주소 칸 링 자리)까지 함께 들어가면 이유 아래끝을 띠 아래끝에 맞춘다', () => {
    const { input, select, scrollTop } = setupSelect();
    expect(revealReasonOf(select, input)).toBe(true);
    expect(scrollTop()).toBe(17);
  });

  it('지킬 포커스까지 함께 안 들어가면(개정 17) 움직이지 않고, 포커스가 없으면 이유·칸만 본다', () => {
    const { input, select, scrollTop } = setupSelect();
    box(input, 40, 68);
    expect(revealReasonOf(select, input)).toBe(false);
    expect(scrollTop()).toBe(0);
    expect(revealReasonOf(select)).toBe(true);
    expect(scrollTop()).toBe(17);
  });

  it('이유가 이미 보이거나·칸이 띠 밖(치워 둔 자리)이거나·이유 글이 없으면 움직이지 않는다', () => {
    const { select, reason, scrollTop } = setupSelect();
    box(reason, 200, 230);
    expect(revealReasonOf(select)).toBe(false);
    box(reason, 240, 270);
    box(select, 232, 260);
    expect(revealReasonOf(select)).toBe(false);
    box(select, 180, 208);
    reason.remove();
    expect(revealReasonOf(select)).toBe(false);
    expect(scrollTop()).toBe(0);
  });

  it('reasonInView: 쉬는 자리에서 둘레 크기가 바뀌면 맞추고, 사용자 입력 뒤에는 그만둔다. 칸 포커스 때는 늘 맞춘다', () => {
    const { input, field, select, reason, scrollTop } = setupSelect();
    const fires: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          fires.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      const a = reasonInView(field);
      fires[0]!();
      expect(scrollTop()).toBe(17);
      // 스크롤이 반영된 자리: 다시 불려도 그대로
      box(input, 53, 81);
      box(select, 163, 191);
      box(reason, 199, 231);
      fires[0]!();
      expect(scrollTop()).toBe(17);
      // 위 내용이 자라 다시 밀림 → 쉬는 자리이므로 또 맞춘다
      box(input, 70, 98);
      box(select, 180, 208);
      box(reason, 216, 248);
      fires[0]!();
      expect(scrollTop()).toBe(34);
      // 사용자가 키를 누른 뒤에는 밀려도 끌어가지 않는다
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      fires[0]!();
      expect(scrollTop()).toBe(34);
      // 칸에 포커스가 오면 이유까지 보인다
      select.focus();
      expect(scrollTop()).toBe(51);
      a.destroy?.();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('띠 위끝 글줄 잘림(MG2 덧붙임)', () => {
    /** 주소 칸 위 라벨(화면 줄 상자 top~bottom)과 Range 줄 상자 흉내. jsdom에는 Range.getClientRects가 없다 */
    function withLabel(top: number, bottom: number, opts: { sticky?: boolean } = {}) {
      const s = setupSelect();
      const label = document.createElement('label');
      label.textContent = '치지직 영상 주소';
      if (opts.sticky) label.style.position = 'sticky';
      s.main.prepend(label);
      const lines = new Map<Node, { top: number; bottom: number }>([[label.firstChild!, { top, bottom }]]);
      vi.stubGlobal(
        'Range',
        class {
          node: Node | null = null;
          selectNodeContents(n: Node) {
            this.node = n;
          }
          getClientRects() {
            const l = this.node && lines.get(this.node);
            return l ? [{ top: l.top, bottom: l.bottom, left: 0, right: 100, width: 100, height: l.bottom - l.top }] : [];
          }
        },
      );
      const orig = document.createRange;
      document.createRange = () => new (globalThis as unknown as { Range: new () => Range }).Range();
      return { ...s, label, restore: () => void (document.createRange = orig) };
    }

    it('맞춘 자리에서 라벨이 띠 위끝(44)에 걸치면, 포커스 링 자리와 이유가 남는 한 라벨을 다 띠 밖으로 더 민다(17 → 22)', () => {
      // 라벨 50~66: 17 올리면 33~49로 44에 걸친다 → 아래끝 66 − 44 = 22. 주소 칸 링 위끝 66 − 22 = 44 = 띠 위끝(남는다)
      const { input, select, scrollTop, restore } = withLabel(50, 66);
      try {
        expect(revealReasonOf(select, input)).toBe(true);
        expect(scrollTop()).toBe(22);
      } finally {
        restore();
        vi.unstubAllGlobals();
      }
    });

    it('더 밀면 지킬 포커스의 링 자리가 띠 밖이 되면 라벨 위끝을 띠 위끝에 맞춘다(덜 민다, 이유는 띠 밖으로 남는다: 개정 17 예외)', () => {
      // 라벨 52~70: 17이면 35~53으로 걸친다. 다 밖은 26인데 주소 칸 링 위끝 66 − 26 = 40 < 44 → 위끝 맞춤 52 − 44 = 8
      const { input, select, scrollTop, restore } = withLabel(52, 70);
      try {
        expect(revealReasonOf(select, input)).toBe(true);
        expect(scrollTop()).toBe(8);
      } finally {
        restore();
        vi.unstubAllGlobals();
      }
    });

    it('걸치는 글줄이 없거나 sticky 줄 안의 글이면 처음 맞춘 자리(17) 그대로다', () => {
      const a = withLabel(20, 36);
      try {
        expect(revealReasonOf(a.select, a.input)).toBe(true);
        expect(a.scrollTop()).toBe(17);
      } finally {
        a.restore();
        vi.unstubAllGlobals();
      }
      document.body.replaceChildren();
      const b = withLabel(50, 66, { sticky: true });
      try {
        expect(revealReasonOf(b.select, b.input)).toBe(true);
        expect(b.scrollTop()).toBe(17);
      } finally {
        b.restore();
        vi.unstubAllGlobals();
      }
    });
  });

  it('reasonInView: 사용자가 스크롤로 자리를 옮겼으면 쉬는 자리 맞춤을 그만둔다', () => {
    const { main, field, scrollTop } = setupSelect();
    const fires: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          fires.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      const a = reasonInView(field);
      fires[0]!();
      expect(scrollTop()).toBe(17);
      main.scrollTop = 5;
      fires[0]!();
      expect(scrollTop()).toBe(5);
      a.destroy?.();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// UI 개편 MG2 덧붙임(app.md 구현 중 변경 301): 포커스 스크롤 뒤 띠 위끝(툴바 아랫변)이 포커스의 라벨·도움말 글줄을 가로지르면
// 먼저 그 줄을 온전히 보이고(덜 밀기, 포커스 링·보이는 오류가 함께 남을 때만), 안 되면 줄을 다 띠 밖으로 민다(더 밀기)
describe('settleFocusLines', () => {
  /** main(화면 44~231, scroll-padding 0, scrollTop 500) 안 설정 행: 라벨(줄 상자 top~bottom) + 스위치(포커스, 링 자리 4) */
  function setupRow(line: { top: number; bottom: number }, sw: { top: number; bottom: number }) {
    const { main } = setup(187);
    box(main, 44, 231);
    main.style.scrollPaddingTop = '0px';
    let top = 500;
    Object.defineProperty(main, 'scrollTop', { get: () => top, set: (v: number) => void (top = v), configurable: true });
    const label = document.createElement('span');
    label.id = 'c48-label';
    label.textContent = '받은 영상에 제목과 표지 넣기';
    const button = document.createElement('button');
    button.setAttribute('role', 'switch');
    button.setAttribute('aria-labelledby', 'c48-label');
    button.style.scrollMargin = '4px';
    main.append(label, button);
    box(button, sw.top, sw.bottom);
    const lines = new Map<Node, { top: number; bottom: number }>([[label.firstChild!, line]]);
    vi.stubGlobal(
      'Range',
      class {
        node: Node | null = null;
        selectNodeContents(n: Node) {
          this.node = n;
        }
        getClientRects() {
          const l = this.node && lines.get(this.node);
          return l ? [{ top: l.top, bottom: l.bottom, left: 0, right: 100, width: 100, height: l.bottom - l.top }] : [];
        }
      },
    );
    const orig = document.createRange;
    document.createRange = () => new (globalThis as unknown as { Range: new () => Range }).Range();
    button.focus();
    return {
      main,
      label,
      button,
      scrollTop: () => top,
      /** 띠 안 오류(role=alert) 하나를 더한다 */
      alert(t: number, b: number) {
        const a = document.createElement('div');
        a.setAttribute('role', 'alert');
        a.getClientRects = () => [{}] as unknown as DOMRectList;
        box(a, t, b);
        main.append(a);
        return a;
      },
      restore: () => {
        document.createRange = orig;
        vi.unstubAllGlobals();
      },
    };
  }

  it('라벨 줄(33~50)이 띠 위끝(44)에 걸치면 줄 위끝을 띠 위끝에 맞춘다(덜 밀기 11)', () => {
    const s = setupRow({ top: 33, bottom: 50 }, { top: 59, bottom: 83 });
    try {
      expect(settleFocusLines(s.button)).toBe(true);
      expect(s.scrollTop()).toBe(489);
    } finally {
      s.restore();
    }
  });

  it('덜 밀면 띠 안에 보이던 오류가 띠 아래로 나가면 줄을 다 띠 밖으로 민다(더 밀기 6)', () => {
    const s = setupRow({ top: 33, bottom: 50 }, { top: 59, bottom: 83 });
    try {
      s.alert(200, 228);
      expect(settleFocusLines(s.button)).toBe(true);
      expect(s.scrollTop()).toBe(506);
    } finally {
      s.restore();
    }
  });

  it('더 밀면 포커스 링 자리가 띠 위로 나가고 덜 밀면 오류가 나가면 움직이지 않는다(포커스가 이긴다)', () => {
    const s = setupRow({ top: 33, bottom: 50 }, { top: 49, bottom: 73 });
    try {
      s.alert(220, 230);
      expect(settleFocusLines(s.button)).toBe(false);
      expect(s.scrollTop()).toBe(500);
    } finally {
      s.restore();
    }
  });

  it('스크롤 맨 위라 덜 밀 수 없으면 더 민다', () => {
    const s = setupRow({ top: 33, bottom: 50 }, { top: 59, bottom: 83 });
    try {
      s.main.scrollTop = 4;
      expect(settleFocusLines(s.button)).toBe(true);
      expect(s.scrollTop()).toBe(10);
    } finally {
      s.restore();
    }
  });

  it('걸침이 2px 안(이웃 줄 상자 겹침)이거나 잘린 줄이 없으면 움직이지 않는다', () => {
    const a = setupRow({ top: 28, bottom: 45 }, { top: 59, bottom: 83 });
    try {
      expect(settleFocusLines(a.button)).toBe(false);
      expect(a.scrollTop()).toBe(500);
    } finally {
      a.restore();
    }
    document.body.replaceChildren();
    const b = setupRow({ top: 60, bottom: 77 }, { top: 90, bottom: 114 });
    try {
      expect(settleFocusLines(b.button)).toBe(false);
    } finally {
      b.restore();
    }
  });

  it('포커스가 아니거나·링 자리가 띠 밖(사용자가 치워 둔 자리)이거나·붙은 줄 안이면 손대지 않는다', () => {
    const s = setupRow({ top: 33, bottom: 50 }, { top: 59, bottom: 83 });
    try {
      s.button.blur();
      expect(settleFocusLines(s.button)).toBe(false);
      s.button.focus();
      box(s.button, 30, 54);
      expect(settleFocusLines(s.button)).toBe(false);
      box(s.button, 59, 83);
      const bar = document.createElement('div');
      bar.style.position = 'sticky';
      s.main.append(bar);
      bar.append(s.button);
      s.button.focus();
      expect(settleFocusLines(s.button)).toBe(false);
      expect(s.scrollTop()).toBe(500);
    } finally {
      s.restore();
    }
  });
});
