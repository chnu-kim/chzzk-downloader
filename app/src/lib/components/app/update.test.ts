import { cleanup, render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError, AuthStatusDto, JobDto, SettingsDto, UpdateInfoDto } from '../../bindings';
import { t } from '../../copy/ko';
import { keepSepWithPrev } from '../../format/display';
import { job, liveProg } from '../../../test/jobFixtures';
import { fromSnapshot } from '../../stores/jobs.apply';
import { noticeSpeech } from '../../spoken';

class FakeChannel {
  onmessage: (e: unknown) => void = () => {};
}

vi.mock('../../api', () => ({
  Channel: FakeChannel,
  subscribeJobs: vi.fn(),
  getSettings: vi.fn(),
  appInfo: vi.fn(),
  updateSettings: vi.fn(),
  openAppFolder: vi.fn(),
  updateCheck: vi.fn(),
  updateAvailable: vi.fn(),
  updateInstall: vi.fn(),
  onUpdateAvailable: vi.fn(),
  onUpdateProgress: vi.fn(),
}));

const api = await import('../../api');
const { jobs } = await import('../../stores/jobs.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { update } = await import('../../stores/update.svelte');
const { engine } = await import('../../stores/engine.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { banners } = await import('../../stores/banners.svelte');
const { default: UpdateBanner } = await import('./UpdateBanner.svelte');
const { default: UpdateDialog } = await import('./UpdateDialog.svelte');
const { default: AppBanners, pickBanner, bannerSpeech } = await import('./AppBanners.svelte');
const { announcer } = await import('../../stores/announce.svelte');
const { default: SettingsView } = await import('../../views/SettingsView.svelte');

const info = (version: string, notes: string | null = null): UpdateInfoDto => ({ version, current: '0.1.0', notes, pubDate: null });
const authDto = (state: AuthStatusDto['state']): AuthStatusDto => ({
  state,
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
});

const dto: SettingsDto = {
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

const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });

async function loadJobs(list: JobDto[]) {
  vi.mocked(api.subscribeJobs).mockImplementationOnce(async () => list);
  await jobs.start();
  jobs.bannerDismissed = false;
}

beforeEach(async () => {
  for (const f of [api.updateCheck, api.updateAvailable, api.updateInstall, api.openAppFolder]) vi.mocked(f).mockReset();
  update.reset();
  auth.reset();
  banners.reset();
  toasts.clear();
  settings.saveError = null;
  settings.dto = { ...dto };
  settings.info = null;
  await loadJobs([]);
});

/** 배너 글자 요소(role은 없다: 낭독은 상주 LiveAnnouncer가 한다, ADR-0033) */
const bannerText = () => document.querySelector('.notice-banner .notice-text') as HTMLElement;

describe('B1은 이어받을 수 있는 작업만 센다(A5)', () => {
  it('다른 채널 작업은 세지 않는다', async () => {
    auth.apply({ ...authDto('signedIn'), channelId: 'a1', channelName: '내 채널' });
    await loadJobs([
      job(1, { status: 'interrupted', channelId: 'a1' }),
      job(2, { status: 'interrupted', channelId: 'c3' }),
    ]);
    render(AppBanners);
    expect(screen.getByText(t('banner.resumable', { n: 1 }))).toBeInTheDocument();
  });

  it('다른 채널 작업만 남으면 배너가 없다', async () => {
    auth.apply({ ...authDto('signedIn'), channelId: 'a1', channelName: '내 채널' });
    await loadJobs([job(2, { status: 'interrupted', channelId: 'c3' })]);
    render(AppBanners);
    expect(screen.queryByRole('button', { name: /이어서 다운로드/ })).toBeNull();
  });
});

describe('배너 우선순위 표(patterns.md §1.4)', () => {
  const none = {
    settingsError: false,
    updateFailure: false,
    updateBusy: false,
    offline: false,
    engineOld: false,
    interrupted: false,
    crash: false,
    updateAvailable: false,
  };

  // T04.1(DC-04 ②): B2 → B4 실패 → B4 진행 → (B5 자리) → 오프라인 → 엔진 미달 경고 → B1 → B6(f1) → B4 새 버전. 켜진 조합 전부에서 하나만 고른다
  it('아무것도 없으면 null, 하나만 켜지면 그 배너', () => {
    expect(pickBanner(none)).toBeNull();
    expect(pickBanner({ ...none, settingsError: true })).toBe('settings');
    expect(pickBanner({ ...none, updateFailure: true })).toBe('updateFailed');
    expect(pickBanner({ ...none, updateBusy: true })).toBe('update');
    expect(pickBanner({ ...none, offline: true })).toBe('offline');
    expect(pickBanner({ ...none, engineOld: true })).toBe('engine');
    expect(pickBanner({ ...none, interrupted: true })).toBe('interrupted');
    expect(pickBanner({ ...none, crash: true })).toBe('crash');
    expect(pickBanner({ ...none, updateAvailable: true })).toBe('update');
  });

  it('모든 켜짐 조합에서 순서가 표대로다', () => {
    const order: [keyof typeof none, string][] = [
      ['settingsError', 'settings'],
      ['updateFailure', 'updateFailed'],
      ['updateBusy', 'update'],
      ['offline', 'offline'],
      ['engineOld', 'engine'],
      ['interrupted', 'interrupted'],
      ['crash', 'crash'],
      ['updateAvailable', 'update'],
    ];
    const keys = order.map(([k]) => k);
    for (let mask = 1; mask < 1 << keys.length; mask++) {
      const on = keys.filter((_, i) => mask & (1 << i));
      const state = { ...none, ...Object.fromEntries(on.map((k) => [k, true])) };
      const first = order.find(([k]) => on.includes(k))!;
      expect(pickBanner(state), on.join('+')).toBe(first[1]);
    }
  });
});

describe('T60.9·T60.10(M9 리뷰 D10): 가려진 배너의 닫힘 상태·배너 톤 표', () => {
  afterEach(() => {
    engine.old = false;
    engine.dismissed = false;
  });

  it('T60.9: 위 배너가 B1을 가려도 B1의 닫힘 상태는 그대로이고, 위 배너가 끝나면 B1이 그대로 보인다', async () => {
    await loadJobs([job(1, { status: 'interrupted' })]);
    render(AppBanners);
    expect(screen.getByText(t('banner.resumable', { n: 1 }))).toBeInTheDocument();
    // 위 배너(설치 실패, 새 버전 없음)가 온다 → B1은 가려질 뿐 닫히지 않는다
    update.failure = 'failed';
    await tick();
    expect(screen.queryByText(t('banner.resumable', { n: 1 }))).toBeNull();
    expect(jobs.bannerDismissed).toBe(false);
    expect(jobs.showInterruptedBanner).toBe(true);
    // 위 배너를 닫으면 B1이 다시 보인다(닫힘 상태 불변)
    update.dismissFailure();
    await tick();
    expect(screen.getByText(t('banner.resumable', { n: 1 }))).toBeInTheDocument();
  });

  it('T60.9: 닫은 B1은 위 배너가 오고 가도 다시 나오지 않는다', async () => {
    await loadJobs([job(1, { status: 'interrupted' })]);
    render(AppBanners);
    jobs.dismissBanner();
    engine.old = true;
    await tick();
    expect(screen.getByText(t('engine.old.title'))).toBeInTheDocument();
    engine.dismiss();
    await tick();
    expect(screen.queryByText(t('banner.resumable', { n: 1 }))).toBeNull();
  });

  it('T60.10: 배너 톤 표(설정 저장 실패 danger·업데이트 실패 warning·서명 실패 danger·진행 info·오프라인 warning·웹 구성요소 warning·B1 info·새 버전 info), 톤마다 아이콘이 다르고 같은 톤은 같다', async () => {
    const cases: [string, 'danger' | 'warning' | 'info', () => Promise<void> | void][] = [
      ['settings', 'danger', () => { settings.saveError = { code: 'io', message: '합성', stage: null, resumable: false, payload: null } as AppError; }],
      ['updateFailed', 'warning', () => { update.failure = 'failed'; }],
      ['untrusted', 'danger', () => { update.failure = 'untrusted'; }],
      ['busy', 'info', () => { update.available = info('0.2.0'); update.phase = 'downloading'; }],
      ['offline', 'warning', () => { auth.apply({ ...authDto('signedIn'), channelId: 'a1', offline: { since: 100, graceUntil: 200 } }); }],
      ['engine', 'warning', () => { engine.old = true; }],
      ['interrupted', 'info', async () => { await loadJobs([job(1, { status: 'interrupted' })]); }],
      ['available', 'info', () => { update.available = info('0.2.0'); }],
    ];
    const icons = new Map<string, Set<string>>();
    for (const [name, tone, set] of cases) {
      update.reset();
      settings.saveError = null;
      engine.old = false;
      auth.reset();
      await loadJobs([]);
      await set();
      const { container, unmount } = render(AppBanners);
      await tick();
      const box = container.querySelector('.notice-banner');
      expect(box, name).not.toBeNull();
      expect(box, name).toHaveClass(`tone-${tone}`);
      const svg = box!.querySelector(':scope > .icon')?.innerHTML ?? '';
      expect(svg, name).not.toBe('');
      icons.set(tone, (icons.get(tone) ?? new Set()).add(svg));
      unmount();
    }
    // 같은 톤은 같은 아이콘 하나, 톤끼리는 다른 아이콘
    for (const [tone, set] of icons) expect(set.size, tone).toBe(1);
    const per = [...icons.values()].map((v) => [...v][0]);
    expect(new Set(per).size).toBe(per.length);
  });
});

describe('B4 실패 배너', () => {
  it('failed: warning 배너(지금 버전은 계속 쓸 수 있다)에 [다시 시도]·[×]. 다시 시도는 install을 부른다', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockResolvedValue({ result: 'restarting' });
    update.available = info('0.2.0');
    update.failure = 'failed';
    const { container } = render(AppBanners);
    expect(screen.getByText(t('update.failed'))).toBeInTheDocument();
    expect(container.querySelector('.notice-banner')).toHaveClass('tone-warning');
    // 실패 배너가 새 버전 배너보다 앞이다(둘이 함께 보이지 않는다)
    expect(screen.queryByText(t('update.banner', { version: '0.2.0' }))).toBeNull();
    await user.click(screen.getByRole('button', { name: t('action.retry') }));
    expect(api.updateInstall).toHaveBeenCalledWith(false);
    expect(update.failure).toBeNull();
  });

  it('[×]는 실패 배너를 닫고 새 버전 배너가 뒤를 잇는다', async () => {
    const user = userEvent.setup();
    update.available = info('0.2.0');
    update.failure = 'failed';
    render(AppBanners);
    await user.click(screen.getByRole('button', { name: t('common.close') }));
    expect(update.failure).toBeNull();
    expect(screen.getByText(t('update.banner', { version: '0.2.0' }))).toBeInTheDocument();
  });

  it('failed: 제목 update.failed와 본문 common.keepUsing 두 문장, 영역 이름은 update.failed', () => {
    update.available = info('0.2.0');
    update.failure = 'failed';
    const { container } = render(AppBanners);
    const region = screen.getByRole('region', { name: t('update.failed') });
    expect(within(region).getByText(t('common.keepUsing'))).toBeInTheDocument();
    expect(region.querySelector('.notice-title')?.textContent).toBe(t('update.failed'));
    expect(container.querySelector('.notice-banner')).toHaveClass('tone-warning');
  });

  it('[다시 시도]를 누르면 같은 버튼 노드가 요청 중 [지금 업데이트]가 되고 포커스가 남는다', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockReturnValue(new Promise(() => {}));
    update.available = info('0.2.0');
    update.failure = 'failed';
    render(AppBanners);
    const btn = screen.getByRole('button', { name: t('action.retry') });
    await user.click(btn);
    // 요청 중에는 이름이 [다시 시도] 그대로다(진행 문구가 오면 [지금 업데이트]로 바뀐다)
    expect(screen.getByRole('button', { name: t('action.retry') })).toBe(btn);
    expect(btn).toHaveFocus();
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    update.phase = 'downloading';
    await waitFor(() => expect(screen.getAllByText(/다운로드 중/).length).toBeGreaterThan(0));
    expect(btn.isConnected).toBe(true);
    expect(btn).toHaveFocus();
    // 다운로드 중에는 [다시 시도]로 시작했어도 [지금 업데이트]가 라벨 그대로 막힌다(T64.3): aria-disabled, 회전 없음(M14 리뷰 D1)
    expect(btn).toHaveAccessibleName(t('update.install'));
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    expect(btn).not.toHaveAttribute('aria-busy');
    update.phase = 'installing';
    await tick();
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    expect(btn).not.toHaveAttribute('aria-busy');
  });

  it('[다시 시도] 요청 중 배너 모양 어휘는 실제 모양(warning·회전·✕ 없음)이고 BANNER_SHAPE에 있다(DC-25 ③, M14 리뷰 D2)', async () => {
    const { BANNER_SHAPE } = await import('../ui/vocab');
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockReturnValue(new Promise(() => {}));
    update.available = info('0.2.0');
    update.failure = 'failed';
    const { container } = render(AppBanners);
    const slot = () => container.querySelector('[data-banner-slot]')!;
    expect(slot().getAttribute('data-banner-shape')).toBe('warning-1-close');
    await user.click(screen.getByRole('button', { name: t('action.retry') }));
    expect(container.querySelector('.notice-banner')).toHaveClass('tone-warning');
    expect(screen.queryByRole('button', { name: t('common.close') })).toBeNull();
    expect(slot().getAttribute('data-banner-shape')).toBe('warning-1-noclose');
    expect(BANNER_SHAPE).toContain('warning-1-noclose');
    update.phase = 'downloading';
    await tick();
    expect(container.querySelector('.notice-banner')).toHaveClass('tone-info');
    expect(slot().getAttribute('data-banner-shape')).toBe('info-1-noclose');
  });

  it('[다시 시도] 요청 중(진행 문구 전)에는 라이브 영역이 새 버전 문장으로 바뀌지 않고 [×]·바뀐 점이 없다', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockReturnValue(new Promise(() => {}));
    update.available = info('0.2.0', '고친 점');
    update.failure = 'failed';
    render(AppBanners);
    const btn = screen.getByRole('button', { name: t('action.retry') });
    await user.click(btn);
    expect(update.pending).toBe(true);
    const region = screen.getByRole('region', { name: t('update.failed') });
    expect(within(region).getByText(t('common.keepUsing'))).toBeInTheDocument();
    expect(screen.queryByText(t('update.banner', { version: '0.2.0' }))).toBeNull();
    expect(screen.queryByRole('button', { name: t('common.close') })).toBeNull();
    expect(region.querySelector('details')).toBeNull();
    expect(screen.getByRole('button', { name: t('action.retry') })).toBe(btn);
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    expect(btn).toHaveFocus();
  });

  it('B1이 있어도 [다시 시도] 뒤 요청 중에는 진행 배너 자리가 남는다', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockReturnValue(new Promise(() => {}));
    await loadJobs([job(1, { status: 'interrupted' })]);
    update.available = info('0.2.0');
    update.failure = 'failed';
    render(AppBanners);
    const btn = screen.getByRole('button', { name: t('action.retry') });
    await user.click(btn);
    expect(screen.queryByRole('button', { name: /이어서 다운로드/ })).toBeNull();
    expect(screen.getByRole('button', { name: t('action.retry') })).toBe(btn);
    expect(btn).toHaveFocus();
  });

  it('[다시 시도]가 다시 실패하면 같은 버튼이 [다시 시도]로 돌아오고 포커스가 남는다', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockResolvedValue({ result: 'failed' });
    update.available = info('0.2.0');
    update.failure = 'failed';
    render(AppBanners);
    const btn = screen.getByRole('button', { name: t('action.retry') });
    await user.click(btn);
    await waitFor(() => expect(update.failure).toBe('failed'));
    await waitFor(() => expect(screen.getByRole('button', { name: t('action.retry') })).toBe(btn));
    expect(btn).toHaveFocus();
    expect(screen.getByText(t('common.keepUsing'))).toBeInTheDocument();
  });

  it('[지금 업데이트]가 실패로 끝나도 같은 버튼이 [다시 시도]가 되고 포커스가 남는다', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockResolvedValue({ result: 'failed' });
    update.available = info('0.2.0');
    update.failure = null;
    render(AppBanners);
    const btn = screen.getByRole('button', { name: t('update.install') });
    await user.click(btn);
    await waitFor(() => expect(screen.getByRole('button', { name: t('action.retry') })).toBe(btn));
    expect(btn).toHaveFocus();
  });

  it('failed인데 다시 받을 새 버전이 없으면 [다시 시도] 대신 [업데이트 확인](해결 동작 하나는 늘 있다, DC-65 R65-1)', () => {
    update.available = null;
    update.failure = 'failed';
    render(AppBanners);
    expect(screen.getByText(t('update.failed'))).toBeInTheDocument();
    expect(screen.getByText(t('common.keepUsing'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('action.retry') })).toBeNull();
    expect(screen.getByRole('button', { name: t('settings.about.checkUpdate') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('common.close') })).toBeInTheDocument();
  });

  it('T65.1 untrusted: danger, 제목 + 본문 common.keepUsing 두 칸, 해결 동작 [업데이트 확인] 하나 + [×]', () => {
    update.failure = 'untrusted';
    const { container } = render(AppBanners);
    const region = screen.getByRole('region', { name: t('update.untrusted') });
    expect(region.querySelector('.notice-title')?.textContent).toBe(t('update.untrusted'));
    expect(within(region).getByText(t('common.keepUsing'))).toBeInTheDocument();
    expect(container.querySelector('.notice-banner')).toHaveClass('tone-danger');
    expect(screen.queryByRole('button', { name: t('action.retry') })).toBeNull();
    expect(within(region).getByRole('button', { name: t('settings.about.checkUpdate') })).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: t('common.close') })).toBeInTheDocument();
  });

  it('B2가 실패 배너보다 앞이고, 실패 배너가 진행·B1·새 버전보다 앞이다', async () => {
    await loadJobs([job(1, { status: 'interrupted' })]);
    update.available = info('0.2.0');
    update.failure = 'failed';
    settings.saveError = appError('settings');
    const { unmount } = render(AppBanners);
    expect(screen.getByText(/설정을 저장하지 못했어요/)).toBeInTheDocument();
    expect(screen.queryByText(t('update.failed'))).toBeNull();
    unmount();
    settings.saveError = null;
    render(AppBanners);
    expect(screen.getByText(t('update.failed'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /이어서 다운로드/ })).toBeNull();
  });
});

