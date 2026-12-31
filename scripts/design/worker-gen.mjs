#!/usr/bin/env node
// Worker 생성 모듈의 생성기·검사기(docs/design/system/web.md §9·governance.md §12 (e), 계약 §2.2). 의존성 0.
//   icons     app/src/lib/components/ui/icons.ts → worker/src/http/icons.generated.ts (Worker가 쓰는 것만, WORKER_ICONS)
//   assets    worker/assets/{icon.svg,favicon.ico,apple-touch-icon.png,og.png,shot-*-{light,dark}.webp} + site-css.generated.ts
//             → worker/src/http/assets.generated.ts(이름 → 해시) + worker/public/(정적 자산: 해시 붙은 그림·아이콘·스타일시트, favicon.ico, _headers)
//             정적 자산은 Worker를 부르지 않고 나간다(하루 요청 한도에 들지 않는다, web.md 구현 중 변경 65). 영상은 Range 206이 필요해 Worker가 낸다
//   licenses  licenses/{lucide,hlsjs}.txt + LICENSE.md → worker/src/http/licenses.generated.ts (절 순서 = PATHS.licenses 순서).
//             고지 머리의 'Used in:' 줄(저장소 경로)은 옮기지 않는다(사이트에 저장소 경로를 내지 않는다, 사이트 개편 K6).
//             LICENSE.md(앱 자체의 PolyForm Strict 원문)는 APP_LICENSE로 옮긴다: Required Notice 줄의 저장소 주소는 운영자 표기로 바꾸고 <주소>의 꺾쇠를 뗀다
//   help      help/*.md(+ help/ids.json) → worker/src/http/help.generated.ts
//   docs      site/docs/*.md + site/docs/index.json + release/notes/*.md·release/note-dates.json(‘바뀐 점’ 장) → worker/src/http/docs.generated.ts (DOCS_NAV·DOCS)
//   legal     site/legal/{privacy,terms}.md(지금 판, LEGAL) + site/legal/prior/<slug>-<시행일>.md(이전 판, LEGAL_PRIOR) → worker/src/http/legal.generated.ts
//   마크다운 셋은 scripts/design/markdown.mjs 부분집합 하나로 읽고 서로의 링크·앵커를 확인한다(ADR-0039)
// 사용: node scripts/design/worker-gen.mjs --write|--check [icons assets licenses help docs legal …] [--root <dir>]   (대상이 없으면 전부)
//   --write  생성물을 다시 쓴다. help는 help/ids.json에 새 id를 덧붙인다(지우지 않는다: 추가만).
//   --check  원천에서 다시 만든 결과와 저장된 생성물이 바이트로 같은지 본다. 다시 래스터하지 않는다(PNG·ICO 바이트를 옮길 뿐).
//            assets는 헤더를 읽어 크기도 본다: og 1200×630, apple-touch 180×180, ico는 16·32 층 둘, 그림 WebP는 CSS × 2.5와 합계 예산.
//            help는 ids.json 규칙도 본다.
// 위반이 있으면 한 줄씩 stderr에 쓰고 1, 쓰기·원천 오류도 1, 사용법 오류는 2다.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GenError } from './gen-error.mjs';
import { parseIcons } from './icons.mjs';
import { linkErrors, parseMarkdown } from './markdown.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TARGETS = ['icons', 'assets', 'licenses', 'help', 'docs', 'legal'];

/** Worker가 쓰는 아이콘(foundations §9.1 은유: 정보·휴대폰 안내·완료·오류·경고·접힘). icon.ts의 WorkerIconName이 이 키다 */
// download·play: 문서 첫 화면 ‘시작하기’ 카드 그림(사이트 개편 2026-12-17 문서 셸)
export const WORKER_ICONS = ['info', 'monitor', 'circle-check', 'circle-x', 'triangle-alert', 'chevron-right', 'download', 'play', 'x'];

/**
 * 웹 페이지의 앱 화면 그림(ADR-0040, docs/design/system/web.md §10): 이름 → CSS 크기 [폭, 높이].
 * 파일은 `<이름>-light.webp`·`<이름>-dark.webp` 두 벌이고 픽셀은 CSS 크기 × SHOT_SCALE다(worker/scripts/app-shots.mjs가 찍는다).
 * worker/src/http/shot.ts SHOT_SIZE와 같은 표다(assets.test가 맞춘다)
 */
export const SHOTS = {
  // 랜딩 첫 그림: 채널 화면(2026-12-28)
  'shot-home': [704, 520],
  'shot-quality': [704, 584],
  'shot-range': [704, 584],
  'shot-jobs': [704, 520],
  'shot-settings': [704, 1000],
  'shot-login': [704, 424],
  'shot-account': [704, 204],
  // 랜딩 기능 줄 부분 잘라 보기(2026-12-17). 구간 부분은 다운로드 창 왼쪽 칸의 폭이다
  'shot-range-card': [412, 258],
  'shot-jobs-active': [412, 258],
  'shot-editors': [552, 158],
  // 휴대폰 판(599 이하, 2026-12-25): 앱을 좁은 창에서 다시 배치해 찍은 그림. 문서 원천에는 쓰지 않는다(렌더러가 source로 붙인다)
  'shot-login-narrow': [316, 504],
  'shot-quality-narrow': [316, 566],
  'shot-range-card-narrow': [300, 190],
  'shot-editors-narrow': [300, 190],
};
/** 휴대폰 판 이름인가. 마크다운 그림 이름으로는 쓸 수 없다 */
export const isNarrow = (name) => name.endsWith('-narrow');
/** 파일 픽셀 = CSS × 2.5(사이트 개편 5회차: 히어로 1120·그림 800 폭을 DPR 2 화면에서 늘리지 않는다). CSS 크기는 모두 짝수다 */
export const SHOT_SCALE = 2.5;
export const SHOT_SCHEMES = ['light', 'dark'];
/** 그림 합계 예산(바이트). 파일은 SHOT_MAX_FILES개 이하(ADR-0040. 사이트 개편 K3에서 8 → 12, 600 → 720 KiB, 5회차에 배율 2 → 2.5로 1000 KiB.
 * 6회차: 휴대폰 판 셋을 지우고 그 자리에 히어로 720 판·로그인·계정 메뉴 그림. 7회차(2026-12-17): 넓은 판을 빼고 랜딩 잘라 보기 둘,
 * 그림 일곱 × 라이트·다크 = 14파일). 한 페이지가 받는 것은 그 화면 폭·테마의
 * 한 벌뿐이다: 합계는 Worker 묶음 크기 상한이다. 2026-12-25(0.22.2): 찍기 버튼 그림과 휴대폰 판 셋을 더해 24파일·1300 KiB.
 * 2026-12-28(새 앱 화면): 합계 예산은 그대로 두고 파일만 28개(아래) */
