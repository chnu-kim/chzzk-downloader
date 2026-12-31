// worker-gen.mjs 단위 테스트(node --test). 임시 루트에 최소 사본을 만들어 생성·검사 종료 코드를 본다:
// 깨끗한 씨앗 0, 생성물 손 수정 1, md 부분집합 밖 1, ids 누락 1.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseMarkdown } from './markdown.mjs';
import { changesPage, isNarrow, normalizeKeys, patternShortcutKeys, shortcutTableErrors, SHORTCUTS_ID, withPackageVersion, APP_ICON, APP_NOTICE, PATHS, appLicenseText, iconParityErrors, ROOT, CLIP_BUDGET, SHOT_BUDGET, SHOT_MAX_FILES, SHOT_SCALE, SHOTS, TARGETS, WORKER_ICONS, assetSizeErrors, check, figureSizes, icoLayers, idsErrors, main, pngSize, readSite, webpSize, write } from './worker-gen.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'worker-gen.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'worker-gen-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

// ── 합성 입력 ──
const ICONS_TS = `export const ICONS = {
  x: { set: 'lucide', name: 'x', version: '9.9.9', paths: ['M18 6 6 18'] },
${WORKER_ICONS.map((n) => `  '${n}': { set: 'lucide', name: '${n}', version: '9.9.9', paths: ['M1 1h2', 'M3 3h4'] },`).join('\n')}
} as const;
`;
const LICENSE = 'Lucide icons (fake 9.9.9)\n\nISC License\n\nPermission to use, copy, modify, and/or distribute this software.\n';
const LICENSE_HLS = 'hls.js (fake 8.8.8)\n\nApache License, Version 2.0\n\nLicensed under the Apache License, Version 2.0 (the "License").\n';
const [LUCIDE_SRC, HLS_SRC] = PATHS.licenses.map((l) => l.file);
const APP_LICENSE_MD = 'Required Notice: Copyright 2026 someone (https://example.invalid/repo)\n\n# PolyForm Strict License 1.0.0\n\n<https://polyformproject.org/licenses/strict/1.0.0>\n\nterms\n';

