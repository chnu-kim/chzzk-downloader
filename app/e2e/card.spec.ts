// 영상 카드 M7(UI 개편 1부 §9 DC-34·DC-36·DC-39·DC-40, 2부 §19 DC-37·DC-41)의 받아들임 기준 가운데 상자·좌표·실제 Chromium이
// 필요한 것. 단위 시험(jsdom)은 상자를 재지 못한다. 실제 앱(dist) + 가짜 백엔드 장면을 여러 창 크기로 열어 잰다.
//   T34.2 고정 줄 이력(창 높이 1px 단계, 전환 방향당 1회) · T34.3 카드 위변 정렬 · T34.4 바닥 줄 이유 요소 ≤ 1·막힌 단추 describedby
//   T36.1·T36.2·T17.4 ✕ 하나·바닥 [취소]·세 경로 같은 결과 · T37.2~T37.8 미리보기 상자 · T39.1·T39.4 막힌 카드
//   T40.2 크기 글자 1회 · T41.7·T41.8 이름 칸 자리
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

type Cond = { name: string; vp: { width: number; height: number }; scale?: 'large' | 'x-large' };
const W1366: Cond = { name: '1366×768', vp: { width: 1366, height: 768 } };
const W720: Cond = { name: '720×520', vp: { width: 720, height: 520 } };
const W320: Cond = { name: '320×231', vp: { width: 320, height: 231 } };

const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

async function openScene(app: App, slug: string, c: Cond) {
  const s = scene(slug);
  const env: Env = { name: c.name, vp: c.vp, scheme: 'light', os: s.os ?? 'windows', xlarge: c.scale === 'x-large' };
  const sc = scenarioFor(s, env);
  if (c.scale) sc.settings = { ...sc.settings, textScale: c.scale };
  await app.page.setViewportSize(c.vp);
  await app.open(sc);
  await s.drive?.(app, env);
  await s.ready(app.page).first().waitFor();
  await app.page.evaluate(() => document.fonts.ready);
  // 고정 줄 예산·카드 정렬은 두 프레임 뒤에 정해진다
  await frames(app.page);
  await frames(app.page);
}

/** T36.1: `card-*`·`x-card-*` 장면 전부(새 장면이 생기면 저절로 든다, M7 리뷰 D8) */
const CARD_SCENES = ALL.map((x) => x.slug).filter((slug) => /^(x-)?card-/.test(slug));
const BLOCKED = ['card-not-own', 'x-card-dup-job', 'x-card-name-empty', 'x-card-own-unknown', 'x-card-partial-recording-nofree', 'x-card-watch-denied'];

test.describe('카드 닫기(DC-36)', () => {
  test('T36.1 장면 목록이 카드 장면 전부를 덮는다', () => {
    // 커밋 장면(card-*)과 하네스 장면(x-card-*) 둘 다 들어 있어야 한다. 적으면 목록 만드는 식이 틀렸다
    expect(CARD_SCENES.filter((x) => x.startsWith('card-')).length).toBeGreaterThanOrEqual(10);
    expect(CARD_SCENES.filter((x) => x.startsWith('x-card-')).length).toBeGreaterThanOrEqual(13);
  });

  for (const slug of CARD_SCENES) {
    test(`T36.1·T17.4 ${slug}: ✕(닫기) 하나, 바닥 [취소][다운로드], 막혀도 ✕·[취소] 켜짐`, async ({ app }) => {
      await openScene(app, slug, W1366);
      const card = app.page.locator('.video-card');
      await expect(card.getByRole('button', { name: t('common.close'), exact: true })).toHaveCount(1);
      await expect(card.locator('.card-header').getByRole('button', { name: t('common.close'), exact: true })).toBeEnabled();
      const footer = card.locator('.card-footer');
      // f7 F7-M3: 생방송 카드가 아니면 바닥 줄 시작 쪽에 [다운로드 예약](테두리)이 선다(app.md 구현 중 변경 401 ⑩)
      const live = (await card.getByText(t('card.live.body')).count()) > 0;
      const scheduled = (await footer.getByRole('button', { name: t('card.schedule'), exact: true }).count()) > 0;
      expect(scheduled, '예약 단추는 생방송이 아닌 카드에만').toBe(!live);
      // 생방송 카드의 주 단추는 [녹화하기](UI 개편 DC-26 ②)
      const submit = t(live ? 'card.live.start' : 'card.download');
      await expect(footer.getByRole('button')).toHaveText(scheduled ? [t('card.schedule'), t('common.cancel'), submit] : [t('common.cancel'), submit]);
      const cancel = footer.getByRole('button', { name: t('common.cancel'), exact: true });
      await expect(cancel).toBeEnabled();
      await expect(cancel).not.toHaveAttribute('aria-disabled', 'true');
    });
  }

  for (const how of ['x', 'cancel', 'esc'] as const) {
    test(`T36.2 card-rewind-default: ${how}로 닫으면 카드가 사라지고 포커스는 주소 칸`, async ({ app }) => {
      await openScene(app, 'card-rewind-default', W1366);
      const card = app.page.locator('.video-card');
      if (how === 'x') await card.locator('.card-header').getByRole('button', { name: t('common.close'), exact: true }).click();
      else if (how === 'cancel') await card.locator('.card-footer').getByRole('button', { name: t('common.cancel'), exact: true }).click();
      else await app.page.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
      await expect(app.page.getByLabel(t('url.label'))).toBeFocused();
    });
  }
});

