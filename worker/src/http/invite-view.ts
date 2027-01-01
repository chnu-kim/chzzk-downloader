// 편집자 초대·완료 페이지 렌더러(docs/design/features/delegation.md §5, worker.md 구현 중 변경 106, spec-ia S15·S16·§7.4).
// 순수 함수: 모든 값은 태그드 템플릿을 거쳐 이스케이프된다(주인·편집자 이름은 공격자가 정한 문자열이다).
// 이 모듈은 라우터·저장소 클래스·핸들러 파일을 값으로 가져오지 않는다(design-worker가 Node에서 부른다, 계약 §2.1).
// 동작은 폼과 링크뿐이다(스크립트 없음, D52). 모두 로그인 화면과 같은 좁은 판 하나(ADR-0901·1001)이고, 채움 버튼은 판마다 많아야 하나다.
import type { Config } from "../config";
import { appChannelLink, canOpenApp } from "../core/app-link";
import type { EntryContext } from "../core/entry";
import { html, type SafeHtml } from "../core/html";
import { COPY } from "./copy";
import { htmlPage, type Nav } from "./layout";
import { loginTerms, privacyLink, statusCard } from "./pages";
import { csrfInput, linkButton, notice } from "./ui";

/**
 * 쓸 수 없는 초대 주소(404, 없음·만료·사용됨·형식 밖을 가르지 않는다, delegation.md §11). 핸들러(GET·POST start)와 design-worker 갤러리가
 * 같은 함수를 부른다(사이트 개편 5회차 gallery-diverges-from-real: 갤러리 판이 실제 판의 다음 할 일·머리글을 빠뜨렸다)
 */
export const inviteGonePage = (config: Config, nav: Nav): Response => closedPage(config, 404, nav, COPY.invite.gone);

/** 더 맡을 수 없음(409). 핸들러와 갤러리가 같이 쓴다 */
export const inviteFullPage = (config: Config, nav: Nav): Response => closedPage(config, 409, nav, COPY.invite.full);

/** 자기 초대(200): 왜 안 되는지 한 줄. 머리글 ‘내 계정’ 구역 표시 */
export const renderInviteOwn = (config: Config, nav: Nav): Response => closedPage(config, 200, nav, COPY.invite.own, "/invite");

/** ‘채널’ 채널의 + 뒷말. 뒷말은 한 덩어리로 줄이 바뀐다 */
function channelTitle(title: string): SafeHtml {
  const at = title.lastIndexOf(" ", title.lastIndexOf("편집자")) + 1;
  return html`<h1>${title.slice(0, at)}<span class="title-tail">${title.slice(at)}</span></h1>`;
}

/** 이 주소로는 편집자가 될 수 없다: 제목 → 이유 한 문단 → [내 계정] */
function closedPage(config: Config, status: number, nav: Nav, c: { readonly title: string; readonly body: string }, path?: string): Response {
  const card = statusCard({ head: html`<h1>${c.title}</h1>`, body: html`<p class="auth-lead">${c.body}</p>`, actions: linkButton("/me", COPY.accountTitle, { lg: true }), home: false, auth: true });
  return htmlPage(config, status, c.title, card, { shell: "status", nav, ...(path === undefined ? {} : { path }) });
}

/**
 * 비로그인: 편집자가 되면 할 수 있는 일 한 문장 → 약관 한 줄(시행 전) → [치지직으로 로그인] → 처리방침 링크. 로그인해도 바로 편집자가 되지 않고
 * 아래 확인 화면으로 돌아온다(ADR-1001). 카카오톡 안이면 로그인 전에 기본 브라우저 안내를 미리 보인다(막지 않는다, spec-ia §7.2)
 */
export function renderInvite(config: Config, m: { ownerName: string; token: string; entry: EntryContext; now: number }): Response {
  const title = COPY.invite.title(m.ownerName);
  const inApp = m.entry.inApp === "kakao" ? notice({ tone: "info", body: COPY.inAppHint, role: "none" }) : "";
  const body = html`<p class="auth-lead">${COPY.invite.body}</p>${loginTerms(m.now)}`;
  const actions = html`<form method="post" action="/invite/${m.token}/start"><button type="submit" class="btn btn-primary btn-lg">${COPY.loginWithChzzk}</button></form>`;
  const card = statusCard({ head: channelTitle(title), body, actions, after: html`${privacyLink()}${inApp}`, home: false, auth: true });
  return htmlPage(config, 200, title, card, { shell: "status", nav: { kind: "anon" } });
}

/** 로그인한 브라우저의 확인: 초대 내용(맡기는 채널 / 내 채널) → [편집자 되기] 한 번 + [취소](처음으로) → 다른 계정 길 */
export function renderInviteConfirm(config: Config, m: { ownerName: string; me: string; csrf: string; token: string; nav: Nav }): Response {
  const owner = m.ownerName;
  const c = COPY.invite.confirm;
  // 이름–값 두 쌍은 표 대신 요약 목록(휴대폰에서 칸이 잘리지 않는다, K7)
  const body = html`<dl class="summary"><dt>${c.owner}</dt><dd>${owner}</dd><dt>${COPY.myChannel}</dt><dd>${m.me}</dd></dl><p class="auth-note">${c.body(owner)}</p>`;
  const actions = html`<form method="post" action="/invite/${m.token}/accept">${csrfInput(m.csrf)}<button type="submit" class="btn btn-primary btn-lg">${COPY.invite.accept}</button></form>${linkButton("/", COPY.cancel, { lg: true })}`;
  const card = statusCard({ head: channelTitle(c.title(owner)), body, actions, after: html`<p class="meta auth-note">${c.otherAccount}</p>`, home: false, auth: true });
  // 머리글 ‘내 계정’ 구역 표시(layout sectionOf: /invite는 내 계정 아래, 사이트 개편 5회차). 주소의 토큰은 싣지 않는다
  return htmlPage(config, 200, c.title(owner), card, { shell: "status", nav: m.nav, path: "/invite" });
}

/**
 * 편집자 완료(S16): 결과 한 문장 → [VOD 클립 다운로더로 열기] → 앱이 없으면 설치 파일. 브라우저는 앱이 없을 때 알려 주지 않을 수 있어
 * 설치 줄을 늘 보인다. 앱을 열 수 없는 기기에서는 단추 대신 컴퓨터에서 하라는 줄이다. 그만두기는 내 계정에 있다(ADR-1001)
 */
export function renderDelegationDone(config: Config, m: { ownerName: string; ownerChannelId: string; entry: EntryContext; nav: Nav }): Response {
  const owner = m.ownerName;
  const d = COPY.inviteDone;
  const open = canOpenApp(m.entry);
  const body = html`<p class="auth-lead">${d.body(owner)}</p>${open ? "" : html`<p class="auth-lead">${d.desktop(owner)}</p>`}`;
  const next = open
    ? { actions: linkButton(appChannelLink(m.ownerChannelId), COPY.openApp, { primary: true, lg: true }), after: html`<p class="meta">${d.noApp} <a href="/download">${COPY.getInstaller}</a></p>` }
    : {};
  return htmlPage(config, 200, d.title(owner), statusCard({ head: channelTitle(d.title(owner)), body, ...next, home: false, auth: true }), {
    // 주소 그대로(/me/delegations/done/…): 머리글 ‘내 계정’ 구역 표시
    shell: "status",
    nav: m.nav,
    path: `/me/delegations/done/${m.ownerChannelId}`,
  });
}
