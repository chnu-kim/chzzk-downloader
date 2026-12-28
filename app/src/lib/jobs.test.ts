/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AppError, JobDto, JobStatus, ProgressDto } from './bindings';
import { applyEvent, fromSnapshot } from './stores/jobs.apply';
import { t } from './copy/ko';
import { rangeChip } from './receive';
import { ERROR_CODES, errorCopy, type ErrorContext } from './copy/errors';
import { formatFileSize } from './format/bytes';
import { formatElapsed } from './format/duration';
import { COMPLETED_FOLD_AT, RECOVERY_SILENT_MS, STALE_DAYS } from './timing';
import { err, hlsProg, job, liveProg, prog, signedInAs } from '../test/jobFixtures';
import {
  FOLD_PREVIEW_COUNT,
  actionGroups,
  RESUMED_NOTE_MS,
  barView,
  hiddenCount,
  jobActionTone,
  MENU_DESTRUCTIVE,
  nextShown,
  remainingAmount,
  type Calib,
  type JobAction,
  blockCopyKey,
  bodyKey,
  bodyLine,
  cancelLabel,
  deleteAction,
  displayPercent,
  stoppedFraction,
  jobActionLabel,
  enterAction,
  failedCopy,
  groupJobs,
  isWaitingNetwork,
  isClearable,
  jobBlock,
  jobButtons,
  needsCancelConfirm,
  needsStopConfirm,
  nextQueueOrder,
  outputFileName,
  queueAhead,
  receivedBytes,
  receivedSizeText,
  removeRoute,
  resumableInterrupted,
  shouldNoticeRecovery,
  shownJobs,
  spaceAction,
  staleDays,
  qualityText,
  statusLine,
  statusParts,
  statusWord,
  jobSpeech,
  spokenPercent,
  transitionAnnouncement,
  visibleOrder,
} from './jobs';

// 크기는 1024 진법(Windows)으로 고정하고 시각은 KST·고정 현재 시각으로 비교한다(수가 사용자 환경에 기대지 않게)
const FINISHED = 1_759_668_060; // 2025-10-05 12:41 UTC = 21:41 KST
const CTX = { base: 1024 as const, offsetMin: 540, now: (FINISHED + 3 * 86400) * 1000 };

function line(j: JobDto, p = j.progress, ctx = {}): string {
  return statusLine(statusParts(j, p, { ...CTX, ...ctx }));
}

describe('jobButtons: 상태별 버튼 표(patterns.md §2·§14.3)', () => {
  const MiB = 1024 * 1024;
  const table: [string, JobDto, { primary: string[]; exit: 'cancel' | 'remove' | null; menu: string[] }][] = [
    ['대기', job(1), { primary: [], exit: 'cancel', menu: ['copyUrl'] }],
    [
      '준비 중(진행률 없음)',
      job(1, { status: 'running' }),
      { primary: [], exit: 'cancel', menu: ['copyUrl'] },
    ],
    [
      '준비 중(resolving)',
      job(1, { status: 'running', progress: prog({ phase: 'resolving' }) }),
      { primary: [], exit: 'cancel', menu: ['copyUrl'] },
    ],
    [
      '다운로드 중',
      job(1, { status: 'running', progress: prog() }),
      { primary: ['pause'], exit: 'cancel', menu: ['copyUrl'] },
    ],
    [
      '링크 갱신',
      job(1, { status: 'running', progress: prog({ phase: 'reresolving' }) }),
      { primary: ['pause'], exit: 'cancel', menu: ['copyUrl'] },
    ],
    [
      '마무리 중',
      job(1, { status: 'running', progress: prog({ phase: 'finalizing' }) }),
      { primary: [], exit: null, menu: ['copyUrl'] },
    ],
    ['멈추는 중', job(1, { status: 'pausing', progress: prog() }), { primary: [], exit: null, menu: ['copyUrl'] }],
    [
      '일시정지(.part 있음)',
      job(1, { status: 'paused', partialBytes: 5 * MiB }),
      { primary: ['resume'], exit: 'cancel', menu: ['copyUrl', 'restartFresh'] },
    ],
    ['일시정지(.part 없음)', job(1, { status: 'paused' }), { primary: ['resume'], exit: 'cancel', menu: ['copyUrl'] }],
    [
      '중단',
      job(1, { status: 'interrupted', partialBytes: 5 * MiB }),
      { primary: ['resume'], exit: 'cancel', menu: ['copyUrl', 'restartFresh'] },
    ],
    [
      '실패: 디스크 부족(.part 있음)',
      job(1, { status: 'failed', partialBytes: 5 * MiB, error: err('diskFull', { payload: { type: 'path', path: '/v' } }) }),
      { primary: ['resume', 'openFolder'], exit: 'remove', menu: ['showDetail', 'copyUrl', 'copyReport', 'restartFresh'] },
    ],
    [
      '실패: 원본 바뀜(.part 없음)',
      job(1, { status: 'failed', error: err('sourceChanged') }),
      { primary: ['restartFresh'], exit: 'remove', menu: ['copyUrl', 'copyReport'] },
    ],
    [
      '실패: 네트워크(.part 없음) → 다시 시도',
      job(1, { status: 'failed', error: err('network', { resumable: true }) }),
      { primary: ['retry'], exit: 'remove', menu: ['copyUrl', 'copyReport'] },
    ],
    [
      '실패: 화질 없음 → 다시 불러오기',
      job(1, { status: 'failed', error: err('qualityNotFound') }),
      { primary: ['reresolve'], exit: 'remove', menu: ['copyUrl', 'copyReport'] },
    ],
    [
      '실패: 지원하지 않음 → 보고 복사가 기본',
      job(1, { status: 'failed', error: err('unsupported') }),
      { primary: ['copyReport'], exit: 'remove', menu: ['showDetail', 'copyUrl'] },
    ],
    [
      '완료',
      job(1, { status: 'completed', finalBytes: 10 }),
      { primary: ['openFile', 'openFolder'], exit: null, menu: ['copyUrl', 'remove'] },
    ],
    [
      '완료(파일 없음)',
      job(1, { status: 'completed', missing: true }),
      // 폴더까지 없으면 [폴더에서 보기]도 실패한다: 처음부터 다시 받는 길(UI 개편 DC-55 (4))
      { primary: ['openFolder'], exit: null, menu: ['copyUrl', 'restartFresh', 'remove'] },
    ],
    [
      '건너뜀',
      job(1, { status: 'skipped' }),
      { primary: ['openFile', 'overwrite'], exit: null, menu: ['copyUrl', 'remove'] },
    ],
  ];
  it.each(table)('%s', (_, j, want) => {
    expect(jobButtons(j, j.progress)).toEqual(want);
  });

  it('authRequired(쿠키 켜짐)은 로그인 정보 다시 넣기가 먼저', () => {
    const j = job(1, { status: 'failed', partialBytes: 9, error: err('authRequired', { stage: 'resolve' }) });
    expect(jobButtons(j, null, true).primary).toEqual(['reenterCookies']);
    expect(jobButtons(j, null, false).primary).toEqual(['openCookieSettings']);
  });

  it('authRequired(저장됨·꺼짐)은 켜기', () => {
    const j = job(1, { status: 'failed', partialBytes: 9, error: err('authRequired', { stage: 'resolve' }) });
    expect(jobButtons(j, null, false, null, true).primary).toEqual(['enableCookies']);
    expect(jobButtons(j, null, true, null, true).primary).toEqual(['reenterCookies']);
    expect(jobButtons(j, null, false, null, false).primary).toEqual(['openCookieSettings']);
    expect(failedCopy(j, false, 0, true)?.body).toContain('켜면 다운로드할 수 있어요');
  });

  it('authRequired: 꺼진 채 실패한 뒤 켜도 만료가 아니라 다시 불러오기를 낸다', () => {
    const j = job(1, { status: 'failed', error: err('authRequired', { stage: 'resolve' }) });
    expect(jobButtons(j, null, true, null, true, false).primary).toEqual(['reresolve']);
    expect(failedCopy(j, true, 0, true, false)?.title).not.toContain('만료');
    // 보낸 채 실패했으면 지금 꺼져 있어도 만료다
    expect(jobButtons(j, null, false, null, true, true).primary).toEqual(['reenterCookies']);
  });

  it('모든 상태에 주소 복사가 있다', () => {
    const all: JobStatus[] = ['queued', 'running', 'pausing', 'paused', 'interrupted', 'completed', 'skipped', 'failed'];
    for (const status of all) {
      const j = job(1, { status, error: status === 'failed' ? err('network') : null });
      const b = jobButtons(j, null);
      expect([...b.primary, ...b.menu]).toContain('copyUrl');
    }
  });
});

describe('groupJobs: 정렬·그룹(§8.5)', () => {
  it('진행 중 → 대기 → 멈춤 → 완료, 같은 그룹은 최신이 위, 빈 그룹은 뺀다', () => {
    const list = [
      job(1, { status: 'completed', createdAt: 10 }),
      job(2, { status: 'running', createdAt: 20 }),
      job(3, { status: 'failed', createdAt: 30 }),
      job(4, { status: 'pausing', createdAt: 40 }),
      job(5, { status: 'skipped', createdAt: 50 }),
      job(6, { status: 'interrupted', createdAt: 5 }),
      job(7, { status: 'paused', createdAt: 30 }),
    ];
    const groups = groupJobs(list);
    expect(groups.map((g) => [g.id, g.label])).toEqual([
      ['running', '다운로드 중 2'],
      ['stopped', '완료되지 않음 3'],
      ['finished', '완료 2'],
    ]);
    expect(visibleOrder(groups)).toEqual([4, 2, 7, 3, 6, 5, 1]);
  });
});

describe('대기 순서', () => {
  it('스냅샷은 id 순, 다시 줄 선 작업은 맨 뒤', () => {
    const m = (list: JobDto[]) => new Map(list.map((j) => [j.id, j]));
    let order = nextQueueOrder([], m([job(3), job(1), job(2, { status: 'paused' })]));
    expect(order).toEqual([1, 3]);
    // 2가 다시 줄 서고 1이 시작했다
    order = nextQueueOrder(order, m([job(3), job(1, { status: 'running' }), job(2)]));
    expect(order).toEqual([3, 2]);
    expect(queueAhead(order, 2)).toBe(1);
    expect(queueAhead(order, 3)).toBe(0);
    expect(queueAhead(order, 9)).toBe(0);
    // 바뀌지 않으면 같은 배열
    expect(nextQueueOrder(order, m([job(3), job(2)]))).toBe(order);
  });
});

describe('상태 줄(§3.2): 명사형 조각', () => {
  it('progressive 다운로드 중', () => {
    const j = job(1, { status: 'running', progress: prog() });
    expect(line(j)).toBe('다운로드 중 · 2.2GB / 4.0GB · 12.3MB/s · 약 2분 남음');
  });

  it('HLS 다운로드 중: 예상 총량과 조각이 같은 줄의 조각이다(폭 쿼리로 숨기지 않는다)', () => {
    const j = job(1, { status: 'running', playbackKind: 'liveRewindHls', progress: hlsProg() });
    expect(line(j)).toBe('다운로드 중 · 1.1GB / 약 5.0GB · 조각 1,210/5,580 · 8.0MB/s · 약 14분 남음');
  });

  it('남은 시간을 모르면 계산 중, 속도가 없으면 0B/s(조각을 빼지 않고 deck 한 줄이다)', () => {
    const j = job(1, { status: 'running', progress: prog({ etaSecs: null, speedBps: null }) });
    expect(line(j)).toBe('다운로드 중 · 2.2GB / 4.0GB · 0B/s · 남은 시간 계산 중');
  });

  it('총량을 모르면 받은 양만(NoTotal 키), 조각이 없는 HLS는 일반 키', () => {
    const noTotal = job(1, { status: 'running', progress: prog({ totalBytes: null }) });
    expect(line(noTotal)).toBe('다운로드 중 · 2.2GB · 12.3MB/s · 약 2분 남음');
    const hlsNoTotal = job(1, {
      status: 'running',
      playbackKind: 'liveRewindHls',
      progress: hlsProg({ totalBytesEstimate: null }),
    });
    expect(line(hlsNoTotal)).toBe('다운로드 중 · 1.1GB · 조각 1,210/5,580 · 8.0MB/s · 약 14분 남음');
    const hlsNoSegments = job(1, {
      status: 'running',
      playbackKind: 'liveRewindHls',
      progress: hlsProg({ segmentsDone: null, segmentsTotal: null }),
    });
    expect(line(hlsNoSegments)).toBe('다운로드 중 · 1.1GB / 약 5.0GB · 8.0MB/s · 약 14분 남음');
  });

  it('기본 진법은 1000, 큰 개수는 쉼표로 낸다', () => {
    const j = job(1, { status: 'running', progress: prog() });
    expect(statusLine(statusParts(j, j.progress))).toBe('다운로드 중 · 2.5GB / 4.3GB · 13.0MB/s · 약 2분 남음');
    expect(line(job(1), null, { ahead: 1200 })).toBe(t('job.queued', { n: '1,200' }));
  });

  it('이어받음은 맨 끝 조각으로 처음 10초만', () => {
    const p = prog({ resumedFrom: 1_181_116_006 });
    const j = job(1, { status: 'running', progress: p });
    expect(line(j, p, { runStartedAt: 1000, now: 1000 + RESUMED_NOTE_MS - 1 })).toBe(
      '다운로드 중 · 2.2GB / 4.0GB · 12.3MB/s · 약 2분 남음 · 1.09GB부터 이어서 다운로드함',
    );
    expect(line(j, p, { runStartedAt: 1000, now: 1000 + RESUMED_NOTE_MS })).not.toContain('이어서 다운로드함');
  });

  it('단계별 조각은 job.status.* 키에서 온다', () => {
    expect(line(job(1, { status: 'running' }))).toBe(t('job.status.resolving'));
    expect(line(job(1, { status: 'running', progress: prog({ phase: 'reresolving' }) }))).toBe(
      t('job.phase.reresolving'),
    );
    expect(line(job(1, { status: 'running', progress: prog({ phase: 'finalizing' }) }))).toBe(t('job.status.finalizing'));
    expect(line(job(1, { status: 'pausing' }))).toBe(t('job.pausing'));
  });

  it('대기·멈춤·완료·건너뜀: 상태 줄에는 조각만, 사건 설명은 본문 키', () => {
    expect(line(job(1), null, { ahead: 2 })).toBe(t('job.queued', { n: 2 }));
    expect(line(job(1), null, { ahead: 0 })).toBe(t('job.queuedNext'));
    // 중단(interrupted)도 일시정지와 같은 어휘다
    for (const status of ['paused', 'interrupted'] as const) {
      expect(line(job(1, { status, partialBytes: 1_717_986_918 }))).toBe(t('job.paused', { bytes: '1.59GB' }));
      expect(line(job(1, { status }))).toBe(t('job.status.paused'));
    }
    expect(
      line(job(1, { status: 'completed', finalBytes: 4_294_967_296, finishedAt: FINISHED }), null),
    ).toBe(t('job.completed', { size: '4.00GB', time: '10월 5일 오후 9:41' }));
    // 완료 시각이 없으면 끝에 ` · `가 남지 않는다(.replace 없이 전용 키)
    const noTime = line(job(1, { status: 'completed', finalBytes: 4_294_967_296 }));
    expect(noTime).toBe(t('job.completedNoTime', { size: '4.00GB' }));
    expect(noTime).not.toMatch(/ · $/);
    expect(line(job(1, { status: 'completed', missing: true }))).toBe(t('job.completedMissing'));
    expect(line(job(1, { status: 'skipped' }))).toBe(t('job.status.skipped'));
    expect(line(job(1, { status: 'skipped', partialBytes: 1024 }))).toBe(t('job.status.skipped'));
    // 실패는 오류 제목 한 조각(행에서는 오류 Notice가 그린다, DC-51 T51.1)
    const failed = job(1, { status: 'failed', error: err('network') });
    expect(statusParts(failed, null)).toEqual([statusWord(failed, null)]);
    expect(statusParts(job(1, { status: 'failed' }), null)).toEqual([]);
  });

  it('본문 줄 키: 파일 없음·건너뜀(시작 전/받는 동안)에만 있다', () => {
    expect(bodyKey(job(1, { status: 'completed', missing: true }))).toBe('job.completedMissing.body');
    expect(bodyKey(job(1, { status: 'completed' }))).toBeNull();
    expect(bodyKey(job(1, { status: 'skipped' }))).toBe('job.skipped.body');
    expect(bodyKey(job(1, { status: 'skipped', partialBytes: 1 }))).toBe('job.skippedMeanwhile.body');
    for (const status of ['queued', 'running', 'paused', 'interrupted', 'failed'] as const) {
      expect(bodyKey(job(1, { status }))).toBeNull();
    }
  });

  it('statusWord(읽어 주기): 새 job.status.* 어휘', () => {
    expect(statusWord(job(1, { status: 'queued' }), null)).toBe(t('job.status.queued'));
    expect(statusWord(job(1, { status: 'interrupted' }), null)).toBe(t('job.status.paused'));
    expect(statusWord(job(1, { status: 'skipped' }), null)).toBe(t('job.status.skipped'));
    expect(statusWord(job(1, { status: 'completed' }), null)).toBe(t('job.status.completed'));
    expect(statusWord(job(1, { status: 'running' }), null)).toBe(t('job.status.resolving'));
    expect(statusWord(job(1, { status: 'running' }), prog({ phase: 'finalizing' }))).toBe(t('job.status.finalizing'));
  });
});

