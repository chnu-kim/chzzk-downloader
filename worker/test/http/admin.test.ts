// 관리 화면·웹 POST 가드(docs/design/worker.md §4.4·§8.1, 구현 중 변경 38 (나), W6 수락 기준): CSRF 9조합 × 3경로, 415, 검사 순서,
// 관리자 판정, [허용] 즉시 로그인, [빼기]·[끊기] 지연 0.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { newId, newSecret, sha256Hex } from "../../src/core/token";
import { COPY } from "../../src/http/copy";
import { ERASE_CODE_FIELD } from "../../src/http/admin-view";
import { LATEST_VIEW_CACHE } from "../../src/http/landing";
import { SUMS_CACHE } from "../../src/http/releases";
import { createFakeChzzk, type FakeChzzk } from "../fake-chzzk.mjs";
import { installFakeChzzk, type FakeNet } from "../network";
import { A1, ADMINS, B2, C3, D4 } from "../store/helpers";
import { allowedChannel, appFlow, Browser, csrfIn, formBody, h1Of, ORIGIN, resetStore, store, useClock, viaEnv, viaExports, webLoginHttp } from "./harness";
import { DMG, seedDist, V2 } from "./release-fixture";

let fake: FakeChzzk;
let net: FakeNet;

beforeAll(async () => {
  await seedDist();
});

beforeEach(async () => {
  useClock();
  fake = createFakeChzzk();
  net = installFakeChzzk(fake);
  SUMS_CACHE.clear();
  LATEST_VIEW_CACHE.clear();
  await resetStore();
  await allowedChannel(B2, A1);
});

