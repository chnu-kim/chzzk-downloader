// 모두 받은 뒤 동작(f6, UI 개편 F6-M4): 목록 제목 줄 Select·D9 카운트다운. 가짜 백엔드는 셸 셈을 흉내 내되 프런트가 보고한
// 보인 시간(countdown_visible)만 센다(DC-73). 시간은 page.clock으로 흘린다.
//   AC-F6-15 키보드로 고르기·되돌리기, [더 기다리기] 리셋, 창 비활성 경고 OS 알림 1회(알림 종류 전부 끔에도), axe
//   AC-F6-08 카운트다운 중 새 받기 → 닫힘·실행 0·선택 유지
//   T73.6 다른 대화상자를 연 채 발동 → 60초 뒤 실행 0, 그 대화상자를 닫음 → D9 보임 → 30초 뒤 실행 1
import { resolved } from '../src/test/fixtures';
import { job, prog } from '../src/test/jobFixtures';
import { t } from './copy';
import { expect, openWithJobs, test } from './fixtures';
import { activeOption, listOf, pick } from './select';
import type { Page } from '@playwright/test';

const select = (page: Page) => page.getByRole('combobox', { name: t('afterDone.label') });
/** 목록 제목 줄은 작업이 있어야 선다. 멈춘 작업 하나라 [완료 항목 지우기]는 없다 */
const jobs = [job(9, { title: '멈춘 영상', status: 'paused', partialBytes: 1_288_490_189 })];
const d9 = (page: Page) => page.getByRole('alertdialog', { name: t('dialog.afterDoneShutdown.title') });

