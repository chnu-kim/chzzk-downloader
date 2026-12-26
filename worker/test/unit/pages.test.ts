// 문서 골격(htmlPage)·부품(ui.ts)·안내/결과/확인 페이지의 상태별 제목·본문(content.md §15.3, web.md §3·§6·§7·§8, 계약 §2.4).
// htmlPage는 authorizeUrl·publicOrigin만 읽어 설정은 두 줄이면 된다. 골격 검사는 helper 하나로 모든 페이지에 같은 단언을 건다.
import { describe, expect, it } from "vitest";
import type { Config } from "../../src/config";
import type { EntryContext } from "../../src/core/entry";
import { html, renderHtml } from "../../src/core/html";
import { assetPath } from "../../src/http/assets";
import { COPY } from "../../src/http/copy";
import { LEGAL } from "../../src/http/legal.generated";
import { FLASH_KINDS, type FlashKind } from "../../src/http/flash";
import { DOCS_SECTION_PAGES, FOOTER, htmlPage, type Shell, THEME_COLOR } from "../../src/http/layout";
import { busyPage, consentAfter, consentBlock, donePage, loginConfirmPage, termsPage, mailDraftHref, NEXT, noticePage, outdatedPage, rateLimitedPage, retryWait, serverErrorPage, termsEffective } from "../../src/http/pages";
import { SITE_CSS } from "../../src/http/site-css.generated";
import { csrfInput, dataTable, disclosure, errorSummary, field, linkButton, notice, postButton } from "../../src/http/ui";
import type { DoneView, TermsView } from "../../src/store/types";

const CONFIG = { authorizeUrl: "https://chzzk.example.invalid/authorize", publicOrigin: "https://worker.test" } as unknown as Config;
/** 이용약관 동의 화면 시행일(2027-02-01 KST) 전과 정각 */
const BEFORE = Date.UTC(2027, 0, 15);
const AFTER = Date.parse("2027-02-01T00:00:00+09:00");
const CH = "0".repeat(30) + "c3";
const CSRF = "C".repeat(43);
const view = (o: Partial<DoneView>): DoneView => ({ kind: "web", status: "denied", channelName: "합성채널", channelId: CH, inviteOwnerName: null, denyReason: null, ...o });
const DESKTOP: EntryContext = { kind: "desktop", os: "mac", inApp: null };
const KAKAO: EntryContext = { kind: "phone", os: null, inApp: "kakao" };

// ---- helper ----

/** SITE_CSS의 --bg(라이트·다크) 계산값. --bg는 ref 토큰을 가리킨다(한 단계) */
function bgOf(scheme: "light" | "dark"): string {
  const darkAt = SITE_CSS.indexOf("@media (prefers-color-scheme: dark)");
  const block = scheme === "light" ? SITE_CSS.slice(0, SITE_CSS.indexOf("/* [dark-media]")) : SITE_CSS.slice(darkAt, SITE_CSS.indexOf("/* [dark-theme]"));
  const name = /--bg: var\((--ref-[\w-]+)\);/.exec(block)?.[1];
  if (name === undefined) throw new Error(`--bg(${scheme})를 찾지 못했다`);
  const hex = new RegExp(`${name}: (#[0-9A-Fa-f]{6});`).exec(SITE_CSS)?.[1];
  if (hex === undefined) throw new Error(`${name}의 값을 찾지 못했다`);
  return hex;
}

const text = (r: Response) => r.text();
const mainOf = (t: string): string => /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
const countOf = (t: string, re: RegExp): number => (t.match(re) ?? []).length;
const h1Text = (t: string) => (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(t)?.[1] ?? "").replace(/<[^>]*>/g, "");

