// core/cookies(docs/design/worker.md §6.2): 프로토콜로 가르는 이름·Secure, 정확한 Set-Cookie, 읽기의 닫힌 판정.
import { describe, expect, it } from "vitest";
import { clearCookie, cookieSpec, FLASH_MAX_AGE, FLOW_MAX_AGE, flowCookieValue, hasCookieName, readCookie, readFlowCookie, SESSION_MAX_AGE, setCookie } from "../../src/core/cookies";

const V = "cdw_" + "A".repeat(43);

describe("cookieSpec", () => {
  it.each([
    ["https://dist.example.test", { session: "__Host-cdl_s", flow: "__Host-cdl_f", flash: "__Host-cdl_flash", secure: true }],
    ["https://localhost:8787", { session: "__Host-cdl_s", flow: "__Host-cdl_f", flash: "__Host-cdl_flash", secure: true }],
    ["http://localhost:8787", { session: "cdl_s", flow: "cdl_f", flash: "cdl_flash", secure: false }],
    ["http://127.0.0.1:8787", { session: "cdl_s", flow: "cdl_f", flash: "cdl_flash", secure: false }],
  ])("%s", (origin, want) => {
    expect(cookieSpec(origin)).toEqual(want);
  });

  it.each(["ftp://x.example.test", "file:///tmp/x", "data:text/plain,x"])("다른 프로토콜은 던진다: %s", (o) => {
    expect(() => cookieSpec(o)).toThrow(TypeError);
  });
  it("URL이 아니면 던진다", () => {
    expect(() => cookieSpec("not a url")).toThrow();
  });
});

describe("setCookie·clearCookie", () => {
  const https = cookieSpec("https://dist.example.test");
  const dev = cookieSpec("http://localhost:8787");

  it("정확한 헤더 문자열", () => {
    expect(SESSION_MAX_AGE).toBe(43_200);
    expect(FLOW_MAX_AGE).toBe(600);
    expect(setCookie(https, "session", V)).toBe(`__Host-cdl_s=${V}; Max-Age=43200; Path=/; HttpOnly; SameSite=Lax; Secure`);
    expect(setCookie(https, "flow", "cdf_x")).toBe("__Host-cdl_f=cdf_x; Max-Age=600; Path=/; HttpOnly; SameSite=Lax; Secure");
    expect(setCookie(dev, "session", V)).toBe(`cdl_s=${V}; Max-Age=43200; Path=/; HttpOnly; SameSite=Lax`);
    expect(setCookie(dev, "flow", "cdf_x")).toBe("cdl_f=cdf_x; Max-Age=600; Path=/; HttpOnly; SameSite=Lax");
  });

  it("flash 역할: Max-Age=60, https는 __Host-cdl_flash + Secure, http는 cdl_flash", () => {
    expect(FLASH_MAX_AGE).toBe(60);
    expect(setCookie(https, "flash", "loggedIn")).toBe("__Host-cdl_flash=loggedIn; Max-Age=60; Path=/; HttpOnly; SameSite=Lax; Secure");
    expect(setCookie(dev, "flash", "loggedIn")).toBe("cdl_flash=loggedIn; Max-Age=60; Path=/; HttpOnly; SameSite=Lax");
    expect(clearCookie(https, "flash")).toBe("__Host-cdl_flash=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure");
    expect(clearCookie(dev, "flash")).toBe("cdl_flash=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax");
  });

  it("세 역할의 이름은 서로 다르다(session·flow·flash)", () => {
    for (const o of ["https://dist.example.test", "http://localhost:8787"]) {
      const s = cookieSpec(o);
      expect(new Set([s.session, s.flow, s.flash]).size).toBe(3);
    }
  });

  it("지우기는 빈 값·Max-Age=0에 같은 속성(__Host-는 Secure가 있어야 지워진다)", () => {
    expect(clearCookie(https, "flow")).toBe("__Host-cdl_f=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure");
    expect(clearCookie(dev, "session")).toBe("cdl_s=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax");
  });

  it.each(["", "a;b", "a\r\nSet-Cookie: x=1", "a b", '"q"', "a,b", "a=b", "x".repeat(129), "가"])("값 형식이 틀리면 던진다: %j", (v) => {
    expect(() => setCookie(https, "session", v)).toThrow(TypeError);
  });
});

describe("readCookie", () => {
  it.each([
    ["cdl_s=abc", "cdl_s", "abc"],
    ["  cdl_s=abc  ", "cdl_s", "abc"],
    ["a=1; cdl_s=abc; b=2", "cdl_s", "abc"],
    ["a=1;cdl_s=abc", "cdl_s", "abc"],
    [`__Host-cdl_s=${V}`, "__Host-cdl_s", V],
    ["cdl_s=abc", "__Host-cdl_s", null],
    ["__Host-cdl_s=abc", "cdl_s", null],
    ["xcdl_s=abc", "cdl_s", null],
    ["cdl_s=abc; cdl_s=def", "cdl_s", null],
    ["cdl_s=abc; cdl_s=abc", "cdl_s", null],
    ['cdl_s="abc"', "cdl_s", null],
    ["cdl_s=", "cdl_s", null],
    ["cdl_s=a b", "cdl_s", null],
    ["cdl_s", "cdl_s", null],
    ["", "cdl_s", null],
    [null, "cdl_s", null],
  ] as const)("%j에서 %s → %j", (h, name, want) => {
    expect(readCookie(h, name)).toBe(want);
  });
});

describe("hasCookieName(지울지만 정한다)", () => {
  it.each([
    ["cdl_f=abc", true],
    ["cdl_f=a.b", true],
    ["cdl_f=", true],
    ["cdl_f=x; cdl_f=y", true],
    ['a=1; cdl_f="q"', true],
    ["xcdl_f=abc", false],
    ["cdl_f", false],
    ["", false],
    [null, false],
  ] as const)("%j → %s", (h, want) => {
    expect(hasCookieName(h, "cdl_f")).toBe(want);
  });
});

describe("흐름 쿠키에 잇는 초대 토큰(ADR-1001)", () => {
  const dev = cookieSpec("http://localhost:8787");
  const F = `cdf_${"a".repeat(43)}`;
  const I = `cdi_${"b".repeat(43)}`;
  it("쓰고 읽은 값이 같다", () => {
    for (const invite of [null, I]) expect(readFlowCookie(setCookie(dev, "flow", flowCookieValue(F, invite)).split(";")[0] ?? "", dev)).toEqual({ binder: F, invite });
  });
  it.each([["binder만 형식 밖", `cdx_${"a".repeat(43)}`], ["초대 쪽이 잘림", F + I.slice(0, -1)], ["초대 쪽이 다른 종류", F + F], ["초대만", I], ["뒤에 더 붙음", `${F}${I}x`]])("%s → null", (_n, v) => {
    expect(readFlowCookie(`cdl_f=${v}`, dev)).toBeNull();
  });
});
