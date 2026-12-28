// 고르는 칸(ui/Select, 직접 그린 콤보박스) 도우미. 목록은 열린 동안에만 있고 한 번에 하나다
import { expect, type Locator } from '@playwright/test';

export const listOf = (box: Locator) => box.page().getByRole('listbox');

/** 지금 가리키는 항목(aria-activedescendant가 말하는 요소) */
export async function activeOption(box: Locator): Promise<Locator> {
  const id = await box.getAttribute('aria-activedescendant');
  return box.page().locator(`[id="${id ?? '없음'}"]`);
}

/** 눌러서 열고 그 글자의 항목을 눌러 고른다 */
export async function pick(box: Locator, label: string): Promise<void> {
  await box.click();
  await listOf(box).getByRole('option', { name: label, exact: true }).click();
  await expect(listOf(box)).toHaveCount(0);
  await expect(box).toHaveText(label);
}
