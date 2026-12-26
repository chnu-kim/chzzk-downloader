// 크래시 보고 표(UI 개편 F2-M1, 결정 DC-F2.2·F2.7·F2.8·F2.9, worker.md 구현 중 변경 123). 동기 함수 + now 인자(store 규칙).
//
// 이 파일은 session 표를 읽지 않는다: 세션 유효성은 AuthStore.crashReport가 check(sessions.ts)에 맡기고 결과에서 세션 id만 쓴다
// (DC-F2.8, worker-config가 이 파일의 낱말·질의와 crashReport 몸통을 본다).
// 저장 행에는 받은 날(UTC 일 번호)과 허용 목록 필드만 있다.
import { CRASH_DAILY_MAX, CRASH_KEEP_DAYS, CRASH_ROW_CAP, type CrashReport, type CrashRow, dayString, utcDay } from "../core/crash";
import type { Db } from "./db";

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

/**
 * 관리자 조회: 보유 기간 안의 행만 최근 받은 순(상한 CRASH_ROW_CAP행). 청소 알람이 늦어도 지난 행을 보이지 않는다(#338).
 * 경계는 expireCrash·crashExpiresAt와 같다: 받은 날 day인 행은 now < crashExpiresAt(day), 곧 day > 오늘 - 보유 일수일 때만 보인다
 */
export function crashRows(db: Db, now: number): CrashRow[] {
  return db
    .all<StoredRow>(
      `SELECT day, format, app_version, os, os_version, arch, kind, location FROM crash_report WHERE day > ? ORDER BY id DESC LIMIT ${CRASH_ROW_CAP}`,
      utcDay(now) - CRASH_KEEP_DAYS,
    )
    .map((r) => ({ day: dayString(r.day), format: r.format, appVersion: r.app_version, os: r.os, osVersion: r.os_version, arch: r.arch, kind: r.kind, location: r.location }));
}
