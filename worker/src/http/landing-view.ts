// 랜딩(/)·설치 파일(/download) 렌더러(docs/design/system/web.md §5, ADR-0038·0040·0045, spec-design S1·S2). 순수 함수: 모든 출력은 HTML 태그드 템플릿을 거친다.
// 랜딩 순서(ADR-0801): 서비스 공지 → 히어로(제목·한 줄·휴대폰 안내·주 버튼·메타 한 줄·앱 화면) → 기능 셋. 설치 방법과 도움말은 /docs가 맡는다.
// 공개 페이지라 로그인 여부와 무관하다(쿠키를 읽지 않는다, ADR-0041). 내 기기·웹 로그인은 /me(me-view.ts)가 맡는다.
// 채움 버튼은 응답당 하나 이하다: 랜딩은 감지한 OS의 [{OS}용 다운로드], /download는 감지한 OS 카드의 다운로드 하나. 감지에 실패하면 0개다.
// 감지(entryContext)는 강조와 열림, /download 카드 셋의 순서(감지한 OS가 맨 앞, ADR-0045 사이트 개편 2회차)만 바꾼다. 행·절을 숨기지 않는다.
// 카드 순서는 서버가 DOM 자체를 바꾼다(CSS order는 낭독·초점 순서와 화면 순서를 어긋나게 한다, WCAG 1.3.2·2.4.3).
// 스크립트·인라인 스타일 0개(CSP). 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(`landing.ts`는 타입으로만, 계약 §2.1).
import type { Config } from "../config";
import type { EntryContext } from "../core/entry";
import { LINE_DIR, type ReleaseLine } from "../core/keys";
import { html, type SafeHtml } from "../core/html";
import { artifactFile, detectedOs, LANDING_FILES, type LandingFile, type LandingId, MIN_OS, OS_NAME, PRIMARY_ARTIFACT } from "../core/landing";
import type { Notice } from "../core/notice";
import { COPY } from "./copy";
import { formatDate } from "./format";
import { CHANGES_SLUG, docOf } from "./docs-view";
import type { DownloadRow, Downloads, Release } from "./landing";
import { htmlPage } from "./layout";
import { legalChangeNotice, pendingLegal } from "./legal-change";
import { icon } from "./icon";
import { type FigureShotName, type ShotFrame, shotFigure as figureOf, shotPicture } from "./shot";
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

/** 운영체제 기본 순서. /download는 감지한 OS를 앞으로 옮긴다(cardOrder) */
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

const releaseHref = (line: ReleaseLine, version: string, file: string): string => `/${LINE_DIR[line]}/${version}/${file}`;

/** 그 운영체제의 파일이 온 줄과 버전·날짜(구현 중 변경 138). 맥 줄이 없으면 맥도 기본 줄이고, 맥 줄을 읽지 못했으면 맥은 null이다 */
interface Shown {
  readonly line: ReleaseLine;
  readonly version: string;
  readonly pubDate: string | null;
}
function shownFor(d: Ok, os: Os | null): Shown | null {
  if (os !== "macos" || d.mac === undefined) return { line: "main", version: d.version, pubDate: d.pubDate };
  return d.mac.kind === "ok" ? { line: "mac", version: d.mac.version, pubDate: d.mac.pubDate } : null;
}

const latestOf = (s: Shown, more: SafeHtml | "" = ""): SafeHtml => html`<p class="meta num">${COPY.latestLine(s.version, dateOf(s.pubDate))}${more}</p>`;
/** 최신 버전 줄 끝의 릴리스 노트 링크. 글자는 그 장의 제목이다 */
const changesLink = (): SafeHtml | "" => {
  const page = docOf(CHANGES_SLUG);
  return page === undefined ? "" : html` · <a href="/docs/${page.slug}">${page.title}</a>`;
};

/** 파일 이름의 끊는 자리: ‘_’·‘-’·‘.’ 뒤에만 줄을 바꿀 수 있다(글자 중간에서 끊겨 확장자가 갈라지지 않게) */
function fileName(name: string): SafeHtml {
  // ‘_’·‘-’ 뒤에서만 끊는다: 버전(0.2.0)과 확장자(.exe)는 앞 조각에 붙어 있다(4회차, ‘.m / si’처럼 갈리지 않게)
  const parts = name.split(/(?<=[_-])(?<!x86_)/);
  return html`${parts.map((p, i) => (i === 0 ? html`${p}` : html`<wbr>${p}`))}`;
}

/** /download 순서: 감지한 OS가 맨 앞(큰 판·해시 표), 나머지는 기본 순서 */
const cardOrder = (os: Os | null): readonly Os[] => (os === null ? OS_ORDER : [os, ...OS_ORDER.filter((k) => k !== os)]);

