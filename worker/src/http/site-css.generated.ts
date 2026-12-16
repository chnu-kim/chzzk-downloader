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
  --wide-max: 960px;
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
.icon-md {
  width: var(--icon-md);
  height: var(--icon-md);
}

.mark {
  width: var(--icon-md);
  height: var(--icon-md);
  flex: none;
}

.spinner {
  width: var(--icon-md);
  height: var(--icon-md);
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: var(--icon-stroke);
  stroke-linecap: round;
  animation: spin var(--motion-spin) linear infinite;
}
.spinner * {
  vector-effect: non-scaling-stroke;
}
.spinner-sm {
  width: var(--icon-sm);
  height: var(--icon-sm);
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .spinner {
    animation: none;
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
.btn-label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-8);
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
.btn.btn-ghost {
  padding: 0 var(--space-6);
  background: transparent;
  border-color: transparent;
}
.btn-ghost .icon {
  color: var(--fg-muted);
}
.btn-ghost.edge-end {
  margin-inline-end: calc(0px - var(--space-6));
}
.btn-ghost.edge-start {
  margin-inline-start: calc(0px - var(--space-6));
}
/* 문장 속 링크: 색만으로 구별하지 않게 밑줄을 더한다(WCAG 1.4.1) */
.btn.btn-inline {
  text-decoration: underline;
}

/* 토글 단추(aria-pressed, components.md §2.1): 켜짐은 중립 눌림 면 + 1px 테두리. 면 차이(약 1.24:1)만으로는 상태가 안 보여
   색이 아닌 둘째 단서로 테두리를 더한다(RE20, D67). 파란 면은 쓰지 않는다. 꺼짐 유령 단추는 테두리가 없다 */
.btn[aria-pressed="true"] {
  background: var(--surface-2);
  border-color: var(--border-strong);
  color: var(--fg);
}
.btn-ghost[aria-pressed="true"] .icon {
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
.btn.btn-ghost[disabled],
.btn.btn-ghost[aria-disabled="true"] {
  background: transparent;
  border-color: transparent;
  color: var(--fg-disabled);
}

/* 불러오는 중: 폭을 유지한 채 글자만 투명하게 하고 가운데에 스피너를 둔다.
   visibility: hidden은 접근성 트리에서 이름을 지우므로 쓰지 않는다 */
.btn[aria-busy="true"] .btn-label {
  opacity: 0;
}
.btn[aria-busy="true"] .spinner {
  position: absolute;
}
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
.btn.btn-ghost[aria-busy="true"][aria-disabled="true"] {
  background: transparent;
  border-color: transparent;
  color: var(--fg-muted);
}

/* ---------- 아이콘 버튼 ---------- */

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: var(--control-h);
  height: var(--control-h);
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--fg-muted);
  transition: background-color var(--motion-fast) var(--ease-out);
}
.icon-btn > .icon {
  width: var(--icon-md);
  height: var(--icon-md);
}
.icon-btn-sm {
  width: var(--control-h-sm);
  height: var(--control-h-sm);
}
.icon-btn-sm > .icon {
  width: var(--icon-sm);
  height: var(--icon-sm);
}
.icon-btn.edge-end {
  margin-inline-end: calc(0px - var(--space-4));
}
.icon-btn.edge-start {
  margin-inline-start: calc(0px - var(--space-4));
}
.icon-btn[aria-pressed="true"],
.icon-btn[aria-expanded="true"],
.icon-btn[aria-current="page"] {
  background: var(--surface-2);
  color: var(--fg);
}
.icon-btn:not([disabled]):hover {
  background: var(--surface-2);
}
.icon-btn:not([disabled]):active {
  background: var(--surface-pressed);
  color: var(--fg);
}
.icon-btn[disabled] {
  color: var(--fg-disabled);
}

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
.field-wrap {
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: var(--control-h);
  padding-inline-end: var(--space-2);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-control);
  background: var(--surface);
}
.field-wrap > input {
  flex: 1 1 auto;
  align-self: stretch;
  min-width: 0;
  padding: 0 0 0 var(--space-8);
  border: 0;
  background: transparent;
  color: var(--fg);
  font-family: var(--font-mono);
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-regular);
}
.field-wrap > input::placeholder {
  color: var(--fg-muted);
  opacity: 1;
}
.field-wrap > input:focus-visible {
  outline-color: transparent;
}
.field-wrap > .icon-btn {
  border-radius: var(--radius-badge);
}
.field-wrap:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
.field-wrap:has(input[aria-invalid="true"]) {
  border-color: var(--danger-ink);
}
.field-wrap:has(input[readonly]) {
  background: var(--surface-2);
  border-color: var(--border-strong);
}
.field-wrap:has(input:disabled) {
  background: var(--surface-2);
  border-color: var(--separator);
}
.field-wrap > input:disabled {
  color: var(--fg-disabled);
}
.field-wrap > input:disabled::placeholder {
  color: var(--fg-disabled);
}

