// node --test scripts/ci/smoke.test.mjs — 마커 판정과 번들 수집 표(docs/design/cicd.md §6)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { pick } from './bundle.mjs';
import { ROOT } from './gates.mjs';
import {
  APP_IDENTIFIER,
  SETUP_MUTEX,
  APT_OPTS,
  checkCrashDirs,
  checkCrashFiles,
  checkSmokeExitMarker,
  CRASH_FILES,
  crashFilesSnapshot,
  userDataDirs,
  appExeIn,
  CLI_KILL_MS,
  consoleExeName,
  bundleSpec,
  checkCliHelp,
  checkCliStatus,
  checkMarker,
  checkMigrated,
  MIGRATION_SEED,
  migrationSmokeAllowed,
  DIAG_TIMEOUT_MS,
  failureText,
  INSTALL_STEPS,
  INSTALLERS,
  installBudgetMs,
  pidsFromCsv,
  msiInstallDir,
  nsisInstallDirName,
  PKG_ATTEMPT_S,
  PKG_DIAG,
  PKG_FETCH_S,
  PKG_FETCH_TIMEOUT_MS,
  PKG_KILL_GRACE_S,
  debFetchArgs,
  PKG_TIMEOUT_MS,
  pkgArgv,
  combineSmokeErrors,
  removeWork,
  retryOnce,
} from './smoke.mjs';

const PROBE_OK = { colorMix: true, containerQuery: true, has: true, inert: true, oklch: true };
const mk = (o) => JSON.stringify({ version: '0.1.0', ready: true, auth: true, probe: PROBE_OK, t_show_ms: 120, t_ready_ms: 340, ...o });

test('마커: 여섯 키, ready·version·auth·probe·t_*', () => {
  const m = mk;
  const ok = checkMarker(`${m({})}\n`, '0.1.0');
  assert.equal(ok.ok, true);
  assert.equal(ok.tShowMs, 120);
  assert.equal(ok.tReadyMs, 340);
  assert.match(checkMarker(m({ ready: false }), '0.1.0').why, /ready/);
  assert.match(checkMarker(m({ version: '0.2.0' }), '0.1.0').why, /version/);
  assert.match(checkMarker(m({ x: 1 }), '0.1.0').why, /키/);
  assert.match(checkMarker('{"ready":true}', '0.1.0').why, /키/);
  // 옛 세 키 마커는 이제 거부된다
  assert.match(checkMarker('{"version":"0.1.0","ready":true,"auth":true}', '0.1.0').why, /키/);
  assert.match(checkMarker('ready', '0.1.0').why, /JSON/);
  assert.match(checkMarker('[1]', '0.1.0').why, /객체/);
  assert.match(checkMarker(m({ ready: 'true' }), '0.1.0').why, /ready/);
  // auth: 불리언이어야 하고, 설치 스모크는 true를 요구한다
  assert.equal(checkMarker(m({}), '0.1.0', { auth: true }).ok, true);
  assert.match(checkMarker(m({ auth: false }), '0.1.0', { auth: true }).why, /auth/);
  assert.equal(checkMarker(m({ auth: false }), '0.1.0', {}).ok, true);
  assert.match(checkMarker(m({ auth: 'yes' }), '0.1.0').why, /auth/);
});

test('마커: probe는 다섯 키 모두 true', () => {
  for (const k of Object.keys(PROBE_OK)) {
    const r = checkMarker(mk({ probe: { ...PROBE_OK, [k]: false } }), '0.1.0');
    assert.equal(r.ok, false);
    assert.match(r.why, new RegExp(`${k}=false`));
  }
  const { inert, ...short } = PROBE_OK;
  assert.match(checkMarker(mk({ probe: short }), '0.1.0').why, /probe 키/);
  assert.match(checkMarker(mk({ probe: { ...PROBE_OK, extra: true } }), '0.1.0').why, /probe 키/);
  assert.match(checkMarker(mk({ probe: null }), '0.1.0').why, /probe/);
  assert.match(checkMarker(mk({ probe: { ...PROBE_OK, has: 1 } }), '0.1.0').why, /has=1/);
});

