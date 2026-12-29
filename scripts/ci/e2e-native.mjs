#!/usr/bin/env node
// 네이티브 E2E(docs/design/cicd.md §6 "네이티브 E2E", gate `e2e-native`). `--features e2e`로 만든 실제 앱을 tauri-driver
// (Linux: WebKitWebDriver, Windows: msedgedriver)로 띄워 로그인과 받기 흐름을 끝까지 돌린다:
//   [치지직으로 로그인] → 대기 화면 → 홈(브라우저는 열지 않는다: 스텁의 303 → `E2eAuthIo`가 앱 수신기에 GET → redeem 1번)
//   → 채널의 영상이 보이면 뜨는 처음 안내 카드를 [닫기] → 입력줄에 본인 영상 주소 → [불러오기] → 다운로드 창의 [다운로드] → 위 막대의 단추로 목록을 엶 → 목록 항목이 "완료"
//   → 맡은 채널 영상 주소(Worker 스텁이 로그인 묶음·/api/me의 delegatedChannels로 그 채널을 맡겼다) → 창의 둘째 줄에 "맡은 채널"
//     → [다운로드] → 목록을 다시 열어 항목 둘이 모두 "완료"(편집자 위임 ①, app.md 구현 중 변경 83)
//   → 남의 영상 주소 → 창이 "내 채널이나 맡은 채널의 영상만 다운로드할 수 있어요"로 막히고 [다운로드]가 꺼짐
//   → WebDriver execute/async로 enqueue를 직접 불러(웹뷰의 channelId를 본인 채널로 속여) 셸이 notOwnContent로 거부함(A5).
// 그 뒤 앱을 닫고 **새 데이터 폴더**로 명령줄을 돌린다(cli-mode.md §14.3, Linux는 같은 `chzzk-app`을 DISPLAY 없이, Windows는
// 콘솔 실행 파일 `chzzk-cli.exe`): 로그인 전 `download` → 코드 3(치지직 요청 0회) → `login`(E2E는 브라우저 대신 스텁 확인 페이지의 303을
// 따라 앱 수신기에 건넨다) → 0 → `download` 본인·맡은 채널 영상 → 종료 코드 0과 stdout 경로·golden 해시, 남의 영상 → 코드 4와
// 파일·.part 없음 → `status` 0 → 다시 `login`은 이미 로그인(0, 확인 페이지 요청 늘지 않음).
// 앱은 CHZZK_E2E_API_BASE로 로컬 fixture 서버(e2e-fixture-server.mjs, testdata/만 서빙)에, CHZZK_E2E_WORKER_BASE로 Worker 스텁에
// 붙고, CHZZK_E2E_DIR 아래만 쓴다.
//
//   node scripts/ci/e2e-native.mjs [--exe <경로>]   # 기본 <target>/debug/chzzk-app[.exe] (gate가 먼저 빌드한다)
//
// 판정(결정적): 결과 폴더에 .mp4가 정확히 둘(본인 채널 이름·맡은 채널 이름이 든 것 하나씩, 남의 채널 이름이 든 것은 없음:
// 남의 영상이 받히지 않았음도 증명한다), .part 없음, 각 sha256이 그 채널의 golden(`testdata/hls/full2_tagged_own.mp4`·`full2_tagged_delegated.mp4`: init‖seg0‖seg1을 일반 mp4로 바꾸고
// 제목·채널·날짜·원본 주소·표지를 넣은 것)와 같음, fixture 서버가 받은 요청이 모두 200이고
// info·남의 영상 info·맡은 채널 영상 info·master·media·init·조각 둘·두 영상의 표지 썸네일(Cookie 없이)을 모두 받음, Worker 스텁이 start 201·
// 확인 페이지 303·redeem 200을 각각 정확히 1번 받고 오류 응답이 없음. 화면 글자는 기다림의 신호로만 쓴다(판정은 파일이다).
// 실패하면 target/ci/e2e-native/에 스크린샷·페이지 HTML·드라이버 로그·앱 로그를 남긴다(합성 fixture라 공개해도 된다).
// macOS는 WebDriver가 없다(tauri-driver 미지원): 2로 끝난다. 종료 코드: 통과 0, 실패 1, 환경·사용법 2.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DELEGATED,
  DELEGATED_CHANNEL_NAME,
  DELEGATED_URL,
  DELEGATED_VIDEO_NO,
  HLS_URL,
  HLS_VIDEO_NO,
  OTHER_CHANNEL_NAME,
  OTHER_URL,
  OTHER_VIDEO_NO,
  OWN_CHANNEL_ID,
  profilePath,
  OWN_CHANNEL_NAME,
  STUB_HANDLE,
  expectedOutputs,
  start,
  startWorker,
} from './e2e-fixture-server.mjs';
import { ROOT } from './gates.mjs';
import { which } from './run.mjs';
import { consoleExeName, osKey, targetDir } from './smoke.mjs';

const IS_WIN = process.platform === 'win32';
export const DRIVER_PORT = 4444;
export const NATIVE_PORT = 4445;
export const OUT_DIR = 'target/ci/e2e-native';
const READY_MS = 60_000; // 드라이버가 뜰 때까지
const STEP_MS = 60_000; // 화면 요소 하나를 기다리는 시간
const DONE_MS = 120_000; // 다운로드가 끝날 때까지
const POLL_MS = 250;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`e2e-native: ${m}`);

// W3C WebDriver 요소 키
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';

// 다운로드 창의 [다운로드]. 버튼 안에 단축키 표시(aria-hidden이어도 innerText에 남는다)가 있어 버튼 글자 전체가 아니라
// 이름 span 하나로 찾는다
// 이름 글자 노드로 찾는다: 라벨 span 안에 단축키 표시도 들어 있어 span 전체 글자는 '다운로드'가 아니다
export const WINDOW_DOWNLOAD_XPATH = "//*[@role='dialog']//button[.//text()[normalize-space(.)='다운로드']]";
// 창 아래 막대의 [다운로드 n]: 누르면 다운로드 목록이 펼쳐지고 그 뒤로 펼쳐진 채 남는다
const JOBS_TOGGLE = '[aria-controls="download-panel"]';
// 다운로드 창에 두 글이 모두 보이는가
const WINDOW_SAYS = "const c = document.querySelector('[role=dialog]'); return !!c && c.innerText.includes(arguments[0]) && c.innerText.includes(arguments[1])";
const WINDOW_GONE = "return !document.querySelector('[role=dialog]')";
// 남의 영상 창 안내(맡은 채널이 하나 이상일 때의 문구, app/src/lib/copy/errors.ts notOwnContent)
const NOT_OWN_DELEGATED = '내 채널이나 맡은 채널의 영상만 다운로드할 수 있어요';
// 못 누르는 버튼: primary는 disabled 대신 aria-disabled를 쓴다(components.md §2.1)
const IS_OFF = "const b = arguments[0]; return b.disabled || b.getAttribute('aria-disabled') === 'true'";

