// 검증 gate 표(docs/design/cicd.md §2·§3.1). 훅과 CI는 모두 `node scripts/ci/run.mjs <gate>`로 이 표를 실행한다.
//
// 항목: { desc, steps: [{ cmd: [bin, ...args], cwd? }], needs: [도구], ciOnly?, passArgs? }
//   - cmd[0]이 'node'면 지금 돌고 있는 Node(process.execPath)로 실행한다.
//   - needs는 실행 전에 PATH에서 찾는 도구 이름이다(tools.json에 있으면 버전도 본다).
//     로컬에서 없으면 "건너뜀: CI가 검사함"으로 0, CI(CI=true)에서 없으면 2.
//   - ciOnly: CI가 아니면 건너뛴다(예: --all-history는 비공개 원격 ref가 있는 로컬 클론에서 반드시 걸린다).
//   - passArgs: run.mjs <gate> 뒤의 인자를 모든 단계 명령 끝에 붙인다.
//   - stdin: gate가 표준 입력을 읽는다(push-guard). run.mjs는 한 번 읽어 단계에 input으로 넘긴다.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const S = (f) => `scripts/ci/${f}`;
// 디자인 시스템 gate 스크립트(docs/design/system/governance.md §2). scripts/ci는 CI 기반 시설, scripts/design은 디자인 검사기다
const DS = (f) => `scripts/design/${f}`;

// scripts/ 아래 *.test.mjs(node_modules 제외). 순서를 고정해 로그가 결정적이다.
export function testFiles(root = ROOT, { exclude = [] } = {}) {
  const out = [];
  const walk = (rel) => {
    for (const e of readdirSync(join(root, rel), { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
      if (e.name === 'node_modules') continue;
      const p = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.test.mjs') && !exclude.includes(p)) out.push(p);
    }
  };
  walk('scripts');
  return out;
}

// Cargo.toml [workspace.package] rust-version(MSRV)
export function msrv(root = ROOT) {
  const toml = readFileSync(join(root, 'Cargo.toml'), 'utf8');
  const m = /^\[workspace\.package\][^[]*?^rust-version\s*=\s*"([^"]+)"/ms.exec(toml);
  if (!m) throw new Error('Cargo.toml [workspace.package]에 rust-version이 없다');
  return m[1];
}

// Cargo.toml [workspace.package] version(앱 버전의 Rust 쪽 원천, versions gate가 나머지와 맞춘다)
export function workspaceVersion(root = ROOT) {
  const toml = readFileSync(join(root, 'Cargo.toml'), 'utf8');
  const m = /^\[workspace\.package\][^[]*?^version\s*=\s*"([^"]+)"/ms.exec(toml);
  if (!m) throw new Error('Cargo.toml [workspace.package]에 version이 없다');
  return m[1];
}

// scripts/ci/tools.json rust-nightly(fuzz가 쓰는 고정 nightly 툴체인 이름)
export function nightly(root = ROOT) {
  return JSON.parse(readFileSync(join(root, 'scripts/ci/tools.json'), 'utf8')).tools['rust-nightly'].version;
}

const CLIPPY = ['--all-targets', '--locked', '--', '-D', 'warnings'];

// Windows는 콘솔 실행 파일 chzzk-cli(`console-cli` feature)도 clippy·테스트한다. `pnpm tauri build`는 `tauri.windows.conf.json`의
// `build.features`로 켜지만 cargo를 직접 부르는 gate는 그 파일을 읽지 않는다(cli-mode.md §7.1). macOS·Linux는 켜지 않는다:
// 켜도 bin이 만들어지기만 하고 번들에는 들어가지 않는다.
export const CONSOLE_FEATURE = 'console-cli';
// `--features a,b` 인자. 이 OS가 Windows면 console-cli를 더하고, 합치면 아무것도 없으면 빈 배열이다
export function featureArgs(names = [], win = process.platform === 'win32') {
  const all = [...names, ...(win ? [CONSOLE_FEATURE] : [])];
  return all.length ? ['--features', all.join(',')] : [];
}

// 이 OS의 번들 종류(release/expected-artifacts.json). gate 표를 읽는 OS에서 정해진다.
const OS_KEY = process.platform === 'win32' ? 'windows' : process.platform;
// 표가 없는 사본(selftest의 최소 저장소 등)에서도 gate 표는 읽혀야 하므로 없으면 'none'이다(bundle.mjs collect가 실패한다).
function osBundles(root = ROOT) {
  const p = join(root, 'release/expected-artifacts.json');
  const spec = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8'))[OS_KEY] : null;
  return spec ? spec.bundles.join(',') : 'none';
}
// wrangler가 사용 통계를 보내지 않는다(wrangler.jsonc send_metrics: false와 이중). worker gate의 wrangler·vitest 단계
const WRANGLER_ENV = { WRANGLER_SEND_METRICS: 'false' };
// PR·리허설·로컬 릴리스 프로필 빌드의 Worker 주소 자리표시(worker.md §11.1, cicd.md 82 (나)). 태그 빌드만 실제 주소(release.mjs build)
export const WORKER_PLACEHOLDER = 'https://worker.example.invalid';
// linuxdeploy(AppImage)는 FUSE 없이 풀어서 돈다(컨테이너·러너에 libfuse2가 없다)
const BUNDLE_ENV = process.platform === 'linux' ? { APPIMAGE_EXTRACT_AND_RUN: '1' } : undefined;

