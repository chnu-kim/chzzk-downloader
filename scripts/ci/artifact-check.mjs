#!/usr/bin/env node
// 릴리스 바이너리 검사(docs/design/cicd.md §2 `glibc-floor`, `release-hygiene`).
//
//   node scripts/ci/artifact-check.mjs glibc [--max 2.35] [--file <경로>]   # objdump -T의 GLIBC_x.y 최댓값 ≤ max(Linux)
//   node scripts/ci/artifact-check.mjs hygiene [--file <경로>]               # 바이너리에 E2E 표식 없음 + cargo tree에 e2e feature 없음
//                                                                           # + app/dist에 디자인 갤러리 없음(gallery.html·갤러리 표식)
//                                                                           # + (바이너리 검사 앞) 소스 훑기 DX14 금지 글자·DX15 전원 심볼 위치·DX16 WebKit 환경 변수
//   node scripts/ci/artifact-check.mjs hygiene-seed [--file <경로>]          # 거꾸로: --features e2e 빌드(기본 <target>/debug)에는
//                                                                           # 표식이 있고 cargo tree --features e2e에 e2e가 보여야 한다.
//                                                                           # hygiene 검사가 e2e 빌드를 실제로 알아보는지(씨앗) 증명한다
//
// 기본 파일은 <target>/release/chzzk-app[.exe]이고, 표(release/expected-artifacts.json)의 consoleExe가 있는 OS(Windows)는 그 콘솔 실행
// 파일(chzzk-cli.exe)도 E2E 표식을 본다(hygiene, cli-mode.md §13). 종료 코드: 통과 0, 위반 1, 사용법·도구 오류 2.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROOT } from './gates.mjs';
import { spawnTool } from './run.mjs';
import { osKey, targetDir } from './smoke.mjs';

export const GLIBC_MAX = '2.35'; // ubuntu 22.04(컨테이너 빌드)의 glibc
// E2E 빌드(G4 cargo feature `e2e`)만 읽는 환경 변수 접두사. 릴리스 바이너리에 이 글자가 있으면 e2e 코드가 들어간 것이다.
// 이 파일 자체가 걸리지 않게 조각을 잇는다.
export const E2E_MARK = 'CHZZK_' + 'E2E_';

// 디자인 갤러리(app/src/gallery, CHZZK_GALLERY=1 빌드 전용)의 표식. app/src/gallery/main.ts GALLERY_MARK와 같은 글자다.
// 바이너리는 자산을 압축해 넣으므로 바이너리가 아니라 그 바이너리에 들어간 dist(app/dist)를 본다. 이 파일 자체가 걸리지 않게 잇는다.
export const GALLERY_MARK = 'chzzk-' + 'design-gallery';
export const APP_DIST = 'app/dist';

/** dist 폴더에서 갤러리 흔적(이름에 gallery가 든 파일, 내용에 GALLERY_MARK가 든 파일)을 찾는다. 상대 경로 목록 */
export function galleryTraces(dist) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (/gallery/i.test(e.name) || readFileSync(p).includes(GALLERY_MARK)) out.push(r);
    }
  };
  walk(dist, '');
  return out;
}

