// 점검 대상 목록과 허용 목록. 허용은 가장 좁게(점검·종류·선택자 정규식, 필요하면 장면·조건까지) 쓰고 근거를 단다.
// 허용에 걸린 발견도 결과 JSON에 `allowed`와 함께 남는다(실패로 세지 않을 뿐).
import type { CheckId, Finding } from './page-checks';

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
 * - `.editor-now`·`.editor-total`·`.tick-label`: 편집기 시각 표기(nowrap 규칙, ui.css)
 * - `[role=menuitem]`·`[role=tab]`: 메뉴 항목·탭 라벨
 */
export const ONE_LINE = ['.btn', '.badge', '.kbd', '.job-pct', 'span.num:not(.row-help)', '.group-title', '.editor-now', '.editor-total', '.tick-label', '[role="menuitem"]', '[role="tab"]'];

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
 * 속성이 아니라 영역으로 나뉘는 상태(state/region-same). inside·outside 가운데 점의 실제 칠한 면 색이 1.1:1 미만이면 구별 안 됨.
 * row가 있으면 세로 위치는 그 줄의 가운데다(inside·outside는 가로 범위만 준다).
 * - 타임라인 고른 구간: 안쪽은 트랙(.lane) 그대로, 밖은 흐림 막(.dim)이 덮는다(EditorTimeline.svelte). DF-23
 */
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
    selector: /div\.notice-help(:nth-of-type\(\d+\))? > button\.btn/,
    reason: '오류 Notice 도움말 링크 버튼은 주제 이름이 길어 좁은 창·큰 글자에서 줄을 바꾸도록 정했다(ui.css .notice-help > .btn white-space: normal, 가로 스크롤 0 우선). 1차 실행 표본: card-not-own 320',
  },
  {
    check: 'one-line',
    kind: 'wrap',
    selector: /div\.(notice-)?actions(:nth-of-type\(\d+\))? > button\.btn/,
    reason: '버튼 줄(.actions·.notice-actions) 단추 라벨이 줄 폭보다 길면 줄을 바꾸도록 정했다(ui.css .actions > .btn·.notice-actions > .btn white-space: normal, 가로 스크롤 0 우선, .notice-help와 같은 예외, UI 개편 Y4). 표본: D5 [업데이트하고 다시 시작]·[네이버 로그인 정보 넣기…]·[구간 적용하기 Ctrl+Enter] 아주 크게 320×231',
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
