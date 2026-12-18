import { describe, expect, it } from 'vitest';
import {
  MIN_VIEW_SECS,
  SNAP_SECS,
  TICK_LABEL_PX,
  clampView,
  dragViewEdge,
  follow,
  fullView,
  controlsMinW,
  monitorSize,
  CONTROLS_SIDES_W,
  NARROW_VIDEO_RATIO,
  panelBudget,
  reserveErrorRow,
  VIDEO_MIN_H,
  panBy,
  placement,
  retargetView,
  reveal,
  scrollThumb,
  secsAtX,
  startAtThumbX,
  ticks,
  visibleTicks,
  wheelIntent,
  wheelPanSecs,
  xOfSecs,
  zoomAnchor,
  zoomAt,
  zoomFactor,
  zoomKey,
  zoomed,
  type View,
  type WheelEventLike,
} from './rangeView';

const L = 5400;
const v = (start: number, span: number): View => ({ start, span });

describe('fullView / clampView (§7.1)', () => {
  it('유한하지 않거나 0 이하의 L은 {0, 0}', () => {
    for (const bad of [0, -5, Infinity, NaN]) {
      expect(fullView(bad)).toEqual({ start: 0, span: 0 });
      expect(clampView(v(10, 100), bad, MIN_VIEW_SECS)).toEqual({ start: 0, span: 0 });
    }
    expect(fullView(L)).toEqual({ start: 0, span: L });
  });
  it('start를 [0, L - span]로 자른다', () => {
    expect(clampView(v(-10, 100), L, 20)).toEqual({ start: 0, span: 100 });
    expect(clampView(v(5390, 100), L, 20)).toEqual({ start: 5300, span: 100 });
  });
  it('span을 [minSpan, L]로 자른다', () => {
    expect(clampView(v(0, 5), L, 20).span).toBe(20);
    expect(clampView(v(0, 9999), L, 20)).toEqual({ start: 0, span: L });
  });
  it('L < minSpan이면 span 하한은 min(minSpan, L)', () => {
    expect(clampView(v(0, 3), 10, 20)).toEqual({ start: 0, span: 10 });
  });
  it('NaN은 전체 보기', () => {
    expect(clampView(v(NaN, 100), L, 20)).toEqual(fullView(L));
    expect(clampView(v(0, NaN), L, 20)).toEqual(fullView(L));
  });
  it('span이 L - SNAP_SECS 이상이면 전체로 맞춘다', () => {
    expect(clampView(v(0.2, L - 0.3), L, 20)).toEqual({ start: 0, span: L });
    expect(clampView(v(0.2, L - SNAP_SECS - 1), L, 20).span).toBe(L - SNAP_SECS - 1);
  });
  it('zoomed: span < L', () => {
    expect(zoomed(v(0, 100), L)).toBe(true);
    expect(zoomed(fullView(L), L)).toBe(false);
  });
});

describe('secsAtX / xOfSecs / placement', () => {
  it('secsAtX: 양 끝·가운데, 범위 밖은 자른다, w=0이면 start', () => {
    const full = fullView(L);
    expect(secsAtX(0, 800, full)).toBe(0);
    expect(secsAtX(800, 800, full)).toBe(L);
    expect(secsAtX(400, 800, full)).toBe(2700);
    expect(secsAtX(-50, 800, full)).toBe(0);
    expect(secsAtX(900, 800, full)).toBe(L);
    expect(secsAtX(5, 0, v(600, 60))).toBe(600);
    expect(secsAtX(400, 800, v(600, 60))).toBe(630);
  });
  it('secsAtX는 내리지 않는다', () => {
    expect(secsAtX(1, 3, v(0, 10))).toBeCloseTo(3.3333, 3);
  });
  it('xOfSecs: 밖은 음수·폭 초과 그대로, span=0이면 0', () => {
    const view = v(600, 60);
    expect(xOfSecs(570, 600, view)).toBe(-300);
    expect(xOfSecs(690, 600, view)).toBe(900);
    expect(xOfSecs(5, 800, v(0, 0))).toBe(0);
  });
  it('왕복: secsAtX(xOfSecs(s)) = s (범위 안)', () => {
    const view = v(600, 60);
    for (const s of [600, 610.5, 630, 660]) expect(secsAtX(xOfSecs(s, 616, view), 616, view)).toBeCloseTo(s, 9);
  });
  it('placement: 양 끝은 안', () => {
    const view = v(600, 60);
    expect(placement(599.9, view)).toBe('before');
    expect(placement(600, view)).toBe('inside');
    expect(placement(660, view)).toBe('inside');
    expect(placement(660.1, view)).toBe('after');
  });
});

