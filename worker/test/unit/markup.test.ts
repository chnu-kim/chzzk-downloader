// 마크다운 생성 데이터 렌더러(src/http/markup.ts, ADR-0039). 블록·인라인마다 모양과 이스케이프를 본다.
// 원천 문법은 scripts/design/markdown.test.mjs, 생성 모듈 모양은 worker-config가 본다.
import { describe, expect, it } from "vitest";
import { renderHtml } from "../../src/core/html";
import { assetPath } from "../../src/http/assets";
import { COPY } from "../../src/http/copy";
import { DOCS } from "../../src/http/docs.generated";
import { HELP } from "../../src/http/help.generated";
import { LEGAL } from "../../src/http/legal.generated";
import { html } from "../../src/core/html";
import { type Block, CONSTS, inlineText, keepJoins, linkWords, renderBlocks, renderInline, sameTitle, tocLabel } from "../../src/http/markup";
import { dataTable } from "../../src/http/ui";

const r = (blocks: readonly Block[]): string => renderHtml(renderBlocks(blocks, "pg"));

/** 원천 문법의 사이트 밖 주소 허용 목록(scripts/design/markdown.mjs EXTERNAL과 같은 표. 생성기가 원천에서 먼저 막고, 여기서는 생성물을 다시 본다) */
const EXTERNAL = ["https://www.kopico.go.kr/", "https://privacy.kisa.or.kr/", "https://www.spo.go.kr/", "https://ecrm.police.go.kr/", "https://www.cloudflare.com/privacypolicy/", "https://www.cloudflare.com/gdpr/subprocessors/", "https://policy.naver.com/policy/privacy.html"];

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

