// 시행 중인 이용약관 판과 동의 화면을 켤 시각(ADR-0802).
import { describe, expect, it } from "vitest";
import type { MdPage } from "../../src/http/markup";
import { termsState } from "../../src/http/terms-state";

const at = (iso: string): number => Date.parse(iso);
const page = (o: Partial<MdPage>): MdPage => ({ slug: "terms", title: "t", summary: null, updated: null, effective: "2027-02-01", related: [], blocks: [], ...o });

describe("termsState", () => {
  it("실제 원천: 2027-02-01 한국 시간 0시 정각에 켜진다", () => {
    expect(termsState(at("2027-01-31T23:59:59.999+09:00"))).toEqual({ version: "2026-12-24", gate: null, change: null });
    const on = termsState(at("2027-02-01T00:00:00+09:00"));
    expect(on.version).toBe("2027-02-01");
    expect(on.gate).toEqual({ version: "2027-02-01", required: "2027-02-01" });
    expect(on.change).not.toBeNull();
  });

  it("오타 수정 판은 다시 묻지 않는다: version만 바뀌고 required는 그대로", () => {
    const p = page({ effective: "2027-05-01", terms: { previous: "2027-02-01", consent: ["2027-02-01"], change: "x" } });
    expect(termsState(at("2027-04-30T12:00:00+09:00"), p).gate).toEqual({ version: "2027-02-01", required: "2027-02-01" });
    expect(termsState(at("2027-05-01T00:00:00+09:00"), p).gate).toEqual({ version: "2027-05-01", required: "2027-02-01" });
  });

  it("다음 중요 변경을 예고하는 동안 지금 판의 동의가 꺼지지 않고 새 요지도 보이지 않는다", () => {
    const p = page({ effective: "2027-09-01", terms: { previous: "2027-02-01", consent: ["2027-02-01", "2027-09-01"], change: "새 요지" } });
    expect(termsState(at("2027-08-31T23:00:00+09:00"), p)).toEqual({ version: "2027-02-01", gate: { version: "2027-02-01", required: "2027-02-01" }, change: null });
    expect(termsState(at("2027-09-01T00:00:00+09:00"), p)).toEqual({ version: "2027-09-01", gate: { version: "2027-09-01", required: "2027-09-01" }, change: "새 요지" });
  });
});