/** 머리만 맞는 PNG 조각(생성기는 IHDR 크기만 읽는다) */
function png(w, h) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}
/** 머리만 맞는 WebP 조각(생성기는 첫 청크의 크기만 읽는다). kind: 'VP8X'(확장) | 'VP8 '(손실) | 'VP8L'(무손실), pad로 길이를 늘린다 */
function webp(w, h, kind = 'VP8X', pad = 0) {
  const b = Buffer.alloc(30 + pad);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WEBP', 8, 'latin1');
  b.write(kind, 12, 'latin1');
  if (kind === 'VP8X') {
    b.writeUIntLE(w - 1, 24, 3);
    b.writeUIntLE(h - 1, 27, 3);
  } else if (kind === 'VP8 ') {
    b.set([0x9d, 0x01, 0x2a], 23);
    b.writeUInt16LE(w, 26);
    b.writeUInt16LE(h, 28);
  } else {
    b[20] = 0x2f;
    b.writeUInt32LE(((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14), 21);
  }
  return b;
}
/** 그림 표의 모든 WebP(크기 맞음) */
const SHOT_SEED = Object.fromEntries(
  Object.entries(SHOTS).flatMap(([n, [w, h]]) => ['light', 'dark'].map((sch) => [`${n}-${sch}.webp`, webp(w * SHOT_SCALE, h * SHOT_SCALE)])),
);
// 영상 둘(머리 8바이트만 본다)
for (const c of ['light', 'dark', 'narrow-light', 'narrow-dark']) SHOT_SEED[`flow-${c}.mp4`] = Buffer.from('\0\0\0\x18ftypisom', 'latin1');
function ico(sizes) {
  const layers = sizes.map((s) => png(s, s));
  const head = Buffer.alloc(6 + layers.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(layers.length, 4);
  let off = head.length;
  layers.forEach((l, i) => {
    const o = 6 + i * 16;
    head[o] = sizes[i];
    head[o + 1] = sizes[i];
    head.writeUInt32LE(l.length, o + 8);
    head.writeUInt32LE(off, o + 12);
    off += l.length;
  });
  return Buffer.concat([head, ...layers]);
}

const SITE_CSS_SEED = '/* x */\nhtml { color: red; }\n';
const HELP_A = '# 첫 도움말\n\n문단 하나입니다. 둘째 줄도 같은 문단입니다.\n\n1. 하나\n2. 둘\n\n```\ncmd --flag "x"\n```\n';
const HELP_B = '# 둘째\n\n한 문단.\n';
// 사용자 문서·정책 원천(ADR-0035·0039). 문서 사이 링크·앵커 확인을 함께 본다
const DOC_ONE = '# 하나\n요지: 첫 문서입니다.\n수정: 2030-01-01\n관련: two\n\n## 절 {#sec}\n\n[둘째 절](/docs/two#other)과 [도움말](/help#a-one)을 보세요.\n';
const DOC_TWO = '# 둘\n요지: 둘째 문서입니다.\n\n## 다른 절 {#other}\n\n문단.\n';
const DOCS_INDEX = `${JSON.stringify({ groups: [{ title: '묶음', items: ['one', 'two', '/terms', { href: '/help', title: '도움말', summary: '요지' }] }] }, null, 2)}\n`;
const PRIVACY = '# 처리방침\n시행: 2030-01-01\n\n## 보관 {#keep}\n\n웹 로그인은 {{WEB_SESSION_HOURS}}시간 유지됩니다. [메일](mailto:chanuuuu@naver.com)\n';
const TERMS = '# 약관\n시행: 2030-01-01\n요지: 약관입니다.\n\n## 제1조(목적) {#article-1}\n\n문단.\n';

let seq = 0;
/** 최소 사본. files로 덮어쓰고 null이면 지운다. write: true면 생성물까지 쓴다 */
function mk(files = {}, { gen = true } = {}) {
  const d = join(tmp, `r${seq++}`);
  const all = {
    [PATHS.appIcons]: ICONS_TS,
    [PATHS.siteCss]: `/* 생성물 */\nexport const SITE_CSS = \`${SITE_CSS_SEED}\`;\nexport const SITE_CSS_HASH = "0123456789abcdef";\n`,
    [LUCIDE_SRC]: LICENSE,
    [HLS_SRC]: LICENSE_HLS,
    [PATHS.appLicense]: APP_LICENSE_MD,
    [`${PATHS.assetsDir}/icon.svg`]: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>\n',
    [`${PATHS.assetsDir}/favicon.ico`]: ico([16, 32]),
    [`${PATHS.assetsDir}/apple-touch-icon.png`]: png(180, 180),
    [`${PATHS.assetsDir}/og.png`]: png(1200, 630),
    ...Object.fromEntries(Object.entries(SHOT_SEED).map(([n, b]) => [`${PATHS.assetsDir}/${n}`, b])),
    'help/a-one.md': HELP_A,
    'help/b.md': HELP_B,
    'site/docs/one.md': DOC_ONE,
    'site/docs/two.md': DOC_TWO,
    'site/docs/index.json': DOCS_INDEX,
    'site/legal/privacy.md': PRIVACY,
    'site/legal/terms.md': TERMS,
    ...files,
  };
  for (const [rel, body] of Object.entries(all)) {
    if (body === null) continue;
    mkdirSync(dirname(join(d, rel)), { recursive: true });
    writeFileSync(join(d, rel), body);
  }
  if (gen) write(d);
  return d;
}

const cli = (root, ...args) => spawnSync(process.execPath, [SCRIPT, ...args, '--root', root], { encoding: 'utf8' });

test('정적 자산(worker/public): 해시 이름·favicon·_headers를 쓰고, 다른 바이트·빠진 파일·남는 파일을 잡고, 옛 해시를 지운다', () => {
  const d = mk();
  const pub = (rel) => join(d, PATHS.publicDir, rel);
  const names = readdirSync(pub('assets'));
  const of = (re) => names.find((n) => re.test(n));
  assert.ok(names.every((n) => /^[a-z0-9-]+\.[0-9a-f]{16}\.(css|svg|ico|png|webp)$/.test(n)), names.join(' '));
  assert.equal(names.some((n) => n.endsWith('.mp4')), false, '영상은 Range 206이 필요해 Worker가 낸다');
  const clips = readdirSync(pub('clips'));
  assert.deepEqual(clips.map((n) => n.replace(/\.[0-9a-f]{16}\.mp4$/, '')).sort(), ['flow-dark', 'flow-light', 'flow-narrow-dark', 'flow-narrow-light']);
  for (const n of clips) assert.equal(createHash('sha256').update(readFileSync(pub(`clips/${n}`))).digest('hex').slice(0, 16), n.split('.')[1]);
  assert.equal(readFileSync(pub(`assets/${of(/^site\./)}`), 'utf8'), SITE_CSS_SEED);
  const og = pub(`assets/${of(/^og\./)}`);
  assert.equal(createHash('sha256').update(readFileSync(og)).digest('hex').slice(0, 16), of(/^og\./).split('.')[1]);
  assert.deepEqual(readFileSync(pub('favicon.ico')), readFileSync(join(d, PATHS.assetsDir, 'favicon.ico')));
  assert.match(readFileSync(pub('_headers'), 'utf8'), /^\/assets\/\*\n {2}Cache-Control: public, max-age=31536000, immutable\n {2}X-Content-Type-Options: nosniff\n\/clips\/\*\n {2}Cache-Control: public, max-age=31536000, immutable\n {2}X-Content-Type-Options: nosniff\n\/favicon\.ico\n {2}Cache-Control: public, max-age=86400\n/);
  // 손 수정·빠짐·남는 파일
  const orig = readFileSync(og);
  writeFileSync(og, 'x');
  assert.ok(check(d, ['assets']).some((e) => e.includes('og.') && e.includes('원천과 다르다')));
  rmSync(og);
  assert.ok(check(d, ['assets']).some((e) => e.includes('og.') && e.includes('없다')));
  writeFileSync(og, orig);
  writeFileSync(pub('memo.txt'), 'x');
  writeFileSync(pub('assets/og.0000000000000000.png'), 'x');
  writeFileSync(pub('clips/flow-light.0000000000000000.mp4'), 'x');
  assert.equal(check(d, ['assets']).filter((e) => e.includes('그대로 공개된다')).length, 3);
  // --write는 옛 해시의 생성물만 지우고 모르는 파일은 남긴다(--check가 계속 알린다)
  write(d, ['assets']);
  assert.equal(existsSync(pub('assets/og.0000000000000000.png')), false);
  assert.equal(existsSync(pub('clips/flow-light.0000000000000000.mp4')), false);
  assert.equal(existsSync(pub('memo.txt')), true);
});

// ── 종료 코드 ──
test('깨끗한 씨앗: --check는 0, 생성물은 원천에서 나온다', () => {
  const d = mk();
  const r = cli(d, '--check');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(check(d), []);
  const icons = readFileSync(join(d, PATHS.out.icons), 'utf8');
  for (const n of WORKER_ICONS) assert.ok(icons.includes(`name: '${n}'`), n);
  assert.ok(!icons.includes("name: 'eye'"), 'Worker가 쓰는 아이콘만 옮긴다');
  assert.match(readFileSync(join(d, PATHS.out.assets), 'utf8'), /"og\.png": \{ type: "image\/png", hash: "[0-9a-f]{16}" \}/);
  assert.match(readFileSync(join(d, PATHS.out.assets), 'utf8'), /"flow-light\.mp4": \{ type: "video\/mp4", hash: "[0-9a-f]{16}" \}/);
  assert.match(readFileSync(join(d, PATHS.out.licenses), 'utf8'), /^\/\/ [^\n]*\nexport const LICENSES = \[\{ name: "Lucide", text: "Lucide icons[^\n]*\}, \{ name: "hls\.js", text: "hls\.js \(fake 8\.8\.8\)[^\n]*\}\] as const;\nexport const APP_LICENSE = "Required Notice: Copyright 2026 Chanwoo Kim \(김찬우, VOD 클립 다운로더 운영자\)\\n\\nPolyForm Strict License 1\.0\.0\\n\\nhttps:\/\/polyformproject\.org\/licenses\/strict\/1\.0\.0\\n\\nterms\\n";\n$/);
  assert.match(readFileSync(join(d, PATHS.out.help), 'utf8'), /^ {2}\{"id":"a-one","title":"첫 도움말","blocks":\[/m);
  const docs = readFileSync(join(d, PATHS.out.docs), 'utf8');
  // 묶음: slug는 문서 제목·요지로, "/terms"는 정책 제목·요지로 채운다. 문서 순서 = 목록 순서
  assert.match(docs, /\{"href":"\/docs\/one","title":"하나","summary":"첫 문서입니다."\},\{"href":"\/docs\/two",[^\n]*\{"href":"\/terms","title":"약관","summary":"약관입니다."\}/);
  assert.deepEqual([...docs.matchAll(/^ {2}\{"slug":"([^"]+)"/gm)].map((m) => m[1]), ['one', 'two']);
  assert.match(docs, /"related":\["two"\]/);
  const legal = readFileSync(join(d, PATHS.out.legal), 'utf8');
  assert.deepEqual([...legal.matchAll(/^ {2}\{"slug":"([^"]+)"/gm)].map((m) => m[1]), ['privacy', 'terms']);
  assert.match(legal, /\{"k":"WEB_SESSION_HOURS"\}/);
});

test('--write는 멱등이다(두 번 써도 같은 바이트)', () => {
  const d = mk();
  const before = TARGETS.map((t) => readFileSync(join(d, PATHS.out[t]), 'utf8'));
  write(d);
  assert.deepEqual(
    TARGETS.map((t) => readFileSync(join(d, PATHS.out[t]), 'utf8')),
    before,
  );
  assert.equal(readFileSync(join(d, PATHS.ids), 'utf8'), '{\n  "ids": [\n    "a-one",\n    "b"\n  ],\n  "retired": []\n}\n');
});

test('생성물을 손으로 고치면 --check는 1(대상마다)', () => {
  for (const t of TARGETS) {
    const d = mk();
    const p = join(d, PATHS.out[t]);
    writeFileSync(p, `${readFileSync(p, 'utf8')}// 손 수정\n`);
    const r = cli(d, '--check');
    assert.equal(r.status, 1, t);
    assert.match(r.stderr, new RegExp(`${PATHS.out[t].replace(/[.]/g, '\\.')}: 원천과 다르다`), t);
    // 다른 대상만 검사하면 영향이 없다
    const others = TARGETS.filter((x) => x !== t);
    assert.equal(cli(d, '--check', ...others).status, 0, `${t} 제외`);
  }
});

test('원천이 바뀌고 생성물을 다시 쓰지 않으면 1', () => {
  const d = mk();
  writeFileSync(join(d, LUCIDE_SRC), `${LICENSE}추가 줄\n`);
  assert.equal(cli(d, '--check', 'licenses').status, 1);
  const d2 = mk();
  writeFileSync(join(d2, HLS_SRC), `${LICENSE_HLS}추가 줄\n`);
  assert.equal(cli(d2, '--check', 'licenses').status, 1, '둘째 원천만 바뀌어도 잡는다');
  writeFileSync(join(d, `${PATHS.assetsDir}/og.png`), png(1200, 630).fill(7, 28));
  assert.equal(cli(d, '--check', 'assets').status, 1);
});

test('생성물이 없으면 1이고 --write가 만든다', () => {
  const d = mk({}, { gen: false });
  assert.equal(cli(d, '--check', 'icons').status, 1);
  assert.equal(cli(d, '--write').status, 0);
  assert.equal(cli(d, '--check').status, 0);
});

test('md가 부분집합 밖이면 1(--write도 실패)', () => {
  const bad = {
    '도움말의 id 없는 소제목': '# 제목\n\n## 소제목\n',
    '도움말의 ### 소제목': '# 제목\n\n### 소제목 {#b-x}\n',
    '도움말 소제목 id가 장 id 접두 없음': '# 제목\n\n## 소제목 {#x}\n\n문단.\n',
    '목록 표지 섞기': '# 제목\n\n- 항목\n2. 둘\n',
    '닫히지 않은 인라인 코드': '# 제목\n\n`x를 칩니다.\n',
    '상대 링크': '# 제목\n\n[a](b)를 보세요.\n',
    '외부 링크': '# 제목\n\n[a](https://example.invalid/)를 보세요.\n',
    '없는 경로': '# 제목\n\n[a](/nope)를 보세요.\n',
    '없는 앵커': '# 제목\n\n[a](/help#nope)를 보세요.\n',
    '다른 메일': '# 제목\n\n[a](mailto:x@example.invalid)\n',
    '모르는 상수': '# 제목\n\n{{NOPE}}일\n',
    '대체 글 없는 그림': '# 제목\n\n![](x.png)\n',
    '꺾쇠': '# 제목\n\n<b>굵게</b>\n',
    '번호 건너뜀': '# 제목\n\n1. 하나\n3. 셋\n',
    '닫히지 않은 펜스': '# 제목\n\n```\ncmd\n',
    '제목 없음': '문단만 있어요.\n',
    '줄바꿈 없는 끝': '# 제목\n\n문단',
  };
  for (const [why, md] of Object.entries(bad)) {
    const d = mk({ 'help/b.md': md }, { gen: false });
    writeFileSync(join(d, PATHS.ids), JSON.stringify({ ids: ['a-one', 'b'], retired: [] }));
    const r = cli(d, '--check', 'help');
    assert.equal(r.status, 1, `${why}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /help\/b\.md/, why);
    assert.equal(cli(d, '--write', 'help').status, 1, `${why} --write`);
  }
});

test('도움말 소제목(UI 개편 F2-M2): `## `는 장 id 접두 앵커의 h3이고 다른 장에서 /help#앵커로 링크할 수 있다', () => {
  const d = mk({ 'help/b.md': '# 제목\n\n문단.\n\n## 소제목 {#b-sub}\n\n[첫 장](/help#a-one)을 보세요.\n' }, { gen: false });
  writeFileSync(join(d, 'help/a-one.md'), '# 하나\n\n[소제목](/help#b-sub)을 보세요.\n');
  writeFileSync(join(d, PATHS.ids), JSON.stringify({ ids: ['a-one', 'b'], retired: [] }));
  const w = cli(d, '--write', 'help');
  assert.equal(w.status, 0, w.stderr);
  const gen = readFileSync(join(d, PATHS.out.help), 'utf8');
  assert.ok(gen.includes('{"t":"h3","id":"b-sub","text":"소제목"}'), gen);
  assert.ok(!gen.includes('"t":"h2"'));
  assert.equal(cli(d, '--check', 'help').status, 0);
});

test('도움말 id 겹침(F2-M2 리뷰 D6): 접두를 지켜도 장 id·표 이름 id와 겹치는 소제목은 1', () => {
  const cases = {
    // 장 b의 소제목이 같은 장 첫 표의 이름 id(reading-view renderBlocks(blocks, 장 id) → b-table-1)와 같다
    '소제목 ↔ 표 이름': { 'help/b.md': '# 제목\n\n: 표\n| 가 | 나 |\n|---|---|\n| 1 | 2 |\n\n## 소제목 {#b-table-1}\n\n문단.\n' },
    // 장 a의 소제목 a-one이 다른 장 id a-one과 같다
    '소제목 ↔ 장 id': { 'help/a.md': '# 에이\n\n문단.\n\n## 소제목 {#a-one}\n\n문단.\n' },
  };
  for (const [name, files] of Object.entries(cases)) {
    const d = mk(files, { gen: false });
    const ids = Object.keys(files).some((f) => f === 'help/a.md') ? ['a', 'a-one', 'b'] : ['a-one', 'b'];
    writeFileSync(join(d, PATHS.ids), JSON.stringify({ ids, retired: [] }));
    const w = cli(d, '--write', 'help');
    assert.equal(w.status, 1, `${name}: ${w.stdout}${w.stderr}`);
    assert.match(w.stderr, /겹친다/, name);
  }
});

test('ids 누락: md가 ids.json에 없거나 ids의 md가 없으면 1', () => {
  const d = mk();
  const ids = join(d, PATHS.ids);
  // md는 있는데 ids에 없다(--write 없이 직접 고친 경우)
  writeFileSync(ids, JSON.stringify({ ids: ['a-one'], retired: [] }));
  const r = cli(d, '--check', 'help');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /help\/b\.md: help\/ids\.json의 ids에 없다/);
  // ids에 있는데 md가 없고 retired에도 없다
  writeFileSync(ids, JSON.stringify({ ids: ['a-one', 'b', 'gone'], retired: [] }));
  assert.match(cli(d, '--check', 'help').stderr, /gone의 help\/gone\.md가 없고 retired에도 없다/);
  // retired에 두면 통과(은퇴 id는 ids에 남는다)
  writeFileSync(ids, JSON.stringify({ ids: ['a-one', 'b', 'gone'], retired: ['gone'] }));
  writeFileSync(join(d, PATHS.out.help), readFileSync(join(d, PATHS.out.help), 'utf8'));
  assert.equal(cli(d, '--check', 'help').status, 0);
  // ids.json이 없다
  rmSync(ids);
  assert.equal(cli(d, '--check', 'help').status, 1);
});

test('--write는 새 md의 id를 ids 끝에 덧붙이고 기존 id·순서·retired는 건드리지 않는다', () => {
  const d = mk();
  writeFileSync(join(d, PATHS.ids), JSON.stringify({ ids: ['b', 'a-one', 'old'], retired: ['old'] }));
  writeFileSync(join(d, 'help/c-new.md'), '# 셋째\n\n문단.\n');
  assert.equal(cli(d, '--write', 'help').status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(d, PATHS.ids), 'utf8')), { ids: ['b', 'a-one', 'old', 'c-new'], retired: ['old'] });
  // 생성물 순서는 ids 순서이고 은퇴 id(md 없음)는 건너뛴다
  const gen = readFileSync(join(d, PATHS.out.help), 'utf8');
  assert.deepEqual([...gen.matchAll(/^ {2}\{"id":"([^"]+)"/gm)].map((m) => m[1]), ['b', 'a-one', 'c-new']);
  assert.equal(cli(d, '--check', 'help').status, 0);
});

test('id 규칙: 파일 이름·ids의 id는 ^[a-z0-9-]+$', () => {
  const errs = idsErrors({ ids: ['ok', 'Bad_Id', 'ok'], retired: ['zz'] }, ['ok', 'Bad_Id']);
  assert.ok(errs.some((e) => e.includes('"Bad_Id"가 ^[a-z0-9-]+$가 아니다')));
  assert.ok(errs.some((e) => e.includes('ok가 두 번 있다')));
  assert.ok(errs.some((e) => e.includes('retired의 zz가 ids에 없다')));
  assert.ok(errs.some((e) => e.includes('Bad_Id.md: 파일 이름(id)이')));
  assert.deepEqual(idsErrors({ ids: ['a'], retired: [] }, ['a']), []);
});

test('ids.json 모양이 틀리면 1', () => {
  for (const body of ['{', '[]', '{"ids":[]}', '{"ids":[1],"retired":[]}', '{"ids":[],"retired":[],"x":1}']) {
    const d = mk({}, { gen: false });
    writeFileSync(join(d, PATHS.ids), body);
    assert.equal(cli(d, '--check', 'help').status, 1, body);
  }
});

// ── md 부분집합 ──
test('저장소의 help·site 원천이 모두 부분집합 안이고 링크가 모두 닿는다', () => {
  assert.deepEqual(check(ROOT, ['help', 'docs', 'legal']), []);
  const site = readSite(ROOT);
  // 앱 테스트가 글자 그대로 대조하는 제목(app errors.test)
  assert.equal(site.help.find((h) => h.id === 'editors')?.title, '다른 채널의 영상 다운로드');
  assert.ok(site.paths.has('/terms') && site.paths.has('/privacy') && site.paths.has('/docs/start'));
});

// ── 문서·정책 원천 ──
test('문서: 목록(index.json)과 폴더가 어긋나면 1', () => {
  const cases = {
    '목록에 없는 md': { 'site/docs/three.md': '# 셋\n요지: 셋.\n\n문단.\n' },
    '목록의 slug에 md가 없다': { 'site/docs/two.md': null, 'site/docs/one.md': DOC_ONE.replace('관련: two\n', '').replace('[둘째 절](/docs/two#other)과 ', '') },
    '목록에 두 번': { 'site/docs/index.json': DOCS_INDEX.replace('"two",', '"two",\n        "two",') },
    '모르는 정책 경로': { 'site/docs/index.json': DOCS_INDEX.replace('"/terms"', '"/nope"') },
    '목록 모양': { 'site/docs/index.json': '{"groups":[{"title":"x"}]}\n' },
    '관련: 다른 문서가 아니다': { 'site/docs/one.md': DOC_ONE.replace('관련: two', '관련: one') },
    '요지 없음': { 'site/docs/two.md': DOC_TWO.replace('요지: 둘째 문서입니다.\n', '') },
    '문서 절에 앵커 없음': { 'site/docs/two.md': DOC_TWO.replace(' {#other}', '') },
    '문서 사이 앵커 없음': { 'site/docs/one.md': DOC_ONE.replace('#other', '#nope') },
  };
  for (const [why, files] of Object.entries(cases)) {
    const d = mk(files, { gen: false });
    assert.equal(cli(d, '--write', 'docs').status, 1, why);
  }
});

test('정책: 두 파일이 다 있어야 하고 시행: 줄이 필요하며 관련: 줄은 둘 수 없다', () => {
  assert.equal(cli(mk({ 'site/legal/terms.md': null }, { gen: false }), '--write', 'legal').status, 1, '파일 없음');
  assert.equal(cli(mk({ 'site/legal/terms.md': TERMS.replace('시행: 2030-01-01\n', '') }, { gen: false }), '--write', 'legal').status, 1, '시행 없음');
  assert.equal(cli(mk({ 'site/legal/terms.md': TERMS.replace('요지: 약관입니다.\n', '관련: one\n') }, { gen: false }), '--write', 'legal').status, 1, '관련');
  // 이용약관 동의 판(ADR-0802): 세 줄을 함께, 날짜 순서, 이용약관에만
  const meta = (prev, consent) => `시행: 2030-01-01\n이전 시행: ${prev}\n동의: ${consent}\n바뀐 요지: 요지입니다.\n`;
  const legal = (terms, privacy = PRIVACY) => cli(mk({ 'site/legal/terms.md': terms, 'site/legal/privacy.md': privacy }, { gen: false }), '--write', 'legal').status;
  const withMeta = (...a) => TERMS.replace('시행: 2030-01-01\n', meta(...a));
  assert.equal(legal(withMeta('2029-01-01', '2029-01-01, 2030-01-01')), 0);
  for (const [prev, consent] of [['2030-01-01', '2030-01-01'], ['2029-01-01', '2030-01-02'], ['2029-01-01', '2030-01-01, 2029-01-01'], ['2029-02-30', '2030-01-01']]) assert.equal(legal(withMeta(prev, consent)), 1, `${prev} / ${consent}`);
  assert.equal(legal(TERMS.replace('시행: 2030-01-01\n', '시행: 2030-01-01\n동의: 2030-01-01\n')), 1, '셋을 함께');
  assert.equal(legal(TERMS, PRIVACY.replace('시행: 2030-01-01\n', meta('2029-01-01', '2030-01-01'))), 1, '처리방침에는 없다');
  // 문서가 정책 앵커로 링크할 수 있다
  const d = mk({ 'site/docs/two.md': `${DOC_TWO}\n[보관](/privacy#keep)\n` }, { gen: false });
  assert.equal(cli(d, '--write').status, 0);
  const bad = mk({ 'site/docs/two.md': `${DOC_TWO}\n[보관](/privacy#nope)\n` }, { gen: false });
  assert.equal(cli(bad, '--write', 'docs').status, 1);
});

test('정책 이전 판(이슈 #338): site/legal/prior/<slug>-<시행일>.md → LEGAL_PRIOR, 주소 /<slug>/<시행일>로 링크할 수 있다', () => {
  const old = (date, extra = '') => `# 처리방침\n시행: ${date}\n${extra}\n## 보관 {#keep}\n\n웹 로그인은 12시간 유지됩니다.\n`;
  const d = mk(
    {
      'site/legal/prior/privacy-2029-01-01.md': old('2029-01-01'),
      'site/legal/prior/privacy-2029-06-01.md': old('2029-06-01'),
      'site/legal/privacy.md': `${PRIVACY}\n[지난 판](/privacy/2029-06-01#keep)\n`,
    },
    { gen: false },
  );
  const r = cli(d, '--write', 'legal');
  assert.equal(r.status, 0, r.stderr);
  const legal = readFileSync(join(d, PATHS.out.legal), 'utf8');
  const prior = legal.slice(legal.indexOf('export const LEGAL_PRIOR'));
  // 새 판부터, slug는 그 정책의 slug이고 판은 시행일로 가른다
  assert.deepEqual([...prior.matchAll(/^ {2}\{"slug":"privacy",[^\n]*"effective":"([^"]+)"/gm)].map((m) => m[1]), ['2029-06-01', '2029-01-01']);
  assert.equal(cli(d, '--check', 'legal').status, 0);
  // 폴더가 없으면 빈 배열
  assert.match(readFileSync(join(mk(), PATHS.out.legal), 'utf8'), /export const LEGAL_PRIOR: readonly MdPage\[\] = \[\n\];\n$/);
  const fails = {
    '이름 규칙': { 'site/legal/prior/privacy-2029-1-1.md': old('2029-1-1') },
    '모르는 정책': { 'site/legal/prior/cookie-2029-01-01.md': old('2029-01-01') },
    '없는 날짜': { 'site/legal/prior/privacy-2029-02-30.md': old('2029-02-30') },
    '시행일이 이름과 다르다': { 'site/legal/prior/privacy-2029-01-01.md': old('2029-01-02') },
    '지금 판보다 늦다': { 'site/legal/prior/privacy-2030-01-01.md': old('2030-01-01') },
    '상수를 굳히지 않았다': { 'site/legal/prior/privacy-2029-01-01.md': old('2029-01-01').replace('12시간', '{{WEB_SESSION_HOURS}}시간') },
    '동의 줄': { 'site/legal/prior/privacy-2029-01-01.md': old('2029-01-01', '이전 시행: 2028-01-01\n동의: 2029-01-01\n바뀐 요지: 요지.\n') },
    '없는 앵커': { 'site/legal/prior/privacy-2029-01-01.md': `${old('2029-01-01')}\n[가](#nope)\n` },
    '없는 판으로 링크': { 'site/legal/privacy.md': `${PRIVACY}\n[지난 판](/privacy/2029-06-01)\n` },
  };
  for (const [why, files] of Object.entries(fails)) assert.equal(cli(mk(files, { gen: false }), '--write', 'legal').status, 1, why);
});

// ── 에셋 헤더 ──
test('에셋 크기: og 1200×630, apple-touch 180×180, ico는 16·32 층', () => {
  assert.deepEqual(pngSize(png(3, 4)), { width: 3, height: 4 });
  assert.equal(pngSize(Buffer.from('not png at all, definitely')), null);
  assert.deepEqual(icoLayers(ico([16, 32])).map((l) => [l.width, l.png?.width]), [[16, 16], [32, 32]]);
  const bytes = (over) => (name) => over[name] ?? { 'og.png': png(1200, 630), 'apple-touch-icon.png': png(180, 180), 'favicon.ico': ico([16, 32]), ...SHOT_SEED }[name];
  assert.deepEqual(assetSizeErrors(bytes({})), []);
  assert.match(assetSizeErrors(bytes({ 'og.png': png(1200, 600) }))[0], /og\.png: 크기 1200×600 ≠ 1200×630/);
  assert.match(assetSizeErrors(bytes({ 'apple-touch-icon.png': png(181, 180) }))[0], /apple-touch-icon\.png: 크기/);
  assert.match(assetSizeErrors(bytes({ 'favicon.ico': ico([32]) }))[0], /16×16 층이 없다/);
  assert.match(assetSizeErrors(bytes({ 'favicon.ico': ico([16]) }))[0], /32×32 층이 없다/);
  assert.match(assetSizeErrors(bytes({ 'favicon.ico': Buffer.from('xx') }))[0], /ICO가 아니다/);
  assert.match(assetSizeErrors(bytes({ 'og.png': Buffer.from('xx') }))[0], /og\.png: PNG가 아니다/);
});

test('WebP 머리: VP8X·VP8·VP8L 세 모양의 크기를 읽고 그 밖은 null', () => {
  assert.deepEqual(webpSize(webp(1920, 1400)), { width: 1920, height: 1400, lossless: null });
  assert.deepEqual(webpSize(webp(1360, 1120, 'VP8 ')), { width: 1360, height: 1120, lossless: false });
  assert.deepEqual(webpSize(webp(1200, 840, 'VP8L')), { width: 1200, height: 840, lossless: true });
  assert.equal(webpSize(png(3, 4)), null);
  assert.equal(webpSize(Buffer.from('RIFF\0\0\0\0WEBPXXXX0000000000000000000000')), null, '모르는 청크');
  const bad = webp(10, 10, 'VP8 ');
  bad[23] = 0;
  assert.equal(webpSize(bad), null, 'VP8 시작 코드가 아니다');
});

test('그림 에셋: WebP이고 픽셀 = CSS × 2.5, 합계 1000 KiB 이하(ADR-0801)', () => {
  assert.equal(SHOT_SCALE, 2.5);
  // CSS 크기는 모두 짝수라 파일 픽셀이 정수다
  for (const [n, [w, h]] of Object.entries(SHOTS)) assert.ok(w % 2 === 0 && h % 2 === 0, n);
  const bytes = (over) => (name) => over[name] ?? { 'og.png': png(1200, 630), 'apple-touch-icon.png': png(180, 180), 'favicon.ico': ico([16, 32]), ...SHOT_SEED }[name];
  assert.deepEqual(assetSizeErrors(bytes({})), []);
  assert.match(assetSizeErrors(bytes({ 'shot-range-dark.webp': webp(680, 560) }))[0], /shot-range-dark\.webp: 크기 680×560 ≠ 1760×1460\(CSS 704×584의 2\.5배\)/);
  assert.match(assetSizeErrors(bytes({ 'shot-jobs-light.webp': png(1760, 1300) }))[0], /shot-jobs-light\.webp: WebP가 아니다/);
  // 합계 예산: 파일이 고르게 크면 넘는다(하나가 커도 합계로 잡는다)
  const n = Object.keys(SHOTS).length * 2;
  const big = webp(1760, 1300, 'VP8X', SHOT_BUDGET);
  assert.deepEqual(assetSizeErrors(bytes({ 'shot-jobs-light.webp': big })), [`그림 합계 ${big.length + (n - 1) * 30}바이트 > 예산 ${SHOT_BUDGET}바이트(1300 KiB, ADR-0040)`]);
  const justUnder = webp(1760, 1300, 'VP8X', SHOT_BUDGET - n * 30);
  assert.deepEqual(assetSizeErrors(bytes({ 'shot-jobs-light.webp': justUnder })), [], '합계가 예산과 같으면 통과');
  // 영상: MP4가 아니거나 합계가 크면 잡는다
  assert.match(assetSizeErrors(bytes({ 'flow-dark.mp4': Buffer.alloc(12) }))[0], /flow-dark\.mp4: MP4가 아니다/);
  assert.match(assetSizeErrors(bytes({ 'flow-dark.mp4': Buffer.concat([SHOT_SEED['flow-dark.mp4'], Buffer.alloc(CLIP_BUDGET)]) }))[0], /영상 합계/);
  assert.ok(n <= SHOT_MAX_FILES && SHOT_MAX_FILES === 28, 'ADR-0040(2026-12-28): 그림 파일 28개 이하');
  // 휴대폰 판(창 왼쪽을 잘라 낸 판)은 없다: 휴대폰도 같은 그림을 원래 크기로 가로 스크롤해 본다(6회차 phone-figure-crop-*)
  // 휴대폰 판은 넓은 판의 짝이고, 문서 원천이 직접 부를 수 없다
  for (const k of Object.keys(SHOTS).filter(isNarrow)) assert.ok(k.replace(/-narrow$/, '') in SHOTS, k);
  // 문서 그림은 앱 최소 창(720)에서 찍은 704 폭 이하다(1024 문서 본문 열 712 안에서 1배, 6회차 desktop-figure-text-too-small).
  // 편집자 목록은 960 창의 설정 상자 폭 552다(2026-12-29). 히어로 넓은 판(960)은 없앴다
  const want = { 'shot-range-card': 412, 'shot-jobs-active': 412, 'shot-editors': 552, 'shot-login-narrow': 316, 'shot-quality-narrow': 316, 'shot-range-card-narrow': 300, 'shot-editors-narrow': 300 };
  for (const [k, [w]] of Object.entries(SHOTS)) assert.equal(w, want[k] ?? 704, k);
  assert.equal('shot-jobs-wide' in SHOTS, false);
});

test('figureSizes: 앱 화면 그림은 라이트 판 이름 하나를 CSS 크기로(다크 판이 있어야), png는 머리 크기', () => {
  const d = mk({ [`${PATHS.assetsDir}/shot-settings-dark.webp`]: null }, { gen: false });
  const got = figureSizes(d);
  assert.deepEqual(got.get('shot-range-light.webp'), { w: 704, h: 584 });
  assert.equal(got.has('shot-range-dark.webp'), false, '다크 판은 그림 이름이 아니다');
  assert.equal(got.has('shot-login-narrow-light.webp') || got.has('flow-narrow-light.mp4'), false, '휴대폰 판은 그림 이름이 아니다');
  assert.equal(got.has('shot-settings-light.webp'), false, '다크 판이 없으면 그림으로 못 쓴다');
  assert.equal(got.has('og.png'), false, '공유 그림은 본문 그림이 아니다');
  // 문서 원천에서 바로 쓸 수 있다
  const doc = mk({ 'site/docs/two.md': `${DOC_TWO}\n![구간을 고른 카드](shot-range-light.webp "캡션")\n` }, { gen: false });
  assert.equal(cli(doc, '--write', 'docs').status, 0);
  assert.match(readFileSync(join(doc, PATHS.out.docs), 'utf8'), /"name":"shot-range-light\.webp","alt":"구간을 고른 카드","caption":"캡션","w":704,"h":584/);
});

test('에셋 크기가 틀리면 --check·--write 모두 1', () => {
  const d = mk({ [`${PATHS.assetsDir}/og.png`]: png(1200, 600) }, { gen: false });
  assert.equal(cli(d, '--check', 'assets').status, 1);
  assert.equal(cli(d, '--write', 'assets').status, 1);
});

test('svg는 줄끝을 LF로 맞춘다(CRLF 체크아웃에서도 해시가 같다)', () => {
  const lf = mk();
  const crlf = mk({ [`${PATHS.assetsDir}/icon.svg`]: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>\r\n' }, { gen: false });
  write(crlf, ['assets']);
  assert.equal(readFileSync(join(lf, PATHS.out.assets), 'utf8'), readFileSync(join(crlf, PATHS.out.assets), 'utf8'));
});

// ── 원천 오류·사용법 ──
test('licenses 원천에 생성 모듈로 옮길 수 없는 글자(<, 백틱)가 있으면 1', () => {
  for (const src of [LUCIDE_SRC, HLS_SRC]) {
    for (const bad of ['<b>', '`x`', '${x}']) {
      const d = mk({ [src]: `${src === HLS_SRC ? LICENSE_HLS : LICENSE}${bad}\n` }, { gen: false });
      assert.equal(cli(d, '--write', 'licenses').status, 1, `${src} ${bad}`);
    }
  }
});

test('licenses: Used in 줄(저장소 경로)은 옮기지 않고, 앱 라이선스의 저장소 주소는 운영자 표기로 바뀐다', () => {
  const d = mk({ [LUCIDE_SRC]: LICENSE.replace('\n\n', '\nUsed in: app/src/lib/x.ts\n\n') });
  const out = readFileSync(join(d, PATHS.out.licenses), 'utf8');
  assert.ok(!out.includes('Used in'), 'Used in 줄이 남았다');
  assert.ok(!out.includes('app/src/'), '저장소 경로가 남았다');
  assert.ok(!out.includes('example.invalid'), '원래 Required Notice 주소가 남았다');
  assert.ok(out.includes(APP_NOTICE));
  // 실제 원천도 같다: 생성물에 저장소 주소·경로가 없다
  const real = readFileSync(join(ROOT, PATHS.out.licenses), 'utf8');
  assert.ok(!/Used in:|app\/src\/|github\.com\/chnu-kim/.test(real), '실제 생성물에 저장소 경로·주소가 있다');
});

test('앱 라이선스 원천이 PolyForm 원문이 아니거나 Required Notice로 시작하지 않으면 1', () => {
  for (const bad of ['# Something else\n', 'Required Notice: x\n\n# MIT\n']) {
    const d = mk({ [PATHS.appLicense]: bad }, { gen: false });
    assert.equal(cli(d, '--write', 'licenses').status, 1, bad);
  }
});

test('licenses 원천이 하나라도 없으면 1(없는 파일을 건너뛰지 않는다)', () => {
  const d = mk({ [HLS_SRC]: null }, { gen: false });
  const r = cli(d, '--write', 'licenses');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /hlsjs\.txt/);
});

test('실제 licenses/: Lucide와 hls.js 두 절이 순서대로 있고 hls.js 고지는 Apache-2.0 원문과 버전을 담는다', () => {
  assert.deepEqual(PATHS.licenses.map((l) => l.name), ['Lucide', 'hls.js']);
  const hls = readFileSync(join(ROOT, 'licenses/hlsjs.txt'), 'utf8');
  // 버전 값은 app/package.json과 맞는지 withPackageVersion 테스트가 본다. 여기서는 첫 줄 모양만
  assert.match(hls, /^hls\.js \(hls\.js \d+\.\d+\.\d+\)\n/);
  assert.match(hls, /Licensed under the Apache License, Version 2\.0/);
  assert.match(hls, /Copyright \(c\) 2017 Dailymotion/);
  assert.match(hls, /Copyright \(c\) 2013-2015 Brightcove/);
  assert.deepEqual(check(ROOT, ['licenses']), [], '생성물이 원천과 같다');
});

test('Worker 아이콘이 앱 icons.ts에 없으면 1', () => {
  const d = mk({ [PATHS.appIcons]: ICONS_TS.replace(/^ {2}'monitor'.*\n/m, '') }, { gen: false });
  const r = cli(d, '--write', 'icons');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /monitor/);
});

test('사용법 오류는 2', () => {
  assert.equal(cli(mk(), '--bogus').status, 2);
  assert.equal(cli(mk()).status, 2);
  assert.equal(cli(mk(), '--write', '--check').status, 2);
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--check', 'help', '--root'], { encoding: 'utf8' }).status, 2);
  assert.equal(main(['--nope']), 2);
});

test('저장소: 생성물이 원천과 같다(--check 전부)', () => {
  assert.deepEqual(check(ROOT), []);
});

test('appLicenseText: 첫 줄은 운영자 표기, 제목 #·강조 ***·**·<주소> 꺾쇠만 걷고 원문 글자는 그대로다', () => {
  const src = 'Required Notice: 원래 표기\n\n# PolyForm Strict License 1.0.0\n\n<https://polyformproject.org/licenses/strict/1.0.0>\n\n## Acceptance\n\nIn order to get ***any*** license, you must **agree** to them.\n';
  const out = appLicenseText(src);
  assert.equal(out.split('\n')[0], APP_NOTICE);
  assert.match(out, /^PolyForm Strict License 1\.0\.0$/m);
  assert.match(out, /^Acceptance$/m);
  assert.match(out, /^https:\/\/polyformproject\.org\/licenses\/strict\/1\.0\.0$/m);
  assert.match(out, /In order to get any license, you must agree to them\./);
  assert.doesNotMatch(out, /[#*<>]/);
  assert.throws(() => appLicenseText('# 다른 첫 줄\n'), /Required Notice/);
  assert.throws(() => appLicenseText('Required Notice: x\n# MIT License\n'), /PolyForm/);
});

test('iconParityErrors: 웹 마크가 앱 아이콘 원본과 다르면 위반, 같으면 통과, 앱 원본이 없는 루트는 보지 않는다(K1)', () => {
  const root = join(tmp, 'parity');
  mkdirSync(join(root, PATHS.assetsDir), { recursive: true });
  writeFileSync(join(root, PATHS.assetsDir, 'icon.svg'), '<svg>a</svg>\n');
  assert.deepEqual(iconParityErrors(root), []);
  mkdirSync(dirname(join(root, APP_ICON)), { recursive: true });
  // 앱 쪽 CRLF 체크아웃도 같은 그림이다
  writeFileSync(join(root, APP_ICON), '<svg>a</svg>\r\n');
  assert.deepEqual(iconParityErrors(root), []);
  writeFileSync(join(root, APP_ICON), '<svg>b</svg>\n');
  assert.equal(iconParityErrors(root).length, 1);
  assert.match(iconParityErrors(root)[0], /icon\.svg/);
});

test('iconParityErrors: 이 저장소의 웹 마크는 앱 아이콘(또는 병합 전 D5 판 예외)과 맞다', () => {
  assert.deepEqual(iconParityErrors(ROOT), []);
});

test('withPackageVersion: 고지 첫 줄의 버전을 app/package.json dependencies 값으로 바꾼다(licenses-hlsjs-version-stale)', () => {
  const root = join(tmp, 'pkgver');
  mkdirSync(join(root, 'app'), { recursive: true });
  const text = 'hls.js (hls.js 1.7.3)\nApache\n';
  // app/package.json이 없는 루트(부분 체크아웃)는 그대로 둔다
  assert.equal(withPackageVersion(text, 'hls.js', 'hls.js', root, 'licenses/hlsjs.txt'), text);
  writeFileSync(join(root, 'app/package.json'), JSON.stringify({ dependencies: { 'hls.js': '1.7.4' } }));
  assert.equal(withPackageVersion(text, 'hls.js', 'hls.js', root, 'licenses/hlsjs.txt'), 'hls.js (hls.js 1.7.4)\nApache\n');
  assert.throws(() => withPackageVersion('다른 머리\n', 'hls.js', 'hls.js', root, 'x.txt'), /첫 줄/);
  writeFileSync(join(root, 'app/package.json'), JSON.stringify({ dependencies: { 'hls.js': '^1.7.4' } }));
  assert.throws(() => withPackageVersion(text, 'hls.js', 'hls.js', root, 'x.txt'), /정확한 버전/);
});

test('withPackageVersion: 이 저장소의 생성 고지는 app/package.json의 hls.js 버전과 같다', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'app/package.json'), 'utf8')).dependencies['hls.js'];
  const gen = readFileSync(join(ROOT, 'worker/src/http/licenses.generated.ts'), 'utf8');
  assert.ok(gen.includes(`hls.js (hls.js ${pkg})`), pkg);
});

// ── /help 키보드 단축키 절(DC-08 ②, T08.10) ──
const PATTERNS = `## 8. 키보드와 단축키

| 키(macOS / 그 외) | 동작 | 비고 |
|---|---|---|
| ⌘L / Ctrl+L | 입력줄로 포커스 | \`/help\` 행 |
| Enter(입력줄) | 불러오기 | |
| ⌘, / Ctrl+, | 설정 | \`/help\` 행 |
| ⌘Z / Ctrl+Z | 되돌리기 | \`/help\` 행 |
| 목록: ↑↓ | 항목 이동 | \`/help\` 행 |

## 9. 다음
`;
const helpPage = (rows) => parseMarkdown(`# 키보드 단축키\n\n: 키보드 단축키\n| 동작 | 키 |\n|---|---|\n${rows.map((r) => `| ${r[0]} | ${r[1]} |`).join('\n')}\n`, `help/${SHORTCUTS_ID}.md`);
const GOOD = [
  ['주소 칸으로 가기', '[[⌘L]] / [[Ctrl+L]]'],
  ['설정', '[[⌘,]] / [[Ctrl+,]]'],
  ['되돌리기', '[[⌘Z]] / [[Ctrl+Z]]'],
  ['목록 항목 옮겨 다니기', '[[↑]] [[↓]]'],
];

test('단축키 절: patterns §8 표지 행과 행 수·순서·두 OS 표기가 같으면 0, 다르면 위반(T08.10)', () => {
  assert.deepEqual(patternShortcutKeys(PATTERNS), ['⌘L/Ctrl+L', '⌘,/Ctrl+,', '⌘Z/Ctrl+Z', '↑↓']);
  assert.equal(normalizeKeys('구간 편집 화면: ⌘↩ / Ctrl+Enter'), '⌘↩/Ctrl+Enter');
  assert.equal(normalizeKeys('⌘V / Ctrl+V(입력칸 밖)'), '⌘V/Ctrl+V');
  assert.deepEqual(shortcutTableErrors(helpPage(GOOD), PATTERNS), []);
  // 행 하나 빠짐(Mod+Z 행 없음)
  assert.match(shortcutTableErrors(helpPage(GOOD.filter((r) => r[0] !== '되돌리기')), PATTERNS).join('\n'), /행 수 3 ≠/);
  // 한 OS 표기만
  assert.match(shortcutTableErrors(helpPage([GOOD[0], ['설정', '[[Ctrl+,]]'], GOOD[2], GOOD[3]]), PATTERNS).join('\n'), /두 표기/);
  // 순서가 다름
  assert.match(shortcutTableErrors(helpPage([GOOD[1], GOOD[0], GOOD[2], GOOD[3]]), PATTERNS).join('\n'), /1번째 행 키/);
  // patterns.md가 없는 뿌리는 표 모양만 본다
  assert.deepEqual(shortcutTableErrors(helpPage(GOOD.slice(0, 1)), null), []);
});

test('저장소: /help 단축키 절이 patterns.md §8의 \`/help\` 행과 같다(Mod+Z 행 포함, 두 OS 표기)', () => {
  const site = readSite(ROOT);
  const page = site.help.find((h) => h.id === SHORTCUTS_ID);
  assert.ok(page, 'help/shortcuts.md가 있다');
  const pm = readFileSync(join(ROOT, 'docs/design/system/patterns.md'), 'utf8');
  assert.deepEqual(shortcutTableErrors(page, pm), []);
  assert.ok(patternShortcutKeys(pm).includes('⌘Z/Ctrl+Z'));
});

test('버전별 바뀐 점: 노트와 날짜의 짝이 맞지 않으면 실패하고, 새 버전부터 제목·날짜·목록을 만든다(ADR-0815)', () => {
  const root = join(tmp, 'changes');
  const put = (rel, text) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  };
  put('site/changes.json', '{"title":"제목","summary":"요지"}');
  put('release/notes/0.9.0.md', '- 하나\n');
  put('release/notes/0.10.0.md', '- [둘] **그대로**\n- 셋\n');
  put('release/note-dates.json', '{"0.9.0":"2026-01-02"}');
  assert.throws(() => changesPage(root), /0\.10\.0의 날짜/);
  put('release/note-dates.json', '{"0.9.0":"2026-01-02","0.10.0":"2026-02-03","0.11.0":"2026-03-04"}');
  assert.throws(() => changesPage(root), /0\.11\.0의 노트/);
  put('release/note-dates.json', '{"0.9.0":"2026-01-02","0.10.0":"2026-02-03"}');
  const page = changesPage(root);
  assert.equal(page.updated, null);
  assert.deepEqual(page.blocks.slice(0, 3), [
    { t: 'h2', id: '0-10-0', text: '0.10.0' },
    { t: 'p', c: ['2026. 2. 3.'], meta: true },
    { t: 'ul', items: [{ c: ['[둘] **그대로**'] }, { c: ['셋'] }] },
  ]);
  assert.equal(page.blocks[3].text, '0.9.0');
});
