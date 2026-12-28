import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, job, liveProg, prog, signedInAs } from '../../../test/jobFixtures';
import type { JobDto } from '../../bindings';
import { t } from '../../copy/ko';
import { failedCopy, jobActionLabel, type JobAction } from '../../jobs';
import { COMPLETED_FOLD_AT } from '../../timing';

vi.mock('../../api', () => ({
  pauseJob: vi.fn(async () => {}),
  stopJob: vi.fn(async () => {}),
  resumeJob: vi.fn(async () => {}),
  removeJob: vi.fn(async () => {}),
  openOutput: vi.fn(async () => {}),
  revealOutput: vi.fn(async () => {}),
  startScheduledNow: vi.fn(async () => {}),
}));
const api = await import('../../api');
const { default: BarHarness } = await import('../../../test/BarHarness.svelte');
const { afterDone } = await import('../../stores/afterDone.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { jobs } = await import('../../stores/jobs.svelte');
const { emptyJobs } = await import('../../stores/jobs.apply');
const { platform } = await import('../../stores/platform.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { ui } = await import('../../stores/ui.svelte');

const setJobs = (...all: JobDto[]) => {
  jobs.state = { ...emptyJobs(), jobs: new Map(all.map((j) => [j.id, j])), progress: new Map(all.flatMap((j) => (j.progress ? [[j.id, j.progress] as const] : []))) };
  jobs.ready = true;
};
const bar = () => document.querySelector<HTMLElement>('.download-bar');
const row = () => document.querySelector<HTMLElement>('[data-bar-job]')!;
const barJob = () => Number(row().dataset.barJob);
const panel = () => document.querySelector<HTMLElement>('#download-panel');
const toggle = (n: number) => within(bar()!).getByRole('button', { name: t('bar.jobs', { n }) });
const act = () => row().querySelector<HTMLElement>('[data-action]');
const live = (over: Partial<JobDto> = {}) => job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg(), ...over });

beforeEach(() => {
  vi.clearAllMocks();
  setJobs();
  jobs.hidden.clear();
  jobs.finishedOpen = false;
  jobs.panelOpen = false;
  jobs.focusRequest = null;
  jobs.confirm = jobs.stopConfirm = jobs.overwrite = null;
  jobs.cookiesAtFailure.clear();
  afterDone.failed = null;
  auth.status = signedInAs('a1');
  platform.set('windows');
  ui.view = 'home';
  void toasts.clear();
});

