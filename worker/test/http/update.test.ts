// GET /update/{current}(docs/design/worker.md §9.3, 구현 중 변경 14 (사)·31): 200/204/400, 자격, latest.json 이상, deploy-worker 검사 계약(§9.4).
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LATEST_MAX } from "../../src/http/update";
import { SUMS_CACHE } from "../../src/http/releases";
import { createFakeChzzk } from "../fake-chzzk.mjs";
import { SEED_BASE } from "../seed-release.mjs";
import { installFakeChzzk, type FakeNet } from "../network";
import { ORIGIN, useClock, viaEnv, viaExports } from "./harness";
import { contractPath, DEPLOY_CONTRACT, GARBAGE_BEARER } from "../deploy-contract.mjs";
import { clearMac, countingDist, type Cred, type Creds, credHeaders, makeCreds, seedDist, seedMac, seedMainWithoutMac, V1, V2 } from "./release-fixture";

let seed: Map<string, Uint8Array>;
let creds: Creds;
let net: FakeNet;
const statuses: number[] = [];

beforeAll(async () => {
  seed = await seedDist();
});

beforeEach(async () => {
  useClock();
  net = installFakeChzzk(createFakeChzzk());
  SUMS_CACHE.clear();
  creds = await makeCreds();
});

afterEach(() => {
  expect(net.unhandled).toEqual([]);
  expect(statuses.filter((s) => s >= 300 && s < 400)).toEqual([]);
  statuses.length = 0;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function get(path: string, cred: Cred, headers: Record<string, string> = {}): Promise<Response> {
  const res = await viaExports(ORIGIN + path, { method: "GET", headers: { ...credHeaders(creds, cred), ...headers } });
  statuses.push(res.status);
  return res;
}
const bytes = async (res: Response) => new Uint8Array(await res.arrayBuffer());
const latest = () => seed.get("releases/latest.json") as Uint8Array;
// 시드 latest.json의 url 출처(SEED_BASE)는 테스트 Worker 출처(ORIGIN)와 다르다. /update는 url 출처를 응답하는 Worker에 맞추므로 기대값도 그렇게 만든다
const servedJson = () => JSON.parse(new TextDecoder().decode(latest()).replaceAll(SEED_BASE, ORIGIN)) as unknown;
const json = async (res: Response) => JSON.parse(new TextDecoder().decode(await bytes(res))) as unknown;

describe("200·204", () => {
  it("ci /update/0.1.0: 200, 본문 = latest.json 바이트, 헤더", async () => {
    const res = await get("/update/0.1.0", "ci");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    const body = await bytes(res);
    expect(res.headers.get("Content-Length")).toBe(String(body.byteLength));
    expect(res.headers.get("Cache-Control")).toBe("private, no-store, no-transform");
    expect(JSON.parse(new TextDecoder().decode(body))).toEqual(servedJson());
  });

  it("app /update/0.1.0: 200", async () => {
    const res = await get("/update/0.1.0", "app");
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual(servedJson());
  });

  it.each(["0.2.0", "0.3.0", "0.2.1-rc.1"])("app /update/%s: 204, 본문 없음", async (v) => {
    const res = await get(`/update/${v}`, "app");
    expect(res.status).toBe(204);
    expect((await bytes(res)).byteLength).toBe(0);
  });

  it("0.2.0-rc.1은 prerelease가 낮아 200", async () => {
    const res = await get("/update/0.2.0-rc.1", "app");
    expect(res.status).toBe(200);
    await res.arrayBuffer();
  });
});

describe("400 bad_version(자격 없이도)", () => {
  it.each(["/update/not-semver", "/update/1.0", "/update/01.0.0", "/update/0.1.0%2Bbuild", "/update/0.1.0+build", "/update/%ZZ"])("%s", async (path) => {
    const res = await get(path, "none");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: "bad_version" });
  });
});

