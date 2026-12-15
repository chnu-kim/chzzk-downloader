// 읽기 페이지 `/help`·`/privacy`·`/licenses`(docs/design/system/web.md §10, 계약 §5): 읽기 척도·색인·자격 없음,
// 도움말의 모든 id가 응답에 있다, 처리방침의 보관 기간 숫자 = 코드 상수, 라이선스 원문이 비어 있지 않다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escapeHtml } from "../../src/core/html";
import { COPY } from "../../src/http/copy";
import { HELP } from "../../src/http/help.generated";
import { LICENSES } from "../../src/http/licenses.generated";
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

const PAGES = ["/help", "/privacy", "/licenses"] as const;
const TITLES: Readonly<Record<(typeof PAGES)[number], string>> = { "/help": COPY.helpTitle, "/privacy": COPY.privacyTitle, "/licenses": COPY.licensesTitle };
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

  it("로그인한 사람의 헤더: 채널 이름이 보이고 [로그인]이 없다", async () => {
    const { browser } = await webLoginHttp(fake, "b2");
    const t = await (await browser.get(path)).text();
    expect(t).toContain(`<span class="site-user">${FAKE_ACCOUNTS.b2.channelName}</span>`);
    expect(t).not.toContain('<a href="/#start">');
  });

  it("GET 말고 다른 메서드는 405", async () => {
    const res = await new Browser().send(`http://localhost:8787${path}`, { method: "POST" });
    expect(res.status).toBe(405);
  });
});

