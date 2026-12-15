// 읽기 페이지 `/help`·`/privacy`·`/terms`·`/licenses`(docs/design/system/web.md §10, 계약 §5, ADR-0035·0039): 읽기 척도·색인·자격 없음,
// 도움말의 모든 id가 응답에 있다, 처리방침의 보관 기간 숫자 = 코드 상수(원천 site/legal/privacy.md의 {{상수}}), 라이선스 원문이 비어 있지 않다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escapeHtml } from "../../src/core/html";
import { COPY } from "../../src/http/copy";
import { HELP } from "../../src/http/help.generated";
import { LEGAL } from "../../src/http/legal.generated";
import { CONSTS } from "../../src/http/markup";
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
