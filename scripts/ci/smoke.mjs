#!/usr/bin/env node
// 앱 기동 스모크(docs/design/cicd.md §6). 실제 바이너리를 `--smoke`로 띄워 종료 코드와 마커 JSON으로 판정한다.
//
//   node scripts/ci/smoke.mjs bin [--exe <경로>]       # debug 빌드(기본 <target>/debug/chzzk-app[.exe]) — smoke-bin gate
//   node scripts/ci/smoke.mjs install [--dir <폴더>]   # 번들 설치본(기본 target/ci/bundle) — smoke-install gate
//
// 마커는 정확히 여섯 키(auth·probe·ready·t_ready_ms·t_show_ms·version)여야 한다: ready true, version 일치, auth 불리언,
// probe 다섯 키 모두 true(웹 엔진 기능 검사), t_*는 0 이상 정수(출력만, ratchet 아님). 설치 스모크(릴리스 번들)는 auth가 true여야 한다
// (Worker 주소 규칙이 실제 산출물에서 지켜졌다는 증거, worker.md 구현 중 변경 59). 앱은 60초 안에 프런트 신호가 없으면 스스로
// exit 2로 끝나고, 여기서는 그보다 긴 바깥 시간 제한(SMOKE_KILL_MS)으로 멈춘 프로세스를 죽인다.
// Linux는 DISPLAY가 없으면 `xvfb-run -a`로 감싼다. 설치 스모크는 설치 → 실행 → 제거 → 제거 확인까지 한다:
//   linux:   deb(apt-get install ./x.deb(실패면 dpkg --configure -a 뒤 한 번 더) → /usr/bin의 실행 파일 → apt-get purge → dpkg -s 실패),
//            AppImage(풀어서 실행)
//   darwin:  dmg(hdiutil attach → .app 복사 → quarantine 제거 → Contents/MacOS/<CFBundleExecutable> → detach),
//            릴리스면 updater의 .app.tar.gz도(풀기 → quarantine 제거 → 실행)
//   windows: NSIS(setup.exe /S → 설치 폴더의 exe → uninstall.exe /S → 폴더 사라짐), 그다음 MSI(msiexec /i → exe → /x)
// 종료 코드: 모두 통과 0, 실패 1, 사용법·환경 오류 2.

import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROOT, workspaceVersion } from './gates.mjs';

const IS_WIN = process.platform === 'win32';
export const SMOKE_KILL_MS = 120_000;
const MARKER_KEYS = ['auth', 'probe', 'ready', 't_ready_ms', 't_show_ms', 'version'];
// 엔진 프로브 키(EngineProbe, camelCase). 하나라도 false면 baseline보다 오래된 웹 엔진이다
export const PROBE_KEYS = ['colorMix', 'containerQuery', 'has', 'inert', 'oklch'];

// 마커 텍스트 → { ok, why }
export function checkMarker(text, version, { auth } = {}) {
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, why: `마커가 JSON이 아니다: ${JSON.stringify(String(text).slice(0, 200))}` };
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return { ok: false, why: '마커가 객체가 아니다' };
  const keys = Object.keys(v).sort();
  if (keys.join(',') !== MARKER_KEYS.join(',')) return { ok: false, why: `마커 키 ${keys.join(',')} ≠ ${MARKER_KEYS.join(',')}` };
  if (v.ready !== true) return { ok: false, why: `ready = ${JSON.stringify(v.ready)}(프런트 신호가 오지 않았다)` };
  if (v.version !== version) return { ok: false, why: `version ${JSON.stringify(v.version)} ≠ 워크스페이스 ${version}` };
  if (typeof v.auth !== 'boolean') return { ok: false, why: `auth = ${JSON.stringify(v.auth)}(불리언이 아니다)` };
  if (auth !== undefined && v.auth !== auth) return { ok: false, why: `auth = ${v.auth}(릴리스 번들은 로그인이 켜져 있어야 한다)` };
  // probe: 정확히 다섯 키, 모두 true(설치 스모크도 최신 러너 이미지에서 돈다)
  const p = v.probe;
  if (p === null || typeof p !== 'object' || Array.isArray(p)) return { ok: false, why: `probe = ${JSON.stringify(p)}(객체가 아니다)` };
  const pk = Object.keys(p).sort();
  if (pk.join(',') !== PROBE_KEYS.join(',')) return { ok: false, why: `probe 키 ${pk.join(',')} ≠ ${PROBE_KEYS.join(',')}` };
  const bad = PROBE_KEYS.filter((k) => p[k] !== true);
  if (bad.length) return { ok: false, why: `probe가 true가 아니다: ${bad.map((k) => `${k}=${JSON.stringify(p[k])}`).join(', ')}(웹 엔진이 baseline보다 오래됐다)` };
  for (const k of ['t_show_ms', 't_ready_ms']) {
    if (!Number.isInteger(v[k]) || v[k] < 0) return { ok: false, why: `${k} = ${JSON.stringify(v[k])}(0 이상 정수가 아니다)` };
  }
  return { ok: true, why: null, tShowMs: v.t_show_ms, tReadyMs: v.t_ready_ms };
}

// ---- 사용자 데이터 폴더의 비정상 종료 감지 파일(UI 개편 f1, AC-F1-05) ----
// 스모크는 임시 폴더(CHZZK_SMOKE_DIR)만 쓰므로 실제 사용자 데이터 폴더의 세 파일을 만들거나 바꾸면 안 된다.
// 이름은 crates/shell/src/crash.rs의 상수와 같다(smoke.test.mjs가 대조한다).
export const APP_IDENTIFIER = 'io.github.chnu-kim.chzzk-downloader';
export const CRASH_FILES = ['exit_marker.json', 'panic_note.json', 'crash_record.json'];

// 앱의 사용자 데이터 폴더 후보. Windows는 새 배치(%APPDATA%\<설치 폴더 이름>)와 옛 배치(%APPDATA%\<identifier>) 둘 다다:
// 이전에 실패하면 앱이 옛 폴더를 계속 쓴다. macOS·Linux는 Tauri app_data_dir(= dirs::data_dir()/<identifier>) 하나.
// 알 수 없으면 빈 배열
export function userDataDirs(platform = process.platform, env = process.env, home = homedir()) {
  if (platform === 'win32') return env.APPDATA ? [join(env.APPDATA, installDirName()), join(env.APPDATA, APP_IDENTIFIER)] : [];
  if (platform === 'darwin') return [join(home, 'Library', 'Application Support', APP_IDENTIFIER)];
  const xdg = env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : join(home, '.local', 'share');
  return [join(xdg, APP_IDENTIFIER)];
}

// 세 파일의 { 이름: sha256 | null }(내용은 읽어 해시만 남긴다)
export function crashFilesSnapshot(dir) {
  const snap = {};
  for (const name of CRASH_FILES) {
    const p = dir ? join(dir, name) : null;
    snap[name] = p && existsSync(p) ? createHash('sha256').update(readFileSync(p)).digest('hex') : null;
  }
  return snap;
}

// 스모크 앞뒤 스냅숏 → { ok, why }. 바뀐 파일이 있으면 실패, CI(새 러너)에서는 뒤에 하나라도 있으면 실패
export function checkCrashFiles(before, after, { ci = false } = {}) {
  const changed = CRASH_FILES.filter((n) => before[n] !== after[n]);
  if (changed.length) return { ok: false, why: `스모크가 사용자 데이터 폴더의 비정상 종료 감지 파일을 바꿨다: ${changed.join(', ')}` };
  const present = CRASH_FILES.filter((n) => after[n] !== null);
  if (ci && present.length) return { ok: false, why: `CI 사용자 데이터 폴더에 비정상 종료 감지 파일이 있다: ${present.join(', ')}` };
  return { ok: true, why: null };
}

