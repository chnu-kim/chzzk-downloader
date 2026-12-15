import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ICO, pack, SIZES, sizes } from './app-ico.mjs';

test('pack: 층 머리와 크기(256은 0으로 적는다)', () => {
  const b = pack([
    { size: 16, data: Buffer.from([1, 2]) },
    { size: 256, data: Buffer.from([3]) },
  ]);
  assert.deepEqual(sizes(b), [16, 256]);
  assert.equal(b.readUInt8(6 + 16), 0);
  assert.equal(b.readUInt32LE(6 + 12), 6 + 32);
  assert.equal(b.length, 6 + 32 + 3);
});

test('저장소 icon.ico는 설치기 머리·배율 층을 모두 가진다(결정 18)', () => {
  assert.deepEqual(sizes(readFileSync(ICO)), SIZES);
});
