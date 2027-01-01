// wrangler dev E2E 실행기(docs/design/worker.md §12.3, 구현 중 변경 40·41, cicd.md 구현 중 변경 100).
// 가짜 치지직(node:http, 127.0.0.1:8788) + wrangler dev(127.0.0.1:8787, --env-file .dev.vars.example, 임시 폴더의 로컬 R2 씨앗)에
// 실제 HTTP로 웹·앱 로그인, 회전, 랜딩, 관리 POST(Origin 규칙), /update·/releases, 스로틀 키, release.mjs worker --check-only를 보내고
// Worker의 로그 줄에 카나리(비밀값)가 없는지 본다. 실제 비밀값 파일도, 실제 R2도, 실제 치지직도 쓰지 않는다. 값은 모두 합성이다.
//
// 종료 코드: 0 통과 · 1 판정 실패(단언) · 2 환경(포트 점유·씨앗 실패·wrangler 기동 실패·준비 시간 초과·전체 10분 초과)
//   전체 10분은 씨앗·check-only 같은 자식 프로세스까지 센다(모두 비동기 spawn, 호출마다 시간 제한 = min(개별 제한, 남은 예산)).
//   10분 초과·SIGINT·SIGTERM도 result.json에 exit 2와 abort(timeout|SIGINT|SIGTERM)를 써 두고 끝난다(프로세스 종료 코드는 신호면 130, 시간 초과면 2).
// 결과: target/ci/worker-e2e/{wrangler.log,result.json}. Linux·macOS 전용(프로세스 그룹째 끈다).
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { finished } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { listenLoopback } from "../../scripts/ci/loopback-port.mjs";
import { parseJsonc } from "../../scripts/ci/worker-config.mjs";
import { FAKE_ACCOUNTS } from "../test/fake-chzzk.mjs";
import {
  browserPostHeaders,
  checkEvents,
  childEnvFor,
  classifyLine,
  CookieJar,
  cookieAttrs,
  E2E_BIND_IP,
  E2E_BUCKET,
  E2E_ORIGIN,
  E2E_PORT,
  E2E_VERSIONS,
  extractCsrf,
  extractDownloadLinks,
  extractRowIds,
  loopbackStateOf,
  makeCanaries,
  parseDevVars,
  parseLoopbackLocation,
  parseReferrerPolicy,
  scanLogs,
  stripAnsi,
  wranglerDevArgs,
  wranglerR2PutArgs,
} from "../test/e2e-lib.mjs";
import { buildSeed, expectedArtifacts, sha256Hex, verifyKeys } from "../test/seed-release.mjs";
import { FAKE_HOST, FAKE_PORT, startFakeChzzkServer } from "./fake-chzzk-server.mjs";

class EnvError extends Error {}
class Fail extends Error {}

const WORKER = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(WORKER, "..");
const OUT = join(REPO, "target/ci/worker-e2e");
const WRANGLER_JS = join(WORKER, "node_modules/wrangler/bin/wrangler.js");
const TABLE = JSON.parse(readFileSync(join(REPO, "release/expected-artifacts.json"), "utf8"));
const DEV = parseDevVars(readFileSync(join(WORKER, ".dev.vars.example"), "utf8"));
const WRANGLER_VERSION = JSON.parse(readFileSync(join(REPO, "scripts/ci/tools.json"), "utf8")).tools.wrangler.version;
const FAKE_ORIGIN = `http://${FAKE_HOST}:${FAKE_PORT}`;

// 시나리오마다 다른 TEST-NET IP(스로틀 키 분리). start 한도는 IP당 E2E_START_RATE
const IP_ADMIN = "198.51.100.10";
const IP_B2 = "198.51.100.20";
const IP_C3 = "198.51.100.30";
const IP_CANCEL = "198.51.100.40";
// 위임(E09b·E16b): start 수는 IP당 b2 2 · c3 2 · c3B 1 (한도 3 이하)
const IP_DLG_B2 = "198.51.100.50";
const IP_DLG_C3 = "198.51.100.60";
const IP_DLG_C3B = "198.51.100.61";
// 자동 허가(E20~E22, 허용목록 자동 허가 명세 §6.4): 시나리오마다 start 두 번 이하
const IP_AUTO0 = "198.51.100.70";
const IP_AUTO1 = "198.51.100.71";
const IP_AUTO2 = "198.51.100.72";
const IP_AUTO3 = "198.51.100.73";
const IP_T4 = "203.0.113.7";
const IP_T4B = "203.0.113.8";
const IP_T6A = "2001:db8:7:7::1";
const IP_T6B = "2001:db8:7:7::2";
const IP_T6C = "2001:db8:7:8::1";

// E17이 요구하는 카나리 종류와 최소 수(2026-10-09 실측 103개: 루프백 전환 뒤 loginId·userCode 카나리가 없어졌다, worker.md 구현 중 변경 89 (자))
const REQUIRED_CANARY_LABELS = ["ip", "cookie.cdl_s", "cookie.cdl_f", "state", "sessionId", "csrf", "loginSecret", "loginVerifier", "grant", "loopState", "handle", "access", "refresh", "chzzk.code", "chzzk.token", "invite"];
const MIN_CANARIES = 100;

const LOOPBACK_PATH = "/chzzk-downloader/login"; // src/core/loopback.ts LOOPBACK_PATH
const LATEST = E2E_VERSIONS[E2E_VERSIONS.length - 1];
const ID = (k) => FAKE_ACCOUNTS[k].channelId;
const enc = new TextEncoder();
const dec = new TextDecoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");

// ---- 단언 ----

function must(cond, what) {
  if (!cond) throw new Fail(what);
}
function isStatus(res, want, what) {
  if (res.status !== want) throw new Fail(`${what}: 기대 ${want}, 실제 ${res.status}`);
}
const json = (res) => JSON.parse(res.text());
function sameBytes(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

// ---- 상태 ----

const canaries = makeCanaries();
const releaseLog = []; // { path, status, hasLocation }
let fakeServer = null;
let wrangler = null;
let TMP = null;
let seed = null;
let sums = null; // 0.2.0의 SHA256SUMS: file → sha256

const registerCookies = (setCookies) => {
  for (const line of setCookies) {
    const { name, value } = cookieAttrs(line);
    if (value.length >= 6) canaries.add("secret", `cookie.${name}`, value);
  }
};
const registerBundle = (b) => {
  canaries.add("secret", "access", b.accessToken);
  canaries.add("secret", "refresh", b.refreshToken);
};
// 관리·랜딩 페이지의 세션 id(로그의 sessionIdPrefix 6자는 전체 id와 맞지 않는다)
const harvestSessionIds = (html) => {
  for (const m of html.matchAll(/action="\/(?:admin|me)\/sessions\/([A-Za-z0-9_-]+)\/revoke"/g)) if (m[1].length >= 6) canaries.add("path", "sessionId", m[1]);
};

// ---- HTTP ----

/** 한 요청(리디렉트를 따르지 않는다). jar가 있으면 우리 출처에만 Cookie를 싣고 Set-Cookie를 받는다 */
async function req(method, url, { headers = {}, body, jar, ip } = {}) {
  const u = new URL(url, E2E_ORIGIN);
  const h = new Headers(headers);
  if (ip) h.set("CF-Connecting-IP", ip);
  const ours = u.origin === E2E_ORIGIN;
  if (jar && ours) {
    const c = jar.header();
    if (c) h.set("Cookie", c);
  }
  let res;
  try {
    res = await fetch(u, { method, headers: h, body, redirect: "manual", signal: AbortSignal.timeout(10_000) });
  } catch (e) {
    // 준비 뒤 wrangler가 죽었으면 판정이 아니라 환경(종료 코드 2)
    if (ours && wrangler?.isDone()) throw new EnvError(`wrangler dev가 도중에 끝났다(${e?.name ?? "Error"})\n${tail(wrangler.lines, 30)}`);
    throw e;
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (ours) {
    const sc = res.headers.getSetCookie();
    if (sc.length > 0) {
      registerCookies(sc);
      jar?.apply(sc);
    }
    if (u.pathname.startsWith("/releases/")) releaseLog.push({ path: u.pathname, status: res.status, hasLocation: res.headers.has("location") });
  }
  return { status: res.status, headers: res.headers, bytes, text: () => dec.decode(bytes) };
}

const jsonPost = (path, obj, o = {}) => req("POST", path, { ...o, headers: { "Content-Type": "application/json", ...(o.headers ?? {}) }, body: JSON.stringify(obj) });
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

/** 브라우저처럼 페이지를 받는다: { res, status, url, policy, html } */
async function browserGet(jar, path) {
  const res = await req("GET", path, { jar });
  const html = res.text();
  harvestSessionIds(html);
  return { res, status: res.status, url: new URL(path, E2E_ORIGIN).toString(), policy: parseReferrerPolicy(res.headers.get("referrer-policy")), html };
}

/**
 * 페이지의 폼을 보낸다. Origin·Sec-Fetch-Site는 그 페이지의 Referrer-Policy로 Fetch 표준 규칙을 따라 계산한다(undici는 Origin을
 * 싣지 않는다, 구현 중 변경 40 (아)). o.policy: 정책 덮어쓰기, o.headers: 헤더 패치(null이면 뺀다), o.contentType, o.ip
 */
function browserPost(jar, page, action, fields = {}, o = {}) {
  const target = new URL(action, page.url).toString();
  const headers = { ...browserPostHeaders({ documentUrl: page.url, referrerPolicy: o.policy ?? page.policy, targetUrl: target }), "Content-Type": o.contentType ?? "application/x-www-form-urlencoded" };
  for (const [k, v] of Object.entries(o.headers ?? {})) {
    if (v === null) delete headers[k];
    else headers[k] = v;
  }
  return req("POST", target, { headers, body: new URLSearchParams(fields).toString(), jar, ip: o.ip });
}

const pageCsrf = (page, what) => {
  const c = extractCsrf(page.html);
  must(c !== null, `${what}: csrf 입력이 하나가 아니다`);
  canaries.add("secret", "csrf", c);
  return c;
};

/** 인가 주소(가짜 치지직)를 받아 콜백 URL을 낸다. 웹 start·로그인 [계속]의 303에서 이어진다 */
async function authorizeToCallback(res) {
  isStatus(res, 303, "인가로 보내는 응답");
  const loc = res.headers.get("location") ?? "";
  must(loc.startsWith(`${FAKE_ORIGIN}/account-interlock?`), "인가 주소가 가짜 치지직이 아니다");
  const q = new URL(loc).searchParams;
  must(q.get("clientId") === DEV.CHZZK_CLIENT_ID, "인가 주소의 clientId가 .dev.vars.example 값과 다르다");
  must(q.get("redirectUri") === DEV.CHZZK_REDIRECT_URI, "인가 주소의 redirectUri가 등록된 콜백과 다르다");
  const state = q.get("state") ?? "";
  canaries.add("secret", "state", state);
  const r = await req("GET", loc);
  isStatus(r, 302, "가짜 치지직 인가");
  const cb = r.headers.get("location") ?? "";
  must(cb.startsWith(`${E2E_ORIGIN}/auth/callback?`), "콜백 주소가 등록된 콜백이 아니다");
  return cb;
}

/**
 * 콜백을 연다. 이용약관 동의 화면으로 보내면(시행일부터, ADR-0802) 화면을 열어 동의하고 그 답의 응답을 돌려준다.
 * 이 E2E는 실제 시각으로 돌아 시행 전에는 콜백 응답 그대로다
 */
async function openCallback(cb, jar) {
  const callback = await req("GET", cb, { jar });
  if (callback.headers.get("location") !== "/auth/terms") return callback;
  must(jar.has("cdl_f") && !jar.has("cdl_s"), "동의 전에 흐름 쿠키가 없거나 세션 쿠키가 있다");
  const page = await browserGet(jar, "/auth/terms");
  isStatus(page, 200, "이용약관 동의 화면");
  const field = (n) => new RegExp(`name="${n}" value="([^"]+)"`).exec(page.html)?.[1] ?? "";
  return browserPost(jar, page, "/auth/terms", { flow: field("flow"), version: field("version"), age: "yes", terms: "yes", choice: "agree" });
}

// ---- 앱 로그인 ----

/** 앱 수신기 흉내: 127.0.0.1 임의 포트의 1회용 HTTP 서버. 받은 요청을 기록하고 200 text/plain으로 답한다(값은 출력하지 않는다) */
async function startReceiver() {
  const hits = [];
  const server = http.createServer((rq, rs) => {
    hits.push({ method: rq.method, url: rq.url, host: rq.headers.host });
    rs.writeHead(200, { "Content-Type": "text/plain" });
    rs.end("ok");
  });
  // Worker /auth/start가 fetch bad port를 거부하고 이 스크립트도 fetch로 붙으므로, 막힌 포트는 피해서 받는다
  const port = await listenLoopback(server);
  let closed = false;
  const close = () =>
    closed
      ? Promise.resolve()
      : new Promise((res) => {
          closed = true;
          server.close(() => res());
          server.closeAllConnections?.();
        });
  return { port, hits, close };
}

async function appStart(ip, port = 49152) {
  const loginSecret = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const loginVerifier = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(loginSecret))));
  canaries.add("secret", "loginSecret", loginSecret);
  canaries.add("secret", "loginVerifier", loginVerifier);
  const res = await jsonPost("/auth/start", { port, loginVerifier, client: "app/0.1.0 e2e" }, { ip });
  const flow = { res, status: res.status, loginSecret, verifier: loginVerifier, port, body: null };
  if (res.status === 201) {
    flow.body = json(res);
    canaries.add("path", "handle", flow.body.loginUrl.split("/").pop());
  }
  return flow;
}

