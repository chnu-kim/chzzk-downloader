// node --test scripts/ci/artifact-check.test.mjs — glibc-floor·release-hygiene 판정(docs/design/cicd.md §2)
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { DX14_FORBIDDEN, DX15_POWER_SYMBOLS, E2E_MARK, GALLERY_MARK, GLIBC_MAX, consoleBin, e2eFeatureLines, galleryTraces, glibcOk, maxGlibc, scanSources, sourceFiles } from './artifact-check.mjs';
import { ROOT } from './gates.mjs';

const OBJDUMP = `
target/release/chzzk-app:     file format elf64-x86-64

DYNAMIC SYMBOL TABLE:
0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.2.5) free
0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.34) __libc_start_main
0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.9) pipe2
0000000000000000  w   DF *UND*	0000000000000000 (GLIBC_2.32) gnu_get_libc_version
0000000000000000      DF *UND*	0000000000000000 (GLIBCXX_3.4.30) _ZSt...
`;

test('maxGlibc: 버전을 수로 비교한다(2.9 < 2.34)', () => {
  assert.equal(maxGlibc(OBJDUMP), '2.34');
  assert.equal(maxGlibc('no symbols'), null);
  assert.equal(maxGlibc(OBJDUMP + '(GLIBC_2.39) x\n'), '2.39');
});

test('glibcOk: 한도 이하만 통과, 기호가 없으면 실패', () => {
  assert.equal(GLIBC_MAX, '2.35');
  assert.equal(glibcOk('2.34', '2.35'), true);
  assert.equal(glibcOk('2.35', '2.35'), true);
  assert.equal(glibcOk('2.36', '2.35'), false);
  assert.equal(glibcOk('2.4', '2.35'), true);
  assert.equal(glibcOk(null, '2.35'), false);
});

test('e2eFeatureLines: 이 워크스페이스 crate의 e2e feature만', () => {
  const tree = ['chzzk-app v0.1.0', '├── chzzk-core feature "default"', '│   └── chzzk-app feature "e2e"', '└── somecrate feature "e2e"'].join('\n');
  assert.deepEqual(e2eFeatureLines(tree), ['│   └── chzzk-app feature "e2e"']);
  assert.deepEqual(e2eFeatureLines('chzzk-app v0.1.0\n├── chzzk-core feature "default"'), []);
  assert.equal(E2E_MARK, 'CHZZK_' + 'E2E_');
});

