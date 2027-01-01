// 편집자 위임 화면(delegation.md §4·§5, app.md 구현 중 변경 81). 판정·서버 확인은 셸이 하고 가짜 백엔드는 결과만 흉내 낸다.
import type { AppError, AuthStatusDto, EditorsDto } from '../src/lib/bindings';
import { liveResolved, resolved } from '../src/test/fixtures';
import { COPIED_LABEL_MS, TOAST_MS, dayText, errorCopy, helpLinkLabel, t } from './copy';
import { openPane } from './settings-nav';
import { dialogOf } from './download-window';
import { expect, openDownload, test } from './fixtures';

const A1 = '000000000000000000000000000000a1';
const B2 = '000000000000000000000000000000b2';
const C3 = '000000000000000000000000000000c3';
const NOW = 1_767_322_800;

const me: AuthStatusDto = {
  state: 'signedIn',
  channelId: A1,
  channelName: '내 채널',
  reason: null,
  pending: null,
  offline: null,
  verifiedAt: NOW,
  canReconnect: false,
  isAdmin: false,
  delegatedChannels: [],
  delegationsCheckedAt: null,
};
const withDelegated: AuthStatusDto = { ...me, delegatedChannels: [{ channelId: C3, channelName: '맡긴 채널' }], delegationsCheckedAt: NOW };

const other = (over = {}) =>
  resolved({
    url: 'https://chzzk.naver.com/video/7654321',
    content: { kind: 'video', videoNo: 7654321 },
    ownership: 'notOwn',
    meta: { ...resolved().meta, title: '남의 방송', channelName: '맡긴 채널', channelId: C3 },
    ...over,
  });

const editorsDto = (over: Partial<EditorsDto> = {}): EditorsDto => ({
  editors: [{ channelId: B2, channelName: '편집자 하나', since: NOW - 13 * 86400, status: 'active' }],
  delegatedChannels: [],
  pendingInviteUntil: null,
  editorsMax: 10,
  delegationsMax: 20,
  ...over,
});

const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });

const notOwnCopy = (delegatedCount = 0) =>
  errorCopy({ code: 'notOwnContent', message: '', stage: null, resumable: false, payload: null }, { place: 'resolve', channelName: '맡긴 채널', myChannel: '내 채널', delegatedCount });


const openSettings = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: t('header.settings') }).click();
  await openPane(page, 'account');
};
const cmdCount = async (app: { cmds(): Promise<string[]> }, cmd: string) => (await app.cmds()).filter((c) => c === cmd).length;

test('D1 맡은 채널 영상은 경고 없이 메타 조각만 보이고 받는다', async ({ app }) => {
  const r = other({ ownership: 'delegated' });
  const { page } = app;
  await app.open({ auth: withDelegated, resolve: { [r.url]: r } });
  const card = await openDownload(app, r.url);
  await expect(card.getByRole('heading', { name: '남의 방송' })).toBeVisible();
  await expect(card).toBeVisible();
  await expect(card.locator('.meta')).toContainText(t('delegated.title'));
  await expect(card.locator('.tone-danger')).toHaveCount(0);
  // 대상 확인이 끝나 [받기]가 활성으로 바뀐 뒤에 잰다: 바뀌는 순간 글자는 바로 흰색이고 배경만 전환되므로(flow.spec.ts와 같다)
  const download = card.getByRole('button', { name: t('card.download'), exact: true });
  await expect(download).not.toHaveAttribute('aria-disabled', 'true');
  await app.axe('맡은 채널 영상 창');
  await download.click();
  await expect.poll(async () => (await app.cmds()).includes('enqueue')).toBe(true);
});

