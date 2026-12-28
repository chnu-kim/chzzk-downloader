// 경로 표와 :param 매칭(docs/design/worker.md §4, 구현 중 변경 27 (마)).
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { CALLBACK_PATH } from "../../src/config";
import { COPY } from "../../src/http/copy";
import { matchPattern, PAGE_ROUTES, ROUTES } from "../../src/routes";
import { OUTDATED_HANDLE } from "../../src/http/auth";
import { countingSend, ORIGIN } from "./harness";

describe("matchPattern", () => {
  it(":name 조각은 비지 않은 조각 하나와 맞는다", () => {
    expect(matchPattern("/auth/login/:handle", "/auth/login/x")).toEqual({ handle: "x" });
    expect(matchPattern("/auth/login/:handle", "/auth/login/")).toBeNull();
    expect(matchPattern("/auth/login/:handle", "/auth/login/a/b")).toBeNull();
    expect(matchPattern("/auth/login/:handle", "/auth/login")).toBeNull();
  });

  it("디코드하지 않는다", () => {
    expect(matchPattern("/auth/login/:handle", "/auth/login/a%2Fb")).toEqual({ handle: "a%2Fb" });
  });

  it("고정 조각은 글자 그대로(대소문자 구분)", () => {
    expect(matchPattern("/auth/done", "/auth/done")).toEqual({});
    expect(matchPattern("/auth/done", "/auth/Done")).toBeNull();
    expect(matchPattern("/auth/done", "/auth/done/")).toBeNull();
  });
});

describe("matchPattern: /** 패턴(나머지 전부, 디코드하지 않는다)", () => {
  it.each([
    ["/releases/x", { "**": "x" }],
    ["/releases/a/b/c", { "**": "a/b/c" }],
    ["/releases/a%2Fb", { "**": "a%2Fb" }],
    ["/releases/", null],
    ["/releases", null],
    ["/releasesx/y", null],
    ["/Releases/x", null],
  ])("%s", (path, want) => {
    expect(matchPattern("/releases/**", path)).toEqual(want);
  });
});

describe("경로 표", () => {
  it("60쌍이 정확히 이 순서다", () => {
    expect(ROUTES.map((r) => `${r.method} ${r.pattern}`)).toEqual([
      "GET /health",
      "POST /auth/start",
      "GET /auth/login/:handle",
      "POST /auth/login/:handle",
      "POST /auth/web/start",
      `GET ${CALLBACK_PATH}`,
      "GET /auth/done",
      "GET /auth/terms",
      "POST /auth/terms",
      "POST /auth/redeem",
      "POST /auth/poll",
      "POST /auth/refresh",
      "POST /auth/logout",
      "GET /api/me",
      "GET /update/:current",
      "GET /releases/**",
      "HEAD /releases/**",
      "GET /releases-mac/**",
      "HEAD /releases-mac/**",
      "GET /",
      "GET /download",
      "GET /me",
      "GET /assets/:file",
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
      "GET /notice",
      "GET /favicon.ico",
      "GET /admin/:channelId/disallow",
      "GET /help",
      "GET /privacy",
      "GET /privacy/:version",
      "GET /licenses",
      "GET /terms",
      "GET /docs",
      "GET /docs/",
      "GET /docs/faq",
      "GET /docs/:slug",
      "GET /sitemap.xml",
      "GET /robots.txt",
      "GET /llms.txt",
      "GET /invite/:token",
      "POST /invite/:token/start",
      "POST /invite/:token/accept",
      "GET /me/delegations/done/:owner",
      "POST /me/delegations/leave",
      "POST /api/editors/invite",
      "POST /api/editors/remove",
      "POST /api/delegations/leave",
      "POST /auth/claim/cancel",
      "POST /api/crash",
      "GET /admin/crash",
    ]);
  });

  it("자격 종류: 콜백은 F(flow), refresh는 R, logout은 A 또는 R, me는 A", () => {
    const auth = (m: string, p: string) => ROUTES.find((r) => r.method === m && r.pattern === p)?.auth;
    expect(auth("GET", CALLBACK_PATH)).toBe("flow");
    expect(auth("POST", "/auth/refresh")).toBe("refresh");
    expect(auth("POST", "/auth/logout")).toBe("app_or_refresh");
    expect(auth("GET", "/api/me")).toBe("app");
    expect(auth("POST", "/auth/start")).toBe("none");
    expect(auth("POST", "/auth/redeem")).toBe("none");
    expect(auth("POST", "/auth/poll")).toBe("none");
    expect(auth("GET", "/update/:current")).toBe("update");
    expect(auth("GET", "/releases/**")).toBe("release");
    expect(auth("HEAD", "/releases/**")).toBe("release");
    expect(auth("GET", "/releases-mac/**")).toBe("release");
    expect(auth("HEAD", "/releases-mac/**")).toBe("release");
    // 공개 페이지는 쿠키를 읽지 않는다(ADR-0041). 내 기기만 웹 세션 선택
    expect(auth("GET", "/")).toBe("none");
    expect(auth("GET", "/me")).toBe("web_optional");
    for (const p of ["/download", "/terms", "/docs", "/docs/", "/docs/:slug"]) expect(auth("GET", p)).toBe("none");
    expect(auth("GET", "/assets/:file")).toBe("none");
    expect(auth("GET", "/notice")).toBe("none");
    expect(auth("GET", "/favicon.ico")).toBe("none");
    for (const p of ["/help", "/privacy", "/privacy/:version", "/licenses"]) expect(auth("GET", p)).toBe("none");
    expect(auth("POST", "/auth/web/logout")).toBe("web");
    expect(auth("POST", "/me/sessions/:id/revoke")).toBe("web");
    for (const r of ROUTES.filter((x) => x.pattern.startsWith("/admin"))) expect([r.method, r.pattern, r.auth]).toEqual([r.method, r.pattern, "admin"]);
  });

  it("PAGE_ROUTES(예외 → HTML 서버 오류 페이지): 모두 표에 있고, 앱·도구가 읽는 경로(JSON·바이너리·콜백 리디렉션)는 없다", () => {
    const all = new Set(ROUTES.map((r) => `${r.method} ${r.pattern}`));
    for (const k of PAGE_ROUTES) expect([k, all.has(k)]).toEqual([k, true]);
    const machine = [
      "GET /health",
      "POST /auth/start",
      `GET ${CALLBACK_PATH}`,
      "POST /auth/redeem",
      "POST /auth/poll",
      "POST /auth/refresh",
      "POST /auth/logout",
      "GET /api/me",
      "GET /update/:current",
      "GET /releases/**",
      "HEAD /releases/**",
      "GET /releases-mac/**",
      "HEAD /releases-mac/**",
      "GET /assets/:file",
      "GET /notice",
      "GET /favicon.ico",
      "POST /api/editors/invite",
      "POST /api/editors/remove",
      "POST /api/delegations/leave",
      "GET /sitemap.xml",
      "GET /robots.txt",
      "GET /llms.txt",
      "POST /api/crash",
      "GET /admin/crash",
    ];
    for (const k of machine) expect([k, PAGE_ROUTES.has(k)]).toEqual([k, false]);
    // 나머지는 모두 화면 경로다(새 경로를 더하면 어느 쪽인지 정해야 한다). /docs/는 /docs로 보내는 리디렉션뿐이다
    const rest = [...all].filter((k) => !machine.includes(k) && k !== "GET /docs/" && k !== "GET /docs/faq");
    expect(rest.filter((k) => !PAGE_ROUTES.has(k))).toEqual([]);
  });
});