const osOfId = (id: LandingId): Os => LANDING_FILES.find((f) => f.id === id)?.os ?? "linux";

const primaryFile = (version: string, os: Os): string => {
  const f = LANDING_FILES.find((x) => x.id === PRIMARY_ARTIFACT[os]);
  return artifactFile(version, f?.name ?? "");
};

// ---- 공통: 휴대폰 안내 ----

/** 휴대폰 안내: 운영 공지(회색 알림 상자)와 모양이 다른 흰 카드. 히어로 제목·소개 아래에 둔다(4회차: 제목이 첫 화면 아래로 밀리지 않게) */
function mobileBlock(config: Config): SafeHtml {
  // 설명은 입력의 도움말(form-help, aria-describedby)이다: 낭독기가 입력에 들어가면 이 칸이 왜 있는지 함께 읽는다(관리 화면 입력과 같은 마크업, 사이트 개편 5회차)
  const address = field({ id: "page-address", name: "page-address", label: COPY.pageAddress, help: COPY.mobileHint, value: `${config.publicOrigin}/`, readonly: true, mono: true });
  return html`<div class="mobile-card" id="mobile"><p class="mobile-title">${icon("monitor")}${COPY.mobileBlock}</p>${address}</div>`;
}

// ---- 그림(ADR-0040) ----

/**
 * 랜딩 그림 표(spec-design §8.1, 2026-12-17 시안 E2·E3): 히어로는 파랑 바탕판 위의 채널 화면 창(2026-12-28),
 * 기능 줄은 부분 잘라 보기(다운로드 창의 구간 부분, 일시정지한 카드 둘, 편집자 목록)
 */
