// 좌표·픽셀로 재는 받아들임 기준(UI 개편 2부 §17, M2b 리뷰 D2·D3): 단위 시험(jsdom)은 상자를 재지 못한다.
// 실제 앱(dist) + 가짜 백엔드로 다운로드 창(docs/design/system/patterns.md §6.6)을 여러 크기로 열어 상자를 잰다.
//   T08.5 단축키 힌트는 화면에 따로 그리지 않고 단추의 title·aria-keyshortcuts에 있다
//   D2   막힘이 풀리고 걸려도 [취소]·[다운로드]가 제자리(가로로 뛰지 않는다, 구현 중 변경 153)
//   T13.5 막힘·꺼짐 이유 요소와 조작 상자의 세로 간격 ≤ --space-8 또는 같은 줄(넘는 자리는 아래 예외 목록에 이름으로)
//   T13.6 웹뷰가 영상을 스스로 재생해 찍기가 안 될 때: 찍기 단추가 까닭 글을 가리키고, 글의 배경 대비 4.5:1 이상
import type { Page } from '@playwright/test';
import { resolved } from '../src/test/fixtures';
import { job } from '../src/test/jobFixtures';
import { shortcutText, t } from './copy';
import { HLS_SRC, blocked, choose, dialogOf, enabled, go, hint, mark, nameArea, nameRow, playStart, setTimes, settle, status, video } from './download-window';
import { expect, openDownload, test, type App } from './fixtures';
import type { Scenario } from './mock/backend';

const R = resolved();
type Cond = { name: string; vp: { width: number; height: number }; xlarge?: boolean };
const WIDE: Cond = { name: '1366×768', vp: { width: 1366, height: 768 } };
const MIN: Cond = { name: '720×520', vp: { width: 720, height: 520 } };
const BIG: Cond = { name: '아주 크게 320×640', vp: { width: 320, height: 640 }, xlarge: true };
/** 같은 파일이 이미 목록에 있다: [다운로드]가 막힌 채 열린다 */
const DUPLICATE: Scenario = { jobs: [job(1, { title: R.meta.title, status: 'queued', output: `/e2e/videos/${R.suggestedFileName}.mp4` })] };

async function open(app: App, c: Cond, extra: Scenario = {}) {
  await app.page.setViewportSize(c.vp);
  await app.open({ resolve: { [R.url]: R }, watchSrc: HLS_SRC, ...(c.xlarge ? { settings: { textScale: 'x-large' } } : {}), ...extra });
  await openDownload(app, R.url);
  await app.page.evaluate(() => document.fonts.ready);
  await settle(app.page);
}

async function openDuplicate(app: App, c: Cond) {
  await open(app, c, DUPLICATE);
  await blocked(app);
  await expect(go(app)).toHaveAccessibleDescription(t('conflict.inQueue'));
  await settle(app.page);
}

/** 웹뷰가 HLS를 스스로 재생하는 기기(macOS·Linux 웹뷰)를 흉내 낸다: 앱이 영상을 움직일 수 없어 찍기가 막힌다 */
async function openNative(app: App, c: Cond) {
  await app.page.route(HLS_SRC, () => new Promise<void>(() => {}));
  await app.page.addInitScript(() => {
    Object.defineProperty(window, 'MediaSource', { configurable: true, value: undefined });
    Object.defineProperty(window, 'ManagedMediaSource', { configurable: true, value: undefined });
    HTMLMediaElement.prototype.canPlayType = (type: string) => (type.includes('mpegurl') ? 'maybe' : '');
    window.addEventListener('error', (e) => e.target instanceof HTMLMediaElement && e.stopImmediatePropagation(), true);
  });
  await open(app, c);
  await choose(app, 'range');
  // 구간을 먼저 정해 '구간을 정해 주세요'와 섞이지 않게 한다
  await setTimes(app, '0:10:00', '0:20:00');
  await enabled(app);
  await playStart(app, R.meta.title).click();
  await expect(video(app)).toBeVisible();
  await expect(hint(app)).toHaveText(t('rangeEditor.uncoupled.body'));
  await settle(app.page);
}

for (const c of [WIDE, MIN]) {
  test(`T08.5 ${c.name}: 단축키 힌트는 따로 그리지 않고, [다운로드]의 툴팁과 aria-keyshortcuts에 있다`, async ({ app }) => {
    await open(app, c);
    for (const which of ['whole', 'range'] as const) {
      await choose(app, which);
      await expect(app.page.locator('.kbd-hint')).toHaveCount(0);
      await expect(go(app)).toHaveAttribute('aria-keyshortcuts', 'Control+Enter');
      const label = t(which === 'whole' ? 'card.download' : 'download.startRange');
      await expect(go(app)).toHaveAttribute('title', t('shortcut.hint.label', { label, key: shortcutText('windows', 'submit') }));
    }
  });
}

/** 바닥 줄 단추 상자(가로 자리·폭) */
const footerBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.download-foot button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { name: b.textContent?.trim(), x: Math.round(r.left * 2) / 2, y: Math.round(r.top * 2) / 2, w: Math.round(r.width * 2) / 2, h: Math.round(r.height * 2) / 2 };
    }),
  );

