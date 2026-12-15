// 랜딩(/)·설치 파일(/download) 렌더러(docs/design/system/web.md §5, ADR-0038·0040·0045, spec-design S1·S2). 순수 함수: 모든 출력은 HTML 태그드 템플릿을 거친다.
// 랜딩 DOM 순서(ADR-0038): 휴대폰 안내 → 서비스 공지 → 히어로(h1·요지·비공식 고지·주 버튼·버전 줄·사실 줄·경고 예고) → 걸친 그림 →
// 주요 기능 → 개인정보와 보안 → 설치와 시작(단계 셋 + 운영체제 접힘 셋) → 내 기기 관리(#start) → 자주 묻는 질문 → 도움이 필요할 때 → 마무리.
// 공개 페이지라 로그인 여부와 무관하다(쿠키를 읽지 않는다, ADR-0041). 내 기기·웹 로그인은 /me(me-view.ts)가 맡는다.
// 채움 버튼은 응답당 하나 이하다: 랜딩은 감지한 OS의 [{OS}용 받기], /download는 감지한 OS 카드의 받기 하나. 감지에 실패하면 0개다.
// 감지(entryContext)는 강조와 열림만 바꾼다. 행·절을 숨기거나 순서를 바꾸지 않는다(같은 주소 같은 구조, WCAG 3.2.3).
// 스크립트·인라인 스타일 0개(CSP). 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(`landing.ts`는 타입으로만, 계약 §2.1).
import type { Config } from "../config";
import type { EntryContext } from "../core/entry";
import { html, type SafeHtml } from "../core/html";
import { artifactFile, detectedOs, LANDING_FILES, type LandingFile, type LandingId, MIN_OS, OS_NAME, PRIMARY_ARTIFACT } from "../core/landing";
import type { Notice } from "../core/notice";
import { type AssetName, assetPath } from "./assets";
import { COPY } from "./copy";
import { DOCS } from "./docs.generated";
import { formatDate } from "./format";
import type { DownloadRow, Downloads, Release } from "./landing";
import { htmlPage } from "./layout";
import type { MdPage } from "./markup";
import { dataTable, disclosure, field, linkButton, notice, rowHead } from "./ui";

type Os = LandingFile["os"];
type Ok = Extract<Downloads, { kind: "ok" }>;

export interface LandingModel {
  readonly entry: EntryContext;
  /** latest.json 요약(히어로의 주 버튼·버전 줄) */
  readonly release: Release;
  /** 서비스 공지(R2 service/notice.json). 없거나 만료면 null */
  readonly notice: Notice | null;
}

export interface DownloadModel {
  readonly entry: EntryContext;
  /** 설치 파일 표(latest.json + SHA256SUMS) */
  readonly downloads: Downloads;
}

/** 운영체제 순서는 고정이다(감지한 OS를 앞으로 옮기지 않는다) */
const OS_ORDER: readonly Os[] = ["macos", "windows", "linux"];

/** 받기 버튼 글자에 넣는 파일 형식(산출물 이름의 끝, 코드 상수) */
const FILE_KIND: Readonly<Record<LandingId, string>> = { dmg: "dmg", setup: "setup.exe", msi: "msi", appimage: "AppImage", deb: "deb" };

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

function mobileBlock(config: Config): SafeHtml {
  const address = field({ id: "page-address", name: "page-address", label: COPY.pageAddress, value: `${config.publicOrigin}/`, readonly: true, mono: true });
  return notice({ tone: "info", icon: "monitor", id: "mobile", body: html`<p>${COPY.mobileBlock}</p>${address}<p>${COPY.mobileHint}</p>` });
}

// ---- 그림(ADR-0040) ----

/** 그림 한 벌: 라이트·다크 에셋과 원본 픽셀 크기. narrow는 599 이하에서 쓰는 잘라 낸 판(있을 때만) */
interface ShotSet {
  readonly light: AssetName;
  readonly dark: AssetName;
  readonly w: number;
  readonly h: number;
  readonly narrow?: { readonly light: AssetName; readonly dark: AssetName; readonly w: number; readonly h: number };
}

