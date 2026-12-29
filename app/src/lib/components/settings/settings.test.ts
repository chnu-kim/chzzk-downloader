import { render, screen, waitFor, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError, AppInfo, AuthStatusDto, FileNameTemplatePreview, Os, SettingsDto } from '../../bindings';
import { DEFAULT_FILE_NAME_TEMPLATE } from '../../fileNameTemplate';
import { errorCopy, helpLinkLabel } from '../../copy/errors';
import { HLSJS_VERSION } from '../../licenses';
import { ICON_SET_VERSION } from '../ui/icons';
import { t } from '../../copy/ko';
import { isDisabled, openOptions, pickOption, readOptions, shownValue } from '../../../test/select';
import { revealLabel } from '../../platform';
import { sizeBaseOf } from '../../format/bytes';
import { rateLimitOptions } from '../../rateLimit';
import { hourLabel as hourLabelOf, localMinuteOfDay, rateWindowNote } from '../../rateWindow';
import { LOADER_DELAY_MS } from '../../timing';

vi.mock('../../api', () => ({
  getSettings: vi.fn(),
  appInfo: vi.fn(),
  updateSettings: vi.fn(),
  setNaverCookies: vi.fn(),
  clearNaverCookies: vi.fn(),
  importLegacy: vi.fn(),
  answerLegacy: vi.fn(),
  pickFolder: vi.fn(),
  openAppFolder: vi.fn(),
  openWebPage: vi.fn(),
  previewFileNameTemplate: vi.fn(),
}));

const api = await import('../../api');
const { settings } = await import('../../stores/settings.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { platform } = await import('../../stores/platform.svelte');
const { ui } = await import('../../stores/ui.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { default: SettingsView } = await import('../../views/SettingsView.svelte');
const { default: ViewSection } = await import('./ViewSection.svelte');
const { default: AppBanners } = await import('../app/AppBanners.svelte');
const { default: LegacyNotice, resetLegacyNoticeForTest } = await import('../receive/LegacyNotice.svelte');
const { announcer } = await import('../../stores/announce.svelte');

const base: SettingsDto = {
  downloadFolder: null,
  effectiveDownloadFolder: '/Users/me/Movies/VOD Clip Downloader',
  useNaverCookies: false,
  naverCookiesSaved: false,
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
  guide: 'done',
  guideTipSeen: true,
};

const info: AppInfo = {
  version: '0.1.0',
  coreVersion: '0.1.0',
  configDir: '/c',
  dataDir: '/d',
  logDir: '/l',
  defaultDownloadFolder: '/Users/me/Movies/VOD Clip Downloader',
  features: { auth: false, crashReport: true },
  legacyCandidate: null,
  crashReportAuto: false,
  crashNotice: null,
  autoResumeSettling: false,
  platform: 'macos',
  osVersion: '15.1.0',
  arch: 'aarch64',
  webviewVersion: '20620.1.16.11.8',
  textScale: 'default',
  theme: 'system',
};

function appError(code: AppError['code'], over: Partial<AppError> = {}): AppError {
  return { code, message: code, stage: null, resumable: false, payload: null, ...over };
}

beforeEach(() => {
  for (const f of Object.values(api)) vi.mocked(f as () => unknown).mockReset();
  // 셸 흉내: 시간대(rateWindow) 패치는 칸마다 합친다(f7 DC-F7.2)
  vi.mocked(api.updateSettings).mockImplementation(
    async (p) => ({ ...settings.dto!, ...(p as object), rateWindow: { ...settings.dto!.rateWindow, ...(p.rateWindow ?? {}) } }) as SettingsDto,
  );
  vi.mocked(api.openAppFolder).mockResolvedValue();
  vi.mocked(api.previewFileNameTemplate).mockImplementation(async (tpl) => previewFor(tpl));
  settings.dto = { ...base };
  settings.info = { ...info };
  settings.saveError = null;
  settings.rowFailure = null;
  settings.templateDraft = null;
  settings.clearCookieDraft();
  settings.legacyWarnings = [];
  settings.legacyPromptDone = false;
  settings.loadFailed = false;
  ui.openCookieSection = false;
  ui.cookieFocus = 'input';
  ui.logoutConfirm = false;
  ui.settingsPane = 'download';
  auth.reset();
  platform.set('macos');
  document.documentElement.removeAttribute('data-text-scale');
  document.documentElement.removeAttribute('data-theme');
  toasts.clear();
});

/** 셸 `preview_file_name_template` 흉내: `{foo}`는 모르는 토큰, `{`는 짝 오류, 나머지는 예시 이름 */
function previewFor(tpl: string): FileNameTemplatePreview {
  if (tpl.includes('{foo}')) return { status: 'invalid', error: { kind: 'unknownToken', token: 'foo' } };
  if (tpl.endsWith('{')) return { status: 'invalid', error: { kind: 'unbalancedBrace' } };
  // 상한은 셸이 DTO로 준다. 문구가 100을 박아 두지 않았는지 보려고 일부러 다른 값을 쓴다
  if (tpl.includes('LONG')) return { status: 'invalid', error: { kind: 'tooLong', max: 64 } };
  const name = tpl === DEFAULT_FILE_NAME_TEMPLATE ? '[261018] 채널이름 - 저녁 방송.mp4' : `${tpl.replace('{date}', '261018').replace('{title}', '저녁 방송')}.mp4`;
  return {
    status: 'ok',
    names: [
      { kind: 'video', name },
      { kind: 'clip', name: '클립.mp4' },
      { kind: 'live', name: '생방송.mp4' },
    ],
  };
}

const signedIn: AuthStatusDto = {
  state: 'signedIn',
  channelId: 'c1',
  channelName: '테스트 채널',
  reason: null,
  pending: null,
  offline: null,
  verifiedAt: 1_760_000_000,
  canReconnect: false,
  isAdmin: false,
  delegatedChannels: [],
  delegationsCheckedAt: null,
};

/** 계정 절의 네이버 로그인 정보 펼침 행(DC-74): details > summary.row의 라벨 */
const cookieLabel = () => screen.getByText(t('dialog.legacy.item.cookies'), { selector: 'summary .row-label' });
const cookieRow = () => cookieLabel().closest('details')!;

async function openCookies(user: ReturnType<typeof userEvent.setup>) {
  // 펼침 행은 <details><summary class="row">라 라벨을 눌러 펼친다
  await user.click(cookieLabel());
}

describe('설정: 즉시 저장', () => {
  // f5 AC-F5-11(DC-F5.7): 저장 위치 절의 기본 저장 폴더 행 바로 아래, 기본 꺼짐, 도움말이 설명으로 이어진다
  it('f5 받을 때마다 묻기 스위치: 기본 저장 폴더 행 바로 아래, 기본 꺼짐, 켜면 askDownloadFolder 패치(기본 폴더 불변)', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    const sw = screen.getByRole('switch', { name: t('settings.askFolder') });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw).toHaveAccessibleDescription(t('settings.askFolder.help'));
    const row = sw.closest('.row') as HTMLElement;
    const prev = row.previousElementSibling as HTMLElement;
    expect(prev.querySelector('.row-label')).toHaveTextContent(t('settings.defaultFolder'));
    // 같은 절(저장 위치) 안이다(섹션 이름 유지, DC-F5.7)
    expect(row.closest('.settings-section')?.querySelector('h2')).toHaveTextContent(t('settings.storage'));
    await user.click(sw);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ askDownloadFolder: true });
    expect(vi.mocked(api.updateSettings).mock.calls.every(([p]) => !('downloadFolder' in p))).toBe(true);
  });

  it('동시에 받는 영상 수·연결 수·자동 이어받기를 바꾸면 바로 저장한다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    await pickOption(user, screen.getByRole('combobox', { name: t('settings.parallel') }), '3');
    expect(api.updateSettings).toHaveBeenLastCalledWith({ maxParallelDownloads: 3 });
    await pickOption(user, screen.getByRole('combobox', { name: t('settings.segments') }), '8');
    expect(api.updateSettings).toHaveBeenLastCalledWith({ segmentConcurrency: 8 });
    const sw = screen.getByRole('switch', { name: t('settings.autoResume') });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await user.click(sw);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ autoResumeInterrupted: true });
    expect(shownValue(screen.getByRole('combobox', { name: t('settings.parallel') }))).toBe('3');
    expect(await readOptions(user, screen.getByRole('combobox', { name: t('settings.parallel') }))).toEqual(['1', '2', '3']);
    expect(await readOptions(user, screen.getByRole('combobox', { name: t('settings.segments') }))).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
  });

  it('잠자기 방지 토글: 기본 켬, 끄면 keepAwake 패치를 바로 보낸다(도움말이 설명으로 이어진다)', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    const sw = screen.getByRole('switch', { name: t('settings.keepAwake') });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw).toHaveAccessibleDescription(t('settings.keepAwake.help'));
    await user.click(sw);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ keepAwake: false });
  });

  it('제목과 표지 넣기 토글: 기본 켬, 끄면 embedMetadata 패치를 바로 보낸다(도움말이 설명으로 이어진다)', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    const sw = screen.getByRole('switch', { name: t('settings.embedMetadata') });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw).toHaveAccessibleDescription(t('settings.embedMetadata.help'));
    await user.click(sw);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ embedMetadata: false });
    // 원본 주소가 따라간다는 사실을 도움말이 알린다
    expect(t('settings.embedMetadata.help')).toContain('원본 주소');
  });

  it('속도 상한: 합계·영상 하나 두 Select, 제한 없음 + 프리셋(OS 진법 MB), 도움말이 설명으로 이어진다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    for (const key of ['totalRate', 'jobRate'] as const) {
      const sel = screen.getByRole('combobox', { name: t(`settings.${key}`) });
      expect(sel).toHaveAccessibleDescription(t(`settings.${key}.help`));
      expect(shownValue(sel)).toBe(t('settings.rateLimit.off'));
      expect(await readOptions(user, sel)).toEqual([
        t('settings.rateLimit.off'),
        '1.0MB/s',
        '2.0MB/s',
        '5.0MB/s',
        '10.0MB/s',
        '20.0MB/s',
        '50.0MB/s',
        '100.0MB/s',
      ]);
    }
  });

  it('속도 상한을 고르면 바이트/초 패치를 바로 보내고, 제한 없음은 null이다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    const total = screen.getByRole('combobox', { name: t('settings.totalRate') });
    await pickOption(user, total, '5.0MB/s');
    expect(api.updateSettings).toHaveBeenLastCalledWith({ totalRateLimit: 5_000_000 });
    expect(shownValue(total)).toBe('5.0MB/s');
    const job = screen.getByRole('combobox', { name: t('settings.jobRate') });
    await pickOption(user, job, '1.0MB/s');
    expect(api.updateSettings).toHaveBeenLastCalledWith({ jobRateLimit: 1_000_000 });
    await pickOption(user, total, t('settings.rateLimit.off'));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ totalRateLimit: null });
    expect(shownValue(total)).toBe(t('settings.rateLimit.off'));
  });

  it('프리셋은 OS 진법을 따른다(Windows 5 -> 5,242,880)', async () => {
    platform.set('windows');
    const user = userEvent.setup();
    render(SettingsView);
    const total = screen.getByRole('combobox', { name: t('settings.totalRate') });
    await pickOption(user, total, '5.0MB/s');
    expect(api.updateSettings).toHaveBeenLastCalledWith({ totalRateLimit: 5_242_880 });
  });

  it('저장된 값이 프리셋에 없으면 크기 순 자리에 한 칸 더해 그 값으로 보인다', async () => {
    const user = userEvent.setup();
    settings.dto = { ...base, totalRateLimit: 3_300_000, jobRateLimit: 5_000_000 };
    render(SettingsView);
    const total = screen.getByRole('combobox', { name: t('settings.totalRate') });
    expect(shownValue(total)).toBe('3.3MB/s');
    expect(await readOptions(user, total)).toEqual([
      t('settings.rateLimit.off'),
      '1.0MB/s',
      '2.0MB/s',
      '3.3MB/s',
      '5.0MB/s',
      '10.0MB/s',
      '20.0MB/s',
      '50.0MB/s',
      '100.0MB/s',
    ]);
    // 프리셋에 있는 값은 칸이 늘지 않는다
    const job = screen.getByRole('combobox', { name: t('settings.jobRate') });
    expect(shownValue(job)).toBe('5.0MB/s');
    expect(await readOptions(user, job)).toHaveLength(8);
  });

  it('설정 저장 실패의 detail은 자세히 안이다', async () => {
    vi.mocked(api.pickFolder).mockResolvedValue('/x');
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('invalidInput', { message: '절대 경로가 아닙니다' }));
    const user = userEvent.setup();
    render(SettingsView);
    await user.click(screen.getByRole('button', { name: t('folder.change') }));
    const alert = await screen.findByRole('alert');
    expect(alert).not.toHaveTextContent('절대 경로가 아닙니다');
    const raw = screen.getByText('절대 경로가 아닙니다');
    expect(raw).not.toBeVisible();
    await user.click(screen.getByText(t('common.details')));
    expect(raw).toBeVisible();
  });

  it('쿠키 저장 실패의 detail도 자세히 안이다', async () => {
    settings.dto = { ...base, naverCookiesSaved: false, useNaverCookies: true };
    vi.mocked(api.setNaverCookies).mockRejectedValueOnce(appError('parse', { message: '쿠키 원문 오류' }));
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    await user.type(screen.getByLabelText('NID_AUT', { selector: 'input' }), 'A');
    await user.type(screen.getByLabelText('NID_SES', { selector: 'input' }), 'B');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    const raw = await screen.findByText(/쿠키 원문 오류/);
    expect(raw).not.toBeVisible();
    expect(raw.closest('[role="alert"]')).toBeNull();
  });

  it('T87.5·T87.7 설정 파일 저장 실패: 그 행 다음 형제 Notice 하나, B2·맨 위 Notice 없음, 동작은 [설정 폴더 열기]·자세히뿐, 포커스는 조작한 컨트롤', async () => {
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings', { payload: { type: 'path', path: '/c/settings.json' } }));
    const user = userEvent.setup();
    const { unmount } = render(SettingsView);
    const banner = within(render(AppBanners).container);
    const parallel = () => screen.getByRole('combobox', { name: t('settings.parallel') });
    await pickOption(user, parallel(), '1');
    const alert = await screen.findByRole('alert');
    // 그 행(data-save-row) 바로 다음 형제 칸 안의 Notice
    const row = document.querySelector('[data-save-row="parallel"]')!;
    expect(row.nextElementSibling!.contains(alert)).toBe(true);
    expect(alert).toHaveTextContent('설정을 저장하지 못했어요');
    expect(document.querySelectorAll('[data-save-failed]')).toHaveLength(1);
    expect(settings.saveError).toBeNull();
    expect(banner.queryByText(/설정을 저장하지 못했어요/)).toBeNull();
    // 화면 맨 위 Notice(.settings의 첫 자식 알림) 없음
    expect(document.querySelector('[data-settings-root] > .notice')).toBeNull();
    // 동작 = [설정 폴더 열기] 하나(다시 시도·닫기 없음) + 자세히(펼침)
    const notice = alert.closest('.notice') as HTMLElement;
    expect(within(notice).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([t('common.openConfigFolder')]);
    expect(notice.querySelector('details')).not.toBeNull();
    // 컨트롤은 저장값으로 돌아가고 포커스는 그 컨트롤
    await waitFor(() => expect(shownValue(parallel())).toBe('2'));
    await waitFor(() => expect(parallel()).toHaveFocus());
    await user.click(within(notice).getByRole('button', { name: t('common.openConfigFolder') }));
    expect(api.openAppFolder).toHaveBeenLastCalledWith('config');

    // 다른 행이 실패하면 Notice가 그 행으로 옮겨 간다(화면 전체 1개)
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings'));
    await user.click(screen.getByRole('switch', { name: t('settings.keepAwake') }));
    await waitFor(() => expect(document.querySelector('[data-save-row="keepAwake"]')!.nextElementSibling?.querySelector('[role="alert"]')).not.toBeNull());
    expect(document.querySelectorAll('[data-save-failed]')).toHaveLength(1);
    expect(document.querySelector('[data-save-row="parallel"]')!.nextElementSibling?.querySelector('[data-save-failed]') ?? null).toBeNull();
    await waitFor(() => expect(screen.getByRole('switch', { name: t('settings.keepAwake') })).toHaveFocus());
    expect(screen.getByRole('switch', { name: t('settings.keepAwake') })).toHaveAttribute('aria-checked', 'true');

    // 다음 저장 성공에 걷힌다
    await pickOption(user, parallel(), '3');
    await waitFor(() => expect(document.querySelectorAll('[data-save-failed]')).toHaveLength(0));

    // 설정 화면을 떠나면 걷힌다
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings'));
    await pickOption(user, parallel(), '1');
    await screen.findByRole('alert');
    unmount();
    expect(settings.rowFailure).toBeNull();
  });

  it('T87.8 설정 화면 밖(outside)에서 난 settings 실패만 B2(saveError), B2 [다시 시도] = 같은 패치. 행 출처는 B2에 가지 않는다', async () => {
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings'));
    expect((await settings.patch({ maxParallelDownloads: 1 }, { row: 'parallel' }))?.code).toBe('settings');
    expect(settings.saveError).toBeNull();
    expect(settings.rowFailure?.row).toBe('parallel');
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings'));
    await settings.patch({ downloadFolder: '/x' }, 'outside');
    expect(settings.saveError?.code).toBe('settings');
    const banner = within(render(AppBanners).container);
    expect(await banner.findByText(t('banner.settingsError'))).toBeInTheDocument();
    await userEvent.setup().click(banner.getByRole('button', { name: t('action.retry') }));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ downloadFolder: '/x' });
    await waitFor(() => expect(settings.saveError).toBeNull());
    // 저장 성공은 행 Notice도 걷는다
    expect(settings.rowFailure).toBeNull();
  });


  it('입력 오류는 B2가 아니라 화면 안에 보인다', async () => {
    vi.mocked(api.pickFolder).mockResolvedValue('/x');
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('invalidInput', { message: '절대 경로가 아닙니다' }));
    const user = userEvent.setup();
    render(SettingsView);
    await user.click(screen.getByRole('button', { name: t('folder.change') }));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ downloadFolder: '/x' });
    expect(await screen.findByText(errorCopy(appError('invalidInput'), { place: 'other' }).title)).toBeInTheDocument();
    expect(settings.saveError).toBeNull();
  });

  it('저장 폴더 열기·설정 폴더 열기·로그 폴더 열기, 버전', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    expect(screen.getByText('/Users/me/Movies/VOD Clip Downloader')).toBeInTheDocument();
    expect(screen.getByText(t('settings.about.version', { app: '0.1.0' }))).toBeInTheDocument();
    // DC-14·DC-15(T14.7): 저장 폴더 열기는 [변경…]과 짝이라 secondary 단추, 설정·로그 폴더 열기는 폴더 링크(바깥 아이콘 없음)
    const reveal = screen.getByRole('button', { name: revealLabel('macos') });
    expect(reveal).toHaveClass('btn', 'btn-sm');
    expect(reveal).not.toHaveClass('btn-ghost');
    expect(screen.getByRole('button', { name: t('folder.change') })).not.toHaveClass('btn-ghost');
    await user.click(reveal);
    const config = screen.getByRole('link', { name: t('common.openConfigFolder') });
    const logs = screen.getByRole('link', { name: t('settings.about.openLogs') });
    for (const l of [config, logs]) {
      expect(l).toHaveClass('text-link');
      expect(l.querySelector('svg')).toBeNull();
    }
    await user.click(config);
    // 키보드: 링크는 Enter로 실행한다
    logs.focus();
    await user.keyboard('{Enter}');
    expect(vi.mocked(api.openAppFolder).mock.calls).toEqual([['downloads'], ['config'], ['logs']]);
  });
});