test('D2 남의 영상은 막히고, 맡은 채널이 된 뒤 [다시 불러오기]로 풀린다', async ({ app }) => {
  const r = other();
  const { page } = app;
  await app.open({ auth: { ...me, delegationsCheckedAt: NOW }, resolve: { [r.url]: r } });
  const card = await openDownload(app, r.url);
  await expect(card.getByRole('heading', { name: '남의 방송' })).toBeVisible();
  const why = notOwnCopy();
  await expect(card.locator('.ownership').getByText(why.title, { exact: true })).toBeVisible();
  await expect(card.getByText(why.body as string, { exact: true })).toBeVisible();
  await expect(card.getByText('영상의 채널: ‘맡긴 채널’')).toBeVisible();
  await expect(card.getByText(new RegExp(t('account.lastSeen', { time: '.+' })))).toBeVisible();
  const download = card.getByRole('button', { name: t('card.download'), exact: true });
  await expect(download).toHaveAttribute('aria-disabled', 'true');
  // [다운로드]의 설명은 알림의 제목이다. 제목이 보이니 바닥에는 겹쳐 적지 않는다. 막힌 창의 고르는 줄은 모두 꺼진다
  await expect(download).toHaveAccessibleDescription(why.title);
  await expect(card.locator('.download-status')).toHaveText('');
  const rows = card.locator('.setting button');
  await expect(rows).toHaveCount(4);
  for (const row of await rows.all()) await expect(row).toBeDisabled();
  await app.axe('막힌 창');

  await app.ctl((c, a) => c.setResolve(a.url, a.next), { url: r.url, next: other({ ownership: 'delegated' }) });
  await app.ctl((c, a) => c.setDelegated(a), [{ channelId: C3, channelName: '맡긴 채널' }]);
  const resolveBefore = await cmdCount(app, 'resolve');
  await card.getByRole('button', { name: t('action.reresolve') }).first().click();
  await expect(card.locator('.meta')).toContainText(t('delegated.title'));
  expect(await cmdCount(app, 'ownership_recheck')).toBe(1);
  expect(await cmdCount(app, 'resolve')).toBe(resolveBefore);
  for (const row of await rows.all()) await expect(row).toBeEnabled();
  await expect(dialogOf(app).getByRole('button', { name: t('card.download'), exact: true })).not.toHaveAttribute('aria-disabled', 'true');
});

test('D3 [다시 불러오기]가 서버에 닿지 못하면 그 줄이 보이고 카드는 그대로다', async ({ app }) => {
  const r = other();
  const { page } = app;
  await app.open({ auth: { ...me, delegationsCheckedAt: NOW }, resolve: { [r.url]: r } });
  const card = await openDownload(app, r.url);
  await expect(card.getByRole('heading', { name: '남의 방송' })).toBeVisible();
  await app.ctl((c, e) => c.failNext('ownership_recheck', e), appError('network'));
  await card.getByRole('button', { name: t('action.reresolve') }).first().click();
  await expect(card.getByText(t('receive.recheck.offline'))).toBeVisible();
  await expect(card.getByRole('button', { name: t('card.download'), exact: true })).toHaveAttribute('aria-disabled', 'true');
});

test('D4 맡은 채널의 생방송은 막다른 길이라 버튼 없이 이유와 도움말 링크만 둔다(#344)', async ({ app }) => {
  const live = liveResolved({ ownership: 'notOwn' });
  live.meta = { ...live.meta, channelId: C3, channelName: '맡긴 채널' };
  const { page } = app;
  await app.open({ auth: withDelegated, resolve: { [live.url]: live } });
  const card = await openDownload(app, live.url);
  const copy = errorCopy({ code: 'notOwnContent', message: '', stage: null, resumable: false, payload: null }, { place: 'resolve', channelName: '맡긴 채널', delegatedLive: true });
  await expect(card.locator('.ownership').getByText(copy.title, { exact: true })).toBeVisible();
  await expect(card.getByText(copy.body as string, { exact: true })).toBeVisible();
  await expect(card.locator('.notice-actions')).toHaveCount(0);
  // L2 도움말 '맡은 채널의 생방송을 받고 싶을 때'(ADR-0057 예외 ② 해제, #344)
  expect(copy.helpId).toBe('delegated-live');
  await card.getByRole('link', { name: helpLinkLabel('delegated-live') }).click();
  await expect.poll(() => app.args('open_web_page')).toEqual([{ page: 'help', anchor: 'delegated-live' }]);
  // "받기를 누르면 녹화가 시작돼요"는 막힌 카드와 반대 말이라 그리지 않는다(patterns.md §1.1 규칙 1)
  await expect(card.getByText(t('card.live.body'))).toHaveCount(0);
  await expect(card.getByRole('button', { name: t('card.live.start'), exact: true })).toHaveAttribute('aria-disabled', 'true');
});

