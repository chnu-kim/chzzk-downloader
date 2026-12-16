// 내 기기(/me) 렌더러(ADR-0043, spec-ia S3·§7.3). 순수 함수: 모든 출력은 HTML 태그드 템플릿을 거친다.
// 비로그인: h1 → 로그인 이유 한 문단 → 로그인 전 고지 네 줄(ul) + 처리방침 링크 → [치지직으로 로그인](이 페이지의 유일한 채움 버튼, lg) → loginTwice.
// 로그인: h1 → 요약 줄(로그인한 채널 · 이 브라우저의 로그인이 끝나는 시각) → 로그인한 기기(끊으면 생기는 일 → 표) → 편집자(맡은 채널·내 편집자 수, spec-ia S3 4번)
//        → (관리자만) 관리 화면 입구 → [로그아웃](테두리 lg).
// 웹 로그인 성공·끊기·로그아웃·초대 결과의 303은 모두 여기로 온다(flash 한 번). UI 셸, noindex.
// 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(계약 §2.1. 상수 모듈의 숫자만 읽는다).
import type { Config } from "../config";
import { html, type SafeHtml } from "../core/html";
import { REVOKED_KEEP_MS } from "../store/sweep";
import type { DelegatedChannel, MySessionView } from "../store/types";
import { COPY } from "./copy";
import type { FlashKind } from "./flash";
import { deviceLabel, kst } from "./format";
import { htmlPage, type Nav } from "./layout";
import { consentBlock } from "./pages";
import { dataTable, postButton, type TableRow, when } from "./ui";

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
 * 끊기 버튼의 이름은 행 이름과 로그인한 시각을 품는다(같은 기기 이름이 여럿이어도 구별되고, 이 브라우저 행은 그렇다고 말한다)
 */
function deviceRow(s: MySessionView, m: MemberModel): TableRow {
  const name = deviceLabel(s.kind, s.client);
  const current = s.id === m.currentSessionId;
  const mine = current ? html` <span class="badge">${COPY.thisBrowser}</span>` : "";
  const a11y = COPY.revokeA11y(current ? `${name}(${COPY.thisBrowser})` : name, kst(s.createdAt));
  const revoke = postButton(`/me/sessions/${s.id}/revoke`, m.csrf, COPY.revoke, { a11y });
  return { head: html`${name}${mine}`, cells: [when(s.createdAt), when(s.lastSeenAt)], action: revoke };
}

function devicesSection(m: MemberModel): SafeHtml {
  const lead = html`<h2 id="devices">${COPY.devicesListTitle}</h2><p>${COPY.devicesLead}</p>`;
  if (m.devices.length === 0) return html`<section aria-labelledby="devices">${lead}<p>${COPY.devicesEmpty}</p></section>`;
  const table = dataTable({
    id: "devices-caption",
    caption: `${COPY.devicesListTitle}. ${COPY.tableTimeNote}`,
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
  if (m.delegated === null || m.editors === null) return html``;
  const c = COPY.meEditors;
  const mine =
    m.delegated.length === 0
      ? html`<p>${c.noneDelegated}</p>`
      : html`<ul class="delegated">${m.delegated.map(
          (d) =>
            html`<li><span class="delegated-name">${d.channelName === "" ? d.channelId : d.channelName}</span> <span class="meta">${c.since(kst(d.since))}</span>${postButton("/me/delegations/leave", m.csrf, COPY.leaveDelegation, { fields: { owner: d.channelId }, a11y: c.leaveA11y(d.channelName === "" ? d.channelId : d.channelName) })}</li>`,
        )}</ul>`;
  return html`<section aria-labelledby="editors"><h2 id="editors">${c.title}</h2><h3>${c.delegatedTitle}</h3>${mine}<h3>${c.mineTitle}</h3><p>${c.mine(m.editors)}</p><p><a href="/docs/editors">${COPY.editorsDoc}</a></p></section>`;
}

/** 비로그인: 로그인 이유 → 고지 네 줄 + 처리방침 링크 → 폼(#start) → 앱 로그인과 따로라는 사실 */
function signInBlock(): SafeHtml {
  return html`<p>${COPY.meLead}</p><div id="start" class="cta">${consentBlock()}<form method="post" action="/auth/web/start"><button type="submit" class="btn btn-primary btn-lg">${COPY.loginWithChzzk}</button></form></div><p class="muted">${COPY.loginTwice}</p>`;
}

function memberBody(nav: Nav, m: MemberModel): SafeHtml {
  const name = nav.kind === "member" ? nav.channelName : "";
  // 관리자에게만 관리 화면 입구(머리글에는 관리 링크가 없다, ADR-0041·0043)
  const admin =
    nav.kind === "member" && nav.isAdmin
      ? html`<section aria-labelledby="admin"><h2 id="admin">${COPY.adminLink}</h2><ul class="status-links"><li><a href="/admin">${COPY.adminScreen}</a></li></ul></section>`
      : "";
  // 로그아웃은 테두리 버튼 하나(로그인 상태의 채움 버튼은 0개)
  return html`<p class="lead">${COPY.signedInAs(name)}</p><p class="meta">${COPY.webSessionEnds(kst(m.expiresAt))}</p>${devicesSection(m)}${editorsSection(m)}${admin}<div class="actions">${postButton("/auth/web/logout", m.csrf, COPY.logout, { lg: true })}</div>`;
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
