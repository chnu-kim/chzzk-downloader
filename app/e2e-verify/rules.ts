// 점검 대상 목록과 허용 목록. 허용은 가장 좁게(점검·종류·선택자 정규식, 필요하면 장면·조건까지) 쓰고 근거를 단다.
// 허용에 걸린 발견도 결과 JSON에 `allowed`와 함께 남는다(실패로 세지 않을 뿐).
import type { CheckId, Finding } from './page-checks';
import { t, tRegex } from '../e2e/copy';

/**
 * 한 줄이어야 하는 요소. 근거:
 * - `.btn`: components.md §2.1 "라벨 안에서는 줄바꿈하지 않는다(white-space: nowrap)" — 감기면 안 되고, 넘치면(spill) 결함
 * - `.badge`: components.md §2.x Badge `white-space: nowrap`
 * - `.kbd`: 단축키 배지(한 덩어리 표기)
 * - `.job-pct`·`span.num`·`.group-title`: 숫자·퍼센트·개수(tabular-nums). "57 / %"처럼 감기면 읽을 수 없다(DF-X03).
 *   `.num` 전체가 아니다: `p.help.num`(로그인 남은 시간 문장)·`.row-help.num`·SettingsRow `class="num"`(행 전체)은
 *   숫자를 품은 문장·행이라 좁은 폭에서 감기는 것이 정상이다(코드 확인: LoginView·AboutSection)
 * - 말줄임(text-overflow: ellipsis)이 걸린 요소는 의도한 잘림(foundations §3.5)이라 잘림·넘침을 세지 않는다(감김만 본다).
 *   1차 실행 표본: 작업 행 상태 줄 `span.job-status.num`(nowrap + ellipsis)이 spill로 잡혔다 → 오탐
 * - 작업 행 상태 줄 `span.job-status.num`은 빼낸다: UI 개편 DC-56 R56-1로 상태 줄·막힌 이유는 말줄임 없이 줄을 바꾸는 것이 명세다(ADR-0087)
 * - `.editor-now`·`.editor-total`·`.tick-label`: 편집기 시각 표기(nowrap 규칙, ui.css)
 * - `[role=menuitem]`·`[role=tab]`: 메뉴 항목·탭 라벨
 */
export const ONE_LINE = ['.btn', '.badge', '.kbd', '.kbd-hint', '.job-pct', 'span.num:not(.row-help):not(.job-status)', '.group-title', '.editor-now', '.editor-total', '.tick-label', '[role="menuitem"]', '[role="tab"]'];

/**
 * 창 폭이 720 이상일 때만 한 줄이어야 하는 요소(320 같은 좁은 창에서는 감겨도 된다). 근거:
 * - B6 제목(`[data-banner-kind="crash"] .notice-title`): 기능 사양 F1 (3) C-f1-1 "720×520·글자 아주 크게에서 1줄 [하네스 one-line/wrap]".
 *   검증 v1 visual-2(아주 크게 1366에서 2줄)를 이 목록이 잡는다(UI 개편 F2-M4)
 */
export const ONE_LINE_WIDE = ['[data-banner-kind="crash"] .notice-title'];
/** 창 폭에 맞는 한 줄 대상(ONE_LINE + 폭이 720 이상이면 ONE_LINE_WIDE) */
export const oneLineFor = (width: number): string[] => (width >= 720 ? [...ONE_LINE, ...ONE_LINE_WIDE] : ONE_LINE);

/**
 * 글자 크게·아주 크게에서 줄 수 제한이 풀려야 하는 제목(clip/clamp). 근거: DC-86 86-4(카드 제목), DC-30(최근 목록 제목, 같은 규칙)
 */
export const CLAMP_FREE = ['.video-title', '.recent-title'];

/** 2.5.8 대상: 포인터로 누르는 것 */
export const TARGETS = [
  'a[href]',
  'button',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="slider"]',
].join(', ');