afterEach(() => {
  expect(net.unhandled).toEqual([]);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const COOKIE_CLEAR = "cdl_s=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax";
const ALREADY_DONE = "cdl_flash=alreadyDone; Max-Age=60; Path=/; HttpOnly; SameSite=Lax";
const flashOf = (kind: string): string => `cdl_flash=${kind}; Max-Age=60; Path=/; HttpOnly; SameSite=Lax`;
const DISALLOWED = flashOf("channelDisallowed");

interface Sess {
  readonly b: Browser;
  readonly cookie: string;
  readonly csrf: string;
}

/** 웹 로그인 + 폼 토큰(첫 화면에서 읽는다) */
async function session(account: "a1" | "b2", browser = new Browser()): Promise<Sess> {
  const { browser: b, callback } = await webLoginHttp(fake, account, browser);
  expect(callback.status).toBe(303);
  const csrf = csrfIn(await (await b.get("/me")).text());
  expect(csrf).not.toBeNull();
  return { b, cookie: b.jar.get("cdl_s") ?? "", csrf: csrf ?? "" };
}

const post = (s: Sess, path: string, fields: Record<string, string> = {}, headers?: Record<string, string | null>) =>
  s.b.post(path, headers, formBody({ csrf: s.csrf, ...fields }));

const adminSnapshot = () => store().adminView(Date.now());
const hasAllowed = async (id: string) => (await adminSnapshot()).allowlist.some((r) => r.channelId === id);

function rejectedReasons(spy: { mock: { calls: unknown[][] } }): string[] {
  return spy.mock.calls
    .map((c) => JSON.parse(String(c[0])) as Record<string, unknown>)
    .filter((e) => e.event === "web.post.rejected")
    .map((e) => String(e.reason));
}

const appGet = (path: string, access: string) => viaExports(ORIGIN + path, { method: "GET", headers: { Authorization: `Bearer ${access}` } });
const idOfAccess = async (access: string) => {
  const c = await store().check(await sha256Hex(access), ADMINS, Date.now());
  if (!c.ok) throw new Error(`check ${c.code}`);
  return c.sessionId;
};

describe("관리자 판정", () => {
  it("쿠키 없음: GET /admin은 303 /", async () => {
    const res = await new Browser().get("/admin");
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/me"]);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("형식 밖 쿠키: 303 / + 쿠키 지움", async () => {
    const res = await new Browser().get("/admin", { Cookie: "cdl_s=garbage" });
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/me"]);
    expect(res.headers.getSetCookie()).toEqual([COOKIE_CLEAR]);
  });

  it("b2(관리자 아님): 403 HTML", async () => {
    const s = await session("b2");
    const res = await s.b.get("/admin");
    expect(res.status).toBe(403);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(h1Of(await res.text())).toBe("관리자 전용 페이지");
  });

  it("a1(관리자): 200, 섹션 제목 일곱 개, 허용목록의 관리자 행에는 [빼기]가 없다", async () => {
    // 관리자 채널의 허용목록 행(W6 전·store 직접)을 만들어 둔다: 화면은 "관리자" 표시만 보이고 [빼기] 폼은 B2 하나다
    await allowedChannel(A1, A1);
    const s = await session("a1");
    const res = await s.b.get("/admin");
    expect(res.status).toBe(200);
    const t = await res.text();
    for (const h of ["관리자", "자동 허가", "허가한 채널", "거부 기록", "차단한 채널", "활성 로그인", "관리 기록"]) expect(t).toContain(`>${h}</h2>`);
    expect(t).toContain(`<span class="mono num id-line">${A1}</span>`);
    expect(t).toContain('<span class="muted">관리자</span>');
    // [허가 빼기…]는 확인 페이지로 가는 링크이고(D54) 관리자 채널 행에는 없다. 최종 폼은 목록 화면에 없다
    const links = [...t.matchAll(/href="\/admin\/([0-9a-f]{32})\/disallow"/g)].map((m) => m[1]);
    expect(links).toEqual([B2]);
    expect(t).not.toContain('action="/admin/disallow"');
  });

  it("부트스트랩: GET /admin 403, POST는 Origin이 틀려도 403 bootstrap", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const b = new Browser(viaEnv({ ADMIN_CHANNEL_IDS: "" }));
    const get = await b.get("/admin");
    expect(get.status).toBe(403);
    expect(h1Of(await get.text())).toBe("관리자 미지정");
    const res = await b.post("/admin/allow", { Origin: "http://evil.example.test" }, formBody({ channelId: C3 }));
    expect(res.status).toBe(403);
    expect(rejectedReasons(spy)).toEqual(["bootstrap"]);
  });

  it("b2가 맞는 csrf로 허용을 보내도 403이고 아무것도 바뀌지 않는다", async () => {
    const s = await session("b2");
    const res = await post(s, "/admin/allow", { channelId: C3 });
    expect(res.status).toBe(403);
    expect(await hasAllowed(C3)).toBe(false);
  });
});

describe("CSRF: Origin × csrf 9조합 × 3경로", () => {
  const ORIGINS = ["없음", "다른 출처", "맞음"] as const;
  const TOKENS = ["없음", "다른 값", "맞음"] as const;
  const ROUTES_UNDER_TEST = [
    { name: "관리 허용", user: "a1" as const, path: () => "/admin/allow", fields: { channelId: C3 } as Record<string, string>, pass: { status: 303, location: "/admin" } },
    // b2의 실제 앱 세션을 끊는다: 거절된 경우 그 앱 access가 그대로 살아 있는지 본다
    { name: "내 기기 끊기", user: "b2" as const, path: () => "", fields: {} as Record<string, string>, pass: { status: 303, location: "/me" } },
    { name: "로그아웃", user: "b2" as const, path: () => "/auth/web/logout", fields: {} as Record<string, string>, pass: { status: 303, location: "/me" } },
  ];

  for (const r of ROUTES_UNDER_TEST) {
    for (const o of ORIGINS) {
      for (const t of TOKENS) {
        it(`${r.name}: Origin ${o}, csrf ${t}`, async () => {
          const s = await session(r.user);
          const access = r.name === "내 기기 끊기" ? ((await appFlow({ fake })).redeemBody.accessToken as string) : null;
          const path = access === null ? r.path() : `/me/sessions/${await idOfAccess(access)}/revoke`;
          const headers: Record<string, string | null> = o === "없음" ? { Origin: null } : o === "다른 출처" ? { Origin: "http://evil.example.test" } : {};
          const csrf = t === "맞음" ? s.csrf : t === "다른 값" ? newSecret() : null;
          const body = formBody({ ...r.fields, ...(csrf === null ? {} : { csrf }) });
          const res = await s.b.post(path, headers, body);
          if (o === "맞음" && t === "맞음") {
            expect([res.status, res.headers.get("Location")]).toEqual([r.pass.status, r.pass.location]);
            if (access !== null) expect((await appGet("/api/me", access)).status).toBe(401);
          } else {
            expect(res.status).toBe(403);
            // 거절된 요청은 아무것도 바꾸지 않는다
            if (r.user === "a1") expect(await hasAllowed(C3)).toBe(false);
            if (access !== null) expect((await appGet("/api/me", access)).status).toBe(200);
            const home = await (await s.b.get("/me")).text();
            if (r.name === "로그아웃") expect(home).toContain('action="/auth/web/logout"');
          }
        });
      }
    }
  }
});

describe("CSRF 추가 사례(관리 경로)", () => {
  const fields = { channelId: C3 };

  it.each([
    ["Origin: null", { Origin: "null" }],
    ["Sec-Fetch-Site: cross-site", { "Sec-Fetch-Site": "cross-site" }],
    ["Sec-Fetch-Site: same-site", { "Sec-Fetch-Site": "same-site" }],
    ["Sec-Fetch-Site: none", { "Sec-Fetch-Site": "none" }],
  ])("%s는 403", async (_name, headers) => {
    const s = await session("a1");
    const res = await post(s, "/admin/allow", fields, headers);
    expect(res.status).toBe(403);
    expect(await hasAllowed(C3)).toBe(false);
  });

  it("Sec-Fetch-Site가 없어도 맞는 Origin·csrf면 통과", async () => {
    const s = await session("a1");
    const res = await post(s, "/admin/allow", fields, { "Sec-Fetch-Site": null });
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/admin"]);
    expect(await hasAllowed(C3)).toBe(true);
  });

  it("csrf 필드가 둘이면(둘 다 맞아도) 403", async () => {
    const s = await session("a1");
    const res = await s.b.post("/admin/allow", undefined, `csrf=${s.csrf}&csrf=${s.csrf}&channelId=${C3}`);
    expect(res.status).toBe(403);
    expect(await hasAllowed(C3)).toBe(false);
  });

  it("다른 세션의 csrf를 내 쿠키와 함께 보내면 403", async () => {
    const admin = await session("a1");
    const other = await session("b2");
    const res = await admin.b.post("/admin/allow", undefined, formBody({ csrf: other.csrf, channelId: C3 }));
    expect(res.status).toBe(403);
    expect(await hasAllowed(C3)).toBe(false);
  });

  it("csrf가 43자 형식이 아니면 403", async () => {
    const s = await session("a1");
    for (const csrf of ["", "x", s.csrf + "A", s.csrf.slice(1)]) {
      const res = await s.b.post("/admin/allow", undefined, formBody({ csrf, channelId: C3 }));
      expect(res.status).toBe(403);
    }
  });
});

describe("415·본문", () => {
  const send = (s: Sess, headers: Record<string, string | null>, body: string | Uint8Array) => s.b.post("/admin/allow", headers, body);

  it.each([
    ["application/json", "application/json"],
    ["text/plain", "text/plain"],
    ["multipart/form-data", "multipart/form-data; boundary=x"],
  ])("Content-Type %s는 415", async (_name, type) => {
    const s = await session("a1");
    const body = type === "application/json" ? JSON.stringify({ csrf: s.csrf, channelId: C3 }) : formBody({ csrf: s.csrf, channelId: C3 });
    const res = await send(s, { "Content-Type": type }, body);
    expect(res.status).toBe(415);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(await hasAllowed(C3)).toBe(false);
  });

  it("Content-Type 헤더가 없으면 415", async () => {
    const s = await session("a1");
    const res = await send(s, { "Content-Type": null }, new TextEncoder().encode(formBody({ csrf: s.csrf, channelId: C3 })));
    expect(res.status).toBe(415);
  });

  it.each(["application/x-www-form-urlencoded;charset=UTF-8", "Application/X-WWW-Form-Urlencoded"])("%s는 통과(대소문자·매개변수)", async (type) => {
    const s = await session("a1");
    const res = await send(s, { "Content-Type": type }, formBody({ csrf: s.csrf, channelId: C3 }));
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/admin"]);
  });

  it("본문 4097바이트는 400, 4096바이트는 읽는다(csrf가 없어 403)", async () => {
    const s = await session("a1");
    expect((await send(s, {}, "a".repeat(4097))).status).toBe(400);
    expect((await send(s, {}, "a".repeat(4096))).status).toBe(403);
  });

  it("잘못된 UTF-8 본문은 400", async () => {
    const s = await session("a1");
    expect((await send(s, {}, new Uint8Array([0xff]))).status).toBe(400);
  });
});

describe("검사 순서", () => {
  it("나쁜 Origin + text/plain: 403 bad_origin(Content-Type보다 먼저)", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const s = await session("a1");
    const res = await s.b.post("/admin/allow", { Origin: "http://evil.example.test", "Content-Type": "text/plain" }, "x");
    expect(res.status).toBe(403);
    expect(rejectedReasons(spy)).toEqual(["bad_origin"]);
  });

  it("맞는 Origin + text/plain + 쿠키 없음: 415(세션보다 먼저)", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await new Browser().post("/admin/allow", { "Content-Type": "text/plain" }, "x");
    expect(res.status).toBe(415);
    expect(rejectedReasons(spy)).toEqual(["unsupported_type"]);
  });

  it("맞는 Origin + form + 쿠키 없음 + csrf 없음: 303 / (no_session)", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await new Browser().post("/admin/allow", undefined, formBody({ channelId: C3 }));
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/me"]);
    expect(rejectedReasons(spy)).toEqual(["no_session"]);
  });

  it("b2 + 관리 경로 + csrf 없음: 403 not_admin(csrf보다 먼저)", async () => {
    const s = await session("b2");
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await s.b.post("/admin/allow", undefined, formBody({ channelId: C3 }));
    expect(res.status).toBe(403);
    expect(rejectedReasons(spy)).toEqual(["not_admin"]);
  });

  it("관리자 + csrf 없음: 403 bad_csrf", async () => {
    const s = await session("a1");
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await s.b.post("/admin/allow", undefined, formBody({ channelId: C3 }));
    expect(res.status).toBe(403);
    expect(rejectedReasons(spy)).toEqual(["bad_csrf"]);
  });

  it("세션이 없을 때는 경로 매개변수와 상관없이 303 /(검사는 가드 뒤)", async () => {
    const b = new Browser();
    const a = await b.post("/admin/sessions/abc/revoke");
    const c = await b.post("/me/sessions/abc/revoke");
    expect([a.status, c.status]).toEqual([303, 303]);
  });
});

