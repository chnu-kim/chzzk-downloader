// 랜딩 `/`·설치 파일 `/download`·내 기기 `/me`·웹 로그아웃·스타일시트(docs/design/worker.md §8.2·§9.5, 구현 중 변경 38, W6 수락 기준, ADR-0041·0043·0045).
import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHtml } from "../../src/core/html";
import { sha256Hex } from "../../src/core/token";
import { COPY } from "../../src/http/copy";
import { LATEST_VIEW_CACHE } from "../../src/http/landing";
import { helpInstallBlocks } from "../../src/http/landing-view";
import { renderBlocks } from "../../src/http/markup";
import { NOTICE_CACHE } from "../../src/http/notice";
import { SUMS_CACHE } from "../../src/http/releases";
import { assetPath } from "../../src/http/assets";
import { SITE_CSS } from "../../src/http/site-css.generated";
import { createFakeChzzk, FAKE_ACCOUNTS, type FakeChzzk } from "../fake-chzzk.mjs";
import { installFakeChzzk, type FakeNet } from "../network";
import { A1, ADMINS, B2, D4 } from "../store/helpers";
import { allowedChannel, appFlow, Browser, csrfIn, formBody, ORIGIN, resetStore, store, useClock, viaEnv, viaExports } from "./harness";

/** 줄바꿈 묶음(span.tok: 코드 블록의 짧은 낱말·목차 항목의 끝 두 낱말, 4회차)을 벗긴 글자 */
const untok = (s: string): string => s.replace(/<span class="tok">([^<]*)<\/span>/g, "$1");
import { countingDist, DMG, seedDist, V2 } from "./release-fixture";

let fake: FakeChzzk;
let net: FakeNet;
let seed: Map<string, Uint8Array>;
const enc = (s: string) => new TextEncoder().encode(s);
const COOKIE_CLEAR = "cdl_s=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax";
const UA_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
const UA_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";
const UA_PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const UA_BOT = "kakaotalk-scrap/1.0";
const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self' http://127.0.0.1:8788; frame-ancestors 'none'; base-uri 'none'";

beforeAll(async () => {
  seed = await seedDist();
});

beforeEach(async () => {
  useClock();
  fake = createFakeChzzk();
  net = installFakeChzzk(fake);
  SUMS_CACHE.clear();
  LATEST_VIEW_CACHE.clear();
  NOTICE_CACHE.clear();
  await resetStore();
  await allowedChannel(B2, A1);
});

afterEach(() => {
  expect(net.unhandled).toEqual([]);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** 웹 로그인(승인)해서 콜백이 세션 쿠키를 심었음을 단언한다 */
async function webLogin(account: "a1" | "b2" | "c3" | "d4", browser = new Browser()): Promise<Browser> {
  fake.state.account = account;
  fake.state.authorize = "approve";
  const start = await browser.post("/auth/web/start");
  expect(start.status).toBe(303);
  const cb = await browser.get(await browser.authorize(start, fake));
  expect(cb.status).toBe(303);
  return browser;
}

const sessionIdOf = async (cookie: string) => {
  const c = await store().webCheck(await sha256Hex(cookie), ADMINS, Date.now());
  if (!c.ok) throw new Error(`webCheck ${c.code}`);
  return c.sessionId;
};


/** 한 페이지 안에서 접근 가능한 이름(aria-label 또는 글자)이 같은데 가는 곳이 다른 링크 쌍(WCAG 2.4.4·3.2.4, docs-same-name-links) */
function sameNameLinks(t: string): string[] {
  const m = new Map<string, Set<string>>();
  for (const x of t.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
    // 넓은 판 링크의 다크 판은 라이트 판과 같은 그림이고 CSS가 한쪽만 보인다(5회차)
    if ((x[1] ?? "").includes("shot-full-dark")) continue;
    const href = /href="([^"]*)"/.exec(x[1] ?? "")?.[1] ?? "";
    const name = (/aria-label="([^"]*)"/.exec(x[1] ?? "")?.[1] ?? (x[2] ?? "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    m.set(name, (m.get(name) ?? new Set()).add(href));
  }
  return [...m].filter(([, hs]) => hs.size > 1).map(([n, hs]) => `${n}: ${[...hs].join(" | ")}`);
}

