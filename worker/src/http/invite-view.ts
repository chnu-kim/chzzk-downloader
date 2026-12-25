// 편집자 초대·완료 페이지 렌더러(docs/design/features/delegation.md §5, worker.md 구현 중 변경 106, spec-ia S15·S16·§7.4).
// 순수 함수: 모든 값은 태그드 템플릿을 거쳐 이스케이프된다(주인·편집자 이름은 공격자가 정한 문자열이다).
// 이 모듈은 라우터·저장소 클래스·핸들러 파일을 값으로 가져오지 않는다(design-worker가 Node에서 부른다, 계약 §2.1).
// 동작은 폼과 링크뿐이다(스크립트 없음, D52). 채움 버튼은 비로그인 1 · 확인 1 · 자기 초대 0 · 완료 0이다. 모두 상태 셸 판 하나(ADR-0046)다.
import type { Config } from "../config";
import type { EntryContext } from "../core/entry";
import { html } from "../core/html";
import { INVITE_TTL_MS } from "../store/delegation";
import { COPY } from "./copy";
import { htmlPage, type Nav } from "./layout";
import { consentAfter, consentBlock, NEXT, noticePage, statusCard, statusTitle } from "./pages";
import { csrfInput, linkButton, notice, postButton } from "./ui";

const DAY_MS = 86_400_000;

/**
 * 쓸 수 없는 초대 주소(404, 없음·만료·사용됨·형식 밖을 가르지 않는다, delegation.md §11). 핸들러(GET·POST start)와 design-worker 갤러리가
 * 같은 함수를 부른다(사이트 개편 5회차 gallery-diverges-from-real: 갤러리 판이 실제 판의 다음 할 일·머리글을 빠뜨렸다)
 */
export const inviteGonePage = (config: Config, nav: Nav): Response =>
  noticePage(config, 404, COPY.invite.gone.title, COPY.invite.gone.body, { nav, next: COPY.invite.gone.next, links: [NEXT.me, NEXT.editors] });

/** 더 맡을 수 없음(409). 핸들러와 갤러리가 같이 쓴다 */
export const inviteFullPage = (config: Config, nav: Nav): Response => noticePage(config, 409, COPY.invite.full.title, COPY.invite.full.body, { nav, links: [NEXT.editors] });

/**
 * 비로그인: 무엇을 맡기는지 → 편집자가 되면(할 수 있는 것·없는 것) → 유효 기간 → 고지 네 줄 → [치지직으로 로그인] 하나 → 다른 계정 길.
 * 로그인이 곧 수락이다(delegation.md §5.1). 머리글에 [로그인] 링크를 두지 않는다(nav auth): 이 페이지의 버튼이 로그인이다.
 * 카카오톡 안이면 로그인 전에 기본 브라우저 안내를 미리 보인다(막지 않는다, spec-ia §7.2)
 */
export function renderInvite(config: Config, m: { ownerName: string; token: string; entry: EntryContext; now: number }): Response {
  const owner = m.ownerName;
  const sc = COPY.invite.scope;
  const inApp = m.entry.inApp === "kakao" ? notice({ tone: "info", body: COPY.inAppHint, role: "none" }) : "";
  const body = html`<p>${COPY.invite.body}</p><h2>${COPY.invite.scopeTitle}</h2><ul><li>${sc.can}</li><li>${sc.live}</li><li>${sc.revoke}</li></ul><p>${COPY.invite.validity(Math.round(INVITE_TTL_MS / DAY_MS))}</p>${consentBlock(m.now, COPY.invite.consent.use(owner))}`;
  const actions = html`<form method="post" action="/invite/${m.token}/start"><button type="submit" class="btn btn-primary btn-lg">${COPY.loginWithChzzk}</button></form>`;
  // 버튼 뒤: 다른 계정 길 한 줄 → (카카오톡 안이면) 기본 브라우저 안내(spec-design S15 순서)
  const after = html`${consentAfter()}<p>${COPY.invite.otherAccount}</p>${inApp}`;
  // 초대받은 사람은 아직 앱이 없을 수 있다: 설치 파일을 첫 링크로 둔다
  const card = statusCard({ head: html`<h1>${COPY.invite.title(owner)}</h1>`, body, actions, after, links: [NEXT.install, NEXT.editors] });
  return htmlPage(config, 200, COPY.invite.title(owner), card, { shell: "status", nav: { kind: "anon" } });
}

