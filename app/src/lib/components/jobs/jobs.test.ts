import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobDto, JobEvent, SettingsDto } from '../../bindings';
import { err, job, liveProg, prog, signedInAs } from '../../../test/jobFixtures';
import { t } from '../../copy/ko';
import { failedCopy, jobActionLabel, qualityText } from '../../jobs';
import { errorCopy, helpLinkLabel } from '../../copy/errors';
import { formatFileSize } from '../../format/bytes';
import { COMPLETED_FOLD_AT, RECOVERY_NOTICE_MS, RECOVERY_SILENT_MS } from '../../timing';
import { keepSepWithPrev } from '../../format/display';
import { jobRowName } from '../../../test/jobRow';

class FakeChannel {
  onmessage: (e: JobEvent) => void = () => {};
}

vi.mock('../../api', () => ({
  Channel: FakeChannel,
  subscribeJobs: vi.fn(),
  pauseJob: vi.fn(),
  stopJob: vi.fn(),
  resumeJob: vi.fn(),
  removeJob: vi.fn(),
  clearFinished: vi.fn(),
  openOutput: vi.fn(),
  revealOutput: vi.fn(),
  openAppFolder: vi.fn(),
  pickFolder: vi.fn(),
  resolve: vi.fn(),
  openWebPage: vi.fn(),
  startScheduledNow: vi.fn(),
}));

const api = await import('../../api');
const { jobs } = await import('../../stores/jobs.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { platform } = await import('../../stores/platform.svelte');
const { ui } = await import('../../stores/ui.svelte');
const { resolver } = await import('../../stores/resolve.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { default: JobList } = await import('./JobList.svelte');
const { power } = await import('../../stores/power.svelte');
const { localMinuteOfDay, rateWindowNote } = await import('../../rateWindow');
const { default: GlobalShortcuts } = await import('../app/GlobalShortcuts.svelte');
const { AUTH_DISABLED } = await import('../../stores/auth.svelte');
const { setInputModality } = await import('../../inputModality');
const { default: AppBanners } = await import('../app/AppBanners.svelte');

const baseSettings: SettingsDto = {
  downloadFolder: null,
  effectiveDownloadFolder: '/Users/me/Movies/VOD Clip Downloader',
  useNaverCookies: false,
  naverCookiesSaved: false,
  lastQualityLabel: null,
  lastUrl: null,
  recentVods: [],
  segmentConcurrency: 4,
  maxParallelDownloads: 2,
  autoResumeInterrupted: false,
  importedFrom: null,
  textScale: 'default',
  theme: 'system',
  keepAwake: true,
  embedMetadata: true,
  saveChat: false,
  chatSubtitle: 'ass',
  fileNameTemplate: null,
  totalRateLimit: null,
  jobRateLimit: null,
  notifyCompleted: true,
  notifyProblems: true,
  askDownloadFolder: false,
  lastAskFolder: null,
  rateWindow: { enabled: false, start: 480, end: 1200, totalRateLimit: null },
  guide: 'done',
  guideTipSeen: true,
};

let send: (e: JobEvent) => void = () => {};

async function load(list: JobDto[]) {
  vi.mocked(api.subscribeJobs).mockImplementationOnce(async (c) => {
    const ch = c as unknown as FakeChannel;
    send = (e) => ch.onmessage(e);
    return list;
  });
  await jobs.start();
  jobs.bannerDismissed = false;
  jobs.confirm = null;
  jobs.overwrite = null;
  jobs.hidden.clear();
  jobs.finishedOpen = false;
}

/** 행의 [⋯]를 열고 항목을 누른다 */
async function pickMenu(user: ReturnType<typeof userEvent.setup>, item: HTMLElement, title: string, label: string) {
  await user.click(within(item).getByRole('button', { name: t('a11y.more', { title }) }));
  await user.click(await screen.findByRole('menuitem', { name: label }));
}

beforeEach(() => {
  toasts.clear();
  for (const f of [api.pauseJob, api.stopJob, api.resumeJob, api.removeJob, api.clearFinished, api.openOutput, api.revealOutput, api.openAppFolder]) {
    vi.mocked(f).mockReset().mockResolvedValue(undefined as never);
  }
  settings.dto = { ...baseSettings };
  platform.set('linux');
});

afterEach(() => {
  auth.status = null;
  resolver.state = { kind: 'idle' };
  settings.dto = null;
  platform.set('linux');
});

describe('빈 상태 두 종류(J13)', () => {
  it('기록이 없으면 첫 실행 안내: 제목(h3)·범위·3단계 ol, 완료 항목 지우기 버튼 없음', async () => {
    auth.status = signedInAs('a1');
    await load([]);
    render(JobList);
    // 목록 제목(h2) 아래 패널 제목은 h3(UI 개편 DC-23 23-1)
    expect(screen.getByRole('heading', { level: 3, name: t('list.empty.title') })).toBeInTheDocument();
    expect(screen.getByText(t('list.empty.title'))).toBeInTheDocument();
    expect(screen.getByText(t('list.empty.scope'))).toBeInTheDocument();
    const steps = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(steps).toEqual([t('list.empty.step1'), t('list.empty.step2'), t('list.empty.step3')]);
    expect(screen.queryByText(t('list.cleared'))).toBeNull();
    // 지울 것이 없으면 버튼 자체가 없다
    expect(screen.queryByRole('button', { name: t('list.clearFinished') })).toBeNull();
  });

  it('맡은 채널이 있으면 범위 문장이 넓어진다', async () => {
    auth.status = { ...signedInAs('a1'), delegatedChannels: [{ channelId: 'c3', channelName: '맡긴 채널' }] };
    await load([]);
    render(JobList);
    expect(screen.getByText(t('list.empty.scopeDelegated'))).toBeInTheDocument();
    expect(screen.queryByText(t('list.empty.scope'))).toBeNull();
  });

  // T23.2(UI 개편 DC-23 23-2): 범위 줄은 로그인 상태를 처음 안 렌더에 한 번 정하고, 끝내 모르면 없다
  it('로그인 상태를 모르면 범위 줄이 없고 제목·단계는 있다', async () => {
    await load([]);
    const { container } = render(JobList);
    expect(screen.getByText(t('list.empty.title'))).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(container.querySelector('.empty > p')).toBeNull();
  });

  it('범위 줄은 처음 안 값으로 고정된다(확인 중 → 맡은 채널이 생겨도 같은 화면에서는 바뀌지 않는다)', async () => {
    await load([]);
    auth.status = { ...signedInAs('a1'), state: 'checking' };
    render(JobList);
    await tick();
    expect(screen.getByText(t('list.empty.scope'))).toBeInTheDocument();
    auth.status = { ...signedInAs('a1'), delegatedChannels: [{ channelId: 'c3', channelName: '맡긴 채널' }] };
    await tick();
    expect(screen.getByText(t('list.empty.scope'))).toBeInTheDocument();
    expect(screen.queryByText(t('list.empty.scopeDelegated'))).toBeNull();
  });

  it('카드·불러오는 중·불러오기 오류가 떠 있으면 기록이 없어도 한 줄(b), 닫으면 첫 실행 안내(a)로', async () => {
    auth.status = signedInAs('a1');
    await load([]);
    render(JobList);
    expect(screen.getByText(t('list.empty.title'))).toBeInTheDocument();
    resolver.state = { kind: 'loading', gen: 1, url: 'https://chzzk.naver.com/video/1' };
    await tick();
    expect(screen.getByText(t('list.cleared'))).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
    resolver.state = { kind: 'error', gen: 1, url: 'x', error: err('network'), cookiesAtFailure: false };
    await tick();
    expect(screen.getByText(t('list.cleared'))).toBeInTheDocument();
    resolver.state = { kind: 'idle' };
    await tick();
    expect(screen.getByText(t('list.empty.title'))).toBeInTheDocument();
    expect(screen.queryByText(t('list.cleared'))).toBeNull();
  });

  it('맡은 채널이 없으면 기존 범위 문장이다', async () => {
    auth.status = signedInAs('a1');
    await load([]);
    render(JobList);
    expect(screen.getByText(t('list.empty.scope'))).toBeInTheDocument();
  });

  it('최근 영상이 있으면 비운 뒤: list.cleared 한 줄만', async () => {
    settings.dto = {
      ...baseSettings,
      recentVods: [{ url: 'https://chzzk.naver.com/video/9', title: '지난 방송', kind: 'vod', date: null }],
    };
    await load([]);
    render(JobList);
    expect(screen.getByText(t('list.cleared'))).toBeInTheDocument();
    expect(screen.queryByText(t('list.empty.title'))).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('마지막 주소가 있어도 비운 뒤다', async () => {
    settings.dto = { ...baseSettings, lastUrl: 'https://chzzk.naver.com/video/9' };
    await load([]);
    render(JobList);
    expect(screen.getByText(t('list.cleared'))).toBeInTheDocument();
  });

  it('설정을 아직 모르면 "없음"을 먼저 보이지 않는다', async () => {
    settings.dto = null;
    await load([]);
    render(JobList);
    expect(screen.queryByText(t('list.empty.title'))).toBeNull();
    expect(screen.queryByText(t('list.cleared'))).toBeNull();
  });

  it('지워서 목록이 비면 첫 실행 안내가 아니라 비운 뒤 한 줄이다', async () => {
    settings.dto = { ...baseSettings, lastUrl: 'https://chzzk.naver.com/video/1' };
    await load([job(1, { status: 'completed' })]);
    const user = userEvent.setup();
    render(JobList);
    await user.click(screen.getByRole('button', { name: t('list.clearFinished') }));
    expect(screen.getByText(t('list.cleared'))).toBeInTheDocument();
  });
});

describe('JobList', () => {
  it('그룹 머리와 행, 상태별 버튼이 command로 이어진다', async () => {
    await load([
      job(1, { status: 'running', progress: prog(), title: '금요 방송' }),
      job(2, { status: 'completed', finalBytes: 10, title: '클립' }),
    ]);
    const user = userEvent.setup();
    render(JobList);
    expect(screen.getByRole('heading', { name: t('list.group.running', { n: 1 }) })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: t('list.group.finished', { n: 1 }) })).toBeInTheDocument();
    const running = screen.getByRole('article', { name: jobRowName('금요 방송') });
    // 접근 이름 필수(제목), 값은 0~100 정수(내림)
    const bar = within(running).getByRole('progressbar', { name: '금요 방송' });
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '57');
    expect(bar).toHaveAttribute('data-state', 'active');
    // 값을 아는 막대는 valuetext 없이 aria-valuenow만(UI 개편 DC-19 ⑤)
    expect(bar).not.toHaveAttribute('aria-valuetext');
    // 퍼센트 칸은 막대 오른쪽에 늘 있다(P-2)
    expect(running.querySelector('.job-pct')).toHaveTextContent('57%');
    // 상태 줄은 조각을 ` · `로 잇는다
    const status = running.querySelector('.job-status')?.textContent ?? '';
    // 기본 OS(linux)는 1000 진법이다
    // 보이는 상태 줄은 가운뎃점을 앞 조각에 붙인다(U+00A0, UI 개편 MG1)
    expect(status).toBe(keepSepWithPrev('다운로드 중 · 2.5GB / 4.3GB · 13.0MB/s · 약 2분 남음'));
    expect(status).toBe('다운로드 중\u00a0· 2.5GB / 4.3GB\u00a0· 13.0MB/s\u00a0· 약 2분 남음');
    await user.click(within(running).getByRole('button', { name: t('action.pause') }));
    expect(api.pauseJob).toHaveBeenCalledWith(1);

    const done = screen.getByRole('article', { name: jobRowName('클립') });
    await user.click(within(done).getByRole('button', { name: t('action.openFile') }));
    await user.click(within(done).getByRole('button', { name: t('platform.other.reveal') }));
    expect(api.openOutput).toHaveBeenCalledWith(2);
    expect(api.revealOutput).toHaveBeenCalledWith(2);
  });

  it('폴더 보기 버튼 라벨은 OS를 따른다(macOS는 Finder)', async () => {
    platform.set('macos');
    await load([job(2, { status: 'completed', finalBytes: 10, title: '클립' })]);
    render(JobList);
    const done = screen.getByRole('article', { name: jobRowName('클립') });
    expect(within(done).getByRole('button', { name: t('platform.mac.reveal') })).toBeInTheDocument();
  });

  it('동작 줄은 자기 줄이고 버튼은 글자뿐(아이콘 0, DC-52 ⑥) ghost sm, [⋯]는 오른쪽 끝', async () => {
    await load([job(1, { status: 'running', progress: prog(), title: '금요 방송' })]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('금요 방송') });
    const acts = row.querySelector('.job-actions') as HTMLElement;
    expect(acts).not.toBeNull();
    const buttons = within(acts).getAllByRole('button');
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([t('action.pause'), t('common.cancel'), '']);
    for (const b of buttons.slice(0, 2)) {
      expect(b).toHaveClass('btn-ghost');
      expect(b).toHaveClass('btn-sm');
    }
    // 행 동작 단추에 아이콘이 없다([⋯] 트리거만 예외)
    expect(buttons[0].querySelector('svg')).toBeNull();
    expect(buttons[1].querySelector('svg')).toBeNull();
    expect(buttons[2]).toHaveAttribute('aria-label', t('a11y.more', { title: '금요 방송' }));
    // 레일·행 안 스피너 없음
    expect(row.className).not.toMatch(/rail/);
    expect(row.querySelector('.spinner')).toBeNull();
  });

  it('준비 중: value=null 막대(aria-valuenow 없음), 퍼센트 칸은 비고 스피너가 없다', async () => {
    await load([job(1, { status: 'running', title: '준비' })]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('준비') });
    const bar = within(row).getByRole('progressbar');
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(row.querySelector('.job-pct')).toHaveTextContent('');
    expect(bar.querySelector('svg')).toBeNull();
    expect(row.querySelector('.job-status')).toHaveTextContent(t('job.status.resolving'));
  });

  it('퍼센트는 뒤로 가지 않고 100%는 완료에서만 보인다(P-4·P-6)', async () => {
    await load([job(1, { status: 'running', progress: prog({ bytes: 3_000_000_000 }), title: '단조' })]);
    render(JobList);
    const row = () => screen.getByRole('article', { name: jobRowName('단조') });
    expect(row().querySelector('.job-pct')).toHaveTextContent('69%');
    // 코어 값이 줄어도 표시는 69%
    send({ type: 'progress', id: 1, progress: prog({ bytes: 1_000_000_000 }) });
    await waitFor(() => expect(within(row()).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '69'));
    expect(row().querySelector('.job-pct')).toHaveTextContent('69%');
    // 마무리 중에 받은 양이 총량과 같아도 99%
    send({ type: 'progress', id: 1, progress: prog({ phase: 'finalizing', bytes: 4_294_967_296 }) });
    await waitFor(() => expect(row().querySelector('.job-pct')).toHaveTextContent('99%'));
    expect(row()).not.toHaveTextContent('100%');
  });

  it('실패 행: ⊗ + 오류 제목(상태 줄) + 본문 + 오류 표의 동작', async () => {
    const e = err('diskFull', { payload: { type: 'path', path: 'D:\\영상' } });
    await load([job(3, { status: 'failed', partialBytes: 100, error: e })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('영상 3') });
    const copy = errorCopy(e, { place: 'job', partialBytes: 100 });
    expect(within(item).getByText(copy.title)).toBeInTheDocument();
    expect(within(item).getByText(copy.body)).toBeInTheDocument();
    expect(item.querySelector('.notice-row.tone-danger svg')).not.toBeNull();
    await user.click(within(item).getByRole('button', { name: t('action.resume') }));
    expect(api.resumeJob).toHaveBeenCalledWith(3, false);
  });

  it('authRequired(저장됨·꺼짐) 실패 행의 [켜기]는 설정의 사용 스위치로 보낸다', async () => {
    settings.dto = { ...baseSettings, naverCookiesSaved: true, useNaverCookies: false };
    ui.cookieFocus = 'input';
    await load([job(3, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('영상 3') });
    await user.click(within(item).getByRole('button', { name: t('action.enableCookies') }));
    expect(ui.view).toBe('settings');
    expect(ui.cookieFocus).toBe('switch');
    // 행 본문도 같은 갈래다(JobItem이 저장됨 여부를 failedCopy에 넘긴다)
    expect(within(item).getByText(/켜면 다운로드할 수 있어요/)).toBeInTheDocument();
  });

  it('꺼진 채 실패한 행은 켜고 돌아와도 만료됐다고 하지 않는다', async () => {
    settings.dto = { ...baseSettings, naverCookiesSaved: true, useNaverCookies: false };
    await load([job(3, { status: 'queued' })]);
    // 실패 이벤트는 스토어를 거쳐 그때의 쿠키 사용 여부(꺼짐)를 기록한다
    send({ type: 'status', job: job(3, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) }) });
    settings.dto = { ...baseSettings, naverCookiesSaved: true, useNaverCookies: true };
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('영상 3') });
    expect(within(item).queryByText(/만료됐어요/)).toBeNull();
    expect(within(item).getByRole('button', { name: t('action.reresolve') })).toBeInTheDocument();
  });

  it('완료 · 파일 없음: 경고 아이콘 + 상태 조각 + 본문 줄 + [폴더에서 보기]만', async () => {
    await load([job(1, { status: 'completed', missing: true, title: '없는 파일' })]);
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('없는 파일') });
    expect(within(item).getByText(t('job.completedMissing'))).toBeInTheDocument();
    expect(within(item).getByText(t('job.completedMissing.body'))).toBeInTheDocument();
    expect(item.querySelector('.notice-row.tone-warning svg')).not.toBeNull();
    expect(within(item).queryByRole('button', { name: t('action.openFile') })).toBeNull();
    expect(within(item).getByRole('button', { name: t('platform.other.reveal') })).toBeInTheDocument();
  });

  it('완료 시각이 없는 완료 행: 끝에 · 가 남지 않는다', async () => {
    await load([job(1, { status: 'completed', finalBytes: 1024, title: '시각 없음' })]);
    render(JobList);
    const status = screen.getByRole('article', { name: jobRowName('시각 없음') }).querySelector('.job-status')?.textContent;
    expect(status).toBe(keepSepWithPrev(t('job.completedNoTime', { size: '1.02KB' })));
  });

  it('완료 행에는 막대와 퍼센트가 없다', async () => {
    await load([job(1, { status: 'completed', finalBytes: 10, title: '끝' })]);
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('끝') });
    expect(within(item).queryByRole('progressbar')).toBeNull();
    expect(item.querySelector('.job-pct')).toBeNull();
  });

  it('목록 제목은 프로그램 포커스를 받는 컨테이너다', async () => {
    await load([job(1)]);
    render(JobList);
    const h = screen.getByRole('heading', { name: t('list.title') });
    expect(h).toHaveAttribute('tabindex', '-1');
    expect(h).toHaveAttribute('data-focus-container');
  });
});