describe('작업 행 진행 영역 표(patterns.md §3.2): 상태마다 막대·퍼센트·조각·본문·버튼', () => {
  const MiB = 1024 * 1024;
  type Row = {
    name: string;
    job: JobDto;
    bar: null | { state: 'active' | 'paused' | 'failed'; value: number | null; percent: string | null };
    line: string;
    body: string | null;
    primary: string[];
    cancel: ReturnType<typeof cancelLabel>['label'] | null;
    /** 상태 줄·본문 줄에 더 주는 문맥(연결 대기 시작 시각·회복 중) */
    ctx?: { waitingSince?: number; recovered?: boolean };
  };
  const rows: Row[] = [
    {
      name: '다운로드 중(일반 VOD·클립)',
      job: job(1, { status: 'running', progress: prog() }),
      bar: { state: 'active', value: 57, percent: '57%' },
      line: '다운로드 중 · 2.2GB / 4.0GB · 12.3MB/s · 약 2분 남음',
      body: null,
      primary: ['pause'],
      cancel: t('common.cancel'),
    },
    {
      name: '다운로드 중(빠른 다시보기)',
      job: job(1, { status: 'running', playbackKind: 'liveRewindHls', progress: hlsProg() }),
      bar: { state: 'active', value: 21, percent: '21%' },
      line: '다운로드 중 · 1.1GB / 약 5.0GB · 조각 1,210/5,580 · 8.0MB/s · 약 14분 남음',
      body: null,
      primary: ['pause'],
      cancel: t('common.cancel'),
    },
    {
      name: '준비 중: value null, 퍼센트 칸 비움, 취소는 즉시',
      job: job(1, { status: 'running', progress: prog({ phase: 'resolving', bytes: 0 }) }),
      bar: { state: 'active', value: null, percent: null },
      line: t('job.status.resolving'),
      body: null,
      primary: [],
      cancel: t('common.cancel'),
    },
    {
      name: '주소 재취득: 확정 막대(active, DC-19 ①), 퍼센트 유지',
      job: job(1, { status: 'running', progress: prog({ phase: 'reresolving' }) }),
      bar: { state: 'active', value: 57, percent: '57%' },
      line: t('job.phase.reresolving'),
      body: null,
      primary: ['pause'],
      cancel: t('common.cancel'),
    },
    {
      name: '연결 대기: 확정 막대(active), 퍼센트 유지, 속도·남은 시간 숨김, 빨강·오류 문구 없음, 본문 한 줄',
      job: job(1, { status: 'running', progress: prog({ phase: 'waitingNetwork', speedBps: null, etaSecs: null }) }),
      bar: { state: 'active', value: 57, percent: '57%' },
      ctx: { waitingSince: CTX.now - 125_000 },
      line: '연결 대기 중 · 2분째 · 2.29GB 다운로드됨',
      body: t('job.waitingNetwork.body'),
      primary: ['pause'],
      cancel: t('common.cancel'),
    },
    {
      name: '회복 직후(1분 넘긴 단절): 상태 줄 그대로, 본문 job.recovered.body',
      job: job(1, { status: 'running', progress: prog() }),
      bar: { state: 'active', value: 57, percent: '57%' },
      ctx: { recovered: true },
      line: '다운로드 중 · 2.2GB / 4.0GB · 12.3MB/s · 약 2분 남음',
      body: t('job.recovered.body'),
      primary: ['pause'],
      cancel: t('common.cancel'),
    },
    {
      name: '멈춘 지 30일 넘음(일시정지): 상태 줄 그대로, 본문 job.stale.body',
      job: job(1, { status: 'paused', partialBytes: 5 * MiB, progress: prog({ bytes: 5 * MiB }), stoppedAt: CTX.now / 1000 - 31 * 86400 - 5 }),
      bar: { state: 'paused', value: 0, percent: '0%' },
      line: t('job.paused', { bytes: '5.00MB' }),
      body: t('job.stale.body', { days: 31, size: '5.00MB' }),
      primary: ['resume'],
      cancel: t('common.cancel'),
    },
    {
      name: '마무리 중: 마지막 값, 100%를 보이지 않는다, 동작 없음',
      job: job(1, { status: 'running', progress: prog({ phase: 'finalizing', bytes: 4_294_967_296 }) }),
      bar: { state: 'active', value: 99, percent: '99%' },
      line: t('job.status.finalizing'),
      body: null,
      primary: [],
      cancel: null,
    },
    {
      name: '대기: 막대 없음, 취소는 즉시',
      job: job(1),
      bar: null,
      line: t('job.queuedNext'),
      body: null,
      primary: [],
      cancel: t('common.cancel'),
    },
    {
      name: '일시정지하는 중: 마지막 값 유지, 동작 없음',
      job: job(1, { status: 'pausing', progress: prog() }),
      bar: { state: 'paused', value: 57, percent: '57%' },
      line: t('job.pausing'),
      body: null,
      primary: [],
      cancel: null,
    },
    {
      name: '일시정지(.part 있음)',
      job: job(1, { status: 'paused', partialBytes: 5 * MiB, progress: prog({ bytes: 5 * MiB }) }),
      bar: { state: 'paused', value: 0, percent: '0%' },
      line: t('job.paused', { bytes: '5.00MB' }),
      body: null,
      primary: ['resume'],
      cancel: t('common.cancel'),
    },
    {
      name: '중단(앱 종료)도 일시정지 어휘',
      job: job(1, { status: 'interrupted', partialBytes: 5 * MiB, progress: prog() }),
      bar: { state: 'paused', value: 57, percent: '57%' },
      line: t('job.paused', { bytes: '5.00MB' }),
      body: null,
      primary: ['resume'],
      cancel: t('common.cancel'),
    },
    {
      name: '실패(이어서 다운로드 가능): 빨간 막대 + 퍼센트 유지',
      job: job(1, {
        status: 'failed',
        partialBytes: 5 * MiB,
        progress: prog(),
        error: err('diskFull', { payload: { type: 'path', path: '/v' } }),
      }),
      bar: { state: 'failed', value: 57, percent: '57%' },
      // 실패 행의 상태 조각은 오류 제목 하나다(행에서는 오류 Notice가 그린다, DC-51 T51.1)
      line: '저장 공간이 부족해요',
      body: null,
      primary: ['resume', 'openFolder'],
      cancel: null,
    },
    {
      name: '실패(.part 없음): 막대 없음',
      job: job(1, { status: 'failed', error: err('sourceChanged') }),
      bar: null,
      line: '원본 영상이 바뀌어 이어서 다운로드할 수 없어요',
      body: null,
      primary: ['restartFresh'],
      cancel: null,
    },
    {
      name: '완료: 막대·퍼센트 없음',
      job: job(1, { status: 'completed', finalBytes: 4_294_967_296, finishedAt: 1_759_668_060 }),
      bar: null,
      line: t('job.completed', { size: '4.00GB', time: '10월 5일 오후 9:41' }),
      body: null,
      primary: ['openFile', 'openFolder'],
      cancel: null,
    },
    {
      name: '완료 · 파일 없음',
      job: job(1, { status: 'completed', missing: true }),
      bar: null,
      line: t('job.completedMissing'),
      body: t('job.completedMissing.body'),
      primary: ['openFolder'],
      cancel: null,
    },
    {
      name: '건너뜀(시작 전)',
      job: job(1, { status: 'skipped' }),
      bar: null,
      line: t('job.status.skipped'),
      body: t('job.skipped.body'),
      primary: ['openFile', 'overwrite'],
      cancel: null,
    },
    {
      name: '건너뜀(받는 동안 생김)',
      job: job(1, { status: 'skipped', partialBytes: 1024 }),
      bar: null,
      line: t('job.status.skipped'),
      body: t('job.skippedMeanwhile.body'),
      primary: ['openFile', 'overwrite'],
      cancel: null,
    },
  ];

  it.each(rows)('$name', (row) => {
    const j = row.job;
    const p = j.progress;
    const bar = barView(j, p);
    if (row.bar === null) expect(bar).toBeNull();
    else {
      expect(bar).toMatchObject({ value: row.bar.value, percent: row.bar.percent, state: row.bar.state });
      // 줄무늬 필드는 없다(DC-19 ①)
      expect(bar).not.toHaveProperty('striped');
    }
    const ctx = { ...CTX, waitingSince: row.ctx?.waitingSince };
    expect(statusLine(statusParts(j, p, ctx))).toBe(row.line);
    expect(bodyLine(j, p, { now: CTX.now, base: CTX.base, recovered: row.ctx?.recovered })).toBe(row.body);
    const b = jobButtons(j, p);
    expect(b.primary).toEqual(row.primary);
    expect(b.exit === 'cancel' ? cancelLabel(j, p).label : null).toBe(row.cancel);
  });

  it('퍼센트는 늘 100 미만이다(P-6): 완료 행에서만 100%', () => {
    const done = job(1, { status: 'running', progress: prog({ bytes: 4_294_967_296 }) });
    expect(displayPercent(done, done.progress)).toBe(99);
    // 소수 계산의 끝자리 때문에 하나 작게 보이지 않는다(57/100 × 100 = 56.99…)
    for (const n of [7, 28, 29, 57, 58]) expect(displayPercent(done, prog({ bytes: n, totalBytes: 100 }))).toBe(n);
    expect(barView(done, done.progress)?.percent).toBe('99%');
    // 값을 아는 막대에는 valuetext가 없다(aria-valuenow만, DC-19 ⑤)
    expect(barView(done, done.progress)?.valueText).toBeNull();
  });

  it('퍼센트는 뒤로 가지 않는다(P-4): 바닥보다 작은 값은 바닥을 보인다', () => {
    const j = job(1, { status: 'running', progress: prog({ bytes: 1_073_741_824 }) });
    expect(barView(j, j.progress)?.percent).toBe('25%');
    expect(barView(j, j.progress, 60)).toMatchObject({ value: 60, percent: '60%' });
    expect(barView(j, j.progress, 10)?.percent).toBe('25%');
    // 준비 중이어도 바닥이 있으면 바닥값 확정 막대다(값 모름 → 확정 한 방향, DC-19 ①)
    expect(barView(job(1, { status: 'running' }), null, 60)).toMatchObject({ value: 60, percent: '60%', valueText: null });
  });
});

