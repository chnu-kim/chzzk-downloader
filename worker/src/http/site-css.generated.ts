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
  --ref-white-a8: rgba(255, 255, 255, 0.08);
  --ref-white-a10: rgba(255, 255, 255, 0.10);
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
  --stage: #000000;
  --on-stage: #FFFFFF;
  --stage-chip: rgba(0, 0, 0, 0.75);
  --shadow-card: 0 0 0 1px var(--ref-black-a8), 0 1px 3px rgba(0, 0, 0, 0.08);
  --shadow-menu: 0 0 0 1px var(--ref-black-a8), 0 4px 12px rgba(0, 0, 0, 0.14);
  --shadow-toast: 0 0 0 1px var(--ref-black-a8), 0 6px 20px rgba(0, 0, 0, 0.16);
  --shadow-dialog: 0 0 0 1px var(--ref-black-a10), 0 16px 40px rgba(0, 0, 0, 0.22);
  --shadow-spotlight: 0 0 0 9999px var(--scrim);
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
  --text-jumbo: 72px;
  --leading-jumbo: 80px;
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
  --radius-panel: 28px;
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
  --download-h: 480px;
  --download-side-w: 320px;
  --download-side-sm-w: 288px;
  --time-field-w: 86px;
  --motion-fast: 100ms;
  --motion-base: 200ms;
  --motion-slow: 300ms;
  --motion-spin: 800ms;
  --ease-out: cubic-bezier(0.2, 0, 0, 1);
  --ease-in: cubic-bezier(0.4, 0, 1, 1);
  --progress-tween: 250ms;
  --z-sticky: 10;
  --z-drop: 30;
  --z-toast: 40;
  --z-menu: 45;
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
    --stage: #000000;
    --on-stage: #FFFFFF;
    --stage-chip: rgba(0, 0, 0, 0.75);
    --shadow-card: inset 0 0 0 1px var(--ref-white-a8), 0 1px 3px rgba(0, 0, 0, 0.40);
    --shadow-menu: inset 0 0 0 1px var(--ref-white-a8), 0 4px 12px rgba(0, 0, 0, 0.40);
    --shadow-toast: inset 0 0 0 1px var(--ref-gray-620), 0 6px 20px rgba(0, 0, 0, 0.45);
    --shadow-dialog: inset 0 0 0 1px var(--ref-white-a10), 0 16px 40px rgba(0, 0, 0, 0.55);
    --shadow-spotlight: 0 0 0 9999px var(--scrim);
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
  --stage: #000000;
  --on-stage: #FFFFFF;
  --stage-chip: rgba(0, 0, 0, 0.75);
  --shadow-card: inset 0 0 0 1px var(--ref-white-a8), 0 1px 3px rgba(0, 0, 0, 0.40);
  --shadow-menu: inset 0 0 0 1px var(--ref-white-a8), 0 4px 12px rgba(0, 0, 0, 0.40);
  --shadow-toast: inset 0 0 0 1px var(--ref-gray-620), 0 6px 20px rgba(0, 0, 0, 0.45);
  --shadow-dialog: inset 0 0 0 1px var(--ref-white-a10), 0 16px 40px rgba(0, 0, 0, 0.55);
  --shadow-spotlight: 0 0 0 9999px var(--scrim);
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
    --text-jumbo: 40px;
    --leading-jumbo: 48px;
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
.mark-about {
  width: var(--space-64);
  height: var(--space-64);
  align-self: center;
}
.spinner-still {
  animation: none;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  flex: none;
  min-height: var(--control-h);
  min-width: var(--hit-min);
  padding-block: calc((var(--control-h) - var(--leading-body)) / 4);
  padding-inline: var(--space-12);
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
  padding-block: calc((var(--control-h-sm) - var(--leading-body)) / 4);
  padding-inline: var(--space-8);
}
.btn-lg {
  min-height: var(--control-h-lg);
  padding-block: calc((var(--control-h-lg) - var(--leading-title)) / 4);
  padding-inline: var(--space-20);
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

.btn[aria-pressed="true"] {
  background: var(--surface-2);
  border-color: var(--border-strong);
  color: var(--fg);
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

.field {
  width: 100%;
  min-width: 0;
  min-height: var(--control-h);
  padding-block: calc((var(--control-h) - var(--leading-body)) / 4);
  padding-inline: var(--space-8);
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

.checkbox {
  display: flex;
  align-items: center;
  gap: var(--gap-sibling);
  min-height: max(var(--control-h), var(--hit-min));
}
.checkbox > input {
  position: relative;
  flex: none;
  box-sizing: border-box;
  width: var(--radio-size);
  height: var(--radio-size);
  margin: 0;
  appearance: none;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-badge);
  background: var(--surface);
}
.checkbox > input:checked {
  border-color: var(--accent-ink);
  background: var(--accent-ink);
}
.checkbox > input:checked::after {
  content: "";
  position: absolute;
  left: 30%;
  top: 10%;
  box-sizing: border-box;
  width: 35%;
  height: 60%;
  border: solid var(--surface);
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}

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
.disclosure-note {
  white-space: nowrap;
  font-weight: var(--weight-regular);
  margin-inline-start: var(--space-4);
}

.menu-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.layer-sticky {
  z-index: var(--z-sticky);
}
.layer-drop {
  z-index: var(--z-drop);
}
.layer-menu {
  z-index: var(--z-menu);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gap-sibling);
}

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
.notice-banner[data-actions-inline] > .icon,
.notice-banner[data-actions-inline] > .notice-text,
.notice-inline[data-actions-inline] > .icon,
.notice-inline[data-actions-inline] > .notice-text {
  margin-block-start: max(0px, calc((var(--control-h-sm) - var(--leading-read)) / 2));
}
.notice-title {
  font-weight: var(--weight-strong);
}
.actions > .btn,
.notice-actions > .btn {
  max-width: 100%;
  white-space: normal;
}
.row-control > .btn,
.field-line-actions > .btn,
.fit-row > .btn {
  max-width: 100%;
  white-space: normal;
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

.toast-band {
  display: flex;
  flex-direction: column;
  gap: var(--space-16);
  max-height: var(--p, none);
}
.toast-band[data-overflow] {
  overflow-y: auto;
  overscroll-behavior: contain;
  pointer-events: auto;
}
.toast-probe {
  height: 0;
  overflow: hidden;
  visibility: hidden;
}

.empty {
  text-align: center;
}
.empty > .empty-title {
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
.empty > .steps[data-layout="row"] {
  flex-wrap: nowrap;
}
.empty > .steps[data-layout="row"] > li {
  flex: none;
  white-space: nowrap;
}
.empty > .steps[data-layout="column"] {
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: flex-start;
  width: fit-content;
  max-width: 100%;
  margin-inline: auto;
}
.empty > .steps > li {
  display: flex;
  align-items: flex-start;
  gap: var(--space-6);
  min-width: 0;
  text-align: start;
  counter-increment: step;
}
.empty > .steps > li::before {
  content: counter(step);
  flex: none;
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
.urlbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gap-sibling);
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gap-sibling);
  min-height: var(--row-h);
  padding: var(--space-6) var(--space-12);
}

.field-line {
  display: flex;
  flex: 1 1 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gap-sibling);
  min-width: 0;
}
.field-line-input {
  display: flex;
  flex: 1 1 calc(var(--text-body) * 15);
  min-width: 0;
}
.field-line-actions {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gap-sibling);
  max-width: 100%;
}

