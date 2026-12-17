// 허가 기록의 미사용 만료(worker.md 구현 중 변경 122): 마지막 사용(로그인·refresh 회전·허가)에서 ALLOWLIST_IDLE_MS가 지나면 청소가 허가 행을 지운다.
// 경계(364일·365일), 사용 시각 갱신(하루 한 번), 옛 NULL 행, 살아 있는 세션, 위임·초대, 차단·관리 기록을 쓰지 않음, nextAt.
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ALLOWLIST_IDLE_MS, AUDIT_KEEP_MS, LAST_LOGIN_REFRESH_MS } from "../../src/store/allowlist";
import { sweep } from "../../src/store/sweep";
import { A1, ADMINS, B2, C3, D4, DAY, T0, allowedLogin, appLogin, closedStub, freshStub, query, sha, webLogin, type Stub } from "./helpers";

const lastLogin = async (stub: Stub, ch: string) =>
  (await query<{ added_at: number; last_login_at: number | null }>(stub, "SELECT added_at, last_login_at FROM allowlist WHERE channel_id = ?", ch))[0] ?? null;
const sweepAt = (stub: Stub, now: number) => runInDurableObject(stub, (i, state) => state.storage.transactionSync(() => sweep(i.db, now)));
const count = async (stub: Stub, sql: string, ...b: (string | number)[]) => (await query<{ n: number }>(stub, `SELECT count(*) AS n FROM ${sql}`, ...b))[0]?.n;

