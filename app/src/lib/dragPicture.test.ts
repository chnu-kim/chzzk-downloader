// 줄을 끄는 동안 커서를 따라다니는 그림(app.md 구현 중 변경 1010). jsdom에는 캔버스가 없어 부른 것을 적는 가짜로 본다
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dragPicture } from './dragPicture';
import { formatCount } from './format/duration';

/** 글자 하나의 폭 */
const CHAR = 10;
const calls: [string, ...unknown[]][] = [];
const of = (name: string) => calls.filter(([n]) => n === name).map(([, ...args]) => args);
const texts = () => of('fillText').map(([text]) => text);

function fakeContext() {
  const own: Record<string, unknown> = {
    measureText: (s: string) => ({ width: [...s].length * CHAR }),
    getImageData: (_x: number, _y: number, width: number, height: number) => {
      calls.push(['getImageData', width, height]);
      return { data: new Uint8ClampedArray(10_000).fill(7), width, height };
    },
  };
  return new Proxy(own, {
    get: (o, key: string) => o[key] ?? ((...args: unknown[]) => void calls.push([key, ...args])),
    set: (o, key: string, value) => {
      o[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function row(inner: string) {
  document.body.innerHTML = `<div class="surface"><div id="row"><div data-thumb>${inner}</div><p class="title">제목</p></div></div>`;
  const el = document.getElementById('row')!;
  const size = (e: Element, w: number, h: number) =>
    Object.defineProperties(e, { clientWidth: { value: w }, clientHeight: { value: h } });
  size(el.querySelector('[data-thumb]')!, 88, 50);
  const icon = el.querySelector('svg');
  if (icon) size(icon, 24, 24);
  return el;
}
const IMG = '<img src="https://img.example.invalid/a.jpg" alt="">';
const ICON = '<svg><path d="M1 1"></path><path d="M2 2"></path></svg>';
let decode: () => Promise<void>;

beforeEach(() => {
  calls.length = 0;
  decode = async () => {};
  vi.stubGlobal('Path2D', class {
    constructor(readonly d: string) {}
  });
  vi.stubGlobal('devicePixelRatio', 2);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => fakeContext()) as never);
  HTMLImageElement.prototype.decode = () => decode();
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(160);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(90);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
  document.body.innerHTML = '';
});

describe('dragPicture', () => {
  it('장면을 자리에 꽉 채우고 제목을 적어 픽셀로 넘긴다', async () => {
    const got = await dragPicture(row(IMG), '금요일 밤');
    const [[, x, y, w, h]] = of('drawImage') as number[][];
    // 자리는 88×50이고 8만큼 안에 있다. 넘치는 쪽은 가운데를 보인다
    expect([w, h].map(Math.round)).toEqual([89, 50]);
    expect(x + w / 2).toBeCloseTo(8 + 44);
    expect(y + h / 2).toBeCloseTo(8 + 25);
    expect(texts()).toEqual(['금요일 밤']);
    expect(of('scale')[0]).toEqual([2, 2]);
    const [[width, height]] = of('getImageData');
    expect(got).toMatchObject({ width, height });
    expect(atob(got!.rgba)).toBe('\x07'.repeat(10_000));
  });

  it('긴 제목은 뒤를 줄인다', async () => {
    await dragPicture(row(IMG), '가'.repeat(40));
    expect(texts()).toEqual([`${'가'.repeat(17)}…`]);
  });

  it('여러 개를 끌 때만 개수를 적는다', async () => {
    await dragPicture(row(IMG), '제목', 1200);
    expect(texts()).toEqual(['제목', formatCount(1200)]);
  });

  it('장면이 없으면 줄의 아이콘을 그린다', async () => {
    await dragPicture(row(ICON), '제목');
    expect(of('drawImage')).toEqual([]);
    expect(of('stroke').flat().map((p) => (p as { d: string }).d)).toEqual(['M1 1', 'M2 2']);
  });

  it.each([
    ['읽지 못하면', () => Promise.reject(new Error('x'))],
    ['늦으면', () => new Promise<void>(() => {})],
  ])('장면을 %s 기다리지 않고 자리만 그린다', async (_, wait) => {
    vi.useFakeTimers();
    decode = wait;
    const got = dragPicture(row(IMG), '제목');
    await vi.advanceTimersByTimeAsync(120);
    expect(await got).not.toBeNull();
    expect(of('drawImage')).toEqual([]);
    expect(texts()).toEqual(['제목']);
  });

  it('그릴 수 없으면 null이다: Windows가 기본 그림을 보인다', async () => {
    const el = row(IMG);
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValueOnce(null);
    expect(await dragPicture(el, '제목')).toBeNull();
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementationOnce(() => {
      throw new Error('x');
    });
    expect(await dragPicture(el, '제목')).toBeNull();
    el.querySelector('.title')!.remove();
    expect(await dragPicture(el, '제목')).toBeNull();
  });
});