// 폴더마다 앞뒤 스냅숏을 따로 본다(한쪽 폴더의 파일이 다른 쪽을 가리지 않게). 첫 실패를 폴더와 함께 돌려준다
export function checkCrashDirs(dirs, before, { ci = false } = {}) {
  for (const [i, dir] of dirs.entries()) {
    const r = checkCrashFiles(before[i], crashFilesSnapshot(dir), { ci });
    if (!r.ok) return { ok: false, why: `${r.why} (${dir})` };
  }
  return { ok: true, why: null };
}

// 스모크 임시 데이터 폴더(CHZZK_SMOKE_DIR/data, smoke.rs SmokeConfig::data_dir)의 종료 표지 → { ok, why }.
// 스모크는 실제 run()·setup·RunEvent::Exit를 지나므로 정상 종료면 표지가 clean이어야 한다(AC-F1-01, F1-M1 리뷰 D1).
// 내용은 { state, runId } 두 키뿐이라 원문을 그대로 실패 사유에 싣지 않고 state만 싣는다.
export function checkSmokeExitMarker(text) {
  if (text === null) return { ok: false, why: '스모크 데이터 폴더에 종료 표지(exit_marker.json)가 없다(setup이 표지를 쓰지 않았다)' };
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, why: '스모크 종료 표지가 JSON이 아니다' };
  }
  const state = v && typeof v === 'object' ? v.state : undefined;
  if (state !== 'clean') return { ok: false, why: `스모크 종료 표지가 clean이 아니다: ${JSON.stringify(state ?? null)}(RunEvent::Exit가 정상 종료를 적지 않았다)` };
  if (typeof v.runId !== 'string' || !v.runId) return { ok: false, why: '스모크 종료 표지에 runId가 없다' };
  return { ok: true, why: null };
}

// 플랫폼 이름(번들 표의 키)
export const osKey = (p = process.platform) => (p === 'win32' ? 'windows' : p);

export function targetDir(env = process.env) {
  return env.CARGO_TARGET_DIR ? resolve(env.CARGO_TARGET_DIR) : join(ROOT, 'target');
}

function which(name) {
  const dirs = (process.env.PATH ?? process.env.Path ?? '').split(IS_WIN ? ';' : ':').filter(Boolean);
  const exts = IS_WIN ? ['.exe', '.cmd', ''] : [''];
  for (const d of dirs) for (const e of exts) if (existsSync(join(d, name + e))) return join(d, name + e);
  return null;
}

function log(msg) {
  console.log(`smoke: ${msg}`);
}

// 바깥 명령(설치·제거). 실패하면 예외.
// 설치기·제거기가 멈춰도 단계 시간 제한까지 끌지 않도록 명령마다 시간 제한(SH_TIMEOUT_MS)을 둔다. 최악의 합은
// installBudgetMs()이고 smoke.test.mjs가 ci.yml smoke-install 단계의 timeout-minutes보다 작은지 본다.
export const SH_TIMEOUT_MS = 240_000;
export const DIAG_TIMEOUT_MS = 30_000;
export const WAIT_GONE_MS = 60_000;
// OS별 설치 스모크의 바깥 명령(sh) 수와 앱 실행(runSmoke) 수. 함수를 고치면 같이 고친다.
export const INSTALL_STEPS = {
  // sh: dpkg-deb, dpkg -L / pkg(PKG_TIMEOUT_MS, 실패마다 진단 PKG_DIAG개): apt-get install 두 번, 그 사이 dpkg --configure -a, apt-get purge
  // fetch: 의존성 받기 apt-get install --download-only 두 번(PKG_FETCH_TIMEOUT_MS, 실패마다 진단)
  // cli: 설치본마다 명령줄 help·status(각 CLI_KILL_MS): deb 둘 + AppImage 둘
  linux: { sh: 2, pkg: 4, fetch: 2, smoke: 2, wait: 0, cli: 4 },
  // hdiutil attach, ditto, xattr, plutil, hdiutil detach + 릴리스의 .app.tar.gz: tar, xattr, plutil
  // cli: dmg 둘 + 릴리스의 .app.tar.gz 둘
  darwin: { sh: 8, smoke: 2, wait: 0, cli: 4 },
  // NSIS setup, /P /UPDATE, 잠긴 파일 /S, uninstall, msiexec /i, /x + waitGone. cli: 설치본마다 chzzk-cli.exe help·status와 chzzk-app.exe의 하위 명령 거부(각 CLI_KILL_MS)
  windows: { sh: 6, smoke: 2, wait: 1, cli: 6 },
};
// 최악의 경우(모든 명령이 시간 제한까지 가고, Windows는 그때마다 진단 두 개도 시간 제한까지): ms
export function installBudgetMs(os) {
  const n = INSTALL_STEPS[os];
  const diag = os === 'windows' ? 2 * DIAG_TIMEOUT_MS : 0;
  const pkg = (n.pkg ?? 0) * (PKG_TIMEOUT_MS + PKG_DIAG.length * DIAG_TIMEOUT_MS) + (n.fetch ?? 0) * (PKG_FETCH_TIMEOUT_MS + PKG_DIAG.length * DIAG_TIMEOUT_MS);
  return n.sh * (SH_TIMEOUT_MS + diag) + pkg + n.smoke * (SMOKE_KILL_MS + diag) + n.wait * WAIT_GONE_MS + (n.cli ?? 0) * CLI_KILL_MS;
}

// 시간 제한에 걸린 뒤(Windows): 남은 프로세스 목록을 남기고 그 pid의 트리를 끝까지 죽여 본다.
// spawnSync는 직계 자식만 죽인다. 자식이 이미 끝났으면 /T가 손주(NSIS 제거기 사본·msiexec)에 닿지 못할 수 있어
// 목록이 원인 추적의 근거다.
function afterTimeout(pid) {
  if (!IS_WIN) return;
  for (const [bin, args] of [
    ['tasklist', ['/v']],
    ['taskkill', ['/T', '/F', '/PID', String(pid)]],
  ]) {
    const r = spawnSync(bin, args, { encoding: 'utf8', timeout: DIAG_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 24 });
    console.error(`--- ${bin} ${args.join(' ')} → ${r.status ?? r.error?.code}\n${(r.stdout ?? '').slice(-8000)}${(r.stderr ?? '').slice(-2000)}`);
  }
}

function sh(bin, args, { ok = [0], input, quiet = false, env, timeout = SH_TIMEOUT_MS } = {}) {
  log(`$ ${basename(bin)} ${args.join(' ')}`);
  const r = spawnSync(bin, args, { encoding: 'utf8', input, env: env ?? process.env, maxBuffer: 1 << 26, timeout, killSignal: 'SIGKILL' });
  if (r.error?.code === 'ETIMEDOUT') {
    afterTimeout(r.pid);
    throw new Error(failureText(bin, args, r, timeout));
  }
  if (r.error) throw new Error(`${bin}: ${r.error.message}`);
  if (!ok.includes(r.status)) throw new Error(failureText(bin, args, r, timeout));
  if (!quiet && (r.stdout || r.stderr)) process.stdout.write(`${r.stdout ?? ''}${r.stderr ?? ''}`);
  return r.stdout ?? '';
}

