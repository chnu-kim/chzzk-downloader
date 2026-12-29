// 2차 점검 묶음(브라우저 안). installHelpers(page-checks.ts) 다음에 page.evaluate로 넣으면 window.__vf2에 붙는다.
// page-checks.ts처럼 직렬화되어 넘어가므로 바깥 변수·import를 쓰지 않는다(타입만). sel·name은 window.__vf의 것을 쓴다.
//
// 점검과 근거(WCAG 2.2, 1단계 결함 번호는 이 점검을 더하게 한 사례):
//   overlap        요소 겹침 — 상호작용 요소(중심·네 모서리)와 글자 줄이 관계없는 다른 요소의 칠(배경·테두리·그림·글자)에 덮인다.
//                  elementsFromPoint를 pointer-events를 잠시 모두 켠 채로 부른다(위치선처럼 pointer-events: none인 장식도 잡으려고).
//                  고정·sticky 줄 아래로 스크롤된 내용, 토스트, 대화상자 뒤 층은 여기서 세지 않는다(아래 sticky·toast가 본다)  1.4.10·1.3.2 (DF-06·DF-25)
//   sticky         고정 줄 가림 — (budget) 스크롤 영역에서 지금 붙어 있는 sticky·고정 줄을 뺀 내용 띠가 뷰포트 높이의 절반 미만,
//                  (cut) 위에 붙은 줄의 아랫변이 글자 줄을 가로질러 반쯤 가림, (reason) 막힌 동작(aria-disabled·disabled)의
//                  이유 문장(aria-describedby)이 화면 밖이거나 고정 줄에 덮임   1.4.10·2.4.11·3.3.2 (DF-X02·DF-31·DF-07)
//   toast          토스트 가림 — 토스트가 떠 있을 때 스크롤 영역을 끝까지 내려도 내용(상호작용 요소·글자)이 토스트 밑에 남는다  1.4.10 (DF-41)
//   clip           잘림 — 읽기 전용 칸의 값이 말줄임 없이 잘림, 글자 줄이 overflow: hidden/clip 조상이나 키보드로 스크롤할 수 없는
//                  스크롤 영역에 반쯤 잘림(말줄임·line-clamp는 의도)   1.4.4·1.4.10 (DF-59·DF-20)
//                  (clamp) 글자 크게·아주 크게에서 줄 제한이 없어야 하는 제목(rules.ts CLAMP_FREE)이 잘림   1.4.4 (DF-X06, T86.5·T30.2)
//   layout/shift-slot 불러오기 시작 전후로 상태 칸 다음 첫 요소의 윗변이 1px 넘게 움직임(장면 shift, DC-29 T29.1, DF-19)
//   text-inset     글자-테두리 여백 — 테두리가 보이는 상자 안 글자 줄이 테두리 안쪽 변에 닿거나 넘는다(여백 < 1px)  1.4.4·1.4.12 (DF-50·DF-X05·DF-05)
//                  tight: 글자를 품은 컨트롤(단추·summary·입력칸·Select)의 잉크와 테두리 안쪽 변 사이가 4px 미만(UI 개편 DC-86 86-2 [우리 값],
//                  DC-79 T79.2 [값을 찾는 방법])
//   settings       (UI 개편 M10, DC-74) section-shape: 설정 뿌리 바로 아래 절이 h2 하나 + 그 h2로 aria-labelledby된 그룹 하나가 아니거나,
//                  h2 없는 최상위 펼침이 있거나, 절 순서가 기대 목록과 다르거나, 네이버 로그인 정보 펼침 행이 하나가 아니거나 계정 그룹의
//                  마지막 행이 아니다. expander-depth: 펼침 안 펼침 깊이 > 2(details·aria-expanded 단추 모두)  1.3.1·2.4.6
//                  (UI 개편 M19a, DC-76 T76.7·T76.8) template-line: 파일 이름 규칙 행의 단추 묶음이 기대한 줄이 아니다(넓은 창 = 입력칸과 같은 줄,
//                  좁은 레이아웃 = 다음 줄), 같은 줄이면 단추 윗변 − 입력칸 윗변 > 4px·입력칸 폭 < 240px·단추 유무에 따른 행 높이 차 > 0.5px,
//                  감겼으면 묶음 왼쪽 변 ≠ 입력칸 왼쪽 변(±1px)  1.3.2·1.4.10
//                  (DC-78 T78.2·T78.3·T78.9) tier: 설정 그룹의 첫 단 라벨(머리 행 .row-head·그룹 펼침 행 머리)의 굵기·크기·왼쪽 x가 서로 다르거나
//                  굵기 < 600, 둘째 단(목록 항목) 라벨 굵기 = 첫 단 굵기, 목록(role=list)이 같은 그룹의 머리 라벨로 이름 붙지 않았거나 비었거나
//                  항목이 listitem이 아니다, 머리도 목록 항목도 아닌 라벨 행이 있다(DF-53)  1.3.1
//   nontext        비텍스트 대비 1.4.11 — 입력 칸 경계·라디오/체크/스위치 표시·아이콘만 있는 단추의 아이콘·진행 막대 트랙과 채움·
//                  떠 있는 층(토스트) 가장자리의 대비 < 3:1 (DF-81·DF-37·DF-X13). forced-colors에서도 같은 계산(강제된 시스템 색으로)
//   state          상태 구별 — 상태 속성(aria-invalid·aria-disabled·disabled·aria-pressed·aria-checked·checked·aria-selected·aria-current)을
//                  그 자리에서 잠깐 뒤집어 계산 스타일 서명이 같으면 실패(상태가 겉모습으로 구별되지 않음). forced에서 비활성은 경계
//                  (테두리·윤곽·면)도 달라져야 한다(Windows 고대비 관례: GrayText). 비활성 단추 안 컬러 글리프(글자색을 따르지 않음)
//                  1.4.1·1.4.11·4.1.2 (DF-04·DF-29·DF-77·DF-82·DF-13)
//   layout         (UI 개편 M4, DC-21·DC-24 추가) label-above: 카드 폼 행(.fieldrow) 라벨이 컨트롤 위가 아니다, choice-hang: 선택지 라벨 둘째 줄이
//                  첫 줄 시작 x에서 시작하지 않거나(매달린 들여쓰기) trailing 윗변이 라벨 첫 줄 윗변과 2px 넘게 다르다  1.3.2/1.4.10 (DF-78·DF-83)
//   state          (UI 개편 M4, DC-24) placeholder-like-disabled: forced에서 자리 표시(.skeleton)가 테두리 상자라 꺼진 컨트롤(GrayText)이나
//                  입력칸(CanvasText)으로 읽힌다(채운 면이어야 한다)  1.4.11 (I-28)
//   a11y           (UI 개편 M4, DC-24) busy: aria-busy="true" 영역 안에 제목(h2·h3)이 있다(불러오는 동안 구조를 숨긴다)  1.3.1·4.1.3
//   variant·align·link  단추 변형(층마다 채움 하나·줄 끝 묶음 한 변형)·줄 시작 링크 잉크와 테두리 단추 변이 열 정렬선에·링크는 상자 없이 16px 띄움
//                  (UI 개편 M2, DC-14·DC-15, 아래 variants 머리 주석) 1.3.1·1.3.2·1.4.1 (DF-30·DF-49·DF-51·DF-52)
import type { Finding } from './page-checks';

export interface Static2Result {
  findings: Finding[];
  examined: Record<string, number>;
  notes: string[];
}

/** 설정 구조 점검의 기대값(UI 개편 DC-74): 절 제목 순서와 쿠키 펼침 행 라벨, 그 행이 들어갈 절 제목 */
export interface SettingsShape {
  order: string[];
  cookie: string;
  account: string;
}

/** 불러오기 전후 비교용 행 위치(layout/load-shift). key = 행 라벨 글자(없으면 순번) */
export interface RowSnap {
  key: string;
  top: number;
  height: number;
  selector: string;
}

/** 2차 점검 입력. `dupVisible`: 화면에 한 번만 보여야 하는 문구(키 이름·정규식 원문, copy/dup-visible, UI 개편 M14) */
export interface Static2Opts {
  targets: string;
  /** 파일 이름 규칙 행의 단추 묶음이 입력칸과 같은 줄이어야 하는가(넓은 창 = true, 좁은 레이아웃 = false, DC-76 76-2) */
  templateSameLine?: boolean;
  regions?: { name: string; inside: string; outside: string; row?: string }[];
  dupVisible?: { key: string; source: string }[];
  settings?: SettingsShape;
}

export interface VF2 {
  run(opts: Static2Opts): Static2Result;
  rows(): RowSnap[];
}

/**
 * layout/load-shift(DC-24 24-2, T24.2): 응답을 잡아 둔 자리 표시 상태(before)와 놓은 뒤(after)의 설정 행을 라벨로 짝지어
 * 행 높이 차 > 2px 또는 윗변 차 > 1px이면 실패. 짝이 없는 행(생기거나 사라진 행)도 실패다(자리 표시가 행을 빼먹었다).
 * `exempt`(rules.ts LOAD_SHIFT_EXEMPT, 그 조건에서만): 높이가 늘어도 되는 행의 라벨. 그 행의 높이 차는 세지 않고, 그 아래 행의 윗변은
 * 그만큼 밀린 자리를 기대값으로 본다(DC-76 76-2: 단추가 감기는 좁은 레이아웃에서 기본값이 아닌 규칙을 불러오면 한 줄 늘어난다, T76.8).
 * 노드 쪽 순수 함수(직렬화하지 않는다)
 */
export function loadShift(before: RowSnap[], after: RowSnap[], exempt: string[] = []): Finding[] {
  const out: Finding[] = [];
  const a = new Map(after.map((r) => [r.key, r]));
  const b = new Map(before.map((r) => [r.key, r]));
  // 예외 행이 늘어난 만큼(그 행보다 아래 행에만) 윗변 기대값을 옮긴다
  const grow = before.flatMap((r) => {
    const x = a.get(r.key);
    return exempt.includes(r.key) && x ? [{ top: r.top, by: x.height - r.height }] : [];
  });
  for (const r of before) {
    const x = a.get(r.key);
    if (!x) {
      out.push({ check: 'layout', kind: 'load-shift', sc: '-', selector: r.selector, name: r.key, value: '불러온 뒤 이 행이 없다(자리 표시만 있던 행)' });
      continue;
    }
    const moved = grow.filter((g) => g.top < r.top - 0.5).reduce((n, g) => n + g.by, 0);
    const dh = exempt.includes(r.key) ? 0 : Math.abs(x.height - r.height);
    const dt = Math.abs(x.top - moved - r.top);
    if (dh > 2 || dt > 1) out.push({ check: 'layout', kind: 'load-shift', sc: '-', selector: x.selector, name: r.key, value: `불러오기 전 높이 ${r.height.toFixed(1)}·윗변 ${r.top.toFixed(1)} → 뒤 ${x.height.toFixed(1)}·${x.top.toFixed(1)}(차 ${dh.toFixed(1)}·${dt.toFixed(1)}px)` });
  }
  for (const r of after) if (!b.has(r.key)) out.push({ check: 'layout', kind: 'load-shift', sc: '-', selector: r.selector, name: r.key, value: '불러온 뒤 새로 생긴 행(자리 표시 때 없던 행)' });
  return out;
}

/** 상태 칸 다음 요소의 자리(UI 개편 M6, DC-29 T29.1) */
export interface SlotSnap {
  /** 상태 칸 높이 */
  slot: number;
  /** 칸 다음에 오는 첫 보이는 요소(칸 밖)의 문서 기준 윗변 */
  top: number;
  /** 그 요소 */
  selector: string;
}

/**
 * 페이지 안에서 돈다(직렬화, 바깥 이름을 쓰지 않는다). `slotSel` 칸 다음 첫 보이는 요소에 표시(data-vf-shift)를 남겨
 * 두 번째 부름이 같은 요소를 재게 한다. 칸이 없으면 null
 */
