// 랜딩·설치 파일 렌더러(ADR-0038·0040·0045, spec-design S1·S2, web.md §5·§15-40). 순수 함수 renderLanding·renderDownload를 합성 UA·합성 릴리스로 직접 부른다.
// 랜딩은 공개 페이지라 로그인 여부가 모델에 없다(내 기기는 me-view.test.ts). 헤더 nav·바닥글의 골격은 pages.test.ts가 본다.
import { describe, expect, it } from "vitest";
import type { Config } from "../../src/config";
import { type EntryContext, entryContext } from "../../src/core/entry";
import { renderHtml } from "../../src/core/html";
import { MIN_OS } from "../../src/core/landing";
import type { Notice } from "../../src/core/notice";
import { assetPath } from "../../src/http/assets";
import { COPY } from "../../src/http/copy";
import { DOCS } from "../../src/http/docs.generated";
import type { Downloads, Release } from "../../src/http/landing";
import { type DownloadModel, FAQ_PICKS, faqAnswerText, faqExcerpt, helpInstallBlocks, type LandingModel, renderDownload, renderLanding, SHOTS, shotFigure } from "../../src/http/landing-view";

/** 줄바꿈 묶음(span.tok: 코드 블록의 짧은 낱말·목차 항목의 끝 두 낱말, 4회차)을 벗긴 글자 */
const untok = (s: string): string => s.replace(/<span class="tok">([^<]*)<\/span>/g, "$1");
import { type MdPage, renderBlocks } from "../../src/http/markup";

const CONFIG = { authorizeUrl: "https://chzzk.example.invalid/authorize", publicOrigin: "https://worker.test" } as unknown as Config;
const hex = (n: string) => n.repeat(64).slice(0, 64);
const V = "0.2.0";
const FILES = {
  dmg: `chzzk-downloader_${V}_darwin-aarch64.dmg`,
  setup: `chzzk-downloader_${V}_windows-x86_64-setup.exe`,
  msi: `chzzk-downloader_${V}_windows-x86_64.msi`,
  appimage: `chzzk-downloader_${V}_linux-x86_64.AppImage`,
  deb: `chzzk-downloader_${V}_linux-x86_64.deb`,
} as const;
const ROWS = (Object.keys(FILES) as (keyof typeof FILES)[]).map((id, i) => ({ id, file: FILES[id], sha256: hex(String(i + 1)) }));
const OK: Downloads = { kind: "ok", version: V, pubDate: "2030-01-01", rows: ROWS };
const REL: Release = { kind: "ok", version: V, pubDate: "2030-01-01" };

// 합성 UA(실제 브라우저 문자열을 줄인 것)
const UA = {
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
  linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
  phone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
  kakaoPhone: "Mozilla/5.0 (Linux; Android 14; SM-S911N) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 KAKAOTALK 2510000",
  bot: "kakaotalk-scrap/1.0",
  unknown: "curl/8.0",
} as const;
type Ua = keyof typeof UA | null;
const entryOf = (ua: Ua): EntryContext => entryContext({ get: (n) => (n === "User-Agent" && ua !== null ? UA[ua] : null) });

const NOTICE = (level: Notice["level"], text = "합성 공지 문장입니다."): Notice => ({ id: "n-1", level, kinds: [], text, expiresAt: "2030-01-02T00:00:00.000Z" });
const land = (ua: Ua = "mac", release: Release = REL, notice: Notice | null = null): LandingModel => ({ entry: entryOf(ua), release, notice });
const render = async (m: LandingModel): Promise<string> => renderLanding(CONFIG, m).text();
const dlm = (ua: Ua = "mac", downloads: Downloads = OK): DownloadModel => ({ entry: entryOf(ua), downloads });
const dl = async (m: DownloadModel): Promise<string> => renderDownload(CONFIG, m).text();

const mainOf = (t: string): string => /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
const count = (t: string, re: RegExp): number => (t.match(re) ?? []).length;
/** 파일 이름의 끊는 자리(_·- 뒤 <wbr>. 버전·확장자는 앞 조각에 붙는다, 4회차) */
const wbr = (name: string): string => name.split(/(?<=[_-])(?<!x86_)/).join("<wbr>");
/** 요약 글자로 찾은 details의 여는 태그 */
const detailsOf = (t: string, summary: string): string => {
  const i = t.indexOf(`</svg>${summary}</summary>`);
  expect(i, `${summary} 접힘이 있다`).toBeGreaterThan(-1);
  return t.slice(t.lastIndexOf("<details", i), i);
};
const isOpen = (t: string, summary: string) => detailsOf(t, summary).includes(" open");
const noActive = (t: string) => {
  for (const bad of ["<script", "<style", "style="]) expect(t).not.toContain(bad);
};
/** 순서대로 나타나는지(모두 있고 위치가 오름차순) */
const inOrder = (t: string, marks: readonly string[]) => {
  const at = marks.map((s) => t.indexOf(s));
  at.forEach((i, k) => expect(i, `"${marks[k]}"가 있다`).toBeGreaterThan(-1));
  expect([...at].sort((x, y) => x - y)).toEqual(at);
};

