// node --test scripts/ci/worker-config.test.mjs
// 저장소 worker/ 그대로는 통과하고, 씨앗(불변식 하나를 깬 사본)은 실패해야 한다. 사본은 이름을 정한 파일과 src/·test/·scripts/만
// 복사한다(worker/의 실제 비밀값 파일은 건드리지 않는다).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

import { ROOT } from './gates.mjs';
import {
  allowedBuilds,
  checkCorePurity,
  checkCrashSources,
  CRASH_HANDLER_FILE,
  CRASH_RPC_FILE,
  CRASH_PURE_FILES,
  checkStorePurity,
  checkDeployPackage,
  checkDevVarsExample,
  checkOutbound,
  checkReleaseSources,
  DELETE_ALLOWLIST,
  DEV_VARS_READERS,
  checkDist,
  checkHtmlSources,
  checkLandingAppName,
  LANDING_APP_NAME_FILES,
  checkPackage,
  checkRawAllowlist,
  checkSources,
  checkE2eSources,
  E2E_FILES,
  checkVitestConfig,
  checkWorker,
  checkSentinel,
  checkWrangler,
  decodeUnicodeEscapes,
  configKeys,
  DEPLOY_MAIN,
  DEPLOY_PKG_NAME,
  deployConfig,
  EXPECTED_SCRIPTS,
  lockedVersions,
  main,
  OUTBOUND_ALLOWLIST,
  parseJsonc,
  plantSentinel,
  R2_ALLOWLIST,
  RELEASE_FILES,
  RAW_ALLOWLIST,
  scriptCommands,
  SENTINEL_TEXT,
  stripJsComments,
  stripJsonc,
  checkGeneratedCss,
  checkGeneratedAssets,
  checkGeneratedDocs,
  checkGeneratedHelp,
  checkGeneratedLegal,
  checkGeneratedLicenses,
  checkGeneratedThirdParty,
  GENERATED_ASSETS_FILE,
  GENERATED_CSS_FILE,
  GENERATED_DOCS_FILE,
  GENERATED_HELP_FILE,
  GENERATED_LEGAL_FILE,
  GENERATED_MODULES,
  GENERATED_LICENSES_FILE,
  GENERATED_THIRD_PARTY_FILE,
} from './worker-config.mjs';

const W = join(ROOT, 'worker');
const read = (rel) => readFileSync(join(W, rel), 'utf8');
const WRANGLER = parseJsonc(read('wrangler.jsonc'));
const PKG = JSON.parse(read('package.json'));
const EXAMPLE = read('.dev.vars.example');
const KEYS = configKeys(read('src/config.ts'));
const VITEST = read('vitest.config.ts');
const TOOLS_WRANGLER = JSON.parse(readFileSync(join(ROOT, 'scripts/ci/tools.json'), 'utf8')).tools.wrangler.version;
const PM = JSON.parse(readFileSync(join(ROOT, 'app/package.json'), 'utf8')).packageManager;

const tmp = mkdtempSync(join(tmpdir(), 'worker-config-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

// 저장소 사본(이름을 정한 파일만). files로 덮어쓰고 null이면 지운다
let seq = 0;
function copy(files = {}) {
  const d = join(tmp, `r${seq++}`);
  const w = join(d, 'worker');
  mkdirSync(w, { recursive: true });
  for (const f of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'wrangler.jsonc', 'tsconfig.json', 'vitest.config.ts', '.dev.vars.example']) {
    cpSync(join(W, f), join(w, f));
  }
  for (const dir of ['src', 'test', 'scripts']) cpSync(join(W, dir), join(w, dir), { recursive: true });
  mkdirSync(join(w, 'deploy'), { recursive: true });
  for (const f of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']) cpSync(join(W, 'deploy', f), join(w, 'deploy', f));
  mkdirSync(join(d, 'scripts/ci'), { recursive: true });
  cpSync(join(ROOT, 'scripts/ci/tools.json'), join(d, 'scripts/ci/tools.json'));
  mkdirSync(join(d, 'app'), { recursive: true });
  cpSync(join(ROOT, 'app/package.json'), join(d, 'app/package.json'));
  mkdirSync(join(d, 'app/src-tauri'), { recursive: true });
  cpSync(join(ROOT, 'app/src-tauri/tauri.conf.json'), join(d, 'app/src-tauri/tauri.conf.json'));
  for (const file of LANDING_APP_NAME_FILES) {
    mkdirSync(dirname(join(d, file)), { recursive: true });
    cpSync(join(ROOT, file), join(d, file));
  }
  for (const [rel, text] of Object.entries(files)) {
    const p = join(d, rel);
    if (text === null) rmSync(p, { force: true });
    else {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, text);
    }
  }
  return d;
}
const withWrangler = (patch) => JSON.stringify({ ...WRANGLER, ...patch }, null, 2);

test('저장소 worker/는 위반이 없다', () => {
  assert.deepEqual(checkWorker(ROOT), []);
});

test('사본도 위반이 없다(씨앗의 기준선)', () => {
  assert.deepEqual(checkWorker(copy()), []);
});

test('JSONC: 문자열 안의 // 는 남기고 주석·끝 쉼표를 지운다', () => {
  const text = '{\n  // 주석\n  "u": "https://a.example.test/x", /* 블록 */\n  "a": [1, 2,], // 끝\n}\n';
  assert.deepEqual(JSON.parse(stripJsonc(text)), { u: 'https://a.example.test/x', a: [1, 2] });
  assert.deepEqual(JSON.parse(stripJsonc('{"s": "a\\"//b", "t": 1 /* x */}')), { s: 'a"//b', t: 1 });
});

test('씨앗: wrangler.jsonc에 account_id를 넣으면 실패(gate 진입점으로)', () => {
  const d = copy({ 'worker/wrangler.jsonc': read('wrangler.jsonc').replace('"name": "vod-clip-downloader",', '"name": "vod-clip-downloader",\n  "account_id": "0123",') });
  assert.notDeepEqual(checkWorker(d), []);
  assert.ok(checkWorker(d).some((e) => e.includes('account_id')));
  // 진입점(run.mjs가 부르는 것과 같은 main)도 1
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal(main(['--root', d]), 1);
    assert.equal(main(['--root', copy()]), 0);
  } finally {
    console.error = err;
  }
});

test('씨앗: wrangler.jsonc 불변식', () => {
  const seeds = [
    ['중첩 account_id', { r2_buckets: [{ binding: 'DIST', bucket_name: 'chzzk-downloader-dist', account_id: 'x' }] }],
    ['routes', { routes: [{ pattern: 'x.example.test/*' }] }],
    ['route', { route: 'x.example.test/*' }],
    ['zone_id', { zone_id: 'z' }],
    ['custom_domain', { observability: { enabled: true, logs: { invocation_logs: false }, custom_domain: true } }],
    ['레거시 migrations', { migrations: [{ tag: 'v1', new_sqlite_classes: ['AuthStore'] }] }],
    ['env 절', { env: { staging: {} } }],
    ['workers_dev false', { workers_dev: false }],
    ['preview_urls 없음', { preview_urls: undefined }],
    ['send_metrics true', { send_metrics: true }],
    ['DO 클래스 이름 바뀜', { exports: { Store: { type: 'durable-object', storage: 'sqlite' } } }],
    ['DO 바인딩 이름 바뀜', { durable_objects: { bindings: [{ name: 'STORE', class_name: 'AuthStore' }] } }],
    ['DO 저장소가 sqlite 아님', { exports: { AuthStore: { type: 'durable-object', storage: 'kv' } } }],
    ['R2 바인딩 둘', { r2_buckets: [{ binding: 'DIST', bucket_name: 'chzzk-downloader-dist' }, { binding: 'X', bucket_name: 'x' }] }],
    ['vars에 PUBLIC_ORIGIN', { vars: { ...WRANGLER.vars, PUBLIC_ORIGIN: 'http://localhost:8787' } }],
    ['vars에 START_RATE_10M', { vars: { ...WRANGLER.vars, START_RATE_10M: '1000' } }],
    ['vars에 BUILD_ID', { vars: { ...WRANGLER.vars, BUILD_ID: 'dev' } }],
    ['vars에 CHZZK_REDIRECT_URI', { vars: { ...WRANGLER.vars, CHZZK_REDIRECT_URI: 'http://localhost:8787/auth/callback' } }],
    ['vars에 비밀처럼 보이는 키', { vars: { ...WRANGLER.vars, CHZZK_CLIENT_SECRET: 'x' } }],
    ['vars 치지직 주소가 가짜', { vars: { ...WRANGLER.vars, CHZZK_API_BASE: 'http://127.0.0.1:8788' } }],
    ['invocation 로그 켬', { observability: { enabled: true, logs: { invocation_logs: true } } }],
    ['invocation 로그 키 없음', { observability: { enabled: true } }],
    ['모르는 최상위 키', { kv_namespaces: [] }],
    ['main 바뀜', { main: 'src/other.ts' }],
    ['assets 없음', { assets: undefined }],
    ['assets 폴더가 저장소 루트', { assets: { directory: '..', binding: 'ASSETS' } }],
    ['정적 자산 바인딩 없음', { assets: { directory: './public' } }],
    ['정적 자산 앞에 Worker', { assets: { directory: './public', binding: 'ASSETS', run_worker_first: true } }],
  ];
  for (const [name, patch] of seeds) {
    const cfg = JSON.parse(JSON.stringify({ ...WRANGLER, ...patch }));
    assert.notDeepEqual(checkWrangler(cfg), [], name);
  }
  assert.deepEqual(checkWrangler(WRANGLER), []);
  // 사본 경로로도 같은 판정
  assert.notDeepEqual(checkWorker(copy({ 'worker/wrangler.jsonc': withWrangler({ routes: ['x'] }) })), []);
  // CHZZK_REDIRECT_URI는 dev 전용이라 메시지에 그렇게 적는다
  const redirect = checkWrangler({ ...WRANGLER, vars: { ...WRANGLER.vars, CHZZK_REDIRECT_URI: 'http://localhost:8787/auth/callback' } });
  assert.ok(redirect.some((e) => e.includes('CHZZK_REDIRECT_URI') && e.includes('dev 전용')), JSON.stringify(redirect));
});