describe("사이트 개편 3회차 부품", () => {
  it("sameTitle: 조 번호를 뺀 제목 낱말이 모두 표 이름에 있으면 같은 이름이다(표 이름을 보조 기술에만 둔다, table-caption-duplicates-heading)", () => {
    expect(sameTitle("처리하는 항목", "처리하는 개인정보 항목")).toBe(true);
    expect(sameTitle("제6조 개인정보 처리의 위탁", "수탁자와 위탁 업무")).toBe(false);
    expect(sameTitle("종료 코드", "종료 코드")).toBe(true);
    expect(sameTitle("", "아무 이름")).toBe(false);
  });

  it("renderBlocks: 앞 제목과 같은 이름의 표는 caption을 sr-only로 두고, 2열 표는 카드 이름표를 비운다", () => {
    const t = r([
      { t: "h3", id: "items", text: "처리하는 항목" },
      { t: "table", caption: "처리하는 개인정보 항목", head: ["항목", "담긴 정보", "구분"], rows: [[["a"], ["b"], ["c"]]] },
    ]);
    expect(t).toContain('<caption id="pg-table-1"><span class="sr-only">처리하는 개인정보 항목</span></caption>');
    expect(t).toContain('<td role="cell" data-label="담긴 정보">b</td>');
  });

  it("renderBlocks sectionEnd: 둘째 h2부터 그 앞에, 그리고 맨 끝에 한 번씩 넣는다(첫 h2 앞에는 없다), 표 번호는 이어진다", () => {
    const end = html`<p class="toc-back">x</p>`;
    const t = renderHtml(
      renderBlocks(
        [
          { t: "p", c: ["앞"] },
          { t: "h2", id: "a", text: "A" },
          { t: "table", caption: "표 하나", head: ["k", "v"], rows: [[["1"], ["2"]]] },
          { t: "h2", id: "b", text: "B" },
          { t: "table", caption: "표 둘", head: ["k", "v"], rows: [[["1"], ["2"]]] },
        ],
        "pg",
        { sectionEnd: end },
      ),
    );
    expect(t.match(/toc-back/g)).toHaveLength(2);
    expect(t).toMatch(/^<p>앞<\/p><h2 id="a">/);
    expect(t).toContain('</div><p class="toc-back">x</p><h2 id="b">');
    expect(t.endsWith('</div><p class="toc-back">x</p>')).toBe(true);
    expect(t).toContain('id="pg-table-2"');
    expect(renderHtml(renderBlocks([{ t: "p", c: ["h2 없음"] }], "pg", { sectionEnd: end }))).toBe("<p>h2 없음</p>");
  });

  it("renderBlocks hang: 조(h2) 바로 다음 번호 목록은 항(ol.hang), 앞 문단 뒤의 번호 목록은 호(ol.steps)다", () => {
    const item = { c: ["x"] };
    const t = renderHtml(
      renderBlocks(
        [
          { t: "h2", id: "a", text: "제1조" },
          { t: "ol", items: [item] },
          { t: "h2", id: "b", text: "제2조" },
          { t: "p", c: ["다음과 같습니다."] },
          { t: "ol", items: [item] },
        ],
        "pg",
        { hang: true },
      ),
    );
    expect(t).toBe('<h2 id="a">제1조</h2><ol class="hang"><li>x</li></ol><h2 id="b">제2조</h2><p>다음과 같습니다.</p><ol class="steps"><li>x</li></ol>');
    expect(r([{ t: "h2", id: "a", text: "A" }, { t: "ol", items: [item] }])).toContain('<ol class="steps">');
  });

  it("linkWords: 글 속 낱말을 차례대로 한 번씩 링크로 바꾸고, 없는 낱말은 건너뛰며 나머지 글자는 이스케이프한다", () => {
    expect(renderHtml(linkWords("도움말과 자주 묻는 질문 <끝>", [["도움말", "/help"], ["없는 말", "/x"], ["자주 묻는 질문", "/docs/faq"]]))).toBe(
      '<a href="/help">도움말</a>과 <a href="/docs/faq">자주 묻는 질문</a> &lt;끝&gt;',
    );
  });

  it("dataTable numCols: 수 열의 머리와 칸에 class num, bare: 칸 이름표를 비운다", () => {
    const t = renderHtml(dataTable({ id: "t", caption: "표", head: ["채널", "수", "메모"], rows: [{ head: "a", cells: ["3", "m"] }], numCols: [0] }));
    expect(t).toContain('<th scope="col" role="columnheader" class="num">수</th><th scope="col" role="columnheader">메모</th>');
    expect(t).toContain('<td role="cell" class="num" data-label="수">3</td><td role="cell" data-label="메모">m</td>');
    const b = renderHtml(dataTable({ id: "t", caption: "표", head: ["항목", "내용"], rows: [{ head: "a", cells: ["b"] }], bare: true }));
    expect(b).toContain('<td role="cell" data-label="">b</td>');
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
    expect(r([{ t: "pre", text: 'x "y"\n<z>' }])).toBe('<pre><code class="selectable"><span class="tok">x</span> <span class="tok">&quot;y&quot;</span>\n<span class="tok">&lt;z&gt;</span></code></pre>');
    // 짧은 낱말은 안에서 끊지 않고(‘--range’), 24자보다 긴 낱말(주소)은 감싸지 않아 넘칠 때만 끊긴다(4회차)
    const long = "https://chzzk.naver.com/video/1234567";
    expect(r([{ t: "pre", text: `a ${long} --range 1:00-2:30` }])).toBe(`<pre><code class="selectable"><span class="tok">a</span> ${long} <span class="tok">--range</span> <span class="tok">1:00-2:30</span></code></pre>`);
  });

  it("목록 항목 안 코드 블록(pre)은 항목 글자 뒤에 붙는다(단계 안 명령)", () => {
    expect(r([{ t: "ol", items: [{ c: ["터미널에서 실행하세요."], pre: "xattr -dr x" }] }])).toBe('<ol class="steps"><li>터미널에서 실행하세요.<pre><code class="selectable"><span class="tok">xattr</span> <span class="tok">-dr</span> <span class="tok">x</span></code></pre></li></ol>');
  });

  it("키 칩: kbd.kbd, 사이트 밖 주소는 rel=noopener noreferrer", () => {
    expect(r([{ t: "p", c: [{ kbd: "Ctrl+C" }, " ", { a: "기관", href: "https://www.kopico.go.kr/" }] }])).toBe('<p><kbd class="kbd">Ctrl+C</kbd> <a href="https://www.kopico.go.kr/" rel="noopener noreferrer">기관</a></p>');
  });

  it("표: caption id는 페이지 안에서 겹치지 않고(접두 + 순번), 첫 칸은 행머리 th scope=row", () => {
    const t = r([
      { t: "table", caption: "첫 표", head: ["키", "뜻"], rows: [[["a"], [{ code: "b" }]]] },
      { t: "table", caption: "둘째 표", head: ["x"], rows: [[["y"]]] },
    ]);
    // 휴대폰에서는 셋 이상 열의 표만 카드로 쌓는다(K7). 2열 표(행 머리 + 값 하나)는 짧은 두 칸이라 나란히 둔다(class pairs, 4회차).
    // display를 바꿔도 표 의미가 남게 role을 단다
    expect(t).toContain('<div class="scroll"><table class="pairs" role="table" aria-labelledby="pg-table-1"><caption id="pg-table-1">첫 표</caption>');
    expect(r([{ t: "table", caption: "셋", head: ["a", "b", "c"], rows: [[["x"], ["y"], ["z"]]] }])).toContain('<table class="stack" role="table"');
    expect(t).toContain('<th scope="col" role="columnheader">키</th><th scope="col" role="columnheader">뜻</th>');
    // 2열 표(행 머리 + 값 하나)는 카드로 쌓을 때 값 칸의 열 이름표가 군더더기라 비운다(privacy-mobile-kv-label-noise)
    expect(t).toContain('<tr role="row"><th scope="row" role="rowheader">a</th><td role="cell" data-label=""><code>b</code></td></tr>');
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
    expect(r([{ t: "figure", name: "shot-range-light.webp", alt: "구간 <카드>", caption: "캡션", w: 720, h: 560 }])).toBe(
      `<figure class="shot"><picture class="shot-wide"><source media="(max-width: 599px) and (prefers-color-scheme: dark)" srcset="${assetPath("shot-range-narrow-dark.webp")}" width="300" height="388"><source media="(max-width: 599px)" srcset="${assetPath("shot-range-narrow-light.webp")}" width="300" height="388"><source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-range-dark.webp")}" width="720" height="560"><img src="${assetPath("shot-range-light.webp")}" alt="구간 &lt;카드&gt;" width="720" height="560" loading="lazy"></picture><picture class="shot-narrow"><source media="(max-width: 599px) and (prefers-color-scheme: dark)" srcset="${assetPath("shot-range-narrow-dark.webp")}" width="300" height="388"><source media="(max-width: 599px)" srcset="${assetPath("shot-range-narrow-light.webp")}" width="300" height="388"><source media="(prefers-color-scheme: dark)" srcset="${assetPath("shot-range-dark.webp")}" width="720" height="560"><img src="${assetPath("shot-range-light.webp")}" alt="${COPY.shotNarrow.range.a11y}" width="720" height="560" loading="lazy"></picture><figcaption>캡션<a class="shot-full shot-full-light" href="${assetPath("shot-range-light.webp")}">${COPY.shotNarrow.range.label}</a><a class="shot-full shot-full-dark" href="${assetPath("shot-range-dark.webp")}">${COPY.shotNarrow.range.label}</a></figcaption></figure>`,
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

describe("사이트 개편 5회차: 조사 묶음·기호 키", () => {
  it("단추 이름([…])과 뒤 조사 사이를 잇는다(조사만 다음 줄 머리로 가지 않는다)", () => {
    expect(keepJoins("[구간 편집…]을 누르세요.")).toBe("[구간 편집…]⁠을 누르세요.");
    // 뒤가 한글이 아니면 그대로다
    expect(keepJoins("[저장] 뒤")).toBe("[저장] 뒤");
  });

  it("기호 키는 화면에 기호, 보조 기술에 이름이다. 글자 키는 그대로다", () => {
    expect(renderHtml(renderInline([{ kbd: "←" }]))).toBe('<kbd class="kbd"><span aria-hidden="true">←</span><span class="sr-only">왼쪽 화살표</span></kbd>');
    expect(renderHtml(renderInline([{ kbd: "⌘↩" }]))).toBe('<kbd class="kbd"><span aria-hidden="true">⌘↩</span><span class="sr-only">Command+Return</span></kbd>');
    expect(renderHtml(renderInline([{ kbd: "Ctrl" }]))).toBe('<kbd class="kbd">Ctrl</kbd>');
  });

  it("문서의 키 표기는 macOS 기호(⌘)로 통일한다: ‘Command’ 글자 키가 없다(platform.md §20)", () => {
    for (const d of DOCS) expect(JSON.stringify(d.blocks), d.slug).not.toMatch(/"kbd":"Command/);
  });
});

describe("tocLabel(5회차 toc-orphan-syllable-wrap)", () => {
  it("한 줄에 드는 글자는 그대로, 두 줄 글자는 가운데 낱말 사이 한 곳만 줄을 바꿀 수 있다", () => {
    expect(tocLabel("설치 파일 확인")).toBe("설치 파일 확인");
    const t = tocLabel("Windows에서 업데이트한 뒤 옛 앱이 남아 있을 때");
    expect(t.split(" ")).toHaveLength(2);
    expect(t.replaceAll(" ", " ")).toBe("Windows에서 업데이트한 뒤 옛 앱이 남아 있을 때");
    const [a, b] = t.split(" ");
    expect(Math.abs((a ?? "").length - (b ?? "").length)).toBeLessThanOrEqual(8);
    expect(tocLabel("다른 채널의 영상을 받고 싶을 때").split(" ")).toHaveLength(2);
    expect(tocLabel("Windows에서 PC 보호 창이 뜰 때").split(" ")).toHaveLength(2);
  });
});
