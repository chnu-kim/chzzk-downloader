// 이용약관 동의 기록(ADR-0802): 동의 전에는 흐름만 바뀐다, 채널마다 한 번, 다시 동의, 거절, 상한 경합, 삭제·만료·재허가.
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ALLOWLIST_IDLE_MS } from "../../src/store/allowlist";
import { sweep } from "../../src/store/sweep";
import type { TermsGate } from "../../src/store/types";
import { A1, ADMINS, B2, C3, D4, T0, begin, freshStub, query, sha, type Stub } from "./helpers";

const V1: TermsGate = { version: "2027-02-01", required: "2027-02-01" };
const FIX: TermsGate = { version: "2027-05-01", required: "2027-02-01" };
const V2: TermsGate = { version: "2027-09-01", required: "2027-09-01" };

async function enter(stub: Stub, channelId: string, now = T0, gate: TermsGate | null = V1, name = "채널") {
  const b = await begin(stub, { now });
  const f = await stub.finish(b.flowId, { type: "user", channelId, channelName: name }, ADMINS, now, undefined, gate);
  return { ...b, f, binderHash: await sha(b.binder) };
}
const answer = (stub: Stub, e: { flowId: string; binderHash: string }, agree: boolean, now = T0, gate = V1) => stub.answerTerms(e.flowId, e.binderHash, agree, ADMINS, now, gate);
const consents = (stub: Stub) => query(stub, "SELECT channel_id, version, agreed_at FROM terms_consent ORDER BY channel_id");
const n = async (stub: Stub, sql: string) => (await query<{ n: number }>(stub, `SELECT count(*) AS n FROM ${sql}`))[0]?.n;

describe("새 채널", () => {
  it("동의 전에는 흐름 행만 바뀐다. 동의하면 허가·동의 기록·로그인이 함께 생기고 다음부터 묻지 않는다", async () => {
    const stub = freshStub();
    const e = await enter(stub, B2);
    expect(e.f).toEqual({ type: "terms" });
    for (const t of ["allowlist", "denied", "session", "terms_consent", "meta WHERE k = 'auto_allow_count'"]) expect([t, await n(stub, t)]).toEqual([t, 0]);
    expect(await stub.termsView(e.binderHash, ADMINS, V1, T0)).toEqual({ flowId: e.flowId, channelName: "채널", kind: "new", inviteOwnerName: null, erase: null });
    expect(await answer(stub, e, true, T0 + 5)).toMatchObject({ type: "loopback", result: "ok" });
    expect(await consents(stub)).toEqual([{ channel_id: B2, version: "2027-02-01", agreed_at: T0 + 5 }]);
    expect(await n(stub, "allowlist")).toBe(1);
    expect((await enter(stub, B2, T0 + 10)).f).toMatchObject({ type: "loopback", result: "ok" });
  });

  it("동의하지 않으면 취소로 끝나고 채널 값과 기록이 남지 않는다. 두 번째 답은 gone", async () => {
    const stub = freshStub();
    const e = await enter(stub, B2);
    expect(await answer(stub, e, false)).toMatchObject({ type: "loopback", result: "cancelled" });
    expect(await query(stub, "SELECT status, channel_id, channel_name, terms_at, fail_code FROM flow")).toEqual([{ status: "cancelled", channel_id: null, channel_name: null, terms_at: null, fail_code: "terms" }]);
    for (const t of ["allowlist", "denied", "session", "terms_consent"]) expect([t, await n(stub, t)]).toEqual([t, 0]);
    expect(await answer(stub, e, true)).toEqual({ type: "gone" });
    expect(await stub.doneView(e.binderHash, T0, ADMINS)).toMatchObject({ status: "cancelled", termsDeclined: true });
  });

  it("다른 binder·다른 흐름 id·만료된 흐름은 gone이고 아무것도 쓰지 않는다", async () => {
    const stub = freshStub();
    const a = await enter(stub, B2);
    const b = await enter(stub, C3);
    expect(await answer(stub, { flowId: a.flowId, binderHash: b.binderHash }, true)).toEqual({ type: "gone" });
    expect(await answer(stub, { flowId: "x", binderHash: a.binderHash }, true)).toEqual({ type: "gone" });
    expect(await answer(stub, a, true, T0 + 600_000)).toEqual({ type: "gone" });
    expect(await stub.termsView(a.binderHash, ADMINS, V1, T0 + 600_000)).toBeNull();
    expect(await consents(stub)).toEqual([]);
  });

  it("거부될 채널에는 묻지 않는다(차단·상한 0)", async () => {
    const stub = freshStub();
    await stub.setAutoAllowCap(0, A1, T0);
    expect((await enter(stub, B2)).f).toMatchObject({ type: "loopback", result: "denied" });
    expect(await n(stub, "denied")).toBe(1);
  });

  it("동의하는 사이 하루 상한이 차면 daily_limit으로 거부하고 동의 기록을 쓰지 않는다", async () => {
    const stub = freshStub();
    await stub.setAutoAllowCap(1, A1, T0);
    const a = await enter(stub, B2);
    const b = await enter(stub, C3);
    expect([a.f, b.f]).toEqual([{ type: "terms" }, { type: "terms" }]);
    expect(await answer(stub, a, true)).toMatchObject({ type: "loopback", result: "ok" });
    expect(await answer(stub, b, true)).toMatchObject({ type: "loopback", result: "denied" });
    expect(await stub.doneView(b.binderHash, T0, ADMINS)).toMatchObject({ status: "denied", denyReason: "daily_limit" });
    expect((await consents(stub)).map((r: any) => r.channel_id)).toEqual([B2]);
  });

  it("같은 채널의 두 화면에서 모두 동의해도 자동 허가는 한 번만 센다", async () => {
    const stub = freshStub();
    const [a, b] = [await enter(stub, B2), await enter(stub, B2)];
    expect((await Promise.all([answer(stub, a, true), answer(stub, b, true)])).map((f: any) => f.result)).toEqual(["ok", "ok"]);
    expect(await query(stub, "SELECT v FROM meta WHERE k = 'auto_allow_count'")).toEqual([{ v: "1" }]);
  });
});

