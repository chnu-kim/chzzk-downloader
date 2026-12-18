// B6 비정상 종료 안내(f1 F1-M4): AC-F1-12(기록 주입 → B6 → 복사(가짜 클립보드 == 빌더 출력, 토스트 0, 라벨 2초 복귀) →
// [×] → 새로고침 → B6 없음 / [×] 없이 새로고침 → B6 있음), AC-F1-13(비정상 기록 + interrupted 2 → B1 먼저, B1 닫으면 B6),
// AC-F1-15(B6 장면 axe 0, 720×520에서 동작 줄 넘침 0·대상 크기 통과). D10 선택 뒤 보내기 단추 0은 D10이 생기는 F2-M4 몫이다.
// 크래시 기록은 `app_info.crashNotice`로 넣는다(가짜 백엔드는 [×] 확인만 sessionStorage에 남겨 새로고침을 견딘다).
import type { Page } from '@playwright/test';
import type { AuthStatusDto, CrashNoticeDto } from '../src/lib/bindings';
import { job } from '../src/test/jobFixtures';
import { COPIED_LABEL_MS, t, tRegex } from './copy';
import { expect, test } from './fixtures';

const signedIn: AuthStatusDto = {
  state: 'signedIn',
  channelId: null,
  channelName: '테스트 채널',
  reason: null,
  pending: null,
  offline: null,
  verifiedAt: 1_767_322_800,
  canReconnect: false,
  isAdmin: false,
  delegatedChannels: [],
  delegationsCheckedAt: null,
};

const AT = 1_767_322_800;
const PANIC: CrashNoticeDto = {
  crash: { exit: 'panic', panickedAt: AT, location: 'crates/shell/src/app.rs:42' },
  acknowledged: false,
  send: 'pending',
  autoEligible: true,
};

const title = (p: Page) => p.getByText(t('crash.banner.title'), { exact: true });
const banner = (p: Page) => p.locator('.notice-banner');
const close = (p: Page) => banner(p).getByRole('button', { name: t('common.close') });

/** 받은 글을 남기는 가짜 클립보드(새로고침 뒤에도 같은 가짜가 걸린다) */
async function fakeClipboard(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (s: string) => (w.__copied.push(s), Promise.resolve()) },
    });
  });
}

async function reload(page: Page) {
  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
}

test('AC-F1-12: B6 → 복사(빌더 출력·토스트 0·라벨 2초) → [×] 없이 새로고침 → 남음 → [×] → 새로고침 → 없음, 흔적 줄은 남는다', async ({ app }) => {
  const { page } = app;
  await fakeClipboard(page);
  await app.open({ auth: signedIn, info: { crashNotice: PANIC } });
  await expect(title(page)).toBeVisible();
  await expect(banner(page).getByText(t('crash.banner.body.local'))).toBeVisible();
  await app.axe('B6');

  // 복사: 라벨 전환, 토스트 0, 클립보드 = kind: crash 빌더 출력(환경 줄은 가짜 백엔드 INFO, 시각 줄만 누른 시각)
  await banner(page).getByRole('button', { name: t('action.copyReport') }).click();
  await expect(banner(page).getByRole('button', { name: t('action.copied') })).toBeVisible();
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toHaveLength(1);
  const lines = copied[0].split('\n');
  expect(lines.slice(0, -1)).toEqual([
    'kind: crash',
    'app: 0.0.0-e2e (core 0.0.0-e2e)',
    'os: linux ubuntu 22.04 (x86_64)',
    'webview: 2.44.0',
    'exit: panic',
    `panickedAt: ${new Date(AT * 1000).toISOString()}`,
    'location: crates/shell/src/app.rs:42',
  ]);
  expect(lines.at(-1)).toMatch(/^time: \d{4}-\d\d-\d\dT/);
  // 2초 뒤 라벨이 돌아온다. 복사는 확인이 아니라 B6는 남는다
  await expect(banner(page).getByRole('button', { name: t('action.copyReport') })).toBeVisible({ timeout: COPIED_LABEL_MS + 2000 });
  await expect(title(page)).toBeVisible();
  expect(await app.cmds()).not.toContain('acknowledge_crash');

  // [×] 없이 새로고침 → 다시 후보
  await reload(page);
  await expect(title(page)).toBeVisible();

  // [×] → 사라짐 → 새로고침해도 없음
  await close(page).click();
  await expect(title(page)).toHaveCount(0);
  expect(await app.cmds()).toContain('acknowledge_crash');
  await reload(page);
  await expect(page.getByLabel(t('url.label'), { exact: true })).toBeVisible();
  await expect(title(page)).toHaveCount(0);

  // 확인한 뒤에도 설정 › 정보 흔적 줄은 남는다(7일, 확인과 무관)
  await page.getByRole('button', { name: t('header.settings') }).click();
  await expect(page.getByText(tRegex('crash.trace'))).toBeVisible();
  await app.axe('정보 절 흔적 줄');
});