const cmpVer = (a, b) => {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

// objdump -T 출력 → 가장 높은 GLIBC_ 버전(없으면 null)
export function maxGlibc(text) {
  let max = null;
  for (const m of text.matchAll(/\bGLIBC_(\d+(?:\.\d+)+)\b/g)) if (max === null || cmpVer(m[1], max) > 0) max = m[1];
  return max;
}

export const glibcOk = (found, limit) => found !== null && cmpVer(found, limit) <= 0;

// cargo tree -e features 출력에서 이 워크스페이스 crate의 e2e feature 줄(서드파티의 같은 이름 feature는 무관하다)
export function e2eFeatureLines(text) {
  return text.split('\n').filter((l) => /\bchzzk-(?:app|core|shell) feature "e2e"/.test(l));
}

const defaultBin = (profile = 'release') => join(targetDir(), profile, `chzzk-app${osKey() === 'windows' ? '.exe' : ''}`);

// 이 OS의 콘솔 실행 파일 경로(표의 consoleExe, 없으면 null)
export function consoleBin(profile = 'release', os = osKey(), root = ROOT) {
  const p = join(root, 'release/expected-artifacts.json');
  const name = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8'))[os]?.consoleExe : null;
  return name ? join(targetDir(), profile, name) : null;
}

function cmdGlibc(file, max) {
  if (!existsSync(file)) {
    console.error(`glibc: ${file}가 없다`);
    return 2;
  }
  const r = spawnSync('objdump', ['-T', file], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error || r.status !== 0) {
    console.error(`glibc: objdump -T 실패: ${r.error?.message ?? r.stderr}`);
    return 2;
  }
  const found = maxGlibc(r.stdout);
  console.log(`glibc: ${file} 최대 GLIBC_${found ?? '(없음)'} (한도 ${max})`);
  if (!glibcOk(found, max)) {
    console.error(`::error::glibc-floor: GLIBC_${found ?? '?'} > ${max} — 더 새 glibc에서만 실행된다(빌드 컨테이너를 확인한다)`);
    return 1;
  }
  return 0;
}

const hasMark = (file) => readFileSync(file).includes(Buffer.from(E2E_MARK));

// chzzk-app의 feature 트리. 정방향 트리는 의존성(chzzk-core·shell)의 feature만 보이고 루트 crate 자신의 feature는 보이지
// 않는다(hygiene-seed가 찾아낸 구멍): `-i chzzk-app`(역방향)이 루트에 켜진 feature(default가 켜는 것 포함)를 보인다. 둘을 잇는다.
function cargoTreeFeatures(extra) {
  let out = '';
  for (const shape of [['-p', 'chzzk-app'], ['-i', 'chzzk-app']]) {
    const r = spawnTool('cargo', ['tree', '-e', 'features', ...shape, '--locked', '--target', 'all', ...extra], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'inherit'],
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    });
    if (r.error || r.status !== 0) throw new Error(`cargo tree ${shape.join(' ')} 실패: ${r.error?.message ?? r.status}`);
    out += r.stdout;
  }
  return out;
}

// 씨앗: e2e 빌드에는 두 검사가 모두 걸려야 한다. 하나라도 걸리지 않으면 hygiene이 e2e 코드를 놓친다는 뜻이다(1).
function cmdHygieneSeed(file) {
  if (!existsSync(file)) {
    console.error(`hygiene-seed: ${file}가 없다(--features e2e로 먼저 빌드한다)`);
    return 2;
  }
  let bad = 0;
  if (hasMark(file)) console.log(`hygiene-seed: e2e 빌드 ${file}에 ${E2E_MARK} 있음(hygiene가 잡는다)`);
  else {
    console.error(`::error::hygiene-seed: e2e 빌드 ${file}에 ${E2E_MARK}가 없다 — hygiene의 바이트 검사가 e2e 코드를 알아보지 못한다(E2E_MARK와 app/src-tauri/src/e2e.rs를 맞춘다)`);
    bad++;
  }
  let tree;
  try {
    tree = cargoTreeFeatures(['--features', 'e2e']);
  } catch (e) {
    console.error(`hygiene-seed: ${e.message}`);
    return 2;
  }
  if (e2eFeatureLines(tree).length) console.log('hygiene-seed: cargo tree --features e2e에 e2e 있음(hygiene가 잡는다)');
  else {
    console.error('::error::hygiene-seed: cargo tree --features e2e에서 e2e feature 줄을 찾지 못했다 — e2eFeatureLines가 낡았다');
    bad++;
  }
  return bad ? 1 : 0;
}