.select-wrap {
  position: relative;
  display: inline-flex;
  min-width: 0;
  max-width: 100%;
}
.select {
  appearance: none;
  -webkit-appearance: none;
  min-width: var(--hit-min);
  max-width: 100%;
  text-overflow: ellipsis;
  min-height: var(--control-h);
  padding: 0 var(--space-32) 0 var(--space-8);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--fg);
  font-family: var(--font-sans);
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-regular);
}
.select-wrap > .icon {
  position: absolute;
  right: var(--space-8);
  top: 0;
  bottom: 0;
  margin: auto 0;
  color: var(--fg-muted);
  pointer-events: none;
}
.select:not([disabled]):active {
  background: var(--surface-2);
}
.select[aria-invalid="true"] {
  border-color: var(--danger-ink);
}
.select[disabled] {
  background: var(--surface-2);
  border-color: var(--separator);
  color: var(--fg-disabled);
}
.select-wrap:has(.select[disabled]) > .icon {
  color: var(--fg-disabled);
}

/* ---------- 스위치 ---------- */

.switch {
  position: relative;
  flex: none;
  box-sizing: content-box;
  width: var(--switch-w);
  height: var(--switch-h);
  padding: 0;
  /* 거친 포인터에서 눌림 면을 hit-min까지 키운다(트랙 그림은 그대로). 보통 포인터에서는 0 */
  border: 0 solid transparent;
  border-block-width: calc((var(--hit-min) - var(--switch-h)) / 2);
  border-radius: var(--radius-pill);
  background: var(--border-strong);
  background-clip: padding-box;
  transition: background-color var(--motion-fast) var(--ease-out);
}
.switch::after {
  content: "";
  position: absolute;
  top: var(--space-2);
  left: var(--space-2);
  width: var(--switch-knob);
  height: var(--switch-knob);
  border-radius: var(--radius-pill);
  background: var(--surface);
  transition: transform var(--motion-fast) var(--ease-out);
}
.switch[aria-checked="true"] {
  background: var(--accent);
}
.switch[aria-checked="true"]::after {
  transform: translateX(calc(var(--switch-w) - var(--switch-h)));
}
.switch:not([disabled]):active::after {
  background: var(--surface-2);
}
.switch[disabled] {
  background: var(--surface-2);
}
.switch[disabled]::before {
  content: "";
  position: absolute;
  inset: 0;
  border: 1px solid var(--separator);
  border-radius: var(--radius-pill);
}
.switch[disabled]::after {
  background: var(--fg-disabled);
}

/* ---------- 라디오 그룹 ---------- */

.radiogroup {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.radiogroup-inline {
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--gap-sibling);
}
.choice {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8);
  min-height: var(--control-h);
  padding: 0 var(--space-8);
  border-radius: var(--radius-control);
  color: var(--fg);
}
.choice:has(input:checked) {
  background: var(--accent-soft);
}
.choice:not(:has(input:disabled)):active,
.choice:not(:has(input:disabled)):has(input:checked):active {
  background: var(--surface-pressed);
}
.choice:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
.radio {
  flex: none;
  width: var(--radio-size);
  height: var(--radio-size);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: var(--surface);
}
.choice:has(input:checked) .radio {
  background: var(--accent-ink);
  border-color: var(--accent-ink);
  box-shadow: inset 0 0 0 4px var(--surface);
}
.choice-label {
  display: flex;
  align-items: baseline;
  gap: var(--space-8);
  flex: 1 1 auto;
  min-width: 0;
}
.choice-tail,
.choice-description {
  color: var(--fg-muted);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
}
.choice-description {
  /* 설명은 라벨 아래 줄로 내려 라벨 열이 눌리지 않게 한다(글자 시작은 라벨과 맞춘다) */
  order: 1;
  flex: 0 0 100%;
  padding-inline-start: calc(var(--radio-size) + var(--space-8));
  padding-bottom: var(--space-4);
}
.choice-trailing {
  flex: 0 1 auto;
  min-width: 0;
  margin-inline-start: auto;
  color: var(--fg-muted);
}
.choice:has(input:disabled) {
  background: transparent;
  color: var(--fg-disabled);
}
.choice:has(input:disabled) .radio {
  background: var(--surface-2);
  border-color: var(--separator);
}
.choice:has(input:disabled) .choice-tail,
.choice:has(input:disabled) .choice-description,
.choice:has(input:disabled) .choice-trailing {
  color: var(--fg-disabled);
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
.disclosure-inline {
  background: transparent;
  border: 0;
}
.disclosure-inline > summary {
  display: inline-flex;
  min-height: var(--control-h-sm);
  padding: 0;
  border-radius: var(--radius-control);
  font-weight: var(--weight-regular);
}
.disclosure-inline > summary:active {
  background: transparent;
  color: var(--fg-muted);
}
.disclosure-inline > .disclosure-panel {
  margin-top: var(--gap-label);
  padding: 0;
}
/* group: 목록 그룹 머리(caption 600 muted, 상자 없음). 머리 줄이 토글이고 삼각형은 왼쪽. 패널은 호출부의 그룹 상자다 */
.disclosure-group > .disclosure-head {
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
  font-weight: var(--weight-strong);
  font-variant-numeric: tabular-nums;
  color: var(--fg-muted);
}
.disclosure-toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-4);
  min-height: var(--control-h-sm);
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: inherit;
  font: inherit;
}
.disclosure-toggle .icon {
  transition: transform var(--motion-fast) var(--ease-out);
}
.disclosure-toggle[aria-expanded="true"] .icon {
  transform: rotate(90deg);
}
.disclosure-toggle:active {
  color: var(--fg);
}
.disclosure-group-panel {
  margin-top: var(--gap-label);
}