.app-name-box {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  container: app-name / inline-size;
}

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
  .btn-primary,
  .btn-primary:not([disabled], [aria-disabled="true"]):active,
  .btn-primary[aria-busy="true"][aria-disabled="true"],
  .btn[aria-pressed="true"],
  .btn[aria-pressed="true"]:not([disabled], [aria-disabled="true"]):hover,
  .btn[aria-pressed="true"]:not([disabled], [aria-disabled="true"]):active {
    background: Highlight;
    color: HighlightText;
  }
  .btn-primary[aria-disabled="true"]:not([aria-busy="true"]) {
    background: Canvas;
    border-color: GrayText;
    color: GrayText;
  }
  .btn[disabled],
  .btn[aria-disabled="true"]:not([aria-busy="true"]),
  .icon-btn[disabled],
  .icon-btn[aria-disabled="true"] {
    border-color: GrayText;
  }
  .btn[disabled],
  .btn[aria-disabled="true"],
  .btn.btn-ghost:is([disabled], [aria-disabled="true"]):not([aria-busy="true"]),
  .icon-btn[disabled],
  .icon-btn[aria-disabled="true"],
  .field[disabled],
  .field-wrap > input:disabled,
  .select[disabled],
  .menu-item[aria-disabled="true"],
  .choice:has(input:disabled) {
    color: GrayText;
  }
  .field[disabled],
  .field-wrap:has(> input:disabled),
  .select[disabled] {
    border-color: GrayText;
  }
  .field[aria-invalid="true"],
  .field-wrap:has(input[aria-invalid="true"]),
  .select[aria-invalid="true"] {
    border-width: 2px;
    border-color: CanvasText;
  }
  .field[aria-invalid="true"] {
    padding-inline: calc(var(--space-8) - 1px);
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
  .disclosure > summary,
  .disclosure-toggle {
    color: ButtonText;
  }
  .notice > .icon {
    color: inherit;
  }
  .checkbox > input {
    border-color: CanvasText;
    background: Canvas;
  }
  .checkbox > input:checked {
    border-color: Highlight;
    background: Highlight;
  }
  .checkbox > input:checked::after {
    border-color: HighlightText;
  }
  .empty > .steps > li::before {
    border: 1px solid CanvasText;
  }
  .disclosure > summary .icon,
  .disclosure-row > summary .icon,
  .select-wrap > .icon,
  .menu-item > .icon,
  .btn-ghost .icon {
    color: inherit;
  }
}

