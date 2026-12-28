// 읽기 페이지 `/help`·`/privacy`·`/terms`·`/licenses`(docs/design/system/web.md §10, 계약 §5, ADR-0035·0039): 읽기 척도·색인·자격 없음,
// 도움말의 모든 id가 응답에 있다, 정책 문서의 보관 기간·상한 숫자 = 코드 상수(원천 site/legal/*.md의 {{상수}}), 정책 머리 요약·조 목차·시행일 time,
// 라이선스 항목마다 한 줄 요약(원문 머리와 대조)과 원문 pre.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escapeHtml } from "../../src/core/html";
import { COPY } from "../../src/http/copy";
import { DOCS, DOCS_NAV } from "../../src/http/docs.generated";
import { HELP } from "../../src/http/help.generated";
import { exports } from "cloudflare:workers";
import { LEGAL, LEGAL_PRIOR } from "../../src/http/legal.generated";
import { LEGAL_PRIOR_PATHS } from "../../src/http/docs-view";
import { FLASH_MAX_AGE, FLOW_MAX_AGE, SESSION_MAX_AGE } from "../../src/core/cookies";
import { ERASE_CODE_PERIOD_MS } from "../../src/core/erase-code";
import { CRASH_BODY_KEYS, CRASH_KEEP_DAYS, CRASH_ROW_CAP } from "../../src/core/crash";
import { CONSTS, inlineText, keepJoins } from "../../src/http/markup";
import { APP_LICENSE, LICENSES } from "../../src/http/licenses.generated";
import { HELP_GROUPS, HELP_GROUP_LABELS, HELP_REPORT_ID, helpGroups } from "../../src/http/help-groups";
import { LICENSE_FACTS, THIRD_PARTY_ID } from "../../src/http/reading-view";
import { THIRD_PARTY } from "../../src/http/third-party.generated";
import { ALLOWLIST_IDLE_MS, AUDIT_CAP, AUDIT_KEEP_MS, AUTO_ALLOW_DEFAULT_CAP, DENIED_CAP, DENIED_KEEP_MS, NOTE_MAX } from "../../src/store/allowlist";
import { FLOW_DONE_TTL_MS, FLOW_TTL_MS, START_WINDOW_MS } from "../../src/store/flows";
import { ACCESS_TTL_MS, REFRESH_TTL_MS, SESSION_MAX_MS, WEB_TTL_MS } from "../../src/store/sessions";
import { DELEGATIONS_MAX, EDITORS_MAX, INVITE_CLAIMED_KEEP_MS, INVITE_TTL_MS, REVOKED_DELEGATION_KEEP_MS } from "../../src/store/delegation";
import { REVOKED_KEEP_MS, SWEEP_DELAY_MS, SWEEP_INTERVAL_MS } from "../../src/store/sweep";
import { createFakeChzzk, FAKE_ACCOUNTS, type FakeChzzk } from "../fake-chzzk.mjs";
import { installFakeChzzk, type FakeNet } from "../network";
import { A1, B2 } from "../store/helpers";

/** 줄바꿈 묶음(span.tok: 코드 블록의 짧은 낱말·목차 항목의 끝 두 낱말, 4회차)을 벗긴 글자 */
const untok = (s: string): string => s.replace(/<span class="tok">([^<]*)<\/span>/g, "$1");
import { allowedChannel, Browser, countingSend, h1Of, ORIGIN, resetStore, useClock, webLoginHttp } from "./harness";

let fake: FakeChzzk;
let net: FakeNet;

beforeEach(async () => {
  useClock();
  fake = createFakeChzzk();
  net = installFakeChzzk(fake);
  await resetStore();
  await allowedChannel(B2, A1);
});