describe("동작", () => {
  it("allow: 채널 ID 모양을 본다", async () => {
    const s = await session("a1");
    for (const channelId of ["ABC", "A".repeat(32), "0".repeat(31), "g".repeat(32), ""]) expect((await post(s, "/admin/allow", { channelId })).status).toBe(400);
    expect((await s.b.post("/admin/allow", undefined, formBody({ csrf: s.csrf }))).status).toBe(400);
    const dup = await s.b.post("/admin/allow", undefined, `csrf=${s.csrf}&channelId=${C3}&channelId=${D4}`);
    expect(dup.status).toBe(400);
    expect(await dup.text()).toContain("요청을 읽지 못했습니다."); // 중복은 bad_body, 없음·형식 틀림은 bad_channel_id
    expect(await (await s.b.post("/admin/allow", undefined, formBody({ csrf: s.csrf }))).text()).not.toContain("요청을 읽지 못했습니다.");
  });

  it("allow: 채널 ID 형식 오류는 400 + 관리 화면 다시 그리기(오류 요약·입력값 채움), 아무것도 쓰지 않는다", async () => {
    const s = await session("a1");
    const before = (await adminSnapshot()).audit.length;
    const res = await post(s, "/admin/allow", { channelId: "ABC<b>", note: "친구<i>" });
    expect(res.status).toBe(400);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    const t = await res.text();
    expect(t).toMatch(/<title>오류: /);
    const main = /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
    expect(main.startsWith('<section aria-labelledby="error-summary-title">')).toBe(true);
    expect(main).toContain(`<a href="#allow-channel-id">${COPY.badChannelId}</a>`);
    expect(t).toContain('id="allow-channel-id" name="channelId" value="ABC&lt;b&gt;"');
    expect(t).toContain('aria-invalid="true"');
    expect(t).toContain('aria-describedby="allow-channel-id-help allow-channel-id-error"');
    expect(t).toContain('value="친구&lt;i&gt;"');
    expect(t).not.toContain("ABC<b>");
    expect(h1Of(t)).toBe(COPY.adminLink);
    expect((await adminSnapshot()).audit.length).toBe(before);
  });

  it("allow: 오류 화면은 쌓여 있던 flash를 그리지 않는다", async () => {
    const s = await session("a1");
    s.b.jar.set("cdl_flash", "alreadyDone");
    const t = await (await post(s, "/admin/allow", { channelId: "zz" })).text();
    expect(t).not.toContain(COPY.alreadyDone);
  });

  it("allow: 메모 100자는 store가 64자로 자른다, 감사 기록이 남는다", async () => {
    const s = await session("a1");
    expect((await post(s, "/admin/allow", { channelId: C3, note: "가".repeat(100) })).status).toBe(303);
    const v = await adminSnapshot();
    expect(v.allowlist.find((r) => r.channelId === C3)?.note).toBe("가".repeat(64));
    expect(v.audit[0]).toMatchObject({ action: "allow", actor: A1, target: C3 });
  });

  it("allow: note가 둘이면 400", async () => {
    const s = await session("a1");
    const res = await s.b.post("/admin/allow", undefined, `csrf=${s.csrf}&channelId=${C3}&note=a&note=b`);
    expect(res.status).toBe(400);
    expect(await hasAllowed(C3)).toBe(false);
  });

  it("disallow: 관리자 채널은 409이고 그 뒤에도 /admin이 열린다", async () => {
    const s = await session("a1");
    const res = await post(s, "/admin/disallow", { channelId: A1 });
    expect(res.status).toBe(409);
    expect(h1Of(await res.text())).toBe("차단할 수 없는 관리자 채널");
    expect((await s.b.get("/admin")).status).toBe(200);
  });

  it("disallow: 잘못된 ID는 400", async () => {
    const s = await session("a1");
    expect((await post(s, "/admin/disallow", { channelId: "zz" })).status).toBe(400);
  });

  it("세션 끊기: 모르는 id는 멱등 303 + alreadyDone, 모양 밖은 404", async () => {
    const s = await session("a1");
    const res = await post(s, `/admin/sessions/${newId()}/revoke`);
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/admin"]);
    expect(res.headers.getSetCookie()).toEqual([ALREADY_DONE]);
    expect((await post(s, "/admin/sessions/abc/revoke")).status).toBe(404);
  });

  it("거부 기록: [지우기] 303, 다시 하면 멱등 303 + alreadyDone(오류가 아니다)", async () => {
    const admin = await session("a1");
    fake.state.account = "c3";
    const web = await webLoginHttp(fake, "c3");
    expect(web.callback.headers.get("Location")).toBe("/auth/done?r=denied");
    expect((await adminSnapshot()).denied.map((d) => d.channelId)).toEqual([C3]);
    const res = await post(admin, `/admin/denied/${C3}/dismiss`);
    expect([res.status, res.headers.get("Location"), res.headers.getSetCookie()]).toEqual([303, "/admin", [flashOf("deniedCleared")]]);
    expect(await (await admin.b.get("/admin")).text()).toContain(COPY.deniedCleared);
    expect((await adminSnapshot()).denied).toEqual([]);
    const again = await post(admin, `/admin/denied/${C3}/dismiss`);
    expect([again.status, again.headers.get("Location")]).toEqual([303, "/admin"]);
    expect(again.headers.getSetCookie()).toEqual([ALREADY_DONE]);
    // 다음 GET /admin이 한 번 알린다
    const page = await (await admin.b.get("/admin")).text();
    expect(page).toContain(COPY.alreadyDone);
    expect(await (await admin.b.get("/admin")).text()).not.toContain(COPY.alreadyDone);
  });

  it("거부 기록이 없는 채널의 [허용]은 멱등 303, ID 모양 밖은 404", async () => {
    const admin = await session("a1");
    const res = await post(admin, `/admin/denied/${D4}/allow`);
    expect([res.status, res.headers.get("Location"), res.headers.getSetCookie()]).toEqual([303, "/admin", [ALREADY_DONE]]);
    expect((await post(admin, "/admin/denied/zz/allow")).status).toBe(404);
    expect((await post(admin, "/admin/denied/zz/dismiss")).status).toBe(404);
  });
});