describe('작업 행 1줄 화질 칸(구간)', () => {
  it('구간 작업은 화질 · 조각, 아니면 화질 라벨', async () => {
    const withRange = job(1, { title: '구간 영상', range: { startMs: 600000, endMs: 1200000 } });
    const plain = job(2, { title: '전체 영상', range: null });
    await load([withRange, plain]);
    render(JobList);
    const a = screen.getByRole('article', { name: jobRowName('구간 영상') });
    const b = screen.getByRole('article', { name: jobRowName('전체 영상') });
    // 화질과 구간은 줄바꿈 없는 덩어리 둘이고 메타 줄 글은 qualityText와 같다(조각 사이에서만 줄을 바꾼다)
    expect(a.querySelectorAll('.job-quality')).toHaveLength(2);
    expect(a.querySelector('.job-meta')).toHaveTextContent(qualityText(withRange));
    expect(a.querySelectorAll('.job-quality')[1].textContent).toBe('0:10:00~0:20:00');
    expect(b.querySelector('.job-quality')!.textContent).toBe(plain.qualityLabel);
  });
});

describe('취소(D2): .part가 있으면 크기와 무관하게 묻는다', () => {
  // DC-14 14.3(개정 4): D2를 여는 행 [취소]도 neutral이고 빨강은 D2 실행 단추 한 곳이다
  it('받은 바이트 0은 [취소] 즉시, 1바이트부터는 [취소] + D2(행 단추는 둘 다 neutral, 빨강은 D2 실행 단추)', async () => {
    await load([
      job(1, { status: 'paused', title: '빈 것' }),
      job(2, { status: 'paused', partialBytes: 1, title: '한 바이트' }),
      job(3, { title: '대기' }),
    ]);
    const user = userEvent.setup();
    render(JobList);

    const waiting = screen.getByRole('article', { name: jobRowName('대기') });
    const plain = within(waiting).getByRole('button', { name: t('a11y.cancelJob', { title: '대기' }) });
    expect(plain).toHaveTextContent(t('common.cancel'));
    expect(plain).not.toHaveClass('tone-danger');
    await user.click(plain);
    expect(api.removeJob).toHaveBeenCalledWith(3);
    expect(toasts.items).toHaveLength(0);

    const empty = screen.getByRole('article', { name: jobRowName('빈 것') });
    await user.click(within(empty).getByRole('button', { name: t('a11y.cancelJob', { title: '빈 것' }) }));
    expect(api.removeJob).toHaveBeenLastCalledWith(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();

    const some = screen.getByRole('article', { name: jobRowName('한 바이트') });
    const danger = within(some).getByRole('button', { name: t('a11y.cancelJob', { title: '한 바이트' }) });
    expect(danger).toHaveTextContent(t('common.cancel'));
    expect(danger).not.toHaveClass('tone-danger');
    // 취소는 글자뿐이다(x 아이콘 없음, foundations §9.1)
    expect(danger.querySelector('svg, .icon')).toBeNull();
    await user.click(danger);
    const dialog = await screen.findByRole('alertdialog', { name: t('dialog.cancel.title', { title: '한 바이트' }) });
    expect(within(dialog).getByText(t('dialog.cancel.body', { size: '1B' }))).toBeInTheDocument();
    // 버튼 순서는 [실행(danger)][안전(primary)]. 멈춘 작업이라 안전 쪽은 [그대로 두기](다운로드 중이면 [다운로드 계속])
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      t('dialog.cancel.confirm'),
      t('dialog.cancel.keepPaused'),
    ]);
    expect(within(dialog).getByRole('button', { name: t('dialog.cancel.keepPaused') })).toHaveClass('btn-primary');
    expect(within(dialog).getByRole('button', { name: t('dialog.cancel.confirm') })).toHaveClass('tone-danger');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: t('dialog.cancel.keepPaused') })).toHaveFocus());
    await user.click(within(dialog).getByRole('button', { name: t('dialog.cancel.keepPaused') }));
    expect(api.removeJob).toHaveBeenCalledTimes(2);

    // Esc는 닫기만 한다(아무것도 지우지 않는다)
    await user.click(danger);
    await screen.findByRole('alertdialog', { name: t('dialog.cancel.title', { title: '한 바이트' }) });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.removeJob).toHaveBeenCalledTimes(2);

    await user.click(danger);
    await user.click(await screen.findByRole('button', { name: t('dialog.cancel.confirm') }));
    expect(api.removeJob).toHaveBeenLastCalledWith(2);
  });

  it('네이티브 E2E 훅: 실패한 항목 article에 failed 클래스', async () => {
    await load([job(3, { status: 'failed', partialBytes: 5, progress: prog(), title: '실패' })]);
    render(JobList);
    expect(document.querySelector('article[data-job-id]')).toHaveClass('failed');
  });

  it('진행 막대 state: 링크 갱신 active(DC-19 ①), 멈춤 paused, 실패 failed', async () => {
    await load([
      job(1, { status: 'running', progress: prog({ phase: 'reresolving' }), title: '갱신' }),
      job(2, { status: 'paused', progress: prog(), title: '멈춤' }),
      job(3, { status: 'failed', partialBytes: 5, progress: prog(), title: '실패', error: err('network') }),
    ]);
    render(JobList);
    const state = (name: string) => within(screen.getByRole('article', { name: jobRowName(name) })).getByRole('progressbar').getAttribute('data-state');
    expect(state('갱신')).toBe('active');
    expect(state('멈춤')).toBe('paused');
    expect(state('실패')).toBe('failed');
    // 멈춤·실패에도 퍼센트가 남는다(P-2)
    for (const name of ['멈춤', '실패']) {
      expect(screen.getByRole('article', { name: jobRowName(name) }).querySelector('.job-pct')).toHaveTextContent('57%');
    }
  });
});

