// 점검 대상 목록과 허용 목록. 허용은 가장 좁게(점검·종류·선택자 정규식, 필요하면 장면·조건까지) 쓰고 근거를 단다.
// 허용에 걸린 발견도 결과 JSON에 `allowed`와 함께 남는다(실패로 세지 않을 뿐).
import type { CheckId, Finding } from './page-checks';
import { tRegex } from '../e2e/copy';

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
    selector: /div\.(?:[\w-]+\.)*(?:row-control|fit-row)(?:\.[\w-]+)*(:nth-of-type\(\d+\))? > button\.btn/,
    reason: '설정 행 조작 칸(.row-control)과 로그인 화면 단추 줄(.fit-row)의 단추도 위 버튼 줄과 같은 규칙이다(ui.css .row-control > .btn·.fit-row > .btn white-space: normal). 감지 않으면 테두리가 카드 밖으로 나갔다(M2 리뷰 D3, app.md 구현 중 변경 150 ⑮). 표본: [문제 보고용 정보 복사]·[다른 계정으로 로그인]·[브라우저 다시 열기] 아주 크게 320×231',
  },
  {
    check: 'variant',
    selector: /./,
    scene: /^gallery$/,
    reason: '갤러리는 모든 변형·크기·상태 조합을 한 판에 늘어놓은 견본이라 층마다 채움 하나·줄 끝 묶음 한 변형 규칙(DC-14 14.1·14.2)의 대상이 아니다. 실제 화면 장면이 이 규칙을 본다(UI 개편 M2)',
  },
  {
    check: 'dialog',
    kind: 'esc',
    selector: /div\.fullsheet/,
    scene: /^editor-native$/,
    reason: '네이티브 m3u8 경로는 hls.js가 없는 웹뷰(WebKit) 흉내다. Tab 순회가 Chromium 내장 영상 컨트롤 안에서 끝나 그 컨트롤이 Esc를 먹는다(탐침: 영상 호스트에서 누른 Esc는 편집 화면을 닫는다). 실제 대상 웹뷰의 내장 컨트롤은 다르므로 자동 판정 밖, 실기 확인 몫',
  },
  // 세 레인 합친 뒤(레인 B DC-23 (b): 카드가 떠 있으면 빈 목록이 한 줄): 720×520에서 문서가 짧아져 키보드 포커스 스크롤이 맨 끝(최대 scrollTop)에 멈춘다.
  // 그 자리에서 주소 입력줄 아랫변이 위쪽 줄(화질 줄·구간 줄 단추)을 우연히 가로지른다. 장면이 고르는 요소(라디오·이름 칸)는 띠 안에 다 보이고,
  // 사용자가 더 올리면 다 보인다. 탐침: 장면 끝 scrollTop/최대 = 이름 고침 224/224, 이름 비움 224/244·긴 이름 224/316(포커스 뒤 이유 줄이 붙어 늚), 충돌 336/364(Space 뒤 보충 문장이 붙어 늚, 포커스 때 끝이었다고 추정)
  {
    check: 'sticky',
    kind: 'cut',
    selector: /choice-/,
    scene: /^x-card-(exists-overwrite|partial-other-fresh)$/,
    cond: /^w720-s1(\.5)?-(light|dark)$/,
    reason: '스크롤이 문서 끝에 멈춘 자리에서 주소 입력줄 아랫변이 화질 줄을 가로지르는 위치 우연(위 주석의 탐침). 고른 라디오·보충 문장은 띠 안에 다 보인다',
  },
  {
    check: 'axe',
    kind: 'target-size',
    selector: /fieldrow-actions/,
    scene: /^x-card-(name-edited|name-empty|truncated)$/,
    cond: /^w720-s1(\.5)?-(light|dark)$/,
    reason: '스크롤이 문서 끝에 멈춘 자리에서 카드 구간 줄 [구간 편집…]이 주소 입력줄 밑으로 10px만 남은 위치 우연(위 주석의 탐침). 이름 칸·[원래 이름으로]는 띠 안에 다 보인다',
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
