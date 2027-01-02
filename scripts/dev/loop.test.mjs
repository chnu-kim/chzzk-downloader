// push 전 검사(check)·통과 기록(proof)·로컬 도구(local-tools)·버전 올리기(bump)·운영 확인(prod-check)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HOOKS } from '../ci/gates.mjs';
import { fixPath, localToolDirs } from '../ci/local-tools.mjs';
import { cleanTree, proven, record, treeOf } from '../ci/proof.mjs';
import { gitEnv } from '../ci/test-git.mjs';
import { koreaToday, plan } from './bump.mjs';
import { needGb, pick, unseen } from './check.mjs';
import { files, hider, plain } from './prod-check.mjs';

const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dev-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
};

test('proof: 파일이 하나라도 다르면 통과 기록이 맞지 않는다', (t) => {
  const dir = temp(t);
  const git = (...a) => assert.equal(spawnSync('git', a, { cwd: dir, env: gitEnv(), encoding: 'utf8' }).status, 0);
  git('init', '-q', '-b', 'master');
  writeFileSync(join(dir, 'a'), '1');
  git('add', 'a');
  git('commit', '-qm', 'one');
  const tree = cleanTree(dir);
  assert.ok(tree);
  assert.equal(tree, treeOf(dir, 'HEAD'));
  record(dir, tree, ['worker']);
  record(dir, tree, ['rust', 'worker']);
  assert.deepEqual([...proven(dir, tree)], ['rust', 'worker']);
  writeFileSync(join(dir, 'b'), '새 파일');
  assert.equal(cleanTree(dir), null, '커밋 안 한 파일이 있으면 기록할 수 없다');
  git('add', 'b');
  git('commit', '-qm', 'two');
  assert.equal(proven(dir, treeOf(dir, 'HEAD')).size, 0);
  assert.equal(proven(dir, null).size, 0);
  writeFileSync(join(dir, '.git', 'chzzk-checked.json'), '깨진 글');
  assert.equal(proven(dir, tree).size, 0, '깨진 기록은 없는 것으로 본다');
});

test('local-tools: packageManager가 적은 pnpm만 고르고 다른 판은 쓰지 않는다', (t) => {
  const dir = temp(t);
  for (const d of ['pnpm-12.9.1/package', 'pnpm-12.30.1/package', 'typos/bin']) mkdirSync(join(dir, d), { recursive: true });
  assert.deepEqual(localToolDirs(dir, '12.30.1'), [join(dir, 'pnpm-12.30.1', 'package'), join(dir, 'typos', 'bin')]);
  assert.deepEqual(localToolDirs(dir, '13.0.0'), [join(dir, 'typos', 'bin')]);
  assert.deepEqual(localToolDirs(join(dir, '없음'), '12.30.1'), []);
});

test('local-tools: node를 앞에 두고 짝 안 맞는 따옴표가 든 칸을 뺀다', () => {
  assert.equal(fixPath('a;.?";b;"c d";n;;t', ['t', 'n'], ';'), 't;n;a;b;"c d"');
});

test('check: 늘 도는 검사에 바뀐 경로의 훅 검사를 더하고, 안 돌린 것을 알린다', () => {
  assert.deepEqual(pick(['docs/x.md']), ['scripts-test', 'scan', 'versions', 'typos']);
  for (const g of ['rust', 'deny', 'fuzz-lock', 'design-icons']) assert.ok(pick(['Cargo.lock']).includes(g), g);
  assert.ok(pick(['release/notes/1.2.3.md']).includes('worker'), '바뀐 점은 홈페이지 릴리스 노트의 원천이다');
  assert.equal(pick(['app/src/App.svelte'], ['e2e-web'])[0], 'e2e-web');
  assert.deepEqual(unseen(['app/src/App.svelte'], ['frontend', 'e2e-web']), ['design-shots']);
  assert.deepEqual(unseen(['scripts/dev/check.mjs'], []), []);
  assert.ok(needGb(['scan', 'rust']) > needGb(['scan']));
});

test('훅: 빠른 push에서도 가벼운 검사는 돈다', () => {
  assert.deepEqual(HOOKS['pre-push'].when.filter((w) => w.light).map((w) => w.gate), ['design-icons']);
});

test('bump: 버전 파일을 모두 바꾸고, 개수가 다르거나 낮은 버전이면 쓰지 않는다', () => {
  const lock = (n) => Array.from({ length: n }, (_, i) => `name = "${i ? `chzzk-${'abc'[i - 1]}` : 'xtask'}"\nversion = "1.2.3"\n`).join('\n');
  const src = {
    'Cargo.toml': 'version = "1.2.3"\n',
    'Cargo.lock': `${lock(4)}\nname = "serde"\nversion = "1.2.3"\n`,
    'fuzz/Cargo.lock': lock(1),
    'app/package.json': '{\n  "version": "1.2.3"\n}\n',
    'app/src-tauri/tauri.conf.json': '{\n  "version": "1.2.3"\n}\n',
    'release/note-dates.json': '{\n  "1.2.3": "2026-01-01"\n}\n',
  };
  const read = (over = {}) => (p) => ({ ...src, ...over })[p];
  const out = new Map(plan(read(), '1.2.4', ['고쳤어요'], '2026-01-02'));
  assert.equal(out.size, 7);
  assert.equal(out.get('Cargo.lock').match(/1\.2\.4/g).length, 4);
  assert.match(out.get('Cargo.lock'), /name = "serde"\nversion = "1\.2\.3"/);
  assert.deepEqual(JSON.parse(out.get('release/note-dates.json')), { '1.2.4': '2026-01-02', '1.2.3': '2026-01-01' });
  assert.equal(out.get('release/notes/1.2.4.md'), '- 고쳤어요\n');
  assert.throws(() => plan(read({ 'Cargo.lock': lock(3) }), '1.2.4', ['a'], 'd'), /Cargo\.lock/);
  assert.throws(() => plan(read(), '1.2.3', ['a'], 'd'), /높지 않다/);
  assert.throws(() => plan(read(), '1.1.9', ['a'], 'd'), /높지 않다/);
  assert.throws(() => plan(read(), '1.2.4', [], 'd'), /1~5개/);
  assert.equal(koreaToday(Date.UTC(2026, 0, 1, 15)), '2026-01-02');
});

test('prod-check: 그 버전의 설치 파일만 고르고 주소를 가린다', () => {
  const sum = 'a'.repeat(64);
  const html = `<a href="/releases/1.2.3/App_1.2.3.exe">받기</a><a href="/releases/1.2.3/App_1.2.3.exe">또</a><a href="/releases/1.2.2/App_1.2.2.exe">옛</a><code>${sum}</code>`;
  const r = files(html, '1.2.3');
  assert.deepEqual(r.links, ['/releases/1.2.3/App_1.2.3.exe']);
  assert.ok(r.sums.has(sum));
  assert.equal(plain('<li>&#39;가&#39; &amp; <b>나</b></li>'), "'가' & 나");
  assert.equal(hider('https://a.example.invalid')('https://a.example.invalid/x a.example.invalid'), '<운영>/x <운영>');
});