test('D12 좁은 폭·아주 큰 글자에서도 막힌 카드 본문은 글자 열이 눌리지 않고 버튼이 아래 줄로 간다', async ({ app }) => {
  const r = other();
  const { page } = app;
  await page.setViewportSize({ width: 320, height: 640 });
  await app.open({ auth: { ...me, delegationsCheckedAt: NOW }, resolve: { [r.url]: r } });
  await page.evaluate(() => (document.documentElement.dataset.textScale = 'x-large'));
  const notice = (await openDownload(app, r.url)).locator('.notice.tone-warning');
  await expect(notice).toBeVisible();
  const box = async (sel: string) => (await notice.locator(sel).first().boundingBox())!;
  const whole = (await notice.boundingBox())!;
  const text = await box('.notice-text');
  const actions = await box('.notice-actions');
  // 본문 열은 Notice 폭의 절반을 넘는다(한 글자 열로 쪼개지지 않는다)
  expect(text.width).toBeGreaterThan(whole.width / 2);
  // 버튼은 본문 아래 줄이다
  expect(actions.y).toBeGreaterThanOrEqual(text.y + text.height - 1);
});

test('D5 초대 주소를 만들고 복사한다', async ({ app }) => {
  const { page } = app;
  // 가짜 백엔드의 시각(NOW)과 웹뷰의 Date.now를 맞춘다: 기한 날짜와 "{days}일 뒤"가 같은 원천을 본다
  await page.clock.install({ time: NOW * 1000 });
  await app.open({ auth: me, editors: editorsDto({ editors: [] }) });
  await openSettings(page);
  await expect(page.getByText(t('editors.empty'))).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.resolve() } });
  });
  await page.getByRole('button', { name: t('editors.invite.make') }).click();
  // 주소는 자르지 않은 감긴 글(DC-78 ③ (다)), 보이는 동안 '다시 볼 수 없음' 조각(③ (나))
  const field = page.getByRole('textbox', { name: t('editors.invite.label') });
  await expect(field).toHaveText(/\/invite\//);
  await expect(page.getByText(t('editors.pending', { date: dayText(NOW + 7 * 86400, NOW * 1000) }), { exact: true })).toBeVisible();
  await expect(page.getByText(t('editors.invite.once'))).toBeVisible();
  await expect(page.getByText(t('editors.pending.replaceNote'), { exact: false })).toHaveCount(0);
  await expect(page.getByText(t('editors.invite.help', { days: 7 }))).toBeVisible();
  await app.axe('초대 주소');
  await page.getByRole('button', { name: t('action.copyUrl') }).click();
  await expect(page.getByRole('button', { name: t('action.copied') })).toBeVisible();
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  await expect(page.getByRole('button', { name: t('action.copyUrl') })).toBeVisible({ timeout: COPIED_LABEL_MS + 2000 });
});

test('D6 편집자 빼기는 [되돌리기]가 되고, 토스트가 닫힐 때에야 서버로 간다', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await app.open({ auth: me, editors: editorsDto() });
  await openSettings(page);
  const remove = page.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 하나' }) });
  await remove.click();
  await expect(page.locator('[data-editor]')).toHaveCount(0);
  await expect(page.locator('.notice-toast').getByText(t('toast.editorRemoved', { name: '편집자 하나' }))).toBeVisible();
  await app.axe('빼기 토스트', '.toaster');
  await page.getByRole('button', { name: t('action.undo') }).click();
  await expect(page.locator('[data-editor]')).toHaveCount(1);
  expect(await cmdCount(app, 'editors_remove')).toBe(0);

  await remove.click();
  // 토스트는 올려 둔 동안 멈춘다(components.md §2.13): 포인터를 치운 뒤 시간을 흘린다
  await page.mouse.move(0, 0);
  await page.clock.runFor(TOAST_MS + 100);
  await expect.poll(async () => app.args('editors_remove')).toEqual([{ channelId: B2 }]);
});

