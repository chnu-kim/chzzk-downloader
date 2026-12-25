// AuthStore RPC 결과·공용 타입(docs/design/worker.md 구현 중 변경 18). 타입만 둔다. 시각은 모두 epoch ms다(RFC3339 변환은 Worker).
import type { LogFields } from "../core/log";

export type FlowKind = "app" | "web";
export type FlowStatus = "started" | "redirected" | "exchanging" | "ok" | "denied" | "cancelled" | "failed";
export type FailCode = "token" | "user" | "timeout" | "user_format" | "binder" | "session";
/** Worker가 finish에 넘기는 실패 코드 */
export type LoginFailCode = "token" | "user" | "timeout" | "user_format";
/**
 * 콜백(quiet 경로라 Worker는 로그를 남기지 않는다)이 finish에 넘기는 로그 힌트: DO만 아는 결과에 Worker만 아는 흐름 종류·실패 사유
 * (code 형식·치지직 실패 단계·예외 이름)를 더한다(구현 중 변경 43). 값은 §14 허용 필드뿐이고 log.ts가 키를 다시 거른다
 */
export type LoginLogHint = Pick<LogFields, "level" | "flowKind" | "reason" | "stage" | "status" | "timedOut" | "chzzkCode" | "errorName">;
export type RevokeWhy = "logout" | "admin" | "disallowed" | "reuse" | "user";
/** 로그인 거부 이유(docs/design/features/allowlist-open.md §3.1). 이유가 없는 거부(부트스트랩·상한 0·옛 DO)는 필드가 없거나 null이다 */
export type DenyReason = "daily_limit" | "blocked";
export type AuditAction = "allow" | "disallow" | "revoke_session" | "reuse_detected" | "refresh_recovered" | "dismiss";
/** 새로 만든 토큰: token은 호출자에게 돌려주고 hash만 저장한다 */
export type Minted = { readonly token: string; readonly hash: string };

export type TokenBundle = {
  readonly accessToken: string;
  readonly accessExpiresAt: number;
  readonly refreshToken: string;
  readonly refreshExpiresAt: number;
  /** ownerChannelId */
  readonly channelId: string;
  readonly channelName: string;
  readonly isAdmin: boolean;
  /** 맡은 채널(주인의 판정용 ID, 구현 중 변경 105) */
  readonly delegatedChannels: readonly DelegatedChannel[];
};

/** startApp RPC 입력(객체 하나: 배포 중 옛 isolate의 위치 인자 호출은 객체 검사에서 bad_request, 구현 중 변경 88 (다)·89) */
export type StartAppInput = { readonly port: number; readonly verifier: string; readonly client: string; readonly ip: string | null; readonly limit: number };
export type StartAppResult =
  | { readonly ok: true; readonly flowId: string; readonly handle: string; readonly expiresAt: number }
  | { readonly ok: false; readonly code: "rate_limited"; readonly retryAfterSec: number }
  | { readonly ok: false; readonly code: "busy" | "bad_request" };
export type StartWebResult =
  | { readonly ok: true; readonly state: string; readonly binder: string; readonly expiresAt: number }
  | { readonly ok: false; readonly code: "rate_limited"; readonly retryAfterSec: number }
  | { readonly ok: false; readonly code: "busy" };
export type LoginPageView = { readonly status: FlowStatus; readonly expiresAt: number };
export type ContinueResult =
  | { readonly ok: true; readonly state: string; readonly binder: string }
  | { readonly ok: false; readonly code: "not_found" | "already_used" };
export type ConsumeResult =
  | { readonly ok: true; readonly flowId: string; readonly kind: FlowKind }
  | { readonly ok: false; readonly code: "not_found" | "binder" };
export type LoginOutcome =
  | { readonly type: "cancelled" }
  | { readonly type: "failed"; readonly code: LoginFailCode }
  | { readonly type: "user"; readonly channelId: string; readonly channelName: string };