afterEach(() => {
  expect(net.unhandled).toEqual([]);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const PAGES = ["/help", "/privacy", "/terms", "/licenses"] as const;
const TITLES: Readonly<Record<(typeof PAGES)[number], string>> = { "/help": COPY.helpTitle, "/privacy": COPY.privacyTitle, "/terms": COPY.termsTitle, "/licenses": COPY.licensesTitle };
const count = (t: string, re: RegExp): number => (t.match(re) ?? []).length;

describe.each(PAGES)("%s", (path) => {
  it("자격 없이 200, 읽기 척도, 색인, h1 하나, 제목", async () => {
    const res = await new Browser().get(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    // 색인하는 페이지는 noindex 헤더가 없다
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
    const t = await res.text();
    expect(count(t, /<main [^>]*data-scale="reading"/g)).toBe(1);
    expect(count(t, /<h1[ >]/g)).toBe(1);
    expect(h1Of(t)).toBe(TITLES[path]);
    expect(t).toContain(`<title>${TITLES[path]} · ${COPY.siteName}</title>`);
    // 공개·색인 페이지는 OG가 있고 og:url은 이 경로다(ADR-0042)
    expect(t).toContain(`<meta property="og:url" content="http://localhost:8787${path}">`);
    expect(t).toContain(`<meta property="og:title" content="${TITLES[path]} · ${COPY.siteName}">`);
    expect(t).not.toContain("<script");
  });

  it("공개 머리글: 설치 파일·문서·내 계정(문서가 현재 구역), 위치 줄, 바닥글에 정책 셋과 고지", async () => {
    const t = await (await new Browser().get(path)).text();
    expect(t).toContain('<a href="/download">');
    expect(t).toContain('<a href="/me">');
    expect(t).not.toContain('href="/admin"');
    expect(t).not.toContain("/#start");
    const header = /<header[\s\S]*<\/header>/.exec(t)?.[0] ?? "";
    // 머리글에는 도움말 칸이 없다: 문제 해결은 문서의 셋째 묶음이다(2026-12-25)
    expect(header).not.toContain('href="/help"');
    expect(count(header, /aria-current="page"/g)).toBe(0);
    const docsNavHtml = /<nav class="docs-nav"[\s\S]*?<\/nav>/.exec(t)?.[0] ?? "";
    // 왼쪽 목록에는 문제 해결만 있다. 정책은 바닥글이 맡는다
    expect(docsNavHtml.includes(`<a href="${path}" aria-current="page">`)).toBe(path === "/help");
    // 위치 줄(crumbs)의 마지막 칸도 이 페이지다(문서 장과 같은 길 찾기, legal-no-crumbs)
    expect(navOfCrumbs(t)).toContain('aria-current="page"');
    expect(navOfCrumbs(t)).toContain('<a href="/docs">');
    expect(count(t, /aria-current="page"/g)).toBe(path === "/help" ? 2 : 1);
    // 정책 페이지는 위치 줄 첫 칸이 [문서]이므로 머리글 [문서]도 현재 구역이다(docs-header-current-missing)
    expect(header).toContain('<a href="/docs" aria-current="true">');
    const footer = /<footer[\s\S]*<\/footer>/.exec(t)?.[0] ?? "";
    for (const p of PAGES) if (p !== "/help") expect(footer).toContain(`href="${p}">${TITLES[p]}</a></li>`);
    expect(t).toContain(COPY.notice.unofficial);
  });

  it("쿠키 없는 요청은 DO를 부르지 않는다", async () => {
    const { send, calls } = countingSend();
    const res = await send(`http://localhost:8787${path}`, { method: "GET" });
    expect(res.status).toBe(200);
    expect(calls).toEqual([]);
  });

  it("로그인한 사람도 같은 공개 머리글이다(쿠키를 읽지 않는다, ADR-0041)", async () => {
    const { browser } = await webLoginHttp(fake, "b2");
    const t = await (await browser.get(path)).text();
    expect(t).not.toContain(FAKE_ACCOUNTS.b2.channelName);
    expect(t).not.toContain("site-user");
    expect(t).toBe(await (await new Browser().get(path)).text());
  });

  it("GET 말고 다른 메서드는 405", async () => {
    const res = await new Browser().send(`http://localhost:8787${path}`, { method: "POST" });
    expect(res.status).toBe(405);
  });
});

/** 위치 줄 nav */
const navOfCrumbs = (t: string): string => /<nav class="crumbs"[\s\S]*?<\/nav>/.exec(t)?.[0] ?? "";

describe("/help", () => {
  const helpText = async (): Promise<string> => (await new Browser().get("/help")).text();

  it("문제 보고 절 안 소제목(UI 개편 F2-M2, C-f2-18): 자동 보내기 동의·철회는 #report 절 안의 h3이다", async () => {
    const t = await helpText();
    const section = /<section class="help-topic"[^>]*><h2 id="report">[\s\S]*?<\/section>/.exec(t)?.[0] ?? "";
    expect(section).toContain('<h3 id="report-auto-send">오류 기록을 자동으로 보내기</h3>');
    expect(section).toContain("스위치를 끄면 아직 보내지 않은 기록도 보내지 않습니다.");
    // 도움말 원천의 소제목은 모두 h3이고(주제 절이 h2) 장 id를 접두로 둔다
    for (const h of HELP) {
      for (const b of h.blocks) {
        expect(b.t).not.toBe("h2");
        if (b.t === "h3") expect(b.id.startsWith(`${h.id}-`)).toBe(true);
      }
    }
  });
  const sectionOf = (t: string, id: string): string => new RegExp(`<section class="help-topic"><h2 id="${id}">([\\s\\S]*?)</section>`).exec(t)?.[1] ?? "";

  it("h1 다음은 요지(helpIntro) 한 문단이고, 차례는 묶음 이름 + 절 링크다(묶음 순서 = HELP_GROUPS)", async () => {
    const t = await helpText();
    expect(t).toMatch(new RegExp(`<main [^>]*><nav class="crumbs"[\\s\\S]*?</nav><h1>${COPY.helpTitle}</h1>`));
    expect(t).toContain(`</h1><p class="lead">${escapeHtml(COPY.helpIntro)}</p><nav class="toc help-toc" aria-labelledby="toc-title"><p class="toc-title" id="toc-title">${COPY.tocTitle}</p>`);
    const toc = /<nav class="toc help-toc"[\s\S]*?<\/nav>/.exec(t)?.[0] ?? "";
    const names = [...toc.matchAll(/<p class="toc-group" id="toc-([a-z]+)">([^<]+)<\/p><ul aria-labelledby="toc-\1">/g)].map((m) => [m[1], m[2]]);
    expect(names).toEqual(HELP_GROUPS.map((g) => [g.key, HELP_GROUP_LABELS[g.key]]));
    // 차례 링크는 모든 절을 한 번씩, 묶음 순서대로 가리킨다
    const hrefs = [...toc.matchAll(/<li><a href="#([a-z0-9-]+)">/g)].map((m) => m[1]);
    expect(hrefs).toEqual(HELP_GROUPS.flatMap((g) => g.ids));
    for (const a of HELP) expect(untok(toc).replaceAll("\u00a0", " ")).toContain(`<li><a href="#${a.id}">${escapeHtml(a.title)}</a></li>`);
  });

  it("묶음은 모든 도움말 주제를 정확히 한 번씩 담는다(help/ids.json의 집합 = 앱 HelpId)", () => {
    const grouped = HELP_GROUPS.flatMap((g) => g.ids);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual(HELP.map((a) => a.id).sort());
    // 묶음에 없는 주제가 생겨도 화면에서 사라지지 않는다(more 끝에 붙는다)
    expect(helpGroups().flatMap((g) => g.topics.map((x) => x.id))).toEqual(grouped);
  });

  it("모든 HELP id가 절(section) 머리 h2에 한 번씩 있고, 절 순서 = 차례 순서, 접힘(details)이 없다", async () => {
    const t = await helpText();
    expect(HELP.length).toBeGreaterThan(0);
    for (const a of HELP) {
      expect(count(t, new RegExp(`<h2 id="${a.id}">`, "g"))).toBe(1);
      // 절은 이름 없는 section이다: region 랜드마크는 /me·/admin 같은 독립 작업 단위에만 쓴다(help-region-landmark-overload)
      expect(t).toContain(`<section class="help-topic"><h2 id="${a.id}">${escapeHtml(a.title)}</h2>`);
    }
    const order = [...t.matchAll(/<section class="help-topic"><h2 id="([a-z0-9-]+)">/g)].map((m) => m[1]);
    expect(order).toEqual(HELP_GROUPS.flatMap((g) => g.ids));
    expect(order.at(-1)).toBe(HELP_REPORT_ID);
    expect(t).not.toContain("<details");
    // id는 절 h2, 장 안 소제목 h3(<장 id>-…, UI 개편 F2-M2), 차례 이름(help-toc-title·toc-묶음), 표 caption(<id>-table-N)에만 있다(본문 안내에 id가 새지 않는다)
    const main = /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
    const subs = HELP.flatMap((a) => a.blocks.flatMap((b) => (b.t === "h3" ? [b.id] : [])));
    const allowed = new Set([...HELP.map((a) => a.id), "toc-title", ...HELP_GROUPS.map((g) => `toc-${g.key}`)]);
    for (const m of main.matchAll(/<(\w+)[^>]* id="([^"]+)"/g)) {
      const id = m[2] ?? "";
      if (/^[a-z0-9-]+-table-\d+$/.test(id)) continue;
      if (m[1] === "h3" && subs.includes(id)) continue;
      expect(allowed.has(id), id).toBe(true);
    }
  });

  it("절 끝은 차례로 돌아가기 하나다. 문제 보고 링크를 절마다 되풀이하지 않는다(문제 보고는 마지막 절, 2026-12-25)", async () => {
    const t = await helpText();
    for (const a of HELP) expect(sectionOf(t, a.id).endsWith(`<p class="toc-back"><a href="#toc-title">${COPY.tocBack}</a></p>`), a.id).toBe(true);
    expect(t).not.toContain('class="help-more"');
  });

  it("문제 보고 절: 메일 주소가 글자 그대로 보이는 mailto 링크, 쿠키·비밀번호 경고", async () => {
    const body = sectionOf(await helpText(), HELP_REPORT_ID);
    expect(body).toContain(`<a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a>`);
    expect(body).toContain("쿠키나 비밀번호를 절대 묻지 않습니다");
  });

  // T27.3(UI 개편 DC-27): 앱이 L2 링크를 거는 로그인 거부 상태(허가 없음·차단·허가 취소·하루 상한)마다 login-denied 항목이 하나씩 있다
  it("로그인 거부 절: 링크를 거는 상태 넷마다 목록 항목이 정확히 하나(굵은 머리로 가른다)", () => {
    const topic = HELP.find((a) => a.id === "login-denied");
    expect(topic).toBeDefined();
    const lists = (topic?.blocks ?? []).flatMap((b) => (b.t === "ul" ? [b] : []));
    expect(lists).toHaveLength(1);
    const heads = (lists[0]?.items ?? []).map((it) => it.c.flatMap((x) => (typeof x !== "string" && "b" in x ? [x.b] : []))[0]);
    // 상태 → 항목 머리(앱 화면 상태와 짝: dailyLimit·denied·blocked·removedFromAllowlist)
    const STATES = { dailyLimit: "오늘은 새로 시작할 수 없다는 안내", denied: "사용 허가가 없다는 안내", blocked: "사용이 막혔다는 안내", removedFromAllowlist: "사용 허가가 더 이상 없다는 안내" };
    for (const [state, head] of Object.entries(STATES)) expect(heads.filter((h) => h === head), state).toHaveLength(1);
    expect(heads).toHaveLength(Object.keys(STATES).length);
  });

  // T27.3·T27.4: 두 쪽(로그인 거부·문제 보고)에 같은 이름의 연락 절이 같은 자리(주제의 마지막 절)에 있다
  it("연락 절: 로그인 거부·문제 보고 두 절에 같은 이름 h3 '관리자 연락처'가 마지막 절로 하나씩, 그 안에 메일 링크", async () => {
    const t = await helpText();
    const tails: string[][] = [];
    for (const id of ["login-denied", HELP_REPORT_ID]) {
      const topic = HELP.find((a) => a.id === id);
      const blocks = topic?.blocks ?? [];
      const h3 = blocks.flatMap((b, i) => (b.t === "h3" ? [{ b, i }] : []));
      // 문제 보고 주제에는 앞 절(앱이 갑자기 꺼졌을 때 등, UI 개편 F2-M2)이 있어 연락 절은 그 이름으로 하나, 맨 끝이다
      const names = h3.map((x) => (x.b.t === "h3" ? x.b.text : ""));
      expect(names.filter((n) => n === "관리자 연락처"), id).toHaveLength(1);
      expect(names.at(-1), id).toBe("관리자 연락처");
      // 마지막 절: h3 뒤에는 문단 하나뿐이고 그 문단이 메일 링크를 담는다
      const after = blocks.slice((h3.at(-1)?.i ?? 0) + 1);
      expect(after.map((b) => b.t), id).toEqual(["p"]);
      tails.push(blocks.slice(-2).map((b) => b.t));
      const body = sectionOf(t, id);
      const h3At = body.indexOf(`<h3 id="${id}-contact">관리자 연락처</h3>`);
      expect(h3At, id).toBeGreaterThan(0);
      expect(body.indexOf(`<a href="mailto:${COPY.contactEmail}">`, h3At), id).toBeGreaterThan(h3At);
      // 연락 절 다음은 절 끝 링크(문제 보고 링크·차례로 돌아가기)뿐이다
      expect(body.slice(h3At).match(/<h[23] /g), id).toHaveLength(1);
    }
    expect(tails[0]).toEqual(tails[1]);
  });

  it("편집자·명령줄 절은 요약이고 문서 장으로 잇는다(spec-ia §3.3-2)", async () => {
    const t = await helpText();
    expect(sectionOf(t, "editors")).toContain('<a href="/docs/editors">');
    expect(sectionOf(t, "cli")).toContain('<a href="/docs/cli">');
    // 앱 오류 L2 링크의 주제 이름(app errors.test가 help/editors.md 첫 줄과 대조한다)
    expect(HELP.find((a) => a.id === "editors")?.title).toBe("다른 채널의 영상 다운로드");
  });

  it("앱 오류 L2 주제 둘(#344): 보호된 영상은 받기 묶음의 disk-full 뒤, 맡은 채널의 생방송은 더 묶음의 editors 바로 뒤이고 생방송 녹화 문서로 잇는다", async () => {
    const ids = (key: string) => HELP_GROUPS.find((g) => g.key === key)?.ids ?? [];
    expect(ids("download").indexOf("encrypted")).toBe(ids("download").indexOf("disk-full") + 1);
    expect(ids("more").indexOf("delegated-live")).toBe(ids("more").indexOf("editors") + 1);
    expect(sectionOf(await helpText(), "delegated-live")).toContain('<a href="/docs/download#live">');
    // 앱 오류 L2 링크의 주제 이름(app errors.test가 help/<id>.md 첫 줄과 대조한다)
    expect(HELP.find((a) => a.id === "encrypted")?.title).toBe("보호된 영상을 받을 수 없을 때");
    expect(HELP.find((a) => a.id === "delegated-live")?.title).toBe("맡은 채널의 생방송을 받고 싶을 때");
  });

  it("macOS 절의 명령은 설치 문서와 같은 글자다(앱 이름 = tauri.conf.json productName, worker-config checkLandingAppName)", async () => {
    const body = sectionOf(await helpText(), "install-mac");
    // 명령은 2단계 항목 안의 코드 블록이다(mac-command-after-last-step). 넘치지 않게 줄을 접으므로 탭 정지가 없다(needless-tab-stops)
    expect(untok(body)).toContain(`<pre><code class="selectable">${escapeHtml('xattr -dr com.apple.quarantine "/Applications/VOD 클립 다운로더.app"')}</code></pre></li>`);
  });

  it("/help는 문서의 마지막 묶음이다: 왼쪽 목록에 있고 이전·다음 줄은 없다(2026-12-25)", async () => {
    expect(DOCS_NAV.at(-1)?.items.map((x) => x.href)).toEqual(["/help"]);
    const t = await helpText();
    expect(t).toContain('<nav class="docs-nav"');
    expect(t).not.toContain('class="pager"');
  });

  // 제품명 변경(0.6.0): Windows는 이름이 바뀌면 옛 앱을 덮어쓰지 않으므로 옛 앱을 지우라고 안내한다
  it("Windows 옛 앱 안내가 있고 새·옛 이름을 모두 말한다", async () => {
    const t = await helpText();
    expect(t).toContain('<h2 id="windows-old-app">Windows에서 업데이트한 뒤 옛 앱이 남아 있을 때</h2>');
    const page = HELP.find((a) => a.id === "windows-old-app");
    expect(page).toBeDefined();
    expect(t).toContain("‘치지직 다운로더’");
    expect(t).toContain("‘VOD 클립 다운로더’");
    expect(t).toContain("앱 데이터까지 지우는 선택 항목이 보이면 켜지 마세요");
    // 예전 MSI 설치본에서 /S 조용한 설치는 옛 앱을 옮기지 않는다(#319): 번호 목록 뒤, 주의 앞 단락
    const kinds = page?.blocks.map((b) => b.t) ?? [];
    const silent = page?.blocks.findIndex((b) => b.t === "p" && JSON.stringify(b).includes("예전 MSI로 설치한 컴퓨터")) ?? -1;
    expect(silent).toBe(kinds.indexOf("ol") + 1);
    expect(sectionOf(t, "windows-old-app")).toContain("<code>/S</code>");
  });

  it("블록 모양: 단계는 ol.steps, 코드는 code.selectable", async () => {
    const t = await helpText();
    const blocks = (HELP as readonly { readonly blocks: readonly { readonly t: string }[] }[]).flatMap((a) => a.blocks);
    const steps = blocks.filter((b) => b.t === "ol").length;
    expect(count(t, /<ol class="steps">/g)).toBe(steps);
    const pres = blocks.filter((b) => b.t === "pre").length + blocks.flatMap((b) => ((b as { items?: readonly { pre?: string }[] }).items ?? []).filter((it) => it.pre !== undefined)).length;
    expect(count(t, /<pre><code class="selectable">/g)).toBe(pres);
    expect(t).not.toContain("tabindex");
    // 번호 문자열이 박히지 않는다
    expect(t).not.toMatch(/<li>\s*\d+\.\s/);
  });
});

describe("/privacy", () => {
  const MIN = 60_000;
  const HOUR = 3_600_000;
  const DAY = 86_400_000;
  const num = (n: number) => `<span class="num">${n}</span>`;
  const page = async (p = "/privacy") => (await (await new Browser().get(p)).text()).replace(/^[\s\S]*<main [^>]*>|<\/main>[\s\S]*$/g, "");
  // 표의 한 행(행 머리 글자 → 칸). 숫자는 상수에서 계산해 끼운다
  const row = (head: string, ...cells: string[]) => `<tr><th scope="row">${head}</th>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  // 표는 휴대폰에서 카드로 쌓으려고 role·data-label을 단다(K7). 행 글자 대조는 그 속성을 떼고 본다
  const plainTables = (t: string) => t.replace(/ role="(?:table|rowgroup|row|rowheader|columnheader|cell)"| data-label="[^"]*"| class="(?:stack|scroll)"/g, "");

  it("{{상수}} = 코드 상수(원천에서 나누어 계산한 값과 같다)", () => {
    expect(CONSTS).toEqual({
      WEB_SESSION_HOURS: WEB_TTL_MS / HOUR,
      APP_IDLE_DAYS: REFRESH_TTL_MS / DAY,
      APP_MAX_DAYS: SESSION_MAX_MS / DAY,
      AUDIT_KEEP_DAYS: AUDIT_KEEP_MS / DAY,
      ALLOWLIST_IDLE_DAYS: ALLOWLIST_IDLE_MS / DAY,
      AUTO_ALLOW_DEFAULT: AUTO_ALLOW_DEFAULT_CAP,
      REVOKED_KEEP_DAYS: REVOKED_KEEP_MS / DAY,
      DENIED_KEEP_DAYS: DENIED_KEEP_MS / DAY,
      DENIED_CAP,
      AUDIT_CAP,
      FLOW_TTL_MINUTES: FLOW_TTL_MS / MIN,
      DELEGATION_KEEP_DAYS: REVOKED_DELEGATION_KEEP_MS / DAY,
      INVITE_CLAIM_DAYS: INVITE_CLAIMED_KEEP_MS / DAY,
      INVITE_DAYS: INVITE_TTL_MS / DAY,
      APP_ACCESS_HOURS: ACCESS_TTL_MS / HOUR,
      FLOW_DONE_MINUTES: FLOW_DONE_TTL_MS / MIN,
      START_WINDOW_MINUTES: START_WINDOW_MS / MIN,
      SWEEP_DELAY_MINUTES: SWEEP_DELAY_MS / MIN,
      SWEEP_INTERVAL_HOURS: SWEEP_INTERVAL_MS / HOUR,
      NOTE_MAX,
      COOKIE_SESSION_HOURS: SESSION_MAX_AGE / 3600,
      COOKIE_FLOW_MINUTES: FLOW_MAX_AGE / 60,
      COOKIE_FLASH_SECONDS: FLASH_MAX_AGE,
      EDITORS_MAX,
      DELEGATIONS_MAX,
      ERASE_CODE_DAYS: ERASE_CODE_PERIOD_MS / DAY,
      ERASE_CODE_MAX_DAYS: (2 * ERASE_CODE_PERIOD_MS) / DAY,
      CRASH_KEEP_DAYS,
      CRASH_ROW_CAP,
    });
  });

  it("앱 오류 기록 절(UI 개편 F2-M2, DC-F2.7·F2.13): 제1조 안 #crash, 보유 일수 = Worker 상수, 기기 절의 옛 '오류 보고 기능 없음' 문장은 고쳐졌다", async () => {
    const t = await page();
    expect(CONSTS.CRASH_KEEP_DAYS).toBe(CRASH_KEEP_DAYS);
    // 절은 제1조(collect)와 제2조(use) 사이의 h3다
    const at = t.indexOf('<h3 id="crash">앱 오류 기록</h3>');
    expect(at).toBeGreaterThan(t.indexOf('<h2 id="collect">'));
    expect(at).toBeLessThan(t.indexOf('<h2 id="use">'));
    expect(count(t, /id="crash"/g)).toBe(1);
    expect(t).toContain(`받은 날짜만 남기며, ${num(CRASH_KEEP_DAYS)}일 뒤 지웁니다.`);
    // 통계 문장: 통계 송신은 여전히 없고, 오류 기록은 보내기를 고른 경우만이며 새 절로 잇는다(IP 문장 #ip는 그대로)
    expect(t).toContain('앱에는 사용 통계를 서버로 보내는 기능이 없습니다. 앱 오류 기록은 이용자가 보내기를 고른 경우에만 보냅니다(<a href="#crash">앱 오류 기록</a> 참고).');
    expect(t).not.toContain("사용 통계나 오류 보고를 서버로 보내는 기능이 없습니다");
    expect(t).toContain('<h3 id="ip">');
  });

  it("앱 오류 기록은 절 하나에만 있지 않다: 받는 항목·목적·보유·위탁·국외 이전·권리 제한·한눈에 보기·바뀐 점에 이어진다(UI 개편 F2-M2 리뷰 D1~D5)", async () => {
    // 가운뎃점 둘레의 줄 바꿈 막기(U+2060)와 NBSP는 글자 비교에서 뺀다
    const t = untok(await page()).replaceAll("\u00a0", " ").replaceAll("\u2060", "");
    const between = (from: string, to: string): string => t.slice(t.indexOf(from), t.indexOf(to));
    // 받는 항목 = Worker가 받는 본문 키 전부(format 판 표지 말고): arch는 ‘CPU 종류’(D3)
    const crash = between('<h3 id="crash">', '<h2 id="use">');
    expect(crash).toContain("앱 버전, 운영체제 종류와 버전, CPU 종류, 꺼진 종류, 오류가 난 코드 위치를 받습니다.");
    expect([...CRASH_BODY_KEYS]).toEqual(["format", "appVersion", "os", "osVersion", "arch", "kind", "location"]);
    // 행 상한·골라 지울 수 없음(D4), 서버 작동 기록 예외(D5), 국외 저장
    expect(crash).toContain(`기록이 모두 ${num(CRASH_ROW_CAP)}건을 넘으면`);
    expect(crash).toContain("기록을 골라 지워 달라는 요청에는 응할 수 없습니다.");
    expect(crash).toContain('<a href="#logs">서버 작동 기록</a>');
    expect(crash).toContain('<a href="#abroad">제7조</a>');
    // 제1조 처리 항목 표(제6조 위탁·제7조 국외 이전이 ‘표 전체’로 가리킨다), 제2조 목적 표, 제3조 보유 표(D1)
    expect(between('<h3 id="items">', '<h3 id="ip">')).toContain("앱 오류 기록");
    expect(between('<h2 id="use">', '<h2 id="keep">')).toContain("앱 오류 원인 확인과 수정");
    const keep = between('<h2 id="keep">', '<h2 id="destroy">');
    expect(keep).toContain(`받은 날부터 ${num(CRASH_KEEP_DAYS)}일. 모두 ${num(CRASH_ROW_CAP)}건을 넘으면 그 전이라도 오래된 것부터 삭제`);
    expect(between('<h2 id="entrust">', '<h2 id="abroad">')).toContain("로그인·허가 기록과 앱 오류 기록 저장(Durable Objects)");
    expect(between('<h2 id="abroad">', '<h2 id="cookie">')).toContain("로그인·허가 기록과 앱 오류 기록(Durable Objects)");
    expect(between('<h3 id="rights-limit">', '<h3 id="automated">')).toContain("앱 오류 기록에는 채널 ID가 없어");
    expect(between('id="summary"', '<h2 id="collect">')).toContain(`앱 오류 기록은 ${num(CRASH_KEEP_DAYS)}일입니다.`);
    // 바뀐 점 첫 행 = 이번 시행일, 앞 판은 끝난 날까지의 범위(D2)
    const history = t.slice(t.indexOf('<h3 id="history">'));
    expect(history.indexOf("2026. 12. 30.부터")).toBeGreaterThan(0);
    expect(history.indexOf("2026. 12. 30.부터")).toBeLessThan(history.indexOf("2026. 12. 24.~2026. 12. 29."));
    expect(history).toContain("시행일을 2026. 12. 30.로 앞당겼습니다.");
  });

  it("삭제 요청 뒤 남는 것은 약관·처리방침·계정 문서·확인 판이 같은 사실이다: 이름은 남지 않고 채널 ID는 차단·끊긴 로그인·관리 기록에 남는다(사이트 개편 5회차 erase-only-block-record-claim)", () => {
    const text = (blocks: readonly unknown[] | undefined): string => JSON.stringify(blocks ?? []);
    const r = CONSTS.REVOKED_KEEP_DAYS;
    const a = CONSTS.AUDIT_KEEP_DAYS;
    // 내 기기·확인 판·계정 문서는 기간까지 같은 문장이다
    const kept = `채널 ID는 다시 자동으로 허가되지 않도록 차단 기록에 남고(차단을 풀 때까지), 끊긴 로그인 기록에 ${r}일, 관리 기록에 ${a}일 남은 뒤 지워집니다.`;
    expect(COPY.meErase.kept(r, a)).toBe(kept);
    const account = DOCS.find((d) => d.slug === "account")?.blocks.flatMap((b) => (b.t === "note" ? b.ps.map(inlineText) : [])).join(" ") ?? "";
    expect(account).toContain(kept);
    expect(text(LEGAL.find((l) => l.slug === "terms")?.blocks)).toContain("채널 ID는 다시 자동으로 허가되지 않도록 차단 기록에 남고(차단을 풀 때까지), 끊긴 로그인 기록과 관리 기록에는 처리방침 제3조의 기간 동안 남은 뒤 지워집니다.");
    expect(text(LEGAL.find((l) => l.slug === "privacy")?.blocks)).toContain("차단 기록(채널 ID, 처리 시각, 처리한 쪽의 채널 ID)을 남기고 채널 이름은 남기지 않습니다.");
    // ‘차단 기록만 남긴다’는 옛 문장이 어디에도 없다
    for (const l of LEGAL) expect(text(l.blocks)).not.toContain("처리한 쪽의 채널 ID)만 남");
    for (const d of DOCS) expect(text(d.blocks)).not.toContain("처리한 쪽의 채널 ID)만 남");
    // 옛 문장(이름을 남긴다·채널 ID만 남긴다)이 어디에도 없다
    for (const l of LEGAL) expect(text(l.blocks)).not.toContain("차단 기록(채널 ID·채널 이름, 처리 시각)");
    for (const d of DOCS) expect(text(d.blocks)).not.toContain("채널 ID만 남");
  });

  it("상수는 모두 나누어떨어지는 값이다(소수점이 화면에 나오지 않는다)", () => {
    for (const v of Object.values(CONSTS)) expect(Number.isInteger(v)).toBe(true);
  });

  it("쿠키 유지 기간은 세션·흐름 보관 기간과 같다(처리방침이 두 숫자를 따로 말해도 어긋나지 않는다)", () => {
    expect(SESSION_MAX_AGE * 1000).toBe(WEB_TTL_MS);
    expect(FLOW_MAX_AGE * 1000).toBe(FLOW_TTL_MS);
  });

  it("보유 기간 표: 기록마다 기간 숫자 = 코드 상수", async () => {
    const t = plainTables(await page());
    expect(t).toContain("<caption id=\"privacy-table-3\">기록별 보유 기간</caption>");
    for (const r of [
      row("로그인 진행 정보", `로그인을 시작한 때부터 ${num(FLOW_TTL_MS / MIN)}분, 또는 로그인이 끝난 때부터 ${num(FLOW_DONE_TTL_MS / MIN)}분 가운데 늦은 때까지`),
      row("웹사이트 로그인", `로그인한 때부터 ${num(WEB_TTL_MS / HOUR)}시간`),
      row("앱 로그인", `로그인 토큰 ${num(ACCESS_TTL_MS / HOUR)}시간, 갱신 토큰 ${num(REFRESH_TTL_MS / DAY)}일(쓸 때마다 다시 ${num(REFRESH_TTL_MS / DAY)}일), 한 번 로그인하면 길어도 ${num(SESSION_MAX_MS / DAY)}일`),
      row("끊은 로그인(로그아웃, 기기 끊기, 관리자 처리, 허가 취소, 토큰 재사용 감지)", `끊은 때부터 ${num(REVOKED_KEEP_MS / DAY)}일`),
      row("거부 기록", `마지막 시도 뒤 ${num(DENIED_KEEP_MS / DAY)}일. 최근 ${num(DENIED_CAP)}개 채널까지만 보관하고, 넘으면 오래된 것부터 삭제. 관리자가 허가하거나 정리하면 그때 삭제`),
      row("관리 기록", `처리한 때부터 ${num(AUDIT_KEEP_MS / DAY)}일. ${keepJoins("허가·차단·삭제 요청 처리·거부 기록 지우기")} 기록은 이 기간 동안 모두 남기고, 로그인 끊기와 자동 보안 기록은 그 전이라도 최근 ${num(AUDIT_CAP)}건을 넘으면 오래된 것부터 삭제`),
      row("편집자 초대", `만든 때부터 ${num(INVITE_TTL_MS / DAY)}일. 아직 허가되지 않은 채널이 초대를 받으면 받은 때부터 ${num(INVITE_CLAIMED_KEEP_MS / DAY)}일. 초대를 받아 편집자가 되면 바로 삭제`),
      row("맡긴 관계", `관계가 이어지는 동안. 관계를 끝내면 끝낸 때부터 ${num(REVOKED_DELEGATION_KEEP_MS / DAY)}일. 어느 한쪽의 허가가 없어지면 다음 자동 정리 때 삭제`),
      row("로그인 요청 수 제한용 IP 해시값", `서버 메모리에만 두고 ${num(START_WINDOW_MS / MIN)}분 단위로 셈. 데이터베이스에 저장하지 않음`),
    ]) {
      expect(t).toContain(r);
    }
    // 허가 기록의 미사용 만료 = ALLOWLIST_IDLE_MS(worker.md 구현 중 변경 122)
    expect(t).toContain(row("허가 기록", `마지막으로 쓴 때부터 ${num(ALLOWLIST_IDLE_MS / DAY)}일. 로그인하거나 앱이 로그인을 이어 가거나 다시 허가되면 쓴 것으로 보고, 맡긴 채널은 편집자가 로그인해도 쓴 것으로 봅니다. 그동안 한 번도 쓰지 않으면 다음 자동 정리 때 삭제. 관리자가 차단하거나 이용자의 삭제 요청을 처리하면 그때 삭제`));
    // 기간을 정하지 않는 기록은 그 사실을 그대로 말한다(기간을 지어내지 않는다)
    expect(t).toContain(row("차단 기록", "관리자가 그 채널을 다시 허가해 차단을 풀 때까지. 차단한 채널이 다시 자동으로 허가되는 것을 막는 데 필요해 기간을 미리 정하지 않으며(법 제15조 제1항 제6호), 서비스를 끝내면 삭제. 삭제 요청으로 만든 차단 기록에는 채널 이름이 없음"));
    // 자동 허가 기준(하루 허가 수의 기본값) = 코드 상수(privacy-automated-decision-criteria)
    expect(t).toContain(`기본 ${num(AUTO_ALLOW_DEFAULT_CAP)}개 채널`);
    // 정리 작업 주기 = sweep 상수
    expect(t).toContain(`기록이 새로 쓰이면 ${num(SWEEP_DELAY_MS / MIN)}분 뒤에 돌고, 그 뒤로는 짧게 남는 기록(${["로그인 진행 정보", "로그인 기록", "거부 기록", "초대", "끝낸 맡긴 관계"].join("\u2060·\u2060")})이 남아 있는 동안 ${num(SWEEP_INTERVAL_MS / HOUR)}시간 간격으로 실행됩니다. 관리 기록처럼 오래 남는 기록만 남으면 가장 먼저 기간이 끝나는 때에 맞춰 실행됩니다.`);
  });

  it("쿠키 표: 이름 셋과 유지 기간 = 쿠키 Max-Age", async () => {
    const t = plainTables(await page());
    expect(t).toContain(row("<code>__Host-cdl_s</code>", "웹사이트 로그인 유지", `${num(SESSION_MAX_AGE / 3600)}시간`, "무작위 토큰(서버는 해시값만 보관)"));
    expect(t).toContain(row("<code>__Host-cdl_f</code>", "로그인 진행을 같은 브라우저로 묶어 위조 요청과 로그인 가로채기를 막음", `${num(FLOW_MAX_AGE / 60)}분`, "무작위 토큰"));
    expect(t).toContain(row("<code>__Host-cdl_flash</code>", "한 번만 보여 주는 안내(예: 로그아웃 완료)의 종류", `${num(FLASH_MAX_AGE)}초`, "안내 종류 코드(개인을 식별하는 값이 아님)"));
  });

  it("사실 대조: 웹 로그인은 기기 정보를 기록하지 않고, 앱 기기 표시는 앱 버전과 운영체제, IP 원문은 저장하지 않는다", async () => {
    const t = plainTables(await page());
    expect(t).toContain("앱 버전과 운영체제 이름");
    expect(t).toContain("웹사이트 로그인에는 기록하지 않습니다.");
    expect(t).toContain("IP 주소 원문은 저장하지 않습니다.");
    expect(t).toContain(`관리자가 적은 메모(${num(NOTE_MAX)}자 이내)`);
    // 옛 문구의 틀린 사실(웹이 브라우저 정보를 받는다, 사용자가 스스로 지울 수 있다)이 돌아오지 않는다
    expect(t).not.toContain("앱 버전이나 브라우저 같은 기기 정보");
    expect(t).not.toContain("스스로 지울 수 있습니다");
    // 국외 이전: 받는 자·국가를 단정하지 않는 범위·항목·기간
    expect(t).toContain(row("이전받는 자", "Cloudflare, Inc."));
    expect(t).toContain("미국 등 Cloudflare 데이터센터가 있는 국가");
    // 운영자가 고를 수 없다고 단정하지 않는다(저장 지역은 지정하지 않았을 뿐이다, privacy-abroad-country-unspecified)
    expect(t).not.toContain("미리 고를 수 없습니다");
    // 외부 기관·Cloudflare 정책은 누를 수 있는 https 링크다(legal-external-links)
    for (const href of ["https://www.kopico.go.kr/", "https://privacy.kisa.or.kr/", "https://www.spo.go.kr/", "https://ecrm.police.go.kr/", "https://www.cloudflare.com/privacypolicy/"]) {
      expect(t).toContain(`<a href="${href}" rel="noopener noreferrer">`);
    }
  });

  it("머리 요약 상자: main 안 section, 이름–값 dl, 요약은 본문을 대신하지 않는다는 문장", async () => {
    const t = await page();
    const box = /<section class="legal-summary" aria-labelledby="summary">([\s\S]*?)<\/section>/.exec(t)?.[1] ?? "";
    expect(box).toContain('<h2 id="summary">한눈에 보기</h2>');
    expect(box).toContain("<dl><dt>받는 정보</dt><dd>");
    expect(box).toContain(`<dt>문의</dt><dd><a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a></dd>`);
    expect(box).toContain(`웹 로그인은 ${num(WEB_TTL_MS / HOUR)}시간`);
    expect(box).toContain("이 요약은 본문을 대신하지 않습니다.");
    // 요약은 목차 앞, 목차는 첫 조 앞이다. 목차에 요약 절은 없다
    expect(t.indexOf('class="legal-summary"')).toBeLessThan(t.indexOf('class="toc toc-legal"'));
    expect(t.indexOf('class="toc toc-legal"')).toBeLessThan(t.indexOf('<h2 id="collect">'));
    expect(t).not.toContain('<li><a href="#summary">');
  });

  it("조 제목: 제1조부터 제16조까지 차례로, 괄호 제목 없음, 영구 앵커와 목차", async () => {
    const t = await page();
    const h2s = [...t.matchAll(/<h2 id="([a-z0-9-]+)">([^<]*)<\/h2>/g)].map((m) => [m[1] ?? "", m[2] ?? ""] as const).filter(([id]) => id !== "summary");
    expect(h2s.map(([id]) => id)).toEqual(["collect", "use", "keep", "destroy", "third-party", "entrust", "abroad", "cookie", "device", "rights", "children", "safety", "not-applicable", "contact", "remedy", "changes"]);
    h2s.forEach(([id, text], i) => {
      expect(text.startsWith(`제${i + 1}조 `)).toBe(true);
      expect(text).not.toMatch(/제\d+조 \(/);
      expect(untok(t).replaceAll("\u00a0", " ")).toContain(`<li><a href="#${id}">${text}</a></li>`);
    });
  });

  it("시행일은 time datetime이고 바뀐 점으로 가는 링크가 같은 줄에 있다", async () => {
    const t = await page();
    const privacy = LEGAL.find((p) => p.slug === "privacy");
    // 앱 오류 기록으로 수집 항목이 늘어 시행일을 2026-12-30으로 앞당긴 판이다(UI 개편 F2-M2 리뷰 D2, worker.md 구현 중 변경 126)
    expect(privacy?.effective).toBe("2026-12-30");
    expect(t).toContain(`<p class="meta">${COPY.effectiveLabel} <time class="num" datetime="2026-12-30">2026. 12. 30.</time> · <a href="#history">바뀐 점</a></p>`);
    expect(count(t, /<h3 id="history">/g)).toBe(1);
  });

  it("운영자는 개인 개발자, 연락처는 운영자 메일 하나뿐이다(저장소 주소 없음, ADR-0041)", async () => {
    const t = await page();
    expect(t).toContain("서비스는 개인 개발자가 운영합니다.");
    const mails = [...t.matchAll(/href="mailto:([^"]+)"/g)].map((m) => m[1]);
    expect(mails.length).toBeGreaterThan(0);
    expect(new Set(mails)).toEqual(new Set([COPY.contactEmail]));
    expect(await (await new Browser().get("/privacy")).text()).not.toContain("github.com");
  });

  it("게시 전 메모가 남지 않는다([확인 필요]·각주·초안 표지)", async () => {
    for (const p of ["/privacy", "/terms"]) {
      const t = await page(p);
      expect(t).not.toContain("확인 필요");
      expect(t).not.toContain("[^");
      expect(t).not.toContain("초안");
    }
  });
});

describe("/privacy/:version(처리방침 이전 판, 이슈 #338)", () => {
  const shown = (iso: string) => iso.split("-").map(Number).join(". ") + ".";
  const plain = (t: string) => untok(t).replaceAll("\u00a0", " ");

  it("이전 판은 실제로 시행된 두 판(2026. 12. 24.·2026. 12. 17.)이고 새 판부터다", () => {
    expect(LEGAL_PRIOR.map((p) => [p.slug, p.effective])).toEqual([
      ["privacy", "2026-12-24"],
      ["privacy", "2026-12-17"],
    ]);
    expect(LEGAL_PRIOR_PATHS).toEqual(["/privacy/2026-12-24", "/privacy/2026-12-17"]);
  });

  it.each(LEGAL_PRIOR_PATHS)("%s: 자격 없이 200, 색인하지 않음, 시행일, 위치 줄이 지금 판으로 잇는다, 그 판의 시행 문장", async (path) => {
    const res = await new Browser().get(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    // 지난 글이 검색 결과에서 지금 판과 겨루지 않는다: noindex, canonical·og 없음(sitemap·llms.txt에도 없다, seo.test)
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const t = plain(await res.text());
    expect(t).not.toContain('rel="canonical"');
    expect(t).not.toContain('property="og:');
    const date = path.slice("/privacy/".length);
    expect(h1Of(t)).toBe(COPY.privacyTitle);
    expect(t).toContain(`<p class="meta">${COPY.effectiveLabel} <time class="num" datetime="${date}">${shown(date)}</time> · <a href="#history">바뀐 점</a></p>`);
    expect(t).toContain(`<li><a href="/privacy">${COPY.privacyTitle}</a><span class="crumb-sep" aria-hidden="true">›</span></li><li><span aria-current="page">${COPY.effectiveLabel} ${shown(date)}</span></li>`);
    expect(t).toContain(`이 처리방침은 ${shown(date)}부터 시행합니다.`);
    // 머리글 구역은 지금 판과 같은 ‘문서’다
    expect(t).toMatch(/<a href="\/docs" aria-current="true">/);
  });

  it("지금 판 시행 전에도 이전 판에는 예정 변경 안내가 없다", async () => {
    vi.setSystemTime(Date.parse("2026-12-28T00:00:00+09:00"));
    expect(await (await new Browser().get("/privacy")).text()).toContain('id="legal-change-body"');
    for (const p of LEGAL_PRIOR_PATHS) expect(await (await new Browser().get(p)).text(), p).not.toContain('id="legal-change-body"');
  });

  it("지금 판의 바뀐 점 표에서 이전 판마다 그 판으로 가는 링크가 있고, 본문 끝(표 아래)에 승인 문구 틀의 이전 판 링크가 판마다 하나씩 새 판부터 있다", async () => {
    const t = plain(await (await new Browser().get("/privacy")).text());
    // 판마다 표의 적용 기간 칸 링크 하나 + 본문 끝 링크 하나
    expect(LEGAL_PRIOR_PATHS.map((p) => [p, count(t, new RegExp(`href="${p}"`, "g"))])).toEqual([
      ["/privacy/2026-12-24", 2],
      ["/privacy/2026-12-17", 2],
    ]);
    // 사용자 승인 문구(이슈 #338 결정 a, 12. 24. 판 줄은 2026-12-26 추가 승인): 한 글자도 바꾸지 않는다
    const links = [
      '<a href="/privacy/2026-12-24">이전 판 보기(2026. 12. 24. 시행)</a>',
      '<a href="/privacy/2026-12-17">이전 판 보기(2026. 12. 17. 시행)</a>',
    ];
    for (const link of links) {
      expect(count(t, new RegExp(link.replace(/[.()]/g, "\\$&"), "g"))).toBe(1);
      expect(t.indexOf(link)).toBeGreaterThan(t.lastIndexOf("</table>"));
    }
    expect(t.indexOf(links[0]!)).toBeLessThan(t.indexOf(links[1]!));
  });

  it("모르는 판은 HTML 404(값을 본문에 다시 쓰지 않는다), 끝 빗금은 정규 주소로 301", async () => {
    for (const p of ["/privacy/2026-12-18", "/privacy/2026-12-30", "/privacy/x"]) {
      const res = await new Browser().get(p);
      expect([p, res.status]).toEqual([p, 404]);
      if (p !== "/privacy/x") expect(await res.text()).not.toContain(p.slice("/privacy/".length));
    }
    const res = await exports.default.fetch(`${ORIGIN}/privacy/2026-12-17/`, { redirect: "manual" });
    expect([res.status, res.headers.get("Location")]).toEqual([301, "/privacy/2026-12-17"]);
  });
});

describe("/terms", () => {
  it("이용약관: 시행일 time, 요약 상자, 제1조부터 제21조와 부칙, 목차", async () => {
    const t = await (await new Browser().get("/terms")).text();
    expect(t).toContain(`<p class="meta">${COPY.effectiveLabel} <time class="num" datetime="2026-12-30">2026. 12. 30.</time> · <a href="#history">바뀐 점</a></p>`);
    // 약관에도 바뀐 점(시행일·주요 내용) 절이 있다: 제4조의 게시 자리(legal-change-notice-channel-inadequate, 4회차)
    expect(t).toContain(`<h3 id="history">바뀐 점</h3>`);
    // 용어는 화면과 같은 ‘사용 허가’ 하나다(term-iyong-vs-sayong-heoga), 화면 아래 글자는 ‘메뉴’가 아니다(terms-link-called-menu)
    const privacy = await (await new Browser().get("/privacy")).text();
    for (const page of [t, privacy]) expect(page).not.toContain("이용 허가");
    expect(t).not.toMatch(/가는 메뉴/);
    // 처리방침 바뀐 점 표의 첫 열은 적용 기간이다(첫 판은 끝난 날까지의 범위, privacy-history-date-column)
    expect(privacy).toMatch(/<th scope="col"[^>]*>적용 기간<\/th>/);
    expect(t).toContain('<section class="legal-summary" aria-labelledby="summary">');
    for (let i = 1; i <= 21; i++) {
      expect(count(t, new RegExp(`<h2 id="article-${i}">제${i}조 [^(<]`, "g"))).toBe(1);
      expect(t).toMatch(new RegExp(`<li><a href="#article-${i}">제${i}조[ \u00a0]`));
    }
    expect(t).toContain('<h2 id="addenda">부칙</h2>');
    // 날짜는 D49 형식이다(사이트 개편 5회차 legal-date-format-mixed)
    expect(t).toContain("이 약관은 2026. 12. 30.부터 시행합니다.");
    expect(t).not.toMatch(/\d{4}년 \d{1,2}월 \d{1,2}일/);
  });

  it("편집자 위임 상한과 초대 유효 기간 = 코드 상수", async () => {
    const t = await (await new Browser().get("/terms")).text();
    const num = (n: number) => `<span class="num">${n}</span>`;
    expect(t).toContain(`편집자를 ${num(EDITORS_MAX)}명까지 둘 수 있고, 한 편집자는 ${num(DELEGATIONS_MAX)}개 채널까지 맡을 수 있습니다.`);
    expect(t).toContain(`초대 주소는 만든 때부터 ${num(INVITE_TTL_MS / 86_400_000)}일 동안 유효하고 한 번만 쓸 수 있습니다.`);
  });

  it("책임 제한은 고의·중대한 과실을 빼고(약관규제법 제7조), 처리방침·라이선스 페이지로 링크한다", async () => {
    const t = await (await new Browser().get("/terms")).text();
    expect(t).toContain("다만 운영자에게 고의 또는 중대한 과실이 있는 경우는 그렇지 않습니다");
    expect(t).toContain('<a href="/privacy">개인정보 처리방침</a>');
    expect(t).toContain(`<a href="/licenses">${COPY.licensesTitle}</a>`);
    expect(t).not.toContain("github.com");
  });
});

describe("/licenses", () => {
  it("첫 문단 → 목차 → 항목마다 이름 없는 section(h2 + 한 줄 요약 dl + 접힌 고지 원문 pre lang=en)", async () => {
    const t = await (await new Browser().get("/licenses")).text();
    expect(t).toContain(`</h1><p>${COPY.licensesIntro}</p><nav class="toc" aria-labelledby="toc-title">`);
    expect(LICENSES.length).toBeGreaterThan(0);
    for (const l of LICENSES) {
      const f = LICENSE_FACTS[l.name];
      expect(t).toContain(`<li><a href="#${f.id}">${escapeHtml(l.name)}</a></li>`);
      expect(t).toContain(`<section><h2 id="${f.id}">${escapeHtml(l.name)}</h2><dl class="summary">`);
      // 고지 원문은 접힘 안에 둔다(긴 회색 상자가 페이지를 차지하지 않게, licenses-raw-markdown)
      expect(t).toContain(`<pre class="license" lang="en">${escapeHtml(l.text)}</pre></div></details><p class="toc-back"><a href="#toc-title">${COPY.tocBack}</a></p></section>`);
    }
  });

  it("한 줄 요약의 라이선스 이름과 버전은 원문 머리 글자와 같다(원천을 올리면 요약도 고친다)", () => {
    expect(Object.keys(LICENSE_FACTS).sort()).toEqual(LICENSES.map((l) => l.name).sort());
    for (const l of LICENSES) {
      const f = LICENSE_FACTS[l.name];
      expect(l.text.split("\n")[0]).toContain(f.version);
      expect(l.text).toContain(f.license);
    }
  });

  it("앱 자체의 라이선스가 맨 앞 절(#app)이고 저장소 주소·경로가 없다(K6)", async () => {
    const t = await (await new Browser().get("/licenses")).text();
    // 이름은 ‘앱 라이선스’다(머리글 사이트 이름과 같은 링크 이름을 피한다, docs-same-name-links)
    expect(t).toContain(`<section><h2 id="app">${COPY.appLicenseTitle}</h2>`);
    expect(t).toContain(`<li><a href="#app">${COPY.appLicenseTitle}</a></li>`);
    // 원문은 산문으로 그린다: 영어 본문(lang=en), 라이선스 이름은 h3, 그 아래 조항 제목은 h4(licenses-heading-levels), 첫 줄 고지(운영자 표기)만 한국어
    // 첫 줄의 영어 머리만 lang=en이고 운영자 표기는 한국어로 읽힌다(licenses-lang-mixed)
    expect(t).toMatch(/<div class="license-text" lang="en"><p lang="ko"><span lang="en">Required Notice: Copyright \d{4}<\/span> /);
    expect(t).toContain('<h3 lang="en">PolyForm Strict License 1.0.0</h3>');
    expect(t).toContain('<h4 lang="en">Acceptance</h4>');
    expect(t.match(/<div class="license-text"[\s\S]*?<\/div>/)?.[0].match(/<h3 /g)).toHaveLength(1);
    expect(t).toContain(`<p class="meta">${COPY.appLicenseNoticeNote}</p>`);
    expect(t.indexOf('id="app"')).toBeLessThan(t.indexOf('id="lucide"'));
    expect(APP_LICENSE).toContain("PolyForm Strict License 1.0.0");
    expect(t).not.toMatch(/Used in:|app\/src\/|github\.com\/chnu-kim/);
    expect([...t.matchAll(/ id="(app|lucide|hlsjs)"/g)].map((m) => m[1])).toEqual(["app", ...Object.values(LICENSE_FACTS).map((f) => f.id)]);
  });

  it("앱에 들어간 그 밖의 오픈소스: 목차 마지막 항목, 묶음마다 접힘(라이선스 · 첫 패키지 외 n개), 패키지 이름·버전·저작권 줄과 원문(terms-oss-notice-incomplete)", async () => {
    const t = await (await new Browser().get("/licenses")).text();
    const total = THIRD_PARTY.reduce((s, g) => s + g.packages.length, 0);
    expect(total).toBeGreaterThan(100);
    expect(t).toContain(`<li><a href="#${THIRD_PARTY_ID}">${COPY.thirdPartyTitle}</a></li></ul></nav>`);
    expect(t).toContain(`<h2 id="${THIRD_PARTY_ID}">${COPY.thirdPartyTitle}</h2><p>${COPY.thirdPartyIntro(total)}</p>`);
    expect(t.indexOf('id="hlsjs"')).toBeLessThan(t.indexOf(`id="${THIRD_PARTY_ID}"`));
    const sec = t.slice(t.indexOf(`id="${THIRD_PARTY_ID}"`));
    expect((sec.match(/<details class="disclosure">/g) ?? []).length).toBe(THIRD_PARTY.length);
    const g0 = THIRD_PARTY[0]!;
    expect(sec).toContain(escapeHtml(COPY.thirdPartySummary(g0.label ?? COPY.thirdPartyOther, g0.packages[0]!.name, g0.packages.length)));
    // 앱의 핵심 의존성과 화면 런타임이 목록에 있다
    const names = new Set(THIRD_PARTY.flatMap((g) => g.packages.map((p) => p.name)));
    for (const n of ["tauri", "tokio", "reqwest", "serde", "svelte", "@tauri-apps/api"]) expect(names.has(n), n).toBe(true);
    // 따로 절이 있는 Lucide·hls.js와 작업 공간 크레이트는 여기 없다
    for (const n of ["hls.js", "lucide", "chzzk-core", "chzzk-shell", "chzzk-app"]) expect(names.has(n), n).toBe(false);
    // 저작권 줄은 패키지 행에, 원문은 pre에(이스케이프되어)
    const withCopy = THIRD_PARTY.flatMap((g) => g.packages).find((p) => p.copyright.length > 0)!;
    expect(sec).toContain(`<span class="meta" lang="en">${escapeHtml(withCopy.copyright[0]!)}</span>`);
    expect(sec).toContain(`<pre class="license" lang="en">${escapeHtml(g0.body)}</pre>`);
  });

  it("원문 속 외부 주소는 글자 그대로이고 링크가 아니다", async () => {
    const t = await (await new Browser().get("/licenses")).text();
    const main = /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
    expect(main).not.toMatch(/<a href="https?:/);
  });
});
