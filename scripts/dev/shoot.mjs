#!/usr/bin/env node
// 앱 화면(가짜 백엔드)을 창 없이 찍고, 확정 시안 그림이 있으면 [시안 | 앱]으로 나란히 붙인다.
//   sh scripts/dev/x.sh node scripts/dev/shoot.mjs <장면 파일.mjs> [--only 이름] [--mocks 시안 그림 폴더]
// 저장소 루트에서 돌리고, 먼저 app/에서 pnpm build를 한다(갤러리도 볼 때는 CHZZK_GALLERY=1).
// 장면 파일: export default [{ name, scenario, steps?: async (page, app) => {}, views?: ['960l','720l','960d'], xl?: true, mock?: 시안 그림 이름 }]
//   app.ctl(fn, arg)는 app/e2e/fixtures.ts와 같다. xl이면 글자 '아주 크게'. 시안 그림은 <폴더>/<mock>.<크기>.png다.
// 화면을 덧그리는 장면(시안)이면 `export const research = 'docs/research/….md'`가 있어야 하고 그 조사가 table.mjs research를 통과해야 찍는다.
// 결과: target/shots/<이름>.<크기>.png와 .pair.png. 네이티브 창에서만 보이는 것(제목 줄·폴더 창)은 찍히지 않는다.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { listenLoopback } from '../ci/loopback-port.mjs';
import { draftProblems } from './table.mjs';

const ROOT = process.cwd();
const req = createRequire(path.join(ROOT, 'app/package.json'));
const { chromium } = req('@playwright/test');
const { values: opt, positionals: [file] } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, mocks: { type: 'string' } } });
if (!file) { console.error('장면 파일을 주세요'); process.exit(2); }
const mod = await import(pathToFileURL(path.resolve(file)));
const draft = draftProblems(fs.readFileSync(file, 'utf8'), mod.research && fs.existsSync(mod.research) ? fs.readFileSync(mod.research, 'utf8') : null);
for (const m of draft.told) console.log(`조사하지 않고 정한 것(시안에 밝힌다): ${m}`);
if (draft.bad.length) { console.error(`조사가 끝나지 않은 시안은 찍지 않는다:\n${draft.bad.join('\n')}`); process.exit(2); }
const scenes = mod.default.filter((s) => !opt.only || s.name.includes(opt.only));
if (!scenes.length) { console.error('찍을 장면이 없다'); process.exit(2); }
if (!fs.existsSync(path.join(ROOT, 'app/dist/index.html'))) { console.error('app/dist가 없다: app/에서 pnpm build를 먼저 한다'); process.exit(2); }
const { build } = await import(pathToFileURL(path.join(ROOT, 'app/node_modules/vite/dist/node/index.js')));
const mockDir = path.join(ROOT, 'target/shots/.mock');
await build({ root: path.join(ROOT, 'app'), configFile: false, logLevel: 'warn', build: { target: 'es2022', outDir: mockDir, emptyOutDir: true, minify: false, lib: { entry: path.join(ROOT, 'app/e2e/mock/entry.ts'), formats: ['iife'], name: 'chzzkE2EMock', fileName: () => 'mock.js' } } });
const dist = path.join(ROOT, 'app/dist');
const T = { '.html': 'text/html;charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const srv = http.createServer((q, r) => { let p = path.join(dist, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith(path.sep)) p += 'index.html'; if (!p.startsWith(dist) || !fs.existsSync(p) || !fs.statSync(p).isFile()) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': T[path.extname(p)] ?? 'application/octet-stream' }).end(fs.readFileSync(p)); });
await listenLoopback(srv);
const url = `http://127.0.0.1:${srv.address().port}/`;
const VIEW = { '960l': [960, 700, 'light'], '720l': [720, 520, 'light'], '960d': [960, 700, 'dark'] };
const out = path.join(ROOT, 'target/shots');
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const jobs = scenes.flatMap((s) => (s.views ?? ['960l', '960d']).map((v) => [s, v]));
let i = 0, bad = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (i < jobs.length) {
    const [s, v] = jobs[i++];
    const [width, height, colorScheme] = VIEW[v];
    const ctx = await b.newContext({ viewport: { width, height }, colorScheme, reducedMotion: 'reduce', locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { bad++; console.log(`[${s.name}] 페이지 오류: ${e.message}`); });
    try {
      const sc = structuredClone(s.scenario ?? {});
      if (s.xl) sc.settings = { ...sc.settings, textScale: 'x-large' };
      await page.addInitScript((x) => { window.__E2E_SCENARIO__ = x; }, sc);
      await page.addInitScript({ path: path.join(mockDir, 'mock.js') });
      await page.goto(url);
      await page.waitForFunction(() => window.__e2e?.subscribed() === true, null, { timeout: 15000 });
      const app = { page, ctl: (fn, arg) => page.evaluate(([src, a]) => (0, eval)(`(${src})`)(window.__e2e, a), [fn.toString(), arg]) };
      await s.steps?.(page, app);
      await page.waitForTimeout(300);
      const p = path.join(out, `${s.name}.${v}.png`);
      await page.screenshot({ path: p });
      const m = s.mock && opt.mocks && path.join(path.resolve(opt.mocks), `${s.mock}.${v}.png`);
      if (m && fs.existsSync(m)) {
        const c2 = await b.newContext({ viewport: { width: width * 2 + 16, height: height + 24 } });
        const pg = await c2.newPage();
        const d = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
        await pg.setContent(`<body style="margin:0;background:#f0f;font:14px sans-serif;display:grid;grid-template-columns:${width}px ${width}px;gap:0 16px"><b>시안 ${s.mock}</b><b>앱 ${s.name}</b><img src="${d(m)}"><img src="${d(p)}"></body>`);
        await pg.screenshot({ path: p.replace(/\.png$/, '.pair.png') });
        await c2.close();
      } else if (s.mock) { bad++; console.log(`[${s.name}] 시안 그림이 없다: ${s.mock}.${v}`); }
    } catch (e) { bad++; console.log(`[${s.name}.${v}] 실패: ${String(e.message).split('\n')[0]}`); }
    await ctx.close();
  }
}));
await b.close();
srv.close();
console.log(`${jobs.length}장, 문제 ${bad}건, 결과 ${out}`);
process.exitCode = bad ? 1 : 0;