// 실패·시간 초과 메시지. spawnSync는 시간 초과로 죽인 뒤에도 그때까지 받은 stdout·stderr를 돌려주므로 끝부분을 붙인다
// (예전에는 시간 초과 때 이것을 버려 로그에 명령 줄 하나만 남았다, cicd.md 구현 중 변경 113).
export function failureText(bin, args, r, timeoutMs) {
  const head =
    r.error?.code === 'ETIMEDOUT'
      ? `${bin} ${args.join(' ')}: ${timeoutMs / 1000}초 안에 끝나지 않았다`
      : `${bin} ${args.join(' ')} → exit ${r.status ?? r.signal}`;
  const tail = (label, text) => (text ? `\n--- ${label} 끝부분\n${text.slice(-4000)}` : '');
  return `${head}${tail('stdout', r.stdout)}${tail('stderr', r.stderr)}`;
}

const asRoot = () => IS_WIN || !process.getuid || process.getuid() === 0;

// ---- 패키지 명령(linux deb) ----
// 2026-10-09 deb 설치(apt-get install ./x.deb)가 두 번 240초 동안 출력 없이 멈췄다(재실행은 15초). 출력이 버려져 원인을 못 봤으므로
// (cicd.md 구현 중 변경 113) 패키지 명령은 이렇게 돈다:
//  - 출력을 그대로 흘린다(stdio inherit): 줄마다 시각이 찍혀 멈춘 단계(마지막 Get:·Unpacking·트리거)가 로그에 남는다.
//  - 시간 제한을 sudo 안쪽 `timeout -k`에 둔다. 바깥 spawnSync의 SIGKILL은 sudo만 죽이고 apt-get·dpkg는 고아로 남아 잠금을
//    쥘 수 있다. timeout은 자기 프로세스 그룹 전체(apt 다운로드 메서드·dpkg 포함)에 신호를 보낸다.
//    다만 apt 기본 pty 모드는 dpkg를 setsid로 새 세션에 띄워 그룹 신호를 못 받을 수 있어 `Dpkg::Use-Pty=0`을 준다(그때만 그룹 전체에 닿는다).
//  - `stdbuf -oL -eL`: apt 출력이 줄 단위로 흘러, 죽을 때 버퍼에 갇힌 출력이 남지 않는다(stdbuf는 LD_PRELOAD를 물려 자식에게 전한다).
//  - `env DEBIAN_FRONTEND=noninteractive`: sudo의 env_reset을 지나 부모 환경 변수가 닿는다는 보장이 없다.
//  - 잠금은 명시적으로 기다리고(DPkg::Lock::Timeout) 미러는 다시 받고 연결 대기를 줄인다(Acquire::Retries·http::Timeout).
//  - 실패하면 PKG_DIAG(apt·dpkg 프로세스, 잠금 파일 보유자)를 남긴다. 설치는 dpkg --configure -a 뒤 한 번 더 한다.
//  - 2026-10-22~23 Azure 미러가 느려 의존성(webkit·gstreamer 약 50개)을 받다가 150초 제한에 세 번 걸렸다. 그래서 의존성은 설치 전에
//    --download-only로 따로, 더 긴 제한(PKG_FETCH_S)으로 받는다. 두 번째 시도는 partial/에 남은 파일을 이어 받는다.
//    설치는 캐시에서 풀기만 해 원래 제한(PKG_ATTEMPT_S) 그대로다.
export const PKG_ATTEMPT_S = 150; // 안쪽 timeout. 녹색 실행의 설치는 11~15초
export const PKG_KILL_GRACE_S = 10; // TERM 뒤 KILL까지
export const PKG_TIMEOUT_MS = (PKG_ATTEMPT_S + PKG_KILL_GRACE_S + 10) * 1000; // 바깥 제한: 안쪽이 늘 먼저 걸린다
export const PKG_FETCH_S = 360; // 의존성 받기의 안쪽 timeout. 녹색 실행은 수 초
export const PKG_FETCH_TIMEOUT_MS = (PKG_FETCH_S + PKG_KILL_GRACE_S + 10) * 1000;
export const APT_OPTS = ['-o', 'DPkg::Lock::Timeout=60', '-o', 'Acquire::Retries=3', '-o', 'Acquire::http::Timeout=30', '-o', 'Dpkg::Use-Pty=0'];
const DPKG_LOCKS = ['/var/lib/dpkg/lock-frontend', '/var/lib/dpkg/lock', '/var/cache/apt/archives/lock'];
export const PKG_DIAG = [
  ['sh', ['-c', "ps -ww -eo pid,ppid,etime,stat,cmd | grep -E 'apt|dpkg|unattended|/usr/lib/apt/methods' | grep -v grep"]],
  ['fuser', ['-v', ...DPKG_LOCKS]],
];

// 패키지 명령 하나의 실제 argv. root가 아니면 sudo로 감싼다.
export function pkgArgv(bin, args, { root = asRoot(), attemptS = PKG_ATTEMPT_S } = {}) {
  const inner = ['env', 'DEBIAN_FRONTEND=noninteractive', 'stdbuf', '-oL', '-eL', 'timeout', '-k', `${PKG_KILL_GRACE_S}s`, `${attemptS}s`, bin, ...args];
  return root ? inner : ['sudo', ...inner];
}

// 실패한 패키지 명령 뒤의 진단. 각자 DIAG_TIMEOUT_MS로 끊고, 진단의 실패는 무시한다.
function pkgDiag() {
  for (const [bin, args] of PKG_DIAG) {
    const argv = bin === 'fuser' && !asRoot() ? ['sudo', bin, ...args] : [bin, ...args];
    const r = spawnSync(argv[0], argv.slice(1), { encoding: 'utf8', timeout: DIAG_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 24 });
    console.error(`--- 진단 ${argv.join(' ')} → ${r.status ?? r.error?.code ?? r.signal}\n${(r.stdout ?? '').slice(-8000)}${(r.stderr ?? '').slice(-2000)}`);
  }
}

// 패키지 명령 하나. 반환: { ok, why }. 실패면 진단을 남긴다.
function pkg(bin, args, { attemptS = PKG_ATTEMPT_S, outerMs = PKG_TIMEOUT_MS } = {}) {
  const argv = pkgArgv(bin, args, { attemptS });
  log(`$ ${argv.join(' ')}`);
  const started = Date.now();
  const r = spawnSync(argv[0], argv.slice(1), { stdio: ['ignore', 'inherit', 'inherit'], timeout: outerMs, killSignal: 'SIGKILL' });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  if (!r.error && r.status === 0) return { ok: true, why: null };
  const why = r.error
    ? `${bin}: ${r.error.code === 'ETIMEDOUT' ? `바깥 제한 ${outerMs / 1000}초에 죽였다` : r.error.message}`
    : `${bin} → exit ${r.status ?? r.signal}${r.status === 124 || r.status === 137 ? `(안쪽 제한 ${attemptS}초)` : ''}`;
  console.error(`smoke: ${why}, ${secs}초`);
  pkgDiag();
  return { ok: false, why };
}

// 첫 시도가 실패하면 repair 뒤 한 번 더. run·repair는 { ok, why }를 돌려준다. 반환: 마지막 결과(시도 수 포함).
// 실행 스모크 오류(Error|null)와 purge 실패 이유(string|null)를 하나로. 둘 다면 합친다.
export function combineSmokeErrors(runErr, purgeWhy) {
  const purgeMsg = purgeWhy ? `deb 제거: ${purgeWhy}` : null;
  if (runErr && purgeMsg) return new Error(`${runErr.message} / ${purgeMsg}`);
  if (runErr) return runErr;
  return purgeMsg ? new Error(purgeMsg) : null;
}

