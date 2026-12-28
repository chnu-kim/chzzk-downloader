// 다운로드 창의 구간 고르기(계약 10 §2): 시각 칸, 찍기, 손잡이와 탐색, 구간 반복, 조작 줄, 키, 확대·따라가기, 세션을 여는 때.
// 구간의 상태는 `player.svelte.ts`가 갖고 키는 창이 받으므로 창째로 띄운다. 영상은 10분(600초)이고 값은 모두 가짜다.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedDto } from '../../bindings';
import { resolved } from '../../../test/fixtures';
import * as d from '../../../test/download';
import { t } from '../../copy/ko';
import { formatSpan } from '../../format/duration';
import { download } from '../../stores/download.svelte';

vi.mock('hls.js/light', async () => ({ default: (await import('../../../test/download')).FakeHls }));

const rewind = (secs: number | null = 600): ResolvedDto => d.fresh({ meta: { ...resolved().meta, durationSecs: secs } });
const HELP = t('range.help.unknown');
const FORMAT = t('range.error.format', { example: '0:10:00' });
const mark = (which: 'start' | 'end') => screen.getByRole('button', { name: t(`watch.mark.${which}`) });
const playButton = () => d.control(t('watch.start.label'));
const loop = () => d.control(t('watch.range.loop.label'));
const scrollbar = () => screen.queryByRole('scrollbar');
const length = () => document.querySelector('.download-length .length')!.textContent;
const key = (el: Element, init: KeyboardEventInit) => fireEvent.keyDown(el, init);
const I = { key: 'i', code: 'KeyI' };
const O = { key: 'o', code: 'KeyO' };
const SPACE = { key: ' ', code: 'Space' };
const wait = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));
/** 왼쪽 면(타임라인 밖의 빈 곳) */
const stage = () => document.querySelector<HTMLElement>('.download-stage')!;

async function open(view = rewind(), times?: [string | null, string | null]) {
  const m = await d.openDialog(view);
  await m.user.click(d.rangeRadio());
  if (times) await d.typeTimes(...times);
  return m;
}
/** 구간을 적고 영상까지 연 상태 */
async function live(times: [string | null, string | null] = ['0:01:00', '0:01:30'], duration = 600) {
  const { user } = await open(rewind(), times);
  const m = await d.watch(user, duration);
  m.writes.length = 0;
  return { user, m };
}

beforeEach(() => {
  d.reset();
  d.flatRects();
});
afterEach(() => {
  cleanup();
  d.done();
});

