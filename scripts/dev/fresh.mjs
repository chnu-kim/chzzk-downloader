#!/usr/bin/env node
// 작업 환경이 최신인지 본다. 세션과 에이전트에는 저장소 맨 위 폴더의 CLAUDE.md가 자동으로 실린다. 그 폴더가 옛 커밋에 멈춰 있으면
// 작업 폴더의 코드가 최신이어도 옛 규칙으로 일하게 된다(2026-12-28에 9일 묵은 것을 뒤늦게 알았다).
//   node scripts/dev/fresh.mjs [작업 폴더...]   최신 0, 낡음 1. 폴더를 안 주면 지금 폴더를 본다
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leftovers } from './leftover.mjs';

export const RULES = ['CLAUDE.md', '.claude'];

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** 낡은 점(bad)과 알릴 점(note). `fetch`가 거짓이면 원격에 묻지 않는다(시험용) */
export function checkFresh(dirs, { base = 'origin/master', fetch = true } = {}) {
  const bad = [];
  const note = [];
  const root = dirname(git(dirs[0], 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  if (fetch) {
    try {
      git(root, 'fetch', '--quiet', 'origin', 'master');
    } catch {
      note.push('원격에서 받지 못해 마지막으로 받은 것과 견줬다');
    }
  }
  const stale = git(root, 'diff', '--name-only', base, '--', ...RULES);
  if (stale) bad.push(`맨 위 폴더의 규칙이 ${base}와 다르다(${stale.split('\n').join(', ')}). 새 세션이 옛 규칙을 읽는다`);
  for (const dir of dirs) {
    const behind = Number(git(dir, 'rev-list', '--count', `HEAD..${base}`));
    if (behind > 0) bad.push(`${dir}: ${base}보다 커밋 ${behind}개 뒤처졌다`);
  }
  return { bad, note };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dirs = process.argv.slice(2);
  const { bad, note } = checkFresh(dirs.length ? dirs : ['.']);
  // 만들다 둔 기능을 모르고 새로 만든 적이 있다(2027-01-01 끌어 놓기)
  // 커밋 전의 변경도 알린다: 두 세션이 같은 파일을 함께 고친 적이 있다
  const others = leftovers(dirs[0] ?? '.').filter((l) => l.startsWith('브랜치 ') || l.includes('커밋하지 않은 파일'));
  note.push(...others.map((l) => `${l}: 같은 일이 아닌지 본다`));
  for (const line of note) console.log(`알림: ${line}`);
  for (const line of bad) console.error(`낡음: ${line}`);
  if (!bad.length) console.log('최신');
  process.exitCode = bad.length ? 1 : 0;
}