describe('진행 막대', () => {
  it('progressive는 바이트, HLS는 재생 시간 비율', () => {
    const a = job(1, { status: 'running', progress: prog() });
    expect(barView(a, a.progress)).toMatchObject({ percent: '57%', value: 57, state: 'active', valueText: null });
    const h = job(2, { status: 'running', playbackKind: 'liveRewindHls', progress: hlsProg() });
    expect(barView(h, h.progress)?.percent).toBe('21%');
  });

  it('총량을 모르면 indeterminate(값·퍼센트 없음), 준비 중도', () => {
    const p = prog({ totalBytes: null });
    expect(barView(job(1, { status: 'running' }), p)).toMatchObject({ value: null, percent: null });
    expect(barView(job(1, { status: 'running' }), null)).toMatchObject({ value: null, valueText: t('job.status.resolving') });
  });

  it('링크 갱신은 다운로드 중 확정 막대, 멈춤은 paused, 실패(.part 있음)는 failed(DC-19 ①②)', () => {
    expect(barView(job(1, { status: 'running' }), prog({ phase: 'reresolving' }))?.state).toBe('active');
    expect(barView(job(1, { status: 'paused' }), prog())?.state).toBe('paused');
    expect(barView(job(1, { status: 'failed', partialBytes: 5 }), prog())?.state).toBe('failed');
  });

  // T19.1 barView 진리표(UI 개편 DC-19)
  it.each([
    ['running+resolving, 바닥 0 → 값 모름', job(1, { status: 'running' }), prog({ phase: 'resolving', bytes: 0 }), 0, { value: null, state: 'active' }],
    ['running+resolving, 바닥 57 → 57 확정', job(1, { status: 'running' }), prog({ phase: 'resolving', bytes: 0 }), 57, { value: 57, state: 'active' }],
    ['waitingNetwork → max(raw, floor) · active', job(1, { status: 'running' }), prog({ phase: 'waitingNetwork' }), 60, { value: 60, state: 'active' }],
    ['waitingNetwork raw > floor', job(1, { status: 'running' }), prog({ phase: 'waitingNetwork' }), 10, { value: 57, state: 'active' }],
    ['reresolving → max(raw, floor) · active', job(1, { status: 'running' }), prog({ phase: 'reresolving' }), 70, { value: 70, state: 'active' }],
    ['finalizing → 99', job(1, { status: 'running' }), prog({ phase: 'finalizing', bytes: 1 }), 0, { value: 99, state: 'active' }],
    ['pausing → paused', job(1, { status: 'pausing' }), prog(), 0, { value: 57, state: 'paused' }],
    ['paused → paused', job(1, { status: 'paused', partialBytes: 5 }), prog(), 0, { value: 57, state: 'paused' }],
    ['interrupted → paused', job(1, { status: 'interrupted', partialBytes: 5 }), prog(), 0, { value: 57, state: 'paused' }],
    ['failed(partial > 0) → failed', job(1, { status: 'failed', partialBytes: 5 }), prog(), 0, { value: 57, state: 'failed' }],
  ] as const)('T19.1 %s', (_n, j, p, floor, want) => {
    const bar = barView(j, p, floor);
    expect(bar).toMatchObject(want);
    expect(Object.keys(bar!)).not.toContain('striped');
    // valuetext는 값 모름일 때만 상태 낱말이다(⑤)
    expect(bar!.valueText).toBe(want.value == null ? statusWord(j, p) : null);
  });

  it('T19.1 failed(partial 0)·live에는 막대가 없다', () => {
    expect(barView(job(1, { status: 'failed', partialBytes: 0 }), prog())).toBeNull();
    expect(barView(job(1, { kind: 'live', playbackKind: 'live', status: 'running' }), liveProg())).toBeNull();
  });

  it('대기·완료·건너뜀, 진행률 없는 멈춤, .part 없는 실패에는 막대가 없다', () => {
    for (const j of [
      job(1),
      job(1, { status: 'completed' }),
      job(1, { status: 'skipped' }),
      job(1, { status: 'paused' }),
      job(1, { status: 'failed' }),
    ]) {
      expect(barView(j, j.progress)).toBeNull();
    }
    expect(barView(job(1, { status: 'failed' }), prog())).toBeNull();
  });
});

describe('녹화 마치기 확인(D8): 받은 것이 있으면', () => {
  const live = (over: Partial<JobDto> = {}) =>
    job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg(), ...over });
  it('다운로드 중 bytes>0은 D8, 대기 중 bytes 0은 바로', () => {
    expect(needsStopConfirm(live(), liveProg())).toBe(true);
    expect(needsStopConfirm(live(), liveProg({ bytes: 0, phase: 'waitingNetwork' }))).toBe(false);
  });
  it('init만 받았으면(영상 조각 0, 녹화 길이 0) 저장할 것이 없어 바로 마친다', () => {
    // 구멍(404·일시 오류)이 먼저 오면 코어가 init 길이만큼 bytes를 알린다. 결과는 NothingRecorded다
    expect(needsStopConfirm(live(), liveProg({ bytes: 1218, liveRecordedSecs: 0, liveGaps: 2 }))).toBe(false);
    expect(needsStopConfirm(live(), liveProg({ bytes: 1218, liveRecordedSecs: 2 }))).toBe(true);
  });
});

describe('취소 확인(D2): .part가 있으면 크기와 무관하게', () => {
  it('받은 바이트 0은 즉시, 1바이트부터 D2', () => {
    expect(needsCancelConfirm(job(1, { status: 'paused', partialBytes: 0 }), null)).toBe(false);
    expect(needsCancelConfirm(job(1, { status: 'paused', partialBytes: 1 }), null)).toBe(true);
    expect(needsCancelConfirm(job(1, { status: 'paused' }), null)).toBe(false);
  });

  it('다운로드 중은 진행률 바이트, 멈춘 작업·실패는 .part 크기, 받은 부분 없는 대기·완료는 묻지 않는다', () => {
    expect(receivedBytes(job(1, { status: 'running' }), prog({ bytes: 1 }))).toBe(1);
    expect(needsCancelConfirm(job(1, { status: 'running' }), prog({ bytes: 1 }))).toBe(true);
    expect(needsCancelConfirm(job(1, { status: 'running' }), prog({ bytes: 0 }))).toBe(false);
    expect(needsCancelConfirm(job(1, { status: 'running' }), null)).toBe(false);
    expect(needsCancelConfirm(job(1, { status: 'failed', partialBytes: 1 }), null)).toBe(true);
    expect(needsCancelConfirm(job(1, { status: 'queued' }), null)).toBe(false);
    // 이어서 다운로드했지만 동시 다운로드 칸이 차 다시 줄 선 작업: 셸 `remove`가 `.part`도 지우므로 묻는다(검증 v4 ux-1)
    expect(receivedBytes(job(1, { status: 'queued', partialBytes: 99 }), null)).toBe(99);
    expect(needsCancelConfirm(job(1, { status: 'queued', partialBytes: 99 }), null)).toBe(true);
    expect(needsCancelConfirm(job(1, { status: 'queued', partialBytes: 0 }), null)).toBe(false);
    expect(needsCancelConfirm(job(1, { status: 'completed', finalBytes: 99 }), null)).toBe(false);
    // 받는 동안 같은 이름의 파일이 생겨 건너뛴 작업: 지우면 다 받은 .part도 지워지므로 묻는다
    expect(needsCancelConfirm(job(1, { status: 'skipped', partialBytes: 1 }), null)).toBe(true);
    expect(needsCancelConfirm(job(1, { status: 'skipped' }), null)).toBe(false);
  });

  // DC-14 14.3(개정 4)·T14.7: D2를 여는 행 [취소]도 neutral이다(빨강은 D2 실행 단추 한 곳)
  it('취소 라벨은 늘 [취소]·neutral이다: D2를 여는 쪽(받은 부분 있음)도 즉시 지우는 쪽도', () => {
    expect(needsCancelConfirm(job(1, { status: 'paused', partialBytes: 1 }), null)).toBe(true);
    expect(cancelLabel(job(1, { status: 'paused', partialBytes: 1 }), null)).toEqual({ label: t('common.cancel'), tone: 'neutral' });
    expect(cancelLabel(job(1), null)).toEqual({ label: t('common.cancel'), tone: 'neutral' });
    expect(cancelLabel(job(1, { status: 'running' }), prog({ phase: 'resolving', bytes: 0 }))).toEqual({
      label: t('common.cancel'),
      tone: 'neutral',
    });
  });

  it('지우기 길: .part → D2, 끝난 항목 → 지연 삭제, 대기·준비 중 → 즉시', () => {
    expect(removeRoute(job(1, { status: 'paused', partialBytes: 1 }), null)).toBe('confirm');
    expect(removeRoute(job(1, { status: 'failed', partialBytes: 1 }), null)).toBe('confirm');
    expect(removeRoute(job(1, { status: 'skipped', partialBytes: 1 }), null)).toBe('confirm');
    expect(removeRoute(job(1, { status: 'completed' }), null)).toBe('defer');
    expect(removeRoute(job(1, { status: 'skipped' }), null)).toBe('defer');
    expect(removeRoute(job(1, { status: 'failed' }), null)).toBe('defer');
    expect(removeRoute(job(1), null)).toBe('now');
    expect(removeRoute(job(1, { status: 'queued', partialBytes: 1 }), null)).toBe('confirm');
    expect(removeRoute(job(1, { status: 'queued', scheduledAt: 1_900_000_000 }), null)).toBe('now');
    expect(removeRoute(job(1, { status: 'paused' }), null)).toBe('now');
    expect(removeRoute(job(1, { status: 'running' }), null)).toBe('now');
  });

  it('[완료 항목 지우기] 대상: 완료와 .part 없는 건너뜀', () => {
    expect(isClearable(job(1, { status: 'completed' }))).toBe(true);
    expect(isClearable(job(1, { status: 'skipped' }))).toBe(true);
    expect(isClearable(job(1, { status: 'skipped', partialBytes: 7 }))).toBe(false);
    expect(isClearable(job(1, { status: 'failed' }))).toBe(false);
  });

  it('저장된 파일 이름은 경로의 마지막 조각(POSIX·Windows)', () => {
    expect(outputFileName('/v/영상.mp4')).toBe('영상.mp4');
    expect(outputFileName('C:\\영상\\a b.mp4')).toBe('a b.mp4');
    expect(outputFileName('a.mp4')).toBe('a.mp4');
  });
});

describe('완료 그룹 접힘(README D39)', () => {
  const finished = (n: number) => Array.from({ length: n }, (_, i) => job(i + 1, { status: 'completed', createdAt: i + 1 }));

  it(`${COMPLETED_FOLD_AT - 1}개까지는 접지 않고, ${COMPLETED_FOLD_AT}개부터 접을 수 있다`, () => {
    expect(groupJobs(finished(COMPLETED_FOLD_AT - 1))[0].foldable).toBe(false);
    expect(groupJobs(finished(COMPLETED_FOLD_AT))[0].foldable).toBe(true);
    // 다른 그룹은 개수가 많아도 접지 않는다
    expect(groupJobs(Array.from({ length: 15 }, (_, i) => job(i + 1, { status: 'running' })))[0].foldable).toBe(false);
  });

  it('접힌 동안은 최신 5개만, 펼치면 전부(보이는 순서도 같다)', () => {
    const groups = groupJobs(finished(12));
    const [g] = groups;
    expect(shownJobs(g, false).map((j) => j.id)).toEqual([12, 11, 10, 9, 8]);
    expect(shownJobs(g, false)).toHaveLength(FOLD_PREVIEW_COUNT);
    expect(shownJobs(g, true)).toHaveLength(12);
    expect(visibleOrder(groups, false)).toEqual([12, 11, 10, 9, 8]);
    expect(visibleOrder(groups, true)).toHaveLength(12);
    expect(visibleOrder(groups)).toHaveLength(12);
  });

  it('접을 수 없는 그룹은 펼침 여부와 무관하게 전부', () => {
    const [g] = groupJobs(finished(3));
    expect(shownJobs(g, false)).toHaveLength(3);
  });
});

describe('키보드 동작(§10)', () => {
  it('Space·Enter·Delete', () => {
    const run = job(1, { status: 'running', progress: prog() });
    const b = jobButtons(run, run.progress);
    expect(spaceAction(b)).toBe('pause');
    expect(enterAction(run, b)).toBe('pause');
    expect(deleteAction(run, b)).toBe('cancel');

    const paused = job(1, { status: 'paused' });
    expect(spaceAction(jobButtons(paused, null))).toBe('resume');

    const done = job(1, { status: 'completed' });
    const db = jobButtons(done, null);
    expect(spaceAction(db)).toBeNull();
    expect(enterAction(done, db)).toBe('openFile');
    expect(deleteAction(done, db)).toBe('remove');

    const fin = job(1, { status: 'running', progress: prog({ phase: 'finalizing' }) });
    expect(deleteAction(fin, jobButtons(fin, fin.progress))).toBeNull();
    const pausing = job(1, { status: 'pausing' });
    expect(deleteAction(pausing, jobButtons(pausing, null))).toBeNull();
  });
});

describe('spokenPercent·jobSpeech', () => {
  it('25% 단위로 내리고 25 미만은 읽지 않는다', () => {
    expect(spokenPercent(null)).toBeNull();
    expect(spokenPercent(undefined)).toBeNull();
    for (const [v, want] of [[0, null], [24, null], [25, 25], [49, 25], [50, 50], [74, 50], [75, 75], [99, 75]] as const) {
      expect(spokenPercent(v), String(v)).toBe(want);
    }
  });

  it('퍼센트가 없으면 a11y.jobStatus, 있으면 a11y.jobProgress', () => {
    expect(jobSpeech('영상', '다운로드 중', null)).toBe('‘영상’: 다운로드 중');
    expect(jobSpeech('영상', '다운로드 중', 50)).toBe('‘영상’: 다운로드 중, 50퍼센트');
  });
});

describe('상태 전이 읽어 주기', () => {
  it('실패·멈춤은 읽고, 같은 상태·완료·대기는 읽지 않는다', () => {
    const a = job(1, { status: 'running', progress: prog() });
    // 실패는 오류 제목이 상태 낱말이다(deck `a11y.jobStatus`), 오류 정보가 없으면 OS 알림과 같은 문장
    const failed = { ...a, status: 'failed' as const, error: err('network') };
    expect(transitionAnnouncement(a, failed)).toBe(t('a11y.jobStatus', { title: '영상 1', status: statusWord(failed, null) }));
    expect(transitionAnnouncement(a, { ...failed, error: null })).toBe(
      t('a11y.jobStatus', { title: '영상 1', status: t('notify.failed') }),
    );
    expect(transitionAnnouncement(a, { ...a, status: 'paused' })).toBe(t('a11y.jobStatus', { title: '영상 1', status: t('job.status.paused') }));
    expect(transitionAnnouncement(a, a)).toBeNull();
    expect(transitionAnnouncement(a, { ...a, status: 'completed' })).toBeNull();
    expect(transitionAnnouncement(undefined, job(2))).toBeNull();
  });
});

