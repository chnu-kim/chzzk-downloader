// 경로 표(데이터)와 진입 처리(docs/design/worker.md §4). 라우터 의존성 없이 표 + 정확한 경로 비교다.
//
// /health, 로그인 흐름(/auth/*, 앱은 루프백 수령 /auth/redeem, /auth/poll은 비석), 앱 세션(/auth/refresh·/auth/logout·/api/me), 릴리스 읽기(/update/:current·/releases/**·/releases-mac/**),
// 랜딩(/)·설치 파일(/download)·에셋(/assets/:file, /favicon.ico)·웹 로그아웃·내 기기(/me, /me/*)·관리(/admin*)·서비스 공지(/notice)·읽기 페이지(/help·/privacy·/privacy/:version·/terms·/licenses)·문서(/docs·/docs/:slug),
// 초대(/invite/:token·start·accept)·편집자 완료·그만두기(/me/delegations/*)·앱 편집자 API(/api/editors/*·/api/delegations/leave). auth 값(자격 종류 §4)으로 자격 × 경로 행렬 테스트를 만든다(§4.5).
// 처리 순서: 설정 검사(실패하면 모든 경로 500, /health는 503) → 요청 출처 = PUBLIC_ORIGIN → 경로 표 → 핸들러.
// 표에 없는 경로: GET·HEAD이고 API 접두(JSON_PREFIXES)로 시작하지 않으면 HTML 404, 그 밖은 JSON not_found(ADR-0044).
// HEAD: 표에 HEAD 행이 없어도 GET 화면 경로(HEAD_AS_GET)는 GET 핸들러를 돌린 뒤 본문을 버린다(RFC 9110 §9.3.2, 사이트 개편 ADR-0044 갱신).
// 끝 '/': GET·HEAD이고 끝 '/'를 뗀 경로가 GET 화면 경로와 맞으면 301로 정규 주소에 보낸다(쿼리는 버린다, /docs/ 예외를 일반화).
// 패턴의 ":이름" 조각은 비어 있지 않은 조각 하나와 맞는다(디코드하지 않는다. 값 검사는 핸들러가 한다, 구현 중 변경 27 (마)).

import { type Config, CALLBACK_PATH, loadConfig } from "./config";
import { type CookieSpec, cookieSpec } from "./core/cookies";
import { type Logger, log, silent } from "./core/log";
import { asset, faviconAlias } from "./http/assets";
import { adminAllow, adminAutoAllow, adminDeniedAllow, adminDeniedDismiss, adminDisallow, adminDisallowConfirm, adminPage, adminRevokeSession } from "./http/admin";
import { authRedeem, authStart, callback, claimCancel, done, inviteStart, loginContinue, loginPageGet, pollGone, termsGet, termsPost, webStart } from "./http/auth";
import { adminCrash, crashPost } from "./http/crash";
import { delegationsLeave, editorsInvite, editorsRemove } from "./http/editors";
import { delegationDone, delegationLeave, inviteAccept, inviteGet } from "./http/invite";
import { health } from "./http/health";
import { renderNotFound } from "./http/docs-view";
import { COPY } from "./http/copy";
import { linkGonePage, NEXT, noticePage, serverErrorPage } from "./http/pages";
import { inviteGonePage } from "./http/invite-view";
import { llmsTxt, robots, sitemap } from "./http/sitemap";
import { download, landing, meErase, meErasePage, mePage, meRevoke, webLogout } from "./http/landing";
import { notice } from "./http/notice";
import { doc, docsFaq, docsHome, docsSlash, help, licenses, privacy, privacyPrior, terms } from "./http/reading";
import { errorJson, json, withCommonHeaders } from "./http/respond";
import { logout, me, refresh } from "./http/session";
import { update } from "./http/update";
import { releases } from "./http/releases";
import { AUTH_STORE_NAME, type AuthStore } from "./store/AuthStore";

