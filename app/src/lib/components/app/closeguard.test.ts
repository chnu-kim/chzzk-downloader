import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError } from '../../bindings';
import { t } from '../../copy/ko';
import { QUIT_FLUSH_MS } from '../../timing';

vi.mock('../../api', () => ({
  onCloseRequested: vi.fn(),
  quit: vi.fn(),
}));

const api = await import('../../api');
const { toasts } = await import('../../stores/toast.svelte');
const { jobs } = await import('../../stores/jobs.svelte');
const { fromSnapshot } = await import('../../stores/jobs.apply');
const { job, liveProg } = await import('../../../test/jobFixtures');
const { default: CloseGuard } = await import('./CloseGuard.svelte');

/** 셸의 close-requested(다운로드 중 수, 아직 시각 안 온 예약 수). 예약 수를 빼면 0 */
let fire: (n: number, scheduled?: number) => void = () => {};
const unlisten = vi.fn();

beforeEach(() => {
  unlisten.mockReset();
  vi.mocked(api.onCloseRequested).mockReset().mockImplementation(async (cb) => {
    fire = (n, scheduled = 0) => cb(n, scheduled);
    return unlisten;
  });
  vi.mocked(api.quit).mockReset();
  toasts.clear();
});

async function mounted() {
  const r = render(CloseGuard);
  await waitFor(() => expect(api.onCloseRequested).toHaveBeenCalled());
  return r;
}