describe('zoomAt / panBy (§7.2)', () => {
  it('앵커의 화면 위치가 바뀌지 않는다', () => {
    const view = v(1000, 2000);
    const next = zoomAt(view, 2, 1500, L, 20);
    expect(next.span).toBe(1000);
    expect(xOfSecs(1500, 800, next)).toBeCloseTo(xOfSecs(1500, 800, view), 9);
  });
  it('상한(전체)과 하한(20초)', () => {
    expect(zoomAt(v(100, 3000), 0.1, 500, L, 20)).toEqual(fullView(L));
    expect(zoomAt(v(100, 40), 100, 120, L, 20).span).toBe(20);
  });
  it('0·L 근처 앵커는 자른다', () => {
    const a = zoomAt(v(0, 2000), 4, 0, L, 20);
    expect(a.start).toBe(0);
    const b = zoomAt(v(3400, 2000), 4, L, L, 20);
    expect(b.start + b.span).toBeLessThanOrEqual(L);
    expect(b.start).toBeGreaterThanOrEqual(0);
  });
  it('factor 1은 그대로', () => {
    const view = v(600, 1200);
    const next = zoomAt(view, 1, 900, L, 20);
    expect(next.span).toBe(1200);
    expect(next.start).toBeCloseTo(600, 9);
  });
  it('factor가 이상하면 그대로', () => {
    const view = v(600, 1200);
    for (const f of [0, -1, NaN]) expect(zoomAt(view, f, 900, L, 20)).toEqual(view);
  });
  it('휠 배율 ×k 뒤 ×1/k는 정확히 전체로 돌아온다', () => {
    const k = Math.exp(0.002 * 100);
    let view = fullView(L);
    for (let i = 0; i < 7; i++) view = zoomAt(view, k, 1234, L, 20);
    expect(zoomed(view, L)).toBe(true);
    for (let i = 0; i < 7; i++) view = zoomAt(view, 1 / k, 1234, L, 20);
    expect(zoomed(view, L)).toBe(false);
    expect(view).toEqual(fullView(L));
  });
  it('panBy: moved 참/거짓', () => {
    expect(panBy(v(100, 600), 50, L)).toEqual({ view: v(150, 600), moved: true });
    expect(panBy(v(100, 600), -500, L)).toEqual({ view: v(0, 600), moved: true });
    expect(panBy(v(4800, 600), 50, L)).toEqual({ view: v(4800, 600), moved: false });
    expect(panBy(v(0, 600), -5, L).moved).toBe(false);
    expect(panBy(fullView(L), 100, L).moved).toBe(false);
  });
  it('panBy: NaN·Infinity는 움직이지 않는다', () => {
    for (const d of [NaN, Infinity, -Infinity]) {
      expect(panBy(v(100, 600), d, L)).toEqual({ view: v(100, 600), moved: false });
    }
  });
  it('작은 L: 확대 하한이 L - 0.5 이상이어도 L - lo의 절반 안에서만 맞춘다', () => {
    const tiny = zoomAt(fullView(20.5), 100, 10, 20.5, 20);
    expect(tiny.span).toBe(20);
    expect(zoomed(tiny, 20.5)).toBe(true);
  });
  it('wheelPanSecs = px / trackW × span', () => {
    expect(wheelPanSecs(100, 616, 600)).toBeCloseTo(97.4, 1);
    expect(wheelPanSecs(100, 0, 600)).toBe(0);
  });
});

