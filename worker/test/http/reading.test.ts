// 읽기 페이지 `/help`·`/privacy`·`/terms`·`/licenses`(docs/design/system/web.md §10, 계약 §5, ADR-0035·0039): 읽기 척도·색인·자격 없음,
// 도움말의 모든 id가 응답에 있다, 처리방침의 보관 기간 숫자 = 코드 상수(원천 site/legal/privacy.md의 {{상수}}), 라이선스 원문이 비어 있지 않다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escapeHtml } from "../../src/core/html";
import { COPY } from "../../src/http/copy";
import { DOCS_NAV } from "../../src/http/docs.generated";
import { HELP } from "../../src/http/help.generated";
import { LEGAL } from "../../src/http/legal.generated";
import { CONSTS } from "../../src/http/markup";
import { LICENSES } from "../../src/http/licenses.generated";
import { HELP_GROUPS, HELP_REPORT_ID, helpGroups } from "../../src/http/reading-view";
import { AUDIT_CAP, DENIED_CAP, DENIED_KEEP_MS } from "../../src/store/allowlist";
import { FLOW_TTL_MS } from "../../src/store/flows";
import { REFRESH_TTL_MS, SESSION_MAX_MS, WEB_TTL_MS } from "../../src/store/sessions";
import { INVITE_CLAIMED_KEEP_MS, REVOKED_DELEGATION_KEEP_MS } from "../../src/store/delegation";
import { REVOKED_KEEP_MS } from "../../src/store/sweep";
import { createFakeChzzk, FAKE_ACCOUNTS, type FakeChzzk } from "../fake-chzzk.mjs";
import { installFakeChzzk, type FakeNet } from "../network";
import { A1, B2 } from "../store/helpers";
import { allowedChannel, Browser, countingSend, h1Of, resetStore, useClock, webLoginHttp } from "./harness";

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

  it("공개 머리글: 설치·문서·도움말·내 기기(이 페이지만 aria-current), 바닥글에 읽기 페이지 셋과 고지", async () => {
    const t = await (await new Browser().get(path)).text();
    expect(t).toContain('<a href="/download">');
    expect(t).toContain('<a href="/me">');
    expect(t).not.toContain('href="/admin"');
    expect(t).not.toContain("/#start");
    expect(count(t, /aria-current="page"/g)).toBe(path === "/help" ? 1 : 0);
    const footer = /<footer[\s\S]*<\/footer>/.exec(t)?.[0] ?? "";
    for (const p of PAGES) expect(footer).toContain(`href="${p}">${TITLES[p]}</a></li>`);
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

describe("/help", () => {
  const helpText = async (): Promise<string> => (await new Browser().get("/help")).text();
  const sectionOf = (t: string, id: string): string => new RegExp(`<section class="help-topic" aria-labelledby="${id}">([\\s\\S]*?)</section>`).exec(t)?.[1] ?? "";

  it("h1 다음은 요지(helpIntro) 한 문단이고, 차례는 묶음 이름 + 절 링크다(묶음 순서 = HELP_GROUPS)", async () => {
    const t = await helpText();
    expect(t).toContain(`</h1><p class="lead">${escapeHtml(COPY.helpIntro)}</p><nav class="toc help-toc" aria-labelledby="help-toc-title"><p class="toc-title" id="help-toc-title">${COPY.helpToc}</p>`);
    const toc = /<nav class="toc help-toc"[\s\S]*?<\/nav>/.exec(t)?.[0] ?? "";
    const names = [...toc.matchAll(/<p class="toc-group" id="toc-([a-z]+)">([^<]+)<\/p><ul aria-labelledby="toc-\1">/g)].map((m) => [m[1], m[2]]);
    expect(names).toEqual(HELP_GROUPS.map((g) => [g.key, COPY.helpGroups[g.key]]));
    // 차례 링크는 모든 절을 한 번씩, 묶음 순서대로 가리킨다
    const hrefs = [...toc.matchAll(/<li><a href="#([a-z0-9-]+)">/g)].map((m) => m[1]);
    expect(hrefs).toEqual(HELP_GROUPS.flatMap((g) => g.ids));
    for (const a of HELP) expect(toc).toContain(`<li><a href="#${a.id}">${escapeHtml(a.title)}</a></li>`);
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
      expect(t).toContain(`<section class="help-topic" aria-labelledby="${a.id}"><h2 id="${a.id}">${escapeHtml(a.title)}</h2>`);
    }
    const order = [...t.matchAll(/<section class="help-topic" aria-labelledby="([a-z0-9-]+)">/g)].map((m) => m[1]);
    expect(order).toEqual(HELP_GROUPS.flatMap((g) => g.ids));
    expect(order.at(-1)).toBe(HELP_REPORT_ID);
    expect(t).not.toContain("<details");
    // id는 절 h2, 차례 이름(help-toc-title·toc-묶음), 표 caption(<id>-table-N)에만 있다(본문 안내에 id가 새지 않는다)
    const main = /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
    const allowed = new Set([...HELP.map((a) => a.id), "help-toc-title", ...HELP_GROUPS.map((g) => `toc-${g.key}`)]);
    for (const m of main.matchAll(/<(\w+)[^>]* id="([^"]+)"/g)) {
      const id = m[2] ?? "";
      if (/^[a-z0-9-]+-table-\d+$/.test(id)) continue;
      expect(allowed.has(id), id).toBe(true);
    }
  });

  it("문제 보고 절 말고는 절 끝마다 #report로 가는 링크가 하나 있다(원천에 같은 문단을 되풀이하지 않는다)", async () => {
    const t = await helpText();
    const report = HELP.find((a) => a.id === HELP_REPORT_ID);
    expect(report).toBeDefined();
    const link = `<p class="help-more"><a href="#${HELP_REPORT_ID}">${escapeHtml(`${COPY.helpGroups.report}: ${report?.title ?? ""}`)}</a></p>`;
    for (const a of HELP) {
      const body = sectionOf(t, a.id);
      if (a.id === HELP_REPORT_ID) expect(body).not.toContain('class="help-more"');
      else expect(body.endsWith(link), a.id).toBe(true);
    }
    // 옛 원천의 공통 끝 문단은 남지 않는다
    expect(t).not.toContain(escapeHtml(COPY.reportHelp));
  });

  it("문제 보고 절: 메일 주소가 글자 그대로 보이는 mailto 링크, 자주 묻는 질문·문서로 가는 길, 쿠키·비밀번호 경고", async () => {
    const body = sectionOf(await helpText(), HELP_REPORT_ID);
    expect(body).toContain(`<a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a>`);
    expect(body).toContain('<a href="/docs/faq">');
    expect(body).toContain('<a href="/docs">');
    expect(body).toContain("쿠키나 비밀번호를 절대 묻지 않습니다");
  });

  it("편집자·명령줄 절은 요약이고 문서 장으로 잇는다(spec-ia §3.3-2)", async () => {
    const t = await helpText();
    expect(sectionOf(t, "editors")).toContain('<a href="/docs/editors">');
    expect(sectionOf(t, "cli")).toContain('<a href="/docs/cli">');
    // 앱 오류 L2 링크의 주제 이름(app errors.test가 help/editors.md 첫 줄과 대조한다)
    expect(HELP.find((a) => a.id === "editors")?.title).toBe("다른 채널의 영상 받기");
  });

  it("macOS 절의 명령은 랜딩과 같은 글자다(COPY.macXattr = tauri.conf.json productName, spec-ia §3.3-4)", async () => {
    const body = sectionOf(await helpText(), "install-mac");
    expect(body).toContain(`<pre tabindex="0"><code class="selectable">${escapeHtml(COPY.macXattr)}</code></pre>`);
    expect(body).toContain(escapeHtml(COPY.macXattrNote));
  });

  it("끝에 문서 순서의 이전·다음이 있다(/help는 문서 목록의 한 칸이다)", async () => {
    const t = await helpText();
    const order = DOCS_NAV.flatMap((g) => g.items).filter((it) => it.href.startsWith("/docs/") || it.href === "/help");
    const i = order.findIndex((it) => it.href === "/help");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(t).toContain(`<nav class="pager" aria-label="${COPY.pagerNav}">`);
    const prev = order[i - 1];
    const next = order[i + 1];
    if (prev !== undefined) expect(t).toContain(`<a href="${prev.href}" rel="prev">`);
    if (next !== undefined) expect(t).toContain(`<a href="${next.href}" rel="next">`);
    // 이전·다음은 main의 마지막 자식이다
    expect(t).toMatch(/<\/nav><\/main>/);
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
  });

  it("블록 모양: 단계는 ol.steps, 코드는 code.selectable", async () => {
    const t = await helpText();
    const blocks = (HELP as readonly { readonly blocks: readonly { readonly t: string }[] }[]).flatMap((a) => a.blocks);
    const steps = blocks.filter((b) => b.t === "ol").length;
    expect(count(t, /<ol class="steps">/g)).toBe(steps);
    const pres = blocks.filter((b) => b.t === "pre").length;
    expect(count(t, /<pre tabindex="0"><code class="selectable">/g)).toBe(pres);
    // 번호 문자열이 박히지 않는다
    expect(t).not.toMatch(/<li>\s*\d+\.\s/);
  });
});

