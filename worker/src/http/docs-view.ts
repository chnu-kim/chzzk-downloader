// 문서(/docs·/docs/:slug)·정책(/privacy·/terms)·HTML 404 렌더러(ADR-0035·0037·0039·0044). 순수 함수다.
// 데이터는 생성 모듈(DOCS_NAV·DOCS·LEGAL)이고 블록은 markup.ts가 그린다. 모든 값은 HTML 태그드 템플릿을 거친다.
// 공개 페이지는 쿠키를 읽지 않는다(nav는 늘 anon, DO 0회). 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(계약 §2.1).
import type { Config } from "../config";
import { html, type SafeHtml } from "../core/html";
import { COPY } from "./copy";
import { DOCS, DOCS_NAV } from "./docs.generated";
import { formatDate } from "./format";
import { HELP } from "./help.generated";
import { icon, type WorkerIconName } from "./icon";
import { htmlPage } from "./layout";
import { legalChangeNotice, pendingLegal } from "./legal-change";
import { LEGAL } from "./legal.generated";
import { type Block, type Inline, linkWords, type MdPage, renderBlocks, renderInline, tocLabel } from "./markup";
import { type StatusLink, statusCard } from "./pages";

/** YYYY-MM-DD → 2026. 12. 16.(D49) */
function dateText(iso: string): string {
  const [y, mo, d] = iso.split("-").map(Number);
  return formatDate({ y: y ?? 0, mo: mo ?? 0, d: d ?? 0, h: 0, mi: 0 });
}

/** 문서 첫 화면 ‘시작하기’ 카드의 그림(장식, 읽는 글은 카드 제목이 맡는다) */
const START_ICONS: Readonly<Record<string, WorkerIconName>> = { "/docs/install": "download", "/docs/start": "play" };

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
  return html`<nav class="toc" aria-labelledby="toc-title"><p class="toc-title" id="toc-title">${COPY.tocTitle}</p><ul>${h2s.map((h) => html`<li><a href="#${h.id}">${tocLabel(h.text)}</a></li>`)}</ul></nav>`;
}

/**
 * 문서 목록 nav(문서 셸 왼쪽, 960 이상에서 보인다). 지금 장만 aria-current. 묶음 이름은 제목(h2)이 아니라 목록 이름 글자다:
 * main의 h1보다 앞에 h2가 서지 않는다(제목 개요가 h1부터 시작한다, 도움말 차례 help-toc-groups와 같은 방식).
 * 문서 장·도움말·정책·라이선스·문서 첫 화면이 모두 이 셸을 쓴다(목록 안 어느 항목을 눌러도 틀이 같다)
 */
export function docsNav(current: string): SafeHtml {
  const groups = DOCS_NAV.map(
    (g, i) =>
      html`<p class="docs-nav-group" id="docs-nav-${String(i)}">${g.title}</p><ul aria-labelledby="docs-nav-${String(i)}">${g.items.map((it) => html`<li><a href="${it.href}"${it.href === current ? html` aria-current="page"` : ""}>${it.title}</a></li>`)}</ul>`,
  );
  return html`<nav class="docs-nav" aria-label="${COPY.docsNav}" data-scale="reading">${groups}</nav>`;
}

/**
 * 위치 줄(문서 › 묶음 › 지금 페이지). 문서 셸의 모든 페이지(문서 장·도움말·정책·라이선스)가 h1 앞에 같은 모양으로 둔다(사이트 개편 2회차).
 * 첫 칸 ‘문서’가 문서 목록으로 가는 길이다(따로 있던 ‘문서 목록’ 지름길은 같은 곳으로 가는 링크가 한 줄에 둘이라 거뒀다)
 */
export function crumbs(path: string, title: string): SafeHtml {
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
    html`<a href="${p.href}" rel="${rel}"><span class="pager-label">${label}</span><span class="pager-title">${p.title}</span></a>`;
  return html`<nav class="pager" aria-label="${COPY.pagerNav}">${prev === undefined ? "" : link(prev, COPY.prevLabel, "prev")}${next === undefined ? "" : link(next, COPY.nextLabel, "next")}</nav>`;
}

/** 이 장의 이전·다음(pager) 주소. 관련 문서에서 같은 곳을 다시 보이지 않는 데 쓴다 */
export function pagerNeighbors(path: string): readonly string[] {
  const i = PAGER_ORDER.findIndex((p) => p.href === path);
  if (i < 0) return [];
  return [PAGER_ORDER[i - 1]?.href, PAGER_ORDER[i + 1]?.href].filter((h): h is string => h !== undefined);
}

