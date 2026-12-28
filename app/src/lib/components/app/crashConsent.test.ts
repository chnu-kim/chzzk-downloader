// D10 크래시 보고 동의·B6 [관리자에게 보내기…]·설정 › 정보 자동 보내기 스위치(f2 F2-M4, DC-F2.4·F2.5·F2.9, DC-67 67.4).
// AC-F2-16(D10 role alertdialog·describedby 대상 1개 문단(자손 ul·ol·input·details·a 0)·확인란 해제·네 항목 키, 스위치 켬 → D10 →
// 동의 → 켜짐 / 취소 → 꺼짐 유지), AC-F2-17(채움 1·DOM 마지막 = [보내지 않기]·첫 포커스·Enter·Esc = 보내지 않기, 뒤 B6 보내기
// 단추 0), AC-F2-18(Worker 없는 빌드: C-f1-10·스위치·D10 요소 0), AC-F1-12 뒷부분(D10 선택 뒤 B6 남고 보내기 단추 0),
// 사양 보충 S-4(연 단추가 사라지면 B6 복사 단추로), C-f2-4 날수 = Worker 상수, 도움말 인용 = 앱 글자(carryover F2-M2 D7).
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppInfo, CrashNoticeDto, CrashReportDecision, SettingsDto } from '../../bindings';
import { t, ko } from '../../copy/ko';
import { errorCopy } from '../../copy/errors';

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
  resolveCrashReport: vi.fn(),
  crashReportPreview: vi.fn(),
  appInfo: vi.fn(),
}));

