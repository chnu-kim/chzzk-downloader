#!/usr/bin/env node
// 러너를 배정받지 못해 취소된 작업만 다시 돌린다(docs/design/cicd.md 구현 중 변경 142, rerun-unassigned.yml).
//
//   node scripts/ci/rerun-unassigned.mjs [--dry]   # GITHUB_REPOSITORY, GH_TOKEN(actions: write, checks: read)
//
// GitHub의 Apple 칩 맥 러너가 모자라면 작업이 15분쯤 기다리다 한 단계도 돌지 못하고 취소된다. 검사가 실패한 것이 아니므로 다시 돌린다.
// 진짜 실패가 하나라도 있으면 손대지 않는다: 다시 돌려 녹색을 만드는 도구가 아니다.
// 끝난 실행에 반응하는 workflow_run 트리거는 이 저장소에서 금지라(pin-check trigger) 예약으로 훑는다.

import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const WORKFLOWS = ['ci.yml', 'release.yml'];
export const MAX_ATTEMPTS = 5;
export const MAX_AGE_HOURS = 6;
export const NOT_ACQUIRED = /not acquired by Runner/;
// 앞 작업의 결과를 옮기기만 하는 작업(표시 이름): 이것만 실패한 것은 진짜 실패가 아니다
export const DERIVED = ['ci-ok', 'report', 'release report'];
// ci-ok 밖에서 관찰 중인 작업(gates.mjs OBSERVED_JOBS)의 표시 이름. 실패해도 병합을 막지 않으므로 다시 돌리는 것도 막지 않는다
export const OBSERVED = ['e2e-web', 'e2e-native (linux)', 'e2e-native (windows)', 'worker-e2e', 'design-shots', 'design-worker', 'macos', 'bundle (macos-latest)'];

const BAD = new Set(['failure', 'cancelled', 'timed_out', 'startup_failure', 'action_required']);
/** 한 단계도 돌지 못하고 취소됐다. 새 push가 밀어낸 것과는 알림 글로만 가른다 */
export const neverStarted = (job) => job.conclusion === 'cancelled' && !job.runner_id && job.steps === 0;

/** 같은 흐름의 더 새 실행이 있는가. 릴리스는 태그마다 브랜치 이름이 다르므로 이벤트만 견준다 */
export function superseded(run, runs) {
  return runs.some((r) => r.id > run.id && r.event === run.event && (run.workflow === 'release.yml' || r.branch === run.branch));
}

/** 실행을 볼 필요가 있는가 → 건너뛰는 이유 | null */
export function skipRun(run, runs, now) {
  if (run.status !== 'completed') return '아직 돈다';
  if (run.conclusion === 'success') return '성공';
  if (now - Date.parse(run.created_at) > MAX_AGE_HOURS * 3600_000) return '오래됨';
  if (run.attempt >= MAX_ATTEMPTS) return `이미 ${run.attempt}번 돌았다`;
  if (superseded(run, runs)) return '더 새 실행이 있다';
  return null;
}

/** 마지막 시도의 작업들 → 다시 돌릴까. job.unassigned는 알림 글까지 확인한 값이다 */
export function decide(jobs) {
  const bad = jobs.filter((j) => BAD.has(j.conclusion));
  const unassigned = bad.filter((j) => j.unassigned);
  const real = bad.filter((j) => !j.unassigned && !DERIVED.includes(j.name) && !OBSERVED.includes(j.name));
  if (unassigned.length === 0) return { rerun: false, why: '배정받지 못한 작업이 없다' };
  if (real.length > 0) return { rerun: false, why: `진짜 실패가 있다: ${real.map((j) => j.name).join(', ')}` };
  return { rerun: true, why: `배정받지 못함: ${unassigned.map((j) => j.name).join(', ')}` };
}

function realGh(args) {
  const r = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 4).join(' ')}: exit ${r.status} ${(r.stderr ?? '').trim().slice(0, 300)}`);
  return r.stdout;
}

const RUNS_JQ = '[.workflow_runs[] | {id, event, branch: .head_branch, status, conclusion, attempt: .run_attempt, created_at}]';
const JOBS_JQ = '[.jobs[] | {id, name, conclusion, runner_id, steps: (.steps | length)}]';

export function sweep({ repo, gh = realGh, now = Date.now(), dry = false, log = console.log }) {
  const json = (...args) => JSON.parse(gh(['api', ...args]) || 'null');
  const rerun = [];
  for (const workflow of WORKFLOWS) {
    const runs = json(`repos/${repo}/actions/workflows/${workflow}/runs?per_page=50`, '--jq', RUNS_JQ).map((r) => ({ ...r, workflow }));
    for (const run of runs) {
      if (skipRun(run, runs, now)) continue;
      const jobs = json(`repos/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`, '--jq', JOBS_JQ).map((job) => ({
        ...job,
        unassigned: neverStarted(job) && json(`repos/${repo}/check-runs/${job.id}/annotations`, '--jq', '[.[].message]').some((m) => NOT_ACQUIRED.test(m)),
      }));
      const d = decide(jobs);
      log(`${workflow} ${run.id} (${run.attempt}번째): ${d.rerun ? (dry ? '다시 돌릴 것' : '다시 돌린다') : '그대로 둔다'}. ${d.why}`);
      if (!d.rerun) continue;
      if (!dry) gh(['api', '-X', 'POST', `repos/${repo}/actions/runs/${run.id}/rerun-failed-jobs`]);
      rerun.push(run.id);
    }
  }
  log(`다시 돌린 실행 ${dry ? 0 : rerun.length}개${dry ? `(시험 실행, 대상 ${rerun.length}개)` : ''}`);
  return rerun;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = process.env.GITHUB_REPOSITORY ?? '';
  const args = process.argv.slice(2);
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo) || args.some((a) => a !== '--dry')) {
    console.error('쓰기: GITHUB_REPOSITORY=<o/r> node scripts/ci/rerun-unassigned.mjs [--dry]');
    process.exit(2);
  }
  sweep({ repo, dry: args.includes('--dry') });
}
