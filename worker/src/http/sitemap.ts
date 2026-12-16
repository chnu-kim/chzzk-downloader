// 검색 엔진용 색인 지도(사이트 개편, ADR-0042 구현 중 변경). 색인 정책(공개 페이지만 색인, 나머지 X-Robots-Tag: noindex)은 그대로이고,
// 색인하는 페이지의 정규 주소를 한곳에 모아 알린다. 본문은 설정의 출처 + 고정 경로뿐이라 요청과 무관하다(쿠키·R2·DO 0회).
import type { Ctx } from "../routes";
import { DOCS } from "./docs.generated";
import { LEGAL } from "./legal.generated";

/** 색인하는 페이지의 경로(htmlPage의 index: true인 페이지와 같다, sitemap.test가 대조한다) */
export function indexedPaths(): readonly string[] {
  return ["/", "/download", "/docs", ...DOCS.map((d) => `/docs/${d.slug}`), "/help", ...LEGAL.map((l) => `/${l.slug}`), "/licenses"];
}

const CACHE = "public, max-age=3600";

/** XML 글자 이스케이프(경로는 생성기가 [a-z0-9-]로 묶지만 출처는 설정 값이다) */
function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** GET /sitemap.xml */
export function sitemap(_req: Request, ctx: Ctx): Response {
  const urls = indexedPaths()
    .map((p) => `<url><loc>${xmlEscape(ctx.config.publicOrigin + p)}</loc></url>`)
    .join("");
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`;
  return new Response(body, { status: 200, headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": CACHE } });
}

/** GET /robots.txt: 막는 규칙 없이 지도 주소 한 줄(색인 제외는 페이지마다 X-Robots-Tag가 맡는다) */
export function robots(_req: Request, ctx: Ctx): Response {
  const body = `User-agent: *\nAllow: /\n\nSitemap: ${ctx.config.publicOrigin}/sitemap.xml\n`;
  return new Response(body, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": CACHE } });
}
