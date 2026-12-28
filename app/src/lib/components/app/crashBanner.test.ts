// B6 비정상 종료 안내(f1 F1-M4, DC-F1.4·F1.5·F1.7·F1.9, AF-03·AF-04)와 설정 › 정보 흔적 줄(C-f1-7).
// AC-F1-11(배너 순위 표: B1+B6 → B1, B1 닫음 → B6, B2+B6 → B2, B6+B4 새 버전 → B6. 로그인 화면 행은 app.test.ts),
// AC-F1-14(B6·정보 절 복사 피드백이 같다: 토스트 0, 라벨 2초), [×] = 확인(실패해도 이번 실행은 숨김, 사양 보충 S-2)
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError, AppInfo, CrashNoticeDto, JobDto, SettingsDto, UpdateInfoDto } from '../../bindings';
import { t } from '../../copy/ko';
import { job } from '../../../test/jobFixtures';
import { COPIED_LABEL_MS } from '../../timing';

class FakeChannel {
  onmessage: (e: unknown) => void = () => {};
}

vi.mock('../../api', () => ({
  Channel: FakeChannel,
  subscribeJobs: vi.fn(),
  openAppFolder: vi.fn(),
  acknowledgeCrash: vi.fn(),
  updateInstall: vi.fn(),
  openWebPage: vi.fn(),
}));

const api = await import('../../api');
const { jobs } = await import('../../stores/jobs.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { update } = await import('../../stores/update.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { crash, crashBody, crashBodyAuto } = await import('../../stores/crash.svelte');
const { buildCrashReport, buildAboutReport } = await import('../../report');
const { aboutReportInput } = await import('../../aboutInput');
const { whenText } = await import('../../when');
const { default: AppBanners, bannerSpeech } = await import('./AppBanners.svelte');
const { default: AboutSection } = await import('../settings/AboutSection.svelte');

const AT = 1_767_322_800;
const PANIC: CrashNoticeDto = {
  crash: { exit: 'panic', panickedAt: AT, location: 'crates/shell/src/app.rs:42' },
  acknowledged: false,
  send: 'pending',
  autoEligible: true,
};

const dto = {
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
} satisfies SettingsDto;

const info = (over: Partial<AppInfo> = {}): AppInfo => ({
  version: '0.1.0',
  coreVersion: '0.1.0',
  configDir: '/c',
  dataDir: '/d',
  logDir: '/l',
  defaultDownloadFolder: '/Movies',
  features: { auth: false, crashReport: true },
  legacyCandidate: null,
  crashReportAuto: false,
  crashNotice: PANIC,
  autoResumeSettling: false,
  platform: 'linux',
  osVersion: '6.8.0',
  arch: 'x86_64',
  webviewVersion: null,
  textScale: 'default',
  theme: 'system',
  ...over,
});

const NEW: UpdateInfoDto = { version: '0.2.0', current: '0.1.0', notes: null, pubDate: null };
const appError = (code: AppError['code']): AppError => ({ code, message: code, stage: null, resumable: false, payload: null });

async function loadJobs(list: JobDto[]) {
  vi.mocked(api.subscribeJobs).mockImplementationOnce(async () => list);
  await jobs.start();
  jobs.bannerDismissed = false;
}

const b6 = () => screen.queryByText(t('crash.banner.title'));
const copyButton = () => screen.getByRole('button', { name: t('action.copyReport') });

let writeText: ReturnType<typeof vi.fn>;

/** userEvent.setup()은 자기 클립보드를 navigator에 심으므로 그 뒤에 가짜 writeText를 건다 */
function userWithClipboard() {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText as never);
  return user;
}

