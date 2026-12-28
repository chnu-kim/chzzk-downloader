#!/usr/bin/env node
// 커밋 메시지를 BOM 없는 새 파일로 써서 적은 경로만 커밋한다. 훅은 늘 돈다(건너뛰는 옵션은 없다).
//   node scripts/dev/commit.mjs --title "feat: 요약" [--body "- 한 줄"]... [--trailer "Co-Authored-By: ..."]... -- <경로>...
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function parse(argv) {
  const cut = argv.indexOf('--');
  if (cut < 0 || cut === argv.length - 1) throw new Error('커밋할 경로를 -- 뒤에 적는다');
  const out = { title: '', body: [], trailer: [], paths: argv.slice(cut + 1) };
  const opts = argv.slice(0, cut);
  for (let i = 0; i < opts.length; i += 2) {
    const key = opts[i];
    const value = opts[i + 1];
    if (value === undefined) throw new Error(`${key}의 값이 없다`);
    if (key === '--title') out.title = value;
    else if (key === '--body') out.body.push(value);
    else if (key === '--trailer') out.trailer.push(value);
    else throw new Error(`모르는 옵션: ${key}`);
  }
  if (!out.title.trim() || out.title.includes('\n')) throw new Error('--title은 한 줄이다');
  // 전부 담기는 다른 작업의 변경까지 쓸어 담는다
  if (out.paths.some((p) => /^(?:\.\/?|:\/|-A|--all|\*)$/.test(p))) throw new Error('경로를 하나씩 적는다(전부 담기는 받지 않는다)');
  return out;
}

export const message = ({ title, body, trailer }) => `${[title.trim(), body.join('\n'), trailer.join('\n')].filter(Boolean).join('\n\n')}\n`;

function main() {
  const opt = parse(process.argv.slice(2));
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const branch = git('branch', '--show-current');
  if (!branch || branch === 'master') throw new Error(`${branch || '브랜치 없는 상태'}에는 커밋하지 않는다`);
  // 이미 스테이징된 다른 파일이 섞이지 않게, 적은 경로만 커밋한다
  git('add', '--', ...opt.paths);
  const dir = mkdtempSync(join(tmpdir(), 'commit-'));
  try {
    const file = join(dir, 'message.txt');
    writeFileSync(file, message(opt), 'utf8');
    console.log(`브랜치 ${branch}`);
    const r = spawnSync('git', ['commit', '-F', file, '--', ...opt.paths], { stdio: 'inherit' });
    return r.status ?? 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exitCode = 2;
  }
}
