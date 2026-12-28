// 진단 본문(`kind: about`, DC-F3.1·F3.4·F3.7·F3.10): 허용 목록·R2 분류 표·R4·R14~R16·누출 표지.
// AC-F3-01(누출 표지)·AC-F3-02(R2 음성)·AC-F3-03(골든·정규식·줄 수 고정).
import { describe, expect, it } from 'vitest';
import type { AppInfo, JobDto, JobStatus, SettingsDto } from './bindings';
import { PROBE_KEYS, probeMissing } from './probe';
import {
  CRASH_LINE_COUNT,
  CRASH_LOCATION_RE,
  SETTINGS_REPORT_CLASS,
  buildAboutReport,
  buildErrorReport,
  stampReportTime,
  type AboutReportInput,
  type SettingsReportTable,
} from './report';

const now = new Date('2026-10-05T00:00:00Z');

const info: AppInfo = {
  version: '0.1.0',
  coreVersion: '0.2.0',
  configDir: 'C:\\Users\\someone\\AppData\\Roaming\\x',
  dataDir: 'C:\\Users\\someone\\AppData\\Local\\x',
  logDir: 'C:\\Users\\someone\\AppData\\Local\\x\\logs',
  defaultDownloadFolder: 'C:\\Users\\someone\\Videos',
  features: { auth: true, crashReport: true },
  legacyCandidate: null,
  crashReportAuto: false,
  crashNotice: null,
  autoResumeSettling: false,
  platform: 'windows',
  osVersion: '10.0.26100',
  arch: 'x86_64',
  webviewVersion: '131.0.2903.70',
  textScale: 'large',
  theme: 'system',
};

const settings: SettingsDto = {
  downloadFolder: 'D:\\Videos',
  effectiveDownloadFolder: 'D:\\Videos',
  useNaverCookies: true,
  naverCookiesSaved: true,
  lastQualityLabel: '1080p',
  lastUrl: 'https://example.invalid/video/1',
  recentVods: [],
  segmentConcurrency: 4,
  maxParallelDownloads: 2,
  autoResumeInterrupted: false,
  importedFrom: null,
  textScale: 'large',
  theme: 'system',
  keepAwake: true,
  embedMetadata: true,
  saveChat: false,
  chatSubtitle: 'ass',
  fileNameTemplate: null,
  totalRateLimit: null,
  jobRateLimit: 1048576,
  notifyCompleted: true,
  notifyProblems: false,
  askDownloadFolder: true,
  lastAskFolder: 'D:\\Picked',
  // 시각은 다른 값과 겹치지 않는 수로 둔다(본문에 나오지 않는지 본다, DC-F7.14)
  rateWindow: { enabled: true, start: 1381, end: 361, totalRateLimit: 2097152 },
  guide: 'done',
  guideTipSeen: true,
};

const st = (...s: JobStatus[]) => s.map((status) => ({ status }));

const full: AboutReportInput = {
  info,
  settings,
  update: { check: 'available', available: { version: '0.2.0', current: '0.1.0', notes: null, pubDate: null } },
  engineMissing: [],
  keepAwakeHeld: true,
  jobs: st('running', 'queued', 'queued', 'completed', 'failed'),
  crash: null,
};

/** 스토어가 하나도 차지 않은 상태(앱 정보 없음·설정 못 읽음·탐지 전·작업 목록 전) */
const empty: AboutReportInput = {
  info: null,
  settings: null,
  update: { check: 'idle', available: null },
  engineMissing: null,
  keepAwakeHeld: false,
  jobs: null,
  crash: null,
};

/** 크래시 기록이 없을 때의 골든(M-9 "기록 없음" 쪽). "있음" 골든은 아래 `GOLDEN_CRASH` */
const GOLDEN = [
  'kind: about',
  'app: 0.1.0 (core 0.2.0)',
  'os: windows 10.0.26100 (x86_64)',
  'webview: 131.0.2903.70',
  'update: available 0.2.0',
  'engine: ok',
  'keepAwake: on, acquired yes',
  'jobs: queued 2, running 1, completed 1, failed 1',
  'settings:',
  '  downloadFolder: custom',
  '  segmentConcurrency: 4',
  '  maxParallelDownloads: 2',
  '  autoResumeInterrupted: off',
  '  textScale: large',
  '  theme: system',
  '  keepAwake: on',
  '  embedMetadata: on',
  '  saveChat: off',
  '  chatSubtitle: ass',
  '  fileNameTemplate: default',
  '  totalRateLimit: none',
  '  jobRateLimit: 1048576',
  '  notifyCompleted: on',
  '  notifyProblems: off',
  '  askDownloadFolder: on',
  '  rateWindow: on, totalRateLimit 2097152',
  '  guide: done',
  '  guideTipSeen: on',
  'time: 2026-10-05T00:00:00.000Z',
];

