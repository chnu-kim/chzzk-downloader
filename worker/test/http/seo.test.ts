// 검색 엔진과 캐시(사이트 개편): canonical·sitemap.xml·robots.txt(ADR-0042 갱신), 읽기 페이지 캐시(worker.md 구현 중 변경), 색인 페이지끼리 요지가 겹치지 않는다.
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { type AssetName, assetPath } from "../../src/http/assets";
import { ASSETS } from "../../src/http/assets.generated";
import { STATIC_PAGE_CACHE } from "../../src/http/reading";
import { DOCS } from "../../src/http/docs.generated";
import { LEGAL } from "../../src/http/legal.generated";
import { LEGAL_PRIOR_PATHS } from "../../src/http/docs-view";
import { ROBOTS_DISALLOW, indexedPaths, lastModOf, llmsSections } from "../../src/http/sitemap";
import { COPY } from "../../src/http/copy";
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

  it("문서·정책 주소에는 원천 수정일의 lastmod(YYYY-MM-DD, 정책도 시행일이 아니라 수정일)가 있고, 날짜 원천이 없는 페이지에는 없다", async () => {
    const xml = await (await get("/sitemap.xml")).text();
    const urls = [...xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?<\/url>/g)].map((m) => [m[1]!.slice(ORIGIN.length), m[2] ?? null] as const);
    expect(urls.map(([p]) => p)).toEqual(indexedPaths());
    for (const [path, mod] of urls) {
      expect([path, mod]).toEqual([path, lastModOf(path)]);
      if (mod !== null) expect(mod).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    for (const p of ["/", "/download", "/help", "/licenses", "/docs"]) expect(lastModOf(p)).toBeNull();
    const docs = DOCS.filter((d) => d.updated !== null);
    expect(docs.length).toBeGreaterThan(0);
    for (const d of docs) expect(lastModOf(`/docs/${d.slug}`)).toBe(d.updated);
    // 정책은 시행일(미래일 수 있다)이 아니라 수정일이다: lastmod가 게시일보다 늦지 않다
    for (const l of LEGAL) {
      expect(lastModOf(`/${l.slug}`)).toBe(l.updated);
      if (l.updated !== null && l.effective !== null && l.effective > l.updated) expect(lastModOf(`/${l.slug}`)).not.toBe(l.effective);
    }
  });

  it("robots.txt는 설치 파일·로그인 흐름·API 경로만 막고 지도 주소 한 줄을 둔다. noindex 페이지(내 기기·관리·초대)는 막지 않는다(막으면 noindex를 읽지 못한다, 사이트 개편 5회차)", async () => {
    const t = await (await get("/robots.txt")).text();
    const dis = ROBOTS_DISALLOW.map((p) => `Disallow: ${p}\n`).join("");
    expect(t).toBe(`User-agent: *\n${dis}Allow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
    expect([...ROBOTS_DISALLOW]).toEqual(["/releases/", "/releases-mac/", "/auth/", "/api/", "/update/"]);
    // 색인 페이지는 막는 경로 아래에 없다
    for (const p of indexedPaths()) expect([p, ROBOTS_DISALLOW.some((d) => p.startsWith(d))]).toEqual([p, false]);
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

describe("정책 이전 판(이슈 #338)은 색인하지 않는다", () => {
  it("이전 판 주소는 sitemap·llms.txt에 없고 noindex지만 robots.txt로 막지 않는다(noindex를 읽게 둔다)", async () => {
    expect(LEGAL_PRIOR_PATHS.length).toBeGreaterThan(0);
    const xml = await (await get("/sitemap.xml")).text();
    const llms = await (await get("/llms.txt")).text();
    for (const p of LEGAL_PRIOR_PATHS) {
      expect(indexedPaths()).not.toContain(p);
      expect([p, xml.includes(ORIGIN + p), llms.includes(ORIGIN + p)]).toEqual([p, false, false]);
      expect([p, ROBOTS_DISALLOW.some((d) => p.startsWith(d))]).toEqual([p, false]);
      const res = await get(p);
      expect([p, res.status, res.headers.get("X-Robots-Tag")]).toEqual([p, 200, "noindex"]);
    }
  });
});

describe("llms.txt(ADR-0803)", () => {
  it("색인 페이지를 빠짐없이 한 번씩, 절대 주소로 싣는다(sitemap과 같은 집합)", async () => {
    const res = await get("/llms.txt");
    expect([res.status, res.headers.get("Content-Type"), res.headers.get("X-Robots-Tag")]).toEqual([200, "text/plain; charset=utf-8", null]);
    const text = await res.text();
    const links = [...text.matchAll(/^- \[[^\]]+\]\(([^)]+)\): .+$/gm)].map((m) => m[1] ?? "");
    expect(links.length).toBe(new Set(links).size);
    expect([...links].sort()).toEqual(indexedPaths().map((p) => ORIGIN + p).sort());
  });

  it("형식(llmstxt.org v2.1): H1 하나로 시작하고 인용 요지 한 줄, 절은 H2, 목록 줄 말고는 빈 줄·제목뿐이다", async () => {
    const lines = (await (await get("/llms.txt")).text()).split("\n");
    expect(lines[0]).toBe(`# ${COPY.siteTitle}`);
    expect(lines[2]).toBe(`> ${COPY.ogDescription}`);
    expect(lines.filter((l) => l.startsWith("# "))).toHaveLength(1);
    for (const l of lines.slice(3)) expect([l, l === "" || l.startsWith("## ") || /^- \[[^\]]+\]\(https?:\/\/[^)\s]+\): \S/.test(l)]).toEqual([l, true]);
  });

  it("이름·설명에 마크다운 링크를 깨는 글자와 줄바꿈이 없다", () => {
    for (const s of llmsSections()) {
      for (const l of s.links) expect([l.path, /[\[\]\n]/.test(l.title), /\n/.test(l.summary)]).toEqual([l.path, false, false]);
    }
  });
});

describe("읽기 페이지 캐시(쿠키·R2·DO를 읽지 않는 상수 본문)", () => {
  it.each([["/docs"], ["/docs/start"], ["/help"], ["/privacy"], ["/terms"], ["/licenses"]])("%s: 저장 허용·매번 재확인(public, no-cache) + ETag, 같은 ETag면 304", async (path) => {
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
    // 목록·약한 비교·* (RFC 9110 13.1.2)
    for (const v of ['"0000", ' + (etag ?? ''), 'W/' + (etag ?? ''), '*']) {
      const r = await get(path, { headers: { "If-None-Match": v } });
      expect([v, r.status]).toEqual([v, 304]);
      await r.arrayBuffer();
    }
  });

  it("읽기 페이지는 매번 다시 확인한다(no-cache): 배포 뒤 옛 HTML이 사라진 옛 해시 에셋을 가리키지 않는다(worker.md 117)", async () => {
    expect(STATIC_PAGE_CACHE).toBe("public, no-cache");
    const t = await (await get("/docs")).text();
    // 지금 HTML이 가리키는 에셋은 모두 지금 표의 주소다. 그 파일이 있는지는 worker-gen --check, 실제로 200인지는 worker-e2e가 본다
    // (이 시험의 요청은 정적 자산을 거치지 않고 Worker로 바로 간다)
    const known = new Set((["site.css", ...Object.keys(ASSETS)] as AssetName[]).map(assetPath));
    const assets = [...new Set([...t.matchAll(/\/assets\/[a-z0-9.-]+\.[a-z]+/g)].map((m) => m[0]))];
    expect(assets.length).toBeGreaterThan(0);
    for (const a of assets) expect([a, known.has(a)]).toEqual([a, true]);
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
