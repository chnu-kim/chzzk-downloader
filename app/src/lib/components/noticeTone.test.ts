// T16.1(DC-16 톤 표, R16-3 "키 하나에 톤 하나"): 앱 화면의 Notice가 쓰는 문구 키마다 톤이 하나이고, 톤 표와 같다.
// 정적 검사: .svelte 안 `<Notice … tone="…">` 요소의 제목·본문에 쓰인 t('키')를 모은다(톤이 식이면 그 자리의 갈래를 아래 표로 확인한다)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { errorTone } from '../copy/errors';

const ROOT = resolve(__dirname, '..', '..');

function svelteFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'test' ? [] : svelteFiles(p);
    return n.endsWith('.svelte') ? [p] : [];
  });
}

/** 파일마다 Notice 요소(여는 태그 + 몸통)와 literal tone */
function notices(): { file: string; tone: string | null; keys: string[] }[] {
  const out: { file: string; tone: string | null; keys: string[] }[] = [];
  for (const f of svelteFiles(join(ROOT, 'lib'))) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/<Notice\b([\s\S]*?)(?:\/>|>([\s\S]*?)<\/Notice>)/g)) {
      const tone = /\btone="(\w+)"/.exec(m[1])?.[1] ?? (/\btone=\{/.test(m[1]) ? null : 'info');
      const keys = [...`${m[1]}${m[2] ?? ''}`.matchAll(/\bt\('([\w.]+)'/g)].map((k) => k[1]);
      out.push({ file: relative(ROOT, f).replace(/\\/g, '/'), tone, keys });
    }
  }
  return out;
}

/** 톤 표(DC-16 ①, ui-part1 §6): 정보 = info, 막힘·지우는 조건 = warning, 이미 일어난 오류 = danger, 끝남 = success.
 *  `resolve.loading`은 Notice가 아니라 홈 상태 칸의 글이 됐다(DC-29, ADR-0058) */
const TONE_TABLE: Record<string, 'info' | 'success' | 'warning' | 'danger'> = {
  'notice.short': 'info',
  'card.live.body': 'info',
  'conflict.inQueue': 'warning',
  'conflict.partialOther': 'warning',
  'conflict.exists': 'warning',
  'conflict.partial.title': 'info',
  'conflict.partialRecording.title': 'warning',
  'editors.loadFailed': 'danger',
  'watch.error.body': 'danger',
};

describe('Notice 톤 표(T16.1)', () => {
  const all = notices();

  it('neutral 톤 Notice가 없다', () => {
    expect(all.filter((n) => n.tone === 'neutral')).toEqual([]);
  });

  it('literal 톤 Notice의 문구 키는 키마다 톤이 하나다', () => {
    const seen = new Map<string, Set<string>>();
    for (const n of all) if (n.tone) for (const k of n.keys) seen.set(k, new Set([...(seen.get(k) ?? []), n.tone]));
    const multi = [...seen].filter(([, s]) => s.size > 1).map(([k, s]) => `${k}: ${[...s].join(',')}`);
    expect(multi).toEqual([]);
  });

  it.each(Object.entries(TONE_TABLE))('%s는 %s', (key, tone) => {
    const uses = all.filter((n) => n.keys.includes(key) && n.tone);
    expect(uses.length, key).toBeGreaterThan(0);
    for (const u of uses) expect(u.tone, `${u.file} ${key}`).toBe(tone);
  });

  it('불러오기 오류 duplicateOutput은 카드 충돌 안내와 같은 warning, 그 밖의 오류는 danger(R16-3)', () => {
    expect(errorTone('duplicateOutput')).toBe('warning');
    expect(errorTone('network')).toBe('danger');
    expect(errorTone('internal')).toBe('danger');
  });

  it('소유권 막힘 둘은 막힌 카드 알림·게이트 거부와 같은 warning이다(DC-16 톤 표 막힘 = warning, 리뷰 M3 D6)', () => {
    expect(errorTone('notOwnContent')).toBe('warning');
    expect(errorTone('ownershipUnknown')).toBe('warning');
  });

  // 리뷰 M3 D7: 식으로 톤을 고르는 Notice는 위 literal 비교에서 빠진다. 그래서 (1) 식 톤은 검토한 꼴만 허용하고
  // (2) 톤이 갈래로 바뀌는데 제목이 한 키(literal t('…'))면 실패한다(한 키가 두 톤을 쓰는 꼴, 옛 ConflictNotice partialRecording)
  it('식 톤 Notice는 검토한 꼴뿐이고, 갈래 톤이 한 제목 키를 함께 쓰지 않는다', () => {
    const reviewed = [
      /^errorTone\(/, // 코드마다 톤 하나(errorTone)
      /^item\.kind$/, // 토스트: 올린 쪽이 고른 종류
      // 업데이트 배너 한 노드(UI 개편 DC-65): 서명 확인 실패·설치 실패·새 버전·진행이 갈래마다 다른 제목 키(제목은 식)
      /^mode === 'untrusted' \? 'danger' : mode === 'failed' \? 'warning' : 'info'$/,
    ];
    const offenders: string[] = [];
    for (const f of svelteFiles(join(ROOT, 'lib'))) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/<Notice\b([\s\S]*?)(?:\/>|>)/g)) {
        const expr = /\btone=\{([^}]+)\}/.exec(m[1])?.[1].trim();
        if (!expr) continue;
        const where = `${relative(ROOT, f).replace(/\\/g, '/')}: ${expr}`;
        if (!reviewed.some((r) => r.test(expr))) offenders.push(where);
        if (/\?/.test(expr) && /\btitle=\{t\('[\w.]+'\)\}/.test(m[1])) offenders.push(`${where} (한 제목 키에 갈래 톤)`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
