// 내 기기(/me) 렌더러(ADR-0043, spec-ia S3·§7.3). 순수 함수: 모든 출력은 HTML 태그드 템플릿을 거친다.
// 비로그인: h1 → 로그인 이유 한 문단 → 로그인 전 고지 네 줄(ul) + 처리방침 링크 → [치지직으로 로그인](이 페이지의 유일한 채움 버튼, lg) → loginTwice.
// 로그인: h1 → 계정 영역(로그인한 채널 · 끝나는 시각 · 사용 허가 상태 | [로그아웃]) → 로그인한 기기(끊으면 생기는 일 → 표)
//        → 편집자(허가된 채널만: 맡은 채널 표·내 편집자 수, spec-ia S3 4번) → (관리자만) 관리 화면 입구 → 내 정보 지우기(확인 코드).
//        [로그아웃]은 계정 전체 동작이라 마지막 절 아래가 아니라 머리의 계정 영역에 둔다(사이트 개편 2회차).
// 웹 로그인 성공·끊기·로그아웃·초대 결과의 303은 모두 여기로 온다(flash 한 번). UI 셸, noindex.
// 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(계약 §2.1. 상수 모듈의 숫자만 읽는다).
import type { Config } from "../config";
import { html, type SafeHtml } from "../core/html";
import { REVOKED_KEEP_MS } from "../store/sweep";
import { CONSTS } from "./markup";
import { HELP } from "./help.generated";
import type { DelegatedChannel, EraseCode, MySessionView } from "../store/types";
import { COPY } from "./copy";
import type { FlashKind } from "./flash";
import { deviceLabel, kst, shortSessionId } from "./format";
import { htmlPage, type Nav } from "./layout";
import { consentAfter, consentBlock, eraseCodeSummary, mailDraftAction, mailDraftHref } from "./pages";
import { dataTable, linkButton, postButton, type TableRow, when } from "./ui";

const DAY_MS = 86_400_000;

/** 웹 세션이 있는 사람에게만 있는 값 */
export interface MemberModel {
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
  /** main 첫 자식 알림(303 뒤 한 번) */
  readonly flash: FlashKind | null;
  /** Set-Cookie 등(덮지 않고 더한다) */
  readonly headers?: HeadersInit;
  /** null이면 비로그인 */
  readonly member: MemberModel | null;
}

/**
 * 기기 행 하나: 행 머리는 사람이 읽는 기기 이름(+ 지금 이 브라우저면 글자 배지, 색만으로 가르지 않는다).
 * 기기 칸 둘째 줄에 관리 화면과 같은 로그인 번호(세션 앞 6자)를 보인다: 같은 분에 연 브라우저 로그인도 눈으로 가를 수 있다(4회차).
 * 끊기 버튼의 이름은 행 이름과 로그인 번호를 품는다(이름이 겹치지 않고, 이 브라우저 행은 그렇다고 말한다)
 */
function deviceRow(s: MySessionView, m: MemberModel): TableRow {
  const name = deviceLabel(s.kind, s.client);
  const current = s.id === m.currentSessionId;
  const mine = current ? html` <span class="badge">${COPY.thisBrowser}</span>` : "";
  const sid = shortSessionId(s.id);
  const a11y = COPY.revokeA11y(current ? `${name}(${COPY.thisBrowser})` : name, sid);
  const revoke = postButton(`/me/sessions/${s.id}/revoke`, m.csrf, COPY.revoke, { a11y });
  return { head: html`${name}${mine}<br><span class="meta">${COPY.sessionNoLabel} <span class="mono">${sid}</span></span>`, cells: [when(s.createdAt), when(s.lastSeenAt)], action: revoke };
}

