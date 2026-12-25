// 허용목록·거부 기록·관리 화면(worker.md 구현 중 변경 20·22).
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { AUDIT_KEEP_MS, DENIED_KEEP_MS, recordDenied } from "../../src/store/allowlist";
import { A1, ADMINS, B2, C3, D4, T0, appLogin, begin, closedStub, freshStub, meter, query, sha, webLogin } from "./helpers";

const DAY_MS = 86_400_000;

const deny = async (stub: ReturnType<typeof freshStub>, channelId: string, name: string, now: number) => {
  const b = await begin(stub, { now });
  return stub.finish(b.flowId, { type: "user", channelId, channelName: name }, ADMINS, now, undefined, null);
};

describe("allow·disallow", () => {
  it("L1 allow: 형식 검사, 행과 감사, 메모 갱신", async () => {
    const stub = await closedStub();
    expect(await stub.allow("xyz", "", A1, T0)).toEqual({ ok: false, code: "bad_channel_id" });
    expect(await stub.allow(B2, "메모", A1, T0)).toEqual({ ok: true });
    expect(await query(stub, "SELECT channel_id, note, added_by, added_at FROM allowlist")).toEqual([{ channel_id: B2, note: "메모", added_by: A1, added_at: T0 }]);
    expect(await query(stub, "SELECT actor, action, target FROM audit")).toEqual([{ actor: A1, action: "allow", target: B2 }]);
    expect(await stub.allow(B2, "다른 메모", A1, T0 + 1)).toEqual({ ok: true });
    expect(await query(stub, "SELECT note, added_at FROM allowlist")).toEqual([{ note: "다른 메모", added_at: T0 }]);
  });

  it("L1b 빈 메모로 다시 allow하면 있던 메모가 남는다(worker.md 구현 중 변경 38 (카))", async () => {
    const stub = await closedStub();
    expect(await stub.allow(B2, "메모", A1, T0)).toEqual({ ok: true });
    expect(await stub.allow(B2, "", A1, T0 + 1)).toEqual({ ok: true });
    expect(await query(stub, "SELECT note FROM allowlist")).toEqual([{ note: "메모" }]);
    expect(await stub.allow(C3, "", A1, T0)).toEqual({ ok: true });
    expect(await query(stub, "SELECT note FROM allowlist WHERE channel_id = ?", C3)).toEqual([{ note: null }]);
  });

  it("L2b 허용목록에 없는 채널의 disallow는 차단 행만 쓰고(세션은 건드리지 않는다), 이미 차단됐으면 not_found이고 아무것도 쓰지 않는다(allowlist-open.md §3.3)", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "", A1, T0);
    await appLogin(stub);
    expect(await stub.disallow(C3, A1, ADMINS, T0 + 1)).toEqual({ ok: true });
    expect(await query(stub, "SELECT channel_id, blocked_by FROM blocked")).toEqual([{ channel_id: C3, blocked_by: A1 }]);
    expect(await query(stub, "SELECT count(*) AS n FROM audit WHERE action = 'disallow'")).toEqual([{ n: 1 }]);
    expect(await query(stub, "SELECT status FROM session")).toEqual([{ status: "active" }]);
    const before = await meter(stub);
    expect(await stub.disallow(C3, A1, ADMINS, T0 + 2)).toEqual({ ok: false, code: "not_found" });
    expect((await meter(stub)).written).toBe(before.written);
    expect(await query(stub, "SELECT count(*) AS n FROM audit WHERE action = 'disallow'")).toEqual([{ n: 1 }]);
  });

  it("L2c 허가 행이 없는 채널(옛 관리자)을 차단해도 세션이 폐기된다: 차단 → 다시 허가해도 옛 토큰이 살아나지 않는다(Codex 리뷰)", async () => {
    const stub = await closedStub();
    // C3는 ADMIN_CHANNEL_IDS에 있어 허가 행 없이 로그인한다
    const l = await appLogin(stub, { channelId: C3, admins: [A1, C3] });
    expect(await query(stub, "SELECT status FROM session WHERE channel_id = ?", C3)).toEqual([{ status: "active" }]);
    // 이후 C3가 관리자 목록에서 빠졌다. 다른 관리자가 차단했다가 다시 허가한다
    expect(await stub.disallow(C3, A1, [A1], T0 + 1)).toEqual({ ok: true });
    expect(await query(stub, "SELECT status, revoked_why FROM session WHERE channel_id = ?", C3)).toEqual([{ status: "revoked", revoked_why: "disallowed" }]);
    expect(await stub.allow(C3, "", A1, T0 + 2, [A1])).toEqual({ ok: true });
    expect(await stub.check(await sha(l.bundle.accessToken), [A1], T0 + 3)).toMatchObject({ ok: false, code: "not_allowed" });
  });

  it("L2 관리자는 disallow 409(is_admin): 행이 있어도 없어도 아무것도 쓰지 않는다", async () => {
    const stub = await closedStub();
    await stub.allow(A1, "", A1, T0);
    const before = await meter(stub);
    expect(await stub.disallow(A1, A1, ADMINS, T0 + 1)).toEqual({ ok: false, code: "is_admin" });
    expect(await meter(stub)).toEqual(before);
    expect(await query(stub, "SELECT count(*) AS n FROM allowlist")).toEqual([{ n: 1 }]);
    const empty = await closedStub();
    expect(await empty.disallow(A1, A1, ADMINS, T0)).toEqual({ ok: false, code: "is_admin" });
    expect(await empty.disallow("xyz", A1, ADMINS, T0)).toEqual({ ok: false, code: "bad_channel_id" });
  });

  it("L3 disallow: 행 삭제와 그 채널 세션 전부 폐기(unclaimed·active), 감사", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "", A1, T0);
    const l = await appLogin(stub);
    const pending = await begin(stub);
    await stub.finish(pending.flowId, { type: "user", channelId: B2, channelName: "채널" }, ADMINS, T0, undefined, null);
    await stub.allow(C3, "", A1, T0);
    const other = await appLogin(stub, { channelId: C3 });
    expect(await stub.disallow(B2, A1, ADMINS, T0 + 1)).toEqual({ ok: true });
    expect(await query(stub, "SELECT count(*) AS n FROM allowlist WHERE channel_id = ?", B2)).toEqual([{ n: 0 }]);
    expect(await query(stub, "SELECT status, revoked_why, channel_id FROM session ORDER BY channel_id")).toEqual([
      { status: "revoked", revoked_why: "disallowed", channel_id: B2 },
      { status: "revoked", revoked_why: "disallowed", channel_id: B2 },
      { status: "active", revoked_why: null, channel_id: C3 },
    ]);
    expect(await query(stub, "SELECT actor, target FROM audit WHERE action = 'disallow'")).toEqual([{ actor: A1, target: B2 }]);
    expect(await stub.check(await sha(l.bundle.accessToken), ADMINS, T0 + 2)).toMatchObject({ ok: false, code: "not_allowed" });
    expect((await stub.check(await sha(other.bundle.accessToken), ADMINS, T0 + 2)).ok).toBe(true);
  });
});

