// 마크다운 원천(help/*.md·site/docs/*.md·site/legal/*.md)의 생성 데이터 타입과 렌더러(ADR-0039).
// 원천 문법·검사는 scripts/design/markdown.mjs, 생성은 worker-gen(help·docs·legal)이 맡는다. 생성 모듈은 이 파일의 타입으로 선언돼
// tsc가 블록 모양·상수 이름·그림 이름(AssetName)을 다시 본다. 모든 글자는 HTML 태그드 템플릿이 이스케이프한다(이스케이프 없는 삽입 없음).
// 숫자 상수({{이름}})는 저장소 상수에서 계산한다: 처리방침의 보관 기간과 코드가 어긋나지 않는다(vitest가 화면 숫자 = 상수를 본다).
// 이 모듈은 라우터·핸들러·DO 저장소 클래스를 값으로 가져오지 않는다(상수만, 계약 §2.1).
import { html, type SafeHtml } from "../core/html";
import { FLASH_MAX_AGE, FLOW_MAX_AGE, SESSION_MAX_AGE } from "../core/cookies";
import { ERASE_CODE_PERIOD_MS } from "../core/erase-code";
import { CRASH_KEEP_DAYS, CRASH_ROW_CAP } from "../core/crash";
import { ALLOWLIST_IDLE_MS, AUDIT_CAP, AUDIT_KEEP_MS, AUTO_ALLOW_DEFAULT_CAP, DENIED_CAP, DENIED_KEEP_MS, NOTE_MAX } from "../store/allowlist";
import { DELEGATIONS_MAX, EDITORS_MAX, INVITE_CLAIMED_KEEP_MS, INVITE_TTL_MS, REVOKED_DELEGATION_KEEP_MS } from "../store/delegation";
import { FLOW_DONE_TTL_MS, FLOW_TTL_MS, START_WINDOW_MS } from "../store/flows";
import { ACCESS_TTL_MS, REFRESH_TTL_MS, SESSION_MAX_MS, WEB_TTL_MS } from "../store/sessions";
import { REVOKED_KEEP_MS, SWEEP_DELAY_MS, SWEEP_INTERVAL_MS } from "../store/sweep";
import { type AssetName, assetPath } from "./assets";
import { COPY } from "./copy";
import { icon } from "./icon";
import { clipFigure, shotFigure, shotOf } from "./shot";
import { dataTable } from "./ui";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** 앱에 들어간 그 밖의 오픈소스 고지 한 묶음(scripts/design/third-party.mjs 생성물, 라이선스 원문이 같은 패키지끼리) */
export interface ThirdPartyGroup {
  /** 원문에서 알아본 라이선스 이름(MIT·Apache-2.0 등). 설명문·합친 고지면 null */
  readonly label: string | null;
  /** 묶음 안 패키지들이 밝힌 SPDX 식 */
  readonly licenses: readonly string[];
  /** 저작권 줄을 뺀 원문 */
  readonly body: string;
  /** 패키지마다 이름·버전·저작권 줄. synthesized는 패키지에 라이선스 파일이 없어 표준 원문을 실었다는 표시 */
  readonly packages: readonly { readonly name: string; readonly version: string; readonly copyright: readonly string[]; readonly synthesized: boolean }[];
}

