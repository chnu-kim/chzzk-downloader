// 사용자 문서 /docs·/docs/:slug와 HTML 404(ADR-0037·0039·0044, spec-ia S5·S12). 공개 페이지라 쿠키를 읽지 않고(DO 0회) R2도 부르지 않는다.
import { describe, expect, it } from "vitest";
import { COPY } from "../../src/http/copy";
import { MIN_OS } from "../../src/core/landing";
import { anchorTitle, COMMON_PROBLEMS, DOC_SLUGS, docOf, FAQ_SLUG, pagerNeighbors, TOC_MIN_H2 } from "../../src/http/docs-view";
import { DOCS, DOCS_NAV } from "../../src/http/docs.generated";
import { HELP } from "../../src/http/help.generated";
import { type Block, inlineText, tocLabel } from "../../src/http/markup";
import { DELEGATIONS_MAX, EDITORS_MAX, INVITE_TTL_MS } from "../../src/store/delegation";

/** 줄바꿈 묶음(span.tok: 코드 블록의 짧은 낱말·목차 항목의 끝 두 낱말, 4회차)을 벗긴 글자 */
const untok = (s: string): string => s.replace(/<span class="tok">([^<]*)<\/span>/g, "$1");
import { Browser, countingSend, h1Of, viaExports } from "./harness";
// macOS 설치 명령(도움말 install-mac·설치 문서가 같은 글자, worker-config checkLandingAppName이 tauri.conf.json productName과 대조한다)
const MAC_XATTR = 'xattr -dr com.apple.quarantine "/Applications/VOD 클립 다운로더.app"';

const count = (t: string, re: RegExp): number => (t.match(re) ?? []).length;
const mainOf = (t: string): string => /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";