/* [site] worker/src/http/site.css */

*,
*::before,
*::after {
  box-sizing: border-box;
}

html {
  font-size: 16px;
  word-break: keep-all;
  overflow-wrap: anywhere;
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
body.web {
  background: var(--surface);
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
h1.hero,
.page-band h1 {
  font-size: var(--text-hero);
  line-height: var(--leading-hero);
}

:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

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
summary {
  min-height: var(--hit-min);
}

body.web .btn,
body.web .disclosure > summary .icon {
  transition: none;
}

.num {
  font-variant-numeric: tabular-nums;
}
.selectable {
  -webkit-user-select: text;
  user-select: text;
  cursor: text;
}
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
.lead {
  font-size: var(--text-lead);
  line-height: var(--leading-lead);
}
.mono,
code {
  font-family: var(--font-mono);
  font-size: var(--text-caption);
  word-break: normal;
}
.tok {
  white-space: nowrap;
}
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

.frame {
  max-width: var(--doc-shell-max);
  margin-inline: auto;
  padding-inline: var(--edge);
}
@media (min-width: 768px) and (max-width: 1199px) {
  .frame {
    padding-inline: var(--space-32);
  }
  .skip:focus {
    left: var(--space-32);
  }
}

.site-header {
  position: relative;
  background: var(--surface);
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
  font-size: var(--text-title);
  line-height: var(--leading-title);
  font-weight: var(--weight-strong);
  text-decoration: none;
}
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
.site-nav a[aria-current="page"],
.site-nav a[aria-current="true"] {
  font-weight: var(--weight-strong);
  border-bottom: 2px solid var(--fg);
}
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
  background: var(--surface);
  border-top: 1px solid var(--separator);
  color: var(--fg-muted);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.site-footer > .frame {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-8) var(--space-32);
  padding-block: var(--space-32);
}
.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-24);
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

main[data-scale="reading"],
nav[data-scale="reading"] {
  font-size: var(--text-body);
  line-height: var(--leading-body);
}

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
.prose {
  max-width: var(--reading-max);
}
.prose > * + * {
  margin-top: var(--space-16);
}

