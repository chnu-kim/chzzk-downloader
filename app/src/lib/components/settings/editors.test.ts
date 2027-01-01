import { render, screen, waitFor, within } from '@testing-library/svelte';
import { keepSepWithPrev } from '../../format/display';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError, EditorDto, EditorsDto } from '../../bindings';
import { signedInAs } from '../../../test/jobFixtures';
import { t } from '../../copy/ko';
import { dayText } from '../../when';
import { COPIED_LABEL_MS } from '../../timing';

vi.mock('../../api', () => ({
  editorsList: vi.fn(),
  editorsInvite: vi.fn(),
  editorsRemove: vi.fn(),
  editorsInviteCancel: vi.fn(),
  delegationsLeave: vi.fn(),
  authRetry: vi.fn(),
}));

const api = await import('../../api');
const { editors } = await import('../../stores/editors.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { announcer } = await import('../../stores/announce.svelte');
const { default: AccountSection } = await import('./AccountSection.svelte');

const A = 'a'.repeat(31) + '1';
const B = 'b'.repeat(31) + '2';
const C = 'c'.repeat(31) + '3';
const D = 'd'.repeat(31) + '4';
const SINCE = 1_760_000_000;

const ed = (channelId: string, channelName: string, status: EditorDto['status'] = 'active'): EditorDto => ({
  channelId,
  channelName,
  since: SINCE,
  status,
});

function list(over: Partial<EditorsDto> = {}): EditorsDto {
  return { editors: [], delegatedChannels: [], pendingInviteUntil: null, editorsMax: 10, delegationsMax: 20, ...over };
}

const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });

function signIn(over: Parameters<typeof Object.assign>[1] = {}) {
  auth.apply({ ...signedInAs(A), ...over });
  editors.onAuth(auth.status);
}

async function show(d: EditorsDto = list()) {
  vi.mocked(api.editorsList).mockResolvedValue(d);
  const view = render(AccountSection);
  await waitFor(() => expect(editors.load).toBe('ready'));
  return view;
}

const makeButton = () => screen.getByRole('button', { name: t('editors.invite.make') });

/** 행의 [편집자 그만두기] → 확인 대화상자(DC-54)의 실행 단추 */
async function leaveVia(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: t('a11y.leaveDelegation', { name }) }));
  const d = await screen.findByRole('alertdialog', { name: t('dialog.leave.title') });
  await user.click(within(d).getByRole('button', { name: t('delegated.leave') }));
}
const helpOf = (el: HTMLElement) => el.getAttribute('aria-describedby');