describe('상태마다 막대에 보이는 것', () => {
  it('작업이 없거나 설정이면 막대가 없다', async () => {
    render(BarHarness);
    expect(bar()).toBeNull();
    setJobs(job(1));
    await tick();
    expect(bar()).not.toBeNull();
    ui.view = 'settings';
    await tick();
    expect(bar()).toBeNull();
    ui.view = 'files';
    await tick();
    expect(bar()).not.toBeNull();
  });

  it('빨간 점은 녹화 중일 때만 있다. 연결을 기다리는 동안에는 생방송 탭의 줄처럼 뺀다', async () => {
    setJobs(live());
    render(BarHarness);
    expect(row().querySelector('.bar-rec')).not.toBeNull();
    setJobs(live({ progress: liveProg({ phase: 'waitingNetwork' }) }));
    await tick();
    expect(row()).toHaveTextContent(t('job.phase.waitingNetwork'));
    expect(row().querySelector('.bar-rec')).toBeNull();
  });

  it('받는 중: 채널 · 제목 · 퍼센트 · 진행 막대 · 상태 줄 · [일시정지]', async () => {
    setJobs(job(1, { status: 'running', progress: prog(), channelName: '별마루' }));
    render(BarHarness);
    expect(bar()).toHaveAccessibleName(t('list.title'));
    expect(row()).toHaveTextContent(/별마루\s*영상 1\s*57%/);
    const p = within(row()).getByRole('progressbar', { name: t('a11y.jobStatus', { title: '영상 1', status: t('job.phase.downloading') }) });
    expect(p).toHaveAttribute('aria-valuenow', '57');
    expect(row()).toHaveTextContent(/다운로드 중 · 2\.\dGB \/ 4\.\dGB · .+ · 약 2분 남음/);
    const pause = within(row()).getByRole('button', { name: t('a11y.cardAction', { title: '영상 1', action: t('action.pause') }) });
    await userEvent.click(pause);
    expect(api.pauseJob).toHaveBeenCalledWith(1);
  });

  const cases: [string, JobDto, JobAction | null, boolean][] = [
    ['준비 중', job(1, { status: 'running', progress: prog({ phase: 'resolving', bytes: 0, totalBytes: null }) }), null, true],
    ['마무리 중', job(1, { status: 'running', progress: prog({ phase: 'finalizing' }) }), null, true],
    ['멈추는 중', job(1, { status: 'pausing', progress: prog() }), null, true],
    ['연결 대기 중', job(1, { status: 'running', progress: prog({ phase: 'waitingNetwork' }) }), 'pause', true],
    ['녹화 중', live(), 'stop', false],
    ['녹화 연결 대기', live({ progress: liveProg({ phase: 'waitingNetwork' }) }), 'stop', false],
    ['끊긴 녹화', live({ status: 'interrupted', progress: null, partialBytes: 9 }), 'finishRecording', false],
    ['받은 것 없는 끊긴 녹화', live({ status: 'interrupted', progress: null }), 'recordAgain', false],
    ['일시정지', job(1, { status: 'paused', progress: prog(), partialBytes: 9 }), 'resume', true],
    ['대기', job(1), null, false],
    ['예약', job(1, { scheduledAt: 1_900_000_000 }), 'startNow', false],
    ['완료', job(1, { status: 'completed', finalBytes: 9, finishedAt: 9 }), 'openFile', false],
    ['파일 없는 완료', job(1, { status: 'completed', missing: true, finishedAt: 9 }), 'openFolder', false],
    ['건너뜀', job(1, { status: 'skipped', finishedAt: 9 }), 'openFile', false],
  ];
  it.each(cases)('%s: 동작 단추는 많아야 하나', (_n, j, action, hasBar) => {
    setJobs(j);
    render(BarHarness);
    expect([...row().querySelectorAll('[data-action]')].map((e) => (e as HTMLElement).dataset.action)).toEqual(action ? [action] : []);
    if (action) expect(act()).toHaveAccessibleName(t('a11y.cardAction', { title: '영상 1', action: jobActionLabel(action, 'windows') }));
    expect(!!within(row()).queryByRole('progressbar')).toBe(hasBar);
    expect(row().querySelector('.bar-line')!.textContent!.trim()).not.toBe('');
  });

  it('실패: 진행 막대 대신 오류 제목, 첫 동작이 테두리 단추이고 [다운로드 n]은 조용하다', () => {
    const j = job(1, { status: 'failed', error: err('diskFull'), partialBytes: 9, progress: prog() });
    setJobs(j);
    render(BarHarness);
    expect(within(row()).queryByRole('progressbar')).toBeNull();
    expect(row().querySelector('.bar-line.failed')).toHaveTextContent(failedCopy(j, false)!.title);
    expect(row().querySelectorAll('[data-action]')).toHaveLength(1);
    expect(act()).not.toHaveClass('btn-ghost');
    expect(toggle(1)).toHaveClass('btn-ghost');
  });

  it('권한이 없어 막힌 작업은 그 까닭을 말하고 이어받기 단추가 없다', () => {
    auth.status = signedInAs('a1');
    setJobs(job(1, { status: 'paused', partialBytes: 9, channelId: 'zz' }));
    render(BarHarness);
    expect(row()).toHaveTextContent(t('job.otherChannel.body'));
    expect(act()).toBeNull();
  });

  it('막대에는 목록의 행이 없고 작업 번호만 있다', () => {
    setJobs(job(7));
    render(BarHarness);
    expect(barJob()).toBe(7);
    expect(bar()!.querySelector('article[data-job-id]')).toBeNull();
  });
});

describe('어느 작업을 보이나', () => {
  const running = (id: number) => job(id, { status: 'running', progress: prog() });
  const done = (id: number) => job(id, { status: 'completed', finishedAt: id, finalBytes: 9 });

  it('포인터가 막대 줄 안이면 끝난 뒤에도 그 작업이 남고, 나가면 다음 작업이다', async () => {
    setJobs(running(1), running(2));
    render(BarHarness);
    expect(barJob()).toBe(1);
    await fireEvent.pointerEnter(row());
    setJobs(done(1), running(2));
    await tick();
    expect(barJob()).toBe(1);
    await fireEvent.pointerLeave(row());
    expect(barJob()).toBe(2);
  });

  it('초점이 막대 줄 안이어도 그렇다. 펼친 면 안은 붙들지 않는다', async () => {
    setJobs(running(1), running(2));
    render(BarHarness);
    act()!.focus();
    setJobs(done(1), running(2));
    await tick();
    expect(barJob()).toBe(1);
    jobs.panelOpen = true;
    await tick();
    panel()!.querySelector<HTMLElement>('article')!.focus();
    await tick();
    expect(barJob()).toBe(2);
  });

  it('붙든 작업이 목록에서 빠져도 나갈 때까지 그 모습이 남고, 눌러도 아무 일이 없다', async () => {
    setJobs(running(1), running(2));
    render(BarHarness);
    await fireEvent.pointerEnter(row());
    setJobs(running(2));
    await tick();
    expect(row()).toHaveTextContent(/영상 1\s*57%\s*다운로드 중 · /);
    await fireEvent.click(act()!);
    expect(api.pauseJob).not.toHaveBeenCalled();
  });

  it('누르는 사이 그 자리의 동작이 바뀌면 실행하지 않는다', async () => {
    setJobs(running(1));
    render(BarHarness);
    const button = act()!;
    await fireEvent.pointerDown(button);
    setJobs(job(1, { status: 'paused', progress: prog(), partialBytes: 9 }));
    await tick();
    expect(act()!.dataset.action).toBe('resume');
    await fireEvent.pointerUp(button);
    await fireEvent.click(act()!);
    expect(api.resumeJob).not.toHaveBeenCalled();
    // 다시 누르면 된다
    await fireEvent.pointerDown(act()!);
    await fireEvent.click(act()!);
    expect(api.resumeJob).toHaveBeenCalledTimes(1);
  });
});

