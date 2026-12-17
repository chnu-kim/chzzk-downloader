// Worker 에셋 래스터(한 번만 돌리고 결과를 체크인한다. CI에서는 돌지 않는다: 글꼴 때문에 바이트가 흔들린다).
// 입력 worker/assets/icon.svg → worker/assets/{favicon.ico, apple-touch-icon.png, og.png}. 그다음
// `node scripts/design/worker-gen.mjs --write assets`로 생성 모듈을 다시 만든다.
//
// 실행(저장소 루트에서):
//   pnpm -C worker exec playwright install chromium
//   node worker/scripts/render-assets.mjs [icons] [og] [--chromium <chrome 실행 파일>]   (대상이 없으면 둘 다)
//
// 마크(ADR-0041 사이트 개편 K1): icon.svg는 앱 아이콘의 D5 파랑 판(1024 칸 안 896 판 rx 200 · 굵기 96의 세로 막대 + 꺾쇠 + 바닥 가로선)을
// 바이트 그대로 옮긴 것이다. 그 판은 feat/installer-v2의 커밋 158f19ea(app/src-tauri/icons/icon-source.svg)에 있고, 이 브랜치의 앱 파일은 그 병합 전까지
// 바로 앞 청록 판이다. 둘이 같은 그림인지는 worker-gen --check assets(design-icons gate)가 본다(iconParityErrors). 앱 아이콘이 바뀌면 그 파일을
// 복사해 오고 이 스크립트를 다시 돌린다.
// 파비콘(16·32)은 같은 그림을 줄인 것이고, apple-touch(180)는 iOS가 모서리를 직접 둥글리므로 판을 칸 전체로 펴서 불투명하게 그린다.
// og.png(ADR-0040·0042): 1200×630. --bg 바탕 위 흰 면(--surface, 1px --separator, 반경 24) 안에
// 사이트 히어로와 같은 왼쪽 정렬로 앱 마크(96) → 제품 이름(굵게) → 부제(--fg-muted). 글자는 COPY.siteTitle을
// " — "에서 나눈 두 줄 그대로다: og:image:alt(layout.ts, COPY.siteTitle)가 그림 안 글자와 같아야 한다(spec §8.5-8).
// 글자는 모두 가운데 1000×500 안전 영역 안에 둔다(미리보기가 가장자리를 자르는 서비스가 있다).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = resolve(HERE, '..', 'assets');

// 토큰 값(라이트): --bg ref-gray-965, --fg, --fg-muted, --accent(D5). 생성 스타일시트와 같은 값이어야 한다
const BG = '#F3F3F3';
const FG = '#1F1F1F';
const MUTED = '#595959';
const ACCENT = '#0067DF';
const SURFACE = '#FFFFFF';
const SEPARATOR = 'rgba(0, 0, 0, 0.10)';
// og 글자 원천: worker/src/http/copy.ts COPY.siteTitle(" — " 앞이 제품 이름, 뒤가 부제). 정규식으로 읽어 두 곳이 갈라지지 않게 한다
const SITE_TITLE = /siteTitle: "([^"]+)"/.exec(readFileSync(join(HERE, '..', 'src', 'http', 'copy.ts'), 'utf8'))?.[1];
const [OG_NAME, OG_SUB] = SITE_TITLE?.split(' — ') ?? [];
if (!OG_NAME || !OG_SUB) throw new Error('copy.ts COPY.siteTitle을 "이름 — 부제" 꼴로 읽지 못했다');
// style 속성 안에 들어가므로 글꼴 이름은 작은따옴표로 감싼다
const FONT = "-apple-system, 'Apple SD Gothic Neo', 'Noto Sans CJK KR', 'Noto Sans KR', 'Malgun Gothic', sans-serif";

const svg = readFileSync(join(DIR, 'icon.svg'), 'utf8');
const dataUrl = (text) => `data:image/svg+xml;base64,${Buffer.from(text, 'utf8').toString('base64')}`;

/** 앱 아이콘 판(rect). 바뀌면 apple-touch 전면 판을 만들 수 없으므로 실패한다 */
const PLATE = '<rect x="64" y="64" width="896" height="896" rx="200" fill="#0067DF"/>';
if (!svg.includes(PLATE)) throw new Error('icon.svg에 앱 아이콘 판(64 여백, rx 200, #0067DF)이 없다: 앱 icon-source.svg를 그대로 복사했는지 본다');