/** 모든 페이지가 지켜야 하는 골격 단언(web.md §3·§7.1·§8). 표 단언은 표가 있을 때만 건다 */
function expectSkeleton(t: string): void {
  expect(t.startsWith("<!doctype html><html lang=\"ko\">")).toBe(true);
  expect(t).toContain('<meta name="color-scheme" content="light dark">');
  // theme-color는 SITE_CSS --bg(라이트·다크)와 같다
  expect(t).toContain(`<meta name="theme-color" media="(prefers-color-scheme: light)" content="${bgOf("light")}">`);
  expect(t).toContain(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${bgOf("dark")}">`);
  // 스타일시트 한 개, 아이콘 링크 셋
  expect(countOf(t, /<link rel="stylesheet"/g)).toBe(1);
  expect(t).toContain(`<link rel="stylesheet" href="${assetPath("site.css")}">`);
  expect(t).toContain(`<link rel="icon" href="${assetPath("icon.svg")}" type="image/svg+xml">`);
  expect(t).toContain(`<link rel="icon" href="${assetPath("favicon.ico")}" sizes="32x32">`);
  expect(t).toContain(`<link rel="apple-touch-icon" href="${assetPath("apple-touch-icon.png")}">`);
  // 첫 a가 #main(skip link)이고 main#main이 있다
  expect(/<a\b[^>]*>/.exec(t)?.[0]).toBe(`<a class="skip" href="#main">`);
  // 머리글의 첫 자식이다: 포커스 때 머리글 띠 전체를 덮는 면이 되므로 머리글(position: relative)이 기준 상자다(skip-link-misaligned, 4회차)
  expect(t).toContain(`<header class="site-header"><a class="skip" href="#main">${COPY.skipLink}</a><div class="frame">`);
  expect(t).toContain(`>${COPY.skipLink}</a>`);
  expect(countOf(t, /<main id="main"/g)).toBe(1);
  // h1 정확히 하나
  expect(countOf(t, /<h1[ >]/g)).toBe(1);
  // main의 첫 자식은 알림 배너(section)·오류 요약·위치 줄 nav 0개 이상 → h1(ADR-0037). 띠 셸의 띠·틀 div와 상태 판 div는 걷어 내고 본다
  const inner = mainOf(t).replace(/^(?:<div class="(?:band[^"]*|frame[^"]*|status-card)">)+/, "");
  expect(/^<(section aria-label(?:ledby)?=|nav aria-label="현재 위치"|h1)/.test(inner)).toBe(true);
  // 헤더: 앱 아이콘 표지(꾸밈, 빈 alt) + 이름 링크 + 배지(ADR-0041 갱신, K1)
  expect(t).toMatch(new RegExp(`<a class="site-name" href="/"><img class="site-mark" src="/assets/icon\\.[0-9a-f]{16}\\.svg" alt="" width="24" height="24">${COPY.siteName}</a><span class="badge">${COPY.pill}</span>`));
  // 바닥글: 사이트에 마크업 하나(바이트 동일), 정책 셋·문의 메일 + 비공식 고지, mailto 하나, 저작권 줄·저장소 주소 없음
  const footer = /<footer[\s\S]*<\/footer>/.exec(t)?.[0] ?? "";
  expect(footer).toBe(renderHtml(FOOTER));
  for (const href of ["/terms", "/privacy", "/licenses"]) expect(footer).toContain(`href="${href}"`);
  expect(countOf(footer, /href="mailto:/g)).toBe(1);
  expect(footer).toContain(COPY.notice.unofficial);
  expect(footer).toContain(COPY.operatorLine);
  expect(footer).not.toContain("©");
  expect(t).not.toContain("github.com");
  // 금지: 스크립트·스타일·비활성·전환
  for (const bad of ["<script", "<style", "style=", " disabled", "transition"]) expect(t).not.toContain(bad);
  // 표가 있으면 모든 th에 scope, 모든 table에 caption, 가로 스크롤 영역에 tabindex·role
  for (const th of t.match(/<th\b[^>]*>/g) ?? []) expect(th).toMatch(/ scope="(?:col|row)"/);
  expect(countOf(t, /<caption/g)).toBe(countOf(t, /<table/g));
  for (const s of t.match(/<div class="scroll"[^>]*>/g) ?? []) {
    expect(s).toContain('tabindex="0"');
    expect(s).toContain('role="region"');
    expect(s).toContain("aria-labelledby=");
  }
  // 채움 버튼은 페이지당 하나 이하
  expect(countOf(t, /class="btn btn-primary/g)).toBeLessThanOrEqual(1);
}

describe("THEME_COLOR", () => {
  it("라이트·다크 값이 SITE_CSS의 --bg와 같다", () => {
    expect(THEME_COLOR.light).toBe(bgOf("light"));
    expect(THEME_COLOR.dark).toBe(bgOf("dark"));
  });

  it("[data-theme] 다크 블록의 --bg도 같다", () => {
    const block = SITE_CSS.slice(SITE_CSS.indexOf("/* [dark-theme]"), SITE_CSS.indexOf("/* [theme-scheme]"));
    const name = /--bg: var\((--ref-[\w-]+)\);/.exec(block)?.[1] ?? "";
    expect(new RegExp(`${name}: ${THEME_COLOR.dark};`).test(SITE_CSS)).toBe(true);
  });
});

describe("htmlPage 골격", () => {
  const page = (o: Parameters<typeof htmlPage>[4], status = 200, body = html`<h1>제목</h1><p>본문</p>`) => htmlPage(CONFIG, status, "제목", body, o);
  const SHELLS: readonly Shell[] = ["band", "docs", "status", "ui"];

  it("공통 단언: 셸 넷 × anon·auth·member", async () => {
    for (const shell of SHELLS) {
      for (const nav of [{ kind: "anon" }, { kind: "auth" }, { kind: "member", channelName: "이름", isAdmin: true }] as const) {
        expectSkeleton(await text(page({ shell, nav })));
      }
    }
  });

  it("셸: 넷 모두 main에 웹 읽기 척도 data-scale(ui-shell-scale). docs만 body.doc-shell과 문서 목록 nav(main 앞)", async () => {
    const at = async (shell: Shell, docsNav?: string) => text(page({ shell, nav: { kind: "auth" }, ...(docsNav === undefined ? {} : { docsNav: html`<nav class="docs-nav" aria-label="문서 목록" data-scale="reading">${docsNav}</nav>` }) }));
    expect(await at("band")).toContain('<main id="main" class="page-band" data-scale="reading">');
    expect(await at("status")).toContain('<main id="main" class="frame page-status" data-scale="reading">');
    expect(await at("docs")).toContain('<div class="frame doc-layout doc-solo"><main id="main" class="doc-main" data-scale="reading">');
    const ui = await at("ui");
    expect(ui).toContain('<main id="main" class="frame page-ui" data-scale="reading">');
    const docs = await at("docs", "목록");
    expect(docs).toContain('<body class="web doc-shell">');
    expect(docs).toContain(`<div class="frame doc-layout"><nav class="docs-nav" aria-label="문서 목록" data-scale="reading">목록</nav><main id="main"`);
    for (const shell of ["band", "status", "ui"] as const) expect(await at(shell)).toContain('<body class="web">');
  });

  it("<title>: 꼬리는 앱 이름, 400 이상은 오류 접두, error 옵션이 기본을 바꾼다, 랜딩 제목은 꼬리가 없다", async () => {
    expect(await text(page({ shell: "ui", nav: { kind: "auth" } }))).toContain(`<title>제목 · ${COPY.siteName}</title>`);
    expect(await text(page({ shell: "ui", nav: { kind: "auth" } }, 404))).toContain(`<title>${COPY.errorTitlePrefix}제목 · ${COPY.siteName}</title>`);
    expect(await text(page({ shell: "ui", nav: { kind: "auth" }, error: true }))).toContain(`<title>${COPY.errorTitlePrefix}제목 · `);
    expect(await text(page({ shell: "ui", nav: { kind: "auth" }, error: false }, 400))).toContain(`<title>제목 · ${COPY.siteName}</title>`);
    const landing = await text(htmlPage(CONFIG, 200, COPY.siteTitle, html`<h1>x</h1>`, { shell: "band", nav: { kind: "anon" } }));
    expect(landing).toContain(`<title>${COPY.siteTitle}</title>`);
  });

  it("nav(ADR-0041): anon은 설치 파일·문서·내 계정, auth는 메뉴 줄 없음, member는 셋 + 채널 이름(링크 아님, [관리] 없음)", async () => {
    const nav = async (n: Parameters<typeof page>[0]["nav"], path?: string) =>
      /<nav class="site-nav" [^>]*>([\s\S]*?)<\/nav>/.exec(await text(page({ shell: "ui", nav: n, ...(path === undefined ? {} : { path }) })))?.[1] ?? "";
    const items = `<a href="/download">${COPY.downloadsTitle}</a><a href="/docs">${COPY.docsTitle}</a><a href="/me">${COPY.accountTitle}</a>`;
    expect(await nav({ kind: "anon" })).toBe(items);
    // 로그인 흐름(auth)에는 메뉴 줄 자체가 없다(사이트 개편 4회차, status-header-nav-inconsistent)
    expect(await text(page({ shell: "ui", nav: { kind: "auth" } }))).not.toContain('class="site-nav"');
    // 채널 이름은 nav 밖 문단이다(링크 목록에 링크 아닌 글자를 섞지 않는다)
    expect(await nav({ kind: "member", channelName: "<이름>", isAdmin: true })).toBe(items);
    expect(await text(page({ shell: "ui", nav: { kind: "member", channelName: "<이름>", isAdmin: true } }))).toContain(`<p class="site-user" title="&lt;이름&gt;"><span class="sr-only">${COPY.signedInLabel}</span>&lt;이름&gt;</p><nav class="site-nav"`);
    expect(await nav({ kind: "member", channelName: "이름", isAdmin: false })).not.toContain("/admin");
    expect(await text(page({ shell: "ui", nav: { kind: "anon" } }))).toContain(`<nav class="site-nav" aria-label="${COPY.siteNav}">`);
  });

  it("nav aria-current: 주소가 같으면 page, 그 절 안의 하위 쪽이면 true(문서 장에서 [문서]가 현재 절로 보인다, nav-section-current)", async () => {
    const nav = async (path: string) => /<nav class="site-nav" [^>]*>([\s\S]*?)<\/nav>/.exec(await text(page({ shell: "ui", nav: { kind: "anon" }, path })))?.[1] ?? "";
    expect(await nav("/docs")).toContain(`<a href="/docs" aria-current="page">${COPY.docsTitle}</a>`);
    expect(countOf(await nav("/docs"), /aria-current/g)).toBe(1);
    expect(await nav("/docs/install")).toContain(`<a href="/docs" aria-current="true">${COPY.docsTitle}</a>`);
    expect(countOf(await nav("/docs/install"), /aria-current/g)).toBe(1);
    // 정책·라이선스는 위치 줄 첫 칸이 [문서]라 머리글 [문서]가 현재 절이다(docs-header-current-missing, 원천 DOCS_SECTION_PAGES)
    for (const path of DOCS_SECTION_PAGES) {
      expect(await nav(path)).toContain(`<a href="/docs" aria-current="true">${COPY.docsTitle}</a>`);
      expect(countOf(await nav(path), /aria-current/g)).toBe(1);
    }
    expect(await nav("/help")).toContain(`<a href="/docs" aria-current="true">`);
    expect(await nav("/me")).toContain(`<a href="/me" aria-current="page">`);
    expect(await nav("/")).not.toContain("aria-current");
  });

  it("바닥글은 셸·nav·경로와 무관하게 바이트까지 같다", async () => {
    const footers = new Set<string>();
    for (const shell of SHELLS) {
      for (const nav of [{ kind: "anon" }, { kind: "auth" }] as const) {
        const t = await text(page({ shell, nav, path: "/docs" }));
        footers.add(/<footer[\s\S]*<\/footer>/.exec(t)?.[0] ?? "");
      }
    }
    expect(footers.size).toBe(1);
  });

  it("색인: index 옵션이 있을 때만 robots 헤더가 없다", async () => {
    expect(page({ shell: "ui", nav: { kind: "auth" } }).headers.get("X-Robots-Tag")).toBe("noindex");
    expect(page({ shell: "docs", nav: { kind: "auth" }, index: false }).headers.get("X-Robots-Tag")).toBe("noindex");
    expect(page({ shell: "docs", nav: { kind: "auth" }, index: true }).headers.get("X-Robots-Tag")).toBeNull();
  });

  it("OG(ADR-0042): 색인 + 요지 + 경로가 있을 때만 description·og:*, og:title은 페이지 제목, og:url은 정규 경로. 그 밖은 0개", async () => {
    const on = await text(page({ shell: "docs", nav: { kind: "anon" }, index: true, og: "요지 한 줄.", path: "/docs/install" }));
    for (const want of [
      '<meta name="description" content="요지 한 줄.">',
      `<meta property="og:title" content="제목 · ${COPY.siteName}">`,
      '<meta property="og:type" content="website">',
      '<meta property="og:url" content="https://worker.test/docs/install">',
      '<meta property="og:description" content="요지 한 줄.">',
      `<meta property="og:image" content="https://worker.test${assetPath("og.png")}">`,
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      `<meta property="og:image:alt" content="${COPY.siteTitle}">`,
    ]) expect(on).toContain(want);
    const landing = await text(htmlPage(CONFIG, 200, COPY.siteTitle, html`<h1>x</h1>`, { shell: "band", nav: { kind: "anon" }, index: true, og: COPY.ogDescription, path: "/" }));
    expect(landing).toContain(`<meta property="og:title" content="${COPY.siteTitle}">`);
    expect(landing).toContain('<meta property="og:url" content="https://worker.test/">');
    for (const off of [
      page({ shell: "docs", nav: { kind: "anon" }, index: true, path: "/docs" }),
      page({ shell: "docs", nav: { kind: "anon" }, og: "요지.", path: "/docs" }),
      page({ shell: "docs", nav: { kind: "anon" }, index: true, og: "요지." }),
      page({ shell: "status", nav: { kind: "anon" }, index: true, og: "요지.", path: "/x" }, 404),
    ]) {
      const t = await text(off);
      expect(t).not.toContain("og:");
      expect(t).not.toContain('name="description"');
    }
  });

  it("headers 옵션은 덮지 않고 더한다(Set-Cookie 여럿)", () => {
    const res = page({ shell: "ui", nav: { kind: "auth" }, headers: [["Set-Cookie", "a=1"], ["Set-Cookie", "b=2"], ["X-Test", "1"]] });
    expect(res.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
    expect(res.headers.get("X-Test")).toBe("1");
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("Content-Security-Policy")).toContain("form-action 'self' https://chzzk.example.invalid");
  });

  it("loopbackFormAction은 CSP form-action에 루프백 출처를 더한다", () => {
    expect(page({ shell: "ui", nav: { kind: "auth" } }).headers.get("Content-Security-Policy")).not.toContain("127.0.0.1");
    expect(page({ shell: "ui", nav: { kind: "auth" }, loopbackFormAction: true }).headers.get("Content-Security-Policy")).toContain("http://127.0.0.1:*");
  });

  it("flash: main의 첫 자식 배너 하나, 종류별 문구, 없으면 배너가 없다", async () => {
    const want: Record<FlashKind, string> = {
      loggedIn: COPY.doneOk.title,
      alreadyDone: COPY.alreadyDone,
      sessionGone: COPY.sessionGone,
      delegationLeft: COPY.delegationLeft,
      inviteOwn: COPY.inviteOwn,
      inviteFull: COPY.inviteFull,
      inviteGone: COPY.inviteGone,
      alreadyEditor: COPY.alreadyEditor,
      inviteCancelled: COPY.inviteCancelled,
      autoAllowSaved: COPY.autoAllowSaved,
      sessionRevoked: COPY.sessionRevoked,
      selfRevoked: COPY.selfRevoked,
      loggedOut: COPY.loggedOut,
      selfErased: COPY.selfErased,
      eraseRetry: COPY.eraseRetry,
      channelAllowed: COPY.channelAllowed,
      channelDisallowed: COPY.channelDisallowed,
      eraseDone: COPY.eraseDone,
      deniedAllowed: COPY.deniedAllowed,
      deniedCleared: COPY.deniedCleared,
    };
    for (const kind of FLASH_KINDS) {
      const t = await text(page({ shell: "ui", nav: { kind: "auth" }, flash: kind }));
      expectSkeleton(t);
      const main = mainOf(t);
      // 제목 없는 알림 띠의 랜드마크 이름은 짧은 영역 이름이다(본문 전체가 아니다)
      expect(main.startsWith(`<section aria-label="${COPY.flashRegion}"><div class="notice notice-banner`)).toBe(true);
      expect(main).toContain(`<p>${want[kind]}</p>`);
      expect(countOf(t, /notice-banner/g)).toBe(1);
      // 배너 뒤에 h1
      expect(main.indexOf("<h1")).toBeGreaterThan(main.indexOf("</section>"));
    }
    expect(await text(page({ shell: "ui", nav: { kind: "auth" }, flash: null }))).not.toContain("notice-banner");
  });
});

/** 상태 판 안 다음 할 일 링크 목록(ul.status-links)의 [이름, 주소] */
const statusLinks = (t: string): [string, string][] =>
  [...(/<ul class="status-links">([\s\S]*?)<\/ul>/.exec(t)?.[1] ?? "").matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((m) => [m[2] ?? "", m[1] ?? ""]);
const MAIL = `<p class="status-contact">${COPY.contactMail} <a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a></p>`;
const HOME_LINK: [string, string] = [COPY.home, "/"];

describe("noticePage", () => {
  it("상태 판: h1은 상태별 제목, 본문은 왜 → 다음 할 일, 링크는 상황별 + [처음으로], 끝은 문의 메일, 4xx 제목에는 오류 접두", async () => {
    const res = noticePage(CONFIG, 404, COPY.linkGone.title, COPY.linkGone.body, { nav: { kind: "auth" }, next: COPY.appRetry.body, links: [NEXT.appLogin] });
    expect(res.status).toBe(404);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const t = await res.text();
    expectSkeleton(t);
    expect(h1Text(t)).toBe("로그인 주소 만료");
    expect(t).toContain(`<p>${COPY.linkGone.body}</p><p>${COPY.appRetry.body}</p>`);
    expect(t).toContain("<title>오류: 로그인 주소 만료 · VOD 클립 다운로더</title>");
    expect(statusLinks(t)).toEqual([[COPY.loginGuide, "/docs/start#login"], HOME_LINK]);
    // 문의 메일 줄이 판의 마지막이다(WCAG 3.2.6)
    expect(mainOf(t)).toContain(`${MAIL}</div>`);
    expect(t.indexOf('<ul class="status-links">')).toBeLessThan(t.indexOf(MAIL));
  });

  it("아이콘: 4xx는 triangle-alert(warning), 5xx는 circle-x(danger), 200인 옛 앱 안내도 triangle-alert, icon info는 정보 표시", async () => {
    const TRIANGLE = "m21.73 18-8-14";
    const CIRCLE_X = "m15 9-6 6";
    const w = await noticePage(CONFIG, 403, "t", null, { nav: { kind: "auth" } }).text();
    expect(w).toContain('class="status status-warning"');
    expect(w).toContain(TRIANGLE);
    expect(w).not.toContain(CIRCLE_X);
    const d = await noticePage(CONFIG, 503, "t", null, { nav: { kind: "auth" } }).text();
    expect(d).toContain('class="status status-danger"');
    expect(d).toContain(CIRCLE_X);
    const old = await outdatedPage(CONFIG).text();
    expect(old).toContain('class="status status-warning"');
    expect(old).toContain(TRIANGLE);
    const info = await noticePage(CONFIG, 200, "t", null, { nav: { kind: "auth" }, icon: "info" }).text();
    expect(info).toContain('class="status status-muted"');
    expect(info).not.toContain(TRIANGLE);
  });

  it("본문이 없으면 문단을 만들지 않고(문의 줄뿐), 200이면 오류 접두를 붙이지 않는다", async () => {
    const bare = await noticePage(CONFIG, 403, COPY.adminOnly.title, null, { nav: { kind: "auth" } }).text();
    expect(h1Text(bare)).toBe("관리자 전용 페이지");
    expect(mainOf(bare).match(/<p[ >]/g)).toHaveLength(1);
    const ok = await noticePage(CONFIG, 200, "안내", "본문.", { nav: { kind: "auth" } }).text();
    expect(ok).toContain("<title>안내 · VOD 클립 다운로더</title>");
  });

  it("nav auth는 메뉴가 없고(로그인 링크 없음), back은 링크 맨 앞, nav·headers 옵션을 바꿀 수 있다", async () => {
    const def = await noticePage(CONFIG, 403, "t", null, { nav: { kind: "auth" } }).text();
    expect(def).not.toContain('class="site-nav"');
    expect(def).not.toContain("/#start");
    expect(def).not.toContain('href="/admin"');
    expect(statusLinks(def)).toEqual([HOME_LINK]);
    const back = await noticePage(CONFIG, 403, COPY.badRequest.title, COPY.badRequest.body, { nav: { kind: "auth" }, back: NEXT.admin, links: [NEXT.help] }).text();
    expect(statusLinks(back)).toEqual([[COPY.reloadAdmin, "/admin"], [COPY.helpTitle, "/help"], HOME_LINK]);
    const member = await noticePage(CONFIG, 403, "t", null, { nav: { kind: "member", channelName: "이름", isAdmin: true } }).text();
    // member nav는 공개 넷 + 채널 이름이다(관리 링크는 /me 본문이 맡는다, ADR-0041·0043)
    expect(member).toContain(`<p class="site-user" title="이름"><span class="sr-only">${COPY.signedInLabel}</span>이름</p>`);
    expect(member).toContain('href="/me"');
    const h = noticePage(CONFIG, 429, "t", null, { nav: { kind: "anon" }, headers: { "Retry-After": "30" } });
    expect(h.headers.get("Retry-After")).toBe("30");
  });

  it("NEXT 표: 앵커는 문서·도움말의 영구 id(spec-ia §4.2), 도움말 링크 이름은 생성 모듈의 절 제목이다", () => {
    expect(NEXT.appLogin.href).toBe("/docs/start#login");
    expect(NEXT.update.href).toBe("/docs/install#update");
    expect(NEXT.editors.href).toBe("/docs/editors");
    expect(NEXT.loginDenied.href).toBe("/help#login-denied");
    // 로그인을 마치지 못한 앱 흐름은 브라우저가 이미 열렸으므로 브라우저 도움말이 아니라 문제 보고 절이다
    expect(NEXT.report.href).toBe("/help#report");
    expect(NEXT.install.href).toBe("/download");
    for (const l of [NEXT.loginDenied, NEXT.report]) expect(l.label.startsWith(`${COPY.helpTitle}: `)).toBe(true);
    // 링크 이름은 서로 겹치지 않는다(같은 이름이 다른 곳으로 가지 않게, WCAG 2.4.4)
    const labels = Object.values(NEXT).map((l) => l.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe("오류·대기 페이지", () => {
  it("retryWait: 1분 미만은 초(올림, 최소 1), 그 위는 분(올림)", () => {
    expect(retryWait(0)).toBe("1초");
    expect(retryWait(30)).toBe("30초");
    expect(retryWait(59.2)).toBe("60초");
    expect(retryWait(60)).toBe("1분");
    expect(retryWait(61)).toBe("2분");
    expect(retryWait(600)).toBe("10분");
  });

  it("rateLimitedPage: 429, 이유 → 기다릴 시간(숫자), 문제 보고 링크, Retry-After 헤더, 공개 머리글", async () => {
    const res = rateLimitedPage(CONFIG, 90);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("90");
    const t = await res.text();
    expectSkeleton(t);
    expect(h1Text(t)).toBe(COPY.rateLimited.title);
    expect(t).toContain(`<p>${COPY.rateLimited.body}</p><p>${COPY.retryIn("2분")}</p>`);
    expect(statusLinks(t)).toEqual([[NEXT.report.label, NEXT.report.href], HOME_LINK]);
    expect(t).toContain('class="site-nav"');
  });

  it("busyPage: 503, 기다릴 시간을 모른다", async () => {
    const res = busyPage(CONFIG);
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBeNull();
    expect(await res.text()).toContain(`<p>${COPY.retryLater.body}</p>`);
  });

  it("serverErrorPage: 500, 상태 코드 숫자 없음, [도움말] + [처음으로] + 문의 메일", async () => {
    const res = serverErrorPage(CONFIG);
    expect(res.status).toBe(500);
    const t = await res.text();
    expectSkeleton(t);
    expect(h1Text(t)).toBe(COPY.serverError.title);
    expect(t).toContain('class="status status-danger"');
    expect(mainOf(t)).not.toContain("500");
    expect(statusLinks(t)).toEqual([[COPY.helpTitle, "/help"], HOME_LINK]);
    expect(t).toContain(MAIL);
  });

  it("outdatedPage(S13): 200, 채움 lg [설치 파일 다운로드] 하나(/download), [업데이트 방법] 링크", async () => {
    const res = outdatedPage(CONFIG);
    expect(res.status).toBe(200);
    const t = await res.text();
    expectSkeleton(t);
    expect(t).toContain("<title>앱 업데이트 필요 · VOD 클립 다운로더</title>");
    expect(t).toContain(`<a class="btn btn-primary btn-lg" href="/download">${COPY.getInstaller}</a>`);
    expect(countOf(t, /btn-primary/g)).toBe(1);
    expect(statusLinks(t)).toEqual([[COPY.updateGuide, "/docs/install#update"], HOME_LINK]);
  });
});

describe("donePage", () => {
  it("실패: 웹 흐름은 webBody + [다시 로그인](테두리, /me) + [도움말], 앱 흐름·흐름 모름은 이유 → 앱으로 돌아가기 + [로그인 방법]·[도움말: 문제를 보고할 때], 제목에 오류 접두(200이어도)", async () => {
    const web = await donePage(CONFIG, "failed", view({ kind: "web", status: "failed" }), null, DESKTOP).text();
    expectSkeleton(web);
    expect(h1Text(web)).toBe("로그인 실패");
    expect(web).toContain(`<p>${COPY.doneFailed.webBody}</p>`);
    expect(web).toContain(`<a class="btn btn-lg" href="/me">${COPY.relogin}</a>`);
    expect(web).not.toContain(COPY.appRetry.body);
    expect(statusLinks(web)).toEqual([[COPY.helpTitle, "/help"], HOME_LINK]);
    expect(web).toContain("<title>오류: 로그인 실패 · VOD 클립 다운로더</title>");
    const app = await donePage(CONFIG, "failed", view({ kind: "app", status: "failed" }), null, DESKTOP).text();
    expect(app).toContain(`<p>${COPY.doneFailed.body}</p><p>${COPY.appRetry.body}</p>`);
    expect(app).not.toContain(COPY.doneFailed.webBody);
    expect(app).not.toContain(COPY.relogin);
    expect(statusLinks(app)).toEqual([[COPY.loginGuide, "/docs/start#login"], [NEXT.report.label, "/help#report"], HOME_LINK]);
    // 흐름 종류를 모르면(흐름 만료 뒤 새로고침 등) 앱·웹 두 길을 함께: 앱으로 돌아가기 + [다시 로그인](사이트 개편 5회차)
    const unknown = await donePage(CONFIG, "failed", null, null, DESKTOP).text();
    expect(unknown).toContain(`<p>${COPY.doneFailed.body}</p><p>${COPY.unknownRetry.body}</p>`);
    expect(unknown).toContain(`<a class="btn btn-lg" href="/me">${COPY.relogin}</a>`);
    expect(statusLinks(unknown)).toEqual([[COPY.loginGuide, "/docs/start#login"], [NEXT.report.label, "/help#report"], HOME_LINK]);
    // 결과 페이지의 채움 버튼은 0개다
    expect(countOf(web, /btn-primary/g)).toBe(0);
  });

  it("인앱 보충 알림은 실패 × 카카오톡에만, 라이브 영역이 아니다", async () => {
    const hint = (c: DoneView | null, r: "failed" | "denied" | "cancelled" | "ok", e: EntryContext) => donePage(CONFIG, r, c, null, e).text();
    const k = await hint(view({ status: "failed" }), "failed", KAKAO);
    expect(k).toContain(COPY.inAppHint);
    expect(k).toContain("tone-info");
    expect(k).not.toContain('role="status"');
    expect(await hint(null, "failed", KAKAO)).toContain(COPY.inAppHint);
    expect(await hint(view({ status: "failed" }), "failed", DESKTOP)).not.toContain(COPY.inAppHint);
    for (const r of ["denied", "cancelled", "ok"] as const) {
      expect(await hint(view({ status: r }), r, KAKAO)).not.toContain(COPY.inAppHint);
    }
  });

  it("거부 이유별 문구: 상한은 한국 시간 자정 안내, 차단은 막힌 채널 안내, 이유가 없거나 옛 DO(필드 없음)면 지금 문구(allowlist-open.md §5.3)", async () => {
    const limit = await donePage(CONFIG, "denied", view({ denyReason: "daily_limit" }), null, DESKTOP).text();
    expect(h1Text(limit)).toBe(COPY.doneDenied.dailyLimit.title);
    expect(limit).toContain(COPY.doneDenied.dailyLimit.body);
    expect(limit).toContain(COPY.doneDenied.dailyLimit.wait);
    expect(limit).toContain(`<span class="mono num">${CH}</span>`);
    const blocked = await donePage(CONFIG, "denied", view({ denyReason: "blocked" }), null, DESKTOP).text();
    expect(h1Text(blocked)).toBe(COPY.doneDenied.blocked.title);
    expect(blocked).toContain(COPY.doneDenied.blocked.body);
    expect(blocked).not.toContain(COPY.doneDenied.dailyLimit.wait);
    for (const v of [view({ denyReason: null }), { ...view({}), denyReason: undefined } as unknown as DoneView, view({ denyReason: "future" as never })]) {
      const t = await donePage(CONFIG, "denied", v, null, DESKTOP).text();
      expect(h1Text(t)).toBe(COPY.doneDenied.title);
      expect(t).toContain(COPY.doneDenied.mail);
    }
    // 초대 줄은 이유마다 다르고, [초대 취소]는 이유와 상관없이 붙는다
    for (const [reason, line] of [["daily_limit", COPY.doneDenied.inviteDaily("주인")], ["blocked", COPY.doneDenied.inviteBlocked("주인")]] as const) {
      const t = await donePage(CONFIG, "denied", view({ denyReason: reason, inviteOwnerName: "주인" }), null, DESKTOP).text();
      expect(t).toContain(line);
      expect(t).not.toContain(COPY.doneDenied.invite("주인"));
      expect(t).toContain(`action="/auth/claim/cancel"`);
    }
  });

  it("거부 판마다 자동화된 결정 고지 한 줄 + 처리방침 #automated 링크, 다시 검토를 요청할 메일(채운 메일 버튼)이 할 일 바로 아래에 있다(개인정보 보호법 제37조의2)", async () => {
    for (const reason of [null, "daily_limit", "blocked"] as const) {
      const t = await donePage(CONFIG, "denied", view({ denyReason: reason }), null, DESKTOP).text();
      const main = mainOf(t);
      expect(main).toContain(`<p class="meta">${COPY.doneDenied.auto} <a href="/privacy#automated">${COPY.privacyTitle}: ${COPY.doneDenied.autoLink}</a></p>`);
      // 주 동작: 할 일 목록 → 채운 허가 요청 메일 → 자동 결정 고지 → 아래 [도움말] 링크(erase-denied-mail-not-prefilled, 4회차)
      const draft = main.indexOf(`mailto:${COPY.contactEmail}?subject=${encodeURIComponent(COPY.mailDraft.accessSubject)}`);
      expect(draft, String(reason)).toBeGreaterThan(main.indexOf(COPY.doneDenied.todoTitle));
      expect(draft, String(reason)).toBeLessThan(main.indexOf(COPY.doneDenied.auto));
    }
    // 처리방침에 그 절이 있다
    expect(LEGAL.find((l) => l.slug === "privacy")?.blocks.some((b) => b.t === "h3" && b.id === "automated")).toBe(true);
  });

  it("채운 메일 주소: 제목과 ‘이름: 값’ 줄(CRLF)을 퍼센트 인코딩하고, 값이 없는 줄은 이름만 남겨 채워 보내게 한다(RFC 6068, 사이트 개편 5회차)", () => {
    const href = mailDraftHref("제목 A&B", [["채널 이름", "합성 채널"], ["채널 ID", null], ["확인 값", "AB12CD34"]]);
    const u = new URL(href);
    expect(u.protocol).toBe("mailto:");
    expect(u.pathname).toBe(COPY.contactEmail);
    expect(u.searchParams.get("subject")).toBe("제목 A&B");
    expect(u.searchParams.get("body")).toBe("채널 이름: 합성 채널\r\n채널 ID: \r\n확인 값: AB12CD34\r\n");
    expect(href).not.toContain("+");
  });

  it("거부 판의 지우기 메일은 채널 이름·채널 ID·확인 값을 채운다", async () => {
    const t = await donePage(CONFIG, "denied", view({ eraseCode: { code: "AB12CD34", validUntil: Date.UTC(2030, 0, 2) } }), null, DESKTOP).text();
    const href = mailDraftHref(COPY.mailDraft.eraseSubject, [[COPY.mailDraft.channelName, "합성채널"], [COPY.channelIdLabel, CH], [COPY.meDelete.codeLabel, "AB12CD34"]]);
    expect(t).toContain(`<a class="btn btn-lg" href="${href.replaceAll("&", "&amp;")}">${COPY.mailDraft.eraseButton}</a>`);
  });

  it("consentBlock의 약관 동의 문장은 지금 약관 시행일(원천 terms.md)을 적는다", () => {
    const iso = LEGAL.find((l) => l.slug === "terms")?.terms?.previous ?? "";
    const [y, m, d] = iso.split("-").map(Number);
    expect(termsEffective(BEFORE)).toBe(`${y}. ${m}. ${d}.`);
    // 문장 속 ‘이용약관’이 약관 링크다(버튼과 문장 사이에 링크 묶음을 두지 않는다)
    expect(renderHtml(consentBlock(BEFORE))).toContain(COPY.landing.consent.terms(termsEffective(BEFORE)).replace(COPY.termsTitle, `<a href="/terms">${COPY.termsTitle}</a>`));
  });

  it("거부: 요약 dl(채널·채널 ID) → 본문 → 다음 행동 → [도움말: 로그인이 거부될 때]. 흐름이 없으면 요약이 없다", async () => {
    const t = await donePage(CONFIG, "denied", view({}), null, DESKTOP).text();
    expectSkeleton(t);
    expect(h1Text(t)).toBe("로그인 거부");
    expect(t).toContain(`<dl class="summary"><dt>${COPY.channelLabel}</dt><dd>합성채널</dd><dt>${COPY.channelIdLabel}</dt><dd><span class="mono num">${CH}</span></dd></dl>`);
    expect(t.indexOf(COPY.doneDenied.body)).toBeGreaterThan(t.indexOf("</dl>"));
    expect(t.indexOf(COPY.doneDenied.mail)).toBeGreaterThan(t.indexOf(COPY.doneDenied.body));
    expect(t).toContain("status-danger");
    expect(statusLinks(t)).toEqual([[NEXT.loginDenied.label, "/help#login-denied"], HOME_LINK]);
    const bare = await donePage(CONFIG, "denied", null, null, DESKTOP).text();
    expect(bare).not.toContain('<dl class="summary">');
    expect(bare).toContain(COPY.doneDenied.mail);
    // 채널 이름은 이스케이프된다
    const xss = await donePage(CONFIG, "denied", view({ channelName: "<b>x</b>" }), null, DESKTOP).text();
    expect(xss).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(xss).not.toContain("<b>");
  });

  it("거부 + 초대: 이유 → 초대 줄(이유별) → 할 일, 다른 채널로 로그인했을 때의 순서 바로 아래에 [초대 취소](테두리 lg 폼). 주인 이름이 없으면 줄도 폼도 없다", async () => {
    const t = await donePage(CONFIG, "denied", view({ inviteOwnerName: "합성주인" }), null, DESKTOP).text();
    const line = COPY.doneDenied.invite("합성주인");
    const w = COPY.doneDenied.wrongAccount;
    expect(t).toContain(`<p>${COPY.doneDenied.body}</p><p>${line}</p>`);
    expect(t.indexOf(line)).toBeLessThan(t.indexOf(COPY.doneDenied.todoTitle));
    // 초대로 들어왔으면 ‘다른 계정으로’ 줄은 할 일에 없다(순서는 아래 묶음이 말한다)
    expect(t).not.toContain(COPY.doneDenied.otherAccount);
    expect(t).toContain(`<h2>${w.title}</h2><ol class="steps"><li>${w.cancel}</li><li>${w.logout}</li><li>${w.reopen}</li></ol><form class="actions" method="post" action="/auth/claim/cancel"><button type="submit" class="btn btn-lg">${COPY.cancelInvite}</button></form>`);
    // 이유별 초대 줄
    expect(await donePage(CONFIG, "denied", view({ inviteOwnerName: "합성주인", denyReason: "daily_limit" }), null, DESKTOP).text()).toContain(COPY.doneDenied.inviteDaily("합성주인"));
    expect(await donePage(CONFIG, "denied", view({ inviteOwnerName: "합성주인", denyReason: "blocked" }), null, DESKTOP).text()).toContain(COPY.doneDenied.inviteBlocked("합성주인"));
    // 허가 뒤에도 다시 로그인해야 하므로 "바로 받을 수 있다"고 약속하지 않는다
    expect(line).not.toContain("바로");
    const none = await donePage(CONFIG, "denied", view({}), null, DESKTOP).text();
    expect(none).not.toContain(COPY.doneDenied.wrongAccount.title);
    expect(none).toContain(COPY.doneDenied.otherAccount);
    expect(none).not.toContain("/auth/claim/cancel");
    // 옛 DO의 응답(필드 없음)도 줄이 없다
    const old = { kind: "web", status: "denied", channelName: "x", channelId: CH } as unknown as DoneView;
    expect(await donePage(CONFIG, "denied", old, null, DESKTOP).text()).not.toContain(COPY.doneDenied.wrongAccount.title);
    const xss = await donePage(CONFIG, "denied", view({ inviteOwnerName: "<i>x</i>" }), null, DESKTOP).text();
    expect(xss).toContain("&lt;i&gt;x&lt;/i&gt;");
  });

  it("취소: 두 흐름 모두 무슨 일이 있었는지가 첫 문장, 웹은 [다시 로그인], 앱·모름은 앱으로 돌아가기 + [로그인 방법]. 성공: 앱은 돌아가라는 문장만, 웹은 [내 계정]. 오류 접두 없음", async () => {
    const web = await donePage(CONFIG, "cancelled", view({ status: "cancelled" }), null, DESKTOP).text();
    expectSkeleton(web);
    expect(h1Text(web)).toBe("로그인 취소");
    expect(web).toContain(`<p>${COPY.doneCancelled.body}</p>`);
    expect(web).toContain(`href="/me">${COPY.relogin}</a>`);
    expect(statusLinks(web)).toEqual([HOME_LINK]);
    const app = await donePage(CONFIG, "cancelled", view({ kind: "app", status: "cancelled" }), null, DESKTOP).text();
    expect(app).toContain(`<p>${COPY.doneCancelled.body}</p><p>${COPY.appRetry.body}</p>`);
    expect(app).not.toContain(COPY.relogin);
    expect(statusLinks(app)).toEqual([[COPY.loginGuide, "/docs/start#login"], HOME_LINK]);
    const unknown = await donePage(CONFIG, "cancelled", null, null, DESKTOP).text();
    expect(unknown).toContain(`<p>${COPY.doneCancelled.body}</p><p>${COPY.unknownRetry.body}</p>`);
    expect(unknown).toContain(`href="/me">${COPY.relogin}</a>`);
    expect(statusLinks(unknown)).toEqual([[COPY.loginGuide, "/docs/start#login"], HOME_LINK]);
    const ok = await donePage(CONFIG, "ok", null, null, DESKTOP).text();
    expectSkeleton(ok);
    expect(h1Text(ok)).toBe("로그인 완료");
    // 앱 흐름: 앱으로 돌아가라는 문장 하나(웹 로그인은 따로라 내 기기로 보내지 않는다) + 문의 줄
    expect(mainOf(ok)).toContain(`<p>${COPY.doneOk.body}</p>`);
    expect(mainOf(ok).match(/<p[ >]/g)).toHaveLength(2);
    expect(statusLinks(ok)).toEqual([HOME_LINK]);
    const okWeb = await donePage(CONFIG, "ok", view({ status: "ok" }), null, DESKTOP).text();
    expect(okWeb).toContain(`<p>${COPY.doneOk.webBody}</p>`);
    expect(statusLinks(okWeb)).toEqual([[COPY.accountTitle, "/me"], HOME_LINK]);
    for (const t of [web, app, ok, okWeb]) {
      expect(t).not.toContain("오류:");
      expect(t).not.toContain("/#start");
    }
  });

  it("흐름 쿠키 지우기는 Set-Cookie로 나가고 noindex다", () => {
    const res = donePage(CONFIG, "denied", null, "cdl_f=; Max-Age=0", DESKTOP);
    expect(res.headers.getSetCookie()).toEqual(["cdl_f=; Max-Age=0"]);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
  });
});

describe("이용약관 동의 화면(ADR-0802)", () => {
  const v = (o: Partial<TermsView> = {}): TermsView => ({ flowId: "f".repeat(22), channelName: "합성채널", kind: "new", inviteOwnerName: null, erase: null, ...o });

  it("시행 뒤: 로그인 전 화면에는 ‘동의한 것으로 봅니다’가 없고 시행일은 새 판이다", () => {
    expect(renderHtml(consentBlock(AFTER))).not.toContain("/terms");
    expect(termsEffective(AFTER - 1)).toBe("2026. 12. 24.");
    expect(termsEffective(AFTER)).toBe("2027. 2. 1.");
  });

  it("새 채널: 채널 한 줄 → [필수] 체크 둘 → 버튼 둘(채움 하나), 흐름·판 숨은 칸, 루프백 CSP, 지우기 줄 없음", async () => {
    const res = termsPage(CONFIG, v({ channelName: "<b>이름" }), AFTER);
    expect(res.headers.get("Content-Security-Policy")).toContain("http://127.0.0.1:*");
    const t = await res.text();
    expectSkeleton(t);
    expect(t).toContain("&lt;b&gt;이름");
    expect(t).toContain('name="flow" value="ffffffffffffffffffffff"');
    expect(t).toContain('name="version" value="2027-02-01"');
    expect(countOf(t, /btn btn-primary/g)).toBe(1);
    expect(t.indexOf("[필수] 만 14세 이상입니다")).toBeLessThan(t.indexOf('value="agree"'));
    expect(t.indexOf('value="agree"')).toBeLessThan(t.indexOf('value="decline"'));
    expect(countOf(t, /<input type="checkbox"[^>]* required>/g)).toBe(2);
    expect(t).not.toContain(" checked");
    expect(t).toContain('value="decline" formnovalidate');
    expect(t).toContain('href="/terms" target="_blank" rel="noopener"');
    expect(t).not.toContain("<details");
  });

  it("기록 없는 기존 채널·다시 동의·초대는 문장이 다르고, 확인 값은 접힌 줄에 있다", async () => {
    const first = await termsPage(CONFIG, v({ kind: "first", erase: { channelId: CH, code: { code: "AB12CD34", validUntil: AFTER } } }), AFTER).text();
    expect(first).toContain(COPY.termsPage.lead.first("합성채널"));
    expect(first).toMatch(/<details[\s\S]*AB12CD34[\s\S]*<\/details>/);
    const again = await termsPage(CONFIG, v({ kind: "again", inviteOwnerName: "합성주인" }), AFTER).text();
    expect(again).toContain(LEGAL.find((l) => l.slug === "terms")?.terms?.change);
    expect(again).toContain('href="/terms#history"');
    expect(again).toContain(COPY.termsPage.invite("합성주인"));
  });

  it("동의하지 않은 완료 판은 치지직에서 취소했다고 말하지 않는다", async () => {
    const t = await donePage(CONFIG, "cancelled", { ...view({}), kind: "web", status: "cancelled", termsDeclined: true }, null, DESKTOP).text();
    expect(t).toContain(COPY.termsPage.declined);
    expect(t).not.toContain(COPY.doneCancelled.body);
  });
});

describe("loginConfirmPage", () => {
  it("h1 → 순서 셋(ol) → 경고(라이브 영역 아님) → 고지(약관 문장 링크) → [계속] 하나(채움 lg) → 처리방침 보조 줄, action 없는 폼, 링크 묶음 없음, 루프백 CSP", async () => {
    const res = loginConfirmPage(CONFIG, BEFORE);
    expect(res.headers.get("Content-Security-Policy")).toContain("http://127.0.0.1:*");
    const t = await res.text();
    expectSkeleton(t);
    expect(h1Text(t)).toBe(COPY.loginTitle);
    const s = COPY.loginSteps;
    expect(t).toContain(`<ol class="steps" aria-label="${s.a11y}"><li>${s.chzzk}</li><li>${s.signIn}</li><li>${s.back}</li></ol>`);
    expect(countOf(t, /class="btn btn-primary btn-lg"/g)).toBe(1);
    expect(countOf(t, /<form/g)).toBe(1);
    expect(t).toContain('<form method="post">');
    expect(t).toContain("tone-warning");
    expect(t).toContain(COPY.loginWarning);
    expect(t).not.toContain('role="alert"');
    expect(t).not.toContain('role="status"');
    // 고지와 약관 문장은 버튼 앞, 처리방침은 버튼 바로 아래 보조 줄이다(app-login-primary-buried: 동의 문장 바로 아래가 주 버튼)
    const button = t.indexOf('<button type="submit" class="btn btn-primary btn-lg">');
    expect(t.indexOf(COPY.landing.consent.collect)).toBeLessThan(button);
    expect(t.indexOf('href="/terms"')).toBeLessThan(button);
    expect(t.indexOf('href="/privacy"')).toBeGreaterThan(button);
    expect(t).toContain('</button></form></div><p class="meta"><a href="/privacy">');
    // 처음으로 등 다른 길로 새는 링크 묶음이 없다
    expect(countOf(t, /<ul class="status-links">/g)).toBe(0);
    expect(t).not.toContain(`>${COPY.home}</a>`);
    expect(t).toContain(MAIL);
    expect(t).not.toContain('class="code"');
    expect(t).not.toContain("/#start");
  });

  it("consentBlock: 제목 + 다섯 줄(수집·쓰임·보관·제외·철회) + 약관 동의 문장(속 약관 링크)으로 끝나고, 처리방침은 consentAfter, use를 바꿀 수 있다(consent-without-terms)", () => {
    const d = renderHtml(consentBlock(BEFORE));
    expect(d).toContain(`<h2>${COPY.consentTitle}</h2>`);
    const c = COPY.landing.consent;
    const terms = c.terms(termsEffective(BEFORE)).replace(COPY.termsTitle, `<a href="/terms">${COPY.termsTitle}</a>`);
    expect(d.endsWith(`<ul><li>${c.collect}</li><li>${c.use}</li><li>${c.keep}</li><li>${c.exclude}</li><li>${c.revoke}</li></ul><p>${terms}</p>`)).toBe(true);
    expect(renderHtml(consentAfter())).toBe(`<p class="meta"><a href="/privacy">${COPY.privacyTitle}</a></p>`);
    expect(d).toContain(COPY.landing.consent.use);
    const u = renderHtml(consentBlock(BEFORE, "다른 쓰임."));
    expect(u).toContain("<li>다른 쓰임.</li>");
    expect(u).not.toContain(COPY.landing.consent.use);
  });
});

// ---- 부품 ----

describe("ui 부품", () => {
  const r = (v: ReturnType<typeof html>) => renderHtml(v);

  it("csrfInput: 글자 그대로의 모양(e2e 정규식 계약)", () => {
    expect(r(csrfInput(CSRF))).toBe(`<input type="hidden" name="csrf" value="${CSRF}">`);
  });

  it("postButton: 폼 하나, 기본은 .btn, primary·danger 표시, action·필드 값은 이스케이프된다", () => {
    expect(r(postButton("/x", CSRF, "끊기"))).toBe(`<form method="post" action="/x"><input type="hidden" name="csrf" value="${CSRF}"><button type="submit" class="btn">끊기</button></form>`);
    expect(r(postButton("/x", CSRF, "추가", { primary: true }))).toContain('class="btn btn-primary"');
    const t = r(postButton('/x"y', CSRF, "<끊기>", { tone: "danger", fields: { channelId: '"><b>' } }));
    expect(t).toContain('action="/x&quot;y"');
    expect(t).toContain('value="&quot;&gt;&lt;b&gt;"');
    expect(t).toContain('class="btn tone-danger"');
    expect(t).not.toContain("<b>");
    // lg·접근 이름(같은 [끊기]가 여럿일 때 행을 구별한다, WCAG 2.4.6). 이름은 이스케이프된다
    const lg = r(postButton("/x", CSRF, "끊기", { lg: true, tone: "danger", a11y: "‘<앱>’ 끊기" }));
    expect(lg).toContain('<button type="submit" class="btn btn-lg tone-danger" aria-label="‘&lt;앱&gt;’ 끊기">끊기</button>');
    expect(r(postButton("/x", CSRF, "끊기"))).not.toContain("aria-label");
  });

  it("linkButton: a.btn", () => {
    expect(r(linkButton("/a", "받기"))).toBe('<a class="btn" href="/a">받기</a>');
    expect(r(linkButton("/a", "받기", { primary: true, lg: true }))).toBe('<a class="btn btn-primary btn-lg" href="/a">받기</a>');
  });

  it("notice: 톤 클래스·아이콘, 기본은 라이브 영역 아님(페이지와 함께 그리는 고정 안내), 실제로 알리는 쪽만 status·alert, 경고·위험은 숨긴 앞말, 배너는 이름 붙은 영역 안", () => {
    const a = r(notice({ tone: "info", icon: "info", body: "본문" }));
    expect(a).toContain('class="notice notice-inline tone-info"');
    expect(a).not.toContain("role=");
    expect(a).toContain("<p>본문</p>");
    expect(a).not.toContain("sr-only");
    const d = r(notice({ tone: "danger", icon: "circle-x", body: "x", role: "alert" }));
    expect(d).toContain('role="alert"');
    expect(d).toContain(`<span class="sr-only">${COPY.noteDanger}: </span>`);
    expect(r(notice({ tone: "warning", body: "x" }))).toContain(`<span class="sr-only">${COPY.noteWarning}: </span>`);
    expect(r(notice({ tone: "danger", icon: "circle-x", body: "x", role: "status" }))).toContain('role="status"');
    // 처음부터 있는 정적 경고는 라이브 영역이 아니다(role none: 역할·aria-atomic 없음)
    const none = r(notice({ tone: "warning", body: "x", role: "none" }));
    expect(none).not.toContain("role=");
    expect(none).not.toContain("aria-atomic");
    expect(none).toContain(`<div class="notice-text"><span class="sr-only">${COPY.noteWarning}: </span><div id="notice-body">`);
    const b = r(notice({ tone: "warning", icon: "triangle-alert", title: "제목", body: html`<p>a</p>`, banner: true, id: "n1" }));
    expect(b.startsWith('<section aria-labelledby="n1-title">')).toBe(true);
    expect(b).toContain('<p class="notice-title" id="n1-title">제목</p>');
    expect(b).toContain("notice-banner");
  });

  it("field: 라벨은 위(label for)·보조 설명·오류(aria-invalid + aria-describedby)·값 이스케이프", () => {
    const ok = r(field({ id: "f1", name: "n", label: "라벨", help: "도움", value: '"v"', mono: true, required: true, maxlength: 32, pattern: "[0-9a-f]{32}", autocomplete: "off" }));
    expect(ok).toContain('<label for="f1">라벨</label>');
    expect(ok.indexOf("<label")).toBeLessThan(ok.indexOf("<input"));
    expect(ok.indexOf('id="f1-help"')).toBeLessThan(ok.indexOf("<input"));
    expect(ok).toContain('class="field field-mono"');
    expect(ok).toContain('value="&quot;v&quot;"');
    expect(ok).toContain(" required");
    expect(ok).toContain('maxlength="32"');
    expect(ok).toContain('aria-describedby="f1-help"');
    expect(ok).not.toContain("aria-invalid");
    const bad = r(field({ id: "f1", name: "n", label: "라벨", help: "도움", error: "틀렸어요", readonly: true }));
    expect(bad).toContain('aria-invalid="true"');
    expect(bad).toContain('aria-describedby="f1-help f1-error"');
    expect(bad).toContain('id="f1-error"');
    expect(bad).toContain("틀렸어요");
    expect(bad).toContain(" readonly");
    expect(bad).not.toContain(" disabled");
  });

  it("errorSummary: 필드로 가는 링크 목록, 제목 errorSummary, 위험 알림", () => {
    const t = r(errorSummary([{ fieldId: "allow-channel-id", message: COPY.badChannelId }]));
    expect(t).toContain(`<a href="#allow-channel-id">${COPY.badChannelId}</a>`);
    expect(t).toContain(`>${COPY.errorSummary}</p>`);
    expect(t).toContain("tone-danger");
    expect(t).toContain("notice-banner");
  });

  it("dataTable: caption(id)·th scope=col·동작 열 머리는 숨김 글자·휴대폰 카드용 role·data-label, 스크롤 영역은 탭 정지가 아니다", () => {
    const t = r(dataTable({ id: "t1", caption: "표", head: ["가", "나"], actions: true, rows: [{ head: "행", cells: ["값"], action: "x" }] }));
    expect(t).toContain('<div class="scroll"><table class="stack" role="table" aria-labelledby="t1">');
    expect(t).not.toContain("tabindex");
    expect(t).toContain('<caption id="t1">표</caption>');
    expect(t).toContain('<th scope="col" role="columnheader">가</th><th scope="col" role="columnheader">나</th>');
    expect(t).toContain(`<th scope="col" role="columnheader" class="cell-action"><span class="sr-only">${COPY.colAction}</span></th>`);
    expect(t).toContain('<tr role="row"><th scope="row" role="rowheader">행</th><td role="cell" data-label="나">값</td><td role="cell" class="cell-action">x</td></tr>');
    expect(t).not.toMatch(/<th><\/th>/);
    // 파일 표는 열 폭을 고정한다(운영체제마다 같은 열 폭, download-table-widths)
    expect(r(dataTable({ id: "t3", caption: "표", head: ["가"], rows: [], kind: "files" }))).toContain('<table class="stack files"');
    const plain = r(dataTable({ id: "t2", caption: "표", head: ["가"], rows: [] }));
    expect(plain).not.toContain("sr-only");
  });

  it("disclosure: details.disclosure, 열림 여부, 요약 안 chevron 아이콘, 본문은 panel", () => {
    const closed = r(disclosure("요약", html`<p>본문</p>`));
    expect(closed).toContain('<details class="disclosure"><summary>');
    expect(closed).toContain("m9 18 6-6-6-6");
    expect(closed).toContain('<div class="disclosure-panel"><p>본문</p></div>');
    expect(r(disclosure("요약", "x", { open: true }))).toContain('<details class="disclosure" open>');
  });
});

describe("보안 머리(사이트 개편 3회차 security-headers-hsts-permissions)", () => {
  it("https 출처의 HTML 응답은 HSTS(1년, 하위 도메인 제외)와 Permissions-Policy를 단다. 루프백 http에는 HSTS가 없다", () => {
    const res = htmlPage(CONFIG, 200, "제목", html`<h1>제목</h1>`, { shell: "status", nav: { kind: "anon" } });
    expect(res.headers.get("Strict-Transport-Security")).toBe("max-age=31536000");
    expect(res.headers.get("Permissions-Policy")).toContain("camera=()");
    const dev = htmlPage({ ...CONFIG, publicOrigin: "http://localhost:8787" } as Config, 200, "제목", html`<h1>제목</h1>`, { shell: "status", nav: { kind: "anon" } });
    expect(dev.headers.get("Strict-Transport-Security")).toBeNull();
    expect(dev.headers.get("Permissions-Policy")).toContain("geolocation=()");
  });
});
