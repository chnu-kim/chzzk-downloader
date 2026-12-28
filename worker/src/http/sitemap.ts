// 검색 엔진용 색인 지도(사이트 개편, ADR-0042 구현 중 변경). 색인 정책(공개 페이지만 색인, 나머지 X-Robots-Tag: noindex)은 그대로이고,
// 색인하는 페이지의 정규 주소를 한곳에 모아 알린다. 본문은 설정의 출처 + 고정 경로뿐이라 요청과 무관하다(쿠키·R2·DO 0회).
import type { Ctx } from "../routes";
import { COPY } from "./copy";
import { DOCS, DOCS_NAV } from "./docs.generated";
import { LEGAL } from "./legal.generated";

/** 색인하는 페이지의 경로(htmlPage의 index: true인 페이지와 같다, sitemap.test가 대조한다) */
export function indexedPaths(): readonly string[] {
  return ["/", "/download", "/docs", ...DOCS.map((d) => `/docs/${d.slug}`), "/help", ...LEGAL.map((l) => `/${l.slug}`), "/licenses"];
}

const CACHE = "public, max-age=3600";

/**
 * 경로마다 원천의 날짜(YYYY-MM-DD): 내용이 마지막으로 바뀐 날(원천의 updated)만 쓴다. 정책의 시행일은 미래일 수 있어(시행 7·30일 전 게시)
 * lastmod로 내지 않는다(sitemap-future-lastmod, 사이트 개편 4회차). 원천에 날짜가 없는 페이지(/·/download·/help·/licenses)는 null
 */
export function lastModOf(path: string): string | null {
  const doc = path.startsWith("/docs/") ? DOCS.find((d) => `/docs/${d.slug}` === path) : undefined;
  if (doc !== undefined) return doc.updated;
  const legal = LEGAL.find((l) => `/${l.slug}` === path);
  if (legal === undefined) return null;
  return legal.updated;
}

/** XML 글자 이스케이프(경로는 생성기가 [a-z0-9-]로 묶지만 출처는 설정 값이다) */
function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** GET /sitemap.xml */
export function sitemap(_req: Request, ctx: Ctx): Response {
  const urls = indexedPaths()
    .map((p) => {
      // 갱신 신호: 원천에 날짜가 있는 장만 lastmod를 단다(날짜를 지어내지 않는다)
      const mod = lastModOf(p);
      return `<url><loc>${xmlEscape(ctx.config.publicOrigin + p)}</loc>${mod === null ? "" : `<lastmod>${mod}</lastmod>`}</url>`;
    })
    .join("");
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
  return new Response(body, { status: 200, headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": CACHE } });
}

/**
 * 크롤러가 열지 않을 경로(ADR-0042, 사이트 개편 5회차에 좁혔다). 받아 가면 비용이 드는 경로만 막는다: 설치 파일(/releases/·/releases-mac/, 요청마다
 * Worker → R2 GET이고 파일 하나가 수십 MB), 로그인 흐름(/auth/, 흐름 행을 만들거나 치지직으로 보낸다), 앱 API·업데이트.
 * 사람이 여는 색인하지 않는 화면(/me·/admin·/invite/)은 막지 않는다: robots로 막으면 크롤러가 응답을 받지 않아 X-Robots-Tag: noindex를
 * 끝내 보지 못하고, 머리글 링크만으로 ‘정보 없음’ 결과로 색인될 수 있다(noindex는 크롤링을 허락해야 작동한다)
 */
export const ROBOTS_DISALLOW = ["/releases/", "/releases-mac/", "/auth/", "/api/", "/update/"] as const;

/** GET /robots.txt: 막는 경로 + 지도 주소 한 줄 */
export function robots(_req: Request, ctx: Ctx): Response {
  const body = `User-agent: *\n${ROBOTS_DISALLOW.map((p) => `Disallow: ${p}\n`).join("")}Allow: /\n\nSitemap: ${ctx.config.publicOrigin}/sitemap.xml\n`;
  return new Response(body, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": CACHE } });
}

/** /llms.txt의 링크 한 줄: 경로·이름(페이지 제목)·설명(페이지의 og 요지) */
export interface LlmsLink {
  readonly path: string;
  readonly title: string;
  readonly summary: string;
}

/** 원천의 요지(문서·정책 모두 늘 있다, 생성기가 확인한다). 없으면 생성물이 깨진 것이라 던진다 */
function pageOf(path: string, pages: readonly { readonly slug: string; readonly title: string; readonly summary: string | null }[], slug: string): LlmsLink {
  const p = pages.find((x) => x.slug === slug);
  if (p === undefined || p.summary === null) throw new Error(`llms.txt: ${path}의 요지가 없다`);
  return { path, title: p.title, summary: p.summary };
}

/**
 * /llms.txt의 절(ADR-0803). 색인하는 공개 페이지만, 각 한 번씩(indexedPaths와 같은 집합이다, seo.test가 대조한다).
 * 제목·설명은 화면에 이미 있는 문구(페이지 제목·og 요지)를 그대로 쓴다. 문서 묶음은 문서 첫 화면(DOCS_NAV)의 순서다
 */
export function llmsSections(): readonly { readonly title: string; readonly links: readonly LlmsLink[] }[] {
  const docs = DOCS_NAV.map((g) => ({
    title: g.title,
    links: g.items.map((i) => {
      if (i.summary === null) throw new Error(`llms.txt: ${i.href}의 요지가 없다`);
      return { path: i.href, title: i.title, summary: i.summary };
    }),
  }));
  return [
    {
      title: COPY.llmsSections.app,
      links: [
        { path: "/", title: COPY.siteTitle, summary: COPY.ogDescription },
        { path: "/download", title: COPY.downloadsTitle, summary: COPY.downloadOg },
        { path: "/docs", title: COPY.docsTitle, summary: COPY.docsIntro },
      ],
    },
    ...docs,
    {
      title: COPY.llmsSections.policy,
      links: [
        pageOf("/terms", LEGAL, "terms"),
        pageOf("/privacy", LEGAL, "privacy"),
        { path: "/licenses", title: COPY.licensesTitle, summary: COPY.licensesIntro },
      ],
    },
  ];
}

/**
 * GET /llms.txt(ADR-0803, llmstxt.org v2.1 형식): H1 사이트 이름, 인용 요지 한 줄, 절마다 `- [이름](절대 주소): 설명`.
 * 링크는 HTML 페이지다(.md 사본은 두지 않는다). 크롤링 허가·차단은 robots.txt가 하고 이 파일은 안내만 한다
 */
export function llmsTxt(_req: Request, ctx: Ctx): Response {
  const origin = ctx.config.publicOrigin;
  const sections = llmsSections()
    .map((s) => `## ${s.title}\n\n${s.links.map((l) => `- [${l.title}](${origin}${l.path}): ${l.summary}`).join("\n")}\n`)
    .join("\n");
  const body = `# ${COPY.siteTitle}\n\n> ${COPY.ogDescription}\n\n${sections}`;
  return new Response(body, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": CACHE } });
}
