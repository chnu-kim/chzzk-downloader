// 조건 행렬: 장면마다 모든 조건에서 돈다(곱집합). 프로젝트 하나 = 조건 하나.
export interface Cond {
  name: string;
  vp: { width: number; height: number };
  dpr: number;
  scheme: 'light' | 'dark';
  forced?: boolean;
  contrast?: 'more';
  /** 앱 설정 글자 크기(settings.textScale) */
  textScale?: 'large' | 'x-large';
}

const W = { width: 1366, height: 768 };
/** 앱 최소 창(tauri.conf.json minWidth·minHeight 720×520) */
const W720 = { width: 720, height: 520 };

export const CONDS: Cond[] = [
  { name: 'w1366-s1-light', vp: W, dpr: 1, scheme: 'light' },
  { name: 'w1366-s1-dark', vp: W, dpr: 1, scheme: 'dark' },
  { name: 'w1366-s1-forced', vp: W, dpr: 1, scheme: 'light', forced: true },
  { name: 'w1366-s1.5-light', vp: W, dpr: 1.5, scheme: 'light' },
  { name: 'w1366-s1.5-dark', vp: W, dpr: 1.5, scheme: 'dark' },
  { name: 'w1366-s1.5-forced', vp: W, dpr: 1.5, scheme: 'light', forced: true },
  // WCAG 1.4.10: 폭 320 CSS px(세로 스크롤 콘텐츠), 가로 줄 콘텐츠는 높이 256
  { name: 'w320-h256-reflow', vp: { width: 320, height: 256 }, dpr: 1, scheme: 'light' },
  { name: 'text-large', vp: W, dpr: 1, scheme: 'light', textScale: 'large' },
  { name: 'text-xlarge', vp: W, dpr: 1, scheme: 'light', textScale: 'x-large' },
  { name: 'contrast-more-light', vp: W, dpr: 1, scheme: 'light', contrast: 'more' },
  { name: 'contrast-more-dark', vp: W, dpr: 1, scheme: 'dark', contrast: 'more' },
  // 1단계 결함이 요구한 조건(DF-07·20·21·31·32·41: 720×520에서만 재현). 1.5배는 1단계 캡처의 배율 축과 맞춘다
  { name: 'w720-s1-light', vp: W720, dpr: 1, scheme: 'light' },
  { name: 'w720-s1-dark', vp: W720, dpr: 1, scheme: 'dark' },
  { name: 'w720-s1.5-light', vp: W720, dpr: 1.5, scheme: 'light' },
  { name: 'w720-s1.5-dark', vp: W720, dpr: 1.5, scheme: 'dark' },
  // DF-X02: 320×231(e2e/screens-data.ts V320, 화면 갤러리의 좁은 환경). 256보다 낮아 고정 줄이 높이를 먹는 것을 본다
  { name: 'w320-h231-light', vp: { width: 320, height: 231 }, dpr: 1, scheme: 'light' },
  // UI 개편 Y4: 앱 글자 크기 아주 크게 × 좁은 창(e2e screens-data의 '아주 크게 320 다크'·'아주 크게 720'). 이 조합이 없어 D3 단추가 상자 밖으로 나간 것을 놓쳤다
  { name: 'text-xlarge-w320-h231', vp: { width: 320, height: 231 }, dpr: 1, scheme: 'dark', textScale: 'x-large' },
  { name: 'text-xlarge-w720', vp: W720, dpr: 1, scheme: 'light', textScale: 'x-large' },
  // UI 개편 T02.1·T02.3: 넓은 창(1920×1080)에서 툴바 열 = 본문 열, [←]·앱 이름 시작 x·본문 한 줄 글자 수 기록(M5 리뷰 8)
  { name: 'w1920-s1-light', vp: { width: 1920, height: 1080 }, dpr: 1, scheme: 'light' },
];