test('씨앗: package.json', () => {
  const opts = { wrangler: TOOLS_WRANGLER, packageManager: PM };
  assert.deepEqual(checkPackage(PKG, opts), []);
  assert.deepEqual(PKG.scripts, { ...PKG.scripts, ...EXPECTED_SCRIPTS });
  const s = (scripts) => ({ ...PKG, scripts: { ...PKG.scripts, ...scripts } });
  const seeds = [
    ['런타임 의존성', { ...PKG, dependencies: { hono: '4.0.0' } }],
    ['범위 버전', { ...PKG, devDependencies: { ...PKG.devDependencies, vitest: '^4.1.11' } }],
    ['wrangler ≠ tools.json', { ...PKG, devDependencies: { ...PKG.devDependencies, wrangler: '4.146.0' } }],
    ['packageManager 다름', { ...PKG, packageManager: 'pnpm@11.0.0' }],
    ['dev에 --env-file 없음', s({ dev: 'wrangler dev --config wrangler.jsonc --port 8787' })],
    ['dev 포트 8788', s({ dev: 'wrangler dev --config wrangler.jsonc --port 8788 --env-file .dev.vars.example' })],
    ['dev가 실제 비밀값 파일', s({ dev: 'wrangler dev --config wrangler.jsonc --port 8787 --env-file .dev.vars' })],
    ['dev에 --config 없음', s({ dev: 'wrangler dev --port 8787 --env-file .dev.vars.example' })],
    ['dev:real에 --env-file 없음', s({ 'dev:real': 'wrangler dev --config wrangler.jsonc --port 8787 --var PUBLIC_ORIGIN:http://localhost:8787' })],
    ['check의 types에 --env-file 없음', s({ check: 'wrangler types worker-env.d.ts --config wrangler.jsonc --include-runtime=false && tsc --noEmit' })],
    ['check의 types가 기본 출력 경로', s({ check: 'wrangler types --config wrangler.jsonc --include-runtime=false --env-file .dev.vars.example && tsc --noEmit' })],
    ['build에 metafile 없음', s({ build: 'wrangler deploy --dry-run --config wrangler.jsonc --outdir dist' })],
    ['build에 --config 없음', s({ build: 'wrangler deploy --dry-run --outdir dist --metafile' })],
    ['test가 다른 설정', s({ test: 'vitest run --config other.config.ts' })],
    ['알려진 스크립트 빠짐', { ...PKG, scripts: { ...PKG.scripts, dev: undefined } }],
    ['e2e 스크립트가 다름', s({ e2e: 'node scripts/other.mjs' })],
    ['e2e 스크립트 빠짐', { ...PKG, scripts: { ...PKG.scripts, e2e: undefined } }],
  ];
  for (const [name, pkg] of seeds) assert.notDeepEqual(checkPackage(pkg, opts), [], name);
  // design-worker의 Playwright: worker = tools.json = app(governance §2.6b). 옵션이 없으면(옛 호출) 보지 않는다
  const pw = PKG.devDependencies['@playwright/test'];
  assert.ok(pw, 'worker/package.json에 @playwright/test가 있다');
  const pwOpts = { ...opts, playwright: pw, appPlaywright: pw };
  assert.deepEqual(checkPackage(PKG, pwOpts), []);
  assert.notDeepEqual(checkPackage(PKG, { ...pwOpts, playwright: '0.0.1' }), [], 'worker ≠ tools.json');
  assert.notDeepEqual(checkPackage(PKG, { ...pwOpts, appPlaywright: '0.0.1' }), [], 'app ≠ tools.json');
  assert.notDeepEqual(checkPackage({ ...PKG, devDependencies: { ...PKG.devDependencies, '@playwright/test': undefined } }, pwOpts), [], 'worker에 없음');
  // 알려진 스크립트 밖의 스크립트(W7 도구 등)에도 일반 규칙이 걸린다. 각 씨앗의 사유 글자까지 본다(글자 고정 규칙에 가려지지 않게)
  const extra = [
    ['wrangler dev에 --env-file 없음', 'node x.mjs && wrangler dev --config wrangler.jsonc --port 8787', '--env-file이 없다'],
    ['실제 비밀값 파일을 --env-file로', 'wrangler dev --config wrangler.jsonc --port 8787 --env-file .dev.vars', '실제 비밀값 파일'],
    ['실제 비밀값 파일을 cat', 'cat .dev.vars', '실제 비밀값 파일'],
    ['실제 비밀값 파일을 node -e', `node -e "require('fs').readFileSync('.dev.vars')"`, '실제 비밀값 파일'],
    ['--env-file=값 형태', 'wrangler dev --config wrangler.jsonc --port 8787 --env-file .dev.vars.example --env-file=.dev.vars', '실제 비밀값 파일'],
    ['--env-file 뒤 위치 인자가 env 파일로', 'wrangler types --config wrangler.jsonc --env-file .dev.vars.example worker-env.d.ts', '--env-file은'],
    ['경로를 붙인 wrangler', 'node_modules/.bin/wrangler dev --port 8787', '--env-file이 없다'],
    ['npx wrangler@버전', 'npx wrangler@4.147.0 dev --port 8787', '--env-file이 없다'],
    ['wrangler.js 직접', 'node node_modules/wrangler/bin/wrangler.js dev --config wrangler.jsonc --port 8787', '--env-file이 없다'],
    ['wrangler --config가 다른 파일', 'wrangler dev --config wrangler.json --port 8787 --env-file .dev.vars.example', '--config wrangler.jsonc'],
    ['wrangler --config=다른 파일', 'wrangler deploy --dry-run --config=wrangler.toml', '--config wrangler.jsonc'],
    ['wrangler -c 둘', 'wrangler deploy --dry-run -c wrangler.jsonc -c wrangler.json', '--config wrangler.jsonc'],
    ['플래그 뒤 부명령도 본다', 'wrangler --config wrangler.jsonc dev --port 8787', '--env-file이 없다'],
    ['wrangler --env', 'wrangler dev --config wrangler.jsonc --env staging --port 8787 --env-file .dev.vars.example', '--env를'],
    ['dry-run 없는 deploy', 'wrangler deploy --config wrangler.jsonc', '--dry-run'],
    ['wrangler login', 'wrangler login', '스크립트로 두지 않는다'],
    ['wrangler secret', 'wrangler secret put X --config wrangler.jsonc', '스크립트로 두지 않는다'],
    ['wrangler tail', 'wrangler tail --config wrangler.jsonc', '스크립트로 두지 않는다'],
    ['dev:real을 pnpm으로', 'pnpm dev:real', '다른 스크립트에서 부르지 않는다'],
    ['dev:real을 npm run으로', 'node x.mjs && npm run dev:real', '다른 스크립트에서 부르지 않는다'],
    ['vitest --config', 'vitest run --config other.config.ts', '--config·--root'],
    ['vitest -c=', 'pnpm exec vitest run -c=other.config.ts', '--config·--root'],
    ['vitest --root', 'node_modules/.bin/vitest run --root ../x', '--config·--root'],
  ];
  for (const [name, cmd, why] of extra) {
    const errs = checkPackage(s({ extra: cmd }), opts);
    assert.ok(errs.some((e) => e.startsWith('scripts.extra') && e.includes(why)), `${name}: ${JSON.stringify(errs)}`);
  }
  // 알려진 dev:real만 실제 비밀값 파일을 쓴다(그 자체는 통과)
  assert.deepEqual(checkPackage(s({ extra: 'wrangler dev --config wrangler.jsonc --port 8787 --env-file .dev.vars.example' }), opts), []);
  // 토큰화: 구분자·따옴표·--flag=값
  assert.deepEqual(scriptCommands(`a&&"wrangler" dev --port=8787; b | c`), [['a'], ['wrangler', 'dev', '--port', '8787'], ['b'], ['c']]);
});

test('씨앗: pnpm-workspace.yaml allowBuilds', () => {
  const ws = read('pnpm-workspace.yaml');
  assert.deepEqual(allowedBuilds(ws), ['esbuild', 'workerd']);
  assert.deepEqual(checkWorker(copy({ 'worker/pnpm-workspace.yaml': ws + '  sharp: true\n' })).length > 0, true);
  assert.deepEqual(checkWorker(copy({ 'worker/pnpm-workspace.yaml': ws.replace('  workerd: true\n', '') })).length > 0, true);
  assert.deepEqual(checkWorker(copy({ 'worker/pnpm-workspace.yaml': ws + 'dangerouslyAllowAllBuilds: true\n' })).length > 0, true);
});

test('씨앗: deploy/pnpm-workspace.yaml은 overrides만 둔다(없어도 된다)', () => {
  const f = 'worker/deploy/pnpm-workspace.yaml';
  const ws = read('deploy/pnpm-workspace.yaml');
  assert.deepEqual(checkWorker(copy({ [f]: ws })), []);
  assert.deepEqual(checkWorker(copy({ [f]: null })), []);
  for (const bad of [ws + 'allowBuilds:\n  sharp: true\n', ws + 'dangerouslyAllowAllBuilds: true\n', '']) {
    assert.match(checkWorker(copy({ [f]: bad })).join('\n'), /최상위 키는 overrides 하나만/);
  }
});

test('씨앗: macOS 설치 명령(도움말·설치 문서 원천)의 xattr 경로는 tauri.conf.json productName과 같다(없으면 실패)', () => {
  const confText = readFileSync(join(ROOT, 'app/src-tauri/tauri.conf.json'), 'utf8');
  const conf = JSON.parse(confText);
  const help = readFileSync(join(ROOT, 'help/install-mac.md'), 'utf8');
  for (const file of LANDING_APP_NAME_FILES) assert.deepEqual(checkLandingAppName(readFileSync(join(ROOT, file), 'utf8'), confText, file), [], file);
  // 앱 이름이 바뀌면 원천마다 걸린다(gate 진입점으로)
  const renamed = checkWorker(copy({ 'app/src-tauri/tauri.conf.json': JSON.stringify({ ...conf, productName: '다른 이름' }) }));
  assert.equal(renamed.length, LANDING_APP_NAME_FILES.length, renamed.join('\n'));
  for (const file of LANDING_APP_NAME_FILES) assert.ok(renamed.some((e) => e.startsWith(file) && e.includes('xattr')), file);
  // 원천 경로가 틀리면 걸린다
  const wrong = checkWorker(copy({ 'help/install-mac.md': help.replace('/Applications/', '/Applications/X') }));
  assert.equal(wrong.length, 1, wrong.join('\n'));
  // tauri.conf.json·원천이 없으면 조용히 통과하지 않는다
  assert.match(checkWorker(copy({ 'app/src-tauri/tauri.conf.json': null })).join('\n'), /tauri\.conf\.json: 없다/);
  assert.match(checkWorker(copy({ 'site/docs/install.md': null })).join('\n'), /site\/docs\/install\.md: 없다/);
  // 모양: 줄이 없음, JSON 깨짐, productName 없음, 셸 특수 글자
  assert.match(checkLandingAppName(help.replace(/^.*xattr -dr.*$/m, ''), confText).join(''), /찾지 못했다/);
  assert.match(checkLandingAppName(help, '{').join(''), /JSON 해석 실패/);
  assert.match(checkLandingAppName(help, '{}').join(''), /productName이 없다/);
  for (const bad of ['a"b', 'a$b', 'a`b', 'a\\b', 'a!b']) assert.equal(checkLandingAppName(help, JSON.stringify({ productName: bad })).length, 1, bad);
});

test('씨앗: .dev.vars.example', () => {
  assert.deepEqual(checkDevVarsExample(EXAMPLE, KEYS), []);
  const seeds = [
    ['키 빠짐', EXAMPLE.replace(/^BUILD_ID=.*\n/m, '')],
    ['코드가 안 읽는 키', EXAMPLE + 'EXTRA_KEY=dev-x\n'],
    ['실제 같은 secret', EXAMPLE.replace('CHZZK_CLIENT_SECRET=dev-client-placeholder', 'CHZZK_CLIENT_SECRET=Zx9realLooking')],
    ['운영 출처', EXAMPLE.replace('PUBLIC_ORIGIN=http://localhost:8787', 'PUBLIC_ORIGIN=https://dist.example.test')],
    ['포트 다름', EXAMPLE.replace('PUBLIC_ORIGIN=http://localhost:8787', 'PUBLIC_ORIGIN=http://localhost:8788')],
    ['치지직 주소가 운영', EXAMPLE.replace('CHZZK_API_BASE=http://127.0.0.1:8788', 'CHZZK_API_BASE=https://openapi.chzzk.naver.com')],
    ['합성이 아닌 채널 ID', EXAMPLE.replace(/^ADMIN_CHANNEL_IDS=.*$/m, `ADMIN_CHANNEL_IDS=${'e5'.padStart(32, '0')}`)],
    ['따옴표 값', EXAMPLE.replace('BUILD_ID=dev', 'BUILD_ID="dev"')],
    ['키 중복', EXAMPLE + 'BUILD_ID=dev\n'],
    ['CHZZK_REDIRECT_URI 키 빠짐', EXAMPLE.replace(/^CHZZK_REDIRECT_URI=.*\n/m, '')],
    ['CHZZK_REDIRECT_URI 끝 슬래시', EXAMPLE.replace('/auth/callback', '/auth/callback/')],
    ['CHZZK_REDIRECT_URI 127.0.0.1', EXAMPLE.replace('CHZZK_REDIRECT_URI=http://localhost:', 'CHZZK_REDIRECT_URI=http://127.0.0.1:')],
    ['CHZZK_REDIRECT_URI 포트 8788', EXAMPLE.replace('CHZZK_REDIRECT_URI=http://localhost:8787', 'CHZZK_REDIRECT_URI=http://localhost:8788')],
  ];
  for (const [name, text] of seeds) assert.notDeepEqual(checkDevVarsExample(text, KEYS), [], name);
  assert.ok(checkWorker(copy({ 'worker/.dev.vars.example': null })).some((e) => e.includes('.dev.vars.example: 없다')));
});

