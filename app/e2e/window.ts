// 다운로드 창(patterns.md §6.6)을 만지는 도우미. 여는 일은 fixtures.ts의 openDownload가 한다.
// 창 위에 확인 창이 뜨면 이 창은 inert라 역할로는 잡히지 않는다: 창과 단추는 선택자로 잡는다.
import { expect, type Locator, type Page } from '@playwright/test';
import { t, tRegex } from './copy';
import { listOf } from './select';

export const windowOf = (p: Page) => p.locator('[role="dialog"]').filter({ has: p.locator('.download') });
/** 바닥의 채움 단추: [다운로드]·[구간 다운로드]·[다운로드 예약]·[녹화하기] */
export const goOf = (p: Page) => p.locator('.download-foot .btn-primary');
export const cancelOf = (p: Page) => p.locator('.download-foot').getByRole('button', { name: t('common.cancel'), exact: true });
export const qualityOf = (p: Page) => windowOf(p).getByRole('combobox', { name: new RegExp(`^${t('quality.title')}`) });
export const whenOf = (p: Page) => windowOf(p).getByRole('combobox', { name: new RegExp(`^${t('download.when')}`) });
export const folderOf = (p: Page) => windowOf(p).getByRole('button', { name: tRegex('download.folder.a11y') });
export const nameRowOf = (p: Page) => windowOf(p).getByRole('button', { name: tRegex('download.name.a11y') });
export const nameAreaOf = (p: Page) => windowOf(p).getByRole('textbox', { name: t('filename.label') });
export const timeOf = (p: Page, which: 'start' | 'end') => windowOf(p).getByRole('textbox', { name: t(which === 'start' ? 'download.start' : 'download.end'), exact: true });

/** 이름 검사까지 끝나 누를 수 있다 */
export const expectReady = (p: Page) => expect(goOf(p)).not.toHaveAttribute('aria-disabled', 'true');
export const expectBlocked = (p: Page) => expect(goOf(p)).toHaveAttribute('aria-disabled', 'true');
/** 저장될 이름(붙는 꼬리와 확장자까지) */
export const expectName = (p: Page, name: string) => expect(nameRowOf(p)).toHaveAccessibleName(t('download.name.a11y', { name }));

/** 설정 줄(화질·시작 시점)을 눌러 열고 그 글자로 시작하는 항목을 고른다 */
export async function pickRow(box: Locator, label: string): Promise<void> {
  await box.click();
  await listOf(box).getByRole('option', { name: new RegExp(`^${label}`) }).click();
  await expect(listOf(box)).toHaveCount(0);
}

export async function toRange(p: Page): Promise<void> {
  await windowOf(p).locator('.segmented').getByText(t('range.label'), { exact: true }).click();
  await expect(windowOf(p).getByRole('radio', { name: t('range.label'), exact: true })).toBeChecked();
}