export const SHOTS: { readonly home: FigureShotName; readonly rangeCard: FigureShotName; readonly jobsActive: FigureShotName; readonly editors: FigureShotName } = {
  home: "shot-home",
  rangeCard: "shot-range-card",
  jobsActive: "shot-jobs-active",
  editors: "shot-editors",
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

// ---- 랜딩 2. 히어로: 제목 · 한 줄 · 받기 버튼 · 메타 한 줄 · 큰 앱 화면 ----

/** 최소 버전 한 줄. macOS·Linux는 받을 수 있는 CPU도 적는다 */
function needLine(os: Os): string {
  if (os === "macos") return COPY.landing.macNeed(MIN_OS[os]);
  if (os === "linux") return COPY.landing.linuxNeed(MIN_OS[os]);
  return COPY.minOsLine(MIN_OS[os]);
}

/** 주 버튼과 그 아래 메타 한 줄(최소 버전 · 무료 · 다른 운영체제). 감지 실패·릴리스 없음이면 테두리 버튼 하나 */
function heroActions(r: Release, os: Os | null): SafeHtml {
  switch (r.kind) {
    case "none":
      return html`<p>${COPY.noRelease}</p><div class="hero-actions">${linkButton("/docs", COPY.seeDocs, { lg: true })}</div>`;
    case "unavailable":
      return html`${notice({ tone: "warning", id: "release-unavailable", body: COPY.releaseUnavailable })}<div class="hero-actions">${linkButton("/download", COPY.seeFiles, { lg: true })}</div>`;
    case "ok": {
      if (os === null) return html`<div class="hero-actions">${linkButton("/download", COPY.seeFiles, { lg: true })}</div>`;
      const need = needLine(os);
      return html`<div class="hero-actions"><a class="btn btn-primary btn-xl" href="${releaseHref(r.line ?? "main", r.version, primaryFile(r.version, os))}" rel="${RELEASE_REL}">${COPY.getFor(OS_NAME[os])}</a></div><p class="meta">${need} · ${COPY.landing.free} · <a href="/download">${COPY.landing.otherOs}</a></p>`;
    }
  }
}

function heroBand(config: Config, m: LandingModel, os: Os | null): SafeHtml {
  const phone = m.entry.kind === "phone" ? mobileBlock(config) : "";
  const svc = serviceNotice(m.notice);
  const legal = m.now === undefined ? "" : legalChangeNotice(pendingLegal(m.now));
  const top = svc === "" && legal === "" ? "" : html`<div class="notice-band"><div class="frame">${svc}${legal}</div></div>`;
  const L = COPY.landing;
  const figure = shotFigure(SHOTS.home, L.shotHome.a11y, L.shotHome.body, "stage");
  return html`${top}<div class="home-hero"><div class="frame"><h1 class="jumbo">${L.hero.title[0]}<br>${L.hero.title[1]}</h1><p class="lead">${L.hero.body}</p>${phone}${heroActions(m.release, os)}${figure}</div></div>`;
}

// ---- 랜딩 3. 기능 셋: 큰 카드(제목 + 한 문장 + 그림) ----

function featuresBand(): SafeHtml {
  const L = COPY.landing;
  const F = L.features;
  const card = (f: { readonly title: string; readonly body: string }, figure: SafeHtml, wide = false): SafeHtml => html`<li class="tile${wide ? " tile-wide" : ""}"><div><h3>${f.title}</h3><p>${f.body}</p></div>${figure}</li>`;
  const range = shotFigure(SHOTS.rangeCard, L.shotRangeCard.a11y, L.shotRangeCard.body, "soft");
  const active = shotFigure(SHOTS.jobsActive, L.shotJobsActive.a11y, L.shotJobsActive.body, "soft");
  const editors = shotFigure(SHOTS.editors, L.shotEditors.a11y, L.shotEditors.body, "soft");
  return html`<div class="home-features"><div class="frame"><h2 id="features" class="sr-only">${L.featuresTitle}</h2><ul class="tiles">${card(F.range, range)}${card(F.resume, active)}${card(F.editors, editors, true)}</ul></div></div>`;
}

/** GET /의 응답. 늘 200, 띠 셸, 색인·OG를 켠다. 요청 헤더가 바꾸는 것은 감지 결과(주 버튼)뿐이다 */
export function renderLanding(config: Config, m: LandingModel): Response {
  const os = detectedOs(m.entry);
  return htmlPage(config, 200, COPY.siteTitle, html`${heroBand(config, m, os)}${featuresBand()}`, { shell: "band", nav: { kind: "anon" }, path: "/", index: true, og: COPY.ogDescription });
}

// ---- /download(S2, ADR-0816): 큰 판(이 컴퓨터용 단추 + 앱 그림) → 다른 운영체제 목록 → 접힌 SHA-256 ----

/** 그 운영체제의 설치 파일 링크들. 주 파일이 앞이다 */
function fileLinks(d: Ok, os: Os, s: Shown): readonly SafeHtml[] {
  return d.rows.filter((r) => osOfId(r.id) === os).map((r) => html`<a href="${releaseHref(s.line, s.version, r.file)}" rel="${RELEASE_REL}">${COPY.getFile(FILE_KIND[r.id])}</a>`);
}

const howLink = (os: Os): SafeHtml => html`<a href="${osAnchor(os)}">${COPY.installHow(OS_NAME[os])}</a>`;

/**
 * 큰 판이 다루지 않는 운영체제: 이름 · 최소 버전 · 파일마다 링크 한 줄 · 설치 방법.
 * 맥과 나머지의 버전이 다르면(137) 위 판(top)과 버전이 다른 칸에 그 칸의 최신 버전 줄을 더 보인다: 위 줄이 모든 칸의 버전으로 읽히지 않게.
 * 맥 줄을 읽지 못했으면 링크 자리에 경고다(맥으로 들어온 화면은 큰 판의 경고가 대신한다)
 */
function osItem(d: Ok, os: Os, top: Shown | null): SafeHtml {
  const s = shownFor(d, os);
  const ver = s === null || s.version === top?.version ? "" : latestOf(s);
  const files = s === null ? notice({ tone: "warning", id: "mac-unavailable", body: COPY.releaseUnavailable }) : html`<ul class="os-files">${fileLinks(d, os, s).map((a) => html`<li>${a}</li>`)}</ul>`;
  return html`<li class="os-item"><h3 id="${os}">${OS_NAME[os]}</h3><p class="meta">${needLine(os)}</p>${ver}${files}<p>${howLink(os)}</p></li>`;
}

/**
 * 파일 확인(접힘): 값이 필요한 사람만 연다. SHA256SUMS를 읽지 못했으면 표 자리에 경고(받기 버튼은 위에 그대로).
 * 표 이름에 버전이 있으므로 맥과 나머지의 버전이 다르면 표를 둘로 나눈다(137). 한쪽 해시만 읽지 못했을 때도 나눠 그쪽에만 경고한다
 */
function fileCheck(d: Ok, order: readonly Os[]): SafeHtml {
  const rank = (r: DownloadRow): number => order.indexOf(osOfId(r.id));
  const sorted = [...d.rows].sort((a, b) => rank(a) - rank(b));
  const how = html`<p><a href="${INSTALL_DOC}#verify">${COPY.landing.verifyLink}</a></p>`;
  const table = (rows: readonly DownloadRow[], version: string, suffix: string): SafeHtml => {
    const known: TableRow[] = rows.flatMap((r) => (r.sha256 === null ? [] : [{ head: html`<code>${fileName(r.file)}</code>`, cells: [html`<code class="selectable sha">${r.sha256}</code>`] }]));
    return known.length === 0 ? notice({ tone: "warning", id: `sums-unavailable${suffix}`, body: COPY.sumsUnavailable }) : dataTable({ id: `sums-caption${suffix}`, caption: COPY.filesCaption(version), head: [COPY.colFile, "SHA-256"], rows: known });
  };
  const isMac = (r: DownloadRow): boolean => osOfId(r.id) === "macos";
  const mac = shownFor(d, "macos");
  const lost = (rows: readonly DownloadRow[]): boolean => rows.some((r) => r.sha256 === null);
  const macRows = sorted.filter(isMac);
  const rest = sorted.filter((r) => !isMac(r));
  let tables: SafeHtml = table(sorted, d.version, "");
  // 둘 다 읽지 못했으면 같은 경고를 두 번 그리지 않는다
  if (mac?.line === "mac" && macRows.length > 0 && (lost(macRows) !== lost(rest) || (mac.version !== d.version && !lost(rest)))) {
    const ofMac = table(macRows, mac.version, "-mac");
    const ofRest = table(rest, d.version, "");
    // 맨 앞 운영체제의 표가 먼저다(카드와 같은 순서)
    tables = order[0] === "macos" ? html`${ofMac}${ofRest}` : html`${ofRest}${ofMac}`;
  }
  return disclosure(COPY.landing.verifyTitle, html`${tables}${how}`, { id: "checksums" });
}

/** GET /download의 응답(ADR-0045). 늘 200, 색인·OG */
export function renderDownload(config: Config, m: DownloadModel): Response {
  const os = detectedOs(m.entry);
  const phone = m.entry.kind === "phone" ? mobileBlock(config) : "";
  const d = m.downloads;
  let top: SafeHtml;
  let rest: SafeHtml | "" = "";
  if (d.kind === "ok") {
    const main = os === null ? undefined : d.rows.find((r) => r.id === PRIMARY_ARTIFACT[os]);
    const shown = shownFor(d, os);
    const button = os === null || main === undefined || shown === null ? "" : html`<div class="hero-actions"><a class="btn btn-primary btn-xl" href="${releaseHref(shown.line, shown.version, main.file)}" rel="${RELEASE_REL}">${COPY.getFor(OS_NAME[os])}</a></div>`;
    const version = shown === null ? notice({ tone: "warning", id: "release-unavailable", body: COPY.releaseUnavailable }) : latestOf(shown, changesLink());
    // 이 컴퓨터의 나머지 파일(MSI·deb)은 단추 아래 한 줄에 둔다. 큰 단추와 같은 파일은 되풀이하지 않는다
    const others = os === null || shown === null ? [] : fileLinks({ ...d, rows: d.rows.filter((r) => r.id !== PRIMARY_ARTIFACT[os]) }, os, shown);
    const mine = os === null ? "" : html`<p class="meta">${needLine(os)} · ${howLink(os)}${others.map((a) => html` · ${a}`)}</p>`;
    top = html`${phone}${button}${version}${mine}`;
    const order = cardOrder(os);
    const otherOses = order.filter((k) => k !== os);
    rest = html`<h2 id="os" class="group-title">${os === null ? COPY.osCardsTitle : COPY.landing.otherOs}</h2><ul class="os-items">${otherOses.map((k) => osItem(d, k, shown))}</ul><p class="meta">${COPY.warnPreview}</p>${fileCheck(d, order)}`;
  } else {
    const state =
      d.kind === "none"
        ? html`<p>${COPY.noRelease}</p><div class="hero-actions">${linkButton("/docs", COPY.seeDocs, { lg: true })}</div>`
        : notice({ tone: "warning", id: "release-unavailable", body: COPY.releaseUnavailable });
    top = html`${phone}${state}`;
  }
  const shot = html`<div class="hero-panel-shot">${shotPicture(SHOTS.home, { alt: COPY.landing.shotHome.a11y, lazy: false })}</div>`;
  const body = html`<div class="frame page-download"><div class="hero-panel hero-panel-download"><div class="hero-panel-text"><h1>${COPY.downloadsTitle}</h1>${top}</div>${shot}</div>${rest}</div>`;
  return htmlPage(config, 200, COPY.downloadsTitle, body, { shell: "band", nav: { kind: "anon" }, path: "/download", index: true, og: COPY.downloadOg });
}