describe("랜딩 모양 공통", () => {
  it("늘 200, 띠 셸·읽기 척도, 색인, OG 태그 전부, 스크립트·인라인 스타일 0", async () => {
    for (const m of [land(), land("phone"), land("unknown", { kind: "none" }), land("windows", { kind: "unavailable" }, NOTICE("block"))]) {
      const res = renderLanding(CONFIG, m);
      expect(res.status).toBe(200);
      expect(res.headers.get("X-Robots-Tag")).toBeNull();
      const t = await res.text();
      expect(t).toContain('<main id="main" class="page-band" data-scale="reading">');
      expect(t).toContain(`<title>${COPY.siteTitle}</title>`);
      for (const tag of [
        `<meta name="description" content="${COPY.ogDescription}">`,
        `<meta property="og:url" content="https://worker.test/">`,
        `<meta property="og:image" content="https://worker.test${assetPath("og.png")}">`,
      ])
        expect(t).toContain(tag);
      noActive(t);
    }
  });

  it("h1은 하나(제품 이름, hero 척도)이고 제목 단계를 건너뛰지 않는다", async () => {
    for (const m of [land(), land("windows"), land("phone")]) {
      const body = mainOf(await render(m));
      expect(count(body, /<h1[ >]/g)).toBe(1);
      expect(body).toContain(`<h1 class="hero">${COPY.siteName}</h1>`);
      const levels = [...body.matchAll(/<h([1-6])[ >]/g)].map((x) => Number(x[1]));
      for (let i = 1; i < levels.length; i++) expect(levels[i]! - levels[i - 1]!, `h${levels[i - 1]} 다음 h${levels[i]}`).toBeLessThanOrEqual(1);
    }
  });

  it("페이지 안 id는 겹치지 않는다", async () => {
    for (const m of [land("phone", REL, NOTICE("warn")), land("windows"), land("unknown", { kind: "unavailable" })]) {
      const ids = [...(await render(m)).matchAll(/ id="([^"]+)"/g)].map((x) => x[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("구획 순서(ADR-0038 갱신): 공지 띠 → h1 → 요지 → 휴대폰 안내 → 주 버튼 → 사실 줄 → 경고 예고 → 고지 한 줄 → 히어로 그림 → 기능 → 보안 → 설치 → 질문 → 도움(내 기기 #start 포함, 마무리 버튼 없음)", async () => {
    const body = mainOf(await render(land("phone", REL, NOTICE("info"))));
    inOrder(body, [
      "합성 공지 문장입니다.",
      "<h1",
      COPY.landing.hero.body,
      COPY.mobileBlock,
      COPY.seeFiles,
      COPY.landing.facts.signed,
      COPY.warnPreview,
      `<p class="meta">${COPY.notice.short}</p>`,
      'class="shot shot-hero"',
      '<h2 id="features">',
      '<h2 id="trust">',
      '<h2 id="install">',
      '<h2 id="faq">',
      '<h2 id="help">',
      '<h3 id="start">',
    ]);
    // 도움 절 끝의 마무리 [설치 파일 보기]는 거뒀다(도움 절의 동작처럼 읽혔다)
    expect(body.slice(body.indexOf('<h2 id="help">'))).not.toContain(COPY.seeFiles);
  });

  it("띠는 --bg와 --surface를 번갈아 쓴다(여섯 띠, 히어로 다음이 걸친 그림 띠. 내 기기 띠는 도움 카드로 합쳤다, sparse-link-sections)", async () => {
    const bands = [...mainOf(await render(land())).matchAll(/<div class="(band[^"]*)">/g)].map((x) => x[1]);
    expect(bands).toEqual(["band hero hero-straddle", "band band-surface after-straddle", "band", "band band-surface", "band", "band band-surface"]);
  });

  it("같은 입력은 같은 본문이고, 카카오톡 안 휴대폰도 같은 본문이다", async () => {
    expect(await render(land("mac"))).toBe(await render(land("mac")));
    expect(await render(land("kakaoPhone"))).toBe(await render(land("phone")));
  });

  it("본문에 v 접두 버전·크기 표시·번호 박힌 li·저장소 주소가 없다", async () => {
    for (const m of [land(), land("windows"), land("unknown")]) {
      const t = await render(m);
      const body = mainOf(t);
      expect(body).not.toMatch(/\bv\d+\.\d+/);
      expect(body).not.toMatch(/\d+(\.\d+)?\s?(MB|KB|GB|MiB)/);
      for (const li of [...body.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((x) => x[1] ?? "")) expect(li).not.toMatch(/^\s*\d+[.)]/);
      expect(t.toLowerCase()).not.toContain("github");
    }
  });

  it("웹 로그인 폼·csrf가 없다(내 기기 /me가 맡는다, ADR-0043)", async () => {
    for (const ua of ["mac", "unknown"] as const) {
      const t = await render(land(ua));
      expect(t).not.toContain("<form");
      expect(t).not.toContain('name="csrf"');
    }
  });
});

describe("휴대폰 안내와 서비스 공지", () => {
  it("phone: 안내(monitor 아이콘·읽기 전용 주소·한 줄)는 h1·요지 뒤 흰 카드다(운영 공지 상자와 모양이 다르다, 4회차)", async () => {
    const body = mainOf(await render(land("phone")));
    expect(body.indexOf("<h1")).toBeLessThan(body.indexOf('class="mobile-card"'));
    const start = body.indexOf('class="mobile-card"');
    const head = body.slice(start, body.indexOf("</div></div>", start));
    expect(head).not.toContain('class="notice');
    expect(head).toContain(COPY.mobileBlock);
    expect(head).toContain(`<label for="page-address">${COPY.pageAddress}</label>`);
    expect(head).toMatch(/<input [^>]*id="page-address"[^>]*value="https:\/\/worker\.test\/"[^>]*readonly/);
    expect(head).toContain(COPY.mobileHint);
    // 설명은 입력의 도움말로 이어진다(5회차 phone-address-help-unlinked)
    expect(head).toMatch(/<input [^>]*id="page-address"[^>]*aria-describedby="page-address-help"/);
    expect(head).toContain(`id="page-address-help">${COPY.mobileHint}</`);
  });

  it("phone이 아니면 안내가 없다", async () => {
    for (const ua of ["mac", "windows", "linux", "unknown", "bot"] as const) expect(await render(land(ua))).not.toContain(COPY.mobileBlock);
  });

  it("공지: 없으면 그리지 않고, 있으면 히어로 위 띠(main 첫 자식)에 수준별 톤으로. 페이지와 함께 그리는 고정 문구라 라이브 영역이 아니다", async () => {
    expect(await render(land("mac"))).not.toContain('id="service-notice-body"');
    const tones = { info: "tone-info", warn: "tone-warning", block: "tone-danger" } as const;
    for (const level of ["info", "warn", "block"] as const) {
      const body = mainOf(await render(land("phone", REL, NOTICE(level))));
      // 랜드마크 이름은 본문 전체가 아니라 짧은 영역 이름이다(notice-region-label-is-body)
      expect(body.startsWith(`<div class="notice-band"><div class="frame"><section aria-label="${COPY.noticeRegion}">`)).toBe(true);
      const i = body.indexOf("합성 공지 문장입니다.");
      expect(i).toBeLessThan(body.indexOf(COPY.mobileHint));
      expect(i).toBeLessThan(body.indexOf("<h1"));
      const box = body.slice(body.lastIndexOf('<div class="notice ', i), i);
      expect(box).toContain(tones[level]);
      expect(box).not.toContain("role=");
      // 경고·오류는 색과 아이콘만으로 전하지 않는다(warning-notice-no-text-cue)
      if (level !== "info") expect(box).toContain(`<span class="sr-only">${level === "warn" ? COPY.noteWarning : COPY.noteDanger}: </span>`);
    }
  });

  it("공지 글은 이스케이프만 한다(마크업·링크를 해석하지 않는다)", async () => {
    const t = await render(land("mac", REL, NOTICE("info", "a & b \"c\"")));
    expect(t).toContain("a &amp; b &quot;c&quot;");
  });

  it("block 공지가 있어도 주 버튼을 숨기지 않는다", async () => {
    expect(count(await render(land("windows", REL, NOTICE("block"))), /btn-primary/g)).toBe(1);
  });
});

describe("히어로: 주 버튼·버전 줄·사실 줄·고지", () => {
  // 설치 파일 링크는 rel=nofollow다(크롤러가 릴리스 파일을 받아 R2 호출을 쓰지 않게, robots-allows-release-crawl)
  const big = (t: string) => /<a class="btn btn-primary btn-xl" href="([^"]+)" rel="nofollow">([^<]*)<\/a><a href="\/download">([^<]*)<\/a>/.exec(t);

  it("mac은 dmg, Windows는 setup.exe, Linux는 AppImage. 옆 링크는 나머지 OS 이름", async () => {
    const cases = [
      ["mac", "macOS", FILES.dmg, MIN_OS.macos, "Windows·Linux"],
      ["windows", "Windows", FILES.setup, MIN_OS.windows, "macOS·Linux"],
      ["linux", "Linux", FILES.appimage, MIN_OS.linux, "macOS·Windows"],
    ] as const;
    for (const [ua, os, file, min, others] of cases) {
      const t = await render(land(ua));
      const b = big(t);
      expect(b?.[1]).toBe(`/releases/${V}/${file}`);
      expect(b?.[2]).toBe(COPY.getFor(os));
      expect(b?.[3]).toBe(COPY.otherOsFiles(others));
      expect(t).toContain(`<p class="meta num">버전 ${V} · 2030. 1. 1. · ${min} 이상</p>`);
    }
  });

  it("mac이면 Apple Silicon 한 줄, 아니면 없다", async () => {
    expect(await render(land("mac"))).toContain(`<p class="meta">${COPY.appleSiliconOnly}</p>`);
    for (const ua of ["windows", "linux", "phone", "unknown"] as const) expect(await render(land(ua))).not.toContain(COPY.appleSiliconOnly);
  });

  it("pub_date가 없으면 버전 줄에 날짜가 없다", async () => {
    expect(await render(land("windows", { kind: "ok", version: V, pubDate: null }))).toContain(`<p class="meta num">버전 ${V} · ${MIN_OS.windows} 이상</p>`);
  });

  it("채움 버튼: 감지 성공이면 정확히 하나, 감지 실패·릴리스 없음·실패면 0개이고 [설치 파일 보기]·[문서 보기] 테두리", async () => {
    for (const ua of ["mac", "windows", "linux"] as const) expect(count(await render(land(ua)), /btn-primary/g), ua).toBe(1);
    for (const ua of ["phone", "unknown", "bot", null] as const) {
      const t = await render(land(ua));
      expect(count(t, /btn-primary/g), String(ua)).toBe(0);
      expect(mainOf(t)).toContain(`<div class="hero-actions"><a class="btn btn-lg" href="/download">${COPY.seeFiles}</a></div>`);
      expect(t).not.toContain('<p class="meta num">');
    }
    const other = await render({ ...land(null), entry: { kind: "desktop", os: "other", inApp: null } });
    expect(count(other, /btn-primary/g)).toBe(0);
    const none = await render(land("mac", { kind: "none" }));
    expect(count(none, /btn-primary/g)).toBe(0);
    expect(none).toContain(`<p>${COPY.noRelease}</p><div class="hero-actions"><a class="btn btn-lg" href="/docs">${COPY.seeDocs}</a></div>`);
    const bad = await render(land("mac", { kind: "unavailable" }));
    expect(count(bad, /btn-primary/g)).toBe(0);
    expect(bad).toContain(COPY.releaseUnavailable);
    expect(bad).toContain(`<a class="btn btn-lg" href="/download">${COPY.seeFiles}</a>`);
  });

  it("h1 → 요지 → 주 버튼, 비공식 고지는 상자가 아니라 히어로 끝의 메타 한 줄(hero-duplicate-notices)", async () => {
    for (const m of [land("mac"), land("phone", REL, NOTICE("warn")), land("unknown", { kind: "unavailable" })]) {
      const body = mainOf(await render(m));
      const afterH1 = body.slice(body.indexOf("</h1>"));
      expect(afterH1.startsWith(`</h1><p class="lead">${COPY.landing.hero.body}</p>`)).toBe(true);
      expect(afterH1).toContain(`<p class="meta">${COPY.notice.short}</p></div></div>`);
      expect(count(body, new RegExp(COPY.notice.short.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))).toBe(1);
    }
  });

  it("사실 줄 넷과 경고 예고 줄: 받은 다음 할 일로 같은 페이지의 설치 방법을 가리킨다(감지한 OS면 그 접힘, hero-no-post-download-guide)", async () => {
    const t = await render(land("unknown", { kind: "none" }));
    const f = COPY.landing.facts;
    expect(t).toContain(`<ul class="facts"><li>${f.signed}</li><li>${f.sums}</li><li>${f.noAds}</li><li>${f.free}</li></ul>`);
    expect(t).toContain(`<p class="meta">${COPY.warnPreview} <a href="#install">${COPY.installTitle}</a></p>`);
    const mac = await render(land("mac"));
    expect(mac).toContain(`<p class="meta">${COPY.warnPreview} <a href="#install-macos">${COPY.installSteps("macOS")}</a></p>`);
    // 그 앵커는 열린 접힘 자신이다
    expect(mac).toContain('<details class="disclosure" id="install-macos" open>');
  });

  it("SHA-256 표와 다른 운영체제 표는 랜딩에 없다(/download가 맡는다)", async () => {
    const t = await render(land("mac"));
    expect(t).not.toMatch(/[0-9a-f]{64}/);
    expect(t).not.toContain("<table");
  });
});