test('키보드만으로 고르고 되돌리며, 상태 줄이 따라온다(AC-F6-15)', async ({ app }) => {
  const { page } = app;
  await openWithJobs(app, { jobs });
  const sel = select(page);
  await expect(sel).toHaveText(t('afterDone.none'));
  // Tab으로 닿는다(사양 F6 (1) 키보드): 목록 제목(프로그램 초점만 받는 머리)에서 Tab 한 번이 Select다(완료 작업이 없어 [완료 항목 지우기] 없음).
  // Select에 tabindex=-1이 붙거나 제목 줄이 inert 층에 들어가면 여기서 빨개진다(F6-M4 리뷰 D6)
  await page.getByRole('heading', { name: t('list.title'), exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(sel).toBeFocused();
  // 여는 것도 움직이는 것도 값을 바꾸지 않는다: 끄기를 지나가다 고르는 일이 없다(ADR-0804)
  await page.keyboard.press('ArrowDown');
  await expect(listOf(sel)).toBeVisible();
  await page.keyboard.press('End');
  await expect(await activeOption(sel)).toHaveText(t('afterDone.shutdown'));
  await expect(sel).toHaveText(t('afterDone.none'));
  await page.keyboard.press('ArrowUp');
  await expect(await activeOption(sel)).toHaveText(t('afterDone.sleep'));
  await app.axe('목록 제목 줄 Select 펼침');
  expect(await app.args('set_after_action')).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(sel).toHaveText(t('afterDone.sleep'));
  await expect(page.getByText(t('afterDone.status.sleep'))).toBeVisible();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(sel).toHaveText(t('afterDone.shutdown'));
  await expect(page.getByText(t('afterDone.status.shutdown'))).toBeVisible();
  await page.keyboard.press('Home');
  await page.keyboard.press('Tab');
  await expect(sel).toHaveText(t('afterDone.none'));
  await expect(sel).not.toBeFocused();
  await expect(page.getByText(t('afterDone.status.shutdown'))).toHaveCount(0);
  expect((await app.args('set_after_action')).map((a) => (a as { choice: string }).choice)).toEqual(['sleep', 'shutDown', 'nothing']);
  await app.axe('목록 제목 줄 Select');
});

test('고를 수 없는 항목은 꺼진 채 보이고 이유 줄이 설명이다(macOS 가짜, AC-F6-02)', async ({ app }) => {
  const { page } = app;
  await openWithJobs(app, { jobs, platform: 'macos', afterAction: { sleep: 'notVerified', shutDown: 'notVerified' } });
  const sel = select(page);
  await expect(sel).toHaveAccessibleDescription(t('platform.mac.afterDoneReason'));
  await sel.focus();
  await page.keyboard.press('Enter');
  const off = listOf(sel).getByRole('option', { disabled: true });
  await expect(off).toHaveText([t('afterDone.sleep'), t('afterDone.shutdown')]);
  await page.keyboard.press('ArrowDown');
  await expect(await activeOption(sel)).toHaveText(t('afterDone.none'));
  // aria-disabled라 Playwright가 켜질 때까지 기다린다: 기다리지 않고 누른다
  await off.first().click({ force: true });
  await expect(listOf(sel)).toBeVisible();
  await expect(sel).toHaveText(t('afterDone.none'));
  expect(await app.args('set_after_action')).toEqual([]);
  // 꺼진 선택지의 글자색은 흐린 글자 토큰이다(opacity 아님, DC-F6.1, F6-M4 리뷰 D4)
  const look = await listOf(sel).evaluate((s) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--fg-disabled)';
    document.body.append(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    const o = s.querySelector('[aria-disabled="true"]')!;
    const on = s.querySelector('[role="option"]:not([aria-disabled])')!;
    return { want, got: getComputedStyle(o).color, opacity: getComputedStyle(o).opacity, enabled: getComputedStyle(on).color };
  });
  expect(look.got).toBe(look.want);
  expect(look.opacity).toBe('1');
  expect(look.enabled).not.toBe(look.want);
  await app.axe('고를 수 없는 항목');
});

test('D9: [더 기다리기]는 30초로 되돌리고, 창이 비활성이면 경고 OS 알림 하나(알림 종류 전부 꺼도), 30초가 차면 실행 1(AC-F6-15)', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await openWithJobs(app, { jobs, afterAction: { choice: 'shutDown' }, settings: { notifyCompleted: false, notifyProblems: false } });
  await app.ctl((c) => c.windowFocus(false), null);
  expect(await app.ctl((c) => c.fireAfterAction(), null)).toBe(true);
  const d = d9(page);
  await expect(d).toBeVisible();
  await expect(d.getByRole('button', { name: t('dialog.afterDone.keep') })).toBeFocused();
  await expect(d).toContainText(t('dialog.afterDoneShutdown.body', { time: '30초' }));
  expect(await app.ctl((c) => c.afterActionNotified(), null)).toEqual(['NOTIFY_AFTER_DONE_SHUTDOWN_TITLE']);
  await app.axe('D9');
  await page.clock.runFor(21_000);
  await expect(d).toContainText(t('dialog.afterDoneShutdown.body', { time: '9초' }));
  await d.getByRole('button', { name: t('dialog.afterDone.extend') }).click();
  await page.clock.runFor(1_000);
  await expect(d).toContainText(t('dialog.afterDoneShutdown.body', { time: '29초' }));
  // 낭독은 누른 순간 한 번(C-f6-15 연장). 매초 바뀌는 본문은 읽지 않는다
  const polite = page.locator('[data-live-announcer] [aria-live="polite"]');
  await expect(polite).toHaveText(t('a11y.afterDone.extended', { time: '30초' }));
  await page.clock.runFor(5_000);
  await expect(polite).toHaveText(t('a11y.afterDone.extended', { time: '30초' }));
  await page.clock.runFor(20_000);
  expect(await app.ctl((c) => c.afterActionExecuted(), null)).toEqual([]);
  await page.clock.runFor(6_000);
  await expect(d).toBeHidden();
  expect(await app.ctl((c) => c.afterActionExecuted(), null)).toEqual(['shutDown']);
  // 실행 뒤 선택은 아무것도 안 하기
  await expect(select(page)).toHaveText(t('afterDone.none'));
  // 경고 알림은 한 번뿐
  expect(await app.ctl((c) => c.afterActionNotified(), null)).toHaveLength(1);
});