test('마커: t_*는 0 이상 정수', () => {
  assert.equal(checkMarker(mk({ t_show_ms: 0 }), '0.1.0').ok, true);
  for (const bad of [-1, 1.5, null, '3']) {
    assert.match(checkMarker(mk({ t_show_ms: bad }), '0.1.0').why, /t_show_ms/);
    assert.match(checkMarker(mk({ t_ready_ms: bad }), '0.1.0').why, /t_ready_ms/);
  }
});

test('마커: 시간 초과 마커(ready:false, null 셋)는 ready에서 걸린다', () => {
  const r = checkMarker(mk({ ready: false, probe: null, t_show_ms: null, t_ready_ms: null }), '0.1.0');
  assert.equal(r.ok, false);
  assert.match(r.why, /ready/);
});

const LINUX = bundleSpec().linux;

test('번들 표: OS마다 arch·bundles·artifacts가 있고 이름이 겹치지 않는다', () => {
  const spec = bundleSpec();
  const names = new Set();
  for (const os of ['linux', 'darwin', 'windows']) {
    assert.ok(spec[os].arch && spec[os].bundles.length && spec[os].artifacts.length, os);
    for (const a of spec[os].artifacts) {
      assert.ok(!names.has(a.name), a.name);
      names.add(a.name);
      assert.ok(Object.hasOwn(INSTALLERS, a.smoke), a.smoke);
    }
  }
});

test('pick: 항목마다 정확히 한 파일', () => {
  const ok = pick({ appimage: ['x_0.1.0_amd64.AppImage'], deb: ['x_0.1.0_amd64.deb'] }, LINUX);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.picks.map((p) => p.file), ['x_0.1.0_amd64.AppImage', 'x_0.1.0_amd64.deb']);
  // AppImage 폴더의 다른 파일(.AppDir 등은 폴더라 목록에 없다, 다른 확장자)은 무시
  assert.equal(pick({ appimage: ['a.AppImage', 'build_appimage.sh'], deb: ['a.deb'] }, LINUX).ok, true);
});

test('pick: 없음·둘·모르는 번들 폴더는 실패', () => {
  assert.match(pick({ deb: ['a.deb'] }, LINUX).problems.join(), /appimage.*0개/);
  assert.match(pick({ appimage: ['a.AppImage', 'b.AppImage'], deb: ['a.deb'] }, LINUX).problems.join(), /2개/);
  assert.match(pick({ appimage: ['a.AppImage'], deb: ['a.deb'], rpm: ['a.rpm'] }, LINUX).problems.join(), /모르는 번들 폴더 bundle\/rpm/);
  // macOS는 app 번들 폴더(macos)를 허용한다
  assert.equal(pick({ dmg: ['a.dmg'], macos: [] }, bundleSpec().darwin).ok, true);
});

test('pick --release: updater 산출물의 .sig는 정확히 있어야 하고 그 밖의 .sig는 없어야 한다', () => {
  const D = bundleSpec().darwin;
  const listing = { dmg: ['a.dmg'], macos: ['a.app.tar.gz', 'a.app.tar.gz.sig'] };
  assert.equal(pick(listing, D, { release: true }).ok, true);
  assert.deepEqual(pick(listing, D, { release: true }).picks.map((p) => p.artifact.kind), ['dmg', 'app-tar']);
  // 보통 모드는 release 전용 항목을 찾지 않는다
  assert.deepEqual(pick({ dmg: ['a.dmg'], macos: [] }, D).picks.map((p) => p.artifact.kind), ['dmg']);
  assert.match(pick({ dmg: ['a.dmg'], macos: ['a.app.tar.gz'] }, D, { release: true }).problems.join(), /a\.app\.tar\.gz\.sig가 없다/);
  assert.match(pick({ dmg: ['a.dmg', 'a.dmg.sig'], macos: ['a.app.tar.gz', 'a.app.tar.gz.sig'] }, D, { release: true }).problems.join(), /a\.dmg\.sig: 표의 updater 산출물이 아닌데/);
  // deb도 updater 산출물이다(Tauri 2.12가 .deb.sig를 만든다, 첫 리허설 실측)
  assert.equal(pick({ appimage: ['a.AppImage', 'a.AppImage.sig'], deb: ['a.deb', 'a.deb.sig'] }, LINUX, { release: true }).ok, true);
  assert.match(pick({ appimage: ['a.AppImage', 'a.AppImage.sig'], deb: ['a.deb'] }, LINUX, { release: true }).problems.join(), /deb\/a\.deb\.sig가 없다/);
});

