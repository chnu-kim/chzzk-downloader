// 삭제 요청 확인 값(core/erase-code.ts, 사이트 개편 3회차): 채널에 묶이고 세션과 무관하며, 보인 기한까지 대조가 통과한다.
import { describe, expect, it } from "vitest";
import { ERASE_CODE_LEN, ERASE_CODE_PERIOD_MS, eraseCode, eraseCodeOk, normalizeEraseCode } from "../../src/core/erase-code";

const KEY = "ab".repeat(32);
const OTHER_KEY = "cd".repeat(32);
const CH = "0".repeat(30) + "b2";
const CH2 = "0".repeat(30) + "c3";
const T = 100 * ERASE_CODE_PERIOD_MS + 12_345;

describe("eraseCode", () => {
  it("8자 Crockford base32(I·L·O·U 없음), 같은 키·채널·기간이면 같은 값", async () => {
    const a = await eraseCode(KEY, CH, T);
    expect(a.code).toMatch(new RegExp(`^[0-9A-HJKMNP-TV-Z]{${String(ERASE_CODE_LEN)}}$`));
    expect((await eraseCode(KEY, CH, T + 1000)).code).toBe(a.code);
    expect((await eraseCode(KEY, CH2, T)).code).not.toBe(a.code);
    expect((await eraseCode(OTHER_KEY, CH, T)).code).not.toBe(a.code);
  });

  it("쓸 수 있는 기한은 다음 기간의 끝이다(보인 뒤 적어도 14일)", async () => {
    const a = await eraseCode(KEY, CH, T);
    expect(a.validUntil).toBe(102 * ERASE_CODE_PERIOD_MS);
    expect(a.validUntil - T).toBeGreaterThanOrEqual(ERASE_CODE_PERIOD_MS);
  });

  it("키 형식이 틀리면 던진다", async () => {
    await expect(eraseCode("xyz", CH, T)).rejects.toThrow();
  });
});

describe("eraseCodeOk", () => {
  it("지금 기간과 바로 앞 기간 값을 받고, 기한이 지나면 거부한다", async () => {
    const { code, validUntil } = await eraseCode(KEY, CH, T);
    expect(await eraseCodeOk(KEY, CH, code, T)).toBe(true);
    expect(await eraseCodeOk(KEY, CH, code, validUntil - 1)).toBe(true);
    expect(await eraseCodeOk(KEY, CH, code, validUntil)).toBe(false);
  });

  it("다른 채널·다른 키·틀린 글자·틀린 길이는 거부한다", async () => {
    const { code } = await eraseCode(KEY, CH, T);
    expect(await eraseCodeOk(KEY, CH2, code, T)).toBe(false);
    expect(await eraseCodeOk(OTHER_KEY, CH, code, T)).toBe(false);
    const flipped = (code[0] === "0" ? "1" : "0") + code.slice(1);
    expect(await eraseCodeOk(KEY, CH, flipped, T)).toBe(false);
    expect(await eraseCodeOk(KEY, CH, code.slice(1), T)).toBe(false);
    expect(await eraseCodeOk(KEY, CH, `${code}0`, T)).toBe(false);
    expect(await eraseCodeOk(KEY, CH, "!!!!!!!!", T)).toBe(false);
    expect(await eraseCodeOk("nope", CH, code, T)).toBe(false);
  });

  it("공백·하이픈·소문자와 헷갈리는 글자(O→0, I·L→1)는 같은 값으로 읽는다", async () => {
    expect(normalizeEraseCode(" ab-cd ef o1 ")).toBe("ABCDEF01");
    expect(normalizeEraseCode("il")).toBe("11");
    const { code } = await eraseCode(KEY, CH, T);
    const loose = `${code.slice(0, 4).toLowerCase()} - ${code.slice(4)}`.replace(/0/g, "o").replace(/1/g, "l");
    expect(await eraseCodeOk(KEY, CH, loose, T)).toBe(true);
  });
});
