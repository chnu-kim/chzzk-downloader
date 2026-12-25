// 이용약관 동의 기록(ADR-0802). 동기 함수이고 시각은 now 인자다.
import type { Db } from "./db";
import type { TermsGate } from "./types";

type ConsentRow = { version: string; agreed_at: number; added_at: number | null };

/**
 * 그 채널의 유효한 동의 판(없으면 null). 허가 행이 있으면 그 행이 생긴 뒤의 동의만 본다:
 * 지웠다가 다시 허가된 채널의 옛 동의가 되살아나지 않는다(V7로 되돌린 동안 지운 채널도)
 */
function consentVersion(db: Db, channelId: string): string | null {
  const r = db.first<ConsentRow>(
    "SELECT t.version, t.agreed_at, a.added_at FROM terms_consent t LEFT JOIN allowlist a ON a.channel_id = t.channel_id WHERE t.channel_id = ?",
    channelId,
  );
  return r === null || (r.added_at !== null && r.agreed_at < r.added_at) ? null : r.version;
}

/** none = 유효한 기록 없음, old = 다시 동의가 필요한 옛 판, ok = 화면 없이 통과 */
export function consentState(db: Db, channelId: string, gate: TermsGate): "none" | "old" | "ok" {
  const v = consentVersion(db, channelId);
  return v === null ? "none" : v >= gate.required ? "ok" : "old";
}

export function recordConsent(db: Db, channelId: string, version: string, now: number): void {
  db.run(
    "INSERT INTO terms_consent (channel_id, version, agreed_at) VALUES (?, ?, ?) ON CONFLICT(channel_id) DO UPDATE SET version = excluded.version, agreed_at = excluded.agreed_at",
    channelId,
    version,
    now,
  );
}

/** 차단·삭제 요청: 동의 기록을 지우고, 열려 있는 동의 화면을 끝낸다(채널 값도 비운다) */
export function dropConsent(db: Db, channelId: string): void {
  db.run("DELETE FROM terms_consent WHERE channel_id = ?", channelId);
  db.run("UPDATE flow SET status = 'failed', fail_code = 'user', channel_id = NULL, channel_name = NULL, terms_at = NULL WHERE channel_id = ? AND status = 'exchanging'", channelId);
}