describe('막힌 작업(A5)', () => {
  const A1 = '000000000000000000000000000000a1';
  const C3 = '000000000000000000000000000000c3';
  const me = signedInAs(A1);

  it('jobBlock 표', () => {
    // 비교 대상이 없으면 막지 않는다
    const stopped = job(1, { status: 'interrupted', channelId: C3 });
    expect(jobBlock(stopped, null)).toBeNull();
    expect(jobBlock(stopped, { ...me, state: 'disabled' })).toBeNull();
    expect(jobBlock(stopped, { ...me, state: 'signedOut' })).toBeNull();
    expect(jobBlock(stopped, signedInAs(null))).toBeNull();
    // 진행 중·대기·완료는 막지 않는다
    for (const status of ['running', 'queued', 'pausing', 'completed'] as const) {
      expect(jobBlock(job(1, { status, channelId: C3 }), me)).toBeNull();
    }
    // 멈춘 작업: 같은 채널(대소문자 무시)은 열려 있다
    for (const status of ['interrupted', 'paused', 'failed', 'skipped'] as const) {
      expect(jobBlock(job(1, { status, channelId: A1.toUpperCase() }), me)).toBeNull();
      expect(jobBlock(job(1, { status, channelId: C3 }), me)).toBe('otherChannel');
      // 채널 ID가 없는 옛 작업은 막지 않는다(셸이 영상을 다시 판정한다)
      expect(jobBlock(job(1, { status, channelId: null }), me)).toBeNull();
    }
  });

  it('맡은 채널의 영상·클립은 막지 않고 생방송·목록 밖은 막는다', () => {
    const D4 = '000000000000000000000000000000d4';
    const editor = { ...me, delegatedChannels: [{ channelId: D4, channelName: '맡은채널' }] };
    expect(jobBlock(job(1, { status: 'interrupted', channelId: D4, kind: 'video' }), editor)).toBeNull();
    expect(jobBlock(job(1, { status: 'interrupted', channelId: D4.toUpperCase(), kind: 'clip' }), editor)).toBeNull();
    expect(jobBlock(job(1, { status: 'interrupted', channelId: D4, kind: 'live' }), editor)).toBe('otherChannel');
    expect(jobBlock(job(1, { status: 'interrupted', channelId: C3, kind: 'video' }), editor)).toBe('otherChannel');
  });

  it('관리자는 다른 채널의 멈춘 작업도 막지 않는다', () => {
    for (const status of ['interrupted', 'paused', 'failed', 'skipped'] as const) {
      expect(jobBlock(job(1, { status, channelId: C3 }), { ...me, isAdmin: true })).toBeNull();
    }
  });

  it('isAdmin은 signedIn일 때만 효력이 있고, 비관리자·대소문자·공백은 기존 규칙', () => {
    const other = job(1, { status: 'interrupted', channelId: C3 });
    expect(jobBlock(other, { ...me, state: 'checking', isAdmin: true })).toBeNull();
    expect(jobBlock(other, { ...me, isAdmin: false })).toBe('otherChannel');
    const spaced = { ...me, channelId: `  ${A1.toUpperCase()} `, isAdmin: false };
    expect(jobBlock(job(1, { status: 'paused', channelId: A1 }), spaced)).toBeNull();
    expect(jobBlock(job(1, { status: 'paused', channelId: C3 }), { ...spaced, isAdmin: true })).toBeNull();
  });

  it('관리자의 resumableInterrupted는 다른 채널도 포함한다', () => {
    const list = [job(2, { status: 'interrupted', channelId: C3 }), job(1, { status: 'interrupted', channelId: A1 })];
    expect(resumableInterrupted(list, { ...me, isAdmin: true })).toEqual([1, 2]);
    expect(resumableInterrupted(list, me)).toEqual([1]);
  });

  it('resumableInterrupted는 막힌 작업을 빼고 id 오름차순', () => {
    const list = [
      job(4, { status: 'interrupted', channelId: A1 }),
      job(2, { status: 'interrupted', channelId: C3 }),
      job(1, { status: 'interrupted', channelId: A1 }),
      job(3, { status: 'paused', channelId: A1 }),
      job(5, { status: 'interrupted', channelId: null }),
    ];
    expect(resumableInterrupted(list, me)).toEqual([1, 4, 5]);
    expect(resumableInterrupted(list, null)).toEqual([1, 2, 4, 5]);
  });

  it('막힌 작업 버튼', () => {
    const interrupted = job(1, { status: 'interrupted', channelId: C3, partialBytes: 5 });
    expect(jobButtons(interrupted, null, false, 'otherChannel')).toEqual({
      primary: [],
      exit: 'cancel',
      menu: ['copyUrl'],
    });
    const skipped = job(2, { status: 'skipped', channelId: C3 });
    expect(jobButtons(skipped, null, false, 'otherChannel').primary).toEqual(['openFile']);
    const failed = job(3, { status: 'failed', partialBytes: 9, error: err('network') });
    const b = jobButtons(failed, null, false, 'otherChannel');
    expect(b.primary).not.toContain('resume');
    expect(b.primary).not.toContain('retry');
    expect(b.menu).not.toContain('restartFresh');
    // 막지 않으면 전과 같다
    expect(jobButtons(interrupted, null).primary).toEqual(['resume']);
  });

  it('copy deck 키', () => {
    expect(blockCopyKey('otherChannel')).toBe('job.otherChannel.body');
    expect(t('job.otherChannel.body')).toContain('이어서 다운로드할 수 없는 영상이에요');
  });
});

describe('jobButtons: 자세히(L1, D51)', () => {
  it('자세히는 실패이고 detail이 있을 때만, 보기 묶음(복사 앞), 처음부터 다시 다운로드는 지우는 동작이라 맨 뒤(DC-52 ⑤)', () => {
    const q = job(1, { status: 'failed', error: err('qualityNotFound', { payload: { type: 'qualityNotFound', requested: '1080p', available: ['720p'] } }) });
    expect(jobButtons(q, null).menu).toContain('showDetail');
    const none = job(1, { status: 'failed', error: err('qualityNotFound') });
    expect(jobButtons(none, null).menu).not.toContain('showDetail');
    expect(jobButtons(job(1, { status: 'completed', finalBytes: 10 }), null).menu).not.toContain('showDetail');
    expect(jobButtons(job(1, { status: 'paused' }), null).menu).not.toContain('showDetail');
    expect(jobButtons(q, null, false, 'otherChannel').menu).toContain('showDetail');
    const disk = job(1, { status: 'failed', partialBytes: 5, error: err('diskFull', { payload: { type: 'path', path: '/v' } }) });
    const m = jobButtons(disk, null).menu;
    expect(m.indexOf('showDetail')).toBeLessThan(m.indexOf('copyReport'));
    expect(m.indexOf('copyReport')).toBeLessThan(m.indexOf('restartFresh'));
  });

  it('jobActionLabel(showDetail)은 common.details', () => {
    expect(jobActionLabel('showDetail', 'linux')).toBe(t('common.details'));
  });
});

describe('동작 라벨', () => {
  it('폴더 보기만 OS마다 다르다(D39)', () => {
    expect(jobActionLabel('openFolder', 'macos')).toBe(t('platform.mac.reveal'));
    expect(jobActionLabel('openFolder', 'windows')).toBe(t('platform.other.reveal'));
    expect(jobActionLabel('openFolder', 'linux')).toBe(t('platform.other.reveal'));
    expect(jobActionLabel('showTitle', 'linux')).toBe(t('action.showTitle'));
    expect(jobActionLabel('overwrite', 'linux')).toBe(t('action.overwriteAndDownload'));
  });
});

describe('연결 대기·회복·멈춘 지 30일 판단(patterns.md §3.2)', () => {
  const NOW = CTX.now;
  const waitingJob = job(1, { status: 'running', progress: prog({ phase: 'waitingNetwork' }) });

  it('연결 대기는 running이고 phase가 waitingNetwork일 때만이다', () => {
    expect(isWaitingNetwork(waitingJob, waitingJob.progress)).toBe(true);
    expect(isWaitingNetwork(job(1, { status: 'running', progress: prog() }), prog())).toBe(false);
    expect(isWaitingNetwork(job(1, { status: 'paused' }), prog({ phase: 'waitingNetwork' }))).toBe(false);
    expect(isWaitingNetwork(waitingJob, null)).toBe(false);
  });

  it('경과 시간은 처음 본 시각부터다: 1분 미만 1분째 · 5분째 · 1시간 5분째', () => {
    const at = (secs: number) => line(waitingJob, waitingJob.progress, { waitingSince: NOW - secs * 1000 });
    expect(at(10)).toContain('연결 대기 중 · 1분째 ·');
    expect(at(300)).toContain('· 5분째 ·');
    expect(at(3900)).toContain('· 1시간 5분째 ·');
    // 시각을 모르면(방금 본 것) 0초
    expect(line(waitingJob, waitingJob.progress)).toContain('· 1분째 ·');
  });

  it('연결 대기 문구에는 빨강·오류 어조가 없고 퍼센트는 유지된다', () => {
    const b = barView(waitingJob, waitingJob.progress)!;
    expect(b.state).toBe('active');
    expect(b.percent).toBe('57%');
    // 단계는 상태 줄 글이 가른다(DC-19 ①): 확정 막대라 valuetext가 없다
    expect(b.valueText).toBeNull();
    const all = line(waitingJob, waitingJob.progress) + t('job.waitingNetwork.body');
    expect(all).not.toMatch(/실패|오류|못했/);
  });

  it('회복 줄은 RECOVERY_SILENT_MS 이상 기다렸을 때만 낸다', () => {
    expect(shouldNoticeRecovery(RECOVERY_SILENT_MS - 1)).toBe(false);
    expect(shouldNoticeRecovery(RECOVERY_SILENT_MS)).toBe(true);
  });

  it('멈춘 지 STALE_DAYS: 경계(29일 23시간 / 30일)와 조건', () => {
    const base = { partialBytes: 1024, status: 'paused' as const };
    const ago = (secs: number) => job(1, { ...base, stoppedAt: NOW / 1000 - secs });
    expect(staleDays(ago(STALE_DAYS * 86400 - 1), NOW)).toBeNull();
    expect(staleDays(ago(STALE_DAYS * 86400), NOW)).toBe(30);
    expect(staleDays(ago(90 * 86400 + 5), NOW)).toBe(90);
    // 중단·실패도 같다. 실행 중·대기·완료는 해당 없음
    expect(staleDays(job(1, { status: 'interrupted', partialBytes: 1, stoppedAt: NOW / 1000 - 40 * 86400 }), NOW)).toBe(40);
    expect(staleDays(job(1, { status: 'failed', partialBytes: 1, stoppedAt: NOW / 1000 - 40 * 86400 }), NOW)).toBe(40);
    for (const status of ['queued', 'running', 'completed', 'skipped'] as const) {
      expect(staleDays(job(1, { status, partialBytes: 1, stoppedAt: NOW / 1000 - 40 * 86400 }), NOW)).toBeNull();
    }
    // 멈춘 시각이 없는 옛 레코드·받은 부분이 없는 작업은 줄이 없다
    expect(staleDays(job(1, { ...base, stoppedAt: null }), NOW)).toBeNull();
    expect(staleDays(job(1, { status: 'paused', partialBytes: 0, stoppedAt: NOW / 1000 - 40 * 86400 }), NOW)).toBeNull();
    expect(staleDays(job(1, { status: 'paused', partialBytes: null, stoppedAt: NOW / 1000 - 40 * 86400 }), NOW)).toBeNull();
  });

  it('실패 작업은 오류 본문을 건드리지 않고 멈춘 지 30일 줄만 더한다', () => {
    const fresh = job(1, { status: 'failed', partialBytes: 1024, error: err('network'), stoppedAt: NOW / 1000 - 86400 });
    expect(bodyLine(fresh, null, { now: NOW })).toBeNull();
    const old = job(1, { status: 'failed', partialBytes: 1024, error: err('network'), stoppedAt: NOW / 1000 - 40 * 86400 });
    expect(bodyLine(old, null, { now: NOW, base: 1024 })).toBe(t('job.stale.body', { days: 40, size: '1.00KB' }));
  });

  it('연결 대기 동작: 일시정지와 취소(취소는 .part가 있어 danger [취소])', () => {
    const b = jobButtons(waitingJob, waitingJob.progress);
    expect(b.primary).toEqual(['pause']);
    expect(b.exit).toBe('cancel');
  });

  it('낭독 낱말: 연결 대기 중', () => {
    expect(statusWord(waitingJob, waitingJob.progress)).toBe(t('job.phase.waitingNetwork'));
  });
});

