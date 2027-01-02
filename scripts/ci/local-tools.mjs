// 로컬에서 gate가 쓸 도구를 스스로 찾는다(CI는 쓰지 않는다). 부르는 쪽이 PATH를 챙기게 했더니 7일 동안 명령 1,110개에 손으로 붙였고,
// 빠뜨리면 전역의 옛 pnpm이 없는 패키지를 받으려다 실패했다(2027-01-02 회고).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

/** 원래 저장소의 work/tools(로컬 전용)에서 PATH 앞에 둘 폴더. pnpm은 packageManager가 적은 판만 쓴다 */
export function localToolDirs(toolsRoot, pnpmVersion) {
  const out = [];
  const pnpm = join(toolsRoot, `pnpm-${pnpmVersion}`, 'package');
  if (pnpmVersion && existsSync(pnpm)) out.push(pnpm);
  if (existsSync(toolsRoot)) {
    for (const d of readdirSync(toolsRoot).sort()) {
      const bin = join(toolsRoot, d, 'bin');
      if (existsSync(bin)) out.push(bin);
    }
  }
  return out;
}

/** env의 PATH 앞에 로컬 도구를, 뒤에 지금 node의 폴더를 둔다(절대 경로로 부른 node는 PATH에 없을 수 있다) */
export function useLocalTools(root, env = process.env) {
  const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' });
  let version = null;
  try {
    version = /^pnpm@(\d+\.\d+\.\d+)/.exec(JSON.parse(readFileSync(join(root, 'app/package.json'), 'utf8')).packageManager)?.[1] ?? null;
  } catch {
    // app이 없는 사본(selftest)
  }
  const dirs = git.status === 0 ? localToolDirs(join(dirname(git.stdout.trim()), 'work', 'tools'), version) : [];
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  const now = (env[key] ?? '').split(delimiter);
  const nodeDir = dirname(process.execPath);
  env[key] = [...dirs.filter((d) => !now.includes(d)), ...now, ...(now.includes(nodeDir) ? [] : [nodeDir])].filter(Boolean).join(delimiter);
  return dirs;
}