describe("denied", () => {
  it("L4 같은 채널의 거부는 1시간에 한 번만 센다", async () => {
    const stub = await closedStub();
    await deny(stub, C3, "이름1", T0);
    expect(await query(stub, "SELECT attempts, last_at FROM denied")).toEqual([{ attempts: 1, last_at: T0 }]);
    await deny(stub, C3, "이름2", T0 + 3_600_000);
    expect(await query(stub, "SELECT attempts, last_at, channel_name FROM denied")).toEqual([{ attempts: 1, last_at: T0, channel_name: "이름1" }]);
    await deny(stub, C3, "이름3", T0 + 3_600_001);
    expect(await query(stub, "SELECT attempts, last_at, channel_name FROM denied")).toEqual([{ attempts: 2, last_at: T0 + 3_600_001, channel_name: "이름3" }]);
  });

  it("L5 표는 200행 상한(가장 오래된 것부터 빠진다)", async () => {
    const stub = await closedStub();
    await runInDurableObject(stub, (inst) => {
      for (let i = 0; i < 201; i++) recordDenied(inst.db, i.toString(16).padStart(32, "0"), "x", T0 + i);
      expect(inst.db.first<{ n: number }>("SELECT count(*) AS n FROM denied")?.n).toBe(200);
      expect(inst.db.first("SELECT 1 AS x FROM denied WHERE channel_id = ?", (0).toString(16).padStart(32, "0"))).toBeNull();
      expect(inst.db.first("SELECT 1 AS x FROM denied WHERE channel_id = ?", (200).toString(16).padStart(32, "0"))).not.toBeNull();
    });
  });

  it("L6 allowDenied: 기록이 없으면 false, 있으면 허용목록으로 옮기고 다음 로그인이 통과", async () => {
    const stub = await closedStub();
    expect(await stub.allowDenied(D4, A1, T0)).toBe(false);
    expect(await deny(stub, D4, "거부 때 이름", T0)).toMatchObject({ type: "loopback", result: "denied" });
    expect(await stub.allowDenied(D4, A1, T0 + 1)).toBe(true);
    expect(await query(stub, "SELECT channel_id, channel_name FROM allowlist")).toEqual([{ channel_id: D4, channel_name: "거부 때 이름" }]);
    expect(await query(stub, "SELECT count(*) AS n FROM denied")).toEqual([{ n: 0 }]);
    const l = await appLogin(stub, { channelId: D4, now: T0 + 2 });
    expect(l.bundle.channelId).toBe(D4);

    // 이미 허용된 채널의 거부 기록(부트스트랩 때 거부): [허용]은 메모·추가자를 그대로 두고 거부 기록만 지운다
    const boot = await closedStub();
    expect(await boot.allow(B2, "친구 메모", A1, T0)).toEqual({ ok: true });
    const b = await begin(boot);
    expect(await boot.finish(b.flowId, { type: "user", channelId: B2, channelName: "친구" }, [], T0, undefined, null)).toMatchObject({ type: "loopback", result: "denied" });
    expect(await boot.allowDenied(B2, D4, T0 + 1)).toBe(true);
    expect(await query(boot, "SELECT channel_id, note, added_by, added_at FROM allowlist")).toEqual([{ channel_id: B2, note: "친구 메모", added_by: A1, added_at: T0 }]);
    expect(await query(boot, "SELECT count(*) AS n FROM denied")).toEqual([{ n: 0 }]);
    expect(await query(boot, "SELECT actor, action, target FROM audit ORDER BY id")).toEqual([
      { actor: A1, action: "allow", target: B2 },
      { actor: D4, action: "allow", target: B2 },
    ]);
  });

  it("L7 dismissDenied", async () => {
    const stub = await closedStub();
    await deny(stub, C3, "x", T0);
    expect(await stub.dismissDenied(C3, A1, T0 + 1)).toBe(true);
    expect(await query(stub, "SELECT actor, action, target FROM audit WHERE action = 'dismiss'")).toEqual([{ actor: A1, action: "dismiss", target: C3 }]);
    expect(await stub.dismissDenied(C3, A1, T0 + 2)).toBe(false);
  });
});

