// 내 계정(/me) 렌더러(ADR-0043, 2026-12-25 재설계). 순수 함수: 모든 출력은 HTML 태그드 템플릿을 거친다.
// 비로그인: 가운데 판 하나(제목 → 한 줄 → 로그인 전 고지 → [치지직으로 로그인]).
// 로그인(ADR-0816, 폭 680 한 열): 계정 머리(채널 · 허가 상태 · [관리 화면]·[로그아웃]) → 내 기기 상자 → 편집자 → 내 정보 지우기.
// 웹 로그인 성공·끊기·로그아웃·초대 결과의 303은 모두 여기로 온다(flash 한 번). UI 셸, noindex.
// 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(계약 §2.1. 상수 모듈의 숫자만 읽는다).
import type { Config } from "../config";
import { html, type SafeHtml } from "../core/html";
import { CONSTS } from "./markup";
import { HELP } from "./help.generated";
import type { DelegatedChannel, EraseCode, MySessionView } from "../store/types";
import { COPY } from "./copy";
import type { FlashKind } from "./flash";
import { ago, deviceLabel, kst } from "./format";
import { icon } from "./icon";
import { appChannelLink } from "../core/app-link";
import { htmlPage, type Nav } from "./layout";
import { eraseCodeSummary, loginTerms, mailDraftAction, mailDraftHref, privacyLink, statusCard } from "./pages";
import { disclosure, linkButton, postButton } from "./ui";

/** 웹 세션이 있는 사람에게만 있는 값 */
export interface MemberModel {
  /** 지금(‘3시간 전 로그인’ 계산) */
  readonly now: number;
  /** 이 기기에서 데스크톱 앱을 열 수 있다(맡은 채널의 [앱으로 열기]) */
  readonly openApp: boolean;
  readonly csrf: string;
  readonly currentSessionId: string;
  /** 이 브라우저의 웹 로그인이 끝나는 시각(epoch ms, webCheck expiresAt) */
  readonly expiresAt: number;
  readonly devices: readonly MySessionView[];
  /** 맡은 채널(권한이 나가는 위임). null이면 옛 DO라 모른다: 편집자 절을 그리지 않는다 */
  readonly delegated: readonly DelegatedChannel[] | null;
  /** 내 채널의 편집자 수(기다리는 초대 포함). null이면 모른다 */
  readonly editors: number | null;
  /** 이 채널이 앱을 쓸 수 있는지(허가 행 또는 관리자). null이면 옛 DO라 모른다: 상태 줄을 그리지 않는다 */
  readonly allowed: boolean | null;
  /** 이 채널의 삭제 요청 확인 값(core/erase-code.ts). 웹 로그인과 떨어져 있다(로그아웃해도 기한까지 쓴다). null이면 옛 DO라 모른다 */
  readonly eraseCode: EraseCode | null;
}

export interface MeModel {
  /** anon(비로그인) 또는 member */
  readonly nav: Nav;
  /** 요청 시각(시행 중인 약관 판) */
  readonly now: number;
  /** main 첫 자식 알림(303 뒤 한 번) */
  readonly flash: FlashKind | null;
  /** Set-Cookie 등(덮지 않고 더한다) */
  readonly headers?: HeadersInit;
  /** null이면 비로그인 */
  readonly member: MemberModel | null;
}

/** 끊기 버튼의 접근 이름. 지금 이 브라우저인지와 로그인한 시각을 품는다 */
function revokeName(s: MySessionView, m: MemberModel): string {
  const name = deviceLabel(s.kind, s.client);
  return COPY.revokeA11y(s.id === m.currentSessionId ? `${name}(${COPY.thisBrowser})` : name, kst(s.createdAt));
}

/** 기기 줄(테두리 상자 안의 한 줄): 아이콘 · 이름 · 언제 로그인했는지 · [끊기]. 지금 이 브라우저는 글자 배지로 알린다 */
function deviceCard(s: MySessionView, i: number, m: MemberModel): SafeHtml {
  const name = deviceLabel(s.kind, s.client);
  const mine = s.id === m.currentSessionId ? html` <span class="badge">${COPY.thisBrowser}</span>` : "";
  // 같은 이름이 둘 이상이면 순번을 붙인다(WCAG 2.4.6: 같은 분에 로그인한 같은 기기)
  const label = revokeName(s, m);
  const same = (x: MySessionView): boolean => revokeName(x, m) === label;
  const a11y = m.devices.filter(same).length > 1 ? COPY.revokeNth(label, m.devices.slice(0, i + 1).filter(same).length) : label;
  // 이름이 같은 기기가 둘 이상이면 로그인한 시각을 그대로 보인다(‘1일 전’끼리는 어느 것을 끊는지 구별되지 않는다)
  const twin = m.devices.filter((x) => deviceLabel(x.kind, x.client) === name).length > 1;
  const seen = s.kind === "app" ? ` · ${COPY.lastSeenLine(ago(s.lastSeenAt, m.now))}` : "";
  return html`<li class="item-card"><span class="item-icon">${icon(s.kind === "app" ? "download" : "monitor")}</span><div class="item-text"><h3>${name}${mine}</h3><p class="meta">${COPY.loggedInLine(twin ? kst(s.createdAt) : ago(s.createdAt, m.now))}${seen}</p></div>${postButton(`/me/sessions/${s.id}/revoke`, m.csrf, COPY.revoke, { a11y })}</li>`;
}

