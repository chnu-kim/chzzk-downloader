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

// T01.2 단면법(사양 그대로): 획마다 3곳의 단면에서 50% 이상 섞인 화소(선)가 2개 이상 이어지고, 떨어진 획 사이에 판 색이 1px 이상.
// 판은 D5 파랑(#0067DF, R = 0)이고 선은 흰색(R = 255)이라 R 값이 곧 흰색이 섞인 비율이다: 선 = R ≥ 128(50% 이상),
// 판 색 = R < 64(섞임 25% 미만). 투명(모서리 밖)은 어느 쪽도 아니다. 좌표는 16px 층의 화소(icon-source.svg 1024 / 64)
test('T01.2: 16px 층 단면법 — 세로 획·꺾쇠 두 팔·바닥 선 각 3곳 이상 선 2px 이상, 떨어진 획 사이 판 1px 이상', () => {
  const png = decodePng(layer(readFileSync(ICO), 16));
  assert.equal(png.w, 16);
  const kind = (x, y) => {
    const [r, , , a] = png.px(x, y);
    if (a < 128) return 'void';
    if (r >= 128) return 'line';
    if (r < 64) return 'plate';
    return 'mix';
  };
  // 한 단면(행 또는 열)의 연속 구간들
  const runs = (cells) => {
    const seg = [];
    cells.forEach((k, i) => {
      if (seg.length && seg.at(-1).k === k) seg.at(-1).n++;
      else seg.push({ k, n: 1, at: i });
    });
    return seg;
  };
  const col = (x) => runs(Array.from({ length: 16 }, (_, y) => kind(x, y)));
  const row = (y) => runs(Array.from({ length: 16 }, (_, x) => kind(x, y)));
  const show = (seg) => seg.map((s) => `${s.k}${s.n}`).join(' ');
  // 선 구간 둘 사이에 판 색 구간이 하나라도 있는가
  const plateBetween = (seg, a, b) => seg.slice(seg.indexOf(a) + 1, seg.indexOf(b)).some((s) => s.k === 'plate' && s.n >= 1);

  // ① 세로 획: 꺾쇠 위 세 행(3·4·5)의 가로 단면에 선 2px 이상 구간이 있다
  for (const y of [3, 4, 5]) {
    const seg = row(y);
    assert.ok(seg.some((s) => s.k === 'line' && s.n >= 2 && s.at <= 8 && s.at + s.n >= 8), `세로 획 행 ${y}: ${show(seg)}`);
  }
  // 행 5: 왼 팔 · 세로 획 · 오른 팔이 따로 선 2px 이상이고, 셋 사이에 판 색이 있다
  {
    const seg = row(5);
    const lines = seg.filter((s) => s.k === 'line');
    assert.equal(lines.length, 3, `행 5(팔·획·팔): ${show(seg)}`);
    for (const l of lines) assert.ok(l.n >= 2, `행 5 선 2px 미만: ${show(seg)}`);
    assert.ok(plateBetween(seg, lines[0], lines[1]) && plateBetween(seg, lines[1], lines[2]), `행 5 획 사이 판 없음: ${show(seg)}`);
  }
  // ② 꺾쇠 두 팔(열 4·5·6 / 9·10·11)과 ③ 바닥 선(같은 열 + 가운데 7·8): 세로 단면마다 선 구간이 정확히 둘(화살 · 바닥 선),
  // 둘 다 2px 이상이고 그 사이에 판 색이 1px 이상(꺾쇠 끝·화살 끝과 바닥 선이 붙지 않는다)
  for (const x of [4, 5, 6, 7, 8, 9, 10, 11]) {
    const seg = col(x);
    const lines = seg.filter((s) => s.k === 'line');
    assert.equal(lines.length, 2, `열 ${x}: ${show(seg)}`);
    for (const l of lines) assert.ok(l.n >= 2, `열 ${x} 선 2px 미만: ${show(seg)}`);
    assert.ok(plateBetween(seg, lines[0], lines[1]), `열 ${x} 화살과 바닥 선 사이 판 없음: ${show(seg)}`);
  }
});