describe('설정: 디스플레이·계정·정보', () => {
  it.each(['linux', 'macos', 'windows'] as const)('%s: 글자 크기와 모양 행이 있다', (os: Os) => {
    platform.set(os);
    render(SettingsView);
    expect(screen.getByRole('radiogroup', { name: t('settings.textScale') })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: t('settings.theme') })).toBeInTheDocument();
  });

  // 보기 절은 OS에 달린 행이 없다: OS를 모르는 동안에도 같은 두 행이라 나중에 밀리지 않는다(ADR-0813)
  it.each([null, 'linux', 'macos', 'windows'] as const)('보기 절 행은 늘 둘이다: OS %s', (os) => {
    platform.set(os);
    render(ViewSection, { save: async () => {} });
    const section = screen.getByRole('heading', { name: t('settings.view') }).parentElement!;
    expect(section.querySelectorAll('.row')).toHaveLength(2);
  });

  it('폴더 보기 버튼 이름은 OS를 따른다', () => {
    platform.set('windows');
    render(SettingsView);
    expect(screen.getByRole('button', { name: revealLabel('windows') })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: revealLabel('macos') })).toBeNull();
  });

  it('글자 크기를 고르면 패치를 보내고 <html data-text-scale>이 바뀐다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    expect(screen.getByRole('radio', { name: t('settings.textScale.default') })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: t('settings.textScale.xLarge') }));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ textScale: 'x-large' });
    await waitFor(() => expect(document.documentElement.getAttribute('data-text-scale')).toBe('x-large'));
    await waitFor(() => expect(screen.getByRole('radio', { name: t('settings.textScale.xLarge') })).toBeChecked());
  });

  it.each([
    ['textScale', 'macos', { textScale: 'large' }, 'settings.textScale.xLarge', 'settings.textScale.large'],
    ['theme', 'linux', { theme: 'dark' }, 'settings.theme.light', 'settings.theme.dark'],
  ] as const)('M19b 리뷰 D1 라디오 행(%s) 저장 실패 뒤 포커스는 저장값(선택된) 라디오다(행의 첫 라디오가 아니다)', async (_row, os, saved, pick, keep) => {
    platform.set(os);
    settings.dto = { ...base, ...saved };
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings', { payload: { type: 'path', path: '/c/settings.json' } }));
    const user = userEvent.setup();
    ui.settingsPane = 'view';
    render(SettingsView);
    await user.click(screen.getByRole('radio', { name: t(pick) }));
    await screen.findByRole('alert');
    const kept = () => screen.getByRole('radio', { name: t(keep) });
    await waitFor(() => expect(kept()).toBeChecked());
    await waitFor(() => expect(kept()).toHaveFocus());
  });

  it.each(['linux', 'macos', 'windows'] as const)('%s: 모양을 고르면 theme 패치를 보내고 data-theme이 붙는다', async (os) => {
    platform.set(os);
    const user = userEvent.setup();
    render(SettingsView);
    await user.click(screen.getByRole('radio', { name: t('settings.theme.dark') }));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ theme: 'dark' });
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('dark'));
  });

  it('로그인하지 않았으면 계정 구역이 없다', () => {
    render(SettingsView);
    expect(screen.queryByRole('button', { name: t('account.logout') })).toBeNull();
  });

  it('계정 행: 채널 이름·마지막 확인(허가 범위 조각 없음, T78.1), [로그아웃…]은 확인 대화상자를 요청만 한다', async () => {
    auth.apply(signedIn);
    const user = userEvent.setup();
    render(SettingsView);
    const label = screen.getByText(signedIn.channelName!, { selector: '.row-label' });
    // 설명은 stateText 한 줄뿐이다(DC-78 ①): 행의 설명 글 = 마지막 확인
    const help = label.closest('.row')!.querySelectorAll('.row-help');
    expect(help).toHaveLength(1);
    expect(help[0].textContent).toMatch(new RegExp('^' + t('account.lastSeen', { time: '.+' }) + '$'));
    expect(label.closest('.row')!.textContent).not.toContain('허가받은');
    await user.click(screen.getByRole('button', { name: t('account.logout') }));
    expect(ui.logoutConfirm).toBe(true);
  });

  it('T04.4(DC-04 ④, DC-78 ① 뒤 M21-3): 오프라인 배너가 보이면 계정 행은 account.offline.help, 안 보이면(✕·더 높은 배너) account.offline 1', async () => {
    const { banners } = await import('../../stores/banners.svelte');
    banners.reset();
    auth.apply({ ...signedIn, offline: { since: 1_760_000_000, graceUntil: 1_760_100_000 } });
    render(SettingsView);
    const offlineRe = new RegExp(t('account.offline', { until: '.+' }).split('.+')[0]);
    expect(banners.offlineShown).toBe(true);
    expect(screen.getByText(t('account.offline.help'), { selector: '.row-help' })).toBeInTheDocument();
    expect(screen.queryByText(offlineRe)).toBeNull();
    expect(screen.queryByText(new RegExp(t('account.lastSeen', { time: '.+' })))).toBeNull();
    // ✕ → 계정 행이 유예 끝 시각을 말한다
    banners.dismissOffline();
    await tick();
    expect(screen.getAllByText(offlineRe)).toHaveLength(1);
    expect(screen.queryByText(new RegExp(t('account.offline.help')))).toBeNull();
    // 더 높은 배너(설정 저장 실패)가 자리를 차지해도 같다
    banners.reset();
    settings.saveError = { code: 'io', message: '합성', stage: null, resumable: false, payload: null } as never;
    await tick();
    expect(banners.offlineShown).toBe(false);
    expect(screen.getAllByText(offlineRe)).toHaveLength(1);
    settings.saveError = null;
    banners.reset();
  });

  // DC-80·T80.1: [오픈소스 라이선스] 링크는 [개인정보 처리방침]과 같은 표시 조건(features.auth)이고 누르면 openWebPage(licenses) 1회
  it('바뀐 점·개인정보 처리방침·오픈소스 라이선스 링크는 로그인 기능이 있는 빌드에서만 있고 웹 페이지를 연다', async () => {
    vi.mocked(api.openWebPage).mockResolvedValue();
    const user = userEvent.setup();
    const view = render(SettingsView);
    expect(screen.queryByRole('link', { name: t('settings.about.changes') })).toBeNull();
    expect(screen.queryByRole('link', { name: t('auth.privacy') })).toBeNull();
    expect(screen.queryByRole('link', { name: t('settings.about.licenses') })).toBeNull();
    view.unmount();
    settings.info = { ...info, features: { auth: true, crashReport: true } };
    render(SettingsView);
    const privacy = screen.getByRole('link', { name: t('auth.privacy') });
    const licenses = screen.getByRole('link', { name: t('settings.about.licenses') });
    // 웹 링크는 바깥 아이콘이 있다
    expect(privacy.querySelector('svg')).not.toBeNull();
    expect(licenses.querySelector('svg')).not.toBeNull();
    await user.click(privacy);
    expect(api.openWebPage).toHaveBeenCalledExactlyOnceWith('privacy');
    vi.mocked(api.openWebPage).mockClear();
    await user.click(licenses);
    expect(api.openWebPage).toHaveBeenCalledExactlyOnceWith('licenses');
    vi.mocked(api.openWebPage).mockClear();
    await user.click(screen.getByRole('link', { name: t('settings.about.changes') }));
    expect(api.openWebPage).toHaveBeenCalledExactlyOnceWith('changes');
  });

  it('정보: 오픈소스 라이선스 행이 Lucide와 hls.js(Apache-2.0)를 함께 보인다', () => {
    render(SettingsView);
    const row = screen.getByText(t('settings.about.licenses')).closest('.row') as HTMLElement;
    expect(row).toHaveTextContent(`Lucide ${ICON_SET_VERSION} (ISC)`);
    expect(row).toHaveTextContent(`hls.js ${HLSJS_VERSION} (Apache-2.0)`);
  });

  it('정보: 비공식 고지가 있고 저작권 줄은 없다', () => {
    render(SettingsView);
    expect(screen.getByText(t('notice.unofficial'))).toBeInTheDocument();
    expect(screen.queryByText(/©/)).toBeNull();
  });

  it('업데이트 확인은 로그인했을 때만 있다', () => {
    const view = render(SettingsView);
    expect(screen.queryByRole('button', { name: t('settings.about.checkUpdate') })).toBeNull();
    view.unmount();
    auth.apply(signedIn);
    render(SettingsView);
    expect(screen.getByRole('button', { name: t('settings.about.checkUpdate') })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('설정을 아직 못 읽었으면 값 컨트롤을 그리지 않고 버튼은 비활성이다', () => {
    settings.dto = null;
    render(SettingsView);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('button', { name: t('folder.change') })).toBeDisabled();
  });
});

