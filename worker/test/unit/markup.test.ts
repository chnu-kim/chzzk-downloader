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

  it("코드 블록은 선택 가능한 pre(키보드로 스크롤), 줄바꿈 보존", () => {
    expect(r([{ t: "pre", text: 'x "y"\n<z>' }])).toBe('<pre tabindex="0"><code class="selectable">x &quot;y&quot;\n&lt;z&gt;</code></pre>');
  });

  it("표: caption id는 페이지 안에서 겹치지 않고(접두 + 순번), 첫 칸은 행머리 th scope=row", () => {
    const t = r([
      { t: "table", caption: "첫 표", head: ["키", "뜻"], rows: [[["a"], [{ code: "b" }]]] },
      { t: "table", caption: "둘째 표", head: ["x"], rows: [[["y"]]] },
    ]);
    expect(t).toContain('<div class="scroll" tabindex="0" role="region" aria-labelledby="pg-table-1"><table><caption id="pg-table-1">첫 표</caption>');
    expect(t).toContain('<th scope="col">키</th><th scope="col">뜻</th>');
    expect(t).toContain('<tr><th scope="row">a</th><td><code>b</code></td></tr>');
    expect(t).toContain('<caption id="pg-table-2">둘째 표</caption>');
  });

  it("그림: 해시 에셋 주소, alt·크기·지연 로딩, 캡션은 figcaption, 장식은 빈 alt", () => {
    expect(r([{ t: "figure", name: "og.png", alt: "앱 화면 <예>", caption: "캡션", w: 1200, h: 630 }])).toBe(
      `<figure class="shot"><img src="${assetPath("og.png")}" alt="앱 화면 &lt;예&gt;" width="1200" height="630" loading="lazy"><figcaption>캡션</figcaption></figure>`,
    );
    expect(r([{ t: "figure", name: "og.png", alt: "", caption: null, w: 1, h: 1 }])).toContain('alt="" width="1"');
  });

  it("앱 화면 그림(라이트 판 이름): 다크 판 source를 붙인 picture, 지연 로딩, 캡션은 figcaption(ADR-0040)", () => {
    expect(r([{ t: "figure", name: "shot-range-light.webp", alt: "구간 <카드>", caption: "캡션", w: 680, h: 560 }])).toBe(
      `<figure class="shot"><picture><source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-range-dark.webp")}" width="680" height="560"><img src="${assetPath("shot-range-light.webp")}" alt="구간 &lt;카드&gt;" width="680" height="560" loading="lazy"></picture><figcaption>캡션</figcaption></figure>`,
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
      for (const bad of ["<script", "<style", "style=", "javascript:", "data:", "href=\"http", "href=\"//", "github"]) expect(t).not.toContain(bad);
    }
  });

  it("앱 테스트가 대조하는 editors 제목은 그대로다", () => {
    expect(HELP.find((h) => h.id === "editors")?.title).toBe("다른 채널의 영상 받기");
  });
});