/** 자격 종류(§4): 없음 · F(흐름 쿠키) · A(앱 access) · R(본문 refresh) · A 또는 R · release(A·CI·없음 = 설치 파일만, 구현 중 변경 113) · update(A·CI) · web_optional(W 선택) · web(W) · admin(W+admin) */
export type Auth = "none" | "flow" | "app" | "refresh" | "app_or_refresh" | "release" | "update" | "web_optional" | "web" | "admin";
export type Method = "GET" | "HEAD" | "POST";

export interface Ctx {
  readonly config: Config;
  readonly env: Env;
  /** 요청 시각(epoch ms). 시간은 늘 주입한다 */
  readonly now: number;
  /** 경로 패턴의 ":이름" 값(디코드하지 않은 조각) */
  readonly params: Readonly<Record<string, string>>;
  readonly store: DurableObjectStub<AuthStore>;
  readonly cookies: CookieSpec;
  /** 경로 표의 패턴(로그 route 필드) */
  readonly route: string;
  /** 이 요청의 로거. quiet 경로면 아무것도 하지 않는다(핸들러는 core/log를 직접 부르지 않는다, 구현 중 변경 43) */
  readonly log: Logger;
}

export interface Route {
  readonly method: Method;
  readonly pattern: string;
  readonly auth: Auth;
  readonly handler: (req: Request, ctx: Ctx) => Response | Promise<Response>;
  /**
   * URL(경로·쿼리)에 로그 금지 값(§14: code·state·handle, 채널 id, 세션 id 전체)이 실린다. Workers Logs가 Worker 호출의 로그 줄마다
   * 요청 URL 전체를 붙이므로(W9 실측) 이 경로의 Worker 호출에서는 로그 줄이 하나도 나가지 않는다: config.error·http.internal도
   * 남기지 않고 Ctx.log는 아무것도 하지 않는다. 남길 이벤트는 DO RPC가 남긴다(구현 중 변경 43)
   */
  readonly quiet?: true;
}

export const HEALTH_PATH = "/health";

