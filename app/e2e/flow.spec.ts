// 받기 흐름(docs/design/cicd.md §6 "웹 E2E"): URL → 다운로드 창 → 목록에 넣기 → 진행 → 일시정지 → 이어받기 → 완료 → 지우기(되돌리기 창) → 확정.
// 가짜 백엔드는 시간을 쓰지 않으므로 상태 변화는 테스트가 window.__e2e로 하나씩 일으킨다.
// 화면 글자는 모두 e2e/copy.ts(copy deck)에서 가져온다: 리터럴은 고정 데이터의 제목뿐이다.
import { resolved } from '../src/test/fixtures';
import { job, prog } from '../src/test/jobFixtures';
import { t, tRegex } from './copy';
import { expect, openDownload, openJobs, openWithJobs, test } from './fixtures';
import { jobRowName } from '../src/test/jobRow';
import { expectBlocked, expectName, expectReady, folderOf, goOf, nameAreaOf, nameRowOf, pickRow, qualityOf, whenOf, windowOf } from './window';

const GB = 1024 ** 3;

test('주소를 불러와 받고, 멈췄다 이어받아 끝까지 받는다', async ({ app }) => {
  const r = resolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await expect(page.getByText(t('list.empty.title'))).toBeVisible();
  await app.axe('빈 홈');

  // 불러오기 → 다운로드 창
  const dialog = await openDownload(app, r.url);
  await expect(dialog).toHaveAccessibleName(r.meta.title);
  await expect(dialog.locator('.meta')).toContainText(t('kind.replay'));
  await expect(qualityOf(page)).toContainText('1080p');
  await expect(whenOf(page)).toContainText(t('download.when.now'));
  await expect(folderOf(page)).toBeVisible();
  await expectName(page, `${r.suggestedFileName}.mp4`);
  // 이름 검사가 끝나 [다운로드]가 활성(aria-disabled 없음)으로 바뀐 뒤에 본다: 전환 중 색 대비를 피한다
  await expectReady(page);
  await app.axe('다운로드 창');

  // 720p를 골라 받는다
  await pickRow(qualityOf(page), '720p');
  await expect(qualityOf(page)).toContainText('720p');
  await expectReady(page);
  await goOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);
  await expect(page.locator('.notice-toast')).toContainText(t('card.added'));
  const enq = await app.args('enqueue');
  expect(enq).toEqual([
    {
      req: {
        url: r.url,
        content: r.content,
        title: r.meta.title,
        channelName: r.meta.channelName,
        channelId: r.meta.channelId,
        qualityId: 'q720',
        qualityLabel: '720p',
        expectedKind: 'liveRewindHls',
        folder: null,
        fileName: r.suggestedFileName,
        onExisting: 'skip',
        restart: false,
        // 최근 영상 둘째 줄의 날짜: 방송 시작 시각이 있으면 그것(meta.liveOpenDate ?? meta.publishDate)
        contentDate: r.meta.liveOpenDate,
      },
    },
  ]);
  await openJobs(app);
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item).toBeVisible();
  await expect(item).toContainText(t('job.queuedNext'));

  // 진행
  await app.ctl((c, gb) => c.progress(1, 1 * gb, 4 * gb), GB);
  await expect(item).toContainText(t('job.phase.downloading'));
  await expect(item.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  await app.axe('받는 중');

  // 일시정지 → 이어받기
  await item.getByRole('button', { name: t('action.pause') }).click();
  await expect(item).toContainText(t('job.status.paused'));
  await item.getByRole('button', { name: t('action.resume') }).click();
  await expect(item).toContainText(t('job.queuedNext'));
  const acts = await app.ctl((c) => c.calls.filter((x) => ['pause_job', 'resume_job'].includes(x.cmd)), null);
  expect(acts).toEqual([
    { cmd: 'pause_job', args: { id: 1 } },
    { cmd: 'resume_job', args: { id: 1, restart: false } },
  ]);

  // 끝까지 → 홈에서는 완료 토스트 없이 행 상태만 → 완료 항목 지우기
  await app.ctl((c, gb) => c.progress(1, 3 * gb, 4 * gb), GB);
  await app.ctl((c, gb) => c.complete(1, 4 * gb), GB);
  await expect(item).toContainText(tRegex('job.completed'));
  await expect(page.locator('.notice-toast').getByText(t('toast.completed', { title: r.meta.title }))).toHaveCount(0);
  await app.axe('완료');

  // [완료 항목 지우기]는 숨기고 되돌리기 토스트를 준다. 지금 지우지 않는다(clear_finished도 부르지 않는다)
  await page.getByRole('button', { name: t('list.clearFinished') }).click();
  await expect(item).toBeHidden();
  const toast = page.locator('.notice-toast').filter({ hasText: t('toast.removedMany', { n: 1 }) });
  await expect(toast).toBeVisible();
  await expect(toast.getByRole('button', { name: t('action.undo') })).toBeVisible();
  expect(await app.args('remove_job')).toEqual([]);
  // 다운로드해 본 사람에게는 처음 안내 대신 한 줄이다
  await expect(page.getByText(t('list.cleared'))).toBeVisible();

  // 토스트를 [×]로 닫으면 숨긴 id마다 remove_job으로 확정한다
  await toast.getByRole('button', { name: t('common.close') }).click();
  await expect.poll(() => app.args('remove_job')).toEqual([{ id: 1 }]);
  expect(await app.cmds()).not.toContain('clear_finished');
});

