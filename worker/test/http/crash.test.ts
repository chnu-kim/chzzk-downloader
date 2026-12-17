// 크래시 보고 경로(UI 개편 F2-M1, AC-F2-03·04·06, worker.md 구현 중 변경 122): POST /api/crash 본문 검사(400·413, 저장 0),
// 세션당 하루 6번째 429, GET /admin/crash JSON, 로그에 본문 값·토큰·LEAK_SENTINEL 0.
import { runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CRASH_BODY_MAX, CRASH_SESSION_DAILY_MAX } from "../../src/core/crash";
import { ORIGIN, store, useClock, viaExports } from "./harness";
import { type Creds, credHeaders, makeCreds } from "./release-fixture";
import { B2, CRASH_REPORT as REPORT } from "../store/helpers";

const SENTINEL = "LEAK_SENTINEL";

let creds: Creds;
let lines: string[];

beforeEach(async () => {
  useClock();
  creds = await makeCreds();
  lines = [];
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
    lines.push(a.map(String).join(" "));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const rows = () => runInDurableObject(store(), (i) => i.db.first<{ n: number }>("SELECT count(*) AS n FROM crash_report")?.n ?? 0);

const post = (body: string, headers: Record<string, string> = {}) =>
  viaExports(`${ORIGIN}/api/crash`, { method: "POST", headers: { ...credHeaders(creds, "app"), "Content-Type": "application/json", ...headers }, body });

describe("POST /api/crash", () => {
  it("허용 목록 본문 → 201(본문 없음), 한 행", async () => {
    const before = await rows();
    const res = await post(JSON.stringify(REPORT));
    expect(res.status).toBe(201);
    expect(await res.text()).toBe("");
    expect(await rows()).toBe(before + 1);
  });

  it("거절(스키마 밖 키·정규식 밖 값·형식·크기) → 400/413, 저장 0", async () => {
    const before = await rows();
    const cases: [string, number, Record<string, string>?][] = [
      [JSON.stringify({ ...REPORT, installId: "x" }), 400],
      [JSON.stringify({ ...REPORT, sessionId: SENTINEL }), 400],
      [JSON.stringify((({ arch: _a, ...rest }) => rest)(REPORT)), 400],
      [JSON.stringify({ ...REPORT, location: `C:\\Users\\${SENTINEL}\\a.rs:1` }), 400],
      [JSON.stringify({ ...REPORT, location: "crates/../../etc/a.rs:1" }), 400],
      [JSON.stringify({ ...REPORT, osVersion: `ubuntu ${SENTINEL}` }), 400],
      [JSON.stringify({ ...REPORT, appVersion: "v1" }), 400],
      [JSON.stringify({ ...REPORT, os: "android" }), 400],
      [JSON.stringify({ ...REPORT, kind: "oom" }), 400],
      [JSON.stringify({ ...REPORT, format: 2 }), 400],
      [JSON.stringify([REPORT]), 400],
      ["{", 400],
      ["", 400],
      [JSON.stringify(REPORT), 400, { "Content-Type": "text/plain" }],
      [`{"pad":"${"a".repeat(CRASH_BODY_MAX - 9)}"}`, 413],
    ];
    for (const [body, status, headers] of cases) {
      const res = await post(body, headers);
      expect([body.slice(0, 60), res.status]).toEqual([body.slice(0, 60), status]);
    }
    expect(await rows()).toBe(before);
  });

  it(`크기 경계: ${CRASH_BODY_MAX}바이트까지는 크기로 거절하지 않고 +1이면 413`, async () => {
    const pad = (n: number) => `${JSON.stringify(REPORT).slice(0, -1)}${" ".repeat(n)}}`;
    const base = JSON.stringify(REPORT).length;
    const at = await post(pad(CRASH_BODY_MAX - base));
    expect(new TextEncoder().encode(pad(CRASH_BODY_MAX - base)).length).toBe(CRASH_BODY_MAX);
    expect(at.status).toBe(201);
    expect((await post(pad(CRASH_BODY_MAX - base + 1))).status).toBe(413);
  });

  it("허가 행 없는 활성 앱 세션 → /api/me와 같은 403 not_allowed, 저장 0", async () => {
    const before = await rows();
    await runInDurableObject(store(), (i) => i.db.run("DELETE FROM allowlist WHERE channel_id = ?", B2));
    const res = await post(JSON.stringify(REPORT));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "not_allowed" });
    const me = await viaExports(`${ORIGIN}/api/me`, { headers: credHeaders(creds, "app") });
    expect(me.status).toBe(403);
    expect(await rows()).toBe(before);
  });

  it(`같은 세션 ${CRASH_SESSION_DAILY_MAX + 1}번째 → 429 rate_limited`, async () => {
    for (let k = 0; k < CRASH_SESSION_DAILY_MAX; k++) expect((await post(JSON.stringify(REPORT))).status).toBe(201);
    const res = await post(JSON.stringify(REPORT));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ code: "rate_limited" });
  });

  it("로그: route·status·reason enum만, 본문 값·토큰·LEAK_SENTINEL 0", async () => {
    await post(JSON.stringify(REPORT));
    await post(JSON.stringify({ ...REPORT, osVersion: SENTINEL }));
    await post(JSON.stringify({ ...REPORT, location: `crates/${SENTINEL}.rs:1`, extra: SENTINEL }));
    await viaExports(`${ORIGIN}/api/crash`, { method: "POST", headers: { Authorization: `Bearer ${SENTINEL}`, "Content-Type": "application/json" }, body: JSON.stringify(REPORT) });
    const all = lines.join("\n");
    expect(all).not.toContain(SENTINEL);
    expect(all).not.toContain(creds.access.app);
    expect(all).not.toContain("crates/");
    expect(all).not.toContain("10.0.26100");
    const crash = lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((o) => String(o.event).startsWith("crash."));
    expect(crash.map((o) => [o.event, o.status, o.reason])).toEqual([
      ["crash.accepted", 201, undefined],
      ["crash.rejected", 400, "bad_schema"],
      ["crash.rejected", 400, "bad_schema"],
      ["crash.rejected", 401, "no_token"],
    ]);
    for (const o of crash) expect(Object.keys(o).every((k) => ["event", "level", "route", "status", "reason"].includes(k))).toBe(true);
  });
});

describe("GET /admin/crash", () => {
  it("관리자: 200 JSON, 받은 보고가 받은 날과 함께 보인다", async () => {
    expect((await post(JSON.stringify(REPORT))).status).toBe(201);
    const res = await viaExports(`${ORIGIN}/admin/crash`, { headers: credHeaders(creds, "webAdmin") });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toMatch(/^application\/json/);
    const body = (await res.json()) as { reports: Record<string, unknown>[] };
    expect(body.reports[0]).toEqual({ day: new Date(Date.now()).toISOString().slice(0, 10), ...REPORT });
  });

  it("관리자가 아니면 모두 같은 403 forbidden", async () => {
    for (const cred of ["none", "app", "appRevoked", "appDisallowed", "web", "ci", "garbage"] as const) {
      const res = await viaExports(`${ORIGIN}/admin/crash`, { headers: credHeaders(creds, cred) });
      expect([cred, res.status, await res.json()]).toEqual([cred, 403, { code: "forbidden" }]);
    }
  });
});
