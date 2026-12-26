// 크래시 보고 저장(UI 개편 F2-M1, AC-F2-04·05·06·07, worker.md 구현 중 변경 123): 열 고정 목록, 세션당 하루 5·하루 500(행 수),
// 전체 상한 5,000, 30일 보유(알람), 거절 때 저장 0.
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CRASH_COLUMNS, CRASH_DAILY_MAX, CRASH_KEEP_DAYS, CRASH_ROW_CAP, CRASH_SESSION_DAILY_MAX, crashExpiresAt, utcDay } from "../../src/core/crash";
import { newToken } from "../../src/core/token";
import type { Db } from "../../src/store/db";
import { sweep } from "../../src/store/sweep";
import { A1, ADMINS, C3, CRASH_REPORT as REPORT, DAY, T0, allowedLogin, freshStub, sha, type Stub } from "./helpers";

afterEach(() => {
  vi.useRealTimers();
});

const count = (stub: Stub) => runInDurableObject(stub, (i) => i.db.first<{ n: number }>("SELECT count(*) AS n FROM crash_report")?.n ?? 0);

/** 오늘(now)의 행을 n개 넣는다(상한 검사 없이, 한 트랜잭션) */
function seed(db: Db, day: number, n: number): void {
  for (let k = 0; k < n; k++) {
    db.run("INSERT INTO crash_report (day, format, app_version, os, os_version, arch, kind, location) VALUES (?, 1, '0.17.0', 'linux', 'unknown', 'aarch64', 'unknown', NULL)", day);
  }
}

async function login(stub: Stub, now = T0) {
  const l = await allowedLogin(stub, { now });
  return sha(l.bundle.accessToken);
}

describe("표", () => {
  it("열 이름 = 고정 목록(기기·세션·채널·IP·시각 열 없음)", async () => {
    const cols = await runInDurableObject(freshStub(), (i) => i.db.all<{ name: string }>("SELECT name FROM pragma_table_info('crash_report') ORDER BY cid").map((r) => r.name));
    expect(cols).toEqual([...CRASH_COLUMNS]);
  });

  it("받은 행: 받은 날(UTC 일)과 허용 목록 필드만", async () => {
    const stub = freshStub();
    const h = await login(stub);
    expect(await stub.crashReport(h, REPORT, ADMINS, T0 + 5_000)).toEqual({ ok: true });
    const rows = await runInDurableObject(stub, (i) => i.db.all("SELECT * FROM crash_report"));
    expect(rows).toEqual([{ id: 1, day: utcDay(T0), format: 1, app_version: "0.17.0", os: "windows", os_version: "10.0.26100", arch: "x86_64", kind: "panic", location: "crates/shell/src/manager.rs:120" }]);
    expect(await stub.crashView(T0 + 5_000)).toEqual([{ day: "2030-01-01", ...REPORT }]);
  });
});

describe("관리자 조회의 보유 기간(#338)", () => {
  it("청소 전이라도 지난 행은 보이지 않고, 경계는 crashExpiresAt와 같다", async () => {
    const stub = freshStub();
    const today = utcDay(T0);
    const last = today - CRASH_KEEP_DAYS + 1; // 오늘이 마지막 보유일인 행
    await runInDurableObject(stub, (i, state) =>
      state.storage.transactionSync(() => {
        seed(i.db, today - CRASH_KEEP_DAYS - 1, 1);
        seed(i.db, today - CRASH_KEEP_DAYS, 1);
        seed(i.db, last, 1);
        seed(i.db, today, 1);
      }),
    );
    const days = async (now: number) => (await stub.crashView(now)).map((r) => r.day);
    const ds = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);
    // 청소 없이 4행이 남아 있어도 보유 기간 안의 둘만
    expect(await count(stub)).toBe(4);
    expect(await days(T0)).toEqual([ds(today), ds(last)]);
    // 끝나기 1ms 전까지 보이고 crashExpiresAt 그 시각부터 빠진다
    expect(await days(crashExpiresAt(last) - 1)).toEqual([ds(today), ds(last)]);
    expect(await days(crashExpiresAt(last))).toEqual([ds(today)]);
    expect(await days(crashExpiresAt(today))).toEqual([]);
    // 조회는 지우지 않는다(쓰기 0)
    expect(await count(stub)).toBe(4);
  });
});