describe("기존 채널과 다시 동의", () => {
  it("기록 없는 허가 채널은 first이고 확인 값이 있다. 이름·마지막 사용은 동의 전에 바뀌지 않는다. 관리자는 확인 값이 없다", async () => {
    const stub = freshStub();
    await stub.allow(B2, "", A1, T0, ADMINS);
    const before = await query(stub, "SELECT * FROM allowlist");
    const now = T0 + 2 * 86_400_000;
    const e = await enter(stub, B2, now, V1, "새 이름");
    expect(e.f).toEqual({ type: "terms" });
    expect(await query(stub, "SELECT * FROM allowlist")).toEqual(before);
    expect(await stub.termsView(e.binderHash, ADMINS, V1, now)).toMatchObject({ kind: "first", erase: { channelId: B2, code: { code: expect.stringMatching(/^[A-Z0-9]{8}$/) } } });
    const a = await enter(stub, A1, now);
    expect(await stub.termsView(a.binderHash, ADMINS, V1, now)).toMatchObject({ kind: "first", erase: null });
  });

  it("오타 수정 판은 묻지 않고, 중요한 변경 판은 again으로 한 번 더 묻는다. 행은 채널마다 하나다", async () => {
    const stub = freshStub();
    await answer(stub, await enter(stub, B2), true);
    expect((await enter(stub, B2, T0 + 1, FIX)).f).toMatchObject({ result: "ok" });
    const e = await enter(stub, B2, T0 + 2, V2);
    expect(e.f).toEqual({ type: "terms" });
    expect(await stub.termsView(e.binderHash, ADMINS, V2, T0 + 2)).toMatchObject({ kind: "again" });
    await answer(stub, e, true, T0 + 3, V2);
    expect(await consents(stub)).toEqual([{ channel_id: B2, version: "2027-09-01", agreed_at: T0 + 3 }]);
  });

  it("시행 전(gate null)에는 묻지도 기록하지도 않는다", async () => {
    const stub = freshStub();
    expect((await enter(stub, B2, T0, null)).f).toMatchObject({ result: "ok" });
    expect(await consents(stub)).toEqual([]);
  });
});

describe("지우기", () => {
  it("차단·삭제는 동의 기록을 지우고 열린 동의 화면을 끝낸다", async () => {
    const stub = freshStub();
    await answer(stub, await enter(stub, B2), true);
    const open = await enter(stub, B2, T0 + 1, V2);
    expect(open.f).toEqual({ type: "terms" });
    await stub.disallow(B2, A1, ADMINS, T0 + 2);
    expect(await consents(stub)).toEqual([]);
    expect(await answer(stub, open, true, T0 + 3, V2)).toEqual({ type: "gone" });
    expect(await n(stub, `flow WHERE channel_id = '${B2}' AND status = 'exchanging'`)).toBe(0);
  });

  it("미사용 만료는 허가 행과 함께 지우고, 허가 행이 없는 관리자 기록은 남긴다", async () => {
    const stub = freshStub();
    await answer(stub, await enter(stub, B2), true);
    await answer(stub, await enter(stub, A1), true);
    await runInDurableObject(stub, (i, state) => {
      i.db.run("DELETE FROM session");
      state.storage.transactionSync(() => sweep(i.db, T0 + ALLOWLIST_IDLE_MS));
    });
    expect((await consents(stub)).map((r: any) => r.channel_id)).toEqual([A1]);
  });

  it("허가 행보다 먼저 한 동의는 세지 않는다(되돌린 판에서 지웠다 다시 허가된 채널)", async () => {
    const stub = freshStub();
    await runInDurableObject(stub, (i) => i.db.run("INSERT INTO terms_consent VALUES (?, '2027-02-01', ?)", D4, T0 - 1));
    await stub.allow(D4, "", A1, T0, ADMINS);
    const e = await enter(stub, D4, T0 + 1);
    expect(e.f).toEqual({ type: "terms" });
    expect(await stub.termsView(e.binderHash, ADMINS, V1, T0 + 1)).toMatchObject({ kind: "first" });
  });
});