describe('설정: 네이버 로그인 정보', () => {
  it('저장된 값이 있어도 입력칸은 비어 있고, 저장 뒤에도 비운다', async () => {
    settings.dto = { ...base, naverCookiesSaved: true, useNaverCookies: true };
    vi.mocked(api.setNaverCookies).mockResolvedValue({ ...base, naverCookiesSaved: true, useNaverCookies: true });
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    const aut = screen.getByLabelText('NID_AUT', { selector: 'input' });
    const ses = screen.getByLabelText('NID_SES', { selector: 'input' });
    expect(aut).toHaveValue('');
    expect(ses).toHaveValue('');
    expect(aut).toHaveAttribute('type', 'password');
    expect(screen.getByText(t('settings.cookie.saved'))).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: t('settings.cookie.use') })).toHaveAttribute('aria-checked', 'true');

    await user.type(aut, 'AUTVALUE');
    await user.type(ses, 'SESVALUE');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    expect(api.setNaverCookies).toHaveBeenCalledWith('AUTVALUE', 'SESVALUE');
    await waitFor(() => expect(aut).toHaveValue(''));
    expect(ses).toHaveValue('');
  });

  it('T87.10 처음 저장한 뒤 자동 켜기가 설정 파일 오류로 실패하면 쿠키 사용 스위치 행 아래 Notice 하나, B2 0, 입력 빈 값, 스위치 = 저장값(꺼짐)·조작 가능', async () => {
    vi.mocked(api.setNaverCookies).mockRejectedValue(appError('settings'));
    vi.mocked(api.getSettings).mockResolvedValue({ ...base, naverCookiesSaved: true, useNaverCookies: false });
    vi.mocked(api.updateSettings).mockImplementation(async (p) => ({ ...base, naverCookiesSaved: true, ...(p as object) }) as SettingsDto);
    const user = userEvent.setup();
    render(SettingsView);
    const banner = within(render(AppBanners).container);
    await openCookies(user);
    const aut = screen.getByLabelText('NID_AUT', { selector: 'input' });
    const ses = screen.getByLabelText('NID_SES', { selector: 'input' });
    await user.type(aut, 'AUTVALUE');
    await user.type(ses, 'SESVALUE');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    // 쿠키는 저장됐으니 입력칸을 비우고, 다시 읽은 설정은 저장됨·꺼짐이다
    await waitFor(() => expect(aut).toHaveValue(''));
    expect(ses).toHaveValue('');
    expect(settings.saveError).toBeNull();
    expect(banner.queryByText(t('banner.settingsError'))).toBeNull();
    expect(settings.dto?.naverCookiesSaved).toBe(true);
    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    const row = document.querySelector('[data-save-row="useNaverCookies"]')!;
    expect(row.nextElementSibling!.contains(alerts[0])).toBe(true);
    const sw = screen.getByRole('switch', { name: t('settings.cookie.use') });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw).toBeEnabled();
    // 다시 시도 = 그 스위치. 성공하면 Notice가 걷힌다
    await user.click(sw);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ useNaverCookies: true });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('T87.9 자격 증명 파일 쓰기 실패: 쿠키 절 Notice 하나(C-87-1 제목), 입력 유지, B2 0', async () => {
    vi.mocked(api.setNaverCookies).mockRejectedValue(appError('io', { payload: { type: 'path', path: '/c/credentials.json' } }));
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    await user.type(screen.getByLabelText('NID_AUT', { selector: 'input' }), 'AUTVALUE');
    await user.type(screen.getByLabelText('NID_SES', { selector: 'input' }), 'SESVALUE');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent('네이버 로그인 정보를 저장하지 못했어요');
    expect(cookieLabel().closest('details')!.contains(alerts[0])).toBe(true);
    // 자리는 [저장] 줄 아래(87-4, M19b 리뷰 D3): [저장] 뒤에 온다
    const saveBtn = screen.getByRole('button', { name: t('common.save') });
    expect(saveBtn.compareDocumentPosition(alerts[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(saveBtn.closest('.acts')!.contains(alerts[0])).toBe(false);
    expect(screen.getByLabelText('NID_AUT', { selector: 'input' })).toHaveValue('AUTVALUE');
    expect(screen.getByLabelText('NID_SES', { selector: 'input' })).toHaveValue('SESVALUE');
    expect(settings.saveError).toBeNull();
    expect(settings.rowFailure).toBeNull();
  });


  it('M19b 리뷰 D4 사용 스위치가 자격 증명 읽기(io)로 실패하면 C-87-1이 아닌 문구로 그 스위치 행 아래 하나, 포커스는 스위치', async () => {
    settings.dto = { ...base, naverCookiesSaved: true };
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('io', { payload: { type: 'path', path: '/c/credentials.json' } }));
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    await user.click(screen.getByRole('switch', { name: t('settings.cookie.use') }));
    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).not.toHaveTextContent('네이버 로그인 정보를 저장하지 못했어요');
    // 읽기 실패라 '저장' 문구가 아니라 읽기 문구다(#341)
    expect(alerts[0]).not.toHaveTextContent('파일을 저장하지 못했어요');
    expect(alerts[0]).toHaveTextContent('네이버 로그인 정보를 읽지 못했어요');
    // 쓰기 권한 본문은 읽기 실패와 맞지 않아 본문이 없다(#341)
    expect(alerts[0]).not.toHaveTextContent('폴더에 쓸 권한이 있는지 확인해 주세요.');
    // 스위치 행 바로 아래 칸(입력칸·[저장]보다 앞)
    const row = document.querySelector('[data-save-row="useNaverCookies"]')!;
    expect(row.parentElement!.contains(alerts[0])).toBe(true);
    expect(row.compareDocumentPosition(alerts[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const field = screen.getByLabelText('NID_AUT', { selector: 'input' });
    expect(alerts[0].compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(settings.rowFailure).toBeNull();
    await waitFor(() => expect(screen.getByRole('switch', { name: t('settings.cookie.use') })).toHaveFocus());
  });

  it('M19b 리뷰 D7 다른 행의 저장 실패 Notice가 떠 있을 때 쿠키 [저장]·[지우기]가 실패하면 쿠키 절 Notice 하나만 남는다', async () => {
    settings.dto = { ...base, naverCookiesSaved: true, useNaverCookies: true };
    const user = userEvent.setup();
    render(SettingsView);
    const fail = async () => {
      vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings', { payload: { type: 'path', path: '/c/settings.json' } }));
      await user.click(screen.getByRole('switch', { name: t('settings.keepAwake') }));
      await waitFor(() => expect(settings.rowFailure?.row).toBe('keepAwake'));
    };
    await fail();
    await openCookies(user);
    vi.mocked(api.setNaverCookies).mockRejectedValueOnce(appError('io', { payload: { type: 'path', path: '/c/credentials.json' } }));
    await user.type(screen.getByLabelText('NID_AUT', { selector: 'input' }), 'A');
    await user.type(screen.getByLabelText('NID_SES', { selector: 'input' }), 'B');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
    expect(screen.getByRole('alert')).toHaveTextContent('네이버 로그인 정보를 저장하지 못했어요');
    expect(settings.rowFailure).toBeNull();
    // [지우기]도 같다
    await fail();
    vi.mocked(api.clearNaverCookies).mockRejectedValueOnce(appError('io', { payload: { type: 'path', path: '/c/credentials.json' } }));
    await user.click(screen.getByRole('button', { name: t('settings.cookie.clear') }));
    await waitFor(() => expect(settings.rowFailure).toBeNull());
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).not.toHaveTextContent('네이버 로그인 정보를 저장하지 못했어요');
  });

  it('하나라도 비면 보내지 않고 두 값을 모두 넣으라고 한다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    await user.type(screen.getByLabelText('NID_AUT', { selector: 'input' }), 'A');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    expect(api.setNaverCookies).not.toHaveBeenCalled();
    expect(screen.getByText(t('settings.cookie.bothRequired'))).toBeInTheDocument();
    expect(screen.getByLabelText('NID_SES', { selector: 'input' })).toHaveAttribute('aria-invalid', 'true');
  });

  // T18.3(DC-18 ②): 쿠키 두 칸은 필수 표시(* · 네이티브 required) 없이 aria-required만
  it('쿠키 두 칸은 aria-required="true"이고 네이티브 required·라벨 *가 없다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    for (const name of ['NID_AUT', 'NID_SES']) {
      const input = screen.getByLabelText(name, { selector: 'input' });
      expect(input).toHaveAttribute('aria-required', 'true');
      expect(input).not.toHaveAttribute('required');
      expect(input).toBeRequired();
    }
    expect(screen.queryByText(/\*/)).toBeNull();
  });

  it('값을 찾는 방법은 단계 목록(ol)이고 개발자 도구 키는 OS 표기, 쿠키 이름은 코드 상수다', async () => {
    const user = userEvent.setup();
    platform.set('macos');
    render(SettingsView);
    await openCookies(user);
    await user.click(screen.getByText(t('settings.cookie.howto')));
    const steps = within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.textContent?.trim());
    expect(steps).toEqual([
      t('settings.cookie.howto.step1'),
      t('settings.cookie.howto.step2', { devtools: t('platform.mac.devtools') }),
      t('settings.cookie.howto.step3'),
      t('settings.cookie.howto.step4', { cookieA: 'NID_AUT', cookieB: 'NID_SES' }),
    ]);
    // 번호는 문자열이 아니라 ol이 낸다
    for (const step of steps) expect(step).not.toMatch(/^\d\./);
  });

  it('저장된 값이 없으면 사용 스위치와 지우기가 비활성, 지우기는 입력칸도 비운다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    expect(screen.getByText(t('settings.cookie.notSaved'))).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: t('settings.cookie.use') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('settings.cookie.clear') })).toBeDisabled();

    settings.dto = { ...base, naverCookiesSaved: true };
    vi.mocked(api.clearNaverCookies).mockResolvedValue({ ...base });
    const sw = await screen.findByRole('switch', { name: t('settings.cookie.use') });
    await waitFor(() => expect(sw).toBeEnabled());
    await user.click(sw);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ useNaverCookies: true });
    await user.type(screen.getByLabelText('NID_AUT', { selector: 'input' }), 'x');
    await user.click(screen.getByRole('button', { name: t('settings.cookie.clear') }));
    expect(api.clearNaverCookies).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByLabelText('NID_AUT', { selector: 'input' })).toHaveValue(''));
    expect(screen.getByText(t('settings.cookie.notSaved'))).toBeInTheDocument();
  });

  it('접혀 있으면 쿠키 입력칸이 DOM에 없다', () => {
    render(SettingsView);
    expect(screen.queryByLabelText('NID_AUT', { selector: 'input' })).toBeNull();
    expect(screen.queryByLabelText('NID_SES', { selector: 'input' })).toBeNull();
  });

  it('오류 동작으로 들어오면 펼쳐지고 첫 입력칸에 포커스가 간다', async () => {
    ui.openCookieSection = true;
    render(SettingsView);
    await waitFor(() =>
      expect(cookieRow()).toHaveAttribute('open'),
    );
    await waitFor(() => expect(screen.getByLabelText('NID_AUT', { selector: 'input' })).toHaveFocus());
    expect(ui.openCookieSection).toBe(false);
  });

  it('[켜기]로 들어오면 펼쳐지고 사용 스위치에 포커스가 간다', async () => {
    settings.dto = { ...base, naverCookiesSaved: true };
    ui.openCookieSection = true;
    ui.cookieFocus = 'switch';
    render(SettingsView);
    await waitFor(() =>
      expect(cookieRow()).toHaveAttribute('open'),
    );
    await waitFor(() => expect(screen.getByRole('switch', { name: t('settings.cookie.use') })).toHaveFocus());
    expect(ui.openCookieSection).toBe(false);
    expect(ui.cookieFocus).toBe('input');
  });

  it('[켜기] 요청이어도 저장된 값이 없으면(스위치 비활성) 첫 입력칸으로', async () => {
    ui.openCookieSection = true;
    ui.cookieFocus = 'switch';
    render(SettingsView);
    await waitFor(() => expect(screen.getByLabelText('NID_AUT', { selector: 'input' })).toHaveFocus());
  });

  it('사용 스위치는 저장 상태 글을 설명으로 갖는다', async () => {
    const user = userEvent.setup();
    settings.dto = { ...base, naverCookiesSaved: true };
    render(SettingsView);
    await openCookies(user);
    expect(screen.getByRole('switch', { name: t('settings.cookie.use') })).toHaveAccessibleDescription(t('settings.cookie.saved'));
    settings.dto = { ...base };
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: t('settings.cookie.use') })).toHaveAccessibleDescription(t('settings.cookie.notSaved')),
    );
  });

  // DC-21 21-5(M4 리뷰 D3): 스위치는 SettingsRow 안에서만. DC-79: 저장 상태 글은 펼침 행 머리의 라벨 아래 한 곳뿐이고
  // 스위치 행에는 없다(T79.1의 단위 몫: 글자 노드 수 = 1, 스위치 aria-describedby = 머리 상태 글)
  it('사용 스위치는 설정 행의 조작 칸에 있고, 저장 상태 글은 펼침 행 머리 라벨 아래 한 곳에만 있다', async () => {
    const user = userEvent.setup();
    settings.dto = { ...base, naverCookiesSaved: true };
    render(SettingsView);
    const status = () => cookieRow().querySelector(':scope > summary .row-main .row-help')!;
    // 접힌 머리에도 상태 글
    expect(status()).toHaveTextContent(t('settings.cookie.saved'));
    await openCookies(user);
    const sw = screen.getByRole('switch', { name: t('settings.cookie.use') });
    const row = sw.closest('.row')!;
    expect(sw.closest('.row-control')).not.toBeNull();
    expect(row.querySelector('.row-main .row-label')).toHaveTextContent(t('settings.cookie.use'));
    expect(row.querySelector('.row-help')).toBeNull();
    expect(sw.getAttribute('aria-describedby')).toBe(status().id);
    // 펼친 상태에서도 상태 글 글자는 한 번
    for (const key of ['settings.cookie.saved', 'settings.cookie.notSaved'] as const) {
      expect(screen.queryAllByText(t(key), { exact: true }).length).toBe(key === 'settings.cookie.saved' ? 1 : 0);
    }
    settings.dto = { ...base };
    await waitFor(() => expect(status()).toHaveTextContent(t('settings.cookie.notSaved')));
    expect(screen.getAllByText(t('settings.cookie.notSaved'), { exact: true })).toHaveLength(1);
    expect(screen.queryAllByText(t('settings.cookie.saved'), { exact: true })).toHaveLength(0);
    // 값이 없어 꺼진 이유도 같은 머리 글(문구표: settings.cookie.notSaved 재사용)
    expect(screen.getByRole('switch', { name: t('settings.cookie.use') })).toBeDisabled();
    expect(screen.getByRole('switch', { name: t('settings.cookie.use') })).toHaveAccessibleDescription(t('settings.cookie.notSaved'));
  });

  it('처음 저장하면 스위치가 켜진 채 보인다', async () => {
    vi.mocked(api.setNaverCookies).mockResolvedValue({ ...base, naverCookiesSaved: true, useNaverCookies: true });
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    await user.type(screen.getByLabelText('NID_AUT', { selector: 'input' }), 'a');
    await user.type(screen.getByLabelText('NID_SES', { selector: 'input' }), 'b');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    const sw = await screen.findByRole('switch', { name: t('settings.cookie.use') });
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'));
    expect(sw).toBeEnabled();
  });

  it('사용 스위치 저장이 설정 파일 오류로 실패하면 그 스위치 행 아래에만 보이고(B2 0) 포커스는 스위치, 다시 켜서 성공하면 남는 알림이 없다', async () => {
    settings.dto = { ...base, naverCookiesSaved: true };
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings'));
    const user = userEvent.setup();
    const view = within(render(SettingsView).container);
    const banner = within(render(AppBanners).container);
    await openCookies(user);
    await user.click(view.getByRole('switch', { name: t('settings.cookie.use') }));
    const alert = await view.findByRole('alert');
    expect(document.querySelector('[data-save-row="useNaverCookies"]')!.nextElementSibling!.contains(alert)).toBe(true);
    expect(banner.queryByText(t('banner.settingsError'))).toBeNull();
    await waitFor(() => expect(view.getByRole('switch', { name: t('settings.cookie.use') })).toHaveFocus());
    await user.click(view.getByRole('switch', { name: t('settings.cookie.use') }));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ useNaverCookies: true });
    await waitFor(() => expect(view.queryByText(/설정을 저장하지 못했어요/)).toBeNull());
  });

});