test.describe('고정 줄(DC-34)', () => {
  test('T34.3 고정 상태(1366×768)는 카드 위변 − 주소 줄 아랫변 ≤ 24px, 풀린 상태(320×231)는 스크롤 0', async ({ app }) => {
    await openScene(app, 'card-worst', W1366);
    const g = await app.page.evaluate(() => {
      const bar = document.querySelector('.urlbar')!.getBoundingClientRect();
      const card = document.querySelector('.video-card')!.getBoundingClientRect();
      return { gap: card.top - bar.bottom, pos: getComputedStyle(document.querySelector('.urlbar')!).position };
    });
    expect(g.pos).toBe('sticky');
    expect(g.gap).toBeLessThanOrEqual(24);
    expect(g.gap).toBeGreaterThanOrEqual(-0.5);
  });

  test('T34.3 풀린 상태는 스크롤 0(320×231, 좁은 레이아웃)', async ({ app }) => {
    await openScene(app, 'card-rewind-default', W320);
    const r = await app.page.evaluate(() => ({
      pos: getComputedStyle(document.querySelector('.urlbar')!).position,
      top: document.querySelector<HTMLElement>('.main')!.scrollTop,
    }));
    expect(r.pos).toBe('static');
    expect(r.top).toBe(0);
  });

  test('주소 줄 아래 경계선은 고대비에서도 내용이 밑으로 들어갔을 때만 보인다(쉴 때는 바탕색, M7 리뷰 D3)', async ({ app }) => {
    await app.page.emulateMedia({ forcedColors: 'active' });
    await openScene(app, 'card-worst', W1366);
    const line = () =>
      app.page.evaluate(() => {
        const bar = document.querySelector<HTMLElement>('.urlbar')!;
        const cs = getComputedStyle(bar);
        // 주소 줄 면은 내용이 밑으로 들어간 동안만 칠한다(UI 개편 MG2): 쉴 때 비교할 바탕은 면이 칠해진 가장 가까운 조상
        let bg = cs.backgroundColor;
        for (let a = bar.parentElement; a && /rgba\(.*, 0\)$/.test(bg); a = a.parentElement) bg = getComputedStyle(a).backgroundColor;
        return { under: bar.hasAttribute('data-under'), line: cs.borderBottomColor, bg, top: document.querySelector<HTMLElement>('.main')!.scrollTop };
      });
    const rest = await line();
    expect(rest.top).toBe(0);
    expect(rest.under).toBe(false);
    expect(rest.line).toBe(rest.bg);
    await app.page.locator('.main').evaluate((m) => (m.scrollTop = 200));
    await expect.poll(async () => (await line()).under).toBe(true);
    const scrolled = await line();
    expect(scrolled.line).not.toBe(scrolled.bg);
  });

  test('T34.2 이력: 창 높이를 1px씩 경계 ±20px 오가면 풀림·다시 고정이 방향마다 한 번', async ({ app }) => {
    await openScene(app, 'card-rewind-default', { name: '1366', vp: { width: 1366, height: 768 } });
    const sum = await app.page.evaluate(() =>
      ['.toolbar', '.urlbar', '.card-footer'].reduce((a, s) => a + document.querySelector(s)!.getBoundingClientRect().height, 0),
    );
    const release = Math.floor(sum / 0.5);
    const restore = Math.ceil(sum / 0.45);
    const state = async (h: number) => {
      await app.page.setViewportSize({ width: 1366, height: h });
      await frames(app.page);
      return app.page.evaluate(() => document.documentElement.getAttribute('data-sticky') !== 'off');
    };
    const changes: Array<[number, boolean]> = [];
    let prev = await state(release + 20);
    expect(prev).toBe(true);
    for (let h = release + 19; h >= release - 20; h--) {
      const now = await state(h);
      if (now !== prev) changes.push([h, now]);
      prev = now;
    }
    for (let h = release - 19; h <= restore + 20; h++) {
      const now = await state(h);
      if (now !== prev) changes.push([h, now]);
      prev = now;
    }
    expect(changes.map(([, s]) => s)).toEqual([false, true]);
    // 풀린 곳은 합 > 0.5 × 높이, 다시 고정한 곳은 합 ≤ 0.45 × 높이
    expect(sum).toBeGreaterThan(changes[0][0] * 0.5);
    expect(sum).toBeLessThanOrEqual(changes[1][0] * 0.45);
    // 고정이면 .main 바닥 포커스 여백 = 바닥 줄 높이, 풀리면 더하지 않는다
    await state(release + 20);
    const pad = await app.page.evaluate(() => ({
      pad: parseFloat(getComputedStyle(document.querySelector('.main')!).scrollPaddingBottom),
      footer: Math.ceil(document.querySelector('.card-footer')!.getBoundingClientRect().height),
    }));
    expect(pad.pad).toBe(pad.footer);
    await state(changes[0][0]);
    expect(await app.page.evaluate(() => document.querySelector<HTMLElement>('.main')!.style.getPropertyValue('scroll-padding-bottom'))).toBe('');
  });

  // DF-31·T34.1(UI 개편 MG1): 키보드 포커스 스크롤이 문서 끝에서 멈춘 짧은 목록(빈 목록 한 줄)에서도 쉼 자리의 주소 줄 아랫변이
  // 글자 줄·조작 요소를 가로지르지 않는다(걸친 줄은 다 보이거나 다 숨는다). 포커스 요소는 띠 안에 다 보인다
  // x-card-ask-stopped: 묻기 멈춤 뒤 포커스는 바닥 줄 [받기]이고 코드가 안내를 화면에 맞춘다(ResolveCard focusDownload → settleCut, 세 레인 합치기 뒤)
  for (const slug of ['x-card-name-empty', 'x-card-name-edited', 'x-card-truncated', 'x-card-exists-overwrite', 'x-card-partial-other-fresh', 'x-card-ask-stopped']) {
    test(`MG1 ${slug}(720×520): 키보드 포커스 뒤 주소 줄 아랫변이 줄을 가로지르지 않는다`, async ({ app }) => {
      await openScene(app, slug, W720);
      const r = await app.page.evaluate(() => {
        const main = document.querySelector<HTMLElement>('.main')!;
        const bar = document.querySelector<HTMLElement>('.urlbar')!;
        const edge = bar.getBoundingClientRect().bottom;
        const cut: string[] = [];
        // 글자 줄은 하네스 sticky/cut과 같은 2px 오차, 조작 요소는 반올림 오차만(누를 자리가 조금이라도 가리면 걸침, axe target-size)
        const crosses = (q: DOMRect, slack = 2) => q.width > 1 && q.height > 1 && q.top < edge - slack && q.bottom > edge + slack;
        const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        const rg = document.createRange();
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (!n.textContent?.trim() || bar.contains(n)) continue;
          rg.selectNodeContents(n);
          // some(crosses)로 넘기면 둘째 인자(번호)가 오차 자리에 들어가 첫 사각형은 오차 0이 됐다(주석의 2px와 달랐다, MV1 수정에서 발견)
          if ([...rg.getClientRects()].some((q) => crosses(q))) cut.push(n.textContent.trim().slice(0, 20));
        }
        for (const el of main.querySelectorAll('button, a[href], input, [role="radio"]')) if (!bar.contains(el) && crosses(el.getBoundingClientRect(), 0.5)) cut.push(el.outerHTML.slice(0, 40));
        const f = document.activeElement!.getBoundingClientRect();
        return { pos: getComputedStyle(bar).position, top: main.scrollTop, cut, focusIn: f.top >= edge - 0.5 && f.bottom <= main.getBoundingClientRect().bottom + 0.5 };
      });
      expect(r.pos).toBe('sticky');
      expect(r.top).toBeGreaterThan(0);
      expect(r.cut).toEqual([]);
      expect(r.focusIn).toBe(true);
    });
  }

  // MG1 리뷰 결함 1: 텍스트 칸은 마우스로 눌러도 Chromium·WebKit에서 :focus-visible이다. 직전 입력이 포인터면 쉼 자리를 옮기지 않는다
  // (누른 칸이 포인터 밑에서 움직이면 이어 끌어 고르기가 어긋난다). 같은 자리에서 키보드 포커스는 옮긴다(대조군)
  test('MG1 x-card-name-edited(720×520): 마우스로 누른 이름 칸은 옮기지 않고, 같은 자리의 키보드 포커스는 옮긴다', async ({ app }) => {
    await openScene(app, 'x-card-name-edited', W720);
    const page = app.page;
    // [구간 편집…]이 주소 줄 아랫변에 걸치는 자리로 되돌린다. 전에는 문서 끝이 우연히 그 자리였으나 목록 제목 줄에 Select(F6-M4)가
    // 들어오고 붙은 주소 줄이 링 자리만큼 높아져(UI 개편 MG2) 문서 길이가 바뀌어도 시험의 전제가 남도록 단추 가운데를 아랫변에 맞춘다(같은 자리를 두 번 만들 수 있게 정수로 둔다)
    const place = (label: string) =>
      page.evaluate((name) => {
        (document.activeElement as HTMLElement | null)?.blur();
        const main = document.querySelector<HTMLElement>('.main')!;
        const edge = document.querySelector('.urlbar')!.getBoundingClientRect().bottom;
        const btn = [...main.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
        const q = btn.getBoundingClientRect();
        main.scrollTop = Math.round(main.scrollTop + (q.top + q.height / 2 - edge));
        return main.scrollTop;
      }, label);
    const look = () =>
      page.evaluate(() => {
        const main = document.querySelector<HTMLElement>('.main')!;
        const edge = document.querySelector('.urlbar')!.getBoundingClientRect().bottom;
        const cut = [...main.querySelectorAll('button, input, [role="radio"]')].filter((el) => {
          const q = el.getBoundingClientRect();
          return !el.closest('.urlbar') && q.width > 1 && q.top < edge - 0.5 && q.bottom > edge + 0.5;
        }).length;
        const a = document.activeElement as HTMLElement;
        return { top: main.scrollTop, cut, focusVisible: a.matches(':focus-visible') };
      });
    const field = page.getByRole('textbox', { name: t('filename.label') });

    const start = await place(t('range.edit.label'));
    await frames(page);
    expect((await look()).cut, '되돌린 자리에서 걸친 조작 요소가 있어야 시험이 뜻이 있다').toBeGreaterThan(0);
    const box = (await field.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await frames(page);
    await frames(page);
    const pointer = await look();
    expect(pointer.focusVisible, '텍스트 칸은 마우스로 눌러도 :focus-visible(브라우저 휴리스틱)').toBe(true);
    expect(pointer.top).toBe(start);

    expect(await place(t('range.edit.label'))).toBe(start);
    await page.keyboard.press('Shift');
    await field.evaluate((el) => (el as HTMLElement).focus());
    await frames(page);
    await frames(page);
    const keyboard = await look();
    expect(keyboard.top).not.toBe(start);
    expect(keyboard.cut).toBe(0);
  });

  for (const slug of BLOCKED) {
    test(`T34.4 ${slug}(720×520): 바닥 줄 이유 요소 ≤ 1, 보이고, 막힌 바닥 줄 단추가 모두 그 id를 가리킨다`, async ({ app }) => {
      await openScene(app, slug, W720);
      const r = await app.page.evaluate(() => {
        const footer = document.querySelector('.card-footer')!;
        const reasons = [...document.querySelectorAll('#card-footer-reason')];
        const blocked = [...footer.querySelectorAll('button[aria-disabled="true"]')];
        const reason = reasons[0]?.getBoundingClientRect();
        return {
          reasons: reasons.length,
          inFooter: reasons.every((e) => footer.contains(e)),
          blocked: blocked.length,
          described: blocked.every((b) => (b.getAttribute('aria-describedby') ?? '').split(/\s+/).includes('card-footer-reason')),
          visible: !!reason && reason.height > 0 && reason.bottom <= window.innerHeight && reason.top >= 0,
        };
      });
      expect(r.reasons).toBe(1);
      expect(r.inFooter).toBe(true);
      expect(r.blocked).toBeGreaterThanOrEqual(1);
      expect(r.described).toBe(true);
      expect(r.visible).toBe(true);
    });
  }
});

test.describe('미리보기 상자(DC-37)', () => {
  const box = (page: Page) =>
    page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.watch .stage, .watch .player')!;
      const col = document.querySelector<HTMLElement>('.watch')!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, bottom: r.bottom, colLeft: col.left, colW: col.width, innerH: window.innerHeight };
    });

  for (const c of [W1366, W720, { name: '1366×520', vp: { width: 1366, height: 520 } }]) {
    test(`T37.2 ${c.name}: 폭 = 열 전체, 높이 = min(216, ⌊창 높이 × 0.3⌋, 열 안쪽 폭 × 9/16)(app.md 구현 중 변경 962)`, async ({ app }) => {
      await openScene(app, 'card-watch-idle', c);
      const b = await box(app.page);
      expect(Math.abs(b.width - b.colW)).toBeLessThanOrEqual(0.5);
      const want = Math.min(216, Math.floor(b.innerH * 0.3), (b.colW * 9) / 16);
      expect(Math.abs(b.height - want)).toBeLessThanOrEqual(1);
      expect(b.width).toBeLessThanOrEqual(b.colW + 0.5);
      expect(Math.abs(b.left - b.colLeft)).toBeLessThanOrEqual(0.5);
    });
  }

  test('T37.2 idle → ready 상자 rect 차 ≤ 0.5px', async ({ app }) => {
    await openScene(app, 'card-watch-idle', W1366);
    const idle = await box(app.page);
    await openScene(app, 'card-watch', W1366);
    const ready = await box(app.page);
    for (const k of ['left', 'width', 'height'] as const) expect(Math.abs(idle[k] - ready[k]), k).toBeLessThanOrEqual(0.5);
  });

  test('T37.3 1366×768: 정착 뒤 화질 마지막 행 아랫변 ≤ 바닥 줄 윗변', async ({ app }) => {
    await openScene(app, 'card-watch-idle', W1366);
    const r = await app.page.evaluate(() => {
      const rows = [...document.querySelectorAll('.fields .radiogroup .choice')];
      return { last: rows[rows.length - 1].getBoundingClientRect().bottom, footer: document.querySelector('.card-footer')!.getBoundingClientRect().top };
    });
    expect(r.last).toBeLessThanOrEqual(r.footer);
  });

  test('T37.4 720×520: [영상 보기] 다섯 점 모두 덮이지 않음', async ({ app }) => {
    await openScene(app, 'card-watch-idle', W720);
    const covered = await app.page.evaluate(() => {
      const b = [...document.querySelectorAll<HTMLElement>('.watch .stage button')][0];
      const r = b.getBoundingClientRect();
      const pts = [
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + 2, r.top + 2],
        [r.right - 2, r.top + 2],
        [r.left + 2, r.bottom - 2],
        [r.right - 2, r.bottom - 2],
      ];
      return pts.filter(([x, y]) => !b.contains(document.elementFromPoint(x, y))).length;
    });
    expect(covered).toBe(0);
  });

  test('T37.5 접었다 펴면 상자 아랫변 ≤ 바닥 줄 윗변, 이미 보였으면 스크롤 변화 0', async ({ app }) => {
    await openScene(app, 'card-watch-idle', W720);
    const summary = app.page.locator('.watch summary');
    await summary.click();
    // 접은 채 아래로 내려 상자 자리가 바닥 줄 아래로 가게 한다
    await app.page.evaluate(() => (document.querySelector<HTMLElement>('.main')!.scrollTop = 0));
    await summary.click();
    await frames(app.page);
    const r = await app.page.evaluate(() => ({
      bottom: document.querySelector('.watch .stage')!.getBoundingClientRect().bottom,
      footer: document.querySelector('.card-footer')!.getBoundingClientRect().top,
    }));
    expect(r.bottom).toBeLessThanOrEqual(r.footer + 0.5);
    // 이미 보이는 채로 접었다 펴면 움직이지 않는다
    await summary.click();
    const before = await app.page.evaluate(() => document.querySelector<HTMLElement>('.main')!.scrollTop);
    await summary.click();
    await frames(app.page);
    const after = await app.page.evaluate(() => document.querySelector<HTMLElement>('.main')!.scrollTop);
    expect(after).toBe(before);
  });

  test('T37.6 [영상 보기] 전에는 watch_open 0, video 없음(controls·autoplay 없음)', async ({ app }) => {
    await openScene(app, 'card-watch-idle', W1366);
    expect(await app.args('watch_open')).toHaveLength(0);
    await expect(app.page.locator('video')).toHaveCount(0);
  });

  test('T37.7 장면별 .watch 개수', async ({ app }) => {
    const want: Array<[string, number, number]> = [
      // 일반 VOD: 구간 줄과 미리보기가 함께 있다(app.md 구현 중 변경 985)
      ['card-watch-idle', 1, 1],
      ['card-rewind-default', 0, 1],
      ['card-not-own', 0, -1],
      ['x-card-partial-recording-nofree', 0, 0],
      // 소유권을 모르는 일반 VOD: 구간 줄은 숨기지 않고 꺼진 채다(DC-39)
      ['x-card-own-unknown', 0, 1],
    ];
    for (const [slug, watch, edit] of want) {
      await openScene(app, slug, W1366);
      await expect(app.page.locator('.watch'), slug).toHaveCount(watch);
      if (edit >= 0) await expect(app.page.getByRole('button', { name: t('range.edit.label') }), slug).toHaveCount(edit);
    }
  });

  test('T37.8 forced에서 상자 1px CanvasText 테두리', async ({ app }) => {
    await app.page.emulateMedia({ forcedColors: 'active' });
    await openScene(app, 'card-watch-idle', W1366);
    const b = await app.page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector('.watch .stage')!);
      return { w: cs.borderTopWidth, s: cs.borderTopStyle, bw: cs.borderBottomWidth };
    });
    expect(b).toEqual({ w: '1px', s: 'solid', bw: '1px' });
  });
});

