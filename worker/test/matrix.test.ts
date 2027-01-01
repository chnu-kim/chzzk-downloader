// 자격 × 경로 행렬(docs/design/worker.md §4.5, 구현 중 변경 31 (타)). 표의 키는 경로 표(ROUTES)와 같아야 한다:
// 경로를 더하고 기대를 정하지 않으면 실패한다. W6이 더한 /·/assets/:file·/auth/web/logout·/me/*·/admin*과 /notice·/favicon.ico·/admin/:channelId/disallow와 읽기 페이지 셋(/help·/privacy·/licenses)에 편집자 위임 여덟 행(초대 셋·완료·그만두기·앱 편집자 API 셋, 구현 중 변경 106)을 더하고 하루 상한 저장(POST /admin/auto-allow, allowlist-open.md §4.4)과 크래시 보고 둘(UI 개편 F2-M1)과 처리방침 이전 판(GET /privacy/:version, 이슈 #338)을 더한 43쌍이다.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { newId, newSecret, newToken, sha256B64url } from "../src/core/token";
import { type Auth, ROUTES } from "../src/routes";
import { LATEST_VIEW_CACHE } from "../src/http/landing";
import { SUMS_CACHE } from "../src/http/releases";
import { assetPath } from "../src/http/assets";
import { createFakeChzzk } from "./fake-chzzk.mjs";
import { allowedChannel, formBody, ORIGIN, store, useClock, viaExports } from "./http/harness";
import { type Cred, type Creds, credHeaders, DMG, makeCreds, seedDist, seedMac, V2 } from "./http/release-fixture";
import { A1, C3, CRASH_REPORT, D4 } from "./store/helpers";
import { installFakeChzzk, type FakeNet } from "./network";

const CREDS: readonly Cred[] = ["none", "app", "appRevoked", "appDisallowed", "web", "webAdmin", "ci", "garbage"];

interface MatrixCase {
  readonly name: string;
  readonly request: (c: Creds, cred: Cred) => Promise<{ path: string; init: RequestInit }> | { path: string; init: RequestInit };
  readonly expect: Readonly<Record<Cred, number>>;
}

const all = (n: number) => Object.fromEntries(CREDS.map((c) => [c, n])) as Record<Cred, number>;
const by = (none: number, app: number, appRevoked: number, appDisallowed: number, web: number, webAdmin: number, ci: number, garbage: number): Record<Cred, number> => ({
  none,
  app,
  appRevoked,
  appDisallowed,
  web,
  webAdmin,
  ci,
  garbage,
});

const plain = (path: string, method = "GET"): MatrixCase["request"] => (c, cred) => ({ path, init: { method, headers: credHeaders(c, cred) } });
const form = (path: string): MatrixCase["request"] => (c, cred) => ({
  path,
  init: {
    method: "POST",
    headers: { ...credHeaders(c, cred), Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" },
    body: "",
  },
});
// 웹 POST: 웹 자격이면 그 세션의 폼 토큰을 싣는다. 헤더는 맞는 Origin·Sec-Fetch-Site·form이다
const webForm =
  (path: string | (() => string), fields: Record<string, string> = {}): MatrixCase["request"] =>
  (c, cred) => ({
    path: typeof path === "string" ? path : path(),
    init: {
      method: "POST",
      headers: { ...credHeaders(c, cred), Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ ...fields, ...(cred === "web" || cred === "webAdmin" ? { csrf: c.csrf[cred] } : {}) }),
    },
  });
const jsonPost = (path: string, body: (c: Creds, cred: Cred) => unknown | Promise<unknown>): MatrixCase["request"] => async (c, cred) => ({
  path,
  init: { method: "POST", headers: { ...credHeaders(c, cred), "Content-Type": "application/json" }, body: JSON.stringify(await body(c, cred)) },
});