test('지운 항목은 [되돌리기]로 돌아오고 그때는 remove_job을 부르지 않는다', async ({ app }) => {
  const r = resolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openDownload(app, r.url);
  await expectReady(page);
  await goOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);
  await openJobs(app);
  await app.ctl((c, gb) => c.complete(1, 4 * gb), GB);
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  await expect(item).toContainText(tRegex('job.completed'));

  await page.getByRole('button', { name: t('list.clearFinished') }).click();
  await expect(item).toBeHidden();
  const toast = page.locator('.notice-toast').filter({ hasText: t('toast.removedMany', { n: 1 }) });
  await toast.getByRole('button', { name: t('action.undo') }).click();
  // 목록이 비어 막대째 사라졌었다: 접힌 채 돌아온다
  await openJobs(app);
  await expect(item).toBeVisible();
  await expect(toast).toHaveCount(0);
  expect(await app.args('remove_job')).toEqual([]);
});

test('파일 이름을 비우면 [다운로드]의 설명이 이름 칸 안내 문장이다', async ({ app }) => {
  const r = resolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openDownload(app, r.url);
  await expectReady(page);
  await nameRowOf(page).click();
  await nameAreaOf(page).fill('');
  await expectBlocked(page);
  await expect(goOf(page)).toHaveAccessibleDescription(t('filename.empty.help'));
  await app.axe('빈 파일 이름');
});

test('받는 중인 작업을 취소하면 확인(D2)을 거쳐 목록에서 지운다', async ({ app }) => {
  const r = resolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openDownload(app, r.url);
  await expectReady(page);
  await goOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);
  await openJobs(app);
  await app.ctl((c, gb) => c.progress(1, 1 * gb, 4 * gb), GB);
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  // 받은 부분(.part)이 있으면 크기와 무관하게 danger [취소]가 확인을 연다
  await item.getByRole('button', { name: t('a11y.cancelJob', { title: r.meta.title }), exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: t('dialog.cancel.title', { title: r.meta.title }) });
  await expect(dialog).toBeVisible();
  // 받는 중이라 안전한 쪽([계속 받기])이 오른쪽 끝·첫 포커스다
  await expect(dialog.getByRole('button', { name: t('dialog.cancel.keepRunning') })).toBeFocused();
  await app.axe('취소 확인');
  await dialog.getByRole('button', { name: t('dialog.cancel.confirm') }).click();
  await expect(item).toBeHidden();
  expect(await app.args('remove_job')).toEqual([{ id: 1 }]);
});

test('받은 바이트가 없는 작업은 확인 없이 바로 취소한다', async ({ app }) => {
  const r = resolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openDownload(app, r.url);
  await expectReady(page);
  await goOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);
  await openJobs(app);
  const item = page.getByRole('article', { name: jobRowName(r.meta.title) });
  await item.getByRole('button', { name: t('a11y.cancelJob', { title: r.meta.title }), exact: true }).click();
  await expect(item).toBeHidden();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(await app.args('remove_job')).toEqual([{ id: 1 }]);
});

