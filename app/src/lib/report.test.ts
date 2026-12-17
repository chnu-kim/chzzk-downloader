import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppError, AppInfo } from './bindings';
import { t } from './copy/ko';
import { REPORT_KINDS, buildAboutReport, buildErrorReport, copyAboutReport, copyReport } from './report';
import { toasts } from './stores/toast.svelte';

const err: AppError = { code: 'internal', message: '/Users/me/x', stage: null, resumable: false, payload: null };
const plain: AppError = { code: 'internal', message: 'boom', stage: null, resumable: false, payload: null };
const http: AppError = { code: 'http', message: 'x', stage: 'resolve', resumable: false, payload: { type: 'http', status: 404, requestKind: 'api' } };
const now = new Date('2026-10-05T00:00:00Z');

const info: AppInfo = {
  version: '0.1.0',
  coreVersion: '0.2.0',
  configDir: '/Users/me/config',
  dataDir: '/Users/me/data',
  logDir: '/Users/me/log',
  defaultDownloadFolder: '/Users/me/Movies',
  features: { auth: false },
  legacyCandidate: null,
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
async function captureCopy(copy: () => Promise<void>): Promise<string> {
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
  it('경로가 들어 있으면 복사했어요 대신 경로 경고 한 장만 올린다(J23)', async () => {
    stubClipboard(() => Promise.resolve());
    await copyReport(err, null);
    expect(toasts.items.map((i) => [i.kind, i.message])).toEqual([['info', t('toast.reportHasPath')]]);
  });

  it('경로가 없으면 복사했어요 한 장', async () => {
    stubClipboard(() => Promise.resolve());
    await copyReport(plain, null);
    expect(toasts.items.map((i) => [i.kind, i.message])).toEqual([['copied', t('action.copied')]]);
  });

  it('클립보드 쓰기가 막히면 실패를 알린다', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')));
    await copyReport(err, null);
    expect(toasts.items.map((i) => [i.kind, i.message])).toEqual([['danger', t('toast.copyFailed')]]);
  });

  it('클립보드에는 오류 보고 빌더의 출력이 그대로 간다', async () => {
    expect(await captureCopy(() => copyReport(http, info))).toBe(buildErrorReport(http, info, now));
  });
});

describe('copyAboutReport(설정 > 정보)', () => {
  it('클립보드에는 정보 보고 빌더의 출력이 그대로 간다', async () => {
    expect(await captureCopy(() => copyAboutReport(info))).toBe(buildAboutReport(info, now));
  });

  it('클립보드 쓰기가 막히면 실패를 알린다', async () => {
    stubClipboard(() => Promise.reject(new Error('denied')));
    await copyAboutReport(info);
    expect(toasts.items.map((i) => [i.kind, i.message])).toEqual([['danger', t('toast.copyFailed')]]);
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

describe('buildAboutReport(설정 > 정보)', () => {
  it('kind: about, 환경 줄·시각, 경로 없음', () => {
    const text = buildAboutReport(info, now);
    expect(text.split('\n')).toEqual([
      'kind: about',
      'app: 0.1.0 (core 0.2.0)',
      'os: macos 15.1.0 (aarch64)',
      'webview: 20621.1.15',
      'time: 2026-10-05T00:00:00.000Z',
    ]);
    expect(text).not.toContain('/Users/me');
  });

  it('앱 정보가 없어도 줄 수는 같다', () => {
    expect(buildAboutReport(null, now).split('\n')).toHaveLength(buildAboutReport(info, now).split('\n').length);
  });
});

describe('단일 빌더(DC-F1.12·DC-F3.9)', () => {
  it('kind 값 집합 골든', () => {
    expect(REPORT_KINDS).toEqual(['error', 'about']);
  });

  it('모든 보고의 첫 줄은 kind: <유니온의 값>이다', () => {
    const reports: [string, string][] = [
      ['error', buildErrorReport(plain, null, now)],
      ['error', buildErrorReport(http, info, now)],
      ['about', buildAboutReport(null, now)],
      ['about', buildAboutReport(info, now)],
    ];
    for (const [kind, text] of reports) {
      const first = text.split('\n')[0];
      expect(first).toBe(`kind: ${kind}`);
      expect(REPORT_KINDS as readonly string[]).toContain(first.slice('kind: '.length));
    }
  });

  it('환경 줄은 kind 바로 뒤, time은 늘 마지막 한 줄', () => {
    for (const text of [buildErrorReport(http, info, now), buildAboutReport(null, now)]) {
      const keys = text.split('\n').map((l) => l.slice(0, l.indexOf(':')));
      expect(keys.slice(0, 4)).toEqual(['kind', 'app', 'os', 'webview']);
      expect(keys.at(-1)).toBe('time');
      expect(keys.filter((k) => k === 'time')).toHaveLength(1);
    }
  });

  it('소스에 줄 머리 리터럴 `app: `·`kind: `·`time: `이 한 번씩만 있다(복붙 줄 없음)', () => {
    const src = readFileSync(resolve(__dirname, 'report.ts'), 'utf8');
    const count = (needle: string) => src.split(needle).length - 1;
    expect(count('app: ')).toBe(1);
    expect(count('kind: ${')).toBe(1);
    expect(count('time: ')).toBe(1);
  });
});
