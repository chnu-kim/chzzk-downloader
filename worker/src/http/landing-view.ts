// 랜딩(/)·설치 파일(/download) 렌더러(docs/design/system/web.md §5, ADR-0038·0040·0045, spec-design S1·S2). 순수 함수: 모든 출력은 HTML 태그드 템플릿을 거친다.
// 랜딩 DOM 순서(ADR-0038): 휴대폰 안내 → 서비스 공지 → 히어로(h1·요지·비공식 고지·주 버튼·버전 줄·사실 줄·경고 예고) → 걸친 그림 →
// 주요 기능 → 개인정보와 보안 → 설치와 시작(단계 셋 + 운영체제 접힘 셋) → 자주 묻는 질문 → 도움이 필요할 때(내 기기 관리 #start 포함).
// 마무리 [설치 파일 보기] 버튼은 거뒀다(도움 절의 동작처럼 읽혔다. 설치 길은 머리글·히어로·설치와 시작 1단계에 있다, 사이트 개편 2회차).
// 공개 페이지라 로그인 여부와 무관하다(쿠키를 읽지 않는다, ADR-0041). 내 기기·웹 로그인은 /me(me-view.ts)가 맡는다.
// 채움 버튼은 응답당 하나 이하다: 랜딩은 감지한 OS의 [{OS}용 받기], /download는 감지한 OS 카드의 받기 하나. 감지에 실패하면 0개다.
// 감지(entryContext)는 강조와 열림, /download 카드 셋의 순서(감지한 OS가 맨 앞, ADR-0045 사이트 개편 2회차)만 바꾼다. 행·절을 숨기지 않는다.
// 카드 순서는 서버가 DOM 자체를 바꾼다(CSS order는 낭독·초점 순서와 화면 순서를 어긋나게 한다, WCAG 1.3.2·2.4.3).
// 스크립트·인라인 스타일 0개(CSP). 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(`landing.ts`는 타입으로만, 계약 §2.1).
import type { Config } from "../config";
import type { EntryContext } from "../core/entry";
import { html, type SafeHtml } from "../core/html";
import { artifactFile, detectedOs, LANDING_FILES, type LandingFile, type LandingId, MIN_OS, OS_NAME, PRIMARY_ARTIFACT } from "../core/landing";
import type { Notice } from "../core/notice";
import { assetPath } from "./assets";
import { COPY } from "./copy";
import { DOCS } from "./docs.generated";
import { formatDate } from "./format";
import type { DownloadRow, Downloads, Release } from "./landing";
import { htmlPage } from "./layout";
import { HELP } from "./help.generated";
import { legalChangeNotice, pendingLegal } from "./legal-change";
import { icon } from "./icon";
import { type Block, inlineText, keepJoins, type MdPage, renderBlocks } from "./markup";
import { type FigureShotName, type ShotFrame, shotFigure as figureOf } from "./shot";
import { dataTable, disclosure, field, linkButton, notice, type TableRow } from "./ui";

type Os = LandingFile["os"];
type Ok = Extract<Downloads, { kind: "ok" }>;

export interface LandingModel {
  readonly entry: EntryContext;
  /** latest.json 요약(히어로의 주 버튼·버전 줄) */
  readonly release: Release;
  /** 서비스 공지(R2 service/notice.json). 없거나 만료면 null */
  readonly notice: Notice | null;
  /** 지금 시각(ms, ctx.now). 있으면 아직 시행되지 않은 정책 변경을 맨 위 띠에 알린다(legal-change.ts) */
  readonly now?: number;
}

export interface DownloadModel {
  readonly entry: EntryContext;
  /** 설치 파일 표(latest.json + SHA256SUMS) */
  readonly downloads: Downloads;
}

/** 운영체제 기본 순서. 랜딩 접힘·/download 파일 절은 이 순서 그대로, /download 카드만 감지한 OS를 앞으로 옮긴다(cardOrder) */
const OS_ORDER: readonly Os[] = ["macos", "windows", "linux"];

/** 받기 버튼 글자에 넣는 파일 종류(코드 상수). 약어는 대문자, AppImage만 고유 표기다(사이트 개편 3회차: 한 표기 규칙) */
const FILE_KIND: Readonly<Record<LandingId, string>> = { dmg: "DMG", setup: "EXE", msi: "MSI", appimage: "AppImage", deb: "deb" };

