/* 생성물. 원천 design/tokens/·design/ui.css, 생성기 scripts/design/tokens.mjs. 손으로 고치지 않는다 */
export const SITE_CSS = `/* [root] 라이트 기본값. ref 팔레트와 sys 토큰 */
:root {
  color-scheme: light dark;
  --ref-gray-220: #1B1B1B;
  --ref-gray-240: #1F1F1F;
  --ref-gray-290: #2B2B2B;
  --ref-gray-320: #333333;
  --ref-gray-350: #3A3A3A;
  --ref-gray-400: #484848;
  --ref-gray-480: #5D5D5D;
  --ref-gray-540: #6F6F6F;
  --ref-gray-600: #808080;
  --ref-gray-620: #868686;
  --ref-gray-700: #9E9E9E;
  --ref-gray-720: #A4A4A4;
  --ref-gray-890: #DBDBDB;
  --ref-gray-930: #E8E8E8;
  --ref-gray-965: #F3F3F3;
  --ref-white: #FFFFFF;
  --ref-blue-33: #233651;
  --ref-blue-48: #0056C5;
  --ref-blue-50: #085DC7;
  --ref-blue-54: #0067DF;
  --ref-blue-57: #1E72E4;
  --ref-blue-74: #70ADFB;
  --ref-blue-95: #E2F0FF;
  --ref-red-33: #502824;
  --ref-red-52: #BE2323;
  --ref-red-53: #C51E21;
  --ref-red-56: #CC3430;
  --ref-red-75: #FA8880;
  --ref-red-95: #FFE7E4;
  --ref-amber-33: #433215;
  --ref-amber-51: #945500;
  --ref-amber-78: #E8AA4E;
  --ref-amber-96: #FFF0D4;
  --ref-black-a8: rgba(0, 0, 0, 0.08);
  --ref-black-a10: rgba(0, 0, 0, 0.10);
  --ref-black-a30: rgba(0, 0, 0, 0.30);
  --ref-black-a50: rgba(0, 0, 0, 0.50);
  --ref-black-a45: rgba(0, 0, 0, 0.45);
  --ref-white-a8: rgba(255, 255, 255, 0.08);
  --ref-white-a10: rgba(255, 255, 255, 0.10);
  --ref-white-a60: rgba(255, 255, 255, 0.60);
  --bg: var(--ref-gray-965);
  --surface: var(--ref-white);
  --surface-2: var(--ref-gray-930);
  --surface-pressed: var(--ref-gray-890);
  --raised: var(--ref-white);
  --track: var(--ref-gray-930);
  --fg: var(--ref-gray-220);
  --fg-muted: var(--ref-gray-480);
  --fg-disabled: var(--ref-gray-700);
  --separator: var(--ref-black-a10);
  --border-strong: var(--ref-gray-600);
  --frame-edge: var(--ref-black-a10);
  --accent: var(--ref-blue-54);
  --accent-pressed: var(--ref-blue-48);
  --accent-ink: var(--ref-blue-50);
  --accent-soft: var(--ref-blue-95);
  --on-accent: var(--ref-white);
  --danger: var(--ref-red-53);
  --danger-ink: var(--ref-red-52);
  --danger-soft: var(--ref-red-95);
  --warning-ink: var(--ref-amber-51);
  --warning-soft: var(--ref-amber-96);
  --focus: var(--accent-ink);
  --scrim: var(--ref-black-a30);
  --range-dim: var(--ref-white-a60);
  --shadow-menu: 0 0 0 1px var(--ref-black-a8), 0 4px 12px rgba(0, 0, 0, 0.14);
  --shadow-toast: 0 0 0 1px var(--ref-black-a8), 0 6px 20px rgba(0, 0, 0, 0.16);
  --shadow-dialog: 0 0 0 1px var(--ref-black-a10), 0 16px 40px rgba(0, 0, 0, 0.22);
  --font-sans: system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans CJK KR', 'Noto Sans KR', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif;
  --font-mono: ui-monospace, 'SF Mono', Menlo, Consolas, 'Cascadia Mono', 'D2Coding', monospace;
  --text-caption: 12px;
  --leading-caption: 16px;
  --text-body: 13px;
  --leading-body: 16px;
  --text-title: 15px;
  --leading-title: 20px;
  --text-display: 17px;
  --leading-display: 22px;
  --leading-read: 20px;
  --text-section: 32px;
  --leading-section: 40px;
  --text-sub: 20px;
  --leading-sub: 28px;
  --text-lead: 20px;
  --leading-lead: 32px;
  --text-small: 14px;
  --leading-small: 22px;
  --weight-regular: 400;
  --weight-strong: 600;
  --space-2: 2px;
  --space-4: 4px;
  --space-6: 6px;
  --space-8: 8px;
  --space-12: 12px;
  --space-16: 16px;
  --space-20: 20px;
  --space-24: 24px;
  --space-32: 32px;
  --space-40: 40px;
  --space-48: 48px;
  --space-64: 64px;
  --space-96: 96px;
  --edge: var(--space-20);
  --gap-sibling: var(--space-8);
  --gap-label: var(--space-6);
  --section-gap: var(--space-96);
  --radius-badge: 4px;
  --radius-control: 6px;
  --radius-group: 10px;
  --radius-overlay: 12px;
  --radius-pill: 999px;
  --control-h-sm: 24px;
  --control-h: 28px;
  --control-h-lg: 36px;
  --control-h-xl: 48px;
  --row-h: 36px;
  --toolbar-h: 44px;
  --site-header-h: 56px;
  --hit-min: 24px;
  --icon-sm: 16px;
  --icon-md: 20px;
  --icon-stroke: 1.5px;
  --switch-w: 54px;
  --switch-h: 24px;
  --switch-knob: 20px;
  --radio-size: 16px;
  --progress-h: 6px;
  --badge-h: 18px;
  --label-w: 80px;
  --pct-w: 40px;
  --watch-max-h: 360px;
  --timeline-label-w: 64px;
  --timeline-lane-h: 48px;
  --timeline-lane-sm-h: 32px;
  --timeline-handle-w: 12px;
  --timeline-band-w: 2px;
  --content-max: 800px;
  --reading-max: 680px;
  --doc-shell-max: 1160px;
  --docs-nav-w: 208px;
  --docs-toc-w: 192px;
  --feature-min: 400px;
  --card-min: 240px;
  --dialog-w: 440px;
  --motion-fast: 100ms;
  --motion-base: 200ms;
  --motion-slow: 300ms;
  --motion-spin: 800ms;
  --ease-out: cubic-bezier(0.2, 0, 0, 1);
  --ease-in: cubic-bezier(0.4, 0, 1, 1);
  --progress-tween: 250ms;
  --z-sticky: 10;
  --z-menu: 20;
  --z-drop: 30;
  --z-toast: 40;
  --z-dialog: 50;
}

/* [dark-media] OS가 다크일 때. data-theme="light"로 고른 라이트는 제외 */
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) {
    --bg: var(--ref-gray-240);
    --surface: var(--ref-gray-290);
    --surface-2: var(--ref-gray-350);
    --surface-pressed: var(--ref-gray-400);
    --raised: var(--ref-gray-320);
    --track: var(--ref-gray-240);
    --fg: var(--ref-gray-930);
    --fg-muted: var(--ref-gray-720);
    --fg-disabled: var(--ref-gray-540);
    --separator: var(--ref-white-a10);
    --border-strong: var(--ref-gray-620);
    --frame-edge: var(--ref-gray-400);
    --accent: var(--ref-blue-57);
    --accent-pressed: var(--ref-blue-50);
    --accent-ink: var(--ref-blue-74);
    --accent-soft: var(--ref-blue-33);
    --danger: var(--ref-red-56);
    --danger-ink: var(--ref-red-75);
    --danger-soft: var(--ref-red-33);
    --warning-ink: var(--ref-amber-78);
    --warning-soft: var(--ref-amber-33);
    --scrim: var(--ref-black-a50);
    --range-dim: var(--ref-black-a45);
    --shadow-menu: inset 0 0 0 1px var(--ref-white-a8), 0 4px 12px rgba(0, 0, 0, 0.40);
    --shadow-toast: inset 0 0 0 1px var(--ref-white-a8), 0 6px 20px rgba(0, 0, 0, 0.45);
    --shadow-dialog: inset 0 0 0 1px var(--ref-white-a10), 0 16px 40px rgba(0, 0, 0, 0.55);
  }
}

/* [dark-theme] 사용자가 고른 다크(dark-media와 같은 선언) */
:root:where([data-theme="dark"]) {
  --bg: var(--ref-gray-240);
  --surface: var(--ref-gray-290);
  --surface-2: var(--ref-gray-350);
  --surface-pressed: var(--ref-gray-400);
  --raised: var(--ref-gray-320);
  --track: var(--ref-gray-240);
  --fg: var(--ref-gray-930);
  --fg-muted: var(--ref-gray-720);
  --fg-disabled: var(--ref-gray-540);
  --separator: var(--ref-white-a10);
  --border-strong: var(--ref-gray-620);
  --frame-edge: var(--ref-gray-400);
  --accent: var(--ref-blue-57);
  --accent-pressed: var(--ref-blue-50);
  --accent-ink: var(--ref-blue-74);
  --accent-soft: var(--ref-blue-33);
  --danger: var(--ref-red-56);
  --danger-ink: var(--ref-red-75);
  --danger-soft: var(--ref-red-33);
  --warning-ink: var(--ref-amber-78);
  --warning-soft: var(--ref-amber-33);
  --scrim: var(--ref-black-a50);
  --range-dim: var(--ref-black-a45);
  --shadow-menu: inset 0 0 0 1px var(--ref-white-a8), 0 4px 12px rgba(0, 0, 0, 0.40);
  --shadow-toast: inset 0 0 0 1px var(--ref-white-a8), 0 6px 20px rgba(0, 0, 0, 0.45);
  --shadow-dialog: inset 0 0 0 1px var(--ref-white-a10), 0 16px 40px rgba(0, 0, 0, 0.55);
}

/* [theme-scheme] 고른 테마의 color-scheme */
:root:where([data-theme="light"]) {
  color-scheme: light;
}
:root:where([data-theme="dark"]) {
  color-scheme: dark;
}

/* [window-inactive] 비활성 창(macOS): 선택 면을 회색으로. 다크 블록 뒤에 온다 */
:root:where([data-window-active="false"]) {
  --accent-soft: var(--surface-2);
}

/* [reading] Worker 읽기 척도. main에 붙는다 */
[data-scale="reading"] {
  --text-caption: 13px;
  --leading-caption: 20px;
  --text-body: 16px;
  --leading-body: 28px;
  --text-title: 17px;
  --leading-title: 24px;
  --text-display: 24px;
  --leading-display: 32px;
  --text-hero: 48px;
  --leading-hero: 56px;
  --leading-read: 22px;
}
@media (max-width: 599px) {
  [data-scale="reading"] {
    --leading-body: 26px;
    --text-display: 20px;
    --leading-display: 28px;
    --text-hero: 32px;
    --leading-hero: 40px;
    --text-section: 24px;
    --leading-section: 32px;
    --text-sub: 17px;
    --leading-sub: 24px;
    --text-lead: 17px;
    --leading-lead: 28px;
    --section-gap: var(--space-64);
  }
}

/* [contrast] 대비 증가. 다크 블록 뒤라 다크에서도 이긴다 */
@media (prefers-contrast: more) {
  :root:where(*) {
    --fg-muted: var(--fg);
    --separator: var(--fg);
    --border-strong: var(--fg);
    --frame-edge: var(--fg);
  }
}

/* [coarse] 터치(2-in-1). any-pointer만 본다 */
@media (any-pointer: coarse) {
  :root:where(*) {
    --control-h-sm: 40px;
    --control-h: 40px;
    --control-h-lg: 44px;
    --row-h: 44px;
    --hit-min: 40px;
  }
}

/* [reduce] 움직임 줄이기: 이동·크기는 1ms, 눌림 피드백·불투명도는 남긴다 */
@media (prefers-reduced-motion: reduce) {
  :root:where(*) {
    --motion-base: 1ms;
    --motion-slow: 1ms;
    --progress-tween: 1ms;
  }
}

/* [ui] design/ui.css */
/* 기본 컴포넌트 CSS 원천(components.md 0.2). 앱의 ui/ 컴포넌트와 Worker 페이지가 같은 클래스를 쓴다.
   값은 전부 var() 토큰이다. 리터럴은 0 · 0px · 선 굵기 1px · 2px(border·outline) · 50% · 100% ·
   라디오 고리(inset 0 0 0 4px var(--surface)) · linear · infinite · forced-colors 시스템 색 키워드뿐이다.
   전역 리셋과 유틸(box-sizing · body · sr-only · num · ellipsis · 포인터 모양 · 선택 가능 여부 · 포커스 컨테이너)은
   앱 app.css와 Worker site.css의 몫이라 여기 없다. 상태는 HTML 속성과 의사 클래스로만 그린다. */

/* ---------- 아이콘 · 스피너 · 앱 마크 ---------- */

.icon {
  width: var(--icon-sm);
  height: var(--icon-sm);
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.icon path {
  stroke-width: var(--icon-stroke);
}

.mark {
  width: var(--icon-md);
  height: var(--icon-md);
  flex: none;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* ---------- 버튼 ---------- */

.btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  flex: none;
  min-height: var(--control-h);
  min-width: var(--hit-min);
  padding: 0 var(--space-12);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--fg);
  font-family: var(--font-sans);
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-regular);
  text-decoration: none;
  white-space: nowrap;
  transition: background-color var(--motion-fast) var(--ease-out);
}
.btn-sm {
  min-height: var(--control-h-sm);
  padding: 0 var(--space-8);
}
.btn-lg {
  min-height: var(--control-h-lg);
  padding: 0 var(--space-20);
  font-size: var(--text-title);
  line-height: var(--leading-title);
  font-weight: var(--weight-strong);
}
.btn.tone-danger {
  color: var(--danger-ink);
}
.btn-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--on-accent);
}
/* 문장 속 링크: 색만으로 구별하지 않게 밑줄을 더한다(WCAG 1.4.1) */

/* 토글 단추(aria-pressed, components.md §2.1): 켜짐은 중립 눌림 면 + 1px 테두리. 면 차이(약 1.24:1)만으로는 상태가 안 보여
   색이 아닌 둘째 단서로 테두리를 더한다(RE20, D67). 파란 면은 쓰지 않는다. 꺼짐 유령 단추는 테두리가 없다 */
.btn[aria-pressed="true"] {
  background: var(--surface-2);
  border-color: var(--border-strong);
  color: var(--fg);
}

/* hover는 유령 버튼만, 눌림은 모든 버튼에 있다. 비활성은 둘 다 받지 않는다 */
.btn-ghost:not([disabled], [aria-disabled="true"]):hover {
  background: var(--surface-2);
}
.btn:not([disabled], [aria-disabled="true"]):active {
  background: var(--surface-2);
}
.btn.tone-danger:not([disabled], [aria-disabled="true"]):active {
  background: var(--danger-soft);
}
.btn-primary:not([disabled], [aria-disabled="true"]):active {
  background: var(--accent-pressed);
  border-color: var(--accent-pressed);
}
.btn-ghost:not([disabled], [aria-disabled="true"]):active {
  background: var(--surface-pressed);
}
.btn-ghost.tone-danger:not([disabled], [aria-disabled="true"]):active {
  background: var(--danger-soft);
}

/* 비활성: 변형마다 따로 명세해 특이도로 서로 이기지 않게 한다 */
.btn[disabled],
.btn[aria-disabled="true"] {
  background: var(--surface);
  border-color: var(--separator);
  color: var(--fg-disabled);
}
.btn-primary[disabled],
.btn-primary[aria-disabled="true"] {
  background: var(--surface-2);
  border-color: var(--surface-2);
  color: var(--fg-disabled);
}

/* 불러오는 중: 폭을 유지한 채 글자만 투명하게 하고 가운데에 스피너를 둔다.
   visibility: hidden은 접근성 트리에서 이름을 지우므로 쓰지 않는다 */
.btn[aria-busy="true"][aria-disabled="true"] {
  background: var(--surface);
  border-color: var(--border-strong);
  color: var(--fg-muted);
}
.btn-primary[aria-busy="true"][aria-disabled="true"] {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--on-accent);
}

/* ---------- 아이콘 버튼 ---------- */

/* ---------- 입력칸 · 비밀 입력칸 · 선택 상자 ---------- */

.field {
  width: 100%;
  min-width: 0;
  min-height: var(--control-h);
  padding: 0 var(--space-8);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--fg);
  font-family: var(--font-sans);
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-regular);
}
.field::placeholder {
  color: var(--fg-muted);
  opacity: 1;
}
.field[aria-invalid="true"] {
  border-color: var(--danger-ink);
}
.field[readonly] {
  background: var(--surface-2);
  border-color: var(--border-strong);
  color: var(--fg);
}
.field[disabled] {
  background: var(--surface-2);
  border-color: var(--separator);
  color: var(--fg-disabled);
}
.field[disabled]::placeholder {
  color: var(--fg-disabled);
}

/* 상자가 테두리와 면을 갖고 안의 입력칸은 테두리가 없다. 포커스 링은 상자에 그린다 */

/* ---------- 스위치 ---------- */

/* ---------- 라디오 그룹 ---------- */
.radio {
  flex: none;
  width: var(--radio-size);
  height: var(--radio-size);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: var(--surface);
}

/* ---------- 펼침 ---------- */

.disclosure {
  background: var(--surface);
  border: 1px solid var(--separator);
  border-radius: var(--radius-group);
}
.disclosure > summary {
  display: flex;
  align-items: center;
  gap: var(--space-6);
  min-height: var(--row-h);
  padding: var(--space-6) var(--space-12);
  border-radius: var(--radius-group);
  color: var(--fg);
  font-weight: var(--weight-strong);
  list-style: none;
}
.disclosure > summary::-webkit-details-marker {
  display: none;
}
.disclosure > summary > h2,
.disclosure > summary > h3 {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-strong);
}
.disclosure > summary .icon {
  color: var(--fg-muted);
  transition: transform var(--motion-fast) var(--ease-out);
}
.disclosure[open] > summary .icon {
  transform: rotate(90deg);
}
.disclosure > summary:active {
  background: var(--surface-2);
}
.disclosure-panel {
  padding: 0 var(--space-12) var(--space-12);
}
/* group: 목록 그룹 머리(caption 600 muted, 상자 없음). 머리 줄이 토글이고 삼각형은 왼쪽. 패널은 호출부의 그룹 상자다 */

/* ---------- 메뉴 ---------- */

/* ---------- 창 전체 시트(구간 편집 화면, components.md Sheet) ---------- */

/* 구간 편집 화면 부제: 어느 영상인지 말하는 유일한 글자라 --fg-muted가 아니다(foundations §3). 한 줄 말줄임,
   좁은 레이아웃은 layout.css가 두 줄까지로 푼다(range-editor.md §6.3) */

/* 열린 동안 body 직속 모달 층이다(modalLayer). 안은 세로 flex: 머리 줄(고정)과 스크롤되는 몸통을 소비자가 나눈다 */

/* ---------- 대화상자 ---------- */
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gap-sibling);
}

/* ---------- 알림 ---------- */

.notice {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--space-8);
  padding: var(--space-8) var(--space-12);
  border-radius: var(--radius-control);
  background: var(--surface-2);
  color: var(--fg);
  line-height: var(--leading-read);
}
.notice > .icon {
  color: var(--fg-muted);
}
.notice-inline > .icon,
.notice-banner > .icon,
.notice-toast > .icon {
  width: var(--icon-md);
  height: var(--icon-md);
}
.notice > p,
.notice-text {
  flex: 1 1 0;
  min-width: 0;
  margin: 0;
}
/* 동작 버튼이 있으면 본문 열이 약 12글자보다 좁아지기 전에 버튼이 아래 줄로 간다(components.md §2.12 "좁으면 아래 줄").
   글자 크기를 따라 커지고, 아이콘과 한 줄에 남도록 열 폭에서 아이콘·gap을 뺀 값을 넘지 않는다 */
.notice-title {
  font-weight: var(--weight-strong);
}
/* 오류 L2 도움말 링크(patterns.md §10.1): 동작 버튼 줄과 분리된 자기 줄. 본문 열(아이콘 + gap 뒤)에 맞춘다 */
/* 접는 보충 줄(Notice details, D69): help 줄과 같이 본문 열(아이콘 + gap 뒤)에 맞춘 자기 줄. 라이브 영역 밖 */
/* 링크 글자가 길어(주제 이름) 좁은 창·큰 글자에서 줄을 바꾼다(가로 스크롤 0) */
:where(.notice).tone-warning {
  background: var(--warning-soft);
}
:where(.notice).tone-warning > .icon {
  color: var(--warning-ink);
}
:where(.notice).tone-danger {
  background: var(--danger-soft);
}
:where(.notice).tone-danger > .icon {
  color: var(--danger-ink);
}
.notice-row {
  padding: 0;
  background: transparent;
  line-height: var(--leading-body);
}
.notice-row > .icon {
  width: var(--icon-sm);
  height: var(--icon-sm);
}

/* 토스트 띠: 본문 열 안쪽 폭으로 하단에 뜬다. 띠 자체는 클릭을 가로채지 않는다 */

/* ---------- 등장·퇴장(메뉴·토스트·대화상자, components.md §2.9·§2.10·§2.13) ----------
   @starting-style이 하한 밖이라(foundations §11) 속성 토글 + transition으로 한다: 컴포넌트가 붙일 때 data-motion="enter"를 두고
   다음 프레임에 지운다(등장). 닫을 때 data-motion="leave"를 두고 transitionend 뒤에 떼어 낸다(퇴장). 메뉴는 퇴장이 없다(즉시).
   reduce에서는 토큰이 1ms라 곧바로 끝난다(foundations §7.1). */

/* ---------- 빈 상태 ---------- */

.empty {
  text-align: center;
}
.empty > h2 {
  margin: 0;
  font-size: var(--text-display);
  line-height: var(--leading-display);
  font-weight: var(--weight-strong);
  color: var(--fg);
}
.empty > p {
  margin: var(--space-8) 0 0;
  color: var(--fg-muted);
  line-height: var(--leading-read);
}
.empty > .btn {
  margin-top: var(--space-16);
}
.empty > .steps {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--space-8) var(--space-24);
  margin: var(--space-16) 0 0;
  padding: 0;
  list-style: none;
  counter-reset: step;
}
.empty > .steps > li {
  display: flex;
  align-items: center;
  gap: var(--space-6);
  counter-increment: step;
}
.empty > .steps > li::before {
  content: counter(step);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--badge-h);
  height: var(--badge-h);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  color: var(--fg);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
  font-weight: var(--weight-strong);
  font-variant-numeric: tabular-nums;
}

/* ---------- 틀: 열 · 면 · 행 · 폼 행 · 툴바 ---------- */

.col {
  max-width: var(--content-max);
  margin: 0 auto;
  padding: var(--space-16) var(--edge) var(--space-32);
}
.toolbar > .col,
.toaster > .col,
.site-header > .col {
  padding-top: 0;
  padding-bottom: 0;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gap-sibling);
  min-height: var(--row-h);
  padding: var(--space-6) var(--space-12);
}

/* 쌓은 행(components.md §2.17): 긴 값을 치는 입력칸은 라벨·도움말 아래 전체 폭에 두고 버튼이 그 아래로 이어진다 */

/* ---------- 표시: 배지 · 키 힌트 · 진행 막대 · 자리표시 ---------- */

.badge {
  display: inline-flex;
  align-items: center;
  flex: none;
  min-height: var(--badge-h);
  padding: 0 var(--space-6);
  border-radius: var(--radius-badge);
  background: var(--surface-2);
  color: var(--fg);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
  font-weight: var(--weight-strong);
  white-space: nowrap;
}

.kbd {
  display: inline-flex;
  align-items: center;
  min-height: var(--badge-h);
  padding: 0 var(--space-4);
  border-radius: var(--radius-badge);
  background: var(--surface-2);
  color: var(--fg-muted);
  font-family: var(--font-sans);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
  font-weight: var(--weight-regular);
}
.btn-primary .kbd {
  background: transparent;
  border: 1px solid var(--on-accent);
  color: var(--on-accent);
}

/* ---------- 드롭 오버레이 ---------- */

/* ---------- 구간 편집 조작 줄(range-editor.md §8.1) ----------
   3칸 격자: 지금 시각 · 단추 일곱 · 전체 길이. 좁은 레이아웃은 layout.css가 첫 줄 시각 둘, 둘째 줄 단추로 접는다 */

/* ---------- forced-colors(Windows 고대비). components.md 3 · foundations 2.7 ---------- */

@media (forced-colors: active) {
  .btn,
  .btn.btn-ghost,
  .icon-btn,
  .field,
  .field-wrap,
  .select {
    border: 1px solid CanvasText;
    color: ButtonText;
  }
  .field,
  .field-wrap,
  .field-wrap > input {
    color: CanvasText;
  }
  /* 테두리가 생기면 상자가 보이므로 끝자리 보정을 접는다(상자 가장자리가 열 안쪽 x에 닿는다) */
  /* 토글 켜짐: Highlight 면 + HighlightText(2px Highlight 윤곽은 포커스 outline과 구별되지 않는다) */
  .btn[aria-pressed="true"] {
    background: Highlight;
    color: HighlightText;
  }
  .btn[aria-pressed="true"] .icon,
  .btn-ghost[aria-pressed="true"] .icon {
    color: HighlightText;
  }
  .btn-primary {
    background: Highlight;
    color: HighlightText;
  }
  .btn-primary .kbd {
    border-color: HighlightText;
    color: HighlightText;
  }
  .btn[disabled],
  .btn[aria-disabled="true"],
  .icon-btn[disabled],
  .field[disabled],
  .field-wrap > input:disabled,
  .select[disabled],
  .menu-item[aria-disabled="true"],
  .choice:has(input:disabled) {
    color: GrayText;
  }
  .badge,
  .kbd,
  .surface,
  .disclosure,
  .notice {
    border: 1px solid CanvasText;
  }
  .notice-row {
    border: 0;
  }
  /* summary는 forced-colors에서 LinkText로 나올 수 있다: 버튼 글자색으로 고정한다 */
  .disclosure > summary,
  .disclosure-toggle {
    color: ButtonText;
  }
  .radio {
    border-color: CanvasText;
  }
}

/* [site] worker/src/http/site.css */
/* Worker 웹 전용 CSS(docs/design/system/web.md, 사이트 개편 ADR-0036·0037·0040·0041·0046). 토큰(생성물)과 design/ui.css 뒤에 이어 붙는다.
   값은 전부 var() 토큰이고, 앱 app.css가 가진 전역 규칙(리셋·글자 유틸·sr-only)을 웹에 다시 정의한다.
   셸 다섯(ADR-0037): 띠 셸(.page-band), 문서 셸(body.doc-shell: 960 이상 목록 열, 1200 이상 목차 열), 상태 셸(.page-status, 틀 가운데 680 판),
   UI 셸(.page-ui, 800 열, 읽기 척도). 틀(.frame)은 머리글·바닥글·모든 셸에서 1160 하나다(사이트 개편 2회차): 페이지를 옮겨도 사이트 이름과
   메뉴가 움직이지 않고, 문서 셸의 목록 왼쪽 끝 = 사이트 이름 왼쪽 끝, 목차 오른쪽 끝 = 메뉴 오른쪽 끝이 한 세로선에 선다.
   분기점은 600 미만(599px) 하나 + 문서 셸 안의 960 이상·1200 이상 둘이다. 960·1200 블록의 선택자는 모두 .doc-shell로 시작한다(assets.test).
   전환은 없다: ui.css의 transition은 아래 "전환 없음" 규칙이 웹에서 끈다. */

/* ---------- 리셋 · 전역 ---------- */

*,
*::before,
*::after {
  box-sizing: border-box;
}

html {
  font-size: 16px;
  word-break: keep-all;
  overflow-wrap: anywhere;
  /* 한국어 줄 머리 금지 문자(닫는 문장 부호 등)를 엄격히 지킨다. 가운뎃점은 생성기가 낱말 잇기로 묶는다(markup.ts) */
  line-break: strict;
}

body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: var(--font-sans);
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-regular);
}
/* 웹은 앱의 default 커서 규칙을 쓰지 않는다. 글자는 선택할 수 있다 */
body.web {
  cursor: auto;
  user-select: text;
}

h1,
h2,
h3,
h4,
p,
ul,
ol,
dl,
dd,
pre,
figure,
fieldset {
  margin: 0;
}
fieldset {
  padding: 0;
  border: 0;
  min-width: 0;
}
ul,
ol {
  padding-inline-start: var(--space-20);
}
button,
input,
select,
textarea {
  font: inherit;
  color: inherit;
  margin: 0;
}
img {
  display: block;
  max-width: 100%;
  height: auto;
}

/* 제목 위계(웹 척도 §4): 문서·상태·UI 셸 h1 = section, 문서 h2 = display, 문서 h3 = sub. 띠 셸 h2는 .band에서 section */
h1 {
  font-size: var(--text-section);
  line-height: var(--leading-section);
  font-weight: var(--weight-strong);
}
h2 {
  font-size: var(--text-display);
  line-height: var(--leading-display);
  font-weight: var(--weight-strong);
}
h3 {
  font-size: var(--text-sub);
  line-height: var(--leading-sub);
  font-weight: var(--weight-strong);
}
/* 랜딩 h1 하나: 48/56(읽기 척도 블록이 600 미만에서 32/40) */
h1.hero {
  font-size: var(--text-hero);
  line-height: var(--leading-hero);
}

/* 포커스 링은 전역 한 줄이다 */
:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

/* 링크: 색만으로 구별하지 않게 밑줄을 둔다. 버튼 모양 링크(.btn)는 ui.css가 그린다.
   예외(ADR-0041): 머리글 nav와 문서 목록 nav 안의 링크는 밑줄이 없다(현재 위치는 굵기 + 선) */
a:not(.btn) {
  color: var(--accent-ink);
  text-decoration: underline;
  text-underline-offset: var(--space-2);
}
a,
button,
summary,
.btn {
  cursor: pointer;
}
/* 대상 크기: 요약은 --hit-min 이상(WCAG 2.5.8). 문단 안 링크만 예외다 */
summary {
  min-height: var(--hit-min);
}

/* 전환 없음: ui.css의 transition을 웹에서 끈다(정지가 기본) */
body.web .btn,
body.web .disclosure > summary .icon {
  transition: none;
}

/* ---------- 글자 유틸 ---------- */

.num {
  font-variant-numeric: tabular-nums;
}
.selectable {
  -webkit-user-select: text;
  user-select: text;
  cursor: text;
}
/* 요약 표 안의 옮겨 적을 값(삭제 요청 확인 값): 본문 크기·굵게. 캡션 크기 고정폭은 메일에 옮겨 적기에 작았다(사이트 개편 3회차) */
.summary dd > code.selectable {
  font-size: var(--text-body);
  font-weight: var(--weight-strong);
}
.muted,
.meta {
  color: var(--fg-muted);
}
.meta {
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
/* 리드·요지: 20/32(휴대폰 17/28), 색은 --fg */
.lead {
  font-size: var(--text-lead);
  line-height: var(--leading-lead);
}
/* 고정폭 글자는 낱말 안에서 먼저 끊지 않는다(‘1.02.03~1.10.0’이 중간에서 갈리지 않게, 4회차). 한 줄보다 긴 값만 넘칠 때 아무 곳에서나(html의 overflow-wrap) */
.mono,
code {
  font-family: var(--font-mono);
  font-size: var(--text-caption);
  word-break: normal;
}
/* 코드 블록 안의 짧은 낱말(렌더러가 감싼다): ‘--range’가 ‘--’ 뒤에서 갈리지 않는다 */
.tok {
  white-space: nowrap;
}
/* 화면에는 없고 스크린 리더만 읽는 글. 2px 토큰 상자를 잘라 숨긴다(DL2) */
.sr-only {
  position: absolute;
  width: var(--space-2);
  height: var(--space-2);
  margin: calc(0px - var(--space-2));
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

/* ---------- 문서 골격: skip · 틀 · 머리글 · 바닥글 ---------- */

/* 평소에는 화면 왼쪽 밖, 포커스를 받으면 열 가장자리에 나타난다 */
.skip {
  position: absolute;
  top: 0;
  left: calc(0px - 100vw);
  display: inline-flex;
  align-items: center;
  min-height: var(--hit-min);
  padding: 0 var(--space-12);
  background: var(--surface);
  color: var(--fg);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-control);
}
/* 포커스를 받으면 머리글 띠 전체(높이·폭)를 덮는 면이 된다: 아래의 마크·이름이 비어져 나와 겹쳐 보이지 않는다(4회차).
   글자는 틀 왼쪽 안쪽 여백(사이트 이름 왼쪽 끝)에 맞춘다(사이트 개편 3회차) */
.skip:focus {
  left: 0;
  right: 0;
  bottom: 0;
  padding-inline-start: max(var(--edge), calc((100% - var(--doc-shell-max)) / 2 + var(--edge)));
  background: var(--bg);
  border: 0;
  border-bottom: 1px solid var(--border-strong);
  border-radius: var(--radius-badge);
}

/* 틀: 사이트 틀 폭(1160) 하나. 머리글·바닥글·띠·문서·상태·UI 셸이 모두 같은 틀이라 세로 기준선이 어긋나지 않는다.
   글 열(680)·UI 열(800)은 틀 안에서 각 셸이 줄인다 */
.frame {
  max-width: var(--doc-shell-max);
  margin-inline: auto;
  padding-inline: var(--edge);
}
/* 768~1199: 틀 안쪽 여백 32(1024 노트북 폭에서 글이 창 가장자리에 붙지 않게, 사이트 개편 3회차). 휴대폰 20, 1200 이상은 틀 바깥 여백이 생긴다 */
@media (min-width: 768px) and (max-width: 1199px) {
  .frame {
    padding-inline: var(--space-32);
  }
  .skip:focus {
    left: var(--space-32);
  }
}

/* 건너뛰기 링크(머리글의 첫 자식)가 포커스 때 덮는 면의 기준 상자 */
.site-header {
  position: relative;
  background: var(--bg);
  border-bottom: 1px solid var(--separator);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.site-header > .frame {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gap-sibling) var(--space-16);
  min-height: var(--site-header-h);
}
a.site-name {
  display: inline-flex;
  align-items: center;
  gap: var(--space-8);
  min-height: var(--hit-min);
  color: var(--fg);
  font-size: var(--text-body);
  font-weight: var(--weight-strong);
  text-decoration: none;
}
/* 머리글 마크: 앱 아이콘과 같은 그림(ADR-0041 사이트 개편 K1), 이름 앞 24 */
.site-mark {
  flex: none;
  width: var(--space-24);
  height: var(--space-24);
}
.site-header .badge {
  font-weight: var(--weight-strong);
}
.site-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-4);
  margin-inline-start: auto;
}
.site-nav a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--hit-min);
  min-width: var(--hit-min);
  padding: var(--space-8) var(--space-12);
}
.site-nav a {
  color: var(--fg);
  text-decoration: none;
}
.site-nav a:hover {
  text-decoration: underline;
}
/* 현재 페이지·현재 구역(문서 장·관리 화면): 굵기 + 아래 2px 선(색만이 아니다) */
.site-nav a[aria-current="page"],
.site-nav a[aria-current="true"] {
  font-weight: var(--weight-strong);
  border-bottom: 2px solid var(--fg);
}
/* 로그인한 채널 이름: nav 바로 앞(마크업 순서), 메뉴와 세로 구분선으로 나뉜 고정 최대 폭 영역. 메뉴는 늘 틀 오른쪽 끝에 붙어
   로그인 여부·이름 길이와 무관하게 항목 위치가 같다. 긴 이름은 줄이고 전체 이름은 title로 준다 */
.site-user {
  max-width: calc(var(--space-96) * 2);
  margin-inline-start: auto;
  padding-inline-end: var(--space-16);
  border-inline-end: 1px solid var(--separator);
  overflow: hidden;
  color: var(--fg-muted);
  white-space: nowrap;
  text-overflow: ellipsis;
}
.site-user + .site-nav {
  margin-inline-start: 0;
}

.site-footer {
  background: var(--bg);
  border-top: 1px solid var(--separator);
  color: var(--fg-muted);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.site-footer > .frame {
  padding-top: var(--space-48);
  padding-bottom: var(--space-40);
}
/* 네 칸(spec-design §7.2): 칸 최소 200, 칸 수만큼 틀을 채운다(auto-fit: 빈 칸 트랙을 남기지 않는다). 휴대폰(안쪽 280~350)은 한 칸이다 */
.footer-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--card-min) - var(--space-40))), 1fr));
  gap: var(--space-24);
}
.footer-grid > * > * + * {
  margin-top: var(--space-4);
}
.footer-name {
  color: var(--fg);
  font-weight: var(--weight-strong);
}
/* 바닥글 h2는 묶음 이름이다: 시각 크기는 14(제목 크기 규칙의 예외, ADR-0041) */
.footer-heading {
  color: var(--fg);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.site-footer ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.site-footer a:not(.btn) {
  display: inline-flex;
  align-items: center;
  min-height: var(--hit-min);
  color: var(--fg-muted);
}
.site-footer a:not(.btn):hover {
  color: var(--fg);
}
.site-footer a.footer-strong {
  font-weight: var(--weight-strong);
}
.footer-notice {
  margin-top: var(--space-32);
  padding-top: var(--space-16);
  border-top: 1px solid var(--separator);
}

/* ---------- 셸: 띠 · UI · 상태 ---------- */

/* main 공통: 읽기 척도는 body가 13으로 계산해 상속하므로 main에서 글자 크기와 행간을 다시 선언한다 */
main[data-scale="reading"],
nav[data-scale="reading"] {
  font-size: var(--text-body);
  line-height: var(--leading-body);
}

/* 띠 셸: main은 전폭, 띠(.band)마다 틀을 둔다. --bg / --surface 두 단계 + 윗선 */
.band {
  padding-block: var(--section-gap);
  border-top: 1px solid var(--separator);
}
.band:first-child {
  border-top: 0;
}
.band-surface {
  background: var(--surface);
}
.band > .frame > * + * {
  margin-top: var(--space-24);
}
.band h2 {
  font-size: var(--text-section);
  line-height: var(--leading-section);
}
.band > .frame > h2 + * {
  margin-top: var(--space-48);
}
/* 띠 안 글 열은 680 */
.prose {
  max-width: var(--reading-max);
}
.prose > * + * {
  margin-top: var(--space-16);
}

/* UI 셸(내 기기·관리·차단 확인): 960 틀 안 800 열, 읽기 척도(설명 16 · 표 14 · 도움말·캡션 13). h1 32/40, h2 20/28, h3 17/24 */
.page-ui {
  padding-top: var(--space-32);
  padding-bottom: var(--space-48);
}
/* 800 열은 틀 가운데에 선다(1280에서 오른쪽 320이 비지 않게, 상태 판과 같은 가운데 규칙. 사이트 개편 3회차) */
.frame.page-ui {
  max-width: calc(var(--content-max) + 2 * var(--space-32));
}
.page-ui > * {
  max-width: var(--content-max);
}
.page-ui > * + * {
  margin-top: var(--space-12);
}
.page-ui h2 {
  font-size: var(--text-sub);
  line-height: var(--leading-sub);
}
.page-ui h3 {
  font-size: var(--text-title);
  line-height: var(--leading-title);
}
.page-ui > h2,
.page-ui > section {
  margin-top: var(--space-32);
}
/* 절(h2) 사이는 구분선 + 48로 절 안 소제목(h3, 24)과 위계를 가른다. 머리 요약(.account-bar) 아래 선과 같은 선이 모든 절 앞에 있다(4회차) */
.page-ui > section + section {
  margin-top: var(--space-48);
  padding-top: var(--space-32);
  border-top: 1px solid var(--separator);
}
.page-ui section > * + * {
  margin-top: var(--space-12);
}
/* UI 셸의 표지 있는 목록(차단하면 생기는 일 등): 앱 척도라 항목 사이를 조금 띄운다 */
.page-ui ul:not([class]) > li + li {
  margin-top: var(--space-4);
}
.page-ui section > h3 {
  margin-top: var(--space-24);
}
/* 관리 화면 목차: 상자를 내용 폭으로(링크 몇 개에 800 폭 빈 면이 생기지 않게) */
.page-ui > .toc {
  width: fit-content;
  min-width: var(--docs-toc-w);
}
/* 수치 한 줄(값 강조) 다음 보조 문단 */
.page-ui .stat {
  font-weight: var(--weight-strong);
}
.page-ui .stat + .meta {
  margin-top: var(--space-4);
}
/* 계정 영역(/me 머리): 로그인한 채널·끝나는 시각과 [로그아웃]을 한 묶음으로. 넓으면 오른쪽에 버튼, 좁으면 아래 */
.account-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-12) var(--space-24);
  padding-bottom: var(--space-24);
  border-bottom: 1px solid var(--separator);
}
.account-bar > div > * + * {
  margin-top: var(--space-4);
}
/* 표 caption의 보이는 보조 문장(시간대 안내). 표 이름이 절 제목과 같으면 이름은 숨기고 이 문장만 보인다 */
.caption-note {
  color: var(--fg-muted);
  font-weight: var(--weight-regular);
}
/* 짧은 값 하나를 저장하는 폼(하루 자동 허가 수): 이름·도움말은 위 줄 전체, 입력과 [저장]이 바로 옆에 한 줄이다.
   필드 묶음(.form-field)은 격자에 녹여(contents) 이름·도움말 폭이 버튼 자리를 밀지 않게 한다(사이트 개편 3회차) */
.form-inline {
  display: grid;
  grid-template-columns: auto 1fr;
  column-gap: var(--space-12);
  align-items: end;
}
.form-inline > * + * {
  margin-top: 0;
}
.form-inline > .form-field {
  display: contents;
}
.form-inline > .form-field > label {
  grid-row: 1;
  grid-column: 1 / -1;
}
.form-inline > .form-field > .form-help {
  grid-row: 2;
  grid-column: 1 / -1;
}
.form-inline > .form-field > input {
  grid-row: 3;
  grid-column: 1;
}
.form-inline > .form-field > .notice {
  grid-row: 4;
  grid-column: 1 / -1;
}
.form-inline > .actions {
  grid-row: 3;
  grid-column: 2;
}
/* 숫자 입력(하루 상한 0~100): 값 길이에 맞는 좁은 폭 */
.field.field-num {
  width: auto;
  max-width: calc(var(--space-96) + var(--space-24));
}
/* 관리 표의 메모 칸: 짧은 메모가 낱말 중간에서 두 줄로 갈리지 않게 최소 폭 */
.cell-note {
  display: inline-block;
  min-width: calc(var(--space-96) + var(--space-16));
}
/* 관리 표의 32자 ID: 한 줄(중간에서 끊겨 대조할 때 오독하지 않게). 휴대폰 카드에서는 화면 폭에 맞춰 줄을 바꾼다(아래 599 절) */
td .id-line,
th .id-line {
  white-space: nowrap;
  overflow-wrap: normal;
}
/* 이름을 모르는 관리자 ID: 한 줄로 줄이고 전체 값은 title로 */
.id-clip {
  display: inline-block;
  max-width: calc(var(--space-96) + var(--space-48));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}

/* 상태 셸: 틀 가운데 680 판 하나(ADR-0046). 판이 틀 왼쪽에 붙어 오른쪽이 비지 않게 가운데에 둔다(사이트 개편 2회차) */
.page-status {
  padding-top: var(--space-48);
  padding-bottom: var(--space-64);
}
.page-status > * {
  max-width: var(--reading-max);
  margin-inline: auto;
}
.page-status > * + * {
  margin-top: var(--space-16);
}
.status-card {
  padding: var(--space-32) var(--space-40);
  background: var(--surface);
  border: 1px solid var(--separator);
  border-radius: var(--radius-group);
}
.status-card > * + * {
  margin-top: var(--space-16);
}
.status-card > .actions {
  margin-top: var(--space-24);
}
/* 판 안의 절 제목: 단락 간격의 두 배 위 여백, 제목(h1)보다 한 단계 작은 20/28로 위계를 벌린다 */
.status-card > h2 {
  margin-top: var(--space-32);
  font-size: var(--text-sub);
  line-height: var(--leading-sub);
}
/* 판 아래쪽 보조 영역(되돌리기 동작 등): 다음 할 일 링크 뒤 */
.status-aside {
  padding-top: var(--space-16);
  border-top: 1px solid var(--separator);
}
.status-aside > * + * {
  margin-top: var(--space-12);
}
.status-contact {
  padding-top: var(--space-16);
  border-top: 1px solid var(--separator);
  color: var(--fg-muted);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}

/* 상태 제목: 아이콘(28, 획 2) + 명사형 제목. 아이콘은 제목 글자 높이에 맞춘다(사이트 개편 3회차: 20은 제목 옆에서 작아 보였다).
   성공 판도 무채색이다(초록 성공 토큰을 두지 않는다, foundations §2.1) */
.status {
  display: flex;
  align-items: flex-start;
  gap: var(--space-12);
}
.status > .icon {
  flex: none;
  width: calc(var(--space-24) + var(--space-4));
  height: calc(var(--space-24) + var(--space-4));
  margin-top: calc((var(--leading-section) - var(--space-24) - var(--space-4)) / 2);
  /* 획 2px(아이콘 기본 1.5보다 굵게: 28px 제목 아이콘이 가늘어 보이지 않게). 선 굵기 토큰이 없어 같은 값의 간격 토큰을 쓴다 */
  stroke-width: var(--space-2);
}
.status-muted > .icon {
  color: var(--fg-muted);
}
.status-warning > .icon {
  color: var(--warning-ink);
}
.status-danger > .icon {
  color: var(--danger-ink);
}

/* ---------- 랜딩 부품: 히어로 · 기능 · 단계 · 그림 · OS 카드 ---------- */

.hero > .frame > * + * {
  margin-top: var(--space-24);
}
.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-12) var(--space-24);
}
/* 사실 줄: 항목 앞 세로 구분선(항목 사이 16 가운데). 목록 상자를 왼쪽으로 16 내밀고 같은 만큼 안쪽 여백을 줘 글자 기준선은 그대로 두고,
   내민 띠를 잘라(clip-path) 줄 머리 항목의 선만 숨긴다: 줄이 몇 번 바뀌어도 선이 줄 끝에 매달리거나 줄 머리에 서지 않는다 */
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4) var(--space-16);
  margin-inline-start: calc(-1 * var(--space-16));
  clip-path: inset(0 0 0 var(--space-16));
  padding-block: 0;
  padding-inline: var(--space-16) 0;
  list-style: none;
  color: var(--fg-muted);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
/* 걸친 그림(ADR-0040): 히어로 띠가 아래 여백을 남기고 다음 띠의 첫 그림이 음수 여백으로 올라온다 */
.hero-straddle {
  padding-bottom: var(--space-96);
}
.after-straddle {
  display: flow-root;
}
.after-straddle > .frame > .shot-hero:first-child {
  margin-top: calc(-1 * var(--section-gap) - var(--space-48));
}
/* 휴대폰 안내(휴대폰 UA로 연 랜딩): 회색 알림 상자(운영 공지)와 다른 흰 카드 + 테두리, 제목 아래에 둔다(4회차) */
.mobile-card {
  padding: var(--space-16);
  background: var(--bg);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-group);
}
.mobile-card > * + * {
  margin-top: var(--space-12);
}
.mobile-card > .mobile-title {
  display: flex;
  gap: var(--space-8);
  align-items: flex-start;
  font-weight: var(--weight-strong);
}
/* 아이콘은 첫 줄 가운데에 선다(여러 줄이어도 문장 머리 옆) */
.mobile-card > .mobile-title > .icon {
  margin-top: var(--space-4);
}
/* 운영 공지 띠: 히어로 위 전체 폭(상시 고지·경고 상자와 성격을 가른다) */
.notice-band {
  padding-block: var(--space-12);
  background: var(--bg);
  border-bottom: 1px solid var(--separator);
}

/* 그림 틀: 1px --frame-edge, 히어로 하나만 그림자 */
.shot-wide img {
  border: 1px solid var(--frame-edge);
  border-radius: var(--radius-group);
}
.shot {
  max-width: var(--reading-max);
}
/* 히어로 그림은 틀 전체 폭이다(1160 틀 안쪽 1120, 파일 1920 폭이라 1.7배 밀도). img 폭 특성(960)에서 멈추지 않고 틀을 채워
   공지 띠·머리글 메뉴 끝과 같은 오른쪽 기준선에 닿는다(4회차 hero-figure-width-mismatch). 기능 절 그림(680)도 본문과 같은 왼쪽 기준선이다 */
.shot-hero {
  max-width: none;
}
.shot-hero .shot-wide img {
  width: 100%;
  border-radius: var(--radius-overlay);
  box-shadow: var(--shadow-dialog);
}
/* 넓은 판·휴대폰 판(shot.ts): 폭마다 하나만 보인다(숨긴 쪽은 접근성 트리에서도 빠져 대체 글이 하나만 읽힌다) */
.shot-narrow,
.shot-full {
  display: none;
}
.shot figcaption {
  margin-top: var(--space-12);
  color: var(--fg-muted);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}

/* 다열 격자: auto-fill + minmax(min(100%, 토큰), 1fr)만(ADR-0037) */
.grid-feature {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--feature-min)), 1fr));
  gap: var(--space-48) var(--space-40);
}
/* 카드 격자는 칸 수만큼 틀을 채운다(auto-fit: 세 칸이면 셋으로 나눈다. 빈 트랙을 남기지 않는다) */
.grid-card {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--card-min)), 1fr));
  gap: var(--space-16);
}
ul.grid-feature,
ul.grid-card,
ol.grid-card {
  padding: 0;
  list-style: none;
}
/* 기능 블록: 윗선 + 위 16이 경계다(카드 테두리 없음) */
.feature {
  padding-top: var(--space-16);
  border-top: 1px solid var(--separator);
}
.feature > * + * {
  margin-top: var(--space-8);
}
/* 시작 단계: 숫자는 마크업(span aria-hidden), 목록 번호는 ol이 읽는다 */
.start-steps > li {
  display: flex;
  flex-direction: column;
  padding-top: var(--space-16);
  border-top: 1px solid var(--separator);
}
/* 단계 카드의 링크 묶음은 칸 바닥에 붙는다(본문 줄 수가 달라도 세 칸의 링크가 같은 높이, 도움 카드와 같은 규칙) */
.start-steps > li > .card-links {
  margin-top: auto;
  padding-top: var(--space-8);
}
.card-links {
  padding: 0;
  list-style: none;
}
.start-steps > li > * + * {
  margin-top: var(--space-8);
}
.step-no {
  display: block;
  color: var(--fg-muted);
  font-size: var(--text-section);
  line-height: var(--leading-section);
}

/* OS 카드(/download) */
.os-card {
  padding: var(--space-24);
  background: var(--surface);
  border: 1px solid var(--separator);
  border-radius: var(--radius-group);
}
.os-card > * + * {
  margin-top: var(--space-8);
}
.os-card h3 {
  font-size: var(--text-title);
  line-height: var(--leading-title);
}
.os-card-current {
  border: 2px solid var(--border-strong);
}

/* 랜딩 히어로 리듬(spec-design §6.2): 머리글 아래 64, h1 → 요지 16, 고지 → 버튼 32, 버튼 → 버전 줄 12, 메타 줄끼리 8.
   글 열은 680이다(그림만 960) */
.band.hero {
  padding-top: var(--space-64);
}
.hero > .frame > * {
  max-width: var(--reading-max);
}
.hero > .frame > h1 + .lead {
  margin-top: var(--space-16);
}
.hero > .frame > .hero-actions {
  margin-top: var(--space-32);
}
.hero > .frame > .hero-actions + .meta {
  margin-top: var(--space-12);
}
.hero > .frame > .meta + .meta,
.hero > .frame > .meta + .facts,
.hero > .frame > .facts + .meta {
  margin-top: var(--space-8);
}
/* 주 버튼 옆 다른 운영체제 링크: 문단 밖이라 대상 크기를 맞춘다(WCAG 2.5.8) */
.hero-actions > a:not(.btn) {
  display: inline-flex;
  align-items: center;
  min-height: var(--hit-min);
}
.facts > li {
  position: relative;
}
.facts > li::before {
  content: "";
  position: absolute;
  inset-block: 0;
  inset-inline-start: calc(-1 * var(--space-8));
  border-inline-start: 1px solid var(--separator);
}
/* 히어로 메타 줄: 문서 링크 글자는 한 덩어리(‘문서’ 두 글자만 다음 줄로 넘지 않게) */
.hero .meta a {
  white-space: nowrap;
}
/* 걸친 그림 다음 절 제목, 기능 격자 다음 그림 */
.after-straddle > .frame > .shot-hero + h2 {
  margin-top: var(--space-64);
}
.grid-feature + .shot {
  margin-top: var(--space-48);
}
/* 운영체제별 설치 방법: 소제목과 접힘 셋 */
.band > .frame > .os-install-title {
  margin-top: var(--space-48);
}
.band > .frame > .os-install-title + .os-install {
  margin-top: var(--space-16);
}
.os-install > * + * {
  margin-top: var(--space-8);
}
/* 펼침 안: 상자·목록·명령·링크 사이를 본문 문단 간격으로 */
.os-install .disclosure-panel > * + * {
  margin-top: var(--space-12);
}
/* 도움 카드·FAQ 발췌: 윗선 칸(.feature), 제목 17. 도움 카드의 링크 줄은 칸 바닥에 붙어 열끼리 같은 높이에 선다 */
.help-cards > li {
  display: flex;
  flex-direction: column;
}
.help-cards > li > .card-link {
  margin-top: auto;
  padding-top: var(--space-8);
}
.faq-excerpt h3,
.help-cards h3 {
  font-size: var(--text-title);
  line-height: var(--leading-title);
}
/* 설치 파일 페이지: 운영체제 절 사이 */
.os-files + .os-files {
  margin-top: var(--space-64);
}
.os-files > * + * {
  margin-top: var(--space-12);
}
.os-files {
  margin-top: var(--space-24);
}
.os-files > h3 {
  font-size: var(--text-sub);
  line-height: var(--leading-sub);
}
.os-card .badge {
  margin-inline-start: var(--space-8);
  vertical-align: middle;
}

/* 작은 버튼과 표 칸의 버튼: 글자는 표·읽기 척도의 작은 글자(14)와 같다(본문 16을 물려받아 행 글자보다 커 보이지 않게, 사이트 개편 3회차) */
.btn-sm,
td .btn {
  font-size: var(--text-small);
  line-height: var(--leading-small);
}

/* 큰 버튼: 랜딩 히어로 하나(48) */
.btn.btn-xl {
  min-height: var(--control-h-xl);
  padding-inline: var(--space-24);
  font-size: var(--text-title);
  font-weight: var(--weight-strong);
}

/* ---------- 문서 셸(ADR-0037) ---------- */

/* 960 미만: 틀 안 한 열(목록 숨김, 위치 줄 첫 칸 ‘문서’가 문서 목록으로 간다). 1200 미만은 목차가 요지 아래 상자 */
.doc-layout {
  padding-top: var(--space-32);
  padding-bottom: var(--space-64);
}
.docs-nav {
  display: none;
}
.doc-main > * {
  max-width: var(--reading-max);
}
.doc-main > * + * {
  margin-top: var(--space-16);
}
.doc-main > h2 {
  margin-top: var(--space-48);
}
.doc-main > h3 {
  margin-top: var(--space-32);
}
.doc-main > section {
  margin-top: var(--space-48);
}
.doc-main section > * + * {
  margin-top: var(--space-16);
}
.doc-main section > h3 {
  margin-top: var(--space-32);
}

/* 위치 줄: ol 가로, 구분 글자는 마크업(aria-hidden) */
.crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4) var(--space-16);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.crumbs ol {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4) var(--space-8);
  padding: 0;
  list-style: none;
}
.crumb-sep {
  color: var(--fg-muted);
  margin-inline-start: var(--space-8);
}

/* 이 페이지에서: 1200 미만은 요지 아래 상자 */
.toc {
  padding: var(--space-16);
  background: var(--surface);
  border: 1px solid var(--separator);
  border-radius: var(--radius-group);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.toc-title {
  color: var(--fg);
  font-weight: var(--weight-strong);
}
.toc ul {
  margin-top: var(--space-8);
  padding: 0;
  list-style: none;
}
/* 목차 항목: 사이 8. 모든 목차(문서·도움말·정책·관리)가 같은 규칙이다 */
.toc li + li {
  margin-top: var(--space-8);
}
/* 목차 링크는 낱말 단위로만 줄을 바꾼다(‘…처리방침’의 한 음절만 다음 줄로 떨어지지 않게, 사이트 개편 3회차) */
.toc a {
  word-break: keep-all;
}
/* 차례로 돌아가기(긴 문서의 절 끝): 오른쪽 목차 열이 붙어 있는 1200 이상에서는 숨긴다 */
.toc-back {
  font-size: var(--text-small);
  line-height: var(--leading-small);
}

/* 도움말(/help, spec-design S7): 차례는 묶음 이름 + 절 링크를 카드 격자로 놓는다(상자 680 안에서 두 열, 휴대폰 한 열).
   절 첫 문단(증상)은 굵게, 앵커로 도착한 h2는 화면 맨 위에서 조금 띄운다 */
.help-toc-groups {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--card-min)), 1fr));
  gap: var(--space-16) var(--space-24);
  margin-top: var(--space-12);
}
.toc-group {
  color: var(--fg);
  font-weight: var(--weight-strong);
}
.help-toc .toc-group + ul {
  margin-top: var(--space-4);
}
.help-topic > h2 {
  scroll-margin-top: var(--space-24);
}
.help-topic > h2 + p {
  font-weight: var(--weight-strong);
}
/* 문서 셸(문서·도움말·정책) 본문 속 인라인 코드(파일 이름·명령·시각)는 캡션 크기가 아니라 작은 글자 크기로 읽힌다.
   표 칸의 코드(파일·SHA-256 값)는 그대로 캡션 크기다 */
.doc-main :is(p, li, dd) > code {
  font-size: var(--text-small);
}

/* 이전·다음: 칸 전체가 링크, 두 칸 격자(다음은 오른쪽 칸·오른쪽 정렬, 좁으면 한 칸씩). 밑줄은 제목 글자에만(사이트 개편 3회차) */
.pager {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--card-min)), 1fr));
  gap: var(--space-16);
  margin-top: var(--space-48);
}
.pager a[rel="next"] {
  grid-column: -2;
  text-align: end;
}
.pager a:not(.btn) {
  display: block;
  text-decoration: none;
  padding: var(--space-16);
  border: 1px solid var(--separator);
  border-radius: var(--radius-group);
  color: var(--fg);
  font-weight: var(--weight-strong);
}
.pager-title {
  text-decoration: underline;
  text-underline-offset: var(--space-2);
}
.pager-label {
  display: block;
  color: var(--fg-muted);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
  font-weight: var(--weight-regular);
}

/* 콜아웃(정보·주의): ui.css Notice 위에 읽기 척도 간격만 */
main[data-scale="reading"] .notice {
  padding: var(--space-12) var(--space-16);
  border-radius: var(--radius-group);
  line-height: var(--leading-body);
}
.callout-warning {
  background: var(--warning-soft);
}

/* FAQ: 질문 사이 윗선 */
.faq-item {
  padding-top: var(--space-24);
  border-top: 1px solid var(--separator);
}
.faq-item > * + * {
  margin-top: var(--space-8);
}

/* ---------- 알림 · 폼 ---------- */

.notice-text > * + * {
  margin-top: var(--space-4);
}
.notice-text ul {
  margin: 0;
}

form {
  margin: 0;
}
.actions {
  align-items: center;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: var(--gap-label);
}
form > * + * {
  margin-top: var(--space-12);
}
.form-field > label {
  display: block;
  color: var(--fg);
}
.form-help {
  color: var(--fg-muted);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
}
.field {
  cursor: text;
  user-select: text;
}
.field[readonly] {
  cursor: default;
}
.field-mono {
  font-family: var(--font-mono);
}

/* 랜딩 CTA 블록(로그인 전 고지 + 폼, 큰 버튼 + meta 줄): 안쪽 간격 */
.cta > * + * {
  margin-top: var(--space-12);
}

/* ---------- 표 · 요약 · 코드 ---------- */

.scroll {
  overflow-x: auto;
  /* 안쪽 컨트롤의 포커스 링(2 + 간격 2)이 스크롤 상자 가장자리에서 잘리지 않게 사방 4를 비우고, 같은 크기의 음수 바깥 여백으로 자리는 그대로 둔다(사이트 개편 3회차).
     위쪽은 음수로 두지 않는다: 흐름 간격(margin-top)을 덮어 표 제목이 위 문단에 붙었다(4회차) */
  padding: var(--space-4);
  margin-inline: calc(-1 * var(--space-4));
  margin-bottom: calc(-1 * var(--space-4));
  /* 안쪽의 .sr-only(absolute)가 스크롤 영역 밖으로 새어 문서를 가로로 넓히지 않게 한다 */
  position: relative;
}
table {
  width: 100%;
  border-collapse: collapse;
}
caption {
  padding-bottom: var(--space-6);
  color: var(--fg-muted);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
  text-align: start;
}
/* 문단·목록 바로 뒤 표는 문단 사이보다 한 단계 더 띄운다(표 제목이 위 문단에 붙어 보이지 않게, 4회차) */
main[data-scale="reading"] :is(p, ul, ol) + :is(.scroll, table) {
  margin-top: var(--space-20);
}
/* 읽기 척도 안의 표는 14/22, 제목(caption)은 14 600 --fg */
main[data-scale="reading"] table {
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
main[data-scale="reading"] caption {
  color: var(--fg);
  font-size: var(--text-small);
  line-height: var(--leading-small);
  font-weight: var(--weight-strong);
}
th,
td {
  padding: var(--space-6) var(--space-8);
  border-bottom: 1px solid var(--separator);
  text-align: start;
  vertical-align: top;
  /* 한글을 글자 단위로 끊지 않는다. 좁으면 .scroll이 가로로 스크롤한다 */
  overflow-wrap: normal;
}
/* 표의 양 끝 칸은 본문 가장자리에 맞춘다(안쪽 여백이 열 밖으로 새지 않게) */
th:first-child,
td:first-child {
  padding-inline-start: 0;
}
th:last-child,
td:last-child {
  padding-inline-end: 0;
}
th {
  white-space: nowrap;
  color: var(--fg-muted);
  font-weight: var(--weight-strong);
}
th[scope="row"] {
  color: var(--fg);
  font-weight: var(--weight-regular);
}
td.num,
th.num {
  text-align: end;
}
td.num {
  white-space: nowrap;
}
/* 표 칸의 시각: 날짜·시각 두 덩어리, 덩어리 안에서는 끊지 않는다(web.md §15-35) */
.when {
  white-space: nowrap;
}
/* 표 안의 ID(mono)는 보통 한 줄이다. 칸이 모자라면 이 칸이 줄어들어 ID가 줄바꿈된다(web.md §15-35) */
td .mono,
th .mono {
  word-break: normal;
  overflow-wrap: anywhere;
}
/* 동작 칸(버튼·링크 버튼·행동 열 머리)은 내용 폭으로 고정하고 끝에 붙인다 */
th.cell-action,
td.cell-action {
  width: 1%;
  white-space: nowrap;
  text-align: end;
}
/* 설치 파일 표 셋(kind files): 같은 열 폭(형식 · 파일 · 받기)이라 표끼리 열 경계가 맞는다. 받기 버튼은 같은 폭 */
table.files {
  table-layout: fixed;
}
table.files > thead > tr > th:first-child {
  width: 34%;
}
table.files > thead > tr > th.cell-action {
  width: calc(var(--space-96) + var(--space-48) + var(--space-8));
}
table.files .btn {
  width: 100%;
  justify-content: center;
}
/* 파일 이름은 렌더러가 ‘_’·‘-’·‘.’ 뒤에 넣은 wbr 요소 자리에서 줄을 바꾸고, 그래도 넘칠 때만 아무 곳에서나(SHA-256 값). 글자 중간을 먼저 끊지 않는다(사이트 개편 3회차) */
table code {
  overflow-wrap: anywhere;
}
/* 시각 칸(날짜 + 시각)은 한 줄이다: 좁으면 메모 같은 글 칸이 줄어든다(사이트 개편 3회차) */
td:has(> .when),
th:has(> .when) {
  white-space: nowrap;
}
/* 거부 기록 표는 동작 버튼이 셋이라 시각 칸까지 한 줄이면 UI 열(800)을 넘어 [지우기]가 가로 스크롤 뒤로 숨었다: 이 표의 시각은 날짜와 시각 사이에서 줄을 바꿀 수 있다 */
table:has(> caption#tbl-denied) td:has(> .when) {
  white-space: normal;
}
/* 키 표(첫 열이 키 하나): 키 열은 내용 폭 */
table:has(th[scope="row"] > kbd:only-child) th[scope="row"] {
  width: 1%;
  white-space: nowrap;
}
/* 키 칩(kbd.kbd): 앱 키 칩과 같은 모양 + 1px 테두리, 고정폭 글자(I·l·| 구별) */
kbd.kbd {
  border: 1px solid var(--border-strong);
  color: var(--fg);
  font-family: var(--font-mono);
}
/* 표 칸의 버튼 줄: 한 줄에 나란히 */
td .actions {
  flex-wrap: nowrap;
  gap: var(--space-8);
}
/* 칸·버튼 줄 안 폼의 "폼 안 요소 사이 간격"을 쓰지 않는다(숨은 csrf 입력 뒤 버튼이 내려앉지 않게) */
td form > * + *,
.actions > form > * + * {
  margin-top: 0;
}

dl.summary {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--space-6) var(--space-16);
}
.summary dt {
  color: var(--fg-muted);
}
.summary dd {
  min-width: 0;
}

/* 대상 크기(WCAG 2.5.8): 목록·정의 칸·표·버튼 줄에서 혼자 놓인 링크(문서 지도·위치 줄·정책 요약의 연락처 포함)는 --hit-min 이상이다. 문단 안 링크만 예외다 */
main li > a:only-child,
main dd > a:only-child,
.doc-links > li > a,
.crumbs a,
main td a,
main th a,
.actions > a:not(.btn) {
  display: inline-flex;
  align-items: center;
  min-height: var(--hit-min);
}

/* 코드 블록: 폭이 모자라면 줄을 바꾼다(복사하는 글자는 같다. 가로 스크롤 영역·탭 정지를 만들지 않는다) */
pre {
  padding: var(--space-12) var(--space-16);
  background: var(--surface-2);
  border: 1px solid var(--separator);
  border-radius: var(--radius-control);
  font-family: var(--font-mono);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
main[data-scale="reading"] pre {
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
pre code {
  font-size: inherit;
  word-break: normal;
}
pre.license {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* ---------- 정책 문서(/privacy·/terms, spec-ia S8·S9)와 라이선스(/licenses, S10) ---------- */

/* 머리 요약 상자: 본문의 일부라 main 안 section이다. 이름–값은 넓은 화면에서 두 칸, 휴대폰에서 쌓는다 */
.legal-summary {
  padding: var(--space-20);
  background: var(--surface);
  border: 1px solid var(--separator);
  border-radius: var(--radius-group);
}
.legal-summary > h2 {
  margin-top: 0;
}
.legal-summary dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--space-8) var(--space-16);
}
.legal-summary dt {
  font-weight: var(--weight-strong);
}
.legal-summary dd {
  min-width: 0;
}
/* 문서 셸 표의 행 머리는 문장일 수 있어 칸 안에서 줄을 바꾼다(처리방침의 ‘처리 목적’ 칸이 한 줄로 펴져 데스크톱에서도 표가 본문 열을 넘었다) */
.doc-main th[scope="row"] {
  white-space: normal;
}
/* 정책 목차: 조가 많아 두 단으로 나눈다(휴대폰은 한 단) */
.toc-legal ul {
  column-count: 2;
  column-gap: var(--space-24);
}
.toc-legal li {
  break-inside: avoid;
}
/* 두 단에서 단 머리가 어긋나지 않게 항목 사이 여백 대신 항목 위아래 4씩(합 8, 다른 목차의 항목 사이와 같다) */
.toc-legal li {
  padding-block: var(--space-4);
}
.toc-legal li + li {
  margin-top: 0;
}
.toc-legal ul {
  margin-top: var(--space-4);
}
@media (max-width: 599px) {
  .legal-summary dl {
    display: block;
  }
  .legal-summary dd + dt {
    margin-top: var(--space-8);
  }
  .toc-legal ul {
    column-count: 1;
  }
  /* 정책 표는 칸마다 문장이라, 한 줄로 두면 행 하나가 화면 몇 개 폭이 된다.
     정책 페이지(요약 상자가 있는 main)만 칸 안에서 줄을 바꾸고, 칸 최소 폭을 두어 좁으면 표 전체가 가로로 스크롤한다 */
  .doc-main:has(> .legal-summary) td,
  .doc-main:has(> .legal-summary) th[scope="row"] {
    white-space: normal;
  }
  .doc-main:has(> .legal-summary) td {
    min-width: var(--docs-toc-w);
  }
  .doc-main:has(> .legal-summary) th[scope="row"] {
    min-width: var(--label-w);
  }
}
@media (forced-colors: active) {
  .legal-summary {
    border: 1px solid CanvasText;
  }
}

/* 단계 목록(도움말·설치 안내의 번호 매긴 절차) */
.steps {
  padding-inline-start: var(--space-20);
}
.steps > li + li {
  margin-top: var(--space-6);
}
.steps > li > pre {
  margin-top: var(--space-8);
}

/* 원천 마크다운의 하위 목록(ADR-0039): 세 칸 들여 쓴 항목. 가나다 표지는 ol.hangul(번호는 CSS가 매긴다) */
li > ul,
li > ol {
  margin-top: var(--space-6);
  padding-inline-start: var(--space-20);
}
/* 약관의 항 번호 ①②③(조 바로 아래 번호 목록, legal-hang-ho-numbering). 호는 1. 2., 목은 가. 나.(ol.hangul) */
@counter-style hang {
  system: fixed;
  symbols: "①" "②" "③" "④" "⑤" "⑥" "⑦" "⑧" "⑨" "⑩";
  suffix: " ";
}
ol.hang {
  list-style-type: hang;
}
ol.hang > li + li {
  margin-top: var(--space-8);
}
ol.hangul {
  list-style-type: hangul;
}

/* 문서 지도(/docs 묶음 목록)·404 갈 곳 목록: 표지 없는 세로 목록 */
.doc-links,
.status-links {
  padding: 0;
  list-style: none;
}
.doc-links > li + li,
.status-links > li + li {
  margin-top: var(--space-12);
}
.doc-links .meta {
  margin-top: var(--space-4);
}

/* ---------- UI 셸 표 600~879: 관리·내 기기의 열 많은 표(허가한 채널 등)는 800 열보다 좁으면 넘친다(1280·1536 화면의 200% 확대 = 640·768).
   휴대폰과 같은 카드 쌓기를 UI 셸 표에만 880 미만까지 넓힌다(사이트 개편 3회차) ---------- */

@media (min-width: 600px) and (max-width: 879px) {
  .page-ui .scroll:has(> table.stack) {
    overflow: visible;
  }
  .page-ui table.stack,
  .page-ui table.stack > tbody,
  .page-ui table.stack > tbody > tr,
  .page-ui table.stack > tbody > tr > th,
  .page-ui table.stack > tbody > tr > td,
  .page-ui table.stack > caption {
    display: block;
  }
  .page-ui table.stack > thead {
    position: absolute;
    width: var(--space-2);
    height: var(--space-2);
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .page-ui table.stack > tbody > tr {
    padding-block: var(--space-12);
    border-bottom: 1px solid var(--separator);
  }
  .page-ui table.stack > tbody > tr > th,
  .page-ui table.stack > tbody > tr > td {
    width: auto;
    padding: var(--space-2) 0;
    border: 0;
    white-space: normal;
    text-align: start;
  }
  .page-ui table.stack > tbody > tr > th[scope="row"] {
    font-weight: var(--weight-strong);
  }
  .page-ui table.stack > tbody > tr > td[data-label]:not([data-label=""])::before {
    content: attr(data-label);
    content: attr(data-label) / "";
    display: block;
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  .page-ui table.stack > tbody > tr > td.cell-action {
    padding-top: var(--space-8);
  }
  .page-ui table.stack td .actions {
    flex-wrap: wrap;
  }
  .page-ui table.stack td.cell-action .btn,
  .page-ui table.stack td.cell-action form {
    width: 100%;
  }
}

/* ---------- 문서 셸 960 이상: 목록 보임(왼쪽 열). 1200 이상: 목차 오른쪽 열(선택자는 모두 .doc-shell로 시작) ---------- */

@media (min-width: 960px) {
  .doc-shell .doc-layout {
    display: grid;
    grid-template-columns: var(--docs-nav-w) minmax(0, 1fr);
    gap: var(--space-40);
  }
  .doc-shell .docs-nav {
    display: block;
  }
  /* 목록 없는 문서 셸(/docs 첫 화면)은 한 열, 장 카드 격자는 틀 폭을 다 쓴다 */
  .doc-shell .doc-layout.doc-solo {
    display: block;
  }
  .doc-shell .doc-solo .doc-main > .doc-cards {
    max-width: none;
  }
}

@media (min-width: 1200px) {
  .doc-shell .doc-main {
    display: grid;
    grid-template-columns: minmax(0, var(--reading-max)) var(--docs-toc-w);
    column-gap: var(--space-40);
    align-content: start;
  }
  .doc-shell .doc-main > * {
    grid-column: 1;
  }
  /* 정책 목차는 오른쪽 열에서 한 단 */
  .doc-shell .doc-main > .toc-legal ul {
    column-count: 1;
  }
  .doc-shell .toc-back {
    display: none;
  }
  .doc-shell .doc-main > .toc {
    grid-column: 2;
    grid-row: 1 / span 99;
    align-self: start;
    position: sticky;
    top: var(--space-24);
    margin-top: 0;
    /* 창보다 긴 목차(FAQ·정책)는 목차 안에서 스크롤한다: 붙박인 목차의 아래 항목이 화면 밖에서 초점을 받지 않는다(4회차, 2.4.11).
       포커스 링이 스크롤 상자 가장자리에서 잘리지 않게 사방 4를 비우고 같은 크기의 음수 여백으로 자리는 그대로 둔다 */
    max-height: calc(100dvh - 2 * var(--space-24));
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-4);
    margin-inline: calc(-1 * var(--space-4));
    background: none;
    border: 0;
  }
}

/* 문서 목록(960 이상에서만 보인다): 묶음 이름(제목이 아닌 글자, 목록 이름) 14 600, 항목 16, 현재 = 면 + 글자 + 굵기 + 왼쪽 선 */
.docs-nav-group {
  margin-top: var(--space-24);
  color: var(--fg);
  font-size: var(--text-small);
  line-height: var(--leading-small);
  font-weight: var(--weight-strong);
}
.docs-nav-group:first-child {
  margin-top: 0;
}
.docs-nav ul {
  margin-top: var(--space-4);
  padding: 0;
  list-style: none;
}
.docs-nav a {
  display: flex;
  align-items: center;
  min-height: var(--row-h);
  padding-inline: var(--space-12);
  color: var(--fg);
  text-decoration: none;
  border-radius: var(--radius-control);
}
.docs-nav a:hover {
  text-decoration: underline;
}
.docs-nav a:focus-visible {
  outline-offset: -2px;
}
.docs-nav a[aria-current="page"] {
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-weight: var(--weight-strong);
  border-inline-start: 2px solid var(--accent-ink);
}

/* ---------- 휴대폰(600 미만) ---------- */

@media (max-width: 599px) {
  /* 앱 화면 그림 휴대폰 판(4회차): 본문 폭을 채우고, 카드 안에서 잘린 오른쪽 끝을 흐리게 지워 잘린 그림임을 보인다.
     틀 테두리는 picture가 그려 흐림 위에서도 끊기지 않는다. 아래 링크가 넓은 판 파일을 연다 */
  .shot-wide {
    display: none;
  }
  .shot-narrow {
    display: block;
    overflow: hidden;
    border: 1px solid var(--frame-edge);
    border-radius: var(--radius-group);
  }
  .shot-narrow img {
    width: 100%;
    mask-image: linear-gradient(to right, var(--fg) calc(100% - var(--space-48)), transparent);
  }
  .shot-full {
    display: inline-flex;
    align-items: center;
    min-height: var(--hit-min);
    margin-top: var(--space-4);
  }
  /* 머리글 두 줄: nav가 이름 아래로 내려간다 */
  .site-nav {
    margin-inline-start: 0;
    width: 100%;
  }
  /* 두 줄이 되면 min-height가 남지 않아 이름이 머리글 위 끝에 붙는다: 위에만 숨 쉴 자리를 둔다 */
  .site-header > .frame {
    padding-top: var(--space-8);
  }
  /* 머리글의 채널 이름은 휴대폰에서 숨긴다(/me 본문 요약 줄이 같은 정보다. 메뉴 줄에 끼어 메뉴 항목처럼 보이지 않게) */
  .site-user {
    display: none;
  }
  /* 메뉴 넷이 320px(안쪽 280)에서도 한 줄에 들어간다: 항목 좌우 여백 8, 항목 사이 0. 대상 크기는 그대로 44 이상이다 */
  .site-nav {
    gap: 0;
  }
  .site-nav a {
    padding-inline: var(--space-8);
  }
  .site-nav a:first-child {
    margin-inline-start: calc(-1 * var(--space-8));
  }
  td .id-line,
  th .id-line {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  /* 카드로 쌓은 표는 넘칠 것이 없다: 스크롤 상자를 풀어 포커스 링이 잘리지 않게 한다 */
  .scroll:has(> table.stack) {
    overflow: visible;
  }
  /* 한 줄 폼(하루 상한)의 [저장]은 입력 옆 그대로다(전폭 버튼은 폼의 주 동작에만, 사이트 개편 3회차) */
  .page-ui .form-inline > .actions {
    flex-direction: row;
  }
  .page-ui .form-inline > .actions > .btn {
    width: auto;
  }
  /* UI 셸(내 기기·관리)의 버튼은 휴대폰에서 모두 화면 폭이다(표 카드의 동작과 폼 제출 버튼이 같은 폭 규칙) */
  .page-ui .actions {
    flex-direction: column;
    align-items: stretch;
  }
  .page-ui .actions > .btn,
  .page-ui .actions > form,
  .page-ui .actions > form > .btn {
    width: 100%;
    justify-content: center;
  }
  /* 표(.stack)는 행마다 카드로 쌓는다(K7): 행 머리가 카드 제목, 칸마다 열 머리 글자(data-label)가 앞에 선다, 동작은 카드 안 마지막 줄.
     표 의미는 role이 지키고, 열 머리 행은 숨긴 채 읽힌다. 가로 스크롤 없이 모든 칸이 보인다(1.4.10) */
  table.stack,
  table.stack > tbody,
  table.stack > tbody > tr,
  table.stack > tbody > tr > th,
  table.stack > tbody > tr > td,
  table.stack > caption {
    display: block;
  }
  table.stack > thead {
    position: absolute;
    width: var(--space-2);
    height: var(--space-2);
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  table.stack > tbody > tr {
    padding-block: var(--space-12);
    border-bottom: 1px solid var(--separator);
  }
  table.stack > tbody > tr > th,
  table.stack > tbody > tr > td {
    width: auto;
    padding: var(--space-2) 0;
    border: 0;
    white-space: normal;
    text-align: start;
  }
  table.stack > tbody > tr > th[scope="row"] {
    font-weight: var(--weight-strong);
  }
  table.stack > tbody > tr > td[data-label]:not([data-label=""])::before {
    content: attr(data-label);
    content: attr(data-label) / "";
    display: block;
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
  }
  table.stack > tbody > tr > td.cell-action {
    padding-top: var(--space-8);
  }
  table.stack td .actions {
    flex-wrap: wrap;
  }
  table.stack td.cell-action .btn,
  table.stack td.cell-action form {
    width: 100%;
  }
  /* 큰 버튼은 전폭 */
  .btn-lg,
  .btn-xl {
    width: 100%;
  }
  /* 표 안 버튼은 휴대폰에서 카드 폭으로 늘어나므로 높이와 글자도 큰 버튼과 같게(얇고 긴 상자가 빈 입력 칸처럼 보이지 않게, 4회차).
     넓은 화면의 표 밀도는 그대로다 */
  td .btn,
  .btn-sm {
    min-height: var(--control-h-lg);
    font-size: var(--text-body);
    line-height: var(--leading-body);
  }
  .band.hero {
    padding-top: var(--space-40);
  }
  /* 버튼 줄 안의 폼(csrf를 품은 [차단]·[편집자 그만두기] 등)도 전폭이어야 그 안의 큰 버튼이 링크 버튼과 같은 폭이 된다 */
  .actions > form:has(> .btn-lg, > .btn-xl) {
    width: 100%;
  }
  /* 걸침은 휴대폰에서도 둔다: 띠 아래 여백을 줄이고 그림이 띠 경계에 32만큼 걸친다(빈 흰 띠가 생기지 않는다) */
  .hero-straddle {
    padding-bottom: var(--space-64);
  }
  .after-straddle > .frame > .shot-hero:first-child {
    margin-top: calc(-1 * var(--section-gap) - var(--space-32));
  }
  .status-card {
    padding: var(--space-20);
  }
}

/* ---------- 강제 색상 ---------- */

@media (forced-colors: active) {
  .skip,
  pre,
  .status-card,
  .os-card,
  .toc,
  .pager a:not(.btn),
  .shot-wide img,
  .shot-narrow {
    border: 1px solid CanvasText;
  }
  .os-card-current {
    border: 2px solid CanvasText;
  }
  .band,
  .site-footer,
  .footer-notice,
  .feature,
  .start-steps > li,
  .faq-item {
    border-top: 1px solid CanvasText;
  }
  .site-header {
    border-bottom: 1px solid CanvasText;
  }
  th,
  td {
    border-bottom: 1px solid CanvasText;
  }
  .site-nav a[aria-current="page"],
  .site-nav a[aria-current="true"] {
    border-bottom: 2px solid CanvasText;
  }
  .docs-nav a[aria-current="page"] {
    border-inline-start: 2px solid Highlight;
  }
  /* 걸친 히어로 그림 뒤로 띠 경계선이 지나가지 않게 한다(그림이 경계를 덮는다) */
  .band.after-straddle {
    border-top: 0;
  }
  .notice-band,
  table.stack > tbody > tr,
  .status-aside {
    border-color: CanvasText;
  }
  /* 채움 버튼(K2): 강제 색상에서는 면을 채우지 않고 보통 버튼 색(ButtonFace 면 · ButtonText 글자)에 2px 테두리로 주 버튼임을 보인다.
     Chromium은 강제 색상에서 글자 뒤에 Canvas 색 받침(backplate)을 그리므로, 면을 ButtonText로 뒤집으면 글자가 흰 사각형 속에 사라진다
     (받침을 끄는 forced-color-adjust는 DL8 금지). 눌림·hover 규칙(같은 특이도)이 토큰 색을 다시 칠하지 않게 같은 선택자로 덮는다 */
  .btn-primary,
  .btn-primary:not([disabled], [aria-disabled="true"]):active,
  .btn-primary:not([disabled], [aria-disabled="true"]):hover,
  a.btn-primary:visited {
    background: ButtonFace;
    border: 2px solid ButtonText;
    color: ButtonText;
  }
  .btn-primary:focus-visible {
    outline-color: Highlight;
  }
  /* 상태 제목 아이콘(K8): 경고·오류 색을 남기지 않는다(뜻은 제목 글자가 말한다) */
  .status > .icon,
  .status-warning > .icon,
  .status-danger > .icon,
  .status-muted > .icon {
    color: CanvasText;
  }
  /* 알림 상자·펼침 표지 아이콘도 시스템 색(경고라는 뜻은 숨긴 앞말 ‘주의:’와 글자가 전한다). 사이트의 모든 svg.icon이 이 둘과 위 상태 제목 안에 있다 */
  .notice > .icon,
  .disclosure > summary .icon {
    color: CanvasText;
  }
  .site-user {
    border-inline-end-color: CanvasText;
  }
  .account-bar {
    border-bottom-color: CanvasText;
  }
  kbd.kbd {
    border-color: CanvasText;
  }
}

/* 앱 라이선스 원문(산문, 사이트 개편 3회차): 읽기 열 680, 절 제목은 영어 h3 */
.license-text {
  max-width: var(--reading-max);
}
.license-text > * + * {
  margin-top: var(--space-12);
}
.license-text > h3 {
  margin-top: var(--space-24);
}
/* 라이선스 이름(h3) 아래 조항 제목은 한 단계 아래 h4다(조항이 그 라이선스에 속한다는 구조, 4회차). 글자는 본문 크기 굵게 */
.license-text > h4 {
  margin-top: var(--space-24);
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-strong);
}
/* 문서 첫 화면의 장 카드: 제목 링크 + 요지 */
.doc-cards > li > * + * {
  margin-top: var(--space-8);
}
.doc-cards h3 {
  font-size: var(--text-title);
  line-height: var(--leading-title);
}
`;
export const SITE_CSS_HASH = "205cf336f64ca684";
