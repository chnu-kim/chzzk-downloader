// 다운로드 창의 영상 자리(계약 10 §2.6): 그림, 세션을 여는 단추, 실패와 거절, [영상 전체]와 [구간]이 같은 영상을 이어 쓰는 것.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveResolved, resolved, vodResolved } from '../../../test/fixtures';
import * as d from '../../../test/download';
import { actionLabel, errorCopy } from '../../copy/errors';
import { t } from '../../copy/ko';
import { download } from '../../stores/download.svelte';
import { CONTROLS_IDLE_MS } from '../../timing';

vi.mock('hls.js/light', async () => ({ default: (await import('../../../test/download')).FakeHls }));

const video = () => document.querySelector('video');
const play = () => screen.getByRole('button', { name: /영상 보기$/ });
const poster = () => document.querySelector<HTMLImageElement>('.download-video .poster');
const badge = () => document.querySelector('[data-badge]')?.textContent;
const closed = () => d.sent<{ id: string }>('watch_close').map((a) => a.id);
const mp4 = (id = d.SID) => d.on('watch_open', () => ({ id, kind: 'mp4', src: `watch://localhost/${id}/v` }));
/** 답을 붙들어 두었다가 준다 */
function hold(cmd: string) {
  let give!: (v: unknown) => void;
  d.on(cmd, () => new Promise((ok) => (give = ok)));
  return (v: unknown) => give(v);
}

beforeEach(() => d.reset());
afterEach(() => {
  cleanup();
  d.done();
});

describe('그림', () => {
  it('그림과 길이를 보이고, 그림이 없거나 깨지면 기호를 둔다', async () => {
    await d.openDialog(d.fresh({ thumb: 'thumb:1', meta: { ...resolved().meta, durationSecs: 3600 } }));
    expect(poster()).toHaveAttribute('src', 'thumb:1');
    expect(poster()).toHaveAttribute('alt', '');
    expect(badge()).toBe('1:00:00');
    await fireEvent.error(poster()!);
    expect(poster()).toBeNull();
    expect(document.querySelector('.download-video .none')).not.toBeNull();
  });

  it('[구간]에서는 배지가 지금 위치다', async () => {
    const { user } = await d.openDialog();
    await user.click(d.rangeRadio());
    expect(badge()).toBe('0:00:00');
    await d.typeTimes('0:01:00', null);
    expect(badge()).toBe('0:01:00');
  });

  it('생방송과 막힌 영상은 그림뿐이다', async () => {
    const a = await d.openDialog(liveResolved());
    expect(screen.queryByRole('button', { name: /영상 보기$/ })).toBeNull();
    expect(badge()).toBeUndefined();
    a.unmount();
    download.close({ quiet: true });
    await d.openDialog(d.fresh({ ownership: 'notOwn' }));
    expect(screen.queryByRole('button', { name: /영상 보기$/ })).toBeNull();
  });
});

describe('열기', () => {
  it('누를 때까지 부르지 않고, 누르면 그 영상의 주소로 한 번 부른다', async () => {
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    expect(d.sent('watch_open')).toEqual([]);
    await user.click(play());
    await d.attached();
    expect(d.sent('watch_open')).toEqual([{ url: view.url, content: view.content }]);
    expect(video()).toHaveAttribute('aria-label', t('watch.player.a11y', { title: view.meta.title }));
    expect(video()).not.toHaveAttribute('autoplay');
    expect(document.activeElement).toBe(video());
  });

  it('여는 동안 단추는 남아 있고 두 번 눌러도 한 번만 연다', async () => {
    const give = hold('watch_open');
    const { user } = await d.openDialog();
    const b = play();
    await user.click(b);
    expect(b).toHaveAttribute('aria-busy', 'true');
    expect(b).toHaveAccessibleDescription(t('watch.opening'));
    await user.click(b);
    expect(d.sent('watch_open')).toHaveLength(1);
    expect(b).toBeInTheDocument();
    give({ id: d.SID, kind: 'mp4', src: 'watch://localhost/x/v' });
    await waitFor(() => expect(video()).toHaveAttribute('src', 'watch://localhost/x/v'));
  });

  it('영상 하나로 된 일반 영상은 hls.js 없이 주소를 바로 단다', async () => {
    mp4();
    const { user } = await d.openDialog(d.fresh({}, vodResolved));
    await user.click(play());
    await waitFor(() => expect(video()).toHaveAttribute('src', `watch://localhost/${d.SID}/v`));
    expect(d.hls).toHaveLength(0);
  });

  it('첫 장면이 오기 전까지는 바쁘다고 알린다', async () => {
    const { user } = await d.openDialog();
    const m = await d.watch(user);
    expect(m.v).toHaveAttribute('aria-busy', 'true');
    await fireEvent(m.v, new Event('loadeddata'));
    expect(m.v).not.toHaveAttribute('aria-busy');
  });
});