/* ---------- 메뉴 ---------- */

.menu-wrap {
  position: relative;
  display: inline-flex;
}
.menu {
  position: absolute;
  top: calc(100% + var(--space-4));
  right: 0;
  z-index: var(--z-menu);
  display: flex;
  flex-direction: column;
  padding: var(--space-6);
  border-radius: var(--radius-overlay);
  background: var(--raised);
  box-shadow: var(--shadow-menu);
}
.menu[data-placement="top"] {
  top: auto;
  bottom: calc(100% + var(--space-4));
}
.menu-item {
  display: flex;
  align-items: center;
  gap: var(--space-8);
  min-height: var(--control-h);
  padding: 0 var(--space-12);
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--fg);
  font-family: var(--font-sans);
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-regular);
  text-align: start;
  white-space: nowrap;
  transition: background-color var(--motion-fast) var(--ease-out);
}
.menu-item > .icon {
  color: var(--fg-muted);
}
.menu-item.tone-danger {
  color: var(--danger-ink);
}
.menu-item:not([aria-disabled="true"]):hover,
.menu-item:focus-visible {
  background: var(--surface-2);
}
.menu-item:not([aria-disabled="true"]):active {
  background: var(--surface-pressed);
}
.menu-item.tone-danger:not([aria-disabled="true"]):active {
  background: var(--danger-soft);
}
.menu-item[aria-disabled="true"],
.menu-item[aria-disabled="true"] > .icon {
  color: var(--fg-disabled);
}
.menu-separator {
  margin: var(--space-6) 0;
  border: 0;
  border-top: 1px solid var(--separator);
}

/* ---------- 창 전체 시트(구간 편집 화면, components.md Sheet) ---------- */

/* 구간 편집 화면 부제: 어느 영상인지 말하는 유일한 글자라 --fg-muted가 아니다(foundations §3). 한 줄 말줄임,
   좁은 레이아웃은 layout.css가 두 줄까지로 푼다(range-editor.md §6.3) */
.fullsheet-context {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
}

/* 열린 동안 body 직속 모달 층이다(modalLayer). 안은 세로 flex: 머리 줄(고정)과 스크롤되는 몸통을 소비자가 나눈다 */
.fullsheet {
  position: fixed;
  inset: 0;
  z-index: var(--z-dialog);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg);
  color: var(--fg);
}

/* ---------- 대화상자 ---------- */