// 요소 찾기 응답 → 요소 id. W3C 키가 표준이지만 옛 JSON Wire 키(ELEMENT)로 오는 드라이버도 받는다.
// 둘 다 없으면 응답을 보여 주며 실패한다(조용히 거짓이 되어 시간 초과로만 보이지 않게).
export function elementId(v) {
  const id = v?.[ELEMENT] ?? v?.ELEMENT;
  if (typeof id !== 'string' || !id) throw new Error(`요소 응답에 id가 없다: ${JSON.stringify(v).slice(0, 200)}`);
  return id;
}
// 스크립트 인자로 넘길 요소 참조(두 키 모두)
export const elementRef = (id) => ({ [ELEMENT]: id, ELEMENT: id });

// 최소 W3C WebDriver 클라이언트(fetch). WebdriverIO 대신 쓴다: 의존성 트리 없이 필요한 명령 여섯 개뿐이다.
export function client(base) {
  const call = async (method, path, body) => {
    const r = await fetch(new URL(path, base), {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`WebDriver ${method} ${path}: JSON이 아닌 응답(HTTP ${r.status}): ${text.slice(0, 300)}`);
    }
    if (!r.ok || json?.value?.error) {
      const e = new Error(`WebDriver ${method} ${path}: HTTP ${r.status} ${json?.value?.error ?? ''} ${json?.value?.message ?? ''}`.trim());
      e.wd = json?.value?.error;
      throw e;
    }
    return json.value;
  };
  return {
    call,
    async newSession(application) {
      const v = await call('POST', 'session', { capabilities: { alwaysMatch: { 'tauri:options': { application } } } });
      return v.sessionId;
    },
    find: (sid, using, value) => call('POST', `session/${sid}/element`, { using, value }).then(elementId),
    click: (sid, el) => call('POST', `session/${sid}/element/${el}/click`, {}),
    type: (sid, el, text) => call('POST', `session/${sid}/element/${el}/value`, { text }),
    clear: (sid, el) => call('POST', `session/${sid}/element/${el}/clear`, {}),
    exec: (sid, script, args = []) => call('POST', `session/${sid}/execute/sync`, { script, args }),
    // 마지막 인자가 완료 콜백이다(W3C execute/async)
    execAsync: (sid, script, args = []) => call('POST', `session/${sid}/execute/async`, { script, args }),
    screenshot: (sid) => call('GET', `session/${sid}/screenshot`),
    deleteSession: (sid) => call('DELETE', `session/${sid}`),
  };
}

