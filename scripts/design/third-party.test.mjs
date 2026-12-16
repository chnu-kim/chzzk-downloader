// scripts/design/third-party.mjs(앱에 들어간 그 밖의 오픈소스 고지 생성기)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkGeneratedThirdParty } from '../ci/worker-config.mjs';
import { chooseLicenses, fingerprint, FRONTEND, group, labelOf, lockClosure, OUT, pnpmVersions, render, splitNotice, unlink } from './third-party.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('chooseLicenses: OR는 MIT 먼저(그다음 Apache-2.0), 옛 / 표기도 OR, AND는 모두', () => {
  assert.deepEqual(chooseLicenses('MIT OR Apache-2.0'), ['MIT']);
  assert.deepEqual(chooseLicenses('Apache-2.0/MIT'), ['MIT']);
  assert.deepEqual(chooseLicenses('Zlib OR Apache-2.0 OR MIT'), ['MIT']);
  assert.deepEqual(chooseLicenses('BSD-3-Clause OR Apache-2.0'), ['Apache-2.0']);
  assert.deepEqual(chooseLicenses('Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT'), ['MIT']);
  assert.deepEqual(chooseLicenses('MPL-2.0'), ['MPL-2.0']);
  assert.deepEqual(chooseLicenses('(MIT OR Apache-2.0) AND Unicode-3.0'), ['MIT', 'Apache-2.0', 'Unicode-3.0']);
});

test('저작권 줄의 마크다운 링크는 이름(주소) 글자로 푼다(licenses-raw-metadata)', () => {
  assert.equal(unlink('Copyright (c) 2016 [Example Contributors](https://example.com/c)'), 'Copyright (c) 2016 Example Contributors(https://example.com/c)');
  assert.deepEqual(splitNotice('MIT\n\nCopyright (c) 2016 [A](https://a.example/x)\n').copyright, ['Copyright (c) 2016 A(https://a.example/x)']);
  assert.equal(unlink('Copyright (c) 2020 [yyyy]'), 'Copyright (c) 2020 [yyyy]');
});

test('splitNotice: 저작권 줄은 따로, 자리표시 줄([yyyy])은 본문, 본문이 공백만 다르면 같은 열쇠', () => {
  const a = splitNotice('MIT License\r\n\r\nCopyright (c) 2020 A\r\n\r\n\r\nPermission is hereby granted\n');
  assert.deepEqual(a.copyright, ['Copyright (c) 2020 A']);
  assert.equal(a.body, 'MIT License\n\nPermission is hereby granted');
  const b = splitNotice('MIT License\n\n© 2021 B\n\nPermission  is hereby\ngranted');
  assert.equal(a.key, b.key);
  const apache = splitNotice('Apache License\n   Copyright [yyyy] [name of copyright owner]\n');
  assert.deepEqual(apache.copyright, []);
  assert.match(apache.body, /\[yyyy\]/);
});

test('labelOf: 첫머리로 라이선스를 알아보고, 둘 이상이 잡히거나 없으면 null', () => {
  assert.equal(labelOf('Permission is hereby granted, free of charge, to any person'), 'MIT');
  assert.equal(labelOf('                Apache License\n          Version 2.0, January 2004'), 'Apache-2.0');
  assert.equal(labelOf('Mozilla Public License Version 2.0\n==='), 'MPL-2.0');
  assert.equal(labelOf('This crate is dual-licensed.'), null);
  assert.equal(labelOf('Dual-licensed.\nPermission is hereby granted, free of charge\nApache License Version 2.0'), null);
  assert.equal(labelOf('UNICODE LICENSE V3\n\nPermission is hereby granted, free of charge'), 'Unicode-3.0', '첫 줄 제목이 이긴다');
});

test('lockClosure: 뿌리에서 닿는 패키지만, 버전이 둘이면 "이름 버전" 표기로 고르고, 작업 공간 멤버(source 없음)는 뺀다', () => {
  const lock = [
    'version = 4',
    '',
    '[[package]]\nname = "chzzk-app"\nversion = "0.1.0"\ndependencies = [\n "chzzk-core",\n "foo 1.0.0",\n]',
    '[[package]]\nname = "chzzk-core"\nversion = "0.1.0"\ndependencies = [\n "bar",\n]',
    '[[package]]\nname = "foo"\nversion = "1.0.0"\nsource = "registry+https://example.invalid"',
    '[[package]]\nname = "foo"\nversion = "2.0.0"\nsource = "registry+https://example.invalid"',
    '[[package]]\nname = "bar"\nversion = "0.3.1"\nsource = "registry+https://example.invalid"',
    '[[package]]\nname = "unused"\nversion = "9.9.9"\nsource = "registry+https://example.invalid"',
  ].join('\n\n');
  assert.deepEqual(lockClosure(lock), ['bar 0.3.1', 'foo 1.0.0']);
  assert.throws(() => lockClosure(lock.replace('"foo 1.0.0"', '"foo"')), /하나로 정하지 못했다/);
});

