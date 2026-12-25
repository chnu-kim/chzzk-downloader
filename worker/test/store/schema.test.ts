// 마이그레이션(worker.md 구현 중 변경 17·21): 빈 DB → 최신, 중간 버전 → 최신, 앞선 스키마는 던지지 않는다.
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Db } from "../../src/store/db";
import { MIGRATIONS, SCHEMA_VERSION, migrate } from "../../src/store/schema";
import { SCHEMA_SQL, freshStub } from "./helpers";

const USER_TABLES = ["refresh", "session", "flow", "allowlist", "denied", "audit", "delegation", "invite", "blocked", "crash_report", "terms_consent", "meta"];

function dropAll(db: Db) {
  // 외래 키가 강제된다: refresh가 session보다 먼저
  for (const t of USER_TABLES) db.run(`DROP TABLE IF EXISTS ${t}`);
}

describe("migrate", () => {
  it("새 DO: 표·인덱스·schema_version이 최신이다", async () => {
    await runInDurableObject(freshStub(), (inst) => {
      expect(SCHEMA_VERSION).toBe(MIGRATIONS.length);
      expect(SCHEMA_VERSION).toBe(8);
      const tables = inst.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY name");
      expect(tables.map((t) => t.name)).toEqual(["allowlist", "audit", "blocked", "crash_report", "delegation", "denied", "flow", "invite", "meta", "refresh", "session", "terms_consent"]);
      const idx = inst.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name");
      expect(idx.map((t) => t.name)).toEqual(["blocked_at", "crash_report_day", "delegation_editor", "delegation_owner_login", "delegation_revoked", "denied_last", "flow_expires", "flow_grant", "invite_claimed", "invite_expires", "invite_owner", "invite_owner_login", "refresh_expires", "refresh_session", "session_channel", "session_expires"]);
      expect(inst.db.first("SELECT v FROM meta WHERE k = 'schema_version'")).toEqual({ v: "8" });
    });
  });

  it("빈 DB → 최신: 스키마가 처음과 같다", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const first = inst.db.all(SCHEMA_SQL);
      dropAll(inst.db);
      expect(inst.db.all(SCHEMA_SQL)).toEqual([]);
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 0, to: 8, ahead: false });
      expect(inst.db.all(SCHEMA_SQL)).toEqual(first);
    });
  });

  it("각 중간 버전 k에서 최신으로", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const first = inst.db.all(SCHEMA_SQL);
      for (let k = 0; k <= MIGRATIONS.length; k++) {
        dropAll(inst.db);
        for (let v = 0; v < k; v++) inst.db.run(MIGRATIONS[v]!);
        if (k > 0) inst.db.run("INSERT INTO meta (k, v) VALUES ('schema_version', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", String(k));
        expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: k, to: MIGRATIONS.length, ahead: false });
        expect(inst.db.all(SCHEMA_SQL)).toEqual(first);
      }
    });
  });

  it("다시 불러도 아무것도 쓰지 않는다", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const before = inst.db.rowsWritten;
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 8, to: 8, ahead: false });
      expect(inst.db.rowsWritten).toBe(before);
    });
  });

  it("앞선 스키마(DB 버전 > 코드): 던지지 않고 그대로 둔다", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      inst.db.run("UPDATE meta SET v = '9' WHERE k = 'schema_version'");
      const before = inst.db.all(SCHEMA_SQL);
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 9, to: 9, ahead: true });
      expect(inst.db.all(SCHEMA_SQL)).toEqual(before);
    });
  });

  it("schema_version이 숫자가 아니면 던진다", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      inst.db.run("UPDATE meta SET v = 'x' WHERE k = 'schema_version'");
      expect(() => migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toThrow("schema_version");
    });
  });

  it("v1 DB(옛 앱 흐름 행) → 최신: 행 보존, 새 열 NULL", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const first = inst.db.all(SCHEMA_SQL);
      dropAll(inst.db);
      inst.db.run(MIGRATIONS[0]!);
      inst.db.run("INSERT INTO meta (k, v) VALUES ('schema_version', '1')");
      inst.db.run(
        "INSERT INTO flow (id, kind, handle_hash, poll_verifier, user_code, client, status, created_at, expires_at) VALUES ('f1','app','h','v','UPDA-TE22','c','started',1,2)",
      );
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 1, to: 8, ahead: false });
      expect(inst.db.all("SELECT id, poll_verifier, user_code, port, grant_hash, grant_exp, invite_hash FROM flow")).toEqual([
        { id: "f1", poll_verifier: "v", user_code: "UPDA-TE22", port: null, grant_hash: null, grant_exp: null, invite_hash: null },
      ]);
      expect(inst.db.all(SCHEMA_SQL)).toEqual(first);
    });
  });

  it("v2 DB(웹 흐름 행·허가 행) → v3: 행 보존, flow.invite_hash NULL, 새 표는 빈 표", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const first = inst.db.all(SCHEMA_SQL);
      dropAll(inst.db);
      inst.db.run(MIGRATIONS[0]!);
      inst.db.run(MIGRATIONS[1]!);
      inst.db.run("INSERT INTO meta (k, v) VALUES ('schema_version', '2')");
      inst.db.run("INSERT INTO flow (id, kind, state_hash, status, created_at, expires_at) VALUES ('w1','web','s','redirected',1,2)");
      inst.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at) VALUES (?, 'n', NULL, NULL, 'x', 5)", "0".repeat(30) + "b2");
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 2, to: 8, ahead: false });
      expect(inst.db.all("SELECT id, state_hash, invite_hash FROM flow")).toEqual([{ id: "w1", state_hash: "s", invite_hash: null }]);
      expect(inst.db.all("SELECT channel_id, added_at FROM allowlist")).toEqual([{ channel_id: "0".repeat(30) + "b2", added_at: 5 }]);
      expect(inst.db.all("SELECT * FROM delegation")).toEqual([]);
      expect(inst.db.all("SELECT * FROM invite")).toEqual([]);
      expect(inst.db.all(SCHEMA_SQL)).toEqual(first);
    });
  });

  it("v3 DB(웹 흐름 행·허가 행) → v4: 행 보존, flow.deny_reason NULL, blocked는 빈 표(allowlist-open.md §4.1)", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const first = inst.db.all(SCHEMA_SQL);
      dropAll(inst.db);
      for (let v = 0; v < 3; v++) inst.db.run(MIGRATIONS[v]!);
      inst.db.run("INSERT INTO meta (k, v) VALUES ('schema_version', '3')");
      inst.db.run("INSERT INTO flow (id, kind, state_hash, status, created_at, expires_at) VALUES ('w1','web','s','denied',1,2)");
      inst.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at) VALUES (?, 'n', NULL, NULL, 'x', 5)", "0".repeat(30) + "b2");
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 3, to: 8, ahead: false });
      expect(inst.db.all("SELECT id, status, deny_reason FROM flow")).toEqual([{ id: "w1", status: "denied", deny_reason: null }]);
      expect(inst.db.all("SELECT channel_id, added_at FROM allowlist")).toEqual([{ channel_id: "0".repeat(30) + "b2", added_at: 5 }]);
      expect(inst.db.all("SELECT * FROM blocked")).toEqual([]);
      expect(inst.db.all(SCHEMA_SQL)).toEqual(first);
    });
  });
  it("v3 DB의 옛 빼기 이력 → v4: 감사의 채널별 마지막 동작이 disallow이고 허가 행이 없는 채널만 차단으로 옮긴다(allowlist-open.md §4.6 (나))", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const first = inst.db.all(SCHEMA_SQL);
      dropAll(inst.db);
      for (let v = 0; v < 3; v++) inst.db.run(MIGRATIONS[v]!);
      inst.db.run("INSERT INTO meta (k, v) VALUES ('schema_version', '3')");
      const id = (n: string) => "0".repeat(30) + n;
      const audit = (at: number, actor: string, action: string, target: string | null) =>
        inst.db.run("INSERT INTO audit (at, actor, action, target) VALUES (?, ?, ?, ?)", at, actor, action, target);
      // c3: 빼기만(거부 기록에 이름이 남아 있다) → 차단
      audit(10, id("a1"), "disallow", id("c3"));
      inst.db.run("INSERT INTO denied (channel_id, channel_name, first_at, last_at, attempts) VALUES (?, '거부된 이름', 1, 2, 1)", id("c3"));
      // d4: 허가 → 빼기 → 다시 빼기(마지막 행이 이긴다: 시각·사람이 마지막 것) → 차단
      audit(11, id("a1"), "allow", id("d4"));
      audit(12, id("a1"), "disallow", id("d4"));
      audit(13, id("e5"), "disallow", id("d4"));
      // f6: 빼기 → 다시 허가(허가 행 있음) → 차단 아님
      audit(14, id("a1"), "disallow", id("f6"));
      audit(15, id("a1"), "allow", id("f6"));
      inst.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at) VALUES (?, 'n', NULL, NULL, 'x', 15)", id("f6"));
      // 07: 마지막 동작이 allow이고 허가 행은 없는 채널 → 차단 아님
      audit(16, id("a1"), "disallow", id("07"));
      audit(17, id("a1"), "allow", id("07"));
      // 08: 빼기 뒤에 허가 행이 (감사 없이) 다시 생김 → 차단 아님
      audit(18, id("a1"), "disallow", id("08"));
      inst.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at) VALUES (?, 'n', NULL, NULL, 'x', 19)", id("08"));
      // 09: 빼기 뒤 dismiss는 마지막 동작이 아니다 → 차단
      audit(20, id("a1"), "disallow", id("09"));
      audit(21, id("a1"), "dismiss", id("09"));
      // 형식이 아닌 대상·NULL 대상·다른 동작은 옮기지 않는다(CHECK에도 걸리지 않는다)
      audit(22, id("a1"), "disallow", "xyz");
      audit(23, id("a1"), "disallow", null);
      audit(24, id("a1"), "revoke_session", id("0a"));
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 3, to: 8, ahead: false });
      expect(inst.db.all("SELECT channel_id, channel_name, blocked_by, blocked_at FROM blocked ORDER BY channel_id")).toEqual([
        { channel_id: id("09"), channel_name: null, blocked_by: id("a1"), blocked_at: 20 },
        { channel_id: id("c3"), channel_name: "거부된 이름", blocked_by: id("a1"), blocked_at: 10 },
        { channel_id: id("d4"), channel_name: null, blocked_by: id("e5"), blocked_at: 13 },
      ]);
      // 감사·허가 행은 그대로
      expect(inst.db.all("SELECT count(*) AS n FROM audit")).toEqual([{ n: 14 }]);
      expect(inst.db.all(SCHEMA_SQL)).toEqual(first);
    });
  });
  it("v4 DB(감사·차단 행) → v5: 행 보존, 새 표시 열(audit.erase·blocked.erased)은 0(사이트 개편 5회차)", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const first = inst.db.all(SCHEMA_SQL);
      dropAll(inst.db);
      for (let v = 0; v < 4; v++) inst.db.run(MIGRATIONS[v]!);
      inst.db.run("INSERT INTO meta (k, v) VALUES ('schema_version', '4')");
      const c = "0".repeat(30) + "c3";
      inst.db.run("INSERT INTO audit (at, actor, action, target) VALUES (1, ?, 'disallow', ?)", "0".repeat(30) + "a1", c);
      inst.db.run("INSERT INTO blocked (channel_id, channel_name, blocked_by, blocked_at) VALUES (?, NULL, ?, 1)", c, "0".repeat(30) + "a1");
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 4, to: 8, ahead: false });
      expect(inst.db.all("SELECT action, target, erase FROM audit")).toEqual([{ action: "disallow", target: c, erase: 0 }]);
      expect(inst.db.all("SELECT channel_id, erased FROM blocked")).toEqual([{ channel_id: c, erased: 0 }]);
      expect(inst.db.all(SCHEMA_SQL)).toEqual(first);
    });
  });
  it("v7 DB(동의 대기 전 흐름·허가 행) → v8: 행 보존, flow.terms_at NULL, terms_consent는 빈 표(ADR-0802)", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const first = inst.db.all(SCHEMA_SQL);
      dropAll(inst.db);
      for (let v = 0; v < 7; v++) inst.db.run(MIGRATIONS[v]!);
      inst.db.run("INSERT INTO meta (k, v) VALUES ('schema_version', '7')");
      inst.db.run("INSERT INTO flow (id, kind, state_hash, status, created_at, expires_at) VALUES ('w1','web','s','exchanging',1,2)");
      inst.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at) VALUES (?, 'n', NULL, NULL, 'x', 5)", "0".repeat(30) + "b2");
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 7, to: 8, ahead: false });
      expect(inst.db.all("SELECT id, status, terms_at FROM flow")).toEqual([{ id: "w1", status: "exchanging", terms_at: null }]);
      expect(inst.db.all("SELECT added_at FROM allowlist")).toEqual([{ added_at: 5 }]);
      expect(inst.db.all("SELECT * FROM terms_consent")).toEqual([]);
      expect(inst.db.all(SCHEMA_SQL)).toEqual(first);
    });
  });
  it("v5 DB(허가 행·세션) → v6: last_login_at은 max(added_at, 그 채널 세션의 last_seen_at 최댓값)으로 채운다(구현 중 변경 122)", async () => {
    await runInDurableObject(freshStub(), (inst, state) => {
      const first = inst.db.all(SCHEMA_SQL);
      dropAll(inst.db);
      for (let v = 0; v < 5; v++) inst.db.run(MIGRATIONS[v]!);
      inst.db.run("INSERT INTO meta (k, v) VALUES ('schema_version', '5')");
      const id = (n: string) => "0".repeat(30) + n;
      const row = (ch: string, at: number) => inst.db.run("INSERT INTO allowlist (channel_id, channel_name, owner_channel_id, note, added_by, added_at) VALUES (?, 'n', NULL, NULL, 'x', ?)", ch, at);
      const session = (sid: string, ch: string, seen: number, status = "active") =>
        inst.db.run(
          "INSERT INTO session (id, kind, channel_id, status, created_at, last_seen_at, expires_at, revoked_at, revoked_why) VALUES (?, 'app', ?, ?, 1, ?, 999, ?, ?)",
          sid,
          ch,
          status,
          seen,
          status === "revoked" ? seen : null,
          status === "revoked" ? "logout" : null,
        );
      // b2: 세션 없음 → added_at. c3: 세션 둘(끊긴 것 포함) → 늦은 last_seen_at. d4: 세션이 허가보다 이르다 → added_at
      row(id("b2"), 10);
      row(id("c3"), 10);
      session("s1", id("c3"), 30);
      session("s2", id("c3"), 50, "revoked");
      row(id("d4"), 40);
      session("s3", id("d4"), 20);
      expect(migrate(inst.db, (fn) => state.storage.transactionSync(fn))).toEqual({ from: 5, to: 8, ahead: false });
      expect(inst.db.all("SELECT channel_id, added_at, last_login_at FROM allowlist ORDER BY channel_id")).toEqual([
        { channel_id: id("b2"), added_at: 10, last_login_at: 10 },
        { channel_id: id("c3"), added_at: 10, last_login_at: 50 },
        { channel_id: id("d4"), added_at: 40, last_login_at: 40 },
      ]);
      expect(inst.db.all(SCHEMA_SQL)).toEqual(first);
    });
  });
});