// cond가 참 값을 낼 때까지 POLL_MS마다 다시 부른다. 시간 초과면 마지막 오류와 함께 실패.
export async function until(what, cond, ms) {
  const end = Date.now() + ms;
  let last = null;
  for (;;) {
    try {
      const v = await cond();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    if (Date.now() > end) throw new Error(`${what}: ${ms / 1000}초 안에 되지 않았다${last ? ` (마지막 오류: ${last.message})` : ''}`);
    await sleep(POLL_MS);
  }
}

// 창 보임 판정(순수). 창은 처음에 숨겨져 있다가(visible:false) 프런트 신호 뒤에 보이므로,
// 세션이 열린 직후엔 document.visibilityState가 'hidden'일 수 있다. [잠정] 로컬 확인 불가:
// 안전장치(SHOW_DEADLINE_MS) 뒤엔 어쨌든 보이므로 STEP_MS 안엔 'visible'이 된다.
export const isWindowVisible = (state) => state === 'visible';

// 판정: 결과 폴더와 서버 요청 기록 → 문제 목록(빈 배열이면 통과).
// files는 결과 폴더의 모든 파일(상대 경로), outputs는 .mp4마다 { sha256, bytes }다
// expected = { own, delegated }(각 { sha256, bytes }): 본인·맡은 채널 golden(expectedOutputs)
export function judge({ files, outputs }, serverLog, expected) {
  const bad = [];
  const mp4 = files.filter((f) => f.endsWith('.mp4'));
  const partial = files.filter((f) => /\.part$|\.part\.json$/.test(f));
  if (mp4.length !== 2) bad.push(`결과 .mp4가 ${mp4.length}개다(본인·맡은 채널 하나씩, 정확히 2개여야 한다): ${files.join(', ') || '(없음)'}`);
  for (const [who, name] of [['본인 채널', OWN_CHANNEL_NAME], ['맡은 채널', DELEGATED_CHANNEL_NAME]]) {
    const n = mp4.filter((f) => f.includes(name)).length;
    if (n !== 1) bad.push(`${who}(${name}) 이름이 든 .mp4가 ${n}개다(정확히 1개여야 한다)`);
  }
  const other = mp4.filter((f) => f.includes(OTHER_CHANNEL_NAME));
  if (other.length) bad.push(`남의 채널 영상이 받혔다: ${other.join(', ')}`);
  if (partial.length) bad.push(`남은 중간 파일: ${partial.join(', ')}`);
  // 파일 이름의 채널로 golden을 고른다(`©ART`·`©cmt`가 달라 golden이 둘이다). 남의 채널 파일은 위에서 이미 실패다
  for (const f of mp4) {
    const o = outputs?.[f];
    const [which, want] = f.includes(DELEGATED_CHANNEL_NAME) ? ['full2_tagged_delegated.mp4', expected.delegated] : ['full2_tagged_own.mp4', expected.own];
    if (!o || o.sha256 !== want.sha256 || o.bytes !== want.bytes) {
      bad.push(`결과 파일 ${f}이(가) golden ${which}와 다르다(sha256 ${o?.sha256 ?? '-'} ${o?.bytes ?? '-'}B ≠ ${want.sha256} ${want.bytes}B)`);
    }
  }
  const not200 = serverLog.filter((l) => l.status !== 200);
  if (not200.length) bad.push(`fixture 서버가 200이 아닌 응답을 했다: ${not200.map((l) => `${l.method} ${l.path} ${l.status}`).join(', ')}`);
  const need = [
    ['channel videos', (p) => p.endsWith(`/channels/${OWN_CHANNEL_ID}/videos`)],
    ['본인 채널 프로필 사진', (p) => p === profilePath(OWN_CHANNEL_ID)],
    ['info', (p) => p === `/service/v2/videos/${HLS_VIDEO_NO}`],
    ['other info', (p) => p === `/service/v2/videos/${OTHER_VIDEO_NO}`],
    ['delegated info', (p) => p === `/service/v2/videos/${DELEGATED_VIDEO_NO}`],
    ['master', (p) => p.endsWith('/vod_playlist.m3u8')],
    ['media', (p) => p.endsWith('/vod_chunklist.m3u8')],
    ['init', (p) => /_0_0_0\.m4s$/.test(p)],
    ['seg0', (p) => /_seg0\.m4v$/.test(p)],
    ['seg1', (p) => /_seg1\.m4v$/.test(p)],
    ['본인 영상 표지 썸네일', (p) => p === `/thumb/${HLS_VIDEO_NO}.jpg`],
    ['맡은 채널 영상 표지 썸네일', (p) => p === `/thumb/${DELEGATED_VIDEO_NO}.jpg`],
  ];
  for (const [name, test] of need) if (!serverLog.some((l) => test(l.path))) bad.push(`fixture 서버가 ${name} 요청을 받지 않았다`);
  // 표지 요청에는 Cookie가 없다(미디어에 쿠키를 보내지 않는 결정 8, `cookies_on_media`와 상관없다)
  const cookieThumbs = serverLog.filter((l) => l.path.startsWith('/thumb/') && l.cookie);
  if (cookieThumbs.length) bad.push(`표지 요청에 Cookie가 실렸다: ${cookieThumbs.map((l) => l.path).join(', ')}`);
  return bad;
}

// 판정: Worker 스텁이 받은 요청 → 문제 목록. `/update/*`는 보지 않는다(자동 확인은 실패해도 로그뿐이다)
export function judgeWorker(workerLog) {
  const bad = [];
  const n = (m, p, s) => workerLog.filter((l) => l.method === m && l.path === p && l.status === s).length;
  if (n('POST', '/auth/start', 201) !== 1) bad.push(`Worker 스텁이 POST /auth/start 201을 ${n('POST', '/auth/start', 201)}번 받았다(정확히 1번이어야 한다)`);
  const login = `/auth/login/${STUB_HANDLE}`;
  if (n('GET', login, 303) !== 1) bad.push(`Worker 스텁이 GET ${login} 303을 ${n('GET', login, 303)}번 받았다(정확히 1번이어야 한다)`);
  if (n('POST', '/auth/redeem', 200) !== 1) bad.push(`Worker 스텁이 POST /auth/redeem 200을 ${n('POST', '/auth/redeem', 200)}번 받았다(정확히 1번이어야 한다)`);
  const errs = workerLog.filter((l) => l.status >= 400 && !l.path.startsWith('/update/'));
  if (errs.length) bad.push(`Worker 스텁이 오류 응답을 했다: ${errs.map((l) => `${l.method} ${l.path} ${l.status}`).join(', ')}`);
  return bad;
}

// 명령줄 단계 판정(순수): 종료 코드·stdout 경로·결과 폴더·golden 해시 → 문제 목록(빈 배열이면 통과).
// runs = { locked, login, own, delegated, other, status, again }(각 { code, stdout }, locked는 requests도: 그 실행이 fixture 서버에
// 낸 요청 수), files는 명령줄 결과 폴더의 모든 파일(상대 경로), outputs는 .mp4마다 { sha256, bytes }, out은 결과 폴더 절대 경로
// (stdout 경로의 접두), serverLog는 fixture 서버의 전체 요청 기록, workerLog는 Worker 스텁의 전체 요청 기록(앱 단계 1번 + 명령줄 login 1번)
export function judgeCli({ runs, files, outputs, out }, expected, serverLog, workerLog = []) {
  const bad = [];
  const code = (name, want) => {
    const got = runs[name]?.code;
    if (got !== want) bad.push(`명령줄 ${name}의 종료 코드가 ${got}이다(${want}여야 한다)`);
  };
  code('locked', 3);
  code('login', 0);
  code('own', 0);
  code('delegated', 0);
  code('other', 4);
  code('status', 0);
  code('again', 0);
  // 로그인 전에는 네트워크로 나가지 않는다(게이트가 네트워크 전에 막는다)
  if (runs.locked?.requests !== 0) bad.push(`로그인 전 명령줄이 치지직 요청을 ${runs.locked?.requests}번 냈다(0이어야 한다)`);
  if ((runs.locked?.stdout ?? '').trim()) bad.push(`로그인 전 명령줄이 stdout에 무언가 냈다: ${runs.locked.stdout.trim()}`);
  // 받은 영상은 stdout에 경로 한 줄뿐이다(진행·안내는 stderr)
  for (const [name, who] of [['own', OWN_CHANNEL_NAME], ['delegated', DELEGATED_CHANNEL_NAME]]) {
    const lines = (runs[name]?.stdout ?? '').split(/\r?\n/).filter(Boolean);
    if (lines.length !== 1) bad.push(`명령줄 ${name}의 stdout이 ${lines.length}줄이다(경로 한 줄이어야 한다): ${JSON.stringify(lines).slice(0, 200)}`);
    else if (!lines[0].startsWith(out) || !lines[0].endsWith('.mp4') || !basename(lines[0]).includes(who)) bad.push(`명령줄 ${name}의 stdout 경로가 결과 폴더(${out})의 ${who} 파일이 아니다: ${lines[0]}`);
  }
  if ((runs.other?.stdout ?? '').trim()) bad.push(`남의 영상 명령줄이 stdout에 경로를 냈다: ${runs.other.stdout.trim()}`);
  const mp4 = files.filter((f) => f.endsWith('.mp4'));
  if (mp4.length !== 2) bad.push(`명령줄 결과 .mp4가 ${mp4.length}개다(본인·맡은 채널 하나씩, 정확히 2개여야 한다): ${files.join(', ') || '(없음)'}`);
  if (mp4.some((f) => f.includes(OTHER_CHANNEL_NAME))) bad.push('명령줄이 남의 채널 영상을 받았다');
  const partial = files.filter((f) => /\.part$|\.part\.json$/.test(f));
  if (partial.length) bad.push(`명령줄 결과에 남은 중간 파일: ${partial.join(', ')}`);
  for (const f of mp4) {
    const o = outputs?.[f];
    const [which, want] = f.includes(DELEGATED_CHANNEL_NAME) ? ['full2_tagged_delegated.mp4', expected.delegated] : ['full2_tagged_own.mp4', expected.own];
    if (!o || o.sha256 !== want.sha256 || o.bytes !== want.bytes) bad.push(`명령줄 결과 ${f}이(가) golden ${which}와 다르다(sha256 ${o?.sha256 ?? '-'} ${o?.bytes ?? '-'}B ≠ ${want.sha256} ${want.bytes}B)`);
  }
  const not200 = serverLog.filter((l) => l.status !== 200);
  if (not200.length) bad.push(`명령줄 단계 뒤 fixture 서버에 200이 아닌 응답이 있다: ${not200.map((l) => `${l.method} ${l.path} ${l.status}`).join(', ')}`);
  // Worker 스텁: 로그인 사슬(start 201·확인 페이지 303·redeem 200)이 앱 단계 한 번 + 명령줄 `login` 한 번이다. 이미 로그인된 `login`은 사슬을 돌지 않는다
  const n = (m, p, st) => workerLog.filter((l) => l.method === m && l.path === p && l.status === st).length;
  for (const [m, p, st] of [['POST', '/auth/start', 201], ['GET', `/auth/login/${STUB_HANDLE}`, 303], ['POST', '/auth/redeem', 200]]) {
    if (n(m, p, st) !== 2) bad.push(`Worker 스텁이 ${m} ${p} ${st}을 ${n(m, p, st)}번 받았다(앱 한 번 + 명령줄 login 한 번, 정확히 2번이어야 한다)`);
  }
  const errs = workerLog.filter((l) => l.status >= 400 && !l.path.startsWith('/update/'));
  if (errs.length) bad.push(`명령줄 단계 뒤 Worker 스텁에 오류 응답이 있다: ${errs.map((l) => `${l.method} ${l.path} ${l.status}`).join(', ')}`);
  return bad;
}

// 명령줄 실행 파일: Linux는 앱 실행 파일 자체, Windows는 같은 폴더의 콘솔 실행 파일(표의 consoleExe)
export function cliExeFor(appExe, win = IS_WIN, consoleExe = consoleExeName()) {
  return win ? join(dirname(appExe), consoleExe) : appExe;
}

// 프로세스 하나를 비동기로 돌린다. fixture 서버·Worker 스텁이 이 프로세스(node) 안에 있어서 `spawnSync`는 쓸 수 없다:
// 이벤트 루프가 막혀 스텁이 응답하지 못하고 명령줄이 10초 시간 초과로 끝난다.
export function runProcess(cmd, args, { env, timeoutMs = 120_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status: status ?? (signal ? 128 : null), stdout, stderr });
    });
  });
}

