// 업데이트 배너 높이 상한(UI 개편 MV1, 검증 v1 visual-1, decisions 개정 22): 토스트 묶음의 DC-60 ⑭ 규칙을 업데이트 배너에도 쓴다.
// 상한 B = 창 높이 − 툴바 아래끝 − `--control-h` − `--edge`(Toaster.measureSpace와 같은 식). 배너가 B보다 크면 배너 자리가 B 높이에서
// 세로로 스크롤한다(글을 숨기거나 자르지 않는다). 배너가 자라 본문의 포커스(홈 주소 칸 등)가 창 밖으로 밀리면 그 포커스를 창 안으로 되돌린다(2.4.11).

export interface BannerSpace {
  /** 창 높이(px) */
  vh: number;
  /** 툴바 아래끝(px, 화면 기준) */
  barBottom: number;
  /** `--control-h`(px) */
  controlH: number;
  /** `--edge`(px) */
  edge: number;
}

/** 배너 높이 상한 B(px). 0 아래로 내려가지 않는다 */
export function bannerCap(s: BannerSpace): number {
  return Math.max(0, Math.floor(s.vh - Math.max(0, s.barBottom) - s.controlH - s.edge));
}

export interface FocusFit {
  /** 스크롤 영역을 맨 위로 둔 자리의 배너 자리 위끝(px, 화면 기준) */
  slotTop0: number;
  /** 배너 자리 아래끝 → 본문 포커스 아래끝 거리(px). 배너 높이가 바뀌어도 같다 */
  below: number;
  /** 포커스 링 자리(px) */
  ring: number;
  /** 이보다 낮게는 줄이지 않는다(px, 본문 한 줄) */
  floor: number;
}

/**
 * 본문 포커스까지 창에 들어가게 줄인 상한(⑭의 B보다 크지 않다). 배너 자리 위의 본문 포커스(배너가 밀어낸 홈 주소 칸)가 쉴 때
 * 창 안에 남으려면 배너 + 그 아래 내용 + 링 자리가 창 높이에 들어가야 한다: 아주 크게 320×231에서 B(⑭)만으로는 주소 칸 라벨·칸·배너
 * 아래 여백이 남은 높이를 넘어 스크롤 영역이 움직이고 배너 윗부분(진행 글)이 툴바 밑에 숨었다(MV1 하네스 sticky/reason-hidden).
 * 포커스가 배너 위에 있거나, 들어가게 하면 본문 한 줄보다 낮아지면 B 그대로다(그때는 keepFocusInView가 스크롤로 맞춘다)
 */
export function fitCap(b: number, vh: number, f: FocusFit | null): number {
  if (!f || f.below <= 0) return b;
  const fit = Math.floor(vh - f.slotTop0 - f.below - f.ring);
  return fit >= f.floor ? Math.min(b, fit) : b;
}

/** CSS 길이 토큰을 px로(값을 박지 않는다). 재는 자리는 `host` 안 보이지 않는 요소다 */
export function tokenPx(host: HTMLElement, name: string): number {
  const el = document.createElement('div');
  el.style.position = 'absolute';
  el.style.visibility = 'hidden';
  el.style.height = `var(${name})`;
  host.append(el);
  const v = el.getBoundingClientRect().height;
  el.remove();
  return v;
}

/**
 * 배너 밖 본문의(`slot`이 null이면 배너 안도) 키보드 포커스가 스크롤 영역(`main`) 보이는 자리 밖으로 밀렸으면 가장 가까운 자리로 되돌린다.
 * 배너 안 포커스·포커스 없음(body)·스크롤 영역 밖 요소는 건드리지 않는다. 옮겼으면 true
 */
export function keepFocusInView(main: HTMLElement, slot: HTMLElement | null, vh: number): boolean {
  const a = document.activeElement as HTMLElement | null;
  if (!a || a === document.body || !main.contains(a) || slot?.contains(a)) return false;
  const r = a.getBoundingClientRect();
  const top = Math.max(0, main.getBoundingClientRect().top);
  if (r.top >= top && r.bottom <= vh) return false;
  a.scrollIntoView?.({ block: 'nearest' }); // jsdom에는 없다
  return true;
}