describe("그림(ADR-0040)", () => {
  it("히어로 그림: 걸친 띠의 첫 자식, 그림자 틀, lazy 없음, 대체 글·캡션은 copy 키", async () => {
    const t = await render(land());
    const L = COPY.landing;
    expect(t).toContain(`<div class="band band-surface after-straddle"><div class="frame"><figure class="shot shot-hero"><picture class="shot-wide">`);
    const hero = t.slice(t.indexOf('<figure class="shot shot-hero">'), t.indexOf("</figure>") + 9);
    expect(hero).toContain(`alt="${L.shotJobs.a11y}"`);
    expect(hero).toContain(`<figcaption>${L.shotJobs.body}<a class="shot-full shot-full-light"`);
    expect(hero).not.toContain("loading=");
    expect(hero).toContain(`<img src="${assetPath("shot-jobs-wide-light.webp")}" alt="${L.shotJobs.a11y}" width="960" height="700" fetchpriority="high">`);
    // 그림 설명은 한 형식이다: ‘무엇(운영체제 화면). 예시 고지’(문서 그림과 같다)
    for (const b of [L.shotJobs.body, L.shotRange.body]) expect(b).toMatch(/^.+\(Windows 화면\)\. 그림 속 채널과 영상은 예시입니다\.$/);
    expect(hero).toContain(`<source media="(max-width: 599px)" srcset="${assetPath("shot-jobs-narrow-light.webp")}" width="300" height="634">`);
    expect(SHOTS.jobs).toBe("shot-jobs-wide");
    expect(SHOTS.range).toBe("shot-range");
    // 구간 그림도 휴대폰 판이 있다(K3)
    expect(t).toContain(`<source media="(max-width: 599px)" srcset="${assetPath("shot-range-narrow-light.webp")}" width="300" height="388">`);
    // 기능 그림은 lazy, 캡션에 촬영 OS
    expect(t).toContain(`alt="${L.shotRange.a11y}" width="720" height="560" loading="lazy">`);
    expect(t).toContain(`<figcaption>${L.shotRange.body}<a class="shot-full shot-full-light"`);
  });

  it("모든 img에 width·height·비지 않은 alt가 있다(머리글 표지는 꾸밈이라 alt가 빈 글자)", async () => {
    const all = (await render(land("phone"))).match(/<img [^>]*>/g) ?? [];
    expect(all.filter((x) => x.includes('class="site-mark"'))).toEqual([expect.stringContaining('alt=""')]);
    const imgs = all.filter((x) => !x.includes('class="site-mark"'));
    // 그림 둘 × (넓은 판 + 휴대폰 판): 폭마다 하나만 보이고 대체 글이 그 판에 맞다
    expect(imgs.length).toBe(4);
    for (const img of imgs) {
      expect(img).toMatch(/ width="\d+" height="\d+"/);
      expect(img).toMatch(/ alt="[^"]+"/);
    }
  });

  it("shotFigure: 휴대폰 판(다크 → 라이트) → 다크 → 라이트 img 순서, 히어로가 아니면 lazy", async () => {
    const s = renderHtml(shotFigure("shot-jobs-wide", "대체", "캡션"));
    inOrder(s, [
      `<figure class="shot"><picture class="shot-wide">`,
      `<source media="(max-width: 599px) and (prefers-color-scheme: dark)" srcset="${assetPath("shot-jobs-narrow-dark.webp")}" width="300" height="634">`,
      `<source media="(max-width: 599px)" srcset="${assetPath("shot-jobs-narrow-light.webp")}" width="300" height="634">`,
      `<source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-jobs-wide-dark.webp")}" width="960" height="700">`,
      `<img src="${assetPath("shot-jobs-wide-light.webp")}" alt="대체" width="960" height="700" loading="lazy">`,
      `</picture><picture class="shot-narrow">`,
      `<img src="${assetPath("shot-jobs-wide-light.webp")}" alt="${COPY.shotNarrow.jobs.a11y}" width="960" height="700" loading="lazy">`,
      `</picture><figcaption>캡션<a class="shot-full shot-full-light" href="${assetPath("shot-jobs-wide-light.webp")}">${COPY.shotNarrow.jobs.label}</a><a class="shot-full shot-full-dark" href="${assetPath("shot-jobs-wide-dark.webp")}">${COPY.shotNarrow.jobs.label}</a></figcaption></figure>`,
    ]);
    // 두 picture의 source는 같다(어느 폭에서나 같은 파일을 골라 한 번만 받는다)
    const pics = s.match(/<picture class="shot-(?:wide|narrow)">(.*?)<img /g) ?? [];
    expect(pics.length).toBe(2);
    expect(pics[0]?.replace("shot-wide", "")).toBe(pics[1]?.replace("shot-narrow", ""));
    // 휴대폰 판 링크 이름은 그림마다 다르다(한 페이지에서 같은 이름 링크가 생기지 않는다)
    const labels = Object.values(COPY.shotNarrow).map((x) => x.label);
    expect(new Set(labels).size).toBe(labels.length);
    // 넓은 그림은 모두 휴대폰 판이 있다(K3): 구간 그림도 같은 순서
    const one = renderHtml(shotFigure("shot-range", "a", "b", { hero: true }));
    expect(one).toContain(`<source media="(max-width: 599px)" srcset="${assetPath("shot-range-narrow-light.webp")}" width="300" height="388">`);
    expect(one).not.toContain("loading=");
    expect(one).toContain('<figure class="shot shot-hero">');
  });
});