/** 설치 파일 링크(R2 호출): 검색 로봇이 따라가지 않게 nofollow(robots.txt Disallow와 함께, ADR-0042 3회차) */
const RELEASE_REL = "nofollow";

/** 문서 장으로 가는 정규 경로. /docs/install의 운영체제 앵커는 spec-ia §4.2의 영구 id다 */
const INSTALL_DOC = "/docs/install";
const osAnchor = (os: Os): string => `${INSTALL_DOC}#${os}`;

/** latest.json 요약의 KST 날짜(YYYY-MM-DD) → D49 형식(2026. 10. 3.). 모양이 틀리면 null */
function dateOf(iso: string | null): string | null {
  const m = iso === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m === null) return null;
  return formatDate({ y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]), h: 0, mi: 0 });
}

const releaseHref = (version: string, file: string): string => `/releases/${version}/${file}`;

/** 파일 이름의 끊는 자리: ‘_’·‘-’·‘.’ 뒤에만 줄을 바꿀 수 있다(글자 중간에서 끊겨 확장자가 갈라지지 않게) */
function fileName(name: string): SafeHtml {
  // ‘_’·‘-’ 뒤에서만 끊는다: 버전(0.2.0)과 확장자(.exe)는 앞 조각에 붙어 있다(4회차, ‘.m / si’처럼 갈리지 않게)
  const parts = name.split(/(?<=[_-])(?<!x86_)/);
  return html`${parts.map((p, i) => (i === 0 ? html`${p}` : html`<wbr>${p}`))}`;
}

/** /download 카드 순서: 감지한 OS가 맨 앞, 나머지는 기본 순서 */
const cardOrder = (os: Os | null): readonly Os[] => (os === null ? OS_ORDER : [os, ...OS_ORDER.filter((k) => k !== os)]);

const osOfId = (id: LandingId): Os => LANDING_FILES.find((f) => f.id === id)?.os ?? "linux";

const primaryFile = (version: string, os: Os): string => {
  const f = LANDING_FILES.find((x) => x.id === PRIMARY_ARTIFACT[os]);
  return artifactFile(version, f?.name ?? "");
};

/** 문서 장 제목(원천 site/docs). 장이 없으면 null(링크를 그리지 않는다) */
const docTitle = (slug: string): string | null => DOCS.find((d) => d.slug === slug)?.title ?? null;

/** "{장 제목} 문서" 링크 한 문단. 장이 없으면 빈 값 */
function docLinkP(slug: string, hash = ""): SafeHtml | "" {
  const title = docTitle(slug);
  return title === null ? "" : html`<p><a href="/docs/${slug}${hash}">${COPY.docLink(title)}</a></p>`;
}

// ---- 공통: 휴대폰 안내 ----

/** 휴대폰 안내: 운영 공지(회색 알림 상자)와 모양이 다른 흰 카드. 히어로 제목·소개 아래에 둔다(4회차: 제목이 첫 화면 아래로 밀리지 않게) */
function mobileBlock(config: Config): SafeHtml {
  // 설명은 입력의 도움말(form-help, aria-describedby)이다: 낭독기가 입력에 들어가면 이 칸이 왜 있는지 함께 읽는다(관리 화면 입력과 같은 마크업, 사이트 개편 5회차)
  const address = field({ id: "page-address", name: "page-address", label: COPY.pageAddress, help: COPY.mobileHint, value: `${config.publicOrigin}/`, readonly: true, mono: true });
  return html`<div class="mobile-card" id="mobile"><p class="mobile-title">${icon("monitor")}${COPY.mobileBlock}</p>${address}</div>`;
}

// ---- 그림(ADR-0040) ----

/**
 * 랜딩 그림 표(spec-design §8.1, 2026-12-17 시안 E2·E3): 히어로는 글 옆 파랑 바탕판 위의 다운로드 목록 창,
 * 기능 줄 둘은 부분 잘라 보기(구간 카드의 구간·화질 부분, 받는 중 카드 둘)
 */
export const SHOTS: { readonly jobs: FigureShotName; readonly rangeCard: FigureShotName; readonly jobsActive: FigureShotName } = {
  jobs: "shot-jobs",
  rangeCard: "shot-range-card",
  jobsActive: "shot-jobs-active",
};

/** figure > (바탕판 >) 스크롤 틀 > picture + 캡션. 히어로(stage)만 즉시 읽기, 나머지는 lazy */
export function shotFigure(name: FigureShotName, alt: string, caption: string, frame: ShotFrame): SafeHtml {
  return figureOf(name, { alt, caption, frame });
}