const api = await import('../../api');
const { jobs } = await import('../../stores/jobs.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { update } = await import('../../stores/update.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { crash, CRASH_KEEP_DAYS } = await import('../../stores/crash.svelte');
const { default: AppBanners } = await import('./AppBanners.svelte');
const { default: CrashConsentDialog } = await import('./CrashConsentDialog.svelte');
const { default: AboutSection } = await import('../settings/AboutSection.svelte');

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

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
  features: { auth: true, crashReport: true },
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

/** 셸 `crash_report_preview`가 돌려주는 본문(셸 `report_body` 모양, 기록이 없으면 null) */
const BODY = '{"format":1,"appVersion":"0.1.0","os":"linux","osVersion":"6.8.0","arch":"x86_64","kind":"panic","location":"crates/shell/src/app.rs:42"}';

/** 가짜 셸: resolve_crash_report가 셸처럼 설정·기록을 바꾸고 app_info가 그것을 돌려준다(가짜 백엔드 e2e/mock과 같은 규칙) */
let shell: AppInfo;
const calls = () => vi.mocked(api.resolveCrashReport).mock.calls.map((c) => c[0]);

beforeEach(async () => {
  shell = info();
  vi.mocked(api.acknowledgeCrash).mockReset().mockResolvedValue(null);
  vi.mocked(api.openWebPage).mockReset().mockResolvedValue(undefined);
  vi.mocked(api.appInfo).mockReset().mockImplementation(async () => structuredClone(shell));
  vi.mocked(api.crashReportPreview).mockReset().mockImplementation(async () => (shell.crashNotice ? BODY : null));
  vi.mocked(api.resolveCrashReport)
    .mockReset()
    .mockImplementation(async (d: CrashReportDecision) => {
      if (d.kind === 'off') shell.crashReportAuto = false;
      else if (d.kind === 'auto' ? d.send : d.send && d.autoFuture) shell.crashReportAuto = true;
      if (d.kind === 'once' && shell.crashNotice) {
        shell.crashNotice = !d.send
          ? { ...shell.crashNotice, send: 'declined', autoEligible: false }
          : d.autoFuture
            ? shell.crashNotice
            : { ...shell.crashNotice, autoEligible: false };
      }
      return { crashReportAuto: shell.crashReportAuto };
    });
  vi.mocked(api.subscribeJobs).mockImplementation(async () => []);
  update.reset();
  auth.reset();
  await toasts.clear();
  await jobs.start();
  settings.saveError = null;
  settings.dto = { ...dto };
  settings.info = structuredClone(shell);
  crash.dismissed = false;
  crash.decided = false;
  crash.consent = null;
  crash.preview = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const banner = () => document.querySelector('[data-banner-kind="crash"] .notice-banner') as HTMLElement;
const review = () => screen.queryByRole('button', { name: t('crash.review') });
const dialog = () => screen.queryByRole('alertdialog');
const consentKeys = ['crash.consent.purpose', 'crash.consent.items', 'crash.consent.retention', 'crash.consent.optional', 'crash.consent.withdraw'] as const;

function renderHome() {
  render(AppBanners);
  render(CrashConsentDialog);
}

async function openOnce(user: ReturnType<typeof userEvent.setup>) {
  await user.click(review()!);
  const d = await screen.findByRole('alertdialog', { name: t('crash.consent.title') });
  await waitFor(() => expect(within(d).getByRole('button', { name: t('crash.consent.dontSend') })).toHaveFocus());
  return d;
}

describe('C-f1-10 [관리자에게 보내기…] 조건(F1 (3): Worker 있는 빌드 ∧ 자동 꺼짐 ∧ 미정)', () => {
  const rows: [string, Partial<AppInfo>, Partial<CrashNoticeDto>, boolean][] = [
    ['미정·자동 대기열 안·자동 꺼짐·Worker 있음', {}, {}, true],
    ['Worker 없는 빌드(AC-F2-18)', { features: { auth: false, crashReport: true } }, {}, false],
    ['이 OS에서 보낼 수 없음(app.md 구현 중 변경 654)', { features: { auth: true, crashReport: false } }, {}, false],
    ['자동 보내기 켜짐', { crashReportAuto: true }, {}, false],
    ['보냄', {}, { send: 'sent', autoEligible: false }, false],
    ['안 보냄', {}, { send: 'declined', autoEligible: false }, false],
    ['실패', {}, { send: 'failed' }, false],
    ['미정이지만 자동 대기열 밖(이번 건 보내기·철회)', {}, { autoEligible: false }, false],
  ];
  it.each(rows)('%s → %s', (_n, over, rec, want) => {
    settings.info = info({ ...over, crashNotice: { ...PANIC, ...rec } });
    expect(crash.canReview).toBe(want);
    const r = render(AppBanners);
    expect(review() !== null).toBe(want);
    // 동작 수: [×] 포함 3 이하(AF-03), Tab 순서 = 복사 → 보내기 → [×](F1 (1))
    const b = within(banner());
    const want3 = [b.getByRole('button', { name: t('action.copyReport') }), ...(want ? [b.getByRole('button', { name: t('crash.review') })] : []), b.getByRole('button', { name: t('common.close') })];
    expect(b.getAllByRole('button')).toEqual(want3);
    expect(document.querySelector('[data-banner-kind="crash"]')).toHaveAttribute('data-banner-shape', want ? 'info-2-close' : 'info-1-close');
    r.unmount();
  });
});

describe('D10 이번 건 판(AC-F2-16·17, DC-67 67.4)', () => {
  it('alertdialog·aria-modal·제목 이름, describedby = 본문 첫 문단 하나(목록·확인란·펼침·링크 0), 네 항목·철회·링크·확인란(해제)', async () => {
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    expect(d).toHaveAttribute('aria-modal', 'true');
    const ids = (d.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    expect(ids).toHaveLength(1);
    const desc = document.getElementById(ids[0])!;
    expect(desc.tagName).toBe('P');
    expect(desc.textContent).toBe(t('crash.consent.purpose'));
    expect(desc.querySelectorAll('ul, ol, input, details, a, [role="link"]')).toHaveLength(0);
    const body = d.querySelector('.dialog-body')!;
    expect(desc).toBe(body.firstElementChild);
    for (const k of consentKeys) expect(within(d).getByText(k === 'crash.consent.retention' ? t(k, { days: CRASH_KEEP_DAYS }) : t(k))).toBeInTheDocument();
    expect(within(d).getByRole('link', { name: t('auth.privacy') })).toBeInTheDocument();
    const box = within(d).getByRole('checkbox', { name: t('crash.consent.auto') });
    expect(box).not.toBeChecked();
  });

  it('채움 1개 = [보내지 않기] = DOM 마지막·첫 포커스, [보내기]는 neutral, Tab 순서 = 링크 → 확인란 → 펼침 요약 → [보내기] → [보내지 않기]', async () => {
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    const buttons = [...d.querySelectorAll('.actions button')] as HTMLElement[];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([t('crash.consent.send'), t('crash.consent.dontSend')]);
    expect(d.querySelectorAll('.btn-primary')).toHaveLength(1);
    expect(buttons[1]).toHaveClass('btn-primary');
    expect(buttons[0]).not.toHaveClass('tone-danger');
    // 가둠: 마지막([보내지 않기])에서 Tab → 첫 정지(링크)
    await user.tab();
    expect(within(d).getByRole('link', { name: t('auth.privacy') })).toHaveFocus();
    await user.tab();
    expect(within(d).getByRole('checkbox')).toHaveFocus();
    await user.tab();
    expect(d.querySelector('[data-crash-preview] summary')).toHaveFocus();
    await user.tab();
    expect(buttons[0]).toHaveFocus();
    await user.tab();
    expect(buttons[1]).toHaveFocus();
  });

  it('Enter([보내지 않기]) → once send false, B6 남고 보내기 단추 0, 포커스는 B6 복사 단추(S-4)', async () => {
    const user = userEvent.setup();
    renderHome();
    await openOnce(user);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(dialog()).toBeNull());
    expect(calls()).toEqual([{ kind: 'once', send: false, autoFuture: false }]);
    expect(screen.getByText(t('crash.banner.title'))).toBeInTheDocument();
    expect(review()).toBeNull();
    await waitFor(() => expect(within(banner()).getByRole('button', { name: t('action.copyReport') })).toHaveFocus());
    expect(settings.info?.crashNotice?.send).toBe('declined');
    expect(api.acknowledgeCrash).not.toHaveBeenCalled();
  });

  it('Esc = [보내지 않기](M-2): 같은 입력, 보내기 단추 0', async () => {
    const user = userEvent.setup();
    renderHome();
    await openOnce(user);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(dialog()).toBeNull());
    expect(calls()).toEqual([{ kind: 'once', send: false, autoFuture: false }]);
    expect(review()).toBeNull();
  });

  it('[보내기](확인란 해제) → 이번 건만, 자동 꺼진 채', async () => {
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    await user.click(within(d).getByRole('button', { name: t('crash.consent.send') }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(calls()).toEqual([{ kind: 'once', send: true, autoFuture: false }]);
    await waitFor(() => expect(settings.info?.crashNotice?.autoEligible).toBe(false));
    expect(settings.info?.crashReportAuto).toBe(false);
    expect(review()).toBeNull();
    // 보내는 동안(미정)은 (가) 그대로, 셸이 보냄을 쓴 뒤 다시 읽으면 셋째 값 E-13(자동 꺼짐)
    expect(within(banner()).getByText(t('crash.banner.body.local'))).toBeInTheDocument();
    shell.crashNotice = { ...shell.crashNotice!, send: 'sent' };
    await settings.loadInfo();
    await waitFor(() => expect(within(banner()).getByText(t('crash.banner.body.sent'))).toBeInTheDocument());
    expect(within(banner()).queryByText(t('crash.banner.body.auto'))).toBeNull();
  });

  it('[보내기](확인란 체크) → 이 건 + 앞으로 자동(켜짐)', async () => {
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    await user.click(within(d).getByRole('checkbox', { name: t('crash.consent.auto') }));
    await user.click(within(d).getByRole('button', { name: t('crash.consent.send') }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(calls()).toEqual([{ kind: 'once', send: true, autoFuture: true }]);
    await waitFor(() => expect(settings.info?.crashReportAuto).toBe(true));
    expect(review()).toBeNull();
  });

  it('[보내지 않기] 고를 때 확인란 값은 보내지 않는다(보낼 때만 본다), 다시 열면 확인란은 해제', async () => {
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    await user.click(within(d).getByRole('checkbox'));
    await user.click(within(d).getByRole('button', { name: t('crash.consent.dontSend') }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(calls()).toEqual([{ kind: 'once', send: false, autoFuture: false }]);
    crash.openConsent('once');
    await tick();
    expect(await screen.findByRole('checkbox')).not.toBeChecked();
  });

  it('처리방침 링크 = Worker /privacy를 브라우저로(open_web_page 재사용)', async () => {
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    await user.click(within(d).getByRole('link', { name: t('auth.privacy') }));
    expect(api.openWebPage).toHaveBeenCalledWith('privacy');
    expect(dialog()).not.toBeNull();
  });

  it('처리방침 링크가 브라우저를 열지 못하면 링크 아래 인라인 오류 한 줄(토스트 아님), 대화상자는 그대로(F2-M4 리뷰 D4, #347)', async () => {
    const err = { code: 'internal', message: 'no browser', stage: null, resumable: false, payload: null } as const;
    vi.mocked(api.openWebPage).mockRejectedValue(err);
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    await user.click(within(d).getByRole('link', { name: t('auth.privacy') }));
    const alert = await within(d).findByRole('alert');
    expect(alert).toHaveTextContent(errorCopy(err, { place: 'other' }).title);
    expect(alert.closest('.notice-inline')).not.toBeNull();
    // 대화상자 뒤 층의 토스트로 내지 않는다(창을 덮는 대화상자 뒤에 가려진다)
    expect(toasts.items).toEqual([]);
    expect(dialog()).not.toBeNull();
    expect(calls()).toEqual([]);
    // 다시 눌러 열리면 지운다
    vi.mocked(api.openWebPage).mockResolvedValue(undefined);
    await user.click(within(d).getByRole('link', { name: t('auth.privacy') }));
    await waitFor(() => expect(within(d).queryByRole('alert')).toBeNull());
  });

  it('처리방침 링크 실패 인라인 오류는 닫았다 다시 열면 없다(열 때마다 비운다, #347)', async () => {
    const err = { code: 'internal', message: 'no browser', stage: null, resumable: false, payload: null } as const;
    vi.mocked(api.openWebPage).mockRejectedValue(err);
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    await user.click(within(d).getByRole('link', { name: t('auth.privacy') }));
    expect(await within(d).findByRole('alert')).toHaveTextContent(errorCopy(err, { place: 'other' }).title);
    await user.click(within(d).getByRole('button', { name: t('crash.consent.dontSend') }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(toasts.items).toEqual([]);
    shell.crashNotice = { ...PANIC };
    await settings.loadInfo();
    crash.decided = false;
    crash.openConsent('once');
    const again = await screen.findByRole('alertdialog');
    await tick();
    expect(within(again).queryByRole('alert')).toBeNull();
  });

  it('처리방침 링크를 빠르게 두 번: 첫 호출이 늦게 실패하고 둘째가 먼저 성공하면 오류 줄이 붙지 않는다(마지막 호출만, #347 리뷰)', async () => {
    const err = { code: 'internal', message: 'no browser', stage: null, resumable: false, payload: null } as const;
    let rejectFirst!: (e: unknown) => void;
    vi.mocked(api.openWebPage)
      .mockImplementationOnce(() => new Promise<void>((_, rej) => (rejectFirst = rej)))
      .mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    const link = within(d).getByRole('link', { name: t('auth.privacy') });
    await user.click(link);
    await user.click(link);
    expect(api.openWebPage).toHaveBeenCalledTimes(2);
    rejectFirst(err);
    await tick();
    await new Promise((r) => setTimeout(r, 0));
    await tick();
    expect(within(d).queryByRole('alert')).toBeNull();
    expect(toasts.items).toEqual([]);
  });

  it('처리방침 링크 실패가 닫았다 다시 연 뒤에 돌아와도 새 대화상자에 붙지 않는다(#347 리뷰)', async () => {
    const err = { code: 'internal', message: 'no browser', stage: null, resumable: false, payload: null } as const;
    let rejectFirst!: (e: unknown) => void;
    vi.mocked(api.openWebPage).mockImplementationOnce(() => new Promise<void>((_, rej) => (rejectFirst = rej)));
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    await user.click(within(d).getByRole('link', { name: t('auth.privacy') }));
    await user.click(within(d).getByRole('button', { name: t('crash.consent.dontSend') }));
    await waitFor(() => expect(dialog()).toBeNull());
    shell.crashNotice = { ...PANIC };
    await settings.loadInfo();
    crash.decided = false;
    crash.openConsent('once');
    const again = await screen.findByRole('alertdialog');
    await tick();
    rejectFirst(err);
    await tick();
    await new Promise((r) => setTimeout(r, 0));
    await tick();
    expect(within(again).queryByRole('alert')).toBeNull();
    expect(toasts.items).toEqual([]);
  });

  it('결정 쓰기가 실패하면 오류 토스트 한 줄, 기록이 그대로 미정이라 B6 보내기 단추가 돌아온다(F2-M4 리뷰 D3)', async () => {
    const err = { code: 'io', message: 'read-only', stage: null, resumable: false, payload: null } as const;
    vi.mocked(api.resolveCrashReport).mockRejectedValue(err);
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    await user.click(within(d).getByRole('button', { name: t('crash.consent.send') }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(calls()).toEqual([{ kind: 'once', send: true, autoFuture: false }]);
    await waitFor(() => expect(toasts.items.map((i) => [i.message, i.kind])).toEqual([[errorCopy(err, { place: 'other' }).title, 'danger']]));
    expect(settings.info?.crashNotice?.send).toBe('pending');
    await waitFor(() => expect(review()).not.toBeNull());
  });
});

describe("D10 '보낼 내용' 펼침(AC-F2-14 앱 몫, DC-F2.12, E-11)", () => {
  it('기본 접힘(caption·블록 없음) → 요약을 누르면 caption(E-11) → 셸 본문 그대로의 고정폭 블록, 다시 열면 접힘', async () => {
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    expect(api.crashReportPreview).toHaveBeenCalled();
    const det = await waitFor(() => {
      const el = d.querySelector('[data-crash-preview] details') as HTMLDetailsElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    const summary = det.querySelector('summary')!;
    expect(summary.textContent?.trim()).toBe(t('crash.preview.title'));
    expect(det.open).toBe(false);
    expect(within(d).queryByText(t('crash.preview.caption'))).toBeNull();
    expect(d.querySelector('pre')).toBeNull();
    await user.click(summary);
    await waitFor(() => expect(det.open).toBe(true));
    const cap = within(d).getByText(t('crash.preview.caption'));
    const pre = d.querySelector('pre.report-block') as HTMLElement;
    expect(pre.textContent).toBe(BODY);
    // caption은 블록 바로 앞 형제(설명 연결 대신 순서로 읽힌다), 블록은 Tab을 받지 않는다
    expect(cap.nextElementSibling).toBe(pre);
    expect(pre.tabIndex).toBe(-1);
    // 설명(describedby)은 여전히 목적 문단 하나
    expect(d.getAttribute('aria-describedby')?.split(' ')).toHaveLength(1);
    await user.click(within(d).getByRole('button', { name: t('crash.consent.dontSend') }));
    await waitFor(() => expect(dialog()).toBeNull());
    shell.crashNotice = { ...PANIC };
    await settings.loadInfo();
    crash.decided = false;
    crash.openConsent('once');
    const again = await screen.findByRole('alertdialog');
    await waitFor(() => expect(again.querySelector('[data-crash-preview] details')).not.toBeNull());
    expect((again.querySelector('[data-crash-preview] details') as HTMLDetailsElement).open).toBe(false);
  });

  it('펼침 요약 위 Enter는 막지 않고(네이티브 여닫기) [보내지 않기]를 실행하지 않는다(Dialog Enter 규칙의 summary 예외)', async () => {
    const user = userEvent.setup();
    renderHome();
    const d = await openOnce(user);
    const summary = await waitFor(() => {
      const el = d.querySelector('[data-crash-preview] summary') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    // jsdom은 summary의 Enter 활성화를 흉내 내지 않는다: 대화상자가 기본 동작을 막지 않는지를 본다(여닫힘은 웹 E2E가 본다)
    summary.focus();
    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    summary.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    await tick();
    expect(dialog()).not.toBeNull();
    expect(calls()).toEqual([]);
  });

  it('셸이 본문을 주지 않으면(null·실패) 펼침 요소 0, 보내기는 그대로', async () => {
    vi.mocked(api.crashReportPreview).mockResolvedValue(null);
    const user = userEvent.setup();
    renderHome();
    let d = await openOnce(user);
    await tick();
    expect(d.querySelector('[data-crash-preview]')).toBeNull();
    expect(within(d).getByRole('button', { name: t('crash.consent.send') })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(dialog()).toBeNull());
    vi.mocked(api.crashReportPreview).mockRejectedValue(new Error('x'));
    crash.decided = false;
    shell.crashNotice = { ...PANIC };
    await settings.loadInfo();
    crash.openConsent('once');
    d = await screen.findByRole('alertdialog');
    await tick();
    expect(d.querySelector('[data-crash-preview]')).toBeNull();
    expect(toasts.items).toHaveLength(0);
  });

  it('자동 판(스위치에서 연 D10)도 같은 제목의 펼침', async () => {
    renderHome();
    crash.openConsent('auto');
    const d = await screen.findByRole('alertdialog', { name: t('crash.consent.titleAuto') });
    await waitFor(() => expect(d.querySelector('[data-crash-preview] summary')?.textContent?.trim()).toBe(t('crash.preview.title')));
  });
});

describe('설정 › 정보 자동 판 미리 보기(M-4, E-12·E-11)', () => {
  const det = () => document.querySelector('[data-crash-auto-preview] details') as HTMLDetailsElement | null;
  const rows: [string, Partial<AppInfo>, boolean][] = [
    ['기록 있음·자동 켬 → 펼침', { crashReportAuto: true }, true],
    ['기록 있음·보냄·자동 켬 → 펼침(보낸 본문)', { crashReportAuto: true, crashNotice: { ...PANIC, send: 'sent', autoEligible: false } }, true],
    ['자동 꺼짐 → 없음', { crashReportAuto: false }, false],
    ['기록 없음 → 없음', { crashReportAuto: true, crashNotice: null }, false],
    ['Worker 없는 빌드 → 없음', { crashReportAuto: true, features: { auth: false, crashReport: true } }, false],
    ['이 OS에서 보낼 수 없음 → 없음(app.md 구현 중 변경 654)', { crashReportAuto: true, features: { auth: true, crashReport: false } }, false],
  ];
  it.each(rows)('%s', async (_n, over, want) => {
    shell = info(over);
    settings.info = structuredClone(shell);
    render(AboutSection, { onerror: () => {} });
    if (want) {
      await waitFor(() => expect(det()).not.toBeNull());
      expect(det()!.querySelector('summary')?.textContent?.trim()).toBe(t('crash.preview.autoTitle'));
      expect(det()!.open).toBe(false);
      // 흔적 줄 바로 아래(스위치보다 위)
      const trace = document.querySelector('.crash-trace')!;
      expect(trace.nextElementSibling).toHaveAttribute('data-crash-auto-preview');
    } else {
      await tick();
      await tick();
      expect(document.querySelector('[data-crash-auto-preview]')).toBeNull();
    }
  });

  it('열면 caption(E-11 재사용) → 셸 본문 그대로', async () => {
    const user = userEvent.setup();
    shell = info({ crashReportAuto: true });
    settings.info = structuredClone(shell);
    render(AboutSection, { onerror: () => {} });
    await waitFor(() => expect(det()).not.toBeNull());
    await user.click(det()!.querySelector('summary')!);
    await waitFor(() => expect(det()!.open).toBe(true));
    const cap = within(det()!).getByText(t('crash.preview.caption'));
    expect(cap.nextElementSibling?.textContent).toBe(BODY);
  });
});

describe('설정 › 정보 자동 보내기 스위치(C-f2-10·11, S-5, M-5)', () => {
  const sw = () => screen.queryByRole('switch', { name: t('settings.crashReportAuto') });

  function renderAbout() {
    render(AboutSection, { onerror: () => {} });
    render(CrashConsentDialog);
  }

  it('role switch·도움말 describedby, 상태 = AppInfo 유효값', () => {
    settings.info = info({ crashReportAuto: true });
    renderAbout();
    const s = sw()!;
    expect(s).toHaveAttribute('aria-checked', 'true');
    const help = document.getElementById(s.getAttribute('aria-describedby')!);
    expect(help?.textContent).toBe(t('settings.crashReportAuto.help'));
  });

  it('켬 → D10 자동 판(확인란 없음, S-3) → [보내기] → auto send → 켜짐, 포커스는 스위치로', async () => {
    const user = userEvent.setup();
    renderAbout();
    await user.click(sw()!);
    const d = await screen.findByRole('alertdialog', { name: t('crash.consent.titleAuto') });
    // 동의 전에는 스위치가 켜지지 않는다
    expect(sw()).toHaveAttribute('aria-checked', 'false');
    expect(within(d).queryByRole('checkbox')).toBeNull();
    expect(d.getAttribute('aria-describedby')?.split(' ')).toHaveLength(1);
    await user.click(within(d).getByRole('button', { name: t('crash.consent.send') }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(calls()).toEqual([{ kind: 'auto', send: true }]);
    await waitFor(() => expect(sw()).toHaveAttribute('aria-checked', 'true'));
    await waitFor(() => expect(sw()).toHaveFocus());
  });

  it('켬 → D10 → [보내지 않기]·Esc → 꺼짐 유지, 셸 호출 0', async () => {
    const user = userEvent.setup();
    renderAbout();
    for (const how of ['button', 'esc'] as const) {
      await user.click(sw()!);
      const d = await screen.findByRole('alertdialog', { name: t('crash.consent.titleAuto') });
      if (how === 'button') await user.click(within(d).getByRole('button', { name: t('crash.consent.dontSend') }));
      else await user.keyboard('{Escape}');
      await waitFor(() => expect(dialog()).toBeNull());
      expect(sw()).toHaveAttribute('aria-checked', 'false');
    }
    expect(calls()).toEqual([]);
  });

  it('끔 → off 곧바로(대화상자 없음) + C-f2-12 토스트', async () => {
    shell = info({ crashReportAuto: true });
    settings.info = structuredClone(shell);
    const user = userEvent.setup();
    renderAbout();
    await user.click(sw()!);
    expect(dialog()).toBeNull();
    await waitFor(() => expect(calls()).toEqual([{ kind: 'off' }]));
    await waitFor(() => expect(toasts.items.map((i) => [i.message, i.kind])).toEqual([[t('toast.crashReportOff'), 'success']]));
    await waitFor(() => expect(sw()).toHaveAttribute('aria-checked', 'false'));
  });

  it('끔 쓰기가 실패하면 오류 토스트 한 줄(성공 토스트 없음), 다시 읽은 셸 값대로 스위치는 켜진 채(F2-M4 리뷰 D3)', async () => {
    shell = info({ crashReportAuto: true });
    settings.info = structuredClone(shell);
    const err = { code: 'io', message: 'disk full', stage: null, resumable: false, payload: null } as const;
    vi.mocked(api.resolveCrashReport).mockRejectedValue(err);
    const user = userEvent.setup();
    renderAbout();
    await user.click(sw()!);
    await waitFor(() => expect(toasts.items.map((i) => [i.message, i.kind])).toEqual([[errorCopy(err, { place: 'other' }).title, 'danger']]));
    await waitFor(() => expect(api.appInfo).toHaveBeenCalled());
    expect(sw()).toHaveAttribute('aria-checked', 'true');
  });

  it('끔이 끝나기 전에 다시 눌러도 off는 한 번·토스트 한 장(F2-M4 리뷰 nit 2)', async () => {
    shell = info({ crashReportAuto: true });
    settings.info = structuredClone(shell);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const base = vi.mocked(api.resolveCrashReport).getMockImplementation()!;
    vi.mocked(api.resolveCrashReport).mockImplementation(async (d) => {
      await gate;
      return base(d);
    });
    const user = userEvent.setup();
    renderAbout();
    await user.click(sw()!);
    await user.click(sw()!);
    release();
    await waitFor(() => expect(sw()).toHaveAttribute('aria-checked', 'false'));
    expect(calls()).toEqual([{ kind: 'off' }]);
    expect(toasts.items.map((i) => i.message)).toEqual([t('toast.crashReportOff')]);
  });

  it('Worker 없는 빌드(AC-F2-18): 스위치 요소 0', () => {
    settings.info = info({ features: { auth: false, crashReport: true } });
    renderAbout();
    expect(sw()).toBeNull();
  });

  it('이 OS에서 보낼 수 없으면(features.crashReport 거짓, app.md 구현 중 변경 654) 로그인 빌드여도 스위치 요소 0', () => {
    settings.info = info({ features: { auth: true, crashReport: false } });
    renderAbout();
    expect(sw()).toBeNull();
    expect(document.querySelector('[data-crash-auto]')).toBeNull();
  });
});

describe('문구 원천', () => {
  it('B6 제목 한 줄 하한(검증 v1 visual-2)의 글자 수 = 제목 글자 수(C-f1-1)', () => {
    const src = read('../../../../../design/ui.css');
    const m = src.match(/\[data-banner-kind="crash"\] \.notice:has\(> \.notice-actions\) > \.notice-text \{\s*min-width: min\([^;]*calc\((\d+) \* var\(--text-body\)\)\);/);
    expect(Number(m?.[1])).toBe([...t('crash.banner.title')].length);
  });

  it('C-f2-4 {days} = Worker 보유 상수(CRASH_KEEP_DAYS, 한쪽만 고치지 않는다)', () => {
    const worker = read('../../../../../worker/src/core/crash.ts');
    expect(worker).toMatch(new RegExp(`export const CRASH_KEEP_DAYS = ${CRASH_KEEP_DAYS};`));
  });

  it('보내는 항목 문장(C-f2-3·C-f2-11)에 셸이 실제로 보내는 CPU 종류(arch)가 있다(carryover F2-M2 리뷰, 처리방침 #crash와 같은 항목)', () => {
    const shell = read('../../../../../crates/shell/src/crash_send.rs');
    expect(shell).toMatch(/arch/);
    expect(t('crash.consent.items')).toContain('CPU 종류');
    expect(t('settings.crashReportAuto.help')).toContain('CPU 종류');
    expect(read('../../../../../site/legal/privacy.md')).toContain('운영체제 종류와 버전, CPU 종류, 꺼진 종류, 오류가 난 코드 위치');
  });

  it('도움말 help/report.md 자동 보내기 절이 인용하는 [단추]·‘라벨’은 앱 글자와 같다(carryover F2-M2 D7)', () => {
    const md = read('../../../../../help/report.md');
    const sec = md.slice(md.indexOf('{#report-auto-send}'), md.indexOf('{#report-contact}'));
    const quoted = [...sec.matchAll(/\[([^\]]+)\](?!\()/g), ...sec.matchAll(/‘([^’]+)’/g)].map((m) => m[1]);
    expect(quoted).toEqual([t('crash.review'), t('crash.consent.auto')]);
    const values = new Set<string>(Object.values(ko));
    for (const q of quoted) expect(values.has(q)).toBe(true);
  });

  it("도움말 '보낼 내용을 확인한 뒤'가 가리키는 D10 펼침 제목이 앱에 있다(F2-M4 리뷰 D2, E-11)", () => {
    const md = read('../../../../../help/report.md');
    const sec = md.slice(md.indexOf('{#report-auto-send}'), md.indexOf('{#report-contact}'));
    expect(sec).toContain(`${t('crash.review')}]를 누르면 ${t('crash.preview.title')}을 확인한 뒤 보낼 수 있습니다`);
    // 펼침은 D10(B6 [관리자에게 보내기…]로 연 판)에 있다
    expect(read('./CrashConsentDialog.svelte')).toContain("t('crash.preview.title')");
  });
});
