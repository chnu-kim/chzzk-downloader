// 문서 /docs/start의 짧은 영상(소리 없음, ADR-0801): 주소 붙여넣기 → 화질 → 다운로드 → 완료.
// 그림(app-shots.spec.ts)과 같은 앱·합성 데이터를 한 장씩 찍어 ffmpeg로 묶는다. 시계를 멈추고 장마다 앞으로 보내므로 다시 찍어도 같은 흐름이다.
// 실행(저장소 루트, app/dist를 만든 뒤, ffmpeg 필요):
//   cd app && node node_modules/@playwright/test/cli.js test -c ../worker/scripts/app-shots.config.mjs app-flow
//   node scripts/design/worker-gen.mjs --write assets
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { t } from '../../app/e2e/copy';
import { expect, test } from '../../app/e2e/fixtures';
import { resolved } from '../../app/src/test/fixtures';
import { jobRowName } from '../../app/src/test/jobRow';

/** 초당 장 수. 화면 변화가 단계적이라 10이면 충분하다 */
const FPS = 10;
const CLIP = { x: 8, y: 0, width: 704, height: 668 };
const FOLDER = 'D:\\동영상';
// 가짜 백엔드의 완료 시각(2026-01-02 12:00)에 맞춘다: 끝 화면이 ‘방금’이 된다
const T0 = new Date('2026-01-02T11:59:50+09:00');
/** 720p 크기(비트레이트 × 길이)와 보여 줄 속도: 화면의 크기·속도·남은 시간이 서로 맞는다 */
const SIZE = (4_000_000 / 8) * 11_565;
const SPEED = 40_000_000;
const base = resolved();
const TITLE = '금요 저녁 방송 - 신작 게임 첫 플레이 (1부)';
const R = resolved({
  meta: { ...base.meta, channelName: '예시 채널', title: TITLE, liveOpenDate: '2026-01-01 21:00:00', publishDate: '2026-01-02 01:00:00' },
  qualities: base.qualities.map((q) => (q.bandwidth === null ? { ...q, bandwidth: 1_500_000 } : q)),
  suggestedFileName: `[260101] 예시 채널 - ${TITLE}`,
});

for (const scheme of ['light', 'dark'] as const) {
  test(`flow-${scheme}`, async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await page.clock.install({ time: T0 });
    await page.route('**/favicon.ico', (r) => r.fulfill({ status: 204, body: '' }));
    await page.setViewportSize({ width: 720, height: 900 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.clock.pauseAt(new Date(T0.getTime() + 1000));
    await app.open({ resolve: { [R.url]: R }, settings: { downloadFolder: FOLDER, effectiveDownloadFolder: FOLDER } });
    await page.evaluate(() => document.fonts.ready);

    // 화면 캡처에는 마우스 포인터가 없어 그려 넣는다
    await page.evaluate(() => {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.id = 'flow-pointer';
      svg.setAttribute('width', '20');
      svg.setAttribute('height', '26');
      svg.setAttribute('aria-hidden', 'true');
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', 'M1 1v19l5-4.6 3.2 7.4 3.4-1.5-3.2-7.2H16z');
      p.setAttribute('fill', '#fff');
      p.setAttribute('stroke', '#000');
      p.setAttribute('stroke-width', '1.4');
      svg.append(p);
      Object.assign(svg.style, { position: 'fixed', zIndex: '99999', pointerEvents: 'none', left: '0', top: '0' });
      document.body.append(svg);
    });

    const dir = fileURLToPath(new URL(`../../target/app-shots/flow-${scheme}/`, import.meta.url));
    mkdirSync(dir, { recursive: true });
    let n = 0;
    const frame = async () => {
      await page.clock.runFor(1000 / FPS);
      const png = await page.screenshot({ type: 'png', clip: CLIP, animations: 'disabled', caret: 'hide' });
      writeFileSync(`${dir}${String(n++).padStart(4, '0')}.png`, png);
    };
    const hold = async (secs: number) => {
      for (let i = 0; i < Math.round(secs * FPS); i++) await frame();
    };
    let at = { x: 430, y: 330 };
    const put = (p: { x: number; y: number }) =>
      page.evaluate((q) => {
        const e = document.getElementById('flow-pointer');
        if (e) e.style.transform = `translate(${String(q.x)}px, ${String(q.y)}px)`;
      }, p);
    const moveTo = async (to: { x: number; y: number }, secs = 0.7) => {
      const from = at;
      const steps = Math.round(secs * FPS);
      for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        const e = k * k * (3 - 2 * k);
        at = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
        await put(at);
        await page.mouse.move(at.x, at.y);
        await frame();
      }
    };
    const center = async (l: ReturnType<typeof page.locator>) => {
      const b = await l.boundingBox();
      if (!b) throw new Error('요소가 보이지 않는다');
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };

    await put(at);
    await hold(0.8);
    const url = page.getByLabel(t('url.label'));
    await moveTo(await center(url));
    await page.mouse.click(at.x, at.y);
    await hold(0.4);
    // 붙여넣으면 바로 불러온다
    await url.evaluate((el, text) => {
      const d = new DataTransfer();
      d.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    }, R.url);
    const card = page.getByRole('region', { name: TITLE });
    for (let i = 0; i < 20 && !(await card.isVisible()); i++) await frame();
    await expect(card).toBeVisible();
    const go = card.getByRole('button', { name: t('card.download'), exact: true });
    await hold(1.4);
    await expect(go).not.toHaveAttribute('aria-disabled', 'true');

    await moveTo(await center(card.locator('label.choice').filter({ hasText: /720p/ }).getByText('720p')));
    await page.mouse.click(at.x, at.y);
    await expect(card.getByRole('radio', { name: /720p/ })).toBeChecked();
    await hold(1);
    await moveTo(await center(go));
    await page.mouse.click(at.x, at.y);
    const row = page.getByRole('article', { name: jobRowName(TITLE) });
    await expect(row).toBeVisible();
    await hold(0.6);
    const total = SIZE;
    const steps = 3.5 * FPS;
    for (let i = 1; i <= steps; i++) {
      await app.ctl((c, a) => c.progress(1, a.done, a.total, 'downloading', { speedBps: a.speed, etaSecs: Math.round((a.total - a.done) / a.speed) }), { done: Math.round((total * i) / (steps + 1)), total, speed: SPEED });
      await frame();
    }
    await app.ctl((c, a) => c.complete(1, a), total);
    await hold(1.8);

    const out = fileURLToPath(new URL(`../assets/flow-${scheme}.mp4`, import.meta.url));
    // 2.5배로 찍은 장을 2배(1408×1336)로 줄인다. 소리 없음(-an), 앞부분만 받아도 재생되게 faststart
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${dir}%04d.png`, '-frames:v', String(n), '-an', '-vf', 'scale=1408:1336:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '24', '-movflags', '+faststart', '-map_metadata', '-1', out], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    console.log(`flow-${scheme}: ${String(n)}장`);
  });
}
