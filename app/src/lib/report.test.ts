import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppError, AppInfo } from './bindings';
import { t } from './copy/ko';
import {
  CRASH_LINE_COUNT,
  CRASH_LOCATION_RE,
  REPORT_KINDS,
  buildAboutReport,
  buildCrashReport,
  buildErrorReport,
  copyAboutReport,
  copyReport,
  type AboutReportInput,
  type CrashReportInput,
} from './report';
import { toasts } from './stores/toast.svelte';

const err: AppError = { code: 'internal', message: '/Users/me/x', stage: null, resumable: false, payload: null };
const plain: AppError = { code: 'internal', message: 'boom', stage: null, resumable: false, payload: null };
const http: AppError = { code: 'http', message: 'x', stage: 'resolve', resumable: false, payload: { type: 'http', status: 404, requestKind: 'api' } };
const now = new Date('2026-10-05T00:00:00Z');
/** 합성 크래시 기록(시각은 unix 초) */
const panicCrash: CrashReportInput = { exit: 'panic', panickedAt: 1_790_000_000, location: 'crates/shell/src/crash.rs:42' };
const unknownCrash: CrashReportInput = { exit: 'unknown', detectedAt: 1_790_000_100 };

/** 정보 보고 입력: 앱 정보만 두고 나머지 스토어 값은 비어 있다 */
const aboutOf = (i: AppInfo | null): AboutReportInput => ({
  info: i,
  settings: null,
  update: { check: 'idle', available: null },
  engineMissing: null,
  keepAwakeHeld: false,
  jobs: null,
  crash: null,
});

const SRC_ROOT = resolve(__dirname, '..');
const HEAD_KEYS = ['kind', 'app', 'os', 'webview', 'time'] as const;
const HEAD_RE = new RegExp(`[\`'"](${HEAD_KEYS.join('|')}): `, 'g');

/** 주석(블록·줄 전체·HTML)을 지운 소스에서 줄 머리 리터럴 수를 키별로 센다. */
function headCounts(src: string): Record<string, number> {
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const out: Record<string, number> = {};
  for (const m of code.matchAll(HEAD_RE)) out[m[1]] = (out[m[1]] ?? 0) + 1;
  return out;
}

/** app/src 아래 테스트가 아닌 .ts·.svelte 파일 중 줄 머리 리터럴이 있는 파일과 그 수. */
function reportHeadCounts(root: string): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const f of readdirSync(root, { recursive: true }) as string[]) {
    if (!/\.(ts|svelte)$/.test(f) || /\.test\.ts$/.test(f)) continue;
    const counts = headCounts(readFileSync(join(root, f), 'utf8'));
    if (Object.keys(counts).length > 0) out[relative(root, join(root, f)).replace(/\\/g, '/')] = counts;
  }
  return out;
}

const info: AppInfo = {
  version: '0.1.0',
  coreVersion: '0.2.0',
  configDir: '/Users/me/config',
  dataDir: '/Users/me/data',
  logDir: '/Users/me/log',
  defaultDownloadFolder: '/Users/me/Movies',
  features: { auth: false, crashReport: true },
  legacyCandidate: null,
  crashReportAuto: false,
  crashNotice: null,
  autoResumeSettling: false,
  platform: 'macos',
  osVersion: '15.1.0',
  arch: 'aarch64',
  webviewVersion: '20621.1.15',
  textScale: 'default',
  theme: 'system',
};

function stubClipboard(writeText: (text: string) => Promise<void>) {
  vi.stubGlobal('navigator', { ...navigator, userAgent: 'test', clipboard: { writeText } });
}

/** 가짜 시계(Date만)로 복사 함수가 만든 글을 받아 온다 */
async function captureCopy(copy: () => Promise<unknown>): Promise<string> {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  try {
    let copied = '';
    stubClipboard((text) => {
      copied = text;
      return Promise.resolve();
    });
    await copy();
    return copied;
  } finally {
    vi.useRealTimers();
  }
}

afterEach(() => {
  for (const i of toasts.items) toasts.dismiss(i.id);
  vi.unstubAllGlobals();
});

