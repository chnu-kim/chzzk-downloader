// 마크다운 생성 데이터 렌더러(src/http/markup.ts, ADR-0039). 블록·인라인마다 모양과 이스케이프를 본다.
// 원천 문법은 scripts/design/markdown.test.mjs, 생성 모듈 모양은 worker-config가 본다.
import { describe, expect, it } from "vitest";
import { renderHtml } from "../../src/core/html";
import { assetPath } from "../../src/http/assets";
import { COPY } from "../../src/http/copy";
import { DOCS } from "../../src/http/docs.generated";
import { HELP } from "../../src/http/help.generated";
import { LEGAL } from "../../src/http/legal.generated";
import { type Block, CONSTS, inlineText, renderBlocks, renderInline } from "../../src/http/markup";

const r = (blocks: readonly Block[]): string => renderHtml(renderBlocks(blocks, "pg"));

/** 원천 문법의 사이트 밖 주소 허용 목록(scripts/design/markdown.mjs EXTERNAL과 같은 표. 생성기가 원천에서 먼저 막고, 여기서는 생성물을 다시 본다) */
const EXTERNAL = ["https://www.kopico.go.kr/", "https://privacy.kisa.or.kr/", "https://www.spo.go.kr/", "https://ecrm.police.go.kr/", "https://www.cloudflare.com/privacypolicy/", "https://www.cloudflare.com/gdpr/subprocessors/"];

describe("인라인", () => {
  it("글자·굵게·코드·링크·상수, 모든 글자는 이스케이프된다", () => {
    const t = renderHtml(renderInline(["a<b", { b: "굵<" }, { code: "c&d" }, { a: "링<크", href: "/help#x" }, { k: "APP_MAX_DAYS" }]));
    expect(t).toBe(`a&lt;b<strong>굵&lt;</strong><code>c&amp;d</code><a href="/help#x">링&lt;크</a><span class="num">${CONSTS.APP_MAX_DAYS}</span>`);
  });

  it("inlineText는 상수를 숫자로 푼 평문이다", () => {
    expect(inlineText(["보관 ", { k: "AUDIT_CAP" }, "건, ", { b: "굵" }])).toBe(`보관 ${CONSTS.AUDIT_CAP}건, 굵`);
  });

  it("CONSTS는 모두 양의 정수다(화면에 소수점이 나오지 않는다)", () => {
    for (const v of Object.values(CONSTS)) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThan(0);
    }
  });
});

