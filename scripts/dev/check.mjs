#!/usr/bin/env node
// push 전에 바뀐 파일에 맞는 검사를 골라 나란히 돌린다. 모두 통과하면 pre-push 훅은 같은 내용을 다시 돌리지 않으므로 그냥 `git push`한다.
//   node scripts/dev/check.mjs [--list] [--jobs 4] [--with e2e-web,tauri]...
// 커밋한 뒤에 돌린다(커밋 안 한 파일이 있으면 검사는 하지만 기록은 남기지 않는다). 로그는 target/dev-check/<gate>.log.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync, statfsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GATES, HOOKS, ROOT } from '../ci/gates.mjs';
import { useLocalTools } from '../ci/local-tools.mjs';
import { cleanTree, record } from '../ci/proof.mjs';
import { hookGates } from '../ci/run.mjs';

// 경로와 상관없이 늘 돈다: 문서나 잠금 파일만 바꿔도 걸린 적이 있다
const ALWAYS = ['scan', 'versions', 'scripts-test'];
// 디스크가 차면 컴파일러가 엉뚱한 오류를 낸다(2027-01-02: 1.9MB 남았는데 링크 실패로만 보였다)
const NEED_GB = { rust: 15, 'e2e-web': 3 };
export const needGb = (gates) => Math.max(2, ...gates.map((g) => NEED_GB[g] ?? 0));
// 오래 걸리는 것부터 시작해야 전체가 빨리 끝난다
const LONG = ['e2e-web', 'rust', 'frontend', 'worker', 'scripts-test'];

export function pick(files, extra = []) {
  const names = new Set([...ALWAYS, ...hookGates('pre-commit', files), ...hookGates('pre-push', files), ...extra]);
  const rank = (g) => (LONG.includes(g) ? LONG.indexOf(g) : LONG.length);
  return [...names].sort((a, b) => rank(a) - rank(b));
}

/** 여기서 돌리지 않아 CI에서 처음 결과가 나오는 것 */
export function unseen(files, gates) {
  const app = files.some((f) => /^app\/(?!src-tauri\/)/.test(f));
  const worker = files.some((f) => /^(worker|help|site)\//.test(f));
  const native = files.some((f) => /^(app\/src-tauri|crates)\//.test(f));
  return [...(app ? ['e2e-web', 'design-shots'] : []), ...(worker ? ['worker-e2e', 'design-worker'] : []), ...(native ? ['tauri-clippy', 'tauri'] : [])].filter((g) => !gates.includes(g));
}

const git = (...a) => {
  const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`git ${a[0]}: ${r.stderr.trim()}`);
  return r.stdout.split('\0').filter(Boolean);
};

function runOne(gate, dir) {
  const path = join(dir, `${gate}.log`);
  const began = Date.now();
  return new Promise((done) => {
    const log = createWriteStream(path);
    const p = spawn(process.execPath, ['scripts/ci/run.mjs', gate], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.pipe(log, { end: false });
    p.stderr.pipe(log, { end: false });
    p.on('close', (code) => log.end(() => {
      const text = readFileSync(path, 'utf8');
      const skipped = code === 0 && text.includes(`[${gate}]`) && !text.includes(`[${gate}] 통과`);
      console.log(`${code ? '실패' : skipped ? '건너뜀' : '통과'}  ${gate} ${Math.round((Date.now() - began) / 1000)}초`);
      if (code) console.log(`${text.trimEnd().split(/\r?\n/).slice(-25).join('\n')}\n  전체: ${path}`);
      done({ gate, code: code ?? 1, skipped });
    }));
  });
}

async function main(argv) {
  const opt = (n) => argv.flatMap((a, i) => (a === n ? [argv[i + 1] ?? ''] : []));
  const extra = opt('--with').flatMap((v) => v.split(',')).filter(Boolean);
  const unknown = extra.filter((g) => !Object.hasOwn(GATES, g));
  const jobs = Number(opt('--jobs')[0] ?? 4);
  if (unknown.length || !(jobs >= 1)) throw new Error(unknown.length ? `모르는 gate: ${unknown.join(', ')}` : '--jobs는 1 이상이다');
  const base = spawnSync('git', ['merge-base', 'origin/master', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  if (!base) throw new Error('origin/master와 갈라진 곳을 찾지 못했다');
  const torn = git('diff', '--name-only', '--diff-filter=U', '-z');
  if (torn.length) throw new Error(`합치다 만 파일이 있다: ${torn.join(', ')}`);
  const files = [...new Set([...git('diff', '--name-only', '--no-renames', '-z', base), ...git('ls-files', '--others', '--exclude-standard', '-z')])];
  const gates = pick(files, extra);
  console.log(`바뀐 파일 ${files.length}개 → ${gates.join(', ')}`);
  if (argv.includes('--list')) return 0;
  const disk = statfsSync(ROOT);
  const free = (disk.bavail * disk.bsize) / 2 ** 30;
  if (free < needGb(gates)) throw new Error(`디스크 공간이 ${free.toFixed(1)}GB뿐이다(${needGb(gates)}GB 필요). 끝난 작업 폴더에서 cargo clean을 한다`);
  useLocalTools(ROOT);
  const dir = join(ROOT, 'target', 'dev-check');
  mkdirSync(dir, { recursive: true });
  const tree = cleanTree(ROOT);
  const queue = [...gates];
  const results = [];
  await Promise.all(Array.from({ length: Math.min(jobs, gates.length) }, async () => {
    for (let g = queue.shift(); g; g = queue.shift()) results.push(await runOne(g, dir));
  }));
  const bad = results.filter((r) => r.code !== 0);
  const ok = results.filter((r) => r.code === 0 && !r.skipped).map((r) => r.gate);
  // 도는 사이 파일이 바뀌었으면 무엇이 통과했는지 모른다
  const same = tree !== null && cleanTree(ROOT) === tree;
  if (same) record(ROOT, tree, ok);
  const later = unseen(files, gates);
  if (later.length) console.log(`여기서 안 돌린 것(CI에서 처음 나온다): ${later.join(', ')}`);
  if (bad.length) console.log(`실패 ${bad.length}개: ${bad.map((r) => r.gate).join(', ')}`);
  else console.log(same ? '모두 통과. 그대로 git push하면 된다' : '모두 통과했지만 커밋 안 한 파일이 있어 기록하지 않았다. 커밋한 뒤 다시 돌린다');
  return bad.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => (process.exitCode = c), (e) => {
    console.error(String(e.message ?? e));
    process.exitCode = 2;
  });
}