// ---- 랜딩 1. 서비스 공지(S11) ----

/** 공지 배너: info는 정보, warn은 경고, block은 위험(alert). 글은 평문 그대로(이스케이프만). 주 버튼은 숨기지 않는다 */
function serviceNotice(n: Notice | null): SafeHtml | "" {
  if (n === null) return "";
  const tone = n.level === "block" ? "danger" : n.level === "warn" ? "warning" : "info";
  // 운영 공지는 히어로 위 전체 폭 띠(머리글 바로 아래)로 그려 상시 고지·경고와 성격을 가른다
  return notice({ tone, id: "service-notice", body: n.text, banner: true, region: COPY.noticeRegion });
}

// ---- 랜딩 2. 히어로 ----

/** 주 버튼 줄과 그 아래 메타 줄. 감지 성공 = 채움 xl + 다른 OS 링크, 실패 = [설치 파일 보기] 테두리 */
function heroActions(r: Release, os: Os | null): SafeHtml {
  switch (r.kind) {
    case "none":
      return html`<p>${COPY.noRelease}</p><div class="hero-actions">${linkButton("/docs", COPY.seeDocs, { lg: true })}</div>`;
    case "unavailable":
      return html`${notice({ tone: "warning", id: "release-unavailable", body: COPY.releaseUnavailable })}<div class="hero-actions">${linkButton("/download", COPY.seeFiles, { lg: true })}</div>`;
    case "ok": {
      if (os === null) return html`<div class="hero-actions">${linkButton("/download", COPY.seeFiles, { lg: true })}</div>`;
      const others = OS_ORDER.filter((k) => k !== os)
        .map((k) => OS_NAME[k])
        .join("·");
      const meta = COPY.metaLine(r.version, dateOf(r.pubDate), MIN_OS[os]);
      const silicon = os === "macos" ? html`<p class="meta">${COPY.appleSiliconOnly}</p>` : "";
      return html`<div class="hero-actions"><a class="btn btn-primary btn-xl" href="${releaseHref(r.version, primaryFile(r.version, os))}" rel="${RELEASE_REL}">${COPY.getFor(OS_NAME[os])}</a><a href="/download">${COPY.otherOsFiles(others)}</a></div><p class="meta num">${meta}</p>${silicon}`;
    }
  }
}

function factsLine(): SafeHtml {
  const f = COPY.landing.facts;
  return html`<ul class="facts"><li>${f.signed}</li><li>${f.sums}</li><li>${f.noAds}</li><li>${f.free}</li></ul>`;
}

function heroBand(config: Config, m: LandingModel, os: Os | null): SafeHtml {
  const phone = m.entry.kind === "phone" ? mobileBlock(config) : "";
  // 받은 다음 할 일: 감지한 운영체제면 이 페이지의 그 운영체제 설치 방법(열려 있는 접힘)으로, 모르면 설치와 시작 절로 간다(사이트 개편 3회차).
  // 링크 글자는 한 덩어리로 줄을 바꾼다(CSS .hero .meta a)
  const how = os === null ? html`<a href="#install">${COPY.installTitle}</a>` : html`<a href="#install-${os}">${COPY.installSteps(OS_NAME[os])}</a>`;
  const warn = html`<p class="meta">${COPY.warnPreview} ${how}</p>`;
  // 히어로 안 상자는 휴대폰 안내 하나뿐이다. 운영 공지는 히어로 위 띠, 비공식 고지는 머리글 배지·바닥글과 함께 버튼 아래 메타 줄 하나다
  const svc = serviceNotice(m.notice);
  const legal = m.now === undefined ? "" : legalChangeNotice(pendingLegal(m.now));
  const top = svc === "" && legal === "" ? "" : html`<div class="notice-band"><div class="frame">${svc}${legal}</div></div>`;
  // 글 열 + 그림 열(1200 이상 나란히, 그보다 좁으면 그림이 글 아래). 그림은 바탕판 위 앱 창이다(시안 E2, 반디캠·IINA식 무대)
  const L = COPY.landing;
  const figure = shotFigure(SHOTS.jobs, L.shotJobs.a11y, L.shotJobs.body, "stage");
  return html`${top}<div class="band hero hero-split"><div class="frame"><div class="hero-text"><h1 class="hero">${COPY.siteName}</h1><p class="lead">${L.hero.body}</p>${phone}${heroActions(m.release, os)}${factsLine()}${warn}<p class="meta">${COPY.notice.short}</p></div>${figure}</div></div>`;
}

