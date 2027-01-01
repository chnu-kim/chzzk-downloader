// Durable Object AuthStore(docs/design/worker.md §5, 구현 중 변경 17~24). SQLite 하나에 흐름·세션·허용목록·거부 기록·감사 로그를 둔다.
//
// 이 파일이 DO 경계다: 비동기·시각·cloudflare:는 여기에만 있고(worker-config.mjs checkStorePurity), 나머지 src/store/*는
// 동기 함수에 now 인자만 받는다. RPC 하나 = 앞 단계(해시·발급, 트랜잭션 밖) + transactionSync 하나.
// 들어오는 자격 원문은 받지 않는다: Worker가 SHA-256 hex로 해시해 넘긴다. 새 토큰은 여기서 만들어 원문은 돌려주기만 하고 해시만 저장한다.
// URL에 로그 금지 값이 실리는 경로(routes.ts quiet 행)의 이벤트는 Worker가 아니라 그 경로가 부르는 RPC가 여기서 남긴다
// (Workers Logs가 Worker 호출의 로그 줄에 요청 URL 전체를 붙인다, 구현 중 변경 43). 값은 싣지 않는다(§14).
import { DurableObject } from "cloudflare:workers";
import { DEFAULT_START_RATE_10M } from "../config";
import { CRASH_SESSION_DAILY_MAX, CRASH_SESSION_KEYS_MAX, type CrashRow, parseCrashReport, utcDay } from "../core/crash";
import { Lru } from "../core/lru";
import { ipBucket } from "../core/ip";
import { isLoopbackPort, loopbackState } from "../core/loopback";
import { log } from "../core/log";
import { isHexHash, isId, isSecret, newId, newSecret, newToken, sha256Hex, type TokenKind } from "../core/token";
import { CHANNEL_ID, admission, adminView, allow, allowDenied, audit, clip, disallow, disallowTarget, dismissDenied, setAutoAllowCap } from "./allowlist";
import { Db } from "./db";
import { acceptInvite, cancelInvite, completeClaimed, createInvite, delegationsOf, editorsOf, inviteOpen, invitedBy, inviteView, leaveDelegation, recentDelegationFor, removeEditor, tracedClaims } from "./delegation";
import {
  CLIENT_MAX,
  FLOW_CAP,
  FLOW_TTL_MS,
  answerTerms,
  cancelClaim,
  consume,
  continueApp,
  doneView,
  finish,
  insertAppFlow,
  insertWebFlow,
  liveFlowCount,
  loginPage,
  redeem,
  termsView,
  throttle,
  type StartWindow,
} from "./flows";
import { eraseCode, eraseCodeOk } from "../core/erase-code";
import { crashRows, insertCrash } from "./crash";
import { eraseKey, eraseKeyIfAny } from "./erase";
import { consumeEvent, finishEvent } from "./login-log";
import { migrate } from "./schema";
import { ROTATE_RATE_10M, check, logout, mySessions, revokeMine, revokeSession, rotate, webCheck } from "./sessions";
import { SWEEP_DELAY_MS, SWEEP_INTERVAL_MS, sweep } from "./sweep";
import type {
  AcceptInviteResult,
  AdminView,
  AllowResult,
  CheckResult,
  ConsumeResult,
  ContinueResult,
  CrashReportResult,
  CreateInviteResult,
  DelegatedChannel,
  DenyReason,
  DisallowResult,
  DoneView,
  FinishResult,
  FinishSettled,
  InvitePageResult,
  InviteView,
  LoginLogHint,
  LoginOutcome,
  LoginPageView,
  MePageView,
  MeResult,
  Minted,
  MySessionView,
  RedeemResult,
  RemoveResult,
  RotateResult,
  SetAutoAllowCapResult,
  StartAppInput,
  StartAppResult,
  StartWebInviteResult,
  StartWebResult,
  TermsGate,
  TermsView,
  WebCheckResult,
} from "./types";

/** Worker가 부르는 DO 이름: env.AUTH.get(env.AUTH.idFromName(AUTH_STORE_NAME)) */
export const AUTH_STORE_NAME = "main";

const DAY_MS = 86_400_000;

