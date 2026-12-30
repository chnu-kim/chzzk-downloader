// design-worker 갤러리(docs/design/system/governance.md §2.6b, 계약 §5): 스물세 페이지를 환경 행렬로 돌며
// axe · 대상 크기 · 가로 스크롤 · forced-colors 포커스 링 · contrast 계산값 · 채움 버튼 수 · CSP 위반 · 320 리플로우 · 랜딩 고지 위치를 본다.
// 프로젝트 `gallery`(playwright.config.ts)에서만 돈다. 페이지는 순수 렌더 함수의 응답을 가짜 출처로 내보낸 것이다(pages.ts).
// axe는 page.evaluate(소스)로 넣는다: CDP 평가라 CSP를 타지 않는다. addScriptTag·bypassCSP는 쓰지 않는다(CSP 회귀 검사가 사라진다).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test, type Page } from "@playwright/test";
import { COPY } from "../src/http/copy";
import { renderDoc } from "../src/http/docs-view";
import { DOCS } from "../src/http/docs.generated";
import { renderMe } from "../src/http/me-view";
import { config, ORIGIN, PAGES, READING_PAGES } from "./pages";
import { serve } from "./serve";

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
] as const;

/** 환경 조합: 라이트·다크 × 기본, forced-colors(라이트 위), contrast: more + reduced-motion(라이트·다크) */
const MODES = [
  { name: "light", colorScheme: "light", forcedColors: "none", contrast: "no-preference", reducedMotion: "no-preference" },
  { name: "dark", colorScheme: "dark", forcedColors: "none", contrast: "no-preference", reducedMotion: "no-preference" },
  { name: "forced", colorScheme: "light", forcedColors: "active", contrast: "no-preference", reducedMotion: "no-preference" },
  { name: "light-contrast-reduce", colorScheme: "light", forcedColors: "none", contrast: "more", reducedMotion: "reduce" },
  { name: "dark-contrast-reduce", colorScheme: "dark", forcedColors: "none", contrast: "more", reducedMotion: "reduce" },
] as const;

/** CSP 위반 메시지만 실패로 센다(4xx 문서 자체의 "Failed to load resource"는 정상이다) */
const CSP_MESSAGE = /Content Security Policy|Refused to/;

async function open(page: Page, build: () => Response | Promise<Response>): Promise<string[]> {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (CSP_MESSAGE.test(m.text())) violations.push(m.text());
  });
  page.on("pageerror", (e) => violations.push(`pageerror: ${e.message}`));
  await serve(page, await build());
  await page.goto(`${ORIGIN}/`);
  await page.evaluate(() => document.fonts.ready);
  return violations;
}

async function axeViolations(page: Page): Promise<string[]> {
  await page.evaluate(AXE_SOURCE);
  return page.evaluate(async () => {
    const r = await (
      window as unknown as {
        axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { target: string[]; any?: { message: string }[] }[] }[] }> };
      }
    ).axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      resultTypes: ["violations"],
    });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} ${n.any?.[0]?.message ?? ""}`.trim()).join(" | ")}`);
  });
}

/**
 * 대화형 요소의 상자가 --hit-min보다 작은 것. 문장 안 링크는 WCAG 2.5.8 inline 예외라 뺀다: 문단 안 링크, 그리고 목록 항목·정의 칸에서
 * 링크 밖 글자와 한 문장을 이루는 링크(문서·정책 원천의 "[제7조](#abroad)를 보세요" 꼴). 혼자 놓인 목록 링크는 그대로 잰다(site.css가 키운다)
 */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const min = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hit-min"));
    if (!(min > 0)) return [`--hit-min을 읽지 못했다(${min})`];
    const small: string[] = [];
    for (const el of document.querySelectorAll('a[href], button, summary, input:not([type="hidden"]), [tabindex="0"]')) {
      if (el.tagName === "A" && el.closest("p")) continue;
      const box = el.tagName === "A" ? el.closest("li, dd") : null;
      // 항목 자신의 글자(하위 목록 제외)가 링크 글자보다 길면 문장 안 링크다
      const own = box === null ? "" : [...box.childNodes].filter((n) => !(n instanceof Element && (n.tagName === "UL" || n.tagName === "OL"))).map((n) => n.textContent ?? "").join("");
      if (box !== null && own.replace(/\s+/g, "").length > (el.textContent ?? "").replace(/\s+/g, "").length) continue;
      // 확인란은 감싼 label.checkbox 줄 전체가 누를 자리다(ADR-0501, 앱 갤러리와 같은 기준)
      const r = ((el instanceof HTMLInputElement && el.type === "checkbox" ? el.closest("label.checkbox") : null) ?? el).getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue; // 닫힌 details 안 등
      if (r.width < min - 0.5 || r.height < min - 0.5) {
        const label = (el.textContent ?? "").trim().slice(0, 20) || el.getAttribute("aria-label") || el.getAttribute("name") || "";
        small.push(`${el.tagName.toLowerCase()}${el.className ? "." + String(el.className).trim().split(/\s+/).join(".") : ""} ${r.width.toFixed(1)}×${r.height.toFixed(1)} "${label}"`);
      }
    }
    return small;
  });
}

