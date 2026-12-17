// 예정된 정책 변경 안내(src/http/legal-change.ts, 사이트 개편 5회차 legal-change-notice-channel-inadequate)
import { describe, expect, it } from "vitest";
import { html, renderHtml } from "../../src/core/html";
import { COPY } from "../../src/http/copy";
import { renderLegal } from "../../src/http/docs-view";
import { legalChangeNotice, pendingLegal } from "../../src/http/legal-change";
import { LEGAL } from "../../src/http/legal.generated";
import type { MdPage } from "../../src/http/markup";
import { renderLanding } from "../../src/http/landing-view";
import type { Config } from "../../src/config";
import { entryContext } from "../../src/core/entry";

const page = (slug: string, title: string, effective: string | null): MdPage => ({ slug, title, summary: null, updated: null, effective, related: [], blocks: [] }) as unknown as MdPage;
const KST = (iso: string) => Date.parse(`${iso}+09:00`);

describe("pendingLegal", () => {
  it("시행일 한국 시간 0시 전까지만 예정 변경이다", () => {
    const ps = [page("privacy", "개인정보 처리방침", "2030-01-10"), page("terms", "이용약관", "2030-01-01"), page("x", "없음", null)];
    expect(pendingLegal(KST("2029-12-31T23:59:59"), ps).map((p) => p.slug)).toEqual(["privacy", "terms"]);
    expect(pendingLegal(KST("2030-01-01T00:00:00"), ps).map((p) => p.slug)).toEqual(["privacy"]);
    expect(pendingLegal(KST("2030-01-10T00:00:00"), ps)).toEqual([]);
  });

  it("안내: 정책마다 한 줄, 시행일(D49 형식)과 그 정책의 바뀐 점 링크, 정보 톤, 라이브 영역 아님", () => {
    const t = renderHtml(html`${legalChangeNotice([page("privacy", "개인정보 처리방침", "2030-01-10")])}`);
    expect(t).toContain(`<p>${COPY.legalChange.body("개인정보 처리방침", "2030. 1. 10.")} <a href="/privacy#history">${COPY.legalChange.link("개인정보 처리방침").replaceAll(" ", "\u00a0")}</a></p>`);
    expect(t).toContain("tone-info");
    expect(t).not.toContain("role=");
    expect(legalChangeNotice([])).toBe("");
  });
});

describe("홈·정책 페이지에 그린다", () => {
  const config = { authorizeUrl: "https://chzzk.example.invalid/authorize", publicOrigin: "https://worker.test" } as unknown as Config;
  const entry = entryContext({ get: () => null });
  const release = { kind: "none" } as const;
  const first = LEGAL[0];
  if (first === undefined || first.effective === null) throw new Error("정책 원천이 없다");
  const before = KST(`${first.effective}T00:00:00`) - 1;
  const after = KST(`${first.effective}T00:00:00`);

  it("시행일 전에는 홈 맨 위 띠에, 시행일부터는 없다", async () => {
    const t1 = await renderLanding(config, { entry, release, notice: null, now: before }).text();
    expect(t1).toContain(COPY.legalChange.link(first.title).replaceAll(" ", "\u00a0"));
    expect(t1.indexOf('id="legal-change-body"')).toBeLessThan(t1.indexOf("<h1"));
    const t2 = await renderLanding(config, { entry, release, notice: null, now: after }).text();
    expect(t2).not.toContain('id="legal-change-body"');
  });

  it("정책 페이지 머리(제목·시행일 줄 다음)에 그 정책의 안내만", async () => {
    const t = await renderLegal(config, first, before).text();
    expect(t.indexOf('id="legal-change-body"')).toBeGreaterThan(t.indexOf("<h1"));
    for (const p of LEGAL) if (p.slug !== first.slug) expect(t).not.toContain(COPY.legalChange.link(p.title).replaceAll(" ", "\u00a0"));
    expect(await renderLegal(config, first, after).text()).not.toContain('id="legal-change-body"');
  });
});