test('씨앗: vitest.config.ts가 environment example을 잃음', () => {
  assert.deepEqual(checkVitestConfig(VITEST), []);
  const noEnv = VITEST.replace(/,\s*environment:\s*"example"/, '');
  assert.notEqual(noEnv, VITEST);
  const seeds = [
    ['environment undefined', VITEST.replace(/environment:\s*"example"/, 'environment: undefined')],
    ['environment 지움', noEnv],
    ['지우고 주석으로 남김(줄 주석)', `${noEnv}\n// environment: "example"\n`],
    ['지우고 주석으로 남김(블록 주석)', noEnv.replace('configPath:', '/* environment: "example", */ configPath:')],
    ['wrangler 객체 밖에 둠', noEnv.replace('miniflare:', 'environment: "example", miniflare:')],
    ['뒤에서 다시 덮음', VITEST.replace(/environment:\s*"example"/, 'environment: "example", environment: "other"')],
    ['펼침으로 덮을 수 있음', VITEST.replace(/environment:\s*"example"/, 'environment: "example", ...extra')],
    ['configPath 다른 파일', VITEST.replace('./wrangler.jsonc', './wrangler.json')],
    ['.dev.vars.example 이름이 주석에만', VITEST.replace(/new URL\("\.\/\.dev\.vars\.example"/, 'new URL("./x.env"')],
  ];
  for (const [name, text] of seeds) {
    assert.notEqual(text, VITEST, name);
    assert.notDeepEqual(checkVitestConfig(text), [], name);
  }
  // 주석 지우기: 문자열 안의 // 와 따옴표 종류는 그대로
  assert.equal(stripJsComments(`a("//x") /* b */ + 'c//d' + \`e/*f*/\` // g`), `a("//x")  + 'c//d' + \`e/*f*/\` `);
});

test('씨앗: 그림자 설정(wrangler.json·wrangler.toml·리디렉트·기본 타입 파일·다른 vitest 설정)', () => {
  const cases = [
    ['worker/wrangler.json', JSON.stringify({ ...WRANGLER, vars: { ...WRANGLER.vars, EXTRA: 'leak' } })],
    ['worker/wrangler.toml', '[vars]\nX = "1"\n'],
    ['worker/.wrangler/deploy/config.json', '{"configPath":"../../x.json"}'],
    ['worker/worker-configuration.d.ts', '// 생성물'],
    ['worker/vitest.config.mts', 'export default {}'],
    ['worker/vite.config.ts', 'export default {}'],
    ['worker/vitest.workspace.ts', 'export default []'],
  ];
  for (const [rel, text] of cases) {
    const errs = checkWorker(copy({ [rel]: text }));
    assert.ok(errs.some((e) => e.startsWith(rel)), `${rel}: ${JSON.stringify(errs)}`);
  }
});

test('--sentinel: CI에서만 심고, 이미 있으면(FIFO 포함) 열지 않고 실패하고, 씨앗이 아니면 지우지 않는다', () => {
  const CI = { CI: 'true' };
  const quiet = (fn) => {
    const [log, err] = [console.log, console.error];
    console.log = console.error = () => {};
    try {
      return fn();
    } finally {
      [console.log, console.error] = [log, err];
    }
  };
  // 로컬(CI 아님): 아무것도 만들지 않는다
  const local = copy();
  assert.deepEqual(plantSentinel(local, {}).errs, []);
  assert.equal(existsSync(join(local, 'worker/.dev.vars')), false);
  assert.deepEqual(checkSentinel(local, {}).errs, []);
  // CI: 심기 → 두 번째 심기는 EEXIST → 타입 파일 정상이면 지우고 통과
  const d = copy({ 'worker/worker-env.d.ts': 'interface Env { PUBLIC_ORIGIN: string }\n' });
  assert.deepEqual(plantSentinel(d, CI).errs, []);
  assert.equal(readFileSync(join(d, 'worker/.dev.vars'), 'utf8'), SENTINEL_TEXT);
  assert.notDeepEqual(plantSentinel(d, CI).errs, []);
  assert.deepEqual(checkSentinel(d, CI).errs, []);
  assert.equal(existsSync(join(d, 'worker/.dev.vars')), false);
  // 타입 파일에 씨앗 키가 있으면 실패(wrangler types가 실제 비밀값 파일을 읽었다)
  const leaked = copy({ 'worker/worker-env.d.ts': 'interface Env { LEAK_SENTINEL: string }\n' });
  plantSentinel(leaked, CI);
  assert.ok(checkSentinel(leaked, CI).errs.some((e) => e.includes('LEAK_SENTINEL')));
  // 씨앗 없이 check: 실패. 씨앗과 크기가 다른 파일은 지우지 않는다
  assert.notDeepEqual(checkSentinel(copy({ 'worker/worker-env.d.ts': 'x' }), CI).errs, []);
  const other = copy({ 'worker/worker-env.d.ts': 'x', 'worker/.dev.vars': 'CHZZK_CLIENT_ID=x\n' });
  assert.notDeepEqual(checkSentinel(other, CI).errs, []);
  assert.equal(existsSync(join(other, 'worker/.dev.vars')), true);
  // 진입점
  assert.equal(quiet(() => main(['--sentinel', 'plant', '--root', local], {})), 0);
  assert.equal(quiet(() => main(['--sentinel', 'nope', '--root', local], {})), 2);
  assert.equal(quiet(() => main(['--sentinel', '--root', local], {})), 2);
  // FIFO(POSIX): 심기가 막히지 않고 EEXIST로 실패한다(1Password 마운트 자리를 열지 않는다)
  if (process.platform !== 'win32') {
    const f = copy();
    execFileSync('mkfifo', [join(f, 'worker/.dev.vars')]);
    assert.ok(plantSentinel(f, CI).errs.some((e) => e.includes('이미 있다')));
    assert.ok(checkSentinel(f, CI).errs.some((e) => e.includes('씨앗이 아니다')));
    assert.equal(existsSync(join(f, 'worker/.dev.vars')), true);
  }
});

test('씨앗: 소스 규칙', () => {
  const ok = [
    { rel: 'src/core/log.ts', text: 'console.log(x);' },
    { rel: 'src/config.ts', text: '"CI_VERIFY_TOKEN",' },
    { rel: 'test/a.test.ts', text: 'vi.spyOn(console, "log"); console.log("x"); // .dev.vars.example' },
    // 이스케이프로 쓴 bidi 제어와 ZWJ·ZWSP 리터럴은 된다
    { rel: 'src/core/x.ts', text: 'const re = /[\\u202A-\\u202E]/u; const e = "a\u200Db\u200Bc";' },
  ];
  assert.deepEqual(checkSources(ok), []);
  const seeds = [
    ['log.ts 밖 console.', { rel: 'src/routes.ts', text: 'console.error(e);' }],
    ['console . 띄어 씀', { rel: 'src/http/x.ts', text: 'console .log(1)' }],
    ['CI_VERIFY_TOKEN 다른 파일', { rel: 'src/http/admin.ts', text: 'env.CI_VERIFY_TOKEN' }],
    // 구현 중 변경 43: 핸들러가 log를 직접 부르면 quiet 경로의 Ctx.log 차단을 건너뛴다
    ['핸들러가 log를 값으로 import', { rel: 'src/http/auth.ts', text: 'import { log } from "../core/log";' }],
    ['여러 줄 지정자 목록', { rel: 'src/http/admin.ts', text: 'import {\n  type LogFields,\n  log,\n} from "../core/log";' }],
    ['확장자 붙은 지정자', { rel: 'src/http/x.ts', text: "import { log } from '../core/log.ts';" }],
    ['.js 지정자(bundler 해석)', { rel: 'src/http/x.ts', text: 'import { log } from "../core/log.js";' }],
    ['.mjs 지정자', { rel: 'src/http/x.ts', text: 'import { log } from "../core/log.mjs";' }],
    ['.tsx 지정자', { rel: 'src/http/x.ts', text: 'export { log } from "../core/log.tsx";' }],
    ['다시 내보내기', { rel: 'src/http/x.ts', text: 'export { log } from "../core/log";' }],
    ['부수 효과 import', { rel: 'src/http/x.ts', text: 'import "../core/log";' }],
    ['core 안의 다른 파일', { rel: 'src/core/chzzk.ts', text: 'import { log } from "./log";' }],
    ['store의 다른 파일', { rel: 'src/store/flows.ts', text: 'import { log } from "../core/log";' }],
    ['공백 없는 import', { rel: 'src/http/x.ts', text: 'import{log}from"../core/log";' }],
    ['type 뒤 공백 없음이 아닌 값 import', { rel: 'src/http/x.ts', text: 'import typeX, { log } from "../core/log";' }],
    ['지정자의 유니코드 이스케이프', { rel: 'src/http/x.ts', text: 'import { log } from "../core/l\\u006fg";' }],
    ['테스트가 실제 비밀값 파일 이름', { rel: 'test/a.test.ts', text: 'readFile(".dev.vars")' }],
    ['설정이 실제 비밀값 파일 이름', { rel: 'vitest.config.ts', text: 'envFiles: [".dev.vars"]' }],
    ['scripts/의 다른 도구가 실제 비밀값 파일 이름', { rel: 'scripts/e2e-dev.mjs', text: "['--env-file', '.dev.vars']" }],
    // 구현 중 변경 16 (가): 표시 순서를 바꾸는 문자 리터럴(씨앗도 이스케이프로 만든다)
    ...['\u202E', '\u202A', '\u2066', '\u2069', '\u200E', '\u200F', '\u061C'].map((c) => [`bidi 리터럴 U+${c.codePointAt(0).toString(16)}`, { rel: 'test/a.test.ts', text: `["${c}evil", "evil"]` }]),
  ];
  // log 값 import는 라우터·DO 경계만, 그 밖은 import type만(구현 중 변경 43)
  assert.deepEqual(checkSources([{ rel: 'src/routes.ts', text: 'import { type Logger, log, silent } from "./core/log";' }]), []);
  assert.deepEqual(checkSources([{ rel: 'src/store/AuthStore.ts', text: 'import { log } from "../core/log";' }]), []);
  assert.deepEqual(checkSources([{ rel: 'src/store/types.ts', text: 'import type { LogFields } from "../core/log";' }]), []);
  assert.deepEqual(checkSources([{ rel: 'src/store/types.ts', text: 'import type{LogFields}from"../core/log";' }]), []);
  assert.deepEqual(checkSources([{ rel: 'src/http/auth.ts', text: 'import type {\n  LogFields,\n} from "../core/log";\nimport { x } from "./logger";' }]), []);
  // 확장자만 뗀다: 다른 이름(logs.js)이나 확장자 아닌 꼬리(log.json)는 log.ts가 아니다
  assert.deepEqual(checkSources([{ rel: 'src/http/x.ts', text: 'import { a } from "../core/logs.js";\nimport b from "../core/log.json";' }]), []);
  // G-ID 도구는 사용자가 직접 돌리며 실제 비밀값 파일을 읽는다(예외)
  assert.deepEqual(checkSources([{ rel: 'scripts/channel-id-check.mjs', text: "join(dir, '..', '.dev.vars')" }]), []);
  // code 묶임 실측 도구도 같은 대우(worker.md 구현 중 변경 42). 그 순수 판정 모듈(test/)은 예외가 아니다
  assert.deepEqual(DEV_VARS_READERS, ['scripts/channel-id-check.mjs', 'scripts/code-binding-check.mjs']);
  assert.deepEqual(checkSources([{ rel: 'scripts/code-binding-check.mjs', text: "join(dir, '..', '.dev.vars')" }]), []);
  assert.notDeepEqual(checkSources([{ rel: 'test/code-binding-lib.mjs', text: "'.dev.vars'" }]), []);
  for (const [name, f] of seeds) assert.notDeepEqual(checkSources([f]), [], name);
  // 사본: log.ts 밖에 console.을 넣으면 checkWorker가 실패
  const routes = read('src/routes.ts');
  assert.ok(checkWorker(copy({ 'worker/src/routes.ts': routes + '\nconsole.log("x");\n' })).some((e) => e.includes('console.')));
});

test('씨앗: E2E 소스(worker.md 구현 중 변경 40·41, cicd.md 100)', () => {
  assert.deepEqual(E2E_FILES, ['scripts/e2e-dev.mjs', 'scripts/fake-chzzk-server.mjs', 'test/e2e-lib.mjs', 'test/e2e-lib.d.mts']);
  // 금지 낱말은 이 검사의 씨앗이라 이어 붙여 쓴다(이 파일은 worker/ 밖이라 검사 대상은 아니다)
  const remote = ['--re', 'mote'].join('');
  const bulk = ['bu', 'lk'].join('');
  const level = ['--log', '-level'].join('');
  const clean = E2E_FILES.map((rel) => ({ rel, text: read(rel) }));
  assert.deepEqual(checkE2eSources(clean, { all: true }), []);
  const seeds = [
    ['scripts에 원격 플래그', 'scripts/x.mjs', `["r2", "${remote}"]`],
    ['test의 로그 등급 플래그', 'test/e2e-lib.mjs', `["${level}", "warn"]`],
    ['주석의 낱말', 'scripts/e2e-dev.mjs', `// r2 ${bulk} put`],
    ['대문자 낱말', 'scripts/x.mjs', `const Q = "${bulk.toUpperCase()}"`],
    ['--log-level=값 형태', 'scripts/x.mjs', `${level}=warn`],
  ];
  for (const [name, rel, text] of seeds) assert.notDeepEqual(checkE2eSources([{ rel, text }]), [], name);
  // src/는 보지 않는다(낱말 검사는 E2E 도구 폴더만)
  assert.deepEqual(checkE2eSources([{ rel: 'src/x.ts', text: `${bulk}` }]), []);
  // 다른 vitest 파일의 "bulk revoke" 주석은 통과(낱말은 E2E_FILES·scripts/만), 원격·로그 등급 플래그는 test/ 전체에서 계속 막는다
  assert.deepEqual(checkE2eSources([{ rel: 'test/other.test.ts', text: `// ${bulk} revoke` }]), []);
  assert.notDeepEqual(checkE2eSources([{ rel: 'test/other.test.ts', text: `["r2", "${remote}"]` }]), []);
  // 파일 넷이 모두 있어야 한다(all)
  for (const f of E2E_FILES) assert.ok(checkE2eSources(clean.filter(({ rel }) => rel !== f), { all: true }).some((e) => e.startsWith(f)), `${f} 없음`);
  assert.deepEqual(checkE2eSources([]), []);
  // 사본: 파일을 지우거나 낱말을 넣으면 checkWorker가 실패
  assert.ok(checkWorker(copy({ 'worker/test/e2e-lib.d.mts': null })).some((e) => e.includes('e2e-lib.d.mts')));
  assert.ok(checkWorker(copy({ 'worker/scripts/fake-chzzk-server.mjs': `${read('scripts/fake-chzzk-server.mjs')}\n// ${remote}\n` })).some((e) => e.includes(remote)));
});

test('CONFIG_KEYS 추출', () => {
  assert.ok(KEYS.includes('PUBLIC_ORIGIN') && KEYS.includes('START_RATE_10M') && KEYS.includes('CHZZK_REDIRECT_URI'));
  assert.equal(configKeys('export const X = 1;'), null);
});

test('--dist: metafile 입력은 src/*.ts만, dist/wrangler.json 규칙', () => {
  const meta = (inputs) => JSON.stringify({ inputs: Object.fromEntries(inputs.map((i) => [i, {}])), outputs: {} });
  const good = { 'worker/dist/bundle-meta.json': meta(['src/index.ts', 'src/routes.ts']), 'worker/dist/index.js': 'x' };
  assert.deepEqual(checkDist(copy(good)), []);
  assert.notDeepEqual(checkDist(copy({ ...good, 'worker/dist/bundle-meta.json': meta(['src/index.ts', 'node_modules/evil/index.js']) })), []);
  assert.notDeepEqual(checkDist(copy({ ...good, 'worker/dist/bundle-meta.json': meta(['src/../x.ts']) })), []);
  assert.notDeepEqual(checkDist(copy({ 'worker/dist/index.js': 'x' })), []);
  assert.notDeepEqual(checkDist(copy({ 'worker/dist/bundle-meta.json': meta(['src/index.ts']) })), []);
  const dw = (cfg) => ({ ...good, 'worker/dist/wrangler.json': JSON.stringify(cfg) });
  assert.deepEqual(checkDist(copy(dw(deployConfig(WRANGLER)))), []);
  assert.deepEqual(checkDist(copy(dw({ ...WRANGLER, main: 'index.js', no_bundle: true, assets: { directory: '../public', binding: 'ASSETS' } }))), []);
  assert.notDeepEqual(checkDist(copy(dw({ ...WRANGLER, main: 'index.js', no_bundle: true }))), [], '자산 폴더가 dist/ 기준이 아니다');
  // 원본에서 main·no_bundle만 바꾼 것이어야 한다(worker.md 구현 중 변경 35 (나): main은 설정 파일 위치 기준이라 index.js)
  assert.notDeepEqual(checkDist(copy(dw({ ...WRANGLER, main: 'dist/index.js', no_bundle: true }))), []);
  assert.notDeepEqual(checkDist(copy(dw({ ...deployConfig(WRANGLER), compatibility_flags: ['nodejs_compat'] }))), []);
  assert.notDeepEqual(checkDist(copy(dw({ ...deployConfig(WRANGLER), workers_dev: false }))), []);
  assert.notDeepEqual(checkDist(copy(dw({ ...WRANGLER, main: 'index.js' }))), []);
  assert.notDeepEqual(checkDist(copy(dw({ ...WRANGLER, vars: { ...WRANGLER.vars, PUBLIC_ORIGIN: 'http://localhost:8787' } }))), []);
  assert.notDeepEqual(checkDist(copy(dw({ ...WRANGLER, account_id: 'x' }))), []);
});

test('씨앗: store 순수성(worker.md 구현 중 변경 21, cicd.md 89)', () => {
  const store = (rel, text) => [{ rel, text }];
  const ok = [
    ['src/store/flows.ts', 'export function f(db, now) { return db.first("SELECT 1 AS x", now); }'],
    ['src/store/AuthStore.ts', 'import { DurableObject } from "cloudflare:workers"; this.db = new Db(ctx.storage.sql); async x() { await this.ctx.storage.setAlarm(Date.now()); this.ctx.storage.transactionSync(() => 1); }'],
    ['src/store/db.ts', 'constructor(private readonly sql: SqlStorage) {} const m = RE.exec(x);'],
    ['src/store/db.ts', 'const c = this.sql.exec(q);'],
    ['src/core/token.ts', 'const m = BEARER.exec(h);'],
    ['src/store/sessions.ts', 'const d = new Date(now).toISOString(); const asyncLike = 1; const awaited = 2;'],
    // 낱말 경계: sqlite_master·sql_x는 sql이 아니다
    ['src/store/sweep.ts', 'db.all("SELECT name FROM sqlite_master WHERE name NOT LIKE \'sql_%\'");'],
    ['src/store/AuthStore.ts', 'this.db = new Db(ctx.storage.sql); this.ctx.storage.transactionSync(/* 동기 */ () => 1);'],
  ];
  for (const [rel, text] of ok) assert.deepEqual(checkStorePurity(store(rel, text)), [], `${rel}: ${text}`);
  const seeds = [
    ['async 함수', 'src/store/flows.ts', 'export async function f() {}'],
    ['await', 'src/store/flows.ts', 'const x = 1; await x;'],
    ['주석 속 await', 'src/store/flows.ts', '// 여기서 await을 쓰지 않는다'],
    ['Date.now', 'src/store/flows.ts', 'const t = Date.now();'],
    ['new Date()', 'src/store/flows.ts', 'const t = new Date();'],
    ['new 없는 Date()', 'src/store/flows.ts', 'const s = Date();'],
    ['performance.now', 'src/store/sweep.ts', 'const t = performance.now();'],
    ['cloudflare: 타입 import', 'src/store/flows.ts', 'import type { X } from "cloudflare:workers";'],
    ['store의 sql.exec', 'src/store/sessions.ts', 'db.sql.exec("x");'],
    ['http의 sql.exec', 'src/http/a.ts', 'ctx.storage.sql.exec("x");'],
    ['AuthStore의 sql.exec', 'src/store/AuthStore.ts', 'this.ctx.storage.sql.exec("x");'],
    ['async 트랜잭션 콜백', 'src/store/AuthStore.ts', 'this.ctx.storage.transactionSync(async () => 1);'],
    ['async 트랜잭션 콜백(줄바꿈)', 'src/http/a.ts', 'ctx.storage.transactionSync(\n  async () => 1);'],
    // 별칭 우회(cicd.md 구현 중 변경 90)
    ['대괄호 sql 접근', 'src/store/flows.ts', '(db as any)["sql"].exec("DELETE FROM flow");'],
    ['store의 sql 별칭', 'src/store/sessions.ts', 'const s = db.storage.sql; s.exec("x");'],
    ['AuthStore의 sql 별칭', 'src/store/AuthStore.ts', 'this.db = new Db(ctx.storage.sql); const s = this.ctx.storage.sql; s.exec("x");'],
    ['AuthStore의 storage 대괄호', 'src/store/AuthStore.ts', 'this.db = new Db(ctx.storage.sql); const s = this.ctx.storage["sql"];'],
    ['AuthStore의 sql이 Db 인자가 아님', 'src/store/AuthStore.ts', 'const s = ctx.storage.sql;'],
    ['async 없는 비동기', 'src/store/flows.ts', 'crypto.subtle.digest("SHA-256", b).then((h) => db.run("x"));'],
    ['SqlStorage 타입', 'src/store/sweep.ts', 'export function f(s: SqlStorage) {}'],
    ['AuthStore 밖 transactionSync', 'src/store/flows.ts', 'export function f(tx) { tx.transactionSync(() => 1); }'],
    ['http의 storage.sql', 'src/http/a.ts', 'const s = ctx.storage.sql;'],
    // 구조 분해 별칭·주석 끼운 async(cicd.md 구현 중 변경 91)
    ['http의 구조 분해 별칭', 'src/http/a.ts', 'const { sql: s } = ctx.storage; s.exec("x");'],
    ['http의 구조 분해(이름 그대로)', 'src/http/a.ts', 'const { sql } = ctx.storage;'],
    ['AuthStore의 구조 분해 별칭', 'src/store/AuthStore.ts', 'this.db = new Db(ctx.storage.sql); const { sql: s } = this.ctx.storage;'],
    ['중첩 구조 분해', 'src/http/a.ts', 'const { storage: { sql: s } } = ctx;'],
    ['storage 별칭 뒤 .sql', 'src/http/a.ts', 'const st = ctx.storage; const s = st.sql;'],
    ['storage 별칭 뒤 ["sql"]', 'src/http/a.ts', 'const st = ctx.storage; const s = st["sql"];'],
    ['주석 속 sql 별칭 설명', 'src/http/a.ts', '// sql 핸들을 여기서 꺼내지 않는다'],
    ['async 콜백 앞 블록 주석', 'src/store/AuthStore.ts', 'this.ctx.storage.transactionSync(/* c */ async () => 1);'],
    ['async 콜백 앞 줄 주석', 'src/store/AuthStore.ts', 'this.ctx.storage.transactionSync(\n  // c\n  async () => 1);'],
    ['async 콜백 겹괄호', 'src/store/AuthStore.ts', 'this.ctx.storage.transactionSync((async () => 1));'],
    ['이름 뒤 주석', 'src/store/AuthStore.ts', 'this.ctx.storage.transactionSync /* c */ (async () => 1);'],
  ];
  for (const [name, rel, text] of seeds) assert.notDeepEqual(checkStorePurity(store(rel, text)), [], name);
  // src 밖(test)은 보지 않는다
  assert.deepEqual(checkStorePurity(store('test/store/x.test.ts', 'await x; Date.now(); sql.exec("x");')), []);
});

test('씨앗: core 순수성(원문 전체, worker.md 구현 중 변경 15)', () => {
  const core = (text) => [{ rel: 'src/core/x.ts', text }];
  const ok = [
    'import { b64url } from "./token";',
    'import { parseVersion, type Version } from "./semver";',
    'const res = await deps.fetch(url, init);',
    'export interface D { readonly fetch: FetchLike; readonly f?: FetchLike }',
    'const n = Math.min(a, b);',
    'const re = /[&<>"\']/g; const x = "./a";',
    'if (pathname.includes("..")) return null;',
    'const d = new Date(ms).toISOString(); const e = new Date( t );',
    'const ok = a?.fetch ? 1 : 2; const { fetch: f } = deps;',
    'const d = new Date(/* 주입 */ ms); const e = new Date(// 주입\n  t);',
    'const newDate = shift(t); const isDate = (x) => x instanceof Date;',
  ];
  for (const text of ok) assert.deepEqual(checkCorePurity(core(text)), [], text);
  const seeds = [
    ['여러 줄 import', 'import {\n  env\n} from "cloudflare:workers";'],
    ['side-effect import', 'import "cloudflare:sockets";'],
    ['동적 import', 'const m = await import("cloudflare:workers");'],
    ['export … from', 'export { env } from "cloudflare:workers";'],
    ['타입 import', 'import type { X } from "cloudflare:workers";'],
    ['주석 속 cloudflare:', '// cloudflare:workers를 쓰지 않는다'],
    ['바깥 모듈 import', 'import { CONFIG_KEYS } from "../config";'],
    ['바깥 모듈 동적 import', "const c = await import('../config');"],
    ['./../ 우회', 'import { x } from "./../config";'],
    ['전역 fetch', 'const r = await fetch("http://x");'],
    ['전역 fetch 띄어 씀', 'await fetch ("http://x");'],
    ['전역 fetch 별칭', 'const f = fetch; f("http://x");'],
    ['globalThis.fetch', 'await globalThis.fetch("http://x");'],
    ['fetch 기본값 주입', 'export const DEFAULT = { fetch };'],
    ['주석 속 fetch(', '// 여기서 fetch(를 부르지 않는다'],
    ['Date.now', 'const t = Date.now();'],
    ['Date . now', 'const t = Date . now();'],
    ['정규식 리터럴 뒤(주석 제거기 미탐 경로)', 'const re = /["]/g; const t = Date.now(); // "'],
    ['Math.random', 'const r = Math.random();'],
    // 구현 중 변경 16 (나)
    ['맨 .. export', 'export * from "..";'],
    ['맨 .. import', "import x from '..';"],
    ['맨 .. 동적 import', 'const m = await import(`..`);'],
    ['문자열 줄 연속 ../', 'import { CONFIG_KEYS } from "\\\n../config";'],
    ['주석 속 ../', '// ../config를 쓰지 않는다'],
    ['삼항 속 fetch', 'const f = ok ? fetch : null;'],
    ['globalThis 구조 분해 별칭', 'const { fetch: f } = globalThis; f(u);'],
    ['self 구조 분해 별칭', 'const {\n  fetch: f,\n} = self;'],
    ['new Date()', 'const t = new Date().toISOString();'],
    ['new Date;', 'const t = +new Date;'],
    ['new Date( )', 'const t = new Date( ).getTime();'],
    ['performance.now', 'const t = performance.now();'],
    ['new 없는 Date()', 'const s = Date();'],
    ['new 없는 Date ( )', 'const s = String(Date ( ));'],
    // 구현 중 변경 16: 괄호 안이 주석뿐이면 인자 없는 호출이다
    ['new Date(블록 주석)', 'const t = new Date(/* 주입된 시각 */).getTime();'],
    ['new Date(줄 주석+줄바꿈)', 'const t = new Date(// 주입된 시각\n);'],
    ['new Date(주석 둘)', 'const t = new Date( /* a */ // b\n /* c */ );'],
    ['new Date 주석;', 'const t = +new Date /* x */;'],
    ['new 주석 Date()', 'const t = new /* x */ Date();'],
    ['new Date 주석 ()', 'const t = new Date /* x */ ();'],
    ['new 없는 Date 주석 ()', 'const s = Date /* x */ ();'],
    ['뒤에 다른 */가 있어도', 'const t = new Date(/* a */); const u = f(/* b */ x);'],
  ];
  for (const [name, text] of seeds) assert.notDeepEqual(checkCorePurity(core(text)), [], name);
  // core 밖은 cloudflare:·fetch·Date.now가 된다(핸들러·DO·라우터). Math.random은 src/** 어디서도 안 된다
  assert.deepEqual(checkCorePurity([{ rel: 'src/routes.ts', text: 'import { env } from "cloudflare:workers"; await fetch(u); Date.now();' }]), []);
  assert.notDeepEqual(checkCorePurity([{ rel: 'src/http/x.ts', text: 'const id = Math.random();' }]), []);
  assert.deepEqual(checkCorePurity([{ rel: 'test/a.test.ts', text: 'Math.random(); fetch(u); import "cloudflare:test";' }]), []);
  // 사본: core 파일에 타입 import 하나를 더하면 checkWorker가 실패
  const log = read('src/core/log.ts');
  assert.ok(checkWorker(copy({ 'worker/src/core/log.ts': `import type { X } from "cloudflare:workers";\n${log}` })).some((e) => e.includes('src/core/log.ts') && e.includes('cloudflare:')));
});

test('씨앗: raw 허용 목록(파일별 정확한 토큰 수)', () => {
  const HTML = 'src/core/html.ts';
  const html = read(HTML);
  assert.deepEqual(Object.keys(RAW_ALLOWLIST), [HTML]);
  assert.deepEqual(checkRawAllowlist([{ rel: HTML, text: html }]), []);
  const seeds = [
    ['html.ts 개수 +1', HTML, `${html}\nexport const y = raw("<b>");\n`],
    ['html.ts 개수 -1(주석 낱말도 센다)', HTML, html.replace(/(?<![\w$])raw(?![\w$])/, 'rawX')],
    ['목록 밖 파일의 호출', 'src/http/landing.ts', 'const p = html`${raw(x)}`;'],
    ['별칭 import', 'src/http/landing.ts', 'import { raw as r } from "../core/html";'],
    ['값 별칭', 'src/http/landing.ts', 'const r = raw;'],
    ['계산된 속성', 'src/http/landing.ts', 'const r = h["raw"];'],
    ['주석', 'src/http/landing.ts', '// raw 쓰지 않음'],
  ];
  for (const [name, rel, text] of seeds) {
    const files = rel === HTML ? [{ rel, text }] : [{ rel: HTML, text: html }, { rel, text }];
    assert.notDeepEqual(checkRawAllowlist(files), [], name);
  }
  // 통과: 테스트·다른 낱말(rawX·drawn·raw_x·$raw)
  assert.deepEqual(checkRawAllowlist([{ rel: HTML, text: html }, { rel: 'test/a.test.ts', text: 'raw("<b>")' }]), []);
  assert.deepEqual(checkRawAllowlist([{ rel: HTML, text: html }, { rel: 'src/http/x.ts', text: 'drawn rawX raw_x $raw raw$' }]), []);
  // 낡은 항목: checkWorker 경로(all)에서는 목록의 파일이 있어야 한다
  assert.notDeepEqual(checkRawAllowlist([], { all: true }), []);
  assert.deepEqual(checkRawAllowlist([]), []);
  // 사본: routes.ts에 raw(를 더하면 checkWorker가 실패
  const routes = read('src/routes.ts');
  assert.ok(checkWorker(copy({ 'worker/src/routes.ts': `${routes}\nraw("x");\n` })).some((e) => e.includes('src/routes.ts') && e.includes('raw')));
  assert.ok(checkWorker(copy({ 'worker/src/core/html.ts': null })).some((e) => e.includes('RAW_ALLOWLIST')));
});

test('씨앗: html 호출형·인라인 스크립트·스타일(worker.md 구현 중 변경 39, cicd.md 99)', () => {
  const check = (rel, text) => checkHtmlSources([{ rel, text }]);
  const fails = [
    'html(["<b>"] as any)',
    'html([...a], x)',
    '\\u0068tml(["<b>"])',
    'import { html/**/as h } from "../core/html";',
    'import { html /* x */ as h } from "../core/html";',
    'import { html // x\nas h } from "../core/html";',
    'html?.([])',
    'html.call(null, [])',
    'html .apply(null,[[]])',
    'import { html as h } from "../core/html";',
    'const h = html;',
    'const h = html\nh([])',
    'f(html)',
    '[html]',
    'export { html };',
    '({ html })',
    'const o = { x: html }',
    'html`<script>x</script>`',
    'html`<style>a{}</style>`',
    'html`<p style="x">`',
    // 낱말 수 방식(cicd.md 99 (가)): 모양 목록이 놓치던 것
    'const t = ok ? html : other;',
    'const f = () => html\nf()',
    'export default html\n',
    'import * as H from "../core/html";\nexport const p = H.html(["<b>"], v);',
    'H.html.call(null, [])',
    'H["html"]([])',
    'export * from "../core/html";',
    'export { html } from "../core/html";',
    'const { html: h } = H; h([]);',
    'import * as X from "./other";',
    'html`<p style=color:red>`',
    '// 모든 값은 html 태그드 템플릿을 거친다(html`…`).',
  ];
  for (const text of fails) assert.notDeepEqual(check('src/http/x.ts', text), [], text);
  const passes = [
    'const d = html`<!doctype html><html lang="ko"><head></head></html>`;',
    'h.set("Content-Type", "text/html; charset=utf-8");',
    'import { html, renderHtml, type SafeHtml } from "../core/html";',
    '// 모든 값은 HTML 태그드 템플릿을 거친다(html`…`).',
    'return html`<p>${x}</p>`;',
    'const css = "ul { list-style: none; }";',
    'import type { SafeHtml } from "../core/html";',
    'import {\n  html,\n  renderHtml,\n} from "../core/html";',
  ];
  for (const text of passes) assert.deepEqual(check('src/http/x.ts', text), [], text);
  // 유니코드 이스케이프로 낱말을 가린 우회(공통 전처리 decodeUnicodeEscapes)
  assert.notDeepEqual(checkOutbound([{ rel: 'src/http/x.ts', text: 'fe\\u0074ch(u)' }]), []);
  assert.notDeepEqual(checkOutbound([{ rel: 'src/http/x.ts', text: '\\u{66}etch(u)' }]), []);
  assert.notDeepEqual(checkReleaseSources([{ rel: 'src/http/x.ts', text: 'b.\\u0070ut(k)' }]), []);
  assert.notDeepEqual(checkReleaseSources([{ rel: 'src/http/x.ts', text: 'b.l\\u0069st()' }]), []);
  assert.notDeepEqual(checkReleaseSources([{ rel: 'src/http/x.ts', text: 'm.d\\u0065lete(k)' }]), []);
  assert.equal(decodeUnicodeEscapes('a\\u0041\\u{1F600}\\u{110000}'), 'aA\u{1F600}\\u{110000}');
  // SafeHtml mint는 html·raw 둘뿐
  assert.deepEqual(check('src/core/html.ts', 'a = new SafeHtml(K, s); b = new SafeHtml(K, t);'), []);
  assert.notDeepEqual(check('src/core/html.ts', 'a = new SafeHtml(K, s); b = new SafeHtml(K, t); c = new SafeHtml(K, u);'), []);
  assert.notDeepEqual(check('src/core/html.ts', 'a = new SafeHtml(K, s);'), []);
  assert.deepEqual(check('src/core/html.ts', read('src/core/html.ts')), []);
  // 정의 파일은 호출형 검사 밖(인라인 검사는 받는다), src 밖(테스트)은 어느 쪽도 보지 않는다
  assert.deepEqual(check('src/core/html.ts', 'export function html(strings, ...values) {} new SafeHtml(K, a); new SafeHtml(K, b);'), []);
  assert.notDeepEqual(check('src/core/html.ts', 'const s = "<script>";'), []);
  assert.deepEqual(check('test/x.ts', 'html([]); const s = "<script>";'), []);
  // 메시지는 파일과 이유를 담는다
  assert.ok(check('src/http/x.ts', 'html([])').some((e) => e.startsWith('src/http/x.ts:') && e.includes('낱말 html 1개')));
  assert.ok(check('src/http/x.ts', 'import { html as h } from "../core/html";').some((e) => e.includes('html as')));
  // 사본: 새 파일에 호출형이나 인라인 스크립트를 더하면 checkWorker가 실패
  assert.ok(checkWorker(copy({ 'worker/src/http/x.ts': 'export const y = html(["<b>"]);\n' })).some((e) => e.includes('src/http/x.ts') && e.includes('낱말 html')));
  assert.ok(checkWorker(copy({ 'worker/src/http/x.ts': 'export const y = "<script>";\n' })).some((e) => e.includes('src/http/x.ts') && e.includes('<script')));
});

test('씨앗: 바깥 요청(낱말 fetch)은 src/http/auth.ts 한 곳, 전역 객체·동적 실행·소켓은 0', () => {
  const AUTH = 'src/http/auth.ts';
  const auth = read(AUTH);
  assert.deepEqual(OUTBOUND_ALLOWLIST, { [AUTH]: 1 });
  assert.deepEqual(checkOutbound([{ rel: AUTH, text: auth }]), []);
  // 실패 씨앗: 다른 파일·같은 파일 2회·globalThis·self 대괄호·주석
  const seeds = [
    ['다른 파일의 호출', 'src/http/session.ts', 'const r = await fetch("https://x.example.test");'],
    ['공백이 낀 호출', 'src/http/session.ts', 'await fetch   (u);'],
    ['목록 파일 2회', AUTH, `${auth}\nawait fetch(u);\n`],
    ['globalThis.fetch', 'src/routes.ts', 'const f = globalThis.fetch;'],
    ['globalThis . fetch', 'src/routes.ts', 'globalThis\n  .fetch(u);'],
    ['self.fetch', 'src/routes.ts', 'self.fetch(u);'],
    ['globalThis 대괄호', 'src/routes.ts', 'globalThis["fe" + "tch"](u);'],
    ['self 대괄호', 'src/routes.ts', 'self["fetch"](u);'],
    ['주석 속 호출', 'src/http/health.ts', '// 여기서 fetch(u)를 부르면 안 된다'],
    ['목록 파일의 호출이 0개', AUTH, 'export const x = 1;'],
    // W4 리뷰(cicd.md 93): 별칭·우회 모양
    ['bind 속성', 'src/store/x.ts', 'const deps = { fetch: fetch.bind(null) };'],
    ['축약형 속성', 'src/store/x.ts', 'const deps = { fetch };'],
    ['call', 'src/store/x.ts', 'fetch.call(null, u);'],
    ['변수 별칭', 'src/store/x.ts', 'const f = fetch; f(u);'],
    ['쉼표 식', 'src/http/session.ts', '(0, fetch)(u);'],
    ['선택 호출', 'src/http/session.ts', 'fetch?.(u);'],
    ['같은 줄 삼항', 'src/http/session.ts', 'const f = ok ? fetch : g;'],
    ['여러 줄 삼항', 'src/http/session.ts', 'const f = ok\n  ? g\n  : fetch;'],
    ['속성 값', 'src/http/session.ts', 'const d = { fetch: fetch };'],
    ['globalThis 선택 접근', 'src/http/session.ts', 'globalThis?.fetch(u);'],
    ['globalThis 구조 분해', 'src/http/session.ts', 'const { fetch: f } = globalThis;'],
    ['Reflect.get', 'src/http/session.ts', 'Reflect.get(o, k)(u);'],
    ['new Function', 'src/http/session.ts', 'new Function("return fe" + "tch")()(u);'],
    ['eval', 'src/http/session.ts', '(0, eval)("fe" + "tch")(u);'],
    ['동적 import', 'src/http/session.ts', 'await import("cloud" + "flare:sockets");'],
    ['raw 소켓', 'src/http/session.ts', 'import { connect } from "cloudflare:sockets"; connect({ hostname: "x.example.test", port: 443 });'],
    ['WebSocket', 'src/store/x.ts', 'new WebSocket("wss://x.example.test");'],
    ['self 낱말', 'src/http/session.ts', 'const g = self; g.fetch(u);'],
  ];
  for (const [name, rel, text] of seeds) {
    const files = rel === AUTH ? [{ rel, text }] : [{ rel: AUTH, text: auth }, { rel, text }];
    assert.notDeepEqual(checkOutbound(files), [], name);
  }
  // 통과: 메서드 호출 deps.fetch(·속성 fetch:·다른 낱말·src 밖
  const clean = [
    ['메서드 호출', 'const r = await deps.fetch(url, init);'],
    ['속성 선언', 'const d = { fetch: (u) => g(u) };'],
    ['낱말 일부', 'prefetch(u); fetchAll(u); refetch (u);'],
    ['$ 접두', '$fetch(u);'],
    ['타입 속성', 'interface D {\n  readonly fetch: F;\n  fetch?: F;\n}'],
    ['여러 속성', 'const d = { a: 1, fetch: (u) => g(u) };\nconst e = {\n  fetch: h,\n};'],
    ['CSP 키워드', "const csp = \"default-src 'self'; img-src 'self'\";"],
    ['cloudflare:workers', 'import { DurableObject } from "cloudflare:workers";'],
  ];
  for (const [name, text] of clean) assert.deepEqual(checkOutbound([{ rel: AUTH, text: auth }, { rel: 'src/core/x.ts', text }]), [], name);
  assert.deepEqual(checkOutbound([{ rel: AUTH, text: auth }, { rel: 'test/a.test.ts', text: 'await fetch(u); globalThis.fetch(u);' }]), []);
  // 낡은 항목: checkWorker 경로(all)에서는 목록의 파일이 있어야 한다
  assert.notDeepEqual(checkOutbound([], { all: true }), []);
  assert.deepEqual(checkOutbound([]), []);
  // 사본: 다른 파일에 fetch(를 더하거나, auth.ts를 지우면 checkWorker가 실패
  const session = read('src/http/session.ts');
  assert.ok(checkWorker(copy({ 'worker/src/http/session.ts': `${session}\nawait fetch(u);\n` })).some((e) => e.includes('src/http/session.ts') && e.includes('전역 fetch')));
  assert.ok(checkWorker(copy({ 'worker/src/http/auth.ts': null })).some((e) => e.includes('OUTBOUND_ALLOWLIST')));
});

test('씨앗: 릴리스 읽기 소스(worker.md 구현 중 변경 31 (차), cicd.md 94·95)', () => {
  const R2 = 'src/http/r2.ts';
  const r2 = read(R2);
  assert.deepEqual(R2_ALLOWLIST, { [R2]: 1 });
  assert.deepEqual(RELEASE_FILES, [R2, 'src/http/release-auth.ts', 'src/http/releases.ts', 'src/http/update.ts']);
  assert.deepEqual(checkReleaseSources([{ rel: R2, text: r2 }]), []);
  // 실패 씨앗(이름, 파일, 내용)
  const seeds = [
    ['ciVerifyToken 읽기', 'src/http/session.ts', 'const t = ctx.config.ciVerifyToken;'],
    ['ciVerifyToken 구조 분해', 'src/http/session.ts', 'const { ciVerifyToken: t } = ctx.config;'],
    ['ciVerifyToken 주석', 'src/routes.ts', '// ciVerifyToken'],
    ['releaseAuth 호출', 'src/http/session.ts', 'await releaseAuth(req, ctx, true);'],
    ['R2 바인딩이 r2.ts 밖', 'src/http/releases.ts', 'const b = ctx.env.DIST;'],
    ['r2.ts 바인딩 2회', R2, `${r2}\nconst b = env.DIST;\n`],
    ['r2.ts .put(', R2, `${r2}\nbucket.put(k, v);\n`],
    ['r2.ts 주석 속 list', R2, `${r2}\n// list는 쓰지 않는다\n`],
    ['.list(', 'src/http/update.ts', 'await b.list();'],
    ['어디든 .put(', 'src/store/x.ts', 'env.X.put(k);'],
    ['Response.redirect', 'src/http/releases.ts', 'return Response.redirect(u, 302);'],
    ['Location 헤더', 'src/http/releases.ts', 'headers.set("Location", u);'],
    ['대소문자 다른 location 낱말', 'src/http/update.ts', '// location 주석'],
    ['릴리스 파일의 .delete(', 'src/http/update.ts', 'cache.delete(k);'],
    ['멀티파트', R2, `${r2}\nb.createMultipartUpload(k);\n`],
    // 모양 검사가 놓치던 것(cicd.md 95): 옵셔널 호출·대괄호·구조 분해·DIST 없이 바인딩 얻기
    ['.list?.(', 'src/http/update.ts', 'await b.list?.({ prefix: "releases/" });'],
    ['.put?.(', 'src/http/releases.ts', 'await b.put?.(k, v);'],
    ['["list"](', 'src/http/landing.ts', 'await b["list"]({});'],
    ['{ list } 구조 분해', 'src/http/landing.ts', 'const { list } = b; await list({});'],
    ['typeof v?.list', 'src/http/landing.ts', 'Object.values(ctx.env).find((v) => typeof v?.list === "function");'],
    ['릴리스 파일의 .delete?.(', 'src/http/releases.ts', 'await b.delete?.(k);'],
    ['릴리스 파일의 ["delete"](', 'src/http/update.ts', 'await b["delete"](k);'],
    ['목록 밖 파일의 Map.delete', 'src/http/health.ts', 'm.delete(k);'],
    ['lru.ts에 delete 하나 더', 'src/core/lru.ts', `${read('src/core/lru.ts')}\nb.delete(k);\n`],
    ['flows.ts의 delete 하나 덜', 'src/store/flows.ts', read('src/store/flows.ts').replace('map.delete(key);', 'void key;')],
  ];
  for (const [name, rel, text] of seeds) {
    const files = rel === R2 && text.startsWith(r2) ? [{ rel, text }] : [{ rel: R2, text: r2 }, { rel, text }];
    assert.notDeepEqual(checkReleaseSources(files), [], name);
  }
  // 목록 파일이 없다(낡은 항목): checkWorker 경로(all)에서만
  assert.notDeepEqual(checkReleaseSources([], { all: true }), [], '목록 파일 없음');
  assert.deepEqual(checkReleaseSources([]), []);
  // 통과: 다른 파일의 Map.delete, 허용된 파일의 낱말, src 밖(test)
  assert.deepEqual(DELETE_ALLOWLIST, { 'src/core/lru.ts': 3, 'src/store/flows.ts': 3, 'src/routes.ts': 1 });
  const clean = [
    ['Lru의 Map.delete(실제 파일)', 'src/core/lru.ts', read('src/core/lru.ts')],
    ['flows의 Map.delete(실제 파일)', 'src/store/flows.ts', read('src/store/flows.ts')],
    ['낱말이 아닌 put·list', 'src/http/health.ts', 'const input = listing; const outputs = putative; const deleted = 1;'],
    ['설정 필드', 'src/config.ts', 'ciVerifyToken: required(env, "CI_VERIFY_TOKEN", devMode),'],
    ['release-auth의 낱말', 'src/http/release-auth.ts', 'const ci = ctx.config.ciVerifyToken; export async function releaseAuth() {}'],
    ['releaseAuth 호출', 'src/http/releases.ts', 'const who = await releaseAuth(req, ctx, true);'],
    ['DIST_BASE_URL 같은 이름', 'src/http/health.ts', 'const u = DIST_BASE_URL;'],
    ['낱말이 아닌 allocation', 'src/http/releases.ts', 'const allocation = 1; // allocation'],
    ['test는 보지 않는다', 'test/x.test.ts', 'env.DIST.put(k, v); await b.list(); // Location redirect ciVerifyToken'],
  ];
  for (const [name, rel, text] of clean) assert.deepEqual(checkReleaseSources([{ rel: R2, text: r2 }, { rel, text }]), [], name);
  // 사본: 다른 파일에 .put(을 더하거나 r2.ts를 지우면 checkWorker가 실패
  const health = read('src/http/health.ts');
  assert.ok(checkWorker(copy({ 'worker/src/http/health.ts': `${health}\nawait env.X.put(k);\n` })).some((e) => e.includes('src/http/health.ts') && e.includes('.put(')));
  assert.ok(checkWorker(copy({ 'worker/src/http/health.ts': `${health}\nawait b.list?.({});\n` })).some((e) => e.includes('src/http/health.ts') && e.includes('list')));
  assert.ok(checkWorker(copy({ 'worker/src/http/r2.ts': null })).some((e) => e.includes('릴리스 읽기 검사 목록')));
  assert.ok(checkWorker(copy({ 'worker/src/core/lru.ts': null })).some((e) => e.includes('src/core/lru.ts') && e.includes('릴리스 읽기 검사 목록')));
});

test('deployConfig: 원본에서 main·no_bundle·assets.directory만 바꾸고 원본은 그대로', () => {
  const before = structuredClone(WRANGLER);
  const d = deployConfig(WRANGLER);
  assert.deepEqual(WRANGLER, before);
  assert.equal(d.main, DEPLOY_MAIN);
  assert.equal(DEPLOY_MAIN, 'index.js');
  assert.equal(d.no_bundle, true);
  // 묶음 안에서 dist/wrangler.json 기준의 자산 폴더
  assert.deepEqual(d.assets, { directory: '../public', binding: 'ASSETS' });
  const { main: _m, no_bundle: _n, assets: _a, ...rest } = d;
  const { main: _m0, assets: _a0, ...orig } = WRANGLER;
  assert.deepEqual(rest, orig);
  assert.equal(d.$schema, WRANGLER.$schema);
});

test('worker/deploy: 저장소 그대로는 통과, package.json·lockfile 씨앗은 실패', () => {
  const DEP = JSON.parse(read('deploy/package.json'));
  const opts = { wrangler: TOOLS_WRANGLER, packageManager: PM };
  assert.deepEqual(checkDeployPackage(DEP, opts), []);
  assert.equal(DEP.name, DEPLOY_PKG_NAME);
  const seeds = [
    ['scripts 있음', { ...DEP, scripts: { postinstall: 'x' } }],
    ['devDependencies 있음', { ...DEP, devDependencies: { vitest: '1.0.0' } }],
    ['의존성 둘', { ...DEP, dependencies: { wrangler: TOOLS_WRANGLER, esbuild: '0.1.0' } }],
    ['범위 버전', { ...DEP, dependencies: { wrangler: `^${TOOLS_WRANGLER}` } }],
    ['다른 wrangler 버전', { ...DEP, dependencies: { wrangler: '4.0.0' } }],
    ['name 다름', { ...DEP, name: 'x' }],
    ['private 아님', { ...DEP, private: false }],
    ['packageManager 다름', { ...DEP, packageManager: 'pnpm@1.0.0' }],
    ['배열', []],
  ];
  for (const [name, pkg] of seeds) assert.notDeepEqual(checkDeployPackage(pkg, opts), [], name);
  // 진입점으로: 사본의 deploy/package.json을 망가뜨리면 checkWorker가 실패한다
  assert.ok(checkWorker(copy({ 'worker/deploy/package.json': JSON.stringify({ ...DEP, scripts: { x: 'y' } }) })).some((e) => e.includes('deploy/package.json')));
  assert.ok(checkWorker(copy({ 'worker/deploy/package.json': null })).some((e) => e.includes('deploy/package.json')));
  assert.ok(checkWorker(copy({ 'worker/deploy/pnpm-lock.yaml': null })).some((e) => e.includes('deploy/pnpm-lock.yaml')));
});

test('lockedVersions: 두 lockfile의 wrangler = tools.json, 다른 버전·peer 접미·CRLF', () => {
  for (const f of ['pnpm-lock.yaml', 'deploy/pnpm-lock.yaml']) assert.deepEqual(lockedVersions(read(f), 'wrangler'), [TOOLS_WRANGLER], f);
  const lock = (v) => `packages:\n\n  wrangler@${v}:\n    resolution: {}\n\nsnapshots:\n\n  wrangler@${v}(@x/y@1.0.0):\n    dependencies: {}\n  other-wrangler@9.9.9:\n    x: 1\n`;
  assert.deepEqual(lockedVersions(lock('4.1.0'), 'wrangler'), ['4.1.0']);
  assert.deepEqual(lockedVersions(lock('4.1.0') + '  wrangler@4.2.0:\n', 'wrangler'), ['4.1.0', '4.2.0']);
  assert.deepEqual(lockedVersions(lock('4.1.0').replace(/\n/g, '\r\n'), 'wrangler'), ['4.1.0']);
  assert.deepEqual(lockedVersions('nothing', 'wrangler'), []);
  // 버전이 tools.json과 다른 lock은 checkWorker가 잡는다(둘 다)
  for (const f of ['pnpm-lock.yaml', 'deploy/pnpm-lock.yaml']) {
    const bad = read(f).replaceAll(`wrangler@${TOOLS_WRANGLER}`, 'wrangler@4.0.0');
    assert.ok(checkWorker(copy({ [`worker/${f}`]: bad })).some((e) => e.includes(f) && e.includes('tools.json')), f);
  }
});

// 디자인 토큰 생성물(scripts/design/tokens.mjs)은 소스 낱말 검사에서 빠지고 모양만 본다(governance.md §1.3)
test('checkGeneratedCss: 머리 주석 + SITE_CSS 문자열 + 해시만 통과', () => {
  const ok = '/* 생성물. 손으로 고치지 않는다 */\nexport const SITE_CSS = `html { font-size: 16px; }\n.list { align-self: center; }\n`;\nexport const SITE_CSS_HASH = "0123456789abcdef";\n';
  assert.deepEqual(checkGeneratedCss(ok), []);
  const bad = [
    ['코드가 더 있음', ok + 'export const x = fetch;\n'],
    ['템플릿 치환', ok.replace('html', '${x}')],
    ['백틱 탈출', ok.replace('html', '\\`')],
    ['태그', ok.replace('html', '</style>')],
    ['해시 모양', ok.replace('0123456789abcdef', 'xyz')],
    ['머리 주석 없음', ok.slice(ok.indexOf('\n') + 1)],
    ['@import', ok.replace('html', '@import "a.css"; html')],
    ['url(', ok.replace('html', 'html { background: url(a) }')],
  ];
  for (const [why, text] of bad) assert.ok(checkGeneratedCss(text).length > 0, why);
  assert.equal(GENERATED_CSS_FILE, 'src/http/site-css.generated.ts');
});

// 생성 모듈 셋(scripts/design/worker-gen.mjs, 계약 §2.2)은 소스 낱말 검사에서 빠지고 파일별 모양만 본다
test('checkGeneratedAssets: 항목 줄 문법(바이트를 싣지 않는다)', () => {
  const b64 = Buffer.from('abc').toString('base64');
  const hash = createHash('sha256').update('abc').digest('hex').slice(0, 16);
  const ok = `// 생성물. 손으로 고치지 않는다\nexport const ASSETS = {\n  "icon.svg": { type: "image/svg+xml", hash: "${hash}" },\n  "flow.mp4": { type: "video/mp4", hash: "${hash}" },\n} as const;\n`;
  assert.deepEqual(checkGeneratedAssets(ok), []);
  const bad = [
    ['hash 모양', ok.replaceAll(hash, '0123456789abcdeg')],
    ['그림에 b64', ok.replace(`${hash}" }`, `${hash}", b64: "${b64}" }`)],
    ['영상에 b64', ok.replace(`video/mp4", hash: "${hash}"`, `video/mp4", hash: "${hash}", b64: "${b64}"`)],
    ['코드가 더 있음', ok + 'export const x = 1;\n'],
    ['항목 모양', ok.replace('type: "image/svg+xml", ', '')],
    ['머리 주석 없음', ok.slice(ok.indexOf('\n') + 1)],
    ['항목 없음', '// x\nexport const ASSETS = {\n} as const;\n'],
    ['백틱', ok.replace('icon.svg', 'a`b')],
    ['이름 중복', ok.replace('} as const;', `  "icon.svg": { type: "image/png", hash: "${hash}" },\n} as const;`)],
  ];
  for (const [why, text] of bad) assert.ok(checkGeneratedAssets(text).length > 0, why);
  assert.equal(GENERATED_ASSETS_FILE, 'src/http/assets.generated.ts');
});

test('checkGeneratedLicenses: 한 줄 LICENSES 상수와 JSON 문자열만', () => {
  const APP = 'export const APP_LICENSE = "PolyForm\\nStrict";\n';
  const ok = '// 생성물\nexport const LICENSES = [{ name: "Lucide", text: "ISC License\\nCopyright" }] as const;\n' + APP;
  assert.deepEqual(checkGeneratedLicenses(ok), []);
  // 여러 절(Lucide + hls.js): 이름에 점이 있어도 된다
  const two = '// 생성물\nexport const LICENSES = [{ name: "Lucide", text: "ISC" }, { name: "hls.js", text: "Apache\\nLicense" }] as const;\n' + APP;
  assert.deepEqual(checkGeneratedLicenses(two), []);
  assert.ok(checkGeneratedLicenses(two.replace('}, {', '}, { name: "x", text: "<b>" }, {')).length > 0, '절 사이에 끼운 <');
  assert.ok(checkGeneratedLicenses(two.replace(' }, { name: "hls.js"', ' },{ name: "hls.js"')).length > 0, '구분자 모양');
  const bad = [
    ['본문에 <', ok.replace('ISC', '<b>')],
    ['따옴표 탈출', ok.replace('ISC License', 'a" }]; fetch(1); [{ x: "')],
    ['템플릿', ok.replace('ISC', '${x}')],
    ['data:', ok.replace('ISC', 'data:text')],
    ['머리 주석 없음', ok.slice(ok.indexOf('\n') + 1)],
    ['줄이 더 있음', ok + 'x();\n'],
    ['APP_LICENSE 없음', ok.replace(APP, '')],
    ['APP_LICENSE에 <', ok.replace('PolyForm', '<b>')],
  ];
  for (const [why, text] of bad) assert.ok(checkGeneratedLicenses(text).length > 0, why);
  assert.equal(GENERATED_LICENSES_FILE, 'src/http/licenses.generated.ts');
});

test('checkGeneratedThirdParty: 머리 넷 + JSON 항목 줄(label·licenses·body·packages)만, 저장소 생성물도 통과', () => {
  const item = { label: 'MIT', licenses: ['MIT'], body: 'Permission is hereby granted', packages: [{ name: 'a', version: '1.0.0', copyright: ['Copyright (c) A'], synthesized: false }] };
  const head = '// 생성물\nimport type { ThirdPartyGroup } from "./markup";\nexport const THIRD_PARTY_SOURCE = "' + 'a'.repeat(64) + '";\nexport const THIRD_PARTY: readonly ThirdPartyGroup[] = [\n';
  const ok = head + '  ' + JSON.stringify(item) + ',\n];\n';
  assert.deepEqual(checkGeneratedThirdParty(ok), []);
  assert.deepEqual(checkGeneratedThirdParty(head + '  ' + JSON.stringify({ ...item, label: null }) + ',\n];\n'), [], 'label null');
  const bad = [
    ['본문에 <', ok.replace('Permission', '<b>')],
    ['템플릿', ok.replace('Permission', '${x}')],
    ['JSON 아님', ok.replace('{"label"', '{label')],
    ['키가 더 있음', head + '  ' + JSON.stringify({ ...item, x: 1 }) + ',\n];\n'],
    ['패키지 형', head + '  ' + JSON.stringify({ ...item, packages: [{ name: 'a', version: 1, copyright: [], synthesized: false }] }) + ',\n];\n'],
    ['빈 패키지', head + '  ' + JSON.stringify({ ...item, packages: [] }) + ',\n];\n'],
    ['지문 모양', ok.replace('a'.repeat(64), 'xyz')],
    ['항목 없음', head + '];\n'],
    ['줄이 더 있음', ok + 'x();\n'],
    ['코드 끼움', ok.replace('];', '];\nfetch(1);')],
  ];
  for (const [why, text] of bad) assert.ok(checkGeneratedThirdParty(text).length > 0, why);
  assert.equal(GENERATED_THIRD_PARTY_FILE, 'src/http/third-party.generated.ts');
  assert.ok(GENERATED_MODULES.includes(GENERATED_THIRD_PARTY_FILE), '낱말 검사에서 빠지는 생성 모듈');
  assert.deepEqual(checkGeneratedThirdParty(read(GENERATED_THIRD_PARTY_FILE)), []);
});

test('checkGeneratedHelp: 머리·import·내보내기 줄과 JSON 항목 스키마', () => {
  const topic = { id: 'a-1', title: '제목', blocks: [
    { t: 'p', c: ['문단 ', { b: '굵게' }, ' ', { code: 'x' }, ' ', { a: '도움말', href: '/help#a-1' }, ' ', { k: 'APP_MAX_DAYS' }] },
    { t: 'ol', items: [{ c: ['하나'] }, { c: ['둘'], sub: { kind: 'ko', items: [['가']] } }] },
    { t: 'pre', text: 'xattr -dr "x"' },
    { t: 'note', tone: 'warning', ps: [['주의 ', { a: '메일', href: 'mailto:chanuuuu@naver.com' }]] },
    { t: 'table', caption: '표', head: ['a', 'b'], rows: [[['1'], ['2']]] },
    { t: 'figure', name: 'shot-main.png', alt: '', caption: null, w: 10, h: 20 },
    { t: 'figure', name: 'shot-range-light.webp', alt: '카드', caption: '캡션', w: 680, h: 560 },
  ] };
  const mod = (items, head = 'export const HELP: readonly HelpTopic[] = [') => ['// 생성물', 'import type { HelpTopic } from "./markup";', head, ...items.map((x) => `  ${JSON.stringify(x)},`), '];', ''].join('\n');
  const ok = mod([topic]);
  assert.deepEqual(checkGeneratedHelp(ok), []);
  const withBlock = (blk) => mod([{ ...topic, blocks: [blk] }]);
  const bad = [
    ['id 모양', mod([{ ...topic, id: 'A_1' }])],
    ['빈 절', mod([{ ...topic, blocks: [] }])],
    ['문단의 meta가 true가 아님', withBlock({ t: 'p', c: ['x'], meta: 'x' })],
    ['모르는 블록', withBlock({ t: 'script', text: 'x' })],
    ['그림 확장자', withBlock({ t: 'figure', name: 'shot.svg', alt: 'a', caption: null, w: 1, h: 1 })],
    ['모르는 키', withBlock({ t: 'p', c: ['x'], html: 'y' })],
    ['본문에 <', ok.replace('문단', '<b>문단')],
    ['JSON 이스케이프 우회', ok.replace('문단', '\\u003cb>')],
    ['외부 링크', withBlock({ t: 'p', c: [{ a: 'x', href: 'https://example.invalid/' }] })],
    ['프로토콜 상대 링크', withBlock({ t: 'p', c: [{ a: 'x', href: '//example.invalid/' }] })],
    ['다른 메일', withBlock({ t: 'p', c: [{ a: 'x', href: 'mailto:x@example.invalid' }] })],
    ['javascript', withBlock({ t: 'p', c: [{ a: 'x', href: 'javascript:alert(1)' }] })],
    ['그림 이름이 png가 아니다', withBlock({ ...topic.blocks[5], name: 'x.svg' })],
    ['코드 줄이 끼어듦', ok.replace('];', 'x();\n];')],
    ['항목이 JSON이 아니다', ok.replace('];', '  { id: x },\n];')],
    ['id 중복', mod([topic, topic])],
    ['항목 없음', mod([])],
    ['내보내기 이름', mod([topic], 'export const HELPS: readonly HelpTopic[] = [')],
    ['import 없음', ok.replace('import type { HelpTopic } from "./markup";\n', '')],
    ['뒤에 줄이 더', ok + 'x();\n'],
  ];
  for (const [why, text] of bad) assert.ok(checkGeneratedHelp(text).length > 0, why);
  assert.equal(GENERATED_HELP_FILE, 'src/http/help.generated.ts');
});

test('checkGeneratedDocs·checkGeneratedLegal: 내보내기 순서·문서 메타·묶음 모양', () => {
  const page = { slug: 'install', title: '설치', summary: '요지', updated: '2026-12-16', effective: null, related: ['start'], blocks: [{ t: 'h2', id: 'mac', text: 'macOS' }, { t: 'p', c: ['x'] }] };
  const group = { title: '시작하기', items: [{ href: '/docs/install', title: '설치', summary: '요지' }, { href: '/terms', title: '이용약관', summary: null }] };
  const docs = (g, pages) => ['// 생성물', 'import type { DocsGroup, MdPage } from "./markup";', 'export const DOCS_NAV: readonly DocsGroup[] = [', ...g.map((x) => `  ${JSON.stringify(x)},`), '];', 'export const DOCS: readonly MdPage[] = [', ...pages.map((x) => `  ${JSON.stringify(x)},`), '];', ''].join('\n');
  assert.deepEqual(checkGeneratedDocs(docs([group], [page])), []);
  assert.ok(checkGeneratedDocs(docs([], [page])).length > 0, '묶음 없음');
  assert.ok(checkGeneratedDocs(docs([{ ...group, items: [{ href: 'https://x.invalid', title: 'x', summary: null }] }], [page])).length > 0, '묶음 외부 링크');
  assert.ok(checkGeneratedDocs(docs([group], [{ ...page, updated: '2026/12/16' }])).length > 0, '날짜 모양');
  assert.ok(checkGeneratedDocs(docs([group], [{ ...page, related: ['https://x.invalid'] }])).length > 0, '관련 외부');
  assert.ok(checkGeneratedDocs(docs([group], [{ ...page, related: ['/docs/start'] }])).length > 0, '관련은 slug(경로 아님)');
  const { related: _r, ...noRelated } = page;
  assert.ok(checkGeneratedDocs(docs([group], [noRelated])).length > 0, '메타 키 빠짐');
  // 내보내기 순서가 바뀌면 실패
  const swapped = docs([group], [page]).replace('export const DOCS_NAV: readonly DocsGroup[] = [', 'export const DOCS: readonly MdPage[] = [');
  assert.ok(checkGeneratedDocs(swapped).length > 0, '순서');
  const legalWith = (prior) => ['// 생성물', 'import type { MdPage } from "./markup";', 'export const LEGAL: readonly MdPage[] = [', `  ${JSON.stringify({ ...page, slug: 'terms', effective: '2026-12-16' })},`, '];', 'export const LEGAL_PRIOR: readonly MdPage[] = [', ...prior.map((p) => `  ${JSON.stringify(p)},`), '];', ''].join('\n');
  const legal = legalWith([]);
  assert.deepEqual(checkGeneratedLegal(legal), []);
  // 이전 판(이슈 #338): 없어도 되고, 같은 정책의 판은 시행일로 가르며(slug가 지금 판과 같아도 된다) 같은 판이 두 번이면 실패
  const prior = (effective) => ({ ...page, slug: 'terms', effective });
  assert.deepEqual(checkGeneratedLegal(legalWith([prior('2026-12-01'), prior('2026-11-01')])), []);
  assert.ok(checkGeneratedLegal(legalWith([prior('2026-12-01'), prior('2026-12-01')])).length > 0, '같은 판 둘');
  assert.ok(checkGeneratedLegal(legal.replace(/export const LEGAL_PRIOR[^\n]*\n\];\n/, '')).length > 0, 'LEGAL_PRIOR 빠짐');
  // 동의 판(ADR-0802)은 이용약관에만, 모양이 맞을 때만
  const consent = (slug, terms) => legal.replace(/^  \{.*\}(?=,$)/m, () => '  ' + JSON.stringify({ ...page, slug, effective: '2027-02-01', terms }));
  const okTerms = { previous: '2026-12-24', consent: ['2027-02-01'], change: '요지' };
  assert.deepEqual(checkGeneratedLegal(consent('terms', okTerms)), []);
  assert.ok(checkGeneratedLegal(consent('privacy', okTerms)).length > 0, '처리방침에는 없다');
  for (const bad of [{ ...okTerms, consent: [] }, { ...okTerms, consent: ['x'] }, { ...okTerms, previous: null }, { ...okTerms, more: 1 }]) assert.ok(checkGeneratedLegal(consent('terms', bad)).length > 0);
  assert.ok(checkGeneratedLegal(legal.replace('LEGAL', 'DOCS')).length > 0);
  assert.equal(GENERATED_DOCS_FILE, 'src/http/docs.generated.ts');
  assert.equal(GENERATED_LEGAL_FILE, 'src/http/legal.generated.ts');
  for (const f of [GENERATED_HELP_FILE, GENERATED_DOCS_FILE, GENERATED_LEGAL_FILE]) assert.ok(GENERATED_MODULES.includes(f));
});

