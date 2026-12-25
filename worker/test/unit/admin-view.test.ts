// 관리 화면·허가 빼기 확인 페이지 렌더러(docs/design/system/web.md §6.3·§7·§8, 계약 §2.1·§2.5). 순수 함수라 Response 본문 문자열로 비교한다.
import { describe, expect, it } from "vitest";
import type { Config } from "../../src/config";
import { renderAdmin, renderDisallowConfirm } from "../../src/http/admin-view";
import { COPY } from "../../src/http/copy";
import type { AdminView } from "../../src/store/types";

const CONFIG = { authorizeUrl: "https://chzzk.example.invalid/authorize", publicOrigin: "https://worker.test" } as unknown as Config;
const CSRF = "C".repeat(43);
const EMPTY: AdminView = { allowlist: [], denied: [], sessions: [], audit: [], autoAllow: { cap: 20, today: 0, capBy: null, capAt: null }, blocked: [], allowlistTotal: 0, blockedTotal: 0 };
const A1 = "0".repeat(30) + "a1";
const B2 = "0".repeat(30) + "b2";
const C3 = "0".repeat(30) + "c3";
const NAV = { kind: "member", channelName: "관리자", isAdmin: true } as const;

const count = (t: string, re: RegExp): number => (t.match(re) ?? []).length;
const mainOf = (t: string): string => /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
const titleOf = (t: string): string => /<title>([^<]*)<\/title>/.exec(t)?.[1] ?? "";

/** 머리글의 사이트 표지 img(에셋)를 뗀 본문. 사용자 값 이스케이프 검사가 이 img를 잡지 않게 */
const withoutMark = (t: string): string => t.replace(/<img class="site-mark" [^>]*>/, "");

const noActive = (t: string) => {
  expect(t).not.toContain("<script");
  expect(t).not.toContain("<style");
  expect(t).not.toContain("style=");
};