describe('지우기와 되돌리기(지연 삭제)', () => {
  it('[⋯] › 목록에서 지우기: 즉시 숨고 토스트 [되돌리기], 되돌리면 복귀하고 remove_job은 없다', async () => {
    await load([job(1, { status: 'completed', title: '완료 하나' }), job(2, { status: 'completed', title: '완료 둘' })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('완료 하나') });
    await pickMenu(user, item, '완료 하나', t('action.remove'));
    expect(screen.queryByRole('article', { name: jobRowName('완료 하나') })).toBeNull();
    expect(api.removeJob).not.toHaveBeenCalled();
    expect(toasts.items.map((i) => [i.message, i.action?.label])).toEqual([[t('toast.removed', { title: '완료 하나' }), t('action.undo')]]);
    toasts.runAction(toasts.items[0].id);
    expect(await screen.findByRole('article', { name: jobRowName('완료 하나') })).toBeInTheDocument();
    expect(api.removeJob).not.toHaveBeenCalled();
  });

  it('토스트가 닫히면 remove_job', async () => {
    await load([job(1, { status: 'skipped', title: '건너뜀' })]);
    const user = userEvent.setup();
    render(JobList);
    await pickMenu(user, screen.getByRole('article', { name: jobRowName('건너뜀') }), '건너뜀', t('action.remove'));
    toasts.dismiss(toasts.items[0].id);
    expect(api.removeJob).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('Delete 키: 끝난 항목은 지연 삭제 + 포커스는 다음 행으로(F-4)', async () => {
    await load([job(1, { status: 'completed', createdAt: 2 }), job(2, { status: 'completed', createdAt: 1 })]);
    render(JobList);
    const [a] = screen.getAllByRole('article');
    a.focus();
    await fireEvent.keyDown(a, { key: 'Delete' });
    expect(api.removeJob).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('영상 2') })).toHaveFocus());
    expect(toasts.items).toHaveLength(1);
  });

  it('둘째 지우기는 보이는 되돌리기 토스트에 합쳐지고 첫 삭제는 먼저 확정되지 않는다(DC-61, T61.5)', async () => {
    await load([job(1, { status: 'completed' }), job(2, { status: 'completed' })]);
    const user = userEvent.setup();
    render(JobList);
    await pickMenu(user, screen.getByRole('article', { name: jobRowName('영상 1') }), '영상 1', t('action.remove'));
    await pickMenu(user, screen.getByRole('article', { name: jobRowName('영상 2') }), '영상 2', t('action.remove'));
    expect(toasts.items.map((i) => i.message)).toEqual([t('toast.removedMany', { n: 2 })]);
    expect(api.removeJob).not.toHaveBeenCalled();
    toasts.runAction(toasts.items[0].id);
    expect(await screen.findByRole('article', { name: jobRowName('영상 1') })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: jobRowName('영상 2') })).toBeInTheDocument();
  });

  it('T54.1: 숨긴 집합 = 누른 순간의 지울 수 있는 항목, 되돌리면 원래 순서로 돌아오고 대화상자는 없다', async () => {
    await load([
      job(1, { status: 'completed', createdAt: 4 }),
      job(2, { status: 'skipped', createdAt: 3 }),
      job(3, { status: 'completed', createdAt: 2 }),
      job(4, { status: 'running', progress: prog(), createdAt: 1 }),
    ]);
    const user = userEvent.setup();
    render(JobList);
    const titles = ['영상 1', '영상 2', '영상 3', '영상 4'];
    // 보이는 행 제목을 DOM 순서대로
    const order = () => {
      const arts = screen.getAllByRole('article');
      return titles
        .map((n) => [n, screen.queryByRole('article', { name: jobRowName(n) })] as const)
        .filter(([, el]) => el)
        .sort((x, y) => arts.indexOf(x[1]!) - arts.indexOf(y[1]!))
        .map(([n]) => n);
    };
    const before = order();
    await user.click(screen.getByRole('button', { name: t('list.clearFinished') }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(order()).toEqual(['영상 4']);
    expect(toasts.items.map((i) => i.message)).toEqual([t('toast.removedMany', { n: 3 })]);
    toasts.runAction(toasts.items[0].id);
    await waitFor(() => expect(order()).toEqual(before));
  });

  it('[완료 항목 지우기]: 완료·건너뜀을 숨기고 개수 토스트, 도움말은 sr-only 설명, 닫히면 숨긴 id마다 remove_job', async () => {
    await load([
      job(1, { status: 'completed' }),
      job(2, { status: 'skipped' }),
      job(3, { status: 'skipped', partialBytes: 5 }),
      job(4, { status: 'running', progress: prog() }),
    ]);
    const user = userEvent.setup();
    render(JobList);
    const button = screen.getByRole('button', { name: t('list.clearFinished') });
    expect(button).toHaveAccessibleDescription(t('list.clearFinished.help'));
    expect(button).toHaveClass('edge-end');
    await user.click(button);
    expect(screen.queryByRole('article', { name: jobRowName('영상 1') })).toBeNull();
    expect(screen.queryByRole('article', { name: jobRowName('영상 2') })).toBeNull();
    // 받은 .part가 남은 건너뜀과 다운로드 중인 항목은 그대로
    expect(screen.getByRole('article', { name: jobRowName('영상 3') })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: jobRowName('영상 4') })).toBeInTheDocument();
    expect(toasts.items.map((i) => i.message)).toEqual([t('toast.removedMany', { n: 2 })]);
    // 더 지울 것이 없으니 버튼이 사라진다
    expect(screen.queryByRole('button', { name: t('list.clearFinished') })).toBeNull();
    toasts.dismiss(toasts.items[0].id);
    expect(vi.mocked(api.removeJob).mock.calls).toEqual([[1], [2]]);
    expect(api.clearFinished).not.toHaveBeenCalled();
  });
});

describe('건너뜀 행의 [덮어쓰고 다운로드…](D7)', () => {
  it('대화상자에서 확인해야 resume이 간다. [그대로 두기]는 아무 일도 없다', async () => {
    await load([job(5, { status: 'skipped', output: '/v/내 영상.mp4', title: '건너뜀' })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('건너뜀') });
    expect(within(item).getByText(t('job.status.skipped'))).toBeInTheDocument();
    expect(within(item).getByText(t('job.skipped.body'))).toBeInTheDocument();
    await user.click(within(item).getByRole('button', { name: t('action.overwriteAndDownload') }));
    const dialog = await screen.findByRole('alertdialog', { name: t('dialog.overwrite.title') });
    // T70.1: 제목에 이름 없음, 본문 첫 블록 = 이름 전체(말줄임 0), 둘째 = 비가역 문장, 설명은 두 블록, 크기·날짜·경로 글자 0
    const h2 = dialog.querySelector('h2')!;
    expect(h2.textContent).toBe(t('dialog.overwrite.title'));
    expect(h2.textContent).not.toContain('내 영상');
    const blocks = [...dialog.querySelector('.dialog-body')!.children];
    expect(blocks.map((b) => b.textContent)).toEqual(['내 영상.mp4', t('dialog.overwrite.body')]);
    expect(dialog.getAttribute('aria-describedby')?.split(' ')).toEqual(blocks.map((b) => b.id));
    expect(dialog.querySelector('.dialog-body')!.textContent).not.toMatch(/\/v\/|\d(B|KB|MB|GB)\b|\d{4}[.-]/);
    expect(api.resumeJob).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: t('dialog.cancel.keepPaused') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.resumeJob).not.toHaveBeenCalled();

    await user.click(within(item).getByRole('button', { name: t('action.overwriteAndDownload') }));
    await user.click(await screen.findByRole('button', { name: t('dialog.overwrite.confirm') }));
    expect(api.resumeJob).toHaveBeenCalledExactlyOnceWith(5, false);
  });

  it('받는 동안 생긴 건너뜀은 본문이 다르다', async () => {
    await load([job(5, { status: 'skipped', partialBytes: 10, title: '받는 동안' })]);
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('받는 동안') });
    expect(within(item).getByText(t('job.skippedMeanwhile.body'))).toBeInTheDocument();
  });
});

describe('[⋯] › 제목 전체 보기', () => {
  /** jsdom은 배치를 하지 않는다: 제목 칸이 잘린 것처럼(내용 높이 > 칸 높이) 보이게 한다 */
  function truncateTitles() {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('job-title') ? 72 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('job-title') ? 48 : 0;
    });
  }
  afterEach(() => vi.restoreAllMocks());

  it('잘린 제목: 행 아래에 전체 제목을 펼친다(다시 누르면 접힌다), 포인터 툴팁 = 전체 제목', async () => {
    truncateTitles();
    const title = '아주 긴 제목 '.repeat(12).trim();
    await load([job(1, { status: 'completed', title })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName(title) });
    expect(item.querySelector('.job-fulltitle')).toBeNull();
    expect(item.querySelector('.job-title')).toHaveAttribute('title', title);
    await pickMenu(user, item, title, t('action.showTitle'));
    expect(item.querySelector('.job-fulltitle')).toHaveTextContent(title);
    await pickMenu(user, item, title, t('action.showTitle'));
    expect(item.querySelector('.job-fulltitle')).toBeNull();
  });

  // T56.1(UI 개편 DC-56 R56-2): 안 잘린 제목에는 [제목 전체 보기]·툴팁이 없다
  it('안 잘린 제목: 메뉴에 제목 전체 보기가 없고 title 툴팁도 없다', async () => {
    await load([job(1, { title: '대기' })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('대기') });
    expect(item.querySelector('.job-title')).not.toHaveAttribute('title');
    await user.click(screen.getByRole('button', { name: t('a11y.more', { title: '대기' }) }));
    expect((await screen.findAllByRole('menuitem')).map((m) => m.textContent?.trim())).toEqual([t('action.copyUrl')]);
  });
});

// DC-27(M12 리뷰 D1): 관리자에게 보내라는 갈래는 행에서도 L0 [문제 보고용 정보 복사] + L2 report 링크다
describe('작업 행 L2 도움말 링크', () => {
  beforeEach(() => vi.mocked(api.openWebPage).mockReset().mockResolvedValue(undefined as never));

  it('관리자 갈래 실패 행: 본문 다음·동작 줄 앞의 따로인 줄에 [도움말 보기: 문제를 보고할 때], 누르면 report 주제를 연다', async () => {
    await load([job(1, { status: 'failed', title: '보고', error: err('unsupported', { message: '원문' }) })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('보고') });
    expect(errorCopy(err('unsupported'), { place: 'job' }).body).toContain('관리자에게');
    const link = within(item).getByRole('link', { name: helpLinkLabel('report') });
    expect(within(item).getByRole('button', { name: t('action.copyReport') })).toBeInTheDocument();
    const help = link.closest('.job-help')!;
    expect(help.previousElementSibling).toHaveClass('job-body');
    expect(help.nextElementSibling).toHaveClass('job-actions');
    await user.click(link);
    expect(api.openWebPage).toHaveBeenCalledWith('help', 'report');
  });

  it('펼친 원문(자세히)은 본문 바로 아래 그대로이고 링크는 그 다음이다(DC-55 (3))', async () => {
    await load([job(1, { status: 'failed', title: '보고', error: err('unsupported', { message: '원문' }) })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('보고') });
    await pickMenu(user, item, '보고', t('common.details'));
    const detail = item.querySelector('.job-detail')!;
    expect(detail.previousElementSibling).toHaveClass('job-body');
    expect(detail.nextElementSibling).toHaveClass('job-help');
  });

  it('도움말 주제가 없는 실패(network)·실패가 아닌 행에는 링크가 없다', async () => {
    await load([job(1, { status: 'failed', title: '네트워크', error: err('network') }), job(2, { status: 'queued', title: '대기' })]);
    render(JobList);
    expect(screen.queryAllByRole('link')).toEqual([]);
  });

  it('roving: 현재 행이 아닌 행의 링크는 탭 정지가 아니고(-1), ↑↓는 링크에서도 이웃 행으로 간다', async () => {
    await load([
      job(1, { status: 'failed', title: '첫째', error: err('unsupported') }),
      job(2, { status: 'failed', title: '둘째', error: err('unsupported') }),
    ]);
    render(JobList);
    const rows = screen.getAllByRole('article');
    const links = rows.map((r) => within(r).getByRole('link', { name: helpLinkLabel('report') }));
    const current = rows.findIndex((r) => r.tabIndex === 0);
    expect(current).toBeGreaterThanOrEqual(0);
    expect(links.map((l) => l.tabIndex)).toEqual(rows.map((_, i) => (i === current ? 0 : -1)));
    const other = 1 - current;
    links[current].focus();
    await fireEvent.keyDown(links[current], { key: current === 0 ? 'ArrowDown' : 'ArrowUp' });
    await tick();
    expect(document.activeElement).toBe(rows[other]);
  });
});