export const ROUTES: readonly Route[] = [
  { method: "GET", pattern: HEALTH_PATH, auth: "none", handler: health },
  { method: "POST", pattern: "/auth/start", auth: "none", handler: authStart },
  { method: "GET", pattern: "/auth/login/:handle", auth: "none", handler: loginPageGet, quiet: true },
  { method: "POST", pattern: "/auth/login/:handle", auth: "none", handler: loginContinue, quiet: true },
  { method: "POST", pattern: "/auth/web/start", auth: "none", handler: webStart },
  { method: "GET", pattern: CALLBACK_PATH, auth: "flow", handler: callback, quiet: true },
  { method: "GET", pattern: "/auth/done", auth: "none", handler: done },
  // 이용약관 동의(ADR-0802). 세션 없이 F 쿠키가 증거이고 URL에 값이 없다
  { method: "GET", pattern: "/auth/terms", auth: "flow", handler: termsGet },
  { method: "POST", pattern: "/auth/terms", auth: "flow", handler: termsPost },
  { method: "POST", pattern: "/auth/redeem", auth: "none", handler: authRedeem },
  { method: "POST", pattern: "/auth/poll", auth: "none", handler: pollGone },
  { method: "POST", pattern: "/auth/refresh", auth: "refresh", handler: refresh },
  { method: "POST", pattern: "/auth/logout", auth: "app_or_refresh", handler: logout },
  { method: "GET", pattern: "/api/me", auth: "app", handler: me },
  { method: "GET", pattern: "/update/:current", auth: "update", handler: update },
  { method: "GET", pattern: "/releases/**", auth: "release", handler: releases },
  { method: "HEAD", pattern: "/releases/**", auth: "release", handler: releases },
  // 맥 줄(구현 중 변경 137): 폴더만 다르고 같은 핸들러다
  { method: "GET", pattern: "/releases-mac/**", auth: "release", handler: releases },
  { method: "HEAD", pattern: "/releases-mac/**", auth: "release", handler: releases },
  // 공개 페이지는 쿠키를 읽지 않는다(ADR-0041): 랜딩·설치 파일·문서·정책. 내 기기만 웹 세션을 본다(ADR-0043)
  { method: "GET", pattern: "/", auth: "none", handler: landing },
  { method: "GET", pattern: "/download", auth: "none", handler: download },
  { method: "GET", pattern: "/me", auth: "web_optional", handler: mePage },
  { method: "GET", pattern: "/assets/:file", auth: "none", handler: asset },
  { method: "POST", pattern: "/auth/web/logout", auth: "web", handler: webLogout },
  { method: "POST", pattern: "/me/sessions/:id/revoke", auth: "web", handler: meRevoke, quiet: true },
  // 내 정보 지우기(사이트 개편 4회차): 확인 판과 실행. 경로에 값이 없다
  { method: "GET", pattern: "/me/erase", auth: "web", handler: meErasePage },
  { method: "POST", pattern: "/me/erase", auth: "web", handler: meErase },
  { method: "GET", pattern: "/admin", auth: "admin", handler: adminPage },
  { method: "POST", pattern: "/admin/allow", auth: "admin", handler: adminAllow },
  { method: "POST", pattern: "/admin/disallow", auth: "admin", handler: adminDisallow },
  { method: "POST", pattern: "/admin/auto-allow", auth: "admin", handler: adminAutoAllow },
  { method: "POST", pattern: "/admin/sessions/:id/revoke", auth: "admin", handler: adminRevokeSession, quiet: true },
  { method: "POST", pattern: "/admin/denied/:channelId/allow", auth: "admin", handler: adminDeniedAllow, quiet: true },
  { method: "POST", pattern: "/admin/denied/:channelId/dismiss", auth: "admin", handler: adminDeniedDismiss, quiet: true },
  // 서비스 공지(R2 service/notice.json, 계약 §2.8). 앱이 읽는 것은 이후 단계다
  { method: "GET", pattern: "/notice", auth: "none", handler: notice },
  // 아이콘 에셋의 별칭(해시 없는 주소의 직접 요청, 계약 §2.3)
  { method: "GET", pattern: "/favicon.ico", auth: "none", handler: faviconAlias },
  // 차단 확인 페이지(예전의 허가 빼기, D54, 계약 §2.5). URL에 채널 ID가 실려 quiet이다. 상태를 바꾸지 않는 GET이다
  { method: "GET", pattern: "/admin/:channelId/disallow", auth: "admin", handler: adminDisallowConfirm, quiet: true },
  // 읽기 페이지(도움말·개인정보 처리방침·오픈소스 라이선스, 계약 §5). 자격 없이 누구나 읽는다
  { method: "GET", pattern: "/help", auth: "none", handler: help },
  { method: "GET", pattern: "/privacy", auth: "none", handler: privacy },
  // 처리방침 이전 판(이슈 #338): :version은 그 판의 시행일(YYYY-MM-DD). 모르는 값은 HTML 404, 색인하지 않는다
  { method: "GET", pattern: "/privacy/:version", auth: "none", handler: privacyPrior },
  { method: "GET", pattern: "/licenses", auth: "none", handler: licenses },
  { method: "GET", pattern: "/terms", auth: "none", handler: terms },
  // 사용자 문서(ADR-0039). /docs/는 301 /docs, 모르는 slug는 HTML 404
  { method: "GET", pattern: "/docs", auth: "none", handler: docsHome },
  { method: "GET", pattern: "/docs/", auth: "none", handler: docsSlash },
  { method: "GET", pattern: "/docs/faq", auth: "none", handler: docsFaq },
  { method: "GET", pattern: "/docs/:slug", auth: "none", handler: doc },
  // 검색 엔진용(ADR-0042 갱신): 색인 지도와 그 주소를 알리는 robots.txt
  { method: "GET", pattern: "/sitemap.xml", auth: "none", handler: sitemap },
  { method: "GET", pattern: "/robots.txt", auth: "none", handler: robots },
  // AI 도구용 사이트 안내(ADR-0803): 색인 페이지의 제목·요지 목록
  { method: "GET", pattern: "/llms.txt", auth: "none", handler: llmsTxt },
  // 편집자 위임(delegation.md §5·§8.3, 구현 중 변경 106). 초대 토큰이 URL에 실리는 셋은 quiet다. 완료 경로는 /invite/done이 아니라
  // /me/delegations/done/:owner다(/invite/ 아래는 모두 quiet이고 /invite/done은 /invite/:token과 겨룬다). 수락이 맺은 위임의 주인 채널 ID가
  // 경로에 실려 quiet다(106 (차) ③). 그만두기 POST는 주인을 본문으로 받아 quiet가 아니다
  { method: "GET", pattern: "/invite/:token", auth: "web_optional", handler: inviteGet, quiet: true },
  { method: "POST", pattern: "/invite/:token/start", auth: "none", handler: inviteStart, quiet: true },
  { method: "POST", pattern: "/invite/:token/accept", auth: "web", handler: inviteAccept, quiet: true },
  { method: "GET", pattern: "/me/delegations/done/:owner", auth: "web", handler: delegationDone, quiet: true },
  { method: "POST", pattern: "/me/delegations/leave", auth: "web", handler: delegationLeave },
  { method: "POST", pattern: "/api/editors/invite", auth: "app", handler: editorsInvite },
  { method: "POST", pattern: "/api/editors/remove", auth: "app", handler: editorsRemove },
  { method: "POST", pattern: "/api/delegations/leave", auth: "app", handler: delegationsLeave },
  // 거부 페이지의 [초대 취소](106 (차) ②). 세션 없이 F 쿠키가 증거다. 경로는 pages.ts CLAIM_CANCEL_PATH와 같다
  { method: "POST", pattern: "/auth/claim/cancel", auth: "flow", handler: claimCancel },
  // 크래시 보고(UI 개편 F2-M1, 구현 중 변경 123): 앱이 동의한 보고만 보내고 관리자만 JSON으로 읽는다. 둘 다 URL에 값이 없다
  { method: "POST", pattern: "/api/crash", auth: "app", handler: crashPost },
  { method: "GET", pattern: "/admin/crash", auth: "admin", handler: adminCrash },
];