describe("세션 유효성(거절 때 저장 0)", () => {
  it("모르는 토큰·형식 밖 해시·끊긴 세션·허가 빠진 세션", async () => {
    const stub = freshStub();
    expect(await stub.crashReport(await sha(newToken("access")), REPORT, ADMINS, T0)).toEqual({ ok: false, code: "invalid_token" });
    expect(await stub.crashReport("x", REPORT, ADMINS, T0)).toEqual({ ok: false, code: "invalid_token" });
    const l = await allowedLogin(stub, { now: T0 });
    const c = await stub.check(await sha(l.bundle.accessToken), ADMINS, T0);
    if (!c.ok) throw new Error(c.code);
    await stub.revoke(c.sessionId, "admin", A1, T0);
    expect(await stub.crashReport(await sha(l.bundle.accessToken), REPORT, ADMINS, T0)).toEqual({ ok: false, code: "session_revoked" });
    const d = await allowedLogin(stub, { channelId: C3, now: T0 });
    await stub.disallow(C3, A1, ADMINS, T0);
    expect(await stub.crashReport(await sha(d.bundle.accessToken), REPORT, ADMINS, T0)).toEqual({ ok: false, code: "not_allowed" });
    // access 만료 뒤
    const e = await allowedLogin(stub, { now: T0 });
    expect(await stub.crashReport(await sha(e.bundle.accessToken), REPORT, ADMINS, e.bundle.accessExpiresAt)).toEqual({ ok: false, code: "invalid_token" });
    expect(await count(stub)).toBe(0);
  });

  it("허가 행 없는 활성 세션(관리자 목록에서 빠진 옛 관리자)·부트스트랩: check와 같이 not_allowed로 끊고 저장 0", async () => {
    const stub = freshStub();
    const l = await allowedLogin(stub, { channelId: C3, now: T0 });
    const h = await sha(l.bundle.accessToken);
    // 차단(disallow) 없이 허가 행만 없다: 세션은 아직 active다
    await runInDurableObject(stub, (i) => i.db.run("DELETE FROM allowlist WHERE channel_id = ?", C3));
    expect(await stub.crashReport(h, REPORT, ADMINS, T0)).toEqual({ ok: false, code: "not_allowed" });
    // judge와 같이 세션을 disallowed로 끊었다: 다음 판정도 같은 답
    expect(await stub.check(h, ADMINS, T0)).toMatchObject({ ok: false, code: "not_allowed" });
    expect(await stub.crashReport(h, REPORT, ADMINS, T0)).toEqual({ ok: false, code: "not_allowed" });
    // 부트스트랩(관리자 0명): 허가 행이 있어도 앱 자격이 없다
    const b = await allowedLogin(stub, { now: T0 });
    expect(await stub.crashReport(await sha(b.bundle.accessToken), REPORT, [], T0)).toEqual({ ok: false, code: "not_allowed" });
    expect(await count(stub)).toBe(0);
  });

  it("RPC도 본문을 다시 거른다: 스키마 밖이면 bad_request·저장 0", async () => {
    const stub = freshStub();
    const h = await login(stub);
    expect(await stub.crashReport(h, { ...REPORT, extra: 1 }, ADMINS, T0)).toEqual({ ok: false, code: "bad_request" });
    expect(await stub.crashReport(h, { ...REPORT, location: "C:/Users/x/a.rs:1" }, ADMINS, T0)).toEqual({ ok: false, code: "bad_request" });
    expect(await count(stub)).toBe(0);
  });
});