const INVITE_UNKNOWN = `cdi_${"A".repeat(43)}`;
const R = (name: string) => `/releases/${V2}/${name}`;
const MATRIX: Readonly<Record<string, readonly MatrixCase[]>> = {
  "GET /health": [{ name: "health", request: plain("/health"), expect: all(200) }],
  "POST /auth/start": [
    {
      name: "start",
      request: jsonPost("/auth/start", async () => ({ port: 49152, loginVerifier: await sha256B64url(newSecret()), client: "app/0.2.0 macos" })),
      expect: all(201),
    },
    {
      name: "옛 형식(미끼)",
      request: jsonPost("/auth/start", async () => ({ pollVerifier: await sha256B64url(newSecret()), client: "app/0.1.1 macos" })),
      expect: all(201),
    },
  ],
  "GET /auth/login/:handle": [{ name: "모르는 handle", request: () => ({ path: `/auth/login/${newId()}`, init: { method: "GET" } }), expect: all(404) }],
  "POST /auth/login/:handle": [{ name: "모르는 handle", request: (c, cred) => form(`/auth/login/${newId()}`)(c, cred), expect: all(404) }],
  "POST /auth/web/start": [{ name: "web start", request: form("/auth/web/start"), expect: all(303) }],
  "GET /auth/callback": [{ name: "쿼리 없음", request: plain("/auth/callback"), expect: all(303) }],
  "GET /auth/done": [{ name: "done", request: plain("/auth/done?r=ok"), expect: all(200) }],
  // 동의를 기다리는 흐름이 없으면 끝난 화면(ADR-0802). 답 자체는 terms.test.ts
  "GET /auth/terms": [{ name: "흐름 없음", request: plain("/auth/terms"), expect: all(409) }],
  "POST /auth/terms": [{ name: "흐름 없음", request: form("/auth/terms"), expect: all(409) }],
  "POST /auth/redeem": [{ name: "모르는 grant", request: jsonPost("/auth/redeem", () => ({ grant: newToken("grant"), loginSecret: newSecret() })), expect: all(404) }],
  "POST /auth/poll": [{ name: "비석", request: jsonPost("/auth/poll", () => ({ loginId: newId(), pollSecret: newSecret() })), expect: all(404) }],
  "POST /auth/refresh": [
    {
      name: "refresh",
      request: jsonPost("/auth/refresh", (c, cred) => (cred === "app" || cred === "appRevoked" || cred === "appDisallowed" ? { refreshToken: c.refresh[cred] } : {})),
      expect: by(401, 200, 401, 403, 401, 401, 401, 401),
    },
  ],
  "POST /auth/logout": [{ name: "logout", request: (c, cred) => ({ path: "/auth/logout", init: { method: "POST", headers: { ...credHeaders(c, cred), "Content-Type": "application/json" }, body: "" } }), expect: by(401, 204, 204, 204, 401, 401, 401, 401) }],
  "GET /api/me": [{ name: "me", request: plain("/api/me"), expect: by(401, 200, 401, 403, 401, 401, 401, 401) }],
  "GET /update/:current": [
    { name: "갱신 있음", request: plain("/update/0.1.0"), expect: by(401, 200, 401, 403, 401, 401, 200, 401) },
    { name: "최신", request: plain("/update/0.2.0"), expect: by(401, 204, 401, 403, 401, 401, 204, 401) },
    { name: "문법 오류", request: plain("/update/not-semver"), expect: all(400) },
  ],
  // 구현 중 변경 113: Authorization이 없으면(none·웹 쿠키) 설치 파일은 받고, 사용자에게 안 보이는 키는 옛 "토큰 없음"처럼 401이다
  "GET /releases/**": [
    { name: "DMG", request: plain(R(DMG)), expect: by(200, 200, 401, 403, 200, 200, 200, 401) },
    { name: "latest.json", request: plain("/releases/latest.json"), expect: by(401, 403, 401, 403, 401, 401, 200, 401) },
    { name: "previous", request: plain(R("previous")), expect: by(401, 403, 401, 403, 401, 401, 200, 401) },
    { name: "없는 버전의 SHA256SUMS", request: plain("/releases/9.9.9/SHA256SUMS"), expect: by(404, 404, 401, 403, 404, 404, 404, 401) },
    { name: "문법 오류", request: plain("/releases/0.2.0/a%2Fb"), expect: all(400) },
  ],
  "HEAD /releases/**": [
    { name: "DMG", request: plain(R(DMG), "HEAD"), expect: by(200, 200, 401, 403, 200, 200, 200, 401) },
    { name: "latest.json", request: plain("/releases/latest.json", "HEAD"), expect: by(401, 403, 401, 403, 401, 401, 200, 401) },
  ],
  // 맥 줄(구현 중 변경 138): /releases/**와 같은 자격
  "GET /releases-mac/**": [
    { name: "DMG", request: plain(`/releases-mac/${V2}/${DMG}`), expect: by(200, 200, 401, 403, 200, 200, 200, 401) },
    { name: "latest.json", request: plain("/releases-mac/latest.json"), expect: by(401, 403, 401, 403, 401, 401, 200, 401) },
    { name: "문법 오류", request: plain("/releases-mac/0.2.0/a%2Fb"), expect: all(400) },
  ],
  "HEAD /releases-mac/**": [
    { name: "DMG", request: plain(`/releases-mac/${V2}/${DMG}`, "HEAD"), expect: by(200, 200, 401, 403, 200, 200, 200, 401) },
    { name: "latest.json", request: plain("/releases-mac/latest.json", "HEAD"), expect: by(401, 403, 401, 403, 401, 401, 200, 401) },
  ],
  // W6: 웹 화면. 세션이 없으면(앱·CI·쓰레기 Bearer 포함) 303 /, 관리 경로는 웹 세션이어도 관리자가 아니면 403
  "GET /": [{ name: "랜딩", request: plain("/"), expect: all(200) }],
  "GET /download": [{ name: "설치 파일", request: plain("/download"), expect: all(200) }],
  "GET /me": [{ name: "내 기기", request: plain("/me"), expect: all(200) }],
  "GET /assets/:file": [{ name: "영상(정적 자산이 아닌 것)", request: plain(assetPath("flow-light.mp4")), expect: all(200) }],
  "POST /auth/web/logout": [{ name: "로그아웃", request: webForm("/auth/web/logout"), expect: all(303) }],
  "POST /me/sessions/:id/revoke": [{ name: "모르는 세션", request: webForm(() => `/me/sessions/${newId()}/revoke`), expect: by(303, 303, 303, 303, 303, 303, 303, 303) }],
  // 내 정보 지우기(사이트 개편 4회차): 확인 판은 웹 세션만(관리자 채널은 지울 수 없어 내 기기로), 실행은 틀린 확인 값이라 아무것도 쓰지 않고 303
  "GET /me/erase": [{ name: "확인 판", request: plain("/me/erase"), expect: by(303, 303, 303, 303, 200, 303, 303, 303) }],
  "POST /me/erase": [{ name: "틀린 확인 값", request: webForm("/me/erase", { code: "AAAAAAAA" }), expect: all(303) }],
  "GET /admin": [{ name: "관리 화면", request: plain("/admin"), expect: by(303, 303, 303, 303, 403, 200, 303, 303) }],
  "POST /admin/allow": [{ name: "허용", request: webForm("/admin/allow", { channelId: C3 }), expect: by(303, 303, 303, 303, 403, 303, 303, 303) }],
  // 자격마다 C3를 먼저 허용해 둔다(이 파일은 DO를 비우지 않는다: 순서와 상관없이 관리자는 실제로 빼서 303). 목록에 없는 채널의 404는 admin.test.ts
  "POST /admin/disallow": [
    {
      name: "허용된 채널 빼기",
      request: async (c, cred) => {
        await allowedChannel(C3, A1);
        return webForm("/admin/disallow", { channelId: C3 })(c, cred);
      },
      expect: by(303, 303, 303, 303, 403, 303, 303, 303),
    },
  ],
  // 하루 상한 저장: 기본값(20)과 같은 값을 보내 다른 행의 전제를 바꾸지 않는다
  "POST /admin/auto-allow": [{ name: "하루 상한 저장", request: webForm("/admin/auto-allow", { cap: "20" }), expect: by(303, 303, 303, 303, 403, 303, 303, 303) }],
  "POST /admin/sessions/:id/revoke": [{ name: "모르는 세션", request: webForm(() => `/admin/sessions/${newId()}/revoke`), expect: by(303, 303, 303, 303, 403, 303, 303, 303) }],
  "POST /admin/denied/:channelId/allow": [{ name: "거부 기록 없음", request: webForm(`/admin/denied/${C3}/allow`), expect: by(303, 303, 303, 303, 403, 303, 303, 303) }],
  "POST /admin/denied/:channelId/dismiss": [{ name: "거부 기록 없음", request: webForm(`/admin/denied/${C3}/dismiss`), expect: by(303, 303, 303, 303, 403, 303, 303, 303) }],
  // 차단 확인 페이지(GET, 상태를 바꾸지 않는다): GET /admin과 같은 모양이고, 관리자에게는 허가된 채널이거나 허가·차단 어디에도 없으면 200·이미 차단됐으면 멱등 303
  "GET /admin/:channelId/disallow": [
    {
      name: "허가된 채널의 확인 페이지",
      request: async (c, cred) => {
        await allowedChannel(C3, A1);
        return plain(`/admin/${C3}/disallow`)(c, cred);
      },
      expect: by(303, 303, 303, 303, 403, 200, 303, 303),
    },
    { name: "허가에도 차단에도 없는 채널(미리 막을 수 있다)", request: plain(`/admin/${"0".repeat(30)}e5/disallow`), expect: by(303, 303, 303, 303, 403, 200, 303, 303) },
    {
      name: "이미 차단된 채널",
      request: async (c, cred) => {
        await store().disallow(`${"0".repeat(30)}f6`, A1, [A1], Date.now());
        return plain(`/admin/${"0".repeat(30)}f6/disallow`)(c, cred);
      },
      expect: by(303, 303, 303, 303, 403, 303, 303, 303),
    },
  ],
  // 서비스 공지: 자격과 상관없이 200(R2에 공지 객체가 없으면 notice null)
  "GET /notice": [{ name: "서비스 공지", request: plain("/notice"), expect: all(200) }],
  // 읽기 페이지: 자격과 상관없이 200(세션이 있으면 헤더 nav만 달라진다)
  "GET /help": [{ name: "도움말", request: plain("/help"), expect: all(200) }],
  "GET /privacy": [{ name: "개인정보 처리방침", request: plain("/privacy"), expect: all(200) }],
  // 처리방침 이전 판(이슈 #338): 시행일 주소. 모르는 판은 HTML 404
  "GET /privacy/:version": [
    { name: "이전 판", request: plain("/privacy/2026-12-17"), expect: all(200) },
    { name: "모르는 판", request: plain("/privacy/2026-12-18"), expect: all(404) },
  ],
  "GET /licenses": [{ name: "라이선스", request: plain("/licenses"), expect: all(200) }],
  "GET /terms": [{ name: "이용약관", request: plain("/terms"), expect: all(200) }],
  "GET /docs": [{ name: "문서 첫 화면", request: plain("/docs"), expect: all(200) }],
  "GET /docs/": [{ name: "끝 빗금", request: plain("/docs/"), expect: all(301) }],
  "GET /docs/faq": [{ name: "없앤 자주 묻는 질문", request: plain("/docs/faq"), expect: all(301) }],
  "GET /docs/:slug": [
    { name: "문서 장", request: plain("/docs/install"), expect: all(200) },
    { name: "모르는 장", request: plain("/docs/nope"), expect: all(404) },
  ],
  // 검색 엔진용(ADR-0042 갱신): 자격과 무관하다
  "GET /sitemap.xml": [{ name: "색인 지도", request: plain("/sitemap.xml"), expect: all(200) }],
  "GET /robots.txt": [{ name: "robots", request: plain("/robots.txt"), expect: all(200) }],
  "GET /llms.txt": [{ name: "AI 도구 안내", request: plain("/llms.txt"), expect: all(200) }],
  // 편집자 위임(구현 중 변경 106). T는 형식은 맞고 저장소에 없는 초대 토큰, D4는 관계가 없는 채널이다
  "GET /invite/:token": [{ name: "모르는 초대", request: plain(`/invite/${INVITE_UNKNOWN}`), expect: all(404) }],
  "POST /invite/:token/start": [{ name: "모르는 초대", request: form(`/invite/${INVITE_UNKNOWN}/start`), expect: all(404) }],
  "POST /invite/:token/accept": [{ name: "모르는 초대", request: webForm(`/invite/${INVITE_UNKNOWN}/accept`), expect: by(303, 303, 303, 303, 404, 404, 303, 303) }],
  "GET /me/delegations/done/:owner": [{ name: "그 주인과 최근 위임 없음", request: plain(`/me/delegations/done/${D4}`), expect: all(303) }],
  "POST /me/delegations/leave": [{ name: "관계 없음", request: webForm("/me/delegations/leave", { owner: D4 }), expect: all(303) }],
  "POST /api/editors/invite": [{ name: "초대 만들기", request: jsonPost("/api/editors/invite", () => ({})), expect: by(401, 200, 401, 403, 401, 401, 401, 401) }],
  "POST /api/editors/invite/cancel": [{ name: "보낸 초대 없음", request: jsonPost("/api/editors/invite/cancel", () => ({})), expect: by(401, 200, 401, 403, 401, 401, 401, 401) }],
  "POST /api/editors/remove": [{ name: "관계 없는 채널", request: jsonPost("/api/editors/remove", () => ({ channelId: D4 })), expect: by(401, 404, 401, 403, 401, 401, 401, 401) }],
  "POST /api/delegations/leave": [{ name: "관계 없는 채널", request: jsonPost("/api/delegations/leave", () => ({ channelId: D4 })), expect: by(401, 404, 401, 403, 401, 401, 401, 401) }],
  // F 쿠키가 없으면 어느 자격이든 303 / + alreadyDone(세션·Bearer는 보지 않는다)
  "POST /auth/claim/cancel": [{ name: "F 없음", request: form("/auth/claim/cancel"), expect: all(303) }],
  // 크래시 보고(UI 개편 F2-M1, AC-F2-03): 앱 access만 201, 관리자 조회는 관리자 웹 세션만 200이고 그 밖은 모두 같은 403
  "POST /api/crash": [{ name: "합성 보고", request: jsonPost("/api/crash", () => CRASH_REPORT), expect: by(401, 201, 401, 403, 401, 401, 401, 401) }],
  "GET /admin/crash": [{ name: "관리자 조회", request: plain("/admin/crash"), expect: by(403, 403, 403, 403, 403, 200, 403, 403) }],
};