// ---- 랜딩 3. 주요 기능: 그림 줄 둘(글 + 부분 잘라 보기, 좌우를 번갈아) + 그림 없는 기능 둘 ----

function featureBlock(f: { readonly title: string; readonly body: string }, slug: string): SafeHtml {
  return html`<li class="feature"><h3>${f.title}</h3><p>${f.body}</p>${docLinkP(slug)}</li>`;
}

function featureRow(f: { readonly title: string; readonly body: string }, slug: string, figure: SafeHtml): SafeHtml {
  return html`<li class="feature-row"><div class="feature-text"><h3>${f.title}</h3><p>${f.body}</p>${docLinkP(slug)}</div>${figure}</li>`;
}

function featuresBand(): SafeHtml {
  const F = COPY.landing.features;
  const L = COPY.landing;
  const rows = html`<ul class="feature-rows">${featureRow(F.range, "range", shotFigure(SHOTS.rangeCard, L.shotRangeCard.a11y, L.shotRangeCard.body, "soft"))}${featureRow(F.resume, "jobs", shotFigure(SHOTS.jobsActive, L.shotJobsActive.a11y, L.shotJobsActive.body, "soft"))}</ul>`;
  const grid = html`<ul class="grid-feature">${featureBlock(F.download, "download")}${featureBlock(F.editors, "editors")}</ul>`;
  return html`<div class="band band-surface"><div class="frame"><h2 id="features">${L.featuresTitle}</h2>${rows}${grid}</div></div>`;
}

// ---- 랜딩 4. 개인정보와 보안 ----

function trustBand(): SafeHtml {
  const T = COPY.landing.trust;
  // 절 링크는 관련 카드 안에 둔다(받는 정보 → 처리방침, 설치 파일 확인 → 확인 방법). 격자 밖에 따로 떨어진 링크 줄이 없다(사이트 개편 3회차)
  const link = (href: string, label: string): SafeHtml => html`<p class="card-link"><a href="${href}">${label}</a></p>`;
  const card = (t: { readonly title: string; readonly body: string }, more: SafeHtml | "" = "") => html`<li class="feature"><h3>${t.title}</h3><p>${t.body}</p>${more}</li>`;
  const items = html`${card(T.collect, link("/privacy", COPY.privacyTitle))}${card(T.exclude)}${card(T.verify, link(`${INSTALL_DOC}#verify`, COPY.landing.verifyLink))}${card(T.unsigned)}`;
  return html`<div class="band"><div class="frame"><h2 id="trust">${COPY.landing.trustTitle}</h2><ul class="grid-feature help-cards">${items}</ul></div></div>`;
}

// ---- 랜딩 5. 설치와 시작 ----

/** 명령에 넣는 파일 이름: 버전을 알면 실제 이름, 모르면 자리표시 */
function fileFor(r: Release, id: LandingId): string {
  const f = LANDING_FILES.find((x) => x.id === id);
  return r.kind !== "ok" || f === undefined ? COPY.savedFile : artifactFile(r.version, f.name);
}

const installMore = (os: Os): SafeHtml => html`<p><a href="${osAnchor(os)}">${COPY.installHow(OS_NAME[os])}</a></p>`;

/**
 * 도움말 절(install-mac·install-windows)의 블록을 그대로 그린다: 문장·경고·단계가 도움말과 글자까지 같다(원천 하나, 사이트 개편 3회차).
 * 마지막 문단(설치 문서로 가는 링크)은 빼고 접힘 끝에 그 운영체제 설치 방법 링크를 단다
 */
export function helpInstallBlocks(id: "install-mac" | "install-windows"): readonly Block[] {
  const blocks = HELP.find((t) => t.id === id)?.blocks ?? [];
  const last = blocks.at(-1);
  return last?.t === "p" && last.c.some((x) => typeof x !== "string" && "a" in x) ? blocks.slice(0, -1) : blocks;
}

function macSteps(): SafeHtml {
  return html`${renderBlocks(helpInstallBlocks("install-mac"), "mac-steps")}${installMore("macos")}`;
}

function windowsSteps(): SafeHtml {
  return html`${renderBlocks(helpInstallBlocks("install-windows"), "win-steps")}${installMore("windows")}`;
}