describe('reveal / follow', () => {
  const view = v(1000, 1000);
  it('reveal: 안은 그대로', () => {
    expect(reveal(view, 1500, L)).toEqual(view);
    expect(reveal(view, 1100, L)).toEqual(view);
    expect(reveal(view, 1900, L)).toEqual(view);
  });
  it('reveal: 밖은 margin 자리로 옮긴다', () => {
    expect(reveal(view, 500, L).start).toBeCloseTo(400, 9);
    expect(reveal(view, 2500, L).start).toBeCloseTo(1600, 9);
  });
  it('reveal: margin 경계 바로 밖', () => {
    expect(reveal(view, 1099, L).start).toBeCloseTo(999, 9);
    expect(reveal(view, 1901, L).start).toBeCloseTo(1001, 9);
  });
  it('reveal: 0·L 근처는 start를 [0, L - span]으로 자른다', () => {
    expect(reveal(view, 1, L)).toEqual(v(0, 1000));
    const end = reveal(view, L, L);
    expect(end.span).toBe(1000);
    expect(end.start).toBeCloseTo(L - 1000, 9);
  });
  it('follow: 안은 그대로, 끝을 넘으면 pos - 0.1 span', () => {
    expect(follow(view, 1500, L)).toEqual(view);
    expect(follow(view, 2000, L).start).toBeCloseTo(1900, 9);
    expect(follow(view, 2500, L).start).toBeCloseTo(2400, 9);
  });
  it('follow: 앞(반복 restart)도 같은 규칙', () => {
    expect(follow(view, 200, L).start).toBeCloseTo(100, 9);
  });
  it('follow: 전체 보기는 그대로', () => {
    expect(follow(fullView(L), 3000, L)).toEqual(fullView(L));
  });
  it('follow: 끝 근처는 자른다', () => {
    const next = follow(v(4000, 1000), 5390, L);
    expect(next.start + next.span).toBeLessThanOrEqual(L);
    expect(next.span).toBe(1000);
  });
});

describe('ticks (§7.6)', () => {
  it('5400초·전체·860px: 80px 이상인 가장 작은 간격(10분), 첫 눈금 0', () => {
    const t = ticks(fullView(5400), 860);
    expect(t[0]).toBe(0);
    expect(t[1]).toBe(600);
    expect(t.at(-1)).toBe(5400);
  });
  it('20초 창은 5초 이하 간격', () => {
    const t = ticks(v(600, 20), 856);
    expect(t[1]! - t[0]!).toBeLessThanOrEqual(5);
  });
  it('좁은 폭이면 간격이 넓어진다', () => {
    const wide = ticks(fullView(5400), 860);
    const narrow = ticks(fullView(5400), 320);
    expect(narrow[1]! - narrow[0]!).toBeGreaterThan(wide[1]! - wide[0]!);
    expect(narrow[1]! - narrow[0]!).toBe(1800);
  });
  it('첫 눈금은 ceil', () => {
    const t = ticks(v(601, 100), 800);
    expect(t[0]).toBe(610);
  });
  it('43200초·300px은 4시간 간격', () => {
    expect(ticks(fullView(43200), 300)).toEqual([0, 14400, 28800, 43200]);
  });
  it('3시간(10800초) 눈금', () => {
    const t = ticks(fullView(10800), 860);
    expect(t[0]).toBe(0);
    expect(t[1]).toBe(1800);
  });
  it('span 0·w 0이면 눈금 없음', () => {
    expect(ticks(v(0, 0), 800)).toEqual([]);
    expect(ticks(fullView(L), 0)).toEqual([]);
  });
});