test('M9b 편집자 둘을 잇달아 빼면 토스트 한 장 "편집자 2명을 뺐어요"로 합치고, [되돌리기] 한 번이 둘 다 돌리며, 닫히면 둘 다 보낸다(DC-61·E-1)', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  const two = editorsDto({ editors: [...editorsDto().editors, { channelId: A1.replace('a1', 'e5'), channelName: '편집자 둘', since: NOW - 3 * 86400, status: 'active' }] });
  await app.open({ auth: me, editors: two });
  await openSettings(page);
  const removeBoth = async () => {
    for (const name of ['편집자 하나', '편집자 둘']) await page.getByRole('button', { name: t('a11y.removeEditor', { name }) }).click();
  };
  await removeBoth();
  await expect(page.locator('[data-editor]')).toHaveCount(0);
  await expect(page.locator('.toast-card:not([data-leaving]) .notice-toast')).toHaveCount(1);
  await expect(page.locator('.notice-toast').getByText(t('toast.editorRemovedMany', { n: 2 }))).toBeVisible();
  await app.axe('합친 빼기 토스트', '.toaster');
  await page.getByRole('button', { name: t('action.undo') }).click();
  await expect(page.locator('[data-editor]')).toHaveCount(2);
  expect(await cmdCount(app, 'editors_remove')).toBe(0);

  await removeBoth();
  await page.mouse.move(0, 0);
  await page.clock.runFor(TOAST_MS + 100);
  await expect.poll(async () => (await app.args('editors_remove')).length).toBe(2);
});

test('D7 토스트가 사는 동안 계정이 바뀌면 보내지 않는다', async ({ app }) => {
  const { page } = app;
  await page.clock.install();
  await app.open({ auth: me, editors: editorsDto() });
  await openSettings(page);
  await page.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 하나' }) }).click();
  await expect(page.locator('.notice-toast').getByText(t('toast.editorRemoved', { name: '편집자 하나' }))).toBeVisible();
  await app.ctl((c, s) => c.setAuth(s), { ...me, channelId: '000000000000000000000000000000d4', channelName: '다른 계정' });
  await expect(page.locator('.notice-toast').getByText(t('toast.editorRemoved', { name: '편집자 하나' }))).toHaveCount(0);
  await page.clock.runFor(TOAST_MS + 100);
  expect(await cmdCount(app, 'editors_remove')).toBe(0);
});

test('T54.4 편집자 그만두기 확인: Enter·Esc 뒤 호출 0, 막 누름 뒤 열린 채·포커스 안, 실행 단추 danger·공통 확인 키 아님', async ({ app }) => {
  const { page } = app;
  await app.open({
    auth: withDelegated,
    editors: editorsDto({ editors: [], delegatedChannels: [{ channelId: C3, channelName: '맡긴 채널', since: NOW - 13 * 86400 }] }),
  });
  await openSettings(page);
  const rowBtn = page.getByRole('button', { name: t('a11y.leaveDelegation', { name: '맡긴 채널' }) });
  const dialog = page.getByRole('alertdialog', { name: t('dialog.leave.title') });
  await rowBtn.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: t('dialog.leave.keep') })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await rowBtn.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await cmdCount(app, 'delegations_leave')).toBe(0);
  await rowBtn.click();
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  const vp = page.viewportSize()!;
  await page.mouse.click(box.x > 4 ? 2 : vp.width - 2, vp.height - 2);
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement?.closest('[aria-modal="true"]'))).toBe(true);
  const go = dialog.getByRole('button', { name: t('delegated.leave') });
  await expect(go).toHaveClass(/tone-danger/);
  expect(t('delegated.leave')).not.toBe(t('common.close'));
  expect(await cmdCount(app, 'delegations_leave')).toBe(0);
  await app.axe('그만두기 확인');
});

