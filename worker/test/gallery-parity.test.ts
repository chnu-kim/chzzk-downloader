// 갤러리(design-worker) 합성 렌더가 실제 핸들러 판과 같은지(사이트 개편 5회차 gallery-diverges-from-real).
// 갤러리는 순수 렌더 함수를 직접 부르므로 핸들러가 넘기는 옵션(nav·links·next)을 빠뜨리면 실제 사용자 화면을 검사하지 않게 된다.
// 저장소·시각에 기대지 않는 판만 실제 경로로 받아 <main> 안을 비교한다(출처 문자열만 맞춘다)
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ORIGIN as GALLERY_ORIGIN, PAGES } from "../e2e/pages";

const ORIGIN = "http://localhost:8787";

const mainOf = (t: string): string => /<main[^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
/** 머리글(nav) 메뉴: 판마다 공개·member 메뉴가 갈리는 곳 */
const navOf = (t: string): string => /<nav [^>]*class="site-nav[^"]*"[^>]*>[\s\S]*?<\/nav>/.exec(t)?.[0] ?? "";

const CASES: readonly { readonly page: string; readonly path: string; readonly status: number }[] = [
  { page: "invite-gone", path: `/invite/cdi_${"A".repeat(43)}`, status: 404 },
  { page: "not-found", path: "/docs/nope", status: 404 },
  { page: "docs-home", path: "/docs", status: 200 },
  { page: "doc", path: "/docs/install", status: 200 },
  { page: "help", path: "/help", status: 200 },
  { page: "licenses", path: "/licenses", status: 200 },
];

describe("갤러리 판 = 실제 경로 판(<main>·머리글 메뉴)", () => {
  for (const c of CASES) {
    it(`${c.page} ↔ GET ${c.path}`, async () => {
      const def = PAGES.find((p) => p.name === c.page);
      if (def === undefined) throw new Error(`갤러리에 ${c.page}가 없다`);
      const real = await exports.default.fetch(ORIGIN + c.path);
      expect(real.status).toBe(c.status);
      const g = await (await def.build()).text();
      const r = (await real.text()).replaceAll(ORIGIN, GALLERY_ORIGIN);
      expect(mainOf(r).length).toBeGreaterThan(0);
      expect(mainOf(g)).toBe(mainOf(r));
      expect(navOf(r).length).toBeGreaterThan(0);
      expect(navOf(g)).toBe(navOf(r));
    });
  }
});