describe('AppBanners 순서', () => {
  it('B2(저장 실패)가 B1·B4보다 앞이다', async () => {
    await loadJobs([job(1, { status: 'interrupted' })]);
    settings.saveError = appError('settings');
    update.available = info('0.2.0');
    render(AppBanners);
    expect(screen.getByText(/설정을 저장하지 못했어요/)).toBeInTheDocument();
    expect(screen.queryByText(/새 버전/)).toBeNull();
    expect(screen.queryByText(/멈춘/)).toBeNull();
  });

  it('B1(중단된 다운로드)이 B4보다 앞이다', async () => {
    await loadJobs([job(1, { status: 'interrupted' })]);
    update.available = info('0.2.0');
    render(AppBanners);
    expect(screen.getByRole('button', { name: /이어서 다운로드/ })).toBeInTheDocument();
    expect(screen.queryByText(t('update.banner', { version: '0.2.0' }))).toBeNull();
  });

  it('둘 다 없고 업데이트가 있으면 B4: [지금 업데이트]는 updateInstall(false), [×]는 숨김', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockResolvedValue({ result: 'restarting' });
    update.available = info('0.2.0');
    render(AppBanners);
    expect(screen.getByText(t('update.banner', { version: '0.2.0' }))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '지금 업데이트' }));
    expect(api.updateInstall).toHaveBeenCalledWith(false);
    await waitFor(() => expect(screen.getByText(t('update.installing'))).toBeInTheDocument());
  });

  it('[×]를 누르면 배너가 사라진다', async () => {
    const user = userEvent.setup();
    update.available = info('0.2.0');
    render(AppBanners);
    await user.click(screen.getByRole('button', { name: '닫기' }));
    expect(screen.queryByText(/새 버전/)).toBeNull();
  });

  it('다운로드 중에는 진행 문구(퍼센트, 크기를 모르면 바이트)가 나오고 B1이 켜져도 가리지 않는다', async () => {
    await loadJobs([job(1, { status: 'interrupted' })]);
    update.available = info('0.2.0');
    update.phase = 'downloading';
    update.total = 200;
    update.received = 90;
    render(AppBanners);
    // 화면은 정확한 45%, 읽히는 글은 처음 본 화면 값 그대로(25% 내림 숫자를 읽지 않는다, UI 개편 DC-57)
    expect(bannerText()).toHaveTextContent(t('update.downloading', { percent: '45%' }));
    // 보이는 진행 글은 가운뎃점을 앞 조각에 붙인다(감길 때 '· 45%'가 줄 앞에 오지 않게, MG1). 막대 값 글은 원래 문구
    expect(document.querySelector('.progress-text')?.textContent).toBe('업데이트 다운로드 중\u00a0· 45%');
    expect(screen.queryByRole('button', { name: /이어서 다운로드/ })).toBeNull();
    update.total = null;
    update.received = 2048;
    await waitFor(() => expect(bannerText()).toHaveTextContent(t('update.downloading', { percent: '2.05KB' })));
  });

  it('[지금 업데이트]를 누른 뒤 다운로드 중이 되어도 같은 버튼에 포커스가 남는다', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockImplementation(() => new Promise(() => {}));
    update.available = info('0.2.0');
    render(AppBanners);
    const btn = screen.getByRole('button', { name: '지금 업데이트' });
    await user.click(btn);
    expect(btn).toHaveFocus();
    await user.click(btn);
    expect(api.updateInstall).toHaveBeenCalledTimes(1);
    update.phase = 'downloading';
    await waitFor(() => expect(bannerText()).toHaveTextContent(t('update.downloading', { percent: '0B' })));
    expect(screen.getByRole('button', { name: '지금 업데이트' })).toBe(btn);
    expect(btn).toHaveFocus();
  });

  it('다운로드 중에 확인 결과가 available을 비워도 진행 배너가 남는다', async () => {
    update.available = info('0.2.0');
    update.installVersion = '0.2.0';
    update.phase = 'downloading';
    render(AppBanners);
    update.available = null;
    await waitFor(() => expect(bannerText()).toHaveTextContent(t('update.downloading', { percent: '0B' })));
  });
});

