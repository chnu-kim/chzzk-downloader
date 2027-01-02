// 같은 내용(git 트리)에서 이미 통과한 gate를 적어 두고, pre-push 훅이 그것만 다시 돌리지 않게 한다. 훅이 시험을 처음부터 되풀이해 느리니
// push 159번 중 143번을 CHZZK_HOOK_FAST=1로 건너뛰었고, 몇 초면 잡을 실패가 CI에서 나왔다(2027-01-02 회고).
// 기록은 이 PC의 git 폴더에만 있고 CI는 보지 않는다. 파일 하나만 달라도 트리가 달라져 기록이 맞지 않는다.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const KEEP = 20;
const git = (root, ...args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};
const file = (root) => join(git(root, 'rev-parse', '--absolute-git-dir') ?? root, 'chzzk-checked.json');

export const treeOf = (root, sha) => git(root, 'rev-parse', '--verify', '--quiet', `${sha}^{tree}`);

/** 작업 폴더가 HEAD와 똑같을 때만 그 트리. 커밋 안 한 파일이 하나라도 있으면 null(무엇을 시험했는지 말할 수 없다) */
export const cleanTree = (root) => (git(root, 'status', '--porcelain') === '' ? treeOf(root, 'HEAD') : null);

function load(root) {
  try {
    const v = JSON.parse(readFileSync(file(root), 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function proven(root, tree) {
  const gates = tree ? load(root)[tree] : null;
  return new Set(Array.isArray(gates) ? gates : []);
}

export function record(root, tree, gates) {
  const { [tree]: old = [], ...rest } = load(root);
  const next = [...Object.entries(rest), [tree, [...new Set([...old, ...gates])].sort()]].slice(-KEEP);
  writeFileSync(file(root), `${JSON.stringify(Object.fromEntries(next), null, 2)}\n`);
}