/** Linux: 설치 문서(#appimage·#deb)와 같은 문장과 같은 세 줄 명령. 파일 이름은 버전을 알면 실제 이름이다 */
function linuxSteps(r: Release): SafeHtml {
  const appimage = fileFor(r, "appimage");
  const lines = `sudo apt install libfuse2\nchmod +x ${appimage}\n./${appimage}`;
  const apt = `sudo apt install ./${fileFor(r, "deb")}`;
  return html`<p>${COPY.linuxAppImage}</p><pre><code class="selectable">${lines}</code></pre><p>${COPY.linuxDeb}</p><pre><code class="selectable">${apt}</code></pre>${installMore("linux")}`;
}

/** 단계 카드: 번호 → 제목 → 본문 → 링크 목록(카드 바닥에 붙어 세 카드의 링크 높이가 같다). 1단계는 설치 파일 페이지가 주 링크다 */
function stepItem(n: number, s: { readonly title: string; readonly body: string }, slug: string, first?: SafeHtml): SafeHtml {
  const title = docTitle(slug);
  const doc = title === null ? "" : html`<li><a href="/docs/${slug}">${COPY.docLink(title)}</a></li>`;
  return html`<li><span class="step-no" aria-hidden="true">${String(n)}</span><h3>${s.title}</h3><p>${s.body}</p><ul class="card-links">${first === undefined ? "" : html`<li>${first}</li>`}${doc}</ul></li>`;
}

/** 단계 셋 + 운영체제 접힘 셋(감지한 OS만 서버에서 연다, spec-design §7.16) */
function installBand(r: Release, os: Os | null): SafeHtml {
  const S = COPY.landing.steps;
  const steps = html`<ol class="grid-card start-steps">${stepItem(1, S.install, "install", html`<a href="/download">${COPY.seeFiles}</a>`)}${stepItem(2, S.login, "start")}${stepItem(3, S.get, "download")}</ol>`;
  const panels: Readonly<Record<Os, SafeHtml>> = { macos: macSteps(), windows: windowsSteps(), linux: linuxSteps(r) };
  // 접힘마다 id(install-{os}): 히어로의 ‘{OS} 설치 방법’ 링크가 감지한 운영체제의 열린 접힘으로 바로 간다
  const sections = OS_ORDER.map((k) => disclosure(OS_NAME[k], panels[k], { open: os === k, id: `install-${k}` }));
  return html`<div class="band band-surface"><div class="frame"><h2 id="install">${COPY.installTitle}</h2>${steps}<h3 class="os-install-title">${COPY.landing.osInstallTitle}</h3><div class="os-install">${sections}</div></div></div>`;
}

// ---- 랜딩 6. 자주 묻는 질문(발췌: 질문 제목 링크 + 답의 첫 문단, 답의 원천은 /docs/faq 하나) ----

/** 랜딩에 발췌하는 질문 id(spec-ia §5 #5·#11·#16·#3·#6). /docs/faq의 질문 제목 {#id}와 같다 */
export const FAQ_PICKS: readonly string[] = ["whose-videos", "os", "login-info", "price", "other-channel", "update"];

/** 다른 장을 가리키는 끝 문장(‘자세한 내용은 …을 보세요.’·‘순서는 …를 보세요.’). 홈 발췌에서는 그 링크가 없어 가리킬 곳이 없으므로 뺀다 */
const POINTER_SENTENCE = /[^.]*[을를] 보세요\.$/u;

/** 답의 첫 문단을 평문으로 옮기고 끝의 가리키는 문장을 뺀다(home-faq-dangling-references, 4회차) */
export function faqAnswerText(c: Parameters<typeof inlineText>[0]): string {
  const sentences = inlineText(c).split(/(?<=\.)\s+/u);
  while (sentences.length > 1 && POINTER_SENTENCE.test(sentences.at(-1) ?? "")) sentences.pop();
  return sentences.join(" ");
}

/**
 * FAQ 장에서 FAQ_PICKS 순서대로 질문 제목과 그 바로 다음 문단(답의 첫 문단)을 찾아 두 열 목록을 만든다(짝수 개라 두 열이 같이 끝난다).
 * 카드 모양은 홈의 다른 격자와 같다: 검은 제목(h3) + 카드 바닥의 링크 한 줄(사이트 개편 5회차 home-faq-heading-style).
 * 링크 글자는 ‘답 전체 보기’이고 숨은 글자로 질문을 덧붙여 링크 이름이 카드마다 다르다(보이는 글자가 이름 앞에 온다, 2.5.3)
 * 없는 id는 건너뛴다(장이 비어 있으면 전체 보기 링크만)
 */
