// 앱에 함께 묶여 배포되는 오픈소스의 고지 생성기(사이트 개편 3회차, terms-oss-notice-incomplete·licenses-oss-list-incomplete).
// /licenses의 ‘앱에 들어간 그 밖의 오픈소스’ 절이 이 생성물을 그린다(Lucide·hls.js는 licenses/ 원천의 따로인 절이라 뺀다).
//
//   node scripts/design/third-party.mjs --write   생성물을 다시 만든다. cargo(오프라인 metadata, 레지스트리 원본)와 app/node_modules가 필요하다
//   node scripts/design/third-party.mjs --check   Cargo.lock·app/pnpm-lock.yaml에서 계산한 지문이 생성물의 지문과 같은지만 본다(레지스트리 없이, CI)
//
// 범위
//   Rust: chzzk-app의 보통 의존성(빌드·개발 의존성 제외)을 배포하는 네 대상(Windows x64, Linux x64, macOS x64·arm64)마다 cargo metadata
//         --filter-platform으로 따라가 합친다. 작업 공간 멤버는 뺀다.
//   화면: 앱 화면 묶음(app/dist)에 들어가는 런타임 패키지(FRONTEND). hls.js는 licenses/의 절이 이미 고지한다.
// 고지
//   패키지가 싣고 온 LICENSE*·COPYING*·NOTICE* 파일을 그대로 쓴다. 여러 라이선스 중 고를 수 있으면(OR) PREFER 순서의 첫 라이선스 파일만,
//   AND면 모두. 파일이 없는 패키지는 그 라이선스의 표준 문안(SPDX_FROM의 패키지가 싣고 온 파일)을 싣고 저작자는 Cargo.toml authors를 적는다
//   (synthesized 표시). 저작권 줄(Copyright …)은 패키지마다 남기고, 나머지 본문이 공백까지 빼고 같은 패키지끼리 한 묶음으로 모은다.
// 지문
//   Cargo.lock에서 chzzk-app으로부터 닿는 모든 패키지(이름 버전)와 FRONTEND의 pnpm-lock 버전을 정렬해 SHA-256. lock이 바뀌면 --check가 실패하고
//   --write로 다시 만든다(의존성을 올린 PR이 고지를 함께 고친다).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OUT = 'worker/src/http/third-party.generated.ts';
const ROOT_CRATE = 'chzzk-app';
const TARGETS = ['x86_64-pc-windows-msvc', 'x86_64-unknown-linux-gnu', 'x86_64-apple-darwin', 'aarch64-apple-darwin'];
/** 앱 화면 묶음의 런타임 패키지(app/src가 가져오는 것과 svelte 런타임이 가져오는 것) */
export const FRONTEND = ['svelte', 'esm-env', 'clsx', '@tauri-apps/api'];
/** licenses/ 원천의 따로인 절이 고지하는 화면 패키지(이 생성물에서는 뺀다) */
export const SEPARATE = ['hls.js'];

/**
 * app/package.json dependencies 가운데 FRONTEND에도 SEPARATE에도 없는 이름(사이트 개편 4회차, third-party-frontend-list-unguarded).
 * 새 런타임 패키지가 들어왔는데 손으로 적은 FRONTEND를 고치지 않으면 지문이 그대로라 고지가 빠진 채 녹색이 된다: --check가 이것으로 막는다
 */