/** "/**"로 끝나는 패턴은 앞부분 뒤의 비지 않은 나머지와 맞는다(조각 수 무관, 디코드하지 않는다). 그 밖에는 패턴 조각 수 = 경로 조각 수, ":이름"은 비지 않은 조각 하나(디코드하지 않는다), 나머지는 글자 그대로 */
export function matchPattern(pattern: string, pathname: string): Record<string, string> | null {
  // params["**"] = 나머지
  if (pattern.endsWith("/**")) {
    const prefix = pattern.slice(0, -2);
    return pathname.startsWith(prefix) && pathname.length > prefix.length ? { "**": pathname.slice(prefix.length) } : null;
  }
  const want = pattern.split("/");
  const got = pathname.split("/");
  if (want.length !== got.length) return null;
  const params: Record<string, string> = {};
  for (const [i, w] of want.entries()) {
    const g = got[i] ?? "";
    if (w.startsWith(":")) {
      if (g === "") return null;
      params[w.slice(1)] = g;
    } else if (w !== g) return null;
  }
  return params;
}

/**
 * 표에 없는 GET이 JSON not_found로 남는 접두(앱·도구가 읽는 API·로그인 흐름·업데이트·설치 파일·에셋, 끝 '/'를 뗀 주소 자체도). 그 밖의 GET은 HTML 404다
 * (ADR-0044, Accept로 가르지 않는다). 사람만 여는 화면 접두(/me/·/admin/·/invite/)는 넣지 않는다: 잘린 주소도 사람에게 HTML로 답한다(사이트 개편 3회차)
 */
export const JSON_PREFIXES: readonly string[] = ["/api/", "/auth/", "/update/", "/releases/", "/releases-mac/", "/assets/"];

/** 초대 주소 접두. 표에 없는 그 아래 GET(메신저가 잘라 붙인 주소 등)은 404 페이지가 아니라 쓸 수 없는 초대 판이다(값은 다시 쓰지 않는다) */
const INVITE_PREFIX = "/invite/";

