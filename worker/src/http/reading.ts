// 공개 읽기 페이지의 핸들러(docs/design/system/web.md §10, 계약 §2.4 끝, ADR-0035·0039·0041·0044). 자격은 없다(누구나 읽는다).
// 공개 페이지는 쿠키를 읽지 않는다: 머리글 nav는 로그인 여부와 무관한 공개 nav이고 DO를 부르지 않는다(ADR-0041).
import { ifNoneMatchHit } from "../core/conditional";
import type { Ctx } from "../routes";
import { pendingLegal } from "./legal-change";
import { docOf, legalOf, legalPriorOf, legalPriorPath, renderDoc, renderDocsHome, renderLegal, renderNotFound } from "./docs-view";
import { renderHelp, renderLicenses } from "./reading-view";

/**
 * 읽기 페이지의 캐시(사이트 개편, worker.md 구현 중 변경 117 (가)·3회차): 본문이 요청과 무관한 상수(쿠키·R2·DO 0회)라
 * 모든 응답 no-store(§4 공통)의 예외로 저장은 허락하되 쓰기 전에 늘 ETag로 다시 확인한다(no-cache). max-age로 그대로 쓰게 하면
 * 배포 직후 옛 HTML이 옛 해시 에셋(/assets/site.<옛 해시>.css, 지금 배포에 없어 404)을 가리켜 스타일 없는 페이지가 된다.
 * 다시 확인은 본문 없는 304라 비용이 거의 같다. 200만 바꾸고 404 같은 다른 상태는 그대로 둔다(no-store)
 */
export const STATIC_PAGE_CACHE = "public, no-cache";

/** 본문과 ETag를 isolate 안에 둔다: 본문은 설정(출처·인가 주소)과 경로가 같으면 늘 같다. 경로 수가 작아 넘치면 비운다 */
const MEMO = new Map<string, { readonly body: ArrayBuffer; readonly etag: string; readonly headers: readonly [string, string][] }>();
const MEMO_MAX = 64;

/** 200 본문의 SHA-256 앞 32자리를 ETag로 단다. If-None-Match가 맞으면(core/conditional: *·약한 비교·1024자 상한) 본문 없는 304 */
export async function cacheable(req: Request, render: () => Response, key: string): Promise<Response> {
  let m = MEMO.get(key);
  if (m === undefined) {
    const res = render();
    if (res.status !== 200) return res;
    const body = await res.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
    const etag = `"${[...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("")}"`;
    if (MEMO.size >= MEMO_MAX) MEMO.clear();
    m = { body, etag, headers: [...res.headers] };
    MEMO.set(key, m);
  }
  const headers = new Headers(m.headers);
  headers.set("Cache-Control", STATIC_PAGE_CACHE);
  headers.set("ETag", m.etag);
  if (ifNoneMatchHit(req.headers.get("If-None-Match"), m.etag)) {
    // 304는 200과 같은 머리(Cache-Control·ETag·보안 머리)를 그대로 싣고 본문만 비운다(RFC 9110 §15.4.5)
    return new Response(null, { status: 304, headers });
  }
  return new Response(m.body.slice(0), { status: 200, headers });
}

/** 메모 키: 본문을 바꾸는 설정 값(공개 출처·인가 주소, CSP·OG에 들어간다)과 경로 */
const keyOf = (ctx: Ctx, path: string): string => `${ctx.config.publicOrigin}|${ctx.config.authorizeUrl}|${path}`;

/** GET /help */
export function help(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, () => renderHelp(ctx.config), keyOf(ctx, "/help"));
}

/** GET /licenses */
export function licenses(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, () => renderLicenses(ctx.config), keyOf(ctx, "/licenses"));
}

/** 정책 문서는 생성 모듈에 늘 있다(worker-gen legal이 둘 다 요구한다). 없으면 배포 사고라 404로 둔다 */
function legalPage(slug: "privacy" | "terms", ctx: Ctx): Response {
  const page = legalOf(slug);
  return page === undefined ? renderNotFound(ctx.config, `/${slug}`) : renderLegal(ctx.config, page, ctx.now);
}

/** 정책 두 쪽의 메모 키: 시행일 전에는 예정 변경 안내가 있어 본문이 다르다(시행일이 지나면 다시 그린다) */
const legalKey = (ctx: Ctx, slug: "privacy" | "terms"): string => `${keyOf(ctx, `/${slug}`)}|${pendingLegal(ctx.now).some((p) => p.slug === slug) ? "pending" : "current"}`;

/** GET /privacy */
export function privacy(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, () => legalPage("privacy", ctx), legalKey(ctx, "privacy"));
}

/**
 * GET /privacy/:version(이슈 #338): 처리방침 이전 판. version은 그 판의 시행일(YYYY-MM-DD)이고 모르는 값은 HTML 404다
 * (값을 본문·로그에 다시 쓰지 않는다). 본문은 생성물 상수라 지금 판처럼 메모·ETag를 쓴다
 */
export function privacyPrior(req: Request, ctx: Ctx): Promise<Response> {
  const page = legalPriorOf("privacy", ctx.params.version ?? "");
  if (page === undefined) return Promise.resolve(renderNotFound(ctx.config, "/privacy/"));
  return cacheable(req, () => renderLegal(ctx.config, page, ctx.now, true), keyOf(ctx, legalPriorPath(page)));
}

/** GET /terms */
export function terms(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, () => legalPage("terms", ctx), legalKey(ctx, "terms"));
}

/** GET /docs */
export function docsHome(req: Request, ctx: Ctx): Promise<Response> {
  return cacheable(req, () => renderDocsHome(ctx.config), keyOf(ctx, "/docs"));
}

/** GET /docs/ → 301 /docs(정규 주소 하나) */
export function docsSlash(): Response {
  return new Response(null, { status: 301, headers: { Location: "/docs" } });
}

/** GET /docs/faq → 301 /help. 자주 묻는 질문은 각 글로 나눠 넣었다(2026-12-25). 밖에 걸린 옛 링크가 끊기지 않게 한다 */
export function docsFaq(): Response {
  return new Response(null, { status: 301, headers: { Location: "/help" } });
}

/** GET /docs/:slug. 모르는 slug는 HTML 404(값은 본문·로그에 다시 쓰지 않는다) */
export function doc(req: Request, ctx: Ctx): Promise<Response> {
  const page = docOf(ctx.params.slug ?? "");
  if (page === undefined) return Promise.resolve(renderNotFound(ctx.config, "/docs/"));
  return cacheable(req, () => renderDoc(ctx.config, page), keyOf(ctx, `/docs/${page.slug}`));
}