describe("주요 기능·개인정보와 보안", () => {
  it("기능 블록 넷: h3 + 문장 + 있는 문서 장으로 가는 ‘{장 제목} 문서’ 링크", async () => {
    const t = await render(land());
    const F = COPY.landing.features;
    const grid = t.slice(t.indexOf('<h2 id="features">'), t.indexOf('<h2 id="trust">'));
    for (const [f, slug] of [
      [F.download, "download"],
      [F.range, "range"],
      [F.resume, "jobs"],
      [F.editors, "editors"],
    ] as const) {
      expect(grid).toContain(`<li class="feature"><h3>${f.title}</h3><p>${f.body}</p>`);
      const doc = DOCS.find((d) => d.slug === slug);
      if (doc !== undefined) expect(grid).toContain(`<a href="/docs/${slug}">${COPY.docLink(doc.title)}</a>`);
    }
  });

  it("보안 절: 사실 블록 넷(받는 정보에 앱 버전·운영체제), 처리방침·확인 방법 링크", async () => {
    const t = await render(land());
    const trust = t.slice(t.indexOf('<h2 id="trust">'), t.indexOf('<h2 id="install">'));
    const T = COPY.landing.trust;
    for (const x of [T.collect, T.exclude, T.verify, T.unsigned]) expect(trust).toContain(`<h3>${x.title}</h3><p>${x.body}</p>`);
    // 사실 오류 재발 방지(spec-design §11 S1): 받는 정보에 앱 버전·운영체제가 있고 ‘만’·‘뿐’으로 단정하지 않는다
    expect(T.collect.body).toContain("앱 버전");
    expect(T.collect.body).toContain("운영체제");
    expect(T.collect.body).not.toMatch(/만 |뿐/);
    // 링크는 관련 카드 안 바닥 줄이다(격자 밖 외톨이 링크 줄이 없다, security-links-orphan)
    expect(trust).toContain(`<h3>${T.collect.title}</h3><p>${T.collect.body}</p><p class="card-link"><a href="/privacy">${COPY.privacyTitle}</a></p>`);
    expect(trust).toContain(`<h3>${T.verify.title}</h3><p>${T.verify.body}</p><p class="card-link"><a href="/docs/install#verify">${COPY.landing.verifyLink}</a></p>`);
    expect(trust).not.toContain("doc-links");
  });
});