/** 콜백 303이 앱 수신기로 가는지 확인하고, 그 주소를 수신기에 실제로 연다(앱이 받는 것과 같다). grant·state를 카나리에 넣는다 */
async function followLoopback(flow, callback, receiver) {
  isStatus(callback, 303, "콜백");
  must(parseReferrerPolicy(callback.headers.get("referrer-policy")) === "no-referrer", "루프백 303의 Referrer-Policy가 no-referrer가 아니다");
  const cleared = callback.headers.getSetCookie().some((c) => /^cdl_f=; Max-Age=0/.test(c));
  must(cleared, "루프백 303이 흐름 쿠키를 지우지 않았다");
  const location = callback.headers.get("location") ?? "";
  const loop = parseLoopbackLocation(location);
  must(loop !== null, "콜백의 Location이 루프백 주소 모양이 아니다");
  must(loop.port === receiver.port, "루프백 포트가 start 때 보낸 포트와 다르다");
  must(loop.state === (await loopbackStateOf(flow.verifier)), "루프백 state가 loginVerifier에서 나온 값과 다르다");
  canaries.add("secret", "grant", loop.grant);
  canaries.add("secret", "loopState", loop.state);
  const r = await req("GET", location);
  isStatus(r, 200, "앱 수신기");
  must(receiver.hits.length === 1, `수신기 요청 ${receiver.hits.length}개(필요 1)`);
  const hit = receiver.hits[0];
  must(hit.url === `${LOOPBACK_PATH}?grant=${loop.grant}&state=${loop.state}`, "수신기가 받은 경로·쿼리가 기대와 다르다");
  must(hit.host === `127.0.0.1:${loop.port}`, "수신기가 받은 Host가 127.0.0.1:<포트>가 아니다");
  return loop;
}

/** 앱 로그인 전 과정: 수신기 → start → 확인 페이지 → [계속] → 인가 → 콜백 → 루프백 → redeem */
async function appLogin(account, ip) {
  fakeServer.fake.state.account = account;
  const receiver = await startReceiver();
  let flow;
  let jar;
  let callback;
  let loop;
  try {
    flow = await appStart(ip, receiver.port);
    isStatus(flow.res, 201, `앱 start(${account})`);
    jar = new CookieJar();
    const loginPath = new URL(flow.body.loginUrl).pathname;
    const page = await browserGet(jar, loginPath);
    isStatus(page, 200, "확인 페이지");
    must(!page.html.includes("확인 코드"), "확인 페이지에 확인 코드 문구가 남았다");
    const cont = await browserPost(jar, page, loginPath);
    const cb = await authorizeToCallback(cont);
    callback = await openCallback(cb, jar);
    loop = await followLoopback(flow, callback, receiver);
  } finally {
    await receiver.close();
  }
  const redeemRes = await jsonPost("/auth/redeem", { grant: loop.grant, loginSecret: flow.loginSecret });
  isStatus(redeemRes, 200, "redeem");
  const redeem = json(redeemRes);
  if (redeem.status === "ok") registerBundle(redeem);
  return { flow, jar, callback, loop, redeem };
}

// ---- 환경 ----

async function assertPortFree(port, host) {
  return new Promise((resolveFn, rejectFn) => {
    const s = net.createServer();
    s.once("error", (e) => {
      if (e.code === "EADDRINUSE") rejectFn(new EnvError(`포트 ${port}(${host})를 다른 프로세스가 쓰고 있다. 다른 worktree의 wrangler dev·pnpm dev·channel-id-check를 끄고 다시 돌린다`));
      else if (e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT") resolveFn("absent");
      else rejectFn(e);
    });
    s.listen({ port, host, exclusive: true }, () => s.close(() => resolveFn("free")));
  });
}

const tail = (lines, n) => lines.slice(-n).join("\n");

function childEnv() {
  // 허용 목록: CLOUDFLARE_*·GITHUB_* 등은 넘기지 않는다
  return childEnvFor({ tmpRoot: TMP, parentEnv: process.env });
}

const TOTAL_BUDGET_MS = 600_000;
let DEADLINE = Date.now() + TOTAL_BUDGET_MS;
const activeChildren = new Set();

/** 호출마다 시간 제한 = min(개별 제한, 남은 전체 예산). 예산이 없으면 환경 오류 */
function budgetMs(limit) {
  const left = DEADLINE - Date.now();
  if (left <= 0) throw new EnvError("전체 10분을 넘었다");
  return Math.min(limit, left);
}

/** 자식을 비동기로 돌린다(spawnSync는 이벤트 루프를 막아 watchdog이 못 돈다). 시간 제한이 지나면 프로세스 그룹째 끈다 */
function runChild(cmd, args, { cwd, env, timeout, onStdout = () => {} }) {
  return new Promise((resolveRun) => {
    const child = spawn(cmd, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    activeChildren.add(child);
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      stdout += d;
      onStdout(stdout);
    });
    child.stderr.on("data", (d) => (stderr += d));
    const killGroup = () => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // 이미 끝났다
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup();
    }, timeout);
    const done = (status) => {
      clearTimeout(timer);
      activeChildren.delete(child);
      resolveRun({ status, stdout, stderr, timedOut });
    };
    child.on("error", () => done(null));
    child.on("close", (code) => done(code));
  });
}

function killActiveChildren() {
  for (const c of activeChildren) {
    try {
      process.kill(-c.pid, "SIGKILL");
    } catch {
      // 이미 끝났다
    }
  }
}

/** 로컬 R2에 씨앗을 넣는다. 같은 폴더를 동시에 쓰면 SQLITE_READONLY로 실패해 하나씩 순서대로 넣는다 */
async function seedR2(persist, seedDir) {
  let i = 0;
  for (const [key, bytes] of seed) {
    const file = join(seedDir, String(i++));
    writeFileSync(file, bytes);
    const r = await runChild(process.execPath, [WRANGLER_JS, ...wranglerR2PutArgs({ key, file, persistTo: persist })], { cwd: WORKER, env: childEnv(), timeout: budgetMs(60_000) });
    if (r.status !== 0) throw new EnvError(`R2 씨앗 실패: ${key}(${r.timedOut ? "시간 초과" : `상태 ${r.status}`})\n${tail(stripAnsi(`${r.stdout}\n${r.stderr}`).split(/\r?\n/), 20)}`);
  }
}

function startWrangler(args) {
  mkdirSync(OUT, { recursive: true });
  const log = createWriteStream(join(OUT, "wrangler.log"));
  const lines = [];
  const child = spawn(process.execPath, [WRANGLER_JS, ...args], { cwd: WORKER, env: childEnv(), detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const feed = (stream) => {
    let buf = "";
    stream.setEncoding("utf8");
    stream.on("data", (d) => {
      buf += d;
      const parts = buf.split(/\r?\n/);
      buf = parts.pop() ?? "";
      for (const p of parts) {
        const s = stripAnsi(p);
        lines.push(s);
        log.write(`${s}\n`);
      }
    });
    stream.on("end", () => {
      if (buf !== "") {
        const s = stripAnsi(buf);
        lines.push(s);
        log.write(`${s}\n`);
      }
    });
  };
  feed(child.stdout);
  feed(child.stderr);
  let done = false;
  const exited = new Promise((r) =>
    child.once("close", (code, signal) => {
      done = true;
      log.end();
      // 파일에 마지막 줄까지 쓰인 뒤에 끝난 것으로 본다(곧 process.exit한다)
      finished(log).then(
        () => r({ code, signal }),
        () => r({ code, signal }),
      );
    }),
  );
  const kill = (sig) => {
    try {
      process.kill(-child.pid, sig);
    } catch {
      // 이미 끝났다
    }
  };
  return {
    lines,
    exited,
    isDone: () => done,
    async stop() {
      if (done) return;
      kill("SIGTERM");
      const t = setTimeout(() => kill("SIGKILL"), 10_000);
      await exited;
      clearTimeout(t);
    },
  };
}

/** /health가 이번 실행의 논스를 말할 때만 준비(8787을 다른 프로세스가 쓰면 그 응답은 논스가 다르다, 구현 중 변경 40 (라)) */
async function waitReady(nonce, w) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (w.isDone()) throw new EnvError(`wrangler dev가 준비 전에 끝났다\n${tail(w.lines, 30)}`);
    try {
      const r = await fetch(`${E2E_ORIGIN}/health`, { signal: AbortSignal.timeout(2000) });
      if (r.status === 200) {
        const j = await r.json();
        if (j?.ok === true && j.build === nonce && !("bootstrap" in j)) return j;
      }
    } catch {
      // 아직 뜨지 않았다
    }
    await sleep(250);
  }
  throw new EnvError(`wrangler dev 준비 시간 초과(60초)\n${tail(w.lines, 30)}`);
}