describe("HEAD(RFC 9110 §9.3.2, ADR-0044 갱신)", () => {
  it.each([["/"], ["/download"], ["/docs"], ["/docs/faq"], ["/help"], ["/privacy"], ["/privacy/2026-12-17"], ["/terms"], ["/licenses"], ["/me"], ["/sitemap.xml"], ["/robots.txt"], ["/llms.txt"]])("HEAD %s = GET의 상태·헤더, 빈 본문", async (path) => {
    const get = await exports.default.fetch(ORIGIN + path, { redirect: "manual" });
    await get.arrayBuffer();
    const head = await exports.default.fetch(ORIGIN + path, { method: "HEAD", redirect: "manual" });
    expect([path, head.status]).toEqual([path, get.status]);
    // 이유 구절도 GET과 같다(head-empty-reason-phrase: statusText를 빈 값으로 넘기지 않는다)
    expect([path, head.statusText]).toEqual([path, get.statusText]);
    expect([path, head.headers.get("Content-Type")]).toEqual([path, get.headers.get("Content-Type")]);
    expect([path, head.headers.get("Cache-Control")]).toEqual([path, get.headers.get("Cache-Control")]);
    expect((await head.arrayBuffer()).byteLength).toBe(0);
  });

  it("HEAD는 Set-Cookie를 내지 않는다: GET이 끝난 세션 쿠키를 지우는 /me·/admin, flash가 실린 /me도 쿠키를 그대로 둔다(head-as-get-side-effects)", async () => {
    for (const path of ["/me", "/admin", `/admin/${"0".repeat(30)}b2/disallow`]) {
      const cookie = "cdl_s=garbage; cdl_f=alreadyDone";
      const get = await exports.default.fetch(ORIGIN + path, { headers: { Cookie: cookie }, redirect: "manual" });
      await get.arrayBuffer();
      expect([path, get.headers.getSetCookie().length > 0]).toEqual([path, true]);
      const head = await exports.default.fetch(ORIGIN + path, { method: "HEAD", headers: { Cookie: cookie }, redirect: "manual" });
      expect([path, head.status, head.headers.getSetCookie()]).toEqual([path, get.status, []]);
    }
  });

  it("표에 없는 경로의 HEAD는 GET처럼 HTML 404(본문 없음)", async () => {
    const res = await exports.default.fetch(ORIGIN + "/nope", { method: "HEAD", redirect: "manual" });
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).toMatch(/^text\/html/);
    expect((await res.arrayBuffer()).byteLength).toBe(0);
  });

  it("로그인 흐름과 앱 API의 HEAD는 405 그대로이고, 화면 경로의 405 Allow에는 HEAD가 있다", async () => {
    for (const path of ["/auth/done", "/api/me", "/update/1.0.0"]) {
      const res = await exports.default.fetch(ORIGIN + path, { method: "HEAD", redirect: "manual" });
      expect([path, res.status]).toEqual([path, 405]);
    }
    const put = await exports.default.fetch(ORIGIN + "/help", { method: "PUT", redirect: "manual" });
    expect(put.headers.get("Allow")).toBe("GET, HEAD");
  });
});