describe('[⋯] › 자세히', () => {
  it('실패 행은 원문을 바로 보이지 않고, [⋯] › 자세히로 행 아래에 펼친다(다시 누르면 접힌다)', async () => {
    await load([job(1, { status: 'failed', title: '실패', error: err('unsupported', { message: '코어 원문 한 줄' }) })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('실패') });
    expect(within(item).queryByText('코어 원문 한 줄')).toBeNull();
    expect(item.querySelector('.job-detail')).toBeNull();
    await pickMenu(user, item, '실패', t('common.details'));
    expect(item.querySelector('.job-detail')).toHaveTextContent('코어 원문 한 줄');
    await pickMenu(user, item, '실패', t('common.details'));
    expect(item.querySelector('.job-detail')).toBeNull();
  });

  it('detail이 없는 실패와 실패가 아닌 행의 메뉴에는 자세히가 없다', async () => {
    await load([
      job(1, { status: 'failed', title: '네트워크', error: err('network') }),
      job(2, { status: 'completed', title: '완료', finalBytes: 1 }),
    ]);
    const user = userEvent.setup();
    render(JobList);
    for (const title of ['네트워크', '완료']) {
      await user.click(screen.getByRole('button', { name: t('a11y.more', { title }) }));
      const labels = (await screen.findAllByRole('menuitem')).map((m) => m.textContent?.trim());
      expect(labels).not.toContain(t('common.details'));
      await user.keyboard('{Escape}');
    }
  });

  // T52.2(UI 개편 DC-52 ⑤⑥⑦): 보기 → 복사 → 구분선 하나 → 지우는 동작, 메뉴 항목 아이콘 0, [처음부터 다시 다운로드]만 danger.
  // 실패 행의 [목록에서 지우기]는 메뉴가 아니라 나가기 자리 단추다(⑧)
  it('메뉴 순서: 자세히 · 주소 복사 · 문제 보고용 정보 복사 · ─ · 처음부터 다시 다운로드', async () => {
    await load([
      job(1, { status: 'failed', title: '디스크', partialBytes: 5, error: err('diskFull', { payload: { type: 'path', path: '/v' } }) }),
    ]);
    const user = userEvent.setup();
    render(JobList);
    await user.click(screen.getByRole('button', { name: t('a11y.more', { title: '디스크' }) }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((m) => m.textContent?.trim())).toEqual([t('common.details'), t('action.copyUrl'), t('action.copyReport'), t('action.restartFresh')]);
    const menu = screen.getByRole('menu');
    expect(menu.querySelectorAll('hr.menu-separator')).toHaveLength(1);
    expect(menu.querySelector('hr.menu-separator')!.nextElementSibling).toBe(items[3]);
    for (const m of items) expect(m.querySelector('svg')).toBeNull();
    expect(items.filter((m) => m.classList.contains('tone-danger'))).toEqual([items[3]]);
    // 나가기 자리: [목록에서 지우기] 단추, [⋯] 바로 왼쪽
    const row = screen.getByRole('article', { name: jobRowName('디스크') });
    const btns = within(row.querySelector('.job-actions') as HTMLElement).getAllByRole('button');
    expect(btns.at(-2)).toHaveTextContent(t('action.remove'));
  });

  it('완료 행 메뉴: 주소 복사 · ─ · 목록에서 지우기(neutral)', async () => {
    await load([job(1, { status: 'completed', title: '완료', finalBytes: 1 })]);
    const user = userEvent.setup();
    render(JobList);
    await user.click(screen.getByRole('button', { name: t('a11y.more', { title: '완료' }) }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((m) => m.textContent?.trim())).toEqual([t('action.copyUrl'), t('action.remove')]);
    expect(screen.getByRole('menu').querySelectorAll('hr.menu-separator')).toHaveLength(1);
    expect(items[1]).not.toHaveClass('tone-danger');
  });

  it('재시도로 실패를 벗어나면 펼친 자세히가 사라진다', async () => {
    const failed = job(1, { status: 'failed', title: '실패', error: err('unsupported', { message: '원문' }) });
    await load([failed]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('실패') });
    await pickMenu(user, item, '실패', t('common.details'));
    expect(item.querySelector('.job-detail')).not.toBeNull();
    send({ type: 'status', job: { ...failed, status: 'queued', error: null } });
    await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('실패') }).querySelector('.job-detail')).toBeNull());
  });

  it('실패 → 재시도 → 다시 실패하면 새 원문은 접힌 채 나온다', async () => {
    const failed = job(1, { status: 'failed', title: '실패', error: err('unsupported', { message: '첫 원문' }) });
    await load([failed]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('실패') });
    await pickMenu(user, item, '실패', t('common.details'));
    expect(item.querySelector('.job-detail')).not.toBeNull();
    send({ type: 'status', job: { ...failed, status: 'queued', error: null } });
    await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('실패') }).querySelector('.job-detail')).toBeNull());
    send({ type: 'status', job: { ...failed, status: 'failed', error: err('unsupported', { message: '새 원문' }) } });
    await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('실패') })).toHaveTextContent(/./));
    expect(screen.getByRole('article', { name: jobRowName('실패') }).querySelector('.job-detail')).toBeNull();
    expect(screen.getByRole('article', { name: jobRowName('실패') })).not.toHaveTextContent('새 원문');
  });
});

describe('완료 그룹 접힘', () => {
  const finished = (n: number) => Array.from({ length: n }, (_, i) => job(i + 1, { status: 'completed', createdAt: i + 1 }));

  it(`${COMPLETED_FOLD_AT - 1}개는 전부 보인다`, async () => {
    await load(finished(COMPLETED_FOLD_AT - 1));
    render(JobList);
    expect(screen.getAllByRole('article')).toHaveLength(COMPLETED_FOLD_AT - 1);
    expect(screen.getByRole('heading', { name: t('list.group.finished', { n: COMPLETED_FOLD_AT - 1 }) })).toBeInTheDocument();
  });

  // T53.4(UI 개편 DC-53 R53-3·DC-22 22-1): 닫힘/열림 행 수·aria-expanded·aria-controls·hidden, 숨은 개수는 .group-title 밖 별도 요소
  it(`${COMPLETED_FOLD_AT}개부터 기본 접힘: 머리 + 최신 5개, 펼치면 전부, 다시 접힌다`, async () => {
    await load(finished(COMPLETED_FOLD_AT));
    const user = userEvent.setup();
    const { container } = render(JobList);
    const hidden = t('list.group.hiddenCount', { n: COMPLETED_FOLD_AT - 5 });
    const head = screen.getByRole('heading', { name: `${t('list.group.finished', { n: COMPLETED_FOLD_AT })} ${hidden}` });
    const toggle = within(head).getByRole('button');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle.querySelector('.disclosure-note')).toHaveTextContent(hidden);
    expect(toggle.querySelector('.disclosure-title')).toHaveTextContent(t('list.group.finished', { n: COMPLETED_FOLD_AT }));
    const panel = container.querySelector<HTMLElement>(`#${CSS.escape(toggle.getAttribute('aria-controls')!)}`)!;
    expect(panel.hidden).toBe(true);
    // 미리 보이는 5행은 영역 밖, 나머지가 영역 안
    expect(panel.querySelectorAll('article')).toHaveLength(COMPLETED_FOLD_AT - 5);
    // 머리 줄 자체가 토글이고 미리보기는 같은 그룹 상자 안이다(details 상자 없음)
    expect(head.closest('details')).toBeNull();
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label')?.replace(/^‘(.*)’: .*$/, '$1'))).toEqual([
      '영상 11',
      '영상 10',
      '영상 9',
      '영상 8',
      '영상 7',
    ]);
    await user.click(toggle);
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(COMPLETED_FOLD_AT));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(panel.hidden).toBe(false);
    // 열리면 숨은 개수를 뺀다
    expect(toggle.querySelector('.disclosure-note')).toBeNull();
    expect(toggle).toHaveAccessibleName(t('list.group.finished', { n: COMPLETED_FOLD_AT }));
    // 화면 순서 = 키보드 순서
    expect(jobs.order).toEqual(screen.getAllByRole('article').map((a) => Number(a.dataset.jobId)));
    await user.click(toggle);
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(5));
    expect(panel.hidden).toBe(true);
  });

  it('접힌 동안 ↓는 미리 보이는 5개 안에서만 움직인다', async () => {
    await load(finished(COMPLETED_FOLD_AT));
    render(JobList);
    const items = screen.getAllByRole('article');
    items[4].focus();
    await fireEvent.keyDown(items[4], { key: 'ArrowDown' });
    expect(items[4]).toHaveFocus();
  });
});

describe('키보드', () => {
  it('위·아래 이동, Space 일시정지, 안쪽 버튼의 키는 행이 받지 않는다', async () => {
    await load([
      job(1, { status: 'running', progress: prog(), createdAt: 2 }),
      job(2, { status: 'completed', createdAt: 1 }),
    ]);
    render(JobList);
    const [a, b] = screen.getAllByRole('article');
    expect(a).toHaveAttribute('tabindex', '0');
    expect(b).toHaveAttribute('tabindex', '-1');
    a.focus();
    await fireEvent.keyDown(a, { key: 'ArrowDown' });
    expect(b).toHaveFocus();
    expect(b).toHaveAttribute('tabindex', '0');
    await fireEvent.keyDown(b, { key: 'ArrowUp' });
    expect(a).toHaveFocus();
    await fireEvent.keyDown(a, { key: ' ' });
    expect(api.pauseJob).toHaveBeenCalledTimes(1);
    // 안쪽 버튼에서 Space: 행의 처리기는 돌지 않는다
    await fireEvent.keyDown(within(a).getByRole('button', { name: t('action.pause') }), { key: ' ' });
    expect(api.pauseJob).toHaveBeenCalledTimes(1);
  });

  it('IME 조합 중의 키는 무시한다(DX6)', async () => {
    await load([job(1, { status: 'running', progress: prog() })]);
    render(JobList);
    const a = screen.getByRole('article');
    a.focus();
    await fireEvent.keyDown(a, { key: ' ', isComposing: true });
    await fireEvent.keyDown(a, { key: ' ', keyCode: 229 });
    expect(api.pauseJob).not.toHaveBeenCalled();
  });

  it('포커스를 가진 행이 지워지면 이웃 행으로, 마지막이면 목록 제목으로', async () => {
    await load([job(1, { status: 'completed', createdAt: 2 }), job(2, { status: 'completed', createdAt: 1 })]);
    render(JobList);
    const [a] = screen.getAllByRole('article');
    a.focus();
    send({ type: 'removed', id: 1 });
    await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('영상 2') })).toHaveFocus());
    send({ type: 'removed', id: 2 });
    await waitFor(() => expect(screen.getByRole('heading', { name: t('list.title') })).toHaveFocus());
  });

  describe('그룹 이동·버튼 소멸 뒤 포커스(F-4, app.md 129)', () => {
    const running = (over: Partial<JobDto> = {}) => job(1, { status: 'running', progress: prog(), title: '영상 1', ...over });

    it('다운로드 중 행에서 Space로 일시정지해 멈춘 그룹으로 옮겨도 포커스가 그 행에 남는다', async () => {
      await load([running(), job(2, { status: 'queued', title: '영상 2' })]);
      render(JobList);
      const a = screen.getByRole('article', { name: jobRowName('영상 1') });
      a.focus();
      await fireEvent.keyDown(a, { key: ' ' });
      expect(api.pauseJob).toHaveBeenCalledTimes(1);
      send({ type: 'status', job: running({ status: 'pausing' }) });
      await tick();
      expect(a).toHaveFocus();
      send({ type: 'status', job: running({ status: 'paused', partialBytes: 5 }) });
      await tick();
      expect(a.isConnected).toBe(false);
      await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('영상 1') })).toHaveFocus());
      expect(screen.getByRole('article', { name: jobRowName('영상 1') })).toHaveAttribute('tabindex', '0');
    });

    it('실패 행에서 Enter(다시 시도)로 대기 그룹으로 옮겨도 포커스가 그 행에 남는다', async () => {
      await load([
        job(1, { status: 'failed', error: err('network', { resumable: true }), partialBytes: 5, title: '영상 1' }),
        job(2, { status: 'completed', title: '영상 2', createdAt: 0 }),
      ]);
      render(JobList);
      const a = screen.getByRole('article', { name: jobRowName('영상 1') });
      // 받은 부분이 있으면 첫 동작은 [이어서 다운로드]다(jobButtons, D8)
      expect(within(a).getByRole('button', { name: t('action.resume') })).toBeInTheDocument();
      a.focus();
      await fireEvent.keyDown(a, { key: 'Enter' });
      expect(api.resumeJob).toHaveBeenCalledWith(1, false);
      send({ type: 'status', job: job(1, { status: 'queued', error: null, partialBytes: 5, title: '영상 1' }) });
      await tick();
      expect(a.isConnected).toBe(false);
      await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('영상 1') })).toHaveFocus());
    });

    it('멈춘 행에서 Space(이어서 다운로드)로 대기 그룹으로 옮겨도 포커스가 그 행에 남는다', async () => {
      await load([job(1, { status: 'paused', partialBytes: 5, title: '영상 1' }), job(2, { status: 'completed', title: '영상 2', createdAt: 0 })]);
      render(JobList);
      const a = screen.getByRole('article', { name: jobRowName('영상 1') });
      a.focus();
      await fireEvent.keyDown(a, { key: ' ' });
      expect(api.resumeJob).toHaveBeenCalledWith(1, false);
      send({ type: 'status', job: job(1, { status: 'queued', partialBytes: 5, title: '영상 1' }) });
      await tick();
      expect(a.isConnected).toBe(false);
      await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('영상 1') })).toHaveFocus());
    });

    it('행 안 [일시정지]를 눌러 버튼이 사라지면 포커스는 그 행 article로', async () => {
      await load([running()]);
      render(JobList);
      const a = screen.getByRole('article', { name: jobRowName('영상 1') });
      const pause = within(a).getByRole('button', { name: t('action.pause') });
      pause.focus();
      await fireEvent.click(pause);
      send({ type: 'status', job: running({ status: 'pausing' }) });
      await tick();
      expect(pause.isConnected).toBe(false);
      await waitFor(() => expect(a).toHaveFocus());
    });

    it('진행 단계만 바뀌어(status 그대로 finalizing) 버튼이 사라져도 포커스는 그 행 article로', async () => {
      await load([running()]);
      render(JobList);
      const a = screen.getByRole('article', { name: jobRowName('영상 1') });
      const pause = within(a).getByRole('button', { name: t('action.pause') });
      pause.focus();
      send({ type: 'progress', id: 1, progress: prog({ phase: 'finalizing' }) });
      await tick();
      expect(pause.isConnected).toBe(false);
      await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('영상 1') })).toHaveFocus());
    });

    it('빈 곳을 눌러 목록을 떠났으면 그룹이 바뀌어도 포커스를 빼앗지 않는다', async () => {
      await load([running(), job(2, { status: 'queued', title: '영상 2' })]);
      render(JobList);
      const a = screen.getByRole('article', { name: jobRowName('영상 1') });
      a.focus();
      a.blur();
      await Promise.resolve();
      send({ type: 'status', job: running({ status: 'paused', partialBytes: 5 }) });
      await tick();
      await tick();
      expect(document.activeElement).toBe(document.body);
    });

    it('목록 밖 입력칸으로 옮긴 포커스는 그룹이 바뀌어도 그대로다', async () => {
      await load([running(), job(2, { status: 'queued', title: '영상 2' })]);
      render(JobList);
      const input = document.createElement('input');
      document.body.append(input);
      const a = screen.getByRole('article', { name: jobRowName('영상 1') });
      a.focus();
      input.focus();
      send({ type: 'status', job: running({ status: 'paused', partialBytes: 5 }) });
      await tick();
      await tick();
      expect(input).toHaveFocus();
      input.remove();
    });

    it('빈 곳을 눌러 떠난 뒤 그 행이 지워져도 이웃 행으로 포커스를 빼앗지 않는다', async () => {
      await load([job(1, { status: 'completed', createdAt: 2 }), job(2, { status: 'completed', createdAt: 1 })]);
      render(JobList);
      const [a] = screen.getAllByRole('article');
      a.focus();
      a.blur();
      await Promise.resolve();
      send({ type: 'removed', id: 1 });
      await tick();
      await tick();
      expect(document.activeElement).toBe(document.body);
    });

    it('대화상자가 열려 있으면 행으로 포커스를 옮기지 않는다', async () => {
      const user = userEvent.setup();
      await load([running({ partialBytes: 5 }), job(2, { status: 'queued', title: '영상 2' })]);
      render(JobList);
      const a = screen.getByRole('article', { name: jobRowName('영상 1') });
      await user.click(within(a).getByRole('button', { name: t('a11y.cancelJob', { title: '영상 1' }) }));
      const dialog = await screen.findByRole('alertdialog');
      const keep = within(dialog).getByRole('button', { name: t('dialog.cancel.keepRunning') });
      await waitFor(() => expect(keep).toHaveFocus());
      // 그룹이 바뀌어 연 버튼 노드가 사라져도 대화상자의 포커스를 빼앗지 않는다
      send({ type: 'status', job: running({ status: 'paused', partialBytes: 6 }) });
      await tick();
      await tick();
      expect(keep).toHaveFocus();
    });
  });

  it('[목록에서 보기]: 그 행으로 포커스', async () => {
    await load([job(1), job(2)]);
    render(JobList);
    jobs.reveal(1);
    await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('영상 1') })).toHaveFocus());
  });
});