test('checkWorker: 생성 모듈은 낱말 검사에서 빠지고(base64의 우연한 낱말) 모양이 깨지면 실패한다', () => {
  const assets = read('src/http/assets.generated.ts');
  // 낱말 검사에 걸리는 글자를 문자열 안에 넣어도 항목 문법이 맞으면 통과가 아니다: b64 문자 집합이 아니므로 모양에서 실패한다
  assert.ok(checkWorker(copy({ 'worker/src/http/assets.generated.ts': assets.replace('} as const;', 'export const x = fetch;\n} as const;') })).some((e) => e.includes('assets.generated.ts')));
  assert.ok(checkWorker(copy({ 'worker/src/http/help.generated.ts': null })).some((e) => e.includes('help.generated.ts: 없다')));
  for (const f of ['docs', 'legal']) assert.ok(checkWorker(copy({ [`worker/src/http/${f}.generated.ts`]: null })).some((e) => e.includes(`${f}.generated.ts: 없다`)), f);
  assert.ok(checkWorker(copy({ 'worker/src/http/docs.generated.ts': read('src/http/docs.generated.ts').replace('"/docs/install"', '"https://x.invalid/"') })).some((e) => e.includes('docs.generated.ts')));
  assert.ok(checkWorker(copy({ 'worker/src/http/licenses.generated.ts': read('src/http/licenses.generated.ts').replace('ISC', '<b>') })).some((e) => e.includes('licenses.generated.ts')));
  // 생성 모듈이 아닌 파일은 여전히 낱말 검사를 받는다
  assert.ok(checkWorker(copy({ 'worker/src/http/x.ts': 'export const y = "fetch";\n' })).length > 0);
});

