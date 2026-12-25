// 페이지 부품(docs/design/system/web.md §7·§8, components.md §4 Worker 클래스 표). 순수 함수: 모든 출력은 HTML 태그드 템플릿을 거친다.
// 클래스는 design/ui.css의 것을 그대로 쓴다(웹 전용 클래스는 site.css). 스크립트·인라인 스타일 0개(CSP): 동작은 폼과 링크뿐이다.
import { html, type HtmlValue, type SafeHtml } from "../core/html";
import { COPY } from "./copy";
import { kstParts } from "./format";
import { icon, type WorkerIconName } from "./icon";

/** `<input type="hidden" name="csrf" value="…">`. 글자 그대로의 모양이 e2e 정규식 계약이다(name="csrf" value= 순서) */
export function csrfInput(csrf: string): SafeHtml {
  return html`<input type="hidden" name="csrf" value="${csrf}">`;
}

/**
 * 한 번 누르는 POST 버튼(폼 하나). 여러 개는 호출하는 쪽이 `.actions`로 감싼다. 위험 표시(tone)는 되돌릴 수 없는 최종 단계에만 쓴다(§7.2).
 * fields는 숨은 입력이다. lg는 독립 버튼 높이(--control-h-lg, ADR-0046), a11y는 같은 이름 버튼이 여럿일 때 행 이름을 담은 이름이다(보이는 글자를 품는다, WCAG 2.5.3)
 */