describe('시각 칸', () => {
  it('비어 있으면 양 끝 시각을 보이고, 구간을 정하라고 말한다', async () => {
    await open();
    expect(d.field('start')).toHaveValue('0:00:00');
    expect(d.field('end')).toHaveValue('0:10:00');
    expect(length()).toBe('0:10:00');
    expect(d.hint()).toHaveTextContent(t('download.need'));
    expect(download.selection).toBeNull();
  });

  it('정하면 길이가 따라오고 안내는 더 받을 수 있다는 말로 바뀐다', async () => {
    await open(rewind(), ['0:01:00', '0:01:30']);
    expect(length()).toBe('0:00:30');
    expect(d.hint()).toHaveTextContent(HELP);
    expect(download.selection).toEqual({ start: 60, end: 90 });
  });

  it('고치는 동안에는 틀렸다고 말하지 않고, 칸을 떠나면 말한다. 맞게 고치면 바로 사라진다', async () => {
    await open(rewind(), ['0:01:00', '0:01:30']);
    await fireEvent.focus(d.field('start'));
    await fireEvent.input(d.field('start'), { target: { value: '0:01:' } });
    expect(d.hint()).toHaveTextContent(HELP);
    expect(d.field('start')).not.toHaveAttribute('aria-invalid', 'true');

    await fireEvent.blur(d.field('start'));
    expect(d.hint()).toHaveTextContent(FORMAT);
    expect(d.field('start')).toHaveAttribute('aria-invalid', 'true');
    expect(length()).toBe('-');

    await fireEvent.focus(d.field('start'));
    await fireEvent.input(d.field('start'), { target: { value: '0:01:10' } });
    expect(d.hint()).toHaveTextContent(HELP);
    expect(d.field('start')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('Enter도 다 고쳤다는 뜻이다. 순서가 뒤집혔으면 끝 칸을, 길이를 넘으면 시작 칸을 가리킨다', async () => {
    await open(rewind(), ['0:01:00', null]);
    await fireEvent.focus(d.field('end'));
    await fireEvent.input(d.field('end'), { target: { value: '0:00:30' } });
    expect(d.hint()).not.toHaveTextContent(t('range.error.order'));
    await key(d.field('end'), { key: 'Enter' });
    expect(d.hint()).toHaveTextContent(t('range.error.order'));
    expect(d.field('end')).toHaveAttribute('aria-invalid', 'true');

    await d.typeTimes('0:20:00', '');
    expect(d.hint()).toHaveTextContent(t('range.error.beyond'));
    expect(d.field('start')).toHaveAttribute('aria-invalid', 'true');
  });

  it('비우고 떠나면 그쪽 끝 시각이 돌아온다', async () => {
    await open(rewind(), ['0:01:00', '0:01:30']);
    await fireEvent.focus(d.field('end'));
    await fireEvent.input(d.field('end'), { target: { value: '' } });
    expect(d.field('end')).toHaveValue('');
    await fireEvent.blur(d.field('end'));
    expect(d.field('end')).toHaveValue('0:10:00');
    expect(download.selection).toEqual({ start: 60, end: 600 });
  });

  it('↑/↓는 1초씩이고 끝에서 멈춘다. 수식 키·조합 중·못 읽는 글에는 듣지 않는다', async () => {
    await open(rewind(), ['0:00:01', null]);
    const f = d.field('start');
    await fireEvent.focus(f);
    expect(await key(f, { key: 'ArrowUp' })).toBe(false);
    expect(f).toHaveValue('0:00:02');
    for (let i = 0; i < 3; i += 1) await key(f, { key: 'ArrowDown' });
    expect(f).toHaveValue('0:00:00');
    expect(await key(f, { key: 'ArrowUp', shiftKey: true })).toBe(true);
    await key(f, { key: 'ArrowUp', isComposing: true });
    expect(f).toHaveValue('0:00:00');
    await fireEvent.input(f, { target: { value: '몰라' } });
    await key(f, { key: 'ArrowUp' });
    expect(f).toHaveValue('몰라');
  });

  it('영상 길이를 모르면 타임라인 대신 까닭을 말하고 칸은 그대로 쓴다', async () => {
    await open(rewind(null));
    expect(screen.getByText(t('rangeEditor.noLength.body'))).toBeInTheDocument();
    expect(d.field('start')).toHaveValue('');
    expect(d.field('start')).toHaveAttribute('placeholder', t('range.fromBegin'));
    expect(d.field('end')).toHaveAttribute('placeholder', t('range.toEnd'));
    await d.typeTimes('0:01:00', '0:02:00');
    expect(length()).toBe('0:01:00');
  });
});

describe('칸과 영상', () => {
  it('칸을 떠나면 그 시각으로 간다. 적는 동안과 그대로 지나갈 때는 가지 않는다', async () => {
    const { m } = await live();
    await fireEvent.focus(d.field('start'));
    await fireEvent.input(d.field('start'), { target: { value: '0:01:10' } });
    expect(m.writes).toEqual([]);
    await fireEvent.blur(d.field('start'));
    expect(m.writes).toEqual([70]);
    await fireEvent.focus(d.field('end'));
    await fireEvent.blur(d.field('end'));
    expect(m.writes).toEqual([70]);
  });

  it('틀린 글이면 가지 않는다. 타임라인으로 옮겨 가면 그쪽이 정한다', async () => {
    const { m } = await live();
    await fireEvent.focus(d.field('start'));
    await fireEvent.input(d.field('start'), { target: { value: '0:0x' } });
    await fireEvent.blur(d.field('start'));
    await fireEvent.focus(d.field('start'));
    await fireEvent.input(d.field('start'), { target: { value: '0:01:20' } });
    await fireEvent.blur(d.field('start'), { relatedTarget: d.handle('end') });
    expect(m.writes).toEqual([]);
  });

  it('↑/↓를 길게 누르면 영상은 뗄 때 한 번 간다. 떼지 않고 칸을 떠나도 한 번이다', async () => {
    const { m } = await live();
    const f = d.field('start');
    await fireEvent.focus(f);
    await key(f, { key: 'ArrowUp' });
    expect(m.writes).toEqual([61]);
    await key(f, { key: 'ArrowUp', repeat: true });
    await key(f, { key: 'ArrowUp', repeat: true });
    expect(m.writes).toEqual([61]);
    await fireEvent.keyUp(f, { key: 'ArrowUp' });
    expect(m.writes).toEqual([61, 63]);
    await key(f, { key: 'ArrowUp', repeat: true });
    await fireEvent.blur(f);
    expect(m.writes).toEqual([61, 63, 64]);
  });
});

describe('찍기', () => {
  it('지금 위치를 내림해 그쪽 칸에 넣고 다른 칸은 그대로 둔다. 틀린 글도 고쳐진다', async () => {
    const { user, m } = await live();
    await m.at(70.9);
    await user.click(mark('start'));
    expect(d.field('start')).toHaveValue('0:01:10');
    expect(d.field('end')).toHaveValue('0:01:30');
    await d.typeTimes(null, '몰라');
    expect(d.hint()).toHaveTextContent(FORMAT);
    await m.at(80.2);
    await user.click(mark('end'));
    expect(d.field('end')).toHaveValue('0:01:20');
    expect(d.hint()).toHaveTextContent(HELP);
  });

  it('영상을 열기 전에는 타임라인에서 옮긴 자리를 찍는다', async () => {
    await open();
    await fireEvent.pointerDown(d.position(), { clientX: 120, pointerId: 1 });
    await fireEvent.pointerUp(d.position(), { clientX: 120, pointerId: 1 });
    await key(stage(), I);
    expect(d.field('start')).toHaveValue('0:02:00');
  });

  it('단추에 단축키를 단다', async () => {
    await open();
    expect(mark('start')).toHaveAttribute('aria-keyshortcuts', 'I');
    expect(mark('end')).toHaveAttribute('aria-keyshortcuts', 'O');
  });
});

describe('세션을 여는 때', () => {
  const drag = async (which: 'start' | 'end', from: number, to: number) => {
    await fireEvent.pointerDown(d.handle(which), { clientX: from, pointerId: 1 });
    await fireEvent.pointerMove(d.handle(which), { clientX: to, pointerId: 1 });
  };

  it('창을 열고 [구간]을 고르고 시각을 적는 것만으로는 영상을 부르지 않는다', async () => {
    await open(rewind(), ['0:01:00', '0:02:00']);
    await wait(20);
    expect(d.sent('watch_open')).toEqual([]);
  });

  it('손잡이를 처음 끌면 한 번만 열고, 열리면 마지막 손잡이 시각에 멈춰 있다', async () => {
    await open();
    await drag('start', 0, 120);
    await fireEvent.pointerUp(d.handle('start'), { clientX: 120, pointerId: 1 });
    await drag('end', 600, 300);
    await fireEvent.pointerUp(d.handle('end'), { clientX: 300, pointerId: 1 });
    const m = await d.attached();
    expect(d.sent('watch_open')).toHaveLength(1);
    expect(m.writes).toEqual([300]);
    expect(m.play).not.toHaveBeenCalled();
  });

  it('끄는 동안에는 가장 낮은 화질로 읽고, 놓으면 스스로 고르게 돌려준다', async () => {
    await live();
    await drag('start', 60, 70);
    expect(d.hls[0].currentLevel).toBe(0);
    await fireEvent.pointerUp(d.handle('start'), { clientX: 70, pointerId: 1 });
    expect(d.hls[0].currentLevel).toBe(-1);
  });

  it('처음 끌 때는 여는 중부터 낮은 화질이고, 놓은 뒤에 열리면 스스로 고른다', async () => {
    await open();
    await drag('start', 0, 120);
    await d.attached();
    expect(d.hls[0].currentLevel).toBe(0);
    await fireEvent.pointerUp(d.handle('start'), { clientX: 120, pointerId: 1 });
    expect(d.hls[0].currentLevel).toBe(-1);
    cleanup();

    await open();
    await drag('start', 0, 120);
    await fireEvent.pointerUp(d.handle('start'), { clientX: 120, pointerId: 1 });
    await d.attached();
    expect(d.hls.at(-1)!.currentLevel).toBe(-1);
  });

  it('끄는 동안의 탐색은 하나씩이다: 앞의 것이 끝나면 마지막 값만 낸다', async () => {
    const { m } = await live();
    await drag('start', 60, 61);
    await fireEvent.pointerMove(d.handle('start'), { clientX: 65, pointerId: 1 });
    await fireEvent.pointerMove(d.handle('start'), { clientX: 72, pointerId: 1 });
    expect(m.writes).toEqual([61]);
    await m.at(61, 'seeked');
    expect(m.writes).toEqual([61, 72]);
    await m.at(72, 'seeked');
    await fireEvent.pointerUp(d.handle('start'), { clientX: 72, pointerId: 1 });
    expect(m.writes).toEqual([61, 72, 72]);
  });

  it('보던 중이면 끌 때 멈춘다', async () => {
    const { user, m } = await live();
    await user.click(playButton());
    await drag('start', 60, 70);
    expect(m.pause).toHaveBeenCalledOnce();
  });
});

describe('손잡이와 지금 위치', () => {
  it('끌면 칸과 길이가 따라가고 상대 손잡이를 넘지 않는다', async () => {
    await live();
    await fireEvent.pointerDown(d.handle('start'), { clientX: 60, pointerId: 1 });
    await fireEvent.pointerMove(d.handle('start'), { clientX: 75, pointerId: 1 });
    expect(d.field('start')).toHaveValue('0:01:15');
    expect(length()).toBe('0:00:15');
    await fireEvent.pointerMove(d.handle('start'), { clientX: 400, pointerId: 1 });
    expect(d.field('start')).toHaveValue('0:01:29');
  });

  it('끌다가 Esc를 누르면 끌기 전 시각으로 돌아가고 창은 남는다', async () => {
    const { user } = await live();
    d.handle('start').focus();
    await fireEvent.pointerDown(d.handle('start'), { clientX: 60, pointerId: 1 });
    await fireEvent.pointerMove(d.handle('start'), { clientX: 75, pointerId: 1 });
    await user.keyboard('{Escape}');
    expect(d.field('start')).toHaveValue('0:01:00');
    expect(download.phase).toBe('ready');
  });

  it('키로 옮기면 누를 때마다 영상도 간다', async () => {
    const { m } = await live();
    await key(d.handle('start'), { key: 'ArrowRight' });
    await key(d.handle('end'), { key: 'ArrowLeft', shiftKey: true });
    expect(m.writes).toEqual([61, 80]);
    expect(download.selection).toEqual({ start: 61, end: 80 });
  });

  it('끝 손잡이를 영상 끝까지 보내면 전체 길이까지다. 시작도 처음이면 구간을 정하지 않은 것이다', async () => {
    await open(rewind(), [null, '0:05:00']);
    await key(d.handle('end'), { key: 'End' });
    expect(d.field('end')).toHaveValue('0:10:00');
    expect(d.hint()).toHaveTextContent(t('download.need'));
  });

  it('트랙을 누르면 그 시각으로 가고 구간은 그대로다. 실제 영상보다 뒤로는 가지 않는다', async () => {
    const { m } = await live(['0:01:00', '0:01:30'], 590);
    await fireEvent.pointerDown(d.position(), { clientX: 200, pointerId: 1 });
    await fireEvent.pointerUp(d.position(), { clientX: 200, pointerId: 1 });
    expect(m.writes.at(-1)).toBe(200);
    await fireEvent.pointerDown(d.position(), { clientX: 600, pointerId: 1 });
    await fireEvent.pointerUp(d.position(), { clientX: 600, pointerId: 1 });
    expect(m.writes.at(-1)).toBe(590);
    expect(download.selection).toEqual({ start: 60, end: 90 });
  });

  it('보는 동안 지금 위치가 따라간다', async () => {
    const { m } = await live();
    await m.at(123.7);
    expect(d.position()).toHaveAttribute('aria-valuenow', '123');
  });

  it('길이를 모르던 영상은 열리면 타임라인이 생긴다', async () => {
    const { user } = await open(rewind(null));
    await d.watch(user, 300);
    expect(d.position()).toHaveAttribute('aria-valuemax', '300');
    expect(d.field('end')).toHaveValue('0:05:00');
  });
});

describe('구간 반복', () => {
  it('끄고 보면 구간 끝을 지나 계속 간다', async () => {
    const { user, m } = await live();
    await user.click(playButton());
    await m.at(95);
    await m.at(300);
    expect(m.writes).toEqual([]);
    expect(m.pause).not.toHaveBeenCalled();
  });

  it('켜고 구간 밖에서 보면 시작으로 가고, 끝에 닿을 때마다 시작으로 돌아온다', async () => {
    const { user, m } = await live();
    await user.click(loop());
    expect(loop()).toHaveAttribute('aria-pressed', 'true');
    await user.click(playButton());
    expect(m.writes).toEqual([60]);
    await m.at(59.8, 'seeked');
    await m.at(89.8);
    expect(m.writes).toEqual([60]);
    await m.at(90);
    expect(m.writes).toEqual([60, 60]);
    expect(m.pause).not.toHaveBeenCalled();
  });

  it('구간 안에서 보기 시작하면 그 자리에서 본다', async () => {
    const { user, m } = await live();
    await m.at(75);
    await user.click(loop());
    await user.click(playButton());
    expect(m.writes).toEqual([]);
    await m.at(90);
    expect(m.writes).toEqual([60]);
  });

  it('사람이 다른 자리로 가거나 멈추면 되돌리지 않는다. 다시 보면 다시 돈다', async () => {
    const { user, m } = await live();
    await user.click(loop());
    await user.click(playButton());
    await m.at(60, 'seeked');
    await fireEvent.pointerDown(d.position(), { clientX: 300, pointerId: 1 });
    await fireEvent.pointerUp(d.position(), { clientX: 300, pointerId: 1 });
    m.writes.length = 0;
    await m.at(301);
    expect(m.writes).toEqual([]);
    await user.click(d.control(t('action.pause')));
    await user.click(playButton());
    expect(m.writes).toEqual([60]);
  });

  it('손잡이를 끌거나 옮기면 되돌리지 않는다', async () => {
    const { user, m } = await live();
    await user.click(loop());
    await user.click(playButton());
    await key(d.handle('end'), { key: 'ArrowLeft' });
    m.writes.length = 0;
    await m.at(100);
    expect(m.writes).toEqual([]);
  });

  it('구간이 영상 끝까지면 끝난 뒤 처음으로 돌아가 이어 본다', async () => {
    const { user, m } = await live(['0:01:00', null]);
    await user.click(loop());
    await user.click(playButton());
    // 적은 시작 시각에 이미 서 있어 처음에는 옮길 것이 없다
    expect(m.writes).toEqual([]);
    await m.at(600, 'ended');
    expect(m.writes).toEqual([60]);
    expect(m.play).toHaveBeenCalledTimes(2);
  });

  it('재생이 거절되면 되돌리기도 걸리지 않는다', async () => {
    const { user, m } = await live();
    await user.click(loop());
    m.play.mockImplementationOnce(() => Promise.reject(new Error('막힘')));
    await user.click(playButton());
    await wait();
    await m.at(100);
    expect(m.writes).toEqual([]);
  });

  it('[영상 전체]에 다녀오면 꺼져 있다', async () => {
    const { user } = await live();
    await user.click(loop());
    await user.click(d.wholeRadio());
    await user.click(d.rangeRadio());
    expect(loop()).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('조작 줄', () => {
  const all = () => [...d.controls().querySelectorAll('button')];

  it('영상을 읽을 때까지 모두 꺼져 있고, 읽으면 정해진 순서로 켜진다', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /영상 보기$/ }));
    await waitFor(() => expect(d.hls[0]?.attachMedia).toHaveBeenCalled());
    await wait();
    expect(all().every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    const m = d.fakeVideo();
    await fireEvent(m.v, new Event('loadedmetadata'));
    expect(all().map((b) => b.getAttribute('aria-label'))).toEqual([
      t('rangeEditor.toStart.label'),
      t('rangeEditor.back.label', { n: 5 }),
      t('watch.start.label'),
      t('rangeEditor.forward.label', { n: 5 }),
      t('rangeEditor.toEnd.label'),
      t('watch.range.loop.label'),
      t('rangeEditor.mute.label'),
    ]);
    expect(all().some((b) => (b as HTMLButtonElement).disabled)).toBe(false);
  });

  it('보기와 일시정지는 한 단추이고 초점을 잃지 않는다', async () => {
    const { user, m } = await live();
    const b = playButton();
    await user.click(b);
    expect(b).toHaveAccessibleName(t('action.pause'));
    expect(document.activeElement).toBe(b);
    await user.click(b);
    expect(m.pause).toHaveBeenCalledOnce();
    expect(b).toHaveAccessibleName(t('watch.start.label'));
  });

  it('5초 앞뒤로 가기는 0과 길이에서 멈춘다', async () => {
    const { user, m } = await live();
    await m.at(3);
    await user.click(d.control(t('rangeEditor.back.label', { n: 5 })));
    await user.click(d.control(t('rangeEditor.forward.label', { n: 5 })));
    await m.at(598);
    await user.click(d.control(t('rangeEditor.forward.label', { n: 5 })));
    expect(m.writes).toEqual([0, 5, 600]);
  });

  it('구간 처음으로는 보던 대로 이어 가고, 구간 끝으로는 멈춘다', async () => {
    const { user, m } = await live();
    await user.click(playButton());
    await user.click(d.control(t('rangeEditor.toStart.label')));
    expect(m.pause).not.toHaveBeenCalled();
    await user.click(d.control(t('rangeEditor.toEnd.label')));
    expect(m.pause).toHaveBeenCalledOnce();
    expect(m.writes).toEqual([60, 90]);
  });

  it('소리 끄기는 켜고 끄는 단추다', async () => {
    const { user, m } = await live();
    const b = d.control(t('rangeEditor.mute.label'));
    await user.click(b);
    expect(b).toHaveAttribute('aria-pressed', 'true');
    expect(m.v.muted).toBe(true);
  });
});

describe('키', () => {
  it('I·O는 창 어디서나 시작과 끝을 찍는다. 한글 자판의 물리 키도 같다', async () => {
    const { m } = await live();
    await m.at(65);
    for (const el of [stage(), d.handle('start'), mark('end'), loop(), d.goButton(t('download.startRange'))]) {
      await d.typeTimes('0:01:00', '0:01:30');
      m.writes.length = 0;
      await m.at(65);
      expect(await key(el, { key: 'ㅑ', code: 'KeyI' })).toBe(false);
      expect(d.field('start')).toHaveValue('0:01:05');
      await m.at(80);
      expect(await key(el, O)).toBe(false);
      expect(d.field('end')).toHaveValue('0:01:20');
    }
  });

  it('칸 안의 I·O와 수식 키·조합·반복·이미 쓴 키는 넘긴다', async () => {
    const { m } = await live();
    await m.at(65);
    expect(await key(d.field('start'), I)).toBe(true);
    for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { isComposing: true }, { repeat: true }]) await key(stage(), { ...I, ...mod });
    stage().addEventListener('keydown', (e) => e.preventDefault(), { capture: true, once: true });
    await key(stage(), I);
    expect(d.field('start')).toHaveValue('0:01:00');
  });

  it('Space는 보기와 일시정지다. 단추 위에서는 단추를 누른다', async () => {
    const { m } = await live();
    for (const el of [stage(), d.handle('start'), m.v]) {
      expect(await key(el, SPACE)).toBe(false);
      expect(await key(el, SPACE)).toBe(false);
    }
    expect([m.play.mock.calls.length, m.pause.mock.calls.length]).toEqual([3, 3]);
    expect(await key(mark('start'), SPACE)).toBe(true);
    expect(m.play).toHaveBeenCalledTimes(3);
  });

  it('열기 전 Space는 영상을 연다', async () => {
    await open();
    await key(stage(), SPACE);
    await waitFor(() => expect(d.sent('watch_open')).toHaveLength(1));
  });

  it('←/→는 5초 이동이고 손잡이 위에서는 손잡이를 옮긴다. Shift와 함께면 넘긴다', async () => {
    const { m } = await live();
    await m.at(100);
    expect(await key(stage(), { key: 'ArrowRight' })).toBe(false);
    await key(mark('start'), { key: 'ArrowLeft' });
    expect(m.writes).toEqual([105, 100]);
    expect(await key(stage(), { key: 'ArrowRight', shiftKey: true })).toBe(true);
    await key(d.handle('start'), { key: 'ArrowRight' });
    expect(m.writes).toEqual([105, 100, 61]);
  });

  it('오른쪽 설정에서는 Space·화살표·확대 키를 가져가지 않는다', async () => {
    const { m } = await live();
    const el = screen.getByRole('combobox', { name: new RegExp(`^${t('download.when')}`) });
    for (const init of [SPACE, { key: 'ArrowRight' }, { key: '+' }]) document.querySelector('.download-side')!.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true }));
    expect(el).toBeInTheDocument();
    expect(m.play).not.toHaveBeenCalled();
    expect(m.writes).toEqual([]);
    expect(scrollbar()).toBeNull();
  });

  it('끄는 동안에는 찍기·재생·이동·확대가 듣지 않는다', async () => {
    const { m } = await live();
    await fireEvent.pointerDown(d.handle('start'), { clientX: 60, pointerId: 1 });
    for (const init of [I, O, SPACE, { key: 'ArrowRight' }, { key: '+' }]) await key(stage(), init);
    expect(m.writes).toEqual([]);
    expect(m.play).not.toHaveBeenCalled();
    expect(d.field('start')).toHaveValue('0:01:00');
    expect(scrollbar()).toBeNull();
  });

  it('[영상 전체]에서는 I·O가 듣지 않는다', async () => {
    const { user } = await live();
    await user.click(d.wholeRadio());
    expect(await key(stage(), I)).toBe(true);
  });
});

