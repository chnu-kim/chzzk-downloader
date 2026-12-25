// 좌표·픽셀로 재는 받아들임 기준(UI 개편 2부 §17, M2b 리뷰 D2·D3): 단위 시험(jsdom)은 상자를 재지 못하고 Button의 measureFit도
// ResizeObserver가 없어 돌지 않는다. 실제 앱(dist) + 가짜 백엔드 장면을 여러 창 크기로 열어 상자를 잰다.
//   T08.5 힌트 중심에서 가장 가까운 단추 = 자기 단추, 상자 교차 0, 거리 ≤ --space-8 (1366×768 @1·@1.5, 720×520, 320×231)
//   T08.6 기본 레이아웃에서 힌트 있음/없음 줄 높이 차 ≤ 0.5px, 같은 줄에 안 들어가는 폭에서 힌트 display:none
//   D2   막힘이 풀리고 걸려도 [닫기]·[받기]가 제자리(가로로 뛰지 않는다, 구현 중 변경 153)
//   T13.5 막힘·꺼짐 이유 요소와 조작 상자의 세로 간격 ≤ --space-8 또는 같은 줄(넘는 자리는 아래 예외 목록에 이름으로)
//   T13.6 편집기 대체 경로 이유 문장: 조작 묶음 다음 형제, 계산 글자색 = --fg, 배경 대비 4.5:1 이상
import type { Page } from '@playwright/test';
import { t } from './copy';
import { expect, test, type App } from './fixtures';
import { SCREENS, scenarioFor, type Env, type Screen } from './screens-data';
import { EXTRA_SCENES } from '../e2e-verify/scenes-extra';

const ALL = [...SCREENS, ...EXTRA_SCENES] as Screen[];
const scene = (slug: string) => {
  const s = ALL.find((x) => x.slug === slug);
  if (!s) throw new Error(`장면 없음 ${slug}`);
  return s;
};

type Cond = { name: string; vp: { width: number; height: number }; dpr: number; xlarge?: boolean };
/** T08.5가 이름으로 든 네 조건 */
const T085: Cond[] = [
  { name: '1366×768@1', vp: { width: 1366, height: 768 }, dpr: 1 },
  { name: '1366×768@1.5', vp: { width: 1366, height: 768 }, dpr: 1.5 },
  { name: '720×520', vp: { width: 720, height: 520 }, dpr: 1 },
  { name: '320×231', vp: { width: 320, height: 231 }, dpr: 1 },
];

async function openScene(app: App, slug: string, c: Cond) {
  const s = scene(slug);
  const env: Env = { name: c.name, vp: c.vp, scheme: 'light', os: s.os ?? 'windows', xlarge: c.xlarge };
  const sc = scenarioFor(s, env);
  if (c.xlarge) sc.settings = { ...sc.settings, textScale: 'x-large' };
  await app.page.setViewportSize(c.vp);
  await app.open(sc);
  await s.drive?.(app, env);
  await s.ready(app.page).first().waitFor();
  await app.page.evaluate(() => document.fonts.ready);
  // ResizeObserver가 힌트 자리를 잰 뒤(두 프레임)
  await app.page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** 보이는 힌트마다 T08.5 판정 재료. 숨은 힌트는 display를 함께 돌려준다 */
const hintGeometry = (page: Page) =>
  page.evaluate(() => {
    const space8 = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-8'));
    const rects = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => !e.closest('[inert]'));
    const buttons = rects('button').filter((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility === 'visible';
    });
    const distRect = (x: number, y: number, r: DOMRect) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    return {
      space8,
      hints: rects('.kbd-hint').map((h) => {
        const own = h.previousElementSibling as HTMLElement;
        const cs = getComputedStyle(h);
        const r = h.getBoundingClientRect();
        const b = own.getBoundingClientRect();
        const cx = (r.left + r.right) / 2;
        const cy = (r.top + r.bottom) / 2;
        // 고정된 바닥 줄(.card-footer, sticky) 안의 힌트는 그 줄 단추와만 비교한다: 줄 위로 스크롤돼 지나가는 내용 단추는
        // 바닥 줄 면·경계로 갈려 있다(1366@1.5 Linux 글꼴에서 [변경…]이 우연히 같은 거리에 걸렸다)
        const scope = h.closest('.card-footer');
        const candidates = scope ? buttons.filter((x) => scope.contains(x)) : buttons;
        const nearest = candidates.reduce((m, x) => (distRect(cx, cy, x.getBoundingClientRect()) < distRect(cx, cy, m.getBoundingClientRect()) ? x : m), own);
        const overlapX = Math.max(0, Math.min(r.right, b.right) - Math.max(r.left, b.left));
        const overlapY = Math.max(0, Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top));
        const gap = Math.hypot(Math.max(0, r.left - b.right, b.left - r.right), Math.max(0, r.top - b.bottom, b.top - r.bottom));
        return {
          label: own.textContent?.trim() ?? '',
          display: cs.display,
          hidden: h.hidden,
          visible: !h.hidden && cs.visibility === 'visible' && r.width > 0,
          nearestIsOwn: nearest === own,
          nearest: nearest.textContent?.trim() || nearest.getAttribute('aria-label') || '',
          overlap: overlapX * overlapY,
          gap,
        };
      }),
    };
  });