describe('생방송 녹화(ADR-0025): 막대·남은 시간 없이 글자만', () => {
  const live = (over: Partial<JobDto> = {}) =>
    job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: liveProg(), ...over });

  it('상태 줄: 녹화 중 · 길이 · 받은 양. 총량·속도·남은 시간이 없다', () => {
    const j = live();
    expect(line(j)).toBe(`${t('job.live.running', { span: '1:02:05', received: '3.39GB' })}`);
    expect(line(j)).not.toMatch(/남음|\/s|%/);
  });

  it('놓친 조각이 있으면 상태 줄 끝에 더한다', () => {
    const j = live({ progress: liveProg({ liveGaps: 3 }) });
    expect(line(j)).toBe(`${t('job.live.running', { span: '1:02:05', received: '3.39GB' })} · ${t('job.live.gaps', { n: 3 })}`);
  });

  it('준비 중·마무리 중·연결 대기·주소를 새로 다운로드 중은 일반 작업과 같은 조각이다', () => {
    expect(line(live({ progress: prog({ phase: 'resolving' }) }))).toBe(t('job.status.resolving'));
    expect(line(live({ progress: liveProg({ phase: 'finalizing' }) }))).toBe(t('job.status.finalizing'));
    expect(line(live({ progress: liveProg({ phase: 'reresolving' }) }))).toBe(t('job.phase.reresolving'));
  });

  it('막대는 어느 상태에도 없다(퍼센트·줄무늬 모두)', () => {
    for (const status of ['running', 'pausing', 'paused', 'interrupted', 'failed'] as const) {
      const j = live({ status, partialBytes: 5, error: status === 'failed' ? err('network') : null });
      expect(barView(j, j.progress), status).toBeNull();
    }
    expect(displayPercent(live(), liveProg())).toBeNull();
  });

  it('버튼: [녹화 마치기]와 [취소]. 일시정지는 없다', () => {
    const j = live();
    const b = jobButtons(j, j.progress);
    expect(b.primary).toEqual(['stop']);
    expect(b.exit).toBe('cancel');
    expect(jobActionLabel('stop', 'macos')).toBe(t('action.stopRecording'));
    // 준비 중은 취소만, 마무리 중·마치는 중은 없다
    expect(jobButtons(live({ progress: prog({ phase: 'resolving' }) }), prog({ phase: 'resolving' })).primary).toEqual([]);
    expect(jobButtons(live({ status: 'pausing' }), null)).toEqual({ primary: [], exit: null, menu: ['copyUrl'] });
  });

  it('Space·Enter는 녹화를 마치지 않는다(되돌릴 수 없는 일이라 버튼으로만)', () => {
    const j = live();
    const b = jobButtons(j, j.progress);
    expect(spaceAction(b)).toBeNull();
    expect(enterAction(j, b)).toBeNull();
    expect(deleteAction(j, b)).toBe('cancel');
  });

  describe('끝난 녹화(L8, app.md 82)', () => {
    const done = (over: Partial<JobDto> = {}) =>
      live({ status: 'completed', progress: null, finalBytes: 5, finishedAt: FINISHED, ...over });

    it('끝난 녹화: 놓친 조각은 상태 줄 끝, 끝난 이유는 본문 줄(L8)', () => {
      const j = done({ liveEnd: { reason: 'restarted', gaps: 2 } });
      const parts = statusParts(j, null, CTX);
      expect(parts[parts.length - 1]).toBe(t('job.live.gaps', { n: '2' }));
      expect(bodyLine(j, null, CTX)).toBe(t('job.live.end.restarted.body'));
    });

    it('끝난 이유마다 본문 한 문장', () => {
      const keys = {
        ended: 'job.live.end.ended.body',
        stopped: 'job.live.end.stopped.body',
        restarted: 'job.live.end.restarted.body',
        other: 'job.live.end.other.body',
      } as const;
      for (const [reason, key] of Object.entries(keys)) {
        const j = done({ liveEnd: { reason: reason as keyof typeof keys, gaps: 0 } });
        expect(bodyLine(j, null, CTX), reason).toBe(t(key));
      }
    });

    it('놓친 조각이 0이거나 모르면 상태 줄에 없다', () => {
      for (const gaps of [0, null]) {
        expect(statusParts(done({ liveEnd: { reason: 'ended', gaps } }), null, CTX)).toHaveLength(1);
      }
    });

    it('재시작으로 끝난 녹화만 [다시 녹화]', () => {
      const restarted = done({ liveEnd: { reason: 'restarted', gaps: 0 } });
      // [다시 녹화]는 조건 동작이라 맨 왼쪽(DC-52 ④)
      expect(jobButtons(restarted, null).primary).toEqual(['recordAgain', 'openFile', 'openFolder']);
      const missing = done({ liveEnd: { reason: 'restarted', gaps: 0 }, missing: true });
      expect(jobButtons(missing, null).primary).toEqual(['recordAgain', 'openFolder']);
      expect(bodyLine(missing, null, CTX)).toBe(t('job.completedMissing.body'));
      expect(statusParts(missing, null, CTX)).toEqual([t('job.completedMissing')]);
      for (const reason of ['ended', 'stopped', 'other'] as const) {
        const j = done({ liveEnd: { reason, gaps: 0 } });
        expect(jobButtons(j, null).primary, reason).toEqual(['openFile', 'openFolder']);
      }
      expect(jobActionLabel('recordAgain', 'macos')).toBe(t('action.recordAgain'));
      expect(enterAction(restarted, jobButtons(restarted, null))).toBe('openFile');
    });

    it('옛 기록(liveEnd 없음)은 지금과 같다', () => {
      const j = done({ liveEnd: null });
      expect(bodyLine(j, null, CTX)).toBeNull();
      expect(jobButtons(j, null).primary).toEqual(['openFile', 'openFolder']);
      const vod = job(2, { status: 'completed', finalBytes: 5, finishedAt: FINISHED });
      expect(bodyLine(vod, null, CTX)).toBeNull();
      expect(jobButtons(vod, null).primary).toEqual(['openFile', 'openFolder']);
    });
  });

  it('마치는 중: 상태 줄과 낭독 낱말이 일시정지가 아니다', () => {
    const j = live({ status: 'pausing' });
    expect(line(j, null)).toBe(t('job.live.stopping'));
    expect(statusWord(j, null)).toBe(t('job.live.stopping'));
    expect(statusWord(live(), liveProg())).toBe(t('job.phase.recording'));
  });

  it('취소는 받은 부분을 지우므로 D2로 묻는다', () => {
    const j = live();
    expect(needsCancelConfirm(j, j.progress)).toBe(true);
    expect(removeRoute(j, j.progress)).toBe('confirm');
  });

  it('끊겨 마치지 않은 생방송: [녹화 마치기]로 녹화한 부분까지 저장한다는 본문 줄', () => {
    for (const status of ['paused', 'interrupted'] as const) {
      const j = live({ status, partialBytes: 1000, progress: null });
      expect(bodyLine(j, null, { base: 1024 }), status).toBe(t('job.live.partial.body'));
      expect(jobButtons(j, null).primary).toEqual(['finishRecording']);
    }
    // T26.10(DC-26 ⑤): 녹화한 것이 없으면 그 사실과 [다시 녹화]가 새 녹화를 시작한다는 줄 하나. 일반 작업에는 이 줄이 없다
    for (const partialBytes of [0, null]) {
      expect(bodyLine(live({ status: 'paused', partialBytes, progress: null }), null)).toBe(t('job.live.interrupted.body'));
      expect(bodyLine(live({ status: 'interrupted', partialBytes, progress: null }), null)).toBe(t('job.live.interrupted.body'));
    }
    expect(bodyLine(job(2, { status: 'paused', partialBytes: 1000 }), null)).toBeNull();
    expect(bodyLine(job(3, { status: 'interrupted', partialBytes: null }), null)).toBeNull();
  });

  it('영상 조각이 없는 끊긴 생방송은 [이어서 다운로드]가 아니라 [다시 녹화]다(지금 켜진 다른 방송을 옛 이름으로 녹화하지 않는다)', () => {
    for (const status of ['paused', 'interrupted'] as const) {
      for (const partialBytes of [null, 0]) {
        const j = live({ status, partialBytes, progress: null });
        const b = jobButtons(j, null);
        expect(b.primary, `${status} ${partialBytes}`).toEqual(['recordAgain']);
        expect(b.exit).toBe('cancel');
      }
    }
    // 일반 작업은 그대로 [이어서 다운로드]
    expect(jobButtons(job(2, { status: 'interrupted', partialBytes: null }), null).primary).toEqual(['resume']);
  });

  it('B1 모두 이어서 다운로드는 생방송을 모두 뺀다(녹화한 부분이 있어도, DC-26 ④)', () => {
    const list = [
      live({ id: 1, status: 'interrupted', partialBytes: null, progress: null }),
      live({ id: 2, status: 'interrupted', partialBytes: 1000, progress: null }),
      job(3, { status: 'interrupted' }),
    ];
    expect(resumableInterrupted(list, null)).toEqual([3]);
  });

  it('T26.3 생방송 동작 표: interrupted·paused·failed × 녹화한 부분 유무', () => {
    for (const status of ['interrupted', 'paused', 'failed'] as const) {
      for (const kept of [true, false]) {
        const j = live({ status, partialBytes: kept ? 1000 : null, progress: null, error: status === 'failed' ? err('network') : null });
        const b = jobButtons(j, null);
        const all = [...b.primary, ...b.menu, b.exit];
        const name = `${status} kept=${kept}`;
        // 생방송에는 [이어서 다운로드]가 없다(녹화한 부분이 있어도)
        expect(all.filter((a) => a === 'resume'), name).toHaveLength(0);
        expect(all.filter((a) => a === 'finishRecording'), name).toHaveLength(kept ? 1 : 0);
        // 다운로드 중 녹화의 마침 명령(stop)은 멈춘 작업에 두지 않는다
        expect(all, name).not.toContain('stop');
        if (!kept && status !== 'failed') expect(b.primary, name).toEqual(['recordAgain']);
      }
    }
    // 라벨은 다운로드 중 녹화의 [녹화 마치기]와 같다(행 동작에는 아이콘이 없다, DC-52 ⑥). 다시 줄 세우는 동작이고 D8은 묻지 않는다
    expect(jobActionLabel('finishRecording', 'windows')).toBe(jobActionLabel('stop', 'windows'));
    expect(jobActionLabel('finishRecording', 'macos')).toBe(t('action.stopRecording'));
    expect(jobActionTone('finishRecording')).toBe('neutral');
  });

  it('T26.4 대조: resumableInterrupted = 셸 auto_resume_video 집합 − 생방송(공유 벡터, 셸 쪽은 manager_live.rs)', () => {
    const v = JSON.parse(readFileSync(resolve(__dirname, '../../../crates/shell/testdata/resume-set-vectors.json'), 'utf8')) as {
      rows: { name: string; live: boolean; partialBytes: boolean; autoResume: boolean; banner: boolean }[];
    };
    expect(v.rows.length).toBeGreaterThanOrEqual(4);
    const list = v.rows.map((row, i) =>
      row.live
        ? live({ id: i + 1, title: row.name, status: 'interrupted', partialBytes: row.partialBytes ? 1000 : null, progress: null })
        : job(i + 1, { title: row.name, status: 'interrupted', partialBytes: row.partialBytes ? 1000 : null }),
    );
    const shellSet = v.rows.flatMap((row, i) => (row.autoResume ? [i + 1] : []));
    const liveIds = v.rows.flatMap((row, i) => (row.live ? [i + 1] : []));
    const got = resumableInterrupted(list, null);
    expect(got).toEqual(shellSet.filter((id) => !liveIds.includes(id)));
    expect(got).toEqual(v.rows.flatMap((row, i) => (row.banner ? [i + 1] : [])));
  });

  it('끊긴 녹화는 일시정지 어휘를 쓰지 않는다', () => {
    for (const status of ['paused', 'interrupted'] as const) {
      const j = live({ status, partialBytes: 5, progress: null });
      expect(statusWord(j, null), status).toBe(t('job.live.interrupted'));
      expect(statusParts(j, null, { base: 1024 }), status).toEqual([
        t('job.live.interruptedBytes', { bytes: '5B' }),
      ]);
      const empty = live({ status, partialBytes: null, progress: null });
      expect(statusParts(empty, null, { base: 1024 }), status).toEqual([t('job.live.interrupted')]);
      expect(bodyLine(j, null, { base: 1024 }), status).toBe(t('job.live.partial.body'));
    }
    // 일반 작업은 그대로 일시정지다
    const vod = job(2, { status: 'paused', partialBytes: 5 });
    expect(statusWord(vod, null)).toBe(t('job.status.paused'));
  });

  it('.part 없는 notLive 실패는 [다시 녹화], 조각이 있으면 [녹화 마치기] 뒤에 [다시 녹화]', () => {
    const bare = live({ status: 'failed', error: err('notLive'), partialBytes: null, progress: null });
    const b = jobButtons(bare, null);
    expect(b.primary).toEqual(['recordAgain']);
    // 실패 행의 [목록에서 지우기]는 나가기 자리 단추다(DC-52 ⑧)
    expect(b.exit).toBe('remove');
    expect(b.menu).not.toContain('remove');
    expect(jobButtons(bare, null).primary).not.toContain('retry');
    const kept = live({ status: 'failed', error: err('notLive'), partialBytes: 1000, progress: null });
    expect(jobButtons(kept, null).primary).toEqual(['finishRecording', 'recordAgain']);
  });

  it('받다 만 녹화에는 처음부터 다시 다운로드가 없다(core.md 61)', () => {
    // 기본 버튼에도 메뉴에도 없다
    for (const status of ['paused', 'interrupted'] as const) {
      const b = jobButtons(live({ status, partialBytes: 1000, progress: null }), null);
      expect(b.primary, status).toEqual(['finishRecording']);
      expect(b.menu, status).not.toContain('restartFresh');
    }
    // 녹화하던 중 서버가 막은 녹화: 녹화한 부분이 그대로 있어 [녹화 마치기]다(DC-26 ④)
    const authed = live({
      status: 'failed',
      partialBytes: 1000,
      progress: null,
      error: err('authRequired', { stage: 'download' }),
    });
    const b = jobButtons(authed, null);
    expect(b.primary).toEqual(['finishRecording']);
    expect(b.menu).not.toContain('restartFresh');
    // 녹화 행의 양은 '녹화한 부분'이다(M20 리뷰 D1, content.md §4 .part 행, DC-26 ②)
    expect(failedCopy(authed, false)?.body).toContain('녹화한 부분은 그대로 있어요');
    expect(failedCopy(authed, false)?.body).not.toContain('다운로드');
    // 받은 것이 없는 생방송과 VOD는 그대로다
    const none = live({ status: 'failed', progress: null, error: err('authRequired', { stage: 'download' }) });
    expect(jobButtons(none, null).primary).toEqual(['restartFresh']);
    const vod = job(2, { status: 'failed', partialBytes: 1000, error: err('diskFull', { payload: { type: 'path', path: '/v' } }) });
    expect(jobButtons(vod, null).menu).toContain('restartFresh');
    expect(jobButtons(job(3, { status: 'paused', partialBytes: 1000 }), null).menu).toContain('restartFresh');
  });

  it('notOwnContent 실패 행 제목은 맡은 채널이 있으면 넓어진다(content.md §15.2)', () => {
    const j = job(9, { status: 'failed', error: err('notOwnContent') });
    expect(failedCopy(j, false)?.title).toBe('내 채널의 영상만 다운로드할 수 있어요');
    expect(failedCopy(j, false, 1)?.title).toBe('내 채널이나 맡은 채널의 영상만 다운로드할 수 있어요');
  });

  it('마치지 않은 녹화는 어떤 오류로 끝나도 [녹화 마치기]가 먼저다(D8, DC-26 ④)', () => {
    // 코어는 이 오류들에도 `.part`를 남기고, 다음 실행이 조회 없이 받은 만큼 마무리한다
    const cases: [string, ReturnType<typeof err>][] = [
      ['unsupported', err('unsupported')],
      ['playbackChanged', err('playbackChanged')],
      ['authRequired resolve', err('authRequired', { stage: 'resolve' })],
      ['noPlayback adult', err('noPlayback', { stage: 'resolve', payload: { type: 'noPlayback', adult: true } })],
    ];
    for (const [name, e] of cases) {
      const j = live({ status: 'failed', partialBytes: 1000, progress: null, error: e });
      const b = jobButtons(j, null);
      expect(b.primary[0], name).toBe('finishRecording');
      expect(b.primary.filter((a) => a === 'finishRecording'), name).toHaveLength(1);
      expect([...b.primary, ...b.menu], name).not.toContain('resume');
      expect([...b.primary, ...b.menu], name).not.toContain('restartFresh');
      expect(failedCopy(j, false)?.body, name).toContain('녹화한 부분은 그대로 있어요');
      expect(failedCopy(j, false)?.body, name).not.toContain('다운로드한 부분');
    }
    // 오류가 고른 다른 동작은 뒤에 남는다
    const changed = live({ status: 'failed', partialBytes: 1000, progress: null, error: err('playbackChanged') });
    expect(jobButtons(changed, null).primary).toEqual(['finishRecording', 'reresolve']);
    // init만 든 녹화(셸이 partialBytes를 주지 않는다)와 VOD는 그대로다
    const initOnly = live({ status: 'failed', partialBytes: null, progress: null, error: err('unsupported') });
    expect(jobButtons(initOnly, null).primary).not.toContain('finishRecording');
    expect(failedCopy(initOnly, false)?.body).not.toContain('녹화한 부분은 그대로 있어요');
    expect(failedCopy(initOnly, false)?.body).not.toContain('다운로드한 부분은 그대로 있어요');
    const vod = job(2, { status: 'failed', partialBytes: 1000, error: err('unsupported') });
    expect(jobButtons(vod, null).primary).not.toContain('resume');
    expect(failedCopy(vod, false)?.body).not.toContain('다운로드한 부분은 그대로 있어요');
  });

  it('마치지 않은 녹화의 실패 본문은 모든 오류 코드에서 다운로드한 부분 대신 녹화한 부분이다(M20 리뷰 D1)', () => {
    for (const code of ERROR_CODES) {
      for (const stage of ['resolve', 'download'] as const) {
        const body = failedCopy(live({ status: 'failed', partialBytes: 1000, progress: null, error: err(code, { stage }) }), false)?.body ?? '';
        expect(body, `${code} ${stage}`).not.toContain('다운로드한 부분');
        expect(body.split('녹화한 부분은 그대로 있어요').length, `${code} ${stage}`).toBeLessThanOrEqual(2);
      }
    }
    // withPart가 VOD 문장을 붙이는 코드(연결 끊김): 다시 시도 문장과 함께 빠지고 [녹화 마치기] 문장 하나가 녹화한 부분을 말한다(검증 v3 copy-2)
    const net = failedCopy(live({ status: 'failed', partialBytes: 1000, progress: null, error: err('network', { stage: 'download' }) }), false)?.body ?? '';
    expect(net).toBe('녹화 마치기를 누르면 녹화한 부분까지 저장해요.');
    // VOD는 그대로 '다운로드한 부분'
    expect(failedCopy(job(2, { status: 'failed', partialBytes: 1000, error: err('network', { stage: 'download' }) }), false)?.body).toContain('다운로드한 부분은 그대로 있어요');
  });

  it('마치지 않은 녹화의 실패 본문은 행에 없는 [다시 시도]·[이어서 다운로드]를 시키지 않는다(검증 v3 copy-2)', () => {
    const diag = ['local', 'service', 'unknown'] as const;
    for (const code of ERROR_CODES) {
      for (const stage of ['resolve', 'download'] as const) {
        for (const diagnosis of diag) {
          const e = err(code, { stage });
          const c = errorCopy(e, { place: 'job', partialBytes: 1000, diagnosis, keptRecording: true });
          const name = `${code} ${stage} ${diagnosis}`;
          expect(c.body, name).not.toMatch(/다시 시도|이어서 다운로드하면|계속되면/);
          expect(c.actions, name).not.toContain('retry');
          expect(c.actions, name).not.toContain('resume');
          // 녹화한 부분이 남았다는 말은 한 번: 받은 부분 문장이거나 [녹화 마치기] 문장
          const said = (c.body.match(/녹화한 부분은 그대로 있어요|녹화한 부분까지 저장해요/g) ?? []).length;
          if (!/지웠|지우고/.test(c.body)) expect(said, name).toBe(1);
        }
      }
    }
    // 다시 시도 문장만 빠지고 원인 문장은 남는다
    const parse = errorCopy(err('parse', { stage: 'download' }), { place: 'job', partialBytes: 1000, keptRecording: true });
    expect(parse.body).toBe('치지직이 바뀌었을 수 있어요. 녹화 마치기를 누르면 녹화한 부분까지 저장해요.');
    // 시키는 문장이 없던 본문은 그대로 받은 부분 문장(녹화 갈래)이 붙는다
    const io = errorCopy(err('io', { stage: 'download' }), { place: 'job', partialBytes: 1000, keptRecording: true });
    expect(io.body).toBe('폴더에 쓸 권한이 있는지 확인해 주세요. 녹화한 부분은 그대로 있어요.');
  });

  it('마치지 않은 녹화의 실패 행은 모든 오류 코드에서 [녹화 마치기]가 먼저이고 버튼은 셋 이하다', () => {
    for (const code of ERROR_CODES) {
      for (const stage of ['resolve', 'download'] as const) {
        const j = live({ status: 'failed', partialBytes: 1000, progress: null, error: err(code, { stage }) });
        const b = jobButtons(j, null);
        expect(b.primary[0], `${code} ${stage}`).toBe('finishRecording');
        expect(b.primary.length, `${code} ${stage}`).toBeLessThanOrEqual(3);
        expect([...b.primary, ...b.menu], `${code} ${stage}`).not.toContain('restartFresh');
      }
    }
  });

  it('오류 코드 nothingRecorded는 다시 시도 하나, notLive는 다시 녹화 하나', () => {
    const none = live({ status: 'failed', progress: null, error: err('nothingRecorded') });
    expect(jobButtons(none, null).primary).toEqual(['retry']);
    const off = live({ status: 'failed', progress: null, error: err('notLive') });
    expect(jobButtons(off, null).primary).toEqual(['recordAgain']);
  });
});

