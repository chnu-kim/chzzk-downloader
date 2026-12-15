// 공개 읽기 페이지의 핸들러(docs/design/system/web.md §10, 계약 §2.4 끝, ADR-0035·0039·0041·0044). 자격은 없다(누구나 읽는다).
// 공개 페이지는 쿠키를 읽지 않는다: 머리글 nav는 로그인 여부와 무관한 공개 nav이고 DO를 부르지 않는다(ADR-0041).
import type { Ctx } from "../routes";
import { docOf, legalOf, renderDoc, renderDocsHome, renderLegal, renderNotFound } from "./docs-view";
import { renderHelp, renderLicenses } from "./reading-view";

/** GET /help */
export function help(_req: Request, ctx: Ctx): Response {
  return renderHelp(ctx.config);
}

/** GET /licenses */
export function licenses(_req: Request, ctx: Ctx): Response {
  return renderLicenses(ctx.config);
}

/** 정책 문서는 생성 모듈에 늘 있다(worker-gen legal이 둘 다 요구한다). 없으면 배포 사고라 404로 둔다 */
function legalPage(slug: "privacy" | "terms", ctx: Ctx): Response {
  const page = legalOf(slug);
  return page === undefined ? renderNotFound(ctx.config, `/${slug}`) : renderLegal(ctx.config, page);
}

/** GET /privacy */
export function privacy(_req: Request, ctx: Ctx): Response {
  return legalPage("privacy", ctx);
}

/** GET /terms */
export function terms(_req: Request, ctx: Ctx): Response {
  return legalPage("terms", ctx);
}

/** GET /docs */
export function docsHome(_req: Request, ctx: Ctx): Response {
  return renderDocsHome(ctx.config);
}

/** GET /docs/ → 301 /docs(정규 주소 하나) */
export function docsSlash(): Response {
  return new Response(null, { status: 301, headers: { Location: "/docs" } });
}

/** GET /docs/:slug. 모르는 slug는 HTML 404(값은 본문·로그에 다시 쓰지 않는다) */
export function doc(_req: Request, ctx: Ctx): Response {
  const page = docOf(ctx.params.slug ?? "");
  return page === undefined ? renderNotFound(ctx.config, "/docs/") : renderDoc(ctx.config, page);
}