export function frontendGaps(appPackageJson) {
  const deps = Object.keys(JSON.parse(appPackageJson).dependencies ?? {});
  return deps.filter((n) => !FRONTEND.includes(n) && !SEPARATE.includes(n)).sort();
}
/** OR 식에서 고르는 순서(앞이 먼저) */
const PREFER = ['MIT', 'Apache-2.0', 'ISC', 'BSD-3-Clause', 'BSD-2-Clause', 'Zlib', 'BSL-1.0', 'Unicode-3.0', 'MPL-2.0', 'Unlicense', 'CC0-1.0', '0BSD'];
/** 라이선스 → 파일 이름에서 찾는 말 */
const FILE_HINT = { MIT: /mit/i, 'Apache-2.0': /apache/i, Zlib: /zlib/i, 'BSL-1.0': /boost|bsl/i, Unlicense: /unlicense/i, ISC: /isc/i, 'BSD-3-Clause': /bsd/i, 'BSD-2-Clause': /bsd/i, 'MPL-2.0': /mpl/i, 'Unicode-3.0': /unicode/i };
/** 파일을 싣지 않은 패키지에 쓰는 표준 문안: 그 라이선스 원문만 담은(저작권 줄 없는) 파일을 싣고 오는 패키지 */
const SPDX_FROM = { MIT: ['serde', 'LICENSE-MIT'], 'Apache-2.0': ['serde', 'LICENSE-APACHE'], 'MPL-2.0': ['cssparser', 'LICENSE'], 'BSL-1.0': ['error-code', 'LICENSE'] };
/** 파일을 싣지 않았지만 같은 저장소의 형제 패키지가 같은 고지를 싣고 오는 경우 */
const SIBLING = { 'alloc-stdlib': 'alloc-no-stdlib' };

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** SPDX 식 → 고를 라이선스 목록(AND면 모두, OR이면 PREFER의 첫 것) */
export function chooseLicenses(expr) {
  const e = expr.replace(/\//g, ' OR ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/ AND /.test(e)) return e.split(/ AND | OR /).map((x) => x.replace(/ WITH .*/, '').trim());
  const ids = e.split(' OR ').map((x) => x.replace(/ WITH .*/, '').trim());
  return [PREFER.find((p) => ids.includes(p)) ?? ids[0]];
}

/** 저작권 줄인가(자리표시 줄은 본문으로 둔다) */
const isCopyright = (l) => /^\s*(copyright\b|\(c\)|©)/i.test(l) && !/\[yyyy\]|<year>|\{yyyy\}|\[year\]/i.test(l);

/** [글](주소) → 글(주소) */
export const unlink = (l) => l.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1($2)');

/** 고지 글 → 저작권 줄 + 본문(원래 모양) + 묶음 열쇠(공백을 뺀 본문) */
export function splitNotice(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  // 저작권 줄의 마크다운 링크는 ‘이름(주소)’ 글자로 푼다(고지 글자는 그대로, 표기만 사람이 읽는 모양으로)
  const copyright = lines.filter(isCopyright).map((l) => unlink(l.trim()));
  const body = lines.filter((l) => !isCopyright(l)).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  return { copyright, body, key: body.replace(/\s+/g, ' ').trim() };
}

/** Cargo.lock → ROOT_CRATE에서 닿는 모든 "이름 버전"(모든 종류의 간선, 플랫폼 구분 없음: 지문용). 작업 공간 멤버는 뺀다 */
export function lockClosure(lockText, root = ROOT_CRATE) {
  const pkgs = [];
  for (const block of lockText.replace(/\r\n?/g, '\n').split('\n[[package]]\n').slice(1)) {
    const name = /^name = "([^"]+)"/m.exec(block)?.[1];
    const version = /^version = "([^"]+)"/m.exec(block)?.[1];
    const deps = /^dependencies = \[\n([\s\S]*?)\n\]/m.exec(block)?.[1] ?? '';
    if (name && version) pkgs.push({ name, version, local: !/^source = /m.test(block), deps: [...deps.matchAll(/"([^"]+)"/g)].map((m) => m[1].split(' ')) });
  }
  const find = ([n, v]) => pkgs.filter((p) => p.name === n && (v === undefined || p.version === v));
  const seen = new Set();
  const stack = find([root]);
  if (stack.length !== 1) throw new Error(`Cargo.lock에 ${root}이(가) 하나가 아니다`);
  const local = new Set(pkgs.filter((p) => p.local).map((p) => `${p.name} ${p.version}`));
  while (stack.length) {
    const p = stack.pop();
    const id = `${p.name} ${p.version}`;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const d of p.deps) {
      const hit = find(d);
      if (hit.length !== 1) throw new Error(`Cargo.lock: ${p.name}의 의존성 ${d.join(' ')}을(를) 하나로 정하지 못했다`);
      stack.push(hit[0]);
    }
  }
  // 작업 공간 멤버(source 없음)는 뺀다: 릴리스마다 버전이 올라도 지문이 바뀌지 않게
  return [...seen].filter((id) => !local.has(id)).sort();
}

/** app/pnpm-lock.yaml의 packages 절에서 이름 → 버전 목록 */
export function pnpmVersions(lockText, names = FRONTEND) {
  // packages·snapshots 절에 같은 키가 나온다(pnpm 11+). 버전 집합으로 모은다
  const sec = lockText.replace(/\r\n?/g, '\n');
  const out = {};
  for (const n of names) {
    const esc = n.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    const vs = [...new Set([...sec.matchAll(new RegExp(`^ {2}'?${esc}@([0-9][^:'(]*)'?:`, 'gm'))].map((m) => m[1]))];
    if (vs.length !== 1) throw new Error(`app/pnpm-lock.yaml: ${n}의 버전이 하나가 아니다(${vs.join(', ') || '없음'})`);
    out[n] = vs[0];
  }
  return out;
}

/** 지문: Cargo.lock 닫힘 + 화면 패키지 버전 */
export function fingerprint(cargoLock, pnpmLock) {
  const fe = pnpmVersions(pnpmLock);
  return sha256([...lockClosure(cargoLock), ...FRONTEND.map((n) => `npm:${n} ${fe[n]}`)].join('\n'));
}

// ---- --write: 레지스트리 원본에서 고지를 모은다 ----