.page-ui {
  padding-top: var(--space-32);
  padding-bottom: var(--space-48);
}
.page-ui :is(p, form, ul:not([class])) {
  max-width: var(--reading-max);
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
.page-ui > section + section {
  margin-top: var(--space-48);
  padding-top: var(--space-32);
  border-top: 1px solid var(--separator);
}
.page-ui section > * + * {
  margin-top: var(--space-12);
}
.page-ui > section:has(+ section) > .scroll:last-child > table > tbody > tr:last-child,
.page-ui > section:has(+ section) > .scroll:last-child > table > tbody > tr:last-child > :is(th, td),
.page-ui > section:has(+ section) > table:last-child > tbody > tr:last-child,
.page-ui > section:has(+ section) > table:last-child > tbody > tr:last-child > :is(th, td) {
  border-bottom: 0;
}
:is(.page-ui, .page-status, .doc-main) > section:has(> .notice):first-child + * {
  margin-top: var(--space-24);
}
.page-ui ul:not([class]) > li + li {
  margin-top: var(--space-4);
}
.page-ui section > h3 {
  margin-top: var(--space-24);
}
.page-ui > .toc {
  width: fit-content;
  min-width: var(--docs-toc-w);
}
.page-ui .stat {
  font-weight: var(--weight-strong);
}
.page-ui .stat + .meta {
  margin-top: var(--space-4);
}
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
.account-bar h1 + .meta .badge {
  margin-inline-start: var(--space-8);
}
.item-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--space-96) * 4)), 1fr));
  gap: var(--space-12);
  padding: 0;
  list-style: none;
}
.item-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-12) var(--space-16);
  padding: var(--space-20) var(--space-24);
  background: var(--bg);
  border-radius: var(--radius-overlay);
}
.item-card > form,
.item-card > form > .btn {
  margin: 0;
}
.item-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.item-icon {
  display: grid;
  place-items: center;
  width: var(--space-40);
  height: var(--space-40);
  color: var(--accent-ink);
  background: var(--accent-soft);
  border-radius: var(--radius-overlay);
}
.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(calc(var(--space-96) + var(--space-40)), 1fr));
  gap: var(--space-12);
  padding: 0;
  list-style: none;
}
.stats a:not(.btn) {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-end;
  width: 100%;
  min-height: var(--space-96);
  padding: var(--space-16) var(--space-20);
  color: var(--fg);
  text-decoration: none;
  background: var(--bg);
  border-radius: var(--radius-overlay);
}
.stats a:hover {
  background: var(--accent-soft);
}
.stats strong {
  font-size: var(--text-section);
  line-height: var(--leading-section);
}
.stats span {
  color: var(--fg-muted);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.disclosure > summary > h2 {
  display: inline;
}
.caption-note {
  color: var(--fg-muted);
  font-weight: var(--weight-regular);
}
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
.field.field-num {
  width: auto;
  max-width: calc(var(--space-96) + var(--space-24));
}
.cell-note {
  display: inline-block;
  min-width: calc(var(--space-96) + var(--space-16));
}
td .id-line,
th .id-line {
  white-space: nowrap;
  overflow-wrap: normal;
}
td .cell-who {
  white-space: nowrap;
}
.id-clip {
  display: inline-block;
  max-width: calc(var(--space-96) + var(--space-48));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}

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
.terms-check {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-16);
  min-height: var(--hit-min);
}
.terms-check + .terms-check,
.terms-check + .meta {
  margin-top: var(--space-8);
}
.terms-check > a {
  flex: none;
}
body:has(.auth-card) {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}
.page-status:has(> .auth-card) {
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  justify-content: center;
}
.page-status > .auth-card {
  width: 100%;
  max-width: calc(var(--space-96) * 4 + var(--space-16));
  padding: var(--space-40) var(--space-32);
}
.auth-card > h1 {
  font-size: var(--text-display);
  line-height: var(--leading-display);
}
.auth-card > h1,
.auth-card > p {
  text-align: center;
  word-break: keep-all;
}
.auth-card > .auth-note {
  text-align: start;
}
.auth-card > h1 + p {
  margin-top: var(--space-12);
}
.auth-lead {
  color: var(--fg-muted);
}
.auth-card .actions,
.auth-card .actions > form {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: var(--space-8);
  width: 100%;
}
.auth-card form > .actions {
  margin-top: var(--space-24);
}
.auth-card .actions .btn {
  width: 100%;
  min-height: calc(var(--space-40) + var(--space-4));
}
.auth-card .terms-check {
  align-items: stretch;
  gap: var(--space-8);
  min-height: calc(var(--space-40) + var(--space-4));
  margin-top: 0;
}
.auth-card .terms-check > .checkbox {
  flex: 1;
  align-items: center;
}
.auth-card .terms-check > a {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: calc(var(--space-40) + var(--space-4));
}
.auth-card .disclosure > summary {
  min-height: calc(var(--space-40) + var(--space-4));
}
.auth-card > .privacy-link a {
  display: inline-block;
  min-height: var(--hit-min);
}
.status-card .disclosure-panel > * + * {
  margin-top: var(--space-12);
}
.status-card > .actions {
  margin-top: var(--space-24);
}
.status-card > h2 {
  margin-top: var(--space-32);
  font-size: var(--text-sub);
  line-height: var(--leading-sub);
}
.privacy-link a:not(.btn) {
  color: var(--fg-muted);
}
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

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-12) var(--space-24);
}
.page-band h1.jumbo {
  font-size: var(--text-jumbo);
  line-height: var(--leading-jumbo);
}
.home-hero > .frame {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-block-start: var(--space-64);
  text-align: center;
}
.home-hero .lead {
  margin-top: var(--space-20);
  color: var(--fg-muted);
}
.home-hero .hero-actions {
  justify-content: center;
  margin-top: var(--space-32);
}
.home-hero .meta {
  margin-top: var(--space-16);
}
.home-hero .mobile-card,
.home-hero .notice {
  margin-top: var(--space-24);
  text-align: start;
}
.home-hero .shot {
  width: 100%;
  max-width: none;
  margin-top: var(--space-64);
}
.home-hero .shot figcaption,
.tile .shot figcaption {
  position: absolute;
  width: var(--space-2);
  height: var(--space-2);
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.shot-stage > .stage {
  display: flex;
  justify-content: safe center;
  padding-block: var(--space-64);
  overflow: hidden;
  background: var(--accent-soft);
  border-radius: var(--radius-panel);
}
.shot-stage .win {
  flex: none;
  height: fit-content;
  overflow: hidden;
  text-align: start;
  background: var(--surface);
  border-radius: var(--radius-overlay);
  box-shadow: var(--shadow-dialog);
}
.shot-clip img {
  display: block;
  max-width: none;
  height: auto;
}
.home-features {
  padding-block: var(--space-96);
}
.tiles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-24);
  padding: 0;
  list-style: none;
}
.tile {
  position: relative;
  display: flex;
  flex-direction: column;
  padding-block: var(--space-40);
  padding-inline-start: var(--space-40);
  overflow: hidden;
  background: var(--bg);
  border-radius: var(--radius-panel);
}
.tile h3 {
  font-size: var(--text-section);
  line-height: var(--leading-section);
}
.tile p {
  margin-top: var(--space-8);
  padding-inline-end: var(--space-40);
  color: var(--fg-muted);
}
.tile > .shot {
  max-width: none;
  margin-top: auto;
  padding-top: var(--space-32);
}
.tile .shot-clip {
  width: fit-content;
  overflow: hidden;
  border-radius: var(--radius-overlay);
  box-shadow: var(--shadow-menu);
}
.cards-note {
  margin-top: var(--space-24);
}
.tile-wide {
  grid-column: 1 / -1;
}
@media (min-width: 960px) {
  .tile-wide {
    display: grid;
    grid-template-columns: minmax(0, 1fr) calc(var(--space-96) * 7 + var(--space-48));
    align-items: center;
  }
  .tile-wide > .shot {
    margin-top: 0;
    padding-top: 0;
  }
}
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
.mobile-card > .mobile-title > .icon {
  margin-top: var(--space-4);
}
.notice-band {
  padding-block: var(--space-12);
  background: var(--bg);
  border-bottom: 1px solid var(--separator);
}
.notice-band .frame > * + * {
  margin-top: var(--space-8);
}

