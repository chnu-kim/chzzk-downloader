// 읽기 페이지 `/help`·`/licenses`(docs/design/system/web.md §10, 계약 §5). 모두 읽기 척도·색인·자격 없음이다.
// 순수 렌더 함수다: 생성 데이터(HELP·LICENSES)를 구조로 받아 HTML 태그드 템플릿으로 그린다(이스케이프 없는 삽입은 쓰지 않는다).
// 도움말 블록은 문서·정책과 같은 마크다운 부분집합이다(markup.ts, ADR-0039). /privacy·/terms는 docs-view.ts가 그린다.
// 이 모듈은 라우터·핸들러·DO 저장소 클래스를 값으로 가져오지 않는다(design-worker가 Node에서 부른다, 계약 §2.1).
import type { Config } from "../config";
import { html, type SafeHtml } from "../core/html";
import { COPY } from "./copy";
import { crumbs, docsNav, tocBack } from "./docs-view";
import { HELP_GROUP_LABELS, helpGroups } from "./help-groups";
import { htmlPage } from "./layout";
import { APP_LICENSE, LICENSES } from "./licenses.generated";
import { THIRD_PARTY } from "./third-party.generated";
import { renderBlocks, tocLabel } from "./markup";
import { disclosure } from "./ui";

/**
 * GET /help(문서 셸, 목록 없음): h1 → 요지 → 차례(묶음 이름 + 절 링크) → 절(section, h2 id 고정) → 이전·다음.
 * 공개 페이지라 nav는 늘 anon이다
 */
export function renderHelp(config: Config): Response {
  const groups = helpGroups();
  const toc = html`<nav class="toc help-toc" aria-labelledby="toc-title"><p class="toc-title" id="toc-title">${COPY.tocTitle}</p><div class="help-toc-groups">${groups.map(
    (g) =>
      html`<div><p class="toc-group" id="toc-${g.key}">${HELP_GROUP_LABELS[g.key]}</p><ul aria-labelledby="toc-${g.key}">${g.topics.map((t) => html`<li><a href="#${t.id}">${tocLabel(t.title)}</a></li>`)}</ul></div>`,
  )}</div></nav>`;
  const sections = groups.flatMap((g) =>
    g.topics.map((t) => {
      // 이름 없는 section(영역 랜드마크가 아니다): 랜드마크는 /me·/admin처럼 독립 작업 단위에만 둔다(사이트 개편 3회차, web.md 랜드마크)
      return html`<section class="help-topic"><h2 id="${t.id}">${t.title}</h2>${renderBlocks(t.blocks, t.id)}${tocBack()}</section>`;
    }),
  );
  // 문제 해결은 문서의 셋째 묶음이다(2026-12-25): 문서 목록과 위치 줄을 다른 장과 같이 둔다
  const body = html`${crumbs("/help", COPY.helpTitle)}<h1>${COPY.helpTitle}</h1><p class="lead">${COPY.helpIntro}</p>${toc}${sections}`;
  return htmlPage(config, 200, COPY.helpTitle, body, { shell: "docs", nav: { kind: "anon" }, path: "/help", index: true, docsNav: docsNav("/help"), og: COPY.helpIntro });
}

/**
 * /licenses 항목마다 한 줄 요약(spec-ia S10). 키는 원천 licenses/의 절 이름(worker-gen PATHS.licenses)이다.
 * 라이선스 이름과 버전은 원문 머리에 있는 글자 그대로다: reading.test가 원문에 그 글자가 있는지 본다(원천을 올리면 여기도 고친다)
 */
export const LICENSE_FACTS: Readonly<Record<(typeof LICENSES)[number]["name"], { readonly id: string; readonly license: string; readonly version: string; readonly use: Exclude<keyof typeof COPY.licenseUse, "app"> }>> = {
  Lucide: { id: "lucide", license: "ISC License", version: "1.48.0", use: "lucide" },
  "hls.js": { id: "hlsjs", license: "Apache License, Version 2.0", version: "1.7.5", use: "hlsjs" },
};

/**
 * 앱 라이선스 원문(평문) → 산문 블록(사이트 개편 3회차: 고정폭 회색 상자 하나가 페이지 대부분을 차지했다). 빈 줄로 문단을 나누고,
 * 마침표·쌍점으로 끝나지 않는 짧은 한 줄 문단은 절 제목(h3, 영어)이다. 첫 줄(Required Notice, 운영자 표기)만 한국어라 lang="ko"다
 */
export function appLicenseBlocks(text: string): readonly { readonly kind: "notice" | "h3" | "h4" | "p"; readonly text: string }[] {
  let titled = false;
  return text
    .split(/\n\s*\n/)
    .map((b) => b.trim().replace(/\s*\n\s*/g, " ").replace(/ {2,}/g, " "))
    .filter((b) => b !== "")
    .map((b, i) => {
      if (i === 0 && b.startsWith("Required Notice:")) return { kind: "notice" as const, text: b };
      const heading = b.length < 60 && !/[.:;]$/.test(b) && !b.startsWith("https://");
      if (!heading) return { kind: "p" as const, text: b };
      // 첫 제목은 라이선스 이름(h3), 그 뒤 조항 제목은 h4(licenses-heading-levels, 4회차)
      const kind = titled ? ("h4" as const) : ("h3" as const);
      titled = true;
      return { kind, text: b };
    });
}