.scrim {
  position: fixed;
  inset: 0;
  z-index: var(--z-dialog);
  display: grid;
  place-items: center;
  background: var(--scrim);
}
.dialog {
  display: flex;
  flex-direction: column;
  width: var(--dialog-w);
  max-width: calc(100% - 2 * var(--edge));
  max-height: calc(100% - 2 * var(--edge));
  padding: var(--space-20);
  border-radius: var(--radius-overlay);
  background: var(--raised);
  color: var(--fg);
  box-shadow: var(--shadow-dialog);
}
.dialog > h2 {
  flex: none;
  margin: 0;
  font-size: var(--text-title);
  line-height: var(--leading-title);
  font-weight: var(--weight-strong);
}
.dialog-body {
  flex: 1 1 auto;
  min-height: 0;
  margin-top: var(--space-12);
  overflow-y: auto;
  line-height: var(--leading-read);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gap-sibling);
}
.dialog > .actions {
  flex: none;
  justify-content: flex-end;
  margin-top: var(--space-20);
}
.dialog > .actions > .tone-danger {
  margin-inline-end: auto;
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
.notice:has(> .notice-actions) > .notice-text {
  min-width: min(calc(100% - var(--icon-md) - var(--space-8)), calc(12 * var(--text-body)));
}
.notice-title {
  font-weight: var(--weight-strong);
}
.notice-actions {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  min-width: 0;
  max-width: 100%;
  align-items: center;
  gap: var(--gap-sibling);
  margin-inline-start: auto;
}
/* 오류 L2 도움말 링크(patterns.md §10.1): 동작 버튼 줄과 분리된 자기 줄. 본문 열(아이콘 + gap 뒤)에 맞춘다 */
.notice-help {
  flex: 1 0 100%;
  min-width: 0;
  padding-inline-start: calc(var(--icon-md) + var(--space-8));
}
/* 접는 보충 줄(Notice details, D69): help 줄과 같이 본문 열(아이콘 + gap 뒤)에 맞춘 자기 줄. 라이브 영역 밖 */
.notice-details {
  flex: 1 0 100%;
  min-width: 0;
  padding-inline-start: calc(var(--icon-md) + var(--space-8));
}
/* 링크 글자가 길어(주제 이름) 좁은 창·큰 글자에서 줄을 바꾼다(가로 스크롤 0) */
.notice-help > .btn {
  max-width: 100%;
  white-space: normal;
  text-align: start;
}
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
.notice-toast {
  align-items: center;
  min-height: var(--row-h);
  padding: var(--space-8) var(--space-8) var(--space-8) var(--space-16);
  border-radius: var(--radius-overlay);
  background: var(--raised);
  box-shadow: var(--shadow-toast);
  pointer-events: auto;
}

/* 토스트 띠: 본문 열 안쪽 폭으로 하단에 뜬다. 띠 자체는 클릭을 가로채지 않는다 */
.toaster {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--edge);
  z-index: var(--z-toast);
  pointer-events: none;
}

/* ---------- 등장·퇴장(메뉴·토스트·대화상자, components.md §2.9·§2.10·§2.13) ----------
   @starting-style이 하한 밖이라(foundations §11) 속성 토글 + transition으로 한다: 컴포넌트가 붙일 때 data-motion="enter"를 두고
   다음 프레임에 지운다(등장). 닫을 때 data-motion="leave"를 두고 transitionend 뒤에 떼어 낸다(퇴장). 메뉴는 퇴장이 없다(즉시).
   reduce에서는 토큰이 1ms라 곧바로 끝난다(foundations §7.1). */
.menu {
  transition:
    opacity var(--motion-base) var(--ease-out),
    transform var(--motion-base) var(--ease-out);
}
.menu[data-motion="enter"] {
  opacity: 0;
  transform: translateY(var(--space-4));
}
.notice-toast {
  transition:
    opacity var(--motion-base) var(--ease-out),
    transform var(--motion-base) var(--ease-out);
}
.notice-toast[data-motion="enter"] {
  opacity: 0;
  transform: translateY(var(--space-8));
}
.notice-toast[data-motion="leave"] {
  opacity: 0;
  transition: opacity var(--motion-base) var(--ease-in);
}
.scrim,
.dialog {
  transition:
    opacity var(--motion-slow) var(--ease-out),
    transform var(--motion-slow) var(--ease-out);
}
.scrim[data-motion="enter"] {
  opacity: 0;
}
.scrim[data-motion="enter"] > .dialog {
  transform: scale(0.98);
}
.scrim[data-motion="leave"] {
  opacity: 0;
  transition: opacity var(--motion-base) var(--ease-in);
}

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
.empty-panel,
.empty-page {
  padding: var(--space-32) var(--edge);
}
.empty-inline {
  padding: var(--space-6) 0;
  text-align: start;
}
.empty-inline > p {
  margin: 0;
  line-height: var(--leading-body);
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
.col-reading {
  max-width: var(--reading-max);
}
.toolbar > .col,
.toaster > .col,
.site-header > .col {
  padding-top: 0;
  padding-bottom: 0;
}

.surface {
  background: var(--surface);
  border: 1px solid var(--separator);
  border-radius: var(--radius-group);
}
.surface-group > .row + .row {
  border-top: 1px solid var(--separator);
}
.card-header {
  display: flex;
  align-items: center;
  gap: var(--gap-sibling);
  min-height: calc(var(--control-h-sm) + 2 * var(--space-8));
  padding: var(--space-8) var(--space-8) var(--space-8) var(--space-16);
  border-bottom: 1px solid var(--separator);
}
.card-header > h2 {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-strong);
}
.card-body {
  padding: var(--space-16);
}
.card-footer {
  position: sticky;
  bottom: 0;
  display: flex;
  justify-content: flex-end;
  gap: var(--gap-sibling);
  padding: var(--space-12) var(--space-16);
  border-top: 1px solid var(--separator);
  border-bottom-left-radius: var(--radius-group);
  border-bottom-right-radius: var(--radius-group);
  background: var(--surface);
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gap-sibling);
  min-height: var(--row-h);
  padding: var(--space-6) var(--space-12);
}
.row-main {
  display: flex;
  flex: 1 1 50%;
  flex-direction: column;
  gap: var(--space-4);
  min-width: 0;
}
.row-label {
  color: var(--fg);
}
.row-help {
  color: var(--fg-muted);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
}
.row-value {
  min-width: 0;
  color: var(--fg-muted);
}
.row-control {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  min-width: 0;
  max-width: 100%;
  align-items: center;
  gap: var(--gap-sibling);
  margin-inline-start: auto;
}

