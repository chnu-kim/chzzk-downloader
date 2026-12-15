// 내 기기(/me) 렌더러(ADR-0043, spec-ia S3). 순수 함수: 모든 출력은 HTML 태그드 템플릿을 거친다.
// 비로그인: h1 → 로그인 이유 한 문단 → 로그인 전 고지 네 줄 → 처리방침 링크 → [치지직으로 로그인](이 페이지의 유일한 채움 버튼) → loginTwice.
// 로그인: h1 → 로그인 요약 줄 → 로그인한 기기 표 → (관리자만) 관리 화면 입구 → [로그아웃](테두리).
// 웹 로그인 성공·끊기·로그아웃·초대 결과의 303은 모두 여기로 온다(flash 한 번). UI 셸, noindex.
// 이 모듈은 라우터·저장소·핸들러 파일을 값으로 가져오지 않는다(계약 §2.1).
import type { Config } from "../config";
import { html, type SafeHtml } from "../core/html";
import type { MySessionView } from "../store/types";
import { COPY } from "./copy";
import type { FlashKind } from "./flash";
import { kindLabel } from "./format";
import { htmlPage, type Nav } from "./layout";
import { dataTable, postButton, rowHead, when } from "./ui";

/** 웹 세션이 있는 사람에게만 있는 값 */
export interface MemberModel {
  readonly csrf: string;
  readonly currentSessionId: string;
  readonly devices: readonly MySessionView[];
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

function devicesSection(m: MemberModel): SafeHtml {
  const lead = html`<h2 id="devices">${COPY.devicesListTitle}</h2><p class="muted">${COPY.devicesLead}</p>`;
  if (m.devices.length === 0) return html`${lead}<p>${COPY.devicesEmpty}</p>`;
  const rows = m.devices.map(
    (s) =>
      html`<tr>${rowHead(`${kindLabel(s.kind)}${s.id === m.currentSessionId ? ` · ${COPY.thisBrowser}` : ""}`)}<td>${s.client ?? "—"}</td><td>${when(s.createdAt)}</td><td>${when(s.lastSeenAt)}</td><td>${postButton(`/me/sessions/${s.id}/revoke`, m.csrf, COPY.revoke)}</td></tr>`,
  );
  const table = dataTable({
    id: "devices-caption",
    caption: `${COPY.devicesListTitle}. ${COPY.tableTimeNote}`,
    head: [COPY.colKind, COPY.colClient, COPY.colCreated, COPY.colLastSeen],
    actions: true,
    rows,
  });
  return html`${lead}${table}`;
}

/** 비로그인: 로그인 전 고지 네 줄 → 처리방침 링크 → 폼(#start) */
function signInBlock(): SafeHtml {
  const c = COPY.landing.consent;
  return html`<p>${COPY.meLead}</p><div id="start" class="cta"><p>${c.collect}</p><p>${c.use}</p><p>${c.exclude}</p><p>${c.revoke}</p><p><a href="/privacy">${COPY.privacyTitle}</a></p><form method="post" action="/auth/web/start"><button type="submit" class="btn btn-primary">${COPY.loginWithChzzk}</button></form></div><p class="muted">${COPY.loginTwice}</p>`;
}

function memberBody(nav: Nav, m: MemberModel): SafeHtml {
  const name = nav.kind === "member" ? nav.channelName : "";
  // 관리자에게만 관리 화면 입구(머리글에는 관리 링크가 없다, ADR-0041·0043)
  const admin = nav.kind === "member" && nav.isAdmin ? html`<h2 id="admin">${COPY.adminLink}</h2><p><a href="/admin">${COPY.adminScreen}</a></p>` : "";
  // 로그아웃은 테두리 버튼 하나(로그인 상태의 채움 버튼은 0개)
  return html`<p class="lead">${COPY.signedInAs(name)}</p>${devicesSection(m)}${admin}<div class="actions">${postButton("/auth/web/logout", m.csrf, COPY.logout)}</div>`;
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