export function faqExcerpt(page: MdPage | undefined): SafeHtml {
  const blocks = page?.blocks ?? [];
  const items = FAQ_PICKS.flatMap((id) => {
    const at = blocks.findIndex((b) => (b.t === "h2" || b.t === "h3") && b.id === id);
    const h = blocks[at];
    if (h === undefined || (h.t !== "h2" && h.t !== "h3")) return [];
    const next = blocks[at + 1];
    // 답의 첫 문단은 평문으로 옮기고(본문 안 링크와 제목 링크가 둘이 되지 않게, 사이트 개편 3회차) 다른 장을 가리키는 끝 문장은 뺀다
    const answer = next?.t === "p" ? html`<p>${faqAnswerText(next.c)}</p>` : "";
    return [html`<li class="feature"><h3>${h.text}</h3>${answer}<p class="card-link"><a href="/docs/faq#${id}">${COPY.landing.faqMore}<span class="sr-only">: ${h.text}</span></a></p></li>`];
  });
  return html`${items.length === 0 ? "" : html`<ul class="grid-feature help-cards faq-excerpt">${items}</ul>`}<p><a href="/docs/faq">${COPY.landing.faqAll}</a></p>`;
}

function faqBand(): SafeHtml {
  return html`<div class="band"><div class="frame"><h2 id="faq">${COPY.faqTitle}</h2>${faqExcerpt(DOCS.find((d) => d.slug === "faq"))}</div></div>`;
}

// ---- 랜딩 7. 도움이 필요할 때(문서·도움말·내 기기·문의 넷) ----

function helpBand(): SafeHtml {
  // 카드 넷은 두 열 격자다. 링크 줄은 카드 바닥에 붙어 열끼리 높이가 맞는다(본문 길이와 무관). 내 기기 카드의 제목 id start는 예전 nav 주소 /#start가 갈 곳이다
  // 문의 메일 카드는 한 문단이다: 문제 보고용 정보 안내 + 쿠키·비밀번호 경고 한 번(사이트 개편 3회차)
  const card = (title: string, body: SafeHtml | string, link: SafeHtml, id = "") => html`<li class="feature"><h3${id === "" ? "" : html` id="${id}"`}>${title}</h3>${body}<p class="card-link">${link}</p></li>`;
  const p = (t: string): SafeHtml => html`<p>${t}</p>`;
  const cards = html`<ul class="grid-feature help-cards">${card(COPY.docsTitle, p(COPY.landing.helpDocs.body), html`<a href="/docs">${COPY.seeDocs}</a>`)}${card(COPY.helpTitle, p(keepJoins(COPY.landing.helpTopics.body)), html`<a href="/help">${COPY.seeHelp}</a>`)}${card(COPY.landing.devicesTitle, p(COPY.landing.devices.body), html`<a href="/me">${COPY.devicesTitle}</a>`, "start")}${card(COPY.contactMail, p(COPY.landing.contact), html`<a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a>`)}</ul>`;
  return html`<div class="band band-surface"><div class="frame"><h2 id="help">${COPY.helpSectionTitle}</h2>${cards}</div></div>`;
}

/** GET /의 응답. 늘 200, 띠 셸, 색인·OG를 켠다. 요청 헤더가 바꾸는 것은 감지 결과(강조·열림)뿐이다 */
export function renderLanding(config: Config, m: LandingModel): Response {
  const os = detectedOs(m.entry);
  const body = html`${heroBand(config, m, os)}${featuresBand()}${trustBand()}${installBand(m.release, os)}${faqBand()}${helpBand()}`;
  return htmlPage(config, 200, COPY.siteTitle, body, { shell: "band", nav: { kind: "anon" }, path: "/", index: true, og: COPY.ogDescription });
}

// ---- /download(S2) ----

/**
 * OS 카드 하나. 감지한 OS 카드만 2px 테두리 + ‘이 컴퓨터’ 배지(글자) + 채움 받기 버튼, 나머지는 그 OS 절로 가는 링크.
 * 카드 제목은 카드 묶음 제목(h2) 아래 h3이다(파일 절 h2 ‘{OS} 설치 파일’과 제목 목록에서 겹치지 않는다). 배지는 낭독에서 괄호로 갈린다
 */
