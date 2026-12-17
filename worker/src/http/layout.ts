// 문서 골격(docs/design/system/web.md §3, 사이트 개편 ADR-0037·0041·0042, 계약 §2.4). 모든 페이지가 한 골격을 쓴다: 순서가 규칙이다.
// 머리(charset·viewport·color-scheme·theme-color 둘·제목·스타일시트·아이콘 셋[+ 공개·색인 페이지만 description·og]) → skip link →
// 머리글(이름·배지·nav) → [문서 목록 nav] → main(flash 한 장 → 본문) → 바닥글(운영 정보·묶음 셋·비공식 고지). 모든 값은 HTML 태그드 템플릿을 거친다.
// 셸 넷(ADR-0037): band(띠 셸), docs(문서 셸: 목록 있음, 960 이상 2단·1200 이상 3단), status(상태 셸), ui(UI 셸). 모두 읽기 척도다.
// 머리글·바닥글 마크업과 틀 폭(1160)은 셸과 무관하게 같다(바닥글은 사이트에서 바이트까지 하나, 사이트 개편 2회차: 틀 하나).
// 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(순수 렌더 함수가 Node에서도 돈다, 계약 §2.1).
import type { Config } from "../config";
import { LOOPBACK_HOST } from "../core/loopback";
import { html, renderHtml, type SafeHtml } from "../core/html";
import { assetPath } from "./assets";
import { COPY } from "./copy";
import type { FlashKind } from "./flash";
import { notice } from "./ui";

/**
 * 머리글 nav(ADR-0041). anon: 공개 nav 넷(설치·문서·도움말·내 기기, 세션과 무관). auth: 로그인 흐름 화면(앱 로그인 확인·결과·만료)은 메뉴 줄이 없다
 * (마크와 이름만, 사이트 개편 4회차: [도움말] 한 단어만 남은 줄이 빈 줄처럼 보였고 다른 상태 페이지와 규칙이 갈렸다. 도움말은 카드 안 다음 할 일과 바닥글에 있다).
 * member: 계정·관리 화면은 공개 nav 넷 + 그 앞 채널 이름 글자(링크 아님). isAdmin은 /me의 관리 링크가 쓴다(머리글에는 그리지 않는다)
 */
export type Nav =
  | { readonly kind: "anon" }
  | { readonly kind: "auth" }
  | { readonly kind: "member"; readonly channelName: string; readonly isAdmin: boolean };

/** 셸 넷(ADR-0037 사이트 개편 2회차): 띠·문서(목록 있음)·상태·UI. 틀은 모두 1160 하나이고, 문서 셸만 문서 목록 nav를 main 앞에 둔다 */
export type Shell = "band" | "docs" | "status" | "ui";

export interface PageOpts {
  readonly shell: Shell;
  readonly nav: Nav;
  /**
   * 이 페이지의 정규 경로(예 "/docs/install"). 머리글 nav의 aria-current는 주소가 같으면 page, 그 구역 아래면 true다(ADR-0041 사이트 개편),
   * og:url·canonical은 공개 출처 + 이 경로다. 없으면 aria-current 없음, OG도 그리지 않는다
   */
  readonly path?: string;
  /** true(공개 페이지)만 색인한다. 아니면 X-Robots-Tag: noindex */
  readonly index?: boolean;
  /** 공유 미리보기 요지 한 줄(ADR-0042). index·path가 있는 공개 페이지에서만 description·og 다섯을 그린다 */
  readonly og?: string;
  /** shell "docs"의 문서 목록 nav(main 앞, docs-view가 만든다) */
  readonly docsNav?: SafeHtml;
  /** main 첫 자식 알림(오류 요약과 함께 오지 않는다) */
  readonly flash?: FlashKind | null;
  /** 로그인 확인 페이지만: form-action에 루프백 출처를 더한다 */
  readonly loopbackFormAction?: boolean;
  /** Set-Cookie 등. 덮지 않고 더한다 */
  readonly headers?: HeadersInit;
  /** 제목 앞에 오류 접두. 기본은 status 400 이상. /auth/done의 실패(200)는 true를 준다 */
  readonly error?: boolean;
}

/** 브라우저 주소창 색(theme-color). SITE_CSS의 --bg(라이트·다크)와 같아야 한다(vitest가 대조한다) */
export const THEME_COLOR = { light: "#F3F3F3", dark: "#1F1F1F" } as const;