describe('D1 창 닫기 확인', () => {
  it('close-requested가 오면 다운로드 중 수와 함께 뜨고 기본 포커스는 다운로드 계속', async () => {
    await mounted();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fire(2);
    const d = await screen.findByRole('alertdialog', { name: t('dialog.close.title') });
    expect(
      within(d).getByText(t('dialog.close.body', { n: 2 })),
    ).toBeInTheDocument();
    await waitFor(() => expect(within(d).getByRole('button', { name: t('dialog.cancel.keepRunning') })).toHaveFocus());
    // 오른쪽(primary, 첫 포커스)이 안전한 쪽, 왼쪽(secondary)이 실행 쪽이다
    expect(within(d).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([t('dialog.close.confirm'), t('dialog.cancel.keepRunning')]);
    expect(within(d).getByRole('button', { name: t('dialog.cancel.keepRunning') })).toHaveClass('btn-primary');
    expect(within(d).getByRole('button', { name: t('dialog.close.confirm') })).not.toHaveClass('btn-primary');
    // 열린 채 다시 오면 수만 바뀐다
    fire(1);
    expect(await within(d).findByText(t('dialog.close.body', { n: 1 }))).toBeInTheDocument();
  });

  it('다운로드 계속·Esc는 닫기만 하고 quit을 부르지 않는다', async () => {
    const user = userEvent.setup();
    await mounted();
    fire(1);
    await user.click(await screen.findByRole('button', { name: t('dialog.cancel.keepRunning') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fire(1);
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.quit).not.toHaveBeenCalled();
  });

  it('[닫기]는 quit을 한 번만 부르고 그동안 진행 중으로 막고, [다운로드 계속]도 닫지 않는다', async () => {
    let done!: () => void;
    vi.mocked(api.quit).mockReturnValue(new Promise<void>((r) => (done = r)));
    const user = userEvent.setup();
    await mounted();
    fire(3);
    const d = await screen.findByRole('alertdialog');
    const close = within(d).getByRole('button', { name: t('dialog.close.confirm') });
    await user.click(close);
    // loading 버튼은 disabled가 아니라 aria-busy + aria-disabled다(포커스는 남는다)
    await waitFor(() => expect(close).toHaveAttribute('aria-busy', 'true'));
    expect(close).toHaveAttribute('aria-disabled', 'true');
    // 종료 중에는 [다운로드 계속]을 눌러도 닫히지 않는다(되돌릴 수 없는데 닫히는 척하지 않게)
    await user.click(within(d).getByRole('button', { name: t('dialog.cancel.keepRunning') }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await user.click(close);
    expect(api.quit).toHaveBeenCalledTimes(1);
    done();
  });

  it('[닫기]는 quit 전에 남은 토스트를 비워 지연 삭제를 확정한다(ADR-0033)', async () => {
    const closed: string[] = [];
    toasts.push('지웠어요', 'success', { action: { label: t('action.undo'), run: () => {} }, onclose: (r) => closed.push(r) });
    vi.mocked(api.quit).mockImplementation(async () => {
      expect(closed).toEqual(['clear']);
    });
    const user = userEvent.setup();
    await mounted();
    fire(1);
    const d = await screen.findByRole('alertdialog');
    await user.click(within(d).getByRole('button', { name: t('dialog.close.confirm') }));
    await waitFor(() => expect(api.quit).toHaveBeenCalledTimes(1));
    expect(closed).toEqual(['clear']);
  });

  it('[닫기]는 지연 삭제의 확정이 끝나기 전에는 quit을 부르지 않는다(실패해도 종료한다)', async () => {
    let finish!: (e: unknown) => void;
    toasts.push('지웠어요', 'success', { action: { label: t('action.undo'), run: () => {} }, onclose: () => new Promise((_, j) => (finish = j)) });
    const user = userEvent.setup();
    await mounted();
    fire(1);
    const d = await screen.findByRole('alertdialog');
    await user.click(within(d).getByRole('button', { name: t('dialog.close.confirm') }));
    await new Promise((r) => setTimeout(r, 20));
    expect(api.quit).not.toHaveBeenCalled();
    finish(new Error('x'));
    await waitFor(() => expect(api.quit).toHaveBeenCalledTimes(1));
  });

  it('확정이 끝나지 않으면 QUIT_FLUSH_MS 뒤에 quit한다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      toasts.push('지웠어요', 'success', { action: { label: t('action.undo'), run: () => {} }, onclose: () => new Promise(() => {}) });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await mounted();
      fire(1);
      const d = await screen.findByRole('alertdialog');
      await user.click(within(d).getByRole('button', { name: t('dialog.close.confirm') }));
      await vi.advanceTimersByTimeAsync(QUIT_FLUSH_MS - 10);
      expect(api.quit).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(20);
      expect(api.quit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('quit이 실패하면 알리고 다시 누를 수 있다', async () => {
    const e: AppError = { code: 'internal', message: 'x', stage: null, resumable: false, payload: null };
    vi.mocked(api.quit).mockRejectedValueOnce(e);
    const user = userEvent.setup();
    await mounted();
    fire(1);
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: t('dialog.close.confirm') }));
    await waitFor(() => expect(toasts.items.map((t) => t.kind)).toEqual(['danger']));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fire(1);
    const again = within(await screen.findByRole('alertdialog'));
    expect(again.getByRole('button', { name: t('dialog.close.confirm') })).not.toHaveAttribute('aria-disabled', 'true');
    expect(again.getByRole('button', { name: t('dialog.cancel.keepRunning') })).toBeEnabled();
  });

  it('사라지면 그만 듣는다', async () => {
    const r = await mounted();
    r.unmount();
    expect(unlisten).toHaveBeenCalled();
  });
});

describe('D1 창 닫기 확인: 녹화 중인 생방송이 섞였을 때(ADR-0025)', () => {
  it('제목·본문·실행 라벨이 "녹화를 마치고 저장한다"로 바뀌고 안전한 쪽은 그대로다', async () => {
    jobs.state = fromSnapshot([
      job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() }),
      job(2, { status: 'running' }),
    ]);
    try {
      await mounted();
      fire(2);
      const d = await screen.findByRole('alertdialog', { name: t('dialog.closeLive.title') });
      expect(within(d).getByText(t('dialog.closeLive.body', { n: 2 }))).toBeInTheDocument();
      expect(within(d).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
        t('dialog.closeLive.confirm'),
        t('dialog.cancel.keepRunning'),
      ]);
      await waitFor(() => expect(within(d).getByRole('button', { name: t('dialog.cancel.keepRunning') })).toHaveFocus());
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });

  it('다운로드 중인 것이 전부 생방송이면 본문에 일시정지가 없다', async () => {
    jobs.state = fromSnapshot([
      job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() }),
    ]);
    try {
      await mounted();
      fire(1);
      const d = await screen.findByRole('alertdialog', { name: t('dialog.closeLive.title') });
      expect(within(d).getByText(t('dialog.closeLive.allBody', { n: 1 }))).toBeInTheDocument();
      expect(d.textContent).not.toContain('일시정지');
      // 생방송만이면 유지 단추도 '녹화'이고 다운로드 낱말 0(UI 개편 DC-26 ②, T26.7)
      expect(d.textContent).not.toContain('다운로드');
      expect(within(d).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
        t('dialog.closeLive.confirm'),
        t('dialog.cancel.live.keepRunning'),
      ]);
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });

  it('셸이 센 수보다 프런트의 다운로드 중 생방송이 많아도(상태가 늦게 옴) 전부 생방송 문구다(D5와 같은 셈)', async () => {
    jobs.state = fromSnapshot([
      job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() }),
      job(2, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() }),
    ]);
    try {
      await mounted();
      fire(1);
      const d = await screen.findByRole('alertdialog', { name: t('dialog.closeLive.title') });
      expect(within(d).getByText(t('dialog.closeLive.allBody', { n: 1 }))).toBeInTheDocument();
      expect(d.textContent).not.toContain('일시정지');
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });

  it('생방송이 없거나 이미 끝났으면 일반 문구다', async () => {
    jobs.state = fromSnapshot([job(1, { kind: 'live', playbackKind: 'live', status: 'completed' })]);
    try {
      await mounted();
      fire(1);
      await screen.findByRole('alertdialog', { name: t('dialog.close.title') });
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });
});