async function runCheckOnly(version, build) {
  const r = await runChild(process.execPath, [join(REPO, "scripts/ci/release.mjs"), "worker", "--check-only", "--base", E2E_ORIGIN, "--version", version, "--build", build], {
    env: { PATH: process.env.PATH ?? "", CI_VERIFY_TOKEN: DEV.CI_VERIFY_TOKEN },
    timeout: budgetMs(120_000),
  });
  if (r.timedOut) throw new EnvError(`release.mjs worker --check-only(${version}) 시간 초과`);
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

/**
 * 앱의 진짜 로그인·업데이트 코드(crates/shell/tests/worker_compat.rs)를 이 Worker에 붙인다(site-compat gate, cicd.md 구현 중 변경 133).
 * 앱이 찍은 확인 페이지 주소를 브라우저 몫으로 열어 앱의 루프백 수신기까지 따라간다
 */
async function realApp() {
  fakeServer.fake.state.account = "b2";
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|HOME|CARGO_.*|RUSTUP_.*|RUSTC.*|RUST_.*|AWS_LC_.*)$/.test(k)));
  let found;
  const url = new Promise((r) => (found = r));
  const child = runChild("cargo", ["test", "--locked", "-p", "chzzk-shell", "--test", "worker_compat", "--", "--ignored", "--nocapture", "--test-threads=1"], {
    cwd: REPO,
    env: { ...env, CHZZK_COMPAT_BASE: E2E_ORIGIN, CHZZK_COMPAT_OLD: E2E_VERSIONS[0], CHZZK_COMPAT_LATEST: LATEST },
    timeout: budgetMs(180_000),
    onStdout: (s) => {
      const m = /LOGIN_URL (\S+)\r?\n/.exec(s);
      if (m) found(m[1]);
    },
  });
  const secrets = [];
  const finish = async (why) => {
    const r = await child;
    let out = `${r.stdout}\n${r.stderr}`;
    for (const s of secrets) out = out.replaceAll(s, "***");
    must(r.status === 0 && r.stdout.includes("COMPAT_OK"), `${why}(${r.timedOut ? "시간 초과" : `상태 ${r.status}`})\n${tail(out.split(/\r?\n/), 30)}`);
  };
  const loginUrl = await Promise.race([url, child.then(() => null)]);
  if (loginUrl === null) return finish("앱 코드가 로그인 주소를 내기 전에 끝났다");
  must(loginUrl.startsWith(`${E2E_ORIGIN}/auth/login/`), "앱이 연 주소가 이 Worker의 확인 페이지가 아니다");
  const loginPath = new URL(loginUrl).pathname;
  canaries.add("path", "handle", loginPath.split("/").pop());
  secrets.push(loginPath);
  const jar = new CookieJar();
  const page = await browserGet(jar, loginPath);
  isStatus(page, 200, "확인 페이지");
  const cb = await authorizeToCallback(await browserPost(jar, page, loginPath));
  const callback = await openCallback(cb, jar);
  isStatus(callback, 303, "콜백");
  const location = callback.headers.get("location") ?? "";
  const loop = parseLoopbackLocation(location);
  must(loop !== null, "콜백의 Location이 루프백 주소 모양이 아니다");
  canaries.add("secret", "grant", loop.grant);
  canaries.add("secret", "loopState", loop.state);
  isStatus(await req("GET", location), 200, "진짜 앱 수신기");
  return finish("앱 코드의 로그인·갱신·업데이트 확인이 실패했다");
}

/** xtask verify처럼 CI 토큰으로 R2 키를 받는다: ok(바이트) · missing(404) · infra(그 밖) */
async function xtaskGet(path, token) {
  const r = await req("GET", path, { headers: bearer(token) });
  if (r.status === 200) return { kind: "ok", bytes: r.bytes };
  if (r.status === 404) return { kind: "missing" };
  return { kind: "infra", status: r.status };
}

// ---- 시나리오 ----

const S = { nonce: "", flowA: null, csrfA: null, b2: null, c3: null, jarA: new CookieJar(), dlg: { b2A: null, c3A: null, jarC: null }, auto: { d4A: null }, jarAuto: null };

// 초대 주소의 토큰(경로에 실려 wrangler 요청 줄에는 찍힌다: handle처럼 path 카나리다)
const inviteToken = (url) => new URL(url).pathname.split("/").pop();
/** 주인(b2)이 새 초대를 만든다 → { token, path } */
async function makeInvite() {
  const res = await jsonPost("/api/editors/invite", {}, { headers: bearer(S.dlg.b2A) });
  isStatus(res, 200, "초대 만들기");
  const url = json(res).inviteUrl;
  must(typeof url === "string" && url.startsWith(`${E2E_ORIGIN}/invite/cdi_`), "초대 주소가 우리 출처의 /invite/cdi_로 시작하지 않는다");
  const token = inviteToken(url);
  canaries.add("path", "invite", token);
  return { token, path: `/invite/${token}` };
}
const meOf = async (access) => {
  const r = await req("GET", "/api/me", { headers: bearer(access) });
  isStatus(r, 200, "/api/me");
  return json(r);
};
const flashSet = (res, kind) => res.headers.getSetCookie().some((l) => l.startsWith(`cdl_flash=${kind}`));

/** 정적 자산(worker/public)이 실제로 붙는 헤더로 나가는가. 영상과 없는 이름은 Worker가 답한다(web.md 구현 중 변경 65) */
async function staticAssets(html) {
  const IMMUTABLE = "public, max-age=31536000, immutable";
  const pick = (re, what) => {
    const m = re.exec(html)?.[0];
    must(m !== undefined, `랜딩에 ${what} 주소가 없다`);
    return m;
  };
  for (const [path, type, cache] of [
    [pick(/\/assets\/site\.[0-9a-f]{16}\.css/, "스타일시트"), "text/css; charset=utf-8", IMMUTABLE],
    [pick(/\/assets\/icon\.[0-9a-f]{16}\.svg/, "아이콘"), "image/svg+xml", IMMUTABLE],
    [pick(/\/assets\/og\.[0-9a-f]{16}\.png/, "공유 그림"), "image/png", IMMUTABLE],
    [pick(/\/assets\/shot-[a-z-]+\.[0-9a-f]{16}\.webp/, "앱 화면 그림"), "image/webp", IMMUTABLE],
    ["/favicon.ico", null, "public, max-age=86400"],
  ]) {
    const r = await req("GET", path);
    isStatus(r, 200, path);
    const got = r.headers.get("content-type");
    must(type === null ? /^image\/(x-icon|vnd\.microsoft\.icon)$/.test(got ?? "") : got === type, `${path}의 Content-Type이 ${got}`);
    must(r.headers.get("cache-control") === cache, `${path}의 Cache-Control이 ${r.headers.get("cache-control")}`);
    must(r.headers.get("x-content-type-options") === "nosniff", `${path}에 nosniff가 없다`);
  }
  // 랜딩과 문서가 가리키는 에셋은 모두 있다
  const pages = [html, ...(await Promise.all(["/docs", "/docs/start"].map(async (p) => (await req("GET", p)).text())))];
  for (const path of new Set(pages.flatMap((t) => t.match(/\/assets\/[a-z0-9.-]+\.[a-z0-9]+/g) ?? []))) isStatus(await req("GET", path), 200, path);
  // 영상은 Worker가 정적 자산에서 읽어 낸다. Safari는 부분 요청에 206이 아니면 재생하지 않는다
  const clip = /\/assets\/flow-light\.[0-9a-f]{16}\.mp4/.exec(pages.join(""))?.[0];
  must(clip !== undefined, "문서에 영상 주소가 없다");
  const part = await req("GET", clip, { headers: { Range: "bytes=0-1" } });
  isStatus(part, 206, clip);
  must(/^bytes 0-1\/[1-9][0-9]{3,}$/.test(part.headers.get("content-range") ?? "") && part.bytes.length === 2, `${clip}의 부분 응답이 다르다`);
  must(part.headers.get("content-type") === "video/mp4" && part.headers.get("cache-control") === IMMUTABLE, `${clip}의 헤더가 다르다`);
  for (const path of ["/assets/site.0000000000000000.css", "/_headers"]) isStatus(await req("GET", path), 404, path);
}