test('D9: Esc는 켜 두기와 같고(실행 0) 선택은 아무것도 안 하기로, 창이 활성이면 OS 알림 0', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await openWithJobs(app, { jobs, afterAction: { choice: 'shutDown' } });
  await app.ctl((c) => c.fireAfterAction(), null);
  await expect(d9(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(d9(page)).toBeHidden();
  await page.clock.runFor(60_000);
  expect(await app.ctl((c) => c.afterActionExecuted(), null)).toEqual([]);
  expect(await app.ctl((c) => c.afterActionNotified(), null)).toEqual([]);
  await expect(select(page)).toHaveText(t('afterDone.none'));
});

test('카운트다운 중 새 받기가 들어오면 닫히고 실행 0·선택 유지·상태 줄 보임(AC-F6-08)', async ({ app }) => {
  const { page } = app;
  const r = resolved();
  await page.clock.install();
  await openWithJobs(app, { jobs, afterAction: { choice: 'shutDown' }, resolve: { [r.url]: r } });
  await app.ctl((c) => c.fireAfterAction(), null);
  await expect(d9(page)).toBeVisible();
  await page.clock.runFor(10_000);
  // 앱 밖에서 들어온 받기(예약 시작·명령줄과 같이 셸이 남은 일을 다시 1로 만든다)
  await page.evaluate(
    (req) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__.invoke('enqueue', { req }),
    {
      url: r.url,
      content: r.content,
      title: r.meta.title,
      channelName: r.meta.channelName,
      channelId: r.meta.channelId,
      qualityId: 'q1080',
      qualityLabel: '1080p',
      expectedKind: 'liveRewindHls',
      folder: null,
      fileName: r.suggestedFileName,
      onExisting: 'skip',
      restart: false,
    },
  );
  await expect(d9(page)).toBeHidden();
  await page.clock.runFor(60_000);
  expect(await app.ctl((c) => c.afterActionExecuted(), null)).toEqual([]);
  await expect(select(page)).toHaveText(t('afterDone.shutdown'));
  await expect(page.getByText(t('afterDone.status.shutdown'))).toBeVisible();
});

test('다른 대화상자가 열린 채 발동하면 보이지 않은 동안은 세지 않는다(T73.6)', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await openWithJobs(app, {
    afterAction: { choice: 'shutDown' },
    jobs: [job(1, { title: '받는 중인 영상', status: 'running', progress: prog(), partialBytes: 2_469_606_195 })],
  });
  // D2(받기 취소 확인)를 연다
  await page.getByRole('button', { name: t('a11y.cancelJob', { title: '받는 중인 영상' }) }).first().click();
  const d2 = page.getByRole('alertdialog', { name: t('dialog.cancel.title') });
  await expect(d2).toBeVisible();
  await app.ctl((c) => c.fireAfterAction(), null);
  await page.clock.runFor(60_000);
  expect(await app.ctl((c) => c.afterActionExecuted(), null)).toEqual([]);
  await expect(d9(page)).toHaveCount(0);
  // D2를 닫으면 D9가 맨 앞에 보이고, 그때부터 30초
  await page.keyboard.press('Escape');
  await expect(d9(page)).toBeVisible();
  await page.clock.runFor(29_000);
  expect(await app.ctl((c) => c.afterActionExecuted(), null)).toEqual([]);
  await page.clock.runFor(2_000);
  expect(await app.ctl((c) => c.afterActionExecuted(), null)).toEqual(['shutDown']);
});

test('잠재우기가 실패하면 Select 아래 안내가 뜨고 [✕]로 닫히며, 다시 고르면 사라진다(C-f6-13, F6-M4 리뷰 D2)', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await openWithJobs(app, {
    afterAction: { choice: 'sleep', fail: true },
    jobs: [job(2, { title: '받은 영상', status: 'completed', finalBytes: 1_234_567_890 })],
  });
  await app.ctl((c) => c.fireAfterAction(), null);
  const d = page.getByRole('alertdialog', { name: t('dialog.afterDoneSleep.title') });
  await expect(d).toBeVisible();
  await page.clock.runFor(31_000);
  await expect(d).toBeHidden();
  expect(await app.ctl((c) => c.afterActionExecuted(), null)).toEqual(['sleep']);
  const alert = page.getByRole('alert').filter({ hasText: t('afterDone.failed.sleep') });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(t('afterDone.failed.body'));
  // 자리: 제목 줄(Select) 아래, 첫 그룹 위
  const sb = (await select(page).boundingBox())!;
  const ab = (await alert.boundingBox())!;
  expect(ab.y).toBeGreaterThanOrEqual(sb.y + sb.height);
  await app.axe('실행 실패 안내');
  await page.locator('.notice').filter({ has: alert }).getByRole('button', { name: t('common.close') }).click();
  await expect(alert).toHaveCount(0);
  // 다시 실패시키고 이번에는 Select를 다시 고르면 사라진다
  await pick(select(page), t('afterDone.sleep'));
  await app.ctl((c) => c.fireAfterAction(), null);
  await expect(d).toBeVisible();
  await page.clock.runFor(31_000);
  await expect(alert).toBeVisible();
  await pick(select(page), t('afterDone.shutdown'));
  await expect(alert).toHaveCount(0);
});
