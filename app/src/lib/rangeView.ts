// 다운로드 창 타임라인의 순수 모델(명세 docs/design/features/range-editor.md §7).
// DOM·Svelte·`t()`를 import하지 않는다. 컴포넌트는 이 함수만 부르고 결과를 쓴다.
// 시간 단위는 초(실수 허용)다. 손잡이 값을 정수 초로 내리는 일은 호출자가 한다.

/** 보이는 범위: `start`부터 `span`초 */
export interface View {
  start: number;
  span: number;
}

/** 확대 하한(초) */
export const MIN_VIEW_SECS = 20;
/** `clampView`가 거의 전체인 span을 전체로 맞추는 허용치(초) */
export const SNAP_SECS = 0.5;
/** 휠 `deltaMode` 줄 단위의 px 환산 */
export const LINE_PX = 16;
/** 키 `+`·`-` 배율 */
export const KEY_ZOOM_FACTOR = 2;

const WHEEL_ZOOM_RATE = 0.002;

function validLength(L: number): boolean {
  return Number.isFinite(L) && L > 0;
}

/** 전체 보기. 길이가 이상하면 `{0, 0}` */
export function fullView(L: number): View {
  return validLength(L) ? { start: 0, span: L } : { start: 0, span: 0 };
}

/** 보이는 범위를 불변식 안으로 자른다(span ∈ [min(minSpan, L), L], start ∈ [0, L − span]) */
export function clampView(v: View, L: number, minSpan: number): View {
  if (!validLength(L)) return { start: 0, span: 0 };
  if (!Number.isFinite(v.start) || !Number.isFinite(v.span)) return fullView(L);
  const lo = Math.min(minSpan, L);
  const span = Math.min(L, Math.max(lo, v.span));
  // 휠 배율이 확대·축소를 정확히 상쇄하지 않아 `L − ε`가 남는 것을 전체로 맞춘다.
  // 하한 `lo`가 스냅 구간에 들어가면 확대가 막히므로 맞춤 폭은 (L − lo)/2 이하로 줄인다
  const snap = Math.min(SNAP_SECS, (L - lo) / 2);
  if (span >= L - snap) return { start: 0, span: L };
  return { start: Math.min(L - span, Math.max(0, v.start)), span };
}

/** 확대돼 있는가 */
export function zoomed(v: View, L: number): boolean {
  return v.span < L;
}

/** 트랙 x(px) → 초. 범위 밖 x는 자르고 내리지 않는다. 폭이 0 이하이면 `start` */
export function secsAtX(x: number, w: number, v: View): number {
  if (!(w > 0)) return v.start;
  return v.start + Math.min(1, Math.max(0, x / w)) * v.span;
}

/** 초 → 트랙 x(px). 보이는 범위 밖은 음수·폭 초과로 나온다(자르지 않는다) */
export function xOfSecs(secs: number, w: number, v: View): number {
  if (!(v.span > 0)) return 0;
  return ((secs - v.start) / v.span) * w;
}

export type Placement = 'before' | 'inside' | 'after';

/** 시각이 보이는 범위 어디에 있나(양 끝은 안) */
export function placement(secs: number, v: View): Placement {
  if (secs < v.start) return 'before';
  if (secs > v.start + v.span) return 'after';
  return 'inside';
}

/**
 * 화면 밖 칩의 가로 자리(UI 개편 DC-46 ②, range-editor.md RE12 고침). 두 손잡이가 같은 쪽 밖이면 시간 순서대로 가로로 나란히:
 * 앞쪽은 시작 칩이 가장자리(`edge`)·끝 칩이 그 오른쪽(`next`), 뒤쪽은 끝 칩이 가장자리·시작 칩이 그 왼쪽.
 * 다른 쪽이거나 하나라도 안이면 `null`(현행: 양 끝에 하나씩·안은 칩이 아니다). 탭 순서는 DOM 순서(시작 → 끝) 그대로다
 */
export function offscreenPair(start: Placement, end: Placement, h: 'start' | 'end'): 'edge' | 'next' | null {
  if (start === 'inside' || start !== end) return null;
  if (start === 'before') return h === 'start' ? 'edge' : 'next';
  return h === 'end' ? 'edge' : 'next';
}

/** `anchor`(초)의 화면 위치를 지키며 `factor`배 확대한다(1보다 작으면 축소) */
export function zoomAt(v: View, factor: number, anchor: number, L: number, minSpan: number): View {
  if (!(factor > 0) || !Number.isFinite(factor) || !(v.span > 0)) return v;
  const lo = Math.min(minSpan, L);
  const span = Math.min(L, Math.max(lo, v.span / factor));
  const start = anchor - ((anchor - v.start) * span) / v.span;
  return clampView({ start, span }, L, minSpan);
}

/** `dSecs`만큼 옮긴다. 실제로 움직였는지 함께 돌려준다(휠 `preventDefault` 판단) */
export function panBy(v: View, dSecs: number, L: number): { view: View; moved: boolean } {
  if (!Number.isFinite(dSecs)) return { view: v, moved: false };
  const start = Math.min(Math.max(0, L - v.span), Math.max(0, v.start + dSecs));
  return { view: { start, span: v.span }, moved: start !== v.start };
}

