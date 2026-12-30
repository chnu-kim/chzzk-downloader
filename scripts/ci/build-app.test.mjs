import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { cssDigest, settle } from './build-app.mjs';

/** 정한 지문을 차례로 내는 가짜 빌드. 자리마다 마지막 결과를 남긴다 */
function fake(digests) {
  const placed = {};
  const targets = [];
  const build = (target) => {
    const d = digests[targets.length];
    targets.push(target);
    placed[target] = d;
    return d;
  };
  return { build, placed, targets };
}

test('두 번 같으면 첫 dist를 그대로 쓴다', () => {
  const f = fake(['a', 'a']);
  assert.equal(settle(f.build), 2);
  assert.deepEqual(f.targets, ['dist', 'verify']);
  assert.equal(f.placed.dist, 'a');
});

test('어느 쪽이 깨졌든 두 번 나온 결과가 dist에 남는다', () => {
  const first = fake(['깨짐', 'a', 'a']);
  assert.equal(settle(first.build), 3);
  assert.equal(first.placed.dist, 'a');
  const second = fake(['a', '깨짐', 'a']);
  assert.equal(settle(second.build), 3);
  assert.equal(second.placed.dist, 'a');
});

test('끝내 같은 결과가 없으면 실패한다', () => {
  assert.throws(() => settle(fake(['a', 'b', 'c']).build, 3), /3번/);
});

test('지문은 규칙 하나만 빠져도 다르고, CSS가 없으면 던진다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-app-'));
  try {
    assert.throws(() => cssDigest(dir), /CSS가 없다/);
    fs.mkdirSync(path.join(dir, 'assets'));
    const css = path.join(dir, 'assets', 'app.css');
    fs.writeFileSync(css, '.a{color:red}.b{padding:0}');
    const whole = cssDigest(dir);
    assert.equal(cssDigest(dir), whole);
    fs.writeFileSync(css, '.a{color:red}');
    assert.notEqual(cssDigest(dir), whole);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