/** R14: 키 줄 · `settings:` 머리 줄 · 들여쓴 키 줄 세 꼴 */
const R14 = [/^[a-zA-Z][a-zA-Z0-9]*: .+$/, /^settings:$/, /^ {2}[a-zA-Z][a-zA-Z0-9]*: .+$/];
/** R4: 경로·주소·메일 글자 */
const R4 = /[/\\@]|:\/\//;
/** R15: 한글(완성형·자모) */
const R15 = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;

function checkShape(text: string) {
  for (const line of text.split('\n')) {
    expect(R14.some((re) => re.test(line)), line).toBe(true);
    expect(R4.test(line), line).toBe(false);
    expect(R15.test(line), line).toBe(false);
  }
}

describe('진단 본문 골든(AC-F3-03)', () => {
  it('허용 목록 줄만 정해진 순서로', () => {
    expect(buildAboutReport(full, now).split('\n')).toEqual(GOLDEN);
  });

  it('모든 줄이 R14 세 꼴이고 R4·R15를 지킨다', () => {
    checkShape(buildAboutReport(full, now));
    checkShape(buildAboutReport(empty, now));
  });

  it('값을 모르면 unknown이고 줄 수는 골든과 같다(R16, AppInfo=null·스토어 비어 있음)', () => {
    const lines = buildAboutReport(empty, now).split('\n');
    expect(lines).toHaveLength(GOLDEN.length);
    expect(lines.slice(1, 8)).toEqual([
      'app: unknown',
      'os: unknown',
      'webview: unknown',
      'update: idle',
      'engine: unknown',
      'keepAwake: unknown, acquired no',
      'jobs: unknown',
    ]);
    // 설정 줄은 키 이름이 그대로 남고 값만 unknown
    expect(lines.slice(9, -1).map((l) => l.slice(l.indexOf(': ') + 2))).toEqual(Array(GOLDEN.length - 10).fill('unknown'));
    expect(lines.slice(9, -1).map((l) => l.slice(0, l.indexOf(':')))).toEqual(GOLDEN.slice(9, -1).map((l) => l.slice(0, l.indexOf(':'))));
  });

  it('작업 수와 값이 달라도 줄 수는 같다(작업은 0인 상태를 뺀 한 줄, R5)', () => {
    const counts = [
      st(),
      st('completed'),
      st('queued', 'running', 'pausing', 'paused', 'interrupted', 'completed', 'skipped', 'failed'),
    ].map((jobs) => buildAboutReport({ ...full, jobs }, now).split('\n'));
    expect(counts.map((l) => l.length)).toEqual([GOLDEN.length, GOLDEN.length, GOLDEN.length]);
    expect(counts.map((l) => l[7])).toEqual([
      'jobs: none',
      'jobs: completed 1',
      'jobs: queued 1, running 1, pausing 1, paused 1, interrupted 1, completed 1, skipped 1, failed 1',
    ]);
  });

  it('업데이트 상태는 상태 이름, 찾은 버전이 있을 때만 번호를 붙인다', () => {
    const line = (update: AboutReportInput['update']) => buildAboutReport({ ...full, update }, now).split('\n')[4];
    expect(line({ check: 'upToDate', available: null })).toBe('update: upToDate');
    expect(line({ check: 'available', available: null })).toBe('update: available');
    expect(line({ check: 'untrusted', available: null })).toBe('update: untrusted');
  });

  it('자동 확인이 찾은 버전은 설정의 확인을 누르지 않았어도(idle) 번호까지 싣는다', () => {
    const line = (update: AboutReportInput['update']) => buildAboutReport({ ...full, update }, now).split('\n')[4];
    const found = { version: '0.2.0', current: '0.1.0', notes: null, pubDate: null };
    expect(line({ check: 'idle', available: found })).toBe('update: available 0.2.0');
    expect(line({ check: 'checking', available: found })).toBe('update: available 0.2.0');
    expect(line({ check: 'failed', available: found })).toBe('update: failed');
    expect(line({ check: 'idle', available: null })).toBe('update: idle');
  });

  it('모자란 웹뷰 기능은 프로브 키 이름으로, 모두 있으면 ok', () => {
    const stale = { colorMix: true, has: false, oklch: true, containerQuery: true, inert: false };
    const line = buildAboutReport({ ...full, engineMissing: probeMissing(stale) }, now).split('\n')[5];
    expect(line).toBe('engine: has, inert');
    expect(PROBE_KEYS).toEqual(['colorMix', 'has', 'oklch', 'containerQuery', 'inert']);
  });

  it('R4·R15를 어기는 값은 그 값만 unknown(OS·웹뷰 버전 포함), 오류 보고는 원문 그대로', () => {
    const odd: AppInfo = { ...info, osVersion: 'arch rolling/2026', webviewVersion: 'webkit@2.4' };
    const lines = buildAboutReport({ ...full, info: odd, settings: { ...settings, chatSubtitle: '자막' as never } }, now).split('\n');
    expect(lines[2]).toBe('os: unknown');
    expect(lines[3]).toBe('webview: unknown');
    expect(lines).toContain('  chatSubtitle: unknown');
    expect(lines).toHaveLength(GOLDEN.length);
    // 오류 보고에는 R4를 적용하지 않는다(DC-F3.4)
    expect(buildErrorReport({ code: 'internal', message: 'm', stage: null, resumable: false, payload: null }, odd, now)).toContain(
      'os: windows arch rolling/2026 (x86_64)',
    );
  });
});