describe('UpdateBanner: 이번 버전에서 바뀐 점(D69)', () => {
  const title = () => t('update.notes.title');

  it('notes가 있으면 기본 접힘 펼침이 있고 펼치면 줄마다 li > bdi다. 이름·낭독은 배너 본문이 맡는다', async () => {
    const user = userEvent.setup();
    update.available = info('0.2.0', '- 하나\n- 둘\n- 셋');
    render(AppBanners);
    const summary = screen.getByText(title());
    const details = summary.closest('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    // 라이브 영역(.notice-text) 밖이라 펼치고 접어도 배너가 다시 읽히지 않는다
    expect(document.querySelector('.notice-text')?.contains(details)).toBe(false);
    expect(screen.getByRole('region', { name: t('update.banner', { version: '0.2.0' }) })).toBeInTheDocument();
    await user.click(summary);
    expect(details.open).toBe(true);
    const items = within(details).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['하나', '둘', '셋']);
    for (const li of items) expect(li.querySelector('bdi')).not.toBeNull();
  });

  it('notes가 null·빈 문자열·정리 뒤 0줄이면 접는 줄 자체가 없다', () => {
    for (const notes of [null, '', '  \n- \n']) {
      update.available = info('0.2.0', notes);
      const { unmount } = render(AppBanners);
      expect(screen.queryByText(title())).toBeNull();
      expect(document.querySelector('details')).toBeNull();
      unmount();
    }
  });

  it('HTML·마크다운은 해석하지 않고 글자 그대로 그린다', async () => {
    const user = userEvent.setup();
    update.available = info('0.2.0', '<b>x</b>\n[a](https://x.invalid)');
    render(AppBanners);
    await user.click(screen.getByText(title()));
    const details = document.querySelector('details') as HTMLElement;
    expect(within(details).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['<b>x</b>', '[a](https://x.invalid)']);
    expect(details.querySelector('b, a, img')).toBeNull();
  });

  it('6줄이면 5개만, 긴 줄은 …로 끝난다', async () => {
    const user = userEvent.setup();
    update.available = info('0.2.0', `1\n2\n3\n4\n5\n6\n${'가'.repeat(200)}`);
    render(AppBanners);
    await user.click(screen.getByText(title()));
    expect(within(document.querySelector('details') as HTMLElement).getAllByRole('listitem')).toHaveLength(5);
    cleanup();
    update.available = info('0.2.0', '가'.repeat(200));
    render(AppBanners);
    await user.click(screen.getByText(title()));
    const only = within(document.querySelector('details') as HTMLElement).getByRole('listitem');
    expect([...(only.textContent ?? '')]).toHaveLength(80);
    expect(only.textContent?.endsWith('…')).toBe(true);
  });

  it('다운로드 중·설치 중·실패 상태에서는 접는 줄이 없다', async () => {
    update.available = info('0.2.0', '하나');
    update.installVersion = '0.2.0';
    update.phase = 'downloading';
    render(AppBanners);
    await waitFor(() => expect(bannerText()).toHaveTextContent(t('update.downloading', { percent: '0B' })));
    expect(screen.queryByText(title())).toBeNull();
    cleanup();
    update.phase = 'installing';
    render(AppBanners);
    expect(screen.queryByText(title())).toBeNull();
    cleanup();
    update.phase = 'idle';
    update.failure = 'failed';
    render(AppBanners);
    expect(screen.getByText(t('update.failed'))).toBeInTheDocument();
    expect(screen.queryByText(title())).toBeNull();
  });
});