export const GATES = {
  scan: {
    desc: '추적 중인 파일 누출 검사',
    steps: [{ cmd: ['node', S('public-scan.mjs')] }],
  },
  'scan-staged': {
    desc: '인덱스(커밋될 내용) 누출 검사 — pre-commit 훅',
    steps: [{ cmd: ['node', S('public-scan.mjs'), '--staged'] }],
  },
  'scan-history': {
    desc: '모든 ref의 이력 누출 검사(공개 저장소의 새 클론에서만)',
    ciOnly: true,
    steps: [{ cmd: ['node', S('public-scan.mjs'), '--all-history'] }],
  },
  'scan-msg': {
    desc: '커밋 메시지 누출 검사 + 제목 형식 — commit-msg 훅(인자: 메시지 파일)',
    passArgs: true,
    steps: [{ cmd: ['node', S('public-scan.mjs'), '--message-file'] }, { cmd: ['node', S('commit-msg.mjs')] }],
  },
  subjects: {
    desc: '저장된 커밋 제목 형식(HEAD에서 닿고 기준선에서 안 닿는 커밋, 첫 줄 그대로)',
    passArgs: true,
    steps: [{ cmd: ['node', S('commit-msg.mjs'), '--stored'] }],
  },
  'push-guard': {
    desc: '비공개 이력 가드 — pre-push 훅(인자: 원격 이름 URL, stdin: git pre-push 줄)',
    passArgs: true,
    stdin: true,
    steps: [{ cmd: ['node', S('push-guard.mjs')] }],
  },
  'scan-range': {
    desc: 'push 범위 이력 누출 검사 — pre-push 훅(인자: <rev> [--not-remote r] [--ref name] 또는 A..B)',
    passArgs: true,
    steps: [{ cmd: ['node', S('public-scan.mjs'), '--rev-range'] }],
  },
  fixtures: {
    desc: 'testdata/가 생성기 출력과 바이트 동일',
    steps: [{ cmd: ['node', 'scripts/fixtures/gen-fixtures.mjs', '--check'] }],
  },
  // ---- 디자인 시스템 「무색」(docs/design/system/governance.md §2.1~§2.5). 넷 다 lint 작업(늘 돈다)이고 node_modules 없이 파일만 읽는다.
  // 허용 목록은 scripts/design/allow.json 하나를 넷이 함께 쓰고(규칙 접두 DT·DL/DS/DP/DX·DC·DI로 나뉜다), 항목 수는
  // ci/ratchet.json design.allow_entries(늘면 실패)다. 그 측정·판정은 design-lint가 맡는다(허용 목록 파일 하나를 한 번 센다).
  'design-tokens': {
    desc: '토큰 원천(design/tokens·design/ui.css) → 생성물 셋 바이트 동일(--check, DT1) + 토큰 검사 DT2~DT17(foundations §13·§14 패리티 포함)',
    steps: [{ cmd: ['node', DS('tokens.mjs'), '--check'] }, { cmd: ['node', DS('check-tokens.mjs')] }],
  },
  'design-lint': {
    desc: 'CSS 선언·소스·prop 어휘·확장 검사(DL·DS·DP·DX, 허용 목록 scripts/design/allow.json) + 허용 목록 항목 수 ≤ ci/ratchet.json design.allow_entries',
    steps: [
      { cmd: ['node', DS('lint.mjs')] },
      { cmd: ['node', S('measure.mjs'), 'design'] },
      { cmd: ['node', S('ratchet.mjs'), 'check', 'design'] },
    ],
  },
  'design-copy': {
    desc: 'copy deck 문구 규칙 DC1~DC13(design/copy/terms.json ↔ content.md 용어집 패리티, content.md §15 키 패리티)',
    steps: [{ cmd: ['node', DS('copy.mjs')] }],
  },
  'design-icons': {
    desc: '아이콘 정적 검사 DI1~DI7(Lucide 메타·고지 파일·path 속성·은유 유일성·크기·글꼴 아이콘 문자열·IconButton 허용 목록) + Worker 생성 모듈(icons·assets·licenses)이 원천과 바이트로 같고 에셋 크기가 맞는지(worker-gen --check) + 앱 오픈소스 고지가 Cargo.lock·app/pnpm-lock.yaml과 맞고 app/package.json 런타임 의존성이 모두 고지 대상인지(third-party --check)',
    steps: [{ cmd: ['node', DS('icons.mjs')] }, { cmd: ['node', DS('worker-gen.mjs'), '--check', 'icons', 'assets', 'licenses'] }, { cmd: ['node', DS('third-party.mjs'), '--check'] }],
  },
  fmt: {
    desc: 'cargo fmt --check',
    needs: ['cargo'],
    steps: [{ cmd: ['cargo', 'fmt', '--all', '--check'] }],
  },
  typos: {
    desc: '오타 검사(_typos.toml)',
    needs: ['typos'],
    steps: [{ cmd: ['typos'] }],
  },
  workflows: {
    desc: 'actionlint + zizmor(오프라인, pedantic) + SHA 핀·권한·timeout 규칙',
    needs: ['actionlint', 'zizmor'],
    steps: [
      { cmd: ['node', S('pin-check.mjs')] },
      { cmd: ['actionlint'] },
      { cmd: ['zizmor', '--offline', '--pedantic', '--config', 'zizmor.yml', '.'] },
    ],
  },
  versions: {
    desc: 'Cargo 멤버·tauri.conf.json·app/package.json 버전 일치(--tag vX.Y.Z도 비교) + Cargo.lock minisign-verify 단일',
    needs: ['cargo'],
    passArgs: true,
    steps: [{ cmd: ['node', S('version-check.mjs')] }],
  },
  pubkey: {
    desc: 'release/notes/*.md 이름·형식(notes-check) + release/updater.pub == tauri.conf.json plugins.updater.pubkey(바이트 동일, minisign 공개 키 형식, 플랫폼 conf도 같거나 없음), requireSignedVersion = true',
    steps: [{ cmd: ['node', S('release.mjs'), 'pubkey'] }, { cmd: ['node', S('release.mjs'), 'notes-check'] }],
  },
  parity: {
    desc: '훅·워크플로·tools.json이 같은 진입점·버전을 쓰는지',
    steps: [{ cmd: ['node', S('parity.mjs')] }],
  },
  'scripts-test': {
    desc: 'scripts/**/*.test.mjs',
    steps: [{ cmd: ['node', '--test', ...testFiles()] }],
  },
  selftest: {
    desc: '씨앗 위반마다 gate가 0이 아닌 코드를 내는지',
    steps: [{ cmd: ['node', S('selftest.mjs')] }],
  },
  deny: {
    desc: 'cargo deny check bans licenses sources(bans: log→tracing 다리 tracing-log·tauri-plugin-log 금지)',
    needs: ['cargo', 'cargo-deny'],
    steps: [{ cmd: ['cargo', 'deny', '--locked', 'check', 'bans', 'licenses', 'sources'] }],
  },
  machete: {
    desc: '쓰지 않는 의존성',
    needs: ['cargo', 'cargo-machete'],
    steps: [{ cmd: ['cargo', 'machete'] }],
  },
  msrv: {
    desc: 'MSRV(Cargo.toml rust-version)로 워크스페이스 check',
    needs: ['cargo', 'rustup', 'cargo-hack'],
    steps: [
      { cmd: ['rustup', 'toolchain', 'install', msrv(), '--profile', 'minimal', '--no-self-update'] },
      { cmd: ['cargo', 'hack', 'check', '--rust-version', '--workspace', '--locked'] },
    ],
  },
  rust: {
    desc: 'chzzk-core·chzzk-shell·xtask(릴리스 도구) clippy + test',
    needs: ['cargo'],
    steps: [
      { cmd: ['cargo', 'clippy', '-p', 'chzzk-core', '-p', 'chzzk-shell', '-p', 'xtask', ...CLIPPY] },
      { cmd: ['cargo', 'test', '-p', 'chzzk-core', '-p', 'chzzk-shell', '-p', 'xtask', '--locked'] },
    ],
  },
  frontend: {
    desc: 'app/ 설치·타입 검사·vitest·vite build',
    needs: ['pnpm'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      { cmd: ['pnpm', 'check'], cwd: 'app' },
      { cmd: ['pnpm', 'test'], cwd: 'app' },
      { cmd: ['pnpm', 'build'], cwd: 'app' },
      // 앱 번들에 연락처(mailto·전화)·저장소 주소가 0(UI 개편 DC-27 T27.6, app.md 구현 중 변경 72)
      { cmd: ['node', S('bundle-contact.mjs'), 'app/dist'] },
    ],
  },
  // Cloudflare Worker(docs/design/worker.md §13.2, cicd.md 구현 중 변경 83·85·86). frontend와 같은 모양(pnpm, cwd worker)이고
  // 독립 lockfile이다. worker-config(의존성 없음)가 설치보다 먼저 돈다: allowBuilds를 넓힌 변경이 설치 스크립트를 돌리기 전에
  // 멈춘다. wrangler·vitest는 worker/의 실제 비밀값 파일을 열지 않는다(--config·--env-file·environment example·타입 출력
  // 경로, worker.md 구현 중 변경 4·5·9. worker-config.mjs가 그 설정을 고정한다). CI에서는 그 자리에 LEAK_SENTINEL 씨앗을
  // 심고(--sentinel plant) pnpm check·vitest 뒤에 지우며 새지 않았는지 본다(--sentinel check, 로컬은 건너뜀).
  // 테스트 수는 measure.mjs tests-worker → ratchet tests.worker.
  worker: {
    desc: 'worker/ 불변식(worker-config)·설치·wrangler types+tsc·vitest(Workers 런타임)·(CI) 비밀값 파일 누출 씨앗·deploy --dry-run 번들과 그 모듈 목록·테스트 수 ratchet',
    needs: ['pnpm'],
    steps: [
      { cmd: ['node', S('worker-config.mjs')] },
      // help-check(governance DX22): help/*.md → help.generated.ts가 원천과 같고 help/ids.json 규칙(모든 md가 ids에, ids는 md 또는 retired)을 지킨다.
      // 사이트 문서·정책 원천(site/docs·site/legal → docs·legal.generated.ts, ADR-0039)도 같은 생성기가 함께 본다(문서 사이 링크·앵커 확인 포함).
      // 노드 스크립트뿐이라 설치보다 먼저 돈다
      { cmd: ['node', DS('worker-gen.mjs'), '--check', 'help', 'docs', 'legal'] },
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'worker', env: WRANGLER_ENV },
      // 배포용 wrangler(worker/deploy)의 따로인 lockfile도 PR에서 설치해 본다(릴리스 worker-bundle 작업과 같은 인자, cicd.md 구현 중 변경 96).
      // --ignore-scripts라 설치 스크립트는 돌지 않는다
      { cmd: ['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts'], cwd: 'worker/deploy', env: WRANGLER_ENV },
      { cmd: ['node', S('worker-config.mjs'), '--sentinel', 'plant'] },
      { cmd: ['pnpm', 'check'], cwd: 'worker', env: WRANGLER_ENV },
      { cmd: ['node', S('measure.mjs'), 'tests-worker'], env: WRANGLER_ENV },
      { cmd: ['node', S('worker-config.mjs'), '--sentinel', 'check'] },
      { cmd: ['pnpm', 'build'], cwd: 'worker', env: WRANGLER_ENV },
      { cmd: ['node', S('worker-config.mjs'), '--dist'] },
      { cmd: ['node', S('ratchet.mjs'), 'check', 'tests'] },
    ],
  },
  // wrangler dev E2E(docs/design/worker.md §12.3, 구현 중 변경 40·41, cicd.md 구현 중 변경 100). D14 관찰(OBSERVED_JOBS).
  // 실제 HTTP: 가짜 치지직(node:http, 127.0.0.1:8788) + wrangler dev(--env-file .dev.vars.example, --persist-to 임시 폴더의 로컬 R2 씨앗).
  // CI에서는 실제 비밀값 파일 자리에 LEAK_SENTINEL 씨앗을 심는다: wrangler dev가 그 파일을 읽으면 dev 설정 검사가 모르는 키로
  // config_error를 내 /health가 503이 되고 E2E가 멈춘다. 포트 8787(등록된 개발용 콜백)·8788을 쓰므로 훅에는 넣지 않는다.
  // 프로세스 그룹 정리(kill(-pid)) 때문에 Linux·macOS 전용이다.
  'worker-e2e': {
    desc: 'wrangler dev + 가짜 치지직으로 앱·웹 로그인·회전·updater·R2·관리 POST·Origin·스로틀 키·release.mjs worker --check-only를 실제 HTTP로, Worker 로그 카나리(D14 관찰)',
    needs: ['pnpm'],
    platforms: ['linux', 'darwin'],
    steps: [
      { cmd: ['node', S('worker-config.mjs')] },
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'worker', env: WRANGLER_ENV },
      { cmd: ['node', S('worker-config.mjs'), '--sentinel', 'plant'] },
      // --sentinel check가 보는 worker-env.d.ts를 만든다
      { cmd: ['pnpm', 'check'], cwd: 'worker', env: WRANGLER_ENV },
      { cmd: ['pnpm', 'e2e'], cwd: 'worker', env: WRANGLER_ENV },
      { cmd: ['node', S('worker-config.mjs'), '--sentinel', 'check'] },
    ],
  },
  // chzzk-app은 gate 셋이다(구현 중 변경 78): clippy(check)와 test·빌드(codegen)는 산출물을 나누지 않아 한 작업에서 차례로 돌면
  // 두 번의 전체 컴파일이 직렬이 된다. CI는 tauri-clippy를 따로 작업으로 돌리고, tauri 작업은 tauri → test-count-app →
  // tauri-build → smoke-bin 순서다(tauri build가 바꾸는 환경 변수 때문에 그 뒤의 test 목록이 다시 컴파일되지 않게).
  // 세 gate를 합치면 예전 tauri gate와 같은 명령이다.
  'tauri-clippy': {
    desc: 'chzzk-app clippy(보통·--features e2e) -D warnings',
    needs: ['cargo', 'pnpm'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      { cmd: ['cargo', 'clippy', '-p', 'chzzk-app', ...featureArgs(), ...CLIPPY] },
      // e2e feature 코드(Windows 전용 #[cfg] 블록 포함)도 3 OS의 모든 코드 PR에서 컴파일·lint·테스트한다(리뷰 G4: 보통
      // 빌드는 이 코드를 컴파일하지 않아 네이티브 E2E 작업에서만 깨짐이 드러났다). 테스트 수는 test-count-app이 센다.
      { cmd: ['cargo', 'clippy', '-p', 'chzzk-app', ...featureArgs(['e2e']), ...CLIPPY] },
    ],
  },
  // 설치기 플러그인 cui.dll(app/src-tauri/windows/nsis-cui). 번들 때는 tauri.windows.conf.json beforeBundleCommand가
  // 같은 스크립트로 빌드만 한다. Windows가 아니면 스크립트가 건너뛴다
  'nsis-plugin': {
    desc: '설치기 플러그인 cui.dll: fmt·clippy -D warnings·i686 단위 테스트·빌드·재현성(같은 소스 두 번 빌드 해시 비교)',
    needs: ['cargo'],
    steps: [{ cmd: ['node', S('nsis-plugin.mjs'), 'check'] }],
  },
  tauri: {
    desc: 'chzzk-app test(보통·--features e2e의 e2e::). clippy는 tauri-clippy, debug 빌드는 tauri-build',
    needs: ['cargo', 'pnpm'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      // `--locked`를 맨 뒤(필터 앞)에 둔다: Windows는 featureArgs가 console-cli를 더한다(run.test.mjs 'gate 표')
      { cmd: ['cargo', 'test', '-p', 'chzzk-app', ...featureArgs(), '--locked'] },
      { cmd: ['cargo', 'test', '-p', 'chzzk-app', ...featureArgs(['e2e']), '--locked', '--lib', '--', 'e2e::'] },
    ],
  },
  'tauri-build': {
    desc: 'chzzk-app debug 빌드(번들 없음, e2e 없음). smoke-bin이 이 바이너리를 띄운다',
    needs: ['cargo', 'pnpm'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      { cmd: ['pnpm', 'tauri', 'build', '--ci', '--debug', '--no-bundle'], cwd: 'app' },
    ],
  },
  // design-gallery(docs/design/system/governance.md §2.6)는 이 gate 안의 Playwright 프로젝트 gallery다(app/playwright.config.ts).
  // 그래서 dist를 CHZZK_GALLERY=1로 만든다(gallery.html 진입점이 들어간 e2e 전용 dist. 릴리스 dist·size ratchet과 무관하다).
  // 한 번의 playwright test가 두 프로젝트를 돌아 report.json 하나를 tests.playwright가 센다.
  'e2e-web': {
    desc: 'Playwright(chromium) + vite preview(프로덕션 dist + 갤러리) + mockIPC 가짜 백엔드 + axe 위반 0, design-gallery(ui/ 매트릭스·환경 행렬·아이콘 번짐), 통과 수 ≥ ci/ratchet.json tests.playwright',
    needs: ['pnpm'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      { cmd: ['pnpm', 'build'], cwd: 'app', env: { CHZZK_GALLERY: '1' } },
      // 브라우저는 @playwright/test 버전이 고른 빌드를 받는다(lockfile이 버전을 고정한다). 이미 있으면 받지 않는다
      { cmd: ['pnpm', 'exec', 'playwright', 'install', 'chromium'], cwd: 'app' },
      { cmd: ['pnpm', 'exec', 'playwright', 'test'], cwd: 'app' },
      { cmd: ['node', S('measure.mjs'), 'tests-playwright'] },
      { cmd: ['node', S('ratchet.mjs'), 'check', 'tests'] },
    ],
  },
  // 시각 회귀 스냅샷(docs/design/system/governance.md §2.7, ADR-0008). 갤러리 섹션을 라이트·다크·forced × 720·960 × DPR 1·2로
  // 찍어 app/e2e/__shots__/의 기준선과 비교한다. 기준선은 Linux 러너에서만 만든다: 다른 OS에서는 건너뛰고, 로컬에서는
  // --update-snapshots를 거부한다(scripts/design/shots.mjs·playwright.shots.config.ts). CI에서 기준선이 없거나 다르면 실패하고
  // 실제 그림을 artifact design-shots-actual로 올린다 → `node scripts/design/shots.mjs --accept <run id>`. D14 관찰(OBSERVED_JOBS).
  'design-shots': {
    desc: '갤러리 섹션 스냅샷(라이트·다크·forced × 720·960 × DPR 1·2) = app/e2e/__shots__ 기준선(허용 오차 ci/ratchet.json shots.max_diff_pixels), Linux만(D14 관찰)',
    needs: ['pnpm'],
    platforms: ['linux'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      { cmd: ['pnpm', 'build'], cwd: 'app', env: { CHZZK_GALLERY: '1' } },
      { cmd: ['pnpm', 'exec', 'playwright', 'install', 'chromium'], cwd: 'app' },
      { cmd: ['node', DS('shots.mjs'), 'run'] },
    ],
  },
  // Worker 정적 HTML의 갤러리 검사와 스냅샷(docs/design/system/governance.md §2.6b, §2.0 "영역 공백"의 결정 (나)). worker 영역 작업이다.
  // wrangler dev·DO·비밀값 파일 없이 spec이 뷰 함수(Node, Playwright TS 로더)로 HTML을 만들어 가짜 출처(page.route)로 내보낸다:
  // 실제 CSP 헤더와 생성 CSS(site-css.generated.ts)가 그대로 적용된다(worker.md 구현 중 변경). 기준선(worker/e2e/__shots__)은 Linux
  // CI에서만 만들고, 로컬 --update-snapshots는 shots.mjs·playwright.config.ts가 거부한다. 실패하면 artifact design-worker-actual →
  // `node scripts/design/shots.mjs --accept <run id> --target worker`. worker-config가 설치보다 먼저 돈다(allowBuilds 가드). D14 관찰(OBSERVED_JOBS).
  'design-worker': {
    desc: 'Worker 정적 HTML: axe(WCAG A·AA)·대상 크기·리플로우·forced 포커스 링·계산값(gallery) + 스냅샷(라이트·다크·forced × 1280·390 × DPR 1·2) = worker/e2e/__shots__ 기준선, Linux만(D14 관찰)',
    needs: ['pnpm'],
    platforms: ['linux'],
    steps: [
      { cmd: ['node', S('worker-config.mjs')] },
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'worker', env: WRANGLER_ENV },
      { cmd: ['pnpm', 'exec', 'playwright', 'install', 'chromium'], cwd: 'worker' },
      { cmd: ['node', DS('shots.mjs'), 'run', '--target', 'worker'] },
    ],
  },
  'e2e-native': {
    desc: 'tauri-driver + WebKitWebDriver(Linux)·msedgedriver(Windows)로 --features e2e 앱을 띄워 받기 흐름 하나(fixture 서버, 결과 sha256)',
    needs: ['cargo', 'pnpm', 'tauri-driver'],
    platforms: ['linux', 'win32'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      // e2e feature 코드의 lint·단위 테스트는 tauri-clippy·tauri gate(3 OS, 코드 PR)가 한다
      { cmd: ['pnpm', 'tauri', 'build', '--ci', '--debug', '--no-bundle', '--features', 'e2e'], cwd: 'app' },
      { cmd: ['node', S('e2e-native.mjs')] },
    ],
  },
  'hygiene-seed': {
    desc: 'release-hygiene의 씨앗: --features e2e 빌드(target/debug)에는 E2E 표식이 있고 cargo tree에 e2e가 보여야 한다. e2e-native gate 뒤',
    needs: ['cargo'],
    steps: [{ cmd: ['node', S('artifact-check.mjs'), 'hygiene-seed'] }],
  },
  'smoke-bin': {
    desc: 'debug 빌드를 --smoke로 띄워 60초 안 exit 0 + 마커 JSON(Linux는 xvfb-run). tauri-build gate 뒤',
    steps: [{ cmd: ['node', S('smoke.mjs'), 'bin'] }],
  },
  bundle: {
    desc: `릴리스 번들(--no-sign, 이 OS: ${osBundles()})을 만들고 기대 집합과 정확히 같은지 확인해 target/ci/bundle에 모은다`,
    needs: ['cargo', 'pnpm'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      { cmd: ['pnpm', 'tauri', 'build', '--ci', '--no-sign', '--bundles', osBundles()], cwd: 'app', env: { ...(BUNDLE_ENV ?? {}), CHZZK_WORKER_BASE: process.env.CHZZK_WORKER_BASE || WORKER_PLACEHOLDER } },
      { cmd: ['node', S('bundle.mjs'), 'collect'] },
    ],
  },
  'smoke-install': {
    desc: '모은 번들을 설치 → --smoke → 제거(deb·AppImage / dmg / NSIS·MSI). bundle gate 뒤',
    steps: [{ cmd: ['node', S('smoke.mjs'), 'install'] }],
  },
  'glibc-floor': {
    desc: `릴리스 바이너리의 GLIBC_ 심볼 최댓값 ≤ 2.35(Linux, ubuntu 22.04 컨테이너 빌드)`,
    steps: [{ cmd: ['node', S('artifact-check.mjs'), 'glibc'] }],
  },
  'release-hygiene': {
    desc: '릴리스 바이너리에 E2E 표식 없음 + chzzk-app feature 트리에 e2e 없음 + app/dist에 디자인 갤러리(gallery.html·표식) 없음',
    needs: ['cargo'],
    steps: [{ cmd: ['node', S('artifact-check.mjs'), 'hygiene'] }],
  },
  size: {
    desc: 'dist gzip·릴리스 바이너리·번들 크기 → ci/ratchet.json size(+3% 넘으면 실패). bundle gate 뒤',
    steps: [{ cmd: ['node', S('measure.mjs'), 'size'] }, { cmd: ['node', S('ratchet.mjs'), 'check', 'size'] }],
  },
  coverage: {
    desc: 'cargo llvm-cov(chzzk-core·chzzk-shell) + vitest v8 줄 커버리지 → ci/ratchet.json(−0.1pp 넘게 내려가면 실패)',
    needs: ['cargo', 'cargo-llvm-cov', 'pnpm'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      { cmd: ['node', S('measure.mjs'), 'coverage'] },
      { cmd: ['node', S('ratchet.mjs'), 'check', 'coverage'] },
    ],
  },
  'test-count': {
    desc: 'cargo test 목록 수(#[ignore] 제외) + vitest 통과 수(skip·todo 제외) ≥ ci/ratchet.json tests',
    needs: ['cargo', 'cargo-llvm-cov', 'pnpm'],
    steps: [
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app' },
      { cmd: ['node', S('measure.mjs'), 'tests'] },
      { cmd: ['node', S('ratchet.mjs'), 'check', 'tests'] },
    ],
  },
  'test-count-app': {
    desc: 'chzzk-app 테스트 목록 수(#[ignore] 제외) ≥ ci/ratchet.json tests.app.<os>, e2e:: 테스트(--features e2e) 수 ≥ tests.app_e2e.<os>이고 0이 아니다. tauri gate 뒤(그 테스트 빌드를 쓴다)',
    needs: ['cargo'],
    steps: [
      { cmd: ['node', S('measure.mjs'), 'tests-app'] },
      { cmd: ['node', S('ratchet.mjs'), 'check', 'tests'] },
    ],
  },
  drift: {
    desc: '실서버 drift(nightly, 환경 drift의 본인 영상 secret): 라이브 테스트 3개 + examples/dl, 출력은 메모리로만 받아 kind만 찍는다. env DRIFT_SIMULATE=<ok|kind>면 합성 출력',
    needs: ['cargo'],
    steps: [{ cmd: ['node', S('drift.mjs')] }],
  },
  advisories: {
    desc: '의존성 보안 권고(nightly): cargo deny check advisories(deny.toml) + pnpm audit --audit-level high(app/·worker/·worker/deploy). 권고 DB가 날마다 바뀌어 PR에 두지 않는다',
    needs: ['cargo', 'cargo-deny', 'pnpm'],
    steps: [
      { cmd: ['cargo', 'deny', '--locked', 'check', 'advisories'] },
      { cmd: ['pnpm', 'audit', '--audit-level', 'high'], cwd: 'app' },
      // worker/는 독립 lockfile이다(worker.md §13.2). worker/deploy(배포용 wrangler 하나)도 따로인 lockfile이다(cicd.md 구현 중 변경 96)
      { cmd: ['pnpm', 'audit', '--audit-level', 'high'], cwd: 'worker' },
      { cmd: ['pnpm', 'audit', '--audit-level', 'high'], cwd: 'worker/deploy' },
    ],
  },
  pins: {
    desc: '핀 SHA 온라인 검증(nightly, GH_TOKEN): uses: 주석의 태그가 고정 SHA를 가리키는지(pin-actions.mjs) + zizmor 온라인 audit(impostor commit·알려진 취약 action 등)',
    needs: ['zizmor', 'gh'],
    // -v: 온라인 audit이 실제로 예약됐는지("scheduling impostor-commit …")가 로그에 남는다
    steps: [{ cmd: ['node', S('pin-actions.mjs')] }, { cmd: ['zizmor', '-v', '--pedantic', '--config', 'zizmor.yml', '.'] }],
  },
  toolchain: {
    desc: 'rust-toolchain.toml channel이 최신 stable인지(weekly, static.rust-lang.org). 낮으면 실패해 ci-loop:toolchain 이슈',
    steps: [{ cmd: ['node', S('toolchain.mjs')] }],
  },
  'ruleset-drift': {
    desc: '저장소 설정·ruleset이 scripts/ci/repo-settings.json·.github/rulesets/*.json 선언과 같은지(nightly, GH_TOKEN)',
    needs: ['gh'],
    steps: [{ cmd: ['node', S('repo-settings.mjs'), '--check'] }],
  },
  'rerun-unassigned': {
    desc: '러너를 배정받지 못해 취소된 작업만 다시 돌린다(rerun-unassigned.yml, GH_TOKEN). 진짜 실패가 섞이면 그대로 둔다',
    ciOnly: true,
    needs: ['gh'],
    steps: [{ cmd: ['node', S('rerun-unassigned.mjs')] }],
  },
  'private-scan': {
    desc: '비공개 denylist(nightly, 환경 audit의 secret PRIVATE_DENYLIST, env로 받는다)로 추적 트리와 공개 이력 전체를 검사. 위치만 찍는다. secret이 없거나 해시 목록이 아니면 실패',
    ciOnly: true,
    steps: [{ cmd: ['node', S('private-scan.mjs')] }],
  },
  'fuzz-lock': {
    desc: 'fuzz/Cargo.lock이 최신(cargo metadata --locked)이고 루트 Cargo.lock과 같은 버전인지, fuzz target이 stable로 컴파일되는지(cargo check, PR lint)',
    needs: ['cargo'],
    steps: [{ cmd: ['node', S('fuzz.mjs'), '--lock-check'] }],
  },
  fuzz: {
    desc: 'cargo-fuzz 4 target(url·info·mpd·hls), 고정 nightly(tools.json rust-nightly), seed는 testdata 합성 fixture, target당 FUZZ_SECONDS(기본 300)초',
    needs: ['cargo', 'rustup', 'cargo-fuzz'],
    steps: [
      { cmd: ['rustup', 'toolchain', 'install', nightly(), '--profile', 'minimal', '--no-self-update'] },
      { cmd: ['node', S('fuzz.mjs')] },
    ],
  },
  'mutants-shard': {
    desc: 'cargo mutants -p chzzk-core의 shard 하나(env MUTANTS_SHARD=k/n, weekly) → target/ci/mutants/shard-<k>/summary.json',
    needs: ['cargo', 'cargo-mutants'],
    steps: [{ cmd: ['node', S('measure.mjs'), 'mutants-shard'] }],
  },
  mutants: {
    desc: 'shard 요약을 모아(정확히 0..n-1) 살아남은 mutant 수 → ci/ratchet.json mutants_missed(늘면 실패). mutants-shard 작업들의 artifact를 받은 뒤',
    steps: [{ cmd: ['node', S('measure.mjs'), 'mutants'] }, { cmd: ['node', S('ratchet.mjs'), 'check', 'mutants'] }],
  },
  // ---- 릴리스(docs/design/cicd.md §5, release.yml·rollback.yml). 순서·판정은 release.mjs, 무거운 일은 xtask ----
  'release-gate': {
    desc: '릴리스 gate: 태그 = 버전 파일, 단조 증가, master 조상, 그 커밋의 master ci-ok 녹색(30초 간격으로 기다림). env RELEASE_MODE·RELEASE_TAG·GITHUB_SHA·GH_TOKEN',
    needs: ['cargo', 'git'],
    steps: [{ cmd: ['node', S('release.mjs'), 'gate'] }],
  },
  'site-gate': {
    desc: '홈페이지·서버만 배포 gate(site.yml): master, 나간 앱 태그 뒤 앱 소스 변경 없음, 그 커밋의 master lint·worker·worker-e2e·design-worker 녹색. env GITHUB_SHA·GITHUB_REF·GH_TOKEN',
    needs: ['git'],
    steps: [{ cmd: ['node', S('release.mjs'), 'site-gate'] }],
  },
  'site-compat': {
    desc: '나가 있는 앱의 진짜 로그인·업데이트 확인 코드(chzzk-shell)를 이 커밋의 서버(wrangler dev)에 붙여 본다: worker-e2e 전체 + E19b. 값은 모두 합성',
    needs: ['cargo', 'pnpm'],
    platforms: ['linux', 'darwin'],
    steps: [
      { cmd: ['node', S('worker-config.mjs')] },
      { cmd: ['cargo', 'test', '--locked', '-p', 'chzzk-shell', '--test', 'worker_compat', '--no-run'] },
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'worker', env: WRANGLER_ENV },
      { cmd: ['pnpm', 'check'], cwd: 'worker', env: WRANGLER_ENV },
      { cmd: ['pnpm', 'e2e'], cwd: 'worker', env: { ...WRANGLER_ENV, E2E_REAL_APP: '1' } },
    ],
  },
  'release-build': {
    desc: '릴리스 번들(임시 키, release/tauri.release.json의 updater 산출물) → collect --release → Tauri CLI·xtask 서명 형식 자체 확인',
    needs: ['cargo', 'pnpm'],
    steps: [
      // 태그 주소·모드는 release.mjs build만 읽는다: pnpm install(의존성 설치 스크립트)에는 넘기지 않는다(cicd.md 105 (가)).
      // undefined 값은 spawn이 env에서 뺀다
      { cmd: ['pnpm', 'install', '--frozen-lockfile'], cwd: 'app', env: { DIST_BASE_URL: undefined, RELEASE_MODE: undefined } },
      { cmd: ['node', S('release.mjs'), 'build'] },
    ],
  },
  'release-xtask': {
    desc: 'xtask 빌드 → target/ci/xtask-bin + sha256 출력(시크릿·환경 없는 작업. 시크릿 작업은 컴파일하지 않고 sha256을 맞춘 이 바이너리만 부른다)',
    needs: ['cargo'],
    steps: [{ cmd: ['node', S('release.mjs'), 'xtask'] }],
  },
  'release-stage': {
    desc: '받은 배포 줄(RELEASE_TRAIN)의 릴리스 산출물(target/ci/release-in)로 publish → verify를 가짜 S3에(임시 키, 시크릿·환경 없음). 리허설은 여기서 끝난다(업로드 경계)',
    steps: [{ cmd: ['node', S('release.mjs'), 'stage'] }],
  },
  'release-preflight': {
    desc: '릴리스 시크릿·변수가 모두 있는지(없으면 "릴리스 시크릿 없음: <이름들>…"으로 실패). 태그 실행 sign-publish의 첫 단계',
    steps: [{ cmd: ['node', S('release.mjs'), 'preflight'] }],
  },
  'release-publish': {
    desc: 'collect → sign → verify-sig(release/updater.pub) → sums → manifest → put(If-None-Match) → promote(latest.json CAS, 마지막)',
    steps: [{ cmd: ['node', S('release.mjs'), 'publish'] }],
  },
  'release-verify': {
    desc: 'latest.json 상태로 결정표(full|superseded|not-promoted)를 고른 뒤 다시 받아 해시·서명·스키마·버전 확인. 판정 실패면 RELEASE_PREV(없으면 releases/<v>/previous)로 rollback하고 1, 기반 시설 오류는 되돌리지 않고 2',
    steps: [{ cmd: ['node', S('release.mjs'), 'verify'] }],
  },
  'release-rollback': {
    desc: 'latest.json을 ROLLBACK_VERSION으로(그 버전 객체 확인 → CAS 교체 → 다시 확인, none이면 지운다)',
    steps: [{ cmd: ['node', S('release.mjs'), 'rollback'] }],
  },
  'release-prune': {
    desc: 'R2 보존 상한: latest가 이번 버전일 때만 releases/를 latest 이하 최신 5개 + latest의 previous로 줄인다(높은 폴더는 남김)(xtask list-keys·delete-version, 지울 목록은 release.mjs prunePlan). release.yml prune 작업(verify 뒤, 태그만)',
    steps: [{ cmd: ['node', S('release.mjs'), 'prune'] }],
  },
  'release-worker-bundle': {
    desc: '시크릿 없는 작업(release.yml worker-bundle): worker 설치·dry-run 번들 → dist/wrangler.json(원본에서 main·no_bundle만) → worker-config --dist → 배포용 wrangler(worker/deploy, --ignore-scripts) → tar·sha256 → 묶음을 풀어 자격 없이 deploy --dry-run',
    needs: ['pnpm'],
    steps: [{ cmd: ['node', S('release.mjs'), 'worker-bundle'] }],
  },
  'release-worker': {
    desc: 'Worker 배포·확인(release.yml deploy-worker, 환경 release, 태그 + vars.WORKER_DEPLOY_ENABLED): superseded 가드 → 묶음 sha256·플랫폼·설정 동일성 → 묶음의 wrangler로 secret list(필수 이름) → latest.json 다시 읽기(superseded) → deploy --no-bundle → §9.4 배포 뒤 검사(health의 build 일치·updater 200/204·음성 셋)',
    steps: [{ cmd: ['node', S('release.mjs'), 'worker'] }],
  },
  'release-selftest': {
    desc: '가짜 S3(s3-fake.mjs, SigV4 검증·조건부 쓰기·장애 주입)에 합성 산출물로 release.mjs publish·verify·rollback 진입점을 하위 프로세스로: happy path, CAS·단조 증가, 변조 → previous로 rollback(latest.json 바이트 동일), 재실행 멱등, preflight·경계(태그는 VERIFY_VIA=worker·CI_VERIFY_TOKEN), 일시·계속 5xx와 응답 잃은 CAS, superseded·not-promoted, 되돌리기·다시 올리기, 보존 상한 prune(최신 5개 + previous), 배포 뒤 검사(--check-only, 가짜 Worker worker-stub.mjs: 정상·204 틀림·200 틀림·음성 틀림·늦은 반영·5xx)와 배포 모드 가드(dry)',
    needs: ['cargo'],
    steps: [{ cmd: ['node', S('release.mjs'), 'selftest'] }],
  },
  'ratchet-log': {
    desc: 'ci/ratchet.json 모양(0은 $pending만) + 기준을 느슨하게 했으면 ci/RATCHET_LOG.md에 그 키를 적은 줄이 더해졌는지(env RATCHET_BASE)',
    steps: [{ cmd: ['node', S('ratchet.mjs'), 'lint'] }, { cmd: ['node', S('ratchet.mjs'), 'log-check'] }],
  },
};