test.describe('막힌 카드(DC-39)', () => {
  test('T39.1 x-card-watch-denied: 소유권 알림 1·미리보기 섹션·거부 알림 0·[받기]는 바닥 줄 보이는 이유', async ({ app }) => {
    await openScene(app, 'x-card-watch-denied', W1366);
    const card = app.page.locator('.video-card');
    await expect(card.locator('.ownership .notice')).toHaveCount(1);
    await expect(card.locator('.watch')).toHaveCount(0);
    await expect(card.locator('.card-body .notice')).toHaveCount(1);
    const btn = card.locator('.card-footer .btn-primary');
    await expect(btn).toHaveAttribute('aria-describedby', 'card-footer-reason');
    await expect(card.locator('#card-footer-reason')).toBeVisible();
    for (const el of await card.locator('.fields input').all()) await expect(el).toBeDisabled();
  });

  test('T39.4 card-not-own(1366×768): 알림은 메타 줄 아래·입력 위, 스크롤 0', async ({ app }) => {
    await openScene(app, 'card-not-own', W1366);
    const r = await app.page.evaluate(() => {
      const y = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      return { meta: y('.video-card .meta').bottom, notice: y('.video-card .ownership').top, noticeEnd: y('.video-card .ownership').bottom, fields: y('.video-card .fields').top, top: document.querySelector<HTMLElement>('.main')!.scrollTop };
    });
    expect(r.notice).toBeGreaterThanOrEqual(r.meta);
    expect(r.fields).toBeGreaterThanOrEqual(r.noticeEnd);
    expect(r.top).toBe(0);
  });
});

