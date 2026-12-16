// 내 기기 렌더러(ADR-0043, spec-ia S3). 순수 함수 renderMe를 합성 세션으로 직접 부른다(옛 랜딩 11·12번 절이 옮겨 왔다).
import { describe, expect, it } from "vitest";
import type { Config } from "../../src/config";
import { COPY } from "../../src/http/copy";
import { type MeModel, type MemberModel, renderMe } from "../../src/http/me-view";
import { mailDraftHref } from "../../src/http/pages";
import type { MySessionView } from "../../src/store/types";

const CONFIG = { authorizeUrl: "https://chzzk.example.invalid/authorize", publicOrigin: "https://worker.test" } as unknown as Config;
const CSRF = "C".repeat(43);
const dev = (id: string, o: Partial<MySessionView> = {}): MySessionView => ({ id, kind: "web", client: null, createdAt: Date.UTC(2030, 0, 1), lastSeenAt: Date.UTC(2030, 0, 1), ...o });
const member = (o: Partial<MemberModel> = {}): MemberModel => ({ csrf: CSRF, currentSessionId: "s1", expiresAt: Date.UTC(2030, 0, 1, 12), devices: [dev("s1"), dev("s2", { kind: "app", client: "app/0.2.0 macos" })], delegated: null, editors: null, allowed: true, eraseCode: null, ...o });
const anon: MeModel = { nav: { kind: "anon" }, flash: null, member: null };
const authed = (m: Partial<MemberModel> = {}, o: { channelName?: string; isAdmin?: boolean } = {}): MeModel => ({
  nav: { kind: "member", channelName: o.channelName ?? "이름", isAdmin: o.isAdmin ?? false },
  flash: null,
  member: member(m),
});
const render = async (m: MeModel): Promise<string> => renderMe(CONFIG, m).text();
const mainOf = (t: string): string => /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
const count = (t: string, re: RegExp): number => (t.match(re) ?? []).length;

describe("모양 공통", () => {
  it("늘 200, UI 셸(웹 읽기 척도, ui-shell-scale), noindex, OG 없음, h1 내 기기 하나, 머리글 [내 기기]에 aria-current", async () => {
    for (const m of [anon, authed(), authed({}, { isAdmin: true })]) {
      const res = renderMe(CONFIG, m);
      expect(res.status).toBe(200);
      expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
      const t = await res.text();
      expect(t).toContain('<main id="main" class="frame page-ui" data-scale="reading">');
      expect(t).not.toContain("og:");
      expect(count(t, /<h1[ >]/g)).toBe(1);
      expect(t).toContain(`<h1>${COPY.devicesTitle}</h1>`);
      expect(t).toContain(`<a href="/me" aria-current="page">${COPY.devicesTitle}</a>`);
    }
  });

  it("flash와 Set-Cookie 헤더는 골격이 처리한다(main 첫 자식 배너)", async () => {
    const res = renderMe(CONFIG, { ...anon, flash: "sessionGone", headers: { "Set-Cookie": "a=b" } });
    expect(res.headers.get("Set-Cookie")).toBe("a=b");
    expect(mainOf(await res.text())).toMatch(new RegExp(`^<section aria-label="${COPY.flashRegion}">`));
  });
});

describe("비로그인", () => {
  it("로그인 이유 → 고지 제목·다섯 줄·약관 문장 → 폼(#start) → 처리방침 링크 → loginTwice, 채움 버튼은 로그인 하나(lg)", async () => {
    const t = await render(anon);
    const c = COPY.landing.consent;
    const order = [COPY.meLead, COPY.consentTitle, c.collect, c.use, c.exclude, c.revokeHere, 'href="/terms"', 'action="/auth/web/start"', '<p class="meta"><a href="/privacy">', COPY.loginTwice].map((s) => t.indexOf(s));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(t).toContain('<div id="start" class="cta">');
    expect(t).toContain(`<button type="submit" class="btn btn-primary btn-lg">${COPY.loginWithChzzk}</button>`);
    expect(count(t, /btn-primary/g)).toBe(1);
    expect(t).not.toContain('name="csrf"');
    expect(t).not.toContain('id="devices"');
    expect(t).not.toContain("/auth/web/logout");
    expect(t).not.toContain("site-user");
  });
});

