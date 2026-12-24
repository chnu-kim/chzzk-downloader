// 브라우저 안에서 도는 점검 함수 묶음. `installHelpers`를 page.evaluate로 한 번 넣으면 window.__vf에 붙는다.
// 이 파일의 함수는 직렬화되어 페이지로 넘어가므로 바깥 변수·import를 쓰지 않는다(타입만 쓴다).
//
// 판정 근거(WCAG 2.2):
//   overflow     1.4.10 Reflow — 문서·고정 층·요소가 뷰포트 밖으로 가로로 나가거나, 고정 층이 세로로 잘려 스크롤로도 닿지 않는다
//   dialog       1.4.10·1.4.4 — 대화상자 안 글자·컨트롤이 상자 밖으로 나가는데 상자가 스크롤되지 않는다(child-outside), 상자 안 스크롤 영역이
//                내용이 있는데 한 줄도 안 보일 만큼 눌렸다(scroll-collapsed). 아주 크게 320×231 D3 사례(UI 개편 Y4)
//   one-line     1.4.4 Resize Text·1.4.10 — 한 줄이어야 하는 요소(숫자·퍼센트·버튼 라벨·배지·단축키)가 감기거나 넘치거나 잘린다
//   forced-text  1.4.3/1.4.11(+ Windows 고대비 계약) — forced-colors에서 글자 색이 글자 받침(backplate = Canvas) 또는 배경과 같아 안 보인다
//   target-size  2.5.8 Target Size (Minimum) — 24×24 CSS px 하한(간격·인라인 예외를 적용)
//   focus-*      2.4.7 Focus Visible·2.4.11 Focus Not Obscured (Minimum) — focusInfo가 지금 포커스 한 개를 잰다

export type CheckId =
  | 'overflow'
  | 'one-line'
  | 'forced-text'
  | 'target-size'
  | 'focus-visible'
  | 'focus-obscured'
  | 'axe'
  | 'dialog'
  | 'condition'
  // 2차 점검(layout-checks.ts)
  | 'overlap'
  | 'sticky'
  | 'toast'
  | 'clip'
  | 'text-inset'
  | 'nontext'
  | 'state'
  | 'layout'
  // UI 개편 M2(DC-14·DC-15): 단추 변형·정렬선·링크
  | 'variant'
  | 'align'
  | 'link'
  // UI 개편 M4(DC-24): 불러오는 중(aria-busy) 구조
  | 'a11y'
  // UI 개편 M5: 끌어 놓기 덮개(DC-32), 설정 왕복 복원(DC-06·DC-07), 포커스 잃음(DC-07 ⑤), 떠 있는 시각 표기(DC-05)
  | 'overlay'
  | 'flow'
  | 'focus'
  | 'time'
  // UI 개편 M3(DC-16): Notice 톤 아이콘
  | 'notice'
  // UI 개편 M16(DC-46·DC-42): 타임라인 자리(눈금 줄·위치선 머리·화면 밖 칩·손잡이 겹침)와 구간 끝 표기
  | 'timeline'
  | 'range'
  // UI 개편 M9b(개정 13 ①): 열린 메뉴 항목 가림. M17h(DC-22): 메뉴 글자 시작
  | 'menu'
  // UI 개편 M14(DC-04 T04.9): 같은 문구가 화면에 둘 이상 보임
  | 'copy'
  // UI 개편 M12(DC-27): 거부 화면의 도움말 링크 자리
  | 'help'
  // UI 개편 M17h(DC-22·DC-52·DC-56): 닫힌 펼침, 강제 색 이중선, 작업 행 동작 자리·제목 메뉴
  | 'disclosure'
  | 'forced'
  | 'row'
  // UI 개편 M18(DC-68·DC-71): 크기 글자 정수부, 홈 띠 순서
  | 'format'
  | 'home'
  // UI 개편 M10(DC-74·DC-79): 설정 절 모양·펼침 깊이·쿠키 펼침 행 탐침
  | 'settings';

export interface Finding {
  check: CheckId;
  /** 세부 종류(예: overflow/doc-scroll, one-line/wrap) */
  kind: string;
  /** WCAG SC 번호(axe는 규칙 id) */
  sc: string;
  selector: string;
  /** 사람이 알아볼 이름(aria-label 또는 글자 앞부분) */
  name: string;
  value: string;
  /** 허용 목록에 걸리면 그 이유(실패로 세지 않는다) */
  allowed?: string;
  /** 단계: base(장면 그대로)·toast(토스트 뒤)·focus(Tab 순회)·dialog */
  phase?: string;
}

export interface StaticResult {
  findings: Finding[];
  /** 점검마다 실제로 잰 요소 수(빈 채로 통과하지 않았는지 보려고 남긴다) */
  examined: Record<string, number>;
  env: { innerWidth: number; innerHeight: number; dpr: number; forced: boolean; contrastMore: boolean; dark: boolean; textScale: string | null };
}

export interface FocusInfo {
  none: boolean;
  selector: string;
  name: string;
  tag: string;
  inModal: boolean | null;
  modal: string | null;
  focusVisible: boolean;
  /** 표시를 찾은 요소(자신 또는 숨은 입력의 label)와 종류 */
  indicator: { on: string; kind: 'outline' | 'box-shadow' } | null;
  problems: { kind: string; sc: string; value: string }[];
  notes: string[];
  /**
   * 링(outline)이 자르는 조상(overflow ≠ visible) 끝에 몇 변이 잘렸는가(네 변 모두면 problems의 ring-clipped). 장면이 끝난 쉬는 상태에서
   * 1~3변이 잘리면 verify.spec이 focus-obscured/ring-clipped-at-rest로 센다(M19b 리뷰 R1: 저장 실패 뒤 스크롤로 링 윗변이 머리 줄 밑)
   */
  ringClip?: { sides: string[]; by: string };
}

