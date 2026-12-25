// HTTP 흐름 테스트 도우미(테스트 파일이 아니다). 시계·쿠키 항아리·앱 클라이언트·로그인 전 과정.
// 흐름 테스트는 모두 redirect: "manual"로 303을 직접 따라간다(exports.default.fetch는 기본으로 따라간다, 구현 중 변경 26 (나)).
import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { expect, vi } from "vitest";
import { newSecret, sha256B64url, sha256Hex } from "../../src/core/token";
import worker from "../../src/index";
import { AUTH_STORE_NAME } from "../../src/store/AuthStore";
import type { FakeAccountKey, FakeChzzk } from "../fake-chzzk.mjs";
import { A1, ADMINS } from "../store/helpers";

export const ORIGIN = "http://localhost:8787";
export const HOUR = 3_600_000;
/** 앱 루프백 수신기 포트(테스트 기본값) */
export const APP_PORT = 49152;
const T0 = Date.UTC(2030, 0, 1);

let slot = 0;
/** 테스트마다 다른 기준 시각(흐름 상한 32·회전 상한·폴링 간격이 같은 파일의 테스트 사이에 새지 않게). 시각은 늘 실제보다 미래다 */
export function useClock(): number {
  vi.useFakeTimers({ toFake: ["Date"] });
  const t = T0 + ++slot * HOUR;
  vi.setSystemTime(t);
  return t;
}

export function advance(ms: number): void {
  vi.setSystemTime(Date.now() + ms);
}

export type Send = (url: string, init: RequestInit) => Promise<Response>;
export const viaExports: Send = (u, i) => exports.default.fetch(u, { ...i, redirect: "manual" });
export const viaEnv =
  (patch: Record<string, unknown>): Send =>
  (u, i) =>
    worker.fetch(new Request(u, i) as Parameters<typeof worker.fetch>[0], { ...env, ...patch } as Env);

export const store = () => env.AUTH.get(env.AUTH.idFromName(AUTH_STORE_NAME));

/** 한 파일의 테스트는 같은 DO 저장소를 쓴다: 세션·허용목록·거부 기록을 세어 보는 테스트는 먼저 비운다(흐름 표는 건드리지 않는다) */
export async function resetStore(): Promise<void> {
  await runInDurableObject(store(), (i) => {
    for (const table of ["refresh", "session", "allowlist", "denied", "audit", "delegation", "invite", "blocked", "terms_consent"]) i.db.run(`DELETE FROM ${table}`);
    // 자동 허가의 상한·오늘 센 수도 비운다(앞 테스트의 수가 다음 테스트의 상한을 먹지 않게)
    i.db.run("DELETE FROM meta WHERE k LIKE 'auto\\_allow\\_%' ESCAPE '\\'");
  });
  await closeAutoAllow();
}

/** 자동 허가를 끈다(상한 0, allowlist-open.md §6.3): 모르는 채널이 거부되는 것을 전제로 한 파일의 beforeEach가 부른다. 이미 0이면 같은 값을 다시 쓴다 */
export async function closeAutoAllow(): Promise<void> {
  await store().setAutoAllowCap(0, A1, Date.now());
}

type HeaderPatch = Record<string, string | null>;

function merge(base: Record<string, string>, patch?: HeaderPatch): Record<string, string> {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out;
}

/** 쿠키 항아리 + 수동 리디렉트. 우리 출처의 쿠키만 다룬다(Max-Age=0은 지운다) */
export class Browser {
  readonly jar = new Map<string, string>();
  constructor(
    readonly send: Send = viaExports,
    readonly origin = ORIGIN,
  ) {}