describe('확대와 따라가기', () => {
  const zoomIn = () => screen.getByRole('button', { name: t('download.zoomIn') });
  const zoomOut = () => screen.getByRole('button', { name: t('download.zoomOut') });
  const shown = () => scrollbar()!.getAttribute('aria-valuetext');

  it('단추로 확대하고 축소한다. 더 못 하는 쪽은 꺼진 모습이다', async () => {
    const { user } = await open();
    expect(zoomOut()).toHaveAttribute('aria-disabled', 'true');
    expect(scrollbar()).toBeNull();
    await user.click(zoomIn());
    expect(scrollbar()).not.toBeNull();
    expect(zoomOut()).not.toHaveAttribute('aria-disabled');
    for (let i = 0; i < 8; i += 1) await user.click(zoomIn());
    expect(zoomIn()).toHaveAttribute('aria-disabled', 'true');
    for (let i = 0; i < 8; i += 1) await user.click(zoomOut());
    expect(scrollbar()).toBeNull();
  });

  it('+ - 0 키도 같다. 칸 안과 수식 키는 넘긴다', async () => {
    await open();
    expect(await key(stage(), { key: '+', shiftKey: true })).toBe(false);
    expect(scrollbar()).not.toBeNull();
    expect(await key(stage(), { key: '0' })).toBe(false);
    expect(scrollbar()).toBeNull();
    expect(await key(stage(), { key: '+', ctrlKey: true })).toBe(true);
    expect(await key(d.field('start'), { key: '0' })).toBe(true);
  });

  it('범위 막대에서 0을 눌러 막대가 사라지면 초점은 타임라인이 받는다', async () => {
    await open();
    await key(stage(), { key: '+' });
    scrollbar()!.focus();
    await key(scrollbar()!, { key: '0' });
    await wait();
    expect(document.activeElement).toHaveAttribute('data-timeline');
  });

  it('보는 동안 지금 위치가 밖으로 나가면 범위가 따라가고, 사람이 옮기면 멈췄다가 다시 볼 때 따라간다', async () => {
    const { user, m } = await live();
    await m.at(10);
    await user.click(zoomIn());
    const first = shown();
    await user.click(playButton());
    await m.at(400);
    expect(shown()).not.toBe(first);

    await key(scrollbar()!, { key: 'Home' });
    const moved = shown();
    await m.at(410);
    expect(shown()).toBe(moved);
    await user.click(d.control(t('action.pause')));
    await user.click(playButton());
    await m.at(411);
    expect(shown()).not.toBe(moved);
  });

  it('멈춰 있을 때는 따라가지 않는다', async () => {
    const { user, m } = await live();
    await user.click(zoomIn());
    const before = shown();
    await m.at(590);
    expect(shown()).toBe(before);
  });
});