describe('wheelIntent / zoomFactor (§7.3)', () => {
  const ev = (o: Partial<WheelEventLike>): WheelEventLike => ({
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...o,
  });
  const ctx = { mac: false, trackW: 600 };
  it('deltaMode 0·1·2 정규화', () => {
    expect(wheelIntent(ev({ deltaY: 10 }), ctx)).toEqual({ kind: 'pan', px: 10 });
    expect(wheelIntent(ev({ deltaY: 3, deltaMode: 1 }), ctx)).toEqual({ kind: 'pan', px: 48 });
    expect(wheelIntent(ev({ deltaY: 1, deltaMode: 2 }), ctx)).toEqual({ kind: 'pan', px: 600 });
  });
  it('ctrlKey는 zoom, mac metaKey는 zoom, 비mac metaKey는 pan', () => {
    expect(wheelIntent(ev({ deltaY: -100, ctrlKey: true }), ctx)).toEqual({ kind: 'zoom', dyPx: -100 });
    expect(wheelIntent(ev({ deltaY: -100, metaKey: true }), { ...ctx, mac: true })).toEqual({ kind: 'zoom', dyPx: -100 });
    expect(wheelIntent(ev({ deltaY: 100, metaKey: true }), ctx)).toEqual({ kind: 'pan', px: 100 });
  });
  it('|dx| >= |dy|면 dx, 아니면 dy (대각선은 합치지 않는다)', () => {
    expect(wheelIntent(ev({ deltaX: 30, deltaY: 40 }), ctx)).toEqual({ kind: 'pan', px: 40 });
    expect(wheelIntent(ev({ deltaX: 40, deltaY: 40 }), ctx)).toEqual({ kind: 'pan', px: 40 });
    expect(wheelIntent(ev({ deltaX: -50, deltaY: 40 }), ctx)).toEqual({ kind: 'pan', px: -50 });
  });
  it('Shift+deltaY는 pan', () => {
    expect(wheelIntent(ev({ deltaY: 80, shiftKey: true }), ctx)).toEqual({ kind: 'pan', px: 80 });
  });
  it('{0, 0}은 null', () => {
    expect(wheelIntent(ev({}), ctx)).toBeNull();
    expect(wheelIntent(ev({ ctrlKey: true }), ctx)).toBeNull();
  });
  it('zoomFactor: 0 → 1, [0.5, 2]로 자름, 부호', () => {
    expect(zoomFactor(0)).toBe(1);
    expect(zoomFactor(-100)).toBeCloseTo(Math.exp(0.2), 9);
    expect(zoomFactor(100)).toBeLessThan(1);
    expect(zoomFactor(-1e6)).toBe(2);
    expect(zoomFactor(1e6)).toBe(0.5);
  });
});

describe('controlsMinW (DC-45 (5): 5 × --control-h + 찍기 둘 잰 폭 + 덤 간격 2×8 + 184)', () => {
  it.each([
    [28, undefined, 5 * 28 + 2 * 28 + 16 + 184],
    [40, undefined, 5 * 40 + 2 * 40 + 16 + 184],
    [0, undefined, 5 * 28 + 2 * 28 + 16 + 184],
    [Number.NaN, undefined, 5 * 28 + 2 * 28 + 16 + 184],
    [-5, undefined, 5 * 28 + 2 * 28 + 16 + 184],
    [28, 180, 5 * 28 + 180 + 16 + 184],
    [40, 230, 5 * 40 + 230 + 16 + 184],
    [28, 0, 5 * 28 + 2 * 28 + 16 + 184],
  ])('control-h %s · 찍기 폭 %s → %s', (h, marks, want) => {
    expect(controlsMinW(h, marks)).toBe(want);
  });
  it('찍기 폭이 클수록(글자 배율) 최소 폭도 커진다', () => {
    expect(controlsMinW(28, 260)).toBeGreaterThan(controlsMinW(28, 180));
  });
  it('영상 상자 최소 높이는 측정값(64 ≤ 값, 짝수, R49-3)', () => {
    expect(VIDEO_MIN_H).toBeGreaterThanOrEqual(64);
    expect(VIDEO_MIN_H % 2).toBe(0);
  });
  it('좁은 레이아웃 상한 비율은 0.3 ≤ r ≤ 0.4(R49-4)', () => {
    expect(NARROW_VIDEO_RATIO).toBeGreaterThanOrEqual(0.3);
    expect(NARROW_VIDEO_RATIO).toBeLessThanOrEqual(0.4);
  });
});

