// 위 막대의 다운로드 단추와 뜨는 목록(ADR-0812)
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, job, liveProg, prog } from '../../../test/jobFixtures';
import type { JobDto } from '../../bindings';
import { t } from '../../copy/ko';
import { COMPLETED_FOLD_AT } from '../../timing';

vi.mock('../../api', () => ({
  pauseJob: vi.fn(async () => {}),
  stopJob: vi.fn(async () => {}),
  resumeJob: vi.fn(async () => {}),
  removeJob: vi.fn(async () => {}),
  openOutput: vi.fn(async () => {}),
  revealOutput: vi.fn(async () => {}),
}));
const { default: ButtonHarness } = await import('../../../test/ButtonHarness.svelte');
const { afterDone } = await import('../../stores/afterDone.svelte');
const { jobs } = await import('../../stores/jobs.svelte');
const { emptyJobs } = await import('../../stores/jobs.apply');
const { platform } = await import('../../stores/platform.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { ui } = await import('../../stores/ui.svelte');

const setJobs = (...all: JobDto[]) => {
  jobs.state = { ...emptyJobs(), jobs: new Map(all.map((j) => [j.id, j])), progress: new Map(all.flatMap((j) => (j.progress ? [[j.id, j.progress] as const] : []))) };
  jobs.ready = true;
};
const panel = () => document.querySelector<HTMLElement>('#download-panel');
const toggle = () => document.querySelector<HTMLButtonElement>('[aria-controls="download-panel"]')!;
const ring = () => document.querySelector<HTMLElement>('.download-ring');
const dot = () => document.querySelector<HTMLElement>('.download-dot');
const outside = () => screen.getByRole('button', { name: '바깥' });
const done = (id: number) => job(id, { status: 'completed', finishedAt: id, finalBytes: 9 });

beforeEach(() => {
  vi.clearAllMocks();
  setJobs();
  jobs.hidden.clear();
  jobs.finishedOpen = false;
  jobs.panelOpen = false;
  jobs.unseenDone = false;
  jobs.focusRequest = null;
  jobs.confirm = jobs.stopConfirm = jobs.overwrite = null;
  afterDone.failed = null;
  platform.set('windows');
  ui.view = 'home';
  void toasts.clear();
});

describe('단추', () => {
  it('작업이 없거나 설정이면 없고, 이름이 개수와 상태를 말한다', async () => {
    render(ButtonHarness);
    expect(toggle()).toBeNull();
    setJobs(job(1, { status: 'running', progress: prog() }), done(2));
    await tick();
    expect(toggle()).toHaveAccessibleName(`${t('bar.jobs', { n: 2 })}, ${t('list.group.running', { n: 1 })}, ${t('list.group.finished', { n: 1 })}`);
    ui.view = 'settings';
    await tick();
    expect(toggle()).toBeNull();
    ui.view = 'files';
    await tick();
    expect(toggle()).not.toBeNull();
  });

  it('고리는 받는 중일 때만 있고 여럿이면 평균이다. 값을 모르면 빈 고리다', async () => {
    setJobs(done(1));
    render(ButtonHarness);
    expect(ring()).toBeNull();
    setJobs(job(1, { status: 'running', progress: prog({ bytes: 20, totalBytes: 100 }) }), job(2, { status: 'running', progress: prog({ bytes: 60, totalBytes: 100 }) }));
    await tick();
    expect(ring()!.style.getPropertyValue('--p')).toBe('40');
    setJobs(job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() }));
    await tick();
    expect(ring()!.style.getPropertyValue('--p')).toBe('0');
  });

  it('점: 닫은 사이 끝나면 생기고 목록을 열면 사라진다. 실패는 남아 있는 동안 빨갛다', async () => {
    setJobs(done(1));
    render(ButtonHarness);
    expect(dot()).toBeNull();
    jobs.unseenDone = true;
    await tick();
    expect(dot()).not.toHaveClass('failed');
    await userEvent.click(toggle());
    expect(dot()).toBeNull();
    expect(jobs.unseenDone).toBe(false);
    setJobs(job(1, { status: 'failed', error: err('network') }));
    await tick();
    expect(dot()).toHaveClass('failed');
  });
});