describe("설치와 시작", () => {
  it("단계 셋: ol, 숫자는 aria-hidden 마크업(CSS counter 없음), h3 + 문장", async () => {
    const t = await render(land());
    const S = COPY.landing.steps;
    const steps = t.slice(t.indexOf('<ol class="grid-card start-steps">'), t.indexOf("</ol>", t.indexOf("start-steps")));
    [S.install, S.login, S.get].forEach((s, i) => expect(steps).toContain(`<li><span class="step-no" aria-hidden="true">${i + 1}</span><h3>${s.title}</h3><p>${s.body}</p>`));
  });

  it("운영체제 접힘 셋: 감지한 OS만 열리고, 감지 실패면 모두 닫힌다", async () => {
    const open = async (ua: Ua) => {
      const t = await render(land(ua));
      return ["macOS", "Windows", "Linux"].filter((os) => isOpen(t, os));
    };
    expect(await open("mac")).toEqual(["macOS"]);
    expect(await open("windows")).toEqual(["Windows"]);
    expect(await open("linux")).toEqual(["Linux"]);
    for (const ua of ["unknown", "phone", "bot"] as const) expect(await open(ua)).toEqual([]);
  });

  it("macOS: 도움말 원천(install-mac)을 그대로 그리고(끝의 도움말 링크 문단만 뺀다) → 설치 방법 링크. 경고가 단계 앞(help-install-warning-order)", async () => {
    const t = await render(land("mac"));
    const mac = t.slice(t.indexOf("</svg>macOS</summary>"), t.indexOf("</svg>Windows</summary>"));
    const blocks = helpInstallBlocks("install-mac");
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.at(-1)?.t).toBe("ol");
    inOrder(mac, [renderHtml(renderBlocks(blocks, "mac-steps")), `<p><a href="/docs/install#macos">${COPY.installHow("macOS")}</a></p>`]);
    inOrder(untok(mac), ["tone-warning", '<ol class="steps">', `<pre><code class="selectable">xattr -dr com.apple.quarantine &quot;/Applications/VOD 클립 다운로더.app&quot;</code></pre></li>`]);
    expect(mac).not.toContain("단추");
    expect(mac).not.toContain('href="/help');
  });

  it("Windows: 경고 Notice가 단계 앞이다(도움말 원천 install-windows)", async () => {
    const t = await render(land("windows"));
    const win = t.slice(t.indexOf("</svg>Windows</summary>"), t.indexOf("</svg>Linux</summary>"));
    const iSac = win.indexOf("tone-warning");
    expect(iSac).toBeGreaterThan(-1);
    expect(win).toContain(renderHtml(renderBlocks(helpInstallBlocks("install-windows"), "win-steps")));
    // 단계 목록은 도움말 install-windows의 목록을 그대로 읽는다(세 단계, 원천 하나)
    const ol = win.indexOf("<ol");
    expect(iSac).toBeLessThan(ol);
    expect((win.slice(ol, win.indexOf("</ol>")).match(/<li>/g) ?? []).length).toBe(3);
    expect(win).toContain(`<a href="/docs/install#windows">${COPY.installHow("Windows")}</a>`);
  });

  it("Linux: 버전을 알면 실제 파일 이름, 모르면 자리표시", async () => {
    const linux = (await render(land("linux"))).split("</svg>Linux</summary>")[1] ?? "";
    // 문서와 같은 세 줄 명령(home-linux-steps-incomplete)
    expect(linux).toContain(`sudo apt install libfuse2\nchmod +x ${FILES.appimage}\n./${FILES.appimage}</code></pre>`);
    expect(linux).toContain(`<p>${COPY.linuxAppImage}</p>`);
    expect(linux).toContain(`sudo apt install ./${FILES.deb}`);
    const none = await render(land("linux", { kind: "none" }));
    expect(none).toContain(`chmod +x ${COPY.savedFile}`);
    expect(none).toContain(`apt install ./${COPY.savedFile}`);
  });

  it("제목 앵커는 details 밖에만 있다(닫힌 접힘 안으로 링크가 떨어지지 않게)", async () => {
    const t = await render(land("unknown"));
    for (const d of t.match(/<details[\s\S]*?<\/details>/g) ?? []) expect(d).not.toMatch(/<h[1-6] [^>]*id="/);
  });
});