describe('qualityText (1줄 화질 칸, 구간 조각)', () => {
  it('구간이 없으면 화질 라벨 그대로', () => {
    expect(qualityText(job(1, { range: null }))).toBe(job(1).qualityLabel);
  });
  it('오디오만 작업은 저장된 라벨이 아니라 deck 문구를 보인다', () => {
    // 옛 라벨("audio" 등)이 저장돼 있어도 같은 글자다
    expect(qualityText(job(1, { audioOnly: true, qualityLabel: 'audio' }))).toBe(t('quality.audioOnly'));
    expect(qualityText(job(1, { audioOnly: true, qualityLabel: '오디오만' }))).toBe(t('quality.audioOnly'));
    expect(qualityText(job(1, { audioOnly: false, qualityLabel: '720p' }))).toBe('720p');
  });
  it('구간이 있으면 화질 · 조각', () => {
    const range = { startMs: 600000, endMs: 1200000 };
    expect(qualityText(job(1, { range }))).toBe(statusLine([job(1).qualityLabel, rangeChip(range)]));
  });
  it('끝을 모르면 chipToEnd', () => {
    const range = { startMs: 600000, endMs: null };
    expect(qualityText(job(1, { range }))).toBe(
      `${job(1).qualityLabel} · ${t('range.chipToEnd', { start: '0:10:00' })}`,
    );
  });
});

describe('UI 개편 DC-51 T51.1: 상태 9종 × barView·statusParts', () => {
  const MiB = 1024 * 1024;
  const cases: [string, JobDto][] = [
    ['대기', job(1, { status: 'queued' })],
    ['준비 중', job(1, { status: 'running', progress: prog({ phase: 'resolving' }) })],
    ['다운로드 중', job(1, { status: 'running', progress: prog() })],
    ['멈추는 중', job(1, { status: 'pausing', progress: prog() })],
    ['일시정지', job(1, { status: 'paused', progress: prog(), partialBytes: 5 * MiB })],
    ['중단', job(1, { status: 'interrupted', progress: prog(), partialBytes: 5 * MiB })],
    ['실패(.part)', job(1, { status: 'failed', progress: prog(), partialBytes: 5 * MiB, error: err('network') })],
    ['완료', job(1, { status: 'completed', finalBytes: 10 })],
    ['건너뜀', job(1, { status: 'skipped' })],
  ];
  it.each(cases)('%s', (_, j) => {
    const bar = barView(j, j.progress, 0);
    const parts = statusParts(j, j.progress, CTX);
    // 막대가 있으면 상태 조각이 하나 이상(막대만 홀로 남지 않는다)
    if (bar) expect(parts.length).toBeGreaterThan(0);
    // 상태 줄에는 퍼센트를 되풀이하지 않는다(퍼센트는 막대 오른쪽 칸 하나)
    for (const p of parts) expect(p).not.toMatch(/\d+\s*%/);
    // 칸 글자 = 막대 값(aria-valuenow) + "%"
    if (bar && bar.value != null) expect(bar.percent).toBe(`${bar.value}%`);
    if (bar && bar.value == null) expect(bar.percent).toBeNull();
  });
  it('9종 모두 덮는다(상태 8 + 다운로드 중의 준비 단계)', () => {
    expect(new Set(cases.map(([, j]) => j.status)).size).toBe(8);
    expect(cases).toHaveLength(9);
  });
});

describe('UI 개편 DC-55 T55.1: ERROR_CODES × place job 오류 동작 = 행 단추', () => {
  const DIAG = ['local', 'service', 'unknown'] as const;
  type ActionsOf = (e: AppError, ctx: ErrorContext) => readonly string[];
  type ButtonsOf = (...a: Parameters<typeof jobButtons>) => { primary: readonly string[]; exit?: string | null; menu: readonly string[] };
  // 행에 보이는 단추로 잇지 않는 동작은 place job 분기에서 빠져 있어야 한다(둘 다 아닌 동작 0). 빠진 동작을 "코드 동작" 꼴로 모은다
  function rowMisses(actionsOf: ActionsOf, buttonsOf: ButtonsOf): string[] {
    const misses: string[] = [];
    for (const code of ERROR_CODES) {
      for (const partialBytes of [null, 1024]) {
        for (const cookiesEnabled of [false, true]) {
          for (const naverCookiesSaved of [false, true]) {
            for (const diagnosis of DIAG) {
              for (const stage of [null, 'resolve', 'download'] as const) {
                for (const live of [false, true]) {
                  const e = err(code, { stage });
                  const j = job(1, {
                    status: 'failed',
                    error: e,
                    partialBytes,
                    ...(live ? { kind: 'live', playbackKind: 'live' } : {}),
                  });
                  const actions = actionsOf(e, { place: 'job', partialBytes, cookiesEnabled, naverCookiesSaved, diagnosis, keptRecording: live && !!partialBytes });
                  const b = buttonsOf(j, null, cookiesEnabled, null, naverCookiesSaved);
                  const shown = new Set<string>([...b.primary, ...b.menu, ...(b.exit ? [b.exit] : [])]);
                  for (const a of actions) if (!shown.has(a)) misses.push(`${code} ${a}`);
                }
              }
            }
          }
        }
      }
    }
    return misses;
  }
  const realActions: ActionsOf = (e, ctx) => errorCopy(e, ctx).actions;

  it('모든 코드·.part 유무·쿠키·진단·단계·생방송에서 각 동작이 그 행의 단추(기본 또는 [⋯])다', () => {
    expect(rowMisses(realActions, jobButtons)).toEqual([]);
  });
  it('시험이 시험된다: M8 전의 연결(행 단추에 openConfigFolder 없음, diskFull 행이 changeFolder를 고름)·v3 전의 notLoggedIn [로그인]이면 빠진 동작을 잡는다', () => {
    // M8 전 FROM_ERROR에는 openConfigFolder가 없어 행 단추가 되지 않았다(M8 리뷰 D3: 이 쌍둥이가 없으면 위 전수 시험이 무엇을 잡는지 보이지 않는다)
    const oldButtons: ButtonsOf = (...a) => {
      const b = jobButtons(...a);
      const gone = (x: string) => x !== 'openConfigFolder';
      return { primary: b.primary.filter(gone), exit: b.exit, menu: b.menu.filter(gone) };
    };
    // M8 전 place job의 diskFull(.part 없음)은 [저장 위치 바꾸기]를 골랐다. 검증 v3 전 notLoggedIn 행은 [치지직으로 로그인]을 골랐는데
    // 행이 로그인한 동안에만 보여 단추가 할 일이 없어 오류 표에서 뺐다(ux-1, 개정 30 ①): 되살리면 행 단추가 아니라 잡힌다
    const oldActions: ActionsOf = (e, ctx) =>
      e.code === 'diskFull' && !(ctx.partialBytes ?? 0)
        ? [...realActions(e, ctx), 'changeFolder']
        : e.code === 'notLoggedIn'
          ? ['login', ...realActions(e, ctx)]
          : realActions(e, ctx);
    const misses = new Set(rowMisses(oldActions, oldButtons));
    expect([...misses].sort()).toEqual(['diskFull changeFolder', 'notLoggedIn login', 'settings openConfigFolder']);
  });
  it('notLoggedIn 행은 [다시 시도]만(로그인한 동안에만 보이는 행, 검증 v3 ux-1), settings는 [설정 폴더 열기][다시 시도]가 기본 단추다(M8 리뷰 D1: 해결한 뒤 다시 받는 길)', () => {
    expect(jobButtons(job(1, { status: 'failed', error: err('notLoggedIn') }), null).primary).toEqual(['retry']);
    // 받은 부분이 있으면 이어서 다운로드다
    expect(jobButtons(job(1, { status: 'failed', error: err('notLoggedIn'), partialBytes: 1024 }), null).primary).toEqual(['resume']);
    expect(jobButtons(job(1, { status: 'failed', error: err('settings') }), null).primary).toEqual(['openConfigFolder', 'retry']);
    expect(jobActionLabel('openConfigFolder', 'windows')).toBe(t('common.openConfigFolder'));
    // diskFull(.part 없음): [다시 시도]만(저장 폴더 변경은 다시 시도가 새 폴더를 쓰지 않아 뺀다)
    expect(jobButtons(job(1, { status: 'failed', error: err('diskFull') }), null).primary).toEqual(['retry']);
  });
  it('막힌 작업(다른 채널)에서는 다시 받는 단추가 빠지고 해결 동작만 남는다', () => {
    expect(jobButtons(job(1, { status: 'failed', error: err('settings') }), null, false, 'otherChannel').primary).toEqual(['openConfigFolder']);
  });
});

describe('UI 개편 DC-55 T55.2: 실패 + 받은 부분', () => {
  it('.part가 있으면 받은 만큼 막대·퍼센트가 남고 톤은 실패(danger)다', () => {
    const p = prog({ bytes: 1_073_741_824, totalBytes: 4_294_967_296 });
    const j = job(1, { status: 'failed', error: err('network'), partialBytes: 1_073_741_824, progress: p });
    const bar = barView(j, p, 0);
    expect(bar).not.toBeNull();
    expect(bar!.value).toBe(25);
    expect(bar!.percent).toBe('25%');
    expect(bar!.state).toBe('failed');
  });
  it('.part가 없으면 막대가 없다', () => {
    const j = job(1, { status: 'failed', error: err('network'), partialBytes: null, progress: prog() });
    expect(barView(j, j.progress, 0)).toBeNull();
  });
});

