// 초대·완료 페이지 렌더러(delegation.md §5, worker.md 구현 중 변경 106). 순수 함수라 Response 본문 문자열로 비교한다.
import { describe, expect, it } from "vitest";
import type { Config } from "../../src/config";
import type { EntryContext } from "../../src/core/entry";
import { COPY } from "../../src/http/copy";
import { renderDelegationDone, renderInvite, renderInviteConfirm, renderInviteOwn } from "../../src/http/invite-view";

const CONFIG = { authorizeUrl: "https://chzzk.example.invalid/authorize", publicOrigin: "https://worker.test" } as unknown as Config;
const CSRF = "C".repeat(43);
const TOKEN = "cdi_" + "A".repeat(43);
const B2 = "0".repeat(30) + "b2";
const NAV = { kind: "member", channelName: "합성 편집자", isAdmin: false } as const;
const MAC: EntryContext = { kind: "desktop", os: "mac", inApp: null };
const PHONE: EntryContext = { kind: "phone", os: null, inApp: null };
const KAKAO: EntryContext = { kind: "phone", os: null, inApp: "kakao" };
/** 이용약관 동의 화면 시행일(2027-02-01) 전 */
const BEFORE = Date.UTC(2027, 0, 15);
const EVIL = "<script>alert(1)</script>\"'&합성";

const count = (t: string, re: RegExp): number => (t.match(re) ?? []).length;
const mainOf = (t: string): string => /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
const titleOf = (t: string): string => /<title>([^<]*)<\/title>/.exec(t)?.[1] ?? "";
const h1Of = (t: string): string => (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(t)?.[1] ?? "").replace(/<[^>]*>/g, "");
const primary = (t: string): number => count(mainOf(t), /btn btn-primary/g);

const noActive = (t: string) => {
  expect(t).not.toContain("<script");
  expect(t).not.toContain("<style");
  expect(t).not.toContain("style=");
  expect(t).not.toContain("og:");
};

