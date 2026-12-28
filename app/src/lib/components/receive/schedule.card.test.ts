// f7 F7-M3 카드 인라인 예약(features.md F7 (1) 예약 등록 표, DC-F7.11·F7.13, M-6·M-8).
// AC-F7-10(펼침 중 Mod+Enter·[다운로드] → enqueue 1·scheduledAt 없음, 처음 값 = 다음 정시, 확정 단추 테두리)과
// 펼침·Esc·Tab 순서·막힌 카드·생방송·f5 묻기 연동(등록 때 1회)·다음 날 표시를 본다.
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputCheck, SettingsDto } from '../../bindings';
import { check, liveResolved, resolved } from '../../../test/fixtures';
import { pickOption, readOptions } from '../../../test/select';
import { t } from '../../copy/ko';
import { FOOTER_REASON_ID } from '../../receive';
import { firstHourAfter, hourLabel, nextOccurrence } from '../../schedule';
import { whenText } from '../../when';

vi.mock('../../api', () => ({
  resolve: vi.fn(),
  ownershipRecheck: vi.fn(),
  checkOutput: vi.fn(),
  enqueue: vi.fn(),
  clipboardLink: vi.fn(),
  pickFolder: vi.fn(),
  updateSettings: vi.fn(),
  getSettings: vi.fn(),
  appInfo: vi.fn(),
  openWebPage: vi.fn(),
  watchOpen: vi.fn(),
  watchClose: vi.fn(),
  openContentPage: vi.fn(),
}));

vi.mock('hls.js/light', () => ({
  default: class FakeHls {
    static isSupported = () => true;
    static Events = { ERROR: 'hlsError' };
    on() {}
    loadSource() {}
    attachMedia() {}
    destroy() {}
  },
}));

const api = await import('../../api');
const { resolver } = await import('../../stores/resolve.svelte');
const { settings } = await import('../../stores/settings.svelte');
const { default: InputPanel } = await import('./InputPanel.svelte');
const { default: GlobalShortcuts } = await import('../app/GlobalShortcuts.svelte');