/** 그림 표. 에셋 이름과 픽셀 크기는 worker/assets와 ASSET_FILES가 정한다(spec-design §8.1) */
export const SHOTS: { readonly jobs: ShotSet; readonly range: ShotSet } = {
  jobs: { light: "og.png", dark: "og.png", w: 1200, h: 630 },
  range: { light: "og.png", dark: "og.png", w: 1200, h: 630 },
};

/** figure > picture(휴대폰 판 → 다크 → 라이트 img) + 캡션. 히어로 그림만 그림자 틀과 즉시 읽기, 나머지는 lazy */
export function shotFigure(s: ShotSet, alt: string, caption: string, o: { hero?: boolean } = {}): SafeHtml {
  const n = s.narrow;
  const narrow =
    n === undefined
      ? ""
      : html`<source media="(max-width: 599px) and (prefers-color-scheme: dark)" srcset="${assetPath(n.dark)}" width="${n.w}" height="${n.h}"><source media="(max-width: 599px)" srcset="${assetPath(n.light)}" width="${n.w}" height="${n.h}">`;
  const dark = s.dark === s.light ? "" : html`<source media="(prefers-color-scheme: dark)" srcset="${assetPath(s.dark)}">`;
  const lazy = o.hero === true ? "" : html` loading="lazy"`;
  return html`<figure class="shot${o.hero === true ? " shot-hero" : ""}"><picture>${narrow}${dark}<img src="${assetPath(s.light)}" width="${s.w}" height="${s.h}" alt="${alt}"${lazy}></picture><figcaption>${caption}</figcaption></figure>`;
}

// ---- 랜딩 1. 서비스 공지(S11) ----

/** 공지 배너: info는 정보, warn은 경고, block은 위험(alert). 글은 평문 그대로(이스케이프만). 주 버튼은 숨기지 않는다 */
function serviceNotice(n: Notice | null): SafeHtml | "" {
  if (n === null) return "";
  const tone = n.level === "block" ? "danger" : n.level === "warn" ? "warning" : "info";
  return notice({ tone, id: "service-notice", body: n.text });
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
      return html`<div class="hero-actions"><a class="btn btn-primary btn-xl" href="${releaseHref(r.version, primaryFile(r.version, os))}">${COPY.getFor(OS_NAME[os])}</a><a href="/download">${COPY.otherOsFiles(others)}</a></div><p class="meta num">${meta}</p>${silicon}`;
    }
  }
}

function factsLine(): SafeHtml {
  const f = COPY.landing.facts;
  return html`<ul class="facts"><li>${f.signed}</li><li>${f.sums}</li><li>${f.noAds}</li><li>${f.free}</li></ul>`;
}

function heroBand(config: Config, m: LandingModel, os: Os | null): SafeHtml {
  const phone = m.entry.kind === "phone" ? mobileBlock(config) : "";
  const install = docTitle("install");
  const warn = html`<p class="meta">${COPY.warnPreview}${install === null ? "" : html` <a href="${INSTALL_DOC}">${COPY.docLink(install)}</a>`}</p>`;
  return html`<div class="band hero hero-straddle"><div class="frame">${phone}${serviceNotice(m.notice)}<h1 class="hero">${COPY.siteName}</h1><p class="lead">${COPY.landing.hero.body}</p>${notice({ tone: "info", id: "unofficial", body: COPY.notice.short })}${heroActions(m.release, os)}${factsLine()}${warn}</div></div>`;
}

// ---- 랜딩 3. 주요 기능(걸친 히어로 그림이 이 띠의 첫 자식) ----

function featureBlock(f: { readonly title: string; readonly body: string }, slug: string): SafeHtml {
  return html`<li class="feature"><h3>${f.title}</h3><p>${f.body}</p>${docLinkP(slug)}</li>`;
}

function featuresBand(): SafeHtml {
  const F = COPY.landing.features;
  const L = COPY.landing;
  const hero = shotFigure(SHOTS.jobs, L.shotJobs.a11y, L.shotJobs.body, { hero: true });
  const grid = html`<ul class="grid-feature">${featureBlock(F.download, "download")}${featureBlock(F.range, "range")}${featureBlock(F.resume, "jobs")}${featureBlock(F.editors, "editors")}</ul>`;
  return html`<div class="band band-surface after-straddle"><div class="frame">${hero}<h2 id="features">${L.featuresTitle}</h2>${grid}${shotFigure(SHOTS.range, L.shotRange.a11y, L.shotRange.body)}</div></div>`;
}