test('같은 이름의 파일이 있으면 번호를 붙이거나, 덮어쓰기는 확인(D7)을 거친다', async ({ app }) => {
  const r = resolved();
  const { page } = app;
  await app.open({
    resolve: { [r.url]: r },
    outputs: { [r.suggestedFileName]: { exists: true, freeFileName: `${r.suggestedFileName} (1)` } },
  });
  const card = await openDownload(app, r.url);
  await expect(card.getByText(t('conflict.exists'))).toBeVisible();
  // 경고는 알림(role=alert)이 아니다
  await expect(card.getByRole('alert').filter({ hasText: t('conflict.exists') })).toHaveCount(0);
  await expect(card.getByRole('radio', { name: t('conflict.number') })).toBeChecked();
  await app.axe('같은 이름 경고');
  // 같은 이름 알림의 [열기]는 기존 파일(check_output이 돌려준 경로)을 한 번 연다(DC-70 70.1)
  const existingNotice = card.locator('.notice').filter({ hasText: t('conflict.exists') });
  await existingNotice.getByRole('button', { name: t('action.openFile'), exact: true }).click();
  await expect.poll(() => app.args('open_existing_output')).toHaveLength(1);

  // 덮어쓰기를 고르고 [받기] → 확인. [그대로 두기]는 아무것도 하지 않는다
  await card.locator('label.choice').filter({ hasText: t('conflict.overwrite') }).click();
  await expectReady(page);
  await goOf(page).click();
  const dialog = page.getByRole('alertdialog', { name: t('dialog.overwrite.title') });
  await expect(dialog).toBeVisible();
  // 덮어쓸 파일 이름은 제목이 아니라 본문 첫 블록(DC-70 70.2)
  await expect(dialog.locator('.dialog-body > :first-child')).toHaveText(`${r.suggestedFileName}.mp4`);
  await expect(dialog.getByRole('button', { name: t('dialog.cancel.keepPaused') })).toBeFocused();
  await app.axe('덮어쓰기 확인');
  // 확인 창 뒤에서 설정 면이 위로 돌아가 충돌 안내가 바닥 줄에 걸린 상태(VM 실기 vm-2)를 만든다
  const cut = await page.evaluate(() => {
    document.querySelector('.download-side')!.scrollTop = 0;
    return [...document.querySelectorAll('.download-side .notices .notice')].pop()!.getBoundingClientRect().bottom - document.querySelector('.download-foot')!.getBoundingClientRect().top;
  });
  expect(cut).toBeGreaterThan(0);
  await dialog.getByRole('button', { name: t('dialog.cancel.keepPaused') }).click();
  await expect(dialog).toBeHidden();
  expect(await app.args('enqueue')).toEqual([]);
  // D7을 닫으면 충돌 안내가 바닥 줄 위로 드러나고 포커스는 [다운로드]에 남는다
  await expect(goOf(page)).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const n = [...document.querySelectorAll('.download-side .notices .notice')].pop()!.getBoundingClientRect();
        const side = document.querySelector('.download-side')!.getBoundingClientRect();
        const foot = document.querySelector('.download-foot')!.getBoundingClientRect();
        return n.bottom <= foot.top + 0.5 && n.top >= side.top;
      }),
    )
    .toBe(true);

  await goOf(page).click();
  await dialog.getByRole('button', { name: t('dialog.overwrite.confirm') }).click();
  await expect(windowOf(page)).toHaveCount(0);
  const enq = (await app.args('enqueue')) as { req: { onExisting: string } }[];
  expect(enq.map((e) => e.req.onExisting)).toEqual(['overwrite']);
});