// UI 개편 DC-69 69.2(T69.1): 세 분기 모두 단추 둘(실행 neutral + 채움 [다운로드 계속]), 확인란·셋째 단추 0, primary·Esc는 quit 0회
describe('D1 세 분기 단추(DC-69)', () => {
  const cases = [
    { name: '일반', jobs: [job(2, { status: 'running' })], n: 1, title: 'dialog.close.title', confirm: 'dialog.close.confirm' },
    {
      name: '생방송 섞임',
      jobs: [job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() }), job(2, { status: 'running' })],
      n: 2,
      title: 'dialog.closeLive.title',
      confirm: 'dialog.closeLive.confirm',
    },
    {
      name: '전부 생방송',
      jobs: [job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() })],
      n: 1,
      title: 'dialog.closeLive.title',
      confirm: 'dialog.closeLive.confirm',
    },
  ] as const;
  for (const c of cases)
    it(`${c.name}: 실행 neutral·채움 오른쪽 끝·확인란 0, [다운로드 계속]·Esc는 quit 0회`, async () => {
      jobs.state = fromSnapshot([...c.jobs]);
      try {
        const user = userEvent.setup();
        await mounted();
        fire(c.n);
        const d = await screen.findByRole('alertdialog', { name: t(c.title) });
        const buttons = within(d).getAllByRole('button');
        expect(buttons).toHaveLength(2);
        expect(buttons[0]).toHaveTextContent(t(c.confirm));
        expect(buttons[0]).not.toHaveClass('tone-danger');
        expect(buttons[1]).toHaveClass('btn-primary');
        expect(d.querySelectorAll('input, [role="checkbox"], [role="switch"]')).toHaveLength(0);
        await user.click(buttons[1]);
        await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
        fire(c.n);
        await screen.findByRole('alertdialog');
        await user.keyboard('{Escape}');
        await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
        expect(api.quit).not.toHaveBeenCalled();
      } finally {
        jobs.state = fromSnapshot([]);
      }
    });
});