describe('monitorSize (§6.2, UI 개편 M15 DC-49)', () => {
  // 몸통 bodyH에서 패널 최대 높이·조작 줄·여백을 뺀 자리가 영상 높이다
  const base = { videoMinH: 90, controlsMinW: 380, padY: 24, narrow: false, viewportH: 700, controlsH: 44 };
  it('960 폭, 영상 자리 395 → 702×395(조작 줄 = 영상 폭)', () => {
    const r = monitorSize({ ...base, stageW: 960, bodyH: 663, panelMaxH: 200 });
    expect(r).toMatchObject({ videoW: 702, videoH: 395, rowW: 702 });
  });
  it('조작 줄이 영상보다 넓으면 조작 줄 폭은 controlsMinW', () => {
    const r = monitorSize({ ...base, stageW: 720, bodyH: 459, panelMaxH: 200 });
    expect(r).toMatchObject({ videoW: 340, videoH: 191, rowW: 380 });
  });
  it('coarse: controlsMinW 464', () => {
    const r = monitorSize({ ...base, controlsMinW: 464, controlsH: 56, stageW: 720, bodyH: 459, panelMaxH: 200 });
    expect(r).toMatchObject({ videoW: 318, videoH: 179, rowW: 464 });
  });
  it('T49.2: 입력은 panelMaxH·viewportH뿐이고 지금 패널 높이는 없다 — 같은 입력이면 출력이 같다(상태 불변)', () => {
    const a = monitorSize({ ...base, stageW: 960, bodyH: 663, panelMaxH: 230 });
    const b = monitorSize({ ...base, stageW: 960, bodyH: 663, panelMaxH: 230 });
    expect(a).toEqual(b);
    expect(Object.keys(base)).not.toContain('panelH');
  });
  it('T49.2: 패널 상태(확대·오류)만 바뀌어도 패널 최대 높이가 같으면 영상 상자가 같다', () => {
    // 같은 창에서 확대 전(범위 막대 없음)과 확대 뒤(있음): panelBudget이 둘 다 범위 막대 줄을 넣은 최대 높이를 낸다
    const idle = panelBudget({ panelH: 200, scrollbarShown: false, scrollbarH: 24, errorShown: false, errorShownDeltaH: 0, lengthLineMissingH: 0, errorDeltaH: 20 });
    const zoomedB = panelBudget({ panelH: 224, scrollbarShown: true, scrollbarH: 24, errorShown: false, errorShownDeltaH: 0, lengthLineMissingH: 0, errorDeltaH: 20 });
    const withErr = panelBudget({ panelH: 244, scrollbarShown: true, scrollbarH: 24, errorShown: true, errorShownDeltaH: 20, lengthLineMissingH: 0, errorDeltaH: 20 });
    expect(idle).toEqual(zoomedB);
    expect(idle).toEqual(withErr);
    const s = (h: number) => monitorSize({ ...base, stageW: 960, bodyH: 663, panelMaxH: h });
    expect(s(idle.baseH)).toEqual(s(zoomedB.baseH));
    expect(s(idle.withErrorH)).toEqual(s(withErr.withErrorH));
  });
  it('기본 레이아웃 영상 자리가 모자라면 VIDEO_MIN_H(하한)', () => {
    const r = monitorSize({ ...base, stageW: 960, bodyH: 300, panelMaxH: 250 });
    expect(r.videoH).toBe(90);
    expect(r.videoW).toBe(160);
  });
  it('좁은 레이아웃(R49-4): min(폭 16:9, max(VIDEO_MIN_H, 뷰포트 × r)) — 몸통·패널 높이를 쓰지 않는다', () => {
    const a = monitorSize({ ...base, narrow: true, stageW: 320, bodyH: 100, panelMaxH: 0, viewportH: 1000 });
    const b = monitorSize({ ...base, narrow: true, stageW: 320, bodyH: 900, panelMaxH: 500, viewportH: 1000 });
    expect(a).toEqual(b);
    // 폭 320 → 16:9 높이 180이 상한 400(1000 × 0.4)보다 작다
    expect(a).toMatchObject({ videoW: 320, videoH: 180, rowW: 320 });
  });
  it('좁은 레이아웃 조작 줄 폭 = max(영상 폭, 묶음 한 줄 폭), 모니터 폭 상한(M15 리뷰: 시각 칸이 영상과 떨어짐)', () => {
    // 영상(546)이 묶음(800 − 144 = 656)보다 좁으면 묶음 폭
    const a = monitorSize({ ...base, controlsMinW: 800, narrow: true, stageW: 1334, bodyH: 0, panelMaxH: 0, viewportH: 768 });
    expect(a.rowW).toBe(800 - CONTROLS_SIDES_W);
    expect(a.rowW).toBeLessThan(1334);
    // 묶음이 영상보다 좁으면 영상 폭
    const b = monitorSize({ ...base, controlsMinW: 300, narrow: true, stageW: 1334, bodyH: 0, panelMaxH: 0, viewportH: 768 });
    expect(b.rowW).toBe(b.videoW);
    // 모니터보다 넓으면 모니터 폭(묶음이 감긴다)
    const c = monitorSize({ ...base, controlsMinW: 900, narrow: true, stageW: 288, bodyH: 0, panelMaxH: 0, viewportH: 231 });
    expect(c.rowW).toBe(288);
  });
  it('T49.4: 좁은 레이아웃 아주 크게 1366×768 → 높이 상한 round(768 × r), 폭은 16:9로 줄고 조작 줄은 영상 폭(묶음이 더 좁을 때)', () => {
    const r = monitorSize({ ...base, narrow: true, stageW: 1334, bodyH: 0, panelMaxH: 0, viewportH: 768 });
    const cap = Math.round(768 * NARROW_VIDEO_RATIO);
    expect(r.videoH).toBe(cap);
    expect(r.videoW).toBe(Math.round((cap * 16) / 9));
    expect(r.rowW).toBe(r.videoW);
  });
  it('T49.4·T49.9: 320×231 → 영상 높이 ≤ max(VIDEO_MIN_H, 92)', () => {
    const r = monitorSize({ ...base, videoMinH: VIDEO_MIN_H, narrow: true, stageW: 288, bodyH: 0, panelMaxH: 0, viewportH: 231 });
    expect(r.videoH).toBeLessThanOrEqual(Math.max(VIDEO_MIN_H, 92));
    expect(r.videoH).toBe(Math.max(VIDEO_MIN_H, Math.round(231 * NARROW_VIDEO_RATIO)));
  });
  it('T49.4: 좁은 레이아웃 하한은 VIDEO_MIN_H(폭이 허락하면)', () => {
    const r = monitorSize({ ...base, narrow: true, stageW: 600, bodyH: 0, panelMaxH: 0, viewportH: 100 });
    expect(r.videoH).toBe(90);
  });
  it('T49.15: 열 때 길이를 아는 영상은 길이 모름 증가분이 없고, 모르는 영상은 증가분 포함 — 모름 → 앎 전후 상자 ±0.5px', () => {
    // 아주 크게 320은 좁은 레이아웃이라 패널 높이가 영상 상자에 들어가지 않는다: 길이 모름 증가분과 무관하게 같다
    const known = monitorSize({ ...base, narrow: true, stageW: 288, bodyH: 0, panelMaxH: 300, viewportH: 231 });
    const unknown = monitorSize({ ...base, narrow: true, stageW: 288, bodyH: 0, panelMaxH: 300 + 120, viewportH: 231 });
    expect(Math.abs(known.videoH - unknown.videoH)).toBeLessThanOrEqual(0.5);
    // 기본 레이아웃: 길이를 모르는 채 연 영상은 열 때의 (늘어난) 패널 최대 높이를 지켜 앎 뒤에도 같은 입력이다
    const opened = panelBudget({ panelH: 330, scrollbarShown: false, scrollbarH: 24, errorShown: false, errorShownDeltaH: 0, lengthLineMissingH: 0, errorDeltaH: 20 });
    const s = monitorSize({ ...base, stageW: 960, bodyH: 900, panelMaxH: opened.baseH });
    expect(s).toEqual(monitorSize({ ...base, stageW: 960, bodyH: 900, panelMaxH: opened.baseH }));
  });
  it('폭이 0·음수·NaN이면 영상 폭 0, 높이 VIDEO_MIN_H, 조작 줄 0', () => {
    for (const narrow of [true, false]) {
      for (const w of [0, -5, NaN]) {
        const r = monitorSize({ ...base, narrow, stageW: w, bodyH: 300, panelMaxH: 100 });
        expect(r).toEqual({ videoW: 0, videoH: 90, rowW: 0 });
      }
    }
  });
});