describe('UI 개편 M8b(DC-55 (2) 재시작 경우): 진행률이 없는 멈춘 행은 셸의 받은 양·총량으로 막대를 남긴다', () => {
  const GiB = 1_073_741_824;
  it.each([
    ['failed', 'failed'],
    ['paused', 'paused'],
    ['interrupted', 'paused'],
  ] as const)('%s + progress 없음 + partialBytes/partialTotalBytes → 막대·퍼센트(%s)', (status, state) => {
    const j = job(1, { status, error: status === 'failed' ? err('network') : null, progress: null, partialBytes: GiB, partialTotalBytes: 4 * GiB });
    expect(stoppedFraction(j)).toBe(0.25);
    expect(displayPercent(j, null)).toBe(25);
    const bar = barView(j, null, 0);
    expect(bar).toMatchObject({ value: 25, percent: '25%', state });
    // 확정 막대라 valuetext가 없다(aria-valuenow = 화면 정수, DC-19 ⑤·DC-57 T57.3)
    expect(bar!.valueText).toBeNull();
  });
  it('총량을 모르거나 받은 것이 없으면 지금처럼 막대가 없다', () => {
    expect(barView(job(1, { status: 'paused', partialBytes: GiB, partialTotalBytes: null }), null)).toBeNull();
    expect(barView(job(1, { status: 'interrupted', partialBytes: null, partialTotalBytes: GiB }), null)).toBeNull();
    expect(barView(job(1, { status: 'failed', error: err('network'), partialBytes: 0, partialTotalBytes: GiB }), null)).toBeNull();
  });
  it('생방송·다운로드 중·대기·완료는 이 값을 쓰지 않는다', () => {
    expect(barView(job(1, { status: 'interrupted', kind: 'live', playbackKind: 'live', partialBytes: GiB, partialTotalBytes: 4 * GiB }), null)).toBeNull();
    expect(stoppedFraction(job(1, { status: 'running', partialBytes: GiB, partialTotalBytes: 4 * GiB }))).toBeNull();
    expect(barView(job(1, { status: 'queued', partialBytes: GiB, partialTotalBytes: 4 * GiB }), null)).toBeNull();
    expect(barView(job(1, { status: 'completed', partialBytes: GiB, partialTotalBytes: 4 * GiB }), null)).toBeNull();
  });
  it('진행률이 있으면(같은 세션) 진행률이 먼저다', () => {
    const p = prog({ bytes: 3 * GiB, totalBytes: 4 * GiB });
    const j = job(1, { status: 'paused', progress: p, partialBytes: GiB, partialTotalBytes: 4 * GiB });
    expect(barView(j, p)?.value).toBe(75);
  });
  it('받은 양이 총량 이상이어도 99%에서 멈춘다(P-6)', () => {
    expect(barView(job(1, { status: 'paused', partialBytes: 5 * GiB, partialTotalBytes: 4 * GiB }), null)?.percent).toBe('99%');
  });
});

describe('UI 개편 DC-55 (4): 파일 없는 완료 행의 처음부터 다시 받는 길', () => {
  it('파일 없음이면 [⋯]에 [처음부터 다시 다운로드], 생방송·파일 있음은 없다', () => {
    expect(jobButtons(job(1, { status: 'completed', missing: true }), null).menu).toContain('restartFresh');
    expect(jobButtons(job(1, { status: 'completed', missing: false }), null).menu).not.toContain('restartFresh');
    expect(
      jobButtons(job(1, { status: 'completed', missing: true, kind: 'live', playbackKind: 'live' }), null).menu,
    ).not.toContain('restartFresh');
  });
});

// ───────────────────────── UI 개편 M17(DC-19·DC-52·DC-53·DC-56) ─────────────────────────

describe('UI 개편 DC-19 ⑥ T19.2: 남은 양 다시 맞춤(감소 0·값 모름으로 돌아감 0)', () => {
  const G = 1_000_000_000;
  /** 코어 이벤트 열을 표시 값 열로(jobs.apply의 withPercent와 같은 셈: core·remaining → nextShown) */
  function run(steps: { bytes: number; total: number }[]) {
    let shown: number | undefined;
    let calib: Calib | undefined;
    const out: { shown: number | undefined; calibrating: boolean }[] = [];
    for (const s of steps) {
      const j = job(1, { status: 'running', progress: prog({ bytes: s.bytes, totalBytes: s.total }) });
      const next = nextShown(shown, calib, displayPercent(j, j.progress), remainingAmount(j, j.progress));
      shown = next.shown;
      calib = next.calib;
      out.push({ shown, calibrating: !!calib });
    }
    return out;
  }
  const nonDecreasing = (xs: (number | undefined)[]) => xs.every((v, i) => i === 0 || (v ?? 0) >= (xs[i - 1] ?? 0));

  it('[2.47G/4.3G 고정 → 4.3G → 6.0G 재추정]: 감소 0, 99 도달', () => {
    const steps = [
      { bytes: 2.47 * G, total: 4.3 * G },
      { bytes: 2.47 * G, total: 6.0 * G },
      { bytes: 4.3 * G, total: 6.0 * G },
      { bytes: 6.0 * G, total: 6.0 * G },
    ];
    const r = run(steps);
    expect(r[0]).toEqual({ shown: 57, calibrating: false });
    expect(r[1]).toEqual({ shown: 57, calibrating: true });
    expect(nonDecreasing(r.map((x) => x.shown))).toBe(true);
    expect(r.at(-1)!.shown).toBe(99);
  });

  it('[4.3G → 6.0G → 7.5G 두 번 재추정]: R > R₀이면 그 순간 값으로 다시 고정, 감소 0·99 도달', () => {
    const steps = [
      { bytes: 2.47 * G, total: 4.3 * G },
      { bytes: 2.47 * G, total: 6.0 * G },
      { bytes: 3.5 * G, total: 6.0 * G },
      { bytes: 3.5 * G, total: 7.5 * G },
      { bytes: 5.5 * G, total: 7.5 * G },
      { bytes: 7.5 * G, total: 7.5 * G },
    ];
    const r = run(steps);
    expect(nonDecreasing(r.map((x) => x.shown))).toBe(true);
    expect(r[3].calibrating).toBe(true);
    expect(r.at(-1)!.shown).toBe(99);
  });

  it('[6.0G → 4.3G 줄어듦]: 코어 값이 화면 값 이상으로 돌아오면 보정을 끄고 코어 값', () => {
    const r = run([
      { bytes: 2.47 * G, total: 4.3 * G },
      { bytes: 2.47 * G, total: 6.0 * G },
      { bytes: 2.6 * G, total: 4.3 * G },
    ]);
    expect(nonDecreasing(r.map((x) => x.shown))).toBe(true);
    expect(r[2]).toEqual({ shown: 60, calibrating: false });
  });

  it('보정 중 크기 글은 받은 양 한 값(총량 없는 줄 키, "/" 0)', () => {
    const j = job(1, { status: 'running', progress: prog({ bytes: 2.47 * G, totalBytes: 6.0 * G }) });
    const calibrating = statusLine(statusParts(j, j.progress, { ...CTX, calibrating: true }));
    // '받은 양 / 전체'의 ' / '가 없다(속도 단위 MB/s의 '/'는 별개)
    expect(calibrating).not.toContain(' / ');
    expect(calibrating.split(' · ')).toHaveLength(4);
    const plain = statusLine(statusParts(j, j.progress, CTX));
    expect(plain).toContain(' / ');
  });

  it('새 실행(대기로 다시 줄 섬)은 바닥·보정을 지운다', () => {
    let s = fromSnapshot([job(1, { status: 'running', progress: prog({ bytes: 2.47 * G, totalBytes: 4.3 * G }) })]);
    s = applyEvent(s, { type: 'progress', id: 1, progress: prog({ bytes: 2.47 * G, totalBytes: 6.0 * G }) });
    expect(s.calib.has(1)).toBe(true);
    expect(s.percent.get(1)).toBe(57);
    s = applyEvent(s, { type: 'status', job: job(1, { status: 'queued' }) });
    expect(s.calib.has(1)).toBe(false);
    expect(s.percent.has(1)).toBe(false);
  });

  // M17 리뷰 D2: 셸 requeue(restart = false)는 받은 부분을 남긴 채 대기로 줄 세운다. 바닥이 지워지면 준비 중 막대가 값 모름 무늬로 돌아간다
  it('이어서 다운로드(받은 부분 있는 대기)는 바닥·보정을 남기고, 준비 중 막대는 바닥값 확정이다(① 한 방향)', () => {
    const paused = job(1, { status: 'paused', progress: null, partialBytes: 3, partialTotalBytes: 4 });
    let s = fromSnapshot([paused]);
    expect(s.percent.get(1)).toBe(75);
    // [이어서 다운로드] → 대기(받은 부분 그대로) → 시작(준비 중)
    s = applyEvent(s, { type: 'status', job: { ...paused, status: 'queued' } });
    expect(s.percent.get(1)).toBe(75);
    const running = job(1, { status: 'running', progress: prog({ phase: 'resolving', bytes: 0, totalBytes: null }) });
    s = applyEvent(s, { type: 'status', job: running });
    const bar = barView(running, s.progress.get(1), s.percent.get(1));
    expect(bar?.value).toBe(75);
    expect(bar?.percent).toBe('75%');
    expect(bar?.valueText).toBeNull();
  });

  it('보정 중 이어서 다운로드도 보정 상태를 남긴다', () => {
    let s = fromSnapshot([job(1, { status: 'running', progress: prog({ bytes: 2.47 * G, totalBytes: 4.3 * G }) })]);
    s = applyEvent(s, { type: 'progress', id: 1, progress: prog({ bytes: 2.47 * G, totalBytes: 6.0 * G }) });
    const calib = s.calib.get(1);
    expect(calib).toBeDefined();
    s = applyEvent(s, { type: 'status', job: job(1, { status: 'queued', partialBytes: 2.47 * G }) });
    expect(s.calib.get(1)).toBe(calib);
    expect(s.percent.get(1)).toBe(57);
  });

  it('처음부터 다시 다운로드(받은 부분 0으로 대기)는 이어서 다운로드 뒤에도 바닥을 지운다', () => {
    let s = fromSnapshot([job(1, { status: 'paused', progress: null, partialBytes: 3, partialTotalBytes: 4 })]);
    s = applyEvent(s, { type: 'status', job: job(1, { status: 'queued', partialBytes: 0 }) });
    expect(s.percent.has(1)).toBe(false);
    const running = job(1, { status: 'running', progress: prog({ phase: 'resolving', bytes: 0, totalBytes: null }) });
    s = applyEvent(s, { type: 'status', job: running });
    expect(barView(running, s.progress.get(1), s.percent.get(1) ?? 0)?.value).toBeNull();
  });
});

describe('UI 개편 DC-19 ⑦ T19.3: 녹화 행 놓친 조각 풀이(본문 줄)', () => {
  const live = (over: Partial<ProgressDto> = {}) => {
    const p = liveProg(over);
    return [job(1, { kind: 'live', playbackKind: 'live', status: 'running', progress: p }), p] as const;
  };
  it('놓친 조각 ≥ 1일 때만 풀이 한 줄, 0이면 없음', () => {
    const [a, pa] = live({ liveGaps: 2 });
    expect(bodyLine(a, pa)).toBe(t('job.live.gaps.help'));
    const [b, pb] = live({ liveGaps: 0 });
    expect(bodyLine(b, pb)).toBeNull();
  });
  it('우선순위: 연결 대기 다음, 회복 직후 앞', () => {
    const [w, pw] = live({ liveGaps: 2, phase: 'waitingNetwork' });
    expect(bodyLine(w, pw)).toBe(t('job.live.waitingNetwork.body'));
    const [r, pr] = live({ liveGaps: 2 });
    expect(bodyLine(r, pr, { recovered: true })).toBe(t('job.live.gaps.help'));
    const [r0, pr0] = live({ liveGaps: 0 });
    expect(bodyLine(r0, pr0, { recovered: true })).toBe(t('job.live.recovered.body'));
  });
  // M20 리뷰 D2: 녹화 행의 연결 대기 상태 줄·본문·회복 줄에 '다운로드'가 없다(DC-26 ②, 문구표 §0 '녹화 행은 녹화됨')
  it('연결 대기·회복 줄은 녹화 갈래, VOD 행은 그대로', () => {
    const [w, pw] = live({ phase: 'waitingNetwork', bytes: 3_390_000_000 });
    const st = statusParts(w, pw, { now: 42_000, waitingSince: 0 });
    expect(st).toEqual([t('job.live.status.waitingNetwork', { elapsed: formatElapsed(42), received: formatFileSize(3_390_000_000, 1000) })]);
    const lines = [...st, bodyLine(w, pw), bodyLine(...live(), { recovered: true })];
    for (const l of lines) {
      expect(l).toContain('녹화');
      expect(l).not.toContain('다운로드');
    }
    const vp = prog({ phase: 'waitingNetwork' });
    const vod = job(2, { status: 'running', progress: vp });
    expect(statusParts(vod, vp, { now: 42_000, waitingSince: 0 })[0]).toContain('다운로드됨');
    expect(bodyLine(vod, vp)).toBe(t('job.waitingNetwork.body'));
    expect(bodyLine(vod, prog(), { recovered: true })).toBe(t('job.recovered.body'));
  });
});

