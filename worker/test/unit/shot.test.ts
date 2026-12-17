// 앱 화면 그림의 figure(src/http/shot.ts, ADR-0040). source 순서·media·크기 속성·지연 로딩·alt 이스케이프·스크롤 틀을 본다.
// 파일 바이트(형식·픽셀 크기·예산)는 assets.test, 생성기 쪽 크기 표는 scripts/design/worker-gen.test.mjs가 본다.
import { describe, expect, it } from "vitest";
import { renderHtml } from "../../src/core/html";
import { assetPath } from "../../src/http/assets";
import { COPY } from "../../src/http/copy";
import { SHOT_SIZE, shotFigure, shotOf, shotPicture } from "../../src/http/shot";

const tags = (s: string) => [...s.matchAll(/<(source|img)\b[^>]*>/g)].map((m) => m[0]);

describe("shotPicture", () => {
  it("본문 그림: 다크 source + 라이트 img, 지연 로딩. 휴대폰 판(잘라 낸 판) source가 없다(6회차 phone-figure-crop-*)", () => {
    const t = renderHtml(shotPicture("shot-settings", { alt: "설정 <목록>", lazy: true }));
    expect(t).toBe(
      `<picture><source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-settings-dark.webp")}" width="704" height="636"><img src="${assetPath("shot-settings-light.webp")}" alt="설정 &lt;목록&gt;" width="704" height="636" loading="lazy"></picture>`,
    );
    expect(t).not.toContain("max-width: 599px");
  });

  it("히어로: 다크 source → 라이트 img, 지연 로딩 없음·먼저 받기(fetchpriority, LCP). 넓은 판(960 창)은 없다(2026-12-17)", () => {
    const t = renderHtml(shotPicture("shot-jobs", { alt: "다운로드 목록", lazy: false }));
    expect(tags(t)).toEqual([
      `<source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-jobs-dark.webp")}" width="704" height="678">`,
      `<img src="${assetPath("shot-jobs-light.webp")}" alt="다운로드 목록" width="704" height="678" fetchpriority="high">`,
    ]);
    expect(t).not.toContain("loading=");
    expect(t).not.toContain("min-width");
  });

  it("장식 그림이면 빈 alt(속성은 남는다)", () => {
    expect(renderHtml(shotPicture("shot-range", { alt: "", lazy: true }))).toContain('alt="" width="704"');
  });
});

describe("shotFigure", () => {
  it("스크롤 틀(키보드 스크롤 tabindex·이름은 캡션) 안의 picture + 캡션(끝에 옆으로 밀기 안내)", () => {
    const f = renderHtml(shotFigure("shot-settings", { alt: "a", caption: "앱 설정 화면(Windows 화면)." }));
    expect(f).toBe(
      `<figure class="shot"><div class="shot-scroll" tabindex="0" role="region" aria-labelledby="cap-shot-settings">${renderHtml(shotPicture("shot-settings", { alt: "a", lazy: true }))}</div>` +
        `<figcaption id="cap-shot-settings">앱 설정 화면(Windows 화면).<span class="shot-hint">${COPY.shotHint}</span></figcaption></figure>`,
    );
    // 넓은 판 파일로 가는 링크(예전 휴대폰 판의 대안)는 없다
    expect(f).not.toContain("<a ");
  });

  it("바탕판 stage(랜딩 히어로): 파랑 판 > 창(장식 단추 줄, 읽지 않음) > 자르는 상자. 스크롤 영역·tabindex·옆으로 밀기 안내가 없고 먼저 받는다", () => {
    const f = renderHtml(shotFigure("shot-jobs", { alt: "a", caption: "c", frame: "stage" }));
    expect(f).toContain('<figure class="shot shot-stage"><div class="stage"><div class="win"><div class="win-bar" aria-hidden="true">');
    expect(f).toContain(`<div class="shot-clip">${renderHtml(shotPicture("shot-jobs", { alt: "a", lazy: false }))}</div>`);
    expect(f).toContain('<figcaption id="cap-shot-jobs">c</figcaption>');
    for (const no of ["tabindex", 'role="region"', "shot-scroll", "shot-hint", 'loading="lazy"']) expect(f).not.toContain(no);
  });

  it("바탕판 soft(랜딩 기능 줄): 옅은 판 > 자르는 상자, 늦게 싣는다", () => {
    const f = renderHtml(shotFigure("shot-range-card", { alt: "a", caption: "c", frame: "soft" }));
    expect(f).toBe(`<figure class="shot shot-soft"><div class="soft"><div class="shot-clip">${renderHtml(shotPicture("shot-range-card", { alt: "a", lazy: true }))}</div></div><figcaption id="cap-shot-range-card">c</figcaption></figure>`);
  });

  it("주소는 모두 해시 에셋 주소다(CSP img-src 'self', JS·url() 없음)", () => {
    const t = renderHtml(shotFigure("shot-jobs", { alt: "a", caption: "c", frame: "stage" }));
    const urls = [...t.matchAll(/(?:src|srcset|href)="([^"]+)"/g)].map((m) => m[1]);
    expect(urls).toHaveLength(2);
    expect(new Set(urls).size).toBe(2);
    for (const u of urls) expect(u).toMatch(/^\/assets\/shot-[a-z-]+-(?:light|dark)\.[0-9a-f]{16}\.webp$/);
  });
});

describe("SHOT_SIZE", () => {
  it("문서 그림은 앱 최소 창(720)에서 찍은 704 폭, 계정 메뉴는 머리줄 오른쪽 절반(352), 랜딩 기능 줄 잘라 보기는 680이다(2026-12-17)", () => {
    const want: Record<string, number> = { "shot-account": 352, "shot-range-card": 680, "shot-jobs-active": 680 };
    for (const [n, { w }] of Object.entries(SHOT_SIZE)) expect(w, n).toBe(want[n] ?? 704);
    expect(Object.keys(SHOT_SIZE)).not.toContain("shot-jobs-wide");
  });
});

describe("shotOf", () => {
  it("라이트 판 이름만 그림 이름으로 바꾼다", () => {
    for (const n of Object.keys(SHOT_SIZE) as (keyof typeof SHOT_SIZE)[]) expect(shotOf(`${n}-light.webp`)).toBe(n);
    expect(shotOf("shot-range-dark.webp")).toBeNull();
    expect(shotOf("og.png")).toBeNull();
    expect(shotOf("site.css")).toBeNull();
  });
});
