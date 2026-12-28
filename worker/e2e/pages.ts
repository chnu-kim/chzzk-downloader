// design-worker의 고정 데이터와 서버 역할(docs/design/system/governance.md §2.6b, 계약 §2.1·§5).
// wrangler dev·Durable Object·R2·비밀값 파일을 쓰지 않는다. 각 페이지의 순수 렌더 함수를 합성 데이터로 불러 Response를 만들고,
// 가짜 출처(ORIGIN)의 page.route로 그 본문·헤더(CSP 포함)를 그대로 내보낸다. 스타일시트·아이콘은 실제 에셋 표(asset)에서 준다.
// 이 모듈이 import하는 src/http 모듈은 라우터·저장소 클래스·cloudflare:를 값으로 가져오지 않는다(카나리: 닿으면 spec이 깨진다).
// 실제 채널 ID·이름·연락처를 쓰지 않는다: 채널은 합성 ID(a1·b2·c3·d4를 32자로 0 채움), 버전은 가짜다.
import type { Page } from "@playwright/test";
import { loadConfig, PROD_API_BASE, PROD_AUTHORIZE_URL, type Config } from "../src/config";
import type { EntryContext } from "../src/core/entry";
import { artifactFile, landingRows } from "../src/core/landing";
import type { Notice } from "../src/core/notice";
import { renderAdmin, renderDisallowConfirm, type AdminModel } from "../src/http/admin-view";
import { asset } from "../src/http/assets";
import { COPY } from "../src/http/copy";
import type { Downloads, Release } from "../src/http/landing";
import { renderDoc, renderDocsHome, renderLegal, renderNotFound } from "../src/http/docs-view";
import { DOCS } from "../src/http/docs.generated";
import { LEGAL, LEGAL_PRIOR } from "../src/http/legal.generated";
import { renderDownload, renderLanding } from "../src/http/landing-view";
import { type MemberModel, renderEraseConfirm, renderMe } from "../src/http/me-view";
import { donePage, linkGonePage, loginConfirmPage, outdatedPage, rateLimitedPage, serverErrorPage, termsGonePage, termsPage } from "../src/http/pages";
import { inviteFullPage, inviteGonePage, renderDelegationDone, renderInvite, renderInviteConfirm, renderInviteOwn } from "../src/http/invite-view";
import { renderHelp, renderLicenses } from "../src/http/reading-view";
import type { Ctx } from "../src/routes";
import type { AdminView } from "../src/store/types";

export const ORIGIN = "https://worker.test";
/** 고정 시각(KST). 표의 시각이 실행마다 같다 */
export const FIXED_NOW = new Date("2026-01-01T00:00:00+09:00").getTime();
/** 이용약관 동의 화면이 켜진 뒤의 고정 시각 */
export const TERMS_NOW = new Date("2027-02-02T00:00:00+09:00").getTime();
export const VERSION = "0.1.2";

const ch = (s: string): string => s.padStart(32, "0");
const A1 = ch("a1");
const B2 = ch("b2");
const C3 = ch("c3");
const D4 = ch("d4");
const CSRF = "C".repeat(43);
const INVITE_TOKEN = "cdi_" + "A".repeat(43);

// 합성 환경: 운영 모양의 값(자리표시)이다. 어떤 파일도 읽지 않는다
const loaded = loadConfig({
  PUBLIC_ORIGIN: ORIGIN,
  CHZZK_AUTHORIZE_URL: PROD_AUTHORIZE_URL,
  CHZZK_API_BASE: PROD_API_BASE,
  CHZZK_CLIENT_ID: "synthetic-client-id",
  CHZZK_CLIENT_SECRET: "synthetic-client-placeholder",
  ADMIN_CHANNEL_IDS: A1,
  CI_VERIFY_TOKEN: "synthetic-ci-token",
  BUILD_ID: "e2e",
});
if (!loaded.ok) throw new Error(`합성 설정이 틀렸다: ${loaded.key}`);
export const config: Config = loaded.config;

const MAC: EntryContext = { kind: "desktop", os: "mac", inApp: null };
const UNKNOWN: EntryContext = { kind: "unknown", os: null, inApp: null };
const PHONE: EntryContext = { kind: "phone", os: null, inApp: null };
const KAKAO_PHONE: EntryContext = { kind: "phone", os: null, inApp: "kakao" };
const DESKTOP_WIN: EntryContext = { kind: "desktop", os: "windows", inApp: null };

const sums = new Map(
  ["darwin-aarch64.dmg", "windows-x86_64-setup.exe", "windows-x86_64.msi", "linux-x86_64.AppImage", "linux-x86_64.deb"].map((n, i) => [artifactFile(VERSION, n), String(i + 1).repeat(64)]),
);