test('AC-F1-13: 비정상 기록 + interrupted 2 → B1 먼저, B1 닫으면 B6', async ({ app }) => {
  const { page } = app;
  await app.open({
    auth: signedIn,
    info: { crashNotice: PANIC },
    jobs: [job(1, { status: 'interrupted', title: '하나', partialBytes: 1024 }), job(2, { status: 'interrupted', title: '둘', partialBytes: 1024 })],
  });
  await expect(banner(page).getByText(t('banner.interrupted', { n: 2 }), { exact: true })).toBeVisible();
  await expect(title(page)).toHaveCount(0);
  await close(page).click();
  await expect(title(page)).toBeVisible();
  await expect(banner(page).getByText(t('banner.interrupted', { n: 2 }), { exact: true })).toHaveCount(0);
  // B1 [×]는 B6 확인이 아니다
  expect(await app.cmds()).not.toContain('acknowledge_crash');
});

for (const textScale of ['default', 'x-large'] as const) {
  test(`AC-F1-15: 720×520 글자 ${textScale}에서 B6 동작 줄 넘침 0·대상 크기 24 이상·제목 한 줄·axe 0`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 720, height: 520 });
    await app.open({ auth: signedIn, info: { crashNotice: PANIC, crashReportAuto: textScale === 'x-large' }, settings: { textScale } });
    await expect(title(page)).toBeVisible();
    const m = await banner(page).evaluate((b) => {
      const box = b.getBoundingClientRect();
      const buttons = [...b.querySelectorAll('button')].map((x) => x.getBoundingClientRect());
      return {
        bannerFits: box.left >= 0 && box.right <= innerWidth + 0.5,
        buttonsInside: buttons.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5),
        minSide: Math.min(...buttons.flatMap((r) => [r.width, r.height])),
        docOver: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        mainOver: (document.querySelector('.main')?.scrollWidth ?? 0) - (document.querySelector('.main')?.clientWidth ?? 0),
        titleLines: (() => {
          const el = b.querySelector('.notice-title') as HTMLElement;
          const r = document.createRange();
          r.selectNodeContents(el);
          return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
        })(),
      };
    });
    expect(m.bannerFits, `${textScale}: 배너가 열 안`).toBe(true);
    expect(m.buttonsInside, `${textScale}: 동작 단추가 배너 안`).toBe(true);
    expect(m.minSide, `${textScale}: 대상 크기`).toBeGreaterThanOrEqual(24);
    expect([m.docOver, m.mainOver], `${textScale}: 가로 넘침 0`).toEqual([0, 0]);
    // C-f1-1: 720×520·글자 아주 크게에서도 제목 1줄
    expect(m.titleLines, `${textScale}: 제목 한 줄`).toBe(1);
    await app.axe(`B6 720×520 ${textScale}`);
  });
}