describe("404·405", () => {
  it("같은 경로의 두 행: 405의 Allow는 맞는 모든 메서드(표 순서, 중복 없음)", async () => {
    const res = await exports.default.fetch(ORIGIN + "/auth/login/x", { method: "PUT", redirect: "manual" });
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("GET, POST");
    expect(await res.json()).toEqual({ code: "method_not_allowed" });
  });

  it("PUT /auth/redeem은 405이고 Allow는 POST", async () => {
    const res = await exports.default.fetch(ORIGIN + "/auth/redeem", { method: "PUT", redirect: "manual" });
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("POST");
  });

  it("예약 handle은 DO 조회보다 먼저 답한다", async () => {
    const { send, calls } = countingSend();
    for (const method of ["GET", "POST"]) {
      const res = await send(`${ORIGIN}/auth/login/${OUTDATED_HANDLE}`, { method, headers: method === "POST" ? { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" } : {} });
      expect(res.status).toBe(200);
    }
    expect(calls).toEqual([]);
  });

  it("handle이 빈 로그인 확인 주소(/auth/login·/auth/login/)는 JSON이 아니라 만료된 로그인 주소 판이다(사람이 잘라 붙인 주소)", async () => {
    for (const p of ["/auth/login", "/auth/login/"]) {
      const res = await exports.default.fetch(ORIGIN + p, { redirect: "manual" });
      expect(res.status).toBe(404);
      expect(res.headers.get("Content-Type")).toContain("text/html");
      expect(await res.text()).toContain(COPY.linkGone.title);
    }
  });

  it("끝 조각이 빈 API 경로는 404 JSON", async () => {
    const res = await exports.default.fetch(ORIGIN + "/api/me/", { redirect: "manual" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "not_found" });
  });

  it("GET /auth/done/?r=ok → 301 /auth/done?r=ok(완료 판은 결과가 쿼리에 실려 쿼리를 넘긴다)", async () => {
    const res = await exports.default.fetch(ORIGIN + "/auth/done/?r=ok", { redirect: "manual" });
    expect([res.status, res.headers.get("Location")]).toEqual([301, "/auth/done?r=ok"]);
  });

  it("PUT /는 405이고 Allow는 GET, HEAD", async () => {
    const res = await exports.default.fetch(ORIGIN + "/", { method: "PUT", redirect: "manual" });
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("GET, HEAD");
    expect(await res.json()).toEqual({ code: "method_not_allowed" });
  });

  // 끝 '/'(사이트 개편 trailing-slash): 떼면 GET 화면 경로와 맞으면 301 정규 주소(쿼리는 버린다), 아니면 그대로 404
  it.each([
    ["/admin/", "/admin"],
    ["/me/", "/me"],
    ["/download/", "/download"],
    ["/help/", "/help"],
    ["/terms/", "/terms"],
    ["/privacy/", "/privacy"],
    ["/privacy/2026-12-17/", "/privacy/2026-12-17"],
    ["/licenses/", "/licenses"],
    ["/docs/faq/", "/docs/faq"],
    ["/docs//", "/docs"],
    ["/download/?x=1", "/download"],
  ])("GET %s → 301 %s", async (from, to) => {
    for (const method of ["GET", "HEAD"]) {
      const res = await exports.default.fetch(ORIGIN + from, { method, redirect: "manual" });
      expect([from, method, res.status, res.headers.get("Location")]).toEqual([from, method, 301, to]);
    }
  });

  it.each([["/auth/callback/"], ["/api/me/"], ["/nope/"], ["/assets/x/"]])("GET %s 는 리디렉션하지 않는다(화면 경로가 아니다)", async (from) => {
    const res = await exports.default.fetch(ORIGIN + from, { redirect: "manual" });
    expect(res.status).toBe(404);
  });

  it("POST /admin/ 는 리디렉션하지 않고 404 JSON", async () => {
    const res = await exports.default.fetch(ORIGIN + "/admin/", { method: "POST", redirect: "manual" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "not_found" });
  });

  it("조각이 더 있으면 404", async () => {
    const res = await exports.default.fetch(ORIGIN + "/auth/login/a/b", { redirect: "manual" });
    expect(res.status).toBe(404);
  });
});
