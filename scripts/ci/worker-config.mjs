#!/usr/bin/env node
// worker/ 불변식 검사(docs/design/worker.md §13.2, cicd.md 구현 중 변경 83·85·86). 의존성 없는 Node라 worker gate에서
// pnpm install보다 먼저 돌고(allowBuilds를 넓힌 변경이 설치 스크립트를 돌리기 전에 멈춘다), worker/node_modules가 없는
// scripts (windows) 작업에서도 돈다(테스트는 worker-config.test.mjs).
//
//   node scripts/ci/worker-config.mjs [--root <dir>]                    # 원본: wrangler.jsonc·package.json·.dev.vars.example·소스
//   node scripts/ci/worker-config.mjs --dist [--root <dir>]             # worker gate의 pnpm build(deploy --dry-run) 뒤 산출물
//   node scripts/ci/worker-config.mjs --sentinel plant|check [--root …]  # (CI만) 가짜 비밀값 파일 씨앗을 심고 새지 않았는지 본다
//
// 이 스크립트는 worker/의 비밀값 파일(.dev.vars, 1Password FIFO 마운트)을 열지 않는다: 이름을 정해 읽는 파일과 src/·test/·
// scripts/ 아래의 일반 파일만 읽고, 그림자 설정은 있는지만 본다. --sentinel은 CI(CI=true)에서만 움직이고 그 파일을 읽지 않는다
// (plant는 O_EXCL로 만들어 무엇이든 이미 있으면 열지 않고 실패한다). 검사 목록:
//   wrangler.jsonc  최상위 키 허용 목록. account_id·routes·route·zone_id·zone_name·custom_domain·migrations·env는 어디에도 없다.
//                   workers_dev true·preview_urls false·send_metrics false, DO는 exports(AuthStore, sqlite)와 바인딩 AUTH만,
//                   R2는 DIST 하나, vars는 운영 치지직 주소 두 개뿐(PUBLIC_ORIGIN·START_RATE_10M·BUILD_ID·비밀값 없음),
//                   observability.logs.invocation_logs false(요청 URL에 OAuth code·state가 실린다).
//   그림자 파일     worker/에 wrangler.json·wrangler.toml(wrangler가 jsonc보다 먼저 고른다)·.wrangler/deploy/config.json
//                   (리디렉트)·worker-configuration.d.ts(wrangler dev가 이 파일이 있으면 env 파일 없이 타입을 다시 만들며
//                   실제 비밀값 파일을 연다, worker.md 구현 중 변경 9)·vitest.config.ts 밖의 vite/vitest 설정이 없다.
//   package.json    런타임 의존성 0, devDependencies 정확 고정, wrangler = tools.json, packageManager = app/package.json,
//                   @playwright/test = tools.json playwright = app/package.json의 @playwright/test(design-worker, governance §2.6b).
//                   알려진 스크립트(check·test·build·dev·e2e·dev:real)는 글자 그대로(EXPECTED_SCRIPTS). 모든 스크립트에서:
//                   실제 비밀값 파일 이름과 dev:real 호출은 dev:real 밖에 없다, wrangler(경로·@버전·.js 포함)는 dev·types·deploy만이고 늘
//                   --config wrangler.jsonc, dev·types는 --env-file(값은 .dev.vars.example, dev:real만 .dev.vars),
//                   dev는 --port 8787, deploy는 --dry-run, --env 금지, types는 출력 경로 worker-env.d.ts가 바로 뒤.
//                   vitest는 --config·--root를 쓰지 않는다(vitest.config.ts만 검사된다). --flag=값은 --flag 값으로 본다.
//   E2E 소스        worker/scripts·worker/test 원문(주석 포함)에 원격 R2 플래그·낱말 bulk(숨은 묶음 put)·로그 등급 플래그가 없고,
//                   E2E 파일 넷(E2E_FILES)이 있다. worker.md 구현 중 변경 40·41, cicd.md 100.
//   pnpm-workspace.yaml  설치 스크립트 허용(allowBuilds)은 esbuild·workerd만.
//   .dev.vars.example    키 집합 = src/config.ts CONFIG_KEYS, 값은 자리표시(루프백·dev- 접두·합성 채널 ID, CHZZK_REDIRECT_URI는 정확히
//                        http://localhost:8787/auth/callback).
//   vitest.config.ts     주석을 지운 코드의 cloudflareTest({ wrangler: { … } }) 안에 environment "example" 하나와
//                        configPath ./wrangler.jsonc(vitest가 실제 비밀값 파일 대신 .dev.vars.example을 읽는다,
//                        worker.md 구현 중 변경 5), .dev.vars.example 바인딩.
//   소스            console.은 src/core/log.ts에서만, src/core/log를 값으로 import하는 곳은 LOG_IMPORTERS(routes.ts·store/AuthStore.ts)뿐
//                   (나머지는 import type, worker.md 구현 중 변경 43), CI_VERIFY_TOKEN은 src/config.ts·src/http/release-auth.ts에서만,
//                   src·test·scripts·e2e(design-worker)·설정에 실제 비밀값 파일 이름이 나오지 않는다(사용자가 직접 돌리는 scripts/channel-id-check.mjs·scripts/code-binding-check.mjs만 예외).
//   core 순수성     src/core/**의 원문 전체(주석 포함)에 cloudflare:(타입 import 포함)·../가 든 문자열(바깥 import)·전역 fetch·
//                   Date.now가 없다. src/** 전체에 Math.random이 없다(난수는 crypto). worker.md 구현 중 변경 15.
//   store 순수성    src/**에서 sql.exec는 src/store/db.ts에만, transactionSync(async …)는 어디에도 없다. src/store/** 중
//                   AuthStore.ts가 아닌 파일의 원문에 async·await·cloudflare:·시각 함수(core와 같은 네 모양)가 없다. worker.md 구현 중 변경 21.
//   raw 허용 목록   src/**의 raw 식별자 토큰 수(주석·문자열·별칭 포함)가 RAW_ALLOWLIST(파일별 정확한 수)와 같다(목록 밖 파일은 0).
//   html 호출형·인라인  src/**(src/core/html.ts 밖)의 원문(주석 포함)에서 낱말 html은 태그드 템플릿(html`)·core/html 이름 import
//                   선언·<html·</html·doctype html·text/html에만 있고(낱말 수 0, html as 별칭 없음), src/** 전체에 import * as·
//                   export *·<script·<style·style= 속성(따옴표 없는 값 포함)이 없다(CSP, 스크립트 0개). worker.md 구현 중 변경 39, cicd.md 99.
//   바깥 요청       src/**의 원문(주석 포함)에서 낱말 fetch 수(deps.fetch·속성 키 fetch:는 빼고)가 OUTBOUND_ALLOWLIST와 같다
//                   (src/http/auth.ts 1개, 목록 밖 파일은 0). globalThis·self·Reflect·Function·eval·동적 import(·WebSocket·
//                   cloudflare:sockets는 src/** 어디에도 없다. worker.md 구현 중 변경 27 (자)·28, cicd.md 92·93.
//   릴리스 읽기     src/**의 원문(주석 포함): 낱말 ciVerifyToken은 src/config.ts·src/http/release-auth.ts에만, releaseAuth는
//                   release-auth.ts·releases.ts·update.ts에만, R2 바인딩 이름(DIST)은 R2_ALLOWLIST(src/http/r2.ts 1개)에만.
//                   어디에도 낱말 put·list·멀티파트 업로드가 없고(Worker는 R2를 읽기만, list는 요청 경로에서 0회), 낱말 delete 수는
//                   DELETE_ALLOWLIST(Map.delete 파일, 목록 밖 0)와 같다. 릴리스 네 파일(r2·release-auth·releases·update)에는
//                   Location·redirect(대소문자 무시)가 없다(3xx 0건). worker.md 구현 중 변경 31 (차), cicd.md 94·95.
//   크래시 보고     src/core/crash.ts·src/store/crash.ts의 원문(주석 포함)에 낱말 조각 channel(대소문자 무시)이 0개, src/http/crash.ts에 채널 값 이름
//                   (channelId·channel_id·channelName·channel_name·ownerChannelId)이 0개(처리기의 채널 열 접근 0, DC-F2.8, worker.md 구현 중 변경 123).
//   deploy/         배포용 wrangler(worker/deploy, W8 worker-bundle이 --ignore-scripts로 깔아 묶음에 넣는다): package.json은 허용 목록
//                   키(name·private·packageManager·dependencies)와 의존성 wrangler 하나(= tools.json), 두 lockfile(worker·deploy)의
//                   wrangler 버전이 tools.json과 같다. pnpm-workspace.yaml은 overrides만. deploy/는 소스 검사(listFiles) 대상이 아니다(코드가 없다).
//   생성 CSS        src/http/site-css.generated.ts(디자인 토큰 생성물)는 위 소스 검사에서 빼고 모양만 본다(checkGeneratedCss).
//   생성 모듈 셋    src/http/{assets,licenses,help}.generated.ts(worker-gen.mjs 생성물)도 소스 검사에서 빼고 파일별 모양만 본다(checkGeneratedAssets·Licenses·Help). icons.generated.ts는 소스 검사 안에 둔다.
//   --dist          dist/bundle-meta.json(esbuild metafile)의 입력이 모두 src/*.ts(런타임 의존성 0), dist/index.js 있음,
//                   dist/wrangler.json이 있으면(W8 worker-bundle이 만든다) 금지 키·vars 규칙, 그리고 원본 wrangler.jsonc에서 main
//                   (index.js)·no_bundle만 바꾼 것과 같다(deployConfig).
//   --sentinel      plant: worker/.dev.vars를 LEAK_SENTINEL 한 줄로 새로 만든다(pnpm check·vitest 전). check: 그 파일을
//                   지우고 worker-env.d.ts에 LEAK_SENTINEL이 없는지 본다(vitest 쪽은 test/bindings.test.ts의 "문자열 바인딩
//                   집합 = CONFIG_KEYS"가 잡는다). 로컬(CI 아님)에서는 아무것도 하지 않는다: 그 자리에 실제 FIFO가 있다.
// 위반이 있으면 1, 사용법 오류 2.

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEPLOY_DIR, DEPLOY_MAIN, deployConfig, parseJsonc, PUBLIC_DIR, stripJsonc } from './worker-deploy.mjs';

// 분리한 jsonc 해석·배포 설정을 다시 내보낸다(worker-config.test.mjs·worker/scripts/e2e-dev.mjs가 여기서 가져온다)
export { DEPLOY_DIR, DEPLOY_MAIN, deployConfig, parseJsonc, stripJsonc };

const ROOT_DEFAULT = join(fileURLToPath(import.meta.url), '..', '..', '..');
export const WORKER_DIR = 'worker';