/** 휠 px → 초 */
export function wheelPanSecs(px: number, trackW: number, span: number): number {
  return trackW > 0 ? (px / trackW) * span : 0;
}

/** `secs`가 가장자리 margin 안이면 그 자리까지 옮긴다. 안이면 그대로 */
export function reveal(v: View, secs: number, L: number, margin = 0.1): View {
  const lo = v.start + margin * v.span;
  const hi = v.start + (1 - margin) * v.span;
  if (secs >= lo && secs <= hi) return v;
  const start = secs < lo ? secs - margin * v.span : secs - (1 - margin) * v.span;
  return clampView({ start, span: v.span }, L, v.span);
}

/** 재생 위치가 보이는 범위를 벗어나면 쪽을 넘긴다. 전체 보기면 그대로 */
export function follow(v: View, pos: number, L: number): View {
  if (!zoomed(v, L)) return v;
  if (pos >= v.start && pos < v.start + v.span) return v;
  return clampView({ start: pos - 0.1 * v.span, span: v.span }, L, v.span);
}

export interface WheelEventLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export type WheelIntent = { kind: 'zoom'; dyPx: number } | { kind: 'pan'; px: number } | null;

/** 휠 이벤트 → 확대 또는 이동(§7.3). 축은 하나만 고른다 */
export function wheelIntent(e: WheelEventLike, ctx: { mac: boolean; trackW: number }): WheelIntent {
  const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? ctx.trackW : 1;
  const dx = e.deltaX * unit;
  const dy = e.deltaY * unit;
  if (dx === 0 && dy === 0) return null;
  if (e.ctrlKey || (ctx.mac && e.metaKey)) return { kind: 'zoom', dyPx: dy };
  const px = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
  return px === 0 ? null : { kind: 'pan', px };
}

/** 휠 dy(px) → 확대 배율. 위로 굴리면(dy < 0) 확대. 한 이벤트당 [0.5, 2] */
export function zoomFactor(dyPx: number): number {
  return Math.min(2, Math.max(0.5, Math.exp(-dyPx * WHEEL_ZOOM_RATE)));
}

/** 범위 막대 엄지의 폭·왼쪽 x(§7.5). 폭에 최소(`hitMin`)를 둔다 */
export function scrollThumb(v: View, L: number, barW: number, hitMin: number): { w: number; x: number } {
  const w = Math.min(barW, Math.max(hitMin, validLength(L) ? (v.span / L) * barW : barW));
  const room = L - v.span;
  return { w, x: room > 0 ? (v.start / room) * (barW - w) : 0 };
}

/** 엄지 왼쪽 x → `start`(오프셋 유지 끌기용). 0..L − span으로 자른다 */
export function startAtThumbX(x: number, v: View, L: number, barW: number, hitMin: number): number {
  const { w } = scrollThumb(v, L, barW, hitMin);
  const room = L - v.span;
  const travel = barW - w;
  if (!(room > 0) || !(travel > 0)) return 0;
  return Math.min(room, Math.max(0, (x / travel) * room));
}

/** 엄지 가장자리 끌기: 반대쪽 끝을 고정하고 span을 바꾼다(§7.5) */
export function dragViewEdge(v: View, edge: 'start' | 'end', secs: number, L: number, minSpan: number): View {
  const lo = Math.min(minSpan, L);
  if (edge === 'start') {
    const end = v.start + v.span;
    const span = Math.min(end, Math.max(lo, end - secs));
    return clampView({ start: end - span, span }, L, minSpan);
  }
  const span = Math.min(L - v.start, Math.max(lo, secs - v.start));
  return clampView({ start: v.start, span }, L, minSpan);
}

/**
 * 길이가 바뀌었을 때 보이는 범위(§5.5·RE-4 시험 12): 없음 → 있음은 전체 보기, 있음 → 없음은 빈 보기,
 * 확대 중이면 새 길이 안으로 자르고, 전체 보기면 새 전체 보기. 같은 길이는 그대로(같은 객체)
 */
export function retargetView(v: View, prevL: number | null, L: number | null, minSpan: number): View {
  if (L == null || !validLength(L)) return fullView(0);
  if (prevL == null || !validLength(prevL)) return fullView(L);
  if (prevL === L) return v;
  return zoomed(v, prevL) ? clampView(v, L, minSpan) : fullView(L);
}

export type ZoomKey = 'in' | 'out' | 'fit';

/** 확대 키(`e.key`): `+`·`=` 확대, `-`·`_` 축소, `0` 전체 보기. 수식 키 판정은 호출부 몫 */
export function zoomKey(key: string): ZoomKey | null {
  if (key === '+' || key === '=') return 'in';
  if (key === '-' || key === '_') return 'out';
  if (key === '0') return 'fit';
  return null;
}

/** 키 확대의 중심: 지금 위치선이 보이면 그 시각, 아니면 보이는 범위 가운데 */
export function zoomAnchor(v: View, pos: number | null): number {
  if (pos != null && Number.isFinite(pos) && pos >= v.start && pos <= v.start + v.span) return pos;
  return v.start + v.span / 2;
}