describe('오류 줄 예약(R49-2, T49.3)', () => {
  const base = { videoMinH: 72, controlsMinW: 380, padY: 24, narrow: false, viewportH: 768, controlsH: 44, stageW: 1334 };
  it('예약하고도 영상 ≥ VIDEO_MIN_H면 예약한다(1366처럼 높은 창)', () => {
    expect(reserveErrorRow({ ...base, bodyH: 690 }, 300)).toBe(true);
  });
  it('예약하면 영상이 하한 밑이면 예약하지 않는다(720×520처럼 낮은 창)', () => {
    // 몸통 440 − 패널 300 − 조작 줄 44 − 여백 24 = 72 → 오류 줄 20을 더하면 52 < 72
    expect(reserveErrorRow({ ...base, bodyH: 440 }, 320)).toBe(false);
    expect(reserveErrorRow({ ...base, bodyH: 440 }, 300)).toBe(true);
  });
  it('좁은 레이아웃은 예약하지 않는다(패널 높이를 쓰지 않는다)', () => {
    expect(reserveErrorRow({ ...base, narrow: true, bodyH: 5000 }, 100)).toBe(false);
  });
  it('panelBudget: 지금 오류 줄 몫은 빼고 오류 없는 높이 + 예약분을 낸다', () => {
    const b = panelBudget({ panelH: 260, scrollbarShown: true, scrollbarH: 24, errorShown: true, errorShownDeltaH: 30, lengthLineMissingH: 0, errorDeltaH: 28 });
    expect(b).toEqual({ baseH: 230, withErrorH: 258 });
    // 오류로 길이 줄이 빠져 있으면 그 줄을 다시 넣는다(오류 없는 상태가 최대 높이의 바탕이다)
    const c = panelBudget({ panelH: 244, scrollbarShown: true, scrollbarH: 24, errorShown: true, errorShownDeltaH: 34, lengthLineMissingH: 20, errorDeltaH: 40 });
    expect(c).toEqual({ baseH: 230, withErrorH: 270 });
  });
});

