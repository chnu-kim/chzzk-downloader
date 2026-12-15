// 웹 페이지용 앱 화면 그림(ADR-0040, docs/design/system/web.md §10). app-shots.mjs가 app/의 Playwright로 돈다(설정 app-shots.config.mjs).
// 실제 앱(app/dist) + 가짜 백엔드 시나리오(app/e2e/screens-data.ts의 합성 데이터)로 찍는다. 앱 코드는 바꾸지 않는다.
//
// 그림마다 라이트·다크 두 벌을 기기 배율 2로 찍어 WebP로 worker/assets/<이름>-<light|dark>.webp에 쓴다(파일 픽셀 = CSS 크기 × 2).
// OS는 모두 Windows다(단축키 표시가 Ctrl, 캡션이 "Windows 화면"). 시계는 고정 시각이라 남은 시간 같은 글자가 실행마다 같다.
// 시나리오에서 바꾸는 것은 둘뿐이다: 업데이트 안내 줄을 끈다(그림 속 가짜 버전 번호가 사이트 버전과 헷갈린다),
// 저장 폴더를 Windows 모양의 합성 경로로 바꾼다(가짜 백엔드 기본값은 /e2e/videos라 Windows 화면과 맞지 않는다).
import { mkdirSync, writeFileSync } from 'node:fs';
import { LOADER_DELAY_MS } from '../../app/e2e/copy';
import { expect, test } from '../../app/e2e/fixtures';
import { SCREENS, scenarioFor, type Env, type Screen } from '../../app/e2e/screens-data';

/** 그림 표. clip은 CSS 픽셀이다. 크기는 spec §8.1 표이고 worker-gen.mjs SHOT_SIZES와 같아야 한다 */
interface Shot {
  name: string;
  /** app/e2e/screens-data.ts SCREENS의 slug */
  slug: string;
  viewport: { width: number; height: number };
  clip: { x: number; y: number; width: number; height: number };
  /** 그림 안에 통째로 들어와야 하는 요소(선택자, 앞에서부터 n개). 앱 배치가 바뀌어 잘림이 어긋나면 촬영이 실패한다 */
  inside: { selector: string; count: number }[];
}

export const SHOTS: Shot[] = [
  // 랜딩 히어로(600 이상): 앱 기본 창 크기 그대로
  { name: 'shot-jobs-wide', slug: 'jobs-all', viewport: { width: 960, height: 700 }, clip: { x: 0, y: 0, width: 960, height: 700 }, inside: [{ selector: 'form.urlbar', count: 1 }, { selector: 'article', count: 2 }] },
  // 랜딩 히어로(599 이하): 같은 화면을 400 폭으로 열어 머리줄부터 다운로드 목록 행 둘까지(아래 끝 = 둘째 행 경계).
  // 휴대폰 본문 폭(약 320~390)에 그려도 앱 글자가 11px 안팎으로 읽힌다(600 폭 판이면 7~8px, spec §8.1에서 바꾼 값, web.md §15-44)
  { name: 'shot-jobs-narrow', slug: 'jobs-all', viewport: { width: 400, height: 900 }, clip: { x: 0, y: 0, width: 400, height: 500 }, inside: [{ selector: 'form.urlbar', count: 1 }, { selector: '.list h2', count: 1 }, { selector: 'article', count: 2 }] },
  // 랜딩 기능·/docs/range: 구간과 화질을 고른 카드(창 680 폭, 머리줄부터 카드 끝까지)
  { name: 'shot-range', slug: 'card-range', viewport: { width: 680, height: 900 }, clip: { x: 0, y: 0, width: 680, height: 560 }, inside: [{ selector: '.video-card', count: 1 }] },
  // /docs/settings: 설정 목록 위쪽(창 680 폭)
  { name: 'shot-settings', slug: 'settings-windows', viewport: { width: 680, height: 900 }, clip: { x: 0, y: 0, width: 680, height: 520 }, inside: [{ selector: 'h1', count: 1 }, { selector: 'section.surface', count: 1 }] },
];