/** 관련 문서: 원천의 related에서 바로 아래 이전·다음 카드와 같은 장을 뺀다. 남는 것이 없으면 절을 그리지 않는다(related-docs-duplicate-pager, 4회차) */
function related(page: MdPage): SafeHtml | "" {
  const near = pagerNeighbors(`/docs/${page.slug}`);
  const items = page.related.flatMap((slug) => {
    const d = docOf(slug);
    return d === undefined || near.includes(`/docs/${d.slug}`) ? [] : [html`<li><a href="/docs/${d.slug}">${d.title}</a></li>`];
  });
  return items.length === 0 ? "" : html`<h2 id="related-docs">${COPY.relatedTitle}</h2><ul>${items}</ul>`;
}

/** 사이트 안 주소(/help#id·/docs/slug#id)의 제목: 도움말 절 제목이나 문서 장의 h2·h3 글자. 없으면 undefined */
export function anchorTitle(href: string): string | undefined {
  const [path, id] = href.split("#");
  if (id === undefined) return undefined;
  if (path === "/help") return HELP.find((h) => h.id === id)?.title;
  // 문서 장과 정책(/privacy·/terms)의 절. 문서가 정책의 조로 바로 가는 링크도 확인한다
  const page = path?.startsWith("/docs/") ? docOf(path.slice("/docs/".length)) : path === undefined ? undefined : legalOf(path.slice(1));
  for (const b of page?.blocks ?? []) if ((b.t === "h2" || b.t === "h3") && b.id === id) return b.text;
  return undefined;
}

/**
 * 문서 첫 화면의 자주 찾는 문제(spec-ia S4): 막힌 사람이 가장 많이 찾는 도움말 절·FAQ 질문 다섯.
 * 글자는 원천 제목을 그대로 읽는다(제목이 바뀌어도 어긋나지 않는다). 주소가 사라지면 docs.test가 잡는다
 */
export const COMMON_PROBLEMS: readonly string[] = ["/help#install-mac", "/help#install-windows", "/help#login-denied", "/docs/faq#stalled", "/help#disk-full"];

/** FAQ 차례: 묶음 이름(목록 이름 글자) + 질문 링크 목록을 칸 격자로(도움말 차례 help-toc-groups와 같은 모양) */
function faqTocOf(b: Extract<Block, { t: "ol" | "ul" }>): SafeHtml {
  const groups = b.items.map((it, i) => {
    const id = `faq-toc-${String(i)}`;
    // 질문 링크 글자는 두 줄이면 가운데에서 고르게 나눈다(tocLabel, 5회차)
    const links = (it.sub?.items ?? []).map((s) => html`<li>${s.map((x) => (typeof x === "object" && "a" in x ? html`<a href="${x.href}">${tocLabel(x.a)}</a>` : renderInline([x])))}</li>`);
    return html`<div><p class="toc-group" id="${id}">${renderInline(it.c)}</p><ul aria-labelledby="${id}">${links}</ul></div>`;
  });
  return html`<nav class="toc help-toc" aria-labelledby="toc-title"><p class="toc-title" id="toc-title">${COPY.tocTitle}</p><div class="help-toc-groups">${groups}</div></nav>`;
}

/** 자주 묻는 질문 장의 slug */
export const FAQ_SLUG = "faq";

/**
 * FAQ 본문(spec-ia S6·spec-design 7.13): 질문(h3)마다 그 답 블록까지 div.faq-item으로 묶어 질문 사이에 윗선을 긋는다.
 * 분류 h2와 머리 문단·질문 목차는 묶지 않는다. 접지 않는다(<details> 없음: 제목 탐색·앵커·찾기가 그대로 된다).
 * 묶음마다 renderBlocks를 따로 부르므로 표 id 접두를 묶음 번호로 나눈다
 */