test('msiInstallDir: 설치 로그의 마지막 INSTALLDIR', () => {
  const log = 'MSI (s) x\r\nProperty(S): INSTALLDIR = C:\\A\\\r\nProperty(S): INSTALLDIR = C:\\Users\\u\\AppData\\Local\\앱\\\r\nProperty(S): X = 1\r\n';
  assert.equal(msiInstallDir(log), 'C:\\Users\\u\\AppData\\Local\\앱');
  assert.equal(msiInstallDir('nothing'), null);
});

// ci.yml에서 작업 하나의 본문(두 칸 들여쓴 작업 키부터 다음 작업 키 전까지)
function jobBody(yml, id) {
  const lines = yml.split('\n');
  const at = lines.findIndex((l) => l === `  ${id}:`);
  assert.ok(at >= 0, `워크플로에 작업 ${id}가 없다`);
  const end = lines.findIndex((l, i) => i > at && /^ {2}[A-Za-z0-9_-]+:\s*$/.test(l));
  return lines.slice(at, end < 0 ? undefined : end).join('\n');
}

test('설치 스모크 최악 시간 < CI 시간 제한(안쪽 명령 제한이 먼저 걸려 로그가 남는다)', () => {
  const yml = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  // linux: smoke-install (linux) 작업 전체 시간 제한
  const linuxJob = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobBody(yml, 'smoke-install-linux'))[1]);
  // darwin·windows: bundle 작업의 smoke-install 단계 시간 제한
  const step = /- name: smoke-install\n(?: {8}.*\n)*? {8}timeout-minutes: (\d+)/.exec(jobBody(yml, 'bundle'));
  assert.ok(step, 'bundle 작업의 smoke-install 단계에 timeout-minutes가 없다');
  const stepMin = Number(step[1]);
  const margin = 60_000; // 준비·출력 여유
  assert.ok(installBudgetMs('linux') + margin <= linuxJob * 60_000, `linux ${installBudgetMs('linux')}ms vs ${linuxJob}분`);
  for (const os of ['darwin', 'windows']) assert.ok(installBudgetMs(os) + margin <= stepMin * 60_000, `${os} ${installBudgetMs(os)}ms vs ${stepMin}분`);
  assert.deepEqual(Object.keys(INSTALL_STEPS).sort(), Object.keys(bundleSpec()).filter((k) => !k.startsWith('$')).sort());
  // release.yml도 같은 예산이다(릴리스는 macOS .app.tar.gz 스모크가 더해져 가장 길다)
  const rel = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8');
  const relLinux = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(jobBody(rel, 'smoke-linux'))[1]);
  const relStep = /- name: smoke-install\n(?: {8}.*\n)*? {8}timeout-minutes: (\d+)/.exec(jobBody(rel, 'build'));
  assert.ok(relStep, 'release.yml build 작업의 smoke-install 단계에 timeout-minutes가 없다');
  assert.ok(installBudgetMs('linux') + margin <= relLinux * 60_000);
  assert.ok(installBudgetMs('windows') + margin <= Number(relStep[1]) * 60_000, 'release windows');
  const relMac = /- name: smoke-install\n(?: {8}.*\n)*? {8}timeout-minutes: (\d+)/.exec(jobBody(rel, 'build-mac'));
  assert.ok(relMac && installBudgetMs('darwin') + margin <= Number(relMac[1]) * 60_000, 'release darwin');
});

// ---- 패키지 명령(cicd.md 구현 중 변경 113) ----

test('pkgArgv: sudo 안쪽에 env·timeout을 두고, 안쪽 제한이 바깥 제한보다 먼저 걸린다', () => {
  const a = pkgArgv('apt-get', [...APT_OPTS, 'install', '-y', '/x.deb'], { root: false });
  assert.deepEqual(a.slice(0, 10), ['sudo', 'env', 'DEBIAN_FRONTEND=noninteractive', 'stdbuf', '-oL', '-eL', 'timeout', '-k', `${PKG_KILL_GRACE_S}s`, `${PKG_ATTEMPT_S}s`]);
  assert.deepEqual(a.slice(10, 11), ['apt-get']);
  assert.equal(a.at(-1), '/x.deb');
  // root면 sudo 없이 같은 모양
  assert.deepEqual(pkgArgv('dpkg', ['--configure', '-a'], { root: true }), a.slice(1, 10).concat(['dpkg', '--configure', '-a']));
  assert.ok((PKG_ATTEMPT_S + PKG_KILL_GRACE_S) * 1000 < PKG_TIMEOUT_MS);
});