function osCard(d: Ok, os: Os, current: boolean): SafeHtml {
  const name = OS_NAME[os];
  const badge = current ? html` <span class="badge"><span class="sr-only">(</span>${COPY.thisComputer}<span class="sr-only">)</span></span>` : "";
  const silicon = os === "macos" ? html`<p class="meta">${COPY.appleSiliconOnly}</p>` : "";
  const row = d.rows.find((r) => r.id === PRIMARY_ARTIFACT[os]);
  // 감지한 카드의 주 버튼은 홈과 같은 글자다. 파일 보기 링크는 모든 카드에 있다(Windows MSI 같은 다른 파일로 가는 길, 사이트 개편 3회차)
  const action =
    current && row !== undefined
      ? html`<div class="actions"><a class="btn btn-primary btn-lg" href="${releaseHref(d.version, row.file)}" rel="${RELEASE_REL}">${COPY.getFor(name)}</a></div>`
      : "";
  return html`<li class="os-card${current ? " os-card-current" : ""}"><h3 id="card-${os}">${name}${badge}</h3><p class="meta">${COPY.minOsLine(MIN_OS[os])}</p>${silicon}${action}<p class="card-link"><a href="#${os}">${COPY.seeOsFiles(name)}</a></p></li>`;
}

/**
 * 운영체제 절: h2 ‘{OS} 설치 파일’(앵커) + 표(형식·파일·받기 작은 테두리 버튼, 세 표가 같은 열 폭: kind files, 표 이름은 h2와 같아 보조 기술에만)
 * → 그 운영체제 설치 방법 링크. 첫 실행 경고 예고는 경고 창이 있는 Windows·macOS 절에만 둔다(Linux에는 경고 창이 없다)
 */
function osFiles(d: Ok, os: Os): SafeHtml | "" {
  const rows: TableRow[] = d.rows
    .filter((r) => osOfId(r.id) === os)
    .map((r) => ({ head: COPY.artifact[r.id], cells: [html`<code>${fileName(r.file)}</code>`], action: html`<a class="btn btn-sm" href="${releaseHref(d.version, r.file)}" rel="${RELEASE_REL}">${COPY.getFile(FILE_KIND[r.id])}</a>` }));
  if (rows.length === 0) return "";
  const title = COPY.osFilesTitle(OS_NAME[os]);
  const table = dataTable({ id: `files-${os}`, caption: title, captionHidden: true, head: [COPY.colKind, COPY.colFile], actions: true, rows, kind: "files" });
  const silicon = os === "macos" ? html`<p>${COPY.appleSiliconOnly}</p>` : "";
  const how = html`<a href="${osAnchor(os)}">${COPY.installHow(OS_NAME[os])}</a>`;
  const next = os === "linux" ? html`<p>${how}</p>` : html`<p>${COPY.warnPreview} ${how}</p>`;
  return html`<div class="os-files"><h3 id="${os}">${title}</h3><p class="meta">${COPY.minOsLine(MIN_OS[os])}</p>${silicon}${table}${next}</div>`;
}

/** 파일 확인(#checksums): SHA-256 표. SHA256SUMS를 읽지 못했으면 표 자리에 경고(받기 버튼은 위에 그대로) */
function fileCheck(d: Ok, order: readonly Os[]): SafeHtml {
  const rank = (r: DownloadRow): number => order.indexOf(osOfId(r.id));
  const known = [...d.rows].sort((a, b) => rank(a) - rank(b)).filter((r): r is DownloadRow & { readonly sha256: string } => r.sha256 !== null);
  const how = html`<p><a href="${INSTALL_DOC}#verify">${COPY.landing.verifyLink}</a></p>`;
  if (known.length === 0) return html`<h2 id="checksums">${COPY.landing.trust.verify.title}</h2>${notice({ tone: "warning", id: "sums-unavailable", body: COPY.sumsUnavailable })}${how}`;
  // 파일 이름은 링크가 아닌 코드 글자다(밑줄이 밑줄 문자를 가리지 않는다. 받기 버튼은 위 표에 있다)
  const rows: TableRow[] = known.map((r) => ({ head: html`<code>${fileName(r.file)}</code>`, cells: [html`<code class="selectable sha">${r.sha256}</code>`] }));
  const table = dataTable({ id: "sums-caption", caption: COPY.filesCaption(d.version), head: [COPY.colFile, "SHA-256"], rows });
  return html`<h2 id="checksums">${COPY.landing.trust.verify.title}</h2><p class="prose">${COPY.fileCheckLead}</p>${table}${how}`;
}

