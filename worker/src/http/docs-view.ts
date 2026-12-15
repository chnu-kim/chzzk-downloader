// 문서(/docs·/docs/:slug)·정책(/privacy·/terms)·HTML 404 렌더러(ADR-0035·0037·0039·0044). 순수 함수다.
// 데이터는 생성 모듈(DOCS_NAV·DOCS·LEGAL)이고 블록은 markup.ts가 그린다. 모든 값은 HTML 태그드 템플릿을 거친다.
// 공개 페이지는 쿠키를 읽지 않는다(nav는 늘 anon, DO 0회). 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(계약 §2.1).
import type { Config } from "../config";
import { html, type SafeHtml } from "../core/html";
import { COPY } from "./copy";
import { DOCS, DOCS_NAV } from "./docs.generated";
import { formatDate } from "./format";
import { htmlPage } from "./layout";
import { LEGAL } from "./legal.generated";
import { type Block, type MdPage, renderBlocks } from "./markup";
import { statusTitle } from "./pages";

/** YYYY-MM-DD → 2026. 12. 16.(D49) */
function dateText(iso: string): string {
  const [y, mo, d] = iso.split("-").map(Number);
  return formatDate({ y: y ?? 0, mo: mo ?? 0, d: d ?? 0, h: 0, mi: 0 });
}

/** 문서 slug 목록(라우터·테스트가 쓴다) */
export const DOC_SLUGS: readonly string[] = DOCS.map((d) => d.slug);

export const docOf = (slug: string): MdPage | undefined => DOCS.find((d) => d.slug === slug);
export const legalOf = (slug: string): MdPage | undefined => LEGAL.find((d) => d.slug === slug);

/** 이전·다음 순서: 목록 순서에서 문서 장과 /help만(정책 묶음은 넣지 않는다, spec-ia §3.1) */
const PAGER_ORDER: readonly { readonly href: string; readonly title: string }[] = DOCS_NAV.flatMap((g) => g.items).filter((it) => it.href.startsWith("/docs/") || it.href === "/help");

/** 이 페이지에서(h2가 셋 이상일 때만, spec-ia S5-4) */
export const TOC_MIN_H2 = 3;
function toc(blocks: readonly Block[]): SafeHtml | "" {
  const h2s = blocks.flatMap((b) => (b.t === "h2" ? [b] : []));
  if (h2s.length < TOC_MIN_H2) return "";
  return html`<nav class="toc" aria-labelledby="toc-title"><p class="toc-title" id="toc-title">${COPY.tocTitle}</p><ul>${h2s.map((h) => html`<li><a href="#${h.id}">${h.text}</a></li>`)}</ul></nav>`;
}

/** 문서 목록 nav(문서 셸 왼쪽, 1200 이상에서만 보인다). 지금 장만 aria-current */
function docsNav(current: string): SafeHtml {
  const groups = DOCS_NAV.map(
    (g) => html`<h2>${g.title}</h2><ul>${g.items.map((it) => html`<li><a href="${it.href}"${it.href === current ? html` aria-current="page"` : ""}>${it.title}</a></li>`)}</ul>`,
  );
  return html`<nav class="docs-nav" aria-label="${COPY.docsNav}" data-scale="reading">${groups}</nav>`;
}

function crumbs(path: string, title: string): SafeHtml {
  const group = DOCS_NAV.find((g) => g.items.some((it) => it.href === path));
  const mid = group === undefined ? "" : html`<li>${group.title}<span class="crumb-sep" aria-hidden="true">›</span></li>`;
  return html`<nav class="crumbs" aria-label="${COPY.crumbsNav}"><ol><li><a href="/docs">${COPY.docsTitle}</a><span class="crumb-sep" aria-hidden="true">›</span></li>${mid}<li><span aria-current="page">${title}</span></li></ol></nav>`;
}

export function pager(path: string): SafeHtml | "" {
  const i = PAGER_ORDER.findIndex((p) => p.href === path);
  if (i < 0) return "";
  const prev = PAGER_ORDER[i - 1];
  const next = PAGER_ORDER[i + 1];
  if (prev === undefined && next === undefined) return "";
  const link = (p: { href: string; title: string }, label: string, rel: string) =>
    html`<a href="${p.href}" rel="${rel}"><span class="pager-label">${label}</span>${p.title}</a>`;
  return html`<nav class="pager" aria-label="${COPY.pagerNav}">${prev === undefined ? "" : link(prev, COPY.prevLabel, "prev")}${next === undefined ? "" : link(next, COPY.nextLabel, "next")}</nav>`;
}