const WARNING = '옛 파일에 평문 쿠키가 남아 있습니다'; // 가져오기가 돌려주는 경고 원문(데이터)

describe('예전 설정 가져오기(설정)', () => {
  it('폴더를 골라 가져오고 경고는 Notice로 남긴다', async () => {
    vi.mocked(api.pickFolder).mockResolvedValue('D:\\tools\\chzzk');
    vi.mocked(api.importLegacy).mockResolvedValue({
      hasCookies: true,
      warnings: [WARNING],
    });
    vi.mocked(api.getSettings).mockResolvedValue({ ...base, importedFrom: 'D:\\tools\\chzzk' });
    const user = userEvent.setup();
    render(SettingsView);
    await user.click(screen.getByRole('button', { name: t('settings.legacy.pick') }));
    expect(api.importLegacy).toHaveBeenCalledWith('D:\\tools\\chzzk');
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
    // 설명 줄 = 옛 라벨 문장 + 마지막 가져오기 경로(DC-71 71.4)
    expect(
      await screen.findByText(`${t('settings.legacy.body')} ${t('settings.legacy.last', { path: 'D:\\tools\\chzzk' })}`),
    ).toBeInTheDocument();
    expect(toasts.items.map((t) => t.message)).toEqual([t('legacy.done')]);
  });

  // T71.4: 대상 명사 하나('예전 설정' 계열)·행 라벨은 명사구·설명 문장은 help 줄·고르기 컨트롤 0
  it('절 제목·행 라벨·설명 줄(DC-71 71.3·71.4)', () => {
    render(SettingsView);
    expect(screen.getByRole('heading', { name: t('settings.legacy.title') })).toBeInTheDocument();
    expect(t('settings.legacy.title')).toBe('예전 설정 가져오기');
    for (const k of ['settings.legacy.title', 'settings.legacy.label', 'settings.legacy.body', 'dialog.legacy.title', 'legacy.notFound'] as const) {
      expect(t(k)).not.toContain('이전 버전');
    }
    expect(t('settings.legacy.label')).not.toMatch(/[요다]\.$/);
    const label = screen.getByText(t('settings.legacy.label'));
    const row = label.closest('.row')!;
    expect(within(row as HTMLElement).getByText(t('settings.legacy.body'))).toHaveClass('row-help');
    expect(row.querySelectorAll('input[type="checkbox"], [role="checkbox"], [role="switch"]')).toHaveLength(0);
  });

  it('찾지 못하면 알린다', async () => {
    vi.mocked(api.pickFolder).mockResolvedValue('/empty');
    vi.mocked(api.importLegacy).mockResolvedValue(null);
    const user = userEvent.setup();
    render(SettingsView);
    await user.click(screen.getByRole('button', { name: t('settings.legacy.pick') }));
    await waitFor(() => expect(toasts.items.map((t) => t.message)).toEqual([t('legacy.notFound')]));
  });
});

// UI 개편 DC-71: 옛 D3 대화상자 → 홈 안 알림(T71.1·T71.2)
describe('예전 설정 가져오기 알림(홈, DC-71)', () => {
  const cand = (o: Partial<NonNullable<AppInfo['legacyCandidate']>> = {}) => ({
    dir: '/old',
    hasCookies: true,
    cookiesOff: false,
    ...o,
  });
  const notice = () => document.querySelector<HTMLElement>('.legacy-notice');
  beforeEach(() => resetLegacyNoticeForTest());

  it('모달이 아닌 info 알림 하나: 글자 요소 role 0·단추 둘(secondary sm)·✕ 0·포커스 그대로, 제목만 한 번 낭독', async () => {
    const say = vi.spyOn(announcer, 'say');
    settings.info = { ...info, legacyCandidate: cand() };
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    render(LegacyNotice);
    const n = notice()!;
    expect(n).not.toBeNull();
    expect(document.querySelector('[aria-modal="true"]')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(n.querySelectorAll('.notice.notice-inline.tone-info')).toHaveLength(1);
    expect(n.querySelectorAll('[role]:not(ul):not(li)')).toHaveLength(0);
    expect(n.querySelectorAll('[role="alert"], [role="status"]')).toHaveLength(0);
    const buttons = within(n).getAllByRole('button');
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([t('dialog.legacy.import'), t('common.later')]);
    for (const b of buttons) {
      // secondary = 채움(btn-primary)·ghost가 아닌 기본 단추
      expect(b).not.toHaveClass('btn-primary');
      expect(b).not.toHaveClass('btn-ghost');
      expect(b).toHaveClass('btn-sm');
    }
    expect(within(n).queryByRole('button', { name: t('common.close') })).toBeNull();
    expect(document.activeElement).toBe(outside);
    // 내용은 옛 D3 그대로: 본문 한 문장 + 항목 키 목록
    expect(within(n).getByText(t('dialog.legacy.body'))).toBeInTheDocument();
    expect(within(n).getAllByRole('listitem').map((li) => li.textContent?.trim())).toEqual([
      t('dialog.legacy.item.folder'),
      t('dialog.legacy.item.cookies'),
    ]);
    expect(say.mock.calls.map((c) => c[0])).toEqual([t('dialog.legacy.title')]);
    outside.remove();
  });

  it('[가져오기]: importLegacy(null) 1회(두 번 눌러도)·토스트 1·알림 0·사라질 때 포커스는 주소 칸, 경고는 설정에 남는다', async () => {
    settings.info = { ...info, legacyCandidate: cand() };
    let resolve!: (v: unknown) => void;
    vi.mocked(api.importLegacy).mockReturnValue(new Promise((r) => (resolve = r)) as never);
    vi.mocked(api.getSettings).mockResolvedValue({ ...base });
    const urlField = document.createElement('input');
    document.body.append(urlField);
    ui.urlTarget = { focus: () => urlField.focus() } as typeof ui.urlTarget;
    const user = userEvent.setup();
    render(LegacyNotice);
    const btn = within(notice()!).getByRole('button', { name: t('dialog.legacy.import') });
    await user.click(btn);
    await user.click(btn);
    resolve({ hasCookies: true, warnings: ['경고'] });
    await waitFor(() => expect(notice()).toBeNull());
    await waitFor(() => expect(toasts.items.map((x) => x.message)).toEqual([t('legacy.done')]));
    expect(api.importLegacy).toHaveBeenCalledTimes(1);
    expect(api.importLegacy).toHaveBeenCalledWith(null);
    expect(settings.legacyWarnings).toEqual(['경고']);
    await waitFor(() => expect(urlField).toHaveFocus());
    ui.urlTarget = null;
    urlField.remove();
  });

  it('[나중에]: 가져오지 않고 셸 표식을 지운다(answerLegacy 1회)·알림 0', async () => {
    settings.info = { ...info, legacyCandidate: cand({ hasCookies: false }) };
    vi.mocked(api.answerLegacy).mockResolvedValue(null);
    const user = userEvent.setup();
    render(LegacyNotice);
    expect(within(notice()!).getAllByRole('listitem').map((li) => li.textContent?.trim())).toEqual([
      t('dialog.legacy.item.folder'),
    ]);
    await user.click(within(notice()!).getByRole('button', { name: t('common.later') }));
    await waitFor(() => expect(notice()).toBeNull());
    expect(api.importLegacy).not.toHaveBeenCalled();
    expect(api.answerLegacy).toHaveBeenCalledTimes(1);
    expect(settings.legacyPromptDone).toBe(true);
  });

  it('옛 쿠키가 꺼진 채 들어오면 안내 한 줄, 아니면 없다', async () => {
    settings.info = { ...info, legacyCandidate: cand({ cookiesOff: true }) };
    const view = render(LegacyNotice);
    expect(screen.getByText(t('dialog.legacy.cookiesOff.help'))).toBeInTheDocument();
    view.unmount();
    settings.info = { ...info, legacyCandidate: cand() };
    render(LegacyNotice);
    expect(notice()).not.toBeNull();
    expect(screen.queryByText(t('dialog.legacy.cookiesOff.help'))).toBeNull();
  });

  it('다시 그려져도(홈 ↔ 설정 왕복) 낭독은 실행 하나에 한 번', async () => {
    const say = vi.spyOn(announcer, 'say');
    settings.info = { ...info, legacyCandidate: cand() };
    render(LegacyNotice).unmount();
    render(LegacyNotice);
    expect(notice()).not.toBeNull();
    expect(say.mock.calls.filter((c) => c[0] === t('dialog.legacy.title'))).toHaveLength(1);
  });

  // M18 리뷰 D4: 설정에서 폴더를 골라 가져오면 셸이 후보·표식을 지운다(services.rs import_legacy). 홈 알림도 답한 것으로 사라져야
  // 알림 [가져오기]가 '찾지 못했어요'를 내지 않는다(71.1 "답하기 전이면 같은 자리 1개")
  it('설정에서 폴더를 골라 가져오기에 성공하면 홈 알림이 사라진다(왕복 뒤 다시 그려도 0)', async () => {
    settings.info = { ...info, legacyCandidate: cand() };
    const home = render(LegacyNotice);
    expect(notice()).not.toBeNull();
    home.unmount();
    vi.mocked(api.pickFolder).mockResolvedValue('D:\\tools\\chzzk');
    vi.mocked(api.importLegacy).mockResolvedValue({ hasCookies: false, warnings: [] });
    const user = userEvent.setup();
    const view = render(SettingsView);
    await user.click(screen.getByRole('button', { name: t('settings.legacy.pick') }));
    await waitFor(() => expect(toasts.items.map((x) => x.message)).toEqual([t('legacy.done')]));
    view.unmount();
    render(LegacyNotice);
    expect(notice()).toBeNull();
    expect(settings.legacyCandidate).toBeNull();
    expect(api.importLegacy).toHaveBeenCalledTimes(1);
  });

  it('M19b 리뷰 D2 [가져오기]가 설정 파일 쓰기 실패(settings + 경로)면 B2, [다시 시도]는 같은 가져오기이고 또 쓰기 실패면 B2가 다시, 형식 오류면 B2가 남지 않는다', async () => {
    settings.info = { ...info, legacyCandidate: cand() };
    const write = appError('settings', { payload: { type: 'path', path: '/c/settings.json' } });
    vi.mocked(api.importLegacy).mockRejectedValue(write);
    const user = userEvent.setup();
    render(LegacyNotice);
    const banner = within(render(AppBanners).container);
    await user.click(within(notice()!).getByRole('button', { name: t('dialog.legacy.import') }));
    await waitFor(() => expect(settings.saveError).toEqual(write));
    expect(toasts.items).toHaveLength(0);
    // [다시 시도] → 같은 가져오기, 또 쓰기 실패 → B2 다시
    await user.click(await banner.findByRole('button', { name: t('action.retry') }));
    expect(api.importLegacy).toHaveBeenCalledTimes(2);
    expect(api.importLegacy).toHaveBeenLastCalledWith(null);
    await waitFor(() => expect(settings.saveError).toEqual(write));
    // 이번에는 형식 오류(경로 없는 settings): 다시 해도 같으므로 B2를 세우지 않는다
    vi.mocked(api.importLegacy).mockRejectedValue(appError('settings'));
    await user.click(await banner.findByRole('button', { name: t('action.retry') }));
    expect(api.importLegacy).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(settings.saveError).toBeNull());
    expect(banner.queryByText(t('banner.settingsError'))).toBeNull();
  });

  it('M19b 리뷰 D2 옛 settings.json 형식 오류(경로 없는 settings)는 B2가 아니라 토스트 하나', async () => {
    settings.info = { ...info, legacyCandidate: cand() };
    vi.mocked(api.importLegacy).mockRejectedValue(appError('settings', { message: '옛 settings.json 형식이 올바르지 않습니다' }));
    const user = userEvent.setup();
    render(LegacyNotice);
    await user.click(within(notice()!).getByRole('button', { name: t('dialog.legacy.import') }));
    await waitFor(() => expect(toasts.items).toHaveLength(1));
    // 제목은 원인대로 '예전 설정 파일을 읽지 못했어요'다('설정을 저장하지 못했어요'가 아니다, #341)
    expect(toasts.items.map((x) => x.message)).toEqual(['예전 설정 파일을 읽지 못했어요']);
    expect(settings.saveError).toBeNull();
  });

  it('#341 설정에서 고른 폴더의 옛 settings.json이 형식 오류면 Notice 제목이 읽기 실패이고 [설정 폴더 열기]가 없다', async () => {
    vi.mocked(api.pickFolder).mockResolvedValue('/old');
    vi.mocked(api.importLegacy).mockRejectedValue(appError('settings', { message: '옛 settings.json 형식이 올바르지 않습니다' }));
    const user = userEvent.setup();
    render(SettingsView);
    await user.click(screen.getByRole('button', { name: t('settings.legacy.pick') }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('예전 설정 파일을 읽지 못했어요');
    expect(alert).not.toHaveTextContent('설정을 저장하지 못했어요');
    expect(within(alert).queryByRole('button', { name: t('common.openConfigFolder') })).toBeNull();
  });

  it('설정에서 고른 폴더에 예전 설정이 없으면 홈 알림은 그대로 남는다(답이 아니다)', async () => {
    settings.info = { ...info, legacyCandidate: cand() };
    vi.mocked(api.pickFolder).mockResolvedValue('/empty');
    vi.mocked(api.importLegacy).mockResolvedValue(null);
    const user = userEvent.setup();
    const view = render(SettingsView);
    await user.click(screen.getByRole('button', { name: t('settings.legacy.pick') }));
    await waitFor(() => expect(toasts.items.map((x) => x.message)).toEqual([t('legacy.notFound')]));
    view.unmount();
    render(LegacyNotice);
    expect(notice()).not.toBeNull();
  });
});

describe('설정: 파일 이름 규칙', () => {
  const field = () => screen.getByRole('textbox', { name: t('settings.fileNameTemplate') });
  const saveButton = () => screen.queryByRole('button', { name: t('common.save') });
  const resetButton = () => screen.queryByRole('button', { name: t('settings.fileNameTemplate.reset') });

  async function replace(user: ReturnType<typeof userEvent.setup>, value: string) {
    await user.clear(field());
    if (value) await user.paste(value);
  }

  it('규칙이 없으면 기본 템플릿을 보이고 [저장]·[기본값으로]는 없다. 예시 이름이 뜨고 도움말이 설명으로 이어진다', async () => {
    render(SettingsView);
    expect(field()).toHaveValue(DEFAULT_FILE_NAME_TEMPLATE);
    expect(field()).toHaveAccessibleDescription(t('settings.fileNameTemplate.help'));
    expect(saveButton()).toBeNull();
    expect(resetButton()).toBeNull();
    expect(await screen.findByText(t('settings.fileNameTemplate.preview', { name: '[261018] 채널이름 - 저녁 방송.mp4' }))).toBeInTheDocument();
  });

  it('치는 동안 예시 이름만 바뀐다. 읽을 수 없는 값이어도 오류는 보이지 않고 예시 줄만 빈다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    await replace(user, '{date}_{title}');
    expect(await screen.findByText(t('settings.fileNameTemplate.preview', { name: '261018_저녁 방송.mp4' }))).toBeInTheDocument();
    expect(saveButton()).not.toBeNull();
    expect(resetButton()).not.toBeNull();

    await replace(user, '{foo}');
    await waitFor(() => expect(screen.queryByText(/^예: /)).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field()).not.toHaveAttribute('aria-invalid');
    expect(api.updateSettings).not.toHaveBeenCalled();
  });

  it('[저장]은 지금 값을 새로 검증한다. 읽을 수 없으면 저장하지 않고 칸 아래 오류·aria-invalid·포커스', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    await replace(user, '{foo}');
    await user.click(saveButton()!);
    expect(api.updateSettings).not.toHaveBeenCalled();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(t('settings.fileNameTemplate.error.unknown', { token: '{foo}' }));
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(field()).toHaveAccessibleDescription(expect.stringContaining('{foo}'));
    expect(field()).toHaveFocus();
    // 입력은 지우지 않는다
    expect(field()).toHaveValue('{foo}');
    // 오류 Notice는 행의 마지막 자식이다(DC-76 76-1: 입력칸 줄 → 예시 줄 → Notice). 단추는 입력칸과 같은 줄이라 Notice보다 앞이다
    const row = field().closest('[data-template-row]')!;
    expect(row.lastElementChild!.contains(alert)).toBe(true);
    const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(saveButton()!, alert)).toBe(true);

    // 다시 고치기 시작하면 오류가 걷힌다
    await user.paste('x');
    expect(screen.queryByRole('alert')).toBeNull();

    await replace(user, 'abc{');
    await user.click(saveButton()!);
    expect(await screen.findByRole('alert')).toHaveTextContent(t('settings.fileNameTemplate.error.brace'));
  });

  it('올바른 값은 저장하고, [기본값으로]는 확인 없이 규칙을 지워 기본 템플릿으로 돌린다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    await replace(user, '{date}_{title}');
    await user.click(saveButton()!);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ fileNameTemplate: '{date}_{title}' });
    await waitFor(() => expect(saveButton()).toBeNull());
    expect(field()).toHaveValue('{date}_{title}');
    expect(resetButton()).not.toBeNull();

    await user.click(resetButton()!);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ fileNameTemplate: null });
    await waitFor(() => expect(field()).toHaveValue(DEFAULT_FILE_NAME_TEMPLATE));
    expect(resetButton()).toBeNull();
    expect(saveButton()).toBeNull();
  });

  it('저장된 규칙이 있으면 그 값을 보이고 [기본값으로]가 있다. 저장 전에 입력만 바꾼 값은 저장하지 않고 되돌릴 수 있다', async () => {
    settings.dto = { ...base, fileNameTemplate: '{title}' };
    const user = userEvent.setup();
    render(SettingsView);
    expect(field()).toHaveValue('{title}');
    expect(saveButton()).toBeNull();
    expect(resetButton()).not.toBeNull();

    // 기본 규칙 상태에서 입력만 바꾸고 [기본값으로]: 저장된 규칙이 없으니 저장 요청 없이 입력만 돌아온다
    settings.dto = { ...base };
    await waitFor(() => expect(field()).toHaveValue(DEFAULT_FILE_NAME_TEMPLATE));
    await replace(user, '{date}_{title}');
    await user.click(resetButton()!);
    expect(field()).toHaveValue(DEFAULT_FILE_NAME_TEMPLATE);
    expect(api.updateSettings).not.toHaveBeenCalled();
  });

  it('기본 규칙에 앞 공백만 붙인 값을 저장하면 셸이 규칙 없음으로 돌려준다. 입력칸도 기본 템플릿으로 맞춰 [저장]이 남지 않는다', async () => {
    // 셸 `normalize_template`: 앞뒤 공백을 뺀 값이 기본 템플릿이면 `null`로 저장한다
    vi.mocked(api.updateSettings).mockImplementationOnce(async () => ({ ...base, fileNameTemplate: null }) as SettingsDto);
    const user = userEvent.setup();
    render(SettingsView);
    await replace(user, ` ${DEFAULT_FILE_NAME_TEMPLATE}`);
    await user.click(saveButton()!);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ fileNameTemplate: ` ${DEFAULT_FILE_NAME_TEMPLATE}` });
    await waitFor(() => expect(field()).toHaveValue(DEFAULT_FILE_NAME_TEMPLATE));
    expect(saveButton()).toBeNull();
    expect(resetButton()).toBeNull();
  });

  it('T76.4·T76.5 너무 긴 규칙의 오류 문구에는 숫자·바이트가 없다(DC-76 76-5, C-76-1). 셸 DTO의 max는 남는다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    await replace(user, '{title}LONG');
    await user.click(saveButton()!);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(t('settings.fileNameTemplate.error.tooLong'));
    expect(alert.textContent).not.toMatch(/\d/);
    expect(alert.textContent).not.toContain('바이트');
    // DTO는 그대로 상한을 싣는다(previewFor의 tooLong은 max: 64): 화면이 쓰지 않을 뿐이다
    expect(previewFor('{title}LONG')).toEqual({ status: 'invalid', error: { kind: 'tooLong', max: 64 } });
  });

  it('저장이 거부되면 입력을 지우지 않고 칸 아래에 오류를 보인다', async () => {
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('invalidInput'));
    const user = userEvent.setup();
    render(SettingsView);
    await replace(user, '{date}_{title}');
    await user.click(saveButton()!);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(field()).toHaveValue('{date}_{title}');
  });
});