test('deb 의존성 받기: 설치와 따로 --download-only로, 설치보다 긴 안쪽 제한(느린 미러, cicd.md 구현 중 변경 113)', () => {
  const args = debFetchArgs('/x.deb');
  assert.ok(args.includes('--download-only'));
  assert.deepEqual(args.slice(0, APT_OPTS.length), APT_OPTS);
  assert.equal(args.at(-1), '/x.deb');
  const a = pkgArgv('apt-get', args, { root: true, attemptS: PKG_FETCH_S });
  assert.equal(a[a.indexOf('timeout') + 3], `${PKG_FETCH_S}s`);
  assert.ok(PKG_FETCH_S > PKG_ATTEMPT_S);
  assert.ok((PKG_FETCH_S + PKG_KILL_GRACE_S) * 1000 < PKG_FETCH_TIMEOUT_MS);
  // 받기 두 번이 linux 예산에 들어 있다
  assert.equal(INSTALL_STEPS.linux.fetch, 2);
});

test('APT_OPTS: 잠금 대기·다시 받기·연결 대기가 명시되고 한 시도 안에 끝난다', () => {
  const o = Object.fromEntries(APT_OPTS.filter((_, i) => i % 2 === 1).map((kv) => kv.split('=')));
  assert.ok(APT_OPTS.every((x, i) => (i % 2 === 0 ? x === '-o' : /^[\w:-]+=\d+$/.test(x))));
  assert.ok(Number(o['DPkg::Lock::Timeout']) > 0 && Number(o['DPkg::Lock::Timeout']) < PKG_ATTEMPT_S);
  assert.ok(Number(o['Acquire::Retries']) >= 1);
  assert.equal(o['Dpkg::Use-Pty'], '0');
  assert.ok(Number(o['Acquire::http::Timeout']) > 0 && Number(o['Acquire::http::Timeout']) < PKG_ATTEMPT_S);
});

test('PKG_DIAG: apt·dpkg·unattended 프로세스와 잠금 파일 보유자를 본다', () => {
  const text = PKG_DIAG.map(([b, a]) => [b, ...a].join(' ')).join('\n');
  for (const w of ['apt', 'dpkg', 'unattended', '/usr/lib/apt/methods', 'ps -ww', 'etime', 'fuser', '/var/lib/dpkg/lock-frontend', '/var/cache/apt/archives/lock']) {
    assert.ok(text.includes(w), w);
  }
});

test('failureText: 시간 초과·실패 때 stdout·stderr 끝부분을 남긴다', () => {
  const t = failureText('sudo', ['apt-get', 'install'], { error: { code: 'ETIMEDOUT' }, stdout: 'Get:3 x\n', stderr: 'W: y\n' }, 240_000);
  assert.match(t, /240초 안에 끝나지 않았다/);
  assert.match(t, /stdout 끝부분\nGet:3 x/);
  assert.match(t, /stderr 끝부분\nW: y/);
  assert.match(failureText('dpkg', ['-L', 'p'], { status: 1, stdout: '', stderr: 'no' }, 1000), /exit 1\n--- stderr 끝부분\nno$/);
  // 긴 출력은 끝 4000자만
  assert.equal(failureText('a', [], { status: 2, stdout: 'x'.repeat(9000), stderr: null }, 1).match(/x{2,}/)[0].length, 4000);
});

test('spawnSync는 시간 초과로 죽인 뒤에도 그때까지의 출력을 돌려준다(failureText의 전제)', () => {
  const code = "const fs=require('fs');fs.writeSync(1,'out-line\\n');fs.writeSync(2,'err-line\\n');setTimeout(()=>{},60000)";
  const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL' });
  assert.equal(r.error?.code, 'ETIMEDOUT');
  assert.match(failureText('node', [], r, 5000), /끝나지 않았다[\s\S]*out-line[\s\S]*err-line/);
});