describe('누른 단추가 사라지거나 바뀔 때', () => {
  const running = (id: number) => job(id, { status: 'running', progress: prog() });
  const paused = () => job(1, { status: 'paused', progress: prog(), partialBytes: 9 });

  it('키보드로 멈추면 단추가 사라지는 동안 초점은 [다운로드 n]으로 간다', async () => {
    setJobs(running(1), running(2));
    render(BarHarness);
    act()!.focus();
    setJobs(job(1, { status: 'pausing', progress: prog() }), running(2));
    await tick();
    await tick();
    expect(act()).toBeNull();
    expect(toggle(2)).toHaveFocus();
  });

  it('앞서 Tab으로 지나간 것은 누름이 아니다: 낭독기가 누르면 실행한다', async () => {
    setJobs(running(1));
    render(BarHarness);
    act()!.focus();
    await fireEvent.keyDown(act()!, { key: 'Tab' });
    setJobs(paused());
    await tick();
    await fireEvent.click(act()!);
    expect(api.resumeJob).toHaveBeenCalledTimes(1);
  });

  it('누른 채 단추 밖으로 나갔다 돌아와 떼도 바뀐 동작은 실행하지 않는다', async () => {
    setJobs(running(1));
    render(BarHarness);
    await fireEvent.pointerDown(act()!);
    await fireEvent.pointerLeave(act()!);
    setJobs(paused());
    await tick();
    await fireEvent.pointerUp(act()!);
    await fireEvent.click(act()!);
    expect(api.resumeJob).not.toHaveBeenCalled();
  });
});

describe('펼친 면', () => {
  it('[다운로드 n]으로 펼치고 접는다. 초점은 단추에 남는다', async () => {
    setJobs(job(1), job(2));
    render(BarHarness);
    const b = toggle(2);
    expect(b).toHaveAttribute('aria-expanded', 'false');
    expect(b).toHaveAttribute('aria-controls', 'download-panel');
    expect(panel()).toBeNull();
    await userEvent.click(b);
    expect(b).toHaveAttribute('aria-expanded', 'true');
    expect(b).toHaveFocus();
    expect(panel()!.querySelectorAll('article[data-job-id]')).toHaveLength(2);
    await userEvent.click(b);
    expect(panel()).toBeNull();
  });

  it('Esc: 초점이 막대나 면 안이면 면만 접고 단추로, 밖이면 접지 않는다', async () => {
    setJobs(job(1));
    render(BarHarness);
    await userEvent.click(toggle(1));
    screen.getByRole('button', { name: '바깥' }).focus();
    ui.escape();
    await tick();
    expect(panel()).not.toBeNull();
    panel()!.querySelector<HTMLElement>('article')!.focus();
    expect(ui.escape()).toBe(true);
    await tick();
    expect(panel()).toBeNull();
    expect(toggle(1)).toHaveFocus();
  });

  it('목록에서 보기: 설정에서 나오고, 면을 펼치고, 접힌 완료 그룹도 열어 그 행으로 간다', async () => {
    const all = Array.from({ length: COMPLETED_FOLD_AT }, (_, i) => job(i + 1, { status: 'completed', finishedAt: i + 1, finalBytes: 9 }));
    setJobs(...all);
    render(BarHarness);
    ui.goSettings();
    jobs.reveal(1);
    expect(ui.view).toBe('home');
    await waitFor(() => expect(document.querySelector('[data-job-id="1"]')).toHaveFocus());
    expect(jobs.finishedOpen).toBe(true);
  });

  it('보이는 행이면 완료 그룹을 건드리지 않는다', async () => {
    const all = Array.from({ length: COMPLETED_FOLD_AT }, (_, i) => job(i + 1, { status: 'completed', finishedAt: i + 1, finalBytes: 9 }));
    setJobs(...all);
    render(BarHarness);
    jobs.reveal(COMPLETED_FOLD_AT);
    await waitFor(() => expect(document.querySelector(`[data-job-id="${COMPLETED_FOLD_AT}"]`)).toHaveFocus());
    expect(jobs.finishedOpen).toBe(false);
  });

  it('모두 마친 뒤의 동작이 실패하면 저절로 펼치고 초점은 두지 않는다', async () => {
    setJobs(job(1, { status: 'completed', finishedAt: 1, finalBytes: 9 }));
    render(BarHarness);
    const out = screen.getByRole('button', { name: '바깥' });
    out.focus();
    afterDone.failed = 'sleep';
    await waitFor(() => expect(panel()).not.toBeNull());
    expect(panel()).toHaveTextContent(t('afterDone.failed.body'));
    expect(out).toHaveFocus();
  });
});

