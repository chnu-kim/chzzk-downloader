// 읽기 페이지 `/help`·`/licenses`(docs/design/system/web.md §10, 계약 §5). 모두 읽기 척도·색인·자격 없음이다.
// 순수 렌더 함수다: 생성 데이터(HELP·LICENSES)를 구조로 받아 HTML 태그드 템플릿으로 그린다(이스케이프 없는 삽입은 쓰지 않는다).
// 도움말 블록은 문서·정책과 같은 마크다운 부분집합이다(markup.ts, ADR-0039). /privacy·/terms는 docs-view.ts가 그린다.
// 이 모듈은 라우터·핸들러·DO 저장소 클래스를 값으로 가져오지 않는다(design-worker가 Node에서 부른다, 계약 §2.1).
import type { Config } from "../config";
import { html } from "../core/html";
import { COPY } from "./copy";
import { HELP } from "./help.generated";
import { htmlPage } from "./layout";
import { LICENSES } from "./licenses.generated";
import { renderBlocks } from "./markup";

/** GET /help: 첫 문단 → 차례 → 절. id는 h2에만 둔다(접힘 안에는 두지 않는다). 공개 페이지라 nav는 늘 anon이다 */
export function renderHelp(config: Config): Response {
  const toc = html`<nav aria-label="${COPY.helpToc}"><ul>${HELP.map((a) => html`<li><a href="#${a.id}">${a.title}</a></li>`)}</ul></nav>`;
  const sections = HELP.map((a) => html`<h2 id="${a.id}">${a.title}</h2>${renderBlocks(a.blocks, a.id)}`);
  const body = html`<h1>${COPY.helpTitle}</h1><p>${COPY.helpIntro}</p>${toc}${sections}`;
  return htmlPage(config, 200, COPY.helpTitle, body, { shell: "doc", nav: { kind: "anon" }, path: "/help", index: true, og: COPY.helpIntro });
}

/** GET /licenses: 고지 문서마다 h2 + 원문(앱 정보 화면과 같은 원천 licenses/) */
export function renderLicenses(config: Config): Response {
  const sections = LICENSES.map((l) => html`<h2>${l.name}</h2><pre class="license">${l.text}</pre>`);
  const body = html`<h1>${COPY.licensesTitle}</h1>${sections}`;
  // 요지 문장이 따로 없어 사이트 요지(ogDescription)를 쓴다
  return htmlPage(config, 200, COPY.licensesTitle, body, { shell: "doc", nav: { kind: "anon" }, path: "/licenses", index: true, og: COPY.ogDescription });
}
