// 내 기기 렌더러(ADR-0043, spec-ia S3). 순수 함수 renderMe를 합성 세션으로 직접 부른다(옛 랜딩 11·12번 절이 옮겨 왔다).
import { describe, expect, it } from "vitest";
import type { Config } from "../../src/config";
import { COPY } from "../../src/http/copy";
import { type MeModel, type MemberModel, renderMe } from "../../src/http/me-view";
import { kst } from "../../src/http/format";
import { mailDraftHref } from "../../src/http/pages";
import type { MySessionView } from "../../src/store/types";

const CONFIG = { authorizeUrl: "https://chzzk.example.invalid/authorize", publicOrigin: "https://worker.test" } as unknown as Config;
const CSRF = "C".repeat(43);
const dev = (id: string, o: Partial<MySessionView> = {}): MySessionView => ({ id, kind: "web", client: null, createdAt: Date.UTC(2030, 0, 1), lastSeenAt: Date.UTC(2030, 0, 1), ...o });
const member = (o: Partial<MemberModel> = {}): MemberModel => ({ csrf: CSRF, openApp: false, currentSessionId: "s1", expiresAt: Date.UTC(2030, 0, 1, 12), devices: [dev("s1"), dev("s2", { kind: "app", client: "app/0.2.0 macos" })], delegated: null, editors: null, allowed: true, eraseCode: null, now: Date.UTC(2030, 0, 1, 3), ...o });
const anon: MeModel = { now: Date.UTC(2026, 11, 28), nav: { kind: "anon" }, flash: null, member: null };
const authed = (m: Partial<MemberModel> = {}, o: { channelName?: string; isAdmin?: boolean } = {}): MeModel => ({
  now: Date.UTC(2030, 0, 1, 3),
  nav: { kind: "member", channelName: o.channelName ?? "이름", isAdmin: o.isAdmin ?? false },
  flash: null,
  member: member(m),
});
const render = async (m: MeModel): Promise<string> => renderMe(CONFIG, m).text();
const mainOf = (t: string): string => /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
const count = (t: string, re: RegExp): number => (t.match(re) ?? []).length;

describe("모양 공통", () => {
  it("flash와 Set-Cookie 헤더는 골격이 처리한다(main 첫 자식 배너)", async () => {
    const res = renderMe(CONFIG, { ...anon, flash: "sessionGone", headers: { "Set-Cookie": "a=b" } });
    expect(res.headers.get("Set-Cookie")).toBe("a=b");
    expect(mainOf(await res.text())).toMatch(new RegExp(`^<section aria-label="${COPY.flashRegion}">`));
  });
});

describe("로그인: 내 기기와 로그아웃", () => {
  it("csrf 숨은 입력은 기기 수 + 1(로그아웃)번, 로그아웃은 테두리 버튼, 채움 버튼 0개", async () => {
    const t = await render(authed());
    expect(t.split(`<input type="hidden" name="csrf" value="${CSRF}">`)).toHaveLength(4);
    expect(t).toContain('<div class="actions"><form method="post" action="/auth/web/logout">');
    expect(t).toContain(`class="btn btn-lg">${COPY.logout}</button>`);
    expect(t).not.toContain("btn-primary");
  });

  it("기기 정보는 이스케이프된다", async () => {
    const t = await render(authed({ devices: [dev("s1", { kind: "app", client: "<script>c</script>" })] }));
    expect(t).toContain("&lt;script&gt;c&lt;/script&gt;");
    expect(t).not.toContain("<script");
  });

  it("기기가 없으면 안내 문구이고 표는 없다", async () => {
    const t = await render(authed({ devices: [] }));
    expect(t).toContain(COPY.devicesEmpty);
    expect(t).not.toContain('aria-labelledby="devices-caption"');
  });

  it("로그인 폼은 없다", async () => {
    expect(await render(authed())).not.toContain('action="/auth/web/start"');
  });

  it("머리글 로그인한 채널: 링크가 아닌 문단, 보조 기술에는 앞말", async () => {
    const t = await render(authed({}, { channelName: "<b>x</b>" }));
    expect(t).toContain(`<p class="site-user" title="&lt;b&gt;x&lt;/b&gt;"><span class="sr-only">${COPY.signedInLabel}</span>&lt;b&gt;x&lt;/b&gt;</p>`);
  });
});

