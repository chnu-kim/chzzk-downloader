import { describe, expect, it } from 'vitest';
import { findByText, placeList, stepIndex, typedText } from './listbox';

const items = (...labels: string[]) => labels.map((l) => (l.startsWith('!') ? { label: l.slice(1), disabled: true } : { label: l }));
const at = (list: ReturnType<typeof items>, from: number, q: string) => list[findByText(list, from, q)]?.label;

describe('placeList', () => {
  const view = { width: 720, height: 520 };
  const box = (left: number, top: number, w = 100, h = 28) => ({ left, top, right: left + w, bottom: top + h });

  it('아래에 두고 시작 변을 맞춘다', () => {
    expect(placeList(box(40, 100), { width: 120, height: 200 }, view)).toMatchObject({ left: 40, top: 132 });
  });
  it('오른쪽에 붙은 칸은 끝 변을 맞춘다', () => {
    expect(placeList(box(600, 100), { width: 160, height: 200 }, view)).toMatchObject({ left: 540, top: 132 });
  });
  it('아래가 모자라고 위가 넓으면 위로 뒤집어 칸에 붙인다', () => {
    expect(placeList(box(40, 460), { width: 120, height: 200 }, view)).toMatchObject({ top: 256 });
  });
  it('양쪽 다 모자라면 넓은 쪽에 남은 높이만큼만 둔다', () => {
    const p = placeList(box(40, 140), { width: 120, height: 236 }, { width: 320, height: 256 });
    expect(p).toMatchObject({ top: 8, maxHeight: 128 });
    const q = placeList(box(40, 60), { width: 120, height: 236 }, { width: 320, height: 256 });
    expect(q).toMatchObject({ top: 92, maxHeight: 156 });
  });
  it('창 옆으로 나가지 않는다', () => {
    expect(placeList(box(280, 20, 30), { width: 300, height: 50 }, { width: 320, height: 256 }).left).toBe(10);
    expect(placeList(box(0, 20, 30), { width: 100, height: 50 }, { width: 320, height: 256 }).left).toBe(8);
  });
});

describe('stepIndex', () => {
  const l = items('!a', 'b', '!c', 'd', '!e');
  it('꺼진 항목을 건너뛰고 끝에서 돌지 않는다', () => {
    expect(stepIndex(l, 1, 1)).toBe(3);
    expect(stepIndex(l, 3, 1)).toBe(3);
    expect(stepIndex(l, 3, -1)).toBe(1);
    expect(stepIndex(l, 1, -1)).toBe(1);
  });
  it('끝·쪽 이동이 꺼진 끝 항목에 걸리면 가장 가까운 켜진 항목', () => {
    expect(stepIndex(l, 1, 8)).toBe(3);
    expect(stepIndex(l, 3, -8)).toBe(1);
  });
  it('켜진 항목이 하나도 없으면 제자리', () => {
    expect(stepIndex(items('!a', '!b'), 0, 1)).toBe(0);
  });
});

describe('findByText', () => {
  const hours = items('오전 12', '오전 1', '오전 2', '오전 11', '오후 1', '오후 11');
  const after = items('아무것도 안 하기', '컴퓨터 잠재우기', '컴퓨터 끄기');

  it('한 글자는 다음 항목부터 돌며 찾는다', () => {
    expect(at(after, 0, '컴')).toBe('컴퓨터 잠재우기');
    expect(at(after, 1, '컴')).toBe('컴퓨터 끄기');
    expect(at(after, 2, '컴')).toBe('컴퓨터 잠재우기');
  });
  it('낱자(첫소리)·치는 중인 글자·한글 자판의 영문 글쇠도 같은 항목을 찾는다', () => {
    for (const q of ['ㅋ', '커', '컴ㅍ', 'z', 'zja']) expect(at(after, 0, q), q).toBe('컴퓨터 잠재우기');
    expect(at(items('가', '과자'), 0, 'rhk')).toBe('과자');
    expect(at(items('가', '까치'), 0, 'R')).toBe('까치');
  });
  it('글 머리에 없으면 낱말 머리: 시각은 숫자로 찾는다', () => {
    expect(at(hours, 0, '1')).toBe('오전 1');
    expect(at(hours, 1, '1')).toBe('오전 11');
    expect(at(hours, 1, '11')).toBe('오전 11');
    expect(at(hours, 0, '2')).toBe('오전 2');
  });
  it('이어 친 글은 지금 항목부터 본다, 같은 글자 거듭은 한 글자로 넘긴다', () => {
    expect(at(items('5', '50', '100'), 1, '50')).toBe('50');
    expect(at(items('2시', '20시', '21시'), 1, '222')).toBe('21시');
  });
  it('꺼진 항목은 찾지 않고, 없으면 -1', () => {
    expect(at(items('가', '!나비', '나무'), 0, '나')).toBe('나무');
    expect(findByText(after, 0, 'ㅌ')).toBe(-1);
    expect(findByText(after, 0, '9')).toBe(-1);
  });
});

describe('typedText', () => {
  const key = (init: KeyboardEventInit & { keyCode?: number }) => new KeyboardEvent('keydown', init);
  it('글자 한 개만, 단축키·Space·이름 있는 키는 아니다', () => {
    expect(typedText(key({ key: '9' }))).toBe('9');
    expect(typedText(key({ key: 'ㅇ' }))).toBe('ㅇ');
    for (const init of [{ key: ' ' }, { key: 'Enter' }, { key: 'l', ctrlKey: true }, { key: 'l', metaKey: true }, { key: 'l', altKey: true }])
      expect(typedText(key(init)), JSON.stringify(init)).toBeNull();
  });
  it('조합 중이면 누른 글쇠 자리의 낱자·숫자, 다른 키는 아니다', () => {
    expect(typedText(key({ key: 'Process', code: 'KeyD', isComposing: true }))).toBe('ㅇ');
    expect(typedText(key({ key: 'Process', code: 'KeyD', keyCode: 229 }))).toBe('ㅇ');
    expect(typedText(key({ key: 'Process', code: 'KeyR', shiftKey: true, isComposing: true }))).toBe('ㄲ');
    expect(typedText(key({ key: 'Process', code: 'Digit3', isComposing: true }))).toBe('3');
    expect(typedText(key({ key: 'Enter', code: 'Enter', isComposing: true }))).toBeNull();
  });
});
