// 에셋 표(스타일시트 + 바이너리 에셋)와 /favicon.ico 별칭(docs/design/system/web.md §4, 계약 §2.4).
// 스타일시트 문자열·해시 검사(옛 site-css.test.ts)를 이 파일이 이어받는다.
import { describe, expect, it, vi } from "vitest";
import { sha256Hex } from "../../src/core/token";
import { asset, assetPath, type AssetName, faviconAlias } from "../../src/http/assets";
import { ASSETS } from "../../src/http/assets.generated";
import { SHOT_SIZE, type ShotName } from "../../src/http/shot";
import { SITE_CSS, SITE_CSS_HASH } from "../../src/http/site-css.generated";
import type { Ctx } from "../../src/routes";

const ctxFor = (file: string): Ctx => ({ params: { file } }) as unknown as Ctx;
const req = (path: string) => new Request(`https://worker.test${path}`);
const fileOf = (name: AssetName) => assetPath(name).slice("/assets/".length);
const hex16 = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16);
const SHOT_NAMES = Object.keys(SHOT_SIZE) as ShotName[];
const SHOT_FILES = SHOT_NAMES.flatMap((n) => [`${n}-light.webp`, `${n}-dark.webp`] as const);
const NAMES: readonly AssetName[] = ["site.css", "icon.svg", "favicon.ico", "apple-touch-icon.png", "og.png", ...SHOT_FILES, "flow-light.mp4", "flow-dark.mp4", "flow-narrow-light.mp4", "flow-narrow-dark.mp4"];
type BinaryName = Exclude<AssetName, "site.css">;

