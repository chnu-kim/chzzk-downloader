// 검색 엔진과 캐시(사이트 개편): canonical·sitemap.xml·robots.txt(ADR-0042 갱신), 읽기 페이지 캐시(worker.md 구현 중 변경), 색인 페이지끼리 요지가 겹치지 않는다.
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { STATIC_PAGE_CACHE } from "../../src/http/reading";
import { indexedPaths } from "../../src/http/sitemap";
import { ORIGIN } from "./harness";

const get = (path: string, init: RequestInit = {}) => exports.default.fetch(ORIGIN + path, { redirect: "manual", ...init });

describe("sitemap.xml·robots.txt", () => {
  it("지도는 색인 페이지의 정규 주소를 모두 담고, 각 주소는 200·색인 허용·같은 canonical이다", async () => {
    const res = await get("/sitemap.xml");
    expect(res.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
    const xml = await res.text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");
    expect(locs).toEqual(indexedPaths().map((p) => ORIGIN + p));
    expect(new Set(locs).size).toBe(locs.length);
    for (const loc of locs) {
      const page = await get(loc.slice(ORIGIN.length));
      const t = await page.text();
      expect([loc, page.status, page.headers.get("X-Robots-Tag")]).toEqual([loc, 200, null]);
      expect([loc, t.includes(`<link rel="canonical" href="${loc}">`)]).toEqual([loc, true]);
    }
  });

  it("robots.txt는 막는 규칙 없이 지도 주소 한 줄이다", async () => {
    const t = await (await get("/robots.txt")).text();
    expect(t).toBe(`User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  });

  it("색인 페이지끼리 meta description이 겹치지 않는다", async () => {
    const seen = new Map<string, string>();
    for (const p of indexedPaths()) {
      const t = await (await get(p)).text();
      const d = /<meta name="description" content="([^"]*)">/.exec(t)?.[1];
      expect([p, d === undefined]).toEqual([p, false]);
      expect([p, seen.get(d ?? "")]).toEqual([p, undefined]);
      seen.set(d ?? "", p);
    }
  });

  it("쿼리 변형도 canonical은 쿼리 없는 주소다", async () => {
    const t = await (await get("/?openExternalBrowser=1")).text();
    expect(t).toContain(`<link rel="canonical" href="${ORIGIN}/">`);
  });
});

describe("읽기 페이지 캐시(쿠키·R2·DO를 읽지 않는 상수 본문)", () => {
  it.each([["/docs"], ["/docs/faq"], ["/help"], ["/privacy"], ["/terms"], ["/licenses"]])("%s: 짧은 공개 캐시 + ETag, 같은 ETag면 304", async (path) => {
    const res = await get(path);
    expect(res.headers.get("Cache-Control")).toBe(STATIC_PAGE_CACHE);
    const etag = res.headers.get("ETag");
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    await res.arrayBuffer();
    const again = await get(path, { headers: { "If-None-Match": etag ?? "" } });
    expect(again.status).toBe(304);
    expect((await again.arrayBuffer()).byteLength).toBe(0);
    expect(again.headers.get("ETag")).toBe(etag);
    const other = await get(path, { headers: { "If-None-Match": '"0000"' } });
    expect(other.status).toBe(200);
    await other.arrayBuffer();
  });

  it("쿠키·R2를 읽는 화면과 404는 no-store 그대로다", async () => {
    for (const path of ["/", "/download", "/me", "/docs/nope", "/nope"]) {
      const res = await get(path);
      await res.arrayBuffer();
      expect([path, res.headers.get("Cache-Control")]).toEqual([path, "no-store"]);
      expect([path, res.headers.get("ETag")]).toEqual([path, null]);
    }
  });
});