/** {{이름}} 상수. 이름 목록은 markdown.mjs CONST_NAMES와 같다(생성 모듈의 k가 이 유니온이라 tsc가 맞춘다) */
export type ConstName =
  | "WEB_SESSION_HOURS"
  | "APP_IDLE_DAYS"
  | "APP_MAX_DAYS"
  | "REVOKED_KEEP_DAYS"
  | "DENIED_KEEP_DAYS"
  | "DENIED_CAP"
  | "AUDIT_CAP"
  | "AUDIT_KEEP_DAYS"
  | "ALLOWLIST_IDLE_DAYS"
  | "AUTO_ALLOW_DEFAULT"
  | "FLOW_TTL_MINUTES"
  | "DELEGATION_KEEP_DAYS"
  | "INVITE_CLAIM_DAYS"
  | "INVITE_DAYS"
  | "APP_ACCESS_HOURS"
  | "FLOW_DONE_MINUTES"
  | "START_WINDOW_MINUTES"
  | "SWEEP_DELAY_MINUTES"
  | "SWEEP_INTERVAL_HOURS"
  | "NOTE_MAX"
  | "COOKIE_SESSION_HOURS"
  | "COOKIE_FLOW_MINUTES"
  | "COOKIE_FLASH_SECONDS"
  | "EDITORS_MAX"
  | "DELEGATIONS_MAX"
  | "ERASE_CODE_DAYS"
  | "ERASE_CODE_MAX_DAYS"
  | "CRASH_KEEP_DAYS"
  | "CRASH_ROW_CAP";

export const CONSTS: Readonly<Record<ConstName, number>> = {
  WEB_SESSION_HOURS: WEB_TTL_MS / HOUR_MS,
  APP_IDLE_DAYS: REFRESH_TTL_MS / DAY_MS,
  APP_MAX_DAYS: SESSION_MAX_MS / DAY_MS,
  REVOKED_KEEP_DAYS: REVOKED_KEEP_MS / DAY_MS,
  DENIED_KEEP_DAYS: DENIED_KEEP_MS / DAY_MS,
  DENIED_CAP,
  AUDIT_CAP,
  AUDIT_KEEP_DAYS: AUDIT_KEEP_MS / DAY_MS,
  ALLOWLIST_IDLE_DAYS: ALLOWLIST_IDLE_MS / DAY_MS,
  AUTO_ALLOW_DEFAULT: AUTO_ALLOW_DEFAULT_CAP,
  FLOW_TTL_MINUTES: FLOW_TTL_MS / MINUTE_MS,
  DELEGATION_KEEP_DAYS: REVOKED_DELEGATION_KEEP_MS / DAY_MS,
  INVITE_CLAIM_DAYS: INVITE_CLAIMED_KEEP_MS / DAY_MS,
  INVITE_DAYS: INVITE_TTL_MS / DAY_MS,
  APP_ACCESS_HOURS: ACCESS_TTL_MS / HOUR_MS,
  FLOW_DONE_MINUTES: FLOW_DONE_TTL_MS / MINUTE_MS,
  START_WINDOW_MINUTES: START_WINDOW_MS / MINUTE_MS,
  SWEEP_DELAY_MINUTES: SWEEP_DELAY_MS / MINUTE_MS,
  SWEEP_INTERVAL_HOURS: SWEEP_INTERVAL_MS / HOUR_MS,
  NOTE_MAX,
  // 쿠키 Max-Age는 초 단위다(core/cookies.ts)
  COOKIE_SESSION_HOURS: SESSION_MAX_AGE / 3600,
  COOKIE_FLOW_MINUTES: FLOW_MAX_AGE / 60,
  COOKIE_FLASH_SECONDS: FLASH_MAX_AGE,
  EDITORS_MAX,
  DELEGATIONS_MAX,
  // 삭제 요청 확인 값: 기간 하나 단위로 바뀌고 다음 기간 끝까지 받는다(보인 때부터 한 기간 이상 두 기간 이내, core/erase-code.ts)
  ERASE_CODE_DAYS: ERASE_CODE_PERIOD_MS / DAY_MS,
  ERASE_CODE_MAX_DAYS: (2 * ERASE_CODE_PERIOD_MS) / DAY_MS,
  // 앱 오류 기록(크래시 보고) 보유 기간: 받은 날부터 이 일수 뒤 청소가 지운다(core/crash.ts, DC-F2.7)
  CRASH_KEEP_DAYS,
  // 앱 오류 기록 표 전체 행 상한: 넘으면 보유 기간 전이라도 오래된 행부터 지운다(core/crash.ts, DC-F2.7)
  CRASH_ROW_CAP,
};