beforeEach(() => {
  for (const f of Object.values(api)) vi.mocked(f as () => unknown).mockReset();
  vi.mocked(api.editorsRemove).mockResolvedValue();
  vi.mocked(api.delegationsLeave).mockResolvedValue();
  toasts.clear();
  auth.reset();
  editors.reset();
  signIn();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('편집자 머리 행', () => {
  it('EV1 편집자가 없으면 도움말과 누를 수 있는 버튼', async () => {
    await show();
    expect(screen.getByText(t('editors.title'))).toBeInTheDocument();
    expect(screen.getByText(t('editors.empty'))).toBeInTheDocument();
    expect(makeButton()).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(t('delegated.title'))).toBeNull();
  });

  it('EV2 기다리는 초대가 있으면 기한을 말한다', async () => {
    const until = Math.floor(Date.now() / 1000) + 5 * 86400;
    await show(list({ pendingInviteUntil: until }));
    // 주소가 화면에 없으면 '새로 만들면 앞 주소는 쓸 수 없게 됨' 문장을 둘째 줄로 함께 말한다(DC-78 ③ (가), T78.4).
    // 상태 조각에 문장을 ` · `로 잇지 않는다(content.md §3.1-2, 검증 v2 copy-1)
    const help = t('editors.pending', { date: dayText(until, Date.now()) });
    // 보이는 글은 가운뎃점 앞 공백이 줄바꿈 없는 공백이다(keepSepWithPrev, 하네스 layout/sep-line-start)
    expect(makeButton()).toHaveAccessibleDescription(`${keepSepWithPrev(help)} ${t('editors.pending.replaceNote')}`);
    expect(document.querySelector('.help-note')).toHaveTextContent(t('editors.pending.replaceNote'));
    expect(makeButton().getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent).join(' ')).not.toContain(`· ${t('editors.pending.replaceNote')}`);
  });

  it('EV3 편집자 행: 이름은 <bdi> 안, 도움말은 부터/기다리는 중, 버튼 이름에 편집자 이름', async () => {
    await show(list({ editors: [ed(B, '편집자 하나'), ed(D, '편집자 둘', 'pending')] }));
    const one = document.querySelector(`[data-editor="${B}"]`) as HTMLElement;
    const two = document.querySelector(`[data-editor="${D}"]`) as HTMLElement;
    expect(one.querySelector('bdi')).toHaveTextContent('편집자 하나');
    expect(within(one).getByText(t('editors.since', { date: dayText(SINCE, Date.now()) }))).toBeInTheDocument();
    expect(within(two).getByText(t('editors.waiting', { date: dayText(SINCE, Date.now()) }))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 하나' }) })).toBeInTheDocument();
    // 편집자가 있으면 머리 행 도움말이 안내 문장
    expect(screen.getByText(t('editors.help'))).toBeInTheDocument();
  });

  it('EV4 상한이면 버튼이 aria-disabled이고 이유를 읽는다', async () => {
    const full = Array.from({ length: 10 }, (_, i) => ed(`e${i}`.padEnd(32, '0'), `편집자${i}`));
    await show(list({ editors: full }));
    const b = makeButton();
    expect(b).toHaveAttribute('aria-disabled', 'true');
    expect(b).toHaveAccessibleDescription(t('editors.limit', { n: 10 }));
  });

  it('EV5 오프라인이면 묻지 않고 버튼 셋이 모두 aria-disabled', async () => {
    signIn({ offline: { since: 1, graceUntil: 2 }, delegatedChannels: [{ channelId: C, channelName: '맡긴 채널' }] });
    vi.mocked(api.editorsList).mockResolvedValue(list());
    render(AccountSection);
    expect(api.editorsList).not.toHaveBeenCalled();
    const b = makeButton();
    expect(b).toHaveAttribute('aria-disabled', 'true');
    expect(b).toHaveAccessibleDescription(t('editors.offline'));
    expect(screen.getByRole('button', { name: t('a11y.leaveDelegation', { name: '맡긴 채널' }) })).toHaveAttribute('aria-disabled', 'true');
  });

  it('오프라인에서 [편집자 빼기]도 aria-disabled(Z11)', async () => {
    await show(list({ editors: [ed(B, '편집자 하나')] }));
    signIn({ offline: { since: 1, graceUntil: 2 } });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 하나' }) })).toHaveAttribute('aria-disabled', 'true'),
    );
  });

  it('처음 읽기가 실패하면 안내 문장', async () => {
    vi.mocked(api.editorsList).mockRejectedValue(appError('network'));
    render(AccountSection);
    expect(await screen.findByText(t('editors.loadFailed'))).toBeInTheDocument();
    expect(makeButton()).not.toHaveAttribute('aria-disabled');
  });
});