describe('파일 이름 규칙 행(UI 개편 DC-76)', () => {
  const field = () => screen.getByRole('textbox', { name: t('settings.fileNameTemplate') });
  const saveButton = () => screen.queryByRole('button', { name: t('common.save') });
  const resetButton = () => screen.queryByRole('button', { name: t('settings.fileNameTemplate.reset') });
  const row = () => field().closest('[data-template-row]') as HTMLElement;
  /** 행의 자식 요소를 역할로: line(입력칸 줄을 품은 설정 행)·preview·reserve(예시 자리)·notice */
  const kinds = () =>
    [...row().children].map((c) =>
      c.classList.contains('row') ? 'line' : c.classList.contains('unsaved') ? 'unsaved' : c.classList.contains('preview-reserve') ? 'reserve' : c.classList.contains('preview') ? 'preview' : c.querySelector('.notice') ? 'notice' : c.className,
    );
  async function replace(user: ReturnType<typeof userEvent.setup>, value: string) {
    await user.clear(field());
    if (value) await user.paste(value);
  }
  /** 설정 보기에서 렌더한다(보기 전환 blur 판정이 ui.view를 본다) */
  function show() {
    ui.view = 'settings';
    ui.settingsPane = 'download';
    return render(SettingsView);
  }

  it('T76.1·T48.8 정상·형식 오류·저장 실패에서 자식 순서 = 입력칸 줄 → 예시 줄 → 저장 안 됨 → Notice(마지막), 예시가 없으면 예시 줄 없음', async () => {
    const user = userEvent.setup();
    show();
    await replace(user, '{date}_{title}');
    await screen.findByText(t('settings.fileNameTemplate.preview', { name: '261018_저녁 방송.mp4' }));
    // 정상: 입력칸 줄 → 예시 줄 → 저장 안 됨(초안 ≠ 저장값), Notice 없음. 단추는 입력칸과 같은 줄(입력칸 줄 안)
    expect(kinds()).toEqual(['line', 'preview', 'unsaved']);
    expect(row().querySelector('.field-line')!.contains(saveButton())).toBe(true);
    expect(row().querySelector('.field-line')!.contains(resetButton())).toBe(true);

    // 저장 실패: 예시 줄은 Notice 위에 남는다(DF-X08)
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('invalidInput'));
    await user.click(saveButton()!);
    await screen.findByRole('alert');
    expect(kinds()).toEqual(['line', 'preview', 'unsaved', 'notice']);

    // 형식 오류: 읽을 수 없는 값이라 예시 줄이 없고 Notice가 마지막
    await replace(user, '{foo}');
    await waitFor(() => expect(screen.queryByText(/^예: /)).toBeNull());
    await user.click(saveButton()!);
    await screen.findByRole('alert');
    expect(kinds()).toEqual(['line', 'unsaved', 'notice']);
  });

  it('T76.1 첫 예시가 오기 전에 [저장]해 형식 오류가 나면 비워 둔 예시 자리 없이 Notice가 칸 바로 아래다', async () => {
    const user = userEvent.setup();
    // 예시 응답을 끝내 보내지 않는다(디바운스 중·응답 전)
    vi.mocked(api.previewFileNameTemplate).mockImplementation(() => new Promise(() => {}));
    show();
    expect(kinds()).toEqual(['line', 'reserve']);
    await replace(user, '{foo}');
    // [저장]의 새 검증만 답한다(디바운스 예시는 여전히 오지 않는다). 누르는 순간에 걸어 둔다: 미리 걸면 느린 실행기에서
    // 디바운스 예시가 이 한 번을 먼저 가져간다
    const answerSave = () => void vi.mocked(api.previewFileNameTemplate).mockImplementationOnce(async (tpl) => previewFor(tpl));
    saveButton()!.addEventListener('click', answerSave, { capture: true, once: true });
    await user.click(saveButton()!);
    await screen.findByRole('alert');
    expect(kinds()).toEqual(['line', 'unsaved', 'notice']);
  });

  it('T76.3·T48.8 오류가 있으면 aria-describedby = 오류 id, 도움말 id, 저장 안 됨 id 순', async () => {
    const user = userEvent.setup();
    show();
    await replace(user, '{foo}');
    await user.click(saveButton()!);
    const alert = await screen.findByRole('alert');
    const ids = field().getAttribute('aria-describedby')!.split(' ');
    expect(ids).toHaveLength(3);
    expect(document.getElementById(ids[0])!.contains(alert) || alert.contains(document.getElementById(ids[0])!)).toBe(true);
    expect(document.getElementById(ids[1])).toHaveTextContent(t('settings.fileNameTemplate.help'));
    expect(document.getElementById(ids[2])).toHaveTextContent(t('settings.unsaved'));
  });

  it('T76.5 [저장]·[기본값으로]: 나타나는 조건·순서([저장] 먼저)·secondary sm 그대로', async () => {
    const user = userEvent.setup();
    show();
    expect(saveButton()).toBeNull();
    expect(resetButton()).toBeNull();
    await replace(user, '{date}_{title}');
    const btns = [...row().querySelectorAll('.field-line-actions > button')];
    expect(btns.map((b) => b.textContent?.trim())).toEqual([t('common.save'), t('settings.fileNameTemplate.reset')]);
    // secondary = 변형 클래스 없음(primary·ghost 아님), 크기 sm
    for (const b of btns) {
      expect(b).toHaveClass('btn', 'btn-sm');
      expect(b).not.toHaveClass('btn-primary');
      expect(b).not.toHaveClass('btn-ghost');
    }
    // 기본 규칙으로 되돌린 입력: 둘 다 없음
    await replace(user, DEFAULT_FILE_NAME_TEMPLATE);
    expect(saveButton()).toBeNull();
    expect(resetButton()).toBeNull();
  });

  describe('T76.2 blur 검증', () => {
    it('Shift+Tab으로 행 밖 → 300ms 안에 Notice·aria-invalid, 포커스는 옮겨 간 자리 그대로', async () => {
      const user = userEvent.setup();
      show();
      await replace(user, '{foo}');
      await user.tab({ shift: true });
      const away = document.activeElement;
      expect(row().contains(away)).toBe(false);
      const alert = await screen.findByRole('alert', {}, { timeout: 300 });
      expect(alert).toHaveTextContent(t('settings.fileNameTemplate.error.unknown', { token: '{foo}' }));
      expect(field()).toHaveAttribute('aria-invalid', 'true');
      expect(document.activeElement).toBe(away);
      expect(api.updateSettings).not.toHaveBeenCalled();
      // 값을 바꾸면 오류가 걷힌다
      await user.click(field());
      await user.paste('x');
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('blur 오류가 행 안에 생겨 아래가 밀려도 옮겨 간 포커스를 보이게 둔다(scrollIntoView nearest, M19b 리뷰 R1 점검)', async () => {
      const user = userEvent.setup();
      show();
      await replace(user, '{foo}');
      // jsdom에는 scrollIntoView가 없다: 시험 동안만 부른 요소를 적는 것으로 둔다
      const seen: Element[] = [];
      const had = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
      HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
        seen.push(this);
      };
      await user.tab();
      await user.tab();
      await user.tab();
      const away = document.activeElement!;
      expect(row().contains(away)).toBe(false);
      await screen.findByRole('alert');
      try {
        await waitFor(() => expect(seen).toContain(away));
      } finally {
        if (had) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', had);
        else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
      }
    });

    it('[저장]·[기본값으로]를 지나 행 밖으로 Tab하면 그때 검증한다. 행 안 이동(입력칸 → [저장] → [기본값으로])에는 0', async () => {
      const user = userEvent.setup();
      show();
      await replace(user, '{foo}');
      await user.tab();
      expect(document.activeElement).toBe(saveButton());
      await user.tab();
      expect(document.activeElement).toBe(resetButton());
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('alert')).toBeNull();
      await user.tab();
      expect(row().contains(document.activeElement)).toBe(false);
      expect(await screen.findByRole('alert', {}, { timeout: 300 })).toBeInTheDocument();
    });

    it('relatedTarget null + 행 안 pointerdown 직후(WebKit 단추 클릭) → 0', async () => {
      const user = userEvent.setup();
      show();
      await replace(user, '{foo}');
      const save = saveButton()!;
      save.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      field().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(api.previewFileNameTemplate).not.toHaveBeenCalledWith('{foo}', expect.anything());
    });

    it('행 밖 포인터 누름은 누름이 끝난 뒤 보기가 그대로면 검증하고, 그 사이 보기가 바뀌면([←]) 0', async () => {
      const user = userEvent.setup();
      show();
      await replace(user, '{foo}');
      // 행 밖(본문)을 누른다: 누름이 끝난 뒤 검증
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      field().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('alert')).toBeNull();
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      expect(await screen.findByRole('alert', {}, { timeout: 300 })).toBeInTheDocument();
    });

    it('[←] 누름으로 생긴 blur: 클릭이 보기를 바꾸면 0', async () => {
      const user = userEvent.setup();
      show();
      await replace(user, '{foo}');
      const before = vi.mocked(api.previewFileNameTemplate).mock.calls.length;
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      field().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      // 클릭 처리기(뒤로)가 보기를 바꾼다
      ui.goHome();
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(vi.mocked(api.previewFileNameTemplate).mock.calls.length).toBe(before);
    });

    it('Esc 등 키보드 보기 전환으로 생긴 blur → 0', async () => {
      const user = userEvent.setup();
      show();
      await replace(user, '{foo}');
      field().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      ui.escape();
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('IME 조합 중이면 0', async () => {
      const user = userEvent.setup();
      show();
      await replace(user, '{foo}');
      field().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      await user.tab({ shift: true });
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('저장값과 같으면 0, 타이핑 중에는 0', async () => {
      const user = userEvent.setup();
      settings.dto = { ...base, fileNameTemplate: '{foo}' };
      show();
      await user.click(field());
      await user.tab({ shift: true });
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('alert')).toBeNull();
      // 타이핑 중(포커스 안)에는 읽을 수 없는 값이어도 오류가 없다
      await user.click(field());
      await user.type(field(), '{{bar');
      await new Promise((r) => setTimeout(r, 400));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('늦은 응답은 버린다: 검증 응답 전에 값을 바꾸면 그 응답의 오류를 보이지 않는다', async () => {
      const user = userEvent.setup();
      show();
      await replace(user, '{foo}');
      let answer: (v: FileNameTemplatePreview) => void = () => {};
      vi.mocked(api.previewFileNameTemplate).mockImplementationOnce(() => new Promise((res) => (answer = res)));
      await user.tab({ shift: true });
      await waitFor(() => expect(api.previewFileNameTemplate).toHaveBeenLastCalledWith('{foo}'));
      await user.click(field());
      await user.paste('{date}');
      answer({ status: 'invalid', error: { kind: 'unknownToken', token: 'foo' } });
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(field()).not.toHaveAttribute('aria-invalid');
    });
  });
});

// DC-24 24-2(T24.2·T24.3의 단위 몫): 불러오는 중 자리 표시는 칸마다 불러온 뒤 컨트롤의 모양을 따르고,
// 값 칸을 담는 면만 aria-busy(제목 h2는 면 밖), 불러오면 풀린다. 픽셀 높이·윗변은 하네스 layout/load-shift가 본다
/** 저장 값이 없을 때(기본) 속도 제한 선택지 글자: 불러온 화면의 고르는 칸과 같아야 한다 */
function rateLabels(): string[] {
  return rateLimitOptions(sizeBaseOf(platform.os), null, t('settings.rateLimit.off')).map((o) => o.label);
}

describe('설정: 불러오는 중 자리 표시', () => {
  const surfaceOf = (title: string) => screen.getByRole('heading', { name: title, level: 2 }).nextElementSibling as HTMLElement;

  it.each(['windows', 'macos'] as const)('%s: 칸마다 컨트롤 모양의 자리 표시, 절 단위 aria-busy, 불러오면 풀린다', async (os) => {
    platform.set(os);
    settings.dto = null;
    const { container } = render(SettingsView);
    // 지연 표시(LOADER_DELAY_MS) 뒤에 나타난다
    await waitFor(() => expect(container.querySelectorAll('.skeleton-select')).toHaveLength(4));
    // 스위치 일곱: 받을 때마다 묻기(저장 위치, f5) + 시간대별 속도 제한(f7, 켜기 전이라 시각·값 행은 없다) + 받기 절 셋 + 알림 절 둘(f4)
    expect(container.querySelectorAll('.skeleton-switch')).toHaveLength(7);
    // 고르는 칸 자리 표시는 같은 선택지의 꺼진 Select를 숨겨 그려 폭을 잡는다(M4 리뷰 D4: 내용 폭·테두리까지 같다. 폭 견본이 선택지마다 하나)
    const ghosts = [...container.querySelectorAll('.skeleton-select')].map((sk) => sk.querySelector<HTMLButtonElement>('.skeleton-ghost button.select')!);
    expect(ghosts.map((g) => [...g.querySelectorAll('.select-size')].map((o) => o.getAttribute('data-label')))).toEqual([
      ['1', '2', '3'],
      ['1', '2', '3', '4', '5', '6', '7', '8'],
      ...[0, 1].map(() => [...rateLabels()]),
    ]);
    for (const g of ghosts) {
      expect(g.disabled).toBe(true);
      expect(g.tabIndex).toBe(-1);
      expect(g.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    // Windows는 스위치 왼쪽 상태 글자 칸까지 자리를 잡는다(글자는 숨김)
    const reserved = container.querySelectorAll('.switch-field .skeleton-switch');
    expect(reserved).toHaveLength(os === 'windows' ? 7 : 0);
    // 파일 이름 규칙 = 전폭 입력 + 예시 줄
    const tpl = container.querySelector('.template-pending')!;
    expect(tpl.querySelector('.row-stack .skeleton-control')).not.toBeNull();
    expect(tpl.querySelector('.preview-pending .skeleton-line')).not.toBeNull();
    // 글자 크기 자리 표시는 실제 선택지 묶음을 보이지 않게 그려 크기를 잡는다(포커스·접근성 트리에 없음)
    const ghost = container.querySelector('.skeleton-fit .skeleton-ghost')!;
    expect(ghost.closest('[aria-hidden="true"]')).not.toBeNull();
    expect([...ghost.querySelectorAll('input')].every((i) => i.disabled)).toBe(true);
    // 라벨·도움말·절 제목은 진짜 글자
    expect(screen.getByText(t('settings.parallel'))).toBeInTheDocument();
    expect(screen.getByText(t('settings.parallel.help'))).toBeInTheDocument();
    for (const title of [t('settings.storage'), t('card.download'), t('settings.notifications'), t('settings.view')]) {
      const surface = surfaceOf(title);
      expect(surface).toHaveAttribute('aria-busy', 'true');
      expect(surface.querySelectorAll('h2, h3')).toHaveLength(0);
    }
    settings.dto = { ...base };
    await waitFor(() => expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(0));
    expect(container.querySelectorAll('.skeleton')).toHaveLength(0);
    expect(screen.getAllByRole('switch')).toHaveLength(7);
  });

  // M4 리뷰 D5: 읽기가 실패해 끝나면 불러오는 중이 아니다. aria-busy·자리 표시가 풀리고, 설정 화면에 다시 들어오면 다시 읽는다
  it('설정을 못 읽으면 aria-busy와 자리 표시를 풀고, 화면에 다시 들어오면 다시 읽는다', async () => {
    settings.dto = null;
    vi.mocked(api.getSettings).mockRejectedValue(appError('internal'));
    vi.mocked(api.appInfo).mockResolvedValue({ ...info });
    await settings.load();
    expect(settings.loadFailed).toBe(true);
    // 다시 들어와 다시 읽는 동안은 불러오는 중이다(실패 뒤에는 다시 풀린다)
    let answer: (v: SettingsDto) => void = () => {};
    vi.mocked(api.getSettings).mockReset();
    vi.mocked(api.getSettings).mockImplementationOnce(() => new Promise((res) => (answer = res)));
    const { container } = render(SettingsView);
    await waitFor(() => expect(api.getSettings).toHaveBeenCalledTimes(1));
    expect(surfaceOf(t('card.download'))).toHaveAttribute('aria-busy', 'true');
    answer({ ...base });
    await waitFor(() => expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(0));
    expect(screen.getAllByRole('switch')).toHaveLength(7);
  });

  it('다시 읽기도 실패하면 바쁨이 남지 않고 자리 표시도 그리지 않는다', async () => {
    settings.dto = null;
    vi.mocked(api.getSettings).mockRejectedValue(appError('internal'));
    vi.mocked(api.appInfo).mockResolvedValue({ ...info });
    await settings.load();
    const { container } = render(SettingsView);
    await waitFor(() => expect(api.getSettings).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(settings.loadFailed).toBe(true));
    // 지연 표시 시간이 지나도 자리 표시가 나타나지 않는다
    await new Promise((r) => setTimeout(r, LOADER_DELAY_MS + 300));
    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(0);
    expect(container.querySelectorAll('.skeleton')).toHaveLength(0);
  });

  // M4 리뷰 D6: app_info가 두 번 다 실패해 OS를 모르는 채로 설정만 읽혔으면, 설정 화면에 들어올 때 앱 정보를 다시 묻는다
  it('OS를 모르면 설정 화면에 들어올 때 앱 정보를 다시 물어 OS에 맞는 폴더 단추를 그린다', async () => {
    platform.set(null);
    vi.mocked(api.appInfo).mockResolvedValue({ ...info, platform: 'linux' });
    render(SettingsView);
    expect(await screen.findByRole('button', { name: revealLabel('linux') })).toBeInTheDocument();
    expect(api.appInfo).toHaveBeenCalledTimes(1);
    expect(platform.known).toBe('linux');
  });

  it('OS를 이미 알면 앱 정보를 다시 묻지 않는다', async () => {
    render(SettingsView);
    await new Promise((r) => setTimeout(r, 0));
    expect(api.appInfo).not.toHaveBeenCalled();
    expect(api.getSettings).not.toHaveBeenCalled();
  });

  it('불러온 직후 첫 예시 이름이 오기 전에도 예시 줄 자리를 비워 둔다(행이 줄었다 느는 것을 막음)', async () => {
    let answer: (v: FileNameTemplatePreview) => void = () => {};
    vi.mocked(api.previewFileNameTemplate).mockImplementation(() => new Promise((res) => (answer = res)));
    const { container } = render(SettingsView);
    const reserve = container.querySelector('.preview-reserve');
    expect(reserve).not.toBeNull();
    expect(reserve).toHaveAttribute('aria-hidden', 'true');
    await waitFor(() => expect(api.previewFileNameTemplate).toHaveBeenCalled());
    answer(previewFor(DEFAULT_FILE_NAME_TEMPLATE));
    expect(await screen.findByText(t('settings.fileNameTemplate.preview', { name: '[261018] 채널이름 - 저녁 방송.mp4' }))).toBeInTheDocument();
    expect(container.querySelector('.preview-reserve')).toBeNull();
  });
});

// DC-27(M12 리뷰 D2): 설정 화면의 오류 Notice도 본문이 '관리자에게 보내 주세요'면 같은 Notice 안에 [문제 보고용 정보 복사] + [도움말 보기: 문제를 보고할 때]
describe('설정 오류 Notice의 관리자 연락 경로', () => {
  const ADMIN = appError('internal', { message: '합성 내부 오류' });

  async function expectReportPath(user: ReturnType<typeof userEvent.setup>) {
    const title = await screen.findByText(errorCopy(ADMIN, { place: 'other' }).title);
    const notice = title.closest('.notice') as HTMLElement;
    expect(notice).toHaveTextContent('관리자에게');
    const copy = within(notice).getByRole('button', { name: t('action.copyReport') });
    const link = within(notice).getByRole('link', { name: helpLinkLabel('report') });
    vi.mocked(api.openWebPage).mockResolvedValue(undefined as never);
    await user.click(link);
    expect(api.openWebPage).toHaveBeenCalledWith('help', 'report');
    await user.click(copy);
    await waitFor(() => expect(copy).toHaveTextContent(t('action.copied')));
    expect(await navigator.clipboard.readText()).toContain('code: internal');
  }

  it('네이버 로그인 정보 저장 실패(internal)', async () => {
    vi.mocked(api.setNaverCookies).mockRejectedValueOnce(ADMIN);
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    await user.type(screen.getByLabelText('NID_AUT', { selector: 'input' }), 'A');
    await user.type(screen.getByLabelText('NID_SES', { selector: 'input' }), 'B');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    await expectReportPath(user);
  });

  it('옛 설정 가져오기 실패(internal)', async () => {
    vi.mocked(api.pickFolder).mockResolvedValue('/old');
    vi.mocked(api.importLegacy).mockRejectedValueOnce(ADMIN);
    const user = userEvent.setup();
    render(SettingsView);
    await user.click(screen.getByRole('button', { name: t('settings.legacy.pick') }));
    await expectReportPath(user);
  });

  it('파일 이름 규칙 저장 실패(internal)', async () => {
    vi.mocked(api.updateSettings).mockRejectedValueOnce(ADMIN);
    const user = userEvent.setup();
    render(SettingsView);
    const field = screen.getByRole('textbox', { name: t('settings.fileNameTemplate') });
    await user.clear(field);
    await user.paste('{date}_{title}');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    await expectReportPath(user);
  });

  it('관리자에게 보내지 않는 오류(invalidInput)에는 복사 단추·도움말 링크가 없다', async () => {
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('invalidInput'));
    const user = userEvent.setup();
    render(SettingsView);
    const field = screen.getByRole('textbox', { name: t('settings.fileNameTemplate') });
    await user.clear(field);
    await user.paste('{date}_{title}');
    await user.click(screen.getByRole('button', { name: t('common.save') }));
    const alert = await screen.findByRole('alert');
    expect(errorCopy(appError('invalidInput'), { place: 'other' }).body ?? '').not.toContain('관리자에게');
    const notice = alert.closest('.notice') as HTMLElement;
    expect(within(notice).queryByRole('button', { name: t('action.copyReport') })).toBeNull();
    expect(within(notice).queryByRole('link')).toBeNull();
  });
});

// UI 개편 DC-74(T74.1): 절 목록·순서, 절마다 h2 + 그 h2로 aria-labelledby된 그룹 하나, h2 없는 최상위 펼침 0,
// 네이버 로그인 정보 펼침 행은 앱이 잠기지 않은 모든 인증 상태에서 정확히 하나이고 계정 그룹의 마지막 행이다
describe('왼쪽 목록(ADR-0814)', () => {
  const tab = (name: string) => screen.getByRole('tab', { name });
  const shown = () => [...document.querySelectorAll<HTMLElement>('[data-settings-pane]:not(.pane-off)')].map((e) => e.dataset.settingsPane);

  it('다섯 묶음이 차례대로 놓이고 고른 하나만 보인다. 저장 위치는 다운로드에, 예전 설정은 정보에 있다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    const list = screen.getByRole('tablist', { name: t('header.settings') });
    expect(list).toHaveAttribute('aria-orientation', 'vertical');
    const names = within(list).getAllByRole('tab').map((e) => e.textContent?.trim());
    expect(names).toEqual([t('card.download'), t('settings.notifications'), t('settings.view'), t('settings.account'), t('settings.about.title')]);
    const heads = (id: string) => [...document.querySelectorAll(`[data-settings-pane="${id}"] h2`)].map((e) => e.textContent?.trim());
    expect(heads('download')).toEqual([t('settings.storage'), t('card.download')]);
    expect(heads('about')).toEqual([t('settings.about.title'), t('settings.legacy.title')]);
    expect(shown()).toEqual(['download']);
    await user.click(tab(t('settings.view')));
    expect(shown()).toEqual(['view']);
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', tab(t('settings.view')).id);
    await user.keyboard('{ArrowDown}');
    expect(shown()).toEqual(['account']);
    expect(tab(t('settings.account'))).toHaveFocus();
  });

  it('화면을 나갔다 와도 보던 묶음이고, 목표 절로 들어가면 그 묶음이 열린다', async () => {
    const user = userEvent.setup();
    const first = render(SettingsView);
    await user.click(tab(t('settings.notifications')));
    first.unmount();
    render(SettingsView);
    expect(shown()).toEqual(['notifications']);
    ui.goSettings({ about: true });
    await waitFor(() => expect(shown()).toEqual(['about']));
    ui.goSettings({ cookies: true });
    await waitFor(() => expect(shown()).toEqual(['account']));
    ui.settingsPane = 'view';
    ui.goSettings({ account: true });
    await waitFor(() => expect(shown()).toEqual(['account']));
    ui.settingsPane = 'view';
    ui.goSettings();
    await tick();
    expect(shown()).toEqual(['view']);
  });

  it('치던 글은 다른 묶음을 보고 와도 남고, 옮긴 뒤에는 형식 오류를 띄우지 않는다', async () => {
    const user = userEvent.setup();
    ui.view = 'settings';
    ui.settingsPane = 'download';
    render(SettingsView);
    const box = screen.getByRole('textbox', { name: t('settings.fileNameTemplate') });
    await user.clear(box);
    await user.type(box, '{{foo}');
    const calls = vi.mocked(api.previewFileNameTemplate).mock.calls.length;
    await user.click(tab(t('settings.view')));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(vi.mocked(api.previewFileNameTemplate).mock.calls.length).toBe(calls);
    await user.click(tab(t('card.download')));
    expect(screen.getByRole('textbox', { name: t('settings.fileNameTemplate') })).toHaveValue('{foo}');
  });

  it('저장이 끝나기 전에 다른 묶음으로 옮긴 뒤 실패하면 맨 위에도 알린다. 보고 있던 묶음이면 행 아래 하나뿐이다', async () => {
    const user = userEvent.setup();
    ui.view = 'settings';
    render(SettingsView);
    const above = () => screen.queryAllByRole('alert').filter((e) => !e.closest('[data-settings-pane]'));
    let fail: (e: unknown) => void = () => {};
    vi.mocked(api.updateSettings).mockImplementationOnce(() => new Promise((_, no) => (fail = no)));
    await user.click(screen.getByRole('switch', { name: t('settings.keepAwake') }));
    await user.click(tab(t('settings.view')));
    fail({ code: 'settings', message: '합성 실패' });
    await waitFor(() => expect(above()).toHaveLength(1));
    // 다음 저장이 되면 사라진다
    await user.click(tab(t('card.download')));
    await user.click(screen.getByRole('switch', { name: t('settings.keepAwake') }));
    await waitFor(() => expect(above()).toHaveLength(0));
    vi.mocked(api.updateSettings).mockRejectedValueOnce({ code: 'settings', message: '합성 실패' });
    await user.click(screen.getByRole('switch', { name: t('settings.keepAwake') }));
    await waitFor(() => expect(settings.rowFailure?.row).toBe('keepAwake'));
    expect(above()).toHaveLength(0);
  });
});

describe('설정 구조(DC-74)', () => {
  const ORDER = () => [t('settings.storage'), t('card.download'), t('settings.notifications'), t('settings.view'), t('settings.account'), t('settings.about.title'), t('settings.legacy.title')];

  function shape() {
    const root = document.querySelector('[data-settings-root]')!;
    const sections = [...root.querySelectorAll('[data-settings-pane] > .settings-section')];
    expect(root.querySelectorAll('.settings-section')).toHaveLength(sections.length);
    const titles = sections.map((sec) => {
      const h2s = sec.querySelectorAll('h2');
      expect(h2s, sec.outerHTML.slice(0, 120)).toHaveLength(1);
      const groups = sec.querySelectorAll(`[aria-labelledby="${h2s[0].id}"]`);
      expect(groups).toHaveLength(1);
      // h2 없는 최상위 펼침 0: 절의 바로 아래에 details·펼침 단추가 없다
      expect(sec.matches('details')).toBe(false);
      expect(sec.querySelector(':scope > details, :scope > [aria-expanded]')).toBeNull();
      return h2s[0].textContent?.trim();
    });
    const cookies = [...root.querySelectorAll('details')].filter((d) => d.querySelector(':scope > summary .row-label')?.textContent === t('dialog.legacy.item.cookies'));
    const account = sections[ORDER().indexOf(t('settings.account'))];
    const group = account.querySelector(`[aria-labelledby="${account.querySelector('h2')!.id}"]`)!;
    return { titles, cookies, group };
  }

  const DISABLED: AuthStatusDto = { ...signedIn, state: 'disabled', channelId: null, channelName: null, verifiedAt: null };

  it('disabled(로그인 기능 꺼짐): 절이 모두 순서대로, 계정 절은 h2 + 네이버 로그인 정보 행 하나', () => {
    auth.apply(DISABLED);
    expect(auth.signedIn).toBe(false);
    render(SettingsView);
    const { titles, cookies, group } = shape();
    expect(titles).toEqual(ORDER());
    expect(cookies).toHaveLength(1);
    expect([...group.children]).toEqual([cookies[0]]);
  });

  it('signedIn·오프라인: 쿠키 행은 하나이고 계정 그룹의 마지막 행이다', async () => {
    for (const s of [signedIn, { ...signedIn, offline: { since: 1_760_000_000, graceUntil: 1_760_100_000 } }]) {
      auth.apply(s);
      const view = render(SettingsView);
      const { titles, cookies, group } = shape();
      expect(titles).toEqual(ORDER());
      expect(cookies).toHaveLength(1);
      expect(group.lastElementChild).toBe(cookies[0]);
      expect(group.children.length).toBeGreaterThan(1);
      view.unmount();
    }
  });

  it('로그아웃(signedIn → disabled)해도 쿠키 행과 저장 상태는 그대로다(로그아웃은 쿠키를 지우지 않는다)', async () => {
    settings.dto = { ...base, naverCookiesSaved: true, useNaverCookies: true };
    auth.apply(signedIn);
    render(SettingsView);
    auth.apply(DISABLED);
    await waitFor(() => expect(shape().group.children).toHaveLength(1));
    expect(shape().cookies).toHaveLength(1);
    expect(cookieRow().querySelector(':scope > summary .row-help')).toHaveTextContent(t('settings.cookie.saved'));
    expect(api.clearNaverCookies).not.toHaveBeenCalled();
  });

  it('펼침 중첩은 2단까지(쿠키 행 > 값을 찾는 방법)', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    await openCookies(user);
    await user.click(screen.getByText(t('settings.cookie.howto')));
    const depth = (e: Element) => {
      let n = 0;
      for (let a: Element | null = e; a; a = a.parentElement) if (a.matches('details')) n++;
      return n;
    };
    const all = [...document.querySelectorAll('[data-settings-root] details')];
    // 쿠키 행 안에는 [값을 찾는 방법] 하나뿐이다. 다른 절의 펼침(정보 절 '복사할 내용', 셸 F3-M4)은 1단이다
    const cookie = all.find((d) => d.querySelector(':scope > summary')?.textContent?.includes(t('dialog.legacy.item.cookies')));
    expect(cookie?.querySelectorAll('details').length).toBe(1);
    expect(all.filter((d) => d !== cookie && !cookie?.contains(d)).every((d) => depth(d) === 1)).toBe(true);
    expect(Math.max(...all.map(depth))).toBe(2);
  });
});

// f4 알림 종류별 켜고 끄기(F4-M2, DC-F4.4·F4.6·F4.10): 알림 절 = h2 + 스위치 둘(완료·문제) + 두 행이 함께 쓰는 도움말 한 줄
describe('설정 › 알림(f4)', () => {
  const section = () => screen.getByRole('heading', { name: t('settings.notifications'), level: 2 }).closest('.settings-section') as HTMLElement;

  it('AC-F4-05: 알림 절의 role=switch는 둘이고, 절은 받기 다음·보기 앞이다(전체 끄기·주의 요청 행 없음)', () => {
    render(SettingsView);
    const sw = within(section()).getAllByRole('switch');
    expect(sw).toHaveLength(2);
    expect(sw.map((s) => s.getAttribute('aria-labelledby') && document.getElementById(s.getAttribute('aria-labelledby')!)?.textContent)).toEqual([
      t('settings.notifyCompleted'),
      t('settings.notifyProblems'),
    ]);
    // Tab 순서: 완료 → 문제(DOM 순서, tabindex 없음)
    expect(sw.every((s) => s.tabIndex === 0)).toBe(true);
    expect(sw[0].compareDocumentPosition(sw[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const titles = [...document.querySelectorAll('[data-settings-root] h2')].map((h) => h.textContent?.trim());
    const at = titles.indexOf(t('settings.notifications'));
    expect(titles[at - 1]).toBe(t('card.download'));
    expect(titles[at + 1]).toBe(t('settings.view'));
  });

  it('AC-F4-05: 기본 켬, 끄면 그 키 하나만 담은 패치를 바로 보낸다(완료·문제 따로)', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    const done = screen.getByRole('switch', { name: t('settings.notifyCompleted') });
    const problems = screen.getByRole('switch', { name: t('settings.notifyProblems') });
    expect(done).toHaveAttribute('aria-checked', 'true');
    expect(problems).toHaveAttribute('aria-checked', 'true');
    await user.click(done);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ notifyCompleted: false });
    await user.click(problems);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ notifyProblems: false });
    expect(api.updateSettings).toHaveBeenCalledTimes(2);
    await user.click(done);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ notifyCompleted: true });
  });

  it('저장된 값(끔)을 그대로 보인다', () => {
    settings.dto = { ...base, notifyCompleted: false, notifyProblems: false };
    render(SettingsView);
    expect(screen.getByRole('switch', { name: t('settings.notifyCompleted') })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: t('settings.notifyProblems') })).toHaveAttribute('aria-checked', 'false');
  });

  it('AC-F4-06: 두 스위치가 같은 도움말 한 줄을 aria-describedby로 갖고, 그 줄은 절 그룹 안에 하나다', () => {
    render(SettingsView);
    const sw = within(section()).getAllByRole('switch');
    const ids = sw.map((s) => s.getAttribute('aria-describedby'));
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
    const help = document.getElementById(ids[0]!)!;
    expect(help).not.toBeNull();
    expect(section().contains(help)).toBe(true);
    for (const s of sw) expect(s).toHaveAccessibleDescription(t('settings.notifications.help'));
    expect(within(section()).getAllByText(t('settings.notifications.help'))).toHaveLength(1);
  });

  // 설정 화면 안의 저장 실패는 B2가 아니라 조작한 행 아래 Notice다(UI 개편 M19b DC-87, ADR-0097. f4 알림 절과 합칠 때 이 시험을 그 규칙으로 옮겼다)
  it('설정 파일 저장 실패: 알림 행 아래 Notice가 뜨고 B2는 없으며, 스위치가 저장된 값(켬)으로 돌아간다', async () => {
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings'));
    const user = userEvent.setup();
    render(SettingsView);
    const banner = within(render(AppBanners).container);
    await user.click(screen.getByRole('switch', { name: t('settings.notifyProblems') }));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ notifyProblems: false });
    await waitFor(() => expect(document.querySelector('[data-save-row="notifyProblems"]')!.nextElementSibling?.querySelector('[role="alert"]')).not.toBeNull());
    expect(settings.rowFailure?.row).toBe('notifyProblems');
    expect(document.querySelectorAll('[data-save-failed]')).toHaveLength(1);
    expect(banner.queryByText(t('banner.settingsError'))).toBeNull();
    await waitFor(() => expect(screen.getByRole('switch', { name: t('settings.notifyProblems') })).toHaveAttribute('aria-checked', 'true'));
  });
});
// f7 F7-M5(DC-F7.2·F7.3, AC-F7-06·07 [frontend] 몫, 사양 S-10): 받기 절 전체 속도 행 바로 아래 시간대 묶음
describe('설정: 시간대별 속도 제한', () => {
  /** 지금 현지 분(시험 환경 시간대 그대로, 화면과 같은 오프셋) */
  const nowMinute = () => localMinuteOfDay(Date.now(), -new Date().getTimezoneOffset());
  const win = (over: Partial<SettingsDto['rateWindow']> = {}) => ({ ...base.rateWindow, ...over });
  const name = (row: string, unit: 'hour' | 'minute') => `${t(row as 'range.start')} ${t(`schedule.${unit}`)}`;

  it('스위치는 전체 속도 행 바로 아래·도움말 describedby·기본 꺼짐이고, 꺼진 동안 시각·값 행이 없다', async () => {
    const user = userEvent.setup();
    render(SettingsView);
    const sw = screen.getByRole('switch', { name: t('settings.rateWindow') });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw).toHaveAccessibleDescription(t('settings.rateWindow.help'));
    const row = sw.closest('.row') as HTMLElement;
    expect((row.previousElementSibling as HTMLElement).querySelector('.row-label')).toHaveTextContent(t('settings.totalRate'));
    expect(row.closest('.settings-section')?.querySelector('h2')).toHaveTextContent(t('card.download'));
    expect(screen.queryByText(t('range.start'))).toBeNull();
    expect(screen.queryByRole('combobox', { name: t('settings.rateWindow.limit') })).toBeNull();
    await user.click(sw);
    // 켜기는 enabled만 보낸다(시각·값을 지우거나 새로 쓰지 않는다, DC-F7.2)
    expect(api.updateSettings).toHaveBeenLastCalledWith({ rateWindow: { enabled: true } });
  });

  it('켜져 있으면 시작·끝(시·분)·이 시간대의 최대 속도 행이 저장값으로 보인다', async () => {
    const user = userEvent.setup();
    settings.dto = { ...base, rateWindow: win({ enabled: true, start: 23 * 60 + 30, end: 6 * 60, totalRateLimit: 5_000_000 }) };
    render(SettingsView);
    expect(shownValue(screen.getByRole('combobox', { name: name('range.start', 'hour') }))).toBe('오후 11');
    expect(shownValue(screen.getByRole('combobox', { name: name('range.start', 'minute') }))).toBe('30');
    expect(shownValue(screen.getByRole('combobox', { name: name('range.end', 'hour') }))).toBe('오전 6');
    expect(shownValue(screen.getByRole('combobox', { name: name('range.end', 'minute') }))).toBe('00');
    const limit = screen.getByRole('combobox', { name: t('settings.rateWindow.limit') });
    expect(shownValue(limit)).toBe('5.0MB/s');
    // 같은 rateLimitOptions(DC-75): 전체 속도 칸과 선택지가 같다
    expect(await readOptions(user, limit)).toEqual(await readOptions(user, screen.getByRole('combobox', { name: t('settings.totalRate') })));
    // 단위 글자 '시'·'분'은 보이는 라벨이다
    expect(screen.getAllByText(t('schedule.hour'), { selector: '.time-unit' })).toHaveLength(2);
    expect(screen.getAllByText(t('schedule.minute'), { selector: '.time-unit' })).toHaveLength(2);
  });

  it('시각·값을 고르면 그 칸만 패치하고, 시작 칸에서 끝과 같아지는 선택지는 막혀 있다(AC-F7-06)', async () => {
    settings.dto = { ...base, rateWindow: win({ enabled: true, start: 480, end: 1200 }) };
    const user = userEvent.setup();
    render(SettingsView);
    const sh = screen.getByRole('combobox', { name: name('range.start', 'hour') });
    // 끝 20:00과 같아지는 시작 시 20은 막혀 있다. 끝 칸에서는 시작 08:00과 같아지는 8이 막혀 있다
    const blocked = async (box: HTMLElement) => {
      const out = (await openOptions(user, box)).filter(isDisabled).map((o) => o.textContent?.trim());
      await user.keyboard('{Escape}');
      return out;
    };
    expect(await blocked(sh)).toEqual([hourLabelOf(20)]);
    const eh = screen.getByRole('combobox', { name: name('range.end', 'hour') });
    expect(await blocked(eh)).toEqual([hourLabelOf(8)]);
    await pickOption(user, sh, hourLabelOf(22));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ rateWindow: { start: 22 * 60 } });
    await pickOption(user, screen.getByRole('combobox', { name: name('range.end', 'minute') }), '45');
    expect(api.updateSettings).toHaveBeenLastCalledWith({ rateWindow: { end: 20 * 60 + 45 } });
    await pickOption(user, screen.getByRole('combobox', { name: t('settings.rateWindow.limit') }), '10.0MB/s');
    expect(api.updateSettings).toHaveBeenLastCalledWith({ rateWindow: { totalRateLimit: 10_000_000 } });
    await pickOption(user, screen.getByRole('combobox', { name: t('settings.rateWindow.limit') }), t('settings.rateLimit.off'));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ rateWindow: { totalRateLimit: null } });
    // 어느 패치도 시작 == 끝을 만들지 않았다
    for (const [p] of vi.mocked(api.updateSettings).mock.calls) {
      const w = { ...base.rateWindow, start: 480, end: 1200, ...(p.rateWindow ?? {}) };
      expect(w.start).not.toBe(w.end);
    }
  });

  it('끄면 enabled만 보내고 시각·값 행이 사라진다(저장값은 그대로, 다시 켜면 같은 값)', async () => {
    settings.dto = { ...base, rateWindow: win({ enabled: true, start: 60, end: 120, totalRateLimit: 2_000_000 }) };
    const user = userEvent.setup();
    render(SettingsView);
    await user.click(screen.getByRole('switch', { name: t('settings.rateWindow') }));
    expect(api.updateSettings).toHaveBeenLastCalledWith({ rateWindow: { enabled: false } });
  });

  it('적용 중(켬 + 지금 시간대 안)이면 값 행 아래에 C-f7-10 한 줄이 값 칸의 설명으로 붙고, 밖이거나 꺼짐이면 없다(AC-F7-07)', () => {
    const m = nowMinute();
    const start = Math.floor(m / 15) * 15;
    const inside = win({ enabled: true, start, end: (start + 60) % 1440 });
    settings.dto = { ...base, rateWindow: inside };
    const { unmount } = render(SettingsView);
    const limit = screen.getByRole('combobox', { name: t('settings.rateWindow.limit') });
    expect(limit).toHaveAccessibleDescription(rateWindowNote());
    expect(screen.getByText(t('job.group.rateWindowActive'))).toHaveClass('row-help');
    expect(screen.getByText(t('job.group.rateWindowActive')).textContent).toBe(rateWindowNote());
    unmount();

    // 밖: 지금보다 두 시간 뒤부터 한 시간
    const later = (start + 120) % 1440;
    settings.dto = { ...base, rateWindow: win({ enabled: true, start: later, end: (later + 60) % 1440 }) };
    const r2 = render(SettingsView);
    expect(screen.getByRole('combobox', { name: t('settings.rateWindow.limit') })).not.toHaveAccessibleDescription();
    expect(screen.queryByText(t('job.group.rateWindowActive'))).toBeNull();
    r2.unmount();

    // 꺼짐: 값 행 자체가 없고 표시도 없다
    settings.dto = { ...base, rateWindow: { ...inside, enabled: false } };
    render(SettingsView);
    expect(screen.queryByText(t('job.group.rateWindowActive'))).toBeNull();
  });
});