describe("차단 확인 페이지(예전의 허가 빼기, D54)", () => {
  const confirmPath = (id: string) => `/admin/${id}/disallow`;

  it("GET은 상태·감사 기록을 바꾸지 않고 200: 폼 1개·.tone-danger 1개·채움 버튼 0개·돌아가기는 a", async () => {
    const s = await session("a1");
    const before = JSON.stringify(await adminSnapshot());
    const res = await s.b.get(confirmPath(B2));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const t = await res.text();
    const main = /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
    expect(h1Of(t)).toBe(COPY.confirmDisallow.title);
    expect((main.match(/<form /g) ?? []).length).toBe(1);
    expect((main.match(/tone-danger/g) ?? []).length).toBe(1);
    expect(t).not.toContain("btn-primary");
    expect(main).toContain(`<a class="btn btn-lg" href="/admin">${COPY.cancel}</a>`);
    expect(main).toContain(`name="channelId" value="${B2}"`);
    expect(csrfIn(t)).toBe(s.csrf);
    // 본문: 허가한 채널의 이름과 활성 로그인 수
    const row = (await adminSnapshot()).allowlist.find((r) => r.channelId === B2);
    expect(t).toContain(`<dt>${COPY.colName}</dt><dd>${row?.channelName ?? COPY.nameUnknown}</dd>`);
    const n = row?.activeSessions ?? 0;
    // 0이면 "0개가 끊깁니다" 대신 끊길 기기가 없다고 말한다(admin-zero-count-sentence)
    expect(t).toContain(n === 0 ? COPY.confirmDisallow.noSessions : COPY.confirmDisallow.sessions(n));
    // 두 번 열어도, 그 사이에도 DO의 상태·감사 기록은 같다
    await s.b.get(confirmPath(B2));
    expect(JSON.stringify(await adminSnapshot())).toBe(before);
    expect(await hasAllowed(B2)).toBe(true);
  });

  it("활성 로그인이 있는 채널이면 그 수가 본문에 든다", async () => {
    const admin = await session("a1");
    await session("b2");
    const row = (await adminSnapshot()).allowlist.find((r) => r.channelId === B2);
    expect(row?.activeSessions).toBeGreaterThan(0);
    const t = await (await admin.b.get(confirmPath(B2))).text();
    expect(t).toContain(`<dt>${COPY.colName}</dt><dd>${row?.channelName ?? COPY.nameUnknown}</dd>`);
    const n = row?.activeSessions ?? 0;
    // 0이면 "0개가 끊깁니다" 대신 끊길 기기가 없다고 말한다(admin-zero-count-sentence)
    expect(t).toContain(n === 0 ? COPY.confirmDisallow.noSessions : COPY.confirmDisallow.sessions(n));
  });

  it("허가에도 차단에도 없는 채널은 200(미리 막는다), 이미 차단되고 허가가 없으면 멱등 303 /admin + alreadyDone(allowlist-open.md §3.7)", async () => {
    const s = await session("a1");
    const open = await s.b.get(confirmPath(C3));
    expect(open.status).toBe(200);
    expect(h1Of(await open.text())).toBe(COPY.confirmDisallow.title);
    expect((await post(s, "/admin/disallow", { channelId: C3 })).status).toBe(303);
    const res = await s.b.get(confirmPath(C3));
    expect([res.status, res.headers.get("Location"), res.headers.getSetCookie()]).toEqual([303, "/admin", [ALREADY_DONE]]);
    expect(await (await s.b.get("/admin")).text()).toContain(COPY.alreadyDone);
  });

  it("관리자 채널은 409, 형식 밖은 404", async () => {
    const s = await session("a1");
    const res = await s.b.get(confirmPath(A1));
    expect(res.status).toBe(409);
    expect(h1Of(await res.text())).toBe(COPY.isAdmin.title);
    expect((await s.b.get(confirmPath("zz"))).status).toBe(404);
    expect((await s.b.get(confirmPath("A".repeat(32)))).status).toBe(404);
  });

  it("adminPage와 같은 순서: 세션 없음 303 /, 형식 밖 쿠키는 지움, 관리자 아님 403, 부트스트랩 403", async () => {
    const none = await new Browser().get(confirmPath(B2));
    expect([none.status, none.headers.get("Location")]).toEqual([303, "/me"]);
    const bad = await new Browser().get(confirmPath(B2), { Cookie: "cdl_s=garbage" });
    expect([bad.status, bad.headers.getSetCookie()]).toEqual([303, [COOKIE_CLEAR]]);
    const member = await session("b2");
    const res = await member.b.get(confirmPath(B2));
    expect(res.status).toBe(403);
    expect(h1Of(await res.text())).toBe("관리자 전용 페이지");
    const boot = await new Browser(viaEnv({ ADMIN_CHANNEL_IDS: "" })).get(confirmPath(B2));
    expect(boot.status).toBe(403);
    expect(h1Of(await boot.text())).toBe("관리자 미지정");
  });

  it("세션 없음·형식 밖 채널 ID여도 세션 검사가 먼저다(형식 밖 값은 로그인한 관리자에게만 404)", async () => {
    const res = await new Browser().get(confirmPath("zz"));
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/me"]);
  });

  it("최종 POST /admin/disallow는 Origin·csrf를 그대로 검사하고 성공하면 303", async () => {
    const s = await session("a1");
    // 확인 페이지에서 읽은 csrf로 최종 단계를 보낸다
    const csrf = csrfIn(await (await s.b.get(confirmPath(B2))).text()) ?? "";
    const evil = await s.b.post("/admin/disallow", { Origin: "http://evil.example.test" }, formBody({ csrf, channelId: B2 }));
    expect(evil.status).toBe(403);
    const noCsrf = await s.b.post("/admin/disallow", undefined, formBody({ channelId: B2 }));
    expect(noCsrf.status).toBe(403);
    expect(await hasAllowed(B2)).toBe(true);
    const ok = await s.b.post("/admin/disallow", undefined, formBody({ csrf, channelId: B2 }));
    expect([ok.status, ok.headers.get("Location")]).toEqual([303, "/admin"]);
    expect(await hasAllowed(B2)).toBe(false);
    // 이미 뺐다: 같은 최종 POST를 다시 보내면 멱등 303 + alreadyDone
    const again = await s.b.post("/admin/disallow", undefined, formBody({ csrf, channelId: B2 }));
    expect([again.status, again.headers.get("Location"), again.headers.getSetCookie()]).toEqual([303, "/admin", [ALREADY_DONE]]);
  });

  it("삭제 요청 처리판(?erase=1): 제목·이름 안 남김 문장·erase 숨은 칸, 보통 확인에는 그 판으로 가는 링크. 이미 차단된 채널도 열리고 POST erase=1이 이름을 지운다", async () => {
    const s = await session("a1");
    await session("b2");
    const plain = await (await s.b.get(confirmPath(B2))).text();
    expect(plain).toContain(`href="/admin/${B2}/disallow?erase=1">${COPY.confirmDisallow.eraseLink}</a>`);
    // 일반 차단과 삭제 요청 처리를 나란한 선택지로: 설명 절이 버튼 줄 뒤에 따로 있다
    expect(plain).toContain(`<h2 id="erase-option">${COPY.confirmDisallow.eraseOptionTitle}</h2>`);
    expect(plain.indexOf(COPY.confirmDisallow.eraseOptionBody)).toBeGreaterThan(plain.indexOf('type="submit"'));
    expect(plain).not.toContain('name="erase"');
    expect(plain).toContain(COPY.confirmDisallow.kept);
    const erasePage = await (await s.b.get(`${confirmPath(B2)}?erase=1`)).text();
    expect(h1Of(erasePage)).toBe(COPY.confirmDisallow.eraseTitle);
    expect(erasePage).toContain(COPY.confirmDisallow.eraseKept);
    expect(erasePage).not.toContain(COPY.confirmDisallow.kept);
    expect(erasePage).toContain('<input type="hidden" name="erase" value="1">');
    expect(erasePage).toContain('name="code"');
    expect(erasePage).toContain(COPY.confirmDisallow.eraseCodeHelp);
    // 삭제 요청 처리판은 대상 제목·결과 목록 제목·최종 버튼이 그 동작의 이름이고 이름을 지우는 줄이 있다(4회차)
    const D = COPY.confirmDisallow;
    expect(erasePage).toContain(`<h2 id="target">${D.eraseCaption}</h2>`);
    expect(erasePage).toContain(`<h2>${D.eraseEffectsTitle}</h2>`);
    expect(erasePage).toContain(`<li>${D.eraseNames}</li>`);
    expect(erasePage).toContain(`<button type="submit" class="btn btn-lg tone-danger">${D.eraseSubmit}</button>`);
    expect(erasePage).not.toContain(`<h2 id="target">${D.caption}</h2>`);
    expect(plain).toContain(`<h2 id="target">${D.caption}</h2>`);
    expect(erasePage).not.toContain("?erase=1");
    // 보통 차단 → 이름이 남는다 → 삭제 요청 처리판은 이미 차단된 채널도 연다 → 이름이 지워진다
    expect((await post(s, "/admin/disallow", { channelId: B2 })).status).toBe(303);
    expect((await adminSnapshot()).blocked.find((b) => b.channelId === B2)?.channelName).not.toBeNull();
    expect((await s.b.get(confirmPath(B2))).status).toBe(303);
    const again = await s.b.get(`${confirmPath(B2)}?erase=1`);
    expect(again.status).toBe(200);
    // 확인 값이 없거나 틀리면 400으로 같은 판을 오류 요약과 함께 다시 그리고 아무것도 바꾸지 않는다(사이트 개편 3회차)
    const missing = await post(s, "/admin/disallow", { channelId: B2, erase: "1" });
    expect(missing.status).toBe(400);
    const missingText = await missing.text();
    expect(missingText).toContain(COPY.confirmDisallow.badEraseCode);
    expect(missingText).toContain(`href="#${ERASE_CODE_FIELD}"`);
    expect(missingText).toContain('name="erase" value="1"');
    expect((await post(s, "/admin/disallow", { channelId: B2, erase: "1", code: "00000000" })).status).toBe(400);
    expect((await adminSnapshot()).blocked.find((b) => b.channelId === B2)?.channelName).not.toBeNull();
    const code = (await store().meView(B2, ADMINS, Date.now())).eraseCode?.code ?? "";
    expect(code).toMatch(/^[0-9A-Z]{8}$/);
    const done = await post(s, "/admin/disallow", { channelId: B2, erase: "1", code });
    expect([done.status, done.headers.get("Location"), done.headers.getSetCookie()]).toEqual([303, "/admin", [flashOf("eraseDone")]]);
    expect((await adminSnapshot()).blocked.find((b) => b.channelId === B2)).toMatchObject({ channelId: B2, channelName: null });
    // 다른 값은 보통 차단이다(이미 차단 → alreadyDone)
    const other = await post(s, "/admin/disallow", { channelId: B2, erase: "yes" });
    expect([other.status, other.headers.getSetCookie()]).toEqual([303, [ALREADY_DONE]]);
  });

  it(".tone-danger는 확인 페이지 응답에만 있다(관리 화면·안내 페이지에는 없다)", async () => {
    const s = await session("a1");
    for (const path of ["/admin", "/", confirmPath(A1), confirmPath("zz")]) {
      expect([path, (await (await s.b.get(path)).text()).includes("tone-danger")]).toEqual([path, false]);
    }
    expect((await (await s.b.get(confirmPath(B2))).text()).includes("tone-danger")).toBe(true);
  });
});

