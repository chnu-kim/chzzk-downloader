// 공개 읽기 페이지의 핸들러(docs/design/system/web.md §10, 계약 §2.4 끝, ADR-0035·0039·0041·0044). 자격은 없다(누구나 읽는다).
// 공개 페이지는 쿠키를 읽지 않는다: 머리글 nav는 로그인 여부와 무관한 공개 nav이고 DO를 부르지 않는다(ADR-0041).
import type { Ctx } from "../routes";
import { docOf, legalOf, renderDoc, renderDocsHome, renderLegal, renderNotFound } from "./docs-view";
import { renderHelp, renderLicenses } from "./reading-view";

/**
 * 읽기 페이지의 캐시(사이트 개편, worker.md 구현 중 변경 "공개 읽기 페이지 캐시"): 본문이 요청과 무관한 상수(쿠키·R2·DO 0회)라
 * 모든 응답 no-store(§4 공통)의 예외로 짧게 캐시하고 ETag로 다시 확인한다. 200만 바꾸고 404 같은 다른 상태는 그대로 둔다(no-store)
 */
export const STATIC_PAGE_CACHE = "public, max-age=300";

/** 200 본문의 SHA-256 앞 32자리를 ETag로 단다. If-None-Match가 같으면 본문 없는 304 */
export async function cacheable(req: Request, res: Response): Promise<Response> {
  if (res.status !== 200) return res;
  const body = await res.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
  const etag = `"${[...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("")}"`;
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", STATIC_PAGE_CACHE);
  headers.set("ETag", etag);
  const want = req.headers.get("If-None-Match");
  if (want !== null && want.split(",").some((t) => t.trim() === etag || t.trim() === `W/${etag}`)) {
    // 304는 200과 같은 머리(Cache-Control·ETag·보안 머리)를 그대로 싣고 본문만 비운다(RFC 9110 §15.4.5)
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { status: 200, headers });
}

/** GET /help */
export function help(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, renderHelp(ctx.config));
}

/** GET /licenses */
export function licenses(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, renderLicenses(ctx.config));
}

/** 정책 문서는 생성 모듈에 늘 있다(worker-gen legal이 둘 다 요구한다). 없으면 배포 사고라 404로 둔다 */
function legalPage(slug: "privacy" | "terms", ctx: Ctx): Response {
  const page = legalOf(slug);
  return page === undefined ? renderNotFound(ctx.config, `/${slug}`) : renderLegal(ctx.config, page);
}

/** GET /privacy */
export function privacy(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, legalPage("privacy", ctx));
}

/** GET /terms */
export function terms(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, legalPage("terms", ctx));
}

/** GET /docs */
export function docsHome(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, renderDocsHome(ctx.config));
}

/** GET /docs/ → 301 /docs(정규 주소 하나) */
export function docsSlash(): Response {
  return new Response(null, { status: 301, headers: { Location: "/docs" } });
}

/** GET /docs/:slug. 모르는 slug는 HTML 404(값은 본문·로그에 다시 쓰지 않는다) */
export function doc(req: Request, ctx: Ctx): Promise<Response> {
  const page = docOf(ctx.params.slug ?? "");
  return cacheable(req, page === undefined ? renderNotFound(ctx.config, "/docs/") : renderDoc(ctx.config, page));
}