/**
 * 사람이 브라우저로 여는 화면 경로(GET 페이지와 웹 폼 POST). 핸들러가 던지면 JSON internal 대신 HTML 서버 오류 페이지다(spec-ia §7.6 5xx 공통).
 * 앱·도구가 읽는 경로(JSON·바이너리·리디렉션만 내는 콜백)는 넣지 않는다: 계속 JSON internal이다. 키는 "메서드 패턴"이고 모두 ROUTES에 있어야 한다(routes.test)
 */
export const PAGE_ROUTES: ReadonlySet<string> = new Set([
  "GET /auth/login/:handle",
  "POST /auth/login/:handle",
  "POST /auth/web/start",
  "GET /auth/done",
  "GET /auth/terms",
  "POST /auth/terms",
  "POST /auth/claim/cancel",
  "GET /",
  "GET /download",
  "GET /me",
  "POST /auth/web/logout",
  "POST /me/sessions/:id/revoke",
  "GET /me/erase",
  "POST /me/erase",
  "GET /admin",
  "POST /admin/allow",
  "POST /admin/disallow",
  "POST /admin/auto-allow",
  "POST /admin/sessions/:id/revoke",
  "POST /admin/denied/:channelId/allow",
  "POST /admin/denied/:channelId/dismiss",
  "GET /admin/:channelId/disallow",
  "GET /help",
  "GET /privacy",
  "GET /privacy/:version",
  "GET /licenses",
  "GET /terms",
  "GET /docs",
  "GET /docs/:slug",
  "GET /invite/:token",
  "POST /invite/:token/start",
  "POST /invite/:token/accept",
  "GET /me/delegations/done/:owner",
  "POST /me/delegations/leave",
]);

/** 표에 없는 경로의 응답 모양. HEAD는 GET과 같이 가른다(본문은 route가 버린다) */
export const notFoundKind = (method: string, pathname: string): "page" | "json" =>
  (method === "GET" || method === "HEAD") && !JSON_PREFIXES.some((p) => pathname.startsWith(p) || pathname === p.slice(0, -1)) ? "page" : "json";

/**
 * HEAD를 GET 핸들러로 답하는 경로(본문과 Set-Cookie를 버린다, handle): GET 화면·읽기 경로와 에셋·검색 엔진 파일.
 * 세션을 읽는 화면(/me·/admin·초대)도 GET과 같은 DO 호출을 하지만 쿠키를 바꾸지 않으므로 다음 GET이 보는 상태는 같다.
 * 로그인 흐름(/auth/*: 콜백은 code를 쓰고, 로그인·완료 페이지는 흐름을 읽는다)과 앱·도구 API는 넣지 않는다(405 그대로)
 */
export const HEAD_AS_GET: ReadonlySet<string> = new Set([
  "/",
  "/download",
  "/me",
  "/me/erase",
  "/admin",
  "/admin/:channelId/disallow",
  "/help",
  "/privacy",
  "/privacy/:version",
  "/licenses",
  "/terms",
  "/docs",
  "/docs/",
  "/docs/faq",
  "/docs/:slug",
  "/invite/:token",
  "/me/delegations/done/:owner",
  "/assets/:file",
  "/favicon.ico",
  "/notice",
  "/sitemap.xml",
  "/robots.txt",
  "/llms.txt",
  HEALTH_PATH,
]);

/** /auth/ 아래에서 끝 '/'를 정규화하는 사람용 화면(사이트 개편 5회차 trailing-slash-inconsistent). 콜백은 code가 실려 있어 다루지 않는다 */
const AUTH_SLASH_PATTERNS: readonly string[] = ["/auth/done", "/auth/terms", "/auth/login/:handle"];

/**
 * 끝 '/'를 떼면 GET 화면 경로와 맞는 경로의 정규 주소(없으면 null). '/' 자체는 다루지 않는다.
 * /auth/ 아래는 사람이 브라우저로 여는 로그인 흐름 화면(완료·확인)만 다룬다(콜백 등은 JSON 그대로)
 */
