// 이용약관 동의 화면의 HTTP 흐름(ADR-0802). 시험 시계는 2030년이라 동의 화면이 켜져 있다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COPY } from "../../src/http/copy";
import { createFakeChzzk, FAKE_ACCOUNTS, type FakeAccountKey, type FakeChzzk } from "../fake-chzzk.mjs";
import { installFakeChzzk, type FakeNet } from "../network";
import { A1, ADMINS, query } from "../store/helpers";
import { allowedChannel, AppClient, APP_PORT, Browser, formBody, h1Of, parseLoopback, resetStore, store, useClock } from "./harness";

let fake: FakeChzzk;
let net: FakeNet;

beforeEach(async () => {
  useClock();
  await resetStore();
  // 새 채널이 자동으로 허가되는 운영과 같은 상태
  await store().setAutoAllowCap(100, A1, Date.now());
  fake = createFakeChzzk();
  net = installFakeChzzk(fake);
});
afterEach(() => {
  expect(net.unhandled).toEqual([]);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const manual = () => Object.assign(new Browser(), { autoAgree: false });
/** 웹 로그인을 콜백까지 */
async function web(b: Browser, account: FakeAccountKey = "b2") {
  fake.state.account = account;
  const callbackUrl = await b.authorize(await b.post("/auth/web/start"), fake);
  return { callbackUrl, cb: await b.get(callbackUrl) };
}
const page = async (b: Browser) => {
  const res = await b.get("/auth/terms");
  const t = await res.text();
  const v = (n: string) => new RegExp(`name="${n}" value="([^"]+)"`).exec(t)?.[1] ?? "";
  return { res, t, flow: v("flow"), version: v("version") };
};
const post = (b: Browser, f: Record<string, string>) => b.post("/auth/terms", undefined, formBody(f));

describe("웹", () => {
  it("새 채널: 콜백 303 /auth/terms(F 유지, 세션 없음) → 동의 → 로그인 → 다음 로그인은 화면 없음", async () => {
    const b = manual();
    const { cb } = await web(b);
    expect([cb.status, cb.headers.get("Location"), cb.headers.getSetCookie()]).toEqual([303, "/auth/terms", []]);
    const p = await page(b);
    expect([p.res.status, p.res.headers.get("Cache-Control"), h1Of(p.t)]).toEqual([200, "no-store", COPY.termsPage.title.new]);
    expect(p.version).toBe("2026-12-30");
    const ok = await post(b, { flow: p.flow, version: p.version, age: "yes", terms: "yes", choice: "agree" });
    expect([ok.status, ok.headers.get("Location")]).toEqual([303, "/me"]);
    expect(b.jar.has("cdl_s")).toBe(true);
    expect((await web(manual())).cb.headers.get("Location")).toBe("/me");
  });

  it("초대에서 온 새 채널: 동의한 뒤 초대 화면으로 돌아가고 아직 편집자가 아니다(ADR-1001)", async () => {
    await allowedChannel("b2".padStart(32, "0"), A1);
    const inv = await store().createInvite("b2".padStart(32, "0"), "주인", ADMINS, Date.now());
    if (!inv.ok) throw new Error("createInvite");
    const b = manual();
    fake.state.account = "c3";
    const cb = await b.get(await b.authorize(await b.post(`/invite/${inv.token}/start`), fake));
    expect(cb.headers.get("Location")).toBe("/auth/terms");
    const p = await page(b);
    expect(p.t).toContain(COPY.termsPage.invite("주인"));
    const ok = await post(b, { flow: p.flow, version: p.version, age: "yes", terms: "yes", choice: "agree" });
    expect([ok.status, ok.headers.get("Location")]).toEqual([303, `/invite/${inv.token}`]);
    expect(b.jar.has("cdl_f")).toBe(false);
    expect(await query(store(), "SELECT * FROM delegation")).toEqual([]);
    expect(await (await b.get(`/invite/${inv.token}`)).text()).toContain(COPY.invite.accept);
  });

  it("동의하지 않음: 취소 판이 이유를 말하고 세션·허가가 없다", async () => {
    const b = manual();
    await web(b);
    const p = await page(b);
    const no = await post(b, { flow: p.flow, version: p.version, choice: "decline" });
    expect(no.headers.get("Location")).toBe("/auth/done?r=cancelled");
    expect(await (await b.get("/auth/done?r=cancelled")).text()).toContain(COPY.termsPage.declined);
    expect(b.jar.has("cdl_s")).toBe(false);
    expect(await query(store(), "SELECT * FROM allowlist")).toEqual([]);
  });

  it("콜백 새로고침과 완료 판은 동의 화면으로 돌아온다", async () => {
    const b = manual();
    const { callbackUrl } = await web(b);
    const again = await b.get(callbackUrl);
    const done = await b.get(again.headers.get("Location") ?? "");
    expect([done.status, done.headers.get("Location")]).toEqual([303, "/auth/terms"]);
    expect((await page(b)).res.status).toBe(200);
  });

  it("두 번 누르면 409, 세션 쿠키는 그대로", async () => {
    const b = manual();
    await web(b);
    const p = await page(b);
    const f = { flow: p.flow, version: p.version, age: "yes", terms: "yes", choice: "agree" };
    await post(b, f);
    const s = b.jar.get("cdl_s");
    const twice = await post(b, f);
    expect([twice.status, h1Of(await twice.text()), b.jar.get("cdl_s")]).toEqual([409, COPY.termsPage.gone.title, s]);
  });

  it("다른 탭에서 다른 채널로 로그인하면 먼저 연 화면의 답은 적용되지 않는다", async () => {
    const b = manual();
    await web(b, "b2");
    const old = await page(b);
    await web(b, "c3");
    expect((await post(b, { flow: old.flow, version: old.version, age: "yes", terms: "yes", choice: "agree" })).status).toBe(409);
    expect(await query(store(), "SELECT * FROM terms_consent")).toEqual([]);
  });

  it("옛 판의 화면이면 다시 보이고, 다른 출처·모르는 choice는 아무것도 하지 않는다", async () => {
    const b = manual();
    await web(b);
    const p = await page(b);
    const stale = await post(b, { flow: p.flow, version: "2026-12-24", age: "yes", terms: "yes", choice: "agree" });
    expect([stale.status, stale.headers.get("Location")]).toEqual([303, "/auth/terms"]);
    expect((await b.post("/auth/terms", { Origin: "https://evil.example" }, formBody({ flow: p.flow, version: p.version, age: "yes", terms: "yes", choice: "agree" }))).status).toBe(403);
    expect((await post(b, { flow: p.flow, version: p.version, choice: "x" })).status).toBe(409);
    expect(await query(store(), "SELECT * FROM terms_consent")).toEqual([]);
  });

  it("[필수] 표시가 빠지면 400으로 다시 보이고 표시한 것은 남는다. 흐름은 그대로라 이어서 동의할 수 있다", async () => {
    const b = manual();
    await web(b);
    const p = await page(b);
    const base = { flow: p.flow, version: p.version, choice: "agree" };
    const res = await post(b, { ...base, age: "yes" });
    const t = await res.text();
    expect(res.status).toBe(400);
    expect(t).toContain('href="#terms-terms"');
    expect(t).not.toContain('href="#terms-age"');
    expect(t).toMatch(/id="terms-age"[^>]* checked>/);
    expect(await query(store(), "SELECT * FROM terms_consent")).toEqual([]);
    expect((await post(b, base)).status).toBe(400);
    expect((await post(b, { ...base, age: "yes", terms: "yes" })).headers.get("Location")).toBe("/me");
  });

  it("기존 허가 채널: 기록이 없다는 문장과 접힌 지우기 줄", async () => {
    await allowedChannel(FAKE_ACCOUNTS.b2.channelId, A1);
    const b = manual();
    await web(b);
    const { t } = await page(b);
    expect(t).toContain(COPY.termsPage.lead.first(FAKE_ACCOUNTS.b2.channelName));
    expect(t).toContain(COPY.termsPage.erase.title);
  });
});

describe("앱", () => {
  const start = async (b: Browser) => {
    const app = new AppClient();
    const s = await app.start(undefined, APP_PORT);
    fake.state.account = "b2";
    const cont = await b.post(new URL(s.body.loginUrl).pathname);
    expect((await b.get(await b.authorize(cont, fake))).headers.get("Location")).toBe("/auth/terms");
    return { app, s };
  };

  it("동의하면 루프백 grant를 받아 교환된다", async () => {
    const b = manual();
    const { app, s } = await start(b);
    const p = await page(b);
    expect(p.res.headers.get("Content-Security-Policy")).toContain("http://127.0.0.1:*");
    const r = await post(b, { flow: p.flow, version: p.version, age: "yes", terms: "yes", choice: "agree" });
    const loop = parseLoopback(r.headers.get("Location") ?? "");
    expect((await app.redeem(loop?.grant ?? "", s.loginSecret)).status).toBe(200);
  });

  it("동의하지 않으면 루프백으로 취소를 알린다", async () => {
    const b = manual();
    const { app, s } = await start(b);
    const p = await page(b);
    const r = await post(b, { flow: p.flow, version: p.version, choice: "decline" });
    const loop = parseLoopback(r.headers.get("Location") ?? "");
    expect(await (await app.redeem(loop?.grant ?? "", s.loginSecret)).json()).toMatchObject({ status: "cancelled" });
  });
});