describe("자격", () => {
  it("없으면 401, 웹 쿠키는 401(웹 불가)", async () => {
    const a = await get("/update/0.1.0", "none");
    expect([a.status, await a.json()]).toEqual([401, { code: "invalid_token" }]);
    const b = await get("/update/0.1.0", "web");
    expect([b.status, await b.json()]).toEqual([401, { code: "invalid_token" }]);
    const c = await get("/update/0.1.0", "webAdmin");
    expect(c.status).toBe(401);
    await c.text();
  });

  it("폐기된 세션 401 · 허용 해제 403", async () => {
    const a = await get("/update/0.1.0", "appRevoked");
    expect([a.status, await a.json()]).toEqual([401, { code: "session_revoked" }]);
    const b = await get("/update/0.1.0", "appDisallowed");
    expect([b.status, await b.json()]).toEqual([403, { code: "not_allowed" }]);
  });

  it.each(["Bearer dev-ci-token-x", "Bearer Dev-ci-token", "Bearer not-a-token", "Basic abc"])("틀린 Authorization %j는 401", async (value) => {
    const res = await get("/update/0.1.0", "none", { Authorization: value });
    expect(res.status).toBe(401);
    await res.text();
  });
});

describe("latest.json 상태", () => {
  async function withLatest(body: Uint8Array | null, run: () => Promise<void>): Promise<void> {
    try {
      if (body === null) await env.DIST.delete("releases/latest.json");
      else await env.DIST.put("releases/latest.json", body);
      await run();
    } finally {
      await env.DIST.put("releases/latest.json", latest());
    }
  }

  it("없으면 204(첫 릴리스 전·롤백 none)", async () => {
    await withLatest(null, async () => {
      const res = await get("/update/0.1.0", "ci");
      expect(res.status).toBe(204);
    });
  });

  it.each([
    ["version이 숫자", new TextEncoder().encode('{"version":1}')],
    ["JSON이 아님", new TextEncoder().encode("not json")],
    ["BOM + 정상 JSON", new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('{"version":"9.0.0"}')])],
    ["64KiB 초과", new Uint8Array(LATEST_MAX + 1).fill(0x20)],
  ])("%s는 500 internal + release.latest_invalid", async (_name, body) => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    await withLatest(body, async () => {
      const res = await get("/update/0.1.0", "ci");
      expect([res.status, await res.json()]).toEqual([500, { code: "internal" }]);
    });
    expect(logSpy.mock.calls.map((c) => JSON.parse(String(c[0])))).toContainEqual(expect.objectContaining({ event: "release.latest_invalid", level: "error" }));
  });

  it("롤백 직후: latest.json이 바뀌면 다음 요청에 곧바로 맞는다(캐시 없음)", async () => {
    const old = seed.get("releases/0.1.0/manifest.json") as Uint8Array;
    await withLatest(old, async () => {
      const res = await get("/update/0.1.0", "app");
      expect(res.status).toBe(204);
    });
    const res = await get("/update/0.1.0", "app");
    expect(res.status).toBe(200);
    await res.arrayBuffer();
  });
});

describe("Worker 이름 변경 전환(구현 중 변경 103): 옛 앱이 출처 불일치로 Untrusted가 되지 않는다", () => {
  it("R2의 latest.json이 다른 Worker 출처를 품어도 응답의 platforms[*].url은 이 Worker 출처다", async () => {
    const other = "https://other-worker.example.test";
    const m = JSON.parse(new TextDecoder().decode(latest())) as { platforms: Record<string, { signature: string; url: string }> };
    const sigs = Object.fromEntries(Object.entries(m.platforms).map(([k, v]) => [k, v.signature]));
    for (const v of Object.values(m.platforms)) v.url = v.url.replace(SEED_BASE, other);
    expect(Object.values(m.platforms).every((v) => v.url.startsWith(other))).toBe(true);
    try {
      await env.DIST.put("releases/latest.json", new TextEncoder().encode(JSON.stringify(m)));
      const res = await get("/update/0.1.0", "app");
      expect(res.status).toBe(200);
      const out = (await res.json()) as { platforms: Record<string, { signature: string; url: string }> };
      for (const [k, v] of Object.entries(out.platforms)) {
        expect(new URL(v.url).origin, k).toBe(ORIGIN);
        expect(v.signature, k).toBe(sigs[k]);
      }
    } finally {
      await env.DIST.put("releases/latest.json", latest());
    }
  });
});

