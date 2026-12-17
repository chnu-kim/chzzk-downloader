// 복사 성공 피드백(DC-16 T16.2, patterns.md §1.2): 토스트 kind `copied`가 없고, 복사 성공 경로 넷은 토스트를 띄우지 않는다.
// 성공은 누른 단추의 라벨 전환(`CopiedLabel`, 2초) + 낭독 한 번이다
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from './copy/ko';
import { CopiedLabel, announceCopied } from './copyFeedback.svelte';
import { announcer } from './stores/announce.svelte';
import { COPIED_LABEL_MS } from './timing';

const SRC = resolve(__dirname, '..');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'bindings' ? [] : files(p);
    return /\.(ts|svelte)$/.test(n) && !/\.test\.ts$/.test(n) ? [p] : [];
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('T16.2 복사 성공 토스트 0', () => {
  it('앱 소스 어디에도 토스트 kind `copied` 문자열이 없다', () => {
    const hits = files(SRC).filter((f) => /['"`]copied['"`]/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });

  it('ToastKind는 danger·info·success 셋이다', () => {
    const m = /export type ToastKind = ([^;]+);/.exec(read('lib/stores/toast.svelte.ts'));
    expect(m?.[1].split('|').map((x) => x.trim().replace(/'/g, '')).sort()).toEqual(['danger', 'info', 'success']);
  });

  // 복사 성공 경로 넷: 오류 보고·정보 보고(report.ts), 로그인 주소(auth), 작업 주소(jobs). 실패 토스트(copyFailed, danger)만 남는다
  it.each(['lib/report.ts', 'lib/stores/auth.svelte.ts', 'lib/stores/jobs.svelte.ts'])('%s는 action.copied를 토스트로 올리지 않는다', (rel) => {
    const src = read(rel);
    expect(src).not.toMatch(/toasts\.push\(\s*t\('action\.copied'\)/);
    expect(src).toContain(`toasts.push(t('toast.copyFailed'), 'danger')`);
  });
});

describe('CopiedLabel', () => {
  it('flash는 라벨을 COPIED_LABEL_MS 동안 바꾸고 한 번 낭독한다. 다시 누르면 처음부터 센다', () => {
    vi.useFakeTimers();
    const say = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    const c = new CopiedLabel();
    expect(c.on).toBe(false);
    c.flash();
    expect(c.on).toBe(true);
    expect(say).toHaveBeenCalledExactlyOnceWith(t('action.copied'));
    vi.advanceTimersByTime(COPIED_LABEL_MS - 100);
    c.flash();
    vi.advanceTimersByTime(COPIED_LABEL_MS - 100);
    expect(c.on).toBe(true);
    vi.advanceTimersByTime(200);
    expect(c.on).toBe(false);
    c.flash();
    c.reset();
    expect(c.on).toBe(false);
    c.dispose();
  });

  it('announceCopied는 라벨을 바꿀 단추가 없는 자리(메뉴 항목)에서 낭독만 한다', () => {
    const say = vi.spyOn(announcer, 'say').mockImplementation(() => {});
    announceCopied();
    expect(say).toHaveBeenCalledExactlyOnceWith(t('action.copied'));
  });
});