test('pnpmVersions: packages·snapshots에 같은 키가 있어도 버전 하나, 없거나 둘이면 실패', () => {
  const lock = "packages:\n\n  svelte@5.1.0:\n    resolution: {}\n\n  '@tauri-apps/api@2.0.0':\n    resolution: {}\n\nsnapshots:\n\n  svelte@5.1.0:\n    dependencies: {}\n";
  assert.deepEqual(pnpmVersions(lock, ['svelte', '@tauri-apps/api']), { svelte: '5.1.0', '@tauri-apps/api': '2.0.0' });
  assert.throws(() => pnpmVersions(lock, ['clsx']), /하나가 아니다/);
  assert.throws(() => pnpmVersions(lock + '  svelte@5.2.0:\n', ['svelte']), /하나가 아니다/);
});

test('group·render: 본문이 같은 패키지끼리 묶고 저작권 줄은 패키지마다, 표준 원문은 authors로. 생성물은 worker-config 모양 검사를 통과한다', () => {
  const items = [
    { name: 'a', version: '1.0.0', license: 'MIT', texts: ['Copyright (c) A\n\nPermission is hereby granted, free of charge'], synthesized: false, authors: [] },
    { name: 'b', version: '2.0.0', license: 'MIT OR Apache-2.0', texts: ['Copyright (c) B <b@example.invalid>\nPermission is hereby granted,  free of charge'], synthesized: false, authors: [] },
    { name: 'c', version: '0.1.0', license: 'MIT', texts: ['Permission is hereby granted, free of charge'], synthesized: true, authors: ['C Dev'] },
    { name: 'd', version: '3.0.0', license: 'Zlib', texts: ["This software is provided 'as-is'"], synthesized: false, authors: [] },
  ];
  const gs = group(items);
  assert.equal(gs.length, 2);
  assert.equal(gs[0].label, 'MIT');
  assert.deepEqual(gs[0].packages.map((p) => [p.name, p.copyright, p.synthesized]), [['a', ['Copyright (c) A'], false], ['b', ['Copyright (c) B <b@example.invalid>'], false], ['c', ['Copyright (c) C Dev'], true]]);
  const out = render(gs, 'f'.repeat(64));
  assert.ok(!out.includes('<'), '< 는 \\u003c로');
  assert.deepEqual(checkGeneratedThirdParty(out), []);
});

test('저장소: 생성물이 Cargo.lock·app/pnpm-lock.yaml 지문과 같고(--check), 화면 런타임 패키지가 다 있다', () => {
  const gen = readFileSync(join(ROOT, OUT), 'utf8');
  const fp = fingerprint(readFileSync(join(ROOT, 'Cargo.lock'), 'utf8'), readFileSync(join(ROOT, 'app', 'pnpm-lock.yaml'), 'utf8'));
  assert.ok(gen.includes(`THIRD_PARTY_SOURCE = "${fp}"`), 'node scripts/design/third-party.mjs --write로 다시 만든다');
  for (const n of FRONTEND) assert.ok(gen.includes(`"name":"${n}"`), n);
});

test('frontendGaps: app 런타임 의존성이 FRONTEND나 SEPARATE에 없으면 이름을 돌려준다(손 목록이 새 패키지를 놓치지 않게)', async () => {
  const { frontendGaps, FRONTEND, SEPARATE } = await import('./third-party.mjs');
  const deps = Object.fromEntries([...FRONTEND.filter((n) => n.startsWith('@')), ...SEPARATE].map((n) => [n, '1']));
  assert.deepEqual(frontendGaps(JSON.stringify({ dependencies: deps })), []);
  assert.deepEqual(frontendGaps(JSON.stringify({ dependencies: { ...deps, 'new-pkg': '1', 'a-pkg': '2' }, devDependencies: { vite: '1' } })), ['a-pkg', 'new-pkg']);
  assert.deepEqual(frontendGaps('{}'), []);
});

test('실제 app/package.json: 런타임 의존성이 모두 고지 대상 목록에 있다', async () => {
  const { frontendGaps } = await import('./third-party.mjs');
  const { readFileSync: rf } = await import('node:fs');
  assert.deepEqual(frontendGaps(rf(new URL('../../app/package.json', import.meta.url), 'utf8')), []);
});
