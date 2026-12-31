// 에셋 주소와 영상 응답(docs/design/system/web.md §4·구현 중 변경 65, 계약 §2.4). 정적 자산(worker/public)의 바이트·크기·예산은
// worker-gen --check가, 실제 응답 헤더는 worker-e2e(scripts/e2e-dev.mjs)가 본다.
// 스타일시트 문자열·해시 검사(옛 site-css.test.ts)를 이 파일이 이어받는다.
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { sha256Hex } from "../../src/core/token";
import { asset, assetPath, type AssetName } from "../../src/http/assets";
import { ASSETS } from "../../src/http/assets.generated";
import { SHOT_SIZE, type ShotName } from "../../src/http/shot";
import { SITE_CSS, SITE_CSS_HASH } from "../../src/http/site-css.generated";
import type { Ctx } from "../../src/routes";

const ctxFor = (file: string, assets: Pick<Fetcher, "fetch"> = env.ASSETS): Ctx => ({ params: { file }, env: { ASSETS: assets } }) as unknown as Ctx;
const req = (path: string) => new Request(`https://worker.test${path}`);
const fileOf = (name: AssetName) => assetPath(name).slice("/assets/".length);
const hex16 = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16);
const SHOT_NAMES = Object.keys(SHOT_SIZE) as ShotName[];
const SHOT_FILES = SHOT_NAMES.flatMap((n) => [`${n}-light.webp`, `${n}-dark.webp`] as const);
const NAMES: readonly AssetName[] = ["site.css", "icon.svg", "favicon.ico", "apple-touch-icon.png", "og.png", ...SHOT_FILES, "flow-light.mp4", "flow-dark.mp4", "flow-narrow-light.mp4", "flow-narrow-dark.mp4"];
const CLIP_FILES = ["flow-light.mp4", "flow-dark.mp4", "flow-narrow-light.mp4", "flow-narrow-dark.mp4"] as const;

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

describe("asset (GET /assets/:file): 정적 자산에 없는 이름만 온다", () => {
  it.each(CLIP_FILES)("%s: 200, video/mp4, 불변 캐시, 본문 해시가 경로의 해시와 같다", async (name) => {
    const res = await asset(req(assetPath(name)), ctxFor(fileOf(name)));
    expect([res.status, res.headers.get("Content-Type"), res.headers.get("Cache-Control")]).toEqual([200, "video/mp4", "public, max-age=31536000, immutable"]);
    expect(await hex16(new Uint8Array(await res.arrayBuffer()))).toBe(ASSETS[name].hash);
  });

  it("바이트는 모두 정적 자산에 있다(Worker 묶음에는 형식과 해시만)", () => {
    for (const a of Object.values(ASSETS)) expect(Object.keys(a).sort()).toEqual(["hash", "type"]);
  });

  it.each(["site.css", "site.0000000000000000.css", "other.css", "icon.svg", "flow-light.mp4", fileOf("og.png")])("영상이 아니거나 해시가 다른 이름 %j는 404 JSON", async (file) => {
    const res = await asset(req(`/assets/${file}`), ctxFor(file));
    expect([res.status, await res.json()]).toEqual([404, { code: "not_found" }]);
  });
});

describe("영상 부분 요청(Safari 재생 조건)", () => {
  const get = (range: string) => asset(new Request(`https://worker.test${assetPath("flow-light.mp4")}`, { headers: { Range: range } }), ctxFor(fileOf("flow-light.mp4")));
  const sizeOf = async () => (await (await get("items=0-1")).arrayBuffer()).byteLength;

  it("bytes=0-1은 206과 두 바이트", async () => {
    const size = await sizeOf();
    expect(size).toBeGreaterThan(1000);
    const res = await get("bytes=0-1");
    expect([res.status, res.headers.get("Content-Range"), (await res.arrayBuffer()).byteLength]).toEqual([206, `bytes 0-1/${String(size)}`, 2]);
  });

  it("크기를 넘는 범위는 416, 모르는 모양은 200 전체", async () => {
    const size = await sizeOf();
    const over = await get(`bytes=${String(size)}-`);
    expect([over.status, over.headers.get("Content-Range")]).toEqual([416, `bytes */${String(size)}`]);
    expect((await get("items=0-1")).status).toBe(200);
  });
});

describe("앱 화면 그림", () => {
  it("28파일 이하, 그림마다 라이트·다크가 다른 바이트(ADR-0040)", () => {
    expect(SHOT_FILES.length).toBeLessThanOrEqual(28);
    for (const n of SHOT_NAMES) expect(ASSETS[`${n}-light.webp`].hash).not.toBe(ASSETS[`${n}-dark.webp`].hash);
  });
});

describe("영상은 처음 요청될 때 한 번 읽는다(asset-eager-decode-cold-start)", () => {
  const spyAssets = (reply?: () => Response) => {
    const urls: string[] = [];
    const get = (u: string) => (urls.push(new URL(u).pathname), reply === undefined ? env.ASSETS.fetch(u) : Promise.resolve(reply()));
    return { urls, assets: { fetch: get } as unknown as Pick<Fetcher, "fetch"> };
  };

  it("모듈을 적재하고 주소를 만들 때는 읽지 않고, 요청된 영상만 clips/에서 한 번 읽어 기억한다", async () => {
    vi.resetModules();
    const { urls, assets } = spyAssets();
    const m = await import("../../src/http/assets");
    const file = m.assetPath("flow-light.mp4").slice("/assets/".length);
    expect(urls).toEqual([]);
    const first = await (await m.asset(req(`/assets/${file}`), ctxFor(file, assets))).arrayBuffer();
    const again = await (await m.asset(req(`/assets/${file}`), ctxFor(file, assets))).arrayBuffer();
    expect(urls).toEqual([`/clips/${file}`]);
    expect(new Uint8Array(again)).toEqual(new Uint8Array(first));
  });

  it("읽지 못하면 던지고(500), 실패를 기억하지 않는다", async () => {
    vi.resetModules();
    const m = await import("../../src/http/assets");
    const file = m.assetPath("flow-dark.mp4").slice("/assets/".length);
    await expect(m.asset(req(`/assets/${file}`), ctxFor(file, spyAssets(() => new Response("x", { status: 404 })).assets))).rejects.toThrow("clip_missing");
    expect((await m.asset(req(`/assets/${file}`), ctxFor(file))).status).toBe(200);
  });
});