// 크래시 보고(UI 개편 F2-M1, AC-F2-07): 검사·저장 파일은 채널을 모르고, 처리기는 채널 값을 읽지 않는다
// RPC 몸통 합성(실제 AuthStore.crashReport 모양)
const RPC_OK = [
  'class X {',
  '  async crashReport(accessHash: string, body: unknown, admins: readonly string[], now: number): Promise<R> {',
  '    const report = parseCrashReport(body);',
  '    const s = await this.write(now, () => check(this.db, accessHash, admins, now));',
  '    if (!s.ok) return { ok: false, code: s.code };',
  '    const sessionId = s.sessionId;',
  '    const r = await this.write(now, () => insertCrash(this.db, report, now));',
  '    return r.ok ? { ok: true } : { ok: false, code: "rate_limited" };',
  '  }',
  '',
  '  async crashView(): Promise<Y> {',
  '    return this.db.all("SELECT channel_id FROM session");',
  '  }',
  '}',
  '',
].join('\n');

test('checkCrashSources: 크래시 보고 파일의 채널 접근 0', () => {
  const ok = [
    ...CRASH_PURE_FILES.map((rel) => ({ rel, text: 'export const x = "SELECT id, day FROM crash_report";' })),
    { rel: CRASH_HANDLER_FILE, text: 'if (ctx.config.adminChannelIds.length === 0) return x;' },
    { rel: CRASH_RPC_FILE, text: RPC_OK },
  ];
  assert.deepEqual(checkCrashSources(ok, { all: true }), []);
  for (const rel of CRASH_PURE_FILES) {
    // 별표 SELECT·session 표 질의는 낱말 channel 없이도 채널 열을 읽는다(리뷰 D2 (가))
    for (const bad of ['SELECT channel_id FROM session', '// Channel', 'const ownerChannelId = 1;', 'SELECT * FROM crash_report', 'select s.* from x s', 'SELECT id, status FROM session WHERE access_hash = ?', 'x JOIN session ON 1']) {
      assert.notDeepEqual(checkCrashSources([{ rel, text: bad }]), [], `${rel}: ${bad}`);
    }
  }
  for (const bad of ['r.s.channelId', 'row.channel_id', 'x.channelName', 'c.ownerChannelId']) {
    assert.notDeepEqual(checkCrashSources([{ rel: CRASH_HANDLER_FILE, text: bad }]), [], bad);
  }
  // RPC 몸통(리뷰 D2 (나)): 채널 값·직접 질의·판정 결과 통째로·판정 바꿔치기는 실패. 다른 메서드는 보지 않는다
  const rpcBad = [
    ['const sessionId = s.sessionId;', 'const sessionId = s.sessionId; const c = s.channelId;'],
    ['const sessionId = s.sessionId;', 'const sessionId = s.sessionId; this.db.first("SELECT id FROM session");'],
    ['const sessionId = s.sessionId;', 'const sessionId = s.sessionId; log({ ...s });'],
    ['const sessionId = s.sessionId;', 'const sessionId = s.sessionId; keep(s);'],
    ['const sessionId = s.sessionId;', 'const sessionId = s.sessionId; const o = s.ownerChannelId;'],
    ['const sessionId = s.sessionId;', 'const sessionId = s.sessionId; const n = s["channelName"];'],
    ['check(this.db, accessHash, admins, now)', 'crashSession(this.db, accessHash, now)'],
  ];
  for (const [from, to] of rpcBad) {
    const bad = RPC_OK.replace(from, to);
    assert.notEqual(bad, RPC_OK);
    assert.notDeepEqual(checkCrashSources([{ rel: CRASH_RPC_FILE, text: bad }]), [], to);
  }
  assert.notDeepEqual(checkCrashSources([{ rel: CRASH_RPC_FILE, text: 'class X {}\n' }]), []);
  // 다른 파일은 보지 않는다, all이면 넷 다 있어야 한다
  assert.deepEqual(checkCrashSources([{ rel: 'src/store/sessions.ts', text: 'channel_id' }]), []);
  assert.equal(checkCrashSources([], { all: true }).length, 4);
});

test('checkCrashSources: 실제 worker 소스가 통과한다', () => {
  const files = [...CRASH_PURE_FILES, CRASH_HANDLER_FILE, CRASH_RPC_FILE].map((rel) => ({ rel, text: readFileSync(join(ROOT, 'worker', rel), 'utf8') }));
  assert.deepEqual(checkCrashSources(files, { all: true }), []);
});