/** 삭제 요청 확인 값의 새 키(32바이트 hex). 저장된 키가 있으면 쓰이지 않는다(store/erase.ts) */
const freshEraseKey = (): string => crypto.getRandomValues(new Uint8Array(32)).toHex();

async function mint(kind: TokenKind): Promise<Minted> {
  const token = newToken(kind);
  return { token, hash: await sha256Hex(token) };
}

// 꼬리 인자 admins: 문자열 배열이 아니면 null(배포 중 옛 isolate의 호출, 구현 중 변경 105 (다)).
// []로 보지 않는다: []면 관리자 주인의 초대가 무효로 판정돼 지워진다
function adminsOf(v: unknown): readonly string[] | null {
  return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null;
}

export class AuthStore extends DurableObject<Env> {
  readonly db: Db;
  /** 앱·웹 start가 같이 쓰는 IP 스로틀(DO 메모리: 쫓겨나면 비워진다, 상한 32가 쓰기를 계속 묶는다) */
  readonly starts = new Map<string, StartWindow>();
  /** 채널별 회전·복구 스로틀(DO 메모리, 구현 중 변경 24) */
  readonly rotates = new Map<string, StartWindow>();
  /** 크래시 보고 세션당 하루 계수(DO 메모리, 최선 노력: 쫓겨나거나 LRU에서 밀려나면 처음부터 센다, F2-M1). 키는 소금 해시라 세션 id를 쥐지 않는다 */
  readonly crashCounts = new Lru<string, number>(CRASH_SESSION_KEYS_MAX);
  // IP 키 소금: 키가 DO 밖으로 나가지 않으므로 DO 메모리에 둔다
  private readonly salt = newSecret();
  private alarmAt: number | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = new Db(ctx.storage.sql);
    void ctx.blockConcurrencyWhile(async () => {
      const m = migrate(this.db, (fn) => ctx.storage.transactionSync(fn));
      if (m.ahead) log("store.schema_ahead", { level: "warn" });
      this.alarmAt = await ctx.storage.getAlarm();
    });
  }

  // IP → 스로틀 키: SHA-256(소금 | UTC 일 번호 | 버킷) 앞 32자
  private async ipKey(ip: string | null, now: number): Promise<string> {
    return (await sha256Hex(`${this.salt}|${Math.floor(now / DAY_MS)}|${ipBucket(ip)}`)).slice(0, 32);
  }

  // 트랜잭션 하나. 행을 썼으면 청소 알람이 있는지 확인한다
  private async write<T>(now: number, fn: () => T): Promise<T> {
    const before = this.db.rowsWritten;
    const out = this.ctx.storage.transactionSync(fn);
    if (this.db.rowsWritten > before) await this.ensureAlarm(now);
    return out;
  }

  // setAlarm은 기존 알람을 덮어쓴다(실측, 구현 중 변경 17): 예약이 없거나, 관리 기록 만료에 맞춘 먼 알람(1시간 간격보다 먼 것)일 때만 둔다
  private async ensureAlarm(now: number): Promise<void> {
    const base = Math.max(now, Date.now());
    // 1시간 간격 안의 예약은 그대로 둔다(예전 동작). 그보다 먼 예약만 15분 뒤로 당긴다
    if (this.alarmAt !== null && this.alarmAt <= base + SWEEP_INTERVAL_MS) return;
    const at = base + SWEEP_DELAY_MS;
    await this.ctx.storage.setAlarm(at);
    this.alarmAt = at;
  }

  override async alarm(): Promise<void> {
    // 알람은 실행 전에 지워진다(getAlarm이 null)
    this.alarmAt = null;
    const now = Date.now();
    const r = this.ctx.storage.transactionSync(() => sweep(this.db, now));
    // 짧게 사는 기록이 남으면 1시간 뒤, 아니면 관리 기록·허가 기록 가운데 가장 먼저 보관 기간이 끝나는 때(1시간보다 이르지 않게)
    const at = r.remaining ? now + SWEEP_INTERVAL_MS : r.nextAt === null ? null : Math.max(r.nextAt, now + SWEEP_INTERVAL_MS);
    if (at !== null) {
      await this.ctx.storage.setAlarm(at);
      this.alarmAt = at;
    }
  }

  // ---- 로그인 흐름 ----

  async startApp(input: StartAppInput, now: number): Promise<StartAppResult> {
    if (typeof input !== "object" || input === null || !isSecret(input.verifier) || typeof input.client !== "string") return { ok: false, code: "bad_request" };
    // HTTP 경계만 믿지 않는다: 포트가 정수 1024–65535 밖이면 던진다(구현 중 변경 88 (다))
    if (!isLoopbackPort(input.port)) throw new RangeError("startApp: 포트 범위 밖");
    const lim = Number.isInteger(input.limit) && input.limit >= 1 ? input.limit : DEFAULT_START_RATE_10M;
    const key = await this.ipKey(input.ip, now);
    const flowId = newId();
    const handle = newId();
    const handleHash = await sha256Hex(handle);
    const t = throttle(this.starts, key, lim, now);
    if (!t.ok) return { ok: false, code: "rate_limited", retryAfterSec: t.retryAfterSec };
    const cleanClient = clip(input.client, CLIENT_MAX);
    return this.write<StartAppResult>(now, () => {
      if (liveFlowCount(this.db, now) >= FLOW_CAP) return { ok: false, code: "busy" };
      insertAppFlow(this.db, { id: flowId, handleHash, verifier: input.verifier, port: input.port, client: cleanClient }, now);
      return { ok: true, flowId, handle, expiresAt: now + FLOW_TTL_MS };
    });
  }

  async startWeb(ip: string | null, limit: number, now: number): Promise<StartWebResult> {
    const lim = Number.isInteger(limit) && limit >= 1 ? limit : DEFAULT_START_RATE_10M;
    const key = await this.ipKey(ip, now);
    const id = newId();
    const state = newSecret();
    const binder = newToken("flow");
    const [stateHash, binderHash] = await Promise.all([sha256Hex(state), sha256Hex(binder)]);
    const t = throttle(this.starts, key, lim, now);
    if (!t.ok) return { ok: false, code: "rate_limited", retryAfterSec: t.retryAfterSec };
    return this.write<StartWebResult>(now, () => {
      if (liveFlowCount(this.db, now) >= FLOW_CAP) return { ok: false, code: "busy" };
      insertWebFlow(this.db, { id, stateHash, binderHash }, now);
      return { ok: true, state, binder, expiresAt: now + FLOW_TTL_MS };
    });
  }

  /** 초대 페이지에서 시작하는 웹 로그인(구현 중 변경 105). 열 수 없는 초대는 gone이고 흐름을 만들지 않는다 */
  async startWebInvite(inviteHash: string, ip: string | null, limit: number, admins: readonly string[], now: number): Promise<StartWebInviteResult> {
    const adm = adminsOf(admins);
    if (!isHexHash(inviteHash) || adm === null) return { ok: false, code: "gone" };
    const lim = Number.isInteger(limit) && limit >= 1 ? limit : DEFAULT_START_RATE_10M;
    const key = await this.ipKey(ip, now);
    const id = newId();
    const state = newSecret();
    const binder = newToken("flow");
    const [stateHash, binderHash] = await Promise.all([sha256Hex(state), sha256Hex(binder)]);
    const t = throttle(this.starts, key, lim, now);
    if (!t.ok) return { ok: false, code: "rate_limited", retryAfterSec: t.retryAfterSec };
    return this.write<StartWebInviteResult>(now, () => {
      if (!inviteOpen(this.db, inviteHash, adm, now)) return { ok: false, code: "gone" };
      if (liveFlowCount(this.db, now) >= FLOW_CAP) return { ok: false, code: "busy" };
      insertWebFlow(this.db, { id, stateHash, binderHash, inviteHash }, now);
      return { ok: true, state, binder, expiresAt: now + FLOW_TTL_MS };
    });
  }

  async loginPage(handleHash: string, now: number): Promise<LoginPageView | null> {
    if (!isHexHash(handleHash)) return null;
    return this.write(now, () => loginPage(this.db, handleHash, now));
  }

  async continueApp(handleHash: string, now: number): Promise<ContinueResult> {
    if (!isHexHash(handleHash)) return { ok: false, code: "not_found" };
    const state = newSecret();
    const binder = newToken("flow");
    const [stateHash, binderHash] = await Promise.all([sha256Hex(state), sha256Hex(binder)]);
    return this.write(now, () => continueApp(this.db, handleHash, { state, stateHash, binder, binderHash }, now));
  }

  async consume(stateHash: string, binderHash: string | null, now: number): Promise<ConsumeResult> {
    const b = isHexHash(binderHash) ? binderHash : null;
    const r: ConsumeResult = isHexHash(stateHash) ? await this.write(now, () => consume(this.db, stateHash, b, now)) : { ok: false, code: "not_found" };
    const e = consumeEvent(r);
    if (e !== null) log(...e);
    return r;
  }

  /** hint: 콜백이 아는 흐름 종류·실패 사유(로그에만 쓴다, 구현 중 변경 43) */
  async finish(flowId: string, outcome: LoginOutcome, admins: readonly string[], now: number, hint: LoginLogHint | undefined, terms: TermsGate | null): Promise<FinishResult> {
    return this.settleFlow(flowId, outcome, now, hint, (issued) => finish(this.db, flowId, outcome, issued, admins, now, terms));
  }

  /** 이용약관 동의 화면(ADR-0802). 대기 흐름이 없으면 null */
  async termsView(binderHash: string, admins: readonly string[], gate: TermsGate, now: number): Promise<TermsView | null> {
    if (!isHexHash(binderHash)) return null;
    const fresh = freshEraseKey();
    const r = await this.write(now, () => {
      const v = termsView(this.db, binderHash, admins, gate, now);
      return v === null ? null : { v, key: v.eraseFor === null ? null : eraseKey(this.db, fresh) };
    });
    if (r === null) return null;
    const { eraseFor, ...v } = r.v;
    return { ...v, erase: eraseFor === null || r.key === null ? null : { channelId: eraseFor, code: await eraseCode(r.key, eraseFor, now) } };
  }

  /** 동의 화면의 답. 결과는 finish와 같다(gone = 이미 답했거나 만료·다른 채널로 바뀜) */
  async answerTerms(flowId: string, binderHash: string, agree: boolean, admins: readonly string[], now: number, gate: TermsGate): Promise<FinishResult> {
    if (!isId(flowId) || !isHexHash(binderHash)) return { type: "gone" };
    // 채널 값은 DO의 흐름 행에서 읽는다: 여기 outcome은 로그 이벤트를 고르는 데만 쓴다
    const outcome: LoginOutcome = agree ? { type: "user", channelId: "", channelName: "" } : { type: "cancelled" };
    const r = await this.settleFlow(flowId, outcome, now, agree ? {} : { reason: "terms" }, (issued) => answerTerms(this.db, { flowId, binderHash, agree }, issued, admins, now, gate));
    // 상태가 실제로 바뀐 때만 남긴다(값 없음)
    if (agree && (r.type === "web" || (r.type === "loopback" && r.result === "ok"))) log("auth.terms.agreed", {});
    return r;
  }

  private async settleFlow(
    flowId: string,
    outcome: LoginOutcome,
    now: number,
    hint: LoginLogHint | undefined,
    run: (issued: Parameters<typeof finish>[3]) => FinishSettled,
  ): Promise<FinishResult> {
    let r: FinishResult;
    let logReason: DenyReason | "auto_allowed" | undefined;
    if (!isId(flowId)) r = { type: "gone" };
    else {
      const sessionId = newId();
      const cookie = await mint("web");
      const csrf = newSecret();
      const grant = await mint("grant");
      const settled: FinishSettled = await this.write(now, () => run({ sessionId, cookie, csrf, grant }));
      // 로그용 값은 여기서 읽고 떼어 낸다: FinishResult(RPC 응답)의 모양은 그대로다(allowlist-open.md §3.8)
      const { logReason: lr, capInvalid, ...s } = settled;
      logReason = lr;
      if (capInvalid === true) log("store.auto_allow_cap_invalid", { level: "warn" });
      // verifier는 RPC 밖으로 나가지 않는다: 트랜잭션 뒤에 state로 바꾼다
      r = s.type === "loopback" ? { type: "loopback", result: s.result, port: s.port, grant: s.grant, state: await loopbackState(s.verifier) } : s;
    }
    log(...finishEvent(outcome, r, hint, logReason));
    return r;
  }

  /** 꼬리 인자 admins: 배열이 아니면 초대 줄 없음(구현 중 변경 106, 105 (다) 규칙) */
  async doneView(binderHash: string, now: number, admins?: readonly string[]): Promise<DoneView | null> {
    if (!isHexHash(binderHash)) return null;
    const adm = adminsOf(admins);
    const fresh = freshEraseKey();
    const r = await this.write(now, () => {
      const v = doneView(this.db, binderHash, adm, now);
      // 거부된 흐름이면 그 채널의 삭제 요청 확인 값을 함께 보인다(로그인이 거부된 채널은 ‘내 기기’를 열 수 없다, 처리방침 제10조)
      return v === null ? null : { v, key: v.status === "denied" && v.channelId !== null ? eraseKey(this.db, fresh) : null };
    });
    if (r === null) return null;
    if (r.key === null || r.v.channelId === null) return r.v;
    return { ...r.v, eraseCode: await eraseCode(r.key, r.v.channelId, now) };
  }

  /** 거부 페이지의 [초대 취소]: binder 해시로 그 거부된 웹 흐름의 청구를 지운다(106 (차) ②) */
  async cancelClaim(binderHash: string, now: number): Promise<boolean> {
    if (!isHexHash(binderHash)) return false;
    return this.write(now, () => cancelClaim(this.db, binderHash, now));
  }

  /** 앱 수령(구현 중 변경 88 (가)): grant 해시 + loginVerifier. 스로틀은 없다(grant는 추측할 수 없고 틀린 verifier는 쓰기 0, 88 (다)) */
  async redeem(grantHash: string, verifier: string, admins: readonly string[], now: number): Promise<RedeemResult> {
    if (!isHexHash(grantHash) || !isSecret(verifier)) return { status: "not_found" };
    const [access, refresh] = await Promise.all([mint("access"), mint("refresh")]);
    return this.write(now, () => redeem(this.db, grantHash, verifier, { access, refresh }, admins, now));
  }

  // ---- 세션 ----

  async check(accessHash: string, admins: readonly string[], now: number): Promise<CheckResult> {
    if (!isHexHash(accessHash)) return { ok: false, code: "invalid_token", why: null };
    return this.write(now, () => check(this.db, accessHash, admins, now));
  }

  /** /api/me: check + 맡은 채널 + 내 편집자를 한 트랜잭션에(구현 중 변경 105 (바)). check는 바꾸지 않는다 */
  async me(accessHash: string, admins: readonly string[], now: number): Promise<MeResult> {
    if (!isHexHash(accessHash)) return { ok: false, code: "invalid_token", why: null };
    return this.write<MeResult>(now, () => {
      const c = check(this.db, accessHash, admins, now);
      if (!c.ok) return c;
      // 맡은 채널은 로그인 ID로, 내 편집자는 판정용 ID로 찾는다(대안 B)
      return { ...c, delegatedChannels: delegationsOf(this.db, c.channelId, admins), ...editorsOf(this.db, c.ownerChannelId, admins, now) };
    });
  }

  async webCheck(cookieHash: string, admins: readonly string[], now: number): Promise<WebCheckResult> {
    if (!isHexHash(cookieHash)) return { ok: false, code: "invalid_token", why: null };
    return this.write(now, () => webCheck(this.db, cookieHash, admins, now));
  }

  async rotate(refreshHash: string, admins: readonly string[], now: number): Promise<RotateResult> {
    if (!isHexHash(refreshHash)) return { ok: false, code: "session_expired", why: null, reuseDetected: false };
    const [access, refresh] = await Promise.all([mint("access"), mint("refresh")]);
    const gate = (channelId: string) => throttle(this.rotates, channelId, ROTATE_RATE_10M, now);
    return this.write(now, () => rotate(this.db, refreshHash, { access, refresh }, admins, gate, now));
  }

  async logout(accessHash: string | null, refreshHash: string | null, now: number): Promise<void> {
    const a = isHexHash(accessHash) ? accessHash : null;
    const r = isHexHash(refreshHash) ? refreshHash : null;
    if (a === null && r === null) return;
    await this.write(now, () => logout(this.db, a, r, now));
  }

  async revoke(sessionId: string, why: "admin" | "logout", actor: string, now: number): Promise<boolean> {
    if (!isId(sessionId)) return false;
    const changed = await this.write(now, () => {
      const c = revokeSession(this.db, sessionId, why, now);
      if (c && why === "admin") audit(this.db, "revoke_session", actor, sessionId.slice(0, 6), now);
      return c;
    });
    // 관리 화면의 끊기는 URL에 세션 id가 실리는 quiet 경로다: 성공 이벤트를 여기서 남긴다
    if (changed && why === "admin") log("admin.revoke_session", { route: "/admin/sessions/:id/revoke" });
    return changed;
  }

  async revokeMine(channelId: string, sessionId: string, now: number): Promise<boolean> {
    if (!isId(sessionId) || !CHANNEL_ID.test(channelId)) return false;
    const changed = await this.write(now, () => revokeMine(this.db, channelId, sessionId, now));
    if (changed) log("me.revoke_session", { route: "/me/sessions/:id/revoke" });
    return changed;
  }

  async mySessions(channelId: string, now: number): Promise<MySessionView[]> {
    if (!CHANNEL_ID.test(channelId)) return [];
    return this.write(now, () => mySessions(this.db, channelId, now));
  }

  /** GET /me: 내 기기 + 맡은 채널(로그인 ID로) + 내 편집자 수(판정용 ID로) + 사용 허가 상태를 한 트랜잭션에. 웹 세션 확인과 합쳐 요청당 DO 2회는 그대로다 */
  async meView(channelId: string, admins: readonly string[], now: number): Promise<MePageView> {
    const adm = adminsOf(admins);
    if (!CHANNEL_ID.test(channelId) || adm === null) return { sessions: [], delegated: [], editors: 0, allowed: false, eraseCode: null };
    const fresh = freshEraseKey();
    const { view, key } = await this.write(now, () => {
      const a = admission(this.db, channelId, adm);
      return {
        view: {
          sessions: mySessions(this.db, channelId, now),
          delegated: delegationsOf(this.db, channelId, adm),
          editors: editorsOf(this.db, a.ownerChannelId, adm, now).editors.length,
          allowed: a.allowed,
        },
        key: eraseKey(this.db, fresh),
      };
    });
    return { ...view, eraseCode: await eraseCode(key, channelId, now) };
  }

  // ---- 관리 ----

  /** 꼬리 인자 admins: 배열이 아니면 꼬리표 없음(구현 중 변경 106) */
  async adminView(now: number, admins?: readonly string[]): Promise<AdminView> {
    const adm = adminsOf(admins);
    return this.write(now, () => {
      const v = adminView(this.db, now);
      if (adm === null) return v;
      return { ...v, denied: v.denied.map((d) => ({ ...d, invitedBy: invitedBy(this.db, d.channelId, adm, now) })) };
    });
  }

  async allow(channelId: string, note: string, by: string, now: number, admins?: readonly string[]): Promise<AllowResult> {
    const adm = adminsOf(admins);
    return this.write(now, () => {
      // 청구 흔적은 허가가 거부 기록을 지우기 전에 읽는다(구현 중 변경 105 (아))
      const traced = tracedClaims(this.db, channelId);
      const r = allow(this.db, channelId, note, by, now);
      // 같은 트랜잭션에서 청구된 초대를 위임으로 완성한다. admins가 없으면 건너뛴다(초대를 지우지도 위임을 만들지도 않는다)
      if (r.ok && adm !== null) completeClaimed(this.db, channelId, traced, adm, now);
      return r;
    });
  }

  // 거부 기록의 허용·지우기는 URL에 채널 id가 실리는 quiet 경로다: 성공 이벤트를 여기서 남긴다(채널 id는 싣지 않는다)
  async allowDenied(channelId: string, by: string, now: number, admins?: readonly string[]): Promise<boolean> {
    const adm = adminsOf(admins);
    const changed = await this.write(now, () => {
      const traced = tracedClaims(this.db, channelId);
      const c = allowDenied(this.db, channelId, by, now);
      if (c && adm !== null) completeClaimed(this.db, channelId, traced, adm, now);
      return c;
    });
    if (changed) log("admin.denied_allow", { route: "/admin/denied/:channelId/allow" });
    return changed;
  }

  /**
   * erase: 이용자의 삭제 요청 처리(채널 이름을 남기지 않는다). 그 채널의 삭제 요청 확인 값(code)이 맞을 때만 한다(처리방침 제10조):
   * 값이 없거나 틀리면 아무것도 쓰지 않고 bad_erase_code. 옛 Worker는 넷째 인자까지만 넘긴다(보통 차단)
   */
  async disallow(channelId: string, by: string, admins: readonly string[], now: number, erase?: boolean, code?: string): Promise<DisallowResult> {
    // 형식 밖 ID는 아래 disallow가 bad_channel_id로 돌려준다(확인 값 대조보다 먼저 보이는 오류)
    if (erase === true && CHANNEL_ID.test(channelId)) {
      const key = eraseKeyIfAny(this.db);
      if (key === null || typeof code !== "string" || !(await eraseCodeOk(key, channelId, code, now))) return { ok: false, code: "bad_erase_code" };
    }
    return this.write(now, () => disallow(this.db, channelId, by, admins, now, erase === true));
  }

  /** 하루 상한 저장(allowlist-open.md §3.4). 성공 이벤트는 Worker 핸들러가 남긴다(URL에 값이 없는 경로) */
  async setAutoAllowCap(cap: number, by: string, now: number): Promise<SetAutoAllowCapResult> {
    return this.write(now, () => setAutoAllowCap(this.db, cap, by, now));
  }

  /** 차단 확인 페이지가 보는 한 채널의 상태. 관리 화면의 200행 제한과 상관없이 그 채널만 읽는다(쓰기 0) */
  async disallowTarget(channelId: string, now: number): Promise<{ allowed: boolean; blocked: boolean; channelName: string | null; activeSessions: number } | null> {
    if (!CHANNEL_ID.test(channelId)) return null;
    return this.write(now, () => disallowTarget(this.db, channelId, now));
  }

  async dismissDenied(channelId: string, by: string, now: number): Promise<boolean> {
    const changed = await this.write(now, () => dismissDenied(this.db, channelId, by, now));
    if (changed) log("admin.denied_dismiss", { route: "/admin/denied/:channelId/dismiss" });
    return changed;
  }

  // ---- 크래시 보고(UI 개편 F2-M1, 구현 중 변경 123) ----

  /**
   * POST /api/crash: 앱 access 해시 + 검사한 본문. 세션 유효성(check와 같은 판정: 허가 빠짐은 disallowed로 끊고 not_allowed)
   * → 세션당 하루 5(메모리) → 하루 500(그날 행 수) → 한 행. 판정 결과에서는 세션 id만 쓴다(채널 값을 꺼내지 않는다, DC-F2.8).
   * 본문은 HTTP 경계만 믿지 않고 여기서 다시 거른다(형식 밖이면 bad_request, 쓰기 0)
   */
  async crashReport(accessHash: string, body: unknown, admins: readonly string[], now: number): Promise<CrashReportResult> {
    if (!isHexHash(accessHash)) return { ok: false, code: "invalid_token" };
    const report = parseCrashReport(body);
    if (report === null) return { ok: false, code: "bad_request" };
    const s = await this.write(now, () => check(this.db, accessHash, admins, now));
    if (!s.ok) return { ok: false, code: s.code };
    const sessionId = s.sessionId;
    const key = (await sha256Hex(`${this.salt}|crash|${utcDay(now)}|${sessionId}`)).slice(0, 32);
    // 읽기·올리기·넣기 사이에 await가 없다: 같은 세션의 동시 요청이 상한을 함께 넘지 못한다. 하루 상한에 걸린 시도도 센다(최선 노력)
    const n = this.crashCounts.get(key) ?? 0;
    if (n >= CRASH_SESSION_DAILY_MAX) return { ok: false, code: "rate_limited", reason: "session_limit" };
    this.crashCounts.set(key, n + 1);
    const r = await this.write(now, () => insertCrash(this.db, report, now));
    return r.ok ? { ok: true } : { ok: false, code: "rate_limited", reason: "daily_limit" };
  }

  /** GET /admin/crash: 보유 기간 안의 저장된 보고(최근 순, 쓰기 0) */
  async crashView(now: number): Promise<CrashRow[]> {
    return this.ctx.storage.transactionSync(() => crashRows(this.db, now));
  }

  // ---- 편집자 위임(구현 중 변경 105) ----

  async createInvite(ownerLoginId: string, ownerName: string, admins: readonly string[], now: number): Promise<CreateInviteResult> {
    const adm = adminsOf(admins);
    if (!CHANNEL_ID.test(ownerLoginId) || adm === null) return { ok: false, code: "bad_request" };
    const invite = await mint("invite");
    return this.write(now, () => createInvite(this.db, { ownerLoginId, ownerName, invite }, adm, now));
  }

  async inviteView(inviteHash: string, viewerLoginId: string | null, admins: readonly string[], now: number): Promise<InviteView | null> {
    const adm = adminsOf(admins);
    if (!isHexHash(inviteHash) || adm === null) return null;
    if (viewerLoginId !== null && !CHANNEL_ID.test(viewerLoginId)) return null;
    return this.write(now, () => inviteView(this.db, inviteHash, viewerLoginId, adm, now));
  }

  /** 초대 페이지(구현 중 변경 106): 웹 세션 확인과 초대 보기를 한 트랜잭션에서 한다(인증 없는 요청도 RPC 1회, 38 (라)) */
  async invitePage(inviteHash: string, cookieHash: string | null, admins: readonly string[], now: number): Promise<InvitePageResult> {
    const adm = adminsOf(admins);
    if (!isHexHash(inviteHash) || adm === null) return { web: null, view: null };
    const c = isHexHash(cookieHash) ? cookieHash : null;
    return this.write<InvitePageResult>(now, () => {
      const w = c === null ? null : webCheck(this.db, c, adm, now);
      const viewer = w !== null && w.ok ? w.channelId : null;
      return { web: w, view: inviteView(this.db, inviteHash, viewer, adm, now) };
    });
  }

  async acceptInvite(inviteHash: string, editorLoginId: string, editorName: string, admins: readonly string[], now: number): Promise<AcceptInviteResult> {
    const adm = adminsOf(admins);
    if (!isHexHash(inviteHash) || !CHANNEL_ID.test(editorLoginId) || adm === null) return { ok: false, code: "gone" };
    return this.write(now, () => acceptInvite(this.db, inviteHash, editorLoginId, editorName, adm, now));
  }

  async recentDelegationFor(editorLoginId: string, ownerChannelId: string, admins: readonly string[], now: number): Promise<DelegatedChannel | null> {
    const adm = adminsOf(admins);
    if (!CHANNEL_ID.test(editorLoginId) || !CHANNEL_ID.test(ownerChannelId) || adm === null) return null;
    return this.write(now, () => recentDelegationFor(this.db, editorLoginId, ownerChannelId, adm, now));
  }

  async cancelInvite(ownerChannelId: string, now: number): Promise<boolean> {
    if (!CHANNEL_ID.test(ownerChannelId)) return false;
    return this.write(now, () => cancelInvite(this.db, ownerChannelId));
  }

  async removeEditor(ownerChannelId: string, editorChannelId: string, now: number): Promise<RemoveResult> {
    if (!CHANNEL_ID.test(ownerChannelId) || !CHANNEL_ID.test(editorChannelId)) return { ok: false, code: "not_found" };
    return this.write(now, () => removeEditor(this.db, ownerChannelId, editorChannelId, now));
  }

  async leaveDelegation(editorLoginId: string, ownerChannelId: string, now: number): Promise<RemoveResult> {
    if (!CHANNEL_ID.test(editorLoginId) || !CHANNEL_ID.test(ownerChannelId)) return { ok: false, code: "not_found" };
    return this.write(now, () => leaveDelegation(this.db, editorLoginId, ownerChannelId, now));
  }
}
