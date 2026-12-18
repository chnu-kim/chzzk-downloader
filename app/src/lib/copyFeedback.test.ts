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

  // 복사 성공 경로 넷: 오류 보고·정보 보고(report.ts), 로그인 주소(auth), 작업 주소(jobs). 실패 토스트(대상 종류별 copyFailed.*, danger)만 남는다
  it.each(['lib/report.ts', 'lib/stores/auth.svelte.ts', 'lib/stores/jobs.svelte.ts'])('%s는 action.copied를 토스트로 올리지 않는다', (rel) => {
    const src = read(rel);
    expect(src).not.toMatch(/toasts\.push\(\s*t\('action\.copied'\)/);
    expect(src).toMatch(/toasts\.push\(t\('toast\.copyFailed\.\w+'\), 'danger'\)/);
  });

  // T62.2: 복사 실패 5곳은 각각 다른 키(대상 종류별, DC-62)
  it('복사 실패 5곳이 각각 다른 대상 키를 쓴다(T62.2)', () => {
    const sites: [string, string][] = [
      ['lib/report.ts', 'toast.copyFailed.report'],
      ['lib/report.ts', 'toast.copyFailed.about'],
      ['lib/stores/jobs.svelte.ts', 'toast.copyFailed.url'],
      ['lib/stores/auth.svelte.ts', 'toast.copyFailed.loginUrl'],
      ['lib/components/settings/AccountSection.svelte', 'toast.copyFailed.invite'],
    ];
    for (const [rel, key] of sites) expect(read(rel)).toContain(`toasts.push(t('${key}'), 'danger')`);
    expect(new Set(sites.map(([, k]) => t(k as Parameters<typeof t>[0]))).size).toBe(5);
    // 옛 공용 키는 없다
    for (const [rel] of sites) expect(read(rel)).not.toContain(`t('toast.copyFailed')`);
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

// 리뷰 M3 D3: 경로가 든 보고를 복사하면 경로 경고 토스트의 낭독과 "복사했어요"가 같은 틱에 겹친다. say는 마지막 문장만 남기므로
// 복사 낭독은 lead로 경고 앞에 붙어야 한다(경고가 사라지지 않는다, DC-F3.2)
describe('복사 낭독과 경로 경고', () => {
  it('경로가 든 오류 보고를 복사하면 "복사했어요"와 경로 경고를 둘 다 읽는다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { copyReport } = await import('./report');
    const { toasts } = await import('./stores/toast.svelte');
    const pathed = { code: 'diskFull' as const, message: 'D:\\영상\\a.mp4', stage: null, resumable: false, payload: null };
    const ok = await copyReport(pathed, null);
    expect(ok).toBe(true);
    new CopiedLabel().flash();
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    expect(announcer.message).toContain(t('action.copied'));
    expect(announcer.message).toContain(t('toast.reportHasPath'));
    await toasts.clear();
    vi.unstubAllGlobals();
  });
});
