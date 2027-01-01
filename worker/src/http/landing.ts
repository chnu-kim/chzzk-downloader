// 랜딩 `/`·설치 파일 `/download`·내 기기 `/me`·웹 로그아웃(docs/design/worker.md §8.2·§9.5, 구현 중 변경 38, ADR-0038·0043·0045).
// 랜딩과 /download는 공개 페이지라 쿠키를 읽지 않는다(DO 0회, ADR-0041). /me만 웹 세션·flash를 읽는다(R2 0회).
// R2 호출(ADR-0045, 구현 중 변경 138): 랜딩 = 보이는 줄의 latest.json + service/notice.json(공지 배너) 2회. 맥으로 들어왔는데 맥 줄이
// 아직 없으면 기본 줄까지 3회. /download = 두 줄의 latest.json + 줄마다 SHA256SUMS로 4회 이하.
// 맥의 버전·파일·해시는 맥 줄에서, 나머지는 기본 줄에서 온다. 맥 줄이 없으면 모두 기본 줄이다(분리 전과 같다).
// latest.json은 isolate 캐시 5분, 공지는 /notice와 같은 캐시 5분, SHA256SUMS는 /releases와 같은 캐시다.
import { canOpenApp } from "../core/app-link";
import { entryContext } from "../core/entry";
import { LATEST_KEYS, type ReleaseLine } from "../core/keys";
import { artifactFile, detectedOs, LANDING_FILES, type LandingFile, type LandingId, landingRows, type LatestView, parseLatestView } from "../core/landing";
import { clearCookie } from "../core/cookies";
import { Lru } from "../core/lru";
import { isId } from "../core/token";
import type { Ctx } from "../routes";
import { COPY } from "./copy";
import { flashCookie, readFlash } from "./flash";
import { renderDownload, renderLanding } from "./landing-view";
import { renderEraseConfirm, renderMe } from "./me-view";
import { oneField } from "./request";
import { currentNotice } from "./notice";
import { NEXT, noticePage } from "./pages";
import { releaseBucket } from "./r2";
import { missingRpc } from "./rpc";
import { loadSums } from "./releases";
import { guardWebPost, memberNav, readWebSession, seeOther, setCookieHeaders } from "./web-session";
import { LATEST_MAX } from "./update";

export const LATEST_VIEW_TTL_MS = 5 * 60_000;
/** 랜딩 전용 latest.json 요약 캐시(줄마다, isolate마다). /update와 공유하지 않는다: 그쪽은 롤백 직후에도 맞아야 한다 */
export const LATEST_VIEW_CACHE = new Lru<ReleaseLine, { readonly at: number; readonly view: LatestView }>(2);

/** 설치 파일 표의 한 행. sha256이 null이면 SHA256SUMS를 읽지 못한 것이다(받기 버튼은 그대로, ADR-0045) */
export interface DownloadRow {
  readonly id: LandingId;
  readonly file: string;
  readonly sha256: string | null;
}

/** /download의 맥 줄: 읽었으면 그 버전·날짜(rows의 맥 행이 이 줄의 파일이다), 깨졌거나 R2가 던졌으면 unavailable(rows에 맥 행이 없다) */
export type MacDownloads = { readonly kind: "unavailable" } | { readonly kind: "ok"; readonly version: string; readonly pubDate: string | null };

/** /download의 설치 파일 데이터. version·pubDate는 기본 줄의 것이고, mac이 없으면 맥 행도 기본 줄의 파일이다 */
export type Downloads =
  | { readonly kind: "none" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "ok"; readonly version: string; readonly pubDate: string | null; readonly rows: readonly DownloadRow[]; readonly mac?: MacDownloads };

/** 랜딩의 릴리스 요약(latest.json만 읽는다). 주 버튼의 파일 이름은 버전과 LANDING_FILES에서, 폴더는 line(기본 main)에서 계산한다 */
export type Release =
  | { readonly kind: "none" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "ok"; readonly version: string; readonly pubDate: string | null; readonly line?: ReleaseLine };

const unavailable = (ctx: Ctx, reason: string, errorName?: string): { readonly kind: "unavailable" } => {
  ctx.log("landing.release_unavailable", { level: "warn", reason, ...(errorName === undefined ? {} : { errorName }) });
  return { kind: "unavailable" };
};