/** WebP 품질(0~1). 글자 가장자리가 번지지 않는 값 중 예산(합계 600 KiB) 안에 드는 값 */
const QUALITY = 0.9;
const T0 = new Date('2026-01-01T00:00:00+09:00');
const NOW = Math.floor(T0.getTime() / 1000);
const ASSETS = new URL('../assets/', import.meta.url);
const PNG_DIR = new URL('../../target/app-shots/png/', import.meta.url);
const SYNTHETIC_FOLDER = 'D:\\동영상';
const bySlug = (slug: string) => {
  const s = SCREENS.find((x) => x.slug === slug);
  if (!s) throw new Error(`screens-data.ts에 ${slug} 장면이 없다`);
  return s;
};

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: T0 });
  // 전체 Chrome은 파비콘을 스스로 요청한다(앱 dist에 없다): 빈 응답으로 막아 console.error가 생기지 않게 한다
  await page.route('**/favicon.ico', (r) => r.fulfill({ status: 204, body: '' }));
});

for (const shot of SHOTS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${shot.name}-${scheme}`, async ({ app, browser }) => {
      const { page } = app;
      await page.setViewportSize(shot.viewport);
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'none', reducedMotion: 'reduce' });
      const screen: Screen = { ...bySlug(shot.slug), os: 'windows' };
      const env: Env = { name: '웹 그림', vp: shot.viewport, scheme, os: 'windows', tick: (ms) => page.clock.runFor(ms) };
      await page.clock.pauseAt(new Date(T0.getTime() + 1000));
      const base = scenarioFor(screen, env, NOW);
      await app.open({ ...base, update: undefined, settings: { ...base.settings, downloadFolder: SYNTHETIC_FOLDER, effectiveDownloadFolder: SYNTHETIC_FOLDER } });
      await screen.drive?.(app, env);
      await page.clock.runFor(LOADER_DELAY_MS + 100);
      await screen.ready(page).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.clock.runFor(500);

      expect(await page.evaluate(() => devicePixelRatio), '기기 배율 2').toBe(2);
      // 잘림 안에 통째로 있어야 하는 요소
      for (const { selector, count } of shot.inside) {
        const boxes = await page.locator(selector).evaluateAll((els, n) => els.slice(0, n).map((e) => e.getBoundingClientRect().toJSON() as DOMRect), count);
        expect(boxes.length, `${selector} ${count}개`).toBe(count);
        for (const b of boxes) {
          const c = shot.clip;
          expect(b.left >= c.x && b.right <= c.x + c.width && b.top >= c.y && b.bottom <= c.y + c.height, `${selector}이(가) 잘림 안에 있다: ${JSON.stringify(b)}`).toBe(true);
        }
      }
      // 그림 속 글자 검사: 실제 치지직 주소가 아닌 합성 번호만, 업데이트 줄 없음
      const text = await page.evaluate(() => document.body.innerText);
      expect(text).not.toContain('9.9.9');
      expect(text).not.toContain('/e2e/');

      const png = await page.screenshot({ type: 'png', clip: shot.clip, animations: 'disabled', caret: 'hide' });
      mkdirSync(PNG_DIR, { recursive: true });
      writeFileSync(new URL(`${shot.name}-${scheme}.png`, PNG_DIR), png);

      // WebP 인코딩은 빈 페이지의 캔버스에서 한다(앱 페이지의 CSP·오류 감시와 떨어뜨린다)
      const enc = await browser.newPage();
      try {
        const out = await enc.evaluate(
          async ([b64, q]) => {
            const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
            const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const canvas = new OffscreenCanvas(bmp.width, bmp.height);
            // 불투명 캔버스: 알파 청크 없는 VP8(손실) 하나로 나온다(화면 그림에는 투명한 곳이 없다)
            canvas.getContext('2d', { alpha: false })!.drawImage(bmp, 0, 0);
            const blob = await canvas.convertToBlob({ type: 'image/webp', quality: q });
            const buf = new Uint8Array(await blob.arrayBuffer());
            let s = '';
            for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
            return { type: blob.type, w: bmp.width, h: bmp.height, b64: btoa(s) };
          },
          [png.toString('base64'), QUALITY] as const,
        );
        expect(out.type).toBe('image/webp');
        expect([out.w, out.h], '파일 픽셀 = CSS 크기 × 2').toEqual([shot.clip.width * 2, shot.clip.height * 2]);
        writeFileSync(new URL(`${shot.name}-${scheme}.webp`, ASSETS), Buffer.from(out.b64, 'base64'));
      } finally {
        await enc.close();
      }
    });
  }
}
