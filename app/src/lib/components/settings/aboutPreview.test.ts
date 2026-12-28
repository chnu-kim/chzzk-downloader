// 설정 › 정보 [복사할 내용] 펼침(F3-M4, DC-F3.3·DC-F3.11): AC-F3-05(블록 == 빌더 출력, caption이 블록 바로 앞 DOM,
// 펼침 동안 command 0)와 펼침 기본 접힘·상태 저장 없음·블록 Tab 정지 없음
import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppInfo, SettingsDto } from '../../bindings';
import { t } from '../../copy/ko';

// api 모듈의 함수를 모두 가짜로 바꿔 어느 command든 불리면 잡는다(R13: 펼침에 command 0)
vi.mock('../../api', async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(real).map(([k, v]) => [k, typeof v === 'function' ? vi.fn() : v]));
});

const api = (await import('../../api')) as unknown as Record<string, unknown>;
const { settings } = await import('../../stores/settings.svelte');
const { auth } = await import('../../stores/auth.svelte');
const { toasts } = await import('../../stores/toast.svelte');
const { buildAboutReport } = await import('../../report');
const { aboutReportInput } = await import('../../aboutInput');
const { jobs } = await import('../../stores/jobs.svelte');
const { applyEvent, emptyJobs, fromSnapshot } = await import('../../stores/jobs.apply');
const { job, prog } = await import('../../../test/jobFixtures');
const { default: AboutSection } = await import('./AboutSection.svelte');
const { default: ReportBlock } = await import('../ui/ReportBlock.svelte');