describe('copyReport', () => {
  it('경로가 들어 있으면 성공(true)이고 경로 경고 한 장만 올린다(J23, DC-F3.2)', async () => {
    stubClipboard(() => Promise.resolve());
    expect(await copyReport(err, null)).toBe(true);
    expect(toasts.items.map((i) => [i.kind, i.message])).toEqual([['info', t('toast.reportHasPath')]]);
  });

  // T16.2: 복사 성공 피드백은 단추 라벨 전환이고 토스트는 0이다
  it('경로가 없으면 성공(true)이고 토스트는 없다', async () => {
    stubClipboard(() => Promise.resolve());
    expect(await copyReport(plain, null)).toBe(true);
    expect(toasts.items).toEqual([]);
  });

  it('클립보드 쓰기가 막히면 실패를 알린다', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')));
    expect(await copyReport(err, null)).toBe(false);
    expect(toasts.items.map((i) => [i.kind, i.message])).toEqual([['danger', t('toast.copyFailed.report')]]);
  });

  it('클립보드에는 오류 보고 빌더의 출력이 그대로 간다', async () => {
    expect(await captureCopy(() => copyReport(http, info))).toBe(buildErrorReport(http, info, now));
  });
});

describe('copyAboutReport(설정 > 정보)', () => {
  it('성공하면 true이고 토스트는 없다(T16.2)', async () => {
    stubClipboard(() => Promise.resolve());
    expect(await copyAboutReport(aboutOf(info))).toBe(true);
    expect(toasts.items).toEqual([]);
  });

  it('클립보드에는 정보 보고 빌더의 출력이 그대로 간다', async () => {
    expect(await captureCopy(() => copyAboutReport(aboutOf(info)))).toBe(buildAboutReport(aboutOf(info), now));
  });

  it('클립보드 쓰기가 막히면 실패를 알린다', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')));
    await copyAboutReport(aboutOf(info));
    expect(toasts.items.map((i) => [i.kind, i.message])).toEqual([['danger', t('toast.copyFailed.about')]]);
  });
});

// 줄 순서 골든(DC-F1.12): kind → app·os·webview → 종류별 줄 → time
describe('buildErrorReport(필드 이름은 영문, 모르는 값은 unknown)', () => {
  it('앱 정보가 없으면 환경 줄 셋이 unknown이고 status는 http일 때만', () => {
    expect(buildErrorReport(plain, null, now).split('\n')).toEqual([
      'kind: error',
      'app: unknown',
      'os: unknown',
      'webview: unknown',
      'code: internal',
      'stage: -',
      'message: boom',
      'time: 2026-10-05T00:00:00.000Z',
    ]);
  });

  it('앱 정보가 있으면 환경 줄에 버전·OS 종류·버전·CPU 구조·웹뷰 버전', () => {
    expect(buildErrorReport(http, info, now).split('\n')).toEqual([
      'kind: error',
      'app: 0.1.0 (core 0.2.0)',
      'os: macos 15.1.0 (aarch64)',
      'webview: 20621.1.15',
      'code: http',
      'status: 404',
      'stage: resolve',
      'message: x',
      'time: 2026-10-05T00:00:00.000Z',
    ]);
  });

  it('OS 버전·웹뷰 버전을 얻지 못했으면 그 자리만 unknown', () => {
    const lines = buildErrorReport(plain, { ...info, osVersion: null, webviewVersion: null }, now).split('\n');
    expect(lines.slice(2, 4)).toEqual(['os: macos unknown (aarch64)', 'webview: unknown']);
  });

  it('오류 보고는 경로를 그대로 싣는다(R4는 kind: about에만, DC-F3.4)', () => {
    expect(buildErrorReport(err, info, now)).toContain('message: /Users/me/x');
  });
});

