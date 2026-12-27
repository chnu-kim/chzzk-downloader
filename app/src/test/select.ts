// 고르는 칸(ui/Select, 직접 그린 콤보박스)을 사람처럼 다루는 시험 도우미. 목록은 열린 동안에만 DOM에 있다.
import { screen, within } from '@testing-library/svelte';
import type { UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

/** 눌러서 연 목록의 항목들 */
export async function openOptions(user: UserEvent, box: HTMLElement): Promise<HTMLElement[]> {
  await user.click(box);
  return within(screen.getByRole('listbox')).getAllByRole('option');
}

/** 열어서 항목들을 보고(기본은 글자), 바꾸지 않고 닫는다 */
export async function readOptions<T = string>(user: UserEvent, box: HTMLElement, read = (o: HTMLElement) => o.textContent?.trim() as T): Promise<T[]> {
  const out = (await openOptions(user, box)).map(read);
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('listbox')).toBeNull();
  return out;
}

/** 누름으로 그 글자의 항목을 고른다 */
export async function pickOption(user: UserEvent, box: HTMLElement, label: string): Promise<void> {
  await user.click(box);
  await user.click(within(screen.getByRole('listbox')).getByRole('option', { name: label }));
  expect(screen.queryByRole('listbox')).toBeNull();
}

export const isDisabled = (o: HTMLElement) => o.getAttribute('aria-disabled') === 'true';
/** 칸에 보이는 값 */
export const shownValue = (box: HTMLElement) => box.textContent?.trim();
