// 앱 icon.ico를 여러 층으로 다시 묶는다(설치기 v2 결정 18, app.md 구현 중 변경).
// `pnpm tauri icon`의 기본 ico는 16·24·32·48·64·256 여섯 층뿐이라 125~175% 배율에서 설치기 머리(48 DIP → 60·72·84)와
// 작업 표시줄(20·40)이 가까운 층을 줄여 흐려진다. 같은 SVG에서 `tauri icon -p <크기들>`로 만든 PNG를 PNG 압축 층으로 묶는다.
//
//   (app/에서) pnpm tauri icon src-tauri/icons/icon-source.svg            # 기본 산출물(ico 포함)
//   (app/에서) pnpm tauri icon src-tauri/icons/icon-source.svg -o <임시> -p 16,20,24,30,32,36,40,48,56,60,64,72,84,96,128,256
//   node scripts/design/app-ico.mjs <임시>                                 # app/src-tauri/icons/icon.ico를 덮는다
//   node scripts/design/app-ico.mjs --check                                # 지금 icon.ico의 층 크기가 SIZES와 같은지

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ICO = join(ROOT, 'app/src-tauri/icons/icon.ico');
export const SIZES = [16, 20, 24, 30, 32, 36, 40, 48, 56, 60, 64, 72, 84, 96, 128, 256];

// PNG 바이트 목록 → ICO(ICONDIR + ICONDIRENTRY, 층 = PNG 그대로)
export function pack(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e);
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt8(0, e + 2);
    head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(off, e + 12);
    off += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

// ICO → 층 크기 목록
export function sizes(buf) {
  const n = buf.readUInt16LE(4);
  return Array.from({ length: n }, (_, i) => buf.readUInt8(6 + 16 * i) || 256);
}

function main(arg) {
  if (arg === '--check') {
    const got = sizes(readFileSync(ICO));
    if (got.join(',') !== SIZES.join(',')) {
      console.error(`app-ico: icon.ico 층 ${got.join(',')} ≠ ${SIZES.join(',')}`);
      process.exit(1);
    }
    console.log(`app-ico: icon.ico 층 ${got.length}개 확인`);
    return;
  }
  if (!arg) {
    console.error('사용법: node scripts/design/app-ico.mjs <tauri icon -p 출력 폴더> | --check');
    process.exit(2);
  }
  const pngs = SIZES.map((size) => ({ size, data: readFileSync(join(arg, `${size}x${size}.png`)) }));
  writeFileSync(ICO, pack(pngs));
  console.log(`app-ico: ${ICO} 층 ${SIZES.join(',')}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv[2]);
