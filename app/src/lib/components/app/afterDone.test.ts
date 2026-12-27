// 모두 받은 뒤 동작 화면(f6, UI 개편 F6-M4): 목록 제목 줄 Select·이유 줄·상태 줄·실패 안내(AC-F6-01·02·16), D9(AC-F6-14),
// D9가 대기열 맨 앞에서 보일 때만 보인 시간을 보고(T73.6 단위 몫, DC-73)
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AfterActionDto, CountdownDto, JobEvent, PowerAvailabilityDto } from '../../bindings';
import { t } from '../../copy/ko';
import { isDisabled, openOptions, pickOption, readOptions } from '../../../test/select';

class FakeChannel {
  onmessage: (e: JobEvent) => void = () => {};
}

vi.mock('../../api', () => ({
  Channel: FakeChannel,
  subscribeJobs: vi.fn(async () => []),
  afterActionState: vi.fn(),
  setAfterAction: vi.fn(),
  extendCountdown: vi.fn(async () => null),
  cancelCountdown: vi.fn(async () => null),
  countdownVisible: vi.fn(async () => null),
  onAfterAction: vi.fn(async () => () => {}),
}));

const api = await import('../../api');
const { afterDone } = await import('../../stores/afterDone.svelte');
const { announcer } = await import('../../stores/announce.svelte');
const { jobs } = await import('../../stores/jobs.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { platform } = await import('../../stores/platform.svelte');
const { default: JobList } = await import('../jobs/JobList.svelte');
const { default: AfterDoneDialog } = await import('./AfterDoneDialog.svelte');
const { default: DialogHarness } = await import('../ui/test/DialogHarness.svelte');

const state = (over: Partial<AfterActionDto> = {}, countdown: CountdownDto = { phase: 'idle' }): AfterActionDto => ({
  choice: 'nothing',
  sleep: 'available',
  shutDown: 'available',
  countdown,
  closed: null,
  failed: null,
  ...over,
});

/** 상주 영역이 다음 프레임에 넣는 글을 기다린다 */
const spoken = async (text: string) => waitFor(() => expect(announcer.message).toBe(text));

beforeEach(async () => {
  for (const f of [api.extendCountdown, api.cancelCountdown, api.countdownVisible, api.setAfterAction, api.afterActionState]) vi.mocked(f).mockClear();
  platform.set('linux');
  await jobs.start();
});

afterEach(() => {
  afterDone.apply(state());
  afterDone.dto = null;
  afterDone.failed = null;
  settings.dto = null;
});

describe('목록 제목 줄 Select(AC-F6-01·02·16)', () => {
  it('셸 상태를 읽기 전에는 그리지 않는다', () => {
    render(JobList);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('빈 목록에서도 제목 줄에 보이고 라벨이 이름, 항목 셋·기본 아무것도 안 하기·배타', async () => {
    const user = userEvent.setup();
    afterDone.apply(state());
    render(JobList);
    const sel = screen.getByRole('combobox', { name: t('afterDone.label') });
    expect(sel.closest('.list-head')).not.toBeNull();
    expect(await readOptions(user, sel)).toEqual([t('afterDone.none'), t('afterDone.sleep'), t('afterDone.shutdown')]);
    expect(sel).toHaveTextContent(t('afterDone.none'));
    const chosen = await readOptions(user, sel, (o) => o.getAttribute('aria-selected'));
    expect(chosen).toEqual(['true', 'false', 'false']);
    // 고를 수 없는 항목이 없으면 이유 줄·설명이 없고, 꺼져 있으면 상태 줄도 없다
    expect(sel).not.toHaveAttribute('aria-describedby');
    expect(document.querySelector('.after-done-lines')).toBeNull();
  });

  it('고르면 셸에 보내고 상태 줄이 제목 줄 아래에 보인다(라이브 영역 아님)', async () => {
    const user = userEvent.setup();
    afterDone.apply(state());
    vi.mocked(api.setAfterAction).mockImplementation(async (choice) => state({ choice }));
    render(JobList);
    await pickOption(user, screen.getByRole('combobox', { name: t('afterDone.label') }), t('afterDone.shutdown'));
    expect(api.setAfterAction).toHaveBeenCalledWith('shutDown');
    const status = await screen.findByText(t('afterDone.status.shutdown'));
    expect(status.closest('[aria-live],[role="status"],[role="alert"]')).toBeNull();
    // 제목 줄(.list-head) 다음 형제 줄
    expect(status.closest('.after-done-lines')?.previousElementSibling).toHaveClass('list-head');
    await pickOption(user, screen.getByRole('combobox'), t('afterDone.none'));
    await waitFor(() => expect(screen.queryByText(t('afterDone.status.shutdown'))).toBeNull());
  });

  it.each<[string, PowerAvailabilityDto, PowerAvailabilityDto, string]>([
    ['macOS 가짜(실측 전)', 'notVerified', 'notVerified', 'platform.mac.afterDoneReason'],
    ['Linux 끄기 허락 없음', 'available', 'notPermitted', 'platform.linux.afterDoneReason'],
  ])('%s: 못 하는 항목은 고를 수 없고 이유 줄이 Select의 설명이다', async (_n, sleep, shutDown, key) => {
    const user = userEvent.setup();
    afterDone.apply(state({ sleep, shutDown }));
    render(JobList);
    const sel = screen.getByRole('combobox', { name: t('afterDone.label') });
    const opts = await openOptions(user, sel);
    expect(opts.map(isDisabled)).toEqual([false, sleep !== 'available', shutDown !== 'available']);
    // 눌러도 고르지 않는다
    await user.click(opts[2]);
    expect(api.setAfterAction).not.toHaveBeenCalled();
    expect(sel).toHaveTextContent(t('afterDone.none'));
    await user.keyboard('{Escape}');
    const id = sel.getAttribute('aria-describedby');
    expect(id).toBeTruthy();
    const reason = document.getElementById(id!);
    expect(reason?.textContent).toBe(t(key as 'platform.mac.afterDoneReason'));
    expect(screen.getByRole('combobox', { description: t(key as 'platform.mac.afterDoneReason') })).toBe(sel);
  });

  it('셸이 거부하면 셸 값을 다시 읽어 Select를 되돌린다', async () => {
    const user = userEvent.setup();
    afterDone.apply(state());
    vi.mocked(api.setAfterAction).mockRejectedValueOnce({ code: 'invalidInput' });
    vi.mocked(api.afterActionState).mockResolvedValueOnce(state());
    render(JobList);
    await pickOption(user, screen.getByRole('combobox'), t('afterDone.sleep'));
    await waitFor(() => expect(api.afterActionState).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveTextContent(t('afterDone.none')));
  });

  it('실행 실패(C-f6-13)는 Select 아래 인라인 안내(제목 + 본문)이고, 닫거나 다시 고를 때까지 남는다', async () => {
    const user = userEvent.setup();
    afterDone.apply(state({ failed: 'shutDown' }));
    vi.mocked(api.setAfterAction).mockImplementation(async (choice) => state({ choice }));
    render(JobList);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(t('afterDone.failed.shutdown'));
    expect(alert).toHaveTextContent(t('afterDone.failed.body'));
    // 다음 상태(실패가 실리지 않은 이벤트)가 와도 남는다
    afterDone.apply(state());
    flushSync();
    expect(screen.getByText(t('afterDone.failed.shutdown'))).toBeInTheDocument();
    await pickOption(user, screen.getByRole('combobox'), t('afterDone.sleep'));
    await waitFor(() => expect(screen.queryByText(t('afterDone.failed.shutdown'))).toBeNull());
  });
});

describe('D9 카운트다운(AC-F6-14)', () => {
  it('셸이 열기를 요청하면 뜬다: alertdialog·제목·본문(30초)·채움 하나 = DOM 마지막 = 첫 포커스(앱이 연 링)·실행 단추 neutral', async () => {
    render(AfterDoneDialog);
    afterDone.apply(state({ choice: 'shutDown' }, { phase: 'pending', op: 'shutDown' }));
    const d = await screen.findByRole('alertdialog', { name: t('dialog.afterDoneShutdown.title') });
    expect(d).toHaveAccessibleDescription(t('dialog.afterDoneShutdown.body', { time: '30초' }));
    const btns = within(d).getAllByRole('button');
    expect(btns.map((b) => b.textContent?.trim())).toEqual([t('dialog.afterDone.extend'), t('dialog.afterDone.keep')]);
    expect(d.querySelectorAll('.btn-primary')).toHaveLength(1);
    expect(btns[1]).toHaveClass('btn-primary');
    expect(btns[0]).not.toHaveClass('btn-danger');
    expect(btns[0].className).not.toMatch(/danger/);
    await waitFor(() => expect(btns[1]).toHaveFocus());
    expect(btns[1]).toHaveAttribute('data-focus-ring');
    // 맨 앞에서 보인다고 셸에 보고한다
    await waitFor(() => expect(api.countdownVisible).toHaveBeenCalledWith(true));
  });

  it('본문 남은 초는 셸 값을 따르고 라이브 영역이 아니다', async () => {
    render(AfterDoneDialog);
    afterDone.apply(state({ choice: 'sleep' }, { phase: 'counting', op: 'sleep', remainingSecs: 17, visible: true }));
    const d = await screen.findByRole('alertdialog', { name: t('dialog.afterDoneSleep.title') });
    const body = within(d).getByText(t('dialog.afterDoneSleep.body', { time: '17초' }));
    expect(body.closest('[aria-live],[role="status"],[role="alert"]')).toBeNull();
  });

  it('Enter·[켜 두기]·Esc는 모두 취소(실행 막음)만 부르고 [더 기다리기]는 연장을 부르며 30초를 낭독한다', async () => {
    const user = userEvent.setup();
    render(AfterDoneDialog);
    afterDone.apply(state({ choice: 'shutDown' }, { phase: 'counting', op: 'shutDown', remainingSecs: 20, visible: true }));
    const d = await screen.findByRole('alertdialog');
    const keep = within(d).getByRole('button', { name: t('dialog.afterDone.keep') });
    await waitFor(() => expect(keep).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(api.cancelCountdown).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(api.cancelCountdown).toHaveBeenCalledTimes(2);
    await user.click(keep);
    expect(api.cancelCountdown).toHaveBeenCalledTimes(3);
    expect(api.extendCountdown).not.toHaveBeenCalled();
    await user.click(within(d).getByRole('button', { name: t('dialog.afterDone.extend') }));
    expect(api.extendCountdown).toHaveBeenCalledTimes(1);
    expect(api.cancelCountdown).toHaveBeenCalledTimes(3);
    await spoken(t('a11y.afterDone.extended', { time: '30초' }));
    // Tab은 두 단추 사이에 갇힌다
    await user.tab();
    expect(d.contains(document.activeElement)).toBe(true);
    await user.tab();
    expect(d.contains(document.activeElement)).toBe(true);
  });

  it('셸이 닫으면(켜 두기) 사라지고 낭독한다. 자동 중지도 같다', async () => {
    render(AfterDoneDialog);
    afterDone.apply(state({ choice: 'shutDown' }, { phase: 'counting', op: 'shutDown', remainingSecs: 20, visible: true }));
    await screen.findByRole('alertdialog');
    afterDone.apply(state({ choice: 'nothing', closed: 'cancelled' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await spoken(t('a11y.afterDone.cancelled'));
    afterDone.apply(state({ choice: 'shutDown' }, { phase: 'counting', op: 'shutDown', remainingSecs: 30, visible: true }));
    await screen.findByRole('alertdialog');
    afterDone.apply(state({ choice: 'shutDown', closed: 'autoStopped' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await spoken(t('a11y.afterDone.autoStopped'));
    expect(afterDone.dto?.choice).toBe('shutDown');
  });
});

describe('보인 시간 보고(T73.6 단위 몫, DC-73)', () => {
  it('다른 대화상자가 열려 있으면 D9는 대기열에서 기다리고 보임을 보고하지 않는다. 앞 대화상자가 닫히면 보고한다', async () => {
    const user = userEvent.setup();
    render(DialogHarness);
    render(AfterDoneDialog);
    await user.click(screen.getByRole('button', { name: '열기' }));
    await screen.findByRole('alertdialog', { name: '다운로드를 멈추고 닫을까요?' });
    afterDone.apply(state({ choice: 'shutDown' }, { phase: 'pending', op: 'shutDown' }));
    flushSync();
    await new Promise((r) => setTimeout(r, 30));
    expect(api.countdownVisible).not.toHaveBeenCalledWith(true);
    expect(screen.queryByRole('alertdialog', { name: t('dialog.afterDoneShutdown.title') })).toBeNull();
    await user.click(screen.getByRole('button', { name: '다운로드 계속' }));
    await screen.findByRole('alertdialog', { name: t('dialog.afterDoneShutdown.title') });
    await waitFor(() => expect(api.countdownVisible).toHaveBeenCalledWith(true));
    // 닫히면 보이지 않는다고 보고한다
    afterDone.apply(state({ choice: 'nothing', closed: 'cancelled' }));
    await waitFor(() => expect(api.countdownVisible).toHaveBeenLastCalledWith(false));
  });
});

describe('보임 보고 IPC 실패(Codex 리뷰 medium 8)', () => {
  afterEach(() => {
    vi.mocked(api.countdownVisible).mockReset();
    vi.mocked(api.countdownVisible).mockResolvedValue(null);
    afterDone.report(false);
  });

  it('보고가 한 번 실패하면 같은 값을 다시 보낸다(셸과 화면의 보임이 어긋난 채 남지 않는다)', async () => {
    vi.mocked(api.countdownVisible).mockRejectedValueOnce({ code: 'internal' });
    afterDone.report(true);
    await waitFor(() => expect(vi.mocked(api.countdownVisible).mock.calls.filter(([v]) => v === true)).toHaveLength(2), { timeout: 3000 });
    // 성공한 뒤에는 같은 값을 거듭 보내지 않는다
    afterDone.report(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(vi.mocked(api.countdownVisible).mock.calls.filter(([v]) => v === true)).toHaveLength(2);
  });

  it('실패 뒤 다시 보내기 전에 값이 바뀌면 새 값만 보낸다', async () => {
    afterDone.report(true);
    await waitFor(() => expect(api.countdownVisible).toHaveBeenLastCalledWith(true));
    vi.mocked(api.countdownVisible).mockClear();
    vi.mocked(api.countdownVisible).mockRejectedValueOnce({ code: 'internal' });
    afterDone.report(false);
    await waitFor(() => expect(api.countdownVisible).toHaveBeenCalledTimes(1));
    afterDone.report(true);
    await new Promise((r) => setTimeout(r, 1500));
    // 실패한 false는 셸에 닿지 않았고 지금 원하는 값은 셸이 이미 아는 true다: 더 보내지 않는다
    expect(vi.mocked(api.countdownVisible).mock.calls).toEqual([[false]]);
  });

  it('계속 실패하면 몇 번만 다시 보내고 멈춘다(로그인이 풀려 command가 막힌 경우)', async () => {
    vi.mocked(api.countdownVisible).mockRejectedValue({ code: 'notLoggedIn' });
    afterDone.report(true);
    await new Promise((r) => setTimeout(r, 4500));
    const n = vi.mocked(api.countdownVisible).mock.calls.length;
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThanOrEqual(4);
  });

  // 이슈 #349: 셸은 새 D9 발동 때 보임을 거짓으로 되돌린다(`after_action.rs` `observe`). 앞 D9의 '안 보임' 보고가 모두
  // 실패해 화면이 보낸 값을 참으로 들고 있어도, 새 D9의 '보임' 보고는 다시 나가야 셈이 시작된다
  const pending = state({ choice: 'shutDown' }, { phase: 'pending', op: 'shutDown' });
  const visibleCalls = () => vi.mocked(api.countdownVisible).mock.calls.map(([v]) => v);

  it('안 보임 보고가 재시도까지 4번 모두 실패해도 새 D9의 보임 보고는 다시 나간다', async () => {
    vi.useFakeTimers();
    try {
      afterDone.apply(pending);
      afterDone.report(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(visibleCalls()).toEqual([true]);
      // 새 작업이 생겨 D9가 저절로 닫히고, 그 '안 보임' 보고가 원래 호출과 재시도 셋 모두 실패한다
      vi.mocked(api.countdownVisible).mockClear();
      vi.mocked(api.countdownVisible).mockRejectedValue({ code: 'internal' });
      afterDone.apply(state({ choice: 'shutDown', closed: 'autoStopped' }));
      afterDone.report(false);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(visibleCalls()).toEqual([false, false, false, false]);
      // 다음 작업이 끝나 새 D9가 뜨고 맨 앞에서 보인다
      vi.mocked(api.countdownVisible).mockClear();
      vi.mocked(api.countdownVisible).mockResolvedValue(null);
      afterDone.apply(pending);
      afterDone.report(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(visibleCalls()).toEqual([true]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('앞 D9에 보낸 안 보임 보고가 새 D9 시작 뒤에 실패해도 다시 맞춘 값을 뒤집지 않는다', async () => {
    afterDone.apply(pending);
    afterDone.report(true);
    await waitFor(() => expect(visibleCalls()).toEqual([true]));
    let fail: (e: unknown) => void = () => {};
    vi.mocked(api.countdownVisible).mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    afterDone.apply(state({ choice: 'shutDown', closed: 'autoStopped' }));
    afterDone.report(false);
    afterDone.apply(pending);
    fail({ code: 'internal' });
    await new Promise((r) => setTimeout(r, 0));
    afterDone.report(true);
    await waitFor(() => expect(visibleCalls()).toEqual([true, false, true]));
    // 늦은 실패는 앞 세대 일이라 다시 보내지 않는다
    await new Promise((r) => setTimeout(r, 1200));
    expect(visibleCalls()).toEqual([true, false, true]);
  });
});
