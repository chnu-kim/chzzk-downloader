import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan, rustflags, TARGET } from './nsis-plugin.mjs';

test('build는 i686 릴리스 빌드 하나(--locked)', () => {
  const p = plan('build');
  assert.equal(p.length, 1);
  assert.deepEqual(p[0].slice(0, 6), ['cargo', 'build', '--release', '--locked', '--target', TARGET]);
});

test('check는 fmt·clippy(-D warnings)·i686 테스트를 빌드 앞에 돈다', () => {
  const p = plan('check');
  assert.deepEqual(
    p.map((c) => c[1]),
    ['fmt', 'clippy', 'test', 'build'],
  );
  assert.ok(p[1].includes('-D') && p[1].includes('warnings'));
  assert.ok(p[2].includes(TARGET));
});

test('모르는 명령은 거부', () => {
  assert.throws(() => plan('nope'));
});

test('정적 CRT·결정적 링크·경로 제거', () => {
  const f = rustflags('C:/repo');
  assert.match(f, /\+crt-static/);
  assert.match(f, /\/Brepro/);
  assert.match(f, /--remap-path-prefix=C:\/repo=\./);
});
