// 크래시 보고 표(UI 개편 F2-M1, 결정 DC-F2.2·F2.7·F2.8·F2.9, worker.md 구현 중 변경 122). 동기 함수 + now 인자(store 규칙).
//
// 처리기는 세션 행에서 유효성(상태·만료)만 읽는다: 채널 열은 SELECT하지 않는다(DC-F2.8, worker-config가 이 파일의 낱말을 센다).
// 저장 행에는 받은 날(UTC 일 번호)과 허용 목록 필드만 있다.
import { CRASH_DAILY_MAX, CRASH_KEEP_DAYS, CRASH_ROW_CAP, type CrashReport, type CrashRow, dayString, utcDay } from "../core/crash";
import type { Db } from "./db";
import { SESSION_MAX_MS } from "./sessions";
import type { RevokeWhy } from "./types";

export type CrashSession = { readonly ok: true; readonly sessionId: string } | { readonly ok: false; readonly code: "invalid_token" | "session_revoked" | "not_allowed" };

type SessionRow = { id: string; status: string; revoked_why: RevokeWhy | null; access_exp: number | null; expires_at: number; created_at: number };

/**
 * 앱 access 해시 → 세션 유효성(쓰기 0). 판정은 sessions.ts judge와 같다(없음·만료 invalid_token, 끊김 session_revoked, 허가 빠짐 not_allowed):
 * 허가가 빠지면 차단(disallow)이 세션을 revoked_why 'disallowed'로 끊으므로 허가 표를 보지 않아도 된다
 */
export function crashSession(db: Db, accessHash: string, now: number): CrashSession {
  const row = db.first<SessionRow>("SELECT id, status, revoked_why, access_exp, expires_at, created_at FROM session WHERE access_hash = ? AND kind = 'app'", accessHash);
  if (row === null) return { ok: false, code: "invalid_token" };
  if (row.status === "revoked") return { ok: false, code: row.revoked_why === "disallowed" ? "not_allowed" : "session_revoked" };
  if (row.status !== "active" || row.access_exp === null || now >= row.access_exp || now >= row.expires_at || now >= row.created_at + SESSION_MAX_MS) {
    return { ok: false, code: "invalid_token" };
  }
  return { ok: true, sessionId: row.id };
}

/** 오늘(UTC) 받은 행 수 */
export function crashToday(db: Db, now: number): number {
  return db.first<{ n: number }>("SELECT count(*) AS n FROM crash_report WHERE day = ?", utcDay(now))?.n ?? 0;
}

export type CrashInsert = { readonly ok: true } | { readonly ok: false; readonly code: "daily_limit" };

/** 하루 상한(그날 행 수) 안이면 한 행을 넣고 전체 상한을 넘는 오래된 행을 지운다 */
export function insertCrash(db: Db, r: CrashReport, now: number): CrashInsert {
  if (crashToday(db, now) >= CRASH_DAILY_MAX) return { ok: false, code: "daily_limit" };
  db.run(
    "INSERT INTO crash_report (day, format, app_version, os, os_version, arch, kind, location) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    utcDay(now),
    r.format,
    r.appVersion,
    r.os,
    r.osVersion,
    r.arch,
    r.kind,
    r.location,
  );
  trimCrash(db);
  return { ok: true };
}

/** 전체 상한을 넘는 오래된 행(id 작은 순)을 지운다. 지운 행 수 */
export function trimCrash(db: Db): number {
  return db.run(`DELETE FROM crash_report WHERE id IN (SELECT id FROM crash_report ORDER BY id DESC LIMIT -1 OFFSET ${CRASH_ROW_CAP})`);
}

/** 보유 기간이 끝난 행을 지운다(받은 날 + 보유 일수 <= 오늘). 지운 행 수 */
export function expireCrash(db: Db, now: number): number {
  return db.run("DELETE FROM crash_report WHERE day <= ?", utcDay(now) - CRASH_KEEP_DAYS);
}

/** 가장 오래된 행의 받은 날(없으면 null). 청소 알람이 다음 만료 시각을 정한다 */
export function oldestCrashDay(db: Db): number | null {
  const r = db.first<{ d: number | null }>("SELECT min(day) AS d FROM crash_report");
  return r?.d ?? null;
}

type StoredRow = { day: number; format: number; app_version: string; os: CrashReport["os"]; os_version: string; arch: string; kind: CrashReport["kind"]; location: string | null };

/** 관리자 조회: 최근 받은 순 전체(상한 CRASH_ROW_CAP행) */
export function crashRows(db: Db): CrashRow[] {
  return db
    .all<StoredRow>(`SELECT day, format, app_version, os, os_version, arch, kind, location FROM crash_report ORDER BY id DESC LIMIT ${CRASH_ROW_CAP}`)
    .map((r) => ({ day: dayString(r.day), format: r.format, appVersion: r.app_version, os: r.os, osVersion: r.os_version, arch: r.arch, kind: r.kind, location: r.location }));
}