export const SHOT_BUDGET = 1300 * 1024;
// 2026-12-28: 찍기 버튼 그림(넓은·휴대폰)을 빼고 채널 화면, 화질 목록(넓은·휴대폰), 구간 부분의 휴대폰 판을 더해 28
export const SHOT_MAX_FILES = 28;
/** 문서의 짧은 영상(소리 없음, ADR-0801): 이름 → CSS 크기. 라이트·다크 두 벌, worker/scripts/app-flow.spec.ts가 찍는다 */
export const CLIPS = { flow: [704, 584], 'flow-narrow': [316, 620] };
/** 영상 합계 예산(바이트). 휴대폰 판을 더해 500 → 900 KiB(0.22.2). 한 사람이 받는 것은 한 벌이다 */
export const CLIP_BUDGET = 900 * 1024;
const clipFiles = () => Object.keys(CLIPS).flatMap((n) => SHOT_SCHEMES.map((s) => `${n}-${s}.mp4`));
const shotFiles = () => Object.keys(SHOTS).flatMap((n) => SHOT_SCHEMES.map((s) => `${n}-${s}.webp`));

/** 체크인 에셋. 순서가 생성물의 키 순서다 */
export const ASSET_FILES = [
  { name: 'icon.svg', type: 'image/svg+xml' },
  { name: 'favicon.ico', type: 'image/x-icon' },
  { name: 'apple-touch-icon.png', type: 'image/png' },
  { name: 'og.png', type: 'image/png' },
  ...shotFiles().map((name) => ({ name, type: 'image/webp' })),
  ...clipFiles().map((name) => ({ name, type: 'video/mp4' })),
];

export const PATHS = {
  appIcons: 'app/src/lib/components/ui/icons.ts',
  assetsDir: 'worker/assets',
  /** 정적 자산 폴더(wrangler.jsonc assets.directory). 통째로 생성물이다 */
  publicDir: 'worker/public',
  siteCss: 'worker/src/http/site-css.generated.ts',
  /** /licenses에 나오는 고지 절. 순서가 곧 화면 순서다 */
  licenses: [
    { name: 'Lucide', file: 'licenses/lucide.txt', id: 'lucide' },
    // 머리 줄의 버전은 앱이 실제로 싣는 버전(app/package.json dependencies)으로 적는다(사이트 개편 3회차 licenses-hlsjs-version-stale)
    { name: 'hls.js', file: 'licenses/hlsjs.txt', id: 'hlsjs', pkg: 'hls.js' },
  ],
  /** /licenses의 절 앵커(문서 링크 검사용). 앱 라이선스 절은 app, 나머지는 위 id(reading-view LICENSE_FACTS와 같다, reading.test) */
  licenseAnchors: ['app', 'lucide', 'hlsjs'],
  /** ‘바뀐 점’ 장: 머리 글과 버전별 노트·날짜 */
  changes: 'site/changes.json',
  notesDir: 'release/notes',
  noteDates: 'release/note-dates.json',
  /** 앱 자체의 라이선스 원문(약관 제13조가 가리킨다) */
  appLicense: 'LICENSE.md',
  /** 앱 프런트 의존성 버전의 원천(고지 머리 줄의 버전) */
  appPackage: 'app/package.json',
  helpDir: 'help',
  ids: 'help/ids.json',
  patterns: 'docs/design/system/patterns.md',
  /** 사용자 문서(ADR-0039): 장마다 md 하나 + 목록 묶음 index.json */
  docsDir: 'site/docs',
  docsIndex: 'site/docs/index.json',
  /** 정책 문서(ADR-0035): 이 순서로 생성물에 들어간다 */
  legalDir: 'site/legal',
  legal: ['privacy', 'terms'],
  /**
   * 정책 이전 판(이슈 #338): `<slug>-<YYYY-MM-DD 시행일>.md`, 주소는 /<slug>/<시행일>. 그 판이 화면에 보이던 글 그대로 두고
   * {{상수}}는 그때 값의 글자로 굳힌다(코드 값이 바뀌어도 지난 판 글이 따라 바뀌지 않게)
   */
  legalPriorDir: 'site/legal/prior',
  out: {
    icons: 'worker/src/http/icons.generated.ts',
    assets: 'worker/src/http/assets.generated.ts',
    licenses: 'worker/src/http/licenses.generated.ts',
    help: 'worker/src/http/help.generated.ts',
    docs: 'worker/src/http/docs.generated.ts',
    legal: 'worker/src/http/legal.generated.ts',
  },
};

const ID_RE = /^[a-z0-9-]+$/;
const HEADER = (target, source) => `// 생성물(node scripts/design/worker-gen.mjs --write ${target}). 손으로 고치지 않는다. 원천: ${source}\n`;

/** 원천 오류. 메시지가 그대로 출력된다 */
export { GenError };

const norm = (s) => s.replace(/\r\n/g, '\n');

function readText(root, rel) {
  const p = join(root, rel);
  if (!existsSync(p)) throw new GenError(`${rel}: 파일이 없다`);
  return norm(readFileSync(p, 'utf8'));
}

// ───────────────────────── icons ─────────────────────────

const q = (s) => `'${s}'`;

export function buildIcons(root) {
  const parsed = parseIcons(readText(root, PATHS.appIcons));
  if (parsed === null) throw new GenError(`${PATHS.appIcons}: ICONS 객체를 찾지 못했다`);
  const byName = new Map(parsed.map((x) => [x.name, x]));
  const entries = WORKER_ICONS.map((name) => {
    const ic = byName.get(name);
    if (!ic) throw new GenError(`${PATHS.appIcons}: Worker 아이콘 ${name}이(가) 없다`);
    const m = ic.meta;
    if (!m || m.set === undefined || m.name === undefined || m.version === undefined) throw new GenError(`${PATHS.appIcons}: ${name}의 메타(set·name·version)가 없다`);
    for (const p of ic.paths) if (p.includes("'") || p.includes('\\') || p.includes('\n')) throw new GenError(`${PATHS.appIcons}: ${name}의 path에 옮길 수 없는 글자가 있다`);
    const key = /^[A-Za-z_$][\w$]*$/.test(name) ? name : q(name);
    return `  ${key}: { set: ${q(m.set)}, name: ${q(m.name)}, version: ${q(m.version)}, paths: [\n${ic.paths.map((p) => `    ${q(p)},\n`).join('')}  ] },\n`;
  });
  return { file: PATHS.out.icons, text: `${HEADER('icons', PATHS.appIcons)}export const ICONS = {\n${entries.join('')}} as const;\n` };
}

// ───────────────────────── assets ─────────────────────────

/** 에셋 바이트. svg는 줄끝을 LF로 맞춘다(autocrlf 체크아웃에서도 해시가 같다). PNG·ICO는 그대로 */
function assetBytes(root, name) {
  const rel = `${PATHS.assetsDir}/${name}`;
  const p = join(root, rel);
  if (!existsSync(p)) throw new GenError(`${rel}: 파일이 없다(${name.endsWith('.webp') ? 'worker/scripts/app-shots.mjs' : 'worker/scripts/render-assets.mjs'}로 만들어 체크인한다)`);
  const raw = readFileSync(p);
  return name.endsWith('.svg') ? Buffer.from(norm(raw.toString('utf8')), 'utf8') : raw;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** PNG 머리의 { width, height }. PNG가 아니면 null */
export function pngSize(buf) {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG) || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/**
 * WebP 머리의 { width, height, lossless }. WebP가 아니면 null. 첫 청크만 본다:
 * VP8(손실, 프레임 머리의 14비트 폭·높이) · VP8L(무손실, 14비트 폭-1·높이-1) · VP8X(확장, 24비트 캔버스 폭-1·높이-1)
 */
export function webpSize(buf) {
  if (buf.length < 30 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('latin1', 12, 16);
  if (chunk === 'VP8 ') {
    // 프레임 머리: 3바이트 태그 + 시작 코드 9d 01 2a + 폭·높이(하위 14비트)
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, lossless: false };
  }
  if (chunk === 'VP8L') {
    if (buf[20] !== 0x2f) return null;
    const b = buf.readUInt32LE(21);
    return { width: (b & 0x3fff) + 1, height: ((b >>> 14) & 0x3fff) + 1, lossless: true };
  }
  if (chunk === 'VP8X') {
    return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1, lossless: null };
  }
  return null;
}