/** 목록이 아닌 한 줄도 기기 목록과 같은 테두리 상자에 담는다 */
const rowBox = (row: SafeHtml): SafeHtml => html`<div class="item-cards"><div class="item-card">${row}</div></div>`;

function devicesSection(m: MemberModel): SafeHtml {
  const cards = m.devices.length === 0 ? rowBox(html`<p class="item-text meta">${COPY.devicesEmpty}</p>`) : html`<ul class="item-cards">${m.devices.map((s, i) => deviceCard(s, i, m))}</ul>`;
  return html`<section aria-labelledby="devices"><h2 id="devices">${COPY.devicesTitle}</h2>${cards}</section>`;
}

/** 편집자 절: 내가 맡은 채널 카드([앱으로 열기]·[편집자 그만두기]) → 내 채널의 편집자 수. 옛 DO라 모르거나 허가 없는 채널이면 그리지 않는다 */
function editorsSection(m: MemberModel): SafeHtml {
  if (m.delegated === null || m.editors === null || m.allowed === false) return html``;
  const c = COPY.meEditors;
  const cards = m.delegated.map((d) => {
    const name = d.channelName === "" ? d.channelId : d.channelName;
    const open = m.openApp ? linkButton(appChannelLink(d.channelId), COPY.openAppShort, { a11y: c.openA11y(name) }) : "";
    return html`<li class="item-card"><div class="item-text"><h3>${name}</h3><p class="meta">${c.delegatedTitle}</p></div>${open}${postButton("/me/delegations/leave", m.csrf, COPY.leaveDelegation, { fields: { owner: d.channelId }, a11y: c.leaveA11y(name) })}</li>`;
  });
  const mine = cards.length === 0 ? rowBox(html`<p class="item-text meta">${c.noneDelegated}</p>`) : html`<ul class="item-cards">${cards}</ul>`;
  return html`<section aria-labelledby="editors"><h2 id="editors">${c.title}</h2><p class="section-note">${c.mine(m.editors)} ${c.manage} <a href="/docs/editors">${COPY.editorsDoc}</a></p>${mine}</section>`;
}

/** 비로그인 판: 제목 → 약관 한 줄(시행 전) → 폼(#start) → 처리방침 링크. 앱 로그인 확인과 같은 좁은 판이다(ADR-0901) */
function signInBlock(now: number): SafeHtml {
  const actions = html`<form id="start" method="post" action="/auth/web/start"><button type="submit" class="btn btn-primary btn-lg">${COPY.loginWithChzzk}</button></form>`;
  return statusCard({ head: html`<h1>${COPY.accountTitle}</h1>`, body: html`${loginTerms(now)}`, actions, after: privacyLink(), home: false, auth: true });
}

/** 사용 허가 상태: 채널 이름 줄 옆의 배지(이 화면에서 가장 중요한 상태라 본문 문장이 아니라 표지로, 사이트 개편 5회차 me-account-bar-type-mix) */
function accessBadge(m: MemberModel): SafeHtml | "" {
  if (m.allowed === null) return "";
  return html`<span class="badge">${m.allowed ? COPY.meAccess.allowed : COPY.meAccess.notAllowed}</span>`;
}

/** 허가가 없으면 그 이유를 푸는 도움말 링크(보조 줄) */
function accessHelp(m: MemberModel): SafeHtml | "" {
  if (m.allowed !== false) return "";
  const t = HELP.find((h) => h.id === "login-denied")?.title;
  return t === undefined ? "" : html`<p class="meta"><a href="/help#login-denied">${COPY.helpTitle}: ${t}</a></p>`;
}