describe('B1 배너', () => {
  it('중단된 작업 수와 모두 이어서 다운로드, 닫기', async () => {
    await load([job(1, { status: 'interrupted' }), job(2, { status: 'interrupted' }), job(3)]);
    const user = userEvent.setup();
    render(AppBanners);
    expect(screen.getByText(t('banner.resumable', { n: 2 }))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '모두 이어서 다운로드' }));
    expect(vi.mocked(api.resumeJob).mock.calls).toEqual([
      [1, false],
      [2, false],
    ]);
    send({ type: 'status', job: job(1) });
    expect(await screen.findByText(t('banner.resumable', { n: 1 }))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t('common.close') }));
    expect(screen.queryByText(t('banner.resumable', { n: 1 }))).toBeNull();
  });
});

describe('막힌 작업(A5)', () => {
  const A1 = '000000000000000000000000000000a1';
  const C3 = '000000000000000000000000000000c3';

  // 검증 v4 ux-1: 이어서 다운로드했지만 동시 다운로드 칸이 차 받은 `.part`를 든 채 다시 줄 선 작업
  it('다시 줄 선 대기 작업(받은 부분 있음)의 [취소]는 D2를 열고(안전 쪽 [그대로 두기]) 바로 지우지 않는다', async () => {
    await load([job(1, { status: 'queued', partialBytes: 1024, title: '다시 줄 섬' })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('다시 줄 섬') });
    await user.click(within(item).getByRole('button', { name: t('a11y.cancelJob', { title: '다시 줄 섬' }) }));
    const dialog = await screen.findByRole('alertdialog', { name: t('dialog.cancel.title') });
    expect(api.removeJob).not.toHaveBeenCalled();
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      t('dialog.cancel.confirm'),
      t('dialog.cancel.keepPaused'),
    ]);
    await user.click(within(dialog).getByRole('button', { name: t('dialog.cancel.confirm') }));
    await waitFor(() => expect(api.removeJob).toHaveBeenCalledWith(1));
  });

  it('다운로드 중인 작업의 D2는 안전 쪽이 [다운로드 계속]다', async () => {
    await load([job(1, { status: 'running', progress: prog({ bytes: 5 }), title: '다운로드 중' })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('다운로드 중') });
    await user.click(within(item).getByRole('button', { name: t('a11y.cancelJob', { title: '다운로드 중' }) }));
    const dialog = await screen.findByRole('alertdialog', { name: t('dialog.cancel.title', { title: '다운로드 중' }) });
    expect(within(dialog).getByRole('button', { name: t('dialog.cancel.keepRunning') })).toHaveClass('btn-primary');
    expect(within(dialog).queryByRole('button', { name: t('dialog.cancel.keepPaused') })).toBeNull();
  });

  it('D2 제목에는 작업 제목이 없고 본문 첫 블록이 제목 그대로다(T70.3, C-70-2)', async () => {
    const long = '아주 긴 방송 제목 '.repeat(20).trim();
    await load([job(1, { status: 'running', progress: prog({ bytes: 5 }), title: long })]);
    const user = userEvent.setup();
    render(JobList);
    await user.click(screen.getByRole('button', { name: t('a11y.cancelJob', { title: long }) }));
    const d2 = await screen.findByRole('alertdialog', { name: t('dialog.cancel.title') });
    expect(d2.querySelector('h2')?.textContent).toBe(t('dialog.cancel.title'));
    const first = d2.querySelector('.dialog-body > :first-child') as HTMLElement;
    expect(first.textContent).toBe(long);
    expect(first).toHaveClass('target'); // 자르지 않고 감김(overflow-wrap: anywhere, 하네스 x-d7-long-name이 화면에서 본다)
    // 설명은 이름 블록 + 본문 문단 두 블록(DC-67 67.4)
    expect(d2.getAttribute('aria-describedby')?.split(' ')).toHaveLength(2);
    expect(d2).toHaveAccessibleDescription(expect.stringMatching(new RegExp(`^${long} `)));
  });

  it('다른 채널의 멈춘 작업은 안내만 있고 이어서 다운로드 버튼이 없다', async () => {
    auth.status = signedInAs(A1);
    await load([job(1, { status: 'interrupted', channelId: C3, partialBytes: 100, title: '남의 영상' })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('남의 영상') });
    expect(within(item).getByText(t('job.otherChannel.body'))).toBeInTheDocument();
    expect(item).toHaveAccessibleDescription(t('job.otherChannel.body'));
    expect(within(item).queryByRole('button', { name: t('action.resume') })).toBeNull();
    // 지우기는 남는다(.part가 있으니 danger [취소])
    expect(within(item).getByRole('button', { name: t('a11y.cancelJob', { title: '남의 영상' }) })).toHaveTextContent(t('common.cancel'));
    item.focus();
    await user.keyboard(' ');
    expect(api.resumeJob).not.toHaveBeenCalled();
  });

  it('채널 모르는 옛 작업은 막지 않고 셸 판정에 맡긴다', async () => {
    auth.status = signedInAs(A1);
    await load([job(1, { status: 'interrupted', channelId: null, title: '옛 작업' })]);
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('옛 작업') });
    expect(within(item).queryByText(t('job.otherChannel.body'))).toBeNull();
    expect(within(item).getByRole('button', { name: t('action.resume') })).toBeInTheDocument();
  });

  it('같은 채널 작업은 이어서 다운로드가 있다', async () => {
    auth.status = signedInAs(A1);
    await load([job(1, { status: 'interrupted', channelId: A1, title: '내 영상' })]);
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('내 영상') });
    expect(within(item).getByRole('button', { name: t('action.resume') })).toBeInTheDocument();
    expect(within(item).queryByText(t('job.otherChannel.body'))).toBeNull();
  });
});

describe('연결 대기·회복·멈춘 지 30일 행(patterns.md §3.2)', () => {
  const WAIT = prog({ phase: 'waitingNetwork', speedBps: null, etaSecs: null });

  it('연결 대기: 확정 막대(active)·퍼센트 유지, 속도·남은 시간 없음, 본문 한 줄, [일시정지] [취소], 오류 모양 없음', async () => {
    await load([job(1, { title: '끊긴 영상', status: 'running', progress: WAIT })]);
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('끊긴 영상') });
    expect(within(item).getByText(/^연결 대기 중 · 1분째 · /)).toBeInTheDocument();
    expect(within(item).queryByText(/\/s|남음/)).toBeNull();
    expect(within(item).getByText(t('job.waitingNetwork.body'))).toBeInTheDocument();
    expect(within(item).getByRole('progressbar')).toHaveAttribute('data-state', 'active');
    expect(item.querySelector('.job-pct')).toHaveTextContent('57%');
    expect(within(item).getByRole('button', { name: t('action.pause') })).toBeInTheDocument();
    expect(within(item).getByRole('button', { name: t('a11y.cancelJob', { title: '끊긴 영상' }) })).toBeInTheDocument();
    // 오류가 아니다: 빨강 톤(role=alert / danger)이 없다
    expect(item.querySelector('.notice.tone-danger, .notice.tone-warning')).toBeNull();
  });

  it('연결 대기에서 풀려 1분 넘겼으면 회복 줄이 뜨고 RECOVERY_NOTICE_MS 뒤 사라진다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    try {
      await load([job(1, { title: '끊긴 영상', status: 'running', progress: prog() })]);
      render(JobList);
      const item = screen.getByRole('article', { name: jobRowName('끊긴 영상') });
      send({ type: 'progress', id: 1, progress: WAIT });
      await tick();
      expect(within(item).getByText(t('job.waitingNetwork.body'))).toBeInTheDocument();
      vi.advanceTimersByTime(RECOVERY_SILENT_MS);
      send({ type: 'progress', id: 1, progress: prog() });
      await tick();
      expect(within(item).queryByText(t('job.waitingNetwork.body'))).toBeNull();
      expect(within(item).getByText(t('job.recovered.body'))).toBeInTheDocument();
      vi.advanceTimersByTime(RECOVERY_NOTICE_MS);
      await tick();
      expect(within(item).queryByText(t('job.recovered.body'))).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('멈춘 지 30일 넘은 일시정지·실패 행에 본문 줄, 29일은 없다', async () => {
    const nowSecs = Math.floor(Date.now() / 1000);
    await load([
      job(1, { title: '오래 멈춘 영상', status: 'paused', partialBytes: 5_000_000, stoppedAt: nowSecs - 31 * 86400 }),
      job(2, { title: '얼마 안 된 영상', status: 'paused', partialBytes: 5_000_000, stoppedAt: nowSecs - 29 * 86400 }),
      job(3, { title: '오래 전에 실패한 영상', status: 'failed', error: err('network', { resumable: true }), partialBytes: 5_000_000, stoppedAt: nowSecs - 40 * 86400 }),
      job(4, { title: '옛 기록', status: 'paused', partialBytes: 5_000_000, stoppedAt: null }),
    ]);
    render(JobList);
    const sized = formatFileSize(5_000_000, 1000);
    expect(within(screen.getByRole('article', { name: jobRowName('오래 멈춘 영상') })).getByText(t('job.stale.body', { days: 31, size: sized }))).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: jobRowName('얼마 안 된 영상') })).queryByText(/전에 멈췄어요/)).toBeNull();
    const failed = within(screen.getByRole('article', { name: jobRowName('오래 전에 실패한 영상') }));
    expect(failed.getByText(t('job.stale.body', { days: 40, size: sized }))).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: jobRowName('옛 기록') })).queryByText(/전에 멈췄어요/)).toBeNull();
  });
});