export function canonicalSlash(pathname: string): string | null {
  if (pathname === "/" || !pathname.endsWith("/")) return null;
  const bare = pathname.replace(/\/+$/, "");
  if (bare === "") return null;
  if (pathname.startsWith("/auth/")) return AUTH_SLASH_PATTERNS.some((p) => matchPattern(p, bare) !== null) ? bare : null;
  return ROUTES.some((r) => r.method === "GET" && PAGE_ROUTES.has(`GET ${r.pattern}`) && matchPattern(r.pattern, bare) !== null) ? bare : null;
}

/** 초대 토큰이 실리는 경로 접두(106 (차) ①). 이 아래는 조각 모양과 상관없이 모두 quiet다(끝 '/'·빈 조각·더 붙은 조각) */
export const QUIET_PREFIXES: readonly string[] = ["/invite/"];

/** quiet 패턴이 경로의 앞 조각들과 맞는가(뒤에 조각이 더 붙어도 된다: 끝 '/'는 빈 조각 하나다). 조각마다의 규칙은 matchPattern과 같다 */
function quietPatternPrefix(pattern: string, pathname: string): boolean {
  const want = pattern.split("/");
  const got = pathname.split("/");
  if (got.length < want.length) return false;
  return want.every((w, i) => {
    const g = got[i] ?? "";
    return w.startsWith(":") ? g !== "" : w === g;
  });
}

/**
 * 경로가 quiet인가(메서드와 상관없이). 설정 검사보다 먼저 정해야 config.error도 막는다.
 * 정확히 맞는 경로만 보면 '/invite/<토큰>/' 같은 변형이 설정 오류 때 URL째 로그에 남는다(106 (차) ①): 접두 기반이다.
 * quiet 패턴의 앞 조각들과 맞거나 QUIET_PREFIXES로 시작하면 quiet다. 조각이 다른 경로(/admin/allow)는 quiet가 아니다
 */
export function isQuietPath(pathname: string): boolean {
  return QUIET_PREFIXES.some((p) => pathname.startsWith(p)) || ROUTES.some((r) => r.quiet === true && quietPatternPrefix(r.pattern, pathname));
}

// URL을 해석하지 못하면 무엇이 실렸는지 모르므로 조용히 둔다
function quietRequest(req: Request): boolean {
  try {
    return isQuietPath(new URL(req.url).pathname);
  } catch {
    return true;
  }
}

function configError(url: URL, say: Logger, key: string, reason?: string): Response {
  say("config.error", { level: "error", key, ...(reason ? { reason } : {}) });
  // 배포 --var를 빠뜨리면 /health가 503이라 deploy-worker 검사가 빨개진다(§9.4)
  return url.pathname === HEALTH_PATH ? json(503, { ok: false, code: "config_error" }) : errorJson(500, "config_error");
}

