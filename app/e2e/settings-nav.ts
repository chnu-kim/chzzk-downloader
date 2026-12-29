// 설정의 왼쪽 목록(ADR-0814) 도우미: 묶음 하나만 보이므로 다른 묶음의 조작은 먼저 이름을 눌러 연다
import { expect, type Page } from '@playwright/test';
import { t } from './copy';

const NAME = {
  download: t('card.download'),
  notifications: t('settings.notifications'),
  view: t('settings.view'),
  account: t('settings.account'),
  about: t('settings.about.title'),
} as const;
export type Pane = keyof typeof NAME;

export const paneTab = (page: Page, pane: Pane) => page.locator('[data-settings-root]').getByRole('tab', { name: NAME[pane], exact: true });

export async function openPane(page: Page, pane: Pane): Promise<void> {
  await paneTab(page, pane).click();
  await expect(paneTab(page, pane)).toHaveAttribute('aria-selected', 'true');
}
