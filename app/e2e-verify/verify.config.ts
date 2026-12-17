// 검증 루프(UI 개편 8단계)의 자동 점검 하네스. 장면(e2e/screens-data.ts SCREENS) × 조건(conditions.ts) 행렬에서
// DOM 단언으로 결함을 잡는다. 판정은 결과 JSON(VERIFY_OUT)과 종료 코드. 진입점은 run.mjs(출력 폴더·요약까지).
// 실행(app/에서): node e2e-verify/run.mjs --out-root <저장소 밖 폴더> [-- <playwright 인자>]
// dist는 먼저 만든다(CHZZK_GALLERY=1 pnpm build: 갤러리 장면이 gallery.html을 연다). 프로젝트 selftest는 합성 HTML에
// 일부러 넣은 결함을 점검이 잡는지 본다(고정 통과 방지).
import { defineConfig } from '@playwright/test';
import { CONDS } from './conditions';

const PORT = Number(process.env.CHZZK_VERIFY_PORT ?? 4341); // 작업 트리 둘에서 동시에 돌릴 때 바꾼다(기본값 그대로)
// 결과는 run.mjs가 정한 폴더(VERIFY_OUT)에만 쓴다. 저장소 안 기본 폴더를 두지 않는다(산출물이 커밋 대상에 섞이지 않게)
const OUT = process.env.VERIFY_OUT;
if (!OUT) throw new Error('VERIFY_OUT이 없다: node e2e-verify/run.mjs --out-root <저장소 밖 폴더>로 돌린다');

export default defineConfig({
  testDir: '.',
  globalSetup: '../e2e/global-setup.ts',
  outputDir: `${OUT}/results`,
  fullyParallel: true,
  workers: Number(process.env.VERIFY_WORKERS ?? 4),
  retries: 0,
  forbidOnly: true,
  timeout: 90_000,
  expect: { timeout: 5_000 },
  reporter: [['dot'], ['json', { outputFile: `${OUT}/playwright-report.json` }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    browserName: 'chromium',
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    reducedMotion: 'reduce',
    trace: 'off',
    screenshot: 'off',
    actionTimeout: 5_000,
  },
  projects: [
    { name: 'selftest', testMatch: 'selftest.spec.ts' },
    ...CONDS.map((c) => ({
      name: c.name,
      testMatch: 'verify.spec.ts',
      metadata: c,
      use: { viewport: c.vp, deviceScaleFactor: c.dpr, colorScheme: c.scheme },
    })),
  ],
  webServer: {
    command: `"${process.execPath}" node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/`,
    cwd: '..',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