/** 정사각 PNG. square가 true면 판을 칸 전체로 펴서(여백·둥근 모서리 없음) 불투명 전면이 된다(apple-touch는 iOS가 직접 마스크한다) */
async function renderIcon(browser, size, { square = false } = {}) {
  const src = square ? svg.replace(PLATE, '<rect width="1024" height="1024" fill="#0067DF"/>') : svg;
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<body style="margin:0;background:${square ? ACCENT : 'transparent'}"><img src="${dataUrl(src)}" width="${size}" height="${size}" style="display:block"></body>`);
  const png = await page.screenshot({ omitBackground: !square, type: 'png' });
  await page.close();
  return png;
}

/** PNG 층으로 묶은 ICO */
function ico(layers) {
  const head = Buffer.alloc(6 + layers.length * 16);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(layers.length, 4);
  let offset = head.length;
  layers.forEach(({ size, png }, i) => {
    const o = 6 + i * 16;
    head[o] = size;
    head[o + 1] = size;
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(png.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...layers.map((l) => l.png)]);
}

async function renderOg(browser) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  await page.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0;width:1200px;height:630px;background:${BG};font-family:${FONT};color:${FG};display:flex;align-items:center;justify-content:center">
<div id="card" style="box-sizing:border-box;width:1056px;height:486px;background:${SURFACE};border:1px solid ${SEPARATOR};border-radius:24px;padding:0 96px;display:flex;flex-direction:column;justify-content:center">
<img src="${dataUrl(svg)}" width="96" height="96" alt="" style="display:block;margin-left:-6px">
<div id="name" style="margin-top:40px;font-size:104px;font-weight:700;line-height:1.15;letter-spacing:-1px;white-space:nowrap">${esc(OG_NAME)}</div>
<div id="sub" style="margin-top:24px;font-size:44px;line-height:1.4;color:${MUTED};white-space:nowrap">${esc(OG_SUB)}</div>
</div></body>`);
  // 글자가 가운데 1000×500 안전 영역 안에 있는가
  const boxes = await page.evaluate(() => ['name', 'sub'].map((id) => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById(id));
    const b = r.getBoundingClientRect();
    return { id, left: b.left, right: b.right, top: b.top, bottom: b.bottom };
  }));
  for (const b of boxes) {
    if (b.left < 100 || b.right > 1100 || b.top < 65 || b.bottom > 565) throw new Error(`og.png: ${b.id} 글자가 안전 영역(가운데 1000×500) 밖이다: ${JSON.stringify(b)}`);
  }
  const png = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1200, height: 630 } });
  await page.close();
  return png;
}

/** 모든 픽셀의 알파가 255인가(apple-touch 불투명 확인) */
async function isOpaque(browser, png) {
  const page = await browser.newPage();
  const ok = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return false;
    return true;
  }, png.toString('base64'));
  await page.close();
  return ok;
}

const argv = process.argv.slice(2);
const ci = argv.indexOf('--chromium');
const executablePath = ci >= 0 ? argv[ci + 1] : undefined;
if (ci >= 0 && !executablePath) throw new Error('--chromium 뒤에 실행 파일 경로가 없다');
const picked = argv.filter((a, i) => !a.startsWith('--') && i !== ci + 1);
for (const t of picked) if (t !== 'icons' && t !== 'og') throw new Error(`모르는 대상 ${t}(icons·og)`);
const want = (t) => picked.length === 0 || picked.includes(t);

mkdirSync(DIR, { recursive: true });
const browser = await chromium.launch({ executablePath });
try {
  const done = [];
  if (want('icons')) {
    const p16 = await renderIcon(browser, 16);
    const p32 = await renderIcon(browser, 32);
    writeFileSync(join(DIR, 'favicon.ico'), ico([{ size: 16, png: p16 }, { size: 32, png: p32 }]));
    const touch = await renderIcon(browser, 180, { square: true });
    if (!(await isOpaque(browser, touch))) throw new Error('apple-touch-icon.png가 불투명하지 않다');
    writeFileSync(join(DIR, 'apple-touch-icon.png'), touch);
    done.push('favicon.ico', 'apple-touch-icon.png');
  }
  if (want('og')) {
    writeFileSync(join(DIR, 'og.png'), await renderOg(browser));
    done.push('og.png');
  }
  console.log(`render-assets: ${done.join(' · ')}`);
} finally {
  await browser.close();
}