/**
 * 속성이 아니라 영역으로 나뉘는 상태(state/region-same). inside·outside 가운데 점의 실제 칠한 면 색이 1.1:1(forced는 3:1, UI 개편 M16 T46.1) 미만이면 구별 안 됨.
 * row가 있으면 세로 위치는 그 줄의 가운데다(inside·outside는 가로 범위만 준다).
 * - 타임라인 고른 구간: 안쪽은 트랙(.lane) 그대로, 밖은 흐림 막(.dim)이 덮는다(EditorTimeline.svelte). forced는 흐림 대신 안쪽 칠(.fill-in Highlight)·바깥 Canvas(DC-46 ①). DF-23
 */
/**
 * 화면에 한 번만 보여야 하는 문구(copy/dup-visible, UI 개편 M14 DC-04 ④ T04.9). 근거: DC-04 ④ "보이는 account.offline은 화면에 1개 이하"(DF-48 두 번).
 * 키 목록이라 다음 문구는 여기에 더한다
 */
export const DUP_VISIBLE = [{ key: 'account.offline', source: tRegex('account.offline').source }];

export const REGIONS = [{ name: '타임라인 고른 구간 안 vs 밖', inside: '[data-timeline] .band-in', outside: '[data-timeline] .dim', row: '[data-timeline] .lane-video' }];

export interface Allow {
  check: CheckId;
  kind?: string;
  selector: RegExp;
  scene?: RegExp;
  cond?: RegExp;
  reason: string;
}

/** 표본 확인으로 오탐이라 판정한 것만 넣는다(README "오탐 표본" 절에 근거) */
export const ALLOW: Allow[] = [
  {
    check: 'one-line',
    kind: 'wrap',
    selector: /div\.(notice-)?actions(:nth-of-type\(\d+\))? > button\.btn/,
    reason: '버튼 줄(.actions·.notice-actions) 단추 라벨이 줄 폭보다 길면 줄을 바꾸도록 정했다(ui.css .actions > .btn·.notice-actions > .btn white-space: normal, 가로 스크롤 0 우선, .notice-help와 같은 예외, UI 개편 Y4). 표본: D5 [업데이트하고 다시 시작]·[네이버 로그인 정보 넣기…]·[구간 적용하기 Ctrl+Enter] 아주 크게 320×231',
  },
  {
    check: 'one-line',
    kind: 'wrap',
    selector: /div\.(?:[\w-]+\.)*(?:row-control|fit-row|field-line-actions)(?:\.[\w-]+)*(:nth-of-type\(\d+\))? > button\.btn/,
    reason: '설정 행 조작 칸(.row-control)과 로그인 화면 단추 줄(.fit-row)의 단추도 위 버튼 줄과 같은 규칙이다(ui.css .row-control > .btn·.fit-row > .btn white-space: normal). 감지 않으면 테두리가 카드 밖으로 나갔다(M2 리뷰 D3, app.md 구현 중 변경 150 ⑮). 표본: [문제 보고용 정보 복사]·[다른 계정으로 로그인]·[브라우저 다시 열기] 아주 크게 320×231',
  },
  {
    check: 'variant',
    selector: /./,
    scene: /^gallery$/,
    reason: '갤러리는 모든 변형·크기·상태 조합을 한 판에 늘어놓은 견본이라 층마다 채움 하나·줄 끝 묶음 한 변형 규칙(DC-14 14.1·14.2)의 대상이 아니다. 실제 화면 장면이 이 규칙을 본다(UI 개편 M2)',
  },
  {
    check: 'text-inset',
    kind: 'tight',
    selector: /button\.btn(?:\.[\w-]+)*\.btn-lg(?:\.[\w-]+)*(:nth-of-type\(\d+\))?$/,
    scene: /^gallery$/,
    reason: '랜딩 CTA 크기(btn-lg)는 글자 크기 설정을 따르지 않는다(foundations §3.2 --control-h-lg, ADR-0047). 앱 화면은 btn-lg를 쓰지 않고 Worker에는 글자 크기 설정이 없어, 갤러리 견본의 아주 크게에서만 글자(행간 38)가 높이 36 상자에 붙는다. 표본: 갤러리 아주 크게 w320·w720 btn-lg 아래 3px(UI 개편 M10)',
  },
  {
    check: 'dialog',
    kind: 'esc',
    selector: /div\.fullsheet/,
    scene: /^editor-native$/,
    reason: '네이티브 m3u8 경로는 hls.js가 없는 웹뷰(WebKit) 흉내다. Tab 순회가 Chromium 내장 영상 컨트롤 안에서 끝나 그 컨트롤이 Esc를 먹는다(탐침: 영상 호스트에서 누른 Esc는 편집 화면을 닫는다). 실제 대상 웹뷰의 내장 컨트롤은 다르므로 자동 판정 밖, 실기 확인 몫',
  },
];