describe('UpdateDialog', () => {
  it('confirm 단계에서 제목·본문이 뜨고 처음 포커스는 [나중에], [업데이트하고 다시 시작]은 updateInstall(true)', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockResolvedValue({ result: 'restarting' });
    update.available = info('0.2.0');
    update.confirmRunning = 2;
    update.phase = 'confirm';
    render(UpdateDialog);
    const d = await screen.findByRole('alertdialog', { name: '업데이트하고 다시 시작할까요?' });
    expect(within(d).getByText(t('dialog.update.body', { n: 2 }))).toBeInTheDocument();
    await waitFor(() => expect(within(d).getByRole('button', { name: '나중에' })).toHaveFocus());
    // 오른쪽(primary, 첫 포커스)이 안전한 [나중에], 왼쪽(secondary)이 실행 쪽
    expect(within(d).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['업데이트하고 다시 시작', '나중에']);
    expect(api.updateInstall).not.toHaveBeenCalled();
    await user.click(within(d).getByRole('button', { name: '업데이트하고 다시 시작' }));
    expect(api.updateInstall).toHaveBeenCalledWith(true);
  });

  it('생방송이 섞이면 둘째 본문, 전부 생방송이면 셋째 본문, 없으면 기존 본문이다', async () => {
    const live = (id: number) =>
      job(id, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg() });
    const body = async (jobsList: JobDto[], n: number) => {
      jobs.state = fromSnapshot(jobsList);
      update.confirmRunning = n;
      update.phase = 'confirm';
      const r = render(UpdateDialog);
      const d = await screen.findByRole('alertdialog');
      const text = d.textContent ?? '';
      r.unmount();
      return text;
    };
    try {
      expect(await body([live(1), job(2, { status: 'running' })], 2)).toContain(t('dialog.updateLive.body', { n: 2 }));
      const all = await body([live(1)], 1);
      expect(all).toContain(t('dialog.updateLive.allBody', { n: 1 }));
      expect(all).not.toContain('일시정지');
      expect(await body([job(2, { status: 'running' })], 1)).toContain(t('dialog.update.body', { n: 1 }));
    } finally {
      jobs.state = fromSnapshot([]);
    }
  });

  it('Esc는 닫기(onclose)만 하고 설치하지 않는다', async () => {
    const user = userEvent.setup();
    update.phase = 'confirm';
    render(UpdateDialog);
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    expect(update.phase).toBe('idle');
    expect(api.updateInstall).not.toHaveBeenCalled();
  });

  it('[나중에]는 닫기만 한다', async () => {
    const user = userEvent.setup();
    update.phase = 'confirm';
    render(UpdateDialog);
    await user.click(await screen.findByRole('button', { name: '나중에' }));
    expect(update.phase).toBe('idle');
    expect(api.updateInstall).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });
});

// 설정 화면의 확인 결과 줄(<p role="status">). 접힌 쿠키 절의 Notice(.notice-text role=status)는 세지 않는다
const checkLine = () => screen.queryAllByRole('status').filter((el) => el.tagName === 'P');