const overflowX = (page: Page) =>
  page.evaluate(() => ({ scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), client: document.documentElement.clientWidth }));

/**
 * 안에서 가로로 넘치는 표 스크롤 상자(.scroll). 문서가 넓어지지 않아도 상자 안에서 잘리면 키보드로 볼 수 없다(tabindex를 두지 않는다,
 * 5회차 privacy-pairs-table-320-overflow·admin-sessions-table-overflow-desktop). 모든 표는 넘치지 않게 줄을 바꾸거나 카드로 쌓인다
 */
const scrollBoxesOverflowing = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".scroll")]
      .filter((el) => el.getClientRects().length > 0 && el.scrollWidth > el.clientWidth + 0.5)
      .map((el) => `${(el.querySelector("caption")?.textContent ?? "").trim().slice(0, 24)} ${el.scrollWidth}>${el.clientWidth}`),
  );

/** 보이는 h2 가운데 글자가 h1보다 작지 않은 것(제목 위계 h1 > h2, 5회차 download-h1-same-as-h2) */
const h2NotSmaller = (page: Page) =>
  page.evaluate(() => {
    const h1 = document.querySelector("h1");
    if (h1 === null) return [];
    const size = (e: Element) => parseFloat(getComputedStyle(e).fontSize);
    return [...document.querySelectorAll("h2")].filter((h) => h.getClientRects().length > 0 && size(h) >= size(h1)).map((h) => `${(h.textContent ?? "").trim().slice(0, 20)} ${size(h)}px ≥ h1 ${size(h1)}px`);
  });

/** Tab으로 한 바퀴 돌며 포커스 링이 없는 요소를 모은다(forced-colors) */
async function focusRingMissing(page: Page): Promise<{ visited: number; missing: string[] }> {
  const missing: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const idx = [...document.querySelectorAll("*")].indexOf(el);
      return {
        key: String(idx),
        shown: getComputedStyle(el).outlineStyle !== "none",
        name: `${el.tagName.toLowerCase()}${el.className ? "." + String(el.className).trim().split(/\s+/).join(".") : ""} "${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 16)}"`,
      };
    });
    if (r === null) continue;
    if (seen.has(r.key)) break; // 한 바퀴 돌았다
    seen.add(r.key);
    if (!r.shown) missing.push(r.name);
  }
  return { visited: seen.size, missing };
}