describe('안내', () => {
  it('영상을 열어 여유를 알면 그 값으로 말한다', async () => {
    await live();
    d.hls[0].emit('hlsLevelLoaded', { details: { targetduration: 6 } });
    await waitFor(() => expect(d.hint()).toHaveTextContent(t('range.help', { margin: formatSpan(6) })));
  });

  it('웹뷰가 스스로 읽는 영상이면 앱이 옮길 수 없다: 찍기와 지금 위치가 없고 까닭을 말한다', async () => {
    d.FakeHls.supported = false;
    const { user } = await open(rewind(), ['0:01:00', '0:01:30']);
    const times = screen.getByRole('group', { name: t('range.label') });
    expect(times).not.toHaveAttribute('aria-describedby');
    await user.click(screen.getByRole('button', { name: /영상 보기$/ }));
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull());
    expect(d.hint()).toHaveTextContent(t('rangeEditor.uncoupled.body'));
    // 찍기 둘이 한 까닭으로 막힌다: 묶음도 같은 글을 가리킨다
    expect(times).toHaveAttribute('aria-describedby', d.hint().id);
    expect(mark('start')).toHaveAttribute('aria-disabled', 'true');
    expect(mark('start')).toHaveAttribute('aria-describedby', d.hint().id);
    await user.click(mark('start'));
    expect(d.field('start')).toHaveValue('0:01:00');
    expect(screen.queryByRole('slider', { name: t('rangeEditor.position.label') })).toBeNull();
    expect(d.handle('start')).toBeInTheDocument();
    expect(document.querySelector('video')).toHaveAttribute('controls');
  });
});