const DEFAULT = '/Users/me/Movies/VOD Clip Downloader';
const settingsDto: SettingsDto = {
  downloadFolder: null,
  effectiveDownloadFolder: DEFAULT,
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

/** 합성 지금: 2026-12-19 14:20(로컬). Date만 고정하고 타이머는 진짜다(디바운스·userEvent) */
const NOW = new Date(2026, 11, 19, 14, 20, 0).getTime();

function setCheck(c: Partial<OutputCheck> = {}) {
  vi.mocked(api.checkOutput).mockResolvedValue(check(c));
}

async function openCard(view = resolved()) {
  vi.mocked(api.resolve).mockResolvedValue(view);
  const user = userEvent.setup();
  render(GlobalShortcuts);
  render(InputPanel);
  await user.type(screen.getByLabelText(t('url.label')), 'https://chzzk.naver.com/video/1234567{Enter}');
  await screen.findByRole('heading', { name: view.meta.title });
  return user;
}

const footer = () => within(document.querySelector('.card-footer') as HTMLElement);
const scheduleBtn = () => footer().getByRole('button', { name: t('card.schedule') });
const downloadBtn = () => footer().getByRole('button', { name: t('card.download') });
const group = () => screen.queryByRole('group', { name: t('schedule.group') });
const hourSel = () => within(group()!).getByRole('combobox', { name: t('schedule.hour') });
const minuteSel = () => within(group()!).getByRole('combobox', { name: t('schedule.minute') });
const confirmBtn = () => within(group()!).getByRole('button', { name: t('schedule.confirm') });
const collapseBtn = () => within(group()!).getByRole('button', { name: t('schedule.collapse') });

async function ready() {
  await waitFor(() => expect(downloadBtn()).not.toHaveAttribute('aria-disabled', 'true'));
}

async function expand(user: ReturnType<typeof userEvent.setup>) {
  await ready();
  await user.click(scheduleBtn());
  await waitFor(() => expect(group()).not.toBeNull());
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.mocked(api.resolve).mockReset();
  vi.mocked(api.checkOutput).mockReset();
  vi.mocked(api.enqueue).mockReset().mockResolvedValue({} as never);
  vi.mocked(api.clipboardLink).mockReset().mockResolvedValue(null);
  vi.mocked(api.pickFolder).mockReset();
  vi.mocked(api.updateSettings).mockReset().mockImplementation(async (p) => ({ ...(settings.dto as SettingsDto), ...p }) as SettingsDto);
  vi.mocked(api.getSettings).mockReset().mockResolvedValue(settingsDto);
  resolver.finish();
  settings.dto = { ...settingsDto };
  setCheck();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('카드 인라인 예약 펼침(DC-F7.11)', () => {
  it('[다운로드 예약]은 바닥 줄 시작 쪽(이유·[취소]·[다운로드] 앞) 테두리 단추이고, 누르면 펼침 그룹이 열려 시 칸으로 포커스', async () => {
    const user = await openCard();
    await ready();
    const names = footer()
      .getAllByRole('button')
      .map((b) => b.textContent?.trim());
    expect(names).toEqual([t('card.schedule'), t('common.cancel'), expect.stringContaining(t('card.download'))]);
    expect(scheduleBtn()).not.toHaveClass('btn-primary');
    expect(scheduleBtn()).toHaveAttribute('aria-expanded', 'false');
    await user.click(scheduleBtn());
    await waitFor(() => expect(group()).not.toBeNull());
    expect(scheduleBtn()).toHaveAttribute('aria-expanded', 'true');
    expect(scheduleBtn()).toHaveAttribute('aria-controls', group()!.id);
    expect(hourSel()).toHaveFocus();
  });

  it('AC-F7-10 처음 값 = 지금 이후 첫 정시, 분 00', async () => {
    const user = await openCard();
    await expand(user);
    const first = firstHourAfter(NOW);
    expect(first).toEqual({ hour: 15, minute: 0 });
    expect(hourSel().textContent?.trim()).toBe(hourLabel(first.hour));
    expect(minuteSel().textContent?.trim()).toBe('00');
    expect(await readOptions(user, minuteSel())).toEqual(['00', '15', '30', '45']);
    expect(await readOptions(user, hourSel())).toEqual(Array.from({ length: 24 }, (_, h) => hourLabel(h)));
    // 오늘이라 다음 날 표시가 없다
    expect(screen.queryByText(/^시작 예정:/)).toBeNull();
  });

  it('AC-F7-10 확정 단추는 테두리(채움 아님)이고 펼친 카드의 채움은 [다운로드] 하나다', async () => {
    const user = await openCard();
    await expand(user);
    expect(confirmBtn()).not.toHaveClass('btn-primary');
    expect(confirmBtn()).not.toHaveClass('btn-ghost');
    expect(collapseBtn()).not.toHaveClass('btn-primary');
    const card = document.querySelector('.card') as HTMLElement;
    expect(card.querySelectorAll('.btn-primary')).toHaveLength(1);
    expect(card.querySelector('.btn-primary')).toBe(downloadBtn());
  });

  it('Tab 순서는 시 → 분 → [예약] → [접기]', async () => {
    const user = await openCard();
    await expand(user);
    expect(hourSel()).toHaveFocus();
    await user.tab();
    expect(minuteSel()).toHaveFocus();
    await user.tab();
    expect(confirmBtn()).toHaveFocus();
    await user.tab();
    expect(collapseBtn()).toHaveFocus();
  });

  it('AC-F7-10 펼친 동안 Mod+Enter는 [다운로드]: enqueue 1·scheduledAt 없음(M-8)', async () => {
    const user = await openCard();
    await expand(user);
    await user.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(api.enqueue).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.enqueue).mock.calls[0][0]).not.toHaveProperty('scheduledAt');
  });

  it('AC-F7-10 펼친 동안 [다운로드] 누름도 즉시 다운로드: enqueue 1·scheduledAt 없음(M-6), 카드는 보통 [다운로드] 뒤와 같이 닫힌다', async () => {
    const user = await openCard();
    await expand(user);
    await user.click(downloadBtn());
    await waitFor(() => expect(api.enqueue).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.enqueue).mock.calls[0][0]).not.toHaveProperty('scheduledAt');
    await waitFor(() => expect(document.querySelector('.card')).toBeNull());
  });

  it('[예약]은 고른 시각의 다음 발생(UTC 초)으로 한 번 등록한다', async () => {
    const user = await openCard();
    await expand(user);
    await pickOption(user, hourSel(), hourLabel(21));
    await pickOption(user, minuteSel(), '45');
    await user.click(confirmBtn());
    await waitFor(() => expect(api.enqueue).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.enqueue).mock.calls[0][0]).toMatchObject({ scheduledAt: nextOccurrence(21, 45, NOW) });
    await waitFor(() => expect(document.querySelector('.card')).toBeNull());
  });

  it('F7-M3 리뷰 D1: 등록 실패 뒤 [다시 시도]는 다시 등록하는 순간의 다음 발생 시각을 쓴다', async () => {
    vi.mocked(api.enqueue).mockRejectedValueOnce({ code: 'network', message: 'network', stage: null, resumable: false, payload: null });
    const user = await openCard();
    await expand(user);
    await user.click(confirmBtn());
    await waitFor(() => expect(api.enqueue).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.enqueue).mock.calls[0][0]).toMatchObject({ scheduledAt: nextOccurrence(15, 0, NOW) });
    const retry = await screen.findByRole('button', { name: t('action.retry') });
    // 실패 뒤 같은 입력으로 다시 검사한다: 검사가 끝나 [다운로드]가 풀린 뒤 누른다
    await ready();
    // 15:30에 [다시 시도]: 오늘 15:00은 지났으니 내일 15:00이다
    const LATER = NOW + 70 * 60_000;
    vi.setSystemTime(LATER);
    await user.click(retry);
    await waitFor(() => expect(api.enqueue).toHaveBeenCalledTimes(2));
    const at = vi.mocked(api.enqueue).mock.calls[1][0].scheduledAt as number;
    expect(at).toBe(nextOccurrence(15, 0, LATER));
    expect(at * 1000).toBeGreaterThan(LATER);
  });

  it('고른 시각이 다음 날이면 실제 시작 예정을 한 줄로 보인다(C-f7-15)', async () => {
    const user = await openCard();
    await expand(user);
    await pickOption(user, hourSel(), hourLabel(9));
    const at = nextOccurrence(9, 0, NOW);
    const line = await screen.findByText(t('schedule.startsAt', { when: whenText(at, NOW) }));
    expect(line).toBeInTheDocument();
    // 시 칸의 설명으로 이어진다
    expect(hourSel()).toHaveAccessibleDescription(line.textContent!);
  });

  it('Esc는 펼침을 접고 포커스를 [다운로드 예약]으로 돌린다(카드는 그대로)', async () => {
    const user = await openCard();
    await expand(user);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(group()).toBeNull());
    expect(scheduleBtn()).toHaveFocus();
    expect(scheduleBtn()).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelector('.card')).not.toBeNull();
    // 한 번 더 Esc면 카드가 닫힌다(지금 규칙)
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.querySelector('.card')).toBeNull());
  });

  it('[접기]도 접고 포커스를 돌린다. 펼친 채 [다운로드 예약]을 다시 누르면 접힌다', async () => {
    const user = await openCard();
    await expand(user);
    await user.click(collapseBtn());
    await waitFor(() => expect(group()).toBeNull());
    expect(scheduleBtn()).toHaveFocus();
    await user.click(scheduleBtn());
    await waitFor(() => expect(group()).not.toBeNull());
    await user.click(scheduleBtn());
    await waitFor(() => expect(group()).toBeNull());
    expect(api.enqueue).not.toHaveBeenCalled();
  });

  it('막힌 카드: [다운로드 예약]도 막히고 [다운로드]와 같은 바닥 줄 이유 하나를 가리킨다(DC-34)', async () => {
    setCheck({ duplicateJobId: 7 });
    const user = await openCard();
    await waitFor(() => expect(scheduleBtn()).toHaveAttribute('aria-describedby', FOOTER_REASON_ID));
    expect(scheduleBtn()).toHaveAttribute('aria-disabled', 'true');
    expect(downloadBtn()).toHaveAttribute('aria-describedby', FOOTER_REASON_ID);
    expect(document.querySelectorAll(`#${FOOTER_REASON_ID}`)).toHaveLength(1);
    expect(scheduleBtn()).toHaveAccessibleDescription(t('conflict.inQueue'));
    await user.click(scheduleBtn());
    expect(group()).toBeNull();
  });

  it('생방송 카드에는 진입점이 없다(DC-F7.1)', async () => {
    await openCard(liveResolved());
    // 생방송 카드의 주 단추는 [녹화하기](UI 개편 DC-26 ②)
    await waitFor(() => expect(screen.getByRole('button', { name: t('card.live.start') })).not.toHaveAttribute('aria-disabled', 'true'));
    expect(footer().queryByRole('button', { name: t('card.schedule') })).toBeNull();
  });
});

