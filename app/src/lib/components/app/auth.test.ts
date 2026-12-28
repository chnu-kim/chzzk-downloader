import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthStatusDto, ChannelRefDto, SettingsDto } from '../../bindings';
import { t } from '../../copy/ko';
import { channelRow } from '../../auth';
import { whenText } from '../../when';
import { AUTH_CHECK_TIMEOUT_MS, COPIED_LABEL_MS, LOADER_DELAY_MS, SPINNER_STOP_MS, TOAST_MS } from '../../timing';
import { job } from '../../../test/jobFixtures';

class FakeChannel {
  onmessage: (e: unknown) => void = () => {};
}

const EMPTY = { channelId: null, channelName: null, reason: null, pending: null, offline: null, verifiedAt: null, canReconnect: false, isAdmin: false, delegatedChannels: [] as ChannelRefDto[], delegationsCheckedAt: null } as const;
const authDto = (over: Partial<AuthStatusDto> & Pick<AuthStatusDto, 'state'>): AuthStatusDto => ({ ...EMPTY, ...over });

const settingsDto: SettingsDto = {
  downloadFolder: null,
  effectiveDownloadFolder: '/Movies',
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

const info = (legacy: boolean) => ({
  version: '0.1.0',
  coreVersion: '0.1.0',
  configDir: '/c',
  dataDir: '/d',
  logDir: '/l',
  defaultDownloadFolder: '/Movies',
  features: { auth: true, crashReport: true },
  platform: 'windows',
  osVersion: '10.0.26100',
  arch: 'x86_64',
  webviewVersion: '131.0.2903.70',
  textScale: 'default',
  theme: 'system',
  legacyCandidate: legacy ? { dir: '/old', recentCount: 2, hasCookies: false, cookiesOff: false } : null,
  crashReportAuto: false,
  crashNotice: null,
  autoResumeSettling: false,
});

vi.mock('../../api', () => ({
  Channel: FakeChannel,
  authStatus: vi.fn(),
  onAuthChanged: vi.fn(),
  authLogin: vi.fn(),
  authReopen: vi.fn(),
  authCopyLoginUrl: vi.fn(),
  authCancel: vi.fn(),
  authRetry: vi.fn(),
  authLogout: vi.fn(),
  getSettings: vi.fn(),
  appInfo: vi.fn(),
  subscribeJobs: vi.fn(),
  clipboardLink: vi.fn(),
  onWindowFocus: vi.fn(async () => () => {}),
  setLocalOffset: vi.fn(async () => null),
  onMenuSettings: vi.fn(async () => () => {}),
  onMenuAbout: vi.fn(async () => () => {}),
  onKeepAwake: vi.fn(async () => () => {}),
  // 모두 마친 뒤 동작(F6-M4): 상태를 읽지 못하면 Select를 그리지 않는다
  afterActionState: vi.fn(async () => { throw new Error('없음'); }),
  onAfterAction: vi.fn(async () => () => {}),
  onAutoResumeSettled: vi.fn(async () => () => {}),
  onCompletionBatch: vi.fn(async () => () => {}),
  openWebPage: vi.fn(),
  editorsList: vi.fn(async () => ({})),
  onCloseRequested: vi.fn(),
  importLegacy: vi.fn(),
  updateCheck: vi.fn(),
  updateAvailable: vi.fn(),
  updateInstall: vi.fn(),
  onUpdateAvailable: vi.fn(),
  onUpdateProgress: vi.fn(),
}));

const api = await import('../../api');
const { default: App } = await import('../../../App.svelte');
const { default: AccountSlot } = await import('./AccountSlot.svelte');
const { default: UpdateBanner } = await import('./UpdateBanner.svelte');
const { auth, AUTH_UNKNOWN_ERROR } = await import('../../stores/auth.svelte');
const { jobs } = await import('../../stores/jobs.svelte');
const { ui } = await import('../../stores/ui.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { update } = await import('../../stores/update.svelte');

let emit: (s: AuthStatusDto) => void = () => {};
let jobList = [] as ReturnType<typeof job>[];
let legacy = false;

function start(status: AuthStatusDto | Promise<AuthStatusDto>) {
  vi.mocked(api.authStatus).mockImplementation(() => Promise.resolve(status));
}

beforeEach(() => {
  auth.reset();
  ui.goHome();
  toasts.clear();
  legacy = false;
  jobList = [];
  emit = () => {};
  for (const f of [
    api.authStatus, api.onAuthChanged, api.authLogin, api.authReopen, api.authCopyLoginUrl, api.authCancel,
    api.authRetry, api.authLogout, api.getSettings, api.appInfo, api.subscribeJobs, api.clipboardLink,
    api.onCloseRequested, api.importLegacy, api.updateCheck, api.updateAvailable, api.updateInstall,
    api.onUpdateAvailable, api.onUpdateProgress,
  ]) {
    vi.mocked(f).mockReset();
  }
  vi.mocked(api.onAuthChanged).mockImplementation(async (cb) => {
    emit = cb;
    return () => {};
  });
  vi.mocked(api.getSettings).mockResolvedValue(settingsDto);
  vi.mocked(api.appInfo).mockImplementation(async () => info(legacy) as never);
  vi.mocked(api.subscribeJobs).mockImplementation(async () => jobList);
  vi.mocked(api.clipboardLink).mockResolvedValue(null);
  vi.mocked(api.onCloseRequested).mockResolvedValue(() => {});
  update.reset();
  vi.mocked(api.onUpdateAvailable).mockResolvedValue(() => {});
  vi.mocked(api.onUpdateProgress).mockResolvedValue(() => {});
  vi.mocked(api.updateAvailable).mockResolvedValue(null);
  vi.mocked(api.authReopen).mockResolvedValue(true);
  vi.mocked(api.authCopyLoginUrl).mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  jobs.state = { ...jobs.state };
});

describe('AuthStore.start', () => {
  it('먼저 이벤트를 듣고 그다음 상태를 묻는다', async () => {
    start(authDto({ state: 'signedOut' }));
    await auth.start();
    const order = [
      vi.mocked(api.onAuthChanged).mock.invocationCallOrder[0],
      vi.mocked(api.authStatus).mock.invocationCallOrder[0],
    ];
    expect(order[0]).toBeLessThan(order[1]);
    expect(auth.status?.state).toBe('signedOut');
  });

  it('이벤트가 응답보다 먼저 오면 응답은 버린다', async () => {
    let resolve: (s: AuthStatusDto) => void = () => {};
    start(new Promise<AuthStatusDto>((r) => (resolve = r)));
    const p = auth.start();
    await waitFor(() => expect(api.authStatus).toHaveBeenCalled());
    emit(authDto({ state: 'signedIn', channelName: '새 채널' }));
    resolve(authDto({ state: 'signedOut' }));
    await p;
    expect(auth.status?.state).toBe('signedIn');
  });

  it('상태를 묻다 실패하면 닫힌 채로 오류 상태를 둔다', async () => {
    vi.mocked(api.authStatus).mockRejectedValue(new Error('x'));
    await auth.start();
    expect(auth.status).toEqual(AUTH_UNKNOWN_ERROR);
    expect(auth.locked).toBe(true);
  });

  it('이벤트를 듣지 못해도 상태는 묻는다', async () => {
    vi.mocked(api.onAuthChanged).mockRejectedValue(new Error('x'));
    start(authDto({ state: 'disabled' }));
    await auth.start();
    expect(auth.unlocked).toBe(true);
  });
});

describe('AuthGate 화면', () => {
  it('잠긴 동안 로그인 화면만 그리고 게이트 뒤 command를 부르지 않는다', async () => {
    legacy = true;
    jobList = [job(1, { status: 'interrupted' })];
    start(authDto({ state: 'signedOut' }));
    render(App);
    await screen.findByRole('heading', { name: '로그인이 필요해요' });
    expect(screen.getByRole('button', { name: '치지직으로 로그인' })).toBeInTheDocument();
    expect(screen.queryByLabelText('치지직 영상 주소')).toBeNull();
    expect(screen.queryByRole('button', { name: '설정' })).toBeNull();
    expect(screen.queryByRole('button', { name: '모두 이어받기' })).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.getSettings).not.toHaveBeenCalled();
    expect(api.clipboardLink).not.toHaveBeenCalled();
    expect(api.authLogin).not.toHaveBeenCalled();
  });

  it('처음 로그인 화면은 네 요소(auth.intro·notice.short·auth.consent·auth.privacy)와 전폭 주 버튼을 그리고, 처리방침은 브라우저로 연다', async () => {
    const user = userEvent.setup();
    start(authDto({ state: 'signedOut' }));
    vi.mocked(api.openWebPage).mockResolvedValue(undefined as never);
    render(App);
    const title = await screen.findByRole('heading', { name: t('auth.signedOut.title') });
    const panel = title.closest('section') as HTMLElement;
    expect(within(panel).getByText(t('auth.intro'))).toBeInTheDocument();
    expect(within(panel).getByText(t('notice.short'))).toBeInTheDocument();
    expect(within(panel).getByText(t('auth.consent'))).toBeInTheDocument();
    const login = within(panel).getByRole('button', { name: t('auth.login') });
    expect(login).toHaveClass('btn-primary');
    // 창에 채움은 하나: 처리방침은 웹 페이지라 링크 요소(DC-15)다. 단추가 아니다
    const privacy = within(panel).getByRole('link', { name: t('auth.privacy') });
    expect(privacy).toHaveClass('text-link');
    expect(within(panel).queryByRole('button', { name: t('auth.privacy') })).toBeNull();
    expect(panel.querySelectorAll('.btn-primary')).toHaveLength(1);
    // 로그인 화면에는 툴바에 앱 이름뿐(계정·설정 없음)이고 배너 자리도 없다
    expect(screen.queryByRole('button', { name: t('header.settings') })).toBeNull();
    expect(screen.getByRole('main').querySelector('.notice-banner')).toBeNull();
    await user.click(privacy);
    expect(api.openWebPage).toHaveBeenCalledExactlyOnceWith('privacy');
    expect(api.authLogin).not.toHaveBeenCalled();
  });

  it('다른 로그인 화면(거부 등)에는 처음 로그인용 고지·동의·처리방침이 붙지 않는다', async () => {
    start(authDto({ state: 'denied', channelName: '테스트 채널' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.denied.title') });
    expect(screen.queryByText(t('notice.short'))).toBeNull();
    expect(screen.queryByText(t('auth.consent'))).toBeNull();
    expect(screen.queryByRole('link', { name: t('auth.privacy') })).toBeNull();
  });

  it('첫 상태 전에는 아무 화면도 없다', async () => {
    start(new Promise<AuthStatusDto>(() => {}));
    render(App);
    await waitFor(() => expect(api.authStatus).toHaveBeenCalled());
    // 열(.col)은 App이 소유하지만 안에는 아무 화면도 배너도 없다
    expect(screen.getByRole('main').querySelector('.col')?.children).toHaveLength(0);
    expect(screen.queryByLabelText('치지직 영상 주소')).toBeNull();
  });

  it('disabled면 홈이 뜨고 설정을 한 번 읽는다', async () => {
    start(authDto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText('치지직 영상 주소');
    expect(api.getSettings).toHaveBeenCalledTimes(1);
  });

  it('로그인하면 홈과 설정이 열리고, 다시 만료되면 로그인 화면과 홈으로 돌아간다', async () => {
    start(authDto({ state: 'signedOut' }));
    render(App);
    await screen.findByRole('heading', { name: '로그인이 필요해요' });
    emit(authDto({ state: 'signedIn', channelName: '테스트 채널' }));
    await screen.findByLabelText('치지직 영상 주소');
    await waitFor(() => expect(api.getSettings).toHaveBeenCalledTimes(1));
    ui.goSettings();
    emit(authDto({ state: 'expired', reason: 'sessionExpired' }));
    await screen.findByRole('heading', { name: '로그인이 만료됐어요' });
    expect(ui.view).toBe('home');
    emit(authDto({ state: 'signedIn', channelName: '테스트 채널' }));
    await waitFor(() => expect(api.getSettings).toHaveBeenCalledTimes(2));
  });

  it('잠긴 동안 설정·붙여넣기 단축키가 듣지 않는다', async () => {
    start(authDto({ state: 'signedOut' }));
    render(App);
    await screen.findByRole('heading', { name: '로그인이 필요해요' });
    const mac = /Mac/.test(navigator.platform);
    await fireEvent.keyDown(window, { key: ',', metaKey: mac, ctrlKey: !mac });
    expect(ui.view).toBe('home');
    expect(screen.queryByRole('heading', { name: '설정' })).toBeNull();
    // 입력칸 밖 붙여넣기와 Mod+L도 잠긴 동안은 아무것도 하지 않는다
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    paste.clipboardData = { getData: () => 'https://chzzk.naver.com/video/1' };
    document.body.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(false);
    const modL = await fireEvent.keyDown(window, { key: 'l', metaKey: mac, ctrlKey: !mac });
    expect(modL).toBe(true);
    await Promise.resolve();
    expect(screen.queryByLabelText('치지직 영상 주소')).toBeNull();
    expect(api.clipboardLink).not.toHaveBeenCalled();
  });

  it('로그인을 시작하면 pending이 되고 제목으로 포커스가 간다', async () => {
    const user = userEvent.setup();
    start(authDto({ state: 'signedOut' }));
    vi.mocked(api.authLogin).mockResolvedValue(
      authDto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }),
    );
    render(App);
    await user.click(await screen.findByRole('button', { name: '치지직으로 로그인' }));
    const h = await screen.findByRole('heading', { name: '브라우저에서 로그인해 주세요' });
    await waitFor(() => expect(h).toHaveFocus());
  });

  // DC-14 14.1: [로그인 주소 복사]는 동작이라 secondary(밑줄 글자형 단추 btn-inline은 없앴다, T15.1)
  it('pending의 [로그인 주소 복사]는 secondary 단추다(유령·밑줄 글자형이 아니다)', async () => {
    start(authDto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }));
    render(App);
    const copy = await screen.findByRole('button', { name: t('auth.copyLoginUrl') });
    expect(copy).toHaveClass('btn', 'btn-sm');
    expect(copy).not.toHaveClass('btn-ghost');
    expect(copy).not.toHaveClass('btn-primary');
  });

  it('로그인이 끝나 잠금이 풀리면 포커스가 body에 남지 않고 홈 입력줄로 간다', async () => {
    start(authDto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }));
    render(App);
    const cancel = await screen.findByRole('button', { name: '취소' });
    cancel.focus();
    expect(cancel).toHaveFocus();
    emit(authDto({ state: 'signedIn', channelName: '테스트 채널' }));
    const input = await screen.findByLabelText('치지직 영상 주소');
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('처음부터 열려 있으면(잠긴 적 없음) 앱 시작의 홈 진입이라 주소 칸에 포커스를 둔다(DC-07 ①, T07.3)', async () => {
    start(authDto({ state: 'disabled' }));
    render(App);
    const input = await screen.findByLabelText('치지직 영상 주소');
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('코드 없는 pending이면 버튼 없는 화면 대신 [다시 로그인]을 보인다', async () => {
    const user = userEvent.setup();
    start(authDto({ state: 'pending' }));
    vi.mocked(api.authLogin).mockResolvedValue(authDto({ state: 'checking' }));
    render(App);
    await user.click(await screen.findByRole('button', { name: '다시 로그인' }));
    expect(api.authLogin).toHaveBeenCalledTimes(1);
  });

  it('checking 화면은 안내·[다시 로그인]을 처음부터 보이고 스피너는 지연 뒤에 보이며 로그인을 시작할 수 있다', async () => {
    const user = userEvent.setup();
    start(authDto({ state: 'checking' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.checking') });
    expect(screen.getByText(t('auth.checking.body', { secs: AUTH_CHECK_TIMEOUT_MS / 1000 }))).toBeInTheDocument();
    // 300ms 안에 끝나면 한 번도 보이지 않는다(깜박임 방지, useDelayedLoading)
    expect(document.querySelector('.spinner')).toBeNull();
    await waitFor(() => expect(document.querySelector('.spinner')).not.toBeNull(), { timeout: LOADER_DELAY_MS + 2000 });
    vi.mocked(api.authLogin).mockResolvedValue(authDto({ state: 'checking' }));
    await user.click(screen.getByRole('button', { name: '다시 로그인' }));
    expect(api.authLogin).toHaveBeenCalledTimes(1);
  });

  it('[다시 연결] 응답을 기다리는 동안 Checking이 와도 [다시 로그인]은 눌리고 로그인이 시작된다', async () => {
    const user = userEvent.setup();
    const grace = authDto({ state: 'expired', reason: 'graceExpired' });
    start(grace);
    vi.mocked(api.authRetry).mockImplementation(() => new Promise(() => {}));
    vi.mocked(api.authLogin).mockResolvedValue(
      authDto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }),
    );
    render(App);
    await user.click(await screen.findByRole('button', { name: '다시 연결' }));
    emit(authDto({ state: 'checking' }));
    await screen.findByRole('heading', { name: t('auth.checking') });
    const relogin = screen.getByRole('button', { name: '다시 로그인' });
    expect(relogin).toBeEnabled();
    await user.click(relogin);
    expect(api.authLogin).toHaveBeenCalledTimes(1);
    await screen.findByRole('heading', { name: '브라우저에서 로그인해 주세요' });
  });

  it('[다시 연결] 응답이 이벤트보다 먼저 와도 늦게 온 Checking·만료 이벤트 뒤에 안내가 남는다', async () => {
    const user = userEvent.setup();
    const grace = authDto({ state: 'expired', reason: 'graceExpired' });
    start(grace);
    vi.mocked(api.authRetry).mockResolvedValue(grace);
    render(App);
    await user.click(await screen.findByRole('button', { name: '다시 연결' }));
    expect(await screen.findByText(/아직 연결되지 않았어요/)).toBeInTheDocument();
    emit(authDto({ state: 'checking' }));
    await waitFor(() => expect(screen.queryByText(/아직 연결되지 않았어요/)).toBeNull());
    emit(grace);
    expect(await screen.findByText(/아직 연결되지 않았어요/)).toBeInTheDocument();
  });

  it('유예 만료: [다시 연결]이 같은 상태면 안내를 보이고, 상태가 바뀌면 사라진다', async () => {
    const user = userEvent.setup();
    const grace = authDto({ state: 'expired', reason: 'graceExpired' });
    start(grace);
    vi.mocked(api.authRetry).mockResolvedValue(grace);
    render(App);
    await user.click(await screen.findByRole('button', { name: '다시 연결' }));
    expect(await screen.findByText(/아직 연결되지 않았어요/)).toBeInTheDocument();
    emit(authDto({ state: 'signedIn', channelName: '테스트 채널' }));
    await waitFor(() => expect(screen.queryByText(/아직 연결되지 않았어요/)).toBeNull());
  });

  it('거부 화면: 채널 이름, 주 버튼 [다시 시도], 안내 문장 밖 secondary [다른 계정으로 로그인]', async () => {
    const user = userEvent.setup();
    start(authDto({ state: 'denied', channelName: '테스트 채널' }));
    vi.mocked(api.authLogin).mockResolvedValue(authDto({ state: 'denied', channelName: '테스트 채널' }));
    render(App);
    await screen.findByRole('heading', { name: '사용 허가가 없는 채널이에요' });
    expect(screen.getByText(channelRow('테스트 채널') ?? '')).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: '다시 시도' });
    expect(retry).toHaveClass('btn-primary');
    const other = screen.getByRole('button', { name: '다른 계정으로 로그인' });
    // 로그인은 동작이라 링크가 아니라 secondary 단추다(DC-14 14.1·DF-52)
    expect(other).toHaveClass('btn', 'btn-sm');
    expect(other).not.toHaveClass('btn-ghost');
    // 안내는 완결 문장이고 단추는 문장 밖에 따로 있다(버튼 글자가 문장의 일부가 되지 않는다)
    expect(screen.getByText(t('auth.otherAccount.help'))).toBeInTheDocument();
    expect(other.closest('p')).toBeNull();
    // 둘 다 같은 로그인을 시작한다
    await user.click(retry);
    await user.click(other);
    expect(api.authLogin).toHaveBeenCalledTimes(2);
  });

  it('R84-1·R84-1a·③: 차단 화면 = 조건 문장 → 채운 [다른 계정으로 로그인](aria-describedby = 조건 문장), [다시 시도]·링크형 줄 없음', async () => {
    const user = userEvent.setup();
    start(authDto({ state: 'denied', reason: 'blocked', channelName: '테스트 채널' }));
    vi.mocked(api.authLogin).mockResolvedValue(authDto({ state: 'denied', reason: 'blocked', channelName: '테스트 채널' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.blocked.title') });
    const other = screen.getAllByRole('button', { name: t('auth.otherAccount') });
    expect(other).toHaveLength(1);
    expect(other[0]).toHaveClass('btn-primary');
    expect(screen.queryByRole('button', { name: t('action.retry') })).toBeNull();
    const cond = screen.getByText(t('auth.otherAccount.help'));
    expect(cond.id).not.toBe('');
    expect(other[0].getAttribute('aria-describedby')).toBe(cond.id);
    // 순서: 제목 → 본문 → 채널 행 → 조건 문장 → 단추 묶음(마지막)
    const panel = document.querySelector('.login .panel') as HTMLElement;
    const kids = [...panel.children];
    const idx = (el: Element) => kids.findIndex((k) => k === el || k.contains(el));
    const order = [screen.getByRole('heading', { name: t('auth.blocked.title') }), screen.getByText(t('auth.blocked.body')), screen.getByText(channelRow('테스트 채널')!), cond, other[0]].map(idx);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size).toBe(order.length);
    expect(idx(other[0])).toBe(kids.length - 1);
    expect(cond.nextElementSibling).toBe(other[0].closest('.buttons'));
    await user.click(other[0]);
    expect(api.authLogin).toHaveBeenCalledTimes(1);
  });

  // T27.2·T27.4(DC-27, DC-84 ③): 거부 네 화면에 대화형 요소가 있고, L2 도움말 링크가 네 화면 모두 같은 상대 순서
  // (제목 → 본문 → 채널 행 → 힌트 → 도움말 링크 → [차단: 조건 문장] → 단추 묶음 → [다른 계정 줄])에 있으며 누르면 웹 도움말 login-denied를 연다
  it.each([
    ['허가 없음', null],
    ['차단', 'blocked'],
    ['허가 취소', 'removedFromAllowlist'],
    ['하루 상한', 'dailyLimit'],
  ] as const)('T27.2 거부 화면(%s): 대화형 요소 ≥ 1, 도움말 링크 자리·동작', async (_name, reason) => {
    const user = userEvent.setup();
    vi.mocked(api.openWebPage).mockResolvedValue(undefined);
    start(authDto({ state: 'denied', reason, channelName: '테스트 채널' }));
    render(App);
    const panel = await waitFor(() => {
      const p = document.querySelector<HTMLElement>('.login .panel');
      expect(p?.querySelector('[data-login-part="buttons"]')).toBeTruthy();
      return p!;
    });
    const interactive = panel.querySelectorAll('button, [role="link"], a[href]');
    expect(interactive.length).toBeGreaterThanOrEqual(1);
    const link = within(panel).getByRole('link', { name: t('help.link.label', { topic: t('help.loginDenied.title') }) });
    expect(link.closest('[data-login-part="help"]')).not.toBeNull();
    // 상대 순서: 문서 순서대로 놓인 부분 이름이 정해진 순서의 부분열이다
    const ORDER = ['title', 'body', 'channel', 'hint', 'help', 'condition', 'buttons', 'other'];
    const parts = [...panel.querySelectorAll('[data-login-part]')].map((e) => e.getAttribute('data-login-part')!);
    expect(parts.map((p) => ORDER.indexOf(p))).toEqual(parts.map((p) => ORDER.indexOf(p)).sort((a, b) => a - b));
    expect(parts.slice(0, 2)).toEqual(['title', 'body']);
    expect(parts).toContain('help');
    // 도움말 링크 바로 뒤는 차단이면 조건 문장, 나머지는 단추 묶음
    expect(parts[parts.indexOf('help') + 1]).toBe(reason === 'blocked' ? 'condition' : 'buttons');
    await user.click(link);
    expect(api.openWebPage).toHaveBeenCalledWith('help', 'login-denied');
  });

  it('T27.2: 거부가 아닌 결과 화면(만료·오류)에는 도움말 링크가 없다', async () => {
    start(authDto({ state: 'error', reason: 'network' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.network.title') });
    expect(document.querySelector('[data-login-part="help"]')).toBeNull();
    expect(screen.queryByRole('link', { name: /도움말 보기/ })).toBeNull();
  });

  it('R84-6·C-84-4: 두 동작이 함께면 [다시 연결] 도움말 줄이 단추 묶음 뒤 첫 비-Notice 형제, 한쪽만이면 없다', async () => {
    start(authDto({ state: 'expired', reason: 'sessionExpired', canReconnect: true }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.sessionExpired.title') });
    const help = screen.getByText(t('auth.reconnect.help'));
    const buttons = screen.getByRole('button', { name: t('auth.reconnect') }).closest('.buttons')!;
    let next = buttons.nextElementSibling;
    while (next && next.classList.contains('notice')) next = next.nextElementSibling;
    expect(next).toBe(help);
    // 60일 만료는 본문 없음(제목 + 단추)
    expect(document.querySelector('.login .panel p.body')).toBeNull();
    emit(authDto({ state: 'expired', reason: 'sessionExpired' }));
    await waitFor(() => expect(screen.queryByText(t('auth.reconnect.help'))).toBeNull());
  });

  it('DC-82 T82.1: 문제 화면은 ⊗·본문 alert 하나(tabindex 없음, 포커스는 제목), 문제 아닌 만료(10분·유예 끝·60일)는 ⊗·alert 0', async () => {
    const cases: [AuthStatusDto, boolean][] = [
      [authDto({ state: 'denied', channelName: '테스트 채널' }), true],
      [authDto({ state: 'error', reason: 'network' }), true],
      [authDto({ state: 'expired', reason: 'revoked' }), true],
      [authDto({ state: 'expired', reason: 'loginTimeout' }), false],
      [authDto({ state: 'expired', reason: 'graceExpired' }), false],
      [authDto({ state: 'expired', reason: 'sessionExpired' }), false],
    ];
    start(authDto({ state: 'signedOut' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.signedOut.title') });
    for (const [status, problem] of cases) {
      emit(status);
      const h = await screen.findByRole('heading', { level: 2 });
      await waitFor(() => expect(document.activeElement?.closest('.login')).not.toBeNull());
      const before = document.activeElement;
      const alerts = document.querySelectorAll('.login .panel [role="alert"]');
      expect(alerts.length, `${status.state}:${status.reason}`).toBe(problem ? 1 : 0);
      expect(h.querySelector('.alert svg') !== null, `${status.state}:${status.reason}`).toBe(problem);
      for (const a of alerts) expect(a.hasAttribute('tabindex')).toBe(false);
      // 알림은 포커스를 옮기지 않는다
      await new Promise((r) => setTimeout(r, 30));
      expect(document.activeElement).toBe(before);
      emit(authDto({ state: 'signedOut' }));
      await screen.findByRole('heading', { name: t('auth.signedOut.title') });
    }
  });

  it('DC-84 ⑨: DTO에 cancelled가 와도 첫 화면(signedOut과 같은 고지·동의·처리방침)이다', async () => {
    start(authDto({ state: 'cancelled' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.signedOut.title') });
    expect(screen.getByText(t('auth.consent'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('auth.login') })).toBeInTheDocument();
    expect(screen.queryByText('로그인을 취소했어요')).toBeNull();
  });

  describe('[다시 연결] 실패: 패널 안 결과 줄(DC-84 ⑦⑧)', () => {
    const grace = authDto({ state: 'expired', reason: 'graceExpired' });
    const result = () => document.querySelector<HTMLElement>('[data-login-result="reconnect"]');

    it('T84.6: 토스트 0, 단추 묶음 바로 다음 warning Notice(role=status, 시도 시각), 같은 분 두 번째 실패에도 status 영역이 바뀐다', async () => {
      const user = userEvent.setup();
      start(grace);
      vi.mocked(api.authRetry).mockResolvedValue(grace);
      const pushes = vi.spyOn(toasts, 'push');
      render(App);
      const btn = await screen.findByRole('button', { name: t('auth.reconnect') });
      await user.click(btn);
      await waitFor(() => expect(result()?.textContent).toMatch(/아직 연결되지 않았어요/));
      const n = result()!;
      expect(n).toHaveClass('notice', 'notice-inline', 'tone-warning');
      expect(n.previousElementSibling).toBe(btn.closest('.buttons'));
      const status = n.querySelector('[role="status"]')!;
      expect(status.textContent?.trim()).toMatch(/^(오전|오후) \d{1,2}:\d\d에 다시 연결했지만/);
      // 두 번째 실패(같은 분): 결과 줄 영역이 비워졌다가 다시 채워진다(mutation ≥ 1)
      const seen: string[] = [];
      const mo = new MutationObserver(() => seen.push(status.textContent?.trim() ?? ''));
      mo.observe(status, { childList: true, subtree: true, characterData: true });
      await user.click(screen.getByRole('button', { name: t('auth.reconnect') }));
      await waitFor(() => expect(seen.length).toBeGreaterThanOrEqual(1));
      await waitFor(() => expect(result()?.textContent).toMatch(/아직 연결되지 않았어요/));
      mo.disconnect();
      expect(seen).toContain('');
      const msgs = pushes.mock.calls.map((c) => c[0]);
      expect(msgs.filter((m) => /아직 연결되지 않았어요/.test(m))).toHaveLength(0);
      expect(msgs).not.toContain(t('toast.browserOpenFailed'));
      pushes.mockRestore();
    });

    it('저절로 사라지지 않고 상태가 바뀌면 걷힌다', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      start(grace);
      vi.mocked(api.authRetry).mockResolvedValue(grace);
      render(App);
      await user.click(await screen.findByRole('button', { name: t('auth.reconnect') }));
      await waitFor(() => expect(result()).not.toBeNull());
      await vi.advanceTimersByTimeAsync(TOAST_MS * 10);
      expect(result()).not.toBeNull();
      emit(authDto({ state: 'signedOut' }));
      await waitFor(() => expect(result()).toBeNull());
    });
  });

  it('받는 중·대기 중 작업이 있으면 계속 받는다는 안내, 없고 중단된 작업이 있으면 로그인 안내', async () => {
    // 예약 대기(5)는 세지 않는다: 로그인하지 않은 동안 예약 시각이 와도 시작하지 못한다(검증 v3 ux-2, 개정 30 ②)
    jobList = [job(1, { status: 'running' }), job(4, { status: 'queued' }), job(5, { status: 'queued', scheduledAt: 4_102_444_800 })];
    start(authDto({ state: 'signedOut' }));
    const { unmount } = render(App);
    await screen.findByText(t('auth.runningNote', { n: 2 }));
    unmount();
    jobList = [job(2, { status: 'interrupted' }), job(3, { status: 'interrupted' })];
    const second = render(App);
    await screen.findByText(t('banner.resumeNeedsLogin', { n: 2 }));
    second.unmount();
    // 끊긴 녹화는 이어서 다운로드하지 않으므로 세지 않는다(B1과 같은 집합, M20 리뷰 D3)
    jobList = [job(2, { status: 'interrupted' }), job(5, { status: 'interrupted', kind: 'live', playbackKind: 'live', partialBytes: 1000 })];
    const third = render(App);
    await screen.findByText(t('banner.resumeNeedsLogin', { n: 1 }));
    third.unmount();
    // 끊긴 녹화만 있으면 안내가 없다
    jobList = [job(5, { status: 'interrupted', kind: 'live', playbackKind: 'live', partialBytes: 1000 })];
    render(App);
    await screen.findByRole('button', { name: t('auth.login') });
    expect(screen.queryByText(/로그인하면 이어서 다운로드할 수 있는 영상이/)).toBeNull();
  });
});

describe('로그인 대기 화면', () => {
  it('남은 시간 줄이 없고(DC-83 83-2), 버튼이 command로 이어진다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(1_800_000_000_000));
    start(authDto({ state: 'pending', pending: { expiresAt: 1_800_000_600 } }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.pending.title') });
    // 남은 시간(m:ss)·'남은 시간' 글자가 어디에도 없다. 1초가 지나도 같다
    expect(document.body.textContent).not.toMatch(/남은 시간|\d+:\d\d/);
    await vi.advanceTimersByTimeAsync(1100);
    expect(document.body.textContent).not.toMatch(/남은 시간|\d+:\d\d/);

    await fireEvent.click(screen.getByRole('button', { name: '브라우저 다시 열기' }));
    expect(api.authReopen).toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: '로그인 주소 복사' }));
    // 성공은 단추 라벨 전환(T16.2: 토스트 0), COPIED_LABEL_MS 뒤 되돌아온다
    await screen.findByRole('button', { name: t('action.copied') });
    expect(toasts.items).toEqual([]);
    await vi.advanceTimersByTimeAsync(COPIED_LABEL_MS + 50);
    await screen.findByRole('button', { name: '로그인 주소 복사' });
    vi.mocked(api.authCopyLoginUrl).mockResolvedValue(false);
    await fireEvent.click(screen.getByRole('button', { name: '로그인 주소 복사' }));
    await waitFor(() => expect(toasts.items.map((i) => i.message)).toContain(t('toast.copyFailed.loginUrl')));
    vi.mocked(api.authCancel).mockResolvedValue(authDto({ state: 'signedOut' }));
    await fireEvent.click(screen.getByRole('button', { name: '취소' }));
    await screen.findByRole('heading', { name: '로그인이 필요해요' });
  });

  it('T83.1: 제목 옆 회전 표시 하나(읽히는 글자 없음, 지연 없음), 진입 뒤 SPINNER_STOP_MS에 회전이 멈추고 호는 남는다. 새 대기면 다시 돈다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(1_800_000_000_000));
    start(authDto({ state: 'pending', pending: { expiresAt: 1_800_000_600 } }));
    render(App);
    const h = await screen.findByRole('heading', { name: t('auth.pending.title') });
    const head = h.closest('.head') as HTMLElement;
    const spinners = () => head.querySelectorAll('svg.spinner');
    expect(spinners()).toHaveLength(1);
    expect(document.querySelectorAll('.login svg.spinner')).toHaveLength(1);
    const sp = spinners()[0];
    expect(sp.getAttribute('aria-hidden')).toBe('true');
    expect(sp.textContent).toBe('');
    expect(sp).not.toHaveClass('spinner-still');
    await vi.advanceTimersByTimeAsync(SPINNER_STOP_MS - 100);
    expect(spinners()[0]).not.toHaveClass('spinner-still');
    await vi.advanceTimersByTimeAsync(200);
    // 회전만 멈추고(.spinner-still = animation: none) 3/4 호 svg는 그대로 있다
    expect(spinners()).toHaveLength(1);
    expect(spinners()[0]).toHaveClass('spinner-still');
    expect(spinners()[0].querySelector('path')).not.toBeNull();
    // 새 대기(기한이 바뀜): 다시 돈다
    emit(authDto({ state: 'pending', pending: { expiresAt: 1_800_001_200 } }));
    await waitFor(() => expect(spinners()[0]).not.toHaveClass('spinner-still'));
    await vi.advanceTimersByTimeAsync(SPINNER_STOP_MS + 100);
    expect(spinners()[0]).toHaveClass('spinner-still');
  });

  it('T83.2: 대기·stuck에 다른 계정 안내가 없고 .help는 2개 이하, stuck 경계(남은 510초)는 그대로', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(1_800_000_000_000));
    start(authDto({ state: 'pending', pending: { expiresAt: 1_800_000_511 } }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.pending.title') });
    const check = () => {
      expect(screen.queryByText(t('auth.otherAccount.help'))).toBeNull();
      expect(screen.queryByRole('button', { name: t('auth.otherAccount') })).toBeNull();
      expect(document.querySelectorAll('.login .panel .help').length).toBeLessThanOrEqual(2);
    };
    check();
    expect(document.querySelector('[data-login-stuck]')).toBeNull();
    await vi.advanceTimersByTimeAsync(1100);
    await waitFor(() => expect(document.querySelector('[data-login-stuck]')).not.toBeNull());
    check();
  });

  it('T83.3: stuck = warning 인라인 Notice 하나(본문 + [다시 로그인] 동작), 순서 단추 묶음 → Notice → 브라우저 도움말, 글자색 --fg, Esc는 아무것도 하지 않는다', async () => {
    const user = userEvent.setup();
    start(authDto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 500 } }));
    render(App);
    await screen.findByText(t('auth.pending.stuck'));
    const notices = document.querySelectorAll('.login .notice.notice-inline.tone-warning');
    expect(notices).toHaveLength(1);
    const n = notices[0] as HTMLElement;
    expect(within(n).getByText(t('auth.pending.stuck'))).toBeInTheDocument();
    const relogin = within(n).getByRole('button', { name: t('auth.relogin') });
    // secondary(기본 .btn, 채움·유령 아님)
    expect(relogin).toHaveClass('btn');
    expect(relogin).not.toHaveClass('btn-primary');
    expect(relogin).not.toHaveClass('btn-ghost');
    // 채움은 [브라우저 다시 열기] 하나
    expect(document.querySelectorAll('.login .panel .btn-primary')).toHaveLength(1);
    const panel = document.querySelector('.login .panel') as HTMLElement;
    const kids = [...panel.children];
    const buttons = kids.findIndex((k) => k.classList.contains('buttons'));
    const at = kids.indexOf(n);
    const help = kids.findIndex((k) => k.textContent?.includes(t('auth.browserHelp')));
    expect(buttons).toBeGreaterThanOrEqual(0);
    expect(at).toBe(buttons + 1);
    expect(help).toBeGreaterThan(at);
    // 회색 도움말(.help = --fg-muted)이 아니라 Notice(.notice = --fg). 계산 색은 e2e(login.spec)가 실측한다
    expect(n.classList.contains('help')).toBe(false);
    expect(n.querySelector('.help')).toBeNull();
    // 대기 패널에 Esc를 묶지 않는다(83-6)
    relogin.focus();
    await user.keyboard('{Escape}');
    expect(api.authCancel).not.toHaveBeenCalled();
    expect(auth.status?.state).toBe('pending');
  });

  describe('[브라우저 다시 열기] 실패: 패널 안 결과 줄(DC-84 ⑦)', () => {
    const expiresAt = () => Math.floor(Date.now() / 1000) + 600;
    const result = () => document.querySelector<HTMLElement>('[data-login-result="reopen"]');
    const openFailedToasts = () => toasts.items.filter((i) => i.message === t('toast.browserOpenFailed'));
    const reopenBtn = () => screen.getByRole('button', { name: t('auth.reopen') });
    const copyBtn = () => screen.getByRole('button', { name: t('auth.copyLoginUrl') });

    async function pendingScreen(at = expiresAt()) {
      start(authDto({ state: 'pending', pending: { expiresAt: at } }));
      render(App);
      await screen.findByRole('heading', { name: '브라우저에서 로그인해 주세요' });
      return { user: userEvent.setup(), at };
    }
    const deferred = () => {
      let resolve!: (v: boolean) => void;
      vi.mocked(api.authReopen).mockReturnValue(new Promise<boolean>((r) => (resolve = r)));
      return (v: boolean) => resolve(v);
    };

    it('열지 못하면 단추 묶음 바로 다음에 danger Notice(role=alert)를 세우고 토스트는 없으며, 1500ms 뒤 포커스를 [로그인 주소 복사]로 옮긴다', async () => {
      const { user } = await pendingScreen();
      vi.mocked(api.authReopen).mockResolvedValue(false);
      reopenBtn().focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(result()).not.toBeNull());
      const n = result()!;
      expect(n).toHaveClass('notice', 'notice-inline', 'tone-danger');
      expect(n.querySelector('[role="alert"]')?.textContent).toContain(t('toast.browserOpenFailed'));
      expect(n.previousElementSibling).toBe(reopenBtn().closest('.buttons'));
      expect(openFailedToasts()).toHaveLength(0);
      expect(toasts.items).toEqual([]);
      // 바로 옮기지 않는다(알림 낭독 틈)
      expect(document.activeElement).toBe(reopenBtn());
      await waitFor(() => expect(document.activeElement).toBe(copyBtn()), { timeout: 3000 });
    });

    it('command가 실패(reject)해도 같다', async () => {
      const { user } = await pendingScreen();
      vi.mocked(api.authReopen).mockRejectedValue(new Error('x'));
      reopenBtn().focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(result()).not.toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(copyBtn()), { timeout: 3000 });
    });

    it('열었으면(true) 결과 줄도 포커스 이동도 없고, 앞서 있던 결과 줄은 걷힌다', async () => {
      const { user } = await pendingScreen();
      vi.mocked(api.authReopen).mockResolvedValue(false);
      await user.click(reopenBtn());
      await waitFor(() => expect(result()).not.toBeNull());
      vi.mocked(api.authReopen).mockResolvedValue(true);
      reopenBtn().focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(result()).toBeNull());
      expect(document.activeElement).toBe(reopenBtn());
    });

    it('두 번 실패해도 결과 줄은 하나다', async () => {
      const { user } = await pendingScreen();
      vi.mocked(api.authReopen).mockResolvedValue(false);
      await user.click(reopenBtn());
      await waitFor(() => expect(result()).not.toBeNull());
      await user.click(reopenBtn());
      await waitFor(() => expect(api.authReopen).toHaveBeenCalledTimes(2));
      expect(document.querySelectorAll('[data-login-result="reopen"]')).toHaveLength(1);
    });

    it('저절로 사라지지 않는다(TOAST_MS의 10배가 지나도 남는다)', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { user } = await pendingScreen();
      vi.mocked(api.authReopen).mockResolvedValue(false);
      await user.click(reopenBtn());
      await waitFor(() => expect(result()).not.toBeNull());
      await vi.advanceTimersByTimeAsync(TOAST_MS * 10);
      expect(result()).not.toBeNull();
    });

    it('응답 전에 포커스를 다른 곳으로 옮겼으면 빼앗지 않는다', async () => {
      const { user } = await pendingScreen();
      const resolve = deferred();
      reopenBtn().focus();
      await user.keyboard('{Enter}');
      const cancel = screen.getByRole('button', { name: t('common.cancel') });
      cancel.focus();
      resolve(false);
      await waitFor(() => expect(result()).not.toBeNull());
      await new Promise((r) => setTimeout(r, 1800));
      expect(document.activeElement).toBe(cancel);
    });

    it('응답 전에 상태가 바뀌었으면(취소·만료) 알리지 않는다', async () => {
      const { user } = await pendingScreen();
      const resolve = deferred();
      reopenBtn().focus();
      await user.keyboard('{Enter}');
      emit(authDto({ state: 'signedOut' }));
      resolve(false);
      await new Promise((r) => setTimeout(r, 50));
      expect(auth.reopenFailed).toBe(false);
      expect(result()).toBeNull();
    });

    it('응답 전에 같은 pending을 다시 받아도(이벤트 재전송) 실패를 알린다', async () => {
      const { user, at } = await pendingScreen();
      const resolve = deferred();
      reopenBtn().focus();
      await user.keyboard('{Enter}');
      emit(authDto({ state: 'pending', pending: { expiresAt: at } }));
      resolve(false);
      await waitFor(() => expect(result()).not.toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(copyBtn()), { timeout: 3000 });
    });

    it('응답 전에 새 로그인으로 기한이 바뀌었으면 알리지 않는다', async () => {
      const { user, at } = await pendingScreen();
      const resolve = deferred();
      reopenBtn().focus();
      await user.keyboard('{Enter}');
      emit(authDto({ state: 'pending', pending: { expiresAt: at + 600 } }));
      resolve(false);
      await new Promise((r) => setTimeout(r, 50));
      expect(result()).toBeNull();
    });

    it('결과 줄은 대기를 벗어나거나 새 대기가 되면 걷힌다', async () => {
      const { user, at } = await pendingScreen();
      vi.mocked(api.authReopen).mockResolvedValue(false);
      await user.click(reopenBtn());
      await waitFor(() => expect(result()).not.toBeNull());
      emit(authDto({ state: 'pending', pending: { expiresAt: at + 600 } }));
      await waitFor(() => expect(result()).toBeNull());
      await user.click(reopenBtn());
      await waitFor(() => expect(result()).not.toBeNull());
      emit(authDto({ state: 'signedIn', channelName: '테스트 채널' }));
      await waitFor(() => expect(auth.reopenFailed).toBe(false));
    });

    it('stuck과 함께면 결과 줄 → stuck 안내 순서(DC-84 ⑦)', async () => {
      const { user } = await pendingScreen(Math.floor(Date.now() / 1000) + 500);
      vi.mocked(api.authReopen).mockResolvedValue(false);
      await user.click(reopenBtn());
      await waitFor(() => expect(result()).not.toBeNull());
      const stuck = document.querySelector('[data-login-stuck]')!;
      expect(result()!.nextElementSibling).toBe(stuck);
    });
  });

  it('pending 화면에는 확인 코드가 없고 같은 컴퓨터 안내가 있다', async () => {
    start(authDto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }));
    render(App);
    await screen.findByRole('heading', { name: '브라우저에서 로그인해 주세요' });
    expect(screen.getByText('로그인 주소는 이 컴퓨터의 브라우저에서 열어 주세요.')).toBeInTheDocument();
    expect(screen.queryByText(/확인 코드/)).toBeNull();
    expect(screen.queryByText(/[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}/)).toBeNull();
    expect(screen.queryByText('브라우저에 연결할 수 없다는 오류가 보이면 다시 로그인해 주세요.')).toBeNull();
  });

  it('남은 시간이 510초 이하면 stuck 안내가 보이고 [다시 로그인]은 authCancel 뒤 authLogin을 부른다', async () => {
    const user = userEvent.setup();
    start(authDto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 500 } }));
    vi.mocked(api.authCancel).mockResolvedValue(authDto({ state: 'signedOut' }));
    vi.mocked(api.authLogin).mockResolvedValue(
      authDto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }),
    );
    render(App);
    await screen.findByText('브라우저에 연결할 수 없다는 오류가 보이면 다시 로그인해 주세요.');
    await user.click(screen.getByRole('button', { name: '다시 로그인' }));
    await waitFor(() => expect(api.authLogin).toHaveBeenCalledTimes(1));
    expect(api.authCancel).toHaveBeenCalledTimes(1);
    const cancelOrder = vi.mocked(api.authCancel).mock.invocationCallOrder[0];
    const loginOrder = vi.mocked(api.authLogin).mock.invocationCallOrder[0];
    expect(cancelOrder).toBeLessThan(loginOrder);
  });

  it('[다시 로그인]: 취소가 실패하거나 아직 pending이면 authLogin을 부르지 않는다', async () => {
    const user = userEvent.setup();
    const stuck = authDto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 500 } });
    start(stuck);
    vi.mocked(api.authCancel).mockResolvedValue(stuck);
    render(App);
    await screen.findByText('브라우저에 연결할 수 없다는 오류가 보이면 다시 로그인해 주세요.');
    await user.click(screen.getByRole('button', { name: '다시 로그인' }));
    await waitFor(() => expect(api.authCancel).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: '다시 로그인' })).toBeEnabled());
    vi.mocked(api.authCancel).mockRejectedValue(new Error('x'));
    await user.click(screen.getByRole('button', { name: '다시 로그인' }));
    await waitFor(() => expect(api.authCancel).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('button', { name: '다시 로그인' })).toBeEnabled());
    expect(api.authLogin).not.toHaveBeenCalled();
  });
});