describe('scrollThumb (§7.5)', () => {
  it('엄지 폭 = max(hitMin, span/L × barW): 20초/10800초/800px → 24', () => {
    expect(scrollThumb(v(0, 20), 10800, 800, 24).w).toBe(24);
    expect(scrollThumb(v(0, 5400), 10800, 800, 24).w).toBe(400);
  });
  it('엄지 x ↔ start 왕복은 (barW - thumbW) 기준', () => {
    const view = v(3000, 600);
    const { w, x } = scrollThumb(view, 10800, 800, 24);
    expect(x).toBeCloseTo((3000 / (10800 - 600)) * (800 - w), 9);
    expect(startAtThumbX(x, view, 10800, 800, 24)).toBeCloseTo(3000, 6);
    expect(startAtThumbX(-30, view, 10800, 800, 24)).toBe(0);
    expect(startAtThumbX(9999, view, 10800, 800, 24)).toBe(10800 - 600);
  });
  it('L - span = 0이면 x는 0', () => {
    expect(scrollThumb(fullView(L), L, 800, 24).x).toBe(0);
  });
  it('가장자리 끌기: 반대 끝 고정, span 상하한', () => {
    const view = v(1000, 600);
    const a = dragViewEdge(view, 'start', 1200, L, 20);
    expect(a.start + a.span).toBeCloseTo(1600, 9);
    expect(a.start).toBe(1200);
    const b = dragViewEdge(view, 'end', 2000, L, 20);
    expect(b).toEqual({ start: 1000, span: 1000 });
    expect(dragViewEdge(view, 'start', 1599, L, 20).span).toBe(20);
    expect(dragViewEdge(view, 'end', 1001, L, 20).span).toBe(20);
    expect(dragViewEdge(view, 'end', 99999, L, 20)).toEqual({ start: 1000, span: 4400 });
  });
});