describe('f5 묻기 연동(DC-F7.13, AC-F7-11 등록 때 1회)', () => {
  const ASK = '/Volumes/외장/영상';
  beforeEach(() => {
    const dto = { ...settingsDto, askDownloadFolder: true };
    settings.dto = dto;
    vi.mocked(api.getSettings).mockResolvedValue(dto);
  });

  it('묻기 켬 + [예약]: 폴더 창 1회 → 고른 폴더와 예약 시각으로 한 번 등록', async () => {
    vi.mocked(api.pickFolder).mockResolvedValue(ASK);
    const user = await openCard();
    await expand(user);
    await user.click(confirmBtn());
    await waitFor(() => expect(api.enqueue).toHaveBeenCalledTimes(1));
    expect(api.pickFolder).toHaveBeenCalledOnce();
    expect(vi.mocked(api.pickFolder).mock.calls[0][1]).toBe(t('pickFolder.askTitle'));
    expect(vi.mocked(api.enqueue).mock.calls[0][0]).toMatchObject({ folder: ASK, scheduledAt: nextOccurrence(15, 0, NOW) });
  });

  it('F7-M3 리뷰 D1: 묻기 창에서 시각을 넘겨 고르면 등록 때의 "다음에 오는 그 시각"(내일)으로 등록한다', async () => {
    // 14:20에 펼침(처음 값 15:00) → [예약] → 폴더 창을 15:30에야 고름. 누른 순간에 굳히면 30분 지난 오늘 15:00이 된다
    const LATER = NOW + 70 * 60_000;
    vi.mocked(api.pickFolder).mockImplementation(async () => {
      vi.setSystemTime(LATER);
      return ASK;
    });
    const user = await openCard();
    await expand(user);
    await user.click(confirmBtn());
    await waitFor(() => expect(api.enqueue).toHaveBeenCalledTimes(1));
    const at = vi.mocked(api.enqueue).mock.calls[0][0].scheduledAt as number;
    expect(at).toBe(nextOccurrence(15, 0, LATER));
    expect(at * 1000).toBeGreaterThan(LATER);
    expect(at).not.toBe(nextOccurrence(15, 0, NOW));
  });

  it('묻기 창을 취소하면 등록 0, 펼침은 그대로이고 포커스는 [예약]으로', async () => {
    vi.mocked(api.pickFolder).mockResolvedValue(null);
    const user = await openCard();
    await expand(user);
    await user.click(confirmBtn());
    await waitFor(() => expect(api.pickFolder).toHaveBeenCalledOnce());
    await waitFor(() => expect(confirmBtn()).toHaveFocus());
    expect(group()).not.toBeNull();
    expect(api.enqueue).not.toHaveBeenCalled();
  });

  it('펼친 채 [다운로드]는 묻기를 거친 즉시 다운로드다(예약 없음)', async () => {
    vi.mocked(api.pickFolder).mockResolvedValue(ASK);
    const user = await openCard();
    await expand(user);
    await user.click(downloadBtn());
    await waitFor(() => expect(api.enqueue).toHaveBeenCalledTimes(1));
    expect(api.pickFolder).toHaveBeenCalledOnce();
    expect(vi.mocked(api.enqueue).mock.calls[0][0]).not.toHaveProperty('scheduledAt');
  });
});