beforeEach(async () => {
  vi.mocked(api.acknowledgeCrash).mockReset();
  vi.mocked(api.acknowledgeCrash).mockResolvedValue(null);
  writeText = vi.fn().mockResolvedValue(undefined);
  update.reset();
  auth.reset();
  await toasts.clear();
  settings.saveError = null;
  settings.dto = { ...dto };
  settings.info = info();
  crash.dismissed = false;
  await loadJobs([]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('B6 모양(DC-F1.4, M-1 톤 info)', () => {
  it('제목·본문(가) + [문제 보고용 정보 복사] + [×], 톤 info, 이어받기 단추 없음', () => {
    render(AppBanners);
    expect(b6()).toBeInTheDocument();
    expect(screen.getByText(t('crash.banner.body.local'))).toBeInTheDocument();
    const banner = document.querySelector('.notice-banner') as HTMLElement;
    expect(banner).toHaveClass('tone-info');
    // Tab 순서: 복사 → [×](보내기 단추는 F2-M4). 동작 수는 [×] 포함 3 이하
    expect(within(banner).getAllByRole('button')).toEqual([copyButton(), screen.getByRole('button', { name: t('common.close') })]);
    expect(screen.queryByRole('button', { name: t('banner.resumeAll') })).toBeNull();
  });

  it('자동 보내기가 켜져 있으면 본문 (나)', () => {
    settings.info = info({ crashReportAuto: true });
    render(AppBanners);
    expect(screen.getByText(t('crash.banner.body.auto'))).toBeInTheDocument();
    expect(screen.queryByText(t('crash.banner.body.local'))).toBeNull();
  });

  // 리뷰 D1(구현 중 변경 171): 본문은 설정이 아니라 이 기록의 송신 사실과 맞아야 한다(C-f1-2 "보내지 않았다는/보냈다는 사실")
  // E-13(개정 25 ②): 보냈고 자동 꺼짐이면 셋째 값 '보냈어요'. 미정·실패는 (가)·(나) 그대로
  describe('본문 갈래 = 송신 사실(C-f1-2, 리뷰 D1, E-13)', () => {
    const rows: [string, CrashNoticeDto['send'], boolean, boolean, 'auto' | 'local' | 'sent'][] = [
      // 설명, 송신 상태, autoEligible, 자동 켬, 본문
      ['자동 꺼짐·미정', 'pending', true, false, 'local'],
      ['자동 켬·자동 대기', 'pending', true, true, 'auto'],
      ['자동 켬·자동 재시도 대기', 'failed', true, true, 'auto'],
      ['자동 꺼짐·이번 건만 보냄(D10) 또는 보낸 뒤 스위치를 끔', 'sent', false, false, 'sent'],
      ['자동 켬·보냄', 'sent', false, true, 'auto'],
      ['안 보냄 고른 뒤 자동을 켬', 'declined', false, true, 'local'],
      ['자동 켬·실패 상한을 넘음', 'failed', false, true, 'local'],
      ['자동 켬·이번 건 고른 뒤 대기(no_auto) 또는 Worker 없는 빌드', 'pending', false, true, 'local'],
      ['자동 꺼짐·건별 실패', 'failed', false, false, 'local'],
    ];
    it.each(rows)('%s → %s', (_name, send, autoEligible, auto, want) => {
      expect(crashBody({ send, autoEligible }, auto)).toBe(want);
      // (나) 판정 함수는 송신 사실 그대로(보냄 = 참), 셋째 값은 그 위에서 가른다
      expect(crashBodyAuto({ send, autoEligible }, auto)).toBe(want !== 'local');
      settings.info = info({ crashReportAuto: auto, crashNotice: { ...PANIC, send, autoEligible } });
      const r = render(AppBanners);
      expect(screen.getByText(t(`crash.banner.body.${want}`))).toBeInTheDocument();
      for (const other of (['local', 'auto', 'sent'] as const).filter((k) => k !== want)) {
        expect(screen.queryByText(t(`crash.banner.body.${other}`))).toBeNull();
      }
      r.unmount();
    });
  });

  it('기록 없음·확인한 기록 → B6 없음(빈 상태)', () => {
    settings.info = info({ crashNotice: null });
    const r = render(AppBanners);
    expect(b6()).toBeNull();
    r.unmount();
    settings.info = info({ crashNotice: { ...PANIC, acknowledged: true } });
    render(AppBanners);
    expect(b6()).toBeNull();
  });

  it('낭독: 제목 + 본문, 동작 이름은 읽지 않는다', () => {
    const s = bannerSpeech({ which: 'crash', updateVersion: '', updateStatus: null, updateFailure: null, updateFailedAction: '', updateRecheck: 0, resumableCount: 0, resumeLabel: '', offlineText: '', crashBody: 'local' });
    expect(s).toEqual({ key: 'crash:local', text: `${t('crash.banner.title')}. ${t('crash.banner.body.local')}`, urgent: false });
    expect(s?.text).not.toContain(t('action.copyReport'));
    // E-13 낭독: '지난번에 앱이 갑자기 꺼졌어요. 이 기록을 관리자에게 보냈어요.'
    const sent = bannerSpeech({ which: 'crash', updateVersion: '', updateStatus: null, updateFailure: null, updateFailedAction: '', updateRecheck: 0, resumableCount: 0, resumeLabel: '', offlineText: '', crashBody: 'sent' });
    expect(sent?.text).toBe(`${t('crash.banner.title')}. ${t('crash.banner.body.sent')}`);
  });
});

describe('AC-F1-11 배너 순위', () => {
  it('B1 + B6 → B1, B1을 닫으면 B6', async () => {
    auth.apply({ state: 'disabled', channelId: null, channelName: null, reason: null, pending: null, offline: null, verifiedAt: null, canReconnect: false, isAdmin: false, delegatedChannels: [], delegationsCheckedAt: null });
    await loadJobs([job(1, { status: 'interrupted' }), job(2, { status: 'interrupted' })]);
    render(AppBanners);
    expect(screen.getByText(t('banner.resumable', { n: 2 }))).toBeInTheDocument();
    expect(b6()).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: t('common.close') }));
    expect(await screen.findByText(t('crash.banner.title'))).toBeInTheDocument();
    // B1 [×]는 B6를 확인하지 않는다
    expect(api.acknowledgeCrash).not.toHaveBeenCalled();
  });

  it('B2 + B6 → B2', () => {
    settings.saveError = appError('settings');
    render(AppBanners);
    expect(screen.getByText(t('banner.settingsError'))).toBeInTheDocument();
    expect(b6()).toBeNull();
  });

  it('B6 + B4 새 버전 → B6, B6를 닫으면 B4', async () => {
    update.available = NEW;
    render(AppBanners);
    expect(b6()).toBeInTheDocument();
    expect(screen.queryByText(t('update.banner', { version: '0.2.0' }))).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: t('common.close') }));
    expect(await screen.findByText(t('update.banner', { version: '0.2.0' }))).toBeInTheDocument();
  });
});

