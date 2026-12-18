// 강제 색상 규칙(K2·K8): 생성된 사이트 CSS에서 확인한다
import { describe, expect, it } from "vitest";
import { SITE_CSS } from "../../src/http/site-css.generated";

function forcedBlocks(css: string): string {
  const out: string[] = [];
  let i = css.indexOf("@media (forced-colors: active)");
  while (i >= 0) {
    let depth = 0;
    let j = css.indexOf("{", i);
    const start = j;
    for (; j < css.length; j++) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}" && --depth === 0) break;
    }
    out.push(css.slice(start, j));
    i = css.indexOf("@media (forced-colors: active)", j);
  }
  return out.join("\n");
}

describe("강제 색상", () => {
  const f = forcedBlocks(SITE_CSS);
  it("채움 버튼은 면을 ButtonText로 뒤집지 않는다(글자 받침 때문에 흰 사각형이 된다, K2)", () => {
    // 마지막(=cascade에서 이기는) .btn-primary 묶음 규칙: 앱 공통 ui.css의 Highlight 규칙 뒤에 site.css가 다시 적는다
    const all = [...f.matchAll(/\.btn-primary,[^{]*\{([^}]*)\}/g)];
    const m = all.at(-1);
    expect(m).toBeDefined();
    const body = m?.[1] ?? "";
    expect(body).toContain("background: ButtonFace");
    expect(body).toContain("color: ButtonText");
    expect(body).toContain("2px solid ButtonText");
    expect(body).not.toContain("background: ButtonText");
  });
  it("상태 아이콘은 시스템 글자색이다(K8)", () => {
    expect(f).toMatch(/\.status > \.icon,[^{]*\{\s*color: CanvasText;/);
  });
  it("알림 상자·펼침 표지 아이콘도 시스템 글자색이다(K8 2회차: 경고 갈색·회색이 남았다)", () => {
    expect(f).toMatch(/\.notice > \.icon,\s*\.disclosure > summary \.icon \{\s*color: CanvasText;/);
  });
});