/**
 * GET /licenses: 첫 문단 → 목차(이름) → 앱 라이선스(요약 dl + 산문 원문, 절 제목 h3 lang=en) → 오픈소스 항목마다 이름 h2 + 요약 dl + 접힌 고지 원문(pre)
 * → 앱에 들어간 그 밖의 오픈소스(묶음마다 접힘: 패키지·버전·저작권 줄 목록 + 원문).
 * 원문은 고지 그대로다(원문 속 외부 주소도 글자 그대로 두고 링크로 만들지 않는다). 절은 이름 없는 section이다(영역 랜드마크를 늘리지 않는다)
 */
/** 앱에 들어간 그 밖의 오픈소스 절의 id(목차·약관 링크가 가리킨다) */
export const THIRD_PARTY_ID = "third-party";

/**
 * 앱 라이선스 첫 줄(Required Notice): 영어 머리(‘Required Notice: Copyright 연도’)만 lang=en으로 감싸고 운영자 표기는 한국어로 읽힌다
 * (사이트 개편 5회차 licenses-lang-mixed). 모양이 다르면 줄 전체를 한국어 문단으로 둔다
 */
function noticeLine(text: string): SafeHtml {
  const m = /^(Required Notice: Copyright \d{4}) (.+)$/.exec(text);
  return m === null ? html`<p lang="ko">${text}</p>` : html`<p lang="ko"><span lang="en">${m[1]}</span> ${m[2]}</p>`;
}

/** 앱에 들어간 그 밖의 오픈소스: 묶음마다 접힘(요약 = 라이선스 · 첫 패키지 외 n개), 안에 패키지 목록(이름·버전·저작권 줄)과 원문 */
function thirdPartySection(): SafeHtml {
  const total = THIRD_PARTY.reduce((s, g) => s + g.packages.length, 0);
  const groups = THIRD_PARTY.map((g) => {
    const first = g.packages[0]?.name ?? "";
    const pkgs = g.packages.map(
      (p) =>
        html`<li><span lang="en">${p.name}</span> <span class="num">${p.version}</span>${p.synthesized ? html` <span class="meta">(${COPY.thirdPartySynth})</span>` : ""}${p.copyright.map((c) => html`<br><span class="meta" lang="en">${c}</span>`)}</li>`,
    );
    return disclosure(COPY.thirdPartySummary(g.label ?? COPY.thirdPartyOther, first, g.packages.length), html`<ul class="tp-pkgs">${pkgs}</ul><pre class="license" lang="en">${g.body}</pre>`);
  });
  return html`<section><h2 id="${THIRD_PARTY_ID}">${COPY.thirdPartyTitle}</h2><p>${COPY.thirdPartyIntro(total)}</p><p class="meta">${COPY.thirdPartySynthNote}</p>${groups}${tocBack()}</section>`;
}

export function renderLicenses(config: Config): Response {
  const items = LICENSES.map((l) => ({ l, f: LICENSE_FACTS[l.name] }));
  const toc = html`<nav class="toc" aria-labelledby="toc-title"><p class="toc-title" id="toc-title">${COPY.tocTitle}</p><ul><li><a href="#app">${COPY.appLicenseTitle}</a></li>${items.map(({ l, f }) => html`<li><a href="#${f.id}">${l.name}</a></li>`)}<li><a href="#${THIRD_PARTY_ID}">${COPY.thirdPartyTitle}</a></li></ul></nav>`;
  // 앱 자체의 라이선스가 맨 앞이다(약관 제13조가 #app으로 가리킨다). 버전 줄은 없다(앱 버전은 릴리스마다 다르고 조건은 같다)
  const prose = appLicenseBlocks(APP_LICENSE).map((b) =>
    b.kind === "notice" ? noticeLine(b.text) : b.kind === "h3" ? html`<h3 lang="en">${b.text}</h3>` : b.kind === "h4" ? html`<h4 lang="en">${b.text}</h4>` : html`<p>${b.text}</p>`,
  );
  const app = html`<section><h2 id="app">${COPY.appLicenseTitle}</h2><dl class="summary"><dt>${COPY.licenseLabel}</dt><dd lang="en">${COPY.appLicenseName}</dd><dt>${COPY.usedInLabel}</dt><dd>${COPY.licenseUse.app}</dd></dl><p class="meta">${COPY.appLicenseNoticeNote}</p><div class="license-text" lang="en">${prose}</div>${tocBack()}</section>`;
  const sections = items.map(
    ({ l, f }) =>
      html`<section><h2 id="${f.id}">${l.name}</h2><dl class="summary"><dt>${COPY.licenseLabel}</dt><dd lang="en">${f.license}</dd><dt>${COPY.versionLabel}</dt><dd><span class="num">${f.version}</span></dd><dt>${COPY.usedInLabel}</dt><dd>${COPY.licenseUse[f.use]}</dd></dl>${disclosure(COPY.licenseOriginal(l.name), html`<pre class="license" lang="en">${l.text}</pre>`)}${tocBack()}</section>`,
  );
  const body = html`${crumbs("/licenses", COPY.licensesTitle)}<h1>${COPY.licensesTitle}</h1><p>${COPY.licensesIntro}</p>${toc}${app}${sections}${thirdPartySection()}`;
  return htmlPage(config, 200, COPY.licensesTitle, body, { shell: "docs", nav: { kind: "anon" }, path: "/licenses", index: true, og: COPY.licensesIntro, docsNav: docsNav("/licenses") });
}