describe('UI 개편 DC-52 T52.1·T52.2: 동작 줄 정적 표 전수', () => {
  const STATUSES: JobStatus[] = ['queued', 'running', 'pausing', 'paused', 'interrupted', 'failed', 'completed', 'skipped'];
  const PHASES = [null, 'resolving', 'downloading', 'waitingNetwork', 'reresolving', 'finalizing'] as const;
  function* cases() {
    for (const status of STATUSES)
      for (const live of [false, true])
        for (const partialBytes of [null, 1024])
          for (const phase of status === 'running' ? PHASES : [null])
            for (const block of [null, 'otherChannel'] as const)
              for (const code of status === 'failed' ? ERROR_CODES : [null])
                for (const restarted of status === 'completed' && live ? [false, true] : [false])
                  for (const missing of status === 'completed' ? [false, true] : [false])
                    for (const truncated of [false, true]) {
                      const p = phase ? (live ? liveProg({ phase }) : prog({ phase })) : null;
                      const j = job(1, {
                        status,
                        partialBytes,
                        progress: p,
                        error: code ? err(code) : null,
                        missing,
                        liveEnd: restarted ? { reason: 'restarted', gaps: 0 } : null,
                        ...(live ? { kind: 'live', playbackKind: 'live' } : {}),
                      });
                      yield { name: `${status}/${live ? 'live' : 'vod'}/${partialBytes ?? 0}/${phase}/${block}/${code}/${restarted}/${missing}/${truncated}`, j, p, block, truncated, status, live, partialBytes };
                    }
  }

  it('글자 단추 ≤ 3 + 나가기 ≤ 1, remove는 나가기 자리만, 실패 행 [목록에서 지우기] 단추 1·메뉴 0, 순서·메뉴 순서·톤', () => {
    let n = 0;
    for (const c of cases()) {
      n++;
      const b = jobButtons(c.j, c.p, false, c.block, false, undefined, c.truncated);
      expect(b.primary.length, c.name).toBeLessThanOrEqual(3);
      expect(b.primary, c.name).not.toContain('remove');
      expect(b.primary, c.name).not.toContain('cancel');
      if (c.status === 'failed') {
        expect(b.exit, c.name).toBe('remove');
        expect(b.menu, c.name).not.toContain('remove');
      }
      // 조건 동작 [다시 녹화](완료 행)는 맨 왼쪽(④)
      if (c.status === 'completed' && b.primary.includes('recordAgain')) expect(b.primary[0], c.name).toBe('recordAgain');
      // 생방송 다운로드 중: [녹화 마치기]는 ⋯ 밖, [취소]와 같은 줄·앞(R69-2)
      if (b.primary.includes('stop')) expect(b.exit, c.name).toBe('cancel');
      // 메뉴: 보기 → 복사 → 지우는 동작(⑤), 행 단추와 겹침 0
      const rank = (a: string) => (['showTitle', 'showDetail'].includes(a) ? 0 : ['copyUrl', 'copyReport'].includes(a) ? 1 : 2);
      expect(b.menu.map(rank), c.name).toEqual([...b.menu.map(rank)].sort());
      expect(b.menu.filter((a) => MENU_DESTRUCTIVE.includes(a)).every((a, i, all) => b.menu.indexOf(a) === b.menu.length - all.length + i), c.name).toBe(true);
      for (const a of b.menu) expect(b.primary, c.name).not.toContain(a);
      // 제목 전체 보기는 잘렸을 때만(DC-56 R56-2, T56.1)
      expect(b.menu.includes('showTitle'), c.name).toBe(c.truncated);
    }
    expect(n).toBeGreaterThan(500);
  });

  it('동작 줄 갈래(T52.5): 앞 묶음은 조건 동작(완료 녹화 [다시 녹화])뿐, 고정 동작은 순서째 끝 묶음, 이어 붙이면 primary', () => {
    for (const c of cases()) {
      const b = jobButtons(c.j, c.p, false, c.block, false, undefined, c.truncated);
      const g = actionGroups(c.j, b);
      expect([...g.lead, ...g.fixed], c.name).toEqual(b.primary);
      expect(g.lead, c.name).toEqual(c.status === 'completed' && b.primary.includes('recordAgain') ? ['recordAgain'] : []);
    }
    // 같은 상태의 고정 동작 목록은 조건 동작 유무와 상관없이 같다(완료 녹화: [열기][폴더에서 보기])
    const restarted = job(1, { status: 'completed', kind: 'live', playbackKind: 'live', liveEnd: { reason: 'restarted', gaps: 0 } });
    const ended = job(2, { status: 'completed', kind: 'live', playbackKind: 'live', liveEnd: { reason: 'ended', gaps: 0 } });
    expect(actionGroups(restarted, jobButtons(restarted, null))).toEqual({ lead: ['recordAgain'], fixed: ['openFile', 'openFolder'] });
    expect(actionGroups(ended, jobButtons(ended, null)).fixed).toEqual(['openFile', 'openFolder']);
    // 실패 행은 오류 표가 고른 동작 전부가 고정 동작이다: [이어서 다운로드][폴더에서 보기]가 갈라지지 않는다
    const locked = job(3, { status: 'failed', error: err('fileLocked') });
    const g = actionGroups(locked, jobButtons(locked, null));
    expect(g.lead).toEqual([]);
    expect(g.fixed).toEqual(jobButtons(locked, null).primary);
    // 일시정지된 생방송(영상 조각 없음)의 [다시 녹화]는 그 상태의 고정 동작이다
    const pausedLive = job(4, { status: 'paused', kind: 'live', playbackKind: 'live' });
    expect(actionGroups(pausedLive, jobButtons(pausedLive, null))).toEqual({ lead: [], fixed: ['recordAgain'] });
  });

  it('톤 표(⑦): [처음부터 다시 다운로드]만 danger, 나머지 neutral', () => {
    const all: JobAction[] = ['pause', 'stop', 'resume', 'retry', 'restartFresh', 'cancel', 'openFile', 'openFolder', 'remove', 'copyUrl', 'copyReport', 'reresolve', 'recordAgain', 'overwrite', 'showTitle', 'showDetail', 'openConfigFolder'];
    expect(all.filter((a) => jobActionTone(a) === 'danger')).toEqual(['restartFresh']);
    expect(MENU_DESTRUCTIVE).toEqual(['restartFresh', 'remove']);
  });

  it('Delete는 나가기 동작(실패 행은 [목록에서 지우기]와 같다, ⑧)', () => {
    const f = job(1, { status: 'failed', error: err('network') });
    expect(deleteAction(f, jobButtons(f, null))).toBe('remove');
  });
});

describe('UI 개편 DC-53 T53.1~T53.3: 그룹·대기 순서·접힘', () => {
  it('T53.1 같은 jobs에 순서 배열만 바꾸면 대기 순서만 바뀐다, 0번째 행이 곧 시작, 다른 그룹은 최신 위', () => {
    const list = [
      job(1, { createdAt: 10 }),
      job(2, { createdAt: 30 }),
      job(3, { createdAt: 20 }),
      job(4, { status: 'completed', createdAt: 5 }),
      job(5, { status: 'completed', createdAt: 50 }),
    ];
    const a = groupJobs(list, [2, 1, 3]);
    const b = groupJobs(list, [3, 2, 1]);
    const q = (g: ReturnType<typeof groupJobs>) => g.find((x) => x.id === 'queued')!.jobs.map((j) => j.id);
    expect(q(a)).toEqual([2, 1, 3]);
    expect(q(b)).toEqual([3, 2, 1]);
    expect(a.find((x) => x.id === 'finished')!.jobs.map((j) => j.id)).toEqual([5, 4]);
    expect(b.find((x) => x.id === 'finished')).toEqual(a.find((x) => x.id === 'finished'));
    // 보이는 순서와 행이 말하는 순번이 같다
    const order = [3, 2, 1];
    q(b).forEach((id, i) => {
      expect(statusParts(list.find((j) => j.id === id)!, null, { ahead: queueAhead(order, id) })).toEqual([i === 0 ? t('job.queuedNext') : t('job.queued', { n: String(i) })]);
    });
  });

  it('T53.2 그룹 넷과 순서 불변, failed는 받다 만, 빈 그룹 0', () => {
    const list = [job(1, { status: 'failed' }), job(2, { status: 'completed' })];
    const g = groupJobs(list);
    expect(g.map((x) => x.id)).toEqual(['stopped', 'finished']);
    expect(groupJobs([]).length).toBe(0);
  });

  it.each([
    [10, false, 0],
    [11, true, 6],
    [12, true, 7],
  ])('T53.3 완료 %i개: 접을 수 있음 %s, 숨은 개수 %i(열리면 0)', (n, foldable, hidden) => {
    const list = Array.from({ length: n }, (_, i) => job(i + 1, { status: 'completed', createdAt: i }));
    const g = groupJobs(list)[0];
    expect(g.foldable).toBe(foldable);
    expect(hiddenCount(g, false)).toBe(hidden);
    expect(hiddenCount(g, true)).toBe(0);
    expect(n >= COMPLETED_FOLD_AT).toBe(foldable);
  });
});

// UI 개편 DC-68 (1) R68-1(T68.4): D2·D8 본문의 받은 양 = 그 순간 목록 행 상태 줄의 받은 양(같은 함수의 같은 글자)
describe('대화상자 받은 양 글자 = 행 글자(DC-68 R68-1)', () => {
  const G = 1024 ** 3;
  const row = (j: JobDto, p: ProgressDto | null, base: 1000 | 1024, calibrating = false) =>
    statusParts(j, p, { base, now: 0, runStartedAt: null, calibrating }).join(' · ');
  const cases: { name: string; job: JobDto; p: ProgressDto | null; calibrating?: boolean; rowAs?: JobDto }[] = [
    { name: 'running VOD 총량 앎', job: job(1, { status: 'running' }), p: prog({ bytes: 2_652_143_616, totalBytes: 4 * G }) },
    { name: 'running VOD 총량 모름', job: job(1, { status: 'running' }), p: prog({ bytes: 1010 * 1024 ** 2, totalBytes: null }) },
    { name: 'running VOD 남은 양 다시 맞춤', job: job(1, { status: 'running' }), p: prog({ bytes: 2_652_143_616, totalBytes: 40 * G }), calibrating: true },
    { name: 'running HLS', job: job(1, { status: 'running', playbackKind: 'liveRewindHls' }), p: hlsProg({ bytes: 1_288_490_189 }) },
    { name: 'running live', job: job(1, { status: 'running', kind: 'live', playbackKind: 'live' }), p: liveProg({ bytes: 1023 * 1024 }) },
    { name: 'waitingNetwork', job: job(1, { status: 'running' }), p: prog({ phase: 'waitingNetwork', bytes: 2_469_606_195 }) },
    { name: 'paused', job: job(1, { status: 'paused', partialBytes: 2_469_606_195 }), p: prog() },
    { name: 'interrupted', job: job(1, { status: 'interrupted', partialBytes: 1000 }), p: null },
    // 멈추는 중은 행에 크기가 없다: 직전 running 표기와 같은 함수
    { name: 'pausing', job: job(1, { status: 'pausing', partialBytes: 1 }), p: prog({ bytes: 2_652_143_616, totalBytes: 4 * G }), rowAs: job(1, { status: 'running' }) },
  ];
  for (const base of [1000, 1024] as const)
    for (const c of cases)
      it(`${c.name} × ${base} 진법`, () => {
        const text = receivedSizeText(c.job, c.p, base, c.calibrating);
        // 부분 문자열이 아니라 한 조각으로 같아야 한다('2.4GB'가 '12.4GB' 안에서 맞지 않게, M18 리뷰 D7)
        const esc = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        expect(row(c.rowAs ?? c.job, c.p, base, c.calibrating)).toMatch(new RegExp(`(?:^|[\\s/·])${esc}(?:$|[\\s/·])`));
      });

  // 실패 행에서 받은 양이 보이는 곳은 멈춘 지 30일 본문 줄(bodyLine)이다: 그 줄 글자를 대화상자 함수로 다시 만들어 통째로 같아야 한다.
  // 12.x 값으로 2.x 부분 문자열 우연 맞음도 막는다(M18 리뷰 D7)
  it('실패 행(받은 양이 보이는 멈춘 지 30일 본문 줄) × 진법 둘: 행 글자 = 대화상자 글자', () => {
    const NOW = 2_000_000_000_000;
    for (const base of [1000, 1024] as const)
      for (const bytes of [2_652_143_616, 12_652_143_616, 1023 * 1024]) {
        const j = job(1, { status: 'failed', partialBytes: bytes, error: err('network'), stoppedAt: NOW / 1000 - 40 * 86400 });
        const line = bodyLine(j, null, { now: NOW, base });
        expect(line).toBe(t('job.stale.body', { days: 40, size: receivedSizeText(j, null, base) }));
      }
  });

  it('DF-72: 다운로드 중 VOD의 본문은 행과 같은 2.4GB(대화상자만 2.47GB가 아니다)', () => {
    const j = job(1, { status: 'running' });
    const p = prog({ bytes: 2_652_143_616, totalBytes: 4 * G });
    expect(receivedSizeText(j, p, 1000)).toBe('2.7GB');
    expect(receivedSizeText(j, p, 1024)).toBe('2.4GB');
    expect(row(j, p, 1024)).toContain('2.4GB / 4.0GB');
  });
});

// f7 F7-M3 작업 행 상태(features.md F7 (1) 작업 행 상태 표, DC-F7.1·F7.4·F7.7)
describe('예약 행(C-f7-8·9·11)', () => {
  // 2026-12-19 21:00 KST 예약, 지금은 그날 14:20 KST(합성)
  const AT = Date.UTC(2026, 11, 19, 12, 0) / 1000;
  const NOW = Date.UTC(2026, 11, 19, 5, 20);
  const scheduled = job(7, { status: 'queued', scheduledAt: AT });

  it('queued + 예약은 상태 줄이 `예약됨 · {time}`(D49)이고 대기 순번 조각이 없다', () => {
    expect(statusParts(scheduled, null, { ahead: 3, now: NOW, offsetMin: 540 })).toEqual([t('job.scheduled', { time: '12월 19일 오후 9:00' })]);
    expect(statusLine(statusParts(scheduled, null, { now: NOW, offsetMin: 540 }))).toBe('예약됨 · 12월 19일 오후 9:00');
  });

  it('행 이름의 상태 낱말도 예약 조각이다(대기 중이라고 하지 않는다)', () => {
    expect(statusWord(scheduled, null)).toMatch(/^예약됨 · /);
    expect(statusWord(job(8, { status: 'queued' }), null)).toBe(t('job.status.queued'));
  });

  it('[지금 다운로드]가 고정 동작이고 나가기는 [취소], Enter 기본 동작이다', () => {
    const b = jobButtons(scheduled, null);
    expect(b.primary).toEqual(['startNow']);
    expect(b.exit).toBe('cancel');
    expect(b.menu).not.toContain('startNow');
    expect(jobActionLabel('startNow', 'windows')).toBe(t('action.startNow'));
    expect(jobActionTone('startNow')).toBe('neutral');
    expect(enterAction(scheduled, b)).toBe('startNow');
    // 예약 없는 대기는 지금처럼 [취소]뿐이다
    expect(jobButtons(job(8, { status: 'queued' }), null).primary).toEqual([]);
  });

  it('놓친 예약(paused + 예약 유지)은 본문 한 문장 C-f7-11이고 [이어서 다운로드]다', () => {
    const missed = job(9, { status: 'paused', scheduledAt: AT, partialBytes: null });
    expect(bodyKey(missed)).toBe('job.scheduleMissed.body');
    expect(bodyLine(missed, null)).toBe(t('job.scheduleMissed.body'));
    expect(jobButtons(missed, null).primary).toEqual(['resume']);
    // 사용자가 멈춘 작업(예약 없음)에는 그 문장이 없다
    expect(bodyKey(job(10, { status: 'paused', scheduledAt: null }))).toBeNull();
  });

  it('앞에 선 수는 아직 시각이 오지 않은 예약 대기를 세지 않는다(매니저가 건너뛴다)', () => {
    const map = new Map<number, JobDto>([
      [1, job(1, { status: 'queued', scheduledAt: AT })],
      [2, job(2, { status: 'queued' })],
      [3, job(3, { status: 'queued', scheduledAt: AT })],
      [4, job(4, { status: 'queued' })],
    ]);
    const order = [1, 2, 3, 4];
    expect(queueAhead(order, 2, map)).toBe(0);
    expect(queueAhead(order, 4, map)).toBe(1);
    // 지도 없이 부르면 지금처럼 자리 수다
    expect(queueAhead(order, 4)).toBe(3);
  });
});
