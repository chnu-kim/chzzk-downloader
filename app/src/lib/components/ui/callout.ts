// 말풍선(Callout)의 자리 계산. 좌표는 모두 창 기준 px이고 CSSOM으로 넣는다.
import type { Box } from './listbox';
import type { CalloutPlacement } from './vocab';

/** 대상과의 간격 */
export const GAP = 14;
/** 창 가장자리와의 간격 */
export const EDGE = 8;
/** 화살표가 모서리에서 떨어지는 최소 거리 */
const ARROW_INSET = 20;

export interface CalloutPlace {
  side: CalloutPlacement;
  /** 옆이 왼쪽이 아니라 오른쪽이다 */
  flip?: true;
  left: number;
  top: number;
  /** 화살표 가운데가 말풍선 시작 변에서 떨어진 거리(위아래면 가로, 옆이면 세로) */
  arrow: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** 고른 쪽에 놓고 모자라면 뒤집는다. 옆(왼쪽)이 모자라면 아래, 그것도 모자라면 위. 위아래가 모두 모자라면 옆(왼쪽, 오른쪽)이다:
 *  대상 위에 겹치면 눌러야 할 것을 가린다. 어디에도 맞지 않으면 창 안에 남긴다 */
export function placeCallout(anchor: Box, size: { width: number; height: number }, view: { width: number; height: number }, want: CalloutPlacement): CalloutPlace {
  const midX = (anchor.left + anchor.right) / 2;
  const midY = (anchor.top + anchor.bottom) / 2;
  const fitsBelow = anchor.bottom + GAP + size.height + EDGE <= view.height;
  const fitsAbove = anchor.top - GAP - size.height >= EDGE;
  const fitsLeft = anchor.left - GAP - size.width > EDGE;
  const fitsRight = anchor.right + GAP + size.width + EDGE < view.width;
  if (fitsLeft ? want === 'side' || !(fitsBelow || fitsAbove) : fitsRight && !(fitsBelow || fitsAbove)) {
    const top = clamp(midY - size.height / 2, EDGE, Math.max(EDGE, view.height - EDGE - size.height));
    const arrow = clamp(midY - top, ARROW_INSET, size.height - ARROW_INSET);
    return fitsLeft ? { side: 'side', left: anchor.left - GAP - size.width, top, arrow } : { side: 'side', flip: true, left: anchor.right + GAP, top, arrow };
  }
  const side = want === 'above' ? (fitsAbove || !fitsBelow ? 'above' : 'below') : fitsBelow || !fitsAbove ? 'below' : 'above';
  const left = clamp(midX - size.width / 2, EDGE, Math.max(EDGE, view.width - EDGE - size.width));
  const top = clamp(side === 'below' ? anchor.bottom + GAP : anchor.top - GAP - size.height, EDGE, Math.max(EDGE, view.height - EDGE - size.height));
  return { side, left, top, arrow: clamp(midX - left, ARROW_INSET, size.width - ARROW_INSET) };
}

/** `box`에서 `view` 안에 보이는 부분. 하나도 안 보이면 null */
export function clipBox(box: Box, view: Box): Box | null {
  const r = { left: Math.max(box.left, view.left), top: Math.max(box.top, view.top), right: Math.min(box.right, view.right), bottom: Math.min(box.bottom, view.bottom) };
  return r.left < r.right && r.top < r.bottom ? r : null;
}