describe("/help", () => {
  it("첫 문단은 helpIntro이고 차례 링크가 모든 절을 가리킨다", async () => {
    const t = await (await new Browser().get("/help")).text();
    expect(t).toMatch(new RegExp(`</h1><p>${escapeHtml(COPY.helpIntro)}</p><nav aria-label="${COPY.helpToc}">`));
    for (const a of HELP) expect(t).toContain(`<li><a href="#${a.id}">${escapeHtml(a.title)}</a></li>`);
  });

  it("모든 HELP id가 h2에 있고, 접힘(details) 안에는 id가 없다", async () => {
    const t = await (await new Browser().get("/help")).text();
    expect(HELP.length).toBeGreaterThan(0);
    for (const a of HELP) expect(count(t, new RegExp(`<h2 id="${a.id}">`, "g"))).toBe(1);
    expect(t).not.toContain("<details");
    // id를 가진 요소는 h2뿐이다(본문 안내에 id가 새지 않는다)
    const main = /<main [^>]*>([\s\S]*)<\/main>/.exec(t)?.[1] ?? "";
    for (const m of main.matchAll(/<(\w+)[^>]* id="/g)) expect(m[1]).toBe("h2");
  });

  // 제품명 변경(0.6.0): Windows는 이름이 바뀌면 옛 앱을 덮어쓰지 않으므로 옛 앱을 지우라고 안내한다
  it("Windows 옛 앱 안내가 있고 새·옛 이름을 모두 말한다", async () => {
    const t = await (await new Browser().get("/help")).text();
    expect(t).toContain('<h2 id="windows-old-app">Windows에서 업데이트한 뒤 옛 앱이 남아 있을 때</h2>');
    const page = HELP.find((a) => a.id === "windows-old-app");
    expect(page).toBeDefined();
    expect(t).toContain("‘치지직 다운로더’");
    expect(t).toContain("‘VOD 클립 다운로더’");
    expect(t).toContain("앱 데이터까지 지우는 선택 항목이 보이면 켜지 마세요");
  });

  it("블록 모양: 단계는 ol.steps, 코드는 code.selectable", async () => {
    const t = await (await new Browser().get("/help")).text();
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

  it("보관 기간 숫자 = 코드 상수", async () => {
    const t = await (await new Browser().get("/privacy")).text();
    const p = COPY.privacy.keep;
    for (const line of [
      p.web(WEB_TTL_MS / HOUR),
      p.app(REFRESH_TTL_MS / DAY, SESSION_MAX_MS / DAY),
      p.revoked(REVOKED_KEEP_MS / DAY),
      p.allowed,
      p.blocked,
      p.denied(DENIED_KEEP_MS / DAY, DENIED_CAP),
      p.audit(AUDIT_CAP),
      p.flow(FLOW_TTL_MS / MIN),
    ]) {
      expect(t).toContain(`<li>${escapeHtml(line)}</li>`);
    }
  });

  it("받는 정보 절이 처음 로그인하면 허가 목록에 저장한다고 적고, 보관 기간 절이 허가·차단 목록을 말한다(allowlist-open.md §5.3)", async () => {
    const t = await (await new Browser().get("/privacy")).text();
    expect(t).toContain(escapeHtml(COPY.privacy.collect.body));
    expect(t).toContain("처음 로그인하면 채널 이름과 채널 ID를 사용 허가 목록에 저장합니다.");
    expect(t).toContain("허가가 빠질 때까지 남습니다.");
    expect(t).toContain("막는 동안 남습니다.");
  });

  it("상수는 모두 나누어떨어지는 값이다(소수점이 화면에 나오지 않는다)", () => {
    for (const [ms, unit] of [
      [WEB_TTL_MS, HOUR],
      [REFRESH_TTL_MS, DAY],
      [SESSION_MAX_MS, DAY],
      [REVOKED_KEEP_MS, DAY],
      [DENIED_KEEP_MS, DAY],
      [FLOW_TTL_MS, MIN],
    ] as const) {
      expect(Number.isInteger(ms / unit)).toBe(true);
    }
  });

  it("편집자 절의 보관 일수 = 코드 상수이고 쓰는 곳 절과 받지 않는 정보 절 사이에 있다", async () => {
    const t = await (await new Browser().get("/privacy")).text();
    expect(Number.isInteger(REVOKED_DELEGATION_KEEP_MS / DAY)).toBe(true);
    expect(Number.isInteger(INVITE_CLAIMED_KEEP_MS / DAY)).toBe(true);
    // 둘째 인자는 허가를 기다리는 청구의 보관 기간이다(지금은 같은 30일이라 인자를 바꿔 넣어도 통과하지 않게 함수 자체를 따로 본다)
    expect(t).toContain(`<h2>${COPY.privacy.editors.title}</h2><p>${escapeHtml(COPY.privacy.editors.body(REVOKED_DELEGATION_KEEP_MS / DAY, INVITE_CLAIMED_KEEP_MS / DAY))}</p>`);
    expect(COPY.privacy.editors.body(1, 2)).toContain("허가를 기다리는 동안");
    expect(COPY.privacy.editors.body(1, 2)).toMatch(/최대 2일 보관합니다.*1일 뒤 지워지고/);
    // 허가 행 없는 관리자로 맺은 관계는 관리자에서 빠져도 청소가 지우지 않는다(105 (마)): 처리방침이 그 예외와 지우는 길(연락처)을 말한다(106 (차) ⑥·⑦).
    // 당사자가 끝낼 길이 없으므로(강등된 주인은 로그인 못 하고 편집자 목록은 활성 위임만 보인다) "그만둘 때까지"라고 약속하지 않는다
    expect(COPY.privacy.editors.body(1, 2)).not.toContain("그만둘 때까지");
    expect(COPY.privacy.editors.body(1, 2)).toContain("관리자 채널이 주인이나 편집자로 맺은 관계는 그 채널이 관리자에서 빠지고 사용 허가도 없으면 더는 쓰이지 않지만, 바로 지워지지는 않습니다. 지우려면 아래 연락처로 알려 주세요.");
    expect(t.indexOf(`<h2>${COPY.privacy.use.title}</h2>`)).toBeLessThan(t.indexOf(`<h2>${COPY.privacy.editors.title}</h2>`));
    expect(t.indexOf(`<h2>${COPY.privacy.editors.title}</h2>`)).toBeLessThan(t.indexOf(`<h2>${COPY.privacy.exclude.title}</h2>`));
  });

  it("운영 주체는 개인 개발자, 연락처는 mailto 하나다(저장소 주소 없음, ADR-0041)", async () => {
    const t = await (await new Browser().get("/privacy")).text();
    expect(t).toContain(`<dt>${COPY.privacy.operatorLabel}</dt><dd>${COPY.privacy.operator}</dd>`);
    expect(t).toContain(`<dt>${COPY.privacy.contact.label}</dt><dd><a href="mailto:${COPY.contactEmail}">${COPY.contactEmail}</a></dd>`);
    expect(t).not.toContain("github.com");
  });

  it("받는 것·받지 않는 것·해외 서버·끊는 길 절이 있다", async () => {
    const t = await (await new Browser().get("/privacy")).text();
    const p = COPY.privacy;
    for (const h of [p.collect.title, p.use.title, p.editors.title, p.exclude.title, p.cookie.title, p.keep.title, p.abroad.title, p.cut.title, p.contact.title]) expect(t).toContain(`<h2>${h}</h2>`);
  });
});

describe("/licenses", () => {
  it("고지 원문이 비어 있지 않고 그대로 실린다", async () => {
    const t = await (await new Browser().get("/licenses")).text();
    expect(LICENSES.length).toBeGreaterThan(0);
    for (const l of LICENSES) {
      expect(l.text.length).toBeGreaterThan(100);
      expect(t).toContain(`<h2>${escapeHtml(l.name)}</h2><pre class="license">${escapeHtml(l.text)}</pre>`);
    }
    expect(t).toContain("ISC License");
  });

  it("Lucide와 hls.js 두 절이 순서대로 나오고 hls.js는 Apache-2.0 원문이다", async () => {
    const t = await (await new Browser().get("/licenses")).text();
    expect(LICENSES.map((l) => l.name)).toEqual(["Lucide", "hls.js"]);
    expect(t.indexOf("<h2>Lucide</h2>")).toBeGreaterThan(-1);
    expect(t.indexOf("<h2>hls.js</h2>")).toBeGreaterThan(t.indexOf("<h2>Lucide</h2>"));
    expect(t).toContain("Apache License, Version 2.0");
  });
});