describe("블록", () => {
  it("제목은 원천 앵커 id 그대로", () => {
    expect(r([{ t: "h2", id: "a", text: "가<" }, { t: "h3", id: "b", text: "나" }])).toBe('<h2 id="a">가&lt;</h2><h3 id="b">나</h3>');
  });

  it("목록: ol은 steps 클래스(번호는 CSS), 하위 ko는 ol.hangul, 하위 ul은 ul", () => {
    expect(r([{ t: "ol", items: [{ c: ["하나"], sub: { kind: "ko", items: [["가"]] } }, { c: ["둘"], sub: { kind: "ul", items: [["점"]] } }] }])).toBe(
      '<ol class="steps"><li>하나<ol class="hangul"><li>가</li></ol></li><li>둘<ul><li>점</li></ul></li></ol>',
    );
    expect(r([{ t: "ul", items: [{ c: ["a"] }, { c: ["b"], sub: { kind: "ol", items: [["c"]] } }] }])).toBe("<ul><li>a</li><li>b<ol><li>c</li></ol></li></ul>");
  });

  it("코드 블록은 선택 가능한 pre, 줄바꿈 보존. 넘치지 않게 줄을 접으므로 탭 정지가 없다(pre-tabindex-no-name)", () => {
    expect(r([{ t: "pre", text: 'x "y"\n<z>' }])).toBe('<pre><code class="selectable">x &quot;y&quot;\n&lt;z&gt;</code></pre>');
  });

  it("목록 항목 안 코드 블록(pre)은 항목 글자 뒤에 붙는다(단계 안 명령)", () => {
    expect(r([{ t: "ol", items: [{ c: ["터미널에서 실행하세요."], pre: "xattr -dr x" }] }])).toBe('<ol class="steps"><li>터미널에서 실행하세요.<pre><code class="selectable">xattr -dr x</code></pre></li></ol>');
  });

  it("키 칩: kbd.kbd, 사이트 밖 주소는 rel=noopener noreferrer", () => {
    expect(r([{ t: "p", c: [{ kbd: "Ctrl+C" }, " ", { a: "기관", href: "https://www.kopico.go.kr/" }] }])).toBe('<p><kbd class="kbd">Ctrl+C</kbd> <a href="https://www.kopico.go.kr/" rel="noopener noreferrer">기관</a></p>');
  });

  it("표: caption id는 페이지 안에서 겹치지 않고(접두 + 순번), 첫 칸은 행머리 th scope=row", () => {
    const t = r([
      { t: "table", caption: "첫 표", head: ["키", "뜻"], rows: [[["a"], [{ code: "b" }]]] },
      { t: "table", caption: "둘째 표", head: ["x"], rows: [[["y"]]] },
    ]);
    // 휴대폰에서는 카드로 쌓으므로(K7) 탭 정지 스크롤 영역이 아니다. display를 바꿔도 표 의미가 남게 role을 단다
    expect(t).toContain('<div class="scroll"><table class="stack" role="table" aria-labelledby="pg-table-1"><caption id="pg-table-1">첫 표</caption>');
    expect(t).toContain('<th scope="col" role="columnheader">키</th><th scope="col" role="columnheader">뜻</th>');
    expect(t).toContain('<tr role="row"><th scope="row" role="rowheader">a</th><td role="cell" data-label="뜻"><code>b</code></td></tr>');
    expect(t).not.toContain("tabindex");
    expect(t).toContain('<caption id="pg-table-2">둘째 표</caption>');
  });

  it("그림: 해시 에셋 주소, alt·크기·지연 로딩, 캡션은 figcaption, 장식은 빈 alt", () => {
    expect(r([{ t: "figure", name: "og.png", alt: "앱 화면 <예>", caption: "캡션", w: 1200, h: 630 }])).toBe(
      `<figure class="shot"><img src="${assetPath("og.png")}" alt="앱 화면 &lt;예&gt;" width="1200" height="630" loading="lazy"><figcaption>캡션</figcaption></figure>`,
    );
    expect(r([{ t: "figure", name: "og.png", alt: "", caption: null, w: 1, h: 1 }])).toContain('alt="" width="1"');
  });

  it("앱 화면 그림(라이트 판 이름): 휴대폰 판(다크 → 라이트) → 다크 source를 붙인 picture, 지연 로딩, 캡션은 figcaption(ADR-0040, K3)", () => {
    expect(r([{ t: "figure", name: "shot-range-light.webp", alt: "구간 <카드>", caption: "캡션", w: 680, h: 560 }])).toBe(
      `<figure class="shot"><picture><source media="(max-width: 599px) and (prefers-color-scheme: dark)" srcset="${assetPath("shot-range-narrow-dark.webp")}" width="300" height="722"><source media="(max-width: 599px)" srcset="${assetPath("shot-range-narrow-light.webp")}" width="300" height="722"><source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-range-dark.webp")}" width="680" height="560"><img src="${assetPath("shot-range-light.webp")}" alt="구간 &lt;카드&gt;" width="680" height="560" loading="lazy"></picture><figcaption>캡션</figcaption></figure>`,
    );
  });

  it("콜아웃: 라이브 역할 없음, 종류는 숨긴 글자로도 전한다(첫 문단 앞), 주의는 callout-warning", () => {
    const info = r([{ t: "note", tone: "info", ps: [["첫"], ["둘"]] }]);
    expect(info).toMatch(/^<div class="notice notice-inline tone-info"><svg [^>]*>.*<\/svg><div class="notice-text"><p><span class="sr-only">/);
    expect(info).toContain(`<p><span class="sr-only">${COPY.noteInfo}: </span>첫</p><p>둘</p>`);
    expect(info).not.toContain("role=");
    const warn = r([{ t: "note", tone: "warning", ps: [["a"]] }]);
    expect(warn).toContain('class="notice notice-inline tone-warning callout-warning"');
    expect(warn).toContain(`${COPY.noteWarning}: `);
  });
});

describe("생성 모듈 전체", () => {
  it("도움말·문서·정책의 모든 장이 그려지고 활성 마크업이 없다", () => {
    const pages = [...HELP.map((h) => h.blocks), ...DOCS.map((d) => d.blocks), ...LEGAL.map((l) => l.blocks)];
    expect(pages.length).toBeGreaterThan(0);
    for (const blocks of pages) {
      const t = r(blocks);
      expect(t.length).toBeGreaterThan(0);
      for (const bad of ["<script", "<style", "style=", "javascript:", "data:", "href=\"http:", "href=\"//", "github"]) expect(t).not.toContain(bad);
      // 사이트 밖 주소는 허용 목록(EXTERNAL, 공공기관·Cloudflare 처리방침)만이고 rel을 단다
      for (const m of t.matchAll(/<a href="(https:[^"]+)"([^>]*)>/g)) {
        expect(EXTERNAL.some((x) => m[1]!.startsWith(x)), m[1]).toBe(true);
        expect(m[2]).toBe(' rel="noopener noreferrer"');
      }
    }
  });

  it("앱 테스트가 대조하는 editors 제목은 그대로다", () => {
    expect(HELP.find((h) => h.id === "editors")?.title).toBe("다른 채널의 영상 받기");
  });
});