describe('SettingsView 업데이트 확인', () => {
  it('로그인하지 않았으면 버튼이 없다', () => {
    auth.apply(authDto('disabled'));
    render(SettingsView);
    expect(screen.queryByRole('button', { name: '업데이트 확인' })).toBeNull();
  });

  it('로그인했으면 결과가 표대로 한 줄로 나온다', async () => {
    const user = userEvent.setup();
    auth.apply(authDto('signedIn'));
    render(SettingsView);
    expect(checkLine()).toEqual([]);

    vi.mocked(api.updateCheck).mockResolvedValueOnce({ result: 'upToDate' });
    await user.click(screen.getByRole('button', { name: '업데이트 확인' }));
    expect(await screen.findByText('최신 버전이에요')).toBeInTheDocument();

    vi.mocked(api.updateCheck).mockResolvedValueOnce({ result: 'offline' });
    await user.click(screen.getByRole('button', { name: '업데이트 확인' }));
    // 오프라인도 실패와 같은 글이다(서버 이름·이유 겹침 없음, decisions 개정 28 ②, 검증 v2 copy-3)
    expect(await screen.findByText(t('settings.about.checkFailed'))).toBeInTheDocument();

    vi.mocked(api.updateCheck).mockResolvedValueOnce({ result: 'available', info: info('0.2.0') });
    await user.click(screen.getByRole('button', { name: '업데이트 확인' }));
    expect(await screen.findByText(t('update.banner', { version: '0.2.0' }))).toBeInTheDocument();

    vi.mocked(api.updateCheck).mockResolvedValueOnce({ result: 'failed' });
    await user.click(screen.getByRole('button', { name: '업데이트 확인' }));
    expect(await screen.findByText(t('settings.about.checkFailed'), { exact: false })).toBeInTheDocument();

    vi.mocked(api.updateCheck).mockResolvedValueOnce({ result: 'untrusted' });
    await user.click(screen.getByRole('button', { name: '업데이트 확인' }));
    // T65.3(DC-65 R65-4): 배너 제목(update.untrusted)을 빌리지 않는다
    expect(await screen.findByText(t('settings.about.checkUntrusted'))).toBeInTheDocument();
    expect(screen.queryByText(t('update.untrusted'))).toBeNull();
  });

  // T35.6(DC-35, DF-44·46): 결과 넷마다 아이콘, 최신만 모양이 다르다(성공 체크), 결과 자리는 같은 요소, 넷 다 마침표 없음
  it('결과 넷은 같은 결과 자리 안에 톤 아이콘과 함께 나오고 마침표가 없다', async () => {
    const user = userEvent.setup();
    auth.apply(authDto('signedIn'));
    const { container } = render(SettingsView);
    const status = container.querySelector('.status[role="status"]') as HTMLElement;
    expect(status).not.toBeNull();
    const cases = [
      ['upToDate', 'settings.about.upToDate', 'success'],
      ['failed', 'settings.about.checkFailed', 'danger'],
      ['offline', 'settings.about.checkFailed', 'warning'],
      ['untrusted', 'settings.about.checkUntrusted', 'danger'],
    ] as const;
    for (const [result, key, tone] of cases) {
      vi.mocked(api.updateCheck).mockResolvedValueOnce({ result });
      await user.click(screen.getByRole('button', { name: '업데이트 확인' }));
      // 실패·오프라인은 글이 같아 톤까지 바뀐 뒤를 기다린다
      await waitFor(() => {
        expect(status).toHaveTextContent(t(key));
        expect(status.querySelector('.status-icon')).toHaveClass(`tone-${tone}`);
      });
      expect(container.querySelector('.status[role="status"]')).toBe(status);
      const icon = status.querySelector('.status-icon') as HTMLElement;
      expect(icon).toHaveClass(`tone-${tone}`);
      expect(icon.querySelectorAll('svg.icon')).toHaveLength(1);
      expect(t(key).endsWith('.')).toBe(false);
    }
  });

  it('확인 결과가 available인데 값이 비었으면 줄을 숨긴다', () => {
    auth.apply(authDto('signedIn'));
    update.check = 'available';
    update.available = null;
    render(SettingsView);
    expect(screen.queryByText(/새 버전/)).toBeNull();
    expect(checkLine()).toEqual([]);
  });

  it('확인하는 중에는 문구가 나오고 버튼이 눌리지 않는다', async () => {
    const user = userEvent.setup();
    auth.apply(authDto('signedIn'));
    let resolve: (v: { result: 'upToDate' }) => void = () => {};
    vi.mocked(api.updateCheck).mockImplementation(() => new Promise((r) => (resolve = r)));
    render(SettingsView);
    await user.click(screen.getByRole('button', { name: '업데이트 확인' }));
    expect(await screen.findByText(t('settings.about.checking'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '업데이트 확인' })).toBeDisabled();
    resolve({ result: 'upToDate' });
    expect(await screen.findByText('최신 버전이에요')).toBeInTheDocument();
  });
});

describe('bannerSpeech(ADR-0033)', () => {
  const base = {
    which: null,
    updateVersion: '0.2.0',
    updateStatus: null,
    updateFailure: null,
    updateFailedAction: t('settings.about.checkUpdate'),
    updateRecheck: 0,
    resumableCount: 0,
    resumeLabel: t('banner.resumeAll'),
    offlineText: '',
    crashBody: 'local',
  } as const;
  type In = Parameters<typeof bannerSpeech>[0];
  const speech = (over: Partial<In>) => bannerSpeech({ ...base, ...over } as In);

  it('배너가 없으면 null', () => {
    expect(speech({})).toBeNull();
  });

  it('새 버전: 글 + 동작 이름', () => {
    expect(speech({ which: 'update' })).toEqual({
      key: 'update',
      text: noticeSpeech(t('update.banner', { version: '0.2.0' }), t('update.install')),
      urgent: false,
    });
  });

  it('업데이트 진행: 25% 단위 문구가 key이고 퍼센트 정확값은 key를 바꾸지 않는다', () => {
    const s25 = t('update.downloading', { percent: '25%' });
    const s50 = t('update.downloading', { percent: '50%' });
    const a = speech({ which: 'update', updateStatus: s25 });
    const b = speech({ which: 'update', updateStatus: s25 });
    const c = speech({ which: 'update', updateStatus: s50 });
    expect(a).toEqual({ key: `update:${s25}`, text: s25, urgent: false });
    expect(b?.key).toBe(a?.key);
    expect(c?.key).not.toBe(a?.key);
  });

  it('업데이트 실패: 서명 확인 실패는 urgent, 그 밖은 아니고 두 칸 + 해결 동작 이름을 읽는다(DC-65 R65-2·R65-1)', () => {
    expect(speech({ which: 'updateFailed', updateFailure: 'untrusted' })).toEqual({
      key: 'updateFailed:untrusted:0',
      text: noticeSpeech(`${t('update.untrusted')}. ${t('common.keepUsing')}`, t('settings.about.checkUpdate')),
      urgent: true,
    });
    expect(speech({ which: 'updateFailed', updateFailure: 'failed' })).toEqual({
      key: 'updateFailed:failed:0',
      text: noticeSpeech(`${t('update.failed')}. ${t('common.keepUsing')}`, t('settings.about.checkUpdate')),
      urgent: false,
    });
    expect(speech({ which: 'updateFailed', updateFailure: 'failed', updateFailedAction: t('action.retry') })?.text).toBe(
      noticeSpeech(`${t('update.failed')}. ${t('common.keepUsing')}`, t('action.retry')),
    );
  });

  it('T65.4 단위(R65-5): [업데이트 확인]이 같은 결과(untrusted)를 내면 key가 바뀌어 같은 배너를 한 번 다시 읽는다', () => {
    const a = speech({ which: 'updateFailed', updateFailure: 'untrusted' });
    const b = speech({ which: 'updateFailed', updateFailure: 'untrusted', updateRecheck: 1 });
    expect(b?.key).not.toBe(a?.key);
    expect(b?.text).toBe(a?.text);
  });

  it('T04.6 단위(DC-04 ⑤): 오프라인은 alert이 아니고, 시각이 바뀐 글이어도 key가 같아 다시 읽지 않는다', () => {
    const a = speech({ which: 'offline', offlineText: '가' });
    const b = speech({ which: 'offline', offlineText: '나' });
    expect(a).toEqual({ key: 'offline', text: noticeSpeech('가', t('auth.reconnect')), urgent: false });
    expect(b?.key).toBe(a?.key);
  });

  it('설정 저장 실패는 동작이 둘이라 글만, urgent', () => {
    expect(speech({ which: 'settings' })).toEqual({ key: 'settings', text: t('banner.settingsError'), urgent: true });
  });

  it('웹 구성요소 미달은 제목만', () => {
    expect(speech({ which: 'engine' })).toEqual({ key: 'engine', text: t('engine.old.title'), urgent: false });
  });

  it('B1: 개수가 줄어도 key가 같아 다시 읽지 않는다', () => {
    const a = speech({ which: 'interrupted', resumableCount: 3 });
    const b = speech({ which: 'interrupted', resumableCount: 2, resumeLabel: t('banner.resumeAll') });
    expect(a?.key).toBe('interrupted');
    expect(b?.key).toBe(a?.key);
    expect(a).toMatchObject({
      text: noticeSpeech(t('banner.resumable', { n: 3 }), t('banner.resumeAll')),
      urgent: false,
    });
  });
});

