// 지금 방송 줄에 보일 것(ADR-0810). 상태마다 조각을 따로 그리지 않고 하나의 모양에 값을 넣는다.
import type { AppError, ChannelLiveDto, ProgressDto } from '../bindings';
import { actionLabel, errorCopy, type ActionId, type ErrorContext } from '../copy/errors';
import { t } from '../copy/ko';
import type { SizeBase } from '../format/bytes';
import { cleanDisplayText } from '../format/display';
import { statusParts } from '../jobs';
import type { LiveNowState } from './nowState';
import { startTimeText } from './recorded';

/** 오류가 주는 동작 중 이 줄에서 할 수 있는 것 */
const COOKIE_ACTIONS = ['openCookieSettings', 'reenterCookies', 'enableCookies'] as const;
const EXTRA_ACTIONS = ['changeFolder', 'showInList', 'copyReport'] as const;
export type NowErrorAction = (typeof COOKIE_ACTIONS)[number] | (typeof EXTRA_ACTIONS)[number];
export type NowActionId = 'record' | 'stop' | 'cancel' | 'retry' | 'settings' | NowErrorAction;

export interface NowAction {
  id: NowActionId;
  label: string;
  /** 보이는 글로 뜻이 모자랄 때의 접근 이름 */
  name?: string;
  primary?: boolean;
  loading?: boolean;
}

export interface NowView {
  /** 그림 없는 낮은 줄. `status`가 본문 글이다 */
  line: boolean;
  /** 상태 글 앞의 표시. 뜻은 글자가 전한다 */
  mark: 'dot' | 'clock' | 'warning' | null;
  /** 빈 글이면 높이만 지킨다 */
  status: string;
  title: string | null;
  note: string;
  /** 설명 자리에 대신 놓는 녹화 시작 오류 */
  error: { title: string; body: string } | null;
  thumb: { src: string | null; fallback: string | null } | null;
  actions: NowAction[];
}

export interface NowContext {
  progress: ProgressDto | null;
  /** 지금(ms). 연결 대기 중에는 1초 시계 */
  now: number;
  waitingSince: number | null;
  base: SizeBase;
  /** 조회에서 온 방송: 녹화의 그림이 아직 저장되지 않았을 때 쓴다 */
  live: ChannelLiveDto | null;
  starting: boolean;
  refreshing: boolean;
  /** 확인하는 중이라는 글을 보일 때가 됐다(300ms) */
  checkingShown: boolean;
  error: AppError | null;
  errorContext: Omit<ErrorContext, 'place'>;
}

const row = (status: string, note = '', actions: NowAction[] = []): NowView => ({ line: true, mark: null, status, title: null, note, error: null, thumb: null, actions });

export function nowView(state: LiveNowState, ctx: NowContext): NowView {
  switch (state.kind) {
    case 'editor':
      return row(t('live.editor.title'), t('live.editor.body'));
    case 'checking':
      return row(ctx.checkingShown ? t('live.now.checking') : '');
    case 'error':
      return row(t('live.now.failed'), '', [{ id: 'retry', label: t('action.retry'), loading: ctx.refreshing }]);
    case 'off':
      return row(t('live.now.off'));
    case 'on':
    case 'adult':
    case 'full':
      return onAir(state, ctx);
    default:
      return recording(state, ctx);
  }
}

function onAir(state: Extract<LiveNowState, { live: ChannelLiveDto }>, ctx: NowContext): NowView {
  const { live } = state;
  const view: NowView = {
    line: false,
    mark: 'dot',
    status: t('live.now.on'),
    title: cleanDisplayText(live.title),
    note: '',
    error: null,
    thumb: { src: live.thumbnail, fallback: null },
    actions: [],
  };
  if (state.kind === 'adult') return { ...view, note: t('live.now.adult.body'), actions: [{ id: 'settings', label: t('live.now.adult.action') }] };
  const time = startTimeText(live.openDate, ctx.now);
  const record: NowAction =
    state.kind === 'full'
      ? { id: 'record', label: t('live.now.queue'), loading: ctx.starting }
      : { id: 'record', label: t('card.live.start'), primary: true, loading: ctx.starting };
  view.note = state.kind === 'full' ? t('live.now.full.body', { n: state.busy }) : time && t('live.now.startedAt', { time });
  view.actions = [record];
  if (!ctx.error) return view;
  const { title, body, actions } = errorCopy(ctx.error, { ...ctx.errorContext, place: 'resolve' });
  const pick = (ids: readonly ActionId[]) => actions.filter((a) => ids.includes(a)).map((a) => ({ id: a as NowErrorAction, label: actionLabel(a) }));
  const cookies = pick(COOKIE_ACTIONS);
  // 로그인 정보가 문제면 다시 눌러도 같다: [녹화하기] 자리에 고치러 가는 단추를 둔다
  return { ...view, error: { title, body }, actions: cookies.length > 0 ? cookies : [...pick(EXTRA_ACTIONS), record] };
}

function recording(state: Extract<LiveNowState, { job: unknown }>, ctx: NowContext): NowView {
  const { job, kind } = state;
  const title = cleanDisplayText(job.title);
  const time = startTimeText(job.broadcastAt, ctx.now);
  const live = ctx.live && (job.liveId === null || job.liveId === ctx.live.liveId) ? ctx.live.thumbnail : null;
  const view: NowView = {
    line: false,
    mark: 'dot',
    status: '',
    title,
    note: time && t('live.now.startedAtRec', { time }),
    error: null,
    thumb: { src: job.thumb, fallback: live },
    actions: [{ id: 'stop', label: t('action.stopRecording') }],
  };
  if (kind === 'stopping') return { ...view, mark: null, status: t('job.live.stopping'), actions: [] };
  if (kind === 'wait') {
    // 순번은 일반 다운로드와 섞인 수라 적지 않는다
    return { ...view, mark: 'clock', status: t('job.status.queued'), note: t('live.now.wait.body'), actions: [{ id: 'cancel', label: t('common.cancel'), name: t('a11y.cancelLive', { title }) }] };
  }
  if (kind === 'starting') return { ...view, status: t('job.status.resolving') };
  view.status = statusParts(job, ctx.progress, { base: ctx.base, now: ctx.now, waitingSince: ctx.waitingSince }).join(' · ');
  return kind === 'net' ? { ...view, mark: 'warning', note: t('job.live.waitingNetwork.body') } : view;
}
