// 사용자 문서 /docs·/docs/:slug와 HTML 404(ADR-0037·0039·0044, spec-ia S5·S12). 공개 페이지라 쿠키를 읽지 않고(DO 0회) R2도 부르지 않는다.
import { describe, expect, it } from "vitest";
import { COPY } from "../../src/http/copy";
import { DOC_SLUGS, TOC_MIN_H2 } from "../../src/http/docs-view";
import { DOCS, DOCS_NAV } from "../../src/http/docs.generated";
import { Browser, countingSend, h1Of, viaExports } from "./harness";

const count = (t: string, re: RegExp): number => (t.match(re) ?? []).length;
const mainOf = (t: string): string => /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";

describe("/docs", () => {
  it("200, 색인, 문서 셸(목록 없음), h1 문서, 묶음마다 h2와 모든 항목 링크, OG", async () => {
    const res = await new Browser().get("/docs");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
    expect(res.headers.getSetCookie()).toEqual([]);
    const t = await res.text();
    expect(h1Of(t)).toBe(COPY.docsTitle);
    expect(t).toContain('<main id="main" class="doc-main" data-scale="reading">');
    expect(t).not.toContain("docs-nav");
    for (const g of DOCS_NAV) {
      expect(mainOf(t)).toContain(`<h2>${g.title}</h2>`);
      for (const it of g.items) expect(mainOf(t)).toContain(`<a href="${it.href}">`);
    }
    expect(t).toContain('<meta property="og:url" content="http://localhost:8787/docs">');
    expect(t).toContain(`<a href="/docs" aria-current="page">${COPY.docsTitle}</a>`);
  });

  it("/docs/는 /docs로 301", async () => {
    const res = await viaExports("http://localhost:8787/docs/", { method: "GET" });
    expect([res.status, res.headers.get("Location")]).toEqual([301, "/docs"]);
  });

  it("목록의 문서 장은 모두 DOCS에 있고 slug는 한 번씩", () => {
    const hrefs = DOCS_NAV.flatMap((g) => g.items.map((i) => i.href)).filter((h) => h.startsWith("/docs/"));
    expect(hrefs).toEqual(DOCS.map((d) => `/docs/${d.slug}`));
    expect(new Set(DOC_SLUGS).size).toBe(DOC_SLUGS.length);
    expect(DOC_SLUGS).toContain("faq");
  });

  it("쿠키도 DO도 R2도 부르지 않는다(바깥 요청 0)", async () => {
    const { send, calls } = countingSend();
    for (const path of ["/docs", `/docs/${DOC_SLUGS[0] ?? ""}`, "/terms", "/nope"]) await (await send(`http://localhost:8787${path}`, { method: "GET", headers: { Cookie: "cdl_s=garbage" } })).arrayBuffer();
    expect(calls).toEqual([]);
  });
});

describe("/docs/:slug", () => {
  for (const page of DOCS) {
    it(`${page.slug}: 200, 문서 셸(body.doc-shell, 목록 nav가 main 앞), 위치 줄 → h1 → 요지, aria-current`, async () => {
      const res = await new Browser().get(`/docs/${page.slug}`);
      expect(res.status).toBe(200);
      const t = await res.text();
      expect(t).toContain('<body class="web doc-shell">');
      expect(t.indexOf('<nav class="docs-nav"')).toBeLessThan(t.indexOf("<main "));
      expect(t).toContain(`<a href="/docs/${page.slug}" aria-current="page">${page.title}</a>`);
      const main = mainOf(t);
      expect(main.startsWith('<nav class="crumbs"')).toBe(true);
      expect(count(t, /<h1[ >]/g)).toBe(1);
      expect(main.indexOf("</nav><h1>")).toBeGreaterThan(-1);
      if (page.summary !== null) {
        expect(main).toContain(`<h1>${page.title}</h1><p class="lead">${page.summary}</p>`);
        expect(t).toContain(`<meta name="description" content="${page.summary}">`);
      }
      const h2s = page.blocks.filter((b) => b.t === "h2").length;
      expect(main.includes('class="toc"')).toBe(h2s >= TOC_MIN_H2);
    });
  }

  it("이전·다음: 첫 장은 다음만, 가운데는 둘 다(rel prev·next)", async () => {
    const first = await (await new Browser().get(`/docs/${DOC_SLUGS[0] ?? ""}`)).text();
    expect(first).toContain('<nav class="pager"');
    expect(first).not.toContain('rel="prev"');
    expect(first).toContain('rel="next"');
    const mid = await (await new Browser().get(`/docs/${DOC_SLUGS[1] ?? ""}`)).text();
    expect(mid).toContain('rel="prev"');
    expect(mid).toContain('rel="next"');
  });

  it("모르는 slug·대문자·하위 경로는 HTML 404(문서 첫 화면 링크가 맨 앞)", async () => {
    for (const path of ["/docs/nope", "/docs/FAQ", "/docs/faq/x"]) {
      const res = await new Browser().get(path);
      expect([path, res.status]).toEqual([path, 404]);
      const t = await res.text();
      expect(t).toContain('<main id="main" class="frame page-status" data-scale="reading">');
      expect(mainOf(t)).toMatch(/<ul class="status-links"><li><a href="\/docs">/);
    }
  });
});

describe("HTML 404(ADR-0044)", () => {
  it("상태 셸, h1은 찾을 수 없음, 공개 nav, 갈 곳은 처음으로·설치 파일·도움말, noindex·OG 없음", async () => {
    const res = await new Browser().get("/nope");
    expect(res.status).toBe(404);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const t = await res.text();
    expect(h1Of(t)).toContain(COPY.pageNotFound.title);
    expect(t).not.toContain("og:");
    const links = [...mainOf(t).matchAll(/<a href="([^"]+)">/g)].map((m) => m[1]);
    expect(links).toEqual(["/", "/download", "/help"]);
    expect(t).toContain(`<a href="/docs">${COPY.docsTitle}</a>`);
  });
});