describe('AppBanners 낭독(ADR-0033)', () => {
  let say: ReturnType<typeof vi.spyOn>;
  let alert: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    say = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    alert = vi.spyOn(announcer, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    say.mockRestore();
    alert.mockRestore();
    cleanup();
  });

  it('B1: 뜰 때 한 번 읽고(‘모두 이어서 다운로드’ 포함) 개수가 줄어도 다시 읽지 않는다', async () => {
    await loadJobs([job(1, { status: 'interrupted' }), job(2, { status: 'interrupted' })]);
    render(AppBanners);
    await tick();
    expect(say).toHaveBeenCalledTimes(1);
    expect(say.mock.calls[0][0]).toContain('‘모두 이어서 다운로드’');
    await loadJobs([job(1, { status: 'interrupted' })]);
    await tick();
    expect(say).toHaveBeenCalledTimes(1);
  });

  it('설정 저장 실패는 assertive로 읽는다', async () => {
    settings.saveError = appError('io');
    render(AppBanners);
    await tick();
    expect(alert).toHaveBeenCalledExactlyOnceWith(t('banner.settingsError'));
    expect(say).not.toHaveBeenCalled();
  });

  it('배너가 사라졌다 같은 배너가 다시 뜨면 다시 읽는다', async () => {
    settings.saveError = appError('io');
    render(AppBanners);
    await tick();
    settings.saveError = null;
    await tick();
    settings.saveError = appError('io');
    await tick();
    expect(alert).toHaveBeenCalledTimes(2);
  });

  it('업데이트 다운로드 중: 25% 문턱을 넘을 때만 읽고, 읽는 숫자는 그 순간 화면 값이다(DC-57)', async () => {
    update.available = info('0.2.0');
    update.installVersion = '0.2.0';
    update.phase = 'downloading';
    update.total = 100;
    update.received = 45;
    render(AppBanners);
    await tick();
    const calls = () => say.mock.calls.map((c: unknown[]) => c[0]);
    expect(calls()).toEqual([t('update.downloading', { percent: '45%' })]);
    update.received = 49;
    await tick();
    expect(say).toHaveBeenCalledTimes(1);
    update.received = 60;
    await tick();
    update.received = 70;
    await tick();
    expect(calls()).toEqual([t('update.downloading', { percent: '45%' }), t('update.downloading', { percent: '60%' })]);
  });

  it('T57.2: pct 20 → 60 한 번 갱신이면 라이브 글 숫자 = 60, 61 → 70이면 라이브 글 그대로(60)', async () => {
    update.available = info('0.2.0');
    update.installVersion = '0.2.0';
    update.phase = 'downloading';
    update.total = 100;
    update.received = 20;
    render(AppBanners);
    await tick();
    // 라이브로 읽힌 마지막 글(상주 LiveAnnouncer, 배너 노드 안에는 라이브 영역이 없다: DC-64 진행 막대와 함께 옮겼다)
    const live = () => String(say.mock.calls.at(-1)?.[0] ?? '');
    expect(live()).toContain('20%');
    update.received = 60;
    await tick();
    expect(live()).toContain('60%');
    update.received = 61;
    await tick();
    expect(live()).toContain('60%');
    update.received = 70;
    await tick();
    expect(live()).toContain('60%');
    expect(bannerText()).toHaveTextContent(t('update.downloading', { percent: '70%' }));
    // 크기를 모르면 100MB 문턱: 처음 값 그대로, 문턱을 넘으면 그 순간 화면 값
    update.phase = 'installing';
    await tick();
    update.phase = 'downloading';
    update.total = null;
    update.received = 50_000_000;
    await tick();
    const first = live();
    update.received = 90_000_000;
    await tick();
    expect(live()).toBe(first);
    update.received = 130_000_000;
    await tick();
    expect(live()).not.toBe(first);
    expect(bannerText()).toHaveTextContent(live());
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// UI 개편 M14(DC-64·DC-65·DC-66·DC-04·DC-33·DC-63)
// ─────────────────────────────────────────────────────────────────────────────

const progressbar = () => document.querySelectorAll('[data-banner-slot] [role="progressbar"]');

describe('T64.1~T64.3(DC-64 ①): 다운로드 중·설치 중 배너의 진행 막대와 막힌 [지금 업데이트]', () => {
  it('T64.1: 다운로드 중·설치 중 막대 정확히 1, 다운로드 중 → 설치 중 같은 노드, 이름 있음', async () => {
    update.available = info('0.2.0');
    update.installVersion = '0.2.0';
    update.phase = 'downloading';
    update.total = 200;
    update.received = 90;
    render(AppBanners);
    await tick();
    expect(progressbar()).toHaveLength(1);
    const bar = progressbar()[0] as HTMLElement;
    const nameId = bar.getAttribute('aria-labelledby')!;
    expect(document.getElementById(nameId)?.textContent).toBe(keepSepWithPrev(t('update.downloading', { percent: '45%' })));
    update.phase = 'installing';
    await tick();
    expect(progressbar()).toHaveLength(1);
    expect(progressbar()[0]).toBe(bar);
    expect(document.getElementById(nameId)?.textContent).toBe(t('update.installing'));
    update.phase = 'idle';
    await tick();
    expect(progressbar()).toHaveLength(0);
  });

  it('T64.2: 총량 앎 → now = 화면 퍼센트 정수·valuetext 없음, 총량 모름·설치 중 → now 없음·valuetext = 화면 글', async () => {
    update.available = info('0.2.0');
    update.installVersion = '0.2.0';
    update.phase = 'downloading';
    update.total = 200;
    update.received = 91;
    render(AppBanners);
    await tick();
    const bar = progressbar()[0] as HTMLElement;
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '45');
    expect(bar).not.toHaveAttribute('aria-valuetext');
    update.total = null;
    update.received = 2048;
    await tick();
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(bar).toHaveAttribute('aria-valuetext', t('update.downloading', { percent: '2.05KB' }));
    update.phase = 'installing';
    await tick();
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(bar).toHaveAttribute('aria-valuetext', t('update.installing'));
  });

  it('T64.3: 회전·aria-busy 0, [지금 업데이트] = 같은 노드·aria-disabled·describedby = 진행 글 id, [×] 0, 눌러도 설치 안 함', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateInstall).mockImplementation(() => new Promise(() => {}));
    update.available = info('0.2.0');
    render(AppBanners);
    const btn = screen.getByRole('button', { name: t('update.install') });
    await user.click(btn);
    update.phase = 'downloading';
    update.total = 100;
    update.received = 10;
    await tick();
    const slot = document.querySelector('[data-banner-slot]') as HTMLElement;
    expect(screen.getByRole('button', { name: t('update.install') })).toBe(btn);
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    expect(btn.textContent?.trim()).toBe(t('update.install'));
    expect(slot.querySelector('svg.spinner, .spinner')).toBeNull();
    expect(slot.querySelector('[aria-busy="true"]')).toBeNull();
    const desc = btn.getAttribute('aria-describedby')!;
    expect(document.getElementById(desc)?.textContent).toBe(keepSepWithPrev(t('update.downloading', { percent: '10%' })));
    expect(within(slot).queryByRole('button', { name: t('common.close') })).toBeNull();
    await user.click(btn);
    expect(api.updateInstall).toHaveBeenCalledTimes(1);
  });

  it('T64.8: 5초 뒤 배너 안 무한 반복 애니메이션 0(설치 중 값 모름 막대는 정지 무늬)', async () => {
    update.available = info('0.2.0');
    update.installVersion = '0.2.0';
    update.phase = 'installing';
    render(AppBanners);
    await tick();
    const slot = document.querySelector('[data-banner-slot]') as HTMLElement;
    expect(slot.querySelector('svg.spinner')).toBeNull();
    for (const el of slot.querySelectorAll('*')) {
      expect(getComputedStyle(el).animationIterationCount).not.toBe('infinite');
    }
  });
});

