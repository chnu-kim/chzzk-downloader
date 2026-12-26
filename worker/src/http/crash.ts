// 크래시 보고 받기·관리자 조회(UI 개편 F2-M1, 결정 DC-F2.2·F2.3·F2.9·F2.10, worker.md 구현 중 변경 123).
//
// POST /api/crash: Bearer 앱 access만 본다(쿠키는 보지 않는다). 순서: Bearer 형식(무토큰 401, DO 호출 0) → Content-Type(400)
// → 본문 크기(4 KiB 초과 413) → JSON·허용 목록 스키마(400) → DO 한 번(세션 유효성은 check와 같은 판정·세션당 하루 5·하루 500·저장) → 201.
// 거절 어느 단계든 저장 0. 로그는 route·status·reason enum만(본문 값·토큰·세션은 싣지 않는다).
// GET /admin/crash: 관리자 웹 세션만. 그 밖(익명·앱·웹·CI·쓰레기·부트스트랩)은 모두 같은 403 forbidden JSON이다(DC-F2.10).
import { CRASH_BODY_MAX, parseCrashReport } from "../core/crash";
import { bearer, isToken, sha256Hex } from "../core/token";
import type { Ctx } from "../routes";
import { isJsonContentType, readCappedResult } from "./request";
import { errorJson, json } from "./respond";
import { readWebSession } from "./web-session";

const reject = (ctx: Ctx, status: number, code: string, reason: string): Response => {
  ctx.log("crash.rejected", { level: "warn", route: ctx.route, status, reason });
  return errorJson(status, code);
};

/** POST /api/crash */
export async function crashPost(req: Request, ctx: Ctx): Promise<Response> {
  const a = bearer(req.headers.get("Authorization"));
  if (!isToken("access", a)) return reject(ctx, 401, "invalid_token", "no_token");
  if (!isJsonContentType(req)) {
    await req.body?.cancel().catch(() => {});
    return reject(ctx, 400, "bad_request", "unsupported_type");
  }
  const body = await readCappedResult(req, CRASH_BODY_MAX);
  if (body.kind === "too_large") return reject(ctx, 413, "too_large", "too_large");
  if (body.kind === "bad_utf8") return reject(ctx, 400, "bad_request", "bad_body");
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.text);
  } catch {
    return reject(ctx, 400, "bad_request", "bad_body");
  }
  const report = parseCrashReport(parsed);
  if (report === null) return reject(ctx, 400, "bad_request", "bad_schema");
  const r = await ctx.store.crashReport(await sha256Hex(a), report, ctx.config.adminChannelIds, ctx.now);
  if (r.ok) {
    ctx.log("crash.accepted", { route: ctx.route, status: 201 });
    return new Response(null, { status: 201 });
  }
  switch (r.code) {
    case "rate_limited":
      return reject(ctx, 429, "rate_limited", r.reason);
    case "not_allowed":
      return reject(ctx, 403, "not_allowed", "not_allowed");
    case "bad_request":
      return reject(ctx, 400, "bad_request", "bad_schema");
    default:
      return reject(ctx, 401, r.code, r.code);
  }
}

/** GET /admin/crash */
export async function adminCrash(req: Request, ctx: Ctx): Promise<Response> {
  if (ctx.config.adminChannelIds.length === 0) return reject(ctx, 403, "forbidden", "bootstrap");
  const r = await readWebSession(req, ctx);
  if (!r.ok) return reject(ctx, 403, "forbidden", "no_session");
  if (!r.s.isAdmin) return reject(ctx, 403, "forbidden", "not_admin");
  const reports = await ctx.store.crashView(ctx.now);
  return json(200, { reports });
}
