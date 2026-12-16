// 앱 화면 그림의 picture(src/http/shot.ts, ADR-0040). source 순서·media·크기 속성·지연 로딩·alt 이스케이프를 본다.
// 파일 바이트(형식·픽셀 크기·예산)는 assets.test, 생성기 쪽 크기 표는 scripts/design/worker-gen.test.mjs가 본다.
import { describe, expect, it } from "vitest";
import { renderHtml } from "../../src/core/html";
import { assetPath } from "../../src/http/assets";
import { COPY } from "../../src/http/copy";
import { NARROW_OF, SHOT_SIZE, shotFigure, shotFullLinks, shotOf, shotPicture } from "../../src/http/shot";

const tags = (s: string) => [...s.matchAll(/<(source|img)\b[^>]*>/g)].map((m) => m[0]);

describe("shotPicture", () => {
  it("본문 그림: 휴대폰 다크·라이트 source(자기 크기) + 다크 source + 라이트 img, 지연 로딩(K3: 모든 그림에 휴대폰 판)", () => {
    const t = renderHtml(shotPicture("shot-settings", { alt: "설정 <목록>", lazy: true }));
    const src = `<source media="(max-width: 599px) and (prefers-color-scheme: dark)" srcset="${assetPath("shot-settings-narrow-dark.webp")}" width="300" height="368"><source media="(max-width: 599px)" srcset="${assetPath("shot-settings-narrow-light.webp")}" width="300" height="368"><source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-settings-dark.webp")}" width="720" height="516">`;
    // 넓은 판·휴대폰 판 picture 둘(source가 같아 파일은 한 번만 받는다). 휴대폰 판 대체 글은 그 판에 보이는 것만(4회차)
    expect(t).toBe(
      `<picture class="shot-wide">${src}<img src="${assetPath("shot-settings-light.webp")}" alt="설정 &lt;목록&gt;" width="720" height="516" loading="lazy"></picture>` +
        `<picture class="shot-narrow">${src}<img src="${assetPath("shot-settings-light.webp")}" alt="${COPY.shotNarrow.settings.a11y}" width="720" height="516" loading="lazy"></picture>`,
    );
  });

  it("넓은 판 링크는 캡션 끝, 라이트·다크 두 판으로 간다(CSS가 보던 색 판 하나만 보인다, 5회차 shot-full-link-light-only·figure-full-image-link-placement)", () => {
    expect(renderHtml(shotFullLinks("shot-settings"))).toBe(`<a class="shot-full shot-full-light" href="${assetPath("shot-settings-light.webp")}">${COPY.shotNarrow.settings.label}</a><a class="shot-full shot-full-dark" href="${assetPath("shot-settings-dark.webp")}">${COPY.shotNarrow.settings.label}</a>`);
    const f = renderHtml(shotFigure("shot-settings", { alt: "a", caption: "앱 설정 화면(Windows 화면)." }));
    expect(f).toMatch(/<\/picture><figcaption>앱 설정 화면\(Windows 화면\)\.<a class="shot-full shot-full-light"[^>]*>[^<]*<\/a><a class="shot-full shot-full-dark"[^>]*>[^<]*<\/a><\/figcaption><\/figure>$/);
    // 링크 이름은 캡션의 명사와 같다
    expect(COPY.shotNarrow.settings.label.startsWith("앱 설정 화면")).toBe(true);
    expect(COPY.shotNarrow.range.label.startsWith("구간과 화질을 고르는 카드")).toBe(true);
    expect(COPY.shotNarrow.jobs.label.startsWith("다운로드 목록")).toBe(true);
  });

  it("넓은 판마다 휴대폰 판이 있고 폭은 300이다(320 화면에서 그림 속 12px 글자가 11px 이상, K3 2회차)", () => {
    for (const [wide, narrow] of Object.entries(NARROW_OF)) {
      expect(SHOT_SIZE[narrow].w, wide).toBe(300);
      expect(SHOT_SIZE[wide as keyof typeof NARROW_OF].w).toBeGreaterThan(300);
    }
  });

  it("히어로: 휴대폰 다크 → 휴대폰 라이트 → 다크 → 라이트 img 순서, 휴대폰 source는 자기 크기, 지연 로딩 없음·먼저 받기(fetchpriority, LCP)", () => {
    const t = renderHtml(shotPicture("shot-jobs-wide", { alt: "다운로드 목록", lazy: false }));
    const one = [
      `<source media="(max-width: 599px) and (prefers-color-scheme: dark)" srcset="${assetPath("shot-jobs-narrow-dark.webp")}" width="300" height="634">`,
      `<source media="(max-width: 599px)" srcset="${assetPath("shot-jobs-narrow-light.webp")}" width="300" height="634">`,
      `<source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-jobs-wide-dark.webp")}" width="960" height="700">`,
    ];
    expect(tags(t)).toEqual([
      ...one,
      `<img src="${assetPath("shot-jobs-wide-light.webp")}" alt="다운로드 목록" width="960" height="700" fetchpriority="high">`,
      ...one,
      `<img src="${assetPath("shot-jobs-wide-light.webp")}" alt="${COPY.shotNarrow.jobs.a11y}" width="960" height="700" fetchpriority="high">`,
    ]);
    expect(t).not.toContain("loading=");
  });

  it("장식 그림이면 빈 alt(속성은 남는다)", () => {
    expect(renderHtml(shotPicture("shot-range", { alt: "", lazy: true }))).toContain('alt="" width="720"');
  });

  it("주소는 모두 해시 에셋 주소다(CSP img-src 'self', JS·url() 없음)", () => {
    const t = renderHtml(shotFigure("shot-jobs-wide", { alt: "a", caption: "c", hero: true }));
    const urls = [...t.matchAll(/(?:src|srcset|href)="([^"]+)"/g)].map((m) => m[1]);
    // picture 둘 × (source 셋 + img) + 넓은 판 링크 둘(라이트·다크). 서로 다른 주소는 넷이다
    expect(urls).toHaveLength(10);
    expect(new Set(urls).size).toBe(4);
    for (const u of urls) expect(u).toMatch(/^\/assets\/shot-[a-z-]+-(?:light|dark)\.[0-9a-f]{16}\.webp$/);
  });
});

describe("shotOf", () => {
  it("라이트 판 이름만 그림 이름으로 바꾼다", () => {
    // 넓은 판만 그림 이름이다(휴대폰 판은 넓은 판에 딸려 나온다)
    for (const n of Object.keys(NARROW_OF)) expect(shotOf(`${n}-light.webp` as never)).toBe(n);
    expect(shotOf("shot-range-narrow-light.webp")).toBeNull();
    expect(shotOf("shot-range-dark.webp")).toBeNull();
    expect(shotOf("og.png")).toBeNull();
    expect(shotOf("site.css")).toBeNull();
  });
});
