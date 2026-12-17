// DC-80 T80.2(UI 개편 M2): 앱 정보 절 [오픈소스 라이선스] 링크가 여는 Worker `/licenses`는 정보 절 라이선스 행의 항목을 전부 싣고,
// 항목마다 전문(라이선스 본문)이 있다. 앱 행의 항목 원천(app/src/lib/licenses.ts ABOUT_LICENSE_ITEMS, 바깥 의존 없는 순수 상수)을 그대로 읽는다
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ABOUT_LICENSE_ITEMS } from "../../../app/src/lib/licenses";
import { LICENSES } from "../../src/http/licenses.generated";

/**
 * 라이선스 이름 → 고지 본문에 반드시 있는 처음과 끝(SPDX 이름이나 머리 고지만이 아니라 조문 전체가 실렸는지).
 * ISC는 허락 문단부터 면책 문단 끝까지, Apache-2.0은 조문 머리(TERMS AND CONDITIONS)부터 9절·끝 표지까지다
 * (licenses/hlsjs.txt는 hls.js LICENSE 고지 뒤에 Apache-2.0 전문을 싣는다. M2 리뷰 D2: 머리 고지만으로는 전문이 아니다)
 */
const FULL_TEXT_MARK: Record<string, RegExp> = {
  ISC: /Permission to use, copy, modify, and\/or distribute this software[\s\S]*IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE\./,
  "Apache-2.0":
    /TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION[\s\S]*4\. Redistribution\.[\s\S]*9\. Accepting Warranty or Additional Liability\.[\s\S]*END OF TERMS AND CONDITIONS/,
};

describe("/licenses ⊇ 앱 정보 절 라이선스 행", () => {
  it("행의 항목 이름이 모두 Worker 고지 목록에 있고 각 항목에 그 라이선스 전문이 있다", () => {
    expect(ABOUT_LICENSE_ITEMS.length).toBeGreaterThan(0);
    for (const item of ABOUT_LICENSE_ITEMS) {
      const hit = LICENSES.find((l) => l.name === item.name);
      expect(hit, item.name).toBeDefined();
      const mark = FULL_TEXT_MARK[item.license];
      expect(mark, `${item.license} 전문 표지`).toBeDefined();
      expect(hit?.text).toMatch(mark as RegExp);
    }
  });

  it("GET /licenses 본문에 항목 이름과 전문이 실린다", async () => {
    const res = await exports.default.fetch("http://localhost:8787/licenses");
    expect(res.status).toBe(200);
    const html = await res.text();
    for (const item of ABOUT_LICENSE_ITEMS) {
      expect(html).toContain(item.name);
      expect(html).toMatch(FULL_TEXT_MARK[item.license] as RegExp);
    }
  });
});