function related(page: MdPage): SafeHtml | "" {
  const items = page.related.flatMap((slug) => {
    const d = docOf(slug);
    return d === undefined ? [] : [html`<li><a href="/docs/${d.slug}">${d.title}</a></li>`];
  });
  return items.length === 0 ? "" : html`<h2 id="related-docs">${COPY.relatedTitle}</h2><ul>${items}</ul>`;
}

/** GET /docs: 문서 전체 지도(묶음마다 장 제목 링크 + 요지 한 줄) */
export function renderDocsHome(config: Config): Response {
  const groups = DOCS_NAV.map(
    (g) =>
      html`<h2>${g.title}</h2><ul class="doc-links">${g.items.map((it) => html`<li><a href="${it.href}">${it.title}</a>${it.summary === null ? "" : html`<p class="meta">${it.summary}</p>`}</li>`)}</ul>`,
  );
  const body = html`<h1>${COPY.docsTitle}</h1><p class="lead">${COPY.docsIntro}</p>${groups}`;
  return htmlPage(config, 200, COPY.docsTitle, body, { shell: "doc", nav: { kind: "anon" }, path: "/docs", index: true, og: COPY.docsIntro });
}

/** GET /docs/:slug(문서 셸, 목록 있음). 모르는 slug는 부르는 쪽이 404로 보낸다 */
export function renderDoc(config: Config, page: MdPage): Response {
  const path = `/docs/${page.slug}`;
  const updated = page.updated === null ? "" : html`<p class="meta">${COPY.updatedLabel} <span class="num">${dateText(page.updated)}</span></p>`;
  const lead = page.summary === null ? "" : html`<p class="lead">${page.summary}</p>`;
  // 순서: 위치 줄 › h1 › 요지 › 이 페이지에서 › 본문 › 관련 문서 › 이전·다음 › 마지막 수정일(spec-design 문서 골격)
  const body = html`${crumbs(path, page.title)}<h1>${page.title}</h1>${lead}${toc(page.blocks)}${renderBlocks(page.blocks, page.slug)}${related(page)}${pager(path)}${updated}`;
  return htmlPage(config, 200, page.title, body, {
    shell: "docs",
    nav: { kind: "anon" },
    path,
    index: true,
    docsNav: docsNav(path),
    ...(page.summary === null ? {} : { og: page.summary }),
  });
}

/** GET /privacy·/terms(문서 셸, 목록 없음): 제목 → 시행일(·수정일) → 목차 → 본문 */
export function renderLegal(config: Config, page: MdPage): Response {
  const path = `/${page.slug}`;
  const dates = [
    page.effective === null ? "" : html`${COPY.effectiveLabel} <span class="num">${dateText(page.effective)}</span>`,
    page.updated === null ? "" : html` · ${COPY.updatedLabel} <span class="num">${dateText(page.updated)}</span>`,
  ];
  const body = html`<h1>${page.title}</h1><p class="meta">${dates}</p>${toc(page.blocks)}${renderBlocks(page.blocks, page.slug)}`;
  return htmlPage(config, 200, page.title, body, { shell: "doc", nav: { kind: "anon" }, path, index: true, ...(page.summary === null ? {} : { og: page.summary }) });
}

/**
 * HTML 404(ADR-0044): 상태 셸, 공개 nav. 갈 곳은 처음으로·설치 파일·도움말이고 /docs 아래 주소면 문서 첫 화면이 맨 앞이다.
 * 요청 주소는 본문에 다시 쓰지 않는다(토큰이 실린 주소가 화면·로그에 남지 않게)
 */
export function renderNotFound(config: Config, pathname: string): Response {
  const links: readonly (readonly [string, string])[] = [
    ...(pathname === "/docs" || pathname.startsWith("/docs/") ? ([["/docs", COPY.docsHome]] as const) : []),
    ["/", COPY.home],
    ["/download", COPY.downloadsTitle],
    ["/help", COPY.helpTitle],
  ];
  const body = html`${statusTitle("triangle-alert", "warning", COPY.pageNotFound.title)}<p>${COPY.pageNotFound.body}</p><ul class="status-links">${links.map(([href, label]) => html`<li><a href="${href}">${label}</a></li>`)}</ul>`;
  return htmlPage(config, 404, COPY.pageNotFound.title, body, { shell: "status", nav: { kind: "anon" } });
}