describe("허가 기록 미사용 만료", () => {
  it("만료 기간은 365일, 사용 시각 갱신 간격은 하루다(처리방침 {{ALLOWLIST_IDLE_DAYS}})", () => {
    expect(ALLOWLIST_IDLE_MS).toBe(365 * DAY);
    expect(LAST_LOGIN_REFRESH_MS).toBe(DAY);
  });

  it("경계: 마지막 사용에서 364일이면 남고 365일이면 지운다. 차단 행·관리 기록은 쓰지 않는다", async () => {
    const stub = await closedStub();
    expect(await stub.allow(B2, "", A1, T0, ADMINS)).toEqual({ ok: true });
    expect(await lastLogin(stub, B2)).toEqual({ added_at: T0, last_login_at: T0 });
    expect((await sweepAt(stub, T0 + 364 * DAY)).deleted).toBe(0);
    expect(await lastLogin(stub, B2)).not.toBeNull();
    expect((await sweepAt(stub, T0 + ALLOWLIST_IDLE_MS - 1)).deleted).toBe(0);
    expect(await lastLogin(stub, B2)).not.toBeNull();
    // 같은 때 허가 관리 기록(T0)도 보관 기간이 끝나 함께 지워진다: 허가 행은 지우고 새 관리 기록·차단 행은 쓰지 않는다
    await sweepAt(stub, T0 + ALLOWLIST_IDLE_MS);
    expect(await lastLogin(stub, B2)).toBeNull();
    expect(await count(stub, "blocked")).toBe(0);
    expect(await count(stub, "audit WHERE at > ?", T0)).toBe(0);
    // 두 번째 청소는 아무것도 지우지 않는다(멱등)
    expect((await sweepAt(stub, T0 + ALLOWLIST_IDLE_MS)).deleted).toBe(0);
  });

  it("옛 NULL 행(V5로 되돌린 동안 넣은 행)은 added_at을 기준으로 본다", async () => {
    const stub = await closedStub();
    await runInDurableObject(stub, (i) => {
      i.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at) VALUES (?, 'n', NULL, NULL, 'x', ?)", B2, T0);
      i.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at) VALUES (?, 'n', NULL, NULL, 'x', ?)", C3, T0 + DAY);
    });
    expect((await lastLogin(stub, B2))?.last_login_at).toBeNull();
    expect((await sweepAt(stub, T0 + 365 * DAY)).deleted).toBe(1);
    expect(await lastLogin(stub, B2)).toBeNull();
    expect(await lastLogin(stub, C3)).toEqual({ added_at: T0 + DAY, last_login_at: null });
    // NULL 행도 로그인하면 시각이 채워진다
    await appLogin(stub, { channelId: C3, now: T0 + 2 * DAY });
    expect((await lastLogin(stub, C3))?.last_login_at).toBe(T0 + 2 * DAY);
  });

  it("앱 로그인·웹 로그인·refresh 회전이 사용 시각을 새로 하고, 하루 안의 사용은 다시 쓰지 않는다", async () => {
    const stub = await closedStub();
    await allowedLogin(stub, { now: T0 });
    expect((await lastLogin(stub, B2))?.last_login_at).toBe(T0);
    // 하루 안: 쓰지 않는다
    const l = await appLogin(stub, { now: T0 + DAY - 1 });
    expect((await lastLogin(stub, B2))?.last_login_at).toBe(T0);
    // refresh 회전(하루가 지난 뒤)
    const r = await stub.rotate(await sha(l.bundle.refreshToken), ADMINS, T0 + 2 * DAY);
    expect(r.ok).toBe(true);
    expect((await lastLogin(stub, B2))?.last_login_at).toBe(T0 + 2 * DAY);
    // 웹 로그인
    await webLogin(stub, { channelId: B2, name: "허용 채널", now: T0 + 10 * DAY });
    expect((await lastLogin(stub, B2))?.last_login_at).toBe(T0 + 10 * DAY);
    // 마지막 사용에서 364일이면 남는다(허가 시각에서는 365일이 넘었다)
    await sweepAt(stub, T0 + 10 * DAY + 364 * DAY);
    expect(await lastLogin(stub, B2)).not.toBeNull();
    await sweepAt(stub, T0 + 10 * DAY + ALLOWLIST_IDLE_MS);
    expect(await lastLogin(stub, B2)).toBeNull();
  });

  it("다시 허가(이미 있는 행)는 사용 시각만 새로 하고 added_at은 그대로 둔다", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "메모", A1, T0, ADMINS);
    await stub.allow(B2, "", A1, T0 + 100 * DAY, ADMINS);
    expect(await lastLogin(stub, B2)).toEqual({ added_at: T0, last_login_at: T0 + 100 * DAY });
  });

  it("살아 있는 세션이 있는 채널은 기간이 지나도 남긴다(되돌린 동안 시각을 못 남긴 채널)", async () => {
    const stub = await closedStub();
    await allowedLogin(stub, { now: T0 });
    // 사용 시각을 1년 전으로 돌려 V5 기간을 흉내 낸다
    await runInDurableObject(stub, (i) => i.db.run("UPDATE allowlist SET last_login_at = ?, added_at = ?", T0 - ALLOWLIST_IDLE_MS, T0 - ALLOWLIST_IDLE_MS));
    await sweepAt(stub, T0 + 1);
    expect(await lastLogin(stub, B2)).not.toBeNull();
    // 세션이 모두 끊기면(폐기) 다음 청소가 지운다
    await runInDurableObject(stub, (i) => i.db.run("UPDATE session SET status = 'revoked', revoked_at = ?, revoked_why = 'logout'", T0 + 2));
    await sweepAt(stub, T0 + 3);
    expect(await lastLogin(stub, B2)).toBeNull();
  });

  it("지운 뒤 다시 로그인하면 신규처럼 자동 허가된다(차단으로 남지 않는다)", async () => {
    const stub = freshStub();
    await stub.allow(B2, "", A1, T0, ADMINS);
    const later = T0 + ALLOWLIST_IDLE_MS;
    await sweepAt(stub, later);
    expect(await lastLogin(stub, B2)).toBeNull();
    await appLogin(stub, { now: later + 1 });
    expect(await query(stub, "SELECT added_by, added_at, last_login_at FROM allowlist WHERE channel_id = ?", B2)).toEqual([
      { added_by: "auto", added_at: later + 1, last_login_at: later + 1 },
    ]);
  });

  it("위임: 만료된 주인의 허가 행이 지워지면 그 위임과 주인 초대도 같은 청소에서 지워지고, 편집자 허가 행은 남는다", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "", A1, T0, ADMINS);
    await stub.allow(C3, "", A1, T0, ADMINS);
    const inv = await stub.createInvite(B2, "주인", ADMINS, T0 + 1);
    if (!inv.ok) throw new Error(inv.code);
    expect((await stub.acceptInvite(await sha(inv.token), C3, "편집자", ADMINS, T0 + 2)).ok).toBe(true);
    const pending = await stub.createInvite(B2, "주인", ADMINS, T0 + 3);
    expect(pending.ok).toBe(true);
    expect(await count(stub, "delegation")).toBe(1);
    // 편집자 행만 최근이다(위임을 거치지 않은 사용: 시각을 직접 둔다. 편집자의 로그인은 주인 행도 새로 한다, 아래 시험)
    await runInDurableObject(stub, (i) => i.db.run("UPDATE allowlist SET last_login_at = ? WHERE channel_id = ?", T0 + 200 * DAY, C3));
    const at = T0 + ALLOWLIST_IDLE_MS;
    await sweepAt(stub, at);
    expect(await lastLogin(stub, B2)).toBeNull();
    expect(await lastLogin(stub, C3)).not.toBeNull();
    expect(await count(stub, "delegation")).toBe(0);
    expect(await count(stub, "invite WHERE owner_login_channel_id = ?", B2)).toBe(0);
    expect(await count(stub, "blocked")).toBe(0);
  });

  it("위임: 편집자가 쓰는 동안 주인의 허가 기록도 쓰인 것으로 본다(회수된 위임은 아니다)", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "", A1, T0, ADMINS);
    await stub.allow(C3, "", A1, T0, ADMINS);
    await stub.allow(D4, "", A1, T0, ADMINS);
    const inv = await stub.createInvite(B2, "주인", ADMINS, T0 + 1);
    if (!inv.ok) throw new Error(inv.code);
    expect((await stub.acceptInvite(await sha(inv.token), C3, "편집자", ADMINS, T0 + 2)).ok).toBe(true);
    // D4의 위임은 회수됐다: D4의 사용은 주인 행을 새로 하지 않는다
    await runInDurableObject(stub, (i) =>
      i.db.run(
        "INSERT INTO delegation (owner_channel_id, owner_login_channel_id, editor_channel_id, owner_name, editor_name, owner_allowed_at, editor_allowed_at, created_at, revoked_at, revoked_by) VALUES (?, ?, ?, 'o', 'e', ?, ?, ?, ?, 'editor')",
        B2, B2, D4, T0, T0, T0 + 3, T0 + 4,
      ),
    );
    await appLogin(stub, { channelId: D4, now: T0 + 100 * DAY });
    expect((await lastLogin(stub, B2))?.last_login_at).toBe(T0);
    await appLogin(stub, { channelId: C3, now: T0 + 200 * DAY });
    expect((await lastLogin(stub, B2))?.last_login_at).toBe(T0 + 200 * DAY);
    await sweepAt(stub, T0 + ALLOWLIST_IDLE_MS);
    expect(await lastLogin(stub, B2)).not.toBeNull();
    expect(await count(stub, "delegation WHERE revoked_at IS NULL")).toBe(1);
  });

  it("위임: 만료된 편집자의 허가 행이 지워지면 그 위임도 지워진다", async () => {
    const stub = await closedStub();
    await stub.allow(B2, "", A1, T0, ADMINS);
    await stub.allow(C3, "", A1, T0, ADMINS);
    const inv = await stub.createInvite(B2, "주인", ADMINS, T0 + 1);
    if (!inv.ok) throw new Error(inv.code);
    expect((await stub.acceptInvite(await sha(inv.token), C3, "편집자", ADMINS, T0 + 2)).ok).toBe(true);
    await appLogin(stub, { channelId: B2, now: T0 + 200 * DAY });
    await sweepAt(stub, T0 + ALLOWLIST_IDLE_MS);
    expect(await lastLogin(stub, C3)).toBeNull();
    expect(await lastLogin(stub, B2)).not.toBeNull();
    expect(await count(stub, "delegation")).toBe(0);
  });

  it("nextAt은 관리 기록 만료와 허가 기록 만료 가운데 이른 쪽이다", async () => {
    const stub = await closedStub();
    await runInDurableObject(stub, (i) => {
      i.db.run("DELETE FROM audit");
      expect(sweep(i.db, T0).nextAt).toBeNull();
      i.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at, last_login_at) VALUES (?, 'n', NULL, NULL, 'x', ?, ?)", B2, T0 - 100 * DAY, T0 - 10 * DAY);
      i.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at) VALUES (?, 'n', NULL, NULL, 'x', ?)", C3, T0 - 20 * DAY);
      expect(sweep(i.db, T0).nextAt).toBe(T0 - 20 * DAY + ALLOWLIST_IDLE_MS);
      i.db.run("INSERT INTO audit (at, actor, action, target) VALUES (?, 'x', 'allow', NULL)", T0 - 30 * DAY);
      expect(sweep(i.db, T0).nextAt).toBe(T0 - 30 * DAY + AUDIT_KEEP_MS);
    });
  });
});