for (const vp of VIEWPORTS) {
  for (const mode of MODES) {
    test.describe(`${vp.width}×${vp.height} ${mode.name}`, () => {
      test.use({ viewport: vp, colorScheme: mode.colorScheme, forcedColors: mode.forcedColors, contrast: mode.contrast, reducedMotion: mode.reducedMotion });

      for (const p of PAGES) {
        test(p.name, async ({ page }) => {
          const csp = await open(page, p.build);

          // 읽기 척도는 셸 다섯 모든 페이지에 있다(ADR-0037, UI 셸 포함)
          expect.soft(await page.locator('main[data-scale="reading"]').count(), "읽기 척도(main[data-scale])").toBe(READING_PAGES.has(p.name) ? 1 : 0);
          expect.soft(await page.locator("h1").count(), "h1 개수").toBe(1);
          expect.soft(await axeViolations(page), "axe 위반(WCAG 2.x A·AA)").toEqual([]);
          expect.soft(await smallTargets(page), "대상 크기 < --hit-min").toEqual([]);
          const { scroll, client } = await overflowX(page);
          expect.soft(scroll, `가로 스크롤(scrollWidth ${scroll} > clientWidth ${client})`).toBeLessThanOrEqual(client);
          expect.soft(await page.locator(".btn-primary").count(), "채움 버튼(.btn-primary)은 페이지에 하나 이하").toBeLessThanOrEqual(1);
          expect.soft(await scrollBoxesOverflowing(page), "안에서 넘치는 표 스크롤 상자").toEqual([]);
          expect.soft(await h2NotSmaller(page), "h1보다 작지 않은 h2").toEqual([]);

          if (mode.forcedColors === "active") {
            const { visited, missing } = await focusRingMissing(page);
            expect.soft(visited, "Tab으로 도달한 요소 수").toBeGreaterThan(3);
            expect.soft(missing, "forced-colors에서 포커스 링(outline-style)이 없는 요소").toEqual([]);
            // 모든 아이콘이 시스템 글자색이다(경고·회색이 고대비 테마에 남지 않는다, K8). 링크·버튼 안의 아이콘은 그 글자색(LinkText·ButtonText)을 따른다
            const offColor = await page.evaluate(() => {
              const sys = (c: string) => {
                const probe = document.createElement("span");
                probe.style.color = c;
                document.body.append(probe);
                const v = getComputedStyle(probe).color;
                probe.remove();
                return v;
              };
              const ok = new Set(["CanvasText", "LinkText", "ButtonText", "HighlightText", "GrayText"].map(sys));
              return [...document.querySelectorAll("svg.icon")].flatMap((el) => {
                const c = getComputedStyle(el).color;
                return ok.has(c) ? [] : [`${el.parentElement?.className ?? "?"} ${c}`];
              });
            });
            expect.soft(offColor, "forced-colors에서 시스템 색이 아닌 아이콘").toEqual([]);
          }

          if (mode.colorScheme === "dark" && mode.contrast === "more") {
            const t = await page.evaluate(() => {
              const cs = getComputedStyle(document.documentElement);
              return { muted: cs.getPropertyValue("--fg-muted").trim(), fg: cs.getPropertyValue("--fg").trim() };
            });
            expect.soft(t.fg, "--fg를 읽는다").not.toBe("");
            expect.soft(t.muted, "다크 + contrast: more에서 --fg-muted = --fg").toBe(t.fg);
          }

          // 랜딩의 비공식 고지는 첫 화면(뷰포트) 안에 있어야 한다
          if (p.name.startsWith("landing-")) {
            // 비공식 고지는 머리글의 ‘비공식 도구’ 배지다(한 문장은 모든 화면의 바닥글, ADR-0801·0901)
            const box = await page.locator(".site-header .badge", { hasText: COPY.pill }).first().boundingBox({ timeout: 5000 });
            expect.soft(box, "랜딩 고지 알림이 있다").not.toBeNull();
            if (box !== null) {
              expect.soft(box.y, "고지 위쪽").toBeGreaterThanOrEqual(0);
              expect.soft(box.y + box.height, `고지 아래쪽이 뷰포트(${vp.height}) 안`).toBeLessThanOrEqual(vp.height);
            }
          }

          expect(csp, "CSP 위반·페이지 오류").toEqual([]);
        });
      }
    });
  }
}

// 읽기 척도 페이지는 320 폭에서도 가로 스크롤이 없다(WCAG 1.4.10 리플로우)
test.describe("320 리플로우", () => {
  test.use({ viewport: { width: 320, height: 568 } });
  for (const p of PAGES.filter((x) => READING_PAGES.has(x.name))) {
    test(p.name, async ({ page }) => {
      const csp = await open(page, p.build);
      expect(await page.locator('main[data-scale="reading"]').count()).toBe(1);
      const { scroll, client } = await overflowX(page);
      expect(scroll, `scrollWidth ${scroll} > clientWidth ${client}`).toBeLessThanOrEqual(client);
      expect(await scrollBoxesOverflowing(page), "안에서 넘치는 표 스크롤 상자").toEqual([]);
      expect(csp).toEqual([]);
    });
  }
});

// 노트북 폭(1024)·200% 확대 경계 근처(900): 열 많은 관리 표(복구 횟수 열이 있는 활성 로그인)가 UI 열을 넘지 않는다(5회차)
for (const width of [1024, 900]) {
  test.describe(`${width} 표 폭`, () => {
    test.use({ viewport: { width, height: 800 } });
    for (const p of PAGES.filter((x) => x.name.startsWith("admin") || x.name.startsWith("me-"))) {
      test(p.name, async ({ page }) => {
        await open(page, p.build);
        expect(await scrollBoxesOverflowing(page), "안에서 넘치는 표 스크롤 상자").toEqual([]);
      });
    }
  });
}