describe("관리 화면·내 세션", () => {
  it("L8 adminView: 허용목록의 활성 세션 수, 세션의 recovered, 거부, 감사 최신순", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "메모", A1, T0);
    const l = await appLogin(stub, { channelId: B2 });
    await webLogin(stub, { channelId: A1 });
    await stub.allow(C3, "", A1, T0 + 10);
    await deny(stub, D4, "거부됨", T0 + 20);
    const first = await stub.rotate(await sha(l.bundle.refreshToken), ADMINS, T0 + 1000);
    expect(first.ok).toBe(true);
    await stub.rotate(await sha(l.bundle.refreshToken), ADMINS, T0 + 2000);
    const v = await stub.adminView(T0 + 3000);
    expect(v.allowlist.map((a) => [a.channelId, a.activeSessions])).toEqual([
      [C3, 0],
      [B2, 1],
    ]);
    expect(v.allowlist.find((a) => a.channelId === B2)).toMatchObject({ note: "메모", addedBy: A1, addedAt: T0 });
    expect(v.denied).toEqual([{ channelId: D4, channelName: "거부됨", firstAt: T0 + 20, lastAt: T0 + 20, attempts: 1, invitedBy: null, blocked: false }]);
    expect(v.sessions.map((s) => [s.kind, s.channelId, s.recovered]).sort()).toEqual([
      ["app", B2, 1],
      ["web", A1, 0],
    ]);
    expect(v.audit[0]).toMatchObject({ action: "refresh_recovered", actor: "system" });
    expect(v.audit.at(-1)).toMatchObject({ action: "allow", target: B2 });
    expect(v.audit.length).toBeLessThanOrEqual(50);
  });

  it("L9 mySessions·revokeMine: 자기 채널의 세션만", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "", A1, T0);
    const mine = await appLogin(stub, { channelId: B2 });
    const web = await webLogin(stub, { channelId: B2 });
    const admin = await appLogin(stub, { channelId: A1, now: T0 + 1 });
    const list = await stub.mySessions(B2, T0 + 2);
    expect(list.map((s) => s.kind).sort()).toEqual(["app", "web"]);
    expect(list.every((s) => s.createdAt === T0 && s.lastSeenAt === T0)).toBe(true);
    const adminSid = (await stub.check(await sha(admin.bundle.accessToken), ADMINS, T0 + 2));
    if (!adminSid.ok) throw new Error(adminSid.code);
    expect(await stub.revokeMine(B2, adminSid.sessionId, T0 + 3)).toBe(false);
    const own = list.find((s) => s.kind === "app")!;
    expect(await stub.revokeMine(B2, own.id, T0 + 3)).toBe(true);
    expect(await stub.revokeMine(B2, own.id, T0 + 4)).toBe(false);
    expect(await stub.check(await sha(mine.bundle.accessToken), ADMINS, T0 + 5)).toEqual({ ok: false, code: "session_revoked", why: "user" });
    expect(await query(stub, "SELECT actor, target FROM audit WHERE action = 'revoke_session'")).toEqual([{ actor: B2, target: own.id.slice(0, 6) }]);
    expect((await stub.webCheck(await sha(web.cookieToken), ADMINS, T0 + 5)).ok).toBe(true);
    expect(await stub.mySessions("x", T0)).toEqual([]);
    expect((await stub.mySessions(B2, T0 + 5)).map((s) => s.kind)).toEqual(["web"]);
  });
});

