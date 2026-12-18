#!/usr/bin/env node
// 앱 번들 연락처 검사(UI 개편 DC-27 T27.6). 연락처 값(메일 주소·전화)과 저장소 주소는 앱 번들에 넣지 않는다:
// 관리자에게 닿는 길은 웹 도움말의 연락 절이다(app.md 구현 중 변경 72: 연락처는 출시 전 사람이 정하고 재배포 없이 바꾼다,
// GitHub 주소 비노출). 빌드 결과(기본 app/dist)의 글자 파일 전부에서 `mailto:`·전화 번호 꼴·`github.com`이 0이어야 한다.
// 사용: node scripts/ci/bundle-contact.mjs [폴더]  → 위반이 있으면 파일·꼴을 찍고 1, 폴더가 없으면 2
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..', '..');

/** 글자로 읽는 파일(그림·글꼴은 보지 않는다) */
const TEXT_EXT = /\.(?:js|mjs|css|html|json|svg|txt|map)$/i;

/**
 * 연락처 꼴. 전화는 국내 지역·휴대 번호(0으로 시작, 하이픈 또는 점으로 세 덩어리)와 국제 표기(+82)만 본다:
 * 번들 안 숫자(색·크기·시각)와 겹치지 않게 구분자가 있는 꼴만 센다
 */
export const PATTERNS = [
  { name: 'mailto', re: /mailto:/i },
  { name: 'github', re: /github\.com/i },
  { name: 'phone', re: /(?<![\d.])(?:\+82[-. ]?\d{1,2}|0\d{1,2})[-.]\d{3,4}[-.]\d{4}(?![\d.])/ },
];

/** 글자 하나에서 걸린 꼴 이름 목록 */
export function contactHits(text) {
  return PATTERNS.filter((p) => p.re.test(text)).map((p) => p.name);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (TEXT_EXT.test(name)) out.push(p);
  }
  return out;
}

/** 폴더 검사 → [{ file, hits }] */
export function scanDir(dir) {
  return walk(dir)
    .sort()
    .map((p) => ({ file: relative(dir, p).split('\\').join('/'), hits: contactHits(readFileSync(p, 'utf8')) }))
    .filter((x) => x.hits.length > 0);
}

export function main(argv = process.argv.slice(2), log = console.log) {
  const dir = resolve(ROOT, argv[0] ?? 'app/dist');
  if (!existsSync(dir)) {
    log(`[bundle-contact] ${dir}가 없다(먼저 빌드한다)`);
    return 2;
  }
  const bad = scanDir(dir);
  for (const b of bad) log(`${b.file}: 연락처·저장소 주소 꼴 ${b.hits.join(', ')}`);
  log(`[bundle-contact] 위반 ${bad.length}`);
  return bad.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