/** 이미 로그인한 브라우저의 확인: 초대 내용 표(맡기는 채널 / 내 채널) → [편집자 되기] 한 번 + [취소](처음으로) */
export function renderInviteConfirm(config: Config, m: { ownerName: string; me: string; csrf: string; token: string; nav: Nav }): Response {
  const owner = m.ownerName;
  const c = COPY.invite.confirm;
  // 이름–값 두 쌍은 표 대신 요약 목록(휴대폰에서 칸이 잘리지 않는다, K7)
  const table = html`<dl class="summary"><dt>${c.owner}</dt><dd>${owner}</dd><dt>${COPY.myChannel}</dt><dd>${m.me}</dd></dl>`;
  const body = html`${table}<p>${c.body(owner)}</p><p>${c.body2(owner)}</p>`;
  const actions = html`<form method="post" action="/invite/${m.token}/accept">${csrfInput(m.csrf)}<button type="submit" class="btn btn-primary btn-lg">${COPY.invite.accept}</button></form>${linkButton("/", COPY.cancel, { lg: true })}`;
  return htmlPage(config, 200, c.title(owner), statusCard({ head: html`<h1>${c.title(owner)}</h1>`, body, actions, links: [NEXT.editors], home: false }), {
    shell: "status",
    nav: m.nav,
    // 머리글 ‘내 기기’ 구역 표시(layout sectionOf: /invite는 내 기기 아래, 사이트 개편 5회차). 주소의 토큰은 싣지 않는다
    path: "/invite",
  });
}

/** 자기 초대: 정보 제목 + 왜 + 편집자 문서. 채움 버튼 없음 */
export function renderInviteOwn(config: Config, nav: Nav): Response {
  const head = statusTitle("info", "muted", COPY.invite.own.title);
  return htmlPage(config, 200, COPY.invite.own.title, statusCard({ head, body: html`<p>${COPY.invite.own.body}</p>`, links: [NEXT.editors] }), { shell: "status", nav, path: "/invite" });
}

/**
 * 편집자 완료(S16): 결과 → 다음 할 일 ol 셋(앱이 없으면 설치 → 앱 열기 → [다시 불러오기]) → (휴대폰·카카오톡) 컴퓨터에서 하라는 줄 → 내 기기 · 편집자 문서
 * → 다른 계정 길과 [편집자 그만두기](테두리, 보조 영역: 되돌리기 동작이 다음 할 일보다 먼저 눈에 띄지 않게 판 아래쪽에 둔다, D54)
 */
export function renderDelegationDone(
  config: Config,
  m: { ownerName: string; ownerChannelId: string; me: string; csrf: string; entry: EntryContext; nav: Nav },
): Response {
  const owner = m.ownerName;
  const d = COPY.inviteDone;
  const desktop = m.entry.kind === "phone" || m.entry.inApp !== null ? html`<p>${d.desktop}</p>` : "";
  const leave = postButton("/me/delegations/leave", m.csrf, COPY.leaveDelegation, { fields: { owner: m.ownerChannelId } });
  const install = html`<li>${d.install} <a href="/download">${COPY.getInstaller}</a></li>`;
  const body = html`<dl class="summary"><dt>${COPY.myChannel}</dt><dd>${m.me}</dd></dl><p>${d.body(owner)}</p><ol class="steps">${install}<li>${d.open(owner)}</li><li>${d.refresh}</li></ol>${desktop}`;
  const after = html`<div class="status-aside"><p>${d.otherAccount}</p><div class="actions">${leave}</div></div>`;
  return htmlPage(
    config,
    200,
    d.title(owner),
    statusCard({ head: statusTitle("circle-check", "muted", d.title(owner)), body, links: [NEXT.me, NEXT.editors], tail: after }),
    // 주소 그대로(/me/delegations/done/…): 머리글 ‘내 기기’ 구역 표시
    { shell: "status", nav: m.nav, path: `/me/delegations/done/${m.ownerChannelId}` },
  );
}