export interface VF {
  sel(el: Element): string;
  name(el: Element): string;
  staticChecks(opts: { oneLine: string[]; targets: string }): StaticResult;
  focusInfo(): FocusInfo;
  /** forced 조건: data-vf-st 단추에 상태를 강제한 뒤 T11.2 규칙과 Highlight 면 서명을 본다(forced-states.ts가 부른다) */
  forcedStateCheck(state: string): { findings: Finding[]; examined: Record<string, number> };
  modal(): string | null;
}

declare global {
  interface Window {
    __vf: VF;
  }
}

export function installHelpers(): void {
  // ───────── 공용 ─────────
  const sel = (el: Element): string => {
    const parts: string[] = [];
    let e: Element | null = el;
    for (let i = 0; i < 5 && e && e !== document.body && e !== document.documentElement; i++) {
      let p = e.tagName.toLowerCase();
      if (e.id) {
        parts.unshift(`${p}#${CSS.escape(e.id)}`);
        break;
      }
      const cls = [...e.classList].filter((c) => !c.startsWith('svelte-')).slice(0, 3);
      if (cls.length) p += `.${cls.map((c) => CSS.escape(c)).join('.')}`;
      const par: Element | null = e.parentElement;
      if (par) {
        const same = [...par.children].filter((c) => c.tagName === e!.tagName);
        if (same.length > 1) p += `:nth-of-type(${same.indexOf(e) + 1})`;
      }
      parts.unshift(p);
      e = par;
    }
    return parts.join(' > ');
  };
  const name = (el: Element): string => {
    const a = el.getAttribute('aria-label');
    if (a) return a.slice(0, 60);
    const t = ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
    return t.slice(0, 60);
  };
  const shown = (el: Element): boolean => {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    return el.checkVisibility({ visibilityProperty: true, opacityProperty: true } as CheckVisibilityOptions);
  };
  /** 화면 읽기 전용으로 숨긴 요소(.sr-only 등): 1~2px 상자거나 clip·clip-path로 잘라 낸 것 */
  const srOnly = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width <= 2 || r.height <= 2 || cs.clip.startsWith('rect') || (cs.clipPath !== 'none' && cs.clipPath !== '');
  };
  // 어떤 CSS 색 문자열이든(oklch·color-mix·시스템 색 포함) 1×1 캔버스에 칠해 sRGB로 읽는다
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const cache = new Map<string, [number, number, number, number]>();
  const rgba = (c: string): [number, number, number, number] => {
    const hit = cache.get(c);
    if (hit) return hit;
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = c;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    const v: [number, number, number, number] = [d[0], d[1], d[2], d[3] / 255];
    cache.set(c, v);
    return v;
  };
  const lum = ([r, g, b]: number[]) => {
    const f = (x: number) => {
      const s = x / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a: number[], b: number[]) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const hex = (c: number[]) => `#${c.slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  /** 시스템 색을 forced-color-adjust: none 탐침으로 읽는다(forced 모드에서 강제되지 않게) */
  const systemColor = (kw: string) => {
    const d = document.createElement('div');
    d.style.cssText = `forced-color-adjust:none;color:${kw};position:absolute;left:-9999px`;
    document.body.append(d);
    const c = getComputedStyle(d).color;
    d.remove();
    return rgba(c);
  };
  /** 조상으로 올라가며 처음 만나는 불투명(알파 ≥ 0.5) 배경. 없으면 Canvas */
  const effectiveBg = (el: Element | null, canvas: number[]): number[] => {
    for (let e = el; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c[3] >= 0.5) return c;
    }
    return canvas;
  };
  const isFixedLayer = (el: Element): boolean => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const p = getComputedStyle(e).position;
      if (p === 'fixed' || p === 'sticky') return p === 'fixed';
    }
    return false;
  };
  const clips = (cs: CSSStyleDeclaration, axis: 'x' | 'y') => {
    const v = axis === 'x' ? cs.overflowX : cs.overflowY;
    return v === 'hidden' || v === 'auto' || v === 'scroll' || v === 'clip';
  };

  // ───────── (a) 넘침 ─────────
  const overflow = (out: StaticResult) => {
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    let n = 0;
    for (const [label, el] of [
      ['html', document.documentElement],
      ['body', document.body],
      ['.main', document.querySelector('.main')],
    ] as const) {
      if (!el) continue;
      n++;
      const d = el.scrollWidth - el.clientWidth;
      if (d > 1) out.findings.push({ check: 'overflow', kind: 'doc-scroll', sc: '1.4.10', selector: label, name: '', value: `scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}(+${d}px)` });
    }
    const all = [...document.body.querySelectorAll('*')];
    // 가로 스크롤 영역(overflow-x: auto/scroll)이 실제로 가로로 넘치는 것. 의도한 2차원 영역은 rules.ts 허용 목록이 거른다
    for (const el of all) {
      const cs = getComputedStyle(el);
      if (!(cs.overflowX === 'auto' || cs.overflowX === 'scroll')) continue;
      if (el === document.documentElement || el === document.body || el.matches('.main')) continue;
      if (!shown(el) || el.clientWidth === 0) continue;
      n++;
      const d = el.scrollWidth - el.clientWidth;
      if (d > 1) out.findings.push({ check: 'overflow', kind: 'scroll-x', sc: '1.4.10', selector: sel(el), name: name(el).slice(0, 30), value: `가로 스크롤 영역 +${d}px` });
    }
    const reported: Element[] = [];
    for (const el of all) {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      if (!shown(el) || srOnly(el)) continue;
      n++;
      if (reported.some((r) => r.contains(el))) continue;
      const r = el.getBoundingClientRect();
      const outX = r.right > vw + 1 || r.left < -1;
      // 고정 층(position: fixed 안)은 스크롤로 닿지 않으므로 세로로 잘려도 결함이다
      const fixed = outX || r.bottom > vh + 1 || r.top < -1 ? isFixedLayer(el) : false;
      const outY = fixed && (r.bottom > vh + 1 || r.top < -1);
      if (!outX && !outY) continue;
      // 뷰포트 안에 있는 조상이 자르거나 스크롤하면 그 조상의 일이다(스크롤 영역 넘침은 위 scroll-x가 본다)
      let clipped = false;
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const acs = getComputedStyle(a);
        const ar = a.getBoundingClientRect();
        if (outX && clips(acs, 'x') && ar.left >= -1 && ar.right <= vw + 1) clipped = true;
        if (outY && !outX && clips(acs, 'y') && ar.top >= -1 && ar.bottom <= vh + 1) clipped = true;
        if (clipped) break;
      }
      if (clipped) continue;
      reported.push(el);
      const kind = outX ? (fixed ? 'fixed-x' : 'element-x') : 'fixed-y';
      const v = outX ? `left ${r.left.toFixed(0)} right ${r.right.toFixed(0)} (뷰포트 폭 ${vw})` : `top ${r.top.toFixed(0)} bottom ${r.bottom.toFixed(0)} (뷰포트 높이 ${vh})`;
      out.findings.push({ check: 'overflow', kind, sc: '1.4.10', selector: sel(el), name: name(el).slice(0, 30), value: v });
    }
    out.examined.overflow = n;
  };

  // ───────── (b) 한 줄 ─────────
  const textRects = (el: Element): DOMRect[] => {
    const rects: DOMRect[] = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      if (!t.textContent?.trim()) continue;
      const p = t.parentElement;
      if (!p || !shown(p) || srOnly(p)) continue;
      const rg = document.createRange();
      rg.selectNodeContents(t);
      for (const r of rg.getClientRects()) if (r.width > 0.5 && r.height > 0.5) rects.push(r);
    }
    return rects;
  };
  const lineCount = (rects: DOMRect[]) => {
    const cs = [...rects].sort((a, b) => a.top + a.height / 2 - (b.top + b.height / 2));
    let lines = 0;
    let last = -Infinity;
    let lastH = 0;
    for (const r of cs) {
      const c = r.top + r.height / 2;
      if (c - last > Math.max(lastH, r.height) * 0.5) {
        lines++;
        last = c;
        lastH = r.height;
      }
    }
    return lines;
  };
  const oneLine = (out: StaticResult, selectors: string[]) => {
    let n = 0;
    const els = new Set<Element>();
    for (const s of selectors) for (const el of document.querySelectorAll(s)) els.add(el);
    for (const el of els) {
      if (!shown(el) || srOnly(el)) continue;
      const rects = textRects(el);
      if (!rects.length) continue;
      n++;
      const lines = lineCount(rects);
      const base = { check: 'one-line' as const, sc: '1.4.4/1.4.10', selector: sel(el), name: name(el).slice(0, 30) };
      if (lines > 1) {
        out.findings.push({ ...base, kind: 'wrap', value: `${lines}줄(높이 ${el.getBoundingClientRect().height.toFixed(0)}px, 폭 ${el.getBoundingClientRect().width.toFixed(0)}px)` });
        continue;
      }
      const er = el.getBoundingClientRect();
      const left = Math.min(...rects.map((r) => r.left));
      const right = Math.max(...rects.map((r) => r.right));
      const cs = getComputedStyle(el);
      // 의도한 말줄임(foundations §3.5)은 잘림으로 세지 않는다
      if (cs.textOverflow === 'ellipsis') continue;
      // 글 전체를 품은 안쪽 상자가 말줄임이고 그 상자가 대상 상자 안이면 같은 뜻이다(계정 단추의 .account-text, UI 개편 M5)
      const inner = [...el.querySelectorAll('*')].find((d) => {
        const dc = getComputedStyle(d);
        if (dc.textOverflow !== 'ellipsis' || dc.overflowX === 'visible') return false;
        const dr = d.getBoundingClientRect();
        return d.textContent?.trim() === el.textContent?.trim() && dr.left >= er.left - 1 && dr.right <= er.right + 1;
      });
      if (inner) continue;
      if (right > er.right + 1 || left < er.left - 1) {
        out.findings.push({ ...base, kind: 'spill', value: `글자 ${left.toFixed(0)}~${right.toFixed(0)} > 상자 ${er.left.toFixed(0)}~${er.right.toFixed(0)}` });
      } else if (cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) {
        out.findings.push({ ...base, kind: 'clipped', value: `scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}` });
      }
    }
    out.examined['one-line'] = n;
  };

  // ───────── (c) forced-colors 글자 ─────────
  const forcedText = (out: StaticResult) => {
    if (!matchMedia('(forced-colors: active)').matches) return;
    // 진행 중인 색 전환(막힘이 막 풀린 [받기]의 Canvas → Highlight 등, --motion-fast)은 끝난 상태로 잰다: 전환 중간 색을 결함으로 잡지 않게
    for (const an of document.getAnimations()) if (an instanceof CSSTransition) an.finish();
    const canvas = systemColor('Canvas');
    const done = new Set<Element>();
    let n = 0;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      if (!t.textContent?.trim()) continue;
      const p = t.parentElement;
      if (!p || done.has(p)) continue;
      done.add(p);
      if (!shown(p) || srOnly(p)) continue;
      const cs = getComputedStyle(p);
      const fg = rgba(cs.color);
      // 일부러 숨긴 글자(color: transparent, 폭 유지용)는 잴 것이 없다
      if (fg[3] < 0.1) continue;
      n++;
      // Chromium은 forced-color-adjust: auto인 글자 아래에 Canvas색 받침(backplate)을 그린다(DF-01 원인을 탐침으로 확인:
      // 글자 color = HighlightText = Canvas → 흰 사각형만 보인다). none이면 받침이 없어 실제 배경이 글자 뒤에 온다
      const backplate = cs.forcedColorAdjust !== 'none';
      const bg = backplate ? canvas : effectiveBg(p, canvas);
      const r = ratio(fg, bg);
      if (r < 3) {
        out.findings.push({
          check: 'forced-text',
          kind: backplate ? 'backplate' : 'background',
          sc: '1.4.3/1.4.11',
          selector: sel(p),
          name: name(p).slice(0, 30),
          value: `글자 ${hex(fg)} / ${backplate ? '받침(Canvas)' : '배경'} ${hex(bg)} 대비 ${r.toFixed(2)}:1`,
        });
      }
    }
    out.examined['forced-text'] = n;
    forcedSystemOnly(out);
    forcedPrimary(out);
  };

  // (c-2) forced-color-adjust: none인 요소의 색은 시스템 색뿐(DC-11 ① T11.2). 받침을 없애려고 none을 준 라벨 상자 안에
  // 작성자 토큰 색(--accent-pressed·--surface-2·--focus 등)이 새면 고대비 테마와 무관한 색이 그려진다.
  // 여기서는 지금 상태(rest·aria-disabled·aria-busy·aria-pressed는 장면·갤러리에 있는 그대로)를 본다.
  // hover·active·focus-visible은 forced 조건에서 verify.spec이 CDP로 단추마다 강제한 뒤 forcedStateCheck로 같은 규칙을 다시 본다(M2b 리뷰 D4)
  const SYSTEM_KEYWORDS = ['Canvas', 'CanvasText', 'LinkText', 'VisitedText', 'ActiveText', 'ButtonFace', 'ButtonText', 'ButtonBorder', 'Field', 'FieldText', 'Highlight', 'HighlightText', 'SelectedItem', 'SelectedItemText', 'Mark', 'MarkText', 'GrayText'];
  /** forced-color-adjust: none 요소 하나의 작성자 색 목록(시스템 색이 아닌 색 속성). 대상이 아니면 null */
  const systemOnlyBad = (el: Element, sys: Set<string>): string[] | null => {
    const cs = getComputedStyle(el);
    if (cs.forcedColorAdjust !== 'none' || !shown(el) || srOnly(el)) return null;
    const bad: string[] = [];
    const look = (label: string, v: string, drawn = true) => {
      if (!drawn) return;
      const c = rgba(v);
      if (c[3] < 0.01) return;
      if (!sys.has(hex(c))) bad.push(`${label} ${hex(c)}`);
    };
    look('color', cs.color, !(el instanceof SVGElement));
    look('background', cs.backgroundColor);
    const sides: [string, string, string][] = [
      [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor],
      [cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor],
      [cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor],
      [cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor],
    ];
    sides.forEach(([w, st, c], k) => look(`border${k}`, c, parseFloat(w) > 0 && st !== 'none' && st !== 'hidden'));
    look('outline', cs.outlineColor, cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0);
    if (el instanceof SVGElement) {
      if (cs.fill !== 'none') look('fill', cs.fill);
      if (cs.stroke !== 'none') look('stroke', cs.stroke);
    }
    return bad;
  };
  const forcedSystemOnly = (out: StaticResult) => {
    const sys = new Set(SYSTEM_KEYWORDS.map((k) => hex(systemColor(k))));
    let n = 0;
    for (const el of document.querySelectorAll('body *')) {
      // 탐침 자신(systemColor가 잠깐 붙이는 div)은 이미 떼었다. 조상이 none이라 물려받은 요소도 본다
      const bad = systemOnlyBad(el, sys);
      if (!bad) continue;
      n++;
      if (bad.length)
        out.findings.push({ check: 'forced-text', kind: 'system-only', sc: '1.4.3/1.4.11', selector: sel(el), name: name(el).slice(0, 30), value: `forced-color-adjust: none 요소의 작성자 색: ${bad.join(', ')}` });
    }
    out.examined['forced-system-only'] = n;
  };

  // (c-2′) 상태 강제 뒤 같은 규칙(T11.2 "상태 전부", M2b 리뷰 D4): verify.spec이 data-vf-st를 단 단추마다 :hover·:active·:focus-visible을
  // CDP로 강제한 뒤 부른다. ① 단추와 그 안의 none 요소 색 = 시스템 색 ② Highlight 면 단추(주 단추·켜진 토글, 막히지 않음)는 그 상태에서도
  // 면 Highlight·글자(라벨 상자 또는 아이콘) HighlightText(불러오는 중 주 단추는 면만). 보통 hover 규칙이 면을 Canvas로 바꿔 HighlightText 아이콘이
  // 면에 묻히는 일(리뷰 D1)을 잡는다
  const forcedStateCheck = (state: string): { findings: Finding[]; examined: Record<string, number> } => {
    const out = { findings: [] as Finding[], examined: {} as Record<string, number> };
    const sys = new Set(SYSTEM_KEYWORDS.map((k) => hex(systemColor(k))));
    const c = (k: string) => hex(systemColor(k));
    let n = 0;
    let faces = 0;
    for (const el of document.querySelectorAll('[data-vf-st]')) {
      // 상태를 바꾸며 시작한 색 전환은 끝난 값으로 잰다(끝없는 애니메이션은 건드리지 않는다)
      for (const a of el.getAnimations({ subtree: true })) {
        if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish();
      }
      for (const e of [el, ...el.querySelectorAll('*')]) {
        const bad = systemOnlyBad(e, sys);
        if (!bad) continue;
        n++;
        if (bad.length)
          out.findings.push({ check: 'forced-text', kind: 'system-only', sc: '1.4.3/1.4.11', selector: sel(e), name: name(e).slice(0, 30), value: `[${state}] forced-color-adjust: none 요소의 작성자 색: ${bad.join(', ')}` });
      }
      if (!shown(el)) continue;
      const busy = el.getAttribute('aria-busy') === 'true';
      const off = (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
      const primary = el.classList.contains('btn-primary');
      const pressed = el.getAttribute('aria-pressed') === 'true';
      if (!((primary || pressed) && (!off || (primary && busy)))) continue;
      faces++;
      const fgEl = el.querySelector('.btn-label') ?? el;
      const got = { bg: hex(rgba(getComputedStyle(el).backgroundColor)), fg: hex(rgba(getComputedStyle(fgEl).color)) };
      const want: Partial<typeof got> = busy ? { bg: c('Highlight') } : { bg: c('Highlight'), fg: c('HighlightText') };
      const miss = Object.entries(want).filter(([k, v]) => got[k as keyof typeof got] !== v);
      if (miss.length)
        out.findings.push({
          check: 'forced-text',
          kind: 'state-signature',
          sc: '1.4.11',
          selector: sel(el),
          name: name(el).slice(0, 30),
          value: `[${state}] ${primary ? '주 단추' : '켜진 토글'} Highlight 면: ${miss.map(([k, v]) => `${k} ${got[k as keyof typeof got]} ≠ ${v}`).join(', ')}`,
        });
    }
    out.examined[`forced-state-${state}`] = n;
    out.examined[`forced-state-face-${state}`] = faces;
    return out;
  };

  // (c-3) 주 단추 forced 서명(DC-11 ③ T11.7): 막힘(불러오는 중 아님) = 면 Canvas·테두리 GrayText·글자 GrayText, 불러오는 중 = 면 Highlight,
  // 켜짐 = 면 Highlight·글자 HighlightText
  const forcedPrimary = (out: StaticResult) => {
    const c = (k: string) => hex(systemColor(k));
    let n = 0;
    for (const el of document.querySelectorAll('.btn-primary')) {
      if (!shown(el)) continue;
      n++;
      const cs = getComputedStyle(el);
      const busy = el.getAttribute('aria-busy') === 'true';
      const blocked = !busy && el.getAttribute('aria-disabled') === 'true';
      const got = { bg: hex(rgba(cs.backgroundColor)), border: hex(rgba(cs.borderTopColor)), fg: hex(rgba(cs.color)) };
      const want = blocked ? { bg: c('Canvas'), border: c('GrayText'), fg: c('GrayText') } : busy ? { bg: c('Highlight') } : { bg: c('Highlight'), fg: c('HighlightText') };
      const off = Object.entries(want).filter(([k, v]) => got[k as keyof typeof got] !== v);
      if (off.length)
        out.findings.push({
          check: 'forced-text',
          kind: 'primary-signature',
          sc: '1.4.11',
          selector: sel(el),
          name: name(el).slice(0, 30),
          value: `${blocked ? '막힌' : busy ? '불러오는 중' : '켜진'} 주 단추: ${off.map(([k, v]) => `${k} ${got[k as keyof typeof got]} ≠ ${v}`).join(', ')}`,
        });
    }
    out.examined['forced-primary'] = n;
  };

  // ───────── (g) 대상 크기 ─────────
  const targetSize = (out: StaticResult, selector: string) => {
    const MIN = 24;
    type T = { el: Element; r: DOMRect; small: boolean };
    const list: T[] = [];
    const seen = new Set<Element>();
    for (const raw of document.querySelectorAll(selector)) {
      if ((raw as HTMLButtonElement).disabled || raw.closest('[inert]')) continue;
      let el: Element | null = raw;
      // 숨긴 입력(라디오·스위치)은 눈에 보이는 label이 대상이다
      if (!shown(raw) || srOnly(raw)) {
        el = (raw as HTMLInputElement).labels?.[0] ?? raw.closest('label');
        if (!el || !shown(el)) continue;
      }
      if (seen.has(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      list.push({ el, r, small: r.width < MIN - 0.5 || r.height < MIN - 0.5 });
    }
    const dist = (x: number, y: number, r: DOMRect) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    for (const t of list) {
      if (!t.small) continue;
      const cs = getComputedStyle(t.el);
      // 문장 안 인라인 대상은 예외(2.5.8 Inline)
      if (cs.display === 'inline' && [...(t.el.parentElement?.childNodes ?? [])].some((c) => c !== t.el && c.nodeType === 3 && c.textContent?.trim())) continue;
      const cx0 = t.r.left + t.r.width / 2;
      const cy0 = t.r.top + t.r.height / 2;
      // 간격 예외: 지름 24 원이 다른 대상이나 다른 작은 대상의 원과 겹치지 않으면 통과
      const near = list.find(
        (o) => o !== t && !o.el.contains(t.el) && !t.el.contains(o.el) && (dist(cx0, cy0, o.r) < MIN / 2 || (o.small && Math.hypot(cx0 - (o.r.left + o.r.width / 2), cy0 - (o.r.top + o.r.height / 2)) < MIN)),
      );
      if (!near) continue;
      out.findings.push({
        check: 'target-size',
        kind: 'small',
        sc: '2.5.8',
        selector: sel(t.el),
        name: name(t.el).slice(0, 30),
        value: `${t.r.width.toFixed(1)}×${t.r.height.toFixed(1)}px, 24px 원 안에 다른 대상(${sel(near.el).split(' > ').pop()})`,
      });
    }
    out.examined['target-size'] = list.length;
  };

  // ───────── (a2) 대화상자 상자 ─────────
  const dialogBox = (out: StaticResult) => {
    let n = 0;
    const scrollsY = (cs: CSSStyleDeclaration) => cs.overflowY === 'auto' || cs.overflowY === 'scroll';
    const focusable = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
    for (const d of document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')) {
      if (!shown(d) || srOnly(d)) continue;
      const dr = d.getBoundingClientRect();
      const boxScrolls = scrollsY(getComputedStyle(d));
      const reported: Element[] = [];
      for (const el of d.querySelectorAll('*')) {
        if (!shown(el) || srOnly(el)) continue;
        if (el.closest('svg')) continue;
        const ownText = [...el.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent?.trim());
        if (!el.matches(focusable) && !ownText) continue;
        n++;
        if (boxScrolls || reported.some((r) => r.contains(el))) continue;
        // 상자와 이 요소 사이 조상이 자르거나 스크롤하면 그 조상의 일이다(아래 scroll-collapsed·clip이 본다)
        let inner = false;
        for (let a = el.parentElement; a && a !== d; a = a.parentElement) if (clips(getComputedStyle(a), 'y') || clips(getComputedStyle(a), 'x')) inner = true;
        if (inner) continue;
        const r = el.getBoundingClientRect();
        const outBy = Math.max(dr.top - r.top, r.bottom - dr.bottom, dr.left - r.left, r.right - dr.right);
        if (outBy <= 1) continue;
        reported.push(el);
        out.findings.push({ check: 'dialog', kind: 'child-outside', sc: '1.4.10/1.4.4', selector: sel(el), name: name(el).slice(0, 30), value: `대화상자 상자(${Math.round(dr.top)}~${Math.round(dr.bottom)}) 밖으로 ${Math.round(outBy)}px(요소 ${Math.round(r.top)}~${Math.round(r.bottom)}), 상자는 스크롤되지 않음` });
      }
      for (const s of [d, ...d.querySelectorAll('*')]) {
        const cs = getComputedStyle(s);
        if (!scrollsY(cs) && cs.overflowY !== 'hidden') continue;
        // 화면 읽기 전용(.sr-only: 1×1px·clip)은 일부러 눌린 것이다. srOnly()는 높이만 0인 것도 거르므로 여기서는 두 변 모두·clip으로 본다
        if (!s.textContent?.trim() || !s.isConnected) continue;
        const sr = s.getBoundingClientRect();
        if ((sr.width <= 2 && sr.height <= 2) || cs.clip.startsWith('rect') || (cs.clipPath !== 'none' && cs.clipPath !== '')) continue;
        n++;
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
        if (s.scrollHeight > s.clientHeight + 1 && s.clientHeight < lh) {
          out.findings.push({ check: 'dialog', kind: 'scroll-collapsed', sc: '1.4.10/1.4.4', selector: sel(s), name: name(s).slice(0, 30), value: `대화상자 안 ${cs.overflowY} 영역 높이 ${s.clientHeight}px < 한 줄 ${Math.round(lh)}px인데 내용 ${s.scrollHeight}px` });
        }
      }
    }
    out.examined.dialog = n;
  };

  const staticChecks = (opts: { oneLine: string[]; targets: string }): StaticResult => {
    const out: StaticResult = {
      findings: [],
      examined: {},
      env: {
        innerWidth: innerWidth,
        innerHeight: innerHeight,
        dpr: devicePixelRatio,
        forced: matchMedia('(forced-colors: active)').matches,
        contrastMore: matchMedia('(prefers-contrast: more)').matches,
        dark: matchMedia('(prefers-color-scheme: dark)').matches,
        textScale: document.documentElement.getAttribute('data-text-scale'),
      },
    };
    overflow(out);
    dialogBox(out);
    oneLine(out, opts.oneLine);
    forcedText(out);
    targetSize(out, opts.targets);
    return out;
  };

  // ───────── 대화상자·포커스 ─────────
  const modalEl = (): Element | null => {
    const ms = [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].filter((m) => shown(m));
    return ms.length ? ms[ms.length - 1] : null;
  };

  const focusInfo = (): FocusInfo => {
    const el = document.activeElement;
    const m = modalEl();
    const info: FocusInfo = { none: true, selector: '', name: '', tag: '', inModal: null, modal: m ? sel(m) : null, focusVisible: false, indicator: null, problems: [], notes: [] };
    if (!el || el === document.body || el === document.documentElement) return info;
    info.none = false;
    info.selector = sel(el);
    info.name = name(el).slice(0, 40);
    info.tag = el.tagName.toLowerCase();
    info.inModal = m ? m.contains(el) : null;
    info.focusVisible = el.matches(':focus-visible');
    const forced = matchMedia('(forced-colors: active)').matches;
    const canvas = systemColor('Canvas');
    // 표시를 찾을 요소: 자신 → 숨긴 입력이면 label → 부모·조부모(겉 상자가 :has(:focus-visible)로 링을 그린다:
    // 라디오·스위치, 그리고 .field-wrap:has(input:focus-visible) — 1차 실행 표본에서 쿠키 칸 input이 no-indicator로 잡힌 오탐).
    // 조상은 outline만 인정한다(카드 그림자처럼 늘 있는 box-shadow를 표시로 오인하지 않게)
    const hidden = !shown(el) || srOnly(el);
    const cands: Element[] = [el];
    const lab = hidden ? ((el as HTMLInputElement).labels?.[0] ?? el.closest('label')) : null;
    if (lab) cands.push(lab);
    if (el.parentElement) cands.push(el.parentElement);
    if (el.parentElement?.parentElement) cands.push(el.parentElement.parentElement);
    // <video controls>·<audio controls>: Tab이 브라우저 내장 컨트롤(shadow DOM) 안으로 들어가 호스트는 :focus-visible이 아니고
    // 링은 내장 컨트롤이 그린다. DOM으로 잴 수 없으므로 표시 판정을 하지 않고 메모만 남긴다(자동 판정 밖)
    const uaControls = (el instanceof HTMLMediaElement && el.controls && !el.matches(':focus-visible'));
    if (uaControls) info.notes.push('내장 미디어 컨트롤 안의 포커스: 표시 판정 밖');
    for (const c of uaControls ? [] : cands) {
      const ancestor = c !== el && c !== lab;
      const cs = getComputedStyle(c);
      const ow = parseFloat(cs.outlineWidth);
      const oc = rgba(cs.outlineColor);
      if (cs.outlineStyle !== 'none' && ow >= 1 && oc[3] > 0.1) {
        info.indicator = { on: c === el ? 'self' : sel(c), kind: 'outline' };
        // 링 색이 링 뒤 배경과 같으면 안 보인다(대비 1.1 미만)
        const bg = effectiveBg(c.parentElement, canvas);
        const rr = ratio(oc, bg);
        if (rr < 1.1) info.problems.push({ kind: 'ring-same-as-bg', sc: '2.4.7', value: `링 ${hex(oc)} / 배경 ${hex(bg)} 대비 ${rr.toFixed(2)}` });
        // 1.4.11: 링(포커스 표시)은 붙은 색과 3:1 이상. offset이 있으면 링 뒤는 부모 쪽 배경, 없으면 요소 자신의 면과도 붙는다
        else if (rr < 3) info.problems.push({ kind: 'ring-low-contrast', sc: '1.4.11', value: `링 ${hex(oc)} / 배경 ${hex(bg)} 대비 ${rr.toFixed(2)}:1 < 3` });
        else if (parseFloat(cs.outlineOffset) <= 0 && c === el) {
          const own = rgba(cs.backgroundColor);
          if (own[3] >= 0.5 && ratio(oc, own) < 3) info.problems.push({ kind: 'ring-low-contrast', sc: '1.4.11', value: `링 ${hex(oc)} / 요소 면 ${hex(own)} 대비 ${ratio(oc, own).toFixed(2)}:1 < 3(offset 0)` });
        }
        // forced: 링은 시스템 색(CanvasText·Highlight), 2px 이상·간격 2px 이상으로 채운 면과 떨어진다(DC-11 ② T11.6)
        if (forced) {
          const okColor = [systemColor('CanvasText'), systemColor('Highlight')].some((k) => hex(k) === hex(oc));
          if (!okColor || ow < 2 || parseFloat(cs.outlineOffset) < 2)
            info.problems.push({ kind: 'forced-ring', sc: '2.4.7', value: `forced 링 ${hex(oc)} ${ow}px offset ${cs.outlineOffset}(CanvasText·Highlight, 2px·2px 이상이어야)` });
        }
        // 링이 자르는 조상(overflow ≠ visible) 안에서 네 변 모두 잘리면 안 보인다
        const ext = parseFloat(cs.outlineOffset) + ow;
        const r = c.getBoundingClientRect();
        for (let a = c.parentElement; a && a !== document.body; a = a.parentElement) {
          const acs = getComputedStyle(a);
          if (!clips(acs, 'x') && !clips(acs, 'y')) continue;
          const ar = a.getBoundingClientRect();
          const cut = (['left', 'right', 'top', 'bottom'] as const).filter((_, i) => [r.left - ext < ar.left - 0.5, r.right + ext > ar.right + 0.5, r.top - ext < ar.top - 0.5, r.bottom + ext > ar.bottom + 0.5][i]);
          const sides = cut.length;
          if (sides === 4 && ext > 0) info.problems.push({ kind: 'ring-clipped', sc: '2.4.7', value: `링이 ${sel(a).split(' > ').pop()} 안에서 네 변 모두 잘림` });
          else if (sides > 0) {
            info.notes.push(`링 ${sides}변이 ${sel(a).split(' > ').pop()}에 잘림`);
            if (ext > 0) info.ringClip = { sides: [...cut], by: sel(a).split(' > ').pop() ?? '' };
          }
          break;
        }
        // (UI 개편 MG2) 링 일부 잘림: 링 바깥 상자(요소 + offset + 굵기)가 자르는 조상(안쪽 padding 상자, 스크롤 막대 뺌)이나 뷰포트 끝에
        // 1px 이상 걸려 한두 변이 잘린다. 키보드 포커스 스크롤은 요소 상자만 보이게 하므로 스크롤 영역 끝에 닿은 컨트롤의 링이 잘렸다
        // (아주 크게 320×231 카드 [받기] 아래 4px, 셸 합치기 179271b8 보고). 네 변 모두 잘림은 위 ring-clipped가 잡는다.
        // 요소 상자 자체가 반 넘게 잘린 것은 가려짐(offscreen·obscured) 몫이라 여기서 세지 않는다
        if (ext > 0) {
          const ring = { l: r.left - ext, t: r.top - ext, rt: r.right + ext, b: r.bottom + ext };
          const cuts: string[] = [];
          // 어느 스크롤 영역에서 그 축이 너무 커 세지 않았으면 뷰포트(그 영역 바깥 끝)에서도 그 축은 세지 않는다
          let bigX = false;
          let bigY = false;
          // 요소 + 링이 그 축의 보이는 띠(스크롤 영역이면 scroll-padding 뺀 높이·폭)보다 크면 그 축은 어떤 스크롤로도 링을 다 보일 수 없다:
          // 세지 않고 메모만 남긴다(가려짐 0은 offscreen·obscured가 따로 본다)
          const box = (who: string, cl: number, ct: number, cr: number, cb: number, x0: boolean, y0: boolean, padX = 0, padY = 0) => {
            const x = x0 && r.width + 2 * ext <= cr - cl - padX + 0.5;
            const y = y0 && r.height + 2 * ext <= cb - ct - padY + 0.5;
            if (x0 && !x) bigX = true;
            if (y0 && !y) bigY = true;
            if ((x0 && !x) || (y0 && !y)) info.notes.push(`링 자리보다 큰 요소(${who} 띠 ${Math.round(cr - cl - padX)}×${Math.round(cb - ct - padY)}): 그 축 링 잘림은 세지 않음`);
            const visW = Math.min(r.right, cr) - Math.max(r.left, cl);
            const visH = Math.min(r.bottom, cb) - Math.max(r.top, ct);
            if (visW < r.width / 2 || visH < r.height / 2) return;
            const d: string[] = [];
            if (x && cl - ring.l >= 1) d.push(`왼쪽 ${(cl - ring.l).toFixed(1)}`);
            if (x && ring.rt - cr >= 1) d.push(`오른쪽 ${(ring.rt - cr).toFixed(1)}`);
            if (y && ct - ring.t >= 1) d.push(`위 ${(ct - ring.t).toFixed(1)}`);
            if (y && ring.b - cb >= 1) d.push(`아래 ${(ring.b - cb).toFixed(1)}`);
            if (d.length && d.length < 4) cuts.push(`${who} ${d.join('·')}px`);
          };
          for (let a = c.parentElement; a && a !== document.documentElement; a = a.parentElement) {
            const acs = getComputedStyle(a);
            const cx = clips(acs, 'x');
            const cy = clips(acs, 'y');
            if (!cx && !cy) continue;
            const ar = a.getBoundingClientRect();
            const cl = ar.left + a.clientLeft;
            const ct = ar.top + a.clientTop;
            const sp = (k: string) => parseFloat(acs.getPropertyValue(k)) || 0;
            box(sel(a).split(' > ').pop()!, cl, ct, cl + a.clientWidth, ct + a.clientHeight, cx, cy, sp('scroll-padding-left') + sp('scroll-padding-right'), sp('scroll-padding-top') + sp('scroll-padding-bottom'));
          }
          box('뷰포트', 0, 0, document.documentElement.clientWidth, document.documentElement.clientHeight, !bigX, !bigY);
          if (cuts.length) info.problems.push({ kind: 'ring-cut', sc: '2.4.7', value: `링 일부가 잘림: ${[...new Set(cuts)].join(' | ')}` });
        }
        break;
      }
      // forced-colors에서 box-shadow는 그려지지 않는다(E-KO-25)
      if (!forced && !ancestor && cs.boxShadow !== 'none') {
        info.indicator = { on: c === el ? 'self' : sel(c), kind: 'box-shadow' };
        break;
      }
    }
    if (!info.indicator && !uaControls) info.problems.push({ kind: 'no-indicator', sc: '2.4.7', value: `outline·box-shadow 없음(focus-visible=${info.focusVisible})` });
    // 2.4.11: 포커스된 요소(숨긴 입력이면 label)가 다른 요소에 통째로 덮이거나 뷰포트 밖이면 실패
    const target = hidden ? (lab ?? el.parentElement ?? el) : el;
    const r = target.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const L = Math.max(r.left, 0);
    const R = Math.min(r.right, vw);
    const T = Math.max(r.top, 0);
    const B = Math.min(r.bottom, vh);
    if (R - L < 1 || B - T < 1) {
      info.problems.push({ kind: 'offscreen', sc: '2.4.11', value: `상자 ${r.left.toFixed(0)},${r.top.toFixed(0)} ${r.width.toFixed(0)}×${r.height.toFixed(0)}가 뷰포트(${vw}×${vh}) 밖` });
    } else {
      const ins = 2;
      const pts: [number, number][] = [
        [(L + R) / 2, (T + B) / 2],
        [L + ins, T + ins],
        [R - ins, T + ins],
        [L + ins, B - ins],
        [R - ins, B - ins],
      ];
      const covers: string[] = [];
      for (const [x, y] of pts) {
        const hit = document.elementFromPoint(x, y);
        if (!hit || hit === target || target.contains(hit) || hit.contains(target) || el.contains(hit)) continue;
        covers.push(sel(hit).split(' > ').slice(-2).join(' > '));
      }
      if (covers.length === pts.length) info.problems.push({ kind: 'obscured', sc: '2.4.11', value: `다섯 점 모두 덮임: ${[...new Set(covers)].join(' | ')}` });
      else if (covers.length) info.notes.push(`일부 덮임(${covers.length}/5): ${[...new Set(covers)].join(' | ')}`);
    }
    return info;
  };

  window.__vf = { sel, name, staticChecks, focusInfo, forcedStateCheck, modal: () => (modalEl() ? sel(modalEl()!) : null) };
}