  private cookieHeader(): Record<string, string> {
    if (this.jar.size === 0) return {};
    return { Cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ") };
  }

  private absorb(res: Response): Response {
    for (const line of res.headers.getSetCookie()) {
      const [pair = "", ...attrs] = line.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      const gone = value === "" || attrs.some((a) => a.trim().toLowerCase() === "max-age=0");
      if (gone) this.jar.delete(name);
      else this.jar.set(name, value);
    }
    return res;
  }

  async get(pathOrUrl: string, headers?: HeaderPatch): Promise<Response> {
    const url = new URL(pathOrUrl, this.origin).toString();
    const res = this.absorb(await this.send(url, { method: "GET", headers: merge(this.cookieHeader(), headers) }));
    return this.autoAgree && new URL(url).pathname === "/auth/callback" && res.headers.get("Location") === "/auth/terms" ? this.answerTerms("agree") : res;
  }

  /** 이용약관 동의 화면을 열어 답한다(ADR-0802). autoAgree가 켜져 있으면 콜백 뒤에 저절로 한다 */
  autoAgree = true;
  async answerTerms(choice: "agree" | "decline"): Promise<Response> {
    const t = await (await this.get("/auth/terms")).text();
    const field = (n: string): string => new RegExp(`name="${n}" value="([^"]+)"`).exec(t)?.[1] ?? "";
    return this.post("/auth/terms", undefined, formBody({ flow: field("flow"), version: field("version"), choice, ...(choice === "agree" ? { age: "yes", terms: "yes" } : {}) }));
  }

  /** form POST(본문 기본은 빈 문자열). 기본 헤더: 맞는 Origin·Sec-Fetch-Site·form Content-Type(null을 주면 그 헤더를 뺀다) */
  async post(path: string, headers?: HeaderPatch, body: string | Uint8Array = ""): Promise<Response> {
    const base = { ...this.cookieHeader(), Origin: this.origin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" };
    return this.absorb(await this.send(new URL(path, this.origin).toString(), { method: "POST", headers: merge(base, headers), body }));
  }

  /** [계속]·web start의 303 Location을 가짜 치지직에 직접 보내고(Worker는 인가 주소를 부르지 않는다) 콜백 URL을 돌려준다 */
  async authorize(res: Response, fake: FakeChzzk): Promise<string> {
    expect(res.status).toBe(303);
    const location = res.headers.get("Location") ?? "";
    const r = await fake.handle(new Request(location));
    expect(r.status).toBe(302);
    return r.headers.get("Location") ?? "";
  }
}

export class AppClient {
  constructor(
    readonly send: Send = viaExports,
    readonly origin = ORIGIN,
  ) {}

  private json(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return this.send(this.origin + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  async start(ip?: string, port = APP_PORT): Promise<{ res: Response; body: any; loginSecret: string; verifier: string; port: number }> {
    const loginSecret = newSecret();
    const verifier = await sha256B64url(loginSecret);
    const res = await this.json("/auth/start", { port, loginVerifier: verifier, client: "app/0.2.0 macos" }, ip ? { "CF-Connecting-IP": ip } : {});
    return { res, body: await res.clone().json(), loginSecret, verifier, port };
  }

  /** 루프백 grant + 앱 비밀로 결과를 한 번 받는다 */
  redeem(grant: unknown, loginSecret: unknown): Promise<Response> {
    return this.json("/auth/redeem", { grant, loginSecret });
  }

  /** 본문을 그대로 보낸다(깨진 JSON·다른 Content-Type 시험) */
  raw(path: string, body: string, type = "application/json", ip?: string): Promise<Response> {
    return this.send(this.origin + path, { method: "POST", headers: { "Content-Type": type, ...(ip ? { "CF-Connecting-IP": ip } : {}) }, body });
  }

  refresh(token: unknown): Promise<Response> {
    return this.json("/auth/refresh", { refreshToken: token });
  }

  me(access?: string): Promise<Response> {
    return this.send(this.origin + "/api/me", { method: "GET", headers: access === undefined ? {} : { Authorization: `Bearer ${access}` } });
  }

  logout(o: { access?: string; refresh?: string; raw?: string }): Promise<Response> {
    const headers: Record<string, string> = {};
    if (o.access !== undefined) headers.Authorization = `Bearer ${o.access}`;
    return this.json("/auth/logout", o.raw ?? (o.refresh === undefined ? "" : { refreshToken: o.refresh }), headers);
  }
}

const LOOPBACK_RE = /^http:\/\/127\.0\.0\.1:(\d{4,5})\/chzzk-downloader\/login\?grant=(cdg_[A-Za-z0-9_-]{43})&state=([A-Za-z0-9_-]{43})$/;

/** 콜백 303의 루프백 Location을 풀어 낸다. 형식·포트 범위 밖이면 null */
export function parseLoopback(loc: string): { port: number; grant: string; state: string } | null {
  const m = LOOPBACK_RE.exec(loc);
  if (m === null) return null;
  const port = Number(m[1]);
  return port >= 1024 && port <= 65535 ? { port, grant: m[2]!, state: m[3]! } : null;
}

/** env.AUTH를 감싸 DO 스텁의 메서드 호출 이름을 모은다(DO 0회 단언용) */
export function countingSend(patch: Record<string, unknown> = {}): { send: Send; calls: string[] } {
  const calls: string[] = [];
  const AUTH = {
    idFromName: (n: string) => env.AUTH.idFromName(n),
    get: (id: DurableObjectId) =>
      new Proxy(env.AUTH.get(id), {
        get(t, p) {
          const v: unknown = Reflect.get(t, p);
          if (typeof v !== "function") return v;
          // RPC 메서드는 스텁에서 바로 부른다(apply·call도 원격 메서드 이름으로 보인다)
          const call = t as unknown as Record<PropertyKey, (...a: unknown[]) => Promise<unknown>>;
          return (...args: unknown[]) => {
            calls.push(String(p));
            return call[p]!(...args);
          };
        },
      }),
  } as unknown as DurableObjectNamespace;
  return { send: viaEnv({ ...patch, AUTH }), calls };
}

/** 흐름 행의 루프백 관련 열(handle로 찾는다) */
export const flowRows = (handle: string) =>
  runInDurableObject(store(), async (i) =>
    i.db.all<{ status: string; fail_code: string | null; port: number | null; grant_hash: string | null; grant_exp: number | null }>(
      "SELECT status, fail_code, port, grant_hash, grant_exp FROM flow WHERE handle_hash = ?",
      await sha256Hex(handle),
    ),
  );

/** 앱 로그인 전 과정(루프백). 단계마다 상태를 단언하고 결과를 돌려준다(승인이든 거부든 취소든 같은 길을 간다).
 * 루프백 Location은 따라가지 않고 해석만 한다. redeem이 false면 수령하지 않는다 */
export async function appFlow(o: { fake: FakeChzzk; browser?: Browser; app?: AppClient; port?: number; redeem?: boolean }) {
  const browser = o.browser ?? new Browser();
  const app = o.app ?? new AppClient();
  const { res: startRes, body: start, loginSecret, verifier } = await app.start(undefined, o.port ?? APP_PORT);
  expect(startRes.status).toBe(201);
  const loginPath = new URL(start.loginUrl).pathname;
  const loginPage = await browser.get(loginPath);
  expect(loginPage.status).toBe(200);
  const loginHtml = await loginPage.text();
  const cont = await browser.post(loginPath);
  expect(cont.status).toBe(303);
  const callbackUrl = await browser.authorize(cont, o.fake);
  const callback = await browser.get(callbackUrl);
  expect(callback.status).toBe(303);
  const location = callback.headers.get("Location") ?? "";
  const loop = parseLoopback(location);
  const redeem = o.redeem !== false && loop !== null ? await app.redeem(loop.grant, loginSecret) : null;
  const redeemBody: any = redeem === null ? null : await redeem.clone().json();
  return { start, loginSecret, verifier, loginPage, loginHtml, cont, callbackUrl, callback, location, loop, redeem, redeemBody, browser, app };
}

/** 이 파일 공통 규약의 afterEach에서 쓴다 */
export const allowedChannel = (channelId: string, by: string) => store().allow(channelId, "", by, Date.now(), ADMINS);

/** 페이지의 첫 h1 글자(안의 태그는 걷어 낸다). 상태 아이콘이 h1 안에 있어 마크업 그대로 비교하지 않는다 */
export const h1Of = (t: string): string | null => {
  const m = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(t);
  return m === null ? null : (m[1] ?? "").replace(/<[^>]*>/g, "");
};

/** application/x-www-form-urlencoded 본문 */
export const formBody = (f: Record<string, string>): string => new URLSearchParams(f).toString();

/** 페이지의 첫 csrf 숨은 입력 값 */
export const csrfIn = (t: string): string | null => /name="csrf" value="([A-Za-z0-9_-]{43})"/.exec(t)?.[1] ?? null;

/** 웹 로그인 전 과정(승인): start → 가짜 치지직 → 콜백. 허용되지 않은 계정이면 세션 쿠키가 없다 */
export async function webLoginHttp(fake: FakeChzzk, account: FakeAccountKey, browser = new Browser()): Promise<{ browser: Browser; callback: Response }> {
  fake.state.account = account;
  fake.state.authorize = "approve";
  const start = await browser.post("/auth/web/start");
  const callbackUrl = await browser.authorize(start, fake);
  const callback = await browser.get(callbackUrl);
  return { browser, callback };
}