describe("한도(AC-F2-06)", () => {
  it(`같은 세션 ${CRASH_SESSION_DAILY_MAX + 1}번째 → rate_limited(session_limit), 다른 세션은 받는다, 다음 날 다시 받는다`, async () => {
    const stub = freshStub();
    const h = await login(stub);
    for (let k = 0; k < CRASH_SESSION_DAILY_MAX; k++) expect(await stub.crashReport(h, REPORT, ADMINS, T0 + k)).toEqual({ ok: true });
    expect(await stub.crashReport(h, REPORT, ADMINS, T0 + 10)).toEqual({ ok: false, code: "rate_limited", reason: "session_limit" });
    expect(await count(stub)).toBe(CRASH_SESSION_DAILY_MAX);
    const other = await login(stub);
    expect(await stub.crashReport(other, REPORT, ADMINS, T0 + 20)).toEqual({ ok: true });
    // 다음 UTC 날(access가 살아 있는 동안): 세션 계수 키에 날이 들어 있다
    const next = await allowedLogin(stub, { now: T0 + DAY - 60_000 });
    const nh = await sha(next.bundle.accessToken);
    for (let k = 0; k < CRASH_SESSION_DAILY_MAX; k++) expect((await stub.crashReport(nh, REPORT, ADMINS, T0 + DAY - 30_000 + k)).ok).toBe(true);
    expect((await stub.crashReport(nh, REPORT, ADMINS, T0 + DAY - 30_000 + 9)).ok).toBe(false);
    expect(await stub.crashReport(nh, REPORT, ADMINS, T0 + DAY)).toEqual({ ok: true });
  });

  it(`하루 ${CRASH_DAILY_MAX + 1}번째 → rate_limited(daily_limit, 그날 행 수 기준), 다음 날은 받는다`, async () => {
    const stub = freshStub();
    await runInDurableObject(stub, (i, state) => state.storage.transactionSync(() => seed(i.db, utcDay(T0), CRASH_DAILY_MAX - 1)));
    const h = await login(stub);
    expect(await stub.crashReport(h, REPORT, ADMINS, T0)).toEqual({ ok: true });
    const h2 = await login(stub);
    expect(await stub.crashReport(h2, REPORT, ADMINS, T0)).toEqual({ ok: false, code: "rate_limited", reason: "daily_limit" });
    expect(await count(stub)).toBe(CRASH_DAILY_MAX);
    // 어제 행은 오늘 상한에 들어가지 않는다
    const tomorrow = await allowedLogin(stub, { now: T0 + DAY });
    expect(await stub.crashReport(await sha(tomorrow.bundle.accessToken), REPORT, ADMINS, T0 + DAY)).toEqual({ ok: true });
  });
});

describe("보유·상한(AC-F2-05)", () => {
  it(`${CRASH_ROW_CAP + 1}번째 행 → ${CRASH_ROW_CAP}행(가장 오래된 행이 빠진다)`, async () => {
    const stub = freshStub();
    // 날마다 상한 밑으로 흩어 넣는다(하루 500 상한은 RPC만 본다)
    await runInDurableObject(stub, (i, state) =>
      state.storage.transactionSync(() => {
        for (let d = 0; d < CRASH_ROW_CAP / 250; d++) seed(i.db, utcDay(T0) - 19 + d, 250);
      }),
    );
    expect(await count(stub)).toBe(CRASH_ROW_CAP);
    const h = await login(stub, T0 + DAY);
    expect(await stub.crashReport(h, REPORT, ADMINS, T0 + DAY)).toEqual({ ok: true });
    expect(await count(stub)).toBe(CRASH_ROW_CAP);
    const ids = await runInDurableObject(stub, (i) => i.db.first<{ lo: number; hi: number }>("SELECT min(id) AS lo, max(id) AS hi FROM crash_report"));
    expect(ids).toEqual({ lo: 2, hi: CRASH_ROW_CAP + 1 });
  });

  it(`받은 날 + ${CRASH_KEEP_DAYS}일 → 알람 뒤 0, 하루 덜 된 행은 남고 그 행이 끝나는 때로 알람을 다시 둔다`, async () => {
    const now = T0 + 40 * DAY + 3_600_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const stub = freshStub();
    const today = utcDay(now);
    await runInDurableObject(stub, async (i, state) => {
      state.storage.transactionSync(() => {
        seed(i.db, today - CRASH_KEEP_DAYS - 1, 1);
        seed(i.db, today - CRASH_KEEP_DAYS, 2);
        seed(i.db, today - CRASH_KEEP_DAYS + 1, 1);
      });
      await state.storage.setAlarm(now);
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const after = await runInDurableObject(stub, async (i, state) => ({
      days: i.db.all<{ day: number }>("SELECT day FROM crash_report").map((r) => r.day),
      alarm: await state.storage.getAlarm(),
    }));
    expect(after.days).toEqual([today - CRASH_KEEP_DAYS + 1]);
    // 크래시 행만 남으면 1시간마다 돌지 않고 그 행이 끝나는 때(내일 0시 UTC)에 돈다
    expect(after.alarm).toBe(crashExpiresAt(today - CRASH_KEEP_DAYS + 1));
    vi.setSystemTime(crashExpiresAt(today - CRASH_KEEP_DAYS + 1));
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await count(stub)).toBe(0);
    expect(await runInDurableObject(stub, (_i, state) => state.storage.getAlarm())).toBeNull();
  });

  it("청소는 멱등이고 크래시 행만으로는 remaining이 아니다", async () => {
    await runInDurableObject(freshStub(), (i) => {
      seed(i.db, utcDay(T0), 3);
      const r = sweep(i.db, T0);
      expect(r).toEqual({ deleted: 0, remaining: false, nextAt: crashExpiresAt(utcDay(T0)) });
      expect(sweep(i.db, T0).deleted).toBe(0);
    });
  });

});