describe("renderAdmin", () => {
  const view: AdminView = {
    allowlist: [
      { channelId: A1, channelName: "관리자", ownerChannelId: null, note: null, addedBy: A1, addedAt: Date.UTC(2030, 0, 1), activeSessions: 1 },
      { channelId: B2, channelName: null, ownerChannelId: null, note: "<img src=x onerror=1>", addedBy: A1, addedAt: Date.UTC(2030, 0, 1), activeSessions: 0 },
    ],
    denied: [{ channelId: C3, channelName: "<i>거부</i>", firstAt: Date.UTC(2030, 0, 1), lastAt: Date.UTC(2030, 0, 2), attempts: 2, invitedBy: null, blocked: false }],
    sessions: [{ id: "sid", kind: "app", channelId: B2, channelName: "허용", client: "<x>", createdAt: 0, lastSeenAt: 0, recovered: 1 }],
    audit: [{ at: 0, actor: A1, action: "allow", target: B2 }],
    autoAllow: { cap: 20, today: 0, capBy: null, capAt: null },
    blocked: [],
    allowlistTotal: 2,
    blockedTotal: 0,
  };
  const model = { view, admins: [A1], csrf: CSRF, nav: NAV };
  const render = async (o?: Parameters<typeof renderAdmin>[2]) => renderAdmin(CONFIG, model, o).text();

  it("[허가 빼기…]는 확인 페이지로 가는 링크 버튼이고 관리자 채널 행에는 없다", async () => {
    const t = await render();
    // 행마다 같은 글자인 버튼은 접근 이름에 그 행의 채널을 붙인다(admin-table-labels-and-actions). 이름이 없으면 채널 ID
    expect(t).toContain(`<a class="btn" href="/admin/${B2}/disallow" aria-label="차단: ‘${B2}’">${COPY.disallow}</a>`);
    expect(t).not.toContain(`/admin/${A1}/disallow`);
    // 최종 POST 폼은 확인 페이지에만 있다
    expect(t).not.toContain('action="/admin/disallow"');
    expect(t).toContain(`<span class="muted">${COPY.adminsTitle}</span>`);
    expect(t).not.toContain("tone-danger");
    // 거부 기록 행의 동작 줄은 [허가] 한 줄 + 나머지 두 칸으로 쌓이는 묶음이다
    expect(t).toContain('<div class="actions actions-split">');
  });

  it("표 다섯: caption·th scope·가로 스크롤 영역(탭 정지 없음)·동작 열 머리(.sr-only)·휴대폰 카드용 data-label", async () => {
    const t = await render();
    expect(count(t, /<table class="stack" role="table" aria-labelledby="tbl-[a-z]+">/g)).toBe(5);
    expect(count(t, /<caption id="tbl-[a-z]+">/g)).toBe(5);
    expect(count(t, /<th>/g)).toBe(0);
    expect(count(t, /<div class="scroll">/g)).toBe(5);
    expect(t).not.toContain("tabindex");
    // 동작 열이 있는 표 셋(허가·거부·세션)
    expect(count(t, new RegExp(`<th scope="col" role="columnheader" class="cell-action"><span class="sr-only">${COPY.colAction}</span></th>`, "g"))).toBe(3);
    // 데이터 칸은 열 머리를 data-label로 단다(599 이하에서 카드로 쌓을 때 앞에 보인다, K7)
    expect(t).toContain(`<td role="cell" data-label="${COPY.colNote}">`);
    // 표 이름은 숨긴 caption, 시간대 안내는 화면 위에 한 번만(표마다 되풀이하지 않는다)
    for (const title of [COPY.allowTitle, COPY.deniedTitle, COPY.colActive]) expect(t).toMatch(new RegExp(`<caption id="tbl-[a-z]+">[^\n]*?${title}`));
    expect(count(t, new RegExp(COPY.adminTimeNote, "g"))).toBe(1);
    // 보조 정보(채널 ID)는 첫 열 둘째 줄이고 e2e 계약대로 >id<로 감싼다(넓은 화면에서 한 줄: id-line)
    expect(t).toContain(`<br><span class="meta"><span class="mono num id-line">${B2}</span></span>`);
  });

  it("허가 채널 표는 6열이다(이름·메모·허가 방식·시각·활성·동작)", async () => {
    const t = await render();
    const allow = /<caption id="tbl-allow">[\s\S]*?<\/thead>/.exec(t)?.[0] ?? "";
    // 이름·메모·허가 방식·허가한 시각·활성 로그인·동작(admin-column-labels)
    expect(count(allow, /<th scope="col"/g)).toBe(6);
    for (const h of [COPY.colAllowedHow, COPY.colAddedAt]) expect(allow).toContain(`>${h}</th>`);
  });

  it("버튼 의미: 채움 버튼은 채널 ID 폼의 [허가] 하나, 위험 표시 없음, 끊기·지우기·허가는 보조 버튼", async () => {
    const t = await render();
    expect(count(t, /btn-primary/g)).toBe(1);
    // 상한 [저장]은 채움 버튼이 아니다(페이지의 유일한 채움 버튼은 채널 ID 폼의 [허가])
    expect(t).toContain(`<button type="submit" class="btn">${COPY.save}</button>`);
    expect(t).toContain(`<button type="submit" class="btn btn-primary">${COPY.allow}</button>`);
    // 끊기 이름: 채널 · 기기 · 세션 앞 6자(같은 채널·기기·분의 로그인도 갈린다)
    expect(t).toContain(`<button type="submit" class="btn" aria-label="${COPY.revoke}: ‘허용’ · 앱 · &lt;x&gt; · sid">${COPY.revoke}</button>`);
    expect(t).toContain(`<button type="submit" class="btn" aria-label="${COPY.dismiss}: ‘&lt;i&gt;거부&lt;/i&gt;’">${COPY.dismiss}</button>`);
    expect(t).toContain(`<button type="submit" class="btn" aria-label="${COPY.allow}: ‘&lt;i&gt;거부&lt;/i&gt;’">${COPY.allow}</button>`);
    expect(t).toContain(`action="/admin/denied/${C3}/allow"`);
    expect(t).toContain(`action="/admin/denied/${C3}/dismiss"`);
    expect(t).toContain('action="/admin/sessions/sid/revoke"');
  });

  it("추가 폼: 라벨이 입력 위, id allow-channel-id·allow-note, 채널 ID는 mono", async () => {
    const t = await render();
    expect(t).toContain('<label for="allow-channel-id">');
    expect(t).toContain('id="allow-channel-id" name="channelId"');
    expect(t).toContain('id="allow-note" name="note"');
    expect(t).toContain("field field-mono");
    expect(t).not.toContain("aria-invalid");
    expect(count(t, /<input type="hidden" name="csrf" value="/g)).toBeGreaterThan(1);
  });

  it("메모·이름·기기 정보는 이스케이프된다", async () => {
    const t = await render();
    expect(t).toContain("&lt;img src=x onerror=1&gt;");
    expect(t).toContain("&lt;i&gt;거부&lt;/i&gt;");
    expect(withoutMark(t)).not.toContain("<img");
    expect(t).not.toContain("<i>");
    noActive(t);
  });

  it("빈 화면은 빈 문구 넷, 표는 관리자 표 하나", async () => {
    const t = await renderAdmin(CONFIG, { ...model, view: EMPTY }).text();
    for (const m of [COPY.allowEmpty, COPY.deniedEmpty, COPY.sessionsEmpty, COPY.auditEmpty]) expect(t).toContain(m);
    expect(count(t, /<table /g)).toBe(1);
    expect(t).toContain('action="/admin/allow"');
  });

  it("flash는 main의 첫 자식이고, 오류 요약과는 함께 오지 않는다", async () => {
    const t = await renderAdmin(CONFIG, model, { flash: "alreadyDone" }).text();
    expect(mainOf(t).startsWith(`<section aria-label="${COPY.flashRegion}">`)).toBe(true);
    expect(t).toContain(COPY.alreadyDone);
    const e = await render({ status: 400, flash: "alreadyDone", errors: [{ fieldId: "allow-channel-id", message: COPY.badChannelId }] });
    expect(e).not.toContain(COPY.alreadyDone);
  });

  describe("400 검증 오류", () => {
    const o = {
      status: 400,
      errors: [{ fieldId: "allow-channel-id", message: COPY.badChannelId }],
      values: { channelId: '"><b>x</b>', note: "<i>메모</i>" },
    } as const;

    it("main 첫 자식이 오류 요약이고 링크가 입력 id와 같다, 제목에 '오류: '", async () => {
      const r = renderAdmin(CONFIG, model, o);
      expect(r.status).toBe(400);
      const t = await r.text();
      const m = mainOf(t);
      expect(m.startsWith('<section aria-labelledby="error-summary-title">')).toBe(true);
      expect(m).toContain(`<a href="#allow-channel-id">${COPY.badChannelId}</a>`);
      expect(t).toContain('<input class="field field-mono" type="text" id="allow-channel-id"');
      expect(titleOf(t).startsWith(COPY.errorTitlePrefix)).toBe(true);
    });

    it("필드: aria-invalid·aria-describedby·옆 문구, 입력값은 이스케이프해 채운다", async () => {
      const t = await renderAdmin(CONFIG, model, o).text();
      expect(t).toContain('aria-invalid="true"');
      // 형식 안내(form-help)와 오류 문구를 함께 가리킨다(admin-channel-id-format)
      expect(t).toContain('aria-describedby="allow-channel-id-help allow-channel-id-error"');
      expect(t).toContain(`<p class="form-help" id="allow-channel-id-help">${COPY.channelIdHelp}</p>`);
      expect(t).toContain(`<div class="notice-text">${COPY.badChannelId}</div>`);
      expect(t).toContain('value="&quot;&gt;&lt;b&gt;x&lt;/b&gt;"');
      expect(t).toContain('value="&lt;i&gt;메모&lt;/i&gt;"');
      expect(t).not.toContain("<b>x");
      noActive(t);
    });
  });
});

describe("renderDisallowConfirm", () => {
  const m = { channelId: B2, channelName: "<b>허용</b>", activeSessions: 3, csrf: CSRF, nav: NAV };
  const render = () => renderDisallowConfirm(CONFIG, m);

  it("200, 폼 1개, .tone-danger 1개(lg), 채움 버튼 0개, [취소]는 테두리 lg 링크, DOM 순서는 설명 → [차단] → [취소]", async () => {
    const r = render();
    expect(r.status).toBe(200);
    expect(r.headers.get("X-Robots-Tag")).toBe("noindex");
    const t = await r.text();
    const main = mainOf(t);
    expect(count(main, /<form /g)).toBe(1);
    expect(count(main, /tone-danger/g)).toBe(1);
    expect(count(t, /btn-primary/g)).toBe(0);
    expect(main).toContain(
      `<form method="post" action="/admin/disallow"><input type="hidden" name="csrf" value="${CSRF}"><input type="hidden" name="channelId" value="${B2}"><button type="submit" class="btn btn-lg tone-danger">${COPY.audit.disallow}</button></form>`,
    );
    expect(main).toContain(`<a class="btn btn-lg" href="/admin">${COPY.cancel}</a>`);
    expect(main.indexOf(COPY.confirmDisallow.relogin)).toBeLessThan(main.indexOf('action="/admin/disallow"'));
    expect(main.indexOf('action="/admin/disallow"')).toBeLessThan(main.indexOf(`>${COPY.cancel}</a>`));
  });

  it("h1·대상(h2 + 요약 dl: 이름·채널 ID·활성 로그인): 이름은 이스케이프, 채널 ID와 활성 로그인 수", async () => {
    const t = await render().text();
    expect(/<h1>([^<]*)<\/h1>/.exec(t)?.[1]).toBe(COPY.confirmDisallow.title);
    expect(t).toContain(`<h2 id="target">${COPY.confirmDisallow.caption}</h2><dl class="summary"><dt>${COPY.colName}</dt><dd>&lt;b&gt;허용&lt;/b&gt;</dd><dt>${COPY.channelIdLabel}</dt><dd><span class="mono num">${B2}</span></dd><dt>${COPY.colActive}</dt><dd><span class="num">3</span></dd></dl>`);
    expect(t).not.toContain("<b>허용");
    noActive(t);
  });

  it("차단하면 생기는 일: h2 + 목록 넷(끊길 기기 수·맡김 정리·남는 기록·다시 로그인), 이름이 없으면 ‘—’", async () => {
    const c = COPY.confirmDisallow;
    const t = await renderDisallowConfirm(CONFIG, { ...m, channelName: null }).text();
    expect(t).toContain(`<h2>${c.effectsTitle}</h2><ul><li>${c.sessions(3)}</li><li>${c.delegations}</li><li>${c.kept}</li><li>${c.relogin}</li></ul>`);
    expect(t).toContain(`<dt>${COPY.colName}</dt><dd>${COPY.nameUnknown}</dd>`);
  });

  it("활성 로그인이 0이면 끊길 기기가 없다고 말한다(admin-zero-count-sentence)", async () => {
    const c = COPY.confirmDisallow;
    const zero = await renderDisallowConfirm(CONFIG, { ...m, activeSessions: 0 }).text();
    expect(zero).toContain(`<li>${c.noSessions}</li>`);
    expect(zero).not.toContain(c.sessions(0));
    const one = await renderDisallowConfirm(CONFIG, { ...m, activeSessions: 1 }).text();
    expect(one).toContain(`<li>${c.sessions(1)}</li>`);
  });

  it("title에 오류 접두가 없다", async () => {
    expect(titleOf(await render().text()).startsWith(COPY.errorTitlePrefix)).toBe(false);
  });
});

describe("관리 꼬리표 invitedBy", () => {
  const row = (invitedBy: string | null) => ({
    ...EMPTY,
    denied: [{ channelId: C3, channelName: "거부", firstAt: 0, lastAt: 0, attempts: 1, invitedBy, blocked: false }],
  });
  const render = (view: AdminView) => renderAdmin(CONFIG, { view, admins: [A1], csrf: CSRF, nav: NAV }).text();

  it("이름 아래 .meta 글자이고 버튼·열은 그대로다", async () => {
    const t = await render(row("합성주인"));
    expect(t).toContain(`<br><span class="meta">${COPY.invitedBy("합성주인")}</span>`);
    expect(t).toContain(`action="/admin/denied/${C3}/allow"`);
    // 꼬리표는 배지가 아니라 글자다(거부 절 안에 배지가 없다. 목차의 수 배지는 절 밖이다)
    const denied = /<section aria-labelledby="denied">[\s\S]*?<\/section>/.exec(t)?.[0] ?? "";
    expect(count(denied, /class="badge/g)).toBe(0);
  });

  it("null이거나 필드가 없으면(옛 DO) 꼬리표가 없다", async () => {
    expect(await render(row(null))).not.toContain("초대받음");
    const old = { ...EMPTY, denied: [{ channelId: C3, channelName: "거부", firstAt: 0, lastAt: 0, attempts: 1 }] } as unknown as AdminView;
    expect(await render(old)).not.toContain("초대받음");
  });

  it("주인 이름은 이스케이프되고 빈 이름도 꼬리표를 낸다", async () => {
    const t = await render(row("<b>x</b>"));
    expect(t).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(t).not.toContain("<b>x");
    expect(await render(row(""))).toContain("초대받음 · ‘’");
  });
});

describe("자동 허가 절·차단 표(allowlist-open.md §3.7)", () => {
  const render = (view: AdminView, o?: Parameters<typeof renderAdmin>[2]) => renderAdmin(CONFIG, { view, admins: [A1], csrf: CSRF, nav: NAV }, o).text();

  it("절 순서(할 일이 많은 순서): 거부 기록 · 자동 허가 · 허가한 채널 · 차단한 채널 · 활성 로그인, 끝의 관리 기록·관리자는 접힌다", async () => {
    const t = await render(EMPTY);
    const heads = [...t.matchAll(/<section aria-labelledby="([a-z]+)"><h2 id="\1">([^<]*)<\/h2>/g)].map((m) => [m[1], m[2]]);
    expect(heads).toEqual([
      ["denied", COPY.deniedTitle],
      ["auto", COPY.autoTitle],
      ["allowed", COPY.allowTitle],
      ["blocked", COPY.blockedTitle],
      ["sessions", COPY.colActive],
    ]);
    const folds = [...t.matchAll(/<details[^>]* id="([a-z]+)"[^>]*>/g)];
    expect(folds.map((m) => m[1])).toEqual(["audit", "admins"]);
    for (const m of folds) expect(m[0]).not.toContain(" open");
  });

  it("현황 요약: h1 바로 뒤, 절마다 수 + 이름이 그 절로 가는 링크, 수는 전체 수", async () => {
    const denied = [{ channelId: C3, channelName: "거부", firstAt: 0, lastAt: 0, attempts: 1, invitedBy: null, blocked: false }];
    const t = mainOf(await render({ ...EMPTY, denied, allowlistTotal: 250, autoAllow: { cap: 20, today: 3, capBy: null, capAt: null } }));
    expect(t).toContain(`<h1>${COPY.adminLink}</h1><nav aria-label="${COPY.tocTitle}"><ul class="stats">`);
    const items = [...t.matchAll(/<li><a href="#([a-z]+)"><strong class="num">([^<]*)<\/strong> <span>([^<]*)<\/span><\/a><\/li>/g)].map((m) => [m[1], m[3], m[2]]);
    expect(items).toEqual([
      ["denied", COPY.deniedTitle, "1"],
      ["auto", COPY.autoTitle, COPY.autoCount(3, 20)],
      ["allowed", COPY.allowTitle, "250"],
      ["blocked", COPY.blockedTitle, "0"],
      ["sessions", COPY.colActive, "0"],
    ]);
  });

  it("현황 요약: 활성 로그인이 표 상한까지 차면 200+로 적는다(실제 수가 더 많을 수 있다)", async () => {
    const one = { id: "sid", kind: "app" as const, channelId: B2, channelName: "채널", client: "app/0.2.0 macos", createdAt: 0, lastSeenAt: 0, recovered: 0 };
    const at = async (n: number): Promise<string> => mainOf(await render({ ...EMPTY, sessions: Array.from({ length: n }, (_, i) => ({ ...one, id: `sid${i}` })) }));
    expect(await at(200)).toContain('<a href="#sessions"><strong class="num">200+</strong>');
    expect(await at(199)).toContain('<a href="#sessions"><strong class="num">199</strong>');
  });

  it("자동 허가 절: 오늘 센 수, 날짜 안내, 숫자 입력(0~100), 끄는 법 도움말, 바꾼 관리자와 시각", async () => {
    const auto = { cap: 20, today: 3, capBy: A1, capAt: Date.UTC(2030, 0, 1, 15, 0, 0) };
    const t = await render({ ...EMPTY, autoAllow: auto });
    // 수치 한 줄(굵게)과 자정 안내 한 줄(보조)을 나눈다. 숫자 칸은 좁은 폭(field-num)이고 형식 안내를 title로 준다
    expect(t).toContain(`<p class="stat">${COPY.autoToday(3, 20)}</p><p class="meta">${COPY.autoDayNote}</p>`);
    expect(t).toContain('class="field field-num"');
    expect(t).toContain(`title="${COPY.badCap(100)}"`);
    expect(t).toContain(COPY.autoDayNote);
    expect(t).toContain('action="/admin/auto-allow"');
    expect(t).toContain('type="number" id="auto-allow-cap" name="cap"');
    expect(t).toContain('min="0" max="100"');
    expect(t).toContain('value="20"');
    expect(t).toContain(COPY.autoOff);
    expect(t).toContain(COPY.autoCapBy(A1, "2030. 1. 2. 오전 12:00"));
    // 바꾼 적이 없으면 그 줄이 없다
    expect(await render(EMPTY)).not.toContain("마지막으로 바꾼 관리자");
  });

  it("400: 오류 요약이 상한 칸으로 가고 입력값이 채워진다", async () => {
    const t = await render(EMPTY, { status: 400, errors: [{ fieldId: "auto-allow-cap", message: COPY.badCap(100) }], capValue: "abc" });
    expect(t).toContain('href="#auto-allow-cap"');
    expect(t).toContain('value="abc"');
    expect(t).toContain('aria-invalid="true"');
  });

  it("허가 행: 'auto'는 자동 허가로 보이고 버튼은 [차단…], 200행을 넘으면 전체 수를 적는다", async () => {
    const row = { channelId: B2, channelName: "새", ownerChannelId: null, note: null, addedBy: "auto", addedAt: 0, activeSessions: 0 };
    const t = await render({ ...EMPTY, allowlist: [row], allowlistTotal: 250 });
    expect(t).toContain(`data-label="${COPY.colAllowedHow}">${COPY.autoTitle}</td>`);
    expect(t).toContain(`>${COPY.disallow}</a>`);
    expect(t).toContain(COPY.listTotal(250, 200));
    expect(await render({ ...EMPTY, allowlist: [row], allowlistTotal: 1 })).not.toContain("중 최근");
  });

  it("거부된 시도: 차단된 채널은 꼬리표가 있고 [차단…]이 없다, 아니면 [허가]·[차단…]·[지우기]", async () => {
    const d = (blocked: boolean) => ({ channelId: C3, channelName: "거부", firstAt: 0, lastAt: 0, attempts: 1, invitedBy: null, blocked });
    const on = await render({ ...EMPTY, denied: [d(true)] });
    expect(on).toContain(`<span class="meta">${COPY.blockedTag}</span>`);
    expect(on).not.toContain(`href="/admin/${C3}/disallow"`);
    const off = await render({ ...EMPTY, denied: [d(false)] });
    expect(off).not.toContain(COPY.blockedTag);
    expect(off).toContain(`href="/admin/${C3}/disallow"`);
  });

  it("차단한 채널 표: 이름·ID·차단한 관리자·시각과 [허가], 비어 있으면 안내", async () => {
    expect(await render(EMPTY)).toContain(`<p>${COPY.blockedEmpty}</p>`);
    const t = await render({ ...EMPTY, blocked: [{ channelId: C3, channelName: "막힘", blockedBy: A1, blockedAt: 0 }], blockedTotal: 1 });
    expect(t).toContain('id="tbl-blocked"');
    expect(t).toContain(COPY.colBlockedBy);
    expect(t).toContain(COPY.colBlockedAt);
    expect(t).toContain(`name="channelId" value="${C3}"`);
    expect(t).toContain('action="/admin/allow"');
  });

  it("삭제 요청 처리(사이트 개편 5회차): 이름을 지운 차단 행과 그 채널은 ‘이름 지움’, 관리 기록은 ‘삭제 요청 처리’(관리자)·‘내 정보 지우기’(본인)이고 보통 차단은 ‘차단’", async () => {
    const t = await render({
      ...EMPTY,
      blocked: [
        { channelId: C3, channelName: null, blockedBy: C3, blockedAt: 0, erased: true },
        { channelId: B2, channelName: null, blockedBy: A1, blockedAt: 0, erased: false },
      ],
      blockedTotal: 2,
      audit: [
        { at: 2, actor: C3, action: "disallow", target: C3, erase: true },
        { at: 1, actor: A1, action: "disallow", target: B2, erase: true },
        { at: 0, actor: A1, action: "disallow", target: B2 },
      ],
    });
    const blocked = /<table[^>]*aria-labelledby="tbl-blocked"[\s\S]*?<\/table>/.exec(t)?.[0] ?? "";
    expect(blocked).toContain(`${COPY.nameErased}<br>`);
    // 이름을 모르는 보통 차단 행(관리자가 ID로 먼저 허가했던 채널)은 지금 문구 그대로
    expect(blocked).toContain(`${COPY.nameUnknown}<br>`);
    const audit = /<table[^>]*aria-labelledby="tbl-audit"[\s\S]*?<\/table>/.exec(t)?.[0] ?? "";
    const labels = [...audit.matchAll(/<td role="cell" data-label="[^"]*">([^<]*)<\/td>/g)].map((m) => m[1]);
    expect(labels).toEqual([COPY.meDelete.title, COPY.confirmDisallow.eraseSubmit, COPY.audit.disallow]);
    // 지운 채널의 이름 자리도 ‘이름 지움’이다(‘아직 로그인한 적 없음’이 아니다)
    expect(audit).toContain(`${COPY.nameErased}<br>`);
  });

  it("옛 DO의 응답(새 필드 없음)이어도 던지지 않고 새 절만 그리지 않는다", async () => {
    const old = { allowlist: [], denied: [], sessions: [], audit: [] } as unknown as AdminView;
    const t = await render(old);
    expect(t).not.toContain('<h2 id="auto">');
    expect(t).not.toContain('<h2 id="blocked">');
    // 목차도 그 항목을 뺀다
    expect(t).not.toContain('href="#auto"');
    expect(t).not.toContain('href="#blocked"');
    expect(t).toContain(`<h2 id="allowed">${COPY.allowTitle}</h2>`);
  });
});