/* 쌓은 행(components.md §2.17): 긴 값을 치는 입력칸은 라벨·도움말 아래 전체 폭에 두고 버튼이 그 아래로 이어진다 */
.row-stack > .row-control {
  flex: 1 1 100%;
  margin-inline-start: 0;
}

.fieldrow {
  display: grid;
  grid-template-columns: var(--label-w) minmax(0, 1fr);
  column-gap: var(--gap-label);
  align-items: start;
}
.fieldrow:has(> .fieldrow-actions) {
  grid-template-columns: var(--label-w) minmax(0, 1fr) auto;
}
.fieldrow + .fieldrow {
  margin-top: var(--space-12);
}
.fieldrow-label {
  display: flex;
  align-items: center;
  min-height: var(--control-h);
  color: var(--fg);
}
.fieldrow-value {
  display: flex;
  align-items: center;
  gap: var(--gap-sibling);
  min-width: 0;
  min-height: var(--control-h);
  color: var(--fg-muted);
}
.fieldrow-actions {
  display: flex;
  align-items: center;
  gap: var(--gap-sibling);
  min-height: var(--control-h);
  margin-inline-start: calc(var(--gap-sibling) - var(--gap-label));
}
.fieldrow-help {
  grid-column: 2 / -1;
  margin-top: var(--space-4);
  color: var(--fg-muted);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
}

.toolbar {
  box-sizing: border-box;
  display: flex;
  align-items: stretch;
  min-height: var(--toolbar-h);
  background: var(--bg);
  border-bottom: 1px solid var(--separator);
}
.toolbar > .col {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--gap-sibling);
}
.toolbar-end {
  display: flex;
  align-items: center;
  gap: var(--gap-sibling);
  margin-inline-start: auto;
}
.app-name {
  color: var(--fg);
  font-weight: var(--weight-strong);
}
.toolbar-title {
  color: var(--fg);
  font-size: var(--text-display);
  line-height: var(--leading-display);
  font-weight: var(--weight-strong);
}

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

.progress {
  box-sizing: border-box;
  flex: 1 1 auto;
  min-width: 0;
  height: var(--progress-h);
  border-radius: var(--radius-pill);
  background: var(--track);
  overflow: hidden;
}
.progress > .fill {
  width: 100%;
  height: 100%;
  background: var(--accent);
  transform-origin: left;
  transform: scaleX(var(--p, 0));
  transition: transform var(--progress-tween) linear;
}
.progress[data-instant] > .fill {
  transition: none;
}
.progress[data-state="paused"] > .fill {
  background: var(--border-strong);
}
.progress[data-state="failed"] > .fill {
  background: var(--danger);
}
.progress[data-state="waiting"] > .fill {
  background: repeating-linear-gradient(-45deg, var(--accent) 0 var(--space-4), transparent var(--space-4) var(--space-8));
}
.progress:not([aria-valuenow]) > .fill {
  background: repeating-linear-gradient(-45deg, var(--accent) 0 var(--space-4), transparent var(--space-4) var(--space-8));
  transform: none;
}
@media (prefers-contrast: more) {
  .progress {
    border: 1px solid var(--fg);
  }
}

.skeleton {
  display: block;
  width: 100%;
  background: var(--surface-2);
}
.skeleton-half {
  width: 50%;
}
.skeleton-line {
  height: var(--leading-body);
  border-radius: var(--radius-badge);
}
.skeleton-title {
  height: var(--leading-title);
  border-radius: var(--radius-badge);
}
.skeleton-control {
  height: var(--control-h);
  border-radius: var(--radius-control);
}
.skeleton-row {
  height: var(--row-h);
  border-radius: var(--radius-control);
}