// run.mjs가 gate 말고도 받는 하위 명령
export const COMMANDS = ['changes', 'ci-ok', 'doctor', 'drift-log-check', 'hook', 'install-hooks', 'install-rustup', 'install-tool', 'list', 'report', 'report-loop', 'report-release'];

// 훅(docs/design/cicd.md §3.2). .githooks/<이름>은 `run.mjs hook <이름> "$@"`만 exec한다(parity hook-entry).
//   always: 항상 도는 gate(순서대로). when: 바뀐 경로(pre-commit은 staged, pre-push는 push 범위 커밋이 건드린 경로)가
//   paths 중 하나에 맞을 때만 도는 gate. fastSkip: CHZZK_HOOK_FAST=1이면 when을 건너뛴다(always는 끌 수 없다).
// parity가 보는 훅·워크플로·진입점 표(빠르다)
const HOOK_FILES = [/^\.githooks\//, /^\.gitattributes$/, /^\.github\//, /^scripts\/ci\/(?:gates\.mjs|tools\.json)$/];
// pubkey gate(release.mjs checkPubkey)가 읽는 파일. release.test.mjs가 checkPubkey가 읽는 경로와 맞춘다
export const PUBKEY_FILES = [/^release\/notes\//, /^release\/updater\.pub$/, /^release\/tauri\.release\.json$/, /^app\/src-tauri\/tauri(\.[a-z0-9-]+)?\.conf\.json$/];
// release-selftest가 기대는 파일: xtask, release/ 표, release.mjs와 그 상대 import 전부, 배포 설정 원본(worker/wrangler.jsonc, tools.json의 wrangler 버전)(release.test.mjs가 import 그래프로
// 이 목록이 빠짐없는지 확인한다, 리뷰 G6), Cargo.lock(xtask 의존성)
export const RELEASE_SELFTEST_FILES = [/^xtask\//, /^release\//, /^scripts\/ci\/(release|s3-fake|bundle|smoke|version-check|gates|run|push-guard|snapshot|public-scan|worker-deploy|worker-stub|loopback-port|local-tools|proof)\.mjs$/, /^scripts\/ci\/tools\.json$/, /^worker\/wrangler\.jsonc$/, /^Cargo\.lock$/];
const VERSION_FILES = [/(^|\/)Cargo\.(toml|lock)$/, /^app\/package\.json$/, /^app\/src-tauri\/tauri\.conf\.json$/];
// design-tokens가 읽는 원천·생성물·패리티 문서·상수 파일(governance.md §2.1)
const DESIGN_TOKENS_FILES = [
  /^design\//,
  /^scripts\/design\//,
  /^app\/src\/styles\/(tokens|ui)\.css$/,
  /^worker\/src\/http\/(site-css\.generated\.ts|site\.css)$/,
  /^docs\/design\/system\/foundations\.md$/,
  /^app\/src\/lib\/timing\.ts$/,
  /^crates\/shell\/src\/consts\.rs$/,
];
export const HOOKS = {
  'pre-commit': {
    always: ['scan-staged'],
    when: [
      { gate: 'fmt', paths: [/\.rs$/] },
      { gate: 'typos', paths: [/./] },
      { gate: 'workflows', paths: [/^\.github\//, /^zizmor\.yml$/] },
      { gate: 'versions', paths: VERSION_FILES },
      { gate: 'pubkey', paths: PUBKEY_FILES },
      { gate: 'fixtures', paths: [/^testdata\//, /^scripts\/fixtures\//] },
      { gate: 'parity', paths: HOOK_FILES },
      // 디자인 gate 넷(governance.md §2.1 훅 열). 노드 스크립트뿐이라 pre-commit에 둔다. scripts/ci/**는 넣지 않는다(selftest의
      // 깨끗한 사본은 디자인 입력을 복사하지 않고 scripts/ci·ci/·release/를 스테이징한다). site.css는 Worker 생성물의 입력이다
      // design-icons의 third-party --check 입력(Cargo.lock·app/pnpm-lock.yaml·app/package.json)은 pre-push에 둔다: 깨끗한 사본이 가짜
      // Cargo.lock·app/package.json을 스테이징하므로 여기 두면 디자인 입력 없는 사본에서 design-icons가 돈다
      { gate: 'design-tokens', paths: DESIGN_TOKENS_FILES },
      { gate: 'design-lint', paths: [/^app\/src\//, /^worker\/src\/http\//, /^design\/ui\.css$/, /^scripts\/design\//] },
      { gate: 'design-copy', paths: [/^app\/src\/lib\/copy\//, /^worker\/src\/http\/copy\.ts$/, /^design\/copy\//, /^docs\/design\/system\/(content|patterns|web)\.md$/, /^help\//, /^site\//, /^scripts\/design\//] },
      { gate: 'design-icons', paths: [/^app\/src\/lib\/components\/ui\/icons\.ts$/, /^worker\/src\/http\/(icons\.generated|assets\.generated|licenses\.generated|third-party\.generated|pages)\.ts$/, /^worker\/(assets|public)\//, /^worker\/src\/http\/site-css\.generated\.ts$/, /^licenses\//, /^scripts\/design\//] },
    ],
  },
  'commit-msg': { always: ['scan-msg'], when: [] },
  'pre-push': {
    always: ['push-guard', 'scan-range'],
    fastSkip: true,
    when: [
      // worker/test/vectors/는 Rust 테스트와 worker vitest가 함께 읽는 KAT다(include_str!)
      { gate: 'rust', paths: [/^crates\//, /^xtask\//, /^release\//, /^testdata\//, /^Cargo\.(toml|lock)$/, /^rust-toolchain\.toml$/, /^\.cargo\//, /^worker\/test\/vectors\//] },
      { gate: 'release-selftest', paths: RELEASE_SELFTEST_FILES },
      { gate: 'frontend', paths: [/^app\/(?!src-tauri\/)/] },
      // pre-commit에는 넣지 않는다(무겁다). release/ 표는 W5 계약 테스트가 읽는다(worker.md §13.2). semver 벡터는 worker vitest가
      // xtask와 함께 읽는다(worker.md 구현 중 변경 14 (다), cicd.md 구현 중 변경 87). tauri.conf.json productName은 랜딩 xattr 경로의 원천이다(worker-config checkLandingAppName)
      // tools.json(wrangler 버전)·app/package.json(packageManager)은 worker-config가 대조한다
      { gate: 'worker', paths: [/^worker\//, /^help\//, /^site\//, /^scripts\/design\/(worker-gen|markdown|gen-error)\.mjs$/, /^scripts\/ci\/worker-(config|deploy)\.mjs$/, /^release\/(latest\.schema|expected-artifacts|note-dates)\.json$/, /^release\/notes\//, /^xtask\/testdata\/semver-vectors\.json$/, /^app\/src-tauri\/tauri\.conf\.json$/, /^app\/package\.json$/, /^scripts\/ci\/tools\.json$/] },
      // release.test.mjs가 worker/test/deploy-contract.mjs(배포 뒤 검사 계약 표)를 import한다
      // 스텁 테스트가 루프백 KAT(worker/test/vectors/)를 읽는다(cicd.md 111)
      // scripts/design/*.test.mjs는 토큰 원천(design/)·시스템 문서(spec-check·adr.test·pr-template.test)·근거 문서·PR 템플릿을 읽는다
      { gate: 'scripts-test', paths: [/^scripts\//, /^\.githooks\//, /^\.gitattributes$/, /^worker\/test\/deploy-contract\.mjs$/, /^worker\/test\/vectors\//, /^design\//, /^docs\/design\/system\//, /^docs\/research\/design-system\.md$/, /^\.github\/PULL_REQUEST_TEMPLATE\.md$/] },
      { gate: 'deny', paths: [/^Cargo\.lock$/, /^deny\.toml$/, /(^|\/)Cargo\.toml$/] },
      // 코어 API 변경이 fuzz target을 깨뜨린다(crates/core)
      { gate: 'fuzz-lock', paths: [/^Cargo\.lock$/, /(^|\/)Cargo\.toml$/, /^fuzz\//, /^crates\/core\//] },
      // 앱 오픈소스 고지 지문(third-party --check)이 lock·런타임 의존성과 맞는지(사이트 개편 4회차). 나머지 design-icons 입력은 pre-commit이 본다
      // light: 몇 초라 CHZZK_HOOK_FAST=1에서도 돈다. 빠른 push로 건너뛰어 CI에서 떨어지곤 했다(2027-01-02 회고)
      { gate: 'design-icons', light: true, paths: [/^Cargo\.lock$/, /^app\/pnpm-lock\.yaml$/, /^app\/package\.json$/] },
    ],
  },
};

// 훅에서만 도는 gate와, CI에서 같은 위험을 보는 gate들(parity: 훅 gate ⊂ ci.yml gate ∪ 이 표의 짝, 짝은 모두 ci.yml에 있어야 한다).
//   scan-staged: 인덱스 대신 CI는 체크아웃한 트리(scan)를 본다.
//   scan-msg: 누출은 공개 이력 전체의 메시지(scan-history), 제목 형식은 저장된 첫 줄(subjects).
//   scan-range: 공개 이력 전체(scan-history)가 blob·경로·메시지·작성자를 본다.
//   push-guard: 비공개에만 있는 커밋의 지문(public-denylist.txt의 commit:)을 scan-history가 공개 이력의 모든 커밋과
//   맞춘다(CI의 새 클론에는 비공개 ref가 없다). 가드 로직 자체는 scripts-test(push-guard.test.mjs)가 ubuntu·windows에서 본다.
export const HOOK_ONLY = {
  'scan-staged': ['scan'],
  'scan-msg': ['scan-history', 'subjects'],
  'scan-range': ['scan-history'],
  'push-guard': ['scan-history'],
};

// 어느 영역도 켜지 않는 문서 경로. 정규식은 run.mjs classify(AREA_SKIP)가, glob은 PR 경로 필터가 있는 워크플로
// (nightly.yml pull_request paths-ignore, parity pr-paths)가 쓴다. 둘이 같은 경로를 고르는지는 run.test.mjs가 본다.
export const NON_CODE = [/^docs\//, /^[^/]+\.md$/, /^\.claude\//, /^LICENSE(\.[^/]*)?$/];
export const NON_CODE_GLOBS = ['docs/**', '*.md', '.claude/**', 'LICENSE', 'LICENSE.*'];

// 영역과 무관하게 늘 도는 lint·scripts-windows만 읽는 경로: 문서, scripts-test만 실행하는 테스트 파일(무거운 작업은 import·실행하지
// 않는다, scope.test.mjs), 작업할 때 사람이 부르는 도구(scripts/dev/, 시험은 scripts-test가 돈다. 구현 중 변경 152). fuzz/는 여기 없다: 루트 워크스페이스 밖이어도 app 영역 supply의 `cargo machete`가 디렉터리를 훑어
// fuzz/Cargo.toml과 target 소스를 본다(scope.test.mjs WALKERS)
const LINT_ONLY = [...NON_CODE, /^scripts\/.+\.test\.mjs$/, /^scripts\/dev\//];

// PR 영역(docs/design/cicd.md 구현 중 변경 110). 영역마다 "그 영역의 작업이 읽지 않는 경로"만 적는다. 바뀐 파일이 하나라도 그 목록
// 밖이면 그 영역은 true다. 두 영역이 함께 읽는 파일(scripts/ci 공통·tools.json·ci/ratchet.json·release/·.github/ 등)과 모르는 경로는
// 어느 목록에도 없어 둘 다 켠다: 항목이 빠지면 더 돌 뿐이다. 좁히는 근거는 scope.test.mjs가 import·읽기 그래프와 훅 표로 확인한다.
// 디자인 원천·검사기(design/, scripts/design/)의 규칙 gate(design-tokens·design-lint·design-copy·design-icons)는 늘 도는 lint가 본다.
// 아래 두 영역에서는 그 영역 작업이 실제로 읽는 것만 남기고 뺀다(cicd.md 구현 중 변경 133, 닫힘은 scope.test.mjs가 확인한다)
const APP_SKIP = [
  ...LINT_ONLY, /^worker\/(?!wrangler\.jsonc$|test\/vectors\/|src\/core\/app-link\.ts$)/, /^scripts\/ci\/worker-config\.mjs$/, /^app\/src-tauri\/windows\/(?!nsis-cui\/|installer\.nsi$|installer-ui\.nsh$)/, /^site\//,
  // Rust 골든이 design/format·design/naming을, 웹 E2E 가짜 백엔드가 design/naming을 읽는다. design-shots는 shots.mjs만 부른다
  /^design\/(?!format\/|naming\/)/, /^scripts\/design\/(?!shots\.mjs$)/,
];
export const AREA_SKIP = {
  // 데스크톱 앱(crates·app·xtask·번들·release-selftest). worker/에서는 release-selftest가 wrangler.jsonc를, Rust 테스트가 공유 벡터
  // (worker/test/vectors/, 예: loopback-vectors.json을 crates/shell이 include_str!로 읽는다)를 읽는다(scope.test.mjs (G))
  // app/src-tauri/windows/(NSIS 템플릿·훅)는 Windows 설치기 번들만 읽는다. 그 작업은 installer 영역이 켠다(아래 AREA_ONLY).
  // src/core/app-link.ts는 앱 여는 주소의 스킴이라 deep_link.rs 시험이 읽는다(scope.test.mjs (G))
  // 플러그인 소스 nsis-cui/는 tauri-clippy 작업의 nsis-plugin gate가 읽으므로 app 영역에 남긴다. 그 테스트가 템플릿 installer.nsi·
  // installer-ui.nsh를 읽어 표가 같은지 보므로 두 파일도 app 영역을 켠다(scope.test.mjs (G))
  // site/(웹 문서·정책 마크다운 원천, ADR-0039)는 Worker 생성기만 읽는다
  // help/*.md(도움말 본문)는 사이트 원천이다. 앱에서는 vitest(errors.test.ts)만 제목을 대조하므로 frontend 영역만 켠다. help/ids.json은
  // Rust 테스트도 읽어 app도 켠다
  app: [...APP_SKIP, /^help\/.+\.md$/],
  frontend: APP_SKIP,
  // Worker(worker·worker-e2e). semver 벡터는 worker vitest가, packageManager·productName은 worker-config가 함께 읽는다
  worker: [...LINT_ONLY, /^fuzz\//, /^crates\//, /^testdata\//, /^\.cargo\//, /^(Cargo\.(toml|lock)|rust-toolchain\.toml|deny\.toml)$/,
    /^xtask\/(?!testdata\/semver-vectors\.json$)/, /^app\/(?!package\.json$|src-tauri\/tauri\.conf\.json$|src\/lib\/licenses\.ts$)/,
    // worker-gen.mjs가 끌어오는 것(icons·copy·allow·markdown·gen-error)과 shots.mjs만 남긴다. 릴리스 노트는 홈페이지 릴리스 노트의 원천이라 빼지 않는다
    /^design\//, /^scripts\/design\/(app-ico|check-tokens|contrast|css|icons-blur|lint|spec-check|stem|third-party|tokens)\.mjs$/, /^scripts\/design\/allow\.json$/,
    /^scripts\/ci\/(e2e-native|nsis-plugin)\.mjs$/],
};
// 켜는 경로를 적는 영역(cicd.md 구현 중 변경 127). AREA_SKIP과 반대로 목록의 경로가 하나라도 바뀌어야 켜진다. PR에서만 의미가 있다:
// push·dispatch(목록 없음)는 다른 영역처럼 늘 켠다. 이 영역의 작업은 PR에서 그 경로를 먼저 확인하려고 더 도는 것이라, 목록에 빠진
// 경로가 있어도 검사가 지금보다 줄지 않는다(그 작업은 원래 master에서만 돌았고 master에서는 늘 돈다).
//   installer: Windows 설치기(NSIS) 번들·설치 스모크(bundle-windows). 설치기 템플릿·훅(템플릿 둘은 app도 켠다, 구현 중 변경 128), 번들 설정(공통·Windows·릴리스), 아이콘,
//   산출물 표, 그 작업의 정의(ci.yml)와 진입·실행 스크립트(run·gates·release(release-build)·bundle·smoke). 작업 정의를 바꾸는 CI PR도
//   Windows 번들을 한 번 돌려 본다(그러지 않으면 작업이 처음 도는 곳이 master다)
export const AREA_ONLY = {
  installer: [/^app\/src-tauri\/windows\//, /^app\/src-tauri\/tauri(\.windows)?\.conf\.json$/, /^app\/src-tauri\/icons\//,
    /^release\/(tauri\.release|expected-artifacts)\.json$/, /^\.github\/workflows\/ci\.yml$/, /^scripts\/ci\/(run|gates|release|bundle|smoke|nsis-plugin)\.mjs$/],
};
// 건너뛰는 경로로 정하는 영역(오라클 scope.test.mjs가 읽기 그래프로 확인하는 쪽)
export const SKIP_AREAS = Object.keys(AREA_SKIP);
export const AREAS = [...SKIP_AREAS, ...Object.keys(AREA_ONLY)];

// PR에서 그 영역이 바뀌지 않았으면 건너뛰는 작업(ci.yml 작업 id → 영역). ci-ok는 그 영역 출력이 'false'일 때만 이 작업의 skipped를
// 허용한다. 영역 안의 키 순서가 그 영역 guard 절의 작업 순서다(절 순서는 AREAS, parity ciOkGuard).
export const CODE_GATED_JOBS = {
  supply: 'app', rust: 'app', frontend: 'frontend', worker: 'worker', 'tauri-clippy': 'app',
  tauri: 'app', coverage: 'app', 'bundle-linux': 'app', 'smoke-install-linux': 'app', 'bundle-windows': 'installer',
};

// pull_request에서는 돌지 않는 작업(ci.yml 작업 id, `if: github.event_name != 'pull_request'`). push(master)·dispatch에서
// 돈다. ci-ok는 pull_request에서만 이 작업들의 skipped를 허용한다. Linux 릴리스 번들·설치 스모크는 PR에서도 돈다(CODE_GATED_JOBS,
// 리뷰 G6: 릴리스 빌드를 깨는 PR이 녹색으로 머지되지 않게). macOS는 push master에서만, Windows(bundle-windows)는 installer 영역 PR에서도 돈다.
// 지금은 없다: macOS 번들은 관찰 작업으로 옮겼다(아래 OBSERVED_JOBS, cicd.md 구현 중 변경 143).
export const MASTER_ONLY_JOBS = [];

// D14 관찰 중인 작업(docs/design/cicd.md §1 D14, 구현 중 변경 36). 결정적이라고 설계했어도 러너 환경 요인은 실측으로만
// 드러나므로 2주 동안 ci-ok에 넣지 않고 지켜본다. 값은 작업 if 종류: 영역 이름(`areaIf`) 또는 'master'(`MASTER_IF`)다.
//   - ci-ok의 needs·guard·decideCiOk에 없다(빨개져도 머지를 막지 않는다).
//   - report의 needs에 있다: master에서 실패하면 ci-ok가 녹색이어도 master-failure 이슈를 연다(issue.mjs masterStatus).
//   - 관찰 시작은 첫 녹색 실행, 편입 예정일은 그 14일 뒤다(ROADMAP Phase 4). 편입은 여기서 빼고 CODE_GATED_JOBS에 같은 영역으로 옮기고(또는
//     MASTER_ONLY_JOBS로 옮긴 뒤) ci.yml ci-ok needs·guard를 고치는 한 변경이다(parity가 둘을 맞춘다).
//   - e2e-native도 'app'이다(리뷰 G4): master에서만 돌면 편입한 뒤에도 PR이 네이티브 E2E를 깨고 녹색으로 머지된다.
//   - e2e-native-windows(구현 중 변경 79, 사용자 결정 2026-10-06)는 Linux와 따로 관찰·편입한다(작업 id가 달라 하나씩 옮긴다).
//   - worker-e2e(cicd.md 구현 중 변경 100)는 W7 머지 뒤 첫 master 녹색 실행부터 14일 관찰한다.
//   - design-shots(docs/design/system/governance.md §2.7·§12-12)는 디자인 단계 (b) 머지 뒤 첫 master 녹색 실행부터 14일 관찰한다.
//     기준선이 생기기 전 첫 실행은 실패하는 것이 정상이다(artifact를 shots.mjs --accept로 받아 커밋한다).
//   - design-worker(governance.md §2.6b)는 디자인 단계 (e)(첫 기준선 커밋) 머지 뒤 첫 master 녹색 실행부터 14일 관찰한다.
//     기준선은 design-worker-actual을 `shots.mjs --accept <run id> --target worker`로 받는다.
//   - macos·bundle(cicd.md 구현 중 변경 143, 사용자 결정 2026-12-29)은 관찰이 아니라 분리다: GitHub의 Apple 칩 러너가 모자라 시작도 못 하고
//     취소되는 일이 잦아 병합과 Windows·Linux 배포를 막지 않게 뺐다. 편입 예정일이 없다. 맥 배포는 release.yml build-mac이 같은
//     검사를 통과해야만 나간다.
export const OBSERVED_JOBS = { 'e2e-web': 'app', 'e2e-native': 'app', 'e2e-native-windows': 'app', 'worker-e2e': 'worker', 'design-shots': 'app', 'design-worker': 'worker', macos: 'app', bundle: 'master' };