test('galleryTraces: 릴리스 dist의 갤러리 흔적(이름·표식)을 찾는다', () => {
  const d = mkdtempSync(join(tmpdir(), 'dist-'));
  try {
    mkdirSync(join(d, 'assets'));
    writeFileSync(join(d, 'index.html'), '<div id="app"></div>');
    writeFileSync(join(d, 'assets', 'index-abc.js'), 'console.log(1)');
    assert.deepEqual(galleryTraces(d), []);
    writeFileSync(join(d, 'gallery.html'), '<div id="gallery"></div>');
    writeFileSync(join(d, 'assets', 'app-x.js'), `const m="${GALLERY_MARK}"`);
    assert.deepEqual(galleryTraces(d), ['assets/app-x.js', 'gallery.html']);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test('GALLERY_MARK는 갤러리 진입점의 표식과 같은 글자다(조각을 이어 쓴다)', () => {
  const src = readFileSync(join(ROOT, 'app/src/gallery/main.ts'), 'utf8');
  const m = /GALLERY_MARK\s*=\s*'([^']*)'\s*\+\s*'([^']*)'/.exec(src);
  assert.ok(m, 'app/src/gallery/main.ts에 GALLERY_MARK가 없다');
  assert.equal(m[1] + m[2], GALLERY_MARK);
});

// ---- 소스 훑기(DX14~16) ----
const f = (path, text) => [{ path, text }];
const BUILDER = 'let h = keepawake::Builder::default().idle(true).display(false).sleep(false).create();';

test('scanSources: 깨끗한 소스는 위반 0', () => {
  assert.deepEqual(scanSources(f('crates/shell/src/app.rs', 'fn main() { println!("hi"); }')), []);
  assert.deepEqual(scanSources(f('crates/shell/src/power.rs', BUILDER)), []);
  assert.deepEqual(scanSources(f('app/src-tauri/src/power/mod.rs', BUILDER)), []);
  // set_var가 다른 변수면 통과
  assert.deepEqual(scanSources(f('app/src-tauri/src/lib.rs', 'unsafe { std::env::set_var("RUST_LOG", "info") };')), []);
});

test('scanSources DX14: 금지 글자 일곱 개는 각각 위반', () => {
  assert.equal(DX14_FORBIDDEN.length, 7);
  for (const w of ['PreventSystem' + 'Sleep', 'ES_AWAYMODE_' + 'REQUIRED', 'ES_DISPLAY_' + 'REQUIRED', 'PreventUserIdleDisplay' + 'Sleep', 'handle-lid-' + 'switch', 'disable' + 'sleep', 'EWX_' + 'FORCE']) {
    const r = scanSources(f('crates/shell/src/power.rs', `// ${w}\n`));
    assert.equal(r.length, 1, w);
    assert.match(r[0], /^DX14 .*:1 /);
  }
});

test('scanSources DX14: 끝난 뒤 끄기의 강제 플래그는 이름·변형·주석 모두 위반, POWEROFF는 통과(DC-F6.8)', () => {
  for (const w of ['EWX_' + 'FORCE', 'EWX_' + 'FORCEIFHUNG']) {
    for (const text of [`let f = ${w} | EWX_POWEROFF;`, `// ${w}는 쓰지 않는다`]) {
      // power 모듈 안에서도 금지다
      const r = scanSources(f('crates/shell/src/power_action.rs', text));
      assert.equal(r.length, 1, text);
      assert.match(r[0], /^DX14 crates\/shell\/src\/power_action\.rs:1 /);
    }
  }
  assert.deepEqual(scanSources(f('crates/shell/src/power_action.rs', 'const SHUTDOWN_FLAGS: u32 = 0x8; // EWX_POWEROFF')), []);
});

test('scanSources DX14: keepawake 빌더는 display(false)·sleep(false)가 둘 다 있어야 한다', () => {
  assert.match(scanSources(f('crates/shell/src/power.rs', 'keepawake::Builder::default().idle(true).sleep(false)'))[0], /display\(false\)/);
  assert.match(scanSources(f('crates/shell/src/power.rs', 'keepawake::Builder::default().idle(true).display(false)'))[0], /sleep\(false\)/);
  assert.equal(scanSources(f('crates/shell/src/power.rs', 'keepawake::Builder::default()')).length, 2);
});

test('scanSources DX15: 전원 심볼은 power 모듈 밖이면 위반', () => {
  for (const sym of ['keep' + 'awake', 'IOPM' + 'Assertion', 'SetThreadExecution' + 'State', 'PowerCreate' + 'Request', 'beginActivityWith' + 'Options', 'org.freedesktop.' + 'login1']) {
    assert.equal(scanSources(f('crates/shell/src/manager.rs', `use ${sym};`)).filter((v) => v.startsWith('DX15')).length, 1, sym);
    assert.deepEqual(scanSources(f('crates/shell/src/power.rs', `use ${sym};`)).filter((v) => v.startsWith('DX15')), []);
    assert.deepEqual(scanSources(f('app/src-tauri/src/power.rs', `use ${sym};`)).filter((v) => v.startsWith('DX15')), []);
  }
  assert.equal(scanSources(f('app/src-tauri/src/lib.rs', 'x::SetThreadExecution' + 'State(1)')).length, 1);
});

test('scanSources DX15: 끝난 뒤 절전·끄기 심볼 여섯은 power 모듈 밖이면 위반(DC-F6.9)', () => {
  const six = ['ExitWindows' + 'Ex', 'SetSuspend' + 'State', 'InitiateSystem' + 'Shutdown', 'AdjustToken' + 'Privileges', 'kAEShut' + 'Down', 'kAE' + 'Sleep'];
  assert.equal(DX15_POWER_SYMBOLS.length, 12);
  for (const sym of six) {
    assert.ok(DX15_POWER_SYMBOLS.includes(sym), sym);
    for (const out of ['crates/shell/src/manager.rs', 'app/src-tauri/src/lib.rs', 'crates/shell/src/cli/mod.rs']) {
      assert.equal(scanSources(f(out, `x::${sym}(1);`)).filter((v) => v.startsWith('DX15')).length, 1, `${out} ${sym}`);
    }
    for (const inside of ['crates/shell/src/power_action.rs', 'crates/shell/src/power.rs', 'app/src-tauri/src/power.rs']) {
      assert.deepEqual(scanSources(f(inside, `x::${sym}(1);`)), [], `${inside} ${sym}`);
    }
  }
});

test('scanSources DX16: WebKit·NVIDIA 환경 변수를 set_var로 켜면 위반', () => {
  const same = 'unsafe { std::env::set_var("WEBKIT_DISABLE_' + 'DMABUF_RENDERER", "1") };';
  const multi = 'unsafe {\n  std::env::set_var(\n    "__NV_DISABLE_' + 'EXPLICIT_SYNC",\n    "1",\n  )\n}';
  const bare = 'std::env::set_var(WEBKIT_DISABLE_' + 'COMPOSITING_MODE, "1");';
  for (const t of [same, multi, bare]) {
    const r = scanSources(f('app/src-tauri/src/lib.rs', t));
    assert.equal(r.length >= 1 && r.every((v) => v.startsWith('DX16')), true, t);
  }
  // 읽기만 하는 코드·문서 주석은 통과
  assert.deepEqual(scanSources(f('app/src-tauri/src/lib.rs', 'let v = std::env::var("WEBKIT_DISABLE_' + 'DMABUF_RENDERER");')), []);
});

test('sourceFiles: 실제 저장소 소스는 위반 0(가드가 현재 트리에서 통과한다)', () => {
  const files = sourceFiles(ROOT);
  assert.ok(files.length > 10);
  assert.deepEqual(scanSources(files), []);
});

test('콘솔 실행 파일: 표의 consoleExe가 있는 OS(Windows)만 hygiene 대상이 더해진다', () => {
  assert.match(consoleBin('release', 'windows'), /release[\\/]chzzk-cli\.exe$/);
  assert.match(consoleBin('debug', 'windows'), /debug[\\/]chzzk-cli\.exe$/);
  assert.equal(consoleBin('release', 'linux'), null);
  assert.equal(consoleBin('release', 'darwin'), null);
});
