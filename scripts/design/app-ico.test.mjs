import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inflateSync } from 'node:zlib';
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

// ── T01.2(UI 개편 DC-01, ADR-0058): 16px 층 검사. 모양은 원천 그대로라 원천과 같은지를 본다 ──
// PNG(8bit RGBA, 비월) 하나를 풀어 RGBA 바이트를 돌려준다
function decodePng(buf) {
  let p = 8;
  let w = 0;
  let h = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      assert.equal(data[8], 8, '8bit 깊이');
      assert.equal(data[9], 6, 'RGBA');
      assert.equal(data[12], 0, '비월');
    }
    if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      const pa = Math.abs(b - c);
      const pb = Math.abs(a - c);
      const pc = Math.abs(a + b - 2 * c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      out[y * stride + x] = (v + pred) & 0xff;
    }
  }
  return { w, h, px: (x, y) => [...out.subarray(y * stride + x * bpp, y * stride + x * bpp + 4)] };
}

function layer(buf, size) {
  const n = buf.readUInt16LE(4);
  for (let i = 0; i < n; i++) {
    const e = 6 + 16 * i;
    if ((buf.readUInt8(e) || 256) !== size) continue;
    return buf.subarray(buf.readUInt32LE(e + 12), buf.readUInt32LE(e + 12) + buf.readUInt32LE(e + 8));
  }
  throw new Error(`${size} 층 없음`);
}

// T01.2(원천 기준): 마크 모양은 사용자가 정한 원천(feat/installer-v2의 icon-source.svg, 획 96)을 그대로 쓴다(이슈 #297 범위 밖).
// ① icon-source.svg가 그 원천과 바이트까지 같다(git blob id). ② 16px 층이 그 원천을 `tauri icon`으로 그린 결과와 같다:
// 화소마다 판(D5 파랑, R = 0)과 흰 선(R = 255)이 섞인 비율을 R 값으로 나눠 '#' = 선(R ≥ 128), '.' = 판(R < 64), '+' = 섞임, ' ' = 투명.
const SOURCE = join(dirname(ICO), 'icon-source.svg');
const SOURCE_BLOB = '19532a21043a3a245da6fa5f267343d5af214224';
const GRID16 = [
  '                ',
  '   ..........   ',
  ' .............. ',
  ' ......##...... ',
  ' ......##...... ',
  ' ......##...... ',
  ' ...+#.##.#+... ',
  ' ...+######+... ',
  ' ....+####+.... ',
  ' .....+##+..... ',
  ' ......++...... ',
  ' ...++++++++... ',
  ' ...########... ',
  ' .............. ',
  '  ............  ',
  '                ',
];

test('T01.2: icon-source.svg는 원천(feat/installer-v2)과 바이트까지 같다', () => {
  const b = readFileSync(SOURCE);
  const id = createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
  assert.equal(id, SOURCE_BLOB);
});

test('T01.2: 16px 층은 원천을 그린 결과와 화소 분류가 같다', () => {
  const png = decodePng(layer(readFileSync(ICO), 16));
  assert.equal(png.w, 16);
  const kind = (x, y) => {
    const [r, , , a] = png.px(x, y);
    if (a < 128) return ' ';
    if (r >= 128) return '#';
    if (r < 64) return '.';
    return '+';
  };
  const grid = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => kind(x, y)).join(''));
  assert.deepEqual(grid, GRID16);
});