describe('T64.4·T64.5·T64.6·T64.9(DC-64 ②)', () => {
  it('T64.5: 새 버전 배너 동작 = [지금 업데이트] 1 + [×] 1, [×] 뒤 같은 실행 0', async () => {
    const user = userEvent.setup();
    update.available = info('0.2.0');
    render(AppBanners);
    const slot = document.querySelector('[data-banner-slot]') as HTMLElement;
    const names = within(slot).getAllByRole('button').map((b) => b.textContent?.trim() || b.getAttribute('aria-label'));
    expect(names).toEqual([t('update.install'), t('common.close')]);
    await user.click(within(slot).getByRole('button', { name: t('common.close') }));
    expect(document.querySelector('[data-banner-slot]')).toBeNull();
    update.available = info('0.2.0');
    await tick();
    expect(document.querySelector('[data-banner-slot]')).toBeNull();
  });

  it('T64.6: 결과 줄 available → [지금 업데이트] 1, 누르면 install 1회, 진행 글 = 배너 진행 글, 결과 줄 라이브 영역에 진행 글 없음(T64.4)', async () => {
    const user = userEvent.setup();
    auth.apply(authDto('signedIn'));
    vi.mocked(api.updateInstall).mockImplementation(() => new Promise(() => {}));
    vi.mocked(api.updateCheck).mockResolvedValueOnce({ result: 'available', info: info('0.2.0') });
    render(SettingsView);
    render(AppBanners);
    await user.click(screen.getByRole('button', { name: t('settings.about.checkUpdate') }));
    const line = await waitFor(() => document.querySelector('[data-about-update]') as HTMLElement);
    const btn = within(line).getByRole('button', { name: t('update.install') });
    await user.click(btn);
    expect(api.updateInstall).toHaveBeenCalledTimes(1);
    update.phase = 'downloading';
    update.total = 100;
    update.received = 33;
    await tick();
    const aboutText = document.getElementById(btn.getAttribute('aria-describedby')!)?.textContent;
    const bannerBar = progressbar()[0] as HTMLElement;
    const bannerTextNow = document.getElementById(bannerBar.getAttribute('aria-labelledby')!)?.textContent;
    expect(aboutText).toBe(keepSepWithPrev(t('update.downloading', { percent: '33%' })));
    expect(aboutText).toBe(bannerTextNow);
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    const status = document.querySelector('.status[role="status"]') as HTMLElement;
    expect(status.textContent).not.toContain('33%');
  });

  it('T64.9: 배너 자리는 열의 첫 요소 하나(화면과 무관하게 같은 자리 컴포넌트)', async () => {
    update.available = info('0.2.0');
    const { container } = render(AppBanners);
    const slots = container.querySelectorAll('[data-banner-slot]');
    expect(slots).toHaveLength(1);
    expect(container.firstElementChild?.hasAttribute('data-banner-slot') || container.querySelector(':scope > [data-banner-slot]')).toBeTruthy();
  });
});

describe('T65.2(DC-65 R65-1·R65-2·R65-5): 실패 배너는 해결 동작이 늘 있고 [업데이트 확인]은 같은 노드에서 이어진다', () => {
  it('M65-1: 동작 없는 warning 분기 0 — failed·untrusted × available 유무 모두 ✕ 아닌 단추 ≥ 1, 글에 URL·16진 코드 0', () => {
    for (const failure of ['failed', 'untrusted'] as const) {
      for (const avail of [info('0.2.0'), null]) {
        update.reset();
        update.available = avail;
        update.failure = failure;
        const { unmount, container } = render(AppBanners);
        const btns = within(container).getAllByRole('button').filter((b) => b.getAttribute('aria-label') !== t('common.close') && b.textContent?.trim() !== '');
        expect(btns.length, `${failure}/${avail ? 'avail' : 'none'}`).toBeGreaterThanOrEqual(1);
        expect(container.textContent).not.toMatch(/https?:|0x[0-9a-f]+/i);
        unmount();
      }
    }
  });

  it('R65-5: untrusted에서 [업데이트 확인] → 확인 중 다시 눌러도 한 번, 새 버전이면 같은 단추 노드가 [지금 업데이트]로 남고 포커스 유지', async () => {
    const user = userEvent.setup();
    let resolve: (v: { result: 'available'; info: UpdateInfoDto }) => void = () => {};
    vi.mocked(api.updateCheck).mockImplementation(() => new Promise((r) => (resolve = r)));
    update.failure = 'untrusted';
    render(AppBanners);
    const btn = screen.getByRole('button', { name: t('settings.about.checkUpdate') });
    await user.click(btn);
    await user.click(btn);
    expect(api.updateCheck).toHaveBeenCalledTimes(1);
    expect(btn).toHaveAttribute('aria-disabled', 'true');
    resolve({ result: 'available', info: info('0.3.0') });
    await waitFor(() => expect(screen.getByText(t('update.banner', { version: '0.3.0' }))).toBeInTheDocument());
    expect(screen.getByRole('button', { name: t('update.install') })).toBe(btn);
    expect(btn).toHaveFocus();
  });

  it('R65-5: 같은 결과(untrusted)면 배너가 남고 한 번 다시 읽는다, 최신이면 배너가 사라지고 토스트 한 줄', async () => {
    const user = userEvent.setup();
    const say = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const alert = vi.spyOn(announcer, 'alert').mockImplementation(() => {});
    update.failure = 'untrusted';
    render(AppBanners);
    await tick();
    expect(alert).toHaveBeenCalledTimes(1);
    vi.mocked(api.updateCheck).mockResolvedValueOnce({ result: 'untrusted' });
    await user.click(screen.getByRole('button', { name: t('settings.about.checkUpdate') }));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: t('settings.about.checkUpdate') })).toHaveFocus();
    update.failure = 'failed';
    await tick();
    vi.mocked(api.updateCheck).mockResolvedValueOnce({ result: 'upToDate' });
    await user.click(screen.getByRole('button', { name: t('settings.about.checkUpdate') }));
    await waitFor(() => expect(document.querySelector('[data-banner-slot]')).toBeNull());
    expect(toasts.items.map((i) => i.message)).toContain(t('settings.about.upToDate'));
    say.mockRestore();
    alert.mockRestore();
  });
});