for (const c of T085) {
  test.describe(`단축키 힌트 좌표(T08.5) ${c.name}`, () => {
    test.use({ viewport: c.vp, deviceScaleFactor: c.dpr });
    for (const slug of ['card-vod-audio', 'editor-loop-on']) {
      test(`${slug}: 보이는 힌트의 가장 가까운 단추는 자기 단추, 교차 0, 거리 ≤ --space-8, 숨은 힌트는 display:none`, async ({ app }) => {
        await openScene(app, slug, c);
        const g = await hintGeometry(app.page);
        expect(g.space8).toBeGreaterThan(0);
        expect(g.hints.length, '이 장면에는 힌트 단추가 있다').toBeGreaterThan(0);
        for (const h of g.hints) {
          if (h.visible) {
            expect(h.nearestIsOwn, `${h.label} 힌트의 가장 가까운 단추(${h.nearest})`).toBe(true);
            expect(h.overlap, `${h.label} 힌트–단추 교차`).toBe(0);
            expect(h.gap, `${h.label} 힌트–단추 거리`).toBeLessThanOrEqual(g.space8 + 0.01);
          } else {
            // 막힘이면 자리 유지(visibility), 안 들어가면 display:none
            expect(h.hidden ? h.display : 'blocked', `${h.label} 숨은 힌트`).toMatch(/^(none|blocked)$/);
          }
        }
      });
    }
  });
}

/** 힌트가 든 줄(부모)과 그 위 한 단의 높이: 힌트를 display:none으로 뺀 뒤와 비교한다 */
const rowHeights = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.kbd-hint')]
      .filter((h) => !h.closest('[inert]') && !h.hidden)
      .map((h) => {
        const rows = [h.parentElement!, h.parentElement!.parentElement!];
        const withHint = rows.map((r) => r.getBoundingClientRect().height);
        const prev = h.style.display;
        h.style.display = 'none';
        const without = rows.map((r) => r.getBoundingClientRect().height);
        h.style.display = prev;
        return { label: (h.previousElementSibling as HTMLElement).textContent?.trim() ?? '', diff: Math.max(...withHint.map((v, i) => Math.abs(v - without[i]))) };
      }),
  );

test.describe('단축키 힌트 줄 높이(T08.6)', () => {
  for (const slug of ['card-vod-audio', 'editor-loop-on']) {
    test(`${slug} 기본 레이아웃(1366×768): 힌트가 보이고 줄 높이 차 ≤ 0.5px`, async ({ app }) => {
      await openScene(app, slug, T085[0]);
      const rows = await rowHeights(app.page);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) expect(r.diff, `${r.label} 줄 높이 차`).toBeLessThanOrEqual(0.5);
    });
  }

  test('같은 줄에 안 들어가는 폭(아주 크게 320×640)에서 힌트는 display:none이고 줄 높이를 늘리지 않는다', async ({ app }) => {
    await openScene(app, 'editor-loop-on', { name: '아주 크게 320', vp: { width: 320, height: 640 }, dpr: 1, xlarge: true });
    const g = await hintGeometry(app.page);
    const apply = g.hints.find((h) => h.label === t('rangeEditor.apply.label'));
    expect(apply, '[구간 적용하기] 힌트').toBeTruthy();
    expect(apply!.hidden).toBe(true);
    expect(apply!.display).toBe('none');
  });
});

/** 카드 바닥 줄 단추 상자(가로 자리·폭) */
const footerBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.card-footer button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { name: b.textContent?.trim(), x: Math.round(r.left * 2) / 2, w: Math.round(r.width * 2) / 2 };
    }),
  );
/** [받기] 힌트가 보이는가(막힘이면 보이지 않아야 한다, T08.7) */
const hintShown = (page: Page) =>
  page.evaluate(() => {
    const h = document.querySelector<HTMLElement>('.card-footer .kbd-hint')!;
    return !h.hidden && getComputedStyle(h).visibility === 'visible';
  });