describe("랜딩(공개, 쿠키를 읽지 않는다)", () => {
  it("GET /: 200, 스타일시트 링크, 설치 파일 링크, 내 기기 입구(#start), 웹 로그인 폼은 없다", async () => {
    const res = await new Browser().get("/", { "User-Agent": UA_MAC });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("Content-Security-Policy")).toBe(CSP);
    expect(res.headers.get("Referrer-Policy")).toBe("same-origin");
    // 쓰지 않는 기능 선언(모든 HTML 응답), HSTS는 https 출처에서만(이 dev 출처는 루프백 http, 사이트 개편 3회차)
    expect(res.headers.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()");
    expect(res.headers.get("Strict-Transport-Security")).toBeNull();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.getSetCookie()).toEqual([]);
    const t = await res.text();
    expect(t).not.toContain('action="/auth/web/start"');
    expect(t).toContain(`<h3 id="start">${COPY.landing.devicesTitle}</h3>`);
    expect(t).toContain('href="/me"');
    expect(t).toContain('href="/download"');
    expect(t).toContain(`href="${assetPath("site.css")}"`);
    for (const bad of ["<script", "style="]) expect(t).not.toContain(bad);
    expect(t).toContain(`href="/releases/${V2}/${DMG}"`);
    // SHA-256 표는 /download의 파일 확인 절이 맡는다(ADR-0045)
    expect(t).not.toMatch(/[0-9a-f]{64}/);
    expect(t).not.toContain('id="devices"');
    const dl = await new Browser().get(`/releases/${V2}/${DMG}`);
    expect(dl.status).toBe(200);
    await dl.arrayBuffer();
  });

  it("색인, 띠 셸(읽기 척도), OG 태그 전부. og:image가 실제로 열린다", async () => {
    const res = await new Browser().get("/");
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
    const t = await res.text();
    expect(t).toMatch(/<main [^>]*data-scale="reading"/);
    expect(t).toContain(`<meta property="og:image" content="${ORIGIN}${assetPath("og.png")}">`);
    for (const p of ["og:title", "og:type", "og:url", "og:description", "og:image:width", "og:image:height", "og:image:alt"]) expect(t).toContain(`<meta property="${p}"`);
    expect(t).toContain('<meta name="description"');
    const img = await new Browser().get(assetPath("og.png"));
    expect([img.status, img.headers.get("Content-Type")]).toEqual([200, "image/png"]);
    await img.arrayBuffer();
  });

  it("(g) Accept-CH(와 Critical-CH)는 어떤 랜딩·설치 파일·내 기기 응답에도 없다", async () => {
    const b = await webLogin("b2");
    for (const res of [await new Browser().get("/"), await new Browser().get("/", { "User-Agent": UA_PHONE }), await new Browser().get("/download", { "User-Agent": UA_MAC }), await b.get("/me", { "User-Agent": UA_MAC })]) {
      expect(res.headers.get("Accept-CH")).toBeNull();
      expect(res.headers.get("Critical-CH")).toBeNull();
      await res.arrayBuffer();
    }
  });

  it("(f) /?openExternalBrowser=1과 /의 본문이 같고, 세션 쿠키가 있어도 같다(DO를 부르지 않는다)", async () => {
    const plain = await (await new Browser().get("/", { "User-Agent": UA_MAC })).text();
    const kakao = await (await new Browser().get("/?openExternalBrowser=1", { "User-Agent": UA_MAC })).text();
    expect(kakao).toBe(plain);
    const b = await webLogin("b2");
    const withCookie = await b.get("/", { "User-Agent": UA_MAC });
    expect(await withCookie.text()).toBe(plain);
    // 쿠키를 읽지 않으니 지우지도 않는다(알림 쿠키도 그대로 남아 /me에서 한 번 보인다)
    expect(withCookie.headers.getSetCookie()).toEqual([]);
    expect(await (await b.get("/me")).text()).toContain("notice-banner");
  });

  it("(a) 휴대폰: 안내가 h1 뒤(흰 카드)이고 설치 절은 그대로 있다. 봇은 안내 없이 같은 본문", async () => {
    const phone = await (await new Browser().get("/", { "User-Agent": UA_PHONE })).text();
    expect(phone.indexOf(COPY.mobileBlock)).toBeGreaterThan(-1);
    expect(phone.indexOf(COPY.mobileBlock)).toBeGreaterThan(phone.indexOf("<h1"));
    expect(phone).toContain(`value="${ORIGIN}/"`);
    expect(phone).toContain('<h2 id="install">');
    const bot = await (await new Browser().get("/", { "User-Agent": UA_BOT })).text();
    expect(bot).not.toContain(COPY.mobileBlock);
    expect(bot).toContain('<h2 id="install">');
  });

  it("형식 밖 쿠키·끝난 세션 쿠키도 랜딩은 보지 않는다(같은 본문, 쿠키를 지우지 않는다)", async () => {
    const plain = await (await new Browser().get("/")).text();
    const res = await new Browser().get("/", { Cookie: "cdl_s=garbage" });
    expect([res.status, await res.text()]).toEqual([200, plain]);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("같은 이름 다른 목적지 링크가 없다(홈·설치 파일, 운영체제별, docs-same-name-links)", async () => {
    for (const ua of [UA_MAC, UA_WIN, UA_PHONE])
      for (const path of ["/", "/download"]) {
        const t = await (await new Browser().get(path, { "User-Agent": ua })).text();
        expect(sameNameLinks(t), `${path} ${ua}`).toEqual([]);
      }
  });

  it("OS별 큰 버튼: mac은 dmg · Windows는 setup.exe, meta 줄은 D49 날짜와 최소 OS, 채움 버튼은 하나", async () => {
    const mac = await (await new Browser().get("/", { "User-Agent": UA_MAC })).text();
    expect(mac).toContain(`<a class="btn btn-primary btn-xl" href="/releases/${V2}/${DMG}" rel="nofollow">${COPY.getFor("macOS")}</a>`);
    expect(mac).toContain(`<p class="meta num">버전 ${V2} · 2030. 1. 1. · macOS 13.3 이상</p>`);
    expect(mac).toContain(COPY.appleSiliconOnly);
    expect(mac.match(/btn-primary/g)).toHaveLength(1);
    // 설치 단계는 도움말 원천(help/install-mac.md)을 그대로 그린다: 홈·도움말 문구가 글자까지 같다(install-procedure-wording-drift).
    // 명령은 터미널 단계 항목 안에 있고, 큰따옴표는 이스케이프돼 나간다(core/html.ts escapeHtml)
    expect(mac).toContain(renderHtml(renderBlocks(helpInstallBlocks("install-mac"), "mac-steps")));
    expect(untok(mac)).toContain(`<pre><code class="selectable">xattr -dr com.apple.quarantine &quot;/Applications/VOD 클립 다운로더.app&quot;</code></pre></li>`);
    expect(mac).not.toMatch(/\bv\d+\.\d+/);
    const win = await (await new Browser().get("/", { "User-Agent": UA_WIN })).text();
    expect(win).toContain(`<a class="btn btn-primary btn-xl" href="/releases/${V2}/chzzk-downloader_${V2}_windows-x86_64-setup.exe" rel="nofollow">${COPY.getFor("Windows")}</a>`);
    expect(win).toContain("Windows 10 이상");
    expect(win).not.toContain(COPY.appleSiliconOnly);
    const phone = await (await new Browser().get("/", { "User-Agent": UA_PHONE })).text();
    // 휴대폰은 채움 버튼 없이 [설치 파일 보기]만(파일 행은 /download에 있다)
    expect(phone).not.toContain("btn-primary");
    expect(phone).toContain(`<a class="btn btn-lg" href="/download">${COPY.seeFiles}</a>`);
    const phoneDl = await (await new Browser().get("/download", { "User-Agent": UA_PHONE })).text();
    expect(phoneDl.match(/<a [^>]*href="\/releases\/[^"]+"[^>]*>/g)?.length).toBeGreaterThanOrEqual(5);
  });
});

describe("설치 파일(/download, ADR-0045)", () => {
  it("200, 색인, h1 설치 파일, 다섯 행·SHA-256(파일 확인), 내 기기·로그인 폼 없음", async () => {
    const res = await new Browser().get("/download");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
    expect(res.headers.getSetCookie()).toEqual([]);
    const t = await res.text();
    expect(t).toContain(`<h1>${COPY.downloadsTitle}</h1>`);
    expect(t).toContain(`<title>${COPY.downloadsTitle} · ${COPY.siteName}</title>`);
    expect(t).toContain(`<meta property="og:url" content="${ORIGIN}/download">`);
    const sums = new TextDecoder().decode(seed.get(`releases/${V2}/SHA256SUMS`));
    const hexOf = (name: string) => new RegExp(`^([0-9a-f]{64})  ${name}$`, "m").exec(sums)?.[1] ?? "";
    for (const name of ["darwin-aarch64.dmg", "windows-x86_64-setup.exe", "windows-x86_64.msi", "linux-x86_64.AppImage", "linux-x86_64.deb"]) {
      const file = `chzzk-downloader_${V2}_${name}`;
      expect(t).toContain(`href="/releases/${V2}/${file}"`);
      expect(t).toContain(`<code class="selectable sha">${hexOf(file)}</code>`);
    }
    expect(t).not.toContain(".app.tar.gz");
    expect(t).not.toContain(".sig");
    expect(t).not.toContain('action="/auth/web/start"');
    expect(t).not.toContain('id="devices"');
    // 머리글 [설치]가 이 페이지다
    expect(t).toContain(`<a href="/download" aria-current="page">${COPY.downloadsTitle}</a>`);
  });
});

describe("내 기기(/me, ADR-0043)", () => {
  it("비로그인: 200, noindex, 로그인 이유 → 고지 다섯 줄·약관 문장 → [치지직으로 로그인](채움) → 처리방침 링크(app-login-primary-buried)", async () => {
    const res = await new Browser().get("/me");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const t = await res.text();
    expect(t).not.toContain("og:");
    const at = (s: string) => t.indexOf(s);
    const c = COPY.landing.consent;
    expect(at(COPY.meLead)).toBeGreaterThan(-1);
    expect(at(COPY.meLead)).toBeLessThan(at(c.collect));
    expect(at(c.revoke)).toBeLessThan(at('action="/auth/web/start"'));
    expect(at('action="/auth/web/start"')).toBeLessThan(at('<p class="meta"><a href="/privacy">'));
    expect(t).toContain(`<button type="submit" class="btn btn-primary btn-lg">${COPY.loginWithChzzk}</button>`);
    expect(t).not.toContain('name="csrf"');
  });

  it("형식 밖 쿠키·로그아웃된 세션 쿠키: 비로그인 화면 + 쿠키 지우기", async () => {
    const res = await new Browser().get("/me", { Cookie: "cdl_s=garbage" });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('action="/auth/web/start"');
    expect(res.headers.getSetCookie()).toEqual([COOKIE_CLEAR]);
    const b = await webLogin("b2");
    const cookie = b.jar.get("cdl_s") ?? "";
    const out = await b.post("/auth/web/logout", undefined, formBody({ csrf: csrfIn(await (await b.get("/me")).text()) ?? "" }));
    expect(out.status).toBe(303);
    // 로그아웃 결과를 한 번 알린다(4회차 action-feedback-missing)
    expect(out.headers.getSetCookie()).toEqual([COOKIE_CLEAR, "cdl_flash=loggedOut; Max-Age=60; Path=/; HttpOnly; SameSite=Lax"]);
    const after = await (await b.get("/me")).text();
    expect(after).toContain(COPY.loggedOut);
    expect(after).toContain('role="status"');
    const old = await new Browser().get("/me", { Cookie: `cdl_s=${cookie}` });
    expect(await old.text()).toContain('action="/auth/web/start"');
    expect(old.headers.getSetCookie()).toEqual([COOKIE_CLEAR]);
  });

  it("b2: 로그인 요약 줄·기기 표(caption)·로그아웃, 관리 링크·설치 파일 표는 없다", async () => {
    const b = await webLogin("b2");
    const res = await b.get("/me");
    expect(res.status).toBe(200);
    const t = await res.text();
    expect(t).toContain(`‘${FAKE_ACCOUNTS.b2.channelName}’ 채널로 로그인했습니다.`);
    expect(t).toContain(`<h1>${COPY.devicesTitle}</h1>`);
    expect(t).toContain(`<caption id="devices-caption"><span class="sr-only">${COPY.devicesListTitle}. </span><span class="caption-note">${COPY.tableTimeNote}</span></caption>`);
    expect(t).not.toContain("KST");
    expect(t).toContain('action="/auth/web/logout"');
    expect(t).not.toContain('href="/admin"');
    expect(t).not.toContain("/releases/");
    // 로그인 상태의 채움 버튼은 0개
    expect(t).not.toContain("btn-primary");
    expect(t).toContain(`<p class="site-user" title="${FAKE_ACCOUNTS.b2.channelName}"><span class="sr-only">${COPY.signedInLabel}</span>${FAKE_ACCOUNTS.b2.channelName}</p>`);
    for (const bad of ["<script", "style="]) expect(t).not.toContain(bad);
  });

  it("b2: 허가 상태 줄(쓸 수 있음)과 도움말 링크, 삭제 요청 확인 값은 채널에 묶인 8자이고 로그인(세션)과 무관하다", async () => {
    const b = await webLogin("b2");
    const t = await (await b.get("/me")).text();
    expect(t).toContain(COPY.meAccess.allowed);
    expect(t).not.toContain(COPY.meAccess.notAllowed);
    const sid = await sessionIdOf(b.jar.get("cdl_s") ?? "");
    const code = /<code class="selectable">([0-9A-Z]{8})<\/code>/.exec(t)?.[1];
    expect(code).toBeDefined();
    expect(t).not.toContain(`<code class="selectable">${sid.slice(0, 6)}</code>`);
    expect(t).toContain(`<dt>${COPY.meDelete.validLabel}</dt>`);
    // 다른 브라우저로 다시 로그인해도 같은 값이다(세션이 바뀌어도 기한까지 쓸 수 있다)
    const other = await webLogin("b2");
    expect(await (await other.get("/me")).text()).toContain(`<code class="selectable">${code ?? ""}</code>`);
  });

  // 배포 창에서 새 Worker가 meView 없는 옛 DO를 만나면: 기기 표만(편집자 절·허가 줄 없음). 그 밖의 DO 예외는 500 오류 페이지
  const wrapAuth = (meView: () => Promise<never>) => ({
    idFromName: (n: string) => env.AUTH.idFromName(n),
    get: (id: DurableObjectId) => {
      const real = env.AUTH.get(id) as unknown as Record<string | symbol, unknown>;
      return new Proxy(real, {
        get: (t, k) => {
          if (k === "meView") return meView;
          // RPC 스텁의 메서드는 bind도 원격 호출이 되므로 스텁에서 바로 부른다
          return (...a: unknown[]) => (t[k] as (...x: unknown[]) => unknown)(...a);
        },
      });
    },
  });

  it("/me가 meView RPC 없는 옛 DO를 만나면 200 기기 표만 그린다(편집자 절·허가 상태 줄 없음)", async () => {
    const b = await webLogin("b2");
    const cookie = b.jar.get("cdl_s") ?? "";
    const old = wrapAuth(() => Promise.reject(new TypeError('The RPC receiver does not implement the method "meView".')));
    const res = await new Browser(viaEnv({ AUTH: old })).get("/me", { Cookie: `cdl_s=${cookie}` });
    expect(res.status).toBe(200);
    const t = await res.text();
    expect(t).toContain('<caption id="devices-caption">');
    expect(t).not.toContain(COPY.meAccess.allowed);
    expect(t).not.toContain(`<h2 id="editors">`);
  });

  it("/me: 옛 DO가 아닌 다른 DO 예외는 덮지 않는다(500 서버 오류 페이지)", async () => {
    const b = await webLogin("b2");
    const cookie = b.jar.get("cdl_s") ?? "";
    for (const err of [new Error("SQLITE_ERROR: boom"), new TypeError('The RPC receiver does not implement the method "other".')]) {
      const res = await new Browser(viaEnv({ AUTH: wrapAuth(() => Promise.reject(err)) })).get("/me", { Cookie: `cdl_s=${cookie}` });
      expect([err.message, res.status]).toEqual([err.message, 500]);
      const t = await res.text();
      expect(t).not.toContain(err.message);
    }
  });

  it("a1(관리자): 본문의 관리자 줄에 관리 화면 링크 하나", async () => {
    const b = await webLogin("a1");
    const t = await (await b.get("/me")).text();
    expect(t.match(/href="\/admin"/g)).toHaveLength(1);
    expect(t).toContain(`<h2 id="admin">${COPY.adminLink}</h2>`);
  });

  it("허용되지 않은 계정(d4)은 세션이 없어 비로그인 화면", async () => {
    const b = await webLogin("d4");
    expect(b.jar.has("cdl_s")).toBe(false);
    expect(await (await b.get("/me")).text()).toContain('action="/auth/web/start"');
  });

  it("R2를 부르지 않는다(설치 파일 표가 없다)", async () => {
    const c = countingDist({});
    const b = await webLogin("b2", new Browser(viaEnv({ DIST: c.dist })));
    const before = { ...c.calls };
    await (await b.get("/me")).arrayBuffer();
    expect({ ...c.calls }).toEqual(before);
  });
});

describe("릴리스 상태", () => {
  const viaDist = (opts: Parameters<typeof countingDist>[0]) => new Browser(viaEnv({ DIST: countingDist(opts).dist }));

  it("latest.json 없음: 아직 올라온 버전이 없습니다(랜딩·설치 파일 모두 200)", async () => {
    for (const path of ["/", "/download"]) {
      LATEST_VIEW_CACHE.clear();
      const res = await viaDist({ hide: ["releases/latest.json"] }).get(path);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain(COPY.noRelease);
    }
  });

  it("latest.json 해석 실패: 불러오지 못함, 그래도 200", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await viaDist({ override: { "releases/latest.json": enc("{") } }).get("/");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(COPY.releaseUnavailable);
    const events = spy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
    expect(events).toContainEqual({ event: "landing.release_unavailable", level: "warn", reason: "latest_invalid" });
  });

  it("SHA256SUMS 없음: 파일 확인 절만 경고, 받기 버튼·파일 행은 그대로(ADR-0045)", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const t = await (await viaDist({ hide: [`releases/${V2}/SHA256SUMS`] }).get("/download", { "User-Agent": UA_MAC })).text();
    expect(t).not.toContain(COPY.releaseUnavailable);
    expect(t).toContain(COPY.sumsUnavailable);
    expect(t).toContain(`href="/releases/${V2}/${DMG}"`);
    expect(t.match(/btn-primary/g)).toHaveLength(1);
    // 랜딩은 SHA256SUMS를 읽지 않으니 영향이 없다
    expect(await (await viaDist({ hide: [`releases/${V2}/SHA256SUMS`] }).get("/", { "User-Agent": UA_MAC })).text()).toContain(`href="/releases/${V2}/${DMG}"`);
    const events = spy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
    expect(events).toContainEqual(expect.objectContaining({ event: "landing.release_unavailable", reason: "sums" }));
  });
});

