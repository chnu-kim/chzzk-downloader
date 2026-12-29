// 설정 › 정보 [복사할 내용] 펼침(F3-M4, DC-F3.3·DC-F3.8): AC-F3-06(펼침 → 복사 → 다른 화면 왕복 → 새로고침 → 접힘, axe 0)·
// AC-F3-11(저장 계열 command 0). 펼침과 블록은 이미 가진 값만 읽는다(command 0, R13)
import type { Page } from '@playwright/test';
import type { AuthStatusDto } from '../src/lib/bindings';
import { t } from './copy';
import { openPane } from './settings-nav';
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

/** 파일을 쓰거나 저장 창을 여는 command(DC-F3.8: 진단 정보는 파일로 저장하지 않는다). 설정 저장(update_settings)도 넣는다: 펼침은 상태를 저장하지 않는다 */
const SAVE_LIKE = /^(update_settings|pick_folder|save_\w+|write_\w+|export_\w+)$/;

const summary = (p: Page) => p.locator('summary', { hasText: t('about.preview.title') });
const details = (p: Page) => summary(p).locator('xpath=..');
const block = (p: Page) => p.locator('pre.report-block');

async function openSettings(p: Page) {
  await p.getByRole('button', { name: t('header.settings') }).click();
  await expect(p.getByRole('heading', { name: t('header.settings'), level: 1 })).toBeVisible();
  await openPane(p, 'about');
}

test('복사할 내용: 펼침 → 복사 → 홈 왕복 → 새로고침 → 접힘, 펼침에 command 0, 저장 계열 command 0', async ({ app }) => {
  const { page } = app;
  // 클립보드는 가짜(받은 글을 남긴다). 새로고침 뒤에도 같은 가짜가 걸린다
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (s: string) => (w.__copied.push(s), Promise.resolve()) },
    });
  });
  await app.open({ auth: signedIn });
  await openSettings(page);

  // 기본 접힘: caption·블록 없음
  await expect(details(page)).not.toHaveAttribute('open');
  await expect(block(page)).toHaveCount(0);

  // 키보드: [복사] 다음 Tab 정지점은 f2 자동 보내기 스위치(펼침 위, 사양 보충 S-5), 그다음이 펼침 요약이고 Enter로 펼친다
  await page.getByRole('button', { name: t('action.copyReport') }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('switch', { name: t('settings.crashReportAuto') })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(summary(page)).toBeFocused();
  // 설정을 연 뒤 파일 이름 규칙 칸이 미리 보기를 한 번 부른다(지연 호출). 그 호출이 끝난 뒤부터 센다
  await expect.poll(async () => (await app.cmds()).includes('preview_file_name_template')).toBe(true);
  const before = (await app.cmds()).length;
  await page.keyboard.press('Enter');
  await expect(details(page)).toHaveAttribute('open', '');
  await expect(block(page)).toBeVisible();
  // caption → 블록 순서(DOM 바로 앞 형제)
  expect(await block(page).evaluate((b) => b.previousElementSibling?.textContent)).toBe(t('about.preview.caption'));
  const shown = (await block(page).textContent()) ?? '';
  expect(shown.split('\n')[0]).toBe('kind: about');
  // 블록은 Tab을 받지 않는다: 요약 다음은 링크 줄
  await page.keyboard.press('Tab');
  await expect(block(page)).not.toBeFocused();
  expect(await page.evaluate(() => document.activeElement?.closest('pre') === null)).toBe(true);
  // Space로 접고 다시 펼친다
  await summary(page).focus();
  await page.keyboard.press('Space');
  await expect(details(page)).not.toHaveAttribute('open');
  await summary(page).click();
  await expect(block(page)).toBeVisible();
  // 펼침·접힘 동안 command 0
  expect((await app.cmds()).slice(before)).toEqual([]);
  await app.axe('정보 절 복사할 내용 펼침');

  // 펼친 채 복사: 클립보드 글 == 블록 글(시각 줄 `time`만 누른 시각이라 빼고 잰다)
  await page.getByRole('button', { name: t('action.copyReport') }).click();
  await expect(page.getByRole('button', { name: t('action.copied') })).toBeVisible();
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toHaveLength(1);
  const noTime = (s: string) => s.split('\n').filter((l) => !l.startsWith('time: '));
  expect(noTime(copied[0])).toEqual(noTime((await block(page).textContent()) ?? ''));
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // 다른 화면(홈)에 갔다 돌아오면 접힘
  await page.getByRole('button', { name: t('header.back') }).click();
  await expect(page.getByRole('heading', { name: t('header.settings'), level: 1 })).toHaveCount(0);
  await openSettings(page);
  await expect(details(page)).not.toHaveAttribute('open');
  await expect(block(page)).toHaveCount(0);

  // 다시 펼치고 새로고침하면 접힘
  await summary(page).click();
  await expect(block(page)).toBeVisible();
  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
  await openSettings(page);
  await expect(details(page)).not.toHaveAttribute('open');
  await expect(block(page)).toHaveCount(0);
  await app.axe('정보 절 복사할 내용 새로고침 뒤 접힘');

  // AC-F3-11: 이 흐름 전체에 저장 계열 command 0(새로고침 뒤 기록은 새 페이지의 것이라 앞 기록은 위에서 따로 보았다)
  expect((await app.cmds()).filter((c) => SAVE_LIKE.test(c))).toEqual([]);
});

test('저장 계열 command 0: 새로고침 전 흐름(펼침·복사·왕복)', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.resolve() } });
  });
  await app.open({ auth: signedIn });
  await openSettings(page);
  await summary(page).click();
  await expect(block(page)).toBeVisible();
  await page.getByRole('button', { name: t('action.copyReport') }).click();
  await expect(page.getByRole('button', { name: t('action.copied') })).toBeVisible();
  await page.getByRole('button', { name: t('header.back') }).click();
  await openSettings(page);
  const cmds = await app.cmds();
  expect(cmds.filter((c) => SAVE_LIKE.test(c))).toEqual([]);
  // 음성 대조: 같은 정규식이 실제 저장 command 이름을 잡는다(정규식이 아무것도 못 잡는 고정 통과가 아님)
  expect(['update_settings', 'pick_folder'].every((c) => SAVE_LIKE.test(c))).toBe(true);
});