/**
 * 이용약관 동의 요구(http/terms-state.ts가 정책 원천과 요청 시각으로 정한다). null이면 동의 화면이 꺼져 있다(시행 전).
 * version = 지금 시행 중인 판의 시행일, required = 이 날짜 이후 판에 동의한 기록이 있어야 한다. 둘 다 YYYY-MM-DD라 글자 비교가 날짜 비교다
 */
export type TermsGate = { readonly version: string; readonly required: string };
/** 동의 화면이 그릴 값. F 쿠키로 찾은 동의 대기 흐름 하나 */
export type TermsView = {
  readonly flowId: string;
  readonly channelName: string;
  /** new = 처음 온 채널, first = 허가됐지만 유효한 동의 기록이 없음, again = 예전 판에 동의한 기록이 있음 */
  readonly kind: "new" | "first" | "again";
  /** 초대에서 시작했고 그 초대를 아직 열 수 있으면 주인 이름 */
  readonly inviteOwnerName: string | null;
  /** 허가 행이 있는 채널만: 동의하지 않고 삭제를 요청할 때 쓰는 확인 값 */
  readonly erase: { readonly channelId: string; readonly code: EraseCode } | null;
};
/** 앱 흐름의 종결 결과(루프백 303으로 앱 수신기에 가고, 내용은 redeem이 싣는다) */
export type LoopbackResult = "ok" | "denied" | "cancelled" | "failed";
/** denied·cancelled·failed는 웹 흐름, 그리고 port가 NULL인 앱 흐름의 failed다 */
export type FinishResult =
  | { readonly type: "loopback"; readonly result: LoopbackResult; readonly port: number; readonly grant: string; readonly state: string }
  | {
      readonly type: "web";
      readonly cookieToken: string;
      readonly csrf: string;
      readonly expiresAt: number;
      readonly invite?: InviteOutcome;
      /** invite가 accepted일 때만: 그 수락이 맺은 위임의 주인(판정용 ID). 완료 페이지 주소에 싣는다(106 (차) ③) */
      readonly inviteOwner?: string;
    }
  | { readonly type: "denied"; readonly invitePending?: string }
  | { readonly type: "cancelled" }
  | { readonly type: "failed" }
  /** 이용약관 동의를 기다린다(흐름만 바뀌고 허가·세션·초대는 그대로). Worker는 303 /auth/terms */
  | { readonly type: "terms" }
  /** 흐름이 없거나 exchanging이 아니거나 만료: Worker는 r=failed */
  | { readonly type: "gone" };
/** store finish(동기)의 결과: 앱 종결은 verifier를 담고 AuthStore가 트랜잭션 뒤 state로 바꾼다(verifier는 RPC 밖으로 나가지 않는다) */
export type FinishSettled = (
  | Exclude<FinishResult, { type: "loopback" }>
  | { readonly type: "loopback"; readonly result: LoopbackResult; readonly port: number; readonly grant: string; readonly verifier: string }
) & {
  /** 로그용(AuthStore가 읽고 떼어 낸다, FinishResult에는 없다): 거부 이유(daily_limit·blocked) 또는 자동 허가(auto_allowed), allowlist-open.md §3.8 */
  readonly logReason?: DenyReason | "auto_allowed";
  /** 상한 meta가 틀려 0으로 막았다(AuthStore가 경고 로그를 남긴다, 같은 문서 §3.4) */
  readonly capInvalid?: true;
};
export type DoneView = {
  readonly kind: FlowKind;
  readonly status: "ok" | "denied" | "cancelled" | "failed";
  readonly channelName: string | null;
  readonly channelId: string | null;
  /** 거부된 웹 흐름이 유효한 초대를 청구했을 때만 그 주인 이름, 그 밖 null(구현 중 변경 106) */
  readonly inviteOwnerName: string | null;
  /** 거부 이유(denied일 때만, 없으면 null, allowlist-open.md §4.3) */
  readonly denyReason: DenyReason | null;
  /** 이용약관에 동의하지 않아 끝난 흐름(cancelled일 때만) */
  readonly termsDeclined?: true;
  /** 거부된 흐름의 그 채널 삭제 요청 확인 값(사이트 개편 3회차). 옛 DO의 응답에는 없다 */
  readonly eraseCode?: EraseCode | null;
};
export type RedeemResult =
  | { readonly status: "not_found" }
  | { readonly status: "ok"; readonly bundle: TokenBundle }
  | { readonly status: "denied"; readonly channelName: string; readonly reason?: DenyReason }
  | { readonly status: "cancelled" }
  | { readonly status: "failed"; readonly code: FailCode };