describe("SITE_CSS", () => {
  it("해시 상수 = SHA-256(SITE_CSS) 앞 16 hex", async () => {
    const got = (await sha256Hex(SITE_CSS)).slice(0, 16);
    expect(got, `SITE_CSS를 바꿨다면 node scripts/design/tokens.mjs로 다시 만든다(기대 ${got})`).toBe(SITE_CSS_HASH);
  });

  it.each(["<", "`", "${", "@import", "url("])("%j가 없다", (s) => {
    expect(SITE_CSS.includes(s)).toBe(false);
  });

  it("웹 전용 절이 토큰·ui 뒤에 붙는다", () => {
    expect(SITE_CSS.indexOf("/* [ui] ")).toBeGreaterThan(0);
    expect(SITE_CSS.indexOf("/* [site] ")).toBeGreaterThan(SITE_CSS.indexOf("/* [ui] "));
  });

  it("전환 없음: 웹 절의 transition은 none뿐이고 ui.css의 transition이 닿는 웹 요소(버튼·접힘 화살표)를 끈다", () => {
    const site = SITE_CSS.slice(SITE_CSS.indexOf("/* [site] "));
    const decls = [...site.matchAll(/transition[\w-]*:\s*([^;]+);/g)].map((m) => m[1]);
    expect(decls.length).toBeGreaterThan(0);
    for (const d of decls) expect(d).toBe("none");
    expect(site).toContain("body.web .btn");
    expect(site).toContain("body.web .disclosure > summary .icon");
  });

  it("분기점은 599px 하나 + 문서 셸 안의 960·1200 둘 + 틀 여백 768~1199 + UI 셸 표 600~879다(웹 전용 절, ADR-0037 갱신, 사이트 개편 3회차)", () => {
    const site = SITE_CSS.slice(SITE_CSS.indexOf("/* [site] "));
    const queries = [...site.matchAll(/@media\s*(\([^{]*width[^{]*\))\s*\{/g)].map((m) => m[1]);
    expect(new Set(queries)).toEqual(
      new Set(["(max-width: 599px)", "(min-width: 960px)", "(min-width: 1200px)", "(min-width: 768px) and (max-width: 1199px)", "(min-width: 600px) and (max-width: 879px)"]),
    );
    // 구간 블록 둘은 맡은 것만 바꾼다: 768~1199는 틀 안쪽 여백(.frame·.skip), 600~879는 UI 셸 표(.page-ui)
    const blockOf = (q: string): string => {
      const b = site.split(`@media ${q} {`)[1] ?? "";
      return b.slice(0, b.indexOf("\n}\n")).replace(/\/\*[\s\S]*?\*\//g, "");
    };
    const selsOf = (q: string): string[] => [...blockOf(q).matchAll(/^ {2}([^\s{}][^{}]*)\{/gm)].flatMap((m) => (m[1] ?? "").split(",").map((x) => x.trim()));
    expect(new Set(selsOf("(min-width: 768px) and (max-width: 1199px)"))).toEqual(new Set([".frame", ".skip:focus"]));
    for (const sel of selsOf("(min-width: 600px) and (max-width: 879px)")) expect([sel, sel.startsWith(".page-ui ")]).toEqual([sel, true]);
    // 960·1200 블록의 선택자는 모두 .doc-shell로 시작한다: 나머지 사이트는 600 분기 하나 그대로이고, 머리글·바닥글 틀은 어느 셸에서도 같은 폭이다(frame-width-jump)
    for (const q of ["960px", "1200px"]) {
      const blocks = site.split(`@media (min-width: ${q}) {`).slice(1);
      expect([q, blocks.length > 0]).toEqual([q, true]);
      for (const b of blocks) {
        // 블록 끝: 0열의 닫는 중괄호
        const body = b.slice(0, b.indexOf("\n}\n")).replace(/\/\*[\s\S]*?\*\//g, "");
        const selectors = [...body.matchAll(/^ {2}([^\s{}][^{}]*)\{/gm)].flatMap((m) => (m[1] ?? "").split(",").map((x) => x.trim()));
        expect(selectors.length).toBeGreaterThan(0);
        // 셸 안쪽만 바꾼다: 문서 셸(.doc-shell), 띠 셸의 기능 그림(.page-band, 1200, 6회차), 목차 있는 UI 셸(.page-ui:has(> .toc), 1200). 5회차. 랜딩의 넓은 카드(.tile-wide, 2026-12-25), 큰 안내 판과 두 열 목록(ADR-0816)
        for (const sel of selectors) expect([q, sel, /^(\.doc-shell|\.page-band |\.page-ui:has\(> \.toc\)|\.tile-wide\b|\.hero-panel\b|\.link-(rows|items)$)/.test(sel)]).toEqual([q, sel, true]);
        for (const sel of selectors) expect([q, sel, /site-(header|footer)/.test(sel)]).toEqual([q, sel, false]);
      }
    }
  });
});

describe("assetPath", () => {
  it("해시가 들어간 경로: /assets/<줄기>.<해시>.<확장자>", () => {
    expect(assetPath("site.css")).toBe(`/assets/site.${SITE_CSS_HASH}.css`);
    expect(assetPath("icon.svg")).toBe(`/assets/icon.${ASSETS["icon.svg"].hash}.svg`);
    expect(assetPath("favicon.ico")).toBe(`/assets/favicon.${ASSETS["favicon.ico"].hash}.ico`);
    expect(assetPath("apple-touch-icon.png")).toBe(`/assets/apple-touch-icon.${ASSETS["apple-touch-icon.png"].hash}.png`);
    expect(assetPath("og.png")).toBe(`/assets/og.${ASSETS["og.png"].hash}.png`);
    expect(assetPath("shot-range-dark.webp")).toBe(`/assets/shot-range-dark.${ASSETS["shot-range-dark.webp"].hash}.webp`);
  });

  it("생성 모듈의 이름 = 표의 바이너리 이름(빠진 것도 남는 것도 없다)", () => {
    expect(Object.keys(ASSETS).sort()).toEqual(NAMES.filter((n) => n !== "site.css").slice().sort());
  });
});

describe("asset (GET /assets/:file)", () => {
  it.each(NAMES)("%s: 200, 올바른 Content-Type, 불변 캐시", (name) => {
    const res = asset(req(assetPath(name)), ctxFor(fileOf(name)));
    expect(res.status).toBe(200);
    const want = name === "site.css" ? "text/css; charset=utf-8" : name === "icon.svg" ? "image/svg+xml" : name === "favicon.ico" ? "image/x-icon" : name.endsWith(".webp") ? "image/webp" : name.endsWith(".mp4") ? "video/mp4" : "image/png";
    expect(res.headers.get("Content-Type")).toBe(want);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
  });

  it("스타일시트 본문 = SITE_CSS", async () => {
    expect(await asset(req(assetPath("site.css")), ctxFor(fileOf("site.css"))).text()).toBe(SITE_CSS);
  });

  it.each(NAMES.filter((n): n is BinaryName => n !== "site.css"))("%s: 본문 해시가 경로의 해시와 같다", async (name) => {
    const bytes = new Uint8Array(await asset(req(assetPath(name)), ctxFor(fileOf(name))).arrayBuffer());
    expect(await hex16(bytes)).toBe(ASSETS[name].hash);
  });

  it("같은 에셋을 두 번 읽어도 본문이 같다(응답마다 새 본문)", async () => {
    const a = new Uint8Array(await asset(req(assetPath("og.png")), ctxFor(fileOf("og.png"))).arrayBuffer());
    const b = new Uint8Array(await asset(req(assetPath("og.png")), ctxFor(fileOf("og.png"))).arrayBuffer());
    expect(a.length).toBeGreaterThan(0);
    expect(b).toEqual(a);
  });

  it.each(["site.css", "site.0000000000000000.css", "other.css", "icon.svg"])("표 밖 이름 %j는 404 JSON", async (file) => {
    const res = asset(req(`/assets/${file}`), ctxFor(file));
    expect([res.status, await res.json()]).toEqual([404, { code: "not_found" }]);
  });
});

describe("영상 부분 요청(Safari 재생 조건)", () => {
  const get = (range: string) => asset(new Request(`https://worker.test${assetPath("flow-light.mp4")}`, { headers: { Range: range } }), ctxFor(fileOf("flow-light.mp4")));
  const size = atob(ASSETS["flow-light.mp4"].b64).length;

  it("bytes=0-1은 206과 두 바이트", async () => {
    const res = get("bytes=0-1");
    expect([res.status, res.headers.get("Content-Range"), (await res.arrayBuffer()).byteLength]).toEqual([206, `bytes 0-1/${String(size)}`, 2]);
  });

  it("크기를 넘는 범위는 416, 모르는 모양은 200 전체", () => {
    const over = get(`bytes=${String(size)}-`);
    expect([over.status, over.headers.get("Content-Range")]).toEqual([416, `bytes */${String(size)}`]);
    expect(get("items=0-1").status).toBe(200);
  });
});

describe("바이너리 에셋 모양", () => {
  const bytesOf = async (name: AssetName) => new Uint8Array(await asset(req(assetPath(name)), ctxFor(fileOf(name))).arrayBuffer());
  const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);

  it("og.png는 1200×630 PNG, apple-touch-icon.png는 180×180 PNG", async () => {
    for (const [name, w, h] of [["og.png", 1200, 630], ["apple-touch-icon.png", 180, 180]] as const) {
      const b = await bytesOf(name);
      expect([...b.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      expect([u32(b, 16), u32(b, 20)]).toEqual([w, h]);
    }
  });

  it("favicon.ico는 16·32 두 층이 있다", async () => {
    const b = await bytesOf("favicon.ico");
    const dv = new DataView(b.buffer, b.byteOffset);
    expect(dv.getUint16(2, true)).toBe(1); // ICO
    const count = dv.getUint16(4, true);
    const sizes = Array.from({ length: count }, (_, i) => b[6 + i * 16] ?? 0);
    expect(sizes).toContain(16);
    expect(sizes).toContain(32);
  });

  /** WebP 첫 청크의 캔버스 크기(VP8 손실·VP8L 무손실·VP8X 확장) */
  const webpSize = (b: Uint8Array): readonly [number, number] | null => {
    const tag = (at: number) => String.fromCharCode(...b.slice(at, at + 4));
    if (tag(0) !== "RIFF" || tag(8) !== "WEBP") return null;
    const dv = new DataView(b.buffer, b.byteOffset);
    const u24 = (at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16);
    switch (tag(12)) {
      case "VP8 ":
        return [dv.getUint16(26, true) & 0x3fff, dv.getUint16(28, true) & 0x3fff];
      case "VP8L": {
        const v = dv.getUint32(21, true);
        return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1];
      }
      case "VP8X":
        return [u24(24) + 1, u24(27) + 1];
      default:
        return null;
    }
  };

  it.each(SHOT_FILES)("%s: WebP이고 픽셀 = CSS 크기 × 2.5(ADR-0040, 5회차: 히어로 1120·그림 800을 DPR 2에서 늘리지 않게)", async (name) => {
    const stem = name.replace(/-(?:light|dark)\.webp$/, "") as ShotName;
    const { w, h } = SHOT_SIZE[stem];
    expect(webpSize(await bytesOf(name))).toEqual([w * 2.5, h * 2.5]);
  });

  it("앱 화면 그림: 28파일 이하, 합계 1300 KiB 이하(ADR-0040, 2026-12-28 새 앱 화면으로 그림 열넷), 그림마다 라이트·다크가 다른 바이트", async () => {
    expect(SHOT_FILES.length).toBeLessThanOrEqual(28);
    let total = 0;
    for (const name of SHOT_FILES) total += (await bytesOf(name)).length;
    expect(total).toBeLessThanOrEqual(1300 * 1024);
    for (const n of SHOT_NAMES) expect(ASSETS[`${n}-light.webp`].hash).not.toBe(ASSETS[`${n}-dark.webp`].hash);
  });

  it("icon.svg에는 스타일·스크립트·style 속성이 없다", async () => {
    const t = new TextDecoder().decode(await bytesOf("icon.svg"));
    for (const bad of ["<style", "<script", "style="]) expect(t).not.toContain(bad);
  });
});

describe("faviconAlias (GET /favicon.ico)", () => {
  it("아이콘 에셋과 같은 바이트, 해시 없는 주소라 하루 캐시", async () => {
    const res = faviconAlias(req("/favicon.ico"), ctxFor(""));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/x-icon");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=86400");
    const a = new Uint8Array(await res.arrayBuffer());
    const b = new Uint8Array(await asset(req(assetPath("favicon.ico")), ctxFor(fileOf("favicon.ico"))).arrayBuffer());
    expect(a).toEqual(b);
  });
});

describe("지연 디코드(asset-eager-decode-cold-start)", () => {
  it("모듈을 적재해도 바이너리 에셋을 디코드하지 않고, 처음 요청된 에셋만 한 번 디코드해 기억한다", async () => {
    vi.resetModules();
    const spy = vi.spyOn(globalThis, "atob");
    try {
      const m = await import("../../src/http/assets");
      // 주소(해시)는 디코드 없이 정해진다
      expect(m.assetPath("og.png")).toMatch(/^\/assets\/og\.[0-9a-f]{16}\.png$/);
      expect(spy).not.toHaveBeenCalled();
      const file = m.assetPath("icon.svg").slice("/assets/".length);
      const first = await m.asset(req(`/assets/${file}`), ctxFor(file)).arrayBuffer();
      expect(spy).toHaveBeenCalledTimes(1);
      const again = await m.asset(req(`/assets/${file}`), ctxFor(file)).arrayBuffer();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(new Uint8Array(again)).toEqual(new Uint8Array(first));
    } finally {
      spy.mockRestore();
    }
  });
});