async function latestView(ctx: Ctx, line: ReleaseLine): Promise<LatestView> {
  const hit = LATEST_VIEW_CACHE.get(line);
  if (hit !== undefined && hit.at <= ctx.now && ctx.now - hit.at < LATEST_VIEW_TTL_MS) return hit.view;
  const obj = await releaseBucket(ctx.env).get(LATEST_KEYS[line], null);
  let view: LatestView;
  if (obj === null) view = { kind: "none" };
  else if (obj.size > LATEST_MAX) {
    await obj.body.cancel();
    view = { kind: "invalid" };
  } else view = parseLatestView(new Uint8Array(await obj.arrayBuffer()));
  LATEST_VIEW_CACHE.set(line, { at: ctx.now, view });
  return view;
}

/**
 * 설치 파일 표. R2가 던져도(바인딩 오류·일시 장애) /download는 200이고
 * 표만 "불러오지 못함"이다(구현 중 변경 38 (가)). 던진 결과는 캐시하지 않는다
 */
export async function loadDownloads(ctx: Ctx): Promise<Downloads> {
  try {
    return await readDownloads(ctx);
  } catch (e) {
    return unavailable(ctx, "r2", e instanceof Error ? e.name : "unknown");
  }
}

/** 맥 줄의 버전과 맥 행. null = 맥 줄이 없다(맥 행도 기본 줄에서). 실패는 맥 자리에만 남기고 던지지 않는다 */
async function readMac(ctx: Ctx): Promise<{ readonly mac: MacDownloads; readonly rows: readonly DownloadRow[] } | null> {
  const lost = (reason: string, errorName?: string) => ({ mac: unavailable(ctx, reason, errorName), rows: [] });
  try {
    const view = await latestView(ctx, "mac");
    if (view.kind === "none") return null;
    if (view.kind === "invalid") return lost("mac_latest_invalid");
    const sums = await loadSums(releaseBucket(ctx.env), "mac", view.version);
    if (sums === null) unavailable(ctx, "mac_sums");
    const rows = (sums === null ? bareRows(view.version) : landingRows(view.version, sums)).filter(isMacRow);
    return rows.length === 0 ? lost("mac_no_rows") : { mac: view, rows };
  } catch (e) {
    return lost("mac_r2", e instanceof Error ? e.name : "unknown");
  }
}

const OS_OF: ReadonlyMap<LandingId, LandingFile["os"]> = new Map(LANDING_FILES.map((f) => [f.id, f.os]));
const isMacRow = (r: DownloadRow): boolean => OS_OF.get(r.id) === "macos";
/** SHA256SUMS를 읽지 못했을 때의 행: 이름은 버전에서 계산하고 해시는 모른다 */
const bareRows = (version: string): DownloadRow[] => LANDING_FILES.map((f) => ({ id: f.id, file: artifactFile(version, f.name), sha256: null }));

async function readDownloads(ctx: Ctx): Promise<Downloads> {
  const [view, mac] = await Promise.all([latestView(ctx, "main"), readMac(ctx)]);
  if (view.kind === "none") return { kind: "none" };
  if (view.kind === "invalid") return unavailable(ctx, "latest_invalid");
  const sums = await loadSums(releaseBucket(ctx.env), "main", view.version);
  const base = { kind: "ok", version: view.version, pubDate: view.pubDate, ...(mac === null ? {} : { mac: mac.mac }) } as const;
  // 맥 줄이 있으면 기본 줄에 남은 맥 파일(옛 버전으로 되돌렸을 때)은 쓰지 않는다
  const withMac = (rows: readonly DownloadRow[]): readonly DownloadRow[] => (mac === null ? rows : [...mac.rows, ...rows.filter((r) => !isMacRow(r))]);
  if (sums === null) {
    // SHA256SUMS만 실패: 받기 버튼은 그대로 두고 파일 확인 표 자리에 경고를 그린다(ADR-0045)
    unavailable(ctx, "sums");
    return { ...base, rows: withMac(bareRows(view.version)) };
  }
  const rows = landingRows(view.version, sums);
  if (rows.length === 0) return unavailable(ctx, "no_rows");
  return { ...base, rows: withMac(rows) };
}

/** 랜딩의 릴리스 요약. 맥으로 들어왔으면 맥 줄(없으면 기본 줄), 그 밖은 기본 줄이다. R2가 던져도 랜딩은 200이고 히어로만 "불러오지 못함"이다. 던진 결과는 캐시하지 않는다 */
export async function loadRelease(ctx: Ctx, os: LandingFile["os"] | null): Promise<Release> {
  let line: ReleaseLine = os === "macos" ? "mac" : "main";
  let view: LatestView;
  try {
    view = await latestView(ctx, line);
    if (line === "mac" && view.kind === "none") {
      line = "main";
      view = await latestView(ctx, line);
    }
  } catch (e) {
    return unavailable(ctx, "r2", e instanceof Error ? e.name : "unknown");
  }
  if (view.kind === "none") return { kind: "none" };
  if (view.kind === "invalid") return unavailable(ctx, "latest_invalid");
  return { kind: "ok", version: view.version, pubDate: view.pubDate, line };
}