describe('생방송 행(ADR-0025)', () => {
  const liveJob = (over: Partial<JobDto> = {}) =>
    job(1, { title: '오늘 방송', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg(), ...over });

  it('종류 배지 "생방송", 막대 없이 상태 줄만, [녹화 마치기]가 stop_job을 부른다', async () => {
    const user = userEvent.setup();
    await load([liveJob()]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
    expect(within(row).getByText(t('kind.live'))).toBeInTheDocument();
    // 길이를 모르므로 막대·퍼센트가 없다
    expect(within(row).queryByRole('progressbar')).toBeNull();
    expect(row.querySelector('.job-pct')).toBeNull();
    expect(row.querySelector('.job-status')?.textContent).toBe(keepSepWithPrev('녹화 중 · 1시간 2분 · 3.65GB'));
    // 일시정지는 없다
    expect(within(row).queryByRole('button', { name: t('action.pause') })).toBeNull();
    await user.click(within(row).getByRole('button', { name: t('action.stopRecording') }));
    // 되돌릴 수 없어 D8로 먼저 묻는다(저장만 하므로 지우는 동작이 아니다 = danger 없음)
    const dialog = await screen.findByRole('alertdialog', { name: t('dialog.stopLive.title', { title: '오늘 방송' }) });
    expect(within(dialog).getByText(t('dialog.stopLive.body', { size: '3.65GB' }))).toBeInTheDocument();
    // 제목에 작업 제목이 없고 본문 첫 블록이 작업 제목이다(T70.3, C-70-2)
    expect(dialog.querySelector('h2')?.textContent).toBe(t('dialog.stopLive.title'));
    expect(dialog.querySelector('.dialog-body > :first-child')?.textContent).toBe('오늘 방송');
    const buttons = within(dialog).getAllByRole('button');
    // 안전 쪽은 [녹화 계속](DC-26 ②, C-26-6): D8에 다운로드 낱말 0(T26.7)
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([t('action.stopRecording'), t('dialog.cancel.live.keepRunning')]);
    expect(dialog.textContent).not.toContain('다운로드');
    await waitFor(() => expect(buttons[1]).toHaveFocus());
    expect(buttons[0]).not.toHaveClass('btn-danger');
    // [녹화 계속]은 아무것도 하지 않는다
    await user.click(buttons[1]);
    expect(api.stopJob).not.toHaveBeenCalled();
    await user.click(within(row).getByRole('button', { name: t('action.stopRecording') }));
    const again = await screen.findByRole('alertdialog', { name: t('dialog.stopLive.title', { title: '오늘 방송' }) });
    await user.click(within(again).getByRole('button', { name: t('action.stopRecording') }));
    expect(api.stopJob).toHaveBeenCalledTimes(1);
    expect(api.stopJob).toHaveBeenCalledWith(1);
    expect(api.pauseJob).not.toHaveBeenCalled();
    expect(api.removeJob).not.toHaveBeenCalled();
  });

  it('D8을 연 채 목록을 떠나면 확인을 버린다(돌아와도 다시 열리지 않는다)', async () => {
    const user = userEvent.setup();
    await load([liveJob()]);
    const first = render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
    await user.click(within(row).getByRole('button', { name: t('action.stopRecording') }));
    await screen.findByRole('alertdialog', { name: t('dialog.stopLive.title', { title: '오늘 방송' }) });
    first.unmount();
    render(JobList);
    await tick();
    expect(screen.queryByRole('alertdialog', { name: t('dialog.stopLive.title', { title: '오늘 방송' }) })).toBeNull();
    expect(api.stopJob).not.toHaveBeenCalled();
  });

  describe('D8 자동 닫힘 뒤 포커스(F-4, app.md 129)', () => {
    async function openD8(user: ReturnType<typeof userEvent.setup>) {
      const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
      await user.click(within(row).getByRole('button', { name: t('action.stopRecording') }));
      await screen.findByRole('alertdialog', { name: t('dialog.stopLive.title', { title: '오늘 방송' }) });
    }

    it('D8을 연 사이 방송이 끝나 닫히면 포커스는 그 녹화의 행으로', async () => {
      const user = userEvent.setup();
      await load([liveJob()]);
      render(JobList);
      await openD8(user);
      send({ type: 'status', job: liveJob({ status: 'completed', progress: null }) });
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('오늘 방송') })).toHaveFocus());
      expect(api.stopJob).not.toHaveBeenCalled();
    });

    it('마우스로 눌러도 버튼이 포커스를 받지 않는 엔진(opener가 body)에서도 포커스는 그 녹화의 행으로', async () => {
      await load([liveJob()]);
      render(JobList);
      const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
      (document.activeElement as HTMLElement | null)?.blur();
      // fireEvent.click은 포커스를 옮기지 않는다(WKWebView의 마우스 클릭과 같다)
      await fireEvent.click(within(row).getByRole('button', { name: t('action.stopRecording') }));
      await screen.findByRole('alertdialog', { name: t('dialog.stopLive.title', { title: '오늘 방송' }) });
      send({ type: 'status', job: liveJob({ status: 'completed', progress: null }) });
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('오늘 방송') })).toHaveFocus());
    });

    it('D8을 연 사이 그 녹화가 사라지면 이웃 행, 없으면 목록 제목으로', async () => {
      const user = userEvent.setup();
      await load([liveJob(), job(2, { status: 'completed', title: '영상 2', createdAt: 0 })]);
      render(JobList);
      await openD8(user);
      send({ type: 'removed', id: 1 });
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('영상 2') })).toHaveFocus());
    });

    it('D8을 연 사이 하나뿐인 녹화가 사라지면 목록 제목으로', async () => {
      const user = userEvent.setup();
      await load([liveJob()]);
      render(JobList);
      await openD8(user);
      send({ type: 'removed', id: 1 });
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(screen.getByRole('heading', { name: t('list.title') })).toHaveFocus());
    });

    it('[녹화 계속]으로 닫으면 [녹화 마치기]로 돌아간다', async () => {
      const user = userEvent.setup();
      await load([liveJob()]);
      render(JobList);
      await openD8(user);
      const dialog = screen.getByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: t('dialog.cancel.live.keepRunning') }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(screen.getByRole('button', { name: t('action.stopRecording') })).toHaveFocus();
    });
  });

  it('놓친 조각이 있으면 상태 줄 끝에 보인다', async () => {
    await load([liveJob({ progress: liveProg({ liveGaps: 2 }) })]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
    expect(row.querySelector('.job-status')?.textContent).toBe(keepSepWithPrev(`녹화 중 · 1시간 2분 · 3.65GB · ${t('job.live.gaps', { n: 2 })}`));
  });

  // UI 개편 DC-69 69.1(T69.2): 받은 바이트 > 0인 녹화 행의 [녹화 마치기]는 ⋯ 밖·[취소]와 같은 동작 줄·[취소]보다 앞.
  // D2는 두 단추([취소하고 지우기] danger + [녹화 계속] 채움), 셋째 단추 없음
  it('녹화 행: [녹화 마치기]가 ⋯ 밖에서 [취소]보다 앞, D2는 단추 둘(실행 danger)', async () => {
    const user = userEvent.setup();
    await load([liveJob()]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
    const stop = within(row).getByRole('button', { name: t('action.stopRecording') });
    const cancel = within(row).getByRole('button', { name: t('a11y.cancelLive', { title: '오늘 방송' }) });
    expect(stop.closest('[role="menu"]')).toBeNull();
    expect(stop.closest('.job-actions')).toBe(cancel.closest('.job-actions'));
    expect(stop.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(cancel);
    // D2 생방송 분기: 제목·유지 단추가 '녹화'(DC-26 ②, C-26-4·C-26-6), 다운로드 낱말 0(T26.7)
    const dialog = await screen.findByRole('alertdialog', { name: t('dialog.cancel.live.title') });
    expect(dialog.textContent).not.toContain('다운로드');
    const buttons = within(dialog).getAllByRole('button');
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([t('dialog.cancel.confirm'), t('dialog.cancel.live.keepRunning')]);
    expect(buttons[0]).toHaveClass('tone-danger');
    expect(buttons[1]).toHaveClass('btn-primary');
  });

  // UI 개편 DC-26 ④ T26.3·T26.8: 녹화한 부분이 남은 멈춘 녹화(끊김·일시정지·실패)는 [녹화 마치기] → 마무리 명령 resume 한 번, D8 없음
  it('멈춘 녹화의 [녹화 마치기]는 D8 없이 resume_job을 한 번 부른다(stop_job 아님)', async () => {
    for (const status of ['interrupted', 'paused', 'failed'] as const) {
      vi.mocked(api.resumeJob).mockClear();
      vi.mocked(api.stopJob).mockClear();
      const user = userEvent.setup();
      await load([liveJob({ status, progress: null, partialBytes: 1_000_000, error: status === 'failed' ? err('network') : null })]);
      const view = render(JobList);
      const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
      expect(within(row).queryByRole('button', { name: t('action.resume') }), status).toBeNull();
      await user.click(within(row).getByRole('button', { name: t('action.stopRecording') }));
      expect(screen.queryByRole('alertdialog'), status).toBeNull();
      expect(api.resumeJob, status).toHaveBeenCalledTimes(1);
      expect(api.resumeJob, status).toHaveBeenCalledWith(1, false);
      expect(api.stopJob, status).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it('받은 바이트 0인 녹화의 [녹화 마치기]는 확인 없이 바로 마친다', async () => {
    const user = userEvent.setup();
    await load([liveJob({ progress: liveProg({ bytes: 0 }) })]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
    await user.click(within(row).getByRole('button', { name: t('action.stopRecording') }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.stopJob).toHaveBeenCalledWith(1);
  });

  it('녹화 중 [취소]는 녹화한 부분이 지워진다고 묻는다(안전한 쪽은 [녹화 계속])', async () => {
    const user = userEvent.setup();
    await load([liveJob()]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
    await user.click(within(row).getByRole('button', { name: t('a11y.cancelLive', { title: '오늘 방송' }) }));
    const dialog = await screen.findByRole('alertdialog', { name: t('dialog.cancel.live.title') });
    expect(within(dialog).getByText(t('dialog.cancel.live.body', { size: '3.65GB' }))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: t('dialog.cancel.live.keepRunning') }));
    expect(api.removeJob).not.toHaveBeenCalled();
  });

  it('재시작으로 끝난 녹화: 이유 문장과 [다시 녹화]가 그 주소를 다시 불러온다', async () => {
    const user = userEvent.setup();
    const url = 'https://chzzk.naver.com/live/000000000000000000000000000000a1';
    vi.mocked(api.resolve).mockReturnValue(new Promise(() => {}));
    await load([
      liveJob({
        status: 'completed',
        progress: null,
        finalBytes: 3_650_722_201,
        finishedAt: 1_759_668_060,
        url,
        liveEnd: { reason: 'restarted', gaps: 2 },
      }),
    ]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
    expect(within(row).getByText(t('job.live.end.restarted.body'))).toBeInTheDocument();
    expect(row.querySelector('.job-status')?.textContent?.endsWith(`\u00a0· ${t('job.live.gaps', { n: 2 })}`)).toBe(true);
    await user.click(within(row).getByRole('button', { name: t('action.recordAgain') }));
    expect(api.resolve).toHaveBeenCalledWith(url);
    expect(api.resumeJob).not.toHaveBeenCalled();
  });

  it('동작 줄 묶음(T52.5): 앞 묶음은 조건 동작 [다시 녹화]뿐, 고정 동작은 끝 묶음, 나가기·[⋯]는 끝 묶음 안 한 덩어리(M17h 리뷰 D1)', async () => {
    await load([
      liveJob({ id: 1, status: 'completed', progress: null, finalBytes: 1, finishedAt: 1_759_668_060, liveEnd: { reason: 'restarted', gaps: 0 } }),
      job(2, { title: '잠긴 파일', status: 'failed', partialBytes: 1024, error: err('fileLocked') }),
    ]);
    render(JobList);
    const acts = (name: string) => {
      const row = screen.getByRole('article', { name: jobRowName(name) });
      const names = (q: string) => [...row.querySelectorAll(`${q} [data-action]`)].map((b) => b.getAttribute('data-action'));
      return { lead: names('.job-actions-lead'), fixed: names('.job-actions-end >'), tail: row.querySelector('.job-actions-end > .job-actions-tail') };
    };
    const live = acts('오늘 방송');
    expect(live.lead).toEqual(['recordAgain']);
    expect(live.fixed).toEqual(['openFile', 'openFolder']);
    expect(live.tail?.querySelector('[aria-haspopup="menu"]')).not.toBeNull();
    // 실패 행: 오류 표가 준 두 동작이 끝 묶음에 함께, 앞 묶음 없음, [목록에서 지우기]는 나가기 덩어리
    const locked = acts('잠긴 파일');
    expect(locked.lead).toEqual([]);
    expect(locked.fixed).toEqual(['resume', 'openFolder']);
    expect(locked.tail?.querySelector('[data-action="remove"]')).not.toBeNull();
  });

  it('끝난 이유 본문 줄은 ✓ 상태 줄 밑이라 아이콘 폭만큼 들여쓴다(§10.3)', async () => {
    await load([
      liveJob({
        status: 'completed',
        progress: null,
        finalBytes: 3_650_722_201,
        finishedAt: 1_759_668_060,
        liveEnd: { reason: 'ended', gaps: 0 },
      }),
    ]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
    const body = within(row).getByText(t('job.live.end.ended.body'));
    expect(body.classList.contains('job-body')).toBe(true);
    expect(body.classList.contains('indent')).toBe(true);
  });

  it('끝난 생방송은 일반 완료 행과 같다', async () => {
    await load([liveJob({ status: 'completed', progress: null, finalBytes: 3_650_722_201, finishedAt: 1_759_668_060 })]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('오늘 방송') });
    expect(within(row).getByRole('button', { name: t('action.openFile') })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: t('action.stopRecording') })).toBeNull();
  });
});

describe('행 접근 이름(‘제목’: 상태, 퍼센트 없음 — UI 개편 DC-57)', () => {
  const bytesAt = (pct: number) => Math.round((4_294_967_296 * pct) / 100);
  const name = (title: string, status: string) => t('a11y.jobStatus', { title, status });

  it('T57.1: 다운로드 중 58%의 행 이름에는 숫자·퍼센트가 없고, progressbar aria-valuenow = 화면 .job-pct 정수', async () => {
    await load([job(1, { title: '금요 방송', status: 'running', progress: prog({ bytes: bytesAt(58) }) })]);
    render(JobList);
    const row = screen.getByRole('article', { name: name('금요 방송', t('job.phase.downloading')) });
    expect(row.getAttribute('aria-label')).not.toMatch(/\d+\s*(%|퍼센트)/);
    const bar = within(row).getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '58');
    expect(row.querySelector('.job-pct')).toHaveTextContent(/^58%$/);
  });

  it('진행률이 51%에서 60%로 바뀌어도 이름이 같다(속도·남은 시간이 이름에 없다)', async () => {
    await load([job(1, { title: '단조', status: 'running', progress: prog({ bytes: bytesAt(51) }) })]);
    render(JobList);
    const before = screen.getByRole('article', { name: jobRowName('단조') }).getAttribute('aria-label');
    send({ type: 'progress', id: 1, progress: prog({ bytes: bytesAt(60), speedBps: 1, etaSecs: 9999 }) });
    await tick();
    const after = screen.getByRole('article', { name: jobRowName('단조') }).getAttribute('aria-label');
    expect(after).toBe(before);
    expect(after).toBe(name('단조', t('job.phase.downloading')));
    expect(after).not.toMatch(/\/s|남음/);
  });

  it('25% 미만이면 퍼센트를 읽지 않는다', async () => {
    await load([job(1, { title: '막 시작', status: 'running', progress: prog({ bytes: bytesAt(10) }) })]);
    render(JobList);
    expect(screen.getByRole('article', { name: name('막 시작', t('job.phase.downloading')) })).toBeInTheDocument();
  });

  it('준비 중·대기·완료·파일 없음', async () => {
    await load([
      job(1, { title: '준비', status: 'running', progress: prog({ phase: 'resolving' }) }),
      job(2, { title: '대기', status: 'queued' }),
      job(3, { title: '끝', status: 'completed', finalBytes: 10 }),
      job(4, { title: '없는 파일', status: 'completed', finalBytes: 10, missing: true }),
    ]);
    render(JobList);
    expect(screen.getByRole('article', { name: name('준비', t('job.status.resolving')) })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: name('대기', t('job.status.queued')) })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: name('끝', t('job.status.completed')) })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: name('없는 파일', t('job.completedMissing')) })).toBeInTheDocument();
  });

  it('일시정지 30%도 퍼센트 없이 상태만, 막대는 30', async () => {
    await load([job(1, { title: '멈춤', status: 'paused', progress: prog({ bytes: bytesAt(30) }), partialBytes: bytesAt(30) })]);
    render(JobList);
    const row = screen.getByRole('article', { name: name('멈춤', t('job.status.paused')) });
    expect(within(row).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '30');
  });

  it('실패는 화면에 보이는 오류 제목을 쓴다(.part가 있어도 퍼센트 없음)', async () => {
    const withPart = job(1, {
      title: '실패 하나',
      status: 'failed',
      error: err('network'),
      progress: prog({ bytes: bytesAt(60) }),
      partialBytes: bytesAt(60),
    });
    const noPart = job(2, { title: '실패 둘', status: 'failed', error: err('network'), progress: null, partialBytes: null });
    await load([withPart, noPart]);
    render(JobList);
    expect(screen.getByRole('article', { name: name('실패 하나', failedCopy(withPart, false, 0)!.title) })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: name('실패 둘', failedCopy(noPart, false, 0)!.title) })).toBeInTheDocument();
  });

  it('생방송 다운로드 중은 퍼센트 없이 녹화 중', async () => {
    await load([job(1, { title: '라이브', kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() })]);
    render(JobList);
    expect(screen.getByRole('article', { name: name('라이브', t('job.phase.recording')) })).toBeInTheDocument();
  });

  it('K7: 작업 목록은 ul > li > article이고 포커스 모드 role이 없다(platform.md §12.2 예외)', async () => {
    await load([job(1, { status: 'queued' })]);
    const { container } = render(JobList);
    expect(container.querySelector('ul > li > article')).not.toBeNull();
    expect(container.querySelector('[role="listbox"],[role="grid"],[role="toolbar"],[role="application"]')).toBeNull();
  });
});