function faqBody(page: MdPage): SafeHtml {
  const runs: { item: boolean; blocks: Block[] }[] = [];
  let tocDone = false;
  let faqToc: SafeHtml | "" = "";
  for (const b of page.blocks) {
    // 첫 h2 앞의 묶음 목록(‘- 앱 소개’ 아래 질문 링크)은 차례 상자로 그린다(사이트 개편 3회차: 맨 목록이 본문처럼 보였다)
    if (!tocDone && b.t === "ul" && b.items.every((it) => it.sub !== undefined)) {
      tocDone = true;
      runs.push({ item: false, blocks: [] });
      faqToc = faqTocOf(b);
      continue;
    }
    const last = runs.at(-1);
    if (b.t === "h3") runs.push({ item: true, blocks: [b] });
    else if (b.t === "h2" || last === undefined) runs.push({ item: false, blocks: [b] });
    else last.blocks.push(b);
  }
  // 분류(h2)가 끝날 때마다(다음 h2 앞과 맨 끝) ‘목차 보기’를 둔다: 차례 상자로 돌아가는 길(4회차)
  const back = faqToc === "" ? "" : tocBack();
  return html`${runs.map((r, i) => {
    if (r.blocks.length === 0) return faqToc;
    const inner = renderBlocks(r.blocks, `${page.slug}-${String(i)}`);
    const startsGroup = r.blocks[0]?.t === "h2" && runs.slice(0, i).some((p) => p.blocks[0]?.t === "h2");
    const body = r.item ? html`<div class="faq-item">${inner}</div>` : inner;
    return startsGroup ? html`${back}${body}` : body;
  })}${runs.some((r) => r.blocks[0]?.t === "h2") ? back : ""}`;
}

/**
 * GET /docs: 문서 전체 지도. 묶음마다 장 카드(제목 링크 + 요지, 왼쪽 목록과 역할을 나눈다) → 자주 찾는 문제 → 문의 한 줄.
 * 요지 문장의 ‘도움말’·‘자주 묻는 질문’은 그 페이지 링크다(사이트 개편 3회차)
 */
export function renderDocsHome(config: Config): Response {
  // 첫 묶음(시작하기)은 그림 카드 두 칸, 나머지는 세 칸 카드. 카드 전체가 제목 링크의 누르는 면이다(CSS ::after, 링크는 h3 안 하나)
  const groups = DOCS_NAV.map((g, gi) => {
    const start = gi === 0;
    const items = g.items.map((it) => {
      const art = start ? START_ICONS[it.href] : undefined;
      return html`<li class="feature">${art === undefined ? "" : html`<span class="doc-card-art">${icon(art)}</span>`}<div><h3><a href="${it.href}">${it.title}</a></h3>${it.summary === null ? "" : html`<p>${it.summary}</p>`}</div></li>`;
    });
    return html`<h2>${g.title}</h2><ul class="grid-card doc-cards${start ? " doc-cards-start" : ""}">${items}</ul>`;
  });
  const common = COMMON_PROBLEMS.flatMap((href) => {
    const title = anchorTitle(href);
    return title === undefined ? [] : [html`<li><a href="${href}">${title}</a></li>`];
  });
  const contact = html`<p>${COPY.docsContact} <a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a></p>`;
  const intro = linkWords(COPY.docsIntro, [[COPY.helpTitle, "/help"], [COPY.faqTitle, "/docs/faq"]]);
  const body = html`<h1>${COPY.docsTitle}</h1><p class="lead">${intro}</p>${groups}<h2>${COPY.docsCommonTitle}</h2><ul class="doc-links">${common}</ul>${contact}`;
  // 왼쪽 문서 목록을 다른 장과 같이 둔다: 첫 화면에서 장으로 옮겨도 틀이 움직이지 않는다(Microsoft Learn·JetBrains·Kotlin 문서 첫 화면,
  // 사이트 개편 2026-12-17. 4회차 docs-index-duplicates-sidebar를 뒤집는다: 카드는 요지를, 목록은 길 찾기를 맡는다)
  return htmlPage(config, 200, COPY.docsTitle, body, { shell: "docs", nav: { kind: "anon" }, path: "/docs", index: true, og: COPY.docsIntro, docsNav: docsNav("/docs") });
}