.shot {
  max-width: var(--content-max);
  container-type: inline-size;
}
.shot-scroll {
  width: fit-content;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  border: 1px solid var(--frame-edge);
  border-radius: var(--radius-group);
}
.shot-end .shot-scroll {
  direction: rtl;
}
.shot-scroll picture {
  display: block;
}
.shot-scroll img,
.shot-scroll video {
  display: block;
  max-width: none;
  height: auto;
}
.shot figcaption {
  margin-top: var(--space-12);
  color: var(--fg-muted);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.shot-hint {
  display: none;
}
@container (max-width: 703px) {
  .shot-hint {
    display: block;
    margin-top: var(--space-4);
  }
}
.shot-small .shot-hint {
  display: none;
}
@media (max-width: 599px) {
  .shot-phone .shot-hint {
    display: none;
  }
  .shot-phone video {
    width: calc(var(--space-96) * 3 + var(--space-24) + var(--space-4));
    aspect-ratio: 316 / 620;
  }
}
@container (max-width: 317px) {
  .shot-phone .shot-hint {
    display: block;
  }
}
.doc-main > section {
  max-width: none;
}
.doc-main > section > * {
  max-width: var(--reading-max);
}
.doc-main figure.shot {
  max-width: var(--content-max);
}
.grid-feature {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--feature-min)), 1fr));
  gap: var(--space-48) var(--space-40);
}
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
.feature {
  padding-top: var(--space-16);
  border-top: 1px solid var(--separator);
}
.feature > * + * {
  margin-top: var(--space-8);
}
.os-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--card-min)), 1fr));
  gap: var(--space-24);
  padding: 0;
  list-style: none;
}
.os-card {
  display: flex;
  flex-direction: column;
  padding: var(--space-32);
  background: var(--bg);
  border-radius: var(--radius-panel);
}
.os-card h3 {
  font-size: var(--text-lead);
  line-height: var(--leading-lead);
}
.os-card > .actions {
  margin-top: var(--space-24);
}
.os-card > .card-link {
  margin-top: auto;
  padding-top: var(--space-16);
}
.os-card .badge {
  margin-inline-start: var(--space-8);
  vertical-align: middle;
}
.cards-note + .disclosure {
  margin-top: var(--space-48);
}