/**
 * HTML 응답 공통 헤더. CSP의 form-action에 치지직 인가 주소의 출처를 넣는다(폼 전송 뒤 303 대상에도 적용하는 브라우저가 있다).
 * 88 (가): 폼 전송 뒤 리디렉션 사슬의 루프백 303에도 form-action이 적용된다(Chrome·Safari 실측): 확인 페이지만 루프백 출처를 더한다
 */
export function htmlHeaders(config: Config, o: { loopbackFormAction?: boolean } = {}): Headers {
  const h = new Headers();
  h.set("Content-Type", "text/html; charset=utf-8");
  h.set(
    "Content-Security-Policy",
    `default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self' ${new URL(config.authorizeUrl).origin}${o.loopbackFormAction ? ` http://${LOOPBACK_HOST}:*` : ""}; frame-ancestors 'none'; base-uri 'none'`,
  );
  // no-referrer가 아니다: 정책이 no-referrer인 문서가 보내는 POST에는 Origin: null이 실려 [계속] 검사에 막힌다
  h.set("Referrer-Policy", "same-origin");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  // 쓰지 않는 기능을 쓰지 않는다고 선언한다(스크립트 0개라 실제로 부를 길도 없다, 사이트 개편 3회차)
  // 철회된 FLoC 이름(interest-cohort)은 쓰지 않고 지금 이름(browsing-topics)을 쓴다(사이트 개편 5회차)
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()");
  // 로그인 쿠키를 쓰는 사이트: 공개 출처가 https일 때만 HSTS(dev 루프백 http에는 붙이지 않는다). 하위 도메인은 운영자의 다른 서비스라 포함하지 않는다
  if (config.publicOrigin.startsWith("https://")) h.set("Strict-Transport-Security", "max-age=31536000");
  return h;
}

/** 알림 종류 → 알림 모양. 값 → 키를 리터럴 표로 고른다(키를 조립하지 않는다) */
function flashNotice(kind: FlashKind): SafeHtml {
  switch (kind) {
    case "sessionRevoked":
      return notice({ tone: "info", body: COPY.sessionRevoked, banner: true, id: "flash", role: "status" });
    case "selfRevoked":
      return notice({ tone: "info", body: COPY.selfRevoked, banner: true, id: "flash", role: "status" });
    case "loggedOut":
      return notice({ tone: "info", body: COPY.loggedOut, banner: true, id: "flash", role: "status" });
    case "selfErased":
      return notice({ tone: "info", body: COPY.selfErased, banner: true, id: "flash", role: "status" });
    case "eraseRetry":
      return notice({ tone: "warning", body: COPY.eraseRetry, banner: true, id: "flash", role: "status" });
    case "channelAllowed":
      return notice({ tone: "info", body: COPY.channelAllowed, banner: true, id: "flash", role: "status" });
    case "channelDisallowed":
      return notice({ tone: "info", body: COPY.channelDisallowed, banner: true, id: "flash", role: "status" });
    case "eraseDone":
      return notice({ tone: "info", body: COPY.eraseDone, banner: true, id: "flash", role: "status" });
    case "deniedAllowed":
      return notice({ tone: "info", body: COPY.deniedAllowed, banner: true, id: "flash", role: "status" });
    case "deniedCleared":
      return notice({ tone: "info", body: COPY.deniedCleared, banner: true, id: "flash", role: "status" });
    case "loggedIn":
      return notice({ tone: "info", icon: "circle-check", body: COPY.doneOk.title, banner: true, id: "flash", role: "status" });
    case "alreadyDone":
      return notice({ tone: "warning", body: COPY.alreadyDone, banner: true, id: "flash", role: "status" });
    case "sessionGone":
      return notice({ tone: "warning", body: COPY.sessionGone, banner: true, id: "flash", role: "status" });
    case "delegationLeft":
      return notice({ tone: "info", body: COPY.delegationLeft, banner: true, id: "flash", role: "status" });
    case "inviteOwn":
      return notice({ tone: "info", body: COPY.inviteOwn, banner: true, id: "flash", role: "status" });
    case "inviteFull":
      return notice({ tone: "warning", body: COPY.inviteFull, banner: true, id: "flash", role: "status" });
    case "inviteGone":
      return notice({ tone: "warning", body: COPY.inviteGone, banner: true, id: "flash", role: "status" });
    case "alreadyEditor":
      return notice({ tone: "info", body: COPY.alreadyEditor, banner: true, id: "flash", role: "status" });
    case "inviteCancelled":
      return notice({ tone: "info", body: COPY.inviteCancelled, banner: true, id: "flash", role: "status" });
    case "autoAllowSaved":
      return notice({ tone: "info", body: COPY.autoAllowSaved, banner: true, id: "flash", role: "status" });
  }
}

