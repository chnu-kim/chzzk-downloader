// 멱등 청소(docs/design/worker.md 구현 중 변경 22). 만료된 행만 지운다: 두 번 부르면 둘째는 아무것도 지우지 않는다.
// 정확성은 청소에 기대지 않는다(모든 조회가 만료를 스스로 거른다). 외래 키가 강제되므로 refresh를 session보다 먼저 지운다.
import { ALLOWLIST_IDLE_MS, ALLOW_LAST_USED_SQL, AUDIT_CAP, AUDIT_DECISIONS, AUDIT_KEEP_MS, DENIED_CAP_SQL, DENIED_KEEP_MS } from "./allowlist";
import type { Db } from "./db";
import { CLAIM_TRACED, REVOKED_DELEGATION_KEEP_MS } from "./delegation";
import { crashExpiresAt } from "../core/crash";
import { expireCrash, oldestCrashDay, trimCrash } from "./crash";

export const SWEEP_DELAY_MS = 15 * 60_000;
export const SWEEP_INTERVAL_MS = 3_600_000;
export const REVOKED_KEEP_MS = 30 * 86_400_000;

const DEAD_SESSION = "(status = 'revoked' AND revoked_at <= ?) OR (status <> 'revoked' AND expires_at <= ?)";

/**
 * deleted = 지운 행 수, remaining = 청소할 만한 표(flow·session·denied·invite·회수된 위임)에 행이 남아 있는지(1시간 뒤 다음 알람),
 * nextAt = 그 밖에 오래 남는 기록(관리 기록·허가 기록) 가운데 가장 먼저 보관 기간이 끝나는 시각(없으면 null). remaining이 false여도 그때 한 번 더 돈다:
 * 1시간마다 돌리지 않으면서 365일이 지난 관리 기록과 365일 쓰지 않은 허가 기록이 새 쓰기를 기다리며 남지 않게 한다(처리방침 제3조).
 * 허가 기록의 만료 시각은 사용 때마다 뒤로 밀리므로 그때 돌아도 지울 것이 없을 수 있다(다음 nextAt으로 다시 잡는다)
 */