export function applyAllow(f: Finding, scene: string, cond: string): Finding {
  const hit = ALLOW.find(
    (a) => a.check === f.check && (!a.kind || a.kind === f.kind) && a.selector.test(f.selector) && (!a.scene || a.scene.test(scene)) && (!a.cond || a.cond.test(cond)),
  );
  return hit ? { ...f, allowed: hit.reason } : f;
}

/** axe best-practice `heading-order`를 더 켜는 장면(UI 개편 DC-23 T23.4: 빈 상태 panel 제목 단계 = 담은 섹션 + 1) */
export const HEADING_ORDER_SCENES = ['home-first', 'home-cleared'];

/**
 * 카드·불러오는 중·불러오기 오류가 떠 있고 목록이 빈 장면: 빈 상태는 (b) inline 한 줄이고 3단계(ol.steps)가 없어야 한다
 * (UI 개편 DC-23 23-2 (b), T23.6). 장면 단언 layout/empty-kind
 */
export const EMPTY_B_SCENES = ['card-watch-idle', 'card-worst', 'home-loading'];

/** 네이버 로그인 정보 펼침 행을 펼친 장면: 쿠키 행 탐침(UI 개편 DC-79 T79.1, pixel-checks.ts cookieProbe)을 돈다 */
export const COOKIE_PROBE_SCENES = ['x-settings-cookie-saved-off', 'x-settings-cookie-both-required', 'settings-advanced'];

/**
 * layout/load-shift 명시 예외(UI 개편 DC-76 76-2, T76.8): 단추 묶음이 다음 줄로 감기는 좁은 레이아웃(폭 320·아주 크게)에서
 * 기본값이 아닌 파일 이름 규칙을 불러오면 [기본값으로]가 생겨 그 행이 한 줄 늘어난다. 불러오는 동안은 기본값인지 몰라 자리 표시가
 * 단추 줄을 미리 잡을 수 없다(DC-24-2 Skeleton = 전폭 입력 + 예시 줄 그대로). 그 행의 높이 차와 그만큼 아래 행이 밀린 것만 세지 않는다
 */
export const LOAD_SHIFT_EXEMPT: { key: string; cond: RegExp; reason: string }[] = [
  { key: t('settings.fileNameTemplate'), cond: /^(w320-|text-xlarge)/, reason: 'DC-76 76-2: 좁은 레이아웃에서 불러온 규칙이 기본값이 아니면 단추 묶음 한 줄이 늘어난다' },
  // M19a 리뷰 D1 장면(x-settings-editors-loading): 편집자 머리 행 도움말은 목록 결과(없음·있음·보낸 초대·상한)로 정해져 불러오는 동안
  // 글을 알 수 없다(DC-24-2의 '도움말은 진짜 글자'가 닿지 않는 자리, Skeleton 한 줄). 폭 320에서는 그 글이 두 줄 이상으로 감겨 한 줄 늘어난다.
  // 넓은 폭·글자 크게는 한 줄이라 예외가 아니다(막대 높이는 도움말 한 줄과 같다: design/ui.css .row-help > .skeleton-line)
  { key: t('editors.title'), cond: /^(w320-|text-xlarge-w320)/, reason: 'M19a 리뷰 D1: 좁은 폭에서 목록 결과로 정해지는 편집자 도움말이 감겨 한 줄 늘어난다' },
];