.btn-sm,
td .btn {
  font-size: var(--text-small);
  line-height: var(--leading-small);
}

.btn.btn-xl {
  min-height: var(--control-h-xl);
  padding-inline: var(--space-24);
  font-size: var(--text-title);
  font-weight: var(--weight-strong);
}

.doc-layout {
  padding-top: var(--space-32);
  padding-bottom: var(--space-64);
}
body.doc-shell {
  background: var(--surface);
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
.toc a {
  word-break: keep-all;
  scroll-margin-block: var(--space-8);
}
.toc-back {
  font-size: var(--text-small);
  line-height: var(--leading-small);
}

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
.doc-main :is(p, li, dd) > code {
  font-size: var(--text-small);
}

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

.notice:is(.notice-inline, .notice-banner) > .icon {
  margin-top: calc((1lh - var(--icon-md)) / 2);
}
main[data-scale="reading"] .notice {
  padding: var(--space-12) var(--space-16);
  border-radius: var(--radius-group);
  line-height: var(--leading-body);
}
.callout-warning {
  background: var(--warning-soft);
}

.faq-item {
  padding-top: var(--space-24);
  border-top: 1px solid var(--separator);
}
.faq-item > * + * {
  margin-top: var(--space-8);
}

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

.cta > * + * {
  margin-top: var(--space-12);
}

.scroll {
  overflow-x: auto;
  padding: var(--space-4);
  margin-inline: calc(-1 * var(--space-4));
  margin-bottom: calc(-1 * var(--space-4));
  position: relative;
}
.scroll + .scroll {
  margin-top: var(--space-24);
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
main[data-scale="reading"] :is(p, ul, ol) + :is(.scroll, table) {
  margin-top: var(--space-20);
}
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
  overflow-wrap: normal;
}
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
.when {
  white-space: nowrap;
}
td .mono,
th .mono {
  word-break: normal;
  overflow-wrap: anywhere;
}
th.cell-action,
td.cell-action {
  width: 1%;
  white-space: nowrap;
  text-align: end;
}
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
table code {
  overflow-wrap: anywhere;
}
td:has(> .when),
th:has(> .when) {
  white-space: nowrap;
}
table:has(> caption#tbl-denied) td:has(> .when),
table:has(> caption#tbl-sessions) td:has(> .when),
table:has(> caption#tbl-allow) td:has(> .when) {
  white-space: normal;
}
table:has(> caption#tbl-sessions) th.num {
  white-space: normal;
  word-break: keep-all;
}
table:has(> caption#tbl-allow) th[scope="col"] {
  white-space: normal;
  word-break: keep-all;
}
table:has(th[scope="row"] > kbd:only-child) th[scope="row"] {
  width: 1%;
  white-space: nowrap;
}
kbd.kbd {
  border: 1px solid var(--border-strong);
  color: var(--fg);
  font-family: var(--font-mono);
}
td .actions {
  flex-wrap: nowrap;
  gap: var(--space-8);
}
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
.doc-main th[scope="row"] {
  white-space: normal;
}
.toc-legal ul {
  column-count: 2;
  column-gap: var(--space-24);
}
.toc-legal li {
  break-inside: avoid;
}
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

.steps {
  padding-inline-start: var(--space-20);
}
.steps > li + li {
  margin-top: var(--space-6);
}
.steps > li > pre {
  margin-top: var(--space-8);
}

li > ul,
li > ol {
  margin-top: var(--space-6);
  padding-inline-start: var(--space-20);
}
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
  .page-ui table.stack > tbody > tr > td[data-label]:not([data-label=""]) {
    position: relative;
    padding-inline-start: calc(var(--space-96) + var(--space-12));
  }
  .page-ui table.stack > tbody > tr > td[data-label]:not([data-label=""])::before {
    content: attr(data-label);
    content: attr(data-label) / "";
    position: absolute;
    inset-inline-start: 0;
    width: calc(var(--space-96) + var(--space-8));
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: inherit;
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
  .page-ui table.stack td .btn {
    min-height: var(--control-h-lg);
    font-size: var(--text-body);
    line-height: var(--leading-body);
  }
  .page-ui table.stack td .actions-split {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-8);
  }
  .page-ui table.stack td .actions-split > :first-child:not(:only-child) {
    grid-column: 1 / -1;
    margin-bottom: var(--space-16);
  }
  .page-ui table.stack td .actions-split > :only-child {
    grid-column: 1 / -1;
  }
  .page-ui table.stack td .actions-split .btn,
  .page-ui table.stack td .actions-split > form {
    width: 100%;
  }
}

@media (min-width: 960px) {
  .doc-shell .doc-layout {
    display: grid;
    grid-template-columns: var(--docs-nav-w) minmax(0, 1fr);
    gap: var(--space-40);
  }
  .doc-shell .docs-nav {
    display: block;
    padding-inline-end: var(--space-8);
    border-inline-end: 1px solid var(--separator);
  }
  .doc-shell .doc-layout.doc-solo {
    display: block;
  }
  .doc-shell .doc-main > .doc-cards {
    max-width: none;
  }
}

@media (min-width: 1200px) {
  .doc-shell .doc-main:not(:has(figure.shot)):not(:has(> .doc-cards)) {
    display: grid;
    grid-template-columns: minmax(0, var(--reading-max)) var(--docs-toc-w);
    column-gap: var(--space-40);
    align-content: start;
  }
  .doc-shell .doc-main:not(:has(figure.shot)):not(:has(> .doc-cards)) > * {
    grid-column: 1;
  }
  .doc-shell .doc-main > .toc-legal ul {
    column-count: 1;
  }
  .doc-shell .doc-main:not(:has(figure.shot)) .toc-back {
    display: none;
  }
  .doc-shell .doc-main:not(:has(figure.shot)) > .toc {
    grid-column: 2;
    grid-row: 1 / span 99;
    align-self: start;
    position: sticky;
    top: var(--space-24);
    margin-top: 0;
    max-height: calc(100dvh - 2 * var(--space-24));
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-4);
    margin-inline: calc(-1 * var(--space-4));
    scroll-padding-block: var(--space-8);
    background: none;
    border: 0;
  }
  .doc-shell .doc-main > .toc > .toc-title,
  .doc-shell .doc-main > .toc > ul,
  .doc-shell .doc-main > .toc > .help-toc-groups {
    padding-inline-start: var(--space-16);
    border-inline-start: 1px solid var(--separator);
  }
  .doc-shell .doc-main > .toc > ul,
  .doc-shell .doc-main > .toc > .help-toc-groups {
    margin-top: 0;
    padding-top: var(--space-8);
  }
  .doc-shell .doc-main > .toc .toc-title {
    color: var(--fg-muted);
  }
  .doc-shell .doc-main > .toc a {
    color: var(--fg-muted);
    text-decoration: none;
  }
  .doc-shell .doc-main > .toc a:hover {
    color: var(--fg);
    text-decoration: underline;
  }
  .doc-shell .doc-main > .doc-cards {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .doc-shell .doc-main > .doc-cards-start {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.docs-nav-group {
  margin-top: var(--space-24);
  color: var(--fg-muted);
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

@media (max-width: 599px) {
  .page-ui .field,
  .page-ui .btn {
    min-height: var(--control-h-lg);
  }
  .page-ui .btn {
    font-size: var(--text-body);
    line-height: var(--leading-body);
  }
  table.pairs th[scope="row"] {
    min-width: calc(var(--label-w) + var(--space-16));
    word-break: keep-all;
  }
  .doc-main:has(> .legal-summary) table.pairs td,
  table.pairs td {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .site-nav {
    margin-inline-start: 0;
    width: 100%;
  }
  .site-header > .frame {
    padding-top: var(--space-8);
  }
  .site-user {
    display: none;
  }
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
  th .id-line,
  td .cell-who {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .scroll:has(> table.stack) {
    overflow: visible;
  }
  .page-ui .form-inline > .actions {
    flex-direction: row;
  }
  .page-ui .form-inline > .actions > .btn {
    width: auto;
  }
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
  table.stack > tbody > tr > td[data-label]:not([data-label=""]) {
    position: relative;
    padding-inline-start: calc(var(--space-96) + var(--space-12));
  }
  table.stack > tbody > tr > td[data-label]:not([data-label=""])::before {
    content: attr(data-label);
    content: attr(data-label) / "";
    position: absolute;
    inset-inline-start: 0;
    width: calc(var(--space-96) + var(--space-8));
    color: var(--fg-muted);
    font-size: var(--text-caption);
    line-height: inherit;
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
  table.stack td .actions-split {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-8);
  }
  table.stack td .actions-split > :first-child:not(:only-child) {
    grid-column: 1 / -1;
    margin-bottom: var(--space-16);
  }
  table.stack td .actions-split > :only-child {
    grid-column: 1 / -1;
  }
  table.stack td .actions-split .btn,
  table.stack td .actions-split > form {
    width: 100%;
  }
  .btn-lg,
  .btn-xl {
    width: 100%;
  }
  td .btn,
  .btn-sm {
    min-height: var(--control-h-lg);
    font-size: var(--text-body);
    line-height: var(--leading-body);
  }
  .actions > form:has(> .btn-lg, > .btn-xl) {
    width: 100%;
  }
  .home-hero > .frame {
    padding-block-start: var(--space-40);
  }
  .home-hero .hero-actions {
    width: 100%;
  }
  .home-hero .shot {
    margin-top: var(--space-40);
  }
  .shot-stage > .stage {
    padding-block: var(--space-24);
    padding-inline-start: var(--space-24);
  }
  .home-features {
    padding-block: var(--space-24) var(--space-64);
  }
  .tiles {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-16);
  }
  .tile {
    padding-block: var(--space-24);
    padding-inline-start: var(--space-24);
  }
  .tile p {
    padding-inline-end: var(--space-24);
  }
  .status-card {
    padding: var(--space-20);
  }
  .page-status > .auth-card {
    padding: var(--space-32) var(--space-20);
  }
  .auth-card > h1 {
    font-size: var(--text-section);
    line-height: var(--leading-section);
  }
}

@media (min-width: 1200px) {
  .page-ui:has(> .toc) {
    display: grid;
    grid-template-columns: minmax(0, var(--content-max)) var(--docs-toc-w);
    column-gap: var(--space-40);
    align-content: start;
  }
  .page-ui:has(> .toc) > * {
    grid-column: 1;
  }
  .page-ui:has(> .toc) > .toc {
    grid-column: 2;
    grid-row: 1 / span 99;
    align-self: start;
    position: sticky;
    top: var(--space-24);
    width: auto;
    min-width: 0;
    margin-top: 0;
    max-height: calc(100dvh - 2 * var(--space-24));
    overflow-y: auto;
    overscroll-behavior: contain;
    scroll-padding-block: var(--space-8);
  }
}

@media (forced-colors: active) {
  .skip,
  pre,
  .status-card,
  .os-card,
  .toc,
  .pager a:not(.btn),
  .shot-scroll {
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
  .shot-stage > .stage,
  .shot-soft > .soft {
    border: 1px solid CanvasText;
  }
  .shot-stage .win {
    border: 1px solid CanvasText;
  }
  .notice-band,
  table.stack > tbody > tr,
  .status-aside {
    border-color: CanvasText;
  }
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
  .status > .icon,
  .status-warning > .icon,
  .status-danger > .icon,
  .status-muted > .icon {
    color: CanvasText;
  }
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

.license-text {
  max-width: var(--reading-max);
}
.license-text > * + * {
  margin-top: var(--space-12);
}
.license-text > h3 {
  margin-top: var(--space-24);
}
.license-text > h4 {
  margin-top: var(--space-24);
  font-size: var(--text-body);
  line-height: var(--leading-body);
  font-weight: var(--weight-strong);
}
.doc-cards > li {
  position: relative;
  padding: var(--space-20) var(--space-24);
  background: var(--bg);
  border: 0;
  border-radius: var(--radius-overlay);
}
.doc-cards > li:hover {
  background: var(--accent-soft);
}
.doc-cards > li > div > * + * {
  margin-top: var(--space-4);
}
.doc-cards h3 a {
  display: block;
  padding-block: var(--space-4);
  margin-block: calc(-1 * var(--space-4));
  color: var(--fg);
  text-decoration: none;
}
.doc-cards h3 a:hover {
  text-decoration: underline;
}
.doc-cards h3 a::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
}
.doc-cards p {
  color: var(--fg-muted);
}
.doc-cards-start > li {
  display: flex;
  align-items: center;
  gap: var(--space-20);
  padding: var(--space-24);
}
.doc-card-art {
  flex: none;
  display: grid;
  place-items: center;
  width: var(--space-64);
  height: var(--space-64);
  background: var(--accent-soft);
  color: var(--accent-ink);
  border-radius: var(--radius-group);
}
.doc-card-art .icon {
  width: var(--space-32);
  height: var(--space-32);
}
.doc-cards h3 {
  font-size: var(--text-title);
  line-height: var(--leading-title);
}
`;
export const SITE_CSS_HASH = "444184bd7f7f17c7";