// UI 개편 DC-48 ⑤~⑨(설정의 저장 안 한 입력)·DC-87 87-2(파일 이름 규칙 저장 실패)
describe('저장 안 한 입력·파일 이름 규칙 저장 실패(UI 개편 M19b)', () => {
  const field = () => screen.getByRole('textbox', { name: t('settings.fileNameTemplate') });
  const row = () => field().closest('[data-template-row]') as HTMLElement;
  const saveButton = () => within(row()).queryByRole('button', { name: t('common.save') });
  function show() {
    ui.view = 'settings';
    return render(SettingsView);
  }

  it('T87.6 템플릿 [저장]이 설정 파일 오류로 실패하면 행의 마지막 자식 Notice, 입력값·[저장] 유지, B2 0', async () => {
    const user = userEvent.setup();
    show();
    await user.clear(field());
    await user.paste('{date}_{title}');
    vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings'));
    await user.click(saveButton()!);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('설정을 저장하지 못했어요');
    expect(row().lastElementChild!.contains(alert)).toBe(true);
    expect(field()).toHaveValue('{date}_{title}');
    expect(saveButton()).not.toBeNull();
    expect(settings.saveError).toBeNull();
    expect(within(alert.closest('.notice') as HTMLElement).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([t('common.openConfigFolder')]);
  });

  it('T48.5(단위) 설정 화면을 떠났다 돌아와도 파일 이름 규칙·쿠키 초안과 [저장]이 남고 묻는 대화상자가 없다', async () => {
    const user = userEvent.setup();
    for (let i = 0; i < 5; i++) {
      const view = show();
      if (i === 0) {
        await user.clear(field());
        await user.paste('{date}_{channel}_{title}');
        await openCookies(user);
        await user.type(screen.getByLabelText('NID_AUT', { selector: 'input' }), '합성값');
      }
      expect(field()).toHaveValue('{date}_{channel}_{title}');
      expect(saveButton()).not.toBeNull();
      expect(within(row()).getByText(t('settings.unsaved'))).toBeInTheDocument();
      // 초안이 있으면 쿠키 펼침도 펼친 채 돌아온다
      expect(screen.getByLabelText('NID_AUT', { selector: 'input' })).toHaveValue('합성값');
      expect(screen.queryByRole('alertdialog')).toBeNull();
      view.unmount();
    }
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(api.setNaverCookies).not.toHaveBeenCalled();
  });

  it('T48.6 초안이 사라지는 조건: 저장 성공·[기본값으로]·쿠키 [지우기] 성공, 바깥 저장값 변경은 같은 값 초안만', async () => {
    const user = userEvent.setup();
    show();
    // 저장 성공
    await user.clear(field());
    await user.paste('{date}_{title}');
    expect(settings.templateDraft).toBe('{date}_{title}');
    await user.click(saveButton()!);
    await waitFor(() => expect(settings.templateDraft).toBeNull());
    // [기본값으로]
    await user.clear(field());
    await user.paste('{title} {no}');
    await user.click(within(row()).getByRole('button', { name: t('settings.fileNameTemplate.reset') }));
    await waitFor(() => expect(settings.templateDraft).toBeNull());
    expect(field()).toHaveValue(DEFAULT_FILE_NAME_TEMPLATE);
    // 바깥 경로: 저장값이 초안과 같아지면 그 초안만 사라지고, 다른 값이면 초안과 '저장 안 됨'이 남는다
    await user.clear(field());
    await user.paste('{title} A');
    settings.cookieDraft.nidAut = '쿠키초안';
    vi.mocked(api.getSettings).mockResolvedValueOnce({ ...base, fileNameTemplate: '{title} B' });
    await settings.refresh();
    await tick();
    expect(settings.templateDraft).toBe('{title} A');
    expect(field()).toHaveValue('{title} A');
    expect(within(row()).getByText(t('settings.unsaved'))).toBeInTheDocument();
    vi.mocked(api.getSettings).mockResolvedValueOnce({ ...base, fileNameTemplate: '{title} A' });
    await settings.refresh();
    expect(settings.templateDraft).toBeNull();
    expect(settings.cookieDraft.nidAut).toBe('쿠키초안');
    // 쿠키 [지우기] 성공
    settings.dto = { ...settings.dto!, naverCookiesSaved: true };
    vi.mocked(api.clearNaverCookies).mockResolvedValue({ ...base, naverCookiesSaved: false });
    await settings.clearCookies();
    expect(settings.cookieDraft).toEqual({ nidAut: '', nidSes: '' });
    // 쿠키 [지우기] 실패는 초안을 남긴다
    settings.cookieDraft.nidSes = '남는값';
    vi.mocked(api.clearNaverCookies).mockRejectedValueOnce(appError('io'));
    await settings.clearCookies();
    expect(settings.cookieDraft.nidSes).toBe('남는값');
  });

  it('T48.7 쿠키 초안 문자열은 저장 command 인자 밖의 IPC·console·title·data-*에 0번, 저장소 API를 쓰지 않는다', async () => {
    const SECRET = 'SECRETDRAFT9';
    const logs: string[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) =>
      vi.spyOn(console, k).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' '))),
    );
    try {
      const user = userEvent.setup();
      const view = show();
      await openCookies(user);
      await user.type(screen.getByLabelText('NID_AUT', { selector: 'input' }), SECRET);
      await user.type(screen.getByLabelText('NID_SES', { selector: 'input' }), 'S2');
      view.unmount();
      show();
      vi.mocked(api.updateSettings).mockRejectedValueOnce(appError('settings'));
      await user.click(screen.getByRole('switch', { name: t('settings.keepAwake') }));
      await screen.findByRole('alert');
      // 저장 command 말고 어떤 api 호출의 인자에도 없다
      for (const [name, f] of Object.entries(api)) {
        if (name === 'setNaverCookies') continue;
        for (const call of vi.mocked(f as (...a: unknown[]) => unknown).mock.calls) expect(JSON.stringify(call)).not.toContain(SECRET);
      }
      expect(logs.join('\n')).not.toContain(SECRET);
      expect(document.title).not.toContain(SECRET);
      for (const el of document.querySelectorAll('*')) {
        for (const a of el.attributes) if (a.name !== 'value') expect(a.value, a.name).not.toContain(SECRET);
      }
    } finally {
      for (const s of spies) s.mockRestore();
    }
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = ['stores/settings.svelte.ts', 'components/settings/CookieSection.svelte', 'components/settings/FileNameTemplateRow.svelte'].map((f) =>
      readFileSync(join(__dirname, '..', '..', f), 'utf8'),
    );
    for (const s of src) expect(s).not.toMatch(/localStorage|sessionStorage|indexedDB/);
  });

  it('T48.8 저장 안 됨: 값이 있는 쿠키 칸에만 칸의 설명으로, 즉시 저장 컨트롤에는 0, 글자는 보조 글 색', async () => {
    const user = userEvent.setup();
    show();
    // 즉시 저장 컨트롤(스위치·Select·라디오)에는 없다
    expect(screen.queryAllByText(t('settings.unsaved'))).toHaveLength(0);
    await openCookies(user);
    const aut = screen.getByLabelText('NID_AUT', { selector: 'input' });
    const ses = screen.getByLabelText('NID_SES', { selector: 'input' });
    expect(screen.queryAllByText(t('settings.unsaved'))).toHaveLength(0);
    await user.type(aut, 'a');
    const marks = screen.getAllByText(t('settings.unsaved'));
    expect(marks).toHaveLength(1);
    expect(aut.getAttribute('aria-describedby')!.split(' ')).toContain(marks[0].id);
    expect(ses.getAttribute('aria-describedby') ?? '').not.toContain(marks[0].id);
    // 값을 지우면(원래 빈 칸) 사라진다
    await user.clear(aut);
    expect(screen.queryAllByText(t('settings.unsaved'))).toHaveLength(0);
    // 파일 이름 규칙: 원래 글자로 돌아오면 사라진다
    await user.type(field(), 'x');
    expect(within(row()).getByText(t('settings.unsaved'))).toHaveClass('unsaved');
    await user.type(field(), '{Backspace}');
    expect(within(row()).queryByText(t('settings.unsaved'))).toBeNull();
    expect(settings.templateDraft).toBeNull();
  });
});
