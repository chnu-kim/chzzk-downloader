#!/usr/bin/env node
// 바로 일할 수 있는 작업 폴더를 만든다: 최신을 받고, 브랜치를 갈라 .claude/worktrees/<이름>에 만들고, target 폴더와 의존성까지 놓는다.
//   sh scripts/dev/x.sh node scripts/dev/worktree.mjs <이름> <브랜치> [기준=origin/master]
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [name, branch, base = 'origin/master'] = process.argv.slice(2);
if (!name || !branch || !/^[\w.-]+$/.test(name)) {
  console.error('쓰기: node scripts/dev/worktree.mjs <이름> <브랜치> [기준]');
  process.exit(2);
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const root = dirname(git('rev-parse', '--path-format=absolute', '--git-common-dir'));
const dir = join(root, '.claude', 'worktrees', name);
if (existsSync(dir)) {
  console.error(`이미 있다: ${dir}`);
  process.exit(2);
}
if (base.startsWith('origin/')) git('fetch', '--quiet', 'origin', base.slice('origin/'.length));
git('worktree', 'add', '-b', branch, dir, base);
mkdirSync(join(dir, 'target'), { recursive: true });
const r = spawnSync('pnpm install --frozen-lockfile', { cwd: join(dir, 'app'), shell: true, stdio: 'inherit' });
if (r.status !== 0) {
  console.error('폴더는 만들었지만 app 의존성을 깔지 못했다');
  process.exit(1);
}
console.log(`준비됨: ${dir} (${branch}, ${git('-C', dir, 'rev-parse', '--short', 'HEAD')})`);