/**
 * GET /: 띠 셸, 늘 200. 진입 맥락(UA)·릴리스 요약·서비스 공지만 읽는다. 쿠키·쿼리는 읽지 않는다(같은 주소는 누구에게나 같은 본문).
 * 공지는 읽지 못하면 없는 것과 같다(fail-open, notice.ts)
 */
export async function landing(req: Request, ctx: Ctx): Promise<Response> {
  const entry = entryContext(req.headers);
  const [release, notice] = await Promise.all([loadRelease(ctx, detectedOs(entry)), currentNotice(ctx)]);
  return renderLanding(ctx.config, { entry, release, notice, now: ctx.now });
}

/** GET /download: 띠 셸, 늘 200. 두 줄의 latest.json(랜딩과 같은 캐시) + 줄마다 SHA256SUMS */
export async function download(req: Request, ctx: Ctx): Promise<Response> {
  return renderDownload(ctx.config, { entry: entryContext(req.headers), downloads: await loadDownloads(ctx) });
}

/**
 * GET /me: 늘 200. 웹 세션이 없으면 로그인 안내와 [치지직으로 로그인], 있으면 내 기기 표(DO 2회: 웹 세션 확인 webCheck + meView).
 * flash(303 뒤 알림)는 한 번 그리고 같은 응답에서 지운다. 형식 밖·끝난 세션 쿠키도 여기서 지운다
 */
export async function mePage(req: Request, ctx: Ctx): Promise<Response> {
  const r = await readWebSession(req, ctx);
  const f = readFlash(req, ctx.cookies);
  const headers = setCookieHeaders([r.ok ? null : r.clear, f.clear]);
  const base = { now: ctx.now, flash: f.kind, ...(headers === undefined ? {} : { headers }) } as const;
  if (!r.ok) return renderMe(ctx.config, { ...base, nav: { kind: "anon" }, member: null });
  // 배포 창에서 새 Worker가 meView가 없는 옛 DO를 만나면 기기 표만 그린다(편집자 절·허가 상태 없음). 다른 DO 예외는 그대로 던진다(500)
  const v = await ctx.store.meView(r.s.channelId, ctx.config.adminChannelIds, ctx.now).catch(async (e: unknown) => {
    if (!missingRpc(e, "meView")) throw e;
    return { sessions: await ctx.store.mySessions(r.s.channelId, ctx.now), delegated: null, editors: null, allowed: null, eraseCode: null };
  });
  // 옛 DO(허가 상태 필드 없음)의 응답은 null로 받는다
  const allowed = typeof v.allowed === "boolean" ? v.allowed : null;
  // 옛 DO(확인 값 필드 없음)의 응답은 null로 받는다
  const eraseCode = typeof v.eraseCode === "object" && v.eraseCode !== null && typeof v.eraseCode.code === "string" ? v.eraseCode : null;
  const member = { now: ctx.now, openApp: canOpenApp(entryContext(req.headers)), csrf: r.s.csrf, currentSessionId: r.s.sessionId, expiresAt: r.s.expiresAt, devices: v.sessions, delegated: v.delegated, editors: v.editors, allowed, eraseCode };
  return renderMe(ctx.config, { ...base, nav: memberNav(r.s), member });
}

/**
 * POST /me/sessions/:id/revoke: 자기(로그인 채널) 세션만 끊긴다. 지금 브라우저의 세션이면 쿠키도 지운다.
 * URL에 세션 id가 실리는 quiet 경로다(routes.ts): 성공 이벤트(me.revoke_session)는 revokeMine RPC가 남기고 404는 남기지 않는다(구현 중 변경 43)
 */