const dto: SettingsDto = {
  downloadFolder: '/Users/me/Movies/합성 폴더',
  effectiveDownloadFolder: '/Users/me/Movies/합성 폴더',
  useNaverCookies: true,
  naverCookiesSaved: true,
  lastQualityLabel: '1080p',
  lastUrl: 'https://chzzk.naver.com/video/1',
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

const NOW = new Date('2026-01-02T03:04:05Z');

function calledCommands(): string[] {
  return Object.entries(api).flatMap(([k, f]) => (vi.isMockFunction(f) && f.mock.calls.length > 0 ? [k] : []));
}

function details(): HTMLDetailsElement {
  return screen.getByText(t('about.preview.title')).closest('details') as HTMLDetailsElement;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  for (const f of Object.values(api)) if (vi.isMockFunction(f)) f.mockReset();
  settings.dto = { ...dto };
  settings.info = { ...info };
  auth.reset();
  toasts.clear();
  jobs.ready = false;
  jobs.state = emptyJobs();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('정보 절 [복사할 내용] 펼침', () => {
  it('기본은 접힘이고 블록·caption을 그리지 않는다', () => {
    render(AboutSection, { onerror: () => {} });
    expect(details().open).toBe(false);
    expect(screen.queryByText(t('about.preview.caption'))).toBeNull();
    expect(document.querySelector('.report-block')).toBeNull();
  });

  it('AC-F3-05: 펼치면 caption → 블록 순서이고 블록 글 == buildAboutReport 출력, 펼치는 동안 command 0', async () => {
    const user = userEvent.setup();
    render(AboutSection, { onerror: () => {} });
    await user.click(screen.getByText(t('about.preview.title')));
    expect(details().open).toBe(true);
    const block = document.querySelector('.report-block') as HTMLElement;
    expect(block).not.toBeNull();
    // 같은 시각(가짜 Date)의 빌더 출력과 바이트 같음
    expect(block.textContent).toBe(buildAboutReport(aboutReportInput(), NOW));
    expect(block.textContent?.startsWith('kind: about\n')).toBe(true);
    // caption은 블록 바로 앞 형제(설명 연결 대신 DOM 순서, DC-F3.3 R12)
    const caption = screen.getByText(t('about.preview.caption'));
    expect(caption.nextElementSibling).toBe(block);
    expect(block.previousElementSibling).toBe(caption);
    // 경로·주소는 블록에도 없다(본문 == 빌더라 누출 표지는 빌더 시험이 본다, 여기서는 합성 경로 하나만 대조)
    expect(block.textContent).not.toContain('합성 폴더');
    expect(block.textContent).not.toContain('chzzk.naver.com');
    // 펼침·블록 계산은 이미 가진 스토어 값만 읽는다(R13)
    expect(calledCommands()).toEqual([]);
    expect(toasts.items.length).toBe(0);
  });

  it('블록은 Tab 정지점이 아니다: [복사] → (f2 자동 보내기 스위치, 펼침 위 S-5) → 펼침 요약 → 다음 링크', async () => {
    const user = userEvent.setup();
    settings.info = { ...info, features: { auth: true, crashReport: true } };
    render(AboutSection, { onerror: () => {} });
    await user.click(screen.getByText(t('about.preview.title')));
    const copy = screen.getByRole('button', { name: t('action.copyReport') });
    copy.focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('switch', { name: t('settings.crashReportAuto') }));
    await user.tab();
    expect(document.activeElement).toBe(details().querySelector('summary'));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: t('auth.privacy') }));
    const block = document.querySelector('.report-block') as HTMLElement;
    expect(block.hasAttribute('tabindex')).toBe(false);
  });

  it('다시 그리면(화면 왕복·새로고침) 접힘으로 돌아온다(열림 상태를 저장하지 않음)', async () => {
    const user = userEvent.setup();
    const view = render(AboutSection, { onerror: () => {} });
    await user.click(screen.getByText(t('about.preview.title')));
    expect(details().open).toBe(true);
    view.unmount();
    render(AboutSection, { onerror: () => {} });
    expect(details().open).toBe(false);
    expect(calledCommands()).toEqual([]);
  });

  it('받는 중 진행 이벤트가 와도 블록 글과 글 노드가 그대로다(선택이 풀리지 않음, 리뷰 D1)', async () => {
    jobs.state = fromSnapshot([job(1, { status: 'running', progress: prog() })]);
    jobs.ready = true;
    const user = userEvent.setup();
    render(AboutSection, { onerror: () => {} });
    await user.click(screen.getByText(t('about.preview.title')));
    const block = document.querySelector('.report-block') as HTMLElement;
    const before = block.textContent;
    const node = block.firstChild;
    expect(before).toBe(buildAboutReport(aboutReportInput(), NOW));
    // 셸 진행 이벤트(250ms 간격)를 몇 번 흘린다. 그 사이 시각도 흐른다
    for (let i = 1; i <= 4; i++) {
      vi.setSystemTime(new Date(NOW.getTime() + i * 250));
      jobs.state = applyEvent(jobs.state, { type: 'progress', id: job(1).id, progress: prog({ bytes: i * 1000 }) });
      await tick();
    }
    expect(block.textContent).toBe(before);
    expect(block.firstChild).toBe(node);
    // 상태가 바뀌면(받기 끝) 블록은 새 값과 그때 시각의 빌더 출력이 된다
    const done = new Date(NOW.getTime() + 5000);
    vi.setSystemTime(done);
    jobs.state = applyEvent(jobs.state, { type: 'status', job: job(1, { status: 'completed' }) });
    await tick();
    expect(block.textContent).toBe(buildAboutReport(aboutReportInput(), done));
    expect(block.textContent).not.toBe(before);
  });

  it('정보를 아직 못 읽었어도(AppInfo·설정 null) 블록은 빌더 출력 그대로다(값은 unknown, 줄 수 고정)', async () => {
    settings.info = null;
    settings.dto = null;
    const user = userEvent.setup();
    render(AboutSection, { onerror: () => {} });
    await user.click(screen.getByText(t('about.preview.title')));
    const text = (document.querySelector('.report-block') as HTMLElement).textContent ?? '';
    expect(text).toBe(buildAboutReport(aboutReportInput(), NOW));
    expect(text).toContain('app: unknown');
  });
});

describe('ReportBlock(문자열만 받는 고정폭 블록, DC-F3.11)', () => {
  it('받은 문자열을 그대로(앞 공백·줄바꿈 포함) 읽기 전용 pre로 그린다', () => {
    const text = 'kind: about\nsettings:\n  keepAwake: on';
    render(ReportBlock, { text });
    const block = document.querySelector('pre.report-block') as HTMLElement;
    expect(block.textContent).toBe(text);
    expect(block.classList.contains('selectable')).toBe(true);
    expect(block.hasAttribute('tabindex')).toBe(false);
    expect(block.hasAttribute('contenteditable')).toBe(false);
  });
});