describe('뜨는 목록', () => {
  it('단추로 열고 닫는다. 초점은 단추에 남는다', async () => {
    setJobs(job(1), job(2));
    render(ButtonHarness);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(toggle()).toHaveFocus();
    expect(screen.getByRole('region', { name: t('list.title') })).toBe(panel());
    expect(panel()!.querySelectorAll('article[data-job-id]')).toHaveLength(2);
    await userEvent.click(toggle());
    expect(panel()).toBeNull();
  });

  it('바깥을 누르거나 초점이 나가거나 끌어 오면 닫히고, 토스트를 누르면 닫히지 않는다', async () => {
    setJobs(job(1));
    render(ButtonHarness);
    const reopen = async () => {
      jobs.panelOpen = true;
      await tick();
      expect(panel()).not.toBeNull();
    };
    await reopen();
    await fireEvent.pointerDown(screen.getByRole('button', { name: '토스트' }));
    screen.getByRole('button', { name: '토스트' }).focus();
    await tick();
    expect(panel()).not.toBeNull();
    await fireEvent.pointerDown(outside());
    expect(panel()).toBeNull();
    await reopen();
    outside().focus();
    await tick();
    expect(panel()).toBeNull();
    await reopen();
    // 목록의 파일을 창 밖으로 끄는 동안에는 그대로 있다
    await fireEvent.dragEnter(document.body, { dataTransfer: { types: ['Files'] } });
    expect(panel()).not.toBeNull();
    await fireEvent.dragEnter(document.body);
    expect(panel()).toBeNull();
  });

  it('확인 창을 누르는 동안 닫히지 않는다', async () => {
    setJobs(job(1, { status: 'running', progress: prog() }));
    render(ButtonHarness);
    await userEvent.click(toggle());
    jobs.request(1, 'cancel');
    const d = await screen.findByRole('alertdialog');
    await userEvent.click(within(d).getByRole('button', { name: t('dialog.cancel.keepRunning') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(panel()).not.toBeNull();
  });

  it('Esc는 닫고 단추로 돌아간다', async () => {
    setJobs(job(1));
    render(ButtonHarness);
    await userEvent.click(toggle());
    panel()!.querySelector<HTMLElement>('article')!.focus();
    expect(ui.escape()).toBe(true);
    await tick();
    expect(panel()).toBeNull();
    expect(toggle()).toHaveFocus();
    expect(ui.escape()).toBe(false);
  });

  it('설정에 갔다 오거나 비었다 다시 생기면 닫힌 채다', async () => {
    setJobs(job(1));
    render(ButtonHarness);
    for (const [away, back] of [
      [() => (ui.view = 'settings'), () => (ui.view = 'home')],
      [() => setJobs(), () => setJobs(job(1))],
    ] as const) {
      jobs.panelOpen = true;
      await tick();
      away();
      await tick();
      back();
      await tick();
      expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    }
  });

  it('마지막 하나를 지워 단추째 사라지면 초점은 본문의 첫 단추로 간다', async () => {
    setJobs(done(1));
    render(ButtonHarness);
    await userEvent.click(toggle());
    await userEvent.click(within(panel()!).getByRole('checkbox', { name: t('list.selectAll') }));
    await userEvent.click(within(panel()!).getByRole('button', { name: t('action.remove') }));
    await waitFor(() => expect(outside()).toHaveFocus());
    expect(toggle()).toBeNull();
  });

  it('닫았다 열면 고른 것이 풀려 있다', async () => {
    setJobs(done(1), done(2));
    render(ButtonHarness);
    await userEvent.click(toggle());
    await userEvent.click(within(panel()!).getByRole('checkbox', { name: t('list.selectAll') }));
    expect(panel()).toHaveTextContent(t('list.selected', { n: 2 }));
    await userEvent.click(toggle());
    await userEvent.click(toggle());
    for (const c of within(panel()!).getAllByRole('checkbox')) expect(c).not.toBeChecked();
  });

  it('목록에서 보기: 설정에서 나오고, 목록을 열고, 접힌 완료 그룹도 열어 그 행으로 간다', async () => {
    setJobs(...Array.from({ length: COMPLETED_FOLD_AT }, (_, i) => done(i + 1)));
    render(ButtonHarness);
    ui.goSettings();
    jobs.reveal(1);
    expect(ui.view).toBe('home');
    await waitFor(() => expect(document.querySelector('[data-job-id="1"]')).toHaveFocus());
    expect(jobs.finishedOpen).toBe(true);
  });

  it('모두 마친 뒤의 동작이 실패하면 저절로 열리고 초점은 옮기지 않는다', async () => {
    setJobs(done(1));
    render(ButtonHarness);
    outside().focus();
    afterDone.failed = 'sleep';
    await waitFor(() => expect(panel()).not.toBeNull());
    expect(outside()).toHaveFocus();
  });
});
