// 뒤로·앞으로 가기: 마우스 옆 단추(CDP로 실제 단추 번호를 보낸다)와 Alt+←/→. 그리고 디스플레이 두 줄의 점 맞춤.
import type { Page } from '@playwright/test';
import { t } from './copy';
import { expect, test } from './fixtures';

async function side(page: Page, button: 'back' | 'forward') {
  const cdp = await page.context().newCDPSession(page);
  for (const type of ['mousePressed', 'mouseReleased'] as const) await cdp.send('Input.dispatchMouseEvent', { type, x: 300, y: 300, button, clickCount: 1 });
  await cdp.detach();
}
const at = (page: Page, key: 'header.settings' | 'files.title') => expect(page.getByRole('heading', { name: t(key), level: 1 })).toBeVisible();

test('마우스 옆 단추와 Alt+화살표로 지나온 화면을 오간다', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: t('header.settings') }).click();
  await at(page, 'header.settings');
  await side(page, 'back');
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await side(page, 'back'); // 처음 자리에서는 그대로다
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  await side(page, 'forward');
  await at(page, 'header.settings');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.getByLabel(t('url.label'))).toBeVisible();
  // 화면의 [←]로 나온 뒤에도 앞으로 갈 수 있다
  await side(page, 'forward');
  await page.getByRole('button', { name: t('header.back') }).click();
  await side(page, 'forward');
  await at(page, 'header.settings');
});

for (const textScale of ['default', 'large', 'x-large'] as const)
  test(`디스플레이: 두 줄의 점이 위아래로 나란하고 한 줄에 선다(${textScale})`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 720, height: 520 });
    await app.open({ settings: { textScale } });
    await page.getByRole('button', { name: t('header.settings') }).click();
    await page.getByRole('tab', { name: t('settings.view'), exact: true }).click();
    const rows = await page.locator('.radiogroup-inline').evaluateAll((gs) =>
      gs.map((g) =>
        [...g.querySelectorAll('.radio')].map((r) => {
          const b = r.getBoundingClientRect();
          return [b.x, b.y];
        }),
      ),
    );
    expect(rows.map((r) => r.length)).toEqual([3, 3]);
    for (let i = 0; i < 3; i++) expect(Math.abs(rows[0][i][0] - rows[1][i][0]), `${i}번째 점`).toBeLessThan(0.5);
    for (const r of rows) expect(new Set(r.map(([, y]) => y)).size).toBe(1);
  });