/** ICO 머리의 층 목록 [{ width, height, png }]. ICO가 아니면 null */
export function icoLayers(buf) {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const n = buf.readUInt16LE(4);
  if (n < 1 || buf.length < 6 + n * 16) return null;
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = 6 + i * 16;
    const size = buf.readUInt32LE(o + 8);
    const off = buf.readUInt32LE(o + 12);
    if (off + size > buf.length) return null;
    const png = pngSize(buf.subarray(off, off + size));
    out.push({ width: buf[o] === 0 ? 256 : buf[o], height: buf[o + 1] === 0 ? 256 : buf[o + 1], png });
  }
  return out;
}

/** 에셋 크기 규칙 → 위반 메시지 배열 */
export function assetSizeErrors(bytesOf) {
  const errs = [];
  const want = (name, w, h) => {
    const s = pngSize(bytesOf(name));
    if (s === null) errs.push(`${PATHS.assetsDir}/${name}: PNG가 아니다`);
    else if (s.width !== w || s.height !== h) errs.push(`${PATHS.assetsDir}/${name}: 크기 ${s.width}×${s.height} ≠ ${w}×${h}`);
  };
  want('og.png', 1200, 630);
  want('apple-touch-icon.png', 180, 180);
  // 앱 화면 그림: WebP, 픽셀 = CSS × SHOT_SCALE, 합계 예산(ADR-0040)
  const shots = shotFiles();
  if (shots.length > SHOT_MAX_FILES) errs.push(`그림 파일 ${shots.length}개 > ${SHOT_MAX_FILES}개(ADR-0040 예산)`);
  let total = 0;
  for (const name of shots) {
    const b = bytesOf(name);
    total += b.length;
    const [cw, ch] = SHOTS[name.replace(/-(?:light|dark)\.webp$/, '')];
    const s = webpSize(b);
    if (s === null) errs.push(`${PATHS.assetsDir}/${name}: WebP가 아니다`);
    else if (s.width !== cw * SHOT_SCALE || s.height !== ch * SHOT_SCALE) errs.push(`${PATHS.assetsDir}/${name}: 크기 ${s.width}×${s.height} ≠ ${cw * SHOT_SCALE}×${ch * SHOT_SCALE}(CSS ${cw}×${ch}의 ${SHOT_SCALE}배)`);
  }
  if (total > SHOT_BUDGET) errs.push(`그림 합계 ${total}바이트 > 예산 ${SHOT_BUDGET}바이트(${SHOT_BUDGET / 1024} KiB, ADR-0040)`);
  let clips = 0;
  for (const name of clipFiles()) {
    const b = bytesOf(name);
    clips += b.length;
    if (b.toString('latin1', 4, 8) !== 'ftyp') errs.push(`${PATHS.assetsDir}/${name}: MP4가 아니다`);
  }
  if (clips > CLIP_BUDGET) errs.push(`영상 합계 ${clips}바이트 > 예산 ${CLIP_BUDGET}바이트(${CLIP_BUDGET / 1024} KiB, ADR-0801)`);
  const layers = icoLayers(bytesOf('favicon.ico'));
  if (layers === null) errs.push(`${PATHS.assetsDir}/favicon.ico: ICO가 아니다`);
  else {
    for (const s of [16, 32]) {
      const l = layers.find((x) => x.width === s && x.height === s);
      if (!l) errs.push(`${PATHS.assetsDir}/favicon.ico: ${s}×${s} 층이 없다`);
      else if (l.png === null || l.png.width !== s || l.png.height !== s) errs.push(`${PATHS.assetsDir}/favicon.ico: ${s}×${s} 층이 그 크기의 PNG가 아니다`);
    }
  }
  return errs;
}

/**
 * 웹 마크와 앱 아이콘이 같은 그림인지(사이트 개편 K1, ADR-0041 3회차). worker/assets/icon.svg는 앱 아이콘 원본(APP_ICON)을 바이트 그대로 옮긴 것이다.
 * 앱 아이콘의 D5 파랑 판은 feat/installer-v2(커밋 158f19ea)에 있고 아직 master에 없다: 그 병합 전까지는 앱 쪽이 바로 앞 판(청록)인 것도 받는다.
 * 그 밖의 경우(앱 아이콘이 또 바뀜, 웹 마크만 바뀜)는 위반이다. 앱 원본이 없는 루트(생성기 테스트의 합성 루트)는 보지 않는다
 */
export const APP_ICON = 'app/src-tauri/icons/icon-source.svg';
/** D5 파랑 판(158f19ea의 icon-source.svg)과 그 바로 앞 청록 판의 SHA-256(LF 기준) */
export const APP_ICON_D5_SHA256 = '1cfb79e6dd2c87eca5176aa88db754f6ce0203516332738d8320154175d0e689';
export const APP_ICON_PREV_SHA256 = '36cb7b834480f4837ef9f585bb75bd224324fd9264ba4bddf1d896028db50dd1';
export function iconParityErrors(root) {
  const appPath = join(root, APP_ICON);
  if (!existsSync(appPath)) return [];
  const sha = (buf) => createHash('sha256').update(buf).digest('hex');
  const web = sha(assetBytes(root, 'icon.svg'));
  const app = sha(Buffer.from(norm(readFileSync(appPath, 'utf8')), 'utf8'));
  if (web === app) return [];
  if (web === APP_ICON_D5_SHA256 && app === APP_ICON_PREV_SHA256) return [];
  return [`${PATHS.assetsDir}/icon.svg: 앱 아이콘(${APP_ICON})과 다른 그림이다. 앱 원본을 그대로 복사하고 worker/scripts/render-assets.mjs를 다시 돌린다(ADR-0041 K1)`];
}

/** 정적 자산의 응답 헤더. Worker가 만든 응답에는 붙지 않는다. 해시가 붙은 이름만 불변이다 */
export const HEADERS_FILE = `/assets/*
  Cache-Control: public, max-age=31536000, immutable
  X-Content-Type-Options: nosniff
/clips/*
  Cache-Control: public, max-age=31536000, immutable
  X-Content-Type-Options: nosniff
/favicon.ico
  Cache-Control: public, max-age=86400
  X-Content-Type-Options: nosniff
`;

