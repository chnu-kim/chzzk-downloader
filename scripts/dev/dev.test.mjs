import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gitEnv } from '../ci/test-git.mjs';
import { message, parse } from './commit.mjs';
import { ASPECTS, checkAspects, checkTable, draftProblems, KINDS } from './table.mjs';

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

test('fresh: 만들다 둔 브랜치와 커밋 전의 변경을 알리고, 그것만으로는 실패하지 않는다', (t) => {
  const { git, put, run } = repo(t);
  git('switch', '-qc', 'feat/half');
  put('a.txt', 'a');
  git('add', 'a.txt');
  git('commit', '-qm', 'half');
  put('b.txt', 'b');
  const r = run('fresh.mjs');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /브랜치 feat\/half: 이 PC에만 있는 커밋 \d+개/);
  assert.match(r.stdout, /커밋하지 않은 파일 1개/);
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

const table = (kind, ...rows) => [KINDS[kind].columns, KINDS[kind].columns.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

test('table: 빈칸, 출처 없는 근거, 추론뿐인 조사를 거른다', () => {
  const ok = ['버튼 자리', '가', '나', '공식 지침', 'https://example.com/a', '맞다', '없음(지침 두 곳을 봄)'];
  const guess = ok.with(3, '내 추론');
  assert.deepEqual(checkTable('research', table('research', ok, guess)), []);
  assert.match(checkTable('research', table('research', ok.with(2, '')))[0], /'그렇게 한 이유'가 비었다/);
  assert.match(checkTable('research', table('research', ok.with(4, '어느 글')))[0], /출처/);
  assert.match(checkTable('research', table('research', guess))[0], /절반/);
  assert.match(checkTable('research', '글만 있다')[0], /표가 없다/);
});

test('table: 통째로 빠진 측면을 잡고, 조사하지 않은 것은 밝힐 목록으로 돌려준다', () => {
  const found = table('research', ['묶음의 순서', '가', '나', '공식 지침', 'https://example.com/a', '맞다', '없음']);
  const aspects = (list) => ['| 측면 | 이 화면에서 정하는 것 | 조사한 줄 |', '|---|---|---|', ...list.map((r) => `| ${r.join(' | ')} |`)].join('\n');
  const all = ASPECTS.map((a) => [a, '무엇', '묶음의 순서']);
  const doc = (list) => `${found}\n\n${aspects(list)}`;
  assert.deepEqual(checkAspects(doc(all)), { bad: [], told: [] });
  assert.match(checkAspects(found).bad[0], /측면 표가 없다/);
  assert.match(checkAspects(doc(all.filter(([a]) => a !== '순서'))).bad[0], /'순서'/);
  assert.match(checkAspects(doc(all.with(1, ['순서', '무엇', '없는 줄']))).bad[0], /'없는 줄'/);
  assert.match(checkAspects(doc(all.with(1, ['순서', '무엇', '조사 안 함:']))).bad[0], /조사 표에/);
  const told = checkAspects(doc(all.with(1, ['순서', '옛 차례 그대로', '조사 안 함: 물려받음'])));
  assert.deepEqual(told.bad, []);
  assert.match(told.told[0], /순서: 옛 차례 그대로/);
  // 화면을 덧그리는 장면은 조사 없이 찍지 않는다
  assert.deepEqual(draftProblems('await p.click()', null).bad, []);
  assert.match(draftProblems("document.createElement('style')", null).bad[0], /research/);
  assert.match(draftProblems("document.createElement('style')", found).bad[0], /측면 표/);
  assert.deepEqual(draftProblems("document.createElement('style')", doc(all)).bad, []);
});

test('table: 직접 확인했다는 말에는 증거가 있어야 한다', () => {
  assert.deepEqual(checkTable('done', table('done', ['목록 보기', '직접 확인', '앱에서 염', '`target/a.png`'], ['되돌리기', '확인 못 함', '없음', '없음'])), []);
  assert.match(checkTable('done', table('done', ['목록 보기', '직접 확인', '앱에서 염', '봤음']))[0], /증거/);
  assert.match(checkTable('done', table('done', ['목록 보기', '완료', '앱에서 염', '봤음']))[0], /상태/);
});

test('leftover: 커밋하지 않은 파일과 이 PC에만 있는 커밋을 찾는다', (t) => {
  const { git, put, run } = repo(t);
  assert.equal(run('leftover.mjs').status, 0);
  git('switch', '-qc', 'work');
  put('a.txt', 'a');
  git('add', 'a.txt');
  git('commit', '-qm', 'a');
  put('b.txt', 'b');
  const r = run('leftover.mjs');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /커밋하지 않은 파일 1개/);
  assert.match(r.stdout, /브랜치 work: 이 PC에만 있는 커밋 1개/);
});

test('스킬이 가리키는 스크립트가 있고 이름이 폴더와 같다', () => {
  for (const name of readdirSync(SKILLS)) {
    const text = readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8');
    assert.match(text, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\n---\\n`));
    for (const [, file] of text.matchAll(/scripts\/dev\/([\w.-]+\.(?:mjs|sh))/g)) readFileSync(join(HERE, file));
  }
});

test('ci-wait: 실패한 까닭만 뽑고 같은 줄은 한 번만 적는다', async () => {
  const { reasons } = await import('./ci-wait.mjs');
  const at = '2026-01-01T00:00:00.0000000Z ';
  const log = [
    '✔ 통과한 시험 (1.2ms)', '✖ 떨어진 시험 (12.3ms)', '✖ failing tests:', '✖ 떨어진 시험 (12.3ms)', '\x1b[31m FAIL \x1b[39m src/a.test.ts > 가',
    '  1) [chromium] › e2e/a.spec.ts:3:1 › 나 ─────', 'test core::b ... FAILED', '##[error][worker] 실패(exit 1): 다', '##[error]Process completed with exit code 1.',
  ].map((l) => at + l).join('\n');
  assert.deepEqual(reasons(log), ['떨어진 시험', 'src/a.test.ts > 가', '[chromium] › e2e/a.spec.ts:3:1 › 나', 'core::b', '[worker] 실패(exit 1): 다']);
  assert.deepEqual(reasons(log, 2).at(-1), '그 밖에 3개');
});

test('ci-wait: 맥만 남으면 끝난 것으로 보고, 진짜 실패와 밀려난 실행을 가른다', async () => {
  const { judge } = await import('./ci-wait.mjs');
  const j = (name, conclusion, status = conclusion ? 'completed' : 'queued') => ({ name, status, conclusion: conclusion ?? null });
  const going = { status: 'in_progress' };
  const ended = { status: 'completed' };
  const mac = judge(going, [j('lint', 'success'), j('ci-ok', 'success'), j('macos')]);
  assert.deepEqual([mac.done, mac.code], [true, 0]);
  assert.match(mac.lines.join(), /맥 +macos: queued/);
  // ci-ok가 아직이거나 관찰 작업이 돌면 기다린다
  assert.equal(judge(going, [j('lint', 'success'), j('macos')]).done, false);
  assert.equal(judge(going, [j('ci-ok', 'success'), j('e2e-web')]).done, false);
  assert.equal(judge(ended, [j('ci-ok', 'success'), j('design-shots', 'failure')]).code, 1);
  assert.equal(judge(ended, [j('ci-ok', 'failure'), j('rust (ubuntu-24.04)', 'cancelled'), j('e2e-web', 'cancelled')]).code, 2);
});