describe("[허용] → 즉시 로그인 성공", () => {
  it("d4: 거부 → 관리 화면의 거부 행 → [허용] → 웹·앱 로그인 성공", async () => {
    const admin = await session("a1");
    const first = await webLoginHttp(fake, "d4");
    expect(first.callback.headers.get("Location")).toBe("/auth/done?r=denied");
    expect(first.callback.headers.getSetCookie().some((c) => c.startsWith("cdl_s="))).toBe(false);

    const page = await (await admin.b.get("/admin")).text();
    expect(page).toContain(`action="/admin/denied/${D4}/allow"`);
    expect(page).toContain("합성기타D4");

    const res = await post(admin, `/admin/denied/${D4}/allow`);
    expect([res.status, res.headers.get("Location"), res.headers.getSetCookie()]).toEqual([303, "/admin", [flashOf("deniedAllowed")]]);

    const again = await webLoginHttp(fake, "d4");
    expect(again.callback.status).toBe(303);
    expect(again.callback.headers.get("Location")).toBe("/me");
    expect(again.callback.headers.getSetCookie().some((c) => c.startsWith("cdl_s=cdw_"))).toBe(true);
    expect(await (await again.browser.get("/me")).text()).toContain("‘합성기타D4’ 채널로 로그인했습니다.");

    fake.state.account = "d4";
    const app = await appFlow({ fake });
    expect(app.redeemBody.status).toBe("ok");
  });
});

