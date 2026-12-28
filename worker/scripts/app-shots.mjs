// 웹 페이지용 앱 화면 그림 촬영(ADR-0040, docs/design/system/web.md §10). 한 번 돌리고 결과를 체크인한다(CI에서는 돌지 않는다:
// 글꼴·렌더러에 따라 바이트가 흔들린다). 그림은 Windows 화면이므로 Windows에서 찍는다(맑은 고딕·Segoe UI 글꼴).
//
// 실행(저장소 루트에서, app/·worker/ 의존성 설치 뒤):
//   node worker/scripts/app-shots.mjs [--chromium <chrome.exe 경로>]
// 하는 일:
//   1. app/dist를 만든다(vite build, 앱 코드는 바꾸지 않는다)
//   2. app/의 Playwright로 worker/scripts/app-shots.spec.ts를 돈다(설정 app-shots.config.mjs):
//      가짜 백엔드 합성 시나리오로 앱을 열어 그림마다 라이트·다크를 배율 2.5로 찍고 WebP로 worker/assets/에 쓴다.
//      확인용 PNG 원본은 target/app-shots/png/에 남는다(체크인하지 않는다)
//   3. worker-gen --write assets로 생성 모듈을 다시 만든다(크기·합계 예산 검사 포함)
// 찍은 뒤 target/app-shots/png/의 그림을 원본 크기로 열어 실제 채널·영상 이름·로컬 경로가 없는지 눈으로 확인하고,
// node scripts/ci/run.mjs scan을 돌린 뒤 커밋한다.
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = join(ROOT, 'app');
const ASSETS = join(ROOT, 'worker', 'assets');

const args = process.argv.slice(2);
const env = { ...process.env };
const i = args.indexOf('--chromium');
if (i >= 0) {
  if (!args[i + 1]) {
    console.error('사용법: node worker/scripts/app-shots.mjs [--chromium <chrome 실행 파일>]');
    process.exit(2);
  }
  env.APP_SHOTS_CHROMIUM = args[i + 1];
}

function run(label, cmd, cmdArgs, cwd) {
  console.log(`app-shots: ${label}`);
  const r = spawnSync(cmd, cmdArgs, { cwd, env, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`app-shots: ${label} 실패(${r.status ?? r.signal})`);
    process.exit(1);
  }
}

run('앱 dist 만들기', process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'], APP);
run('촬영', process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '-c', '../worker/scripts/app-shots.config.mjs', 'app-shots.spec'], APP);
run('생성 모듈', process.execPath, ['scripts/design/worker-gen.mjs', '--write', 'assets'], ROOT);

let total = 0;
for (const f of readdirSync(ASSETS).filter((n) => n.startsWith('shot-') && n.endsWith('.webp')).sort()) {
  const n = statSync(join(ASSETS, f)).size;
  total += n;
  console.log(`  ${f}  ${(n / 1024).toFixed(1)} KiB`);
}
console.log(`app-shots: 그림 합계 ${(total / 1024).toFixed(1)} KiB(예산 1300 KiB)`);