/** 인라인: 글자 · 굵게 · 코드 · 링크(사이트 경로·#앵커·mailto, 생성기가 확인) · 상수 */
export type Inline =
  | string
  | { readonly b: string }
  | { readonly code: string }
  /** 키보드 키(원천의 [[Ctrl+Enter]]) */
  | { readonly kbd: string }
  | { readonly a: string; readonly href: string }
  | { readonly k: ConstName };

export interface ListItem {
  readonly c: readonly Inline[];
  /** 하위 목록. ko는 ‘가. 나.’ 표지 목록이다 */
  readonly sub?: { readonly kind: "ul" | "ol" | "ko"; readonly items: readonly (readonly Inline[])[] };
  /** 항목 안 코드 블록(원천의 세 칸 들여 쓴 ```). 그 단계에서 실행할 명령 */
  readonly pre?: string;
}

export type Block =
  | { readonly t: "h2" | "h3"; readonly id: string; readonly text: string }
  /** meta: 옅은 작은 글(‘바뀐 점’의 날짜, 생성기가 만든다). 마크다운으로는 쓸 수 없다 */
  | { readonly t: "p"; readonly c: readonly Inline[]; readonly meta?: true }
  | { readonly t: "ul" | "ol"; readonly items: readonly ListItem[] }
  | { readonly t: "pre"; readonly text: string }
  | { readonly t: "table"; readonly caption: string; readonly head: readonly string[]; readonly rows: readonly (readonly (readonly Inline[])[])[] }
  /** 그림: alt가 빈 글자면 장식 그림(원천의 ‘(장식)’), w·h는 원본 픽셀(배치가 흔들리지 않게) */
  | { readonly t: "figure"; readonly name: AssetName; readonly alt: string; readonly caption: string | null; readonly w: number; readonly h: number }
  | { readonly t: "note"; readonly tone: "info" | "warning"; readonly ps: readonly (readonly Inline[])[] };

/** 문서·정책 한 장 */
export interface MdPage {
  readonly slug: string;
  readonly title: string;
  /** 요지 한 줄(문서는 늘 있다, OG description·목록 요지로도 쓴다) */
  readonly summary: string | null;
  /** YYYY-MM-DD */
  readonly updated: string | null;
  /** 정책 문서 시행일 YYYY-MM-DD */
  readonly effective: string | null;
  readonly related: readonly string[];
  /** 이용약관만(ADR-0802): 바로 앞 판의 시행일, 다시 동의가 필요한 판의 시행일들(이른 것부터), 마지막 동의 판에서 바뀐 요지 */
  readonly terms?: { readonly previous: string; readonly consent: readonly string[]; readonly change: string };
  readonly blocks: readonly Block[];
}

/** /help 주제 하나(id는 앱 HelpId 닫힌 집합, 영구) */
export interface HelpTopic {
  readonly id: string;
  readonly title: string;
  readonly blocks: readonly Block[];
}

/** 문서 목록 묶음(site/docs/index.json 순서) */
export interface DocsGroup {
  readonly title: string;
  readonly items: readonly { readonly href: string; readonly title: string; readonly summary: string | null }[];
}

/**
 * 낱말 잇기(U+2060)를 둔다(한국어 조판의 줄 머리 금지): 가운뎃점 앞뒤(‘처음·마지막’이 줄 머리에 ‘·’를 두고 갈라지지 않게),
 * 닫는 따옴표와 뒤에 붙은 조사 사이(‘도움말 보기’가 줄 머리에 ‘가’ 하나를 남기지 않게, 4회차)
 */
// 단추 이름([…])과 뒤 조사 사이도 잇는다: 좁은 화면에서 조사만 다음 줄 머리로 가지 않는다(사이트 개편 5회차 korean-particle-line-head)
export const keepJoins = (s: string): string => s.replaceAll("·", "\u2060·\u2060").replace(/([’\]])(?=[가-힣])/g, "$1\u2060");