/**
 * 설치한 뒤(#install: 예전 설치 방법 띠의 앵커, 자기 띠): 처음 열기 → 로그인 → 받기 번호 목록 + 처음 쓰기 문서.
 * 운영체제별 설치 방법 링크는 위 파일 절마다 있어 되풀이하지 않는다. 로그인·받기 문장은 랜딩 시작 단계와 같은 키다
 */
function afterInstall(order: readonly Os[]): SafeHtml {
  const S = COPY.landing.steps;
  const start = docTitle("start");
  // 1단계는 운영체제 셋의 설치 방법을 링크 이름으로 직접 가리킨다(‘위 운영체제 절’ 같은 위치 말 대신, 사이트 개편 3회차).
  // 순서는 카드·파일 절·SHA 표와 같다(감지한 운영체제 먼저, 5회차 download-os-order-and-linux-step)
  const how = order.map((k, i) => html`${i === 0 ? "" : " · "}<a href="${osAnchor(k)}">${COPY.installHow(OS_NAME[k])}</a>`);
  const open = html`<li><strong>${COPY.afterInstallOpen.title}</strong>: ${COPY.afterInstallOpen.body} ${how}</li>`;
  const steps = [open, ...[S.login, S.get].map((s) => html`<li><strong>${s.title}</strong>: ${s.body}</li>`)];
  return html`<div class="band band-surface"><div class="frame"><h2 id="install">${COPY.afterInstallTitle}</h2><p class="prose">${COPY.afterInstall}</p><ol class="steps prose">${steps}</ol>${start === null ? "" : html`<p><a href="/docs/start">${COPY.docLink(start)}</a></p>`}</div></div>`;
}

/**
 * GET /download의 응답(ADR-0045): 띠 셸. h1 설치 파일 + 최신 버전 줄 → OS 카드 셋 → 운영체제별 파일 표 → 파일 확인 → 설치 방법. 늘 200, 색인·OG
 */
export function renderDownload(config: Config, m: DownloadModel): Response {
  const os = detectedOs(m.entry);
  const phone = m.entry.kind === "phone" ? mobileBlock(config) : "";
  const d = m.downloads;
  const h1 = html`<h1>${COPY.downloadsTitle}</h1>`;
  let body: SafeHtml;
  if (d.kind !== "ok") {
    const state =
      d.kind === "none"
        ? html`<p>${COPY.noRelease}</p><div class="actions">${linkButton("/docs", COPY.seeDocs, { lg: true })}</div>`
        : notice({ tone: "warning", id: "release-unavailable", body: COPY.releaseUnavailable });
    body = html`<div class="band"><div class="frame">${h1}${phone}${state}</div></div>${afterInstall(cardOrder(os))}`;
  } else {
    // 카드·파일 절·SHA 표·설치한 뒤 링크가 모두 한 순서다(감지한 운영체제 먼저, 나머지는 OS_ORDER, 사이트 개편 5회차)
    const order = cardOrder(os);
    const cards = html`<h2 id="os" class="sr-only">${COPY.osCardsTitle}</h2><ul class="grid-card os-cards">${order.map((k) => osCard(d, k, os === k))}</ul>`;
    const top = html`<div class="band"><div class="frame">${h1}<p class="meta num">${COPY.latestLine(d.version, dateOf(d.pubDate))}</p>${phone}${cards}</div></div>`;
    // 운영체제 절 셋은 h2 하나 아래 h3다(띠 h2와 크기가 둘로 갈리지 않는다, 사이트 개편 3회차)
    const files = html`<div class="band band-surface"><div class="frame"><h2 id="files">${COPY.osFilesSection}</h2>${order.map((k) => osFiles(d, k))}</div></div>`;
    const check = html`<div class="band"><div class="frame">${fileCheck(d, order)}</div></div>`;
    body = html`${top}${files}${check}${afterInstall(order)}`;
  }
  return htmlPage(config, 200, COPY.downloadsTitle, body, { shell: "band", nav: { kind: "anon" }, path: "/download", index: true, og: COPY.downloadOg });
}