describe("로그인: 내 기기와 로그아웃", () => {
  it("요약 줄은 로그인한 채널 이름(이스케이프됨)", async () => {
    const t = await render(authed({}, { channelName: "<b>x</b>" }));
    expect(t).toContain(`<p class="lead">${COPY.signedInAs("&lt;b&gt;x&lt;/b&gt;")}</p>`.replace("&amp;", "&"));
    expect(t).not.toContain("<b>x");
  });

  it("요약 줄 둘째: 이 브라우저의 로그인이 끝나는 시각(한국 시간)", async () => {
    const t = await render(authed());
    expect(t).toContain(`<p class="meta">${COPY.webSessionEnds("2030. 1. 1. 오후 9:00")}</p>`);
  });

  it("현재 세션 행에만 이 브라우저 글자 배지, 행머리는 사람이 읽는 기기 이름(spec-ia §7.3)", async () => {
    const t = await render(authed());
    const table = t.slice(t.indexOf('aria-labelledby="devices-caption"'));
    expect(table.split(`<span class="badge">${COPY.thisBrowser}</span>`)).toHaveLength(2);
    expect(t).toContain(`<th scope="row" role="rowheader">${COPY.webDevice} <span class="badge">${COPY.thisBrowser}</span><br><span class="meta">${COPY.sessionNoLabel} <span class="mono">s1</span></span></th>`);
    expect(t).toContain(`<th scope="row" role="rowheader">${COPY.appDevice("0.2.0", "macOS")}<br><span class="meta">${COPY.sessionNoLabel} <span class="mono">s2</span></span></th>`);
  });

  it("끊으면 생기는 일(보존 일수는 REVOKED_KEEP_MS)이 표 앞에 있다", async () => {
    const t = await render(authed());
    const effect = t.indexOf(COPY.revokeEffect(30));
    expect(effect).toBeGreaterThan(t.indexOf(COPY.devicesLead));
    expect(effect).toBeLessThan(t.indexOf('aria-labelledby="devices-caption"'));
  });

  it("표: caption에 tableTimeNote, 마지막 열 머리는 숨김 colAction, 시각은 D49 형식(.num), 끊기는 .btn", async () => {
    const t = await render(authed());
    const table = t.slice(t.indexOf('aria-labelledby="devices-caption"'));
    expect(table).toContain(`<caption id="devices-caption"><span class="sr-only">${COPY.devicesListTitle}. </span><span class="caption-note">${COPY.tableTimeNote}</span></caption>`);
    expect(table).toContain(`<th scope="col" role="columnheader" class="cell-action"><span class="sr-only">${COPY.colAction}</span></th>`);
    expect(table).toContain(`<td role="cell" data-label="${COPY.colCreated}"><span class="when num">2030. 1. 1.</span> <span class="when num">오전 9:00</span></td>`);
    // 같은 [끊기]가 행마다 있으므로 접근 이름이 행의 기기 이름과 로그인 번호(세션 앞 6자)를 품는다(WCAG 2.4.6, 같은 분에 연 같은 기기도 구별된다)
    expect(table).toContain(`<button type="submit" class="btn" aria-label="${COPY.revokeA11y(`${COPY.webDevice}(${COPY.thisBrowser})`, "s1")}">${COPY.revoke}</button>`);
    expect(table).toContain(`aria-label="${COPY.revokeA11y(COPY.appDevice("0.2.0", "macOS"), "s2")}"`);
    // 로그인 번호는 기기 칸 둘째 줄에도 보인다(관리 화면과 같은 이름표)
    expect(table).toContain(`<br><span class="meta">${COPY.sessionNoLabel} <span class="mono">s1</span></span>`);
    // 버튼 이름은 행마다 하나씩이다
    const names = [...table.matchAll(/aria-label="(끊기:[^"]*)"/g)].map((m) => m[1]);
    expect(new Set(names).size).toBe(names.length);
    expect(table).toContain('action="/me/sessions/s1/revoke"');
    expect(table).toContain('action="/me/sessions/s2/revoke"');
    expect(table).not.toContain("KST");
  });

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

  it("관리 링크는 머리글이 아니라 본문의 관리자 줄이 맡는다(ADR-0041·0043)", async () => {
    const t = await render(authed({}, { isAdmin: true }));
    expect(count(t, /href="\/admin"/g)).toBe(1);
    expect(mainOf(t)).toContain(`<h2 id="admin">${COPY.adminLink}</h2><ul class="status-links"><li><a href="/admin">${COPY.adminScreen}</a></li></ul>`);
    expect(await render(authed())).not.toContain('href="/admin"');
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
  const E = COPY.meEditors;
  it("모르면(null, 옛 DO) 절을 그리지 않는다", async () => {
    expect(await render(authed())).not.toContain('id="editors"');
  });

  it("맡은 채널이 없으면 안내 문장, 내 채널 편집자 수와 관리 위치(앱), 편집자 문서", async () => {
    const t = await render(authed({ delegated: [], editors: 0 }));
    const sec = t.slice(t.indexOf('<section aria-labelledby="editors">'));
    expect(sec).toContain(`<h2 id="editors">${E.title}</h2><h3>${E.delegatedTitle}</h3><p>${E.noneDelegated}</p><h3>${E.mineTitle}</h3><p>${E.mine(0)}</p><p><a href="/docs/editors">${COPY.editorsDoc}</a></p>`);
  });

  it("맡은 채널마다 이름(없으면 채널 ID)·맡은 날·[편집자 그만두기](접근 이름에 채널), 이름은 이스케이프", async () => {
    const owner = "b2".padStart(32, "0");
    const other = "c3".padStart(32, "0");
    const t = await render(authed({ delegated: [{ channelId: owner, channelName: "<i>주인</i>", since: Date.UTC(2030, 0, 1) }, { channelId: other, channelName: "", since: Date.UTC(2030, 0, 2) }], editors: 2 }));
    // 맡은 채널은 로그인한 기기와 같은 표(행 머리 이름 · 편집자가 된 시각 · 동작)
    expect(t).toContain(`<th scope="row" role="rowheader">&lt;i&gt;주인&lt;/i&gt;</th>`);
    expect(t).toContain(`<th scope="row" role="rowheader">${other}</th>`);
    expect(t).toContain(`<span class="sr-only">${E.delegatedTitle}. </span><span class="caption-note">${COPY.tableTimeNote}</span>`);
    expect(t).toContain(`<input type="hidden" name="owner" value="${owner}">`);
    expect(t).toContain(`aria-label="${E.leaveA11y("&lt;i&gt;주인&lt;/i&gt;")}">${COPY.leaveDelegation}</button>`);
    expect(t).toContain(`aria-label="${E.leaveA11y(other)}"`);
    expect(t).toContain(E.mine(2));
    expect(t).not.toContain("<i>주인");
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