/**
 * 앱 화면 그림이 원래 크기(1배) 아래로 줄지 않는지(사이트 개편 6회차 desktop-figure-text-too-small·phone-figure-crop-*). 그림 속 앱 글자는
 * 12px 이상이라(worker/scripts/app-shots.spec.ts MIN_TEXT_PX) 1배 이상이면 화면에서도 12px 이상이다. 1배 폭은 고른 source(없으면 img)의 width다.
 * 틀보다 넓어 스크롤하는 그림은 캡션 끝 ‘옆으로 밀면…’ 안내가 보이고, 문서 전체는 가로로 넘치지 않는다.
 * 랜딩의 바탕판 그림(.shot-clip, 2026-12-17 시안 E2·E3)은 일부러 잘라 보이는 구도라 스크롤·안내가 없다: 1배만 본다
 */
/** 휴대폰 판 영상(flow-narrow)의 1배 폭. scripts/design/worker-gen.mjs CLIPS와 같다 */
const NARROW_CLIP_W = 316;
const figureScale = (page: Page) =>
  page.evaluate((narrowClipW) =>
    [...document.querySelectorAll(".shot-scroll, .shot-clip")].map((box) => {
      // 그림 또는 짧은 영상. 영상의 폭은 source가 아니라 자신에게 있고(넓은 판 값), 휴대폰 판을 고르면 그 판의 폭이 1배다
      const img = box.querySelector("img, video") as HTMLElement;
      const src = [...box.querySelectorAll("source")].find((x) => matchMedia(x.media).matches);
      const name = (src?.getAttribute("srcset") ?? src?.getAttribute("src") ?? img.getAttribute("src"))?.split("/").pop() ?? "";
      const base = name.startsWith("flow-narrow-") ? narrowClipW : Number((src?.hasAttribute("width") ? src : img).getAttribute("width"));
      const shown = img.getBoundingClientRect().width;
      const clip = box.classList.contains("shot-clip");
      const scrolls = !clip && box.scrollWidth > box.clientWidth + 0.5;
      const hint = box.parentElement?.querySelector(".shot-hint");
      return { name, base, shown, scrolls, hint: hint !== null && hint !== undefined && hint.getClientRects().length > 0 };
    }), NARROW_CLIP_W,
  );
const FIGURE_PAGES = [
  ...PAGES.filter((p) => p.name === "landing-anon" || p.name === "landing-phone"),
  ...DOCS.filter((d) => d.blocks.some((b) => b.t === "figure")).map((d) => ({ name: `docs-${d.slug}`, build: () => renderDoc(config, d) })),
];
for (const width of [1280, 1024, 960, 600, 390, 320]) {
  test.describe(`${width} 앱 화면 그림 1배`, () => {
    test.use({ viewport: { width, height: 800 } });
    for (const p of FIGURE_PAGES) {
      test(p.name, async ({ page }) => {
        await open(page, p.build);
        const figs = await figureScale(page);
        expect(figs.length, "그림이 있다").toBeGreaterThan(0);
        for (const f of figs) {
          expect.soft(f.shown, `${f.name} 그린 폭 ≥ 1배 폭 ${f.base}`).toBeGreaterThanOrEqual(f.base - 0.5);
          expect.soft(f.hint, `${f.name} 스크롤(${f.scrolls})과 안내 보임이 같다`).toBe(f.scrolls);
        }
        const { scroll, client } = await overflowX(page);
        expect.soft(scroll, "문서 가로 스크롤 없음").toBeLessThanOrEqual(client);
        expect(await axeViolations(page), "axe 위반").toEqual([]);
      });
    }
  });
}

// 약관 한 줄이 없는 시행 뒤에는 글이 짧다. 틀이 내용 폭으로 줄어 판이 250까지 좁아졌었다
test("내 계정 로그인 판은 글이 짧아도 폭 400이고 버튼은 전폭 44다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await serve(page, await renderMe(config, { now: Date.UTC(2027, 0, 5), nav: { kind: "anon" }, flash: null, member: null }));
  await page.goto(ORIGIN + "/");
  const card = await page.locator(".auth-card").boundingBox();
  const button = await page.locator(".auth-card .btn").boundingBox();
  expect(card?.width).toBe(400);
  expect(button?.width).toBe(334);
  expect(button?.height).toBe(44);
});

test("페이지 목록은 마흔다섯이고 이름이 겹치지 않는다", () => {
  expect(PAGES.length).toBe(45);
  expect(new Set(PAGES.map((p) => p.name)).size).toBe(45);
});
