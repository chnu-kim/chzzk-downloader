// 접근성 점검(§10 "접근성·시각 기본", §15-17): 랜드마크, 이름 없는 버튼, 뷰 전환 뒤 포커스.
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SettingsDto } from './lib/bindings';
import { t } from './lib/copy/ko';
import { job, prog } from './test/jobFixtures';
import { jobRowName } from './test/jobRow';
import { channelVideos, MINE, THEIRS } from './test/channelFixtures';
import { libraryRecord } from './test/fixtures';
import { signedInAs, MY_CHANNEL_ID } from './test/jobFixtures';

class FakeChannel {
  onmessage: (e: unknown) => void = () => {};
}

const dto: SettingsDto = {
  guide: 'done',
  guideTipSeen: true,
  downloadFolder: null,
  effectiveDownloadFolder: '/Movies/VOD Clip Downloader',
  useNaverCookies: false,
  naverCookiesSaved: true,
  lastQualityLabel: null,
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
};

const disabled = {
  state: 'disabled',
  channelId: null,
  channelName: null,
  reason: null,
  pending: null,
  offline: null,
  verifiedAt: null,
  canReconnect: false,
  isAdmin: false,
  delegatedChannels: [],
  delegationsCheckedAt: null,
};

vi.mock('./lib/api', () => ({
  Channel: FakeChannel,
  authStatus: vi.fn(async () => disabled),
  onAuthChanged: vi.fn(async () => () => {}),
  getSettings: vi.fn(async () => dto),
  appInfo: vi.fn(async () => ({
    version: '0.1.0',
    coreVersion: '0.1.0',
    configDir: '/c',
    dataDir: '/d',
    logDir: '/l',
    defaultDownloadFolder: '/Movies/VOD Clip Downloader',
    features: { auth: false, crashReport: true },
    legacyCandidate: null,
    crashReportAuto: false,
    crashNotice: null,
    autoResumeSettling: false,
  })),
  subscribeJobs: vi.fn(async () => [
    job(1, { status: 'running', progress: prog() }),
    job(2, { status: 'paused', partialBytes: 100 }),
    job(3, { status: 'completed', finalBytes: 10 }),
    job(4, { status: 'interrupted' }),
  ]),
  clipboardLink: vi.fn(async () => null),
  onCloseRequested: vi.fn(async () => () => {}),
  onWindowFocus: vi.fn(async () => () => {}),
  setLocalOffset: vi.fn(async () => null),
  onMenuSettings: vi.fn(async () => () => {}),
  onOpenChannel: vi.fn(async () => () => {}),
  takeOpenChannel: vi.fn(async () => null),
  onMenuAbout: vi.fn(async () => () => {}),
  onKeepAwake: vi.fn(async () => () => {}),
  // 모두 마친 뒤 동작(F6-M4): 상태를 읽지 못하면 Select를 그리지 않는다
  afterActionState: vi.fn(async () => { throw new Error('없음'); }),
  onAfterAction: vi.fn(async () => () => {}),
  onAutoResumeSettled: vi.fn(async () => () => {}),
  onCompletionBatch: vi.fn(async () => () => {}),
  updateCheck: vi.fn(),
  updateAvailable: vi.fn(async () => null),
  updateInstall: vi.fn(),
  onUpdateAvailable: vi.fn(async () => () => {}),
  onUpdateProgress: vi.fn(async () => () => {}),
  onLibraryChanged: vi.fn(async () => () => {}),
  listLibrary: vi.fn(async () => []),
  checkLibraryFiles: vi.fn(async () => []),
  listChannels: vi.fn(async () => []),
  listChannelVideos: vi.fn(async () => channelVideos([2, 1])),
  linkChannelLibrary: vi.fn(async () => 0),
  channelLiveStatus: vi.fn(async () => null),
}));

const { default: App } = await import('./App.svelte');
const { ui } = await import('./lib/stores/ui.svelte');
const { jobs } = await import('./lib/stores/jobs.svelte');
const { auth } = await import('./lib/stores/auth.svelte');
const api = await import('./lib/api');

/** 위 막대의 단추를 눌러 다운로드 목록을 연다 */
const openJobs = async () => userEvent.click(await screen.findByRole('button', { name: /^다운로드 \d+, / }));

