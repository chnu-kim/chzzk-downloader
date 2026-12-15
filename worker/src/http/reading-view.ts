// 읽기 페이지 `/help`·`/licenses`(docs/design/system/web.md §10, 계약 §5). 모두 읽기 척도·색인·자격 없음이다.
// 순수 렌더 함수다: 생성 데이터(HELP·LICENSES)를 구조로 받아 HTML 태그드 템플릿으로 그린다(이스케이프 없는 삽입은 쓰지 않는다).
// 도움말 블록은 문서·정책과 같은 마크다운 부분집합이다(markup.ts, ADR-0039). /privacy·/terms는 docs-view.ts가 그린다.
// 이 모듈은 라우터·핸들러·DO 저장소 클래스를 값으로 가져오지 않는다(design-worker가 Node에서 부른다, 계약 §2.1).
import type { Config } from "../config";
import { html } from "../core/html";
import { COPY } from "./copy";
import { pager } from "./docs-view";
import { HELP } from "./help.generated";
import { htmlPage } from "./layout";
import { LICENSES } from "./licenses.generated";
import { type HelpTopic, renderBlocks } from "./markup";

/**
 * /help 차례 묶음(spec-ia S7·spec-design S7: 증상 묶음 다섯). 배열 순서가 차례와 절의 화면 순서다.
 * help/ids.json은 앱 HelpId와 같은 닫힌 집합만 정하고(순서는 Rust 테스트가 보지 않는다) 화면 순서는 여기서 정한다.
 * 모든 주제는 정확히 한 묶음에 있어야 한다(reading.test). 묶음에 없는 주제가 생겨도 사라지지 않게 more 끝에 붙인다.
 */
export const HELP_GROUPS: readonly { readonly key: keyof typeof COPY.helpGroups; readonly ids: readonly string[] }[] = [
  { key: "install", ids: ["install-windows", "install-mac", "windows-old-app"] },
  { key: "login", ids: ["login-browser", "login-denied"] },
  { key: "download", ids: ["cookie", "disk-full"] },
  { key: "more", ids: ["editors", "cli"] },
  { key: "report", ids: ["report"] },
];

/** 그래도 안 되면 절(문제 보고). 다른 절의 끝 링크가 이 id를 가리킨다 */
export const HELP_REPORT_ID = "report";

/** 묶음 → 주제(생성 데이터에 있는 것만). 어느 묶음에도 없는 주제는 more 묶음 끝에 붙인다 */
export function helpGroups(): readonly { readonly key: keyof typeof COPY.helpGroups; readonly topics: readonly HelpTopic[] }[] {
  const grouped = new Set(HELP_GROUPS.flatMap((g) => g.ids));
  const stray = HELP.filter((t) => !grouped.has(t.id));
  return HELP_GROUPS.map((g) => ({
    key: g.key,
    topics: [...g.ids.flatMap((id) => HELP.filter((t) => t.id === id)), ...(g.key === "more" ? stray : [])],
  })).filter((g) => g.topics.length > 0);
}

/**
 * GET /help(문서 셸, 목록 없음): h1 → 요지 → 차례(묶음 이름 + 절 링크) → 절(section, h2 id 고정) → 이전·다음.
 * 절 끝마다 그래도 안 되면 절로 가는 링크를 둔다(원천마다 같은 문단을 되풀이하지 않는다). id는 h2·차례 이름·표 caption에만 있다.
 * 공개 페이지라 nav는 늘 anon이다
 */
export function renderHelp(config: Config): Response {
  const groups = helpGroups();
  const report = HELP.find((t) => t.id === HELP_REPORT_ID);
  const still = report === undefined ? null : `${COPY.helpGroups.report}: ${report.title}`;
  const toc = html`<nav class="toc help-toc" aria-labelledby="help-toc-title"><p class="toc-title" id="help-toc-title">${COPY.helpToc}</p><div class="help-toc-groups">${groups.map(
    (g) =>
      html`<div><p class="toc-group" id="toc-${g.key}">${COPY.helpGroups[g.key]}</p><ul aria-labelledby="toc-${g.key}">${g.topics.map((t) => html`<li><a href="#${t.id}">${t.title}</a></li>`)}</ul></div>`,
  )}</div></nav>`;
  const sections = groups.flatMap((g) =>
    g.topics.map((t) => {
      const more = still === null || t.id === HELP_REPORT_ID ? "" : html`<p class="help-more"><a href="#${HELP_REPORT_ID}">${still}</a></p>`;
      return html`<section class="help-topic" aria-labelledby="${t.id}"><h2 id="${t.id}">${t.title}</h2>${renderBlocks(t.blocks, t.id)}${more}</section>`;
    }),
  );
  const body = html`<h1>${COPY.helpTitle}</h1><p class="lead">${COPY.helpIntro}</p>${toc}${sections}${pager("/help")}`;
  return htmlPage(config, 200, COPY.helpTitle, body, { shell: "doc", nav: { kind: "anon" }, path: "/help", index: true, og: COPY.helpIntro });
}

/** GET /licenses: 고지 문서마다 h2 + 원문(앱 정보 화면과 같은 원천 licenses/) */
export function renderLicenses(config: Config): Response {
  const sections = LICENSES.map((l) => html`<h2>${l.name}</h2><pre class="license">${l.text}</pre>`);
  const body = html`<h1>${COPY.licensesTitle}</h1>${sections}`;
  // 요지 문장이 따로 없어 사이트 요지(ogDescription)를 쓴다
  return htmlPage(config, 200, COPY.licensesTitle, body, { shell: "doc", nav: { kind: "anon" }, path: "/licenses", index: true, og: COPY.ogDescription });
}