/* ---------- 드롭 오버레이 ---------- */

.drop-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-drop);
  display: grid;
  place-items: center;
  pointer-events: none;
}
.drop-overlay::before {
  content: "";
  position: absolute;
  inset: var(--edge);
  border: 2px dashed var(--accent-ink);
  border-radius: var(--radius-group);
}
.drop-label {
  display: flex;
  align-items: center;
  gap: var(--space-8);
  padding: var(--space-12) var(--space-20);
  border-radius: var(--radius-overlay);
  background: var(--raised);
  color: var(--fg);
  font-weight: var(--weight-strong);
  box-shadow: var(--shadow-toast);
}

/* ---------- 구간 편집 조작 줄(range-editor.md §8.1) ----------
   3칸 격자: 지금 시각 · 단추 일곱 · 전체 길이. 좁은 레이아웃은 layout.css가 첫 줄 시각 둘, 둘째 줄 단추로 접는다 */

.editor-controls {
  flex: none;
  width: 100%;
  max-width: 100%;
  display: grid;
  grid-template-columns: minmax(var(--timeline-label-w), 1fr) auto minmax(var(--timeline-label-w), 1fr);
  align-items: center;
  column-gap: var(--space-8);
  padding: var(--space-8) 0;
}
.editor-cluster {
  display: inline-flex;
  align-items: center;
  gap: var(--space-4);
}
.editor-now,
.editor-total {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
  font-variant-numeric: tabular-nums;
}
.editor-now {
  color: var(--accent-ink);
  font-weight: var(--weight-strong);
  text-align: start;
}
.editor-total {
  color: var(--fg-muted);
  text-align: end;
}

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
  .btn-ghost.edge-end,
  .icon-btn.edge-end {
    margin-inline-end: 0;
  }
  .btn-ghost.edge-start,
  .icon-btn.edge-start {
    margin-inline-start: 0;
  }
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
  .menu,
  .dialog,
  .notice-toast {
    border: 2px solid CanvasText;
  }
  .switch {
    background: Canvas;
  }
  .switch::before {
    content: "";
    position: absolute;
    inset: 0;
    border: 1px solid CanvasText;
    border-radius: var(--radius-pill);
  }
  .switch::after {
    background: CanvasText;
  }
  .switch[aria-checked="true"] {
    background: Highlight;
  }
  .switch[aria-checked="true"]::after {
    background: Canvas;
  }
  .switch[disabled]::before {
    border-color: GrayText;
  }
  .switch[disabled]::after {
    background: GrayText;
  }
  .radio {
    border-color: CanvasText;
  }
  .choice:has(input:checked) {
    outline: 1px solid Highlight;
  }
  .choice:has(input:checked) .radio {
    background: CanvasText;
    border-color: CanvasText;
  }
  .choice:has(input:focus-visible) {
    outline: 2px solid Highlight;
    outline-offset: 2px;
  }
  .progress {
    border: 1px solid CanvasText;
  }
  .progress > .fill {
    background: Highlight;
  }
  .progress[data-state="paused"] > .fill {
    background: GrayText;
    border-right: 2px solid CanvasText;
  }
  .progress[data-state="failed"] > .fill {
    background: CanvasText;
  }
  .progress[data-state="waiting"] > .fill,
  .progress:not([aria-valuenow]) > .fill {
    background: Canvas;
    border: 1px dashed CanvasText;
  }
  .skeleton {
    border: 1px solid GrayText;
  }
  .toolbar {
    border-bottom: 1px solid CanvasText;
  }
  .drop-overlay::before {
    border-color: CanvasText;
  }
  .drop-label {
    border: 2px solid CanvasText;
  }
}