beforeEach(() => {
  ui.goHome();
  auth.reset();
  jobs.panelOpen = false;
});

/** 접근 가능한 이름: aria-label, aria-labelledby, 아니면 글자 */
function nameOf(el: HTMLElement): string {
  const label = el.getAttribute('aria-label');
  if (label) return label;
  const by = el.getAttribute('aria-labelledby');
  if (by) return by.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
  return (el.textContent ?? '').trim();
}

describe('접근성', () => {
  it('랜드마크와 목록 구획, 모든 버튼·스위치·진행 막대에 이름이 있다', async () => {
    const user = userEvent.setup();
    render(App);
    await openJobs();
    await screen.findByRole('article', { name: jobRowName('영상 1') });
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: t('list.title') })).toBeInTheDocument();
    for (const el of [...screen.getAllByRole('button'), ...screen.getAllByRole('progressbar')]) {
      expect(nameOf(el), el.outerHTML).not.toBe('');
    }
    // 설정 화면도
    await user.click(await screen.findByRole('button', { name: t('header.settings') }));
    // 계정 절의 네이버 로그인 정보 펼침 행(DC-74)을 펼쳐 쿠키 입력까지 이름을 본다
    await user.click(await screen.findByText(t('dialog.legacy.item.cookies'), { selector: 'summary .row-label' }));
    for (const el of [
      ...screen.getAllByRole('button'),
      ...screen.getAllByRole('switch'),
      ...screen.getAllByRole('combobox'),
    ]) {
      expect(nameOf(el), el.outerHTML).not.toBe('');
    }
  });

  it('채널 홈의 세 탭과 내 파일의 모든 조작 요소에 이름이 있다', async () => {
    const user = userEvent.setup();
    vi.mocked(api.authStatus).mockResolvedValueOnce(signedInAs(MY_CHANNEL_ID));
    vi.mocked(api.listChannels).mockResolvedValue([MINE, THEIRS]);
    vi.mocked(api.listLibrary).mockResolvedValue([libraryRecord(1, { title: '받은 영상', channelId: MY_CHANNEL_ID })]);
    render(App);
    const named = () => {
      for (const role of ['button', 'tab', 'radio', 'searchbox', 'combobox'] as const) for (const el of screen.queryAllByRole(role)) expect(nameOf(el) || el.closest('label')?.textContent || document.querySelector(`label[for="${el.id}"]`)?.textContent, el.outerHTML).toBeTruthy();
    };
    await screen.findAllByText('영상 2');
    named();
    for (const key of ['kind.clip', 'kind.live'] as const) {
      await user.click(screen.getByRole('tab', { name: t(key) }));
      expect(screen.getByRole('tabpanel')).toHaveAccessibleName(t(key));
      named();
    }
    await user.click(screen.getByRole('button', { name: t('files.title') }));
    await screen.findByRole('heading', { name: t('files.title'), level: 1 });
    await screen.findByText('받은 영상', { selector: '.title' });
    named();
  });

  it('뷰가 바뀌면 포커스가 body로 떨어지지 않는다: 설정은 왼쪽 목록에서 고른 묶음(DC-07 ②, ADR-0814), 돌아온 홈은 [설정]', async () => {
    const user = userEvent.setup();
    render(App);
    await user.click(await screen.findByRole('button', { name: '설정' }));
    const settingsTab = () => document.querySelector('[data-settings-root] [role="tab"][aria-selected="true"]');
    await waitFor(() => expect(settingsTab()).toHaveFocus());
    // [⚙]은 설정 화면에도 남아 현재 쪽임을 알린다
    expect(screen.getByRole('button', { name: '설정' })).toHaveAttribute('aria-current', 'page');
    await user.click(screen.getByRole('button', { name: '뒤로' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '설정' })).toHaveFocus());
    // Esc로 돌아와도
    await user.click(screen.getByRole('button', { name: '설정' }));
    await waitFor(() => expect(settingsTab()).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: '설정' })).toHaveFocus());
  });

  it('[목록에서 보기] 요청은 한 번만 쓰이고, D2는 뷰를 떠나면 닫힌다', async () => {
    const user = userEvent.setup();
    render(App);
    await screen.findByRole('button', { name: /^다운로드 \d+, / });
    jobs.reveal(2);
    await waitFor(() => expect(screen.getByRole('article', { name: jobRowName('영상 2') })).toHaveFocus());
    await user.click(screen.getByRole('button', { name: '설정' }));
    await user.click(await screen.findByRole('button', { name: '뒤로' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '설정' })).toHaveFocus());

    jobs.confirm = { id: 2, title: '영상 2', bytes: 600 * 1024 * 1024, running: false, live: false, size: '600MB' };
    expect(await screen.findByRole('alertdialog', { name: t('dialog.cancel.title', { title: '영상 2' }) })).toBeInTheDocument();
    ui.goSettings();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    ui.goHome();
    await screen.findByRole('button', { name: /^다운로드 \d+, / });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('상태는 색만으로 말하지 않는다: 멈춤·완료 항목에 상태 문구가 글자로 있다', async () => {
    render(App);
    await openJobs();
    // 아이콘·막대 구성은 작업 행 테스트(jobs.test.ts, patterns.md §3.2 표)가 소유한다. 여기서는 글자가 있음을 본다
    const paused = await screen.findByRole('article', { name: jobRowName('영상 2') });
    expect(within(paused).getByText(t('job.status.paused'), { exact: false })).toBeInTheDocument();
    const done = screen.getByRole('article', { name: jobRowName('영상 3') });
    expect(within(done).getByText(t('job.status.completed'), { exact: false })).toBeInTheDocument();
    // 재시작 직후 배너(B1)는 열의 첫 요소
    expect(screen.getByText(t('banner.resumable', { n: 1 }))).toBeInTheDocument();
  });

  it('로그인 화면에도 main 랜드마크가 있고 모든 버튼에 이름이 있다', async () => {
    vi.mocked(api.authStatus).mockResolvedValueOnce({ ...disabled, state: 'signedOut' } as never);
    render(App);
    await screen.findByRole('heading', { name: t('auth.signedOut.title') });
    expect(screen.getByRole('main')).toBeInTheDocument();
    for (const el of screen.getAllByRole('button')) expect(nameOf(el), el.outerHTML).not.toBe('');
  });

  // f5 AC-F5-11(DC-F5.7): 묻기 스위치의 aria-describedby가 가리키는 요소가 있고 그 글이 도움말(C-f5-2)이다.
  // 설정 화면의 aria-describedby 대상도 모두 있다(빈 id를 가리키지 않는다)
  it('설정의 aria-describedby 대상이 모두 있고, 묻기 스위치는 도움말을 가리킨다', async () => {
    const user = userEvent.setup();
    render(App);
    await user.click(await screen.findByRole('button', { name: t('header.settings') }));
    const sw = await screen.findByRole('switch', { name: t('settings.askFolder') });
    const ids = (sw.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.map((id) => document.getElementById(id)?.textContent?.trim()).join(' ')).toBe(t('settings.askFolder.help'));
    for (const el of document.querySelectorAll('[data-settings-root] [aria-describedby]')) {
      for (const id of (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)) {
        expect(document.getElementById(id), `${el.outerHTML.slice(0, 120)} → #${id}`).not.toBeNull();
      }
    }
  });

  // f4 AC-F4-06(DC-F4.6): 알림 절 두 스위치의 aria-describedby 대상이 있고, 둘 다 같은 도움말 한 줄(C-f4-5)을 가리킨다
  it('알림 스위치 둘의 aria-describedby 대상이 있고 같은 도움말 줄이다', async () => {
    const user = userEvent.setup();
    render(App);
    await user.click(await screen.findByRole('button', { name: t('header.settings') }));
    const pair = [
      await screen.findByRole('switch', { name: t('settings.notifyCompleted') }),
      screen.getByRole('switch', { name: t('settings.notifyProblems') }),
    ];
    const ids = pair.map((sw) => (sw.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean));
    expect(ids[0]).toHaveLength(1);
    expect(ids[1]).toEqual(ids[0]);
    const target = document.getElementById(ids[0][0]);
    expect(target).not.toBeNull();
    expect(target?.textContent?.trim()).toBe(t('settings.notifications.help'));
  });
});