export type SessionDenial = {
  readonly ok: false;
  readonly code: "invalid_token" | "session_revoked" | "not_allowed";
  readonly why: RevokeWhy | null;
};
export type CheckResult =
  | {
      readonly ok: true;
      readonly sessionId: string;
      readonly channelId: string;
      readonly ownerChannelId: string;
      readonly channelName: string;
      readonly isAdmin: boolean;
      readonly accessExpiresAt: number;
    }
  | SessionDenial;
export type WebCheckResult =
  | {
      readonly ok: true;
      readonly sessionId: string;
      readonly channelId: string;
      readonly ownerChannelId: string;
      readonly channelName: string;
      readonly isAdmin: boolean;
      readonly csrf: string;
      readonly expiresAt: number;
    }
  | SessionDenial;
export type RotateResult =
  | { readonly ok: true; readonly bundle: TokenBundle; readonly recovered: boolean }
  | {
      readonly ok: false;
      readonly code: "session_expired" | "session_revoked" | "not_allowed";
      readonly why: RevokeWhy | null;
      readonly reuseDetected: boolean;
    }
  /** 채널별 회전 상한(구현 중 변경 24). Worker는 429 + Retry-After. 아무것도 쓰지 않았다 */
  | { readonly ok: false; readonly code: "rate_limited"; readonly retryAfterSec: number };

export type SetAutoAllowCapResult = { readonly ok: true } | { readonly ok: false; readonly code: "bad_request" };
export type AllowResult = { readonly ok: true } | { readonly ok: false; readonly code: "bad_channel_id" };
export type DisallowResult = { readonly ok: true } | { readonly ok: false; readonly code: "bad_channel_id" | "is_admin" | "not_found" | "bad_erase_code" };
/** 삭제 요청 확인 값(core/erase-code.ts)과 그 값을 쓸 수 있는 마지막 시각(epoch ms) */
export type EraseCode = { readonly code: string; readonly validUntil: number };
export type MySessionView = {
  readonly id: string;
  readonly kind: FlowKind;
  readonly client: string | null;
  readonly createdAt: number;
  readonly lastSeenAt: number;
};
export type AdminView = {
  readonly allowlist: readonly {
    readonly channelId: string;
    readonly channelName: string | null;
    readonly ownerChannelId: string | null;
    readonly note: string | null;
    readonly addedBy: string;
    readonly addedAt: number;
    readonly activeSessions: number;
  }[];
  readonly denied: readonly {
    readonly channelId: string;
    readonly channelName: string | null;
    readonly firstAt: number;
    readonly lastAt: number;
    readonly attempts: number;
    /** 유효한 청구 초대의 주인 이름(없으면 null, 구현 중 변경 106). AuthStore가 채운다 */
    readonly invitedBy: string | null;
    /** 차단 행이 있는 채널(꼬리표, allowlist-open.md §3.7) */
    readonly blocked: boolean;
  }[];
  readonly sessions: readonly {
    readonly id: string;
    readonly kind: FlowKind;
    readonly channelId: string;
    readonly channelName: string | null;
    readonly client: string | null;
    readonly createdAt: number;
    readonly lastSeenAt: number;
    readonly recovered: number;
  }[];
  /** erase: 차단이 삭제 요청 처리였다(V5). 옛 DO의 응답에는 없다 */
  readonly audit: readonly { readonly at: number; readonly actor: string; readonly action: AuditAction; readonly target: string | null; readonly erase?: boolean }[];
  /** 자동 허가 설정과 오늘 센 수(allowlist-open.md §3.4). 옛 DO의 응답에는 없다 */
  readonly autoAllow: { readonly cap: number; readonly today: number; readonly capBy: string | null; readonly capAt: number | null };
  /** 차단한 채널(최근 BLOCKED_LIST_MAX행, §3.3) */
  /** erased: 이름을 삭제 요청으로 지운 행(V5). 옛 DO의 응답에는 없다 */
  readonly blocked: readonly { readonly channelId: string; readonly channelName: string | null; readonly blockedBy: string; readonly blockedAt: number; readonly erased?: boolean }[];
  /** 허가·차단 표의 전체 행 수(표에는 최근 ADMIN_LIST_MAX행만 싣는다, §4.7) */
  readonly allowlistTotal: number;
  readonly blockedTotal: number;
};