/** 위치 줄 첫 칸이 ‘문서’인 문서 셸 페이지 가운데 /docs 밖의 주소(정책·라이선스). /help는 머리글 자기 항목이 있어 위치 줄을 두지 않는다 */
export const DOCS_SECTION_PAGES: readonly string[] = ["/privacy", "/terms", "/licenses"];

/**
 * 경로가 속한 머리글 구역(ADR-0041, 사이트 개편 5회차에 한 표로 모았다). 규칙은 경로 접두 하나다:
 * - 문서: /docs/…(장·문서 404)와 정책·라이선스(위치 줄 첫 칸 ‘문서’와 같은 규칙, 3회차)
 * - 내 기기: /me/…(지우기 확인·편집자 등록 완료), /admin…(관리자는 ‘내 기기’에서 관리 화면으로 들어간다, ADR-0043), /invite(로그인한 편집자 되기 확인)
 * - 도움말(/help)은 머리글의 자기 항목이라 구역 표시가 아니라 aria-current="page"다. 구역이 없으면 null
 */
export function sectionOf(path: string | undefined): string | null {
  if (path === undefined) return null;
  if (path.startsWith("/docs/") || DOCS_SECTION_PAGES.includes(path)) return "/docs";
  if (path.startsWith("/me/") || path === "/admin" || path.startsWith("/admin/") || path === "/invite") return "/me";
  return null;
}

/** 머리글 nav 링크 하나. 그 페이지면 aria-current="page", 그 구역 아래 페이지면 aria-current="true"(같은 밑줄, ADR-0041 사이트 개편) */
function navLink(href: string, label: string, path: string | undefined): SafeHtml {
  const current = path === href ? html` aria-current="page"` : sectionOf(path) === href ? html` aria-current="true"` : "";
  return html`<a href="${href}"${current}>${label}</a>`;
}

function navLinks(nav: Nav, path: string | undefined): SafeHtml | "" {
  if (nav.kind === "auth") return "";
  const links = html`${navLink("/download", COPY.downloadsTitle, path)}${navLink("/docs", COPY.docsTitle, path)}${navLink("/help", COPY.helpTitle, path)}${navLink("/me", COPY.devicesTitle, path)}`;
  return html`<nav class="site-nav" aria-label="${COPY.siteNav}">${links}</nav>`;
}

/**
 * 로그인한 채널 이름: nav 바로 앞의 글자(링크 아님, 사이트 개편 2회차). 메뉴는 틀 오른쪽 끝에 붙고 이름은 그 앞 구분선 뒤라,
 * 로그인 여부·이름 길이와 무관하게 메뉴 항목 위치가 같다. 긴 이름은 CSS가 줄이고 전체 이름은 title로 준다(1.4.12·1.4.13).
 * 보조 기술에는 앞말이 붙고, 휴대폰에서는 숨긴다(/me 본문 요약 줄이 같은 정보다)
 */
function siteUser(nav: Nav): SafeHtml | "" {
  return nav.kind === "member" ? html`<p class="site-user" title="${nav.channelName}"><span class="sr-only">${COPY.signedInLabel}</span>${nav.channelName}</p>` : "";
}

/**
 * 바닥글(ADR-0041). 사이트 전체에 마크업 하나(셸·세션·경로와 무관, 테스트가 바이트로 대조한다).
 * 첫 칸 운영 정보(이름·운영 줄) + 묶음 셋(제품·도움·정책, h2) + 비공식 고지. ‘©’ 줄과 저장소 주소는 없다. mailto는 하나다
 */
export const FOOTER: SafeHtml = html`<footer class="site-footer"><div class="frame"><nav class="footer-grid" aria-label="${COPY.footerNav}"><div><p class="footer-name">${COPY.siteName}</p><p>${COPY.operatorLine}</p></div><div><h2 class="footer-heading">${COPY.footerProductTitle}</h2><ul><li><a href="/download">${COPY.downloadsTitle}</a></li><li><a href="/docs">${COPY.docsTitle}</a></li><li><a href="/docs/faq">${COPY.faqTitle}</a></li></ul></div><div><h2 class="footer-heading">${COPY.footerHelpTitle}</h2><ul><li><a href="/help">${COPY.helpTitle}</a></li><li><a href="mailto:${COPY.contactEmail}">${COPY.contactMail} ${COPY.contactEmail}</a></li></ul></div><div><h2 class="footer-heading">${COPY.footerPolicyTitle}</h2><ul><li><a href="/terms">${COPY.termsTitle}</a></li><li><a class="footer-strong" href="/privacy">${COPY.privacyTitle}</a></li><li><a href="/licenses">${COPY.licensesTitle}</a></li></ul></div></nav><p class="footer-notice">${COPY.notice.unofficial}</p></div></footer>`;

