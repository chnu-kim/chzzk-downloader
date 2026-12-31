// 가짜 출처(Playwright spec 전용). 정적 자산을 파일에서 읽으므로 Node에서만 돈다: vitest가 가져오는 pages.ts와 나눠 둔다.
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { asset } from "../src/http/assets";
import type { Ctx } from "../src/routes";
import { ORIGIN } from "./pages";

/** 정적 자산의 Content-Type(운영에서는 Cloudflare가 확장자로 정한다. 실제 값은 worker-e2e가 본다) */
const STATIC_TYPES: Readonly<Record<string, string>> = { css: "text/css; charset=utf-8", svg: "image/svg+xml", png: "image/png", webp: "image/webp", ico: "image/x-icon" };

/** 정적 자산 바인딩 대신: Worker가 영상 바이트를 읽는 폴더(worker/public)를 파일에서 준다 */
const ASSETS = {
  fetch: (u: string): Promise<Response> => {
    const file = fileURLToPath(new URL(`../public${new URL(u).pathname}`, import.meta.url));
    return Promise.resolve(existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 }));
  },
};

/**
 * 가짜 출처를 연다. /assets/*는 정적 자산 폴더(worker/public)에서, 없으면 Worker의 영상 응답에서 주고, 문서 요청은 res의 본문·헤더를 그대로 준다.
 * 페이지는 ORIGIN + "/"로 연다(goto). 그 밖의 요청은 404다.
 */
export async function serve(page: Page, res: Response): Promise<void> {
  const status = res.status;
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    headers[k] = v;
  });
  const body = await res.text();
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/assets/")) {
      const name = basename(url.pathname);
      const file = fileURLToPath(new URL(`../public/assets/${name}`, import.meta.url));
      if (existsSync(file)) {
        await route.fulfill({ status: 200, contentType: STATIC_TYPES[name.slice(name.lastIndexOf(".") + 1)] ?? "application/octet-stream", body: readFileSync(file) });
        return;
      }
      const a = await asset(new Request(url), { params: { file: url.pathname.slice("/assets/".length) }, env: { ASSETS } } as unknown as Ctx);
      await route.fulfill({
        status: a.status,
        headers: Object.fromEntries(a.headers.entries()),
        body: Buffer.from(await a.arrayBuffer()),
      });
      return;
    }
    if (route.request().resourceType() === "document" && url.pathname === "/") {
      await route.fulfill({ status, headers, body });
      return;
    }
    await route.fulfill({ status: 404, body: "" });
  });
}