// ---- 편집자 위임(docs/design/features/delegation.md §8, worker.md 구현 중 변경 105) ----
/** 맡은 채널 하나(주인의 판정용 ID). since = 위임 created_at(epoch ms) */
export type DelegatedChannel = { readonly channelId: string; readonly channelName: string; readonly since: number };
export type EditorView = { readonly channelId: string; readonly channelName: string; readonly since: number; readonly status: "active" | "pending" };
export type EditorsView = { readonly editors: readonly EditorView[]; readonly pendingInviteUntil: number | null };
/** /me 화면 한 번의 RPC: 내 기기 + 맡은 채널 + 내 편집자 수(사이트 개편 /me 편집자 절, worker.md 구현 중 변경 사이트 개편 ②) */
/** allowed: 이 채널이 앱을 쓸 수 있는지(허가 행 또는 관리자, admission). 옛 DO의 응답에는 없다(null) */
export type MePageView = {
  readonly sessions: readonly MySessionView[];
  readonly delegated: readonly DelegatedChannel[] | null;
  readonly editors: number | null;
  readonly allowed: boolean | null;
  /** 이 채널의 삭제 요청 확인 값(사이트 개편 3회차). 옛 DO의 응답에는 없다 */
  readonly eraseCode?: EraseCode | null;
};
export type CreateInviteResult =
  | { readonly ok: true; readonly token: string; readonly expiresAt: number }
  | { readonly ok: false; readonly code: "limit" | "not_allowed" | "bad_request" };
export type InviteView = { readonly ownerChannelId: string; readonly ownerName: string; readonly expiresAt: number; readonly relation: "open" | "own" | "already" | "full" };
export type AcceptInviteResult =
  | { readonly ok: true; readonly ownerChannelId: string; readonly ownerName: string }
  | { readonly ok: false; readonly code: "gone" | "own" | "full" | "already" | "not_allowed" };
export type ClaimInviteResult = { readonly ok: true; readonly ownerName: string } | { readonly ok: false; readonly code: "gone" | "full" };
export type RemoveResult = { readonly ok: true } | { readonly ok: false; readonly code: "not_found" };
/** finish의 초대 결과(웹 흐름에 invite_hash가 있을 때만) */
export type InviteOutcome = "accepted" | "own" | "full" | "already" | "gone";
/** 초대 페이지 RPC: 웹 세션 확인(쿠키가 없으면 null)과 초대 보기를 한 트랜잭션에서(구현 중 변경 106) */
export type InvitePageResult = { readonly web: WebCheckResult | null; readonly view: InviteView | null };
export type StartWebInviteResult = StartWebResult | { readonly ok: false; readonly code: "gone" };
/** /api/me 한 트랜잭션: check + 맡은 채널 + 내 편집자 */
export type MeResult = (Extract<CheckResult, { ok: true }> & { readonly delegatedChannels: readonly DelegatedChannel[] } & EditorsView) | SessionDenial;

/** 크래시 보고 RPC 결과(UI 개편 F2-M1). rate_limited의 reason은 로그 enum이다(세션당 하루 상한·하루 전체 상한) */
export type CrashReportResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: "bad_request" | "invalid_token" | "session_revoked" | "not_allowed" }
  | { readonly ok: false; readonly code: "rate_limited"; readonly reason: "session_limit" | "daily_limit" };