const scenarios = [
  [
    "E00-ports",
    async () => {
      for (const [port, host] of [[E2E_PORT, E2E_BIND_IP], [E2E_PORT, "::1"], [FAKE_PORT, FAKE_HOST]]) await assertPortFree(port, host);
      // 검출기가 실제로 걸리는지(카나리가 든 줄을 놓치면 이후의 "위반 0"이 의미가 없다)
      const probe = makeCanaries();
      probe.add("secret", "probe", `probe-${crypto.randomUUID()}`);
      const bad = scanLogs([`{"event":"x","level":"info","route":"${probe.list()[0].value}"}`], probe);
      must(bad.violations.length === 1, "로그 카나리 검출기가 심은 값을 잡지 못한다");
    },
  ],
  [
    "E01-seed",
    async () => {
      const cfg = parseJsonc(readFileSync(join(WORKER, "wrangler.jsonc"), "utf8"));
      must(cfg.r2_buckets?.[0]?.bucket_name === E2E_BUCKET, "wrangler.jsonc의 R2 버킷 이름이 E2E_BUCKET과 다르다");
      // 매니페스트 url 출처 = 이 Worker의 PUBLIC_ORIGIN(운영의 정상 상태). 다르면 /update가 출처를 맞춰 다시 쓴다(worker.md 구현 중 변경 103)
      seed = await buildSeed(TABLE, E2E_VERSIONS, { base: E2E_ORIGIN });
      sums = new Map();
      for (const line of dec.decode(seed.get(`releases/${LATEST}/SHA256SUMS`)).split("\n")) {
        const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
        if (m) sums.set(m[2], m[1]);
      }
      // 기대값은 release/expected-artifacts.json 표에서 계산한다(산출물 + updater .sig = SHA256SUMS 항목, 키 목록에서 SHA256SUMS·manifest.json 둘을 뺀 수)
      const wantSums = verifyKeys(TABLE, LATEST, false).length - 2;
      must(sums.size === wantSums, `SHA256SUMS 항목 ${sums.size}개, 기대 ${wantSums}개(출처: release/expected-artifacts.json의 ${LATEST} 산출물과 .sig)`);
      mkdirSync(join(TMP, "seed"), { recursive: true });
      await seedR2(join(TMP, "persist"), join(TMP, "seed"));
      // 버전마다 verifyKeys(latest 아님) + previous 하나, 그리고 releases/latest.json 하나
      const wantSeed = E2E_VERSIONS.reduce((n, v) => n + verifyKeys(TABLE, v, false).length + 1, 0) + 1;
      must(seed.size === wantSeed, `씨앗 객체 ${seed.size}개, 기대 ${wantSeed}개(출처: release/expected-artifacts.json × E2E_VERSIONS ${E2E_VERSIONS.join("·")}의 verifyKeys + previous + latest.json)`);
    },
  ],
  [
    "E02-boot",
    async () => {
      try {
        fakeServer = await startFakeChzzkServer();
      } catch (e) {
        throw new EnvError(String(e?.message ?? e)); // 8788 경합(E00 확인 뒤 다른 프로세스가 잡음)은 환경
      }
      S.nonce = `e2e-${Date.now().toString(36)}${Math.floor(Math.random() * 1679616).toString(36).padStart(4, "0")}`;
      wrangler = startWrangler(wranglerDevArgs({ persistTo: join(TMP, "persist"), buildId: S.nonce, fakeOrigin: fakeServer.origin }));
      const health = await waitReady(S.nonce, wrangler);
      must(Number.isInteger(health.schema) && health.schema >= 1, "/health의 schema가 1 이상의 정수가 아니다");
      // 로그 줄은 준비 직후 조금 늦게 들어올 수 있다
      for (let i = 0; i < 20 && !wrangler.lines.some((l) => l.includes("Using secrets defined in .dev.vars.example")); i++) await sleep(150);
      must(wrangler.lines.some((l) => l.includes("Using secrets defined in .dev.vars.example")), "wrangler가 .dev.vars.example을 쓴다는 줄이 없다");
      const banner = wrangler.lines.map((l) => /wrangler (\d+\.\d+\.\d+)/.exec(l)?.[1]).find((v) => v !== undefined);
      must(banner === WRANGLER_VERSION, `wrangler 버전 ${banner ?? "(배너 없음)"} ≠ tools.json ${WRANGLER_VERSION}`);
      if (process.env.CI === "true") must(!wrangler.lines.some((l) => l.includes("LEAK_SENTINEL")), "wrangler 로그에 LEAK_SENTINEL이 있다(실제 비밀값 파일을 읽었다)");
      // 고정 카나리(.dev.vars.example의 비밀값, 합성 채널 이름·ID)
      canaries.add("secret", "clientSecret", DEV.CHZZK_CLIENT_SECRET);
      canaries.add("secret", "ciToken", DEV.CI_VERIFY_TOKEN);
      for (const a of Object.values(FAKE_ACCOUNTS)) {
        canaries.add("secret", "channelName", a.channelName);
        canaries.add("path", "channelId", a.channelId);
      }
      // 스로틀용 합성 IP(§14 "IP 원문" 금지). 요청 줄·배너에는 클라이언트 IP가 찍히지 않아 비밀 종류다. 127.0.0.1은 배너에 찍혀 넣지 않는다
      for (const ip of [IP_ADMIN, IP_B2, IP_C3, IP_CANCEL, IP_DLG_B2, IP_DLG_C3, IP_DLG_C3B, IP_T4, IP_T4B, IP_T6A, IP_T6B, IP_T6C]) canaries.add("secret", "ip", ip);
    },
  ],
  [
    "E03-origin-guard",
    async () => {
      const r = await req("GET", `http://${E2E_BIND_IP}:${E2E_PORT}/health`);
      isStatus(r, 503, "127.0.0.1로 들어온 /health");
      const j = json(r);
      must(j.ok === false && j.code === "config_error", "127.0.0.1로 들어온 /health가 config_error가 아니다");
    },
  ],
  [
    "E04-web-admin",
    async () => {
      fakeServer.fake.state.account = "a1";
      const jar = S.jarA;
      const anon = await browserGet(jar, "/");
      await staticAssets(anon.html);
      isStatus(anon, 200, "비로그인 랜딩");
      // 랜딩은 설치 파일 페이지로 잇고 SHA-256 표는 /download가 맡는다(web.md §15-40)
      must(anon.html.includes('href="/download"'), "랜딩에 설치 파일 링크가 없다");
      must(!/[0-9a-f]{64}/.test(anon.html), "랜딩에 SHA-256 값이 있다");
      // 설치 파일은 로그인 없이 보이고 쿠키 없이 받는다(구현 중 변경 113)
      const anonFiles = await browserGet(jar, "/download");
      isStatus(anonFiles, 200, "비로그인 설치 파일");
      const anonLinks = extractDownloadLinks(anonFiles.html);
      const anonWant = expectedArtifacts(TABLE, LATEST).filter((a) => a.kind !== "app-tar").length;
      must(anonLinks.length === anonWant, `비로그인 다운로드 링크 ${anonLinks.length}개, 기대 ${anonWant}개`);
      // extractDownloadLinks는 파일 확인 표(해시가 있는 행)의 파일 이름으로 운영체제별 표의 받기 링크를 찾는다: 그 링크가 있어야 한다
      for (const l of anonLinks) must(anonFiles.html.split(`href="${l.href}"`).length - 1 >= 1, `비로그인 운영체제 표에 ${l.file} 링크가 없다`);
      const anonDl = await req("GET", anonLinks[0].href);
      isStatus(anonDl, 200, "쿠키 없이 받기");
      must((await sha256Hex(anonDl.bytes)) === anonLinks[0].sha256, "쿠키 없이 받은 파일이 표의 sha256과 다르다");
      isStatus(await req("GET", "/releases/latest.json"), 401, "자격 없이 latest.json");
      // 웹 로그인은 내 기기(/me)에서 한다(ADR-0043). 랜딩에는 로그인 폼이 없다
      must(!anon.html.includes('action="/auth/web/start"'), "랜딩에 웹 로그인 폼이 있다");
      const anonMe = await browserGet(jar, "/me");
      isStatus(anonMe, 200, "비로그인 내 기기");
      must(anonMe.html.includes('action="/auth/web/start"'), "비로그인 내 기기에 웹 로그인 폼이 없다");
      const start = await browserPost(jar, anonMe, "/auth/web/start", {}, { ip: IP_ADMIN });
      must(jar.has("cdl_f"), "웹 start가 흐름 쿠키를 주지 않았다");
      const cb = await authorizeToCallback(start);
      const callback = await openCallback(cb, jar);
      isStatus(callback, 303, "웹 콜백");
      must(new URL(callback.headers.get("location") ?? "", E2E_ORIGIN).pathname === "/me", "웹 콜백이 /me로 보내지 않았다");
      const sessionLine = callback.headers.getSetCookie().map(cookieAttrs).find((c) => c.name === "cdl_s");
      must(sessionLine !== undefined, "웹 콜백이 세션 쿠키를 주지 않았다");
      for (const a of ["httponly", "samesite=lax", "path=/", "max-age=43200"]) must(sessionLine.attrs.includes(a), `세션 쿠키 속성 ${a}가 없다`);
      must(!sessionLine.attrs.includes("secure"), "dev 세션 쿠키에 secure가 있다(http라 브라우저가 버린다)");
      must(!jar.has("cdl_f"), "웹 콜백 뒤에도 흐름 쿠키가 남았다");
      const home = await browserGet(jar, "/me");
      isStatus(home, 200, "로그인 내 기기");
      must(home.policy === "same-origin", "내 기기의 Referrer-Policy가 same-origin이 아니다");
      const csp = home.res.headers.get("content-security-policy") ?? "";
      must(csp.includes(`form-action 'self' ${FAKE_ORIGIN}`), "CSP form-action에 가짜 치지직 출처가 없다");
      must(home.html.includes('href="/admin"'), "관리자 내 기기에 /admin 링크가 없다");
      // 설치 파일 표는 /download에 있고 쿠키를 보지 않는다(로그인해도 같은 표)
      const landing = await browserGet(jar, "/download");
      isStatus(landing, 200, "로그인한 브라우저의 설치 파일");
      const links = extractDownloadLinks(landing.html);
      // 설치 파일 페이지는 사람이 받는 설치 파일만 보인다: updater 전용 산출물(app-tar)은 표에 없다
      const wantLinks = expectedArtifacts(TABLE, LATEST).filter((a) => a.kind !== "app-tar").length;
      must(links.length === wantLinks, `다운로드 링크 ${links.length}개, 기대 ${wantLinks}개(출처: release/expected-artifacts.json의 ${LATEST} 산출물 중 app-tar 제외)`);
      for (const l of links) {
        must(l.href.startsWith(`/releases/${LATEST}/`), "다운로드 링크가 최신 버전이 아니다");
        must(sums.get(l.file) === l.sha256, "다운로드 표의 sha256이 씨앗의 SHA256SUMS와 다르다");
      }
      S.csrfA = pageCsrf(home, "내 기기");
      const dl = await req("GET", links[0].href, { jar });
      isStatus(dl, 200, "웹 쿠키로 받기");
      must(dl.bytes.length === 1024 && (await sha256Hex(dl.bytes)) === sums.get(links[0].file), "웹 쿠키로 받은 파일이 씨앗과 다르다");
      // 쿠키는 보지 않는다: 자격 없는 요청과 같은 401
      isStatus(await req("GET", "/releases/latest.json", { jar }), 401, "웹 쿠키로 latest.json");
    },
  ],
  [
    "E05-admin-origin",
    async () => {
      const jar = S.jarA;
      const page = await browserGet(jar, "/admin");
      isStatus(page, 200, "/admin");
      must(page.policy === "same-origin", "/admin의 Referrer-Policy가 same-origin이 아니다");
      const csrf = pageCsrf(page, "/admin");
      // 첫 동작: 자동 허가를 끈다(하루 상한 0). 이 뒤의 시나리오(E09 c3 거부·E09b 초대 거부·E10 허가)는 관리자만 허가하던 때의 기대 그대로다.
      // 새 채널을 자동 허가하는 시나리오는 끝(E20~E22)에서 연다
      const closed = await browserPost(jar, page, "/admin/auto-allow", { csrf, cap: "0" });
      isStatus(closed, 303, "자동 허가 끄기(상한 0)");
      const d4 = { csrf, channelId: ID("d4") };
      isStatus(await browserPost(jar, page, "/admin/allow", d4, { policy: "no-referrer" }), 403, "Origin: null");
      isStatus(await browserPost(jar, page, "/admin/allow", d4, { headers: { Origin: null } }), 403, "Origin 없음");
      isStatus(await browserPost(jar, page, "/admin/allow", d4, { headers: { "Sec-Fetch-Site": "cross-site" } }), 403, "Sec-Fetch-Site: cross-site");
      isStatus(await browserPost(jar, page, "/admin/allow", { ...d4, csrf: "A".repeat(43) }), 403, "틀린 csrf");
      isStatus(await browserPost(jar, page, "/admin/allow", d4, { contentType: "text/plain" }), 415, "form이 아닌 Content-Type");
      const ok = await browserPost(jar, page, "/admin/allow", { csrf, channelId: ID("b2"), note: "e2e" });
      isStatus(ok, 303, "Origin 정상 허용 POST");
      must(new URL(ok.headers.get("location") ?? "", E2E_ORIGIN).pathname === "/admin", "허용 POST가 /admin으로 보내지 않았다");
      const after = await browserGet(jar, "/admin");
      must(after.html.includes(ID("b2")), "허용 뒤 /admin에 b2가 없다");
      must(!after.html.includes(ID("d4")), "거부된 POST인데 d4가 허용목록에 있다");
    },
  ],
  [
    // 차단 확인 페이지(예전의 허가 빼기, D54): 상태를 바꾸지 않는 GET. URL에 채널 ID가 실리는 quiet 경로라 Worker 로그는 0줄이다(E17이 확인한다)
    "E05b-disallow-confirm",
    async () => {
      const jar = S.jarA;
      const page = await browserGet(jar, `/admin/${ID("b2")}/disallow`);
      isStatus(page, 200, "차단 확인 페이지");
      must(page.html.includes('action="/admin/disallow"'), "확인 페이지에 최종 POST 폼이 없다");
      must(page.html.includes(`name="channelId" value="${ID("b2")}"`), "확인 페이지의 채널 ID 숨은 입력이 없다");
      must(!page.html.includes("<script"), "확인 페이지에 <script가 있다");
      pageCsrf(page, "확인 페이지");
      // 허가에도 차단에도 없는 채널도 연다(상한에 걸린 낯선 채널을 미리 막을 수 있다). 이미 차단된 채널의 멱등 303은 E21이 본다
      const none = await req("GET", `/admin/${ID("d4")}/disallow`, { jar });
      isStatus(none, 200, "허가에도 차단에도 없는 채널의 확인 페이지");
      // 로그인하지 않으면 처음 화면으로
      const anon = await req("GET", `/admin/${ID("b2")}/disallow`);
      isStatus(anon, 303, "비로그인의 확인 페이지");
      must(new URL(anon.headers.get("location") ?? "", E2E_ORIGIN).pathname === "/me", "비로그인이 /me로 보내지 않았다");
      // GET은 아무것도 바꾸지 않았다: 허가 목록에 b2가 그대로 있다
      must((await browserGet(jar, "/admin")).html.includes(ID("b2")), "확인 페이지를 연 뒤 /admin에서 b2가 사라졌다");
    },
  ],
  [
    "E06-app-b2",
    async () => {
      fakeServer.fake.state.account = "b2";
      const receiver = await startReceiver();
      let flow;
      let callback;
      let loop;
      const jar = new CookieJar();
      try {
        flow = await appStart(IP_B2, receiver.port);
        isStatus(flow.res, 201, "앱 start");
        must(JSON.stringify(Object.keys(flow.body).sort()) === JSON.stringify(["expiresAt", "loginUrl"]), "start 응답의 키가 expiresAt·loginUrl뿐이 아니다");
        must(flow.body.loginUrl.startsWith(`${E2E_ORIGIN}/auth/login/`), "loginUrl이 PUBLIC_ORIGIN 아래가 아니다");
        const loginPath = new URL(flow.body.loginUrl).pathname;
        const page = await browserGet(jar, loginPath);
        isStatus(page, 200, "확인 페이지");
        must(page.policy === "same-origin", "확인 페이지의 Referrer-Policy가 same-origin이 아니다");
        const csp = page.res.headers.get("content-security-policy") ?? "";
        must(csp.includes(`form-action 'self' ${FAKE_ORIGIN} http://127.0.0.1:*`), "확인 페이지 CSP의 form-action에 가짜 치지직과 루프백 출처가 없다");
        must(!page.html.includes("확인 코드"), "확인 페이지에 확인 코드 문구가 남았다");
        isStatus(await browserPost(jar, page, loginPath, {}, { policy: "no-referrer" }), 403, "Origin: null [계속]");
        const cont = await browserPost(jar, page, loginPath);
        const cb = await authorizeToCallback(cont);
        must(jar.has("cdl_f"), "[계속]이 흐름 쿠키를 주지 않았다");
        isStatus(await browserPost(jar, page, loginPath), 409, "같은 흐름의 두 번째 [계속]");
        callback = await openCallback(cb, jar);
        loop = await followLoopback(flow, callback, receiver);
        must(!jar.has("cdl_f"), "완료 뒤에도 흐름 쿠키가 남았다");
      } finally {
        await receiver.close();
      }
      const r1 = await jsonPost("/auth/redeem", { grant: loop.grant, loginSecret: flow.loginSecret });
      isStatus(r1, 200, "redeem#1");
      const b = json(r1);
      must(b.status === "ok" && b.channelId === ID("b2") && b.isAdmin === false, "redeem#1이 b2(비관리자)의 ok가 아니다");
      must(b.accessToken.startsWith("cda_") && b.refreshToken.startsWith("cdr_"), "토큰 접두가 cda_/cdr_가 아니다");
      registerBundle(b);
      S.b2 = { A0: b.accessToken, R0: b.refreshToken };
      const r2 = await jsonPost("/auth/redeem", { grant: loop.grant, loginSecret: flow.loginSecret });
      isStatus(r2, 404, "redeem#2");
      must(json(r2).code === "not_found", "redeem#2의 code가 not_found가 아니다");
      const me = await req("GET", "/api/me", { headers: bearer(S.b2.A0) });
      isStatus(me, 200, "/api/me");
      must(json(me).channelId === ID("b2"), "/api/me의 channelId가 b2가 아니다");
    },
  ],
  [
    "E06c-crash-report",
    async () => {
      // 크래시 보고(UI 개편 F2-M1, AC-F2-08): 합성 본문 POST → 201 → 관리자 조회 1행(받은 날 + 같은 필드)
      const report = { format: 1, appVersion: "0.17.0", os: "linux", osVersion: "unknown", arch: "x86_64", kind: "panic", location: "crates/shell/src/manager.rs:1" };
      isStatus(await jsonPost("/api/crash", report), 401, "토큰 없는 크래시 보고");
      isStatus(await jsonPost("/api/crash", report, { headers: bearer(S.b2.A0) }), 201, "크래시 보고");
      isStatus(await req("GET", "/admin/crash"), 403, "익명 관리자 조회");
      const r = await req("GET", "/admin/crash", { jar: S.jarA });
      isStatus(r, 200, "관리자 조회");
      const rows = json(r).reports;
      must(Array.isArray(rows) && rows.length === 1, "관리자 조회가 1행이 아니다");
      const { day, ...rest } = rows[0];
      must(/^\d{4}-\d{2}-\d{2}$/.test(day) && JSON.stringify(rest) === JSON.stringify(report), "관리자 조회 행이 보낸 본문과 다르다");
    },
  ],
  [
    "E06b-app-outdated",
    async () => {
      // 옛 앱(v0.1.1) 대응: 포트 없는 start는 201 미끼, 안내 페이지, poll 비석
      const decoy = await jsonPost("/auth/start", { pollVerifier: b64url(crypto.getRandomValues(new Uint8Array(32))), client: "app/0.1.1 e2e" });
      isStatus(decoy, 201, "옛 앱 start");
      const d = json(decoy);
      must(/^[A-Za-z0-9_-]{22}$/.test(d.loginId), "미끼 loginId가 22자 b64url이 아니다");
      must(d.userCode === "UPDA-TE22", "미끼 userCode가 UPDA-TE22가 아니다");
      must(d.pollIntervalMs === 30000, "미끼 pollIntervalMs가 30000이 아니다");
      const handle = d.loginUrl.split("/").pop();
      must(/^[A-Za-z0-9_-]{22}$/.test(handle), "미끼 loginUrl의 handle이 22자 b64url이 아니다");
      const page = await browserGet(new CookieJar(), new URL(d.loginUrl).pathname);
      isStatus(page, 200, "미끼 안내 페이지");
      must(page.html.includes("앱 업데이트 필요"), "안내 페이지에 업데이트 문구가 없다");
      const poll = await jsonPost("/auth/poll", {});
      isStatus(poll, 404, "poll 비석");
      must(json(poll).code === "app_outdated", "poll 비석의 code가 app_outdated가 아니다");
    },
  ],
  [
    "E07-release-app",
    async () => {
      const { A0 } = S.b2;
      const latest = seed.get("releases/latest.json");
      const up = await req("GET", "/update/0.1.0", { headers: bearer(A0) });
      isStatus(up, 200, "/update/0.1.0");
      must(sameBytes(up.bytes, latest), "/update/0.1.0의 본문이 씨앗 latest.json과 다르다");
      isStatus(await req("GET", `/update/${LATEST}`, { headers: bearer(A0) }), 204, `/update/${LATEST}`);
      isStatus(await req("GET", "/update/0.3.0", { headers: bearer(A0) }), 204, "/update/0.3.0");
      const dmg = expectedArtifacts(TABLE, LATEST).find((a) => a.kind === "dmg").file;
      const path = `/releases/${LATEST}/${dmg}`;
      const seedBytes = seed.get(`releases/${LATEST}/${dmg}`);
      const full = await req("GET", path, { headers: bearer(A0) });
      isStatus(full, 200, "dmg 전체");
      must(full.headers.get("content-length") === "1024", "dmg Content-Length가 1024가 아니다");
      must(!full.headers.has("content-encoding"), "dmg에 Content-Encoding이 있다");
      must((await sha256Hex(full.bytes)) === sums.get(dmg), "dmg의 sha256이 SHA256SUMS와 다르다");
      const part = await req("GET", path, { headers: { ...bearer(A0), Range: "bytes=0-9" } });
      isStatus(part, 206, "Range 0-9");
      must(part.headers.get("content-range") === "bytes 0-9/1024", "Content-Range가 bytes 0-9/1024가 아니다");
      must(sameBytes(part.bytes, seedBytes.slice(0, 10)), "Range 본문이 씨앗의 앞 10바이트와 다르다");
      const bad = await req("GET", path, { headers: { ...bearer(A0), Range: "bytes=2000-2100" } });
      isStatus(bad, 416, "범위 밖 Range");
      must(bad.headers.get("content-range") === "bytes */1024", "416의 Content-Range가 bytes */1024가 아니다");
      const head = await req("HEAD", path, { headers: bearer(A0) });
      isStatus(head, 200, "HEAD");
      must(head.bytes.length === 0 && head.headers.get("content-length") === "1024", "HEAD가 본문 없이 Content-Length 1024를 주지 않았다");
      const etag = full.headers.get("etag");
      must(etag !== null, "dmg 응답에 ETag가 없다");
      isStatus(await req("GET", path, { headers: { ...bearer(A0), "If-None-Match": etag } }), 304, "If-None-Match");
      isStatus(await req("GET", "/releases/latest.json", { headers: bearer(A0) }), 403, "앱 토큰으로 latest.json");
      isStatus(await req("GET", `/releases/${LATEST}/previous`, { headers: bearer(A0) }), 403, "앱 토큰으로 previous");
    },
  ],
  [
    "E08-rotation",
    async () => {
      const rotate = (token) => jsonPost("/auth/refresh", { refreshToken: token });
      const ok = async (token, what) => {
        const r = await rotate(token);
        isStatus(r, 200, what);
        const b = json(r);
        registerBundle(b);
        return b;
      };
      const code = async (token, want, what) => {
        const r = await rotate(token);
        isStatus(r, 401, what);
        must(json(r).code === want, `${what}: code가 ${want}가 아니다`);
      };
      const { R0 } = S.b2;
      const g1 = await ok(R0, "R0 회전");
      const g1b = await ok(R0, "R0 다시(60초 안 복구)");
      must(g1b.refreshToken !== g1.refreshToken, "복구가 같은 토큰을 다시 냈다");
      const g2 = await ok(g1b.refreshToken, "복구된 자식 회전");
      await code(R0, "session_revoked", "R0 재사용");
      await code(g1.refreshToken, "session_expired", "지워진 옛 자식");
      const me = await req("GET", "/api/me", { headers: bearer(g2.accessToken) });
      isStatus(me, 401, "재사용 뒤 마지막 access");
      must(json(me).code === "session_revoked", "마지막 access의 code가 session_revoked가 아니다");
    },
  ],
  [
    "E09-denied-c3",
    async () => {
      const r = await appLogin("c3", IP_C3);
      must(r.redeem.status === "denied" && r.redeem.channelName === FAKE_ACCOUNTS.c3.channelName, "redeem이 c3 denied가 아니다");
    },
  ],
  [
    "E09b-invite-denied",
    async () => {
      // 거부 → 청구 → (E10) 관리자 [허가] → 자동 완성. 새 계정 없이 한 번에 지난다
      const b = await appLogin("b2", IP_DLG_B2);
      must(b.redeem.status === "ok", "b2 앱 로그인이 ok가 아니다");
      S.dlg.b2A = b.redeem.accessToken;
      const t1 = await makeInvite();
      fakeServer.fake.state.account = "c3";
      const jar = new CookieJar();
      const page = await browserGet(jar, t1.path);
      isStatus(page, 200, "비로그인 초대 페이지");
      must(page.html.includes(FAKE_ACCOUNTS.b2.channelName), "초대 페이지에 주인 이름이 없다");
      must(page.html.includes(`action="${t1.path}/start"`), "초대 페이지에 로그인 폼이 없다");
      must(!page.html.includes("<script"), "초대 페이지에 <script가 있다");
      must(page.res.headers.get("x-robots-tag") === "noindex", "초대 페이지가 noindex가 아니다");
      const start = await browserPost(jar, page, `${t1.path}/start`, {}, { ip: IP_DLG_C3 });
      const cb = await authorizeToCallback(start);
      const callback = await openCallback(cb, jar);
      isStatus(callback, 303, "초대 콜백(거부)");
      const to = new URL(callback.headers.get("location") ?? "", E2E_ORIGIN);
      must(to.pathname === "/auth/done" && to.searchParams.get("r") === "denied", "거부 콜백이 /auth/done?r=denied로 보내지 않았다");
      const done = await browserGet(jar, `${to.pathname}${to.search}`);
      isStatus(done, 200, "거부 페이지");
      must(done.html.includes("초대는 기록해 두었습니다.") && done.html.includes(`‘${FAKE_ACCOUNTS.b2.channelName}’`), "거부 페이지에 초대 줄이 없다");
      const me = await meOf(S.dlg.b2A);
      must(me.editors.length === 1 && me.editors[0].channelId === ID("c3") && me.editors[0].status === "pending", "주인의 editors에 기다리는 c3가 하나 없다");
      must(me.pendingInviteUntil === null, "청구된 초대인데 pendingInviteUntil이 null이 아니다");
      const admin = await browserGet(S.jarA, "/admin");
      isStatus(admin, 200, "/admin");
      must(admin.html.includes(`초대받음 · ‘${FAKE_ACCOUNTS.b2.channelName}’`), "관리 화면에 초대 꼬리표가 없다");
    },
  ],
  [
    "E10-allow-c3",
    async () => {
      const jar = S.jarA;
      const page = await browserGet(jar, "/admin");
      isStatus(page, 200, "/admin");
      must(page.html.includes(ID("c3")), "거부 목록에 c3가 없다");
      must(!page.html.includes("<script"), "/admin에 <script가 있다(이스케이프 실패)");
      const csrf = pageCsrf(page, "/admin");
      const allow = await browserPost(jar, page, `/admin/denied/${ID("c3")}/allow`, { csrf });
      isStatus(allow, 303, "거부 목록에서 허용");
      const r = await appLogin("c3", IP_C3);
      must(r.redeem.status === "ok" && r.redeem.channelId === ID("c3"), "허용 뒤 c3 로그인이 ok가 아니다");
      S.c3 = { A: r.redeem.accessToken, R: r.redeem.refreshToken };
      // 관리자 [허가]가 청구된 초대를 위임으로 완성했다(같은 트랜잭션)
      must(JSON.stringify(r.redeem.delegatedChannels) === JSON.stringify([{ channelId: ID("b2"), channelName: FAKE_ACCOUNTS.b2.channelName }]), "허가 뒤 c3의 delegatedChannels가 b2 하나가 아니다");
      const me = await meOf(S.dlg.b2A);
      must(me.editors.length === 1 && me.editors[0].channelId === ID("c3") && me.editors[0].status === "active", "허가 뒤 주인의 editors에 활성 c3가 없다");
    },
  ],
  [
    "E11-admin-revoke",
    async () => {
      const jar = S.jarA;
      const page = await browserGet(jar, "/admin");
      isStatus(page, 200, "/admin");
      const ids = extractRowIds(page.html, { channelId: ID("c3"), actionPrefix: "/admin/sessions/" });
      must(ids.length === 1, `c3의 세션 행 ${ids.length}개(필요 1)`);
      const csrf = pageCsrf(page, "/admin");
      const rev = await browserPost(jar, page, `/admin/sessions/${ids[0]}/revoke`, { csrf });
      isStatus(rev, 303, "관리자 [끊기]");
      const me = await req("GET", "/api/me", { headers: bearer(S.c3.A) });
      isStatus(me, 401, "끊긴 access");
      must(json(me).code === "session_revoked", "끊긴 access의 code가 session_revoked가 아니다");
      const rf = await jsonPost("/auth/refresh", { refreshToken: S.c3.R });
      isStatus(rf, 401, "끊긴 refresh");
      must(json(rf).code === "session_revoked", "끊긴 refresh의 code가 session_revoked가 아니다");
    },
  ],
  [
    "E12-cancel",
    async () => {
      fakeServer.fake.state.authorize = "cancel";
      try {
        const r = await appLogin("b2", IP_CANCEL);
        must(r.redeem.status === "cancelled", "취소한 흐름의 redeem이 cancelled가 아니다");
      } finally {
        fakeServer.fake.state.authorize = "approve";
      }
    },
  ],
  [
    "E13-web-logout",
    async () => {
      const jar = S.jarA;
      const page = await browserGet(jar, "/me");
      isStatus(page, 200, "내 기기");
      const out = await browserPost(jar, page, "/auth/web/logout", { csrf: pageCsrf(page, "내 기기") });
      isStatus(out, 303, "웹 로그아웃");
      must(new URL(out.headers.get("location") ?? "", E2E_ORIGIN).pathname === "/me", "웹 로그아웃이 /me로 보내지 않았다");
      must(!jar.has("cdl_s"), "웹 로그아웃 뒤에도 세션 쿠키가 남았다");
      const admin = await req("GET", "/admin", { jar });
      isStatus(admin, 303, "로그아웃 뒤 /admin");
      must(new URL(admin.headers.get("location") ?? "", E2E_ORIGIN).pathname === "/me", "로그아웃 뒤 /admin이 /me로 보내지 않았다");
    },
  ],
  [
    "E14-throttle",
    async () => {
      // 스로틀 키에 일 번호가 든다: UTC 자정이 60초 안이면 자정을 넘긴 뒤에 잰다
      const toMidnight = 86_400_000 - (Date.now() % 86_400_000);
      if (toMidnight < 60_000) await sleep(toMidnight + 1000);
      const start = async (ip) => (await appStart(ip)).res;
      for (let i = 0; i < 3; i++) isStatus(await start(IP_T4), 201, `IPv4 ${i + 1}번째 start`);
      const limited = await start(IP_T4);
      isStatus(limited, 429, "IPv4 4번째 start");
      const retry = limited.headers.get("retry-after") ?? "";
      must(/^\d+$/.test(retry) && Number(retry) >= 1 && Number(retry) <= 600, "429의 Retry-After가 1~600의 정수가 아니다");
      isStatus(await start(IP_T4B), 201, "다른 IPv4");
      isStatus(await start(IP_T6A), 201, "IPv6 /64 첫 start");
      isStatus(await start(IP_T6A), 201, "IPv6 /64 둘째 start");
      isStatus(await start(IP_T6B), 201, "같은 /64의 셋째 start");
      isStatus(await start(IP_T6B), 429, "같은 /64의 넷째 start");
      isStatus(await start(IP_T6C), 201, "다른 /64");
    },
  ],
  [
    "E15-ci-keys",
    async () => {
      const token = DEV.CI_VERIFY_TOKEN;
      for (const v of E2E_VERSIONS) {
        for (const key of verifyKeys(TABLE, v, v === LATEST)) {
          const r = await xtaskGet(`/${key}`, token);
          must(r.kind === "ok", `CI 토큰으로 ${key}: ${r.kind}${r.status ? ` ${r.status}` : ""}`);
          must(sameBytes(r.bytes, seed.get(key)), `${key}의 본문이 씨앗과 다르다`);
        }
      }
      must((await xtaskGet("/releases/0.3.0/SHA256SUMS", token)).kind === "missing", "씨앗에 없는 키가 404가 아니다");
      const bad = await req("GET", `/releases/${LATEST}/a%2Fb`, { headers: bearer(token) });
      isStatus(bad, 400, "인코딩된 슬래시 키");
      must(json(bad).code === "bad_key", "인코딩된 슬래시 키의 code가 bad_key가 아니다");
      isStatus(await req("GET", "/releases/latest.json", { headers: bearer("wrong-ci-token-0000") }), 401, "틀린 CI 토큰");
      const admin = await req("GET", "/admin", { headers: bearer(token) });
      isStatus(admin, 303, "CI 토큰으로 /admin");
      must(new URL(admin.headers.get("location") ?? "", E2E_ORIGIN).pathname === "/me", "CI 토큰의 /admin이 /me로 보내지 않았다");
      isStatus(await req("GET", "/api/me", { headers: bearer(token) }), 401, "CI 토큰으로 /api/me");
      // 릴리스 경로 전체: 404는 씨앗에 없는 키에서만, 3xx는 304뿐, Location 헤더는 0건
      for (const e of releaseLog) {
        must(!e.hasLocation, "릴리스 응답에 Location 헤더가 있다");
        must(e.status < 300 || e.status >= 400 || e.status === 304, `릴리스 경로에 3xx(${e.status})가 있다`);
        if (e.status === 404) must(!seed.has(e.path.slice(1)), "씨앗에 있는 키가 404다");
      }
    },
  ],
  [
    "E16-check-only",
    async () => {
      const good = await runCheckOnly(LATEST, S.nonce);
      must(good.status === 0, `release.mjs worker --check-only(${LATEST}) 종료 ${good.status}, 기대 0\n${good.out.split("\n").filter((l) => /fail|error/i.test(l)).slice(0, 12).join("\n")}`);
      const wrong = await runCheckOnly(E2E_VERSIONS[0], S.nonce);
      must(wrong.status === 1, `release.mjs worker --check-only(${E2E_VERSIONS[0]}) 종료 ${wrong.status}, 기대 1`);
    },
  ],
  // 진짜 앱 코드(Rust 빌드가 필요하다): 홈페이지·서버만 배포(site-compat gate)에서만 돈다
  ...(process.env.E2E_REAL_APP === "1" ? [["E19b-real-app", realApp]] : []),
  [
    "E16b-delegation",
    async () => {
      // 1. 앱 그만두기
      const c = await appLogin("c3", IP_DLG_C3);
      must(c.redeem.status === "ok" && c.redeem.delegatedChannels.some((d) => d.channelId === ID("b2")), "c3 앱 로그인 묶음에 b2가 없다");
      S.dlg.c3A = c.redeem.accessToken;
      isStatus(await jsonPost("/api/delegations/leave", { channelId: ID("b2") }, { headers: bearer(S.dlg.c3A) }), 204, "앱 그만두기");
      const again = await jsonPost("/api/delegations/leave", { channelId: ID("b2") }, { headers: bearer(S.dlg.c3A) });
      isStatus(again, 404, "앱 그만두기 다시");
      must(json(again).code === "not_found", "다시 그만두기의 code가 not_found가 아니다");
      must((await meOf(S.dlg.b2A)).editors.length === 0, "그만둔 뒤에도 주인의 editors가 남았다");
      must((await meOf(S.dlg.c3A)).delegatedChannels.length === 0, "그만둔 뒤에도 c3의 delegatedChannels가 남았다");

      // 2. 로그인 → 확인 화면 → [편집자 되기]
      const t2 = await makeInvite();
      fakeServer.fake.state.account = "c3";
      const jarC = new CookieJar();
      S.dlg.jarC = jarC;
      const page2 = await browserGet(jarC, t2.path);
      isStatus(page2, 200, "비로그인 초대 페이지");
      const cb2 = await authorizeToCallback(await browserPost(jarC, page2, `${t2.path}/start`, {}, { ip: IP_DLG_C3B }));
      const callback2 = await openCallback(cb2, jarC);
      isStatus(callback2, 303, "초대 콜백");
      must(new URL(callback2.headers.get("location") ?? "", E2E_ORIGIN).pathname === t2.path, "초대 콜백이 초대 화면으로 돌려보내지 않았다");
      must(jarC.has("cdl_s") && !jarC.has("cdl_f") && !jarC.has("cdl_flash"), "초대 콜백의 쿠키가 세션 하나뿐이 아니다");
      must((await meOf(S.dlg.b2A)).editors.length === 0, "로그인만 했는데 편집자가 됐다");
      const confirm2 = await browserGet(jarC, t2.path);
      isStatus(confirm2, 200, "로그인 뒤 확인 페이지");
      const acc2 = await browserPost(jarC, confirm2, `${t2.path}/accept`, { csrf: pageCsrf(confirm2, "로그인 뒤 확인 페이지") });
      isStatus(acc2, 303, "로그인 뒤 수락 POST");
      must(new URL(acc2.headers.get("location") ?? "", E2E_ORIGIN).pathname === `/me/delegations/done/${ID("b2")}`, "수락이 그 주인의 완료 페이지로 보내지 않았다");
      const done = await browserGet(jarC, `/me/delegations/done/${ID("b2")}`);
      isStatus(done, 200, "완료 페이지");
      for (const t of [FAKE_ACCOUNTS.b2.channelName, "편집자 등록 완료", 'href="/download"']) must(done.html.includes(t), `완료 페이지에 ${t}가 없다`);
      must(!done.html.includes("<script>alert(1)</script>"), "완료 페이지에 c3 이름이 이스케이프되지 않고 나왔다");
      must((await meOf(S.dlg.b2A)).editors.some((e) => e.channelId === ID("c3") && e.status === "active"), "수락 뒤 주인의 editors에 활성 c3가 없다");

      // 3. 웹 그만두기(두 번)
      const mine = await browserGet(jarC, "/me");
      must(mine.html.includes(`name="owner" value="${ID("b2")}"`), "내 계정에 그만두기 폼이 없다");
      const csrf = pageCsrf(mine, "내 계정");
      const out = await browserPost(jarC, mine, "/me/delegations/leave", { csrf, owner: ID("b2") });
      isStatus(out, 303, "웹 그만두기");
      must(new URL(out.headers.get("location") ?? "", E2E_ORIGIN).pathname === "/me", "웹 그만두기가 /me로 보내지 않았다");
      must((await browserGet(jarC, "/me")).html.includes("편집자를 그만두었습니다."), "그만둔 뒤 내 기기에 알림이 없다");
      isStatus(await browserPost(jarC, mine, "/me/delegations/leave", { csrf, owner: ID("b2") }), 303, "웹 그만두기 다시");
      must((await browserGet(jarC, "/me")).html.includes("이미 처리되었습니다."), "다시 그만둔 뒤 내 기기에 이미 처리됨 알림이 없다");
      must((await meOf(S.dlg.b2A)).editors.length === 0, "웹으로 그만둔 뒤에도 주인의 editors가 남았다");

      // 4. 같은 토큰 두 번
      const gone = await browserGet(jarC, t2.path);
      isStatus(gone, 404, "쓴 초대 주소");
      must(gone.html.includes("쓸 수 없는 초대 주소"), "쓴 초대 주소 페이지에 만료 안내가 없다");

      // 5. 자기 초대
      const t3 = await makeInvite();
      fakeServer.fake.state.account = "b2";
      const jarB = new CookieJar();
      const home = await browserGet(jarB, "/me");
      const cbB = await authorizeToCallback(await browserPost(jarB, home, "/auth/web/start", {}, { ip: IP_DLG_B2 }));
      const callbackB = await req("GET", cbB, { jar: jarB });
      isStatus(callbackB, 303, "b2 웹 콜백");
      const own = await browserGet(jarB, t3.path);
      isStatus(own, 200, "자기 초대 페이지");
      must(own.html.includes("내 채널의 초대 주소"), "자기 초대 페이지에 안내가 없다");

      // 6. 이미 로그인한 확인 페이지 → [편집자 되기]
      const confirm = await browserGet(jarC, t3.path);
      isStatus(confirm, 200, "확인 페이지");
      must(confirm.html.includes("채널의 편집자 되기") && confirm.html.includes(`action="${t3.path}/accept"`), "확인 페이지에 질문이나 수락 폼이 없다");
      const acc = await browserPost(jarC, confirm, `${t3.path}/accept`, { csrf: pageCsrf(confirm, "확인 페이지") });
      isStatus(acc, 303, "수락 POST");
      must(new URL(acc.headers.get("location") ?? "", E2E_ORIGIN).pathname === `/me/delegations/done/${ID("b2")}`, "수락 POST가 그 주인의 완료 페이지로 보내지 않았다");

      // 7. 이미 편집자
      const t4 = await makeInvite();
      const already = await browserGet(jarC, t4.path);
      isStatus(already, 303, "이미 편집자의 초대 페이지");
      must(new URL(already.res.headers.get("location") ?? "", E2E_ORIGIN).pathname === "/me" && flashSet(already.res, "alreadyEditor"), "이미 편집자가 /me와 alreadyEditor로 가지 않았다");

      // 8. 주인이 빼기
      isStatus(await jsonPost("/api/editors/remove", { channelId: ID("c3") }, { headers: bearer(S.dlg.b2A) }), 204, "주인이 빼기");
      must((await meOf(S.dlg.c3A)).delegatedChannels.length === 0, "뺀 뒤에도 c3의 delegatedChannels가 남았다");
      const missing = await jsonPost("/api/editors/remove", { channelId: ID("c3") }, { headers: bearer(S.dlg.b2A) });
      isStatus(missing, 404, "주인이 빼기 다시");
    },
  ],
  [
    // 자동 허가(허용목록 자동 허가 명세 §6.4): 관리자가 상한을 1로 저장 → 새 채널 d4가 자동 허가(isAdmin false) → 둘째 새 채널 e5는 daily_limit 거부
    "E20-auto-allow",
    async () => {
      // E13이 웹 세션을 로그아웃했으므로 관리자(a1)로 다시 로그인한다
      fakeServer.fake.state.account = "a1";
      const jar = new CookieJar();
      S.jarAuto = jar;
      const anon = await browserGet(jar, "/me");
      const start = await browserPost(jar, anon, "/auth/web/start", {}, { ip: IP_AUTO0 });
      isStatus(await req("GET", await authorizeToCallback(start), { jar }), 303, "관리자 웹 콜백");
      const page = await browserGet(jar, "/admin");
      isStatus(page, 200, "/admin");
      const csrf = pageCsrf(page, "/admin");
      isStatus(await browserPost(jar, page, "/admin/auto-allow", { csrf, cap: "1" }), 303, "상한 1 저장");
      const bad = await browserPost(jar, page, "/admin/auto-allow", { csrf, cap: "101" });
      isStatus(bad, 400, "범위 밖 상한");
      const after = await browserGet(jar, "/admin");
      must(after.html.includes("오늘 자동 허가 0/1"), "/admin에 '오늘 자동 허가 0/1'이 없다");
      const d = await appLogin("d4", IP_AUTO1);
      must(d.redeem.status === "ok" && d.redeem.isAdmin === false, "새 채널 d4가 자동 허가돼 로그인하지 못했다");
      S.auto = { d4A: d.redeem.accessToken };
      const shown = await browserGet(jar, "/admin");
      must(shown.html.includes("오늘 자동 허가 1/1"), "/admin에 '오늘 자동 허가 1/1'이 없다");
      must(shown.html.includes(ID("d4")), "자동 허가된 d4가 /admin 허가 표에 없다");
      const e = await appLogin("e5", IP_AUTO2);
      must(e.redeem.status === "denied" && e.redeem.reason === "daily_limit", "둘째 새 채널 e5가 daily_limit로 거부되지 않았다");
      must((await browserGet(jar, "/admin")).html.includes(ID("e5")), "거부된 e5가 /admin 거부 기록에 없다");
    },
  ],
  [
    // 차단: 확인 페이지 → POST → 그 채널의 access는 not_allowed → 다시 로그인하면 blocked, 웹 완료 페이지에 차단 문구
    "E21-block",
    async () => {
      const jar = S.jarAuto;
      const confirm = await browserGet(jar, `/admin/${ID("d4")}/disallow`);
      isStatus(confirm, 200, "허가된 d4의 차단 확인 페이지");
      const csrf = pageCsrf(confirm, "차단 확인 페이지");
      isStatus(await browserPost(jar, confirm, "/admin/disallow", { csrf, channelId: ID("d4") }), 303, "차단");
      const me = await req("GET", "/api/me", { headers: bearer(S.auto.d4A) });
      isStatus(me, 403, "차단된 d4의 access");
      must(json(me).code === "not_allowed", "차단된 access의 code가 not_allowed가 아니다");
      const again = await req("GET", `/admin/${ID("d4")}/disallow`, { jar });
      isStatus(again, 303, "이미 차단된 채널의 확인 페이지");
      const d = await appLogin("d4", IP_AUTO3);
      must(d.redeem.status === "denied" && d.redeem.reason === "blocked", "차단된 d4가 blocked로 거부되지 않았다");
      // 웹 흐름의 완료 페이지
      fakeServer.fake.state.account = "d4";
      const wjar = new CookieJar();
      const anon = await browserGet(wjar, "/me");
      const start = await browserPost(wjar, anon, "/auth/web/start", {}, { ip: IP_AUTO3 });
      const cb = await authorizeToCallback(start);
      const callback = await req("GET", cb, { jar: wjar });
      isStatus(callback, 303, "차단된 d4의 웹 콜백");
      const done = await browserGet(wjar, "/auth/done?r=denied");
      isStatus(done, 200, "차단된 d4의 완료 페이지");
      must(done.html.includes("사용이 막힌 채널"), "완료 페이지에 차단 문구가 없다");
      const adm = await browserGet(jar, "/admin");
      must(adm.html.includes('id="tbl-blocked"') && adm.html.includes(ID("d4")), "/admin 차단한 채널 표에 d4가 없다");
    },
  ],
  [
    // 차단 풀기: 차단한 채널 표의 [허가] → d4 로그인 ok. 관리자가 넣은 허가라 오늘 센 수(1)는 그대로다. 마지막에 상한 0으로 되돌린다
    "E22-unblock",
    async () => {
      const jar = S.jarAuto;
      const page = await browserGet(jar, "/admin");
      const csrf = pageCsrf(page, "/admin");
      isStatus(await browserPost(jar, page, "/admin/allow", { csrf, channelId: ID("d4") }), 303, "차단한 채널 [허가]");
      const d = await appLogin("d4", IP_AUTO1);
      must(d.redeem.status === "ok", "차단을 푼 d4가 로그인하지 못했다");
      const after = await browserGet(jar, "/admin");
      must(after.html.includes("오늘 자동 허가 1/1"), "차단을 풀었는데 오늘 센 수가 바뀌었다");
      must(!after.html.includes('id="tbl-blocked"'), "차단을 풀었는데 차단한 채널 표가 남았다");
      isStatus(await browserPost(jar, after, "/admin/auto-allow", { csrf: pageCsrf(after, "/admin"), cap: "0" }), 303, "상한 0으로 되돌리기");
    },
  ],
  [
    "E17-log-canary",
    async () => {
      const { state } = fakeServer.fake;
      await wrangler.stop();
      await fakeServer.close();
      fakeServer = null;
      // 가짜 치지직이 낸 모든 code·토큰
      for (const c of state.issuedCodes) canaries.add("secret", "chzzk.code", c);
      for (const t of state.issuedTokens) canaries.add("secret", "chzzk.token", t);
      // 동적 카나리가 실제로 등록됐는지(고정 카나리만으로 녹색이 되지 않게). 값은 메시지에 싣지 않는다
      const labels = new Set(canaries.list().map((c) => c.label));
      const missing = REQUIRED_CANARY_LABELS.filter((l) => !labels.has(l));
      must(missing.length === 0, `등록되지 않은 카나리 종류: ${missing.join(", ")}`);
      must(canaries.list().length >= MIN_CANARIES, `카나리 ${canaries.list().length}개(필요 ≥${MIN_CANARIES})`);
      const r = scanLogs(wrangler.lines, canaries);
      S.scan = r;
      const problems = [...r.violations, ...checkEvents(r.events)];
      must(r.counts.event >= 15, `Worker JSON 줄 ${r.counts.event}개(필요 ≥15)`);
      must(problems.length === 0, `로그 위반 ${problems.length}건\n${problems.slice(0, 30).join("\n")}`);
    },
  ],
];