// ---- 랜딩 4. 개인정보와 보안 ----

function trustBand(): SafeHtml {
  const T = COPY.landing.trust;
  const items = [T.collect, T.exclude, T.verify, T.unsigned].map((t) => html`<li class="feature"><h3>${t.title}</h3><p>${t.body}</p></li>`);
  const links = html`<ul class="doc-links"><li><a href="/privacy">${COPY.privacyTitle}</a></li><li><a href="${INSTALL_DOC}#verify">${COPY.landing.verifyLink}</a></li></ul>`;
  return html`<div class="band"><div class="frame"><h2 id="trust">${COPY.landing.trustTitle}</h2><ul class="grid-feature">${items}</ul>${links}</div></div>`;
}

// ---- 랜딩 5. 설치와 시작 ----

/** 명령에 넣는 파일 이름: 버전을 알면 실제 이름, 모르면 자리표시 */
function fileFor(r: Release, id: LandingId): string {
  const f = LANDING_FILES.find((x) => x.id === id);
  return r.kind !== "ok" || f === undefined ? COPY.savedFile : artifactFile(r.version, f.name);
}

const installMore = (os: Os): SafeHtml => html`<p><a href="${osAnchor(os)}">${COPY.installHow(OS_NAME[os])}</a></p>`;

function macSteps(): SafeHtml {
  return html`<p>${COPY.macDamaged}</p><ol class="steps"><li>${COPY.macMove}</li><li>${COPY.macOpenAnyway}</li><li>${COPY.macTerminal}</li></ol><pre tabindex="0"><code class="selectable">${COPY.macXattr}</code></pre><p>${COPY.macXattrNote}</p>${installMore("macos")}`;
}

function windowsSteps(): SafeHtml {
  return html`${notice({ tone: "warning", id: "win-sac", body: COPY.winSac })}<ol class="steps"><li>${COPY.winSmartScreen}</li></ol>${installMore("windows")}`;
}

function linuxSteps(r: Release): SafeHtml {
  const chmod = `chmod +x ${fileFor(r, "appimage")}`;
  const apt = `sudo apt install ./${fileFor(r, "deb")}`;
  return html`<p>${COPY.linuxAppImage}</p><pre tabindex="0"><code class="selectable">${chmod}</code></pre><p>${COPY.linuxDeb}</p><pre tabindex="0"><code class="selectable">${apt}</code></pre>${installMore("linux")}`;
}

function stepItem(n: number, s: { readonly title: string; readonly body: string }, slug: string): SafeHtml {
  return html`<li><span class="step-no" aria-hidden="true">${String(n)}</span><h3>${s.title}</h3><p>${s.body}</p>${docLinkP(slug)}</li>`;
}

/** 단계 셋 + 운영체제 접힘 셋(감지한 OS만 서버에서 연다, spec-design §7.16) */
function installBand(r: Release, os: Os | null): SafeHtml {
  const S = COPY.landing.steps;
  const steps = html`<ol class="grid-card start-steps">${stepItem(1, { title: COPY.installNav, body: S.install.body }, "install")}${stepItem(2, S.login, "start")}${stepItem(3, S.get, "download")}</ol>`;
  const panels: Readonly<Record<Os, SafeHtml>> = { macos: macSteps(), windows: windowsSteps(), linux: linuxSteps(r) };
  const sections = OS_ORDER.map((k) => disclosure(OS_NAME[k], panels[k], { open: os === k }));
  return html`<div class="band band-surface"><div class="frame"><h2 id="install">${COPY.installTitle}</h2>${steps}<h3 class="os-install-title">${COPY.landing.osInstallTitle}</h3><div class="os-install">${sections}</div></div></div>`;
}

// ---- 랜딩 6. 내 기기 관리(#start: 예전 nav 주소 /#start가 갈 곳) ----