describe("R2가 던진다(구현 중 변경 38 (가))", () => {
  // 랜딩은 latest.json만, /download는 latest.json + SHA256SUMS를 읽는다
  const cases = [
    ["latest.json(랜딩)", "releases/latest.json", "/"],
    ["latest.json(설치 파일)", "releases/latest.json", "/download"],
    ["SHA256SUMS(설치 파일)", `releases/${V2}/SHA256SUMS`, "/download"],
  ] as const;
  for (const [name, key, path] of cases) {
    it(`${name} get이 던져도 200: 불러오지 못함이고 다음 요청은 표를 보인다`, async () => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      const c = countingDist({ throwOnGet: [key] });
      const res = await new Browser(viaEnv({ DIST: c.dist })).get(path, { "User-Agent": UA_MAC });
      expect(res.status).toBe(200);
      expect(await res.text()).toContain(COPY.releaseUnavailable);
      const events = spy.mock.calls.map((x) => JSON.parse(String(x[0])) as Record<string, unknown>);
      expect(events).toContainEqual({ event: "landing.release_unavailable", level: "warn", reason: "r2", errorName: "Error" });
      expect(events.some((e) => e.event === "http.internal")).toBe(false);
      // 던진 결과는 캐시하지 않는다: 같은 isolate의 다음 요청(정상 R2)은 표를 보인다
      expect(await (await new Browser().get(path, { "User-Agent": UA_MAC })).text()).toContain(DMG);
    });
  }
});