// ---- 실행 ----

/** 카나리 label별 수(값은 싣지 않는다) */
function canaryLabelCounts() {
  const out = {};
  for (const c of canaries.list()) out[c.label] = (out[c.label] ?? 0) + 1;
  return out;
}

async function cleanup() {
  try {
    await wrangler?.stop();
  } catch {
    // 이미 끝났다
  }
  try {
    await fakeServer?.close();
  } catch {
    // 이미 닫혔다
  }
  if (TMP) rmSync(TMP, { recursive: true, force: true });
}

const RUN = { results: [], exit: 0, written: false };

/** result.json을 쓴다. 정상 종료·시간 초과·신호가 모두 이 함수 하나를 거친다(한 번만) */
function writeResult(exit, { abort } = {}) {
  if (RUN.written) return;
  RUN.written = true;
  const lines = wrangler?.lines ?? [];
  const scan = S.scan ?? scanLogs(lines, canaries);
  const body = { ok: exit === 0, exit, ...(abort ? { abort } : {}), scenarios: RUN.results, violations: scan.violations.length, events: scan.events, lineCounts: { ...scan.counts, total: lines.filter((l) => classifyLine(l) !== "blank").length }, canaryLabels: canaryLabelCounts(), wranglerVersion: WRANGLER_VERSION };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "result.json"), `${JSON.stringify(body, null, 2)}\n`);
}

