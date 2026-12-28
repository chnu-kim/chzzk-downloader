// 영상 카드 M7(UI 개편 DC-34·DC-17·DC-40·DC-20·DC-41): 순수 판단과 카드 하위 컴포넌트 단위 시험.
// 카드 전체 흐름(바닥 줄 이유·막힌 카드·[취소])은 receive.test.ts, 좌표는 웹 E2E card.spec.ts가 본다.
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NameChange, QualityDto } from '../../bindings';
import { check } from '../../../test/fixtures';
import { t } from '../../copy/ko';
import {
  BLOCK_REASON_ID,
  DEFAULT_CHOICES,
  footerReasonText,
  ownershipBlocks,
  pathFileName,
} from '../../receive';
import { ALIGN_PASSES, alignLoop, alignTarget, cutShift, nextSticky, pointerPress, settleCut, STICKY_RELEASE, STICKY_RESTORE, stickyBars, topPadding } from '../../stickyBars';
import Badge from '../ui/Badge.svelte';
import ConflictNotice from './ConflictNotice.svelte';
import FilenameField from './FilenameField.svelte';
import QualityPicker from './QualityPicker.svelte';

describe('고정 줄 예산 이력(DC-34, T34.2 판정)', () => {
  it('상수는 0.50·0.45다', () => {
    expect(STICKY_RELEASE).toBe(0.5);
    expect(STICKY_RESTORE).toBe(0.45);
  });

  it('고정 중에는 합 > 0.50 × 높이에서만 풀고, 풀린 뒤에는 ≤ 0.45 × 높이에서만 다시 고정한다', () => {
    const sum = 200;
    // 창 높이를 1px씩 줄이다가 늘린다: 전환은 방향마다 한 번
    let sticky = true;
    const changes: Array<[number, boolean]> = [];
    const step = (h: number) => {
      const next = nextSticky(sticky, sum, h);
      if (next !== sticky) changes.push([h, next]);
      sticky = next;
    };
    for (let h = 460; h >= 380; h--) step(h);
    for (let h = 380; h <= 460; h++) step(h);
    // 400 × 0.5 = 200(같으면 그대로), 399에서 풀림 / 444 × 0.45 = 199.8 < 200, 445 × 0.45 = 200.25에서 다시 고정
    expect(changes).toEqual([
      [399, false],
      [445, true],
    ]);
  });

  it('높이를 모르면(0) 그대로다', () => {
    expect(nextSticky(true, 100, 0)).toBe(true);
    expect(nextSticky(false, 100, 0)).toBe(false);
  });
});