describe('키보드로 지우고 Mod+Z로 되돌린다(ADR-0033)', () => {
  afterEach(() => {
    setInputModality('pointer');
    auth.reset();
  });

  it('직전 입력이 포인터여도 행에서 Delete를 누르면 sticky(capture 리스너가 먼저 돈다), Ctrl+Z로 행이 돌아온다', async () => {
    auth.apply(AUTH_DISABLED);
    await load([job(1, { title: '완료 하나', status: 'completed', finalBytes: 10 })]);
    render(GlobalShortcuts);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('완료 하나') });
    await fireEvent.pointerDown(document.body);
    row.focus();
    await fireEvent.keyDown(row, { key: 'Delete' });
    expect(screen.queryByRole('article', { name: jobRowName('완료 하나') })).toBeNull();
    expect(toasts.current).toMatchObject({ sticky: true, undo: true });
    await fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(await screen.findByRole('article', { name: jobRowName('완료 하나') })).toBeInTheDocument();
    expect(api.removeJob).not.toHaveBeenCalled();
    expect(toasts.items).toHaveLength(0);
  });
});

// 리뷰 M3 D2: 실패 작업(internal)의 [문제 보고용 정보 복사]는 행의 주 단추다. 성공하면 그 단추의 라벨이 바뀐다(T16.2, 토스트 0)
describe('실패 행 [문제 보고용 정보 복사]의 라벨 전환', () => {
  it('주 단추를 누르면 그 행의 단추만 "복사했어요"가 되고 토스트는 없다', async () => {
    await load([job(1, { status: 'failed', error: err('internal') }), job(2, { status: 'failed', error: err('internal') })]);
    const user = userEvent.setup();
    render(JobList);
    const one = screen.getByRole('article', { name: jobRowName('영상 1') });
    const two = screen.getByRole('article', { name: jobRowName('영상 2') });
    const btn = within(one).getByRole('button', { name: t('action.copyReport') });
    await user.click(btn);
    await waitFor(() => expect(btn).toHaveTextContent(t('action.copied')));
    expect(within(one).getByRole('button', { name: t('action.copied') })).toBe(btn);
    expect(within(two).getByRole('button', { name: t('action.copyReport') })).toBeInTheDocument();
    expect(toasts.current).toBeNull();
  });
});