describe('단일 빌더(DC-F1.12·DC-F3.9)', () => {
  it('kind 값 집합 골든', () => {
    expect(REPORT_KINDS).toEqual(['error', 'about', 'crash']);
  });

  it('모든 보고의 첫 줄은 kind: <유니온의 값>이다', () => {
    const reports: [string, string][] = [
      ['error', buildErrorReport(plain, null, now)],
      ['error', buildErrorReport(http, info, now)],
      ['about', buildAboutReport(aboutOf(null), now)],
      ['about', buildAboutReport(aboutOf(info), now)],
      ['about', buildAboutReport({ ...aboutOf(info), crash: panicCrash }, now)],
      ['crash', buildCrashReport(panicCrash, info, now)],
      ['crash', buildCrashReport(unknownCrash, null, now)],
    ];
    for (const [kind, text] of reports) {
      const first = text.split('\n')[0];
      expect(first).toBe(`kind: ${kind}`);
      expect(REPORT_KINDS as readonly string[]).toContain(first.slice('kind: '.length));
    }
  });

  it('환경 줄은 kind 바로 뒤, time은 늘 마지막 한 줄', () => {
    for (const text of [
      buildErrorReport(http, info, now),
      buildAboutReport(aboutOf(null), now),
      buildAboutReport({ ...aboutOf(info), crash: unknownCrash }, now),
      buildCrashReport(panicCrash, info, now),
    ]) {
      const keys = text.split('\n').map((l) => l.slice(0, l.indexOf(':')));
      expect(keys.slice(0, 4)).toEqual(['kind', 'app', 'os', 'webview']);
      expect(keys.at(-1)).toBe('time');
      expect(keys.filter((k) => k === 'time')).toHaveLength(1);
    }
  });

  it('app/src 전체에서 보고 줄 머리 리터럴이 report.ts에 한 번씩만 있다(복붙 빌더 없음)', () => {
    // 따옴표·백틱 바로 뒤의 `<키>: `를 줄 머리로 본다. 고정 문자열('kind: error')도 센다.
    // 주석의 설명(`kind: <값>`)은 세지 않도록 주석을 먼저 지운다.
    expect(reportHeadCounts(SRC_ROOT)).toEqual({ 'lib/report.ts': { kind: 1, app: 1, os: 1, webview: 1, time: 1 } });
  });

  it('줄 머리 검사는 다른 파일의 복붙 줄과 고정 문자열을 잡는다', () => {
    const counts = headCounts("const a = `app: ${v}`;\nconst b = 'kind: error';\n// `time: x` 주석은 세지 않는다\n");
    expect(counts).toEqual({ app: 1, kind: 1 });
  });
});

// ── 크래시 보고(`kind: crash`, DC-F1.6·F1.12, F1-M3) ─────────────────────────────────────────
describe('크래시 보고(AC-F1-09 크래시 몫)', () => {
  it('줄 순서 골든: kind → 환경 줄 → exit·시각·location → time', () => {
    expect(buildCrashReport(panicCrash, info, now).split('\n')).toEqual([
      'kind: crash',
      'app: 0.1.0 (core 0.2.0)',
      'os: macos 15.1.0 (aarch64)',
      'webview: 20621.1.15',
      'exit: panic',
      'panickedAt: 2026-09-21T14:13:20.000Z',
      'location: crates/shell/src/crash.rs:42',
      'time: 2026-10-05T00:00:00.000Z',
    ]);
    expect(buildCrashReport(unknownCrash, null, now).split('\n')).toEqual([
      'kind: crash',
      'app: unknown',
      'os: unknown',
      'webview: unknown',
      'exit: unknown',
      'detectedAt: 2026-09-21T14:15:00.000Z',
      'location: none',
      'time: 2026-10-05T00:00:00.000Z',
    ]);
  });

  it('크래시 종류 필드 이름은 kind가 아니다(kind 줄은 첫 줄 하나, C-f1-9)', () => {
    for (const c of [panicCrash, unknownCrash]) {
      const keys = buildCrashReport(c, info, now)
        .split('\n')
        .map((l) => l.slice(0, l.indexOf(':')));
      expect(keys.filter((k) => k === 'kind')).toEqual(['kind']);
      expect(keys).toContain('exit');
    }
  });
});