export function retryOnce(run, repair) {
  const first = run();
  if (first.ok) return { ...first, attempts: 1 };
  repair();
  const second = run();
  return second.ok ? { ...second, firstWhy: first.why, attempts: 2 } : { ok: false, why: `두 번 실패: ${first.why} / ${second.why}`, attempts: 2 };
}

// 임시 폴더를 지운다. WebView 데이터도 이 안에 있어 앱이 끝난 직후 WebView2 자식 프로세스가 파일을 잠깐 쥘 수 있다: 다시 해 보고,
// 그래도 남으면 경고만 한다(정리 실패가 스모크 판정을 덮지 않는다).
export function removeWork(dir, rm = rmSync) {
  try {
    rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (e) {
    console.error(`smoke: 경고: 임시 폴더를 지우지 못했다(${e.code ?? e.message}): ${dir}`);
  }
}

// 실행 파일 하나를 --smoke로 돌린다. 반환: { ok, why }
export function runSmoke(exe, { env = {}, label = basename(exe), auth } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'chzzk-smoke-'));
  const out = join(work, 'marker.json');
  const version = workspaceVersion();
  let cmd = exe;
  let args = ['--smoke'];
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    const xvfb = which('xvfb-run');
    if (!xvfb) return { ok: false, why: 'DISPLAY가 없고 xvfb-run도 없다(apt-get install xvfb)', env: true };
    cmd = xvfb;
    args = ['-a', exe, '--smoke'];
  }
  log(`${label}: ${[cmd, ...args].join(' ')}`);
  const started = Date.now();
  const r = spawnSync(cmd, args, {
    stdio: ['ignore', 'inherit', 'inherit'],
    timeout: SMOKE_KILL_MS,
    killSignal: 'SIGKILL',
    env: { ...process.env, ...env, CHZZK_SMOKE_OUT: out, CHZZK_SMOKE_DIR: join(work, 'data') },
  });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  try {
    if (r.error && r.error.code !== 'ETIMEDOUT') return { ok: false, why: `실행 실패: ${r.error.message}` };
    if (r.status === null) {
      if (r.error?.code === 'ETIMEDOUT') afterTimeout(r.pid);
      return { ok: false, why: `${secs}초 뒤 신호 ${r.signal}로 멈췄다(바깥 제한 ${SMOKE_KILL_MS / 1000}초)` };
    }
    const text = existsSync(out) ? readFileSync(out, 'utf8') : null;
    if (text !== null) log(`${label}: 마커 ${text.trim()}`);
    if (r.status !== 0) return { ok: false, why: `exit ${r.status}(${secs}초)${r.status === 2 ? ' — 60초 안에 frontend_ready가 오지 않았다' : ''}` };
    if (text === null) return { ok: false, why: 'exit 0인데 마커 파일이 없다' };
    const m = checkMarker(text, version, { auth });
    if (!m.ok) return m;
    const markerPath = join(work, 'data', 'data', CRASH_FILES[0]);
    const exit = checkSmokeExitMarker(existsSync(markerPath) ? readFileSync(markerPath, 'utf8') : null);
    if (!exit.ok) return exit;
    log(`${label}: t_show_ms=${m.tShowMs} t_ready_ms=${m.tReadyMs}(관찰만)`);
    log(`${label}: 통과(${secs}초)`);
    return { ok: true, why: null };
  } finally {
    removeWork(work);
  }
}

// ---- 명령줄 스모크(cli-mode.md §14.3) ----
// 같은 바이너리가 `help`·`status`에서는 Tauri를 만들지 않고 끝난다. 화면이 없어도(Linux는 DISPLAY·WAYLAND_DISPLAY를 지운다) 돈다.
// `status`는 로그인을 쓰는 빌드(릴리스·CHZZK_WORKER_BASE)면 로그인 없는 임시 데이터 폴더에서 코드 3, 쓰지 않는 debug 빌드면 코드 0이다.
export const CLI_KILL_MS = 20_000; // help·status는 1초 안에 끝난다. 설치 스모크 예산(linux 30분 작업 제한)에 들어가는 최악 시간이라 짧게 둔다

// help 출력 → { ok, why }
export function checkCliHelp({ status, stdout }) {
  if (status !== 0) return { ok: false, why: `help가 exit ${status}(0이어야 한다)` };
  for (const w of ['download', 'login', '종료 코드']) {
    if (!stdout.includes(w)) return { ok: false, why: `help 출력에 "${w}"가 없다` };
  }
  return { ok: true, why: null };
}

// status 출력 → { ok, why }. auth가 true면 로그인 필요(3), false면 로그인 안 씀(0), undefined면 둘 중 하나
export function checkCliStatus({ status, stdout }, version, { auth } = {}) {
  if (!stdout.includes(`버전: ${version}`)) return { ok: false, why: `status 출력에 "버전: ${version}"이 없다: ${JSON.stringify(stdout.slice(0, 200))}` };
  const signedOut = status === 3 && stdout.includes('로그인 필요');
  const noAuth = status === 0 && stdout.includes('로그인을 쓰지 않아요');
  if (!signedOut && !noAuth) return { ok: false, why: `status가 exit ${status}: 로그인 필요(3) 또는 로그인을 쓰지 않음(0)이어야 한다: ${JSON.stringify(stdout.slice(0, 200))}` };
  if (auth === true && !signedOut) return { ok: false, why: '릴리스 번들은 로그인이 켜져 있어야 한다(status가 로그인 필요를 말하지 않았다)' };
  if (auth === false && !noAuth) return { ok: false, why: 'status가 로그인을 쓰지 않는 빌드를 말하지 않았다' };
  return { ok: true, why: null };
}

export function runCliSmoke(exe, { label = basename(exe), auth, env: extra = {} } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'chzzk-cli-'));
  const env = { ...process.env, ...extra, CHZZK_SMOKE_DIR: join(work, 'data') };
  delete env.DISPLAY;
  delete env.WAYLAND_DISPLAY;
  const run = (args) => {
    log(`${label}: ${basename(exe)} ${args.join(' ')}`);
    const r = spawnSync(exe, args, { encoding: 'utf8', env, timeout: CLI_KILL_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 24 });
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
  };
  try {
    const help = run(['help']);
    if (help.error) return { ok: false, why: `명령줄 실행 실패: ${help.error.message}` };
    const h = checkCliHelp(help);
    if (!h.ok) return h;
    const st = run(['status']);
    if (st.error) return { ok: false, why: `명령줄 실행 실패: ${st.error.message}` };
    const c = checkCliStatus(st, workspaceVersion(), { auth });
    if (!c.ok) return c;
    log(`${label}: 명령줄 help·status 통과`);
    return { ok: true, why: null };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// ---- 번들 표 ----

export function bundleSpec(root = ROOT) {
  return JSON.parse(readFileSync(join(root, 'release/expected-artifacts.json'), 'utf8'));
}

// collect가 쓴 bundles.json → { release, files: { kind: 파일 경로 } }
function collected(dir) {
  const p = join(dir, 'bundles.json');
  if (!existsSync(p)) throw new Error(`${p}가 없다(bundle gate가 먼저 돌아야 한다)`);
  const b = JSON.parse(readFileSync(p, 'utf8'));
  return { release: b.release === true, files: Object.fromEntries(b.artifacts.map((a) => [a.kind, join(dir, a.file)])) };
}

// NSIS 설치기 템플릿 글 → 기본 설치 폴더 이름(`!define INSTALLDIRNAME "<이름>"`, 정확히 한 줄). 제품명이 아니라 이것이 폴더가 된다
export function nsisInstallDirName(text) {
  const m = [...text.matchAll(/^!define INSTALLDIRNAME "([^"]+)"\s*$/gm)];
  if (m.length !== 1) throw new Error(`installer.nsi의 !define INSTALLDIRNAME 줄이 ${m.length}개다(1개여야 한다)`);
  return m[0][1];
}

const installDirName = () => nsisInstallDirName(readFileSync(join(ROOT, 'app/src-tauri/windows/installer.nsi'), 'utf8'));

// 정확히 하나. 아니면 예외(무엇이 있었는지 함께).
function one(list, what) {
  if (list.length !== 1) throw new Error(`${what}: ${list.length}개(${list.join(', ') || '없음'}) — 정확히 하나여야 한다`);
  return list[0];
}

// 설치기·제거기가 함께 쓰는 동시 실행 뮤텍스(installer-ui.nsh CUI_SINGLE_INSTANCE, #309). 이름은 identifier로 짓는다
export const SETUP_MUTEX = `Local\\${APP_IDENTIFIER}.setup`;

// 그 뮤텍스가 풀릴 때까지(= 설치기·제거기가 모두 끝날 때까지) 기다린다. NSIS 제거기는 자신을 임시 폴더로 복사해 다시 띄우고
// 곧바로 끝나므로, 설치 폴더가 사라진 뒤에도 복사본이 잠깐 더 돈다. 그 사이에 다음 설치기를 띄우면 겹친 실행이라 1618로 끝난다
function waitSetupIdle(ms) {
  const ps =
    `$end=(Get-Date).AddMilliseconds(${ms}); $m=$null; ` +
    `while([Threading.Mutex]::TryOpenExisting('${SETUP_MUTEX}',[ref]$m)){ $m.Dispose(); $m=$null; if((Get-Date) -gt $end){ exit 1 }; Start-Sleep -Milliseconds 300 }; exit 0`;
  return spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore' }).status === 0;
}

function waitGone(path, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!existsSync(path)) return true;
    spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},500)']);
  }
  return !existsSync(path);
}