// ---- 소스 훑기(DX14~16, docs/design/cicd.md 구현 중 변경 114) ----
// 바이너리·dist 없이 소스만 본다. 금지 글자는 이 파일에서 조각을 이어 써서 검사기 자신이 걸리지 않게 한다(.rs만 훑으므로 어차피 대상 밖).
// DX14: 시스템 잠자기·화면 켜짐·덮개 닫힘·절전 전체 끄기를 건드리는 심볼은 어디에도 없어야 한다.
// 끝난 뒤 끄기가 다른 앱을 강제로 닫는 플래그도 주석까지 금지(DC-F6.8). 앞부분 일치라 IFHUNG 변형도 함께 걸린다.
export const DX14_FORBIDDEN = ['PreventSystem' + 'Sleep', 'ES_AWAYMODE_' + 'REQUIRED', 'ES_DISPLAY_' + 'REQUIRED', 'PreventUserIdleDisplay' + 'Sleep', 'handle-lid-' + 'switch', 'disable' + 'sleep', 'EWX_' + 'FORCE'];
// DX15: 전원 심볼은 power 모듈에만(Cargo.toml은 .rs가 아니라 훑지 않는다). 뒤 여섯은 끝난 뒤 절전·끄기(power_action.rs, DC-F6.9)
export const DX15_POWER_SYMBOLS = [
  'keep' + 'awake', 'IOPM' + 'Assertion', 'SetThreadExecution' + 'State', 'PowerCreate' + 'Request', 'beginActivityWith' + 'Options', 'org.freedesktop.' + 'login1',
  'ExitWindows' + 'Ex', 'SetSuspend' + 'State', 'InitiateSystem' + 'Shutdown', 'AdjustToken' + 'Privileges', 'kAEShut' + 'Down', 'kAE' + 'Sleep',
];
export const DX15_ALLOWED_PREFIXES = ['crates/shell/src/power', 'app/src-tauri/src/power'];
// DX16: WebKit·NVIDIA 우회 환경 변수는 앱이 set_var로 켜지 않는다(사용자가 환경으로 준다)
const DX16_VARS = '(?:WEBKIT_DISABLE_|__NV_DISABLE_)';

/** files: [{ path(저장소 상대, / 구분), text }] → 위반 문자열 목록 */
export function scanSources(files) {
  const out = [];
  const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;
  for (const { path, text } of files) {
    for (const w of DX14_FORBIDDEN) {
      const i = text.indexOf(w);
      if (i >= 0) out.push(`DX14 ${path}:${lineOf(text, i)} 금지 글자 ${w}`);
    }
    if (text.includes('keep' + 'awake::')) {
      for (const need of ['.display(false)', '.sleep(false)']) {
        if (!text.includes(need)) out.push(`DX14 ${path} keep${'awake'} 빌더에 ${need}가 없다(.display(false)·.sleep(false)를 명시한다)`);
      }
    }
    if (!DX15_ALLOWED_PREFIXES.some((pre) => path.startsWith(pre))) {
      for (const sym of DX15_POWER_SYMBOLS) {
        const i = text.indexOf(sym);
        if (i >= 0) out.push(`DX15 ${path}:${lineOf(text, i)} 전원 심볼 ${sym}는 power 모듈에만 둔다`);
      }
    }
    // 같은 줄에 set_var와 변수 이름, 또는 set_var( 인자(줄 바꿈 포함)가 그 변수
    const lines = text.split('\n');
    lines.forEach((l, n) => {
      if (new RegExp(DX16_VARS).test(l) && l.includes('set_var')) out.push(`DX16 ${path}:${n + 1} ${l.trim().slice(0, 80)}`);
    });
    const re = new RegExp(`set_var\\s*\\(\\s*"?${DX16_VARS}`, 'g');
    for (let m; (m = re.exec(text)); ) {
      const n = lineOf(text, m.index);
      if (!out.some((o) => o.startsWith(`DX16 ${path}:${n} `))) out.push(`DX16 ${path}:${n} set_var 인자`);
    }
  }
  return out;
}

/** 훑을 .rs 파일: crates/**·app/src-tauri/src/** (target·node_modules 제외) */
export function sourceFiles(root = ROOT) {
  const out = [];
  const walk = (rel) => {
    let ents;
    try {
      ents = readdirSync(join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== 'target' && e.name !== 'node_modules') walk(r);
      } else if (e.name.endsWith('.rs')) out.push({ path: r, text: readFileSync(join(root, r), 'utf8') });
    }
  };
  walk('crates');
  walk('app/src-tauri/src');
  return out;
}