describe('초대 주소', () => {
  it('EV6 만들면 읽기 전용 칸에 주소가 나오고 [주소 복사]는 라벨이 잠깐 바뀐다', async () => {
    await show();
    const url = 'https://w.example.invalid/invite/cdi_testtoken';
    vi.mocked(api.editorsInvite).mockResolvedValue({ url, expiresAt: Math.floor(Date.now() / 1000) + 7 * 86400 });
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(makeButton());
    const field = await screen.findByRole('textbox', { name: t('editors.invite.label') });
    expect(field).toHaveTextContent(url);
    expect(field).toHaveAttribute('aria-readonly', 'true');
    expect(field).toHaveAccessibleDescription(`${t('editors.invite.help', { days: 7 })} ${t('editors.invite.once')}`);
    // 두 라벨을 같은 칸에 겹쳐 폭을 지키고, 보이지 않는 쪽은 .off(visibility: hidden)다
    const label = (key: 'action.copyUrl' | 'action.copied') => screen.getByText(t(key));
    expect(label('action.copied')).toHaveClass('off');
    expect(label('action.copyUrl')).not.toHaveClass('off');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await user.click(label('action.copyUrl'));
    expect(writeText).toHaveBeenCalledWith(url);
    await waitFor(() => expect(label('action.copyUrl')).toHaveClass('off'));
    expect(label('action.copied')).not.toHaveClass('off');
    await vi.advanceTimersByTimeAsync(COPIED_LABEL_MS + 50);
    expect(label('action.copied')).toHaveClass('off');
    expect(toasts.items).toHaveLength(0);
  });

  it('EV7 만들기 실패는 그 행 안에 alert 하나', async () => {
    await show();
    vi.mocked(api.editorsInvite).mockRejectedValue(appError('network'));
    await userEvent.setup().click(makeButton());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(t('editors.invite.failed'));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

describe('빼기·그만두기', () => {
  it('EV8 [편집자 빼기] 뒤 행이 사라지고 포커스는 다음 편집자의 버튼으로 간다', async () => {
    await show(list({ editors: [ed(B, '편집자 하나'), ed(D, '편집자 둘')] }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 하나' }) }));
    expect(document.querySelector(`[data-editor="${B}"]`)).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 둘' }) })).toHaveFocus(),
    );
    expect(toasts.current?.action?.label).toBe(t('action.undo'));
  });

  it('EV8 마지막 편집자를 빼면 포커스는 [초대 주소 만들기]로 간다', async () => {
    await show(list({ editors: [ed(B, '편집자 하나')] }));
    await userEvent.setup().click(screen.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 하나' }) }));
    await waitFor(() => expect(makeButton()).toHaveFocus());
  });

  it('EV9 맡은 채널이 없으면 머리 행이 없고, 있으면 머리 행과 채널 행이 있다', async () => {
    await show();
    expect(screen.queryByText(t('delegated.title'))).toBeNull();
  });

  it('T54.2·T54.4: [편집자 그만두기]는 확인 대화상자를 먼저 연다 — 첫 포커스·Enter·Esc = [편집자 유지], 막 누름은 닫지 않음, 확정 전 호출 0', async () => {
    await show(list({ delegatedChannels: [{ channelId: C, channelName: '맡긴 채널', since: SINCE }] }));
    const user = userEvent.setup();
    const rowBtn = screen.getByRole('button', { name: t('a11y.leaveDelegation', { name: '맡긴 채널' }) });
    await user.click(rowBtn);
    const d = await screen.findByRole('alertdialog', { name: t('dialog.leave.title') });
    // 채널 이름은 제목이 아니라 본문 첫 블록(길이 상한 없는 대상 이름, DC-70 70.2 일반 규칙): 설명 = 이름 블록 + 결과 문장
    expect(d.querySelector('h2')?.textContent).not.toContain('맡긴 채널');
    expect(d.querySelector('.dialog-body > :first-child')?.textContent).toBe('맡긴 채널');
    expect(d).toHaveAccessibleDescription(`맡긴 채널 ${t('dialog.leave.body')}`);
    const keep = within(d).getByRole('button', { name: t('dialog.leave.keep') });
    const go = within(d).getByRole('button', { name: t('delegated.leave') });
    // 안전 쪽 = 오른쪽 끝 채움(primary)·첫 포커스, 실행 = 왼쪽 secondary danger
    await waitFor(() => expect(keep).toHaveFocus());
    expect(keep).toHaveClass('btn-primary');
    expect(go).not.toHaveClass('btn-primary');
    expect(go).toHaveClass('tone-danger');
    expect(go.compareDocumentPosition(keep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 실행 단추 이름은 공통 확인 키가 아니다
    expect(t('delegated.leave')).not.toBe(t('common.close'));
    // Enter(첫 포커스) = 유지
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.delegationsLeave).not.toHaveBeenCalled();
    await waitFor(() => expect(rowBtn).toHaveFocus());
    // Esc = 유지
    await user.click(rowBtn);
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.delegationsLeave).not.toHaveBeenCalled();
    // 막(바깥) 누름은 닫지 않고 포커스는 대화상자 안에
    await user.click(rowBtn);
    const d2 = await screen.findByRole('alertdialog');
    await user.click(document.querySelector('.scrim') as HTMLElement);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(d2.contains(document.activeElement)).toBe(true);
    expect(api.delegationsLeave).not.toHaveBeenCalled();
    await user.click(within(d2).getByRole('button', { name: t('delegated.leave') }));
    await waitFor(() => expect(api.delegationsLeave).toHaveBeenCalledExactlyOnceWith(C));
  });

  it('EV9 [편집자 그만두기]는 확인 뒤 보내고 토스트를 띄운다', async () => {
    await show(list({ delegatedChannels: [{ channelId: C, channelName: '맡긴 채널', since: SINCE }] }));
    signIn({ delegatedChannels: [{ channelId: C, channelName: '맡긴 채널' }] });
    expect(screen.getByText(t('delegated.title'))).toBeInTheDocument();
    expect(screen.getByText(t('delegated.help'))).toBeInTheDocument();
    const row = document.querySelector(`[data-delegated="${C}"]`) as HTMLElement;
    expect(within(row).getByText(t('editors.since', { date: dayText(SINCE, Date.now()) }))).toBeInTheDocument();
    await leaveVia(userEvent.setup(), '맡긴 채널');
    await waitFor(() => expect(api.delegationsLeave).toHaveBeenCalledWith(C));
    await waitFor(() => expect(toasts.current?.message).toBe(t('toast.delegationLeft', { name: '맡긴 채널' })));
    await waitFor(() => expect(document.querySelector(`[data-delegated="${C}"]`)).toBeNull());
  });

  it('EV10 값이 auth에서 온 맡은 채널 행은 날짜 줄이 없다', async () => {
    signIn({ delegatedChannels: [{ channelId: C, channelName: '맡긴 채널' }] });
    vi.mocked(api.editorsList).mockRejectedValue(appError('network'));
    render(AccountSection);
    await waitFor(() => expect(editors.load).toBe('failed'));
    const row = document.querySelector(`[data-delegated="${C}"]`) as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.querySelector('.row-help')).toBeNull();
  });

  it('EV11 편집자 이름의 방향 제어 문자는 화면에 남지 않는다', async () => {
    await show(list({ editors: [ed(B, '‮편집자')] }));
    const row = document.querySelector(`[data-editor="${B}"]`) as HTMLElement;
    expect(row.querySelector('bdi')!.textContent).toBe('편집자');
  });

  it('빼기 실패는 행 안에 alert', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show(list({ editors: [ed(B, '편집자 하나')] }));
    vi.mocked(api.editorsRemove).mockRejectedValue(appError('network'));
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(
      screen.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 하나' }) }),
    );
    await vi.advanceTimersByTimeAsync(7000);
    const row = document.querySelector(`[data-editor="${B}"]`) as HTMLElement;
    expect(await within(row).findByRole('alert')).toHaveTextContent(t('editors.remove.failed'));
    expect(helpOf(makeButton())).toBeTruthy();
  });
});

describe('화면 수명·포커스(EV12~EV15, 리뷰 반영)', () => {
  function held<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((res) => (resolve = res));
    return { promise, resolve };
  }

  it('EV12 다시 만든 주소에는 앞 주소의 [복사했어요]가 남지 않는다', async () => {
    await show();
    const exp = Math.floor(Date.now() / 1000) + 7 * 86400;
    vi.mocked(api.editorsInvite).mockResolvedValueOnce({ url: 'https://w.example.invalid/invite/cdi_one', expiresAt: exp });
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await user.click(makeButton());
    await screen.findByLabelText(t('editors.invite.label'));
    const label = (key: 'action.copyUrl' | 'action.copied') => screen.getByText(t(key));
    await user.click(label('action.copyUrl'));
    await waitFor(() => expect(label('action.copied')).not.toHaveClass('off'));
    vi.mocked(api.editorsInvite).mockResolvedValueOnce({ url: 'https://w.example.invalid/invite/cdi_two', expiresAt: exp });
    await user.click(makeButton());
    await waitFor(() => expect(screen.getByRole('textbox', { name: t('editors.invite.label') })).toHaveTextContent('https://w.example.invalid/invite/cdi_two'));
    expect(label('action.copied')).toHaveClass('off');
    expect(label('action.copyUrl')).not.toHaveClass('off');
  });

  it('복사 중 주소가 바뀌면 앞 주소의 [복사했어요]를 낭독하지 않는다', async () => {
    await show();
    const exp = Math.floor(Date.now() / 1000) + 7 * 86400;
    vi.mocked(api.editorsInvite)
      .mockResolvedValueOnce({ url: 'https://w.example.invalid/invite/cdi_one', expiresAt: exp })
      .mockResolvedValueOnce({ url: 'https://w.example.invalid/invite/cdi_two', expiresAt: exp });
    const h = held<void>();
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockReturnValueOnce(h.promise);
    const say = vi.spyOn(announcer, 'say');
    await user.click(makeButton());
    await screen.findByLabelText(t('editors.invite.label'));
    await user.click(screen.getByText(t('action.copyUrl')));
    await user.click(makeButton());
    await waitFor(() => expect(screen.getByRole('textbox', { name: t('editors.invite.label') })).toHaveTextContent('https://w.example.invalid/invite/cdi_two'));
    h.resolve();
    await tickAll();
    expect(say).not.toHaveBeenCalledWith(t('action.copied'));
  });

  it('EV13 그만두기 응답 전에 포커스를 옮겼으면 성공 뒤에 빼앗지 않는다', async () => {
    const X = 'e'.repeat(31) + '5';
    await show(
      list({
        delegatedChannels: [
          { channelId: C, channelName: '채널 엑스', since: SINCE },
          { channelId: X, channelName: '채널 와이', since: SINCE },
        ],
      }),
    );
    const h = held<void>();
    vi.mocked(api.delegationsLeave).mockReturnValueOnce(h.promise);
    const user = userEvent.setup();
    await leaveVia(user, '채널 엑스');
    makeButton().focus(); // Tab으로 다른 곳에 갔다
    h.resolve();
    await waitFor(() => expect(document.querySelector(`[data-delegated="${C}"]`)).toBeNull());
    await tickAll();
    expect(makeButton()).toHaveFocus();
  });

  it('EV13 포커스가 사라진 행에 남아 body로 떨어졌으면 다음 행으로 옮긴다', async () => {
    const X = 'e'.repeat(31) + '5';
    await show(
      list({
        delegatedChannels: [
          { channelId: C, channelName: '채널 엑스', since: SINCE },
          { channelId: X, channelName: '채널 와이', since: SINCE },
        ],
      }),
    );
    await leaveVia(userEvent.setup(), '채널 엑스');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: t('a11y.leaveDelegation', { name: '채널 와이' }) })).toHaveFocus(),
    );
  });

  it('EV13 dto가 없는 경로: 응답 뒤 auth-changed로 행이 사라질 때 포커스가 다음 행으로 간다', async () => {
    const X = 'e'.repeat(31) + '5';
    const refs = [
      { channelId: C, channelName: '채널 엑스' },
      { channelId: X, channelName: '채널 와이' },
    ];
    signIn({ delegatedChannels: refs });
    vi.mocked(api.editorsList).mockRejectedValue(appError('network'));
    render(AccountSection);
    await waitFor(() => expect(editors.load).toBe('failed'));
    expect(editors.dto).toBeNull();
    const user = userEvent.setup();
    await leaveVia(user, '채널 엑스');
    await waitFor(() => expect(api.delegationsLeave).toHaveBeenCalledWith(C));
    await waitFor(() => expect(toasts.current?.message).toBe(t('toast.delegationLeft', { name: '채널 엑스' })));
    await tickAll();
    expect(document.querySelector(`[data-delegated="${C}"]`)).not.toBeNull(); // 아직 auth-changed 전
    signIn({ delegatedChannels: [refs[1]] });
    await waitFor(() => expect(document.querySelector(`[data-delegated="${C}"]`)).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: t('a11y.leaveDelegation', { name: '채널 와이' }) })).toHaveFocus(),
    );
  });

  it('EV13 dto가 없는 경로: 응답 뒤 포커스를 옮겼으면 행이 사라져도 빼앗지 않는다', async () => {
    const X = 'e'.repeat(31) + '5';
    const refs = [
      { channelId: C, channelName: '채널 엑스' },
      { channelId: X, channelName: '채널 와이' },
    ];
    signIn({ delegatedChannels: refs });
    vi.mocked(api.editorsList).mockRejectedValue(appError('network'));
    render(AccountSection);
    await waitFor(() => expect(editors.load).toBe('failed'));
    await leaveVia(userEvent.setup(), '채널 엑스');
    await waitFor(() => expect(toasts.current?.message).toBe(t('toast.delegationLeft', { name: '채널 엑스' })));
    await tickAll();
    makeButton().focus();
    signIn({ delegatedChannels: [refs[1]] });
    await waitFor(() => expect(document.querySelector(`[data-delegated="${C}"]`)).toBeNull());
    await tickAll();
    expect(makeButton()).toHaveFocus();
  });

  it('EV14 기다리는 편집자 빼기도 응답 전에 옮긴 포커스를 빼앗지 않는다', async () => {
    await show(list({ editors: [ed(B, '편집자 하나', 'pending'), ed(D, '편집자 둘')] }));
    const h = held<void>();
    vi.mocked(api.editorsRemove).mockReturnValueOnce(h.promise);
    await userEvent.setup().click(screen.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 하나' }) }));
    makeButton().focus();
    h.resolve();
    await waitFor(() => expect(document.querySelector(`[data-editor="${B}"]`)).toBeNull());
    await tickAll();
    expect(makeButton()).toHaveFocus();
  });

  it('EV15 설정을 떠난 뒤 실패한 지연 빼기는 다시 들어오면 그 행 안에 alert', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const view = await show(list({ editors: [ed(B, '편집자 하나')] }));
    vi.mocked(api.editorsRemove).mockRejectedValue(appError('network'));
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(
      screen.getByRole('button', { name: t('a11y.removeEditor', { name: '편집자 하나' }) }),
    );
    view.unmount(); // 홈으로
    await vi.advanceTimersByTimeAsync(7000);
    expect(api.editorsRemove).toHaveBeenCalledWith(B);
    await show(list({ editors: [ed(B, '편집자 하나')] }));
    const row = document.querySelector(`[data-editor="${B}"]`) as HTMLElement;
    expect(within(row).getByRole('alert')).toHaveTextContent(t('editors.remove.failed'));
  });
});