// ── 누출 표지(AC-F3-01): 모든 문자열 필드 + 합성 채널 이름 + 세 OS 합성 경로 ──────────────────
const MARK = 'zqxleakmark';
const PATHS = [`C:\\Users\\${MARK}\\Videos`, `/Users/${MARK}/Movies`, `/home/${MARK}/Videos`];

function leakyJob(i: number, status: JobStatus): JobDto {
  return {
    id: i,
    url: `https://example.invalid/${MARK}/${i}`,
    title: `${MARK} title ${i}`,
    channelName: `${MARK} channel`,
    channelId: `${MARK}cid`,
    kind: 'video',
    playbackKind: 'progressive',
    qualityLabel: `${MARK}p`,
    audioOnly: false,
    output: `${PATHS[i % 3]}\\${MARK}.mp4`,
    status,
    progress: null,
    error: { code: 'internal', message: `${MARK} ${PATHS[i % 3]}`, stage: null, resumable: false, payload: null },
    partialBytes: null,
    partialTotalBytes: null,
    finalBytes: null,
    missing: false,
    createdAt: 0,
    finishedAt: null,
    stoppedAt: null,
    range: null,
    liveEnd: null,
    chat: null,
    // 예약 시각(f7): 진단에 싣지 않는다(DC-F7.14 deny). 본문에서 찾을 수 있게 다른 숫자와 겹치지 않는 값
    scheduledAt: SCHEDULE_MARK + i,
    content: { kind: 'clip', clipId: MARK },
    liveId: null,
    thumb: `thumb://localhost/${MARK}`,
    broadcastAt: MARK,
    recordingStartedAt: SCHEDULE_MARK + i,
  };
}

const SCHEDULE_MARK = 1_777_777_000;