describe("관리 POST의 경계(구현 중 변경 38 (카))", () => {
  const auditOf = async () => (await adminSnapshot()).audit.map((a) => [a.action, a.target]);

  it("관리자 채널을 [추가]·거부 기록 [허용]하면 409이고 아무것도 쓰지 않는다", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const admin = await session("a1");
    const before = await auditOf();
    for (const [path, fields] of [
      ["/admin/allow", { channelId: A1 }],
      [`/admin/denied/${A1}/allow`, {}],
    ] as const) {
      const res = await post(admin, path, fields);
      expect([path, res.status]).toEqual([path, 409]);
      expect(await res.text()).toContain("허가 목록에 넣지 않는 관리자 채널");
    }
    expect(await hasAllowed(A1)).toBe(false);
    expect(await auditOf()).toEqual(before);
    const reasons = spy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>).filter((e) => e.event === "admin.rejected").map((e) => e.reason);
    // /admin/denied/:channelId/allow는 URL에 채널 id가 실리는 quiet 경로라 거절도 로그를 남기지 않는다(구현 중 변경 43)
    expect(reasons).toEqual(["is_admin"]);
  });

  it("허용목록에 없는 채널 [차단]은 차단 행을 쓰고 감사에 남기며, 이미 차단됐으면 멱등 303 + alreadyDone이고 감사 행이 늘지 않는다(allowlist-open.md §3.3)", async () => {
    const admin = await session("a1");
    const res = await post(admin, "/admin/disallow", { channelId: C3 });
    expect([res.status, res.headers.get("Location"), res.headers.getSetCookie()]).toEqual([303, "/admin", [DISALLOWED]]);
    expect((await auditOf()).filter(([action, target]) => action === "disallow" && target === C3)).toHaveLength(1);
    const before = await auditOf();
    const again = await post(admin, "/admin/disallow", { channelId: C3 });
    expect([again.status, again.headers.get("Location"), again.headers.getSetCookie()]).toEqual([303, "/admin", [ALREADY_DONE]]);
    expect(await auditOf()).toEqual(before);
  });

  it("이미 허용된 채널을 메모 없이 다시 [추가]해도 메모가 남는다(메모를 주면 바뀐다)", async () => {
    const admin = await session("a1");
    const noteOf = async () => (await adminSnapshot()).allowlist.find((r) => r.channelId === C3)?.note;
    const first = await post(admin, "/admin/allow", { channelId: C3, note: "친구" });
    expect([first.status, first.headers.getSetCookie()]).toEqual([303, [flashOf("channelAllowed")]]);
    expect(await (await admin.b.get("/admin")).text()).toContain(COPY.channelAllowed);
    expect(await noteOf()).toBe("친구");
    expect((await post(admin, "/admin/allow", { channelId: C3 })).status).toBe(303);
    expect(await noteOf()).toBe("친구");
    expect((await post(admin, "/admin/allow", { channelId: C3, note: "" })).status).toBe(303);
    expect(await noteOf()).toBe("친구");
    expect((await post(admin, "/admin/allow", { channelId: C3, note: "동료" })).status).toBe(303);
    expect(await noteOf()).toBe("동료");
  });
});

