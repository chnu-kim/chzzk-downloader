#!/usr/bin/env node
// GitHub 실행이 끝날 때까지 기다렸다가 작업별 결과를 적는다. 손으로 짠 대기 명령이 작업 이름을 틀리거나 옛 커밋의 실행을 보곤 했다.
//   node scripts/dev/ci-wait.mjs <실행 id | 커밋 sha> [--workflow ci.yml] [--minutes 90] [--interval 30]
// 종료 코드: 0 막는 실패 없음(맥처럼 병합을 막지 않는 작업은 기다리지 않고 따로 적는다), 1 실패, 2 사용법·시간 초과·새 커밋이 밀어냄
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 러너 배정을 오래 기다릴 수 있고 병합·Windows·Linux 배포를 막지 않는 맥 작업(cicd.md 구현 중 변경 143)
const SIDE = /^(macos|bundle \(macos-latest\)|release build \(macos-latest\)|release (stage|sign-publish|verify|prune) \(mac\))$/;
// 앞 작업의 결과를 옮기거나 맥까지 기다리는 작업
const DERIVED = /^(report|release report)$/;
const GOOD = ['success', 'skipped'];

/** 실행과 마지막 시도의 작업들 → { done, code, lines } */
export function judge(run, jobs, { waitAll = false } = {}) {
  const side = (j) => !waitAll && SIDE.test(j.name);
  const main = jobs.filter((j) => !side(j) && !DERIVED.test(j.name));
  const text = (j) => `${j.name}: ${j.status === 'completed' ? j.conclusion : j.status}`;
  const bad = main.filter((j) => j.status === 'completed' && !GOOD.includes(j.conclusion));
  const open = main.filter((j) => j.status !== 'completed');
  // 뒤 작업은 앞 작업이 끝나야 목록에 나온다: 실행이 도는데 맥만 남았는지는 ci-ok나 deploy-worker가 끝난 것으로 안다
  const last = jobs.some((j) => ['ci-ok', 'release deploy-worker'].includes(j.name) && j.status === 'completed');
  const done = run.status === 'completed' || (last && open.length === 0);
  const lines = [...bad.map((j) => `실패  ${text(j)}`), ...jobs.filter((j) => side(j) && j.conclusion !== 'success').map((j) => `맥    ${text(j)}`), ...(done ? [] : open.map((j) => `도는 중  ${text(j)}`))];
  // 새 push가 밀어낸 실행은 실패가 아니다: 작업 대부분이 취소되고 진짜 실패는 ci-ok뿐이다
  const pushed = done && bad.length > 1 && bad.every((j) => j.conclusion === 'cancelled' || j.name === 'ci-ok');
  if (pushed) return { done, code: 2, lines: ['여러 작업이 취소됐다: 새 커밋이 밀어냈는지 본다', ...lines] };
  return { done, code: bad.length ? 1 : 0, lines };
}

/** 실패한 작업의 로그에서 까닭만 뽑는다: 떨어진 시험 이름, 실패한 gate, 오류 줄 */
export function reasons(log, max = 8) {
  const out = new Set();
  for (const raw of log.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/)) {
    const line = raw.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, '').trim();
    const m = /^(?:✖ (?!failing tests)(.+?)(?: \([\d.]+ms\))?|(?:FAIL|×)\s+(.+)|\d+\) (\[\w+\] › .+?)[ ─]*|test (\S+) \.\.\. FAILED|##\[error\](?!Process completed)(.+))$/.exec(line);
    const text = m?.slice(1).find(Boolean);
    if (text) out.add(text.length > 160 ? `${text.slice(0, 160)}…` : text);
  }
  const all = [...out];
  return all.length > max ? [...all.slice(0, max), `그 밖에 ${all.length - max}개`] : all;
}

function logOf(id) {
  const r = spawnSync('gh', ['api', '--allow-escape-sequences', `repos/{owner}/{repo}/actions/jobs/${id}/logs`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return r.status === 0 ? r.stdout : '';
}

function gh(args) {
  const r = spawnSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) return null; // 502 같은 일시 오류는 다음 바퀴에 다시 읽는다
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

async function main(argv) {
  const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
  const target = argv[0];
  if (!/^\d{6,}$|^[0-9a-f]{40}$/.test(target ?? '')) {
    console.error('쓰기: node scripts/dev/ci-wait.mjs <실행 id | 커밋 sha(40자)> [--workflow ci.yml] [--minutes 90] [--interval 30]');
    return 2;
  }
  const end = Date.now() + Number(opt('--minutes', 90)) * 60_000;
  const nap = () => new Promise((r) => setTimeout(r, Number(opt('--interval', 30)) * 1000));
  const base = 'repos/{owner}/{repo}/actions';
  let id = /^\d+$/.test(target) && target.length < 40 ? target : null;
  let last = null;
  while (Date.now() < end) {
    id ??= gh([`${base}/workflows/${opt('--workflow', 'ci.yml')}/runs?head_sha=${target}&per_page=1`])?.workflow_runs?.[0]?.id ?? null;
    const run = id && gh([`${base}/runs/${id}`]);
    const jobs = run && gh([`${base}/runs/${id}/jobs?filter=latest&per_page=100`])?.jobs;
    if (jobs?.length) {
      last = judge(run, jobs);
      if (last.done) {
        console.log([`실행 ${id} ${run.head_sha.slice(0, 8)} ${run.run_attempt}번째: ${['막는 실패 없음', '실패', '확인 필요'][last.code]}`, ...last.lines].join('\n'));
        for (const j of jobs.filter((x) => x.conclusion === 'failure' && x.name !== 'ci-ok' && !DERIVED.test(x.name))) {
          console.log([`\n${j.name}`, ...reasons(logOf(j.id)).map((l) => `  ${l}`)].join('\n'));
        }
        return last.code;
      }
    }
    await nap();
  }
  console.log([`시간 초과(실행 ${id ?? '못 찾음'})`, ...(last?.lines ?? [])].join('\n'));
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