// ---- linux ----

// deb의 의존성만 받는 apt-get 인자(설치는 하지 않는다)
export function debFetchArgs(deb) {
  return [...APT_OPTS, 'install', '-y', '--no-install-recommends', '--download-only', deb];
}

function smokeDeb(deb) {
  const name = sh('dpkg-deb', ['-f', deb, 'Package'], { quiet: true }).trim();
  const fetch = retryOnce(
    () => pkg('apt-get', debFetchArgs(resolve(deb)), { attemptS: PKG_FETCH_S, outerMs: PKG_FETCH_TIMEOUT_MS }),
    () => {},
  );
  if (!fetch.ok) throw new Error(`deb 의존성 받기: ${fetch.why}`);
  if (fetch.attempts > 1) console.log(`::warning::deb 의존성 받기 1차 실패(재시도로 통과): ${String(fetch.firstWhy ?? '').split('\n')[0]}`);
  const inst = retryOnce(
    () => pkg('apt-get', [...APT_OPTS, 'install', '-y', '--no-install-recommends', resolve(deb)]),
    // 끊긴 dpkg를 마저 설정한다(안 하면 다음 apt-get이 "dpkg was interrupted"로 멈춘다). 받아 둔 .deb는 캐시에 남는다
    () => pkg('dpkg', ['--configure', '-a']),
  );
  if (!inst.ok) throw new Error(`deb 설치: ${inst.why}`);
  if (inst.attempts > 1) {
    log(`deb ${name}: 두 번째 시도에서 설치됐다`);
    console.log(`::warning::deb 설치 1차 실패(재시도로 통과): ${String(inst.firstWhy ?? '').split('\n')[0]}`);
  }
  let runErr = null;
  try {
    const bins = sh('dpkg', ['-L', name], { quiet: true })
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^\/usr\/bin\/[^/]+$/.test(l));
    const exe = one(bins, `deb ${name}의 /usr/bin 실행 파일`);
    const r = runSmoke(exe, { label: `deb ${basename(exe)}`, auth: true });
    if (!r.ok) throw new Error(r.why);
    const c = runCliSmoke(exe, { label: `deb ${basename(exe)}`, auth: true });
    if (!c.ok) throw new Error(c.why);
  } catch (e) {
    runErr = e;
  }
  const p = pkg('apt-get', [...APT_OPTS, 'purge', '-y', name]);
  const fail = combineSmokeErrors(runErr, p.ok ? null : p.why);
  if (fail) throw fail;
  const s = spawnSync('dpkg', ['-s', name], { encoding: 'utf8' });
  if (s.status === 0) throw new Error(`제거 뒤에도 dpkg -s ${name}가 0이다`);
  log(`deb ${name}: 설치·실행·제거 통과`);
}