/** 기호 키의 읽을 이름(화면에는 기호, 보조 기술에는 이름). 기호가 없는 키(Ctrl·I 등)는 글자 그대로 읽힌다 */
const KBD_NAMES: Readonly<Record<string, string>> = {
  "←": "왼쪽 화살표",
  "→": "오른쪽 화살표",
  "↑": "위쪽 화살표",
  "↓": "아래쪽 화살표",
  "⌘": "Command",
  "⌘↩": "Command+Return",
  "⌘L": "Command+L",
  "⌘V": "Command+V",
  "⌘Z": "Command+Z",
  "⌘,": "Command+,",
  "⌘F": "Command+F",
  "⌘R": "Command+R",
  "⌘[": "Command+왼쪽 대괄호",
  "⌘]": "Command+오른쪽 대괄호",
  "Alt+←": "Alt+왼쪽 화살표",
  "Alt+→": "Alt+오른쪽 화살표",
};

/**
 * 목차 항목 글자: 마지막 두 낱말 사이를 줄바꿈 없는 공백(U+00A0)으로 잇는다. 좁은 목차 칸에서 끝 한두 음절만 다음 줄로
 * 떨어지지 않는다(‘…창이 뜰 / 때’, 4회차). 요소로 감싸지 않는다(목차 링크는 inline-flex라 감싼 요소가 따로 선다). 낱말이 셋 미만이면 그대로다
 */
export function keepTail(text: string): string {
  const last = text.lastIndexOf(" ");
  if (last <= 0 || text.lastIndexOf(" ", last - 1) < 0) return text;
  return `${text.slice(0, last)}\u00a0${text.slice(last + 1)}`;
}

/** 글자 폭 어림(em): 한글·전각 1, 그 밖(라틴·숫자·기호) 0.55, 공백 0.3 */
const emOf = (s: string): number => [...s].reduce((n, c) => n + (c === " " || c === "\u00a0" ? 0.3 : /[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7a3\uff00-\uffef]/.test(c) ? 1 : 0.55), 0);
/** 목차 한 줄에 확실히 들어가는 폭(em). 가장 좁은 목차 칸(오른쪽 열 192 − 안쪽 8, 글자 14 ≈ 13em)보다 조금 작게 */
const TOC_LINE_EM = 12.5;

/**
 * 목차 링크 글자(5회차 toc-orphan-syllable-wrap): 두 줄이 될 만한 글자는 가운데에 가장 가까운 낱말 사이 한 곳에서만 줄이 바뀌게
 * 나머지 공백을 줄바꿈 없는 공백으로 바꾼다(CSS text-wrap은 DL8 금지라 글자로 고르게 나눈다). 양쪽 반이 모두 한 줄에 들어갈 때만 그렇게 하고,
 * 한 줄에 들어가면 그대로 두며(공백 하나도 바꾸지 않는다), 어느 쪽 반이 넘치면 keepTail로 돌아간다
 */
export function tocLabel(text: string): string {
  if (emOf(text) <= TOC_LINE_EM) return text;
  const spaces = [...text.matchAll(/ /g)].map((m) => m.index);
  const mid = emOf(text) / 2;
  const fits = spaces
    .map((i) => ({ i, a: emOf(text.slice(0, i)), b: emOf(text.slice(i + 1)) }))
    .filter((x) => x.a <= TOC_LINE_EM && x.b <= TOC_LINE_EM)
    .sort((x, y) => Math.abs(x.a - mid) - Math.abs(y.a - mid));
  const at = fits[0]?.i;
  if (at === undefined) return keepTail(text);
  const nb = (s: string) => s.replaceAll(" ", "\u00a0");
  return `${nb(text.slice(0, at))} ${nb(text.slice(at + 1))}`;
}