describe('누출 표지(AC-F3-01, DC-F3.1·F3.7)', () => {
  it.each(PATHS)('경로·주소·제목·채널 이름 어느 것도 본문에 나오지 않는다(%s)', (path) => {
    const leakyInfo: AppInfo = {
      ...info,
      configDir: path,
      dataDir: path,
      logDir: path,
      defaultDownloadFolder: path,
      legacyCandidate: { dir: path, recentCount: 1, hasCookies: true, cookiesOff: false },
    };
    const leakySettings: SettingsDto = {
      ...settings,
      downloadFolder: path,
      effectiveDownloadFolder: path,
      lastQualityLabel: `${MARK}p`,
      lastUrl: `https://example.invalid/${MARK}`,
      recentVods: [{ url: `https://example.invalid/${MARK}`, title: `${MARK} vod`, kind: null, date: MARK }],
      importedFrom: path,
      fileNameTemplate: `{title}-${MARK}`,
      // 묻기 창에서 고른 폴더(f5 AC-F5-16)
      askDownloadFolder: true,
      lastAskFolder: path,
    };
    const text = buildAboutReport(
      {
        info: leakyInfo,
        settings: leakySettings,
        update: { check: 'available', available: { version: '0.2.0', current: '0.1.0', notes: `${MARK} notes`, pubDate: 1 } },
        engineMissing: [],
        keepAwakeHeld: false,
        jobs: [leakyJob(0, 'running'), leakyJob(1, 'failed'), leakyJob(2, 'completed')],
        crash: null,
      },
      now,
    );
    expect(text).not.toContain(MARK);
    // 예약 시각(scheduledAt)도 싣지 않는다(DC-F7.14, AC-F7-16 진단 몫)
    expect(text).not.toMatch(/1777777|scheduled/i);
    checkShape(text);
    // 경로 설정은 기본 여부만
    expect(text).toContain('  downloadFolder: custom');
    expect(text).toContain('  fileNameTemplate: custom');
  });

  it('시간대별 속도 제한은 켬 여부·시간대 안 값만, 시작·끝 시각은 싣지 않는다(DC-F7.14, AC-F7-16 진단 몫)', () => {
    const text = buildAboutReport(full, now);
    expect(text).not.toMatch(/1381|361|start|end:/);
    const off = buildAboutReport({ ...full, settings: { ...settings, rateWindow: { enabled: false, start: 1381, end: 361, totalRateLimit: null } } }, now);
    expect(off.split('\n')).toContain('  rateWindow: off, totalRateLimit none');
    expect(off).not.toMatch(/1381|361/);
  });

  it('쿠키 사용 스위치·저장 여부는 싣지 않는다(DC-F3.1 deny)', () => {
    const text = buildAboutReport(full, now);
    expect(text).not.toMatch(/useNaverCookies|naverCookiesSaved|Cookie/i);
  });
});

// ── R2 분류 표(AC-F3-02) ─────────────────────────────────────────────────────────────────
describe('R2 분류 표(DC-F3.1·F3.10)', () => {
  it('SettingsDto 키마다 분류가 하나씩 있고 본문 설정 줄은 allow·derived 키뿐', () => {
    expect(Object.keys(SETTINGS_REPORT_CLASS).sort()).toEqual(Object.keys(settings).sort());
    const shown = Object.entries(SETTINGS_REPORT_CLASS)
      .filter(([, c]) => c !== 'deny')
      .map(([k]) => k);
    const lines = buildAboutReport(full, now).split('\n');
    expect(lines.filter((l) => l.startsWith('  ')).map((l) => l.trim().split(':')[0])).toEqual(shown);
  });

  it('키 하나가 빠진 표는 tsc가 받지 않는다(음성)', () => {
    const { theme: _theme, ...rest } = SETTINGS_REPORT_CLASS;
    // @ts-expect-error 분류 없는 키(theme)가 생기면 표 타입이 실패한다(svelte-check가 이 줄을 본다)
    const broken: SettingsReportTable = rest;
    expect(Object.keys(broken)).not.toContain('theme');
  });

  it('없는 분류 값도 받지 않는다(음성)', () => {
    // @ts-expect-error 분류는 allow·deny·derived 셋뿐
    const broken: SettingsReportTable = { ...SETTINGS_REPORT_CLASS, theme: 'maybe' };
    expect(broken.theme).toBe('maybe');
  });
});

// ── 크래시 기록 있음(M-9, DC-F1.4·F1.6·F3.4, F1-M3) ─────────────────────────────────────────
/** 크래시 기록이 있을 때의 골든: "없음" 골든의 진단 줄 뒤(`time` 앞)에 크래시 줄 상수 개 */
const GOLDEN_CRASH = [
  ...GOLDEN.slice(0, -1),
  'exit: panic',
  'panickedAt: 2026-09-21T14:13:20.000Z',
  'location: tokio-1.53.2/src/runtime/mod.rs:88',
  GOLDEN.at(-1),
];

const withPanic: AboutReportInput = {
  ...full,
  crash: { exit: 'panic', panickedAt: 1_790_000_000, location: 'tokio-1.53.2/src/runtime/mod.rs:88' },
};

