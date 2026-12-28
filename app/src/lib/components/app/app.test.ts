// App 뼈대(system/patterns.md §14.1·§1.3·§1.4·§13-7, platform.md §3): 열·툴바 구성 표·토스트 여백·로그인 성공 토스트·비활성 창.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthStatusDto, ChannelRefDto, CrashNoticeDto, Os, SettingsDto } from '../../bindings';
import { t } from '../../copy/ko';
import { job, prog } from '../../../test/jobFixtures';
import { jobRowName } from '../../../test/jobRow';
import { libraryRecord } from '../../../test/fixtures';

class FakeChannel {
  onmessage: (e: unknown) => void = () => {};
}

const EMPTY = { channelId: null, channelName: null, reason: null, pending: null, offline: null, verifiedAt: null, canReconnect: false, isAdmin: false, delegatedChannels: [] as ChannelRefDto[], delegationsCheckedAt: null } as const;
const dto = (over: Partial<AuthStatusDto> & Pick<AuthStatusDto, 'state'>): AuthStatusDto => ({ ...EMPTY, ...over });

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

let os: Os = 'windows';
let crashNotice: CrashNoticeDto | null = null;
const info = () => ({
  version: '0.1.0',
  coreVersion: '0.1.0',
  configDir: '/c',
  dataDir: '/d',
  logDir: '/l',
  defaultDownloadFolder: '/Movies',
  features: { auth: true, crashReport: true },
  platform: os,
  osVersion: null,
  arch: 'x86_64',
  webviewVersion: null,
  textScale: 'default',
  theme: 'system',
  legacyCandidate: null,
  crashReportAuto: false,
  crashNotice,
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
  onWindowFocus: vi.fn(),
  setLocalOffset: vi.fn(async () => null),
  onMenuSettings: vi.fn(),
  onMenuAbout: vi.fn(),
  onKeepAwake: vi.fn(),
  // 모두 마친 뒤 동작(F6-M4): 상태를 읽지 못하면 Select를 그리지 않는다
  afterActionState: vi.fn(async () => { throw new Error('없음'); }),
  onAfterAction: vi.fn(async () => () => {}),
  onAutoResumeSettled: vi.fn(async () => () => {}),
  onCompletionBatch: vi.fn(),
  onCloseRequested: vi.fn(),
  openWebPage: vi.fn(),
  editorsList: vi.fn(async () => ({})),
  importLegacy: vi.fn(),
  updateCheck: vi.fn(),
  updateAvailable: vi.fn(),
  updateInstall: vi.fn(),
  onUpdateAvailable: vi.fn(),
  onUpdateProgress: vi.fn(),
  listLibrary: vi.fn(async () => []),
  checkLibraryFiles: vi.fn(async () => []),
  onLibraryChanged: vi.fn(async () => () => {}),
  listChannels: vi.fn(async () => []),
  listChannelVideos: vi.fn(),
  listChannelClips: vi.fn(),
  channelLiveStatus: vi.fn(),
  linkChannelLibrary: vi.fn(async () => 0),
}));