/** 공개·색인 페이지의 canonical·description·og 다섯(ADR-0042). og:title은 페이지 제목, og:url·canonical은 공개 출처 + 정규 경로(쿼리 변형을 하나로 모은다) */
function headExtras(config: Config, title: string, description: string, path: string): SafeHtml {
  const origin = config.publicOrigin;
  return html`<link rel="canonical" href="${origin}${path}"><meta name="description" content="${description}"><meta property="og:title" content="${title}"><meta property="og:type" content="website"><meta property="og:url" content="${origin}${path}"><meta property="og:description" content="${description}"><meta property="og:image" content="${origin + assetPath("og.png")}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${COPY.siteTitle}">`;
}

/** 셸별 main(과 문서 셸의 틀). 읽기 척도는 모든 셸의 main에 붙는다(ADR-0037, UI 셸도 사이트 개편 1회차부터) */
function mainOf(shell: Shell, flash: SafeHtml | "", body: SafeHtml, docsNav: SafeHtml | undefined): SafeHtml {
  switch (shell) {
    case "band":
      return html`<main id="main" class="page-band" data-scale="reading">${flash === "" ? "" : html`<div class="frame">${flash}</div>`}${body}</main>`;
    case "docs":
      // 목록이 없는 문서 셸(/docs 첫 화면: 본문이 곧 문서 지도라 왼쪽 목록과 겹친다)은 한 열이다(docs-index-duplicates-sidebar, 4회차)
      return html`<div class="frame doc-layout${docsNav === undefined ? " doc-solo" : ""}">${docsNav ?? ""}<main id="main" class="doc-main" data-scale="reading">${flash}${body}</main></div>`;
    case "status":
      return html`<main id="main" class="frame page-status" data-scale="reading">${flash}${body}</main>`;
    case "ui":
      return html`<main id="main" class="frame page-ui" data-scale="reading">${flash}${body}</main>`;
  }
}

export function htmlPage(config: Config, status: number, title: string, body: SafeHtml, o: PageOpts): Response {
  const headers = htmlHeaders(config, { loopbackFormAction: o.loopbackFormAction === true });
  // 색인하는 페이지만 robots 헤더가 없다
  if (o.index !== true) headers.set("X-Robots-Tag", "noindex");
  if (o.headers !== undefined) {
    // 같은 이름(Set-Cookie)이 여럿일 수 있어 덮지 않고 더한다
    new Headers(o.headers).forEach((v, k) => headers.append(k, v));
  }
  // 랜딩 제목(siteTitle)은 이미 앱 이름을 품고 있어 꼬리를 붙이지 않는다
  const tail = title === COPY.siteTitle ? title : `${title} · ${COPY.siteName}`;
  const isError = o.error ?? status >= 400;
  const fullTitle = isError ? `${COPY.errorTitlePrefix}${tail}` : tail;
  const flash = o.flash === undefined || o.flash === null ? "" : flashNotice(o.flash);
  // OG: 공개·색인 페이지이고 요지와 경로가 있을 때만(quiet·noindex·오류는 0개)
  const og = o.index === true && !isError && o.og !== undefined && o.path !== undefined ? headExtras(config, tail, o.og, o.path) : "";
  const bodyClass = o.shell === "docs" ? "web doc-shell" : "web";
  const doc = html`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="theme-color" media="(prefers-color-scheme: light)" content="${THEME_COLOR.light}"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="${THEME_COLOR.dark}"><title>${fullTitle}</title><link rel="stylesheet" href="${assetPath("site.css")}"><link rel="icon" href="${assetPath("icon.svg")}" type="image/svg+xml"><link rel="icon" href="${assetPath("favicon.ico")}" sizes="32x32"><link rel="apple-touch-icon" href="${assetPath("apple-touch-icon.png")}">${og}</head><body class="${bodyClass}"><header class="site-header"><a class="skip" href="#main">${COPY.skipLink}</a><div class="frame"><a class="site-name" href="/"><img class="site-mark" src="${assetPath("icon.svg")}" alt="" width="24" height="24">${COPY.siteName}</a><span class="badge">${COPY.pill}</span>${siteUser(o.nav)}${navLinks(o.nav, o.path)}</div></header>${mainOf(o.shell, flash, body, o.docsNav)}${FOOTER}</body></html>`;
  return new Response(renderHtml(doc), { status, headers });
}