/** 위치 줄은 R4 예외라 f1 정규식으로 따로 본다. 나머지 줄은 R14·R4·R15 그대로 */
function checkShapeWithCrash(text: string) {
  const lines = text.split('\n');
  const loc = lines.filter((l) => l.startsWith('location: '));
  expect(loc).toHaveLength(1);
  const value = loc[0].slice('location: '.length);
  expect(value === 'none' || value === 'unknown' || CRASH_LOCATION_RE.test(value), value).toBe(true);
  checkShape(lines.filter((l) => !l.startsWith('location: ')).join('\n'));
  expect(R14[0].test(loc[0])).toBe(true);
  expect(R15.test(loc[0])).toBe(false);
}

describe('크래시 기록 있음 골든(M-9, AC-F3-03 둘째 골든)', () => {
  it('진단 줄 뒤·time 앞에 크래시 줄이 정해진 순서로 붙는다', () => {
    expect(buildAboutReport(withPanic, now).split('\n')).toEqual(GOLDEN_CRASH);
    expect(GOLDEN_CRASH).toHaveLength(GOLDEN.length + CRASH_LINE_COUNT);
  });

  it('줄 수는 기록 종류·값과 무관하게 없음 + 상수(R16)', () => {
    const variants: AboutReportInput[] = [
      withPanic,
      { ...withPanic, crash: { exit: 'panic', panickedAt: 1_790_000_000, location: null } },
      { ...withPanic, crash: { exit: 'unknown', detectedAt: 1_790_000_100 } },
      { ...empty, crash: { exit: 'unknown', detectedAt: Number.NaN } },
      { ...empty, crash: { exit: 'panic', panickedAt: -1, location: 'C:\\Users\\someone\\x.rs:1' } },
    ];
    for (const v of variants) {
      const lines = buildAboutReport(v, now).split('\n');
      expect(lines).toHaveLength(GOLDEN_CRASH.length);
      expect(lines.at(-1)!.startsWith('time: ')).toBe(true);
      checkShapeWithCrash(lines.join('\n'));
    }
    expect(buildAboutReport(empty, now).split('\n')).toHaveLength(GOLDEN.length);
  });

  it('unknown 종류는 감지 시각 필드와 위치 none(S-12), 모르는 시각·위치는 unknown', () => {
    const tail = (c: AboutReportInput['crash']) => buildAboutReport({ ...empty, crash: c }, now).split('\n').slice(-4, -1);
    expect(tail({ exit: 'unknown', detectedAt: 1_790_000_100 })).toEqual([
      'exit: unknown',
      'detectedAt: 2026-09-21T14:15:00.000Z',
      'location: none',
    ]);
    expect(tail({ exit: 'panic', panickedAt: Number.POSITIVE_INFINITY, location: null })).toEqual([
      'exit: panic',
      'panickedAt: unknown',
      'location: unknown',
    ]);
  });

  it('위치 줄만 R4 예외: 정규화 값의 `/`는 남고 다른 줄의 R4 가리기는 그대로', () => {
    const lines = buildAboutReport({ ...withPanic, info: { ...info, osVersion: 'a/b' } }, now).split('\n');
    expect(lines[2]).toBe('os: unknown');
    expect(lines.at(-2)).toBe('location: tokio-1.53.2/src/runtime/mod.rs:88');
  });

  it.each(PATHS)('정규화 밖 위치(사용자 폴더)는 본문에 나오지 않는다(%s)', (path) => {
    const text = buildAboutReport({ ...full, crash: { exit: 'panic', panickedAt: 1_790_000_000, location: `${path}\\x.rs:3` } }, now);
    expect(text).not.toContain(MARK);
    expect(text.split('\n').at(-2)).toBe('location: unknown');
  });
});

describe('stampReportTime(미리 보기 블록의 시각 줄, F3-M4 리뷰 D1)', () => {
  it('시각 줄만 바꾼 결과가 그 시각의 빌더 출력과 바이트 같다(크래시 줄 있음·없음)', () => {
    const later = new Date('2027-03-04T05:06:07.890Z');
    for (const input of [empty, full, withPanic]) {
      expect(stampReportTime(buildAboutReport(input, new Date(0)), later)).toBe(buildAboutReport(input, later));
    }
  });
});
