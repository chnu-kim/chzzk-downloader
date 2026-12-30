// Worker 요청 하나가 부르는 R2 연산 수(docs/design/worker.md 구현 중 변경 11 (라)·16 (다)·31 (바)·33 (나)): get + head ≤ 2(설치 파일 4·맥 랜딩의 물러남 3, 137), list·쓰기 0.
// 모든 경로(200·206·304·416·404·403·401·400·CI 토큰·/update 200/204, SUMS 캐시 미스 포함)를 호출 계수 래퍼로 센다.
// 이 파일의 부서진 fixture 버전: 0.5.0(목록에만 있고 객체는 없음), 0.3.0(SHA256SUMS 해석 실패). 캐시 규칙 시험은 0.7.0(64KiB 초과 SUMS)·0.8.0(처음엔 없음)을 쓴다.
import { env } from "cloudflare:workers";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LATEST_VIEW_CACHE, LATEST_VIEW_TTL_MS } from "../../src/http/landing";
import { NOTICE_CACHE } from "../../src/http/notice";
import { SUMS_CACHE } from "../../src/http/releases";
import { sha256Hex as tokenHash } from "../../src/core/token";
import { AUTH_STORE_NAME } from "../../src/store/AuthStore";
import { createFakeChzzk } from "../fake-chzzk.mjs";
import { buildSeed, fakeBytes, sha256Hex } from "../seed-release.mjs";
import { installFakeChzzk, type FakeNet } from "../network";
import { ADMINS, B2, webLogin } from "../store/helpers";
import { advance, ORIGIN, store, useClock, viaEnv, viaExports } from "./harness";
import { type CountingOpts, type Cred, type Creds, clearMac, countingDist, credHeaders, DEB, DMG, file, makeCreds, seedDist, seedInvalidSums, seedListedMissing, seedMac, TABLE, V2 } from "./release-fixture";

let creds: Creds;
let net: FakeNet;
/** 로그아웃으로 폐기된 웹 세션의 쿠키(랜딩 행 #59) */
let revokedWebCookie = "";
let etag = "";
const LISTED5 = file("0.5.0", "x.bin");
const R = (name: string, v = V2) => `/releases/${v}/${name}`;
const LATEST = "/releases/latest.json";

beforeAll(async () => {
  await seedDist();
  await seedListedMissing("0.5.0", LISTED5);
  await seedInvalidSums("0.3.0");
  etag = (await env.DIST.head(`releases/${V2}/${DMG}`))?.httpEtag ?? "";
});

beforeEach(async () => {
  useClock();
  net = installFakeChzzk(createFakeChzzk());
  SUMS_CACHE.clear();
  LATEST_VIEW_CACHE.clear();
  NOTICE_CACHE.clear();
  creds = await makeCreds();
  const now = Date.now();
  const w = await webLogin(store(), { channelId: B2, now });
  const c = await store().webCheck(await tokenHash(w.cookieToken), ADMINS, now);
  if (!c.ok || !(await store().revoke(c.sessionId, "logout", B2, now))) throw new Error("웹 세션 폐기 실패");
  revokedWebCookie = w.cookieToken;
});

