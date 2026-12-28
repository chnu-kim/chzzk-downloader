import { describe, expect, it } from 'vitest';
import type { ChannelLiveDto, JobDto } from '../bindings';
import { errorCopy } from '../copy/errors';
import { t } from '../copy/ko';
import { err, job, liveProg, MY_CHANNEL_ID } from '../../test/jobFixtures';
import type { LiveNowState } from './nowState';
import { nowView, type NowContext } from './nowView';

const live: ChannelLiveDto = { liveId: 7, title: '방송 제목', openDate: '2026-12-28 20:02:00', adult: false, thumbnail: '/live.png' };
const ctx = (over: Partial<NowContext> = {}): NowContext => ({
  progress: null,
  now: Date.parse('2026-12-28T21:00:00+09:00'),
  waitingSince: null,
  base: 1000,
  live,
  starting: false,
  refreshing: false,
  checkingShown: true,
  error: null,
  errorContext: { cookiesEnabled: false, naverCookiesSaved: false },
  ...over,
});
const rec = (over: Partial<JobDto> = {}) => job(1, { title: '녹화 제목', playbackKind: 'live', kind: 'live', channelId: MY_CHANNEL_ID, broadcastAt: live.openDate, liveId: 7, ...over });
const see = (state: LiveNowState, over: Partial<NowContext> = {}) => nowView(state, ctx(over));
const at = (key: 'live.now.startedAt' | 'live.now.startedAtRec') => t(key, { time: '오후 8:02' });

describe('nowView', () => {
  it('한 줄 상태에는 그림과 제목이 없다', () => {
    const list = [see({ kind: 'editor' }), see({ kind: 'checking' }), see({ kind: 'error' }), see({ kind: 'off' })];
    expect(list.map((v) => [v.line, v.title, v.thumb, v.mark])).toEqual(Array(4).fill([true, null, null, null]));
    expect(list.map((v) => v.status)).toEqual([t('live.editor.title'), t('live.now.checking'), t('live.now.failed'), t('live.now.off')]);
    expect(list.map((v) => v.actions.map((a) => a.id))).toEqual([[], [], ['retry'], []]);
    expect(list[0].note).toBe(t('live.editor.body'));
  });

  it('확인하는 중이라는 글은 때가 될 때까지 비운다. 다시 시도하는 동안 단추가 돈다', () => {
    expect(see({ kind: 'checking' }, { checkingShown: false }).status).toBe('');
    expect(see({ kind: 'error' }, { refreshing: true }).actions[0].loading).toBe(true);
  });

  it.each<[LiveNowState, string, string[]]>([
    [{ kind: 'on', live }, at('live.now.startedAt'), [t('card.live.start')]],
    [{ kind: 'full', live, busy: 3 }, t('live.now.full.body', { n: 3 }), [t('live.now.queue')]],
    [{ kind: 'adult', live }, t('live.now.adult.body'), [t('live.now.adult.action')]],
  ])('방송 중 %#', (state, note, labels) => {
    const v = see(state);
    expect(v).toMatchObject({ line: false, mark: 'dot', status: t('live.now.on'), title: '방송 제목', note, thumb: { src: '/live.png' } });
    expect(v.actions.map((a) => a.label)).toEqual(labels);
    expect(v.actions[0].primary ?? false).toBe(state.kind === 'on');
  });

  it('시작 시각을 모르면 그 글이 없다', () => expect(see({ kind: 'on', live: { ...live, openDate: null } }).note).toBe(''));

  it('녹화 상태마다 표시·글·단추', () => {
    const progress = liveProg({ liveRecordedSecs: 728, bytes: 600_000_000 });
    const v = (kind: 'starting' | 'rec' | 'net' | 'stopping' | 'wait', over: Partial<NowContext> = {}) =>
      see({ kind, job: rec({ status: kind === 'wait' ? 'queued' : 'running' }) }, { progress, ...over });
    expect(v('rec')).toMatchObject({ mark: 'dot', title: '녹화 제목', note: at('live.now.startedAtRec') });
    expect(v('rec').status).toContain('600MB');
    expect(v('rec', { progress: { ...progress, liveGaps: 2 } }).status).toContain(' · ');
    // 자리가 있는데 막 넣은 작업도 준비 중이다: '대기 중'이라고 적지 않는다
    expect(see({ kind: 'starting', job: rec({ status: 'queued' }) }).status).toBe(t('job.status.resolving'));
    expect(v('starting', { progress: null })).toMatchObject({ mark: 'dot', status: t('job.status.resolving') });
    expect(v('net', { progress: { ...progress, phase: 'waitingNetwork' } })).toMatchObject({ mark: 'warning', note: t('job.live.waitingNetwork.body') });
    expect(v('stopping')).toMatchObject({ mark: null, status: t('job.live.stopping'), actions: [] });
    expect(v('wait')).toMatchObject({
      mark: 'clock',
      status: t('job.status.queued'),
      note: t('live.now.wait.body'),
      actions: [{ id: 'cancel', label: t('common.cancel'), name: t('a11y.cancelLive', { title: '녹화 제목' }) }],
    });
    for (const k of ['starting', 'rec', 'net'] as const) expect(v(k).actions).toEqual([{ id: 'stop', label: t('action.stopRecording') }]);
  });

  it('녹화의 그림이 아직 없으면 같은 방송의 그림을 쓴다', () => {
    expect(see({ kind: 'rec', job: rec() }).thumb).toEqual({ src: null, fallback: '/live.png' });
    expect(see({ kind: 'rec', job: rec({ liveId: 6, thumb: '/a.png' }) }).thumb).toEqual({ src: '/a.png', fallback: null });
  });

  it('시작하지 못했으면 설명 자리에 오류를 적고, [녹화하기]는 남긴다', () => {
    const e = err('network');
    const v = see({ kind: 'on', live }, { error: e });
    const c = errorCopy(e, { place: 'resolve' });
    expect(v.error).toEqual({ title: c.title, body: c.body });
    expect(v.actions.at(-1)).toMatchObject({ id: 'record', primary: true });
  });

  it('로그인 정보가 문제면 단추는 그것을 고치러 간다', () => {
    const v = see({ kind: 'on', live }, { error: err('noPlayback', { payload: { type: 'noPlayback', adult: true } }), errorContext: { cookiesEnabled: true, naverCookiesSaved: true, cookiesAtFailure: true } });
    expect(v.actions.map((a) => a.id)).toEqual(['reenterCookies']);
  });

  it('저장 폴더가 문제면 폴더를 바꾸는 단추를 함께 둔다', () => {
    expect(see({ kind: 'full', live, busy: 3 }, { error: err('diskFull') }).actions.map((a) => a.id)).toEqual(['changeFolder', 'record']);
  });
});