describe('AccountSlot', () => {
  const signed = authDto({ state: 'signedIn', channelName: '테스트 채널', verifiedAt: 1_767_322_800 });
  const offlineDto = { ...signed, offline: { since: 1_767_322_800, graceUntil: 1_767_582_000 } };

  afterEach(() => {
    ui.goHome();
  });

  // 0.20.1(app.md 구현 중 변경 960): 이름을 누르면 설정으로 가지 않고 계정 메뉴가 열린다(0.19.0과 같음)
  it('계정 메뉴: 보이는 글자 = 채널 이름 전체가 이름이고 aria-haspopup·▾가 있다, 설정으로 가지 않는다', async () => {
    const user = userEvent.setup();
    const go = vi.spyOn(ui, 'goSettings');
    render(AccountSlot, { status: signed });
    const btn = screen.getByRole('button', { name: '테스트 채널' });
    expect(btn).toHaveAttribute('aria-haspopup', 'menu');
    expect(btn).toHaveAttribute('data-account-button');
    expect(btn.querySelector('svg')).not.toBeNull();
    await user.click(btn);
    expect(screen.getByRole('menu')).toHaveAccessibleName(t('account.channels'));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent?.trim())).toEqual([t('account.logout')]);
    expect(go).not.toHaveBeenCalled();
    expect(ui.view).toBe('home');
    go.mockRestore();
  });

  it('긴 채널 이름은 말줄임 칸(.menu-text) 하나에 있고, 줄어도 접근 이름은 글 전체로 시작한다(Y4-1)', () => {
    const long = '아주 긴 채널 이름'.repeat(6);
    render(AccountSlot, { status: { ...signed, channelName: long } });
    const btn = screen.getByRole('button', { name: long });
    expect(btn.querySelectorAll('.menu-text')).toHaveLength(1);
    expect(btn.querySelector('.menu-text')!.textContent).toBe(long);
  });

  it('채널 이름이 없으면 보이는 글·이름은 "계정 메뉴"다', () => {
    render(AccountSlot, { status: { ...signed, channelName: null } });
    expect(screen.getByRole('button', { name: t('account.menu') })).toBeInTheDocument();
  });

  it('[로그아웃…]은 확인 대화상자를 요청한다(ui.logoutConfirm)', async () => {
    const user = userEvent.setup();
    render(AccountSlot, { status: signed });
    await user.click(screen.getByRole('button', { name: '테스트 채널' }));
    await user.click(screen.getByRole('menuitem', { name: t('account.logout') }));
    expect(ui.logoutConfirm).toBe(true);
    ui.logoutConfirm = false;
  });

  it('오프라인이면 메뉴 맨 앞에 [다시 연결]이 있다', async () => {
    const user = userEvent.setup();
    render(AccountSlot, { status: offlineDto });
    await user.click(screen.getByRole('button', { name: '테스트 채널' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent?.trim())).toEqual([t('auth.reconnect'), t('account.logout')]);
  });

  it('T04.3(DC-04 ①): 오프라인이어도 툴바 계정 자리에는 account.offline·account.offline.help 글자가 없고 .slot .offline도 없다', () => {
    const { container } = render(AccountSlot, { status: offlineDto });
    const slot = container.querySelector('.slot') as HTMLElement;
    expect(slot.textContent).not.toContain(t('account.offline', { until: '' }).split('·')[0].trim());
    expect(slot.textContent).not.toContain(t('account.offline.help'));
    expect(container.querySelector('.slot .offline')).toBeNull();
    expect(screen.getByRole('button', { name: '테스트 채널' })).toBeInTheDocument();
  });
});