describe('B6 [×] = 확인(DC-F1.5, AF-04)', () => {
  it('누르면 사라지고 acknowledge_crash를 한 번 부른다', async () => {
    render(AppBanners);
    await userEvent.setup().click(screen.getByRole('button', { name: t('common.close') }));
    expect(b6()).toBeNull();
    expect(api.acknowledgeCrash).toHaveBeenCalledTimes(1);
  });

  it('확인 쓰기가 실패해도 이번 실행 동안은 숨기고 토스트도 없다(사양 보충 S-2)', async () => {
    vi.mocked(api.acknowledgeCrash).mockRejectedValue(appError('io'));
    render(AppBanners);
    await userEvent.setup().click(screen.getByRole('button', { name: t('common.close') }));
    await tick();
    expect(b6()).toBeNull();
    expect(crash.showBanner).toBe(false);
    expect(toasts.current).toBeNull();
  });

  it('복사는 확인이 아니다: 복사 뒤에도 B6가 남고 acknowledge_crash 0', async () => {
    render(AppBanners);
    await userEvent.setup().click(copyButton());
    expect(b6()).toBeInTheDocument();
    expect(api.acknowledgeCrash).not.toHaveBeenCalled();
  });
});

describe('B6 복사(DC-F1.6·F1.7)', () => {
  it('클립보드 = buildCrashReport 출력(kind: crash), 토스트 0', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-02T03:04:05Z') });
    render(AppBanners);
    await userWithClipboard().click(copyButton());
    expect(writeText).toHaveBeenCalledExactlyOnceWith(buildCrashReport(PANIC.crash, settings.info, new Date()));
    expect((writeText.mock.calls[0][0] as string).startsWith('kind: crash\n')).toBe(true);
    expect(toasts.current).toBeNull();
  });

  it('복사에 실패하면 toast.copyFailed.report(danger), 라벨은 그대로', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(AppBanners);
    await userWithClipboard().click(copyButton());
    expect(toasts.current?.message).toBe(t('toast.copyFailed.report'));
    expect(toasts.current?.kind).toBe('danger');
    expect(copyButton().querySelector('.off')?.textContent).toBe(t('action.copied'));
  });
});