function smokeAppImage(file) {
  const work = mkdtempSync(join(tmpdir(), 'chzzk-appimage-'));
  try {
    const copy = join(work, basename(file));
    cpSync(file, copy);
    chmodSync(copy, 0o755);
    // FUSE 없이 풀어서 실행한다(러너·컨테이너에 libfuse2가 없을 수 있다)
    const r = runSmoke(copy, { env: { APPIMAGE_EXTRACT_AND_RUN: '1' }, label: 'AppImage', auth: true });
    if (!r.ok) throw new Error(r.why);
    const c = runCliSmoke(copy, { env: { APPIMAGE_EXTRACT_AND_RUN: '1' }, label: 'AppImage', auth: true });
    if (!c.ok) throw new Error(c.why);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// ---- darwin ----

function smokeDmg(dmg) {
  const work = mkdtempSync(join(tmpdir(), 'chzzk-dmg-'));
  const mnt = join(work, 'mnt');
  mkdirSync(mnt);
  sh('hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mnt, resolve(dmg)]);
  try {
    const app = one(readdirSync(mnt).filter((n) => n.endsWith('.app')), 'dmg 안의 .app');
    const dest = join(work, 'Applications');
    mkdirSync(dest);
    sh('ditto', [join(mnt, app), join(dest, app)]);
    sh('xattr', ['-dr', 'com.apple.quarantine', join(dest, app)]);
    const exeName = sh('plutil', ['-extract', 'CFBundleExecutable', 'raw', '-o', '-', join(dest, app, 'Contents/Info.plist')], { quiet: true }).trim();
    const exe = join(dest, app, 'Contents/MacOS', exeName);
    if (!existsSync(exe)) throw new Error(`CFBundleExecutable ${exeName}이 ${app}에 없다`);
    const r = runSmoke(exe, { label: `dmg ${app}`, auth: true });
    if (!r.ok) throw new Error(r.why);
    const c = runCliSmoke(exe, { label: `dmg ${app}`, auth: true });
    if (!c.ok) throw new Error(c.why);
  } finally {
    sh('hdiutil', ['detach', mnt]);
    rmSync(work, { recursive: true, force: true });
  }
  log('dmg: 설치·실행 통과');
}

// updater가 받는 .app.tar.gz(릴리스): 풀어서 그 안의 .app이 뜨는지
function smokeAppTar(tgz) {
  const work = mkdtempSync(join(tmpdir(), 'chzzk-apptar-'));
  try {
    sh('tar', ['-xzf', resolve(tgz), '-C', work]);
    const app = one(readdirSync(work).filter((n) => n.endsWith('.app')), '.app.tar.gz 안의 .app');
    sh('xattr', ['-dr', 'com.apple.quarantine', join(work, app)]);
    const exeName = sh('plutil', ['-extract', 'CFBundleExecutable', 'raw', '-o', '-', join(work, app, 'Contents/Info.plist')], { quiet: true }).trim();
    const exe = join(work, app, 'Contents/MacOS', exeName);
    if (!existsSync(exe)) throw new Error(`CFBundleExecutable ${exeName}이 ${app}에 없다`);
    const r = runSmoke(exe, { label: `app.tar.gz ${app}`, auth: true });
    if (!r.ok) throw new Error(r.why);
    const c = runCliSmoke(exe, { label: `app.tar.gz ${app}`, auth: true });
    if (!c.ok) throw new Error(c.why);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  log('app.tar.gz: 풀기·실행 통과');
}

// ---- windows ----

// 표의 windows.consoleExe(설치기가 앱 exe 옆에 놓는 콘솔 실행 파일). 없으면 null
export const consoleExeName = (root = ROOT) => bundleSpec(root).windows?.consoleExe ?? null;

// 설치 폴더의 앱 exe: 제거기와 콘솔 실행 파일을 뺀 .exe가 정확히 하나
export function appExeIn(dir, files = readdirSync(dir), consoleExe = consoleExeName()) {
  const skip = (n) => /^uninstall\.exe$/i.test(n) || (consoleExe && n.toLowerCase() === consoleExe.toLowerCase());
  return one(files.filter((n) => /\.exe$/i.test(n) && !skip(n)), `${dir}의 앱 exe`);
}
const exeIn = (dir) => appExeIn(dir);

// Windows GUI 실행 파일은 명령줄 하위 명령을 받으면 안내 한 줄을 쓰고 코드 2로 끝난다(받지도 창을 만들지도 않는다)
export function guiRefusesCli(appExe, label = basename(appExe)) {
  log(`${label}: ${basename(appExe)} help (GUI exe는 명령줄을 받지 않는다)`);
  const work = mkdtempSync(join(tmpdir(), 'chzzk-gui-cli-'));
  try {
    const g = spawnSync(appExe, ['help'], { encoding: 'utf8', timeout: CLI_KILL_MS, killSignal: 'SIGKILL', env: { ...process.env, CHZZK_SMOKE_DIR: join(work, 'data') } });
    if (g.error) return { ok: false, why: `${basename(appExe)} 실행 실패: ${g.error.message}` };
    if (g.status !== 2) return { ok: false, why: `${basename(appExe)} help가 exit ${g.status}(GUI exe는 2여야 한다)` };
    return { ok: true, why: null };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// 설치된 콘솔 실행 파일로 명령줄 스모크 + GUI exe가 명령줄 하위 명령을 거부하는지(안내 뒤 코드 2, 창을 만들지 않는다).
// 반환: { ok, why }. 설치 스모크는 이것을 제거 뒤에 판정한다
export function smokeConsole(dir, label) {
  const name = consoleExeName();
  if (!name) return { ok: true, why: null };
  const found = readdirSync(dir).find((n) => n.toLowerCase() === name.toLowerCase());
  if (!found) return { ok: false, why: `${label}: 설치 폴더에 ${name}가 없다(${readdirSync(dir).join(', ')})` };
  const c = runCliSmoke(join(dir, found), { label: `${label} ${found}`, auth: true });
  if (!c.ok) return { ok: false, why: `${label}: ${c.why}` };
  const app = appExeIn(dir);
  const g = guiRefusesCli(join(dir, app), `${label} ${app}`);
  if (!g.ok) return { ok: false, why: `${label}: ${g.why}` };
  return { ok: true, why: null };
}

function installedDir(candidates, what) {
  return one(candidates.filter((d) => existsSync(d)), `${what} 설치 폴더(후보 ${candidates.join(', ')})`);
}

// 설치 폴더 맨 위 파일의 이름 → 크기·고친 시각. 되돌리기가 옛 파일을 그대로 되살렸는지 견준다
export function fileMarks(dir) {
  const files = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort();
  return Object.fromEntries(files.map((n) => {
    const st = statSync(join(dir, n));
    return [n, `${st.size}:${st.mtimeMs}`];
  }));
}

// 업데이트 경로(#311): 앱의 업데이터가 부르는 /P /UPDATE가 0으로 끝나는지, 마지막에 쓰는 uninstall.exe가 잠겨 있으면
// 32로 끝나고 먼저 바꾼 파일까지 되돌리는지
function smokeNsisUpdate(setup, dir) {
  sh(resolve(setup), ['/P', '/UPDATE']);
  const before = fileMarks(dir);
  const locked = join(dir, 'uninstall.exe');
  const ready = join(mkdtempSync(join(tmpdir(), 'chzzk-lock-')), 'ready');
  const q = (p) => `'${p.replaceAll("'", "''")}'`;
  const holder = spawn(
    'powershell',
    ['-NoProfile', '-Command', `$f=[IO.File]::Open(${q(locked)},'Open','Read','None'); [IO.File]::WriteAllText(${q(ready)},'1'); Start-Sleep -Seconds 300`],
    { stdio: 'ignore' },
  );
  try {
    const r = waitFor(30_000, () => ({ ok: existsSync(ready), why: 'uninstall.exe를 잠그지 못했다' }));
    if (!r.ok) throw new Error(`NSIS 잠긴 파일: ${r.why}`);
    sh(resolve(setup), ['/S', '/UPDATE'], { ok: [32] });
  } finally {
    spawnSync('taskkill', ['/PID', String(holder.pid), '/T', '/F'], { stdio: 'ignore' });
    rmSync(dirname(ready), { recursive: true, force: true });
  }
  const after = fileMarks(dir);
  if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`NSIS 잠긴 파일: 되돌린 뒤 파일이 다르다: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  log('NSIS: 업데이트(/P /UPDATE)와 잠긴 파일 되돌리기 통과');
}

function smokeNsis(setup) {
  const name = installDirName();
  sh(resolve(setup), ['/S']);
  const local = process.env.LOCALAPPDATA;
  const dir = installedDir([join(local, name), join(local, 'Programs', name)], 'NSIS');
  const exe = join(dir, exeIn(dir));
  const r = runSmoke(exe, { label: `NSIS ${basename(exe)}`, auth: true });
  const con = smokeConsole(dir, 'NSIS');
  smokeNsisUpdate(setup, dir);
  const uninstall = join(dir, 'uninstall.exe');
  if (!existsSync(uninstall)) throw new Error(`${uninstall}가 없다`);
  sh(uninstall, ['/S']);
  // NSIS 제거기는 자신을 임시 폴더로 복사해 다시 띄우고 곧바로 끝난다. 폴더가 사라질 때까지 기다린다.
  // 기본 설치 폴더는 앱이 User Data·logs·cache를 두는 %LOCALAPPDATA% 폴더이기도 하고, 조용한 제거는 앱 데이터를 남긴다.
  // 그래서 이 검사는 스모크 실행이 그 안에 아무것도 쓰지 않았다(WebView까지 임시 폴더를 썼다)는 것도 함께 본다
  if (!waitGone(dir, WAIT_GONE_MS)) throw new Error(`제거 뒤 ${WAIT_GONE_MS / 1000}초가 지나도 ${dir}가 남아 있다: ${readdirSync(dir).join(', ')}`);
  if (!waitSetupIdle(WAIT_GONE_MS)) throw new Error(`제거 뒤 ${WAIT_GONE_MS / 1000}초가 지나도 제거기가 끝나지 않았다(${SETUP_MUTEX})`);
  if (!r.ok) throw new Error(r.why);
  if (!con.ok) throw new Error(con.why);
  log('NSIS: 설치·실행·제거 통과');
  if (migrationSmokeAllowed()) smokeNsisMigration(setup);
}

// ---- 옛 데이터 폴더 이전과 앱 데이터 지우기(app.md 구현 중 변경 973) ----
// 설치본을 격리 없이 한 번 띄워 실제 %APPDATA%에서 옮기고 지운다. 그래서 쓰고 버리는 GitHub 실행기에서만 돈다
export function migrationSmokeAllowed(env = process.env, platform = process.platform) {
  return platform === 'win32' && env.CI === 'true' && env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted';
}

// PowerShell이 한 줄에 하나씩 찍은 pid
export const parsePids = (text) => text.split(/\s+/).filter((x) => /^\d+$/.test(x)).map(Number);
// 그 실행 파일의 프로세스 pid(없으면 빈 목록)
function imagePids(image) {
  const name = image.replace(/\.exe$/i, '').replaceAll("'", "''");
  const cmd = `Get-Process -Name '${name}' -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }`;
  return parsePids(spawnSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', timeout: DIAG_TIMEOUT_MS }).stdout ?? '');
}

export const MIGRATION_SEED = {
  'jobs.json': '{"v":1,"nextId":77,"jobs":[]}',
  'library.json': '{"v":1,"records":[]}',
  'session.json': '{"smoke":"session"}',
  'memo.txt': 'user file',
};
// 받은 기록·녹화의 썸네일(app.md 구현 중 변경 983): 앱이 만든 이름 둘(그림, 쓰다 만 임시 파일)과 사용자가 둔 파일
const THUMB = `${'0'.repeat(32)}.img`;
const THUMB_TEMP = `${THUMB}.Ab12Cd.tmp`;
const THUMB_USER = 'my-photo.jpg';
function seedThumbs(dir, files) {
  mkdirSync(join(dir, 'thumbs'), { recursive: true });
  for (const n of files) writeFileSync(join(dir, 'thumbs', n), 'thumb');
}

// 완료 표식 원문과 옛 폴더에 남은 파일 이름 → { ok, why }
export function checkMigrated(markerText, oldNames, seed = MIGRATION_SEED) {
  if (markerText === null) return { ok: false, why: '완료 표식(data-dir.json)이 없다' };
  let m;
  try {
    m = JSON.parse(markerText);
  } catch {
    return { ok: false, why: '완료 표식이 JSON이 아니다' };
  }
  if (m.state !== 'done') return { ok: false, why: `표식 상태가 ${JSON.stringify(m.state)}다` };
  for (const [name, body] of Object.entries(seed)) {
    const want = createHash('sha256').update(body).digest('hex');
    if (!m.files?.some((f) => f.name === name && f.sha256 === want)) return { ok: false, why: `표식에 ${name}이 원래 내용으로 없다` };
  }
  if (oldNames.length) return { ok: false, why: `옛 폴더에 남았다: ${oldNames.join(', ')}` };
  return { ok: true, why: null };
}

function waitFor(ms, f) {
  const until = Date.now() + ms;
  for (;;) {
    const r = f();
    if (r.ok || Date.now() > until) return r;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
}

function smokeNsisMigration(setup) {
  const [fresh, old] = userDataDirs();
  const local = process.env.LOCALAPPDATA;
  const dir = join(local, installDirName());
  const oldLocal = join(local, APP_IDENTIFIER);
  for (const d of [fresh, old, dir, oldLocal]) if (existsSync(d)) throw new Error(`이전 시험 전에 ${d}가 이미 있다`);
  mkdirSync(join(oldLocal, 'EBWebView'), { recursive: true });
  mkdirSync(join(oldLocal, 'logs'), { recursive: true });
  writeFileSync(join(oldLocal, 'logs', 'smoke-old.log'), 'old log');
  mkdirSync(old, { recursive: true });
  for (const [n, body] of Object.entries(MIGRATION_SEED)) writeFileSync(join(old, n), body);
  seedThumbs(old, [THUMB]);

  sh(resolve(setup), ['/S']);
  const child = spawn(join(dir, exeIn(dir)), [], { stdio: 'ignore' });
  // 앱·제거기가 방금 지운 폴더는 빈 목록이다(있는지 먼저 묻고 열면 그 사이에 사라진다)
  const names = (d) => {
    try {
      return readdirSync(d);
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  };
  try {
    const r = waitFor(60_000, () => {
      const p = join(fresh, 'data-dir.json');
      return checkMigrated(existsSync(p) ? readFileSync(p, 'utf8') : null, names(old));
    });
    if (!r.ok) throw new Error(`NSIS 이전: ${r.why}`);
    // 앱이 새 폴더로 열렸는가: 새 자리에 WebView 데이터가 생기고, 새 로그에 창을 보였다는 줄이 남는다(show.rs)
    const w = waitFor(60_000, () => {
      if (!existsSync(join(dir, 'User Data', 'EBWebView'))) return { ok: false, why: '새 WebView 폴더가 생기지 않았다' };
      const logs = names(join(dir, 'logs')).map((n) => readFileSync(join(dir, 'logs', n), 'utf8')).join('\n');
      return { ok: logs.includes('main 창을 보임'), why: '새 로그에 창을 보였다는 줄이 없다' };
    });
    if (!w.ok) throw new Error(`NSIS 이전: ${w.why}`);
    // 앱이 켜진 채 업데이트: 설치기가 앱을 닫고 바꾼 뒤 /R로 다시 연다(새 pid). 다시 열린 앱이 물려받은 파이프를 쥐지 않게 stdio는 끈다
    const was = imagePids(exeIn(dir));
    const up = spawnSync(resolve(setup), ['/P', '/UPDATE', '/R'], { stdio: 'ignore', timeout: SH_TIMEOUT_MS, killSignal: 'SIGKILL' });
    if (up.status !== 0) throw new Error(`NSIS 켜진 채 업데이트: exit ${up.status ?? up.error?.code}`);
    const again = waitFor(60_000, () => {
      const now = imagePids(exeIn(dir));
      return { ok: now.length > 0 && now.every((p) => !was.includes(p)), why: `앱이 새로 열리지 않았다(전 [${was}], 뒤 [${now}])` };
    });
    if (!again.ok) throw new Error(`NSIS 켜진 채 업데이트: ${again.why}`);
    spawnSync('taskkill', ['/IM', exeIn(dir), '/T', '/F'], { stdio: 'ignore' });
  } finally {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  }
  const jobs = JSON.parse(readFileSync(join(fresh, 'jobs.json'), 'utf8'));
  if (jobs.nextId !== 77) throw new Error(`NSIS 이전: 앱이 옮긴 작업 목록을 쓰지 않는다(nextId ${jobs.nextId})`);
  if (readFileSync(join(fresh, 'memo.txt'), 'utf8') !== MIGRATION_SEED['memo.txt']) throw new Error('NSIS 이전: memo.txt 내용이 다르다');
  if (names(join(fresh, 'thumbs')).join() !== THUMB) throw new Error('NSIS 이전: 썸네일이 옮겨지지 않았다');
  if (!existsSync(join(dir, 'logs', 'smoke-old.log'))) throw new Error('NSIS 이전: 옛 로그가 옮겨지지 않았다');
  if (existsSync(oldLocal)) throw new Error(`NSIS 이전: ${oldLocal}이 남았다`);

  // 제거 + 앱 데이터 지우기: 두 폴더 모두 앱 것은 사라지고 사용자가 둔 파일만 남는다
  mkdirSync(old, { recursive: true });
  for (const [n, body] of Object.entries(MIGRATION_SEED)) writeFileSync(join(old, n), body);
  writeFileSync(join(fresh, 'jobs.json.backup.zip'), 'user backup');
  seedThumbs(old, [THUMB]);
  seedThumbs(fresh, [THUMB, THUMB_TEMP, THUMB_USER]);
  sh(join(dir, 'uninstall.exe'), ['/S', '/CUIDATA=1']);
  const want = ['jobs.json.backup.zip', 'memo.txt', 'thumbs'];
  const u = waitFor(WAIT_GONE_MS, () => {
    const left = names(fresh).sort();
    const oldLeft = names(old);
    const thumbs = names(join(fresh, 'thumbs'));
    return {
      ok: !existsSync(dir) && left.join() === want.join() && thumbs.join() === THUMB_USER && oldLeft.join() === 'memo.txt',
      why: `설치 폴더 [${names(dir).join(', ')}], 데이터 폴더 [${left.join(', ')}], 썸네일 폴더 [${thumbs.join(', ')}], 옛 폴더 [${oldLeft.join(', ')}]`,
    };
  });
  if (!u.ok) throw new Error(`NSIS 데이터 지우기: ${u.why}`);
  if (!waitSetupIdle(WAIT_GONE_MS)) throw new Error(`NSIS 데이터 지우기: 제거기가 끝나지 않았다(${SETUP_MUTEX})`);
  for (const n of want) rmSync(join(fresh, n), { recursive: true });
  rmdirSync(fresh);
  rmSync(join(old, 'memo.txt'));
  rmdirSync(old);
  log('NSIS: 옛 데이터 이전과 앱 데이터 지우기 통과');
}

// msiexec /l*v 로그(UTF-16LE를 푼 글) → 마지막 `Property(S): INSTALLDIR = <경로>`(끝의 \ 제거). 없으면 null
export function msiInstallDir(text) {
  let dir = null;
  for (const m of text.matchAll(/^Property\(S\): INSTALLDIR = (.+?)\s*$/gm)) dir = m[1];
  return dir ? dir.replace(/[\\/]+$/, '') : null;
}

function smokeMsi(msi) {
  const work = mkdtempSync(join(tmpdir(), 'chzzk-msi-'));
  const abs = resolve(msi);
  try {
    // 3010 = 성공, 재부팅 필요(/norestart)
    sh('msiexec', ['/i', abs, '/qn', '/norestart', '/l*v', join(work, 'install.log')], { ok: [0, 3010] });
    // 설치 폴더는 WiX 템플릿이 정한다(실측: Program Files\<productName>이 아니었다). 설치 로그의 INSTALLDIR을 읽는다
    const dir = msiInstallDir(readFileSync(join(work, 'install.log')).toString('utf16le'));
    if (!dir || !existsSync(dir)) throw new Error(`MSI 설치 로그의 INSTALLDIR(${dir ?? '없음'})이 없다`);
    log(`MSI 설치 폴더: ${dir}`);
    const exe = join(dir, exeIn(dir));
    const r = runSmoke(exe, { label: `MSI ${basename(exe)}`, auth: true });
    const con = smokeConsole(dir, 'MSI');
    sh('msiexec', ['/x', abs, '/qn', '/norestart', '/l*v', join(work, 'uninstall.log')], { ok: [0, 3010] });
    if (existsSync(exe)) throw new Error(`제거 뒤에도 ${exe}가 남아 있다`);
    if (!r.ok) throw new Error(r.why);
    if (!con.ok) throw new Error(con.why);
  } catch (e) {
    for (const f of ['install.log', 'uninstall.log']) {
      const p = join(work, f);
      // msiexec 로그는 UTF-16LE다. 실패 원인 줄만 보인다
      if (existsSync(p)) {
        const t = readFileSync(p).toString('utf16le');
        const lines = t.split(/\r?\n/).filter((l) => /error|return value 3|failed/i.test(l)).slice(-30);
        console.error(`--- ${f}(오류 줄)\n${lines.join('\n')}`);
      }
    }
    throw e;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  log('MSI: 설치·실행·제거 통과');
}

export const INSTALLERS = { deb: smokeDeb, appimage: smokeAppImage, dmg: smokeDmg, apptar: smokeAppTar, nsis: smokeNsis, msi: smokeMsi };

function cmdInstall(dir) {
  const os = osKey();
  const spec = bundleSpec()[os]?.artifacts;
  if (!spec) {
    console.error(`smoke install: ${os}의 번들 표가 없다(release/expected-artifacts.json)`);
    return 2;
  }
  const { release, files } = collected(dir);
  let bad = 0;
  // release 전용 항목(.app.tar.gz)은 릴리스로 모은 폴더에만 있다
  for (const a of spec.filter((x) => release || !x.release)) {
    const f = files[a.kind];
    try {
      if (!f || !existsSync(f)) throw new Error(`${a.kind} 파일이 없다(${dir})`);
      log(`== ${a.kind}: ${basename(f)} (${statSync(f).size} bytes)`);
      INSTALLERS[a.smoke](f);
    } catch (e) {
      bad++;
      console.error(`::error::smoke install ${a.kind}: ${e.message}`);
    }
  }
  return bad ? 1 : 0;
}

function cmdBin(exe) {
  const path = exe ?? join(targetDir(), 'debug', `chzzk-app${IS_WIN ? '.exe' : ''}`);
  if (!existsSync(path)) {
    console.error(`smoke bin: ${path}가 없다(먼저 tauri-build gate의 debug 빌드)`);
    return 2;
  }
  const dataDirs = userDataDirs();
  const before = dataDirs.map(crashFilesSnapshot);
  const r = runSmoke(path, { label: 'debug 빌드' });
  if (!r.ok) {
    console.error(`::error::smoke bin: ${r.why}`);
    return r.env ? 2 : 1;
  }
  const crash = checkCrashDirs(dataDirs, before, { ci: process.env.CI === 'true' });
  if (!crash.ok) {
    console.error(`::error::smoke bin: ${crash.why}`);
    return 1;
  }
  // 명령줄 모드: macOS·Linux는 같은 실행 파일. Windows는 콘솔 실행 파일(chzzk-cli.exe)이 하고, GUI exe는 명령줄을 받지 않는다
  if (!IS_WIN) {
    const c = runCliSmoke(path, { label: 'debug 빌드' });
    if (!c.ok) {
      console.error(`::error::smoke bin(명령줄): ${c.why}`);
      return 1;
    }
    return 0;
  }
  const name = consoleExeName();
  const cli = name ? join(dirname(path), name) : null;
  if (!cli || !existsSync(cli)) {
    console.error(`smoke bin: ${cli ?? '콘솔 실행 파일'}가 없다(tauri-build gate의 debug 빌드가 tauri.windows.conf.json의 console-cli로 만든다)`);
    return 2;
  }
  for (const c of [runCliSmoke(cli, { label: 'debug 빌드' }), guiRefusesCli(path, 'debug 빌드')]) {
    if (!c.ok) {
      console.error(`::error::smoke bin(명령줄): ${c.why}`);
      return 1;
    }
  }
  return 0;
}

export function main(argv) {
  const [mode, ...rest] = argv;
  const opt = (name) => {
    const i = rest.indexOf(name);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  const known = (names) => rest.every((a, i) => (i % 2 === 0 ? names.includes(a) : rest[i - 1] && names.includes(rest[i - 1])));
  if (mode === 'bin' && known(['--exe']) && rest.length % 2 === 0) return cmdBin(opt('--exe'));
  if (mode === 'install' && known(['--dir']) && rest.length % 2 === 0) return cmdInstall(resolve(opt('--dir') ?? join(ROOT, 'target/ci/bundle')));
  console.error('사용법: smoke.mjs bin [--exe <경로>] | smoke.mjs install [--dir <폴더>]');
  return 2;
}

// 심볼릭 링크 경로(/tmp → /private/tmp 등)로 불러도 main이 돌도록 실제 경로로 비교한다. 안 돌면 조용히 0으로 끝난다.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