describe("내 기기 관리·자주 묻는 질문·도움", () => {
  it("#start: 도움 카드 하나(제목 h3#start + 문장 + 바닥의 [내 기기] 링크)", async () => {
    const t = await render(land());
    expect(t).toContain(`<li class="feature"><h3 id="start">${COPY.landing.devicesTitle}</h3><p>${COPY.landing.devices.body}</p><p class="card-link"><a href="/me">${COPY.devicesTitle}</a></p></li>`);
  });

  it("질문 발췌는 /docs/faq의 질문 제목 링크이고 끝에 전체 보기", async () => {
    const t = await render(land());
    expect(t).toContain(`<h2 id="faq">${COPY.faqTitle}</h2>${renderHtml(faqExcerpt(DOCS.find((d) => d.slug === "faq")))}`);
  });

  it("faqExcerpt: FAQ_PICKS 순서로 찾은 질문만 링크, 없는 id는 건너뛴다", () => {
    const page: MdPage = {
      slug: "faq",
      title: "자주 묻는 질문",
      summary: null,
      updated: null,
      effective: null,
      related: [],
      blocks: [
        { t: "h2", id: "about", text: "앱 소개" },
        { t: "h3", id: "price", text: "이용 요금" },
        { t: "h3", id: "unpicked", text: "고르지 않은 질문" },
        { t: "h3", id: "whose-videos", text: "받을 수 있는 영상의 범위" },
      ],
    };
    expect(renderHtml(faqExcerpt(page))).toBe(
      // 질문 제목(h3)이 답으로 가는 링크다. 카드마다 같은 이름의 링크 줄이 없다(home-faq-card-repeated-links, 4회차)
      `<ul class="grid-feature help-cards faq-excerpt"><li class="feature"><h3>받을 수 있는 영상의 범위</h3><p class="card-link"><a href="/docs/faq#whose-videos">${COPY.landing.faqMore}<span class="sr-only">: 받을 수 있는 영상의 범위</span></a></p></li><li class="feature"><h3>이용 요금</h3><p class="card-link"><a href="/docs/faq#price">${COPY.landing.faqMore}<span class="sr-only">: 이용 요금</span></a></p></li></ul><p><a href="/docs/faq">${COPY.landing.faqAll}</a></p>`,
    );
    // 질문 바로 다음 문단이 답이면 그 첫 문단을 붙인다(질문 + 한 줄 답, sparse-link-sections)
    // 끝의 ‘…을 보세요.’ 문장은 홈에서 가리킬 곳이 없으므로 뺀다(링크가 떨어진 지시문, home-faq-dangling-references)
    const withAnswer: MdPage = { ...page, blocks: [{ t: "h3", id: "price", text: "이용 요금" }, { t: "p", c: ["무료입니다. 결제가 없습니다. 자세한 내용은 ", { a: "이용약관", href: "/terms" }, "을 보세요."] }] };
    expect(renderHtml(faqExcerpt(withAnswer))).toBe(`<ul class="grid-feature help-cards faq-excerpt"><li class="feature"><h3>이용 요금</h3><p>무료입니다. 결제가 없습니다.</p><p class="card-link"><a href="/docs/faq#price">${COPY.landing.faqMore}<span class="sr-only">: 이용 요금</span></a></p></li></ul><p><a href="/docs/faq">${COPY.landing.faqAll}</a></p>`);
    // 가리키는 문장 하나뿐인 답은 그대로 둔다(빈 카드가 되지 않게)
    expect(faqAnswerText(["순서는 ", { a: "편집자", href: "/docs/editors" }, "를 보세요."])).toBe("순서는 편집자를 보세요.");
    // 발췌는 짝수 개라 두 열이 같이 끝난다
    expect(FAQ_PICKS.length % 2).toBe(0);
    expect(renderHtml(faqExcerpt(undefined))).toBe(`<p><a href="/docs/faq">${COPY.landing.faqAll}</a></p>`);
  });

  it("실제 FAQ 발췌: 카드 글에 ‘…을/를 보세요’가 남지 않고, 링크는 질문 제목과 전체 보기뿐이다(이름이 겹치지 않는다)", () => {
    const t = renderHtml(faqExcerpt(DOCS.find((d) => d.slug === "faq")));
    expect(t).not.toMatch(/[을를] 보세요/);
    const names = [...t.matchAll(/<a [^>]*>(.*?)<\/a>/g)].map((m) => (m[1] ?? "").replace(/<[^>]+>/g, ""));
    expect(names).toHaveLength(FAQ_PICKS.length + 1);
    expect(new Set(names).size).toBe(names.length);
    // 답 문단이 모두 남아 있다(빈 카드 없음)
    expect(t.match(/<\/h3><p>[^<]+<\/p>/g)).toHaveLength(FAQ_PICKS.length);
    // 카드 제목은 링크가 아닌 검은 제목이다(홈의 다른 격자와 같은 모양, 5회차)
    expect(t).not.toMatch(/<h3><a /);
  });

  it("FAQ 장에 질문이 있으면 발췌하는 id가 모두 있다(원천과 발췌 목록이 어긋나지 않게)", () => {
    const faq = DOCS.find((d) => d.slug === "faq");
    const ids = new Set((faq?.blocks ?? []).flatMap((b) => (b.t === "h3" ? [b.id] : [])));
    if (ids.size > 0) for (const id of FAQ_PICKS) expect(ids.has(id), id).toBe(true);
  });

  it("도움 카드 넷(문서·도움말·내 기기·문의 메일, 링크는 카드 바닥 줄). 문제 보고 안내는 문의 메일 카드의 둘째 문단, 마무리 버튼은 없다", async () => {
    const t = await render(land("mac"));
    const help = t.slice(t.indexOf('<h2 id="help">'), t.indexOf("</main>"));
    inOrder(help, [
      `<h3>${COPY.docsTitle}</h3><p>${COPY.landing.helpDocs.body}</p><p class="card-link"><a href="/docs">${COPY.seeDocs}</a></p>`,
      `<h3>${COPY.helpTitle}</h3><p>${COPY.landing.helpTopics.body.replace("’가", "’\u2060가")}</p><p class="card-link"><a href="/help">${COPY.seeHelp}</a></p>`,
      `<h3 id="start">${COPY.landing.devicesTitle}</h3>`,
      // 문의 메일 카드는 한 문단(보고 정보 복사 안내 + 경고 한 번, home-mail-card-duplicate)
      `<h3>${COPY.contactMail}</h3><p>${COPY.landing.contact}</p><p class="card-link"><a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a></p>`,
    ]);
    expect(help).not.toContain(`href="/download">${COPY.seeFiles}</a></div>`);
    expect(help).not.toContain("btn-primary");
  });
});