// 삭제 요청 확인 값(사이트 개편 3회차): 그 채널의 내 기기·거부 판이 보이는 값. meView가 키를 만든다
const eraseCodeOf = async (stub: Awaited<ReturnType<typeof closedStub>>, id: string, t: number): Promise<string> => (await stub.meView(id, ADMINS, t)).eraseCode?.code ?? "";

describe("삭제 요청 처리(erase)·보관 기간 필터·meView(사이트 개편 2회차)", () => {
  it("L10 erase 차단: 허가·위임을 지우고 로그인을 끊는 것은 보통 차단과 같고, 차단 행·거부 기록·끊긴 로그인에 채널 이름을 남기지 않는다", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "", A1, T0);
    await appLogin(stub, { channelId: B2, name: "지울 채널" });
    await query(stub, "INSERT INTO denied (channel_id, channel_name, first_at, last_at, attempts) VALUES (?, '지울 채널', ?, ?, 1)", B2, T0, T0);
    // 확인 값이 없거나 틀리면 아무것도 바뀌지 않는다
    expect(await stub.disallow(B2, A1, ADMINS, T0 + 1, true)).toEqual({ ok: false, code: "bad_erase_code" });
    const code = await eraseCodeOf(stub, B2, T0);
    expect(await stub.disallow(B2, A1, ADMINS, T0 + 1, true, "00000000")).toEqual({ ok: false, code: "bad_erase_code" });
    expect(await stub.disallow(C3, A1, ADMINS, T0 + 1, true, code)).toEqual({ ok: false, code: "bad_erase_code" });
    expect(await query(stub, "SELECT count(*) AS n FROM allowlist WHERE channel_id = ?", B2)).toEqual([{ n: 1 }]);
    // 공백·하이픈·소문자는 같은 값으로 읽는다
    expect(await stub.disallow(B2, A1, ADMINS, T0 + 1, true, ` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `)).toEqual({ ok: true });
    expect(await query(stub, "SELECT count(*) AS n FROM allowlist WHERE channel_id = ?", B2)).toEqual([{ n: 0 }]);
    expect(await query(stub, "SELECT channel_id, channel_name, blocked_by FROM blocked")).toEqual([{ channel_id: B2, channel_name: null, blocked_by: A1 }]);
    expect(await query(stub, "SELECT count(*) AS n FROM denied WHERE channel_id = ?", B2)).toEqual([{ n: 0 }]);
    expect(await query(stub, "SELECT status, channel_name FROM session WHERE channel_id = ?", B2)).toEqual([{ status: "revoked", channel_name: null }]);
    expect(await query(stub, "SELECT actor, target FROM audit WHERE action = 'disallow'")).toEqual([{ actor: A1, target: B2 }]);
  });

  it("L11 이미 이름과 함께 차단된 채널도 erase로 다시 처리해 이름을 지운다(보통 차단은 not_found)", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "", A1, T0);
    await appLogin(stub, { channelId: B2, name: "지울 채널" });
    expect(await stub.disallow(B2, A1, ADMINS, T0 + 1)).toEqual({ ok: true });
    expect(await query(stub, "SELECT channel_name FROM blocked")).toEqual([{ channel_name: "지울 채널" }]);
    expect(await stub.disallow(B2, A1, ADMINS, T0 + 2)).toEqual({ ok: false, code: "not_found" });
    expect(await stub.disallow(B2, A1, ADMINS, T0 + 3, true, await eraseCodeOf(stub, B2, T0 + 3))).toEqual({ ok: true });
    expect(await query(stub, "SELECT channel_name, blocked_at FROM blocked")).toEqual([{ channel_name: null, blocked_at: T0 + 3 }]);
    expect(await query(stub, "SELECT channel_name FROM session WHERE channel_id = ?", B2)).toEqual([{ channel_name: null }]);
    // erase도 관리자·형식 검사는 같다
    expect(await stub.disallow(A1, A1, ADMINS, T0 + 4, true, await eraseCodeOf(stub, A1, T0 + 4))).toEqual({ ok: false, code: "is_admin" });
    expect(await stub.disallow("xyz", A1, ADMINS, T0 + 4, true)).toEqual({ ok: false, code: "bad_channel_id" });
  });

  it("L12 adminView는 보관 기간이 지난 거부 기록·관리 기록을 청소 전에도 보이지 않는다(처리방침 제3조)", async () => {
    const stub = await closedStub();
    const now = T0 + 400 * DAY_MS;
    await query(stub, "INSERT INTO denied (channel_id, channel_name, first_at, last_at, attempts) VALUES (?, 'old', ?, ?, 1)", C3, now - DENIED_KEEP_MS, now - DENIED_KEEP_MS);
    await query(stub, "INSERT INTO denied (channel_id, channel_name, first_at, last_at, attempts) VALUES (?, 'new', ?, ?, 1)", D4, now - DENIED_KEEP_MS + 1, now - DENIED_KEEP_MS + 1);
    await query(stub, "INSERT INTO audit (at, actor, action, target) VALUES (?, 'x', 'allow', 'old')", now - AUDIT_KEEP_MS);
    await query(stub, "INSERT INTO audit (at, actor, action, target) VALUES (?, 'x', 'allow', 'new')", now - AUDIT_KEEP_MS + 1);
    const v = await stub.adminView(now);
    expect(v.denied.map((d) => d.channelId)).toEqual([D4]);
    expect(v.audit.map((a) => a.target)).toEqual(["new"]);
  });

  it("L13 meView.allowed: 허가 행·관리자는 true, 허가가 없는 채널·형식 밖은 false", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "", A1, T0);
    expect((await stub.meView(B2, ADMINS, T0)).allowed).toBe(true);
    expect((await stub.meView(A1, ADMINS, T0)).allowed).toBe(true);
    expect((await stub.meView(C3, ADMINS, T0)).allowed).toBe(false);
    expect(await stub.meView("xyz", ADMINS, T0)).toEqual({ sessions: [], delegated: [], editors: 0, allowed: false, eraseCode: null });
    expect(await stub.disallow(B2, A1, ADMINS, T0 + 1)).toEqual({ ok: true });
    expect((await stub.meView(B2, ADMINS, T0 + 2)).allowed).toBe(false);
  });
});