/** 스타일시트 생성 모듈의 { css, hash } */
function siteCss(root) {
  const m = /^export const SITE_CSS = `([^`\\$]*)`;\nexport const SITE_CSS_HASH = "([0-9a-f]{16})";$/m.exec(readText(root, PATHS.siteCss));
  if (!m) throw new GenError(`${PATHS.siteCss}: SITE_CSS·SITE_CSS_HASH를 찾지 못했다(node scripts/design/tokens.mjs --write)`);
  return { css: m[1], hash: m[2] };
}

const hashed = (name, hash) => name.replace(/(\.[a-z0-9]+)$/, `.${hash}$1`);

export function buildAssets(root) {
  const css = siteCss(root);
  const files = new Map([
    ['_headers', Buffer.from(HEADERS_FILE, 'utf8')],
    [`assets/${hashed('site.css', css.hash)}`, Buffer.from(css.css, 'utf8')],
  ]);
  const lines = ASSET_FILES.map(({ name, type }) => {
    const bytes = assetBytes(root, name);
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    // 영상은 공개 주소(/assets/)와 다른 폴더에 둔다: 같은 주소면 Worker를 거치지 않아 Range에 206으로 답하지 못한다
    files.set(`${type === 'video/mp4' ? 'clips' : 'assets'}/${hashed(name, hash)}`, bytes);
    if (name === 'favicon.ico') files.set(name, bytes);
    return `  ${JSON.stringify(name)}: { type: ${JSON.stringify(type)}, hash: ${JSON.stringify(hash)} },\n`;
  });
  return {
    files,
    file: PATHS.out.assets,
    text: `${HEADER('assets', `${PATHS.assetsDir}/`)}export const ASSETS = {\n${lines.join('')}} as const;\n`,
  };
}

/** 정적 자산 폴더에 지금 있는 파일(폴더 기준 상대 경로, / 구분) */
function publicFiles(root) {
  const dir = join(root, PATHS.publicDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/'));
}

/** 정적 자산 폴더 = 만든 파일 집합(바이트까지). 남는 파일은 공개되므로 위반이다 */
function publicErrors(root, files) {
  const errs = [];
  const fix = 'node scripts/design/worker-gen.mjs --write assets';
  for (const [rel, bytes] of files) {
    const p = join(root, PATHS.publicDir, rel);
    if (!existsSync(p)) errs.push(`${PATHS.publicDir}/${rel}: 없다(${fix})`);
    else if (!readFileSync(p).equals(bytes)) errs.push(`${PATHS.publicDir}/${rel}: 원천과 다르다(${fix})`);
  }
  for (const rel of publicFiles(root)) if (!files.has(rel)) errs.push(`${PATHS.publicDir}/${rel}: 만든 목록에 없는 파일이다(그대로 공개된다. ${fix})`);
  return errs;
}

function writePublic(root, files) {
  const dir = join(root, PATHS.publicDir);
  for (const [rel, bytes] of files) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), bytes);
  }
  // 옛 해시의 생성물만 지운다. 모르는 이름은 남겨 두고 --check가 알린다
  for (const rel of publicFiles(root)) if (!files.has(rel) && /^(?:assets|clips)\/[a-z0-9-]+\.[0-9a-f]{16}\.[a-z0-9]+$/.test(rel)) unlinkSync(join(dir, rel));
}

// ───────────────────────── licenses ─────────────────────────

/** 생성 모듈 문자열에 들어가면 안 되는 것(worker-config의 모양 검사와 같은 목록) */
const MODULE_BANNED = [
  [/`/, '백틱'],
  [/\$\{/, '${'],
  [/<script/i, '<script'],
  [/<style/i, '<style'],
  [/data:/i, 'data:'],
];

function bannedIn(text) {
  return MODULE_BANNED.filter(([re]) => re.test(text)).map(([, n]) => n);
}

/** 앱 라이선스의 Required Notice: 저장소 주소 대신 운영자 표기(사이트에 저장소 주소를 내지 않는다). 라이선스를 준 사람은 자기 라이선스에 묶이지 않는다 */
export const APP_NOTICE = 'Required Notice: Copyright 2026 Chanwoo Kim (김찬우, VOD 클립 다운로더 운영자)';

/** 고지 원문에서 사이트에 옮기지 않는 줄: 'Used in:'(저장소 경로·내부 설명) */
export function licenseText(text) {
  return text.replace(/^Used in:.*\n/gm, '');
}

/**
 * LICENSE.md → 사이트용 원문(평문): 첫 줄 Required Notice를 운영자 표기로, <https://…>의 꺾쇠를 떼고,
 * 마크다운 기호만 걷는다(제목 줄의 #·##, 강조 ***·**). 원문 글자는 바꾸지 않는다(사이트 개편 2회차: 화면에 기호가 그대로 보였다)
 */