test.describe('막힘이 풀리고 걸려도 바닥 줄 단추는 제자리(M2b 리뷰 D2)', () => {
  for (const c of [T085[0], T085[2]]) {
    test(`${c.name}: 막힌 채 열린 카드와 받을 수 있는 카드의 [닫기]·[받기] 가로 자리가 같다`, async ({ app, page }) => {
      await openScene(app, 'x-card-dup-job', c);
      expect(await hintShown(page), '막힌 [받기]의 힌트는 보이지 않는다').toBe(false);
      const blocked = await footerBoxes(page);
      await openScene(app, 'card-vod-audio', c);
      expect(await hintShown(page), '받을 수 있는 [받기]의 힌트는 보인다').toBe(true);
      expect(await footerBoxes(page)).toEqual(blocked);
    });

    test(`${c.name}: [닫기]·[받기] 상자가 받을 수 있음 ↔ 막힘(빈 이름·검사 대기)에서 같다`, async ({ app }) => {
      await openScene(app, 'card-vod-audio', c);
      const boxes = () => footerBoxes(app.page);
      const download = app.page.locator('.card-footer .btn-primary');
      await expect(download).not.toHaveAttribute('aria-disabled', 'true');
      const ready = await boxes();
      // [다운로드 예약](f7, 바닥 줄 시작 쪽 묶음)·[취소]·[받기]
      expect(ready.length).toBe(3);
      const field = app.page.getByRole('textbox', { name: t('filename.label') });
      const name = await field.inputValue();
      // 빈 이름(이유 있는 막힘)
      await field.fill('');
      await expect(download).toHaveAttribute('aria-disabled', 'true');
      expect(await hintShown(app.page), '막힌 [받기]의 힌트는 보이지 않는다').toBe(false);
      expect(await boxes(), '빈 이름 막힘').toEqual(ready);
      // 다시 채우면 검사가 돌아오기 전 잠깐 막혔다가 풀린다: 그 사이에도 제자리
      await field.fill(name);
      expect(await boxes(), '검사 대기').toEqual(ready);
      await expect(download).not.toHaveAttribute('aria-disabled', 'true');
      expect(await boxes(), '다시 받을 수 있음').toEqual(ready);
    });
  }
});

/**
 * 이유 요소와 조작 상자의 세로 간격(T13.5). 기준을 넘는 기존 자리는 이름으로 적는다(dc-ready2-final R13-2′).
 * 카드 [받기]의 이유는 M7부터 같은 바닥 줄의 이유 한 줄(DC-34)이라 예외가 없다
 */
const GAP_EXCEPTIONS: [string, string][] = [];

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
  for (const c of [T085[0], T085[2], { name: '아주 크게 320×640', vp: { width: 320, height: 640 }, dpr: 1, xlarge: true }] as Cond[]) {
    // 빈 이름 막힘(x-card-name-empty)의 이유는 hidden 글이라 잴 상자가 없다(보이는 이유 자리는 DC-34, M7 몫)
    for (const slug of ['editor-native', 'x-card-dup-job']) {
      test(`${slug} ${c.name}: 예외 목록 밖 간격 ≤ --space-8`, async ({ app }) => {
        await openScene(app, slug, c);
        const { space8, out } = await reasonGaps(app.page);
        expect(out.length, '막힘·꺼짐 이유가 있는 장면이다').toBeGreaterThan(0);
        const far = out.filter((o) => o.gap > space8 + 0.01 && !GAP_EXCEPTIONS.some(([id]) => o.reason === id));
        expect(far).toEqual([]);
      });
    }
  }
});

test.describe('편집기 대체 경로 이유 문장(T13.6)', () => {
  for (const c of [T085[0], T085[2]]) {
    test(`${c.name}: 조작 묶음 다음 형제, 글자색 = --fg, 대비 ≥ 4.5`, async ({ app }) => {
      await openScene(app, 'editor-native', c);
      const r = await app.page.evaluate((body) => {
        const p = [...document.querySelectorAll<HTMLElement>('[role="dialog"] p')].find((e) => e.textContent?.trim() === body)!;
        const probe = document.createElement('span');
        probe.style.color = 'var(--fg)';
        p.parentElement!.append(probe);
        const fg = getComputedStyle(probe).color;
        probe.remove();
        const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
        let bgEl: HTMLElement | null = p;
        let bg = [255, 255, 255, 0];
        while (bgEl) {
          const v = rgb(getComputedStyle(bgEl).backgroundColor);
          if ((v[3] ?? 1) > 0.99) {
            bg = v;
            break;
          }
          bgEl = bgEl.parentElement;
        }
        const lum = (c: number[]) => {
          const [R, G, B] = c.slice(0, 3).map((v) => {
            const s = v / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * R + 0.7152 * G + 0.0722 * B;
        };
        const color = getComputedStyle(p).color;
        const a = lum(rgb(color));
        const b = lum(bg);
        const prev = p.previousElementSibling as HTMLElement | null;
        return {
          color,
          fg,
          ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          prevIsGroup: prev?.getAttribute('role') === 'group' || !!prev?.querySelector('button'),
          prevDescribes: prev?.getAttribute('aria-describedby') === p.id,
        };
      }, t('rangeEditor.uncoupled.body'));
      expect(r.prevIsGroup, '이유 문장의 앞 형제 = 조작 묶음').toBe(true);
      expect(r.prevDescribes, '조작 묶음이 이유 문장을 aria-describedby로 가리킨다').toBe(true);
      expect(r.color).toBe(r.fg);
      expect(r.ratio).toBeGreaterThanOrEqual(4.5);
    });
  }
});