test('retryOnce: 첫 시도 실패면 repair 뒤 한 번 더, 두 번 실패면 두 이유를 함께', () => {
  const seq = (...rs) => {
    const calls = [];
    return { calls, run: () => (calls.push('run'), rs.shift()), repair: () => (calls.push('repair'), { ok: true }) };
  };
  let s = seq({ ok: true });
  assert.deepEqual(retryOnce(s.run, s.repair), { ok: true, attempts: 1 });
  assert.deepEqual(s.calls, ['run']);
  s = seq({ ok: false, why: 'a' }, { ok: true, why: null });
  assert.deepEqual(retryOnce(s.run, s.repair), { ok: true, why: null, firstWhy: 'a', attempts: 2 });
  assert.deepEqual(s.calls, ['run', 'repair', 'run']);
  s = seq({ ok: false, why: 'a' }, { ok: false, why: 'b' });
  const r = retryOnce(s.run, s.repair);
  assert.equal(r.ok, false);
  assert.match(r.why, /a.*b/);
});

test('combineSmokeErrors: 실행 오류만이면 그것, purge만이면 purge, 둘 다면 합친다', () => {
  const e = new Error('실행 실패');
  assert.equal(combineSmokeErrors(e, null), e);
  assert.equal(combineSmokeErrors(null, 'apt-get → exit 100').message, 'deb 제거: apt-get → exit 100');
  assert.equal(combineSmokeErrors(e, 'x').message, '실행 실패 / deb 제거: x');
  assert.equal(combineSmokeErrors(null, null), null);
});

test('linux 설치 예산: 패키지 명령마다 바깥 제한 + 진단, 그 밖은 그대로', () => {
  const n = INSTALL_STEPS.linux;
  assert.equal(n.pkg, 4); // install 두 번, dpkg --configure -a, purge
  assert.equal(n.cli, 4); // deb·AppImage의 명령줄 help·status
  assert.equal(n.fetch, 2); // 의존성 받기 두 번
  const diag = PKG_DIAG.length * DIAG_TIMEOUT_MS;
  assert.equal(installBudgetMs('linux'), n.sh * 240_000 + n.pkg * (PKG_TIMEOUT_MS + diag) + n.fetch * (PKG_FETCH_TIMEOUT_MS + diag) + n.smoke * 120_000 + n.cli * CLI_KILL_MS);
});

test('명령줄 스모크: help는 0과 표의 말, status는 로그인 필요(3) 또는 로그인 안 씀(0)', () => {
  const help = 'VOD 클립 다운로더 명령줄\ndownload <주소>\nlogin\n종료 코드: 0 성공\n';
  assert.equal(checkCliHelp({ status: 0, stdout: help }).ok, true);
  assert.match(checkCliHelp({ status: 2, stdout: help }).why, /exit 2/);
  assert.match(checkCliHelp({ status: 0, stdout: '아무 말' }).why, /download/);

  const out = (line) => `버전: 1.2.3\n${line}\n`;
  const signedOut = out('로그인: 로그인 필요');
  const noAuth = out('이 빌드는 로그인을 쓰지 않아요.');
  assert.equal(checkCliStatus({ status: 3, stdout: signedOut }, '1.2.3').ok, true);
  assert.equal(checkCliStatus({ status: 0, stdout: noAuth }, '1.2.3').ok, true);
  // 출력과 코드가 어긋나면 실패
  assert.equal(checkCliStatus({ status: 0, stdout: signedOut }, '1.2.3').ok, false);
  assert.equal(checkCliStatus({ status: 3, stdout: noAuth }, '1.2.3').ok, false);
  assert.equal(checkCliStatus({ status: 5, stdout: signedOut }, '1.2.3').ok, false);
  // 버전이 다르면 실패
  assert.match(checkCliStatus({ status: 3, stdout: signedOut }, '9.9.9').why, /버전/);
  // 릴리스(auth true)는 로그인 필요여야 하고, auth false는 로그인 안 씀이어야 한다
  assert.match(checkCliStatus({ status: 0, stdout: noAuth }, '1.2.3', { auth: true }).why, /로그인이 켜져/);
  assert.equal(checkCliStatus({ status: 3, stdout: signedOut }, '1.2.3', { auth: true }).ok, true);
  assert.equal(checkCliStatus({ status: 3, stdout: signedOut }, '1.2.3', { auth: false }).ok, false);
});