test('D8 편집자 그만두기: 확인 뒤 보내고 토스트, 행과 머리 행이 사라진다', async ({ app }) => {
  const { page } = app;
  await app.open({
    auth: withDelegated,
    editors: editorsDto({ editors: [], delegatedChannels: [{ channelId: C3, channelName: '맡긴 채널', since: NOW - 13 * 86400 }] }),
  });
  await openSettings(page);
  await expect(page.getByText(t('delegated.title'), { exact: true })).toBeVisible();
  await page.getByRole('button', { name: t('a11y.leaveDelegation', { name: '맡긴 채널' }) }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: t('delegated.leave') }).click();
  await expect.poll(async () => app.args('delegations_leave')).toEqual([{ channelId: C3 }]);
  await expect(page.locator('.notice-toast').getByText(t('toast.delegationLeft', { name: '맡긴 채널' }))).toBeVisible();
  await expect(page.locator('[data-delegated]')).toHaveCount(0);
  await expect(page.getByText(t('delegated.title'), { exact: true })).toHaveCount(0);
});

test('D9 만들기가 아직 준비되지 않았으면 그 행 안에 이유 한 줄', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: me, editors: editorsDto({ editors: [] }) });
  await openSettings(page);
  await app.ctl((c, e) => c.failNext('editors_invite', e), appError('unsupported'));
  await page.getByRole('button', { name: t('editors.invite.make') }).click();
  await expect(page.getByRole('alert').filter({ hasText: t('editors.notReady') })).toBeVisible();
});

test('D10 오프라인이면 버튼이 aria-disabled이고 이유를 읽으며 편집자 목록을 묻지 않는다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: { ...me, offline: { since: NOW - 60, graceUntil: NOW + 86400 } }, editors: editorsDto() });
  await openSettings(page);
  const make = page.getByRole('button', { name: t('editors.invite.make') });
  await expect(make).toHaveAttribute('aria-disabled', 'true');
  await expect(make).toHaveAccessibleDescription(t('editors.offline'));
  expect(await cmdCount(app, 'editors_list')).toBe(0);
});

test('D11 사용 허가가 없는 채널의 거부 화면에 편집자 안내 한 줄', async ({ app }) => {
  await app.open({ auth: { ...me, state: 'denied', channelName: '테스트 채널' } });
  await expect(app.page.getByText(t('auth.denied.editorHint'))).toBeVisible();
});

test('웹에서 넘긴 채널로 앱이 열리면 맡은 채널을 보인다(ADR-1001)', async ({ app }) => {
  await app.open({ auth: withDelegated, openChannel: C3 });
  await expect(app.page.locator('[data-account-button]')).toContainText('맡긴 채널');
});

test('내 목록에 없는 채널이면 내 채널 그대로다', async ({ app }) => {
  await app.open({ auth: withDelegated, openChannel: B2 });
  await expect.poll(async () => (await app.cmds()).includes('take_open_channel')).toBe(true);
  await expect(app.page.locator('[data-account-button]')).toHaveText(/내 채널/);
});

test('보낸 초대를 취소하면 줄과 단추가 사라지고 초점은 [초대 주소 만들기]로 간다', async ({ app }) => {
  const { page } = app;
  await app.open({ auth: me, editors: editorsDto({ pendingInviteUntil: NOW + 5 * 86400 }) });
  await openSettings(page);
  await app.axe('보낸 초대가 있는 계정 설정');
  await page.getByRole('button', { name: t('editors.invite.cancel') }).click();
  await expect(page.locator('.toast-card').getByText(t('editors.invite.cancelled'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('editors.invite.cancel') })).toHaveCount(0);
  await expect(page.getByRole('button', { name: t('editors.invite.make') })).toBeFocused();
});