async function tickAll() {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

describe('계정 행 [다시 연결]·계정 절 포커스(DC-03 ②④)', () => {
  it('오프라인이면 [다시 연결] 1개가 [로그아웃…]보다 앞, 온라인이면 0(T03.3)', async () => {
    signIn({ offline: { since: SINCE, graceUntil: SINCE + 86400 } });
    vi.mocked(api.editorsList).mockResolvedValue(list());
    // 오프라인이면 편집자 목록을 읽지 않으므로 그리기만 한다
    const view = render(AccountSection);
    const reconnect = screen.getAllByRole('button', { name: t('auth.reconnect') });
    expect(reconnect).toHaveLength(1);
    const logout = screen.getByRole('button', { name: t('account.logout') });
    expect(reconnect[0].compareDocumentPosition(logout) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    view.unmount();
    signIn();
    await show();
    expect(screen.queryByRole('button', { name: t('auth.reconnect') })).toBeNull();
    expect(screen.getByRole('button', { name: t('account.logout') })).toBeInTheDocument();
  });

  it('[다시 연결]을 누르면 authRetry를 부르고, 풀리면 토스트 없음 · 뒤에도 오프라인이면 auth.reconnectFailed 토스트(DC-03 ④)', async () => {
    const user = userEvent.setup();
    const offline = { offline: { since: SINCE, graceUntil: SINCE + 86400 } };
    signIn(offline);
    vi.mocked(api.editorsList).mockResolvedValue(list());
    // 1) 다시 연결 성공: 오프라인이 풀린 상태가 온다
    vi.mocked(api.authRetry).mockResolvedValueOnce({ ...signedInAs(A) });
    const view = render(AccountSection);
    await user.click(screen.getByRole('button', { name: t('auth.reconnect') }));
    await waitFor(() => expect(api.authRetry).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: t('auth.reconnect') })).toBeNull());
    // auth.reconnectFailed는 시도 시각({time})을 담는다(C-84-5): 시각 없는 뒤쪽 문장으로 찾는다
    const failed = (m: string) => m.endsWith(t('auth.reconnectFailed').replace(/^\{time\}에 /, '').slice(-25));
    expect(toasts.items.map((i) => i.message).some(failed)).toBe(false);
    view.unmount();
    // 2) 뒤에도 오프라인: 실패 토스트
    signIn(offline);
    vi.mocked(api.authRetry).mockResolvedValueOnce({ ...signedInAs(A), ...offline });
    render(AccountSection);
    await user.click(screen.getByRole('button', { name: t('auth.reconnect') }));
    await waitFor(() => expect(api.authRetry).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toasts.items.map((i) => i.message).some(failed)).toBe(true));
    expect(toasts.items.map((i) => i.message).find(failed)).toMatch(/^(오전|오후) \d{1,2}:\d\d에 /);
  });

  it('계정 절 포커스 요청(ui.focusAccount)을 한 번 받아 제목 h2로 옮기고 요청을 비운다. 첫 포커스는 [로그아웃…]이 아니다(T03.2·T03.8)', async () => {
    const { ui } = await import('../../stores/ui.svelte');
    signIn();
    ui.focusAccount = true;
    await show();
    const h2 = screen.getByRole('heading', { name: t('settings.account'), level: 2 });
    await waitFor(() => expect(h2).toHaveFocus());
    expect(ui.focusAccount).toBe(false);
    expect(h2).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('button', { name: t('account.logout') })).not.toHaveFocus();
  });
});

