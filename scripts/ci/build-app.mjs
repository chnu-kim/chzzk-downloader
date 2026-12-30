// app/의 `pnpm build`: vite build를 프로세스를 바꿔 두 번 돌려 CSS가 같을 때만 dist로 인정한다(cicd.md 구현 중 변경 148).
//   lightningcss의 규칙 합치기는 프로세스마다 다른 난수 씨앗을 써서 낮은 확률로 살아 있는 규칙을 지운다
//   (parcel-bundler/lightningcss#1235, 1.33.0까지). 빌드는 성공으로 끝나므로 결과끼리 비교해야 알 수 있다.
//   그 버그가 고쳐진 판으로 올리면 이 파일을 지우고 app/package.json의 build를 `vite build`로 되돌린다.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 두 번 일치할 때까지 허용하는 빌드 횟수 */
export const MAX_BUILDS = 6;

/** 폴더 안 모든 CSS의 지문. CSS가 하나도 없으면 던진다(빈 것끼리 같다고 넘어가지 않게) */
export function cssDigest(dir) {
  const files = fs
    .readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.css'))
    .sort();
  if (files.length === 0) throw new Error(`${dir}에 CSS가 없다`);
  const hash = createHash('sha256');
  for (const f of files) hash.update(`${f.replaceAll('\\', '/')}\0`).update(fs.readFileSync(path.join(dir, f))).update('\0');
  return hash.digest('hex');
}

/**
 * 앞의 어느 빌드와 CSS가 같은 빌드가 'dist'에 놓이면 끝낸다. 두 번째만 'verify'에 만든다(첫 dist를 남긴 채 비교).
 * @param {(target: 'dist' | 'verify') => string} build 그 자리에 빌드하고 지문을 돌려준다
 * @returns {number} 빌드한 횟수
 */
export function settle(build, max = MAX_BUILDS) {
  const seen = new Set();
  for (let n = 1; n <= max; n++) {
    const digest = build(n === 2 ? 'verify' : 'dist');
    if (seen.has(digest)) return n;
    seen.add(digest);
  }
  throw new Error(`vite build를 ${max}번 했는데 CSS가 같은 결과가 두 번 나오지 않았다`);
}

function main() {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const app = path.join(root, 'app');
  const dirs = { dist: path.join(app, 'dist'), verify: path.join(root, 'target', 'app-dist-verify') };
  const vite = path.join(app, 'node_modules', 'vite', 'bin', 'vite.js');
  const n = settle((target) => {
    const args = [vite, 'build', '--outDir', dirs[target], '--emptyOutDir', ...(target === 'verify' ? ['--logLevel', 'error'] : [])];
    const r = spawnSync(process.execPath, args, { cwd: app, stdio: 'inherit' });
    if (r.error) throw r.error;
    if (r.status !== 0) process.exit(r.status ?? 1);
    return cssDigest(dirs[target]);
  });
  if (n > 2) console.warn(`[build-app] CSS가 다른 빌드가 섞여 ${n}번 만에 확정했다(lightningcss#1235)`);
  else console.log('[build-app] 두 빌드의 CSS가 같다');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