function devicesSection(m: MemberModel): SafeHtml {
  const lead = html`<h2 id="devices">${COPY.devicesListTitle}</h2><p>${COPY.devicesLead}</p>`;
  if (m.devices.length === 0) return html`<section aria-labelledby="devices">${lead}<p>${COPY.devicesEmpty}</p></section>`;
  const table = dataTable({
    id: "devices-caption",
    caption: COPY.devicesListTitle,
    captionHidden: true,
    note: COPY.tableTimeNote,
    head: [COPY.colDevice, COPY.colCreated, COPY.colLastSeen],
    actions: true,
    rows: m.devices.map((s) => deviceRow(s, m)),
  });
  return html`<section aria-labelledby="devices">${lead}<p class="meta">${COPY.revokeEffect(Math.round(REVOKED_KEEP_MS / DAY_MS))}</p>${table}</section>`;
}

/**
 * 편집자 절(spec-ia S3 4번): 맡은 채널(이름 · 맡은 날 · [그만두기]) → 내 채널의 편집자 수와 관리 위치(앱) → 편집자 문서.
 * 편집자를 맡기고 빼는 일은 앱에서 한다(웹은 보기와 그만두기만). 옛 DO라 모르면 절을 그리지 않는다
 */
function editorsSection(m: MemberModel): SafeHtml {
  // 허가 없는 채널에는 앱 기능(편집자)을 안내하지 않는다(맡을 수도 맡길 수도 없다)
  if (m.delegated === null || m.editors === null || m.allowed === false) return html``;
  const c = COPY.meEditors;
  // 맡은 채널은 로그인한 기기와 같은 표 모양(행 머리 채널 · 편집자가 된 시각 · [편집자 그만두기]). 휴대폰에서는 카드로 쌓인다
  const mine =
    m.delegated.length === 0
      ? html`<p>${c.noneDelegated}</p>`
      : dataTable({
          id: "delegated-caption",
          caption: c.delegatedTitle,
          captionHidden: true,
          note: COPY.tableTimeNote,
          head: [COPY.channelLabel, c.colSince],
          actions: true,
          rows: m.delegated.map((d) => {
            const name = d.channelName === "" ? d.channelId : d.channelName;
            return { head: name, cells: [when(d.since)], action: postButton("/me/delegations/leave", m.csrf, COPY.leaveDelegation, { fields: { owner: d.channelId }, a11y: c.leaveA11y(name) }) };
          }),
        });
  return html`<section aria-labelledby="editors"><h2 id="editors">${c.title}</h2><h3>${c.delegatedTitle}</h3>${mine}<h3>${c.mineTitle}</h3><p>${c.mine(m.editors)}</p><p><a href="/docs/editors">${COPY.editorsDoc}</a></p></section>`;
}

/** 비로그인: 로그인 이유 → 고지 네 줄 + 처리방침 링크 → 폼(#start) → 앱 로그인과 따로라는 사실 */
function signInBlock(): SafeHtml {
  return html`<p>${COPY.meLead}</p><div id="start" class="cta">${consentBlock(undefined, COPY.landing.consent.revokeHere)}<form method="post" action="/auth/web/start"><button type="submit" class="btn btn-primary btn-lg">${COPY.loginWithChzzk}</button></form>${consentAfter()}</div><p class="muted">${COPY.loginTwice}</p>`;
}

/** 사용 허가 상태: 채널 이름 줄 옆의 배지(이 화면에서 가장 중요한 상태라 본문 문장이 아니라 표지로, 사이트 개편 5회차 me-account-bar-type-mix) */
function accessBadge(m: MemberModel): SafeHtml | "" {
  if (m.allowed === null) return "";
  return html` <span class="badge">${m.allowed ? COPY.meAccess.allowed : COPY.meAccess.notAllowed}</span>`;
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
  if (isAdmin) return html`<section aria-labelledby="erase"><h2 id="erase">${d.title}</h2><p>${d.adminNote}</p></section>`;
  // 주 동작: 이 화면에서 바로 지우기(확인 판으로, 사이트 개편 4회차)
  const direct = html`<p>${d.body}</p><p class="actions">${linkButton("/me/erase", d.title, { lg: true })}</p>`;
  const code = m.eraseCode === null ? html`<p>${d.unavailable}</p>` : eraseCodeSummary(m.eraseCode);
  // 다른 길: 채널 이름과 확인 값을 채운 메일(확인 값이 없으면 채널 이름만). 메일 앱이 없을 때의 주소 줄이 함께 간다
  const href = mailDraftHref(md.eraseSubject, [[md.channelName, channelName], [d.codeLabel, m.eraseCode?.code ?? null]]);
  return html`<section aria-labelledby="erase"><h2 id="erase">${d.title}</h2><p>${d.effect(CONSTS.REVOKED_KEEP_DAYS, CONSTS.AUDIT_KEEP_DAYS)}</p>${direct}<p>${d.mailBody}</p>${code}${mailDraftAction(md.eraseButton, href)}</section>`;
}

