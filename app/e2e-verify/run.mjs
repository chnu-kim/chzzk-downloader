// 검증 하네스 진입점(app/에서): node e2e-verify/run.mjs --out-root <저장소 밖 폴더> [-- <playwright 인자>]
//   요약만 다시: node e2e-verify/run.mjs --summarize <run 폴더>
// 1) run-<시각> 폴더를 만들고 VERIFY_OUT으로 넘겨 Playwright를 돌린다(selftest + conditions.ts 조건 전부)
// 2) raw/*.json을 모아 results.json(발견 전부)·summary.json·summary.md(점검 × 조건 실패 수, 장면별 실패)를 쓴다
// 종료 코드: Playwright의 것(허용 목록 밖 발견이 하나라도 있으면 1)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const dash = argv.indexOf('--');
const own = dash < 0 ? argv : argv.slice(0, dash);
const pw = dash < 0 ? [] : argv.slice(dash + 1);
const opt = (k) => {
  const i = own.indexOf(k);
  return i < 0 ? null : own[i + 1];
};

export function summarize(out) {
  const rawDir = join(out, 'raw');
  const rows = existsSync(rawDir) ? readdirSync(rawDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(rawDir, f), 'utf8'))) : [];
  const results = rows.flatMap((r) => r.findings.map((f) => ({ scene: r.scene, condition: r.condition, ...f })));
  writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 1));
  const fails = results.filter((f) => !f.allowed);
  const by = (key) => fails.reduce((m, f) => ((m[key(f)] = (m[key(f)] ?? 0) + 1), m), {});
  const conds = [...new Set(rows.map((r) => r.condition))].sort();
  const checks = [...new Set(results.map((f) => f.check))].sort();
  const cell = by((f) => `${f.check}|${f.condition}`);
  const summary = {
    tests: rows.length,
    testsFailed: rows.filter((r) => r.failures > 0).length,
    findings: results.length,
    failures: fails.length,
    allowed: results.length - fails.length,
    notReady: rows.filter((r) => !r.driven).map((r) => `${r.condition}__${r.scene}`),
    byCheck: by((f) => f.check),
    byCheckKind: by((f) => `${f.check}/${f.kind}`),
    byCondition: by((f) => f.condition),
    byScene: by((f) => f.scene),
  };
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  const md = [
    `# 검증 하네스 실행 요약`,
    '',
    `- 테스트(조건 × 장면) ${summary.tests}, 실패한 테스트 ${summary.testsFailed}, 발견 ${summary.findings}(허용 ${summary.allowed}, 실패 ${summary.failures})`,
    `- 장면 준비 실패: ${summary.notReady.length ? summary.notReady.join(', ') : '없음'}`,
    '',
    '## 점검 × 조건(실패 수)',
    '',
    `| 점검 | ${conds.join(' | ')} |`,
    `|---|${conds.map(() => '---:').join('|')}|`,
    ...checks.map((c) => `| ${c} | ${conds.map((d) => cell[`${c}|${d}`] ?? 0).join(' | ')} |`),
    '',
    '## 점검/종류',
    '',
    ...Object.entries(summary.byCheckKind).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v}`),
    '',
    '## 장면별(실패 수)',
    '',
    ...Object.entries(summary.byScene).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v}`),
    '',
  ].join('\n');
  writeFileSync(join(out, 'summary.md'), md);
  return summary;
}

const only = opt('--summarize');
if (only) {
  console.log(JSON.stringify(summarize(resolve(only)), null, 1));
  process.exit(0);
}
// 출력 폴더는 꼭 받는다. 저장소 안이면 git이 무시하는 경로만 허용한다(결과·PNG가 커밋 대상에 섞이지 않게)
const outRoot = opt('--out-root');
if (!outRoot) {
  console.error('--out-root <저장소 밖 폴더>가 필요하다');
  process.exit(2);
}
const root = resolve(outRoot);
const repo = resolve(here, '../..');
const rel = relative(repo, root);
if (!rel.startsWith('..') && !isAbsolute(rel)) {
  const ig = spawnSync('git', ['check-ignore', '-q', root], { cwd: repo });
  if (ig.status !== 0) {
    console.error(`--out-root가 저장소 안의 추적될 수 있는 경로다: ${root}`);
    process.exit(2);
  }
}
// 로컬 시각(YYYYMMDD-HHMMSS)
const d = new Date();
const p2 = (n) => String(n).padStart(2, '0');
const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
const out = join(root, `run-${stamp}`);
mkdirSync(out, { recursive: true });
console.log(`출력: ${out}`);
const r = spawnSync(process.execPath, [join(here, '../node_modules/@playwright/test/cli.js'), 'test', '-c', join(here, 'verify.config.ts'), ...pw], {
  cwd: join(here, '..'),
  stdio: 'inherit',
  env: { ...process.env, VERIFY_OUT: out },
});
const s = summarize(out);
console.log(`테스트 ${s.tests} · 실패 테스트 ${s.testsFailed} · 실패 발견 ${s.failures}(허용 ${s.allowed}) → ${join(out, 'summary.md')}`);
process.exit(r.status ?? 1);
