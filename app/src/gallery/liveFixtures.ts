// 생방송 탭 견본(governance.md §2.6): 지금 방송 줄의 열두 상태. 모두 합성 값이다. 시각은 고정이라 찍을 때마다 같다.
import type { ChannelLiveDto, JobDto, ProgressDto } from '../lib/bindings';
import { t } from '../lib/copy/ko';
import type { LiveNowState } from '../lib/live/nowState';
import { nowView, type NowView } from '../lib/live/nowView';
import { thumbArt } from './fixtures';

const CHANNEL = '000000000000000000000000000000a1';
const NOW = Date.parse('2026-01-01T21:00:00+09:00');

const live: ChannelLiveDto = { liveId: 1, title: '지금 하고 있는 견본 방송', openDate: '2026-01-01 20:02:00', adult: false, thumbnail: thumbArt(5) };
const progress: ProgressDto = {
  phase: 'downloading',
  bytes: 600_000_000,
  totalBytes: null,
  totalBytesEstimate: null,
  segmentsDone: null,
  segmentsTotal: null,
  mediaSecsDone: null,
  mediaSecsTotal: null,
  speedBps: 1_000_000,
  etaSecs: null,
  resumedFrom: 0,
  refreshes: 0,
  liveRecordedSecs: 728,
  liveGaps: 0,
};
const job: JobDto = {
  id: 1,
  url: '',
  title: live.title,
  channelName: '',
  channelId: CHANNEL,
  kind: 'live',
  scheduledAt: null,
  playbackKind: 'live',
  qualityLabel: '1080p',
  audioOnly: false,
  output: '',
  status: 'running',
  progress: null,
  error: null,
  partialBytes: null,
  partialTotalBytes: null,
  finalBytes: null,
  missing: false,
  createdAt: 1,
  finishedAt: null,
  stoppedAt: null,
  range: null,
  liveEnd: null,
  chat: null,
  content: { kind: 'live', channelId: CHANNEL },
  liveId: 1,
  thumb: thumbArt(5),
  broadcastAt: live.openDate,
  recordingStartedAt: 1,
};

const STATES: LiveNowState[] = [
  { kind: 'checking' },
  { kind: 'on', live },
  { kind: 'adult', live },
  { kind: 'full', live, busy: 3 },
  { kind: 'wait', job: { ...job, status: 'queued', recordingStartedAt: null } },
  { kind: 'starting', job },
  { kind: 'rec', job },
  { kind: 'net', job },
  { kind: 'stopping', job },
  { kind: 'off' },
  { kind: 'error' },
  { kind: 'editor' },
];

export const NOW_VIEWS: { kind: string; view: NowView }[] = STATES.map((state) => ({
  kind: state.kind,
  view: nowView(state, {
    progress: state.kind === 'starting' ? null : state.kind === 'net' ? { ...progress, phase: 'waitingNetwork' } : progress,
    now: NOW,
    waitingSince: NOW - 90_000,
    base: 1000,
    live,
    starting: false,
    refreshing: false,
    checkingShown: true,
    error: null,
    errorContext: { cookiesEnabled: false, naverCookiesSaved: false },
  }),
}));

/** 녹화 카드 여섯의 값 */
export const RECORDED = {
  titles: ['처음부터 끝까지 녹화한 견본', '메모가 이어지는 견본', '끊긴 견본', '차례를 기다리는 견본', '파일을 옮긴 견본', '외장 드라이브에 둔 견본'],
  date: '12. 24.',
  duration: '3:07:12',
  size: '1.2GB',
  drive: 'E:',
  note: [t('live.part', { i: 1, n: 2 }), t('live.gap'), t('live.ended')].join(' · '),
} as const;
