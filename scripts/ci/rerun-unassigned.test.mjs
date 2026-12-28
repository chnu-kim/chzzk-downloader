import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { OBSERVED_JOBS, ROOT } from './gates.mjs';
import { decide, DERIVED, MAX_ATTEMPTS, neverStarted, OBSERVED, skipRun, sweep } from './rerun-unassigned.mjs';

const NOW = Date.parse('2026-01-01T06:00:00Z');
const run = (o = {}) => ({ id: 10, workflow: 'ci.yml', event: 'pull_request', branch: 'a', status: 'completed', conclusion: 'failure', attempt: 1, created_at: '2026-01-01T05:00:00Z', ...o });
const job = (name, conclusion, o = {}) => ({ id: 1, name, conclusion, runner_id: 7, steps: 5, unassigned: false, ...o });
const lost = (name) => job(name, 'cancelled', { runner_id: 0, steps: 0, unassigned: true });

test('배정받지 못한 작업과 그 뒤를 옮기는 작업만 나쁘면 다시 돌린다', () => {
  assert.equal(decide([job('lint', 'success'), lost('macos'), job('ci-ok', 'failure'), job('design-shots', 'failure')]).rerun, true);
});

test('진짜 실패가 하나라도 있으면 그대로 둔다', () => {
  for (const c of ['failure', 'cancelled', 'timed_out']) assert.equal(decide([lost('macos'), job('worker', c)]).rerun, false, c);
});

test('배정받지 못한 작업이 없으면 그대로 둔다', () => {
  assert.equal(decide([job('ci-ok', 'failure'), job('worker', 'cancelled', { runner_id: 0, steps: 0 })]).rerun, false);
});

test('단계를 하나라도 돌았거나 러너를 받았으면 배정 실패가 아니다', () => {
  assert.equal(neverStarted(lost('macos')), true);
  assert.equal(neverStarted({ ...lost('macos'), steps: 1 }), false);
  assert.equal(neverStarted({ ...lost('macos'), runner_id: 7 }), false);
  assert.equal(neverStarted({ ...lost('macos'), conclusion: 'failure' }), false);
});

test('볼 필요가 없는 실행: 도는 중, 성공, 오래됨, 횟수 초과, 더 새 실행', () => {
  assert.equal(skipRun(run(), [run()], NOW), null);
  for (const o of [{ status: 'in_progress' }, { conclusion: 'success' }, { created_at: '2025-12-31T20:00:00Z' }, { attempt: MAX_ATTEMPTS }]) assert.ok(skipRun(run(o), [], NOW), JSON.stringify(o));
  assert.ok(skipRun(run(), [run({ id: 11 })], NOW));
  assert.equal(skipRun(run(), [run({ id: 11, branch: 'b' }), run({ id: 12, event: 'push' })], NOW), null);
});

test('릴리스는 태그 이름이 달라도 더 새 태그가 나갔으면 다시 돌리지 않는다', () => {
  const r = run({ workflow: 'release.yml', event: 'push', branch: 'v1.0.0' });
  assert.ok(skipRun(r, [{ ...r, id: 11, branch: 'v1.0.1' }], NOW));
});

function fakeGh(message) {
  const posts = [];
  const gh = (args) => {
    if (args.includes('POST')) return posts.push(args.at(-1)), '';
    const url = args[1];
    if (url.includes('/workflows/ci.yml/')) return JSON.stringify([run()]);
    if (url.includes('/workflows/')) return '[]';
    if (url.includes('/annotations')) return JSON.stringify([message]);
    return JSON.stringify([job('lint', 'success'), { id: 2, name: 'macos', conclusion: 'cancelled', runner_id: 0, steps: 0 }]);
  };
  return { gh, posts };
}
const quiet = () => {};

test('알림 글이 배정 실패일 때만 다시 돌리고, --dry는 쓰지 않는다', () => {
  const lostRun = fakeGh('The job was not acquired by Runner of type hosted even after multiple attempts');
  sweep({ repo: 'o/r', gh: lostRun.gh, now: NOW, log: quiet });
  assert.deepEqual(lostRun.posts, ['repos/o/r/actions/runs/10/rerun-failed-jobs']);

  const pushed = fakeGh('Canceling since a higher priority waiting request exists');
  sweep({ repo: 'o/r', gh: pushed.gh, now: NOW, log: quiet });
  assert.deepEqual(pushed.posts, []);

  const dry = fakeGh('The job was not acquired by Runner of type hosted');
  assert.deepEqual(sweep({ repo: 'o/r', gh: dry.gh, now: NOW, dry: true, log: quiet }), [10]);
  assert.deepEqual(dry.posts, []);
});

test('이름 표가 워크플로의 표시 이름과 맞는다', () => {
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8').replace(/\r\n/g, '\n');
  const release = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8').replace(/\r\n/g, '\n');
  const nameOf = (text, id) => {
    const at = text.indexOf(`\n  ${id}:\n`);
    return at < 0 ? undefined : /\n    name: (.+)/.exec(text.slice(at))?.[1].replace(/^"|"$/g, '');
  };
  assert.deepEqual(new Set(OBSERVED), new Set(Object.keys(OBSERVED_JOBS).map((id) => nameOf(ci, id).replace('${{ matrix.os }}', 'macos-latest'))));
  assert.deepEqual(new Set(DERIVED), new Set([nameOf(ci, 'ci-ok'), nameOf(ci, 'report'), nameOf(release, 'report')]));
});