// 키보드 포커스 스크롤 뒤 위 고정 줄 아랫변이 줄을 반쯤 가리지 않게 옮기는 양(DF-31, UI 개편 MG1)
describe('걸친 줄 옮기기(cutShift)', () => {
  // 720×520 카드: 주소 줄 아랫변 80, 띠 바닥 520, 문서 끝(scrollTop = max 224)
  it('문서 끝에서는 아래로 못 가므로 10px만 보이던 줄([구간 편집…], 56~90)을 다 보이게 내린다', () => {
    expect(cutShift(80, [{ top: 56, bottom: 90 }], { top: 300, bottom: 336 }, 520, 224, 224)).toBe(-24);
  });
  it('위아래 모두 되면 작은 쪽: 줄 대부분이 이미 보이면 내리고, 조금만 보이면 올려 숨긴다', () => {
    expect(cutShift(80, [{ top: 76, bottom: 104 }], { top: 300, bottom: 336 }, 520, 100, 400)).toBe(-4);
    expect(cutShift(80, [{ top: 50, bottom: 84 }], { top: 300, bottom: 336 }, 520, 100, 400)).toBe(4);
  });
  it('같은 높이의 여러 열(라디오 라벨·크기 글자)은 가장 위·가장 아래로 함께 옮긴다', () => {
    expect(cutShift(80, [{ top: 73, bottom: 90 }, { top: 74, bottom: 90 }], null, 520, 336, 336)).toBe(-7);
  });
  it('포커스 요소가 띠 밖으로 밀리는 쪽은 고르지 않는다', () => {
    // 내리면 포커스 바닥이 띠 바닥(바닥 줄 윗변 460)을 넘고, 올리면 포커스 윗변이 주소 줄 밑으로 들어간다: 그대로
    expect(cutShift(80, [{ top: 60, bottom: 100 }], { top: 90, bottom: 450 }, 460, 100, 400)).toBe(0);
    // 내리면 넘으니 올린다
    expect(cutShift(80, [{ top: 60, bottom: 90 }], { top: 120, bottom: 450 }, 460, 100, 400)).toBe(10);
  });
  it('조작 요소(slack 0.5)는 2px만 걸쳐도 옮긴다: 글자 줄 오차 2px 안이라도 누를 자리가 가린다(axe target-size)', () => {
    // [구간 편집…] 58~82, 주소 줄 아랫변 80, 문서 끝 224/244
    expect(cutShift(80, [{ top: 58, bottom: 82, slack: 0.5 }], { top: 308, bottom: 336 }, 520, 224, 244)).toBe(2);
    expect(cutShift(80, [{ top: 58, bottom: 82 }], { top: 308, bottom: 336 }, 520, 224, 244)).toBe(0);
    expect(cutShift(80, [{ top: 58, bottom: 80.3, slack: 0.5 }], null, 520, 224, 244)).toBe(0);
  });
  it('걸친 것이 없거나(2px 안 닿음 포함) 스크롤 범위를 벗어나면 0', () => {
    expect(cutShift(80, [{ top: 81, bottom: 100 }, { top: 40, bottom: 79 }], null, 520, 100, 400)).toBe(0);
    expect(cutShift(80, [{ top: 78.5, bottom: 100 }], null, 520, 100, 400)).toBe(0);
    expect(cutShift(80, [{ top: 50, bottom: 100 }], null, 520, 10, 10)).toBe(0);
  });
});