describe("renderInvite(비로그인)", () => {
  it("제목 → 본문 → 편집자가 되면(셋) → 유효 기간 → 고지 네 줄·처리방침 → [치지직으로 로그인](채움 lg) 하나 → 다른 계정 길 → 편집자 문서", async () => {
    const res = renderInvite(CONFIG, { ownerName: "합성주인", token: TOKEN, entry: MAC, now: BEFORE });
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const t = await res.text();
    noActive(t);
    expect(h1Of(t)).toBe(COPY.invite.title("합성주인"));
    expect(titleOf(t)).toBe(`${COPY.invite.title("합성주인")} · ${COPY.siteName}`);
    const m = mainOf(t);
    const sc = COPY.invite.scope;
    const order = [
      COPY.invite.body,
      `<h2>${COPY.invite.scopeTitle}</h2>`,
      sc.can,
      sc.live,
      sc.revoke,
      COPY.invite.validity(7),
      COPY.landing.consent.collect,
      COPY.invite.consent.use("합성주인"),
      COPY.landing.consent.exclude,
      COPY.landing.consent.revoke,
      'href="/terms"',
      // 주 버튼은 동의 문장 바로 아래, 처리방침은 버튼 아래 보조 줄이다(app-login-primary-buried)
      `>${COPY.loginWithChzzk}</button>`,
      '<p class="meta"><a href="/privacy">',
      COPY.invite.otherAccount,
      'href="/docs/editors"',
    ];
    let at = -1;
    for (const line of order) {
      const i = m.indexOf(line);
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    expect(m).toContain(`href="/privacy"`);
    expect(count(m, /<form /g)).toBe(1);
    expect(m).toContain(`<form method="post" action="/invite/${TOKEN}/start"><button type="submit" class="btn btn-primary btn-lg">`);
    expect(primary(t)).toBe(1);
    // 카카오톡 안이 아니면 기본 브라우저 안내가 없다
    expect(m).not.toContain(COPY.inAppHint);
    expect(m).toContain(COPY.loginWithChzzk);
    // 헤더에 [로그인] 링크가 없다(이 버튼이 로그인이다)
    expect(t).not.toContain("/#start");
    expect(m).not.toContain('name="csrf"');
  });

  it("카카오톡 안이면 로그인 전에 기본 브라우저 안내(정적 알림, 막지 않음)가 버튼 뒤에 있다", async () => {
    const t = mainOf(await renderInvite(CONFIG, { ownerName: "합성주인", token: TOKEN, entry: KAKAO, now: BEFORE }).text());
    expect(t).toContain(COPY.inAppHint);
    expect(t.indexOf(COPY.inAppHint)).toBeGreaterThan(t.indexOf(`>${COPY.loginWithChzzk}</button>`));
    expect(t).not.toContain('role="status"');
    expect(count(t, /<form /g)).toBe(1);
  });

  it("주인 이름은 이스케이프된다", async () => {
    const t = await renderInvite(CONFIG, { ownerName: EVIL, token: TOKEN, entry: MAC, now: BEFORE }).text();
    expect(t).not.toContain("<script>alert");
    expect(t).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
});

describe("renderInviteConfirm(로그인한 확인)", () => {
  const render = (o: Partial<Parameters<typeof renderInviteConfirm>[1]> = {}) => renderInviteConfirm(CONFIG, { ownerName: "합성주인", me: "합성 편집자", csrf: CSRF, token: TOKEN, nav: NAV, ...o });

  it("제목·초대 내용 요약 dl(맡기는 채널·내 채널)·본문 둘·[편집자 되기](채움 lg) 하나 + [취소](처음으로, 테두리 lg)·csrf·편집자 문서", async () => {
    const res = render();
    expect(res.status).toBe(200);
    const t = await res.text();
    noActive(t);
    expect(h1Of(t)).toBe(COPY.invite.confirm.title("합성주인"));
    const m = mainOf(t);
    expect(m).toContain(
      `<dl class="summary"><dt>${COPY.invite.confirm.owner}</dt><dd>합성주인</dd><dt>${COPY.myChannel}</dt><dd>합성 편집자</dd></dl>`,
    );
    expect(m).toContain(COPY.invite.confirm.body("합성주인"));
    expect(m).toContain(COPY.invite.confirm.body2("합성주인"));
    expect(count(m, /<form /g)).toBe(1);
    expect(m).toContain(`action="/invite/${TOKEN}/accept"`);
    expect(m).toContain(`name="csrf" value="${CSRF}"`);
    expect(primary(t)).toBe(1);
    expect(m).toContain(COPY.invite.accept);
    expect(m).toContain(`<a class="btn btn-lg" href="/">${COPY.cancel}</a>`);
    expect(m).toContain(`<a href="/docs/editors">${COPY.editorsDoc}</a>`);
    // [취소]가 처음으로 가므로 링크 묶음에 [처음으로]를 겹치지 않는다
    expect(m).not.toContain(`>${COPY.home}</a>`);
    expect(m).not.toContain('href="/privacy"');
    // 확인 제목은 명사형이다(합쇼체 웹 deck에서 해요체 의문형을 쓰지 않는다, confirm-title-haeyo)
    expect(h1Of(t)).toBe(COPY.invite.confirm.title("합성주인"));
    expect(h1Of(t).endsWith("?")).toBe(false);
  });

  it("두 이름은 이스케이프된다", async () => {
    const t = await render({ ownerName: EVIL, me: EVIL }).text();
    expect(t).not.toContain("<script>alert");
    expect(count(t, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/g)).toBeGreaterThanOrEqual(3);
  });
});

describe("renderInviteOwn", () => {
  it("info 제목 + 한 줄 + 편집자 문서·처음으로, 폼과 채움 버튼 없음", async () => {
    const t = await renderInviteOwn(CONFIG, NAV).text();
    noActive(t);
    expect(h1Of(t)).toBe(COPY.invite.own.title);
    expect(mainOf(t)).toContain(`<p>${COPY.invite.own.body}</p>`);
    expect(count(mainOf(t), /<form /g)).toBe(0);
    expect(primary(t)).toBe(0);
    expect(t).toContain("status-muted");
    expect(titleOf(t)).not.toContain(COPY.errorTitlePrefix);
    expect(mainOf(t)).toContain(`<li><a href="/docs/editors">${COPY.editorsDoc}</a></li><li><a href="/">${COPY.home}</a></li>`);
  });
});

describe("renderDelegationDone", () => {
  const render = (entry: EntryContext, o: Partial<Parameters<typeof renderDelegationDone>[1]> = {}) =>
    renderDelegationDone(CONFIG, { ownerName: "합성주인", ownerChannelId: B2, me: "합성 편집자", csrf: CSRF, entry, nav: NAV, ...o });

  it("제목·요약·본문·다음 할 일 ol 셋(설치 파일 다운로드부터)·다른 계정 길과 [편집자 그만두기]는 링크 뒤 덧붙임 칸·내 기기·편집자 문서, 채움 버튼 없음", async () => {
    const t = await render(MAC).text();
    noActive(t);
    expect(h1Of(t)).toBe(COPY.inviteDone.title("합성주인"));
    const m = mainOf(t);
    expect(m).toContain(`<dt>${COPY.myChannel}</dt><dd>합성 편집자</dd>`);
    expect(m).toContain(COPY.inviteDone.body("합성주인"));
    // 앱을 아직 설치하지 않은 편집자도 따라 할 수 있게 첫 단계가 설치 파일이다(invite-done-no-install-path)
    expect(m).toContain(`<ol class="steps"><li>${COPY.inviteDone.install} <a href="/download">${COPY.getInstaller}</a></li><li>${COPY.inviteDone.open("합성주인")}</li><li>${COPY.inviteDone.refresh}</li></ol>`);
    expect(m).toContain(COPY.inviteDone.otherAccount);
    // 다른 계정 안내는 실제로 되는 절차여야 한다: 수락한 초대는 소비되므로 같은 주소를 다시 열라고 하지 않고,
    // 이 사이트의 웹 세션과 네이버 로그인을 둘 다 끝낸 뒤 새 초대 주소를 받으라고 한다
    expect(COPY.inviteDone.otherAccount).not.toContain("주소를 다시 열어");
    expect(COPY.inviteDone.otherAccount).toContain("‘내 계정’과 네이버에서 로그아웃");
    expect(COPY.inviteDone.otherAccount).toContain("새 초대 주소");
    expect(primary(t)).toBe(0);
    expect(count(m, /<form /g)).toBe(1);
    expect(m).toContain(`action="/me/delegations/leave"`);
    expect(m).toContain(`name="owner" value="${B2}"`);
    expect(m).toContain(`name="csrf" value="${CSRF}"`);
    expect(m).not.toContain("tone-danger");
    // 되돌리는 동작은 다음 할 일보다 약하게: 링크 묶음 뒤 덧붙임 칸의 보통 크기 테두리 버튼(invite-done-leave-prominence)
    expect(m).toContain(`<div class="status-aside"><p>${COPY.inviteDone.otherAccount}</p><div class="actions"><form method="post" action="/me/delegations/leave">`);
    expect(m).toContain(`<button type="submit" class="btn">${COPY.leaveDelegation}</button>`);
    expect(m.indexOf("status-aside")).toBeGreaterThan(m.indexOf(`href="/docs/editors"`));
    expect(m).toContain(`<li><a href="/me">${COPY.accountTitle}</a></li><li><a href="/docs/editors">${COPY.editorsDoc}</a></li>`);
  });

  it("휴대폰·카카오톡 진입에서만 컴퓨터 설치 안내가 있다", async () => {
    expect(await render(MAC).text()).not.toContain(COPY.inviteDone.desktop);
    expect(await render(PHONE).text()).toContain(COPY.inviteDone.desktop);
    expect(await render(KAKAO).text()).toContain(COPY.inviteDone.desktop);
    expect(await render({ kind: "desktop", os: "windows", inApp: "kakao" }).text()).toContain(COPY.inviteDone.desktop);
  });

  it("이름은 이스케이프된다", async () => {
    const t = await render(MAC, { ownerName: EVIL, me: EVIL }).text();
    expect(t).not.toContain("<script>alert");
  });
});