export function slotSnap(slotSel: string): SlotSnap | null {
  const slot = document.querySelector(slotSel);
  if (!slot) return null;
  let el = document.querySelector('[data-vf-shift]') as HTMLElement | null;
  if (!el) {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    w.currentNode = slot;
    let n: Node | null;
    while ((n = w.nextNode())) {
      const e = n as HTMLElement;
      if (slot.contains(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden') {
        el = e;
        break;
      }
    }
    if (!el) return null;
    el.setAttribute('data-vf-shift', '');
  }
  const scrollTop = document.scrollingElement?.scrollTop ?? 0;
  const desc = (e: Element) => e.tagName.toLowerCase() + (e.id ? `#${e.id}` : '') + [...e.classList].filter((c) => !c.startsWith('svelte-')).map((c) => `.${c}`).join('');
  return { slot: slot.getBoundingClientRect().height, top: el.getBoundingClientRect().top + scrollTop, selector: `${desc(el.parentElement ?? el)} > ${desc(el)}` };
}

/**
 * 상태 칸 밀림(T29.1): 칸 다음 첫 요소의 윗변이 1px 넘게 움직이면 실패. 칸이 사라졌거나(전후 어느 쪽이든) 다음 요소를 못 찾아도 실패다.
 * 노드 쪽 순수 함수
 */
export function shiftSlot(before: SlotSnap | null, after: SlotSnap | null, slotSel: string): Finding[] {
  if (!before || !after) {
    return [{ check: 'layout', kind: 'shift-slot', sc: '-', selector: slotSel, name: '', value: `상태 칸 또는 그 다음 요소가 없다(전 ${before ? '있음' : '없음'} · 뒤 ${after ? '있음' : '없음'})` }];
  }
  const dy = Math.abs(after.top - before.top);
  if (dy <= 1) return [];
  return [{ check: 'layout', kind: 'shift-slot', sc: '-', selector: after.selector, name: '', value: `불러오기 시작 전후로 상태 칸 아래 첫 요소가 ${dy.toFixed(1)}px 움직였다(칸 높이 ${before.slot.toFixed(1)} → ${after.slot.toFixed(1)})` }];
}

/**
 * 줄 제한 없는 제목(T86.5·T30.2, `clip/clamp`): 글자 크게·아주 크게(data-text-scale)에서 `sels` 요소가 줄 수 제한·말줄임으로
 * 잘리면 실패. 기본 배율은 2줄 제한이 규칙이라 보지 않는다. 페이지 안에서 돈다(window.__vf 필요)
 */
export function clampFree(sels: string[]): { findings: Finding[]; examined: number } {
  const findings: Finding[] = [];
  if (!document.documentElement.hasAttribute('data-text-scale')) return { findings, examined: 0 };
  let examined = 0;
  for (const el of document.querySelectorAll<HTMLElement>(sels.join(', '))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    examined++;
    const cs = getComputedStyle(el);
    const clamp = cs.getPropertyValue('-webkit-line-clamp');
    const cutY = el.scrollHeight > el.clientHeight + 1;
    const cutX = el.scrollWidth > el.clientWidth + 1 && cs.textOverflow === 'ellipsis';
    if (cutY || cutX) {
      findings.push({
        check: 'clip',
        kind: 'clamp',
        sc: '1.4.4',
        selector: window.__vf.sel(el),
        name: window.__vf.name(el).slice(0, 30),
        value: `글자를 키운 배율에서 제목이 잘렸다(line-clamp ${clamp || 'none'}, 세로 ${el.scrollHeight}/${el.clientHeight}, 가로 ${el.scrollWidth}/${el.clientWidth})`,
      });
    }
  }
  return { findings, examined };
}

declare global {
  interface Window {
    __vf2: VF2;
  }
}

export function installHelpers2(): void {
  const vf = window.__vf;
  const sel = (el: Element) => vf.sel(el);
  const short = (el: Element) => sel(el).split(' > ').slice(-2).join(' > ');
  const name = (el: Element) => vf.name(el).slice(0, 30);
  const shown = (el: Element): boolean => {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    return el.checkVisibility({ visibilityProperty: true, opacityProperty: true } as CheckVisibilityOptions);
  };
  const srOnly = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width <= 2 || r.height <= 2 || cs.clip.startsWith('rect') || (cs.clipPath !== 'none' && cs.clipPath !== '');
  };
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const cache = new Map<string, number[]>();
  const rgba = (c: string): number[] => {
    const hit = cache.get(c);
    if (hit) return hit;
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = c;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    const v = [d[0], d[1], d[2], d[3] / 255];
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
  /** 반투명 색을 뒤 색 위에 합친다 */
  const over = (fg: number[], bg: number[]) => (fg[3] >= 0.999 ? fg : [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1));
  const hex = (c: number[]) => `#${c.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
  const forced = matchMedia('(forced-colors: active)').matches;
  const systemColor = (kw: string) => {
    const d = document.createElement('div');
    d.style.cssText = `forced-color-adjust:none;color:${kw};position:absolute;left:-9999px`;
    document.body.append(d);
    const c = getComputedStyle(d).color;
    d.remove();
    return rgba(c);
  };
  const canvasColor = systemColor('Canvas');
  /** 조상으로 올라가며 배경을 겹쳐 실제로 보이는 뒤 색을 만든다(반투명 면은 섞는다) */
  const backdrop = (el: Element | null): number[] => {
    const layers: number[][] = [];
    for (let e = el; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c[3] > 0.01) layers.push(c);
      if (c[3] >= 0.999) break;
    }
    let acc = canvasColor;
    for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc);
    return acc;
  };
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const inViewport = (r: DOMRect) => r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh;
  const modalEl = (): Element | null => {
    const ms = [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].filter((m) => shown(m));
    return ms.length ? ms[ms.length - 1] : null;
  };
  const modal = modalEl();
  /** 대화상자가 열려 있으면 그 밖(뒤 층)은 보지 않는다 */
  const behindModal = (el: Element) => !!modal && !modal.contains(el);
  const posLayer = (el: Element): { el: Element; pos: string } | null => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const p = getComputedStyle(e).position;
      if (p === 'fixed' || p === 'sticky') return { el: e, pos: p };
    }
    return null;
  };
  /** 고정 "줄": sticky이거나, 뷰포트 높이 절반 미만인 fixed(머리·바닥 줄·토스트 줄). 뷰포트 전체를 덮는 fixed 층(덮개·전체 화면)은 줄이 아니다 */
  const barOf = (el: Element): Element | null => {
    const l = posLayer(el);
    if (!l) return null;
    if (l.pos === 'sticky') return l.el;
    const r = l.el.getBoundingClientRect();
    return r.height < vh * 0.5 ? l.el : null;
  };
  const isToast = (el: Element) => !!el.closest('.notice-toast, .toaster');
  const textNodes = (root: Element): Text[] => {
    const out: Text[] = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      if (!t.textContent?.trim()) continue;
      const p = t.parentElement;
      if (!p || p.closest('script, style, noscript, svg')) continue;
      out.push(t as Text);
    }
    return out;
  };
  const lineRects = (t: Text): DOMRect[] => {
    const rg = document.createRange();
    rg.selectNodeContents(t);
    return [...rg.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
  };
  /** 보이는 글자 노드(부모가 보이고 sr-only가 아님)와 그 줄 상자 */
  const visibleText = (): { t: Text; p: Element; rects: DOMRect[] }[] => {
    const out: { t: Text; p: Element; rects: DOMRect[] }[] = [];
    const ok = new Map<Element, boolean>();
    for (const t of textNodes(document.body)) {
      const p = t.parentElement!;
      let v = ok.get(p);
      if (v === undefined) {
        v = shown(p) && !srOnly(p) && rgba(getComputedStyle(p).color)[3] > 0.1;
        ok.set(p, v);
      }
      if (!v) continue;
      const rects = lineRects(t);
      if (rects.length) out.push({ t, p, rects });
    }
    return out;
  };

  // ───────── 칠(paint) 판정과 덮임 ─────────
  /** 가상 요소가 (x, y)에 칠하는가. absolute·fixed면 top·left·right·bottom·width·height로 상자를 세워 면·테두리 띠만 본다.
   *  흐름 안 가상 요소는 상자를 알 수 없어 주인 상자 전체로 근사한다 */
  const pseudoPaints = (el: Element, x: number, y: number) =>
    ['::before', '::after'].some((ps) => {
      const c = getComputedStyle(el, ps);
      if (c.content === 'none' || c.content === 'normal') return false;
      const bw = [c.borderTopWidth, c.borderRightWidth, c.borderBottomWidth, c.borderLeftWidth].map((v) => parseFloat(v) || 0);
      const bOn = [c.borderTopStyle, c.borderRightStyle, c.borderBottomStyle, c.borderLeftStyle].map((st, i) => bw[i] > 0 && st !== 'none' && st !== 'hidden') ;
      const fillOn = rgba(c.backgroundColor)[3] > 0.05 || c.backgroundImage !== 'none';
      const textOn = c.content.replace(/["']/g, '').trim() !== '';
      if (!fillOn && !bOn.some(Boolean) && !textOn) return false;
      const host = el.getBoundingClientRect();
      let box = host;
      if (c.position === 'absolute' || c.position === 'fixed') {
        const base = c.position === 'fixed' ? new DOMRect(0, 0, vw, vh) : host;
        const px = (v: string) => (v === 'auto' ? null : parseFloat(v));
        const [t, r, b, l, w, h] = [px(c.top), px(c.right), px(c.bottom), px(c.left), px(c.width), px(c.height)];
        const left = l != null ? base.left + l : r != null && w != null ? base.right - r - w : base.left;
        const right = r != null ? base.right - r : w != null ? left + w : base.right;
        const top = t != null ? base.top + t : b != null && h != null ? base.bottom - b - h : base.top;
        const bottom = b != null ? base.bottom - b : h != null ? top + h : base.bottom;
        box = new DOMRect(left, top, right - left, bottom - top);
      }
      if (x < box.left || x > box.right || y < box.top || y > box.bottom) return false;
      if (fillOn || textOn) return true;
      return (bOn[0] && y - box.top <= bw[0] + 0.5) || (bOn[2] && box.bottom - y <= bw[2] + 0.5) || (bOn[3] && x - box.left <= bw[3] + 0.5) || (bOn[1] && box.right - x <= bw[1] + 0.5);
    });
  /** E가 (x, y)에 무언가를 칠하는가: 면·배경 그림·테두리 띠·그림 요소·자기 글자·가상 요소 */
  const paintsAt = (e: Element, x: number, y: number): boolean => {
    const tag = e.tagName.toLowerCase();
    if (e instanceof SVGElement || ['img', 'video', 'canvas', 'input', 'select', 'textarea', 'iframe'].includes(tag)) return true;
    const cs = getComputedStyle(e);
    if (rgba(cs.backgroundColor)[3] > 0.05 || cs.backgroundImage !== 'none') return true;
    const r = e.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return pseudoPaints(e, x, y);
    const side = (w: string, st: string, c: string) => parseFloat(w) > 0 && st !== 'none' && st !== 'hidden' && rgba(c)[3] > 0.05;
    if (side(cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor) && y - r.top <= parseFloat(cs.borderTopWidth) + 0.5) return true;
    if (side(cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor) && r.bottom - y <= parseFloat(cs.borderBottomWidth) + 0.5) return true;
    if (side(cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor) && x - r.left <= parseFloat(cs.borderLeftWidth) + 0.5) return true;
    if (side(cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor) && r.right - x <= parseFloat(cs.borderRightWidth) + 0.5) return true;
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.textContent?.trim()) continue;
      for (const lr of lineRects(n as Text)) if (x >= lr.left && x <= lr.right && y >= lr.top && y <= lr.bottom) return true;
    }
    return pseudoPaints(e, x, y);
  };
  /** (x, y)에서 target 위에 칠해진 관계없는 요소(없으면 null). target의 자손·조상은 관계있는 것으로 본다 */
  const coverAt = (target: Element, x: number, y: number): Element | null => {
    if (x < 0 || y < 0 || x >= vw || y >= vh) return null;
    for (const e of document.elementsFromPoint(x, y)) {
      if (e === target || target.contains(e) || e.contains(target)) return null;
      if (paintsAt(e, x, y)) return e;
    }
    return null;
  };
  const withHitTesting = <T,>(fn: () => T): T => {
    const st = document.createElement('style');
    st.textContent = '*, *::before, *::after { pointer-events: auto !important; }';
    document.head.append(st);
    try {
      return fn();
    } finally {
      st.remove();
    }
  };

  /** 요소가 실제로 보일 수 있는 영역: 뷰포트 ∩ 자르는 조상(자기 포함, fixed 조상에서 멈춤)의 상자 */
  const visibleRect = (el: Element): DOMRect | null => {
    let l = 0, t = 0, r = vw, b = vh;
    for (let a: Element | null = el; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (a !== document.body && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')) {
        const ar = a.getBoundingClientRect();
        if (cs.overflowX !== 'visible') { l = Math.max(l, ar.left); r = Math.min(r, ar.right); }
        if (cs.overflowY !== 'visible') { t = Math.max(t, ar.top); b = Math.min(b, ar.bottom); }
      }
      if (cs.position === 'fixed') break;
    }
    return r - l > 1 && b - t > 1 ? new DOMRect(l, t, r - l, b - t) : null;
  };
  const clampTo = (q: DOMRect, v: DOMRect): DOMRect | null => {
    const l = Math.max(q.left, v.left), r = Math.min(q.right, v.right), t = Math.max(q.top, v.top), b = Math.min(q.bottom, v.bottom);
    return r - l > 1 && b - t > 1 ? new DOMRect(l, t, r - l, b - t) : null;
  };

  // ───────── 반투명 덮개 막(DC-32) ─────────
  /** 뷰포트를 덮는 고정 층이 반투명 면(막)이면 그 면 색(알파 포함), 불투명이거나 면이 없으면 null */
  const scrimOf = (layer: Element): number[] | null => {
    const c = rgba(getComputedStyle(layer).backgroundColor);
    return c[3] > 0.05 && c[3] < 0.999 ? c : null;
  };
  /** 막(scrim)을 지난 아래 글자 줄의 대비: 글자색·뒤 색에 막을 덮어 잰다 */
  const underScrim = (p: Element, scrim: number[]): number => {
    const bg = backdrop(p);
    const fg = over(rgba(getComputedStyle(p).color), bg);
    return ratio(over(scrim, fg), over(scrim, bg));
  };

  // ───────── overlap ─────────
  const overlap = (out: Static2Result, targets: string, texts: { t: Text; p: Element; rects: DOMRect[] }[]) => {
    let n = 0;
    const seen = new Set<Element>();
    // 줄·토스트·대화상자 뒤는 따로 본다. 덮은 쪽이 고정 줄이고 대상은 그 줄 밖이면 스크롤 상태이므로 여기서 세지 않는다
    const overlayOf = (e: Element) => {
      const l = posLayer(e);
      if (!l || l.pos !== 'fixed') return null;
      const r = l.el.getBoundingClientRect();
      return r.width * r.height >= vw * vh * 0.8 ? l.el : null;
    };
    const relevant = (target: Element, cov: Element) => {
      if (isToast(cov) && !isToast(target)) return false;
      // 사용자가 연 메뉴(role=menu)가 아래 행을 덮는 것은 떠 있는 층의 뜻이다(Esc·바깥 누름으로 닫히면 돌아온다, 1.4.13).
      // 메뉴 안끼리만 본다. 메뉴 쪽 가림은 menu/covered가 본다(UI 개편 M9b, M17h가 같은 제외를 따로 넣었던 것을 하나로 합침)
      const menu = cov.closest('[role="menu"]');
      if (menu && !menu.contains(target)) return false;
      const bar = barOf(cov);
      if (bar && !bar.contains(target)) return false;
      return true;
    };
    for (const raw of document.querySelectorAll(targets)) {
      let el: Element | null = raw;
      if ((raw as HTMLButtonElement).disabled || raw.closest('[inert]')) continue;
      if (!shown(raw) || srOnly(raw)) {
        el = (raw as HTMLInputElement).labels?.[0] ?? raw.closest('label');
        if (!el || !shown(el)) continue;
      }
      if (seen.has(el) || behindModal(el)) continue;
      seen.add(el);
      const vr = visibleRect(el);
      const r0 = el.getBoundingClientRect();
      const r = vr ? clampTo(r0, vr) : null;
      // 자르는 조상 밖으로 일부라도 밀린 것은 스크롤 상태다: 통째로 보이는 것만 잰다
      if (!r || r.width < r0.width - 1 || r.height < r0.height - 1 || r.width < 4 || r.height < 4) continue;
      n++;
      const i = 2;
      const pts: [number, number][] = [
        [(r.left + r.right) / 2, (r.top + r.bottom) / 2],
        [r.left + i, r.top + i],
        [r.right - i, r.top + i],
        [r.left + i, r.bottom - i],
        [r.right - i, r.bottom - i],
      ];
      const covs: Element[] = [];
      let center = false;
      pts.forEach(([x, y], k) => {
        const c = coverAt(el!, x, y);
        if (c && relevant(el!, c)) {
          covs.push(c);
          if (k === 0) center = true;
        }
      });
      const allOverlay = covs.length === pts.length && covs.every((c) => overlayOf(c));
      if (!allOverlay && (center || covs.length >= 2)) {
        out.findings.push({ check: 'overlap', kind: 'control-covered', sc: '1.4.10/2.5.8', selector: sel(el), name: name(el), value: `${covs.length}/5점이 덮임: ${[...new Set(covs.map(short))].join(' | ')}` });
      }
    }
    // 위치 지정(absolute·fixed)으로 칠하는 요소: 면·테두리·그림이 있는 것
    const painters: { el: Element; r: DOMRect }[] = [];
    for (const e of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(e);
      if (cs.position !== 'absolute' && cs.position !== 'fixed') continue;
      if (!shown(e)) continue;
      if (!(rgba(cs.backgroundColor)[3] > 0.05 || cs.backgroundImage !== 'none' || e instanceof SVGElement || bordered(e).some(Boolean))) continue;
      painters.push({ el: e, r: e.getBoundingClientRect() });
    }
    // 글자 줄: 줄마다 세 높이(25·50·75%) × 6px 간격 표본 + 겹치는 위치 지정 요소의 겹친 칸 가운데. 덮인 표본이 하나라도 있으면 그 줄은 겹침
    const reported = new Set<Element>();
    for (const { p, rects } of texts) {
      if (behindModal(p) || reported.has(p) || p.closest('[inert]')) continue;
      const vr = visibleRect(p);
      for (const lr0 of rects) {
        const lr = vr ? clampTo(lr0, vr) : null;
        if (!lr) continue;
        // 스크롤 영역 위·아래 가장자리에 일부만 남은 줄은 스크롤 상태다(위 컨트롤의 "통째로 보이는 것만"과 같은 까닭, UI 개편 M4b).
        // 남은 얇은 띠에 표본을 몰면 줄 간격이 촘촘한 줄의 글자 상자(content area)가 다음 줄과 겹친 자리만 재게 된다.
        // 고정 줄 밑을 지나는 줄은 자르는 조상이 아니라 덮는 요소라 여기서 빠지지 않는다(그대로 잰다)
        if (lr.height < lr0.height - 1) continue;
        n++;
        const covs = new Map<Element, number>();
        let total = 0;
        const pts: [number, number][] = [];
        for (const fy of [0.25, 0.5, 0.75]) {
          const y = lr.top + lr.height * fy;
          for (let x = lr.left + 1; x <= lr.right - 1; x += 6) pts.push([x, y]);
        }
        // 격자 사이로 빠지는 가는 칠(위치선 2~3px 등): 줄과 겹치는 위치 지정 요소마다 겹친 칸의 가운데를 더 잰다
        for (const q of painters) {
          if (q.el === p || q.el.contains(p) || p.contains(q.el)) continue;
          const l = Math.max(lr.left, q.r.left), r = Math.min(lr.right, q.r.right), t = Math.max(lr.top, q.r.top), b = Math.min(lr.bottom, q.r.bottom);
          const t2 = Math.max(t, lr.top + lr.height * 0.2), b2 = Math.min(b, lr.bottom - lr.height * 0.2);
          if (r - l > 0.5 && b2 - t2 > 0.5) pts.push([(l + r) / 2, (t2 + b2) / 2]);
        }
        for (const [x, y] of pts) {
          total++;
          const c = coverAt(p, x, y);
          if (c && relevant(p, c)) covs.set(c, (covs.get(c) ?? 0) + 1);
        }
        if (!covs.size) continue;
        const k = [...covs.values()].reduce((a, b) => a + b, 0);
        if (k === total && [...covs.keys()].every((c) => overlayOf(c))) {
          // 허용 ⑧: 뷰포트를 덮는 불투명 덮개가 통째로 덮은 글자는 의도한 덮개다.
          // 허용 ⑨(DC-32 T32.2): 반투명 막 아래 글자 줄을 막·덮개 자식(알약·점선)이 덮었으면, 그 줄이 막을 지나 2:1 이하일 때만 허용한다
          const layer = overlayOf([...covs.keys()][0])!;
          const scrim = scrimOf(layer);
          if (!scrim) continue;
          const u = underScrim(p, scrim);
          if (u <= 2) continue;
          reported.add(p);
          out.findings.push({ check: 'overlap', kind: 'text-covered', sc: '1.4.10/1.3.2', selector: sel(p), name: name(p), value: `반투명 막 아래 글자 줄이 막을 지나 ${u.toFixed(2)}:1(2:1 초과, 허용 ⑨ 밖): ${[...covs.keys()].map(short).join(' | ')}` });
          break;
        }
        reported.add(p);
        out.findings.push({
          check: 'overlap',
          kind: 'text-covered',
          sc: '1.4.10/1.3.2',
          selector: sel(p),
          name: name(p),
          value: `글자 줄 표본 ${k}/${total}이 덮임: ${[...covs.keys()].map(short).join(' | ')}`,
        });
        break;
      }
    }
    out.examined.overlap = n;
  };

  // ───────── sticky ─────────
  const scrollers = (): Element[] => {
    const out: Element[] = [];
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (!(cs.overflowY === 'auto' || cs.overflowY === 'scroll')) continue;
      if (!shown(el) || el.clientHeight < vh * 0.25) continue;
      // 토스트 묶음(넘칠 때만 스크롤, 높이 상한 B)은 내용 스크롤 영역이 아니다: toast/* 점검이 본다(DC-60 ⑭)
      if (el.closest('.toaster')) continue;
      // 업데이트 배너 자리도 같은 ⑭ 상한(넘칠 때만 스크롤, MV1 visual-1)이라 내용 스크롤 영역이 아니다: 상한·포커스는 e2e/card.spec.ts가 잰다
      if (el.matches('[data-banner-slot][data-overflow]')) continue;
      out.push(el);
    }
    out.push(document.scrollingElement ?? document.documentElement);
    return out;
  };
  const sticky = (out: Static2Result, texts: { t: Text; p: Element; rects: DOMRect[] }[]) => {
    let n = 0;
    // 붙어 있는 줄: 뷰포트 안의 sticky·fixed 줄 중 화면 위쪽 절반에 붙은 것(top)과 아래쪽 절반에 붙은 것(bottom)
    const bars: { el: Element; r: DOMRect; edge: 'top' | 'bottom' }[] = [];
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'sticky' && cs.position !== 'fixed') continue;
      if (!shown(el) || behindModal(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 8 || r.width < vw * 0.4 || r.height >= vh * 0.5 || !inViewport(r)) continue;
      if (isToast(el)) continue;
      // 바탕이 비치는 fixed 틀(예: 토스트 줄 껍데기)은 가리지 않는다
      if (rgba(cs.backgroundColor)[3] < 0.05 && cs.backgroundImage === 'none') continue;
      // sticky가 지금 실제로 붙어 있는지: 스크롤 부모의 위·아래 변(± 줄 사이 여백)에 닿아 있을 때만
      bars.push({ el, r, edge: (r.top + r.bottom) / 2 < vh / 2 ? 'top' : 'bottom' });
    }
    // (budget) 대화상자가 열려 있으면 대화상자 안의 스크롤 영역만
    const root = modal ?? document.body;
    for (const s of scrollers()) {
      if (s !== document.scrollingElement && !root.contains(s)) continue;
      const isDoc = s === document.scrollingElement || s === document.documentElement;
      let sr = isDoc ? new DOMRect(0, 0, vw, vh) : s.getBoundingClientRect();
      if (!isDoc && s.scrollHeight <= s.clientHeight + 1) continue;
      // 바깥 스크롤 영역이 아직 더 내려가면, 안쪽 영역은 그만큼 위로 올라와 띠가 넓어진다(머리째 스크롤하는 좁은 편집 화면의 .stage:
      // 머리가 낮아져 .stage 윗부분이 뷰포트에 걸려도 사용자는 바깥을 내려 띠를 넓힌다). 바깥을 끝까지 내린 자리에서 잰다
      if (!isDoc && (sr.top >= vh || sr.bottom <= 0)) continue;
      let shift = 0;
      if (!isDoc) {
        for (let a = s.parentElement; a; a = a.parentElement) {
          const root = a === document.scrollingElement || a === document.documentElement;
          const acs = getComputedStyle(a);
          if (!root && !(acs.overflowY === 'auto' || acs.overflowY === 'scroll')) continue;
          const rem = a.scrollHeight - a.clientHeight - a.scrollTop;
          if (rem >= 1) {
            const aTop = root ? 0 : Math.max(a.getBoundingClientRect().top, 0);
            shift = Math.min(rem, Math.max(0, sr.top - aTop));
            break;
          }
          if (root) break;
        }
        if (shift > 0) sr = new DOMRect(sr.x, sr.y - shift, sr.width, sr.height);
      }
      // 뷰포트 밖(바깥 스크롤 영역을 내려야 보이는) 안쪽 스크롤 영역은 지금 띠가 없다: 바깥 영역을 스크롤해 닿는다(아주 크게 320 편집 화면의 .stage)
      if (isDoc && (document.scrollingElement?.scrollHeight ?? 0) <= vh + 1) continue;
      n++;
      let top = Math.max(sr.top, 0);
      let bottom = Math.min(sr.bottom, vh);
      const used: string[] = [];
      if (shift > 0) used.push(`바깥 스크롤 ${Math.round(shift)}px 뒤`);
      for (const b0 of bars) {
        // 안쪽 영역에 붙은 줄은 영역과 함께 올라온다
        const b = shift > 0 && s.contains(b0.el) ? { ...b0, r: new DOMRect(b0.r.x, b0.r.y - shift, b0.r.width, b0.r.height) } : b0;
        if (b.r.right < sr.left + 8 || b.r.left > sr.right - 8) continue;
        if (!isDoc && !s.contains(b.el) && getComputedStyle(b.el).position === 'sticky') continue;
        if (b.edge === 'top' && b.r.top <= top + 24 && b.r.bottom > top) {
          top = b.r.bottom;
          used.push(`위 ${short(b.el)} ${Math.round(b.r.height)}px`);
        } else if (b.edge === 'bottom' && b.r.bottom >= bottom - 24 && b.r.top < bottom) {
          bottom = b.r.top;
          used.push(`아래 ${short(b.el)} ${Math.round(b.r.height)}px`);
        }
      }
      const band = bottom - top;
      if (band < vh * 0.5) {
        out.findings.push({ check: 'sticky', kind: 'budget', sc: '1.4.10', selector: isDoc ? 'document' : sel(s), name: '', value: `내용 띠 ${Math.round(band)}px < 뷰포트 높이 ${vh}의 절반(머리 ${Math.round(Math.max(sr.top, 0))}px${used.length ? ', ' + used.join(', ') : ''})` });
      }
    }
    // (cut) 위에 붙은 줄의 아랫변이 글자 줄을 가로지른다(글자 위쪽이 줄 밑으로 들어가 반쯤 보임)
    const topBars = bars.filter((b) => b.edge === 'top');
    const cutDone = new Set<Element>();
    for (const { p, rects } of texts) {
      if (behindModal(p) || cutDone.has(p)) continue;
      for (const b of topBars) {
        if (b.el.contains(p)) continue;
        const edge = b.r.bottom;
        const lr = rects.find((q) => q.top < edge - 2 && q.bottom > edge + 2 && q.right > b.r.left && q.left < b.r.right);
        if (!lr) continue;
        // 실제로 줄이 그 위를 덮는가(줄 아래에 깔린 글자)
        const x = Math.min(Math.max((lr.left + lr.right) / 2, b.r.left + 1), b.r.right - 1);
        const c = withHitTesting(() => coverAt(p, x, (lr.top + edge) / 2));
        if (!c || !b.el.contains(c) && c !== b.el) continue;
        cutDone.add(p);
        out.findings.push({ check: 'sticky', kind: 'cut', sc: '1.4.10', selector: sel(p), name: name(p), value: `글자 줄 ${Math.round(lr.top)}~${Math.round(lr.bottom)}을 위 고정 줄 ${short(b.el)}의 아랫변 ${Math.round(edge)}이 가로지름` });
        break;
      }
    }
    // (cut-edge) 스크롤 영역의 위끝(띠 위끝)이 글자 줄을 가로지르고, 그 위로 잘린 반쪽 자리에 영역 밖의 고정 막대(툴바처럼 흐름 안에서
    // 스크롤하지 않는 머리)가 칠해져 있다: 글자 가운데가 막대 밑에서 잘린 줄(MG2 덧붙임, 320×231 x-after-done-mac의 주소 칸 라벨).
    // 위의 cut은 sticky·fixed 줄만 보아 흐름 안 툴바 밑을 놓쳤다. 문서 자체 스크롤(위에 막대 없음)은 보지 않는다.
    // 대상은 지금 포커스의 이름·설명 글(label·aria-labelledby·aria-describedby)만이다: 아무 스크롤 자리에서나 영역 끝은 어떤 글줄을 자르기
    // 마련이고(사용자가 둔 자리), 앱이 포커스와 함께 맞춘 자리에서 그 포커스의 라벨이 반쯤 잘린 것만 깨진 화면이다(전체 실행에서 넓게 보면 256건이 임의 스크롤 자리였다)
    const af = modal && !modal.contains(document.activeElement) ? null : document.activeElement;
    const own: Element[] = [];
    if (af && af !== document.body) {
      for (const l of (af as HTMLInputElement).labels ?? []) own.push(l);
      for (const a of ['aria-labelledby', 'aria-describedby'])
        for (const id of (af.getAttribute(a) ?? '').split(/\s+/)) {
          const e = id ? document.getElementById(id) : null;
          if (e) own.push(e);
        }
    }
    for (const s of own.length ? scrollers() : []) {
      if (s === document.scrollingElement || s === document.documentElement || behindModal(s)) continue;
      if (modal && !modal.contains(s)) continue;
      const sr = s.getBoundingClientRect();
      const edge = sr.top + s.clientTop;
      if (edge < 2 || edge >= vh - 2) continue;
      for (const { p, rects } of texts) {
        if (cutDone.has(p) || !s.contains(p) || behindModal(p) || !own.some((o) => o.contains(p))) continue;
        const lr = rects.find((q) => q.top < edge - 2 && q.bottom > edge + 2 && q.right > sr.left && q.left < sr.right);
        if (!lr) continue;
        const x = Math.min(Math.max((lr.left + lr.right) / 2, sr.left + 1), sr.right - 1);
        const c = withHitTesting(() => coverAt(p, x, (lr.top + edge) / 2));
        if (!c || s.contains(c)) continue;
        cutDone.add(p);
        out.findings.push({ check: 'sticky', kind: 'cut-edge', sc: '1.4.10', selector: sel(p), name: name(p), value: `글자 줄 ${Math.round(lr.top)}~${Math.round(lr.bottom)}을 스크롤 영역 ${short(s)}의 위끝 ${Math.round(edge)}이 가로지름(위는 ${short(c)})` });
      }
    }
    // (reason) 막힌 동작의 이유: aria-describedby 대상(숨긴 대상이면 같은 글의 보이는 쌍둥이)이 화면 안에서 안 덮인 채 보여야 한다
    // 못 고르는 선택지를 품은 Select(f6 목록 제목 줄, 이유 한 줄이 Select의 설명, F6-M4 AC-F6-16)도 막힌 조작으로 센다
    for (const ctl of document.querySelectorAll('[aria-disabled="true"][aria-describedby], button:disabled[aria-describedby], select[aria-describedby]:has(option:disabled), [role="combobox"][aria-describedby]:has([data-off])')) {
      if (!shown(ctl) || behindModal(ctl)) continue;
      const cr = ctl.getBoundingClientRect();
      // 조작도 이유와 같은 잣대로 본다: 가운데가 화면 안일 때만 "보이는 막힌 조작"이다. 화면 끝에 테두리 몇 px만 걸친 단추(라벨이 안 보임)는
      // 사람이 막힌 단추로 읽지 못한다(f7 F7-M3 표본: 바닥 줄이 고정되지 않는 320×256에서 이름 칸 포커스의 쉼 자리, 바닥 줄 첫 단추 윗변 8px)
      if (!inViewport(cr)) continue;
      const ccx = (cr.left + cr.right) / 2;
      const ccy = (cr.top + cr.bottom) / 2;
      if (ccy < 0 || ccy > vh || ccx < 0 || ccx > vw) continue;
      const ids = (ctl.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      for (const id of ids) {
        const d = document.getElementById(id);
        if (!d) continue;
        const text = (d.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        n++;
        const norm = (s: string | null) => (s ?? '').replace(/\s+/g, '');
        const want = norm(text);
        // 숨긴 이유 글(aria-describedby 전용 사본)의 보이는 쌍둥이: 그 글을 품은 가장 작은 보이는 요소(Notice는 제목·도움말 단추 글이 더 붙는다).
        // 통째로 품은 것이 없으면 앞 12글자(제목)를 품은 것
        const holds = (key: string) => [...document.querySelectorAll('body *')].filter((e) => e !== d && !d.contains(e) && !e.contains(d) && norm(e.textContent).includes(key) && shown(e) && !srOnly(e));
        let twins = holds(want);
        if (!twins.length) twins = holds(want.slice(0, 12));
        const cands: Element[] = shown(d) && !srOnly(d) ? [d] : twins.filter((e) => !twins.some((o) => o !== e && e.contains(o)));
        const where: string[] = [];
        const visible = cands.some((e) => {
          const r = e.getBoundingClientRect();
          const cxp = (r.left + r.right) / 2;
          const cyp = (r.top + r.bottom) / 2;
          if (cyp < 0 || cyp > vh || cxp < 0 || cxp > vw) {
            where.push(`${short(e)} 화면 밖(y ${Math.round(r.top)})`);
            return false;
          }
          const c = withHitTesting(() => coverAt(e, cxp, cyp));
          if (c) {
            where.push(`${short(e)}이 ${short(c)}에 덮임`);
            return false;
          }
          return true;
        });
        // 개정 17(decisions.md) 예외: 이유 글·막힌 컨트롤과 지금 키보드 포커스(컨트롤 밖, 화면 안)가 포커스의 스크롤 영역 보이는 높이
        // (scroll-padding 뺌, 링 자리 포함)에 함께 들어가지 않으면 포커스가 이긴다(2.4.11). 이유는 aria-describedby로 낭독된다. 세지 않고 메모만
        if (!visible) {
          const fe = document.activeElement;
          const fr = fe && fe !== document.body && fe !== ctl && !ctl.contains(fe) && fe.matches(':focus-visible') ? fe.getBoundingClientRect() : null;
          if (fr && inViewport(fr)) {
            let sp: Element | null = fe!.parentElement;
            while (sp && !(/(auto|scroll)/.test(getComputedStyle(sp).overflowY) && sp.scrollHeight > sp.clientHeight)) sp = sp.parentElement;
            const scs = sp ? getComputedStyle(sp) : null;
            const bandH = sp ? sp.clientHeight - (parseFloat(scs!.scrollPaddingTop) || 0) - (parseFloat(scs!.scrollPaddingBottom) || 0) : vh;
            const dr = (cands[0] ?? d).getBoundingClientRect();
            const span = Math.max(fr.bottom + 4, cr.bottom, dr.bottom) - Math.min(fr.top - 4, cr.top, dr.top);
            if (span > bandH + 0.5) {
              out.notes.push(`reason-hidden 예외(개정 17): 이유·막힌 컨트롤·포커스 ${Math.round(span)}px > 보이는 높이 ${Math.round(bandH)}px, 포커스 우선(${short(ctl)})`);
              continue;
            }
          }
        }
        if (!visible) {
          out.findings.push({ check: 'sticky', kind: 'reason-hidden', sc: '3.3.2/2.4.11', selector: sel(ctl), name: name(ctl), value: `막힌 이유 "${text.slice(0, 40)}"가 안 보임: ${where.join('; ') || '보이는 글 없음'}` });
        }
      }
    }
    out.examined.sticky = n;
  };

  // ───────── toast ─────────
  const toastCover = (out: Static2Result, targets: string) => {
    const toasts = [...document.querySelectorAll('.notice-toast')].filter((t) => shown(t));
    if (!toasts.length) return;
    const saved: [Element, number][] = [];
    for (const s of scrollers()) {
      saved.push([s, s.scrollTop]);
      s.scrollTop = s.scrollHeight;
    }
    let n = 0;
    try {
      // 묶음이 스크롤하면(DC-60 ⑭) 장의 보이는 부분은 묶음 상자 안뿐이다
      const trs = toasts
        .map((t) => {
          const r = t.getBoundingClientRect();
          const b = t.closest('.toast-band')?.getBoundingClientRect();
          if (!b) return r;
          const top = Math.max(r.top, b.top);
          const bottom = Math.min(r.bottom, b.bottom);
          return new DOMRect(r.left, top, r.width, Math.max(0, bottom - top));
        })
        .filter((r) => r.height > 0);
      const hits = new Set<Element>();
      const consider = (el: Element) => {
        if (isToast(el) || behindModal(el) || !shown(el) || srOnly(el)) return;
        const r = el.getBoundingClientRect();
        if (!inViewport(r)) return;
        n++;
        for (const tr of trs) {
          const ox = Math.min(r.right, tr.right) - Math.max(r.left, tr.left);
          const oy = Math.min(r.bottom, tr.bottom) - Math.max(r.top, tr.top);
          if (ox > 2 && oy > 2) {
            // 겹친 것이 같은 고정 줄에 속하면(토스트와 함께 떠 있는 줄) 세지 않는다
            if (barOf(el)) return;
            hits.add(el);
            return;
          }
        }
      };
      for (const el of document.querySelectorAll(targets)) consider(el);
      for (const el of document.querySelectorAll('body *')) if (!el.children.length && el.textContent?.trim()) consider(el);
      // 가장 바깥 것만(단추와 그 라벨이 둘 다 나오지 않게)
      const list = [...hits].filter((h) => ![...hits].some((o) => o !== h && o.contains(h)));
      for (const el of list.slice(0, 8)) {
        const r = el.getBoundingClientRect();
        out.findings.push({ check: 'toast', kind: 'covers-end', sc: '1.4.10', selector: sel(el), name: name(el), value: `끝까지 스크롤해도 토스트 밑(요소 ${Math.round(r.top)}~${Math.round(r.bottom)}, 토스트 ${Math.round(trs[0].top)}~)` });
      }
    } finally {
      for (const [s, t] of saved) s.scrollTop = t;
    }
    out.examined.toast = n;
  };

  // ───────── clip ─────────
  // 읽기 전용 칸 값 끝에 caret으로 닿는지: Tab으로 포커스되는 칸(꺼지지 않음·tabindex ≥ 0·inert 아님·덮개 앞)이고,
  // caret이 끝에 있을 때 칸이 보일 자리(가로 스크롤 끝)가 값 끝을 보이는지 잰다(스크롤이 막힌 칸이면 끝에 못 간다).
  // 실제로 포커스하지 않는다: 재는 동안 옮긴 포커스가 장면 끝의 포커스 점검을 흔든다(caret 스크롤은 다음 그리기에 일어나 동기 검사로는 보이지 않기도 한다). 스크롤은 되돌린다
  const caretReaches = (el: HTMLInputElement | HTMLTextAreaElement): boolean => {
    if (el.disabled || el.tabIndex < 0 || el.closest('[inert]') || behindModal(el)) return false;
    const l0 = el.scrollLeft;
    try {
      el.scrollLeft = el.scrollWidth;
      return el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    } finally {
      el.scrollLeft = l0;
    }
  };
  const clip = (out: Static2Result, texts: { t: Text; p: Element; rects: DOMRect[] }[]) => {
    let n = 0;
    for (const el of document.querySelectorAll('input[readonly], input[aria-readonly="true"], textarea[readonly]')) {
      if (!shown(el)) continue;
      n++;
      const cs = getComputedStyle(el);
      if (cs.textOverflow === 'ellipsis') continue;
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      // 포커스할 수 있는 읽기 전용 칸은 caret을 끝으로 옮겨 값 끝이 보이면 닿는 값이다(개정 12 ①, 1.4.10은 내용에 닿으면 된다).
      // 포커스가 없는 칸(tabindex=-1·inert·덮개 뒤)이나 caret을 옮겨도 끝이 안 보이는 칸은 그대로 잡는다
      if (caretReaches(el as HTMLInputElement | HTMLTextAreaElement)) continue;
      out.findings.push({ check: 'clip', kind: 'input-value', sc: '1.4.10', selector: sel(el), name: name(el) || (el as HTMLInputElement).value.slice(0, 30), value: `값 폭 ${el.scrollWidth} > 칸 ${el.clientWidth}(말줄임 없음)` });
    }
    // 입력 요소가 아닌 읽기 전용 글 칸(role=textbox + aria-readonly, 감긴 글로 보이는 초대 주소 등, DC-78 ③ (다)·DF-59):
    // caret이 없으니 값 폭이 칸을 넘으면 잘리거나 칸 밖으로 샌다. 키보드로 가로 스크롤되는 칸(자신이 포커스 대상이고 overflow-x auto|scroll)만 닿는 값으로 본다
    for (const el of document.querySelectorAll('[role="textbox"][aria-readonly="true"]:not(input):not(textarea)')) {
      if (!shown(el) || behindModal(el)) continue;
      n++;
      const cs = getComputedStyle(el);
      if (cs.textOverflow === 'ellipsis') continue;
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      const scrollable = ['auto', 'scroll'].includes(cs.overflowX) && (el as HTMLElement).tabIndex >= 0 && !el.closest('[inert]');
      if (scrollable) continue;
      out.findings.push({ check: 'clip', kind: 'input-value', sc: '1.4.10', selector: sel(el), name: name(el) || (el.textContent ?? '').slice(0, 30), value: `값 폭 ${el.scrollWidth} > 칸 ${el.clientWidth}(감기지 않음, overflow-x ${cs.overflowX})` });
    }
    // 말줄임으로 잘린 이유·상태 문장: 다른 요소가 aria-describedby로 잇는 글(막힌 이유 등)이거나 알림 줄(.notice·role=status|alert)인데
    // 말줄임이 실제로 걸려 끝을 읽을 수 없고, 전문을 볼 길(title)이 없다. 제목·파일 이름의 말줄임은 의도(foundations §3.5)라 보지 않는다
    const described = new Set<string>();
    for (const e of document.querySelectorAll('[aria-describedby]')) for (const id of (e.getAttribute('aria-describedby') ?? '').split(/\s+/)) if (id) described.add(id);
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.textOverflow !== 'ellipsis' || el.scrollWidth <= el.clientWidth + 1) continue;
      if (!shown(el) || srOnly(el) || behindModal(el)) continue;
      const reason = (el.id && described.has(el.id)) || !!el.closest('[role="status"], [role="alert"], .notice');
      if (!reason) continue;
      n++;
      if (el.closest('[title]')) continue;
      out.findings.push({ check: 'clip', kind: 'ellipsis-reason', sc: '1.4.10/1.3.1', selector: sel(el), name: name(el), value: `이유·상태 문장이 말줄임으로 잘림(글 폭 ${el.scrollWidth} > ${el.clientWidth}), 전문을 볼 title 없음` });
    }
    // 키보드로 스크롤할 수 없는 스크롤 영역:자신이 포커스 대상이 아니고 안에 포커스 대상도 없다(axe scrollable-region-focusable과 같은 기준)
    const focusable = 'a[href], button:not(:disabled), input:not(:disabled), select, textarea, [tabindex]:not([tabindex="-1"])';
    const clipper = (p: Element): { a: Element; axis: string } | null => {
      for (let a = p.parentElement; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        const hid = (v: string) => v === 'hidden' || v === 'clip';
        const scr = (v: string) => (v === 'auto' || v === 'scroll') && !a.matches(focusable) && !a.querySelector(focusable);
        if (hid(cs.overflowY) || scr(cs.overflowY)) return { a, axis: 'y' };
        if (hid(cs.overflowX) || scr(cs.overflowX)) return { a, axis: 'x' };
        // 키보드로도 스크롤되는 영역에서 멈춘다: 그 밖(바깥 조상)의 자름은 스크롤 위치의 일이다(1차 표본: 편집 화면 body 스크롤 영역 밖 fullsheet)
        if (['auto', 'scroll'].includes(cs.overflowY) || ['auto', 'scroll'].includes(cs.overflowX)) return null;
      }
      return null;
    };
    const done = new Set<Element>();
    for (const { p, rects } of texts) {
      if (done.has(p) || behindModal(p)) continue;
      const pcs = getComputedStyle(p);
      if (pcs.textOverflow === 'ellipsis' || pcs.webkitLineClamp !== 'none') continue;
      const c = clipper(p);
      if (!c) continue;
      const acs = getComputedStyle(c.a);
      if (acs.textOverflow === 'ellipsis' || acs.webkitLineClamp !== 'none') continue;
      const ar = c.a.getBoundingClientRect();
      if (srOnly(c.a)) continue;
      n++;
      // 반쯤 잘린 줄만(통째로 밖인 줄은 접힌 내용이다)
      const half = rects.find((r) => (r.top < ar.top - 1 && r.bottom > ar.top + 1) || (r.bottom > ar.bottom + 1 && r.top < ar.bottom - 1) || (r.left < ar.left - 1 && r.right > ar.left + 1) || (r.right > ar.right + 1 && r.left < ar.right - 1));
      if (!half) continue;
      done.add(p);
      out.findings.push({ check: 'clip', kind: 'text', sc: '1.4.4/1.4.10', selector: sel(p), name: name(p), value: `글자 줄 ${Math.round(half.top)}~${Math.round(half.bottom)}이 ${short(c.a)}(${acs.overflowX}/${acs.overflowY}, ${Math.round(ar.top)}~${Math.round(ar.bottom)})에 반쯤 잘림` });
    }
    out.examined.clip = n;
  };

  // ───────── text-inset ─────────
  /** 글자를 품은 컨트롤 상자(tight 대상, DC-86 86-2): 단추·펼침 머리·입력칸·고르는 칸 */
  const CONTROL_BOX = 'button, .btn, summary, input, select, textarea, [role="button"], .field-wrap, .select-wrap';
  const bordered = (e: Element) => {
    const cs = getComputedStyle(e);
    const vis = (w: string, st: string, c: string) => parseFloat(w) >= 1 && st !== 'none' && st !== 'hidden' && rgba(c)[3] > 0.3;
    return [vis(cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor), vis(cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor), vis(cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor), vis(cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor)];
  };
  const mc = document.createElement('canvas').getContext('2d')!;
  /** 글자 노드의 잉크 위·아래(줄 상자 위에서 잰 거리). canvas measureText의 글꼴 ascent와 실제 글리프 ascent·descent 차이 */
  const inkOffsets = (t: Text, p: Element) => {
    const cs = getComputedStyle(p);
    mc.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = mc.measureText((t.textContent ?? '').trim());
    return { top: m.fontBoundingBoxAscent - m.actualBoundingBoxAscent, bottom: m.fontBoundingBoxAscent + m.actualBoundingBoxDescent };
  };
  const textInset = (out: Static2Result, texts: { t: Text; p: Element; rects: DOMRect[] }[]) => {
    let n = 0;
    const done = new Set<Element>();
    for (const { t, p, rects } of texts) {
      if (behindModal(p)) continue;
      // 가장 가까운, 테두리가 보이는 상자(4대 조상까지). 테두리 색이 바로 뒤 색과 같으면 안 보이는 테두리다
      let box: Element | null = null;
      let sides: boolean[] = [];
      for (let e: Element | null = p, k = 0; e && k < 4 && e !== document.body; e = e.parentElement, k++) {
        const b = bordered(e);
        if (!b.some(Boolean)) continue;
        const cs = getComputedStyle(e);
        const bg = backdrop(e);
        const outside = backdrop(e.parentElement);
        const bc = rgba(cs.borderTopColor);
        if (ratio(over(bc, outside), outside) < 1.2 && ratio(over(bc, bg), bg) < 1.2) continue;
        box = e;
        sides = b;
        break;
      }
      if (!box || done.has(box)) continue;
      const cs = getComputedStyle(box);
      const r = box.getBoundingClientRect();
      const inner = { l: r.left + parseFloat(cs.borderLeftWidth), r: r.right - parseFloat(cs.borderRightWidth), t: r.top + parseFloat(cs.borderTopWidth), b: r.bottom - parseFloat(cs.borderBottomWidth) };
      n++;
      // 상자 안의 글 칸이 스스로 말줄임하면(고르는 칸의 값, ADR-0804) 보이는 폭까지만 글자다: 글자 사각형은 잘린 뒷글까지 잰다
      const pcs = getComputedStyle(p);
      const cut = p !== box && pcs.textOverflow === 'ellipsis' && pcs.overflowX !== 'visible' ? p.getBoundingClientRect() : null;
      const L = Math.max(cut?.left ?? -Infinity, Math.min(...rects.map((q) => q.left)));
      const R = Math.min(cut?.right ?? Infinity, Math.max(...rects.map((q) => q.right)));
      const ink = inkOffsets(t, p);
      const T = Math.min(...rects.map((q) => q.top)) + ink.top;
      const B = Math.max(...rects.map((q) => q.top)) + ink.bottom;
      // 글자가 상자 밖으로 완전히 나간 경우(넘침)는 one-line·clip이 본다. 여기서는 상자 안에서 변에 닿는 것만
      if (R < inner.l || L > inner.r || B < inner.t || T > inner.b) continue;
      const gaps: [string, number, boolean][] = [
        ['왼쪽', L - inner.l, sides[3]],
        ['오른쪽', inner.r - R, sides[1]],
        ['위', T - inner.t, sides[0]],
        ['아래', inner.b - B, sides[2]],
      ];
      const touch = gaps.filter(([, g, s]) => s && g < 1);
      // 글자를 품은 컨트롤은 잉크-테두리 4px 이상(DC-86 86-2 [우리 값]). 닿음(< 1)은 touch가 먼저 센다
      const tight = box.matches(CONTROL_BOX) ? gaps.filter(([, g, s]) => s && g >= 1 && g < 4) : [];
      if (!touch.length && tight.length) {
        done.add(box);
        out.findings.push({ check: 'text-inset', kind: 'tight', sc: '1.4.4/1.4.12', selector: sel(box), name: name(box), value: `글자와 테두리 사이 4px 미만: ${tight.map(([k, g]) => `${k} ${g.toFixed(1)}px`).join(', ')}` });
        continue;
      }
      if (!touch.length) continue;
      done.add(box);
      out.findings.push({ check: 'text-inset', kind: 'touch', sc: '1.4.4/1.4.12', selector: sel(box), name: name(box), value: `글자가 테두리에 닿음: ${touch.map(([k, g]) => `${k} ${g.toFixed(1)}px`).join(', ')}` });
    }
    out.examined['text-inset'] = n;
  };

  // ───────── nontext(1.4.11) ─────────
  const nontext = (out: Static2Result) => {
    let n = 0;
    const push = (kind: string, el: Element, value: string) => out.findings.push({ check: 'nontext', kind, sc: '1.4.11', selector: sel(el), name: name(el), value });
    const boundary = (e: Element) => {
      const cs = getComputedStyle(e);
      const outside = backdrop(e.parentElement);
      const b = bordered(e);
      const bcs = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor].filter((_, i) => b[i]).map((c) => ratio(over(rgba(c), outside), outside));
      const bgc = rgba(cs.backgroundColor);
      const fill = bgc[3] > 0.05 ? ratio(over(bgc, outside), outside) : 1;
      return { best: Math.max(fill, ...(bcs.length ? [Math.min(...bcs)] : [1])), outside, fill, border: bcs.length ? Math.min(...bcs) : null };
    };
    // 입력 칸: 칸 자신 또는 같은 크기의 겉 상자(.field-wrap)가 경계를 그린다
    for (const el of document.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):not([type="range"]), select, textarea')) {
      if ((el as HTMLInputElement).disabled || !shown(el) || srOnly(el) || behindModal(el)) continue;
      const r = el.getBoundingClientRect();
      let best = boundary(el);
      for (let a = el.parentElement, k = 0; a && k < 2; a = a.parentElement, k++) {
        const ar = a.getBoundingClientRect();
        if (Math.abs(ar.height - r.height) > 10) break;
        const b = boundary(a);
        if (b.best > best.best) best = b;
      }
      n++;
      if (best.best < 3) push('field', el, `칸 경계 대비 ${best.best.toFixed(2)}:1(테두리 ${best.border?.toFixed(2) ?? '없음'}, 면 ${best.fill.toFixed(2)}, 뒤 ${hex(best.outside)})`);
    }
    // 라디오·체크·스위치 표시: 숨긴 입력의 label 안에서 aria-hidden 표시 요소
    for (const inp of document.querySelectorAll('input[type="radio"], input[type="checkbox"], [role="switch"]')) {
      if ((inp as HTMLInputElement).disabled || inp.getAttribute('aria-disabled') === 'true' || behindModal(inp)) continue;
      const lab = (inp as HTMLInputElement).labels?.[0] ?? inp.closest('label');
      const scope = lab ?? inp;
      const vis = [inp, ...scope.querySelectorAll('[aria-hidden="true"]')].find((e) => shown(e) && !srOnly(e) && bordered(e).some(Boolean) && e.getBoundingClientRect().width <= 64);
      if (!vis) continue;
      n++;
      const b = boundary(vis);
      if (b.best < 3) push('indicator', vis, `표시 경계 대비 ${b.best.toFixed(2)}:1(테두리 ${b.border?.toFixed(2) ?? '없음'}, 면 ${b.fill.toFixed(2)}, 뒤 ${hex(b.outside)})`);
    }
    // 켜진 토글 단추(aria-pressed="true"): 켜짐을 그리는 면·테두리의 경계 대비(DC-11 ② T11.5)
    for (const btn of document.querySelectorAll('.btn[aria-pressed="true"]')) {
      if ((btn as HTMLButtonElement).disabled || btn.getAttribute('aria-disabled') === 'true' || !shown(btn) || behindModal(btn)) continue;
      n++;
      const b = boundary(btn);
      if (b.best < 3) push('indicator', btn, `켜진 토글 경계 대비 ${b.best.toFixed(2)}:1(테두리 ${b.border?.toFixed(2) ?? '없음'}, 면 ${b.fill.toFixed(2)}, 뒤 ${hex(b.outside)})`);
    }
    // 아이콘만 있는 단추: 아이콘 잉크 대비
    for (const btn of document.querySelectorAll('button, [role="button"], a[href]')) {
      if ((btn as HTMLButtonElement).disabled || btn.getAttribute('aria-disabled') === 'true' || !shown(btn) || behindModal(btn)) continue;
      const svg = btn.querySelector('svg');
      if (!svg || !shown(svg)) continue;
      if (textNodes(btn).some((t) => shown(t.parentElement!) && !srOnly(t.parentElement!))) continue;
      const shape = svg.querySelector('path, circle, rect, line, polyline, polygon') ?? svg;
      const scs = getComputedStyle(shape);
      const ink = scs.stroke !== 'none' && rgba(scs.stroke)[3] > 0 ? scs.stroke : scs.fill;
      const c = rgba(ink);
      if (c[3] < 0.05) continue;
      const bg = backdrop(svg.parentElement);
      n++;
      const rr = ratio(over([c[0], c[1], c[2], c[3] * parseFloat(getComputedStyle(svg).opacity)], bg), bg);
      if (rr < 3) push('icon', btn, `아이콘 ${hex(c)} / 뒤 ${hex(bg)} 대비 ${rr.toFixed(2)}:1`);
    }
    // 진행 막대: 트랙 경계(뒤 대비)와 채움(트랙 대비). 트랙은 테두리가 경계라 채움 유무와 상관없이 본다(UI 개편 DC-19 ③, 오탐 표 ⑩ 갱신 T19.5)
    for (const pb of document.querySelectorAll('[role="progressbar"]')) {
      if (!shown(pb) || behindModal(pb)) continue;
      n++;
      const b = boundary(pb);
      if (b.best < 3) push('progress-track', pb, `트랙 경계 대비 ${b.best.toFixed(2)}:1(테두리 ${b.border?.toFixed(2) ?? '없음'}, 면 ${b.fill.toFixed(2)}, 뒤 ${hex(b.outside)})`);
      const fill = [...pb.children].find((c) => shown(c) && c.getBoundingClientRect().width > 2);
      // 값 모름(aria-valuenow 없음): 무늬 색 대 트랙 ≥ 3:1, 움직임 없음(DC-19 ①, T19.6·T19.5). 강제 색 픽셀 줄 수는 pixel-checks.ts
      if (!pb.hasAttribute('aria-valuenow')) {
        const fcs = fill ? getComputedStyle(fill) : null;
        const track = backdrop(pb);
        const stops = (fcs?.backgroundImage.match(/rgba?\([^)]*\)/g) ?? []).map(rgba).filter((c) => c[3] > 0.3);
        if (!fill || !stops.length) push('progress-indeterminate', pb, `값 모름 막대에 무늬가 없음(채움 ${fill ? 'background-image ' + fcs!.backgroundImage.slice(0, 40) : '없음'})`);
        else {
          // 무늬 색 = 트랙과 가장 먼 색 띠(강제 색은 CanvasText 줄 + Canvas 바탕 두 띠다)
          const rr = Math.max(...stops.map((c) => ratio(over(c, track), track)));
          if (rr < 3) push('progress-indeterminate', pb, `값 모름 무늬 ${hex(stops[0])} / 트랙 ${hex(track)} 대비 ${rr.toFixed(2)}:1`);
        }
        const anim = [pb, ...pb.querySelectorAll('*')].map((e) => getComputedStyle(e).animationName).filter((a) => a && a !== 'none');
        if (anim.length) push('progress-indeterminate', pb, `값 모름 막대가 움직임(animation-name ${anim.join(', ')})`);
        continue;
      }
      if (fill) {
        const fcs = getComputedStyle(fill);
        const track = backdrop(pb);
        const f = rgba(fcs.backgroundColor);
        const fr = f[3] > 0.05 ? ratio(over(f, track), track) : 1;
        if (fr < 3 && fcs.backgroundImage === 'none') push('progress-fill', pb, `채움 ${hex(over(f, track))} / 트랙 ${hex(track)} 대비 ${fr.toFixed(2)}:1`);
        else if (fr < 3) out.notes.push(`진행 막대 ${short(pb)}: 채움 면 대비 ${fr.toFixed(2)}:1, 무늬(background-image)로 구별 — 무늬 대비는 계산 밖`);
      }
    }
    // 떠 있는 층(토스트·메뉴): 가장자리 밖 2px의 실제 뒤 색 대비 층의 테두리·면
    for (const layer of document.querySelectorAll('.notice-toast, [role="menu"]')) {
      if (!shown(layer)) continue;
      const r = layer.getBoundingClientRect();
      const cs = getComputedStyle(layer);
      const surface = backdrop(layer);
      const b = bordered(layer);
      const sides: [string, number, number, string, boolean][] = [
        ['위', (r.left + r.right) / 2, r.top - 3, cs.borderTopColor, b[0]],
        ['왼쪽', r.left - 3, (r.top + r.bottom) / 2, cs.borderLeftColor, b[3]],
        ['오른쪽', r.right + 3, (r.top + r.bottom) / 2, cs.borderRightColor, b[1]],
      ];
      let worst: [string, number, string] | null = null;
      for (const [k, x, y, bc, has] of sides) {
        if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
        const under = withHitTesting(() => document.elementsFromPoint(x, y).find((e) => !layer.contains(e) && !e.contains(layer)));
        if (!under) continue;
        const bg = backdrop(under);
        const rr = Math.max(ratio(surface, bg), has ? ratio(over(rgba(bc), bg), bg) : 1);
        if (!worst || rr < worst[1]) worst = [k, rr, hex(bg)];
      }
      if (!worst) continue;
      n++;
      if (worst[1] < 3) out.notes.push(`layer-edge ${short(layer)}: ${worst[0]} 가장자리 대비 ${worst[1].toFixed(2)}:1(면 ${hex(surface)}, 밖 ${worst[2]}, 그림자는 셈 밖)`);
    }
    out.examined.nontext = n;
  };

  // ───────── state ─────────
  const PROPS = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'borderTopWidth', 'borderTopStyle', 'borderLeftStyle', 'outlineColor', 'outlineStyle', 'outlineWidth', 'boxShadow', 'opacity', 'textDecorationLine', 'fontWeight', 'fill', 'stroke', 'filter', 'transform', 'translate', 'left', 'visibility'] as const;
  /** 겉모습을 이루는 요소들: 숨긴 입력이면 label 안 전부, 아니면 자신과 자손(앞 12개)·같은 크기의 부모 */
  const visualSet = (el: Element): Element[] => {
    const set: Element[] = [];
    if (!shown(el) || srOnly(el)) {
      const lab = (el as HTMLInputElement).labels?.[0] ?? el.closest('label');
      if (lab) set.push(lab, ...[...lab.querySelectorAll('*')].filter((e) => e !== el).slice(0, 12));
    } else {
      set.push(el, ...[...el.querySelectorAll('*')].slice(0, 12));
      const b = el.getBoundingClientRect();
      for (let p = el.parentElement, k = 0; p && k < 2; p = p.parentElement, k++) {
        const a = p.getBoundingClientRect();
        if (Math.abs(a.height - b.height) < 12) set.push(p);
        else break;
      }
    }
    return set;
  };
  const signature = (els: Element[]) => {
    const all: string[] = [];
    const bound: string[] = [];
    els.forEach((e, i) => {
      for (const ps of [null, '::before', '::after'] as const) {
        const cs = getComputedStyle(e, ps);
        if (ps && (cs.content === 'none' || cs.content === 'normal')) continue;
        for (const k of PROPS) {
          if (k === 'boxShadow' && forced) continue;
          const v = `${i}${ps ?? ''}.${k}=${cs[k]}`;
          all.push(v);
        }
        // 경계: 실제로 그려지는 것만(svg 안 요소의 border-color처럼 currentColor를 따라 바뀌지만 그려지지 않는 값은 뺀다).
        // 보이는 변의 테두리 색·굵기, 윤곽(style ≠ none), 면(알파 > 0), 배경 그림, 그림자(forced 아님), 투명도
        if (!(e instanceof SVGElement)) {
          const sides: [string, string, string][] = [
            [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor],
            [cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor],
            [cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor],
            [cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor],
          ];
          sides.forEach(([w, st, c], k) => {
            if (parseFloat(w) > 0 && st !== 'none' && st !== 'hidden') bound.push(`${i}${ps ?? ''}.b${k}=${w} ${st} ${c}`);
          });
          if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) bound.push(`${i}${ps ?? ''}.o=${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}`);
          // 면: forced에서 뒤(부모 쪽) 면과 같은 색이면 보이지 않으니 뺀다(예: 켜진 선택지의 Canvas 면 vs 꺼진 선택지의 투명 면)
          const bgc = rgba(cs.backgroundColor);
          if (bgc[3] > 0.01 && !(forced && hex(over(bgc, backdrop(e.parentElement))) === hex(backdrop(e.parentElement)))) bound.push(`${i}${ps ?? ''}.bg=${cs.backgroundColor}`);
          if (cs.backgroundImage !== 'none') bound.push(`${i}${ps ?? ''}.bi=${cs.backgroundImage}`);
          if (!forced && cs.boxShadow !== 'none') bound.push(`${i}${ps ?? ''}.sh=${cs.boxShadow}`);
          bound.push(`${i}${ps ?? ''}.op=${cs.opacity}`);
        }
        if (ps) all.push(`${i}${ps}.content=${cs.content}`);
      }
    });
    return { all: all.join('|'), bound: bound.join('|') };
  };
  const STATES: { attr: string; label: string; match: string; flip: (e: Element) => () => void; disabled?: boolean; when?: (e: Element) => boolean }[] = [
    { attr: 'aria-invalid', label: '오류 ↔ 보통', match: '[aria-invalid="true"]', flip: (e) => (e.removeAttribute('aria-invalid'), () => e.setAttribute('aria-invalid', 'true')) },
    // 불러오는 중(aria-busy)도 aria-disabled를 달지만 상태는 회전 표시가 전한다(ui.css .btn[aria-busy][aria-disabled]가 흐림을 되돌림): 뺀다
    { attr: 'aria-disabled', label: '잠깐 막힘(aria-disabled) ↔ 켜짐', match: '[aria-disabled="true"]:not([aria-busy="true"])', disabled: true, flip: (e) => (e.removeAttribute('aria-disabled'), () => e.setAttribute('aria-disabled', 'true')) },
    { attr: 'disabled', label: '비활성(disabled) ↔ 켜짐', match: 'button:disabled, input:disabled, select:disabled, textarea:disabled', disabled: true, flip: (e) => ((e as HTMLButtonElement).disabled = false, () => ((e as HTMLButtonElement).disabled = true)) },
    { attr: 'aria-pressed', label: '눌림 ↔ 안 눌림', match: '[aria-pressed="true"], [aria-pressed="false"]', flip: (e) => { const v = e.getAttribute('aria-pressed')!; e.setAttribute('aria-pressed', v === 'true' ? 'false' : 'true'); return () => e.setAttribute('aria-pressed', v); } },
    { attr: 'aria-checked', label: '켜짐 ↔ 꺼짐(aria-checked)', match: '[aria-checked="true"], [aria-checked="false"]', flip: (e) => { const v = e.getAttribute('aria-checked')!; e.setAttribute('aria-checked', v === 'true' ? 'false' : 'true'); return () => e.setAttribute('aria-checked', v); } },
    { attr: 'checked', label: '선택 ↔ 비선택(checked)', match: 'input[type="radio"]:checked, input[type="checkbox"]', flip: (e) => { const i = e as HTMLInputElement; const v = i.checked; i.checked = !v; return () => (i.checked = v); } },
    { attr: 'aria-selected', label: '선택 ↔ 비선택(aria-selected)', match: '[aria-selected="true"]', flip: (e) => (e.setAttribute('aria-selected', 'false'), () => e.setAttribute('aria-selected', 'true')) },
    // 자리표시 ↔ 꺼짐(DF-M04, UI 개편 M4b): 자리 글이 보이는 빈 칸(켜짐)을 꺼진 칸으로 바꿔 본다. 자리 글과 꺼진 칸 글자는 forced에서 둘 다
    // GrayText라(시스템 관례) 겉모습이 같으면 안 되고, forced에서는 경계(테두리)도 달라야 한다(아래 disabled-boundary). 포커스가 있었으면 되돌린다
    {
      attr: 'placeholder',
      label: '자리표시 ↔ 꺼짐',
      match: 'input.field[placeholder]:not(:disabled), .field-wrap > input[placeholder]:not(:disabled)',
      disabled: true,
      when: (e) => (e as HTMLInputElement).value === '' && (e as HTMLInputElement).placeholder !== '',
      flip: (e) => {
        const i = e as HTMLInputElement;
        const had = document.activeElement === i;
        i.disabled = true;
        return () => {
          i.disabled = false;
          if (had) i.focus({ preventScroll: true });
        };
      },
    },
    { attr: 'aria-current', label: '지금 항목 ↔ 아님(aria-current)', match: '[aria-current]:not([aria-current="false"])', flip: (e) => { const v = e.getAttribute('aria-current')!; e.removeAttribute('aria-current'); return () => e.setAttribute('aria-current', v); } },
  ];
  const state = (out: Static2Result) => {
    let n = 0;
    const still = document.createElement('style');
    still.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
    document.head.append(still);
    try {
      stateInner(out, (k) => (n += k));
    } finally {
      still.remove();
    }
    out.examined.state = n;
  };
  const stateInner = (out: Static2Result, count: (k: number) => void) => {
    let n = 0;
    for (const s of STATES) {
      for (const el of document.querySelectorAll(s.match)) {
        if (s.when && !s.when(el)) continue;
        const vset = visualSet(el);
        if (!vset.length || !vset.some((e) => shown(e) && !srOnly(e)) || behindModal(el)) continue;
        // 포인터가 올라가 있는 요소는 :hover 면이 상태 면을 덮어 두 상태가 같게 나온다(장면이 톱니를 눌러 설정으로 와서 포인터가 톱니 위에 남음).
        // 하네스가 만든 조건이라 재지 않고 메모만 남긴다
        if (el.matches(':hover')) {
          out.notes.push(`state ${short(el)}: 포인터가 위에 있어(:hover) 상태 비교를 건너뜀`);
          continue;
        }
        // 라디오 묶음: 다른 라디오의 checked를 지키기 위해 같은 name 묶음을 모두 기억한다
        const group = el instanceof HTMLInputElement && el.type === 'radio' && el.name ? [...document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`)].map((r) => [r, (r as HTMLInputElement).checked] as const) : [];
        n++;
        const on = signature(vset);
        const undo = s.flip(el);
        let off: { all: string; bound: string };
        try {
          off = signature(vset);
        } finally {
          undo();
          for (const [r, c] of group) (r as HTMLInputElement).checked = c;
        }
        // 눌림 토글: 글자·아이콘 색 말고도 두 가지 이상이 달라야 한다(DC-11 ② T11.4: 면·테두리 등. 색 하나만 바뀌면 forced·색각에서 약하다)
        if (s.attr === 'aria-pressed' && on.all !== off.all) {
          const a = on.all.split('|');
          const b = off.all.split('|');
          const changed = new Set<string>();
          a.forEach((v, i) => {
            if (v === b[i]) return;
            const key = v.slice(0, v.indexOf('=')).replace(/^\d+(::\w+)?\./, '');
            if (key !== 'color' && key !== 'fill' && key !== 'stroke') changed.add(key);
          });
          if (changed.size < 2)
            out.findings.push({ check: 'state', kind: 'pressed-weak', sc: '1.4.1/1.4.11', selector: sel(el), name: name(el), value: `${s.label}: 글자·아이콘 색 말고 달라진 속성 ${changed.size}개(${[...changed].join(', ') || '없음'}) < 2` });
        }
        // 막힘 쌍 비교(DC-13 ① T13.1): aria-disabled 서명 = 같은 요소를 disabled로 바꾼 서명(아이콘·유령 단추 포함, busy 제외)
        if (s.attr === 'aria-disabled' && (el instanceof HTMLButtonElement || el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) {
          el.removeAttribute('aria-disabled');
          const was = el.disabled;
          el.disabled = true;
          let dis: { all: string; bound: string };
          try {
            dis = signature(vset);
          } finally {
            el.disabled = was;
            el.setAttribute('aria-disabled', 'true');
          }
          if (dis.all !== on.all) {
            const a = on.all.split('|');
            const b = dis.all.split('|');
            const diff = a.filter((v, i) => v !== b[i]).slice(0, 3);
            out.findings.push({ check: 'state', kind: 'disabled-pair', sc: '1.4.1', selector: sel(el), name: name(el), value: `aria-disabled 서명 ≠ disabled 서명: ${diff.join(' / ').slice(0, 200)}` });
          }
        }
        if (on.all === off.all) {
          out.findings.push({ check: 'state', kind: 'same', sc: '1.4.1/1.4.11', selector: sel(el), name: name(el), value: `${s.label}: 계산 스타일이 같음(겉모습으로 구별 안 됨)` });
          continue;
        }
        // forced에서 비활성: 경계(테두리·윤곽·면)를 가진 컨트롤은 경계도 달라져야 한다
        if (forced && s.disabled && on.bound === off.bound) {
          const hasBoundary = vset.some((e) => shown(e) && !srOnly(e) && bordered(e).some(Boolean) && !textNodes(e).length) || bordered(el).some(Boolean) || getComputedStyle(el).outlineStyle !== 'none';
          if (hasBoundary) out.findings.push({ check: 'state', kind: 'disabled-boundary', sc: '1.4.11', selector: sel(el), name: name(el), value: `${s.label}: forced에서 경계(테두리·윤곽·면)가 켜진 것과 같음, 글자·아이콘 색만 다름` });
        }
      }
    }
    // 비활성 컨트롤 안 컬러 글리프(⌘↩ 같은 글자가 컬러 이모지 글꼴로 그려져 글자색·흐림을 따르지 않는다)
    const gc = document.createElement('canvas');
    gc.width = 48;
    gc.height = 48;
    const g = gc.getContext('2d', { willReadFrequently: true })!;
    const colored = new Map<string, boolean>();
    const isColorGlyph = (ch: string, font: string) => {
      const key = `${font}|${ch}`;
      const hit = colored.get(key);
      if (hit !== undefined) return hit;
      g.clearRect(0, 0, 48, 48);
      g.font = font.replace(/^[\d.]+px/, '32px');
      g.fillStyle = 'rgb(128,128,128)';
      g.textBaseline = 'middle';
      g.fillText(ch, 4, 24);
      const d = g.getImageData(0, 0, 48, 48).data;
      let c = false;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 128 && (Math.abs(d[i] - d[i + 1]) > 24 || Math.abs(d[i + 1] - d[i + 2]) > 24)) {
          c = true;
          break;
        }
      }
      colored.set(key, c);
      return c;
    };
    for (const ctl of document.querySelectorAll('[aria-disabled="true"], button:disabled')) {
      if (!shown(ctl) || behindModal(ctl)) continue;
      for (const t of textNodes(ctl)) {
        const p = t.parentElement!;
        if (!shown(p)) continue;
        const chars = [...new Set([...(t.textContent ?? '')].filter((ch) => ch.codePointAt(0)! > 0x2000))];
        if (!chars.length) continue;
        n++;
        const cs = getComputedStyle(p);
        const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`.replace(/^normal normal /, '');
        const bad = chars.filter((ch) => isColorGlyph(ch, `${cs.fontSize} ${cs.fontFamily}`));
        if (bad.length) out.findings.push({ check: 'state', kind: 'color-glyph', sc: '1.4.1', selector: sel(p), name: name(ctl), value: `비활성 컨트롤 안 글자 ${bad.join(' ')}가 컬러 글리프라 글자색(흐림)을 따르지 않음(글꼴 ${font.slice(0, 60)})` });
      }
    }
    count(n);
  };

  // ───────── layout(컴포넌트 배치) ─────────
  // choice-detached  라디오·체크 표시와 라벨 첫 줄이 한 줄에 있지 않다(표시가 혼자 한 줄, 라벨이 그 밑 왼쪽부터)  1.3.2/1.4.10 (DF-78)
  // select-arrow     Select의 ▾ 아이콘이 칸 상자 밖에 떨어져 있다(내용 폭 Select)  1.3.2 (DF-79)
  // squeezed         좁은 열(폭 < 120px)에 글자가 6줄 넘게 쪼개진다  1.4.10/1.4.12 (DF-83)
  // stack-indent     설정 행(.row) 안에서 위아래로 쌓인 라벨 묶음과 조작 칸의 왼쪽 변이 4px 넘게 다르다  1.3.2 (DF-84)
  // placeholder-font 같은 입력 칸 컴포넌트(.field)인데 자리 글 글꼴이 다르다(SecretField가 고정폭 글꼴)  (DF-85)
  const layout = (out: Static2Result, texts: { t: Text; p: Element; rects: DOMRect[] }[]) => {
    let n = 0;
    const push = (kind: string, el: Element, value: string, sc = '1.3.2') => out.findings.push({ check: 'layout', kind, sc, selector: sel(el), name: name(el), value });
    for (const inp of document.querySelectorAll('input[type="radio"], input[type="checkbox"]')) {
      const lab = (inp as HTMLInputElement).labels?.[0] ?? inp.closest('label');
      if (!lab || !shown(lab) || behindModal(lab)) continue;
      const ind = [...lab.querySelectorAll('[aria-hidden="true"]')].find((e) => shown(e) && e.getBoundingClientRect().width <= 32 && e.getBoundingClientRect().height <= 32);
      const first = textNodes(lab).map((t) => ({ t, rs: lineRects(t) })).find((x) => x.rs.length && shown(x.t.parentElement!));
      if (!ind || !first) continue;
      n++;
      const ir = ind.getBoundingClientRect();
      const lr = first.rs[0];
      const sameRow = lr.top < ir.bottom - 2 && lr.bottom > ir.top + 2;
      if (!sameRow || lr.left < ir.right - 1) push('choice-detached', lab, `표시 ${Math.round(ir.left)},${Math.round(ir.top)} ${Math.round(ir.width)}px · 라벨 첫 줄 ${Math.round(lr.left)},${Math.round(lr.top)}(${sameRow ? '표시 아래로 겹침' : '다른 줄'})`, '1.3.2/1.4.10');
    }
    for (const s of document.querySelectorAll('select, .select-wrap > [role="combobox"]')) {
      if (!shown(s) || behindModal(s)) continue;
      const icon = [...(s.parentElement?.children ?? [])].find((c) => c !== s && (c instanceof SVGElement || c.querySelector('svg')) && shown(c));
      if (!icon) continue;
      n++;
      const sr = s.getBoundingClientRect();
      const ir = icon.getBoundingClientRect();
      if (ir.left < sr.left - 1 || ir.right > sr.right + 1) push('select-arrow', s, `▾ ${Math.round(ir.left)}~${Math.round(ir.right)}가 칸 ${Math.round(sr.left)}~${Math.round(sr.right)} 밖`);
    }
    const sq = new Set<Element>();
    for (const { p, rects } of texts) {
      if (sq.has(p) || behindModal(p)) continue;
      const lines = new Set(rects.map((r) => Math.round(r.top))).size;
      const w = p.getBoundingClientRect().width;
      if (lines < 6 || w >= 120) continue;
      n++;
      sq.add(p);
      push('squeezed', p, `폭 ${Math.round(w)}px에 ${lines}줄`, '1.4.10/1.4.12');
    }
    for (const row of document.querySelectorAll('.row')) {
      if (!shown(row) || behindModal(row)) continue;
      const kids = [...row.children].filter((c) => shown(c));
      if (kids.length < 2) continue;
      const a = kids[0].getBoundingClientRect();
      for (const k of kids.slice(1)) {
        const b = k.getBoundingClientRect();
        if (b.top < a.bottom - 1) continue; // 옆에 놓인 것(가로 배치)
        // 줄 시작만 본다: 같은 줄 왼쪽에 다른 칸이 있으면 그 줄의 들여쓰기가 아니다(링크 줄 .link-row처럼 칸 여럿이 흘러 감기는 행, UI 개편 M2)
        const midLine = kids.some((o) => {
          if (o === k) return false;
          const r = o.getBoundingClientRect();
          return Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > Math.min(r.height, b.height) / 2 && r.right <= b.left + 1;
        });
        if (midLine) continue;
        n++;
        // 오른쪽 정렬: 칸이 행 내용 오른쪽 끝에 붙고 왼쪽에 행 폭의 25% 넘게 비어 있으면 누가 봐도 오른쪽 정렬이라 뺀다
        // (ui.css .row-control의 margin-inline-start: auto. 넓은 창 아주 큰 글자에서 [변경…][폴더에서 보기]가 줄을 바꿔 오른쪽에 붙는 것).
        // 남는 칸이 좁으면(25% 이하) 같은 오른쪽 정렬도 '조금 들여 쓴 줄'로 읽힌다: DF-84(갤러리 1366 Select 행 26px)가 이 경우라 남긴다
        const rr = row.getBoundingClientRect();
        const rcs = getComputedStyle(row);
        const contentRight = rr.right - parseFloat(rcs.paddingRight) - parseFloat(rcs.borderRightWidth);
        const contentLeft = rr.left + parseFloat(rcs.paddingLeft) + parseFloat(rcs.borderLeftWidth);
        if (Math.abs(b.right - contentRight) <= 2 && b.left - contentLeft > (contentRight - contentLeft) * 0.25) continue;
        if (Math.abs(b.left - a.left) > 4) push('stack-indent', k, `위 ${short(kids[0])} 왼쪽 ${Math.round(a.left)} · 아래 ${short(k)} 왼쪽 ${Math.round(b.left)}(차이 ${Math.round(b.left - a.left)}px)`);
      }
    }
    const phs = [...document.querySelectorAll('input.field[placeholder], textarea.field[placeholder], .field-wrap > input[placeholder]')].filter((i) => shown(i) && (i as HTMLInputElement).placeholder && !(i as HTMLInputElement).value);
    const fam = (i: Element) => getComputedStyle(i, '::placeholder').fontFamily;
    const counts = new Map<string, number>();
    for (const i of phs) counts.set(fam(i), (counts.get(fam(i)) ?? 0) + 1);
    if (counts.size > 1) {
      const major = [...counts.entries()].sort((x, y) => y[1] - x[1])[0][0];
      for (const i of phs) {
        n++;
        if (fam(i) !== major) push('placeholder-font', i, `자리 글 글꼴 ${fam(i).slice(0, 40)} ≠ 다른 칸 ${major.slice(0, 40)}`, '-');
      }
    }
    // fixed-icon: 글자 크기를 키운 조건(data-text-scale)에서 단추·선택지 안 아이콘·표시가 옆 글자의 0.75배보다 작다(고정 px)  1.4.4 (DF-X05)
    if (document.documentElement.hasAttribute('data-text-scale')) {
      for (const host of document.querySelectorAll('button, [role="button"], label, .row')) {
        if (!shown(host) || behindModal(host)) continue;
        const icon = [...host.querySelectorAll('svg, [aria-hidden="true"]')].find((e) => shown(e) && !srOnly(e) && !textNodes(e).length && e.getBoundingClientRect().height <= 40 && e.getBoundingClientRect().height >= 6);
        const tn = textNodes(host).find((t) => shown(t.parentElement!) && !srOnly(t.parentElement!) && !t.parentElement!.closest('svg'));
        if (!icon || !tn) continue;
        n++;
        const fs = parseFloat(getComputedStyle(tn.parentElement!).fontSize);
        const ih = icon.getBoundingClientRect().height;
        if (ih < fs * 0.75) push('fixed-icon', icon, `아이콘·표시 높이 ${ih.toFixed(0)}px < 옆 글자 ${fs.toFixed(0)}px의 0.75배(글자만 커지고 아이콘은 고정)`, '1.4.4');
      }
    }
    // label-above: 카드 폼 행 라벨은 모든 폭에서 컨트롤 위(DC-21 21-1). 라벨 아랫변 ≤ 값 칸 윗변, 왼쪽 변 같음(±1)
    for (const fr of document.querySelectorAll('.fieldrow')) {
      if (!shown(fr) || behindModal(fr)) continue;
      const lab = fr.querySelector(':scope > .fieldrow-label');
      const val = fr.querySelector(':scope > .fieldrow-value');
      if (!lab || !val || !shown(lab) || !shown(val)) continue;
      n++;
      const lr = lab.getBoundingClientRect();
      const vr = val.getBoundingClientRect();
      if (lr.bottom > vr.top + 1 || Math.abs(lr.left - vr.left) > 1) push('label-above', lab, `라벨 ${Math.round(lr.left)},${Math.round(lr.top)}~${Math.round(lr.bottom)} · 값 칸 ${Math.round(vr.left)},${Math.round(vr.top)}(라벨이 위에 있지 않음)`);
    }
    // choice-hang: 선택지 라벨이 감기면 둘째 줄부터 첫 줄 시작 x(±2)에서, trailing 윗변 = 라벨 첫 줄 윗변(±2)(DC-21 21-3)
    for (const ch of document.querySelectorAll('label.choice, .choice')) {
      if (!shown(ch) || behindModal(ch)) continue;
      const lab = ch.querySelector('.choice-label');
      if (!lab || !shown(lab)) continue;
      const first = textNodes(lab).find((t) => shown(t.parentElement!) && !srOnly(t.parentElement!));
      const rs = first ? lineRects(first) : [];
      if (!rs.length) continue;
      n++;
      const x0 = rs[0].left;
      const off = rs.slice(1).find((r) => Math.abs(r.left - x0) > 2);
      if (off) push('choice-hang', ch, `라벨 첫 줄 x ${Math.round(x0)} · 다른 줄 x ${Math.round(off.left)}(매달린 들여쓰기 아님)`);
      const tr = ch.querySelector('.choice-trailing');
      if (tr && shown(tr)) {
        const top = Math.min(...rs.map((r) => r.top));
        const lt = lab.getBoundingClientRect().top;
        const ref = Math.min(lt, top);
        const trr = tr.getBoundingClientRect();
        const tt = trr.top;
        const lb = lab.getBoundingClientRect().bottom;
        // 좁은 레이아웃은 trailing을 라벨 아래 줄로 내린다(layout.css 두 블록): 그때는 시작 x가 라벨 첫 줄 x(±2)여야 한다
        if (tt >= lb - 1) {
          if (Math.abs(trr.left - x0) > 2) push('choice-hang', tr, `아래 줄 trailing x ${Math.round(trr.left)} · 라벨 첫 줄 x ${Math.round(x0)}(시작이 맞지 않음)`);
        } else if (Math.abs(tt - ref) > 2) push('choice-hang', tr, `trailing 윗변 ${Math.round(tt)} · 라벨 첫 줄 윗변 ${Math.round(ref)}(차 ${Math.round(tt - ref)}px)`);
      }
    }
    out.examined.layout = n;
  };

  // ───────── 자리 표시·불러오는 중(UI 개편 M4, DC-24) ─────────
  // placeholder-like-disabled: forced에서 Skeleton이 테두리 상자(채움 없음)면 꺼진 컨트롤·입력칸으로 읽힌다
  // busy: aria-busy="true" 안에 제목 h2·h3
  const placeholders = (out: Static2Result) => {
    let n = 0;
    if (forced) {
      for (const sk of document.querySelectorAll('.skeleton')) {
        if (!shown(sk) || behindModal(sk)) continue;
        n++;
        const cs = getComputedStyle(sk);
        const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).filter((d) => parseFloat(cs.getPropertyValue(`border-${d.toLowerCase()}-width`)) > 0 && cs.getPropertyValue(`border-${d.toLowerCase()}-style`) !== 'none' && rgba(cs.getPropertyValue(`border-${d.toLowerCase()}-color`))[3] > 0.01);
        const fill = rgba(cs.backgroundColor);
        const filled = fill[3] > 0.5 && ratio(over(fill, canvasColor), canvasColor) >= 1.5;
        if (sides.length || !filled) {
          const why = [sides.length ? `테두리 ${sides.length}변(${cs.borderTopColor})` : '', filled ? '' : '채운 면 없음'].filter(Boolean).join(', ');
          out.findings.push({ check: 'state', kind: 'placeholder-like-disabled', sc: '1.4.11', selector: sel(sk), name: name(sk), value: `forced 자리 표시가 테두리 상자: ${why}(꺼진 컨트롤·입력칸으로 읽힘, 채운 면이어야 함)` });
        }
      }
    }
    out.examined.placeholders = n;
    let b = 0;
    for (const z of document.querySelectorAll('[aria-busy="true"]')) {
      b++;
      for (const h of z.querySelectorAll('h2, h3')) out.findings.push({ check: 'a11y', kind: 'busy', sc: '1.3.1/4.1.3', selector: sel(h), name: name(h), value: `aria-busy 영역 ${short(z)} 안의 제목(불러오는 동안 구조가 숨는다)` });
    }
    out.examined.busy = b;
  };

  /** 설정 행(.row)의 윗변·높이(layout/load-shift). 문서 스크롤 기준이 아니라 화면 기준(같은 스크롤에서 비교한다) */
  const rows = (): RowSnap[] => {
    const seen = new Map<string, number>();
    return [...document.querySelectorAll('.row')]
      .filter((r) => shown(r) && !behindModal(r))
      .map((r) => {
        const base = (r.querySelector('.row-label')?.textContent ?? '').trim() || '(라벨 없음)';
        const k = seen.get(base) ?? 0;
        seen.set(base, k + 1);
        const rr = r.getBoundingClientRect();
        return { key: k ? `${base}#${k}` : base, top: rr.top, height: rr.height, selector: sel(r) };
      });
  };

  // ───────── 영역 쌍(상태 구별, 속성이 아닌 영역으로 나뉘는 상태) ─────────
  /** (x, y)에 실제로 칠해진 면 색: 겹친 요소들의 배경을 아래에서 위로 합친다 */
  const paintedAt = (x: number, y: number) =>
    withHitTesting(() => {
      let acc = canvasColor;
      for (const e of [...document.elementsFromPoint(x, y)].reverse()) {
        const c = rgba(getComputedStyle(e).backgroundColor);
        if (c[3] > 0.01) acc = over(c, acc);
      }
      return acc;
    });
  // ───────── 단추 변형·정렬·링크(UI 개편 M2, DC-14·DC-15) ─────────
  // primary-count  한 층(대화상자·시트·토스트 줄, 그 밖은 화면 하나)에 보이는 채움 단추(.btn-primary)가 둘 이상  (DC-14 14.1, T14.1)
  // row-mix        행 끝·카드 줄 끝 묶음(.row-control·.fieldrow-actions) 안의 단추 변형(primary·secondary·ghost)이 섞였다  (14.2·14.4, DF-30, T14.2)
  // edge-inline    줄 시작 링크의 글자 잉크 x, 테두리 단추(secondary)의 상자 왼쪽·오른쪽 변이 열 정렬선(가장 가까운 행·알림 도움말 줄·
  //                카드 폼 행·로그인 패널의 내용 변)에서 1px 넘게 어긋났다. 12px 넘게 떨어진 것은 줄 시작·끝이 아니라(앞뒤에 다른 것) 보지 않는다
  //                (14.5, DF-52, T14.3)
  // forced-box     링크에 상자(보이는 테두리·면)가 있다. 링크는 글자색 + 밑줄뿐이다(DC-15, DF-51, T15.3)
  // gap            같은 줄의 이웃 링크 사이가 16px 미만(DC-15 [우리 값], T15.3)
  const variants = (out: Static2Result) => {
    const counts = { variant: 0, align: 0, link: 0 };
    const push = (check: 'variant' | 'align' | 'link', kind: string, el: Element, value: string, sc = '1.3.1') =>
      out.findings.push({ check, kind, sc, selector: sel(el), name: name(el), value });
    const vis = (q: string) => [...document.querySelectorAll(q)].filter((e) => shown(e) && !srOnly(e) && !behindModal(e) && !e.closest('[inert]'));
    const layerOf = (el: Element) => el.closest('[aria-modal="true"], dialog[open], [role="dialog"], [role="alertdialog"], .toaster') ?? document.body;

    const byLayer = new Map<Element, Element[]>();
    for (const b of vis('.btn-primary')) byLayer.set(layerOf(b), [...(byLayer.get(layerOf(b)) ?? []), b]);
    for (const bs of byLayer.values()) {
      counts.variant++;
      if (bs.length > 1) for (const b of bs.slice(1)) push('variant', 'primary-count', b, `한 층에 채움 단추 ${bs.length}개(${bs.map((x) => name(x)).join(' · ')})`);
    }

    const kindOf = (b: Element) => (b.classList.contains('btn-primary') ? 'primary' : b.classList.contains('btn-ghost') ? 'ghost' : 'secondary');
    // 작업 행 동작 줄(.job-actions)도 한 줄 끝 묶음이다(UI 개편 DC-52 T52.5, 1부 이름 재사용)
    for (const g of vis('.row-control, .fieldrow-actions, .job-actions')) {
      const bs = [...g.querySelectorAll('.btn')].filter((b) => shown(b) && b.parentElement?.closest('.row-control, .fieldrow-actions, .job-actions') === g);
      if (bs.length < 2) continue;
      counts.variant++;
      const kinds = [...new Set(bs.map(kindOf))];
      if (kinds.length > 1) push('variant', 'row-mix', g, `한 줄 끝 묶음의 단추 변형이 섞임: ${bs.map((b) => `${name(b)}=${kindOf(b)}`).join(' · ')}`);
    }

    // 알림(.notice) 안 단추의 열은 그 알림의 내용 상자다(알림 패딩 12px 안쪽이 정렬선, UI 개편 M3: 행 안 오류 알림의 [다시 시도])
    const COLUMN = '.notice-help, .notice, .fieldrow, .row, .login .panel';
    const contentBox = (c: Element) => {
      const r = c.getBoundingClientRect();
      const cs = getComputedStyle(c);
      return {
        left: r.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth),
        right: r.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth),
      };
    };
    const inkLeft = (el: Element): number | null => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = w.nextNode(); t; t = w.nextNode()) {
        const s = t.textContent ?? '';
        const i = s.search(/\S/);
        if (i < 0) continue;
        const rg = document.createRange();
        rg.setStart(t, i);
        rg.setEnd(t, i + 1);
        const rr = rg.getBoundingClientRect();
        if (rr.width > 0) return rr.left;
      }
      return null;
    };
    const LINKS = '.text-link, [role="link"], a[href]';
    for (const el of vis(`${LINKS}, .btn:not(.btn-ghost):not(.btn-primary)`)) {
      const c = el.parentElement?.closest(COLUMN);
      if (!c) continue;
      const box = contentBox(c);
      const r = el.getBoundingClientRect();
      const isLink = !el.classList.contains('btn');
      const x = isLink ? inkLeft(el) : r.left;
      if (x == null) continue;
      counts.align++;
      const dl = x - box.left;
      if (Math.abs(dl) > 1 && Math.abs(dl) <= 12)
        push('align', 'edge-inline', el, `${isLink ? '링크 글자 잉크' : '테두리 단추 상자 왼쪽 변'} x ${x.toFixed(1)} · 열 시작선 ${box.left.toFixed(1)}(차이 ${dl.toFixed(1)}px)`, '1.3.2');
      // 단추 묶음이 열 시작선에서 시작하면(좁은 창에서 조작 칸이 아래 줄로 내려와 라벨과 같은 왼쪽 변에 선 것, DC-14 14.5) 그 줄은 왼쪽 정렬이라
      // 마지막 단추의 오른쪽 변은 정렬선이 아니다(라벨 길이·창 폭에 따라 우연히 끝선 근처에 올 뿐)
      // 알림 동작 줄(.notice-actions)도 같다: 좁아서 글 아래로 내려오면 알림 내용 시작선에서 시작하는 왼쪽 정렬 줄이다
      const group = el.closest('.row-control, .fieldrow-actions, .notice-actions');
      const leftAligned = group != null && group !== c && Math.abs(group.getBoundingClientRect().left - box.left) <= 1;
      if (!isLink && !leftAligned) {
        const dr = box.right - r.right;
        if (Math.abs(dr) > 1 && Math.abs(dr) <= 12)
          push('align', 'edge-inline', el, `테두리 단추 상자 오른쪽 변 ${r.right.toFixed(1)} · 열 끝선 ${box.right.toFixed(1)}(차이 ${dr.toFixed(1)}px)`, '1.3.2');
      }
    }

    // ghost-edge  가로 flex 줄의 유령 단추(.btn-ghost)가 그 줄의 마지막(뒤에 같은 줄 형제가 없음)인데, 보이는 끝(테두리가 안 보이면 글자 쪽 안쪽 여백 끝,
    //             강제 색처럼 테두리가 보이면 상자 오른쪽 변)이 부모 내용 상자 끝선에서 1px 넘게 12px 이내로 어긋났다(UI 개편 F6-M4 화면 리뷰:
    //             제목 줄과 카드 동작 줄. 목록 제목 줄이 감겨 [완료 항목 지우기]가 줄 끝이 됐는데 edge-end 보정이 빠져 6px 안쪽, #346: 카드 동작 줄이 감겨
    //             [열기]가 줄 끝이 됐는데 7px 안쪽). 12px 넘게 떨어진 것은 끝에 붙인 단추가 아니라 보지 않는다
    for (const b of vis('.btn-ghost')) {
      const p = b.parentElement;
      if (!p) continue;
      const pcs = getComputedStyle(p);
      // 감기는 줄(flex-wrap)만: 감기지 않는 끼움 칸(툴바 slot 등)의 마지막 자식은 줄 끝이 아니다(뒤에 부모의 형제가 이어진다)
      if (!/flex/.test(pcs.display) || !pcs.flexDirection.startsWith('row') || pcs.flexWrap === 'nowrap') continue;
      // 카드 동작 줄(.job-actions)은 묶음(앞·끝·나가기 덩어리)이 겹친 감기는 줄이라 줄 끝선은 동작 줄 내용 상자이고, 같은 줄 형제는
      // 묶음을 건너 DOM 순서로 다음 단추다(묶음 상자는 내용 크기라 그 끝선은 줄 끝선이 아니다). 그 밖에는 제목 줄(제목 요소를 바로 품은 감기는 줄)만 본다
      const actions = p.closest('.job-actions');
      if (!actions && !p.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4')) continue;
      const r = b.getBoundingClientRect();
      let sameLine = false;
      const after = actions
        ? [...actions.querySelectorAll('button')].filter((n) => b.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)
        : (() => {
            const xs: Element[] = [];
            for (let n = b.nextElementSibling; n; n = n.nextElementSibling) xs.push(n);
            return xs;
          })();
      for (const n of after) {
        if (!shown(n) || srOnly(n)) continue;
        const nr = n.getBoundingClientRect();
        if (nr.width === 0 && nr.height === 0) continue;
        sameLine = Math.min(r.bottom, nr.bottom) - Math.max(r.top, nr.top) > 0;
        break;
      }
      if (sameLine) continue;
      const bcs = getComputedStyle(b);
      const bw = parseFloat(bcs.borderRightWidth);
      const bordered = bw > 0 && bcs.borderRightStyle !== 'none' && bcs.borderRightStyle !== 'hidden' && rgba(bcs.borderRightColor)[3] > 0.01;
      const end = bordered ? r.right : r.right - bw - parseFloat(bcs.paddingRight);
      const colEnd = contentBox(actions ?? p).right;
      const d = colEnd - end;
      counts.align++;
      if (Math.abs(d) > 1 && Math.abs(d) <= 12)
        push('align', 'ghost-edge', b, `줄 끝 유령 단추의 보이는 끝 ${end.toFixed(1)}(${bordered ? '테두리' : '글자 쪽 여백 끝'}) · 줄 끝선 ${colEnd.toFixed(1)}(차이 ${d.toFixed(1)}px)`, '1.3.2');
    }

    const links = vis(LINKS);
    for (const el of links) {
      counts.link++;
      const cs = getComputedStyle(el);
      const sides = ['Top', 'Right', 'Bottom', 'Left'] as const;
      const border = sides.some((s) => {
        const k = s as 'Top';
        return parseFloat(cs[`border${k}Width`]) > 0 && cs[`border${k}Style`] !== 'none' && cs[`border${k}Style`] !== 'hidden' && rgba(cs[`border${k}Color`])[3] > 0.01;
      });
      const bg = rgba(cs.backgroundColor);
      const fill = bg[3] > 0.01 && hex(over(bg, backdrop(el.parentElement))) !== hex(backdrop(el.parentElement));
      if (border || fill) push('link', 'forced-box', el, `링크에 상자: ${border ? `테두리 ${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}` : ''}${border && fill ? ' · ' : ''}${fill ? `면 ${cs.backgroundColor}` : ''}`, '1.4.1');
    }
    for (const a of links) {
      const ra = a.getBoundingClientRect();
      let best: { b: Element; gap: number } | null = null;
      for (const b of links) {
        if (b === a || b.parentElement !== a.parentElement) continue;
        const rb = b.getBoundingClientRect();
        const overlapY = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (overlapY < Math.min(ra.height, rb.height) / 2) continue; // 다른 줄
        const gap = rb.left - ra.right;
        if (gap < -1) continue; // 왼쪽 이웃(그쪽에서 본다)
        if (!best || gap < best.gap) best = { b, gap };
      }
      if (best && best.gap < 15.5) push('link', 'gap', best.b, `이웃 링크 ${name(a)}와 사이 ${best.gap.toFixed(1)}px(< 16)`, '2.5.8');
    }
    out.examined.variant = counts.variant;
    out.examined.align = counts.align;
    out.examined.link = counts.link;
  };

  // ---------- Notice 톤 아이콘(UI 개편 M3, DC-16 R16-1, T16.4) ----------
  // icon-missing  보이는 .notice(inline·banner·row·toast)의 바로 아래 자식에 보이는 아이콘(svg.icon)이 정확히 하나가 아니다.
  //               톤마다 아이콘이 하나로 정해져 있다(info=info, success=circle-check, warning=triangle-alert, danger=circle-x,
  //               예외 clipboard-paste). 아이콘이 없으면 톤이 색 하나로만 전해진다(1.4.1)
  const notices = (out: Static2Result) => {
    let n = 0;
    for (const el of document.querySelectorAll('.notice')) {
      if (!shown(el) || srOnly(el) || el.closest('[inert]')) continue;
      n++;
      const icons = [...el.children].filter((c) => c.matches('svg.icon, .icon') && shown(c));
      if (icons.length !== 1) out.findings.push({ check: 'notice', kind: 'icon-missing', sc: '1.4.1', selector: sel(el), name: name(el), value: `톤 아이콘 ${icons.length}개(정확히 1개여야 한다)` });
      // actions-end  배너의 동작 줄(.notice-actions)이 감겼을 때 마지막 [✕](.icon-btn)의 오른끝이 동작 줄 안쪽 오른끝에서 떨어졌다.
      //              아주 크게 320에서 [✕]가 다음 줄 왼쪽에 홀로 떨어졌다(M20 캡처 리뷰 F1). 감긴 글자 단추는 열 시작선에 둔다
      //              (줄 전체 끝 정렬은 B6 둘째 단추를 시작선에서 어긋나게 해 align/edge-inline에 걸렸다) → [✕]만 본다
      const acts = el.matches('.notice-banner') ? [...el.children].find((c) => c.matches('.notice-actions')) : undefined;
      if (acts && shown(acts)) {
        const items = [...acts.children].filter((c) => shown(c) && c.getBoundingClientRect().width > 0);
        const ar = acts.getBoundingClientRect();
        const end = ar.right - parseFloat(getComputedStyle(acts).paddingRight || '0');
        const lines: DOMRect[][] = [];
        for (const r of items.map((c) => c.getBoundingClientRect())) {
          const line = lines.find((l) => Math.min(l[0].bottom, r.bottom) - Math.max(l[0].top, r.top) > Math.min(l[0].height, r.height) / 2);
          if (line) line.push(r);
          else lines.push([r]);
        }
        const last = items.at(-1);
        if (lines.length > 1 && last?.matches('.icon-btn')) {
          const right = last.getBoundingClientRect().right;
          if (end - right > 1.5) out.findings.push({ check: 'notice', kind: 'actions-end', sc: '1.3.2', selector: sel(acts), name: name(el), value: `감긴 동작 줄(${lines.length}줄)의 [✕] 오른끝 ${Math.round(right)}이 줄 끝 ${Math.round(end)}에서 ${Math.round(end - right)}px 떨어짐` });
        }
      }
    }
    out.examined.notice = n;
  };

  // ---------- 도움말 링크 자리(UI 개편 M12, DC-27 T27.4·DC-84 ③) ----------
  // consistent-order  로그인 패널(section[data-login-state])의 보이는 부분([data-login-part])이 정해진 상대 순서
  //                   (제목 → 본문 → 채널 행 → 힌트 → 도움말 링크 → 조건 문장 → 단추 묶음 → 다른 계정 줄)를 벗어났거나,
  //                   거부(denied) 화면에 도움말 링크가 없거나, 도움말 링크 바로 다음이 조건 문장·단추 묶음이 아니다.
  //                   네 거부 화면이 같은 순서를 지켜야 위치로 링크를 찾는다(3.2.6 Consistent Help)
  const helpOrder = (out: Static2Result) => {
    const ORDER = ['title', 'body', 'channel', 'hint', 'help', 'condition', 'buttons', 'other'];
    let n = 0;
    for (const panel of document.querySelectorAll('section[data-login-state]')) {
      if (!shown(panel)) continue;
      const parts = [...panel.querySelectorAll('[data-login-part]')].filter((e) => shown(e));
      const names = parts.map((e) => e.getAttribute('data-login-part') ?? '');
      const helpAt = names.indexOf('help');
      const denied = panel.getAttribute('data-login-state') === 'denied';
      if (!denied && helpAt < 0) continue;
      n++;
      const push = (value: string) => out.findings.push({ check: 'help', kind: 'consistent-order', sc: '3.2.6', selector: sel(panel), name: name(panel), value });
      const idx = names.map((x) => ORDER.indexOf(x));
      const bad = idx.findIndex((v, i) => v < 0 || (i > 0 && v <= idx[i - 1]));
      if (bad >= 0) push(`부분 순서 ${names.join(' → ')}(${names[bad]} 자리가 어긋남)`);
      if (denied && helpAt < 0) push(`거부 화면에 도움말 링크 없음: ${names.join(' → ')}`);
      if (helpAt >= 0 && !['condition', 'buttons'].includes(names[helpAt + 1] ?? '')) push(`도움말 링크 다음이 ${names[helpAt + 1] ?? '없음'}(조건 문장·단추 묶음이어야)`);
    }
    out.examined.help = n;
  };

  const regions = (out: Static2Result, pairs: { name: string; inside: string; outside: string; row?: string }[]) => {
    let n = 0;
    for (const p of pairs) {
      const a = [...document.querySelectorAll(p.inside)].find((e) => shown(e) && !behindModal(e));
      const b = [...document.querySelectorAll(p.outside)].find((e) => shown(e) && !behindModal(e) && e.getBoundingClientRect().width > 4);
      const rowEl0 = p.row ? [...document.querySelectorAll(p.row)].find((e) => shown(e)) : null;
      if (!a || (!b && !rowEl0)) continue;
      n++;
      const ar0 = a.getBoundingClientRect();
      // 안 점의 가로 범위는 row(트랙)와 겹치는 부분만 본다: 고른 구간이 통째로 보이는 범위 밖이면(같은 쪽 밖 손잡이 둘, UI 개편 M16) 안쪽 면이 화면에 없다
      const rowBox = rowEl0?.getBoundingClientRect();
      const ar = rowBox ? new DOMRect(Math.max(ar0.left, rowBox.left), ar0.top, Math.min(ar0.right, rowBox.right) - Math.max(ar0.left, rowBox.left), ar0.height) : ar0;
      if (rowBox && ar.width < 4) {
        out.notes.push(`regions ${p.name}: 안쪽이 보이는 범위 밖이라 건너뜀`);
        continue;
      }
      // 밖 점: outside 요소가 있으면 그 가운데, 없으면(forced에서 흐림 막을 숨김) row 안에서 inside 가로 범위 밖의 가운데
      const rr0 = rowEl0?.getBoundingClientRect();
      const br = b ? b.getBoundingClientRect() : ar.left - rr0!.left > 8 ? new DOMRect(rr0!.left, rr0!.top, ar.left - rr0!.left, rr0!.height) : new DOMRect(ar.right, rr0!.top, rr0!.right - ar.right, rr0!.height);
      // 세로 위치: row가 있으면 그 줄의 가운데(가는 선 요소로 가로 범위만 잡을 때)
      const rowEl = p.row ? [...document.querySelectorAll(p.row)].find((e) => shown(e)) : null;
      const ry = rowEl ? (rowEl.getBoundingClientRect().top + rowEl.getBoundingClientRect().bottom) / 2 : null;
      const py = ry ?? (ar.top + ar.bottom) / 2;
      if (py < 0 || py >= innerHeight || ar.right < 0 || ar.left >= innerWidth) {
        out.notes.push(`regions ${p.name}: 화면 밖이라 건너뜀`);
        continue;
      }
      const ca = paintedAt((ar.left + ar.right) / 2, ry ?? (ar.top + ar.bottom) / 2);
      const cb = paintedAt((br.left + br.right) / 2, ry ?? (br.top + br.bottom) / 2);
      const rr = ratio(ca, cb);
      // 기준: 보통 1.1:1(면이 다르다), forced는 3:1(UI 개편 M16 DC-46 ① T46.1: 안 Highlight·밖 Canvas 칠은 비텍스트 대비로 구별)
      const min = forced ? 3 : 1.1;
      if (rr < min) out.findings.push({ check: 'state', kind: 'region-same', sc: '1.4.1/1.4.11', selector: sel(a), name: p.name, value: `${p.name}: 안 ${hex(ca)} / 밖 ${hex(cb)} 대비 ${rr.toFixed(2)}:1(기준 ${min}:1, 면으로 구별 안 됨)` });
    }
    out.examined.regions = n;
  };

  // ───────── overlay(DC-32 끌어 놓기 덮개) ─────────
  //   underlay-contrast  반투명 막 아래 본문 글자 줄이 막을 지나 2:1 초과(라이트·다크만, forced는 결정 밖)  T32.5
  //   dash-inset         덮개 점선 바깥 변이 창 가장자리에서 4~8px(±1) 밖                                    T32.3
  //   pill-edge          알약이 창 네 변에서 8px 안으로 들어옴                                                 T32.6
  //   nontext/pill-edge  알약 경계(면·테두리) 대비 < 3:1(forced 포함)                                          T32.4
  const overlay = (out: Static2Result, texts: { t: Text; p: Element; rects: DOMRect[] }[]) => {
    let n = 0;
    for (const ov of document.querySelectorAll('.drop-overlay')) {
      if (!shown(ov)) continue;
      const scrim = scrimOf(ov);
      if (scrim && !forced) {
        for (const { p } of texts) {
          if (ov.contains(p) || behindModal(p)) continue;
          n++;
          const u = underScrim(p, scrim);
          if (u > 2) out.findings.push({ check: 'overlay', kind: 'underlay-contrast', sc: '1.4.3', selector: sel(p), name: name(p), value: `막 아래 글자 대비 ${u.toFixed(2)}:1(2:1 이하여야)` });
        }
      }
      const c = getComputedStyle(ov, '::before');
      if (c.content !== 'none' && c.content !== 'normal') {
        n++;
        const bad = ([['위', c.top], ['오른쪽', c.right], ['아래', c.bottom], ['왼쪽', c.left]] as const).filter(([, v]) => !(parseFloat(v) >= 3 && parseFloat(v) <= 9));
        if (bad.length) out.findings.push({ check: 'overlay', kind: 'dash-inset', sc: '1.4.10', selector: sel(ov), name: '', value: `점선 안쪽 거리 4~8px 밖: ${bad.map(([k, v]) => `${k} ${v}`).join(', ')}` });
      }
      const pill = ov.querySelector('.drop-label');
      if (pill && shown(pill)) {
        n++;
        const r = pill.getBoundingClientRect();
        const gaps = { 위: r.top, 오른쪽: vw - r.right, 아래: vh - r.bottom, 왼쪽: r.left };
        const near = Object.entries(gaps).filter(([, g]) => g < 8 - 0.5);
        if (near.length) out.findings.push({ check: 'overlay', kind: 'pill-edge', sc: '1.4.10', selector: sel(pill), name: name(pill), value: `알약이 창 가장자리에서 8px 안: ${near.map(([k, g]) => `${k} ${g.toFixed(1)}px`).join(', ')}` });
        const cs = getComputedStyle(pill);
        const outside = backdrop(ov);
        const b = bordered(pill);
        const borders = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor].filter((_, i) => b[i]).map((x) => ratio(over(rgba(x), outside), outside));
        const fill = ratio(over(rgba(cs.backgroundColor), outside), outside);
        const best = Math.max(fill, borders.length ? Math.min(...borders) : 1);
        if (best < 3) out.findings.push({ check: 'nontext', kind: 'pill-edge', sc: '1.4.11', selector: sel(pill), name: name(pill), value: `알약 경계 대비 ${best.toFixed(2)}:1(면 ${fill.toFixed(2)}, 테두리 ${borders.length ? Math.min(...borders).toFixed(2) : '없음'}, 뒤 ${hex(outside)})` });
      }
    }
    out.examined.overlay = n;
  };

  // ───────── frame(DC-01·DC-02 앱 틀) ─────────
  //   layout/column-align  툴바 .col과 본문 열(PageContainer .col)의 왼쪽·오른쪽 변 차 > 1px   T02.1
  //   a11y/app-name        툴바 접근 트리에 앱 이름이 두 번 이상(마크는 장식이라 한 번)        T01.4
  //   기록(notes): [←]·앱 이름 시작 x, 본문 한 줄 최대 글자 수(T02.3, 실패 아님)
  const frame = (out: Static2Result) => {
    const bar = document.querySelector('header.toolbar > .col');
    const col = document.querySelector('main.main .col');
    if (!bar || !col || !shown(bar) || !shown(col)) return;
    const a = bar.getBoundingClientRect();
    const b = col.getBoundingClientRect();
    const bs = getComputedStyle(bar);
    const cs = getComputedStyle(col);
    // 열 안쪽 변(padding 안) 끼리 비교한다: 툴바 글자 x = 본문 글자 x
    const inner = (r: DOMRect, st: CSSStyleDeclaration) => [r.left + parseFloat(st.paddingLeft), r.right - parseFloat(st.paddingRight)];
    const [al, ar] = inner(a, bs);
    const [bl, br] = inner(b, cs);
    // 본문 열에 세로 스크롤 막대가 있으면 그 폭만큼 오른쪽 변이 안쪽이다(스크롤 막대는 대상에서 뺀다)
    const main = document.querySelector('main.main') as HTMLElement;
    const sb = main.offsetWidth - main.clientWidth;
    const dl = Math.abs(al - bl);
    const dr = Math.abs(ar - br) - sb;
    out.examined['column-align'] = 1;
    if (dl > 1 || dr > 1) out.findings.push({ check: 'layout', kind: 'column-align', sc: '1.3.2', selector: sel(bar), name: '', value: `툴바 열 ${al.toFixed(1)}~${ar.toFixed(1)} / 본문 열 ${bl.toFixed(1)}~${br.toFixed(1)}(스크롤 막대 ${sb}px)` });
    const title = document.querySelector('header.toolbar')?.textContent ?? '';
    const appName = document.querySelector('header.toolbar .app-name')?.textContent?.trim();
    if (appName) {
      const count = title.split(appName).length - 1 + [...document.querySelectorAll('header.toolbar [aria-label], header.toolbar img[alt]')].filter((e) => (e.getAttribute('aria-label') ?? e.getAttribute('alt')) === appName).length;
      if (count !== 1) out.findings.push({ check: 'a11y', kind: 'app-name', sc: '1.1.1', selector: 'header.toolbar', name: appName, value: `툴바에 앱 이름 ${count}회` });
    }
    const start = bar.querySelector('.edge-start, .app-name');
    if (start) out.notes.push(`frame: 툴바 시작 x ${start.getBoundingClientRect().left.toFixed(1)}(${start.classList.contains('app-name') ? '앱 이름' : '[←]'}), 창 ${vw}`);
    // 본문 한 줄 최대 글자 수(T02.3 기록, 실패 아님): 본문 열의 보이는 글자 노드마다 줄 상자(Range.getClientRects) 폭을
    // 그 노드의 평균 글자 폭으로 나눈 값의 최댓값. 글자 폭 평균으로 센 추정치다(수치 추론)
    let maxChars = 0;
    const walker = document.createTreeWalker(col, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const len = (n.textContent ?? '').trim().length;
      if (len < 2) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      const rects = [...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0);
      const total = rects.reduce((sum, x) => sum + x.width, 0);
      if (!total) continue;
      const perChar = total / len;
      for (const x of rects) maxChars = Math.max(maxChars, Math.round(x.width / perChar));
    }
    out.notes.push(`frame: 본문 한 줄 최대 글자 수(추정) ${maxChars}, 창 ${vw}`);
  };

  // ───────── toast 자리·묶음(UI 개편 M9, DC-61 T61.3·T61.8·T61.9, DC-60 T60.20) ─────────
  //   toast/place          장 가운데 x = 열(.toaster > .col) 안쪽 가운데 ±1, 장 폭 ≤ 열 안쪽 폭 + 1
  //   toast/close-row      [✕] 위끝 − 장 위끝 ≤ 장 위 안쪽 여백 + 1(둘째 줄로 밀리지 않음)
  //   toast/band           묶음 위끝 − 툴바 아래끝 ≥ --control-h − 1(툴바 아래 한 줄 높이는 비운다)
  //   toast/covers-toolbar 묶음과 툴바(header.toolbar) 겹침 0
  //   toast/covers-footer  고정(sticky) 카드 바닥 줄이 보이면 묶음 아래끝 ≤ 그 줄 위끝 + 1(T61.3 "바닥 줄 위로", M9 리뷰 D4)
  //   toast/clip-edge      묶음이 넘치지 않는데 스크롤 영역(overflow ≠ visible)이라 맨 아래 장 테두리·그림자를 자름(M9 리뷰 D3)
  const toastGeometry = (out: Static2Result) => {
    const all = [...document.querySelectorAll('.notice-toast')].filter((t) => shown(t) && !t.closest('[data-leaving], [aria-hidden="true"]'));
    if (!all.length) return;
    // 자리·묶음은 띄운 토스트(.toaster 안)만, [✕] 줄은 갤러리 견본까지
    const cards = all.filter((t) => t.closest('.toaster'));
    let n = 0;
    const col = document.querySelector('.toaster > .col');
    if (col && cards.length) {
      const cs = getComputedStyle(col);
      const cr = col.getBoundingClientRect();
      const left = cr.left + parseFloat(cs.paddingLeft);
      const right = cr.right - parseFloat(cs.paddingRight);
      for (const t of cards) {
        n++;
        const r = t.getBoundingClientRect();
        const dx = Math.abs((r.left + r.right) / 2 - (left + right) / 2);
        if (dx > 1 || r.width > right - left + 1) out.findings.push({ check: 'toast', kind: 'place', sc: '1.4.10', selector: sel(t), name: name(t), value: `장 ${Math.round(r.left)}~${Math.round(r.right)}, 열 안쪽 ${Math.round(left)}~${Math.round(right)}` });
      }
    }
    for (const t of all) {
      const x = t.querySelector('.notice-close');
      if (!x) continue;
      n++;
      // 위 안쪽 여백 = 테두리 + 위 패딩(forced는 테두리가 굵다)
      const tcs = getComputedStyle(t);
      const pad = (parseFloat(tcs.paddingTop) || 0) + (parseFloat(tcs.borderTopWidth) || 0);
      const d = x.getBoundingClientRect().top - t.getBoundingClientRect().top;
      if (d > pad + 1) out.findings.push({ check: 'toast', kind: 'close-row', sc: '1.3.2', selector: sel(x), name: name(t), value: `[✕] 위끝이 장 위끝에서 ${Math.round(d)}px(위 안쪽 여백 ${Math.round(pad)})` });
    }
    const band = cards[0]?.closest('.toast-band');
    const bar = document.querySelector('header.toolbar');
    if (band && bar && shown(bar)) {
      n++;
      const br = band.getBoundingClientRect();
      const tr = bar.getBoundingClientRect();
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--control-h, 0px)';
      document.body.append(probe);
      const ch = probe.getBoundingClientRect().height;
      probe.remove();
      const ox = Math.min(br.right, tr.right) - Math.max(br.left, tr.left);
      const oy = Math.min(br.bottom, tr.bottom) - Math.max(br.top, tr.top);
      if (ox > 0 && oy > 0) out.findings.push({ check: 'toast', kind: 'covers-toolbar', sc: '1.4.10', selector: sel(band), name: '', value: `묶음 ${Math.round(br.top)}~${Math.round(br.bottom)}가 툴바 ${Math.round(tr.top)}~${Math.round(tr.bottom)}와 겹침` });
      else if (br.top - tr.bottom < ch - 1) out.findings.push({ check: 'toast', kind: 'band', sc: '1.4.10', selector: sel(band), name: '', value: `묶음 위끝 − 툴바 아래끝 ${Math.round(br.top - tr.bottom)} < --control-h ${Math.round(ch)}` });
    }
    if (band) {
      n++;
      const bcs = getComputedStyle(band);
      const kids = [...band.children] as HTMLElement[];
      const content = kids.reduce((s, k) => s + k.offsetHeight, 0) + (parseFloat(bcs.rowGap) || 0) * Math.max(0, kids.length - 1);
      if (bcs.overflowY !== 'visible' && content <= (band as HTMLElement).clientHeight + 1)
        out.findings.push({ check: 'toast', kind: 'clip-edge', sc: '1.4.11', selector: sel(band), name: '', value: `넘치지 않는 묶음(내용 ${Math.round(content)} ≤ ${(band as HTMLElement).clientHeight})이 overflow-y ${bcs.overflowY}라 장 가장자리를 자름` });
      const foot = document.querySelector('.main .card-footer');
      if (foot && shown(foot) && getComputedStyle(foot).position === 'sticky') {
        const fr = foot.getBoundingClientRect();
        const br = band.getBoundingClientRect();
        const vh = document.documentElement.clientHeight;
        const ox = Math.min(br.right, fr.right) - Math.max(br.left, fr.left);
        if (fr.top < vh && fr.bottom > 0 && ox > 0 && br.bottom > fr.top + 1 && br.top < fr.bottom)
          out.findings.push({ check: 'toast', kind: 'covers-footer', sc: '1.4.10', selector: sel(band), name: '', value: `묶음 아래끝 ${Math.round(br.bottom)}가 고정 바닥 줄 ${Math.round(fr.top)}~${Math.round(fr.bottom)}에 걸침` });
      }
    }
    out.examined['toast-geometry'] = n;
  };

  // ───────── toast 쌓기(UI 개편 M9b, DC-60 T60.11·T60.12: 하네스 장면 x-toast-stack-next에서 같은 단언) ─────────
  //   toast/stack-order    새 장(아래 것)의 아래끝이 앞 장 아래끝보다 아래가 아님(새 것이 아래 가장자리, DC-60 ②)
  //   toast/stack-gap      이웃 장 사이 간격이 16 ± 1px 밖(장끼리 겹치면 stack-overlap)
  //   toast/stack-overlap  이웃 장이 겹침
  //   toast/stack-room     스크롤 영역 아래 여백(.toast-room) ≠ 묶음 높이 + 바닥 줄 위로 올린 높이(± 1px, DC-60 ⑧)
  //   들어오고 나가는 장(data-leaving)은 빼고 잰다. 묶음이 넘쳐 스크롤해도 이웃 장 사이 거리는 같다
  const toastStack = (out: Static2Result) => {
    const toaster = document.querySelector('.toaster');
    const band = toaster?.querySelector('.toast-band');
    if (!toaster || !band) return;
    const cards = [...band.querySelectorAll(':scope > .toast-card:not([data-leaving]) .notice-toast')].filter((t) => shown(t));
    if (!cards.length) return;
    let n = 0;
    const gapPx = 16;
    for (let i = 1; i < cards.length; i++) {
      n++;
      const a = cards[i - 1].getBoundingClientRect();
      const b = cards[i].getBoundingClientRect();
      const nm = name(cards[i]);
      if (b.bottom <= a.bottom) {
        // 순서가 뒤집혔으면 간격·겹침은 뜻이 없다(같은 결함을 두 번 세지 않는다)
        out.findings.push({ check: 'toast', kind: 'stack-order', sc: '1.3.2', selector: sel(cards[i]), name: nm, value: `새 장 아래끝 ${Math.round(b.bottom)} ≤ 앞 장 아래끝 ${Math.round(a.bottom)}` });
        continue;
      }
      const gap = b.top - a.bottom;
      if (gap < -0.5) out.findings.push({ check: 'toast', kind: 'stack-overlap', sc: '1.4.10', selector: sel(cards[i]), name: nm, value: `앞 장과 ${Math.round(-gap)}px 겹침` });
      else if (Math.abs(gap - gapPx) > 1) out.findings.push({ check: 'toast', kind: 'stack-gap', sc: '1.3.2', selector: sel(cards[i]), name: nm, value: `앞 장과 사이 ${gap.toFixed(1)}px(16 ± 1이어야)` });
    }
    const room = document.querySelector('.toast-room');
    if (room) {
      n++;
      const lift = parseFloat(getComputedStyle(toaster).getPropertyValue('--p')) || 0;
      const want = band.getBoundingClientRect().height + lift;
      const got = room.getBoundingClientRect().height;
      if (Math.abs(got - want) > 1) out.findings.push({ check: 'toast', kind: 'stack-room', sc: '1.4.10', selector: sel(room), name: '', value: `아래 여백 ${got.toFixed(1)} ≠ 묶음 높이 + 올림 ${want.toFixed(1)}` });
    }
    out.examined['toast-stack'] = n;
  };

  // ───────── 열린 메뉴 항목 가림(UI 개편 M9b, 개정 13 ①: 메뉴가 토스트 위) ─────────
  //   menu/covered  열린 메뉴(role=menu)의 항목이 다른 층(토스트 등)에 덮이거나 포인터가 닿지 않는다(가운데, 또는 모서리 안쪽 5점 가운데 2점 이상).
  //                 덮임은 칠(withHitTesting으로 pointer-events: none 층까지)과 실제 포인터 판정(elementFromPoint) 둘 다 본다.
  //                 뷰포트 밖 점은 재지 않는다(창 밖은 다른 점검 몫). 대화상자 뒤 메뉴는 보지 않는다
  const menuCover = (out: Static2Result) => {
    const items = [...document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] [role="menuitemradio"], [role="menu"] [role="menuitemcheckbox"]')].filter(
      (e) => shown(e) && !behindModal(e) && !e.closest('[inert]'),
    );
    let n = 0;
    for (const el of items) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      n++;
      const i = 2;
      const pts: [number, number][] = [
        [(r.left + r.right) / 2, (r.top + r.bottom) / 2],
        [r.left + i, r.top + i],
        [r.right - i, r.top + i],
        [r.left + i, r.bottom - i],
        [r.right - i, r.bottom - i],
      ];
      const covs: string[] = [];
      let center = false;
      pts.forEach(([x, y], k) => {
        if (x < 0 || y < 0 || x >= vw || y >= vh) return;
        const painted = withHitTesting(() => coverAt(el, x, y));
        const hit = document.elementFromPoint(x, y);
        const blocked = hit && hit !== el && !el.contains(hit) ? hit : null;
        const c = painted ?? blocked;
        if (!c) return;
        covs.push(short(c));
        if (k === 0) center = true;
      });
      if (center || covs.length >= 2) out.findings.push({ check: 'menu', kind: 'covered', sc: '2.4.11/2.5.8', selector: sel(el), name: name(el), value: `열린 메뉴 항목이 ${covs.length}/5점에서 다른 층에 덮임: ${[...new Set(covs)].join(' | ')}` });
    }
    out.examined['menu-cover'] = n;
  };

  // ───────── 대화상자 뒤에 가려진 토스트(#347) ─────────
  //   toast/behind-modal  대화상자(aria-modal)가 열린 동안 대화상자 밖의 보이는 토스트(.notice-toast) 가운데를 다른 층(scrim·대화상자)이
  //                       덮는다. 토스트 층(--z-toast)은 대화상자(--z-dialog) 아래라, 대화상자 안 동작의 결과를 토스트로 내면 창을 거의
  //                       덮는 대화상자(아주 크게 320×231) 뒤에 가려진다. 대화상자 안 동작 실패는 그 컨트롤 아래 인라인(patterns.md §1.2).
  //                       덮임은 칠(withHitTesting)과 실제 포인터 판정(elementFromPoint) 둘 다 본다. 뷰포트 밖 가운데는 재지 않는다
  const toastBehindModal = (out: Static2Result) => {
    if (!modal) return;
    const ts = [...document.querySelectorAll('.notice-toast')].filter((e) => shown(e) && !modal.contains(e));
    let n = 0;
    for (const el of ts) {
      const r = el.getBoundingClientRect();
      const x = (r.left + r.right) / 2;
      const y = (r.top + r.bottom) / 2;
      if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
      n++;
      const painted = withHitTesting(() => coverAt(el, x, y));
      const hit = document.elementFromPoint(x, y);
      const c = painted ?? (hit && hit !== el && !el.contains(hit) ? hit : null);
      if (c) out.findings.push({ check: 'toast', kind: 'behind-modal', sc: '4.1.3/1.4.13', selector: sel(el), name: name(el), value: `대화상자가 열린 동안 토스트가 다른 층에 덮임: ${short(c)} (대화상자 ${short(modal)})` });
    }
    out.examined['toast-behind-modal'] = n;
  };

  // ───────── 대화상자 하나·뷰포트 안(UI 개편 M9, DC-73 T73.4·T73.5) ─────────
  //   dialog/single-modal  보이는 [aria-modal=true]가 둘 이상
  //   dialog/geometry      대화상자 상자의 네 변이 뷰포트 밖(±1)
  const dialogs = (out: Static2Result) => {
    const modals = [...document.querySelectorAll('[aria-modal="true"]')].filter((d) => shown(d));
    if (!modals.length) return;
    if (modals.length > 1) out.findings.push({ check: 'dialog', kind: 'single-modal', sc: '2.4.3', selector: modals.map((d) => sel(d)).join(' | '), name: '', value: `aria-modal 동시 ${modals.length}개` });
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    for (const d of modals) {
      const r = d.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) out.findings.push({ check: 'dialog', kind: 'geometry', sc: '1.4.10', selector: sel(d), name: name(d), value: `상자 ${Math.round(r.left)},${Math.round(r.top)}~${Math.round(r.right)},${Math.round(r.bottom)} / 뷰포트 ${vw}×${vh}` });
    }
    out.examined['dialog-geometry'] = modals.length;
  };

  // ───────── 타임라인 그리기·구간 끝(UI 개편 M16, DC-46·DC-42) ─────────
  //   timeline/ruler-h        눈금 줄 높이 < 눈금 글자 줄 높이 + 8(−0.5)                                          (T46.9·T46.10)
  //   timeline/head-place     위치선 머리 아랫변 ≠ 눈금 줄 아랫변 ±0.5                                            (T46.9)
  //   timeline/head-tick      위치선 머리·세로선 rect가 보이는 눈금 글자 rect와 겹친다(> 0.5px)                      (T46.9, DF-25)
  //   timeline/offscreen-pair 같은 쪽 밖 칩 둘: 앞쪽 start.left = 트랙 left·end.left = start.right, 뒤쪽 end.right = 트랙 right·
  //                           start.right = end.left(±0.5), 각 32×64(±0.5), 겹침 0, 탭 순서 시작 → 끝                  (T46.7)
  //   timeline/handle-overlap forced에서 안쪽 손잡이 몸통 rect와 칠 rect의 가로 겹침 > 0.5px                            (T46.4)
  //   nontext/timeline-fill   forced: 칠 ≠ Highlight·바깥 ≠ Canvas·둘 대비 < 3                                       (T46.3)
  //   nontext/timeline-band   forced: 띠 선 ≠ CanvasText / 보통: 띠 선 ↔ 안쪽 면·흐린 면 < 3                        (T46.3·T46.5)
  //   nontext/timeline-position forced: 위치선 심 ↔ 바로 옆(윤곽이 있으면 윤곽, 없으면 칠·바깥 면) < 3, 칠 안·밖 각각   (T46.3)
  //   nontext/timeline-handle forced: 안쪽 손잡이 몸통 ↔ 칠 < 3                                                       (T46.4)
  //   nontext/timeline-chip   forced 화면 밖 칩: 같은 쪽 둘이면 몸통 ≠ Highlight(현행 색), 한쪽만 밖이고 칠 위면 몸통 ↔ 칠 < 3 (M16 리뷰 D3)
  //   nontext/timeline-divider forced: 칠 안 두 트랙 경계선(.fill-in::after)이 없거나 칠과 대비 < 3                  (M16 리뷰 캡처 D1)
  //   nontext/timeline-sb     범위 막대: forced 엄지 테두리 ↔ 바로 옆(윤곽 또는 구간 표시) < 3, 보통 엄지 테두리·구간 표시 ↔ 레일 < 3 (T46.4·T46.5)
  //   range/end-mismatch      카드 구간 줄 끝(H:MM:SS)과 저장될 이름 끝(H.MM.SS)이 다른 시각                         (T42.6)
  const timeline = (out: Static2Result) => {
    let n = 0;
    const push = (check: 'timeline' | 'nontext' | 'range', kind: string, el: Element, value: string, sc = '1.4.11') => out.findings.push({ check, kind, sc, selector: sel(el), name: name(el), value });
    const area = [...document.querySelectorAll('[data-timeline]')].find((e) => shown(e) && !behindModal(e));
    if (area) {
      const ruler = area.querySelector('.ruler');
      const lanes = area.querySelector('.lanes');
      if (ruler && lanes && shown(ruler)) {
        n++;
        const rr = ruler.getBoundingClientRect();
        const lr = lanes.getBoundingClientRect();
        const probe = ruler.querySelector('.tick-label');
        const lh = probe ? parseFloat(getComputedStyle(probe).lineHeight) : NaN;
        if (Number.isFinite(lh) && rr.height < lh + 8 - 0.5) push('timeline', 'ruler-h', ruler, `눈금 줄 ${rr.height.toFixed(1)} < 글자 줄 ${lh} + 8`, '1.4.10');
        const labels = [...ruler.querySelectorAll('.tick-label:not(.tick-probe)')].filter((e) => shown(e)).map((e) => ({ e, r: e.getBoundingClientRect() }));
        // 머리·세로선 rect(가상 요소는 rect가 없어 계산 스타일로 만든다)
        const heads: { el: Element; head: DOMRect; line: DOMRect | null }[] = [];
        const pos = area.querySelector('.position');
        if (pos && shown(pos)) {
          const pr = pos.getBoundingClientRect();
          const b = getComputedStyle(pos, '::before');
          const w = parseFloat(b.width);
          const h = parseFloat(b.height);
          heads.push({ el: pos, head: new DOMRect(pr.left + parseFloat(b.left), pr.top + parseFloat(b.top), w, h), line: pr });
        }
        const knob = area.querySelector('.pos-pinned .pos-knob');
        if (knob && shown(knob)) {
          const kr = knob.getBoundingClientRect();
          const b = getComputedStyle(knob, '::before');
          const h = parseFloat(b.height);
          heads.push({ el: knob, head: new DOMRect(kr.left + parseFloat(b.left), kr.bottom - h, parseFloat(b.width), h), line: null });
        }
        for (const hd of heads) {
          if (Math.abs(hd.head.bottom - rr.bottom) > 0.5) push('timeline', 'head-place', hd.el, `머리 아랫변 ${hd.head.bottom.toFixed(1)} ≠ 눈금 줄 아랫변 ${rr.bottom.toFixed(1)}`, '1.4.10');
          for (const { e, r } of labels)
            for (const [what, x] of [['머리', hd.head], ['세로선', hd.line]] as const) {
              if (!x) continue;
              const ox = Math.min(x.right, r.right) - Math.max(x.left, r.left);
              const oy = Math.min(x.bottom, r.bottom) - Math.max(x.top, r.top);
              if (ox > 0.5 && oy > 0.5) push('timeline', 'head-tick', e, `${what} ${Math.round(x.left)},${Math.round(x.top)}~${Math.round(x.right)},${Math.round(x.bottom)}이 눈금 글자와 ${ox.toFixed(1)}×${oy.toFixed(1)} 겹침`, '1.4.10/1.3.2');
            }
        }
        // 같은 쪽 밖 칩 둘
        const thumbs = [...area.querySelectorAll('.thumb[role="slider"]')] as HTMLElement[];
        const st = thumbs.find((t) => t.dataset.side === 'start');
        const en = thumbs.find((t) => t.dataset.side === 'end');
        if (st && en && st.dataset.placement !== 'inside' && st.dataset.placement === en.dataset.placement) {
          n++;
          const s = st.getBoundingClientRect();
          const e = en.getBoundingClientRect();
          const bad: string[] = [];
          const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;
          if (st.dataset.placement === 'before') {
            if (!near(s.left, lr.left)) bad.push(`시작 칩 left ${s.left.toFixed(1)} ≠ 트랙 left ${lr.left.toFixed(1)}`);
            if (!near(e.left, s.right)) bad.push(`끝 칩 left ${e.left.toFixed(1)} ≠ 시작 칩 right ${s.right.toFixed(1)}`);
          } else {
            if (!near(e.right, lr.right)) bad.push(`끝 칩 right ${e.right.toFixed(1)} ≠ 트랙 right ${lr.right.toFixed(1)}`);
            if (!near(s.right, e.left)) bad.push(`시작 칩 right ${s.right.toFixed(1)} ≠ 끝 칩 left ${e.left.toFixed(1)}`);
          }
          for (const [k, r] of [['시작', s], ['끝', e]] as const) if (!near(r.width, 32) || !near(r.height, 64)) bad.push(`${k} 칩 ${r.width.toFixed(1)}×${r.height.toFixed(1)} ≠ 32×64`);
          const ox = Math.min(s.right, e.right) - Math.max(s.left, e.left);
          const oy = Math.min(s.bottom, e.bottom) - Math.max(s.top, e.top);
          if (ox > 0.5 && oy > 0.5) bad.push(`두 칩 겹침 ${ox.toFixed(1)}×${oy.toFixed(1)}`);
          if (st.tabIndex !== 0 || en.tabIndex !== 0 || !(st.compareDocumentPosition(en) & Node.DOCUMENT_POSITION_FOLLOWING)) bad.push('탭 순서가 시작 → 끝이 아님');
          if (bad.length) push('timeline', 'offscreen-pair', st, bad.join('; '), '1.4.10/2.4.3');
        }
        // 대비
        const video = area.querySelector('.lane-video');
        const laneBg = video ? backdrop(video) : canvasColor;
        const fillIn = area.querySelector('.fill-in');
        const bandIn = [...area.querySelectorAll('.band-in')].find((e) => shown(e) && e.getBoundingClientRect().width > 2);
        const sbThumb = area.querySelector('.sb-thumb');
        const sbSel = area.querySelector('.sb-sel-in');
        const outlineOf = (cs: CSSStyleDeclaration) => (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1 ? rgba(cs.outlineColor) : null);
        if (forced) {
          const fr = fillIn && shown(fillIn) ? fillIn.getBoundingClientRect() : null;
          const fc0 = fillIn && fr && fr.width > 2 ? rgba(getComputedStyle(fillIn).backgroundColor) : null;
          const fc = fc0 && fc0[3] > 0.05 ? fc0 : null;
          if (bandIn && !fc) push('nontext', 'timeline-fill', bandIn, '구간이 있는데 안쪽 칠이 없다(forced)');
          if (fc && fillIn) {
            n++;
            const hl = systemColor('Highlight');
            const cv = canvasColor;
            if (hex(fc) !== hex(hl) || hex(laneBg) !== hex(cv) || ratio(fc, laneBg) < 3) push('nontext', 'timeline-fill', fillIn, `칠 ${hex(fc)}(Highlight ${hex(hl)}) / 바깥 ${hex(laneBg)}(Canvas ${hex(cv)}) 대비 ${ratio(fc, laneBg).toFixed(2)}:1`);
            {
              const ac = getComputedStyle(fillIn, '::after');
              const dc = ac.content && ac.content !== 'none' && parseFloat(ac.height) >= 1 ? rgba(ac.backgroundColor) : null;
              if (!dc || dc[3] < 0.05 || ratio(dc, fc) < 3) push('nontext', 'timeline-divider', fillIn, dc ? `칠 안 경계선 ${hex(dc)} / 칠 ${hex(fc)} 대비 ${ratio(dc, fc).toFixed(2)}:1` : '칠 안에 두 트랙 경계선이 없다');
            }
            if (bandIn) {
              const bc = rgba(getComputedStyle(bandIn).backgroundColor);
              if (hex(bc) !== hex(systemColor('CanvasText'))) push('nontext', 'timeline-band', bandIn, `띠 선 ${hex(bc)} ≠ CanvasText`);
            }
            if (pos && shown(pos)) {
              const cs = getComputedStyle(pos);
              const core = rgba(cs.borderLeftColor);
              const ol = outlineOf(cs);
              for (const [k, surf] of [['칠 안', fc], ['칠 밖', laneBg]] as const) {
                const nb = ol ?? surf;
                if (ratio(core, nb) < 3) push('nontext', 'timeline-position', pos, `${k}: 위치선 ${hex(core)} / 바로 옆 ${hex(nb)} 대비 ${ratio(core, nb).toFixed(2)}:1`);
              }
            }
            for (const t of thumbs) {
              if (t.dataset.placement !== 'inside' || !shown(t)) continue;
              const body = rgba(getComputedStyle(t).backgroundColor);
              if (ratio(body, fc) < 3) push('nontext', 'timeline-handle', t, `손잡이 몸통 ${hex(body)} / 칠 ${hex(fc)} 대비 ${ratio(body, fc).toFixed(2)}:1`);
              const tr = t.getBoundingClientRect();
              const ox = Math.min(tr.right, fr!.right) - Math.max(tr.left, fr!.left);
              if (ox > 0.5) push('timeline', 'handle-overlap', t, `손잡이 몸통과 칠 가로 겹침 ${ox.toFixed(1)}px`);
            }
          }
          // 화면 밖 칩(M16 리뷰 D3): 같은 쪽 둘이면 칠이 없어 현행 색(Highlight 몸통), 한쪽만 밖이라 칠 위에 오면 몸통 ↔ 칠 3:1
          for (const t of thumbs) {
            if (t.dataset.placement === 'inside' || !shown(t)) continue;
            n++;
            const body = rgba(getComputedStyle(t).backgroundColor);
            if (t.dataset.pair) {
              const hl = systemColor('Highlight');
              if (hex(body) !== hex(hl)) push('nontext', 'timeline-chip', t, `같은 쪽 밖 칩 몸통 ${hex(body)} ≠ Highlight ${hex(hl)}(현행 색)`);
              continue;
            }
            if (!fc || !fr) continue;
            const tr = t.getBoundingClientRect();
            const ox = Math.min(tr.right, fr.right) - Math.max(tr.left, fr.left);
            if (ox > 0.5 && ratio(body, fc) < 3) push('nontext', 'timeline-chip', t, `칠 위 칩 몸통 ${hex(body)} / 칠 ${hex(fc)} 대비 ${ratio(body, fc).toFixed(2)}:1`);
          }
          if (sbThumb && sbSel && shown(sbThumb) && sbSel.getBoundingClientRect().width > 2) {
            n++;
            const cs = getComputedStyle(sbThumb);
            const bc = rgba(cs.borderTopColor);
            const nb = outlineOf(cs) ?? rgba(getComputedStyle(sbSel).backgroundColor);
            if (ratio(bc, nb) < 3) push('nontext', 'timeline-sb', sbThumb, `엄지 테두리 ${hex(bc)} / 바로 옆 ${hex(nb)} 대비 ${ratio(bc, nb).toFixed(2)}:1`);
          }
        } else {
          if (bandIn && video) {
            n++;
            const bc = over(rgba(getComputedStyle(bandIn).backgroundColor), laneBg);
            // 면 색은 계산으로 만든다(점 표본은 그 자리의 손잡이·화면 밖 칩을 잡는다): 안쪽 = 영상 트랙 면, 흐린 면 = 흐림 막을 그 위에 겹친 색
            const inside = laneBg;
            const dim = [...area.querySelectorAll('.dim')].find((e) => shown(e) && e.getBoundingClientRect().width > 4);
            const dimmed = dim ? over(rgba(getComputedStyle(dim).backgroundColor), laneBg) : null;
            for (const [k, s] of [['안쪽 면', inside], ['흐린 면', dimmed]] as const) {
              if (!s) continue;
              if (ratio(bc, s) < 3) push('nontext', 'timeline-band', bandIn, `띠 선 ${hex(bc)} / ${k} ${hex(s)} 대비 ${ratio(bc, s).toFixed(2)}:1`);
            }
          }
          const rail = area.querySelector('.sb-rail');
          if (sbThumb && rail && shown(sbThumb)) {
            n++;
            const railC = over(rgba(getComputedStyle(rail).backgroundColor), backdrop(rail.parentElement));
            const tb = rgba(getComputedStyle(sbThumb).borderTopColor);
            if (ratio(tb, railC) < 3) push('nontext', 'timeline-sb', sbThumb, `엄지 테두리 ${hex(tb)} / 레일 ${hex(railC)} 대비 ${ratio(tb, railC).toFixed(2)}:1`);
            if (sbSel && sbSel.getBoundingClientRect().width > 2) {
              const sc = over(rgba(getComputedStyle(sbSel).backgroundColor), railC);
              if (ratio(sc, railC) < 3) push('nontext', 'timeline-sb', sbSel, `구간 표시 ${hex(sc)} / 레일 ${hex(railC)} 대비 ${ratio(sc, railC).toFixed(2)}:1`);
            }
          }
        }
      }
    }
    // 카드 구간 줄 끝 = 저장될 이름 끝(T42.6)
    for (const card of document.querySelectorAll('.video-card')) {
      if (!shown(card) || behindModal(card)) continue;
      const v = card.querySelector('.summary .value');
      const m1 = v ? /~(\d+):(\d\d):(\d\d)/.exec(v.textContent ?? '') : null;
      const m2 = /\((\d+)\.(\d\d)\.(\d\d)~(\d+)\.(\d\d)\.(\d\d)\)/.exec((card as HTMLElement).innerText ?? '');
      if (!m1 || !m2) continue;
      n++;
      const a = `${Number(m1[1])}:${m1[2]}:${m1[3]}`;
      const b = `${Number(m2[4])}:${m2[5]}:${m2[6]}`;
      if (a !== b) push('range', 'end-mismatch', v!, `카드 구간 줄 끝 ${a} ≠ 저장될 이름 끝 ${b}`, '3.2.4');
    }
    out.examined.timeline = n;
  };

  // ───────── UI 개편 M17h(DC-19·DC-22·DC-23·DC-52·DC-53): 펼침·강제 색 이중선·3단계 배치·메뉴 글자 시작·행 동작 자리 ─────────
  //   disclosure/closed-visible  닫힌 펼침(aria-expanded="false" 단추·닫힌 details)이 다루는 영역의 자손이 그려지거나(상자가 보임)
  //                              접근성 트리에 남음(hidden·display none·inert·aria-hidden 없이 0 크기·투명으로만 숨김), 펼침 단추의
  //                              aria-controls id가 가리키는 요소가 정확히 1개가 아님. 메뉴 단추(aria-haspopup)는 대상 밖   T22.2·T53.6
  //   disclosure/forced-border   forced에서 inline 펼침 테두리 > 0, section 펼침 테두리 ≠ 1px, section 패널 글자 잉크 − 테두리 < 11px   T22.7
  //   forced/double-border       forced에서 서로 다른 두 상자의 같은 방향 테두리 띠가 0~3px 틈을 두고 24px 넘게 나란히 감(이중선)   T22.6
  //   layout/orphan-wrap         빈 상태 3단계(ol.steps) 항목 윗변 개수 ∉ {1, 항목 수}(2+1), 가로에 다 들어가는데 세로,
  //                              세로일 때 항목(= 번호 배지) 왼쪽 변 차 > 1px·덩어리 가운데 차 > 2px   T23.7
  //   menu/text-start            열린 메뉴 항목 글자 시작 x 차 > 1px   T52.4
  //   row/action-anchor          같은 상태·같은 나가기·같은 고정 동작 목록인 작업 행끼리 고정 동작마다(조건 동작 = 완료 행 recordAgain 제외) 행 오른쪽 변까지 거리 차 > 1px   T52.5
  const m17h = (out: Static2Result) => {
    const push = (check: 'disclosure' | 'forced' | 'layout' | 'menu' | 'row', kind: string, el: Element, value: string, sc: string) =>
      out.findings.push({ check, kind, sc, selector: sel(el), name: name(el), value });
    const exposed = (e: Element, stop: Element): boolean => {
      for (let a: Element | null = e; a; a = a.parentElement) {
        if (a.hasAttribute('hidden') || a.getAttribute('aria-hidden') === 'true' || a.hasAttribute('inert')) return false;
        const cs = getComputedStyle(a);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        if (a === stop) break;
      }
      return true;
    };
    // 그린 상자: 크기가 있고 브라우저가 그리는(닫힌 details 안·content-visibility로 건너뛴 내용이 아닌) 자손
    // 패널 안 조상의 overflow 자르기(0 크기 패널)도 본다: 잘려 안 보이면 그린 것이 아니다(접근성 트리 쪽에서 센다)
    const drawn = (e: Element, panel: Element) => {
      const r0 = e.getBoundingClientRect();
      if (!(r0.width > 0 && r0.height > 0) || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true } as CheckVisibilityOptions)) return false;
      let [l, t, rr, b] = [r0.left, r0.top, r0.right, r0.bottom];
      for (let a: Element | null = e.parentElement; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
          const ar = a.getBoundingClientRect();
          [l, t, rr, b] = [Math.max(l, ar.left), Math.max(t, ar.top), Math.min(rr, ar.right), Math.min(b, ar.bottom)];
          if (rr - l <= 0 || b - t <= 0) return false;
        }
        if (a === panel) break;
      }
      return true;
    };
    let nExamined = 0;
    for (const btn of document.querySelectorAll('[aria-expanded][aria-controls]:not([aria-haspopup])')) {
      if (behindModal(btn) || !shown(btn)) continue;
      nExamined++;
      const ids = (btn.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean);
      for (const id of ids) {
        const hits = document.querySelectorAll(`[id="${CSS.escape(id)}"]`).length;
        if (hits !== 1) push('disclosure', 'closed-visible', btn, `aria-controls "${id}"가 가리키는 요소 ${hits}개(1개여야 한다)`, '4.1.2');
      }
      if (btn.getAttribute('aria-expanded') !== 'false') continue;
      for (const id of ids) {
        const panel = document.getElementById(id);
        if (!panel) continue;
        const all = [panel, ...panel.querySelectorAll('*')];
        const seen = all.find((e) => drawn(e, panel));
        if (seen) push('disclosure', 'closed-visible', btn, `닫혔는데 다루는 영역 자손이 그려짐: ${short(seen)}`, '1.3.1/4.1.2');
        else if (exposed(panel, panel) && all.some((e) => textNodes(e).length > 0)) push('disclosure', 'closed-visible', btn, `닫혔는데 다루는 영역이 접근성 트리에 남음(hidden·display none 없이 숨김): ${short(panel)}`, '1.3.1/4.1.2');
      }
    }
    for (const d of document.querySelectorAll('details:not([open])')) {
      if (behindModal(d) || !shown(d)) continue;
      nExamined++;
      const seen = [...d.querySelectorAll('*')].find((e) => !e.closest('summary') && drawn(e, d));
      if (seen) push('disclosure', 'closed-visible', d, `닫힌 details의 영역 자손이 그려짐: ${short(seen)}`, '1.3.1');
    }
    if (forced) {
      for (const d of document.querySelectorAll('details.disclosure')) {
        if (behindModal(d) || !shown(d)) continue;
        nExamined++;
        const cs = getComputedStyle(d);
        const ws = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map((w) => parseFloat(w));
        const styles = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle];
        const eff = ws.map((w, i) => (styles[i] === 'none' || styles[i] === 'hidden' ? 0 : w));
        if (d.classList.contains('disclosure-inline')) {
          if (eff.some((w) => w > 0)) push('disclosure', 'forced-border', d, `inline 펼침 테두리 ${eff.join('/')}px(0이어야 한다)`, '1.4.11');
          continue;
        }
        if (eff.some((w) => Math.abs(w - 1) > 0.01)) push('disclosure', 'forced-border', d, `section 펼침 테두리 ${eff.join('/')}px(1px이어야 한다)`, '1.4.11');
        const panel = d.querySelector(':scope > .disclosure-panel');
        if (!panel || !(d as HTMLDetailsElement).open) continue;
        const dr = d.getBoundingClientRect();
        const left = dr.left + eff[3];
        const right = dr.right - eff[1];
        let worst: number | null = null;
        for (const t of textNodes(panel)) {
          if (!shown(t.parentElement!)) continue;
          for (const r of lineRects(t)) {
            const g = Math.min(r.left - left, right - r.right);
            if (worst === null || g < worst) worst = g;
          }
        }
        if (worst !== null && worst < 11) push('disclosure', 'forced-border', d, `section 패널 글자와 테두리 사이 ${worst.toFixed(1)}px(12 − 1px 이상)`, '1.4.12');
      }
    }
    out.examined.disclosure = nExamined;

    /** 가장 가까운 스크롤 영역(내용이 넘쳐 스크롤되는 조상). 없으면 null */
    const scroller = (el: Element): Element | null => {
      for (let e = el.parentElement; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1)) return e;
      }
      return null;
    };
    /** 두 상자가 서로 다른 스크롤 영역에 있고, 한쪽만 품은 영역이 그 방향(가로 줄 = 세로 스크롤)으로 스크롤돼 있다 */
    const scrolledApart = (a: Element, b: Element, o: 'h' | 'v') => {
      const sa = scroller(a);
      const sb = scroller(b);
      if (sa === sb) return false;
      const moved = (sc: Element | null, other: Element) => !!sc && !sc.contains(other) && (o === 'h' ? sc.scrollTop : sc.scrollLeft) > 0;
      return moved(sa, b) || moved(sb, a);
    };
    // 강제 색 이중선
    let nf = 0;
    if (forced) {
      type Strip = { el: Element; o: 'h' | 'v'; a: number; b: number; s: number; e: number };
      const strips: Strip[] = [];
      for (const el of document.body.querySelectorAll('*')) {
        if (behindModal(el) || el.closest('[inert]')) continue;
        const b = bordered(el);
        if (!b.some(Boolean) || !shown(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 24 && r.height < 24) continue;
        const cs = getComputedStyle(el);
        const w = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map((x) => parseFloat(x));
        // 보이는 부분만: 스크롤 영역·잘림 조상 밖으로 나간 띠는 그려지지 않는다(설정 행 윗변이 스크롤 영역 위 끝에서 잘려 툴바 단추와 겹쳐 잡혔다)
        const vr = visibleRect(el);
        if (!vr) continue;
        const add = (o: 'h' | 'v', a0: number, b0: number, s0: number, e0: number) => {
          const [lo, hi] = o === 'h' ? [vr.top, vr.bottom] : [vr.left, vr.right];
          const [s1, e1] = o === 'h' ? [Math.max(s0, vr.left), Math.min(e0, vr.right)] : [Math.max(s0, vr.top), Math.min(e0, vr.bottom)];
          if (b0 <= lo + 0.01 || a0 >= hi - 0.01 || e1 - s1 <= 0) return;
          strips.push({ el, o, a: a0, b: b0, s: s1, e: e1 });
        };
        if (b[0]) add('h', r.top, r.top + w[0], r.left, r.right);
        if (b[2]) add('h', r.bottom - w[2], r.bottom, r.left, r.right);
        if (b[3]) add('v', r.left, r.left + w[3], r.top, r.bottom);
        if (b[1]) add('v', r.right - w[1], r.right, r.top, r.bottom);
      }
      nf = strips.length;
      const seen = new Set<string>();
      for (let i = 0; i < strips.length; i++) {
        for (let j = i + 1; j < strips.length; j++) {
          const p = strips[i];
          const q = strips[j];
          if (p.o !== q.o || p.el === q.el) continue;
          // 다른 층(고정·sticky 줄과 그 밑으로 스크롤된 내용)은 겹쳐 지나갈 뿐 나란한 테두리가 아니다
          if (posLayer(p.el)?.el !== posLayer(q.el)?.el) continue;
          // 같은 까닭으로 스크롤된 스크롤 영역 안의 상자와 그 영역 밖의 상자(.main 밖 툴바)도 서로 움직여 지나갈 뿐이다. 스크롤하지 않은(0) 자리의 붙은 두 줄은 그대로 잡는다
          if (scrolledApart(p.el, q.el, p.o)) continue;
          const gap = Math.max(q.a - p.b, p.a - q.b);
          if (gap <= 0.25 || gap > 3) continue;
          const run = Math.min(p.e, q.e) - Math.max(p.s, q.s);
          if (run <= 24) continue;
          // 안쪽 상자(나중에 그려지는 쪽)를 발견 자리로
          const inner = p.el.contains(q.el) ? q.el : q.el.contains(p.el) ? p.el : q.el;
          const other = inner === p.el ? q.el : p.el;
          const key = `${sel(inner)}|${sel(other)}|${p.o}`;
          if (seen.has(key)) continue;
          seen.add(key);
          push('forced', 'double-border', inner, `${p.o === 'h' ? '가로' : '세로'} 테두리 두 줄이 ${gap.toFixed(1)}px 틈으로 ${Math.round(run)}px 나란함: ${short(inner)} ↔ ${short(other)}`, '1.4.11');
        }
      }
    }
    out.examined['forced-double'] = nf;

    // 빈 상태 3단계 배치
    let ns = 0;
    for (const ol of document.querySelectorAll('ol.steps')) {
      if (!shown(ol) || behindModal(ol)) continue;
      const items = [...ol.children].filter((li) => shown(li));
      if (items.length < 2) continue;
      ns++;
      const rs = items.map((li) => li.getBoundingClientRect());
      const tops: number[] = [];
      for (const r of rs) if (!tops.some((t) => Math.abs(t - r.top) <= 2)) tops.push(r.top);
      if (tops.length !== 1 && tops.length !== items.length) push('layout', 'orphan-wrap', ol, `항목 ${items.length}개가 ${tops.length}줄(한 줄 또는 항목마다 한 줄이어야 한다, 2+1 금지)`, '1.3.2');
      // 가용 폭 = 담은 상자의 내용 폭. 항목의 최대 내용 폭은 잠깐 max-content로 재고 되돌린다
      const host = ol.parentElement!;
      const hcs = getComputedStyle(host);
      const avail = host.clientWidth - parseFloat(hcs.paddingLeft) - parseFloat(hcs.paddingRight);
      const saved = items.map((li) => (li as HTMLElement).style.cssText);
      const need0 = items.map((li) => {
        (li as HTMLElement).style.width = 'max-content';
        (li as HTMLElement).style.flex = 'none';
        (li as HTMLElement).style.maxWidth = 'none';
        return li.getBoundingClientRect().width;
      });
      items.forEach((li, i) => ((li as HTMLElement).style.cssText = saved[i]));
      const gap = parseFloat(getComputedStyle(ol).columnGap) || 0;
      const need = need0.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
      if (need <= avail - 0.5 && tops.length !== 1) push('layout', 'orphan-wrap', ol, `가로 한 줄에 들어가는데(필요 ${need.toFixed(1)} ≤ 가용 ${avail.toFixed(1)}px) ${tops.length}줄`, '1.3.2');
      if (tops.length === items.length) {
        const lefts = rs.map((r) => r.left);
        const dl = Math.max(...lefts) - Math.min(...lefts);
        if (dl > 1) push('layout', 'orphan-wrap', ol, `세로 배치 항목 왼쪽 변 차 ${dl.toFixed(1)}px(> 1px)`, '1.3.2');
        const bl = Math.min(...rs.map((r) => r.left));
        const br = Math.max(...rs.map((r) => r.right));
        const hr = host.getBoundingClientRect();
        const hc = hr.left + parseFloat(hcs.borderLeftWidth) + parseFloat(hcs.paddingLeft) + avail / 2;
        const dc = Math.abs((bl + br) / 2 - hc);
        if (dc > 2) push('layout', 'orphan-wrap', ol, `세로 배치 덩어리 가운데가 ${dc.toFixed(1)}px 벗어남(> 2px)`, '1.3.2');
      }
    }
    out.examined['orphan-wrap'] = ns;

    // 메뉴 항목 글자 시작
    let nm = 0;
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      if (!shown(menu)) continue;
      const starts: [Element, number][] = [];
      for (const it of menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]')) {
        if (!shown(it)) continue;
        const t = textNodes(it).find((x) => shown(x.parentElement!) && !srOnly(x.parentElement!));
        const r = t ? lineRects(t)[0] : null;
        if (r) starts.push([it, r.left]);
      }
      if (starts.length < 2) continue;
      nm++;
      const xs = starts.map(([, x]) => x);
      const d = Math.max(...xs) - Math.min(...xs);
      if (d > 1) push('menu', 'text-start', menu, `메뉴 항목 글자 시작 x 차 ${d.toFixed(1)}px: ${starts.map(([e, x]) => `${name(e)} ${x.toFixed(1)}`).join(' · ')}`, '1.3.2');
    }
    out.examined['menu-text'] = nm;

    // 작업 행 고정 동작 자리: 행마다 고정 동작 **모두**(조건 동작과 나가기를 뺀 `data-action` 단추)를 잰다. 조건 동작은 사양이 정한
    // 이름(DC-52 ④: 완료 행의 [다시 녹화])으로 고르고 마크업 묶음(class)에 기대지 않는다: 묶음을 잘못 나눈 구현도 잡아야 한다.
    // 같은 상태·같은 나가기·같은 고정 동작 목록인 행끼리 동작마다 행 오른쪽 변까지 거리를 맞춘다(M17h 리뷰 D2: 마지막
    // 동작 하나만 재고 그 이름으로 무리를 나눠, 조건 동작 때문에 줄이 갈린 행의 앞쪽 고정 동작 어긋남을 못 봤다)
    const CONDITIONAL: Record<string, string[]> = { completed: ['recordAgain'] };
    let nr = 0;
    const groups = new Map<string, [Element[], number[]][]>();
    for (const row of document.querySelectorAll('article.item[data-status]')) {
      if (!shown(row) || behindModal(row)) continue;
      const acts = row.querySelector('.job-actions');
      if (!acts) continue;
      const exit = acts.querySelector('[data-action="cancel"], [data-action="remove"]');
      const fixed = [...acts.querySelectorAll('[data-action]')].filter(
        (b) =>
          b !== exit &&
          shown(b) &&
          !(CONDITIONAL[row.getAttribute('data-status') ?? ''] ?? []).includes(b.getAttribute('data-action') ?? '') &&
          b.getAttribute('data-action') !== 'cancel' &&
          b.getAttribute('data-action') !== 'remove',
      );
      if (!fixed.length) continue;
      const rr = row.getBoundingClientRect();
      const rcs = getComputedStyle(row);
      const right = rr.right - parseFloat(rcs.paddingRight) - parseFloat(rcs.borderRightWidth);
      const key = `${row.getAttribute('data-status')}|${exit?.getAttribute('data-action') ?? '-'}|${exit ? (exit.textContent ?? '').trim() : ''}|${fixed.map((b) => b.getAttribute('data-action')).join(',')}`;
      groups.set(key, [...(groups.get(key) ?? []), [fixed, fixed.map((b) => right - b.getBoundingClientRect().right)]]);
    }
    for (const [key, list] of groups) {
      if (list.length < 2) continue;
      nr++;
      // 고정 동작마다 어긋남을 재고, 가장 크게 어긋난 동작 하나를 낸다(한 행 무리에 결과 하나)
      let worst: { spread: number; i: number } | null = null;
      for (let i = 0; i < list[0][0].length; i++) {
        const ds = list.map(([, d]) => d[i]);
        const spread = Math.max(...ds) - Math.min(...ds);
        if (spread > 1 && (!worst || spread > worst.spread)) worst = { spread, i };
      }
      if (worst) {
        const { i, spread } = worst;
        const ds = list.map(([, d]) => d[i]);
        const far = list.reduce((a, b) => (Math.abs(b[1][i] - ds[0]) > Math.abs(a[1][i] - ds[0]) ? b : a));
        push('row', 'action-anchor', far[0][i], `같은 상태 행(${key})의 고정 동작 ${far[0][i].getAttribute('data-action')} 오른쪽 거리 차 ${spread.toFixed(1)}px: ${ds.map((d) => d.toFixed(1)).join(' · ')}`, '3.2.4');
      }
    }
    out.examined['action-anchor'] = nr;
  };

  // ───────── 배너 ↔ 첫 내용 간격(UI 개편 M14, DC-64 ② DF-55, T64.11) ─────────
  //   layout/banner-gap  배너 자리([data-banner-slot]) 아래끝에서 그 다음 형제(뷰 뿌리) 안 첫 보이는 내용 위끝까지가
  //                      절 사이 간격(뷰 뿌리의 row-gap, 없으면 --space-24) − 1px보다 좁다. 뒤와 같은 색의 면만 있는 감싸개는 내용이 아니다
  const bannerGap = (out: Static2Result) => {
    const slot = document.querySelector('[data-banner-slot]');
    if (!slot || !shown(slot) || behindModal(slot)) return;
    const next = slot.nextElementSibling;
    if (!next || !shown(next)) return;
    const rootGap = parseFloat(getComputedStyle(next).rowGap);
    const fallback = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-24')) || 24;
    const want = rootGap > 0 ? rootGap : fallback;
    // 첫 보이는 내용: 높이가 있는 첫 후손 가운데 제 글자·조작 요소·테두리·배경이 있는 것(빈 감싸개는 건너뛴다)
    let target: Element = next;
    for (const el of next.querySelectorAll('*')) {
      if (!shown(el)) continue;
      if (el.getBoundingClientRect().height < 1) continue;
      const cs = getComputedStyle(el);
      const ownText = [...el.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && (c.textContent ?? '').trim() !== '');
      // 면은 뒤 색과 달라야 보인다: 뒤와 같은 색으로 칠한 감싸개(붙는 주소 줄의 --bg 면과 그 위 안쪽 여백)는 빈 감싸개다(MV1 수정,
      // 주소 칸 라벨 위 8이 줄 안쪽 여백이라 줄 위끝이 라벨보다 8 위에 있다. 보이는 첫 내용은 라벨이다)
      const bgc = rgba(cs.backgroundColor);
      const behind = backdrop(el.parentElement);
      const boxed = parseFloat(cs.borderTopWidth) > 0 || (bgc[3] > 0 && hex(over(bgc, behind)) !== hex(behind));
      if (ownText || boxed || el.matches('input, button, select, textarea')) {
        target = el;
        break;
      }
    }
    const gap = target.getBoundingClientRect().top - slot.getBoundingClientRect().bottom;
    out.examined['banner-gap'] = 1;
    if (gap < want - 1) out.findings.push({ check: 'layout', kind: 'banner-gap', sc: '1.3.1', selector: sel(target), name: name(target), value: `배너 아래 ${gap.toFixed(1)}px < 절 간격 ${want}px − 1` });
  };

  // ───────── 같은 문구 두 번(UI 개편 M14, DC-04 ④ T04.9) ─────────
  //   copy/dup-visible  지정한 문구(정규식)와 맞는 보이는 글 덩어리가 화면에 둘 이상. 덩어리 = 글자 노드를 품은 가장 가까운 블록 요소의 글.
  //                     sr-only 글은 보이지 않으므로 세지 않는다(visibleText가 이미 거른다)
  const dupVisible = (out: Static2Result, keys: { key: string; source: string }[]) => {
    if (!keys.length) return;
    const texts = visibleText();
    let n = 0;
    for (const { key, source } of keys) {
      const re = new RegExp(source);
      const hosts = new Set<Element>();
      for (const { p } of texts) {
        if (behindModal(p)) continue;
        let h: Element = p;
        while (h.parentElement && getComputedStyle(h).display.startsWith('inline')) h = h.parentElement;
        if (re.test((h.textContent ?? '').replace(/\s+/g, ' '))) hosts.add(h);
      }
      // 조상·후손이 함께 걸리면 가장 안쪽만 센다
      const inner = [...hosts].filter((h) => ![...hosts].some((o) => o !== h && h.contains(o)));
      n += inner.length;
      if (inner.length > 1) out.findings.push({ check: 'copy', kind: 'dup-visible', sc: '—', selector: inner.map((h) => sel(h)).join(' | '), name: key, value: `보이는 '${key}' ${inner.length}개(1개 이하여야)` });
    }
    out.examined['dup-visible'] = n;
  };

  // ───────── UI 개편 MG1: 조각 구분 가운뎃점이 줄 맨 앞 ─────────
  //   layout/sep-line-start  ` · `(content.md §16 조각 구분)로 이은 글이 감길 때 가운뎃점이 새 줄 맨 앞에 옴(앞 조각과 다른 줄).
  //                          가운뎃점은 앞 조각 끝에 붙고 줄은 그 뒤 공백에서 바뀌어야 한다(아주 크게 320 업데이트 배너 '· 45%').
  //                          앞 글자가 다른 글자 노드에 있어도(조각을 span으로 나눈 줄) 같은 블록 안이면 잰다
  const sepLineStart = (out: Static2Result, texts: { t: Text; p: Element; rects: DOMRect[] }[]) => {
    const block = (e: Element) => {
      let h: Element = e;
      while (h.parentElement && getComputedStyle(h).display.startsWith('inline')) h = h.parentElement;
      return h;
    };
    const charRect = (t: Text, i: number): DOMRect | null => {
      const rg = document.createRange();
      rg.setStart(t, i);
      rg.setEnd(t, i + 1);
      const rs = [...rg.getClientRects()].filter((r) => r.height > 1);
      return rs.length ? rs[rs.length - 1] : null;
    };
    let n = 0;
    const done = new Set<Element>();
    // 직전 글자 노드의 마지막 보이는 글자(같은 블록일 때만 이어 본다)
    let last: { t: Text; i: number; host: Element; space: boolean } | null = null;
    for (const { t, p } of texts) {
      const s = t.data;
      const host = block(p);
      const skip = behindModal(p) || done.has(host);
      for (let i = s.indexOf('·'); i >= 0 && !skip; i = s.indexOf('·', i + 1)) {
        // 조각 구분만 본다(앞이 공백): '네이버·치지직'처럼 붙여 쓴 가운뎃점은 대상 밖
        if (i > 0 ? !/\s/.test(s[i - 1]) : !(last && last.host === host && last.space)) continue;
        let j = i - 1;
        while (j >= 0 && /\s/.test(s[j])) j--;
        const prev = j >= 0 ? { t, i: j } : last && last.host === host ? last : null;
        if (!prev) continue;
        const dot = charRect(t, i);
        const pr = charRect(prev.t, prev.i);
        if (!dot || !pr) continue;
        n++;
        if (dot.top >= pr.bottom - 2) {
          done.add(host);
          out.findings.push({ check: 'layout', kind: 'sep-line-start', sc: '—', selector: sel(host), name: name(host), value: `가운뎃점이 줄 맨 앞(앞 글자 줄 ${Math.round(pr.top)}~${Math.round(pr.bottom)}, 가운뎃점 줄 ${Math.round(dot.top)}~${Math.round(dot.bottom)}): '${(host.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}'` });
          break;
        }
      }
      let k = s.length - 1;
      while (k >= 0 && /\s/.test(s[k])) k--;
      if (k >= 0) last = { t, i: k, host, space: k < s.length - 1 };
    }
    out.examined['sep-line-start'] = n;
  };

  // ───────── UI 개편 M18: 대화상자 2(DC-67·DC-70)·크기 숫자(DC-68)·행 동작 순서(DC-69·DC-70)·홈 띠(DC-71) ─────────
  //   dialog/role             확인 대화상자(.dialog[aria-modal])의 role ≠ alertdialog, 또는 aria-labelledby가 글자 있는 h2가 아님      T67.2
  //   dialog/describedby      aria-describedby 대상이 0개·3개 이상·본문(.dialog-body)의 첫 자식부터 이어진 블록이 아님·글자 없음·
  //                           자손(자신 포함)에 ul·ol·input·details·a(목록·확인란·펼침·링크)                                          T67.2·T67.4
  //   dialog/button-geometry  단추 줄: 채움(.btn-primary) ≠ 1개·DOM 마지막 아님·시각 마지막(오른쪽 끝·마지막 줄) 아님, danger 실행 왼쪽 변 −
  //                           줄 안쪽 왼쪽 > 1px, neutral 실행이 채움과 같은 줄인데 간격 ≠ 줄 gap ±1px, 단추끼리 겹침                  T67.4
  //   dialog/title-lines      제목(h2) 줄 수 > 2                                                                                     T70.3
  //   format/size-4digit      보이는 크기·속도 글자의 정수부가 네 자리 이상(B·KB·MB·GB. TB는 마지막 단위라 뺀다)                    T68.6
  //   row/live-stop-order     받는 중 생방송 행([data-playback=live][data-status=running])에 보이는 [녹화 마치기](data-action=stop)가 없거나,
  //                           ⋯ 메뉴 안이거나, [취소]와 다른 동작 줄(.job-actions)이거나, [취소]보다 뒤(DOM·시각)                    T69.6
  //   row/open-overwrite-line 건너뜀 행 [열기](openFile)·[덮어쓰고 받기…](overwrite)가 같은 동작 묶음(.fit-row)에 없음                 T70.5
  //   home/band-order         홈 띠(주소 줄 → 클립보드 제안 → 카드 → 가져오기 알림 → 목록 제목) DOM 순서가 다르거나 고정 줄이 아닌 둘이
  //                           위아래로 겹침, 가져오기 알림 폭 ≠ 홈 열 폭 ±1px                                                       T71.1·T71.7
  const m18 = (out: Static2Result, texts: { t: Text; p: Element; rects: DOMRect[] }[]) => {
    const push = (check: 'dialog' | 'format' | 'row' | 'home', kind: string, el: Element, value: string, sc: string) =>
      out.findings.push({ check, kind, sc, selector: sel(el), name: name(el), value });
    const BAD_DESC = 'ul, ol, input, details, a, select, textarea, button';
    let nExamined = 0;
    for (const d of document.querySelectorAll('.dialog[aria-modal="true"]')) {
      if (!shown(d)) continue;
      nExamined++;
      const role = d.getAttribute('role');
      const h2 = document.getElementById(d.getAttribute('aria-labelledby') ?? '');
      if (role !== 'alertdialog') push('dialog', 'role', d, `role=${role ?? '(없음)'}(확인 대화상자는 alertdialog)`, '4.1.2');
      if (!h2 || h2.tagName !== 'H2' || !(h2.textContent ?? '').trim()) push('dialog', 'role', d, 'aria-labelledby가 글자 있는 h2가 아님', '4.1.2');
      // 설명: 본문 첫 자식부터 이어진 블록 1~2개
      const ids = (d.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      const targets = ids.map((id) => document.getElementById(id));
      const body = d.querySelector(':scope > .dialog-body');
      const kids = body ? [...body.children] : [];
      if (ids.length === 0 || ids.length > 2) push('dialog', 'describedby', d, `aria-describedby 대상 ${ids.length}개(1개, 이름 블록이 있으면 2개)`, '1.3.1');
      else
        targets.forEach((el, i) => {
          if (!el || !d.contains(el)) return push('dialog', 'describedby', d, `aria-describedby '${ids[i]}' 요소가 대화상자 안에 없음`, '1.3.1');
          if (kids[i] !== el) push('dialog', 'describedby', el, `설명 ${i + 1}번째가 본문 ${i + 1}번째 블록이 아님`, '1.3.1');
          if (!(el.textContent ?? '').trim()) push('dialog', 'describedby', el, '설명 요소에 글자가 없음', '1.3.1');
          if (el.matches(BAD_DESC) || el.querySelector(BAD_DESC)) push('dialog', 'describedby', el, '설명 요소가 목록·확인란·펼침·링크·단추를 품음', '1.3.1');
        });
      // 제목 줄 수: 글자 범위의 줄 윗변 개수
      if (h2) {
        const rg = document.createRange();
        rg.selectNodeContents(h2);
        const tops: number[] = [];
        for (const r of rg.getClientRects()) if (r.height > 1 && r.width > 0.5 && !tops.some((x) => Math.abs(x - r.top) < r.height / 2)) tops.push(r.top);
        if (tops.length > 2) push('dialog', 'title-lines', h2, `제목 ${tops.length}줄(2줄 이하)`, '—');
      }
      // 단추 줄
      const act = d.querySelector(':scope > .actions');
      if (!act) continue;
      const btns = [...act.children].filter((b) => b.matches('.btn') && shown(b));
      const prim = btns.filter((b) => b.matches('.btn-primary'));
      if (prim.length !== 1) {
        push('dialog', 'button-geometry', act, `채움 단추 ${prim.length}개(1개여야)`, '—');
        continue;
      }
      const p = prim[0];
      const pr = p.getBoundingClientRect();
      const acs = getComputedStyle(act);
      const ar = act.getBoundingClientRect();
      const left = ar.left + parseFloat(acs.paddingLeft) + parseFloat(acs.borderLeftWidth);
      const right = ar.right - parseFloat(acs.paddingRight) - parseFloat(acs.borderRightWidth);
      const gap = parseFloat(acs.columnGap) || 0;
      if (btns[btns.length - 1] !== p) push('dialog', 'button-geometry', p, '채움 단추가 DOM 마지막이 아님', '1.3.2');
      if (Math.abs(right - pr.right) > 1) push('dialog', 'button-geometry', p, `채움 단추 오른쪽 변이 줄 끝에서 ${(right - pr.right).toFixed(1)}px`, '—');
      for (const b of btns) {
        if (b === p) continue;
        const r = b.getBoundingClientRect();
        if (r.top > pr.top + 1) push('dialog', 'button-geometry', b, '채움 단추보다 아래 줄(채움이 시각 마지막이 아님)', '1.3.2');
        if (r.left < pr.right - 0.5 && r.right > pr.left + 0.5 && r.top < pr.bottom - 0.5 && r.bottom > pr.top + 0.5) push('dialog', 'button-geometry', b, '채움 단추와 겹침', '1.4.10');
        if (b.matches('.tone-danger')) {
          // 한 줄이면 왼쪽 끝(D36). 감겨 채움 단추와 다른 줄이면 두 단추가 같은 끝 열에 쌓인다(계단 금지, 검증 v3 visual2-1, components.md §2.10)
          if (Math.abs(r.top - pr.top) <= 1) {
            if (r.left - left > 1) push('dialog', 'button-geometry', b, `위험 단추 왼쪽 변이 줄 시작에서 ${(r.left - left).toFixed(1)}px(왼쪽 끝으로 떼야)`, '—');
          } else if (Math.abs(right - r.right) > 1) {
            push('dialog', 'button-geometry', b, `감긴 위험 단추 오른쪽 변이 줄 끝에서 ${(right - r.right).toFixed(1)}px(채움 단추와 같은 끝 열이어야, 계단)`, '—');
          }
        } else if (Math.abs(r.top - pr.top) <= 1) {
          const g = pr.left - r.right;
          if (Math.abs(g - gap) > 1) push('dialog', 'button-geometry', b, `실행 단추와 채움 사이 ${g.toFixed(1)}px(gap ${gap}px)`, '—');
        }
      }
    }
    out.examined['dialog-m18'] = nExamined;

    // 크기 글자 정수부(1000 이상이면 다음 단위, DC-68 (2))
    const SIZE = /(?<![\d.,])(\d{4,})(?:\.\d+)?(?:B|KB|MB|GB)(?![A-Za-z])/;
    let ns = 0;
    for (const { t, p } of texts) {
      if (behindModal(p)) continue;
      if (!/\d(?:\.\d+)?(?:B|KB|MB|GB|TB)/.test(t.data)) continue;
      ns++;
      const m = t.data.match(SIZE);
      if (m) push('format', 'size-4digit', p, `정수부 네 자리 이상: '${m[0]}'`, '—');
    }
    out.examined['size-digits'] = ns;

    // 작업 행 동작 순서
    let nr = 0;
    for (const row of document.querySelectorAll('article.item[data-status]')) {
      if (!shown(row) || behindModal(row)) continue;
      const st = row.getAttribute('data-status');
      if (row.getAttribute('data-playback') === 'live' && st === 'running') {
        nr++;
        const stop = [...row.querySelectorAll('[data-action="stop"]')].find((b) => shown(b));
        // [취소]는 [⋯] 안에 있다(ADR-0812): 행에 함께 보이는 구현만 순서를 잰다
        const cancel = row.querySelector('[data-action="cancel"]');
        if (!stop || stop.closest('[role="menu"]')) push('row', 'live-stop-order', row, '녹화 중 생방송 행에 보이는 [녹화 마치기]가 없음(⋯ 밖이어야)', '—');
        else if (cancel) {
          const sr = stop.getBoundingClientRect();
          const cr = cancel.getBoundingClientRect();
          const before = !!(stop.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING);
          const visualBefore = sr.top < cr.top - 1 || (Math.abs(sr.top - cr.top) <= 1 && sr.right <= cr.left + 0.5);
          if (stop.closest('.job-actions') !== cancel.closest('.job-actions')) push('row', 'live-stop-order', stop, '[녹화 마치기]와 [취소]가 다른 동작 줄', '—');
          else if (!before || !visualBefore) push('row', 'live-stop-order', stop, '[녹화 마치기]가 [취소]보다 뒤', '1.3.2');
        }
      }
      if (st === 'skipped') {
        nr++;
        const open = row.querySelector('[data-action="openFile"]');
        const ow = row.querySelector('[data-action="overwrite"]');
        if (!open || !ow || open.closest('.fit-row') !== ow.closest('.fit-row')) push('row', 'open-overwrite-line', row, '건너뜀 행 [열기]·[덮어쓰고 다운로드…]가 같은 동작 묶음에 없음', '—');
      }
    }
    out.examined['row-m18'] = nr;

    // 홈 띠 순서
    const home = document.querySelector('.home');
    if (home && shown(home) && !behindModal(home)) {
      const bands = (
        [
          ['주소 줄', '.urlbar'],
          ['클립보드 제안', '.clip-suggest'],
          ['카드', '.card-slot'],
          ['가져오기 알림', '.legacy-notice'],
        ] as const
      )
        .map(([k, s]): [string, Element | null] => [k, home.querySelector(s)])
        .filter((x): x is [string, Element] => !!x[1] && shown(x[1]));
      out.examined['home-band'] = bands.length;
      for (let i = 1; i < bands.length; i++) {
        const [ka, a] = bands[i - 1];
        const [kb, b] = bands[i];
        if (!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)) push('home', 'band-order', b, `${kb}이(가) ${ka}보다 앞(DOM)`, '1.3.2');
        else if (!posLayer(a) && !posLayer(b) && a.getBoundingClientRect().bottom > b.getBoundingClientRect().top + 1) push('home', 'band-order', b, `${kb}이(가) ${ka}와 위아래로 겹침`, '1.3.2');
      }
      const legacy = home.querySelector('.legacy-notice');
      if (legacy && shown(legacy)) {
        const hcs = getComputedStyle(home);
        const hr = home.getBoundingClientRect();
        const w = hr.width - parseFloat(hcs.paddingLeft) - parseFloat(hcs.paddingRight);
        const lw = legacy.getBoundingClientRect().width;
        if (Math.abs(lw - w) > 1) push('home', 'band-order', legacy, `가져오기 알림 폭 ${lw.toFixed(1)}px ≠ 열 ${w.toFixed(1)}px`, '—');
      }
    }
  };

  // ───────── settings(UI 개편 M10, DC-74) ─────────
  /** 펼침 컨트롤: details(summary)와 aria-expanded 단추(메뉴 단추 aria-haspopup 제외) */
  const isExpander = (e: Element) => e.matches('details') || e.matches('[aria-expanded][aria-controls]:not([aria-haspopup])');
  /** e가 속한 펼침 영역의 수: details 조상 + aria-expanded 단추가 aria-controls로 가리키는 영역 조상 */
  const expanderDepth = (e: Element) => {
    const panels = new Set<Element>();
    for (const b of document.querySelectorAll('[aria-expanded][aria-controls]:not([aria-haspopup])')) {
      for (const id of (b.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean)) {
        const p = document.getElementById(id);
        if (p) panels.add(p);
      }
    }
    let n = 1;
    for (let a: Element | null = e.parentElement; a; a = a.parentElement) {
      if (a.matches('details') || panels.has(a)) n++;
    }
    return n;
  };
  const settingsShape = (out: Static2Result, want: SettingsShape | undefined) => {
    const root = document.querySelector('[data-settings-root]');
    if (!root || behindModal(root)) return;
    const push = (kind: string, el: Element, value: string, sc = '1.3.1') => out.findings.push({ check: 'settings', kind, sc, selector: sel(el), name: name(el), value });
    let n = 0;
    const titles: string[] = [];
    let accountGroup: Element | null = null;
    // 절은 왼쪽 목록의 묶음(ADR-0814) 바로 아래에 있다
    const inPanes = root.querySelectorAll('[data-settings-pane] > *');
    for (const sec of inPanes.length ? inPanes : root.children) {
      // 화면 머리의 저장 오류 Notice는 절이 아니다
      if (sec.matches('.notice')) continue;
      n++;
      if (isExpander(sec) || sec.querySelector(':scope > details, :scope > [aria-expanded]')) push('section-shape', sec, 'h2 없는 최상위 펼침');
      const h2s = sec.querySelectorAll('h2');
      if (h2s.length !== 1) {
        push('section-shape', sec, `절의 h2 ${h2s.length}개(1개여야 한다)`);
        continue;
      }
      const h2 = h2s[0];
      const title = (h2.textContent ?? '').trim();
      titles.push(title);
      const groups = h2.id ? sec.querySelectorAll(`[aria-labelledby="${CSS.escape(h2.id)}"]`) : [];
      if (groups.length !== 1) push('section-shape', sec, `h2 "${title}"로 aria-labelledby된 그룹 ${groups.length}개(1개여야 한다)`);
      if (want && title === want.account && groups.length === 1) accountGroup = groups[0];
    }
    if (want) {
      if (titles.join(' | ') !== want.order.join(' | ')) push('section-shape', root, `절 순서 ${titles.join(' → ')} ≠ 기대 ${want.order.join(' → ')}`);
      const cookies = [...root.querySelectorAll('details')].filter((d) => (d.querySelector(':scope > summary .row-label')?.textContent ?? '').trim() === want.cookie);
      if (cookies.length !== 1) push('section-shape', root, `"${want.cookie}" 펼침 행 ${cookies.length}개(1개여야 한다)`);
      else if (!accountGroup || accountGroup.lastElementChild !== cookies[0]) push('section-shape', cookies[0], `"${want.cookie}" 펼침 행이 "${want.account}" 그룹의 마지막 행이 아니다`);
    }
    out.examined['settings-shape'] = n;
    let nExamined = 0;
    for (const e of root.querySelectorAll('details, [aria-expanded][aria-controls]:not([aria-haspopup])')) {
      nExamined++;
      const d = expanderDepth(e);
      if (d > 2) push('expander-depth', e, `펼침 중첩 깊이 ${d}(2 이하여야 한다)`);
    }
    out.examined['expander-depth'] = nExamined;
  };

  // ───────── UI 개편 M19a: 파일 이름 규칙 행의 입력칸 줄(DC-76 76-2)·설정 그룹 두 단 위계(DC-78 ②) ─────────
  const templateLine = (out: Static2Result, sameLine: boolean | undefined) => {
    const row = document.querySelector('[data-template-row]');
    if (!row || !shown(row) || behindModal(row)) return;
    const field = row.querySelector('.field-line-input input, .field-line-input .field');
    if (!field || !shown(field)) return;
    out.examined['template-line'] = (out.examined['template-line'] ?? 0) + 1;
    const acts = row.querySelector<HTMLElement>('.field-line-actions');
    if (!acts || !shown(acts)) return;
    const push = (el: Element, value: string) => out.findings.push({ check: 'settings', kind: 'template-line', sc: '1.3.2/1.4.10', selector: sel(el), name: name(el), value });
    const f = field.getBoundingClientRect();
    const b = acts.getBoundingClientRect();
    const same = b.top < f.bottom - 1;
    if (sameLine !== undefined && same !== sameLine) push(acts, same ? '좁은 레이아웃인데 단추 묶음이 입력칸과 같은 줄이다(다음 줄 시작선이어야 한다)' : '넓은 창인데 단추 묶음이 입력칸 다음 줄로 감겼다');
    if (same) {
      if (b.top - f.top > 4) push(acts, `단추 윗변 − 입력칸 윗변 ${(b.top - f.top).toFixed(1)}px(4 이하여야 한다)`);
      if (f.width < 240) push(field, `입력칸 폭 ${f.width.toFixed(1)}px(240 이상이어야 한다)`);
      // 단추 유무에 따른 행 높이 차: 묶음을 잠깐 빼고 잰다
      const h0 = row.getBoundingClientRect().height;
      const prev = acts.style.display;
      acts.style.display = 'none';
      const h1 = row.getBoundingClientRect().height;
      acts.style.display = prev;
      if (Math.abs(h0 - h1) > 0.5) push(row, `단추 유무에 따른 행 높이 차 ${(h0 - h1).toFixed(1)}px(0이어야 한다)`);
    } else if (Math.abs(b.left - f.left) > 1) push(acts, `감긴 단추 묶음 왼쪽 변 ${b.left.toFixed(1)} ≠ 입력칸 왼쪽 변 ${f.left.toFixed(1)}(±1px)`);
  };
  const tiers = (out: Static2Result) => {
    const root = document.querySelector('[data-settings-root]') ?? document.body;
    const push = (el: Element, value: string) => out.findings.push({ check: 'settings', kind: 'tier', sc: '1.3.1', selector: sel(el), name: name(el), value });
    let n = 0;
    for (const g of root.querySelectorAll('.surface-group')) {
      if (!shown(g) || behindModal(g)) continue;
      const heads = [...g.querySelectorAll(':scope > .row-head > .row-main > .row-label, :scope > .disclosure-row > summary > .row-main > .row-label')].filter(shown);
      const lists = [...g.querySelectorAll(':scope > [role="list"]')];
      if (!heads.length && !lists.length) continue;
      n++;
      const st = (e: Element) => getComputedStyle(e);
      const w = (e: Element) => Number(st(e).fontWeight);
      const first = heads[0];
      if (first) {
        for (const h of heads) {
          if (w(h) < 600) push(h, `첫 단 라벨 굵기 ${w(h)}(600 이상이어야 한다)`);
          if (h === first) continue;
          if (w(h) !== w(first) || st(h).fontSize !== st(first).fontSize) push(h, `첫 단 라벨 굵기·크기 ${w(h)}·${st(h).fontSize} ≠ ${w(first)}·${st(first).fontSize}`);
          const dx = h.getBoundingClientRect().left - first.getBoundingClientRect().left;
          if (Math.abs(dx) > 1) push(h, `첫 단 라벨 왼쪽 x가 ${dx.toFixed(1)}px 다르다`);
        }
      }
      for (const l of lists) {
        const ids = (l.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
        const lab = ids.map((id) => document.getElementById(id)).find((e) => e && heads.includes(e));
        if (!lab) push(l, '목록이 같은 그룹 머리 행 라벨로 이름 붙지 않았다(aria-labelledby)');
        const kids = [...l.children];
        if (!kids.length) push(l, '빈 목록(0개면 목록이 없어야 한다)');
        for (const k of kids) if (k.getAttribute('role') !== 'listitem') push(k, '목록의 자식이 listitem이 아니다');
        for (const lb of l.querySelectorAll(':scope > [role="listitem"] .row-label')) {
          if (!shown(lb)) continue;
          if (first && w(lb) === w(first)) push(lb, `둘째 단 라벨 굵기 ${w(lb)} = 첫 단 굵기(달라야 한다)`);
        }
      }
      // 머리도 목록 항목도 아닌 라벨 행(편집자 행이 머리 행과 같은 모양으로 그룹에 바로 놓였던 DF-53)
      for (const row of g.querySelectorAll(':scope > .row:not(.row-head)')) {
        const lb = row.querySelector(':scope > .row-main > .row-label');
        if (lb && shown(lb)) push(row, '머리 행도 목록 항목도 아닌 라벨 행이 위계 그룹에 있다');
      }
    }
    out.examined['settings-tier'] = n;
  };

  const run = (opts: Static2Opts): Static2Result => {
    const out: Static2Result = { findings: [], examined: {}, notes: [] };
    const texts = visibleText();
    withHitTesting(() => overlap(out, opts.targets, texts));
    sticky(out, texts);
    clip(out, texts);
    textInset(out, texts);
    nontext(out);
    state(out);
    layout(out, texts);
    placeholders(out);
    variants(out);
    notices(out);
    helpOrder(out);
    regions(out, opts.regions ?? []);
    timeline(out);
    overlay(out, texts);
    frame(out);
    toastGeometry(out);
    toastStack(out);
    menuCover(out);
    toastBehindModal(out);
    dialogs(out);
    bannerGap(out);
    dupVisible(out, opts.dupVisible ?? []);
    m17h(out);
    sepLineStart(out, texts);
    m18(out, texts);
    settingsShape(out, opts.settings);
    templateLine(out, opts.templateSameLine);
    tiers(out);
    // 토스트 가림은 스크롤을 바꾸므로 맨 끝에(되돌린다)
    toastCover(out, opts.targets);
    return out;
  };

  window.__vf2 = { run, rows };
}
