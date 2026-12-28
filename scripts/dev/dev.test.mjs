import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gitEnv } from '../ci/test-git.mjs';
import { message, parse } from './commit.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const SKILLS = fileURLToPath(new URL('../../.claude/skills/', import.meta.url));

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dev-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const env = gitEnv();
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: dir, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const put = (name, text) => writeFileSync(join(dir, name), text);
  const run = (script, ...a) => spawnSync(process.execPath, [join(HERE, script), ...a], { cwd: dir, env, encoding: 'utf8' });
  git('init', '-q', '-b', 'master');
  put('CLAUDE.md', '규칙 1\n');
  git('add', 'CLAUDE.md');
  git('commit', '-qm', 'one');
  git('update-ref', 'refs/remotes/origin/master', 'HEAD');
  return { git, put, run };
}

test('fresh: 규칙 문서가 옛 판이거나 커밋이 뒤처지면 실패한다', (t) => {
  const { git, put, run } = repo(t);
  assert.equal(run('fresh.mjs').status, 0);
  put('CLAUDE.md', '규칙 2\n');
  git('commit', '-qam', 'two');
  git('update-ref', 'refs/remotes/origin/master', 'HEAD');
  git('checkout', '-q', '--detach', 'HEAD~1');
  const r = run('fresh.mjs');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /CLAUDE\.md/);
  assert.match(r.stderr, /1개 뒤처졌다/);
});

test('commit: 적은 경로만 BOM 없이 커밋하고 master에는 하지 않는다', (t) => {
  const { git, put, run } = repo(t);
  put('a.txt', 'a');
  put('b.txt', 'b');
  assert.equal(run('commit.mjs', '--title', 'test: 가', '--', 'a.txt').status, 2);
  git('switch', '-qc', 'work');
  git('add', 'b.txt');
  const r = run('commit.mjs', '--title', 'test: 가', '--body', '- 나', '--trailer', 'X: y', '--', 'a.txt');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(git('show', '--name-only', '--format=', 'HEAD'), 'a.txt');
  assert.equal(git('log', '-1', '--format=%B'), 'test: 가\n\n- 나\n\nX: y');
  assert.match(git('status', '--short'), /^A {2}b\.txt$/m);
});

test('commit: 전부 담기와 빠진 값은 받지 않는다', () => {
  assert.throws(() => parse(['--title', 'x', '--', '.']), /하나씩/);
  assert.throws(() => parse(['--title', 'x']), /-- 뒤에/);
  assert.throws(() => parse(['--no-verify', 'x', '--title', 'x', '--', 'a']), /모르는 옵션/);
  assert.equal(message(parse(['--title', 'x', '--', 'a'])), 'x\n');
});

test('스킬이 가리키는 스크립트가 있고 이름이 폴더와 같다', () => {
  for (const name of readdirSync(SKILLS)) {
    const text = readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8');
    assert.match(text, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---\\n`));
    for (const [, file] of text.matchAll(/scripts\/dev\/([\w.-]+\.(?:mjs|sh))/g)) readFileSync(join(HERE, file));
  }
});