// ---- 고정 값(바꾸려면 설계 문서와 함께) ----
export const WORKER_NAME = 'vod-clip-downloader';
export const DO_CLASS = 'AuthStore';
export const DO_BINDING = 'AUTH';
export const R2_BINDING = 'DIST';
export const R2_BUCKET = 'chzzk-downloader-dist';
export const DEV_PORT = '8787';
export const EXAMPLE_FILE = '.dev.vars.example';
// 실제 비밀값 파일(1Password FIFO 마운트). 이 스크립트는 이 이름을 lstat·O_EXCL 생성·unlink에만 쓴다(열지 않는다)
export const REAL_FILE = '.dev.vars';
export const CONFIG_FILE = 'wrangler.jsonc';
// wrangler types 출력. 기본 이름(worker-configuration.d.ts)을 쓰지 않는다: wrangler dev가 그 파일이 있으면 env 파일 목록 없이
// 타입을 다시 만들어 보며 실제 비밀값 파일을 연다(worker.md 구현 중 변경 9)
export const TYPES_FILE = 'worker-env.d.ts';
export const DEFAULT_TYPES_FILE = 'worker-configuration.d.ts';
// 알려진 스크립트는 글자 그대로다(바꾸려면 여기·설계 문서·FIFO 실측을 함께)
export const EXPECTED_SCRIPTS = {
  check: `wrangler types ${TYPES_FILE} --config ${CONFIG_FILE} --include-runtime=false --env-file ${EXAMPLE_FILE} && tsc --noEmit`,
  test: 'vitest run',
  build: `wrangler deploy --dry-run --config ${CONFIG_FILE} --outdir dist --metafile`,
  dev: `wrangler dev --config ${CONFIG_FILE} --port ${DEV_PORT} --env-file ${EXAMPLE_FILE}`,
  // wrangler dev E2E(worker.md 구현 중 변경 40·41). wrangler 인자는 test/e2e-lib.mjs wranglerDevArgs가 고정한다
  e2e: 'node scripts/e2e-dev.mjs',
  'dev:real': `wrangler dev --config ${CONFIG_FILE} --port ${DEV_PORT} --env-file ${REAL_FILE} --var PUBLIC_ORIGIN:http://localhost:${DEV_PORT}`,
};
// 실제 비밀값 파일을 쓰는 유일한 스크립트(사용자가 직접 돌리는 실제 치지직 로그인)
export const REAL_SCRIPT = 'dev:real';
// worker/에 있으면 안 되는 그림자 설정(있는지만 본다). wrangler는 --config가 없으면 wrangler.json → wrangler.jsonc →
// wrangler.toml 순으로 고르고 .wrangler/deploy/config.json 리디렉트를 따른다(wrangler 4.147.0 findWranglerConfig)
export const SHADOW_FILES = ['wrangler.json', 'wrangler.toml', '.wrangler/deploy/config.json', DEFAULT_TYPES_FILE];
// vitest가 고를 수 있는 다른 설정(vitest.config.ts만 검사한다)
const OTHER_VITE_CONFIG = /^(?:vite|vitest)\.(?:config|workspace)\.[cm]?[jt]s$/;
// CI 누출 씨앗(--sentinel)
export const SENTINEL_KEY = 'LEAK_SENTINEL';
export const SENTINEL_TEXT = `${SENTINEL_KEY}=leak-sentinel\n`;
// 운영 치지직 주소(공개 값). src/config.ts의 PROD_*와 같다
export const PROD_VARS = {
  CHZZK_AUTHORIZE_URL: 'https://chzzk.naver.com/account-interlock',
  CHZZK_API_BASE: 'https://openapi.chzzk.naver.com',
};
// 어디에도 있으면 안 되는 키(계정·도메인을 저장소에 묶거나, exports와 섞이는 레거시 DO 선언이거나, 환경별 절)
export const FORBIDDEN_KEYS = ['account_id', 'routes', 'route', 'zone_id', 'zone_name', 'custom_domain', 'migrations', 'env'];
// wrangler.jsonc 최상위 키 허용 목록. 새 키를 쓰면 여기와 설계 문서를 함께 고친다
export const TOP_KEYS = ['$schema', 'name', 'main', 'compatibility_date', 'compatibility_flags', 'assets', 'workers_dev', 'preview_urls', 'send_metrics', 'exports', 'durable_objects', 'r2_buckets', 'vars', 'observability'];
// 설치 스크립트를 허용하는 패키지
export const ALLOWED_BUILDS = ['esbuild', 'workerd'];
// 합성 채널 ID(testdata/README.md, public-scan HEX_ID_ALLOWLIST의 앞 넷)
export const SYNTHETIC_CHANNEL_IDS = ['a1', 'b2', 'c3', 'd4'].map((s) => s.padStart(32, '0'));
// CI 토큰을 읽어도 되는 소스(worker.md §4.5)
export const CI_TOKEN_FILES = ['src/config.ts', 'src/http/release-auth.ts'];
export const LOG_FILE = 'src/core/log.ts';
// log.ts를 값으로 import해도 되는 파일(worker.md 구현 중 변경 43): 라우터(요청마다 Ctx.log를 만든다)와 DO 경계. 핸들러는 ctx.log만 쓴다
// (quiet 경로에서는 아무것도 하지 않는다). 그 밖의 파일은 import type만 된다
export const LOG_IMPORTERS = ['src/routes.ts', 'src/store/AuthStore.ts'];
export const CORE_DIR = 'src/core/';
// DO AuthStore 경계(worker.md 구현 중 변경 21, cicd.md 89): 이 파일만 비동기·시각·cloudflare:를 쓴다. SQL은 db.ts의 Db만 실행한다
export const STORE_DIR = 'src/store/';
export const STORE_EDGE = 'src/store/AuthStore.ts';
export const SQL_FILE = 'src/store/db.ts';
// 이스케이프 없는 HTML 삽입(raw) 토큰 수를 파일별로 고정한다(worker.md §8.1, 구현 중 변경 15). 사용처를 더하면 파일과 수를 함께 올린다
// (src/core/html.ts의 1 = 함수 선언). 주석·문자열의 낱말도 센다: 사용처 변화가 늘 이 표의 diff로 리뷰에 보인다
export const RAW_ALLOWLIST = { 'src/core/html.ts': 1 };
// 랜딩 macOS 안내의 xattr 경로는 앱 이름(tauri.conf.json productName)과 같아야 한다(worker.md 구현 중 변경 45)
// macOS 격리 표시를 지우는 명령의 원천(저장소 루트 기준). 랜딩은 도움말 원천을 그대로 그리고 설치 문서도 같은 명령을 싣는다(사이트 개편 3회차)
export const LANDING_APP_NAME_FILES = ['help/install-mac.md', 'site/docs/install.md'];
// 디자인 토큰 생성기(scripts/design/tokens.mjs)가 쓰는 Worker 스타일시트 모듈(docs/design/system/governance.md §1.3). 내용은 CSS
// 문자열 상수 둘뿐이라 소스 낱말 검사(html·list·self·delete 등은 CSS 속성·선택자에 정당하게 나온다)에서 빼고, 대신 모양을
// checkGeneratedCss가 글자 그대로 본다: 머리 주석 한 줄 + SITE_CSS 백틱 문자열(백틱·백슬래시·$·<·@import·url( 없음) + 16 hex 해시.
export const GENERATED_CSS_FILE = 'src/http/site-css.generated.ts';
const GENERATED_CSS_SHAPE = /^\/\* [^\n]*\*\/\nexport const SITE_CSS = `([^`\\$<]*)`;\nexport const SITE_CSS_HASH = "[0-9a-f]{16}";\n$/;

// 생성된 스타일시트 모듈 원문 → 오류 목록(빈 배열이면 통과). 코드가 끼어들 자리가 없는 모양인지만 본다(해시 일치는 design-tokens --check)
export function checkGeneratedCss(text) {
  const m = GENERATED_CSS_SHAPE.exec(text);
  if (!m) return [`${GENERATED_CSS_FILE}: 생성물 모양이 아니다(머리 주석 + export const SITE_CSS = \`…\`; + SITE_CSS_HASH 16 hex만, 백틱·백슬래시·$·< 없음). node scripts/design/tokens.mjs로 다시 만든다`];
  const errs = [];
  for (const bad of ['@import', 'url(']) if (m[1].includes(bad)) errs.push(`${GENERATED_CSS_FILE}: SITE_CSS에 ${bad}가 있다`);
  return errs;
}

// 디자인 생성기(scripts/design/worker-gen.mjs)가 쓰는 Worker 생성 모듈(docs/design/system/governance.md §12 (e), 계약 §2.2. 문서·법률은 ADR-0039). base64·라이선스 본문·
// 도움말 글이 낱말 검사(list·put 등)에 우연히 걸리므로 소스 낱말 검사에서 빼고, 대신 모양을 줄 단위 문법으로 본다(checkGeneratedCss 선례).
// icons.generated.ts는 소스 검사 안에 둔다(path 문자열뿐이다). 원천과 같은지는 worker-gen --check가 본다(여기서는 코드가 끼어들 자리가 없는지만).
export const GENERATED_ASSETS_FILE = 'src/http/assets.generated.ts';
export const GENERATED_LICENSES_FILE = 'src/http/licenses.generated.ts';
export const GENERATED_HELP_FILE = 'src/http/help.generated.ts';
// 앱에 들어간 그 밖의 오픈소스 고지(scripts/design/third-party.mjs 생성물). 라이선스 원문이라 낱말 검사에서 빼고 줄 모양만 본다
export const GENERATED_THIRD_PARTY_FILE = 'src/http/third-party.generated.ts';