/* [site] worker/src/http/site.css */
/* Worker 웹 전용 CSS(docs/design/system/web.md, 사이트 개편 ADR-0036·0037·0040·0041·0046). 토큰(생성물)과 design/ui.css 뒤에 이어 붙는다.
   값은 전부 var() 토큰이고, 앱 app.css가 가진 전역 규칙(리셋·글자 유틸·sr-only)을 웹에 다시 정의한다.
   셸 넷(ADR-0037): 띠 셸(.page-band, 틀 960), 문서 셸(body.doc-shell은 목록 있음 1160 / .doc-layout만 있으면 960),
   상태 셸(.page-status, 960 안 680 판), UI 셸(.page-ui, 960 틀 안 800 열, 앱 척도). 머리글·바닥글의 안쪽 틀(.frame)은
   셸 폭을 따른다: 목록 있는 문서 셸만 1200 이상에서 1160이다.
   분기점은 600 미만(599px) 하나 + 문서 셸 안의 1200 이상 하나다. 1200 블록의 선택자는 모두 .doc-shell로 시작한다(assets.test).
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
.hero-title,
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
.mono,
code {
  font-family: var(--font-mono);
  font-size: var(--text-caption);
  word-break: break-all;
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
  top: var(--space-8);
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
.skip:focus {
  left: var(--edge);
}

/* 틀: 페이지 셸 폭(960). 목록 있는 문서 셸은 1200 이상에서 1160(아래 .doc-shell 블록) */
.frame {
  max-width: var(--wide-max);
  margin-inline: auto;
  padding-inline: var(--edge);
}

.site-header {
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
  min-height: var(--hit-min);
  color: var(--fg);
  font-size: var(--text-body);
  font-weight: var(--weight-strong);
  text-decoration: none;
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
.site-nav a,
.site-user {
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
/* 현재 페이지: 굵기 + 아래 2px 선(색만이 아니다) */
.site-nav a[aria-current="page"] {
  font-weight: var(--weight-strong);
  border-bottom: 2px solid var(--fg);
}
.site-user {
  color: var(--fg-muted);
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
/* 960 틀(안쪽 920)에서 네 칸(spec-design §7.2): 240 칸 넷에 열 간격을 더하면 920을 넘어 셋째 줄로 떨어지므로 칸 최소를 200으로 둔다.
   휴대폰(안쪽 350)은 한 칸이다 */
.footer-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--card-min) - var(--space-40))), 1fr));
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