/** GET /docs/:slug(문서 셸, 목록 있음). 모르는 slug는 부르는 쪽이 404로 보낸다 */
export function renderDoc(config: Config, page: MdPage): Response {
  const path = `/docs/${page.slug}`;
  const updated = page.updated === null ? "" : html`<p class="meta">${COPY.updatedLabel} <span class="num">${dateText(page.updated)}</span></p>`;
  const lead = page.summary === null ? "" : html`<p class="lead">${page.summary}</p>`;
  // 순서: 위치 줄 › h1 › 마지막 수정일 › 요지 › 이 페이지에서 › 본문 › 관련 문서 › 이전·다음(수정일은 제목 바로 아래, Microsoft Learn·JetBrains 문서처럼)
  // 문서 장은 절 끝 ‘목차 보기’를 두지 않는다(사이트 개편 2026-12-17: 절마다 같은 링크가 되풀이돼 본문을 끊었다). 정책·FAQ는 그대로다
  const main = page.slug === FAQ_SLUG ? faqBody(page) : renderBlocks(page.blocks, page.slug);
  // FAQ는 본문 머리의 질문 목록이 차례다: 같은 차례를 오른쪽 목차로 한 번 더 두지 않는다
  const body = html`${crumbs(path, page.title)}<h1>${page.title}</h1>${updated}${lead}${page.slug === FAQ_SLUG ? "" : toc(page.blocks)}${main}${related(page)}${pager(path)}`;
  return htmlPage(config, 200, page.title, body, {
    shell: "docs",
    nav: { kind: "anon" },
    path,
    index: true,
    docsNav: docsNav(path),
    ...(page.summary === null ? {} : { og: page.summary }),
  });
}

/** 정책 머리 요약 절의 id(원천의 `## 한눈에 보기 {#summary}`, spec-ia S8·S9). 본문의 일부라 main 안 section이다 */
export const LEGAL_SUMMARY_ID = "summary";
/** 정책의 ‘바뀐 점’ 절 id. 있으면 시행일 줄에서 이 절로 가는 링크를 단다 */
export const LEGAL_HISTORY_ID = "history";

/** ‘**이름**: 내용’ 항목만 있는 목록 → 이름–값 쌍(요약 상자의 dl). 하나라도 그 꼴이 아니면 null(보통 목록으로 그린다) */
function namedPairs(b: Block): readonly { readonly name: string; readonly value: readonly Inline[] }[] | null {
  if (b.t !== "ul") return null;
  const out: { name: string; value: readonly Inline[] }[] = [];
  for (const it of b.items) {
    const [head, sep, ...rest] = it.c;
    if (it.sub !== undefined || head === undefined || typeof head === "string" || !("b" in head) || typeof sep !== "string" || !sep.startsWith(": ")) return null;
    const first = sep.slice(2);
    out.push({ name: head.b, value: first === "" ? rest : [first, ...rest] });
  }
  return out;
}

/** 요약 절(첫 h2가 summary일 때): h2 + 블록을 section 상자로. 이름–값 목록은 dl, 나머지는 보통 블록 */
function legalSummary(head: { readonly id: string; readonly text: string }, inner: readonly Block[], idBase: string): SafeHtml {
  const parts = inner.map((b) => {
    const pairs = namedPairs(b);
    return pairs === null ? renderBlocks([b], idBase) : html`<dl>${pairs.map((x) => html`<dt>${x.name}</dt><dd>${renderInline(x.value)}</dd>`)}</dl>`;
  });
  return html`<section class="legal-summary" aria-labelledby="${head.id}"><h2 id="${head.id}">${head.text}</h2>${parts}</section>`;
}

/** 차례로 돌아가기 링크(긴 문서의 절 끝, 1200 미만에서만 보인다: 그 위에서는 목차가 오른쪽에 붙어 있다) */
export const tocBack = (): SafeHtml => html`<p class="toc-back"><a href="#toc-title">${COPY.tocBack}</a></p>`;

/** 블록을 h2마다 끊어 그리고 둘째 h2부터 그 앞에 차례로 돌아가기를 둔다(마지막 절 뒤에도 하나). 목차가 없는 짧은 문서는 그대로 */
function withTocBack(blocks: readonly Block[], idBase: string): SafeHtml {
  const h2s = blocks.filter((b) => b.t === "h2").length;
  return renderBlocks(blocks, idBase, h2s < TOC_MIN_H2 ? { hang: true } : { sectionEnd: tocBack(), hang: true });
}

/** 정책 목차: 조(h2)마다 한 줄. 요약 절은 목차 앞에 있으므로 넣지 않는다. 600 이상에서 두 단 */
function legalToc(blocks: readonly Block[]): SafeHtml | "" {
  const h2s = blocks.flatMap((b) => (b.t === "h2" ? [b] : []));
  if (h2s.length < TOC_MIN_H2) return "";
  return html`<nav class="toc toc-legal" aria-labelledby="toc-title"><p class="toc-title" id="toc-title">${COPY.tocTitle}</p><ul>${h2s.map((h) => html`<li><a href="#${h.id}">${tocLabel(h.text)}</a></li>`)}</ul></nav>`;
}