test('T40.2 card-worst: 화질 행 이름 + 설명에 크기 글자가 정확히 한 번', async ({ app }) => {
  await openScene(app, 'card-worst', W1366);
  const radios = app.page.locator('.fields .radiogroup input[type="radio"]');
  const n = await radios.count();
  for (let i = 0; i < n; i++) {
    const r = radios.nth(i);
    const size = (await r.locator('xpath=ancestor::label[1]').locator('.choice-trailing').textContent())!.trim();
    expect(size).not.toBe('');
    const name = await r.evaluate((e) => (e as HTMLInputElement).labels?.[0]?.textContent ?? '');
    const desc = (await r.getAttribute('aria-describedby')) ?? '';
    const text = `${name} ${desc}`;
    expect(text.split(size).length - 1, `${i}행 ${size}`).toBe(1);
    await expect(r).toHaveAccessibleName(new RegExp(size.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test.describe('이름 칸(DC-41)', () => {
  const conds: Cond[] = [
    W1366,
    W720,
    { name: '320×231', vp: { width: 320, height: 231 } },
    { name: '1366 크게', vp: { width: 1366, height: 768 }, scale: 'large' },
    { name: '1366 아주 크게', vp: { width: 1366, height: 768 }, scale: 'x-large' },
    { name: '320 아주 크게', vp: { width: 320, height: 231 }, scale: 'x-large' },
  ];
  for (const c of conds) {
    test(`T41.7 ${c.name}: 한 글자 지우기 → [원래 이름으로] → 되돌리기 왕복에서 입력칸 상자 차 0`, async ({ app }) => {
      await openScene(app, 'card-rewind-default', c);
      const input = app.page.getByRole('textbox', { name: t('filename.label') });
      const rect = () => input.evaluate((e) => {
        const r = e.getBoundingClientRect();
        const m = document.querySelector<HTMLElement>('.main')!.scrollTop;
        return { x: r.x, y: r.y + m, w: r.width, h: r.height };
      });
      const a = await rect();
      await input.focus();
      await app.page.keyboard.press('End');
      await app.page.keyboard.press('Backspace');
      const reset = app.page.getByRole('button', { name: t('filename.reset') });
      await expect(reset).toBeVisible();
      const b = await rect();
      await reset.click();
      await expect(app.page.locator('.fieldrow-actions .reset[data-vacant]')).toHaveCount(1);
      const d = await rect();
      expect(b).toEqual(a);
      expect(d).toEqual(a);
    });
  }

  // MV1 캡처 리뷰 1-1: 보통 글자 320(창 높이 256)에서 값 칸(입력칸 + 확장자)으로 50%를 재 입력칸이 약 40%인 채 [원래 이름으로] 자리가 옆에 남았다.
  // 입력칸 자체가 50% 이상이거나 동작이 아래 줄이어야 한다(DC-41-1 "이름 입력칸 내용 폭")
  for (const c of [
    { name: '320 아주 크게', vp: { width: 320, height: 231 }, scale: 'x-large' as const },
    { name: '320', vp: { width: 320, height: 256 } },
    { name: '420', vp: { width: 420, height: 520 } },
    { name: '560', vp: { width: 560, height: 520 } },
  ])
  test(`T41.8 ${c.name}: 칸 내용 폭 ≥ 카드 내용 폭 50% 또는 동작이 칸 아래 줄`, async ({ app }) => {
    await openScene(app, 'card-rewind-default', c);
    const r = await app.page.evaluate(() => {
      const input = document.querySelector<HTMLElement>('.fields input[type="text"], .fields input:not([type])')!;
      const row = input.closest('.fieldrow')!;
      const actions = row.querySelector('.fieldrow-actions')!.getBoundingClientRect();
      const body = document.querySelector('.video-card .card-body')!;
      const cs = getComputedStyle(body);
      const content = body.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const ir = input.getBoundingClientRect();
      // 같은 줄이면 값 칸 내용(입력칸·확장자)이 동작 칸과 겹치지 않는다(입력칸만 50%를 맞추고 확장자가 숨긴 단추 자리로 넘친 것, MV1 수정 중 발견)
      const tail = row.querySelector('.fieldrow-value')!.lastElementChild!.getBoundingClientRect();
      return { ratio: ir.width / content, below: actions.top >= ir.bottom - 0.5, overlap: Math.max(ir.right, tail.right) - actions.left };
    });
    expect(r.ratio >= 0.5 || r.below).toBe(true);
    if (!r.below) expect(r.overlap, '값 칸 내용이 동작 칸에 겹침').toBeLessThanOrEqual(0.5);
  });

  // 검증 v1 visual2-4·visual3-5: 아주 크게는 50% 밑일 때만 아래 줄로, 내려가면 줄 끝. 1366 아주 크게는 칸 옆이라 숨긴 단추 자리가 빈 줄을 만들지 않는다
  for (const c of [
    { name: '1366 아주 크게', vp: { width: 1366, height: 768 }, scale: 'x-large' as const, below: false },
    { name: '320 아주 크게', vp: { width: 320, height: 231 }, scale: 'x-large' as const, below: true },
  ]) {
    test(`DC-41-1 ${c.name}: 동작 칸은 50% 밑에서만 아래 줄, 내려가면 줄 끝·같은 줄이면 빈 줄 없음`, async ({ app }) => {
      await openScene(app, 'card-rewind-default', c);
      const r = await app.page.evaluate(() => {
        const input = document.querySelector<HTMLElement>('.fields input[type="text"], .fields input:not([type])')!;
        const row = input.closest('.fieldrow')!;
        const value = row.querySelector('.fieldrow-value')!.getBoundingClientRect();
        const actions = row.querySelector('.fieldrow-actions')!.getBoundingClientRect();
        const rr = row.getBoundingClientRect();
        return { below: actions.top >= value.bottom - 0.5, endGap: rr.right - actions.right, valueRatio: value.width / rr.width, rowBottom: rr.bottom, valueBottom: value.bottom };
      });
      expect(r.below, '아래 줄').toBe(c.below);
      expect(Math.abs(r.endGap), '줄 끝').toBeLessThanOrEqual(1);
      if (!c.below) {
        expect(r.valueRatio).toBeGreaterThanOrEqual(0.5);
        // 같은 줄: 숨긴 단추 자리가 칸 밑에 높이를 남기지 않는다(행 아래끝 = 값 줄 아래끝, 도움말 줄 없음)
        expect(Math.abs(r.rowBottom - r.valueBottom)).toBeLessThanOrEqual(1);
      }
    });
  }
});

// 검증 v1 visual3-7: 아주 크게 + 카드 + 토스트에서 목록 머리의 sr-only 글(position: absolute)이 스크롤 영역(.main) 밖 문서 기준으로 놓여
// 문서가 484px 넘쳤다(창 전체가 위로 밀려 머리 줄·주소 줄이 사라질 수 있음). 스크롤 영역이 절대 위치 자손을 품어 문서는 넘치지 않는다
for (const c of [W1366, { name: '1366 아주 크게', vp: { width: 1366, height: 768 }, scale: 'x-large' as const }, { name: '320 아주 크게', vp: W320.vp, scale: 'x-large' as const }]) {
  test(`문서는 넘치지 않는다(x-card-toast, ${c.name})`, async ({ app }) => {
    await openScene(app, 'x-card-toast', c);
    const doc = await app.page.evaluate(() => {
      const se = document.scrollingElement as HTMLElement;
      return { sh: se.scrollHeight, ch: se.clientHeight, sw: se.scrollWidth, cw: se.clientWidth };
    });
    expect(doc.sh, '문서 세로').toBeLessThanOrEqual(doc.ch);
    expect(doc.sw, '문서 가로').toBeLessThanOrEqual(doc.cw);
  });
}

// 검증 v1 MV1 하네스(x-card-toast w720 focus-obscured): 붙은 바닥 줄은 토스트가 뜬 동안 스크롤 영역 아래 안쪽 여백 위에 붙고 토스트는
// 그 위에 뜬다. 포커스 여백(scroll-padding-bottom)이 여백을 빼먹어 Tab으로 간 화질 선택지가 토스트 아래 20px 띠에 쉬어 가려졌다.
// 여백이 토스트 위끝까지 덮는다(+ 가장자리 하나)
test('카드 + 토스트: 아래 포커스 여백이 토스트 위끝 위까지 덮는다(720×520)', async ({ app }) => {
  await openScene(app, 'x-card-toast', W720);
  const r = await app.page.evaluate(() => {
    const m = document.querySelector<HTMLElement>('.main')!;
    const toast = document.querySelector('.toast-card')!.getBoundingClientRect();
    return { spb: parseFloat(getComputedStyle(m).scrollPaddingBottom), need: m.getBoundingClientRect().bottom - toast.top };
  });
  expect(r.spb).toBeGreaterThanOrEqual(r.need);
});

// 검증 v1 visual-1(decisions 개정 22): 업데이트 배너도 DC-60 ⑭ 높이 상한 B = 창 높이 − 툴바 아래끝 − control-h − edge. 넘치면 배너 자리가
// 스크롤하고, 배너가 밀어낸 본문 포커스(주소 칸)는 창 안이다(2.4.11 offscreen-at-rest)
// 업데이트 실패 배너(updateFailed)도 같은 상한이다(MV1 리뷰 D6): 실패 장면은 누른 단추에 포커스가 남으므로 주소 칸으로 옮겨 본문 포커스 갈래를 본다
for (const slug of ['x-update-downloading', 'x-update-downloading-bytes', 'x-update-failed', 'x-update-untrusted']) {
  for (const c of [{ name: '320×231 아주 크게', vp: W320.vp, scale: 'x-large' as const }, W1366]) {
    test(`업데이트 배너 높이 상한·포커스 창 안(${slug}, ${c.name})`, async ({ app }) => {
      await openScene(app, slug, c);
      if (slug === 'x-update-failed' || slug === 'x-update-untrusted') await app.page.locator('#url-input').focus();
      await frames(app.page);
      await frames(app.page);
      const r = await app.page.evaluate(() => {
        const slot = document.querySelector<HTMLElement>('[data-banner-slot]')!;
        const bar = document.querySelector('.toolbar')!.getBoundingClientRect();
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--control-h);width:var(--edge)';
        document.body.append(probe);
        const pr = probe.getBoundingClientRect();
        probe.remove();
        const cap = Math.floor(innerHeight - bar.bottom - pr.height - pr.width);
        const a = document.activeElement as HTMLElement;
        const ar = a.getBoundingClientRect();
        return {
          cap,
          h: slot.getBoundingClientRect().height,
          overflow: slot.hasAttribute('data-overflow'),
          scrolls: getComputedStyle(slot).overflowY,
          focus: a.id,
          inView: ar.top >= bar.bottom - 0.5 && ar.bottom <= innerHeight + 0.5,
        };
      });
      expect(r.h).toBeLessThanOrEqual(r.cap + 1);
      if (r.overflow) expect(r.scrolls).toBe('auto');
      expect(r.focus).toBe('url-input');
      expect(r.inView).toBe(true);
    });
  }
}

// MV1 리뷰 D6, app.md 351 ④ (나): 포커스가 배너 안(누른 [지금 업데이트]·[다시 시도]·[업데이트 확인])이면 상한을 두지 않는다. 상한 안 스크롤이면
// 단추만 맞춰지고 같은 배너의 진행·실패 글(막힌 이유)이 칸 밖으로 잘렸다. 배너 칸은 max-height 없음·넘침 없음이고 포커스 단추는 창 안이다
for (const slug of ['x-update-installing', 'x-update-failed', 'x-update-untrusted']) {
  test(`업데이트 배너 안 포커스면 상한 없음(${slug}, 320×231 아주 크게)`, async ({ app }) => {
    await openScene(app, slug, { name: '320×231 아주 크게', vp: W320.vp, scale: 'x-large' });
    await frames(app.page);
    await frames(app.page);
    const r = await app.page.evaluate(() => {
      const slot = document.querySelector<HTMLElement>('[data-banner-slot]')!;
      const a = document.activeElement as HTMLElement;
      const ar = a.getBoundingClientRect();
      const bar = document.querySelector('.toolbar')!.getBoundingClientRect();
      return {
        inside: slot.contains(a) && a !== slot,
        maxH: getComputedStyle(slot).maxHeight,
        overflow: slot.hasAttribute('data-overflow'),
        clipped: slot.scrollHeight > slot.clientHeight + 1,
        inView: ar.top >= bar.bottom - 0.5 && ar.bottom <= innerHeight + 0.5,
      };
    });
    expect(r.inside, '포커스가 배너 안').toBe(true);
    expect(r.maxH).toBe('none');
    expect(r.overflow).toBe(false);
    expect(r.clipped, '배너 칸 안에서 잘린 내용').toBe(false);
    expect(r.inView, '포커스 단추 창 안').toBe(true);
  });
}

// UI 개편 DC-26 ② T26.7: 생방송만 다루는 대화상자(D2 생방송 분기·D8·받는 것이 모두 생방송인 D1)에는 '다운로드' 낱말이 없고 '녹화'가 있다
for (const slug of ['x-d2-live', 'dialog-d8', 'x-d1-live-all']) {
  test(`T26.7 ${slug}: 대화상자에 다운로드 낱말 0, 녹화 ≥ 1`, async ({ app }) => {
    await openScene(app, slug, W1366);
    const dialog = app.page.getByRole('alertdialog');
    await expect(dialog).toHaveCount(1);
    const text = (await dialog.textContent()) ?? '';
    expect(text).not.toContain('다운로드');
    expect(text).toContain('녹화');
  });
}