describe("[빼기] 지연 0", () => {
  it("b2 앱·웹 세션이 바로 403으로 끝난다", async () => {
    const admin = await session("a1");
    const web = await session("b2");
    fake.state.account = "b2";
    const app = await appFlow({ fake });
    const access = app.redeemBody.accessToken as string;
    const refresh = app.redeemBody.refreshToken as string;
    expect((await appGet("/api/me", access)).status).toBe(200);

    const res = await post(admin, "/admin/disallow", { channelId: B2 });
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/admin"]);

    const me = await appGet("/api/me", access);
    expect([me.status, await me.json()]).toEqual([403, { code: "not_allowed" }]);
    expect((await appGet(`/releases/${V2}/${DMG}`, access)).status).toBe(403);
    const rt = await viaExports(`${ORIGIN}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: refresh }) });
    expect(rt.status).toBe(403);
    await rt.text();
    // 설치 파일은 웹 세션과 상관없이 받는다(구현 중 변경 113): 쿠키는 보지 않고 누구에게나 주는 답이다
    const dl = await web.b.get(`/releases/${V2}/${DMG}`);
    expect(dl.status).toBe(200);
    await dl.arrayBuffer();
    const home = await web.b.get("/me");
    expect(await home.text()).toContain('action="/auth/web/start"');
    expect(home.headers.getSetCookie()).toEqual([COOKIE_CLEAR]);
    const adm = await web.b.get("/admin");
    expect(adm.status).toBe(303);
  });
});

describe("[끊기] 지연 0", () => {
  it("앱 세션: 바로 401 session_revoked(/api/me·/releases)", async () => {
    const admin = await session("a1");
    fake.state.account = "b2";
    const app = await appFlow({ fake });
    const access = app.redeemBody.accessToken as string;
    const id = await idOfAccess(access);
    const page = await (await admin.b.get("/admin")).text();
    expect(page).toContain(`action="/admin/sessions/${id}/revoke"`);
    const res = await post(admin, `/admin/sessions/${id}/revoke`);
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/admin"]);
    expect(res.headers.getSetCookie()).toEqual([flashOf("sessionRevoked")]);
    const me = await appGet("/api/me", access);
    expect([me.status, await me.json()]).toEqual([401, { code: "session_revoked" }]);
    const dl = await appGet(`/releases/${V2}/${DMG}`, access);
    expect([dl.status, await dl.json()]).toEqual([401, { code: "session_revoked" }]);
    expect((await adminSnapshot()).audit[0]).toMatchObject({ action: "revoke_session", actor: A1 });
  });

  it("웹 세션: 끊긴 뒤 GET /는 비로그인", async () => {
    const admin = await session("a1");
    const web = await session("b2");
    const c = await store().webCheck(await sha256Hex(web.cookie), ADMINS, Date.now());
    if (!c.ok) throw new Error("webCheck");
    const res = await post(admin, `/admin/sessions/${c.sessionId}/revoke`);
    expect(res.status).toBe(303);
    const home = await web.b.get("/me");
    expect(await home.text()).toContain('action="/auth/web/start"');
    expect(home.headers.getSetCookie()).toEqual([COOKIE_CLEAR]);
  });
});