// 설치 파일 표는 로그인과 상관없이 보인다(worker.md 구현 중 변경 113). 랜딩은 latest.json 요약만 쓴다(web.md §15-40)
const downloads: Downloads = { kind: "ok", version: VERSION, pubDate: "2026-01-01", rows: landingRows(VERSION, sums) };
/** 맥이 한 버전 뒤처진 상태(맥 줄 분리, worker.md 구현 중 변경 137): 카드의 버전 줄과 해시 표가 둘로 나뉜다 */
const MAC_VERSION = "0.1.1";
const splitDownloads: Downloads = {
  ...downloads,
  rows: [{ id: "dmg", file: artifactFile(MAC_VERSION, "darwin-aarch64.dmg"), sha256: "9".repeat(64) }, ...downloads.rows.filter((r) => r.id !== "dmg")],
  mac: { kind: "ok", version: MAC_VERSION, pubDate: "2025-12-01" },
};
const release: Release = { kind: "ok", version: VERSION, pubDate: "2026-01-01" };
/** 합성 서비스 공지(경고 수준). 시각은 고정 시계 기준 하루 뒤 */
const warnNotice: Notice = { id: "synthetic-maint", level: "warn", kinds: [], text: "합성 점검 안내입니다. 점검 동안 로그인이 잠시 멈춥니다.", expiresAt: new Date(FIXED_NOW + 86_400_000).toISOString() };

const member: MemberModel = {
  now: FIXED_NOW,
  csrf: CSRF,
  currentSessionId: "s".repeat(16),
  expiresAt: FIXED_NOW + 12 * 3_600_000,
  devices: [
    { id: "s".repeat(16), kind: "web", client: "Chrome 합성", createdAt: FIXED_NOW - 3_600_000, lastSeenAt: FIXED_NOW - 60_000 },
    { id: "t".repeat(16), kind: "app", client: "app/0.1.2 macos", createdAt: FIXED_NOW - 86_400_000, lastSeenAt: FIXED_NOW - 7_200_000 },
  ],
  // 편집자 절(me-no-delegation-view): 맡은 채널 하나, 내 채널의 편집자 한 명
  delegated: [{ channelId: "c3".padStart(32, "0"), channelName: "합성 주인 채널", since: FIXED_NOW - 86_400_000 * 2 }],
  editors: 1,
  allowed: true,
  // 삭제 요청 확인 값(합성 8자, 기한은 고정 시계 기준 14일 뒤)
  eraseCode: { code: "SYNTH8AB", validUntil: FIXED_NOW + 14 * 86_400_000 },
};

const MEMBER_NAV = { kind: "member", channelName: "합성채널", isAdmin: true } as const;
const ANON_NAV = { kind: "anon" } as const;
const pick = <T,>(xs: readonly T[], at: (x: T) => boolean, what: string): T => {
  const x = xs.find(at);
  if (x === undefined) throw new Error(`${what}가 생성 모듈에 없다`);
  return x;
};

const adminView: AdminView = {
  allowlist: [
    { channelId: A1, channelName: "합성 관리자", ownerChannelId: null, note: null, addedBy: A1, addedAt: FIXED_NOW - 86_400_000 * 30, activeSessions: 1 },
    { channelId: B2, channelName: "합성채널", ownerChannelId: null, note: "합성 메모", addedBy: A1, addedAt: FIXED_NOW - 86_400_000 * 3, activeSessions: 2 },
  ],
  denied: [
    { channelId: C3, channelName: "합성 거부 채널", firstAt: FIXED_NOW - 86_400_000, lastAt: FIXED_NOW - 3_600_000, attempts: 3, invitedBy: "합성채널", blocked: false },
    { channelId: D4, channelName: null, firstAt: FIXED_NOW - 7_200_000, lastAt: FIXED_NOW - 7_200_000, attempts: 1, invitedBy: null, blocked: false },
  ],
  sessions: [
    { id: "a".repeat(16), kind: "web", channelId: B2, channelName: "합성채널", client: "Chrome 합성", createdAt: FIXED_NOW - 7_200_000, lastSeenAt: FIXED_NOW - 60_000, recovered: 0 },
    { id: "b".repeat(16), kind: "app", channelId: B2, channelName: "합성채널", client: "app/0.1.2 windows", createdAt: FIXED_NOW - 86_400_000, lastSeenAt: FIXED_NOW - 600_000, recovered: 2 },
  ],
  audit: [
    { at: FIXED_NOW - 86_400_000 * 3, actor: A1, action: "allow", target: B2 },
    { at: FIXED_NOW - 86_400_000, actor: A1, action: "revoke_session", target: B2 },
    { at: FIXED_NOW - 3_600_000, actor: A1, action: "dismiss", target: C3 },
  ],
  autoAllow: { cap: 5, today: 1, capBy: A1, capAt: FIXED_NOW - 86_400_000 * 2 },
  blocked: [{ channelId: ch("e5"), channelName: "합성 차단 채널", blockedBy: A1, blockedAt: FIXED_NOW - 86_400_000 * 5 }],
  allowlistTotal: 2,
  blockedTotal: 1,
};
const adminModel: AdminModel = { view: adminView, admins: [A1], csrf: CSRF, nav: MEMBER_NAV };