// 생성 모듈 문자열에 들어가면 안 되는 것(CSP·템플릿 우회 길): 백틱·${·<script·<style·data:·<
const GENERATED_BANNED = [
  [/`/, '백틱'],
  [/\$\{/, '${'],
  [/<script/i, '<script'],
  [/<style/i, '<style'],
  [/data:/i, 'data:'],
  [/</, '<'],
];
// JSON 문자열 리터럴(제어 문자 없음)
const JSON_STR = String.raw`"(?:[^"\\\u0000-\u001f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"`;
const HEADER_LINE = /^\/\/ [^\n]*$/;

function generatedCommon(file, text) {
  const errs = [];
  for (const [re, name] of GENERATED_BANNED) if (re.test(text)) errs.push(`${file}: ${name}이(가) 있다(생성 모듈에는 코드·마크업이 낄 자리가 없다)`);
  if (!text.endsWith('\n') || text.includes('\r')) errs.push(`${file}: 줄끝은 LF이고 파일은 줄바꿈으로 끝난다`);
  return errs;
}

// assets.generated.ts: 머리 주석 한 줄 + `export const ASSETS = {` + 항목 줄(`  "이름": { type: "image/…", hash: "<16 hex>", b64: "<base64>" },`) + `} as const;`.
// hash = SHA-256(디코드한 바이트) 앞 16 hex(다시 계산해 본다)
export function checkGeneratedAssets(text) {
  const file = GENERATED_ASSETS_FILE;
  const errs = generatedCommon(file, text);
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines.length < 4 || !HEADER_LINE.test(lines[0]) || lines[1] !== 'export const ASSETS = {' || lines.at(-1) !== '} as const;') {
    return [...errs, `${file}: 생성물 모양이 아니다(머리 주석 한 줄 + export const ASSETS = { … } as const; 만). node scripts/design/worker-gen.mjs --write assets로 다시 만든다`];
  }
  const entry = /^ {2}"([a-z0-9.-]+)": \{ type: "(image\/[a-z.+-]+|video\/mp4)", hash: "([0-9a-f]{16})"(?:, b64: "([A-Za-z0-9+/]+={0,2})")? \},$/;
  const seen = new Set();
  for (const [i, l] of lines.slice(2, -1).entries()) {
    const m = entry.exec(l);
    if (!m) {
      errs.push(`${file}:${i + 3}: 에셋 항목 줄 모양이 아니다`);
      continue;
    }
    if (seen.has(m[1])) errs.push(`${file}:${i + 3}: 에셋 이름 ${m[1]}이(가) 두 번 있다`);
    seen.add(m[1]);
    // 영상만 바이트를 싣는다. 나머지는 정적 자산(worker/public)이고 바이트와 해시는 worker-gen --check가 본다
    if ((m[4] !== undefined) !== (m[2] === 'video/mp4')) errs.push(`${file}:${i + 3}: b64는 영상(video/mp4)에만 있고 영상에는 꼭 있다`);
    if (m[4] === undefined) continue;
    if (m[4].length % 4 !== 0) errs.push(`${file}:${i + 3}: base64 길이가 4의 배수가 아니다`);
    const got = createHash('sha256').update(Buffer.from(m[4], 'base64')).digest('hex').slice(0, 16);
    if (got !== m[3]) errs.push(`${file}:${i + 3}: ${m[1]}의 hash가 바이트의 SHA-256 앞 16 hex와 다르다`);
  }
  if (seen.size === 0) errs.push(`${file}: 에셋 항목이 없다`);
  return errs;
}

// licenses.generated.ts: 머리 주석 한 줄 + 한 줄 `export const LICENSES = [{ name: "Lucide", text: "<JSON 문자열>" }, { name: "hls.js", text: … }] as const;`(절 하나 이상)
// + 한 줄 `export const APP_LICENSE = "<JSON 문자열>";`(앱 자체의 라이선스 원문, 사이트 개편)
export function checkGeneratedLicenses(text) {
  const file = GENERATED_LICENSES_FILE;
  const errs = generatedCommon(file, text);
  const entry = String.raw`\{ name: "[A-Za-z][A-Za-z. ]*", text: ${JSON_STR} \}`;
  const shape = new RegExp(String.raw`^// [^\n]*\nexport const LICENSES = \[${entry}(?:, ${entry})*\] as const;\nexport const APP_LICENSE = ${JSON_STR};\n$`);
  if (!shape.test(text)) errs.push(`${file}: 생성물 모양이 아니다(머리 주석 한 줄 + export const LICENSES = [{ name, text: JSON 문자열 }] as const; + export const APP_LICENSE = JSON 문자열; 만). node scripts/design/worker-gen.mjs --write licenses로 다시 만든다`);
  return errs;
}

// 마크다운 원천 생성 모듈 셋(help·docs·legal, scripts/design/markdown.mjs, ADR-0039): 머리 주석 한 줄 → `import type { … } from "./markup";` →
// 내보내기마다 `export const NAME: readonly TYPE[] = [` + 항목 줄(`  <JSON 한 줄>,`) + `];`. 항목 줄은 JSON.parse로 읽고 블록·인라인 스키마를 본다.
// 렌더러(markup.ts)는 모든 글자를 html 태그드 템플릿으로 이스케이프하므로, 여기서는 코드·마크업이 낄 자리와 링크가 사이트 밖으로 나가는 길만 막는다.
export const GENERATED_DOCS_FILE = 'src/http/docs.generated.ts';
export const GENERATED_LEGAL_FILE = 'src/http/legal.generated.ts';
export const GENERATED_MODULES = [GENERATED_CSS_FILE, GENERATED_ASSETS_FILE, GENERATED_LICENSES_FILE, GENERATED_HELP_FILE, GENERATED_DOCS_FILE, GENERATED_LEGAL_FILE, GENERATED_THIRD_PARTY_FILE];

// third-party.generated.ts: 머리 주석 한 줄 → `import type { ThirdPartyGroup } from "./markup";` → `export const THIRD_PARTY_SOURCE = "<64 hex>";`
// → `export const THIRD_PARTY: readonly ThirdPartyGroup[] = [` + 항목 줄(`  <JSON 한 줄>,`) + `];`. 항목은 JSON.parse로 읽어 키·형을 본다
export function checkGeneratedThirdParty(text) {
  const file = GENERATED_THIRD_PARTY_FILE;
  const errs = generatedCommon(file, text);
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (
    lines.length < 6 ||
    !HEADER_LINE.test(lines[0]) ||
    lines[1] !== 'import type { ThirdPartyGroup } from "./markup";' ||
    !/^export const THIRD_PARTY_SOURCE = "[0-9a-f]{64}";$/.test(lines[2]) ||
    lines[3] !== 'export const THIRD_PARTY: readonly ThirdPartyGroup[] = [' ||
    lines.at(-1) !== '];'
  ) {
    return [...errs, `${file}: 생성물 모양이 아니다(머리 주석 + import type + THIRD_PARTY_SOURCE + THIRD_PARTY 배열만). node scripts/design/third-party.mjs --write로 다시 만든다`];
  }
  const str = (v) => typeof v === 'string';
  const strs = (v) => Array.isArray(v) && v.every(str);
  for (const [i, l] of lines.slice(4, -1).entries()) {
    const at = `${file}:${i + 5}`;
    let g;
    try {
      if (!l.startsWith('  {') || !l.endsWith('},')) throw new Error('줄 모양');
      g = JSON.parse(l.slice(2, -1));
    } catch {
      errs.push(`${at}: 항목 줄이 JSON 한 줄이 아니다`);
      continue;
    }
    const keys = Object.keys(g).join(',');
    const pkgOk = Array.isArray(g.packages) && g.packages.length > 0 && g.packages.every((p) => Object.keys(p).join(',') === 'name,version,copyright,synthesized' && str(p.name) && str(p.version) && strs(p.copyright) && typeof p.synthesized === 'boolean');
    if (keys !== 'label,licenses,body,packages' || !(g.label === null || str(g.label)) || !strs(g.licenses) || !str(g.body) || g.body === '' || !pkgOk) errs.push(`${at}: 항목 키·형이 다르다(label·licenses·body·packages[name·version·copyright·synthesized])`);
  }
  if (lines.length === 5) errs.push(`${file}: 항목이 없다`);
  return errs;
}
// 파일 → 내보내기 [이름, 타입] 순서(이 순서 그대로 있어야 한다)
export const GENERATED_MD_EXPORTS = {
  [GENERATED_HELP_FILE]: [['HELP', 'HelpTopic']],
  [GENERATED_DOCS_FILE]: [['DOCS_NAV', 'DocsGroup'], ['DOCS', 'MdPage']],
  // LEGAL_PRIOR: 정책 이전 판(이슈 #338). slug는 그 정책의 slug이고 판은 시행일(effective)로 가른다
  [GENERATED_LEGAL_FILE]: [['LEGAL', 'MdPage'], ['LEGAL_PRIOR', 'MdPage']],
};
// 링크 주소: 사이트 안 경로(//로 시작하지 않는다)·같은 페이지 앵커·운영자 메일만(ADR-0039·0041, 저장소·외부 주소 없음)
const MD_HREF = /^(?:\/(?!\/)[a-z0-9/_.-]*(?:#[a-z0-9-]+)?|#[a-z0-9-]+|mailto:chanuuuu@naver\.com)$/;
// 바깥 주소: 처리방침의 침해 구제 기관과 국외 이전 수탁자 정책, 도움말 engine의 WebView2 쪽(UI 개편 DC-66)만(원천 검사기 scripts/design/markdown.mjs EXTERNAL과 같은 목록, 저장소 주소 없음)
const MD_EXTERNAL = ['https://www.kopico.go.kr/', 'https://privacy.kisa.or.kr/', 'https://www.spo.go.kr/', 'https://ecrm.police.go.kr/', 'https://www.cloudflare.com/privacypolicy/', 'https://www.cloudflare.com/gdpr/subprocessors/', 'https://policy.naver.com/policy/privacy.html', 'https://developer.microsoft.com/microsoft-edge/webview2/'];
const MD_ID = /^[a-z0-9][a-z0-9-]*$/;
const MD_ASSET = /^[a-z0-9][a-z0-9.-]*\.(?:png|webp|mp4)$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const keysAre = (o, req, opt = []) => Object.keys(o).every((k) => req.includes(k) || opt.includes(k)) && req.every((k) => k in o);
const isStr = (v) => typeof v === 'string';

function mdInlineErrors(v, at) {
  if (!Array.isArray(v) || v.length === 0) return [`${at}: 인라인 목록이 아니다`];
  const errs = [];
  for (const x of v) {
    if (isStr(x)) continue;
    if (!isObj(x)) errs.push(`${at}: 인라인 항목 모양이 아니다`);
    else if (keysAre(x, ['b']) || keysAre(x, ['code']) || keysAre(x, ['kbd'])) {
      if (!isStr(x.b ?? x.code ?? x.kbd)) errs.push(`${at}: 굵게·코드·키 값이 글자가 아니다`);
    } else if (keysAre(x, ['k'])) {
      if (!isStr(x.k) || !/^[A-Z][A-Z_]*$/.test(x.k)) errs.push(`${at}: 상수 이름 모양이 아니다`);
    } else if (keysAre(x, ['a', 'href'])) {
      if (!isStr(x.a) || !isStr(x.href) || !(MD_HREF.test(x.href) || MD_EXTERNAL.some((e) => x.href.startsWith(e)))) errs.push(`${at}: 링크 주소는 사이트 안 경로·앵커·운영자 메일·허용된 바깥 주소만이다: ${String(x.href)}`);
    } else errs.push(`${at}: 모르는 인라인 종류다`);
  }
  return errs;
}

function mdListErrors(o, at) {
  if (!isObj(o) || !['ul', 'ol', 'ko'].includes(o.kind) || !Array.isArray(o.items) || o.items.length === 0 || !keysAre(o, ['kind', 'items'])) return [`${at}: 하위 목록 모양이 아니다`];
  return o.items.flatMap((it) => mdInlineErrors(it, at));
}

function mdBlockErrors(blk, at) {
  if (!isObj(blk)) return [`${at}: 블록이 객체가 아니다`];
  switch (blk.t) {
    case 'h2':
    case 'h3':
      return keysAre(blk, ['t', 'id', 'text']) && MD_ID.test(blk.id) && isStr(blk.text) ? [] : [`${at}: 제목 블록 모양이 아니다`];
    case 'p':
      // meta: 버전별 바뀐 점의 날짜 줄(ADR-0815). true만 받는다
      return keysAre(blk, ['t', 'c']) || (keysAre(blk, ['t', 'c', 'meta']) && blk.meta === true) ? mdInlineErrors(blk.c, at) : [`${at}: 문단 블록 모양이 아니다`];
    case 'pre':
      return keysAre(blk, ['t', 'text']) && isStr(blk.text) ? [] : [`${at}: 코드 블록 모양이 아니다`];
    case 'ul':
    case 'ol':
      if (!keysAre(blk, ['t', 'items']) || !Array.isArray(blk.items) || blk.items.length === 0) return [`${at}: 목록 블록 모양이 아니다`];
      return blk.items.flatMap((it) =>
        isObj(it) && keysAre(it, ['c'], ['sub', 'pre']) && (it.pre === undefined || isStr(it.pre))
          ? [...mdInlineErrors(it.c, at), ...(it.sub === undefined ? [] : mdListErrors(it.sub, at))]
          : [`${at}: 목록 항목 모양이 아니다`],
      );
    case 'table': {
      const rowOk = (r) => Array.isArray(r) && r.length > 0 && r.every((c) => mdInlineErrors(c, at).length === 0);
      return keysAre(blk, ['t', 'caption', 'head', 'rows']) && isStr(blk.caption) && Array.isArray(blk.head) && blk.head.every(isStr) && Array.isArray(blk.rows) && blk.rows.length > 0 && blk.rows.every(rowOk)
        ? []
        : [`${at}: 표 블록 모양이 아니다(caption·head·rows)`];
    }
    case 'figure':
      return keysAre(blk, ['t', 'name', 'alt', 'caption', 'w', 'h']) && MD_ASSET.test(blk.name) && isStr(blk.alt) && (blk.caption === null || isStr(blk.caption)) && Number.isInteger(blk.w) && Number.isInteger(blk.h)
        ? []
        : [`${at}: 그림 블록 모양이 아니다(에셋 이름·alt·크기)`];
    case 'note':
      if (!keysAre(blk, ['t', 'tone', 'ps']) || !['info', 'warning'].includes(blk.tone) || !Array.isArray(blk.ps) || blk.ps.length === 0) return [`${at}: 콜아웃 블록 모양이 아니다`];
      return blk.ps.flatMap((c) => mdInlineErrors(c, at));
    default:
      return [`${at}: 모르는 블록 종류다: ${String(blk.t)}`];
  }
}

function mdPageErrors(v, type, at) {
  if (!isObj(v)) return [`${at}: 항목이 객체가 아니다`];
  if (type === 'DocsGroup') {
    const item = (x) => isObj(x) && keysAre(x, ['href', 'title', 'summary']) && MD_HREF.test(x.href) && isStr(x.title) && (x.summary === null || isStr(x.summary));
    return keysAre(v, ['title', 'items']) && isStr(v.title) && Array.isArray(v.items) && v.items.length > 0 && v.items.every(item) ? [] : [`${at}: 문서 묶음 모양이 아니다`];
  }
  const req = type === 'HelpTopic' ? ['id', 'title', 'blocks'] : ['slug', 'title', 'summary', 'updated', 'effective', 'related', 'blocks'];
  // 이용약관의 동의 판(ADR-0802). 다른 쪽에는 없다
  const opt = v.slug === 'terms' ? ['terms'] : [];
  if (!keysAre(v, req, opt)) return [`${at}: ${type} 키 모양이 아니다`];
  const id = v.id ?? v.slug;
  const errs = [];
  if (!isStr(id) || !MD_ID.test(id)) errs.push(`${at}: id·slug 모양이 아니다`);
  if (!isStr(v.title)) errs.push(`${at}: 제목이 글자가 아니다`);
  for (const k of ['summary', 'updated', 'effective']) if (k in v && v[k] !== null && !isStr(v[k])) errs.push(`${at}: ${k}가 글자나 null이 아니다`);
  for (const k of ['updated', 'effective']) if (isStr(v[k]) && !/^\d{4}-\d{2}-\d{2}$/.test(v[k])) errs.push(`${at}: ${k}는 YYYY-MM-DD다`);
  if ('terms' in v) {
    const t = v.terms;
    const day = (x) => isStr(x) && /^\d{4}-\d{2}-\d{2}$/.test(x);
    if (!isObj(t) || !keysAre(t, ['previous', 'consent', 'change']) || !day(t.previous) || !Array.isArray(t.consent) || t.consent.length === 0 || !t.consent.every(day) || !isStr(t.change)) errs.push(`${at}: 약관 동의 판 모양이 아니다`);
  }
  // 관련 문서는 문서 장 slug 목록이다(worker-gen이 site/docs의 다른 장인지 확인하고, docs-view가 /docs/<slug>로 잇는다)
  if ('related' in v && !(Array.isArray(v.related) && v.related.every((r) => isStr(r) && MD_ID.test(r)))) errs.push(`${at}: 관련 문서는 문서 장 slug 목록이다`);
  if (!Array.isArray(v.blocks) || v.blocks.length === 0) errs.push(`${at}: 블록이 없다`);
  else for (const blk of v.blocks) errs.push(...mdBlockErrors(blk, at));
  return errs;
}

// 디코드한 글자에도 `<`·백틱·${가 없어야 한다(JSON의 \u003c 같은 우회)
function mdStringsClean(v) {
  if (isStr(v)) return !/[<`]|\$\{/.test(v);
  if (Array.isArray(v)) return v.every(mdStringsClean);
  if (isObj(v)) return Object.values(v).every(mdStringsClean);
  return true;
}

export function checkGeneratedMarkdown(file, text) {
  const exp = GENERATED_MD_EXPORTS[file];
  const errs = generatedCommon(file, text);
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const types = [...new Set(exp.map(([, t]) => t))].sort();
  const bad = (why) => [...errs, `${file}: 생성물 모양이 아니다(${why}). node scripts/design/worker-gen.mjs --write로 다시 만든다`];
  if (lines.length < 4 || !HEADER_LINE.test(lines[0])) return bad('머리 주석 한 줄');
  if (lines[1] !== `import type { ${types.join(', ')} } from "./markup";`) return bad('타입 import 한 줄');
  let i = 2;
  const ids = new Set();
  for (const [name, type] of exp) {
    if (lines[i] !== `export const ${name}: readonly ${type}[] = [`) return bad(`${name} 내보내기 시작 줄`);
    i++;
    let n = 0;
    for (; i < lines.length && lines[i] !== '];'; i++) {
      const at = `${file}:${i + 1}`;
      const l = lines[i];
      if (!l.startsWith('  ') || !l.endsWith(',')) return [...errs, `${at}: 항목 줄 모양이 아니다(두 칸 + JSON + 쉼표)`];
      let v;
      try {
        v = JSON.parse(l.slice(2, -1));
      } catch {
        return [...errs, `${at}: 항목 줄이 JSON이 아니다`];
      }
      if (!mdStringsClean(v)) errs.push(`${at}: 글자에 < · 백틱 · \${가 있다`);
      errs.push(...mdPageErrors(v, type, at));
      // 이전 판은 한 정책에 여럿이라 slug와 시행일을 함께 키로 본다(지금 판과 겹치지 않게 내보내기 이름도 붙인다)
      const id = type === 'DocsGroup' ? null : name === 'LEGAL_PRIOR' ? `${name}:${v?.slug}/${v?.effective}` : (v?.id ?? v?.slug);
      if (id !== null) {
        if (ids.has(id)) errs.push(`${at}: id ${id}이(가) 두 번 있다`);
        ids.add(id);
      }
      n++;
    }
    if (lines[i] !== '];') return bad(`${name} 끝 줄`);
    // 정책 이전 판은 없을 수 있다(첫 판만 있는 정책)
    if (n === 0 && name !== 'LEGAL_PRIOR') errs.push(`${file}: ${name}에 항목이 없다`);
    i++;
  }
  if (i !== lines.length) return bad('내보내기 뒤에 줄이 더 있다');
  return errs;
}

// help.generated.ts(앱 HelpId 닫힌 집합의 글, help/ids.json과 같은지는 worker-gen --check가 본다)
export const checkGeneratedHelp = (text) => checkGeneratedMarkdown(GENERATED_HELP_FILE, text);
export const checkGeneratedDocs = (text) => checkGeneratedMarkdown(GENERATED_DOCS_FILE, text);
export const checkGeneratedLegal = (text) => checkGeneratedMarkdown(GENERATED_LEGAL_FILE, text);
export const TAURI_CONF = 'app/src-tauri/tauri.conf.json';
// 실제 비밀값 파일을 직접 읽어도 되는 도구(사용자가 직접 돌리는 G-ID 확인 worker.md §15, code 묶임 실측 구현 중 변경 42)
export const DEV_VARS_READERS = ['scripts/channel-id-check.mjs', 'scripts/code-binding-check.mjs'];

// 배포용 wrangler 묶음(worker/deploy, release.yml worker-bundle·deploy-worker, cicd.md 구현 중 변경 W8)
export const DEPLOY_PKG_NAME = 'chzzk-downloader-worker-deploy';
// design-worker의 Playwright 패키지 이름(버전은 tools.json playwright = app/package.json = worker/package.json)
export const PLAYWRIGHT_PKG = '@playwright/test';
// design-worker(Playwright, Node)의 파일: 소스 낱말 검사(.dev.vars 이름·bidi)에 넣는다. 배포 번들에는 들어가지 않는다
export const E2E_DIR = 'e2e';
export const PLAYWRIGHT_CONFIG = 'playwright.config.ts';

const LOOPBACK = new Set(['localhost', '127.0.0.1']);
const isLoopbackHttp = (v) => {
  try {
    const u = new URL(v);
    return u.protocol === 'http:' && LOOPBACK.has(u.hostname);
  } catch {
    return false;
  }
};
// .dev.vars.example 값 규칙(키마다 하나. 규칙이 없는 키는 실패한다: 키를 더하면 자리표시 규칙도 정한다)
export const PLACEHOLDER_RULES = {
  PUBLIC_ORIGIN: (v) => v === `http://localhost:${DEV_PORT}`,
  // 치지직 앱에 등록된 개발용 리디렉션 URL(src/config.ts DEV_REDIRECT_URI와 같다, worker.md 구현 중 변경 27 (다))
  CHZZK_REDIRECT_URI: (v) => v === `http://localhost:${DEV_PORT}/auth/callback`,
  CHZZK_AUTHORIZE_URL: isLoopbackHttp,
  CHZZK_API_BASE: isLoopbackHttp,
  CHZZK_CLIENT_ID: (v) => /^dev-[a-z0-9-]+$/.test(v),
  CHZZK_CLIENT_SECRET: (v) => /^dev-[a-z0-9-]+$/.test(v),
  CI_VERIFY_TOKEN: (v) => /^dev-[a-z0-9-]+$/.test(v),
  ADMIN_CHANNEL_IDS: (v) => v === '' || v.split(',').every((id) => SYNTHETIC_CHANNEL_IDS.includes(id)),
  BUILD_ID: (v) => v === 'dev',
  START_RATE_10M: (v) => /^[1-9][0-9]{0,6}$/.test(v),
};

// 객체 안 어디든(배열 포함) 금지 키의 경로
export function findKeys(value, keys, path = '') {
  const out = [];
  if (Array.isArray(value)) value.forEach((v, i) => out.push(...findKeys(v, keys, `${path}[${i}]`)));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const p = path ? `${path}.${k}` : k;
      if (keys.includes(k)) out.push(p);
      out.push(...findKeys(v, keys, p));
    }
  }
  return out;
}

// vars 규칙(원본·dist 공통): 운영 치지직 주소 두 개만, 값은 운영 값과 같다
function varsErrors(vars) {
  const errs = [];
  if (vars === undefined) return errs;
  if (!vars || typeof vars !== 'object' || Array.isArray(vars)) return ['vars는 객체다'];
  for (const [k, v] of Object.entries(vars)) {
    if (!Object.hasOwn(PROD_VARS, k)) {
      const why = k === 'PUBLIC_ORIGIN' ? '(배포 --var로만, dev 값이 운영 Worker를 dev 모드로 띄운다)' : k === 'CHZZK_REDIRECT_URI' ? '(dev 전용 등록 기록. 운영 redirectUri는 PUBLIC_ORIGIN이 원천)' : k === 'START_RATE_10M' ? '(dev 모드 전용)' : k === 'BUILD_ID' ? '(배포 --var로만)' : /SECRET|TOKEN|KEY|PASSWORD|ADMIN|CLIENT/.test(k) ? '(비밀값은 wrangler secret put)' : '';
      errs.push(`vars에 ${k}를 두지 않는다${why}`);
    } else if (v !== PROD_VARS[k]) errs.push(`vars.${k}는 운영 값 ${PROD_VARS[k]}여야 한다`);
  }
  return errs;
}

export function checkWrangler(cfg) {
  const errs = [];
  for (const p of findKeys(cfg, FORBIDDEN_KEYS)) errs.push(`금지 키 ${p}(account_id는 배포 env CLOUDFLARE_ACCOUNT_ID, 경로·도메인·환경 절·migrations는 두지 않는다)`);
  for (const k of Object.keys(cfg)) if (!TOP_KEYS.includes(k) && !FORBIDDEN_KEYS.includes(k)) errs.push(`허용 목록에 없는 최상위 키 ${k}(scripts/ci/worker-config.mjs TOP_KEYS와 설계를 함께 고친다)`);
  if (cfg.name !== WORKER_NAME) errs.push(`name은 ${WORKER_NAME}`);
  if (cfg.main !== 'src/index.ts') errs.push('main은 src/index.ts');
  if (typeof cfg.compatibility_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(cfg.compatibility_date)) errs.push('compatibility_date는 YYYY-MM-DD로 고정한다');
  // run_worker_first·not_found_handling을 켜면 그림 요청마다 Worker가 불리거나 앱 API의 404가 달라진다
  if (!isDeepStrictEqual(cfg.assets, { directory: `./${PUBLIC_DIR}` })) errs.push(`assets는 {"directory": "./${PUBLIC_DIR}"} 하나`);
  if (cfg.workers_dev !== true) errs.push('workers_dev: true');
  if (cfg.preview_urls !== false) errs.push('preview_urls: false');
  if (cfg.send_metrics !== false) errs.push('send_metrics: false');
  if (!isDeepStrictEqual(cfg.exports, { [DO_CLASS]: { type: 'durable-object', storage: 'sqlite' } })) errs.push(`exports는 {"${DO_CLASS}": {"type":"durable-object","storage":"sqlite"}} 하나(클래스 이름은 첫 배포 뒤 바꾸지 않는다)`);
  if (!isDeepStrictEqual(cfg.durable_objects, { bindings: [{ name: DO_BINDING, class_name: DO_CLASS }] })) errs.push(`durable_objects는 바인딩 ${DO_BINDING} → ${DO_CLASS} 하나`);
  if (!isDeepStrictEqual(cfg.r2_buckets, [{ binding: R2_BINDING, bucket_name: R2_BUCKET }])) errs.push(`r2_buckets는 ${R2_BINDING} → ${R2_BUCKET} 하나`);
  errs.push(...varsErrors(cfg.vars));
  if (cfg.observability?.logs?.invocation_logs !== false) errs.push('observability.logs.invocation_logs: false(요청 URL의 code·state가 로그에 남는다)');
  return errs;
}

// ---- package.json·pnpm-workspace.yaml ----

const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
// 셸 명령 문자열 → 명령(구분자 &&·||·;·| 기준)마다 토큰 배열. 둘레 따옴표를 벗기고 --flag=값은 [--flag, 값]으로 나눈다
export function scriptCommands(cmd) {
  const toks = String(cmd)
    .replace(/(&&|\|\||;|\|)/g, ' $1 ')
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/^["']|["']$/g, ''))
    .flatMap((t) => {
      const m = /^(--?[\w-]+)=(.*)$/.exec(t);
      return m ? [m[1], m[2]] : [t];
    });
  const parts = [[]];
  for (const t of toks) {
    if (['&&', '||', ';', '|'].includes(t)) parts.push([]);
    else if (t !== '') parts.at(-1).push(t);
  }
  return parts.filter((p) => p.length);
}
// 경로·@버전·.js를 붙여도 그 도구다(node_modules/.bin/wrangler, npx wrangler@4, …/bin/wrangler.js)
const isTool = (name) => (t) => new RegExp(`(?:^|[\\\\/])${name}(?:@[^\\\\/]*)?(?:\\.[cm]?js)?$`).test(t);
const isWrangler = isTool('wrangler');
const isVitest = isTool('vitest');
// 값을 받는 wrangler 플래그(부명령을 찾을 때 그 값을 건너뛴다). --env-file은 여러 값을 받는다(yargs array)
const WRANGLER_VALUE_FLAGS = new Set(['--config', '-c', '--env', '-e', '--cwd']);
const WRANGLER_SUBS = ['dev', 'types', 'deploy'];
// flag 뒤의 값들. multi면 다음 -로 시작하는 토큰 전까지(yargs array 옵션은 뒤따르는 위치 인자도 삼킨다)
function flagValues(toks, flags, multi = false) {
  const out = [];
  toks.forEach((t, i) => {
    if (!flags.includes(t)) return;
    if (!multi) out.push(toks[i + 1]);
    else for (let j = i + 1; j < toks.length && !toks[j].startsWith('-'); j++) out.push(toks[j]);
  });
  return out;
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// wrangler 명령 하나(토큰 배열, wrangler 토큰 뒤부터)
function wranglerErrors(name, rest) {
  const errs = [];
  const at = `scripts.${name}`;
  let sub;
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i];
    if (t.startsWith('-')) {
      if (WRANGLER_VALUE_FLAGS.has(t)) i++;
      continue;
    }
    sub = t;
    break;
  }
  if (!WRANGLER_SUBS.includes(sub)) {
    errs.push(`${at}: wrangler ${sub ?? '(부명령 없음)'}을 스크립트로 두지 않는다(dev·types·deploy만. 배포·로그인·리소스는 release.yml·사람)`);
    return errs;
  }
  // --config가 없으면 wrangler가 wrangler.json·wrangler.toml·리디렉트를 먼저 고를 수 있다
  if (!same(flagValues(rest, ['--config', '-c']), [CONFIG_FILE])) errs.push(`${at}: wrangler ${sub}는 --config ${CONFIG_FILE} 하나(검사된 설정만 쓴다)`);
  if (flagValues(rest, ['--env', '-e']).length) errs.push(`${at}: wrangler --env를 쓰지 않는다(wrangler.jsonc에 환경 절이 없다)`);
  if (sub === 'dev' || sub === 'types') {
    const files = flagValues(rest, ['--env-file'], true);
    const allowed = name === REAL_SCRIPT ? [REAL_FILE] : [EXAMPLE_FILE];
    if (files.length === 0) errs.push(`${at}: wrangler ${sub}에 --env-file이 없다(없으면 wrangler가 실제 비밀값 파일을 연다)`);
    else if (!files.every((f) => allowed.includes(f))) errs.push(`${at}: wrangler ${sub}의 --env-file은 ${allowed.join('·')}만(지금 ${files.join(' ')}. 뒤따르는 위치 인자도 env 파일로 읽힌다)`);
  }
  if (sub === 'dev' && !same(flagValues(rest, ['--port']), [DEV_PORT])) errs.push(`${at}: wrangler dev는 --port ${DEV_PORT}(등록된 개발용 리디렉션 http://localhost:${DEV_PORT}/auth/callback)`);
  if (sub === 'deploy' && !rest.includes('--dry-run')) errs.push(`${at}: wrangler deploy는 --dry-run만(배포는 release.yml deploy-worker)`);
  if (sub === 'types' && rest[rest.indexOf('types') + 1] !== TYPES_FILE) errs.push(`${at}: wrangler types는 출력 경로 ${TYPES_FILE}를 바로 뒤에(기본 ${DEFAULT_TYPES_FILE}가 있으면 wrangler dev가 실제 비밀값 파일을 연다)`);
  return errs;
}

export function checkPackage(pkg, { wrangler, packageManager, playwright, appPlaywright } = {}) {
  const errs = [];
  if (pkg.dependencies && Object.keys(pkg.dependencies).length) errs.push(`런타임 의존성은 0개다: ${Object.keys(pkg.dependencies).join(', ')}`);
  for (const [name, v] of Object.entries(pkg.devDependencies ?? {})) if (!EXACT.test(v)) errs.push(`devDependencies.${name}은 정확한 버전이어야 한다(지금 ${v})`);
  if (wrangler && pkg.devDependencies?.wrangler !== wrangler) errs.push(`wrangler ${pkg.devDependencies?.wrangler} ≠ tools.json ${wrangler}`);
  // design-worker(docs/design/system/governance.md §2.6b): Worker 쪽 Playwright는 app과 같은 버전이고 tools.json playwright가 원천이다
  if (playwright && pkg.devDependencies?.[PLAYWRIGHT_PKG] !== playwright) errs.push(`${PLAYWRIGHT_PKG} ${pkg.devDependencies?.[PLAYWRIGHT_PKG]} ≠ tools.json playwright ${playwright}`);
  if (playwright && appPlaywright !== undefined && appPlaywright !== playwright) errs.push(`app/package.json ${PLAYWRIGHT_PKG} ${appPlaywright} ≠ tools.json playwright ${playwright}(app과 worker를 함께 올린다)`);
  if (packageManager && pkg.packageManager !== packageManager) errs.push(`packageManager ${pkg.packageManager} ≠ app/package.json ${packageManager}`);
  const scripts = pkg.scripts ?? {};
  for (const [name, want] of Object.entries(EXPECTED_SCRIPTS)) {
    if (scripts[name] !== want) errs.push(`scripts.${name}는 글자 그대로 "${want}"(scripts/ci/worker-config.mjs EXPECTED_SCRIPTS와 설계를 함께 고친다)`);
  }
  for (const [name, cmd] of Object.entries(scripts)) {
    // 실제 비밀값 파일은 dev:real만 쓴다(어떤 명령으로든: cat·node -e·--env-file=…)
    if (name !== REAL_SCRIPT && BARE_DEV_VARS.test(String(cmd))) errs.push(`scripts.${name}: 실제 비밀값 파일(${REAL_FILE})은 ${REAL_SCRIPT}만 쓴다`);
    for (const p of scriptCommands(cmd)) {
      // dev:real을 다른 스크립트가 부르면(pnpm dev:real·pnpm run dev:real·npm run dev:real) 이름 없이 실제 비밀값 파일을 쓴다
      if (name !== REAL_SCRIPT && p.includes(REAL_SCRIPT)) errs.push(`scripts.${name}: ${REAL_SCRIPT}를 다른 스크립트에서 부르지 않는다(실제 비밀값 파일은 사용자가 직접 ${REAL_SCRIPT}로만)`);
      const w = p.findIndex(isWrangler);
      if (w >= 0) errs.push(...wranglerErrors(name, p.slice(w + 1)));
      const v = p.findIndex(isVitest);
      if (v >= 0 && flagValues(p.slice(v + 1), ['--config', '-c', '--root', '-r']).length) errs.push(`scripts.${name}: vitest에 --config·--root를 주지 않는다(검사되는 설정은 vitest.config.ts뿐)`);
    }
  }
  return errs;
}

// worker/deploy/package.json: 허용 목록 키 넷, 이름·private 고정, packageManager = app, 의존성은 정확히 wrangler(= tools.json) 하나.
// scripts·devDependencies 같은 키를 두면 설치·실행 경로가 늘어난다(--ignore-scripts여도 허용하지 않는다)
export function checkDeployPackage(pkg, { wrangler, packageManager } = {}) {
  const errs = [];
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return ['객체가 아니다'];
  for (const k of Object.keys(pkg)) if (!['name', 'private', 'packageManager', 'dependencies'].includes(k)) errs.push(`허용 목록에 없는 키 ${k}(name·private·packageManager·dependencies만)`);
  if (pkg.name !== DEPLOY_PKG_NAME) errs.push(`name은 ${DEPLOY_PKG_NAME}`);
  if (pkg.private !== true) errs.push('private: true');
  if (packageManager && pkg.packageManager !== packageManager) errs.push(`packageManager ${pkg.packageManager} ≠ app/package.json ${packageManager}`);
  if (!wrangler) errs.push('tools.json에 wrangler 버전이 없다');
  else if (!isDeepStrictEqual(pkg.dependencies, { wrangler })) errs.push(`dependencies는 {"wrangler": "${wrangler}"} 하나(정확한 버전, tools.json과 같다): ${JSON.stringify(pkg.dependencies)}`);
  return errs;
}

// pnpm-lock.yaml(v9)의 패키지 키 `  <name>@<version>[(peer…)]:`에서 name의 버전 집합(정렬한 배열). 이 파일의 모양만 읽는다
export function lockedVersions(lockText, name) {
  const re = new RegExp(`^ {2}${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}@([0-9][0-9A-Za-z.+-]*)(?:\\([^\n]*\\))?:$`, 'gm');
  return [...new Set([...lockText.replace(/\r/g, '').matchAll(re)].map((m) => m[1]))].sort();
}

// allowBuilds 블록의 키(값이 true인 것). 이 파일의 모양(2칸 들여쓴 `이름: true`)만 읽는다
export function allowedBuilds(yaml) {
  const out = [];
  let inBlock = false;
  for (const line of yaml.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\S/.test(line)) inBlock = /^allowBuilds:\s*(#.*)?$/.test(line);
    else if (inBlock) {
      const m = /^\s+["']?([@\w./-]+)["']?:\s*(\S+)\s*(#.*)?$/.exec(line);
      if (m && m[2] !== 'false') out.push(m[1]);
    }
  }
  return out.sort();
}

export function checkWorkspace(yaml) {
  const errs = [];
  if (/dangerouslyAllowAllBuilds|onlyBuiltDependencies|neverBuiltDependencies/.test(yaml)) errs.push('설치 스크립트 허용은 allowBuilds로만 한다');
  const got = allowedBuilds(yaml);
  if (got.join(',') !== [...ALLOWED_BUILDS].sort().join(',')) errs.push(`allowBuilds [${got}] ≠ [${ALLOWED_BUILDS}]`);
  return errs;
}

// worker/deploy/pnpm-workspace.yaml(있으면): 최상위 키는 overrides 하나. allowBuilds 같은 키를 두면 배포 묶음의 설치 경로가 늘어난다
export function checkDeployWorkspace(yaml) {
  const keys = yaml.replace(/\r/g, '').split('\n').filter((l) => /^[^\s#]/.test(l));
  return keys.length === 1 && /^overrides:\s*(#.*)?$/.test(keys[0]) ? [] : [`최상위 키는 overrides 하나만: ${keys.join(' | ') || '(없음)'}`];
}

// ---- .dev.vars.example·config.ts·vitest.config.ts ----

// src/config.ts의 `export const CONFIG_KEYS = [ … ] as const;`
export function configKeys(configTs) {
  const m = /export const CONFIG_KEYS = \[([\s\S]*?)\] as const;/.exec(configTs);
  if (!m) return null;
  return [...m[1].matchAll(/"([A-Z0-9_]+)"/g)].map((x) => x[1]);
}

export function parseDevVars(text) {
  const out = {};
  const errs = [];
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const t = line.trim();
    if (t === '' || t.startsWith('#')) continue;
    const m = /^([A-Z][A-Z0-9_]*)=([^\s"'`$\\]*)$/.exec(t);
    if (!m) errs.push(`줄 형식(KEY=값, 따옴표·공백·$ 없음): ${t.split('=')[0]}`);
    else if (Object.hasOwn(out, m[1])) errs.push(`키 중복: ${m[1]}`);
    else out[m[1]] = m[2];
  }
  return { vars: out, errs };
}

export function checkDevVarsExample(text, keys) {
  const { vars, errs } = parseDevVars(text);
  const have = Object.keys(vars).sort();
  const want = [...keys].sort();
  for (const k of want) if (!have.includes(k)) errs.push(`${EXAMPLE_FILE}에 ${k}가 없다(src/config.ts CONFIG_KEYS)`);
  for (const k of have) if (!want.includes(k)) errs.push(`${EXAMPLE_FILE}의 ${k}를 코드가 읽지 않는다(CONFIG_KEYS에 없음)`);
  for (const [k, v] of Object.entries(vars)) {
    const rule = PLACEHOLDER_RULES[k];
    if (!rule) errs.push(`${k}: 자리표시 규칙이 없다(worker-config.mjs PLACEHOLDER_RULES)`);
    else if (!rule(v)) errs.push(`${k}: 자리표시 값이 아니다(루프백·dev- 접두·합성 채널 ID만)`);
  }
  return errs;
}

// JS·TS 주석을 지운다(문자열 ' " ` 안은 그대로. 정규식 리터럴·템플릿 안의 ${} 중첩은 다루지 않는다: vitest.config.ts 모양만)
export function stripJsComments(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < n && text[j] !== c) j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

export function checkVitestConfig(text) {
  const errs = [];
  const code = stripJsComments(text);
  // cloudflareTest({ … wrangler: { … } … }) 안의 wrangler 객체(중괄호 중첩 없음). 주석 속 글자로는 통과하지 않는다
  const wranglerKeys = code.match(/\bwrangler\s*:/g) ?? [];
  const m = /cloudflareTest\(\s*\{[\s\S]*?\bwrangler\s*:\s*\{([^{}]*)\}/.exec(code);
  if (wranglerKeys.length !== 1 || !m) errs.push('vitest.config.ts: cloudflareTest({ wrangler: { … } })가 하나여야 한다');
  else {
    const body = m[1];
    const envs = body.match(/\benvironment\s*:/g) ?? [];
    if (envs.length !== 1 || !/\benvironment\s*:\s*["']example["']/.test(body)) errs.push('vitest.config.ts: wrangler environment "example"가 없다(없으면 vitest가 실제 비밀값 파일을 연다)');
    if (!/\bconfigPath\s*:\s*["']\.\/wrangler\.jsonc["']/.test(body)) errs.push('vitest.config.ts: configPath는 ./wrangler.jsonc');
    if (body.includes('...')) errs.push('vitest.config.ts: wrangler 객체에 펼침(...)을 쓰지 않는다(뒤에서 environment를 덮을 수 있다)');
  }
  // 바인딩 원천: new URL("./.dev.vars.example", import.meta.url)을 읽어 miniflare.bindings로 덮는다
  if (!/new URL\(\s*["']\.\/\.dev\.vars\.example["']/.test(code) || !/\bminiflare\s*:\s*\{\s*bindings\s*:/.test(code)) errs.push(`vitest.config.ts: 바인딩을 ${EXAMPLE_FILE}에서 만들지 않는다(miniflare.bindings)`);
  return errs;
}

// ---- 소스 ----

// 실제 비밀값 파일 이름(.dev.vars 뒤에 . 또는 글자가 붙지 않는 것)
export const BARE_DEV_VARS = /\.dev\.vars(?![.\w])/;
// 소스에 리터럴로 두면 편집기·diff에서 줄이 다시 배열되어 보이는 문자(Trojan Source): ALM·LRM·RLM·LRE~RLO·LRI~PDI
export const BIDI_LITERAL = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;

// import·export 문(지정자와 type 여부). 여러 줄 지정자 목록도 한 문으로 본다. 부수 효과 import "x"는 type이 아니다.
// 공백 없는 모양(import{log}from"…")도 잡고, 지정자의 유니코드 이스케이프는 decodeUnicodeEscapes로 푼 뒤에 본다
const IMPORT_STMT = /(?<![\w$.])(import|export)(?=[\s{*"'])\s*(type(?![\w$])\s*)?(?:[^;'"`]*?(?<![\w$])from\s*)?["']([^"']+)["']/g;

// 지정자의 소스 확장자. moduleResolution bundler라 "../core/log.js"·".mjs"도 log.ts로 풀린다(cicd.md 구현 중 변경 102)
const SOURCE_EXT = /\.[cm]?[jt]sx?$/;

/** src/ 파일이 log.ts를 값으로 import하는 문의 줄 번호 */
export function valueLogImports(rel, text) {
  const out = [];
  for (const m of decodeUnicodeEscapes(text).matchAll(IMPORT_STMT)) {
    const spec = m[3];
    if (!spec.startsWith('.')) continue;
    const target = posix.normalize(posix.join(posix.dirname(rel), spec)).replace(SOURCE_EXT, '');
    if (target === LOG_FILE.replace(SOURCE_EXT, '') && m[2] === undefined) out.push(lineOf(text, m.index));
  }
  return out;
}

// files: [{ rel(worker/ 기준), text }]
export function checkSources(files) {
  const errs = [];
  for (const { rel, text } of files) {
    if (rel.startsWith('src/') && rel !== LOG_FILE && !LOG_IMPORTERS.includes(rel)) {
      for (const n of valueLogImports(rel, text)) {
        errs.push(`${rel}:${n}: core/log는 ${LOG_IMPORTERS.join('·')}만 값으로 import한다(핸들러는 ctx.log: quiet 경로에서 로그 0, 구현 중 변경 43)`);
      }
    }
    const lines = text.split(/\r?\n/);
    lines.forEach((l, i) => {
      const at = `${rel}:${i + 1}`;
      if (BARE_DEV_VARS.test(l) && !DEV_VARS_READERS.includes(rel)) errs.push(`${at}: 실제 비밀값 파일 이름(.dev.vars)을 쓰지 않는다(${EXAMPLE_FILE}만)`);
      if (BIDI_LITERAL.test(l)) errs.push(`${at}: 표시 순서를 바꾸는 문자(bidi 제어·ALM)를 리터럴로 쓰지 않는다(\\u 이스케이프. 리뷰에서 보이지 않는다)`);
      if (rel.startsWith('src/')) {
        if (/\bconsole\s*\./.test(l) && rel !== LOG_FILE) errs.push(`${at}: console.은 ${LOG_FILE}에서만(log() 하나로 허용 필드만 남긴다)`);
        if (l.includes('CI_VERIFY_TOKEN') && !CI_TOKEN_FILES.includes(rel)) errs.push(`${at}: CI_VERIFY_TOKEN은 ${CI_TOKEN_FILES.join('·')}에서만 읽는다`);
      }
    });
  }
  return errs;
}

// 공백과 주석(블록·줄)의 연속. 블록 주석은 첫 */에서 끝나고(되짚어도 더 길어지지 않는다) 줄 주석은 줄 끝까지다
const JS_GAP = String.raw`(?:\s|/\*(?:[^*]|\*(?!/))*\*/|//[^\n]*(?:\n|$))*`;

// 현재 시각을 읽는 네 모양. core와 store 순수 함수가 같이 쓴다(시각은 인자로 주입한다)
export const TIME_FORBIDDEN = [
  [/\bDate\s*\.\s*now\b/, 'Date.now를 쓰지 않는다(시간은 인자로 주입, 주석에도 쓰지 않는다)'],
  // 인자 없는 생성(new Date()·new Date;)은 현재 시각이다. 주입된 시각을 바꾸는 new Date(ms)는 된다.
  // 토큰 사이·괄호 안의 주석은 공백으로 본다(new Date(/* … */)·new /* … */ Date()도 인자 없음). 괄호 안 첫 글자가 /면 거부한다:
  // 그래야 주석 일부만 공백으로 보는 되짚기로 빠져나가지 못한다(Date에 정규식 인자를 줄 일은 없다)
  [new RegExp(String.raw`\bnew(?![\w$])${JS_GAP}Date\b(?!${JS_GAP}\(${JS_GAP}[^)\s/])`), '인자 없는 new Date를 쓰지 않는다(시간은 인자로 주입)'],
  // new 없이 부른 Date()도 현재 시각 문자열이다
  [new RegExp(String.raw`(?<![\w$.])(?<!\bnew${JS_GAP})Date${JS_GAP}\(`), 'new 없는 Date()를 쓰지 않는다(현재 시각, 시간은 인자로 주입)'],
  [/\bperformance\s*\.\s*now\b/, 'performance.now를 쓰지 않는다(시간은 인자로 주입)'],
];

// 원문(주석 포함)을 본다: stripJsComments는 정규식 리터럴을 몰라 따옴표가 든 리터럴(html.ts의 이스케이프 정규식) 뒤의 코드를
// 주석으로 지울 수 있다(미탐). 그래서 core는 아래 이름을 주석에도 쓰지 않는다. 여러 줄·side-effect·동적·export … from 모두 잡힌다
export const CORE_FORBIDDEN = [
  [/cloudflare:/, 'cloudflare:를 쓰지 않는다(타입 import 포함. core는 전역 타입만 쓴다)'],
  // ../는 따옴표와 무관하게 원문 어디서도(문자열 줄 연속 "\⏎../x" 우회 포함), 맨 ".." 지정자는 import·from 뒤에서 본다
  // (keys.ts의 pathname.includes("..")는 된다)
  [/\.\.\//, '../를 쓰지 않는다(바깥 모듈 import. core 안끼리 ./만, 주석에도 쓰지 않는다)'],
  [/(?<![\w$.])(?:from|import)\s*\(?\s*["'`]\.\.["'`]/, '".." 지정자(바깥 모듈 import)를 쓰지 않는다'],
  [/(?<![\w$.])fetch(?![\w$])(?!\s*\??\s*:)|\b(?:globalThis|self)\s*\.\s*fetch\b/, '전역 fetch를 쓰지 않는다(네트워크는 deps로 주입, 주석에도 쓰지 않는다)'],
  // 위 규칙의 속성 선언 예외(fetch:)를 빠져나가는 두 모양: 삼항의 참 쪽, 전역 객체 구조 분해 별칭
  [/\?\s*fetch\s*:|\{[^}]*\bfetch\s*:[^}]*\}\s*=\s*(?:globalThis|self)\b/, '전역 fetch를 쓰지 않는다(삼항·globalThis 구조 분해 별칭)'],
  ...TIME_FORBIDDEN,
];
const MATH_RANDOM = /\bMath\s*\.\s*random\b/;

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// files: [{ rel(worker/ 기준), text }]
export function checkCorePurity(files) {
  const errs = [];
  for (const { rel, text } of files) {
    if (!rel.startsWith('src/')) continue;
    if (rel.startsWith(CORE_DIR)) {
      for (const [re, why] of CORE_FORBIDDEN) {
        const m = re.exec(text);
        if (m) errs.push(`${rel}:${lineOf(text, m.index)}: src/core/는 순수 함수다: ${why}`);
      }
    }
    const r = MATH_RANDOM.exec(text);
    if (r) errs.push(`${rel}:${lineOf(text, r.index)}: Math.random을 쓰지 않는다(난수는 crypto.getRandomValues)`);
  }
  return errs;
}

const ASYNC_TOKEN = /(?<![\w$])(?:async|await)(?![\w$])/;
// 괄호와 async 사이의 공백·주석·겹괄호를 모두 본다(transactionSync(/* c */ async …)·transactionSync((async …)), cicd.md 구현 중 변경 91)
const ASYNC_TX = new RegExp(String.raw`\btransactionSync${JS_GAP}\(${JS_GAP}(?:\(${JS_GAP})*async(?![\w$])`);
// 별칭 우회를 막는 토큰 금지(cicd.md 구현 중 변경 90). store 함수에는 정규식 exec도 Promise도 필요 없다
const STORE_BANNED = [
  [/\.\s*exec\s*\(/, '.exec( 호출(SQL은 Db의 all·first·run만, 별칭·대괄호 접근 포함)'],
  [/\bSqlStorage\b/, 'SqlStorage 타입(SQL 핸들은 db.ts의 Db만 쥔다)'],
  [/\.\s*then\s*\(/, '.then( 호출(async 없는 비동기, 트랜잭션 밖에서 쓴다)'],
];
// 낱말 sql(식별자·속성·문자열 키·구조 분해 패턴 모두). 모양을 가리지 않고 세므로 `{ sql: s } = ctx.storage`·`st.sql`·`["sql"]`이 다 걸린다(cicd.md 구현 중 변경 91)
const SQL_TOKEN = /(?<![\w$])sql(?![\w$])/g;
const STORAGE_BRACKET = /\bstorage\s*\[/;
const TX_SYNC = /\btransactionSync\b/;
const NEW_DB = /\bnew\s+Db\s*\(\s*ctx\s*\.\s*storage\s*\.\s*sql\s*\)/;

// 원문(주석 포함)을 본다. src/** 전체: 낱말 sql은 db.ts 밖에서는 AuthStore.ts의 new Db(ctx.storage.sql) 한 곳뿐(행 수 계량·동기 경로.
// 개수를 세므로 sql.exec·별칭·구조 분해 별칭이 모두 걸린다), storage[ 없음, transactionSync는 AuthStore.ts에만 있고 콜백은 동기.
// src/store/** 중 db.ts가 아닌 파일: .exec(·SqlStorage·.then( 없음.
// src/store/** 중 AuthStore.ts가 아닌 파일: async·await·cloudflare:·시각 함수 없음(동기 함수 + now 인자).
// 한계: AuthStore.ts 안에서 이름 붙인 async 함수를 transactionSync에 넘기는 것은 원문 검사로 못 막는다(리뷰가 본다, cicd.md 90)
export function checkStorePurity(files) {
  const errs = [];
  for (const { rel, text } of files) {
    if (!rel.startsWith('src/')) continue;
    const at = (re) => {
      const m = re.exec(text);
      return m ? `${rel}:${lineOf(text, m.index)}` : null;
    };
    let w;
    if ((w = at(ASYNC_TX))) errs.push(`${w}: transactionSync 콜백은 동기다(async 콜백은 트랜잭션을 보장하지 않는다)`);
    if (rel !== STORE_EDGE && (w = at(TX_SYNC))) errs.push(`${w}: transactionSync는 ${STORE_EDGE}에만 있다(RPC 하나 = 트랜잭션 하나)`);
    if ((w = at(STORAGE_BRACKET))) errs.push(`${w}: storage[ 접근을 쓰지 않는다(SQL 핸들은 ${STORE_EDGE}의 new Db(ctx.storage.sql)만)`);
    // 낱말 sql은 db.ts 밖에서는 AuthStore.ts의 new Db( 인자 한 곳뿐이다(별칭·구조 분해로 SQL 핸들을 꺼내지 못하게 개수를 고정한다)
    if (rel !== SQL_FILE) {
      const sqlRefs = [...text.matchAll(SQL_TOKEN)];
      const sqlWant = rel === STORE_EDGE ? 1 : 0;
      if (sqlRefs.length !== sqlWant) {
        const where = sqlRefs.length > sqlWant ? `${rel}:${lineOf(text, sqlRefs[sqlWant].index)}` : rel;
        errs.push(`${where}: 낱말 sql ${sqlRefs.length}개 ≠ ${sqlWant}개(${SQL_FILE} 밖에서는 ${STORE_EDGE}의 new Db(ctx.storage.sql) 한 곳뿐. 별칭·구조 분해·문자열 키 포함)`);
      } else if (sqlWant === 1 && !NEW_DB.test(text)) {
        errs.push(`${rel}:${lineOf(text, sqlRefs[0].index)}: sql은 new Db(ctx.storage.sql) 인자로만 쓴다`);
      }
    }
    if (rel.startsWith(STORE_DIR) && rel !== SQL_FILE) {
      for (const [re, why] of STORE_BANNED) if ((w = at(re))) errs.push(`${w}: src/store/는 ${why}를 쓰지 않는다(${SQL_FILE}만)`);
    }
    if (rel.startsWith(STORE_DIR) && rel !== STORE_EDGE) {
      if ((w = at(ASYNC_TOKEN))) errs.push(`${w}: store 함수는 동기이고 시각은 now 인자로(async·await은 ${STORE_EDGE}만, worker.md §3 규칙 (2))`);
      if ((w = at(/cloudflare:/))) errs.push(`${w}: store 함수는 cloudflare:를 쓰지 않는다(${STORE_EDGE}만, 주석에도 쓰지 않는다)`);
      for (const [re, why] of TIME_FORBIDDEN) if ((w = at(re))) errs.push(`${w}: store 함수는 시각을 읽지 않는다: ${why}`);
    }
  }
  return errs;
}

// 낱말 검사 공통 전처리: 유니코드 이스케이프 \uXXXX·\u{…}를 디코드한 텍스트로 센다(fe\u0074ch 같은 우회, cicd.md 99 (가)).
// 잘못된 코드 포인트(> 10FFFF)는 그대로 둔다
export const decodeUnicodeEscapes = (text) =>
  text.replace(/\\u(?:\{([0-9a-fA-F]{1,8})\}|([0-9a-fA-F]{4}))/g, (m, a, b) => {
    const cp = Number.parseInt(a ?? b, 16);
    return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });

const RAW_TOKEN = /(?<![\w$])raw(?![\w$])/g;

// 바깥 요청(전역 fetch)은 이 파일·이 횟수만(worker.md 구현 중 변경 27 (자)·28). 치지직 호출이 한 곳이라는 것을 고정한다
// (DO는 바깥 요청을 하지 않는다, §3). 낱말 fetch를 센다(별칭·bind·call·축약형 속성·(0, fetch)·fetch?.( 모두 1개다).
// 빼는 것은 두 모양뿐: 메서드 호출 deps.fetch(앞이 .)와 객체·타입의 속성 키(줄 처음·{·,·; 바로 뒤이고 같은 줄에 : 또는 ?:가 오는 fetch)
export const OUTBOUND_ALLOWLIST = { 'src/http/auth.ts': 1 };
const FETCH_WORD = /(?<![\w$.])fetch(?![\w$])/g;
const FETCH_KEY = /(?<=(?:^|[{,;])[ \t]*(?:readonly[ \t]+)?)fetch(?=[ \t]*\??[ \t]*:)/gm;
// src/** 전체에서 0개(g 플래그 없음: test가 lastIndex를 남기지 않게): 전역 객체(전역 fetch를 다른 이름으로 꺼내는 길)·동적 실행·raw 소켓·WebSocket.
// 따옴표로 감싼 'self'(CSP 키워드)는 낱말이 아니다
export const OUTBOUND_BANNED = [
  [/(?<![\w$.])globalThis(?![\w$])/, 'globalThis(전역 fetch를 꺼내는 길: globalThis.fetch·globalThis[…]·구조 분해·Reflect.get(globalThis, …))'],
  [/(?<![\w$.'])self(?![\w$'])/, 'self(전역 객체 별칭)'],
  [/(?<![\w$.])Reflect(?![\w$])/, 'Reflect(동적 속성 접근)'],
  [/(?<![\w$.])Function(?![\w$])/, 'Function(문자열 코드 실행)'],
  [/(?<![\w$.])eval(?![\w$])/, 'eval(문자열 코드 실행)'],
  [/(?<![\w$.])import\s*\(/, '동적 import()(문자열로 모듈을 고르는 길)'],
  [/(?<![\w$.])WebSocket(?![\w$])/, 'WebSocket(바깥 연결)'],
  [/cloudflare:sockets/, 'cloudflare:sockets(raw TCP 바깥 연결)'],
];

/** 전역 fetch 사용 수 = 낱말 fetch 수 - 속성 키 수(주석·문자열 포함) */
export const outboundCount = (text) => (text.match(FETCH_WORD) ?? []).length - (text.match(FETCH_KEY) ?? []).length;

// src/**의 raw 토큰 수 = RAW_ALLOWLIST. all이면(checkWorker) 목록의 파일이 모두 있어야 한다(지운 파일의 낡은 항목)
export function checkRawAllowlist(files, { all = false } = {}) {
  const errs = [];
  const seen = new Set();
  for (const { rel, text: rawText } of files) {
    if (!rel.startsWith('src/')) continue;
    const text = decodeUnicodeEscapes(rawText);
    seen.add(rel);
    const got = (text.match(RAW_TOKEN) ?? []).length;
    const want = Object.hasOwn(RAW_ALLOWLIST, rel) ? RAW_ALLOWLIST[rel] : 0;
    if (got !== want) errs.push(`${rel}: raw 토큰 ${got}개 ≠ 허용 목록 ${want}개(이스케이프 없는 삽입은 scripts/ci/worker-config.mjs RAW_ALLOWLIST에 파일과 수를 함께 적는다. 주석·문자열·별칭도 센다)`);
  }
  if (all) for (const rel of Object.keys(RAW_ALLOWLIST)) if (!seen.has(rel)) errs.push(`${rel}: RAW_ALLOWLIST에 있는데 파일이 없다`);
  return errs;
}

// src/** 원문(주석 포함)의 전역 fetch 사용 수 = OUTBOUND_ALLOWLIST, OUTBOUND_BANNED는 0. all이면 목록의 파일이 모두 있어야 한다
// 한계(cicd.md 93): 원문 검사라 전역 객체를 위 이름 말고 다른 길로 얻는 것(느슨한 함수의 this 등)은 못 잡는다(리뷰가 본다)
export function checkOutbound(files, { all = false } = {}) {
  const errs = [];
  const seen = new Set();
  for (const { rel, text: rawText } of files) {
    if (!rel.startsWith('src/')) continue;
    const text = decodeUnicodeEscapes(rawText);
    seen.add(rel);
    const got = outboundCount(text);
    const want = Object.hasOwn(OUTBOUND_ALLOWLIST, rel) ? OUTBOUND_ALLOWLIST[rel] : 0;
    if (got !== want) errs.push(`${rel}: 전역 fetch 사용 ${got}개 ≠ 허용 목록 ${want}개(바깥 요청은 scripts/ci/worker-config.mjs OUTBOUND_ALLOWLIST의 파일·횟수만. 낱말 fetch를 센다: 별칭·bind·축약형 속성·주석도 센다)`);
    for (const [re, why] of OUTBOUND_BANNED) {
      if (re.test(text)) errs.push(`${rel}: ${why}를 쓰지 않는다(바깥 요청은 src/http/auth.ts 한 곳, 주석에도 쓰지 않는다)`);
    }
  }
  if (all) for (const rel of Object.keys(OUTBOUND_ALLOWLIST)) if (!seen.has(rel)) errs.push(`${rel}: OUTBOUND_ALLOWLIST에 있는데 파일이 없다`);
  return errs;
}

// 릴리스 읽기(W5, worker.md 구현 중 변경 31 (차), cicd.md 94). 원문(주석 포함)을 본다: 85 (나)의 CI_VERIFY_TOKEN 문자열 검사는 env 키만 막고
// 설정 필드 ciVerifyToken은 어디서나 읽을 수 있었다. 한계: 계산된 속성(ctx.config["ciVerify" + "Token"])은 못 잡는다(93 (라)와 같이 리뷰 범위)
export const CI_TOKEN_IDENT_FILES = ['src/config.ts', 'src/http/release-auth.ts'];
export const RELEASE_AUTH_FILES = ['src/http/release-auth.ts', 'src/http/releases.ts', 'src/http/update.ts'];
export const R2_ALLOWLIST = { 'src/http/r2.ts': 1 };
export const RELEASE_FILES = ['src/http/r2.ts', 'src/http/release-auth.ts', 'src/http/releases.ts', 'src/http/update.ts'];
// 낱말 delete 수(주석·문자열 포함)는 이 표와 같다(목록 밖 0, RAW_ALLOWLIST와 같은 방식). Map.delete만 있는 파일이다(cicd.md 95).
// flows.ts는 pollGate가 없어지며 5 → 3이다(worker.md 구현 중 변경 89 (카))
// routes.ts는 HEAD 응답에서 Set-Cookie를 지우는 Headers.delete 하나다(사이트 개편 2회차 head-as-get-side-effects)
export const DELETE_ALLOWLIST = { 'src/core/lru.ts': 3, 'src/store/flows.ts': 3, 'src/routes.ts': 1 };
const word = (w) => new RegExp(String.raw`(?<![\w$])${w}(?![\w$])`, 'g');
// 낱말 수라 .list?.(·["list"](·{ list } =·typeof v?.list·주석도 센다(cicd.md 95, 93의 fetch와 같은 방식)
const R2_WRITE_LIST_WORD = word('(?:put|list|createMultipartUpload|resumeMultipartUpload)');
const count = (re, text) => (text.match(re) ?? []).length;

// 크래시 보고(UI 개편 F2-M1, 결정 DC-F2.8, worker.md 구현 중 변경 123·124): 처리기는 세션 유효성 판정 밖에서 채널 값을 쓰지 않는다.
// (1) 보고 검사·저장 파일(CRASH_PURE_FILES)의 원문(주석 포함)에 낱말 조각 channel(대소문자 무시) 0개, 별표 SELECT 0개(열 이름 없이
//     채널 열을 읽는 길), session 표 질의 0개(유효성은 check에 맡긴다).
// (2) 받기 처리기(CRASH_HANDLER_FILE)에 채널 값 이름(channelId·channel_id·channelName·channel_name·ownerChannelId) 0개(관리자 판정의
//     adminChannelIds 설정은 된다).
// (3) RPC 몸통 AuthStore.crashReport(CRASH_RPC_FILE): 유효성은 check(this.db, accessHash, admins, now) 한 번(judge와 같은 판정)이고,
//     그 결과 s에서는 ok·code·sessionId만 꺼낸다(s를 통째로 넘기거나 펼치지 않는다). 채널 값 이름 0개, this.db 직접 질의 0개.
export const CRASH_PURE_FILES = ['src/core/crash.ts', 'src/store/crash.ts'];
export const CRASH_HANDLER_FILE = 'src/http/crash.ts';
export const CRASH_RPC_FILE = 'src/store/AuthStore.ts';
const CHANNEL_VALUE = /(?<![\w$])(?:channelId|channel_id|channelName|channel_name|ownerChannelId)(?![\w$])/;
const STAR_SELECT = /\bSELECT\s+(?:DISTINCT\s+)?(?:\w+\s*\.\s*)?\*/i;
const SESSION_TABLE = /\b(?:FROM|JOIN|UPDATE|INTO)\s+session\b/i;
const CRASH_RPC_CHECK = 'const s = await this.write(now, () => check(this.db, accessHash, admins, now));';
const CRASH_RPC_FIELDS = new Set(['ok', 'code', 'sessionId']);

// 클래스 메서드 몸통(두 칸 들여쓰기 메서드의 시작 줄부터 같은 들여쓰기의 닫는 중괄호까지). 없으면 null
export function methodBody(text, name) {
  const m = new RegExp(String.raw`\n  async ${name}\(`).exec(text);
  if (!m) return null;
  const end = text.indexOf('\n  }\n', m.index);
  return end < 0 ? null : { index: m.index + 1, body: text.slice(m.index + 1, end + 4) };
}

export function checkCrashRpc(text) {
  const rel = CRASH_RPC_FILE;
  const mb = methodBody(text, 'crashReport');
  if (mb === null) return [`${rel}: crashReport 메서드를 찾지 못했다(크래시 보고 RPC 몸통 검사, DC-F2.8)`];
  const { index, body } = mb;
  const at = (i) => `${rel}:${lineOf(text, index + i)}`;
  const errs = [];
  const v = CHANNEL_VALUE.exec(body);
  if (v) errs.push(`${at(v.index)}: crashReport는 채널 값을 쓰지 않는다(판정 결과에서 sessionId만, DC-F2.8)`);
  const d = /this\.db\.(?:first|all|run|exec)\b/.exec(body);
  if (d) errs.push(`${at(d.index)}: crashReport는 this.db를 직접 질의하지 않는다(유효성은 check, 저장은 store/crash.ts)`);
  if (body.split(CRASH_RPC_CHECK).length !== 2) errs.push(`${at(0)}: crashReport의 세션 유효성은 ${CRASH_RPC_CHECK} 한 줄이어야 한다(judge와 같은 판정, 구현 중 변경 124)`);
  if (/\.\.\./.test(body)) errs.push(`${at(body.indexOf('...'))}: crashReport에서 펼치기(...)를 쓰지 않는다(판정 결과를 통째로 옮기지 않는다)`);
  // s의 쓰임: 선언 하나 + s.<허용 필드>만
  for (const u of body.matchAll(/(?<![\w$.])s(?![\w$])(\s*\.\s*([\w$]+))?/g)) {
    if (body.slice(Math.max(0, u.index - 6), u.index) === 'const ') continue;
    if (u[2] === undefined || !CRASH_RPC_FIELDS.has(u[2])) errs.push(`${at(u.index)}: crashReport는 판정 결과에서 ok·code·sessionId만 꺼낸다(DC-F2.8)`);
  }
  return errs;
}

// files: [{ rel(worker/ 기준), text }]. all이면(checkWorker) 네 파일이 모두 있어야 한다
export function checkCrashSources(files, { all = false } = {}) {
  const errs = [];
  const seen = new Set();
  for (const { rel, text } of files) {
    if (CRASH_PURE_FILES.includes(rel)) {
      seen.add(rel);
      const m = /channel/i.exec(text);
      if (m) errs.push(`${rel}:${lineOf(text, m.index)}: 크래시 보고 검사·저장은 채널을 모른다(낱말 조각 channel을 주석에도 쓰지 않는다, DC-F2.8)`);
      const s = STAR_SELECT.exec(text);
      if (s) errs.push(`${rel}:${lineOf(text, s.index)}: 크래시 보고 검사·저장은 열 이름을 적어 SELECT한다(별표는 채널 열까지 읽는다, DC-F2.8)`);
      const q = SESSION_TABLE.exec(text);
      if (q) errs.push(`${rel}:${lineOf(text, q.index)}: 크래시 보고 검사·저장은 session 표를 읽지 않는다(유효성은 AuthStore.crashReport의 check, 구현 중 변경 124)`);
    }
    if (rel === CRASH_HANDLER_FILE) {
      seen.add(rel);
      const m = CHANNEL_VALUE.exec(text);
      if (m) errs.push(`${rel}:${lineOf(text, m.index)}: 크래시 보고 처리기는 채널 값을 읽지 않는다(DC-F2.8)`);
    }
    if (rel === CRASH_RPC_FILE) {
      seen.add(rel);
      errs.push(...checkCrashRpc(text));
    }
  }
  if (all) for (const rel of [...CRASH_PURE_FILES, CRASH_HANDLER_FILE, CRASH_RPC_FILE]) if (!seen.has(rel)) errs.push(`${rel}: 크래시 보고 검사 목록에 있는데 파일이 없다`);
  return errs;
}

// files: [{ rel(worker/ 기준), text }]. all이면(checkWorker) 목록의 파일이 모두 있어야 한다(지운 파일의 낡은 항목)
export function checkReleaseSources(files, { all = false } = {}) {
  const errs = [];
  const seen = new Set();
  for (const { rel, text: rawText } of files) {
    if (!rel.startsWith('src/')) continue;
    const text = decodeUnicodeEscapes(rawText);
    seen.add(rel);
    if (!CI_TOKEN_IDENT_FILES.includes(rel) && count(word('ciVerifyToken'), text) > 0) errs.push(`${rel}: 낱말 ciVerifyToken은 ${CI_TOKEN_IDENT_FILES.join('·')}에서만 쓴다(CI 토큰 값은 releaseAuth 한 곳에서 읽는다, 주석에도 쓰지 않는다)`);
    if (!RELEASE_AUTH_FILES.includes(rel) && count(word('releaseAuth'), text) > 0) errs.push(`${rel}: 낱말 releaseAuth는 ${RELEASE_AUTH_FILES.join('·')}에서만 쓴다(releases.ts·update.ts만 부른다, 주석에도 쓰지 않는다)`);
    const got = count(word('DIST'), text);
    const want = Object.hasOwn(R2_ALLOWLIST, rel) ? R2_ALLOWLIST[rel] : 0;
    if (got !== want) errs.push(`${rel}: R2 바인딩 이름(DIST) ${got}개 ≠ 허용 목록 ${want}개(R2는 src/http/r2.ts 한 줄에서만 만진다. 주석에도 쓰지 않는다)`);
    if (count(R2_WRITE_LIST_WORD, text) > 0) errs.push(`${rel}: 낱말 put·list·멀티파트(.put(·.list(·옵셔널 호출·대괄호·구조 분해 포함)를 주석에도 쓰지 않는다(Worker는 R2를 읽기만 하고 list는 요청 경로에서 0회, worker.md 구현 중 변경 11 (라))`);
    const del = count(word('delete'), text);
    const delWant = Object.hasOwn(DELETE_ALLOWLIST, rel) ? DELETE_ALLOWLIST[rel] : 0;
    if (del !== delWant) errs.push(`${rel}: 낱말 delete ${del}개 ≠ 허용 목록 ${delWant}개(R2 .delete(를 막는다. Map.delete 같은 것은 scripts/ci/worker-config.mjs DELETE_ALLOWLIST에 파일과 수를 함께 적는다. 릴리스 네 파일은 0, 주석·문자열도 센다)`);
    if (RELEASE_FILES.includes(rel) && count(new RegExp(word('(?:Location|redirect)').source, 'gi'), text) > 0) errs.push(`${rel}: 릴리스 경로는 리다이렉트를 만들지 않는다(Location·redirect를 주석에도 쓰지 않는다, 3xx 0건, worker.md §9.2)`);
  }
  if (all) for (const rel of new Set([...Object.keys(R2_ALLOWLIST), ...RELEASE_FILES, ...Object.keys(DELETE_ALLOWLIST)])) if (!seen.has(rel)) errs.push(`${rel}: 릴리스 읽기 검사 목록에 있는데 파일이 없다`);
  return errs;
}

// html 호출형·인라인 금지(W6, worker.md 구현 중 변경 39·cicd.md 99). 이스케이프는 html 태그드 템플릿 하나로만 만든다: 호출형은
// 정적 조각(strings) 자리에 임의 배열을 넘길 수 있어 이스케이프 보장이 깨진다. 모양 목록이 아니라 낱말 수로 본다(cicd.md 93·95와 같은
// 방식): src/core/html.ts 밖의 원문(주석·문자열 포함)에서 낱말 html은 아래 넷을 지운 뒤 0개여야 한다. 그래서 값으로 넘김(삼항·
// 화살표 반환·export default·구조 분해)·속성 접근(H.html)·대괄호(H["html"])·재수출 경로(from ".../html")도 모두 걸린다.
//   (가) core/html의 이름 import 선언 import { … } from "…/html"(별칭 html as는 'orig' 규칙이 원문에서 따로 막는다)
//   (나) 바로 뒤가 백틱인 html(태그드 템플릿)  (다) <html·</html·doctype html(문서 뼈대)  (라) text/html(Content-Type)
// 모듈 전체를 객체로 받는 import * as·export *는 src/** 어디에도 없다(네임스페이스로 html을 꺼내는 길).
// 한계: 문자열을 이어 붙여 만든 속성 이름(obj["ht" + "ml"])은 못 잡는다(93 (라)와 같이 리뷰 범위).
const IMPORT_HTML = /import\s*(?:type\s+)?\{[^}]*\}\s*from\s*["'][^"']*\/html["']\s*;?/g;
const HTML_WORD = /(?<![\w$])html(?![\w$])/g;
const HTML_ALLOWED = [/(?<![\w$])html(?=\s*`)/g, /<\/?html(?![\w$])/gi, /doctype\s+html(?![\w$])/gi, /text\/html(?![\w$])/gi];
export const HTML_ALIAS = /(?<![\w$.])html(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)+as\b/;
export const HTML_MODULE_FORBIDDEN = [
  [/(?<![\w$.])import\s*\*\s*as\b/, 'import * as(네임스페이스로 html을 꺼내는 길)'],
  [/(?<![\w$.])export\s*\*/, 'export *(네임스페이스 재수출)'],
];
export const HTML_INLINE_FORBIDDEN = [
  [/<script\b/i, '<script(스크립트 0개, CSP)'],
  [/<style\b/i, "<style(CSP style-src 'self')"],
  [/\bstyle\s*=/i, "style 속성(따옴표 없는 값 포함, CSP style-src 'self')"],
];

/** 태그드 템플릿·이름 import·문서 뼈대·text/html을 지운 뒤 남은 낱말 html 수 */
export function htmlWordCount(text) {
  let t = text.replace(IMPORT_HTML, ' ');
  for (const re of HTML_ALLOWED) t = t.replace(re, ' ');
  return (t.match(HTML_WORD) ?? []).length;
}

// files: [{ rel(worker/ 기준), text }]
export function checkHtmlSources(files) {
  const errs = [];
  const msg = (rel, why) => `${rel}: ${why}를 쓰지 않는다(html은 태그드 템플릿으로만, worker.md 구현 중 변경 39)`;
  for (const { rel, text: rawText } of files) {
    if (!rel.startsWith('src/')) continue;
    const text = decodeUnicodeEscapes(rawText);
    for (const [re, why] of HTML_INLINE_FORBIDDEN) if (re.test(text)) errs.push(msg(rel, why));
    for (const [re, why] of HTML_MODULE_FORBIDDEN) if (re.test(text)) errs.push(msg(rel, why));
    if (rel === 'src/core/html.ts') {
      // SafeHtml을 만드는 곳은 html·raw 둘뿐이다(세 번째 mint는 이스케이프 보장을 깬다)
      const mints = (text.match(/\bnew\s+SafeHtml\s*\(/g) ?? []).length;
      if (mints !== 2) errs.push(`${rel}: new SafeHtml( ${mints}개 ≠ 2개(html·raw만 SafeHtml을 만든다, worker.md 구현 중 변경 39)`);
      continue;
    }
    if (HTML_ALIAS.test(text)) errs.push(msg(rel, 'html 별칭 import(html as)'));
    const n = htmlWordCount(text);
    if (n > 0) errs.push(msg(rel, `태그드 템플릿 밖의 낱말 html ${n}개(호출형·값으로 넘김·속성 접근·재수출·주석, 주석에서는 "HTML"로 쓴다)`));
  }
  return errs;
}

// wrangler dev E2E(worker.md 구현 중 변경 40·41, cicd.md 100): 파일 넷이 있고(all), worker/scripts·worker/test의 원문(주석 포함)에
//   - 원격 R2 플래그: 씨앗은 로컬 miniflare 버킷뿐이다(실제 R2 금지)
//   - 낱말 bulk(E2E_FILES·scripts/만): 숨은 묶음 put은 응답 상태를 보지 않는다(씨앗은 하나씩 object put)
//   - 로그 등급 플래그: warn 이상이면 Worker의 JSON 로그 줄까지 사라져 카나리 검사가 빈 출력으로 통과한다(40 (가))
// 가 없다. 금지 낱말은 이 검사를 위해 쓰는 파일(단위 테스트)도 이어 붙여 쓴다.
export const E2E_FILES = ['scripts/e2e-dev.mjs', 'scripts/fake-chzzk-server.mjs', 'test/e2e-lib.mjs', 'test/e2e-lib.d.mts'];
const E2E_BULK = /\bbulk\b/i;
const E2E_FORBIDDEN = [
  [/--remote\b/, '--remote(E2E의 R2는 로컬 miniflare 버킷뿐이다)'],
  [E2E_BULK, '낱말 bulk(숨은 r2 묶음 put은 put 응답 상태를 보지 않는다. 하나씩 object put)'],
  [/--log-level\b/, '--log-level(Worker 로그 줄까지 지워 카나리 검사가 아무것도 보지 않고 통과한다, worker.md 구현 중 변경 40 (가))'],
];
export function checkE2eSources(files, { all = false } = {}) {
  const errs = [];
  for (const { rel, text } of files) {
    if (!rel.startsWith('scripts/') && !rel.startsWith('test/')) continue;
    // 낱말 bulk는 E2E 도구(E2E_FILES·scripts/)만 본다: 다른 vitest 파일의 "bulk revoke" 같은 주석은 R2 묶음 put이 아니다
    const toolFile = rel.startsWith('scripts/') || E2E_FILES.includes(rel);
    for (const [re, msg] of E2E_FORBIDDEN) {
      if (re === E2E_BULK && !toolFile) continue;
      if (re.test(text)) errs.push(`${rel}: ${msg}`);
    }
  }
  if (all) for (const f of E2E_FILES) if (!files.some(({ rel }) => rel === f)) errs.push(`${f}: E2E 파일이 없다(worker.md 구현 중 변경 41 (가))`);
  return errs;
}

// dir 아래 일반 파일(심볼릭 링크·FIFO 제외)을 worker/ 기준 경로로. node_modules·dist·.wrangler는 들어가지 않는다
function listFiles(workerRoot, rel) {
  const out = [];
  const abs = join(workerRoot, rel);
  if (!existsSync(abs)) return out;
  for (const e of readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = `${rel}/${e.name}`;
    if (e.isDirectory()) {
      if (!['node_modules', 'dist', '.wrangler'].includes(e.name)) out.push(...listFiles(workerRoot, p));
    } else if (e.isFile() && /\.(?:[cm]?[jt]s|tsx?|json|jsonc)$/.test(e.name)) out.push(p);
  }
  return out;
}

const readText = (p) => readFileSync(p, 'utf8');
// 일반 파일만 읽는다(FIFO·장치를 열면 막힐 수 있다)
function readRegular(p) {
  if (!existsSync(p)) return null;
  if (!lstatSync(p).isFile()) throw new Error(`${p}가 일반 파일이 아니다`);
  return readText(p);
}

// ---- 진입 ----

// 원천 마크다운 원문과 tauri.conf.json 원문 → 오류 목록. 명령 줄(xattr -dr com.apple.quarantine …)이 하나 이상 있어야 하고 모두 productName 경로여야 한다
export function checkLandingAppName(sourceText, tauriConfText, file = LANDING_APP_NAME_FILES[0]) {
  let name;
  try {
    name = JSON.parse(tauriConfText)?.productName;
  } catch (e) {
    return [`${TAURI_CONF}: JSON 해석 실패: ${e.message}`];
  }
  if (typeof name !== 'string' || !name) return [`${TAURI_CONF}: productName이 없다`];
  // ! 는 대화형 zsh·bash의 큰따옴표 안에서도 history expansion이라 붙여 넣은 명령이 깨진다
  if (/["`$\\!]/.test(name)) return [`${TAURI_CONF}: productName에 셸 큰따옴표 안에서 뜻이 바뀌는 글자(" \` $ \\ !)가 있다`];
  const lines = sourceText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('xattr -dr com.apple.quarantine'));
  if (lines.length === 0) return [`${file}: xattr -dr com.apple.quarantine 명령 줄을 찾지 못했다`];
  const want = `xattr -dr com.apple.quarantine "/Applications/${name}.app"`;
  return lines.filter((l) => l !== want).map((l) => `${file}: xattr 명령 ${JSON.stringify(l)} ≠ ${JSON.stringify(want)}(${TAURI_CONF} productName)`);
}

export function checkWorker(root) {
  const w = join(root, WORKER_DIR);
  const errs = [];
  const add = (file, list) => list.forEach((m) => errs.push(`${WORKER_DIR}/${file}: ${m}`));
  const need = (file) => {
    const t = readRegular(join(w, file));
    if (t === null) errs.push(`${WORKER_DIR}/${file}: 없다`);
    return t;
  };

  // 그림자 설정: 있는지만 본다(열지 않는다)
  for (const f of SHADOW_FILES) {
    if (existsSync(join(w, f))) errs.push(`${WORKER_DIR}/${f}: 두지 않는다(${f === DEFAULT_TYPES_FILE ? `wrangler dev가 이 파일이 있으면 실제 비밀값 파일을 연다. 지우고 pnpm check로 ${TYPES_FILE}를 만든다` : `wrangler가 ${CONFIG_FILE} 대신 고를 수 있다`})`);
  }
  if (existsSync(w)) {
    for (const f of readdirSync(w)) if (OTHER_VITE_CONFIG.test(f) && f !== 'vitest.config.ts') errs.push(`${WORKER_DIR}/${f}: vitest 설정은 vitest.config.ts 하나(다른 설정은 검사되지 않는다)`);
  }
  const wr = need(CONFIG_FILE);
  if (wr !== null) {
    try {
      add('wrangler.jsonc', checkWrangler(parseJsonc(wr)));
    } catch (e) {
      add('wrangler.jsonc', [`JSONC 해석 실패: ${e.message}`]);
    }
  }
  const pkgText = need('package.json');
  if (pkgText !== null) {
    const tools = JSON.parse(readText(join(root, 'scripts/ci/tools.json'))).tools;
    const appPkg = readRegular(join(root, 'app/package.json'));
    const app = appPkg ? JSON.parse(appPkg) : null;
    add('package.json', checkPackage(JSON.parse(pkgText), {
      wrangler: tools.wrangler?.version ?? '(tools.json에 wrangler 없음)',
      packageManager: app?.packageManager,
      playwright: tools.playwright?.version ?? '(tools.json에 playwright 없음)',
      appPlaywright: app ? (app.devDependencies?.[PLAYWRIGHT_PKG] ?? '(없음)') : undefined,
    }));
  }
  const ws = need('pnpm-workspace.yaml');
  if (ws !== null) add('pnpm-workspace.yaml', checkWorkspace(ws));
  const lock = need('pnpm-lock.yaml');
  if (lock === null) errs.push(`${WORKER_DIR}/pnpm-lock.yaml: 독립 lockfile이 있어야 한다(--frozen-lockfile)`);
  // 배포용 wrangler(worker/deploy): package.json 허용 목록과 두 lockfile의 wrangler = tools.json
  const tools = JSON.parse(readText(join(root, 'scripts/ci/tools.json'))).tools;
  const wranglerWant = tools.wrangler?.version;
  const depPkg = need(`${DEPLOY_DIR}/package.json`);
  if (depPkg !== null) {
    const appPkgText = readRegular(join(root, 'app/package.json'));
    try {
      add(`${DEPLOY_DIR}/package.json`, checkDeployPackage(JSON.parse(depPkg), { wrangler: wranglerWant, packageManager: appPkgText ? JSON.parse(appPkgText).packageManager : undefined }));
    } catch (e) {
      add(`${DEPLOY_DIR}/package.json`, [`JSON 해석 실패: ${e.message}`]);
    }
  }
  const depWs = readRegular(join(root, WORKER_DIR, DEPLOY_DIR, 'pnpm-workspace.yaml'));
  if (depWs !== null) add(`${DEPLOY_DIR}/pnpm-workspace.yaml`, checkDeployWorkspace(depWs));
  const depLock = need(`${DEPLOY_DIR}/pnpm-lock.yaml`);
  for (const [file, text] of [['pnpm-lock.yaml', lock], [`${DEPLOY_DIR}/pnpm-lock.yaml`, depLock]]) {
    if (text === null) continue;
    const got = lockedVersions(text, 'wrangler');
    if (!isDeepStrictEqual(got, [wranglerWant])) add(file, [`wrangler ${got.length ? got.join(', ') : '없음'} ≠ tools.json ${wranglerWant}`]);
  }
  const configTs = need('src/config.ts');
  const keys = configTs === null ? null : configKeys(configTs);
  if (configTs !== null && !keys) add('src/config.ts', ['export const CONFIG_KEYS = [ … ] as const; 를 찾지 못했다']);
  const ex = need(EXAMPLE_FILE);
  if (ex !== null && keys) add(EXAMPLE_FILE, checkDevVarsExample(ex, keys));
  const vc = need('vitest.config.ts');
  if (vc !== null) add('vitest.config.ts', checkVitestConfig(vc));
  const tauriConf = readRegular(join(root, TAURI_CONF));
  if (tauriConf === null) errs.push(`${TAURI_CONF}: 없다(랜딩 xattr 경로의 앱 이름 원천)`);
  else
    for (const file of LANDING_APP_NAME_FILES) {
      const text = readRegular(join(root, file));
      if (text === null) errs.push(`${file}: 없다(macOS 설치 명령의 원천)`);
      else errs.push(...checkLandingAppName(text, tauriConf, file));
    }
  const gen = readRegular(join(w, GENERATED_CSS_FILE));
  if (gen !== null) errs.push(...checkGeneratedCss(gen).map((m) => `${WORKER_DIR}/${m}`));
  // 생성 모듈(assets·licenses·help·docs·legal·third-party): 있어야 하고 모양이 맞아야 한다(소스 낱말 검사에서는 뺀다)
  for (const [rel, fn] of [[GENERATED_ASSETS_FILE, checkGeneratedAssets], [GENERATED_LICENSES_FILE, checkGeneratedLicenses], [GENERATED_HELP_FILE, checkGeneratedHelp], [GENERATED_DOCS_FILE, checkGeneratedDocs], [GENERATED_LEGAL_FILE, checkGeneratedLegal], [GENERATED_THIRD_PARTY_FILE, checkGeneratedThirdParty]]) {
    const g = need(rel);
    if (g !== null) errs.push(...fn(g).map((m) => `${WORKER_DIR}/${m}`));
  }
  const files = [...listFiles(w, 'src'), ...listFiles(w, 'test'), ...listFiles(w, 'scripts'), ...listFiles(w, E2E_DIR), 'vitest.config.ts', PLAYWRIGHT_CONFIG, 'wrangler.jsonc', 'tsconfig.json']
    .filter((rel) => !GENERATED_MODULES.includes(rel) && existsSync(join(w, rel)))
    .map((rel) => ({ rel, text: readRegular(join(w, rel)) }));
  errs.push(...checkSources(files).map((m) => `${WORKER_DIR}/${m}`));
  errs.push(...checkCorePurity(files).map((m) => `${WORKER_DIR}/${m}`));
  errs.push(...checkStorePurity(files).map((m) => `${WORKER_DIR}/${m}`));
  errs.push(...checkRawAllowlist(files, { all: true }).map((m) => `${WORKER_DIR}/${m}`));
  errs.push(...checkHtmlSources(files).map((m) => `${WORKER_DIR}/${m}`));
  errs.push(...checkOutbound(files, { all: true }).map((m) => `${WORKER_DIR}/${m}`));
  errs.push(...checkReleaseSources(files, { all: true }).map((m) => `${WORKER_DIR}/${m}`));
  errs.push(...checkCrashSources(files, { all: true }).map((m) => `${WORKER_DIR}/${m}`));
  errs.push(...checkE2eSources(files, { all: true }).map((m) => `${WORKER_DIR}/${m}`));
  return errs;
}

export function checkDist(root) {
  const w = join(root, WORKER_DIR);
  const errs = [];
  const meta = readRegular(join(w, 'dist/bundle-meta.json'));
  if (meta === null) errs.push(`${WORKER_DIR}/dist/bundle-meta.json이 없다(pnpm build = deploy --dry-run --outdir dist --metafile 뒤에 돈다)`);
  else {
    const m = JSON.parse(meta);
    const inputs = Object.keys(m.inputs ?? {});
    if (inputs.length === 0) errs.push(`${WORKER_DIR}/dist/bundle-meta.json: 입력이 없다`);
    // 번들에 들어간 모듈은 우리 소스뿐이다(런타임 의존성 0. 의존성이 코드를 끼우면 여기 보인다, 위험 R3)
    for (const i of inputs) if (!/^src\/[\w./-]+\.ts$/.test(i) || i.includes('..')) errs.push(`${WORKER_DIR}/dist: 번들 입력이 src/*.ts가 아니다: ${i}`);
  }
  if (!existsSync(join(w, 'dist/index.js'))) errs.push(`${WORKER_DIR}/dist/index.js가 없다`);
  // deploy --dry-run은 dist/wrangler.json을 쓰지 않는다(worker.md 구현 중 변경 2). W8 worker-bundle(release.mjs)이 만든다
  const dw = readRegular(join(w, 'dist/wrangler.json'));
  if (dw !== null) {
    const cfg = JSON.parse(dw);
    for (const p of findKeys(cfg, FORBIDDEN_KEYS)) errs.push(`${WORKER_DIR}/dist/wrangler.json: 금지 키 ${p}`);
    for (const e of varsErrors(cfg.vars)) errs.push(`${WORKER_DIR}/dist/wrangler.json: ${e}`);
    // 원본에서 main·no_bundle만 바꾼 것이어야 한다(다른 설정이 묶음에 섞이지 않게)
    const src = readRegular(join(w, CONFIG_FILE));
    if (src !== null) {
      let want;
      try {
        want = deployConfig(parseJsonc(src));
      } catch (e) {
        errs.push(`${WORKER_DIR}/${CONFIG_FILE}: JSONC 해석 실패: ${e.message}`);
      }
      if (want && !isDeepStrictEqual(cfg, want)) errs.push(`${WORKER_DIR}/dist/wrangler.json은 원본에서 main(${DEPLOY_MAIN})·no_bundle·assets.directory만 바꾼 것이어야 한다`);
    }
  }
  return errs;
}

// ---- CI 누출 씨앗(--sentinel) ----

export const inCI = (env) => env.CI === 'true' || env.CI === '1';

// worker gate의 pnpm check·vitest 전에 실제 비밀값 파일 자리에 가짜 키 하나를 심는다. 로컬에서는 그 자리가 1Password FIFO라
// 아무것도 하지 않는다. CI에서도 O_EXCL(wx)이라 무엇이든 이미 있으면(FIFO 포함) 열지 않고 EEXIST로 실패한다.
export function plantSentinel(root, env = process.env) {
  if (!inCI(env)) return { errs: [], note: '로컬이라 건너뜀(CI에서만 심는다)' };
  const p = join(root, WORKER_DIR, REAL_FILE);
  try {
    writeFileSync(p, SENTINEL_TEXT, { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') return { errs: [`${WORKER_DIR}/${REAL_FILE}가 이미 있다: CI 체크아웃에는 없어야 한다(열지 않고 멈춘다)`] };
    throw e;
  }
  return { errs: [], note: `${WORKER_DIR}/${REAL_FILE}에 ${SENTINEL_KEY} 씨앗을 심었다` };
}

// vitest·pnpm check 뒤: 씨앗을 지우고(일반 파일이고 크기가 씨앗과 같을 때만, 읽지 않는다) 타입 생성물에 씨앗 키가 없는지 본다.
// vitest 쪽 누출은 test/bindings.test.ts의 "문자열 바인딩 집합 = CONFIG_KEYS"가 이미 실패시켰다.
export function checkSentinel(root, env = process.env) {
  if (!inCI(env)) return { errs: [], note: '로컬이라 건너뜀(CI에서만 본다)' };
  const w = join(root, WORKER_DIR);
  const p = join(w, REAL_FILE);
  const errs = [];
  let st = null;
  try {
    st = lstatSync(p);
  } catch {
    errs.push(`${WORKER_DIR}/${REAL_FILE} 씨앗이 없다(--sentinel plant가 먼저 돈다)`);
  }
  if (st) {
    if (st.isFile() && st.size === Buffer.byteLength(SENTINEL_TEXT)) unlinkSync(p);
    else errs.push(`${WORKER_DIR}/${REAL_FILE}가 씨앗이 아니다(일반 파일·크기 다름): 지우지 않는다`);
  }
  const types = readRegular(join(w, TYPES_FILE));
  if (types === null) errs.push(`${WORKER_DIR}/${TYPES_FILE}가 없다(pnpm check가 먼저 돈다)`);
  else if (types.includes(SENTINEL_KEY)) errs.push(`${WORKER_DIR}/${TYPES_FILE}에 ${SENTINEL_KEY}가 있다: wrangler types가 실제 비밀값 파일을 읽었다(--env-file 확인, worker.md 구현 중 변경 4)`);
  return { errs, note: errs.length ? undefined : `씨앗을 지웠고 ${TYPES_FILE}에 ${SENTINEL_KEY}가 없다` };
}

export function main(argv, env = process.env) {
  let root = ROOT_DEFAULT;
  let mode = 'source';
  const usage = () => {
    console.error('사용법: worker-config.mjs [--dist | --sentinel plant|check] [--root <dir>]');
    return 2;
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root' && i + 1 < argv.length) root = resolve(argv[++i]);
    else if (argv[i] === '--dist' && mode === 'source') mode = 'dist';
    else if (argv[i] === '--sentinel' && mode === 'source' && ['plant', 'check'].includes(argv[i + 1])) mode = `sentinel-${argv[++i]}`;
    else return usage();
  }
  let errs;
  let note;
  if (mode === 'sentinel-plant') ({ errs, note } = plantSentinel(root, env));
  else if (mode === 'sentinel-check') ({ errs, note } = checkSentinel(root, env));
  else errs = mode === 'dist' ? checkDist(root) : checkWorker(root);
  for (const e of errs) console.error(e);
  if (errs.length === 0) console.log(`worker-config ${mode}: ${note ?? '위반 없음'}`);
  return errs.length ? 1 : 0;
}

// 심볼릭 링크 경로(/tmp → /private/tmp 등)로 불러도 main이 돌도록 실제 경로로 비교한다
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