describe('T66.1·T66.5(DC-66 ①): 엔진 경고 배너', () => {
  afterEach(() => {
    engine.old = false;
    engine.dismissed = false;
  });

  it('T66.1: 동작 = 도움말 링크 하나(이름 = helpLinkLabel(engine)), OS 세 갈래 문장', async () => {
    const { helpLinkLabel } = await import('../../copy/errors');
    const { engineFixText } = await import('../../platform');
    engine.old = true;
    render(AppBanners);
    const slot = document.querySelector('[data-banner-slot]') as HTMLElement;
    expect(slot).toHaveAttribute('data-banner-kind', 'engine');
    expect(within(slot).getAllByRole('link').map((a) => a.textContent?.trim())).toEqual([helpLinkLabel('engine')]);
    const fixes = (['windows', 'macos', 'linux'] as const).map((os) => engineFixText(os));
    expect(new Set(fixes).size).toBe(3);
    for (const f of fixes) expect(f).not.toMatch(/\b(apt|dnf|pacman|zypper|sudo)\b/);
  });

  it('T66.5: 닫으면 같은 실행 동안 0', async () => {
    const user = userEvent.setup();
    engine.old = true;
    render(AppBanners);
    await user.click(screen.getByRole('button', { name: t('common.close') }));
    expect(document.querySelector('[data-banner-slot]')).toBeNull();
    engine.old = true;
    await tick();
    expect(document.querySelector('[data-banner-slot]')).toBeNull();
  });
});

describe('DC-04 오프라인 배너', () => {
  const offline = (since = 100) => auth.apply({ ...authDto('signedIn'), channelId: 'a1', offline: { since, graceUntil: 1_767_582_000 } });

  it('R04-3: warning·[다시 연결] 1·✕ 1, ✕ 뒤 같은 오프라인 0, 다시 오프라인(시작 시각 다름) 1', async () => {
    const user = userEvent.setup();
    offline();
    render(AppBanners);
    const slot = document.querySelector('[data-banner-slot]') as HTMLElement;
    expect(slot).toHaveAttribute('data-banner-kind', 'offline');
    expect(slot.querySelector('.notice-banner')).toHaveClass('tone-warning');
    expect(within(slot).getAllByRole('button').map((b) => b.textContent?.trim() || b.getAttribute('aria-label'))).toEqual([t('auth.reconnect'), t('common.close')]);
    await user.click(within(slot).getByRole('button', { name: t('common.close') }));
    expect(document.querySelector('[data-banner-slot]')).toBeNull();
    offline();
    await tick();
    expect(document.querySelector('[data-banner-slot]')).toBeNull();
    auth.apply({ ...authDto('signedIn'), channelId: 'a1' });
    await tick();
    offline(300);
    await tick();
    expect(document.querySelector('[data-banner-kind="offline"]')).not.toBeNull();
  });

  it('T04.2: 처음 보일 때 say 1·alert 0, 60초 × 3 동안 추가 0', async () => {
    const { clock } = await import('../../stores/clock.svelte');
    vi.useFakeTimers({ now: Date.UTC(2026, 0, 2, 3) });
    const stop = clock.start();
    const say = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const alert = vi.spyOn(announcer, 'alert').mockImplementation(() => {});
    try {
      offline();
      render(AppBanners);
      await tick();
      expect(say).toHaveBeenCalledTimes(1);
      expect(alert).not.toHaveBeenCalled();
      for (let i = 0; i < 3; i++) await vi.advanceTimersByTimeAsync(60_000);
      expect(say).toHaveBeenCalledTimes(1);
    } finally {
      stop();
      vi.useRealTimers();
      say.mockRestore();
      alert.mockRestore();
    }
  });

  it('T04.1 표: 오프라인 ∧ B1 → 오프라인, B4 실패가 오프라인보다 먼저', async () => {
    await loadJobs([job(1, { status: 'interrupted' })]);
    offline();
    const { unmount } = render(AppBanners);
    expect(document.querySelector('[data-banner-slot]')).toHaveAttribute('data-banner-kind', 'offline');
    unmount();
    update.failure = 'failed';
    render(AppBanners);
    expect(document.querySelector('[data-banner-slot]')).toHaveAttribute('data-banner-kind', 'updateFailed');
  });
});

describe('T33.1(DC-33 ②): B1 라벨 = 보이는 글자, n=1 [이어서 다운로드]·n≥2 [모두 이어서 다운로드], 누르는 동안 n이 줄어도 라벨 그대로', () => {
  it('n = 1·2 라벨과 낭독', async () => {
    const say = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    await loadJobs([job(1, { status: 'interrupted' })]);
    const { unmount } = render(AppBanners);
    await tick();
    expect(screen.getByRole('button', { name: t('action.resume') }).textContent?.trim()).toBe(t('action.resume'));
    expect(screen.getByText(t('banner.resumable', { n: 1 }))).toBeInTheDocument();
    expect(say.mock.calls.at(-1)?.[0]).toBe(noticeSpeech(t('banner.resumable', { n: 1 }), t('action.resume')));
    unmount();
    await loadJobs([job(1, { status: 'interrupted' }), job(2, { status: 'interrupted' })]);
    render(AppBanners);
    await tick();
    expect(screen.getByRole('button', { name: t('banner.resumeAll') })).toBeInTheDocument();
    say.mockRestore();
  });

  it('T33.1 R33-7′: 시도 끝 신호 전(autoResumeSettling)에는 B1이 없고 신호 뒤에 뜬다', async () => {
    settings.info = { autoResumeSettling: true } as never;
    await loadJobs([job(1, { status: 'interrupted' })]);
    render(AppBanners);
    await tick();
    expect(document.querySelector('[data-banner-kind="interrupted"]')).toBeNull();
    jobs.markAutoResumeSettled();
    await tick();
    expect(document.querySelector('[data-banner-kind="interrupted"]')).not.toBeNull();
    settings.info = null;
  });
});

describe('T63.8: TS NOTIFY_BATCH_MS = Rust consts.rs', () => {
  it('값이 같다', async () => {
    const { NOTIFY_BATCH_MS } = await import('../../timing');
    const fs = await import('node:fs');
    // vitest는 app/에서 돈다
    const rs = fs.readFileSync(`${process.cwd()}/../crates/shell/src/consts.rs`, 'utf8');
    const m = /pub const NOTIFY_BATCH_MS: u64 = ([\d_]+);/.exec(rs);
    expect(Number(m![1].replaceAll('_', ''))).toBe(NOTIFY_BATCH_MS);
  });
});

describe('T60.10 표 함수: bannerTone = 화면 톤', () => {
  it('갈래마다 AppBanners가 그리는 톤과 같다', async () => {
    const { bannerTone } = await import('../../banners');
    expect(bannerTone('settings')).toBe('danger');
    expect(bannerTone('updateFailed', 'failed')).toBe('warning');
    expect(bannerTone('updateFailed', 'untrusted')).toBe('danger');
    expect(bannerTone('offline')).toBe('warning');
    expect(bannerTone('engine')).toBe('warning');
    for (const k of ['update', 'interrupted', 'crash'] as const) expect(bannerTone(k)).toBe('info');
  });
});