/**
 * GET /privacy·/terms(문서 셸, 목록 없음, spec-ia S8·S9): 제목 → 시행일(time)·바뀐 점 링크 → 머리 문단 → 요약 상자 → 목차 → 조.
 * 머리 문단은 첫 h2 앞의 블록이고, 첫 h2가 summary면 다음 h2까지가 요약 상자다
 */
export function renderLegal(config: Config, page: MdPage, now?: number): Response {
  const path = `/${page.slug}`;
  const firstH2 = page.blocks.findIndex((b) => b.t === "h2");
  const intro = firstH2 < 0 ? page.blocks : page.blocks.slice(0, firstH2);
  let rest = firstH2 < 0 ? [] : page.blocks.slice(firstH2);
  let summary: SafeHtml | "" = "";
  const head = rest[0];
  if (head !== undefined && head.t === "h2" && head.id === LEGAL_SUMMARY_ID) {
    const next = rest.findIndex((b, i) => i > 0 && b.t === "h2");
    summary = legalSummary(head, rest.slice(1, next < 0 ? rest.length : next), `${page.slug}-summary`);
    rest = next < 0 ? [] : rest.slice(next);
  }
  const history = rest.find((b) => (b.t === "h2" || b.t === "h3") && b.id === LEGAL_HISTORY_ID);
  const dates = [
    page.effective === null ? "" : html`${COPY.effectiveLabel} <time class="num" datetime="${page.effective}">${dateText(page.effective)}</time>`,
    page.updated === null ? "" : html` · ${COPY.updatedLabel} <time class="num" datetime="${page.updated}">${dateText(page.updated)}</time>`,
    history === undefined || history.t !== "h2" && history.t !== "h3" ? "" : html` · <a href="#${history.id}">${history.text}</a>`,
  ];
  // 아직 시행되지 않은 판이면 머리에 예정 변경 안내(legal-change.ts)
  const pending = now === undefined ? "" : legalChangeNotice(pendingLegal(now).filter((p) => p.slug === page.slug));
  const body = html`${crumbs(path, page.title)}<h1>${page.title}</h1><p class="meta">${dates}</p>${pending}${renderBlocks(intro, `${page.slug}-intro`)}${summary}${legalToc(rest)}${withTocBack(rest, page.slug)}`;
  return htmlPage(config, 200, page.title, body, { shell: "docs", nav: { kind: "anon" }, path, index: true, docsNav: docsNav(path), ...(page.summary === null ? {} : { og: page.summary }) });
}

/**
 * HTML 404(ADR-0044·0046): 상태 셸, 공개 nav. 다른 상태 페이지와 같은 판(statusCard: 제목 → 본문 → 갈 곳 → 문의 메일)이고 제목 아이콘은 없다(ADR-0046 표).
 * 갈 곳은 처음으로·설치 파일·도움말이고 /docs 아래 주소면 문서 첫 화면이 맨 앞이다.
 * 요청 주소는 본문에 다시 쓰지 않는다(토큰이 실린 주소가 화면·로그에 남지 않게)
 */
export function renderNotFound(config: Config, pathname: string): Response {
  const links: readonly StatusLink[] = [
    ...(pathname === "/docs" || pathname.startsWith("/docs/") ? [{ href: "/docs", label: COPY.docsHome }] : []),
    { href: "/download", label: COPY.downloadsTitle },
    { href: "/help", label: COPY.helpTitle },
  ];
  // [처음으로]는 statusCard가 끝에 붙인다
  const body = statusCard({ head: html`<h1>${COPY.pageNotFound.title}</h1>`, body: html`<p>${COPY.pageNotFound.body}</p>`, links });
  // /docs 아래 주소의 404는 머리글 ‘문서’ 구역 표시를 유지한다(path는 aria-current에만 쓰고 화면에 쓰지 않는다. 색인하지 않아 og도 없다)
  const docs = pathname.startsWith("/docs/");
  return htmlPage(config, 404, COPY.pageNotFound.title, body, { shell: "status", nav: { kind: "anon" }, ...(docs ? { path: "/docs/" } : {}) });
}