// 앱을 닫은 뒤 새 데이터 폴더로 명령줄을 돌린다. 반환: 통과 여부
export async function cliPhase({ exe, env, server, worker, expected }) {
  const cli = cliExeFor(exe);
  if (!existsSync(cli)) {
    console.error(`::error::e2e-native: 명령줄 실행 파일 ${cli}가 없다(Windows는 tauri.windows.conf.json의 console-cli feature가 만든다)`);
    return false;
  }
  // 앱 단계의 세션과 섞이지 않게 새 데이터 폴더를 쓴다(로그인부터 명령줄이 한다)
  const cliDir = mkdtempSync(join(tmpdir(), 'chzzk-e2e-cli-'));
  const out = join(cliDir, 'cli-out');
  // 화면 없이 돈다: Tauri를 만들지 않는다
  const cliEnv = { ...env, CHZZK_E2E_DIR: cliDir };
  delete cliEnv.DISPLAY;
  delete cliEnv.WAYLAND_DISPLAY;
  // 닫은 앱이 잠금을 놓을 필요는 없다(데이터 폴더가 다르다). 그래도 코드 5가 나오면 그대로 판정에 실린다
  const runCli = async (args) => {
    const before = server.log.length;
    const r = await runProcess(cli, args, { env: cliEnv }).catch((e) => {
      throw new Error(`${basename(cli)} ${args.join(' ')} 실행 실패: ${e.message}`);
    });
    log(`$ ${basename(cli)} ${args.join(' ')} → ${r.status}\n${r.stderr.slice(-600)}`);
    return { code: r.status, stdout: r.stdout, requests: server.log.length - before };
  };
  try {
    const runs = {};
    runs.locked = await runCli(['download', HLS_URL, '--out', out]);
    runs.login = await runCli(['login']);
    runs.own = await runCli(['download', HLS_URL, '--out', out]);
    runs.delegated = await runCli(['download', DELEGATED_URL, '--out', out]);
    runs.other = await runCli(['download', OTHER_URL, '--out', out]);
    runs.status = await runCli(['status']);
    runs.again = await runCli(['login']);
    const files = listFiles(out);
    const outputs = {};
    for (const f of files.filter((x) => x.endsWith('.mp4'))) {
      const buf = readFileSync(join(out, f));
      outputs[f] = { sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
    }
    const bad = judgeCli({ runs, files, outputs, out }, expected, server.log, worker.log);
    const result = { ok: bad.length === 0, cli: basename(cli), runs, files, outputs, problems: bad };
    mkdirSync(join(ROOT, OUT_DIR), { recursive: true });
    writeFileSync(join(ROOT, OUT_DIR, 'cli-result.json'), JSON.stringify(result, null, 2) + '\n');
    for (const b of bad) console.error(`::error::e2e-native: ${b}`);
    if (!bad.length) log(`명령줄 통과: ${basename(cli)} 로그인 전 3, login 0, download 본인·맡은 채널 0, 남의 영상 4, status 0, golden 해시 일치`);
    else if (existsSync(join(cliDir, 'logs'))) cpSync(join(cliDir, 'logs'), join(ROOT, OUT_DIR, 'cli-app-logs'), { recursive: true });
    return bad.length === 0;
  } finally {
    rmSync(cliDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}

// WebView2 런타임 버전: EdgeUpdate Clients 아래에서 이름이 "Microsoft Edge WebView2 Runtime"인 키의 pv(Windows 레지스트리).
// 앱 GUID를 적지 않고 이름으로 찾는다. 없으면 null.
export const EDGEUPDATE_CLIENTS = [
  'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients',
  'HKLM\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients',
  'HKCU\\Software\\Microsoft\\EdgeUpdate\\Clients',
];
// 레지스트리에 없을 때(러너 이미지 20261213부터 2026-12-18에 확인) 설치 폴더 이름으로 버전을 읽는다. Microsoft가 안내하는
// 고정 위치 EdgeWebView\Application\<버전>\msedgewebview2.exe. 버전 이름 폴더 가운데 가장 높은 것
export const EDGEWEBVIEW_DIRS = ['C:\\Program Files (x86)\\Microsoft\\EdgeWebView\\Application', 'C:\\Program Files\\Microsoft\\EdgeWebView\\Application'];
export function pickDirVersion(names) {
  const vs = (names ?? []).filter((n) => /^\d+(?:\.\d+){3}$/.test(n));
  const key = (v) => v.split('.').map(Number);
  vs.sort((x, y) => { const a = key(x), b = key(y); for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return b[i] - a[i]; return 0; });
  return vs[0] ?? null;
}
// `reg query <Clients> /s` 출력 → WebView2 런타임 pv
export function parseRegPv(text) {
  for (const block of (text ?? '').split(/\r?\n(?=HKEY_)/)) {
    if (!/\bname\s+REG_SZ\s+Microsoft Edge WebView2 Runtime\s*$/m.test(block)) continue;
    const v = /\bpv\s+REG_SZ\s+(\d+(?:\.\d+){3})/.exec(block)?.[1];
    if (v) return v;
  }
  return null;
}
function webview2Version() {
  for (const k of EDGEUPDATE_CLIENTS) {
    const r = spawnSync('reg', ['query', k, '/s'], { encoding: 'utf8', maxBuffer: 1 << 24 });
    const v = r.status === 0 ? parseRegPv(r.stdout) : null;
    if (v) return v;
  }
  for (const d of EDGEWEBVIEW_DIRS) {
    let names = [];
    try { names = readdirSync(d).filter((n) => existsSync(join(d, n, 'msedgewebview2.exe'))); } catch { continue; }
    const v = pickDirVersion(names);
    if (v) { log(`WebView2 런타임을 레지스트리에서 찾지 못해 설치 폴더 ${d}에서 읽었다`); return v; }
  }
  return null;
}
const driverVersion = (exe) => /(\d+(?:\.\d+){3})/.exec(spawnSync(exe, ['--version'], { encoding: 'utf8' }).stdout ?? '')?.[1] ?? null;

// msedgedriver는 앱이 쓰는 WebView2 런타임과 같은 버전이어야 한다(Microsoft의 WebView2 자동화 안내). 러너 이미지의
// 것(EDGEWEBDRIVER, Edge 브라우저 버전)이 같으면 그것을 쓴다. 다르면(러너 이미지 20261213: Edge 159, WebView2 158)
// 그 WebView2 버전의 드라이버를 Microsoft 배포 주소에서 받고, 해시 대신 Authenticode 서명(유효 + 서명자 Microsoft
// Corporation)을 확인한 뒤에만 쓴다. 버전이 러너마다 바뀌어 해시를 고정할 수 없다는 G4의 이유는 그대로이고, 서명 확인이
// 그 자리를 맡는다(cicd.md 구현 중 변경 129). 받은 파일의 sha256은 로그에 남긴다.
// (37320692512의 DevToolsActivePort 실패는 버전 차이가 아니었다: 두 버전 모두 153.0.4234.48이었고 원인은 wry의
// AdditionalBrowserArguments가 msedgedriver의 WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS를 덮은 것이다. d598c82, cicd.md 47.)
// → { use: 경로 } 또는 { download: 버전 }
export function pickWindowsDriver({ webview2, image, imageVersion }) {
  if (!webview2) throw new Error('WebView2 런타임 버전을 레지스트리·설치 폴더에서 찾지 못했다');
  if (image && imageVersion === webview2) return { use: image };
  return { download: webview2 };
}
export const edgeDriverUrl = (v) => {
  if (!/^\d+(?:\.\d+){3}$/.test(v ?? '')) throw new Error(`msedgedriver 버전이 이상하다: ${v}`);
  return `https://msedgedriver.microsoft.com/${v}/edgedriver_win64.zip`;
};
// Get-AuthenticodeSignature 출력 "상태|서명자 Subject" → 통과 여부. 서명자는 조직(O=)이 Microsoft Corporation이어야 한다
export function signatureOk(line) {
  const [status, subject = ''] = (line ?? '').trim().split('|');
  return status === 'Valid' && /(^|,\s*)O=Microsoft Corporation(,|$)/.test(subject);
}
async function downloadDriver(version) {
  const url = edgeDriverUrl(version);
  const dir = mkdtempSync(join(tmpdir(), 'chzzk-edgedriver-'));
  const zip = join(dir, 'edgedriver.zip');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`msedgedriver ${version}을 받지 못했다: HTTP ${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(zip, buf);
  log(`msedgedriver ${version} 받음: ${url} (${buf.length}바이트, sha256 ${createHash('sha256').update(buf).digest('hex')})`);
  // Actions 러너는 PSModulePath에 PowerShell 7 모듈 경로를 넣어, Windows PowerShell 5.1이 Microsoft.PowerShell.Security
  // (Get-AuthenticodeSignature)를 불러오지 못하고 빈 결과를 냈다(실행 50436857763). 자식에게는 PSModulePath를 넘기지 않는다
  const psEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PSMODULEPATH'));
  const ps = (cmd) => spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', env: psEnv });
  // Windows 기본 tar(bsdtar, System32)가 zip을 푼다. Expand-Archive는 오류를 내도 종료 코드가 0일 수 있어 쓰지 않는다
  const out = join(dir, 'x');
  mkdirSync(out);
  // PATH 앞의 Git GNU tar는 zip을 풀지 못하므로 System32의 것을 쓴다
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const x = spawnSync(tar, ['-xf', zip, '-C', out], { encoding: 'utf8' });
  if (x.status !== 0) throw new Error(`msedgedriver 압축 풀기 실패(exit ${x.status}): ${x.stderr}`);
  const files = readdirSync(out, { recursive: true }).map(String);
  const rel = files.find((p) => basename(p).toLowerCase() === 'msedgedriver.exe');
  if (!rel) throw new Error(`받은 묶음에 msedgedriver.exe가 없다: ${files.slice(0, 20).join(', ')}`);
  const exe = join(out, rel);
  const sigCmd = `$s = Get-AuthenticodeSignature -LiteralPath '${exe}'; "$($s.Status)|$($s.SignerCertificate.Subject)"`;
  let r = ps(sigCmd);
  // 5.1이 여전히 빈 결과면 러너의 PowerShell 7로 한 번 더 본다(판정 기준은 같다)
  if (!signatureOk(r.stdout) && which('pwsh')) r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', sigCmd], { encoding: 'utf8' });
  const sig = r.stdout ?? '';
  if (!signatureOk(sig)) throw new Error(`받은 msedgedriver의 서명이 Microsoft의 유효한 서명이 아니다: ${sig.trim()} ${(r.stderr ?? '').trim().slice(0, 600)}`);
  const got = driverVersion(exe);
  if (got !== version) throw new Error(`받은 msedgedriver 버전 ${got ?? '알 수 없음'} ≠ ${version}`);
  log(`받은 msedgedriver 서명 확인: ${sig.trim()}`);
  return exe;
}
async function windowsDriver() {
  const wv = webview2Version();
  const d = process.env.EDGEWEBDRIVER;
  const img = d && existsSync(join(d, 'msedgedriver.exe')) ? join(d, 'msedgedriver.exe') : which('msedgedriver');
  const have = img ? driverVersion(img) : null;
  log(`WebView2 런타임 ${wv ?? '알 수 없음'}, 러너 msedgedriver ${have ?? '없음'} (${img ?? '-'})`);
  const pick = pickWindowsDriver({ webview2: wv, image: img, imageVersion: have });
  if (pick.use) return pick.use;
  log(`러너 msedgedriver가 WebView2 런타임과 버전이 달라 ${pick.download}를 받는다`);
  return downloadDriver(pick.download);
}

async function nativeDriver() {
  if (process.platform === 'linux') return which('WebKitWebDriver');
  if (IS_WIN) return windowsDriver();
  return null;
}

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(d, e.name), r);
      else out.push(r);
    }
  };
  walk(dir, '');
  return out;
}

// 실패 진단을 남긴다(가능한 만큼만)
async function keepDiagnostics(wd, sid, e2eDir, driverLog) {
  const out = join(ROOT, OUT_DIR);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'driver.log'), driverLog.join(''));
  if (sid) {
    try {
      writeFileSync(join(out, 'screenshot.png'), Buffer.from(await wd.screenshot(sid), 'base64'));
    } catch (e) {
      log(`스크린샷 실패: ${e.message}`);
    }
    try {
      writeFileSync(join(out, 'page.html'), String(await wd.exec(sid, 'return document.documentElement.outerHTML')));
    } catch (e) {
      log(`페이지 HTML 실패: ${e.message}`);
    }
  }
  if (existsSync(join(e2eDir, 'logs'))) cpSync(join(e2eDir, 'logs'), join(out, 'app-logs'), { recursive: true });
  log(`진단을 ${out}에 남겼다`);
}

export async function run(exe) {
  if (!['linux', 'windows'].includes(osKey())) {
    console.error(`e2e-native: ${osKey()}에는 WebDriver가 없다(tauri-driver는 Linux·Windows만 지원)`);
    return 2;
  }
  if (!existsSync(exe)) {
    console.error(`e2e-native: ${exe}가 없다(gate가 pnpm tauri build --debug --features e2e로 먼저 만든다)`);
    return 2;
  }
  const driver = which('tauri-driver');
  let native;
  try {
    native = await nativeDriver();
  } catch (e) {
    console.error(`::error::e2e-native: 네이티브 드라이버 준비 실패: ${e.message}`);
    return 1;
  }
  if (!driver || !native) {
    console.error(`e2e-native: tauri-driver(${driver ?? '없음'})·네이티브 드라이버(${native ?? '없음'})가 필요하다(run.mjs install-tool tauri-driver, Linux는 apt webkit2gtk-driver)`);
    return 2;
  }
  rmSync(join(ROOT, OUT_DIR), { recursive: true, force: true });
  const e2eDir = mkdtempSync(join(tmpdir(), 'chzzk-e2e-'));
  const server = await start();
  // 맡은 채널 하나를 맡긴 계정(로그인 묶음·/api/me의 delegatedChannels). 실제 로그인 경로 그대로라 앱에 E2E 전용 seam이 없다
  const worker = await startWorker({ delegated: [DELEGATED] });
  const env = {
    ...process.env,
    CHZZK_E2E_API_BASE: server.url,
    CHZZK_E2E_WORKER_BASE: worker.origin,
    CHZZK_E2E_DIR: e2eDir,
    RUST_BACKTRACE: '1',
  };
  const args = ['--port', String(DRIVER_PORT), '--native-port', String(NATIVE_PORT), '--native-driver', native];
  // Linux 러너에는 화면이 없다: tauri-driver(→ WebKitWebDriver → 앱)를 가상 X 서버 안에서 띄운다
  const [bin, argv] = process.platform === 'linux' && !process.env.DISPLAY ? ['xvfb-run', ['-a', driver, ...args]] : [driver, args];
  log(`fixture 서버 ${server.url}, Worker 스텁 ${worker.origin}, 결과 폴더 ${e2eDir}, 드라이버 ${bin} ${argv.join(' ')}`);
  const driverLog = [];
  const proc = spawn(bin, argv, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout.on('data', (d) => driverLog.push(d.toString()));
  proc.stderr.on('data', (d) => driverLog.push(d.toString()));
  let exited = null;
  proc.on('exit', (code, sig) => (exited = code ?? sig));

  const wd = client(`http://127.0.0.1:${DRIVER_PORT}/`);
  let sid = null;
  let ok = false;
  const expected = expectedOutputs();
  try {
    await until('tauri-driver 준비', async () => {
      if (exited !== null) throw new Error(`tauri-driver가 끝났다(${exited}): ${driverLog.join('').slice(-2000)}`);
      const r = await fetch(`http://127.0.0.1:${DRIVER_PORT}/status`).catch(() => null);
      return r?.ok;
    }, READY_MS);
    // Windows 진단(cicd.md 구현 중 변경 44): 세션을 기다리는 동안 WebView2 프로세스 명령줄을 남긴다. msedgedriver가
    // 넘긴 --remote-debugging-port·--user-data-dir가 실제 WebView2 프로세스에 닿았는지로 가설을 가른다.
    const probe = IS_WIN
      ? setTimeout(() => {
          const r = spawnSync(
            'powershell',
            ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('msedgewebview2.exe','chzzk-app.exe','msedgedriver.exe') } | ForEach-Object { $_.Name + ' :: ' + $_.CommandLine }"],
            { encoding: 'utf8', timeout: 30_000 },
          );
          const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
          driverLog.push(`\n--- 프로세스 명령줄(세션 요청 30초 뒤) ---\n${text}\n`);
          log(`프로세스 명령줄(세션 요청 30초 뒤):\n${text.slice(0, 6000)}`);
        }, 30_000)
      : null;
    try {
      sid = await wd.newSession(exe);
    } finally {
      if (probe) clearTimeout(probe);
    }
    log(`세션 ${sid}`);
    await until('창 보임', async () => isWindowVisible(await wd.exec(sid, 'return document.visibilityState')), STEP_MS);

    // 로그인: 확인 코드 화면을 거쳐 홈(입력줄)으로 간다. 브라우저는 열지 않는다(E2E 입출력)
    const LOGIN = "//button[normalize-space(.)='치지직으로 로그인']";
    await wd.click(sid, await until('로그인 버튼', () => wd.find(sid, 'xpath', LOGIN), STEP_MS));
    log('로그인을 눌렀다');
    // 대기 화면은 루프백 사슬이 끝나기까지(스텁 303 → 수신기 GET → redeem)만 보일 수 있다. 드라이버 응답이 늦어 놓쳐도 입력줄이 이미 있으면 지나간다
    // (사슬을 거쳤다는 증명은 judgeWorker의 start 201·login 303·redeem 200 각 1번이 한다)
    const sawCode = await until(
      '대기 화면',
      () =>
        wd.exec(
          sid,
          "if (document.body.innerText.includes(arguments[0])) return 'code'; return document.querySelector('#url-input') ? 'home' : null",
          ['브라우저에서 치지직 로그인을 마치면'],
        ),
      STEP_MS,
    );
    log(sawCode === 'code' ? '대기 화면' : '대기 화면을 놓쳤다(이미 홈)');

    const input = await until('주소 입력줄(로그인 완료)', () => wd.find(sid, 'css selector', '#url-input'), STEP_MS);
    log('로그인 완료');
    // 처음 연 앱이라 채널의 영상이 보이면 안내 카드가 뜬다. 사람처럼 닫고, 사라진 뒤에 주소를 넣는다
    await wd.click(sid, await until('처음 안내 카드의 [닫기]', () => wd.find(sid, 'css selector', '.guide-card-foot button'), STEP_MS));
    await until('안내 카드가 닫힘', () => wd.exec(sid, "return document.querySelector('.guide-card-foot') === null"), STEP_MS);
    log('처음 안내를 닫았다');
    await wd.type(sid, input, HLS_URL);
    await wd.click(sid, await wd.find(sid, 'css selector', 'form.urlbar button[type=submit]'));
    log('불러오기를 눌렀다');

    // 다운로드 창의 [다운로드]: check_output(150ms 뒤)이 끝나야 눌린다
    const DL = WINDOW_DOWNLOAD_XPATH;
    const btn = await until(
      '다운로드 창의 다운로드 버튼',
      async () => {
        const el = await wd.find(sid, 'xpath', DL);
        const enabled = !(await wd.exec(sid, IS_OFF, [elementRef(el)]));
        return enabled ? el : null;
      },
      STEP_MS,
    );
    await wd.click(sid, btn);
    log('다운로드를 눌렀다');
    await until('다운로드 창 닫힘', () => wd.exec(sid, WINDOW_GONE), STEP_MS);
    await wd.click(sid, await until('위 막대의 다운로드 단추', () => wd.find(sid, 'css selector', JOBS_TOGGLE), STEP_MS));

    // 목록 항목이 완료(실패면 바로 멈춘다)
    const state = await until(
      '다운로드 완료',
      async () => {
        const s = await wd.exec(
          sid,
          "const a = document.querySelector('article[data-job-id]'); return a ? { failed: a.classList.contains('failed'), text: a.innerText } : null",
        );
        if (s?.failed) return s;
        return s && /완료/.test(s.text) ? s : null;
      },
      DONE_MS,
    );
    if (state.failed) throw new Error(`작업이 실패했다: ${state.text.replace(/\s+/g, ' ').slice(0, 400)}`);
    log(`목록 항목: ${state.text.replace(/\s+/g, ' ').slice(0, 200)}`);

    // 맡은 채널 영상: 창의 둘째 줄에 "맡은 채널"이 붙고(셸 판정 delegated) 받을 수 있다
    const inputD = await until('주소 입력줄(맡은 채널 영상)', () => wd.find(sid, 'css selector', '#url-input'), STEP_MS);
    await wd.clear(sid, inputD);
    await wd.type(sid, inputD, DELEGATED_URL);
    await wd.click(sid, await wd.find(sid, 'css selector', 'form.urlbar button[type=submit]'));
    log('맡은 채널 영상을 불러왔다');
    // 앞 영상의 창에서 [다운로드]를 누르지 않게, 맡은 채널 영상의 창이 뜬 뒤에 버튼을 찾는다
    await until(
      '맡은 채널 영상 창',
      () =>
        wd.exec(
          sid,
          WINDOW_SAYS,
          [DELEGATED_CHANNEL_NAME, '맡은 채널'],
        ),
      STEP_MS,
    );
    const btnD = await until(
      '맡은 채널 영상 창의 다운로드 버튼',
      async () => {
        const el = await wd.find(sid, 'xpath', DL);
        const enabled = !(await wd.exec(sid, IS_OFF, [elementRef(el)]));
        return enabled ? el : null;
      },
      STEP_MS,
    );
    await wd.click(sid, btnD);
    log('맡은 채널 영상의 다운로드를 눌렀다');
    await until('맡은 채널 영상 창 닫힘', () => wd.exec(sid, WINDOW_GONE), STEP_MS);
    // 주소 칸을 누르면서 닫힌 목록을 다시 연다
    await wd.click(sid, await until('위 막대의 다운로드 단추(맡은 채널 영상)', () => wd.find(sid, 'css selector', JOBS_TOGGLE), STEP_MS));
    // 목록 항목 둘이 모두 완료(하나라도 실패면 바로 멈춘다). 목록 순서는 보지 않는다
    const both = await until(
      '맡은 채널 영상 다운로드 완료',
      async () => {
        const s = await wd.exec(
          sid,
          "return Array.from(document.querySelectorAll('article[data-job-id]'), (a) => ({ failed: a.classList.contains('failed'), text: a.innerText }))",
        );
        const failed = (s ?? []).find((a) => a.failed);
        if (failed) return { failed };
        return s?.length === 2 && s.every((a) => /완료/.test(a.text)) ? { items: s } : null;
      },
      DONE_MS,
    );
    if (both.failed) throw new Error(`작업이 실패했다: ${both.failed.text.replace(/\s+/g, ' ').slice(0, 400)}`);
    log('맡은 채널 영상까지 목록 항목 둘이 완료');

    // 남의 영상, 화면: 창이 막히고 [다운로드]가 꺼진다
    const input2 = await until('주소 입력줄(남의 영상)', () => wd.find(sid, 'css selector', '#url-input'), STEP_MS);
    await wd.clear(sid, input2);
    await wd.type(sid, input2, OTHER_URL);
    await wd.click(sid, await wd.find(sid, 'css selector', 'form.urlbar button[type=submit]'));
    log('남의 영상을 불러왔다');
    await until(
      '남의 영상 창의 안내',
      () =>
        wd.exec(
          sid,
          WINDOW_SAYS,
          [OTHER_CHANNEL_NAME, NOT_OWN_DELEGATED],
        ),
      STEP_MS,
    );
    const dlDisabled = await wd.exec(sid, IS_OFF, [elementRef(await wd.find(sid, 'xpath', DL))]);
    if (dlDisabled !== true) throw new Error(`남의 영상 창의 [다운로드]가 꺼져 있지 않다(${JSON.stringify(dlDisabled)})`);
    log('남의 영상 창이 막혔다');

    // 남의 영상, 셸: 웹뷰가 channelId를 본인 채널로 속여 enqueue를 직접 불러도 셸이 거부한다
    const spoof = {
      url: OTHER_URL,
      content: { kind: 'video', videoNo: OTHER_VIDEO_NO },
      title: 'e2e',
      channelName: 'e2e',
      channelId: OWN_CHANNEL_ID,
      qualityId: 'e2e',
      qualityLabel: 'e2e',
      expectedKind: 'liveRewindHls',
      folder: null,
      fileName: 'e2e-other',
      onExisting: 'overwrite',
      restart: false,
    };
    const verdict = await wd.execAsync(
      sid,
      `const done = arguments[arguments.length - 1];
       window.__TAURI_INTERNALS__.invoke('enqueue', { req: arguments[0] })
         .then(() => done({ ok: true }), (e) => done({ ok: false, code: e && e.code ? e.code : String(e) }));`,
      [spoof],
    );
    if (verdict?.ok !== false || verdict.code !== 'notOwnContent') {
      throw new Error(`셸이 남의 영상 enqueue를 notOwnContent로 거부하지 않았다: ${JSON.stringify(verdict)}`);
    }
    log('셸이 남의 영상 enqueue를 notOwnContent로 거부했다');

    const dl = join(e2eDir, 'data', 'downloads');
    const files = listFiles(dl);
    const mp4 = files.filter((f) => f.endsWith('.mp4'));
    const outputs = {};
    for (const f of mp4) {
      const buf = readFileSync(join(dl, f));
      outputs[f] = { sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
    }
    const bad = [...judge({ files, outputs }, server.log, expected), ...judgeWorker(worker.log)];
    const result = {
      ok: bad.length === 0,
      os: osKey(),
      files,
      outputs,
      expected,
      requests: server.log,
      workerRequests: worker.log,
      problems: bad,
    };
    mkdirSync(join(ROOT, OUT_DIR), { recursive: true });
    writeFileSync(join(ROOT, OUT_DIR, 'result.json'), JSON.stringify(result, null, 2) + '\n');
    for (const b of bad) console.error(`::error::e2e-native: ${b}`);
    if (!bad.length) log(`통과: ${mp4.join(', ')} sha256 ${Object.values(outputs).map((o) => o.sha256.slice(0, 12)).join(', ')}, 요청 ${server.log.length}개 모두 200, Worker 스텁 요청 ${worker.log.length}개`);
    ok = bad.length === 0;
  } catch (e) {
    console.error(`::error::e2e-native: ${e.message}`);
  } finally {
    if (!ok) await keepDiagnostics(wd, sid, e2eDir, driverLog);
    if (sid) await wd.deleteSession(sid).catch((e) => log(`세션 닫기 실패: ${e.message}`));
    if (exited === null) {
      if (IS_WIN) spawnSync('taskkill', ['/T', '/F', '/PID', String(proc.pid)], { stdio: 'ignore' });
      else proc.kill('SIGTERM');
    }
    // 앱 단계가 통과했으면 새 데이터 폴더로 명령줄을 돌린다(앱은 위에서 닫았다)
    if (ok) {
      try {
        ok = await cliPhase({ exe, env, server, worker, expected });
      } catch (e) {
        console.error(`::error::e2e-native: 명령줄 단계: ${e.message}`);
        ok = false;
      }
      if (!ok) await keepDiagnostics(wd, null, e2eDir, driverLog);
    }
    await server.close();
    await worker.close();
    rmSync(e2eDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
  return ok ? 0 : 1;
}

export async function main(argv) {
  let exe = join(targetDir(), 'debug', `chzzk-app${IS_WIN ? '.exe' : ''}`);
  if (argv.length === 2 && argv[0] === '--exe') exe = resolve(argv[1]);
  else if (argv.length) {
    console.error('사용법: e2e-native.mjs [--exe <경로>]');
    return 2;
  }
  return run(exe);
}

// 심볼릭 링크 경로(/tmp → /private/tmp 등)로 불러도 main이 돌도록 실제 경로로 비교한다. 안 돌면 조용히 0으로 끝난다.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c));
}
