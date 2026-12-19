// 설치기 플러그인 cui.dll(app/src-tauri/windows/nsis-cui, NSIS x86 유니코드)을 빌드해 installer-ui.nsh가 찾는 자리
// (app/src-tauri/windows/plugins/x86-unicode/cui.dll, gitignore)에 둔다. 바이너리는 커밋하지 않는다: 번들을 만들 때마다
// 소스에서 다시 만든다.
//
//   node scripts/ci/nsis-plugin.mjs build   tauri.windows.conf.json build.beforeBundleCommand(로컬·CI 번들 모두)
//   node scripts/ci/nsis-plugin.mjs check   gate nsis-plugin: fmt·clippy·i686 단위 테스트·빌드·같은 소스 두 번 빌드 해시 비교
//
// Windows가 아니면 아무것도 하지 않는다(NSIS 번들은 Windows에서만 만든다).

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TARGET = 'i686-pc-windows-msvc';
export const CRATE = join(ROOT, 'app/src-tauri/windows/nsis-cui');
export const OUT = join(ROOT, 'app/src-tauri/windows/plugins/x86-unicode/cui.dll');

// 정적 CRT(설치 PC에 VC 런타임이 없어도 돈다), 결정적 링크(/Brepro), 빌드 경로를 산출물에서 뺀다.
// 경로에 공백이 있을 수 있어 RUSTFLAGS(공백으로 나눔) 대신 CARGO_ENCODED_RUSTFLAGS(0x1f로 나눔)로 넘긴다
export function rustflags(root = ROOT) {
  return ['-C', 'target-feature=+crt-static', '-C', 'link-arg=/Brepro', `--remap-path-prefix=${root}=.`].join('\x1f');
}

// 명령 목록(테스트가 본다). check는 build의 앞에 검사를, 뒤에 재현성 확인을 붙인다
export function plan(mode) {
  const manifest = ['--manifest-path', join(CRATE, 'Cargo.toml')];
  const build = [['cargo', 'build', '--release', '--locked', '--target', TARGET, ...manifest]];
  if (mode === 'build') return build;
  if (mode === 'check') {
    return [
      ['cargo', 'fmt', ...manifest, '--check'],
      ['cargo', 'clippy', '--locked', '--target', TARGET, '--all-targets', ...manifest, '--', '-D', 'warnings'],
      ['cargo', 'test', '--locked', '--target', TARGET, ...manifest],
      ...build,
    ];
  }
  throw new Error(`모르는 명령: ${mode} (build | check)`);
}

function run(cmd, env) {
  const r = spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit', env, cwd: ROOT });
  if (r.status !== 0) {
    console.error(`실패: ${cmd.join(' ')}`);
    process.exit(r.status ?? 1);
  }
}

const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const built = () => join(CRATE, 'target', TARGET, 'release', 'cui.dll');

function main(mode) {
  if (process.platform !== 'win32') {
    console.log('nsis-plugin: Windows가 아니라 건너뜀');
    return;
  }
  plan(mode); // 모르는 명령이면 여기서 끝난다
  const env = { ...process.env, CARGO_ENCODED_RUSTFLAGS: rustflags(), RUSTFLAGS: undefined, CARGO_TARGET_DIR: join(CRATE, 'target') };
  run(['rustup', 'target', 'add', TARGET], env);
  for (const cmd of plan(mode)) run(cmd, env);
  const first = sha256(built());
  if (mode === 'check') {
    // 같은 소스를 다시 링크해도 같은 바이트인지(재현성): 크레이트만 지우고 다시 빌드한다
    run(['cargo', 'clean', '--release', '--target', TARGET, '-p', 'nsis-cui', '--manifest-path', join(CRATE, 'Cargo.toml')], env);
    run(plan('build')[0], env);
    const second = sha256(built());
    if (first !== second) {
      console.error(`nsis-plugin: 두 빌드의 해시가 다르다 ${first} ≠ ${second}`);
      process.exit(1);
    }
  }
  mkdirSync(dirname(OUT), { recursive: true });
  copyFileSync(built(), OUT);
  console.log(`nsis-plugin: ${OUT} sha256 ${first}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv[2] ?? 'build');
}
