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

/**
 * /licenses 항목마다 한 줄 요약(spec-ia S10). 키는 원천 licenses/의 절 이름(worker-gen PATHS.licenses)이다.
 * 라이선스 이름과 버전은 원문 머리에 있는 글자 그대로다: reading.test가 원문에 그 글자가 있는지 본다(원천을 올리면 여기도 고친다)
 */
export const LICENSE_FACTS: Readonly<Record<(typeof LICENSES)[number]["name"], { readonly id: string; readonly license: string; readonly version: string; readonly use: keyof typeof COPY.licenseUse }>> = {
  Lucide: { id: "lucide", license: "ISC License", version: "1.48.0", use: "lucide" },
  "hls.js": { id: "hlsjs", license: "Apache License, Version 2.0", version: "1.7.3", use: "hlsjs" },
};

/**
 * GET /licenses: 첫 문단 → 목차(이름) → 항목마다 section(h2 이름 + 한 줄 요약 dl + 원문 pre lang=en).
 * 원문은 고지 그대로다(원문 속 외부 주소도 글자 그대로 두고 링크로 만들지 않는다). pre는 줄을 접어 가로 스크롤이 없다
 */
export function renderLicenses(config: Config): Response {
  const items = LICENSES.map((l) => ({ l, f: LICENSE_FACTS[l.name] }));
  const toc = html`<nav class="toc" aria-labelledby="toc-title"><p class="toc-title" id="toc-title">${COPY.tocTitle}</p><ul>${items.map(({ l, f }) => html`<li><a href="#${f.id}">${l.name}</a></li>`)}</ul></nav>`;
  const sections = items.map(
    ({ l, f }) =>
      html`<section aria-labelledby="${f.id}"><h2 id="${f.id}">${l.name}</h2><dl class="summary"><dt>${COPY.licenseLabel}</dt><dd lang="en">${f.license}</dd><dt>${COPY.versionLabel}</dt><dd><span class="num">${f.version}</span></dd><dt>${COPY.usedInLabel}</dt><dd>${COPY.licenseUse[f.use]}</dd></dl><pre class="license" lang="en">${l.text}</pre></section>`,
  );
  const body = html`<h1>${COPY.licensesTitle}</h1><p>${COPY.licensesIntro}</p>${toc}${sections}`;
  return htmlPage(config, 200, COPY.licensesTitle, body, { shell: "doc", nav: { kind: "anon" }, path: "/licenses", index: true, og: COPY.licensesIntro });
}