describe("/privacy", () => {
  const MIN = 60_000;
  const HOUR = 3_600_000;
  const DAY = 86_400_000;
  const num = (n: number) => `<span class="num">${n}</span>`;

  it("{{상수}} = 코드 상수(원천에서 나누어 계산한 값과 같다)", () => {
    expect(CONSTS).toEqual({
      WEB_SESSION_HOURS: WEB_TTL_MS / HOUR,
      APP_IDLE_DAYS: REFRESH_TTL_MS / DAY,
      APP_MAX_DAYS: SESSION_MAX_MS / DAY,
      REVOKED_KEEP_DAYS: REVOKED_KEEP_MS / DAY,
      DENIED_KEEP_DAYS: DENIED_KEEP_MS / DAY,
      DENIED_CAP,
      AUDIT_CAP,
      FLOW_TTL_MINUTES: FLOW_TTL_MS / MIN,
      DELEGATION_KEEP_DAYS: REVOKED_DELEGATION_KEEP_MS / DAY,
      INVITE_CLAIM_DAYS: INVITE_CLAIMED_KEEP_MS / DAY,
    });
  });

  it("보관 기간 줄의 숫자 = 코드 상수", async () => {
    const t = await (await new Browser().get("/privacy")).text();
    for (const line of [
      `<li>웹 로그인은 ${num(WEB_TTL_MS / HOUR)}시간 동안 유지됩니다.</li>`,
      `<li>앱 로그인은 쓰지 않으면 ${num(REFRESH_TTL_MS / DAY)}일 뒤에, 계속 써도 ${num(SESSION_MAX_MS / DAY)}일 뒤에는 끝납니다.</li>`,
      `<li>끊은 기기의 기록은 ${num(REVOKED_KEEP_MS / DAY)}일 동안 남습니다.</li>`,
      `<li>거부된 시도는 마지막 시도 뒤 ${num(DENIED_KEEP_MS / DAY)}일 동안, 채널 ${num(DENIED_CAP)}개까지 남습니다.</li>`,
      `<li>관리자가 허가를 바꾼 기록은 기간이 아니라 최근 ${num(AUDIT_CAP)}건까지 남습니다.</li>`,
      `<li>로그인을 진행하는 중의 정보는 ${num(FLOW_TTL_MS / MIN)}분 안에 지워집니다.</li>`,
    ]) {
      expect(t).toContain(line);
    }
    expect(t).toContain("허가가 빠질 때까지 남습니다.");
    expect(t).toContain("막는 동안 남습니다.");
    expect(t).toContain("처음 로그인하면 채널 이름과 채널 ID를 사용 허가 목록에 저장합니다.");
  });

  it("상수는 모두 나누어떨어지는 값이다(소수점이 화면에 나오지 않는다)", () => {
    for (const v of Object.values(CONSTS)) expect(Number.isInteger(v)).toBe(true);
  });

  it("편집자 절: 청구 보관 일수와 위임 기록 보관 일수가 각각의 상수이고, 쓰는 곳과 받지 않는 정보 사이에 있다", async () => {
    const t = await (await new Browser().get("/privacy")).text();
    expect(t).toContain(`최대 ${num(INVITE_CLAIMED_KEEP_MS / DAY)}일 보관합니다`);
    expect(t).toContain(`그만두면 ${num(REVOKED_DELEGATION_KEEP_MS / DAY)}일 뒤 지워지고`);
    // 원천이 두 상수를 바꿔 쓰지 않았다(지금은 같은 값이라 이름으로 본다)
    const editors = LEGAL.find((p) => p.slug === "privacy")?.blocks.find((b, i, all) => all[i - 1]?.t === "h2" && (all[i - 1] as { id: string }).id === "editors");
    expect(JSON.stringify(editors)).toMatch(/INVITE_CLAIM_DAYS.*DELEGATION_KEEP_DAYS/);
    // 허가 행 없는 관리자로 맺은 관계의 예외와 지우는 길(연락처)을 말하고 "그만둘 때까지"라고 약속하지 않는다(106 (차) ⑥·⑦)
    expect(t).toContain("바로 지워지지는 않습니다. 지우려면 아래 연락처로 알려 주세요.");
    expect(t).not.toContain("그만둘 때까지");
    expect(t.indexOf('<h2 id="use">')).toBeLessThan(t.indexOf('<h2 id="editors">'));
    expect(t.indexOf('<h2 id="editors">')).toBeLessThan(t.indexOf('<h2 id="exclude">'));
  });

  it("운영 주체는 개인 개발자, 연락처는 mailto 하나다(저장소 주소 없음, ADR-0041)", async () => {
    const t = await (await new Browser().get("/privacy")).text();
    const main = /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
    expect(main).toContain("개인 개발자가 운영합니다.");
    expect(main.match(/href="mailto:/g)).toHaveLength(1);
    expect(main).toContain(`<a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a>`);
    expect(t).not.toContain("github.com");
  });

  it("절 제목마다 영구 앵커 id, 시행일 줄, 이 페이지에서 목차", async () => {
    const t = await (await new Browser().get("/privacy")).text();
    for (const id of ["collect", "use", "editors", "exclude", "cookie", "keep", "abroad", "cut", "contact"]) {
      expect(count(t, new RegExp(`<h2 id="${id}">`, "g"))).toBe(1);
      expect(t).toContain(`<li><a href="#${id}">`);
    }
    expect(t).toContain(`<p class="meta">${COPY.effectiveLabel} <span class="num">`);
  });
});

describe("/terms", () => {
  it("이용약관: 시행일 줄과 조항 앵커", async () => {
    const t = await (await new Browser().get("/terms")).text();
    expect(t).toContain(`<p class="meta">${COPY.effectiveLabel} <span class="num">`);
    expect(t).toContain('<h2 id="article-1">');
  });
});