// 쉼 자리 맞추기의 대상·고리·포인터 누름(UI 개편 MG1 리뷰 결함 1·2): 문서가 약속한 제외 조건을 하나씩 깬다
describe('쉼 자리 맞추기 대상(alignTarget)·고리(alignLoop)·포인터 누름(pointerPress)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });
  function page(barPosition = 'sticky') {
    document.body.innerHTML = `<main class="main">
      <div class="urlbar" style="position:${barPosition}"><input id="url"></div>
      <section><input id="name"><div role="menu"><button id="mi">항목</button></div><div role="dialog"><button id="dl">닫기</button></div><div popover><button id="po">팝</button></div></section>
      <div class="card-footer"><button id="get">받기</button></div>
    </main><input id="outside">`;
    const q = (s: string) => document.querySelector<HTMLElement>(s)!;
    return { main: q('.main'), bar: q('.urlbar'), footer: q('.card-footer'), q };
  }
  const keyboardFocus = (el: HTMLElement) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
    el.focus();
  };

  it('본문의 키보드 포커스·고정 주소 줄이면 대상이다(대조군)', () => {
    const { main, bar, footer, q } = page();
    keyboardFocus(q('#name'));
    expect(alignTarget(main, bar, footer, q('#name'), false)).toBe(true);
  });
  it('포인터를 누르는 동안 생긴 포커스는 대상 밖이다(텍스트 칸은 마우스로 눌러도 :focus-visible이다, 결함 1)', () => {
    const { main, bar, footer, q } = page();
    keyboardFocus(q('#name'));
    expect(alignTarget(main, bar, footer, q('#name'), true)).toBe(false);
  });
  it('주소 줄 안·바닥 줄 안·메뉴·대화상자·popover 안·.main 밖은 대상 밖이다', () => {
    const { main, bar, footer, q } = page();
    for (const id of ['#url', '#get', '#mi', '#dl', '#po', '#outside']) {
      keyboardFocus(q(id));
      expect(alignTarget(main, bar, footer, q(id), false), id).toBe(false);
    }
  });
  it(':focus-visible이 아닌 포커스는 대상 밖이다(직전 입력이 키보드여도 브라우저가 링을 그리지 않는 포커스)', () => {
    const { main, bar, footer, q } = page();
    const name = q('#name');
    keyboardFocus(name);
    // jsdom은 포커스면 늘 :focus-visible이라 그 판단만 거짓으로 둔다
    Object.defineProperty(name, 'matches', { value: (s: string) => (s === ':focus-visible' ? false : Element.prototype.matches.call(name, s)) });
    expect(alignTarget(main, bar, footer, name, false)).toBe(false);
  });
  it('지금 포커스가 아닌 요소·주소 줄이 없거나 고정이 풀린 경우는 대상 밖이다', () => {
    let p = page();
    keyboardFocus(p.q('#url'));
    expect(alignTarget(p.main, p.bar, p.footer, p.q('#name'), false)).toBe(false);
    keyboardFocus(p.q('#name'));
    expect(alignTarget(p.main, null, p.footer, p.q('#name'), false)).toBe(false);
    p = page('static');
    keyboardFocus(p.q('#name'));
    expect(alignTarget(p.main, p.bar, p.footer, p.q('#name'), false)).toBe(false);
  });

  it('고리는 이동량이 0이면 멈추고, 아니면 옮긴 뒤 다시 재며 ALIGN_PASSES번에서 멈춘다', () => {
    const applied: number[] = [];
    const seq = [-24, 6, 0, 9];
    expect(alignLoop(() => seq.shift() ?? 0, (d) => applied.push(d))).toBe(2);
    expect(applied).toEqual([-24, 6]);
    // 주소 줄이 붙지 않음(scrollTop ≤ 0)은 step이 0을 낸다: 한 번도 옮기지 않는다
    expect(alignLoop(() => 0, (d) => applied.push(d))).toBe(0);
    // 끝없이 걸치는 경우(수렴하지 않음)도 ALIGN_PASSES번에서 멈춘다
    let calls = 0;
    expect(ALIGN_PASSES).toBe(4);
    expect(
      alignLoop(
        () => {
          calls++;
          return 3;
        },
        () => {},
      ),
    ).toBe(ALIGN_PASSES);
    expect(calls).toBe(ALIGN_PASSES);
  });

  it('포인터 누름: 처음은 아님, pointerdown부터 pointerup·pointercancel·키 누름까지, 버린 뒤에는 듣지 않는다', () => {
    const m = pointerPress(document);
    const fire = (type: string) => document.body.dispatchEvent(new Event(type, { bubbles: true }));
    expect(m.pressed()).toBe(false);
    for (const end of ['pointerup', 'pointercancel', 'keydown']) {
      fire('pointerdown');
      expect(m.pressed(), end).toBe(true);
      fire(end);
      expect(m.pressed(), end).toBe(false);
    }
    // 잡는 단계라 본문 처리기가 전파를 막아도 놓치지 않는다
    const stop = (e: Event) => e.stopPropagation();
    document.body.addEventListener('pointerdown', stop);
    fire('pointerdown');
    expect(m.pressed()).toBe(true);
    document.body.removeEventListener('pointerdown', stop);
    m.destroy();
    fire('pointerup');
    expect(m.pressed()).toBe(true);
  });
});