afterEach(() => {
  expect(net.unhandled).toEqual([]);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// 쿠키를 직접 싣는 자격(랜딩 `/`): 형식 밖·형식은 맞지만 모르는 값·폐기된 세션
type CookieCred = "cookieGarbage" | "cookieUnknown" | "cookieRevoked";

interface Row {
  readonly n: number;
  readonly cred: Cred | "ciWrong" | CookieCred;
  readonly method?: "GET" | "HEAD";
  readonly path: string;
  readonly headers?: Record<string, string>;
  /**
   * miss = SUMS·랜딩 latest·공지 캐시를 비운다, hit = 같은 경로를 한 번 먼저 보내 캐시를 데운다(계수 없이),
   * latestOnly = 데운 뒤 SUMS 캐시만 비운다, stale = 데운 뒤 랜딩 latest·공지 캐시가 만료된다, 없으면 상관없다
   */
  readonly cache?: "miss" | "hit" | "latestOnly" | "stale";
  readonly opts?: CountingOpts;
  readonly status: number;
  readonly get: number;
  readonly head: number;
  /** DO RPC 호출 수(정했으면 센다, 구현 중 변경 38 (라)의 "인증 없는 증폭 ≤ 1") */
  readonly rpc?: number;
}

// etag는 beforeAll이 R2에서 읽는다: 표에는 자리표시를 두고 실행 때 바꾼다
const ETAG = "$ETAG";
const INM = { "If-None-Match": ETAG };
const UA_MAC = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15" };
/** 요청 하나의 R2 상한(구현 중 변경 138): 설치 파일은 두 줄이라 4, 맥으로 들어온 랜딩은 맥 줄이 없을 때만 3, 나머지는 2 */
const maxOf = (path: string, mac: boolean): number => (path === "/download" ? 4 : path === "/" && mac ? 3 : 2);
const ROWS: readonly Row[] = [
  { n: 1, cred: "ci", path: LATEST, status: 200, get: 1, head: 0 },
  { n: 2, cred: "ci", method: "HEAD", path: LATEST, status: 200, get: 0, head: 1 },
  { n: 3, cred: "ci", path: R(DMG), status: 200, get: 1, head: 0 },
  { n: 4, cred: "ci", path: R(DMG), headers: { Range: "bytes=0-9" }, status: 206, get: 1, head: 0 },
  { n: 5, cred: "ci", path: R(DMG), headers: { Range: "bytes=5000-" }, status: 416, get: 1, head: 0 },
  { n: 6, cred: "ci", path: R("previous"), status: 200, get: 1, head: 0 },
  { n: 7, cred: "ci", path: "/releases/0.9.9/SHA256SUMS", status: 404, get: 1, head: 0 },
  { n: 8, cred: "ci", path: R(DMG), headers: INM, status: 304, get: 1, head: 0 },
  { n: 9, cred: "app", path: R(DMG), cache: "miss", status: 200, get: 2, head: 0 },
  { n: 10, cred: "app", path: R(DMG), cache: "hit", status: 200, get: 1, head: 0 },
  { n: 11, cred: "app", path: R(DMG), headers: { Range: "bytes=0-9" }, cache: "miss", status: 206, get: 2, head: 0 },
  { n: 12, cred: "app", path: R(DMG), headers: { Range: "bytes=5000-" }, cache: "miss", status: 416, get: 2, head: 0 },
  { n: 13, cred: "app", path: R(DMG), headers: { Range: "bytes=-10" }, cache: "hit", status: 206, get: 1, head: 0 },
  { n: 14, cred: "app", path: R(DMG), headers: INM, cache: "miss", status: 304, get: 2, head: 0 },
  { n: 15, cred: "app", method: "HEAD", path: R(DMG), cache: "miss", status: 200, get: 1, head: 1 },
  { n: 16, cred: "app", path: R("manifest.json"), cache: "miss", status: 200, get: 1, head: 0 },
  { n: 17, cred: "app", path: R("SHA256SUMS"), cache: "miss", status: 200, get: 1, head: 0 },
  { n: 18, cred: "app", path: R("previous"), cache: "miss", status: 403, get: 0, head: 0 },
  { n: 19, cred: "app", path: LATEST, status: 403, get: 0, head: 0 },
  { n: 20, cred: "app", path: R("unlisted.bin"), cache: "miss", status: 403, get: 1, head: 0 },
  { n: 21, cred: "app", path: R("x.dmg", "0.9.9"), cache: "miss", status: 403, get: 1, head: 0 },
  { n: 22, cred: "app", path: R(LISTED5, "0.5.0"), cache: "miss", status: 404, get: 2, head: 0 },
  { n: 23, cred: "app", path: R(LISTED5, "0.5.0"), headers: { Range: "bytes=0-9" }, cache: "miss", status: 404, get: 2, head: 0 },
  { n: 24, cred: "web", path: R(DEB), headers: { Range: "bytes=0-0" }, cache: "miss", status: 206, get: 2, head: 0 },
  { n: 25, cred: "web", path: R(DEB), headers: { Range: "bytes=5000-" }, cache: "miss", status: 416, get: 2, head: 0 },
  // 웹 쿠키는 보지 않는다(구현 중 변경 113): Authorization 없는 요청과 같고 DO 0회
  { n: 26, cred: "web", path: R(DEB), cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  { n: 27, cred: "app", path: R(DMG), headers: { Range: "bytes=0-9" }, cache: "miss", opts: { throwOnRange: true }, status: 416, get: 2, head: 0 },
  // Authorization 없음 = anonymous(구현 중 변경 113): 설치 파일은 받고 DO는 0회. 나머지 anonymous 행은 #63~
  { n: 28, cred: "none", path: R(DMG), cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  { n: 29, cred: "garbage", path: R(DMG), status: 401, get: 0, head: 0 },
  { n: 30, cred: "appRevoked", path: R(DMG), status: 401, get: 0, head: 0 },
  { n: 31, cred: "appDisallowed", path: R(DMG), status: 403, get: 0, head: 0 },
  { n: 32, cred: "ciWrong", path: R(DMG), status: 401, get: 0, head: 0 },
  { n: 33, cred: "none", path: "/releases/0.2.0/a%2Fb", status: 400, get: 0, head: 0 },
  { n: 34, cred: "ci", path: "/update/0.1.0", status: 200, get: 1, head: 0 },
  { n: 35, cred: "ci", path: "/update/0.2.0", status: 204, get: 1, head: 0 },
  { n: 36, cred: "app", path: "/update/0.1.0", status: 200, get: 1, head: 0 },
  { n: 37, cred: "app", path: "/update/bad", status: 400, get: 0, head: 0 },
  { n: 38, cred: "app", path: "/update/0.1.0", opts: { hide: [LATEST.slice(1)] }, status: 204, get: 1, head: 0 },
  { n: 39, cred: "none", path: "/update/0.1.0", status: 401, get: 0, head: 0 },
  { n: 40, cred: "web", path: "/update/0.1.0", status: 401, get: 0, head: 0 },
  // HEAD 조건부·HEAD + Range(Range는 무시, 구현 중 변경 33 (나))
  { n: 41, cred: "ci", method: "HEAD", path: R(DMG), headers: INM, status: 304, get: 0, head: 1 },
  { n: 42, cred: "app", method: "HEAD", path: R(DMG), headers: { Range: "bytes=0-9" }, cache: "miss", status: 200, get: 1, head: 1 },
  { n: 43, cred: "app", method: "HEAD", path: R(DMG), headers: INM, cache: "miss", status: 304, get: 1, head: 1 },
  // R2가 10039를 던지는 range 경로는 조건부(INM)를 보지 못하고 416이다(releases.ts getObject 주석)
  { n: 44, cred: "app", path: R(DMG), headers: { ...INM, Range: "bytes=5000-" }, cache: "miss", opts: { throwOnRange: true }, status: 416, get: 2, head: 0 },
  // 랜딩 `/`(구현 중 변경 38 (가)·113, web.md §15-40): 로그인과 상관없이 latest.json(5분 캐시) + service/notice.json(/notice와 같은 5분 캐시) 2회 이하.
  // SHA256SUMS는 읽지 않는다(/download가 맡는다). 쿠키를 읽지 않아 DO 0회(ADR-0041)
  { n: 45, cred: "none", path: "/", cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  { n: 46, cred: "garbage", path: "/", cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  { n: 47, cred: "web", path: "/", cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  { n: 48, cred: "web", path: "/", cache: "hit", status: 200, get: 0, head: 0 },
  { n: 49, cred: "web", path: "/", cache: "latestOnly", status: 200, get: 0, head: 0 },
  { n: 50, cred: "web", path: "/", cache: "stale", status: 200, get: 2, head: 0 },
  { n: 51, cred: "web", path: "/", cache: "miss", opts: { hide: [LATEST.slice(1)] }, status: 200, get: 2, head: 0 },
  { n: 52, cred: "web", path: "/", cache: "miss", opts: { hide: [`releases/${V2}/SHA256SUMS`] }, status: 200, get: 2, head: 0 },
  { n: 53, cred: "web", path: "/", cache: "miss", opts: { override: { [LATEST.slice(1)]: new TextEncoder().encode("{") } }, status: 200, get: 2, head: 0 },
  { n: 54, cred: "webAdmin", path: "/", cache: "miss", opts: { override: { [LATEST.slice(1)]: new Uint8Array(65_537).fill(0x20) } }, status: 200, get: 2, head: 0 },
  // 랜딩은 쿠키만 본다(구현 중 변경 38 (다)): 앱 access·CI 토큰은 비로그인과 같다. 형식 밖 쿠키는 DO도 0회, 형식이 맞으면 webCheck 1회
  { n: 55, cred: "app", path: "/", cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  { n: 56, cred: "ci", path: "/", cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  { n: 57, cred: "cookieGarbage", path: "/", cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  { n: 58, cred: "cookieUnknown", path: "/", cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  { n: 59, cred: "cookieRevoked", path: "/", cache: "miss", status: 200, get: 2, head: 0, rpc: 0 },
  // R2가 던져도 랜딩은 200(구현 중 변경 38 (가)): 던진 latest.json get 1회 + 공지 get 1회
  { n: 60, cred: "web", path: "/", cache: "miss", opts: { throwOnGet: [LATEST.slice(1)] }, status: 200, get: 2, head: 0, rpc: 0 },
  // /api/me는 store me RPC 하나(구현 중 변경 105 (바)): 위임 읽기를 더해도 DO 호출 수가 늘지 않는다. R2는 만지지 않는다
  { n: 61, cred: "app", path: "/api/me", status: 200, get: 0, head: 0, rpc: 1 },
  { n: 62, cred: "garbage", path: "/api/me", status: 401, get: 0, head: 0, rpc: 0 },
  // anonymous(구현 중 변경 113): Range·HEAD도 DO 0회, 안 보이는 키는 옛 "토큰 없음"과 같은 401(목록 밖 파일은 SUMS 1회)
  { n: 63, cred: "none", path: R(DMG), headers: { Range: "bytes=0-9" }, cache: "hit", status: 206, get: 1, head: 0, rpc: 0 },
  { n: 64, cred: "none", method: "HEAD", path: R(DMG), cache: "miss", status: 200, get: 1, head: 1, rpc: 0 },
  { n: 65, cred: "none", path: LATEST, status: 401, get: 0, head: 0, rpc: 0 },
  { n: 66, cred: "none", path: R("previous"), status: 401, get: 0, head: 0, rpc: 0 },
  { n: 67, cred: "none", path: R("unlisted.bin"), cache: "miss", status: 401, get: 1, head: 0, rpc: 0 },
  // 사이트 개편(ADR-0041·0043·0045): 공개 페이지는 쿠키가 있어도 DO 0회, 내 기기는 R2 0회. 설치 파일은 두 줄의 latest.json + 줄마다 SHA256SUMS(구현 중 변경 138)
  { n: 68, cred: "web", path: "/download", cache: "miss", status: 200, get: 3, head: 0, rpc: 0 },
  { n: 69, cred: "web", path: "/download", cache: "hit", status: 200, get: 0, head: 0, rpc: 0 },
  { n: 70, cred: "web", path: "/me", status: 200, get: 0, head: 0, rpc: 2 },
  { n: 71, cred: "none", path: "/me", status: 200, get: 0, head: 0, rpc: 0 },
  { n: 72, cred: "cookieUnknown", path: "/me", status: 200, get: 0, head: 0, rpc: 1 },
  { n: 73, cred: "web", path: "/docs", status: 200, get: 0, head: 0, rpc: 0 },
  { n: 74, cred: "web", path: "/docs/install", status: 200, get: 0, head: 0, rpc: 0 },
  { n: 75, cred: "web", path: "/terms", status: 200, get: 0, head: 0, rpc: 0 },
  { n: 76, cred: "web", path: "/privacy", status: 200, get: 0, head: 0, rpc: 0 },
  { n: 77, cred: "web", path: "/help", status: 200, get: 0, head: 0, rpc: 0 },
  { n: 78, cred: "web", path: "/nope", status: 404, get: 0, head: 0, rpc: 0 },
  // 맥 줄(구현 중 변경 138). 이 표의 R2에는 맥 줄이 없다: 물러나는 길의 수다. 맥 줄이 있을 때는 아래 시험이 센다
  { n: 79, cred: "app", path: "/update/0.1.0?os=windows", status: 200, get: 1, head: 0 },
  { n: 80, cred: "app", path: "/update/0.1.0?os=darwin", status: 200, get: 2, head: 0 },
  { n: 81, cred: "none", path: "/", headers: UA_MAC, cache: "miss", status: 200, get: 3, head: 0, rpc: 0 },
  { n: 82, cred: "none", path: "/", headers: UA_MAC, cache: "hit", status: 200, get: 0, head: 0, rpc: 0 },
];

function authHeaders(cred: Row["cred"]): Record<string, string> {
  switch (cred) {
    case "ciWrong":
      return { Authorization: "Bearer dev-ci-token-x" };
    case "cookieGarbage":
      return { Cookie: "cdl_s=garbage" };
    case "cookieUnknown":
      return { Cookie: `cdl_s=cdw_${"A".repeat(43)}` };
    case "cookieRevoked":
      return { Cookie: `cdl_s=${revokedWebCookie}` };
    default:
      return credHeaders(creds, cred);
  }
}

/** env.AUTH를 감싸 DO RPC 호출 수를 센다(routes.ts는 요청마다 get(idFromName(…)) 한 번으로 stub을 만든다) */
function countingAuth(): { auth: DurableObjectNamespace; calls: { n: number } } {
  const calls = { n: 0 };
  const ns = {
    idFromName: (name: string) => env.AUTH.idFromName(name),
    get(id: DurableObjectId) {
      expect(id.equals(env.AUTH.idFromName(AUTH_STORE_NAME))).toBe(true);
      const stub = env.AUTH.get(id);
      return new Proxy(
        {},
        {
          get(_t, p) {
            const f: unknown = (stub as unknown as Record<PropertyKey, unknown>)[p];
            if (typeof f !== "function") return f;
            return (...args: unknown[]) => {
              calls.n++;
              return Reflect.apply(f, stub, args);
            };
          },
        },
      );
    },
  };
  return { auth: ns as unknown as DurableObjectNamespace, calls };
}

it("etag를 읽었다", () => {
  expect(etag).toMatch(/^"[0-9a-f]+"$/);
});

it("표는 82행이고 번호가 1부터 이어진다", () => {
  expect(ROWS.map((r) => r.n)).toEqual(Array.from({ length: 82 }, (_, i) => i + 1));
});

it.each(ROWS.map((r) => [`#${r.n} ${r.cred} ${r.method ?? "GET"} ${r.path} ${JSON.stringify(r.headers ?? {})} ${r.cache ?? ""}`, r] as const))("%s", async (_name, row) => {
  const extra = Object.fromEntries(Object.entries(row.headers ?? {}).map(([k, v]) => [k, v === ETAG ? etag : v]));
  const headers = { ...authHeaders(row.cred), ...extra };
  if (row.cache === "miss") {
    SUMS_CACHE.clear();
    LATEST_VIEW_CACHE.clear();
    NOTICE_CACHE.clear();
  }
  if (row.cache === "latestOnly" || row.cache === "stale") {
    const warm = await viaExports(ORIGIN + row.path, { method: "GET", headers: authHeaders(row.cred) });
    expect(warm.status).toBeLessThan(400);
    await warm.arrayBuffer();
    if (row.cache === "latestOnly") SUMS_CACHE.clear();
    else advance(LATEST_VIEW_TTL_MS);
  }
  if (row.cache === "hit") {
    const warm = await viaExports(ORIGIN + row.path, { method: "GET", headers: { ...authHeaders(row.cred), ...(row.headers === UA_MAC ? UA_MAC : {}) } });
    expect(warm.status).toBeLessThan(400);
    await warm.arrayBuffer();
  }
  const c = countingDist(row.opts);
  const a = countingAuth();
  const res = await viaEnv({ DIST: c.dist, ...(row.rpc === undefined ? {} : { AUTH: a.auth }) })(ORIGIN + row.path, { method: row.method ?? "GET", headers });
  await res.arrayBuffer();
  expect(res.status).toBe(row.status);
  expect([c.calls.get, c.calls.head]).toEqual([row.get, row.head]);
  expect([c.calls.list, c.calls.put, c.calls.delete, c.calls.multipart]).toEqual([0, 0, 0, 0]);
  expect(c.calls.get + c.calls.head).toBeLessThanOrEqual(maxOf(row.path, row.headers === UA_MAC));
  if (row.rpc !== undefined) expect(a.calls.n).toBe(row.rpc);
});

describe("맥 줄이 있을 때(구현 중 변경 138)", () => {
  const noMac = "0.3.1";
  beforeAll(async () => {
    await seedMac([V2]);
  });
  afterAll(clearMac);

  const count = async (path: string, headers: Record<string, string>, opts: CountingOpts = {}) => {
    SUMS_CACHE.clear();
    LATEST_VIEW_CACHE.clear();
    NOTICE_CACHE.clear();
    const c = countingDist(opts);
    const res = await viaEnv({ DIST: c.dist })(ORIGIN + path, { method: "GET", headers });
    await res.arrayBuffer();
    return [res.status, c.calls.get, c.calls.head];
  };

  it("맥으로 들어온 랜딩은 다시 2회, 설치 파일은 4회, 맥 파일은 2회", async () => {
    expect(await count("/", UA_MAC)).toEqual([200, 2, 0]);
    expect(await count("/", {})).toEqual([200, 2, 0]);
    expect(await count("/download", UA_MAC)).toEqual([200, 4, 0]);
    expect(await count(`/releases-mac/${V2}/${DMG}`, {})).toEqual([200, 2, 0]);
  });

  it("/update: os가 있으면 1회, 없고 기본 줄에 맥이 없으면 2회, 새 버전이 없으면 1회", async () => {
    const main = await buildSeed(TABLE, [noMac], { oses: ["linux", "windows"] });
    const override = { [LATEST.slice(1)]: main.get(LATEST.slice(1)) as Uint8Array };
    const h = credHeaders(creds, "app");
    expect(await count("/update/0.1.0?os=darwin", h, { override })).toEqual([200, 1, 0]);
    expect(await count("/update/0.1.0?os=linux", h, { override })).toEqual([200, 1, 0]);
    expect(await count("/update/0.1.0", h, { override })).toEqual([200, 2, 0]);
    expect(await count(`/update/${noMac}`, h, { override })).toEqual([204, 1, 0]);
  });
});

// SHA256SUMS 캐시 규칙(구현 중 변경 31 (바), releases.ts loadSums): 없음은 캐시하지 않고, 해석 실패·64KiB 초과는 캐시한다
const appGet = async (path: string, dist: R2Bucket) => {
  const res = await viaEnv({ DIST: dist })(ORIGIN + path, { method: "GET", headers: credHeaders(creds, "app") });
  await res.arrayBuffer();
  return res.status;
};

it("SUMS 캐시 (가) 없는 SUMS는 캐시하지 않는다: 두 번째도 SUMS get 1회, 올리면 200", async () => {
  const name = file("0.8.0", "x.bin");
  const path = R(name, "0.8.0");
  for (let i = 0; i < 2; i++) {
    const c = countingDist();
    expect(await appGet(path, c.dist)).toBe(403);
    expect([c.calls.get, c.calls.head]).toEqual([1, 0]);
  }
  const bytes = fakeBytes(name);
  await env.DIST.put(`releases/0.8.0/${name}`, bytes);
  await env.DIST.put("releases/0.8.0/SHA256SUMS", new TextEncoder().encode(`${await sha256Hex(bytes)}  ${name}\n`));
  const c = countingDist();
  expect(await appGet(path, c.dist)).toBe(200);
  expect([c.calls.get, c.calls.head]).toEqual([2, 0]);
});

it("SUMS 캐시 (나) 해석 실패(0.3.0)는 캐시한다: 데운 뒤 SUMS get 0회", async () => {
  const path = R(file("0.3.0", "darwin-aarch64.dmg"), "0.3.0");
  expect(await appGet(path, env.DIST)).toBe(403);
  const c = countingDist();
  expect(await appGet(path, c.dist)).toBe(403);
  expect([c.calls.get, c.calls.head]).toEqual([0, 0]);
});

it("SUMS 캐시 (다) 64KiB 초과 SUMS: META만 보이고 캐시 적중", async () => {
  await env.DIST.put("releases/0.7.0/SHA256SUMS", new Uint8Array(65_537).fill(97));
  const path = R(file("0.7.0", "x.bin"), "0.7.0");
  const first = countingDist();
  expect(await appGet(path, first.dist)).toBe(403);
  expect([first.calls.get, first.calls.head]).toEqual([1, 0]);
  const c = countingDist();
  expect(await appGet(path, c.dist)).toBe(403);
  expect([c.calls.get, c.calls.head]).toEqual([0, 0]);
  expect(await appGet(R("SHA256SUMS", "0.7.0"), env.DIST)).toBe(200);
});