function devicesBand(): SafeHtml {
  return html`<div class="band"><div class="frame"><h2 id="start">${COPY.landing.devicesTitle}</h2><p class="prose">${COPY.landing.devices.body}</p><div class="actions">${linkButton("/me", COPY.devicesTitle, { lg: true })}</div></div></div>`;
}

// ---- 랜딩 7. 자주 묻는 질문(발췌: 질문 제목 링크만, 답의 원천은 /docs/faq 하나) ----

/** 랜딩에 발췌하는 질문 id(spec-ia §5 #5·#11·#16·#3·#6). /docs/faq의 질문 제목 {#id}와 같다 */
export const FAQ_PICKS: readonly string[] = ["whose-videos", "os", "login-info", "price", "other-channel"];

/** FAQ 장에서 FAQ_PICKS 순서대로 질문 제목을 찾아 링크 목록을 만든다. 없는 id는 건너뛴다(장이 비어 있으면 전체 보기 링크만) */
export function faqExcerpt(page: MdPage | undefined): SafeHtml {
  const heads = (page?.blocks ?? []).flatMap((b) => (b.t === "h2" || b.t === "h3" ? [b] : []));
  const items = FAQ_PICKS.flatMap((id) => {
    const h = heads.find((x) => x.id === id);
    return h === undefined ? [] : [html`<li><a href="/docs/faq#${id}">${h.text}</a></li>`];
  });
  return html`${items.length === 0 ? "" : html`<ul class="doc-links">${items}</ul>`}<p><a href="/docs/faq">${COPY.landing.faqAll}</a></p>`;
}

function faqBand(): SafeHtml {
  return html`<div class="band band-surface"><div class="frame"><h2 id="faq">${COPY.faqTitle}</h2>${faqExcerpt(DOCS.find((d) => d.slug === "faq"))}</div></div>`;
}

// ---- 랜딩 8. 도움이 필요할 때 + 마무리 ----

function helpBand(): SafeHtml {
  const card = (title: string, body: string, link: SafeHtml) => html`<li><h3>${title}</h3><p>${body}</p><p>${link}</p></li>`;
  const cards = html`<ul class="grid-card help-cards">${card(COPY.docsTitle, COPY.landing.helpDocs.body, html`<a href="/docs">${COPY.seeDocs}</a>`)}${card(COPY.helpTitle, COPY.landing.helpTopics.body, html`<a href="/help">${COPY.seeHelp}</a>`)}${card(COPY.contactMail, COPY.landing.contact, html`<a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a>`)}</ul>`;
  return html`<div class="band"><div class="frame"><h2 id="help">${COPY.helpSectionTitle}</h2>${cards}<p class="prose">${COPY.reportHelp}</p><div class="actions">${linkButton("/download", COPY.seeFiles, { lg: true })}</div></div></div>`;
}

/** GET /의 응답. 늘 200, 띠 셸, 색인·OG를 켠다. 요청 헤더가 바꾸는 것은 감지 결과(강조·열림)뿐이다 */
export function renderLanding(config: Config, m: LandingModel): Response {
  const os = detectedOs(m.entry);
  const body = html`${heroBand(config, m, os)}${featuresBand()}${trustBand()}${installBand(m.release, os)}${devicesBand()}${faqBand()}${helpBand()}`;
  return htmlPage(config, 200, COPY.siteTitle, body, { shell: "band", nav: { kind: "anon" }, path: "/", index: true, og: COPY.ogDescription });
}

// ---- /download(S2) ----

/** OS 카드 하나. 감지한 OS 카드만 2px 테두리 + ‘이 컴퓨터’ 배지(글자) + 채움 받기 버튼, 나머지는 그 OS 절로 가는 링크 */
function osCard(d: Ok, os: Os, current: boolean): SafeHtml {
  const name = OS_NAME[os];
  const badge = current ? html` <span class="badge">${COPY.thisComputer}</span>` : "";
  const silicon = os === "macos" ? html`<p class="meta">${COPY.appleSiliconOnly}</p>` : "";
  const row = d.rows.find((r) => r.id === PRIMARY_ARTIFACT[os]);
  const action =
    current && row !== undefined
      ? html`<div class="actions">${linkButton(releaseHref(d.version, row.file), COPY.getFile(FILE_KIND[row.id]), { primary: true, lg: true })}</div>`
      : html`<p><a href="#${os}">${COPY.seeOsFiles(name)}</a></p>`;
  return html`<li class="os-card${current ? " os-card-current" : ""}"><h2 id="card-${os}">${name}${badge}</h2><p class="meta">${COPY.minOsLine(MIN_OS[os])}</p>${silicon}${action}</li>`;
}