describe("내 기기", () => {
  it("내 정보 지우기(사이트 개편 4회차): 확인 판 → 틀린·지난 확인 값은 지우지 않고 확인 판으로, 맞으면 로그인이 모두 끊기고 다시 허가되지 않는다", async () => {
    const web = await webLogin("b2");
    const b2App = await appFlow({ fake });
    const b2Access = b2App.redeemBody.accessToken as string;
    // 내 기기 절의 주 동작은 확인 판으로 가는 버튼이다
    const me = await (await web.get("/me")).text();
    expect(me).toContain(`<a class="btn btn-lg" href="/me/erase">${COPY.meDelete.title}</a>`);
    // 확인 판: 지우면 생기는 일 + 위험 버튼(확인 값을 숨은 칸으로) + 취소
    const page = await (await web.get("/me/erase")).text();
    expect(page).toContain(`<h1>${COPY.meErase.title}</h1>`);
    expect(page).toContain(COPY.meErase.sessions(2));
    const code = /name="code" value="([A-Z0-9]{8})"/.exec(page)?.[1] ?? "";
    expect(code).toHaveLength(8);
    expect(page).toContain('class="btn btn-lg tone-danger"');
    const csrf = csrfIn(page) ?? "";
    // 틀린 확인 값: 아무것도 쓰지 않고 확인 판으로 + 다시 누르라는 알림. 앱 세션은 그대로 산다
    const bad = await web.post("/me/erase", undefined, formBody({ csrf, code: "AAAAAAAA" }));
    expect([bad.status, bad.headers.get("Location")]).toEqual([303, "/me/erase"]);
    expect(bad.headers.getSetCookie()).toEqual(["cdl_flash=eraseRetry; Max-Age=60; Path=/; HttpOnly; SameSite=Lax"]);
    expect((await viaExports(`${ORIGIN}/api/me`, { method: "GET", headers: { Authorization: `Bearer ${b2Access}` } })).status).toBe(200);
    const retry = await (await web.get("/me/erase")).text();
    expect(retry).toContain(COPY.eraseRetry);
    // 다시 온 판은 실패한 요청의 판이다: <title>에 오류 접두(error-title-missing-on-erase-retry)
    expect(retry).toContain(`<title>${COPY.errorTitlePrefix}${COPY.meErase.title} · `);
    expect(page).not.toContain(COPY.errorTitlePrefix);
    // 맞는 확인 값: 이 브라우저의 쿠키를 지우고 알림, 앱은 바로 403(not_allowed), 다시 로그인해도 허가되지 않는다(차단 기록)
    const ok = await web.post("/me/erase", undefined, formBody({ csrf, code }));
    expect([ok.status, ok.headers.get("Location")]).toEqual([303, "/me"]);
    expect(ok.headers.getSetCookie()).toEqual([COOKIE_CLEAR, "cdl_flash=selfErased; Max-Age=60; Path=/; HttpOnly; SameSite=Lax"]);
    const after = await (await web.get("/me")).text();
    expect(after).toContain(COPY.selfErased);
    expect(after).toContain('action="/auth/web/start"');
    const app = await viaExports(`${ORIGIN}/api/me`, { method: "GET", headers: { Authorization: `Bearer ${b2Access}` } });
    expect([app.status, await app.json()]).toEqual([403, { code: "not_allowed" }]);
    const view = await store().adminView(Date.now(), ADMINS);
    // 차단 기록에는 채널 이름을 남기지 않는다
    expect(view.blocked.find((r) => r.channelId === B2)).toMatchObject({ channelName: null, blockedBy: B2 });
    // 처리한 쪽은 이용자 본인의 채널 ID이고 삭제 요청 처리로 표시된다(관리 기록, V5)
    expect(view.audit.some((a) => a.action === "disallow" && a.target === B2 && a.actor === B2 && a.erase === true)).toBe(true);
    expect(view.blocked.find((r) => r.channelId === B2)?.erased).toBe(true);
  });

  it("관리자 채널은 확인 판을 열 수 없고(내 기기로), 내 기기 절에 버튼 대신 안내가 있다", async () => {
    const web = await webLogin("a1");
    const res = await web.get("/me/erase");
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/me"]);
    const me = await (await web.get("/me")).text();
    expect(me).toContain(COPY.meDelete.adminNote);
    expect(me).not.toContain('href="/me/erase"');
    // 할 수 없는 동작의 결과 설명·확인 값·메일 요청을 보이지 않는다(me-admin-erase-mail-offered·me-admin-erase-section-contradiction)
    const section = /<section aria-labelledby="erase">[\s\S]*?<\/section>/.exec(me)?.[0] ?? "";
    expect(section).toBe(`<section aria-labelledby="erase"><h2 id="erase">${COPY.meDelete.title}</h2><p>${COPY.meDelete.adminNote}</p></section>`);
  });

  it("웹 세션 없이 확인 판을 열면 내 기기로 보낸다", async () => {
    const res = await new Browser().get("/me/erase");
    expect([res.status, res.headers.get("Location")]).toEqual([303, "/me"]);
  });

  it("자기(로그인 채널) 세션만 보이고 끊긴다", async () => {
    // B2 웹 + B2 앱, A1 앱
    const web = await webLogin("b2");
    const webCookie = web.jar.get("cdl_s") ?? "";
    const b2App = await appFlow({ fake });
    fake.state.account = "a1";
    const a1App = await appFlow({ fake });
    const b2Access = b2App.redeemBody.accessToken as string;
    const a1Access = a1App.redeemBody.accessToken as string;
    const checkId = async (access: string) => {
      const c = await store().check(await sha256Hex(access), ADMINS, Date.now());
      if (!c.ok) throw new Error(`check ${c.code}`);
      return c.sessionId;
    };
    const b2Web = await sessionIdOf(webCookie);
    const b2AppId = await checkId(b2Access);
    const a1AppId = await checkId(a1Access);

    const page = await (await web.get("/me")).text();
    expect(page.match(/action="\/me\/sessions\//g)).toHaveLength(2);
    expect(page).toContain(`/me/sessions/${b2Web}/revoke`);
    expect(page).toContain(`/me/sessions/${b2AppId}/revoke`);
    expect(page).not.toContain(a1AppId);
    expect(page).toContain("이 브라우저");
    const csrf = csrfIn(page) ?? "";
    expect(csrf).toHaveLength(43);

    // 남의 세션 id: 대상이 없는 것과 같다(멱등): 303 / + 이미 처리됐어요 알림이고, 그 세션은 그대로 산다
    const other = await web.post(`/me/sessions/${a1AppId}/revoke`, undefined, formBody({ csrf }));
    expect(other.status).toBe(303);
    expect(other.headers.get("Location")).toBe("/me");
    expect(other.headers.getSetCookie()).toEqual(["cdl_flash=alreadyDone; Max-Age=60; Path=/; HttpOnly; SameSite=Lax"]);
    expect((await viaExports(`${ORIGIN}/api/me`, { method: "GET", headers: { Authorization: `Bearer ${a1Access}` } })).status).toBe(200);

    // 내 앱 세션 끊기: 303 /, 쿠키는 그대로, 앱은 바로 401
    const mine = await web.post(`/me/sessions/${b2AppId}/revoke`, undefined, formBody({ csrf }));
    expect(mine.status).toBe(303);
    expect(mine.headers.get("Location")).toBe("/me");
    expect(mine.headers.getSetCookie()).toEqual(["cdl_flash=sessionRevoked; Max-Age=60; Path=/; HttpOnly; SameSite=Lax"]);
    expect(await (await web.get("/me")).text()).toContain(COPY.sessionRevoked);
    const me = await viaExports(`${ORIGIN}/api/me`, { method: "GET", headers: { Authorization: `Bearer ${b2Access}` } });
    expect([me.status, await me.json()]).toEqual([401, { code: "session_revoked" }]);

    // 이미 끊긴 세션도 오류가 아니다: 303 / + 이미 처리되었습니다. 알림은 다음 GET에 한 번만 나온다
    const again = await web.post(`/me/sessions/${b2AppId}/revoke`, undefined, formBody({ csrf }));
    expect([again.status, again.headers.get("Location")]).toEqual([303, "/me"]);
    expect(again.headers.getSetCookie()).toEqual(["cdl_flash=alreadyDone; Max-Age=60; Path=/; HttpOnly; SameSite=Lax"]);
    expect(await (await web.get("/me")).text()).toContain(COPY.alreadyDone);
    expect(await (await web.get("/me")).text()).not.toContain(COPY.alreadyDone);

    // 형식이 틀린 경로 값만 404다
    expect((await web.post("/me/sessions/x/revoke", undefined, formBody({ csrf }))).status).toBe(404);

    // 지금 브라우저의 세션 끊기: 쿠키도 지운다
    const self = await web.post(`/me/sessions/${b2Web}/revoke`, undefined, formBody({ csrf }));
    expect(self.status).toBe(303);
    expect(self.headers.getSetCookie()).toEqual([COOKIE_CLEAR, "cdl_flash=selfRevoked; Max-Age=60; Path=/; HttpOnly; SameSite=Lax"]);
    const selfPage = await (await web.get("/me")).text();
    expect(selfPage).toContain('action="/auth/web/start"');
    expect(selfPage).toContain(COPY.selfRevoked);
  });

  it("허용목록의 owner가 다른 채널이어도 로그인 채널의 세션을 본다", async () => {
    await runInDurableObject(store(), (i) => i.db.run("UPDATE allowlist SET owner_channel_id = ? WHERE channel_id = ?", D4, B2));
    const web = await webLogin("b2");
    const app = await appFlow({ fake });
    const page = await (await web.get("/me")).text();
    expect(page.match(/action="\/me\/sessions\//g)).toHaveLength(2);
    const c = await store().check(await sha256Hex(app.redeemBody.accessToken as string), ADMINS, Date.now());
    if (!c.ok) throw new Error("check");
    expect(c.ownerChannelId).toBe(D4);
    const res = await web.post(`/me/sessions/${c.sessionId}/revoke`, undefined, formBody({ csrf: csrfIn(page) ?? "" }));
    expect(res.status).toBe(303);
  });
});

describe("웹 로그아웃", () => {
  it("303 /me, 쿠키 지움, 옛 쿠키는 session_revoked", async () => {
    const b = await webLogin("b2");
    const cookie = b.jar.get("cdl_s") ?? "";
    const csrf = csrfIn(await (await b.get("/me")).text()) ?? "";
    const out = await b.post("/auth/web/logout", undefined, formBody({ csrf }));
    expect(out.status).toBe(303);
    expect(out.headers.get("Location")).toBe("/me");
    expect(out.headers.getSetCookie()).toEqual([COOKIE_CLEAR, "cdl_flash=loggedOut; Max-Age=60; Path=/; HttpOnly; SameSite=Lax"]);
    // 옛 쿠키로 내 기기에 오면 비로그인 화면이고 쿠키를 지운다
    const home = await viaExports(`${ORIGIN}/me`, { method: "GET", headers: { Cookie: `cdl_s=${cookie}` } });
    expect(await home.text()).toContain('action="/auth/web/start"');
    expect(home.headers.getSetCookie()).toEqual([COOKIE_CLEAR]);
  });
});

describe("스타일시트", () => {
  it("해시 이름: 200, text/css, 불변 캐시, 본문 = SITE_CSS", async () => {
    const res = await new Browser().get(assetPath("site.css"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/css; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await res.text()).toBe(SITE_CSS);
  });

  it.each(["/assets/site.css", "/assets/site.0000000000000000.css", "/assets/other.css"])("%s는 404 JSON", async (path) => {
    const res = await new Browser().get(path);
    expect([res.status, await res.json()]).toEqual([404, { code: "not_found" }]);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});
