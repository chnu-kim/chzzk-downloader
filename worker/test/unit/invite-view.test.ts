// 초대·완료 페이지 렌더러(delegation.md §5, worker.md 구현 중 변경 106). 순수 함수라 Response 본문 문자열로 비교한다.
import { describe, expect, it } from "vitest";
import type { Config } from "../../src/config";
import type { EntryContext } from "../../src/core/entry";
import { COPY } from "../../src/http/copy";
import { inviteFullPage, inviteGonePage, renderDelegationDone, renderInvite, renderInviteConfirm, renderInviteOwn } from "../../src/http/invite-view";

const CONFIG = { authorizeUrl: "https://chzzk.example.invalid/authorize", publicOrigin: "https://worker.test" } as unknown as Config;
const CSRF = "C".repeat(43);
const TOKEN = "cdi_" + "A".repeat(43);
const B2 = "0".repeat(30) + "b2";
const NAV = { kind: "member", channelName: "합성 편집자", isAdmin: false } as const;
const MAC: EntryContext = { kind: "desktop", os: "mac", inApp: null };
const PHONE: EntryContext = { kind: "phone", os: null, inApp: null };
const KAKAO: EntryContext = { kind: "phone", os: null, inApp: "kakao" };
/** 이용약관 동의 화면 시행일(2026-12-30) 전 */
const BEFORE = Date.UTC(2026, 11, 28);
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
  it("좁은 판: 제목 → 한 문장 → 약관 한 줄(시행 전) → [치지직으로 로그인](채움 lg) 하나 → 처리방침. 다른 링크는 없다", async () => {
    const res = renderInvite(CONFIG, { ownerName: "합성주인", token: TOKEN, entry: MAC, now: BEFORE });
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const t = await res.text();
    noActive(t);
    expect(h1Of(t)).toBe(COPY.invite.title("합성주인"));
    expect(titleOf(t)).toBe(`${COPY.invite.title("합성주인")} · ${COPY.siteName}`);
    const m = mainOf(t);
    expect(m).toContain("auth-card");
    let at = -1;
    for (const line of [COPY.invite.body, 'href="/terms"', `>${COPY.loginWithChzzk}</button>`, '<p class="meta privacy-link"><a href="/privacy">']) {
      const i = m.indexOf(line);
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    expect(count(m, /<form /g)).toBe(1);
    expect(m).toContain(`<form method="post" action="/invite/${TOKEN}/start"><button type="submit" class="btn btn-primary btn-lg">`);
    expect(primary(t)).toBe(1);
    expect(count(m, /<a /g)).toBe(2);
    expect(m).not.toContain(COPY.inAppHint);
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

  it("제목·초대 내용 요약 dl(맡기는 채널·내 채널)·목록에 보인다는 줄·[편집자 되기](채움 lg) 하나 + [취소](처음으로, 테두리 lg)·csrf·다른 계정 길", async () => {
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
    expect(m).toContain(COPY.invite.confirm.otherAccount);
    expect(count(m, /<form /g)).toBe(1);
    expect(m).toContain(`action="/invite/${TOKEN}/accept"`);
    expect(m).toContain(`name="csrf" value="${CSRF}"`);
    expect(primary(t)).toBe(1);
    expect(m).toContain(COPY.invite.accept);
    expect(m).toContain(`<a class="btn btn-lg" href="/">${COPY.cancel}</a>`);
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

describe("쓸 수 없는 초대·한도·자기 초대", () => {
  it.each([
    ["gone", () => inviteGonePage(CONFIG, { kind: "anon" }), 404, COPY.invite.gone],
    ["full", () => inviteFullPage(CONFIG, NAV), 409, COPY.invite.full],
    ["own", () => renderInviteOwn(CONFIG, NAV), 200, COPY.invite.own],
  ] as const)("%s: 좁은 판에 제목·이유 한 문단·[내 계정], 폼과 채움 버튼 없음", async (_n, page, status, c) => {
    const res = page();
    expect(res.status).toBe(status);
    const t = await res.text();
    noActive(t);
    expect(h1Of(t)).toBe(c.title);
    const m = mainOf(t);
    expect(m).toContain(`<p class="auth-lead">${c.body}</p><div class="actions"><a class="btn btn-lg" href="/me">${COPY.accountTitle}</a></div>`);
    expect(count(m, /<form /g)).toBe(0);
    expect(primary(t)).toBe(0);
    expect(titleOf(t).includes(COPY.errorTitlePrefix)).toBe(status !== 200);
  });
});

describe("renderDelegationDone", () => {
  const render = (entry: EntryContext, o: Partial<Parameters<typeof renderDelegationDone>[1]> = {}) =>
    renderDelegationDone(CONFIG, { ownerName: "합성주인", ownerChannelId: B2, entry, nav: NAV, ...o });

  it.each(["windows", "mac", "linux"] as const)("%s: 결과 한 문장 → [VOD 클립 다운로더로 열기](채움) → 설치 파일 줄. 그만두기 폼은 없다", async (os) => {
    const t = await render({ kind: "desktop", os, inApp: null }).text();
    noActive(t);
    expect(h1Of(t)).toBe(COPY.inviteDone.title("합성주인"));
    const m = mainOf(t);
    expect(m).toContain(
      `<p class="auth-lead">${COPY.inviteDone.body("합성주인")}</p><div class="actions"><a class="btn btn-primary btn-lg" href="vod-clip-downloader://channel/${B2}">${COPY.openApp}</a></div><p class="meta">${COPY.inviteDone.noApp} <a href="/download">${COPY.getInstaller}</a></p>`,
    );
    expect(count(m, /<form /g)).toBe(0);
    expect(m).not.toContain(COPY.inviteDone.desktop("합성주인"));
  });

  it.each<[string, EntryContext]>([
    ["휴대폰", PHONE],
    ["카카오톡", KAKAO],
    ["컴퓨터의 카카오톡", { kind: "desktop", os: "windows", inApp: "kakao" }],
    ["태블릿", { kind: "desktop", os: "other", inApp: null }],
    ["알 수 없음", { kind: "unknown", os: null, inApp: null }],
  ])("%s에서는 여는 단추 대신 컴퓨터에서 하라는 줄이다", async (_n, entry) => {
    const t = await render(entry).text();
    expect(t).toContain(COPY.inviteDone.desktop("합성주인"));
    expect(t).not.toContain("vod-clip-downloader:");
    expect(primary(t)).toBe(0);
  });

  it("이름은 이스케이프된다", async () => {
    expect(await render(MAC, { ownerName: EVIL }).text()).not.toContain("<script>alert");
  });
});