/** 내 정보 지우기(처리방침 제10조): 요청 방법 + 확인 값(웹 로그인과 무관, 기한 표시) + 지우면 생기는 일 */
function deleteSection(m: MemberModel, channelName: string, isAdmin: boolean): SafeHtml {
  const d = COPY.meDelete;
  const md = COPY.mailDraft;
  // 관리자 채널은 이 화면에서도 메일로도 지울 수 없다(차단 대상이 아니다): 그 사실 한 줄만 두고 결과 설명·확인 값·메일 버튼을 보이지 않는다(사이트 개편 5회차)
  if (isAdmin) return html`<section aria-labelledby="erase"><h2 id="erase">${d.title}</h2>${rowBox(html`<p class="item-text meta">${d.adminNote}</p>`)}</section>`;
  const code = m.eraseCode === null ? html`<p>${d.unavailable}</p>` : eraseCodeSummary(m.eraseCode);
  // 다른 길: 채널 이름과 확인 값을 채운 메일(확인 값이 없으면 채널 이름만). 메일 앱이 없을 때의 주소 줄이 함께 간다
  const href = mailDraftHref(md.eraseSubject, [[md.channelName, channelName], [d.codeLabel, m.eraseCode?.code ?? null]]);
  const mail = disclosure(d.mailTitle, html`<p>${d.mailBody}</p>${code}${mailDraftAction(md.eraseButton, href)}`);
  return html`<section aria-labelledby="erase"><h2 id="erase">${d.title}</h2>${rowBox(html`<p class="item-text meta">${d.body}</p>${linkButton("/me/erase", d.title)}`)}${mail}</section>`;
}

/**
 * GET /me/erase(상태 셸, 초대 확인과 같은 판): 지우면 생기는 일 → [내 정보 지우기](위험, 확인 값을 숨은 칸으로 싣는다) · [취소]. 관리자 차단 확인 판과 같은 모양이다
 */
export function renderEraseConfirm(
  config: Config,
  m: { readonly nav: Nav; readonly csrf: string; readonly code: string; readonly activeSessions: number; readonly flash: FlashKind | null; readonly headers?: HeadersInit },
): Response {
  const c = COPY.meErase;
  const effects = html`<h2>${c.effectsTitle}</h2><ul><li>${c.sessions(m.activeSessions)}</li><li>${c.delegations}</li><li>${COPY.confirmDisallow.eraseNames}</li><li>${c.kept(CONSTS.REVOKED_KEEP_DAYS, CONSTS.AUDIT_KEEP_DAYS)}</li><li>${c.again}</li></ul>`;
  const button = postButton("/me/erase", m.csrf, COPY.meDelete.title, { tone: "danger", lg: true, fields: { code: m.code } });
  const body = html`<div class="status-card"><h1>${c.title}</h1>${effects}<div class="actions">${button}${linkButton("/me", COPY.cancel, { lg: true })}</div></div>`;
  // 다시 온 판(eraseRetry)은 요청이 실패한 판이다: <title>에 오류 접두를 붙인다(관리 화면 오류 판과 같은 규칙, 사이트 개편 5회차)
  return htmlPage(config, 200, c.title, body, { shell: "status", nav: m.nav, path: "/me/erase", flash: m.flash, error: m.flash === "eraseRetry", ...(m.headers === undefined ? {} : { headers: m.headers }) });
}

function memberBody(nav: Nav, m: MemberModel): SafeHtml {
  const name = nav.kind === "member" ? nav.channelName : "";
  const isAdmin = nav.kind === "member" && nav.isAdmin;
  // 관리 화면 입구는 관리자에게만 있다(머리글에는 관리 링크가 없다, ADR-0041·0043)
  const admin = isAdmin ? linkButton("/admin", COPY.adminScreen, { lg: true }) : "";
  const badge = accessBadge(m);
  const account = html`<div class="account-bar"><div class="account-name"><h1>${name}</h1>${badge === "" ? "" : html`<p class="meta">${badge}</p>`}${accessHelp(m)}</div><div class="actions">${admin}${postButton("/auth/web/logout", m.csrf, COPY.logout, { lg: true })}</div></div>`;
  return html`<div class="page-narrow">${account}${devicesSection(m)}${editorsSection(m)}${deleteSection(m, name, isAdmin)}</div>`;
}

/** GET /me의 응답. 늘 200, UI 셸, noindex */
export function renderMe(config: Config, m: MeModel): Response {
  const body = m.member === null ? signInBlock(m.now) : memberBody(m.nav, m.member);
  return htmlPage(config, 200, COPY.accountTitle, body, {
    shell: m.member === null ? "status" : "ui",
    nav: m.member === null ? { kind: "anon" } : m.nav,
    path: "/me",
    flash: m.flash,
    ...(m.headers === undefined ? {} : { headers: m.headers }),
  });
}
