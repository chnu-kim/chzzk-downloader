// f5 받을 때마다 저장 폴더 묻기(features.md §F5 (4) AC-F5-12, DC-F5.1·F5.2·F5.5·F5.7).
// 켜짐·꺼짐 흐름, 설정 왕복 뒤 기본 저장 폴더 불변, 새로고침 뒤 마지막 폴더(다음 묻기 창의 시작 폴더) 유지.
// 가짜 백엔드의 pick_folder는 시나리오 `pickFolder` 값을 돌려주고, 저장한 설정은 새로고침 뒤에도 남는다(셸 흉내).
import type { Page } from '@playwright/test';
import { resolved } from '../src/test/fixtures';
import { t } from './copy';
import { expect, test } from './fixtures';

const r = resolved();
const DEFAULT = '/e2e/videos';
const ASK = '/e2e/외장 디스크/다른 폴더';

const card = (p: Page) => p.getByRole('region', { name: r.meta.title });
const downloadBtn = (p: Page) => card(p).getByRole('button', { name: t('card.download'), exact: true });

async function loadCard(p: Page) {
  await p.getByLabel(t('url.label')).fill(r.url);
  await p.getByRole('button', { name: t('common.load') }).click();
  await expect(card(p)).toBeVisible();
  await expect(downloadBtn(p)).not.toHaveAttribute('aria-disabled', 'true');
}

async function openSettings(p: Page) {
  await p.getByRole('button', { name: t('header.settings') }).click();
  await expect(p.getByRole('heading', { name: t('header.settings'), level: 1 })).toBeVisible();
}

test('꺼짐(기본): [받기]는 폴더를 묻지 않고 기본 저장 폴더로 등록한다', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r }, pickFolder: ASK });
  await loadCard(page);
  await downloadBtn(page).click();
  await expect(card(page)).toBeHidden();
  expect(await app.args('pick_folder')).toEqual([]);
  expect(await app.args('enqueue')).toMatchObject([{ req: { folder: null } }]);
});

test('켜짐: 설정에서 켜고 → 다른 폴더를 고르면 그 폴더로 한 번만 받고, 기본 저장 폴더는 그대로, 새로고침 뒤 다음 창은 그 폴더에서 연다', async ({ app }) => {
  const { page } = app;
  await app.open({ resolve: { [r.url]: r }, pickFolder: ASK });

  // 설정 › 저장 위치의 스위치(기본 저장 폴더 행 바로 아래)를 켠다
  await openSettings(page);
  const sw = page.getByRole('switch', { name: t('settings.askFolder') });
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await app.axe('설정 묻기 켬');
  await page.getByRole('button', { name: t('header.back') }).click();

  await loadCard(page);
  await downloadBtn(page).click();
  await expect(card(page)).toBeHidden();
  // 창은 한 번, 시작 폴더는 기본 저장 폴더((다)), 제목은 묻기 제목
  expect(await app.args('pick_folder')).toEqual([{ initial: DEFAULT, title: t('pickFolder.askTitle') }]);
  expect(await app.args('enqueue')).toMatchObject([{ req: { folder: ASK, fileName: r.suggestedFileName } }]);
  // 기본 저장 폴더는 바뀌지 않았다(설정 왕복)
  const patches = (await app.args('update_settings')) as { patch: Record<string, unknown> }[];
  expect(patches.some((a) => 'downloadFolder' in a.patch)).toBe(false);
  await openSettings(page);
  await expect(page.locator('[data-settings-root]').getByText(DEFAULT, { exact: true })).toBeVisible();
  await expect(page.locator('[data-settings-root]').getByText(ASK)).toHaveCount(0);
  await page.getByRole('button', { name: t('header.back') }).click();

  // 새로고침 = 콜드 스타트. 켬과 마지막 폴더((나))가 남아 다음 창은 그 폴더에서 연다
  await page.reload();
  await page.waitForFunction(() => window.__e2e?.subscribed() === true);
  await app.ctl((c) => c.setPickFolder(null), null);
  await loadCard(page);
  await downloadBtn(page).click();
  expect(await app.args('pick_folder')).toEqual([{ initial: ASK, title: t('pickFolder.askTitle') }]);
  // 취소: 등록 0, 카드는 그대로, 포커스는 [받기]
  await expect(downloadBtn(page)).toBeFocused();
  expect(await app.args('enqueue')).toEqual([]);
});

test('켜짐: 고른 폴더에 같은 이름 파일이 있으면 등록하지 않고 카드에 멈춰 안내와 "이번 한 건만" caption을 보인다', async ({ app }) => {
  const { page } = app;
  await app.open({
    resolve: { [r.url]: r },
    settings: { askDownloadFolder: true },
    pickFolder: ASK,
    outputs: { [`${ASK}/${r.suggestedFileName}`]: { exists: true, freeFileName: `${r.suggestedFileName} (1)` } },
  });
  await loadCard(page);
  await downloadBtn(page).press('Enter');
  await expect(card(page).getByText(t('card.askFolder.once'), { exact: true })).toBeVisible();
  await expect(card(page).getByText(ASK, { exact: true })).toBeVisible();
  await expect(card(page).getByText(t('conflict.exists'))).toBeVisible();
  // 선택은 기본값(아무것도 지우지 않는 쪽)
  await expect(card(page).getByRole('radio', { name: t('conflict.number') })).toBeChecked();
  await expect(downloadBtn(page)).toBeFocused();
  expect(await app.args('enqueue')).toEqual([]);
  await app.axe('묻기 뒤 멈춘 카드');

  // 다시 [받기] → 다시 묻는다(시작 폴더 = 방금 고른 폴더). 같은 폴더를 고르면 지금처럼 이어 가 번호 이름으로 등록한다
  await downloadBtn(page).click();
  await expect(card(page)).toBeHidden();
  expect(((await app.args('pick_folder')) as { initial: string }[]).map((a) => a.initial)).toEqual([DEFAULT, ASK]);
  expect(await app.args('enqueue')).toMatchObject([{ req: { folder: ASK, fileName: `${r.suggestedFileName} (1)` } }]);
});
