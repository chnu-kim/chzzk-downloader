import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

// ── T01.2(UI 개편 DC-01, ADR-0301): 16px 층에서 선이 2px 이상이고 꺾쇠 끝과 바닥 선 사이에 판 색이 1px 이상 남는다 ──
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

test('T01.2: 16px 층 가운데 세로 단면에서 흰 선은 2px 이상, 꺾쇠 끝과 바닥 선 사이 판 색 1px 이상', () => {
  const png = decodePng(layer(readFileSync(ICO), 16));
  assert.equal(png.w, 16);
  // 판(파랑)·흰 선을 밝기로 가른다: 흰 선은 R·G·B 모두 높고, 판은 R이 낮다
  const kind = (x, y) => {
    const [r, g, b, a] = png.px(x, y);
    if (a < 128) return 'void';
    if (r > 170 && g > 170 && b > 170) return 'line';
    if (r < 90 && b > 150) return 'plate';
    return 'mix';
  };
  // 가운데 두 열(7·8) 중 하나라도 조건을 채우면 된다(짝수 폭이라 가운데가 두 열에 걸친다)
  const runs = (x) => {
    const col = Array.from({ length: 16 }, (_, y) => kind(x, y));
    const seg = [];
    for (const k of col) {
      if (seg.length && seg.at(-1).k === k) seg.at(-1).n++;
      else seg.push({ k, n: 1 });
    }
    return seg;
  };
  const ok = [7, 8].some((x) => {
    const seg = runs(x).filter((s) => s.k !== 'void');
    const lines = seg.map((s, i) => ({ ...s, i })).filter((s) => s.k === 'line');
    if (lines.length < 2) return false;
    const last = lines.at(-1);
    const prev = lines.at(-2);
    const gap = seg.slice(prev.i + 1, last.i);
    return last.n >= 2 && gap.some((s) => s.k === 'plate' && s.n >= 1);
  });
  assert.ok(ok, `16px 단면: ${JSON.stringify([7, 8].map((x) => runs(x).map((s) => `${s.k}${s.n}`).join(' ')))}`);
});