const api = await import('../../api');
const { default: App } = await import('../../../App.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { jobs } = await import('../../stores/jobs.svelte');
const { platform } = await import('../../stores/platform.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { ui } = await import('../../stores/ui.svelte');
const { power } = await import('../../stores/power.svelte');
const { update } = await import('../../stores/update.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { library } = await import('../../stores/library.svelte');
const { channels } = await import('../../stores/channels.svelte');
const { download } = await import('../../stores/download.svelte');
const { files } = await import('../../stores/files.svelte');
const { home } = await import('../../stores/home.svelte');
const { resolver } = await import('../../stores/resolve.svelte');
const { modalLayer } = await import('../ui/modalLayer');
const { announcer } = await import('../../stores/announce.svelte');
const { localMinuteOfDay } = await import('../../rateWindow');

let emit: (s: AuthStatusDto) => void = () => {};
let focusCb: (focused: boolean) => void = () => {};
let menuSettingsCb: () => void = () => {};
let menuAboutCb: () => void = () => {};
let keepAwakeCb: (active: boolean) => void = () => {};
let completionCb: (b: { count: number; title: string }) => void = () => {};

function start(status: AuthStatusDto) {
  vi.mocked(api.authStatus).mockImplementation(() => Promise.resolve(status));
}

beforeEach(() => {
  os = 'windows';
  crashNotice = null;
  auth.reset();
  ui.goHome();
  ui.logoutConfirm = false;
  ui.windowFocused = true;
  toasts.clear();
  update.reset();
  power.keepingAwake = false;
  platform.set('linux');
  document.documentElement.removeAttribute('data-window-active');
  emit = () => {};
  focusCb = () => {};
  menuSettingsCb = () => {};
  menuAboutCb = () => {};
  keepAwakeCb = () => {};
  completionCb = () => {};
  vi.mocked(api.onAuthChanged).mockImplementation(async (cb) => {
    emit = cb;
    return () => {};
  });
  vi.mocked(api.onWindowFocus).mockImplementation(async (cb) => {
    focusCb = cb;
    return () => {};
  });
  vi.mocked(api.onMenuSettings).mockImplementation(async (cb) => {
    menuSettingsCb = cb;
    return () => {};
  });
  vi.mocked(api.onMenuAbout).mockImplementation(async (cb) => {
    menuAboutCb = cb;
    return () => {};
  });
  vi.mocked(api.onKeepAwake).mockImplementation(async (cb) => {
    keepAwakeCb = cb;
    return () => {};
  });
  vi.mocked(api.onAutoResumeSettled).mockResolvedValue(() => {});
  vi.mocked(api.onCompletionBatch).mockImplementation(async (cb) => {
    completionCb = cb;
    return () => {};
  });
  vi.mocked(api.getSettings).mockResolvedValue(settingsDto);
  vi.mocked(api.appInfo).mockImplementation(async () => info() as never);
  vi.mocked(api.subscribeJobs).mockResolvedValue([]);
  vi.mocked(api.clipboardLink).mockResolvedValue(null);
  vi.mocked(api.onCloseRequested).mockResolvedValue(() => {});
  vi.mocked(api.onUpdateAvailable).mockResolvedValue(() => {});
  vi.mocked(api.onUpdateProgress).mockResolvedValue(() => {});
  vi.mocked(api.updateAvailable).mockResolvedValue(null);
});

afterEach(() => {
  jobs.state = { ...jobs.state };
  jobs.panelOpen = false;
});

/** 아래 막대를 눌러 다운로드 목록을 펼친다 */
async function openJobs(n: number) {
  await userEvent.click(await screen.findByRole('button', { name: t('bar.jobs', { n }) }));
}

/** 툴바 오른쪽 칸의 버튼 이름들(왼쪽부터) */
function endNames(): string[] {
  const end = document.querySelector('.toolbar-end') as HTMLElement;
  return within(end)
    .queryAllByRole('button')
    .map((b) => {
      const seen = b.cloneNode(true) as HTMLElement;
      for (const e of seen.querySelectorAll('[aria-hidden="true"]')) e.remove();
      return b.getAttribute('aria-label') ?? seen.textContent?.trim() ?? '';
    });
}

// AC-F1-11 마지막 행(DC-F1.4 후보 조건 4): 로그인 화면이 열린 동안 B6는 없고, 로그인하면 본문 열 첫 요소로 나온다
describe('B6 비정상 종료 안내와 로그인 화면', () => {
  it('로그인 화면 → B6 0, 로그인 뒤 → B6', async () => {
    crashNotice = { crash: { exit: 'unknown', detectedAt: 1_767_322_800 }, acknowledged: false, send: 'pending', autoEligible: false };
    start(dto({ state: 'signedOut' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.signedOut.title') });
    expect(screen.queryByText(t('crash.banner.title'))).toBeNull();
    emit(dto({ state: 'signedIn', channelName: '테스트 채널' }));
    const title = await screen.findByText(t('crash.banner.title'));
    const col = screen.getByRole('main').firstElementChild as HTMLElement;
    expect(col.firstElementChild).toContainElement(title);
  });
});

describe('열과 스크롤 영역', () => {
  it('<main class="main">이 스크롤 영역이고 열(.col)은 App이 소유하며 배너는 열의 첫 요소다', async () => {
    start(dto({ state: 'signedIn', channelName: '테스트 채널' }));
    vi.mocked(api.updateAvailable).mockResolvedValue({ version: '0.2.0', current: '0.1.0', notes: null, pubDate: null });
    render(App);
    await screen.findByLabelText(t('url.label'));
    const main = screen.getByRole('main');
    expect(main).toHaveClass('main');
    const col = main.firstElementChild as HTMLElement;
    expect(col).toHaveClass('col');
    // 뷰는 자기 열을 두지 않는다: 홈의 루트는 열 안에 하나뿐이다
    expect(col.querySelectorAll('.col')).toHaveLength(0);
    await screen.findByText(t('update.banner', { version: '0.2.0' }));
    expect(col.firstElementChild).toContainElement(screen.getByText(t('update.banner', { version: '0.2.0' })));
  });

  it('토스트가 떠 있는 동안에만 .main에 has-toast(바닥 여백) 표시가 붙는다', async () => {
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    const main = screen.getByRole('main');
    expect(main).not.toHaveClass('has-toast');
    toasts.push(t('legacy.done'), 'success');
    await waitFor(() => expect(main).toHaveClass('has-toast'));
    toasts.clear();
    await waitFor(() => expect(main).not.toHaveClass('has-toast'));
  });

  it('카드가 열려 있는 동안에만 .main에 has-card(스크롤 바닥 여백) 표시가 붙는다(preview-ux V3)', async () => {
    start(dto({ state: 'disabled' }));
    const { resolver } = await import('../../stores/resolve.svelte');
    const { resolved } = await import('../../../test/fixtures');
    render(App);
    await screen.findByLabelText(t('url.label'));
    const main = screen.getByRole('main');
    expect(main).not.toHaveClass('has-card');
    resolver.state = { kind: 'ready', gen: 1, view: resolved() };
    await waitFor(() => expect(main).toHaveClass('has-card'));
    resolver.finish();
    await waitFor(() => expect(main).not.toHaveClass('has-card'));
  });

  it('카드 바닥 줄 포커스 여백은 stickyBars가 CSS 값 위에 더한다: App.svelte에 잰 값 변수가 없다(DC-34, DT2)', () => {
    const css = readFileSync(resolve(__dirname, '../../../App.svelte'), 'utf8');
    expect(css).not.toMatch(/--footer-h/);
    expect(css).toMatch(/<main class="main" use:stickyBars/);
  });

  it('토스트가 떠 있는 동안 .main 끝에 실제 토스트 높이만큼의 빈 자리가 있다(DC-61·Y4)', async () => {
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    const main = screen.getByRole('main');
    expect(main.querySelector('.toast-room')).toBeNull();
    toasts.push(t('legacy.done'), 'success');
    await waitFor(() => expect(main.querySelector('.toast-room')).not.toBeNull());
    const room = main.querySelector<HTMLElement>('.toast-room')!;
    // 열(.col) 뒤 마지막 자식이고 보조 기술에 읽히지 않는다
    expect(main.firstElementChild).toHaveClass('col');
    expect(main.lastElementChild).toBe(room);
    expect(room).toHaveAttribute('aria-hidden', 'true');
    // 높이는 Toaster가 잰 값(jsdom에서는 0)을 --p로 받는다
    toasts.height = 87;
    await waitFor(() => expect(room.style.getPropertyValue('--p')).toBe('87px'));
    // 포커스 여백도 같은 높이를 쓴다: .main이 --p로 받고(물려주지 않는 @property) scroll-padding이 max(한 줄, 잰 높이)
    expect(main.style.getPropertyValue('--p')).toBe('87px');
    const css = readFileSync(resolve(__dirname, '../../../App.svelte'), 'utf8');
    expect(css).toMatch(/\.main\.has-toast\s*\{[^}]*scroll-padding-bottom:\s*calc\(max\(var\(--row-h\), var\(--p\)\) \+ 2 \* var\(--edge\)\)/);
    const app = readFileSync(resolve(__dirname, '../../../app.css'), 'utf8');
    expect(app).toMatch(/@property --p \{\s*syntax: "\*";\s*inherits: false;\s*\}/);
    toasts.clear();
    await waitFor(() => expect(main.querySelector('.toast-room')).toBeNull());
  });
});

describe('좁은 창·큰 글자(UI 개편 Y4)', () => {
  const ui = readFileSync(resolve(__dirname, '../../../styles/ui.css'), 'utf8');
  const layout = readFileSync(resolve(__dirname, '../../../styles/layout.css'), 'utf8');
  const rule = (css: string, sel: string) => {
    const at = css.indexOf(`${sel} {`);
    expect(at, sel).toBeGreaterThanOrEqual(0);
    return css.slice(at, css.indexOf('}', at));
  };

  it('다운로드 창의 두 단추는 글보다 좁아지지 않고, 큰 글자의 낮은 창에서는 아래 막대에 [다운로드 n]만 남는다', () => {
    const download = readFileSync(resolve(__dirname, '../../../styles/download.css'), 'utf8');
    expect(rule(download, '.download-foot > .btn')).toMatch(/min-width:\s*min-content/);
    const home = readFileSync(resolve(__dirname, '../../../styles/home.css'), 'utf8');
    const low = home.slice(home.indexOf('@media (max-height: 360px) {'));
    expect(rule(low, ':root[data-text-scale="x-large"] .bar-row [data-action]')).toMatch(/display:\s*none/);
  });

  it('420보다 좁은 창에서 위 막대는 [내 파일]의 글과 계정 단추의 화살표를 그리지 않는다(단추끼리 겹쳤다)', () => {
    const small = layout.slice(layout.indexOf('@media (max-width: 419px) {'));
    expect(rule(small, '.topbar-nav .btn-label')).toMatch(/width:\s*var\(--icon-sm\)[^}]*overflow:\s*hidden/);
    expect(rule(small, '[data-account-button] .btn-label > .icon')).toMatch(/display:\s*none/);
  });

  it('툴바는 한 줄: 열·끝 칸이 줄 수 있고 앱 이름은 말줄임, 제목 "설정"은 줄지 않는다', () => {
    expect(rule(ui, '.toolbar > .col')).toMatch(/min-width:\s*0/);
    expect(rule(ui, '.toolbar-end')).toMatch(/min-width:\s*0/);
    const name = rule(ui, '.app-name');
    for (const d of [/min-width:\s*0/, /overflow:\s*hidden/, /text-overflow:\s*ellipsis/, /white-space:\s*nowrap/]) expect(name).toMatch(d);
    // 앱 이름 자리는 남는 폭만 받는 크기 컨테이너이고, 너무 좁으면 이름을 그리지 않는다(잘린 한 글자 금지, M5 리뷰 10)
    const box = rule(ui, '.app-name-box');
    for (const d of [/flex:\s*1 1 0/, /min-width:\s*0/, /container:\s*app-name \/ inline-size/]) expect(box).toMatch(d);
    expect(layout).toMatch(/@container app-name \(max-width: [^)]+\) \{\s*\.app-name \{\s*clip-path: inset\(50%\);/);
    expect(rule(ui, '.toolbar-title')).toMatch(/flex:\s*none/);
    // 계정 메뉴 단추: 단추는 줄 수 있고 보이는 글은 말줄임
    expect(rule(ui, '.menu-wrap > .btn')).toMatch(/min-width:\s*0/);
    expect(rule(ui, '.menu-text')).toMatch(/text-overflow:\s*ellipsis/);
  });

  it('좁은 레이아웃 두 블록 모두 주소 입력줄·카드 바닥 줄 고정을 풀고 편집 화면 레이어가 스크롤되며 폼 행 동작은 줄을 바꾼다', () => {
    const narrow = layout.slice(layout.indexOf('@media (max-width: 599px)'), layout.indexOf(':root[data-text-scale="x-large"]'));
    expect(narrow).toMatch(/\.urlbar \{\s*position: static;/);
    expect(narrow).toMatch(/\.card-footer \{[^}]*position: static;/);
    expect(narrow).toMatch(/\.fullsheet \{\s*overflow: auto;/);
    expect(narrow).toMatch(/\.fieldrow-actions \{[^}]*flex-wrap: wrap;/);
    expect(rule(layout, ':root[data-text-scale="x-large"] .urlbar')).toMatch(/position: static/);
    expect(rule(layout, ':root[data-text-scale="x-large"] .card-footer')).toMatch(/position: static/);
    expect(rule(layout, ':root[data-text-scale="x-large"] .fullsheet')).toMatch(/overflow: auto/);
    expect(rule(layout, ':root[data-text-scale="x-large"] .fieldrow-actions')).toMatch(/flex-wrap: wrap/);
    // 기본 레이아웃은 그대로 고정
    expect(rule(ui, '.urlbar')).toMatch(/position: sticky/);
    expect(rule(ui, '\n.card-footer')).toMatch(/position: sticky/);
    // 고정 줄 예산(DC-34): stickyBars가 뿌리에 data-sticky="off"를 달면 둘 다 푼다
    expect(readFileSync(resolve(__dirname, '../../../styles/home.css'), 'utf8')).toMatch(/:root\[data-sticky="off"\] \.home-ctl \{\s*position: static;/);
    expect(ui).toMatch(/:root\[data-sticky="off"\] \.urlbar,\s*:root\[data-sticky="off"\] \.card-footer \{\s*position: static;/);
  });

  it('좁은 레이아웃 두 블록 모두 대화상자 상자 전체가 스크롤되고 본문은 흐름 안이다, 기본은 본문만 스크롤(Y4 D3)', () => {
    const narrow = layout.slice(layout.indexOf('@media (max-width: 599px)'), layout.indexOf(':root[data-text-scale="x-large"]'));
    expect(narrow).toMatch(/\.dialog \{\s*overflow-y: auto;/);
    expect(narrow).toMatch(/\.dialog-body \{\s*flex: none;\s*overflow-y: visible;/);
    expect(rule(layout, ':root[data-text-scale="x-large"] .dialog')).toMatch(/overflow-y: auto/);
    expect(rule(layout, ':root[data-text-scale="x-large"] .dialog-body')).toMatch(/flex: none;\s*overflow-y: visible/);
    expect(rule(ui, '.dialog-body')).toMatch(/overflow-y: auto/);
    // 상자보다 긴 단추 라벨은 줄을 바꾼다(가로 스크롤 0)
    const btn = rule(ui, '.actions > .btn,\n.notice-actions > .btn');
    expect(btn).toMatch(/white-space: normal/);
    expect(btn).toMatch(/max-width: 100%/);
  });

  it('작업 목록 머리 줄은 줄을 바꾸고 제목은 낱말 가운데서 끊지 않는다("다운/로드", Y4)', () => {
    const css = readFileSync(resolve(__dirname, '../jobs/JobList.svelte'), 'utf8');
    expect(rule(css, '  .list-head')).toMatch(/flex-wrap: wrap/);
    expect(rule(css, '  .list-title')).toMatch(/white-space: nowrap/);
    // 내려간 버튼도 끝에 붙는다
    expect(rule(css, '  .list-head')).toMatch(/justify-content: flex-end/);
    expect(rule(css, '  .list-title')).toMatch(/margin-inline-end: auto/);
  });

  it('대화상자 층(.scrim)의 칸은 창 크기에 묶인다(대화상자 max-width·max-height가 창 기준)', () => {
    expect(rule(ui, '.scrim')).toMatch(/grid-template:\s*minmax\(0, 1fr\) \/ minmax\(0, 1fr\)/);
  });
});

describe('툴바 구성 표', () => {
  const signedIn = dto({ state: 'signedIn', channelName: '테스트 채널' });

  it('홈: 앱 이름 | 주소 칸 | [내 파일] · 채널 메뉴 · [⚙]', async () => {
    start(signedIn);
    render(App);
    await screen.findByLabelText(t('url.label'));
    const bar = screen.getByRole('banner');
    expect(within(bar).getByText(t('app.title'))).toBeInTheDocument();
    expect(within(bar).queryByRole('heading', { level: 1 })).toBeNull();
    expect(bar).toContainElement(screen.getByLabelText(t('url.label')));
    expect(endNames()).toEqual([t('files.title'), '테스트 채널', t('header.settings')]);
    expect(screen.getByRole('button', { name: t('header.settings') })).not.toHaveAttribute('aria-current');
  });

  it('설정: [←] + h1 "설정" | 채널 메뉴 · [⚙](aria-current="page"), 주소 칸과 [내 파일] 없음', async () => {
    const user = userEvent.setup();
    start(signedIn);
    render(App);
    await screen.findByLabelText(t('url.label'));
    await user.click(screen.getByRole('button', { name: t('header.settings') }));
    const bar = screen.getByRole('banner');
    await within(bar).findByRole('heading', { level: 1, name: t('header.settings') });
    expect(within(bar).getByRole('button', { name: t('header.back') })).toBeInTheDocument();
    expect(within(bar).queryByText(t('app.title'))).toBeNull();
    expect(screen.queryByLabelText(t('url.label'))).toBeNull();
    expect(endNames()).toEqual(['테스트 채널', t('header.settings')]);
    expect(within(bar).getByRole('button', { name: t('header.settings') })).toHaveAttribute('aria-current', 'page');
    // 눌러도 아무 일이 없다
    await user.click(within(bar).getByRole('button', { name: t('header.settings') }));
    expect(ui.view).toBe('settings');
  });

  it('단축키 노출(T08.8, DC-08 ①): [⚙] 툴팁 "설정(Ctrl+,)"·aria-keyshortcuts, 주소 칸은 aria-keyshortcuts만(title 없음). macOS는 ⌘·Meta', async () => {
    for (const o of ['windows', 'macos'] as const) {
      os = o;
      start(signedIn);
      const { unmount } = render(App);
      const input = await screen.findByLabelText(t('url.label'));
      await waitFor(() => expect(platform.os).toBe(o));
      const gear = screen.getByRole('button', { name: t('header.settings') });
      const mac = o === 'macos';
      expect(gear).toHaveAttribute('aria-keyshortcuts', mac ? 'Meta+,' : 'Control+,');
      expect(gear).toHaveAttribute('title', t('shortcut.hint.label', { label: t('header.settings'), key: t(mac ? 'platform.mac.settings' : 'platform.other.settings') }));
      expect(input).toHaveAttribute('aria-keyshortcuts', mac ? 'Meta+L' : 'Control+L');
      expect(input).not.toHaveAttribute('title');
      unmount();
    }
  });

  it('로그인을 쓰지 않는 빌드(disabled): 채널 메뉴 없이 [내 파일] · [⚙]', async () => {
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    expect(endNames()).toEqual([t('files.title'), t('header.settings')]);
  });

  it('로그인 화면: 앱 이름뿐(계정·설정 없음)', async () => {
    start(dto({ state: 'signedOut' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.signedOut.title') });
    const bar = screen.getByRole('banner');
    expect(within(bar).getByText(t('app.title'))).toBeInTheDocument();
    expect(endNames()).toEqual([]);
  });
});

describe('로그인 성공 토스트(§13-7)', () => {
  it('브라우저 로그인(pending)을 거쳐 signedIn이 되면 toast.signedIn이 한 번 뜬다', async () => {
    start(dto({ state: 'signedOut' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.signedOut.title') });
    emit(dto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }));
    await screen.findByRole('heading', { name: t('auth.pending.title') });
    emit(dto({ state: 'checking' }));
    emit(dto({ state: 'signedIn', channelName: '테스트 채널' }));
    await waitFor(() => expect(toasts.items.map((i) => i.message)).toEqual([t('toast.signedIn', { channelName: '테스트 채널' })]));
    // 같은 로그인 상태가 다시 와도(오프라인 갱신 등) 되풀이하지 않는다
    toasts.clear();
    emit(dto({ state: 'signedIn', channelName: '테스트 채널', verifiedAt: 1_767_322_800 }));
    await screen.findByLabelText(t('url.label'));
    expect(toasts.items).toHaveLength(0);
  });

  it('시작할 때 저장된 세션 확인(checking → signedIn)은 로그인이 아니라 알리지 않는다', async () => {
    start(dto({ state: 'checking' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.checking') });
    emit(dto({ state: 'signedIn', channelName: '테스트 채널' }));
    await screen.findByLabelText(t('url.label'));
    expect(toasts.items).toHaveLength(0);
  });

  it('로그인이 거부로 끝나면 다음 로그인 없이 signedIn이 와도 옛 pending이 토스트를 만들지 않는다', async () => {
    start(dto({ state: 'signedOut' }));
    render(App);
    await screen.findByRole('heading', { name: t('auth.signedOut.title') });
    emit(dto({ state: 'pending', pending: { expiresAt: Math.floor(Date.now() / 1000) + 600 } }));
    emit(dto({ state: 'denied', channelName: '다른 채널' }));
    await screen.findByRole('heading', { name: t('auth.denied.title') });
    emit(dto({ state: 'signedIn', channelName: '테스트 채널' }));
    await screen.findByLabelText(t('url.label'));
    expect(toasts.items).toHaveLength(0);
  });
});

describe('비활성 창(platform.md §3)', () => {
  it('macOS에서 window-focus가 false면 <html data-window-active="false">, true면 "true"', async () => {
    os = 'macos';
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    await waitFor(() => expect(platform.os).toBe('macos'));
    focusCb(true);
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-window-active', 'true'));
    expect(ui.windowFocused).toBe(true);
    focusCb(false);
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-window-active', 'false'));
    expect(ui.windowFocused).toBe(false);
  });

  it('macOS가 아니면 속성을 두지 않는다', async () => {
    os = 'windows';
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    focusCb(false);
    await waitFor(() => expect(ui.windowFocused).toBe(false));
    expect(document.documentElement).not.toHaveAttribute('data-window-active');
  });
});

describe('macOS 메뉴 이벤트(platform.md §7)', () => {
  it('menu-settings는 설정 화면을 연다', async () => {
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    expect(ui.view).toBe('home');
    menuSettingsCb();
    await waitFor(() => expect(ui.view).toBe('settings'));
    expect(await screen.findByRole('heading', { name: t('settings.about.title') })).toBeInTheDocument();
  });

  it('menu-about은 설정 화면을 열고 정보 절 제목으로 포커스를 옮긴다(요청은 한 번 쓰고 비운다)', async () => {
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    menuAboutCb();
    const heading = await screen.findByRole('heading', { name: t('settings.about.title') });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(ui.view).toBe('settings');
    expect(ui.focusAbout).toBe(false);
  });

  it('구간 편집 화면이 열려 있는 동안 "설정…"·"…에 관하여"는 무시한다(카드가 언마운트되어 초안이 사라지지 않게, RE15)', async () => {
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    ui.downloadOpen = true;
    try {
      menuSettingsCb();
      menuAboutCb();
      await Promise.resolve();
      expect(ui.view).toBe('home');
      expect(ui.focusAbout).toBe(false);
    } finally {
      ui.downloadOpen = false;
    }
    menuSettingsCb();
    await waitFor(() => expect(ui.view).toBe('settings'));
  });
});

describe('잠자기 방지 표시(platform.md §15)', () => {
  it('keep-awake { active }에 따라 받는 중 그룹 머리 옆 한 줄이 생기고 사라진다', async () => {
    start(dto({ state: 'disabled' }));
    vi.mocked(api.subscribeJobs).mockResolvedValue([job(1, { status: 'running', progress: prog() })]);
    render(App);
    await openJobs(1);
    await screen.findByRole('article', { name: jobRowName('영상 1') });
    expect(screen.queryByText(t('power.keepingAwake'))).toBeNull();
    keepAwakeCb(true);
    const note = await screen.findByText(t('power.keepingAwake'));
    expect(note).toBeInTheDocument();
    // T58.1(UI 개편 DC-58): '받는 중' 그룹 머리 옆 글 한 줄 .group-note, 누를 수 없고 라이브 영역이 아니다
    expect(note).toHaveClass('group-note');
    expect(note.closest('.group-head')?.querySelector('.group-title')).not.toBeNull();
    expect(note.closest('[aria-live],[role=status],[role=alert],button,a')).toBeNull();
    // 주어 낱말은 설정 스위치 라벨과 같은 '컴퓨터'(T58.2는 design-copy가 원천 값으로 본다)
    expect(t('power.keepingAwake')).toContain('컴퓨터');
    // 스위치를 끄면 셸이 보호를 풀고 false를 보낸다: 그 이벤트로 사라진다
    keepAwakeCb(false);
    await waitFor(() => expect(screen.queryByText(t('power.keepingAwake'))).toBeNull());
  });

  it('받는 중 그룹이 없으면 active여도 줄이 없다', async () => {
    start(dto({ state: 'disabled' }));
    vi.mocked(api.subscribeJobs).mockResolvedValue([job(1, { status: 'paused', partialBytes: 5 })]);
    render(App);
    await openJobs(1);
    await screen.findByRole('article', { name: jobRowName('영상 1') });
    keepAwakeCb(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(t('power.keepingAwake'))).toBeNull();
  });
});

describe('현지 오프셋 전송(f7 DC-F7.10)', () => {
  it('App이 뜨면 로그인 전이어도 setLocalOffset(현지 − UTC 분)을 한 번 보내고, 내려가면 다시 보내지 않는다', async () => {
    vi.mocked(api.setLocalOffset).mockClear();
    start(dto({ state: 'signedOut' }));
    const { unmount } = render(App);
    await waitFor(() => expect(api.setLocalOffset).toHaveBeenCalledTimes(1));
    expect(api.setLocalOffset).toHaveBeenCalledWith(-new Date().getTimezoneOffset());
    unmount();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(api.setLocalOffset).toHaveBeenCalledTimes(1);
  });
});

// f7 F7-M5(DC-F7.3, 문구표 C-f7-14): 적용 제한이 바뀌면 polite 한 번, 처음 판정은 읽지 않는다
describe('시간대별 속도 제한 낭독', () => {
  it('뜰 때 이미 적용 중이면 읽지 않고, 끄면 끝났어요·다시 켜면 적용했어요를 읽는다', async () => {
    const from = Math.floor(localMinuteOfDay(Date.now(), -new Date().getTimezoneOffset()) / 15) * 15;
    const inside = { enabled: true, start: from, end: (from + 60) % 1440, totalRateLimit: null };
    vi.mocked(api.getSettings).mockResolvedValue({ ...settingsDto, rateWindow: inside });
    start(dto({ state: 'disabled' }));
    announcer.message = '';
    // 앱이 막 뜬 상태: 설정을 아직 모른다(앞 시험이 남긴 값을 지운다)
    settings.dto = null;
    render(App);
    await waitFor(() => expect(settings.dto?.rateWindow.enabled).toBe(true));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(announcer.message).not.toBe(t('a11y.rateWindow.on'));
    settings.dto = { ...settings.dto!, rateWindow: { ...inside, enabled: false } };
    await waitFor(() => expect(announcer.message).toBe(t('a11y.rateWindow.off')));
    settings.dto = { ...settings.dto!, rateWindow: inside };
    await waitFor(() => expect(announcer.message).toBe(t('a11y.rateWindow.on')));
    // 바뀌지 않은 설정 저장(다른 칸)은 읽지 않는다
    announcer.message = '';
    settings.dto = { ...settings.dto!, keepAwake: false };
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(announcer.message).toBe('');
  });
});

describe('채널 홈 뼈대(app.md 구현 중 변경 988)', () => {
  const me = 'a'.repeat(32);
  const signedIn = (over: Partial<AuthStatusDto> = {}) => dto({ state: 'signedIn', channelId: me, channelName: '내 채널', ...over });

  it('풀리면 기록과 채널 목록을 읽고, 맡은 채널이 바뀌면 채널 목록만 다시 읽는다', async () => {
    const reload = vi.spyOn(library, 'reload').mockResolvedValue();
    const load = vi.spyOn(channels, 'load').mockResolvedValue();
    vi.spyOn(home, 'restore').mockReturnValue('b');
    start(signedIn());
    render(App);
    await screen.findByLabelText(t('url.label'));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(load).toHaveBeenLastCalledWith('b');
    expect(reload).toHaveBeenCalledTimes(1);
    // 같은 목록이 다시 오면 부르지 않는다
    emit(signedIn({ verifiedAt: 1 }));
    await tick();
    expect(load).toHaveBeenCalledTimes(1);
    emit(signedIn({ delegatedChannels: [{ channelId: 'b', channelName: '맡은 채널' }] }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(reload).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it('창이 앞으로 오면 보고 있는 파일을 다시 확인한다', async () => {
    const wake = vi.spyOn(library, 'wake');
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    wake.mockClear();
    focusCb(false);
    expect(wake).not.toHaveBeenCalled();
    focusCb(true);
    expect(wake).toHaveBeenCalledTimes(1);
    wake.mockRestore();
  });

  it('잠기면 열려 있던 창과 확인 창, 앞 사람의 채널을 비운다', async () => {
    start(signedIn());
    render(App);
    await screen.findByLabelText(t('url.label'));
    const close = vi.spyOn(download, 'close');
    const drop = vi.spyOn(resolver, 'close');
    const reset = vi.spyOn(channels, 'reset');
    files.dialog = { ids: [1], opener: null, returnTo: null };
    jobs.confirm = { id: 1, title: '영상', bytes: 1, size: '1B' } as never;
    jobs.stopConfirm = { id: 1, title: '영상', bytes: 1, size: '1B' };
    jobs.overwrite = { id: 1 } as never;
    ui.goFiles();
    emit(dto({ state: 'signedOut' }));
    await waitFor(() => expect(ui.view).toBe('home'));
    expect(close).toHaveBeenCalledWith({ quiet: true });
    expect(drop).toHaveBeenCalled();
    expect(reset).toHaveBeenCalled();
    expect([files.dialog, jobs.confirm, jobs.stopConfirm, jobs.overwrite]).toEqual([null, null, null, null]);
    vi.restoreAllMocks();
  });

  it('모달이 떠 있으면 메뉴의 "설정…"을 무시한다', async () => {
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    const box = document.body.appendChild(document.createElement('div'));
    const layer = modalLayer(box);
    menuSettingsCb();
    expect(ui.view).toBe('home');
    layer();
    box.remove();
    menuSettingsCb();
    expect(ui.view).toBe('settings');
  });

  it('내 파일에 들어가면 찾기 칸, 나오면 [내 파일], 설정에서 돌아오면 [설정]으로 초점이 간다', async () => {
    vi.mocked(api.listLibrary).mockResolvedValue([libraryRecord(1)]);
    start(dto({ state: 'disabled' }));
    render(App);
    await screen.findByLabelText(t('url.label'));
    const toFiles = () => screen.getByRole('button', { name: t('files.title') });
    try {
      await userEvent.click(toFiles());
      await waitFor(() => expect(screen.getByRole('searchbox', { name: t('files.search') })).toHaveFocus());
      expect(ui.view).toBe('files');
      expect(toFiles()).toHaveAttribute('aria-current', 'page');
      (document.activeElement as HTMLElement).blur();
      ui.goHome();
      await waitFor(() => expect(toFiles()).toHaveFocus());
      ui.goSettings();
      await screen.findByRole('heading', { name: t('settings.about.title') });
      await tick();
      (document.activeElement as HTMLElement).blur();
      ui.leaveSettings();
      await waitFor(() => expect(screen.getByRole('button', { name: t('header.settings') })).toHaveFocus());
    } finally {
      vi.mocked(api.listLibrary).mockResolvedValue([]);
    }
  });
});
