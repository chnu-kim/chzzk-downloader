#!/usr/bin/env node
// 대화를 닫으면 잃거나 잊을 것을 찾는다. 읽기만 하고 지우지 않는다.
//   node scripts/dev/leftover.mjs   남은 것이 있으면 1
import { execFileSync } from 'node:child_process';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const lines = (s) => (s ? s.split('\n') : []);

export function leftovers(dir) {
  const out = [];
  const trees = git(dir, 'worktree', 'list', '--porcelain').split(/\n\s*\n/).map((b) => ({
    path: /^worktree (.+)$/m.exec(b)?.[1],
    branch: /^branch refs\/heads\/(.+)$/m.exec(b)?.[1] ?? null,
    gone: /^prunable/m.test(b),
  }));
  for (const t of trees) {
    if (t.gone) {
      out.push(`작업 폴더 ${basename(t.path)}: 폴더가 없는데 등록만 남았다`);
      continue;
    }
    const changed = lines(git(t.path, 'status', '--porcelain'));
    if (changed.length) out.push(`작업 폴더 ${basename(t.path)}: 커밋하지 않은 파일 ${changed.length}개`);
    // 브랜치 없이 만든 커밋은 폴더를 지우면 찾기 어렵다
    if (!t.branch && !git(t.path, 'for-each-ref', '--contains', 'HEAD', '--count=1')) out.push(`작업 폴더 ${basename(t.path)}: 어느 브랜치에도 없는 커밋이 있다`);
  }
  const where = new Map(trees.map((t) => [t.branch, basename(t.path)]));
  for (const branch of lines(git(dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'))) {
    const n = Number(git(dir, 'rev-list', '--count', `refs/heads/${branch}`, '--not', '--remotes=origin', '--tags'));
    if (n) out.push(`브랜치 ${branch}: 이 PC에만 있는 커밋 ${n}개${where.has(branch) ? ` (작업 폴더 ${where.get(branch)})` : ''}`);
  }
  const stash = lines(git(dir, 'stash', 'list')).length;
  if (stash) out.push(`stash ${stash}개(다른 대화의 것일 수 있다)`);
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = leftovers('.');
  console.log(out.join('\n') || 'git에 남은 것 없음');
  process.exitCode = out.length ? 1 : 0;
}
