// 다운로드 창의 시작 시점(계약 10 §3.5·§4.4): 처음 시각, 다음에 오는 그 시각을 정하는 때, 넣은 뒤와 실패 뒤.
import { cleanup, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { check, liveResolved } from '../../../test/fixtures';
import * as d from '../../../test/download';
import { pickOption, shownValue } from '../../../test/select';
import { actionLabel } from '../../copy/errors';
import { t } from '../../copy/ko';
import { HOUR_OPTIONS, nextOccurrence } from '../../schedule';
import { download } from '../../stores/download.svelte';
import { settings } from '../../stores/settings.svelte';
import { whenText } from '../../when';

vi.mock('hls.js/light', async () => ({ default: (await import('../../../test/download')).FakeHls }));

type User = Awaited<ReturnType<typeof d.openDialog>>['user'];
const START = new Date(2026, 9, 16, 13, 20).getTime();
const box = () => screen.getByRole('combobox', { name: new RegExp(`^${t('download.when')}`) });
const hour = () => screen.getByRole('combobox', { name: t('schedule.hour') });
const minute = () => screen.getByRole('combobox', { name: t('schedule.minute') });
const hourName = (h: number) => t('download.when.hour', { hour: HOUR_OPTIONS[h].label });
const status = () => document.querySelector('.download-status')!.textContent;
const SCHEDULE = t('card.schedule');
const later = (user: User) => pickOption(user, box(), t('schedule.confirm'));
/** 시계만 옮긴다(타이머는 그대로 흐른다) */
const setNow = (ms: number) => vi.setSystemTime(ms);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setNow(START);
  d.reset();
});
afterEach(() => {
  cleanup();
  d.done();
  vi.useRealTimers();
});

describe('시작 시점', () => {
  it('처음은 지금 시작이고, 예약을 고르면 다음 정시가 들어 있다. 단추 이름과 바닥 글이 바뀐다', async () => {
    const { user } = await d.openDialog();
    expect(shownValue(box())).toContain(t('download.when.now'));
    expect(screen.queryByRole('group', { name: t('download.when.at') })).toBeNull();
    await later(user);
    expect(screen.getByRole('group', { name: t('download.when.at') })).toBeInTheDocument();
    expect([shownValue(hour()), shownValue(minute())]).toEqual([hourName(14), t('download.when.minute', { minute: '00' })]);
    await d.ready(SCHEDULE);
    expect(status()).toBe(t('schedule.startsAt', { when: whenText(nextOccurrence(14, 0, START), START) }));
  });

  it('고른 시각이 지났으면 내일이라고 말하고 그 시각으로 넣는다', async () => {
    const { user } = await d.openDialog();
    await later(user);
    await pickOption(user, hour(), hourName(2));
    await pickOption(user, minute(), t('download.when.minute', { minute: '30' }));
    const at = new Date(2026, 9, 17, 2, 30).getTime() / 1000;
    expect(status()).toBe(t('schedule.startsAt', { when: whenText(at, START) }));
    await user.click(await d.ready(SCHEDULE));
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).toMatchObject({ scheduledAt: at });
    expect(download.phase).toBe('closed');
  });

  it('지금 시작으로 되돌리면 시각 없이 넣는다', async () => {
    const { user } = await d.openDialog();
    await later(user);
    await pickOption(user, box(), t('download.when.now'));
    await user.click(await d.ready());
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).not.toHaveProperty('scheduledAt');
  });

  it('폴더를 묻는 동안 그 시각이 지나면 넣는 순간의 다음 시각을 쓴다', async () => {
    settings.dto = { ...settings.dto!, askDownloadFolder: true };
    let give!: (f: string) => void;
    d.on('pick_folder', () => new Promise((ok) => (give = ok)));
    const { user } = await d.openDialog();
    await later(user);
    await user.click(await d.ready(SCHEDULE));
    await waitFor(() => expect(d.sent('pick_folder')).toHaveLength(1));
    vi.setSystemTime(new Date(2026, 9, 16, 14, 5).getTime());
    give(settings.dto!.effectiveDownloadFolder);
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).toMatchObject({ scheduledAt: new Date(2026, 9, 17, 14, 0).getTime() / 1000 });
  });

  it('넣지 못해 다시 시도할 때도 그 순간의 다음 시각을 쓴다', async () => {
    d.fail('enqueue', 'network');
    const { user } = await d.openDialog();
    await later(user);
    await user.click(await d.ready(SCHEDULE));
    const retry = await screen.findByRole('button', { name: actionLabel('retry') });
    await d.ready(SCHEDULE);
    d.on('enqueue', () => null);
    setNow(new Date(2026, 9, 16, 14, 5).getTime());
    await user.click(retry);
    await waitFor(() => expect(d.enqueued()).toHaveLength(2));
    expect(d.enqueued().map((r) => r.scheduledAt)).toEqual([new Date(2026, 9, 16, 14, 0).getTime() / 1000, new Date(2026, 9, 17, 14, 0).getTime() / 1000]);
  });

  it('구간을 예약해 넣으면 다음 구간은 지금 시작으로 돌아간다', async () => {
    d.on('check_output', (a) => check({ fileName: a.fileName as string }));
    const { user } = await d.openDialog();
    await user.click(d.rangeRadio());
    await d.typeTimes('0:10:00', '0:20:00');
    await later(user);
    await user.click(await d.ready(SCHEDULE));
    await waitFor(() => expect(d.enqueued()).toHaveLength(1));
    expect(d.enqueued()[0]).toMatchObject({ scheduledAt: nextOccurrence(14, 0, START), range: { startMs: 600_000, endMs: 1_200_000 } });
    await waitFor(() => expect(shownValue(box())).toContain(t('download.when.now')));
    expect(d.goButton(t('download.startRange'))).toBeInTheDocument();
  });

  it('생방송에는 없다', async () => {
    await d.openDialog(liveResolved());
    expect(screen.queryByRole('combobox', { name: new RegExp(`^${t('download.when')}`) })).toBeNull();
  });
});