export async function meRevoke(req: Request, ctx: Ctx): Promise<Response> {
  const g = await guardWebPost(req, ctx, { admin: false });
  if (!g.ok) return g.response;
  const id = ctx.params.id;
  // 404는 형식이 틀린 경로 값에만 쓴다
  if (!isId(id)) return noticePage(ctx.config, 404, COPY.notFound.title, COPY.notFound.body, { nav: memberNav(g.s), links: [NEXT.me] });
  // 이미 끊겼거나 없는 대상은 오류가 아니다(멱등): 내 기기로 보내고 "이미 처리되었습니다"를 한 번 알린다
  if (!(await ctx.store.revokeMine(g.s.channelId, id, ctx.now))) return seeOther("/me", [flashCookie(ctx.cookies, "alreadyDone")]);
  // 결과를 한 번 알린다(4회차): 지금 브라우저면 쿠키를 지우고 ‘이 브라우저의 로그인을 끊었습니다’, 다른 기기면 ‘로그인 하나를 끊었습니다’
  return seeOther("/me", id === g.s.sessionId ? [clearCookie(ctx.cookies, "session"), flashCookie(ctx.cookies, "selfRevoked")] : [flashCookie(ctx.cookies, "sessionRevoked")]);
}

/**
 * GET /me/erase: 내 정보 지우기 확인 판(사이트 개편 4회차, 가입보다 탈퇴가 어렵지 않게 법 제38조 제4항). 웹 세션이 없으면 내 기기로.
 * 관리자 채널은 지울 수 없어(차단 대상이 아니다) 내 기기로 보낸다. 확인 값을 모르면(옛 DO) 내 기기의 안내를 따른다
 */
export async function meErasePage(req: Request, ctx: Ctx): Promise<Response> {
  const r = await readWebSession(req, ctx);
  if (!r.ok) return seeOther("/me", r.clear === null ? [] : [r.clear]);
  if (ctx.config.adminChannelIds.includes(r.s.channelId)) return seeOther("/me", []);
  const v = await ctx.store.meView(r.s.channelId, ctx.config.adminChannelIds, ctx.now);
  const code = typeof v.eraseCode === "object" && v.eraseCode !== null && typeof v.eraseCode.code === "string" ? v.eraseCode.code : null;
  if (code === null) return seeOther("/me", []);
  // 확인 값이 맞지 않아 돌아온 경우의 알림(303 뒤 한 번)을 그리고 지운다
  const f = readFlash(req, ctx.cookies);
  const headers = setCookieHeaders([f.clear]);
  return renderEraseConfirm(ctx.config, { nav: memberNav(r.s), csrf: r.s.csrf, code, activeSessions: v.sessions.length, flash: f.kind, ...(headers === undefined ? {} : { headers }) });
}

/**
 * POST /me/erase: 로그인한 채널이 자기 정보를 지운다. 관리자의 삭제 요청 처리와 같은 저장소 처리(disallow erase)이고, 처리한 쪽은 이용자 본인의 채널 ID다.
 * 확인 값(확인 판의 숨은 칸)은 확인 판을 연 뒤 기한이 바뀌었으면 맞지 않는다: 지우지 않고 확인 판으로 돌려보낸다. 성공하면 이 브라우저의 쿠키도 지운다
 */
export async function meErase(req: Request, ctx: Ctx): Promise<Response> {
  const g = await guardWebPost(req, ctx, { admin: false });
  if (!g.ok) return g.response;
  if (g.form.getAll("code").length > 1) return seeOther("/me/erase", [flashCookie(ctx.cookies, "eraseRetry")]);
  const code = oneField(g.form, "code") ?? "";
  const r = await ctx.store.disallow(g.s.channelId, g.s.channelId, ctx.config.adminChannelIds, ctx.now, true, code);
  if (r.ok) {
    ctx.log("me.erase", { route: ctx.route });
    return seeOther("/me", [clearCookie(ctx.cookies, "session"), flashCookie(ctx.cookies, "selfErased")]);
  }
  if (r.code === "bad_erase_code") return seeOther("/me/erase", [flashCookie(ctx.cookies, "eraseRetry")]);
  // 관리자 채널(is_admin)·그 밖은 아무것도 쓰지 않았다
  return seeOther("/me", [flashCookie(ctx.cookies, "alreadyDone")]);
}

/** POST /auth/web/logout */
export async function webLogout(req: Request, ctx: Ctx): Promise<Response> {
  const g = await guardWebPost(req, ctx, { admin: false });
  if (!g.ok) return g.response;
  await ctx.store.revoke(g.s.sessionId, "logout", g.s.channelId, ctx.now);
  ctx.log("auth.web.logout", { route: ctx.route });
  // 로그아웃 뒤에는 비로그인 내 기기(spec-ia S3 왕복)
  return seeOther("/me", [clearCookie(ctx.cookies, "session"), flashCookie(ctx.cookies, "loggedOut")]);
}