function cargoPackages() {
  const all = new Map();
  for (const t of TARGETS) {
    const m = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--offline', '--filter-platform', t], { cwd: ROOT, maxBuffer: 1 << 28, encoding: 'utf8' }));
    const byId = new Map(m.packages.map((p) => [p.id, p]));
    const nodes = new Map(m.resolve.nodes.map((n) => [n.id, n]));
    const root = m.packages.find((p) => p.name === ROOT_CRATE && p.source === null);
    const stack = [root.id];
    const seen = new Set();
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) stack.push(d.pkg);
    }
    for (const id of seen) {
      const p = byId.get(id);
      if (p.source !== null) all.set(`${p.name} ${p.version}`, p);
    }
  }
  return [...all.values()];
}

// SPDX 문서(LICENSE.spdx 등)는 라이선스 글이 아니라 기계용 메타데이터다(사이트 개편 5회차 licenses-raw-metadata): 고지에 싣지 않는다
const noticeFiles = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f) && !/\.spdx$/i.test(f) && statSync(join(dir, f)).isFile()).sort() : []);

/** 패키지 하나의 고지 글 목록(파일에서) */
function filesFor(dir, expr) {
  const files = noticeFiles(dir);
  const notices = files.filter((f) => /^notice/i.test(f));
  const lic = files.filter((f) => !/^notice/i.test(f));
  const chosen = chooseLicenses(expr);
  let pick = lic;
  if (lic.length > 1 && chosen.length === 1) {
    const hint = FILE_HINT[chosen[0]];
    const hit = hint ? lic.filter((f) => hint.test(f)) : [];
    if (hit.length > 0) pick = hit;
  }
  return [...pick, ...notices].map((f) => readFileSync(join(dir, f), 'utf8'));
}

export function collect() {
  const pkgs = cargoPackages();
  const byName = new Map(pkgs.map((p) => [p.name, p]));
  const spdxText = (id) => {
    const from = SPDX_FROM[id];
    const p = from && byName.get(from[0]);
    if (!p) throw new Error(`표준 문안 ${id}의 원천 패키지(${from?.[0] ?? '없음'})가 의존성에 없다: SPDX_FROM을 고친다`);
    return readFileSync(join(dirname(p.manifest_path), from[1]), 'utf8');
  };
  const items = [];
  for (const p of pkgs) {
    const dir = dirname(p.manifest_path);
    const sib = SIBLING[p.name] && byName.get(SIBLING[p.name]);
    let texts = filesFor(sib ? dirname(sib.manifest_path) : dir, p.license ?? '');
    let synthesized = false;
    if (texts.length === 0) {
      const lic = chooseLicenses(p.license ?? '');
      texts = lic.map((id) => spdxText(id));
      synthesized = true;
    }
    items.push({ name: p.name, version: p.version, license: p.license ?? '', texts, synthesized, authors: p.authors ?? [] });
  }
  // pnpm 배치: app/node_modules/<이름>(직접 의존성) 또는 svelte 옆(.pnpm/svelte@…/node_modules/<이름>, svelte의 의존성)
  const svelteDir = realpathSync(join(ROOT, 'app', 'node_modules', 'svelte'));
  const pkgDir = (n) => [join(ROOT, 'app', 'node_modules', n), join(dirname(svelteDir), n)].find((d) => existsSync(join(d, 'package.json')));
  for (const n of FRONTEND) {
    const d = pkgDir(n);
    if (d === undefined) throw new Error(`${n}: app/node_modules에 없다(app/에서 pnpm install)`);
    const pj = join(d, 'package.json');
    const meta = JSON.parse(readFileSync(pj, 'utf8'));
    const texts = filesFor(dirname(pj), meta.license ?? '');
    if (texts.length === 0) throw new Error(`${n}: 라이선스 파일이 없다`);
    items.push({ name: n, version: meta.version, license: meta.license ?? '', texts, synthesized: false, authors: [] });
  }
  return items;
}

/** 본문 → 라이선스 이름(요약 줄에 쓴다). 모르는 본문(설명문·여러 고지를 합친 파일)은 null */
const LABELS = [
  [/Permission is hereby granted, free of charge/i, 'MIT'],
  [/Apache License\s+Version 2\.0/i, 'Apache-2.0'],
  [/Mozilla Public License Version 2\.0/i, 'MPL-2.0'],
  [/UNICODE LICENSE V3/i, 'Unicode-3.0'],
  [/Boost Software License/i, 'BSL-1.0'],
  [/CC0 1\.0 Universal/i, 'CC0-1.0'],
  [/This software is provided 'as-is'/i, 'Zlib'],
  [/Redistribution and use in source and binary forms/i, 'BSD-3-Clause'],
  [/Permission to use, copy, modify, and\/or distribute/i, 'ISC'],
];
export function labelOf(body) {
  // 본문 첫머리(800자)로만 판정한다: 여러 라이선스를 설명하는 글이 뒤쪽 인용 때문에 한 이름으로 잡히지 않게
  const head = body.slice(0, 800);
  const hits = LABELS.filter(([re]) => re.test(head));
  if (hits.length === 1) return hits[0][1];
  // 둘 이상이면 첫 줄이 그 라이선스 제목일 때만(UNICODE LICENSE V3 본문은 MIT와 같은 허락 문장을 품는다)
  const first = body.trim().split('\n')[0] ?? '';
  const byTitle = hits.filter(([re]) => re.test(first));
  return byTitle.length === 1 ? byTitle[0][1] : null;
}