test('windows 설치 폴더: 앱 exe는 제거기·콘솔 실행 파일을 뺀 하나, 표의 consoleExe는 chzzk-cli.exe', () => {
  assert.equal(consoleExeName(), 'chzzk-cli.exe');
  const files = ['chzzk-app.exe', 'chzzk-cli.exe', 'uninstall.exe', 'resources.pak'];
  assert.equal(appExeIn('d', files, 'chzzk-cli.exe'), 'chzzk-app.exe');
  // 대소문자 무시
  assert.equal(appExeIn('d', ['Chzzk-App.exe', 'CHZZK-CLI.EXE', 'Uninstall.exe'], 'chzzk-cli.exe'), 'Chzzk-App.exe');
  // 콘솔 실행 파일을 모르면 exe가 둘이라 실패한다(예전 가정 "앱 exe 하나"가 깨졌다는 신호)
  assert.throws(() => appExeIn('d', files, null), /정확히 하나/);
  assert.throws(() => appExeIn('d', ['uninstall.exe', 'chzzk-cli.exe'], 'chzzk-cli.exe'), /정확히 하나/);
});

test('windows 설치 예산에 명령줄 스모크가 들어 있다', () => {
  assert.equal(INSTALL_STEPS.windows.cli, 6); // NSIS·MSI 설치본마다 help·status·GUI exe 거부
  assert.equal(
    installBudgetMs('windows'),
    INSTALL_STEPS.windows.sh * (240_000 + 2 * DIAG_TIMEOUT_MS) + INSTALL_STEPS.windows.smoke * (120_000 + 2 * DIAG_TIMEOUT_MS) + INSTALL_STEPS.windows.wait * 60_000 + 6 * CLI_KILL_MS,
  );
});

test('설치기 동시 실행 뮤텍스: 스모크가 기다리는 이름이 installer-ui.nsh의 이름(identifier = BUNDLEID)과 같다', () => {
  const nsh = readFileSync(join(ROOT, 'app/src-tauri/windows/installer-ui.nsh'), 'utf8');
  const m = /CreateMutexW\(p 0, i 0, w "([^"]+)"\)/.exec(nsh);
  assert.ok(m, 'installer-ui.nsh에 CreateMutexW가 없다');
  assert.equal(m[1].replace('${BUNDLEID}', APP_IDENTIFIER), SETUP_MUTEX);
});

test('비정상 종료 감지 파일: 이름은 crash.rs 상수, 식별자는 tauri.conf.json, 폴더는 Windows 새·옛 둘, 그 밖은 app_data_dir', () => {
  const rs = readFileSync(join(ROOT, 'crates/shell/src/crash.rs'), 'utf8');
  const consts = [...rs.matchAll(/pub const (?:EXIT_MARKER|PANIC_NOTE|CRASH_RECORD)_FILE: &str = "([^"]+)";/g)].map((m) => m[1]);
  assert.deepEqual(consts, CRASH_FILES);
  const conf = JSON.parse(readFileSync(join(ROOT, 'app/src-tauri/tauri.conf.json'), 'utf8'));
  assert.equal(conf.identifier, APP_IDENTIFIER);
  const folder = nsisInstallDirName(readFileSync(join(ROOT, 'app/src-tauri/windows/installer.nsi'), 'utf8'));
  assert.deepEqual(userDataDirs('win32', { APPDATA: 'C:\\R' }, '/h'), [join('C:\\R', folder), join('C:\\R', APP_IDENTIFIER)]);
  assert.deepEqual(userDataDirs('win32', {}, '/h'), []);
  assert.deepEqual(userDataDirs('darwin', {}, '/h'), [join('/h', 'Library', 'Application Support', APP_IDENTIFIER)]);
  assert.deepEqual(userDataDirs('linux', {}, '/h'), [join('/h', '.local', 'share', APP_IDENTIFIER)]);
  assert.deepEqual(userDataDirs('linux', { XDG_DATA_HOME: '/x' }, '/h'), [join('/x', APP_IDENTIFIER)]);
  // 상대 XDG_DATA_HOME은 규약상 무시한다
  assert.deepEqual(userDataDirs('linux', { XDG_DATA_HOME: 'rel' }, '/h'), [join('/h', '.local', 'share', APP_IDENTIFIER)]);
});