// f7 DC-F7.8(AC-F7-14 프런트 몫): 다운로드 중 0 + 아직 시각 안 온 예약만 있으면 D1 형식의 예약 판. 오른쪽 끝 채움 = 첫 포커스 =
// [창 열어 두기], 왼쪽 [닫기]는 회색 테두리(neutral, 채움 아님), Esc = 창 유지, 확인란("다시 묻지 않기") 없음. 다운로드 중과 함께면 보통 D1 하나
describe('D1 예약 판(DC-F7.8)', () => {
  it('예약만 남으면 예약 판: 문구표 C-f7-12 그대로, 첫 포커스 [창 열어 두기], 단추 둘·확인란 0', async () => {
    await mounted();
    fire(0, 2);
    const d = await screen.findByRole('alertdialog', { name: t('dialog.closeScheduled.title') });
    expect(within(d).getByText(t('dialog.closeScheduled.body', { n: 2 }))).toBeInTheDocument();
    const keepBtn = within(d).getByRole('button', { name: t('dialog.closeScheduled.keep') });
    await waitFor(() => expect(keepBtn).toHaveFocus());
    const buttons = within(d).getAllByRole('button');
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([t('common.close'), t('dialog.closeScheduled.keep')]);
    expect(buttons[1]).toHaveClass('btn-primary');
    expect(buttons[0]).not.toHaveClass('btn-primary');
    expect(buttons[0]).not.toHaveClass('tone-danger');
    expect(d.querySelectorAll('input, [role="checkbox"], [role="switch"]')).toHaveLength(0);
    // 다운로드 중 판의 낱말은 없다
    expect(d.textContent).not.toContain(t('dialog.cancel.keepRunning'));
    expect(d.textContent).not.toContain(t('dialog.close.confirm'));
  });

  it('[창 열어 두기]·Esc·Enter(첫 포커스)는 창을 둔다(quit 0회)', async () => {
    const user = userEvent.setup();
    await mounted();
    fire(0, 1);
    let d = await screen.findByRole('alertdialog', { name: t('dialog.closeScheduled.title') });
    await user.click(within(d).getByRole('button', { name: t('dialog.closeScheduled.keep') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fire(0, 1);
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fire(0, 1);
    d = await screen.findByRole('alertdialog');
    await waitFor(() => expect(within(d).getByRole('button', { name: t('dialog.closeScheduled.keep') })).toHaveFocus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.quit).not.toHaveBeenCalled();
  });

  it('[닫기]는 quit을 한 번 부른다(예약은 jobs.json에 남는다: 셸 몫)', async () => {
    let done!: () => void;
    vi.mocked(api.quit).mockReturnValue(new Promise<void>((r) => (done = r)));
    const user = userEvent.setup();
    await mounted();
    fire(0, 3);
    const d = await screen.findByRole('alertdialog', { name: t('dialog.closeScheduled.title') });
    const close = within(d).getByRole('button', { name: t('common.close') });
    await user.click(close);
    await waitFor(() => expect(close).toHaveAttribute('aria-busy', 'true'));
    await user.click(close);
    expect(api.quit).toHaveBeenCalledTimes(1);
    done();
  });

  it('다운로드 중과 예약이 함께면 보통 D1 하나(다운로드 중 수)', async () => {
    jobs.state = fromSnapshot([job(2, { status: 'running' })]);
    try {
      await mounted();
      fire(1, 2);
      const d = await screen.findByRole('alertdialog', { name: t('dialog.close.title') });
      expect(within(d).getByText(t('dialog.close.body', { n: 1 }))).toBeInTheDocument();
      expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
      expect(d.textContent).not.toContain(t('dialog.closeScheduled.keep'));
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });

  it('열린 채 다시 오면 판이 바뀐다(예약 판 → 다운로드 중이 생기면 보통 D1)', async () => {
    await mounted();
    fire(0, 1);
    await screen.findByRole('alertdialog', { name: t('dialog.closeScheduled.title') });
    fire(1, 0);
    await screen.findByRole('alertdialog', { name: t('dialog.close.title') });
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
  });

  // F7-M4 리뷰 D1: 예약 판이 열린 채 예약 시각이 와서 작업이 시작되면 셸은 close-requested를 다시 보내지 않는다.
  // 그때 [닫기]는 그 작업을 일시정지하므로 판은 프런트 상태만으로 보통 D1(다운로드 중 수)로 바뀌어야 한다
  it('예약 판이 열린 채 예약이 시작되면(close-requested 없이) 보통 D1로 바뀌고 [닫기]는 일시정지 문구다', async () => {
    const user = userEvent.setup();
    try {
      await mounted();
      fire(0, 1);
      const d = await screen.findByRole('alertdialog', { name: t('dialog.closeScheduled.title') });
      // 셸 1초 틱이 예약을 풀어 pump가 시작했다: 프런트 상태만 바뀐다
      jobs.state = fromSnapshot([job(5, { status: 'running' })]);
      await screen.findByRole('alertdialog', { name: t('dialog.close.title') });
      expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
      expect(within(d).getByText(t('dialog.close.body', { n: 1 }))).toBeInTheDocument();
      expect(within(d).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
        t('dialog.close.confirm'),
        t('dialog.cancel.keepRunning'),
      ]);
      expect(d.textContent).not.toContain(t('dialog.closeScheduled.keep'));
      // 안전한 쪽은 여전히 창을 둔다
      await user.click(within(d).getByRole('button', { name: t('dialog.cancel.keepRunning') }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(api.quit).not.toHaveBeenCalled();
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });

  it('예약 판이 열린 채 다운로드 중이 아닌 상태 변화(대기·완료)로는 예약 판 그대로다', async () => {
    try {
      await mounted();
      fire(0, 1);
      await screen.findByRole('alertdialog', { name: t('dialog.closeScheduled.title') });
      jobs.state = fromSnapshot([job(5, { status: 'queued' }), job(6, { status: 'completed' })]);
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.getByRole('alertdialog', { name: t('dialog.closeScheduled.title') })).toBeInTheDocument();
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });

  it('셸이 다운로드 중 1 이상을 보냈으면 그 수를 쓴다(프런트 상태가 늦어도 본문 {n}은 셸 수)', async () => {
    jobs.state = fromSnapshot([job(5, { status: 'running' }), job(6, { status: 'running' })]);
    try {
      await mounted();
      fire(1, 1);
      const d = await screen.findByRole('alertdialog', { name: t('dialog.close.title') });
      expect(within(d).getByText(t('dialog.close.body', { n: 1 }))).toBeInTheDocument();
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });
});