/** 라벨 전환 칸에서 지금 보이는 라벨(안 보이는 쪽은 `.off`) */
function shownLabel(btn: HTMLElement): string {
  const spans = [...btn.querySelectorAll('.label-swap > span')];
  return spans.find((s) => !s.classList.contains('off'))?.textContent ?? '';
}

describe('AC-F1-14 B6와 정보 절의 복사 피드백이 같다', () => {
  it.each(['B6', '정보 절'] as const)('%s: 라벨이 "복사했어요"로 바뀌고 COPIED_LABEL_MS 뒤 돌아온다, 토스트 0', async (where) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    if (where === 'B6') render(AppBanners);
    else render(AboutSection, { onerror: () => {} });
    const btn = copyButton();
    expect(shownLabel(btn)).toBe(t('action.copyReport'));
    await user.click(btn);
    await tick();
    expect(shownLabel(btn)).toBe(t('action.copied'));
    expect(toasts.current).toBeNull();
    vi.advanceTimersByTime(COPIED_LABEL_MS - 50);
    await tick();
    expect(shownLabel(btn)).toBe(t('action.copied'));
    vi.advanceTimersByTime(100);
    await tick();
    expect(shownLabel(btn)).toBe(t('action.copyReport'));
    expect(toasts.current).toBeNull();
  });
});

describe('설정 › 정보 흔적 줄(C-f1-7, DC-F1.4·F3.4)', () => {
  it('기록이 있으면 시각 한 줄, 확인한 뒤에도 남는다', () => {
    settings.info = info({ crashNotice: { ...PANIC, acknowledged: true } });
    render(AboutSection, { onerror: () => {} });
    expect(screen.getByText(t('crash.trace', { time: whenText(AT, Date.now()) }))).toBeInTheDocument();
  });

  it('unknown 종류는 감지 시각을 쓴다', () => {
    settings.info = info({ crashNotice: { ...PANIC, crash: { exit: 'unknown', detectedAt: AT + 3600 } } });
    render(AboutSection, { onerror: () => {} });
    expect(screen.getByText(t('crash.trace', { time: whenText(AT + 3600, Date.now()) }))).toBeInTheDocument();
  });

  it('기록이 없으면 줄도 없고 진단 본문에 크래시 줄도 없다', () => {
    settings.info = info({ crashNotice: null });
    render(AboutSection, { onerror: () => {} });
    expect(document.querySelector('.crash-trace')).toBeNull();
    expect(buildAboutReport(aboutReportInput())).not.toContain('exit:');
  });

  it('기록이 있으면 정보 절 복사(진단 본문)에 크래시 줄이 실린다', () => {
    const body = buildAboutReport(aboutReportInput());
    expect(body).toContain('exit: panic');
    expect(body).toContain('location: crates/shell/src/app.rs:42');
  });
});