/** 운영체제 절: h2(앵커) + 표(형식·파일·받기 테두리 버튼) */
function osFiles(d: Ok, os: Os): SafeHtml | "" {
  const rows = d.rows
    .filter((r) => osOfId(r.id) === os)
    .map((r) => html`<tr>${rowHead(COPY.artifact[r.id])}<td><code>${r.file}</code></td><td>${linkButton(releaseHref(d.version, r.file), COPY.getFile(FILE_KIND[r.id]))}</td></tr>`);
  if (rows.length === 0) return "";
  const table = dataTable({ id: `files-${os}`, caption: COPY.osFilesTitle(OS_NAME[os]), head: [COPY.colFormat, COPY.colFile], actions: true, rows });
  const silicon = os === "macos" ? html`<p>${COPY.appleSiliconOnly}</p>` : "";
  return html`<div class="os-files"><h2 id="${os}">${OS_NAME[os]}</h2><p class="meta">${COPY.minOsLine(MIN_OS[os])}</p>${silicon}${table}</div>`;
}

/** 파일 확인(#checksums): SHA-256 표. SHA256SUMS를 읽지 못했으면 표 자리에 경고(받기 버튼은 위에 그대로) */
function fileCheck(d: Ok): SafeHtml {
  const known = d.rows.filter((r): r is DownloadRow & { readonly sha256: string } => r.sha256 !== null);
  const how = html`<p><a href="${INSTALL_DOC}#verify">${COPY.landing.verifyLink}</a></p>`;
  if (known.length === 0) return html`<h2 id="checksums">${COPY.fileCheckTitle}</h2>${notice({ tone: "warning", id: "sums-unavailable", body: COPY.sumsUnavailable })}${how}`;
  const rows = known.map(
    (r) => html`<tr>${rowHead(html`<a href="${releaseHref(d.version, r.file)}"><code>${r.file}</code></a>`)}<td><code class="selectable">${r.sha256}</code></td></tr>`,
  );
  const table = dataTable({ id: "sums-caption", caption: COPY.filesCaption(d.version), head: [COPY.colFile, "SHA-256"], rows });
  return html`<h2 id="checksums">${COPY.fileCheckTitle}</h2><p class="prose">${COPY.fileCheckLead}</p>${table}${how}`;
}

function installHow(): SafeHtml {
  const items = OS_ORDER.map((os) => html`<li><a href="${osAnchor(os)}">${COPY.installHow(OS_NAME[os])}</a></li>`);
  return html`<div class="band band-surface"><div class="frame"><h2 id="install">${COPY.installHowTitle}</h2><ul class="doc-links">${items}</ul></div></div>`;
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
    body = html`<div class="band"><div class="frame">${phone}${h1}${state}</div></div>${installHow()}`;
  } else {
    const cards = html`<ul class="grid-card os-cards">${OS_ORDER.map((k) => osCard(d, k, os === k))}</ul>`;
    const top = html`<div class="band"><div class="frame">${phone}${h1}<p class="meta num">${COPY.latestLine(d.version, dateOf(d.pubDate))}</p>${cards}</div></div>`;
    const files = html`<div class="band band-surface"><div class="frame">${OS_ORDER.map((k) => osFiles(d, k))}</div></div>`;
    const check = html`<div class="band"><div class="frame">${fileCheck(d)}</div></div>`;
    body = html`${top}${files}${check}${installHow()}`;
  }
  return htmlPage(config, 200, COPY.downloadsTitle, body, { shell: "band", nav: { kind: "anon" }, path: "/download", index: true, og: COPY.ogDescription });
}