describe('확인 창', () => {
  it('접힌 채 [녹화 마치기]를 눌러도 확인 창이 뜨고, 그만두면 누른 단추로 돌아온다', async () => {
    setJobs(live());
    render(BarHarness);
    await userEvent.click(act()!);
    const d = await screen.findByRole('alertdialog', { name: t('dialog.stopLive.title') });
    expect(panel()).toBeNull();
    await userEvent.click(within(d).getByRole('button', { name: t('dialog.cancel.live.keepRunning') }));
    await waitFor(() => expect(act()).toHaveFocus());
    expect(api.stopJob).not.toHaveBeenCalled();
  });

  it('면을 접어도 확인 창은 닫히지 않고, 설정으로 가면 닫힌다', async () => {
    setJobs(live());
    render(BarHarness);
    jobs.panelOpen = true;
    await tick();
    jobs.request(1, 'stop');
    await screen.findByRole('alertdialog');
    jobs.panelOpen = false;
    await tick();
    expect(jobs.stopConfirm).not.toBeNull();
    ui.goSettings();
    await tick();
    expect(jobs.stopConfirm).toBeNull();
  });

  it('녹화 확인을 연 단추가 사라졌으면 [다운로드 n]으로 간다', async () => {
    setJobs(live());
    render(BarHarness);
    await userEvent.click(act()!);
    await screen.findByRole('alertdialog');
    setJobs(live({ status: 'running', progress: liveProg({ phase: 'finalizing' }) }));
    jobs.stopConfirm = null;
    await waitFor(() => expect(toggle(1)).toHaveFocus());
  });
});

describe('막대가 사라질 때', () => {
  const done = job(1, { status: 'completed', finishedAt: 1, finalBytes: 9 });

  it('초점이 안에 있었으면 본문의 첫 조작 요소로 간다', async () => {
    setJobs(done);
    render(BarHarness);
    await userEvent.click(toggle(1));
    await userEvent.click(within(panel()!).getByRole('button', { name: t('list.clearFinished') }));
    await waitFor(() => expect(bar()).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: '첫 조작' })).toHaveFocus());
  });

  it('글을 치는 칸은 건너뛴다: Mod+Z가 방금 지운 항목을 되돌려야 한다', async () => {
    setJobs(done);
    render(BarHarness);
    screen.getByRole('button', { name: '첫 조작' }).before(document.createElement('input'));
    await userEvent.click(toggle(1));
    await userEvent.click(within(panel()!).getByRole('button', { name: t('list.clearFinished') }));
    await waitFor(() => expect(bar()).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: '첫 조작' })).toHaveFocus());
  });

  it('본문에 조작 요소가 없으면(채널 없는 빈 홈) [불러오기]로 간다', async () => {
    const form = document.createElement('form');
    form.className = 'urlbar';
    const load = form.appendChild(document.createElement('button'));
    document.body.append(form);
    setJobs(done);
    render(BarHarness);
    screen.getByRole('button', { name: '첫 조작' }).remove();
    await userEvent.click(toggle(1));
    await userEvent.click(within(panel()!).getByRole('button', { name: t('list.clearFinished') }));
    await waitFor(() => expect(bar()).toBeNull());
    await waitFor(() => expect(load).toHaveFocus());
    form.remove();
  });

  it('초점이 밖이었으면 옮기지 않는다', async () => {
    setJobs(done);
    render(BarHarness);
    const out = screen.getByRole('button', { name: '바깥' });
    out.focus();
    jobs.clearFinished();
    await waitFor(() => expect(bar()).toBeNull());
    expect(out).toHaveFocus();
  });

  it('되돌리면 접힌 채 돌아온다. n은 숨은 작업을 뺀 수다', async () => {
    setJobs(done, job(2, { status: 'completed', finishedAt: 2, finalBytes: 9 }));
    render(BarHarness);
    jobs.panelOpen = true;
    await tick();
    jobs.hidden.add(1);
    await tick();
    expect(toggle(1)).toHaveAttribute('aria-expanded', 'true');
    jobs.hidden.add(2);
    await waitFor(() => expect(bar()).toBeNull());
    jobs.hidden.clear();
    await tick();
    expect(toggle(2)).toHaveAttribute('aria-expanded', 'false');
  });
});