describe("맥 줄 분리(구현 중 변경 137)", () => {
  const V3 = "0.3.1";
  const MAC = "darwin-aarch64";
  interface Served {
    readonly version: string;
    readonly platforms: Record<string, { signature: string; url: string }>;
  }
  const served = async (path: string): Promise<{ status: number; body: Served | null }> => {
    const res = await get(path, "app");
    const b = await bytes(res);
    return { status: res.status, body: b.byteLength === 0 ? null : (JSON.parse(new TextDecoder().decode(b)) as Served) };
  };
  const logged = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);

  // 기본 줄은 맥이 빠진 0.3.1이고, 맥 줄은 시험마다 넣는다
  beforeEach(async () => {
    await seedMainWithoutMac(V3);
  });
  afterEach(async () => {
    await clearMac();
    await seedDist();
  });

  it("맥이 뒤처짐: darwin은 맥 줄의 0.2.0, windows·linux는 기본 줄의 0.3.1", async () => {
    await seedMac([V2]);
    const mac = await served("/update/0.1.0?os=darwin");
    expect([mac.status, mac.body?.version, Object.keys(mac.body?.platforms ?? {})]).toEqual([200, V2, [MAC]]);
    // url 출처 맞추기가 /releases-mac/에도 걸린다(앱은 다른 출처를 거부한다)
    expect(mac.body?.platforms[MAC]?.url.startsWith(`${ORIGIN}/releases-mac/${V2}/`)).toBe(true);
    expect((await served("/update/0.2.0?os=darwin")).status).toBe(204);
    for (const os of ["windows", "linux"]) {
      const r = await served(`/update/0.2.0?os=${os}`);
      expect([os, r.body?.version, MAC in (r.body?.platforms ?? {})]).toEqual([os, V3, false]);
    }
  });

  it("os가 없거나 모르는 값: 버전이 다르면 기본 줄 그대로(맥 항목 없음)", async () => {
    await seedMac([V2]);
    for (const q of ["", "?os=", "?os=macos", "?os=Darwin", "?x=1"]) {
      const r = await served(`/update/0.1.0${q}`);
      expect([q, r.status, r.body?.version, MAC in (r.body?.platforms ?? {})]).toEqual([q, 200, V3, false]);
    }
  });

  it("os가 없고 두 줄의 버전이 같으면 맥 항목을 합친다(나머지 항목은 그대로)", async () => {
    await seedMac([V3]);
    const r = await served("/update/0.1.0");
    expect(r.body?.version).toBe(V3);
    expect(r.body?.platforms[MAC]?.url.startsWith(`${ORIGIN}/releases-mac/${V3}/`)).toBe(true);
    const main = await served("/update/0.1.0?os=windows");
    const { [MAC]: _mac, ...rest } = r.body?.platforms ?? {};
    expect(rest).toEqual(main.body?.platforms);
  });

  it("맥 줄이 없음: darwin은 기본 줄에 맥 항목이 없으면 204, 있으면(0.24.0 이하 모양) 기본 줄", async () => {
    expect((await served("/update/0.1.0?os=darwin")).status).toBe(204);
    await seedDist();
    const r = await served("/update/0.1.0?os=darwin");
    expect([r.status, r.body?.version, r.body?.platforms[MAC]?.url.startsWith(`${ORIGIN}/releases/${V2}/`)]).toEqual([200, V2, true]);
  });

  it("기본 줄에 이미 맥 항목이 있으면(옛 버전으로 되돌림) 맥 줄을 섞지 않는다", async () => {
    await seedDist();
    await seedMac([V2]);
    const r = await served("/update/0.1.0");
    expect(r.body?.platforms[MAC]?.url.startsWith(`${ORIGIN}/releases/${V2}/`)).toBe(true);
  });

  it.each([
    ["JSON이 아님", new TextEncoder().encode("{")],
    ["64KiB 초과", new Uint8Array(LATEST_MAX + 1).fill(0x20)],
    ["맥 항목 없음", new TextEncoder().encode(JSON.stringify({ version: V3, platforms: {} }))],
    ["맥 항목에 서명 없음", new TextEncoder().encode(JSON.stringify({ version: V3, platforms: { [MAC]: { url: "https://w.example.test/releases-mac/x" } } }))],
  ])("깨진 맥 줄(%s): 기본 줄 응답은 바이트까지 그대로 + 로그, darwin은 500", async (_name, body) => {
    const plain = await bytes(await get("/update/0.1.0", "app"));
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    await env.DIST.put("releases-mac/latest.json", body);
    const res = await get("/update/0.1.0", "app");
    expect(res.status).toBe(200);
    expect(await bytes(res)).toEqual(plain);
    expect(logged(spy)).toContainEqual(expect.objectContaining({ event: "release.latest_invalid", level: "error", reason: "mac" }));
    const mac = await get("/update/0.1.0?os=darwin", "app");
    expect([mac.status, await mac.json()]).toEqual([500, { code: "internal" }]);
  });

  it("맥 줄 읽기가 던져도 os 없는 응답은 기본 줄 그대로 + 로그", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { dist } = countingDist({ throwOnGet: ["releases-mac/latest.json"] });
    const res = await viaEnv({ DIST: dist })(`${ORIGIN}/update/0.1.0`, { method: "GET", headers: credHeaders(creds, "app") });
    expect([res.status, ((await res.json()) as Served).version]).toEqual([200, V3]);
    expect(logged(spy)).toContainEqual(expect.objectContaining({ event: "release.latest_invalid", reason: "mac_r2" }));
  });

  it("os는 자격·버전 문법 판정을 바꾸지 않는다", async () => {
    expect((await get("/update/0.1.0?os=darwin", "none")).status).toBe(401);
    expect((await get("/update/nope?os=darwin", "app")).status).toBe(400);
    expect(V1).toBe("0.1.0");
  });
});