const keyOf = (r: { method: string; pattern: string }) => `${r.method} ${r.pattern}`;

// 자격 종류를 모두 다룬다: Auth에 값을 더하면 여기서 컴파일이 깨진다
function expectFor(auth: Auth): "public" | "flow" | "credentialed" {
  switch (auth) {
    case "none":
      return "public";
    case "flow":
      return "flow";
    case "app":
    case "refresh":
    case "app_or_refresh":
    case "release":
    case "update":
    case "web":
    case "admin":
      return "credentialed";
    case "web_optional":
      return "public";
    default: {
      const x: never = auth;
      throw new Error(`모르는 자격 종류 ${String(x)}`);
    }
  }
}

describe("표와 경로 표", () => {
  it("표의 키 = ROUTES(경로를 더하고 기대를 정하지 않으면 실패)", () => {
    expect(Object.keys(MATRIX).sort()).toEqual(ROUTES.map(keyOf).sort());
  });

  it("행마다 케이스가 1개 이상", () => {
    for (const [k, cases] of Object.entries(MATRIX)) expect([k, cases.length > 0]).toEqual([k, true]);
  });

  it("자격이 필요 없는 행(none·flow)은 모든 자격에서 같은 상태", () => {
    for (const r of ROUTES) {
      if (expectFor(r.auth) === "credentialed") continue;
      for (const c of MATRIX[keyOf(r)] ?? []) expect([keyOf(r), c.name, new Set(Object.values(c.expect)).size]).toEqual([keyOf(r), c.name, 1]);
    }
  });

  it("CI 토큰을 해석하는 경로 = {GET /update/:current, GET·HEAD /releases/**·/releases-mac/**}", () => {
    const ciRoutes = ROUTES.filter((r) => r.auth === "release" || r.auth === "update").map(keyOf);
    expect([...ciRoutes].sort()).toEqual(["GET /releases-mac/**", "GET /releases/**", "GET /update/:current", "HEAD /releases-mac/**", "HEAD /releases/**"]);
  });

  it("그 밖의 모든 행·케이스에서 CI 토큰의 상태 = 쓰레기 Bearer의 상태", () => {
    const ciRoutes = new Set(ROUTES.filter((r) => r.auth === "release" || r.auth === "update").map(keyOf));
    for (const [k, cases] of Object.entries(MATRIX)) {
      if (ciRoutes.has(k)) continue;
      for (const c of cases) expect([k, c.name, c.expect.ci]).toEqual([k, c.name, c.expect.garbage]);
    }
  });
});

