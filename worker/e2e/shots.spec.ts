// design-worker 시각 회귀 스냅샷(docs/design/system/governance.md §2.6b, 계약 §5). 설정은 playwright.config.ts다.
// 프로젝트 이름이 배율·폭이다(dpr1-1280·dpr1-390·dpr2-1280·dpr2-390). 페이지의 main(landing-anon은 header·footer도)을 라이트·다크·forced로 찍는다.
// 이름: <페이지>-<light|dark|forced>.png → e2e/__shots__/<프로젝트>/<이름>. 기준선은 Linux CI에서만 만든다(scripts/design/shots.mjs --accept --target worker).
// 로컬에서는 기준선이 없어 "snapshot doesn't exist"로 실패한다. 창 크기는 --window-size로 정했으므로 page.setViewportSize를 쓰지 않는다(배율이 1로 돌아간다).
import { expect, test } from "@playwright/test";
import { FIXED_NOW, ORIGIN, PAGES, serve } from "./pages";

/** 찍는 페이지(계약 §5, 위임 넷은 구현 중 변경 106, 사이트 개편 넷은 114, 약관 동의 둘은 132) */
const SHOT_PAGES = ["landing-anon", "me-member", "download", "doc", "privacy", "not-found", "admin", "admin-confirm", "done-denied", "login-confirm", "error-404", "help", "invite-anon", "invite-confirm", "invite-gone", "delegation-done", "terms-first", "terms-missing"] as const;

/** 테마 셋: forced는 라이트 위에 forced-colors를 켠 것이다 */
const THEMES = [
  { name: "light", colorScheme: "light", forcedColors: "none" },
  { name: "dark", colorScheme: "dark", forcedColors: "none" },
  { name: "forced", colorScheme: "light", forcedColors: "active" },
] as const;

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(FIXED_NOW) });
});

test("배율 단언", async ({ page }, info) => {
  const [, n, w] = /^dpr(\d)-(\d+)$/.exec(info.project.name) ?? [];
  const home = PAGES.find((p) => p.name === "help");
  if (home === undefined) throw new Error("help 페이지가 없다");
  await serve(page, await home.build());
  await page.goto(`${ORIGIN}/`);
  expect(await page.evaluate(() => [window.devicePixelRatio, window.innerWidth])).toEqual([Number(n), Number(w)]);
});

test("찍는 페이지는 모두 갤러리 목록에 있다", () => {
  const names = new Set(PAGES.map((p) => p.name));
  for (const n of SHOT_PAGES) expect(names.has(n), n).toBe(true);
});

for (const theme of THEMES) {
  for (const name of SHOT_PAGES) {
    test(`${name}-${theme.name}`, async ({ page }) => {
      const def = PAGES.find((p) => p.name === name);
      if (def === undefined) throw new Error(`${name} 페이지가 없다`);
      await page.emulateMedia({ colorScheme: theme.colorScheme, forcedColors: theme.forcedColors });
      await serve(page, await def.build());
      await page.goto(`${ORIGIN}/`);
      await page.evaluate(() => document.fonts.ready);
      // 이동 전에 건 forced-colors가 CI(Linux, Playwright 1.66)에서 일부 시험만 빠져 강제 색 기준선이 밝은 테마로 찍혔다
      // (cicd.md 구현 중 변경 137). 이동 뒤에 한 번 더 걸고 matchMedia로 단언해 잘못된 그림이 기준선 후보가 되지 않게 한다
      await page.emulateMedia({ colorScheme: theme.colorScheme, forcedColors: theme.forcedColors });
      await expect
        .poll(() => page.evaluate(() => [matchMedia("(forced-colors: active)").matches, matchMedia("(prefers-color-scheme: dark)").matches]))
        .toEqual([theme.forcedColors === "active", theme.colorScheme === "dark"]);
      // 셋 모두 soft: 본문이 달라도 머리글·바닥글 비교가 돌아 기준선(actual)이 한 번에 나온다(앞이 실패하면 뒤 기준선이 낡은 채 남았다)
      await expect.soft(page.locator("main")).toHaveScreenshot(`${name}-${theme.name}.png`);
      if (name === "landing-anon") {
        await expect.soft(page.locator("header.site-header")).toHaveScreenshot(`${name}-header-${theme.name}.png`);
        await expect.soft(page.locator("footer.site-footer")).toHaveScreenshot(`${name}-footer-${theme.name}.png`);
      }
    });
  }
}