describe("/docs", () => {
  it("200, 색인, 문서 셸(목록 있음: 문서·도움말·정책이 한 셸), h1 문서, 묶음마다 h2와 모든 항목 링크, OG", async () => {
    const res = await new Browser().get("/docs");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
    expect(res.headers.getSetCookie()).toEqual([]);
    const t = await res.text();
    expect(h1Of(t)).toBe(COPY.docsTitle);
    expect(t).toContain('<main id="main" class="doc-main" data-scale="reading">');
    expect(t).toContain('<body class="web doc-shell">');
    // 첫 화면도 다른 장과 같은 왼쪽 목록을 둔다(사이트 개편 2026-12-17: 장으로 옮겨도 틀이 움직이지 않는다). 현재 표시는 없다
    expect(t.indexOf('<nav class="docs-nav"')).toBeLessThan(t.indexOf("<main "));
    expect(t).not.toContain("doc-solo");
    expect(t.slice(t.indexOf('<nav class="docs-nav"'), t.indexOf("<main "))).not.toContain("aria-current");
    // 시작하기 묶음은 그림 카드(장식 아이콘 aria-hidden), 나머지 묶음은 그림 없는 카드
    expect(count(mainOf(t), /<ul class="grid-card doc-cards doc-cards-start">/g)).toBe(1);
    expect(count(mainOf(t), /<span class="doc-card-art"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"/g)).toBe(DOCS_NAV[0]?.items.length ?? 0);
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
      // 마지막 수정일은 제목 바로 아래, 요지는 그 다음(사이트 개편 2026-12-17)
      if (page.updated !== null) expect(main).toMatch(new RegExp(`<h1>${page.title}</h1><p class="meta">${COPY.updatedLabel} <span class="num">`));
      if (page.summary !== null) {
        expect(main).toMatch(new RegExp(`</h1>(<p class="meta">[^<]*<span class="num">[^<]*</span></p>)?<p class="lead">${page.summary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</p>`));
        expect(t).toContain(`<meta name="description" content="${page.summary}">`);
      }
      const h2s = page.blocks.filter((b) => b.t === "h2").length;
      // FAQ는 본문 머리의 질문 목록이 차례라 오른쪽 목차를 두지 않는다(faq-help-duplication)
      expect(main.includes('class="toc"')).toBe(page.slug !== FAQ_SLUG && h2s >= TOC_MIN_H2);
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
  it("상태 셸(다른 상태 페이지와 같은 판, 아이콘 없음, ADR-0046), h1은 찾을 수 없음, 공개 nav, 갈 곳은 설치 파일·도움말·처음으로 + 문의 메일, noindex·OG 없음", async () => {
    const res = await new Browser().get("/nope");
    expect(res.status).toBe(404);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const t = await res.text();
    expect(h1Of(t)).toContain(COPY.pageNotFound.title);
    expect(t).not.toContain("og:");
    const links = [...mainOf(t).matchAll(/<a href="([^"]+)">/g)].map((m) => m[1]);
    expect(links).toEqual(["/download", "/help", "/", "mailto:chanuuuu@naver.com"]);
    expect(mainOf(t)).toContain('class="status-card"');
    expect(mainOf(t)).not.toContain('class="status ');
    expect(mainOf(t)).not.toContain("<svg");
    expect(t).toContain(`<a href="/docs">${COPY.docsTitle}</a>`);
  });
});

// ───────── 문서 본문(사이트 개편 문서 작업): 목록·이전/다음·목차·FAQ·사실 대조 ─────────

const pageText = async (path: string): Promise<string> => (await new Browser().get(path)).text();
const navOf = (t: string, cls: string): string => new RegExp(`<nav class="${cls}"[^>]*>([\\s\\S]*?)</nav>`).exec(t)?.[1] ?? "";
const hrefsIn = (h: string): string[] => [...h.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1] ?? "");
const textOf = (xs: readonly Block[]): string => xs.map((b) => (b.t === "p" ? inlineText(b.c) : b.t === "table" ? b.rows.map((r) => r.map(inlineText).join(" ")).join(" ") : b.t === "pre" ? b.text : b.t === "h2" || b.t === "h3" ? b.text : "")).join("\n");

/** 이전·다음이 따르는 순서(spec-ia §4.1): 문서 장 아홉, 자주 묻는 질문. 정책 묶음은 빠진다. /help는 머리글의 독립 구역이라 목록에 없다(사이트 개편 5회차) */
const READING_ORDER = ["/docs/install", "/docs/start", "/docs/download", "/docs/range", "/docs/jobs", "/docs/editors", "/docs/cli", "/docs/settings", "/docs/account", "/docs/faq"];

describe("문서 목록·이전/다음·이 페이지에서", () => {
  it("목록 묶음은 다섯이고 이전·다음 순서는 spec-ia §4.1 그대로다(정책은 목록에만 있다)", () => {
    expect(DOCS_NAV.map((g) => g.title)).toEqual(["시작하기", "사용법", "설정과 계정", "문제가 생겼을 때", "정책"]);
    const order = DOCS_NAV.flatMap((g) => g.items.map((i) => i.href)).filter((h) => h.startsWith("/docs/") || h === "/help");
    expect(order).toEqual(READING_ORDER);
    expect(DOCS_NAV.at(-1)?.items.map((i) => i.href)).toEqual(["/terms", "/privacy", "/licenses"]);
  });

  for (const page of DOCS) {
    const path = `/docs/${page.slug}`;
    it(`${page.slug}: 목록 nav는 모든 항목을 순서대로, aria-current는 지금 장 하나`, async () => {
      const t = await pageText(path);
      const nav = navOf(t, "docs-nav");
      expect(hrefsIn(nav)).toEqual(DOCS_NAV.flatMap((g) => g.items.map((i) => i.href)));
      expect([...nav.matchAll(/aria-current="page"/g)].length).toBe(1);
      expect(nav).toContain(`<a href="${path}" aria-current="page">`);
    });

    it(`${page.slug}: 이전·다음은 읽는 순서의 앞뒤 장이고 글자에 장 제목이 있다`, async () => {
      const t = await pageText(path);
      const pager = navOf(t, "pager");
      const i = READING_ORDER.indexOf(path);
      const prev = READING_ORDER[i - 1];
      const next = READING_ORDER[i + 1];
      expect(/<a href="([^"]+)" rel="prev">/.exec(pager)?.[1]).toBe(prev);
      expect(/<a href="([^"]+)" rel="next">/.exec(pager)?.[1]).toBe(next);
      const titleOf = (href: string): string => DOCS_NAV.flatMap((g) => g.items).find((x) => x.href === href)?.title ?? "?";
      for (const href of [prev, next]) if (href !== undefined) expect(pager).toContain(`<span class="pager-title">${titleOf(href)}</span></a>`);
    });

    it(`${page.slug}: 이 페이지에서는 본문 h2를 순서대로 가리키고, id는 페이지 안에서 하나씩이다`, async () => {
      const t = await pageText(path);
      const h2s = page.blocks.flatMap((b) => (b.t === "h2" ? [b] : []));
      const toc = /<nav class="toc"[^>]*>([\s\S]*?)<\/nav>/.exec(t)?.[1] ?? "";
      if (h2s.length >= TOC_MIN_H2 && page.slug !== FAQ_SLUG) {
        expect(hrefsIn(toc)).toEqual(h2s.map((h) => `#${h.id}`));
        for (const h of h2s) expect(untok(toc).replaceAll("\u00a0", " ")).toContain(`<a href="#${h.id}">${h.text}</a>`);
        // 목차 항목은 두 줄이면 가운데 한 곳에서만 줄이 바뀐다(tocLabel, 5회차)
        for (const h of h2s) expect(toc).toContain(`${tocLabel(h.text)}</a>`);
      } else {
        expect(toc).toBe("");
      }
      const ids = [...t.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(ids.length).toBe(new Set(ids).size);
      for (const href of hrefsIn(mainOf(t)).filter((h) => h.startsWith("#"))) expect(ids).toContain(href.slice(1));
    });

    it(`${page.slug}: 요지·수정일·관련 문서 2~4개가 있고, 위치 줄의 첫 칸이 문서 목록으로 가는 유일한 지름길이다`, async () => {
      expect(page.summary).not.toBeNull();
      expect(page.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(page.related.length).toBeGreaterThanOrEqual(2);
      expect(page.related.length).toBeLessThanOrEqual(4);
      const t = await pageText(path);
      // 관련 문서는 이전·다음 카드와 겹치지 않는다: 겹치는 장은 빼고, 남는 것이 없으면 절이 없다(related-docs-duplicate-pager)
      const near = pagerNeighbors(path);
      const rel = /<h2 id="related-docs">[\s\S]*?<\/ul>/.exec(t)?.[0] ?? "";
      const shown = page.related.filter((r) => !near.includes(`/docs/${r}`));
      for (const r of shown) expect(rel).toContain(`<li><a href="/docs/${r}">${docOf(r)?.title ?? "?"}</a></li>`);
      for (const h of near) expect(rel).not.toContain(`href="${h}"`);
      if (shown.length === 0) expect(rel).toBe("");
      // 같은 곳(/docs)으로 가는 링크가 위치 줄에 둘이 아니다(사이트 개편 2회차: crumbs-home을 거뒀다)
      expect(navOf(t, "crumbs")).toContain(`<li><a href="/docs">${COPY.docsTitle}</a>`);
      expect(count(navOf(t, "crumbs"), /href="\/docs"/g)).toBe(1);
    });

    it(`${page.slug}: 본문의 사이트 안 링크는 모두 있는 장·절을 가리킨다`, async () => {
      const t = await pageText(path);
      for (const href of hrefsIn(mainOf(t))) {
        if (href.startsWith("#") || href.startsWith("mailto:")) continue;
        const [p, id] = href.split("#");
        expect(["/", "/download", "/me", "/docs", "/help", "/privacy", "/terms", "/licenses", ...DOC_SLUGS.map((s) => `/docs/${s}`)], href).toContain(p);
        if (id !== undefined) expect(anchorTitle(href), href).toBeDefined();
      }
      for (const href of hrefsIn(mainOf(t)).filter((h) => h.startsWith("mailto:"))) expect(href).toBe(`mailto:${COPY.contactEmail}`);
    });
  }
});

describe("/docs 첫 화면: 자주 찾는 문제와 문의", () => {
  it("자주 찾는 문제 다섯은 모두 있는 절이고 글자는 원천 제목이다. 끝에 문의 메일", async () => {
    expect(COMMON_PROBLEMS).toHaveLength(5);
    const t = await pageText("/docs");
    const main = mainOf(t);
    expect(main).toContain(`<h2>${COPY.docsCommonTitle}</h2>`);
    for (const href of COMMON_PROBLEMS) {
      const title = anchorTitle(href);
      expect(title, href).toBeDefined();
      expect(main).toContain(`<li><a href="${href}">${title ?? ""}</a></li>`);
    }
    expect(main).toContain(`<p>${COPY.docsContact} <a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a></p>`);
    expect(t).not.toContain("crumbs-home");
  });

  it("anchorTitle: 도움말 절·문서 절 제목, 없는 앵커·앵커 없는 주소는 undefined", () => {
    expect(anchorTitle("/help#editors")).toBe(HELP.find((h) => h.id === "editors")?.title);
    expect(anchorTitle("/docs/install#macos")).toBe("macOS에 설치하기");
    expect(anchorTitle("/docs/faq#nope")).toBeUndefined();
    expect(anchorTitle("/help#nope")).toBeUndefined();
    expect(anchorTitle("/docs/nope#x")).toBeUndefined();
    expect(anchorTitle("/help")).toBeUndefined();
  });
});

/** FAQ 질문 id(spec-ia §5, 영구 앵커: 바깥에서 /docs/faq#id로 걸린다. 지우거나 바꾸지 않는다) */
const FAQ_IDS = [
  "what", "unofficial", "price", "operator",
  "whose-videos", "other-channel", "kinds", "adult", "audio-only", "range",
  "os", "mac-damaged", "win-protect", "verify", "update",
  "login-info", "login-denied", "browser", "twice", "devices", "delete-data",
  "stalled", "disk-full", "report",
];

describe("/docs/faq", () => {
  const faq = docOf(FAQ_SLUG);

  it("분류 다섯·질문 스물넷, 질문 id는 영구 목록 그대로", () => {
    expect(faq).toBeDefined();
    const blocks = faq?.blocks ?? [];
    expect(blocks.filter((b) => b.t === "h2")).toHaveLength(5);
    expect(blocks.flatMap((b) => (b.t === "h3" ? [b.id] : []))).toEqual(FAQ_IDS);
  });

  it("질문마다 div.faq-item 하나(질문 h3 + 답 1~3문장 + 자세히 링크 하나 이상), 접지 않는다", async () => {
    const t = await pageText(`/docs/${FAQ_SLUG}`);
    const items = [...mainOf(t).matchAll(/<div class="faq-item">([\s\S]*?)<\/div>/g)].map((m) => m[1] ?? "");
    expect(items).toHaveLength(FAQ_IDS.length);
    items.forEach((it, i) => {
      expect(it.startsWith(`<h3 id="${FAQ_IDS[i] ?? ""}">`)).toBe(true);
      expect(hrefsIn(it).length).toBeGreaterThanOrEqual(1);
    });
    // 답은 1~3문장 + 자세히 안내 한 문장(문장 끝 마침표 뒤 공백으로 가른다)
    const blocks = faq?.blocks ?? [];
    blocks.forEach((b, i) => {
      if (b.t !== "h3") return;
      const end = blocks.findIndex((x, j) => j > i && (x.t === "h2" || x.t === "h3"));
      const ps = blocks.slice(i + 1, end < 0 ? undefined : end).flatMap((x) => (x.t === "p" ? [inlineText(x.c)] : []));
      const n = ps.reduce((sum, p) => sum + p.split(/(?<=\.)\s+/).length, 0);
      expect([b.id, n >= 2 && n <= 4]).toEqual([b.id, true]);
    });
    expect(t).not.toContain("<details");
  });

  it("머리 질문 목차는 모든 질문으로 간다(분류별 하위 목록)", () => {
    const first = (faq?.blocks ?? []).find((b) => b.t === "ul");
    const hrefs = first?.t === "ul" ? first.items.flatMap((it) => (it.sub?.items ?? []).flatMap((s) => s.flatMap((x) => (typeof x === "object" && "href" in x ? [x.href] : [])))) : [];
    expect(hrefs).toEqual(FAQ_IDS.map((id) => `#${id}`));
  });
});

describe("문서 본문의 사실은 코드 상수와 같다", () => {
  it("설치: 최소 운영체제 표는 MIN_OS, macOS 명령은 도움말·랜딩과 같은 글자(앱 이름은 worker-config checkLandingAppName)", () => {
    const install = docOf("install")?.blocks ?? [];
    const table = install.find((b) => b.t === "table");
    const minCol = table?.t === "table" ? table.rows.map((r) => inlineText(r[1] ?? [])) : [];
    expect(minCol).toEqual([MIN_OS.macos, MIN_OS.windows, MIN_OS.linux]);
    // 명령은 3단계 항목 안의 코드 블록이다(mac-command-after-last-step)
    expect(install.some((b) => b.t === "ol" && b.items.some((it) => it.pre === MAC_XATTR))).toBe(true);
  });

  it("편집자: 한도 표의 숫자는 EDITORS_MAX·DELEGATIONS_MAX·INVITE_TTL_MS", () => {
    const text = textOf(docOf("editors")?.blocks ?? []);
    expect(text).toContain(`${String(EDITORS_MAX)}명`);
    expect(text).toContain(`${String(DELEGATIONS_MAX)}개`);
    expect(text).toContain(`${String(INVITE_TTL_MS / 86_400_000)}일`);
  });

  it("도움말 editors·cli 절 이름은 문서 장 제목과 다르다(/help 한 화면에서 같은 이름 링크가 서로 다른 곳으로 가지 않게, 2.4.4)", () => {
    for (const id of ["editors", "cli"]) expect(docOf(id)?.title).not.toBe(HELP.find((h) => h.id === id)?.title);
  });
});

describe("문서의 앱 화면 그림(spec-design §8.1, ADR-0040)", () => {
  it("/docs/range·download는 구간 카드, /docs/settings는 설정 그림, /docs/jobs는 다운로드 목록, /docs/start는 로그인 화면, /docs/account는 계정 메뉴: 스크롤 틀 + 다크 source + 라이트 img, 비지 않은 alt, 캡션에 촬영 OS(5·6회차 docs-missing-figures)", async () => {
    for (const [slug, shot, w, h, example] of [["range", "shot-range", 704, 560, "채널과 영상"], ["download", "shot-range", 704, 560, "채널과 영상"], ["settings", "shot-settings", 704, 636, "채널과 영상"], ["jobs", "shot-jobs", 704, 678, "채널과 영상"], ["start", "shot-login", 704, 412, null], ["account", "shot-account", 352, 92, "채널"]] as const) {
      const t = mainOf(await (await new Browser().get(`/docs/${slug}`)).text());
      expect(count(t, /<figure class="shot(?: shot-half)?">/g)).toBe(1);
      const fig = /<figure class="shot(?: shot-half)?">[\s\S]*?<\/figure>/.exec(t)?.[0] ?? "";
      expect(fig).toMatch(new RegExp(`<source media="\\(prefers-color-scheme: dark\\)" srcset="/assets/${shot}-dark\\.[0-9a-f]+\\.webp" width="${w}" height="${h}">`));
      expect(fig).toMatch(new RegExp(`<img src="/assets/${shot}-light\\.[0-9a-f]+\\.webp" alt="[^"]+" width="${w}" height="${h}" loading="lazy">`));
      expect(fig).toContain(`<div class="shot-scroll" tabindex="0" role="region" aria-labelledby="cap-${shot}">`);
      expect(fig).toContain(`(Windows 화면).${example === null ? "" : ` 그림 속 ${example}은 예시입니다.`}<span class="shot-hint">`);
      // 캡션 id는 페이지에서 하나(틀의 이름)
      expect(count(t, new RegExp(` id="cap-${shot}"`, "g"))).toBe(1);
    }
  });


/** 한 페이지 안에서 접근 가능한 이름(aria-label 또는 글자)이 같은데 가는 곳이 다른 링크 쌍(WCAG 2.4.4·3.2.4, docs-same-name-links) */
function sameNameLinks(t: string): string[] {
  const m = new Map<string, Set<string>>();
  for (const x of t.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
    const href = /href="([^"]*)"/.exec(x[1] ?? "")?.[1] ?? "";
    const name = (/aria-label="([^"]*)"/.exec(x[1] ?? "")?.[1] ?? (x[2] ?? "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    m.set(name, (m.get(name) ?? new Set()).add(href));
  }
  return [...m].filter(([, hs]) => hs.size > 1).map(([n, hs]) => `${n}: ${[...hs].join(" | ")}`);
}

describe("같은 이름 다른 목적지 링크 없음(docs-same-name-links, 4회차)", () => {
  it("문서·도움말·정책·라이선스 페이지마다 이름이 같은 링크는 같은 곳으로 간다", async () => {
    const paths = ["/docs", "/help", "/privacy", "/terms", "/licenses", ...DOCS.map((x) => `/docs/${x.slug}`)];
    for (const path of paths) expect(sameNameLinks(await pageText(path)), path).toEqual([]);
  });
});

describe("목차로 돌아가기(mobile-long-pages-no-toc-return, 4회차)", () => {
  it("문서 장(FAQ 빼고)은 절 끝 ‘목차 보기’를 두지 않는다(사이트 개편 2026-12-17)", async () => {
    for (const d of DOCS.filter((x) => x.slug !== FAQ_SLUG)) expect(await pageText(`/docs/${d.slug}`), d.slug).not.toContain('class="toc-back"');
  });
  it("목차 상자가 있는 도움말·정책·라이선스·FAQ는 절 끝에 ‘목차 보기’가 있고, 목차가 없는 페이지에는 없다", async () => {
    const paths = ["/help", "/privacy", "/terms", "/licenses", `/docs/${FAQ_SLUG}`];
    for (const path of paths) {
      const t = await pageText(path);
      const hasToc = t.includes('id="toc-title"');
      const backs = (t.match(/<p class="toc-back"><a href="#toc-title">/g) ?? []).length;
      if (hasToc) expect(backs, path).toBeGreaterThanOrEqual(2);
      else expect(backs, path).toBe(0);
    }
  });
});

});

describe("같은 절차는 한 문안이다(사이트 개편 5회차 install-procedure-wording-drift)", () => {
  it("문서 설치 장의 Windows 단계는 도움말 ‘Windows에서 PC 보호 창이 뜰 때’의 단계 글자를 그대로 쓴다", () => {
    const items = (bs: readonly Block[]): string[] => bs.flatMap((b) => (b.t === "ol" ? b.items.map((i) => inlineText(i.c)) : []));
    const help = HELP.find((h) => h.id === "install-windows");
    const doc = DOCS.find((d) => d.slug === "install");
    expect(help).toBeDefined();
    expect(doc).toBeDefined();
    const steps = items(help?.blocks ?? []);
    expect(steps.length).toBeGreaterThan(0);
    const docSteps = items(doc?.blocks ?? []);
    for (const s of steps) expect(docSteps).toContain(s);
    // ‘설치 창’ 같은 다른 이름을 쓰지 않는다
    expect(docSteps.join("\n")).not.toContain("설치 창");
  });
});