test.describe('막힘이 풀리고 걸려도 바닥 줄 단추는 제자리(M2b 리뷰 D2)', () => {
  for (const c of [WIDE, MIN]) {
    test(`${c.name}: 막힌 채 열린 창과 받을 수 있는 창의 [취소]·[다운로드] 자리가 같다`, async ({ app, page }) => {
      await openDuplicate(app, c);
      const before = await footerBoxes(page);
      expect(before.length).toBe(2);
      await open(app, c);
      await enabled(app);
      expect(await footerBoxes(page)).toEqual(before);
    });

    test(`${c.name}: [취소]·[다운로드] 상자가 받을 수 있음 ↔ 막힘(빈 이름·검사 대기)에서 같다`, async ({ app }) => {
      await open(app, c);
      const boxes = () => footerBoxes(app.page);
      await enabled(app);
      const ready = await boxes();
      expect(ready.length).toBe(2);
      await nameRow(app).click();
      const name = await nameArea(app).inputValue();
      // 빈 이름(이유 있는 막힘)
      await nameArea(app).fill('');
      await blocked(app);
      expect(await boxes(), '빈 이름 막힘').toEqual(ready);
      // 다시 채우면 검사가 돌아오기 전 잠깐 막혔다가 풀린다: 그 사이에도 제자리
      await nameArea(app).fill(name);
      expect(await boxes(), '검사 대기').toEqual(ready);
      await enabled(app);
      expect(await boxes(), '다시 받을 수 있음').toEqual(ready);
    });
  }
});

/** 이유 요소와 조작 상자의 세로 간격(T13.5). 기준을 넘는 자리는 이름으로 적는다(dc-ready2-final R13-2′) */
const GAP_EXCEPTIONS: [string, string][] = [['conflict-in-queue', '까닭이 알림으로 이미 보이면 단추 위에 겹쳐 적지 않는다(patterns.md §6.6). 보이는지는 card.spec T34.4가 본다']];

const reasonGaps = (page: Page) =>
  page.evaluate(() => {
    const space8 = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-8'));
    const out: { control: string; reason: string; gap: number }[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('[aria-disabled="true"][aria-describedby], :disabled[aria-describedby]')) {
      if (el.closest('[inert]')) continue;
      if (el.getBoundingClientRect().width === 0) continue;
      for (const id of el.getAttribute('aria-describedby')!.split(/\s+/)) {
        // 묶음 이유(DC-13 ②·③: 여러 조작이 한 이유로 꺼짐)는 같은 이유를 가리키는 가장 바깥 묶음의 상자에서 잰다
        let box: HTMLElement = el;
        for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
          if ((a.getAttribute('aria-describedby') ?? '').split(/\s+/).includes(id)) box = a;
        }
        const c = box.getBoundingClientRect();
        const r = document.getElementById(id)?.getBoundingClientRect();
        if (!r || r.width <= 2 || r.height <= 2) continue; // 화면 읽기 전용 글은 거리가 없다
        const gap = Math.max(0, r.top - c.bottom, c.top - r.bottom);
        out.push({ control: el.textContent?.trim() || el.getAttribute('aria-label') || '', reason: id, gap });
      }
    }
    return { space8, out };
  });

test.describe('이유–조작 세로 간격(T13.5)', () => {
  for (const c of [WIDE, MIN, BIG]) {
    for (const [name, prepare] of [
      ['찍기가 막힌 영상', openNative],
      ['이미 목록에 있음', openDuplicate],
    ] as const) {
      test(`${name} ${c.name}: 예외 목록 밖 간격 ≤ --space-8`, async ({ app }) => {
        await prepare(app, c);
        const { space8, out } = await reasonGaps(app.page);
        expect(out.length, '막힘·꺼짐 이유가 있는 장면이다').toBeGreaterThan(0);
        const far = out.filter((o) => o.gap > space8 + 0.01 && !GAP_EXCEPTIONS.some(([id]) => o.reason === id));
        expect(far).toEqual([]);
      });
    }
  }
});

test.describe('찍기가 막힌 까닭(T13.6)', () => {
  for (const c of [WIDE, MIN]) {
    test(`${c.name}: 두 찍기 단추가 까닭 글을 가리키고, 글의 대비 ≥ 4.5`, async ({ app }) => {
      await openNative(app, c);
      for (const side of ['start', 'end'] as const) {
        await expect(mark(app, side)).toHaveAttribute('aria-disabled', 'true');
        await expect(mark(app, side)).toHaveAccessibleDescription(t('rangeEditor.uncoupled.body'));
      }
      const r = await hint(app).evaluate((p) => {
        const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
        let bg = [255, 255, 255];
        for (let e: HTMLElement | null = p as HTMLElement; e; e = e.parentElement) {
          const v = rgb(getComputedStyle(e).backgroundColor);
          if ((v[3] ?? 1) > 0.99) {
            bg = v;
            break;
          }
        }
        const lum = (c: number[]) => {
          const [R, G, B] = c.slice(0, 3).map((v) => {
            const s = v / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * R + 0.7152 * G + 0.0722 * B;
        };
        const [a, b] = [lum(rgb(getComputedStyle(p).color)), lum(bg)];
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      expect(r).toBeGreaterThanOrEqual(4.5);
      // 받기는 막히지 않는다
      await enabled(app);
      await expect(dialogOf(app).getByRole('slider', { name: t('rangeEditor.position.label'), exact: true })).toHaveCount(0);
    });
  }
});