// 위쪽 scroll-padding(DC-34 개정 11 ①): .main 안에 고정된 머리 + 고정 상태 주소 줄 실제 높이, 풀리면 0
describe('위쪽 scroll-padding(topPadding)', () => {
  const box = (tag: string, height: number, position: string) => {
    const el = document.createElement(tag);
    el.style.position = position;
    el.getBoundingClientRect = () => ({ height, width: 0, top: 0, left: 0, right: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    return el;
  };
  afterEach(() => document.body.replaceChildren());

  it('주소 줄이 고정이면 잰 높이(올림), .main 밖 머리는 더하지 않는다', () => {
    const main = document.createElement('main');
    const head = box('div', 48, 'sticky');
    const bar = box('form', 40.4, 'sticky');
    main.append(bar);
    document.body.append(head, main);
    expect(topPadding(main, head, bar)).toBe(41);
  });

  it('.main 안에 고정된 머리는 더한다', () => {
    const main = document.createElement('main');
    const head = box('div', 48, 'sticky');
    const bar = box('form', 40, 'sticky');
    main.append(head, bar);
    document.body.append(main);
    expect(topPadding(main, head, bar)).toBe(88);
  });

  it('주소 줄이 풀렸거나(static) 없으면 0', () => {
    const main = document.createElement('main');
    const bar = box('form', 40, 'static');
    main.append(bar);
    document.body.append(main);
    expect(topPadding(main, null, bar)).toBe(0);
    expect(topPadding(main, null, null)).toBe(0);
  });
});

describe('바닥 줄 이유 글(DC-34·DC-39)', () => {
  it('새 문장 없이 본문 이유를 그대로 쓴다', () => {
    const titles = { ownership: '소유권 제목', checkError: '검사 실패 제목' };
    expect(footerReasonText('ownership', titles)).toBe('소유권 제목');
    expect(footerReasonText('emptyName', titles)).toBe(t('filename.empty.help'));
    expect(footerReasonText('duplicate', titles)).toBe(t('conflict.inQueue'));
    expect(footerReasonText('noFreeName', titles)).toBe(t('conflict.noFreeName.body'));
    expect(footerReasonText(null, titles)).toBe('검사 실패 제목');
    expect(footerReasonText(null, { ownership: null, checkError: null })).toBeNull();
  });

  it('소유권으로 막는 것은 notOwn·unknown뿐이다', () => {
    expect(ownershipBlocks('notOwn')).toBe(true);
    expect(ownershipBlocks('unknown')).toBe(true);
    for (const o of ['own', 'unchecked', 'delegated', 'adminOverride'] as const) expect(ownershipBlocks(o)).toBe(false);
  });
});

describe('충돌 선택 기본값(DC-17, T17.1)', () => {
  it('기본은 늘 아무것도 지우지 않는 쪽: 같은 이름 파일 = 번호 붙이기, 같은 작업의 .part = 이어받기', () => {
    // 조건이 다른 .part도 번호 붙이기(지우지 않는 쪽)가 기본이다(M7 리뷰 D2)
    expect(DEFAULT_CHOICES).toEqual({ existing: 'number', partialFresh: false, partialOtherFresh: false });
  });

  it('조건이 다른 .part 알림: warning, 번호 붙이기·처음부터 다시 받기 라디오, 기본 번호 붙이기(문구표 부록 D)', () => {
    const choices = { ...DEFAULT_CHOICES };
    render(ConflictNotice, {
      props: { check: check({ partial: { bytes: 10, sameJob: false, recording: false }, freeFileName: 'x (2)' }), choices, onshowinlist: () => {} },
    });
    const group = screen.getByRole('radiogroup', { name: t('conflict.partialOther') });
    expect(group.closest('.notice')).toHaveClass('tone-warning');
    expect(within(group).getByRole('radio', { name: t('conflict.number') })).toBeChecked();
    expect(within(group).getByRole('radio', { name: t('action.restartFresh') })).not.toBeChecked();
  });

  it('같은 작업의 .part 알림: 이어받기·처음부터 다시 받기 라디오, 기본 이어받기', () => {
    const choices = { ...DEFAULT_CHOICES };
    render(ConflictNotice, {
      props: { check: check({ partial: { bytes: 10, sameJob: true, recording: false } }), choices, onshowinlist: () => {} },
    });
    const group = screen.getByRole('radiogroup', { name: t('conflict.partial.title') });
    expect(within(group).getByRole('radio', { name: t('action.resume') })).toBeChecked();
    expect(within(group).getByRole('radio', { name: t('action.restartFresh') })).not.toBeChecked();
  });
});

describe('화질 크기 모름(DC-40, T40.1)', () => {
  const q = (id: string, bandwidth: number | null): QualityDto =>
    ({ id, label: id, resolution: 720, bandwidth, frameRate: null, audioOnly: false }) as QualityDto;

  it('모든 행의 크기 칸이 비어 있지 않고 셀 수 없는 행은 "크기 모름"(같은 열, 라벨 안)', () => {
    render(QualityPicker, { props: { qualities: [q('720p', 5_000_000), q('480p', null)], durationSecs: 600, selected: 0 } });
    const rows = [...document.querySelectorAll<HTMLElement>('.choice')];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.querySelector('.choice-trailing')?.textContent?.trim()).toBeTruthy();
    const unknown = rows[1].querySelector('.choice-trailing [data-size-unknown]');
    expect(unknown).toHaveTextContent(t('quality.sizeUnknown'));
    // 라벨 안이라 이름에 한 번 들어가고 설명은 더하지 않는다
    const radio = screen.getByRole('radio', { name: new RegExp(t('quality.sizeUnknown')) });
    expect(radio).not.toHaveAttribute('aria-describedby');
    // 길이를 모르면 모든 행이 "크기 모름"(이웃 화질로 추정하지 않는다)
  });

  it('길이를 모르면 모든 행이 "크기 모름"이다(추정하지 않는다)', () => {
    render(QualityPicker, { props: { qualities: [q('720p', 5_000_000), q('480p', 2_000_000)], durationSecs: null, selected: 0 } });
    expect(document.querySelectorAll('[data-size-unknown]')).toHaveLength(2);
  });

  it('막히면 값은 그대로 두고 라디오가 disabled다(DC-39·DF-X11)', () => {
    render(QualityPicker, { props: { qualities: [q('720p', 1), q('480p', 1)], durationSecs: 10, selected: 1, disabled: true } });
    for (const r of screen.getAllByRole('radio')) expect(r).toBeDisabled();
    expect(screen.getByRole('radio', { name: /480p/ })).toBeChecked();
  });
});

describe('종류 배지(DC-20, T20.1)', () => {
  it('다섯 종류가 같은 모양(클래스 하나·아이콘 없음)이고 성인 배지 접근 이름은 "19"가 아니다', () => {
    const kinds = ['vod', 'clip', 'rewind', 'live', 'adult'] as const;
    const signatures = kinds.map((kind) => {
      const { container, unmount } = render(Badge, { props: { kind } });
      const el = container.querySelector('.badge') as HTMLElement;
      const sig = { cls: el.className, svg: el.querySelector('svg') == null, children: el.children.length };
      if (kind === 'adult') {
        expect(el).toHaveAttribute('role', 'img');
        expect(el).toHaveAccessibleName(t('badge.adult.label'));
        expect(t('badge.adult.label')).not.toBe('19');
        expect(el).toHaveTextContent('19');
      }
      unmount();
      return sig;
    });
    expect(new Set(signatures.map((s) => JSON.stringify(s))).size).toBe(1);
  });
});

describe('이름 칸(DC-41)', () => {
  const PATH = '/Movies/x/[251003] 채널 - 제목_.mp4';

  function renderField(over: { value?: string; savedName?: string | null; changes?: NameChange[] } = {}) {
    return render(FilenameField, {
      props: {
        value: over.value ?? '제목',
        suggested: '제목',
        savedName: over.savedName ?? null,
        changes: over.changes ?? [],
        ext: '.mp4',
      },
    });
  }
  const slot = () => document.querySelector('.fieldrow-actions .reset') as HTMLElement;

  it('T41.1 상태 둘: 값 = 제안이면 단추 자리는 비고(보이지 않음·탭 순서 밖), 다르면 단추가 탭 순서에 있다', async () => {
    const user = userEvent.setup();
    renderField();
    const input = screen.getByRole('textbox', { name: t('filename.label') });
    expect(slot()).toHaveAttribute('data-vacant');
    expect(slot().querySelector('button')).toHaveAttribute('tabindex', '-1');
    await user.type(input, 'x');
    expect(slot()).not.toHaveAttribute('data-vacant');
    const btn = within(slot()).getByRole('button', { name: t('filename.reset') });
    expect(btn).not.toHaveAttribute('tabindex');
    // 탭 순서: 입력칸 → [원래 이름으로]
    input.focus();
    await user.tab();
    expect(btn).toHaveFocus();
    await user.click(btn);
    expect(input).toHaveValue('제목');
    expect(slot()).toHaveAttribute('data-vacant');
  });

  it('T41.2 이름 줄 글자 = 경로의 파일 이름 성분(확장자 포함)', () => {
    expect(pathFileName(PATH, 'macos')).toBe('[251003] 채널 - 제목_.mp4');
    expect(pathFileName('C:\\Users\\a\\Videos\\b.m4a', 'windows')).toBe('b.m4a');
    expect(pathFileName('c.mp4', 'windows')).toBe('c.mp4');
    renderField({ savedName: pathFileName(PATH, 'macos'), changes: ['cleaned'] });
    expect(screen.getByText(t('filename.willSaveAs', { name: '[251003] 채널 - 제목_.mp4' }))).toBeInTheDocument();
  });

  it('T41.2 macOS·Linux는 이름 안의 역슬래시를 구분자로 보지 않는다(코어는 Windows에서만 바꾼다, M7 리뷰 D6)', () => {
    const mac = '/Users/a/Movies/[251003] 채널 - A\\B 방송 (0.10.00~0.20.00).mp4';
    expect(pathFileName(mac, 'macos')).toBe('[251003] 채널 - A\\B 방송 (0.10.00~0.20.00).mp4');
    expect(pathFileName('/home/a/Videos/x\\y.m4a', 'linux')).toBe('x\\y.m4a');
    // Windows 셸이 준 경로는 두 구분자 모두
    expect(pathFileName('C:/Users/a\\Videos/b.mp4', 'windows')).toBe('b.mp4');
  });

  it.each<[string, NameChange[], string[]]>([
    ['정리만', ['cleaned'], ['filename.reason.cleaned']],
    ['절단만', ['truncated'], ['filename.reason.truncated']],
    ['구간만', ['range'], []],
    ['정리 + 절단', ['cleaned', 'truncated'], ['filename.reason.cleaned', 'filename.reason.truncated']],
    ['셋 다', ['cleaned', 'truncated', 'range'], ['filename.reason.cleaned', 'filename.reason.truncated']],
  ])('T41.3 이유 자리 수 = 원인 ∩ {정리, 절단}: %s', (_name, changes, keys) => {
    renderField({ savedName: 'a.mp4', changes });
    const lines = [...document.querySelectorAll('.fieldrow-help')].map((e) => e.textContent);
    // 이름 줄 하나 + 이유 줄
    expect(lines).toEqual([t('filename.willSaveAs', { name: 'a.mp4' }), ...keys.map((k) => t(k as 'filename.reason.cleaned'))]);
  });

  it('T41.3 원인 집합이 비면 줄이 없다', () => {
    renderField({ savedName: null, changes: [] });
    expect(document.querySelectorAll('.fieldrow-help')).toHaveLength(0);
  });

  it('T41.4 입력칸 설명에 최종 이름과 이유가 모두 들고 절단 이유에 숫자가 없다', () => {
    renderField({ savedName: '긴 이름.mp4', changes: ['cleaned', 'truncated'] });
    const input = screen.getByRole('textbox', { name: t('filename.label') });
    expect(input).toHaveAccessibleDescription(
      `${t('filename.willSaveAs', { name: '긴 이름.mp4' })} ${t('filename.reason.cleaned')} ${t('filename.reason.truncated')}`,
    );
    expect(t('filename.reason.truncated')).not.toMatch(/\d/);
  });

  it('빈 이름이면 빈 이름 이유가 자리를 쓴다(이름 줄·이유 없음)', () => {
    renderField({ value: '', savedName: 'a.mp4', changes: ['cleaned'] });
    const lines = [...document.querySelectorAll('.fieldrow-help')].map((e) => e.textContent);
    expect(lines).toEqual([t('filename.empty.help')]);
    expect(document.getElementById(BLOCK_REASON_ID.emptyName)).toBeNull();
  });
});

// UI 개편 MG2: 붙은 주소 줄 위로 `.main` 위끝에 걸친 조작 요소(크게 1366 묻기 재검사 실패 뒤 카드 머리 ✕ 34~66, `.main` 위끝 44,
// 주소 줄 44~88). 눈에는 다 숨었지만 axe target-size가 일부 가려진 대상(32×10)으로 봤다: 다 숨는 쪽(위끝 밖)으로 옮긴다
describe('쉼 자리 맞추기(settleCut): `.main` 위끝에 걸친 조작 요소', () => {
  function rect(top: number, h: number): DOMRect {
    return { top, bottom: top + h, left: 0, right: 600, width: 600, height: h, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  }
  /** scrollTop에 따라 움직이는 가짜 배치: 주소 줄은 붙어(44~88) 있고, ✕는 문서 자리 137(scrollTop 103이면 34~66) */
  function setup(xDocTop: number, keepDocTop: number, barClass = 'urlbar') {
    const main = document.createElement('main');
    const bar = document.createElement('div');
    bar.className = barClass;
    bar.style.position = 'sticky';
    const x = document.createElement('button');
    x.setAttribute('aria-label', '닫기');
    const keep = document.createElement('div');
    main.append(bar, x, keep);
    document.body.append(main);
    main.scrollTop = 103;
    Object.defineProperty(main, 'scrollHeight', { value: 1000 });
    Object.defineProperty(main, 'clientHeight', { value: 724 });
    let st = 103;
    Object.defineProperty(main, 'scrollTop', { get: () => st, set: (v: number) => void (st = v) });
    main.getBoundingClientRect = () => rect(44, 724);
    bar.getBoundingClientRect = () => rect(44, 44);
    x.getBoundingClientRect = () => rect(xDocTop - st, 32);
    keep.getBoundingClientRect = () => rect(keepDocTop - st, 108);
    return { main, keep, x, scrollTop: () => st };
  }
  afterEach(() => document.body.replaceChildren());

  it('채널 홈의 탭 줄(.home-ctl)도 같은 고정 줄로 본다(app.md 구현 중 변경 988)', () => {
    const { main, keep } = setup(137, 200, 'home-ctl');
    expect(settleCut(main, keep)).toBeGreaterThan(0);
  });

  it('✕가 위끝(44)에 걸쳐 있으면(34~66) 다 숨도록 위끝 밖으로 올린다(아래 안내는 띠 안에 남음)', () => {
    const { main, keep, x, scrollTop } = setup(137, 702);
    expect(settleCut(main, keep)).toBeGreaterThan(0);
    const r = x.getBoundingClientRect();
    // 다 숨음: 위끝 밖이거나 주소 줄 밑에 통째로(위끝에 걸치지 않음)
    expect(r.bottom <= 44 + 0.5 || r.top >= 44 - 0.5).toBe(true);
    expect(r.bottom <= 88 + 0.5).toBe(true);
    expect(scrollTop()).not.toBe(103);
  });

  it('✕가 주소 줄 밑에 통째로 있거나(위끝 안) 이미 위끝 밖이면 움직이지 않는다', () => {
    expect(settleCut(setup(150, 702).main, null)).toBe(0);
    document.body.replaceChildren();
    expect(settleCut(setup(40, 702).main, null)).toBe(0);
  });
});

// UI 개편 MG2 덧붙임(app.md 구현 중 변경 301): 포커스가 옮겨 간 동작마다 한 번, 두 프레임 뒤 포커스의 라벨 줄이 띠 위끝에서 잘리지 않게 고친다
describe('stickyBars: 포커스 라벨 줄 맞춤(settleFocusLines)', () => {
  function rect(el: Element, top: number, bottom: number) {
    el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  }

  /** main(화면 44~231, scrollTop 500) 안 라벨 줄 33~50 + 스위치 59~83(라벨이 띠 위끝 44에 걸친 자리). 프레임은 손으로 돌린다 */
  function setupMain() {
    const main = document.createElement('main');
    main.style.overflowY = 'auto';
    Object.defineProperty(main, 'clientHeight', { value: 187 });
    Object.defineProperty(main, 'scrollHeight', { value: 2000 });
    rect(main, 44, 231);
    let top = 500;
    Object.defineProperty(main, 'scrollTop', { get: () => top, set: (v: number) => void (top = v), configurable: true });
    const label = document.createElement('span');
    label.id = 'c48-label';
    label.textContent = '받은 영상에 제목과 표지 넣기';
    const button = document.createElement('button');
    button.setAttribute('aria-labelledby', 'c48-label');
    button.style.scrollMargin = '4px';
    main.append(label, button);
    document.body.append(main);
    rect(button, 59, 83);
    const textNode = label.firstChild!;
    vi.stubGlobal(
      'Range',
      class {
        node: Node | null = null;
        selectNodeContents(n: Node) {
          this.node = n;
        }
        getClientRects() {
          return this.node === textNode ? [{ top: 33, bottom: 50, left: 0, right: 100, width: 100, height: 17 }] : [];
        }
      },
    );
    const orig = document.createRange;
    document.createRange = () => new (globalThis as unknown as { Range: new () => Range }).Range();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const action = stickyBars(main);
    const flush = () => {
      for (let i = 0; i < 10 && frames.length; i++) frames.splice(0).forEach((f) => f(0));
    };
    return {
      button,
      scrollTop: () => top,
      flush,
      restore: () => {
        action.destroy();
        document.createRange = orig;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        main.remove();
      },
    };
  }

  it('키보드·코드 포커스: 두 프레임 뒤 라벨 줄 위끝을 띠 위끝에 맞춘다(덜 밀기 11)', () => {
    const s = setupMain();
    try {
      s.button.focus();
      expect(s.scrollTop()).toBe(500);
      s.flush();
      expect(s.scrollTop()).toBe(489);
    } finally {
      s.restore();
    }
  });

  it('그사이 사용자가 직접 스크롤하면(휠·스크롤 키) 개입하지 않는다', () => {
    const s = setupMain();
    try {
      s.button.focus();
      window.dispatchEvent(new WheelEvent('wheel'));
      s.flush();
      expect(s.scrollTop()).toBe(500);
      s.button.blur();
      s.button.focus();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown' }));
      s.flush();
      expect(s.scrollTop()).toBe(500);
    } finally {
      s.restore();
    }
  });

  it('누름으로 생긴 포커스는 뗀 뒤에 맞춘다', () => {
    const s = setupMain();
    try {
      document.dispatchEvent(new Event('pointerdown'));
      s.button.focus();
      s.flush();
      expect(s.scrollTop()).toBe(500);
      document.dispatchEvent(new Event('pointerup'));
      s.flush();
      expect(s.scrollTop()).toBe(489);
    } finally {
      s.restore();
    }
  });
});