// ── UI 개편 DC-78(계정·편집자 절) · DF-X16 ──
describe('계정 절 위계·목록·초대 주소(DC-78)', () => {
  // vitest는 CSS를 싣지 않아(계산 굵기 0) 원천 글을 읽는다. 실제 계산 굵기는 하네스 settings/tier 탐침이 본다(T78.9)
  const uiCss = readFileSync('src/styles/ui.css', 'utf8');
  const tokensCss = readFileSync('src/styles/tokens.css', 'utf8');
  const listsOf = () => [...document.querySelectorAll<HTMLElement>('[role="list"]')];
  const labelOf = (list: HTMLElement) => document.getElementById(list.getAttribute('aria-labelledby') ?? '')?.textContent?.trim();

  it('T78.1 계정 행 설명에 허가 범위 조각 없음 · stateText 1, deck에서 account.scope 키를 지웠다', async () => {
    const ko = Object.values(import.meta.glob('/src/lib/copy/ko.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];
    expect(ko).not.toContain("'account.scope'");
    signIn({ verifiedAt: Math.floor(Date.now() / 1000) - 60 });
    await show();
    const row = document.getElementById('l-account')!.closest('.row')!;
    expect(row.querySelectorAll('.row-help')).toHaveLength(1);
    expect(row.textContent).not.toContain('허가받은');
  });

  it('T78.2 첫 단 = 계정 행·편집자 머리·맡은 채널 머리(.row-head)와 쿠키 펼침 행 머리, 둘째 단(listitem)은 머리 모양이 아니다. 첫 단 굵기 600 ≠ 둘째 단 400', async () => {
    signIn({ delegatedChannels: [{ channelId: C, channelName: '맡긴 채널' }] });
    await show(list({ editors: [ed(B, '편집자 하나')], delegatedChannels: [{ channelId: C, channelName: '맡긴 채널', since: SINCE }] }));
    const heads = [...document.querySelectorAll('.row-head > .row-main > .row-label')].map((e) => e.textContent?.trim());
    expect(heads).toEqual([auth.status!.channelName, t('editors.title'), t('delegated.title')]);
    // 쿠키 펼침 행 머리는 그룹 바로 아래 펼침 행의 summary 라벨(첫 단, 같은 규칙으로 굵게)
    const cookie = document.querySelector('.disclosure-row > summary > .row-main > .row-label');
    expect(cookie).toHaveTextContent(t('dialog.legacy.item.cookies'));
    for (const li of document.querySelectorAll('[role="listitem"]')) expect(li).not.toHaveClass('row-head');
    // 굵기는 ui.css 한 규칙: 첫 단 두 선택자 → --weight-strong(600), 둘째 단은 .row-label 기본(400)
    const rule = /\.row-head > \.row-main > \.row-label,\s*\.surface-group > \.disclosure-row > summary > \.row-main > \.row-label \{\s*font-weight: var\(--weight-strong\);/;
    expect(uiCss).toMatch(rule);
    expect(tokensCss).toMatch(/--weight-strong: 600;/);
    expect(tokensCss).toMatch(/--weight-regular: 400;/);
  });

  it('T78.3 편집자 n명 → 머리 라벨로 이름 붙은 list 1 안 listitem n, 0명 → list 0. 맡은 채널도 같음', async () => {
    signIn({ delegatedChannels: [{ channelId: C, channelName: '맡긴 채널' }] });
    await show(list({ editors: [ed(B, '편집자 하나'), ed(D, '편집자 둘', 'pending')], delegatedChannels: [{ channelId: C, channelName: '맡긴 채널', since: SINCE }] }));
    const lists = listsOf();
    expect(lists.map(labelOf)).toEqual([t('editors.title'), t('delegated.title')]);
    expect(within(lists[0]).getAllByRole('listitem')).toHaveLength(2);
    expect(within(lists[1]).getAllByRole('listitem')).toHaveLength(1);
    // 라벨 id는 머리 행 라벨 자신
    expect(document.getElementById(lists[0].getAttribute('aria-labelledby')!)).toHaveClass('row-label');
  });

  it('T78.3 0명이면 목록이 없다', async () => {
    await show(list());
    expect(listsOf()).toHaveLength(0);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('T78.4 보낸 초대가 있고 주소가 화면에 없으면 머리 행 도움말에 무효 조건 조각 1회, [초대 주소 만들기]가 그 도움말로 설명된다', async () => {
    const until = Math.floor(Date.now() / 1000) + 5 * 86400;
    await show(list({ pendingInviteUntil: until }));
    const note = t('editors.pending.replaceNote');
    const descIds = makeButton().getAttribute('aria-describedby')!.split(' ');
    const desc = descIds.map((id) => document.getElementById(id)!.textContent).join(' ');
    expect(desc.split(note)).toHaveLength(2);
    expect(document.body.textContent!.split(note)).toHaveLength(2);
  });

  it('T78.5·T78.6 주소가 보이면 무효 조각 0, 다시 볼 수 없음 조각 1회(주소 값의 설명), 값은 자르지 않은 감긴 글 전체', async () => {
    const until = Math.floor(Date.now() / 1000) + 7 * 86400;
    await show(list({ pendingInviteUntil: until - 86400 }));
    const url = 'https://w.example.invalid/invite/cdi_' + 'x'.repeat(120);
    vi.mocked(api.editorsInvite).mockResolvedValue({ url, expiresAt: until });
    await userEvent.setup().click(makeButton());
    const value = await screen.findByRole('textbox', { name: t('editors.invite.label') });
    expect(document.body.textContent).not.toContain(t('editors.pending.replaceNote'));
    const once = t('editors.invite.once');
    expect(document.body.textContent!.split(once)).toHaveLength(2);
    const ids = value.getAttribute('aria-describedby')!.split(' ');
    expect(ids.some((id) => document.getElementById(id)!.textContent === once)).toBe(true);
    // 보이는 글자 = 주소 전체, 고를 수 있고 읽기 전용, 입력 요소가 아니라 감긴 글(한 줄 칸에서 잘리던 DF-59)
    expect(value.textContent).toBe(url);
    expect(value).toHaveClass('selectable');
    expect(value).toHaveAttribute('aria-readonly', 'true');
    expect(value.tagName).not.toBe('INPUT');
    expect(screen.getByRole('button', { name: t('action.copyUrl') })).toBeInTheDocument();
  });

  it('DF-X16 목록을 처음 읽는 동안 [초대 주소 만들기]는 막혀 눌러도 만들지 않는다. 만드는 중 두 번 눌러도 호출 1회', async () => {
    let answer: (d: EditorsDto) => void = () => {};
    vi.mocked(api.editorsList).mockImplementation(() => new Promise((res) => (answer = res)));
    render(AccountSection);
    const user = userEvent.setup();
    // 불러오는 중은 이유 문장 없는 막힘이 아니라 바쁨이다(DC-13 ① 예외, M19a 리뷰 D1): aria-busy가 있고,
    // aria-disabled만 홀로 있지 않으며, 막힘 이유를 찾을 aria-describedby도 빈 도움말을 가리키지 않는다
    expect(makeButton()).toHaveAttribute('aria-busy', 'true');
    expect(makeButton().getAttribute('aria-describedby') ?? '').toBe('');
    await user.click(makeButton());
    expect(api.editorsInvite).not.toHaveBeenCalled();
    answer(list());
    await waitFor(() => expect(makeButton()).not.toHaveAttribute('aria-busy'));
    expect(makeButton()).not.toHaveAttribute('aria-disabled');
    let made: (v: { url: string; expiresAt: number }) => void = () => {};
    vi.mocked(api.editorsInvite).mockImplementation(() => new Promise((res) => (made = res)));
    await user.click(makeButton());
    await user.click(makeButton());
    expect(api.editorsInvite).toHaveBeenCalledTimes(1);
    made({ url: 'https://w.example.invalid/invite/cdi_one', expiresAt: Math.floor(Date.now() / 1000) + 7 * 86400 });
    await screen.findByRole('textbox', { name: t('editors.invite.label') });
  });
});