export function renderInline(xs: readonly Inline[]): SafeHtml {
  return html`${xs.map((x) => {
    if (typeof x === "string") return keepJoins(x);
    if ("b" in x) return html`<strong>${x.b}</strong>`;
    if ("code" in x) return html`<code>${x.code}</code>`;
    if ("kbd" in x) {
      const name = KBD_NAMES[x.kbd];
      return name === undefined ? html`<kbd class="kbd">${x.kbd}</kbd>` : html`<kbd class="kbd"><span aria-hidden="true">${x.kbd}</span><span class="sr-only">${name}</span></kbd>`;
    }
    // 사이트 밖 주소(허용 목록, markdown.mjs EXTERNAL)는 출처를 넘기지 않는다
    if ("a" in x) return x.href.startsWith("https://") ? html`<a href="${x.href}" rel="noopener noreferrer">${x.a}</a>` : html`<a href="${x.href}">${x.a}</a>`;
    return html`<span class="num">${String(CONSTS[x.k])}</span>`;
  })}`;
}

/** 상수를 글자로 푼 평문(요지·제목 비교용) */
export function inlineText(xs: readonly Inline[]): string {
  return xs.map((x) => (typeof x === "string" ? x : "b" in x ? x.b : "code" in x ? x.code : "kbd" in x ? x.kbd : "a" in x ? x.a : String(CONSTS[x.k]))).join("");
}

function listItem(it: ListItem): SafeHtml {
  if (it.pre !== undefined) return html`<li>${renderInline(it.c)}<pre><code class="selectable">${preText(it.pre)}</code></pre></li>`;
  if (it.sub === undefined) return html`<li>${renderInline(it.c)}</li>`;
  const subs = it.sub.items.map((s) => html`<li>${renderInline(s)}</li>`);
  const sub = it.sub.kind === "ul" ? html`<ul>${subs}</ul>` : html`<ol${it.sub.kind === "ko" ? html` class="hangul"` : ""}>${subs}</ol>`;
  return html`<li>${renderInline(it.c)}${sub}</li>`;
}

/** 글 속 낱말을 링크로 바꾼다(낱말마다 처음 한 번). 글자는 원천 그대로다(링크 이름 = 목적지 제목) */
export function linkWords(text: string, links: readonly (readonly [string, string])[]): SafeHtml {
  const parts: (string | SafeHtml)[] = [];
  let rest = text;
  for (const [word, href] of links) {
    const i = rest.indexOf(word);
    if (i < 0) continue;
    parts.push(rest.slice(0, i), html`<a href="${href}">${word}</a>`);
    rest = rest.slice(i + word.length);
  }
  parts.push(rest);
  return html`${parts}`;
}

/** 제목과 표 이름이 같은 말인지: 제목의 낱말(조 번호 뺌)이 모두 표 이름에 있다(‘처리하는 항목’ ⊂ ‘처리하는 개인정보 항목’) */
export function sameTitle(heading: string, caption: string): boolean {
  const words = (s: string): string[] => s.replace(/^제\d+조\s*/, "").split(/[\s·]+/).filter((w) => w !== "");
  const h = words(heading);
  const c = caption.replace(/\s+/g, "");
  return h.length > 0 && h.every((w) => c.includes(w));
}

/**
 * 블록 목록 → HTML. idBase는 표 caption id(가로 스크롤 영역의 이름)의 접두다(페이지 안에서 겹치지 않게 장마다 다르게 준다).
 * h2·h3의 id는 원천의 {#id} 그대로다(영구 앵커). sectionEnd를 주면 h2 절이 끝날 때마다(다음 h2 앞과 맨 끝) 그것을 넣는다(목차 보기 링크).
 * hang이면 h2(조) 바로 다음의 번호 목록을 항(①②③)으로 그린다(약관, legal-hang-ho-numbering). 앞 문단 뒤에 오는 번호 목록은 호(1. 2.)다
 */
/** 코드 블록의 한 낱말을 안에서 끊지 않는 최대 길이(이보다 긴 낱말, 예를 들어 주소는 넘칠 때만 아무 곳에서나 끊는다) */
const TOKEN_KEEP_MAX = 24;
/**
 * 코드 블록 글자: 공백으로 나뉜 짧은 낱말을 span.tok(줄바꿈 없음)으로 감싼다. ‘--range’가 ‘--’ 뒤에서 갈려 ‘-- range’로 읽히지 않게 한다(4회차).
 * 복사되는 글자는 그대로다(요소만 더한다)
 */
