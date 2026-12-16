// 앱 화면 그림의 picture(src/http/shot.ts, ADR-0040). source 순서·media·크기 속성·지연 로딩·alt 이스케이프를 본다.
// 파일 바이트(형식·픽셀 크기·예산)는 assets.test, 생성기 쪽 크기 표는 scripts/design/worker-gen.test.mjs가 본다.
import { describe, expect, it } from "vitest";
import { renderHtml } from "../../src/core/html";
import { assetPath } from "../../src/http/assets";
import { NARROW_OF, SHOT_SIZE, shotOf, shotPicture } from "../../src/http/shot";

const tags = (s: string) => [...s.matchAll(/<(source|img)\b[^>]*>/g)].map((m) => m[0]);

describe("shotPicture", () => {
  it("본문 그림: 휴대폰 다크·라이트 source(자기 크기) + 다크 source + 라이트 img, 지연 로딩(K3: 모든 그림에 휴대폰 판)", () => {
    const t = renderHtml(shotPicture("shot-settings", { alt: "설정 <목록>", lazy: true }));
    expect(t).toBe(
      `<picture><source media="(max-width: 599px) and (prefers-color-scheme: dark)" srcset="${assetPath("shot-settings-narrow-dark.webp")}" width="300" height="488"><source media="(max-width: 599px)" srcset="${assetPath("shot-settings-narrow-light.webp")}" width="300" height="488"><source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-settings-dark.webp")}" width="680" height="520"><img src="${assetPath("shot-settings-light.webp")}" alt="설정 &lt;목록&gt;" width="680" height="520" loading="lazy"></picture>`,
    );
  });

  it("넓은 판마다 휴대폰 판이 있고 폭은 300이다(320 화면에서 그림 속 12px 글자가 11px 이상, K3 2회차)", () => {
    for (const [wide, narrow] of Object.entries(NARROW_OF)) {
      expect(SHOT_SIZE[narrow].w, wide).toBe(300);
      expect(SHOT_SIZE[wide as keyof typeof NARROW_OF].w).toBeGreaterThan(300);
    }
  });

  it("히어로: 휴대폰 다크 → 휴대폰 라이트 → 다크 → 라이트 img 순서, 휴대폰 source는 자기 크기, 지연 로딩 없음·먼저 받기(fetchpriority, LCP)", () => {
    const t = renderHtml(shotPicture("shot-jobs-wide", { alt: "다운로드 목록", lazy: false }));
    expect(tags(t)).toEqual([
      `<source media="(max-width: 599px) and (prefers-color-scheme: dark)" srcset="${assetPath("shot-jobs-narrow-dark.webp")}" width="300" height="560">`,
      `<source media="(max-width: 599px)" srcset="${assetPath("shot-jobs-narrow-light.webp")}" width="300" height="560">`,
      `<source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-jobs-wide-dark.webp")}" width="960" height="700">`,
      `<img src="${assetPath("shot-jobs-wide-light.webp")}" alt="다운로드 목록" width="960" height="700" fetchpriority="high">`,
    ]);
    expect(t).not.toContain("loading=");
  });

  it("장식 그림이면 빈 alt(속성은 남는다)", () => {
    expect(renderHtml(shotPicture("shot-range", { alt: "", lazy: true }))).toContain('alt="" width="680"');
  });

  it("주소는 모두 해시 에셋 주소다(CSP img-src 'self', JS·url() 없음)", () => {
    const t = renderHtml(shotPicture("shot-jobs-wide", { alt: "a", lazy: false }));
    const urls = [...t.matchAll(/(?:src|srcset)="([^"]+)"/g)].map((m) => m[1]);
    expect(urls).toHaveLength(4);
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