// VM 실기 vm-2 재발(M13 재확인): 충돌 안내가 보이지만 바닥 줄에 반쯤 잘린 채로 D7을 열고 닫으면,
// 안내가 바닥 줄 위로 드러나고 포커스는 [다운로드]다. 실기처럼 열기는 포커스를 옮기지 않는 누름(UIA Invoke·스크립트 click: 포커스는
// 창 제목에 남는다), 닫기는 [그대로 두기] 클릭과 Esc 둘 다, 움직임 줄이기 꺼짐(퇴장 전환 뒤 포커스 복귀), 1366×705·1280×740(150% 상당)
for (const [w, h] of [
  [1366, 705],
  [1280, 740],
] as const)
  for (const how of ['click', 'Escape'] as const)
    test(`D7을 ${how === 'click' ? '[그대로 두기]' : 'Esc'}로 닫으면 바닥 줄에 겹친 충돌 안내를 드러내고 포커스는 [다운로드](${w}×${h})`, async ({ app }) => {
      const r = resolved();
      const { page } = app;
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await app.open({
        resolve: { [r.url]: r },
        outputs: { [r.suggestedFileName]: { exists: true, freeFileName: `${r.suggestedFileName} (1)` } },
      });
      const card = await openDownload(app, r.url);
      await expect(card.getByText(t('conflict.exists'))).toBeVisible();
      await expectReady(page);
      // 포커스를 옮기지 않는 누름으로 덮어쓰기를 고르고 [다운로드]를 누른다(포커스는 창 제목)
      await page.evaluate((label) => {
        (document.querySelector('.download h2') as HTMLElement).focus();
        const l = [...document.querySelectorAll<HTMLLabelElement>('.download label.choice')].find((x) => x.textContent!.includes(label))!;
        (l.control ?? l).click();
      }, t('conflict.overwrite'));
      await page.evaluate(() => new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
      // 안내의 아래 20px이 바닥 줄에 잘린 자리로 둔다(실기 100%: 21px, 1366: 16px)
      const overlap = await page.evaluate(() => {
        const side = document.querySelector('.download-side')!;
        const foot = document.querySelector('.download-foot')!.getBoundingClientRect();
        const bottom = () => [...document.querySelectorAll('.download-side .notices .notice')].pop()!.getBoundingClientRect().bottom;
        side.scrollTop += bottom() - (foot.top + 20);
        return Math.round(bottom() - foot.top);
      });
      expect(overlap).toBe(20);
      await goOf(page).evaluate((b: HTMLButtonElement) => b.click());
      const dialog = page.getByRole('alertdialog', { name: t('dialog.overwrite.title') });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('button', { name: t('dialog.cancel.keepPaused') })).toBeFocused();
      if (how === 'click') await dialog.getByRole('button', { name: t('dialog.cancel.keepPaused') }).click();
      else await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      expect(await app.args('enqueue')).toEqual([]);
      // 퇴장 전환·포커스 복귀가 다 끝난 뒤(실기 장면은 1.2초 뒤에 잰다)
      await page.waitForTimeout(1200);
      await expect(goOf(page)).toBeFocused();
      const after = await page.evaluate(() => {
        const n = [...document.querySelectorAll('.download-side .notices .notice')].pop()!.getBoundingClientRect();
        const foot = document.querySelector('.download-foot')!.getBoundingClientRect();
        const side = document.querySelector('.download-side')!.getBoundingClientRect();
        return { below: n.bottom <= foot.top + 0.5, above: n.top >= side.top - 0.5 };
      });
      expect(after).toEqual({ below: true, above: true });
    });

// 검증 v5 decision-1(DC-73 '닫으면 연 요소로'): 창 안 컨트롤(파일 이름)에서 Mod+Enter로 D7을 열고 Esc로 닫으면 포커스는 그 자리로
// 돌아온다. 이름 칸은 Mod+Enter가 저장하며 이름 줄로 돌아가므로 그 줄이다. [다운로드]로 보내는 것은 연 요소가 그 단추 자신이거나 창 제목·사라진 요소일 때뿐이다(위 vm-2 행)
test('D7을 파일 이름 칸에서 Mod+Enter로 열고 Esc로 닫으면 포커스는 파일 이름 줄', async ({ app }) => {
  const r = resolved();
  const { page } = app;
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await app.open({
    resolve: { [r.url]: r },
    outputs: { [r.suggestedFileName]: { exists: true, freeFileName: `${r.suggestedFileName} (1)` } },
  });
  const card = await openDownload(app, r.url);
  await expect(card.getByText(t('conflict.exists'))).toBeVisible();
  await card.locator('label.choice').filter({ hasText: t('conflict.overwrite') }).click();
  await nameRowOf(page).click();
  await expect(nameAreaOf(page)).toBeFocused();
  await page.keyboard.press('Control+Enter');
  const dialog = page.getByRole('alertdialog', { name: t('dialog.overwrite.title') });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await app.args('enqueue')).toEqual([]);
  // 퇴장 전환·포커스 복귀가 다 끝난 뒤
  await page.waitForTimeout(1200);
  await expect(nameRowOf(page)).toBeFocused();
});