function preText(text: string): SafeHtml {
  return html`${text.split(/(\s+)/).map((p) => (p !== "" && p.length <= TOKEN_KEEP_MAX && !/\s/.test(p) ? html`<span class="tok">${p}</span>` : p))}`;
}

export function renderBlocks(blocks: readonly Block[], idBase: string, opts: { readonly sectionEnd?: SafeHtml; readonly hang?: boolean } = {}): SafeHtml {
  const sectionEnd = opts.sectionEnd;
  let table = 0;
  let inSection = false;
  const body = blocks.map((b, i) => {
    switch (b.t) {
      case "h2": {
        const end = inSection && sectionEnd !== undefined ? sectionEnd : "";
        inSection = true;
        return html`${end}<h2 id="${b.id}">${b.text}</h2>`;
      }
      case "h3":
        return html`<h3 id="${b.id}">${b.text}</h3>`;
      case "p":
        return b.meta === true ? html`<p class="meta num">${renderInline(b.c)}</p>` : html`<p>${renderInline(b.c)}</p>`;
      case "ul":
        return html`<ul>${b.items.map(listItem)}</ul>`;
      case "ol":
        return opts.hang === true && blocks[i - 1]?.t === "h2" ? html`<ol class="hang">${b.items.map(listItem)}</ol>` : html`<ol class="steps">${b.items.map(listItem)}</ol>`;
      case "pre":
        return html`<pre><code class="selectable">${preText(b.text)}</code></pre>`;
      case "table": {
        table++;
        const rows = b.rows.map((r) => ({ head: renderInline(r[0] ?? []), cells: r.slice(1).map((c) => renderInline(c)) }));
        // 바로 앞 제목과 같은(한쪽이 다른 쪽을 품는) 표 이름은 보조 기술에만 둔다(제목이 두 번 보이지 않게). 행 머리 + 값 하나의 두 열 표는
        // 휴대폰 카드에서 값 앞 열 머리 글자를 생략한다(‘내용’ 같은 이름표가 소음이 되지 않게, 사이트 개편 3회차)
        const prev = blocks[i - 1];
        const hidden = (prev?.t === "h2" || prev?.t === "h3") && sameTitle(prev.text, b.caption);
        return dataTable({ id: `${idBase}-table-${table}`, caption: b.caption, head: b.head, rows, ...(hidden ? { captionHidden: true } : {}), ...(b.head.length === 2 ? { bare: true } : {}) });
      }
      case "figure": {
        const cap = b.caption === null ? "" : html`<figcaption>${b.caption}</figcaption>`;
        // 앱 화면 그림(라이트 판 이름)은 다크 판을 source로 붙인 picture를 스크롤 틀에 담는다(ADR-0040, shot.ts)
        if (b.name === "flow-light.mp4") return clipFigure({ alt: b.alt, caption: b.caption ?? "", w: b.w, h: b.h });
        const shot = shotOf(b.name);
        if (shot !== null) return shotFigure(shot, { alt: b.alt, caption: b.caption ?? "" });
        return html`<figure class="shot"><img src="${assetPath(b.name)}" alt="${b.alt}" width="${String(b.w)}" height="${String(b.h)}" loading="lazy">${cap}</figure>`;
      }
      case "note": {
        // 정적 콜아웃이라 라이브 영역 역할을 두지 않는다. 종류는 색만이 아니라 숨긴 글자로도 전한다
        const label = b.tone === "info" ? COPY.noteInfo : COPY.noteWarning;
        const ps = b.ps.map((p, i) => html`<p>${i === 0 ? html`<span class="sr-only">${label}: </span>` : ""}${renderInline(p)}</p>`);
        return html`<div class="notice notice-inline tone-${b.tone}${b.tone === "warning" ? " callout-warning" : ""}">${icon(b.tone === "info" ? "info" : "triangle-alert")}<div class="notice-text">${ps}</div></div>`;
      }
    }
  });
  return html`${body}${inSection && sectionEnd !== undefined ? sectionEnd : ""}`;
}