export function postButton(
  action: string,
  csrf: string,
  label: string,
  o: { tone?: "danger"; primary?: boolean; lg?: boolean; a11y?: string; fields?: Readonly<Record<string, string>> } = {},
): SafeHtml {
  const hidden = Object.entries(o.fields ?? {}).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`);
  const cls = `btn${o.primary === true ? " btn-primary" : ""}${o.lg === true ? " btn-lg" : ""}${o.tone === "danger" ? " tone-danger" : ""}`;
  const name = o.a11y === undefined ? "" : html` aria-label="${o.a11y}"`;
  return html`<form method="post" action="${action}">${csrfInput(csrf)}${hidden}<button type="submit" class="${cls}"${name}>${label}</button></form>`;
}

/** 버튼 모양 링크 `a.btn`. a11y는 보이는 글자로 시작하는 접근 이름(같은 글자 버튼이 여럿일 때 행 이름을 붙인다) */
export function linkButton(href: string, label: string, o: { primary?: boolean; lg?: boolean; a11y?: string } = {}): SafeHtml {
  const cls = `btn${o.primary === true ? " btn-primary" : ""}${o.lg === true ? " btn-lg" : ""}`;
  const name = o.a11y === undefined ? "" : html` aria-label="${o.a11y}"`;
  return html`<a class="${cls}" href="${href}"${name}>${label}</a>`;
}

// 톤 → 아이콘 은유(foundations §9.1). 같은 아이콘을 다른 뜻에 쓰지 않는다(DI4)
const TONE_ICON = { info: "info", warning: "triangle-alert", danger: "circle-x" } as const;

/**
 * 알림(Notice). 라이브 영역 역할은 글자 요소(.notice-text)에 둔다(앱 Notice와 같다). 기본 역할: 위험은 alert, 그 밖은 status.
 * role "none"은 페이지를 열 때부터 있는 정적 안내다(로그인 확인의 경고, spec-ia §8.2: 진입 때 끼어드는 라이브 영역을 만들지 않는다).
 * banner는 이름 붙은 영역(section) 안에 놓이고 main의 첫 자식이다. 제목이 있으면 제목이, 없으면 짧은 영역 이름(region, 기본 ‘알림’)이
 * 랜드마크 이름이다(본문 전체를 이름으로 쓰면 랜드마크 목록에 긴 문장이 나온다, 사이트 개편 2회차)
 */
export function notice(o: {
  tone: "info" | "warning" | "danger";
  /** 생략하면 톤의 은유를 쓴다(info → info, warning → triangle-alert, danger → circle-x). 다른 은유(완료·휴대폰)일 때만 고른다 */
  icon?: WorkerIconName;
  title?: string;
  body: HtmlValue;
  banner?: boolean;
  role?: "status" | "alert" | "none";
  id?: string;
  /** 제목 없는 banner의 영역 이름(기본 COPY.flashRegion) */
  region?: string;
}): SafeHtml {
  const base = o.id ?? "notice";
  // 페이지와 함께 그려지는 고정 안내는 라이브 영역이 아니다(기본 none). 303 뒤 결과 알림(flash)처럼 실제로 알리는 쪽만 status·alert를 준다
  const role = o.role ?? "none";
  const live = role === "none" ? "" : html` role="${role}" aria-atomic="true"`;
  // 경고·오류는 색과 아이콘(aria-hidden)만으로 전하지 않는다: 숨긴 앞말(문서 콜아웃과 같은 방식)
  const cue = o.tone === "info" ? "" : html`<span class="sr-only">${o.tone === "warning" ? COPY.noteWarning : COPY.noteDanger}: </span>`;
  const body = typeof o.body === "string" ? html`<p>${o.body}</p>` : o.body;
  const title = o.title === undefined ? "" : html`<p class="notice-title" id="${base}-title">${o.title}</p>`;
  const box = html`<div class="notice ${o.banner === true ? "notice-banner" : "notice-inline"} tone-${o.tone}">${icon(o.icon ?? TONE_ICON[o.tone])}<div class="notice-text"${live}>${cue}${title}<div id="${base}-body">${body}</div></div></div>`;
  if (o.banner !== true) return box;
  return o.title === undefined ? html`<section aria-label="${o.region ?? COPY.flashRegion}">${box}</section>` : html`<section aria-labelledby="${base}-title">${box}</section>`;
}

/**
 * 입력 칸: 라벨은 위, 보조 설명은 라벨 아래, 오류는 칸 옆 한 줄(aria-invalid + aria-describedby). 비활성(disabled)은 쓰지 않는다
 */
export function field(o: {
  id: string;
  name: string;
  label: string;
  help?: string;
  value?: string;
  error?: string;
  mono?: boolean;
  readonly?: boolean;
  required?: boolean;
  maxlength?: number;
  pattern?: string;
  autocomplete?: string;
  /** 숫자 입력(생략하면 글자 입력). min·max는 숫자일 때만. 숫자 칸은 값 길이에 맞는 좁은 폭(field-num)이다 */
  number?: { readonly min: number; readonly max: number };
  /** 형식이 틀렸을 때 브라우저 기본 검증 말풍선에 나올 문장(pattern과 함께, WCAG 3.3.1·3.3.3) */
  title?: string;
}): SafeHtml {
  const helpId = `${o.id}-help`;
  const errorId = `${o.id}-error`;
  const described = [o.help === undefined ? null : helpId, o.error === undefined ? null : errorId].filter((x) => x !== null).join(" ");
  const attrs = [
    o.value === undefined ? "" : html` value="${o.value}"`,
    o.readonly === true ? html` readonly` : "",
    o.required === true ? html` required` : "",
    o.maxlength === undefined ? "" : html` maxlength="${o.maxlength}"`,
    o.pattern === undefined ? "" : html` pattern="${o.pattern}"`,
    o.number === undefined ? "" : html` min="${o.number.min}" max="${o.number.max}" step="1" inputmode="numeric"`,
    o.autocomplete === undefined ? "" : html` autocomplete="${o.autocomplete}"`,
    o.title === undefined ? "" : html` title="${o.title}"`,
    o.error === undefined ? "" : html` aria-invalid="true"`,
    described === "" ? "" : html` aria-describedby="${described}"`,
  ];
  const help = o.help === undefined ? "" : html`<p class="form-help" id="${helpId}">${o.help}</p>`;
  const error =
    o.error === undefined ? "" : html`<div class="notice notice-row tone-danger" id="${errorId}">${icon("circle-x")}<div class="notice-text">${o.error}</div></div>`;
  return html`<div class="form-field"><label for="${o.id}">${o.label}</label>${help}<input class="field${o.mono === true ? " field-mono" : ""}${o.number === undefined ? "" : " field-num"}" type="${o.number === undefined ? "text" : "number"}" id="${o.id}" name="${o.name}"${attrs}>${error}</div>`;
}

/** 오류 요약: main의 첫 자식. 필드로 가는 링크 목록(href="#필드 id")이다. 같은 화면에 flash와 함께 오지 않는다 */
export function errorSummary(errors: readonly { readonly fieldId: string; readonly message: string }[]): SafeHtml {
  const items = errors.map((e) => html`<li><a href="#${e.fieldId}">${e.message}</a></li>`);
  return notice({ tone: "danger", title: COPY.errorSummary, body: html`<ul>${items}</ul>`, banner: true, id: "error-summary" });
}

/** 표 한 행: 행 머리(th scope=row) + 데이터 칸 + (actions 표면) 동작 칸 */
export interface TableRow {
  readonly head: HtmlValue;
  readonly cells: readonly HtmlValue[];
  /** 동작 칸(버튼·링크 버튼). actions 표에서만 */
  readonly action?: HtmlValue;
}

/**
 * 표(web.md §8, 사이트 개편 K7): caption·th scope. 599px 이하에서는 행마다 카드로 쌓는다(가로 스크롤 없이 모든 열이 보인다):
 * 행 머리가 카드 제목이고, 데이터 칸마다 그 열 머리를 data-label로 붙여 CSS가 칸 앞에 보이는 글자로 그린다(보조 기술에는 읽히지 않는다:
 * 표 의미가 그 일을 한다). 쌓을 때 표 의미가 사라지는 브라우저가 있어 role을 명시한다(table·rowgroup·row·columnheader·rowheader·cell).
 * 감싼 .scroll은 600 이상에서 칸이 모자랄 때만 가로로 스크롤하는 안전판이다(탭 정지·랜드마크를 만들지 않는다: 스크롤하는 영역은 브라우저가 초점을 준다).
 * actions면 마지막 열 머리를 colAction(화면에서는 숨김)으로 덧붙인다(빈 th를 두지 않는다). kind는 표 모양 클래스(files: 설치 파일 표의 고정 열 폭).
 * captionHidden: 표 이름이 바로 위 절 제목과 같을 때 이름은 보조 기술에만 둔다(제목이 두 번 보이지 않게). note는 caption 안의 보이는 보조 문장(시간대 등).
 * numCols: 수 열(데이터 칸 번호, 0부터)의 머리와 칸을 오른쪽 정렬·같은 폭 숫자로(class num). bare: 휴대폰 카드에서 칸 앞 열 머리 글자를 생략한다
 * (행 머리 + 값 하나뿐인 2열 표의 ‘내용’ 같은 이름표가 소음이 되지 않게, 사이트 개편 3회차)
 */
export function dataTable(o: {
  id: string;
  caption: string;
  head: readonly string[];
  actions?: boolean;
  rows: readonly TableRow[];
  kind?: "files";
  captionHidden?: boolean;
  note?: string;
  numCols?: readonly number[];
  bare?: boolean;
}): SafeHtml {
  const num = (i: number): boolean => o.numCols?.includes(i) === true;
  const heads = o.head.map((h, i) => (i > 0 && num(i - 1) ? html`<th scope="col" role="columnheader" class="num">${h}</th>` : html`<th scope="col" role="columnheader">${h}</th>`));
  const last = o.actions === true ? html`<th scope="col" role="columnheader" class="cell-action"><span class="sr-only">${COPY.colAction}</span></th>` : "";
  const rows = o.rows.map((r) => {
    const cells = r.cells.map((c, i) => {
      const label = o.bare === true ? "" : (o.head[i + 1] ?? "");
      return num(i) ? html`<td role="cell" class="num" data-label="${label}">${c}</td>` : html`<td role="cell" data-label="${label}">${c}</td>`;
    });
    const action = o.actions === true ? html`<td role="cell" class="cell-action">${r.action ?? ""}</td>` : "";
    return html`<tr role="row"><th scope="row" role="rowheader">${r.head}</th>${cells}${action}</tr>`;
  });
  // 2열 표(행 머리 + 값 하나, bare)는 휴대폰에서도 쌓지 않는다: 짧은 두 칸은 좁은 화면에도 나란히 들어가고, 쌓으면 표가 2.5배로 길어진다(4회차)
  const cls = o.bare === true ? "pairs" : o.kind === undefined ? "stack" : `stack ${o.kind}`;
  return html`<div class="scroll"><table class="${cls}" role="table" aria-labelledby="${o.id}"><caption id="${o.id}">${captionOf(o)}</caption><thead role="rowgroup"><tr role="row">${heads}${last}</tr></thead><tbody role="rowgroup">${rows}</tbody></table></div>`;
}

/** caption 안: 표 이름(숨기면 sr-only) + 보이는 보조 문장 */
function captionOf(o: { caption: string; captionHidden?: boolean; note?: string }): SafeHtml {
  const name = o.captionHidden === true ? html`<span class="sr-only">${o.caption}${o.note === undefined ? "" : ". "}</span>` : html`${o.caption}${o.note === undefined ? "" : ". "}`;
  return html`${name}${o.note === undefined ? "" : html`<span class="caption-note">${o.note}</span>`}`;
}

/**
 * 접힘(details). 앵커 id는 이 안에 두지 않는다(닫힌 details 안의 앵커 이동은 확인되지 않았다).
 * id는 details 자신에게 단다: 링크가 접힘 머리(요약 줄)로 간다(랜딩의 감지한 운영체제 설치 방법, 사이트 개편 3회차)
 */
export function disclosure(summary: SafeHtml | string, body: HtmlValue, o: { open?: boolean; id?: string } = {}): SafeHtml {
  const id = o.id === undefined ? "" : html` id="${o.id}"`;
  return html`<details class="disclosure"${id}${o.open === true ? html` open` : ""}><summary>${icon("chevron-right")}${summary}</summary><div class="disclosure-panel">${body}</div></details>`;
}

/** 표 칸의 시각: 날짜와 시각이 각각 줄바꿈 없는 한 덩어리고, 칸이 좁을 때만 둘 사이에서 줄이 바뀐다(web.md §15-35) */
export function when(ms: number): SafeHtml {
  const p = kstParts(ms);
  return html`<span class="when num">${p.date}</span> <span class="when num">${p.time}</span>`;
}