/**
 * GET /me/erase(UI 셸): 지우면 생기는 일 → [내 정보 지우기](위험, 확인 값을 숨은 칸으로 싣는다) · [취소]. 관리자 차단 확인 판과 같은 모양이다
 */
export function renderEraseConfirm(
  config: Config,
  m: { readonly nav: Nav; readonly csrf: string; readonly code: string; readonly activeSessions: number; readonly flash: FlashKind | null; readonly headers?: HeadersInit },
): Response {
  const c = COPY.meErase;
  const effects = html`<h2>${c.effectsTitle}</h2><ul><li>${c.sessions(m.activeSessions)}</li><li>${c.delegations}</li><li>${COPY.confirmDisallow.eraseNames}</li><li>${c.kept(CONSTS.REVOKED_KEEP_DAYS, CONSTS.AUDIT_KEEP_DAYS)}</li><li>${c.again}</li></ul>`;
  const button = postButton("/me/erase", m.csrf, COPY.meDelete.title, { tone: "danger", lg: true, fields: { code: m.code } });
  const body = html`<h1>${c.title}</h1>${effects}<div class="actions">${button}${linkButton("/me", COPY.cancel, { lg: true })}</div>`;
  // 다시 온 판(eraseRetry)은 요청이 실패한 판이다: <title>에 오류 접두를 붙인다(관리 화면 오류 판과 같은 규칙, 사이트 개편 5회차)
  return htmlPage(config, 200, c.title, body, { shell: "ui", nav: m.nav, path: "/me/erase", flash: m.flash, error: m.flash === "eraseRetry", ...(m.headers === undefined ? {} : { headers: m.headers }) });
}

function memberBody(nav: Nav, m: MemberModel): SafeHtml {
  const name = nav.kind === "member" ? nav.channelName : "";
  // 관리자에게만 관리 화면 입구(머리글에는 관리 링크가 없다, ADR-0041·0043)
  const admin =
    nav.kind === "member" && nav.isAdmin
      ? html`<section aria-labelledby="admin"><h2 id="admin">${COPY.adminLink}</h2><ul class="status-links"><li><a href="/admin">${COPY.adminScreen}</a></li></ul></section>`
      : "";
  // 로그아웃은 테두리 버튼 하나(로그인 상태의 채움 버튼은 0개). 계정 영역 안, 채널 이름 줄 옆이다
  const account = html`<div class="account-bar"><div><p class="lead">${COPY.signedInAs(name)}${accessBadge(m)}</p><p class="meta">${COPY.webSessionEnds(kst(m.expiresAt))}</p>${accessHelp(m)}</div><div class="actions">${postButton("/auth/web/logout", m.csrf, COPY.logout, { lg: true })}</div></div>`;
  return html`${account}${devicesSection(m)}${editorsSection(m)}${admin}${deleteSection(m, name, nav.kind === "member" && nav.isAdmin)}`;
}

/** GET /me의 응답. 늘 200, UI 셸, noindex */
export function renderMe(config: Config, m: MeModel): Response {
  const body = html`<h1>${COPY.devicesTitle}</h1>${m.member === null ? signInBlock() : memberBody(m.nav, m.member)}`;
  return htmlPage(config, 200, COPY.devicesTitle, body, {
    shell: "ui",
    nav: m.member === null ? { kind: "anon" } : m.nav,
    path: "/me",
    flash: m.flash,
    ...(m.headers === undefined ? {} : { headers: m.headers }),
  });
}