function cmdHygiene(file, dist = join(ROOT, APP_DIST), root = ROOT, extra = []) {
  // 소스 훑기는 바이너리·dist 없이도 돈다. 위반이면 이 단계만으로도 1
  const src = scanSources(sourceFiles(root));
  if (src.length) {
    console.error(`::error::release-hygiene: 소스 훑기 위반 ${src.length}건:\n${src.join('\n')}`);
    return 1;
  }
  console.log('hygiene: 소스 훑기(DX14 금지 글자·DX15 전원 심볼 위치·DX16 WebKit 환경 변수) 위반 없음');
  if (!existsSync(file)) {
    console.error(`hygiene: ${file}가 없다`);
    return 2;
  }
  if (!existsSync(dist)) {
    console.error(`hygiene: ${dist}가 없다(릴리스 빌드가 dist를 먼저 만든다)`);
    return 2;
  }
  let bad = 0;
  const traces = galleryTraces(dist);
  if (traces.length) {
    console.error(`::error::release-hygiene: 릴리스 dist에 디자인 갤러리가 들어갔다(CHZZK_GALLERY 빌드): ${traces.join(', ')}`);
    bad++;
  } else console.log(`hygiene: ${dist}에 갤러리 없음`);
  if (hasMark(file)) {
    console.error(`::error::release-hygiene: ${file}에 ${E2E_MARK} 글자가 있다(e2e 코드가 릴리스에 들어갔다)`);
    bad++;
  } else console.log(`hygiene: ${file}에 ${E2E_MARK} 없음`);
  // 같은 crate의 둘째 실행 파일(Windows 콘솔 실행 파일). 같은 rlib을 링크하므로 e2e 코드가 들어가면 여기도 표식이 보인다
  for (const f of extra) {
    if (!existsSync(f)) {
      console.error(`::error::release-hygiene: ${f}가 없다(표의 consoleExe, tauri.windows.conf.json의 console-cli feature)`);
      bad++;
    } else if (hasMark(f)) {
      console.error(`::error::release-hygiene: ${f}에 ${E2E_MARK} 글자가 있다(e2e 코드가 릴리스에 들어갔다)`);
      bad++;
    } else console.log(`hygiene: ${f}에 ${E2E_MARK} 없음`);
  }
  let tree;
  try {
    tree = cargoTreeFeatures([]);
  } catch (e) {
    console.error(`hygiene: ${e.message}`);
    return 2;
  }
  const lines = e2eFeatureLines(tree);
  if (lines.length) {
    console.error(`::error::release-hygiene: 기본 feature 트리에 e2e가 켜져 있다:\n${lines.join('\n')}`);
    bad++;
  } else console.log('hygiene: cargo tree -e features(-p·-i chzzk-app)에 e2e 없음');
  return bad ? 1 : 0;
}

export function main(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (!['--file', '--max'].includes(rest[i]) || rest[i + 1] === undefined) {
      opts.bad = true;
      break;
    }
    opts[rest[i].slice(2)] = rest[i + 1];
  }
  if (!opts.bad && cmd === 'glibc') return cmdGlibc(resolve(opts.file ?? defaultBin()), opts.max ?? GLIBC_MAX);
  if (!opts.bad && cmd === 'hygiene' && opts.max === undefined) {
    // --file을 주면 그 파일만, 아니면 기본 파일과 이 OS의 콘솔 실행 파일
    const cli = opts.file === undefined ? consoleBin() : null;
    return cmdHygiene(resolve(opts.file ?? defaultBin()), join(ROOT, APP_DIST), ROOT, cli ? [cli] : []);
  }
  if (!opts.bad && cmd === 'hygiene-seed' && opts.max === undefined) return cmdHygieneSeed(resolve(opts.file ?? defaultBin('debug')));
  console.error('사용법: artifact-check.mjs glibc [--max x.y] [--file <경로>] | hygiene [--file <경로>] | hygiene-seed [--file <경로>]');
  return 2;
}

// 심볼릭 링크 경로(/tmp → /private/tmp 등)로 불러도 main이 돌도록 실제 경로로 비교한다. 안 돌면 조용히 0으로 끝난다.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