describe("설치 파일 /download(ADR-0045)", () => {
  it("띠 셸, h1 하나, 최신 버전 줄, 색인·og:url·전용 요지, 머리글 [설치 파일]에 aria-current", async () => {
    const res = renderDownload(CONFIG, dlm("mac"));
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
    const t = await res.text();
    expect(t).toContain('<main id="main" class="page-band" data-scale="reading">');
    expect(count(t, /<h1[ >]/g)).toBe(1);
    expect(t).toContain(`<h1>${COPY.downloadsTitle}</h1><p class="meta num">${COPY.latestLine(V, "2030. 1. 1.")}</p>`);
    expect(t).toContain('<meta property="og:url" content="https://worker.test/download">');
    expect(t).toContain(`<a href="/download" aria-current="page">${COPY.downloadsTitle}</a>`);
    // 랜딩과 다른 요지(download-duplicate-description)
    expect(t).toContain(`<meta name="description" content="${COPY.downloadOg}">`);
    expect(COPY.downloadOg).not.toBe(COPY.ogDescription);
    noActive(t);
  });

  it("OS 카드 셋: 감지한 OS 카드가 맨 앞(DOM 순서 자체, 나머지는 기본 순서), 감지 OS 카드만 2px·‘이 컴퓨터’ 배지·채움 받기 하나. 카드 제목은 h3", async () => {
    for (const [ua, os, id] of [
      ["mac", "macos", "dmg"],
      ["windows", "windows", "setup"],
      ["linux", "linux", "appimage"],
    ] as const) {
      const t = await dl(dlm(ua));
      const order = { macos: ["macos", "windows", "linux"], windows: ["windows", "macos", "linux"], linux: ["linux", "macos", "windows"] }[os];
      inOrder(t, [`<h2 id="os" class="sr-only">${COPY.osCardsTitle}</h2>`, ...order.map((k) => `<h3 id="card-${k}">`)]);
      expect(count(t, /btn-primary/g)).toBe(1);
      expect(count(t, /os-card-current/g)).toBe(1);
      const card = t.slice(t.indexOf('<li class="os-card os-card-current">'), t.indexOf("</li>", t.indexOf("os-card-current")));
      expect(card).toContain(`<h3 id="card-${os}">`);
      // 배지는 낭독에서 괄호로 갈린다(‘Windows 이 컴퓨터’로 이어 읽히지 않게)
      expect(card).toContain(`<span class="badge"><span class="sr-only">(</span>${COPY.thisComputer}<span class="sr-only">)</span></span>`);
      const file = FILES[id];
      expect(card).toContain(`<a class="btn btn-primary btn-lg" href="/releases/${V}/${file}" rel="nofollow">${COPY.getFor({ macos: "macOS", windows: "Windows", linux: "Linux" }[os])}</a>`);
      // 모든 카드(감지한 카드 포함)에 그 OS 파일 표로 가는 링크(download-windows-card-no-files-link)
      for (const k of ["macos", "windows", "linux"]) expect(count(t, new RegExp(`<p class="card-link"><a href="#${k}">`, "g"))).toBe(1);
    }
  });

  it("감지 실패면 채움 0, 배지 0, 카드마다 그 OS 절로 가는 링크", async () => {
    for (const ua of ["unknown", "phone", "bot"] as const) {
      const t = await dl(dlm(ua));
      expect(count(t, /btn-primary/g)).toBe(0);
      expect(t).not.toContain(COPY.thisComputer);
      for (const [os, name] of [
        ["macos", "macOS"],
        ["windows", "Windows"],
        ["linux", "Linux"],
      ] as const)
        expect(t).toContain(`<a href="#${os}">${COPY.seeOsFiles(name)}</a>`);
    }
  });

  it("운영체제 절: 띠 h2 ‘운영체제별 설치 파일’ 아래 h3 ‘{OS} 설치 파일’(download-h2-two-sizes), 표(숨긴 caption·th scope·행머리·같은 열 폭), 파일 이름은 _·-·. 뒤에서만 끊긴다, 받기는 작은 테두리 버튼, 경고 예고는 Windows·macOS만", async () => {
    const t = await dl(dlm("mac"));
    inOrder(t, [`<h2 id="files">${COPY.osFilesSection}</h2>`, '<h3 id="macos">', '<h3 id="windows">', '<h3 id="linux">', '<h2 id="checksums">']);
    const win = t.slice(t.indexOf('<h3 id="windows">'), t.indexOf('<h3 id="linux">'));
    expect(win).toContain(`<h3 id="windows">${COPY.osFilesTitle("Windows")}</h3>`);
    expect(win).toContain(`<caption id="files-windows"><span class="sr-only">${COPY.osFilesTitle("Windows")}</span></caption>`);
    expect(win).toContain(COPY.warnPreview);
    const linux = t.slice(t.indexOf('<h3 id="linux">'), t.indexOf('<h2 id="checksums">'));
    expect(linux).not.toContain(COPY.warnPreview);
    expect(linux).toContain(`<a href="/docs/install#linux">${COPY.installHow("Linux")}</a>`);
    expect(win).toContain('<table class="stack files" role="table" aria-labelledby="files-windows">');
    expect(win).toContain(`<th scope="col" role="columnheader">${COPY.colKind}</th><th scope="col" role="columnheader">${COPY.colFile}</th>`);
    expect(win).toContain(
      `<tr role="row"><th scope="row" role="rowheader">${COPY.artifact.setup}</th><td role="cell" data-label="${COPY.colFile}"><code>${wbr(FILES.setup)}</code></td><td role="cell" class="cell-action"><a class="btn btn-sm" href="/releases/${V}/${FILES.setup}" rel="nofollow">${COPY.getFile("EXE")}</a></td></tr>`,
    );
    // 표 버튼은 대문자 파일 종류 하나의 표기다(download-button-and-column-labels)
    expect(win).toContain(`<a class="btn btn-sm" href="/releases/${V}/${FILES.msi}" rel="nofollow">${COPY.getFile("MSI")}</a>`);
    // macOS 절은 Apple Silicon 한 줄을 늘 보인다
    expect(t.slice(t.indexOf('<h3 id="macos">'), t.indexOf('<h3 id="windows">'))).toContain(COPY.appleSiliconOnly);
  });

  it("파일 확인(#checksums): SHA-256 표는 행마다 파일 이름(링크가 아닌 code, 밑줄이 _를 덮지 않게)과 해시, 확인 방법 링크", async () => {
    const t = await dl(dlm("mac"));
    const check = t.slice(t.indexOf('<h2 id="checksums">'));
    expect(check).toContain(`<caption id="sums-caption">${COPY.filesCaption(V)}</caption>`);
    const rows = check.split(/<tr[ >]/).filter((r) => /[0-9a-f]{64}/.test(r));
    expect(rows).toHaveLength(5);
    for (const r of rows) {
      expect(r.slice(0, r.indexOf("</tr>"))).not.toContain("<a ");
      expect(r).toMatch(/<th scope="row" role="rowheader"><code>chzzk-<wbr>downloader_<wbr>0\.2\.0_<wbr>(?:[^<]|<wbr>)+<\/code><\/th>/);
      expect(r).toMatch(/<code class="selectable sha">[0-9a-f]{64}<\/code>/);
    }
    expect(check).toContain(`<a href="/docs/install#verify">${COPY.landing.verifyLink}</a>`);
    // 주 표(운영체제 절)에는 해시가 없다
    expect(t.slice(0, t.indexOf('<h2 id="checksums">'))).not.toMatch(/[0-9a-f]{64}/);
  });

  it("SHA256SUMS를 읽지 못하면 표 자리에 경고, 받기 버튼은 그대로", async () => {
    const rows = ROWS.map((r) => ({ ...r, sha256: null }));
    const t = await dl(dlm("windows", { kind: "ok", version: V, pubDate: null, rows }));
    expect(t).toContain(COPY.sumsUnavailable);
    expect(t).not.toContain('id="sums-caption"');
    expect(count(t, /btn-primary/g)).toBe(1);
    for (const f of Object.values(FILES)) expect(t).toContain(`href="/releases/${V}/${f}"`);
  });

  it("설치한 뒤: 자기 띠(파일 확인 띠 밖), 처음 열기 → 로그인 → 받기 번호 목록 + 처음 쓰기 문서. 1단계는 세 OS의 설치 방법을 카드와 같은 순서로 가리킨다(5회차)", async () => {
    const t = await dl(dlm("mac"));
    const after = t.slice(t.indexOf('<h2 id="install">'), t.indexOf("</main>"));
    expect(t).toContain(`<div class="band band-surface"><div class="frame"><h2 id="install">${COPY.afterInstallTitle}</h2>`);
    inOrder(after, [COPY.afterInstallOpen.title, COPY.landing.steps.login.title, COPY.landing.steps.get.title, '<a href="/docs/start">']);
    expect(count(after, /<li>/g)).toBe(3);
    expect(after).toContain(`${COPY.afterInstallOpen.body} <a href="/docs/install#macos">${COPY.installHow("macOS")}</a> · <a href="/docs/install#windows">${COPY.installHow("Windows")}</a> · <a href="/docs/install#linux">${COPY.installHow("Linux")}</a></li>`);
    expect(COPY.afterInstall).not.toContain(COPY.afterInstallOpen.title);
    for (const [os, n] of [["macos", 2], ["windows", 2], ["linux", 2]] as const) expect(count(t, new RegExp(`href="/docs/install#${os}"`, "g"))).toBe(n);
  });

  it("휴대폰: 안내가 h1 뒤(랜딩과 같은 자리)이고 행은 모두 있다", async () => {
    const t = await dl(dlm("phone"));
    const body = mainOf(t);
    expect(body.indexOf(COPY.mobileBlock)).toBeGreaterThan(body.indexOf("<h1"));
    for (const f of Object.values(FILES)) expect(t).toContain(`href="/releases/${V}/${f}"`);
  });

  it("목록이 없거나 실패하면 안내만, 채움 0, 그래도 200", async () => {
    const none = await dl(dlm("mac", { kind: "none" }));
    expect(none).toContain(COPY.noRelease);
    expect(none).toContain(`<a class="btn btn-lg" href="/docs">${COPY.seeDocs}</a>`);
    const bad = renderDownload(CONFIG, dlm("mac", { kind: "unavailable" }));
    expect(bad.status).toBe(200);
    const t = await bad.text();
    expect(t).toContain(COPY.releaseUnavailable);
    expect(count(t, /btn-primary/g)).toBe(0);
  });

  it("페이지 안 id는 겹치지 않는다", async () => {
    for (const m of [dlm("phone"), dlm("windows"), dlm("unknown", { kind: "unavailable" })]) {
      const ids = [...(await dl(m)).matchAll(/ id="([^"]+)"/g)].map((x) => x[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