describe('전체와 구간', () => {
  it('오가도 같은 영상과 세션을 이어 쓰고 바뀌는 것은 조작 줄뿐이다', async () => {
    const { user } = await d.openDialog();
    const m = await d.watch(user);
    expect(m.v).toHaveAttribute('controls');
    expect(screen.queryByRole('group', { name: t('rangeEditor.controls.label') })).toBeNull();

    await user.click(d.rangeRadio());
    expect(video()).toBe(m.v);
    expect(m.v).not.toHaveAttribute('controls');
    expect(m.v).toHaveAttribute('tabindex', '-1');
    expect(d.controls()).toBeInTheDocument();

    await user.click(d.wholeRadio());
    expect(video()).toBe(m.v);
    expect(m.v).toHaveAttribute('controls');
    expect(d.sent('watch_open')).toHaveLength(1);
    expect(closed()).toEqual([]);
  });

  it('보는 동안 움직임이 없으면 조작 줄이 물러나고, 포인터가 움직이거나 멈추면 돌아온다', async () => {
    const { user } = await d.openDialog();
    await user.click(d.rangeRadio());
    const m = await d.watch(user);
    vi.useFakeTimers();
    try {
      await fireEvent.click(d.control(t('watch.start.label')));
      await vi.advanceTimersByTimeAsync(CONTROLS_IDLE_MS + 1);
      expect(d.controls()).toHaveAttribute('data-idle');
      await fireEvent.pointerMove(document.querySelector('.download-video')!);
      expect(d.controls()).not.toHaveAttribute('data-idle');
      await vi.advanceTimersByTimeAsync(CONTROLS_IDLE_MS + 1);
      expect(d.controls()).toHaveAttribute('data-idle');
      m.v.pause();
      await vi.advanceTimersByTimeAsync(0);
      expect(d.controls()).not.toHaveAttribute('data-idle');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('실패', () => {
  it('못 열면 까닭과 두 길을 보이고, [다시 시도]로 다시 연다', async () => {
    d.fail('watch_open', 'network');
    const view = d.fresh();
    const { user } = await d.openDialog(view);
    await user.click(play());
    expect(await screen.findByRole('alert')).toHaveTextContent(t('watch.error.body'));
    await user.click(screen.getByRole('button', { name: t('watch.openInChzzk.label') }));
    expect(d.sent('open_content_page')).toEqual([{ content: view.content }]);

    mp4();
    await user.click(screen.getByRole('button', { name: t('action.retry') }));
    await waitFor(() => expect(video()).not.toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('보다가 끊기면 세션을 닫고 같은 안내를 보인다. 구간과 시각은 남는다', async () => {
    const { user } = await d.openDialog();
    await user.click(d.rangeRadio());
    await d.typeTimes('0:01:00', '0:02:00');
    await d.watch(user, 11565);
    d.hls[0].emit('hlsError', { fatal: false });
    expect(video()).not.toBeNull();
    d.hls[0].emit('hlsError', { fatal: true });
    expect(await screen.findByRole('alert')).toHaveTextContent(t('watch.error.body'));
    expect(d.hls[0].destroy).toHaveBeenCalledOnce();
    expect(closed()).toEqual([d.SID]);
    expect(d.field('start')).toHaveValue('0:01:00');
    expect(d.handle('end')).toHaveAttribute('aria-valuenow', '120');
  });

  it('끊긴 까닭에 든 세션 주소를 화면·명령·기록 어디로도 넘기지 않는다', async () => {
    const MARK = 'LEAK-MARK-9f3a';
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const { user } = await d.openDialog();
    await d.watch(user);
    const url = `watch://localhost/${MARK}/s/3`;
    d.hls[0].emit('hlsError', { fatal: true, details: 'fragLoadError', url, frag: { url }, response: { url, code: 502 }, error: new Error(`failed ${MARK}`) });
    await screen.findByRole('alert');
    expect(document.body.innerHTML).not.toContain(MARK);
    for (const cmd of ['watch_open', 'watch_close', 'open_content_page']) expect(JSON.stringify(d.sent(cmd))).not.toContain(MARK);
    for (const log of logs) expect(JSON.stringify(log.mock.calls)).not.toContain(MARK);
  });

  it('웹뷰가 읽지 못하는 영상이나 낯선 종류면 세션을 닫고 안내한다', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
    mp4();
    const { user } = await d.openDialog(d.fresh({}, vodResolved));
    await user.click(play());
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(closed()).toEqual([d.SID]);
    vi.restoreAllMocks();
    d.on('watch_open', () => ({ id: 'cd'.repeat(16), kind: 'dash', src: 'x' }));
    await user.click(screen.getByRole('button', { name: t('action.retry') }));
    await waitFor(() => expect(closed()).toEqual([d.SID, 'cd'.repeat(16)]));
    expect(video()).toBeNull();
  });

  it('로그인이 풀렸으면 영상 자리에서 로그인을 시킨다', async () => {
    d.fail('watch_open', 'notLoggedIn');
    const { user } = await d.openDialog();
    await user.click(play());
    const copy = errorCopy(d.appError('notLoggedIn'), { place: 'resolve' });
    const box = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.download-video .lost');
      expect(el).toHaveTextContent(copy.title);
      return el!;
    });
    expect(within(box).getByRole('button', { name: actionLabel('login') })).toBeInTheDocument();
    expect(screen.queryByText(t('watch.error.body'))).toBeNull();
  });

  it('내 영상이 아니라고 하면 창 전체가 막힌다: 알림은 오른쪽 하나, 재생 단추는 없다', async () => {
    d.fail('watch_open', 'notOwnContent');
    const { user } = await d.openDialog();
    await d.ready();
    await user.click(play());
    await waitFor(() => expect(d.goButton()).toHaveAttribute('aria-disabled', 'true'));
    expect(screen.queryByRole('button', { name: /영상 보기$/ })).toBeNull();
    expect(document.querySelectorAll('.download .notice')).toHaveLength(1);
    expect(document.querySelector('.download-side')).toContainElement(document.activeElement as HTMLElement);
    expect(d.sent('enqueue')).toEqual([]);
  });
});

describe('닫기', () => {
  it('창을 닫으면 세션을 한 번 닫는다. 연 적이 없으면 부르지 않는다', async () => {
    const a = await d.openDialog();
    download.close();
    a.unmount();
    expect(closed()).toEqual([]);
    const { user } = await d.openDialog();
    await d.watch(user);
    download.close();
    await waitFor(() => expect(closed()).toEqual([d.SID]));
    expect(d.hls[0].destroy).toHaveBeenCalledOnce();
  });

  it('여는 중에 닫으면 늦게 온 세션을 바로 닫는다', async () => {
    const give = hold('watch_open');
    const { user } = await d.openDialog();
    await user.click(play());
    download.close();
    give({ id: d.SID, kind: 'mp4', src: 'x' });
    await waitFor(() => expect(closed()).toEqual([d.SID]));
    expect(video()).toBeNull();
  });
});
