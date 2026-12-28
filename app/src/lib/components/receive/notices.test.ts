// 다운로드 창 오른쪽의 두 안내: 이름이 겹칠 때(ConflictNotice)와 내 영상이 아닐 때(OwnershipNotice). 창에 이어진 동작은 DownloadForm.test가 본다.
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { check } from '../../../test/fixtures';
import { err, signedInAs } from '../../../test/jobFixtures';
import type { Ownership } from '../../bindings';
import { errorCopy, helpLinkLabel } from '../../copy/errors';
import { t } from '../../copy/ko';
import { BLOCK_REASON_ID, DEFAULT_CHOICES } from '../../receive';

vi.mock('../../api', () => ({ openWebPage: vi.fn(async () => {}), openExistingOutput: vi.fn(async () => {}) }));
const api = await import('../../api');
const { auth } = await import('../../stores/auth.svelte');
const { default: ConflictNotice } = await import('./ConflictNotice.svelte');
const { default: OwnershipNotice } = await import('./OwnershipNotice.svelte');

beforeEach(() => vi.clearAllMocks());

describe('이름이 겹칠 때', () => {
  const show = (over: Parameters<typeof check>[0]) => {
    const choices = { ...DEFAULT_CHOICES };
    const view = render(ConflictNotice, { check: check(over), choices, onshowinlist: () => {} });
    /** 고른 뒤: 창이 하듯 바뀐 값으로 다시 그린다 */
    const pick = async (name: string) => {
      await userEvent.setup().click(screen.getByRole('radio', { name }));
      await view.rerender({ choices: { ...choices } });
    };
    return { pick };
  };
  const radio = (group: HTMLElement, name: string) => within(group).getByRole('radio', { name });

  it('다른 조건으로 받다 만 파일: 지우지 않는 쪽이 기본이고, 처음부터를 고르면 그 파일이 없어진다고 말한다', async () => {
    const { pick } = show({ partial: { bytes: 10, sameJob: false, recording: false }, freeFileName: 'x (2)' });
    const group = screen.getByRole('radiogroup', { name: t('conflict.partialOther') });
    const notice = group.closest<HTMLElement>('.notice')!;
    expect(notice).toHaveClass('tone-warning');
    expect(radio(group, t('conflict.number'))).toBeChecked();
    expect(screen.queryByText(t('dialog.overwrite.body'))).toBeNull();
    await pick(t('action.restartFresh'));
    expect(within(notice).getByText(t('dialog.overwrite.body'))).toBeInTheDocument();
  });

  it('다른 조건으로 받다 만 파일인데 붙일 번호가 없으면 까닭을 적고, 처음부터를 고르면 사라진다', async () => {
    const { pick } = show({ partial: { bytes: 10, sameJob: false, recording: false }, freeFileName: null });
    expect(document.getElementById(BLOCK_REASON_ID.noFreeName)).toHaveTextContent(t('conflict.noFreeName.body'));
    await pick(t('action.restartFresh'));
    expect(document.getElementById(BLOCK_REASON_ID.noFreeName)).toBeNull();
  });

  it('같은 작업의 받다 만 파일은 이어 가는 쪽이 기본이다', () => {
    show({ partial: { bytes: 10, sameJob: true, recording: false } });
    const group = screen.getByRole('radiogroup', { name: t('conflict.partial.title') });
    expect(radio(group, t('action.resume'))).toBeChecked();
    expect(group.closest('.notice')).toHaveClass('tone-info');
  });

  it('같은 이름의 파일은 열어 볼 수 있고, 여는 데 실패하면 알린다', async () => {
    const { toasts } = await import('../../stores/toast.svelte');
    const push = vi.spyOn(toasts, 'push');
    const c = { exists: true, freeFileName: 'x (2)' };
    show(c);
    const user = userEvent.setup();
    const open = screen.getByRole('button', { name: t('action.openFile') });
    await user.click(open);
    expect(api.openExistingOutput).toHaveBeenCalledExactlyOnceWith(check(c).path);
    expect(push).not.toHaveBeenCalled();
    vi.mocked(api.openExistingOutput).mockRejectedValueOnce(err('fileMissing'));
    await user.click(open);
    expect(push).toHaveBeenCalledExactlyOnceWith(errorCopy(err('fileMissing'), { place: 'other' }).title, 'danger');
  });
});

describe('내 영상이 아닐 때', () => {
  const OTHER = `${'0'.repeat(31)}c`;
  const show = (ownership: Ownership, over = {}) => render(OwnershipNotice, { ownership, channelName: '다른 채널', channelId: OTHER, ...over });
  const theirs = (over = {}) => errorCopy(err('notOwnContent'), { place: 'resolve', channelName: '다른 채널', myChannel: '내 채널', ...over });

  beforeEach(() => {
    auth.status = { ...signedInAs('a1', '내 채널'), delegationsCheckedAt: 1_760_000_000 };
  });
  afterEach(() => {
    auth.status = null;
  });

  it('영상의 채널과 로그인한 채널, 마지막으로 확인한 때를 적고 도움말은 단추와 떨어진 줄에 있다', async () => {
    show('notOwn');
    const notice = screen.getByText(theirs().title).closest<HTMLElement>('.notice')!;
    expect(notice).toHaveClass('tone-warning');
    expect(document.getElementById(BLOCK_REASON_ID.ownership)).toHaveTextContent(theirs().title);
    expect(notice).toHaveTextContent('영상의 채널: ‘다른 채널’');
    expect(notice).toHaveTextContent('로그인한 채널: ‘내 채널’');
    expect(within(notice).getByText(new RegExp(t('account.lastSeen', { time: '.+' })))).toBeInTheDocument();
    expect(within(notice).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([t('action.reresolve')]);
    const link = within(notice).getByRole('link', { name: helpLinkLabel('editors') });
    expect(link.closest('.notice-help')).not.toBeNull();
    expect(link.closest('.notice-actions, .notice-text')).toBeNull();
    await userEvent.setup().click(link);
    expect(api.openWebPage).toHaveBeenCalledExactlyOnceWith('help', 'editors');
  });

  it('로그인한 채널의 이름을 모르면 이름 없이 말한다', () => {
    auth.status = null;
    show('notOwn');
    expect(screen.getByText(theirs({ myChannel: undefined }).body)).toBeInTheDocument();
    expect(screen.queryByText(/로그인한 채널: /)).toBeNull();
  });

  it('맡은 채널이 있으면 맡은 채널도 된다고 말한다', () => {
    auth.status = { ...auth.status!, delegatedChannels: [{ channelId: 'zz', channelName: '맡은 채널' }] };
    show('notOwn');
    expect(screen.getByText('내 채널이나 맡은 채널의 영상만 다운로드할 수 있어요')).toBeInTheDocument();
  });

  it('관리자에게는 막지 않는 안내이고, 채널을 모르는 영상이면 그렇다고 말한다', () => {
    const { unmount } = show('adminOverride');
    expect(screen.getByText(t('receive.admin.otherChannel.title')).closest('.notice')).toHaveClass('tone-info');
    unmount();
    show('adminOverride', { channelId: null, channelKnown: false });
    expect(screen.getByText(t('receive.admin.unknown.title'))).toBeInTheDocument();
    expect(screen.queryByText(t('receive.admin.otherChannel.title'))).toBeNull();
  });

  it.each(['own', 'delegated', 'unchecked'] as const)('%s이면 아무것도 그리지 않는다', (ownership) => {
    show(ownership);
    expect(document.querySelector('.notice')).toBeNull();
  });
});