describe('D4 로그아웃 확인(App의 LogoutDialog)', () => {
  const signed = authDto({ state: 'signedIn', channelName: '테스트 채널', verifiedAt: 1_767_322_800 });

  afterEach(() => {
    ui.logoutConfirm = false;
  });

  // 툴바 계정 메뉴의 [로그아웃…](0.20.1, 구현 중 변경 960)
  async function openFromMenu(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: '테스트 채널' }));
    await user.click(await screen.findByRole('menuitem', { name: t('account.logout') }));
    return screen.findByRole('alertdialog', { name: t('dialog.logout.title') });
  }

  // UI 개편 DC-72 ①(T72.1): 받기 조각은 여는 순간 activeCount ≥ 1일 때만, 연 뒤 작업 수가 바뀌어도 본문은 그대로
  it('본문: 작업 0이면 다시 로그인 문장만, 받는·대기 작업이 있으면 받기 조각 + 다시 로그인 조각(연 순간 스냅숏)', async () => {
    const { fromSnapshot } = await import('../../stores/jobs.apply');
    const user = userEvent.setup();
    start(signed);
    jobs.state = fromSnapshot([]);
    try {
      render(App);
      let d = await openFromMenu(user);
      const desc = () => d.querySelector('.dialog-body')!.textContent?.trim();
      expect(desc()).toBe(t('dialog.logout.body.relogin'));
      expect(d).toHaveAccessibleDescription(t('dialog.logout.body.relogin'));
      // 연 뒤 작업이 생겨도 본문은 그대로
      jobs.state = fromSnapshot([job(1, { status: 'queued' })]);
      await Promise.resolve();
      expect(desc()).toBe(t('dialog.logout.body.relogin'));
      await user.click(within(d).getByRole('button', { name: t('dialog.logout.keep') }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      // 예약 대기만 있으면 세지 않는다: 로그인하지 않은 동안에는 시작하지 못한다(검증 v3 ux-2, 개정 30 ②)
      jobs.state = fromSnapshot([job(1, { status: 'queued', scheduledAt: 4_102_444_800 })]);
      d = await openFromMenu(user);
      expect(desc()).toBe(t('dialog.logout.body.relogin'));
      await user.click(within(d).getByRole('button', { name: t('dialog.logout.keep') }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      jobs.state = fromSnapshot([job(1, { status: 'queued' })]);
      // 대기 작업 하나(activeCount 1)로 다시 열면 두 조각 순서
      d = await openFromMenu(user);
      expect(desc()).toBe(`${t('dialog.logout.body.jobs')} ${t('dialog.logout.body.relogin')}`);
      // 연 뒤 작업이 없어져도 본문은 그대로
      jobs.state = fromSnapshot([]);
      await Promise.resolve();
      expect(desc()).toBe(`${t('dialog.logout.body.jobs')} ${t('dialog.logout.body.relogin')}`);
      const keep = within(d).getByRole('button', { name: t('dialog.logout.keep') });
      expect(keep).toHaveClass('btn-primary');
      await waitFor(() => expect(keep).toHaveFocus());
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });

  it('오른쪽 끝이 안전한 [로그인 유지], 왼쪽이 [로그아웃]. Esc·안전 버튼은 아무것도 하지 않고, 실행하면 로그아웃한다', async () => {
    const user = userEvent.setup();
    start(signed);
    vi.mocked(api.authLogout).mockResolvedValue(authDto({ state: 'signedOut' }));
    render(App);
    let d = await openFromMenu(user);
    // 오른쪽(primary, 첫 포커스)이 안전한 쪽, 왼쪽(secondary)이 실행 쪽
    const keep = within(d).getByRole('button', { name: t('dialog.logout.keep') });
    await waitFor(() => expect(keep).toHaveFocus());
    expect(keep).toHaveClass('btn-primary');
    expect(within(d).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      t('dialog.logout.confirm'),
      t('dialog.logout.keep'),
    ]);
    expect(within(d).getByRole('button', { name: t('dialog.logout.confirm') })).not.toHaveClass('tone-danger');
    // Esc는 닫기만 한다
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(ui.logoutConfirm).toBe(false);
    expect(api.authLogout).not.toHaveBeenCalled();
    // 안전한 버튼도 닫기만 한다
    d = await openFromMenu(user);
    await user.click(within(d).getByRole('button', { name: t('dialog.logout.keep') }));
    expect(api.authLogout).not.toHaveBeenCalled();
    // 실행
    d = await openFromMenu(user);
    await user.click(within(d).getByRole('button', { name: t('dialog.logout.confirm') }));
    expect(api.authLogout).toHaveBeenCalledTimes(1);
    expect(auth.status?.state).toBe('signedOut');
  });

  it('로그인 화면이 열린 동안에는 마운트하지 않고, 요청 플래그가 남아도 다시 로그인한 뒤 되살아나지 않는다', async () => {
    start(signed);
    render(App);
    await screen.findByRole('button', { name: '테스트 채널' });
    ui.logoutConfirm = true;
    await screen.findByRole('alertdialog', { name: t('dialog.logout.title') });
    emit(authDto({ state: 'expired', reason: 'sessionExpired' }));
    await screen.findByRole('heading', { name: t('auth.sessionExpired.title') });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(ui.logoutConfirm).toBe(false);
    emit(signed);
    await screen.findByLabelText(t('url.label'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('App 업데이트 배선', () => {
  it('로그인한 사용자는 잠금이 풀릴 때 캐시된 업데이트를 읽어 배너를 본다', async () => {
    start(authDto({ state: 'signedIn', channelName: '채널' }));
    vi.mocked(api.updateAvailable).mockResolvedValue({ version: '0.2.0', current: '0.1.0', notes: null, pubDate: null });
    render(App);
    expect(await screen.findByText(t('update.banner', { version: '0.2.0' }))).toBeInTheDocument();
    expect(api.onUpdateAvailable).toHaveBeenCalledTimes(1);
  });

  it('로그인을 쓰지 않는 빌드(disabled)나 로그인 전에는 업데이트를 묻지 않는다', async () => {
    start(authDto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText('치지직 영상 주소');
    expect(api.updateAvailable).not.toHaveBeenCalled();
  });
});

describe('AuthStore 동작', () => {
  it('busy 중 다시 부르면 아무것도 하지 않고, 실패하면 토스트', async () => {
    let resolve: (s: AuthStatusDto) => void = () => {};
    vi.mocked(api.authLogin).mockImplementation(() => new Promise((r) => (resolve = r)));
    const p = auth.login();
    void auth.login();
    expect(api.authLogin).toHaveBeenCalledTimes(1);
    resolve(authDto({ state: 'checking' }));
    await p;
    expect(auth.busy).toBe(false);
    vi.mocked(api.authLogin).mockRejectedValue({ code: 'internal', message: 'x' });
    await auth.login();
    expect(toasts.items.some((i) => i.kind === 'danger')).toBe(true);
  });

  it('로그아웃 응답이 늦게 와도 그사이 시작한 로그인 상태를 덮지 않는다', async () => {
    let resolveLogout: (s: AuthStatusDto) => void = () => {};
    vi.mocked(api.authLogout).mockImplementation(() => new Promise((r) => (resolveLogout = r)));
    const pending = authDto({ state: 'pending', pending: { expiresAt: 1 } });
    vi.mocked(api.authLogin).mockResolvedValue(pending);
    auth.apply(authDto({ state: 'signedIn', channelName: '테스트 채널' }));
    const out = auth.logout();
    // 셸은 서버 로그아웃을 기다리기 전에 SignedOut을 먼저 알린다
    auth.apply(authDto({ state: 'signedOut' }));
    expect(auth.isBusy('logout')).toBe(true);
    expect(auth.isBusy('login')).toBe(false);
    await auth.login();
    expect(api.authLogin).toHaveBeenCalledTimes(1);
    expect(auth.status?.state).toBe('pending');
    resolveLogout(authDto({ state: 'signedOut' }));
    await out;
    expect(auth.status?.state).toBe('pending');
  });

  it('다시 연결 중 로그인으로 옮겼다가 취소해 같은 상태로 돌아와도 옛 실패 안내는 살아나지 않는다', async () => {
    const grace = authDto({ state: 'expired', reason: 'graceExpired' });
    let resolveRetry: (s: AuthStatusDto) => void = () => {};
    vi.mocked(api.authRetry).mockImplementation(() => new Promise((r) => (resolveRetry = r)));
    vi.mocked(api.authLogin).mockResolvedValue(authDto({ state: 'pending', pending: { expiresAt: 1 } }));
    auth.apply(grace);
    const re = auth.reconnect();
    auth.apply(authDto({ state: 'checking' }));
    await auth.login();
    expect(auth.status?.state).toBe('pending');
    resolveRetry(grace);
    await re;
    expect(auth.status?.state).toBe('pending');
    auth.apply(grace);
    expect(auth.reconnectFailed).toBe(false);
  });

  it('주소 복사·다시 열기·취소·로그아웃이 실패해도 던지지 않는다', async () => {
    vi.mocked(api.authCopyLoginUrl).mockRejectedValue(new Error('x'));
    vi.mocked(api.authReopen).mockRejectedValue(new Error('x'));
    vi.mocked(api.authCancel).mockRejectedValue({ code: 'internal', message: 'x' });
    vi.mocked(api.authLogout).mockRejectedValue({ code: 'internal', message: 'x' });
    vi.mocked(api.authRetry).mockRejectedValue({ code: 'internal', message: 'x' });
    await auth.copyLoginUrl();
    await auth.reopen();
    await auth.cancel();
    await auth.logout();
    await auth.reconnect();
    expect(auth.busy).toBe(false);
  });
});