export function sweep(db: Db, now: number): { readonly deleted: number; readonly remaining: boolean; readonly nextAt: number | null } {
  const revokedBefore = now - REVOKED_KEEP_MS;
  let deleted = 0;
  deleted += db.run("DELETE FROM flow WHERE expires_at <= ?", now);
  deleted += db.run(`DELETE FROM refresh WHERE session_id IN (SELECT id FROM session WHERE ${DEAD_SESSION})`, revokedBefore, now);
  deleted += db.run(`DELETE FROM session WHERE ${DEAD_SESSION}`, revokedBefore, now);
  deleted += db.run("DELETE FROM refresh WHERE expires_at <= ?", now);
  deleted += db.run("DELETE FROM denied WHERE last_at <= ?", now - DENIED_KEEP_MS);
  deleted += db.run(DENIED_CAP_SQL);
  // 건수 상한은 사람의 허가 결정 밖의 행에만(결정 행은 아래 보관 기간으로만 지운다)
  const decisions = AUDIT_DECISIONS.map((a) => `'${a}'`).join(", ");
  deleted += db.run(`DELETE FROM audit WHERE id IN (SELECT id FROM audit WHERE action NOT IN (${decisions}) ORDER BY id DESC LIMIT -1 OFFSET ${AUDIT_CAP})`);
  deleted += db.run("DELETE FROM audit WHERE at <= ?", now - AUDIT_KEEP_MS);
  deleted += db.run("DELETE FROM invite WHERE expires_at <= ?", now);
  deleted += db.run("DELETE FROM delegation WHERE revoked_at IS NOT NULL AND revoked_at <= ?", now - REVOKED_DELEGATION_KEEP_MS);
  // 허가 기록의 미사용 만료(구현 중 변경 122): 마지막 사용에서 ALLOWLIST_IDLE_MS가 지난 행. 차단 행도 관리 기록도 쓰지 않는다
  // (차단이 아니라 기간 만료이고, 감사 동작 CHECK는 V1에 있다. 다시 로그인하면 신규처럼 자동 허가 규칙을 탄다).
  // 살아 있는 세션(폐기 전·만료 전)이 있는 채널은 남긴다: 세션 최대 수명(SESSION_MAX_MS)이 만료 기간보다 짧아 원칙상 없지만,
  // V5로 되돌린 동안 사용 시각을 못 남긴 채널이 다시 배포된 뒤 세션째 끊기지 않게 한다(그 세션의 다음 회전이 시각을 새로 한다).
  // 이 행이 지워지면 아래 두 문장이 그 채널이 주인·편집자인 위임과 주인인 초대를 같은 청소에서 지운다(허가 시각 대조, 구현 중 변경 105 (라))
  const idleAllow = `${ALLOW_LAST_USED_SQL} <= ? AND NOT EXISTS (SELECT 1 FROM session s WHERE s.channel_id = allowlist.channel_id AND s.status <> 'revoked' AND s.expires_at > ?)`;
  // 동의 기록은 허가 행과 함께 지운다(ADR-0802). 허가 행이 없는 관리자 채널의 기록은 남는다
  deleted += db.run(`DELETE FROM terms_consent WHERE channel_id IN (SELECT channel_id FROM allowlist WHERE ${idleAllow})`, now - ALLOWLIST_IDLE_MS, now);
  deleted += db.run(`DELETE FROM allowlist WHERE ${idleAllow}`, now - ALLOWLIST_IDLE_MS, now);
  // 허가 시각이나 주인의 판정용 ID가 어긋난 행(허가 행 없는 관리자로 맺은 NULL 행은 admins를 모르므로 읽는 쪽 판정에 맡긴다, 구현 중 변경 105 (라)(마)).
  // 안쪽 a는 늘 있는 행이라 판정용 ID를 channel_id로 메워도 된다(admission과 같은 규칙)
  deleted += db.run(
    "DELETE FROM delegation WHERE (owner_allowed_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM allowlist a WHERE a.channel_id = delegation.owner_login_channel_id AND a.added_at = delegation.owner_allowed_at AND COALESCE(a.owner_channel_id, a.channel_id) = delegation.owner_channel_id)) OR (editor_allowed_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM allowlist a WHERE a.channel_id = delegation.editor_channel_id AND a.added_at = delegation.editor_allowed_at))",
  );
  // 허가 행 없는 관리자로 맺은 NULL 당사자에게 허가 행이 생겼으면 그 관계는 admins와 상관없이 끝났다(partyOk)
  deleted += db.run(
    "DELETE FROM delegation WHERE (owner_allowed_at IS NULL AND EXISTS (SELECT 1 FROM allowlist a WHERE a.channel_id = delegation.owner_login_channel_id)) OR (editor_allowed_at IS NULL AND EXISTS (SELECT 1 FROM allowlist a WHERE a.channel_id = delegation.editor_channel_id))",
  );
  deleted += db.run("DELETE FROM invite WHERE owner_allowed_at IS NULL AND EXISTS (SELECT 1 FROM allowlist a WHERE a.channel_id = invite.owner_login_channel_id)");
  // 흔적이 끊긴 청구는 다시 이어지지 않는다(새 거부 기록의 first_at은 청구보다 늦다)
  deleted += db.run(`DELETE FROM invite AS i WHERE i.claimed_channel_id IS NOT NULL AND NOT ${CLAIM_TRACED}`);
  deleted += db.run(
    "DELETE FROM invite WHERE owner_allowed_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM allowlist a WHERE a.channel_id = invite.owner_login_channel_id AND a.added_at = invite.owner_allowed_at AND COALESCE(a.owner_channel_id, a.channel_id) = invite.owner_channel_id)",
  );
  // 크래시 보고: 보유 기간(받은 날 + 30일)이 끝난 행과 전체 상한 밖의 행(F2-M1, 구현 중 변경 123)
  deleted += expireCrash(db, now);
  deleted += trimCrash(db);
  // 활성 위임은 세지 않는다(세면 알람이 영원히 1시간마다 돈다)
  const left = db.first<{ n: number }>(
    "SELECT (SELECT count(*) FROM flow) + (SELECT count(*) FROM session) + (SELECT count(*) FROM denied) + (SELECT count(*) FROM invite) + (SELECT count(*) FROM delegation WHERE revoked_at IS NOT NULL) AS n",
  );
  const oldest = db.first<{ at: number | null }>("SELECT min(at) AS at FROM audit")?.at ?? null;
  const idle = db.first<{ at: number | null }>(`SELECT min(${ALLOW_LAST_USED_SQL}) AS at FROM allowlist`)?.at ?? null;
  // 크래시 보고는 1시간마다 세지 않고 가장 오래된 행이 끝나는 때에 한 번 더 돈다(관리 기록과 같은 방식)
  const crashDay = oldestCrashDay(db);
  const due = [
    oldest === null ? null : oldest + AUDIT_KEEP_MS,
    idle === null ? null : idle + ALLOWLIST_IDLE_MS,
    crashDay === null ? null : crashExpiresAt(crashDay),
  ].filter((x): x is number => x !== null);
  return { deleted, remaining: (left?.n ?? 0) > 0, nextAt: due.length === 0 ? null : Math.min(...due) };
}