describe('UI 개편 DC-55 실패 행·파일 없음', () => {
  it('(3) 원문은 [⋯] › 자세히로 열고, 오류 본문 바로 아래·동작 줄 위에 이름표(오류 원문)와 함께 본문과 같은 들여쓰기로 놓인다', async () => {
    await load([job(1, { status: 'failed', title: '실패', error: err('unsupported', { message: '코어 원문 한 줄' }) })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('실패') });
    await pickMenu(user, item, '실패', t('common.details'));
    const detail = item.querySelector('.job-detail')!;
    expect(detail.querySelector('.job-detail-label')).toHaveTextContent(t('job.error.rawLabel'));
    expect(detail.querySelector('.job-detail-text')).toHaveTextContent('코어 원문 한 줄');
    // DOM 순서: 오류 본문 → 원문 → 동작 줄
    const body = item.querySelector('.job-body.indent')!;
    const actions = item.querySelector('.job-actions')!;
    expect(body.nextElementSibling).toBe(detail);
    expect(detail.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('(1) notLoggedIn 행에는 [로그인]이 없고(로그인한 동안에만 보이는 행, 검증 v3 ux-1), settings 행의 [설정 폴더 열기]는 설정 폴더를 연다', async () => {
    const login = vi.spyOn(auth, 'login').mockResolvedValue();
    await load([
      job(1, { status: 'failed', title: '로그인 필요', error: err('notLoggedIn'), createdAt: 2 }),
      job(2, { status: 'failed', title: '설정 실패', error: err('settings'), createdAt: 1 }),
    ]);
    const user = userEvent.setup();
    render(JobList);
    const loginRow = screen.getByRole('article', { name: jobRowName('로그인 필요') });
    expect(within(loginRow).queryByRole('button', { name: t('auth.login') })).toBeNull();
    expect(within(loginRow).getByRole('button', { name: t('action.retry') })).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
    await user.click(
      within(screen.getByRole('article', { name: jobRowName('설정 실패') })).getByRole('button', { name: t('common.openConfigFolder') }),
    );
    expect(api.openAppFolder).toHaveBeenCalledWith('config');
    login.mockRestore();
  });

  it('(4) 파일 없음 행: 완료 · 파일 없음 글자, [폴더에서 보기], [⋯] › 처음부터 다시 다운로드 → resume_job(restart)', async () => {
    await load([job(1, { status: 'completed', title: '없는 파일', finalBytes: 10, missing: true })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('없는 파일') });
    expect(item).toHaveTextContent(t('job.completedMissing'));
    expect(within(item).getByRole('button', { name: jobActionLabel('openFolder', 'linux') })).toBeInTheDocument();
    await pickMenu(user, item, '없는 파일', t('action.restartFresh'));
    expect(api.resumeJob).toHaveBeenCalledWith(1, true);
  });
});

describe('UI 개편 DC-59 T59.1: 목록 키보드(roving + 행 안 단추에서 ↑↓)', () => {
  const rows = () => [
    job(1, { status: 'paused', progress: prog(), partialBytes: 5, title: '첫째', createdAt: 3 }),
    job(2, { status: 'paused', progress: prog(), partialBytes: 5, title: '가운데', createdAt: 2 }),
    job(3, { status: 'paused', progress: prog(), partialBytes: 5, title: '셋째', createdAt: 1 }),
  ];
  const tabStops = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLElement>('article, button, a[href], input, [tabindex]')].filter(
      (el) => el.tabIndex >= 0 && !el.hasAttribute('disabled'),
    );

  it('포커스 모드 role 0, 행 하나만 tabindex 0, 탭 정지 = 1 + 현재 행의 보이는 단추 수', async () => {
    await load(rows());
    const { container } = render(JobList);
    const list = container.querySelector('.groups') as HTMLElement;
    expect(list.querySelectorAll('[role="listbox"],[role="grid"],[role="row"],[role="gridcell"],[role="option"]')).toHaveLength(0);
    const articles = screen.getAllByRole('article');
    expect(articles.filter((a) => a.tabIndex === 0)).toHaveLength(1);
    const current = articles.find((a) => a.tabIndex === 0)!;
    const buttons = current.querySelectorAll('.job-actions button');
    expect(buttons.length).toBeGreaterThan(1);
    expect(tabStops(list)).toHaveLength(1 + buttons.length);
    // 다른 행의 단추·[⋯]는 -1
    for (const a of articles.filter((x) => x !== current)) {
      for (const b of a.querySelectorAll<HTMLElement>('button')) expect(b.tabIndex).toBe(-1);
    }
  });

  it('가운데 행 단추를 누르면 그 행이 현재 행(0)이 된다', async () => {
    await load(rows());
    const user = userEvent.setup();
    render(JobList);
    const mid = screen.getByRole('article', { name: jobRowName('가운데') });
    await user.click(within(mid).getByRole('button', { name: t('a11y.cancelJob', { title: '가운데' }) }));
    jobs.cancelConfirm();
    await tick();
    expect(mid).toHaveAttribute('tabindex', '0');
    expect(screen.getAllByRole('article').filter((a) => a.tabIndex === 0)).toEqual([mid]);
  });

  it('누른 단추가 포커스를 받지 않아도(macOS WebKit) 누른 행이 현재 행(0)이 된다(M8 리뷰 D4)', async () => {
    await load(rows());
    render(JobList);
    const [first, mid] = screen.getAllByRole('article');
    expect(first).toHaveAttribute('tabindex', '0');
    const btn = within(mid).getByRole('button', { name: t('a11y.more', { title: '가운데' }) });
    // 포커스를 옮기지 않는 누름: pointerdown만 낸다(WebKit은 누른 <button>에 포커스를 주지 않아 focusin이 없다)
    await fireEvent.pointerDown(btn);
    expect(document.activeElement).not.toBe(btn);
    expect(mid).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');
    // 그 행의 단추들이 탭 정지가 되고 다른 행 단추는 빠진다
    for (const b of mid.querySelectorAll<HTMLElement>('.job-actions button')) expect(b.tabIndex).toBe(0);
    for (const b of first.querySelectorAll<HTMLElement>('.job-actions button')) expect(b.tabIndex).toBe(-1);
  });

  it('가운데 행 둘째 단추에서 ↓ → 다음 행 article, ↑ → 이전 행, Home·End', async () => {
    await load(rows());
    render(JobList);
    const [first, mid, last] = screen.getAllByRole('article');
    const second = mid.querySelectorAll<HTMLElement>('.job-actions button')[1];
    second.focus();
    await fireEvent.keyDown(second, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(last);
    const lastBtn = last.querySelector<HTMLElement>('.job-actions button')!;
    lastBtn.focus();
    await fireEvent.keyDown(lastBtn, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(mid);
    // [⋯] 트리거에서도 ↑↓는 행 이동이다(메뉴를 열지 않는다)
    const more = within(mid).getByRole('button', { name: t('a11y.more', { title: '가운데' }) });
    more.focus();
    await fireEvent.keyDown(more, { key: 'Home' });
    expect(document.activeElement).toBe(first);
    expect(more).toHaveAttribute('aria-expanded', 'false');
    more.focus();
    await fireEvent.keyDown(more, { key: 'End' });
    expect(document.activeElement).toBe(last);
  });

  it('펼친 메뉴 안 ↓는 메뉴 안에서만 움직이고 행은 그대로다. ←·→는 행·행 안 단추 모두 무동작', async () => {
    await load(rows());
    const user = userEvent.setup();
    render(JobList);
    const mid = screen.getByRole('article', { name: jobRowName('가운데') });
    await user.click(within(mid).getByRole('button', { name: t('a11y.more', { title: '가운데' }) }));
    const items = await screen.findAllByRole('menuitem');
    expect(document.activeElement).toBe(items[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);
    expect(mid.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    // ←·→: 포커스가 그대로다
    mid.focus();
    await fireEvent.keyDown(mid, { key: 'ArrowRight' });
    await fireEvent.keyDown(mid, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(mid);
    const btn = mid.querySelector<HTMLElement>('.job-actions button')!;
    btn.focus();
    await fireEvent.keyDown(btn, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(btn);
    // 행 안 단추의 Space·Delete는 행이 받지 않는다(두 번 돌지 않게)
    await fireEvent.keyDown(btn, { key: 'Delete' });
    expect(jobs.confirm).toBeNull();
  });
});

describe('UI 개편 M17: 행 글(DC-56)·녹화 행(DC-19)·두 번 실행 막기(DF-X16)', () => {
  // T56.2: 제목 줄 자식 = 제목 글 하나, 메타 줄 = 제목 상자 바로 다음 형제, 첫 자식 배지 → qualityText
  it('제목 줄에는 제목만, 바로 아래 메타 줄이 배지 → 화질', async () => {
    const j = job(1, { status: 'failed', title: '긴 제목', error: err('network'), range: { startMs: 600000, endMs: 1200000 } });
    await load([j]);
    render(JobList);
    const row = screen.getByRole('article', { name: jobRowName('긴 제목') });
    const head = row.querySelector('.job-head')!;
    expect([...head.children].map((c) => c.className)).toEqual([expect.stringContaining('job-title')]);
    const meta = head.nextElementSibling!;
    expect(meta).toHaveClass('job-meta');
    expect(meta.children[0]).toHaveClass('badge');
    // 배지 다음은 화질·구간 덩어리들이고(조각 사이에서만 감긴다) 이어 읽으면 qualityText다
    expect([...meta.children].slice(1).every((c) => c.classList.contains('job-quality'))).toBe(true);
    expect(meta).toHaveTextContent(qualityText(j));
    // 상태 줄(오류 제목)은 말줄임 클래스 없이 줄을 바꾼다(R56-1)
    expect(row.querySelector('.job-status')).not.toHaveClass('ellipsis');
  });

  it('T19.3 녹화 행: progressbar 0, 놓친 조각 ≥ 1이면 풀이 본문 한 줄', async () => {
    await load([
      job(1, { kind: 'live', playbackKind: 'live', status: 'running', title: '녹화', progress: liveProg({ liveGaps: 2 }) }),
      job(2, { kind: 'live', playbackKind: 'live', status: 'running', title: '녹화 0', progress: liveProg({ liveGaps: 0 }), createdAt: 0 }),
    ]);
    render(JobList);
    const a = screen.getByRole('article', { name: jobRowName('녹화') });
    expect(within(a).queryByRole('progressbar')).toBeNull();
    expect(within(a).getAllByText(t('job.live.gaps.help'))).toHaveLength(1);
    const b = screen.getByRole('article', { name: jobRowName('녹화 0') });
    expect(within(b).queryByText(t('job.live.gaps.help'))).toBeNull();
  });

  it('DF-X16 [이어서 다운로드]를 두 번 눌러도 셸 호출은 한 번, 도는 동안 단추는 aria-busy·aria-disabled', async () => {
    let done!: () => void;
    vi.mocked(api.resumeJob).mockImplementation(() => new Promise<void>((r) => (done = r)));
    await load([job(1, { status: 'paused', partialBytes: 5, title: '멈춤' })]);
    const user = userEvent.setup();
    render(JobList);
    const btn = screen.getByRole('button', { name: t('action.resume') });
    await user.click(btn);
    await tick();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    await user.click(btn);
    expect(api.resumeJob).toHaveBeenCalledTimes(1);
    done();
    await vi.waitFor(() => expect(btn).not.toHaveAttribute('aria-busy'));
  });

  it('DF-X16 모두 이어서 다운로드가 도는 동안 차례를 기다리는 행의 [이어서 다운로드]는 막힌다', async () => {
    const pending: (() => void)[] = [];
    vi.mocked(api.resumeJob).mockImplementation(() => new Promise<void>((r) => pending.push(r)));
    await load([job(1, { status: 'interrupted', partialBytes: 5, title: '하나' }), job(2, { status: 'interrupted', partialBytes: 5, title: '둘' })]);
    const user = userEvent.setup();
    render(JobList);
    const all = jobs.resumeAllInterrupted();
    await tick();
    const two = screen.getByRole('article', { name: jobRowName('둘') });
    const btn = within(two).getByRole('button', { name: t('action.resume') });
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    await user.click(btn);
    expect(api.resumeJob).toHaveBeenCalledTimes(1);
    pending.shift()!();
    await vi.waitFor(() => expect(api.resumeJob).toHaveBeenCalledTimes(2));
    pending.shift()!();
    await all;
    expect(jobs.requeuing.size).toBe(0);
  });
});

// f5 AC-F5-05(DC-F5.4): 받을 때마다 묻기가 켜져 있어도 행 [이어서 다운로드]·[다시 시작]은 폴더를 묻지 않는다(`rec.output` 그대로)
describe('f5 묻기 켬: 행 동작은 묻지 않는다', () => {
  it('실패 행 [이어서 다운로드]·완료(파일 없음) 행 [처음부터 다시 다운로드]는 pickFolder 0', async () => {
    settings.dto = { ...baseSettings, askDownloadFolder: true };
    vi.mocked(api.pickFolder).mockReset().mockResolvedValue('/다른 폴더');
    await load([
      job(3, { status: 'failed', partialBytes: 100, error: err('network', { resumable: true }) }),
      job(1, { status: 'completed', title: '없는 파일', finalBytes: 10, missing: true }),
    ]);
    const user = userEvent.setup();
    render(JobList);
    const failed = screen.getByRole('article', { name: jobRowName('영상 3') });
    await user.click(within(failed).getByRole('button', { name: t('action.resume') }));
    expect(api.resumeJob).toHaveBeenCalledWith(3, false);
    const gone = screen.getByRole('article', { name: jobRowName('없는 파일') });
    await pickMenu(user, gone, '없는 파일', t('action.restartFresh'));
    expect(api.resumeJob).toHaveBeenCalledWith(1, true);
    expect(api.pickFolder).not.toHaveBeenCalled();
  });
});

// f7 F7-M3 예약 행·지난 예약 행(DC-F7.1·F7.4·F7.7, AC-F7-05)
describe('예약 행', () => {
  const AT = Math.floor(Date.now() / 1000) + 3 * 3600;
  it('예약 대기 행: 상태 조각 `예약됨 · {time}`, [지금 다운로드] 한 번이 start_scheduled_now를 부른다', async () => {
    vi.mocked(api.startScheduledNow).mockReset().mockResolvedValue(undefined);
    await load([job(3, { status: 'queued', scheduledAt: AT, title: '예약 영상' }), job(4, { status: 'queued', title: '뒤 영상' })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('예약 영상') });
    expect(within(item).getByText(/^예약됨 · /)).toBeInTheDocument();
    // 예약 대기는 앞에 선 수로 세지 않는다: 뒤 작업이 '곧 시작'이다
    const next = screen.getByRole('article', { name: jobRowName('뒤 영상') });
    expect(within(next).getByText(t('job.queuedNext'))).toBeInTheDocument();
    await user.click(within(item).getByRole('button', { name: t('action.startNow') }));
    expect(api.startScheduledNow).toHaveBeenCalledExactlyOnceWith(3);
    // 셸이 예약을 지우면 보통 대기 행이다
    send({ type: 'status', job: job(3, { status: 'queued', scheduledAt: null, title: '예약 영상' }) });
    await tick();
    expect(within(item).queryByRole('button', { name: t('action.startNow') })).toBeNull();
    expect(within(item).queryByText(/^예약됨 · /)).toBeNull();
  });

  it('지난 예약 행: 본문 한 문장 C-f7-11과 [이어서 다운로드]', async () => {
    await load([job(5, { status: 'paused', scheduledAt: AT - 86400, title: '놓친 영상' })]);
    const user = userEvent.setup();
    render(JobList);
    const item = screen.getByRole('article', { name: jobRowName('놓친 영상') });
    expect(within(item).getByText(t('job.scheduleMissed.body'))).toBeInTheDocument();
    await user.click(within(item).getByRole('button', { name: t('action.resume') }));
    expect(api.resumeJob).toHaveBeenCalledExactlyOnceWith(5, false);
  });
});

// f7 F7-M5(DC-F7.3, AC-F7-07 [frontend] 몫): 시간대 값이 지금 합계 상한이면 다운로드 중 그룹 머리 옆 한 줄(C-f7-10)
describe('다운로드 중 그룹 머리: 시간대 속도 제한 적용 중', () => {
  /** 지금이 안에 드는 한 시간 시간대(시험 환경 시간대 그대로, 화면과 같은 오프셋) */
  const insideNow = () => {
    const start = Math.floor(localMinuteOfDay(Date.now(), -new Date().getTimezoneOffset()) / 15) * 15;
    return { enabled: true, start, end: (start + 60) % 1440, totalRateLimit: 2_000_000 };
  };
  const note = () => document.querySelector('.group-head .group-note');

  afterEach(() => {
    power.keepingAwake = false;
  });

  it('켬 + 시간대 안 + 다운로드 중 VOD가 있으면 그룹 머리 옆 글 한 줄(누를 수 없고 라이브 영역이 아니다)', async () => {
    settings.dto = { ...baseSettings, rateWindow: insideNow() };
    await load([job(1, { status: 'running', progress: prog() })]);
    render(JobList);
    const el = screen.getByText(t('job.group.rateWindowActive'));
    expect(el).toHaveClass('group-note');
    // '적용 중'은 줄바꿈 없는 공백으로 묶여 있다(아주 크게에서 '중'만 다음 줄로 떨어지지 않게)
    expect(el.textContent).toBe(rateWindowNote());
    expect(el.closest('.group-head')?.querySelector('.group-title')).toHaveTextContent(t('list.group.running', { n: '1' }));
    expect(el.closest('[aria-live],[role=status],[role=alert],button,a')).toBeNull();
  });

  it('꺼짐·시간대 밖·다운로드 중이 생방송뿐(제한 밖)·다운로드 중 그룹 없음이면 없다', async () => {
    const inside = insideNow();
    const later = (inside.start + 120) % 1440;
    const cases: [SettingsDto['rateWindow'], JobDto[]][] = [
      [{ ...inside, enabled: false }, [job(1, { status: 'running', progress: prog() })]],
      [{ ...inside, start: later, end: (later + 60) % 1440 }, [job(1, { status: 'running', progress: prog() })]],
      [inside, [job(1, { status: 'running', playbackKind: 'live', progress: liveProg() })]],
      [inside, [job(1, { status: 'queued' })]],
    ];
    for (const [w, list] of cases) {
      settings.dto = { ...baseSettings, rateWindow: w };
      await load(list);
      const r = render(JobList);
      expect(screen.queryByText(t('job.group.rateWindowActive'), { exact: false })).toBeNull();
      r.unmount();
    }
  });

  it('잠자기 방지 줄과 함께면 한 줄 글로 잇고 가운뎃점 앞은 줄바꿈 없는 공백이다', async () => {
    settings.dto = { ...baseSettings, rateWindow: insideNow() };
    power.keepingAwake = true;
    await load([job(1, { status: 'running', progress: prog() })]);
    render(JobList);
    expect(document.querySelectorAll('.group-head .group-note')).toHaveLength(1);
    expect(note()?.textContent).toBe(`${t('power.keepingAwake')}\u00a0· ${rateWindowNote()}`);
  });
});
