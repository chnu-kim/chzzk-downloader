// 랜딩 `/`·설치 파일 `/download`·내 기기 `/me`·웹 로그아웃(docs/design/worker.md §8.2·§9.5, 구현 중 변경 38, ADR-0038·0043·0045).
// 랜딩과 /download는 공개 페이지라 쿠키를 읽지 않는다(DO 0회, ADR-0041). /me만 웹 세션·flash를 읽는다(R2 0회).
// R2 호출: 랜딩·/download는 2회 이하(latest.json은 isolate 캐시 60초, SHA256SUMS는 /releases와 같은 캐시).
import { entryContext } from "../core/entry";
import { LATEST_KEY } from "../core/keys";
import { type LandingRow, landingRows, type LatestView, parseLatestView } from "../core/landing";
import { clearCookie } from "../core/cookies";
import { Lru } from "../core/lru";
import { isId } from "../core/token";
import type { Ctx } from "../routes";
import { COPY } from "./copy";
import { flashCookie, readFlash } from "./flash";
import { renderDownload, renderLanding } from "./landing-view";
import { renderMe } from "./me-view";
import { NEXT, noticePage } from "./pages";
import { releaseBucket } from "./r2";
import { loadSums } from "./releases";
import { guardWebPost, memberNav, readWebSession, seeOther, setCookieHeaders } from "./web-session";
import { LATEST_MAX } from "./update";

export const LATEST_VIEW_TTL_MS = 60_000;
/** 랜딩 전용 latest.json 요약 캐시(isolate마다). /update와 공유하지 않는다: 그쪽은 롤백 직후에도 맞아야 한다 */
export const LATEST_VIEW_CACHE = new Lru<"latest", { readonly at: number; readonly view: LatestView }>(1);

export type Downloads =
  | { readonly kind: "none" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "ok"; readonly version: string; readonly pubDate: string | null; readonly rows: readonly LandingRow[] };

const unavailable = (ctx: Ctx, reason: string, errorName?: string): Downloads => {
  ctx.log("landing.release_unavailable", { level: "warn", reason, ...(errorName === undefined ? {} : { errorName }) });
  return { kind: "unavailable" };
};

async function latestView(ctx: Ctx): Promise<LatestView> {
  const hit = LATEST_VIEW_CACHE.get("latest");
  if (hit !== undefined && hit.at <= ctx.now && ctx.now - hit.at < LATEST_VIEW_TTL_MS) return hit.view;
  const obj = await releaseBucket(ctx.env).get(LATEST_KEY, null);
  let view: LatestView;
  if (obj === null) view = { kind: "none" };
  else if (obj.size > LATEST_MAX) {
    await obj.body.cancel();
    view = { kind: "invalid" };
  } else view = parseLatestView(new Uint8Array(await obj.arrayBuffer()));
  LATEST_VIEW_CACHE.set("latest", { at: ctx.now, view });
  return view;
}

/**
 * 설치 파일 표. R2가 던져도(바인딩 오류·일시 장애) 랜딩·/download는 200이고
 * 표만 "불러오지 못함"이다(구현 중 변경 38 (가)). 던진 결과는 캐시하지 않는다
 */
export async function loadDownloads(ctx: Ctx): Promise<Downloads> {
  try {
    return await readDownloads(ctx);
  } catch (e) {
    return unavailable(ctx, "r2", e instanceof Error ? e.name : "unknown");
  }
}

async function readDownloads(ctx: Ctx): Promise<Downloads> {
  const view = await latestView(ctx);
  if (view.kind === "none") return { kind: "none" };
  if (view.kind === "invalid") return unavailable(ctx, "latest_invalid");
  const sums = await loadSums(releaseBucket(ctx.env), view.version);
  if (sums === null) return unavailable(ctx, "sums");
  const rows = landingRows(view.version, sums);
  if (rows.length === 0) return unavailable(ctx, "no_rows");
  return { kind: "ok", version: view.version, pubDate: view.pubDate, rows };
}

/** GET /: 띠 셸, 늘 200. 진입 맥락(UA)과 설치 파일만 읽는다. 쿠키·쿼리는 읽지 않는다(같은 주소는 누구에게나 같은 본문) */
export async function landing(req: Request, ctx: Ctx): Promise<Response> {
  return renderLanding(ctx.config, { entry: entryContext(req.headers), downloads: await loadDownloads(ctx) });
}

/** GET /download: 문서 셸, 늘 200. 랜딩과 같은 설치 파일 데이터(같은 캐시) */
export async function download(req: Request, ctx: Ctx): Promise<Response> {
  return renderDownload(ctx.config, { entry: entryContext(req.headers), downloads: await loadDownloads(ctx) });
}

/**
 * GET /me: 늘 200. 웹 세션이 없으면 로그인 안내와 [치지직으로 로그인], 있으면 내 기기 표(DO 1회).
 * flash(303 뒤 알림)는 한 번 그리고 같은 응답에서 지운다. 형식 밖·끝난 세션 쿠키도 여기서 지운다
 */
export async function mePage(req: Request, ctx: Ctx): Promise<Response> {
  const r = await readWebSession(req, ctx);
  const f = readFlash(req, ctx.cookies);
  const headers = setCookieHeaders([r.ok ? null : r.clear, f.clear]);
  const base = { flash: f.kind, ...(headers === undefined ? {} : { headers }) } as const;
  if (!r.ok) return renderMe(ctx.config, { ...base, nav: { kind: "anon" }, member: null });
  const devices = await ctx.store.mySessions(r.s.channelId, ctx.now);
  return renderMe(ctx.config, { ...base, nav: memberNav(r.s), member: { csrf: r.s.csrf, currentSessionId: r.s.sessionId, expiresAt: r.s.expiresAt, devices } });
}

/**
 * POST /me/sessions/:id/revoke: 자기(로그인 채널) 세션만 끊긴다. 지금 브라우저의 세션이면 쿠키도 지운다.
 * URL에 세션 id가 실리는 quiet 경로다(routes.ts): 성공 이벤트(me.revoke_session)는 revokeMine RPC가 남기고 404는 남기지 않는다(구현 중 변경 43)
 */
export async function meRevoke(req: Request, ctx: Ctx): Promise<Response> {
  const g = await guardWebPost(req, ctx, { admin: false });
  if (!g.ok) return g.response;
  const id = ctx.params.id;
  // 404는 형식이 틀린 경로 값에만 쓴다
  if (!isId(id)) return noticePage(ctx.config, 404, COPY.notFound.title, COPY.notFound.body, { nav: memberNav(g.s), links: [NEXT.me] });
  // 이미 끊겼거나 없는 대상은 오류가 아니다(멱등): 내 기기로 보내고 "이미 처리되었습니다"를 한 번 알린다
  if (!(await ctx.store.revokeMine(g.s.channelId, id, ctx.now))) return seeOther("/me", [flashCookie(ctx.cookies, "alreadyDone")]);
  return seeOther("/me", id === g.s.sessionId ? [clearCookie(ctx.cookies, "session")] : []);
}

/** POST /auth/web/logout */
export async function webLogout(req: Request, ctx: Ctx): Promise<Response> {
  const g = await guardWebPost(req, ctx, { admin: false });
  if (!g.ok) return g.response;
  await ctx.store.revoke(g.s.sessionId, "logout", g.s.channelId, ctx.now);
  ctx.log("auth.web.logout", { route: ctx.route });
  // 로그아웃 뒤에는 비로그인 내 기기(spec-ia S3 왕복)
  return seeOther("/me", [clearCookie(ctx.cookies, "session")]);
}
