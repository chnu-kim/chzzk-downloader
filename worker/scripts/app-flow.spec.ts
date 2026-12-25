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
/**
 * 넓은 판과 휴대폰 판. 휴대폰 판은 앱을 320 폭으로 다시 배치해 찍고(app-shots.spec.ts NARROW_VW와 같은 까닭), 창이 카드보다 낮아
 * 화질을 고른 뒤 [다운로드]까지 화면을 내린다. 배율 2 파일이다
 */
const SIZES = {
  flow: { vp: { width: 720, height: 900 }, clip: { x: 8, y: 0, width: 704, height: 668 }, start: { x: 430, y: 330 } },
  'flow-narrow': { vp: { width: 320, height: 620 }, clip: { x: 2, y: 0, width: 316, height: 620 }, start: { x: 200, y: 330 } },
} as const;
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

for (const [name, size] of Object.entries(SIZES)) for (const scheme of ['light', 'dark'] as const) {
  test(`${name}-${scheme}`, async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await page.clock.install({ time: T0 });
    await page.route('**/favicon.ico', (r) => r.fulfill({ status: 204, body: '' }));
    await page.setViewportSize(size.vp);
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

    const dir = fileURLToPath(new URL(`../../target/app-shots/${name}-${scheme}/`, import.meta.url));
    mkdirSync(dir, { recursive: true });
    let n = 0;
    const frame = async () => {
      await page.clock.runFor(1000 / FPS);
      const png = await page.screenshot({ type: 'png', clip: size.clip, animations: 'disabled', caret: 'hide' });
      writeFileSync(`${dir}${String(n++).padStart(4, '0')}.png`, png);
    };
    const hold = async (secs: number) => {
      for (let i = 0; i < Math.round(secs * FPS); i++) await frame();
    };
    let at: { x: number; y: number } = size.start;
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

    /** 요소가 창 아래로 벗어나 있으면 휠로 내린다(넓은 판은 모두 창 안이라 움직이지 않는다) */
    const reveal = async (l: ReturnType<typeof page.locator>) => {
      for (let i = 0; i < 40; i++) {
        const b = await l.boundingBox();
        if (b && b.y + b.height <= size.vp.height - 24) return;
        await page.mouse.wheel(0, 40);
        await frame();
      }
      throw new Error('화면을 내려도 요소가 보이지 않는다');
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

    await reveal(card.locator('label.choice').filter({ hasText: /720p/ }));
    await moveTo(await center(card.locator('label.choice').filter({ hasText: /720p/ }).getByText('720p')));
    await page.mouse.click(at.x, at.y);
    await expect(card.getByRole('radio', { name: /720p/ })).toBeChecked();
    await hold(1);
    await reveal(go);
    await moveTo(await center(go));
    await page.mouse.click(at.x, at.y);
    const row = page.getByRole('article', { name: jobRowName(TITLE) });
    await expect(row).toBeVisible();
    await reveal(row);
    await hold(0.6);
    const total = SIZE;
    const steps = 3.5 * FPS;
    for (let i = 1; i <= steps; i++) {
      await app.ctl((c, a) => c.progress(1, a.done, a.total, 'downloading', { speedBps: a.speed, etaSecs: Math.round((a.total - a.done) / a.speed) }), { done: Math.round((total * i) / (steps + 1)), total, speed: SPEED });
      await frame();
    }
    await app.ctl((c, a) => c.complete(1, a), total);
    await hold(1.8);

    const out = fileURLToPath(new URL(`../assets/${name}-${scheme}.mp4`, import.meta.url));
    // 2.5배로 찍은 장을 2배로 줄인다. 소리 없음(-an), 앞부분만 받아도 재생되게 faststart
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${dir}%04d.png`, '-frames:v', String(n), '-an', '-vf', `scale=${String(size.clip.width * 2)}:${String(size.clip.height * 2)}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '24', '-movflags', '+faststart', '-map_metadata', '-1', out], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    console.log(`${name}-${scheme}: ${String(n)}장`);
  });
}