async function route(req: Request, env: Env, now: number, say: Logger): Promise<Response> {
  const url = new URL(req.url);
  const loaded = loadConfig(env);
  if (!loaded.ok) return configError(url, say, loaded.key);
  const config = loaded.config;
  // 요청 출처가 PUBLIC_ORIGIN과 다르면 설정 어긋남이다(/health 포함). dev에서 127.0.0.1:8787로 들어오면 여기서 막힌다
  if (url.origin !== config.publicOrigin) return configError(url, say, "PUBLIC_ORIGIN", "origin_mismatch");

  const hits = ROUTES.flatMap((r) => {
    const p = matchPattern(r.pattern, url.pathname);
    return p ? [{ r, p }] : [];
  });
  const readish = req.method === "GET" || req.method === "HEAD";
  if (hits.length === 0) {
    const slash = readish ? canonicalSlash(url.pathname) : null;
    // 완료 판은 결과(r)가 쿼리에 실려 있어 쿼리를 그대로 넘긴다. 그 밖은 쿼리를 버린다
    if (slash !== null) return new Response(null, { status: 301, headers: { Location: slash === "/auth/done" ? slash + url.search : slash } });
    // handle이 빈 로그인 확인 주소(/auth/login/·/auth/login)는 JSON이 아니라 만료된 로그인 주소 판이다(사람이 잘라 붙인 주소)
    if (readish && (url.pathname === "/auth/login" || url.pathname === "/auth/login/")) return linkGonePage(config);
    if (notFoundKind(req.method, url.pathname) === "json") return errorJson(404, "not_found");
    if (url.pathname.startsWith(INVITE_PREFIX)) {
      return inviteGonePage(config, { kind: "anon" });
    }
    return renderNotFound(config, url.pathname);
  }
  // HEAD 행이 없으면 HEAD_AS_GET의 GET 행으로 답한다(본문은 handle이 버린다)
  const hit =
    hits.find((h) => h.r.method === req.method) ?? (req.method === "HEAD" ? hits.find((h) => h.r.method === "GET" && HEAD_AS_GET.has(h.r.pattern)) : undefined);
  if (!hit) {
    const methods = new Set(hits.map((h) => h.r.method));
    if (hits.some((h) => h.r.method === "GET" && HEAD_AS_GET.has(h.r.pattern))) methods.add("HEAD");
    const allow = { Allow: [...methods].join(", ") };
    // 화면의 폼 경로(POST)를 주소창에서 연 사람에게는 JSON이 아니라 안내 판이다(Allow는 그대로, 사이트 개편 3회차)
    if (readish && hits.every((h) => PAGE_ROUTES.has(`${h.r.method} ${h.r.pattern}`))) {
      return noticePage(config, 405, COPY.pageMethod.title, COPY.pageMethod.body, { headers: allow, nav: { kind: "anon" }, links: [NEXT.me] });
    }
    return errorJson(405, "method_not_allowed", allow);
  }
  const r = hit.r;
  const asGet = req.method === "HEAD" && r.method === "GET" ? new Request(req, { method: "GET" }) : req;
  try {
    const store = env.AUTH.get(env.AUTH.idFromName(AUTH_STORE_NAME));
    return await r.handler(asGet, { config, env, now, params: hit.p, store, cookies: cookieSpec(config.publicOrigin), route: r.pattern, log: say });
  } catch (e) {
    // 메시지에는 URL이 들어 있을 수 있어 이름만 남긴다(§14)
    say("http.internal", { level: "error", route: r.pattern, method: r.method, errorName: e instanceof Error ? e.name : "unknown" });
    // 화면 경로는 사람이 읽는 서버 오류 페이지(상태 코드는 같은 500), 그 밖은 JSON
    return PAGE_ROUTES.has(`${r.method} ${r.pattern}`) ? serverErrorPage(config) : errorJson(500, "internal");
  }
}

/** Worker 요청 진입점. 핸들러 밖(설정·경로 판정)에서 난 예외도 500 internal로 끝낸다. */
export async function handle(req: Request, env: Env): Promise<Response> {
  const say: Logger = quietRequest(req) ? silent : log;
  let res: Response;
  try {
    res = await route(req, env, Date.now(), say);
  } catch (e) {
    say("http.internal", { level: "error", errorName: e instanceof Error ? e.name : "unknown" });
    res = errorJson(500, "internal");
  }
  const out = withCommonHeaders(res);
  if (req.method !== "HEAD") return out;
  // HEAD는 본문 없이 같은 상태·헤더다(Content-Length는 런타임이 GET과 같게 두지 않을 수 있다: 본문 길이 헤더가 있으면 그대로 둔다).
  // 다만 Set-Cookie는 버린다: GET 핸들러가 한 번짜리 알림(flash)을 지우거나 새로 심고 끝난 세션 쿠키를 지우는데, 본문을 보지 않는 HEAD가
  // 그 알림을 먹으면 다음 GET에서 보이지 않는다(head-as-get-side-effects). 쿠키를 쓰는 HEAD 경로(/releases/**·/releases-mac/**)는 없다
  const headers = new Headers(out.headers);
  headers.delete("Set-Cookie");
  // statusText는 넘기지 않는다: 핸들러 응답은 빈 이유 구절이라 그대로 넘기면 HTTP/1.1 상태 줄이 ‘200 ’(OK 없음)이 된다. 런타임 기본값이 GET과 같다(head-empty-reason-phrase, 4회차)
  return new Response(null, { status: out.status, headers });
}
