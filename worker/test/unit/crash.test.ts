// 크래시 보고 본문 검사(UI 개편 F2-M1, AC-F2-04, 결정 DC-F2.3): 키 집합이 정확히 같고 값마다 모양이 맞을 때만 받는다.
import { describe, expect, it } from "vitest";
import { CRASH_BODY_KEYS, CRASH_COLUMNS, crashExpiresAt, dayString, parseCrashReport, utcDay } from "../../src/core/crash";
import { CRASH_REPORT } from "../store/helpers";

describe("parseCrashReport", () => {
  it("허용 목록 본문은 그대로", () => {
    expect(parseCrashReport(CRASH_REPORT)).toEqual(CRASH_REPORT);
    for (const loc of [null, "external", "app/src-tauri/src/lib.rs:7", "crates/core/src/download/part.rs:1234567"]) {
      expect(parseCrashReport({ ...CRASH_REPORT, location: loc })?.location).toBe(loc);
    }
    for (const v of ["unknown", "10", "15.1.0", "10.0.26100.1"]) expect(parseCrashReport({ ...CRASH_REPORT, osVersion: v })?.osVersion).toBe(v);
    expect(parseCrashReport({ ...CRASH_REPORT, appVersion: "1.2.3-rc.1" })?.appVersion).toBe("1.2.3-rc.1");
    expect(parseCrashReport({ ...CRASH_REPORT, kind: "unknown", os: "macos", arch: "aarch64" })).not.toBeNull();
  });

  it("키 집합이 다르면 null(빠짐·더함)", () => {
    for (const k of CRASH_BODY_KEYS) {
      const o: Record<string, unknown> = { ...CRASH_REPORT };
      delete o[k];
      expect([k, parseCrashReport(o)]).toEqual([k, null]);
    }
    expect(parseCrashReport({ ...CRASH_REPORT, at: 1 })).toBeNull();
  });

  it("값 모양 밖이면 null", () => {
    const bad: Record<string, unknown[]> = {
      format: [2, "1", 1.5, null],
      appVersion: ["", "1.2", "01.2.3", "1.2.3+b", "v1.2.3", 1],
      os: ["Windows", "android", null],
      osVersion: ["ubuntu 22.04", "10.0.a", "", ".1", "1..2", "1.2.3.4.5"],
      arch: ["", "x86 64", "X86_64", "a".repeat(17)],
      kind: ["oom", "Panic", null],
      location: [
        "",
        "crates/a.rs",
        "crates/x/src/a.rs:0",
        "C:/Users/alice/a.rs:1",
        "/home/alice/crates/a.rs:1",
        "crates/../../a.rs:1",
        "crates/x/.hidden/a.rs:1",
        "crates\\x\\a.rs:1",
        "tokio-1.0.0/src/a.rs:1",
        "library/std/src/a.rs:1",
        "external:12",
        `crates/${"a/".repeat(100)}b.rs:1`,
        1,
      ],
    };
    for (const [k, vs] of Object.entries(bad)) for (const v of vs) expect([k, v, parseCrashReport({ ...CRASH_REPORT, [k]: v })]).toEqual([k, v, null]);
    for (const v of [null, [], "x", 1, [CRASH_REPORT]]) expect(parseCrashReport(v)).toBeNull();
  });
});

describe("열·날짜", () => {
  it("저장 열 고정 목록(본문 키 + id·day, 식별자 열 없음)", () => {
    expect([...CRASH_COLUMNS]).toEqual(["id", "day", "format", "app_version", "os", "os_version", "arch", "kind", "location"]);
    expect(CRASH_COLUMNS.some((c) => /session|install|^ip$|user|time|_at$|channel/i.test(c))).toBe(false);
  });

  it("UTC 일 번호·날짜 문자열·만료 시각", () => {
    const t = Date.UTC(2030, 0, 1, 23, 59);
    expect(dayString(utcDay(t))).toBe("2030-01-01");
    expect(crashExpiresAt(utcDay(t))).toBe(Date.UTC(2030, 0, 31));
  });
});