test('비정상 종료 감지 파일: 스모크 앞뒤 불변, CI는 0개', () => {
  const none = crashFilesSnapshot(null);
  assert.deepEqual(Object.values(none), [null, null, null]);
  assert.deepEqual(checkCrashFiles(none, none, { ci: true }), { ok: true, why: null });
  const had = { ...none, 'exit_marker.json': 'a' };
  // 로컬: 원래 있던 파일이 그대로면 통과, CI에서는 있으면 실패
  assert.equal(checkCrashFiles(had, had).ok, true);
  assert.match(checkCrashFiles(had, had, { ci: true }).why, /exit_marker\.json/);
  // 새로 생기거나 바뀌면 실패
  assert.match(checkCrashFiles(none, had).why, /exit_marker\.json/);
  assert.match(checkCrashFiles(had, { ...had, 'exit_marker.json': 'b' }).why, /바꿨다/);
});

test('비정상 종료 감지 파일: 폴더마다 따로 보고, 어느 쪽이 바뀌어도 실패', () => {
  const root = mkdtempSync(join(tmpdir(), 'chzzk-smoke-test-'));
  try {
    const dirs = [join(root, 'new'), join(root, 'old')];
    const before = dirs.map(crashFilesSnapshot);
    assert.deepEqual(checkCrashDirs(dirs, before, { ci: true }), { ok: true, why: null });
    for (const dir of dirs) {
      mkdirSync(dir);
      writeFileSync(join(dir, 'exit_marker.json'), 'x');
      const r = checkCrashDirs(dirs, before);
      assert.equal(r.ok, false);
      assert.ok(r.why.includes(dir), r.why);
      rmSync(dir, { recursive: true, force: true });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('임시 폴더 지우기: 잠깐 잡힌 파일은 다시 해 보고, 끝내 실패해도 스모크 판정을 덮지 않는다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chzzk-smoke-test-'));
  writeFileSync(join(dir, 'x'), 'x');
  removeWork(dir);
  assert.equal(existsSync(dir), false);
  let opts;
  removeWork('없는-폴더', (_, o) => {
    opts = o;
    throw Object.assign(new Error('잡혀 있다'), { code: 'EPERM' });
  });
  assert.ok(opts.maxRetries >= 5 && opts.retryDelay > 0 && opts.recursive && opts.force);
  // runSmoke가 이 함수를 쓴다
  const mjs = readFileSync(join(ROOT, 'scripts/ci/smoke.mjs'), 'utf8');
  const body = mjs.slice(mjs.indexOf('export function runSmoke('));
  assert.match(body.slice(0, body.indexOf('\n}\n')), /finally \{\s*removeWork\(work\);/);
});

test('스모크 종료 표지: clean이어야 통과, 경로는 smoke.rs layout·smoke.mjs CHZZK_SMOKE_DIR와 같다', () => {
  assert.deepEqual(checkSmokeExitMarker('{"state":"clean","runId":"ab"}'), { ok: true, why: null });
  // 표지가 없으면(setup이 begin을 빠뜨림) 실패
  assert.match(checkSmokeExitMarker(null).why, /없다/);
  // running으로 남으면(RunEvent::Exit의 finish가 빠짐) 실패
  assert.match(checkSmokeExitMarker('{"state":"running","runId":"ab"}').why, /"running"/);
  assert.match(checkSmokeExitMarker('{"state":"session_end","runId":"ab"}').why, /clean이 아니다/);
  assert.match(checkSmokeExitMarker('{"state":"clean"}').why, /runId/);
  assert.match(checkSmokeExitMarker('{').why, /JSON/);
  assert.match(checkSmokeExitMarker('null').why, /clean이 아니다/);
  // 임시 데이터 폴더 구조: CHZZK_SMOKE_DIR = <work>/data, 앱 데이터 = 그 아래 data
  const rs = readFileSync(join(ROOT, 'app/src-tauri/src/smoke.rs'), 'utf8');
  assert.match(rs, /pub fn layout\(&self\) -> Layout \{\s*isolated_layout\(&self\.dir\)/);
  const dirs = readFileSync(join(ROOT, 'app/src-tauri/src/app_dirs.rs'), 'utf8');
  assert.match(dirs, /pub fn isolated_layout\(root: &Path\) -> Layout \{[^}]*\sdata: root\.join\("data"\)/);
  const mjs = readFileSync(join(ROOT, 'scripts/ci/smoke.mjs'), 'utf8');
  assert.match(mjs, /CHZZK_SMOKE_DIR: join\(work, 'data'\)/);
  assert.match(mjs, /join\(work, 'data', 'data', CRASH_FILES\[0\]\)/);
  assert.equal(CRASH_FILES[0], 'exit_marker.json');
});

test('NSIS 기본 설치 폴더 이름은 installer.nsi의 INSTALLDIRNAME 한 줄이고 ASCII다(제품명 한글을 경로에 쓰지 않는다)', () => {
  const name = nsisInstallDirName(readFileSync(join(ROOT, 'app/src-tauri/windows/installer.nsi'), 'utf8'));
  assert.equal(name, 'VOD Clip Downloader');
  assert.match(name, /^[\x20-\x7e]+$/);
  // 모양: 없음, 둘
  assert.throws(() => nsisInstallDirName('Name "x"\n'), /0개/);
  assert.throws(() => nsisInstallDirName('!define INSTALLDIRNAME "a"\n!define INSTALLDIRNAME "b"\n'), /2개/);
  // 기본 폴더 네 곳(perMachine x64·x86, currentUser)과 설치기 화면의 기본 폴더가 모두 이 이름을 쓴다
  const nsi = readFileSync(join(ROOT, 'app/src-tauri/windows/installer.nsi'), 'utf8');
  assert.doesNotMatch(nsi, /StrCpy \$INSTDIR "\$(PROGRAMFILES64|PROGRAMFILES|LOCALAPPDATA)\\\$\{PRODUCTNAME\}"/);
  const ui = readFileSync(join(ROOT, 'app/src-tauri/windows/installer-ui.nsh'), 'utf8');
  assert.match(ui, /cui::Set defdir "\$LOCALAPPDATA\\\$\{INSTALLDIRNAME\}"/);
  assert.match(ui, /cui::Set dirname "\$\{INSTALLDIRNAME\}"/);
});

test('이전 시험: 쓰고 버리는 GitHub Windows 실행기에서만 돈다', () => {
  const ci = { CI: 'true', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' };
  assert.equal(migrationSmokeAllowed(ci, 'win32'), true);
  assert.equal(migrationSmokeAllowed(ci, 'linux'), false);
  for (const k of Object.keys(ci)) assert.equal(migrationSmokeAllowed({ ...ci, [k]: undefined }, 'win32'), false, k);
  assert.equal(migrationSmokeAllowed({ ...ci, RUNNER_ENVIRONMENT: 'self-hosted' }, 'win32'), false);
});

test('이전 시험: 표식이 확정이고 원래 내용이 모두 있고 옛 폴더가 비어야 통과다', () => {
  const files = Object.entries(MIGRATION_SEED).map(([name, b]) => ({ name, len: b.length, sha256: createHash('sha256').update(b).digest('hex') }));
  const marker = (o) => JSON.stringify({ version: 1, state: 'done', files, ...o });
  assert.equal(checkMigrated(marker({}), []).ok, true);
  assert.match(checkMigrated(marker({}), ['session.json']).why, /옛 폴더에 남았다: session\.json/);
  assert.match(checkMigrated(marker({ state: 'copying' }), []).why, /copying/);
  assert.match(checkMigrated(marker({ files: files.slice(1) }), []).why, /jobs\.json/);
  assert.equal(checkMigrated(null, []).ok, false);
  assert.equal(checkMigrated('{', []).ok, false);
});

test('pidsFromCsv: 같은 이미지의 pid만, 없다는 안내 줄은 빈 목록', () => {
  const out = '"chzzk-app.exe","1234","Console","1","50,000 K"\r\n"other.exe","9","Console","1","1 K"\r\n"Chzzk-App.exe","77","Console","1","1 K"\r\n';
  assert.deepEqual(pidsFromCsv(out, 'chzzk-app.exe'), [1234, 77]);
  assert.deepEqual(pidsFromCsv('INFO: No tasks are running which match the specified criteria.', 'chzzk-app.exe'), []);
});
