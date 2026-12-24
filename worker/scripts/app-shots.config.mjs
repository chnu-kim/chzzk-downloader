// 웹 페이지용 앱 화면 그림 촬영 설정(ADR-0040, spec §8). app-shots.mjs가 app/의 Playwright로 이 설정을 돈다.
// @playwright/test를 이 파일에서 가져오지 않는다: worker/와 app/에 같은 패키지가 따로 깔려 있어, 둘이 섞이면 Playwright가 거부한다.
// 그래서 설정은 평범한 객체이고, spec은 app/e2e/fixtures.ts의 test를 쓴다(앱 쪽 패키지 하나만 적재된다).
//
// 배율은 deviceScaleFactor 2.5다(파일 픽셀 = CSS 크기 × 2.5, 사이트 개편 5회차. 처음은 spec §8.1의 2). 창 크기는 그림마다 spec이 정한다(app-shots.spec.ts).
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('../../app/', import.meta.url));
const PORT = 4331;
// Chromium 실행 파일(없으면 Playwright가 받은 기본 빌드)
const executablePath = process.env.APP_SHOTS_CHROMIUM || undefined;

export default {
  testDir: '.',
  testMatch: ['app-shots.spec.ts', 'app-flow.spec.ts'],
  // 가짜 백엔드 묶음(app/e2e/global-setup.ts)을 앱 E2E와 같은 방식으로 만든다
  globalSetup: fileURLToPath(new URL('../../app/e2e/global-setup.ts', import.meta.url)),
  outputDir: fileURLToPath(new URL('../../target/app-shots/results', import.meta.url)),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    trace: 'off',
    screenshot: 'off',
    viewport: { width: 960, height: 700 },
    deviceScaleFactor: 2.5,
    launchOptions: { executablePath },
  },
  projects: [{ name: 'app-shots', use: { browserName: 'chromium' } }],
  webServer: {
    // app/dist는 app-shots.mjs가 먼저 만든다(pnpm build). preview는 빌드하지 않는다
    command: `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    cwd: APP,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
};