// ── 위치 정규화 값의 보고 쪽 검사(AC-F1-07, DC-F1.6) ────────────────────────────────────────
// 셸 `normalize_panic_location`이 원천이고 보고는 그 출력 모양만 받는다. 기록 파일이 바뀌었거나 깨졌어도
// 사용자 폴더가 보고에 나오지 않는다.
describe('보고의 위치 값(AC-F1-07)', () => {
  const loc = (location: string | null) => buildCrashReport({ exit: 'panic', panickedAt: 0, location }, null, now).split('\n')[6];

  it.each([
    'crates/shell/src/crash.rs:12',
    'crates/core/src/info.rs:1',
    'app/src-tauri/src/lib.rs:579',
    'tokio-1.53.2/src/runtime/mod.rs:88',
    'tauri-runtime-wry-2.0.0-rc.1/src/lib.rs:3',
    'serde_json-1.0.151/src/de.rs:9',
    'library/core/src/option.rs:2',
    'external:7',
  ])('정규화 값은 그대로(%s)', (v) => {
    expect(loc(v)).toBe(`location: ${v}`);
  });

  it.each([
    'C:\\Users\\alice\\.cargo\\registry\\src\\idx\\a-1.0\\src\\lib.rs:1',
    'crates\\core\\src\\info.rs:1',
    '/home/alice/project/src/main.rs:1',
    '/Users/alice/x.rs:1',
    'C:/Users/alice/x.rs:1',
    'crates/../../home/alice/x.rs:1',
    'crates/./x.rs:1',
    '/rustc/0123abc/library/core/src/option.rs:1',
    'src/main.rs:1',
    'app/src/lib/x.rs:1',
    'crates/shell/src/crash.rs',
    'external',
    'crates/x.rs:1 alice',
    '',
  ])('정규화 밖은 unknown(%s)', (v) => {
    const line = loc(v);
    expect(line).toBe('location: unknown');
    expect(line).not.toContain('alice');
  });

  it('위치가 없으면 unknown', () => {
    expect(loc(null)).toBe('location: unknown');
  });
});

// ── 셸 ↔ 보고 공유 계약(UI 개편 F1-M3 리뷰 D1) ─────────────────────────────────────────────
// 셸 `crash.rs` 테스트가 같은 벡터로 `format_panic_location` 출력과 `CrashExit` JSON 왕복을 고정한다. 여기서는 그 출력·JSON이
// 보고에 그대로 실리는지 본다: 셸이 위치 꼴이나 필드 이름을 바꾸면 한쪽 벡터만 맞출 수 없어 둘 중 하나가 빨개진다.
describe('셸 크래시 기록 → 보고(공유 벡터)', () => {
  const vectors = JSON.parse(readFileSync(resolve(__dirname, '../../../crates/shell/testdata/crash-report-vectors.json'), 'utf8')) as {
    locations: { file: string; line: number; location: string }[];
    exits: { record: CrashReportInput; lines: string[] }[];
  };

  it('벡터가 비어 있지 않다', () => {
    expect(vectors.locations.length).toBeGreaterThanOrEqual(20);
    expect(new Set(vectors.exits.map((e) => e.record.exit))).toEqual(new Set(['panic', 'unknown']));
  });

  it.each(vectors.locations.map((c) => [c.location, c.file] as const))('셸 위치 출력 %s는 보고에 그대로 실린다', (location) => {
    expect(CRASH_LOCATION_RE.test(location)).toBe(true);
    const lines = buildCrashReport({ exit: 'panic', panickedAt: 0, location }, null, now).split('\n');
    expect(lines).toContain(`location: ${location}`);
  });

  it.each(vectors.exits.map((e) => [e.record.exit, e] as const))('셸 기록 JSON(%s)이 보고 크래시 줄이 된다', (_, e) => {
    const lines = buildCrashReport(e.record, null, now).split('\n');
    const at = lines.findIndex((l) => l.startsWith('exit: '));
    expect(lines.slice(at, at + CRASH_LINE_COUNT)).toEqual(e.lines);
  });
});