/** 시간 초과·신호: 자식을 끄고 result.json(exit 2 + abort)을 쓴 뒤 끝낸다 */
async function abortRun(abort, processExit, message) {
  console.error(message);
  killActiveChildren();
  await cleanup();
  RUN.exit = 2;
  writeResult(2, { abort });
  process.exit(processExit);
}

async function main() {
  DEADLINE = Date.now() + TOTAL_BUDGET_MS;
  // 앞 실행의 wrangler.log가 새 result.json 옆에 남지 않게 비운다
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  TMP = mkdtempSync(join(tmpdir(), "chzzk-worker-e2e-"));
  for (const d of ["persist", "seed", "home", "xdg"]) mkdirSync(join(TMP, d), { recursive: true });
  const watchdog = setTimeout(() => abortRun("timeout", 2, "worker-e2e: 전체 10분을 넘었다"), TOTAL_BUDGET_MS);
  watchdog.unref();
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => abortRun(sig, 130, `worker-e2e: ${sig}로 중단`));
  }
  const results = RUN.results;
  let exit = 0;
  try {
    for (const [id, fn] of scenarios) {
      const t0 = Date.now();
      try {
        await fn();
        results.push({ id, ok: true, ms: Date.now() - t0 });
        console.log(`ok   ${id} (${Date.now() - t0}ms)`);
      } catch (e) {
        const msg = `${e instanceof Fail || e instanceof EnvError ? "" : `${e?.name ?? "Error"}: `}${String(e?.message ?? e).slice(0, 2000)}`;
        results.push({ id, ok: false, ms: Date.now() - t0, error: msg });
        console.error(`FAIL ${id}: ${msg}`);
        if (process.env.E2E_DEBUG && e?.stack) console.error(e.stack);
        exit = e instanceof EnvError ? 2 : 1;
        break;
      }
    }
  } finally {
    await cleanup();
    const lines = wrangler?.lines ?? [];
    const scan = S.scan ?? scanLogs(lines, canaries);
    if (exit !== 0 && lines.length > 0) {
      // 로그 끝에 카나리가 있을 수 있어 위반이 있으면 원문 tail 대신 위치와 종류만 찍는다
      if (scan.violations.length > 0) console.error(`--- wrangler.log 위반 ${scan.violations.length}건(원문은 찍지 않는다) ---\n${scan.violations.slice(0, 30).join("\n")}`);
      else console.error(`--- wrangler.log 끝 80줄 ---\n${tail(lines, 80)}`);
    }
    writeResult(exit);
  }
  return exit;
}

process.exit(await main());