describe('retargetView (RE-4 시험 12: 길이가 바뀔 때)', () => {
  it('길이 없음 → 있음: 전체 보기', () => {
    expect(retargetView(v(0, 0), null, 600, MIN_VIEW_SECS)).toEqual({ start: 0, span: 600 });
  });
  it('있음 → 없음: 빈 보기', () => {
    expect(retargetView(v(100, 200), 600, null, MIN_VIEW_SECS)).toEqual({ start: 0, span: 0 });
  });
  it('확대 중이면 새 길이 안으로 자른다', () => {
    expect(retargetView(v(500, 100), 600, 560, MIN_VIEW_SECS)).toEqual({ start: 460, span: 100 });
  });
  it('전체 보기면 새 전체 보기', () => {
    expect(retargetView(v(0, 600), 600, 300, MIN_VIEW_SECS)).toEqual({ start: 0, span: 300 });
  });
  it('같은 길이는 그대로', () => {
    const view = v(100, 200);
    expect(retargetView(view, 600, 600, MIN_VIEW_SECS)).toBe(view);
  });
});

describe('zoomKey (§9.1 + - 0)', () => {
  it('+·=는 확대, -·_는 축소, 0은 전체(Shift 허용은 호출부가 수식 키를 거른다)', () => {
    expect(zoomKey('+')).toBe('in');
    expect(zoomKey('=')).toBe('in');
    expect(zoomKey('-')).toBe('out');
    expect(zoomKey('_')).toBe('out');
    expect(zoomKey('0')).toBe('fit');
  });
  it('그 밖은 null', () => {
    for (const k of ['1', 'a', 'Enter', ' ', 'ArrowLeft', '']) expect(zoomKey(k)).toBeNull();
  });
});

describe('zoomAnchor (키 확대 중심, §7.2)', () => {
  it('지금 위치선이 보이면 그 시각', () => {
    expect(zoomAnchor(v(100, 200), 150)).toBe(150);
  });
  it('위치가 없거나 범위 밖이면 보이는 범위 가운데', () => {
    expect(zoomAnchor(v(100, 200), null)).toBe(200);
    expect(zoomAnchor(v(100, 200), 50)).toBe(200);
    expect(zoomAnchor(v(100, 200), 301)).toBe(200);
  });
});

describe('visibleTicks (눈금 글자가 트랙 오른쪽 밖으로 나가지 않는다)', () => {
  it('눈금 시작 x + 글자 폭이 트랙 폭을 넘는 눈금은 뺀다', () => {
    const all = ticks(v(0, 600), 600);
    expect(all.at(-1)).toBe(600);
    const got = visibleTicks(v(0, 600), 600);
    expect(got).toEqual(all.filter((s) => (s / 600) * 600 + TICK_LABEL_PX <= 600));
    expect(got).not.toContain(600);
    expect(got).toContain(480);
  });
  it('글자 폭을 넘기면(큰 글자) 그 폭으로 자르고 칸도 글자 폭 + 24 이상으로 넓힌다, 상수 이하면 기본과 같다(Y4)', () => {
    const view = fullView(5400);
    expect(ticks(view, 860, TICK_LABEL_PX)).toEqual(ticks(view, 860));
    expect(visibleTicks(view, 860, TICK_LABEL_PX)).toEqual(visibleTicks(view, 860));
    const wide = 104;
    const t = ticks(view, 300, wide);
    for (let i = 1; i < t.length; i++) expect(((t[i] - t[i - 1]) / view.span) * 300).toBeGreaterThanOrEqual(wide + 24);
    expect(t.length).toBeLessThan(ticks(view, 300).length);
    const vis = visibleTicks(view, 300, wide);
    for (const x of vis) expect((x / view.span) * 300 + wide).toBeLessThanOrEqual(300);
    expect(vis).toEqual(t.filter((x) => (x / view.span) * 300 + wide <= 300));
  });
  it('폭이 모자라 하나도 못 들어가면 빈 배열이고, 폭 0이면 빈 배열이다', () => {
    expect(visibleTicks(v(0, 600), 0)).toEqual([]);
    expect(visibleTicks(v(1, 20), 50)).toEqual([]);
  });
  it('확대한 범위에도 같은 규칙이다', () => {
    const got = visibleTicks(v(200, 100), 600);
    for (const s of got) expect(((s - 200) / 100) * 600 + TICK_LABEL_PX).toBeLessThanOrEqual(600);
    expect(got.at(-1)).toBeLessThan(300);
  });
});