export interface PageDef {
  readonly name: string;
  readonly build: () => Response | Promise<Response>;
}

/** 갤러리가 도는 페이지(계약 §5, 위임 일곱은 구현 중 변경 106, 사이트 개편은 worker.md 구현 중 변경 114) */
export const PAGES: readonly PageDef[] = [
  { name: "landing-anon", build: () => renderLanding(config, { entry: MAC, release, notice: null }) },
  { name: "landing-unknown", build: () => renderLanding(config, { entry: UNKNOWN, release, notice: null }) },
  { name: "landing-phone", build: () => renderLanding(config, { entry: PHONE, release, notice: null }) },
  // 운영 공지와 예정된 정책 변경 안내(시행일 전, legal-change.ts)가 함께 있는 띠
  { name: "landing-notice", build: () => renderLanding(config, { entry: DESKTOP_WIN, release, notice: warnNotice, now: FIXED_NOW }) },
  { name: "download", build: () => renderDownload(config, { entry: MAC, downloads }) },
  { name: "download-split", build: () => renderDownload(config, { entry: DESKTOP_WIN, downloads: splitDownloads }) },
  { name: "me-anon", build: () => renderMe(config, { now: FIXED_NOW, nav: ANON_NAV, flash: null, member: null }) },
  { name: "me-member", build: () => renderMe(config, { now: FIXED_NOW, nav: MEMBER_NAV, flash: null, member }) },
  // 관리자가 아닌 이용자: 내 정보 지우기 절의 주 동작이 확인 판으로 가는 버튼이다(사이트 개편 4회차)
  { name: "me-user", build: () => renderMe(config, { now: FIXED_NOW, nav: { ...MEMBER_NAV, isAdmin: false }, flash: null, member }) },
  // 내 정보 지우기 확인 판(사이트 개편 4회차), 확인 값이 맞지 않아 돌아온 알림과 함께
  { name: "me-erase", build: () => renderEraseConfirm(config, { nav: MEMBER_NAV, csrf: CSRF, code: "AB12CD34", activeSessions: 2, flash: "eraseRetry" }) },
  { name: "admin", build: () => renderAdmin(config, adminModel) },
  {
    name: "admin-error",
    build: () =>
      renderAdmin(config, adminModel, {
        status: 400,
        errors: [{ fieldId: "allow-channel-id", message: COPY.badChannelId }],
        values: { channelId: "abc", note: "" },
      }),
  },
  { name: "admin-confirm", build: () => renderDisallowConfirm(config, { channelId: B2, channelName: "합성채널", activeSessions: 2, csrf: CSRF, nav: MEMBER_NAV }) },
  // 삭제 요청 처리판(채널 이름을 남기지 않는 차단, 사이트 개편 2회차)
  { name: "admin-confirm-erase", build: () => renderDisallowConfirm(config, { channelId: B2, channelName: "합성채널", activeSessions: 0, csrf: CSRF, nav: MEMBER_NAV, erase: true }) },
  { name: "done-denied", build: () => donePage(config, "denied", { kind: "web", status: "denied", channelName: "합성 거부 채널", channelId: C3, inviteOwnerName: null, denyReason: null }, null, DESKTOP_WIN) },
  { name: "done-cancelled", build: () => donePage(config, "cancelled", { kind: "web", status: "cancelled", channelName: null, channelId: null, inviteOwnerName: null, denyReason: null }, null, DESKTOP_WIN) },
  { name: "done-ok", build: () => donePage(config, "ok", null, null, DESKTOP_WIN) },
  { name: "done-failed-app", build: () => donePage(config, "failed", { kind: "app", status: "failed", channelName: null, channelId: null, inviteOwnerName: null, denyReason: null }, null, DESKTOP_WIN) },
  { name: "done-failed-kakao", build: () => donePage(config, "failed", { kind: "web", status: "failed", channelName: null, channelId: null, inviteOwnerName: null, denyReason: null }, null, KAKAO_PHONE) },
  {
    name: "done-denied-invite",
    build: () => donePage(config, "denied", { kind: "web", status: "denied", channelName: "합성 거부 채널", channelId: C3, inviteOwnerName: "합성채널", denyReason: null }, null, DESKTOP_WIN),
  },
  { name: "login-confirm", build: () => loginConfirmPage(config, FIXED_NOW) },
  // 이용약관 동의(ADR-0802, 시행 뒤 시각)
  { name: "login-confirm-terms", build: () => loginConfirmPage(config, TERMS_NOW) },
  { name: "terms-new", build: () => termsPage(config, { flowId: "f".repeat(22), channelName: "합성채널", kind: "new", inviteOwnerName: null, erase: null }, TERMS_NOW) },
  { name: "terms-first", build: () => termsPage(config, { flowId: "f".repeat(22), channelName: "합성채널", kind: "first", inviteOwnerName: null, erase: { channelId: B2, code: { code: "SYNTH8AB", validUntil: TERMS_NOW + 14 * 86_400_000 } } }, TERMS_NOW) },
  { name: "terms-again-invite", build: () => termsPage(config, { flowId: "f".repeat(22), channelName: "합성채널", kind: "again", inviteOwnerName: "합성 주인 채널", erase: null }, TERMS_NOW) },
  { name: "terms-missing", build: () => termsPage(config, { flowId: "f".repeat(22), channelName: "합성채널", kind: "new", inviteOwnerName: null, erase: null }, TERMS_NOW, { age: true, terms: false }) },
  { name: "terms-gone", build: () => termsGonePage(config) },
  { name: "outdated-app", build: () => outdatedPage(config) },
  { name: "error-404", build: () => linkGonePage(config) },
  { name: "rate-limited", build: () => rateLimitedPage(config, 90) },
  { name: "error-500", build: () => serverErrorPage(config) },
  { name: "not-found", build: () => renderNotFound(config, "/docs/nope") },
  { name: "invite-anon", build: () => renderInvite(config, { ownerName: "합성채널", token: INVITE_TOKEN, entry: KAKAO_PHONE, now: FIXED_NOW }) },
  { name: "invite-confirm", build: () => renderInviteConfirm(config, { ownerName: "합성채널", me: "합성 편집자", csrf: CSRF, token: INVITE_TOKEN, nav: MEMBER_NAV }) },
  { name: "invite-own", build: () => renderInviteOwn(config, MEMBER_NAV) },
  // 실제 핸들러와 같은 함수·같은 머리글(초대 판은 흐름 밖에서 닿는 입구라 공개 머리글, 로그인했으면 member)
  { name: "invite-gone", build: () => inviteGonePage(config, ANON_NAV) },
  { name: "invite-full", build: () => inviteFullPage(config, MEMBER_NAV) },
  { name: "delegation-done", build: () => renderDelegationDone(config, { ownerName: "합성채널", ownerChannelId: B2, me: "합성 편집자", csrf: CSRF, entry: MAC, nav: MEMBER_NAV }) },
  { name: "docs-home", build: () => renderDocsHome(config) },
  { name: "doc", build: () => renderDoc(config, pick(DOCS, (d) => d.slug === "install", "docs/install")) },
  { name: "help", build: () => renderHelp(config) },
  { name: "privacy", build: () => renderLegal(config, pick(LEGAL, (l) => l.slug === "privacy", "legal/privacy"), FIXED_NOW) },
  // 처리방침 이전 판(/privacy/<시행일>, 이슈 #338): 위치 줄 끝 두 칸(지금 판 링크 › 시행일)·예정 변경 안내 없음
  { name: "privacy-prior", build: () => renderLegal(config, pick(LEGAL_PRIOR, (l) => l.slug === "privacy" && l.effective === "2026-12-17", "legal/prior/privacy-2026-12-17"), FIXED_NOW, true) },
  { name: "terms", build: () => renderLegal(config, pick(LEGAL, (l) => l.slug === "terms", "legal/terms")) },
  { name: "licenses", build: () => renderLicenses(config) },
];

/** 읽기 척도(main[data-scale=reading])를 쓰는 페이지: 셸 다섯 모두다(UI 셸도 읽기 척도, ADR-0037 사이트 개편 1회차) */
export const READING_PAGES: ReadonlySet<string> = new Set(PAGES.map((p) => p.name));

/**
 * 가짜 출처를 연다. /assets/*는 실제 에셋 표(스타일시트·아이콘)에서 주고, 문서 요청은 res의 본문·헤더를 그대로 준다.
 * 페이지는 ORIGIN + "/"로 연다(goto). 그 밖의 요청은 404다.
 */
export async function serve(page: Page, res: Response): Promise<void> {
  const status = res.status;
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    headers[k] = v;
  });
  const body = await res.text();
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/assets/")) {
      const a = asset(new Request(url), { params: { file: url.pathname.slice("/assets/".length) } } as unknown as Ctx);
      await route.fulfill({
        status: a.status,
        headers: Object.fromEntries(a.headers.entries()),
        body: Buffer.from(await a.arrayBuffer()),
      });
      return;
    }
    if (route.request().resourceType() === "document" && url.pathname === "/") {
      await route.fulfill({ status, headers, body });
      return;
    }
    await route.fulfill({ status: 404, body: "" });
  });
}