/* UI 셸(내 기기·관리·차단 확인): 960 틀 안 800 열, 앱 척도. h1 32/40, h2 20/28 */
.page-ui {
  padding-top: var(--space-32);
  padding-bottom: var(--space-48);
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
  font-size: var(--text-body);
  line-height: var(--leading-body);
}
.page-ui > h2,
.page-ui > section {
  margin-top: var(--space-32);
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

/* 상태 셸: 960 틀 안 680 판 하나(ADR-0046) */
.page-status {
  padding-top: var(--space-48);
  padding-bottom: var(--space-64);
}
.page-status > * {
  max-width: var(--reading-max);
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
.status-contact {
  padding-top: var(--space-16);
  border-top: 1px solid var(--separator);
  color: var(--fg-muted);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}

/* 상태 제목: 아이콘(20) + 명사형 제목 */
.status {
  display: flex;
  align-items: flex-start;
  gap: var(--space-8);
}
.status > .icon {
  flex: none;
  width: var(--icon-md);
  height: var(--icon-md);
  margin-top: calc((var(--leading-section) - var(--icon-md)) / 2);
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
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4) var(--space-16);
  padding: 0;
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
  margin-top: calc(-1 * var(--space-96) - var(--space-48));
}

/* 그림 틀: 1px --frame-edge, 히어로 하나만 그림자 */
.shot img {
  border: 1px solid var(--frame-edge);
  border-radius: var(--radius-group);
}
.shot {
  max-width: var(--reading-max);
}
.shot-hero {
  max-width: var(--wide-max);
}
.shot-hero img {
  border-radius: var(--radius-overlay);
  box-shadow: var(--shadow-dialog);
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
.grid-card {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--card-min)), 1fr));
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
  padding-top: var(--space-16);
  border-top: 1px solid var(--separator);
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
.os-card h2 {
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
/* 사실 줄: 항목 뒤 세로 구분선(글자 표지를 넣지 않는다). 줄이 바뀌어도 새 줄 머리에 선이 서지 않게 끝 쪽에 둔다 */
.facts > li:not(:last-child) {
  padding-inline-end: var(--space-16);
  border-inline-end: 1px solid var(--separator);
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
/* 도움 카드: 테두리 없는 칸, 제목 17 */
.help-cards > li > * + * {
  margin-top: var(--space-8);
}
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
.os-files > h2 {
  font-size: var(--text-display);
  line-height: var(--leading-display);
}
.os-card .badge {
  margin-inline-start: var(--space-8);
  vertical-align: middle;
}

/* 큰 버튼: 랜딩 히어로 하나(48) */
.btn.btn-xl {
  min-height: var(--control-h-xl);
  padding-inline: var(--space-24);
  font-size: var(--text-title);
  font-weight: var(--weight-strong);
}

/* ---------- 문서 셸(ADR-0037) ---------- */

/* 1200 미만: 틀 960 안 한 열(목록 숨김). main은 본문 680 + 목차 열 */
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
.toc li + li {
  margin-top: var(--space-8);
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

/* 이전·다음: 칸 전체가 링크 */
.pager {
  margin-top: var(--space-48);
}
.pager a:not(.btn) {
  display: block;
  padding: var(--space-16);
  border: 1px solid var(--separator);
  border-radius: var(--radius-group);
  color: var(--fg);
  font-weight: var(--weight-strong);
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
/* 동작 칸(버튼·링크 버튼·행동 열 머리)은 내용 폭으로 고정한다 */
th:has(> .sr-only),
td:has(> .actions),
td:has(> form) {
  width: 1%;
  white-space: nowrap;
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

/* 코드 블록: 글자 단위로 끊지 않고 가로로 스크롤한다 */
pre {
  padding: var(--space-12) var(--space-16);
  background: var(--surface-2);
  border: 1px solid var(--separator);
  border-radius: var(--radius-control);
  font-family: var(--font-mono);
  font-size: var(--text-caption);
  line-height: var(--leading-caption);
  white-space: pre;
  overflow-x: auto;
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
/* 정책 목차: 조가 많아 두 단으로 나눈다(휴대폰은 한 단) */
.toc-legal ul {
  column-count: 2;
  column-gap: var(--space-24);
}
.toc-legal li {
  break-inside: avoid;
}
/* 단 머리가 어긋나지 않게 항목 사이 여백 대신 링크 높이(--hit-min)로 띄운다 */
.toc-legal li + li {
  margin-top: 0;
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

/* ---------- 문서 셸 1200 이상: 목록 보임, 목차 오른쪽 열(선택자는 모두 .doc-shell로 시작) ---------- */

@media (min-width: 1200px) {
  .doc-shell .site-header > .frame,
  .doc-shell .site-footer > .frame,
  .doc-shell .doc-layout {
    max-width: var(--doc-shell-max);
  }
  .doc-shell .doc-layout {
    display: grid;
    grid-template-columns: var(--docs-nav-w) minmax(0, 1fr);
    gap: var(--space-40);
  }
  .doc-shell .docs-nav {
    display: block;
  }
  .doc-shell .crumbs-home {
    display: none;
  }
  .doc-shell .doc-main {
    display: grid;
    grid-template-columns: minmax(0, var(--reading-max)) var(--docs-toc-w);
    column-gap: var(--space-40);
    align-content: start;
  }
  .doc-shell .doc-main > * {
    grid-column: 1;
  }
  .doc-shell .doc-main > .toc {
    grid-column: 2;
    grid-row: 1 / span 99;
    align-self: start;
    position: sticky;
    top: var(--space-24);
    margin-top: 0;
    padding: 0;
    background: none;
    border: 0;
  }
}

/* 문서 목록(1200 이상에서만 보인다): 그룹 h2 14 600, 항목 16, 현재 = 면 + 글자 + 굵기 + 왼쪽 선 */
.docs-nav h2 {
  margin-top: var(--space-24);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.docs-nav h2:first-child {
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
  /* 머리글 두 줄: nav가 이름 아래로 내려간다 */
  .site-nav {
    margin-inline-start: 0;
    width: 100%;
  }
  /* 두 줄이 되면 min-height가 남지 않아 이름이 머리글 위 끝에 붙는다: 위에만 숨 쉴 자리를 둔다 */
  .site-header > .frame {
    padding-top: var(--space-8);
  }
  /* 표는 쌓지 않고 가로로 스크롤한다 */
  th,
  td {
    white-space: nowrap;
  }
  /* 코드 블록은 좁은 폭에서 줄바꿈한다(복사하는 글자는 같다) */
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  /* 큰 버튼은 전폭 */
  .btn-lg,
  .btn-xl {
    width: 100%;
  }
  .band.hero {
    padding-top: var(--space-40);
  }
  /* 버튼 줄 안의 폼(csrf를 품은 [차단]·[편집자 그만두기] 등)도 전폭이어야 그 안의 큰 버튼이 링크 버튼과 같은 폭이 된다 */
  .actions > form:has(> .btn-lg, > .btn-xl) {
    width: 100%;
  }
  /* 걸침은 휴대폰에서 끈다 */
  .hero-straddle {
    padding-bottom: var(--section-gap);
  }
  .after-straddle > .frame > .shot-hero:first-child {
    margin-top: 0;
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
  .shot img {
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
  .site-nav a[aria-current="page"] {
    border-bottom: 2px solid CanvasText;
  }
  .docs-nav a[aria-current="page"] {
    border-inline-start: 2px solid Highlight;
  }
}
`;
export const SITE_CSS_HASH = "42b45b01418d0418";