describe("로그인: 편집자 절(me-no-delegation-view)", () => {
  it("모르면(null, 옛 DO) 절을 그리지 않는다", async () => {
    expect(await render(authed())).not.toContain('id="editors"');
  });

});

describe("내 정보 지우기 메일", () => {
  it("주 동작은 채널 이름과 확인 값을 채운 메일 버튼이고, 메일 앱이 없을 때의 주소 줄이 함께 있다", async () => {
    const t = await render(authed({ eraseCode: { code: "AB12CD34", validUntil: Date.UTC(2030, 0, 2) } }));
    const sec = t.slice(t.indexOf('<section aria-labelledby="erase">'));
    const href = mailDraftHref(COPY.mailDraft.eraseSubject, [[COPY.mailDraft.channelName, "이름"], [COPY.meDelete.codeLabel, "AB12CD34"]]);
    expect(sec).toContain(`<a class="btn btn-lg" href="${href.replaceAll("&", "&amp;")}">${COPY.mailDraft.eraseButton}</a>`);
    expect(sec).toContain(`${COPY.mailDraft.fallback} <a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a>`);
  });
});


describe("내 계정 화면(2026-12-25 재설계)", () => {
  it("비로그인: 제목 → 약관 한 줄 → 폼 → 처리방침 순서, 채움 버튼은 로그인 하나, noindex·OG 없음", async () => {
    const res = renderMe(CONFIG, anon);
    expect([res.status, res.headers.get("X-Robots-Tag")]).toEqual([200, "noindex"]);
    const t = await res.text();
    const order = [`<h1>${COPY.accountTitle}</h1>`, 'href="/terms"', 'action="/auth/web/start"', '<p class="meta privacy-link"><a href="/privacy">'].map((x) => t.indexOf(x));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(count(t, /btn-primary/g)).toBe(1);
    for (const no of ['name="csrf"', 'id="devices"', "/auth/web/logout", "site-user", "og:"]) expect(t).not.toContain(no);
  });

  it("로그인: h1은 채널 이름(이스케이프), 머리글 [내 계정]이 현재, 허가 배지", async () => {
    const t = await render(authed({}, { channelName: "<b>x</b>" }));
    expect(t).toContain("<h1>&lt;b&gt;x&lt;/b&gt;</h1>");
    expect(t).not.toContain("<b>x");
    expect(count(t, /<h1[ >]/g)).toBe(1);
    expect(t).toContain(`<a href="/me" aria-current="page">${COPY.accountTitle}</a>`);
    expect(mainOf(t)).toContain(`<span class="badge">${COPY.meAccess.allowed}</span>`);
  });

  it("같은 분에 로그인한 같은 기기도 끊기 버튼 이름이 서로 다르다(WCAG 2.4.6)", async () => {
    const app = { kind: "app", client: "app/0.2.0 macos" } as const;
    const t = await render(authed({ devices: [dev("s1"), dev("s2", app), dev("s3", app), dev("s4")] }));
    const names = [...t.matchAll(/action="\/me\/sessions\/[^"]+"[\s\S]*?aria-label="([^"]*)"/g)].map((m) => m[1]);
    expect(new Set(names).size).toBe(4);
    expect(names[2]).toContain("2번째");
    expect(names[0]).not.toContain("번째");
  });

  it("웹 로그인은 로그인한 때만 적는다(쓸 때마다 기록하지 않아 ‘연결’이라 말할 수 없다)", async () => {
    const t = await render(authed({ devices: [dev("s1")] }));
    expect(t).toContain(`<p class="meta">${COPY.loggedInLine("3시간 전")}</p>`);
  });

  it.each([false, true])("로그인(관리자 %s): noindex·OG 없음", async (isAdmin) => {
    const res = renderMe(CONFIG, authed({}, { isAdmin }));
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(await res.text()).not.toContain("og:");
  });

  it("기기 카드: 지금 브라우저만 배지, 상대 시각, 끊기 버튼의 접근 이름은 로그인한 때가 다르면 서로 다르다", async () => {
    const t = await render(authed({ devices: [dev("s1"), dev("s2", { kind: "app", client: "app/0.2.0 macos" }), dev("s3", { kind: "app", client: "app/0.2.0 macos", createdAt: Date.UTC(2029, 11, 30) })] }));
    expect(count(t, /<li class="item-card">/g)).toBe(3);
    expect(t.split(`<span class="badge">${COPY.thisBrowser}</span>`)).toHaveLength(2);
    // 이름이 같은 앱 둘은 로그인한 시각으로 구별되고, 하나뿐인 기기는 상대 시각이다
    const lines = [...t.matchAll(/<p class="meta">([^<]* 로그인)(?: · [^<]*)?<\/p>/g)].map((m) => m[1]);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(COPY.loggedInLine("3시간 전"));
    expect(lines[2]).toBe(COPY.loggedInLine(kst(Date.UTC(2029, 11, 30))));
    expect(lines[1]).not.toBe(lines[2]);
    const one = await render(authed({ devices: [dev("s1"), dev("s2", { kind: "app", client: "app/0.2.0 macos" })] }));
    expect(one).toContain(`<h3>${COPY.appDevice("macOS")}</h3><p class="meta">${COPY.loggedInLine("3시간 전")} · ${COPY.lastSeenLine("3시간 전")}</p>`);
    const names = [...t.matchAll(/action="\/me\/sessions\/[^"]+"[\s\S]*?aria-label="([^"]*)"/g)].map((m) => m[1]);
    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(3);
    for (const id of ["s1", "s2", "s3"]) expect(t).toContain(`action="/me/sessions/${id}/revoke"`);
  });

  it("관리 화면 버튼은 관리자에게만", async () => {
    expect(count(mainOf(await render(authed({}, { isAdmin: true }))), /href="\/admin"/g)).toBe(1);
    expect(await render(authed())).not.toContain('href="/admin"');
  });

  it("맡은 채널의 [앱으로 열기]는 앱을 열 수 있는 기기에서만 있고 그만두기 앞이다", async () => {
    const owner = "b2".padStart(32, "0");
    const delegated = [{ channelId: owner, channelName: "주인", since: Date.UTC(2030, 0, 1) }];
    const t = await render(authed({ delegated, editors: 0, openApp: true }));
    expect(t).toContain(`<a class="btn" href="vod-clip-downloader://channel/${owner}" aria-label="${COPY.meEditors.openA11y("주인")}">${COPY.openAppShort}</a><form`);
    expect(await render(authed({ delegated, editors: 0 }))).not.toContain("vod-clip-downloader:");
  });

  it("편집자: 맡은 채널마다 카드(이름이 없으면 채널 ID, 이스케이프), 없으면 안내 문장", async () => {
    const E = COPY.meEditors;
    const owner = "b2".padStart(32, "0");
    const other = "c3".padStart(32, "0");
    const t = await render(authed({ delegated: [{ channelId: owner, channelName: "<i>주인</i>", since: Date.UTC(2030, 0, 1) }, { channelId: other, channelName: "", since: Date.UTC(2030, 0, 2) }], editors: 2 }));
    expect(t).toContain("<h3>&lt;i&gt;주인&lt;/i&gt;</h3>");
    expect(t).toContain(`<h3>${other}</h3>`);
    expect(t).not.toContain("<i>주인");
    expect(t).toContain(`<input type="hidden" name="owner" value="${owner}">`);
    expect(t).toContain(`aria-label="${E.leaveA11y(other)}"`);
    expect(t).toContain(E.mine(2));
    const none = await render(authed({ delegated: [], editors: 0 }));
    expect(none).toContain(`<p class="item-text meta">${E.noneDelegated}</p>`);
    expect(none).toContain('<a href="/docs/editors">');
  });
});