/** 패키지 고지 → 묶음(본문이 같은 것끼리) */
export function group(items) {
  const groups = new Map();
  for (const it of items) {
    for (const t of it.texts) {
      const { copyright, body, key } = splitNotice(t);
      const holders = copyright.length > 0 ? copyright : it.synthesized && it.authors.length > 0 ? [`Copyright (c) ${it.authors.join(', ')}`] : [];
      if (!groups.has(key)) groups.set(key, { body, licenses: new Set(), packages: new Map() });
      const g = groups.get(key);
      g.licenses.add(it.license);
      const id = `${it.name} ${it.version}`;
      const prev = g.packages.get(id);
      g.packages.set(id, { name: it.name, version: it.version, copyright: [...new Set([...(prev?.copyright ?? []), ...holders])], synthesized: it.synthesized });
    }
  }
  return [...groups.values()]
    .map((g) => ({ label: labelOf(g.body), licenses: [...g.licenses].sort(), body: g.body, packages: [...g.packages.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)) }))
    .sort((a, b) => b.packages.length - a.packages.length || a.packages[0].name.localeCompare(b.packages[0].name));
}

/** 생성 모듈 문자열: JSON에 마크업·템플릿 글자가 그대로 남지 않게 \u 이스케이프한다(worker-config 생성 모듈 규칙) */
const lit = (v) =>
  JSON.stringify(v)
    .replace(/</g, '\\u003c')
    .replace(/`/g, '\\u0060')
    .replace(/\$\{/g, '$\\u007b')
    .replace(/data:/gi, (m) => `${m.slice(0, 4)}\\u003a`);

export function render(groups, fp) {
  const head = `// 생성물(node scripts/design/third-party.mjs --write). 손으로 고치지 않는다. 원천: Cargo.lock(${ROOT_CRATE} 보통 의존성), app 화면 런타임 패키지`;
  // 항목 줄은 JSON 한 줄이다(worker-config checkGeneratedThirdParty가 JSON.parse로 읽어 모양을 본다)
  const lines = groups.map((g) => `  ${lit({ label: g.label, licenses: g.licenses, body: g.body, packages: g.packages })},`);
  return `${head}\nimport type { ThirdPartyGroup } from "./markup";\nexport const THIRD_PARTY_SOURCE = "${fp}";\nexport const THIRD_PARTY: readonly ThirdPartyGroup[] = [\n${lines.join('\n')}\n];\n`;
}

function main(argv) {
  const mode = argv[0];
  if (mode !== '--write' && mode !== '--check') {
    console.error('사용법: node scripts/design/third-party.mjs --write|--check');
    return 2;
  }
  const fp = fingerprint(readFileSync(join(ROOT, 'Cargo.lock'), 'utf8'), readFileSync(join(ROOT, 'app', 'pnpm-lock.yaml'), 'utf8'));
  if (mode === '--check') {
    const gaps = frontendGaps(readFileSync(join(ROOT, 'app', 'package.json'), 'utf8'));
    if (gaps.length > 0) {
      console.error(`third-party: app/package.json dependencies의 ${gaps.join(', ')}이(가) FRONTEND(고지 대상)에도 SEPARATE(licenses/ 절)에도 없다. 목록에 더하고 --write로 다시 만든다`);
      return 1;
    }
    const cur = existsSync(join(ROOT, OUT)) ? /THIRD_PARTY_SOURCE = "([0-9a-f]{64})"/.exec(readFileSync(join(ROOT, OUT), 'utf8'))?.[1] : undefined;
    if (cur !== fp) {
      console.error(`third-party: ${OUT}이(가) Cargo.lock·app/pnpm-lock.yaml과 맞지 않는다(의존성이 바뀌었다). node scripts/design/third-party.mjs --write로 다시 만든다`);
      return 1;
    }
    console.log('third-party: 고지가 lock과 같다');
    return 0;
  }
  const groups = group(collect());
  writeFileSync(join(ROOT, OUT), render(groups, fp));
  const n = groups.reduce((s, g) => s + g.packages.length, 0);
  console.log(`third-party: ${OUT} (묶음 ${groups.length}개, 패키지 ${n}개)`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