describe("deploy-worker 검사 계약(§9.4, 구현 중 변경 36 (아), 표는 test/deploy-contract.mjs)", () => {
  // 같은 표를 scripts/ci/release.test.mjs가 release.mjs WORKER_CHECKS·judgeCheck·가짜 Worker(worker-stub.mjs)와 대조한다
  const version = "0.2.0";
  it("시드 latest가 표의 {version}이다", () => {
    expect((JSON.parse(new TextDecoder().decode(latest())) as { version: string }).version).toBe(version);
  });
  for (const row of DEPLOY_CONTRACT) {
    it(`${row.id}: ${row.cred} ${row.path}`, async () => {
      const headers: Record<string, string> = row.cred === "garbage" ? { Authorization: `Bearer ${GARBAGE_BEARER}` } : {};
      // 표가 3xx를 기대하는 행(neg-admin, W6부터 303 /)만 afterEach의 "3xx 0건" 단언에서 뺀다(구현 중 변경 36 (아)). 나머지 행은 그대로 센다
      const cred = row.cred === "garbage" ? "none" : row.cred;
      const res = await viaExports(ORIGIN + contractPath(row, version), { method: "GET", headers: { ...credHeaders(creds, cred), ...headers } });
      if (!(row.status !== undefined && row.status >= 300 && row.status < 400)) statuses.push(res.status);
      if (row.notOk) expect(res.status < 200 || res.status > 299).toBe(true);
      else expect(res.status).toBe(row.status);
      if (row.location !== undefined) expect(res.headers.get("Location")).toBe(row.location);
      const body = await bytes(res);
      if (row.body === "latest") {
        if (row.path.startsWith("/update/")) expect(JSON.parse(new TextDecoder().decode(body))).toEqual(servedJson());
        else expect(body).toEqual(latest());
      }
      if (row.code !== undefined) expect(JSON.parse(new TextDecoder().decode(body))).toEqual({ code: row.code });
      if (row.status === 204) expect(body.byteLength).toBe(0);
    });
  }
});