describe("실행", () => {
  let creds: Creds;
  let net: FakeNet;
  const statuses: number[] = [];

  beforeAll(async () => {
    await seedDist();
    await seedMac([V2]);
  });

  beforeEach(async () => {
    useClock();
    net = installFakeChzzk(createFakeChzzk());
    SUMS_CACHE.clear();
    LATEST_VIEW_CACHE.clear();
    creds = await makeCreds();
  });

  afterEach(() => {
    expect(net.unhandled).toEqual([]);
    statuses.length = 0;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  for (const [key, cases] of Object.entries(MATRIX)) {
    it(key, async () => {
      for (const c of cases) {
        for (const cred of CREDS) {
          const { path, init } = await c.request(creds, cred);
          const res = await viaExports(ORIGIN + path, init);
          const text = await res.text();
          statuses.push(res.status);
          expect([key, c.name, cred, res.status]).toEqual([key, c.name, cred, c.expect[cred]]);
          // HTML 응답은 CSP가 있고 스크립트·인라인 스타일이 없다(CSP 'style-src self'가 막는다)
          if ((res.headers.get("Content-Type") ?? "").startsWith("text/html")) {
            expect([key, c.name, cred, res.headers.has("Content-Security-Policy")]).toEqual([key, c.name, cred, true]);
            expect([key, c.name, cred, /<script|<style|\sstyle=/i.test(text)]).toEqual([key, c.name, cred, false]);
          }
          // 공개 페이지는 쿠키를 읽지 않는다(ADR-0041): 자격과 무관하게 같은 본문이고 폼 토큰이 없다
          if (["GET /", "GET /download", "GET /docs", "GET /docs/:slug", "GET /help", "GET /privacy", "GET /privacy/:version", "GET /terms", "GET /licenses"].includes(key)) {
            expect([key, cred, text.includes('name="csrf"'), text.includes("site-user")]).toEqual([key, cred, false, false]);
          }
          // 내 기기는 쿠키만 본다(구현 중 변경 38 (다)): 웹 세션이면 회원 화면(폼 토큰), 그 밖의 자격(앱 access·CI·쓰레기 Bearer)은 비로그인 화면
          if (key === "GET /me") {
            const member = cred === "web" || cred === "webAdmin";
            expect([cred, text.includes('name="csrf"'), text.includes('action="/auth/web/start"')]).toEqual([cred, member, !member]);
          }
          // 릴리스 읽기는 리디렉션이 없다(304는 조건부 적중이라 여기서는 나오지 않는다)
          if (key.includes("/releases/") || key.includes("/releases-mac/") || key.includes("/update/")) expect(res.status < 300 || res.status >= 400).toBe(true);
        }
      }
    });
  }
});
