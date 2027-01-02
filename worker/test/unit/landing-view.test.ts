// 랜딩·설치 파일 렌더러(ADR-0038·0040·0045, spec-design S1·S2, web.md §5·§15-40). 순수 함수 renderLanding·renderDownload를 합성 UA·합성 릴리스로 직접 부른다.
// 랜딩은 공개 페이지라 로그인 여부가 모델에 없다(내 기기는 me-view.test.ts). 헤더 nav·바닥글의 골격은 pages.test.ts가 본다.
import { describe, expect, it } from "vitest";
import type { Config } from "../../src/config";
import { type EntryContext, entryContext } from "../../src/core/entry";
import { MIN_OS } from "../../src/core/landing";
import type { Notice } from "../../src/core/notice";
import { assetPath } from "../../src/http/assets";
import { COPY } from "../../src/http/copy";
import type { Downloads, Release } from "../../src/http/landing";
import { type DownloadModel, type LandingModel, renderDownload, renderLanding, SHOTS } from "../../src/http/landing-view";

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

  it("페이지 안 id는 겹치지 않는다", async () => {
    for (const m of [land("phone", REL, NOTICE("warn")), land("windows"), land("unknown", { kind: "unavailable" })]) {
      const ids = [...(await render(m)).matchAll(/ id="([^"]+)"/g)].map((x) => x[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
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

  it("SHA-256 표와 다른 운영체제 표는 랜딩에 없다(/download가 맡는다)", async () => {
    const t = await render(land("mac"));
    expect(t).not.toMatch(/[0-9a-f]{64}/);
    expect(t).not.toContain("<table");
  });
});

describe("랜딩 구성(2026-12-25: 한 줄 소개 + 받기 버튼 + 앱 화면 + 기능 셋)", () => {
  it("순서: h1 → 한 줄 → 주 버튼 → 최소 버전·무료·다른 운영체제 → 앱 화면 → 기능 셋. 다른 절은 없다", async () => {
    const t = await render(land("windows"));
    const L = COPY.landing;
    inOrder(mainOf(t), ['<h1 class="jumbo">', L.hero.body, "btn-primary btn-xl", L.free, L.otherOs, 'class="shot shot-stage"', L.shotHome.a11y, L.features.range.title, L.features.resume.title, L.features.editors.title]);
    expect(count(t, /<h1[ >]/g)).toBe(1);
    expect(count(t, /<h2[ >]/g)).toBe(1);
    expect(count(t, /<li class="tile[ "]/g)).toBe(3);
    for (const no of ["<details", "faq", 'href="/help', 'id="install"', 'id="start"']) expect(mainOf(t)).not.toContain(no);
  });

  it("운영체제별 주 파일과 최소 버전(macOS는 Apple Silicon, Linux는 x86-64)", async () => {
    for (const [ua, file, min] of [["mac", FILES.dmg, MIN_OS.macos], ["windows", FILES.setup, MIN_OS.windows], ["linux", FILES.appimage, MIN_OS.linux]] as const) {
      const t = mainOf(await render(land(ua)));
      expect(t).toContain(`href="/releases/${V}/${file}" rel="nofollow"`);
      expect(t).toContain(min);
      expect(t.includes("Apple Silicon")).toBe(ua === "mac");
      expect(t.includes(`${min} 이상, x86-64`)).toBe(ua === "linux");
    }
  });

  it("그림 넷: 모두 크기와 대체 글이 있고, 첫 화면 그림만 먼저 받는다. 캡션에 촬영 OS", async () => {
    const t = mainOf(await render(land("windows")));
    const imgs = [...t.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
    expect(imgs).toHaveLength(Object.keys(SHOTS).length);
    for (const i of imgs) expect(i).toMatch(/alt="[^"]+" width="\d+" height="\d+"/);
    expect(imgs.map((i) => i.includes('loading="lazy"'))).toEqual([false, true, true, true]);
    for (const c of t.match(/<figcaption[\s\S]*?<\/figcaption>/g) ?? []) expect(c).toContain("Windows 화면");
  });
});

describe("설치 파일 /download(ADR-0045)", () => {
  it("감지한 OS의 큰 버튼 하나 → 최신 버전 → 다른 운영체제 둘 → 접힌 SHA-256, 머리글 [설치 파일]이 현재", async () => {
    const t = await dl(dlm("windows"));
    inOrder(mainOf(t), [`<h1>${COPY.downloadsTitle}</h1>`, `btn-primary btn-xl" href="/releases/${V}/${FILES.setup}"`, COPY.latestLine(V, "2030. 1. 1."), COPY.landing.otherOs, '<h3 id="macos">', '<h3 id="linux">', 'id="checksums"']);
    expect(count(t, /btn-primary/g)).toBe(1);
    expect(count(t, /<li class="os-item">/g)).toBe(2);
    // 최신 버전 줄에서 바뀐 점으로 바로 간다
    expect(mainOf(t)).toContain(`${COPY.latestLine(V, "2030. 1. 1.")} · <a href="/docs/changes">릴리스 노트</a></p>`);
    // 큰 단추와 같은 파일을 가리키는 링크를 되풀이하지 않는다
    expect(count(mainOf(t), new RegExp(`href="/releases/${V}/${FILES.setup}"`, "g"))).toBe(1);
    expect(t).toContain(`<a href="/download" aria-current="page">${COPY.downloadsTitle}</a>`);
    for (const f of Object.values(FILES)) expect(t).toContain(`href="/releases/${V}/${f}" rel="nofollow"`);
    for (const os of ["windows", "macos", "linux"]) expect(t).toContain(`<a href="/docs/install#${os}">`);
  });

  it("감지 실패면 채움 버튼이 없고 셋 다 기본 순서로 보인다", async () => {
    const t = mainOf(await dl(dlm("unknown")));
    expect(t).not.toContain("btn-primary");
    expect(t).toContain(COPY.osCardsTitle);
    inOrder(t, ['<h3 id="macos">', '<h3 id="windows">', '<h3 id="linux">']);
  });

  it("SHA-256: 접힌 표에 파일마다 자기 값, 확인 방법 링크", async () => {
    const t = await dl(dlm("mac"));
    const box = /<details[^>]*id="checksums"[^>]*>[\s\S]*?<\/details>/.exec(t)?.[0] ?? "";
    expect(box.slice(0, box.indexOf(">"))).not.toContain(" open");
    for (const r of ROWS) expect(box.slice(box.indexOf(`<code>${wbr(r.file)}</code>`)).slice(0, 400)).toContain(r.sha256);
    expect(box).toContain('<a href="/docs/install#verify">');
  });

  it("SHA256SUMS를 읽지 못하면 표 자리에 경고, 받기 버튼은 그대로", async () => {
    const rows = ROWS.map((r) => ({ ...r, sha256: null }));
    const t = await dl(dlm("windows", { kind: "ok", version: V, pubDate: null, rows }));
    expect(t).toContain(COPY.sumsUnavailable);
    expect(t).not.toContain('id="sums-caption"');
    expect(count(t, /btn-primary/g)).toBe(1);
    for (const f of Object.values(FILES)) expect(t).toContain(`href="/releases/${V}/${f}"`);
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

  // 맥 줄 분리(worker.md 구현 중 변경 138): 새 문구 없이 있는 문장(최신 버전 줄·표 이름)만 다시 쓴다
  const MV = "0.1.9";
  const macRow = { id: "dmg" as const, file: `chzzk-downloader_${MV}_darwin-aarch64.dmg`, sha256: hex("9") };
  const SPLIT: Downloads = { kind: "ok", version: V, pubDate: "2030-01-01", rows: [macRow, ...ROWS.slice(1)], mac: { kind: "ok", version: MV, pubDate: "2029-12-01" } };
  const cardOf = (t: string, os: string): string => t.split('<li class="os-item">').find((c) => c.startsWith(`<h3 id="${os}">`)) ?? "";

  it("버전이 다르면 위 줄과 버전이 다른 칸에 그 칸의 최신 버전 줄, 해시 표는 버전마다 하나", async () => {
    const macLine = COPY.latestLine(MV, "2029. 12. 1.");
    const mainLine = COPY.latestLine(V, "2030. 1. 1.");
    const w = await dl(dlm("windows", SPLIT));
    expect(/<p class="meta num">([^<]*?)(?: · )?</.exec(w)?.[1]).toBe(mainLine);
    expect([cardOf(w, "macos").includes(macLine), cardOf(w, "linux").includes("최신 버전")]).toEqual([true, false]);
    inOrder(w, [COPY.filesCaption(V), COPY.filesCaption(MV)]);
    const m = await dl(dlm("mac", SPLIT));
    expect(/<p class="meta num">([^<]*?)(?: · )?</.exec(m)?.[1]).toBe(macLine);
    expect([cardOf(m, "windows").includes(mainLine), cardOf(m, "linux").includes(mainLine)]).toEqual([true, true]);
    inOrder(m, [COPY.filesCaption(MV), COPY.filesCaption(V)]);
    expect(count(m, /btn-primary/g)).toBe(1);
  });

  it("맥 줄을 읽지 못하면 맥 칸(맥으로 들어왔으면 큰 판)에만 경고, 다른 버전을 맥의 것처럼 보이지 않는다", async () => {
    const lost: Downloads = { kind: "ok", version: V, pubDate: "2030-01-01", rows: ROWS.slice(1), mac: { kind: "unavailable" } };
    const w = await dl(dlm("windows", lost));
    expect(cardOf(w, "macos")).toContain(COPY.releaseUnavailable);
    const m = await dl(dlm("mac", lost));
    expect(m.indexOf(COPY.releaseUnavailable)).toBeLessThan(m.indexOf('<ul class="os-items">'));
    expect(/<p class="meta num">[^<]*</.exec(m.slice(0, m.indexOf('<ul class="os-items">')))).toBeNull();
    expect(cardOf(m, "windows")).toContain(COPY.latestLine(V, "2030. 1. 1."));
  });

  it("페이지 안 id는 겹치지 않는다", async () => {
    for (const m of [dlm("phone"), dlm("windows"), dlm("mac", SPLIT), dlm("windows", SPLIT), dlm("unknown", { kind: "unavailable" })]) {
      const ids = [...(await dl(m)).matchAll(/ id="([^"]+)"/g)].map((x) => x[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