test('설정에 있는 동안 끝난 작업은 완료 토스트로 알린다', async ({ app }) => {
  const r = resolved();
  const { page } = app;
  await app.open({ resolve: { [r.url]: r } });
  await openDownload(app, r.url);
  await expectReady(page);
  await goOf(page).click();
  await expect(windowOf(page)).toHaveCount(0);
  await openJobs(app);
  await page.getByRole('button', { name: t('header.settings') }).click();
  await app.ctl((c, gb) => c.complete(1, 4 * gb), GB);
  await expect(page.locator('.notice-toast').getByText(t('toast.completed', { title: r.meta.title }))).toBeVisible();
});

test('키보드로 일시정지·이어받기해도 포커스가 그 행에 남는다', async ({ app }) => {
  const { page } = app;
  await openWithJobs(app, { jobs: [job(1, { status: 'running', progress: prog(), title: '키보드 영상', partialBytes: 5 })] });
  const item = page.getByRole('article', { name: jobRowName('키보드 영상') });
  await item.focus();
  await page.keyboard.press('Space');
  await expect(item).toContainText(t('job.status.paused'));
  await expect(item).toBeFocused();
  await app.axe('키보드 일시정지 뒤');
  await page.keyboard.press('Space');
  await expect(item).toContainText(t('job.queuedNext'));
  await expect(item).toBeFocused();
  expect(await app.cmds()).toEqual(expect.arrayContaining(['pause_job', 'resume_job']));
});

// DC-14 14.2·T14.8(M2 몫): 위 막대의 [불러오기]는 채우지 않는다(ADR-0809). 300ms 뒤 [취소]로 바뀌어도 같은 요소·같은 폭이고 채움·빨강이 없다.
// 채움은 층마다 하나까지: 홈에는 0, 다운로드 창에는 [다운로드] 하나
test('[불러오기] 변형: 홈에서 채움 0 → 불러오는 중 [취소](같은 요소·폭, DC-29) → 취소하면 그대로 → 창에서 채움은 [다운로드] 하나', async ({ app }) => {
  const r = resolved();
  const held = 'https://chzzk.naver.com/video/999999';
  const { page } = app;
  await app.open({ resolve: { [r.url]: r }, resolveHold: [held] });
  const load = page.getByRole('button', { name: t('common.load') });
  const primaries = () => page.evaluate(() => document.querySelectorAll('.btn-primary').length);
  await expect(load).toHaveClass(/btn-ghost/);
  expect(await primaries()).toBe(0);
  await page.evaluate(() => {
    (window as unknown as { __loadBtn: Element | null }).__loadBtn = document.querySelector('form.urlbar button');
  });
  await page.getByLabel(t('url.label')).fill(held);
  const w0 = (await load.boundingBox())!.width;
  await load.click();
  // 300ms 뒤 같은 단추가 [취소](빨강 아님)가 된다. 단추 안 스피너는 없다(불러오는 중 글은 상태 칸, DC-29)
  const cancel = page.locator('form.urlbar').getByRole('button', { name: t('common.cancel') });
  await expect(cancel).toBeVisible();
  await expect(cancel).not.toHaveClass(/btn-primary|tone-danger/);
  await expect(cancel.locator('.spinner')).toHaveCount(0);
  expect(await primaries()).toBe(0);
  expect((await cancel.boundingBox())!.width).toBe(w0);
  expect(await page.evaluate(() => document.querySelector('form.urlbar button') === (window as unknown as { __loadBtn: Element | null }).__loadBtn)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(load).toHaveClass(/btn-ghost/);
  expect(await primaries()).toBe(0);
  await openDownload(app, r.url);
  await expect(page.locator('form.urlbar button')).toHaveClass(/btn-ghost/);
  expect(await primaries()).toBe(1);
  await expect(goOf(page)).toHaveText(t('card.download'));
  expect(await page.evaluate(() => document.querySelector('form.urlbar button') === (window as unknown as { __loadBtn: Element | null }).__loadBtn)).toBe(true);
});
