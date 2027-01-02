#!/usr/bin/env node
// 버전 올리기를 한 번에 한다: 버전 파일 다섯, 바뀐 점, 배포 날짜(한국 시각), 홈페이지의 릴리스 노트.
//   node scripts/dev/bump.mjs <X.Y.Z> --note "바뀐 점 한 줄"... [--date YYYY-MM-DD]
// 바뀐 점은 사용자에게 보여 주고 답을 받은 문장만 넣는다.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCK = (v) => new RegExp(`(name = "(?:chzzk-[a-z]+|xtask)"\\r?\\nversion = ")${v}"`, 'g');
const esc = (v) => v.replaceAll('.', '\\.');

export function plan(read, next, notes, date) {
  if (!/^\d+\.\d+\.\d+$/.test(next)) throw new Error('버전은 X.Y.Z로 적는다');
  if (notes.length < 1 || notes.length > 5 || notes.some((n) => !n.trim() || /[\r\n]/.test(n))) throw new Error('--note는 한 줄씩 1~5개다');
  const now = /^version = "(\d+\.\d+\.\d+)"/m.exec(read('Cargo.toml'))?.[1];
  if (!now) throw new Error('Cargo.toml에서 지금 버전을 찾지 못했다');
  const num = (v) => v.split('.').map(Number);
  const [a, b] = [num(next), num(now)];
  const i = a.findIndex((x, k) => x !== b[k]);
  if (i < 0 || a[i] < b[i]) throw new Error(`${next}는 지금 버전 ${now}보다 높지 않다`);
  const dates = read('release/note-dates.json');
  if (dates.includes(`"${next}"`)) throw new Error(`release/note-dates.json에 ${next}가 이미 있다`);
  // 바꾼 개수가 다르면 하나도 쓰지 않는다
  const swap = (path, re, to, count) => {
    const text = read(path);
    const n = (text.match(re) ?? []).length;
    if (n !== count) throw new Error(`${path}: ${now} ${count}곳을 기대했는데 ${n}곳이다`);
    return [path, text.replace(re, to)];
  };
  const json = new RegExp(`^(  "version": ")${esc(now)}"`, 'gm');
  return [
    swap('Cargo.toml', new RegExp(`^version = "${esc(now)}"`, 'gm'), `version = "${next}"`, 1),
    swap('Cargo.lock', LOCK(esc(now)), `$1${next}"`, 4),
    swap('fuzz/Cargo.lock', LOCK(esc(now)), `$1${next}"`, 1),
    swap('app/package.json', json, `$1${next}"`, 1),
    swap('app/src-tauri/tauri.conf.json', json, `$1${next}"`, 1),
    ['release/note-dates.json', dates.replace(/^\{\r?\n/, `{\n  "${next}": "${date}",\n`)],
    [`release/notes/${next}.md`, `${notes.map((n) => `- ${n.trim()}`).join('\n')}\n`],
  ];
}

export const koreaToday = (now = Date.now()) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10);

function main(argv) {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const all = (n) => argv.flatMap((a, i) => (a === n ? [argv[i + 1] ?? ''] : []));
  const next = argv[0] ?? '';
  const out = plan((p) => readFileSync(join(root, p), 'utf8'), next, all('--note'), all('--date')[0] ?? koreaToday());
  if (existsSync(join(root, `release/notes/${next}.md`))) throw new Error(`release/notes/${next}.md가 이미 있다`);
  for (const [path, text] of out) writeFileSync(join(root, path), text);
  const r = spawnSync(process.execPath, ['scripts/design/worker-gen.mjs', '--write', 'docs'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) return r.status ?? 1;
  console.log(`커밋할 경로: ${[...out.map(([p]) => p), 'worker/src/http/docs.generated.ts'].join(' ')}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exitCode = 2;
  }
}