export function appLicenseText(text) {
  const lines = text.split('\n');
  if (!/^Required Notice: /.test(lines[0] ?? '')) throw new GenError(`${PATHS.appLicense}: 첫 줄이 Required Notice가 아니다`);
  if (!/^# PolyForm Strict License 1\.0\.0$/m.test(text)) throw new GenError(`${PATHS.appLicense}: PolyForm Strict License 1.0.0 원문이 아니다`);
  return [APP_NOTICE, ...lines.slice(1)]
    .join('\n')
    .replace(/<(https:\/\/[^>\s]+)>/g, '$1')
    .replace(/^#{1,6} +/gm, '')
    .replace(/\*{3}([^*\n]+)\*{3}/g, '$1')
    .replace(/\*{2}([^*\n]+)\*{2}/g, '$1');
}

/**
 * 고지 머리 줄 ‘이름 (패키지 버전)’의 버전을 앱이 싣는 버전으로 바꾼다. 앱 package.json이 없는 루트(생성기 테스트의 합성 루트)는 원천 그대로다.
 * 머리 줄 모양이 틀리거나 의존성에 없으면 실패한다(버전이 어긋난 채 생성되지 않게)
 */
export function withPackageVersion(text, name, pkg, root, file) {
  const pj = join(root, PATHS.appPackage);
  if (!existsSync(pj)) return text;
  const version = JSON.parse(readFileSync(pj, 'utf8')).dependencies?.[pkg];
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new GenError(`${PATHS.appPackage}: dependencies의 ${pkg}가 정확한 버전이 아니다`);
  const head = new RegExp(`^${name.replace(/[.]/g, '\\.')} \\(${pkg.replace(/[.]/g, '\\.')} \\d+\\.\\d+\\.\\d+\\)\n`);
  if (!head.test(text)) throw new GenError(`${file}: 첫 줄이 ‘${name} (${pkg} 버전)’ 모양이 아니다`);
  return text.replace(head, `${name} (${pkg} ${version})\n`);
}

export function buildLicenses(root) {
  const app = appLicenseText(readText(root, PATHS.appLicense));
  const appBad = [...bannedIn(app), ...(app.includes('<') ? ['<'] : []), ...(/github/i.test(app) ? ['github'] : [])];
  if (appBad.length) throw new GenError(`${PATHS.appLicense}: 생성 모듈에 옮길 수 없는 글자가 있다: ${appBad.join(', ')}`);
  const entries = PATHS.licenses.map(({ name, file, pkg }) => {
    let text = licenseText(readText(root, file));
    if (pkg !== undefined) text = withPackageVersion(text, name, pkg, root, file);
    const bad = [...bannedIn(text), ...(text.includes('<') ? ['<'] : [])];
    if (bad.length) throw new GenError(`${file}: 생성 모듈에 옮길 수 없는 글자가 있다: ${bad.join(', ')}`);
    return `{ name: ${JSON.stringify(name)}, text: ${JSON.stringify(text)} }`;
  });
  const sources = [...PATHS.licenses.map((l) => l.file), PATHS.appLicense].join(' ');
  return {
    file: PATHS.out.licenses,
    text: `${HEADER('licenses', sources)}export const LICENSES = [${entries.join(', ')}] as const;\nexport const APP_LICENSE = ${JSON.stringify(app)};\n`,
  };
}

// ───────────────────────── 마크다운 원천(help·docs·legal) ─────────────────────────
//
// 세 원천 모두 markdown.mjs의 부분집합 하나로 읽는다(ADR-0039). 생성 모듈 모양:
//   머리 주석 한 줄 → `import type { … } from "./markup";` → 배열 상수 하나 이상(`export const NAME: readonly TYPE[] = [` … `];`).
//   배열 항목은 줄마다 JSON 객체 하나 + 쉼표다(worker-config가 줄마다 JSON으로 읽어 모양을 다시 본다).

const S = JSON.stringify;

/**
 * 그림으로 쓸 수 있는 에셋 → Map<이름, {w,h}>(CSS 크기). png(사이트 아이콘·공유 그림 제외)는 PNG 머리 크기,
 * 앱 화면 그림은 라이트 판 이름(`<이름>-light.webp`)만 쓴다: 렌더러가 다크 판을 source로 붙인다. 크기는 SHOTS의 CSS 크기다.
 */
export function figureSizes(root) {
  const out = new Map();
  for (const f of ASSET_FILES) {
    if (f.type !== 'image/png' || f.name === 'og.png' || f.name === 'apple-touch-icon.png') continue;
    const p = join(root, PATHS.assetsDir, f.name);
    if (!existsSync(p)) continue;
    const size = pngSize(readFileSync(p));
    if (size) out.set(f.name, { w: size.width, h: size.height });
  }
  for (const [n, [w, h]] of Object.entries(SHOTS)) {
    if (isNarrow(n)) continue;
    if (SHOT_SCHEMES.every((s) => existsSync(join(root, PATHS.assetsDir, `${n}-${s}.webp`)))) out.set(`${n}-light.webp`, { w, h });
  }
  for (const [n, [w, h]] of Object.entries(CLIPS)) {
    if (isNarrow(n)) continue;
    if (SHOT_SCHEMES.every((s) => existsSync(join(root, PATHS.assetsDir, `${n}-${s}.mp4`)))) out.set(`${n}-light.mp4`, { w, h });
  }
  return out;
}

function mdNames(root, dir) {
  const d = join(root, dir);
  if (!existsSync(d)) throw new GenError(`${dir}/: 폴더가 없다`);
  return readdirSync(d)
    .filter((n) => n.endsWith('.md'))
    .sort()
    .map((n) => n.slice(0, -3));
}

// ───────────────────────── /help 키보드 단축키 절(DC-08 ②, T08.10) ─────────────────────────

/** 단축키 절의 도움말 주제 id */
export const SHORTCUTS_ID = 'shortcuts';
/** patterns.md §8 표에서 `/help` 절에 싣는 행의 표지(비고 칸) */
export const SHORTCUT_ROW_MARK = '`/help` 행';

/** 키 칸 글자 → 비교용 키 표기: 앞의 "목록: "·"구간 편집 화면: " 같은 자리 말, 뒤 괄호 설명, [[ ]]·공백을 걷어 낸다 */
export function normalizeKeys(cell) {
  return cell
    .replace(/^[가-힣 ]+:\s*/, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\[\[|\]\]/g, '')
    .replace(/\s+/g, '');
}

/** patterns.md 본문 → §8 표에서 표지가 붙은 행의 키 표기 배열(순서대로) */
export function patternShortcutKeys(md) {
  const hit = /(?:^|\n)## 8\. /.exec(md);
  if (!hit) return null;
  const start = hit.index;
  const end = md.indexOf('\n## ', start + 1);
  const sec = md.slice(start, end < 0 ? undefined : end);
  const out = [];
  for (const line of sec.split('\n')) {
    if (!line.startsWith('| ') || line.startsWith('| 키') || !line.includes(SHORTCUT_ROW_MARK)) continue;
    out.push(normalizeKeys(line.slice(2).split(' | ')[0]));
  }
  return out;
}

/**
 * /help 단축키 절(help/shortcuts.md의 첫 표) ↔ patterns.md §8 표지 행: 행 수·순서·키 표기가 같고, 두 OS 표기(⌘ / Ctrl)가 있는 행은 둘 다 적는다
 * → 위반 메시지 배열. patterns.md가 없는 뿌리(생성기 시험의 임시 뿌리)는 표 모양만 본다
 */
export function shortcutTableErrors(page, patternsMd) {
  const where = `${PATHS.helpDir}/${SHORTCUTS_ID}.md`;
  const table = page.blocks.find((b) => b.t === 'table');
  if (!table) return [`${where}: 단축키 표가 없다`];
  const cellText = (c) => c.map((x) => (typeof x === 'string' ? x : 'kbd' in x ? `[[${x.kbd}]]` : '')).join('');
  const keys = table.rows.map((r) => normalizeKeys(cellText(r[r.length - 1])));
  const errs = [];
  keys.forEach((k, i) => {
    if (/⌘/.test(k) !== /Ctrl|Alt/.test(k)) errs.push(`${where}: ${i + 1}번째 행 키 "${k}"는 macOS(⌘)와 그 밖(Ctrl·Alt) 두 표기를 함께 적는다`);
  });
  if (patternsMd === null) return errs;
  const want = patternShortcutKeys(patternsMd);
  if (!want) return [...errs, `${PATHS.patterns}: §8 표를 찾지 못했다`];
  if (want.length !== keys.length) errs.push(`${where}: 행 수 ${keys.length} ≠ ${PATHS.patterns} §8 표의 ${SHORTCUT_ROW_MARK} ${want.length}`);
  else
    want.forEach((k, i) => {
      if (k !== keys[i]) errs.push(`${where}: ${i + 1}번째 행 키 "${keys[i]}" ≠ ${PATHS.patterns} §8 "${k}"`);
    });
  return errs;
}

/** help/*.md 이름 목록(id) */
function helpSource(root) {
  return mdNames(root, PATHS.helpDir);
}

/** ‘바뀐 점’ 장의 slug. 앱의 [바뀐 점] 링크(shell WebPage::Changes)가 여는 주소다 */
export const CHANGES_SLUG = 'changes';

/**
 * ‘바뀐 점’ 장: 머리(site/changes.json의 제목·요지) 뒤에 버전마다 제목·날짜·목록(새 버전부터). 노트는 일반 텍스트라 마크다운으로 읽지 않고 블록을 바로 만든다.
 * 노트와 날짜는 짝이 맞아야 한다(ADR-0815): 버전을 올릴 때 날짜를 빠뜨리면 여기서 실패한다
 */
export function changesPage(root) {
  const dir = join(root, PATHS.notesDir);
  const versions = existsSync(dir) ? readdirSync(dir).flatMap((f) => /^(\d+\.\d+\.\d+)\.md$/.exec(f)?.[1] ?? []) : [];
  const json = (rel) => {
    try {
      return JSON.parse(readText(root, rel));
    } catch (e) {
      throw new GenError(`${rel}: JSON 해석 실패: ${e.message}`);
    }
  };
  const [dates, head] = [json(PATHS.noteDates), json(PATHS.changes)];
  const errs = [
    ...versions.filter((v) => !/^\d{4}-\d{2}-\d{2}$/.test(dates[v] ?? '')).map((v) => `${PATHS.noteDates}: ${v}의 날짜(YYYY-MM-DD)가 없다`),
    ...Object.keys(dates).filter((v) => !versions.includes(v)).map((v) => `${PATHS.noteDates}: ${v}의 노트(${PATHS.notesDir}/${v}.md)가 없다`),
  ];
  if (errs.length) throw new GenError(errs.join('\n'));
  versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  const page = { title: head.title, summary: head.summary, updated: null, effective: null, previous: null, consent: null, change: null, related: ['install'], blocks: [], links: [], ids: [] };
  for (const v of versions) {
    const id = v.replaceAll('.', '-');
    const items = readText(root, `${PATHS.notesDir}/${v}.md`).split(/\r?\n/).flatMap((l) => (l.startsWith('- ') ? [{ c: [l.slice(2).trim()] }] : []));
    page.ids.push(id);
    page.blocks.push({ t: 'h2', id, text: v }, { t: 'p', c: [dates[v].split('-').map((n) => `${Number(n)}.`).join(' ')], meta: true }, { t: 'ul', items });
  }
  return page;
}

/** site/docs/index.json → { groups: [{ title, items: (slug | "/경로" | { href, title, summary }) [] }] } */
function readDocsIndex(root) {
  const rel = PATHS.docsIndex;
  let j;
  try {
    j = JSON.parse(readText(root, rel));
  } catch (e) {
    throw new GenError(`${rel}: JSON 해석 실패: ${e.message}`);
  }
  const ok =
    j !== null &&
    typeof j === 'object' &&
    Object.keys(j).join() === 'groups' &&
    Array.isArray(j.groups) &&
    j.groups.every(
      (g) =>
        g !== null &&
        typeof g === 'object' &&
        Object.keys(g).join() === 'title,items' &&
        typeof g.title === 'string' &&
        Array.isArray(g.items) &&
        g.items.length > 0 &&
        g.items.every(
          (it) =>
            typeof it === 'string' ||
            (it !== null && typeof it === 'object' && Object.keys(it).join() === 'href,title,summary' && [it.href, it.title, it.summary].every((x) => typeof x === 'string')),
        ),
    );
  if (!ok) throw new GenError(`${rel}: { "groups": [{ "title": 글, "items": [slug | "/경로" | { "href", "title", "summary" }] }] } 모양이 아니다`);
  return j;
}

/** 정책 이전 판 원천 → [{ name, slug, date }](정책 순서, 같은 정책은 새 판부터). 폴더가 없으면 빈 목록. 이름 규칙이 틀리면 GenError */
export function legalPriorSource(root) {
  if (!existsSync(join(root, PATHS.legalPriorDir))) return [];
  const re = new RegExp(String.raw`^(${PATHS.legal.join('|')})-(\d{4}-\d{2}-\d{2})$`);
  const real = (d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
  const out = mdNames(root, PATHS.legalPriorDir).map((name) => {
    const m = re.exec(name);
    if (!m || !real(m[2])) throw new GenError(`${PATHS.legalPriorDir}/${name}.md: 이름은 <${PATHS.legal.join('|')}>-<YYYY-MM-DD 시행일>.md다`);
    return { name, slug: m[1], date: m[2] };
  });
  return out.sort((a, b) => PATHS.legal.indexOf(a.slug) - PATHS.legal.indexOf(b.slug) || (a.date < b.date ? 1 : -1));
}

/** 대상별 메타 줄 규칙 */
const META = {
  help: {},
  docs: { summary: 'required', updated: 'optional', related: 'optional' },
  legal: { effective: 'required', updated: 'optional', summary: 'optional', previous: 'optional', consent: 'optional', change: 'optional' },
};

/**
 * 세 원천을 모두 읽어 사이트 경로·앵커 표를 만든다(링크 확인용). 원천 오류는 GenError.
 * → { help: [{ id, …page }], docs: [{ slug, …page }], legal: [{ slug, …page }], prior: [{ slug, date, path, …page }](정책 이전 판), paths, anchors }
 */
export function readSite(root) {
  const figures = figureSizes(root);
  const parse = (rel, kind) => parseMarkdown(readText(root, rel), rel, { headings: kind === 'help' ? 'sub' : true, meta: META[kind], figures });
  const help = helpSource(root).map((id) => ({ id, rel: `${PATHS.helpDir}/${id}.md`, ...parse(`${PATHS.helpDir}/${id}.md`, 'help') }));
  const docs = existsSync(join(root, PATHS.docsDir)) ? mdNames(root, PATHS.docsDir).map((slug) => ({ slug, rel: `${PATHS.docsDir}/${slug}.md`, ...parse(`${PATHS.docsDir}/${slug}.md`, 'docs') })) : [];
  if (existsSync(join(root, PATHS.changes))) docs.push({ slug: CHANGES_SLUG, rel: PATHS.changes, ...changesPage(root) });
  const legal = PATHS.legal.filter((slug) => existsSync(join(root, PATHS.legalDir, `${slug}.md`))).map((slug) => ({ slug, rel: `${PATHS.legalDir}/${slug}.md`, ...parse(`${PATHS.legalDir}/${slug}.md`, 'legal') }));
  const prior = legalPriorSource(root).map(({ name, slug, date }) => ({ slug, date, path: `/${slug}/${date}`, rel: `${PATHS.legalPriorDir}/${name}.md`, ...parse(`${PATHS.legalPriorDir}/${name}.md`, 'legal') }));
  for (const d of docs) if (!ID_RE.test(d.slug)) throw new GenError(`${d.rel}: 파일 이름(slug)이 ^[a-z0-9-]+$가 아니다`);
  const paths = new Set(['/', '/download', '/me', '/docs', '/help', '/licenses', ...docs.map((d) => `/docs/${d.slug}`), ...legal.map((l) => `/${l.slug}`), ...prior.map((p) => p.path)]);
  const anchors = new Map([
    // /help는 한 쪽이다: 주제 id(h2)와 주제 안 절 id(h3)가 한 앵커 집합이다(UI 개편 DC-27 연락 절)
    ['/help', new Set(help.flatMap((h) => [h.id, ...h.ids]))],
    ['/licenses', new Set(PATHS.licenseAnchors)],
    ...docs.map((d) => [`/docs/${d.slug}`, new Set(d.ids)]),
    ...legal.map((l) => [`/${l.slug}`, new Set(l.ids)]),
    ...prior.map((p) => [p.path, new Set(p.ids)]),
  ]);
  const errs = [];
  // 도움말 소제목 id는 /help 한 페이지에 모이므로 장 id를 접두로 둔다(장 id·다른 장의 소제목과 겹치지 않는다)
  for (const h of help) for (const id of h.ids) if (!id.startsWith(`${h.id}-`)) errs.push(`${h.rel}: 소제목 id ${id}는 ${h.id}-로 시작해야 한다`);
  // 접두만으로는 겹침이 막히지 않는다(장 login의 소제목 login-denied ↔ 장 login-denied, 소제목 report-table-1 ↔ 표 이름 id). 그래서 /help 한
  // 페이지에 생기는 id(장 id·소제목 id·reading-view가 renderBlocks(blocks, 장 id)로 만드는 표 이름 id `${장 id}-table-${n}`)를 모두 모아 겹침을 본다
  const helpIds = new Map();
  const claim = (id, rel, what) => {
    const prev = helpIds.get(id);
    if (prev === undefined) helpIds.set(id, `${rel}의 ${what}`);
    else errs.push(`${rel}: ${what} id ${id}가 /help에서 ${prev}와 겹친다`);
  };
  for (const h of help) claim(h.id, h.rel, '장');
  for (const h of help) {
    for (const id of h.ids) claim(id, h.rel, '소제목');
    h.blocks.filter((b) => b.t === 'table').forEach((_, i) => claim(`${h.id}-table-${i + 1}`, h.rel, '표 이름'));
  }
  for (const h of help) errs.push(...linkErrors(h.rel, '/help', h.links, paths, anchors));
  for (const d of docs) {
    errs.push(...linkErrors(d.rel, `/docs/${d.slug}`, d.links, paths, anchors));
    for (const r of d.related) if (!docs.some((x) => x.slug === r) || r === d.slug) errs.push(`${d.rel}: 관련:의 ${r}이(가) 다른 문서 slug가 아니다`);
  }
  // 동의 줄은 이용약관에만, 세 줄을 함께 둔다. 이전 시행 < 시행이고 동의 날짜는 시행일을 넘지 않는다(ADR-0802)
  for (const l of legal) {
    const some = l.previous !== null || l.consent !== null || l.change !== null;
    if (!some) continue;
    if (l.slug !== 'terms' || l.previous === null || l.consent === null || l.change === null) errs.push(`${l.rel}: 이전 시행:·동의:·바뀐 요지:는 이용약관에만 셋을 함께 둔다`);
    else if (l.previous >= l.effective || l.consent.at(-1) > l.effective) errs.push(`${l.rel}: 이전 시행은 시행일보다 이르고 동의 날짜는 시행일을 넘지 않아야 한다`);
  }
  for (const l of legal) errs.push(...linkErrors(l.rel, `/${l.slug}`, l.links, paths, anchors));
  // 이전 판: 시행일은 파일 이름과 같고 그 정책의 지금 판보다 이르다. 동의 줄·관련 줄·{{상수}}는 두지 않는다
  for (const p of prior) {
    const cur = legal.find((l) => l.slug === p.slug);
    if (p.effective !== p.date) errs.push(`${p.rel}: 시행:(${p.effective})이 파일 이름의 날짜(${p.date})와 다르다`);
    if (cur !== undefined && p.date >= cur.effective) errs.push(`${p.rel}: 이전 판의 시행일은 지금 판(${cur.effective})보다 일러야 한다`);
    if (p.previous !== null || p.consent !== null || p.change !== null) errs.push(`${p.rel}: 이전 판에는 이전 시행:·동의:·바뀐 요지:를 두지 않는다`);
    if (p.related.length) errs.push(`${p.rel}: 정책 문서에는 관련: 줄을 두지 않는다`);
    if (/\{\{[A-Z_]+\}\}/.test(readText(root, p.rel))) errs.push(`${p.rel}: 이전 판은 {{상수}} 대신 그때 값을 글자로 적는다`);
    errs.push(...linkErrors(p.rel, p.path, p.links, paths, anchors));
  }
  if (errs.length) throw new GenError(errs.join('\n'));
  return { help, docs, legal, prior, paths, anchors };
}

/** 생성 모듈 안에 들어갈 수 없는 글자 확인(worker-config 모양 검사와 같은 목록) */
function assertClean(rel, value) {
  const text = S(value);
  const bad = [...bannedIn(text), ...(text.includes('<') ? ['<'] : [])];
  if (bad.length) throw new GenError(`${rel}: 생성 모듈에 옮길 수 없는 글자가 있다: ${bad.join(', ')}`);
}

/** 쪽 하나 → 생성물 JSON(필드 순서 고정) */
const pageJson = (slug, p) => ({ slug, title: p.title, summary: p.summary, updated: p.updated, effective: p.effective, related: p.related, ...(p.consent === null ? {} : { terms: { previous: p.previous, consent: p.consent, change: p.change } }), blocks: p.blocks });

function arrayModule(target, source, importLine, arrays) {
  const parts = arrays.map(({ name, type, items }) => `export const ${name}: readonly ${type}[] = [\n${items.map((x) => `  ${S(x)},\n`).join('')}];\n`);
  return `${HEADER(target, source)}${importLine}\n${parts.join('')}`;
}

export function buildHelp(root, { ids = readIds(root), mdIds = helpSource(root) } = {}) {
  if (ids === null) throw new GenError(`${PATHS.ids}: 파일이 없다(--write help가 만든다)`);
  const errs = idsErrors(ids, mdIds);
  if (errs.length) throw new GenError(errs.join('\n'));
  const site = readSite(root);
  const sc = site.help.find((h) => h.id === SHORTCUTS_ID);
  if (sc) {
    const e2 = shortcutTableErrors(sc, existsSync(join(root, PATHS.patterns)) ? readText(root, PATHS.patterns) : null);
    if (e2.length) throw new GenError(e2.join('\n'));
  }
  const items = ids.ids
    .filter((id) => mdIds.includes(id))
    .map((id) => {
      const h = site.help.find((x) => x.id === id);
      const v = { id, title: h.title, blocks: h.blocks };
      assertClean(h.rel, v);
      return v;
    });
  return { file: PATHS.out.help, text: arrayModule('help', `${PATHS.helpDir}/*.md`, 'import type { HelpTopic } from "./markup";', [{ name: 'HELP', type: 'HelpTopic', items }]) };
}

export function buildDocs(root) {
  const site = readSite(root);
  const index = readDocsIndex(root);
  const seen = new Set();
  const errs = [];
  const order = [];
  const nav = index.groups.map((g) => ({
    title: g.title,
    items: g.items.map((it) => {
      if (typeof it === 'object') {
        if (!site.paths.has(it.href)) errs.push(`${PATHS.docsIndex}: ${it.href}는 사이트 경로가 아니다`);
        return { href: it.href, title: it.title, summary: it.summary };
      }
      if (it.startsWith('/')) {
        const l = site.legal.find((x) => `/${x.slug}` === it);
        if (!l) {
          errs.push(`${PATHS.docsIndex}: ${it}는 정책 문서 경로가 아니다(다른 경로는 { href, title, summary }로 적는다)`);
          return { href: it, title: '', summary: null };
        }
        return { href: it, title: l.title, summary: l.summary };
      }
      const d = site.docs.find((x) => x.slug === it);
      if (!d) {
        errs.push(`${PATHS.docsIndex}: ${it}.md가 ${PATHS.docsDir}/에 없다`);
        return { href: `/docs/${it}`, title: '', summary: null };
      }
      if (seen.has(it)) errs.push(`${PATHS.docsIndex}: ${it}가 두 번 있다`);
      seen.add(it);
      order.push(d);
      return { href: `/docs/${it}`, title: d.title, summary: d.summary };
    }),
  }));
  for (const d of site.docs) if (!seen.has(d.slug)) errs.push(`${d.rel}: ${PATHS.docsIndex}의 어느 묶음에도 없다`);
  if (errs.length) throw new GenError(errs.join('\n'));
  // 문서 순서 = 목록 순서(이전·다음이 이 순서를 따른다)
  const pages = order.map((d) => pageJson(d.slug, d));
  for (const [k, p] of pages.entries()) assertClean(order[k].rel, p);
  assertClean(PATHS.docsIndex, nav);
  return {
    file: PATHS.out.docs,
    text: arrayModule('docs', `${PATHS.docsDir}/*.md ${PATHS.docsIndex} ${PATHS.changes} ${PATHS.notesDir}/*.md ${PATHS.noteDates}`, 'import type { DocsGroup, MdPage } from "./markup";', [
      { name: 'DOCS_NAV', type: 'DocsGroup', items: nav },
      { name: 'DOCS', type: 'MdPage', items: pages },
    ]),
  };
}

export function buildLegal(root) {
  const site = readSite(root);
  const missing = PATHS.legal.filter((slug) => !site.legal.some((l) => l.slug === slug));
  if (missing.length) throw new GenError(missing.map((s) => `${PATHS.legalDir}/${s}.md: 없다`).join('\n'));
  const pages = site.legal.map((l) => {
    if (l.related.length) throw new GenError(`${l.rel}: 정책 문서에는 관련: 줄을 두지 않는다`);
    const v = pageJson(l.slug, l);
    assertClean(l.rel, v);
    return v;
  });
  // 이전 판: slug는 그 정책의 slug이고 판은 시행일로 가른다(주소 /<slug>/<시행일>)
  const prior = site.prior.map((p) => {
    const v = pageJson(p.slug, p);
    assertClean(p.rel, v);
    return v;
  });
  return {
    file: PATHS.out.legal,
    text: arrayModule('legal', `${PATHS.legalDir}/{${PATHS.legal.join(',')}}.md ${PATHS.legalPriorDir}/*.md`, 'import type { MdPage } from "./markup";', [
      { name: 'LEGAL', type: 'MdPage', items: pages },
      { name: 'LEGAL_PRIOR', type: 'MdPage', items: prior },
    ]),
  };
}

/** help/ids.json 읽기 → { ids, retired } 또는 null(없음). 모양이 틀리면 GenError */
function readIds(root) {
  const p = join(root, PATHS.ids);
  if (!existsSync(p)) return null;
  let j;
  try {
    j = JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    throw new GenError(`${PATHS.ids}: JSON 해석 실패: ${e.message}`);
  }
  const strs = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  if (j === null || typeof j !== 'object' || !strs(j.ids) || !strs(j.retired) || Object.keys(j).length !== 2) {
    throw new GenError(`${PATHS.ids}: { "ids": string[], "retired": string[] } 모양이 아니다`);
  }
  return { ids: j.ids, retired: j.retired };
}

/** help-check (나)(다): id 규칙 → 위반 메시지 배열 */
export function idsErrors(ids, mdIds) {
  const errs = [];
  const f = PATHS.ids;
  const seen = new Set();
  for (const id of ids.ids) {
    if (!ID_RE.test(id)) errs.push(`${f}: id ${S(id)}가 ^[a-z0-9-]+$가 아니다`);
    if (seen.has(id)) errs.push(`${f}: id ${id}가 두 번 있다`);
    seen.add(id);
  }
  for (const id of ids.retired) if (!seen.has(id)) errs.push(`${f}: retired의 ${id}가 ids에 없다(은퇴해도 ids에는 남긴다: 추가만)`);
  for (const id of mdIds) {
    if (!ID_RE.test(id)) errs.push(`${PATHS.helpDir}/${id}.md: 파일 이름(id)이 ^[a-z0-9-]+$가 아니다`);
    if (!seen.has(id)) errs.push(`${PATHS.helpDir}/${id}.md: ${f}의 ids에 없다(id는 한 번 정하면 바꾸지 않는다. --write가 덧붙인다)`);
  }
  for (const id of ids.ids) if (!mdIds.includes(id) && !ids.retired.includes(id)) errs.push(`${f}: ${id}의 ${PATHS.helpDir}/${id}.md가 없고 retired에도 없다`);
  return errs;
}

// ───────────────────────── 진입 ─────────────────────────

const BUILDERS = { icons: buildIcons, assets: buildAssets, licenses: buildLicenses, help: buildHelp, docs: buildDocs, legal: buildLegal };

/** ids.json에 없는 md id를 ids 끝에 덧붙인다(이미 있는 것은 건드리지 않는다). 없으면 새로 만든다 */
function syncIds(root) {
  const mdIds = helpSource(root);
  const cur = readIds(root) ?? { ids: [], retired: [] };
  const add = mdIds.filter((id) => !cur.ids.includes(id));
  const next = { ids: [...cur.ids, ...add], retired: cur.retired };
  const text = `${JSON.stringify(next, null, 2)}\n`;
  const p = join(root, PATHS.ids);
  if (!existsSync(p) || readFileSync(p, 'utf8') !== text) writeFileSync(p, text);
}

/** 대상들을 다시 만들어 저장된 생성물과 비교한다 → 위반 메시지 배열 */
export function check(root, targets = TARGETS) {
  const errs = [];
  for (const t of targets) {
    let built;
    try {
      built = BUILDERS[t](root);
      if (t === 'assets') {
        errs.push(...assetSizeErrors((name) => assetBytes(root, name)), ...iconParityErrors(root), ...publicErrors(root, built.files));
      }
    } catch (e) {
      if (!(e instanceof GenError)) throw e;
      errs.push(...e.message.split('\n'));
      continue;
    }
    const p = join(root, built.file);
    if (!existsSync(p)) errs.push(`${built.file}: 없다(node scripts/design/worker-gen.mjs --write ${t})`);
    else if (readFileSync(p, 'utf8') !== built.text) errs.push(`${built.file}: 원천과 다르다(손으로 고쳤거나 원천이 바뀌었다. node scripts/design/worker-gen.mjs --write ${t})`);
  }
  return errs;
}

/** 생성물을 쓴다 → 쓴 파일 배열. 원천 오류는 GenError */
export function write(root, targets = TARGETS) {
  const out = [];
  for (const t of targets) {
    if (t === 'help') syncIds(root);
    const built = BUILDERS[t](root);
    if (t === 'assets') {
      const errs = [...assetSizeErrors((name) => assetBytes(root, name)), ...iconParityErrors(root)];
      if (errs.length) throw new GenError(errs.join('\n'));
    }
    const p = join(root, built.file);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, built.text);
    out.push(built.file);
    if (built.files) {
      writePublic(root, built.files);
      out.push(`${PATHS.publicDir}/`);
    }
  }
  return out;
}

export function main(argv = process.argv.slice(2)) {
  let root = ROOT;
  let mode = null;
  const targets = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--write' || a === '--check') {
      if (mode !== null) return usage();
      mode = a.slice(2);
    } else if (a === '--root' && argv[i + 1]) root = resolve(argv[++i]);
    else if (TARGETS.includes(a)) targets.push(a);
    else return usage();
  }
  if (mode === null) return usage();
  const want = targets.length ? targets : TARGETS;
  try {
    if (mode === 'write') {
      for (const f of write(root, want)) console.log(`worker-gen: ${f}`);
      return 0;
    }
    const errs = check(root, want);
    for (const e of errs) console.error(e);
    if (errs.length === 0) console.log(`worker-gen --check ${want.join(' ')}: 위반 없음`);
    return errs.length ? 1 : 0;
  } catch (e) {
    if (!(e instanceof GenError)) throw e;
    for (const l of e.message.split('\n')) console.error(l);
    return 1;
  }
}

function usage() {
  console.error('사용법: worker-gen.mjs --write|--check [icons assets licenses help docs legal …] [--root <dir>]');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
